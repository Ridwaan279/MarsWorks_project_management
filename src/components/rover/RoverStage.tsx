"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import posterSmall from "./rover-poster-small.webp";
import poster from "./rover-poster.webp";
import { ROVER_PREVIEW } from "./rover-preview";

/**
 * The sign-in page's picture: the emblem's Mars, and in front of it a rover
 * turning on the spot. Drag it to spin it.
 *
 * The 3D code is a separate download and takes a second or two to get going,
 * so the page opens on a picture of its first frame, in exactly the same
 * place, with a tiny blurred copy in the page itself for the moment before the
 * picture arrives. The real rover fades in over it and only then starts to move, which
 * reads as the rover setting off rather than arriving. A browser without WebGL
 * keeps the picture, and so does reduced motion, in effect: it stays still,
 * and turns only when dragged.
 */
export function RoverStage({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  const [sharp, setSharp] = useState(false);

  // It has often arrived before React has, and then its load event is missed.
  useEffect(() => {
    if (picture.current?.complete) setSharp(true);
  }, []);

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
        // No WebGL, or the download failed: the picture stands in for it.
        console.warn("The 3D rover could not start", error);
      }
    };
    void start();
    return () => {
      gone = true;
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
      {/* eslint-disable-next-line @next/next/no-img-element -- a few kilobytes, inline */}
      <img
        src={ROVER_PREVIEW}
        alt=""
        className={clsx("rover-poster blur-[3px] transition-opacity duration-500", (sharp || ready) && "opacity-0")}
      />
      {/* The picture goes only once the 3D rover fully covers it. */}
      <picture>
        <source media="(max-width: 47.99rem)" srcSet={posterSmall.src} />
        <img
          ref={picture}
          src={poster.src}
          alt=""
          fetchPriority="high"
          onLoad={() => setSharp(true)}
          className={clsx("rover-poster", ready && "opacity-0 transition-opacity delay-500 duration-300")}
        />
      </picture>
      <div ref={host} className={clsx("absolute inset-0 transition-opacity duration-500", ready ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
