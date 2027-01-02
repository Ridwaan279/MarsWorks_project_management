/**
 * Making a task: the one way in, whether it comes from the New task dialog or
 * from an AI app someone has connected (src/lib/ai/tools.ts).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/db";
import { pokeSheet } from "@/lib/sheets/poke";
import { keyAllocator } from "@/lib/task-keys";
import { isPlausibleDay } from "@/lib/dates";
import { PROJECT_STAGES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/domain";

/** A YYYY-MM-DD day, as the date inputs produce. */
export const plannedDay = z
  .string()
  .date()
  .refine(isPlausibleDay, "Check the year: dates must be between 2020 and 2040.");

export const httpUrl = z
  .string()
  .trim()
  .max(2000, "That link is too long.")
  .url()
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Link must start with http:// or https://",
  });

export const newTask = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).optional(),
    teamId: z.string().min(1),
    // Not Blocked: that needs a reason and what it waits on, given by moving
    // the task there once it exists (src/lib/blocking.ts).
    status: z
      .enum(TASK_STATUSES)
      .refine((s) => s !== "BLOCKED", "A new task cannot start Blocked: create it, then move it to Blocked.")
      .default("BACKLOG"),
    priority: z.enum(TASK_PRIORITIES).default("MEDIUM"),
    assigneeIds: z.array(z.string().min(1)).max(40).optional(),
    milestoneId: z.string().nullable().optional(),
    workstreamId: z.string().nullable().optional(),
    stage: z.enum(PROJECT_STAGES).nullable().optional(),
    ownerLabel: z.string().max(200).nullable().optional(),
    notes: z.string().max(10_000).nullable().optional(),
    estimateDays: z.number().int().min(0).max(365).default(1),
    progress: z.number().int().min(0).max(100).default(0),
    // Plain YYYY-MM-DD, as the date inputs produce.
    plannedStart: plannedDay.nullable().optional(),
    plannedEnd: plannedDay.nullable().optional(),
    links: z.array(z.object({ label: z.string().trim().max(120), url: httpUrl })).max(20).optional(),
    subtasks: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  })
  .refine(
    (v) =>
      !v.plannedStart ||
      !v.plannedEnd ||
      new Date(v.plannedStart) <= new Date(v.plannedEnd),
    { message: "Start date must not be after the end date", path: ["plannedEnd"] },
  );

export type NewTask = z.output<typeof newTask>;

export class UnknownTeamError extends Error {}

/** Something it points at -- a person, milestone or workstream -- has gone. */
export class MissingReferenceError extends Error {
  constructor() {
    super("A person, milestone or workstream chosen here no longer exists. Reload the page and choose again.");
  }
}

/** What the database says when that happens: nothing to connect to, or a broken reference. */
export function isMissingReference(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "P2025" || code === "P2003";
}

/** Refuse a workstream belonging to another sub-team. */
export async function checkWorkstream(tx: Prisma.TransactionClient, workstreamId: string, teamId: string) {
  const workstream = await tx.workstream.findUnique({ where: { id: workstreamId }, select: { teamId: true } });
  if (workstream?.teamId !== teamId) throw new MissingReferenceError();
}

/**
 * Task keys are per-team sequential (CHS-1, CHS-2). Generated inside the same
 * transaction as the insert so two people adding a card at once cannot collide.
 */
export async function createTask(data: NewTask) {
  const task = await prisma.$transaction(async (tx) => {
    const team = await tx.team.findUnique({ where: { id: data.teamId } });
    if (!team) throw new UnknownTeamError();
    if (data.workstreamId) await checkWorkstream(tx, data.workstreamId, team.id);

    const nextKey = await keyAllocator(tx, team.key);

    // New cards land at the top of their column.
    const first = await tx.task.findFirst({
      where: { status: data.status },
      orderBy: { boardOrder: "asc" },
      select: { boardOrder: true },
    });

    // Keep status and progress in step from the outset, the same way an
    // update does, rather than letting a task be created at 100% and To do.
    const done = data.status === "DONE" || data.progress === 100;

    return tx.task.create({
      data: {
        key: nextKey(),
        title: data.title,
        description: data.description || null,
        notes: data.notes || null,
        ownerLabel: data.ownerLabel || null,
        teamId: team.id,
        status: done ? "DONE" : data.status,
        priority: data.priority,
        stage: data.stage ?? null,
        assignees: data.assigneeIds?.length
          ? { connect: data.assigneeIds.map((id) => ({ id })) }
          : undefined,
        milestoneId: data.milestoneId || null,
        workstreamId: data.workstreamId || null,
        estimateDays: data.estimateDays,
        progress: done ? 100 : data.progress,
        plannedStart: data.plannedStart ? new Date(data.plannedStart) : null,
        plannedEnd: data.plannedEnd ? new Date(data.plannedEnd) : null,
        actualEnd: done ? new Date() : null,
        boardOrder: (first?.boardOrder ?? 1000) - 1000,
        links: data.links?.length
          ? {
              create: data.links.map((link) => ({
                // A URL with no label is far more common than the reverse,
                // so fall back to the hostname rather than rejecting it.
                label: link.label || hostnameOf(link.url),
                url: link.url,
              })),
            }
          : undefined,
        subtasks: data.subtasks?.length
          ? {
              create: data.subtasks.map((title, index) => ({
                title,
                position: index,
              })),
            }
          : undefined,
      },
    });
  });

  pokeSheet("website");
  return task;
}

/** What to call a link nobody named. */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
}
