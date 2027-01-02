import { NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { pokeSheet } from "@/lib/sheets/poke";
import { currentViewer, mayDeleteTasks } from "@/lib/auth/session";
import { deriveProgress } from "@/lib/progress";
import { PROJECT_STAGES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/domain";
import { checkWorkstream, isMissingReference, MissingReferenceError, plannedDay } from "@/lib/tasks/create";
import { blockedBehind, releaseBlocked, unblock } from "@/lib/blocking";

const updateTask = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).nullable(),
    status: z.enum(TASK_STATUSES),
    priority: z.enum(TASK_PRIORITIES),
    /** Replaces the whole list; [] unassigns everyone. */
    assigneeIds: z.array(z.string().min(1)).max(40),
    milestoneId: z.string().nullable(),
    estimateDays: z.number().int().min(0).max(365),
    progress: z.number().int().min(0).max(100),
    boardOrder: z.number().min(-1e9).max(1e9),
    earliestStart: z.string().datetime().nullable(),
    stage: z.enum(PROJECT_STAGES).nullable(),
    workstreamId: z.string().nullable(),
    ownerLabel: z.string().max(200).nullable(),
    flagged: z.boolean(),
    flagReason: z.string().max(500).nullable(),
    notes: z.string().max(10_000).nullable(),
    // Dates arrive as plain YYYY-MM-DD from the date inputs.
    plannedStart: plannedDay.nullable(),
    plannedEnd: plannedDay.nullable(),
    /** What the text being replaced said when it was opened, so a change
     *  someone else made since is not lost. */
    was: z.object({ title: z.string(), description: z.string().nullable(), notes: z.string().nullable() }).partial(),
  })
  .partial()
  .refine(
    (v) =>
      !v.plannedStart ||
      !v.plannedEnd ||
      new Date(v.plannedStart) <= new Date(v.plannedEnd),
    { message: "Start date must not be after the end date", path: ["plannedEnd"] },
  );

/** A change that cannot be made, with what to tell the person making it. */
class Refused extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const SHEET_FIELDS = [
  "title",
  "status",
  "assigneeIds",
  "ownerLabel",
  "notes",
  "plannedStart",
  "plannedEnd",
] as const;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireWriteAccess();
  if (denied) return denied;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateTask.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { earliestStart, plannedStart, plannedEnd, assigneeIds, was, ...rest } = parsed.data;
  const data = {
    ...rest,
    ...(assigneeIds !== undefined
      ? { assignees: { set: assigneeIds.map((assignee) => ({ id: assignee })) } }
      : {}),
    ...(earliestStart !== undefined
      ? { earliestStart: earliestStart ? new Date(earliestStart) : null }
      : {}),
    ...(plannedStart !== undefined
      ? { plannedStart: plannedStart ? new Date(plannedStart) : null }
      : {}),
    ...(plannedEnd !== undefined
      ? { plannedEnd: plannedEnd ? new Date(plannedEnd) : null }
      : {}),
  };

  const actor = (await currentViewer()).member;
  try {
    const task = await prisma.$transaction(async (tx) => {
      const existing = await tx.task.findUnique({
        where: { id },
        select: {
          teamId: true,
          title: true,
          description: true,
          notes: true,
          plannedStart: true,
          plannedEnd: true,
          actualStart: true,
          status: true,
          progress: true,
          subtasks: { select: { done: true } },
        },
      });
      if (!existing) throw new Refused("That task no longer exists.", 404);
      for (const field of ["title", "description", "notes"] as const) {
        if (was?.[field] !== undefined && (was[field] ?? "") !== (existing[field] ?? "")) {
          throw new Refused(`Someone else changed the ${field} while this was open. Copy what you wrote, then close and reopen the task.`, 409);
        }
      }
      const start = data.plannedStart === undefined ? existing.plannedStart : data.plannedStart;
      const end = data.plannedEnd === undefined ? existing.plannedEnd : data.plannedEnd;
      if ((data.plannedStart || data.plannedEnd) && start && end && start > end) {
        throw new Refused("Start date must not be after the end date");
      }
      if (data.workstreamId) await checkWorkstream(tx, data.workstreamId, existing.teamId);
      // Blocked needs a reason and what it waits on, which the block route
      // takes; a bare status change would skip both.
      if (data.status === "BLOCKED" && existing.status !== "BLOCKED") {
        throw new Refused("Say why it is blocked and what it is waiting on: move it to Blocked on the board.");
      }

      // Progress follows status and the checklist; see deriveProgress. A
      // progress value in the request is only honoured for a task with no
      // checklist, since otherwise the checklist is the authority.
      const progress = deriveProgress(
        data.status ?? existing.status,
        existing.subtasks,
        data.progress ?? existing.progress,
      );

      // Record when work really started and finished, so completed tasks can
      // be drawn where they happened rather than at today's date. actualStart
      // is only ever set once: a card bouncing back into progress must not
      // overwrite the day the work actually began.
      const becomesDone = data.status === "DONE";
      const timestamps: { actualStart?: Date; actualEnd?: Date | null } = {};
      if (
        (data.status === "IN_PROGRESS" || becomesDone) &&
        !existing.actualStart
      ) {
        timestamps.actualStart = new Date();
      }
      if (becomesDone) timestamps.actualEnd = new Date();
      else if (data.status !== undefined) timestamps.actualEnd = null;

      const updated = await tx.task.update({
        where: { id },
        data: { ...data, progress, ...timestamps },
      });

      // Blocking: see src/lib/blocking.ts. Moved out of Blocked by hand, it is
      // unblocked; and a task this one was blocking may now be free.
      if (data.status !== undefined && data.status !== existing.status) {
        if (existing.status === "BLOCKED") {
          await unblock(tx, id, { kind: "moved", to: data.status, byName: actor?.name ?? null }, actor?.id);
        }
        await releaseBlocked(tx, await blockedBehind(tx, [id]), actor?.id);
      }
      return updated;
    });
    // Only fields the Google Sheet holds are worth a sync; reordering a card
    // within its column changes nothing the sheet can see.
    if (SHEET_FIELDS.some((field) => field in parsed.data)) pokeSheet("website");
    return NextResponse.json(task);
  } catch (error) {
    if (error instanceof Refused) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof MissingReferenceError || isMissingReference(error)) {
      return NextResponse.json({ error: new MissingReferenceError().message }, { status: 400 });
    }
    console.error("Failed to update task", error);
    return NextResponse.json({ error: "Could not update task" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireWriteAccess();
  if (denied) return denied;
  // Checked here, not just by hiding the button: the board only shows what
  // the server would allow.
  if (!mayDeleteTasks(await currentViewer())) {
    return NextResponse.json(
      { error: "Only project leads, team leads and technical advisors can delete tasks." },
      { status: 403 },
    );
  }
  const { id } = await context.params;
  const actor = (await currentViewer()).member;
  try {
    await prisma.$transaction(async (tx) => {
      // Anything this task was blocking may be free once it has gone.
      const waiting = await blockedBehind(tx, [id]);
      const removed = await tx.task.delete({ where: { id } });
      await releaseBlocked(tx, waiting, actor?.id);
      // Remembered so the task's row is removed from the Google Sheet rather
      // than read back in as a new task, and so its key is never reissued.
      await tx.syncTombstone.upsert({
        where: { ref: removed.key },
        create: { ref: removed.key },
        update: {},
      });
    });
    pokeSheet("website");
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    // P2025: no such task -- already deleted, e.g. from the sheet. The
    // drawer treats that as done, so it must not be confused with a failure.
    if ((error as { code?: string } | null)?.code === "P2025") {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }
    console.error("Failed to delete task", error);
    return NextResponse.json({ error: "Could not delete task" }, { status: 500 });
  }
}
