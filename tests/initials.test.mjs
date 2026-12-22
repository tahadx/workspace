// The two-letter space mark, and the one tile shape both mark modes share.
//
// The failure this guards against: Letter mode drawing one white initial on a
// solid fill while the command bar and find sheet drifted, or Color mode growing
// letters. The initials live once in workspace-engine.js (spaceInitials) and are
// mirrored in the command bar, which cannot import another mod.
//
//   node tests/initials.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.INITIALS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

function extract(src, pattern) {
  const m = pattern.exec(src);
  if (!m) throw new Error(`no match for ${pattern}`);
  return m[0].replace(/^export /, "");
}

const engine = read("mods/agents-list/workspace-engine.js");
const bar = read("mods/command-bar/main.js");
const initialRule = extract(engine, /export function spaceInitials\(name\) \{[\s\S]*?\n\}/);
// The engine copy is the source of truth; the bar's copy is checked against it.
const engineInitials = new Function(`${initialRule}; return spaceInitials;`)();
const barRule = extract(bar, /function spaceInitials\(name\) \{[\s\S]*?\n\}/);
const barInitials = new Function(`${barRule}; return spaceInitials;`)();

const cases = [
  ["volt", "VT"],
  ["reel-main", "RM"],
  ["reel_main", "RM"],
  ["reel main", "RM"],
  ["cliamp", "CP"],
  ["omarchy", "OY"],
  ["workspace", "WE"],
  ["onyx", "OX"],
  ["a", "A"],
  ["~", "~"],
  ["", "?"],
];
check("space initials: one word reads first and last, two words their first letters",
  cases.every(([name, want]) => engineInitials(name) === want),
  cases.filter(([name, want]) => engineInitials(name) !== want).map(([name, want]) => `${name}: ${engineInitials(name)} != ${want}`).join(", "));
check("the command bar computes the same initials",
  cases.every(([name]) => barInitials(name) === engineInitials(name)));

const sidebar = read("mods/agents-list/sidebar.js");
const palette = read("mods/agents-list/palette.js");
check("every space mark uses the shared initials rule",
  /spaceInitials\(label\)/.test(sidebar) && /spaceInitials\(name\)/.test(sidebar)
  && /spaceInitials\(label\)/.test(palette) && /spaceInitials\(r\.name\)/.test(palette)
  && /spaceInitials\(label\)/.test(bar) && /spaceInitials\(hereName\)/.test(bar));
check("letter marks are tinted tiles with coloured initials, never white on a solid fill",
  !/text_color\("#ffffff"\)[^\\n]*\.child\(spaceInitials/.test(sidebar + palette + bar)
  && /bg\(wash\(fill, "26"\)\)/.test(sidebar) && /text_color\(fill\)/.test(sidebar)
  && /spaceInitials\(label\)/.test(sidebar) && /spaceInitials\(name\)/.test(sidebar)
  && /bg\(wash\(color, "26"\)\)/.test(palette) && /text_color\(color\)/.test(palette)
  && /spaceInitials\(label\)/.test(palette) && /spaceInitials\(r\.name\)/.test(palette)
  && /bg\(wash\(fill, "26"\)\)/.test(bar) && /text_color\(fill\)/.test(bar)
  && /spaceInitials\(label\)/.test(bar) && /spaceInitials\(hereName\)/.test(bar));
check("color marks stay colour-only tiles with a small square, no letters",
  /bg\(wash\(fill, "24"\)\)[\s\S]{0,180}size\(7\)[\s\S]{0,80}bg\(fill\)/.test(sidebar)
  && /bg\(wash\(color, "24"\)\)[\s\S]{0,220}size\(7\)[\s\S]{0,80}bg\(color\)/.test(palette)
  && /bg\(wash\(fill, "24"\)\)[\s\S]{0,240}size\(7\)[\s\S]{0,80}bg\(fill\)/.test(bar));

console.log(failures ? `\n${failures} initials check(s) failed` : "\nall initials checks passed");
process.exit(failures ? 1 : 0);
