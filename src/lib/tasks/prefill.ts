/**
 * New-task links: /board?new=1&title=...&people=...&due=... opens the New task
 * dialog already filled in, for the person to check and create.
 *
 * It is how an AI app that cannot connect to the site (Gemini on a university
 * account, a free ChatGPT plan) still does the typing: it only has to write
 * a link. Nothing is saved by opening one, so a link from anyone is safe to
 * follow. Read forgivingly, since a model wrote it: what cannot be used is
 * left out and mentioned, never a reason to fail.
 */
import { TASK_PRIORITIES, type TaskPriority } from "@/lib/domain";
import { matchNamed, matchPerson } from "@/lib/ai/match";
import type { ProjectSnapshot } from "@/lib/project";

export interface TaskPrefill {
  title: string;
  description: string;
  teamId: string | null;
  assigneeIds: string[];
  priority: TaskPriority | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  subtasks: string[];
  links: { label: string; url: string }[];
  /** What the link asked for that could not be used, in words. */
  unclear: string[];
}

type Params = Record<string, string | string[] | undefined>;

export function readPrefill(
  params: Params,
  project: Pick<ProjectSnapshot, "members" | "teams">,
  viewerId?: string | null,
): TaskPrefill | null {
  if (params.new === undefined) return null;
  const text = (name: string, max: number) => {
    const value = params[name];
    return ((Array.isArray(value) ? value[0] : value) ?? "").trim().slice(0, max);
  };
  /** Repeated, or in one value separated by |. */
  const many = (name: string, max: number) =>
    [params[name] ?? []].flat().flatMap((v) => v.split("|")).map((v) => v.trim()).filter(Boolean).slice(0, max);
  const unclear: string[] = [];

  const assigneeIds: string[] = [];
  for (const name of many("people", 40).flatMap((v) => v.split(/\s*[,;]\s*/)).filter(Boolean)) {
    const me = /^me$/i.test(name) && project.members.find((m) => m.id === viewerId);
    const match = me ? { ok: true as const, value: me } : matchPerson(name, project.members);
    if (match.ok) {
      if (!assigneeIds.includes(match.value.id)) assigneeIds.push(match.value.id);
    } else if (match.options.length > 0) {
      unclear.push(`"${name.slice(0, 60)}" could be ${match.options.map((m) => m.name).join(" or ")}. Pick them below.`);
    } else {
      unclear.push(`Nobody on the team is called "${name.slice(0, 60)}".`);
    }
  }

  const asked = text("team", 100);
  const team = asked ? matchNamed(asked, project.teams) : null;
  if (team && !team.ok) unclear.push(`There is no sub-team called "${asked}". Pick one below.`);
  const first = project.members.find((m) => m.id === assigneeIds[0])?.teamId;
  const teamId = team?.ok ? team.value.id : (project.teams.find((t) => t.id === first)?.id ?? null);

  const day = (name: string, label: string) => {
    const value = text(name, 40);
    if (!value) return null;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
    if (date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)) return value;
    unclear.push(`The ${label} "${value}" isn't a date. Set it below.`);
    return null;
  };

  const links = many("files", 20).flatMap((url) => {
    if (URL.canParse(url) && /^https?:\/\//i.test(url)) return [{ label: "", url }];
    unclear.push(`"${url.slice(0, 60)}" isn't a web link, so it was left out.`);
    return [];
  });

  return {
    title: text("title", 200),
    description: text("description", 10_000),
    teamId,
    assigneeIds,
    priority: TASK_PRIORITIES.find((p) => p === text("priority", 20).toUpperCase()) ?? null,
    plannedStart: day("start", "start date"),
    plannedEnd: day("due", "due date"),
    subtasks: many("checklist", 50).map((s) => s.slice(0, 200)),
    links,
    unclear,
  };
}

/** What to tell an AI app so it can write these links. */
export function linkInstructions(origin: string, teams: readonly { name: string }[]): string {
  return `Help me add tasks to the MarsWorks project board. You can't open the board yourself. Instead, for each task I describe, give me one link that opens it with the task already filled in. I check it there and create it.

Before you write a link, check that I have told you these four things:
1. The title
2. A quick description of what needs doing
3. Who it is for
4. When it is due
Ask me for every one I haven't told you, all in one message, and wait for my answer. Never fill one in yourself, though you can suggest a title for me to agree to. Remind me that I can say "leave blank" to anything except the title; leave those out of the link. If I describe several tasks, ask about all of them at once.

Start the link with:
${origin}/board?new=1

Then add these, leaving out any I didn't give:
&title= short, starting with a verb
&description= what I said needs doing, tidied up, under 600 characters
&people= names, separated by commas
&due= the date it must be finished, as YYYY-MM-DD
&start= the start date, as YYYY-MM-DD, only if I give one
&team= one of: ${teams.map((t) => t.name).join(", ")}
&priority= low, medium, high or critical
&checklist= steps, separated by |
&files= web links to files, separated by |

Percent-encode every value: a space is %20, & is %26, a new line is %0A. Keep the whole link under 1800 characters.
Before the link, write the due date with its weekday so I can see it is right. Don't say the task has been created: it only exists once I press Create.`;
}
