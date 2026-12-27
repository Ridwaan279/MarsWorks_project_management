/**
 * Turning the names people use into the records they mean. Used for what an
 * AI app sends and for new-task links, where a wrong guess gives someone
 * else's work to the wrong person: anything that could mean two is refused,
 * with the choices, rather than picked.
 */
import { shortNames } from "@/lib/names";
import { normaliseForSearch } from "@/lib/search";

export type Match<T> = { ok: true; value: T } | { ok: false; options: T[] };

const words = (text: string) => normaliseForSearch(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/**
 * Whoever a name means: their full name, or any of it that is theirs alone
 * ("Ridwaan", "Jack S"). With no match, no options; with several, all of them.
 */
export function matchPerson<P extends { id: string; name: string }>(text: string, people: readonly P[]): Match<P> {
  const asked = words(text);
  if (asked.length === 0) return { ok: false, options: [] };
  const joined = asked.join(" ");
  const pick = (found: P[]): Match<P> | null =>
    found.length === 1 ? { ok: true, value: found[0] } : found.length > 1 ? { ok: false, options: found } : null;

  const short = shortNames(people);
  return (
    pick(people.filter((p) => words(p.name).join(" ") === joined)) ??
    pick(people.filter((p) => words(short.get(p.id) ?? "").join(" ") === joined)) ??
    // Every word given is one of theirs, in order; the last may be cut short.
    pick(
      people.filter((p) => {
        const theirs = words(p.name);
        let at = 0;
        return asked.every((word, i) => {
          const last = i === asked.length - 1 && i > 0;
          const found = theirs.findIndex((t, j) => j >= at && (last ? t.startsWith(word) : t === word));
          at = found + 1;
          return found >= 0;
        });
      }),
    ) ?? { ok: false, options: [] }
  );
}

/** A sub-team, milestone or workstream, by name, code, or part of a name. */
export function matchNamed<N extends { name: string; key?: string | null; code?: string | null }>(
  text: string,
  things: readonly N[],
): Match<N> {
  const asked = words(text).join(" ");
  if (!asked) return { ok: false, options: [] };
  const name = (thing: N) => words(thing.name).join(" ");
  const steps: ((thing: N) => boolean)[] = [
    (t) => name(t) === asked || [t.key, t.code].some((c) => c && words(c).join(" ") === asked),
    (t) => [t.code, t.name].filter(Boolean).flatMap((v) => words(v!)).join(" ") === asked,
    (t) => ` ${name(t)}`.includes(` ${asked}`),
  ];
  for (const step of steps) {
    const found = things.filter(step);
    if (found.length === 1) return { ok: true, value: found[0] };
    if (found.length > 1) return { ok: false, options: found };
  }
  return { ok: false, options: [] };
}
