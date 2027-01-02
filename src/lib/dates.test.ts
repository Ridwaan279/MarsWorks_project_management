import { afterEach, describe, expect, it } from "vitest";
import { academicWeeks } from "./academic";
import { formatDay, isPlausibleDay } from "./dates";
import { addDays, startOfDay } from "./domain";

describe("planned dates", () => {
  const home = process.env.TZ;
  afterEach(() => {
    process.env.TZ = home;
  });

  it.each(["America/Los_Angeles", "Europe/London", "Asia/Kolkata", "Pacific/Auckland"])("are the same day in %s", (zone) => {
    process.env.TZ = zone;
    const due = new Date("2027-01-05T00:00:00Z");
    expect(formatDay(due, "d MMM yyyy")).toBe("5 Jan 2027");
    expect(startOfDay(due)).toEqual(due);
    // Across the clocks changing.
    expect(addDays(due, 100).toISOString()).toBe("2027-04-15T00:00:00.000Z");
    expect(academicWeeks(due, 7)[0].monday.toISOString()).toBe("2027-01-04T00:00:00.000Z");
  });

  it("refuse a year that must be a typo", () => {
    expect(isPlausibleDay("2027-01-20")).toBe(true);
    expect(isPlausibleDay("2206-06-01")).toBe(false);
    expect(isPlausibleDay("0227-01-20")).toBe(false);
  });
});
