// Size budgets of the small public entries, gzipped, fonts excluded. Runs after `vite build`.
// The OBS overlay: 25 kB (S5 §4). The venue TV: 40 kB (S10 D2).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url).pathname;
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
const assets = readdirSync(join(dist, "assets"));

/** The entry's HTML and every JS and CSS asset it loads, its shared chunks included. */
function entryFiles(html) {
  const seen = new Set();
  const queue = [
    ...readFileSync(join(dist, html), "utf8").matchAll(/\/assets\/([^"']+\.(?:js|css))/g),
  ].map((m) => m[1]);
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f) || !assets.includes(f)) continue;
    seen.add(f);
    if (f.endsWith(".js")) {
      for (const m of readFileSync(join(dist, "assets", f), "utf8").matchAll(
        /\.\/([\w.-]+\.(?:js|css))/g,
      )) {
        queue.push(m[1]);
      }
    }
  }
  return [html, ...[...seen].map((f) => join("assets", f))];
}

let failed = false;
for (const [name, html, budget, spec] of [
  ["overlay", "overlay.html", 25 * 1024, "S5 §4"],
  ["display", "display.html", 40 * 1024, "S10 D2"],
]) {
  const files = entryFiles(html);
  if (files.length < 2) {
    console.error(`${name} bundle not found in dist/`);
    failed = true;
    continue;
  }
  let total = 0;
  for (const f of files) total += gzipSync(readFileSync(join(dist, f))).length;
  if (total > budget) {
    console.error(`${name} is ${kb(total)} gzipped, over the ${kb(budget)} budget (${spec})`);
    failed = true;
  } else {
    console.log(`${name}: ${kb(total)} gzipped (budget ${kb(budget)})`);
  }
}
if (failed) process.exit(1);
