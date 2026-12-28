/** Christmas: a Santa hat on the flame, and snow on the map. */
import { MapSnow } from "./christmasMap.js";
import type { SeasonArt } from "./index.js";

// The trim is white on either page; its outline holds it against the light one.
const TRIM = { fill: "oklch(0.97 0.004 75)", stroke: "var(--border)", strokeWidth: 0.5 };

/** Sits tilted on the flame's tip, its own tip flopped over to the low side, and rides the flame's flicker. */
function Hat() {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 10" width="12" height="10" className="pointer-events-none absolute -top-[4px] -left-[1px] -rotate-[22deg]">
      <g transform="translate(12 0) scale(-1 1)">
        <path d="M2.2 8 C2.6 4.6 4.6 2.2 7.4 1.6 C9.4 1.2 10.6 2.2 10.9 3.6 C9.6 3.2 8.6 3.6 8.4 4.6 L9.6 8 Z" fill="var(--bad)" />
        <rect x="1.2" y="7.2" width="9.4" height="2.2" rx="1.1" {...TRIM} />
        <circle cx="10.9" cy="3.9" r="1.2" {...TRIM} />
      </g>
    </svg>
  );
}

export const christmas: SeasonArt = { label: "Christmas", Logo: Hat, Map: MapSnow };
