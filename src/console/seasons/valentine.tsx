/** Valentine's Day: a small heart beside the flame, and hearts let go on the map. */
import type { SeasonArt } from "./index.js";
import { MapHearts } from "./valentineMap.js";

/** At the flame's upper right, clear of its tip, leaning away from it; it rides the flame's flicker. */
function Heart() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 11" width="9" height="8.25" className="pointer-events-none absolute -top-[3px] -right-[5px] rotate-[14deg]">
      <path d="M6 10.4 C2.4 7.6 0.6 5.7 0.6 3.5 C0.6 1.8 1.9 0.6 3.4 0.6 C4.5 0.6 5.5 1.2 6 2.2 C6.5 1.2 7.5 0.6 8.6 0.6 C10.1 0.6 11.4 1.8 11.4 3.5 C11.4 5.7 9.6 7.6 6 10.4 Z" fill="oklch(0.65 0.22 5)" />
    </svg>
  );
}

export const valentine: SeasonArt = { label: "Valentine's Day", Logo: Heart, Map: MapHearts };
