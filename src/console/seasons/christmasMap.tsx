/**
 * Christmas on the map: snow falls over it and settles on the top edge of the
 * cards and chips, a low uneven cap; what does not settle falls on behind
 * them, and behind the titles; a busy one melts its own, and one that is
 * dragged sheds it. With reduced motion nothing falls and each idle card has a
 * cap that does not move.
 */
import { SNOW_TONE } from "./christmasSmoke.js";
import { bareColumns, columnAt, emptyField, hidden, step, stillCap, xOf } from "./drift.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import { around } from "./mapView.js";

// A cap's column by its height, least first.
const CAP = "▁▂▃";
/** How far a flake's ink reaches from its middle, in units. */
const FLAKE = 5;

function snow(): (frame: MapFrame) => void {
  const field = emptyField();
  return ({ g, t, dt, view, rects, covers, dark, still }) => {
    if (!still) step(field, rects, view, dt, t, Math.random);
    g.fillStyle = dark ? SNOW_TONE.dark : SNOW_TONE.light;
    // A card's text stands in from its edge, a title's does not.
    const text = [...rects, ...covers.map((c) => around(c, FLAKE))];
    for (const f of field.flakes) {
      if (hidden(f, t, text)) continue;
      g.globalAlpha = f.small ? 0.45 : 0.8;
      g.fillText(f.small ? "·" : "*", xOf(f, t), f.y);
    }
    // A cap stands on the edge: its glyphs are drawn from their baseline, in the cell above.
    g.textBaseline = "alphabetic";
    g.globalAlpha = 0.9;
    for (const r of rects) {
      const cap = still ? (r.busy ? null : stillCap(r.key, r.w)) : field.caps.get(r.key);
      if (!cap) continue;
      const bare = bareColumns(r, cap.length, rects);
      cap.forEach((h, col) => { if (h > 0 && bare[col]) g.fillText(CAP[h - 1]!, columnAt(r, cap.length, col), r.y); });
    }
  };
}

export function MapSnow() {
  return <MapLayer make={snow} />;
}
