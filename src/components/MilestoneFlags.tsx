"use client";

import { useEffect, useId, useRef, useState } from "react";
import clsx from "clsx";
import { formatDay } from "@/lib/dates";
import type { MilestoneView } from "@/lib/project";

export interface PlacedMilestone {
  milestone: MilestoneView;
  /** Days from the chart's left edge. */
  offset: number;
}

export const FLAG_ROW = 34;
const FLAG = 32;
/** From the button's left edge to the flagpole, which stands on the date. */
const POLE = 11;
const CARD = 264;

export function FlagIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className}>
      <path d="M4 2.2h8.6a.5.5 0 0 1 .4.8l-1.9 2.7 1.9 2.7a.5.5 0 0 1-.4.8H4z" fill="currentColor" />
      <path d="M4 1.6v12.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Milestones whose flags would overlap share one, which then shows how many. */
export function flagGroups(placed: PlacedMilestone[], dayWidth: number): PlacedMilestone[][] {
  const groups: PlacedMilestone[][] = [];
  for (const one of placed) {
    const last = groups.at(-1);
    if (last && (one.offset - last[0].offset) * dayWidth < FLAG + (last.length > 1 ? 10 : 0)) last.push(one);
    else groups.push([one]);
  }
  return groups;
}

const away = (days: number) =>
  days === 0 ? "Today"
  : days === 1 ? "Tomorrow"
  : days > 1 ? `In ${days} days`
  : days === -1 ? "Passed yesterday"
  : `Passed ${-days} days ago`;

/**
 * The milestones as a row of flags under the dates. Clicking one says what it
 * is; clicking it again, anywhere else, or Escape puts that away.
 */
export function MilestoneFlags({
  placed, dayWidth, chartWidth, railWidth, today, top,
}: {
  /** Soonest first. */
  placed: PlacedMilestone[];
  dayWidth: number;
  chartWidth: number;
  railWidth: number;
  /** Today, in days from the chart's left edge. */
  today: number;
  top: number;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const cardId = useId();
  const groups = flagGroups(placed, dayWidth);
  const open = groups.find((g) => g[0].milestone.id === openId);

  useEffect(() => {
    if (!openId) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpenId(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenId(null);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [openId]);

  const cardLeft = open ? Math.max(0, Math.min(open[0].offset * dayWidth - CARD / 2, chartWidth - CARD)) : 0;

  return (
    <div ref={ref} data-tour="milestones" className="absolute inset-x-0 border-t border-line" style={{ top, height: FLAG_ROW }}>
      {groups.map((group) => {
        const { milestone, offset } = group[0];
        const names = group.map((g) => `${g.milestone.name}, ${formatDay(g.milestone.targetDate, "d MMM")}`).join("; ");
        const selected = group === open;
        return (
          <button
            key={milestone.id}
            type="button"
            title={selected ? undefined : names}
            aria-label={`${group.length > 1 ? `${group.length} milestones` : "Milestone"}: ${names}`}
            aria-expanded={selected}
            aria-controls={cardId}
            onClick={() => setOpenId(selected ? null : milestone.id)}
            className={clsx(
              "absolute top-0 flex items-center rounded-md pl-1.5 text-[13px] font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              selected ? "bg-milestone text-canvas" : "text-milestone hover:bg-milestone/20",
              !selected && group.every((g) => g.offset < today) && "opacity-55",
            )}
            style={{ left: Math.max(0, offset * dayWidth - POLE), height: FLAG, minWidth: FLAG, paddingRight: group.length > 1 ? 6 : 0 }}
          >
            <FlagIcon className="h-5 w-5 shrink-0" />
            {group.length > 1 ? group.length : null}
          </button>
        );
      })}

      {/* Sticky, so the card stays inside the chart however far along its flag
          is, and is never cut off by the edge of the screen. */}
      <div id={cardId} aria-live="polite" className="pointer-events-none absolute inset-x-0 top-full flex pt-1">
        {/* A spacer, not a margin: a margin would stop the card sliding back. */}
        {open ? <span className="shrink-0" style={{ width: cardLeft }} /> : null}
        {open ? (
          <ul
            className="pointer-events-auto sticky shrink-0 space-y-3 rounded-xl border border-line-strong bg-panel p-4 text-sm shadow-xl shadow-black/30"
            style={{ width: CARD, maxWidth: `calc(100vw - ${railWidth + 16}px)`, left: railWidth + 8, right: 8 }}
          >
            {open.map(({ milestone, offset }) => (
              <li key={milestone.id} className="space-y-1">
                <p className="text-[15px] leading-snug font-bold text-pretty text-ink">{milestone.name}</p>
                <p className="text-ink">{formatDay(milestone.targetDate, "EEEE d MMMM yyyy")}</p>
                <p className="text-ink-2">{away(offset - today)}</p>
                {milestone.description ? <p className="text-pretty text-ink-2">{milestone.description}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
