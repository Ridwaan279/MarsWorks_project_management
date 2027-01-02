import Link from "next/link";
import { Avatar } from "./ui";
import { BuiltBy } from "./BuiltBy";
import { ClosingDetails } from "./ClosingDetails";
import { WebsiteLink } from "./WebsiteLink";

/**
 * Who is signed in, and the way out. A native <details> so it opens without
 * JavaScript; signing out is a form POST, which a link from another site
 * cannot trigger.
 */
export function UserMenu({ name, role, email, guest = false }: { name: string; role: string; email: string | null; guest?: boolean }) {
  return (
    <ClosingDetails className="group relative">
      <summary
        aria-label={`Signed in as ${name}`}
        title={`Signed in as ${name}`}
        className="ml-1 grid h-8 w-8 cursor-pointer list-none place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
      >
        <Avatar name={name} size="md" />
      </summary>
      <div className="absolute top-full right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-line-strong bg-panel shadow-xl shadow-black/30">
        <div className="space-y-0.5 border-b border-line px-4 py-3">
          <p className="truncate text-sm font-medium text-ink">{name}</p>
          <p className="text-sm text-ink-2">{role}</p>
          {email ? <p className="truncate text-sm text-ink-3">{email}</p> : null}
        </div>
        {/* Guests can't add tasks, so they aren't offered it. */}
        {guest ? null : (
          <Link
            href="/connect"
            className="block border-b border-line px-4 py-2.5 text-sm text-ink-2 transition-colors hover:bg-elevated hover:text-ink focus:outline-none focus-visible:bg-elevated"
          >
            Add tasks with AI
          </Link>
        )}
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            className="w-full px-4 py-2.5 text-left text-sm text-ink-2 transition-colors hover:bg-elevated hover:text-ink focus:outline-none focus-visible:bg-elevated"
          >
            Sign out
          </button>
        </form>
        <div className="flex flex-col items-start gap-3 border-t border-line px-4 py-3">
          <WebsiteLink />
          <BuiltBy />
        </div>
      </div>
    </ClosingDetails>
  );
}
