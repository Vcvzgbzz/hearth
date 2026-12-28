/** Easter: a pair of bunny ears on the flame, and eggs hidden on the map. */
import { MapEggs } from "./easterMap.js";
import type { SeasonArt } from "./index.js";

// Pale on either page; the outline holds them against the light one.
const FUR = { fill: "oklch(0.96 0.008 20)", stroke: "color-mix(in oklab, var(--dim) 70%, transparent)", strokeWidth: 0.6 };
const INNER = "oklch(0.78 0.1 5)";

/** Two ears rising from the flame's tip, the right one flopped over halfway up; they ride the flame's flicker. */
function Ears() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 14" width="16" height="14" className="pointer-events-none absolute -top-[9px] left-0">
      <path d="M6.6 13 C4.2 10.4 2.6 5.6 3.6 2 C4 0.6 5.4 0.6 6 2 C7.4 5 7.8 9.4 7.6 13 Z" {...FUR} />
      <path d="M6.5 11 C5 8.6 4.1 5.4 4.7 2.8 C5.8 4.8 6.5 8 6.5 11 Z" fill={INNER} />
      <path d="M8 13 C7.8 9.4 8.4 5.4 10.2 3.4 C11.8 1.8 14.2 3 14.9 5.6 C15.3 7.2 14.4 8.4 13.4 7.8 C12.4 7.2 12 6.6 11.2 7 C10.2 8 9.6 10.6 9.2 13 Z" {...FUR} />
      <path d="M11.2 4.4 C12.4 3.6 13.8 4.6 14.1 6.8 C13.2 6.2 12.4 5.4 11.2 5.8 C10.4 6.2 9.6 7.8 9.2 9.6 C9.2 7.4 9.9 5.4 11.2 4.4 Z" fill={INNER} />
    </svg>
  );
}

export const easter: SeasonArt = { label: "Easter", Logo: Ears, Map: MapEggs };
