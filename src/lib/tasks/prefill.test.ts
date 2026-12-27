import { describe, expect, it } from "vitest";
import { linkInstructions, readPrefill } from "./prefill";

const project = {
  members: [
    { id: "ridwaan", name: "Ridwaan Joomun", teamId: "ops" },
    { id: "kai", name: "Kai Dolan", teamId: "chs" },
    { id: "jacks", name: "Jack Sutton", teamId: "chs" },
    { id: "jackh", name: "Jack Hamer", teamId: "ops" },
  ].map((m) => ({ ...m, githubLogin: null, avatarUrl: null })),
  teams: [["chs", "CHS", "Chassis"], ["ops", "OPS", "Operations"]].map(([id, key, name]) => ({
    id, key, name, description: null, colour: "#000", defaultView: "BOARD" as never,
  })),
};
const read = (query: string) => readPrefill(Object.fromEntries(new URLSearchParams(query)), project, "ridwaan");

describe("new-task links", () => {
  it("fills in everything a link gives", () => {
    expect(
      read("new=1&title=Order%20bearings&description=Two%20sets&people=Kai,%20Jack%20S&due=2027-01-08&start=2027-01-04&priority=High&checklist=Quote|Order&files=https://drive.google.com/x"),
    ).toEqual({
      title: "Order bearings", description: "Two sets", teamId: "chs", assigneeIds: ["kai", "jacks"], priority: "HIGH",
      plannedStart: "2027-01-04", plannedEnd: "2027-01-08", subtasks: ["Quote", "Order"],
      links: [{ label: "", url: "https://drive.google.com/x" }], unclear: [],
    });
  });

  it("leaves out what it can't use, and says so", () => {
    const got = read("new=1&title=T&people=Jack,Bob,me&team=Nope&due=2027-02-30&files=javascript:alert(1)")!;
    expect(got).toMatchObject({ assigneeIds: ["ridwaan"], teamId: "ops", plannedEnd: null, links: [] });
    expect(got.unclear).toHaveLength(5);
    expect(got.unclear[0]).toBe('"Jack" could be Jack Sutton or Jack Hamer. Pick them below.');
  });

  it("is only for links that ask for a new task", () => {
    expect(read("task=abc&title=T")).toBeNull();
  });

  it("tells the AI to ask for what it wasn't told, and to take leave blank for an answer", () => {
    const text = linkInstructions("https://mission.example", project.teams);
    expect(text).toMatch(/1\. The title\n2\. A quick description.*\n3\. Who it is for\n4\. When it is due\nAsk me for every one/);
    expect(text).toContain('"leave blank"');
  });

  it("tells the AI the sub-teams but nobody's name", () => {
    const text = linkInstructions("https://mission.example", project.teams);
    expect(text).toContain("https://mission.example/board?new=1");
    expect(text).toContain("Chassis, Operations");
    for (const m of project.members) expect(text).not.toContain(m.name);
  });
});
