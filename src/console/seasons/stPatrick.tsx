/** St. Patrick's Day: a sprig of clover on the flame, and clover on the map. */
import type { SeasonArt } from "./index.js";
import { MapClover } from "./stPatrickMap.js";

// The dark edge parts the leaves from each other and from the flame, on either page.
const LEAF = { rx: 2.5, ry: 2.3, fill: "oklch(0.66 0.16 148)", stroke: "oklch(0.36 0.09 150)", strokeWidth: 0.6 };

/** Tucked against the flame's side, leaning out, its stem behind the leaves, and rides the flame's flicker. */
function Clover() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" className="pointer-events-none absolute -right-[4px] -bottom-[1px] rotate-[14deg]">
      <path d="M6 6.4 C6.2 8.4 5.6 10 4.4 11.4" fill="none" stroke="oklch(0.55 0.14 148)" strokeWidth="1.2" strokeLinecap="round" />
      <ellipse cx="3.3" cy="6.7" {...LEAF} />
      <ellipse cx="8.7" cy="6.7" {...LEAF} />
      <ellipse cx="6" cy="3.2" {...LEAF} />
    </svg>
  );
}

export const stPatrick: SeasonArt = { label: "St. Patrick's Day", Logo: Clover, Map: MapClover };
