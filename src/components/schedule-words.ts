/**
 * The schedule in words: what the task panel, timeline and cards say about a
 * task's dates, and where each number comes from. Kept in one place so the
 * same idea is never called two names ("float" here, "slack" there).
 */
import { formatDay } from "@/lib/dates";
import type { TaskStatus } from "@/lib/domain";
import { LATE_AFTER_DAYS, type NeedsUpdate, type ScheduledTask } from "@/lib/schedule";

const day = (d: Date | string) => formatDay(d, "d MMM");
const days = (n: number) => `${n} ${Math.abs(n) === 1 ? "day" : "days"}`;

/** Spare time, as a short label. */
export function spareTimeLabel(slackDays: number): string {
  if (slackDays > 0) return `${days(slackDays)} spare`;
  if (slackDays === 0) return "No spare time";
  return `${days(-slackDays)} too late`;
}

export interface TaskRef {
  key: string;
  title: string;
}

/** Why the task is expected when it is. */
export function expectedReason(
  scheduled: Pick<ScheduledTask, "expectedBecause" | "earliestStart">,
  plannedEnd: Date | string | null,
  taskById: (id: string) => TaskRef | undefined,
): string {
  const because = scheduled.expectedBecause;
  switch (because.kind) {
    case "done":
      return "Done.";
    case "plan":
      return "On its planned dates.";
    case "overdue":
      return plannedEnd
        ? `Its planned end (${day(plannedEnd)}) has passed and it isn't marked Done, so it's due now.`
        : "It isn't marked Done, so it's due now.";
    case "waits": {
      const before = taskById(because.taskId);
      return before
        ? `It waits on ${before.key} (${before.title}), which isn't expected to finish until ${day(scheduled.earliestStart)}. It keeps its planned length from then.`
        : "It waits on a task that is expected to finish late.";
    }
    case "estimate":
      return "It has no planned dates, so it's expected from today for its estimated length.";
    case "notBefore":
      return `It can't start before ${day(scheduled.earliestStart)}.`;
  }
}

/** Whether a task with a planned end is late, and why that is the answer. */
export function lateReason(scheduled: Pick<ScheduledTask, "planVarianceDays" | "lateDays">, status: TaskStatus): string {
  const over = scheduled.planVarianceDays ?? 0;
  if (scheduled.lateDays > 0) return `${days(scheduled.lateDays)} past its planned end. Late means more than ${LATE_AFTER_DAYS}.`;
  if (over <= 0) return "Expected to finish by its planned end date.";
  if (status === "TODO" || status === "BACKLOG") return "It hasn't started, so it isn't counted as late.";
  if (status === "IN_REVIEW") return "The work is done and waiting for review, so it isn't counted as late.";
  return `Expected ${days(over)} after its planned end. It counts as late once it is more than ${LATE_AFTER_DAYS} days past it.`;
}

/** What has been left alone, in a few words. */
export function needsUpdateLabel(update: NeedsUpdate): string {
  return update.why === "notStarted" ? `Due to start ${day(update.since)}` : `In review, due ${day(update.since)}`;
}

/** Why a card needs an update, and what to do about it. */
export function needsUpdateReason(update: NeedsUpdate): string {
  return update.why === "notStarted"
    ? `It was due to start ${days(update.days)} ago and hasn't. If it has, move it to In progress; if not, give it new dates.`
    : `It was due ${days(update.days)} ago and is still in review. Move it to Done, or back to In progress.`;
}

/** What the task's spare time is measured to, and what happens if it runs over. */
export function spareTimeReason(
  scheduled: Pick<ScheduledTask, "slackDays" | "latestFinish" | "limitedBy">,
  taskById: (id: string) => TaskRef | undefined,
  milestoneName: (id: string) => string | undefined,
): string {
  const by = scheduled.limitedBy;
  const deadline = day(scheduled.latestFinish);
  const what =
    by.kind === "task"
      ? (() => {
          const next = taskById(by.taskId);
          return next ? `${next.key} (${next.title}), which waits on it, has to start` : "a task waiting on it has to start";
        })()
      : by.kind === "milestone"
        ? `the ${milestoneName(by.milestoneId) ?? "milestone"} milestone it feeds is due`
        : "the project's last piece of work is expected to finish";
  if (scheduled.slackDays > 0) return `It can finish as late as ${deadline}, when ${what}, without holding anything up.`;
  if (scheduled.slackDays === 0) {
    return by.kind === "project"
      ? "It's among the last work in the project, so if it runs late, so does the project."
      : `It needs to finish by ${deadline}, when ${what}: if it runs late, so does that.`;
  }
  return `It's expected after ${deadline}, when ${what}, so it will hold that up.`;
}
