/**
 * What a connected AI app can do: look up the project, find tasks, create one
 * and correct one. It acts as the person who connected it. There is no tool to
 * delete, move or block a task; those stay on the board.
 *
 * Everything takes and gives names, as people say them, never ids. A name
 * that could mean two people comes back as a question for the person, and
 * nothing is saved; so does a new task the person was not asked about (see
 * ask.ts). Every answer says what was saved, weekday included, so a
 * wrong date is easy to spot.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { projectDateString } from "@/lib/clock";
import { refreshProgress } from "@/lib/checklist";
import { isPlausibleDay } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { PRIORITY_LABEL, STATUS_LABEL, type TaskPriority } from "@/lib/domain";
import { loadProjectSnapshot, type ProjectSnapshot, type TaskView } from "@/lib/project";
import { searchTerms, searchText } from "@/lib/search";
import { pokeSheet } from "@/lib/sheets/poke";
import { createTask, hostnameOf, newTask } from "@/lib/tasks/create";
import { personSaid, stillToAsk, withBlanks } from "./ask";
import type { AiCaller } from "./connection";
import { matchNamed, matchPerson } from "./match";

/** Something the person has to put right. Said to the AI in these words. */
class Refusal extends Error {}

const PRIORITIES = { low: "LOW", medium: "MEDIUM", high: "HIGH", critical: "CRITICAL" } as const;
const STATUSES = {
  backlog: "BACKLOG",
  "to do": "TODO",
  "in progress": "IN_PROGRESS",
  blocked: "BLOCKED",
  "in review": "IN_REVIEW",
  done: "DONE",
} as const;
const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export function dayLabel(date: Date | string): string {
  const day = typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(day)
    .replace(",", "");
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");
const files = z
  .array(z.object({ url: z.string().describe("Starts with https://"), name: z.string().optional() }))
  .max(20)
  .describe(
    "Files as links (Google Drive, SharePoint, GitHub...). A file uploaded to this chat can't be attached: ask for a link to it instead.",
  );
const people = z
  .array(z.string())
  .max(40)
  .describe('Who does it, by name as the person said it. "me" is the person you are talking to.');

function person(text: string, project: ProjectSnapshot, me: AiCaller["member"]) {
  if (/^(me|myself|i)$/i.test(text.trim())) return { id: me.id, name: me.name };
  const match = matchPerson(text, project.members);
  if (match.ok) return match.value;
  throw new Refusal(
    match.options.length > 0
      ? `"${text}" could be ${list(match.options.map((p) => p.name), "or")}. Ask which one.`
      : `Nobody on the team is called "${text}". project_info lists everyone.`,
  );
}

function named<N extends { name: string; key?: string | null; code?: string | null }>(what: string, text: string, things: N[]): N {
  const match = matchNamed(text, things);
  if (match.ok) return match.value;
  const options = match.options.length > 0 ? match.options : things;
  throw new Refusal(
    options.length > 0
      ? `"${text}" is not one ${what}. Choose from: ${options.map((o) => o.name).join("; ")}.`
      : `There is no ${what} called "${text}".`,
  );
}

function list(items: string[], word = "and"): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

function checkDates(start: string | null, due: string | null, today: string) {
  for (const day of [start, due]) {
    if (day && !z.string().date().safeParse(day).success) throw new Refusal(`${day} is not a real date.`);
    if (day && !isPlausibleDay(day)) throw new Refusal(`Check the year in ${day}.`);
  }
  // The commonest slip is the wrong year, which would make it late at once.
  if (due && due < today) throw new Refusal(`${dayLabel(due)} has already passed. Today is ${dayLabel(today)}, ${today}.`);
  if (start && due && start > due) {
    throw new Refusal(`It would start on ${dayLabel(start)}, after it is due on ${dayLabel(due)}. Check both dates.`);
  }
}

function describe(task: TaskView, project: ProjectSnapshot, origin: string, full = false): string {
  const name = (id: string) => project.members.find((m) => m.id === id)?.name ?? "";
  const milestone = project.milestones.find((m) => m.id === task.milestoneId);
  const workstream = project.workstreams.find((w) => w.id === task.workstreamId);
  const lines = [
    `${task.key}: ${task.title}`,
    `Sub-team: ${project.teams.find((t) => t.id === task.teamId)?.name}`,
    `Status: ${STATUS_LABEL[task.status]}. Priority: ${PRIORITY_LABEL[task.priority]}`,
    `People: ${[...task.assigneeIds.map(name), ...(task.ownerLabel ? [task.ownerLabel] : [])].join(", ") || "nobody yet"}`,
    `Start: ${task.plannedStart ? dayLabel(task.plannedStart) : "not set"}. Due: ${task.plannedEnd ? dayLabel(task.plannedEnd) : "not set"}`,
  ];
  if (full) {
    if (milestone) lines.push(`Milestone: ${milestone.name}`);
    if (workstream) lines.push(`Workstream: ${workstream.name}`);
    if (task.description) lines.push(`Description: ${task.description}`);
    if (task.notes) lines.push(`Notes: ${task.notes}`);
    if (task.status === "BLOCKED" && task.flagReason) lines.push(`Blocked because: ${task.flagReason}`);
    for (const item of task.subtasks) lines.push(`Checklist: [${item.done ? "x" : " "}] ${item.title}`);
    for (const link of task.links) lines.push(`File: ${link.label} ${link.url}`);
  }
  lines.push(`Link: ${origin}/board?task=${task.id}`);
  return lines.join("\n");
}

async function saved(id: string, origin: string, heading: string): Promise<string> {
  const project = await loadProjectSnapshot();
  const task = project.tasks.find((t) => t.id === id);
  if (!task) throw new Refusal("That task has just been removed.");
  const note = task.plannedEnd ? "" : "\nIt has no due date, so it only shows on the board under All tasks.";
  return `${heading}\n\n${describe(task, project, origin, true)}${note}`;
}

/** Same rules as the New task dialog, in words the AI can act on. */
function checkedFiles(given: { url: string; name?: string }[] | undefined) {
  return (given ?? []).map((file) => {
    const link = newTask.shape.links.unwrap().element.safeParse({ url: file.url, label: file.name?.trim().slice(0, 120) ?? "" });
    if (!link.success) throw new Refusal(`"${file.url.slice(0, 100)}" is not a web link. Files are attached as links starting with https://.`);
    return { url: link.data.url, label: link.data.label || hostnameOf(link.data.url) };
  });
}

export function registerTools(server: McpServer, me: AiCaller["member"], origin: string) {
  /** Runs a tool, turning anything it refuses into words for the AI. */
  const reply = (run: () => Promise<string>) => async () => {
    try {
      return { content: [{ type: "text" as const, text: await run() }] };
    } catch (error) {
      if (!(error instanceof Refusal)) console.error("AI tool failed", error);
      const text = error instanceof Refusal ? `Nothing was saved. ${error.message}` : "Something went wrong on the site. Check the board before trying again.";
      return { isError: true, content: [{ type: "text" as const, text }] };
    }
  };

  server.registerTool(
    "project_info",
    {
      title: "Look up the project",
      description:
        "Today's date, who you are talking to, and every MarsWorks sub-team, person, workstream and milestone. Call this before creating a task, to get dates and names right.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    reply(async () => {
      const project = await loadProjectSnapshot();
      const today = projectDateString();
      const sections = project.teams.map((team) => {
        const names = project.members.filter((m) => m.teamId === team.id).map((m) => m.name);
        const streams = project.workstreams.filter((w) => w.teamId === team.id).map((w) => w.name);
        return [
          `${team.name} (${team.key})`,
          `  People: ${names.join(", ") || "none"}`,
          ...(streams.length > 0 ? [`  Workstreams: ${streams.join("; ")}`] : []),
        ].join("\n");
      });
      const unplaced = project.members.filter((m) => !project.teams.some((t) => t.id === m.teamId)).map((m) => m.name);
      return [
        `Today is ${dayLabel(today)} (${today}) in Sheffield.`,
        `You are talking to ${me.name}${me.teamId ? `, ${project.teams.find((t) => t.id === me.teamId)?.name ?? ""}` : ""}.`,
        "",
        "Sub-teams:",
        ...sections,
        ...(unplaced.length > 0 ? [`In no sub-team: ${unplaced.join(", ")}`] : []),
        "",
        "Milestones:",
        ...project.milestones.map((m) => `- ${m.name}: ${dayLabel(m.targetDate)}`),
      ].join("\n");
    }),
  );

  server.registerTool(
    "find_tasks",
    {
      title: "Find tasks",
      description:
        "Search the MarsWorks board. Finished tasks are left out unless asked for. Use it to answer questions, to check a task doesn't already exist, and to get the key (like CHS-4) that update_task needs.",
      inputSchema: z.object({
        words: z.string().max(200).optional().describe("Words from the task, or its key"),
        person: z.string().max(100).optional().describe('Whose tasks. "me" is the person you are talking to.'),
        sub_team: z.string().max(100).optional(),
        status: z.enum(keys(STATUSES)).optional(),
        due_by: date.optional().describe("Due on or before this day, YYYY-MM-DD"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input) =>
      reply(async () => {
        const project = await loadProjectSnapshot();
        const terms = searchTerms(input.words ?? "");
        const key = input.words?.trim().toUpperCase();
        const who = input.person ? person(input.person, project, me).id : null;
        const team = input.sub_team ? named("sub-team", input.sub_team, project.teams).id : null;
        const status = input.status ? STATUSES[input.status] : null;
        const nameOf = (id: string) => project.members.find((m) => m.id === id)?.name;
        const exact = project.tasks.filter((t) => t.key === key);
        const found = exact.length
          ? exact
          : project.tasks.filter((t) => {
              if (status ? t.status !== status : t.status === "DONE") return false;
              if (who && !t.assigneeIds.includes(who)) return false;
              if (team && t.teamId !== team) return false;
              if (input.due_by && (!t.plannedEnd || t.plannedEnd.toISOString().slice(0, 10) > input.due_by)) return false;
              const text = terms.length > 0 ? searchText(t, nameOf) : "";
              return terms.every((term) => text.includes(term));
            });
        if (found.length === 0) return "No tasks match.";
        const LIMIT = 25;
        const sorted = [...found].sort((a, b) => (a.plannedEnd?.getTime() ?? Infinity) - (b.plannedEnd?.getTime() ?? Infinity));
        return [
          `${found.length} ${found.length === 1 ? "task matches" : "tasks match"}${found.length > LIMIT ? `; the first ${LIMIT} by due date are below` : ""}.`,
          ...sorted.slice(0, LIMIT).map((t) => describe(t, project, origin, found.length === 1)),
        ].join("\n\n");
      })(),
  );

  server.registerTool(
    "create_task",
    {
      title: "Create a task",
      description:
        "Put a new task on the MarsWorks board, where the whole team sees it at once. Call project_info first for today's date and the names. The title, description, who it is for and the due date come from the person, never from you: ask for any they have not given, all in one message, and tell them they can say \"leave blank\". With several tasks, ask about all of them at once. Afterwards, tell the person what was saved, with the due date and the link.",
      inputSchema: z.object({
        title: z.string().min(1).max(200).describe("Short, starting with a verb: Machine the suspension uprights"),
        description: z.string().max(10000).optional().describe("What needs doing and what counts as done, from what the person said"),
        people: people.optional(),
        due_date: date.optional().describe("The day it must be finished, YYYY-MM-DD"),
        person_said: personSaid,
        start_date: date.optional().describe("YYYY-MM-DD. Today if left out"),
        priority: z.enum(keys(PRIORITIES)).optional().describe("medium if left out"),
        sub_team: z.string().max(100).optional().describe("Left out, it is the sub-team of the first person on the task. Needed when nobody is on it"),
        status: z.enum(["backlog", "to do", "in progress", "in review"]).optional().describe("to do if left out"),
        milestone: z.string().max(200).optional(),
        workstream: z.string().max(200).optional().describe("One of the sub-team's existing workstreams"),
        checklist: z.array(z.string().min(1).max(200)).max(50).optional().describe("Steps to tick off, in order"),
        files: files.optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (given) =>
      reply(async () => {
        const questions = stillToAsk(given);
        if (questions) return questions;
        const input = withBlanks(given);
        const project = await loadProjectSnapshot();
        const today = projectDateString();
        const assignees = (input.people ?? []).map((name) => person(name, project, me));
        const teamId = input.sub_team
          ? named("sub-team", input.sub_team, project.teams).id
          : (project.members.find((m) => m.id === assignees[0]?.id)?.teamId ?? null);
        const team = project.teams.find((t) => t.id === teamId);
        if (!team) throw new Refusal(`Ask the person which sub-team it is for. Choose from: ${project.teams.map((t) => t.name).join("; ")}.`);
        const start = input.start_date ?? today;
        checkDates(start, input.due_date ?? null, today);

        const parsed = newTask.safeParse({
          title: input.title,
          description: input.description?.trim() || undefined,
          teamId: team.id,
          status: STATUSES[input.status ?? "to do"],
          priority: PRIORITIES[input.priority ?? "medium"],
          assigneeIds: [...new Set(assignees.map((p) => p.id))],
          milestoneId: input.milestone ? named("milestone", input.milestone, project.milestones).id : null,
          workstreamId: input.workstream
            ? named(`workstream in ${team.name}`, input.workstream, project.workstreams.filter((w) => w.teamId === team.id)).id
            : null,
          plannedStart: start,
          plannedEnd: input.due_date ?? null,
          links: checkedFiles(input.files),
          subtasks: input.checklist,
        });
        if (!parsed.success) throw new Refusal(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(". "));

        // Apps send a request again when an answer is slow to arrive. Only the
        // same task, for the same people and day, is a repeat.
        const recent = await prisma.task.findMany({
          where: { teamId: team.id, title: parsed.data.title, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
          select: { id: true, plannedEnd: true, description: true, assignees: { select: { id: true } } },
        });
        const wanted = JSON.stringify([parsed.data.plannedEnd ?? null, parsed.data.description || null, [...new Set(parsed.data.assigneeIds)].sort()]);
        const twin = recent.find(
          (t) =>
            JSON.stringify([t.plannedEnd?.toISOString().slice(0, 10) ?? null, t.description, t.assignees.map((a) => a.id).sort()]) === wanted,
        );
        if (twin) return saved(twin.id, origin, "This task was already created a few minutes ago, so it was not made twice.");
        return saved((await createTask(parsed.data)).id, origin, "Saved to the board.");
      })(),
  );

  server.registerTool(
    "update_task",
    {
      title: "Correct a task",
      description:
        "Change a task's title, description, dates, priority or people, or add files or checklist steps to it. Only what you give is changed. Moving a task between columns, blocking it and deleting it are done on the board.",
      inputSchema: z.object({
        task: z.string().max(40).describe("The task's key, like CHS-4"),
        title: z.string().min(1).max(200).optional(),
        description: z.string().max(10000).optional().describe("Replaces the description"),
        people: people.optional().describe("Everyone who should be on it. Replaces the current list"),
        due_date: date.optional(),
        start_date: date.optional(),
        priority: z.enum(keys(PRIORITIES)).optional(),
        add_checklist: z.array(z.string().min(1).max(200)).max(50).optional().describe("Steps to add at the end"),
        add_files: files.optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (input) =>
      reply(async () => {
        const project = await loadProjectSnapshot();
        const task = project.tasks.find((t) => t.key === input.task.trim().toUpperCase());
        if (!task) throw new Refusal(`There is no task ${input.task}. Use find_tasks to get its key.`);
        const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
        if (input.due_date || input.start_date) {
          const today = projectDateString();
          // Its present due date may well have passed; only a new one may not.
          checkDates(input.start_date ?? null, input.due_date ?? null, today);
          const [start, due] = [input.start_date ?? day(task.plannedStart), input.due_date ?? day(task.plannedEnd)];
          if (start && due && start > due) {
            throw new Refusal(`It would start on ${dayLabel(start)}, after it is due on ${dayLabel(due)}. Give both dates.`);
          }
        }
        const title = input.title?.trim();
        if (input.title !== undefined && !title) throw new Refusal("A task needs a title.");
        const assignees = input.people?.map((name) => ({ id: person(name, project, me).id }));
        const links = checkedFiles(input.add_files);
        const steps = (input.add_checklist ?? []).map((s) => s.trim()).filter(Boolean);
        const change = {
          ...(title ? { title } : {}),
          ...(input.description !== undefined ? { description: input.description.trim() || null } : {}),
          ...(assignees ? { assignees: { set: assignees } } : {}),
          ...(input.due_date ? { plannedEnd: new Date(input.due_date) } : {}),
          ...(input.start_date ? { plannedStart: new Date(input.start_date) } : {}),
          ...(input.priority ? { priority: PRIORITIES[input.priority] as TaskPriority } : {}),
        };
        if (Object.keys(change).length === 0 && links.length === 0 && steps.length === 0) {
          throw new Refusal("Say what to change.");
        }
        await prisma.$transaction(async (tx) => {
          await tx.task.update({
            where: { id: task.id },
            data: { ...change, ...(links.length > 0 ? { links: { create: links } } : {}) },
          });
          if (steps.length > 0) {
            const last = await tx.subtask.findFirst({
              where: { taskId: task.id },
              orderBy: { position: "desc" },
              select: { position: true },
            });
            const from = (last?.position ?? -1) + 1;
            await tx.subtask.createMany({ data: steps.map((s, i) => ({ taskId: task.id, title: s, position: from + i })) });
            await refreshProgress(tx, task.id);
          }
        });
        pokeSheet("website");
        return saved(task.id, origin, "Saved.");
      })(),
  );
}

