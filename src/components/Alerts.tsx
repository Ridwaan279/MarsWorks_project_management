"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { PRIORITY_LABEL } from "@/lib/domain";
import type { Alerts as AlertsData } from "@/lib/alerts";
import { BUTTON_ICON, BUTTON_PRIMARY, PRIORITY_COLOUR } from "./ui";

const OPEN_EVENT = "mw:open-alerts";
/** Tells the bell how many are left once notices are dismissed. */
const COUNT_EVENT = "mw:alerts-count";

/**
 * What someone needs to know when they open the site (see src/lib/alerts.ts):
 * for sub-team leads, the tasks in their sub-team blocking other work, with
 * their priority; for anyone, notices such as a task of theirs no longer
 * being blocked. It opens by itself once per visit while there are blockers
 * -- again whenever a new one appears -- and whenever there is a notice
 * not yet dismissed. The bell in the header opens it any time.
 */
export function AlertsDialog({ alerts, memberId }: { alerts: AlertsData; memberId: string }) {
  // Connecting an AI app is a question of its own; this can wait a page.
  const busy = usePathname() === "/connect/allow";
  const [open, setOpen] = useState(false);
  // Dismissed here, so gone whatever a reload still in flight says.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const notices = alerts.notices.filter((n) => !dismissed.has(n.id));
  const { blockers } = alerts;
  // Changes when a blocker appears or goes, so a new one is shown again.
  // Ones this person set up themselves are listed, but never pop up: they
  // already know, and are usually still in the middle of it.
  const news = blockers.filter((b) => !b.byYou);
  const signature = news.map((b) => `${b.id}:${b.priority}`).join(",");
  const seenKey = `mw-blockers-seen:${memberId}`;

  /* eslint-disable react-hooks/set-state-in-effect -- reading browser storage after hydration */
  useEffect(() => {
    let shownThisVisit = false;
    try {
      shownThisVisit = sessionStorage.getItem(seenKey) === signature;
    } catch {
      // Storage refused (private browsing): show it, which is the safe side.
    }
    if (notices.length > 0 || (news.length > 0 && !shownThisVisit)) setOpen(true);
  }, [notices.length, news.length, seenKey, signature]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Coming back to a tab left open fetches what has happened since.
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      if (document.body.classList.contains("is-dragging")) return;
      last = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [router]);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  function dismiss() {
    setOpen(false);
    try {
      sessionStorage.setItem(seenKey, signature);
    } catch {
      // Nothing to do: it simply shows again on the next page.
    }
    if (notices.length > 0) {
      const ids = notices.map((n) => n.id);
      setDismissed((now) => new Set([...now, ...ids]));
      window.dispatchEvent(new CustomEvent(COUNT_EVENT, { detail: blockers.length }));
      void fetch("/api/notifications/seen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      }).catch(() => {});
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (busy || !open || (blockers.length === 0 && notices.length === 0)) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="alerts-heading" className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4">
      <button type="button" aria-label="Close" onClick={dismiss} className="absolute inset-0 bg-black/55" />
      <div className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col rounded-xl border border-line-strong bg-panel shadow-2xl shadow-black/40">
        <h2 id="alerts-heading" className="border-b border-line px-4 py-3.5 text-lg leading-snug font-bold tracking-tight text-ink">
          {blockers.length > 0 && notices.length > 0
            ? "Blocked work, and news"
            : blockers.length > 0
              ? "Tasks in your sub-team are blocking other work"
              : notices.length === 1
                ? "A task is no longer blocked"
                : "Tasks no longer blocked"}
        </h2>
        <div className="selectable min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {blockers.length > 0 ? (
            <section className="space-y-2">
              <p className="text-sm text-ink-2 text-pretty">
                {blockers.length === 1 ? "This task was" : "These tasks were"} added to your sub-team because{" "}
                {blockers.length === 1 ? "it is" : "they are"} blocking another task.
              </p>
              <ul className="space-y-2">
                {blockers.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`/board?task=${b.id}`}
                      onClick={dismiss}
                      className="block rounded-lg border px-3 py-2 transition-colors hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      style={{ borderColor: PRIORITY_COLOUR[b.priority] }}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="shrink-0 text-sm font-semibold"
                          style={{
                            color: PRIORITY_COLOUR[b.priority],
                          }}
                        >
                          {PRIORITY_LABEL[b.priority]} priority
                        </span>
                        <span className="text-xs text-ink-3" translate="no">
                          {b.key}
                        </span>
                        <span className="ml-auto shrink-0 text-sm text-ink-2">{b.teamName}</span>
                      </span>
                      <span className="mt-1 block text-[15px] font-medium text-ink">{b.title}</span>
                      <span className="mt-0.5 block text-sm text-ink-2">
                        Blocking{" "}
                        {b.blocking.map((t, i) => (
                          <span key={t.id}>
                            {i > 0 ? ", " : ""}
                            <span className="tabular-nums" translate="no">{t.key}</span> {t.title} ({t.teamName})
                          </span>
                        ))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {notices.length > 0 ? (
            <section className="space-y-2">
              <ul className="space-y-2">
                {notices.map((n) => (
                  <li key={n.id} className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm text-ink text-pretty">
                    {n.taskId ? (
                      <Link href={`/board?task=${n.taskId}`} onClick={dismiss} className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        {n.message}
                      </Link>
                    ) : (
                      n.message
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        <div className="flex justify-end border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={dismiss}
            autoFocus
            className={BUTTON_PRIMARY}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

/** The header's way back to the alerts: a bell with how many there are. */
export function AlertsButton({ count: initial }: { count: number }) {
  const [count, setCount] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    setCount(initial);
  }
  useEffect(() => {
    const update = (event: Event) => setCount((event as CustomEvent<number>).detail);
    window.addEventListener(COUNT_EVENT, update);
    return () => window.removeEventListener(COUNT_EVENT, update);
  }, []);
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      aria-label={`${count} ${count === 1 ? "alert" : "alerts"}: blocked work and news`}
      title="Blocked work and news"
      className={`relative ${BUTTON_ICON}`}
    >
      <svg viewBox="0 0 16 16" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11Z" strokeLinejoin="round" />
        <path d="M6.5 14a1.5 1.5 0 0 0 3 0" strokeLinecap="round" />
      </svg>
      <span className="absolute top-0 right-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-canvas">
        {count}
      </span>
    </button>
  );
}
