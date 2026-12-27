import clsx from "clsx";
import type { HealthLevel, TaskPriority, TaskStatus } from "@/lib/domain";
import type { NamedPerson } from "@/lib/names";

/*
 * The site's form and button styles, once. Four buttons: the one thing a
 * screen is for (orange), a destructive or blocking act (red), an ordinary
 * act (outlined), and a way out (plain).
 */
const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BUTTON = `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-sm whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`;
export const BUTTON_PRIMARY = `${BUTTON} h-9 bg-accent px-3.5 font-semibold text-on-accent hover:bg-accent-hover`;
export const BUTTON_DANGER = `${BUTTON} h-9 bg-danger px-3.5 font-semibold text-canvas hover:brightness-110`;
export const BUTTON_OUTLINE = `${BUTTON} h-9 border border-line-strong px-3 font-medium text-ink hover:bg-elevated`;
export const BUTTON_PLAIN = `${BUTTON} h-9 px-3 font-medium text-ink-2 hover:bg-elevated hover:text-ink`;
export const BUTTON_ICON = `grid h-9 w-9 shrink-0 place-items-center rounded-md text-ink-2 transition-colors hover:bg-elevated hover:text-ink ${FOCUS}`;
/** A control in a page's toolbar: the same height as the buttons beside it. */
export const TOOLBAR_CONTROL = `h-9 rounded-md border border-line bg-panel px-3 text-sm text-ink transition-colors hover:border-line-strong ${FOCUS}`;
export const FIELD = `w-full min-w-0 rounded-md border border-line-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-3 transition-colors hover:border-ink-3 focus:border-accent focus:ring-1 focus:ring-accent focus:outline-none disabled:border-line disabled:text-ink-2 disabled:hover:border-line`;
/** Sits in a dialog: its heading, and the task it is about underneath. */
export const DIALOG_TITLE = "text-xl leading-tight font-bold tracking-tight text-ink";
export const DIALOG_PANEL = "relative w-full rounded-xl border border-line-strong bg-canvas shadow-2xl shadow-black/40";
/** Two or three choices side by side, one of them picked. */
export const SEGMENTS = "flex items-center rounded-md bg-panel p-[3px]";
export function segment(on: boolean): string {
  return clsx("h-full rounded px-3 text-sm font-medium transition-colors", FOCUS, on ? "bg-line text-ink" : "text-ink-2 hover:text-ink");
}
export const LABEL = "block text-sm font-medium text-ink";

/**
 * A sub-team's colour as text. The colours were picked for bars and blocks;
 * as letters the paler ones (The Big 3's yellow) vanish on white, so each is
 * mixed with the text colour, more so in the light theme.
 */
export function teamInk(colour: string): string {
  return `color-mix(in oklab, ${colour} var(--team-ink), var(--color-text))`;
}

/** A sub-team's colour as a small swatch, where its name is written beside. */
export function TeamDot({ colour, className }: { colour: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx("inline-block h-3 w-3 shrink-0 rounded-[3px]", className)}
      style={{ backgroundColor: colour }}
    />
  );
}

const HEALTH_STYLES: Record<HealthLevel, string> = {
  ON_TRACK: "text-success",
  AT_RISK: "text-warning",
  BEHIND: "text-danger",
};

/** How something is going, in words and in its colour. */
export function HealthLabel({
  level,
  label,
  className,
}: {
  level: HealthLevel;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "text-sm font-medium whitespace-nowrap",
        HEALTH_STYLES[level],
        className,
      )}
    >
      {label}
    </span>
  );
}

/**
 * Priority as a colour, hotter as it gets more urgent: grey, blue, amber,
 * red. A blocker's colour on the board is its priority, so how urgently it
 * needs clearing shows at a glance. Each is a theme colour with a light-theme
 * variant that stays readable as text.
 */
export const PRIORITY_COLOUR: Record<TaskPriority, string> = {
  LOW: "var(--color-text-muted)",
  MEDIUM: "var(--color-information)",
  HIGH: "var(--color-warning)",
  CRITICAL: "var(--color-danger)",
};

const PRIORITY_WORD: Record<TaskPriority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" };

/** A priority in its colour, e.g. on a blocker. */
export function PriorityText({ priority, prefix, className }: { priority: TaskPriority; prefix?: string; className?: string }) {
  return (
    <span
      className={clsx("text-sm font-semibold whitespace-nowrap", className)}
      style={{ color: PRIORITY_COLOUR[priority] }}
    >
      {prefix ? `${prefix}, ` : ""}
      {PRIORITY_WORD[priority]}
    </span>
  );
}

/** A small cross, for closing a panel or taking something off a list. */
export function CrossIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

/** A status as plain text; only the two that mean something is over or stuck
 *  are coloured. */
export function StatusText({ status, label, className }: { status: TaskStatus; label: string; className?: string }) {
  return (
    <span
      className={clsx(
        "text-sm whitespace-nowrap",
        status === "BLOCKED" ? "font-medium text-danger" : status === "DONE" ? "text-success" : "text-ink-2",
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Initials avatar. No photo hosting to manage, and it degrades gracefully. */
export function Avatar({
  name,
  size = "sm",
  className,
}: {
  name: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      title={name}
      className={clsx(
        "inline-grid shrink-0 place-items-center rounded-full bg-line font-semibold text-ink",
        size === "sm" ? "h-6 w-6 text-[11px]" : "h-8 w-8 text-xs",
        className,
      )}
    >
      {initials || "?"}
      <span className="sr-only">{name}</span>
    </span>
  );
}

/**
 * The people on a task by first name, readable at a glance where initials in
 * a circle were not. The viewer's own name is in orange. Past `max`, the rest
 * are counted: "+2", or with `countRest` off, only named in the tooltip.
 */
export function Names({
  people,
  max = 3,
  countRest = true,
  className,
}: {
  people: NamedPerson[];
  max?: number;
  countRest?: boolean;
  className?: string;
}) {
  if (people.length === 0) return null;
  const limit = countRest ? Math.max(1, max - 1) : max;
  const shown = people.length > max ? people.slice(0, limit) : people;
  const rest = people.slice(shown.length);
  return (
    <span title={people.map((p) => (p.you ? `${p.name} (you)` : p.name)).join(", ")} className={clsx("min-w-0 text-ink", className)}>
      {shown.map((person, i) => (
        <span key={`${person.name}-${i}`}>
          <span aria-hidden className={person.you ? "text-accent" : undefined}>
            {person.short}
          </span>
          <span className="sr-only">{person.you ? `${person.name} (you)` : person.name}</span>
          {i < shown.length - 1 ? ", " : null}
        </span>
      ))}
      {rest.length > 0 ? (
        <>
          {countRest ? <span aria-hidden className="text-ink-2"> +{rest.length}</span> : null}
          <span className="sr-only">, {rest.map((p) => p.name).join(", ")}</span>
        </>
      ) : null}
    </span>
  );
}

export function ProgressBar({
  value,
  colour,
  className,
}: {
  value: number;
  colour?: string;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      className={clsx("h-1.5 w-full overflow-hidden rounded-[2px] bg-ink/12", className)}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full transition-[width]"
        style={{ width: `${clamped}%`, backgroundColor: colour ?? "var(--color-accent)" }}
      />
    </div>
  );
}

/** Formats a slack or variance figure the way a team lead reads it. */
export function formatDays(days: number): string {
  if (days === 0) return "on time";
  const magnitude = Math.abs(days);
  const unit = magnitude === 1 ? "day" : "days";
  return days > 0 ? `${magnitude} ${unit} late` : `${magnitude} ${unit} spare`;
}

/** A list with nothing in it: said in a line, not in a box. */
export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <p className="py-3 text-sm text-ink-2 text-pretty">
      {title}
      {hint ? ` ${hint}` : null}
    </p>
  );
}

/** A page's title, the line under it, and anything to its right. */
export function PageHeader({
  title,
  aside,
  children,
}: {
  title: React.ReactNode;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
      <div className="max-w-3xl space-y-2">
        <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-balance sm:text-[2.25rem]">{title}</h1>
        {children}
      </div>
      {aside}
    </header>
  );
}

/** A section's heading, with a count when there is one worth giving. */
export function SectionHeading({ children, count, className }: { children: React.ReactNode; count?: number; className?: string }) {
  return (
    <h2 className={clsx("text-lg leading-snug font-bold tracking-tight", className)}>
      {children}
      {count !== undefined ? <span className="ml-2 font-medium tabular-nums text-ink-3">{count}</span> : null}
    </h2>
  );
}
