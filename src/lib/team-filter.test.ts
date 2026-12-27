import { describe, expect, it } from "vitest";
import { defaultTeamId, initialTeamFilter } from "./team-filter";

describe("default team filter", () => {
  const teams = [{ id: "mechanical" }, { id: "software" }];
  it("shows the member's own team regardless of roster order", () => {
    expect(initialTeamFilter("software", teams)).toEqual(["software"]);
    expect(initialTeamFilter("mechanical", teams)).toEqual(["mechanical"]);
  });
  it("shows all teams for guests, unassigned members and retired teams", () => {
    expect(initialTeamFilter(undefined, teams)).toEqual([]);
    expect(initialTeamFilter("retired", teams)).toEqual([]);
    expect(initialTeamFilter("software", [])).toEqual([]);
  });
  it("opens on all teams for project leads, and their own for everyone else", () => {
    expect(defaultTeamId({ role: "PROJECT_LEAD", teamId: "big3" })).toBeUndefined();
    expect(defaultTeamId({ role: "TEAM_LEAD", teamId: "software" })).toBe("software");
    expect(defaultTeamId({ role: "TEAM_MEMBER", teamId: "software" })).toBe("software");
    expect(defaultTeamId({ role: "TEAM_MEMBER", teamId: null })).toBeUndefined();
    expect(defaultTeamId(null)).toBeUndefined();
  });
});
