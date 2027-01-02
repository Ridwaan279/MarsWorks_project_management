import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BUTTON_OUTLINE, BUTTON_PRIMARY } from "@/components/ui";
import { appAt } from "@/lib/ai/apps";
import { readRequest, REQUEST_COOKIE, requestSeal } from "@/lib/ai/request";
import { authSetup } from "@/lib/auth/config";
import { currentViewer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Connect an AI app | MarsWorks Mission Control" };
export const dynamic = "force-dynamic";

const PROBLEMS: Record<string, string> = {
  setup: "Sign-in isn't fully set up on this site yet. Ask a project lead.",
  client: "The app that sent you here couldn't be identified. Remove MarsWorks from the app, add it again, and retry.",
  address: "This site connects to Claude, ChatGPT and Gemini. The request came from somewhere else, so it was stopped.",
  expired: "This took too long or was already answered. Start again from the app.",
};

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md space-y-6 px-5 py-12 sm:py-20">
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-balance">{title}</h1>
      {children}
    </div>
  );
}

/** Asks whether to connect the app that /connect/authorize has checked. */
export default async function AllowPage({ searchParams }: { searchParams: Promise<{ problem?: string | string[] }> }) {
  const [{ problem }, viewer, store] = await Promise.all([searchParams, currentViewer(), cookies()]);
  const setup = authSetup();
  const cookie = store.get(REQUEST_COOKIE)?.value;
  const asked = setup.mode === "on" && cookie ? await readRequest(cookie, setup.secret) : null;
  const app = asked ? appAt(asked.redirect) : null;

  const stopped = setup.mode !== "on" ? "setup" : problem ? String(problem) : asked && app ? null : "expired";
  if (stopped || setup.mode !== "on" || !cookie || !asked || !app) {
    return (
      <Frame title="Couldn't connect">
        <p className="text-base text-ink-2 text-pretty">{stopped && Object.hasOwn(PROBLEMS, stopped) ? PROBLEMS[stopped] : PROBLEMS.expired}</p>
        <Link href="/connect" className={BUTTON_OUTLINE}>
          How to connect
        </Link>
      </Frame>
    );
  }

  const { member } = viewer;
  if (!member && !viewer.guest && !viewer.stale) redirect("/login?next=/connect/allow");
  const name = app.local ? asked.claims : app.name;
  if (!member?.email) {
    return (
      <Frame title={`Sign in to connect ${name}`}>
        <p className="text-base text-ink-2 text-pretty">
          {viewer.offTeam
            ? "Your account isn't on the MarsWorks team list, so it can't connect an app. If you're on the team, ask a project lead to add your email."
            : "Connecting an app needs an account on the MarsWorks team list."}
        </p>
        <a href="/login?next=/connect/allow" className={BUTTON_PRIMARY}>
          Sign in
        </a>
      </Frame>
    );
  }

  const host = new URL(asked.redirect).hostname;
  const seal = await requestSeal(cookie, setup.secret);
  return (
    <Frame title={`Connect ${name} to MarsWorks?`}>
      <p className="text-base text-ink-2">
        As <span className="font-medium text-ink">{member.name}</span>, it will be able to:
      </p>
      <ul className="list-disc space-y-1.5 pl-5 text-base text-ink marker:text-ink-3">
        <li>see every task, date and team member&apos;s name</li>
        <li>add tasks to the board, and correct ones already there</li>
      </ul>
      <p className="text-base text-ink-2 text-pretty">
        It can&apos;t delete, block or move tasks. What it reads goes to the company that runs it.
      </p>
      {app.local ? (
        <p className="rounded-md bg-warning/12 px-3 py-2.5 text-sm text-ink text-pretty">
          This app says it is {asked.claims} and runs on your computer ({host}), which this site can&apos;t check. Only allow it if
          you started this yourself.
        </p>
      ) : (
        <p className="text-sm text-ink-2 text-pretty">
          You&apos;ll go back to <span className="font-medium break-all text-ink">{host}</span>. Only allow this if you just started
          it in {name} yourself, not from a link someone sent you.
        </p>
      )}
      <form action="/api/connect/decide" method="post" className="flex gap-2">
        <input type="hidden" name="request" value={seal} />
        <button type="submit" name="decision" value="allow" className={BUTTON_PRIMARY}>
          Allow
        </button>
        <button type="submit" name="decision" value="deny" className={BUTTON_OUTLINE}>
          Cancel
        </button>
      </form>
    </Frame>
  );
}
