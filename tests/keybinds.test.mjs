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
import { patchPalette, patchSettings, MARKER } from "../mods/command-bar/frame-omarchy.js";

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
check("the sidebar mode toggle is in the workspace's words",
  JSON.stringify(row("Switch Spaces & agents / Sessions")?.keys) === JSON.stringify(["Alt T"])
  && keys["layout:workspace"]?.["alt-t"] === "command-bar.toggle_sidebar_view");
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
check("Alt+F opens one unified find sheet in both sidebar modes",
  /function openSheetOverlay\(\)[\s\S]{0,260}mod: "agents-list"[\s\S]{0,120}frame: "none"/.test(bar)
  && !/props: \{ sessions:/.test(bar)
  && /function toggleSidebarView\(\)[\s\S]{0,320}showSidebar\(\)/.test(bar)
  && !/function toggleSidebarView\(\)[\s\S]{0,600}openSheetOverlay/.test(bar)
  && /setShared\("search\.kind", "agents"\)/.test(read("mods/agents-list/palette.js"))
  && /this\.showSessions = true/.test(read("mods/agents-list/palette.js"))
  && /shared\("search\.kind"\) === "agents"/.test(read("mods/agents-list/main.js")));
check("the command bar toggles the sheet",
  /function toggleKeys\(\)[\s\S]{0,240}mod: "workspace-keys"/.test(bar)
  && /if \(c === "open_keys"\)[\s\S]{0,80}toggleKeys\(\)/.test(bar));
const sheetPalette = read("mods/agents-list/palette.js");
check("a stale open flag cannot block or instantly close the find sheet",
  /function openSheetOverlay\(\)[\s\S]{0,420}setShared\("search\.open", true\)[\s\S]{0,160}openOverlay\(/.test(bar)
  && /function toggleSheet\(cx\)/.test(bar)
  && /shared\("search\.open"\) && sheetOverlay/.test(bar)
  && /if \(c === "open_sheet"\) toggleSheet\(cx\)/.test(bar)
  && /this\.opened = false/.test(sheetPalette)
  && /if \(!this\.opened\)/.test(sheetPalette)
  && /closeAt < \(this\.openedAt \?\? 0\)/.test(sheetPalette));
check("the workspace menu's Keybinds opens it",
  /\["Keybinds", "command-bar\.open_keys"/.test(read("mods/workspace-menu/main.js")));
check("the footer has the keys button",
  /"footer-keys"[\s\S]{0,220}command-bar\.open_keys/.test(read("mods/footer/main.js"))
  && existsSync(join(root, "mods", "icons", "keyboard.svg")));
check("the command bar has the palette button",
  /id\("cb-palette"\)[\s\S]{0,520}run\("command-bar\.open_palette"\)/.test(bar));
check("the bar closes the overlays it opened immediately, without polling",
  /let keysOverlay = null;/.test(bar)
  && /closeOverlay\(keysOverlay\)/.test(bar)
  && /closeOverlay\(sheetOverlay\)/.test(bar)
  && /closeOverlay\(paletteOverlay\)/.test(bar)
  && /closeOverlay\(settingsOverlay\)/.test(bar)
  && !/if \(c === "open_keys"\) \{\n\s+toggleKeys\(\);\n\s+cx\.notify\(\);/.test(bar));
check("the palette Button, footer and keys open Herdr's screens through the bar",
  layout["ctrl-shift-p"] === "command-bar.open_palette"
  && layout["ctrl-,"] === "command-bar.open_settings"
  && /"footer-settings"[\s\S]{0,220}command-bar\.open_settings/.test(read("mods/footer/main.js"))
  && /command-bar\.open_settings_machines/.test(read("mods/footer/main.js"))
  && /if \(c === "open_palette"\)/.test(bar)
  && /if \(c === "open_settings"\)/.test(bar)
  && /mod: "frame-palette"[\s\S]{0,140}frame: "none"/.test(bar)
  && /mod: "frame-settings"[\s\S]{0,200}frame: "none"/.test(bar));
check("the command palette lists a Workspace Keys entry that opens this sheet",
  (() => {
    const palette = JSON.parse(read("mods/command-bar/mod.json")).palette ?? [];
    return palette.some((p) => p.title === "Keys" && p.group === "Workspace"
      && p.command === "command-bar.open_keys" && /keybinds|shortcuts/.test(p.words ?? ""));
  })());
check("the Files and Changes panels are the bundle's Omarchy-styled mods",
  /"mod": "workspace-files"/.test(read("layouts/workspace.json"))
  && /"mod": "workspace-changes"/.test(read("layouts/workspace.json"))
  && /native\(theme\(\)\)/.test(read("mods/workspace-files/main.js"))
  && /native\(theme\(\)\)/.test(read("mods/workspace-changes/main.js")));
check("renames and closes open the workspace's own prompt and confirm dialogs",
  /mod: "workspace-prompt"/.test(read("mods/workspace-menu/main.js"))
  && /mod: "workspace-confirm"/.test(read("mods/workspace-menu/main.js"))
  && /mod: "workspace-prompt"/.test(read("mods/agents-list/workspace-engine.js"))
  && /"f2": "command-bar\.rename_tab"/.test(read("keys.json"))
  && /"shift-f2": "command-bar\.rename_space"/.test(read("keys.json"))
  && /if \(c === "rename_tab"\) renameTabPrompt\(\)/.test(bar)
  && /if \(c === "confirm_close_tab"\) confirmCloseTab\(\)/.test(bar));
check("Settings section icons use the workspace's minimal 1.5 px icon set",
  /mods\/icons\/settings-\$\{name\}\.svg/.test(read("mods/command-bar/frame-omarchy.js"))
  && ["palette", "server", "bell", "refresh", "shield", "keyboard"].every((name) =>
    existsSync(join(root, "mods", "icons", `settings-${name}.svg`))));
check("notifications use the workspace toast with a close button and mode-matched icon",
  JSON.parse(read("layouts/workspace.json")).toast === "workspace-toast"
  && /\bworkspace-toast\b/.test(read("install.sh"))
  && /layoutOptions\(\)\.space_marks/.test(read("mods/workspace-toast/main.js"))
  && /id\("toast-close"\)/.test(read("mods/workspace-toast/main.js"))
  && /native\(theme\(\)\)/.test(read("mods/workspace-toast/main.js")));
check("the dialogs, picker and machine picker are the bundle's own",
  ["workspace-prompt", "workspace-confirm", "workspace-picker", "workspace-machine-add"].every((name) =>
    existsSync(join(root, "mods", name, "main.js"))
    && new RegExp(`\\b${name}\\b`).test(read("install.sh"))));
check("the command bar re-applies the frame patches on load",
  /import \{ patchPalette, patchSettings, patchWelcome, patchWhatsnew \} from "\.\/frame-omarchy\.js"/.test(bar)
  && /cx\.spawn\(async \(\) => \{ await patchFrames\(\); \}\)/.test(bar)
  && /\/frame\/\$\{name\}\/main\.js/.test(bar));

// The frame patches read Herdr's palette/settings sources (which Herdr rewrites
// on every start), so prove the transform on the pieces they touch and that a
// second pass is a no-op.
const paletteSample = [
  'import { appHome, shared, theme } from "herdr";',
  'const NAMED = [["mod.open", { name: "picker" }, "Tab", "Go to space or tab…", "switch jump find"]];',
  "function keyOf(e, bound) {",
  "  for (const { section, keys, action } of bound) {",
  '    if (section !== "global") continue;',
  "  }",
  "}",
  'const list = NAMED.filter(([n]) => known.has(n))',
  'const HIDDEN = new Set([\n  "space.move",\n]);',
  "class Palette{",
  '  init() {\n    this.query = "";\n    this.input = InputState.new({ placeholder: "Type a command…" });\n    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; cx.notify(); });\n    this.input.on("submit", () => this.go(this.rows()[this.at]?.e));\n    this.input.focus();\n    cx.timer.after(600, () => this.input.focus());\n    this.handle = cx.focus_handle();\n  }',
  "  close() {\n    closeOverlay(props().overlay);\n  }",
  '  go(e) {\n      run(e.name, e.name === "layout.clone" && !e.args.name ? { name: shared("layout") ?? "main" } : e.args);\n  }',
  '  render() {\n    const t = theme();\n    return v_flex()\n      .p(18)\n      .gap(10)\n      .bg(t.popover)\n      .child(\n        h_flex()\n          .h(36)\n          .flex_none()\n          .px(10)\n          .gap(10)\n          .items_center()\n          .rounded(9)\n          .border_1()\n          .border_color(t.accent)\n          .bg(t.background)\n          .child(svg(win()?.platform === "macos" ? "frame/palette/command.svg" : "mods/workspace-chrome/search.svg").size(16).text_color(t.dim))\n          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))\n          .child(div().text_size(11).text_color(t.dim).child("Esc")),\n      )\n      .on_key_down((e, cx) => {\n        const k = e.key;\n        if (k === "escape") return this.close();\n        // Stops at the ends: wrapping jumps out of sight.\n        if (k === "down") this.at = Math.min(this.at + 1, rows.length - 1);\n        else if (k === "up") this.at = Math.max(this.at - 1, 0);\n        else if (k === "pagedown") this.at = Math.min(this.at + SHOWN, rows.length - 1);\n        else if (k === "pageup") this.at = Math.max(this.at - SHOWN, 0);\n        else return;\n        cx.stop_propagation();\n        cx.notify();\n      });\n  }',
  "}",
].join("\n");
const patchedPalette = patchPalette(paletteSample);
check("the palette patch injects Omarchy chrome and the close/Keys/Settings wiring",
  patchedPalette.includes(MARKER)
  && patchedPalette.includes(" shared, setShared,")
  && patchedPalette.includes('setShared("palette.open", true)')
  && !patchedPalette.includes("closeAt")
  && patchedPalette.includes('section !== "global" && section !== "layout:workspace"')
  && patchedPalette.includes('known.has(n) && n !== "app.help"')
  && patchedPalette.includes('const HIDDEN = new Set([\n  "app.help",')
  && patchedPalette.includes('command-bar.open_settings')
  && patchedPalette.includes('command-bar.rename_tab')
  && patchedPalette.includes('command-bar.confirm_close_tab')
  && patchedPalette.includes('{ name: "workspace-picker" }')
  && patchedPalette.includes("omarchyNative(theme())")
  && patchedPalette.includes(".bg(t.background)\n      .border_1()\n      .border_color(t.border)")
  && patchedPalette.includes(".h(42)")
  && patchedPalette.includes(".border_color(t.border)")
  && patchedPalette.includes('"palette-clear"')
  && patchedPalette.includes(".rounded(omarchyRadius())")
  && !patchedPalette.includes("InputState.new")
  && !patchedPalette.includes("Input.new(")
  && !patchedPalette.includes("this.input")
  && patchedPalette.includes('k === "backspace"')
  && patchedPalette.includes("this.handle.focus()"));
check("the palette patch is idempotent", patchPalette(patchedPalette) === patchedPalette);

const settingsSample = [
  'import { shared, theme } from "herdr";',
  "class Settings{",
  "  init() {\n    this.handle = cx.focus_handle();\n    this.handle.focus();\n  }",
  "  close() {\n    closeOverlay(props().overlay);\n  }",
  '  whats() { return () => { closeOverlay(props()?.overlay); run("app.whats_new"); }; }',
  '  add() { return run("mod.open", { name: "machine-add" }); }',
  "  toggle(t, on) {\n    return div().rounded(10).bg(on ? t.accent : t.hover).child(div().rounded(8).bg(on ? t.accent_foreground : t.muted));\n  }",
  "  primary(t) {\n    return div().rounded(7).bg(t.accent).text_color(t.accent_foreground);\n  }",
  "  restart(t) {\n    return div()\n      .rounded(7)\n      .bg(t.accent)\n      .text_color(t.accent_foreground)\n      .text_size(13)\n      .font_semibold()\n      .hover((s) => s.opacity(0.9));\n  }",
  "  list(t) {\n    return v_flex().rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.popover)\n      .shadow_md()\n      .children();\n  }",
  "  fontList(t) {\n    return v_flex().rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.background)\n      // Let the child's native scroll run",
  "  render() {\n    const t = theme();\n    return h_flex().w_full()\n      .h(Math.max(1, Math.min(620, viewport.height * 0.85 / zoom - 2)))\n      .min_h(0)\n      .items_start()\n      .on_key_down();\n  }",
  "}",
].join("\n");
const patchedSettings = patchSettings(settingsSample);
check("the settings patch draws the Omarchy frame and shell surfaces",
  patchedSettings.includes(MARKER)
  && patchedSettings.includes(" shared, setShared,")
  && patchedSettings.includes('setShared("settings.open", true)')
  && !patchedSettings.includes("closeAt")
  && patchedSettings.includes("this.close(); run(\"app.whats_new\")")
  && patchedSettings.includes(".bg(t.background)\n      .border_1()\n      .border_color(t.border)\n      .rounded(omarchyRadius())")
  && patchedSettings.includes(".bg(on ? t.selected : t.hover)")
  && patchedSettings.includes(".bg(on ? t.accent : t.muted)")
  && !patchedSettings.includes(".shadow_md()")
  && patchedSettings.includes('{ name: "workspace-machine-add" }')
  && patchedSettings.includes("omarchyNative(theme())")
  && patchedSettings.includes(".rounded(omarchyRadius())"));
check("the settings patch is idempotent", patchSettings(patchedSettings) === patchedSettings);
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
