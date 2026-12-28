/**
 * React calls whatever an effect returns when it cleans up. Browsers have begun to answer the scroll
 * methods with a promise, so an effect that is only a scroll, with no braces round it, ends the page.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const handsBack = /use(?:Layout)?Effect\(\s*\(\)\s*=>\s*(?![\s{])[^\n;]*\.scroll(?:IntoView|To|By)?\(/;
assert.match("useEffect(() => ref.current?.scrollIntoView(), [page]);", handsBack);
assert.doesNotMatch("useEffect(() => { ref.current?.scrollIntoView(); }, [page]);", handsBack);

const dir = new URL("../src/console/", import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
  assert.doesNotMatch(readFileSync(new URL(file, dir), "utf8"), handsBack, `${file}: an effect returns what a scroll does`);
}

console.log("effects.test.ts ok");
