import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frameIn, HALF_HEIGHT, HALF_WIDTH, POSTER } from "./framing";

describe("which rover is shown", () => {
  it("loads behind pictures of the same one", () => {
    const folder = (file: string) => readFileSync(`src/components/rover/${file}.ts`, "utf8").match(/from "\.\/(\w+)\//)![1];
    expect(folder("pictures")).toBe(folder("model"));
  });
});

describe("where the rover sits", () => {
  it("fits the whole rover in a wide space and a tall one", () => {
    expect(frameIn(2000, 980)).toEqual({ unit: 500, drop: 0 });
    const tall = frameIn(1120, 2000);
    expect(tall.unit).toBeCloseTo(500);
    // Lower in a tall space, but never pushed out of the bottom of it.
    expect(tall.drop).toBeGreaterThan(0);
    expect(tall.drop + HALF_HEIGHT * tall.unit).toBeLessThan(1000);
  });

  it("is placed by the same numbers in CSS, so the picture and the 3D rover line up", () => {
    const css = readFileSync("src/app/globals.css", "utf8").match(/\.rover-poster \{[^}]+\}/)![0];
    expect(css).toContain(`min(50cqw / ${HALF_WIDTH}, 50cqh / ${HALF_HEIGHT})`);
    expect(css).toContain(`width: calc(${2 * POSTER.halfWidth} * var(--unit))`);
    expect(css).toContain(`height: calc(${POSTER.up + POSTER.down} * var(--unit))`);
    expect(POSTER.up).toBe(1);
  });
});
