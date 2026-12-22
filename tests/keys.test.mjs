// The keys both views share: Shift has to be read before plain Ctrl.
//
// The bug this guards against: the plain Ctrl+J/K branch sat above the
// Ctrl+Shift+J/K pair and never asked about Shift, so the reorder keys were
// unreachable — pressing them walked the highlight, which looks like nothing
// happened. The order of two branches in a long else-if chain is invisible in
// review and invisible to every other test, and it costs a person their keys.
//
// Now the map lives once, in workspace-engine.js, and both views call it. A view that wrote
// its own map again — the thing this test exists for — is caught here too.
//
//   node tests/keys.test.mjs

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.PALETTE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const core = read("mods/agents-list/workspace-engine.js");
const palette = read("mods/agents-list/palette.js");
const side = read("mods/agents-list/sidebar.js");
const bar = read("mods/command-bar/main.js");
const foot = read("mods/footer/main.js");
const bindings = JSON.parse(read("keys.json"));

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

// The shared key map: Shift must be asked first.
const at = (needle) => core.indexOf(needle);
const shiftBranch = at('if (m.shift && (k === "j" || k === "k"))');
const walkBranch = at('if (k === "j" || k === "k")');
const pin = at('if (k === "p")');
const rename = at('if (k === "r")');
const close = at('if (k === "d")');
const worktree = at('if (k === "a")');
check("Ctrl+Shift+J/K reorders", shiftBranch > 0);
check("the plain Ctrl+J/K branch comes after it", walkBranch > 0 && shiftBranch < walkBranch,
  "Ctrl+Shift+J/K would be swallowed by the Ctrl+J/K branch");
check("the reorder branch calls beginReorder", /if \(m\.shift[\s\S]{0,420}this\.beginReorder\(/.test(core));
// The OS key repeat is not a second source of steps: `startReorder` repeats the
// held step itself, and counting both made a held key move two rows at a time.
check("a held key does not step twice per repeat", /if \(!e\.is_held\) this\.beginReorder\(/.test(core));
check("the walk branch calls walk", /if \(k === "j" \|\| k === "k"\)[\s\S]{0,80}this\.walk\(/.test(core));
check("the other chords are in the shared map",
  pin > 0 && rename > 0 && close > 0 && worktree > 0);
check("the shared map is one function, used by both views",
  /this\.chord\(e, cx\)/.test(palette) && /this\.chord\(e, cx\)/.test(side));
check("a shifted Ctrl chord other than J/K is left to the app",
  /if \(m\.shift\) return false;/.test(core),
  "Ctrl+Shift+P and Ctrl+Shift+D would be swallowed by the panel");

// The sheet's key handler runs the shared map before its typing branches.
const sheetChord = palette.indexOf("if (this.chord(e, cx))");
const sheetType = palette.indexOf('k.length === 1 && !ctrl');
check("the sheet reads the shared map before typing", sheetChord > 0 && sheetType > sheetChord);
check("typing does not take the platform chord",
  /k\.length === 1 && !ctrl && !e\.modifiers\.alt && !e\.modifiers\.platform/.test(palette),
  "Cmd+C on macOS would type a c instead of copying");

// The sidebar's plain keys are handled after its modifier return, so the shared
// map must run before that return or the chords fall through to the app.
const sideChord = side.indexOf("if (this.chord(e, cx))");
const sideReturn = side.indexOf("if (m.control || m.alt || m.platform) return;");
check("the sidebar reads the shared map before the modifier return",
  sideChord > 0 && sideReturn > 0 && sideChord < sideReturn,
  "the chords would fall through to the app");

// Ctrl+J/K, the flip, the closes and Ctrl+Shift+B are bound to the always-
// mounted command bar: Herdr delivers `<mod>.<command>` to shown copies only, so
// a key bound to `agents-list.*` dies when the sidebar is fully hidden. The bar
// runs the walk itself and relays the sidebar-only commands to its timer.
check("the sidebar gives Ctrl+J/K to itself while it has the keyboard",
  /if \(shared\("sidebar\.kb"\)\) return setShared\("sidebar\.move"/.test(side));
check("the sidebar handles the layout keys and the collapse",
  /if \(c === "flip_layout"\) return flipLayout\(\)/.test(side)
  && /if \(c === "close_pane" \|\| c === "close_tab"\) return closeFocused\(c\)/.test(side)
  && /if \(c === "toggle_sidebar"\) return toggleSidebar\(\)/.test(side));
check("the layout points the walk, the flip, the closes and the collapse at the command bar",
  bindings["layout:workspace"]["ctrl-j"] === "command-bar.dir_down"
  && bindings["layout:workspace"]["ctrl-shift-m"] === "command-bar.flip_layout"
  && bindings["layout:workspace"]["ctrl-shift-x"] === "command-bar.close_pane"
  && bindings["layout:workspace"]["ctrl-shift-b"] === "command-bar.cycle_sidebar");
check("the command bar relays the sidebar-only commands",
  /const RELAYED = new Set\(\["new_space"/.test(bar)
  && /setShared\("agents\.command", \{ c: command, n, at: Date\.now\(\) \}\)/.test(bar));
check("the sidebar takes relayed commands on its timer",
  /this\.watchCommands\(cx\)/.test(side)
  && /shared\("agents\.command"\)/.test(side)
  && /setShared\("agents\.command\.ack"/.test(side));
check("New space falls back when no sidebar copy has started",
  /cx\.timer\.after\(200[\s\S]{0,180}run\("space\.new"\)/.test(bar));
check("the first Alt+B hands focus to the panel after it starts",
  /showSidebar\(\);[\s\S]{0,120}setShared\("sidebar\.focus", Date\.now\(\)\)/.test(bar)
  && /Date\.now\(\) - this\.focusAt < 500/.test(side),
  "a fresh focus token is answered by a newly mounted copy");
check("the worktree and close keys start the panel when no copy exists",
  /showSidebar\(\)[\s\S]{0,160}relay\(c\)/.test(bar));
check("the sidebar has two states: shown at its width, or hidden",
  /function toggleSidebar\(\)/.test(bar) && /function sidebarShown\(\)/.test(bar)
  // The agent presence rail is a status strip in the bar, not a third sidebar
  // state: no rail width, no collapsed flag, no compact sidebar mode.
  && !/compact rail|railWidth|sidebar\.collapsed/.test(bar));
// Alt+B asks the bar to show the list even when it is already open (the list may
// not hold the keyboard). Showing it then must not give it an older width: that
// snapped a freshly widened sidebar back on every focus press.
check("focusing the sidebar keeps the width it has",
  /function showSidebar\(\)[\s\S]{0,500}if \(!node\.hidden\) return;/.test(bar)
  && /if \(node\.hidden\) \{\s*run\("layout\.show", \{ id: "sidebar" \}\);/.test(side),
  "only a sidebar that had to be shown may be resized to the remembered width");
check("Ctrl+Shift+B is this layout's, not Herdr's global",
  bindings.global?.["ctrl-shift-b"] === undefined
  && !/layout\.toggle:sidebar/.test(read("keys.json"))
  && !existsSync(join(root, "mods", "handle", "main.js")));
check("the footer still hands a rebound Ctrl+J/K to the sidebar",
  /else if \(shared\("sidebar\.kb"\)\)\s*setShared\("sidebar\.move"/.test(foot));
check("a sub-agent fold is painted with the theme it closes over",
  /const fold = \(a, subs\) => \{[\s\S]{0,400}text_color\(open \? t\.muted : \(t\[top\] \?\? t\.muted\)\)/.test(side)
  && /\.child\(fold\(a, subs\)\)/.test(side));
check("folding a space stops the release, so it never opens the space",
  /\.on_mouse_up\("left", \(_e, cx\) => cx\.stop_propagation\(\)\)[\s\S]{0,120}chevron-\$\{open \? "down"/.test(side));
check("an agent row never focuses a missing pane",
  !/pane\.focus", \{ pane: a\.pane \}/.test(side) && /this\.focusAgent\(a\)/.test(side));
check("the sidebar says where the keyboard is",
  /setShared\("sidebar\.kb", here\)/.test(side));
check("the sidebar polls for the handed-back walk only while focused",
  /watchMoves\(cx, here\)/.test(side) && /watchWalk\(cx, on, "sidebar\.move"\)/.test(side));
check("the sheet polls the same hand-off",
  /watchWalk\(cx, true, "search\.move"\)/.test(palette));

// Adding or removing a space makes Herdr focus the new terminal. The list asked
// for it, so it takes the keyboard back, in steps as the app settles.
check("a space made from the list keeps the keyboard there",
  /if \(this\.newSpace\(\) && this\.kb\(\)\) this\.reclaim\(cx\)/.test(side)
  && (side.match(/this\.newSpace\(\)/g) ?? []).length >= 4);
check("the sidebar claims the keyboard again as the app settles",
  /reclaim\(cx\) \{[\s\S]{0,120}\[0, 16, 50, 120\]/.test(side));
check("a held key ends when it is let go",
  /on_key_up\(\(e\) => \{ if \(e\.key === "j" \|\| e\.key === "k"\) this\.stopReorder\(\); \}\)/.test(palette)
  && /on_key_up\(\(e\) => \{ if \(e\.key === "j" \|\| e\.key === "k"\) this\.stopReorder\(\); \}\)/.test(side));
check("a press outside the sidebar ends keyboard mode",
  /on_mouse_down_out\(\(_e, cx\) => this\.blur\(cx\)\)/.test(side));
check("a press inside it comes back",
  /on_mouse_down\("left", \(_e, cx\) => this\.touch\(cx\)\)/.test(side));
check("a blur wins over a stale focused handle",
  /if \(this\.blurred\) return false;/.test(side));
check("opening a row lets the app's own focus stand, not the pane it came from",
  /afterOpen\(cx\) \{[\s\S]{0,360}this\.release\(cx\)/.test(side)
  && !/afterOpen\(cx\) \{[\s\S]{0,120}this\.leave\(cx\)/.test(side));
check("letting go of the keyboard does not ask for a pane",
  /release\(cx\) \{[\s\S]{0,320}?\n  \}/.test(side) && !/release\(cx\) \{[\s\S]{0,260}pane\.focus/.test(side));
check("the step itself is shared, not copied into a view",
  /startReorder\(s, dir, opts, cx\)/.test(core) && !/startReorder\(s, dir, opts, cx\)/.test(palette)
  && !/startReorder\(s, dir, opts, cx\)/.test(side));

console.log(failures ? `\n${failures} key check(s) failed` : "all key checks passed");
process.exit(failures ? 1 : 0);
