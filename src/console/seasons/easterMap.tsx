/**
 * Easter on the map: a few painted eggs hidden about its cards, on a top edge,
 * behind a corner, in a tuft of grass, and a few more on the day. They do not
 * move but with their card.
 */
import { getSeason } from "../seasonStore.js";
import { DOTTED, EASTER_TONES, EGG, EGG_INK } from "./easterSmoke.js";
import { clear, EGG_H, EGG_W, footOf, hunt, type Egg } from "./eggs.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import type { Rect } from "./mapView.js";

// The smoke's egg, drawn smaller than there so that it sits lightly by a card.
const COL = 8, ROW = 14, SIZE = 0.8;
const TUFT = "\\|/  \\|/";

function paint(g: CanvasRenderingContext2D, font: string, e: Egg, r: Rect, dark: boolean): void {
  const foot = footOf(e, r);
  const [blush, mint] = EASTER_TONES.map((tone) => (dark ? tone.dark : tone.light)) as [string, string];
  const grass = e.place === "grass", swap = !grass && e.lot < 0.5;
  const rows = EGG.map((row, i) => (i === 2 && e.lot * 8 % 1 < 0.5 ? DOTTED : row));
  g.save();
  if (e.place === "peek") {
    // The card is in front of it: only what is outside the card is drawn.
    g.beginPath();
    g.rect(r.x - 99, r.y - 99, r.w + 198, r.h + 198);
    g.rect(r.x, r.y, r.w, r.h);
    g.clip("evenodd");
  }
  g.translate(foot.x, foot.y);
  g.rotate(e.place === "peek" ? 0.22 * e.side : (e.lot - 0.5) * 0.24);
  g.scale(SIZE, SIZE);
  // Its body, in the shell's colour: a round foot and a narrower top, under the painted lines. The one
  // filled shape among the holidays' characters, and meant to be: by a card, lines alone do not read as an egg.
  const h = EGG_H / SIZE, wide = EGG_W / SIZE / 2 - 2;
  g.beginPath();
  g.moveTo(0, 1 - h);
  g.bezierCurveTo(wide * 0.75, 1 - h, wide, -h * 0.5, wide, -h * 0.36);
  g.bezierCurveTo(wide, 1, -wide, 1, -wide, -h * 0.36);
  g.bezierCurveTo(-wide, -h * 0.5, -wide * 0.75, 1 - h, 0, 1 - h);
  g.globalAlpha = 0.22;
  g.fillStyle = swap ? mint : blush;
  g.fill();
  g.globalAlpha = 0.9;
  g.font = `bold 12px ${font}`;
  rows.forEach((row, i) => [...row].forEach((ch, col) => {
    if (ch === " " || (grass && i === rows.length - 1)) return;
    g.fillStyle = (EGG_INK[i]![col] !== " ") !== swap ? mint : blush;
    g.fillText(ch, (col - (row.length - 1) / 2) * COL, -EGG_H / SIZE + i * ROW - 2.5);
  }));
  if (grass) {
    g.fillStyle = mint;
    [...TUFT].forEach((ch, col) => g.fillText(ch, (col - (TUFT.length - 1) / 2) * COL, -ROW / 4));
  }
  g.restore();
}

function eggs(): (frame: MapFrame) => void {
  const find = hunt();
  return ({ g, font, t, rects, covers, measured, dark, still }) => {
    for (const e of find({ rects, covers, measured, t, still, day: getSeason()?.day === true })) {
      const r = rects.find((o) => o.key === e.key);
      if (r && clear(e, r, { rects, covers })) paint(g, font, e, r, dark);
    }
  };
}

export function MapEggs() {
  return <MapLayer make={eggs} />;
}
