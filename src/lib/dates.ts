import { format } from "date-fns";

/**
 * A planned date in words, the same for everyone wherever they are. Dates are
 * stored as midnight UTC, which date-fns on its own would show as the day
 * before to anyone west of London.
 */
export function formatDay(date: Date | string, pattern: string): string {
  const d = new Date(date);
  return format(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), pattern);
}

/** The years a plan can sensibly fall in. 2206 is a typo, and a timeline
 *  that long stops the browser of everyone who opens it. */
const FIRST_DAY = "2020-01-01";
const LAST_DAY = "2040-12-31";
export const isPlausibleDay = (day: string) => day >= FIRST_DAY && day <= LAST_DAY;
