/** Lots drawn from a name, for what must be the same on every visit. */

/** A number in [0, 1) from a text, the same every time. */
export function lotOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
