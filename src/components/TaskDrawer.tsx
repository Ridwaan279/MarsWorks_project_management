"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/domain";
import type {
  MemberView,
  MilestoneView,
  TaskView,
  TeamView,
  WorkstreamView,
} from "@/lib/project";
import { formatDay } from "@/lib/dates";
import type { ScheduledTask } from "@/lib/schedule";
import { expectedReason, lateReason, needsUpdateLabel, needsUpdateReason, spareTimeLabel, spareTimeReason } from "./schedule-words";
import { AssigneePicker } from "./AssigneePicker";
import { AutoGrowTextarea } from "./AutoGrowTextarea";
import { ConfirmDialog } from "./ConfirmDialog";
import { BUTTON_ICON, BUTTON_OUTLINE, BUTTON_PLAIN, BUTTON_PRIMARY, CrossIcon, FIELD, LABEL, PRIORITY_COLOUR, PriorityText, ProgressBar, StatusText, TeamDot, teamInk } from "./ui";
import { NO_PENDING, rebaseDraft, refusal, type PendingChanges } from "./task-draft";

interface DrawerProps {
  canEdit: boolean;
  task: TaskView;
  teams: TeamView[];
  members: MemberView[];
  milestones: MilestoneView[];
  workstreams: WorkstreamView[];
  /** Every task on the board, so this one can be made to wait on another. */
  allTasks: TaskView[];
  scheduled: ScheduledTask | undefined;
  onClose: () => void;
  /** Save pressed and accepted: the task as saved. */
  onSaved: (task: TaskView) => void;
  /**
   * A checklist item, link or dependency the server has accepted, as a change
   * to apply to the board's own copy of the task. A change rather than a
   * whole task, so unsaved field edits in the panel never reach the board,
   * and two changes finishing together cannot undo one another.
   */
  onChanged?: (taskId: string, change: (current: TaskView) => TaskView) => void;
  /** Choosing Blocked: the board asks why and what on (see BlockDialog). */
  onBlock?: () => void;
  /** Open another task in the panel: what this one waits on, or blocks. */
  onOpenTask?: (taskId: string) => void;
  /**
   * The task is gone from the database; the drawer is about to close. Left
   * out for people who may not delete tasks, which hides the Delete button.
   */
  onDeleted?: (task: TaskView) => void;
}


/** <input type="date"> speaks YYYY-MM-DD; the API and the model speak Date. */
function toDateInput(value: Date | string | null): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

/** A collapsed section. Native <details> so it works without JavaScript and
 *  is keyboard-operable for free. */
function Disclosure({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <details className="border-t border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded py-3.5 text-sm font-medium text-ink transition-colors hover:text-accent [&::-webkit-details-marker]:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <svg
          viewBox="0 0 16 16"
          aria-hidden
          className="h-4 w-4 shrink-0 text-ink-2 transition-transform [details[open]>summary>&]:rotate-90"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6.5 4.5 3.5 3.5-3.5 3.5" />
        </svg>
        <span className="flex-1">{title}</span>
        {badge ? (
          <span className="font-normal tabular-nums text-ink-2">{badge}</span>
        ) : null}
      </summary>
      <div className="space-y-4 pb-5">{children}</div>
    </details>
  );
}

/** What people write at length, and would mind losing. */
const TEXT_FIELDS = ["title", "description", "notes"] as const;

export function TaskDrawer({
  canEdit,
  task,
  teams,
  members,
  milestones,
  workstreams,
  allTasks,
  scheduled,
  onClose,
  onSaved,
  onChanged,
  onBlock,
  onOpenTask,
  onDeleted,
}: DrawerProps) {
  const [draft, setDraft] = useState(task);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [dependencyId, setDependencyId] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);

  // Checklist, link and dependency changes on their way to the server. They
  // show at once, and survive the board reloading before they have landed.
  const [pending, setPending] = useState<PendingChanges>(NO_PENDING);
  // One request at a time per item, in the order they were made: ticking and
  // unticking quickly must not arrive at the server the other way round.
  const queues = useRef(new Map<string, Promise<void>>());
  function inTurn(id: string, run: () => Promise<void>): Promise<void> {
    const next = (queues.current.get(id) ?? Promise.resolve()).then(run, run);
    queues.current.set(id, next);
    return next;
  }

  const router = useRouter();
  // The text each edit started from. It stays put when the board reloads under
  // a half-written change, so saving over someone else's is still noticed.
  const [startedFrom, setStartedFrom] = useState<Pick<TaskView, (typeof TEXT_FIELDS)[number]>>(task);
  const [seenTask, setSeenTask] = useState(task);
  if (task !== seenTask) {
    setSeenTask(task);
    const from = { title: task.title, description: task.description, notes: task.notes };
    for (const field of TEXT_FIELDS) {
      if (draft[field] !== seenTask[field]) Object.assign(from, { [field]: startedFrom[field] });
    }
    setStartedFrom(from);
    setDraft(rebaseDraft(draft, seenTask, task, pending));
  }

  /** Tell the board about a change the server has accepted. */
  function confirmed(change: (current: TaskView) => TaskView) {
    if (onChanged) onChanged(task.id, change);
    else onSaved(change(task));
  }

  /** Send a change; the response, or null when it never arrived. */
  async function send(url: string, method: string, body?: unknown): Promise<Response | null> {
    try {
      return await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return null;
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const team = teams.find((t) => t.id === draft.teamId);
  const teamWorkstreams = workstreams.filter((w) => w.teamId === draft.teamId);

  const dirty =
    draft.title !== task.title ||
    draft.description !== task.description ||
    draft.status !== task.status ||
    draft.priority !== task.priority ||
    !sameMembers(draft.assigneeIds, task.assigneeIds) ||
    draft.milestoneId !== task.milestoneId ||
    draft.workstreamId !== task.workstreamId ||
    draft.ownerLabel !== task.ownerLabel ||
    draft.notes !== task.notes ||
    toDateInput(draft.plannedStart) !== toDateInput(task.plannedStart) ||
    toDateInput(draft.plannedEnd) !== toDateInput(task.plannedEnd);

  async function save() {
    setSaving(true);
    setError(null);
    // Only what was changed here. Sending every field wrote back whatever the
    // panel last saw: a task blocked a moment earlier, or moved by someone
    // else or in the Google Sheet while the panel was open, was put back.
    const changes: Record<string, unknown> = {};
    if (draft.title !== task.title) changes.title = draft.title;
    if (draft.description !== task.description) changes.description = draft.description;
    if (draft.status !== task.status) changes.status = draft.status;
    if (draft.priority !== task.priority) changes.priority = draft.priority;
    if (!sameMembers(draft.assigneeIds, task.assigneeIds)) changes.assigneeIds = draft.assigneeIds;
    if (draft.milestoneId !== task.milestoneId) changes.milestoneId = draft.milestoneId;
    if (draft.workstreamId !== task.workstreamId) changes.workstreamId = draft.workstreamId;
    if (draft.ownerLabel !== task.ownerLabel) changes.ownerLabel = draft.ownerLabel || null;
    if (draft.notes !== task.notes) changes.notes = draft.notes || null;
    if (
      toDateInput(draft.plannedStart) !== toDateInput(task.plannedStart) ||
      toDateInput(draft.plannedEnd) !== toDateInput(task.plannedEnd)
    ) {
      // Both, so the server can check the start is not after the end.
      changes.plannedStart = toDateInput(draft.plannedStart) || null;
      changes.plannedEnd = toDateInput(draft.plannedEnd) || null;
    }
    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...changes,
          // So it is refused, not overwritten, if someone else got there first.
          was: Object.fromEntries(TEXT_FIELDS.filter((k) => k in changes).map((k) => [k, startedFrom[k]])),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const fields = body?.details?.fieldErrors;
        // Someone else's version, ready for when the task is opened again.
        if (response.status === 409) router.refresh();
        setError(
          fields?.plannedEnd?.[0] ??
            fields?.plannedStart?.[0] ??
            (body?.error && [400, 409].includes(response.status) && !body.details
              ? body.error
              : await refusal(new Response(JSON.stringify(body), { status: response.status }), "the task")),
        );
        return;
      }
      // The board's copy, with just what was saved; the reload brings the rest.
      const saved = { ...task };
      for (const field of Object.keys(changes) as (keyof TaskView)[]) {
        (saved as Record<string, unknown>)[field] = draft[field];
      }
      onSaved(saved);
      onClose();
    } catch (cause) {
      console.error("Failed to save task", cause);
      setError("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  /*
   * The server records the task's key as it deletes it, which is what tells
   * the Google Sheets sync to remove the task's row rather than read the row
   * back in as a new task -- and keeps the key from ever being reissued.
   */
  async function deleteTask() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/tasks/${task.id}`, { method: "DELETE" });
      // 404: already deleted, from the sheet or another tab. Same end state.
      if (!response.ok && response.status !== 404) {
        const body = await response.json().catch(() => null);
        setDeleteError(
          response.status === 403 && body?.error
            ? body.error
            : "Could not delete the task. Check your connection and try again.",
        );
        return;
      }
      setConfirmingDelete(false);
      onDeleted?.(task);
    } catch (cause) {
      console.error("Failed to delete task", cause);
      setDeleteError("Could not delete the task. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  function cancelDelete() {
    setConfirmingDelete(false);
    setDeleteError(null);
    deleteButtonRef.current?.focus();
  }

  async function addLink(event: React.FormEvent) {
    event.preventDefault();
    if (!linkUrl.trim()) return;
    // A URL with no label is far more common than the reverse, so fall back to
    // the hostname rather than rejecting it.
    let label = linkLabel.trim();
    if (!label) {
      try {
        label = new URL(linkUrl.trim()).hostname.replace(/^www\./, "");
      } catch {
        label = "Link";
      }
    }
    const response = await send(`/api/tasks/${task.id}/links`, "POST", { label, url: linkUrl.trim() });
    if (!response?.ok) {
      setError(
        response?.status === 400 ? "Links must start with http:// or https://" : await refusal(response, "that link"),
      );
      return;
    }
    const created = await response.json();
    const link = { id: created.id, label: created.label, url: created.url };
    setDraft((d) => ({ ...d, links: [...d.links, link] }));
    confirmed((t) => ({ ...t, links: [...t.links, link] }));
    setLinkLabel("");
    setLinkUrl("");
    setError(null);
  }

  function removeLink(linkId: string) {
    const link = draft.links.find((l) => l.id === linkId);
    if (!link) return;
    setPending((p) => ({ ...p, removed: [...p.removed, linkId] }));
    setDraft((d) => ({ ...d, links: d.links.filter((l) => l.id !== linkId) }));
    void inTurn(linkId, async () => {
      const response = await send(`/api/links/${linkId}`, "DELETE");
      setPending((p) => ({ ...p, removed: p.removed.filter((id) => id !== linkId) }));
      // 404: gone already, which is what was wanted.
      if (response?.ok || response?.status === 404) {
        confirmed((t) => ({ ...t, links: t.links.filter((l) => l.id !== linkId) }));
        return;
      }
      setDraft((d) => ({ ...d, links: [...d.links, link] }));
      setError(await refusal(response, "that change"));
    });
  }

  async function addSubtask(event: React.FormEvent) {
    event.preventDefault();
    const title = subtaskTitle.trim();
    if (!title) return;
    const response = await send(`/api/tasks/${task.id}/subtasks`, "POST", { title });
    if (!response?.ok) {
      setError(await refusal(response, "that checklist item"));
      return;
    }
    const created = await response.json();
    const item = { id: created.id, title: created.title, done: created.done };
    setDraft((d) => ({ ...d, subtasks: [...d.subtasks, item] }));
    confirmed((t) => ({ ...t, subtasks: [...t.subtasks, item] }));
    setSubtaskTitle("");
    setError(null);
  }

  /*
   * Ticked on screen at once; the board hears of it only once the server has
   * it. Telling the board first had it reload the task from the server while
   * the tick was still on its way -- and put the old, unticked list back.
   */
  function toggleSubtask(subtaskId: string, done: boolean) {
    const tick = (list: TaskView["subtasks"], value: boolean) =>
      list.map((st) => (st.id === subtaskId ? { ...st, done: value } : st));
    setPending((p) => ({ ...p, done: { ...p.done, [subtaskId]: done } }));
    setDraft((d) => ({ ...d, subtasks: tick(d.subtasks, done) }));
    void inTurn(subtaskId, async () => {
      const response = await send(`/api/subtasks/${subtaskId}`, "PATCH", { done });
      // Still pending only if a later tick on the same item replaced this one.
      setPending((p) => {
        if (p.done[subtaskId] !== done) return p;
        const rest = { ...p.done };
        delete rest[subtaskId];
        return { ...p, done: rest };
      });
      if (response?.ok) {
        confirmed((t) => ({ ...t, subtasks: tick(t.subtasks, done) }));
        return;
      }
      setDraft((d) => ({ ...d, subtasks: tick(d.subtasks, !done) }));
      setError(await refusal(response, "that tick"));
    });
  }

  function removeSubtask(subtaskId: string) {
    const index = draft.subtasks.findIndex((st) => st.id === subtaskId);
    if (index < 0) return;
    const item = draft.subtasks[index];
    setPending((p) => ({ ...p, removed: [...p.removed, subtaskId] }));
    setDraft((d) => ({ ...d, subtasks: d.subtasks.filter((st) => st.id !== subtaskId) }));
    void inTurn(subtaskId, async () => {
      const response = await send(`/api/subtasks/${subtaskId}`, "DELETE");
      setPending((p) => ({ ...p, removed: p.removed.filter((id) => id !== subtaskId) }));
      if (response?.ok || response?.status === 404) {
        confirmed((t) => ({ ...t, subtasks: t.subtasks.filter((st) => st.id !== subtaskId) }));
        return;
      }
      setDraft((d) => {
        const list = [...d.subtasks];
        list.splice(Math.min(index, list.length), 0, item);
        return { ...d, subtasks: list };
      });
      setError(await refusal(response, "that change to the checklist"));
    });
  }

  async function addDependency(event: React.FormEvent) {
    event.preventDefault();
    if (!dependencyId) return;
    const response = await send(`/api/tasks/${task.id}/dependencies`, "POST", { predecessorId: dependencyId });
    if (!response?.ok) {
      // The API explains a refused link (a loop, a duplicate); it is more
      // useful than anything this component could guess.
      const body = response?.status === 400 || response?.status === 409 ? await response.json().catch(() => null) : null;
      setError(body?.error ?? (await refusal(response, "that dependency")));
      return;
    }
    const created = await response.json();
    const predecessor = allTasks.find((t) => t.id === dependencyId);
    if (predecessor) {
      const dep = {
        depId: created.id,
        id: predecessor.id,
        key: predecessor.key,
        title: predecessor.title,
        teamId: predecessor.teamId,
      };
      setDraft((d) => ({ ...d, blockedBy: [...d.blockedBy, dep] }));
      confirmed((t) => ({ ...t, blockedBy: [...t.blockedBy, dep] }));
    }
    setDependencyId("");
    setError(null);
  }

  function removeDependency(depId: string) {
    const before = { blockedBy: draft.blockedBy, blocks: draft.blocks };
    const without = <T extends { blockedBy: TaskView["blockedBy"]; blocks: TaskView["blocks"] }>(t: T): T => ({
      ...t,
      blockedBy: t.blockedBy.filter((d) => d.depId !== depId),
      blocks: t.blocks.filter((d) => d.depId !== depId),
    });
    setPending((p) => ({ ...p, removed: [...p.removed, depId] }));
    setDraft(without);
    void inTurn(depId, async () => {
      const response = await send(`/api/dependencies/${depId}`, "DELETE");
      setPending((p) => ({ ...p, removed: p.removed.filter((id) => id !== depId) }));
      if (response?.ok || response?.status === 404) {
        confirmed(without);
        return;
      }
      setDraft((d) => ({ ...d, ...before }));
      setError(await refusal(response, "that change"));
    });
  }

  const doneSubtasks = draft.subtasks.filter((st) => st.done).length;

  // Blocking; see src/lib/blocking.ts.
  const blockedByName = task.blockedByMemberId
    ? members.find((m) => m.id === task.blockedByMemberId)?.name
    : undefined;
  const waitingOn = task.blockedBy
    .filter((d) => d.blocking)
    .map((d) => {
      const other = allTasks.find((t) => t.id === d.id);
      return { ...d, status: other?.status, priority: other?.priority };
    });
  const holdingUp =
    task.status === "DONE" || task.status === "IN_REVIEW" ? [] : task.blocks.filter((d) => d.blocking);

  // Anything already linked either way is left out, as is the task itself;
  // the API refuses those, and offering them just invites the error.
  const linkedIds = new Set([
    task.id,
    ...draft.blockedBy.map((d) => d.id),
    ...draft.blocks.map((d) => d.id),
  ]);
  const dependencyOptions = allTasks
    .filter((t) => !linkedIds.has(t.id))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close task details"
        onClick={onClose}
        className="absolute inset-0 bg-black/55"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${task.key}: ${task.title}`}
        className="relative flex h-full w-full max-w-lg flex-col border-l border-line bg-canvas shadow-2xl focus:outline-none"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line py-2.5 pr-3 pl-5">
          <div className="flex min-w-0 items-center gap-2.5">
            {team ? (
              <span className="truncate text-sm font-bold" style={{ color: teamInk(team.colour) }}>
                {team.name}
              </span>
            ) : null}
            <span className="shrink-0 text-sm text-ink-2" translate="no">
              {task.key}
            </span>
            <StatusText status={draft.status} label={STATUS_LABEL[draft.status]} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canEdit && onDeleted ? (
              <button
                ref={deleteButtonRef}
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className={`${BUTTON_PLAIN} hover:text-danger`}
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M2.5 4.5h11M6.5 4.5V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.5M4 4.5l.6 8.6a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.6M6.75 7v4.5M9.25 7v4.5" />
                </svg>
                Delete
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={BUTTON_ICON}
            >
              <CrossIcon />
            </button>
          </div>
        </header>

        <fieldset
          disabled={!canEdit}
          aria-label={canEdit ? "Edit task" : "Read-only task details"}
          className="selectable overscroll-none-safe min-h-0 min-w-0 flex-1 space-y-6 overflow-y-auto border-0 px-5 py-5"
        >
          {/* The title reads as the panel's heading, and is still a field: it
              shows its edges when pointed at. A text area, so a long one wraps
              rather than running out of sight. */}
          <div className="-mx-3 -mt-2">
            <label className="sr-only" htmlFor="task-title">
              Title
            </label>
            <AutoGrowTextarea
              id="task-title"
              maxLength={200}
              rows={1}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value.replace(/\n/g, " ") })}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              className="type-wide block w-full resize-none rounded-md border border-transparent bg-transparent px-3 py-1.5 text-xl leading-snug font-bold tracking-tight text-ink transition-colors enabled:hover:border-line-strong focus:border-accent focus:ring-1 focus:ring-accent focus:outline-none"
            />
          </div>

          {!canEdit ? <p className="text-sm text-ink-2">Sign in to edit this task.</p> : null}
          {/* Opening a flagged task should answer "why is this flagged?"
              before anything else on the screen. */}
          {draft.flagged || task.status === "BLOCKED" ? (
            <div className="rounded-lg bg-danger/12 px-4 py-3.5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-danger">
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 14V2.75M4 3h8.25l-1.9 3.5 1.9 3.5H4" />
                </svg>
                {task.status === "BLOCKED" ? "Blocked" : "Flagged"}
                {task.status === "BLOCKED" && blockedByName ? ` by ${blockedByName}` : ""}
              </p>
              <p className="mt-1 text-[15px] leading-snug text-ink text-pretty">
                {draft.flagReason || "No reason was given."}
              </p>
              {task.status === "BLOCKED" && waitingOn.length > 0 ? (
                <div className="mt-3 space-y-1.5">
                  <p className="text-sm text-ink-2">Waiting on</p>
                  <ul className="space-y-1">
                    {waitingOn.map((b) => (
                      <li key={b.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <TaskRefLink id={b.id} taskKey={b.key} title={b.title} onOpen={onOpenTask} />
                        {b.status ? <span className="text-ink-2">{STATUS_LABEL[b.status]}</span> : null}
                        {b.priority ? <PriorityText priority={b.priority} /> : null}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-ink-2 text-pretty">
                    Goes back to In progress once {waitingOn.length === 1 ? "that is" : "all of those are"} Done or In
                    review.
                  </p>
                </div>
              ) : task.status === "BLOCKED" ? (
                <p className="mt-2 text-sm text-ink-2 text-pretty">
                  Stays Blocked until someone moves it on.
                </p>
              ) : null}
              {task.status === "BLOCKED" && onBlock ? (
                <button
                  type="button"
                  onClick={onBlock}
                  className="mt-2 rounded text-sm font-medium text-ink underline decoration-ink-3 underline-offset-4 hover:decoration-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {waitingOn.length === 0 ? "Add what it is waiting on" : "Add another task it is waiting on"}
                </button>
              ) : null}
            </div>
          ) : null}

          {holdingUp.length > 0 ? (
            <div
              className="rounded-lg px-4 py-3.5"
              style={{ backgroundColor: `color-mix(in srgb, ${PRIORITY_COLOUR[task.priority]} 12%, transparent)` }}
            >
              <p className="text-sm font-semibold" style={{ color: PRIORITY_COLOUR[task.priority] }}>
                Blocking {holdingUp.length === 1 ? "another task" : `${holdingUp.length} tasks`},{" "}
                {PRIORITY_LABEL[task.priority].toLowerCase()} priority
              </p>
              <ul className="mt-1.5 space-y-1">
                {holdingUp.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 text-sm">
                    <TaskRefLink id={b.id} taskKey={b.key} title={b.title} onOpen={onOpenTask} />
                    <span className="shrink-0 text-ink-2">{teams.find((t) => t.id === b.teamId)?.name}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-sm text-ink-2 text-pretty">
                When this is Done or In review, {holdingUp.length === 1 ? "it goes" : "they go"} back to In progress.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className={LABEL} htmlFor="task-description">
              Description
            </label>
            <AutoGrowTextarea
              id="task-description"
              rows={3}
              value={draft.description ?? ""}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder={canEdit ? "What needs doing, and what counts as finished?" : "No description."}
              className={`${FIELD} leading-relaxed`}
            />
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-6">
            <div className="col-span-2 space-y-1.5">
              <label className={LABEL} htmlFor="task-status">
                Status
              </label>
              <select
                id="task-status"
                value={draft.status}
                onChange={(e) => {
                  const status = e.target.value as TaskStatus;
                  // Blocking asks why and what on, in its own dialog; the
                  // task only becomes Blocked once that is answered.
                  if (status === "BLOCKED" && task.status !== "BLOCKED" && onBlock) {
                    // Any other status picked here unsaved gives way to the block.
                    setDraft({ ...draft, status: task.status });
                    onBlock();
                  } else setDraft({ ...draft, status });
                }}
                className={FIELD}
              >
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABEL[status]}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2">
              <AssigneePicker
                id="task-assignees"
                members={members}
                teams={teams}
                teamId={draft.teamId}
                value={draft.assigneeIds}
                onChange={(assigneeIds) => setDraft({ ...draft, assigneeIds })}
                readOnly={!canEdit}
              />
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="task-planned-start">
                Planned start
              </label>
              <input
                id="task-planned-start"
                type="date"
                value={toDateInput(draft.plannedStart)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    plannedStart: e.target.value ? new Date(e.target.value) : null,
                  })
                }
                className={FIELD}
              />
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="task-planned-end">
                Planned end
              </label>
              <input
                id="task-planned-end"
                type="date"
                value={toDateInput(draft.plannedEnd)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    plannedEnd: e.target.value ? new Date(e.target.value) : null,
                  })
                }
                className={FIELD}
              />
            </div>
          </div>

          {/* The checklist is where the work of a task is tracked, and the
              only thing that moves its progress, so it sits in the body of
              the panel rather than behind More details. */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className={LABEL}>Checklist</h3>
              {draft.subtasks.length > 0 ? (
                <span className="text-sm tabular-nums text-ink-2">
                  {doneSubtasks} of {draft.subtasks.length} done
                </span>
              ) : null}
            </div>
            {draft.subtasks.length > 0 ? (
              <ProgressBar
                value={Math.round((doneSubtasks / draft.subtasks.length) * 100)}
                colour={team?.colour}
              />
            ) : null}
          {draft.subtasks.length > 0 ? (
            <ul className="-mx-1.5">
              {draft.subtasks.map((st) => (
                <li key={st.id} className="group/st flex items-start gap-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-md px-1.5 py-1.5 text-sm leading-snug hover:bg-elevated">
                    <input
                      type="checkbox"
                      checked={st.done}
                      onChange={(e) => toggleSubtask(st.id, e.target.checked)}
                      className="mt-px h-4 w-4 shrink-0 cursor-pointer accent-[var(--color-success)]"
                    />
                    <span className={st.done ? "text-ink-3 line-through" : ""}>
                      {st.title}
                    </span>
                  </label>
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => removeSubtask(st.id)}
                      aria-label={`Remove "${st.title}"`}
                      className="shrink-0 rounded p-2 text-ink-2 transition-opacity [@media(hover:hover)]:opacity-0 group-hover/st:opacity-100 hover:text-danger focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <CrossIcon className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : canEdit ? null : (
            <p className="text-sm text-ink-2">No checklist.</p>
          )}
          {canEdit ? (
            <form onSubmit={addSubtask} className="flex gap-2">
              <input
                value={subtaskTitle}
                onChange={(e) => setSubtaskTitle(e.target.value)}
                placeholder="Add a checklist item"
                aria-label="New checklist item"
                autoComplete="off"
                className={FIELD}
              />
              <button
                type="submit"
                disabled={!subtaskTitle.trim()}
                className={BUTTON_OUTLINE}
              >
                Add
              </button>
            </form>
          ) : null}
          </section>

          <section className="space-y-2">
            <h3 className={LABEL}>Links</h3>
            {draft.links.length > 0 ? (
              <ul className="space-y-1">
                {draft.links.map((link) => (
                  <li
                    key={link.id}
                    className="flex items-center gap-2 rounded-md bg-panel px-3 py-2"
                  >
                    {/^https?:\/\//i.test(link.url) ? (
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-w-0 flex-1 truncate rounded text-sm text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {link.label}
                      </a>
                    ) : (
                      // A document's name from the old spreadsheets, not an address.
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">
                        {link.label}: {link.url}
                      </span>
                    )}
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => removeLink(link.id)}
                        aria-label={`Remove link ${link.label}`}
                        className="rounded p-1 text-ink-2 transition-colors hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <CrossIcon className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : canEdit ? null : (
              <p className="text-sm text-ink-2">No links.</p>
            )}

            {/* The URL gets a row of its own: it is the long value, and sharing
                one row with the label left neither enough room to read. */}
            {canEdit ? (
              <form onSubmit={addLink} className="space-y-2">
                <label className="sr-only" htmlFor="link-url">
                  Link address
                </label>
                <input
                  id="link-url"
                  type="url"
                  inputMode="url"
                  spellCheck={false}
                  autoComplete="off"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://drive.google.com/…"
                  className={FIELD}
                />
                <div className="flex gap-2">
                  <label className="sr-only" htmlFor="link-label">
                    Link label
                  </label>
                  <input
                    id="link-label"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    autoComplete="off"
                    placeholder="Label (optional)"
                    className={FIELD}
                  />
                  <button
                    type="submit"
                    disabled={!linkUrl.trim()}
                    className={BUTTON_OUTLINE}
                  >
                    Add link
                  </button>
                </div>
              </form>
            ) : null}
          </section>

          <Disclosure title="More details">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className={LABEL} htmlFor="task-workstream">
                  Workstream
                </label>
                <select
                  id="task-workstream"
                  value={draft.workstreamId ?? ""}
                  onChange={(e) =>
                    setDraft({ ...draft, workstreamId: e.target.value || null })
                  }
                  className={FIELD}
                >
                  <option value="">Ungrouped</option>
                  {teamWorkstreams.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code ? `${w.code} ${w.name}` : w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className={LABEL} htmlFor="task-priority">
                  Priority
                </label>
                <select
                  id="task-priority"
                  value={draft.priority}
                  onChange={(e) =>
                    setDraft({ ...draft, priority: e.target.value as TaskPriority })
                  }
                  className={FIELD}
                >
                  {TASK_PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {PRIORITY_LABEL[priority]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className={LABEL} htmlFor="task-milestone">
                  Milestone
                </label>
                <select
                  id="task-milestone"
                  value={draft.milestoneId ?? ""}
                  onChange={(e) =>
                    setDraft({ ...draft, milestoneId: e.target.value || null })
                  }
                  className={FIELD}
                >
                  <option value="">None</option>
                  {milestones.map((milestone) => (
                    <option key={milestone.id} value={milestone.id}>
                      {milestone.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className={LABEL} htmlFor="task-owner-label">
                  Other owners
                </label>
                <input
                  id="task-owner-label"
                  value={draft.ownerLabel ?? ""}
                  onChange={(e) => setDraft({ ...draft, ownerLabel: e.target.value })}
                  autoComplete="off"
                  placeholder="A group, e.g. Executive Team"
                  className={FIELD}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="task-notes">
                Notes
              </label>
              <AutoGrowTextarea
                id="task-notes"
                rows={2}
                value={draft.notes ?? ""}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                className={FIELD}
              />
            </div>
            <Disclosure
              title="Dependencies"
              badge={
                draft.blockedBy.length + draft.blocks.length > 0
                  ? `${draft.blockedBy.length + draft.blocks.length}`
                  : undefined
              }
            >
              <div className="space-y-1.5">
                <p className={LABEL}>Waiting on</p>
                {draft.blockedBy.length > 0 ? (
                  <ul className="space-y-1">
                    {draft.blockedBy.map((dep) => (
                      <DependencyRow
                        key={dep.depId}
                        dep={dep}
                        teams={teams}
                        onRemove={canEdit ? () => removeDependency(dep.depId) : undefined}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-2">Nothing, so it can start whenever.</p>
                )}
                {canEdit ? (
                  <form onSubmit={addDependency} className="flex gap-2">
                    <select
                      aria-label="Task this one waits on"
                      value={dependencyId}
                      onChange={(e) => setDependencyId(e.target.value)}
                      className={FIELD}
                    >
                      <option value="">Add a task this one waits on…</option>
                      {dependencyOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.key}: {option.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={!dependencyId}
                      className={BUTTON_OUTLINE}
                    >
                      Add
                    </button>
                  </form>
                ) : null}
              </div>

              {draft.blocks.length > 0 ? (
                <div className="space-y-1.5">
                  <p className={LABEL}>Blocking</p>
                  <ul className="space-y-1">
                    {draft.blocks.map((dep) => (
                      <DependencyRow
                        key={dep.depId}
                        dep={dep}
                        teams={teams}
                        onRemove={canEdit ? () => removeDependency(dep.depId) : undefined}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
            </Disclosure>
          </Disclosure>

          {scheduled ? (
            <Disclosure
              title="Schedule"
              badge={
                scheduled.lateDays > 0
                  ? `${scheduled.lateDays} days late`
                  : scheduled.needsUpdate
                    ? "Needs an update"
                    : scheduled.isCritical
                      ? "No spare time"
                      : undefined
              }
            >
              {/* Each number with where it comes from: see schedule-words.ts,
                  and the rules at the top of lib/schedule.ts. */}
              <dl className="space-y-4 text-sm">
                <ScheduleRow
                  label="Planned"
                  value={
                    task.plannedStart && task.plannedEnd
                      ? `${formatDay(task.plannedStart, "d MMM")} – ${formatDay(task.plannedEnd, "d MMM")}`
                      : task.plannedEnd
                        ? `By ${formatDay(task.plannedEnd, "d MMM")}`
                        : "No dates set"
                  }
                  reason={task.plannedEnd ? "The dates set on this task." : "With no end date it never counts as late, and can't make other work late."}
                  tone={task.plannedEnd ? undefined : "warning"}
                />
                {task.status === "DONE" ? null : (
                  <>
                    <ScheduleRow
                      label="Expected"
                      value={`${formatDay(scheduled.earliestStart, "d MMM")} – ${formatDay(scheduled.earliestFinish, "d MMM")}`}
                      reason={expectedReason(scheduled, task.plannedEnd, (id) => allTasks.find((t) => t.id === id))}
                    />
                    {scheduled.planVarianceDays !== null ? (
                      <ScheduleRow
                        label="Late"
                        value={scheduled.lateDays > 0 ? `${scheduled.lateDays} days` : "No"}
                        reason={lateReason(scheduled, task.status)}
                        tone={scheduled.lateDays > 0 ? "danger" : undefined}
                      />
                    ) : null}
                    {scheduled.needsUpdate ? (
                      <ScheduleRow
                        label="Needs an update"
                        value={needsUpdateLabel(scheduled.needsUpdate)}
                        reason={needsUpdateReason(scheduled.needsUpdate)}
                        tone="warning"
                      />
                    ) : null}
                    {task.plannedEnd ? (
                      <ScheduleRow
                        label="Spare time"
                        value={spareTimeLabel(scheduled.slackDays)}
                        reason={spareTimeReason(
                          scheduled,
                          (id) => allTasks.find((t) => t.id === id),
                          (id) => milestones.find((m) => m.id === id)?.name,
                        )}
                        tone={scheduled.slackDays < 0 ? "danger" : scheduled.slackDays === 0 ? "accent" : undefined}
                      />
                    ) : null}
                  </>
                )}
              </dl>
              {task.status === "DONE" ? null : (
                <Link
                  href={`/impact?task=${task.id}`}
                  className="inline-block rounded text-sm text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  What happens if this slips?
                </Link>
              )}
            </Disclosure>
          ) : null}

        </fieldset>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <p aria-live="polite" className="min-w-0 flex-1 text-sm text-danger">
            {error}
          </p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onClose}
              className={BUTTON_PLAIN}
            >
              {canEdit ? "Cancel" : "Close"}
            </button>
            {canEdit ? <button
              type="button"
              onClick={save}
              disabled={!dirty || saving || !draft.title.trim()}
              className={BUTTON_PRIMARY}
            >
              {saving ? "Saving…" : "Save changes"}
            </button> : null}
          </div>
        </footer>
      </div>

      {confirmingDelete ? (
        <ConfirmDialog
          title="Delete this task?"
          subtitle={
            <>
              <span className="tabular-nums" translate="no">
                {task.key}
              </span>{" "}
              {task.title}
            </>
          }
          confirmLabel="Delete task"
          busyLabel="Deleting…"
          busy={deleting}
          error={deleteError}
          onCancel={cancelDelete}
          onConfirm={deleteTask}
        >
          <p>
            It is removed from the board and the timeline for everyone, along
            with its checklist, links and dependencies. Its row in the Google
            Sheet is removed too.
          </p>
          {task.blocks.length > 0 ? (
            <p>
              {task.blocks.length === 1
                ? "1 task is waiting on this one; it will no longer wait."
                : `${task.blocks.length} tasks are waiting on this one; they will no longer wait.`}
            </p>
          ) : null}
          <p className="font-medium text-ink">This cannot be undone.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function ScheduleRow({
  label,
  value,
  reason,
  tone,
}: {
  label: string;
  value: string;
  reason: string;
  tone?: "danger" | "warning" | "accent";
}) {
  // One group per row, as a <dl> allows: the label, its value, and the
  // reason under both.
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
      <dt className="font-medium text-ink">{label}</dt>
      <dd
        className={
          tone === "danger"
            ? "text-right font-medium tabular-nums text-danger"
            : tone === "warning"
              ? "text-right font-medium text-warning"
              : tone === "accent"
                ? "text-right font-medium text-accent"
                : "text-right font-medium tabular-nums text-ink"
        }
      >
        {value}
      </dd>
      <dd className="col-span-2 mt-0.5 text-sm leading-snug text-ink-2 text-pretty">{reason}</dd>
    </div>
  );
}

/** Another task's key and title, opening it when the board can. */
function TaskRefLink({
  id,
  taskKey,
  title,
  onOpen,
}: {
  id: string;
  taskKey: string;
  title: string;
  onOpen?: (taskId: string) => void;
}) {
  const content = (
    <>
      <span className="shrink-0 tabular-nums text-ink-3" translate="no">{taskKey}</span>
      <span className="min-w-0 truncate text-ink">{title}</span>
    </>
  );
  if (!onOpen) return <span className="flex min-w-0 flex-1 items-center gap-2">{content}</span>;
  return (
    // A link, not a button: the panel's fields are switched off for guests, and
    // that takes buttons with it.
    <Link
      href={`/board?task=${id}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onOpen(id);
      }}
      title={`Open ${taskKey}`}
      className="flex min-w-0 flex-1 items-center gap-2 rounded text-left hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {content}
    </Link>
  );
}

function DependencyRow({
  dep,
  teams,
  onRemove,
}: {
  dep: { id: string; key: string; title: string; teamId: string };
  teams: TeamView[];
  onRemove?: () => void;
}) {
  const team = teams.find((t) => t.id === dep.teamId);
  return (
    <li className="group/dep flex items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm">
      {team ? <TeamDot colour={team.colour} /> : null}
      <span className="tabular-nums text-ink-3" translate="no">
        {dep.key}
      </span>
      <span className="min-w-0 flex-1 truncate">{dep.title}</span>
      {team ? (
        <span className="hidden shrink-0 text-ink-3 sm:inline">{team.name}</span>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove dependency on ${dep.key}`}
          className="-mr-1 shrink-0 rounded p-1 text-ink-3 transition-opacity [@media(hover:hover)]:opacity-0 group-hover/dep:opacity-100 hover:text-danger focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <CrossIcon className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </li>
  );
}

/** The same people, in any order. */
function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}
