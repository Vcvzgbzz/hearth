/**
 * The holidays the console marks, and whose week a date falls in: the six days
 * before a holiday and the day itself, by the date's own local calendar. Pure,
 * so the calendar can be tested without a browser.
 */

import { HOLIDAYS, type Holiday } from "../config/holidays.js";

export { HOLIDAYS, type Holiday };

/** A holiday's week, and whether it is the holiday itself. */
export type Season = { holiday: Holiday; day: boolean };

const FIXED: Partial<Record<Holiday, [number, number]>> = {
  "new-year": [1, 1],
  valentine: [2, 14],
  "st-patrick": [3, 17],
  independence: [7, 4],
  halloween: [10, 31],
  christmas: [12, 25],
};

/** Western Easter Sunday, by the anonymous Gregorian computus. */
function easter(year: number): [number, number] {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return [Math.floor(n / 31), (n % 31) + 1];
}

/** The fourth Thursday of November. */
function thanksgiving(year: number): [number, number] {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  return [11, 1 + ((4 - first + 7) % 7) + 21];
}

/** The holiday's day in `year`, as [month 1-12, day]. */
export function dayOf(holiday: Holiday, year: number): [number, number] {
  return FIXED[holiday] ?? (holiday === "easter" ? easter(year) : thanksgiving(year));
}

const DAY_MS = 86_400_000;

/**
 * Whose week `date` falls in, by its local year, month and day, among the holidays the operator has
 * `kept`. Where two weeks overlap, the holiday whose day comes first shows until that day has passed.
 */
export function seasonOn(date: Date, kept: readonly string[] = HOLIDAYS): Season | null {
  const year = date.getFullYear();
  if (!Number.isFinite(year)) return null;
  // Whole days, counted on the local calendar's own fields, so a clock change cannot shift one.
  const today = Date.UTC(year, date.getMonth(), date.getDate());
  let best: { holiday: Holiday; ahead: number } | null = null;
  for (const holiday of HOLIDAYS) {
    if (!kept.includes(holiday)) continue;
    // A week may start in the December before its day.
    for (const y of [year, year + 1]) {
      const [m, d] = dayOf(holiday, y);
      const ahead = Math.round((Date.UTC(y, m - 1, d) - today) / DAY_MS);
      if (ahead >= 0 && ahead <= 6 && (!best || ahead < best.ahead)) best = { holiday, ahead };
    }
  }
  return best && { holiday: best.holiday, day: best.ahead === 0 };
}

/** What this browser asked for: the calendar's answer, nothing, or one holiday held on as a preview. */
export type Choice = "auto" | "off" | Season;

export const SEASON_KEY = "hearth.season";

/** The stored text as a choice: `off`, `<holiday>` or `<holiday>:day`; anything else is automatic. */
export function choiceOf(stored: string | null | undefined): Choice {
  if (stored === "off") return "off";
  const [name, tail, ...rest] = (stored ?? "").split(":");
  const holiday = HOLIDAYS.find((h) => h === name);
  if (!holiday || rest.length > 0 || (tail !== undefined && tail !== "day")) return "auto";
  return { holiday, day: tail === "day" };
}

/** The text to store for a choice; automatic stores nothing. */
export function storedOf(choice: Choice): string | null {
  if (choice === "auto") return null;
  if (choice === "off") return "off";
  return choice.day ? `${choice.holiday}:day` : choice.holiday;
}

/** The choice as far as the operator allows it: a preview of a holiday that is not `kept` counts as automatic. */
export function held(choice: Choice, kept: readonly string[]): Choice {
  return typeof choice === "string" || kept.includes(choice.holiday) ? choice : "auto";
}

/** What shows on `date`: nothing when off, the preview when one is held, else the calendar's answer. */
export function showing(choice: Choice, date: Date, kept: readonly string[] = HOLIDAYS): Season | null {
  const c = held(choice, kept);
  if (c === "off") return null;
  return c === "auto" ? seasonOn(date, kept) : c;
}

/** Milliseconds from `now` to the next local midnight, never less than a second. */
export function untilMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * The header's switch for a choice, or null when there is nothing to switch: `dressed` is whether
 * today falls in the week of a holiday the console dresses for. A click sets `next`. Ending a
 * preview goes back to automatic, never to off, so it cannot leave the touches off out of sight.
 */
export function switchFor(choice: Choice, dressed: boolean): { state: "on" | "off" | "preview"; next: Choice } | null {
  if (typeof choice !== "string") return { state: "preview", next: "auto" };
  if (!dressed) return null;
  return choice === "off" ? { state: "off", next: "auto" } : { state: "on", next: "off" };
}

/**
 * The local hour a holiday's effect goes by, 0 to 24 with its fraction. While a holiday is held on
 * as a preview it is always evening, so an effect kept for the evening can be looked at any time.
 */
export function hourOf(now: Date, choice: Choice): number {
  if (typeof choice !== "string") return 21;
  const h = now.getHours() + now.getMinutes() / 60 + (now.getSeconds() + now.getMilliseconds() / 1000) / 3600;
  return Number.isFinite(h) ? h : 12;
}
