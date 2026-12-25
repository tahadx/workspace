// A quiet command strip above the workspace: where you are, the space's tabs,
// and the view controls. The search moved to the sidebar's top row when the
// sidebar is shown; with the sidebar hidden this bar carries the mark that
// opens it. Agent state lives on the sidebar's Spaces row; with the sidebar
// hidden the bar carries the same live agents as a compact presence rail.
// Every colour goes through Omarchy's native chrome (native.js), so this
// follows the active theme, its corners and its font.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { spaces as herdrSpaces, panes as herdrPanes, agents as herdrAgents, focused as herdrFocused, theme as herdrTheme, run, shared as herdrShared, setShared as herdrSetShared, layout as herdrLayout, layoutOptions as herdrLayoutOptions, window as herdrWindow, openOverlay, closeOverlay, props, settings as herdrSettings, nextCommand, exec, checking, readTextFile, writeTextFile, appHome, home, watchFolder } from "herdr";
import { native, radius } from "./native.js";
import { patchPalette, patchSettings, patchWelcome, patchWhatsnew } from "./frame-omarchy.js";

// One paint shares one copy of each host model and shared value; keys, clicks
// and timers outside a paint still read the live value.
let _paintDepth = 0;
const _paintBox = new Map();
function beginPaint() { if (_paintDepth === 0) _paintBox.clear(); _paintDepth++; }
function endPaint() { _paintDepth = Math.max(0, _paintDepth - 1); if (_paintDepth === 0) _paintBox.clear(); }
function cached(key, read) {
  if (_paintDepth === 0) return read();
  if (_paintBox.has(key)) return _paintBox.get(key);
  const value = read();
  _paintBox.set(key, value);
  return value;
}
const spaces = () => cached("spaces", herdrSpaces);
const panes = () => cached("panes", herdrPanes);
const agents = () => cached("agents", herdrAgents);
const focused = () => cached("focused", herdrFocused);
const theme = () => cached("theme", herdrTheme);
const layout = () => cached("layout", herdrLayout);
const layoutOptions = () => cached("layoutOptions", herdrLayoutOptions);
const settings = () => cached("settings", herdrSettings);
const window = () => cached("window", herdrWindow);
const shared = (key) => cached(`shared:${key}`, () => herdrShared(key));
const setShared = (key, value) => { _paintBox.delete(`shared:${key}`); return herdrSetShared(key, value); };

// The palette and the sidebar both resolve a place's stored colour through
// this table (workspace-engine.js's MARK), not through theme().ansiN — keep
// the exact same tile in the bar.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const FALLBACK = "ansi6";

// A theme colour with alpha; an eight-digit or named colour is already opaque,
// so it is left as it is instead of gaining a suffix that would invalidate it.
const wash = (c, a = "14") => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? c + a : c);

// A program that paints its own background (a full-screen editor, say) lends
// its colour to the active tab, so the tab reads as part of the terminal.
function inkOn(hex) {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

function mix(background, foreground, weight) {
  return "#" + [1, 3, 5].map((i) => {
    const base = parseInt(background.slice(i, i + 2), 16);
    const ink = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(base + (ink - base) * weight).toString(16).padStart(2, "0");
  }).join("");
}

// A tab's pill follows the default bar: an unnamed tab tracks its agent's live
// title, a name the person gave stays. Same rule as Herdr's own tabs mod.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function tabLabel(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Two states: the sidebar at its remembered width, or hidden. Showing ignores
// an old rail-width memory so a restart never opens a squeezed list.
function sidebarShown() {
  const node = find(layout(), "sidebar");
  return Boolean(node && !node.hidden);
}

function showSidebar() {
  const node = find(layout(), "sidebar");
  if (!node) return;
  // Already open: keep the width the person gave it. Only a hidden column needs
  // the remembered width back. Resizing a visible one made Alt+B — and every
  // command that asks the bar to show the list — snap it to an older size.
  if (!node.hidden) return;
  run("layout.show", { id: "sidebar" });
  const saved = shared("sidebar.width") ?? 223;
  run("layout.resize", { id: "sidebar", px: saved < 160 ? 223 : saved });
}

function toggleSidebar() {
  const node = find(layout(), "sidebar");
  if (!node) return;
  if (node.hidden) return showSidebar();
  setShared("sidebar.width", node.size?.px ?? 223);
  run("layout.hide", { id: "sidebar" });
}

// The sidebar's two pages: the spaces/agents list or the saved/live sessions.
function sidebarView() {
  const stack = find(layout(), "sidebar-body");
  return stack?.active === "sessions" ? "sessions" : "agents";
}

function openSheetOverlay() {
  // One find sheet: spaces, worktrees, agents and the Sessions snapshot.
  // Publish its state before it mounts so a second press toggles it closed.
  setShared("search.kind", "agents");
  setShared("search.open", true);
  sheetOverlay = openOverlay({ mod: "agents-list", kind: "dialog", width: 720, height: 560, frame: "none" });
  if (!sheetOverlay) setShared("search.open", false);
}

function toggleSidebarView() {
  const next = sidebarView() === "sessions" ? "agents" : "sessions";
  run("layout.select", { stack: "sidebar-body", child: next });
  setShared("sidebar.view", next);
  showSidebar();
}

// A place's name is the workspace-engine's rule; a mod cannot import another
// mod, so the bar reads the same pin list. A pinned place keeps the name it was
// pinned with — the pin's own name, else the folder it names — so a `cd` into a
// subfolder never renames it. An unpinned space is where its shell is: Herdr
// names it after the first terminal's live folder, so the app's own name is the
// one to show.
function placeName(space) {
  if (!space?.id) return space?.name ?? null;
  const pins = shared("spaces.pinned");
  const pin = Array.isArray(pins) ? pins.find((p) => p?.id === space.id) : null;
  if (!pin) {
    const tabs = new Set((space?.tabs ?? []).map((c) => c.id));
    const cwd = typeof panes === "function" ? (panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || "") : "";
    const live = String(cwd || space.folder || "").replace(/\/+$/, "").split("/").pop() ?? "";
    return live || space.name || null;
  }
  if (space.named) return space.name ?? null;
  const folder = String(pin.folder ?? "").replace(/\/+$/, "").split("/").pop() ?? "";
  const label = pin.named && pin.name ? pin.name : folder;
  return label || space.name || null;
}

// A worktree space wears the mark of the space that holds its repo: the top
// bar says where the work lives, not a branch's own initials. The sticky space
// records in shared state are the same picture the sidebar and find sheet use.
function markSpace(space, all = spaces()) {
  if (!space?.id) return space;
  const state = shared("workspace.state");
  const rec = state?.spaces?.[space.id];
  if (!rec?.isWorktree) return space;
  const sameRepo = (s) => {
    if (!s || s.id === space.id) return false;
    if ((s.machine ?? null) !== (space.machine ?? null)) return false;
    const r = state?.spaces?.[s.id];
    if (!r || r.isWorktree) return false;
    return rec.groupKey ? r.groupKey === rec.groupKey : Boolean(rec.main) && r.main === rec.main;
  };
  const kin = (all ?? []).filter(sameRepo);
  const owner = shared("worktree.owner");
  const ownerId = owner && Date.now() - (owner.at ?? 0) < 2 * 60_000 ? owner.space : null;
  const repoName = String(rec.main ?? "").replace(/\/+$/, "").split("/").pop() ?? "";
  return kin.find((s) => s.id === ownerId)
    ?? kin.find((s) => String(s.folder ?? "").replace(/\/+$/, "").split("/").pop() === repoName)
    ?? kin[0] ?? space;
}

// A place's mark, resolved exactly as the sidebar and the bar's own identity do:
// a colour-only tile in Color mode, the two-letter tinted tile in Letter mode.
function spaceFill(space, marks, t) {
  const raw = space?.name === "~" ? null : (shared("space.colors") ?? {})[space?.id] ?? FALLBACK;
  return !raw ? t.dim
    : raw.startsWith("#") ? raw
      : marks === "letter" ? (MARK[raw] ?? t[raw] ?? t.accent)
        : (t[raw] ?? MARK[raw] ?? t.accent);
}

// Two letters for a lettered tile: first letters of the first two words
// ("reel-main" -> RM), else first and last letter of the word ("volt" -> VT).
function spaceInitials(name) {
  const words = String(name ?? "").trim().split(/[\s\-_/]+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = (word) => [...word].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  if (words.length >= 2) {
    const a = letters(words[0])[0], b = letters(words[1])[0];
    if (a && b) return (a + b).toUpperCase();
  }
  const first = letters(words[0]);
  if (first.length >= 2) return (first[0] + first[first.length - 1]).toUpperCase();
  if (first.length === 1) return first[0].toUpperCase();
  return ([...words[0]][0] ?? "?").toUpperCase();
}

// The space an agent belongs to, by id, so the rail reads the same name and
// colour the sidebar's row carries — a pin's name, not a stale copy.
function agentSpace(a) {
  return spaces().find((s) => s.id === a?.space) ?? null;
}

function spaceLabel(space, a) {
  return placeName(space) ?? a?.space_name ?? "";
}

// The live agents, kept in view when the sidebar is out of the way. The rail is
// positional like the tabs: `agents()` order (space, tab, pane), never status.
// A blocked agent does not jump ahead of a working one, so Alt+J / Alt+K always
// lands on the next visible chip and that chip stays where it was.
const AGENT_STATE = { blocked: "needs you", done: "finished", working: "working", idle: "idle" };
const PRESENCE_MAX = 7;

// How many chips the bar can carry without crowding the tabs. The wide window
// keeps seven; a narrower one drops to five or three and the rest go to `+N`.
function presenceLimit(width) {
  if (!width || width >= 1500) return PRESENCE_MAX;
  if (width >= 1150) return 5;
  return 3;
}

function presenceOrder(list) {
  return [...(list ?? [])];
}

// The same settled-agent rule as the spaces list and the find sheet. A session
// on the Settled shelf is not a chip. Clearing the mark puts that address back.
function openAgents() {
  const list = agents();
  const raw = shared("sessions.search");
  if (!Array.isArray(raw) || !raw.length) return list;
  const hidden = new Set();
  for (const r of raw) {
    if (r?.settled && !r.dormant && r.address) hidden.add(r.address);
  }
  return hidden.size ? list.filter((a) => !hidden.has(a?.address)) : list;
}

function presenceLabel(a) {
  const name = a?.program?.name || clean(a?.title) || "Agent";
  const state = AGENT_STATE[a?.status] ?? "";
  // A remote agent's address is `machine/terminal`: name the machine too.
  const machine = a?.address?.includes("/") ? a.address.split("/")[0] : null;
  const where = [spaceLabel(agentSpace(a), a), machine].filter(Boolean).join(" · ");
  return `${name}${where ? ` · ${where}` : ""}${state ? ` · ${state}` : ""}${a?.focused ? " · showing" : ""}`;
}

const stopPress = (_e, cx) => cx.stop_propagation();

// The sidebar's rule, one click: an agent's own pane when it has one, else its
// terminal address, else a peek. The click must land on the same agent the
// person sees, even if a fresh status tick arrived since this frame.
function focusPresence(a) {
  if (!a?.address) return;
  const live = agents().find((x) => x.address === a.address);
  const pane = live?.pane ?? a.pane;
  if (pane) run("pane.focus", { pane });
  else run("terminal.peek", { terminal: a.address });
}


// Keys that belong to the sidebar but must keep working while its block is
// hidden. Herdr delivers `<mod>.<command>` to shown copies only, and this bar
// is the copy that stays mounted, so the layout binds these to `command-bar.*`
// and the sidebar takes them from the shared relay on its timer. The frequent
// walk stays here, so a held Ctrl+J/K does not wait for that timer.
const RELAYED = new Set(["new_space", "worktree_new", "worktree_open", "worktree_remove", "close_space"]);

let steps = 0;

function walk(direction) {
  const token = `${direction}:${++steps}`;
  if (shared("search.open")) return setShared("search.move", token);
  if (shared("sidebar.kb")) return setShared("sidebar.move", token);
  run("pane.go", { direction });
}

// The sidebar's close rule: the last tab of a space is replaced by a fresh
// shell in the same space, so closing never jumps to another space's terminal.
function closeFocused(name) {
  const f = focused();
  const tabId = f?.tab;
  if (!tabId) return;
  const space = spaces().find((s) => s.tabs.some((t) => t.id === tabId));
  if (!space) return;
  if (name === "close_pane" && f.pane && panes().filter((p) => p.tab === tabId).length > 1) return run("pane.close", { pane: f.pane });
  if (space.tabs.length > 1) return run("tab.close", { id: tabId });
  run("tab.new", { space: space.id });
  run("tab.close", { id: tabId });
}

// The same close rule for a pill's ×: closing the last tab of a space puts a
// fresh shell there, so it never jumps the window to another space's terminal.
function closeTab(tab, space) {
  if (space.tabs.length > 1) return run("tab.close", { id: tab.id });
  run("tab.new", { space: space.id });
  run("tab.close", { id: tab.id });
}

// A split follows the agent, not its shell. An agent can move its session into
// a worktree while the shell stays in the repo's main checkout, so `pane.split`
// would open the new terminal in main. `terminal.open` with the session folder
// opens it in the worktree the agent is actually working in.
function split(direction) {
  const f = focused();
  const dirs = shared("workspace.agentDirs") ?? {};
  const clean = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const there = f?.terminal ? clean(dirs[f.terminal]) : "";
  if (there && there !== clean(f?.cwd)) {
    return run("terminal.open", { folder: there, place: direction });
  }
  run("pane.split", { direction });
}

// The sidebar's layout flip, with the same remembered panel width.
function flipLayout() {
  const tree = JSON.parse(JSON.stringify(layout() ?? {}));
  if (!Array.isArray(tree.children) || tree.children.length < 2) return;
  tree.children.reverse();
  const body = find(tree, "work-body");
  if (body?.type === "row" && Array.isArray(body.children) && body.children.length > 1) body.children.reverse();
  const panel = find(tree, "panel");
  if (panel) {
    if (!panel.hidden && (panel.size?.px ?? 0) >= (panel.min ?? 0)) setShared("panel.width", panel.size.px);
    else if ((panel.size?.px ?? 0) < (panel.min ?? 0)) panel.size.px = shared("panel.width") ?? 368;
  }
  run("layout.set", { layout: tree });
}

// Leave a command for the sidebar copy. A panel that has never been shown has
// no copy to take it, so only new_space gets an app fallback when the relay is
// not acknowledged.
function relay(command) {
  const n = (shared("agents.command")?.n ?? 0) + 1;
  setShared("agents.command", { c: command, n, at: Date.now() });
  return n;
}

// The find sheet opens without Herdr's rounded, shadowed frame: the sheet
// draws Omarchy's own flat 2px foreground border over the theme background.
// Alt+F and every mark run this through the always-mounted bar, so it toggles
// the same way mod.open did.
let sheetOverlay = null;
let keysOverlay = null;
let paletteOverlay = null;
let settingsOverlay = null;

function toggleSheet(cx) {
  // The shared flag persists across restarts and survives a bar reload, so it
  // is not proof that a sheet is on screen. Close only the overlay this bar
  // opened; when the flag says open but no overlay is recorded (a stale flag
  // from the last run, or a sheet opened before this copy existed), ask a live
  // sheet to close itself and open only if none answered.
  if (shared("search.open") && sheetOverlay) {
    setShared("search.open", false);
    closeOverlay(sheetOverlay);
    sheetOverlay = null;
    return;
  }
  if (shared("search.open")) {
    if (sheetOverlay) {
      const stale = sheetOverlay;
      sheetOverlay = null;
      closeOverlay(stale);
    }
    setShared("search.close", Date.now());
    if (!cx) {
      setShared("search.open", false);
      openSheetOverlay();
      return;
    }
    cx.timer.after(120, (cx) => {
      // The sheet's close() clears search.open within a tick. Still set means
      // no sheet was listening: the flag was stale, so open now.
      if (!shared("search.open")) return;
      setShared("search.open", false);
      openSheetOverlay();
      cx.notify();
    });
    return;
  }
  if (sheetOverlay) {
    const old = sheetOverlay;
    sheetOverlay = null;
    closeOverlay(old);
  }
  openSheetOverlay();
}

// The workspace's own keybinds sheet: the same toggle from Ctrl+?, the footer's
// keys button and the right-click menu, all through this always-mounted bar.
function toggleKeys() {
  if (shared("keys.open")) {
    setShared("keys.open", false);
    if (keysOverlay) closeOverlay(keysOverlay);
    else setShared("keys.close", Date.now());
    keysOverlay = null;
    return;
  }
  keysOverlay = openOverlay({ mod: "workspace-keys", kind: "dialog", width: 820, height: 620, frame: "none" });
}

// Herdr's command palette and settings are its own frame screens, and Herdr
// rewrites frame/*/main.js from its binary on every start. Open them without
// Herdr's rounded, shadowed frame and re-apply the Omarchy patches before the
// first one opens. shared("palette.open") / shared("settings.open") let the
// keys, buttons and palette entries toggle the same overlay.
function togglePalette() {
  if (shared("palette.open")) {
    setShared("palette.open", false);
    if (paletteOverlay) closeOverlay(paletteOverlay);
    else setShared("palette.close", Date.now());
    paletteOverlay = null;
    return;
  }
  paletteOverlay = openOverlay({ mod: "frame-palette", kind: "dialog", width: 620, height: 416, frame: "none" });
}

function toggleSettings(section) {
  if (shared("settings.open")) {
    setShared("settings.open", false);
    if (settingsOverlay) closeOverlay(settingsOverlay);
    else setShared("settings.close", Date.now());
    settingsOverlay = null;
    return;
  }
  settingsOverlay = openOverlay({
    mod: "frame-settings",
    kind: "dialog",
    width: 880,
    height: 620,
    frame: "none",
    ...(section ? { props: { section } } : {}),
  });
}

// The workspace's own dialogs: styled copies of Herdr's prompt, confirm and
// picker, opened with frame: "none" so their mods draw the Omarchy frame.
function openPrompt(prompt) {
  openOverlay({ mod: "workspace-prompt", kind: "dialog", width: 380, frame: "none", props: prompt });
}

function openConfirm(confirm) {
  openOverlay({ mod: "workspace-confirm", kind: "dialog", width: 460, height: 190, frame: "none", props: confirm });
}

function renameTabPrompt() {
  const f = focused();
  const tab = f?.tab ? spaces().find((s) => s.tabs.some((t) => t.id === f.tab))?.tabs.find((t) => t.id === f.tab) : null;
  if (!tab) return;
  openPrompt({ title: "Rename tab", value: tab.named ? tab.name : "", command: { name: "tab.rename", args: { id: tab.id } } });
}

function renameSpacePrompt() {
  const space = spaces().find((s) => s.active) ?? null;
  if (!space) return;
  openPrompt({ title: "Rename space", value: space.named ? space.name : "", command: { name: "space.rename", args: { id: space.id } } });
}

function renamePanePrompt() {
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  if (!pane) return;
  openPrompt({ title: "Rename pane", value: pane.name ?? "", command: { name: "pane.rename", args: { pane: pane.pane } } });
}

function confirmCloseTab() {
  const f = focused();
  const space = f?.tab ? spaces().find((s) => s.tabs.some((t) => t.id === f.tab)) : null;
  const tab = space?.tabs.find((t) => t.id === f.tab);
  if (!tab) return;
  openConfirm({
    title: "Close tab?",
    detail: `“${tab.named ? tab.name : "This tab"}” and its terminals will end.`,
    command: { name: "tab.close", args: { id: tab.id, confirmed: true } },
  });
}

function confirmCloseSpace() {
  const space = spaces().find((s) => s.active) ?? null;
  if (!space) return;
  openOverlay({ mod: "worktrees", kind: "dialog", width: 440, height: 150, props: { space: space.id, action: "space" } });
}

async function patchFrames() {
  try {
    for (const [name, patch] of [["palette", patchPalette], ["settings", patchSettings], ["welcome", patchWelcome], ["whatsnew", patchWhatsnew]]) {
      const path = `${appHome()}/frame/${name}/main.js`;
      const raw = await readTextFile(path);
      if (!raw) continue;
      const next = patch(raw);
      if (next !== raw) await writeTextFile(path, next, raw);
    }
  } catch (e) {
    console.log(`command-bar: could not patch Herdr's frame screens: ${e}`);
  }
}

// Only an Omarchy machine follows Hyprland's rounding and the fontconfig alias.
// Check once per session; without Omarchy the committed theme stays as-is,
// corners stay square, and the person's own settings font is never overwritten.
async function omarchyAvailable() {
  try {
    const res = await exec("sh", ["-c", 'test -d /usr/share/omarchy || test -d "$HOME/.local/state/omarchy/current"'], { timeout: 4000 });
    return res?.code === 0;
  } catch { return false; }
}

// Omarchy native follow: Hyprland's live rounding gives every surface its one
// corner radius, and fontconfig's monospace alias gives the window its font.
// Both are read from the same sources the Omarchy shell and T3 Code follow, so
// `omarchy hyprland corners` and `omarchy font set` land here too.
async function syncOmarchy() {
  if (checking() || !window()?.visible) return;
  try {
    const res = await exec("hyprctl", ["-j", "getoption", "decoration:rounding"], { timeout: 4000 });
    const parsed = JSON.parse(res?.stdout ?? "");
    const next = Number.isInteger(parsed?.int) && parsed.int >= 0 ? parsed.int : 0;
    if (shared("omarchy.radius") !== next) setShared("omarchy.radius", next);
    const pane = find(layout(), "main")?.content?.pane;
    const radii = pane?.corners?.radii;
    if (Array.isArray(radii) && radii.length === 4 && radii.some((v) => v !== next)) {
      const tree = JSON.parse(JSON.stringify(layout() ?? {}));
      const target = find(tree, "main")?.content?.pane;
      if (target?.corners) {
        target.corners.radii = [next, next, next, next];
        run("layout.set", { layout: tree });
      }
    }
  } catch {}
  try {
    const res = await exec("fc-match", ["-f", "%{family}", "monospace"], { timeout: 4000 });
    const family = (res?.stdout ?? "").split(",")[0].trim();
    if (!family) return;
    const path = appHome() + "/settings.json";
    const raw = await readTextFile(path);
    if (!raw) return;
    const doc = JSON.parse(raw);
    if (doc.font === family && doc.ui_font === family) return;
    await writeTextFile(path, JSON.stringify({ ...doc, font: family, ui_font: family }, null, 2) + "\n", raw);
  } catch {}
}


export default class CommandBar extends View {
  init(_props, cx) {
    // Opened as the popup listing the agents the rail could not show. Start on
    // the agent the window is in if it is one of them, else the most urgent row.
    if (props()?.agents) {
      const ids = props().agents;
      const listed = agents();
      const at = Math.max(0, ids.findIndex((id) => listed.find((a) => a.address === id)?.focused));
      this.agentMenu = { ids, at, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.agentMenu.focus.focus();
      return;
    }
    // Opened as the popup listing the tabs scrolled out of view.
    if (props()?.hidden) {
      this.hiddenMenu = { ids: props().hidden, at: 0, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.hiddenMenu.focus.focus();
      return;
    }
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.scroll = ScrollHandle.new();
    this.pressed = null;
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.activeTab = null;
    this.activeIndex = -1;
    this.frameWidth = 0;
    this.shown = [];
    this.widths = new Map();
    this.edges = { left: [], right: [] };
    this.measuring = null;
    this.measureAgain = false;
    this.measureTries = 0;
    this.shape = "";
    // Herdr rewrites the palette frame on every start; re-hide its own Keys
    // entry before the first palette opens.
    cx.spawn(async () => { await patchFrames(); });
    // Keys bound to `command-bar.<command>` arrive here even while the sidebar
    // block is hidden, which `agents-list.*` commands do not.
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          const c = await nextCommand();
          if (c === "cycle_sidebar") {
            toggleSidebar();
            cx.notify();
          }
          if (c === "toggle_sidebar_view") {
            toggleSidebarView();
            cx.notify();
          }
          if (c === "open_sheet") toggleSheet(cx);
          if (c === "open_keys") toggleKeys();
          if (c === "open_palette") togglePalette();
          if (c === "open_settings") toggleSettings();
          if (c === "open_settings_machines") toggleSettings("machines");
          if (c === "rename_tab") renameTabPrompt();
          if (c === "rename_space") renameSpacePrompt();
          if (c === "rename_pane") renamePanePrompt();
          if (c === "confirm_close_tab") confirmCloseTab();
          if (c === "confirm_close_space") confirmCloseSpace();
          // Alt+B always asks for the list. Open a folded sidebar in this same
          // turn and leave the token now; a copy that mounts after it treats a
          // fresh token as pending and answers on its first frame.
          if (c === "focus_sidebar") {
            const sessionsOn = find(layout(), "sidebar-body")?.active === "sessions";
            showSidebar();
            if (!sessionsOn) setShared("sidebar.focus", Date.now());
            else setShared("sessions.focus", Date.now());
          }
          if (c === "agent_prev" || c === "agent_next") this.stepAgent(c === "agent_next" ? 1 : -1, cx);
          else if (c === "dir_down" || c === "dir_up") walk(c === "dir_down" ? "down" : "up");
          else if (c === "close_pane" || c === "close_tab") closeFocused(c);
          else if (c === "split_right" || c === "split_down") split(c === "split_right" ? "right" : "down");
          else if (c === "flip_layout") flipLayout();
          else if (RELAYED.has(c)) {
            const n = relay(c);
            if (c === "new_space") {
              // No sidebar copy yet (it has never been shown this launch): the
              // app command still makes the space instead of losing the key.
              // 200 ms leaves the panel's 30 ms timer room to ack first.
              cx.timer.after(200, () => {
                if (shared("agents.command.ack")?.n !== n) run("space.new");
              });
            } else {
              // Same start-hidden case for the worktree and close keys: open the
              // panel that owns them, then hand the command to the new copy.
              // A running copy acks within its 30 ms tick, so this never fires
              // in the normal hidden case.
              cx.timer.after(200, () => {
                if (shared("agents.command.ack")?.n === n) return;
                showSidebar();
                const hand = (tries) => {
                  const m = relay(c);
                  cx.timer.after(100, () => {
                    if (shared("agents.command.ack")?.n === m || tries >= 3) return;
                    hand(tries + 1);
                  });
                };
                cx.timer.after(24, () => hand(0));
              });
            }
          }
        } catch (e) {
          console.log(`command-bar: command failed: ${e}`);
        }
      }
    });
    this.startNativeSync(cx);
  }

  // Hyprland's corners and the monospace alias change when the live system
  // reports them. Register here (not from render) so a reload re-registers the
  // background work; edits to the configs wake it immediately, with a calm
  // timer as the fallback for runtime-only changes.
  startNativeSync(cx) {
    if (this.nativeSync || checking()) return;
    this.nativeSync = true;
    let busy = false, again = false;
    const sync = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        if (this.omarchy === undefined) this.omarchy = await omarchyAvailable();
        if (!this.omarchy) {
          if (shared("omarchy.radius") !== 0) setShared("omarchy.radius", 0);
          return;
        }
        await syncOmarchy();
      } finally {
        busy = false;
        if (again) { again = false; sync(); }
      }
    };
    cx.spawn(async () => { await sync(); });
    cx.timer.every(15000, () => { if (window()?.visible) sync(); });
    for (const dir of [`${home()}/.config/hypr`, `${home()}/.config/fontconfig`]) {
      cx.spawn(async (cx) => {
        for (;;) {
          try {
            await watchFolder(dir);
            if (window()?.visible !== false) sync();
          } catch {
            await cx.sleep(30000);
          }
        }
      });
    }
  }

  // One tab per wheel notch, as the default bar does. A touchpad or smooth
  // mouse sends many small events per gesture: a short swipe or one smoothed
  // notch switches one tab, a longer swipe keeps going a tab per 60 px, at most
  // one every 50 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 50) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The scroll position only settles after layout: look once things have moved.
  measure(cx) {
    if (!this.shown?.length) return;
    if (this.measuring) { this.measureAgain = true; return; }
    this.measuring = cx.timer.after(16, (cx) => {
      const again = this.measureAgain;
      this.measuring = null;
      this.measureAgain = false;
      this.measureTries = (this.measureTries ?? 0) + 1;
      const view = this.scroll.viewport_size().width;
      if (view > 0 && this.widths.size >= this.shown.length) {
        const next = this.hiddenTabs(), key = (e) => `${e.left.join(",")}|${e.right.join(",")}`;
        if (key(next) !== key(this.edges)) { this.edges = next; cx.notify(); }
      }
      // Widths and the viewport arrive over several layouts; look again until
      // they settle, so the first frame after a reload is not left uncounted.
      if ((again || view <= 0 || this.widths.size < this.shown.length) && this.measureTries < 40) this.measure(cx);
    });
  }

  // Tabs at least partly scrolled out of view on each side, nearest first.
  hiddenTabs() {
    const off = this.scroll.offset().x, view = this.scroll.viewport_size().width;
    const left = [], right = [];
    if (view <= 0) return { left, right };
    let x = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) left.unshift(id);
      else if (x + w > off + view + 1) right.push(id);
      x += w;
    }
    return { left, right };
  }

  // The overflow popup: every agent the rail did not have room for, one row each
  // with its space mark, space name, program and state. It scrolls when the list
  // is long, and the keyboard walks it the way the hidden-tab popup does.
  renderAgentMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const listed = agents();
    const list = (this.agentMenu.ids ?? [])
      .map((id) => listed.find((a) => a.address === id))
      .filter(Boolean);
    const marks = layoutOptions().space_marks ?? "color";
    const scrolls = list.length > 13;
    const pick = (a) => { close(); focusPresence(a); };
    return v_flex()
      .id("agent-overflow")
      .track_focus(this.agentMenu.focus)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .border(1)
      .border_color(t.border)
      .rounded(radius())
      .overflow_hidden()
      .text_size(12)
      .when(scrolls, (el) => el.h(410).overflow_y_scrollbar().mode("hover").track_scroll(this.agentMenu.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down" || e.key === "home" || e.key === "end") && list.length) {
          const last = list.length - 1;
          this.agentMenu.at = e.key === "home" ? 0
            : e.key === "end" ? last
              : (this.agentMenu.at + (e.key === "down" ? 1 : last)) % list.length;
          if (scrolls) this.agentMenu.scroll.scroll_to_item(this.agentMenu.at);
        } else if (e.key === "enter") {
          if (list[this.agentMenu.at]) pick(list[this.agentMenu.at]);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(list.map((a, i) => {
        const space = agentSpace(a);
        const fill = spaceFill(space, marks, t);
        const label = spaceLabel(space, a) || a.program?.name || a.address;
        const p = a.program;
        const pic = p?.icon
          ? (p.tint
            ? svg(p.icon).size(13).flex_none().text_color(p.color ?? t.foreground)
            : image(p.icon).size(13).flex_none())
          : null;
        const glyph = [...(p?.name ?? "?")][0]?.toUpperCase() ?? "?";
        return h_flex()
          .id(`agent-overflow-${a.address}`)
          .h(31)
          .px(8)
          .gap(8)
          .rounded(radius())
          .items_center()
          .flex_none()
          .when(i === this.agentMenu.at, (el) => el.bg(t.selected))
          .when(i !== this.agentMenu.at && a.focused, (el) => el.bg(wash(t.accent, "10")))
          .when(i !== this.agentMenu.at, (el) => el.hover((s) => s.bg(t.hover)))
          .cursor_pointer()
          .tooltip(presenceLabel(a))
          .on_mouse_down("left", stopPress)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            pick(a);
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            close();
            openOverlay({ mod: "agents-list", kind: "popup", width: 234, frame: "none", props: { menu: { kind: "agent", id: a.address } } });
          })
          .child(marks === "letter"
            ? div().size(18).flex_none().rounded(radius()).bg(wash(fill, "26")).flex().items_center().justify_center()
              .border(1).border_color(wash(fill, "38")).text_size(8).font_semibold().text_color(fill).child(spaceInitials(label))
            : div().size(16).flex_none().rounded(radius()).bg(wash(fill, "24")).flex().items_center().justify_center()
              .border(1).border_color(wash(fill, "38")).child(div().size(6).flex_none().rounded(radius()).bg(fill)))
          .child(h_flex().flex_1().min_w(0).gap(7).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12)
              .when(a.focused, (el) => el.font_medium())
              .text_color(a.focused ? t.foreground : t.muted).child(label))
            .when(Boolean(pic), (el) => el.child(pic))
            .child(div().max_w(96).truncate().text_size(10.5).text_color(t.dim).child(p?.name ?? glyph)))
          .child(this.presenceStatus(t, a));
      }));
  }

  // The popup the counts open: the tabs off that side, nearest last.
  renderHidden(t) {
    const close = () => closeOverlay(props().overlay);
    const allPanes = panes();
    const tabs = (spaces().find((s) => s.active)?.tabs ?? []).filter((tab) => this.hiddenMenu.ids.includes(tab.id));
    const pick = (tab) => { close(); run("tab.select", { id: tab.id }); };
    return v_flex().id("hidden-tabs").track_focus(this.hiddenMenu.focus).w_full().min_h(0).p(5).bg(t.popover)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden().text_size(12.8)
      .when(tabs.length > 9, (el) => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.hiddenMenu.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && tabs.length) {
          this.hiddenMenu.at = (this.hiddenMenu.at + (e.key === "down" ? 1 : tabs.length - 1)) % tabs.length;
          if (tabs.length > 9) this.hiddenMenu.scroll.scroll_to_item(this.hiddenMenu.at);
        } else if (e.key === "enter") { if (tabs[this.hiddenMenu.at]) pick(tabs[this.hiddenMenu.at]); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(tabs.map((tab, i) => {
        const lead = allPanes.find((p) => p.tab === tab.id && p.program?.agent) ?? allPanes.find((p) => p.tab === tab.id);
        const program = lead?.program;
        return h_flex().id(`hidden-tab-${tab.id}`).h(31).px(8).gap(9).rounded(radius()).items_center().flex_none()
          .text_color(i === this.hiddenMenu.at ? t.foreground : t.muted)
          .when(i === this.hiddenMenu.at, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
          .on_click(() => pick(tab))
          .child(div().size(14).flex_none().when(Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14))))
          .child(div().flex_1().min_w(0).truncate().child(tabLabel(tab, lead)))
          .when(tab.status === "working", (el) => el.child(svg("mods/icons/spinner.svg").id(`spin-cb-hidden-${tab.id}`).size(12).flex_none().text_color(t.working).spin(900)))
          .when(tab.status === "blocked" || tab.status === "done", (el) => el.child(div().size(6).flex_none().rounded(radius()).bg(t[tab.status])));
      }));
  }

  // The Files and Changes panel was owned by the sidebar's terminal list.
  // This bar stays mounted in all three sidebar modes, so it now keeps the
  // panel's per-space choice and offers the two buttons everywhere.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  button(id, label, action, tip) {
    const t = native(theme());
    return div()
      .id(id)
      .h(28)
      .px(7)
      .flex_none()
      .flex()
      .items_center()
      .gap(6)
      .rounded(radius())
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(tip, (el) => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action();
      })
      .child(label);
  }

  // Alt+Shift+Up/Down step agents in the order the rail draws while the sidebar
  // is hidden: the next press focuses the next chip and the underline moves with
  // it. With the sidebar shown there is no rail, so the app's own agent order is
  // used and its rows light up instead.
  stepAgent(step, cx) {
    if (sidebarShown()) {
      run(step > 0 ? "agent.next" : "agent.prev");
      return;
    }
    const list = presenceOrder(openAgents());
    if (!list.length) return;
    const at = list.findIndex((a) => a.focused);
    if (at < 0) {
      focusPresence(list[step > 0 ? 0 : list.length - 1]);
    } else {
      focusPresence(list[(at + step + list.length) % list.length]);
    }
    cx.notify();
  }

  // The live state, inline on the chip: a turning ring, a small "!" for blocked,
  // a filled done dot, a hollow idle ring. A corner bead at 9 px read as
  // decoration; on the chip it is the thing the eye scans for.
  presenceStatus(t, a) {
    if (a.status === "working") {
      return svg("mods/icons/spinner.svg").id(`spin-cb-agent-${a.address}`).size(9).flex_none().text_color(t.working).spin(900).tooltip("Working");
    }
    if (a.status === "blocked") {
      return div().size(12).flex_none().rounded(radius()).bg(wash(t.blocked, "24"))
        .text_size(8.5).font_bold().text_color(t.blocked).flex().items_center().justify_center()
        .tooltip("Needs you").child("!");
    }
    if (a.status === "done") {
      return div().size(6).flex_none().rounded(radius()).bg(t.done).tooltip("Finished");
    }
    return div().size(6).flex_none().rounded(radius()).border(1.5).border_color(t.idle ?? t.dim).opacity(0.75).tooltip("Idle");
  }

  // One agent, one chip: its space's own mark and name, its program, then its
  // live state. Every chip says the same things, so a lone agent and a busy
  // space read the same and seven still fit.
  presenceChip(t, a, marks) {
    const space = agentSpace(a);
    const fill = spaceFill(space, marks, t);
    const label = spaceLabel(space, a) || "Agent";
    const p = a.program;
    const glyph = [...(p?.name ?? "?")][0]?.toUpperCase() ?? "?";
    const pic = p?.icon
      ? (p.tint
        ? svg(p.icon).size(12).flex_none().text_color(a.status === "idle" ? t.muted : (p.color ?? t.foreground))
        : image(p.icon).size(12).flex_none())
      : null;
    const tone = a.focused ? t.foreground : t.muted;
    return h_flex()
      .id(`cb-agent-${a.address}`)
      .relative()
      .h(25)
      .px(5)
      .gap(3)
      .flex_none()
      .rounded(radius())
      .border(1)
      .border_color("#00000000")
      .when(a.focused, (el) => el.bg(t.selected).border_color(t.border))
      .when(!a.focused && a.status === "blocked", (el) => el.bg(wash(t.blocked, "12")).border_color(t.border))
      .items_center()
      .cursor_pointer()
      .tooltip(presenceLabel(a))
      .hover((s) => s.bg(t.hover).border_color(t.border))
      .on_mouse_down("left", stopPress)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        focusPresence(a);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "agents-list", kind: "popup", width: 234, frame: "none", props: { menu: { kind: "agent", id: a.address } } });
      })
      .child(marks === "letter"
        ? div().size(16).flex_none().rounded(radius()).bg(wash(fill, "26")).flex().items_center().justify_center()
          .border(1).border_color(wash(fill, "38")).text_size(7.5).font_semibold().text_color(fill).child(spaceInitials(label))
        : div().size(16).flex_none().rounded(radius()).bg(wash(fill, "24")).flex().items_center().justify_center()
          .border(1).border_color(wash(fill, "38")).child(div().size(5).flex_none().rounded(radius()).bg(fill)))
      .when(Boolean(pic), (el) => el.child(pic))
      .when(!pic, (el) => el.child(div().text_size(9.5).font_semibold().text_color(tone).child(glyph)))
      .child(div().min_w(0).max_w(80).truncate().text_size(10.5)
        .when(a.focused, (el) => el.font_medium())
        .text_color(tone).child(label))
      .child(this.presenceStatus(t, a));
  }

  // The hidden-sidebar rail: one chip per agent with its space's name, then the
  // overflow list, then a hairline before the panel controls. The overflow is its
  // own scrollable popup, not the whole find sheet: the row you did not see should
  // be one click away, not a second search.
  presenceStrip(t, list, marks, limit) {
    // A stable slice, like the tab strip: status never reorders a chip and the
    // focused agent never jumps to the end. What does not fit goes to `+N`.
    const shown = list.slice(0, limit);
    const hidden = list.slice(limit);
    const more = hidden.length;
    const hiddenBlocked = hidden.some((a) => a.status === "blocked");
    const hiddenDone = hidden.some((a) => a.status === "done");
    return h_flex()
      .id("cb-agents")
      .h(35)
      .self_end()
      .pb(4)
      .gap(4)
      .items_center()
      .flex_none()
      .children(shown.map((a) => this.presenceChip(t, a, marks)))
      .when(more > 0, (el) => el.child(
        div()
          .id("cb-agents-more")
          .h(22)
          .px(7)
          .flex_none()
          .flex()
          .items_center()
          .gap(5)
          .rounded(radius())
          .border(1)
          .border_color("#00000000")
          .bg(hiddenBlocked ? wash(t.blocked, "18") : wash(t.foreground, "0b"))
          .text_size(10.5)
          .font_medium()
          .text_color(hiddenBlocked ? t.blocked : t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(`${more} more agent${more === 1 ? "" : "s"} · show them`)
          .on_mouse_down("left", stopPress)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({
              mod: "command-bar",
              kind: "popup",
              width: 300,
              height: Math.min(420, hidden.length * 31 + 10),
              frame: "none",
              props: { agents: hidden.map((a) => a.address) },
            });
          })
          .when(hiddenBlocked || hiddenDone, (el) => el.child(div().size(6).flex_none().rounded(radius())
            .bg(hiddenBlocked ? t.blocked : t.done)))
          .child(`+${more}`),
      ))
      .child(div().w(1).h(18).flex_none().bg(t.border).mx(3));
  }

  render(cx) {
    beginPaint();
    try {
      return this.paint(cx);
    } finally {
      endPaint();
    }
  }

  paint(cx) {
    const t = native(theme());
    if (this.agentMenu) return this.renderAgentMenu(t);
    if (this.hiddenMenu) return this.renderHidden(t);
    // The live Omarchy sync starts in init; this is only a fallback for a copy
    // whose init ran while the app was being checked.
    if (!this.nativeSync && !checking()) this.startNativeSync(cx);
    const shown = sidebarShown();
    // The agent marks exist only while the sidebar is hidden; with it shown the
    // fixed Spaces row carries the same readout. The order is the app's own
    // `agents()` order, stable like the tab strip; a status tick repaints a dot,
    // never moves a chip.
    const liveAgents = shown ? [] : presenceOrder(openAgents());
    const agentLimit = presenceLimit(this.frameWidth);
    const root = layout(), w = window();
    // With the sidebar hidden this bar touches the window's left edge; the
    // traffic lights then sit over its first controls, as they do over the
    // sidebar's top row. Leave them the same room.
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && Boolean(root?.traffic_lights) && !shown;
    const allSpaces = spaces();
    const here = allSpaces.find((s) => s.active);
    // The bar says where you are, by the same name the sidebar's row carries.
    const hereName = placeName(here);
    // A worktree is a checkout under its repo's space, so its tile is that
    // space's tile; the name stays the branch the work is on.
    const markHere = markSpace(here, allSpaces);
    const markName = placeName(markHere) ?? hereName;
    // The sidebar keeps each place's avatar colour by space id; use the same one
    // so the bar's tile is the space's icon, not the app's.
    // The mark follows Settings > Look, as the sidebar's does: a theme-coloured
    // chip for Color, the two-letter tinted tile for Letter.
    const marks = layoutOptions().space_marks ?? "color";
    const fill = spaceFill(markHere, marks, t);
    const panel = find(layout(), "panel"), body = find(layout(), "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(here, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return div().id(`cb-panel-${id}`).size(28).flex_none().mb(4)
        .flex().items_center().justify_center().rounded(radius())
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(label)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        })
        .child(svg(icon).size(14));
    };
    // The command palette lives on the bar's right edge beside the panels, so
    // it stays in reach with the sidebar hidden and never crowds the footer.
    const paletteButton = div().id("cb-palette").size(28).flex_none().mb(4)
      .flex().items_center().justify_center().rounded(radius())
      .bg(t.chrome).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Command palette")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("command-bar.open_palette");
      })
      .child(svg("mods/command-bar/list.svg").size(14));

    // The space's tabs, drawn as folder tabs on the bar: the active one takes
    // the terminal's own background (and a full-screen program's colour), with
    // small feet bending its base out into the bar. Wheel switches, drag
    // reorders, a double click renames, a right click opens the tab menu.
    const shownTabs = here?.tabs ?? [];
    const active = shownTabs.findIndex((c) => c.active);
    this.shown = shownTabs;
    // Keep the measured widths of the tabs that are still here.
    const ids = new Set(shownTabs.map((c) => c.id));
    for (const id of this.widths.keys()) if (!ids.has(id)) this.widths.delete(id);
    if (!shownTabs.length) {
      this.measuring?.cancel();
      this.measuring = null;
      this.edges = { left: [], right: [] };
    }
    if (active >= 0 && (shownTabs[active].id !== this.activeTab || active !== this.activeIndex)) {
      this.activeTab = shownTabs[active].id;
      this.activeIndex = active;
      this.scroll.scroll_to_item(active);
    }
    const shape = `${[...ids].join("|")}|${active}`;
    if (shape !== this.shape) { this.shape = shape; this.measureTries = 0; this.measure(cx); }
    const stop = (_e, cx) => cx.stop_propagation();
    // A lone pane or a zoomed one gives the tab its colour.
    const onSheet = panes().filter((p) => p.tab === shownTabs[active]?.id);
    const sheetColor = (onSheet.find((p) => p.zoomed) ?? (onSheet.length === 1 ? onSheet[0] : null))?.program_background ?? null;
    const sheetInk = sheetColor && inkOn(sheetColor);
    const closeInk = sheetColor && mix(sheetColor, sheetInk, 0.78);
    const tabItem = (c, i) => {
      const lead = panes().find((p) => p.tab === c.id && p.program?.agent) ?? panes().find((p) => p.tab === c.id);
      const program = lead?.program;
      const name = tabLabel(c, lead);
      const programSheet = c.active && sheetColor;
      const ink = c.active ? sheetInk ?? t.foreground : t.muted;
      const tab = h_flex()
        .id(`cb-tab-${c.id}`)
        .h(35)
        .px(13)
        .gap(7)
        .rounded_t(radius())
        .items_center()
        .flex_none()
        .text_size(12.5)
        .when(c.active, (el) => el.bg(sheetColor ?? t.background).font_medium())
        .when(!programSheet, (el) => el.hover((s) => s.bg(t.hover)))
        .text_color(ink)
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.pressed = i;
          if (e.click_count === 2) openPrompt({ title: "Rename tab", value: c.named ? c.name : "", command: { name: "tab.rename", args: { id: c.id } } });
        })
        .on_mouse_up("left", () => {
          const from = this.pressed;
          this.pressed = null;
          if (from !== null && from !== i && shownTabs[from]) run("tab.move", { id: shownTabs[from].id, index: here.tabs.findIndex((x) => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "workspace-menu", kind: "popup", width: 200, frame: "none", props: { tab: "tab", target: { id: c.id, space: here.id } } });
        })
        .when(Boolean(program?.icon), (el) => el.child(div().flex_none().opacity(c.active ? 1 : 0.6)
          .child(program.tint ? svg(program.icon).size(14).text_color(ink) : image(program.icon).size(14))))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(Boolean(c.zoomed), (el) => el.child(svg("mods/pane/unzoom.svg").size(12).flex_none().text_color(t.accent)))
        .when(c.status === "working", (el) => el.child(svg("mods/icons/spinner.svg").id(`spin-cb-tab-${c.id}`).size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", (el) => el.child(div().size(6).flex_none().rounded(radius()).bg(t[c.status])))
        .when(c.active, (el) =>
          el.child(
            div()
              .id(`cb-close-${c.id}`)
              .flex_none()
              .text_color(closeInk ?? t.dim)
              .hover((s) => s.text_color(ink))
              .tooltip("Close tab")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                closeTab(c, here);
              })
              .child(svg("mods/pane/close.svg").size(12)),
          ),
        );
      return h_flex()
        .id(`cb-tab-slot-${c.id}`)
        .relative()
        .h(35)
        .items_start()
        .flex_none()
        .when(c.active, (el) => el.px(9))
        // A rename or status dot on this or an earlier tab can push the active one out.
        .on_size_change((size, cx) => {
          this.widths.set(c.id, size.width / (settings().zoom ?? 1));
          if (i <= active) { this.scroll.scroll_to_item(active); cx.notify(); }
          this.measure(cx);
        })
        .child(div().absolute().left(0).top(9).bottom(9).w(1).rounded(radius()).bg(wash(t.foreground, "1a")))
        .child(tab)
        .when(c.active, (el) => el.child(svg("mods/icons/foot-left.svg").size(9).absolute().bottom(0).left(0).text_color(sheetColor ?? t.background)))
        .when(c.active, (el) => el.child(svg("mods/icons/foot-right.svg").size(9).absolute().bottom(0).right(0).text_color(sheetColor ?? t.background)));
    };

    const hiddenLeft = this.edges.left.filter((id) => ids.has(id));
    const hiddenRight = this.edges.right.filter((id) => ids.has(id));
    // How many tabs are off that side; a click lists them.
    const more = (side, hidden) => div().h(35).self_end().flex_none().flex().items_center()
      .when(side === "left", (el) => el.mr(4)).when(side === "right", (el) => el.ml(4).mr(6))
      .child(h_flex().id(`cb-more-${side}`).h(22).px(7).items_center().rounded(radius()).text_size(11.5).font_medium()
        .bg(t.raised).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(`${hidden.length} more tabs`)
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "command-bar", kind: "popup", width: 220,
          height: Math.min(310, hidden.length * 31 + 10), frame: "none", props: { hidden } }))
        .child(side === "left" ? `‹ ${hidden.length}` : `${hidden.length} ›`));

    return h_flex()
      .id("command-bar")
      .h(46)
      .w_full()
      .pl(lights ? 76 : 12)
      .pr(12)
      .gap(12)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .on_size_change((size, cx) => {
        // Window px in, layout px out: the chip cap is written at zoom 1.
        const next = size.width / (settings().zoom ?? 1);
        if (Math.abs(next - this.frameWidth) < 24) return;
        this.frameWidth = next;
        cx.notify();
      })
      .on_mouse_up("left", () => { this.pressed = null; })

      // With the sidebar hidden the mark and the control that brings it back
      // stay in the top-left corner; the search itself lives in the sidebar's
      // top row, but the mark still opens the find sheet from here.
      .when(!shown, (el) => el.child(
        h_flex()
          .h(35)
          .flex_none()
          .self_end()
          .gap(4)
          .items_center()
          .child(
            div()
              .id("cb-home")
              .size(28)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(radius())
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Search · alt F")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                run("command-bar.open_sheet");
              })
              .child(svg("mods/icons/search.svg").size(14)),
          )
          .child(
            div()
              .id("cb-sidebar-show")
              .size(28)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(radius())
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Show the sidebar")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                toggleSidebar();
              })
              .child(svg("mods/icons/sidebar.svg").size(15)),
          )
      ))

      // Where you are.
      .child(
        h_flex()
          .id("cb-identity")
          .h(35)
          .self_end()
          .gap(8)
          .items_center()
          .flex_none()
          .child(marks === "letter"
            ? div()
              .size(18)
              .flex_none()
              .rounded(radius())
              .bg(wash(fill, "26"))
              .flex()
              .items_center()
              .justify_center()
              .border(1)
              .border_color(wash(fill, "38"))
              .text_size(8.5)
              .font_semibold()
              .text_color(fill)
              .child(spaceInitials(markName))
            : div()
              .size(18)
              .flex_none()
              .rounded(radius())
              .bg(wash(fill, "24"))
              .border(1)
              .border_color(wash(fill, "38"))
              .flex()
              .items_center()
              .justify_center()
              .child(div().size(7).flex_none().rounded(radius()).bg(fill)))
          .child(div().max_w(180).truncate().font_medium().text_color(t.foreground).child(hereName ?? "Workspace"))
      )

      .child(
        h_flex()
          .id("cb-tabs")
          .flex_1()
          .min_w(0)
          .h_full()
          .items_end()
          .gap(3)
          // Tabs scrolled off either end are counted in a pill; a click lists them.
          .when(hiddenLeft.length > 0, (el) => el.child(more("left", hiddenLeft)))
          .child(
            div()
              .relative()
              .flex_initial()
              .min_w(0)
              .h_full()
              .child(
                h_flex()
                  .id("cb-tab-scroll")
                  .h_full()
                  .min_w(0)
                  .items_end()
                  .gap(0)
                  .overflow_x_scroll()
                  .track_scroll(this.scroll)
                  .on_scroll_wheel((e) => this.wheel(e))
                  .on_size_change((_size, cx) => {
                    if (active < 0) return;
                    this.scroll.scroll_to_item(active);
                    this.measure(cx);
                    cx.notify();
                  })
                  .children(shownTabs.map(tabItem)),
              ),
          )
          .when(hiddenRight.length > 0, (el) => el.child(more("right", hiddenRight)))
          .child(
            div()
              .h(35)
              .flex_none()
              .flex()
              .items_center()
              .child(
                div()
                  .id("cb-tab-new")
                  .size(28)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(radius())
                  .text_color(t.dim)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip("New tab")
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    openOverlay({ mod: "workspace-new-menu", kind: "popup", width: 250, frame: "none" });
                  })
                  .child(svg("mods/icons/plus.svg").size(14)),
              ),
          ),
      )

      // The view controls: the panels belong beside the tabs, and the bar is
      // always mounted even when the sidebar is hidden.
      .child(
        h_flex()
          .id("cb-right")
          .h(35)
          .self_end()
          .gap(6)
          .items_center()
          .flex_none()
          .when(!shown && liveAgents.length > 0, (el) => el.child(this.presenceStrip(t, liveAgents, marks, agentLimit)))
          .when(enabled.includes("files"), (el) => el.child(panelButton("files", "Files", "mods/files/file.svg")))
          .when(enabled.includes("changes"), (el) => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
          .child(paletteButton)
      );
  }
}
