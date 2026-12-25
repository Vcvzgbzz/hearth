/**
 * Thanksgiving on the map: a few leaves swing down behind the cards, and some
 * come to rest on the top edge of one that is idle, a small uneven pile that
 * keeps clear of a title above it. A busy card burns its pile: each leaf
 * catches, glows in the fire's own colours and is gone. With reduced motion
 * there are only the piles, on what is idle.
 */
import { drawable } from "./glyphs.js";
import { behind, BURN, layers, noLeaves, SIT, SPARK, stepLeaves, stillPile, UPON, whereIs } from "./leaves.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import { CELL_W } from "./mapView.js";
import { LEAF, LEAF_PAIRS, LEAF_TONES } from "./thanksgivingSmoke.js";

/** A leaf with its middle at (x, y), each character in its own cell. */
function put(g: CanvasRenderingContext2D, font: string, leaf: string, x: number, y: number): void {
  [...drawable(leaf, LEAF_PAIRS, font)].forEach((ch, c) => { if (ch !== " ") g.fillText(ch, x + (c + 0.5 - leaf.length / 2) * CELL_W, y); });
}

const poseOf = (swing: number) => LEAF.turn[Math.floor(swing / (Math.PI / 4) + 0.5) % 8]!;

function leaves(): (frame: MapFrame) => void {
  const s = noLeaves();
  let page: boolean | null = null, fire = { catching: "", hot: "", dying: "" };
  return ({ g, font, t, dt, view, rects, covers, dark, still }) => {
    // The fire's colours are the page's own, read again when the page turns light or dark.
    if (page !== dark) {
      const css = getComputedStyle(document.documentElement), v = (name: string) => css.getPropertyValue(name).trim();
      fire = { catching: v("--accent"), hot: v("--warn"), dying: v("--bad") };
      page = dark;
    }
    const tone = (i: 0 | 1) => (dark ? LEAF_TONES[i].dark : LEAF_TONES[i].light);
    if (!still) {
      stepLeaves(s, rects, covers, view, dt, Math.random);
      for (const f of s.falling) {
        const at = whereIs(f);
        // One that starts in the open comes up out of nothing; one shed by a card was already there.
        g.globalAlpha = f.from ? 0.75 : 0.75 * Math.min(1, f.age / 1.5);
        g.fillStyle = tone(f.tone);
        put(g, font, poseOf(at.swing), at.x, at.y);
      }
      g.fillStyle = fire.catching;
      for (const p of s.sparks) {
        g.globalAlpha = 1 - p.age / SPARK;
        g.fillText("·", p.x + 3 * Math.sin(p.age * 5), p.y - 24 * p.age);
      }
      // They pass behind the cards: nothing in flight is left over one.
      for (const r of rects) g.clearRect(r.x, r.y, r.w, r.h);
    }
    for (const r of rects) {
      const pile = still ? (r.busy ? [] : stillPile(r.key, r.w, layers(r, covers))) : s.piles.get(r.key) ?? [];
      for (const q of pile) {
        if (behind(r, q.dx, rects)) continue;
        const u = q.burn / BURN;
        g.globalAlpha = q.burn === 0 ? 0.85 : (0.85 + 0.15 * Math.sin(t * 13 + q.dx)) * Math.min(1, (1 - u) * 3);
        g.fillStyle = q.burn === 0 ? tone(q.tone) : u < 0.2 ? fire.catching : u < 0.5 ? fire.hot : u < 0.75 ? fire.catching : fire.dying;
        put(g, font, LEAF.lying[Math.floor(q.lie * LEAF.lying.length)]!, r.x + q.dx, r.y - SIT - q.up * UPON);
      }
    }
    // Nor is anything left over a title.
    for (const c of covers) g.clearRect(c.x, c.y, c.w, c.h);
  };
}

export function MapLeaves() {
  return <MapLayer make={leaves} />;
}
