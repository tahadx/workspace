// Herdr sessions in the T3 Code sidebar style.
//
// One card per live Herdr terminal: the space as the project line (its colour
// tile, name and age), the terminal/agent title, and the worktree it runs in
// (branch mark, branch or checkout folder, program, state). Clicking a card switches to that
// terminal; the list windows its rows and keeps its scrollbar hidden.
//
// Agents are also saved as sessions, like T3 Code: the last open agent is
// remembered across app and core restarts and reopened on start (resuming its
// session when the agent reports one), and sessions stay in the list after
// their terminal is gone so clicking one opens the agent again.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  theme as herdrTheme,
  layout as herdrLayout,
  shared as herdrShared,
  spaces as herdrSpaces,
  agents as herdrAgents,
  panes as herdrPanes,
  terminals as herdrTerminals,
  focused as herdrFocused,
  run,
  checking,
  settings as herdrSettings,
  knownAgents,
  hc,
  exec,
  notify,
  props,
  openOverlay,
  closeOverlay,
  setShared as herdrSetShared,
  layoutOptions as herdrLayoutOptions,
} from "herdr";
import { native, radius } from "./native.js";
import { buildSessionIndex } from "./session-search.js";

// One paint shares one copy of each host model and shared value; timers and
// clicks outside a paint still read the live value.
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
const theme = () => cached("theme", herdrTheme);
const layout = () => cached("layout", herdrLayout);
const layoutOptions = () => cached("layoutOptions", herdrLayoutOptions);
const settings = () => cached("settings", herdrSettings);
const spaces = () => cached("spaces", herdrSpaces);
const agents = () => cached("agents", herdrAgents);
const panes = () => cached("panes", herdrPanes);
const terminals = () => cached("terminals", herdrTerminals);
const focused = () => cached("focused", herdrFocused);
const shared = (key) => cached(`shared:${key}`, () => herdrShared(key));
const setShared = (key, value) => { _paintBox.delete(`shared:${key}`); return herdrSetShared(key, value); };
import {
  STORE_KEY,
  emptyDoc,
  parseDoc,
  syncSessions,
  noteOpen,
  removeSession,
  dropSessions,
  setSessionSettled,
  sessionOf,
  sessionPathOf,
  originalArgv,
  launchArgv,
  commandString,
  shellQuote,
  isAgentSession,
} from "./session-store.js";

const ROW_H = 74;
const HEADER_H = 38;
const PAD_TOP = 2;
const PAD_BOTTOM = 6;
const SHELF_H = 32;
const SHELF_ROWS = 5;
const SHELF_LIST_MAX_H = SHELF_ROWS * ROW_H;
const SHELF_STORE_KEY = "sessions.shelf.open";
const WORK_STORE_KEY = "sessions.working.open";

// The same activity readout the Spaces header carries: blocked first, then
// working, done, and finally all clear. The Inbox counts its active cards, not
// the quiet shelf, so settling finished agents actually makes the header calm.
function activityReadout(t, rows = null) {
  const all = Array.isArray(rows) ? rows : agents();
  const blocked = all.filter((a) => a.status === "blocked").length;
  const working = all.filter((a) => a.status === "working").length;
  const done = all.filter((a) => a.status === "done").length;
  if (blocked) return div().h(20).px(7).flex_none().flex().items_center().gap(6).rounded(radius())
    .bg(wash(t.blocked, "26")).text_size(10).font_semibold().text_color(t.blocked)
    .child(`!  ${blocked} need${blocked === 1 ? "s" : ""} you`);
  if (working) return h_flex().flex_none().gap(5).items_center().text_size(10).text_color(t.working)
    .child(svg("mods/icons/spinner.svg").id("spin-sessions-activity").size(11).spin(900)).child(String(working));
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
  return stack?.active === "sessions" ? "sessions" : "agents";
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

function sessionSpace(th) {
  if (th?.space) return th.space;
  const all = typeof spaces === "function" ? spaces() : [];
  return all.find((s) => th?.spaceId && s.id === th.spaceId)
    ?? all.find((s) => th?.spaceName && s.name === th.spaceName)
    ?? (th?.spaceId
      ? { id: th.spaceId, name: th.spaceName ?? "", folder: th.spaceFolder ?? "" }
      : { id: null, name: th?.spaceName ?? "", folder: th?.spaceFolder ?? "" });
}

// The worktree a session works in, shown on the card's bottom line instead
// of the machine: its branch, including main or master; only a session with
// no known branch falls back to the checkout folder name. A session whose cwd
// moved outside its space's checkout is in another worktree.
function sessionWorktree(th, entry = null) {
  const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const inside = (p, dir) => {
    const x = norm(p), d = norm(dir);
    return Boolean(x && d && (x === d || x.startsWith(`${d}/`)));
  };
  const cwd = entry?.cwd || th?.cwd || "";
  const spaceFolder = th?.spaceFolder || entry?.folder || "";
  const movedOut = Boolean(cwd && spaceFolder && !inside(cwd, spaceFolder));
  const linked = Boolean(entry?.isWorktree) || movedOut;
  const branch = entry?.branch || th?.branch || null;
  const label = branch || (linked ? base(cwd) : base(spaceFolder)) || base(cwd) || "worktree";
  const path = linked ? (cwd || spaceFolder) : (spaceFolder || cwd);
  return { branch: Boolean(branch), label, path };
}

function spaceColor(t, space) {
  const raw = space?.id ? (shared("space.colors") ?? {})[space.id] : null;
  if (typeof raw === "string") {
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
    return MARK[raw] ?? t?.[raw] ?? hashColor(space?.name ?? space?.folder ?? "herdr");
  }
  return hashColor(space?.name ?? space?.folder ?? space?.id ?? "herdr");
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

function sessionTitle(term, pane, tab, program, app, status) {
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

const keycap = (t, label, tone = t.foreground) => div().flex_none().h(19).px(5).rounded(radius())
  .bg(t.raised).border(1).border_color(t.border)
  .text_size(9.5).font_medium().text_color(tone).flex().items_center().child(label);

// The sheet's space mark follows Settings > Look like the spaces sheet: the
// colour chip in Color mode, the two-letter tinted tile in Letter mode.
function searchFill(t, entry, letters) {
  const raw = entry.markId ? (shared("space.colors") ?? {})[entry.markId] : null;
  const fallback = hashColor(entry.markName || entry.placeLabel || entry.familyLabel);
  if (!raw) return fallback;
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  return letters ? (MARK[raw] ?? t?.[raw] ?? fallback) : (t?.[raw] ?? MARK[raw] ?? fallback);
}

function collectSessions(runs) {
  const allSpaces = typeof spaces === "function" ? spaces() : [];
  const allPanes = typeof panes === "function" ? panes() : [];
  const allTerms = typeof terminals === "function" ? terminals() : [];
  const allAgents = typeof agents === "function" ? agents() : [];
  const statusOf = new Map();
  for (const a of allAgents) if (a?.address && a.status) statusOf.set(a.address, a.status);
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
    const status = statusOf.get(addr) ?? term.status ?? term.report?.state ?? pane?.status ?? null;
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
    const agent = isAgentSession({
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
      title: sessionTitle(term, pane, tab, program, app, status),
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
  return out.sort((a, b) =>
    (b.when ?? 0) - (a.when ?? 0) || a.id.localeCompare(b.id));
}

export default class Sessions extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.menu = p.menu ?? null;
    this.handle = cx.focus_handle();
    if (this.menu) {
      this.menuAt = 0;
      this.handle?.focus();
      return;
    }
    this.sessions = [];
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
    this.sweepingMissing = false;
    this.shelfOpen = false;
    this.shelfScroll = 0;
    this.shelfScrollMax = 0;
    this.quietListH = 0;
    this.quietCount = 0;
    this.workOpen = false;
    this.workScroll = 0;
    this.workScrollMax = 0;
    this.workListH = 0;
    this.workCount = 0;
    this.hoverSid = null;
    this.undo = null;
    this.selectable = [];
    this.selectableTops = [];
    this.restored = false;
    this.docJson = "";
    this.searchJson = "";
    this.actionAt = shared("sessions.action")?.at ?? 0;
    let raw = null;
    if (!checking()) {
      try { raw = localStorage.getItem(STORE_KEY) ?? localStorage.getItem("threads.store"); } catch { raw = null; }
    }
    this.doc = parseDoc(raw);
    // Carry a pre-rename saved document (shared state or localStorage) into
    // the sessions store once, so no saved agent sessions are lost.
    const legacyShared = shared("sessions.document") ?? shared("threads.document");
    if ((!raw || !this.doc.sessions.length) && legacyShared && typeof legacyShared === "object") {
      this.doc = parseDoc(JSON.stringify(legacyShared));
    }
    this.docJson = JSON.stringify(this.doc);
    if (!checking()) {
      try {
        this.shelfOpen = localStorage.getItem(SHELF_STORE_KEY) === "1";
        this.workOpen = localStorage.getItem(WORK_STORE_KEY) === "1";
      } catch {}
    }
    this.focusAt = shared("sessions.focus");
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents();
        const runs = {};
        for (const agent of list ?? []) {
          if (Array.isArray(agent?.run) && agent.run.length) runs[agent.key] = agent.run;
        }
        this.runs = runs;
        this.runsGen = (this.runsGen ?? 0) + 1;
        cx.notify();
      } catch {}
    });
    let ticks = 0;
    cx.timer.every(180, (cx) => {
      ticks++;
      if (checking()) return;
      const asked = shared("sessions.focus");
      if (asked !== this.focusAt) {
        this.focusAt = asked;
        this.focusList(cx);
      }
      // The layout is copied out of the app; only read it while the list owns
      // the keyboard, or at a calm cadence for a stale focus claim.
      const side = this.kbd || ticks % 4 === 0 ? find(layout(), "sidebar") : undefined;
      if (this.kbd && Date.now() > this.pendingUntil
        && (!side || side.hidden || sidebarView() !== "sessions")) this.leave(cx);
      if (this.undo && Date.now() - this.undo.at > 5000) {
        this.undo = null;
        cx.notify();
      }
      const actionAt = Number(shared("sessions.action")?.at) || 0;
      if (actionAt && actionAt !== this.actionAt) cx.notify();
      if (!this.restored) this.restoreOpen(cx);
    });
    cx.timer.after(80, (cx) => {
      if (!checking()) this.restoreOpen(cx);
    });
    // Spaces mode hides this page but the find sheet still reads its shared
    // snapshot; keep it current on a calm clock while it is out of sight.
    cx.timer.every(1000, (cx) => {
      if (checking()) return;
      const side = find(layout(), "sidebar");
      if (this.restored && (!side || side.hidden || sidebarView() !== "sessions")) this.sync();
    });
    // A removed worktree must not leave its saved session in the list: check
    // dormant sessions' folders on a calm clock, and drop the ones that are
    // gone (the search sheet reads the same published document).
    cx.timer.every(60000, (cx) => {
      if (!checking()) this.sweepMissing(cx);
    });
  }

  async sweepMissing(cx) {
    if (this.sweepingMissing || checking()) return;
    const live = new Set((this.sessions ?? []).filter((r) => !r.dormant).map((r) => r.sid ?? r.address));
    const checks = [];
    for (const row of this.sessions ?? []) {
      if (!row.dormant || !row.sid) continue;
      if (row.sid && live.has(row.sid)) continue;
      const folder = row.cwd || row.spaceFolder || "";
      if (!folder) continue;
      checks.push({ sid: row.sid, folder, machine: row.machine ?? null });
    }
    if (!checks.length) return;
    const now = Date.now();
    this.foldersOk ??= new Map();
    const due = [];
    for (const c of checks) {
      const key = `${c.machine ?? ""}\u0000${c.folder}`;
      c.key = key;
      if ((this.foldersOk.get(key) ?? 0) > now - 10 * 60_000) continue;
      due.push(c);
    }
    if (!due.length) return;
    this.sweepingMissing = true;
    let missing = [];
    let answers = [];
    try {
      answers = await Promise.all(due.map(async (c) => {
        try {
          const r = await exec("sh", ["-c", 'test -d "$1"', "sh", c.folder], {
            timeout: 4000,
            ...(c.machine ? { on: c.machine } : {}),
          });
          return r?.code && r.code !== 0 ? c.sid : null;
        } catch {
          return null;
        }
      }));
      missing = answers.filter(Boolean);
      const gone = new Set(missing);
      for (const c of due) if (!gone.has(c.sid)) this.foldersOk.set(c.key, now);
    } finally {
      this.sweepingMissing = false;
    }
    if (!missing.length) return;
    const next = dropSessions(this.doc, missing);
    if (next === this.doc) return;
    this.doc = next;
    this.docJson = "";
    this.persist();
    cx.notify();
  }

  publishSearch(rows) {
    if (checking()) return;
    const snapshot = rows.map((r) => ({
      id: r.id ?? null,
      sid: r.sid ?? r.id ?? null,
      address: r.address ?? null,
      session: r.session ?? null,
      spaceId: r.spaceId ?? null,
      spaceName: r.spaceName ?? "",
      spaceFolder: r.spaceFolder ?? null,
      cwd: r.cwd ?? "",
      branch: r.branch ?? null,
      machine: r.machine ?? null,
      title: r.title || "Session",
      status: r.status ?? null,
      program: r.program ? {
        key: r.program.key ?? "",
        name: r.program.name ?? "",
        icon: r.program.icon ?? null,
        tint: Boolean(r.program.tint),
        color: r.program.color ?? null,
      } : null,
      app: r.app ?? null,
      when: r.when ?? 0,
      updatedAt: r.updatedAt ?? null,
      dormant: Boolean(r.dormant),
      settled: Boolean(r.settled),
      focused: Boolean(r.focused),
    }));
    const json = JSON.stringify(snapshot);
    if (json === this.searchJson) return;
    this.searchJson = json;
    setShared("sessions.search", snapshot);
    setShared("sessions.rev", (Number(shared("sessions.rev")) || 0) + 1);
  }

  persist() {
    if (checking()) return;
    const json = JSON.stringify(this.doc);
    if (json !== this.docJson) {
      this.docJson = json;
      try { localStorage.setItem(STORE_KEY, json); } catch {}
    }
    // The sidebar's copy owns the saved document; publish it so another copy
    // (the search sheet, which has its own props and therefore its own
    // localStorage) sees every saved and live session, not just its own slice.
    // Compare against what this copy last published: reading shared state back
    // copied the whole document out of the host on every repaint.
    if (json !== this.publishedDocJson) {
      this.publishedDocJson = json;
      setShared("sessions.document", this.doc);
    }
    if (!this.legacyCleared) {
      this.legacyCleared = true;
      if (shared("threads.document") != null) setShared("threads.document", null);
      if (shared("threads.focus") != null) setShared("threads.focus", null);
      if (shared("threads.action") != null) setShared("threads.action", null);
    }
  }

  openSessionMenu(th) {
    openOverlay({
      mod: "sessions",
      kind: "popup",
      width: 210,
      frame: "none",
      props: {
        menu: {
          sid: th?.sid ?? th?.id ?? null,
          session: th?.session ?? null,
          address: th?.address ?? null,
          title: th?.title ?? "",
          dormant: Boolean(th?.dormant),
          settled: Boolean(th?.settled),
          status: th?.status ?? null,
          address: th?.address ?? null,
        },
      },
    });
  }

  nextAction() {
    const action = shared("sessions.action");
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
      setShared("sessions.action", {
        kind,
        sid: menu.sid ?? null,
        session: menu.session ?? null,
        address: menu.address ?? null,
        dormant: Boolean(menu.dormant),
        settled: Boolean(menu.settled),
        status: menu.status ?? null,
        title: menu.title ?? "",
        at,
      });
      close();
    };
    const canSettle = !menu.dormant && !menu.settled && (menu.status === "done" || menu.status === "idle");
    const canUnsettle = !menu.dormant && menu.settled;
    const canClose = !menu.dormant && Boolean(menu.address);
    const items = [
      ...(menu.dormant
        ? [{ id: "tm-open", icon: "terminal", label: "Resume session", act: () => trigger("open") }]
        : []),
      ...(canSettle
        ? [{ id: "tm-settle", icon: "check", label: "Settle", act: () => trigger("settle") }]
        : canUnsettle
          ? [{ id: "tm-unsettle", icon: "check", label: "Unsettle", act: () => trigger("unsettle") }]
          : []),
      ...(canClose
        ? [{ id: "tm-close", icon: "x", label: "Close session", act: () => trigger("close") }]
        : []),
      ...(menu.dormant || canSettle || canUnsettle || canClose ? [{ sep: true }] : []),
      { id: "tm-remove", icon: "minus", label: menu.dormant ? "Remove settled session" : "Remove session", act: () => trigger("remove") },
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
    return v_flex().id("session-menu").w_full().p(6).gap(1).bg(t.popover)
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

  // Settling a live card ends its agent run and leaves the space on a shell,
  // the way stopping an agent does. Its saved record stays in the Settled shelf
  // and can be resumed later in that shell or a fresh tab.
  settleAgent(th) {
    const a = agents().find((x) => x.address === th?.address);
    if (!a?.address) return;
    if (a.parent) {
      notify({
        title: "A sub-agent ends with its parent",
        body: `${a.program?.name ?? a.title ?? a.address} reports to ${a.parent}.`,
      });
      return;
    }
    const s = spaces().find((x) => x.id === a.space) ?? null;
    const tabs = s?.tabs ?? [];
    const last = Boolean(s) && tabs.length <= 1
      && panes().filter((p) => p.tab === tabs[0]?.id && p.terminal).length <= 1;
    if (s && last) run("tab.new", { space: s.id });
    if (a.pane) run("pane.close", { pane: a.pane });
    else run("terminal.kill", { terminal: a.address });
  }

  applySettled(th, settled, cx) {
    const sid = th?.sid ?? th?.id ?? null;
    if (!sid) return;
    const next = setSessionSettled(this.doc, sid, settled, Date.now());
    if (next === this.doc) return;
    this.doc = next;
    this.docJson = "";
    this.persist();
    if (settled) {
      this.undo = { sid, title: th?.title || "Session", at: Date.now() };
      this.hoverSid = null;
      if (!th?.dormant) this.settleAgent(th);
    } else if (this.undo?.sid === sid) {
      this.undo = null;
    }
    cx?.notify?.();
  }

  toggleShelf(cx) {
    this.shelfOpen = !this.shelfOpen;
    if (!this.shelfOpen) this.shelfScroll = 0;
    try { localStorage.setItem(SHELF_STORE_KEY, this.shelfOpen ? "1" : "0"); } catch {}
    cx?.notify?.();
  }

  toggleWork(cx) {
    this.workOpen = !this.workOpen;
    if (!this.workOpen) this.workScroll = 0;
    try { localStorage.setItem(WORK_STORE_KEY, this.workOpen ? "1" : "0"); } catch {}
    cx?.notify?.();
  }

  shelfWheel(kind, e, cx) {
    cx.stop_propagation();
    const working = kind === "working";
    const max = working ? (this.workScrollMax ?? 0) : (this.shelfScrollMax ?? 0);
    const current = working ? (this.workScroll ?? 0) : (this.shelfScroll ?? 0);
    const next = Math.max(0, Math.min(
      current - (e.delta?.y ?? 0) / (settings().zoom || 1),
      max,
    ));
    if (next === current) return;
    if (working) this.workScroll = next;
    else this.shelfScroll = next;
    cx.notify();
  }

  closeSession(th) {
    const address = th?.address ?? null;
    if (!address || th?.dormant) return;
    const a = agents().find((x) => x.address === address);
    if (a?.parent) {
      return notify({
        title: "A sub-agent ends with its parent",
        body: `${a.program?.name ?? a.title ?? a.address} reports to ${a.parent}.`,
      });
    }
    openOverlay({
      mod: "worktrees",
      kind: "dialog",
      width: 440,
      height: 156,
      frame: "none",
      props: { agent: address },
    });
  }

  setOpen(sid) {
    if (!sid || this.doc.open === sid) return;
    this.doc = { ...this.doc, open: sid };
    this.persist();
  }

  // Fold live terminals and saved sessions into the rows both the list and the
  // open-session restore read. Persist only when the document actually changed.
  decorateRows(rows) {
    for (const row of rows) {
      if (row.dormant) {
        row.monogram = initials(row.spaceName);
        row.place = placeOf(row.machine);
      } else {
        if (row.monogram == null) row.monogram = initials(row.spaceName);
        row.place = placeOf(row.machine);
      }
    }
    return rows;
  }

  // A cheap fingerprint of everything collectSessions reads. `sync()` runs on
  // every repaint (any shared write repaints every mod), so an unchanged model
  // must cost one string compare, not a rebuild of the document and snapshot.
  liveKey() {
    let sig = `${focused()?.terminal ?? ""}\u0003${this.runsGen ?? 0}\u0003`;
    const ts = terminals();
    for (const t of ts) {
      const labels = t?.labels ?? {};
      sig += `${t?.address}\u0001${t?.state}\u0001${t?.title}\u0001${t?.status}\u0001${t?.status_ms}\u0001${t?.created_ms}\u0001${t?.app}\u0001${t?.cwd}\u0001${t?.name}\u0001${t?.template}\u0001${t?.pinned}\u0001${t?.program?.key}\u0001${t?.program?.name}\u0001${t?.program?.icon}\u0001${t?.program?.shell}\u0001${t?.program?.agent}\u0001${t?.report?.state}\u0001${t?.report?.app}\u0001${labels["herdr.cwd"]}\u0001${labels["herdr.space"]}\u0001${labels["herdr.tab"]}\u0001${labels.where}\u0001${t?.records ? Object.keys(t.records).join(",") : ""}\u0001${t?.foreground?.argv?.join(" ") ?? ""}\u0001${t?.argv?.join(" ") ?? ""}\u0002`;
    }
    for (const s of spaces()) {
      sig += `${s?.id}\u0001${s?.name}\u0001${s?.named}\u0001${s?.active}\u0001${s?.folder}\u0001${s?.branch}\u0001${s?.status}\u0001${s?.machine}`;
      for (const tab of s?.tabs ?? []) sig += `\u0004${tab?.id}\u0001${tab?.name}\u0001${tab?.named}\u0001${tab?.active}\u0001${tab?.status}\u0001${tab?.changed_at}\u0001${tab?.working_since}`;
      sig += "\u0002";
    }
    for (const p of panes()) {
      sig += `${p?.pane}\u0001${p?.tab}\u0001${p?.terminal}\u0001${p?.cwd}\u0001${p?.focused}\u0001${p?.status}\u0001${p?.app}\u0001${p?.title}\u0001${p?.name}\u0001${p?.program?.key}\u0001${p?.program?.name}\u0001${p?.program?.icon}\u0001${p?.program?.shell}\u0001${p?.program?.agent}\u0002`;
    }
    for (const a of agents()) {
      sig += `${a?.address}\u0001${a?.status}\u0001${a?.space}\u0001${a?.focused}\u0001${a?.title}\u0001${a?.program?.key}\u0001${a?.program?.name}\u0002`;
    }
    return sig;
  }

  sync(persist = true) {
    const key = this.liveKey();
    if (key === this.liveKeySeen && this.syncDoc === this.doc && this.syncPersist === persist) return this.sessions;
    this.liveKeySeen = key;
    this.syncPersist = persist;
    const live = collectSessions(this.runs);
    const result = syncSessions(this.doc, live, Date.now());
    const focusedTerm = focused()?.terminal ?? null;
    this.doc = noteOpen(result.doc, focusedTerm, result.rows);
    this.syncDoc = this.doc;
    this.sessions = this.decorateRows(result.rows);
    this.publishSearch(this.sessions);
    if (persist) this.persist();
    return this.sessions;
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

  focusSession(th) {
    if (!th) return;
    if (th.dormant) {
      if (th.settled) {
        const next = setSessionSettled(this.doc, th.sid, false, Date.now());
        if (next !== this.doc) {
          this.doc = next;
          this.docJson = "";
          this.persist();
        }
      }
      this.openSaved(th);
      return;
    }
    this.focusRow(th);
    if (th.agent) this.setOpen(th.sid ?? th.address);
  }

  // The live row that is the very same session as a saved record: its session
  // id, session path, saved id, or terminal slot. A shared title or program in
  // the same folder is not enough — old settled sessions often share those with
  // what is running now, and must reopen their own conversation instead.
  liveSessionFor(rec, rows = this.sessions) {
    if (!rec) return null;
    return (rows ?? []).find((r) => r && !r.dormant && r.agent && (
      (r.sid && r.sid === rec.id)
      || (rec.session && r.session === rec.session)
      || (rec.sessionPath && r.sessionPath === rec.sessionPath)
      || (rec.address && r.address === rec.address)
    )) ?? null;
  }

  // A saved session with no live agent: run its command again in the shell that
  // replaced its terminal, else open a fresh tab in its space, else a new space.
  openSaved(th) {
    if (!th?.sid) return;
    const rec = this.doc.sessions.find((r) => r.id === th.sid);
    if (!rec) return;
    if (rec.openingAt && Date.now() - rec.openingAt < 8000) return;
    const existing = this.liveSessionFor(rec);
    if (existing) {
      this.focusSession(existing);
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
    const existing = this.liveSessionFor(rec);
    if (existing) {
      this.focusSession(existing);
      return;
    }
    const argv = this.argvFor(rec);
    if (!argv.length) return;
    rec.openingAt = Date.now();
    this.setOpen(rec.id);
    this.persist();
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const folder = rec.cwd || rec.spaceFolder || "";
    const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
    const sameFolder = (a, b) => Boolean(a && b && norm(a) === norm(b));
    const space = allSpaces.find((s) => s.id === rec.spaceId)
      ?? allSpaces.find((s) => (s.machine ?? null) === (rec.machine ?? null)
        && folder && sameFolder(s.folder, folder));
    const targetFolder = folder || space?.folder || "";
    if (space) {
      const args = { space: space.id, argv, focus: true };
      if (targetFolder) args.folder = targetFolder;
      if (rec.title) args.name = rec.title;
      run("tab.new", args);
      return;
    }
    const args = { argv, focus: true };
    if (targetFolder) args.folder = targetFolder;
    if (rec.spaceName) args.name = rec.spaceName;
    if (rec.title) args.tab = rec.title;
    if (rec.machine) args.machine = rec.machine;
    run("space.new", args);
  }

  // App start: open the agent that was open, like T3 Code reopening its last
  // session. Already focused by Herdr means nothing to do; a recovered shell
  // gets its agent command again; a gone terminal gets a tab in its space.
  restoreOpen(cx) {
    if (this.restored || checking()) return;
    this.restored = true;
    const rows = this.sync();
    const rec = this.doc.sessions.find((r) => r.id === this.doc.open);
    if (!rec || rec.settledAt) return;
    const liveRow = rows.find((r) => r.sid === rec.id && !r.dormant && r.agent)
      ?? this.liveSessionFor(rec, rows);
    if (liveRow) {
      if (!liveRow.focused) this.focusSession(liveRow);
      cx?.notify?.();
      return;
    }
    const savedRow = rows.find((r) => r.sid === rec.id && r.dormant);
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
    const count = this.selectable?.length ?? this.sessions.length;
    if (!(this.sel >= 0) || this.sel >= count) this.sel = count ? 0 : -1;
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
    if (!(index >= 0)) return;
    const activeCount = this.activeCount ?? 0;
    if (index < activeCount) {
      const viewH = Math.max(0, (this.viewH || 600 - HEADER_H) - (this.activeFooterH ?? 0));
      const top = this.selectableTops?.[index] ?? PAD_TOP + index * ROW_H;
      const bottom = top + ROW_H;
      if (top < this.scrollTop) this.scrollTop = Math.max(0, top);
      else if (bottom > this.scrollTop + viewH) this.scrollTop = Math.max(0, bottom - viewH);
      return;
    }
    const workCount = this.workCount ?? 0;
    if (index < activeCount + workCount) {
      this.revealShelf(index - activeCount, this.workListH, this.workScroll, this.workScrollMax,
        (next) => { this.workScroll = next; });
      return;
    }
    const quietCount = this.quietCount ?? 0;
    if (index < activeCount + workCount + quietCount) {
      this.revealShelf(index - activeCount - workCount, this.quietListH, this.shelfScroll, this.shelfScrollMax,
        (next) => { this.shelfScroll = next; });
    }
  }

  revealShelf(local, height, current, max, set) {
    const top = local * ROW_H;
    const bottom = top + ROW_H;
    let next = current ?? 0;
    if (top < next) next = top;
    else if (bottom > next + (height ?? 0)) next = bottom - (height ?? 0);
    set(Math.max(0, Math.min(next, max ?? 0)));
  }

  key(e, cx) {
    if (!this.kb()) return;
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform) return;
    cx.stop_propagation();
    const rows = this.selectable ?? [];
    if (!rows.length) {
      if (e.key === "escape" || e.key === "q") this.leave(cx);
      return;
    }
    let next = null;
    if (e.key === "down" || e.key === "j") next = Math.min(rows.length - 1, this.sel + 1);
    else if (e.key === "up" || e.key === "k") next = Math.max(0, this.sel - 1);
    else if (e.key === "home") next = 0;
    else if (e.key === "end") next = rows.length - 1;
    else if (e.key === "enter") this.focusSession(rows[this.sel]);
    else if (e.key === "escape" || e.key === "q") this.leave(cx);
    if (next !== null) {
      this.sel = next;
      this.reveal(next);
    }
    cx.notify();
  }

  headerView(t, rows, activeRows) {
    const side = find(layout(), "sidebar");
    const width = side?.size?.px ?? 223;
    const roomy = width >= 210;
    return h_flex()
      .id("sessions-header")
      .h(HEADER_H)
      .flex_none()
      .px(11)
      .pt(3)
      .pb(4)
      .gap(7)
      .items_center()
      .child(div().flex_none().text_size(12).text_color(t.dim).child("Sessions"))
      .when(roomy, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim)
        .child(String(rows.length))))
      .child(activityReadout(t, activeRows))
      .child(div().flex_1())
      .child(div()
        .id("sessions-new")
        .size(28)
        .flex_none()
        .rounded(radius())
        .flex()
        .items_center()
        .justify_center()
        .text_color(t.muted)
        .hover((x) => x.bg(wash(t.foreground, "0e")).text_color(t.foreground))
        .tooltip("New session")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "workspace-new-menu", kind: "popup", width: 250, frame: "none", props: { session: true } });
        })
        .child(svg("mods/icons/plus.svg").size(13)));
  }

  statusMark(t, status, key = "row") {
    if (status === "working") {
      return svg("mods/icons/spinner.svg").id(`spin-sessions-${key}`).size(11.5).mx(1).flex_none().text_color(t.accent).spin(900);
    }
    if (status === "blocked") {
      return div().flex_none().px(4).h(15).rounded(radius()).bg(wash(t.blocked, "22"))
        .text_size(9.5).font_semibold().text_color(t.blocked).flex().items_center().child("!");
    }
    if (status === "done") return div().size(6).mx(2).flex_none().rounded(radius()).bg(t.done);
    if (status === "idle") return div().size(6).mx(2).flex_none().rounded(radius()).border(1.5).border_color(t.idle ?? t.dim);
    return null;
  }

  sessionRow(t, th, index, entry = null, top = PAD_TOP + index * ROW_H, quiet = false) {
    const space = sessionSpace(th);
    const color = spaceColor(t, space);
    const letters = (layoutOptions().space_marks ?? "color") === "letter";
    const focusedRow = this.kb() && this.sel === index;
    const mark = quiet ? null : this.statusMark(t, th.status, th.id ?? th.address ?? index);
    const worktree = sessionWorktree(th, entry);
    const rowKey = String(th.sid ?? th.id ?? th.address ?? index);
    const hovered = this.hoverSid === rowKey;
    const canSettle = !quiet && (th.status === "done" || th.status === "idle");
    const canUnsettle = quiet && th.settled && !th.dormant;
    const prog = th.program?.icon
      ? (th.program.tint
        ? svg(th.program.icon).size(12).flex_none().text_color(th.program.color ?? t.muted)
        : image(th.program.icon).w(12).h(12).flex_none())
      : null;
    const tip = [th.spaceName, th.title, worktree.path || worktree.label, th.machine,
      quiet ? (th.dormant ? "saved" : "settled") : th.status].filter(Boolean).join(" · ");
    const settleButton = (label, toSettled) => h_flex()
      .id(`sessions-${toSettled ? "settle" : "unsettle"}-${rowKey}`)
      .flex_none().gap(3).items_center().rounded(radius()).px(4).h(16)
      .text_size(10).font_medium().text_color(t.muted)
      .hover((x) => x.bg(wash(t.foreground, "0e")).text_color(t.foreground))
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.applySettled(th, toSettled, cx);
      })
      .child(svg("mods/icons/check.svg").size(9).flex_none())
      .child(label);
    return div()
      .id(`session-row-${rowKey}`)
      .absolute()
      .left(0)
      .right(0)
      .top(top)
      .h(ROW_H)
      .px(7)
      .py(3)
      .child(v_flex()
        .id(`session-${th.id}`)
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
        .on_click(() => this.focusSession(th))
        .on_hover((over, cx) => {
          if (over) {
            if (this.hoverSid === rowKey) return;
            this.hoverSid = rowKey;
            cx.notify();
          } else if (this.hoverSid === rowKey) {
            this.hoverSid = null;
            cx.notify();
          }
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.openSessionMenu(th);
        })
        .child(h_flex().h(18).flex_none().items_center().gap(7)
          .child(letters
            ? div().size(18).flex_none().rounded(radius()).bg(wash(color, "24"))
              .flex().items_center().justify_center()
              .child(div().text_size(8.5).font_semibold().text_color(color).child(th.monogram))
            : div().size(18).flex_none().rounded(radius()).bg(wash(color, "24"))
              .border(1).border_color(wash(color, "38")).flex().items_center().justify_center()
              .child(div().size(7).flex_none().rounded(radius()).bg(color)))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(th.spaceName))
          .when(!hovered || (!canSettle && !canUnsettle), (el) => el
            .when(Boolean(mark), (x) => x.child(mark))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(age(th.when))))
          .when(hovered && canSettle, (el) => el.child(settleButton("Settle", true)))
          .when(hovered && canUnsettle, (el) => el.child(settleButton("Unsettle", false))))
        .child(div().h(20).flex_none().flex().items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium()
            .text_color(quiet || th.dormant ? t.muted : t.foreground).child(th.title)))
        .child(h_flex().h(16).flex_none().items_center().gap(5)
          .child(svg("mods/icons/branch.svg").size(11.5).flex_none().text_color(wash(t.muted, "cc")))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(wash(t.muted, "cc"))
            .tooltip(worktree.path || worktree.label).child(worktree.label))
          .when(Boolean(prog), (el) => el.child(prog))));
  }

  shelfRow(t, item) {
    const working = item.kind === "working";
    return h_flex()
      .id(working ? "sessions-working" : "sessions-shelf")
      .absolute().left(0).right(0).top(item.top).h(item.height)
      .px(11).gap(6).items_center().cursor_pointer()
      .border_t(1).border_color(wash(t.foreground, "0b"))
      .hover((x) => x.bg(wash(t.foreground, "07")))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (working) this.toggleWork(cx);
        else this.toggleShelf(cx);
      })
      .child(svg(item.open ? "mods/icons/chevron-down.svg" : "mods/icons/chevron-right.svg")
        .size(11).flex_none().text_color(t.dim))
      .child(div().flex_none().text_size(11).font_medium().text_color(t.muted).child(working ? "Working" : "Settled"))
      .child(div().flex_none().text_size(10).text_color(t.dim).child(String(item.count)));
  }

  undoView(t, cx) {
    const undo = this.undo;
    return h_flex()
      .id("sessions-undo")
      .absolute().left(8).right(8).bottom(8).h(32).px(10).gap(8).items_center()
      .rounded(radius()).bg(t.popover).border(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted)
        .child(`Settled ${undo?.title || "session"}`))
      .child(div().id("sessions-undo-btn").flex_none().px(6).h(20).rounded(radius())
        .flex().items_center().cursor_pointer()
        .text_size(11).font_medium().text_color(t.accent)
        .hover((x) => x.bg(wash(t.accent, "14")))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.applySettled({ sid: undo?.sid, title: undo?.title }, false, cx);
        })
        .child("Undo"));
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
    if (this.menu) return this.menuView(t, cx);
    const action = this.nextAction();
    if (action?.kind === "remove") {
      this.doc = removeSession(this.doc, {
        session: action.session,
        address: action.address,
        sid: action.sid,
      }, Number(action.at) || Date.now());
      this.docJson = "";
      this.persist();
    }
    if (action?.kind === "settle" || action?.kind === "unsettle") {
      this.applySettled({ sid: action.sid, title: action.title }, action.kind === "settle", null);
    }
    if (action?.kind === "close") {
      this.closeSession({ address: action.address, dormant: Boolean(action.dormant) });
    }
    const rows = this.sync();
    if (action?.kind === "open") {
      const row = rows.find((r) =>
        (action.sid && r.sid === action.sid)
        || (action.session && r.session === action.session)
        || (action.address && r.address === action.address));
      if (row) this.focusSession(row);
    }

    // Active cards scroll in the main area; Working and Settled are pinned
    // footers below, with Working folded above Settled.
    const liveRows = rows.filter((r) => !r.dormant && !r.settled);
    const workingRows = liveRows.filter((r) => r.status === "working");
    const activeRows = liveRows.filter((r) => r.status !== "working");
    const quietRows = rows
      .filter((r) => r.dormant || r.settled)
      .sort((a, b) =>
        Number(b.settledAt ?? b.updatedAt ?? b.when ?? 0) - Number(a.settledAt ?? a.updatedAt ?? a.when ?? 0)
        || String(a.id).localeCompare(String(b.id)));
    const viewH = this.viewH || 600 - HEADER_H;
    const workOpen = Boolean(this.workOpen);
    const quietOpen = Boolean(this.shelfOpen);
    const hasWork = workingRows.length > 0;
    const hasQuiet = quietRows.length > 0;
    const workDesiredH = workOpen && hasWork
      ? Math.min(workingRows.length * ROW_H, SHELF_LIST_MAX_H) : 0;
    const quietDesiredH = quietOpen && hasQuiet
      ? Math.min(quietRows.length * ROW_H, SHELF_LIST_MAX_H) : 0;
    const shelfHeadsH = (hasWork ? SHELF_H : 0) + (hasQuiet ? SHELF_H : 0);
    const listBudget = Math.max(0, viewH - shelfHeadsH);
    let workListH = workDesiredH;
    let quietListH = quietDesiredH;
    if (workListH + quietListH > listBudget) {
      const total = workListH + quietListH;
      if (total > 0 && listBudget > 0) {
        workListH = Math.floor(workListH * listBudget / total);
        quietListH = Math.floor(quietListH * listBudget / total);
      } else {
        workListH = 0;
        quietListH = 0;
      }
    }
    const workScrollMax = Math.max(0, workingRows.length * ROW_H - workListH);
    const quietScrollMax = Math.max(0, quietRows.length * ROW_H - quietListH);
    this.workScroll = Math.max(0, Math.min(this.workScroll || 0, workScrollMax));
    this.shelfScroll = Math.max(0, Math.min(this.shelfScroll || 0, quietScrollMax));
    this.workScrollMax = workScrollMax;
    this.shelfScrollMax = quietScrollMax;
    this.workListH = workListH;
    this.quietListH = quietListH;
    this.workCount = workOpen ? workingRows.length : 0;
    this.quietCount = quietOpen ? quietRows.length : 0;
    const workSectionH = hasWork ? SHELF_H + (workOpen ? workListH : 0) : 0;
    const quietSectionH = hasQuiet ? SHELF_H + (quietOpen ? quietListH : 0) : 0;
    const footerH = workSectionH + quietSectionH;
    const activeViewH = Math.max(0, viewH - footerH);

    const selectable = [
      ...activeRows,
      ...(workOpen ? workingRows : []),
      ...(quietOpen ? quietRows : []),
    ];
    this.activeCount = activeRows.length;
    this.activeFooterH = footerH;
    this.selectable = selectable;
    this.selectableTops = activeRows.map((_, i) => PAD_TOP + i * ROW_H);
    if (this.sel < 0 || this.sel >= selectable.length) {
      const focusedAt = selectable.findIndex((r) => r.focused);
      const openAt = selectable.findIndex((r) => !r.dormant && r.sid === this.doc.open);
      this.sel = selectable.length
        ? (focusedAt >= 0 ? focusedAt : Math.max(0, openAt))
        : -1;
    }

    const contentH = PAD_TOP + activeRows.length * ROW_H + PAD_BOTTOM;
    const maxScroll = Math.max(0, contentH - activeViewH);
    this.scrollTop = Math.max(0, Math.min(this.scrollTop, maxScroll));
    this.contentH = contentH;
    this.scrollMax = maxScroll;

    // The session index is for the rows on screen: building the whole tree for
    // every saved session each repaint was the page's biggest cost.
    const activeWinH = Math.max(0, viewH - footerH);
    const activeTop = this.scrollTop - OVERSCAN;
    const activeBottom = this.scrollTop + activeWinH + OVERSCAN;
    const shownRows = [];
    for (let i = 0; i < activeRows.length; i++) {
      const y = PAD_TOP + i * ROW_H;
      if (y + ROW_H <= activeTop) continue;
      if (y >= activeBottom) break;
      shownRows.push(activeRows[i]);
    }
    if (workOpen && workListH > 0) {
      const from = Math.max(0, Math.floor((this.workScroll - OVERSCAN) / ROW_H));
      const to = Math.min(workingRows.length, Math.ceil((this.workScroll + workListH + OVERSCAN) / ROW_H));
      for (let i = from; i < to; i++) shownRows.push(workingRows[i]);
    }
    if (quietOpen && quietListH > 0) {
      const from = Math.max(0, Math.floor((this.shelfScroll - OVERSCAN) / ROW_H));
      const to = Math.min(quietRows.length, Math.ceil((this.shelfScroll + quietListH + OVERSCAN) / ROW_H));
      for (let i = from; i < to; i++) shownRows.push(quietRows[i]);
    }
    let body = [];
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const state = shared("workspace.state") ?? {};
    // The same rows and picture reuse the index from the last paint instead of
    // rebuilding it whenever an unrelated shared write repaints the window.
    const shownKey = shownRows.map((r) => `${r.id ?? r.sid ?? r.address ?? ""}\u0000${r.dormant ? 1 : 0}`).join("|");
    let entries;
    if (this.indexRows === rows && this.indexSpaces === allSpaces
      && this.indexState === state && this.indexShownKey === shownKey) {
      entries = this.indexMap;
    } else {
      entries = new Map(buildSessionIndex(shownRows, allSpaces, state).map((e) => [e.row, e]));
      this.indexRows = rows;
      this.indexSpaces = allSpaces;
      this.indexState = state;
      this.indexShownKey = shownKey;
      this.indexMap = entries;
    }
    if (!rows.length) {
      body.push(v_flex().absolute().left(0).right(0).top(HEADER_H + 30).px(18).gap(5).items_center()
        .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("No sessions"))
        .child(div().text_size(11).text_color(t.dim).text_center().child("Open an agent in a space and its session is kept here.")));
    } else {
      if (!activeRows.length) {
        body.push(v_flex().absolute().left(0).right(0).top(HEADER_H + 26).px(18).gap(4).items_center()
          .child(div().text_size(12).font_medium().text_color(t.muted).child("No active sessions"))
          .child(div().text_size(11).text_color(t.dim).text_center()
            .child(workingRows.length ? "Working sessions are in the shelf below." : "Start a new session, or bring one back from Settled.")));
      }
      const windowH = Math.max(0, viewH - footerH);
      const top = this.scrollTop - OVERSCAN;
      const bottom = this.scrollTop + windowH + OVERSCAN;
      for (let i = 0; i < activeRows.length; i++) {
        const y = PAD_TOP + i * ROW_H;
        if (y + ROW_H <= top) continue;
        if (y >= bottom) break;
        body.push(this.sessionRow(t, activeRows[i], i, entries.get(activeRows[i]) ?? null,
          HEADER_H + y - this.scrollTop, false));
      }
    }

    if (workingRows.length || quietRows.length) {
      const rootH = HEADER_H + viewH;
      const footerTop = rootH - footerH;
      body.push(div().id("sessions-footer").absolute().left(0).right(0).top(footerTop).bottom(0)
        .bg(t.chrome).border_t(1).border_color(wash(t.foreground, "0b")));
      let cursor = footerTop;
      if (hasWork) {
        body.push(this.shelfRow(t, {
          kind: "working", top: cursor, height: SHELF_H,
          count: workingRows.length, open: workOpen,
        }));
        cursor += SHELF_H;
        if (workOpen && workListH > 0) {
          const listTop = cursor;
          const from = Math.max(0, Math.floor((this.workScroll - OVERSCAN) / ROW_H));
          const to = Math.min(workingRows.length,
            Math.ceil((this.workScroll + workListH + OVERSCAN) / ROW_H));
          const children = [];
          for (let i = from; i < to; i++) {
            const row = workingRows[i];
            children.push(this.sessionRow(t, row, activeRows.length + i, entries.get(row) ?? null,
              i * ROW_H - this.workScroll, false));
          }
          body.push(div()
            .id("sessions-working-list")
            .absolute().left(0).right(0).top(listTop).h(workListH)
            .overflow_hidden()
            .on_scroll_wheel((e, cx) => this.shelfWheel("working", e, cx))
            .children(children));
          cursor += workListH;
        }
      }
      if (hasQuiet) {
        body.push(this.shelfRow(t, {
          kind: "settled", top: cursor, height: SHELF_H,
          count: quietRows.length, open: quietOpen,
        }));
        cursor += SHELF_H;
        if (quietOpen && quietListH > 0) {
          const listTop = cursor;
          const from = Math.max(0, Math.floor((this.shelfScroll - OVERSCAN) / ROW_H));
          const to = Math.min(quietRows.length,
            Math.ceil((this.shelfScroll + quietListH + OVERSCAN) / ROW_H));
          const children = [];
          for (let i = from; i < to; i++) {
            const row = quietRows[i];
            children.push(this.sessionRow(t, row,
              activeRows.length + this.workCount + i, entries.get(row) ?? null,
              i * ROW_H - this.shelfScroll, true));
          }
          body.push(div()
            .id("sessions-shelf-list")
            .absolute().left(0).right(0).top(listTop).h(quietListH)
            .overflow_hidden()
            .on_scroll_wheel((e, cx) => this.shelfWheel("settled", e, cx))
            .children(children));
          cursor += quietListH;
        }
      }
    }

    return v_flex()
      .id("sessions")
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
          this.scrollMax ?? 0));
        if (next === this.scrollTop) return;
        this.scrollTop = next;
        cx.notify();
      })
      .child(this.headerView(t, rows, liveRows))
      .children(body)
      .when(Boolean(this.undo), (el) => el.child(this.undoView(t, cx)));
  }
}
