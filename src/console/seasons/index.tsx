/**
 * The holidays the console dresses for: each one's name and, for some, a small
 * shape on the sidebar's flame and a layer over the Topology map. A holiday with
 * no entry here is on the calendar and shows nothing. What each adds to the
 * smoke is in `smokes.ts`; one listed there is listed here too.
 */
import type { JSX } from "react";

import type { Holiday, Season } from "../season.js";
import { christmas } from "./christmas.js";
import { easter } from "./easter.js";
import { halloween } from "./halloween.js";
import { independence } from "./independence.js";
import { newYear } from "./newYear.js";
import { SMOKES } from "./smokes.js";
import { stPatrick } from "./stPatrick.js";
import { thanksgiving } from "./thanksgiving.js";
import { valentine } from "./valentine.js";

/** `Logo` sits on the sidebar's flame; `Map` is a layer over the Topology map, a child of its ReactFlow. */
export type SeasonArt = { label: string; Logo?: () => JSX.Element; Map?: () => JSX.Element };

export const SEASONS: Partial<Record<Holiday, SeasonArt>> = {
  "new-year": newYear,
  valentine,
  "st-patrick": stPatrick,
  easter,
  independence,
  halloween,
  thanksgiving,
  christmas,
};

/** Whether the console shows anything for this season: a holiday on the calendar may have no art yet. */
export function dressed(season: Season | null): boolean {
  return season !== null && (season.holiday in SEASONS || season.holiday in SMOKES);
}

export function artOf(season: Season | null): SeasonArt | null {
  return (season && SEASONS[season.holiday]) ?? null;
}
