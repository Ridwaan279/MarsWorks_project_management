"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";

/**
 * The sign-in page's picture: the emblem's Mars, and in front of it a rover
 * turning on the spot. Drag it to spin it.
 *
 * Purely decorative, so the page never waits for it. The emblem is there from
 * the first paint; the 3D code is a separate download that starts once the
 * page has settled, and the rover fades in. A browser without WebGL keeps the
 * emblem alone, and anyone who asks for reduced motion gets the rover still.
 */
export function RoverStage({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const start = async () => {
      try {
        const { startRover } = await import("./scene");
        if (gone || !host.current) return;
        stop = startRover(host.current, {
          still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onReady: () => setReady(true),
        });
      } catch (error) {
        // No WebGL, or the download failed: the emblem stands on its own.
        console.warn("The 3D rover could not start", error);
      }
    };
    const timer = window.setTimeout(start, 60);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      stop?.();
    };
  }, []);

  return (
    <div aria-hidden className={clsx("rover-stage relative overflow-hidden", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- an SVG, which next/image does not resize */}
      <img
        src="/mars.svg"
        alt=""
        className="absolute top-[6%] left-1/2 aspect-square h-[56%] max-w-none -translate-x-1/2 md:top-[11%] md:h-auto md:w-[min(52%,25rem)]"
      />
      <div ref={host} className={clsx("absolute inset-0 transition-opacity duration-1000", ready ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
