// S5 §4: the overlay stays under 25 kB gzipped, fonts excluded. Runs after `vite build`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET = 25 * 1024;
const dist = new URL("../dist/", import.meta.url).pathname;
const files = [
  "overlay.html",
  ...readdirSync(join(dist, "assets"))
    .filter((f) => f.startsWith("overlay-") && /\.(js|css)$/.test(f))
    .map((f) => join("assets", f)),
];
let total = 0;
for (const f of files) total += gzipSync(readFileSync(join(dist, f))).length;
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
if (files.length < 2) {
  console.error("overlay bundle not found in dist/");
  process.exit(1);
}
if (total > BUDGET) {
  console.error(`overlay is ${kb(total)} gzipped, over the ${kb(BUDGET)} budget (S5 §4)`);
  process.exit(1);
}
console.log(`overlay: ${kb(total)} gzipped (budget ${kb(BUDGET)})`);
