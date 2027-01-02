"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { BUTTON_ICON, BUTTON_PLAIN, BUTTON_PRIMARY } from "./ui";

interface Step {
  heading: string;
  body: string;
  /**
   * CSS selector for the control this step is about. The card is placed beside
   * that element and the element is spotlit, so the guide points at the thing
   * it is describing rather than describing it in the abstract.
   */
  target?: string;
}

interface Guide {
  title: string;
  steps: Step[];
}

const GUIDES: Record<string, Guide> = {
  "/": {
    title: "Overview",
    steps: [
      {
        heading: "Start here",
        body: "The heading says how many sub-teams are behind schedule. This line counts the cards that look out of date and the tasks with no end date, so fix those first.",
        target: "[data-tour='summary']",
      },
      {
        heading: "Milestones",
        body: "Days left to each deadline. Link tasks to a milestone and its forecast shows here too.",
        target: "[data-tour='milestones']",
      },
      {
        heading: "Sub-teams",
        body: "Progress, open work, and how many tasks are late: started, and more than 10 days past their end date. Red means the sub-team is behind schedule, with a quarter or more of its open tasks late. Click one for the detail.",
        target: "[data-tour='teams']",
      },
      {
        heading: "Switch theme",
        body: "Light and dark. Your choice is remembered on this device.",
        target: "[data-tour='theme']",
      },
    ],
  },
  "/teams": {
    title: "Sub-teams",
    steps: [
      {
        heading: "The table",
        body: "Every sub-team’s progress, what is late, blocked or needs an update, and when it should finish. What each word means is written underneath.",
        target: "[data-tour='table']",
      },
      {
        heading: "What needs doing",
        body: "What is stuck and why, what is late, and which cards nobody has updated: move those on, or give them new dates.",
        target: "[data-tour='lists']",
      },
      {
        heading: "No end date",
        body: "Give each of these a planned end date and it joins the forecast, and starts warning the teams downstream of it.",
        target: "[data-tour='undated']",
      },
    ],
  },
  "/board": {
    title: "Board",
    steps: [
      {
        heading: "Current or all work",
        body: "Current shows work whose dates span today, plus anything unfinished that is already overdue. All Tasks drops that window.",
        target: "[data-tour='scope']",
      },
      {
        heading: "Narrow the board",
        body: "Filter to one sub-team or one person. If anything is hidden, the link on the right shows it.",
        target: "[data-tour='filters']",
      },
      {
        heading: "Add a task",
        body: "Here, or the plus on any column. Set the dates: a task with no end date doesn't appear under Current and can't be forecast.",
        target: "[data-tour='add']",
      },
      {
        heading: "Move and flag",
        body: "Drag a card between columns to change its status. Moving one to Blocked asks why, and optionally what it is waiting on; it goes back to In progress by itself once those are done or in review. The flag on a card raises it for attention: flagged cards turn red and are listed on the Sub-teams page. Each card is in its sub-team’s colour.",
        target: "[data-tour='card']",
      },
    ],
  },
  "/timeline": {
    title: "Timeline",
    steps: [
      {
        heading: "Choose a range",
        body: "Current covers a month back and three months on. Whole season spans the year through to the September 2027 handover.",
        target: "[data-tour='range']",
      },
      {
        heading: "Narrow it down",
        body: "Filter to a single sub-team, show completed work, or change the zoom to fit more weeks on screen. Click a sub-team’s name to fold it away. Key explains the colours.",
        target: "[data-tour='filters']",
      },
      {
        heading: "See a milestone",
        body: "Each flag is a milestone, on its date. Click one to see what it is and how long is left. A number means a few fall close together.",
        target: "[data-tour='milestones']",
      },
      {
        heading: "Read a bar",
        body: "A solid bar is the task’s planned dates, in its sub-team’s colour. It carries on in a paler shade if it is running over, and in red once it is more than 10 days late. Click a task to open it on the board.",
        target: "[data-tour='chart']",
      },
    ],
  },
  "/impact": {
    title: "Impact",
    steps: [
      {
        heading: "Pick a task and a delay",
        body: "Choose any unfinished task, then set how many days late it runs. Nothing here is saved.",
        target: "[data-tour='controls']",
      },
      {
        heading: "Read the result",
        body: "Only tasks that depend on it move. A delay shorter than its spare time changes nothing.",
        target: "[data-tour='result']",
      },
    ],
  },
};

const CARD_W = 340;
const GAP = 14;

interface Placement {
  top: number;
  left: number;
  spot: { top: number; left: number; width: number; height: number } | null;
}

/** Put the card beside its target, clamped so it never leaves the viewport. */
function place(target: Element | null, cardHeight: number): Placement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const r = target?.getBoundingClientRect();
  // Folded away, as the board's filters are on a phone: nothing to point at.
  if (!r || (r.width === 0 && r.height === 0)) {
    return {
      top: Math.max(16, vh / 2 - cardHeight / 2),
      left: Math.max(16, vw / 2 - CARD_W / 2),
      spot: null,
    };
  }

  const pad = 6;
  const spot = {
    top: r.top - pad,
    left: r.left - pad,
    width: r.width + pad * 2,
    height: r.height + pad * 2,
  };

  // Prefer below, then above, then beside — whichever has room.
  let top = spot.top + spot.height + GAP;
  if (top + cardHeight > vh - 16) {
    const above = spot.top - GAP - cardHeight;
    top = above >= 16 ? above : Math.max(16, vh - cardHeight - 16);
  }

  let left = spot.left + spot.width / 2 - CARD_W / 2;
  left = Math.min(Math.max(left, 16), vw - CARD_W - 16);

  return { top, left, spot };
}

/** The guide to the page being looked at; nothing on a page without one. */
export function HelpButton() {
  const pathname = usePathname();
  const guide = GUIDES[pathname];
  return guide ? <Guide key={pathname} guide={guide} /> : null;
}

function Guide({ guide }: { guide: (typeof GUIDES)[string] }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const last = guide.steps.length - 1;
  const current = guide.steps[step];

  // The portal needs document.body, which only exists after hydration.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const close = useCallback(() => setOpen(false), []);

  const reposition = useCallback(() => {
    if (!open) return;
    const target = current.target ? document.querySelector(current.target) : null;
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    const height = cardRef.current?.offsetHeight ?? 200;
    setPlacement(place(target, height));
  }, [open, current]);

  // Measure after the card has rendered, so its real height is used.
  useLayoutEffect(() => {
    reposition();
  }, [reposition]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") setStep((s) => Math.min(s + 1, last));
      if (event.key === "ArrowLeft") setStep((s) => Math.max(s - 1, 0));
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close, last]);

  const overlay = (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-heading">
      {/* A hole punched over the target, rather than a flat scrim, so the
          control being described stays legible while the rest recedes. */}
      <button
        type="button"
        aria-label="Close guide"
        onClick={close}
        className="absolute inset-0 bg-black/55"
        style={
          placement?.spot
            ? {
                clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 ${placement.spot.top}px, ${placement.spot.left}px ${placement.spot.top}px, ${placement.spot.left}px ${placement.spot.top + placement.spot.height}px, ${placement.spot.left + placement.spot.width}px ${placement.spot.top + placement.spot.height}px, ${placement.spot.left + placement.spot.width}px ${placement.spot.top}px, 0 ${placement.spot.top}px)`,
              }
            : undefined
        }
      />

      {placement?.spot ? (
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-lg ring-2 ring-accent transition-all duration-200"
          style={{
            top: placement.spot.top,
            left: placement.spot.left,
            width: placement.spot.width,
            height: placement.spot.height,
          }}
        />
      ) : null}

      <div
        ref={cardRef}
        className="selectable absolute rounded-xl border border-line-strong bg-elevated p-4 shadow-2xl shadow-black/40 transition-all duration-200"
        style={{
          width: CARD_W,
          top: placement?.top ?? 120,
          left: placement?.left ?? 24,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="tour-heading" className="text-base font-bold">
              {current.heading}
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close guide"
            className="-m-1 shrink-0 rounded p-1 text-ink-3 transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
              <path d="M4.3 3.3a1 1 0 0 1 1.4 0L8 5.6l2.3-2.3a1 1 0 1 1 1.4 1.4L9.4 7l2.3 2.3a1 1 0 0 1-1.4 1.4L8 8.4l-2.3 2.3a1 1 0 0 1-1.4-1.4L6.6 7 4.3 4.7a1 1 0 0 1 0-1.4Z" />
            </svg>
          </button>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-ink-2 text-pretty">{current.body}</p>

        <div className="mt-4 flex items-center gap-3">
          <span className="text-sm text-ink-2 tabular-nums">
            {step + 1} of {guide.steps.length}
          </span>

          <div className="ml-auto flex gap-1.5">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(s - 1, 0))}
              disabled={step === 0}
              className={BUTTON_PLAIN}
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => (step === last ? close() : setStep((s) => s + 1))}
              className={BUTTON_PRIMARY}
            >
              {step === last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        data-tour="help"
        onClick={() => {
          setStep(0);
          setOpen(true);
        }}
        aria-label={`How to use the ${guide.title} page`}
        title="How this page works"
        className={BUTTON_ICON}
      >
        <svg viewBox="0 0 16 16" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M6.2 6.3a1.85 1.85 0 1 1 2.65 1.67c-.55.27-.85.6-.85 1.13v.15M8 11.5v.01" />
        </svg>
      </button>

      {/*
       * Rendered into the body. The header sets backdrop-filter, which makes
       * it the containing block for fixed-position descendants -- a dialog
       * rendered inline was positioned against the header strip instead of
       * the viewport.
       */}
      {mounted && open ? createPortal(overlay, document.body) : null}
    </>
  );
}
