/**
 * Valentine's Day on the map: now and then a card that has just finished work
 * lets a small heart go, which floats up off its top edge and fades before it
 * reaches anything; one that a card or a title comes to stand over is gone.
 * With reduced motion there are none.
 */
import { getSeason } from "../seasonStore.js";
import { DAY, HEART_H, HEART_W, noHearts, poseOf, step, WEEK } from "./hearts.js";
import { MapLayer, type MapFrame } from "./mapLayer.js";
import { HEART_TONE, SMALL_HEART } from "./valentineSmoke.js";

const CELL_W = HEART_W / SMALL_HEART[0]!.length, CELL_H = HEART_H / SMALL_HEART.length;

function hearts(): (frame: MapFrame) => void {
  const field = noHearts();
  return ({ g, font, t, view, rects, covers, dark, still }) => {
    if (still) return;
    step(field, rects, covers, view, t, getSeason()?.day ? DAY : WEEK, Math.random);
    g.font = `10px ${font}`;
    g.fillStyle = dark ? HEART_TONE.dark : HEART_TONE.light;
    for (const h of field.up) {
      const at = poseOf(h, t);
      g.globalAlpha = at.alpha;
      SMALL_HEART.forEach((row, r) => [...row].forEach((ch, c) => {
        if (ch !== " ") g.fillText(ch, at.x + (c + 0.5) * CELL_W - HEART_W / 2, at.y + (r + 0.5) * CELL_H - HEART_H);
      }));
    }
  };
}

export function MapHearts() {
  return <MapLayer make={hearts} />;
}
