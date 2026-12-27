import clsx from "clsx";
import Link from "next/link";
import type { NamedPerson } from "@/lib/names";
import { Names, TeamDot } from "./ui";

/**
 * One task as a line in a list: whose it is, what it is, who is on it, and
 * the one figure that put it on the list. Shared by the overview, the
 * sub-teams page and the impact page so a task reads the same in each.
 */
export function TaskRow({
  href,
  colour,
  title,
  detail,
  note,
  people = [],
  value,
}: {
  href: string;
  colour: string;
  title: string;
  detail: React.ReactNode;
  /** Why it is here, in someone's own words. Never cut short. */
  note?: string | null;
  people?: NamedPerson[];
  value?: React.ReactNode;
}) {
  const mine = people.some((p) => p.you);
  return (
    <li>
      <Link
        href={href}
        data-mine={mine || undefined}
        className={clsx(
          "-mx-3 flex items-start gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          mine && "my-2 bg-panel shadow-[var(--glow-mine)]",
        )}
      >
        <TeamDot colour={colour} className="mt-1" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug font-medium text-pretty">{title}</span>
          <span className="mt-0.5 block text-sm text-ink-2">
            {detail}
            {people.length > 0 ? (
              <>
                {", "}
                <Names people={people} className="font-semibold" />
              </>
            ) : null}
          </span>
          {note ? <span className="mt-1 block text-sm text-ink text-pretty">{note}</span> : null}
        </span>
        {value ? <span className="shrink-0 text-right text-sm leading-snug tabular-nums">{value}</span> : null}
      </Link>
    </li>
  );
}
