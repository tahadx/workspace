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
  exec,
  props,
  openOverlay,
  closeOverlay,
  setShared,
  layoutOptions,
} from "herdr";
import { native, radius } from "./native.js";
import { buildSessionIndex, searchSessionEntries, markParts } from "./session-search.js";
import {
  STORE_KEY,
  emptyDoc,
  parseDoc,
  syncSessions,
  noteOpen,
  removeSession,
  matchingLiveRow,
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
const MORE_H = 30;
const SHELF_PAGE = 5;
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
    this.search = p.search ?? (p.overlay ? true : null);
    this.handle = cx.focus_handle();
    if (this.menu) {
      this.menuAt = 0;
      this.handle?.focus();
      return;
    }
    if (this.search) {
      this.searchQuery = "";
      this.searchAt = null;
      this.searchScroll = 0;
      this.searchListHeight = null;
      this.searchPick = [];
      this.searchGeom = null;
      this.searchOverlay = p.overlay ?? null;
      this.searchHandle = cx.focus_handle();
      this.searchMoveMark = shared("search.move") ?? "";
      this.searchMoveSeen = this.searchMoveMark;
      this.searchCloseAt = shared("search.close") ?? 0;
      this.searchEverFocused = false;
      this.runs = {};
      let raw = null;
      if (!checking()) {
        try { raw = localStorage.getItem(STORE_KEY) ?? localStorage.getItem("threads.store"); } catch { raw = null; }
      }
      this.doc = parseDoc(raw);
      const legacyShared = shared("sessions.document") ?? shared("threads.document");
      if (legacyShared && typeof legacyShared === "object") {
        this.doc = parseDoc(JSON.stringify(legacyShared));
      }
      this.docJson = JSON.stringify(this.doc);
      if (checking()) return;
      setShared("search.open", true);
      setShared("search.kind", "sessions");
      this.searchHandle.focus();
      cx.timer.after(0, (cx) => {
        if (this.searchHandle?.is_focused?.()) { this.searchEverFocused = true; return; }
        this.searchHandle?.focus();
        cx.notify();
      });
      let tries = 0;
      cx.timer.every(16, (cx) => {
        if (this.searchEverFocused || ++tries > 40) return;
        if (this.searchHandle?.is_focused?.()) { this.searchEverFocused = true; return; }
        this.searchHandle?.focus();
        cx.notify();
      });
      cx.timer.every(16, (cx) => {
        const closeAt = shared("search.close") ?? 0;
        if (closeAt !== this.searchCloseAt) {
          this.searchCloseAt = closeAt;
          this.closeSearch(this.searchOverlay);
          return;
        }
        const now = shared("search.move") ?? "";
        if (now !== this.searchMoveSeen) {
          this.searchMoveSeen = now;
          cx.notify();
        }
      });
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
    this.shelfLimit = SHELF_PAGE;
    this.workOpen = false;
    this.workLimit = SHELF_PAGE;
    this.hoverSid = null;
    this.undo = null;
    this.selectable = [];
    this.selectableTops = [];
    this.restored = false;
    this.docJson = "";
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
        cx.notify();
      } catch {}
    });
    cx.timer.every(180, (cx) => {
      if (checking()) return;
      const asked = shared("sessions.focus");
      if (asked !== this.focusAt) {
        this.focusAt = asked;
        this.focusList(cx);
      }
      const side = find(layout(), "sidebar");
      if (this.kbd && Date.now() > this.pendingUntil
        && (!side || side.hidden || sidebarView() !== "sessions")) this.leave(cx);
      if (this.undo && Date.now() - this.undo.at > 5000) {
        this.undo = null;
        cx.notify();
      }
      if (!this.restored) this.restoreOpen(cx);
    });
    cx.timer.after(80, (cx) => {
      if (!checking()) this.restoreOpen(cx);
    });
    // A removed worktree must not leave its saved session in the list: check
    // dormant sessions' folders on a calm clock, and drop the ones that are
    // gone (the search sheet reads the same published document).
    cx.timer.every(2000, (cx) => {
      if (!checking()) this.sweepMissing(cx);
    });
  }

  async sweepMissing(cx) {
    if (this.search || this.sweepingMissing || checking()) return;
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
    this.sweepingMissing = true;
    let missing = [];
    try {
      const answers = await Promise.all(checks.map(async (c) => {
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
    if (JSON.stringify(shared("sessions.document") ?? null) !== json) {
      setShared("sessions.document", this.doc);
    }
    if (shared("threads.document") != null) setShared("threads.document", null);
    if (shared("threads.focus") != null) setShared("threads.focus", null);
    if (shared("threads.action") != null) setShared("threads.action", null);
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
    const items = [
      ...(menu.dormant
        ? [{ id: "tm-open", icon: "terminal", label: "Resume session", act: () => trigger("open") }]
        : []),
      ...(canSettle
        ? [{ id: "tm-settle", icon: "check", label: "Settle", act: () => trigger("settle") }]
        : canUnsettle
          ? [{ id: "tm-unsettle", icon: "check", label: "Unsettle", act: () => trigger("unsettle") }]
          : []),
      ...(menu.dormant || canSettle || canUnsettle ? [{ sep: true }] : []),
      { id: "tm-remove", icon: "minus", label: menu.dormant ? "Remove saved session" : "Remove session", act: () => trigger("remove") },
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
    } else if (this.undo?.sid === sid) {
      this.undo = null;
    }
    cx?.notify?.();
  }

  toggleShelf(cx) {
    this.shelfOpen = !this.shelfOpen;
    if (!this.shelfOpen) this.shelfLimit = SHELF_PAGE;
    try { localStorage.setItem(SHELF_STORE_KEY, this.shelfOpen ? "1" : "0"); } catch {}
    cx?.notify?.();
  }

  toggleWork(cx) {
    this.workOpen = !this.workOpen;
    if (!this.workOpen) this.workLimit = SHELF_PAGE;
    try { localStorage.setItem(WORK_STORE_KEY, this.workOpen ? "1" : "0"); } catch {}
    cx?.notify?.();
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

  sync(persist = true) {
    const live = collectSessions(this.runs);
    const result = syncSessions(this.doc, live, Date.now());
    const focusedTerm = focused()?.terminal ?? null;
    this.doc = noteOpen(result.doc, focusedTerm, result.rows);
    this.sessions = this.decorateRows(result.rows);
    if (persist) this.persist();
    return this.sessions;
  }

  // The search sheet is a second copy of this mod (different props, so its own
  // localStorage): read the sidebar's published document and merge it with the
  // live rows this copy sees, without writing either store.
  searchRows() {
    const live = collectSessions(this.runs);
    const sharedDoc = shared("sessions.document") ?? shared("threads.document");
    const doc = sharedDoc && typeof sharedDoc === "object"
      ? parseDoc(JSON.stringify(sharedDoc))
      : this.doc;
    const result = syncSessions(doc, live, Date.now());
    // Keep the search copy's document and rows in step with what it draws:
    // opening a saved result needs its record, and matchingLiveRow needs the
    // live rows, not the search copy's own (empty/scoped) localStorage.
    this.doc = result.doc;
    this.docJson = JSON.stringify(this.doc);
    this.sessions = this.decorateRows(result.rows);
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

  // A saved session with no live agent: run its command again in the shell that
  // replaced its terminal, else open a fresh tab in its space, else a new space.
  openSaved(th) {
    if (!th?.sid) return;
    const rec = this.doc.sessions.find((r) => r.id === th.sid);
    if (!rec) return;
    if (rec.openingAt && Date.now() - rec.openingAt < 8000) return;
    const existing = matchingLiveRow(rec, this.sessions);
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
    const existing = matchingLiveRow(rec, this.sessions);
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
  // session. Already focused by Herdr means nothing to do; a recovered shell
  // gets its agent command again; a gone terminal gets a tab in its space.
  restoreOpen(cx) {
    if (this.restored || checking()) return;
    this.restored = true;
    const rows = this.sync();
    const rec = this.doc.sessions.find((r) => r.id === this.doc.open);
    if (!rec || rec.settledAt) return;
    const liveRow = rows.find((r) => r.sid === rec.id && !r.dormant && r.agent)
      ?? matchingLiveRow(rec, rows);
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
    if (!(index >= 0) || index >= (this.activeCount ?? 0)) return;
    const viewH = Math.max(0, (this.viewH || 600 - HEADER_H) - (this.activeFooterH ?? 0));
    const top = this.selectableTops?.[index] ?? PAD_TOP + index * ROW_H;
    const bottom = top + ROW_H;
    if (top < this.scrollTop) this.scrollTop = Math.max(0, top);
    else if (bottom > this.scrollTop + viewH) this.scrollTop = Math.max(0, bottom - viewH);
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

  moreRow(t, item) {
    const working = item.kind === "working";
    return h_flex()
      .id(working ? "sessions-working-more" : "sessions-shelf-more")
      .absolute().left(0).right(0).top(item.top).h(item.height)
      .px(11).pl(30).items_center().cursor_pointer()
      .text_size(11).text_color(t.dim)
      .hover((x) => x.text_color(t.foreground).bg(wash(t.foreground, "07")))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (working) this.workLimit = (this.workLimit || SHELF_PAGE) + SHELF_PAGE;
        else this.shelfLimit = (this.shelfLimit || SHELF_PAGE) + SHELF_PAGE;
        cx.notify();
      })
      .child(`Show ${item.more} more`);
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

  // The search sheet's own teardown: the host calls this when the overlay or
  // block goes, and closing by Esc/Enter calls closeSearch itself.
  close(cx) {
    if (this.search && shared("search.open") && shared("search.kind") === "sessions") setShared("search.open", false);
  }

  closeSearch(overlay) {
    if (shared("search.open") && shared("search.kind") === "sessions") setShared("search.open", false);
    const id = overlay ?? this.searchOverlay ?? props()?.overlay;
    if (id) closeOverlay(id);
  }

  // Ctrl+J/K arrive through shared("search.move") from the command bar, like the
  // spaces sheet. Take the steps accumulated since the last paint.
  searchPendingSteps() {
    const raw = shared("search.move") ?? "";
    if (raw === this.searchMoveMark) return 0;
    const parse = (s) => {
      const text = String(s ?? "");
      const i = text.lastIndexOf(":");
      return i < 0 ? { dir: text, n: 0 } : { dir: text.slice(0, i), n: Number(text.slice(i + 1)) || 0 };
    };
    const prev = parse(this.searchMoveMark);
    const next = parse(raw);
    this.searchMoveMark = raw;
    this.searchMoveSeen = raw;
    let count = next.n - prev.n;
    if (count <= 0 || count > 40) count = 1;
    return next.dir === "up" ? -count : count;
  }

  searchKey(e, cx) {
    const k = e.key;
    const ctrl = e.modifiers.control;
    const pick = this.searchPick ?? [];
    if (k === "escape" || (ctrl && k === "q")) {
      this.closeSearch(this.searchOverlay);
      cx.stop_propagation();
      return;
    }
    if (k === "enter") {
      const row = pick[this.searchAt ?? 0];
      cx.stop_propagation();
      if (row?.row) {
        const th = row.row;
        this.closeSearch(this.searchOverlay);
        this.focusSession(th);
      }
      return;
    }
    if (k === "backspace") {
      this.searchQuery = ctrl ? this.searchQuery.replace(/\s*[^\s]+\s*$/, "") : this.searchQuery.slice(0, -1);
      this.searchAt = 0;
      this.searchScroll = 0;
    } else if (k === "space") {
      this.searchQuery += " ";
      this.searchAt = 0;
      this.searchScroll = 0;
    } else if (k.length === 1 && !ctrl && !e.modifiers.alt && !e.modifiers.platform) {
      this.searchQuery += k;
      this.searchAt = 0;
      this.searchScroll = 0;
    } else if ((k === "pagedown" || k === "pageup") && pick.length) {
      const step = Math.max(1, Math.round((this.searchGeom?.height ?? 340) / 56) - 1);
      this.searchAt = Math.max(0, Math.min(pick.length - 1, (this.searchAt ?? 0) + (k === "pagedown" ? step : -step)));
    } else if (k === "down" && pick.length) {
      this.searchAt = ((this.searchAt ?? 0) + 1) % pick.length;
    } else if (k === "up" && pick.length) {
      this.searchAt = ((this.searchAt ?? 0) + pick.length - 1) % pick.length;
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  searchStatus(t, th) {
    const key = th.sid ?? th.address ?? th.title ?? "row";
    if (th.status === "working") {
      return svg("mods/icons/spinner.svg").id(`spin-sessions-search-${key}`).size(11.5).flex_none()
        .text_color(t.accent).spin(900);
    }
    if (th.status === "blocked") {
      return div().flex_none().px(6).h(16).rounded(radius()).bg(wash(t.blocked, "20"))
        .flex().items_center().text_size(10).font_semibold().text_color(t.blocked).child("Needs you");
    }
    if (th.status === "done") return div().size(6).flex_none().rounded(radius()).bg(t.done);
    if (th.status === "idle") return div().size(6).flex_none().rounded(radius()).border(1.5).border_color(t.idle ?? t.dim);
    if (th.dormant) {
      return div().flex_none().px(5).h(15).rounded(radius()).bg(wash(t.foreground, "08"))
        .flex().items_center().text_size(9.5).font_medium().text_color(t.dim).child("saved");
    }
    return div().size(6).flex_none();
  }

  searchView(t, cx) {
    const rowsNow = this.searchRows();
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const state = shared("workspace.state") ?? {};
    const entries = buildSessionIndex(rowsNow, allSpaces, state);
    const result = searchSessionEntries(entries, this.searchQuery);
    const letters = (layoutOptions().space_marks ?? "color") === "letter";
    const pick = result.pick;
    if (this.searchAt == null) {
      if (!this.searchQuery.trim()) {
        const focusedAt = pick.findIndex((r) => r.row?.focused);
        this.searchAt = focusedAt >= 0 ? focusedAt : 0;
      } else this.searchAt = 0;
    }
    this.searchPick = pick;
    const steps = this.searchPendingSteps();
    if (steps && pick.length) {
      this.searchAt = (((this.searchAt ?? 0) + steps) % pick.length + pick.length) % pick.length;
    }
    if (pick.length) this.searchAt = Math.max(0, Math.min(this.searchAt ?? 0, pick.length - 1));
    else this.searchAt = 0;
    const sel = pick[this.searchAt] ?? null;
    const H = { session: 56 };
    const listRows = result.rows.filter((r) => r.kind === "session");
    const tops = [];
    let y = 0;
    listRows.forEach((r) => { tops.push(y); y += H.session; });
    const total = y;
    const height = Math.max(36, this.searchListHeight ?? 380);
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    this.searchScroll = Math.max(0, Math.min(this.searchScroll ?? 0, maxScroll));
    this.searchGeom = { rows: listRows, tops, height, pick, H };
    this.searchMaxScroll = maxScroll;
    if (sel) {
      const si = listRows.indexOf(sel);
      if (si >= 0) {
        if (tops[si] < this.searchScroll) this.searchScroll = tops[si];
        else if (tops[si] + 56 > this.searchScroll + height) this.searchScroll = tops[si] + 56 - height;
      }
    }
    const at = (el, i) => fixed
      ? el.absolute().left(0).right(0).top(tops[i] - this.searchScroll).bottom(height - (tops[i] + (H[listRows[i].kind] ?? 56) - this.searchScroll))
      : el;
    const visible = (i) => !fixed || (tops[i] + (H[listRows[i].kind] ?? 56) > this.searchScroll && tops[i] < this.searchScroll + height);
    const filter = this.searchQuery.trim();
    const terms = result.terms;

    const tally = { blocked: 0, working: 0, done: 0, idle: 0 };
    for (const e of entries) {
      const st = e.row?.status;
      if (st === "blocked") tally.blocked++;
      else if (st === "working") tally.working++;
      else if (st === "done") tally.done++;
      else if (st === "idle") tally.idle++;
    }
    const chip = (word, label, tone, count) => h_flex().id(`ts-chip-${word.replace(/\s+/g, "-")}`)
      .flex_none().gap(4).items_center().cursor_pointer().text_color(tone)
      .hover((x) => x.opacity(0.72)).tooltip(label)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.searchQuery = word;
        this.searchAt = 0;
        this.searchScroll = 0;
        cx.notify();
      })
      .child(word === "working"
        ? svg("mods/icons/spinner.svg").id("spin-sessions-search-working").size(11).flex_none().text_color(tone).spin(900)
        : word === "idle"
          ? div().size(6).flex_none().rounded(radius()).border(1.5).border_color(tone)
          : div().size(4).flex_none().rounded(radius()).bg(tone))
      .child(div().text_size(10).font_medium().child(word === "working" ? String(count) : label));

    const subtitle = filter
      ? (result.hits
        ? `${result.hits} ${result.hits === 1 ? "match" : "matches"}${result.related ? ` · ${result.related} related` : ""}`
        : `${result.related} related`)
      : `${result.total} ${result.total === 1 ? "session" : "sessions"}`;

    const titleLabel = (text, color, strong) => {
      const parts = markParts(text, terms);
      if (!parts) {
        return div().min_w(0).flex_1().truncate().text_size(13).text_color(color)
          .when(strong, (el) => el.font_medium()).child(String(text ?? ""));
      }
      return h_flex().flex_1().min_w(0).overflow_hidden().text_size(13)
        .when(strong, (el) => el.font_medium())
        .children(parts.map(([run, on]) => div().flex_none()
          .when(on, (el) => el.font_semibold().text_color(t.foreground))
          .when(!on, (el) => el.text_color(color))
          .child(run)));
    };

    const row = (r, i) => {
      const entry = r.entry;
      const th = r.row;
      const on = sel === r;
      const worktree = Boolean(entry.isWorktree);
      const color = searchFill(t, entry, letters);
      const mark = worktree
        ? div().w(20).flex_none().flex().items_center().justify_center()
          .child(svg("mods/icons/branch.svg").size(13).flex_none().text_color(t.muted))
        : (letters
          ? div().size(18).flex_none().rounded(radius()).bg(wash(color, "26")).flex().items_center().justify_center()
            .border(1).border_color(on ? t.border : wash(color, "3a"))
            .text_size(8.5).font_semibold().text_color(color).child(initials(entry.placeLabel))
          : div().size(18).flex_none().rounded(radius()).bg(wash(color, "24"))
            .border(1).border_color(wash(color, "38")).flex().items_center().justify_center()
            .child(div().size(7).flex_none().rounded(radius()).bg(color)));
      const prog = th.program;
      const pic = prog?.icon
        ? (prog.tint
          ? svg(prog.icon).size(12).flex_none().text_color(prog.color ?? t.muted)
          : image(prog.icon).w(12).h(12).flex_none())
        : null;
      const progName = prog?.name || th.app || "";
      const title = th.title || progName || "Agent";
      const titleColor = on || th.focused || r.hit ? t.foreground : t.muted;
      // Like the sessions sidebar cards: the session's space name sits above its
      // session title, never as a badge on the right.
      const spaceTitle = (worktree ? (entry.branch || entry.placeLabel) : (th.spaceName || entry.placeLabel)) || entry.familyLabel;
      return h_flex()
        .id(`ts-row-${th.sid ?? th.address ?? i}`)
        .relative().mx(1).pl(10 + (worktree ? 18 : 0)).pr(8).h(56).rounded(radius()).gap(8).items_center()
        .when(th.focused, (el) => el.bg(t.selected))
        .when(on, (el) => el.bg(wash(t.accent, "14")))
        .when(!th.focused && !on, (el) => el.hover((x) => x.bg(t.hover)))
        .cursor_pointer()
        .on_click(() => {
          this.closeSearch(this.searchOverlay);
          this.focusSession(th);
        })
        .when(worktree, (el) => el.child(div().w(10).flex_none().text_size(11).text_color(wash(t.muted, "cc")).child("↳")))
        .child(mark)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().min_w(0).gap(6).items_center()
            .child(div().min_w(0).truncate().text_size(10.5)
              .text_color(on || r.hit ? wash(t.muted, "e6") : wash(t.muted, "cc"))
              .child(spaceTitle)))
          .child(titleLabel(title, titleColor, th.focused || r.hit)))
        .when(Boolean(pic || progName), (el) => el.child(h_flex().flex_none().gap(4).items_center()
          .when(Boolean(pic), (x) => x.child(pic))
          .when(Boolean(progName), (x) => x.child(div().max_w(74).truncate().text_size(10).text_color(t.dim).child(progName)))))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(age(th.when)))
        .child(this.searchStatus(t, th));
    };

    return v_flex()
      .id("sessions-search")
      .track_focus(this.searchHandle)
      .on_key_down((e, cx) => this.searchKey(e, cx))
      .on_click((_e, cx) => { this.searchHandle?.focus(); cx.notify(); })
      .w_full().h_full().min_h(0).p(16).gap(12).bg(t.popover)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden().text_size(13)
      .child(h_flex().gap(11).items_center()
        .child(div().size(30).flex_none().rounded(radius()).bg(t.raised)
          .border(1).border_color(t.border)
          .flex().items_center().justify_center()
          .child(svg("mods/sessions/sessions.svg").size(15).text_color(t.accent)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(16).font_semibold().text_color(t.foreground).child("Sessions"))
          .child(h_flex().gap(9).items_center()
            .child(div().flex_none().text_size(10).text_color(t.muted).child(subtitle))
            .when(tally.blocked > 0, (el) => el.child(chip("needs you", `${tally.blocked} need${tally.blocked === 1 ? "s" : ""} you`, t.blocked, tally.blocked)))
            .when(tally.working > 0, (el) => el.child(chip("working", "working", t.working ?? t.accent, tally.working)))
            .when(tally.done > 0, (el) => el.child(chip("done", `${tally.done} done`, t.done, tally.done)))
            .when(tally.idle > 0, (el) => el.child(chip("idle", `${tally.idle} idle`, t.idle ?? t.dim, tally.idle))))))
      .child(h_flex().h(42).flex_none().px(12).gap(9).items_center().rounded(radius())
        .border(1).border_color(t.border)
        .bg(t.background)
        .child(svg("mods/icons/search.svg").size(15).flex_none().text_color(t.dim))
        .child(h_flex().flex_1().min_w(0).h_full().items_center()
          .child(div().flex_1().min_w(0).flex().items_center()
            .child(div().min_w(0).truncate().text_size(13).text_color(this.searchQuery ? t.foreground : wash(t.muted, "e6"))
              .child(this.searchQuery || "Search sessions, spaces, worktrees, agents…"))))
        .when(Boolean(this.searchQuery), (el) => el.child(div().id("ts-clear").size(20).flex_none().rounded(radius())
          .flex().items_center().justify_center().text_color(t.muted)
          .hover((s) => s.bg(wash(t.foreground, "12")).text_color(t.foreground))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.searchQuery = "";
            this.searchAt = 0;
            this.searchScroll = 0;
            cx.notify();
          })
          .child(svg("mods/icons/x.svg").size(12)))))
      .child(v_flex().id("sessions-search-list")
        .on_size_change((size, cx) => {
          const next = size.height / (settings().zoom || 1);
          if (this.searchListHeight != null && Math.abs(this.searchListHeight - next) < 0.5) return;
          this.searchListHeight = next;
          cx.notify();
        })
        .on_scroll_wheel((e, cx) => {
          const next = Math.max(0, Math.min((this.searchScroll ?? 0) - (e.delta?.y ?? 0) / (settings().zoom || 1), this.searchMaxScroll ?? 0));
          if (next === this.searchScroll) return;
          this.searchScroll = next;
          cx.notify();
        })
        .relative().w_full().flex_1().min_h(0)
        .when(fixed, (el) => el.overflow_hidden())
        .when(!listRows.length, (el) => el.child(v_flex().flex_1().gap(7).items_center().justify_center()
          .child(div().size(34).rounded(radius()).bg(wash(t.foreground, "08")).border(1).border_color(wash(t.foreground, "0e"))
            .flex().items_center().justify_center()
            .child(svg("mods/icons/search.svg").size(16).text_color(t.muted)))
          .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(filter ? "No sessions match" : "No sessions yet"))
          .child(div().text_size(11.5).text_color(wash(t.muted, "cc"))
            .child(filter ? "Try a space, a worktree, an agent, or a session title." : "Open an agent in a space and its session is kept here."))))
        .children(listRows.map((r, i) => (visible(i) ? at(row(r, i), i) : null)).filter(Boolean))
        .when(this.searchScroll > 0, (el) => el
          .child(div().absolute().top(0).left(0).right(0).h(5).bg(wash(t.popover, "cc")))
          .child(div().absolute().top(5).left(0).right(0).h(6).bg(wash(t.popover, "88")))
          .child(div().absolute().top(11).left(0).right(0).h(8).bg(wash(t.popover, "33"))))
        .when(this.searchScroll < maxScroll, (el) => el
          .child(div().absolute().bottom(0).left(0).right(0).h(5).bg(wash(t.popover, "cc")))
          .child(div().absolute().bottom(5).left(0).right(0).h(6).bg(wash(t.popover, "88")))
          .child(div().absolute().bottom(11).left(0).right(0).h(8).bg(wash(t.popover, "33")))))
      .child(h_flex().flex_none().gap(10).items_center().pt(14).border_t(1).border_color(t.border).overflow_hidden()
        .child(h_flex().flex_none().gap(6).items_center()
          .child(keycap(t, "↑↓"))
          .child(div().text_size(10.5).text_color(t.muted).child("move")))
        .child(h_flex().flex_none().gap(6).items_center()
          .child(keycap(t, "Enter"))
          .child(div().text_size(10.5).text_color(t.muted).child("open")))
        .child(div().flex_1())
        .child(h_flex().flex_none().gap(6).items_center()
          .child(keycap(t, "Esc"))
          .child(div().text_size(10.5).text_color(t.muted).child("close"))));
  }

  render(cx) {
    const t = native(theme());
    if (this.menu) return this.menuView(t, cx);
    if (this.search) return this.searchView(t, cx);
    const action = this.nextAction();
    if (action?.kind === "remove") {
      this.doc = removeSession(this.doc, { session: action.session, address: action.address }, Number(action.at) || Date.now());
      this.docJson = "";
      this.persist();
    }
    if (action?.kind === "settle" || action?.kind === "unsettle") {
      this.applySettled({ sid: action.sid, title: action.title }, action.kind === "settle", null);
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
    const workLimit = Math.max(1, this.workLimit || SHELF_PAGE);
    const shownWork = workOpen ? workingRows.slice(0, workLimit) : [];
    const workHasMore = workOpen && workingRows.length > shownWork.length;
    const workListH = shownWork.length * ROW_H + (workHasMore ? MORE_H : 0);
    const workSectionH = workingRows.length ? SHELF_H + workListH : 0;
    const quietOpen = Boolean(this.shelfOpen);
    const limit = Math.max(1, this.shelfLimit || SHELF_PAGE);
    const shownQuiet = quietOpen ? quietRows.slice(0, limit) : [];
    const quietHasMore = quietOpen && quietRows.length > shownQuiet.length;
    const quietListH = shownQuiet.length * ROW_H + (quietHasMore ? MORE_H : 0);
    const quietSectionH = quietRows.length ? SHELF_H + quietListH : 0;
    const footerH = workSectionH + quietSectionH;
    const activeViewH = Math.max(0, viewH - footerH);

    const selectable = [...activeRows, ...shownWork, ...shownQuiet];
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

    let body = [];
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const state = shared("workspace.state") ?? {};
    const entries = new Map(buildSessionIndex(rows, allSpaces, state).map((e) => [e.row, e]));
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
      if (workingRows.length) {
        body.push(this.shelfRow(t, {
          kind: "working", top: cursor, height: SHELF_H,
          count: workingRows.length, open: workOpen,
        }));
        cursor += SHELF_H;
        if (workOpen) {
          for (let i = 0; i < shownWork.length; i++) {
            const row = shownWork[i];
            body.push(this.sessionRow(t, row, activeRows.length + i, entries.get(row) ?? null,
              cursor + i * ROW_H, false));
          }
          cursor += shownWork.length * ROW_H;
          if (workHasMore) {
            body.push(this.moreRow(t, {
              kind: "working", top: cursor, height: MORE_H,
              more: workingRows.length - shownWork.length,
            }));
            cursor += MORE_H;
          }
        }
      }
      if (quietRows.length) {
        body.push(this.shelfRow(t, {
          kind: "settled", top: cursor, height: SHELF_H,
          count: quietRows.length, open: quietOpen,
        }));
        cursor += SHELF_H;
        if (quietOpen) {
          for (let i = 0; i < shownQuiet.length; i++) {
            const row = shownQuiet[i];
            body.push(this.sessionRow(t, row, activeRows.length + shownWork.length + i, entries.get(row) ?? null,
              cursor + i * ROW_H, true));
          }
          cursor += shownQuiet.length * ROW_H;
          if (quietHasMore) {
            body.push(this.moreRow(t, {
              kind: "settled", top: cursor, height: MORE_H,
              more: quietRows.length - shownQuiet.length,
            }));
          }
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
