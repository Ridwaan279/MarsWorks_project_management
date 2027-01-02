"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDay } from "@/lib/dates";
import type { MilestoneView, TaskView, TeamView } from "@/lib/project";
import { FIELD, HealthLabel, LABEL, PageHeader, SectionHeading, TeamDot, formatDays } from "./ui";
import { TaskRow } from "./TaskRow";

interface ImpactResponse {
  projectShiftDays: number;
  affectedTasks: {
    id: string;
    key: string;
    title: string;
    teamId: string;
    teamName: string;
    colour: string;
    shiftDays: number;
  }[];
  affectedTeams: {
    teamId: string;
    name: string;
    colour: string;
    shiftDays: number;
    taskCount: number;
  }[];
  affectedMilestones: {
    id: string;
    name: string;
    shiftDays: number;
    varianceBefore: number;
    varianceAfter: number;
  }[];
}

interface Props {
  tasks: TaskView[];
  teams: TeamView[];
  milestones: MilestoneView[];
  initialTaskId?: string;
}

export function ImpactSimulator({ tasks, teams, milestones, initialTaskId }: Props) {
  const open = useMemo(() => tasks.filter((t) => t.status !== "DONE"), [tasks]);
  const [taskId, setTaskId] = useState((open.find((t) => t.id === initialTaskId) ?? open[0])?.id ?? "");
  const [days, setDays] = useState(7);
  const [result, setResult] = useState<ImpactResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = tasks.find((t) => t.id === taskId);

  useEffect(() => {
    if (!taskId) return;
    const controller = new AbortController();
    // Debounced so dragging the slider does not fire a request per pixel.
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `/api/simulate?taskId=${encodeURIComponent(taskId)}&days=${days}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error(`Server returned ${response.status}`);
        setResult(await response.json());
      } catch (cause) {
        if (controller.signal.aborted) return;
        console.error("Simulation failed", cause);
        setError("Could not run the simulation.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [taskId, days]);

  // Everything that moves besides the task being delayed.
  const otherTasks = result?.affectedTasks.filter((t) => t.id !== taskId) ?? [];
  const otherTeams = result?.affectedTeams.filter((t) => t.teamId !== selected?.teamId) ?? [];

  // The whole result, said once.
  const moved = result
    ? [
        otherTasks.length > 0 ? `${otherTasks.length} other ${otherTasks.length === 1 ? "task" : "tasks"}` : null,
        otherTeams.length > 0 ? `${otherTeams.length} other ${otherTeams.length === 1 ? "sub-team" : "sub-teams"}` : null,
        result.affectedMilestones.length > 0
          ? `${result.affectedMilestones.length} ${result.affectedMilestones.length === 1 ? "milestone" : "milestones"}`
          : null,
      ].filter((part): part is string => part !== null)
    : [];
  const shift = result?.projectShiftDays ?? 0;

  return (
    <div className="mx-auto max-w-[78rem] px-4 pt-8 pb-16 sm:px-6 sm:pt-12">
      <PageHeader title="What if a task runs late?">
        <p className="text-base text-ink-2 text-pretty">
          Pick a task and a delay to see what else moves. Nothing here is saved.
        </p>
      </PageHeader>

      <div data-tour="controls" className="mt-8 grid gap-x-8 gap-y-5 rounded-xl bg-panel p-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-2">
          <label className={LABEL} htmlFor="impact-task">
            Task
          </label>
          <select id="impact-task" value={taskId} onChange={(e) => setTaskId(e.target.value)} className={FIELD}>
            {teams.map((team) => {
              const teamTasks = open.filter((t) => t.teamId === team.id);
              if (teamTasks.length === 0) return null;
              return (
                <optgroup key={team.id} label={team.name}>
                  {teamTasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.key}: {task.title}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <label className={LABEL} htmlFor="impact-days">
              How late
            </label>
            <output htmlFor="impact-days" className="text-sm font-semibold tabular-nums">
              {days} {days === 1 ? "day" : "days"}
            </output>
          </div>
          <input
            id="impact-days"
            type="range"
            min={1}
            max={60}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="h-9 w-full cursor-pointer rounded accent-[var(--color-accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-6 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className={loading ? "opacity-60" : undefined}>
          <div data-tour="result" aria-live="polite" className="mt-10 max-w-3xl space-y-2">
            <h2 className="text-2xl leading-snug font-bold tracking-tight text-balance">
              {moved.length === 0
                ? "Nothing else moves."
                : `${new Intl.ListFormat("en-GB").format(moved)} ${moved.length === 1 && moved[0].startsWith("1 ") ? "moves" : "move"}.`}
            </h2>
            <p className="text-base text-ink-2 text-pretty">
              {shift > 0 ? (
                <>
                  The project finishes{" "}
                  <span className="font-semibold text-danger">
                    {shift} {shift === 1 ? "day" : "days"} later
                  </span>{" "}
                  than today&apos;s forecast.
                </>
              ) : (
                "The project still finishes when it was going to."
              )}
            </p>
          </div>

          <div className="mt-10 grid items-start gap-x-16 gap-y-12 lg:grid-cols-2">
            {otherTasks.length > 0 ? (
              <section className="min-w-0">
                <SectionHeading count={otherTasks.length}>Tasks pushed back</SectionHeading>
                <ul className="mt-2 divide-y divide-line">
                  {otherTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      href={`/board?task=${task.id}`}
                      colour={task.colour}
                      title={task.title}
                      detail={`${task.teamName}, ${task.key}`}
                      value={<Later days={task.shiftDays} />}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {otherTeams.length > 0 || result.affectedMilestones.length > 0 ? (
              <div className="min-w-0 space-y-12">
                {result.affectedMilestones.length > 0 ? (
                  <section>
                    <SectionHeading>Milestones</SectionHeading>
                    <ul className="mt-2 divide-y divide-line">
                      {result.affectedMilestones.map((milestone) => {
                        const target = milestones.find((m) => m.id === milestone.id);
                        return (
                          <li key={milestone.id} className="flex items-start gap-4 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="text-[15px] leading-snug font-medium">{milestone.name}</p>
                              <p className="mt-0.5 text-sm text-ink-2">
                                {target ? `Due ${formatDay(target.targetDate, "d MMM")}. ` : null}
                                Was {formatDays(milestone.varianceBefore)}, now{" "}
                                <HealthLabel
                                  level={
                                    milestone.varianceAfter > 2 ? "BEHIND" : milestone.varianceAfter > 0 ? "AT_RISK" : "ON_TRACK"
                                  }
                                  label={formatDays(milestone.varianceAfter)}
                                />
                              </p>
                            </div>
                            <Later days={milestone.shiftDays} />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ) : null}

                {otherTeams.length > 0 ? (
                  <section>
                    <SectionHeading>Other sub-teams</SectionHeading>
                    <ul className="mt-2 divide-y divide-line">
                      {otherTeams.map((team) => (
                        <li key={team.teamId} className="flex items-center gap-3 py-2.5">
                          <TeamDot colour={team.colour} />
                          <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{team.name}</span>
                          <span className="text-sm text-ink-2 tabular-nums">
                            {team.taskCount} {team.taskCount === 1 ? "task" : "tasks"}, up to
                          </span>
                          <Later days={team.shiftDays} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : loading ? (
        <p className="mt-10 text-sm text-ink-2">Working it out…</p>
      ) : null}
    </div>
  );
}

function Later({ days }: { days: number }) {
  return (
    <span className="shrink-0 text-sm font-medium text-danger tabular-nums">
      {days} {days === 1 ? "day" : "days"} later
    </span>
  );
}
