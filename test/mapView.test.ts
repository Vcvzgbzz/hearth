/**
 * Where things stand on the Topology map, whatever it is panned and zoomed to:
 * a card where it is now, what is in it with it, and what is only text apart
 * from what a thing can land on.
 */
import assert from "node:assert/strict";

import { around, drawnIn, placed, viewOf, within, type Mark } from "../src/console/seasons/mapView.js";

// --- the view is the part of the map on screen ------------------------------------------
{
  assert.deepEqual(viewOf({ x: 0, y: 0, zoom: 1 }, 1200, 800), { x: 0, y: 0, w: 1200, h: 800 });
  assert.deepEqual(viewOf({ x: -300, y: 100, zoom: 0.5 }, 1200, 800), { x: 600, y: -200, w: 2400, h: 1600 });
  assert.deepEqual(viewOf({ x: 100, y: 50, zoom: 2 }, 1200, 800), { x: -50, y: -25, w: 600, h: 400 });
}

// --- a box on screen comes back to the map's units, from its node's corner ----------------
for (const zoom of [0.37, 0.5, 0.8, 1, 1.3, 2]) {
  // A node that stands at (400, 150) on the map, with a chip 12 in and 40 down, on a panned map.
  const pan = { x: 33.4, y: -71.2 }, screen = (x: number, y: number, w: number, h: number) =>
    ({ left: Math.fround(x * zoom + pan.x), top: Math.fround(y * zoom + pan.y), width: Math.fround(w * zoom), height: Math.fround(h * zoom) });
  const part = within(screen(412, 190, 200, 32), screen(400, 150, 300, 120), zoom);
  // Exactly: a card is a whole number of columns wide at every zoom, or its cap would come and go with it.
  assert.deepEqual(part, { x: 12, y: 40, w: 200, h: 32 }, `at ${zoom}`);
}

// --- what is marked stands where its node is now, chips included, without being measured again --
{
  const marks: Mark[] = [
    { node: "backend:a", key: "backend:a", part: { x: 0, y: 0, w: 200, h: 64 }, busy: false },
    { node: "resource:gpu0", key: "resource:gpu0/b", part: { x: 12, y: 34, w: 100, h: 32 }, busy: true },
    { node: "resource:gpu0", key: "", part: { x: 0, y: 0, w: 230, h: 25 }, busy: null },
  ];
  const at: Record<string, { x: number; y: number }> = { "backend:a": { x: 10, y: 20 }, "resource:gpu0": { x: 500, y: 300 } };
  assert.deepEqual(placed(marks, (id) => at[id]), {
    rects: [
      { key: "backend:a", x: 10, y: 20, w: 200, h: 64, busy: false },
      { key: "resource:gpu0/b", x: 512, y: 334, w: 100, h: 32, busy: true },
    ],
    covers: [{ x: 500, y: 300, w: 230, h: 25 }],
  });
  at["resource:gpu0"] = { x: 520, y: 290 };
  const { rects, covers } = placed(marks, (id) => at[id]);
  assert.deepEqual([rects[1]!.x, rects[1]!.y, covers[0]!.x, covers[0]!.y], [532, 324, 520, 290], "a dragged box carries its chips and its title");
  delete at["resource:gpu0"];
  assert.deepEqual(placed(marks, (id) => at[id]), { rects: [{ key: "backend:a", x: 10, y: 20, w: 200, h: 64, busy: false }], covers: [] }, "a node that is gone takes what was on it along");
}

// --- a title is as large as what is drawn in it, not as the row it stands in -----------------
{
  const row = { left: 100, top: 50, width: 230, height: 25 };
  const icon = { left: 112, top: 60, width: 13, height: 13 }, name = { left: 133, top: 58, width: 30, height: 17 }, sub = { left: 171, top: 58, width: 60, height: 17 };
  assert.deepEqual(drawnIn([icon, name, sub], row), { left: 112, top: 58, width: 119, height: 17 }, "one box around its icon and its words");
  assert.deepEqual(drawnIn([icon, name, { left: 171, top: 66, width: 0, height: 0 }], row), { left: 112, top: 58, width: 51, height: 17 }, "a part with nothing in it adds nothing");
  assert.deepEqual(drawnIn([{ left: 110, top: 56, width: 400, height: 15 }], row), { left: 110, top: 56, width: 220, height: 15 }, "a line that is cut short ends where it is cut");
  assert.equal(drawnIn([], row), null, "a title with nothing in it covers nothing");
  assert.equal(drawnIn([{ left: 110, top: 56, width: 0, height: 15 }], row), null);
}

// --- room around a box, for what is drawn by its middle but is not a point ------------------
{
  assert.deepEqual(around({ x: 10, y: 20, w: 30, h: 40 }, 5), { x: 5, y: 15, w: 40, h: 50 });
}

console.log("mapView: ok");
