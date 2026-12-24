/**
 * Fireworks over the Topology map, for any holiday that wants them: now and
 * then a shell climbs from the foot of the view and opens in the empty space
 * between the cards. It is never drawn over a card, a title or any other text,
 * and none goes up where there is no room. With reduced motion there are none.
 */
import type { JSX } from "react";

import { hourOf } from "../season.js";
import { dayBegan, getChoice, getSeason, previewBegan } from "../seasonStore.js";
import { clear, climb, emptySky, RING, RISE, tend, unmarked, type Form, type Pace } from "./burst.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import type { Tone } from "./smokes.js";

/**
 * `tones` are the holiday's two colours; the shell is always the first. A shell opens as a ring, or on
 * the day in one of `dayForms`, drawn for each. A day with a `dayFrom` begins at that local hour, and
 * until then it is like the week.
 */
export type MapShow = Pace & { tones: readonly [Tone, Tone]; dayForms?: readonly Form[]; dayFrom?: number };

/** The layer for a holiday's `Map`. Call it once, outside any component: it remembers when this page marked the day. */
export function mapFireworks({ tones, dayForms = [RING], dayFrom = 0, ...pace }: MapShow): () => JSX.Element {
  const marked = unmarked();
  const make = () => {
    const sky = emptySky();
    return ({ g, t, view, rects, covers, dark, still }: MapFrame) => {
      const boxes = [...rects, ...covers];
      const today = getSeason()?.day === true && hourOf(new Date(), getChoice()) >= dayFrom;
      const now = { t, today, began: dayBegan(), previewed: previewBegan(), still, view, boxes, forms: today ? dayForms : [RING] };
      const up = tend(pace, marked, sky, now, Math.random);
      const ink = tones.map((tone) => (dark ? tone.dark : tone.light));
      const put = (glyph: string, x: number, y: number, bright: number, tone: number) => {
        if (clear(x, y, boxes) <= 0) return;
        g.globalAlpha = Math.min(1, Math.max(0, bright));
        g.fillStyle = ink[tone]!;
        g.fillText(glyph, x, y);
      };
      for (const r of up) {
        const a = t - r.at;
        if (a < RISE) {
          const y = climb(r.from, r.y, a);
          for (let k = 0; k < 3; k++) put("|", r.x, y + k * 13, (0.85 - 0.3 * k) * Math.min(1, a * 4), 0);
        } else {
          for (const s of r.form.sparks(r.lots, a - RISE, r.reach)) put(s.glyph, r.x + s.x, r.y + s.y, s.bright, r.flip ? 1 - s.tone : s.tone);
        }
      }
    };
  };
  return function MapFireworks() { return <MapLayer make={make} />; };
}
