"use client";

import { useEffect, useRef, useState } from "react";
import { PRIORITY_LABEL, TASK_PRIORITIES, type TaskPriority, type TaskStatus } from "@/lib/domain";
import type { MemberView, TaskView, TeamView } from "@/lib/project";
import { AssigneePicker } from "./AssigneePicker";
import { BUTTON_DANGER, BUTTON_OUTLINE, BUTTON_PLAIN, DIALOG_PANEL, DIALOG_TITLE, FIELD, LABEL, PRIORITY_COLOUR, SEGMENTS, segment } from "./ui";

/** What a task can be blocked on: a task made here, or one that exists. */
type Blocker =
  | { kind: "new"; key: number; title: string; teamId: string; priority: TaskPriority; assigneeIds: string[] }
  | { kind: "existing"; key: number; taskId: string };

/** Done and In review clear a block, so they cannot be what one waits on. */
const CLEARED: TaskStatus[] = ["DONE", "IN_REVIEW"];

/** What the board needs to know once a task is blocked. */
export interface Blocked {
  reason: string;
  /** Tasks made here to clear the block, so the board can say where they went. */
  created: { id: string; key: string; title: string; teamId: string }[];
}

/**
 * Moving a task to Blocked asks why, and optionally what it is waiting on: a
 * new task for whatever needs doing (with a priority saying how urgent it is,
 * and the people who will do it), or a task that already exists. With those,
 * the task goes back to In progress by itself once all of them are Done or In
 * review; see src/lib/blocking.ts. With only a reason it stays Blocked until
 * someone moves it on. Cancelling leaves the task where it was.
 */
export function BlockDialog({
  task,
  teams,
  members,
  allTasks,
  onCancel,
  onBlocked,
}: {
  task: TaskView;
  teams: TeamView[];
  members: MemberView[];
  allTasks: TaskView[];
  onCancel: () => void;
  onBlocked: (blocked: Blocked) => void;
}) {
  const blankWith = (key: number): Blocker => ({
    kind: "new",
    key,
    title: "",
    teamId: task.teamId,
    priority: "MEDIUM",
    assigneeIds: [],
  });
  // Keys for blockers added later; the first is 0.
  const nextKey = useRef(1);
  const blank = () => blankWith(nextKey.current++);
  // Already Blocked: this adds to what it waits on, and can reword the reason.
  const already = task.status === "BLOCKED";
  const [reason, setReason] = useState(task.flagReason ?? "");
  const [blockers, setBlockers] = useState<Blocker[]>(() => [blankWith(0)]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    reasonRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Above the task panel: Escape closes this, not both.
        event.stopImmediatePropagation();
        onCancel();
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const update = (key: number, change: Partial<Blocker>) =>
    setBlockers((list) => list.map((b) => (b.key === key ? ({ ...b, ...change } as Blocker) : b)));

  const chosen = new Set(blockers.flatMap((b) => (b.kind === "existing" ? [b.taskId] : [])));
  const candidates = allTasks
    .filter(
      (t) =>
        t.id !== task.id &&
        !CLEARED.includes(t.status) &&
        // Already waited on: nothing to add.
        !task.blockedBy.some((d) => d.id === t.id && d.blocking),
    )
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason.trim()) return setError("Say why it is blocked.");
    // A new-task line left exactly as it came is not one: blocking with just a
    // reason needs no extra step. One started and not finished is a mistake.
    const sending = blockers.filter((b) => !(b.kind === "new" && !b.title.trim() && b.assigneeIds.length === 0));
    for (const b of sending) {
      if (b.kind === "new" && !b.title.trim()) return setError("Give the new task a title, or remove it.");
      if (b.kind === "existing" && !b.taskId) return setError("Choose the task it is waiting on, or remove that line.");
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/tasks/${task.id}/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: reason.trim(),
          blockers: sending.map((b) =>
            b.kind === "new"
              ? { kind: "new", title: b.title.trim(), teamId: b.teamId, priority: b.priority, assigneeIds: b.assigneeIds }
              : { kind: "existing", taskId: b.taskId },
          ),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(body?.error ?? "Could not block that task. Try again in a moment.");
        return;
      }
      const body = await response.json().catch(() => null);
      onBlocked({ reason: reason.trim(), created: body?.created ?? [] });
    } catch {
      setError("Could not block that task: check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="block-heading" className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4">
      <button type="button" aria-label="Cancel" onClick={onCancel} className="absolute inset-0 bg-black/55" />
      <form
        onSubmit={submit}
        // Typing a fix clears the last complaint rather than leaving it up.
        onChange={() => setError(null)}
        className={`flex max-h-[calc(100dvh-1.5rem)] max-w-xl flex-col ${DIALOG_PANEL}`}
      >
        <div className="space-y-1 border-b border-line px-5 pt-5 pb-4">
          <h2 id="block-heading" className={DIALOG_TITLE}>
            {already ? "Add what it is waiting on" : "Block this task"}
          </h2>
          <p className="truncate text-sm text-ink-2">
            <span className="tabular-nums" translate="no">{task.key}</span> {task.title}
          </p>
        </div>

        <div className="selectable min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <div className="space-y-1.5">
            <label htmlFor="block-reason" className={LABEL}>
              Why is it blocked?
            </label>
            <textarea
              ref={reasonRef}
              id="block-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              required
              placeholder="e.g. Can't test until the motor drivers arrive"
              className={`${FIELD} resize-y`}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className={LABEL}>
              What is it waiting on? <span className="font-normal text-ink-2">Optional</span>
            </legend>
            <p className="text-sm text-ink-2 text-pretty">
              Their sub-team&apos;s lead is told. When it is Done or In review, this task goes back to In
              progress by itself.
            </p>

            {blockers.map((b, i) => (
              <div
                key={b.key}
                className="space-y-4 rounded-lg bg-surface p-4"
              >
                <div className="flex items-center gap-2">
                  <div role="group" aria-label={`Blocker ${i + 1}`} className={`h-9 ${SEGMENTS}`}>
                    {(["new", "existing"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        aria-pressed={b.kind === kind}
                        onClick={() =>
                          setBlockers((list) =>
                            list.map((x) =>
                              x.key !== b.key || x.kind === kind
                                ? x
                                : kind === "new"
                                  ? blankWith(x.key)
                                  : { kind: "existing", key: x.key, taskId: "" },
                            ),
                          )
                        }
                        className={segment(b.kind === kind)}
                      >
                        {kind === "new" ? "New task" : "Existing task"}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setBlockers((list) => list.filter((x) => x.key !== b.key))}
                    className={`-mr-2 ml-auto ${BUTTON_PLAIN}`}
                  >
                    Remove
                  </button>
                </div>

                {b.kind === "new" ? (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor={`blocker-title-${b.key}`} className={LABEL}>
                        What needs doing
                      </label>
                      <input
                        id={`blocker-title-${b.key}`}
                        value={b.title}
                        onChange={(e) => update(b.key, { title: e.target.value })}
                        maxLength={200}
                        autoComplete="off"
                        placeholder="e.g. Order the motor drivers"
                        className={FIELD}
                      />
                    </div>
                    <div className="grid gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor={`blocker-team-${b.key}`} className={LABEL}>
                          Sub-team
                        </label>
                        <select
                          id={`blocker-team-${b.key}`}
                          value={b.teamId}
                          onChange={(e) => update(b.key, { teamId: e.target.value })}
                          className={FIELD}
                        >
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <span id={`blocker-priority-${b.key}`} className={LABEL}>
                          Priority
                        </span>
                        <div role="radiogroup" aria-labelledby={`blocker-priority-${b.key}`} className="grid grid-cols-4 gap-1.5">
                          {TASK_PRIORITIES.map((p) => (
                            <button
                              key={p}
                              type="button"
                              role="radio"
                              aria-checked={b.priority === p}
                              onClick={() => update(b.key, { priority: p })}
                              className="h-9 rounded-md border px-1 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              style={
                                b.priority === p
                                  ? {
                                      color: PRIORITY_COLOUR[p],
                                      borderColor: PRIORITY_COLOUR[p],
                                      backgroundColor: `color-mix(in srgb, ${PRIORITY_COLOUR[p]} 16%, transparent)`,
                                    }
                                  : { borderColor: "var(--color-border-strong)", color: "var(--color-text-secondary)" }
                              }
                            >
                              {PRIORITY_LABEL[p]}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <AssigneePicker
                      id={`blocker-people-${b.key}`}
                      members={members}
                      teams={teams}
                      teamId={b.teamId}
                      value={b.assigneeIds}
                      onChange={(assigneeIds) => update(b.key, { assigneeIds })}
                    />
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <label htmlFor={`blocker-task-${b.key}`} className={LABEL}>
                      The task it is waiting on
                    </label>
                    <select
                      id={`blocker-task-${b.key}`}
                      value={b.taskId}
                      onChange={(e) => update(b.key, { taskId: e.target.value })}
                      className={FIELD}
                    >
                      <option value="">Choose a task…</option>
                      {candidates
                        .filter((t) => t.id === b.taskId || !chosen.has(t.id))
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.key}: {t.title}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            ))}

            <button
              type="button"
              onClick={() => setBlockers((list) => [...list, blank()])}
              className={BUTTON_OUTLINE}
            >
              {blockers.length === 0 ? "Add a task" : "Add another task"}
            </button>
          </fieldset>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          <p role="alert" className="mr-auto min-w-0 text-sm text-danger">
            {error}
          </p>
          <button
            type="button"
            onClick={onCancel}
            className={BUTTON_PLAIN}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className={BUTTON_DANGER}
          >
            {saving ? "Saving…" : already ? "Save" : "Block task"}
          </button>
        </div>
      </form>
    </div>
  );
}
