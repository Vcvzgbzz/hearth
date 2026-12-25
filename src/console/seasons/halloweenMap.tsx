/**
 * Halloween on the map: now and then a small spider lets itself down on a
 * thread from an idle card, into empty space, and climbs back, at once if its
 * card gets to work or is moved. On the day the smoke's bat crosses too, behind
 * whatever stands in its way. With reduced motion one spider hangs still.
 */
import { getSeason, previewBegan } from "../seasonStore.js";
import { BAT_DOWN, BAT_TONE, BAT_UP } from "./halloweenSmoke.js";
import { behind, dropOf, emptySky, emptyWeb, HALF, moving, stepBat, stepWeb, stillSpider, swayOf, type Spider } from "./haunt.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import { CELL_H, CELL_W } from "./mapView.js";

// Legs drawn in, and legs out while it climbs.
const SPIDER = ["//●\\\\", "/\\●/\\"];

function drawSpider({ g, t, still }: MapFrame, s: Spider, thread: string, tone: string): void {
  const drop = still ? s.len : dropOf(s, t);
  if (drop === null) return;
  const x = s.x + (still ? 0 : swayOf(s, t, drop)), y = s.y + drop;
  g.save();
  // It comes out from behind the card's bottom edge, thread and all.
  g.beginPath();
  g.rect(s.x - HALF, s.y + 1, HALF * 2, drop + HALF);
  g.clip();
  g.fillStyle = thread;
  g.globalAlpha = 0.7;
  for (let up = 9; up < drop + CELL_H; up += 11) g.fillText("|", x + (s.x - x) * Math.min(1, up / Math.max(1, drop)), y - up);
  g.fillStyle = tone;
  g.globalAlpha = 0.95;
  g.fillText(SPIDER[!still && moving(s, t) && (t * 4) % 1 < 0.5 ? 1 : 0]!, x, y);
  g.restore();
}

function haunting(): (frame: MapFrame) => void {
  const web = emptyWeb(), sky = emptySky();
  let hangs: string | undefined;
  let thread = "", wasDark: boolean | null = null;
  return (frame) => {
    const { g, t, view, rects, covers, dark, still } = frame;
    if (dark !== wasDark) { thread = getComputedStyle(document.documentElement).getPropertyValue("--dim").trim() || "#888"; wasDark = dark; }
    const tone = dark ? BAT_TONE.dark : BAT_TONE.light;
    const blocks = [...rects, ...covers];
    if (still) {
      const s = stillSpider(rects, blocks, hangs);
      hangs = s?.key ?? hangs;
      if (s) drawSpider(frame, s, thread, tone);
      return;
    }
    stepWeb(web, rects, blocks, view, t, previewBegan(), Math.random);
    for (const s of web.spiders) drawSpider(frame, s, thread, tone);

    const at = stepBat(sky, getSeason()?.day ?? false, view, blocks, CELL_W, t, previewBegan(), Math.random);
    if (!at) return;
    g.fillStyle = tone;
    g.globalAlpha = 0.9;
    (at.up ? BAT_UP : BAT_DOWN).forEach((row, r) => [...row].forEach((ch, i) => {
      const x = at.x + i * CELL_W, y = at.y + r * CELL_H;
      if (ch !== " " && !behind(x, y, CELL_W, CELL_H, blocks)) g.fillText(ch, x + CELL_W / 2, y + CELL_H / 2);
    }));
  };
}

export const MapHaunting = () => <MapLayer make={haunting} />;
