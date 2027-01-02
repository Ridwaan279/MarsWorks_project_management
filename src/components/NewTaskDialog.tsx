"use client";

import { useEffect, useState } from "react";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/domain";
import type { MemberView, MilestoneView, TeamView, WorkstreamView } from "@/lib/project";
import type { TaskPrefill } from "@/lib/tasks/prefill";
import { projectDateString } from "@/lib/clock";
import { AssigneePicker } from "./AssigneePicker";
import { AutoGrowTextarea } from "./AutoGrowTextarea";
import {
  BUTTON_ICON,
  BUTTON_OUTLINE,
  BUTTON_PLAIN,
  BUTTON_PRIMARY,
  CrossIcon,
  DIALOG_PANEL,
  DIALOG_TITLE,
  FIELD,
  LABEL,
} from "./ui";

interface Props {
  status: TaskStatus;
  teams: TeamView[];
  members: MemberView[];
  milestones: MilestoneView[];
  workstreams: WorkstreamView[];
  defaultTeamId?: string;
  /** What a new-task link asked for, to start from. */
  prefill?: TaskPrefill | null;
  onClose: () => void;
  /** Lets the board adopt a workstream created from inside this dialog. */
  onWorkstreamCreated: (workstream: WorkstreamView) => void;
  onCreated: (task: {
    id: string;
    teamId: string;
    status: TaskStatus;
    plannedStart: string | null;
    plannedEnd: string | null;
  }) => void;
}

/**
 * Today's date in the team's timezone. toISOString() would give the UTC date,
 * which between midnight and 1am British Summer Time is still yesterday.
 */
function today(): string {
  return projectDateString();
}

/**
 * Creating a task is the detailed step: everything the scheduler and the other
 * sub-teams rely on should be set here, while it is in mind. Viewing a task
 * afterwards is the abridged one, with the rest behind disclosures.
 */
export function NewTaskDialog({
  status,
  teams,
  members,
  milestones,
  workstreams,
  defaultTeamId,
  prefill,
  onClose,
  onCreated,
  onWorkstreamCreated,
}: Props) {
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [description, setDescription] = useState(prefill?.description ?? "");
  const [teamId, setTeamId] = useState(prefill?.teamId ?? defaultTeamId ?? teams[0]?.id ?? "");
  const [assigneeIds, setAssigneeIds] = useState<string[]>(prefill?.assigneeIds ?? []);
  const [ownerLabel, setOwnerLabel] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [workstreamId, setWorkstreamId] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(prefill?.priority ?? "MEDIUM");
  const [taskStatus, setTaskStatus] = useState<TaskStatus>(status);
  // Dated by default: an undated task cannot be forecast, cannot be late and
  // does not appear on the board's Current view, which makes it look lost.
  const [plannedStart, setPlannedStart] = useState(prefill?.plannedStart ?? today());
  const [plannedEnd, setPlannedEnd] = useState(prefill?.plannedEnd ?? "");
  const [notes, setNotes] = useState("");
  const [subtasks, setSubtasks] = useState<string[]>(prefill?.subtasks ?? []);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [links, setLinks] = useState<{ label: string; url: string }[]>(prefill?.links ?? []);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Adding a workstream from here, rather than sending someone elsewhere to
  // create one first, which is how tasks end up ungrouped.
  const [addingWorkstream, setAddingWorkstream] = useState(false);
  const [newWorkstreamName, setNewWorkstreamName] = useState("");
  const [newWorkstreamCode, setNewWorkstreamCode] = useState("");
  const [creatingWorkstream, setCreatingWorkstream] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const teamWorkstreams = workstreams.filter((w) => w.teamId === teamId);

  /** The link typed but not added yet, if it is one; says so if it is not. */
  function typedLink(): { label: string; url: string } | null {
    const url = linkUrl.trim();
    if (/^https?:\/\//i.test(url) && URL.canParse(url)) return { label: linkLabel.trim(), url };
    setError("Links must be a full address starting with http:// or https://");
    return null;
  }

  function addLink(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!linkUrl.trim()) return;
    const link = typedLink();
    if (!link) return;
    setLinks((current) => [...current, link]);
    setLinkUrl("");
    setLinkLabel("");
    setError(null);
  }

  async function createWorkstream() {
    const name = newWorkstreamName.trim();
    if (!name || !teamId) return;
    setCreatingWorkstream(true);
    setError(null);
    try {
      const response = await fetch("/api/workstreams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId, name, code: newWorkstreamCode.trim() || null }),
      });
      if (!response.ok) {
        setError("Could not create that workstream.");
        return;
      }
      const created: WorkstreamView = await response.json();
      onWorkstreamCreated(created);
      setWorkstreamId(created.id);
      setAddingWorkstream(false);
      setNewWorkstreamName("");
      setNewWorkstreamCode("");
    } catch (cause) {
      console.error("Failed to create workstream", cause);
      setError("Could not create that workstream.");
    } finally {
      setCreatingWorkstream(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !teamId) return;
    if (plannedStart && plannedEnd && plannedStart > plannedEnd) {
      setError("The end date is before the start date.");
      return;
    }
    // A link or step typed but not yet added is still meant to be on the task.
    const link = linkUrl.trim() ? typedLink() : undefined;
    if (link === null) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          notes: notes.trim() || null,
          ownerLabel: ownerLabel.trim() || null,
          teamId,
          status: taskStatus,
          priority,
          assigneeIds,
          milestoneId: milestoneId || null,
          workstreamId: workstreamId || null,
          plannedStart: plannedStart || null,
          plannedEnd: plannedEnd || null,
          links: link ? [...links, link] : links,
          subtasks: subtaskTitle.trim() ? [...subtasks, subtaskTitle.trim()] : subtasks,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const fieldErrors = body?.details?.fieldErrors ?? {};
        setError(
          fieldErrors.plannedEnd?.[0] ??
            fieldErrors.links?.[0] ??
            fieldErrors.title?.[0] ??
            fieldErrors.plannedStart?.[0] ??
            (body?.details ? null : body?.error) ??
            "Could not create that task.",
        );
        return;
      }
      const created = await response.json();
      onCreated({
        id: created.id,
        teamId: created.teamId,
        status: created.status,
        plannedStart: created.plannedStart,
        plannedEnd: created.plannedEnd,
      });
    } catch (cause) {
      console.error("Failed to create task", cause);
      setError("Could not create that task.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <button
        type="button"
        aria-label="Cancel"
        onClick={onClose}
        className="absolute inset-0 bg-black/55"
      />
      <form
        onSubmit={submit}
        // submit() checks these itself: the browser cannot point at a field in a
        // folded section, and then does nothing at all.
        noValidate
        role="dialog"
        aria-modal="true"
        aria-label="New task"
        className={`flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col ${DIALOG_PANEL}`}
      >
        <header className="flex items-center justify-between border-b border-line py-3 pr-3 pl-5">
          <h2 className={DIALOG_TITLE}>New task</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={BUTTON_ICON}>
            <CrossIcon />
          </button>
        </header>

        <div className="selectable overscroll-none-safe min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {prefill ? (
            <div role="status" className="space-y-1 rounded-md bg-panel px-3 py-2.5 text-sm text-ink-2">
              <p>Filled in from a link. Nothing is saved until you create it, so check the people and dates first.</p>
              {prefill.unclear.map((line) => (
                <p key={line} className="font-medium text-warning">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label className={LABEL} htmlFor="new-title">
              Title
            </label>
            <input
              id="new-title"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
              placeholder="e.g. Machine the suspension uprights"
              className={FIELD}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className={LABEL} htmlFor="new-description">
              Description
            </label>
            <AutoGrowTextarea
              id="new-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What counts as done?"
              className={`${FIELD} leading-relaxed`}
            />
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <label className={LABEL} htmlFor="new-team">
                Sub-team
              </label>
              <select
                id="new-team"
                value={teamId}
                onChange={(e) => {
                  // People already picked stay picked; anyone not in the new
                  // sub-team shows as such and can be taken off.
                  setTeamId(e.target.value);
                  setWorkstreamId("");
                }}
                className={FIELD}
              >
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="new-start">
                Planned start
              </label>
              <input
                id="new-start"
                type="date"
                value={plannedStart}
                onChange={(e) => setPlannedStart(e.target.value)}
                className={FIELD}
              />
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="new-end">
                Planned end
              </label>
              <input
                id="new-end"
                type="date"
                value={plannedEnd}
                min={plannedStart || undefined}
                onChange={(e) => setPlannedEnd(e.target.value)}
                className={FIELD}
              />
            </div>
          </div>
          {plannedEnd ? null : (
            <p className="-mt-4 text-sm text-ink-2">
              With no end date, it only shows on the board under All tasks.
            </p>
          )}

          <AssigneePicker
            id="new-assignees"
            members={members}
            teams={teams}
            teamId={teamId}
            value={assigneeIds}
            onChange={setAssigneeIds}
          />

          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="new-status">
                Status
              </label>
              <select
                id="new-status"
                value={taskStatus}
                onChange={(e) => setTaskStatus(e.target.value as TaskStatus)}
                className={FIELD}
              >
                {/* Blocking asks why and what on, so it happens on the board. */}
                {TASK_STATUSES.filter((s) => s !== "BLOCKED").map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className={LABEL} htmlFor="new-priority">
                Priority
              </label>
              <select
                id="new-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className={FIELD}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <div className="flex items-baseline justify-between gap-2">
                <label className={LABEL} htmlFor="new-workstream">
                  Workstream
                </label>
                <button
                  type="button"
                  onClick={() => setAddingWorkstream((v) => !v)}
                  className="rounded text-sm text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {addingWorkstream ? "Cancel" : "Add new"}
                </button>
              </div>
              {addingWorkstream ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      value={newWorkstreamCode}
                      onChange={(e) => setNewWorkstreamCode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void createWorkstream();
                        }
                      }}
                      autoComplete="off"
                      placeholder="1.0"
                      aria-label="Workstream code, optional"
                      className={`${FIELD} max-w-16 shrink-0`}
                    />
                    <input
                      value={newWorkstreamName}
                      onChange={(e) => setNewWorkstreamName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void createWorkstream();
                        }
                      }}
                      autoComplete="off"
                      placeholder="Pivot Wheel Project"
                      aria-label="Workstream name"
                      className={FIELD}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={createWorkstream}
                    disabled={!newWorkstreamName.trim() || creatingWorkstream}
                    className={BUTTON_OUTLINE}
                  >
                    {creatingWorkstream
                      ? "Adding…"
                      : `Add to ${teams.find((t) => t.id === teamId)?.name ?? "team"}`}
                  </button>
                </div>
              ) : (
                <select
                  id="new-workstream"
                  value={workstreamId}
                  onChange={(e) => setWorkstreamId(e.target.value)}
                  className={FIELD}
                >
                  <option value="">Ungrouped</option>
                  {teamWorkstreams.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code ? `${w.code} ${w.name}` : w.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Most tasks arrive with their steps already in someone's head.
            Capturing them here saves reopening the task to type them in. */}
          <div className="space-y-2">
            <h3 className={LABEL}>Checklist</h3>
            {subtasks.length > 0 ? (
              <ul className="space-y-1">
                {subtasks.map((title, i) => (
                  <li
                    key={`${title}-${i}`}
                    className="flex items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">{title}</span>
                    <button
                      type="button"
                      onClick={() => setSubtasks((c) => c.filter((_, j) => j !== i))}
                      aria-label={`Remove "${title}"`}
                      className="rounded p-1 text-ink-2 transition-colors hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <CrossIcon className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="new-subtask">
                Checklist item
              </label>
              <input
                id="new-subtask"
                value={subtaskTitle}
                onChange={(e) => setSubtaskTitle(e.target.value)}
                onKeyDown={(e) => {
                  // Enter would otherwise submit the whole form, creating the
                  // task while the author is still listing its steps.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const title = subtaskTitle.trim();
                    if (!title) return;
                    setSubtasks((c) => [...c, title]);
                    setSubtaskTitle("");
                  }
                }}
                placeholder="Add a step, then press Enter"
                autoComplete="off"
                className={FIELD}
              />
              <button
                type="button"
                onClick={() => {
                  const title = subtaskTitle.trim();
                  if (!title) return;
                  setSubtasks((c) => [...c, title]);
                  setSubtaskTitle("");
                }}
                disabled={!subtaskTitle.trim()}
                className={BUTTON_OUTLINE}
              >
                Add
              </button>
            </div>
          </div>

          <details className="border-t border-line">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded pt-4 text-sm font-medium text-ink hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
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
              Links, milestone and notes
            </summary>
            <div className="space-y-6 pt-5">
              <div className="grid gap-x-3 gap-y-6 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className={LABEL} htmlFor="new-milestone">
                    Milestone
                  </label>
                  <select
                    id="new-milestone"
                    value={milestoneId}
                    onChange={(e) => setMilestoneId(e.target.value)}
                    className={FIELD}
                  >
                    <option value="">None</option>
                    {milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className={LABEL} htmlFor="new-owner">
                    Other owners
                  </label>
                  <input
                    id="new-owner"
                    value={ownerLabel}
                    onChange={(e) => setOwnerLabel(e.target.value)}
                    autoComplete="off"
                    placeholder="A group rather than named people, e.g. Executive Team"
                    className={FIELD}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <h3 className={LABEL}>Links</h3>
                {links.length > 0 ? (
                  <ul className="space-y-1">
                    {links.map((link, i) => (
                      <li
                        key={`${link.url}-${i}`}
                        className="flex items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 flex-1 truncate text-accent">
                          {link.label || link.url}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLinks((c) => c.filter((_, j) => j !== i))}
                          aria-label={`Remove ${link.label || link.url}`}
                          className="rounded p-1 text-ink-2 transition-colors hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <CrossIcon className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <label className="sr-only" htmlFor="new-link-url">
                  Link address
                </label>
                <input
                  id="new-link-url"
                  type="url"
                  inputMode="url"
                  spellCheck={false}
                  autoComplete="off"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter inside the link field adds a link; it must not submit
                    // the whole form.
                    if (e.key === "Enter") addLink(e);
                  }}
                  placeholder="https://drive.google.com/…"
                  className={FIELD}
                />
                <div className="flex gap-2">
                  <label className="sr-only" htmlFor="new-link-label">
                    Link label
                  </label>
                  <input
                    id="new-link-label"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addLink(e);
                    }}
                    autoComplete="off"
                    placeholder="Label (optional)"
                    className={FIELD}
                  />
                  <button
                    type="button"
                    onClick={addLink}
                    disabled={!linkUrl.trim()}
                    className={BUTTON_OUTLINE}
                  >
                    Add link
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={LABEL} htmlFor="new-notes">
                  Notes
                </label>
                <AutoGrowTextarea
                  id="new-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={FIELD}
                />
              </div>
            </div>
          </details>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          <p aria-live="polite" className="mr-auto min-w-0 text-sm text-danger">
            {error}
          </p>

          <button type="button" onClick={onClose} className={BUTTON_PLAIN}>
            Cancel
          </button>
          <button type="submit" disabled={saving || !title.trim()} className={BUTTON_PRIMARY}>
            {saving ? "Creating…" : "Create task"}
          </button>
        </footer>
      </form>
    </div>
  );
}
