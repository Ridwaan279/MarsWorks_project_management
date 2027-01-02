import clsx from "clsx";
import Link from "next/link";
import { differenceInCalendarDays, format } from "date-fns";
import { loadProjectView } from "@/lib/project";
import { STATUS_LABEL } from "@/lib/domain";
import { currentViewer } from "@/lib/auth/session";
import { EmptyState, HealthLabel, SectionHeading, formatDays } from "@/components/ui";
import { MilestoneRoute } from "@/components/MilestoneRoute";
import { poster, posterSmall } from "@/components/rover/team/pictures";
import { SheetSyncStatus } from "@/components/SheetSyncStatus";
import { TaskRow } from "@/components/TaskRow";

// Always reflect the current database state; a cached dashboard is worse than
// no dashboard when the whole point is "is anyone behind right now".
export const dynamic = "force-dynamic";

/** How many of the viewer's own tasks to list before pointing at the board. */
const MINE_SHOWN = 6;

/** Never split at its hyphen in the heading. */
const SUB_TEAMS = <span className="whitespace-nowrap">sub-teams</span>;

const HERO_LINK =
  "rounded font-medium text-[#ff8a3d] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8a3d]";

/**
 * The page a sub-team lead opens to answer "is anyone behind?", and a member
 * opens to answer "what should I be doing?".
 *
 * The heading is the answer to the first; the sub-teams under it are the
 * detail, each a link into the page that explains it. Beside them are the
 * viewer's own tasks, and under both the deadlines.
 */
export default async function OverviewPage() {
  const [project, viewer] = await Promise.all([loadProjectView(), currentViewer()]);
  const viewerId = viewer.member?.id;
  const healthByTeam = new Map(project.health.map((h) => [h.teamId, h]));
  const teamById = new Map(project.teams.map((t) => [t.id, t]));

  const openTasks = project.tasks.filter((t) => t.status !== "DONE");
  const undatedCount = openTasks.filter((t) => !t.plannedEnd).length;
  const staleCount = project.health.reduce((sum, h) => sum + h.staleTasks, 0);
  const behindCount = project.health.filter((h) => h.health === "BEHIND").length;
  // A sub-team with no tasks yet counts as "at risk" to the forecast, but
  // there is nothing there to attend to, so the headline leaves it out.
  const atRiskCount = project.health.filter((h) => h.health === "AT_RISK" && h.total > 0).length;

  // Soonest due first; undated work last.
  const mine = viewerId
    ? openTasks
        .filter((t) => t.assigneeIds.includes(viewerId))
        .sort((a, b) => (a.plannedEnd?.getTime() ?? Infinity) - (b.plannedEnd?.getTime() ?? Infinity))
    : [];
  const anyMilestoneWork = project.schedule.milestones.some((m) => m.hasFeedingWork);
  // A deadline that has gone is worth its place only while work is left on it.
  const openByMilestone = new Map<string, number>();
  for (const t of openTasks) {
    if (t.milestoneId) openByMilestone.set(t.milestoneId, (openByMilestone.get(t.milestoneId) ?? 0) + 1);
  }
  const milestones = project.milestones.filter(
    (m) => openByMilestone.has(m.id) || differenceInCalendarDays(m.targetDate, project.asOf) >= 0,
  );

  return (
    <div className="mx-auto max-w-[78rem] px-4 pt-8 pb-10 sm:px-6 sm:pt-12">
      {/* The team's rover at dusk, in both themes: it is a picture, so its
          words have colours of their own. */}
      <header className="relative overflow-hidden rounded-xl bg-[#0e0b0a] text-[#f2f4f7]">
        <picture>
          <source media="(max-width: 63.99rem)" srcSet={posterSmall.src} />
          <img
            src={poster.src}
            width={poster.width}
            height={poster.height}
            alt="The MarsWorks rover on Martian ground"
            fetchPriority="high"
            className="hero-rover absolute -right-32 -bottom-12 w-[33rem] max-w-none sm:-right-40 sm:-bottom-16 sm:w-[44rem] lg:-right-20 lg:-bottom-14 lg:w-[46rem]"
          />
        </picture>
        <div className="relative flex min-h-[25rem] flex-col gap-2 px-5 py-6 sm:min-h-[19rem] sm:max-w-[30rem] sm:px-8 sm:py-8 lg:max-w-[34rem]">
          <p className="text-sm text-[#b9bec7] tabular-nums">{format(project.asOf, "EEEE d MMMM yyyy")}</p>
          <h1 className="type-wide text-[2rem] leading-[1.08] font-bold tracking-tight text-balance sm:text-[2.75rem]">
            {behindCount > 0
              ? <>{behindCount} of {project.teams.length} {SUB_TEAMS} {behindCount === 1 ? "is" : "are"} behind schedule</>
              : atRiskCount > 0
                ? <>{atRiskCount} of {project.teams.length} {SUB_TEAMS} {atRiskCount === 1 ? "needs" : "need"} attention</>
                : "Every sub-team is on track"}
          </h1>
          <p data-tour="summary" className="mt-1 w-fit text-base text-[#d3d7dd] text-pretty">
            {staleCount === 0 && undatedCount === 0 ? (
              `All ${openTasks.length} open tasks are up to date and have an end date.`
            ) : (
              <>
                {staleCount > 0 ? (
                  <Link href="/teams#update" className={HERO_LINK}>
                    {staleCount} {staleCount === 1 ? "task needs" : "tasks need"} an update
                  </Link>
                ) : null}
                {staleCount > 0 && undatedCount > 0 ? " and " : null}
                {undatedCount > 0 ? (
                  <Link href="/teams#undated" className={HERO_LINK}>
                    {undatedCount} {undatedCount === 1 ? "has" : "have"} no end date
                  </Link>
                ) : null}
                .
              </>
            )}
          </p>
          <div className="text-sm text-[#b9bec7]">
            <SheetSyncStatus />
          </div>
        </div>
      </header>

      <div className={clsx("mt-10 grid gap-x-16 gap-y-12", viewerId && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]")}>
        <section>
          <div className="flex items-baseline justify-between gap-4">
            <SectionHeading>Sub-teams</SectionHeading>
            <Link
              href="/teams"
              className="rounded text-sm font-medium text-accent underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Compare in a table
            </Link>
          </div>

          <ul data-tour="teams" className={clsx("mt-2", !viewerId && "grid gap-x-16 md:grid-cols-2")}>
            {project.teams.map((team) => {
              const health = healthByTeam.get(team.id);
              if (!health) return null;
              const open = health.total - health.done;
              return (
                <li key={team.id}>
                  <Link
                    href={`/teams#${team.key.toLowerCase()}`}
                    className="-mx-3 block rounded-md px-3 py-2.5 transition-colors hover:bg-panel focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2.5 text-sm">
                      <h3 className="text-[15px] font-semibold">{team.name}</h3>
                      {health.total > 0 ? (
                        <p className="text-ink-2 tabular-nums">
                          {health.completionPct}% done, {open} open
                          {health.blocked > 0 ? (
                            <span className="font-medium text-danger">, {health.blocked} blocked</span>
                          ) : null}
                        </p>
                      ) : null}
                      <p className="ml-auto text-ink-2">
                        {health.total === 0 ? (
                          "No tasks yet"
                        ) : health.lateTasks > 0 ? (
                          <span
                            className={`font-medium tabular-nums ${health.health === "BEHIND" ? "text-danger" : "text-warning"}`}
                          >
                            {health.health === "BEHIND" ? "Behind schedule, " : null}
                            {health.lateTasks} {health.lateTasks === 1 ? "task" : "tasks"} late
                          </span>
                        ) : health.staleTasks > 0 ? (
                          <span className="tabular-nums">
                            {health.staleTasks} {health.staleTasks === 1 ? "needs" : "need"} an update
                          </span>
                        ) : health.undatedTasks > 0 ? (
                          <span className="tabular-nums">
                            {health.undatedTasks} without an end date
                          </span>
                        ) : health.forecastFinish ? (
                          `On track for ${format(health.forecastFinish, "d MMM")}`
                        ) : (
                          "All work complete"
                        )}
                      </p>
                    </div>
                    {/* The sub-team's colour does the work of the bar and of
                        saying whose it is, so nothing else needs to. */}
                    <div
                      role="progressbar"
                      aria-label={`${team.name} progress`}
                      aria-valuenow={health.completionPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="mt-2 h-2.5 overflow-hidden rounded-[3px]"
                      style={{ backgroundColor: `color-mix(in srgb, ${team.colour} 20%, var(--color-bg))` }}
                    >
                      <div
                        className="h-full"
                        style={{ width: `${health.completionPct}%`, backgroundColor: team.colour }}
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

          {viewerId ? (
            <section>
              <SectionHeading count={mine.length}>Your tasks</SectionHeading>
              {mine.length === 0 ? (
                <EmptyState title="Nothing is assigned to you." />
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {mine.slice(0, MINE_SHOWN).map((task) => {
                    const late = (project.schedule.tasks.get(task.id)?.lateDays ?? 0) > 0;
                    return (
                      <TaskRow
                        key={task.id}
                        href={`/board?task=${task.id}`}
                        colour={teamById.get(task.teamId)!.colour}
                        title={task.title}
                        detail={
                          <span className={task.status === "BLOCKED" ? "text-danger" : undefined}>
                            {STATUS_LABEL[task.status]}
                          </span>
                        }
                        value={
                          task.plannedEnd ? (
                            <span className={late ? "font-medium text-danger" : "text-ink-2"}>
                              {task.plannedEnd < project.asOf ? "Was due" : "Due"} {format(task.plannedEnd, "d MMM")}
                            </span>
                          ) : (
                            <span className="text-warning">No end date</span>
                          )
                        }
                      />
                    );
                  })}
                </ul>
              )}
              {mine.length > MINE_SHOWN ? (
                <p className="mt-2 text-sm text-ink-2">
                  And {mine.length - MINE_SHOWN} more on{" "}
                  <Link href="/board" className="font-medium text-accent underline-offset-2 hover:underline">
                    the board
                  </Link>
                </p>
              ) : null}
            </section>
          ) : null}
      </div>

      {milestones.length > 0 ? (
        <div className="mt-14">
          <MilestoneRoute
            aside={anyMilestoneWork ? undefined : "No tasks with an end date are linked to these yet, so there is no forecast for them."}
            stops={milestones.map((milestone) => {
              const forecast = project.schedule.milestones.find((m) => m.id === milestone.id);
              const away = differenceInCalendarDays(milestone.targetDate, project.asOf);
              const open = openByMilestone.get(milestone.id) ?? 0;
              return {
                id: milestone.id,
                name: milestone.name,
                date: milestone.targetDate,
                away,
                note:
                  away < 0 ? (
                    <span className="font-medium text-danger">
                      {open} linked {open === 1 ? "task" : "tasks"} still open
                    </span>
                  ) : forecast?.hasFeedingWork ? (
                    <HealthLabel
                      level={forecast.varianceDays > 2 ? "BEHIND" : forecast.varianceDays > 0 ? "AT_RISK" : "ON_TRACK"}
                      label={formatDays(forecast.varianceDays)}
                    />
                  ) : null,
              };
            })}
          />
        </div>
      ) : null}

      <footer className="mt-16 flex flex-wrap items-center justify-end border-t border-line pt-5 text-sm text-ink-2">
        <Link href="/privacy" className="rounded underline-offset-4 hover:text-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          Privacy policy
        </Link>
      </footer>
    </div>
  );
}
