/**
 * A picture drawn in characters, as the tables a holiday's shader reads. Each
 * row of `rows` is one line of the picture, a space for nothing. `ink` is the
 * same shape: a cell that is not a space there is drawn from `marked`, the
 * holiday's second colour by custom; the rest from `plain`. A cell's code is 0
 * for nothing, 1 + i for glyph i of `marked` (at most ten), 11 + i for glyph i
 * of `plain`. Each row comes back as a GLSL `int[n](...)` literal.
 */
export function sprite(rows: readonly string[], ink: readonly string[], marked: string, plain: string): { wide: number; rows: string[] } {
  if ([...marked].length > 10) throw new Error("a picture's marked glyphs are at most ten");
  const wide = [...(rows[0] ?? "")].length;
  const out = rows.map((row, r) => {
    const cells = [...row], mask = [...(ink[r] ?? "")];
    if (cells.length !== wide || mask.length !== wide) throw new Error("a picture's rows and ink differ in width");
    const codes = cells.map((ch, i) => {
      if (ch === " ") return 0;
      const on = mask[i] !== " ", at = [...(on ? marked : plain)].indexOf(ch);
      if (at < 0) throw new Error(`the picture uses "${ch}", which its ${on ? "marked" : "plain"} glyphs do not have`);
      return (on ? 1 : 11) + at;
    });
    return `int[${wide}](${codes.join(",")})`;
  });
  return { wide, rows: out };
}
