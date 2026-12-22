// The workspace's keybinds sheet and the key hints around it.
//
// The failures this guards against:
//   1. a key in keys.json that the sheet silently drops (it would live under
//      "Also bound" or nowhere at all);
//   2. the sheet showing raw action names ("command bar open sheet") instead of
//      the workspace's words;
//   3. Ctrl+? still opening Herdr's generic sheet in the workspace layout;
//   4. the sidebar/sheet context keys drifting from docs/bindings.md;
//   5. install.sh forgetting the new mod, so a fresh home opens an empty sheet.
//
//   node tests/keybinds.test.mjs

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sheet, RULES, PANEL_GROUPS } from "../mods/workspace-keys/catalog.js";

const root = process.env.KEYBINDS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

const keys = JSON.parse(read("keys.json"));
const bindings = Object.entries(keys).flatMap(([section, map]) =>
  Object.entries(map).map(([keys, action]) => ({ section, keys, action })));

const built = sheet(bindings, false);
const sections = built.sections;
const section = (id) => sections.find((s) => s.id === id);
const row = (title) => sections.flatMap((s) => s.rows).find((r) => r.title === title);

check("the sheet has the workspace's groups",
  ["spaces", "tabs", "panes", "agents", "worktrees", "sidebar", "terminal", "app"].every((id) => section(id)?.rows.length > 0),
  ["spaces", "tabs", "panes", "agents", "worktrees", "sidebar", "terminal", "app"].filter((id) => !section(id)?.rows.length).join(", "));
check("every binding keys.json gives this layout or a terminal lands in a named row",
  section("other").rows.length === 0,
  section("other").rows.map((r) => r.title).join(", "));
check("the sheet says what the sidebar key does, not its raw action",
  JSON.stringify(row("Show or hide the sidebar")?.keys) === JSON.stringify(["Ctrl ⇧ B"]),
  JSON.stringify(row("Show or hide the sidebar")));
check("the find sheet key is in the workspace's words",
  row("Find spaces, agents and worktrees")?.keys.includes("Alt F"));
check("the keybinds sheet names its own key",
  (row("Show this keybinds sheet")?.keys ?? []).includes("Ctrl ?"));
check("numbered keys read as one range",
  JSON.stringify(row("Show space by number")?.keys) === JSON.stringify(["Ctrl 1–9"])
  && JSON.stringify(row("Show tab by number")?.keys) === JSON.stringify(["Alt 1–9"]),
  JSON.stringify([row("Show space by number")?.keys, row("Show tab by number")?.keys]));
check("layout bindings win over global ones for the same key",
  row("New space")?.keys.includes("Ctrl ⇧ N") && row("New space")?.keys.includes("Alt ⇧ N"));
check("no row title is a raw action name",
  sections.flatMap((s) => s.rows).every((r) => !/[a-z]+\.[a-z]/.test(r.title) && !/\bsend\b/.test(r.title)),
  sections.flatMap((s) => s.rows).filter((r) => /[a-z]+\.[a-z]/.test(r.title)).map((r) => r.title).join(", "));
check("the Apple platform gets glyph shortcuts",
  sheet(bindings, true).sections.flatMap((s) => s.rows)
    .some((r) => r.title === "Show or hide the sidebar" && r.keys.includes("⌃⇧B")));
check("only bindings for this layout and the terminal are shown",
  RULES.every((r) => !r.actions?.some((a) => a.startsWith("layout:"))));

// Panel-local keys are not in keys.json; the sheet's copy has to stay the
// page's copy.
const docs = read("docs/bindings.md");
const panelKeys = PANEL_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.keys));
check("every panel-local key in the sheet is documented",
  panelKeys.every((k) => docs.includes("`" + k + "`")),
  panelKeys.filter((k) => !docs.includes("`" + k + "`")).join(", "));

// Wiring: Ctrl+? opens this layout's sheet, the button and menus run it too.
const layout = keys["layout:workspace"] ?? {};
check("Ctrl+? opens the workspace's keybinds sheet in this layout",
  layout["ctrl-?"] === "command-bar.open_keys"
  && layout["ctrl-shift-/"] === "command-bar.open_keys"
  && layout["ctrl-shift-?"] === "command-bar.open_keys");
check("the global key still opens Herdr's own sheet elsewhere",
  keys.global?.["ctrl-?"] === "app.help");
const bar = read("mods/command-bar/main.js");
check("the command bar toggles the sheet",
  /function toggleKeys\(\)[\s\S]{0,240}mod: "workspace-keys"/.test(bar)
  && /if \(c === "open_keys"\)[\s\S]{0,80}toggleKeys\(\)/.test(bar));
check("the workspace menu's Keybinds opens it",
  /\["Keybinds", "command-bar\.open_keys"/.test(read("mods/workspace-menu/main.js")));
check("the footer has the keys button",
  /"footer-keys"[\s\S]{0,220}command-bar\.open_keys/.test(read("mods/footer/main.js"))
  && existsSync(join(root, "mods", "icons", "keyboard.svg")));
check("the command bar has the palette button",
  /id\("cb-palette"\)[\s\S]{0,520}run\("app\.palette"\)/.test(bar));
check("the command palette lists a Workspace Keys entry that opens this sheet",
  (() => {
    const palette = JSON.parse(read("mods/command-bar/mod.json")).palette ?? [];
    return palette.some((p) => p.title === "Keys" && p.group === "Workspace"
      && p.command === "command-bar.open_keys" && /keybinds|shortcuts/.test(p.words ?? ""));
  })());
check("the command bar hides Herdr's built-in Keys palette entry on load",
  /function hideBuiltinKeysEntry\(\)[\s\S]{0,900}frame\/palette\/main\.js[\s\S]{0,900}known\.has\(n\) && n !== "app\.help"[\s\S]{0,400}"app\.help",\\n  "space\.move"/.test(bar)
  && /cx\.spawn\(async \(\) => \{ await hideBuiltinKeysEntry\(\); \}\)/.test(bar));
check("every action in keys.json has a plain-English row, even one shadowed here",
  bindings.every((b) => RULES.some((r) => r.actions?.includes(b.action) || r.match?.test(b.action))),
  bindings.filter((b) => !RULES.some((r) => r.actions?.includes(b.action) || r.match?.test(b.action))).map((b) => b.action).join(", "));
check("the mod exists and install.sh copies it",
  existsSync(join(root, "mods", "workspace-keys", "main.js"))
  && /^BUNDLE="[^"]*\bworkspace-keys\b[^"]*"/m.test(read("install.sh")));

// Menu hints read layout bindings too, not only global ones.
check("the workspace menu hints layout bindings",
  /b\.section === "layout:workspace"/.test(read("mods/workspace-menu/main.js"))
  && /command-bar\.split_/.test(read("mods/workspace-menu/main.js")));
check("the new-tab menu hints layout bindings",
  /b\.section === "layout:workspace"/.test(read("mods/workspace-new-menu/main.js")));

console.log(failures ? `\n${failures} keybinds check(s) failed` : "\nall keybinds checks passed");
process.exit(failures ? 1 : 0);
