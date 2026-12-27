import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CopyText } from "@/components/CopyText";
import { BUTTON_OUTLINE, PageHeader, SectionHeading } from "@/components/ui";
import { connectionsOf, IDLE_DAYS } from "@/lib/ai/connection";
import { resourceAt } from "@/lib/ai/request";
import { publicOrigin } from "@/lib/auth/config";
import { currentViewer } from "@/lib/auth/session";
import { PROJECT_TIME_ZONE } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { linkInstructions } from "@/lib/tasks/prefill";

export const metadata: Metadata = { title: "Add tasks with AI | MarsWorks Mission Control" };
export const dynamic = "force-dynamic";

const day = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: PROJECT_TIME_ZONE }).format(date);

const TEXT = "max-w-[68ch] text-sm leading-relaxed text-ink-2 text-pretty";
const STEPS = `${TEXT} list-decimal space-y-1.5 pl-5 marker:text-ink-3`;
const LINK =
  "rounded font-medium text-accent underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  );
}

export default async function ConnectPage() {
  const [viewer, list, teams] = await Promise.all([
    currentViewer(),
    headers(),
    prisma.team.findMany({ orderBy: { position: "asc" }, select: { name: true } }),
  ]);
  const origin = publicOrigin(new Request(`http://${list.get("host") ?? "localhost"}/`, { headers: new Headers(list) }));
  const address = resourceAt(origin);
  const instructions = linkInstructions(origin, teams);
  const member = viewer.member?.email ? viewer.member : null;
  const connections = member ? await connectionsOf(member.id) : [];

  return (
    <div className="mx-auto max-w-5xl space-y-12 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="Add tasks with AI">
        <p className="text-base text-ink-2 text-pretty">
          Tell Claude, ChatGPT or Gemini what needs doing, who it&apos;s for and when it&apos;s due, and it goes on the board.
        </p>
      </PageHeader>

      {member ? (
        <section aria-labelledby="connected" className="space-y-3">
          <SectionHeading>
            <span id="connected">Connected to your account</span>
          </SectionHeading>
          {connections.length === 0 ? (
            <p className={TEXT}>Nothing yet. Connect one with the steps below.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {connections.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{c.app}</p>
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
          )}
        </section>
      ) : null}

      <section aria-labelledby="connect" className="space-y-6">
        <div className="space-y-3">
          <SectionHeading>
            <span id="connect">Connect an app</span>
          </SectionHeading>
          <p className={TEXT}>
            It adds tasks straight to the board as you, and can look up and correct them. It can&apos;t delete, block or move
            them. You sign in with your university account, on this site, once.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="selectable rounded-md bg-panel px-3 py-2 text-sm break-all text-ink">{address}</code>
            <CopyText text={address} label="Copy address" />
          </div>
          {member ? null : <p className="text-sm font-medium text-warning">Only people on the team list can connect one.</p>}
        </div>

        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-3">
          <div className="space-y-2">
            <h3 className="font-semibold text-ink">Claude</h3>
            <p className={TEXT}>Any plan. The free one allows a single connector.</p>
            <ol className={STEPS}>
              <li>
                Open <Out href="https://claude.ai/customize/connectors">Connectors in Claude</Out>, then Add, then Add custom
                connector.
              </li>
              <li>Paste the address above and continue. Leave the sign-in method as OAuth.</li>
              <li>Press Connect, sign in here and allow it.</li>
              <li>In a chat, press the plus button, then Connectors, and check it is on.</li>
            </ol>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold text-ink">ChatGPT</h3>
            <p className={TEXT}>
              OpenAI lists this for Business, Enterprise and Edu plans, on the web. If yours doesn&apos;t show it, use the
              instructions below instead.
            </p>
            <ol className={STEPS}>
              <li>
                Open <Out href="https://chatgpt.com/plugins">Plugins in ChatGPT</Out>, then the plus button, then Add custom MCP
                server.
              </li>
              <li>Name it MarsWorks, paste the address above and choose OAuth.</li>
              <li>Create it, sign in here and allow it.</li>
              <li>In a new chat, type @ and choose MarsWorks.</li>
            </ol>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold text-ink">Gemini, personal account</h3>
            <p className={TEXT}>
              Google doesn&apos;t allow this on university accounts yet, and lists it for the US only. On your Sheffield account,
              use the instructions below instead.
            </p>
            <ol className={STEPS}>
              <li>
                Open <Out href="https://gemini.google.com">Gemini</Out> on a computer, then Settings, then Connected Apps.
              </li>
              <li>Under Custom apps, press Add a custom app and paste the address above.</li>
              <li>Press Next, sign in here with your Sheffield account and allow it.</li>
              <li>In a chat, type @ and choose MarsWorks.</li>
            </ol>
          </div>
        </div>
      </section>

      <section aria-labelledby="instructions" className="space-y-3">
        <SectionHeading>
          <span id="instructions">Without connecting, including Gemini on your Sheffield account</span>
        </SectionHeading>
        <p className={TEXT}>
          Paste these instructions into any AI app, then describe your task. It gives you a link that opens the board with the
          task filled in; you check it and press Create. To keep them, save them as a Gem in Gemini, or a project in Claude or
          ChatGPT.
        </p>
        <CopyText text={instructions} label="Copy instructions" />
        <details className="max-w-[80ch]">
          <summary className="w-fit cursor-pointer rounded text-sm text-ink-2 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Read them first
          </summary>
          <pre className="selectable mt-3 rounded-md bg-panel px-4 py-3 font-sans text-sm leading-relaxed whitespace-pre-wrap break-words text-ink-2">
            {instructions}
          </pre>
        </details>
      </section>

      <section aria-labelledby="know" className="space-y-3">
        <SectionHeading>
          <span id="know">Worth knowing</span>
        </SectionHeading>
        <ul className={`${TEXT} list-disc space-y-1.5 pl-5 marker:text-ink-3`}>
          <li>
            It asks you for the title, a quick description, who the task is for and when it&apos;s due, unless you&apos;ve already
            said. Answer, or say &ldquo;leave blank&rdquo; to anything but the title.
          </li>
          <li>
            Files are attached as links. Put the file in Google Drive first and give the AI its link; a file uploaded to the chat
            can&apos;t be passed on.
          </li>
          <li>What a connected app looks up here, including names and task details, goes to the company that runs it.</li>
          <li>AI gets dates and names wrong sometimes. Read what it says it saved.</li>
          <li>
            A connection ends when you disconnect it here, after {IDLE_DAYS} days unused, or if you leave the team. More in the{" "}
            <Link href="/privacy" className={LINK}>
              privacy policy
            </Link>
            .
          </li>
        </ul>
      </section>
    </div>
  );
}
