/**
 * What this browser shows of the holidays: its stored choice, as far as the
 * operator allows it, and the season showing now, checked again at each local
 * midnight, when the tab comes back into view, and when another tab changes
 * the choice; and the moments the day began and a preview came up, if they did
 * while the page was open. A browser that will not store anything gets the
 * calendar's answer. Nothing shows until the node has said what it keeps.
 */
import { useSyncExternalStore } from "react";

import { choiceOf, held, SEASON_KEY, seasonOn, showing, storedOf, untilMidnight, type Choice, type Season } from "./season.js";

const read = (): Choice => {
  try { return choiceOf(localStorage.getItem(SEASON_KEY)); } catch { return "auto"; }
};

// The holidays the operator keeps, and the browser's choice as stored; `choice` is what of it counts.
let kept: readonly string[] = [];
let asked: Choice = read();
let choice: Choice = held(asked, kept);
let season: Season | null = null;
/** The calendar's answer among those kept, and among them all: a day begins whoever keeps it. */
let today: Season | null = null, sky: Season | null = seasonOn(new Date());
const listeners = new Set<() => void>();

/** Seconds on the page's own clock, the one its frames are timed by. */
const clock = () => performance.now() / 1000;
const NEVER = -1e6;
// When the calendar's day began, when a preview was picked, and when the one that shows came up, which
// one held since before the page opened does unpicked. Kept apart, so that ending one begins nothing.
// `fresh`: a preview no smoke has shown yet.
let began = NEVER, picked = NEVER, previewed = NEVER, fresh = false;

const same = (a: Season | null, b: Season | null) => a?.holiday === b?.holiday && a?.day === b?.day;

/**
 * Works out what shows now; listeners hear of it only when something they can read has changed.
 * `again`: the choice was made here just now, so it counts even if it is the one already held.
 */
function check(next: Choice = asked, again = false): void {
  const now = new Date(), at = clock();
  const c = held(next, kept), s = showing(next, now, kept), cal = seasonOn(now, kept), all = seasonOn(now);
  const changed = c !== choice || !same(s, season) || !same(cal, today);
  const picks = again || storedOf(next) !== storedOf(asked);
  if (picks) picked = typeof c !== "string" ? at : NEVER;
  if (picks || storedOf(c) !== storedOf(choice)) {
    fresh = typeof c !== "string";
    previewed = fresh ? at : NEVER;
  }
  if (all?.day && !same(all, sky)) began = at;
  asked = next;
  choice = c;
  sky = all;
  if (!same(s, season)) season = s;
  if (!same(cal, today)) today = cal;
  if (changed) for (const fn of [...listeners]) fn();
}

/** The node has said which holidays its operator keeps. */
export function keepHolidays(names: readonly string[]): void {
  if (names.join() === kept.join()) return;
  kept = names;
  check();
}

let watching = false;
function watch(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  const tick = () => { check(); setTimeout(tick, untilMidnight(new Date())); };
  setTimeout(tick, untilMidnight(new Date()));
  // A sleeping machine fires its timer late, so a tab coming back into view checks for itself.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  addEventListener("focus", () => check());
  addEventListener("storage", (e) => { if (e.key === SEASON_KEY || e.key === null) check(read()); });
}

/** The choice that counts: a held preview of a holiday the operator has dropped is automatic. */
export function getChoice(): Choice { return choice; }

export function setChoice(next: Choice): void {
  try {
    const text = storedOf(next);
    if (text === null) localStorage.removeItem(SEASON_KEY); else localStorage.setItem(SEASON_KEY, text);
  } catch { /* per-browser nicety only */ }
  check(next, true);
}

/** What is showing now; the same object until it changes. */
export function getSeason(): Season | null { return season; }

/** The calendar's own answer for today among the holidays kept, whatever the choice. */
export function getToday(): Season | null { return today; }

/**
 * When the day that shows began while the page was open, in seconds on the page's clock: at
 * midnight, or when a preview of it was picked and had come up. Far in the past if it did not.
 */
export function dayBegan(): number {
  if (!season?.day) return NEVER;
  return typeof choice === "string" ? began : picked;
}

/**
 * When the preview that shows came up on this page, in the same seconds: when it was picked, here or
 * in another tab, or when the page opened with it held. Far in the past when no preview shows.
 */
export function previewBegan(): number { return previewed; }

/** A smoke has what shows up at `t`: a preview come up since counts from here, not from while it compiled. */
export function seasonShown(t: number): void {
  if (!fresh) return;
  fresh = false;
  if (picked === previewed) picked = t;
  previewed = t;
}

/** `fn` runs after the choice or what shows changes. Returns the unsubscribe. */
export function subscribeSeason(fn: () => void): () => void {
  watch();
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useSeason(): Season | null { return useSyncExternalStore(subscribeSeason, getSeason); }
export function useChoice(): Choice { return useSyncExternalStore(subscribeSeason, getChoice); }
export function useToday(): Season | null { return useSyncExternalStore(subscribeSeason, getToday); }
