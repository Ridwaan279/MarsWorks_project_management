import clsx from "clsx";

export const MARSWORKS_WEBSITE = "https://marsworks.sites.sheffield.ac.uk/";

/**
 * The team's public website: in the top bar and the account menu. The sign-in
 * page links to it in a sentence of its own. `compact` is the top bar's: just the globe where the bar is
 * short of room.
 */
export function WebsiteLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <a
      href={MARSWORKS_WEBSITE}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="MarsWorks website. Opens in a new tab"
      title={compact ? "MarsWorks website" : undefined}
      className={clsx(
        "inline-flex items-center gap-2 rounded text-sm text-ink-2 transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2c2.7 2.8 4 6.2 4 10s-1.3 7.2-4 10c-2.7-2.8-4-6.2-4-10s1.3-7.2 4-10Z" />
      </svg>
      <span className={compact ? "hidden whitespace-nowrap xl:inline" : undefined}>MarsWorks website</span>
    </a>
  );
}
