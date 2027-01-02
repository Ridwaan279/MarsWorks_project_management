"use client";

import clsx from "clsx";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { unfinished } from "@/lib/blocking";
import type { MemberView, TaskView, TeamView } from "@/lib/project";
import type { ScheduledTask } from "@/lib/schedule";
import { needsUpdateReason } from "./schedule-words";
import { Names, PRIORITY_COLOUR, ProgressBar, teamInk } from "./ui";
import { PRIORITY_LABEL } from "@/lib/domain";
import { useCoarsePointer } from "./media";
import { checklistProgress } from "@/lib/progress";
import { peopleOn } from "@/lib/names";

export interface TaskCardProps {
  canEdit?: boolean;
  task: TaskView;
  team: TeamView;
  assignees: MemberView[];
  /** First names as the board shows them; see shortNames. */
  shortNames?: ReadonlyMap<string, string>;
  /** The member signed in: their own tasks glow. */
  viewerId?: string | null;
  scheduled: ScheduledTask | undefined;
  onOpen: (taskId: string) => void;
  onToggleFlag?: (taskId: string, flagged: boolean) => void;
  /** Opens the move-to sheet. Phone only; a mouse drags instead. */
  onMove?: (taskId: string) => void;
  /** Marks one card as the anchor for the onboarding tour. */
  tourAnchor?: boolean;
}

/**
 * Dress a card in its sub-team's colour, so the board reads as one stream per
 * team at a glance: the whole card is washed in it, and the team's name is
 * written across the top in it. One strong signal and a word, rather than a
 * stripe, a dot and an outline all saying the same thing.
 *
 * The outline is then free to mean something is up: red for flagged or
 * blocked, a blocker's priority colour, and otherwise barely there. The glow
 * on the viewer's own cards sits outside it; see --glow-mine in globals.css.
 */
function cardStyle(colour: string, flagged: boolean, mine: boolean, blocker?: string): React.CSSProperties {
  const outline = flagged ? "var(--color-danger)" : blocker;
  const edge = outline ?? `color-mix(in srgb, ${colour} 32%, var(--color-card))`;
  return {
    backgroundColor: `color-mix(in srgb, ${colour} 15%, var(--color-card))`,
    boxShadow: [`inset 0 0 0 ${outline ? "1.5px" : "1px"} ${edge}`, mine ? "var(--glow-mine)" : null]
      .filter(Boolean)
      .join(", "),
  };
}

/** The visual card. Shared by the sortable card and the drag overlay. */
export function TaskCardBody({
  task,
  team,
  assignees,
  shortNames,
  viewerId,
  scheduled,
  dragging,
  onToggleFlag,
  onMove,
}: Omit<TaskCardProps, "onOpen"> & { dragging?: boolean }) {
  // The schedule was worked out before a card just dragged to Done was.
  const late = task.status === "DONE" ? 0 : (scheduled?.lateDays ?? 0);
  const stale = task.status === "DONE" ? null : (scheduled?.needsUpdate ?? null);
  const checklist = checklistProgress(task);
  const people = peopleOn(
    assignees.map((m) => m.id),
    new Map(assignees.map((m) => [m.id, m])),
    shortNames ?? new Map(),
    viewerId,
  );
  const mine = people.some((p) => p.you);
  // Blocking another task (see src/lib/blocking.ts): coloured by priority, so
  // how urgently it needs clearing shows at a glance.
  const blocking =
    task.status === "DONE" || task.status === "IN_REVIEW" ? [] : task.blocks.filter((b) => b.blocking);
  const blockerColour = blocking.length > 0 ? PRIORITY_COLOUR[task.priority] : undefined;

  const undated = !task.plannedEnd && task.status !== "DONE";
  const tight = Boolean(scheduled?.isCritical) && task.status !== "DONE";
  const urgent = task.priority === "CRITICAL";
  const waitingFor = unfinished(task.blockedBy);
  const waitingOn = waitingFor.length;

  return (
    <div
      data-mine={mine || undefined}
      data-blocker={blockerColour ? task.priority : undefined}
      style={cardStyle(team.colour, task.flagged, mine, blockerColour)}
      className={clsx("rounded-lg px-3 pt-2 pb-2.5 text-left", dragging && "card-overlay")}
    >
      <div className="flex h-7 items-center gap-2 text-xs">
        <span className="min-w-0 truncate font-bold" style={{ color: teamInk(team.colour) }}>
          {team.name}
        </span>
        <span className="shrink-0 text-ink-2 tabular-nums" translate="no">
          {task.key}
        </span>
        <span className="-mr-1.5 ml-auto flex shrink-0 items-center">
          {/* Rendered as a real button only on the board; the drag overlay
              gets a plain icon, because a button inside it cannot be used. */}
          {onMove ? (
            <button
              type="button"
              aria-label={`Move ${task.key} to another column`}
              title="Move to another column"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onMove(task.id);
              }}
              className={clsx(CARD_BUTTON, "text-ink-2 sm:hidden")}
            >
              <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5" />
              </svg>
            </button>
          ) : null}
          {onToggleFlag ? (
            <button
              type="button"
              aria-pressed={task.flagged}
              aria-label={task.flagged ? `Remove flag from ${task.key}` : `Flag ${task.key}`}
              title={task.flagged ? "Flagged. Click to clear" : "Flag for attention"}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                // Without this the board treats the click as opening the card.
                e.stopPropagation();
                e.preventDefault();
                onToggleFlag(task.id, !task.flagged);
              }}
              className={clsx(
                CARD_BUTTON,
                task.flagged
                  ? "text-danger"
                  : // An outline flag on every card is noise until you reach
                    // for one; with a mouse it appears on the card you are on.
                    "text-ink-2 hover:text-ink [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:group-focus-within/card:opacity-100",
              )}
            >
              <FlagIcon filled={task.flagged} />
            </button>
          ) : task.flagged ? (
            <span className="p-1.5 text-danger">
              <FlagIcon filled />
            </span>
          ) : null}
        </span>
      </div>

      <p className="text-[15px] leading-snug font-semibold text-pretty [overflow-wrap:anywhere]">{task.title}</p>

      {/* Why it is stuck is the first thing anyone asks of a red card. */}
      {task.flagged && task.flagReason ? (
        <p className="mt-1 line-clamp-3 text-sm leading-snug text-ink text-pretty">{task.flagReason}</p>
      ) : null}

      {late > 0 || stale || undated || blockerColour || tight || waitingOn > 0 || urgent ? (
        <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
          {blockerColour ? (
            <li
              title={`Blocking ${blocking.map((b) => `${b.key} ${b.title}`).join(", ")}. When this is Done or In review, ${blocking.length === 1 ? "it goes" : "they go"} back to In progress.`}
              className="font-semibold"
              style={{ color: blockerColour }}
            >
              Blocking {blocking.length === 1 ? blocking[0].key : `${blocking.length} tasks`},{" "}
              {PRIORITY_LABEL[task.priority].toLowerCase()} priority
            </li>
          ) : urgent ? (
            // Still said once finished, but no longer shouted.
            <li className={task.status === "DONE" ? undefined : "font-semibold text-danger"}>Critical priority</li>
          ) : null}
          {late > 0 ? (
            <li title={`Expected to finish ${late} days after its planned end date.`} className="font-semibold text-danger">
              {late} days late
            </li>
          ) : stale ? (
            <li title={needsUpdateReason(stale)} className="font-medium text-warning">
              Needs an update
            </li>
          ) : undated ? (
            <li title="Without a planned end date this task can't be forecast" className="font-medium text-warning">
              No end date
            </li>
          ) : null}
          {tight ? (
            <li title="If this task finishes late, the work after it does too.">No spare time</li>
          ) : null}
          {waitingOn > 0 ? (
            <li title={waitingFor.map((b) => `${b.key} ${b.title}`).join(", ")}>
              Waiting on {waitingOn === 1 ? waitingFor[0].key : `${waitingOn} tasks`}
            </li>
          ) : null}
        </ul>
      ) : null}

      {/* Who it is for, by first name, with how far its checklist has got. A
          group ("Executive Team") is named as well. */}
      <div className="mt-2 flex items-end justify-between gap-3 text-sm leading-snug">
        <p className="min-w-0">
          <Names people={people} className="font-semibold" />
          {task.ownerLabel ? (
            <span className="text-ink-2">
              {people.length > 0 ? ", " : ""}
              {task.ownerLabel}
            </span>
          ) : null}
          {people.length === 0 && !task.ownerLabel ? <span className="text-ink-3">Unassigned</span> : null}
        </p>
        {checklist && task.status !== "DONE" ? (
          <span
            className="shrink-0 text-xs text-ink-2 tabular-nums"
            title={`${checklist.done} of ${checklist.total} checklist items done`}
          >
            {checklist.done}/{checklist.total}
            <ProgressBar value={checklist.percent} colour={team.colour} className="mt-1 h-1 w-8" />
          </span>
        ) : null}
      </div>
      {mine ? <span className="sr-only">Assigned to you.</span> : null}
    </div>
  );
}

const CARD_BUTTON =
  "rounded p-1.5 transition-[color,opacity] focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function FlagIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 14V2.75M4 3h8.25l-1.9 3.5 1.9 3.5H4" />
    </svg>
  );
}

export function SortableTaskCard(props: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.task.id, disabled: props.canEdit === false });
  const canEdit = props.canEdit !== false;
  const coarse = useCoarsePointer();

  /*
   * Where a drag may start depends on the input device.
   *
   * With a mouse the whole card is the handle, which is what a pointer user
   * expects. With a finger it cannot be: the card's surface is also the only
   * thing there is to swipe on, so a card-wide drag target means every attempt
   * to scroll the column picks up a task instead. A press delay narrows that
   * but does not close it -- a slow scroll still reads as a hold.
   *
   * On touch the listeners move to the grip on the left edge and nowhere else.
   * The rest of the card scrolls, and a drag has to be deliberate.
   */
  const activator = coarse || !canEdit ? {} : listeners;

  /*
   * touch-action matters as much as the listeners. `touch-none` tells the
   * browser to hand every touch gesture to the page instead of scrolling,
   * which on a column full of cards disables scrolling almost everywhere.
   * It belongs on the grip alone; the card itself must stay pannable.
   */
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx(coarse || !canEdit ? "touch-manipulation" : "touch-none", isDragging && "card-dragging")}
    >
      <div
        // dnd-kit's attributes already supply role="button" and tabIndex.
        {...(canEdit ? attributes : {})}
        {...activator}
        role="button"
        tabIndex={0}
        onClick={() => props.onOpen(props.task.id)}
        onKeyDown={(event) => {
          // Its buttons answer their own keys.
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onOpen(props.task.id);
          }
        }}
        aria-label={`${props.task.key}: ${props.task.title}`}
        data-tour={props.tourAnchor ? "card" : undefined}
        className={clsx(
          "group/card relative block w-full rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          // manipulation, not pan-y: the board scrolls sideways too, and
          // pan-y would swallow every horizontal swipe that began on a card.
          !canEdit
            ? "cursor-pointer touch-manipulation"
            : coarse
            ? "touch-manipulation"
            : "cursor-grab touch-none active:cursor-grabbing",
        )}
      >
        {coarse && canEdit ? (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...listeners}
            aria-label={`Drag ${props.task.key} to reorder`}
            onClick={(event) => {
              // The grip only drags. Without this a tap on it would fall
              // through to the card and open the task.
              event.stopPropagation();
              event.preventDefault();
            }}
            className="absolute top-0 bottom-0 left-0 z-10 flex w-7 touch-none cursor-grab items-center justify-center rounded-l-lg text-ink-3 active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <svg viewBox="0 0 8 16" className="h-4 w-2" fill="currentColor" aria-hidden>
              <circle cx="2" cy="4" r="1" />
              <circle cx="6" cy="4" r="1" />
              <circle cx="2" cy="8" r="1" />
              <circle cx="6" cy="8" r="1" />
              <circle cx="2" cy="12" r="1" />
              <circle cx="6" cy="12" r="1" />
            </svg>
          </button>
        ) : null}
        <div className={coarse && canEdit ? "pl-6" : undefined}>
          <TaskCardBody {...props} />
        </div>
      </div>
    </li>
  );
}
