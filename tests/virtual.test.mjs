// The sidebar list windows its rows instead of building and measuring every row.
//
// The failure this guards against: a long list built one GPUI element per row
// every render and measured each one, so hundreds of rows cost real paint and
// layout time even though the panel shows only a screenful.
//
//   node tests/virtual.test.mjs
//   VIRTUAL_ROOT=/some/other/checkout node tests/virtual.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.VIRTUAL_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/agents-list/sidebar.js"), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

const scroller = src.slice(src.indexOf("  scroller(t, rows, key, opts = {}) {"), src.indexOf("\n  listWheel(", src.indexOf("  scroller(t, rows, key, opts = {}) {")));
check("the sidebar renders only a visible row window",
  /const visible = \[\];/.test(scroller)
  && /\.children\(visible\)/.test(scroller)
  && !/rows\.map\(/.test(scroller),
  "the scroller must build only rows inside the viewport window");
check("row builders are deferred descriptors, not eager elements",
  /out\.push\(\{ key: key \?\? `row-\$\{at\}`, h, build \}\);/.test(src)
  && /\.child\(row\.build\(\)\)/.test(scroller),
  "render must collect descriptors and call build() only for visible rows");
check("off-screen rows are positioned from estimated/measured heights",
  /this\.rowTop\[key\] = tops;/.test(scroller)
  && /const h = this\.measureH\[ck\] \?\? row\.h;/.test(scroller)
  && /\.top\(tops\[i\] - this\.scrollTop\)/.test(scroller));

console.log(failures ? `\n${failures} virtual-list check(s) failed` : "all virtual-list checks passed");
process.exit(failures ? 1 : 0);
