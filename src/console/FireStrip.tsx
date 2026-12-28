/** The last ten minutes over the Topology map, as a fire of dots. What each column counts is strip.ts's. */
import { useEffect, useRef, useState } from "react";

import { useStore } from "./store.js";
import { columns, moment, WINDOW_MS } from "./strip.js";
import { mono } from "./ui.js";

const DOT = 4, UP = 18, DOWN = 5, GAP = 5, HIGH = (UP + DOWN) * DOT + GAP;
/** A pick covers this many columns, so there is something in it to read. */
const PICK = 6;

/** The same number in [0, 1) for the same pair, so a column keeps its own shape. */
const rnd = (a: number, b = 0): number => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const clock = (t: number) => new Date(t).toLocaleTimeString();

/**
 * A column's flame is as tall as the requests that finished in it, and as hot as the work running
 * through it; a red dot at its foot is a failure, and what was waiting hangs under the line. Point at
 * it, or focus it and use the arrow keys, to read a moment. The counts stand beside it in words.
 */
export function FireStrip() {
  const calls = useStore((s) => s.data!.calls ?? []);
  const depth = useStore((s) => s.data!.hist);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem("hearth.fire") === "still"; } catch { return false; } });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const still = paused || reduced;
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ calls, depth, pick });
  live.current = { calls, depth, pick };

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!;
    const from = performance.now();
    const draw = () => {
      const { calls, depth, pick } = live.current;
      const dpr = devicePixelRatio || 1, wide = el.clientWidth, cols = Math.floor(wide / DOT);
      if (cols < 1 || document.hidden) return;
      if (el.width !== Math.round(wide * dpr) || el.height !== Math.round(HIGH * dpr)) { el.width = Math.round(wide * dpr); el.height = Math.round(HIGH * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, wide, HIGH);
      const css = getComputedStyle(el), color = (n: string) => css.getPropertyValue(n);
      const heat = ["--f0", "--f1", "--f2", "--f3"].map(color), dim = color("--dim"), bad = color("--bad"), warn = color("--warn");
      const { each, end, done, failed, running, waiting } = columns(calls, depth, Date.now(), WINDOW_MS, cols);
      const step = wide / cols, floor = UP * DOT, t = still ? 0 : (performance.now() - from) / 1000;
      // Height is linear: a few dots a request while there is room, less than one when a column is crowded.
      const tallest = Math.max(1, ...done), up = Math.min(4, tallest <= UP ? Math.floor(UP / tallest) : UP / tallest);
      const down = Math.min(1, DOWN / Math.max(1, ...waiting));
      const dot = (c: number, y: number, fill: string, a = 1) => { g.globalAlpha = a; g.fillStyle = fill; g.fillRect(c * step + 0.5, y, step - 1.2, DOT - 1.2); };
      if (pick) {
        const x = (at: number) => Math.max(0, Math.min(wide, ((at - end) / each + cols) * step));
        g.globalAlpha = 0.1; g.fillStyle = color("--fg"); g.fillRect(x(pick[0]), 0, x(pick[1]) - x(pick[0]), HIGH);
      }
      const first = Math.round(end / each) - cols;
      for (let c = 0; c < cols; c++) {
        const id = first + c, tall = done[c] ? Math.max(1, Math.round(done[c]! * up)) : 0, busy = running[c]! > 0.05;
        if (!tall) dot(c, floor - DOT, busy ? heat[0]! : dim, busy ? 0.9 : 0.3);
        for (let r = 0; r < tall; r++) {
          const lick = rnd(id + Math.floor(t * 6 + rnd(id) * 6) * 13, r) - 0.5;
          const h = Math.max(0, Math.min(0.999, (1 - r / tall) * (0.35 + 0.65 * Math.min(1, running[c]! / 3)) + 0.12 + lick * 0.4));
          dot(c, floor - (r + 1) * DOT, r === 0 && failed[c] ? bad : heat[Math.floor(h * 4)]!);
        }
        for (let r = 0; r < Math.ceil(waiting[c]! * down); r++) dot(c, floor + GAP + r * DOT, warn, 0.95 - r * 0.1);
      }
      g.globalAlpha = 1;
    };
    draw();
    const timer = setInterval(draw, still ? 1000 : 100);
    return () => clearInterval(timer);
  }, [still]);

  /** The stretch of the strip under a pointer `x` px along it. */
  const under = (x: number, wide: number): [number, number] => {
    const cols = Math.max(PICK, Math.floor(wide / DOT)), { each, end } = columns([], [], Date.now(), WINDOW_MS, cols);
    const c = Math.max(0, Math.min(cols - PICK, Math.floor((x / wide) * cols - PICK / 2)));
    return [end - (cols - c) * each, end - (cols - c - PICK) * each];
  };
  const key = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") return setPick(null);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const [a, b] = under(e.currentTarget.clientWidth, e.currentTarget.clientWidth), wide = b - a;
    const from = pick ? pick[0] + (e.key === "ArrowLeft" ? -wide : wide) : a;
    const at = Math.max(b - WINDOW_MS, Math.min(a, from));
    setPick([at, at + wide]);
  };
  const pause = () => {
    try { localStorage.setItem("hearth.fire", paused ? "moving" : "still"); } catch { /* per-browser nicety only */ }
    setPaused(!paused);
  };

  const all = moment(calls, [], [Date.now() - WINDOW_MS, Infinity]);
  const seen = pick && moment(calls, depth, pick);
  return (
    <div className="flex items-start gap-5 max-md:flex-col max-md:gap-1.5">
      <div className="min-w-0 flex-1 max-md:w-full">
        <div tabIndex={0} role="group" aria-label="Requests over the last ten minutes. The arrow keys read one moment at a time." onKeyDown={key} onBlur={() => setPick(null)}
             onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setPick(under(e.clientX - b.left, b.width)); }} onPointerLeave={() => setPick(null)}
             className="cursor-crosshair rounded-sm focus-visible:outline-2 focus-visible:outline-accent">
          <canvas ref={canvas} aria-hidden className="block w-full" style={{ height: HIGH }} />
        </div>
        <div aria-live="polite" className="mt-1 flex min-h-5 justify-between gap-4 text-[12px] text-dim">
          {pick && seen ? (
            <span className="tabular">
              <span className="text-fg">{clock(pick[0])}</span> to {clock(pick[1])}: <b className="font-semibold text-fg">{seen.done}</b> finished
              {seen.failed > 0 && <>, <b className="font-semibold text-bad">{seen.failed} failed</b></>}
              {seen.waiting > 0 && <>, <b className="font-semibold text-warn">{seen.waiting} waiting</b></>}
              {seen.slowest && <>. Slowest {(seen.slowest.ms / 1000).toFixed(1)}s on <span className={`${mono} text-fg`}>{seen.slowest.model}</span></>}
            </span>
          ) : <><span>10 min ago</span><span>now</span></>}
        </div>
      </div>
      <div className="w-24 shrink-0 text-[12px] leading-5 text-dim max-md:flex max-md:w-full max-md:gap-4">
        <div><b className="tabular font-semibold text-fg">{all.done}</b> finished</div>
        <div className={all.failed ? "text-bad" : undefined}><b className="tabular font-semibold">{all.failed}</b> failed</div>
        <div><b className="tabular font-semibold text-fg">{depth.at(-1)?.queued ?? 0}</b> waiting</div>
        {!reduced && <button type="button" onClick={pause} className="underline decoration-line underline-offset-4 hover:text-fg max-md:ml-auto">{paused ? "play fire" : "pause fire"}</button>}
      </div>
    </div>
  );
}
