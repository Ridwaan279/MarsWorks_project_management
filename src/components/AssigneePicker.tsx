"use client";

import clsx from "clsx";
import type { MemberView, TeamView } from "@/lib/project";
import { MemberOptions } from "./MemberOptions";
import { FIELD, LABEL } from "./ui";

/**
 * Pick any number of people to assign.
 *
 * The task's own sub-team is laid out as buttons to tick, since that is who
 * almost every task goes to and it is six or seven names. Anyone from another
 * sub-team is a deliberate step, through the list underneath, and shows up
 * among the picked with a way to take them off again.
 */
export function AssigneePicker({
  id,
  members,
  teams,
  teamId,
  value,
  onChange,
  readOnly = false,
}: {
  id: string;
  members: MemberView[];
  teams: TeamView[];
  /** The task's sub-team, whose people are offered first. */
  teamId: string;
  value: string[];
  onChange: (ids: string[]) => void;
  /** Shows who is assigned, without the list for adding someone. */
  readOnly?: boolean;
}) {
  const chosen = new Set(value);
  // Someone only looking wants to know who is on it, not who could be.
  const own = members.filter((m) => m.teamId === teamId && (!readOnly || chosen.has(m.id)));
  const others = members.filter((m) => m.teamId !== teamId);
  const chosenElsewhere = others.filter((m) => chosen.has(m.id));
  const teamName = teams.find((t) => t.id === teamId)?.name ?? "This sub-team";

  const toggle = (memberId: string) =>
    onChange(chosen.has(memberId) ? value.filter((v) => v !== memberId) : [...value, memberId]);

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span id={`${id}-label`} className={LABEL}>
          Assignees
        </span>
        <span className="text-sm text-ink-2 tabular-nums">
          {value.length === 0 ? readOnly ? "Nobody" : "Nobody yet" : readOnly ? null : `${value.length} chosen`}
        </span>
      </div>

      {own.length === 0 && !readOnly ? <p className="text-sm text-ink-2">{teamName} has nobody listed yet.</p> : null}
      {own.length + chosenElsewhere.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-2">
          {own.map((member) => (
            <PersonOption
              key={member.id}
              name={member.name}
              on={chosen.has(member.id)}
              onClick={() => toggle(member.id)}
            />
          ))}
          {chosenElsewhere.map((member) => (
            <PersonOption
              key={member.id}
              name={member.name}
              team={teams.find((t) => t.id === member.teamId)?.name}
              on
              onClick={() => toggle(member.id)}
            />
          ))}
        </div>
      ) : null}

      {others.length > 0 && !readOnly ? (
        <select
          id={id}
          value=""
          onChange={(e) => {
            if (e.target.value && !chosen.has(e.target.value)) onChange([...value, e.target.value]);
          }}
          aria-label="Add someone from another sub-team"
          className={`${FIELD} text-ink-2`}
        >
          <option value="">Add someone from another sub-team…</option>
          <MemberOptions members={others.filter((m) => !chosen.has(m.id))} teams={teams} />
        </select>
      ) : null}
    </div>
  );
}

/** One person, ticked or not. A row with a square tick box: the same thing it
 *  is on paper, and quicker to run an eye down than a cloud of labels. */
function PersonOption({
  name,
  team,
  on,
  onClick,
}: {
  name: string;
  team?: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={on ? `Unassign ${name}` : `Assign ${name}`}
      className={clsx(
        "-mx-1.5 flex min-h-9 items-center gap-2.5 rounded-md px-1.5 py-1 text-left text-sm transition-colors enabled:hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        on ? "font-semibold text-ink" : "text-ink-2 enabled:hover:text-ink",
      )}
    >
      <span
        aria-hidden
        className={clsx(
          "grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[4px]",
          on ? "bg-accent text-on-accent" : "ring-1 ring-line-strong ring-inset",
        )}
      >
        {on ? (
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m2.5 6.5 2.25 2.25L9.5 3.75" />
          </svg>
        ) : null}
      </span>
      <span className="min-w-0 leading-tight">
        {name}
        {team ? <span className="block text-xs font-normal text-ink-2">{team}</span> : null}
      </span>
    </button>
  );
}
