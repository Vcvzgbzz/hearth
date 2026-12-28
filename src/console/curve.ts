/**
 * Where a dot is along one curve of the Topology map, by arithmetic: asking the page for a point on a
 * path makes it lay itself out first, on every frame of every dot.
 */

export type Point = { x: number; y: number };

const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const PIECES = 48;

/**
 * The place at each fraction of the length of `path`, which is one cubic curve (`M x,y C x,y x,y x,y`,
 * as React Flow writes an edge); null for anything else. Even steps of the fraction are even steps along the line.
 */
export function along(path: string): ((k: number) => Point) | null {
  const n = (path.match(NUMBER) ?? []).map(Number);
  if (n.length !== 8 || path.replace(NUMBER, "").replace(/[\s,]/g, "") !== "MC") return null;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = n as [number, number, number, number, number, number, number, number];
  const at = (t: number): Point => {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * x0 + b * x1 + c * x2 + d * x3, y: a * y0 + b * y1 + c * y2 + d * y3 };
  };
  // The length of line up to each of PIECES equal steps of the curve's own parameter.
  const run = [0];
  for (let i = 1, last = at(0); i <= PIECES; i++) {
    const p = at(i / PIECES);
    run.push(run[i - 1]! + Math.hypot(p.x - last.x, p.y - last.y));
    last = p;
  }
  const whole = run[PIECES]!;
  return (k) => {
    const want = Math.min(1, Math.max(0, k)) * whole;
    let i = 1;
    while (i < PIECES && run[i]! < want) i++;
    const from = run[i - 1]!, piece = run[i]! - from;
    return at((i - 1 + (piece > 0 ? (want - from) / piece : 0)) / PIECES);
  };
}
