import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays } from "./domain";
import type { TaskView } from "./project";
import { buildReminders, type Recipient } from "./reminders";
import { computeSchedule } from "./schedule";

const TODAY = new Date("2026-12-31T00:00:00Z"); // a Thursday
const ORIGIN = "https://site.example";
const members: Recipient[] = [
  { id: "ann", name: "Ann Example Lee", email: "Ann@team.example" },
  { id: "bob", name: "Bob Example", email: "bob@team.example" },
  { id: "cat", name: "Cat Example", email: null },
];

function task(id: string, over: Partial<TaskView> = {}): TaskView {
  return {
    id, key: id.toUpperCase(), title: `Task ${id}`, teamId: "sw", status: "TODO", assigneeIds: ["ann"],
    estimateDays: 5, progress: 0, plannedStart: null, plannedEnd: null, ...over,
  } as TaskView;
}
function build(tasks: TaskView[], only?: string[]) {
  const teams = [{ id: "sw", name: "Software" }] as Parameters<typeof buildReminders>[0]["teams"];
  const schedule = computeSchedule({ tasks, edges: [], milestones: [], asOf: TODAY });
  return buildReminders({ asOf: TODAY, tasks, teams, schedule }, members, ORIGIN, only);
}

describe("weekly reminder emails", () => {
  it("lists a person's open tasks: late first, then soonest due, undated last", () => {
    const { week, messages } = build([
      task("sw-1"),
      task("sw-2", { plannedStart: TODAY, plannedEnd: addDays(TODAY, 9) }),
      task("sw-3", { status: "IN_PROGRESS", plannedStart: addDays(TODAY, -40), plannedEnd: addDays(TODAY, -20) }),
      task("sw-4", { status: "DONE" }),
      task("sw-5", { assigneeIds: ["bob"] }),
    ], ["ann@team.example"]);
    expect(week).toBe("2026-12-28");
    expect(messages).toHaveLength(1);
    const { to, subject, text } = messages[0];
    expect(to).toBe("ann@team.example");
    expect(subject).toBe("Your MarsWorks tasks this week: 3 to check");
    expect(text).toMatch(/^Hi Ann,/);
    expect(text.match(/^Task .+$/gm)).toEqual(["Task sw-3", "Task sw-2", "Task sw-1"]);
    expect(text).toContain("In progress. Due 11 Dec, late. Software, SW-3\nhttps://site.example/board?task=sw-3");
    expect(text).toContain("To do. No end date. Software, SW-1");
  });

  it("writes to everyone with open tasks and an address, and nobody else", () => {
    const all = build([task("a", { assigneeIds: ["ann", "cat"] }), task("b", { assigneeIds: ["bob"], status: "DONE" })]);
    expect(all.messages.map((m) => m.to)).toEqual(["ann@team.example"]);
  });

  it("never writes to an address that is not on the team list", () => {
    const { messages, skipped } = build([task("a")], ["stranger@else.example", "bob@team.example", " ANN@team.example ", "ann@team.example"]);
    expect(messages.map((m) => m.to)).toEqual(["ann@team.example"]);
    expect(skipped).toEqual([
      { to: "stranger@else.example", why: "is not on the team list" },
      { to: "bob@team.example", why: "has no open tasks" },
    ]);
  });

  it("keeps a task's title from becoming part of the page", () => {
    const { html } = build([task("a", { title: `<img src=x onerror="alert(1)"> & co` })]).messages[0];
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; co");
  });
});

describe("the sheet script that sends them", () => {
  const message = (to: string) => ({ to, subject: "s", text: "t", html: "<p>t</p>" });
  let props: Map<string, string>;
  let sent: { to: string; name: string }[];
  let alerts: string[];
  let asked: unknown[];
  let triggers: string[];
  let answers: string[];
  let state: { quota: number; reply: object; code: number; confirm: string };
  let gs: Record<"sendTestReminder" | "setWeeklyReminders" | "weeklyReminders", () => void>;

  beforeEach(() => {
    props = new Map([["APP_URL", ORIGIN], ["SYNC_SECRET", "secret"]]);
    sent = []; alerts = []; asked = []; triggers = ["scheduledSync"]; answers = [];
    state = { quota: 100, code: 200, confirm: "YES", reply: { week: "2026-12-28", messages: [message("ann@team.example")], skipped: [] } };
    const lock = { tryLock: () => true, releaseLock: () => {} };
    const trigger = (handler: string) => {
      const chain: object = new Proxy({}, { get: (_, name) => (name === "create" ? () => triggers.push(handler) : () => chain) });
      return chain;
    };
    const sandbox = {
      SpreadsheetApp: { getUi: () => ({
        ButtonSet: { OK: "OK", OK_CANCEL: "OK_CANCEL", YES_NO: "YES_NO" }, Button: { OK: "OK", YES: "YES" },
        prompt: () => { const text = answers.shift(); return { getSelectedButton: () => (text === undefined ? "CANCEL" : "OK"), getResponseText: () => text ?? "" }; },
        alert: (title: string, body: string, set: string) => { alerts.push(`${title}: ${body}`); return set === "YES_NO" ? state.confirm : "OK"; },
      }) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
      LockService: { getDocumentLock: () => lock },
      ScriptApp: {
        WeekDay: { MONDAY: "MONDAY" },
        getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h })),
        deleteTrigger: (t: { getHandlerFunction: () => string }) => { triggers = triggers.filter((h) => h !== t.getHandlerFunction()); },
        newTrigger: trigger,
      },
      UrlFetchApp: { fetch: (url: string, o: { payload: string; headers: Record<string, string> }) => {
        asked.push([url, JSON.parse(o.payload), o.headers["x-sync-secret"]]);
        return { getResponseCode: () => state.code, getContentText: () => JSON.stringify(state.reply) };
      } },
      MailApp: { getRemainingDailyQuota: () => state.quota, sendEmail: (m: { to: string; name: string }) => sent.push(m) },
    };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync("scripts/google-sheets/MarsWorksSync.gs", "utf8"), sandbox);
    gs = sandbox as unknown as typeof gs;
  });

  it("sends a test to the one address typed in", () => {
    answers = ["ann@team.example"];
    gs.sendTestReminder();
    expect(asked).toEqual([[`${ORIGIN}/api/sheets/reminders`, { to: ["ann@team.example"] }, "secret"]]);
    expect(sent).toMatchObject([{ to: "ann@team.example", name: "MarsWorks Mission Control" }]);
    expect(alerts).toEqual(["Sent: 1 email sent."]);
  });

  it("emails nobody until switched on, then only who was chosen, once a week", () => {
    gs.weeklyReminders();
    expect(asked).toEqual([]);
    answers = ["ann@team.example"];
    gs.setWeeklyReminders();
    expect(sent).toEqual([]);
    expect(triggers).toEqual(["scheduledSync", "weeklyReminders"]);
    gs.weeklyReminders();
    gs.weeklyReminders();
    expect(sent).toHaveLength(1);
    state.reply = { ...state.reply, week: "2027-01-04" };
    gs.weeklyReminders();
    expect(sent).toHaveLength(2);
    expect(asked.at(-1)).toEqual([`${ORIGIN}/api/sheets/reminders`, { to: ["ann@team.example"] }, "secret"]);
    answers = ["off"];
    gs.setWeeklyReminders();
    expect(triggers).toEqual(["scheduledSync"]);
    gs.weeklyReminders();
    expect(sent).toHaveLength(2);
  });

  it("asks before emailing everyone, and changes nothing on No or Cancel", () => {
    answers = ["everyone"];
    state.confirm = "NO";
    gs.setWeeklyReminders();
    gs.setWeeklyReminders(); // no answer left: cancelled
    expect(alerts).toEqual([expect.stringContaining("Email the whole team?: Everyone with open tasks")]);
    expect([props.has("REMIND_WHO"), triggers]).toEqual([false, ["scheduledSync"]]);
    state.confirm = "YES";
    answers = ["everyone"];
    gs.setWeeklyReminders();
    gs.weeklyReminders();
    expect(asked.at(-1)).toEqual([`${ORIGIN}/api/sheets/reminders`, { everyone: true }, "secret"]);
  });

  it("refuses an address the website does not know", () => {
    state.reply = { week: "2026-12-28", messages: [], skipped: [{ to: "x@else.example", why: "is not on the team list" }] };
    answers = ["x@else.example"];
    gs.setWeeklyReminders();
    expect(alerts).toEqual(["Not changed: x@else.example is not on the team list."]);
    expect(props.has("REMIND_WHO")).toBe(false);
  });

  it("stops at Google's daily limit, says who was missed, and sends them on a re-run", () => {
    props.set("REMIND_WHO", "everyone");
    state.quota = 1;
    state.reply = { week: "2026-12-28", messages: [message("ann@team.example"), message("bob@team.example")], skipped: [] };
    expect(() => gs.weeklyReminders()).toThrow(/bob@team.example: Google's daily email limit/);
    gs.weeklyReminders();
    expect(sent.map((m) => m.to)).toEqual(["ann@team.example", "bob@team.example"]);
  });

  it("fails loudly when the website cannot be asked", () => {
    props.set("REMIND_WHO", "everyone");
    state.code = 401;
    state.reply = { error: "Wrong or missing sync secret." };
    expect(() => gs.weeklyReminders()).toThrow("Wrong or missing sync secret.");
    expect(sent).toEqual([]);
  });
});
