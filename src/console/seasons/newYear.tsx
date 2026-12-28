/** New Year's: a party hat on the flame, and fireworks on the map. */
import type { SeasonArt } from "./index.js";
import { NewYearMap } from "./newYearMap.js";

/** A striped cone, tilted on the flame's tip with a pom at its own, riding the flame's flicker. */
function PartyHat() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" className="pointer-events-none absolute -top-[6px] -left-[1px] -rotate-[22deg]">
      <path d="M6 2 L10 11 Q6 12.2 2 11 Z" fill="var(--ok)" />
      <path d="M4.67 5 L7.33 5 L8.2 7 L3.8 7 Z M2.9 9 L9.1 9 L10 11 Q6 12.2 2 11 Z" fill="oklch(0.93 0.09 95)" />
      <circle cx="6" cy="1.9" r="1.6" fill="var(--warn)" />
    </svg>
  );
}

export const newYear: SeasonArt = { label: "New Year's", Logo: PartyHat, Map: NewYearMap };
