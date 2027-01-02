import Link from "next/link";
import { redirect } from "next/navigation";
import { ALLOWED_DOMAIN, authSetup, safeNext } from "@/lib/auth/config";
import { currentViewer } from "@/lib/auth/session";
import { BuiltBy } from "@/components/BuiltBy";
import { MARSWORKS_WEBSITE } from "@/components/WebsiteLink";
import { RoverStage } from "@/components/rover/RoverStage";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  domain: `That isn't a University of Sheffield account. Sign in with your @${ALLOWED_DOMAIN} address.`,
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in took too long or was already used. Please try again.",
  failed: "Google couldn't sign you in just now. Please try again.",
  setup: "Sign-in isn't fully set up on this site yet. Ask a project lead.",
};

export default async function LoginPage({
  searchParams,
}: {
  // A repeated one arrives as a list.
  searchParams: Promise<Record<"error" | "next" | "signedOut", string | string[] | undefined>>;
}) {
  const [params, viewer] = await Promise.all([searchParams, currentViewer()]);
  const next = safeNext(params.next);
  if (viewer.member || viewer.mode === "off") redirect(next);

  const setup = authSetup();
  const message = params.error ? (Object.hasOwn(MESSAGES, String(params.error)) ? MESSAGES[String(params.error)] : MESSAGES.failed) : null;

  return (
    <div className="grid min-h-[calc(100dvh-3.5rem)] overflow-hidden md:grid-cols-[1.15fr_1fr]">
      <RoverStage className="h-[21rem] md:h-auto" />

      <div className="flex flex-col justify-between gap-12 px-6 py-10 sm:px-12 md:py-14 lg:pl-20">
        <div className="my-auto w-full max-w-sm">
          <h1 className="text-[2.25rem] leading-[1.08] font-bold tracking-tight text-balance">MarsWorks Mission Control</h1>

          {message ? (
            <p role="alert" className="mt-6 rounded-md bg-danger/12 px-3 py-2.5 text-sm text-danger">
              {message}
            </p>
          ) : params.signedOut ? (
            <p role="status" className="mt-6 rounded-md bg-panel px-3 py-2.5 text-sm text-ink-2">
              You&apos;ve signed out.
            </p>
          ) : null}

          {setup.mode === "on" ? (
            <>
              <a
                href={`/api/auth/login?next=${encodeURIComponent(next)}`}
                className="mt-8 flex h-12 w-full items-center justify-center gap-3 rounded-md bg-ink px-4 text-base font-semibold text-canvas transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              >
                <svg viewBox="0 0 48 48" aria-hidden className="h-5 w-5">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5Z" />
              <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44Z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5Z" />
            </svg>
                Sign in with Google
              </a>
              <p className="mt-3 text-sm text-ink-2">Use your @{ALLOWED_DOMAIN} account.</p>

              <form action={`/api/auth/guest?next=${encodeURIComponent(next)}`} method="post" className="mt-8 border-t border-line pt-5">
                <p className="text-sm text-ink-2">
                  Not on the team?{" "}
                  <button
                    type="submit"
                    className="rounded font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {viewer.guest ? "Continue as guest" : "View as guest"}
                  </button>{" "}
                  to look around without editing.
                </p>
              </form>
            </>
          ) : null}
          <a
            href={MARSWORKS_WEBSITE}
            target="_blank"
            rel="noopener noreferrer"
            className="meet-team group mt-6 flex items-stretch rounded-md bg-accent/14 text-[15px] leading-snug font-semibold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            <span className="flex-1 px-4 py-3.5 text-balance">
              Check out the team building this insane rover
              <span className="sr-only"> (opens in a new tab)</span>
            </span>
            <span className="grid w-14 shrink-0 place-items-center rounded-r-md bg-accent text-on-accent transition-colors group-hover:bg-accent-hover">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transform-none"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M7 17 17 7M8 7h9v9" />
              </svg>
            </span>
          </a>
        </div>

        <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-2">
          <BuiltBy />
          <Link href="/privacy" className="rounded underline-offset-4 hover:text-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Privacy policy
          </Link>
        </footer>
      </div>
    </div>
  );
}
