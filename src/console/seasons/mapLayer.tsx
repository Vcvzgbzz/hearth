/**
 * A holiday's layer over the Topology map: one canvas over the map that takes
 * no clicks, sized to it, drawn about thirty times a second, at once when the
 * map moves, and not at all while the tab is hidden. The holiday supplies what
 * to draw; this supplies the frame: the canvas in the map's own units, so that
 * what is drawn pans and zooms with the map, and where everything stands that
 * `Topology.tsx` marks: `data-lands` (`busy` or `idle`) on each card and chip a
 * thing can land on, `data-cover` on text that is no such place: `words` on a
 * line of a title, which counts for as much of it as is drawn on, else the
 * whole element.
 */
import { useStoreApi } from "@xyflow/react";
import { useEffect, useRef, type JSX } from "react";

import { subscribeSeason } from "../seasonStore.js";
import { drawnIn, placed, viewOf, within, type Box, type Mark, type Rect, type View } from "./mapView.js";

/** One frame. Boxes and lengths are in the map's units; `g` is transformed to them and cleared. */
export type MapFrame = {
  /** Set to 12px of `font`, text centred on both axes, alpha 1. Whatever a frame changes is put back after it. */
  g: CanvasRenderingContext2D;
  /** The page's own font family, for text of another size and for `drawable()`. */
  font: string;
  /** Seconds on the page's clock. After the tab was hidden it has jumped. */
  t: number;
  /** Seconds since the last frame: 0 on the first, and never more than a tenth, even when `t` jumped. */
  dt: number;
  /** The part of the map on screen. */
  view: View;
  /** The cards and chips, each where it is in this very frame, also while it is dragged. */
  rects: readonly Rect[];
  /**
   * The other text: each line of a frame's title, from its icon to its last word and no further, and
   * the models a peer only offers or no longer has. Nothing lands there or is drawn over it.
   */
  covers: readonly Box[];
  /** Goes up each time the page was measured anew, a few times a second: the cards' sizes and which there are change only then. */
  measured: number;
  zoom: number;
  dark: boolean;
  /** Reduced motion: draw something that does not move. A frame then comes only when something it is given has changed. */
  still: boolean;
};

/** The part of a title's line that is drawn on: what stands in it, or its own words, up to where they are cut short. */
function wordsOf(el: HTMLElement, zoom: number): ReturnType<typeof drawnIn> {
  const room = el.getBoundingClientRect(), end = parseFloat(getComputedStyle(el).paddingRight) * zoom || 0;
  let parts = [...el.children].map((c) => c.getBoundingClientRect());
  if (parts.length === 0) {
    const words = document.createRange();
    words.selectNodeContents(el);
    parts = [words.getBoundingClientRect()];
  }
  return drawnIn(parts, { left: room.left, top: room.top, width: room.width - end, height: room.height });
}

/** `make` runs once when the layer mounts and returns what draws each frame, so its state lives as long as the layer. */
export function MapLayer({ make }: { make: () => (frame: MapFrame) => void }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const flow = useStoreApi();
  useEffect(() => {
    const canvas = ref.current;
    const root = canvas?.parentElement;
    const pane = root?.querySelector<HTMLElement>(".react-flow__viewport");
    const g = canvas?.getContext("2d");
    if (!canvas || !root || !pane || !g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const font = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";
    const paint = make();
    let size = { w: root.clientWidth, h: root.clientHeight };
    let lands: Mark[] = [], text: Mark[] = [];

    // What is marked, and where in its node: read from the page, which is slow, so a few times a
    // second. Where the nodes are is the flow's to say, for every frame.
    const measure = (what: "lands" | "cover"): Mark[] => {
      const zoom = new DOMMatrixReadOnly(getComputedStyle(pane).transform).a || 1;
      const nodes = new Map<Element, DOMRect>();
      const marks: Mark[] = [];
      for (const el of root.querySelectorAll<HTMLElement>(`[data-${what}]`)) {
        const of = el.closest(".react-flow__node");
        if (!of) continue;
        const node = of.getAttribute("data-id") ?? "", { lands: state, landsKey, cover } = el.dataset;
        const on = cover === "words" ? wordsOf(el, zoom) : el.getBoundingClientRect();
        if (!on) continue;
        let box = nodes.get(of);
        if (!box) nodes.set(of, box = of.getBoundingClientRect());
        marks.push({ node, key: landsKey ? `${node}/${landsKey}` : node, part: within(on, box, zoom), busy: state ? state === "busy" : null });
      }
      return marks;
    };
    // A title is as wide as what it says, so it is measured anew as soon as that may have changed.
    const said = new Map<string, unknown>();
    const reworded = () => {
      let any = false;
      for (const [id, n] of flow.getState().nodeLookup) if (said.get(id) !== n.data) { said.set(id, n.data); any = true; }
      return any;
    };

    let lastT = 0, measuredAt = -1, measured = 0, drawn = "";
    const draw = (t: number) => {
      const due = t - measuredAt > 0.2;
      if (due) { lands = measure("lands"); measuredAt = t; measured++; }
      if (reworded() || due) text = measure("cover");
      const { nodeLookup, transform: [x, y, zoom] } = flow.getState();
      const { rects, covers } = placed([...lands, ...text], (id) => nodeLookup.get(id)?.internals.positionAbsolute);
      const dark = document.documentElement.classList.contains("dark");
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const dt = lastT ? Math.max(0, Math.min(0.1, t - lastT)) : 0;
      lastT = t;
      if (still) {
        const now = JSON.stringify([x, y, zoom, size, dpr, dark, rects, covers]);
        if (now === drawn) return;
        drawn = now;
      }
      // Sizing a canvas clears it, so it is sized only when it has to be, and always just before a draw.
      const w = Math.max(1, Math.round(size.w * dpr)), h = Math.max(1, Math.round(size.h * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.save();
      g.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * x, dpr * y);
      g.font = `12px ${font}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      paint({ g, font, t, dt, view: viewOf({ x, y, zoom }, size.w, size.h), rects, covers, measured, zoom, dark, still });
      g.restore();
    };

    // About 30 frames a second, and one at once when the map was panned, zoomed or rearranged, so that
    // nothing trails the cards; nothing while the tab is hidden.
    let raf = 0, last = 0, moved = false;
    const frame = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      if (moved || now - last >= 33) { last = now; moved = false; draw(now / 1000); }
      raf = requestAnimationFrame(frame);
    };
    const wake = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
    wake();
    const unflow = flow.subscribe(() => { moved = true; });
    // The day may begin with nothing on the map changed.
    const unseason = subscribeSeason(() => { drawn = ""; });
    // A resize is drawn at once, in the same frame, so the layer does not blink while a panel opens.
    const sized = new ResizeObserver(() => { size = { w: root.clientWidth, h: root.clientHeight }; if (lastT) draw(lastT); });
    sized.observe(root);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(raf);
      unflow();
      unseason();
      sized.disconnect();
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[4] h-full w-full" />;
}
