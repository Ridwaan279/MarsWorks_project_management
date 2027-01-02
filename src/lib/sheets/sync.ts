/**
 * Run one Google Sheets sync pass against the database.
 *
 * The Apps Script sends the whole sheet; this loads the website's side, asks
 * planSync what should change, applies the website half here, and returns the
 * sheet half as instructions for the script to carry out.
 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "../db";
import { deriveProgress } from "../progress";
import { normaliseStatus, type TaskStatus } from "../domain";
import { normaliseName, readOwners, writeOwners } from "../owners";
import { keyAllocator, lockTeamKeys } from "../task-keys";
import { blockedBehind, releaseBlocked, unblock } from "../blocking";
import { planSync, type AppMilestone, type AppTask } from "./merge";
import {
  MILESTONE_ID_PREFIX,
  TEAM_TAB,
  statusVocabulary,
  milestoneName,
  milestoneTitle,
  type MilestoneFields,
  type SheetOp,
  type SheetTab,
  type TaskFields,
} from "./schema";

export interface SyncSummary {
  tasksCreated: number;
  tasksUpdated: number;
  tasksDeleted: number;
  milestonesCreated: number;
  milestonesUpdated: number;
  milestonesDeleted: number;
  rowsWritten: number;
  rowsDeleted: number;
  conflicts: number;
  warnings: string[];
}

/** Whether two flat records say the same thing, whatever order they say it in. */
function sameJson(a: object | null | undefined, b: unknown): boolean {
  const text = (v: unknown) => (v ? JSON.stringify(Object.entries(v).sort()) : "");
  return text(a) === text(b);
}

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const toDate = (day: string) => (day ? new Date(`${day}T00:00:00.000Z`) : null);

// Any stable number; it only has to be the same for every sync.
const SYNC_LOCK = 0x5ee75;

export async function runSheetSync(
  tabs: SheetTab[],
  reason: string,
  statusOptions?: readonly string[],
): Promise<{ ops: SheetOp[]; summary: SyncSummary }> {
  const run = await prisma.sheetSyncRun.create({ data: { reason } });
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // Serialise syncs. An edit and a scheduled run arriving together would
        // otherwise both see a new row without an ID and both create it.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SYNC_LOCK})`;
        return syncInTransaction(tx, tabs, statusVocabulary(statusOptions));
      },
      { timeout: 50_000, maxWait: 20_000 },
    );
    await prisma.sheetSyncRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), ok: true, summary: result.summary as unknown as Prisma.InputJsonValue },
    });
    await pruneRuns();
    return result;
  } catch (error) {
    await prisma.sheetSyncRun
      .update({
        where: { id: run.id },
        data: {
          finishedAt: new Date(),
          ok: false,
          summary: { error: error instanceof Error ? error.message : String(error) },
        },
      })
      .catch(() => {});
    throw error;
  }
}

/** The log is for "when did it last work"; a few hundred runs is plenty. */
async function pruneRuns() {
  const keep = await prisma.sheetSyncRun.findMany({
    orderBy: { startedAt: "desc" },
    take: 1,
    skip: 300,
    select: { startedAt: true },
  });
  if (keep[0]) {
    await prisma.sheetSyncRun.deleteMany({ where: { startedAt: { lt: keep[0].startedAt } } });
  }
}

async function syncInTransaction(
  tx: Prisma.TransactionClient,
  tabs: SheetTab[],
  vocabulary: ReturnType<typeof statusVocabulary>,
) {
  const [teams, members, tasks, milestones, tombstones] = await Promise.all([
    tx.team.findMany({ select: { id: true, key: true } }),
    tx.member.findMany({ select: { id: true, name: true } }),
    tx.task.findMany({
      select: {
        id: true,
        key: true,
        title: true,
        ownerLabel: true,
        plannedStart: true,
        plannedEnd: true,
        status: true,
        notes: true,
        progress: true,
        actualStart: true,
        sheetBase: true,
        sheetSent: true,
        team: { select: { key: true } },
        assignees: { select: { id: true, name: true } },
        subtasks: { select: { done: true } },
      },
    }),
    tx.milestone.findMany({
      select: { id: true, name: true, targetDate: true, sheetBase: true, sheetSent: true },
    }),
    tx.syncTombstone.findMany({ select: { ref: true } }),
  ]);

  const teamIdByKey = new Map(teams.map((t) => [t.key, t.id]));
  const memberByName = new Map(members.map((m) => [normaliseName(m.name), m.id]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  /**
   * The sheet's one Assignee cell for a task: its people by name, then any
   * group text (src/lib/owners.ts). If the cell already says the same thing
   * in other words -- "kai dolan & Dexi Li" -- it is left as typed; it is only
   * rewritten when who is assigned actually changes.
   */
  function ownersCell(t: (typeof tasks)[number]): string {
    const written = writeOwners(
      t.assignees.map((a) => a.name),
      t.ownerLabel,
    );
    const asTyped = (t.sheetBase as Partial<TaskFields> | null)?.assignee;
    if (asTyped === undefined || asTyped === written) return written;
    const read = readOwners(asTyped, memberByName);
    const samePeople =
      read.memberIds.length === t.assignees.length &&
      t.assignees.every((a) => read.memberIds.includes(a.id));
    return samePeople && (read.rest || null) === (t.ownerLabel || null) ? asTyped : written;
  }

  const appTasks: AppTask[] = tasks
    .filter((t) => TEAM_TAB[t.team.key])
    .map((t) => ({
      id: t.id,
      key: t.key,
      fields: {
        title: t.title,
        assignee: ownersCell(t),
        start: isoDay(t.plannedStart),
        end: isoDay(t.plannedEnd),
        status: vocabulary[t.status],
        // The script trims cells, so an end-of-line here would never match.
        notes: (t.notes ?? "").trim(),
        team: t.team.key,
      },
      base: (t.sheetBase as Partial<TaskFields> | null) ?? null,
      sent: t.sheetSent as Partial<TaskFields> | null,
    }));

  const appMilestones: AppMilestone[] = milestones.map((m) => ({
    id: m.id,
    fields: { name: m.name, date: isoDay(m.targetDate) },
    base: (m.sheetBase as Partial<MilestoneFields> | null) ?? null,
    sent: m.sheetSent as Partial<MilestoneFields> | null,
  }));

  const plan = planSync({
    tabs,
    tasks: appTasks,
    milestones: appMilestones,
    tombstones: new Set(tombstones.map((t) => t.ref)),
    vocabulary,
  });

  const summary: SyncSummary = {
    tasksCreated: 0,
    tasksUpdated: 0,
    tasksDeleted: 0,
    milestonesCreated: 0,
    milestonesUpdated: 0,
    milestonesDeleted: 0,
    rowsWritten: 0,
    rowsDeleted: 0,
    conflicts: plan.conflicts,
    warnings: plan.warnings,
  };
  const ops: SheetOp[] = [...plan.ops];
  // Before any task is changed, so this never waits for a team while holding a
  // task that whoever has the team is waiting for.
  await lockTeamKeys(tx, plan.taskCreates.map((c) => c.fields.team));

  /*
   * A tab linked to a sub-team the database does not have yet: the deploy
   * that linked it adds the sub-team, so this only shows between the two, or
   * if adding it failed. Said once per sync rather than skipped silently.
   */
  const missingTeams = new Set<string>();
  function teamIdFor(key: string): string | undefined {
    const id = teamIdByKey.get(key);
    if (!id && !missingTeams.has(key)) {
      missingTeams.add(key);
      summary.warnings.push(
        `"${TEAM_TAB[key] ?? key}" is linked to a sub-team the website does not have yet (${key}), so its rows were not synced. Redeploying the website adds it.`,
      );
    }
    return id;
  }

  /** Website columns for a set of changed sheet fields. */
  function taskData(changes: Partial<TaskFields>, current?: (typeof tasks)[number]) {
    const data: Prisma.TaskUncheckedUpdateInput = {};
    if (changes.title !== undefined) data.title = changes.title;
    if (changes.notes !== undefined) data.notes = changes.notes || null;
    if (changes.start !== undefined) data.plannedStart = toDate(changes.start);
    if (changes.end !== undefined) data.plannedEnd = toDate(changes.end);
    if (changes.assignee !== undefined) {
      // Each full name links that person; anything else is kept as written.
      // Replaces whoever was assigned before.
      const owners = readOwners(changes.assignee, memberByName);
      data.assignees = { set: owners.memberIds.map((id) => ({ id })) };
      data.ownerLabel = owners.rest || null;
    }
    if (changes.team !== undefined) {
      const teamId = teamIdFor(changes.team);
      if (teamId) data.teamId = teamId;
    }
    if (changes.status !== undefined) {
      const status = normaliseStatus(changes.status) ?? "TODO";
      data.status = status;
      // The same side effects a move on the board has; see the task PATCH.
      if ((status === "IN_PROGRESS" || status === "DONE") && !current?.actualStart) {
        data.actualStart = new Date();
      }
      data.actualEnd = status === "DONE" ? new Date() : null;
      data.progress = deriveProgress(status, current?.subtasks ?? [], current?.progress ?? 0);
    }
    return data;
  }

  // Status changes from the sheet, to unblock what they free; see the end.
  const moved: { id: string; from: TaskStatus; to: TaskStatus }[] = [];
  for (const update of plan.taskUpdates) {
    const current = taskById.get(update.id);
    if (!current) continue;
    const data = taskData(update.changes, current);
    if (typeof data.status === "string" && data.status !== current.status) {
      moved.push({ id: update.id, from: current.status as TaskStatus, to: data.status as TaskStatus });
    }
    const changed = Object.keys(update.changes).length > 0;
    if (changed) summary.tasksUpdated += 1;
    if (changed || JSON.stringify(current.sheetBase) !== JSON.stringify(update.base)) {
      await tx.task.update({
        where: { id: update.id },
        data: { ...data, sheetBase: update.base as Prisma.InputJsonValue },
      });
    }
  }

  // New rows from the sheet. Keys are allocated per team, past every key that
  // team has ever had.
  const allocators = new Map<string, () => string>();
  for (const create of plan.taskCreates) {
    const teamId = teamIdFor(create.fields.team);
    if (!teamId) continue;
    let next = allocators.get(create.fields.team);
    if (!next) {
      next = await keyAllocator(tx, create.fields.team);
      allocators.set(create.fields.team, next);
    }
    const status = normaliseStatus(create.fields.status) ?? "TODO";
    const first = await tx.task.findFirst({
      where: { status },
      orderBy: { boardOrder: "asc" },
      select: { boardOrder: true },
    });
    const key = next();
    const owners = readOwners(create.fields.assignee, memberByName);
    await tx.task.create({
      data: {
        key,
        title: create.fields.title,
        teamId,
        status,
        notes: create.fields.notes || null,
        ownerLabel: owners.rest || null,
        assignees: { connect: owners.memberIds.map((id) => ({ id })) },
        plannedStart: toDate(create.fields.start),
        plannedEnd: toDate(create.fields.end),
        progress: deriveProgress(status, [], 0),
        actualStart: status === "IN_PROGRESS" || status === "DONE" ? new Date() : null,
        actualEnd: status === "DONE" ? new Date() : null,
        boardOrder: (first?.boardOrder ?? 1000) - 1000,
        sheetBase: create.base as Prisma.InputJsonValue,
      },
    });
    summary.tasksCreated += 1;
    ops.push({
      op: "upsert",
      id: key,
      tab: create.at.tab,
      at: { row: create.at.row, title: create.at.title },
      values: {
        title: create.fields.title,
        assignee: create.fields.assignee,
        start: create.fields.start,
        end: create.fields.end,
        status: create.fields.status,
        notes: create.fields.notes,
      },
    });
  }

  const waitingOnDeleted = await blockedBehind(tx, plan.taskDeletes.map((d) => d.id));
  for (const removed of plan.taskDeletes) {
    await tx.task.delete({ where: { id: removed.id } });
    await tx.syncTombstone.upsert({
      where: { ref: removed.key },
      create: { ref: removed.key },
      update: {},
    });
    summary.tasksDeleted += 1;
  }

  // Blocking, as on the website (src/lib/blocking.ts): a task moved out of
  // Blocked in the sheet is unblocked, and one whose blockers are now done,
  // in review or deleted goes back to In progress.
  for (const move of moved) {
    if (move.from === "BLOCKED" && move.to !== "BLOCKED") {
      await unblock(tx, move.id, { kind: "moved", to: move.to, byName: "Someone in the Google Sheet" });
    }
  }
  await releaseBlocked(tx, [...(await blockedBehind(tx, moved.map((m) => m.id))), ...waitingOnDeleted]);

  const milestoneById = new Map(milestones.map((m) => [m.id, m]));
  for (const update of plan.milestoneUpdates) {
    const current = milestoneById.get(update.id);
    if (!current) continue;
    const data: Prisma.MilestoneUpdateInput = {};
    if (update.changes.name !== undefined) data.name = update.changes.name;
    if (update.changes.date) data.targetDate = toDate(update.changes.date)!;
    const changed = Object.keys(data).length > 0;
    if (changed) summary.milestonesUpdated += 1;
    if (changed || JSON.stringify(current.sheetBase) !== JSON.stringify(update.base)) {
      await tx.milestone.update({
        where: { id: update.id },
        data: { ...data, sheetBase: update.base as Prisma.InputJsonValue },
      });
    }
  }

  for (const create of plan.milestoneCreates) {
    const created = await tx.milestone.create({
      data: {
        name: create.fields.name,
        targetDate: toDate(create.fields.date)!,
        sheetBase: create.base as Prisma.InputJsonValue,
      },
    });
    summary.milestonesCreated += 1;
    ops.push({
      op: "upsert",
      id: MILESTONE_ID_PREFIX + created.id,
      tab: create.at.tab,
      at: { row: create.at.row, title: create.at.title },
      values: {
        title: milestoneTitle(create.fields.name),
        start: create.fields.date,
        end: create.fields.date,
        status: "Milestone",
      },
    });
  }

  for (const removed of plan.milestoneDeletes) {
    await tx.milestone.delete({ where: { id: removed.id } });
    await tx.syncTombstone.upsert({
      where: { ref: MILESTONE_ID_PREFIX + removed.id },
      create: { ref: MILESTONE_ID_PREFIX + removed.id },
      update: {},
    });
    summary.milestonesDeleted += 1;
  }

  /*
   * Remember what is being written to each row, and forget it for rows that
   * already agree. Until the sheet confirms, its cells may hold either the old
   * value or this one; neither is someone editing the sheet, so a change made
   * on the website meanwhile must win (mergeFields).
   */
  const sentTo = new Map(plan.ops.flatMap((op) => (op.op === "upsert" ? [[op.id, op.values] as const] : [])));
  const deleted = new Set([...plan.taskDeletes, ...plan.milestoneDeletes].map((d) => d.id));
  const json = (value: object | undefined) => (value ? (value as Prisma.InputJsonValue) : Prisma.DbNull);
  for (const t of tasks) {
    const sent = sentTo.get(t.key);
    if (deleted.has(t.id) || sameJson(sent, t.sheetSent)) continue;
    await tx.task.update({ where: { id: t.id }, data: { sheetSent: json(sent) } });
  }
  for (const m of milestones) {
    const values = sentTo.get(MILESTONE_ID_PREFIX + m.id);
    const sent = values && { name: milestoneName(values.title ?? ""), date: values.end ?? "" };
    if (deleted.has(m.id) || sameJson(sent, m.sheetSent)) continue;
    await tx.milestone.update({ where: { id: m.id }, data: { sheetSent: json(sent) } });
  }

  // The sheet reads text starting with = or + as a formula. An apostrophe
  // tells it not to, and is not part of the cell's value.
  for (const op of ops) {
    if (op.op !== "upsert") continue;
    for (const field of ["title", "assignee", "notes"] as const) {
      if (/^[=+]/.test(op.values[field] ?? "")) op.values = { ...op.values, [field]: `'${op.values[field]}` };
    }
  }

  summary.rowsWritten = ops.filter((o) => o.op === "upsert").length;
  summary.rowsDeleted = ops.filter((o) => o.op === "delete").length;
  return { ops, summary };
}
