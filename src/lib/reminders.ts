/**
 * The weekly email that asks each person to update their tasks.
 *
 * The website decides who gets one and writes it; the Apps Script in the team
 * sheet asks for them each Monday and sends them, because Google lets a script
 * send email and the website has no mail server of its own. See
 * docs/weekly-reminders.md.
 *
 * Only people on the team list can be written to: an address that belongs to
 * nobody there is reported back, never sent to.
 */
import { formatDay } from "./dates";
import { needsUpdateLabel } from "@/components/schedule-words";
import { STATUS_LABEL } from "./domain";
import type { ProjectView, TaskView } from "./project";

export interface Reminder {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Reminders {
  /** The Monday this week began, so the script sends each person one a week. */
  week: string;
  messages: Reminder[];
  /** Addresses asked for that get no email, and why. */
  skipped: { to: string; why: string }[];
}

type Project = Pick<ProjectView, "asOf" | "tasks" | "teams" | "schedule">;
export interface Recipient {
  id: string;
  name: string;
  email: string | null;
}

interface Line {
  title: string;
  url: string;
  team: string;
  status: string;
  when: string;
  late: boolean;
}

/** Everyone with something open, or only the addresses given. */
export function buildReminders(project: Project, members: Recipient[], origin: string, only?: string[]): Reminders {
  const week = mondayOf(project.asOf);
  const messages: Reminder[] = [];
  const skipped: Reminders["skipped"] = [];
  const byEmail = new Map(members.flatMap((m) => (m.email ? [[m.email.toLowerCase(), m] as const] : [])));

  const wanted = only ? [...new Set(only.map((e) => e.trim().toLowerCase()))] : [...byEmail.keys()];
  for (const to of wanted) {
    const member = byEmail.get(to);
    if (!member) {
      skipped.push({ to, why: "is not on the team list" });
      continue;
    }
    const lines = openTasksOf(project, member.id, origin);
    if (lines.length === 0) {
      skipped.push({ to, why: "has no open tasks" });
      continue;
    }
    messages.push({ to, ...write(member.name, lines, origin) });
  }
  return { week, messages, skipped };
}

function mondayOf(day: Date): string {
  const monday = new Date(day);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

/** Their unfinished tasks: late ones first, then soonest due, undated last. */
function openTasksOf(project: Project, memberId: string, origin: string): Line[] {
  const teamName = new Map(project.teams.map((t) => [t.id, t.name]));
  const lateDays = (t: TaskView) => project.schedule.tasks.get(t.id)?.lateDays ?? 0;
  return project.tasks
    .filter((t) => t.status !== "DONE" && t.assigneeIds.includes(memberId))
    .sort(
      (a, b) =>
        lateDays(b) - lateDays(a) ||
        (a.plannedEnd?.getTime() ?? Infinity) - (b.plannedEnd?.getTime() ?? Infinity) ||
        a.key.localeCompare(b.key, undefined, { numeric: true }),
    )
    .map((t) => {
      const late = lateDays(t);
      const update = project.schedule.tasks.get(t.id)?.needsUpdate;
      const due = t.plannedEnd ? `Due ${formatDay(t.plannedEnd, "d MMM")}` : "No end date";
      return {
        title: t.title,
        url: new URL(`/board?task=${encodeURIComponent(t.id)}`, origin).toString(),
        team: `${teamName.get(t.teamId) ?? "MarsWorks"}, ${t.key}`,
        status: STATUS_LABEL[t.status],
        // No count: the site's includes time spent waiting on another task,
        // which would not match the date here and has no room to be explained.
        when: late > 0 ? `${due}, late` : update?.why === "notStarted" ? needsUpdateLabel(update) : due,
        late: late > 0,
      };
    });
}

function write(name: string, lines: Line[], origin: string): Omit<Reminder, "to"> {
  const count = `${lines.length} open ${lines.length === 1 ? "task" : "tasks"}`;
  const hello = `Hi ${name.trim().split(/\s+/)[0]},`;
  const ask =
    lines.length === 1
      ? `You have ${count} on MarsWorks Mission Control. Please open it and check that its status is right.`
      : `You have ${count} on MarsWorks Mission Control. Please open each one and check that its status is right.`;
  const why = "Sent once a week to everyone with open tasks. If one of these isn't yours, reply and say so.";

  const text = [
    hello,
    "",
    ask,
    "",
    ...lines.flatMap((l) => [l.title, `${l.status}. ${l.when}. ${l.team}`, l.url, ""]),
    why,
  ].join("\n");

  // Email clients ignore stylesheets, so the styles are on the elements.
  const font = "font-family:Archivo,Arial,Helvetica,sans-serif";
  const cell = "padding:12px 0;border-top:1px solid #d9dce1;vertical-align:top";
  const rows = lines
    .map(
      (l) =>
        `<tr><td style="${cell};padding-right:16px">` +
        `<a href="${escape(l.url)}" style="color:#1b1e23;font-size:16px;font-weight:bold;text-decoration:underline">${escape(l.title)}</a>` +
        `<div style="color:#565d68;font-size:14px;margin-top:3px">${escape(l.team)}</div></td>` +
        `<td style="${cell};text-align:right;font-size:14px;color:#1b1e23">${escape(l.status)}` +
        `<div style="margin-top:3px;color:${l.late ? "#b3261e;font-weight:bold" : "#565d68"}">${escape(l.when)}</div></td></tr>`,
    )
    .join("");
  const html =
    `<div style="${font};max-width:600px;margin:0 auto;padding:24px 16px;color:#1b1e23;font-size:16px;line-height:1.45">` +
    `<p style="margin:0 0 12px">${escape(hello)}</p><p style="margin:0 0 20px">${escape(ask)}</p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="${font};width:100%;border-collapse:collapse;line-height:1.35">${rows}</table>` +
    `<p style="margin:24px 0"><a href="${escape(new URL("/board", origin).toString())}" style="display:inline-block;background:#f87624;color:#1b1e23;font-weight:bold;text-decoration:none;padding:11px 18px;border-radius:6px">Open the board</a></p>` +
    `<p style="margin:0;color:#565d68;font-size:14px">${escape(why)}</p></div>`;

  return { subject: `Your MarsWorks tasks this week: ${lines.length} to check`, text, html };
}

function escape(value: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (c) => entities[c]);
}
