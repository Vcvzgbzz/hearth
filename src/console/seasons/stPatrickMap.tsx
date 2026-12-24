/**
 * St. Patrick's Day on the map: small clovers grow along the top edge of the
 * idle cards and wilt off the busy ones, so the quiet parts of the network are
 * the green ones; on the day, one now and then has four leaves. With reduced
 * motion they stand whole on whatever is idle.
 */
import { getSeason, previewBegan } from "../seasonStore.js";
import { emptyField, hidden, LUCK_SOON, plantsOf, step, stillPlants, type Plant } from "./clover.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import { CLOVER_TONE } from "./stPatrickSmoke.js";

/** The most clovers drawn at once, however much of the map is on screen. */
const CEILING = 200;
const LEAF = "•", STEM = "|";
// A clover's leaves, each from the top of its stem, in map units: whole, it stands under ten high, so
// it clears the title that a hardware box has ten above its first card.
const THREE = [[-2.2, 0.6], [2.2, 0.6], [0, -2.6]] as const, FOUR = [[-2.2, 0], [2.2, 0], [0, -2.3], [0, 2.3]] as const;
const STEM_H = 4.4;

type Ink = { font: string; dx: number; dy: number; h: number };

/** A glyph placed by its ink rather than its line, `g` drawing from the baseline, so it lands where it is meant to in any font. */
function inkOf(g: CanvasRenderingContext2D, family: string, glyph: string, high: number): Ink {
  const at = (px: number) => { g.font = `${px}px ${family}`; return g.measureText(glyph); };
  const box = at(100), tall = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
  const k = high / (tall || 100);
  return {
    font: `${100 * k}px ${family}`, h: high,
    dx: (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2 * k, dy: (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2 * k,
  };
}

function clover(): (frame: MapFrame) => void {
  const field = emptyField();
  let leaf: Ink | null = null, stem: Ink | null = null;
  let preview = -1e6;
  const draw = (g: CanvasRenderingContext2D, p: Plant, x: number, y: number) => {
    const up = STEM_H * p.stem * (1 - 0.6 * p.wilt), bright = 0.9 * (1 - p.wilt);
    const put = (ink: Ink, glyph: string, px: number, py: number, alpha: number) => {
      if (alpha <= 0) return;
      g.globalAlpha = alpha;
      g.font = ink.font;
      g.fillText(glyph, px + ink.dx, py + ink.dy);
    };
    const topX = x + p.lean * 0.8, topY = y - up - 0.6;
    g.save();
    g.beginPath();
    g.rect(x - 8, y - up - 0.4, 16, up);
    g.clip();
    put(stem!, STEM, x + p.lean * 0.4, y - STEM_H / 2, bright * 0.8);
    g.restore();
    // The fourth leaf comes as the three part to make room for it.
    const [l, r, t, b] = FOUR.map(([fx, fy], i) => {
      const from = THREE[i] ?? [0, 0.6];
      return [from[0] + (fx - from[0]) * p.fourth, from[1] + (fy - from[1]) * p.fourth] as const;
    });
    for (const [part, shown] of [[t!, p.leaf], [l!, p.rest], [r!, p.rest], [b!, p.fourth]] as const) put(leaf!, LEAF, topX + part[0], topY + part[1], bright * shown);
  };
  return ({ g, font, dt, view, rects, covers, dark, still }) => {
    // In a preview the first four-leaf clover comes soon.
    const came = previewBegan();
    if (came > -1e5 && came !== preview) field.next = Math.min(field.next, LUCK_SOON);
    preview = came;
    if (!still) step(field, rects, dt, getSeason()?.day === true, Math.random);
    g.textBaseline = "alphabetic";
    if (!leaf || !stem) { leaf = inkOf(g, font, LEAF, 3.9); stem = inkOf(g, font, STEM, STEM_H + 1); }
    g.fillStyle = dark ? CLOVER_TONE.dark : CLOVER_TONE.light;
    let left = CEILING;
    for (const r of rects) {
      if (r.x > view.x + view.w || r.x + r.w < view.x || r.y < view.y || r.y - 12 > view.y + view.h) continue;
      for (const p of still ? stillPlants(r) : plantsOf(field, r)) {
        if (hidden(r.x + p.x, r.y, rects, covers)) continue;
        if (left-- <= 0) return;
        draw(g, p, r.x + p.x, r.y);
      }
    }
  };
}

export function MapClover() {
  return <MapLayer make={clover} />;
}
