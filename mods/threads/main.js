// Herdr threads in the T3 Code sidebar style.
//
// One card per live Herdr terminal: the space as the project line (its colour
// tile, name and age), the terminal/agent title, and the place it runs (laptop
// mark, folder/branch, program, state). Clicking a card switches to that
// terminal; the list windows its rows and keeps its scrollbar hidden.
//
// Agents are also saved as threads, like T3 Code: the last open agent is
// remembered across app and core restarts and reopened on start (resuming its
// session when the agent reports one), and threads stay in the list after
// their terminal is gone so clicking one opens the agent again.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  theme,
  layout,
  shared,
  spaces,
  agents,
  panes,
  terminals,
  focused,
  run,
  checking,
  settings,
  knownAgents,
  hc,
  props,
  openOverlay,
  closeOverlay,
  setShared,
} from "herdr";
import { native, radius } from "./native.js";
import {
  STORE_KEY,
  emptyDoc,
  parseDoc,
  syncThreads,
  noteOpen,
  removeThread,
  sessionOf,
  sessionPathOf,
  originalArgv,
  launchArgv,
  commandString,
  shellQuote,
  isAgentThread,
} from "./thread-store.js";

const ROW_H = 74;
const HEADER_H = 38;
const PAD_TOP = 2;
const PAD_BOTTOM = 6;

// The same activity readout the Spaces header carries: blocked first, then
// working, done, and finally all clear.
function activityReadout(t) {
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
}
const OVERSCAN = 148;

const wash = (c, a = "14") => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? c + a : c);
const MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};
const PALETTE = [
  "#9ca3af", "#f87171", "#fb923c", "#fbbf24", "#facc15", "#a3e635",
  "#4ade80", "#34d399", "#2dd4bf", "#22d3ee", "#38bdf8", "#60a5fa",
  "#818cf8", "#a78bfa", "#c084fc", "#e879f9", "#f472b6", "#fb7185",
];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function sidebarView() {
  const stack = find(layout(), "sidebar-body");
  return stack?.active === "threads" ? "threads" : "agents";
}

function base(path) {
  const s = String(path ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return s.split("/").pop() ?? "";
}

function hashColor(text) {
  let n = 0;
  for (const ch of String(text ?? "").normalize("NFKC").trim().toLowerCase()) {
    n = (n * 31 + (ch.codePointAt(0) ?? 0)) % PALETTE.length;
  }
  return PALETTE[n] ?? PALETTE[11];
}

function spaceColor(t, space) {
  const raw = space?.id ? (shared("space.colors") ?? {})[space.id] : null;
  if (typeof raw === "string") {
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
    return MARK[raw] ?? t?.[raw] ?? hashColor(space?.name ?? space?.folder);
  }
  return hashColor(space?.name ?? space?.folder ?? "herdr");
}

function initials(name) {
  const words = String(name ?? "").trim().split(/[\s\-_/]+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = (w) => [...w].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  if (words.length >= 2) {
    const a = letters(words[0])[0], b = letters(words[1])[0];
    if (a && b) return (a + b).toUpperCase();
  }
  const first = letters(words[0]);
  if (first.length >= 2) return (first[0] + first[first.length - 1]).toUpperCase();
  if (first.length === 1) return first[0].toUpperCase();
  return ([...words[0]][0] ?? "?").toUpperCase();
}

function age(ms) {
  const delta = Date.now() - Number(ms ?? 0);
  if (!Number.isFinite(delta)) return "";
  const sec = Math.max(0, Math.floor(delta / 1000));
  if (sec < 60) return "now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

const clean = (s) => String(s ?? "")
  .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
  .trim();

function promptTitle(s) {
  return !s
    || /^[a-zA-Z]{1,3}\d[a-zA-Z0-9]{0,4}$/i.test(s)
    || /^[~/]|^[A-Za-z]:[\\/]/.test(s)
    || s.includes("@")
    || /^t\d/i.test(s);
}

function threadTitle(term, pane, tab, program, app, status) {
  let raw = clean(term?.title ?? pane?.title ?? "");
  if (promptTitle(raw) || raw === term?.address) raw = "";
  if (raw) raw = raw.replace(/^[^|]{1,24}\|\s*/, "").trim() || clean(term?.title ?? pane?.title ?? "");
  if (raw) return raw;
  const named = term?.name ?? pane?.name;
  if (named) return String(named);
  if (tab?.named && tab.name) return String(tab.name);
  if (term?.template) return String(term.template);
  if (status && program?.name) return program.name;
  if (program && !program.shell && program.name) return program.name;
  if (app) return String(app);
  return "Shell";
}

function placeOf(machine) {
  return machine || "This computer";
}

function collectThreads(runs) {
  const allSpaces = typeof spaces === "function" ? spaces() : [];
  const allPanes = typeof panes === "function" ? panes() : [];
  const allTerms = typeof terminals === "function" ? terminals() : [];
  const spaceById = new Map(allSpaces.map((s) => [s.id, s]));
  const tabById = new Map();
  for (const s of allSpaces) for (const tab of s.tabs ?? []) tabById.set(tab.id, { space: s, tab });
  const paneByTerm = new Map();
  for (const p of allPanes) if (p?.terminal) paneByTerm.set(p.terminal, p);
  const focusedTerm = focused()?.terminal ?? null;
  const out = [];
  const seen = new Set();
  const now = Date.now();

  for (const term of allTerms) {
    const addr = term?.address;
    if (!addr || seen.has(addr)) continue;
    if (term.state && term.state !== "live") continue;
    seen.add(addr);
    const labels = term.labels ?? {};
    const pane = paneByTerm.get(addr) ?? null;
    const tabKey = labels["herdr.tab"] ?? pane?.tab ?? null;
    const link = tabKey ? tabById.get(tabKey) : null;
    let space = labels["herdr.space"] ? spaceById.get(labels["herdr.space"]) : null;
    if (!space && link) space = link.space;
    const tab = link?.tab ?? null;
    const tabsOfSpace = space?.tabs ?? [];
    const tabInfo = tabsOfSpace.find((x) => x.id === tab?.id) ?? null;
    const status = term.status ?? term.report?.state ?? pane?.status ?? null;
    const app = term.report?.app ?? term.app ?? pane?.app ?? null;
    const program = term.program ?? pane?.program ?? null;
    const cwd = pane?.cwd || labels["herdr.cwd"] || term.cwd || space?.folder || "";
    const branch = space?.branch || null;
    const machine = String(addr).includes("/") ? String(addr).split("/")[0] : (space?.machine ?? null);
    const when = term.status_ms
      ?? tabInfo?.changed_at
      ?? tabInfo?.working_since
      ?? tab?.changed_at
      ?? term.created_ms
      ?? now;
    const project = space?.name
      || (typeof labels.where === "string" ? labels.where.split(" / ")[0] : null)
      || base(space?.folder)
      || "Herdr";
    const place = placeOf(machine);
    const derivesStatus = status === "working" || status === "blocked" || status === "done" || status === "idle";
    const session = sessionOf(term);
    const sessionPath = sessionPathOf(term);
    const programSnap = program ?? null;
    const agent = isAgentThread({
      program: programSnap,
      app,
      status: derivesStatus ? status : null,
    });
    const argv = agent
      ? launchArgv({
        key: programSnap?.key,
        program: programSnap,
        app,
        session,
        path: sessionPath,
        original: originalArgv(term, programSnap),
        runs,
      })
      : [];
    out.push({
      id: addr,
      address: addr,
      spaceId: space?.id ?? null,
      tabId: tab?.id ?? null,
      space: space ?? null,
      spaceFolder: space?.folder ?? null,
      spaceName: project,
      monogram: initials(project),
      title: threadTitle(term, pane, tab, program, app, status),
      status: derivesStatus ? status : null,
      program,
      app,
      cwd,
      branch,
      machine,
      place,
      when,
      created: term.created_ms ?? null,
      focused: focusedTerm ? addr === focusedTerm : Boolean(pane?.focused),
      pinned: Boolean(term.pinned),
      agent,
      session,
      sessionPath,
      argv,
    });
  }
  return out.sort((a, b) => Number(b.pinned) - Number(a.pinned)
    || (b.when ?? 0) - (a.when ?? 0) || a.id.localeCompare(b.id));
}

export default class Threads extends View {
  init(_props, cx) {
    this.menu = props()?.menu ?? null;
    this.handle = cx.focus_handle();
    if (this.menu) {
      this.menuAt = 0;
      this.handle?.focus();
      return;
    }
    this.threads = [];
    this.sel = -1;
    this.scrollTop = 0;
    this.viewH = 0;
    this.contentH = 0;
    this.kbd = false;
    this.kbdSeen = false;
    this.blurred = false;
    this.pendingUntil = 0;
    this.returnTerminal = null;
    this.runs = {};
    this.restored = false;
    this.docJson = "";
    this.actionAt = shared("threads.action")?.at ?? 0;
    let raw = null;
    if (!checking()) {
      try { raw = localStorage.getItem(STORE_KEY); } catch { raw = null; }
    }
    this.doc = parseDoc(raw);
    this.docJson = JSON.stringify(this.doc);
    this.focusAt = shared("threads.focus");
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents();
        const runs = {};
        for (const agent of list ?? []) {
          if (Array.isArray(agent?.run) && agent.run.length) runs[agent.key] = agent.run;
        }
        this.runs = runs;
        cx.notify();
      } catch {}
    });
    cx.timer.every(180, (cx) => {
      if (checking()) return;
      const asked = shared("threads.focus");
      if (asked !== this.focusAt) {
        this.focusAt = asked;
        this.focusList(cx);
      }
      const side = find(layout(), "sidebar");
      if (this.kbd && Date.now() > this.pendingUntil
        && (!side || side.hidden || sidebarView() !== "threads")) this.leave(cx);
      if (!this.restored) this.restoreOpen(cx);
    });
    cx.timer.after(80, (cx) => {
      if (!checking()) this.restoreOpen(cx);
    });
  }

  persist() {
    if (checking()) return;
    const json = JSON.stringify(this.doc);
    if (json === this.docJson) return;
    this.docJson = json;
    try { localStorage.setItem(STORE_KEY, json); } catch {}
  }

  openThreadMenu(th) {
    openOverlay({
      mod: "threads",
      kind: "popup",
      width: 190,
      frame: "none",
      props: {
        menu: {
          tid: th?.tid ?? th?.id ?? null,
          session: th?.session ?? null,
          address: th?.address ?? null,
          title: th?.title ?? "",
        },
      },
    });
  }

  nextAction() {
    const action = shared("threads.action");
    if (!action || typeof action !== "object") return null;
    const at = Number(action.at) || 0;
    if (!at || at === this.actionAt) return null;
    this.actionAt = at;
    return action;
  }

  menuView(t, cx) {
    const menu = this.menu ?? {};
    const close = () => closeOverlay(props()?.overlay);
    const trigger = (kind) => {
      const at = Date.now();
      setShared("threads.action", {
        kind,
        tid: menu.tid ?? null,
        session: menu.session ?? null,
        address: menu.address ?? null,
        at,
      });
      close();
    };
    const items = [
      { id: "tm-open", icon: "terminal", label: "Open", act: () => trigger("open") },
      { sep: true },
      { id: "tm-remove", icon: "minus", label: "Remove", act: () => trigger("remove") },
    ];
    const pick = items.filter((it) => !it.sep);
    const at = Math.min(this.menuAt ?? 0, pick.length - 1);
    const handle = this.handle;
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
    return v_flex().id("thread-menu").w_full().p(6).gap(1).bg(t.popover)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden().text_size(13)
      .when(Boolean(handle), (el) => el.track_focus(handle).on_key_down((e, cx) => {
        if (e.key === "escape" || e.key === "q") {
          close();
          cx.stop_propagation();
        } else if (e.key === "down") {
          this.menuAt = (at + 1) % pick.length;
          handle?.focus();
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "up") {
          this.menuAt = (at - 1 + pick.length) % pick.length;
          handle?.focus();
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "enter") {
          pick[at]?.act();
          cx.stop_propagation();
        }
      }))
      .children(items.map((it) => (it.sep ? div().h(1).mx(4).my(3).bg(wash(t.foreground, "09")) : row(it, ++seen))));
  }

  setOpen(tid) {
    if (!tid || this.doc.open === tid) return;
    this.doc = { ...this.doc, open: tid };
    this.persist();
  }

  // Fold live terminals and saved threads into the rows both the list and the
  // open-thread restore read. Persist only when the document actually changed.
  sync() {
    const live = collectThreads(this.runs);
    const result = syncThreads(this.doc, live, Date.now());
    const focusedTerm = focused()?.terminal ?? null;
    this.doc = noteOpen(result.doc, focusedTerm, result.rows);
    for (const row of result.rows) {
      if (row.dormant) {
        row.monogram = initials(row.spaceName);
        row.place = placeOf(row.machine);
      } else {
        if (row.monogram == null) row.monogram = initials(row.spaceName);
        row.place = placeOf(row.machine);
      }
    }
    this.threads = result.rows;
    this.persist();
    return result.rows;
  }

  argvFor(rec) {
    if (!rec) return [];
    return launchArgv({
      key: rec.programKey,
      program: rec.program,
      app: rec.app,
      session: rec.session,
      path: rec.sessionPath,
      original: rec.argv,
      runs: this.runs,
    });
  }

  focusRow(th) {
    if (!th?.address) return;
    if (th.spaceId) {
      run("space.select", { id: th.spaceId });
      if (th.tabId) run("tab.select", { id: th.tabId });
    }
    const pane = panes().find((p) => p.terminal === th.address);
    if (pane?.pane) run("pane.focus", { pane: pane.pane });
    else if (th.spaceId) run("pane.focus", { terminal: th.address });
    else run("terminal.peek", { terminal: th.address });
  }

  focusThread(th) {
    if (!th) return;
    if (th.dormant) {
      this.openSaved(th);
      return;
    }
    this.focusRow(th);
    if (th.agent) this.setOpen(th.tid ?? th.address);
  }

  // A saved thread with no live agent: run its command again in the shell that
  // replaced its terminal, else open a fresh tab in its space, else a new space.
  openSaved(th) {
    if (!th?.tid) return;
    const rec = this.doc.threads.find((r) => r.id === th.tid);
    if (!rec) return;
    if (rec.openingAt && Date.now() - rec.openingAt < 8000) return;
    const liveRow = this.threads.find((r) => r.tid === rec.id && !r.dormant && r.agent);
    if (liveRow) {
      this.focusThread(liveRow);
      return;
    }
    if (th.shellAt && rec.address) {
      this.reopenInShell(rec, th);
      return;
    }
    this.spawnSaved(rec);
  }

  reopenInShell(rec, row) {
    if (!rec?.address) return;
    if (rec.openingAt && Date.now() - rec.openingAt < 8000) return;
    const argv = this.argvFor(rec);
    if (!argv.length) return;
    rec.openingAt = Date.now();
    this.setOpen(rec.id);
    this.persist();
    if (row) this.focusRow(row);
    const live = terminals().find((t) => t.address === rec.address);
    const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
    let cmd = commandString(argv);
    if (rec.cwd && live?.cwd && norm(rec.cwd) !== norm(live.cwd)) {
      cmd = `cd ${shellQuote(rec.cwd)} && ${cmd}`;
    }
    if (rec.tabId && rec.title) {
      const tab = spaces().find((s) => (s.tabs ?? []).some((t) => t.id === rec.tabId));
      if (tab) run("tab.rename", { id: rec.tabId, name: rec.title });
    }
    hc(["send", rec.address, cmd]).catch(() => {});
  }

  spawnSaved(rec) {
    if (!rec) return;
    if (rec.openingAt && Date.now() - rec.openingAt < 8000) return;
    const argv = this.argvFor(rec);
    if (!argv.length) return;
    rec.openingAt = Date.now();
    this.setOpen(rec.id);
    this.persist();
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const space = allSpaces.find((s) => s.id === rec.spaceId);
    const folder = rec.cwd || rec.spaceFolder || space?.folder || "";
    if (space) {
      const args = { space: space.id, argv, focus: true };
      if (folder) args.folder = folder;
      if (rec.title) args.name = rec.title;
      run("tab.new", args);
      return;
    }
    const args = { argv, focus: true };
    if (folder) args.folder = folder;
    if (rec.spaceName) args.name = rec.spaceName;
    if (rec.title) args.tab = rec.title;
    if (rec.machine) args.machine = rec.machine;
    run("space.new", args);
  }

  // App start: open the agent that was open, like T3 Code reopening its last
  // thread. Already focused by Herdr means nothing to do; a recovered shell
  // gets its agent command again; a gone terminal gets a tab in its space.
  restoreOpen(cx) {
    if (this.restored || checking()) return;
    this.restored = true;
    const rows = this.sync();
    const rec = this.doc.threads.find((r) => r.id === this.doc.open);
    if (!rec) return;
    const liveRow = rows.find((r) => r.tid === rec.id && !r.dormant && r.agent);
    if (liveRow) {
      if (!liveRow.focused) this.focusThread(liveRow);
      cx?.notify?.();
      return;
    }
    const savedRow = rows.find((r) => r.tid === rec.id && r.dormant);
    if (savedRow?.shellAt && rec.address) {
      this.reopenInShell(rec, savedRow);
      cx?.notify?.();
      return;
    }
    if (rec.address) {
      const term = terminals().find((t) => t.address === rec.address && (!t.state || t.state === "live"));
      if (term) {
        const row = rows.find((r) => !r.dormant && r.address === rec.address);
        if (row) this.focusRow(row);
        this.setOpen(rec.id);
        cx?.notify?.();
        return;
      }
    }
    this.spawnSaved(rec);
    cx?.notify?.();
  }

  kb() {
    if (this.blurred) return false;
    const real = Boolean(this.handle?.is_focused());
    const now = Date.now();
    if (this.kbd) {
      if (real) { this.kbdSeen = true; return true; }
      if (this.kbdSeen) { this.kbd = false; this.kbdSeen = false; return false; }
      if (now < this.pendingUntil) return true;
      this.kbd = false;
      return false;
    }
    return real;
  }

  focusList(cx) {
    const side = find(layout(), "sidebar");
    if (!side) return;
    if (this.kb()) return this.leave(cx);
    const was = focused()?.terminal;
    if (was) this.returnTerminal = was;
    const saved = shared("sidebar.width");
    const wide = typeof saved === "number" && saved >= 160 ? saved : 223;
    if (side.hidden) {
      run("layout.show", { id: "sidebar" });
      run("layout.resize", { id: "sidebar", px: wide });
    }
    this.blurred = false;
    if (!(this.sel >= 0) || this.sel >= this.threads.length) this.sel = 0;
    this.kbd = true;
    this.kbdSeen = false;
    this.pendingUntil = Date.now() + 1000;
    this.handle?.focus();
    cx.notify();
    for (const ms of [0, 16, 50, 120]) {
      cx.timer.after(ms, (cx) => {
        if (!this.kbd || this.blurred) return;
        this.handle?.focus();
        cx.notify();
      });
    }
  }

  leave(cx) {
    if (!this.kb() && !this.kbd) return;
    this.kbd = false;
    this.kbdSeen = false;
    this.blurred = true;
    const terminal = this.returnTerminal ?? focused()?.terminal;
    if (terminal) run("pane.focus", { terminal });
    else if (focused()?.pane) run("pane.focus", { pane: focused().pane });
    cx?.notify?.();
  }

  reveal(index) {
    const viewH = this.viewH || 600 - HEADER_H;
    const top = PAD_TOP + index * ROW_H;
    const bottom = top + ROW_H;
    if (top < this.scrollTop) this.scrollTop = Math.max(0, top);
    else if (bottom > this.scrollTop + viewH) this.scrollTop = Math.max(0, bottom - viewH);
  }

  key(e, cx) {
    if (!this.kb()) return;
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform) return;
    cx.stop_propagation();
    const rows = this.threads;
    if (!rows.length) {
      if (e.key === "escape" || e.key === "q") this.leave(cx);
      return;
    }
    let next = null;
    if (e.key === "down" || e.key === "j") next = Math.min(rows.length - 1, this.sel + 1);
    else if (e.key === "up" || e.key === "k") next = Math.max(0, this.sel - 1);
    else if (e.key === "home") next = 0;
    else if (e.key === "end") next = rows.length - 1;
    else if (e.key === "enter") this.focusThread(rows[this.sel]);
    else if (e.key === "escape" || e.key === "q") this.leave(cx);
    if (next !== null) {
      this.sel = next;
      this.reveal(next);
    }
    cx.notify();
  }

  headerView(t, rows) {
    const side = find(layout(), "sidebar");
    const width = side?.size?.px ?? 223;
    const roomy = width >= 210;
    return h_flex()
      .id("threads-header")
      .h(HEADER_H)
      .flex_none()
      .px(11)
      .pt(3)
      .pb(4)
      .gap(7)
      .items_center()
      .child(div().flex_none().text_size(12).text_color(t.dim).child("Threads"))
      .when(roomy, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim)
        .child(String(rows.length))))
      .child(activityReadout(t))
      .child(div().flex_1())
      .child(div()
        .id("threads-new")
        .size(28)
        .flex_none()
        .rounded(radius())
        .flex()
        .items_center()
        .justify_center()
        .text_color(t.muted)
        .hover((x) => x.bg(wash(t.foreground, "0e")).text_color(t.foreground))
        .tooltip("New thread")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "workspace-new-menu", kind: "popup", width: 250, frame: "none" });
        })
        .child(svg("mods/icons/plus.svg").size(13)));
  }

  statusMark(t, status) {
    if (status === "working") {
      return svg("mods/icons/spinner.svg").size(11.5).mx(1).flex_none().text_color(t.accent).spin(900);
    }
    if (status === "blocked") {
      return div().flex_none().px(4).h(15).rounded(radius()).bg(wash(t.blocked, "22"))
        .text_size(9.5).font_semibold().text_color(t.blocked).flex().items_center().child("!");
    }
    if (status === "done") return div().size(6).mx(2).flex_none().rounded(radius()).bg(t.done);
    if (status === "idle") return div().size(6).mx(2).flex_none().rounded(radius()).border(1.5).border_color(t.idle ?? t.dim);
    return null;
  }

  threadRow(t, th, index) {
    const color = th.space ? spaceColor(t, th.space) : hashColor(th.spaceName);
    const focusedRow = this.kb() && this.sel === index;
    const mark = this.statusMark(t, th.status);
    const prog = th.program?.icon
      ? (th.program.tint
        ? svg(th.program.icon).size(12).flex_none().text_color(th.program.color ?? t.muted)
        : image(th.program.icon).w(12).h(12).flex_none())
      : null;
    const tip = [th.spaceName, th.title, th.place, th.status].filter(Boolean).join(" · ");
    return div()
      .absolute()
      .left(0)
      .right(0)
      .top(HEADER_H + PAD_TOP + index * ROW_H - this.scrollTop)
      .h(ROW_H)
      .px(7)
      .py(3)
      .child(v_flex()
        .id(`thread-${th.id}`)
        .size_full()
        .px(7)
        .py(5)
        .gap(2)
        .rounded(radius())
        .cursor_pointer()
        .when(th.focused, (el) => el.bg(t.selected))
        .when(focusedRow, (el) => el.bg(wash(t.accent, "14")))
        .when(!th.focused && !focusedRow, (el) => el.hover((x) => x.bg(wash(t.foreground, "07"))))
        .tooltip(tip)
        .on_click(() => this.focusThread(th))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.openThreadMenu(th);
        })
        .child(h_flex().h(18).flex_none().items_center().gap(7)
          .child(div().size(18).flex_none().rounded(radius()).bg(wash(color, "24"))
            .flex().items_center().justify_center()
            .child(div().text_size(8.5).font_semibold().text_color(color).child(th.monogram)))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(th.spaceName))
          .when(Boolean(mark), (el) => el.child(mark))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(age(th.when))))
        .child(div().h(20).flex_none().flex().items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium()
            .text_color(th.dormant ? t.muted : t.foreground).child(th.title)))
        .child(h_flex().h(16).flex_none().items_center().gap(5)
          .child(svg("mods/threads/laptop.svg").size(11.5).flex_none().text_color(wash(t.muted, "cc")))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(wash(t.muted, "cc")).child(th.place))
          .when(Boolean(prog), (el) => el.child(prog))));
  }

  render(cx) {
    const t = native(theme());
    if (this.menu) return this.menuView(t, cx);
    const action = this.nextAction();
    if (action?.kind === "remove") {
      this.doc = removeThread(this.doc, { session: action.session, address: action.address }, Number(action.at) || Date.now());
      this.docJson = "";
      this.persist();
    }
    const rows = this.sync();
    if (action?.kind === "open") {
      const row = rows.find((r) =>
        (action.tid && r.tid === action.tid)
        || (action.session && r.session === action.session)
        || (action.address && r.address === action.address));
      if (row) this.focusThread(row);
    }
    if (this.sel < 0 || this.sel >= rows.length) {
      const focusedAt = rows.findIndex((r) => r.focused);
      const openAt = rows.findIndex((r) => r.tid === this.doc.open);
      this.sel = focusedAt >= 0 ? focusedAt : Math.max(0, openAt);
    }

    const viewH = this.viewH || 600 - HEADER_H;
    const contentH = PAD_TOP + rows.length * ROW_H + PAD_BOTTOM;
    const maxScroll = Math.max(0, contentH - viewH);
    this.scrollTop = Math.max(0, Math.min(this.scrollTop, maxScroll));
    this.contentH = contentH;

    let body;
    if (!rows.length) {
      body = [v_flex().absolute().left(0).right(0).top(HEADER_H + 30).px(18).gap(5).items_center()
        .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("No threads"))
        .child(div().text_size(11).text_color(t.dim).text_center().child("Open an agent in a space and its thread is kept here."))];
    } else {
      const top = this.scrollTop - OVERSCAN;
      const bottom = this.scrollTop + viewH + OVERSCAN;
      body = [];
      for (let i = 0; i < rows.length; i++) {
        const y = PAD_TOP + i * ROW_H;
        if (y + ROW_H <= top) continue;
        if (y >= bottom) break;
        body.push(this.threadRow(t, rows[i], i));
      }
    }

    return v_flex()
      .id("threads")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down_out((_e, cx) => {
        if (!this.kbd) return;
        this.kbd = false;
        this.kbdSeen = false;
        this.blurred = true;
        cx.notify();
      })
      .size_full()
      .min_h(0)
      .relative()
      .overflow_hidden()
      .bg(t.chrome)
      .border(1)
      .border_t(0)
      .border_color(t.chrome)
      .on_size_change((size, cx) => {
        const h = size.height / (settings().zoom || 1) - HEADER_H;
        if (Math.abs((this.viewH || -1) - h) < 0.5) return;
        this.viewH = h;
        cx.notify();
      })
      .on_scroll_wheel((e, cx) => {
        const next = Math.max(0, Math.min(this.scrollTop - (e.delta?.y ?? 0) / (settings().zoom || 1),
          Math.max(0, this.contentH - (this.viewH || 600 - HEADER_H))));
        if (next === this.scrollTop) return;
        this.scrollTop = next;
        cx.notify();
      })
      .child(this.headerView(t, rows))
      .children(body);
  }
}
