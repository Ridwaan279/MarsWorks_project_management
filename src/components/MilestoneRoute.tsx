import { formatDay } from "@/lib/dates";
import clsx from "clsx";
import { side } from "./rover/team/pictures";
import { SectionHeading } from "./ui";

export interface RouteStop {
  id: string;
  name: string;
  date: Date;
  /** Days from today; negative once it has passed. */
  away: number;
  /** What more there is to say about it: its forecast, or work left open. */
  note?: React.ReactNode;
}

/** Heights in pixels above the bottom of the scene. */
const SCENE = 224;
const ROVER_WIDTH = 152;
/** The rover's column is this much wider than a flag's. */
const ROVER_COLUMN = 1.4;
/** And a little room is left past the last flag. */
const END = 0.12;

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The ground at `t` across the scene, level where the rover stands at `rover`. */
function groundAt(t: number, rover: number, level: number): number {
  const rise = (x: number) => 62 + 13 * Math.sin(x * 8.2 + 0.4) + 7 * Math.sin(x * 19.5 + 2);
  const near = smooth((Math.abs(t - rover) - level) / (level * 1.3));
  return rise(rover) * (1 - near) + rise(t) * near;
}

const STEPS = 90;
const line = (height: (t: number) => number) =>
  Array.from({ length: STEPS + 1 }, (_, i) => `${((i / STEPS) * 1000).toFixed(1)} ${(SCENE - height(i / STEPS)).toFixed(1)}`).join("L");

/** Mars, with the rover on it. Everything is mixed with the page's own
 *  background, so it is dusk in the dark theme and a hazy day in the light. */
function Scene({ rover, level, className }: { rover: number; level: number; className?: string }) {
  const ground = (t: number) => groundAt(t, rover, level);
  const area = (height: (t: number) => number) => `M0 ${SCENE}L${line(height)}L1000 ${SCENE}Z`;
  return (
    <div aria-hidden className={clsx("absolute inset-x-0 top-0 overflow-hidden", className)} style={{ height: SCENE }}>
      <svg viewBox={`0 0 1000 ${SCENE}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d={area((t) => 128 + 20 * Math.sin(t * 6.1 + 1.2) + 9 * Math.sin(t * 15 + 0.5))} className="mars-far" />
        <path d={area((t) => 96 + 15 * Math.sin(t * 7.4 + 3.6) + 8 * Math.sin(t * 21))} className="mars-mid" />
        <path d={area(ground)} className="mars-near" />
        {/* The way ahead, and the tracks left behind. */}
        <path
          d={`M${line((t) => ground(t) - 11)}`}
          fill="none"
          className="mars-route"
          strokeWidth="2.5"
          strokeDasharray="3 9"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="absolute -translate-x-1/2" style={{ left: `${rover * 100}%`, bottom: ground(rover) - 11, width: ROVER_WIDTH }}>
        <span className="absolute inset-x-1 bottom-0.5 h-4 rounded-[50%] bg-black/55 blur-[5px]" />
        {/* eslint-disable-next-line @next/next/no-img-element -- already the size and format it is shown at */}
        <img src={side.src} width={side.width} height={side.height} alt="" loading="lazy" className="relative block h-auto w-full" />
      </div>
    </div>
  );
}

/**
 * The season's deadlines as a drive across Mars: the rover stands at today,
 * and each flag ahead of it says how many days are left. On a phone the flags
 * are a list under the scene.
 */
export function MilestoneRoute({ stops, aside }: { stops: RouteStop[]; aside?: React.ReactNode }) {
  const columns = stops.length + ROVER_COLUMN + END;
  const passed = stops.filter((s) => s.away < 0).length;
  const rover = (passed + ROVER_COLUMN / 2) / columns;
  const level = 0.6 / columns;
  const next = stops.find((s) => s.away >= 0)?.id;

  return (
    <section>
      <SectionHeading>Milestones</SectionHeading>
      {aside ? <p className="mt-1 text-sm text-ink-2 text-pretty">{aside}</p> : null}
      <div className="relative mt-4 overflow-hidden rounded-xl bg-panel">
        <Scene rover={0.27} level={0.2} className="xl:hidden" />
        <Scene rover={rover} level={level} className="max-xl:hidden" />
        <ol
          data-tour="milestones"
          className="relative grid max-xl:px-5 max-xl:pt-[236px] max-xl:pb-3 md:max-xl:grid-cols-2 md:max-xl:gap-x-10 xl:grid-cols-(--route) xl:pb-6"
          style={{ "--route": `${passed > 0 ? `repeat(${passed}, minmax(0, 1fr)) ` : ""}minmax(0, ${ROVER_COLUMN}fr)${stops.length > passed ? ` repeat(${stops.length - passed}, minmax(0, 1fr))` : ""} minmax(0, ${END}fr)` } as React.CSSProperties}
        >
          {stops.map((stop, i) => {
            const column = i + 1 + (stop.away < 0 ? 0 : 1);
            const post = (i + (stop.away < 0 ? 0 : ROVER_COLUMN) + 0.09) / columns;
            return (
              <li key={stop.id} className="max-xl:grid max-xl:grid-cols-[7rem_minmax(0,1fr)] max-xl:items-center max-xl:gap-3 max-xl:py-3 xl:col-start-(--at)" style={{ "--at": column } as React.CSSProperties}>
                <div className="relative xl:h-[224px]">
                  <div className="xl:absolute xl:left-[9%]" style={{ bottom: groundAt(post, rover, level) - 8 }}>
                    <p
                      className={clsx(
                        "flag w-fit py-1 pr-6 pl-2.5 whitespace-nowrap tabular-nums xl:mb-[46px]",
                        stop.id === next ? "bg-accent text-on-accent" : stop.away < 0 ? "bg-ink-3 text-canvas" : "bg-ink text-canvas",
                      )}
                    >
                      {stop.away < 0 ? (
                        <span className="text-sm font-semibold">Passed</span>
                      ) : stop.away === 0 ? (
                        <span className="type-wide text-lg leading-6 font-bold">Today</span>
                      ) : (
                        <>
                          <span className="type-wide text-lg leading-6 font-bold">{stop.away}</span>{" "}
                          <span className="text-sm font-medium">{stop.away === 1 ? "day" : "days"}</span>
                        </>
                      )}
                    </p>
                    <span aria-hidden className={clsx("absolute inset-y-0 left-0 w-[3px] max-xl:hidden", stop.id === next ? "bg-accent" : stop.away < 0 ? "bg-ink-3" : "bg-ink")} />
                  </div>
                </div>
                <div className="min-w-0 xl:pt-4 xl:pr-1 xl:pl-[9%]">
                  <p className={clsx("text-[15px] leading-snug text-pretty", stop.away < 0 ? "text-ink-2" : "font-semibold")}>{stop.name}</p>
                  <p className="mt-1 text-sm text-ink-2 tabular-nums">{formatDay(stop.date, "d MMM yyyy")}</p>
                  {stop.note ? <p className="text-sm">{stop.note}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
