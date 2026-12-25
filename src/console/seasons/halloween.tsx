/** Halloween: a witch's hat on the flame, and a spider on the map. */
import { MapHaunting } from "./halloweenMap.js";
import type { SeasonArt } from "./index.js";

/** Sits tilted on the flame's tip, its own tip flopped over to the low side, and rides the flame's flicker. */
function Hat() {
  return (
    <svg aria-hidden="true" viewBox="0 0 14 11" width="14" height="11" className="pointer-events-none absolute -top-[5px] -left-[2px] -rotate-[20deg]">
      {/* Dark on either page; the lighter edge holds it against the dark one. */}
      <g fill="oklch(0.36 0.07 300)" stroke="oklch(0.62 0.07 300)" strokeWidth="0.5" strokeLinejoin="round">
        <path d="M3.6 8.4 C4.4 5.6 4.8 3 3.4 1.6 C2.6 0.9 1.4 1.2 0.7 2.4 C1.4 0.6 3.4 -0.1 5.4 0.7 C8 1.8 9.4 5 10.2 8.4 Z" />
        <ellipse cx="7" cy="9" rx="6.5" ry="1.5" />
      </g>
      <path d="M3.7 8 L4.2 6.3 C6 6.9 8 6.9 9.7 6.3 L10.1 8 C8 8.7 5.8 8.7 3.7 8 Z" fill="var(--warn)" />
    </svg>
  );
}

export const halloween: SeasonArt = { label: "Halloween", Logo: Hat, Map: MapHaunting };
