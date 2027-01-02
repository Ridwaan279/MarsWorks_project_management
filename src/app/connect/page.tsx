import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { ConnectGuide } from "@/components/ConnectGuide";
import { BUTTON_OUTLINE, BUTTON_PRIMARY, teamInk } from "@/components/ui";
import { connectionsOf, IDLE_DAYS } from "@/lib/ai/connection";
import { resourceAt } from "@/lib/ai/request";
import { publicOrigin } from "@/lib/auth/config";
import { currentViewer } from "@/lib/auth/session";
import { PROJECT_TIME_ZONE, projectDateString } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { linkInstructions } from "@/lib/tasks/prefill";

export const metadata: Metadata = { title: "Add tasks with AI | MarsWorks Mission Control" };
export const dynamic = "force-dynamic";

const day = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: PROJECT_TIME_ZONE }).format(date);

const H1 = "type-wide text-[2rem] leading-[1.08] font-bold tracking-tight text-balance sm:text-[2.75rem]";
const H2 = "type-wide text-xl font-bold tracking-tight";

/** Friday of next week, for the example. */
function exampleDue(): string {
  const date = new Date(`${projectDateString()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + ((5 - date.getUTCDay() + 7) % 7) + 7);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(date).replace(",", "");
}

export default async function ConnectPage() {
  const viewer = await currentViewer();
  // Guests can't add tasks, so there is nothing here for them to set up.
  if (!viewer.member && viewer.mode !== "off") {
    return (
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-12 sm:px-6 sm:py-16">
        <h1 className={H1}>Add tasks with AI</h1>
        <p className="max-w-[46ch] text-lg leading-relaxed text-pretty text-ink-2">
          This is for MarsWorks team members. As a guest you can look at everything, but not add tasks.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/login?next=%2Fconnect" className={BUTTON_PRIMARY}>
            Sign in
          </Link>
          <Link href="/board" className={BUTTON_OUTLINE}>
            See the board
          </Link>
        </div>
      </div>
    );
  }

  const member = viewer.member?.email ? viewer.member : null;
  const [list, teams, connections] = await Promise.all([
    headers(),
    prisma.team.findMany({ orderBy: { position: "asc" }, select: { name: true, colour: true } }),
    member ? connectionsOf(member.id) : [],
  ]);
  const origin = publicOrigin(new Request(`http://${list.get("host") ?? "localhost"}/`, { headers: new Headers(list) }));
  const address = resourceAt(origin);
  const team = teams.find((t) => t.name === "Electronics") ?? teams[0];
  const due = exampleDue();

  return (
    <div className="mx-auto max-w-5xl space-y-14 px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid items-center gap-x-14 gap-y-10 lg:grid-cols-[1fr_1.15fr]">
        <div className="space-y-4">
          <h1 className={H1}>Add tasks with AI</h1>
          <p className="max-w-[40ch] text-lg leading-relaxed text-pretty text-ink-2">
            Say what needs doing in Claude, ChatGPT or Gemini. It asks for anything you missed, then it&apos;s on the board.
          </p>
        </div>

        <figure className="space-y-2.5 rounded-xl border border-line-strong bg-panel p-4 sm:p-6">
          <figcaption className="sr-only">An example: a short chat, and the task it makes.</figcaption>
          <p className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-accent px-4 py-2.5 text-[15px] leading-snug font-medium text-on-accent">
            Add a task for me to solder the motor controller boards
          </p>
          <p className="w-fit max-w-[85%] rounded-xl rounded-bl-sm bg-line px-4 py-2.5 text-[15px] leading-snug text-ink">
            Sure. What&apos;s a quick description, and when is it due?
          </p>
          <p className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-accent px-4 py-2.5 text-[15px] leading-snug font-medium text-on-accent">
            All four boards, tested. Friday next week
          </p>
          {team ? (
            <div
              className="w-[85%] max-w-sm space-y-1 rounded-lg px-4 pt-3 pb-3.5"
              style={{
                backgroundColor: `color-mix(in srgb, ${team.colour} 17%, var(--color-card))`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${team.colour} 40%, var(--color-card))`,
              }}
            >
              <p className="text-sm font-bold" style={{ color: teamInk(team.colour) }}>
                {team.name}
              </p>
              <p className="text-[17px] leading-snug font-semibold text-pretty">Solder the motor controller boards</p>
              <p className="flex justify-between gap-4 pt-1.5 text-sm">
                <span className="font-semibold text-accent">{viewer.member?.name.split(" ")[0] ?? "You"}</span>
                <span className="text-ink-2">Due {due}</span>
              </p>
            </div>
          ) : null}
        </figure>
      </div>

      <ConnectGuide address={address} instructions={linkInstructions(origin, teams)} canConnect={member !== null} />

      {connections.length > 0 ? (
        <section aria-labelledby="connected" className="space-y-3">
          <h2 id="connected" className={H2}>
            Connected to your account
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {connections.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{c.app}</p>
                  <p className="text-sm text-ink-2">
                    Connected {c.connectedAt ? day(c.connectedAt) : ""}
                    {c.lastUsedAt ? `, last used ${day(c.lastUsedAt)}` : ", not used yet"}
                  </p>
                </div>
                <form action="/api/connect/disconnect" method="post">
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className={BUTTON_OUTLINE} aria-label={`Disconnect ${c.app}`}>
                    Disconnect
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="know" className="space-y-5">
        <h2 id="know" className={H2}>
          Before you start
        </h2>
        <dl className="grid gap-x-12 gap-y-6 text-[15px] leading-relaxed sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-ink">It asks four things</dt>
            <dd className="text-pretty text-ink-2">
              Title, description, who it&apos;s for and when it&apos;s due. Say &ldquo;leave blank&rdquo; to anything but the title.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Check what it saved</dt>
            <dd className="text-pretty text-ink-2">AI gets dates and names wrong sometimes. You can fix them on the board.</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Files go in as links</dt>
            <dd className="text-pretty text-ink-2">Put the file in Google Drive and paste its link. Uploads to the chat can&apos;t be passed on.</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">What the AI company sees</dt>
            <dd className="text-pretty text-ink-2">
              Whatever a connected app looks up here, including names. It stops when you disconnect it, or after {IDLE_DAYS} days unused. More in the{" "}
              <Link
                href="/privacy"
                className="rounded font-medium text-ink underline decoration-ink-3 underline-offset-4 hover:decoration-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                privacy policy
              </Link>
              .
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
