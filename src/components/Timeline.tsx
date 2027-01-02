"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ClosingDetails } from "./ClosingDetails";
import { TeamFilter } from "./TeamFilter";
import { formatDay } from "@/lib/dates";
import { initialTeamFilter } from "@/lib/team-filter";
import { checklistProgress } from "@/lib/progress";
import { academicWeeks, type PeriodKind } from "@/lib/academic";
import {
  addDays,
  daysBetween,
  SEASON_END,
  SEASON_START,
  startOfDay,
  STATUS_LABEL,
} from "@/lib/domain";
import type {
  MemberView,
  MilestoneView,
  TaskView,
  TeamView,
  WorkstreamView,
} from "@/lib/project";
import { LATE_AFTER_DAYS, type ScheduledTask } from "@/lib/schedule";
import { Names, TOOLBAR_CONTROL } from "./ui";
import { SearchBox } from "./SearchBox";
import { taskMatcher } from "@/lib/search";
import { spareTimeLabel } from "./schedule-words";
import { peopleOn, shortNames } from "@/lib/names";

interface TimelineProps {
  tasks: TaskView[];
  teams: TeamView[];
  members: MemberView[];
  milestones: MilestoneView[];
  workstreams: WorkstreamView[];
  scheduled: Record<string, ScheduledTask>;
  asOf: string;
  initialTeamId?: string;
  /** The member signed in, whose own tasks glow. */
  viewerId?: string | null;
}

const ZOOM = { compact: 5, normal: 9, wide: 16 } as const;
type Zoom = keyof typeof ZOOM;

/**
 * How far back and forward the chart reaches.
 *
 * "Current" is the default because most questions are about the weeks either
 * side of today, but it previously started three days ago, which cut off
 * everything already under way. "Everything" spans the whole plan, earliest
 * planned start to latest finish, so past work is visible.
 */
const RANGES = {
  current: { label: "Current", back: 30, forward: 90 },
  upcoming: { label: "Upcoming", back: 0, forward: null },
  everything: { label: "Whole season", back: null, forward: null },
} as const;
type RangeKey = keyof typeof RANGES;

/** Tall enough for a task's name on two lines beside its bar. */
const ROW_HEIGHT = 44;
const BAR_HEIGHT = 26;
const GROUP_HEIGHT = 34;
const MILESTONE_HEIGHT = 36;
const TEAM_HEIGHT = 40;
/** The header's two bands: months, then weeks. */
const MONTH_ROW = 30;
const WEEK_ROW = 38;
const HEADER_HEIGHT = MONTH_ROW + WEEK_ROW;
/** Roughly how wide a character of a bar's 13px label is, to tell if it fits. */
const CHAR_WIDTH = 6.9;
/** Words on a solid bar. Every sub-team colour, and the red, takes dark text in either theme. */
const ON_BAR = "#14110f";

/**
 * Each kind of week's colour. Holidays and exams stand out from teaching weeks
 * at a glance; teaching weeks are left plain.
 */
const PERIOD_COLOUR: Record<PeriodKind, string | null> = {
  welcome: "var(--color-information)",
  teaching: null,
  holiday: "var(--color-success)",
  exams: "var(--color-warning)",
  season: null,
};
/** Hatched grey, which no sub-team colour can be mistaken for. */
const BLOCKED_FILL =
  "repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-text-muted) 52%, var(--color-bg)) 0 5px, color-mix(in srgb, var(--color-text-muted) 30%, var(--color-bg)) 5px 10px)";
/** From a late task's end date until now. Light enough in both themes for dark text. */
const LATE_FILL = "color-mix(in srgb, var(--color-danger) 70%, white)";
/** Running past its end date, but not by enough to be late. */
const overFill = (colour: string) => `color-mix(in srgb, ${colour} 68%, white)`;

/** The glow on the viewer's own bars; see --glow-mine-halo in globals.css. */
const BAR_GLOW = "var(--glow-mine-halo)";
const periodTint = (kind: PeriodKind | null, strength: number) => {
  const colour = kind ? PERIOD_COLOUR[kind] : null;
  return colour ? `color-mix(in srgb, ${colour} ${strength}%, transparent)` : undefined;
};

/**
 * Where a task's bar is drawn. It runs from its planned start to its planned
 * end, and on from there if it is expected to finish later: that second part
 * is what `due` splits off. A task with no end date is only a guess.
 */
function barOf(task: TaskView, sched: ScheduledTask): { from: Date; due: Date; to: Date } {
  const start = new Date(sched.earliestStart as unknown as string);
  const finish = new Date(sched.earliestFinish as unknown as string);
  if (task.status === "DONE" || !task.plannedEnd) return { from: start, due: finish, to: finish };
  const due = new Date(task.plannedEnd);
  const planned = task.plannedStart ? new Date(task.plannedStart) : start;
  const from = planned < start ? planned : start;
  return { from: from < due ? from : due, due, to: finish > due ? finish : due };
}

/** How much of the recent past is in view when the chart opens. */
const LEAD_DAYS = 14;
/** Four years. One task dated 2206 must not stop everyone's browser. */
const MAX_DAYS = 1461;
/**
 * Width of the frozen task-name column.
 *
 * Wide enough to read a task's whole name, which a bar has no room for. On a
 * phone it takes what it can while leaving enough chart to be a timeline.
 */
const RAIL_WIDE = 420;
const RAIL_NARROW = 152;

/**
 * True on phone-width viewports.
 *
 * Starts false so the server and the first client render agree; the effect
 * corrects it after mount. Matching on the client during render instead would
 * be a hydration mismatch.
 */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return narrow;
}

export function Timeline({
  tasks,
  teams,
  members,
  milestones,
  workstreams,
  scheduled,
  asOf,
  initialTeamId,
  viewerId,
}: TimelineProps) {
  /*
   * "wide" on a desktop, as the team asked for; "compact" on a phone.
   *
   * At 16px a day, a 250px-wide chart shows about two weeks, so a task that
   * runs a month has no visible end and the chart reads as a wall of bars.
   * 5px a day fits about seven weeks in the same space, which is enough to
   * see where a bar stops. Still a normal state variable, so the density
   * buttons continue to override it.
   */
  const [zoom, setZoom] = useState<Zoom>("wide");
  const [hideDone, setHideDone] = useState(true);
  const [query, setQuery] = useState("");
  // Empty means every team; see TeamFilter.
  const [teamFilter, setTeamFilter] = useState<string[]>(() => initialTeamFilter(initialTeamId, teams));
  const [range, setRange] = useState<RangeKey>("current");
  /** Sections folded down to one line: sub-team ids, or "milestones". */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const dayWidth = ZOOM[zoom];
  const narrow = useNarrow();
  const RAIL = narrow ? RAIL_NARROW : RAIL_WIDE;

  // Applied once, when the viewport width first becomes known. Guarded so it
  // never undoes a density the reader picked themselves.
  const zoomDefaulted = useRef(false);
  useEffect(() => {
    if (zoomDefaulted.current || !narrow) return;
    zoomDefaulted.current = true;
    setZoom("compact");
  }, [narrow]);

  /*
   * The width the chart has to fill. Without it a short range left the grid
   * stopping part-way across a wide screen, with bare page to its right.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setViewportWidth(entry.contentRect.width));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const today = startOfDay(new Date(asOf));
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const shortNameById = useMemo(() => shortNames(members), [members]);

  const matchesSearch = useMemo(
    () => taskMatcher(query, (id) => memberById.get(id)?.name),
    [query, memberById],
  );
  const visible = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!hideDone || t.status !== "DONE") &&
          (teamFilter.length === 0 || teamFilter.includes(t.teamId)) &&
          (!matchesSearch || matchesSearch(t)),
      ),
    [tasks, hideDone, teamFilter, matchesSearch],
  );

  /**
   * The window the chart covers. The natural extent comes from the work
   * itself -- earliest planned start through latest forecast finish, plus the
   * milestones -- and the chosen range then clamps it around today.
   */
  const { start, totalDays } = useMemo(() => {
    const dates: Date[] = [today];
    for (const task of visible) {
      if (task.plannedStart) dates.push(new Date(task.plannedStart));
      if (task.plannedEnd) dates.push(new Date(task.plannedEnd));
      const sched = scheduled[task.id];
      if (sched) {
        dates.push(new Date(sched.earliestStart as unknown as string));
        dates.push(new Date(sched.earliestFinish as unknown as string));
      }
    }
    for (const m of milestones) dates.push(new Date(m.targetDate));
    // The season runs to the September handover, so the chart does too.
    if (range === "everything") dates.push(SEASON_END);

    let earliest = dates.reduce((a, d) => (d < a ? d : a), dates[0]);
    let latest = dates.reduce((a, d) => (d > a ? d : a), dates[0]);

    const { back, forward } = RANGES[range];
    if (back !== null) {
      const floor = addDays(today, -back);
      if (earliest < floor) earliest = floor;
    }
    if (forward !== null) {
      const ceiling = addDays(today, forward);
      if (latest > ceiling) latest = ceiling;
    }
    // Never start after today, or the "today" marker falls off the chart.
    if (earliest > today) earliest = today;

    // The three-day lead-in keeps a bar starting on day one from being flush
    // against the axis; the season floor then wins over it, so the chart
    // opens on the season's first day and never earlier.
    let chartStart = addDays(startOfDay(earliest), -3);
    const floor = startOfDay(SEASON_START);
    if (chartStart < floor) chartStart = floor;
    // At least enough days to reach the right-hand edge of the screen from
    // where the chart opens, a week before today.
    const opensAt = Math.max(0, daysBetween(chartStart, today) - LEAD_DAYS);
    const toFill = opensAt + Math.ceil(Math.max(0, viewportWidth - RAIL) / dayWidth);
    return {
      start: chartStart,
      totalDays: Math.min(Math.max(daysBetween(chartStart, startOfDay(latest)) + 7, 14, toFill), MAX_DAYS),
    };
  }, [visible, scheduled, milestones, today, range, viewportWidth, RAIL, dayWidth]);

  const chartWidth = totalDays * dayWidth;

  /** The university's weeks across the chart; see lib/academic. */
  const weeks = useMemo(() => academicWeeks(start, totalDays), [start, totalDays]);
  const months = useMemo(() => monthsAcross(start, totalDays), [start, totalDays]);
  /** Where a week's column starts and how wide it is, clipped to the chart. */
  const weekBox = (offset: number) => {
    const from = Math.max(offset, 0);
    return { left: from * dayWidth, width: (Math.min(offset + 7, totalDays) - from) * dayWidth };
  };

  /** Team -> workstream -> tasks, keeping the shape uniform for teams with no
   *  workstreams so rows line up between the rail and the chart. */
  const grouped = useMemo(() => {
    const startOf = (t: TaskView) => {
      const sched = scheduled[t.id];
      return sched ? barOf(t, sched).from.getTime() : Infinity;
    };
    const byStart = (a: TaskView, b: TaskView) => {
      const [sa, sb] = [startOf(a), startOf(b)];
      return sa === sb ? 0 : sa - sb;
    };
    return teams
      .map((team) => {
        const teamTasks = visible.filter((t) => t.teamId === team.id);
        const teamStreams = workstreams
          .filter((w) => w.teamId === team.id)
          .sort((a, b) => a.position - b.position);

        const groups = teamStreams
          .map((ws) => {
            const tasks = teamTasks
              .filter((t) => t.workstreamId === ws.id)
              .sort(byStart);
            return {
              id: ws.id,
              label: ws.code ? `${ws.code}  ${ws.name}` : ws.name,
              // Workstream bands carry their sub-team's colour, the same
              // identity the board and the overview use.
              colour: team.colour,
              tasks,
            };
          })
          .filter((g) => g.tasks.length > 0);

        const ungrouped = teamTasks
          .filter(
            (t) => !t.workstreamId || !teamStreams.some((w) => w.id === t.workstreamId),
          )
          .sort(byStart);
        if (ungrouped.length > 0) {
          groups.push({
            id: `${team.id}-none`,
            label: "",
            colour: team.colour,
            tasks: ungrouped,
          });
        }

        // The team's whole span, drawn faintly on its header row.
        let spanStart = Infinity;
        let spanEnd = -Infinity;
        for (const task of teamTasks) {
          const sched = scheduled[task.id];
          if (!sched) continue;
          const bar = barOf(task, sched);
          spanStart = Math.min(spanStart, bar.from.getTime());
          spanEnd = Math.max(spanEnd, bar.to.getTime());
        }
        const span = Number.isFinite(spanStart) ? { from: new Date(spanStart), to: new Date(spanEnd) } : null;

        const late = teamTasks.filter((t) => (scheduled[t.id]?.lateDays ?? 0) > 0).length;
        return { team, groups, count: teamTasks.length, late, span };
      })
      .filter((g) => g.count > 0);
  }, [teams, visible, workstreams, scheduled]);

  /** Milestones inside the visible range, soonest first. */
  const milestonesInView = useMemo(
    () =>
      milestones
        .map((milestone) => ({ milestone, offset: daysBetween(start, new Date(milestone.targetDate)) }))
        .filter((m) => m.offset >= 0 && m.offset <= totalDays)
        .sort((a, b) => a.offset - b.offset),
    [milestones, start, totalDays],
  );

  const sections = ["milestones", ...grouped.map((g) => g.team.id)];
  const allFolded = grouped.length > 0 && grouped.every((g) => folded.has(g.team.id));
  const toggle = (id: string) =>
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const todayDays = daysBetween(start, today);
  const todayOffset = todayDays * dayWidth;

  /*
   * Open on today rather than on the left edge of the range.
   *
   * The range starts weeks before now, so opening at its left edge would show
   * mostly finished history. Two weeks of lead-in keeps the immediate past in
   * view without burying the present.
   */
  const chartRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || scrolledRef.current) return;
    const lead = LEAD_DAYS * dayWidth;
    chart.scrollLeft = Math.max(0, todayOffset - lead);
    scrolledRef.current = true;
  }, [todayOffset, dayWidth]);

  /*
   * How far the chart is scrolled, as --scroll-x on the chart itself, so a
   * bar that starts off to the left can keep its label in view (see the
   * bars). A CSS variable rather than state: nothing re-renders as you scroll.
   */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const update = () => chart.style.setProperty("--scroll-x", `${chart.scrollLeft}px`);
    update();
    chart.addEventListener("scroll", update, { passive: true });
    return () => chart.removeEventListener("scroll", update);
  }, []);

  // Range and zoom changes rebuild the axis, so re-anchor on the next paint.
  useEffect(() => {
    scrolledRef.current = false;
  }, [range, zoom]);

  return (
    <div ref={rootRef} data-fills-screen className="flex h-[calc(100dvh-3.5rem)] flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-6">
        <SearchBox value={query} onChange={setQuery} className="w-full sm:w-56" />
        <div data-tour="filters">
          <TeamFilter
            id="timeline-team-filter"
            teams={teams}
            selected={teamFilter}
            onChange={setTeamFilter}
          />
        </div>

          <select
            data-tour="range"
            aria-label="Range"
            value={range}
            onChange={(e) => setRange(e.target.value as RangeKey)}
            className={TOOLBAR_CONTROL}
          >
            {(Object.keys(RANGES) as RangeKey[]).map((key) => (
              <option key={key} value={key}>
                {RANGES[key].label}
              </option>
            ))}
          </select>

        <div
          role="group"
          aria-label="Zoom"
          className="flex h-9 items-center rounded-md bg-panel p-[3px]"
        >
          {(Object.keys(ZOOM) as Zoom[]).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setZoom(level)}
              aria-pressed={zoom === level}
              className={clsx(
                "h-full rounded px-3 text-sm font-medium capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                zoom === level
                  ? "bg-line text-ink"
                  : "text-ink-2 hover:text-ink",
              )}
            >
              {level}
            </button>
          ))}
        </div>

        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-ink-2 hover:text-ink">
          <input
            type="checkbox"
            checked={hideDone}
            onChange={(e) => setHideDone(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-[var(--color-accent)]"
          />
          Hide completed
        </label>

        <span className="ml-auto text-sm text-ink-2 tabular-nums" data-testid="timeline-count" aria-live="polite">
          {matchesSearch
            ? visible.length === 0
              ? "No matches"
              : visible.length === 1
                ? "1 match"
                : `${visible.length} matches`
            : `${visible.length} tasks`}
        </span>

        {/* What the colours mean, behind a button: nine swatches across the top
            of the page was more key than chart. */}
        <ClosingDetails className="relative">
          <summary className={`flex cursor-pointer list-none items-center ${TOOLBAR_CONTROL} [&::-webkit-details-marker]:hidden`}>
            Key
          </summary>
          <dl className="absolute top-full right-0 z-40 mt-1.5 w-72 space-y-2.5 rounded-xl border border-line-strong bg-panel p-4 text-sm shadow-xl shadow-black/30">
            {viewerId ? <KeyItem swatch={{ boxShadow: BAR_GLOW, backgroundColor: "var(--color-line)" }}>Your tasks</KeyItem> : null}
            <KeyItem swatch={{ backgroundColor: "var(--team-electronics)" }}>Planned dates, in the sub-team&apos;s colour</KeyItem>
            <KeyItem swatch={{ backgroundColor: overFill("var(--team-electronics)") }}>Running past its end date</KeyItem>
            <KeyItem swatch={{ backgroundColor: LATE_FILL }}>More than {LATE_AFTER_DAYS} days late</KeyItem>
            <KeyItem swatch={{ backgroundImage: BLOCKED_FILL }}>Blocked</KeyItem>
            <KeyItem swatch={{ border: "1.5px dashed var(--color-text-muted)" }}>No end date, so this is a guess</KeyItem>
            <KeyItem swatch={{ backgroundColor: "var(--color-milestone)" }}>Milestone</KeyItem>
            <KeyItem swatch={{ backgroundColor: "var(--color-today)", width: 2, marginInline: 11 }}>Today</KeyItem>
            <KeyItem swatch={{ backgroundColor: periodTint("holiday", 40) }}>University holidays</KeyItem>
            <KeyItem swatch={{ backgroundColor: periodTint("exams", 40) }}>Exams</KeyItem>
          </dl>
        </ClosingDetails>
      </div>

      {/*
       * One scroll container for both axes. The task names are ordinary
       * cells pinned with `position: sticky; left: 0`, so they scroll
       * vertically with their own bars instead of being a separate pane
       * that has to be kept in step. It stays when no task matches, so it is
       * still where it was once one does.
       */}
        <div
          ref={chartRef}
          data-tour="chart"
          className="overscroll-none-safe relative flex-1 overflow-auto"
        >
          <div
            className="relative"
            style={{ width: RAIL + chartWidth, minWidth: "100%" }}
          >
            <div
              className="sticky top-0 z-30 flex border-b border-line bg-canvas"
              style={{ height: HEADER_HEIGHT }}
            >
              <div
                className="sticky left-0 z-20 flex shrink-0 items-end justify-between gap-2 border-r border-line bg-canvas px-3 pb-2 text-sm font-medium text-ink-2"
                style={{ width: RAIL }}
              >
                <span>Task</span>
                {narrow ? null : (
                  <button
                    type="button"
                    onClick={() => setFolded(allFolded ? new Set() : new Set(sections))}
                    className="mr-auto ml-3 rounded text-sm font-medium text-ink underline decoration-ink-3 underline-offset-4 hover:decoration-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {allFolded ? "Show every task" : "Sub-teams only"}
                  </button>
                )}
                {narrow ? null : <span className="w-28 text-right">Assigned to</span>}
              </div>
              <div className="relative shrink-0" style={{ width: chartWidth }}>
                {/* Each name sticks just past the frozen column while its
                    month is on screen. overflow: clip, not hidden -- hidden
                    would make each month its own scroll box and stop it. */}
                {months.map((month) => (
                  <div
                    key={`month-${month.offset}`}
                    className="absolute top-0 overflow-clip border-l border-line-strong"
                    style={{ left: month.offset * dayWidth, width: month.days * dayWidth, height: MONTH_ROW }}
                  >
                    <span
                      className="sticky inline-block px-2 text-sm leading-[30px] font-bold whitespace-nowrap text-ink"
                      style={{ left: RAIL }}
                    >
                      {formatDay(month.first, month.days * dayWidth < 90 ? "MMM" : "MMMM yyyy")}
                    </span>
                  </div>
                ))}
                {/* One cell per week: the Monday's date, and the week as the
                    university counts it. This week is filled in. */}
                {weeks.map((week) => {
                  const current = todayDays >= week.offset && todayDays < week.offset + 7;
                  return (
                    <div
                      key={`week-${week.offset}`}
                      title={`${week.long || "Week"}, week of ${formatDay(week.monday, "d MMM yyyy")}`}
                      className={clsx(
                        "absolute overflow-hidden border-t border-l border-line",
                        zoom === "compact" ? "px-1" : "px-2",
                        current ? "text-canvas" : "text-ink",
                      )}
                      style={{
                        ...weekBox(week.offset),
                        top: MONTH_ROW,
                        height: WEEK_ROW,
                        backgroundColor: current ? "var(--color-today)" : periodTint(week.kind, 22),
                      }}
                    >
                      <span className="block truncate pt-1 text-[13px] leading-4 font-semibold tabular-nums">
                        {formatDay(week.monday, "d")}
                      </span>
                      <span className={clsx("block truncate text-[11px] leading-[14px]", current ? "" : "text-ink-2")}>
                        {(zoom === "compact" ? week.short : week.label) || "\u00a0"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="relative">
              {/* Gridlines, today and milestones run the full height of the
                  body, behind the rows, offset past the frozen rail. */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 z-0"
                style={{ left: RAIL, width: chartWidth }}
              >
                {/* Holidays and exams tint their weeks all the way down. */}
                {weeks.map((week) => (
                  <span
                    key={`wk-${week.offset}`}
                    className={clsx("absolute inset-y-0", week.offset > 0 && "border-l border-line/50")}
                    style={{ ...weekBox(week.offset), backgroundColor: periodTint(week.kind, 7) }}
                  />
                ))}
                {months
                  .filter((month) => month.offset > 0)
                  .map((month) => (
                    <span
                      key={`ml-${month.offset}`}
                      style={{ left: month.offset * dayWidth }}
                      className="absolute inset-y-0 w-px bg-line-strong"
                    />
                  ))}
                {milestonesInView.map(({ milestone, offset }) => (
                  <span
                    key={milestone.id}
                    style={{
                      left: offset * dayWidth,
                      backgroundImage:
                        "linear-gradient(var(--color-milestone) 60%, transparent 60%)",
                      backgroundSize: "1px 6px",
                    }}
                    className="absolute inset-y-0 w-px"
                  />
                ))}
                {/* Today reads as the one line you look for first, so it is
                    solid, full strength and a shade wider than a gridline. */}
                <span
                  style={{ left: todayOffset }}
                  className="absolute inset-y-0 w-0.5 bg-today"
                />
              </div>

              {milestonesInView.length > 0 ? (
                <div className="relative z-10">
                  <Row
                    height={TEAM_HEIGHT}
                    chartWidth={chartWidth}
                    railWidth={RAIL}
                    tone="team"
                    accent="var(--color-milestone)"
                    rail={<SectionToggle name="Milestones" count={narrow ? "" : `${milestonesInView.length}`} open={!folded.has("milestones")} onToggle={() => toggle("milestones")} />}
                  >
                    {folded.has("milestones")
                      ? milestonesInView.map(({ milestone, offset }) => (
                          <span
                            key={milestone.id}
                            title={`${milestone.name}, ${formatDay(milestone.targetDate, "d MMM yyyy")}`}
                            className="absolute top-1/2 h-3.5 w-3.5 -translate-1/2 rotate-45 rounded-[2px] bg-milestone"
                            style={{ left: offset * dayWidth }}
                          />
                        ))
                      : null}
                  </Row>
                  {folded.has("milestones")
                    ? null
                    : milestonesInView.map(({ milestone, offset }) => {
                        const past = offset < todayDays;
                        const left = offset * dayWidth;
                        return (
                          <Row
                            key={milestone.id}
                            height={narrow ? ROW_HEIGHT : MILESTONE_HEIGHT}
                            chartWidth={chartWidth}
                            railWidth={RAIL}
                            tone="task"
                            accent="var(--color-milestone)"
                            rail={
                              <span
                                title={milestone.name}
                                className={clsx("flex w-full items-center gap-3 pr-3 pl-4 text-[13px] leading-[17px]", past ? "text-ink-2" : "font-medium text-ink")}
                              >
                                <span className="line-clamp-2 min-w-0 flex-1 text-pretty">{milestone.name}</span>
                                {narrow ? null : (
                                  <span className="shrink-0 text-ink-2 tabular-nums">{past ? "Passed" : daysAway(offset - todayDays)}</span>
                                )}
                              </span>
                            }
                          >
                            <span
                              className={clsx(
                                "absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-[4px] bg-milestone px-2 text-[13px] font-semibold whitespace-nowrap text-canvas tabular-nums",
                                past && "opacity-55",
                              )}
                              style={{ height: BAR_HEIGHT, ...(left > chartWidth - 70 ? { right: chartWidth - left } : { left }) }}
                            >
                              {formatDay(milestone.targetDate, "d MMM")}
                            </span>
                          </Row>
                        );
                      })}
                </div>
              ) : null}

              {grouped.length === 0 ? (
                <p className="sticky left-0 z-10 border-r border-line bg-canvas px-3 py-8 text-sm text-ink-2" style={{ width: RAIL }}>No tasks match these filters.</p>
              ) : null}

              {grouped.map(({ team, groups, count, late, span }) => {
                // Searching opens everything, or a match could be out of sight.
                const open = !folded.has(team.id) || matchesSearch !== null;
                return (
                <div key={team.id} className="relative z-10">
                  <Row
                    height={TEAM_HEIGHT}
                    chartWidth={chartWidth}
                    railWidth={RAIL}
                    tone="team"
                    accent={team.colour}
                    rail={
                      <SectionToggle
                        name={team.name}
                        count={narrow ? "" : `${count} ${count === 1 ? "task" : "tasks"}`}
                        late={narrow ? 0 : late}
                        open={open}
                        onToggle={() => toggle(team.id)}
                      />
                    }
                  >
                    {span && !open ? (
                      <span
                        title={`${team.name}: ${formatDay(span.from, "d MMM")} – ${formatDay(span.to, "d MMM")}`}
                        className="absolute top-1/2 -translate-y-1/2 rounded-[4px]"
                        style={{
                          left: daysBetween(start, span.from) * dayWidth,
                          width: Math.max(daysBetween(span.from, span.to), 1) * dayWidth,
                          height: BAR_HEIGHT,
                          backgroundColor: team.colour,
                        }}
                      />
                    ) : null}
                  </Row>

                  {(open ? groups : []).map((group) => (
                    <div key={group.id}>
                      {group.label ? (
                        <Row
                          height={GROUP_HEIGHT}
                          chartWidth={chartWidth}
                          railWidth={RAIL}
                          tone="group"
                          accent={group.colour}
                        >
                          <span className="flex w-full min-w-0 items-center pt-1.5 pl-1">
                            <span className="truncate text-[13px] font-semibold text-ink-2" title={group.label}>
                              {group.label}
                            </span>
                          </span>
                        </Row>
                      ) : null}

                      {group.tasks.map((task) => {
                        const sched = scheduled[task.id];
                        const done = task.status === "DONE";
                        const blocked = task.status === "BLOCKED";
                        const undated = !done && !task.plannedEnd;
                        const lateBy = sched?.lateDays ?? 0;
                        const progress = done ? 0 : (checklistProgress(task)?.percent ?? 0);
                        const people = peopleOn(task.assigneeIds, memberById, shortNameById, viewerId);
                        const mine = people.some((p) => p.you);
                        const whoText = people.map((p) => p.short).join(", ") || (task.ownerLabel ?? "");
                        const href = `/board?task=${task.id}`;
                        return (
                          <Row
                            key={task.id}
                            height={ROW_HEIGHT}
                            chartWidth={chartWidth}
                            railWidth={RAIL}
                            tone="task"
                            accent={team.colour}
                            rail={
                              <Link
                                href={href}
                                title={`${task.key}: ${task.title}`}
                                className="flex h-full w-full items-center gap-2 pr-3 pl-4 text-[13px] leading-[17px] transition-colors hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
                              >
                                {narrow ? null : (
                                  <span className="w-[4.25rem] shrink-0 whitespace-nowrap tabular-nums text-ink-3" translate="no">
                                    {task.key}
                                  </span>
                                )}
                                <span className={clsx("line-clamp-2 min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]", done ? "text-ink-2" : "font-medium text-ink")}>
                                  {task.title}
                                </span>
                                {narrow ? null : people.length > 0 ? (
                                  <Names people={people} max={2} countRest className="w-28 shrink-0 truncate text-right text-[13px] font-medium" />
                                ) : (
                                  <span title={whoText || undefined} className="w-28 shrink-0 truncate text-right text-ink-2">
                                    {whoText}
                                  </span>
                                )}
                              </Link>
                            }
                          >
                            {sched ? (
                              <Bar
                                task={task}
                                bar={barOf(task, sched)}
                                colour={team.colour}
                                start={start}
                                dayWidth={dayWidth}
                                chartWidth={chartWidth}
                                href={href}
                                who={whoText}
                                named={narrow}
                                mine={mine}
                                progress={progress}
                                lateBy={lateBy}
                                note={
                                  [
                                    blocked ? "Blocked" : null,
                                    lateBy > 0 ? `${lateBy} days late` : sched.needsUpdate ? "Needs an update" : undated ? "No end date" : null,
                                  ]
                                    .filter(Boolean)
                                    .join(", ")
                                }
                                spare={done || undated ? null : spareTimeLabel(sched.slackDays)}
                              />
                            ) : null}
                          </Row>
                        );
                      })}
                    </div>
                  ))}
                </div>
                );
              })}
            </div>
          </div>
        </div>
    </div>
  );
}

const monthAfter = (first: Date) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));

/** The months the chart passes through, clipped to it. */
function monthsAcross(start: Date, totalDays: number): { offset: number; days: number; first: Date }[] {
  const months: { offset: number; days: number; first: Date }[] = [];
  for (let first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); ; first = monthAfter(first)) {
    const offset = Math.max(0, daysBetween(start, first));
    if (offset >= totalDays) return months;
    const next = daysBetween(start, monthAfter(first));
    months.push({ offset, days: Math.min(next, totalDays) - offset, first });
  }
}

/** A section's name, which folds it down to this one line and back. */
function SectionToggle({ name, count, late = 0, open, onToggle }: { name: string; count: string; late?: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex h-full w-full items-center gap-2 pr-3 pl-4 text-left transition-[filter] hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
    >
      <svg viewBox="0 0 16 16" aria-hidden className={clsx("h-4 w-4 shrink-0 text-ink-2 transition-transform", open && "rotate-90")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m6 3.5 4.5 4.5L6 12.5" />
      </svg>
      <span className="type-wide truncate text-[15px] font-bold text-ink">{name}</span>
      <span className="ml-auto shrink-0 text-[13px] text-ink-2 tabular-nums">
        {count}
        {late > 0 ? (
          <>
            , <span className="font-semibold text-danger">{late} late</span>
          </>
        ) : null}
      </span>
    </button>
  );
}

const daysAway = (days: number) => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`);
const shortDate = (date: Date) => formatDay(date, "d MMM");

/**
 * One task's bar: solid for its planned dates, and on in a paler shade, or in
 * red once it is late, if it is running past them. Its dates are written on it
 * (who it is for, on a phone, where the names have no column), and anything
 * that needs saying about it comes after. Opens the task on the board.
 */
function Bar({
  task, bar, colour, start, dayWidth, chartWidth, href, who, named, mine, progress, lateBy, note, spare,
}: {
  task: TaskView;
  bar: { from: Date; due: Date; to: Date };
  colour: string;
  start: Date;
  dayWidth: number;
  chartWidth: number;
  href: string;
  who: string;
  /** Write who it is for on the bar rather than its dates. */
  named: boolean;
  mine: boolean;
  progress: number;
  lateBy: number;
  note: string;
  spare: string | null;
}) {
  const done = task.status === "DONE";
  const blocked = task.status === "BLOCKED";
  const undated = !done && !task.plannedEnd;
  const left = daysBetween(start, bar.from) * dayWidth;
  const width = Math.max(daysBetween(bar.from, bar.to), 0.5) * dayWidth;
  const right = left + width;
  const over = Math.max(0, daysBetween(bar.due, bar.to)) * dayWidth;
  const dates = undated ? "" : `${shortDate(bar.from)} – ${shortDate(bar.due)}`;
  const text = named ? who : dates;

  // Written on the bar when it fits in the part the chart covers; otherwise
  // beside it, after unless that runs off the edge and there is more before.
  const inside = text !== "" && Math.min(right, chartWidth) - Math.max(left, 0) >= text.length * CHAR_WIDTH + (done ? 34 : 18);
  const beside = [inside ? "" : text, note].filter(Boolean);
  const roomAfter = chartWidth - right - 12;
  const after = roomAfter >= 130 || left - 12 < roomAfter;

  const title = [
    `${task.key}: ${task.title}`,
    who,
    STATUS_LABEL[task.status],
    dates,
    over > 0 ? `Now expected ${shortDate(bar.to)}` : "",
    lateBy > 0 ? `${lateBy} days late` : undated ? "No end date" : "",
    blocked ? (task.flagReason ?? "") : "",
    spare ?? "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      <Link
        href={href}
        title={title}
        style={{
          left,
          width,
          height: BAR_HEIGHT,
          // Work that began before what is in view has its label moved along to
          // where the bar comes into view. Never more than the bar is wide, or
          // one that ends before the view would stretch into it.
          paddingLeft: `max(8px, min(calc(var(--scroll-x, 0px) - ${left}px + 8px), ${Math.max(8, width - 8)}px))`,
          color: done || blocked || undated ? "var(--color-text)" : ON_BAR,
          backgroundColor: undated || blocked ? undefined : done ? `color-mix(in srgb, ${colour} 26%, var(--color-bg))` : colour,
          backgroundImage: blocked ? BLOCKED_FILL : undefined,
          border: undated && !blocked ? `1.5px dashed color-mix(in srgb, ${colour} 75%, var(--color-text))` : undefined,
          boxShadow: mine ? BAR_GLOW : undefined,
        }}
        className="absolute top-1/2 flex -translate-y-1/2 items-center gap-1.5 overflow-hidden rounded-[4px] pr-2 transition-[filter] hover:brightness-110 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        {over > 0 && !blocked ? (
          <span aria-hidden className="absolute inset-y-0 right-0" style={{ width: over, backgroundColor: lateBy > 0 ? LATE_FILL : overFill(colour) }} />
        ) : null}
        {/* How much of the checklist is done, along the bottom. */}
        {progress > 0 ? (
          <span aria-hidden className="absolute bottom-0 left-0 h-1" style={{ width: `${progress}%`, backgroundColor: blocked || undated ? colour : "rgb(20 17 15 / 0.6)" }} />
        ) : null}
        {done && width >= 20 ? (
          <svg viewBox="0 0 12 12" aria-hidden className="relative h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.5 5 9l4.5-6" />
          </svg>
        ) : null}
        {inside ? (
          // All of it or none: gone, not cut short, once too little of the bar
          // is left in view to hold it.
          <span
            aria-hidden
            className="relative overflow-hidden text-[13px] font-semibold whitespace-nowrap tabular-nums"
            style={{ maxWidth: `clamp(0px, (${right}px - var(--scroll-x, 0px) - ${Math.ceil(text.length * CHAR_WIDTH) + 12}px) * 999, 40rem)` }}
          >
            {text}
          </span>
        ) : null}
        <span className="sr-only">
          {task.key} {task.title}, {STATUS_LABEL[task.status]}
          {dates ? `, ${dates}` : ""}
          {note ? `, ${note}` : ""}
        </span>
      </Link>
      {beside.length > 0 ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 flex -translate-y-1/2 gap-2 rounded bg-canvas/85 px-1.5 text-[13px] whitespace-nowrap text-ink-2 tabular-nums"
          style={after ? { left: right + 4 } : { right: chartWidth - left + 4 }}
        >
          {inside || !text ? null : <span>{text}</span>}
          {note ? <span className={clsx("font-semibold", lateBy > 0 || blocked ? "text-danger" : "text-warning")}>{note}</span> : null}
        </span>
      ) : null}
    </>
  );
}

function KeyItem({ swatch, children }: { swatch: React.CSSProperties; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <dt aria-hidden className="mt-0.5 h-4 w-6 shrink-0 rounded-[3px]" style={swatch} />
      <dd className="text-ink text-pretty">{children}</dd>
    </div>
  );
}

/**
 * One timeline row: a frozen label cell plus the chart area beside it. Both
 * halves live in the same flex row, which is what keeps the names aligned
 * with their bars no matter how the container is scrolled.
 */
function Row({
  height,
  chartWidth,
  railWidth,
  tone,
  accent,
  rail,
  children,
}: {
  height: number;
  chartWidth: number;
  railWidth: number;
  tone: "team" | "group" | "task";
  accent?: string;
  rail?: React.ReactNode;
  children?: React.ReactNode;
}) {
  // The label cell must be opaque: it is pinned over the gridlines behind it.
  const background = tone === "team" ? "bg-elevated" : "bg-canvas";
  const band = tone === "team" && accent ? { backgroundColor: `color-mix(in srgb, ${accent} 24%, var(--color-bg))` } : undefined;
  return (
    <div
      className={clsx(
        "group/row flex",
        // Stays under the header while its own rows scroll past.
        tone === "team" && "sticky z-[25] border-y border-line",
        tone === "task" && "border-b border-line/60",
      )}
      style={{ height, top: tone === "team" ? HEADER_HEIGHT : undefined }}
    >
      <div
        className={clsx(
          "sticky left-0 z-20 flex shrink-0 items-center border-r border-line",
          rail ? "" : "px-3",
          background,
          tone === "task" && "group-hover/row:bg-elevated",
        )}
        style={{
          width: railWidth,
          ...band,
          // The team's colour down the left edge of all its rows, so a section
          // holds together when its name has scrolled away.
          ...(accent ? { boxShadow: `inset 4px 0 0 ${accent}` } : {}),
        }}
      >
        {rail ?? children}
      </div>
      <div
        className={clsx(
          "relative shrink-0",
          // Nothing in a row may widen the chart: not a long label, nor a
          // team's span that runs on past the range shown.
          "overflow-hidden",
          tone === "task" && "transition-colors group-hover/row:bg-elevated/50",
        )}
        style={{ width: chartWidth, ...band }}
      >
        {rail ? children : null}
      </div>
    </div>
  );
}
