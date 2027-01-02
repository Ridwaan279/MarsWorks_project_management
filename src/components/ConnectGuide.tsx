"use client";

import { useState } from "react";
import clsx from "clsx";
import { CopyText } from "./CopyText";
import { teamInk } from "./ui";

/** Each app in a colour of its own, used the way the board uses a sub-team's. */
const APPS = [
  { id: "claude", name: "Claude", note: "Any plan", colour: "#e07b58" },
  { id: "chatgpt", name: "ChatGPT", note: "Free or paid", colour: "#1fb389" },
  { id: "gemini", name: "Gemini", note: "Your Sheffield account", colour: "#5e96f5" },
  { id: "other", name: "Another app", note: "Any chat app", colour: "#e5b53c" },
] as const;
type App = (typeof APPS)[number];

const wash = (colour: string, amount: number) => `color-mix(in srgb, ${colour} ${amount}%, var(--color-card))`;

/** Pick your AI app, and see how to set up that one. */
export function ConnectGuide({ address, instructions, canConnect }: { address: string; instructions: string; canConnect: boolean }) {
  const [id, setId] = useState<App["id"]>("claude");
  const app = APPS.find((a) => a.id === id)!;

  return (
    <div>
      <fieldset>
        <legend className="type-wide mb-4 text-xl font-bold tracking-tight">Which one do you use?</legend>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {APPS.map((a) => {
            const on = a.id === id;
            return (
              <label
                key={a.id}
                style={{ backgroundColor: on ? a.colour : wash(a.colour, 15), boxShadow: `inset 0 0 0 1px ${on ? a.colour : wash(a.colour, 34)}` }}
                className={clsx(
                  "cursor-pointer rounded-lg px-4 py-3.5 transition-[filter,background-color] hover:brightness-110 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
                  on && "text-[#14110f]",
                )}
              >
                <input type="radio" name="app" value={a.id} checked={on} onChange={() => setId(a.id)} className="sr-only" />
                <span className="type-wide block text-lg leading-tight font-bold" style={on ? undefined : { color: teamInk(a.colour) }}>
                  {a.name}
                </span>
                <span className={clsx("mt-1 block text-sm leading-snug", on ? "font-medium" : "text-ink-2")}>{a.note}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div
        key={id}
        className="mt-3 rounded-lg px-5 py-6 sm:px-8 sm:py-8"
        style={{ backgroundColor: wash(app.colour, 13), boxShadow: `inset 0 0 0 1px ${wash(app.colour, 34)}` }}
      >
        {id === "claude" ? (
          <Connect app={app} address={address} canConnect={canConnect}>
            <Step app={app} n={1}>
              Open <Out href="https://claude.ai/customize/connectors">Connectors in Claude</Out>, press Add, then Add custom connector.
            </Step>
            <Step app={app} n={2} action={<CopyText text={address} label="Copy the address" colour={app.colour} />}>
              Paste in the MarsWorks address. Leave the sign-in method as OAuth.
            </Step>
            <Step app={app} n={3}>Press Connect, sign in here with your Sheffield account and allow it.</Step>
            <Step app={app} n={4}>In a chat, press the plus button, then Connectors, and check MarsWorks is on. Then ask for a task.</Step>
          </Connect>
        ) : id === "chatgpt" ? (
          <div className="space-y-9">
            <ByLink app={app} instructions={instructions} keep="a project" />
            <More summary="On a Business, Enterprise or Edu plan? Connect it instead">
              <Connect app={app} address={address} canConnect={canConnect}>
                <Step app={app} n={1}>
                  On the web, open <Out href="https://chatgpt.com/plugins">Plugins in ChatGPT</Out>, press the plus button, then Add custom MCP server.
                </Step>
                <Step app={app} n={2} action={<CopyText text={address} label="Copy the address" colour={app.colour} />}>
                  Name it MarsWorks, paste in the address and choose OAuth.
                </Step>
                <Step app={app} n={3}>Create it, sign in here with your Sheffield account and allow it.</Step>
                <Step app={app} n={4}>In a new chat, type @ and choose MarsWorks. Then ask for a task.</Step>
              </Connect>
            </More>
          </div>
        ) : id === "gemini" ? (
          <div className="space-y-9">
            <ByLink app={app} instructions={instructions} keep="a Gem" />
            <More summary="On a personal account in the US? Connect it instead">
              <Connect app={app} address={address} canConnect={canConnect}>
                <Step app={app} n={1}>
                  On a computer, open <Out href="https://gemini.google.com">Gemini</Out>, then Settings, then Connected Apps.
                </Step>
                <Step app={app} n={2} action={<CopyText text={address} label="Copy the address" colour={app.colour} />}>
                  Under Custom apps, press Add a custom app and paste in the address.
                </Step>
                <Step app={app} n={3}>Press Next, sign in here with your Sheffield account and allow it.</Step>
                <Step app={app} n={4}>In a chat, type @ and choose MarsWorks. Then ask for a task.</Step>
              </Connect>
            </More>
          </div>
        ) : (
          <ByLink app={app} instructions={instructions} keep="a saved prompt" />
        )}
      </div>
    </div>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded font-semibold text-ink underline decoration-ink-3 underline-offset-4 hover:decoration-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      {children}
    </a>
  );
}

function Step({ app, n, children, action }: { app: App; n: number; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden className="type-wide w-7 shrink-0 text-3xl leading-none font-bold tabular-nums" style={{ color: teamInk(app.colour) }}>
        {n}
      </span>
      <div className="min-w-0 space-y-3 pt-0.5">
        <p className="text-[15px] leading-relaxed text-pretty text-ink">{children}</p>
        {action}
      </div>
    </li>
  );
}

const STEPS = "grid gap-x-12 gap-y-7 md:grid-cols-2";

/** The app saves tasks itself. */
function Connect({ app, address, canConnect, children }: { app: App; address: string; canConnect: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <h3 className="type-wide text-lg font-bold tracking-tight">Tasks go straight on the board</h3>
        <p className="max-w-[62ch] text-[15px] leading-relaxed text-pretty text-ink-2">
          Set it up once. {app.name} can then add, look up and correct tasks as you. It can&apos;t delete, block or move them.
        </p>
        {canConnect ? null : (
          <p className="text-sm font-medium text-warning">Your email isn&apos;t on the team list yet, so connecting won&apos;t work. Ask a project lead to add it.</p>
        )}
      </div>
      <ol className={STEPS}>{children}</ol>
      <p className="text-sm text-ink-2">
        The address is <code className="selectable font-sans font-medium break-all text-ink">{address}</code>
      </p>
    </div>
  );
}

/** The app writes a link; the person checks the task and creates it. */
function ByLink({ app, instructions, keep }: { app: App; instructions: string; keep: string }) {
  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <h3 className="type-wide text-lg font-bold tracking-tight">You get a link with the task filled in</h3>
        <p className="max-w-[62ch] text-[15px] leading-relaxed text-pretty text-ink-2">Nothing to connect. You check the task and press Create.</p>
      </div>
      <ol className={STEPS}>
        <Step app={app} n={1} action={<CopyText text={instructions} label="Copy the instructions" colour={app.colour} />}>
          Copy these instructions.
        </Step>
        <Step app={app} n={2}>
          Paste them into {app.id === "other" ? "your app" : app.name}, then describe your task.
        </Step>
        <Step app={app} n={3}>Open the link it gives you, check the details and press Create.</Step>
        <Step app={app} n={4}>To skip the pasting next time, save the instructions as {keep}.</Step>
      </ol>
      <More summary="Read the instructions first">
        <pre className="selectable font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2">{instructions}</pre>
      </More>
    </div>
  );
}

function More({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded text-[15px] font-semibold text-ink hover:text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m6 3.5 4.5 4.5L6 12.5" />
        </svg>
        {summary}
      </summary>
      <div className="pt-6">{children}</div>
    </details>
  );
}
