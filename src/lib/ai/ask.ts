/**
 * Making a connected AI app ask, rather than fill the gaps in itself.
 *
 * Left alone, an app makes up a description, or leaves out who a task is for
 * without a word. So create_task wants to know, for each of the four things
 * that matter, whether the person gave it or said to leave it blank, and
 * "not asked yet" is one of the answers it can give. Until none are left
 * nothing is saved, and it is handed the questions to put to the person.
 *
 * The site only hears from the app, never the person, so it cannot prove they
 * were asked. It can make asking the only honest way through.
 */
import { z } from "zod";

const ANSWERS = ["gave it", "leave blank", "not asked yet"] as const;
type Answer = (typeof ANSWERS)[number];

export const personSaid = z
  .object({
    title: z.enum(["gave it", "not asked yet"]).describe("A task always needs a title"),
    description: z.enum(ANSWERS),
    people: z.enum(ANSWERS),
    due_date: z.enum(ANSWERS),
  })
  .describe(
    'What the person told you about each of these, in this chat. "gave it": they said it, or agreed to your suggestion; tidying their words is fine. "leave blank": they told you to. "not asked yet": anything you worked out, assumed or wrote yourself. Answer truthfully: the ones not asked yet come back as questions for them.',
  );

export interface Asked {
  title: string;
  description?: string;
  people?: string[];
  due_date?: string;
  sub_team?: string;
  person_said: z.output<typeof personSaid>;
}

/** What still has to be asked, as words for the app; null when nothing is. */
export function stillToAsk(input: Asked): string | null {
  const said = input.person_said;
  const given = {
    title: Boolean(input.title.trim()),
    description: Boolean(input.description?.trim()),
    people: Boolean(input.people?.some((name) => name.trim())),
    due_date: Boolean(input.due_date),
  };
  // "Gave it" with nothing there is as good as not asked.
  const open = (field: keyof typeof given) =>
    (said[field] as Answer) === "not asked yet" || (said[field] === "gave it" && !given[field]);

  const questions: string[] = [];
  if (open("title")) {
    questions.push(`Title: what should it be called?${given.title ? ` You may suggest "${input.title.trim()}".` : ""}`);
  }
  if (open("description")) questions.push("Description: in a sentence or two, what needs doing?");
  if (open("people")) {
    questions.push(`Assigned to: who is it for?${input.sub_team ? "" : " If nobody yet, which sub-team is it for?"}`);
  }
  if (open("due_date")) questions.push("Due date: when does it need to be finished?");
  if (questions.length === 0) return null;

  return [
    "Not saved yet. Ask the person this now, all in one message, then wait for their reply. Don't answer for them.",
    "",
    ...questions.map((q) => `- ${q}`),
    "",
    open("title")
      ? 'Tell them they can say "leave blank" to anything except the title.'
      : 'Tell them they can say "leave blank" to any of these.',
    "Then call create_task again with their answers and person_said brought up to date.",
  ].join("\n");
}

/** The same task with whatever they wanted blank left out, even if the app filled it in. */
export function withBlanks<T extends Asked>(input: T): T {
  const said = input.person_said;
  return {
    ...input,
    description: said.description === "leave blank" ? undefined : input.description,
    people: said.people === "leave blank" ? undefined : input.people,
    due_date: said.due_date === "leave blank" ? undefined : input.due_date,
  };
}
