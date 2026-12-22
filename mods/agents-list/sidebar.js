// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
// A viewed done agent stays in Done until left.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, machines, run, exec, hc, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, layoutOptions, watchFolder, notify, settings } from "herdr";
import {
  Workspace, wash, place, norm, tidyPath, base, inWorktrees, removingList, removalOf, setRemovalFailure, clearRemovalFailure,
  pinnedList, pinnedRepo, isPinned, checkouts, dropGitCache, worktreeTree, spaceColor, RANK, MARK,
  pinLabel, folderColor, placeCount, spaceDot, spaceInitials,
  onGitRefresh, takeGitAsk, touchWorkspace, listedCheckouts, pictureKey,
  beginPaint, endPaint, frameCache, spaceRecord, pinSpace, persistWorkspace, spaceRead, inside,
  checkoutRecordOf, groupKeyOf, worktreeSiblings, movePathWithin, machineIndexOf,
  orderedPaths, orderedPlaces, ribbonPins, agentFolders, dedupeSessions, SEP, programTile,
  placeBadge, shortcutOf
} from "./workspace-engine.js";
import { native, radius } from "./native.js";

// Close a space once. A deleted folder and a removed checkout are noticed by
// more than one sweep at the same moment; the first claim closes it, the rest
// skip instead of asking the app to close a space that is already gone (which
// posts a "space.close failed" toast that stays on screen).
function closeSpace(id) {
  if (!id || !spaces().some((s) => s.id === id)) return false;
  const now = Date.now();
  const claims = shared("space.closing") ?? {};
  if (claims[id] && now - claims[id] < 15000) return false;
  const next = { ...claims, [id]: now };
  for (const [key, at] of Object.entries(next)) if (now - at > 60000) delete next[key];
  setShared("space.closing", next);
  run("space.close", { id, confirmed: true });
  return true;
}

// The block that shows a given mod, and the column around it.
function columnOf(node, mod, parent = null) {
  if (node?.content?.mod === mod) return parent;
  for (const child of node?.children ?? []) {
    const found = columnOf(child, mod, node);
    if (found) return found;
  }
  return null;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// A checkout's row while git works on it, and after a failed attempt. The row
// keeps its place in both cases: "gone" must never mean "asked and forgot".
const removalTag = (t, removal) => {
  if (!removal) return null;
  if (removal.status === "removing") {
    return h_flex().flex_none().gap(5).items_center()
      .child(svg("mods/icons/spinner.svg").size(10).flex_none().text_color(t.dim).spin(900))
      .child(div().text_size(10).text_color(t.dim).child("Removing…"));
  }
  return h_flex().flex_none().gap(4).items_center().tooltip(removal.error)
    .child(div().text_size(10).text_color(t.blocked).child("Couldn't remove"));
};

// The list's bar: this far in from the top and bottom, and the width of the
// lane the pointer can grab (the thumb itself is thinner).
const BAR_INSET = 3;
const BAR_LANE = 9;
const BAR_WIDTH = 3;

// A watch event counts when it can change the branch, the ahead/behind counts,
// or the checkout list. The index, the object store and a file save do not.
// A batch that names the git dir itself means the whole dir changed.
function gitTouched(paths, dir) {
  if (!Array.isArray(paths)) return true;
  if (!paths.length) return false;
  const root = norm(dir).replace(/\/+$/, "");
  for (const raw of paths) {
    const p = norm(raw).replace(/\/+$/, "");
    if (p === root) return true;
    if (!p.startsWith(`${root}/`)) continue;
    const rel = p.slice(root.length + 1);
    if (rel === "HEAD" || rel === "config" || rel === "packed-refs") return true;
    if (rel === "refs" || rel.startsWith("refs/")) return true;
    if (rel === "worktrees" || rel.startsWith("worktrees/")) return true;
  }
  return false;
}

// A dialog the sidebar opens takes the keyboard; the flag tells init to ask for
// it back when the dialog closes, so the list never loses the person.
const sidebarDialog = (overlay) => {
  setShared("sidebar.dialog", Date.now());
  openOverlay({ frame: "none", ...overlay });
};

// Two states: the sidebar at its remembered width, or hidden. An old
// rail-width memory is ignored so showing never opens a squeezed list.
function toggleSidebar() {
  const sidebar = find(layout(), "sidebar");
  if (!sidebar) return;
  if (sidebar.hidden) {
    const saved = shared("sidebar.width") ?? 223;
    run("layout.show", { id: "sidebar" });
    run("layout.resize", { id: "sidebar", px: saved < 160 ? 223 : saved });
    return;
  }
  setShared("sidebar.width", sidebar.size?.px ?? 223);
  run("layout.hide", { id: "sidebar" });
}

// Swap the sidebar with the work column, and the panel with the terminal pane.
function flipLayout() {
  const tree = JSON.parse(JSON.stringify(layout() ?? {}));
  if (!Array.isArray(tree.children) || tree.children.length < 2) return;
  tree.children.reverse();
  const body = find(tree, "work-body");
  if (body?.type === "row" && Array.isArray(body.children) && body.children.length > 1) body.children.reverse();
  const panel = find(tree, "panel");
  if (panel) {
    // A hidden panel's live width is its collapsed sliver; keep the real one.
    if (!panel.hidden && (panel.size?.px ?? 0) >= (panel.min ?? 0)) setShared("panel.width", panel.size.px);
    else if ((panel.size?.px ?? 0) < (panel.min ?? 0)) panel.size.px = shared("panel.width") ?? 368;
  }
  run("layout.set", { layout: tree });
}

// Closing the last terminal of a space opens a fresh shell in that same space
// first, so Herdr never jumps to another space's terminal.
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

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// localStorage is a cache an older version (or a bad write) may have left in a
// shape this build doesn't expect. A broken value must not stop the sidebar
// from loading: read it as absent instead.
function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
const storedObject = (key) => {
  const value = stored(key, {});
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};
const storedArray = (key) => {
  const value = stored(key, []);
  return Array.isArray(value) ? value : [];
};

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

// "t1kn" is how Herdr points at a terminal, not a name: a program that has not
// said what it is doing yet leaves its live title as the address, and a row
// named after the address reads as a bug. Such a title says nothing.
const isAddress = (s) => typeof s === "string" && /^[a-z]{1,3}\d[a-z0-9]{0,4}$/i.test(s);

function title(tab, l, a) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const own = clean(a?.title) || clean(a?.tab_name);
  const telling = live && live !== prog && !isAddress(live) && live !== l?.terminal && !/^[~/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  // A tab someone named is their name for it and always wins.
  if (tab.named && tab.name !== prog) return tab.name;
  if (telling) return live;
  // The agent's own report ("OC | Synthetic cursor first") names the row when
  // the terminal has not said anything useful, before a bare program name.
  if (own && !isAddress(own) && own !== a?.address) return own;
  return tab.name;
}
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The word a state says in a tooltip.
const STATE = { working: "working", blocked: "needs you", done: "done", idle: "idle" };

// The agent's icon from the app's program table: a one-color glyph or a picture.
// A tinted glyph keeps the program's own colour: it is the program's mark, not
// theme text, and it must look the same in every theme.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A count in a quiet pill. The number should read at a glance, not disappear
// into a row of labels.
const countPill = (t, n, tone = null) => div().flex_none().min_w(18).h(16).px(5).rounded(radius())
  .bg(tone ? wash(tone, "16") : wash(t.foreground, "0a"))
  .border(1).border_color(tone ? wash(tone, "24") : wash(t.foreground, "0c"))
  .text_size(10).font_medium().text_color(tone ?? t.muted).flex().items_center().justify_center().child(String(n));

// The activity readout on the fixed "Spaces" row: that row already gathers every
// place, so it is the one place worth showing what the agents in them need. The
// same theme colours keep the sidebar and the find sheet's chips in agreement.
const activityReadout = (t) => {
  const all = agents();
  const blocked = all.filter((a) => a.status === "blocked").length;
  const working = all.filter((a) => a.status === "working").length;
  const done = all.filter((a) => a.status === "done").length;
  if (blocked) return div().h(20).px(7).flex_none().flex().items_center().gap(6).rounded(radius())
    .bg(wash(t.blocked, "26")).text_size(10).font_semibold().text_color(t.blocked)
    .child(`!  ${blocked} need${blocked === 1 ? "s" : ""} you`);
  if (working) return h_flex().flex_none().gap(5).items_center().text_size(10).text_color(t.working)
    .child(svg("mods/icons/spinner.svg").size(11).spin(900)).child(String(working));
  if (done) return h_flex().flex_none().gap(5).items_center().text_size(10).text_color(t.done)
    .child(div().size(6).rounded(radius()).bg(t.done)).child(String(done));
  return h_flex().flex_none().gap(5).items_center().text_size(10).text_color(t.dim)
    .child(svg("mods/icons/circle-check.svg").size(11)).child("All clear");
};

export class Sidebar extends Workspace {
  init(_props, cx) {
    // A menu takes the keyboard from the moment it opens. Its handle has to be
    // made here: one made during render would be dropped on the next repaint.
    if (props()?.menu) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      // "Remove worktree" follows the shared sticky record, which already knows
      // a checkout after its shell `cd`s: a menu open runs no git of its own.
      const menu = props()?.menu ?? {};
      if (menu.kind === "space") {
        const s = spaces().find((x) => x.id === menu.id);
        this.linked = s ? this.isWorktree(s) : false;
      }
      return; // a menu draws and acts, nothing more
    }
    // Pins, removals and the step state are the find sheet's too: one copy.
    this.initShared(cx);
    // The keyboard in the sidebar: Alt+B hands it here and takes it back. The
    // rows it moves through are collected on each render, in the order drawn.
    this.handle = cx.focus_handle();
    // The list scrolls here (see `scroller`): the app's bar cannot be made
    // thin or accented from a mod, so this one is drawn instead of it.
    this.scrollTop = 0;
    this.viewH = {};     // the list's viewport height, per view
    this.contentH = {};  // everything inside it, per view
    this.rowH = {};      // each row's height, per view: how reveal knows where one is
    this.pad = {};       // the list's own top padding, per view
    this.bar = null;     // the drawn thumb's geometry, read by the pointer
    this.barDrag = null; // the grab that owns the pointer, while one does
    this.barHover = false;
    this.sel = null;
    this.entries = [];
    // The shared walk counter: the app's Ctrl+J/K binding bypasses a focused
    // panel, so the sidebar writes the step and its own watcher reads it back.
    this.moves = 0;
    // Commands relayed by the always-mounted command bar: the host delivers a
    // mod's commands to shown copies only, so a hidden sidebar would otherwise
    // lose every key bound to it. Start at the current token so a command sent
    // before this copy existed is not replayed here.
    this.cmdSeen = shared("agents.command")?.n ?? 0;
    // Focus is claimed a moment before the window answers `is_focused()`, so the
    // style follows this flag: set the instant Alt+B lands, never a frame late.
    this.kbd = false;
    this.kbdSeen = false;
    // A press outside the list ends keyboard mode, even where the app leaves the
    // focus where it was (the footer, a tab bar, the background): the press is
    // the person's answer, and nothing inside the panel happened.
    this.blurred = false;
    // The terminal the sidebar took the keyboard from. The app's model still
    // names the pane it thinks is focused, so `pane.focus {pane}` can no-op;
    // the terminal-targeted path is what actually puts the keyboard back.
    this.returnTerminal = null;
    // Until this moment a claim is in flight: the look must not flicker while
    // the window catches up with the focus the press just asked for.
    this.pendingUntil = 0;
    // Keys that act on the sidebar — its focus, a space, and the worktree
    // dialogs the space menu opens — arrive through the root view's loop in
    // main.js and land in `command()` below. That loop is the one the host
    // delivers `<mod>.<command>` to. The dialogs are the same ones the menu
    // uses, so a key never lands somewhere right-click cannot.
    // A dialog opened from here hands the keyboard to the pane behind it when it
    // closes. Take it back: removing a worktree must leave the person in the
    // list, not in a terminal.
    this.overlayAt = shared("overlay.closed");
    // Alt+B is handled by the always-mounted command bar, which is the only
    // copy left when the sidebar is hidden; it leaves a token here. The token
    // lives on the instance, not in the timer's closure: a hot reload can leave
    // an older timer running, and two passes would focus and then leave again.
    this.focusAt = shared("sidebar.focus");
    // A focus token written just before this copy mounted (the bar opening a
    // hidden sidebar) is still ours to answer, so Alt+B never waits for the
    // next pass of the scan timer.
    if (this.focusAt && Date.now() - this.focusAt < 500) cx.timer.after(0, (cx) => this.focusSidebar(cx));
    cx.timer.every(30, (cx) => {
      try {
      this.watchJob(cx);
      this.watchCommands(cx);
      // A hidden sidebar cannot hold the keyboard; when it is hidden by
      // anything but a focus claim, hand the keyboard back.
      // A claim in flight owns the moment: Alt+B may be opening the panel right
      // now, and the layout has not answered yet.
      const side = find(layout(), "sidebar");
      // Remember the width the person gave it, once it settles: a hidden column
      // opens at the latest size, not the one it had at the last hide, and the
      // bar's show never has to guess. Two equal reads keep a drag from writing
      // shared state on every pixel.
      const width = side && !side.hidden ? side.size?.px : null;
      const settled = typeof width === "number" && width >= 160;
      if (settled && this.widthSeen === width && shared("sidebar.width") !== width) setShared("sidebar.width", width);
      this.widthSeen = settled ? width : null;
      if (this.kbd && Date.now() > this.pendingUntil && (!side || side.hidden)) this.leave(cx);
      const asked = shared("sidebar.focus");
      if (asked !== this.focusAt) {
        this.focusAt = asked;
        this.focusSidebar(cx);
      }
      const now = shared("overlay.closed");
      if (now === this.overlayAt) return;
      this.overlayAt = now;
      const at = shared("sidebar.dialog");
      // Stale flag: a dialog that never reported back must not steal a later one.
      if (!at || Date.now() - at > 60000) return;
      setShared("sidebar.dialog", null);
      this.blurred = false;
      this.kbd = true;
      this.kbdSeen = false;
      this.pendingUntil = Date.now() + 1000;
      if (!(this.entries ?? []).some((e) => e.key === this.sel)) this.sel = this.focusKey();
      this.reclaim(cx);
      cx.notify();
      } catch (e) {
        console.log(`agents-list timer: ${e}`);
      }
    });
    this.folded = new Set();
    // "Helpers: folded" folds an agent that has helpers until the person opens
    // it; from then on their own fold is the one that sticks.
    this.helperTouched = new Set();
    // Git, checkouts and the per-space record live on the shared picture
    // (bindWorkspace). This copy only watches and scans.
    this.watching = new Set(); // folders already watched for git changes
    this.watchQueued = false;  // a burst of changes waits for one read
    // Machines as only hc knows them: connected, needs a login, unreachable.
    this.hcMachines = [];
    this.reconnecting = storedObject("agents.reconnecting");
    for (const state of Object.values(this.reconnecting)) if (state && typeof state === "object") state.busy = false;
    this.machinesFolded = new Set(storedArray("agents.machines.folded"));
    this.machinesAt = 0; // when the check that holds machinesRunning began
    this.machinesGen = 0;
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    this.gitBusy = new Set();
    this.pressed = null; // a space being dragged
    this.over = null;   // the space row under the pointer
    this.pressSect = null; // the section it started in: drops stay inside it
    this.publishedKb = null; // what "sidebar.kb" last said
    this.ids = "";
    this.createdAt = 0; // the worktree.createdAt last drawn
    this.createdSeen = 0; // the one last handed to a git scan
    this.jobAt = 0; // the removal last taken from the worktrees dialog
    this.gitRunning = false;
    this.gitStartedAt = 0; // when the pass that holds the flag began (watchdog)
    this.gitGen = 0;       // bumped when a held pass is abandoned
    this.gitAgain = false;
    this.gitForce = false;
    // The sheet asks this copy to read. It is the one that stays mounted.
    this.scanCx = cx;
    onGitRefresh(() => {
      const ask = takeGitAsk();
      this.refreshGit(this.scanCx, ask.force, ask.live);
    });
    this.refreshGit(cx, true);
    cx.timer.every(4000, (cx) => this.refreshGit(cx));
    // A removed checkout is hidden by the picture at once; this takes the empty
    // space away too, after the same few seconds a deleted folder gets.
    this.goneAt = new Map();
    cx.timer.every(1000, (cx) => this.sweepRemoved(cx));
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = storedObject("changed");
    this.pendingPins = storedArray("pins");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    // The age labels are drawn in minutes, so one repaint a minute is enough:
    // a half-minute tick redrew the window for a number that had not moved.
    this.minute = Math.floor(Date.now() / 60000);
    cx.timer.every(1000, (cx) => {
      const now = Math.floor(Date.now() / 60000);
      if (now === this.minute) return;
      this.minute = now;
      cx.notify();
    });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (dirty) {
      // Gone and old: the list alone is empty right after a start.
      const listed = new Set(list.map((a) => a.address));
      for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
      this.changedDirty = true;
    }
    // Status ticks must not write localStorage on the paint that drew them.
    if (!this.changedDirty || now - (this.changedWrite ?? 0) < 1000) return;
    this.changedDirty = false;
    this.changedWrite = now;
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  // Forget the places inside a folder that just changed, so the next read is
  // theirs and everything else stays cached. A worktree's folder is not inside
  // its main checkout, so a change to the repo also drops the git remembered
  // for every checkout of that repo.
  invalidate(dir) {
    const d = norm(dir).replace(/\/+$/, "");
    const inside = (f) => {
      const p = norm(f);
      return p === d || p.startsWith(`${d}/`);
    };
    for (const key of Object.keys(this.gitAt ?? {})) {
      const folder = key.split(SEP)[1] ?? "";
      const rec = this.git?.[key];
      const repo = rec?.repo ? (rec.repo.split(SEP)[1] ?? "") : "";
      if (inside(folder) || (repo && norm(repo) === d) || (rec?.root && norm(rec.root) === d)) delete this.gitAt[key];
    }
    // A checkout list only changes for the repo the folder belongs to: the one
    // whose checkout holds it, or whose name the worktrees folder carries.
    const wt = d.match(/^(.*\/worktrees)\/([^/]+)/);
    for (const key of Object.keys(this.treesAt ?? {})) {
      const main = key.split(SEP)[1] ?? "";
      if (inside(main) || norm(main) === d || (wt && base(main) === wt[2])) delete this.treesAt[key];
    }
    dropGitCache(d);
  }

  // The host order is what keyboard cycling walks. Skip the call when the list
  // has not moved: rendering asks for it every frame.
  publishOrder(addresses) {
    const next = addresses.join("\u0000");
    if (next === this.agentOrder) return;
    this.agentOrder = next;
    setAgentOrder(addresses);
  }

  refreshMachines(cx) {
    // `hc` can answer nothing just as a scan can (see refreshGit): a hung check
    // must not leave the machine list stale for the rest of the session.
    if (this.machinesRunning) {
      if (Date.now() - (this.machinesAt ?? 0) < 30_000) return;
      console.log("agents-list: a machine check has held for 30s; abandoning it");
      this.machinesGen = (this.machinesGen ?? 0) + 1;
      this.machinesRunning = false;
    }
    this.machinesRunning = true;
    this.machinesAt = Date.now();
    const gen = this.machinesGen ?? 0;
    cx.spawn(async (cx) => {
      let next = this.hcMachines;
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) next = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
      } catch {}
      // A later check owns the flag now; this answer is stale, not news.
      if (gen !== (this.machinesGen ?? 0)) return;
      this.machinesRunning = false;
      if (JSON.stringify(next) === JSON.stringify(this.hcMachines)) return;
      this.hcMachines = next;
      cx.notify();
    });
  }

  // A machine that was rebuilt or replaced answers with another core: its
  // identity no longer matches, and it has to be paired again under the same name.
  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = (this.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    localStorage.setItem("agents.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("agents.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        await ask(args);
        this.machinesFolded.delete(name);
        localStorage.setItem("agents.machines.folded", JSON.stringify([...this.machinesFolded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e?.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("agents.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // Watch a repo's git directory, not its working tree. Agents write source
  // files constantly; the list only changes when HEAD, a ref, or a worktree
  // record does. `scope` is the working tree those records belong to.
  // A burst is read once after it settles, not per file.
  watchRepo(cx, key, dir, scope = dir) {
    if (this.watching.has(key)) return;
    this.watching.add(key);
    cx.spawn(async (cx) => {
      for (;;) {
        let paths;
        try {
          paths = await watchFolder(dir);
        } catch {
          // A folder that can't be watched keeps the timer as its clock, and a
          // later scan may arm the watch again (a mount that came back, a tree
          // that got smaller). Leaving the key set made the failure permanent.
          this.watching.delete(key);
          return;
        }
        if (!gitTouched(paths, dir)) continue;
        this.invalidate(scope);
        if (this.watchQueued) continue;
        this.watchQueued = true;
        cx.timer.after(50, (cx) => {
          this.watchQueued = false;
          this.refreshGit(cx);
        });
      }
    });
  }

  // A place whose git has never been read. A cd into a new folder is one of
  // these, and it should not wait for the timer.
  folderMissing(ps) {
    if (!this.gitAt) return true;
    for (const s of frameCache("spaces", spaces)) {
      for (const folder of [place(s, ps), s.folder]) {
        if (!folder) continue;
        if (this.gitAt[`${s.machine ?? ""}${SEP}${tidyPath(folder)}`] == null) return true;
      }
    }
    return false;
  }

  forgetRepo(main) {
    if (main) dropGitCache(main);
  }

  // Branch, ahead/behind and whether a checkout is a linked worktree: the two
  // git calls the default spaces list makes, cached per place for a while.
  // One scan at a time. A second request, from a watch or a new space, waits
  // and runs once more when this one finishes, instead of a pile of them.
  //
  // A scan that never comes back must not freeze the panel for the session: the
  // app can take an `exec` before its core is ready and answer nothing, and the
  // flag then stayed up until the next restart (no branch, no worktree record,
  // a checkout reading as a space of its own). Ninety seconds is longer than any
  // pass should take; the abandoned pass is fenced by `gitGen` so it cannot prune
  // or persist over the one that replaces it.
  refreshGit(cx, force = false, live = false) {
    // The sticky worktree record is what keeps a repo bound: the scan runs
    // wherever the person is, and the per-folder TTL (30 s) with the git
    // directory watch keeps it from being a subprocess storm.
    if (this.gitRunning) {
      if (Date.now() - (this.gitStartedAt ?? 0) < 90_000) {
        this.gitAgain = true;
        if (force) this.gitForce = true;
        if (live) this.gitLive = true;
        return;
      }
      console.log("agents-list: a git scan has held for 90s; abandoning it");
      this.gitGen = (this.gitGen ?? 0) + 1;
      this.gitRunning = false;
    }
    this.gitRunning = true;
    this.gitStartedAt = Date.now();
    this.gitLive = live;
    const gen = this.gitGen ?? 0;
    cx.spawn(async (cx) => {
      let pass = force;
      try {
        do {
          this.gitAgain = false;
          this.gitForce = false;
          await this.scanGit(cx, pass, gen);
          pass = this.gitForce;
        } while (this.gitAgain && gen === (this.gitGen ?? 0));
      } finally {
        const mine = gen === (this.gitGen ?? 0);
        if (mine) this.gitRunning = false;
        const againLive = this.gitLive;
        this.gitLive = false;
        if (this.gitAgain && mine) this.refreshGit(cx, this.gitForce, againLive);
      }
    });
  }

  async scanGit(cx, force, gen = this.gitGen ?? 0) {
    const ps = panes();
    const all = frameCache("spaces", spaces);
    const stale = () => gen !== (this.gitGen ?? 0);
    const seen = new Set();
    const jobs = [];
    // Where a space is now *and* where it was made: a worktree's shell can cd
    // anywhere, and the folder it was made in is what keeps it a checkout.
    for (const s of all) {
      for (const folder of [...new Set([place(s, ps), s.folder].filter(Boolean))]) {
        const key = `${s.machine ?? ""}${SEP}${tidyPath(folder)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push({ machine: s.machine ?? null, folder, key });
      }
    }
    // An agent's session can move into a checkout of a repo no space stands in.
    // Read that folder too, so the checkout is listed and the agent can be drawn
    // under it without moving the space it came from.
    for (const folder of agentFolders().values()) {
      const key = `${SEP}${tidyPath(folder)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({ machine: null, folder, key });
    }
    // A pinned place is still a place: its repo stays read while its space is
    // closed, so its checkouts stay listed — and a space opened there binds at
    // once, from the answer this scan already has.
    for (const p of pinnedList()) {
      if (!p.folder) continue;
      const key = `${p.machine ?? ""}${SEP}${tidyPath(p.folder)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({ machine: p.machine ?? null, folder: p.folder, key });
    }
    // A sticky worktree record keeps its repo's checkout list alive even when no
    // space stands in the main checkout: reading the main folder is what keeps
    // that list fresh, and a fresh list without the checkout is how a removed
    // worktree is known (and stays known while its space is still open).
    const stickyRepos = new Set();
    for (const rec of Object.values(this.spacePins ?? {})) {
      if (!rec?.isWorktree || !rec.groupKey) continue;
      stickyRepos.add(rec.groupKey);
      const at = rec.groupKey.indexOf(SEP);
      const on = rec.groupKey.slice(0, at) || null;
      const main = rec.groupKey.slice(at + 1);
      if (!main) continue;
      const key = `${on}${SEP}${tidyPath(main)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({ machine: on, folder: main, key });
    }
    let changed = false;
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const i = cursor++;
        if (i >= jobs.length) return;
        if (await this.probeGit(cx, jobs[i], force)) changed = true;
      }
    };
    const width = Math.min(4, jobs.length);
    if (width) await Promise.all(Array.from({ length: width }, () => worker()));
    // An abandoned pass returns to a newer one's picture: it may not prune what
    // the new pass has already read, nor write its records or its state.
    if (stale()) return;
    for (const key of Object.keys(this.git)) if (!seen.has(key)) {
      delete this.git[key];
      changed = true;
    }
    // A repo nobody stands in any more keeps no checkout list. This also drops
    // a list written by an older build under a key this one cannot address. A
    // pin is a place: its repo keeps its list even with no space in it.
    const repos = new Set(Object.values(this.git).map((g) => g?.repo).filter(Boolean));
    for (const p of pinnedList()) {
      const repo = pinnedRepo(p, this.git);
      if (repo) repos.add(repo);
    }
    for (const repo of stickyRepos) repos.add(repo);
    for (const key of Object.keys(this.trees ?? {})) {
      if (repos.has(key)) continue;
      delete this.trees[key];
      delete this.treesAt?.[key];
      changed = true;
    }
    // Fold each read into its space's sticky record. This is the only writer of
    // `workspace.spacePins`, and it runs after git, never during a paint. A
    // worktree stays a worktree when its shell `cd`s out: `pinSpace` keeps the
    // record unless the shell lands in a *different* repository root.
    const live = new Set(all.map((s) => s.id));
    for (const id of Object.keys(this.spacePins ?? {})) {
      if (live.has(id)) continue;
      delete this.spacePins[id];
      changed = true;
    }
    // A record another copy wrote after this one hydrated is not in the map
    // above. Read the file's keys too, or the ghost rides along until a reload.
    for (const id of Object.keys(shared("workspace.state")?.spaces ?? {})) {
      if (live.has(id)) continue;
      delete this.spacePins[id];
      changed = true;
    }
    for (const s of all) {
      // The live place, never the folder the space was made in: a space made in
      // `reel` and used at `~` is at `~`, and must not wear reel's repo tail.
      const read = spaceRead(s, this.git, ps);
      if (read) {
        if (pinSpace(s, read, ps)) changed = true;
        continue;
      }
      // No repo where the space is now. A worktree keeps its checkout record
      // (that is what it is, wherever the shell wanders); a main space that left
      // its checkout for a folder with no repo is that folder now, so its old
      // record goes and its row stops showing a tail for a place it is not in.
      const rec = spaceRecord(s);
      if (!rec || rec.isWorktree || !rec.root) continue;
      const at = place(s, ps) ?? s.folder;
      if (at && inside(norm(at), norm(rec.root))) continue;
      delete this.spacePins[s.id];
      changed = true;
    }
    if (changed) {
      touchWorkspace();
      cx.notify();
    }
    // Always offer the picture to shared state; the writer is a no-op unless
    // something changed (or a stale key needs dropping).
    persistWorkspace(true);
  }

  // A worktree checkout git no longer lists must not leave its space behind.
  // The picture hides it everywhere at once; this ends the space after a grace,
  // the way a deleted folder is ended. A pin does not keep it: a worktree is a
  // checkout, not a place to pin, so a removed checkout takes its space with it.
  sweepRemoved(cx) {
    const rows = frameCache("spaces", spaces);
    const removed = this.removedWorktrees(rows, frameCache("panes", panes));
    const seen = this.goneAt ?? (this.goneAt = new Map());
    const now = Date.now();
    for (const id of [...seen.keys()]) if (!removed.has(id)) seen.delete(id);
    let closed = false;
    for (const s of rows) {
      if (!removed.has(s.id)) continue;
      if (!seen.has(s.id)) { seen.set(s.id, now); continue; }
      if (now - seen.get(s.id) < 6000) continue;
      seen.delete(s.id);
      closed = true;
      // A pin on a checkout goes with the checkout: the row it named is gone,
      // and leaving it behind would only offer to rebuild what was removed.
      const p = pinnedList().find((x) => x.id === s.id);
      if (p) this.unpinPin(p);
      closeSpace(s.id);
    }
    if (closed) cx.notify();
  }

  async probeGit(cx, job, force) {
    const { machine, folder, key } = job;
    if (this.gitBusy.has(key)) return false;
    // A fresh summary still refreshes the checkout list when that list was
    // dropped (a worktree was added or removed). The summary and the list
    // change for different reasons. Thirty seconds is the clock; a watch event
    // on the git dir invalidates the entry sooner, and a new folder is read at
    // once (`folderMissing`), so a scan is not what keeps this correct.
    const fresh = !force && this.gitAt[key] && Date.now() - this.gitAt[key] < 30000;
    if (fresh) {
      const rec = this.git[key];
      if (!rec?.repo) return false;
      return this.refreshTrees(cx, rec.repo, machine, force, rec.gitDir);
    }
    const before = JSON.stringify(this.git[key] ?? null);
    this.gitBusy.add(key);
    let changed = false;
    try {
      // One call for the checkout, its git dir and its branch; ahead/behind
      // from rev-list, which reads refs only (git status would walk the files).
      const top = await exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--abbrev-ref", "HEAD"], { cwd: folder, on: machine });
      const lines = (top.stdout ?? "").trim().split("\n").filter(Boolean);
      if (top.code !== 0 || lines.length < 3) {
        this.git[key] = null;
      } else {
        const root = tidyPath(lines[0]);
        const common = tidyPath(lines[1]);
        const branch = lines[2].trim() === "HEAD" ? null : lines[2].trim();
        // `--git-common-dir` is `<main>/.git` for a main checkout and the
        // *parent's* `.git` for a linked worktree: the one canonical identity,
        // wherever the checkout folder lives.
        const main = tidyPath(common.endsWith("/.git") ? common.slice(0, -5) : common);
        const ab = await exec("git", ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], { cwd: folder, on: machine });
        const [behind, ahead] = ab.code === 0 ? (ab.stdout ?? "").trim().split(/\s+/).map(Number) : [0, 0];
        this.git[key] = {
          name: base(main),
          branch,
          ahead: ahead || 0,
          behind: behind || 0,
          repo: `${machine ?? ""}${SEP}${main}`,
          root,
          gitDir: common,
          linked: main !== root,
        };
        if (await this.refreshTrees(cx, `${machine ?? ""}${SEP}${main}`, machine, force, common)) changed = true;
      }
    } catch {
      this.git[key] = this.git[key] ?? null;
    } finally {
      this.gitBusy.delete(key);
      this.gitAt[key] = Date.now();
    }
    if (before !== JSON.stringify(this.git[key] ?? null)) changed = true;
    return changed;
  }

  // Which checkouts the repo has, so a worktree nobody opened yet is still
  // listed under it. A failed read keeps the list already drawn and does not
  // count as fresh, so the next pass tries again.
  async refreshTrees(cx, repoKey, machine, force, gitDir) {
    this.treesBusy ??= new Set();
    const treesDue = force || !(this.treesAt[repoKey] > 0) || Date.now() - this.treesAt[repoKey] > 30000;
    if (!treesDue || this.treesBusy.has(repoKey)) return false;
    const main = repoKey.split(SEP)[1] ?? "";
    if (!main) return false;
    // `common` is the git dir itself when it does not live at main/.git.
    if (!machine) this.watchRepo(cx, `repo:${main}`, gitDir || `${main}/.git`, main);
    const gen = this.treesGen ?? 0;
    const treesBefore = JSON.stringify(this.trees[repoKey] ?? null);
    this.treesBusy.add(repoKey);
    let changed = false;
    try {
      const trees = await checkouts({ main }, machine);
      // A newer add or remove already drew the truth. Don't put the old list back.
      if ((this.treesGen ?? 0) !== gen) return false;
      if (!Array.isArray(trees)) {
        this.trees[repoKey] = Array.isArray(this.trees[repoKey]) ? this.trees[repoKey] : [];
      } else {
        const next = trees.filter((c) => !c.main && norm(c.path) !== norm(main));
        this.trees[repoKey] = next;
        if (treesBefore !== JSON.stringify(this.trees[repoKey])) changed = true;
        this.treesAt[repoKey] = Date.now();
      }
    } catch {
      this.trees[repoKey] = Array.isArray(this.trees[repoKey]) ? this.trees[repoKey] : [];
    } finally {
      this.treesBusy.delete(repoKey);
    }
    return changed;
  }

  // Only the counts take the row's slack: a branch coming and going never moves
  // them, so they line up down the list, in front of the fold and the pin.
  gitTail(g, t) {
    const count = (n, glyph, tone) => div().w(20).flex_none().text_right().text_size(10)
      .font_medium().text_color(tone).child(`${glyph}${n}`);
    return h_flex()
      .flex_none()
      .gap(4)
      .justify_end()
      .items_center()
      .when(g.ahead > 0, (el) => el.child(count(g.ahead, "\u2191", t.ansi2)))
      .when(g.behind > 0, (el) => el.child(count(g.behind, "\u2193", t.ansi1)));
  }

  // A worktree row reads its checkout's branch, the same name the sheet gives it:
  // a space named before the branch was renamed, or made without a name, would
  // otherwise keep the stale one. Before a scan answers, the folder it was made
  // in is the one name it still has.
  worktreeName(s) {
    if (!this.isWorktree(s)) return null;
    const c = this.checkoutRecord(s, this.paneSnap);
    return c?.branch ?? (c?.root ? base(c.root) : null) ?? (s?.folder ? base(s.folder) : null);
  }

  // Every dialog the sidebar opens goes through here, so closing one always
  // leaves the keyboard in the list.
  openDialog(opts) {
    sidebarDialog(opts);
  }

  // A dialog, opened at the size the space menu opens it. A removal names the
  // checkout itself: a space whose shell cd'd out of its worktree must still
  // remove the checkout it was made in, not whatever repo it is standing in now.
  dialog(s, action, width, height, extra = {}) {
    const here = s ? (place(s, panes()) ?? s.folder) : null;
    // The sticky record names the checkout after a `cd` out of it.
    const folder = action === "remove" ? (checkoutRecordOf(s)?.root ?? (inWorktrees(s?.folder) ? s.folder : here)) : null;
    this.openDialog({ mod: "worktrees", kind: "dialog", width, height,
      props: { space: s?.id, ...(folder ? { folder } : {}), action, ...extra } });
  }


  // A removal handed over by the worktrees dialog, which closes the moment the
  // person confirms — its own tasks would end with it, so the git work happens
  // here, in the panel that stays. The checkout is already hidden (the dialog
  // put it in "worktree.removing"); this is what makes that true.
  watchJob(cx) {
    this.jobs ??= [];
    this.taken ??= new Set();
    const queued = shared("worktree.jobs");
    const job = shared("worktree.job");
    // The dialog appends to the list and also sets the single slot, so a second
    // confirm before this timer runs does not erase the first removal.
    const batch = Array.isArray(queued) && queued.length ? queued : (job ? [job] : []);
    if (batch.length) {
      setShared("worktree.job", null);
      setShared("worktree.jobs", null);
      // One job per checkout, the newest. A retry queued for a checkout whose
      // older attempt is still listed must not run twice, and a job older than
      // the removal net is a stranded entry from a previous session, not a
      // removal to finish now (the checkout may have been made again since).
      const since = Date.now() - 15 * 60_000;
      const newest = new Map();
      for (const item of batch) {
        if (!item || (item.at ?? 0) < since) continue;
        // The path is tidied here, as the watchdog below does, so a trailing
        // slash cannot make the same checkout look like two jobs.
        const key = `${item.on ?? ""}\u0000${tidyPath(item.top)}`;
        const prev = newest.get(key);
        if (!prev || (item.at ?? 0) > (prev.at ?? 0)) newest.set(key, item);
      }
      for (const item of newest.values()) {
        // `at` is Date.now(), so two confirms in one millisecond share it. The
        // checkout path keeps them distinct. A job already taken is not run twice
        // when a later confirm rewrites the list with both.
        const id = `${item.at}\u0000${tidyPath(item.top)}`;
        if (this.taken.has(id)) continue;
        this.taken.add(id);
        this.jobAt = item.at;
        this.jobs.push(item);
      }
    }
    // A removal the dialog queued but no copy ever took (the panel reloaded, the
    // layout changed, the sheet was used alone) must not leave its row on its way
    // out forever. After a grace, the entry it wrote is enough to run the job
    // here; an entry already claimed is left alone. As with the batch, only the
    // newest attempt for a checkout runs.
    const now = Date.now();
    const latest = new Map();
    for (const r of removingList()) {
      if (r.state === "running" || !r.main) continue;
      const key = `${r.machine ?? ""}\u0000${tidyPath(r.path)}`;
      const prev = latest.get(key);
      if (!prev || (r.at ?? 0) > (prev.at ?? 0)) latest.set(key, r);
    }
    for (const r of latest.values()) {
      if (now - (r.at ?? 0) < 300) continue;
      const id = `${r.at ?? 0}\u0000${tidyPath(r.path)}`;
      if (this.taken.has(id)) continue;
      this.taken.add(id);
      this.jobs.push({
        at: r.at, top: r.path, main: r.main, on: r.machine ?? null,
        // Only the dialog's own `force: true` forces. A queued entry that lost
        // the flag must not remove uncommitted work by default.
        force: r.force === true, spaces: r.spaces ?? [], pins: r.pins ?? null,
      });
    }
    if (!this.jobs.length || this.jobBusy) return;
    this.jobBusy = true;
    cx.spawn(async (cx) => {
      try {
        while (this.jobs.length) await this.runWorktreeJob(this.jobs.shift(), cx);
      } finally {
        this.jobBusy = false;
      }
    });
  }

  // A command relayed by the always-mounted command bar. The host sends a
  // mod's commands to shown copies only, so the layout binds the sidebar's keys
  // to the bar while it is hidden; this timer runs in a hidden copy too and
  // takes the command here, where the same `command()` table already lives.
  watchCommands(cx) {
    const req = shared("agents.command");
    if (!req || req.n === this.cmdSeen) return;
    this.cmdSeen = req.n;
    // Ack before running: the bar's fallback must not add a second space while
    // this panel is already making one.
    setShared("agents.command.ack", { n: req.n, at: Date.now() });
    this.command(req.c, cx);
  }

  async runWorktreeJob(job, cx) {
    const on = job.on ?? null;
    const path = tidyPath(job.top);
    // Claimed: the watchdog must not start a second git for this checkout.
    setShared("worktree.removing", removingList().map((r) => ((r.machine ?? null) === on && tidyPath(r.path) === path ? { ...r, state: "running", error: "" } : r)));
    const windows = window()?.platform === "windows";
    const closeSpaces = () => {
      for (const id of job.spaces ?? []) closeSpace(id);
    };
    // Windows only: a live shell keeps the folder busy, so its spaces go first.
    if (windows) closeSpaces();
    let error = "";
    try {
      const r = await exec("git", ["worktree", "remove", ...(job.force ? ["--force"] : []), job.top], { cwd: job.main, on, timeout: 600_000 });
      if (r.code !== 0) error = (r.stderr ?? r.stdout ?? "").trim() || "git worktree remove failed.";
    } catch (e) {
      error = String(e?.message ?? e);
    }
    if (!error) {
      if (!windows) closeSpaces();
      // The spaces closed after git, which can be a while after the press: if the
      // person is still in the list, their keyboard stays there.
      if (this.kbd) this.reclaim(cx);
      // Pins as the dialog worked them out: the spaces it closed lose theirs,
      // and one inside the checkout only goes if its space is gone too.
      if (Array.isArray(job.pins)) setShared("spaces.pinned", job.pins);
      // Git agreed, so the row goes now. A scan that was already reading must
      // not write the old checkout list back over this.
      this.treesGen = (this.treesGen ?? 0) + 1;
      // Its place in the person's worktree order goes too, or a later checkout
      // that reuses the path would inherit the removed row's position.
      for (const key of Object.keys(this.order ?? {})) {
        const list = Array.isArray(this.order[key]) ? this.order[key] : [];
        const kept = list.filter((p) => tidyPath(p) !== path);
        if (kept.length !== list.length) this.order[key] = kept;
      }
      for (const key of Object.keys(this.trees)) {
        const list = this.trees[key];
        if (Array.isArray(list)) this.trees[key] = list.filter((c) => tidyPath(c.path) !== path);
      }
      if (this.treesAt) {
        const main = tidyPath(job.main);
        for (const key of Object.keys(this.treesAt)) {
          if (tidyPath(key.split(SEP)[1] ?? "") === main) delete this.treesAt[key];
        }
      }
      this.forgetRepo?.(job.main);
      this.noteTree?.();
      persistWorkspace();
      clearRemovalFailure(path, on);
    } else {
      // The checkout is still there: its row stays, with the reason on it. The
      // cached rows stay too, so it does not wait for a rescan.
      setRemovalFailure(path, on, error);
      notify({ title: "Couldn't remove the worktree", body: error });
    }
    setShared("worktree.removing", removingList().filter((r) => !((r.machine ?? null) === on && tidyPath(r.path) === path)));
    this.refreshGit(cx);
    cx.notify();
  }

  // The dialog learns which space it was opened for, so the new checkout is
  // attached to it; the action itself is the shared one.
  beforeWorktree(s) {
    setShared("worktree.owner", { space: s.id, at: Date.now() });
  }

  newWorktree(s) {
    this.worktreeRow({ kind: "space", s });
  }

  // What the sidebar's keys do. Each one is a row of the space menu, run against
  // a space — the selected one, else the active one — so the keyboard and the
  // menu do exactly the same thing. The layout's own keys come here too: the
  // sidebar is mounted only while it is shown.
  command(c, cx) {
    if (c === "dir_down" || c === "dir_up") {
      const direction = c === "dir_down" ? "down" : "up";
      // The find sheet moves itself now; this copy must not also step.
      if (shared("search.open")) return;
      if (shared("sidebar.kb")) return setShared("sidebar.move", `${direction}:${++this.moves}`);
      return run("pane.go", { direction });
    }
    if (c === "flip_layout") return flipLayout();
    if (c === "close_pane" || c === "close_tab") return closeFocused(c);
    const space = this.spaceOf(this.entry());
    if (c === "focus_sidebar") return this.focusSidebar(cx);
    if (c === "toggle_sidebar") return toggleSidebar();
    // A space made with the keyboard in the list keeps the list: the new
    // terminal would take the keys.
    if (c === "new_space") { if (this.newSpace() && this.kb()) this.reclaim(cx); return; }
    if (!space) return;
    if (c === "close_space") this.closeRow({ kind: "space", s: space });
    else if (c === "worktree_new") this.newWorktree(space);
    else if (c === "worktree_open") this.dialog(space, "open", 560, 480);
    else if (c === "worktree_remove") this.dialog(space, "remove", 440, 155);
  }

  // The row the keyboard is on, and the space it belongs to (a row about an
  // agent still names a space, so w / r work on it).
  entry() {
    return (this.entries ?? []).find((e) => e.key === this.sel) ?? null;
  }

  spaceOf(e) {
    const id = e?.kind === "space" ? e.id : e?.spaceId;
    return (id && spaces().find((s) => s.id === id)) || spaces().find((s) => s.active) || null;
  }

  // The keyboard is the sidebar's only while this handle holds it; the row
  // highlight is drawn only then, so a terminal that has the keyboard never
  // shows a stray selection. `is_focused()` answers the window's truth; the flag
  // covers the turn in which focus was just claimed and the window has not
  // answered yet, and lets go as soon as the truth says the keyboard went
  // somewhere else.
  // Publish keyboard mode even when this copy is hidden: a folded panel never
  // renders, so the render's write cannot be the only one. The footer routes
  // Ctrl+J/K by this flag and must not send them into a hidden list.
  publishKb(on) {
    if (this.publishedKb === on) return;
    this.publishedKb = on;
    setShared("sidebar.kb", on);
  }

  kb() {
    // A press outside said the list is done, even where the app left the focus
    // on this element: the answer to a press must not wait for the window.
    if (this.blurred) return false;
    const real = Boolean(this.handle?.is_focused());
    const now = Date.now();
    if (this.kbd) {
      if (real) {
        this.kbdSeen = true;
        return true;
      }
      // Confirmed once, then the window says the keyboard is elsewhere: it moved.
      if (this.kbdSeen) {
        this.kbd = false;
        this.kbdSeen = false;
        return false;
      }
      // The claim is still in flight: keep the look the press promised.
      if (now < this.pendingUntil) return true;
      this.kbd = false;
      return false;
    }
    // Focus can come back on its own (an overlay over this panel closing).
    if (real && now > this.pendingUntil) {
      this.kbd = true;
      this.kbdSeen = true;
      return true;
    }
    return false;
  }

  // The keyboard left the list: a press outside, or a pane asked for it. Never
  // steal it back — the press that took it away is already doing its own work.
  blur(cx) {
    this.barDrag = null;
    this.blurred = true;
    this.kbd = false;
    this.kbdSeen = false;
    this.pendingUntil = 0;
    this.publishKb(false);
    this.stopReorder();
    cx?.notify?.();
  }

  // Back inside: the press will focus the panel itself (track_focus), so only the
  // "left already" answer is cleared here.
  touch(cx) {
    // A press anywhere in the panel ends a bar drag the pointer let go of
    // somewhere the release never came back from.
    this.barDrag = null;
    if (!this.blurred) return;
    this.blurred = false;
    this.kbd = true;
    this.kbdSeen = false;
    this.pendingUntil = Date.now() + 1000;
    this.publishKb(true);
    cx?.notify?.();
  }

  // Where the keyboard lands when it comes in: the top row, always, so entering
  // is the same move every time and Up from it means nothing was skipped.
  focusKey() {
    return (this.entries ?? [])[0]?.key ?? null;
  }

  // Alt+B brings the list to the keyboard: a hidden sidebar opens at its last
  // width and the selection lands on the list. When
  // the list already holds the keyboard, the press gives it back to the pane.
  focusSidebar(cx) {
    const node = find(layout(), "sidebar");
    if (!node) return;
    // The same answer the panel paints from, not the raw handle: a claim can be
    // a frame late, and a stale flag once made every press read as "here".
    if (this.kb()) return this.leave(cx);
    // Remember where the keyboard came from before taking it.
    const was = focused()?.terminal;
    if (was) this.returnTerminal = was;
    const saved = shared("sidebar.width");
    const wide = typeof saved === "number" && saved >= 160 ? saved : 223;
    if (node.hidden) {
      run("layout.show", { id: "sidebar" });
      run("layout.resize", { id: "sidebar", px: wide });
    }
    this.blurred = false;
    if (!(this.entries ?? []).some((e) => e.key === this.sel)) this.sel = this.focusKey();
    this.kbd = true;
    this.kbdSeen = false;
    this.pendingUntil = Date.now() + 1000;
    this.publishKb(true);
    this.handle?.focus();
    cx.notify();
    // Opening and widening redraw the panel, so the element that tracked the
    // handle a moment ago is replaced. Reclaim repeats the claim across those
    // paints instead of betting on the first one.
    this.reclaim(cx);
  }

  // The sidebar asked for the change, so it keeps the keyboard: making or closing
  // a space hands focus to a terminal, and the list must not lose the person in
  // the middle of using it. Claims are spread over the moment the app settles.
  reclaim(cx) {
    this.blurred = false;
    this.publishKb(true);
    this.handle?.focus();
    for (const ms of [0, 16, 50, 120]) {
      cx.timer.after(ms, (cx) => {
        if (!this.kbd || this.blurred) return;
        this.handle?.focus();
        cx.notify();
      });
    }
  }

  // Back to the terminal the window shows, without changing which pane that is.
  leave(cx) {
    this.blurred = true;
    this.kbd = false;
    this.kbdSeen = false;
    this.pendingUntil = 0;
    this.publishKb(false);
    // Hand the app's focus back to the terminal the sidebar took it from. The
    // terminal-targeted focus is the one that moves the window's keyboard, not
    // just its idea of the focused pane; `focused()` still names that terminal
    // while this block holds the keyboard, so it is the fallback.
    const terminal = this.returnTerminal ?? focused()?.terminal;
    if (terminal) run("pane.focus", { terminal });
    else if (focused()?.pane) run("pane.focus", { pane: focused().pane });
    cx.notify();
  }

  walk(step, cx) {
    this.slide(step);
    cx?.notify?.();
  }

  // Move the highlight along the rows already drawn. The paint that noticed
  // the key draws the new row; notifying again would paint the list twice.
  slide(steps) {
    const list = this.entries ?? [];
    if (!list.length || !steps) return;
    this.stopReorder();
    let at = list.findIndex((e) => e.key === this.sel);
    if (at < 0) at = steps > 0 ? -1 : 0;
    const dir = steps > 0 ? 1 : -1;
    const count = Math.min(Math.abs(steps), list.length);
    for (let i = 0; i < count; i++) at = Math.max(0, Math.min(list.length - 1, at + dir));
    this.sel = list[at].key;
    this.reveal(list[at].at, this.bar?.key ?? "spaces");
  }

  // ---- The list's own scroll, and the bar drawn for it --------------------
  //
  // The app's bar is sixteen pixels wide, square and grey, and a mod cannot
  // change any of that: its width, its colours and its radius are the base
  // theme's, written in Rust, with no setter in this API. Clipping it only
  // hides the grey, never tints it.
  //
  // So the list scrolls here instead. The wheel moves `scrollTop`, the rows are
  // drawn `scrollTop` pixels up, and the bar is a thumb this mod paints: three
  // pixels of the theme's accent, fully rounded, no track, a little wider while
  // the pointer is on it. The wheel, the press on the bar, its drag and the
  // keyboard's reveal all do what they did before; only the grey pipe is gone.
  //
  // `key` names the list ("spaces"): its rows and heights are this view's, kept
  // apart from any other list this mod may draw.

  // The list, its rows, and the lane the pointer grabs. Everything inside is
  // absolutely placed so it can be moved without the viewport resizing it.
  scroller(t, rows, key, opts = {}) {
    const padTop = opts.padTop ?? 0;
    const padBottom = opts.padBottom ?? 0;
    this.pad[key] = padTop;
    const hs = (this.rowH[key] ??= []);
    const viewH = this.viewH[key] ?? 0;
    const contentH = this.contentH[key] ?? 0;
    const max = Math.max(0, contentH - viewH);
    // A list that shrank under the pointer leaves the offset past its end.
    this.scrollTop = Math.max(0, Math.min(this.scrollTop, max));
    const track = Math.max(0, viewH - BAR_INSET * 2);
    const on = track > 0 && max > 0.5;
    const thumbH = on ? Math.min(track, Math.max(26, track * viewH / contentH)) : 0;
    const thumbY = on ? (track - thumbH) * (this.scrollTop / max) : 0;
    this.bar = { key, track, thumbH, thumbY, max };
    return v_flex()
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .on_size_change((size, cx) => {
        const h = size.height / (settings().zoom || 1);
        if (Math.abs((this.viewH[key] ?? -1) - h) < 0.5) return;
        this.viewH[key] = h;
        cx.notify();
      })
      .on_scroll_wheel((e, cx) => this.listWheel(e, cx))
      .on_mouse_move((e, cx) => this.barMove(e, cx))
      .on_mouse_up("left", (_e, cx) => {
        let again = false;
        // A drag let go outside the rows leaves no pointer-up on a row: clear it
        // here, so the next click can't read as a move.
        if (this.pressed !== null) {
          this.pressed = null;
          this.over = null;
          again = true;
        }
        if (this.barDrag) {
          this.barDrag = null;
          again = true;
        }
        if (again) cx.notify();
      })
      .child(v_flex()
        // Absolute, so its height is the rows' own however tall they get, and
        // `top` can move it: a scrolled list, with nothing in the layout moving.
        .absolute()
        .left(0)
        .right(0)
        .top(padTop - this.scrollTop)
        .pl(8)
        .pr(12)
        .when(padBottom > 0, (el) => el.pb(padBottom))
        .on_size_change((size, cx) => {
          const h = size.height / (settings().zoom || 1);
          if (Math.abs((this.contentH[key] ?? -1) - h) < 0.5) return;
          this.contentH[key] = h;
          cx.notify();
        })
        // One measured wrapper per row: `reveal` sums them to find a row, since
        // there is no scroll area left to hand it a row index. The heights are
        // read after layout, so no repaint is asked for here.
        .children(rows.map((row, i) => div()
          .id(`${key}-row-${i}`)
          .flex_none()
          .on_size_change((size) => { hs[i] = size.height / (settings().zoom || 1); })
          .child(row))))
      .when(on, (el) => el.child(div()
        .id(`${key}-bar`)
        .absolute()
        .top(BAR_INSET)
        .bottom(BAR_INSET)
        .right(0)
        .w(BAR_LANE)
        .cursor_default()
        .on_hover((over, cx) => {
          if (this.barHover === over) return;
          this.barHover = over;
          cx.notify();
        })
        .on_mouse_down("left", (e, cx) => this.barDown(e, cx))
        .child(div()
          .absolute()
          .right(BAR_INSET)
          .top(Math.round(thumbY))
          .w(this.barHover ? BAR_WIDTH + 1 : BAR_WIDTH)
          .h(Math.round(thumbH))
          .rounded(radius())
          // Quiet at rest, the accent's own strength under the pointer: a bar
          // that sits in the corner without asking to be looked at.
          .bg(this.barHover ? wash(t.accent, "cc") : wash(t.accent, "80")))));
  }

  // Where a pointer at `y` in the track scrolls to: the thumb's travel is the
  // track less its own length, and that maps onto the offset's whole range.
  scrollToY(y) {
    const g = this.bar;
    if (!g) return 0;
    const span = Math.max(1, g.track - g.thumbH);
    return Math.max(0, Math.min((y / span) * g.max, g.max));
  }

  // A press on the bar takes the thumb, or jumps there and takes it from the
  // press, the way a scrollbar has always worked.
  barDown(e, cx) {
    const g = this.bar;
    if (!g || !(g.track > 0) || !(g.max > 0)) return;
    const y = Math.max(0, Math.min((e.local_position?.y ?? 0) / (settings().zoom || 1), g.track));
    const held = y >= g.thumbY && y <= g.thumbY + g.thumbH;
    const grab = held ? y - g.thumbY : g.thumbH / 2;
    this.barDrag = { grab };
    if (!held) this.scrollTop = this.scrollToY(y - grab);
    cx.stop_propagation();
    cx.notify();
  }

  // The pointer, while it holds the thumb. The lane starts BAR_INSET down,
  // and the move arrives against the list's own box.
  barMove(e, cx) {
    if (!this.barDrag) return;
    const next = this.scrollToY((e.local_position?.y ?? 0) / (settings().zoom || 1) - BAR_INSET - this.barDrag.grab);
    if (next === this.scrollTop) return;
    this.scrollTop = next;
    cx.notify();
  }

  listWheel(e, cx) {
    const g = this.bar;
    if (!g || !(g.max > 0)) return;
    const next = Math.max(0, Math.min(this.scrollTop - (e.delta?.y ?? 0) / (settings().zoom || 1), g.max));
    if (next === this.scrollTop) return;
    this.scrollTop = next;
    cx.notify();
  }

  // Keep the keyboard's row on screen. A row's top is the measured heights of
  // the rows above it, plus the list's own padding.
  reveal(at, key) {
    const hs = this.rowH[key] ?? [];
    if (!(at >= 0) || at >= hs.length) return;
    let top = this.pad[key] ?? 0;
    for (let i = 0; i < at; i++) top += hs[i] ?? 0;
    const h = hs[at] ?? 0;
    const viewH = this.viewH[key] ?? 0;
    const max = Math.max(0, (this.contentH[key] ?? 0) - viewH);
    if (top < this.scrollTop) this.scrollTop = Math.max(0, Math.min(top, max));
    else if (top + h > this.scrollTop + viewH) this.scrollTop = Math.max(0, Math.min(top + h - viewH, max));
  }

  // The spaces in the order the list draws them, within one section: a step is
  // the row above or below the highlighted one, never a jump into another status
  // group (those are regrouped on every status, so a move there would not stay).
  drawnSpaces(sect) {
    // One map for the whole walk: the old `spaces().find` per row was O(n²) on
    // every key press, and `spaces()` copies the model each call.
    const byId = new Map(frameCache("spaces", spaces).map((s) => [s.id, s]));
    return (this.entries ?? [])
      .filter((e) => e.kind === "space" && e.sect === sect && !e.linked)
      .map((e) => byId.get(e.id))
      .filter(Boolean);
  }




  // Ctrl+J/K with the keyboard in the sidebar: the app's keymap takes them first
  // (they are the handle's dir commands), so the handle hands the walk here as a
  // shared value. The same hand-off the find sheet uses.
  watchMoves(cx, on) {
    this.watchWalk(cx, on, "sidebar.move");
  }


  // The highlighted row, in the shape both views' actions take.
  sidebarRow(e) {
    if (!e) return null;
    if (e.kind === "space") return { kind: "space", s: this.spaceOf(e) };
    if (e.kind === "pin") return { kind: "pin", pin: e.pin };
    if (e.kind === "checkout") return { kind: "checkout", path: e.path, on: e.machine ?? null };
    if (e.kind === "agent") {
      // A sub-agent without a pane is not in agents(); the row still names the
      // terminal that would be stopped.
      const a = agents().find((x) => x.address === e.address)
        ?? { address: e.address, pane: e.pane ?? null, space: e.spaceId, parent: null };
      return { kind: "agent", a };
    }
    return null;
  }

  selectedRow() {
    return this.sidebarRow(this.entry());
  }

  // The sidebar leaves the keyboard to the pane it just opened; the sheet closes
  // instead. One hook each way.
  afterOpen(cx) {
    // Opening a row *is* the move: the app is about to focus the space, tab or
    // agent the action named. Only let go of the keyboard — focusing the pane
    // that was current a moment ago would drag the view back and undo the open.
    this.release(cx);
  }

  // Drop keyboard mode without asking the app for any pane: the action that just
  // ran already says where focus goes.
  release(cx) {
    this.kbd = false;
    this.kbdSeen = false;
    this.pendingUntil = Date.now() + 1000;
    cx.notify();
  }

  // Ctrl+Shift+J/K: the space steps inside the section it is drawn in. The
  // section is the urgency, so a step never crosses into another one (that
  // would be undone on the next status). A worktree row steps inside its repo
  // group instead, through the persisted worktree order.
  beginReorder(dir, cx) {
    // A checkout step in flight keeps its own path: a press that lands before
    // the next paint would otherwise read the highlight's *index* and name its
    // neighbour. Same for a space step below.
    const moving = this.pathSubject();
    if (moving) {
      return this.startPathReorder(this.pathGroup, moving, this.pathPaths ?? [], dir, cx, this.pathAfter);
    }
    const e = this.entry();
    const row = this.sidebarRow(e);
    const held = this.reorderSubject();
    const targetRow = held ? { kind: "space", s: held } : row;
    if (targetRow?.kind === "checkout" || (targetRow?.kind === "space" && this.isWorktree(targetRow.s))) {
      return this.reorderWorktreeRow(targetRow, e, dir, cx);
    }
    const s = targetRow?.kind === "space" ? targetRow.s : null;
    const sect = e?.sect;
    if (!s || sect == null) return;
    const pinned = /pinned$/.test(String(sect));
    this.startReorder(s, dir, {
      // The section's rows in the order the app will have, not the order the
      // last paint drew: a step lands asynchronously, and the neighbour read
      // from the painted list is the one already moved past. Pinned rows read
      // the pin list instead: a pin moves at the press, so the drawn order is
      // already the order that will be, and the app's space order says nothing
      // about it.
      ids: (list = spaces()) => {
        const drawn = this.drawnSpaces(sect).map((x) => x.id);
        if (pinned) return drawn;
        const rank = new Map((list ?? []).map((x, i) => [x.id, i]));
        return drawn.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
      },
      // The ribbon's slots, one per pin row: a pinned step passes the row of a
      // place whose shell exited too, so one press is always one row.
      pins: pinned
        ? (list = spaces()) => ribbonPins(this.shownPins(list), (x) => this.isWorktree(x))
        : null,
      after: (moved) => { this.sel = `sp-${moved.id}`; },
    }, cx);
  }

  // A worktree checkout (opened as a space or not) steps among its siblings in
  // the repo group. It is never a `space.move`: checkouts have their own order,
  // persisted per repo so a nested move cannot corrupt Herdr's spaces.
  reorderWorktreeRow(row, e, dir, cx) {
    const all = frameCache("spaces", spaces);
    const list = listedCheckouts();
    const s = row?.kind === "space" ? row.s : null;
    const c0 = row?.kind === "checkout"
      ? list.find((x) => (x.on ?? null) === (row.on ?? null) && tidyPath(x.path) === tidyPath(row.path))
      : null;
    const rec = s ? this.checkoutRecord(s, this.paneSnap) : null;
    // The repo's identity, even before a sticky record exists.
    const groupKey = spaceRecord(s)?.groupKey
      ?? (rec?.main ? `${s?.machine ?? ""}${SEP}${tidyPath(rec.main)}` : null)
      ?? (s ? groupKeyOf(s, this.paneSnap) : null)
      ?? (c0 ? `${row.on ?? ""}${SEP}${tidyPath(c0.repoMain ?? "")}` : null);
    const path = c0 ? c0.path : rec?.root ?? null;
    const machine = c0 ? row.on ?? null : s?.machine ?? null;
    const key = c0 ? `ck-${machine ?? ""}-${c0.path}` : s ? `sp-${s.id}` : null;
    if (!groupKey || !path) return;
    const paths = this.pathSiblings(groupKey, all, list);
    this.startPathReorder(groupKey, path, paths, dir, cx, (moved) => {
      const hit = all.find((x) => tidyPath(this.checkoutRecord(x, this.paneSnap)?.root ?? "") === moved);
      this.sel = hit ? `sp-${hit.id}` : key;
    });
  }

  // Enter: go there, through the same action the find sheet's Enter runs.
  activate(cx) {
    this.openRow(this.selectedRow(), cx);
  }

  // Ctrl+D: close a space, remove a checkout, or stop an agent — the same rule
  // the sheet's Ctrl+D uses, dialog and all.
  closeEntry() {
    this.closeRow(this.selectedRow());
  }

  pinEntry(cx) {
    const row = this.selectedRow()
      ?? (this.spaceOf(null) ? { kind: "space", s: this.spaceOf(null) } : null);
    this.pinRow(row);
    cx.notify();
  }

  // Ctrl+A: a worktree of the row, through the shared action.
  newWorktreeEntry() {
    this.worktreeRow(this.selectedRow());
  }

  // Ctrl+R: rename the row's space, the app's own prompt (as the menu's Rename).
  renameEntry() {
    this.renameRow(this.selectedRow());
  }

  // f: fold or unfold the selected space or agent.
  foldEntry(cx) {
    const e = this.entry();
    const id = e?.kind === "space" ? `sp-${e.id}` : e?.kind === "agent" ? e.address : null;
    if (!id) return;
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    cx.notify();
  }

  // Plain keys, only while the sidebar holds the keyboard (Alt+B). Everything
  // with a modifier stays an app binding, so those keep working here too. Plain
  // keys are consumed even when they do nothing: while the list has the keyboard,
  // typing must not fall through and land in the terminal behind it.
  key(e, cx) {
    if (!this.kb()) return;
    const m = e.modifiers ?? {};
    const k = e.key;
    // Any key that is not the held reorder step ends it.
    if (!(m.control && m.shift && (k === "j" || k === "k"))) this.stopReorder();
    // The find sheet's map, key for key, in one method both views call: walking
    // with Ctrl+J/K, reordering with Ctrl+Shift+J/K, pinning with Ctrl+P,
    // renaming with Ctrl+R, closing or removing with Ctrl+D, a worktree with
    // Ctrl+A. It sits above the modifier return, which would hand these to the
    // app.
    if (this.chord(e, cx)) {
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (m.control || m.alt || m.platform) return;
    cx.stop_propagation();
    const act =
      k === "down" || k === "j" ? () => this.walk(1, cx)
        : k === "up" || k === "k" ? () => this.walk(-1, cx)
          : k === "home" ? () => this.walk(-1e6, cx)
            : k === "end" ? () => this.walk(1e6, cx)
              : k === "enter" ? () => this.activate(cx)
                : k === "escape" || k === "q" ? () => this.leave(cx)
                  : k === "n" ? () => { if (this.newSpace() && this.kb()) this.reclaim(cx); }
                    : k === "g" ? () => this.command("worktree_open", cx)
                      : k === "f" ? () => this.foldEntry(cx)
                        : null;
    act?.();
  }

  // Right-click menus, in the sidebar's own style (sidebar-menu's rows) rather than
  // the shipped ones, so every dialog behind them is ours: worktrees for the
  // worktrees and the close confirmation, the app's own prompt for a rename.
  spaceMenu(s) {
    openOverlay({ mod: "agents-list", kind: "popup", width: 234, frame: "none", props: { menu: { kind: "space", id: s.id } } });
  }

  agentMenu(a) {
    openOverlay({ mod: "agents-list", kind: "popup", width: 234, frame: "none", props: { menu: { kind: "agent", id: a.address } } });
  }

  checkoutMenu(path, machine) {
    openOverlay({ mod: "agents-list", kind: "popup", width: 234, frame: "none", props: { menu: { kind: "checkout", id: path, machine: machine ?? null } } });
  }

  // The menu is a list of rows; every action closes it first, so the dialog it
  // opens is the only thing left on screen. It reads what it needs itself: an
  // overlay is a separate copy with no state from the sidebar's own instance.
  menuView(t, cx) {
    const menu = props()?.menu ?? {};
    const close = () => closeOverlay(props()?.overlay);
    const then = (fn) => () => { close(); fn(); };
    const SEP = { sep: true };
    let items;

    if (menu.kind === "agent") {
      const a = agents().find((x) => x.address === menu.id);
      if (!a) return div();
      const listed = new Map(agents().map((x) => [x.address, x]));
      const stop = then(() => {
        if (a.parent) {
          notify({ title: "A sub-agent ends with its parent", body: `${a.program?.name ?? a.title ?? a.address} reports to ${a.parent}` });
          return;
        }
        sidebarDialog({ mod: "worktrees", kind: "dialog", width: 440, height: 156, props: { agent: a.address } });
      });
      items = [
        { id: "am-focus", icon: "terminal", label: "Focus", act: then(() => this.focusAgent(a)) },
        ...(listed.has(a.address) ? [] : [{ id: "am-peek", icon: "search", label: "Peek", act: then(() => run("terminal.peek", { terminal: a.address })) }]),
        { id: "am-pin", icon: a.pinned ? "pin-off" : "pin", label: a.pinned ? "Unpin" : "Pin to the top",
          act: then(() => run("terminal.pin", { terminal: a.address, pinned: !a.pinned })) },
        SEP,
        { id: "am-stop", icon: "x", label: "Stop", act: stop },
      ];
    } else if (menu.kind === "checkout") {
      const path = menu.id;
      const on = menu.machine ?? null;
      items = [
        { id: "cm-open", icon: "folder", label: "Open as a space",
          act: then(() => this.openCheckout({ path, on })) },
        { id: "cm-remove", icon: "minus", label: "Remove worktree",
          act: then(() => sidebarDialog({ mod: "worktrees", kind: "dialog", width: 440, height: 155, props: { folder: path, machine: on, action: "remove" } })) },
      ];
    } else {
      const s = spaces().find((x) => x.id === menu.id);
      if (!s) return div();
      const pin = this.spacePin(s);
      // A worktree's own folder first: its shell may have cd'd out of the
      // checkout, and the menu's actions are about the checkout.
      const folder = checkoutRecordOf(s)?.root ?? (inWorktrees(s.folder) ? s.folder : (place(s, panes()) ?? s.folder ?? null));
      // A linked checkout is a worktree: it hangs under its repo, and pins are
      // for spaces, so neither the row nor this menu offers to pin it.
      const isWorktreeSpace = this.isWorktree(s) || Boolean(this.linked);
      const worktree = (action, width, height, extra = {}) => then(() => {
        if (action === "new") setShared("worktree.owner", { space: s.id, at: Date.now() });
        sidebarDialog({ mod: "worktrees", kind: "dialog", width, height,
          props: { space: s.id, ...(action === "remove" && folder ? { folder } : {}), action, ...extra } });
      });
      const closeSpace = then(() => sidebarDialog({ mod: "worktrees", kind: "dialog", width: 440, height: 150, props: { space: s.id, action: "space" } }));
      items = [
        { id: "sm-new-wt", icon: "git-branch", label: "New worktree", act: worktree("new", 460, 170, folder ? { folder } : {}) },
        { id: "sm-open-wt", icon: "folder", label: "Open worktree", act: worktree("open", 560, 480) },
        // A linked checkout is known from its path, so this row never waits on git.
        ...(inWorktrees(folder) || this.linked ? [{ id: "sm-remove-wt", icon: "minus", label: "Remove worktree", act: worktree("remove", 440, 155) }] : []),
        SEP,
        ...(isWorktreeSpace ? [] : [{ id: "sm-pin", icon: pin ? "pin-off" : "pin", label: pin ? "Unpin space" : "Pin space to the top",
          act: then(() => this.setPin(s)) }]),
        { id: "sm-rename", icon: "square-pen", label: "Rename", act: then(() => sidebarDialog({ mod: "workspace-prompt", kind: "dialog", width: 380, frame: "none",
          props: { title: "Rename space", value: s.named ? s.name : "", command: { name: "space.rename", args: { id: s.id } } } })) },
        SEP,
        // A pinned space is never closed, and a worktree's space is ended by
        // removing its checkout: neither is offered a close of its own, so the
        // menu cannot lead to a dialog that would only refuse or half-do it.
        ...(pin || isWorktreeSpace ? [] : [{ id: "sm-close", icon: "x", label: "Close space", act: closeSpace }]),
        { id: "sm-new-space", icon: "plus", label: "New space", act: then(() => this.newSpace()) },
      ];
    }

    // Arrow keys and Enter move and run, as in the sidebar's own menu; Esc closes.
    const pick = items.filter((it) => !it.sep);
    const at = Math.min(this.at ?? 0, pick.length - 1);
    const handle = this.handle;
    const step = (dir, cx) => {
      this.at = (at + dir + pick.length) % pick.length;
      handle?.focus();
      cx.notify();
      cx.stop_propagation();
    };
    const row = (it, i) => {
      const sel = i === at;
      return h_flex()
        .id(it.id)
        .h(32)
        .flex_none()
        .px(8)
        .gap(10)
        .items_center()
        .rounded(radius())
        .text_color(sel ? t.foreground : t.muted)
        .when(sel, (el) => el.bg(wash(t.foreground, "0b")))
        .hover((x) => x.bg(wash(t.foreground, "0b")).text_color(t.foreground))
        .cursor_pointer()
        .on_click(it.act)
        .child(svg(`mods/icons/${it.icon}.svg`).size(14).flex_none())
        .child(div().flex_1().min_w(0).truncate().text_size(13).child(it.label));
    };
    let seen = -1;
    return v_flex().id(menu.kind === "agent" ? "agent-menu" : "space-menu").w_full().p(6).gap(1).bg(t.popover)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden().text_size(13)
      .when(Boolean(handle), (el) => el.track_focus(handle).on_key_down((e, cx) => {
        if (e.key === "escape" || e.key === "q") { close(); cx.stop_propagation(); }
        else if (e.key === "down") step(1, cx);
        else if (e.key === "up") step(-1, cx);
        else if (e.key === "enter") {
          pick[at]?.act();
          cx.stop_propagation();
        }
      }))
      .children(items.map((it) => (it.sep ? div().h(1).mx(4).my(3).bg(wash(t.foreground, "09")) : row(it, ++seen))));
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  // Looking at a done agent makes it idle; it stays with Done until you leave
  // it rather than drop away under you. Any other change moves it at once.
  hold(list) {
    const cur = list.find((a) => a.focused);
    const same = cur && cur.address === this.held?.address;
    // Arriving, or any change but done turning idle, sets what it was.
    if (!same || cur.status !== "idle") this.held = cur ? { address: cur.address, rank: RANK[cur.status] ?? 0 } : null;
  }

  rank(a) {
    const sawDone = a.address === this.held?.address && this.held.rank === RANK.done && a.status === "idle";
    return sawDone ? RANK.done : RANK[a.status] ?? 0;
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact, nest = 0) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    const idle = st === "idle" && !on;
    return h_flex()
      .id(`sub-${k.address}`)
      .relative()
      // A sub-agent sits one step in from the agent row that drew it. Under a
      // worktree's agent that row is already two steps in (nest 2), so the old
      // fixed 40 px put the child left of its parent and outside the gutter.
      .pl(nest > 0 ? 9 + nest * 18 : 30)
      .pr(4)
      .rounded(radius())
      .h(28)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12)
      .when(this.kbPaint && this.sel === `sub-${k.address}`, (el) => el.bg(wash(t.accent, "14")))
      .hover((s) => s.bg(wash(t.foreground, "0b")))
      .on_click(() => this.focusAgent(k))
      .child(this.childMark(t))
      .child(div().mr(5).child(programTile(t, k.program, 18, 11.5).when(on, (el) => el.border_color(t.border))))
      .child(div().flex_1().min_w(0).truncate()
        .when(!idle, (el) => el.font_medium())
        .text_color(idle ? t.muted : t.foreground)
        .child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }

  // A header control: 28px, quiet until hovered, tinted while it holds a view.
  iconButton(t, id, icon, tip, action, size = 14, active = false) {
    return div().id(id).size(28).flex_none().rounded(radius()).flex().items_center().justify_center()
      .text_color(active ? t.accent : t.muted)
      .when(active, (s) => s.bg(wash(t.accent, "14")))
      .when(!active, (s) => s.hover((x) => x.bg(wash(t.foreground, "0e")).text_color(t.foreground)))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action)
      .child(svg(icon).size(size));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/icons/spinner.svg").size(11.5).mx(1).flex_none().text_color(t.accent).spin(900).tooltip("Working");
    if (a.status === "blocked" && compact) return div().size(15).flex_none().rounded(radius()).bg(wash(t.blocked, "24")).text_size(10).font_bold().text_color(t.blocked).flex().items_center().justify_center().tooltip("Needs you").child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(radius()).bg(wash(t.blocked, "20")).text_size(10).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a filled dot. Both calm enough to scan past.
    if (a.status === "idle") return div().size(6).mx(3).flex_none().rounded(radius()).border(1.5).border_color(t.idle ?? t.dim).tooltip("Idle");
    return div().size(6).mx(3).flex_none().rounded(radius()).bg(a.status === "done" ? color : "#00000000").tooltip(a.status === "done" ? "Done" : "Unknown");
  }

  childMark(t) {
    return div().w(10).flex_none().text_size(11).text_color(wash(t.muted, "cc")).child("↳");
  }

// A sub-agent: the tree lines in front of it, then its own name.
  // Helpers start folded when Settings > Look says so, until the person opens
  // one; their own fold is kept after that.
  agentOpen(a, subs) {
    if (this.helperTouched.has(a.address)) return !this.folded.has(a.address);
    if (layoutOptions().helpers === "folded" && subs.length > 0) return false;
    return !this.folded.has(a.address);
  }

  render(cx) {
    beginPaint();
    try {
    const t = native(theme());
    if (props()?.menu) return this.menuView(t, cx);
    // Alt+B leaves a token in the command bar. A copy on screen answers it on
    // this change instead of waiting for the 30 ms scan; the timer stays as the
    // fallback for a hidden copy, which does not render.
    const asked = shared("sidebar.focus");
    if (asked !== this.focusAt) {
      this.focusAt = asked;
      cx.timer.after(0, (cx) => this.focusSidebar(cx));
    }
    // The sheet asks this copy to scan. Keep the context it will spawn on.
    this.scanCx = cx;
    // Read the focus answer once per render, so every style below agrees.
    const here = this.kb();
    this.kbPaint = here;
    // Ctrl+J/K are the app's keys (the footer's dir commands), so a panel with the
    // keyboard cannot see them. Say where the keyboard is, and the footer hands
    // the walk back here.
    if (here !== this.publishedKb) {
      this.publishedKb = here;
      setShared("sidebar.kb", here);
      this.watchMoves(cx, here);
    }
    // The key already repainted this view. Step before the rows are rebuilt,
    // using the list from the paint before, so this paint shows the new row.
    const steps = this.pendingSteps();
    if (steps) this.slide(steps);
    // The rows the keyboard moves through, in the order they are drawn.
    this.entries = [];
    // One space and one pin read for this frame, whichever list draws: a place
    // whose space is gone is drawn on its own line, and a space standing in a
    // pin's place takes that pin — and its line — back, so exiting a pinned
    // space's shell never reshuffles Pinned.
    const spaceList = frameCache("spaces", spaces);
    // One pane snapshot for this frame. `place` copies the whole list per call.
    const paneList = frameCache("panes", panes);
    this.paneSnap = paneList;
    this.bindPins(spaceList);
    // A worktree whose checkout is gone is not a place to show, pinned or not:
    // its rows, its agents and its pin all go, in every view and in the sheet.
    const removed = this.removedWorktrees(spaceList, paneList);
    this.removedNow = removed;
    const pinsNow = this.shownPins(spaceList, paneList);
    // A place's name is the engine's one rule: a pinned place keeps the name it
    // was pinned with across a `cd` into a subfolder, an unpinned space follows
    // where its shell is, and a worktree is its checkout. The section a row is
    // drawn in decides nothing about its name — the same place reads the same in
    // both views, in a search, and in the command bar.
    const placeName = (s) => this.spaceName(s);
    // One layout read for the width and the header. `layout()` copies the
    // whole tree, and this frame used to ask for it twice.
    // Settings > Look: the colour-only tile by default, or the two-letter tile.
    // The find sheet draws the same choice.
    const marks = layoutOptions().space_marks ?? "color";
    const sidePx = find(frameCache("layout", layout), "sidebar")?.size?.px ?? Infinity;
    // New space lives in the header, beside the count; the count gives way
    // first in a narrow panel.
    const roomy = sidePx >= 210;
    // A checkout on its way out keeps its agents until git is done: the space is
    // still there, and its row says it is leaving.
    let list = agents().filter((a) => !removed.has(a.space));
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    // A session open in two terminals is one agent: two rows for it read as
    // two agents, and the older view is the one that lies about where it is.
    list = dedupeSessions(list, all);
    const treeMemo = new Map();
    const subsOf = (addr) => {
      let hit = treeMemo.get(addr);
      if (!hit) { hit = this.tree(all, addr); treeMemo.set(addr, hit); }
      return hit;
    };
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    this.hold(list);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(list.flatMap((a) => subsOf(a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    // Order is not part of the signature: dragging a row must not rescan git.
    // A new or removed space is. A worktree the dialog just made is drawn in
    // this frame, then git confirms it without throwing the cached summaries away.
    const idsNow = frameCache("spaces", spaces).map((s) => s.id).sort().join(",");
    const createdAt = shared("worktree.createdAt") ?? 0;
    if (createdAt !== (this.createdAt ?? 0)) {
      this.createdAt = createdAt;
      const createdNow = shared("worktree.created");
      if (createdAt && typeof createdNow === "string") this.noteCreated(createdNow, createdAt, shared("worktree.createdOn") ?? null);
    }
    const missing = this.folderMissing(paneList);
    if (idsNow !== this.ids || createdAt !== (this.createdSeen ?? 0) || missing) {
      this.ids = idsNow;
      this.createdSeen = createdAt;
      if (this.ids) this.refreshGit(cx);
    }
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...subsOf(a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    // The space keeps its spine and name weight while an agent inside it is
    // focused; the fill belongs to the agent the person is actually in.
    const focusedIn = (sp) => list.some((a) => a.focused && a.space === sp.id);

    // Each row comes back with the thing it stands for, so the keyboard can
    // walk the list in the order it is drawn.
    const withKids = (a, i, nest = 0) => {
      const subs = subsOf(a.address);
      const r = row(a, i, subs, nest);
      const mine = [{ key: `ag-${a.address}`, kind: "agent", address: a.address, pane: a.pane, spaceId: a.space, focused: a.focused }, r];
      if (!this.agentOpen(a, subs)) return [mine];
      return [mine, ...subs.map((s) => [{ key: `sub-${s.t.address}`, kind: "agent", address: s.t.address, pane: null, spaceId: a.space }, this.subRow(t, s, shown, false, nest)])];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = this.agentOpen(a, subs);
      return div()
        .id(`fold-${a.address}`)
        .h(20)
        .px(4)
        .gap(3)
        .flex()
        .items_center()
        .rounded(radius())
        .text_size(11)
        .text_color(open ? t.muted : (t[top] ?? t.muted))
        .cursor_pointer()
        .hover((s) => s.bg(wash(t.foreground, "0e")).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.helperTouched.add(a.address);
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/icons/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // The pane snapshot was taken at the top of this render.
    const leads = leadPanes(paneList);
    const tabs = new Map(frameCache("spaces", spaces).flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab), a) : (clean(a.title) || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, i, subs = [], nest = 0) => {
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      const when = this.since(a);
      const selected = this.kbPaint && this.sel === `ag-${a.address}`;
      // Bold/medium text is primary ink; normal-weight text is muted. Idle rows
      // in the quiet state stay normal and muted until focused or selected.
      const quiet = a.status === "idle" && !a.focused && !selected;
      const isPinned = a.pinned;
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = isPinned;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      return h_flex()
        .id(`ag-${a.address}`)
        .relative()
        .mx(2)
        .pl(4 + nest * 18)
        .pr(4)
        .h(28)
        .flex_none()
        .rounded(radius())
        .items_center()
        .gap(5)
        .overflow_hidden()
        .cursor_pointer()
        .when(a.focused, (el) => el.bg(t.selected))
        .when(this.kbPaint && this.sel === `ag-${a.address}`, (el) => el.bg(wash(t.accent, "14")))
        .when(!a.focused, (el) => el.hover((x) => x.bg(wash(t.foreground, "0b"))))
        .on_click(() => this.focusAgent(a))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.agentMenu(a); })
        .child(this.childMark(t))
        .child(div().id(`agent-fold-${a.address}`).flex_none()
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.helperTouched.add(a.address);
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(programTile(t, a.program, 18, 12.5).when(a.focused, (el) => el.border_color(t.border))))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().flex_1().min_w(0).max_w(full && more ? 150 : 200).truncate().text_size(13)
            .when(!quiet, (el) => el.font_medium())
            .text_color(quiet ? t.muted : t.foreground).child(name))
          .when(full && Boolean(more), el => el.child(div().flex_none().max_w(84).truncate().px(5).h(17).rounded(radius())
            .bg(wash(t.foreground, "08")).text_size(10).text_color(t.dim).flex().items_center().child(more))))
        .when(Boolean(machine), el => el.child(div().max_w(60).truncate().text_size(10).text_color(wash(t.muted, "cc")).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        // A pin belongs to a space: an agent's pin is in its right-click menu,
        // not on the row. The slot keeps the age, so widths do not move.
        .child(div().w(22).flex_none().flex().items_center().justify_end()
          .when(Boolean(when), (el) => el.child(div().flex_none().text_size(10).text_color(wash(t.muted, "cc")).child(duration(now - when)))))
        .child(this.status(t, a));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    let rows;
    {
      // The default spaces list's rows (avatar, name as given, git tail, drag to
      // reorder, right-click menu) with the find sheet's tree under them: a section
      // per space urgency, every space listed, worktrees under their checkout,
      // and each space's agents one level in.
      const allSpaces = spaceList.filter((s) => !removed.has(s.id));
      const pinOf = (s) => this.spacePin(s);
      // Every checkout this panel knows, in the shape the shared tree takes.
      // The sheet builds its forest from the same list.
      const trees = listedCheckouts();
      const kidsOf = new Map();
      const checkoutKids = new Map();
      const folders = agentFolders();
      // A checkout a space stands in is drawn as that space's own row, not as a
      // checkout row: an agent that moved into it belongs under the worktree
      // there. Sending it to `checkoutKids` hid it, because `checkoutsOf` only
      // lists checkouts nobody opened — the agent vanished with the row it was
      // waiting for.
      const atCheckout = new Map();
      for (const s of allSpaces) {
        const root = this.checkoutRecord(s, paneList)?.root;
        if (root) atCheckout.set(`${s.machine ?? ""}\u0000${tidyPath(root)}`, s.id);
      }
      for (const a of list) {
        // An agent that moved its session into a checkout belongs under that
        // checkout row, not under the space it started in: the space stays put.
        const at = tidyPath(folders.get(a.address) ?? "");
        const c = at && trees.find((w) => !w.main && tidyPath(w.path) === at);
        const holder = c ? atCheckout.get(`${c.on ?? ""}\u0000${tidyPath(c.path)}`) : null;
        if (c && holder) kidsOf.set(holder, [...(kidsOf.get(holder) ?? []), a]);
        else if (c) {
          const key = `ck-${c.on ?? ""}-${tidyPath(c.path)}`;
          checkoutKids.set(key, [...(checkoutKids.get(key) ?? []), a]);
        } else kidsOf.set(a.space, [...(kidsOf.get(a.space) ?? []), a]);
      }

      // Git as the default list reads it: repo, branch, ahead/behind, and whether
      // this checkout is a linked worktree. Both the live place and the folder a
      // space was made in count, so a shell that cds out of its worktree keeps it.
      const gitOf = (s) => this.checkoutRecord(s, paneList);
      const info = new Map(allSpaces.map((s) => [s.id, this.spaceGit(s, paneList)]));
      // Forget spaces that closed, so the remembered checkouts cannot pile up.
      const liveIds = new Set(allSpaces.map((s) => s.id));
      for (const id of this.checkoutById.keys()) if (!liveIds.has(id)) this.checkoutById.delete(id);
      // One tree for both views: which space holds each worktree and which holds
      // each checkout nobody has opened. The same spaces and folders keep the
      // tree from the frame before, so a status tick does not rebuild it.
      const forestKey = pictureKey(paneList, allSpaces);
      const forest = forestKey === this.forestKey && this.forest
        ? this.forest
        : worktreeTree(allSpaces, gitOf, trees, paneList);
      if (forest !== this.forest) {
        this.forest = forest;
        this.forestKey = forestKey;
      }
      this.worktreeSpaces = forest.worktrees;
      // "Spaces" means places to work, not the checkouts under them: a worktree
      // space is drawn under its repo, and counting it again read as a space
      // nobody could see. A pin is a place too: when its space's shell exits the
      // row stays (and opens a shell there), so the count must not drop with the
      // space. Agents are not spaces either.
      this.spaceCount = placeCount(allSpaces, pinsNow, (s) => this.isWorktree(s));

      // A worktree just made from a folded space opens it, or it would land unseen.
      const owner = shared("worktree.owner");
      const ownerId = owner && Date.now() - (owner.at ?? 0) < 2 * 60000 ? owner.space : null;
      if (ownerId) this.folded.delete(`sp-${ownerId}`);
      const byId = new Map(allSpaces.map((s) => [s.id, s]));
      const parentOf = (s) => (s && forest.parents.has(s.id) ? byId.get(forest.parents.get(s.id)) ?? null : null);
      // A worktree is nested only when a parent is there to draw it under, so it
      // can never fall out of both lists. Nested worktrees of worktrees stay
      // top-level: the tree is two levels deep.
      const isNested = (s) => Boolean(parentOf(s)) && !parentOf(parentOf(s));
      const wtOf = new Map();
      const ckOf = new Map();
      // The person's order comes first, then the scan's. `groupKeyOf` is the
      // repo identity from the sticky record; both lists are the same order the
      // reorder keys and drags write, so a row never jumps on the next scan.
      const worktreesOf = (s) => {
        let hit = wtOf.get(s.id);
        if (!hit) {
          hit = orderedPaths(groupKeyOf(s, paneList),
            allSpaces.filter((w) => forest.parents.get(w.id) === s.id),
            (w) => this.checkoutRecord(w, paneList)?.root ?? "");
          wtOf.set(s.id, hit);
        }
        return hit;
      };
      // The checkouts this space's repo holds that no space stands in, as the
      // shared tree placed them, in the same persisted order. A row asks twice
      // (the fold count and the chevron).
      const checkoutsOf = (s) => {
        const hit = ckOf.get(s.id);
        if (hit) return hit;
        const out = [];
        for (const c of trees) {
          if (forest.checkoutParents.get(`${c.on ?? ""}\u0000${c.path}`) !== s.id) continue;
          out.push(c);
        }
        const ordered = orderedPaths(groupKeyOf(s, paneList), out, (c) => c.path);
        ckOf.set(s.id, ordered);
        return ordered;
      };
      // A worktree's place among its group's worktrees: the drop line and the
      // drag both read this, never `allSpaces.indexOf` (which counts spaces of
      // every repo and machine).
      const groupRank = (id, parentId) => {
        const p = allSpaces.find((x) => x.id === parentId);
        if (!p) return -1;
        const paths = [
          ...worktreesOf(p).map((w) => tidyPath(this.checkoutRecord(w, paneList)?.root ?? "")),
          ...checkoutsOf(p).map((c) => tidyPath(c.path)),
        ];
        const row = allSpaces.find((x) => x.id === id);
        const path = row ? tidyPath(this.checkoutRecord(row, paneList)?.root ?? "") : "";
        return paths.indexOf(path);
      };

      // A fold header. Places are one flat list now, so the only group that keeps
      // a ribbon is the unheld checkouts row; it still folds and counts.
      const sectionHeader = (id, label, status, count) => {
        const open = !this.folded.has(id);
        const tone = status === "working" ? t.accent : (status ? (t[status] ?? t.dim) : null);
        return h_flex()
          .id(id)
          .mx(2)
          .pl(7)
          .pr(5)
          .h(26)
          .mt(6)
          .flex_none()
          .gap(6)
          .items_center()
          .rounded(radius())
          .cursor_pointer()
          .hover((s) => s.bg(wash(t.foreground, "05")))
          .on_click((_e, cx) => {
            open ? this.folded.add(id) : this.folded.delete(id);
            cx.notify();
          })
          .when(Boolean(tone), (el) => el.child(div().size(5).flex_none().rounded(radius()).bg(tone)))
          .child(div().flex_none().text_size(11).font_medium().text_color(tone ?? t.dim).child(label))
          // Open, the count is a quiet number beside the label; folded it is the
          // only thing left saying how much is inside, so it earns a pill.
          .when(open, (el) => el.child(div().flex_none().text_size(10).font_medium().text_color(t.dim).child(String(count))))
          .when(!open, (el) => el.child(countPill(t, count)))
          .child(div().h(1).flex_1().bg(wash(t.foreground, "07")))
          .child(svg(`mods/icons/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(t.dim));
      };

      // One space, drawn the way the default list draws it: avatar (a branch for
      // a worktree), the name as given, and only what's unusual on the right.
      const spaceRow = (s, kids, depth, sect, places = null) => {
        const id = `sp-${s.id}`;
        const open = !this.folded.has(id);
        const g = info.get(s.id);
        const tree = depth > 0;
        // A checkout at the top of a section (a worktree whose repo has no space
        // here) keeps the branch mark, not the avatar: it reads as the checkout it
        // is, and it never gains a space's drag or its pin.
        const linked = !tree && this.isWorktree(s);
        const pin = pinOf(s);
        const removal = this.removalForRow({ kind: "space", s });
        const fill = marks === "letter" ? spaceColor(t, s) : spaceDot(t, s);
        // Folded, it still says what is hidden, and how urgent the agents inside
        // are: a chevron alone made "2 agents need you in here" invisible.
        const hidden = open ? 0 : kids.length + worktreesOf(s).length + checkoutsOf(s).length;
        const top = kids.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
        const topTone = top === "blocked" ? t.blocked : top === "done" ? t.done : top === "working" ? t.accent : null;
        const label = placeName(s, sect);
        // `places` is the section's own order: Pinned rows follow the pin list,
        // a status section the app's order inside it. The drop line must use that
        // order, not `allSpaces` (a pin order and the app order differ the moment
        // a pinned row is moved, and the line would flip sides under the drag).
        const index = tree ? groupRank(s.id, forest.parents.get(s.id))
          : places ? places.findIndex((x) => x.id === s.id) : allSpaces.indexOf(s);
        const from = this.pressed === null ? -1
          : (tree && this.pressParent != null ? groupRank(this.pressed, this.pressParent)
            : places && !this.pressTree ? places.findIndex((x) => x.id === this.pressed)
              : allSpaces.findIndex((x) => x.id === this.pressed));
        // The drop line belongs to the drag's own list: a space in its section
        // and on its machine, a worktree among its repo's worktrees.
        const overHere = this.pressed !== null && this.over === s.id && this.pressed !== s.id
          && this.pressSect === sect
          && (tree
            ? this.pressTree && this.pressParent === forest.parents.get(s.id)
            : !this.pressTree && this.pressMachine === (s.machine ?? null));
        // The pin is an action, not a badge: it appears on the row under the
        // keyboard or the pointer. Notify only when the row changes, not on
        // every mouse move across the same row.
        const hovered = (this.kbPaint && this.sel === id) || this.hoverRow === id;
        const foldable = kids.length > 0 || worktreesOf(s).length > 0 || checkoutsOf(s).length > 0;
        // The row's background while the pointer is on it, so an overlay control
        // covers its own stretch instead of the badges showing through.
        const rowBg = s.active && !focusedIn(s) ? t.selected
          : this.kbPaint && this.sel === id ? wash(t.accent, "14")
            : t.hover;
        return h_flex()
          .id(id)
          .relative()
          .mx(2)
          .pl(tree ? 22 : 7)
          .pr(3)
          .h(tree ? 28 : 30)
          .flex_none()
          .gap(5)
          .items_center()
          .rounded(radius())
          .overflow_hidden()
          .when(s.active && !focusedIn(s), (el) => el.bg(t.selected))
          .when(this.kbPaint && this.sel === id, (el) => el.bg(wash(t.accent, "14")))
          .when(removal?.status === "removing", (el) => el.opacity(0.7))
          .when(!s.active, (el) => el.hover((x) => x.bg(t.hover)))
          .when(this.pressed === s.id && this.over !== s.id, (el) => el.opacity(0.45))
          .when(overHere, (el) => el.child(div()
            .absolute().left(6).right(6).h(2).rounded(radius()).bg(t.accent)
            .when(from < index, (l) => l.bottom(0))
            .when(from > index, (l) => l.top(0))))
          .on_mouse_down("left", (_e, cx) => {
            cx.stop_propagation();
            // A row on its way out is not a place to go or to drag: the folder
            // may be half gone, and the row already says so.
            if (removal) { this.pressed = null; this.over = null; return; }
            // A worktree is dragged inside its own repo group (it has its own
            // persisted order); it is never a `space.move`. A checkout whose repo
            // has no row here is not a space of any section: it opens on click and
            // keeps the order its repo's list has. Anything else is a space in its
            // section.
            if (linked) { this.pressed = null; this.over = null; return; }
            this.pressed = s.id; this.over = s.id;
            this.pressSect = sect;
            this.pressMachine = s.machine ?? null;
            this.pressTree = Boolean(tree);
            this.pressParent = tree ? (forest.parents.get(s.id) ?? null) : null;
          })
          .on_mouse_move((_e, cx) => {
            if (this.pressed === null) { if (this.over !== null) { this.over = null; cx.notify(); } return; }
            let over = null;
            if (tree) {
              // A worktree lands only among its own group's worktrees, and only
              // while the press began on one.
              over = this.pressTree && this.pressParent != null
                && forest.parents.get(s.id) === this.pressParent && this.pressed !== s.id ? s.id : null;
            } else if (!this.pressTree && this.pressSect === sect && this.pressMachine === (s.machine ?? null)) {
              over = s.id;
            }
            if (this.over !== over) { this.over = over; cx.notify(); }
          })
          .on_hover((over, cx) => {
            const next = over ? id : null;
            if (this.hoverRow !== next) { this.hoverRow = next; cx.notify(); }
          })
          .on_mouse_up("left", (_e, cx) => {
            const was = this.pressed;
            const over = this.over;
            const sectOk = this.pressSect === sect;
            const machineOk = this.pressMachine === (s.machine ?? null);
            const pressTree = this.pressTree;
            const parent = this.pressParent;
            this.pressed = null;
            this.over = null;
            this.pressSect = null;
            this.pressMachine = null;
            this.pressTree = false;
            this.pressParent = null;
            // Enter and click share one rule (`openRow`): a removing row never
            // opens, and a top-level checkout row opens like any other row.
            if (removal) { cx.notify(); return; }
            if (tree) {
              // A click opens it. A drag inside the group reorders the checkouts;
              // a drag from anywhere else does nothing.
              if (was !== null && over === s.id && was !== s.id && pressTree && parent != null
                && forest.parents.get(s.id) === parent) {
                const from = allSpaces.find((x) => x.id === was);
                const fromPath = this.checkoutRecord(from, paneList)?.root ?? null;
                const toPath = this.checkoutRecord(s, paneList)?.root ?? null;
                if (fromPath && toPath) {
                  const p = allSpaces.find((x) => x.id === parent);
                  const groupKey = p ? groupKeyOf(p, paneList) : null;
                  const paths = groupKey ? this.pathSiblings(groupKey, allSpaces, trees) : [];
                  const at = (x) => paths.findIndex((q) => tidyPath(q) === tidyPath(x));
                  const dir = at(toPath) > at(fromPath) ? 1 : -1;
                  if (movePathWithin(groupKey, paths, fromPath, toPath, dir)) {
                    touchWorkspace();
                    persistWorkspace();
                    this.sel = `sp-${was}`;
                  }
                }
              } else if (was === null || was === s.id) this.openSpace(s);
              cx.notify();
              return;
            }
            if (was !== null && !pressTree && over === s.id && was !== s.id && sectOk && machineOk) {
              // The same landing rule the sheet's drag and both views' keys use:
              // a drop on the row below lands after it, on the row above before it.
              const ids = this.drawnSpaces(sect).map((x) => x.id);
              const from = ids.indexOf(was), to = ids.indexOf(s.id);
              if (from >= 0 && to >= 0) {
                this.landReorder(spaces().find((x) => x.id === was), s, ids, to > from ? 1 : -1);
              }
            } else if (was === null || was === s.id) this.openSpace(s);
            cx.notify();
          })
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.spaceMenu(s); })
          // The one the window shows: a spine down its edge, the way the app
          // marks the pane you are in, and a name that steps forward.
          .when(s.active, (el) => el.child(div().absolute().left(0).top(6).bottom(6).w(2).rounded(radius()).bg(t.accent)))
          // Worktree rows carry the same quiet child arrow as agent rows, then
          // their branch mark.
          .when(tree || linked, (el) => el.child(this.childMark(t)))
          .when(tree, (el) => el.child(svg("mods/icons/branch.svg").size(12).flex_none().text_color(t.dim)))
          .when(linked, (el) => el.child(svg("mods/icons/branch.svg").size(13).flex_none().text_color(t.muted)))
          .when(!tree && !linked, (el) => el.child(
            marks === "letter"
              ? div().w(18).h(18).flex_none().rounded(radius()).bg(wash(fill, "26")).relative()
                .flex().items_center().justify_center()
                .border(1).border_color(s.active ? t.border : wash(fill, "3a"))
                .text_size(8.5).font_semibold().text_color(fill).child(spaceInitials(label))
                // Pinned is the one section not named after a state, so there the
                // tile carries it as a bead on the corner, like a portrait's status.
                .when(/pinned$/.test(sect) && Boolean(s.status) && s.status !== "idle", (el) => el.child(div()
                  .absolute().right(-2).bottom(-2).size(6).flex_none().rounded(radius())
                  .bg(s.status === "working" ? t.accent : (t[s.status] ?? t.dim))
                  .border(1).border_color(t.chrome)
                  .tooltip(s.status === "blocked" ? "Needs you" : s.status === "done" ? "Done" : "Working")))
              // The same slot keeps every row's name on one line in Color mode.
              : div().w(18).h(18).flex_none().rounded(radius()).bg(wash(fill, "24"))
                .border(1).border_color(wash(fill, "38")).flex().items_center().justify_center()
                .child(div().size(7).flex_none().rounded(radius()).bg(fill))
          ))
          // The name comes first and keeps its room up to 120 px; past that it
          // truncates like any other label instead of running under the counts.
          // Medium is foreground; normal-weight names are muted and lift on
          // hover or keyboard focus, matching the workspace's bold/regular contrast.
          .child(div().flex_shrink(1).min_w(0).max_w(120).truncate().text_size(12)
            .when(s.active, (el) => el.font_medium())
            .text_color(s.active || hovered ? t.foreground : t.muted).child(label))
          // The branch tag sits right against the name, so the row reads as one
          // line: "cliamp [test]". It shrinks like a label, never pushing the
          // name out.
          .when(!removal && Boolean(g), (el) => {
            const tag = this.gitTag(g, label);
            return el.when(Boolean(tag), (row) => row.child(
              placeBadge(t, tag.text, tag.kind).flex_shrink(0.3)
            ));
          })
          // The counts sit right after the branch, at their own width: a tail that
          // grew with the row used to eat the width the name and its badge needed.
          // A place without git yet (a new space, a folder outside a repo) gets the
          // spacer instead. A removal takes the tail's place: the row is saying
          // what is happening.
          .when(!removal, (el) => el.child(g ? this.gitTail(g, t) : div().flex_1()))
          .when(Boolean(removal), (el) => el.child(div().flex_1()).child(removalTag(t, removal)))
          .when(hidden > 0, (el) => el.child(countPill(t, hidden, topTone)))
          // The slack goes after the counts, so the fold and the pin stay at the
          // row's end without taking room from the name. (A row without git
          // already has its spacer.)
          .when(!removal && Boolean(g), (el) => el.child(div().flex_1()))
          // A row at rest gives all of its width to the name and its tags: only
          // the fold keeps a slot (it is the way into a space's contents), and
          // both buttons are only painted while the pointer or the keyboard is
          // on the row. The pin rides over the row's end instead of holding
          // space no one is using.
          .when(foldable, (el) => el.child(div().size(16).flex_none().flex().items_center().justify_center()
            .when(hovered, (slot) => slot.child(div()
            .id(`sfold-${s.id}`)
            .size(16)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(radius())
            .hover((x) => x.bg(wash(t.foreground, "0e")))
            .on_mouse_down("left", (_e, cx) => {
              cx.stop_propagation();
              open ? this.folded.add(id) : this.folded.delete(id);
              cx.notify();
            })
            // The row opens when its own press ends here; stop the matching
            // release too, so folding never doubles as opening the space.
            .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
            .child(svg(`mods/icons/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(t.dim))))))
          // A pin shows on a pinned space, and on the row the keyboard is on.
          // A pin belongs to a space: a worktree is a checkout drawn under its
          // repo, not a place of its own to keep.
          .when(!tree && !linked && hovered, (el) => el.child(div()
            .absolute().top(0).bottom(0).right(foldable ? 22 : 3)
            .flex().items_center().rounded(radius()).bg(rowBg).child(div()
            .id(`spin-${s.id}`)
            .size(18)
            .flex_none()
            .rounded(radius())
            .flex().items_center().justify_center()
            .text_color(pin ? t.accent : t.muted)
            .when(Boolean(pin), (x) => x.bg(wash(t.accent, "14")))
            .cursor_pointer()
            .hover((x) => x.bg(wash(t.foreground, "10")).text_color(t.foreground))
            .tooltip(pin ? "Unpin space" : "Pin space to the top")
            .on_mouse_down("left", (_e, cx) => {
              cx.stop_propagation();
              this.pinRow({ kind: "space", s });
              cx.notify();
            })
            // The row opens when its own press ends here; stop the matching
            // release too, so pinning never doubles as opening the space.
            .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
            .child(svg(`mods/icons/${pin ? "pin-off" : "pin"}.svg`).size(12)))));
      };

      const checkoutRow = (s, c) => {
        const removal = removalOf(c.path, s.machine ?? null);
        const id = `ck-${s.machine ?? ""}-${c.path}`;
        const on = this.kbPaint && this.sel === id;
        return h_flex()
          .id(id)
          .relative()
          .mx(2)
          .pl(22)
          .pr(4)
          .h(28)
          .flex_none()
          .gap(5)
          .items_center()
          .rounded(radius())
          .overflow_hidden()
          .text_color(on ? t.foreground : t.muted)
          .when(on, (x) => x.bg(wash(t.accent, "14")))
          .when(removal?.status === "removing", (x) => x.opacity(0.7))
          .hover((x) => x.bg(t.hover).text_color(t.foreground))
          .cursor_pointer()
          .tooltip(removal?.status === "failed" ? removal.error : `${c.path} · click to open it as a space`)
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.checkoutMenu(c.path, s.machine); })
          .on_click(() => { if (removal?.status === "removing") return; this.openCheckout({ path: c.path, on: s.machine ?? null, c }); })
          .child(this.childMark(t))
          .child(svg("mods/icons/branch.svg").size(12).flex_none().text_color(t.muted))
          .child(div().flex_shrink(1).min_w(30).max_w(150).truncate().text_size(12).child(c.branch ?? base(c.path)))
          .when(!removal, (el) => el.child(div().flex_1()))
          .when(Boolean(removal), (el) => el.child(div().flex_1()).child(removalTag(t, removal)));
      };

      // A checkout row carries the agents whose sessions moved into it. They
      // are no longer children of the space they started in, so the row they
      // belong to is where their keyboard order and their status are drawn.
      const withCheckoutKids = (s, c) => {
        const key = `ck-${c.on ?? ""}-${tidyPath(c.path)}`;
        const mine = [{ key, kind: "checkout", path: c.path, machine: s.machine ?? null, at: 0 }, checkoutRow(s, c)];
        const kids = checkoutKids.get(key) ?? [];
        // The checkout row itself is one level in (pl 36). Its agents are its
        // children, so they take the next level (nest 2): at nest 1 they sat at
        // the same indent as the checkout and read as rows at the bottom of the
        // repo, not as the worktree's own.
        return [mine, ...kids.flatMap((a, i) => {
          order.push(a.address);
          return withKids(a, i, 2);
        })];
      };

      // A pin whose space is gone is still a place to open, exactly as the sheet
      // draws it. Leaving it out here made the two views disagree about how many
      // pins there are.
      const pinSpaceRow = (p) => {
        const key = `pin-${p.machine ?? ""}-${norm(p.folder)}`;
        // The colour the place was pinned with, so the row keeps its avatar when
        // its space's shell exits; a pin from an older build falls back to the
        // folder's own colour.
        const tone = p.color ?? folderColor(p.folder);
        // The dot reads in the theme's colour; the tile keeps the strong fill
        // the same tile shape.
        const color = tone.startsWith("#") ? tone
          : marks === "letter" ? (MARK[tone] ?? t[tone] ?? t.dim) : (t[tone] ?? MARK[tone] ?? t.dim);
        const name = pinLabel(p);
        const rowHovered = (this.kbPaint && this.sel === key) || this.hoverRow === key;
        // A pinned place stays read while its space is closed, so it can still
        // say which branch it is on.
        const g = this.git?.[`${p.machine ?? ""}${SEP}${tidyPath(p.folder ?? "")}`] ?? null;
        return h_flex()
          .id(key)
          .relative()
          .mx(2)
          .pl(7)
          .pr(5)
          .h(28)
          .flex_none()
          .gap(7)
          .items_center()
          .rounded(radius())
          .overflow_hidden()
          .text_color(rowHovered ? t.foreground : t.muted)
          .when(this.kbPaint && this.sel === key, (x) => x.bg(wash(t.accent, "14")))
          .hover((x) => x.bg(t.hover).text_color(t.foreground))
          .cursor_pointer()
          .tooltip(`${p.folder} · click to open a shell there`)
          .on_hover((over, cx) => {
            const next = over ? key : null;
            if (this.hoverRow !== next) { this.hoverRow = next; cx.notify(); }
          })
          .on_click(() => this.openRow({ kind: "pin", pin: { ...p } }))
          .child(marks === "letter"
            ? div().w(18).h(18).flex_none().rounded(radius()).bg(wash(color, "26"))
              .flex().items_center().justify_center()
              .border(1).border_color(wash(color, "3a"))
              .text_size(8.5).font_semibold().text_color(color)
              .child(spaceInitials(name))
            : div().w(18).h(18).flex_none().rounded(radius()).bg(wash(color, "24"))
              .border(1).border_color(wash(color, "38")).flex().items_center().justify_center()
              .child(div().size(8).flex_none().rounded(radius()).bg(color)))
          .child(div().flex_shrink(1).min_w(30).max_w(150).truncate().text_size(12).child(name))
          .when(Boolean(g), (el) => {
            const tag = this.gitTag(g, name);
            return el.when(Boolean(tag), (row) => row.child(
              placeBadge(t, tag.text, tag.kind).flex_shrink(0.3)
            ));
          })
          .when(Boolean(p.machine), (el) => el.child(div().max_w(60).truncate().text_size(10).text_color(t.dim).child(p.machine)))
          .child(div().flex_1())
          // Clicking the unpin mark is the pin action, not a row open: stop
          // both the press and the release, then unpin the place.
          .child(rowHovered ? div()
            .id(`spin-pin-${p.machine ?? ""}-${norm(p.folder)}`)
            .size(18).flex_none().rounded(radius()).flex().items_center().justify_center()
            .text_color(t.accent).bg(wash(t.accent, "14")).cursor_pointer()
            .hover((x) => x.bg(wash(t.foreground, "10")).text_color(t.foreground))
            .tooltip("Unpin space")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.pinRow({ kind: "pin", pin: { ...p, machine: p.machine ?? null } });
              cx.notify();
            })
            .child(svg("mods/icons/pin-off.svg").size(12)) : div().w(12).flex_none());
      };

      const out = [];
      const order = [];
      const emitSpace = (s, depth, sect, places = null) => {
        const kids = kidsOf.get(s.id) ?? [];
        const id = `sp-${s.id}`;
        const open = !this.folded.has(id);
        out.push(spaceRow(s, kids, depth, sect, places));
        this.entries.push({ key: id, kind: "space", id: s.id, name: placeName(s, sect), linked: this.isWorktree(s), sect, at: out.length - 1 });
        if (!open) return;
        kids.forEach((a, i) => {
          order.push(a.address);
          for (const [entry, el] of withKids(a, i, depth + 1)) {
            out.push(el);
            this.entries.push({ ...entry, at: out.length - 1 });
          }
        });
        if (depth === 0) for (const w of worktreesOf(s)) emitSpace(w, 1, sect);
        if (depth === 0) for (const c of checkoutsOf(s)) {
          for (const [entry, el] of withCheckoutKids(s, c)) {
            out.push(el);
            this.entries.push({ ...entry, at: out.length - 1 });
          }
        }
      };

      // Nested worktrees are drawn under their checkout, never as their own
      // section, and a pinned space keeps its place at the top.
      const nested = new Set(allSpaces.filter((s) => isNested(s)).map((s) => s.id));
      const top = allSpaces.filter((s) => !nested.has(s.id));

      // One block per machine once there is more than one, as the default list
      // does: this computer first, then the others by name, each with what is
      // known about reaching it, its own "+" and a New space row when it is empty.
      // Machines: this computer, then every other one any of the sources knows —
      // a space, a configured machine, one being reconnected. hc is what says
      // whether it is reachable, needs a login, or was rebuilt under us.
      const known = [...new Set([
        ...machines().map((m) => m.name).filter(Boolean),
        ...this.hcMachines.map((m) => m.name).filter(Boolean),
        ...Object.keys(this.reconnecting),
        ...top.map((s) => s.machine ?? null).filter(Boolean),
      ])].sort();
      const machineList = [null, ...known];
      const manyMachines = machineList.length > 1;

      const machineHeader = (m, mine) => {
        const id = `mach-${m ?? "local"}`;
        const open = !this.machinesFolded.has(m ?? "");
        const st = m ? this.hcMachines.find((x) => x.name === m) ?? null : null;
        const repair = m ? this.reconnecting[m] ?? null : null;
        const rebuilt = Boolean(repair) || this.rebuilt(st);
        const login = st?.state === "needs_login" ? `hc machine login ${m}` : null;
        const connected = !m || (st?.state === "connected" && !rebuilt);
        const word = !m || connected ? "" : repair?.busy ? "connecting…" : rebuilt ? (repair?.error ?? "rebuilt") : String(st?.state ?? "asleep").replace(/_/g, " ");
        const tone = connected ? t.ansi2 : (login || rebuilt ? t.blocked : t.dim);
        // Folded, the header still says how many spaces it holds and how urgent.
        const urgent = mine.reduce((r, sp) => Math.max(r, RANK[sp.status ?? "idle"] ?? 1), 0);
        const urgentTone = urgent >= RANK.blocked ? t.blocked : urgent === RANK.done ? t.done : urgent === RANK.working ? t.accent : null;
        return [
          h_flex()
            .id(id)
            .mx(4)
            .px(8)
            .pt(10)
            .h(28)
            .flex_none()
            .gap(7)
            .items_center()
            .rounded(radius())
            .cursor_pointer()
            .hover((x) => x.bg(wash(t.foreground, "06")))
            .on_click((_e, cx) => {
              open ? this.machinesFolded.add(m ?? "") : this.machinesFolded.delete(m ?? "");
              localStorage.setItem("agents.machines.folded", JSON.stringify([...this.machinesFolded]));
              cx.notify();
            })
            .child(svg(`mods/icons/${m ? "server" : "monitor"}.svg`).size(13).flex_none().text_color(t.dim))
            .child(h_flex().flex_1().min_w(0).gap(7).items_center()
              .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(m ?? "This computer"))
              .when(Boolean(word), (el) => el.child(div().flex_none().max_w(96).truncate().text_size(10).text_color(tone === t.blocked ? t.blocked : t.dim).child(word)))
              .when(rebuilt, (el) => el.child(div()
                .id(`mconnect-${m}`)
                .flex_none()
                .text_size(10)
                .text_color(repair?.error ? t.blocked : t.accent)
                .hover((x) => x.text_color(t.foreground))
                .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
                .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(st ?? repair?.machine ?? { name: m }, cx); })
                .child(repair?.busy ? "Connecting…" : "Connect"))))
            .when(!open && mine.length > 0, (el) => el.child(countPill(t, mine.length, urgentTone)))
            .when(connected, (el) => el.child(div()
              .id(`madd-${m ?? "local"}`)
              .size(18)
              .flex_none()
              .rounded(radius())
              .flex()
              .items_center()
              .justify_center()
              .hover((x) => x.bg(t.hover).text_color(t.foreground))
              .tooltip(`New space on ${m ?? "this computer"}`)
              .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); })
              .child(svg("mods/icons/plus.svg").size(11).text_color(t.muted))))
            .child(div().size(6).flex_none().rounded(radius()).bg(tone))
            .child(svg(`mods/icons/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(t.muted)),
          // A machine that needs a login says what to run, and copies it.
          ...(open && login ? [h_flex()
            .id(`mlogin-${m}`)
            .mx(4)
            .px(8)
            .pb(5)
            .gap(6)
            .items_center()
            .flex_none()
            .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.blocked).tooltip(login).child(login))
            .child(div()
              .id(`mcopy-${m}`)
              .flex_none()
              .px(6)
              .py(2)
              .rounded(radius())
              .text_size(10)
              .text_color(t.foreground)
              .bg(t.raised)
              .cursor_pointer()
              .hover((x) => x.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copied = login; cx.notify(); })
              .child(this.copied === login ? "Copied" : "Copy"))] : []),
        ];
      };

      const newSpaceRow = (m) => h_flex()
        .id(`mnew-${m ?? "local"}`)
        .mx(4)
        .px(8)
        .h(28)
        .flex_none()
        .gap(7)
        .items_center()
        .rounded(radius())
        .text_size(12)
        .text_color(t.dim)
        .hover((x) => x.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .child(svg("mods/icons/plus.svg").size(12))
        .child("New space there");

      // The pins were read once at the top of the frame. A pin whose space is
      // gone still names a repo:
      // its unopened checkouts and the worktree spaces that hang under no space
      // any more stay under it, so closing a space hides nothing that belongs to
      // the place.
      const pinnedIds = new Set(pinsNow.filter(({ s }) => s).map(({ s }) => s.id));
      const pinRepo = (p) => pinnedRepo(p, this.git);
      const pinCheckouts = (p) => {
        const repo = pinRepo(p);
        if (!repo) return [];
        const out = [];
        for (const c of trees) {
          // The tree keys its checkouts with NUL (`<on>\0<path>`), the same key
          // `opened` and `checkoutParents` hold. A SEP here missed both sets, so
          // a checkout already open as a worktree space was drawn a second time
          // as an unopened row under the pin.
          const key = `${c.on ?? ""}\u0000${tidyPath(c.path)}`;
          if (`${c.on ?? ""}${SEP}${tidyPath(c.repoMain ?? "")}` !== repo) continue;
          if (forest.checkoutParents.has(key) || forest.opened.has(key)) continue;
          out.push(c);
        }
        return orderedPaths(repo, out, (c) => c.path);
      };
      const pinWorktrees = (p) => {
        const repo = pinRepo(p);
        if (!repo) return [];
        return orderedPaths(repo, allSpaces.filter((w) => this.isWorktree(w)
          && !forest.parents.has(w.id)
          && (w.machine ?? null) === (p.machine ?? null)
          && `${w.machine ?? ""}${SEP}${tidyPath(this.checkoutRecord(w, paneList)?.main ?? "")}` === repo),
          (w) => this.checkoutRecord(w, paneList)?.worktreePath
            ?? this.checkoutRecord(w, paneList)?.root ?? "");
      };
      // What a place row drew under itself, so the Worktrees section does not
      // draw the same row twice.
      const drawnPinWorktrees = new Set();
      const drawnPinCheckouts = new Set();
      for (const m of machineList) {
        // The one order this tree and the sheet share: pinned places in their
        // slots, then what needs you, done, working, idle.
        const mine = orderedPlaces(top.filter((s) => (s.machine ?? null) === m), pinsNow);
        const mid = `mach-${m ?? "local"}`;
        const open = !this.machinesFolded.has(m ?? "");
        if (manyMachines) {
          out.push(...machineHeader(m, mine));
          if (!open) continue;
          if (!mine.length) out.push(newSpaceRow(m));
        }
        // A worktree is a checkout, never a row of a section: one whose repo has
        // no space here is drawn with the other unheld checkouts, below.
        const loose = mine.filter((s) => !pinnedIds.has(s.id) && !this.isWorktree(s));
        // One flat list: the pins in the order they were made, then every other
        // place. No Pinned or status header — a place's state shows on its own
        // row, and the fixed "Spaces" row carries the activity readout. The
        // section id stays on the entry, so a drag and Ctrl+Shift+J/K still step
        // inside the row's own group (the pins, or one status).
        const pins = pinsNow.filter(({ p }) => (p.machine ?? null) === m);
        const pinnedSect = manyMachines ? `${mid}-pinned` : "sec-pinned";
        // One slot per pin, in the order the pins were made — the sheet draws the
        // same order. A place whose space is gone keeps its line, and the space a
        // click opens there takes that line back, so a pinned space never moves
        // down the list when its shell exits.
        //
        // The live places of this ribbon, in the pin order the rows are drawn:
        // the drag's line and the step's neighbours read this, never the app's
        // order (the two differ as soon as a pin is moved).
        const pinPlaces = pins.filter(({ s }) => s && !this.isWorktree(s)).map(({ s }) => s);
        // Their worktrees come with them: a pinned repo brings its checkouts.
        for (const { p, s } of pins) {
          if (s && !this.isWorktree(s)) { emitSpace(s, 0, pinnedSect, pinPlaces); continue; }
          const key = `pin-${p.machine ?? ""}-${norm(p.folder)}`;
          out.push(pinSpaceRow(p));
          this.entries.push({ key, kind: "pin", pin: { ...p, machine: p.machine ?? null }, at: out.length - 1 });
          // The place keeps its checkouts: the repo outlives the space that
          // named it, so a closed space still shows what hangs under it.
          for (const w of pinWorktrees(p)) {
            emitSpace(w, 1, pinnedSect);
            drawnPinWorktrees.add(w.id);
          }
          for (const c of pinCheckouts(p)) {
            for (const [entry, el] of withCheckoutKids({ machine: p.machine ?? null }, c)) {
              out.push(el);
              this.entries.push({ ...entry, at: out.length - 1 });
            }
            drawnPinCheckouts.add(`${p.machine ?? ""}${SEP}${tidyPath(c.path)}`);
          }
        }
        // Everything else, in the order the shared sort already gives: what needs
        // you, done, working, idle, then the app's order inside each state.
        for (const s of loose) {
          const r = RANK[s.status ?? "idle"] ?? RANK.idle;
          const id = manyMachines ? `${mid}-sec-${r}` : `sec-${r}`;
          emitSpace(s, 0, id, loose.filter((x) => (RANK[x.status ?? "idle"] ?? RANK.idle) === r));
        }
        // A checkout with no space to hang under — opened as a space, or only
        // listed. The sheet lists these too; leaving them out here is how the two
        // views disagreed. An opened one keeps its space (and its agents) and is
        // still drawn as a checkout, never as a place of its own.
        const orphans = trees.filter((c) => (c.on ?? null) === m
          && !forest.checkoutParents.has(`${c.on ?? ""}\u0000${c.path}`)
          && !forest.opened.has(`${c.on ?? ""}\u0000${norm(c.path).replace(/\/+$/, "")}`)
          && !drawnPinCheckouts.has(`${c.on ?? ""}${SEP}${tidyPath(c.path)}`));
        const homeless = mine.filter((s) => this.isWorktree(s) && !forest.parents.has(s.id)
          && !drawnPinWorktrees.has(s.id));
        if (orphans.length || homeless.length) {
          const id = manyMachines ? `${mid}-worktrees` : "sec-worktrees";
          out.push(sectionHeader(id, "Worktrees", null, homeless.length + orphans.length));
          if (!this.folded.has(id)) {
            for (const s of homeless) emitSpace(s, 0, id);
            for (const c of orphans) {
              for (const [entry, el] of withCheckoutKids({ machine: m }, c)) {
                out.push(el);
                this.entries.push({ ...entry, at: out.length - 1 });
              }
            }
          }
        }
      }
      this.publishOrder(order);
      rows = out;
    }
    // The key shown on New space is the binding the person actually has; the
    // search sheet reads the same keymap for its own New space hint.
    const newKey = shortcutOf("command-bar.new_space") || shortcutOf("agents-list.new_space") || shortcutOf("space.new");

    return v_flex()
      .id("sidebar-surface")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "sidebar-menu", kind: "popup", width: 250, frame: "none" }); })
      // No top edge: the header starts at y 0 and its hairline lands on the
      // command bar's.
      .border(1)
      .border_t(0)
      .border_color(this.kbPaint ? t.border : t.chrome)
      .when(this.kbPaint, (el) => el.bg(wash(t.accent, "08")))
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_key_up((e) => { if (e.key === "j" || e.key === "k") this.stopReorder(); })
      // A press inside comes back to the list; a press anywhere else ends the
      // keyboard mode even when the app leaves focus where it was.
      .on_mouse_down("left", (_e, cx) => this.touch(cx))
      .on_mouse_down_out((_e, cx) => this.blur(cx))
      .child(
          h_flex()
            .px(11)
            .h(38)
            .pt(3)
            .pb(4)
            .flex_none()
            .gap(7)
            .items_center()
            .child(div().flex_none().text_size(12).text_color(this.kbPaint ? t.accent : t.dim).child("Spaces"))
            // The total is context, not a badge: a quiet number beside the
            // label, leaving the pills for the counts that need a tone.
            .when(roomy, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim)
              .child(String(this.spaceCount ?? frameCache("spaces", spaces).length))))
            .child(activityReadout(t))
            .child(div().flex_1())
            .child(this.iconButton(t, "spaces-new", "mods/icons/plus.svg", "New space", () => this.newSpace(), 13)),
        )
      // The list, scrolled and barred by this mod (see `scroller`). The empty
      // state is a row like any other, so it scrolls with the rest.
      .child(this.scroller(t, rows.length === 0
        ? [v_flex().flex_none().px(20).pt(34).gap(7).items_center()
          .child(div().size(36).rounded(radius()).bg(wash(t.foreground, "06")).border(1).border_color(wash(t.foreground, "0c"))
            .flex().items_center().justify_center()
            .child(svg("mods/icons/folder-plus.svg").size(16).text_color(t.muted)))
          .child(div().text_size(13).font_medium().text_color(t.foreground).child("No spaces yet"))
          .child(div().text_size(11).text_color(wash(t.muted, "cc")).text_center()
            .child("A space is a place to work: a repo, a folder. Make one here, or find anything with Alt+F."))
          .child(h_flex().id("empty-new-space").mt(6).h(28).px(10).gap(6).rounded(radius()).items_center()
            .bg(wash(t.accent, "16")).text_color(t.accent).cursor_pointer()
            .hover((x) => x.bg(wash(t.accent, "14")).text_color(t.foreground))
            .on_hover((over, cx) => {
              const next = over ? "empty-new-space" : null;
              if (this.hoverRow !== next) { this.hoverRow = next; cx.notify(); }
            })
            .on_click(() => this.newSpace())
            .child(svg("mods/icons/plus.svg").size(12))
            .child(div().text_size(12).font_medium().child("New space"))
            .when(Boolean(newKey) && this.hoverRow === "empty-new-space", (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(newKey))))]
        : rows, "spaces", { padTop: 0, padBottom: 3 }));
    } finally { endPaint(); }
  }
}

