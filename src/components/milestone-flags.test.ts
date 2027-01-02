import { describe, expect, it } from "vitest";
import { flagGroups, type PlacedMilestone } from "./MilestoneFlags";

const at = (...offsets: number[]): PlacedMilestone[] =>
  offsets.map((offset) => ({ offset, milestone: { id: `m${offset}`, name: "", description: null, targetDate: new Date(0) } }));
const sizes = (placed: PlacedMilestone[], dayWidth: number) => flagGroups(placed, dayWidth).map((g) => g.length);

describe("milestone flags", () => {
  it("share one flag only when they would overlap at that zoom", () => {
    expect(sizes(at(10, 13, 40), 9)).toEqual([2, 1]);
    expect(sizes(at(10, 13, 40), 16)).toEqual([1, 1, 1]);
    expect(sizes(at(5, 5, 5), 16)).toEqual([3]);
    expect(sizes([], 9)).toEqual([]);
  });
});
