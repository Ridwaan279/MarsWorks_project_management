import clsx from "clsx";
import Link from "next/link";
import { unfinished } from "@/lib/blocking";
import { formatDay } from "@/lib/dates";
import { loadProjectView } from "@/lib/project";
import { BEHIND_MIN_TASKS, LATE_AFTER_DAYS, STALE_AFTER_DAYS } from "@/lib/schedule";
import { currentViewer } from "@/lib/auth/session";
import { peopleOn, shortNames } from "@/lib/names";
import { HEALTH_LABEL, STATUS_LABEL } from "@/lib/domain";
import { EmptyState, HealthLabel, PageHeader, ProgressBar, SectionHeading, TeamDot } from "@/components/ui";
import { TaskRow } from "@/components/TaskRow";
import { needsUpdateLabel } from "@/components/schedule-words";

export const dynamic = "force-dynamic";

/** Rows of a list to show before folding the rest away. */
const ROWS_SHOWN = 8;

/**
 * The detail behind the overview: per-team numbers, and the lists that
 * need acting on. Kept off the front page so that page stays scannable.
 */
export default async function TeamsPage() {
  const [project, viewer] = await Promise.all([loadProjectView(), currentViewer()]);
  const viewerId = viewer.member?.id;
  const shortNameById = shortNames(project.members);
  const teamById = new Map(project.teams.map((t) => [t.id, t]));
  const memberById = new Map(project.members.map((m) => [m.id, m]));
  const healthByTeam = new Map(project.health.map((h) => [h.teamId, h]));

  const openTasks = project.tasks.filter((t) => t.status !== "DONE");
  const undated = openTasks.filter((t) => !t.plannedEnd);

  // Flagged work is raised by hand, so show it whatever its status: a task
  // someone flagged after finishing it still needs looking at.
  // Blocked work is always flagged too, so the two are one list, blocked first.
  const stuck = project.tasks
    .filter((t) => t.flagged || t.status === "BLOCKED")
    .sort((a, b) => Number(b.status === "BLOCKED") - Number(a.status === "BLOCKED"));
  const scheduled = (id: string) => project.schedule.tasks.get(id);
  const late = openTasks
    .map((task) => ({ task, days: scheduled(task.id)?.lateDays ?? 0 }))
    .filter((row) => row.days > 0)
    .sort((a, b) => b.days - a.days)
    .map(({ task, days }) => row(task, <span className="font-medium text-danger">{days} days late</span>));
  const stale = openTasks
    .flatMap((task) => {
      const update = scheduled(task.id)?.needsUpdate;
      return update ? [{ task, update }] : [];
    })
    .sort((a, b) => b.update.days - a.update.days)
    .map(({ task, update }) => row(task, <span className="text-ink-2">{needsUpdateLabel(update)}</span>));

  function row(task: (typeof openTasks)[number], value: React.ReactNode) {
    return (
      <TaskRow
        key={task.id}
        href={`/board?task=${task.id}`}
        colour={teamById.get(task.teamId)!.colour}
        title={task.title}
        detail={`${teamById.get(task.teamId)!.name}, ${STATUS_LABEL[task.status].toLowerCase()}`}
        people={peopleOn(task.assigneeIds, memberById, shortNameById, viewerId)}
        value={value}
      />
    );
  }

  return (
    <div className="selectable mx-auto max-w-[78rem] px-4 pt-8 pb-16 sm:px-6 sm:pt-12">
      <PageHeader title="Sub-teams">
        <p className="text-base text-ink-2 text-pretty">
          {undated.length === 0
            ? `All ${openTasks.length} open tasks have an end date.`
            : `${openTasks.length - undated.length} of ${openTasks.length} open tasks have an end date. The rest never count as late.`}
        </p>
      </PageHeader>

      <section className="mt-8">
        <div data-tour="table" className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-[15px]">
            <caption className="sr-only">
              Progress, open work and schedule position for each sub-team
            </caption>
            <thead>
              <tr className="border-b border-line-strong text-left text-sm text-ink-2">
                <th scope="col" className="py-2.5 pr-4 font-medium">Sub-team</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Progress</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Open</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Late</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Blocked</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Need an update</th>
                <th scope="col" className="py-2.5 pl-4 text-right font-medium" title="When the team's last open task is expected to finish">Expected finish</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {project.teams.map((team) => {
                const health = healthByTeam.get(team.id);
                if (!health) return null;
                return (
                  <tr key={team.id} id={team.key.toLowerCase()} className="scroll-mt-20 target:bg-accent-tint">
                    <th scope="row" className="py-3 pr-4 text-left font-semibold">
                      <span className="flex items-center gap-3">
                        <TeamDot colour={team.colour} />
                        <span className="truncate">{team.name}</span>
                      </span>
                    </th>
                    <td className="px-4 py-3">
                      {health.total === 0 ? (
                        <span className="text-ink-3">No tasks yet</span>
                      ) : (
                        <HealthLabel level={health.health} label={HEALTH_LABEL[health.health]} className="text-[15px]" />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {health.total === 0 ? (
                        <span className="text-ink-3">&ndash;</span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <ProgressBar
                            value={health.completionPct}
                            colour={team.colour}
                            className="h-2 w-24 shrink-0"
                          />
                          <span className="w-9 text-right tabular-nums text-ink-2">
                            {health.completionPct}%
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {health.total - health.done}
                    </td>
                    <Count value={health.lateTasks} tone="text-danger" />
                    <Count value={health.blocked} tone="text-danger" />
                    <Count value={health.staleTasks} tone="text-warning" />
                    <td className="py-3 pl-4 text-right tabular-nums">
                      {health.forecastFinish
                        ? formatDay(health.forecastFinish, "d MMM")
                        : "–"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* The whole of the rule, in the order you need it: see the top of
            lib/schedule.ts. */}
        <div className="mt-8 grid rounded-lg border border-line bg-panel sm:grid-cols-2 sm:divide-x sm:divide-line max-sm:divide-y max-sm:divide-line">
          <Meanings title="What a task can be">
            <Meaning term="Late" tone="text-danger">
              Started, and more than {LATE_AFTER_DAYS} days past its end date. With no end date, it is never late.
            </Meaning>
            <Meaning term="Needs an update" tone="text-warning">
              Still in To do or Backlog more than {STALE_AFTER_DAYS} days after its start date, or in review that long past its end date.
            </Meaning>
          </Meanings>
          <Meanings title="What a sub-team can be">
            <Meaning term="On track" tone="text-success">Nothing is late or blocked.</Meaning>
            <Meaning term="At risk" tone="text-warning">Something is late or blocked, but not enough to be behind.</Meaning>
            <Meaning term="Behind schedule" tone="text-danger">
              {BEHIND_MIN_TASKS} or more late tasks, making up at least a quarter of its open work.
            </Meaning>
          </Meanings>
        </div>
      </section>

      {/* min-w-0 on each child: a grid item defaults to min-width:auto, so a
          long unbreakable string inside one pushes the item past its track
          and scrolls the whole page sideways on a phone. */}
      <div data-tour="lists" className="mt-14 grid items-start gap-x-16 gap-y-12 lg:grid-cols-2">
        <section className="min-w-0">
          <SectionHeading count={stuck.length}>Blocked or flagged</SectionHeading>
          {stuck.length === 0 ? (
            <EmptyState title="Nothing is blocked or flagged." />
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {stuck.map((task) => {
                const team = teamById.get(task.teamId)!;
                return (
                  <TaskRow
                    key={task.id}
                    href={`/board?task=${task.id}`}
                    colour={team.colour}
                    title={task.title}
                    detail={
                      <>
                        {team.name}
                        {unfinished(task.blockedBy).length > 0 ? `, waiting on ${unfinished(task.blockedBy).map((b) => b.key).join(" and ")}` : ""}
                      </>
                    }
                    // The reason is the point of the flag, and this page is
                    // where leads read them.
                    note={task.flagReason}
                    people={peopleOn(task.assigneeIds, memberById, shortNameById, viewerId)}
                    value={
                      <span className="font-medium text-danger">{task.status === "BLOCKED" ? "Blocked" : "Flagged"}</span>
                    }
                  />
                );
              })}
            </ul>
          )}
        </section>

        <section className="min-w-0">
          <SectionHeading count={late.length}>Late</SectionHeading>
          {late.length === 0 ? (
            <EmptyState title={`Nothing under way is more than ${LATE_AFTER_DAYS} days past its end date.`} />
          ) : (
            <Rows rows={late} />
          )}
        </section>

        {stale.length > 0 ? (
          <section id="update" className="min-w-0 scroll-mt-20 lg:col-span-2">
            <SectionHeading count={stale.length}>Need an update</SectionHeading>
            <p className="mt-1 text-sm text-ink-2 text-pretty">
              Nobody has moved these in a while.
              {viewer.guest ? "" : " Open each one and move it to where it really is, or give it new dates."}
            </p>
            <Rows rows={stale} columns />
          </section>
        ) : null}
      </div>

      {undated.length > 0 ? (
        <section id="undated" data-tour="undated" className="mt-14 scroll-mt-20">
          <SectionHeading count={undated.length}>No end date</SectionHeading>
          <p className="mt-1 text-sm text-ink-2">
            {viewer.guest ? "These are left out of the forecast until they have one." : "Open one and set its planned end to bring it into the forecast."}
          </p>
          <ul className="mt-3 gap-x-10 sm:columns-2 lg:columns-3">
            {undated.map((task) => {
              const team = teamById.get(task.teamId)!;
              const mine = viewerId ? task.assigneeIds.includes(viewerId) : false;
              return (
                <li key={task.id} className="break-inside-avoid">
                  <Link
                    href={`/board?task=${task.id}`}
                    className={clsx(
                      "-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      mine && "my-1.5 bg-panel shadow-[var(--glow-mine)]",
                    )}
                  >
                    <TeamDot colour={team.colour} />
                    <span className="min-w-0 truncate">{task.title}</span>
                    {mine ? <span className="sr-only">(assigned to you)</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Count({ value, tone }: { value: number; tone: string }) {
  return (
    <td className={clsx("px-4 py-3 text-right tabular-nums", value > 0 ? `font-medium ${tone}` : "text-ink-3")}>{value}</td>
  );
}

function Meanings({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-5 py-4">
      <h2 className="text-[15px] font-bold">{title}</h2>
      <dl className="mt-3 space-y-3 text-sm">{children}</dl>
    </div>
  );
}

/** A word from the table, in the colour it has there, and what it means. */
function Meaning({ term, tone, children }: { term: string; tone: string; children: React.ReactNode }) {
  return (
    <div className="gap-4 md:flex">
      <dt className={clsx("shrink-0 font-semibold md:w-32", tone)}>{term}</dt>
      <dd className="text-ink-2 text-pretty">{children}</dd>
    </div>
  );
}

/** A list of tasks, the first few shown and the rest folded away. */
function Rows({ rows, columns = false }: { rows: React.ReactNode[]; columns?: boolean }) {
  const list = clsx("divide-y divide-line", columns && "lg:grid lg:grid-cols-2 lg:gap-x-16");
  return (
    <>
      <ul className={clsx("mt-2", list)}>{rows.slice(0, ROWS_SHOWN)}</ul>
      {rows.length > ROWS_SHOWN ? (
        <details className="group border-t border-line">
          <summary className="mt-3 inline-block cursor-pointer list-none rounded text-sm font-medium text-accent underline-offset-2 group-open:hidden hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            Show {rows.length - ROWS_SHOWN} more
          </summary>
          <ul className={list}>{rows.slice(ROWS_SHOWN)}</ul>
        </details>
      ) : null}
    </>
  );
}
