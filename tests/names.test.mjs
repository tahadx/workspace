// What a place is called, in every view.
//
// The failure this guards against: a space pinned in `laravel` whose shell
// `cd`ed into `laravel/go-framework` read `laravel` in the sidebar's Pinned
// section but `go-framework` in the command bar and in the find sheet's results
// — the same place under two names, and a search for `laravel` answering with a
// row that said something else.
//
// The rule lives once, in mods/agents-list/workspace-engine.js: a pinned place
// keeps the name it was pinned with, an unpinned space follows where its shell
// is, and a worktree is its checkout.
//
//   node tests/names.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.NAMES_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const engine = readFileSync(join(root, "mods/agents-list/workspace-engine.js"), "utf8");
const sidebar = readFileSync(join(root, "mods/agents-list/sidebar.js"), "utf8");
const palette = readFileSync(join(root, "mods/agents-list/palette.js"), "utf8");
const bar = readFileSync(join(root, "mods/command-bar/main.js"), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

function method(src, name) {
  const at = src.indexOf(`  ${name}(`);
  if (at < 0) throw new Error(`no method ${name}`);
  const end = src.indexOf("\n  }\n", at) + 4;
  return src.slice(at, end);
}

function constant(name) {
  const at = engine.indexOf(`export const ${name} =`);
  if (at < 0) throw new Error(`no const ${name}`);
  const end = engine.indexOf(";", at) + 1;
  return engine.slice(at, end).replace(/^export /, "");
}

// The name rule, with the view-only hooks stubbed: `spacePin` reads the world's
// pin list, and `worktreeName` is what a view overrides for a checkout.
const base = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? "";
const pinLabel = new Function("base", `${constant("pinLabel").replace(/^export /, "")}; return pinLabel;`)(base);
const place = (s) => s?.cwd ?? s?.folder ?? null;
const nameRule = new Function("pinLabel", "place", "base", `return {${method(engine, "spaceName")}}.spaceName;`)(pinLabel, place, base);

function nameOf(space, pins, { worktreeName = () => null, paneSnap = undefined } = {}) {
  const ctx = {
    paneSnap,
    worktreeName,
    spacePin: (s) => (pins ?? []).find((p) => p?.id === s?.id) ?? null,
  };
  return nameRule.call(ctx, space);
}

const laravelPin = {
  id: "sp1", folder: "/home/taha/Projects/oss/laravel", machine: null,
  name: "laravel", named: false, repo: "\u001f/home/taha/Projects/oss/laravel/go-framework",
};
// Herdr names an unnamed space after its first terminal's live folder: pinned in
// `laravel`, the shell is now in `laravel/go-framework`, so that is `s.name`.
const moved = { id: "sp1", name: "go-framework", folder: "/home/taha/Projects/oss/laravel", machine: null, named: false, cwd: "/home/taha/Projects/oss/laravel/go-framework" };

// ---- pinned: the place keeps its name, wherever the shell went ---------------
check("names: a pinned place keeps the name it was pinned with", nameOf(moved, [laravelPin]) === "laravel",
  nameOf(moved, [laravelPin]));
check("names: a pin the person named keeps that name",
  nameOf(moved, [{ ...laravelPin, name: "My Laravel", named: true }]) === "My Laravel");
check("names: an unnamed pin reads the folder it names, not the live space",
  nameOf(moved, [{ ...laravelPin, name: null, named: false }]) === "laravel");

// ---- unpinned: the space follows the person ---------------------------------
check("names: an unpinned space follows its terminal's folder", nameOf(moved, []) === "go-framework",
  nameOf(moved, []));
check("names: an unpinned space follows the shell even when its old name is stale",
  nameOf({ ...moved, name: "Launch", named: true }, []) === "go-framework");

// ---- a rename is newer than the pin -----------------------------------------
check("names: renaming a pinned space wins over the pin",
  nameOf({ ...moved, name: "Launch", named: true }, [laravelPin]) === "Launch");

// ---- a worktree is its checkout, never the pin that holds its repo ----------
check("names: a worktree keeps its checkout name, pinned or not",
  nameOf(moved, [laravelPin], { worktreeName: () => "feat/share-exports" }) === "feat/share-exports");
check("names: a worktree with no pin still reads its checkout",
  nameOf(moved, [], { worktreeName: () => "feat/share-exports" }) === "feat/share-exports");

// ---- one rule, both views, and the bar --------------------------------------
check("names: the sidebar names a row with the engine's rule, whatever the section",
  /const placeName = \(s\) => this\.spaceName\(s\);/.test(sidebar)
  && !/if \(!\/pinned\$\/\.test\(String\(sect\)\)/.test(sidebar));
check("names: the sheet names a row with the engine's rule",
  /const shown = this\.spaceName\(s\);/.test(palette)
  && !/pin && !pin\.named && !s\.named \? pinLabel\(pin\)/.test(palette));
check("names: the sheet searches the name it draws",
  /\[this\.spaceName\(s\), 1\]/.test(palette));
check("names: the command bar reads the same pin list for the active place",
  /shared\("spaces\.pinned"\)/.test(bar) && /placeName\(here\)/.test(bar)
  && !/child\(here\?\.name \?\? "Workspace"\)/.test(bar));

// The bar's own copy of the rule, lifted and run: it cannot import the engine.
function barName(space, pins) {
  const at = bar.indexOf("function placeName(space) {");
  if (at < 0) throw new Error("command-bar: no placeName");
  let depth = 0;
  for (let i = at; i < bar.length; i++) {
    if (bar[i] === "{") depth++;
    else if (bar[i] === "}" && --depth === 0) {
      const src = bar.slice(at, i + 1);
      return new Function("shared", `${src}\nreturn placeName;`)((k) => (k === "spaces.pinned" ? pins : undefined))(space);
    }
  }
  throw new Error("command-bar: unbalanced placeName");
}
check("names: the command bar names the pinned place, not its live folder",
  barName(moved, [laravelPin]) === "laravel", String(barName(moved, [laravelPin])));
check("names: the command bar lets an unpinned space follow its shell",
  barName({ ...moved, folder: moved.cwd }, []) === "go-framework",
  String(barName({ ...moved, folder: moved.cwd }, [])));
check("names: the command bar keeps a rename made after pinning",
  barName({ ...moved, name: "Launch", named: true }, [laravelPin]) === "Launch");

console.log(failures ? `\n${failures} failed` : "\nall name checks passed");
process.exit(failures ? 1 : 0);
