import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MemberView, TaskView, TeamView } from "@/lib/project";
import { computeSchedule } from "@/lib/schedule";
import { Timeline } from "./Timeline";

const team: TeamView = { id: "sw", key: "SW", name: "Software", colour: "#9b72e8", description: null, defaultView: "BOARD" };
const members: MemberView[] = [
  { id: "kai", name: "Kai Dolan", githubLogin: null, avatarUrl: null, teamId: "sw" },
  { id: "jack-s", name: "Jack Sutton", githubLogin: null, avatarUrl: null, teamId: "sw" },
  { id: "jack-h", name: "Jack Hamer", githubLogin: null, avatarUrl: null, teamId: "sw" },
];
const base: TaskView = {
  id: "", key: "", title: "", description: null, status: "IN_PROGRESS", priority: "MEDIUM", estimateDays: 5, progress: 0,
  earliestStart: null, plannedStart: new Date("2026-11-02"), plannedEnd: new Date("2026-11-06"), actualStart: null,
  actualEnd: null, stage: null, ownerLabel: null, notes: null, flagged: false, flagReason: null, boardOrder: 1000,
  teamId: "sw", assigneeIds: [], milestoneId: null, workstreamId: null, links: [], subtasks: [], blockedBy: [], blocks: [],
};
// The longer task sets the finish, so it alone has no spare time.
const tasks = [
  { ...base, id: "mine", key: "SW-1", title: "Navigation", estimateDays: 10, plannedEnd: new Date("2026-11-13"), assigneeIds: ["kai", "jack-h"] },
  { ...base, id: "theirs", key: "SW-2", title: "Telemetry", estimateDays: 1, assigneeIds: ["jack-s"] },
];
const asOf = new Date("2026-11-03T12:00:00Z");
const schedule = computeSchedule({ tasks, edges: [], milestones: [], asOf });
const render = (viewerId?: string) =>
  renderToStaticMarkup(createElement(Timeline, {
    tasks, teams: [team], members, milestones: [], workstreams: [],
    scheduled: Object.fromEntries(schedule.tasks), asOf: asOf.toISOString(), viewerId,
  }));

describe("the timeline's people", () => {
  it("names who each task is for by first name", () => {
    const html = render();
    expect(html).toContain(">Kai</span>");
    expect(html).toContain(">Jack H</span>");
    expect(html).toContain(">Jack S</span>");
  });

  it("makes the signed-in member's bars glow, and says so in the key", () => {
    const html = render("kai");
    expect(html.match(/var\(--glow-mine-halo\)/g)?.length).toBe(2); // one bar, one key swatch
    expect(html).toContain("Your tasks");
    expect(render()).not.toContain("--glow-mine-halo");
    expect(render()).not.toContain("Your tasks");
  });

  it("opens a task on the board, from its name and from its bar", () => {
    expect(render().match(/href="\/board\?task=mine"/g)?.length).toBe(2);
    expect(render()).not.toContain("/impact");
  });

  it("runs a bar on in red from its end date once the task is late", () => {
    const red = /var\(--color-danger\) 70%, white\)/g;
    const on = (day: string) => {
      const now = new Date(`${day}T12:00:00Z`);
      const later = computeSchedule({ tasks, edges: [], milestones: [], asOf: now });
      return renderToStaticMarkup(createElement(Timeline, {
        tasks, teams: [team], members, milestones: [], workstreams: [],
        scheduled: Object.fromEntries(later.tasks), asOf: now.toISOString(),
      }));
    };
    expect(on("2026-11-20").match(red)?.length).toBe(2); // the key, and the one 14 days over
    expect(on("2026-11-20")).toContain("14 days late");
    expect(on("2026-11-10").match(red)?.length).toBe(1); // the key alone
  });
});
