// One logic, two views.
//
// The sidebar and the find sheet are the same thing twice: the same places,
// pins, removals, worktrees and space order, drawn once as a list that stays
// open and once as a sheet that opens over it. Herdr only lets a mod import its
// own folder, so they are one mod here, and this file is the one copy of what
// they both do.
//
// Everything that can be derived, resolved or scored lives here, and so does
// the shared picture (`shared.json` key `workspace.state`):
//
//   - `workspace.git` / `.trees`: the git summaries and checkout lists, read by
//     one scanner in the sidebar, never in a render.
//   - `workspace.spacePins`: the sticky space -> repo/worktree record. It is
//     what keeps a worktree bound to its parent after a `cd` out of the
//     checkout, and it survives a restart.
//   - `workspace.order`: the per-repo worktree order. Herdr's `space.move` is
//     for spaces; nested checkouts reorder here instead.
//
// The find sheet reads this on its first frame, which is why Alt+F opens with no
// git call of its own. A rule belongs here when both views need it: where a
// space is, what a pin is, what is on its way out, how a step lands, what Ctrl+D
// does to a row. What is left in palette.js and sidebar.js is how each one draws
// and walks its own rows.
import { View, div, image, svg } from "gpui-kit";
import {
  spaces as herdrSpaces, panes as herdrPanes, terminals as herdrTerminals, agents as herdrAgents,
  run, shared as herdrShared, setShared as herdrSetShared, notify, keys as herdrKeys,
  openOverlay, exec, home, checking, window as herdrWindow,
} from "herdr";
import { radius } from "./native.js";

// A separator for keys that cross into shared.json. NUL is fine inside this
// process but Herdr's shared state truncates an object key at NUL (`a\0b` reads
// back as `a`), which collapsed the whole git/checkout map onto one entry. Unit
// separator is not a path or machine-name character and survives JSON.
export const SEP = "\u001f";

// The sidebar's avatar colours, so a space looks the same in both places.
export const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
export const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

// A theme colour with alpha, so every tint follows the theme's own light and dark.
export const wash = (c, a = "14") => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? c + a : c);

// A program's tile keeps its own colour, drawn solid: washed over the theme
// background it would look different in every theme, and a program's mark should
// not. Its glyph takes the program's colour, or whichever of black and white the
// tile can carry.
export const tileOf = (p) => (p?.tile && /^#[0-9a-fA-F]{6}$/.test(p.tile) ? p.tile : null);
export const inkOf = (p) => {
  if (p?.color) return p.color;
  const tile = tileOf(p);
  if (!tile) return null;
  const n = parseInt(tile.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#121212" : "#ffffff";
};

// The program's mark on a tile, drawn the same in both views. A known tile
// colour carries the program's identity through a wash of that colour; without
// one the tile is a quiet theme wash, so every row lines up on the same edge.
// A shell keeps the app's own terminal icon in the muted text colour: it is not
// a brand, and the app's table paints it bright green.
export function programTile(t, p, size = 22, glyph = 14) {
  const plain = Boolean(p) && (p.shell || p.key === "shell");
  const known = !plain && /^#[0-9a-fA-F]{6}$/.test(p?.tile ?? "");
  const pic = p?.icon
    ? (p.tint ? svg(p.icon).size(glyph).flex_none().text_color(plain ? t.muted : (p.color ?? t.foreground))
      : image(p.icon).w(glyph).h(glyph).flex_none())
    : null;
  return div().size(size).flex_none().rounded(radius())
    .bg(known ? wash(p.tile, "2e") : wash(t.foreground, "08"))
    .border(1).border_color(known ? wash(p.tile, "3c") : wash(t.foreground, "10"))
    .flex().items_center().justify_center()
    .when(Boolean(pic), (el) => el.child(pic))
    .when(!pic && !plain && Boolean(p?.name), (el) => el.child(div().text_size(size * 0.44).font_semibold().text_color(t.muted)
      .child(String(p.name).slice(0, 1).toUpperCase())))
    .when(!pic && (plain || !p?.name), (el) => el.child(svg(plain ? "mods/icons/terminal.svg" : "mods/icons/layers.svg").size(glyph).text_color(t.muted)));
}

// A small keyboard cap, so shortcuts read as keys rather than as prose: the
// same flat raised tile and neutral hairline as the keybinds sheet.
export const keycap = (t, label, tone = t.foreground) => div().flex_none().h(19).px(5).rounded(radius())
  .bg(t.raised).border(1).border_color(t.border)
  .text_size(9.5).font_medium().text_color(tone).flex().items_center().child(label);

// A place's tag in a quiet pill, so it reads as a badge and not as one more piece
// of grey text, with the mark that says what it is: the branch mark for a branch,
// a folder for the real folder name. The find sheet drew it first; the sidebar
// wears the same badge, and `max` keeps it inside a narrow row. The text truncates
// inside the pill, so a long tag keeps its padding and its rounded ends instead of
// being cut off against them.
export const placeBadge = (t, tag, kind = null, max = 130) => div().flex_none().max_w(max).pl(4).pr(5).h(17).rounded(radius())
  .bg(wash(t.foreground, "0c")).flex().items_center().gap(3)
  .when(kind === "branch", (el) => el.child(svg("mods/icons/branch.svg").size(10).flex_none().text_color(t.muted)))
  .when(kind === "repo", (el) => el.child(svg("mods/icons/folder.svg").size(10).flex_none().text_color(t.muted)))
  .child(div().min_w(0).truncate().text_size(10).text_color(wash(t.muted, "cc")).child(tag));

// The query, drawn where it lands. A match keeps the row's colour and takes the
// weight; the rest steps back. Only on a short label: a long one is truncated,
// and pieces cannot ellipsize as one line.
export const marks = (text, terms) => {
  const s = String(text ?? "");
  if (!terms?.length || s.length > 30) return null;
  const lower = s.toLowerCase();
  const hits = [];
  for (const term of terms) {
    for (let i = lower.indexOf(term); i >= 0 && hits.length < 32; i = lower.indexOf(term, i + term.length)) {
      hits.push([i, i + term.length]);
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a[0] - b[0]);
  const run = [];
  for (const [a, b] of hits) {
    const last = run.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else run.push([a, b]);
  }
  const parts = [];
  let at = 0;
  for (const [a, b] of run) {
    if (a > at) parts.push([s.slice(at, a), false]);
    if (b > a) parts.push([s.slice(a, b), true]);
    at = b;
  }
  if (at < s.length) parts.push([s.slice(at), false]);
  return parts;
};

// The query, split the one way both views split it ("kleeamp desk" is two
// terms) and scored by the one fuzzy rule. Both the sheet's results and its
// pin/worktree rows go through this, so two copies cannot rank differently.
export const termsOf = (q) => String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);

export function scoreTerms(terms, fields) {
  const one = (text, term) => {
    if (!text) return -Infinity;
    const t = String(text).toLowerCase();
    if (t === term) return 100;
    if (t.startsWith(term)) return 80 - Math.min(10, t.length - term.length);
    if (t.split(/[\/\s._-]+/).some((w) => w.startsWith(term))) return 60;
    const i = t.indexOf(term);
    return i >= 0 ? 40 - Math.min(25, i) : -Infinity;
  };
  let total = 0;
  for (const term of terms) {
    let hit = -Infinity;
    for (const [value, weight] of fields) {
      const sc = one(value, term);
      if (sc > -Infinity) hit = Math.max(hit, sc * weight);
    }
    if (hit === -Infinity) return -Infinity;
    total += hit;
  }
  return total;
}

// One paint shares the host copies it asks for. `spaces()` and `layout()` copy
// the whole model out of the app, and a single frame used to ask again per row.
// A click runs later, outside the paint, so it still reads the live values.
let paintDepth = 0;
const paintBox = new Map();
export function beginPaint() {
  if (paintDepth === 0) paintBox.clear();
  paintDepth++;
}
export function endPaint() {
  paintDepth = Math.max(0, paintDepth - 1);
  if (paintDepth === 0) paintBox.clear();
}
export function forgetFrame(key) {
  paintBox.delete(key);
}
export function frameCache(key, read) {
  if (paintDepth === 0) return read();
  if (paintBox.has(key)) return paintBox.get(key);
  const value = read();
  paintBox.set(key, value);
  return value;
}

// Every host read a paint makes is copied out of the app once per frame: the
// model lists, the keymap, shared state and the window flags. A row asking for
// `shared("spaces.pinned")` or `panes()` again reuses the frame's copy instead
// of paying for another full copy. A shared write drops its cached key at once.
function spaces() { return frameCache("spaces", herdrSpaces); }
function panes() { return frameCache("panes", herdrPanes); }
function terminals() { return frameCache("terminals", herdrTerminals); }
function agents() { return frameCache("agents", herdrAgents); }
function keys() { return frameCache("keys", herdrKeys); }
function window() { return frameCache("window", herdrWindow); }
function shared(key) { return frameCache(`shared:${key}`, () => herdrShared(key)); }
function setShared(key, value) {
  paintBox.delete(`shared:${key}`);
  return herdrSetShared(key, value);
}

// Space colours, kept by space id in shared "space.colors". The least used
// colour wins, so two neighbouring spaces rarely share one.
export function spaceColors() {
  if (paintDepth > 0 && paintBox.has("space.colors.result")) return paintBox.get("space.colors.result");
  const list = frameCache("spaces", spaces);
  const stored = shared("space.colors") ?? {};
  const ids = new Set(list.map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(stored).length;
  for (const p of list) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  // A pin's colour belongs to the place, not to the space id it was pinned with:
  // a place whose space is gone keeps its avatar, and the space that takes the
  // place back wears it too.
  const pins = pinnedList();
  let pinsChanged = false;
  for (const p of pins) {
    if (!p.id || !ids.has(p.id)) continue;
    const color = kept[p.id] ?? p.color;
    if (!color) continue;
    if (p.color !== color) { p.color = color; pinsChanged = true; }
    if (kept[p.id] !== color) { kept[p.id] = color; changed = true; }
  }
  if (pinsChanged) writePins(pins, "gave a pin the colour of its place");
  if (changed) setShared("space.colors", kept);
  if (paintDepth > 0) paintBox.set("space.colors.result", kept);
  return kept;
}
export function spaceColor(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// A colour mark keeps the theme's own colour, as the app's default list does.
export function spaceDot(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (t[c] ?? MARK[c]);
}

// The two letters a space's lettered tile wears: first letters of the first two
// words ("reel-main" -> RM), else first and last letter of the word ("volt" -> VT).
export function spaceInitials(name) {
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

// The key bound to a command, for an action row ("ctrl-shift-n" -> "Ctrl+Shift+N").
export function shortcutOf(command) {
  // The shortest binding: a command on both Ctrl+N and Ctrl+Shift+N reads as
  // Ctrl+N, the key people reach for. On a tie, prefer Ctrl over Alt: the
  // default New space is Ctrl+Shift+N, and an Alt drawing of the same command
  // made the sheet advertise a shortcut the header never shows. The sheet asks
  // for a few of these per paint; one copy of the keymap serves all of them.
  const fewest = (a, b) => a.keys.split("-").length - b.keys.split("-").length;
  const ctrlFirst = (a, b) => (/(^|-)ctrl(-|$)/.test(a.keys) ? 0 : 1) - (/(^|-)ctrl(-|$)/.test(b.keys) ? 0 : 1);
  const all = frameCache("keys", keys).filter((b) => b.action === command).sort((a, b) => fewest(a, b) || ctrlFirst(a, b));
  const binding = all.find((b) => b.section !== "terminal") ?? all[0];
  if (!binding) return "";
  return binding.keys.split("-").map((part) => {
    const word = { ctrl: "Ctrl", shift: "Shift", alt: "Alt", cmd: "Cmd", super: "Super" }[part];
    return word ?? (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1));
  }).join("+");
}

// A coding agent can move itself into another checkout without its shell
// following: OpenCode's `session.move` changes the session's folder, not the
// process's, so `pane.cwd` still names the folder it started in. Both views take
// a space's place from `place()` below, so changing one terminal's folder moves
// the agent in the sidebar and the sheet together.
//
// The session id is the key. OpenCode reports each session as an OSC 7501 record
// on its terminal (`t.records`, keyed by `ses_...`), and the session database
// keeps the same id with its current directory. Matching titles instead is not
// enough: several sessions commonly share one title, and a title can be renamed
// without the terminal changing. The `herdr.cwd` label a TUI may publish is kept
// as a fallback for agents that do not use the session database.
const SESSION_SQL = `import json,sqlite3,sys
try:
 c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True,timeout=1)
 rows=c.execute("select id,title,directory from session_v2 where directory is not null order by time_updated desc limit 600").fetchall()
 byId={}; byTitle={}
 for i,t,d in rows:
  if not isinstance(d,str) or not d: continue
  if i and i not in byId: byId[i]=d
  k=(t or "").strip().lower()
  if k and k not in byTitle: byTitle[k]=d
 print(json.dumps({"byId":byId,"byTitle":byTitle}))
except Exception:
 print("{}")`;
// Terminal address -> the folder its session is in. Keyed by address, not by
// title, so two agents with the same title can stand in two different places.
let agentDirs = new Map();
let agentDirAt = 0;
let agentDirTimer = false;
function refreshAgentDirs(cx) {
  if (!cx || (typeof checking === "function" && checking())) return;
  const now = Date.now();
  // The session database only moves when an agent moves itself, which is rare
  // next to a UI tick: read it on a calm clock instead of spawning Python every
  // second, and never while the window is hidden.
  if (now - agentDirAt < 15000) return;
  if (typeof window === "function" && window()?.visible === false) return;
  agentDirAt = now;
  cx.spawn(async (cx) => {
    try {
      const terms = typeof terminals === "function" ? terminals() : [];
      // Nothing in the window can match the OpenCode session cache: don't spawn
      // Python just to ask a database about terminals that are not agents.
      const interesting = terms.some((t) => t && (
        Object.keys(t.records ?? {}).length
        || t.program?.key === "opencode"
        || /^OC\s*\|/i.test(String(t.title ?? ""))
      ));
      if (!interesting) {
        if (agentDirs.size) {
          agentDirs = new Map();
          setShared("workspace.agentDirs", {});
        }
        return;
      }
      const r = await exec("python3", ["-c", SESSION_SQL, `${home()}/.local/share/opencode/opencode.db`], { timeout: 5000 });
      if (r.code !== 0) return;
      const raw = JSON.parse(r.stdout ?? "{}");
      const byId = raw.byId ?? {};
      const byTitle = raw.byTitle ?? {};
      const next = new Map();
      // Keep only terminals this window shows: the shared map must not carry
      // every session the person ever had.
      for (const t of terms) {
        if (!t?.address) continue;
        const id = Object.keys(t.records ?? {}).find((k) => byId[k]);
        const title = String(t?.title ?? "").replace(/^OC\s*\|\s*/i, "").trim().toLowerCase();
        const at = (id && byId[id]) || t?.labels?.["herdr.cwd"] || (title && byTitle[title]);
        if (at) next.set(t.address, tidyPath(at));
      }
      if (next.size === agentDirs.size && [...next].every(([k, v]) => agentDirs.get(k) === v)) return;
      agentDirs = next;
      setShared("workspace.agentDirs", Object.fromEntries(next));
      // The folder a space stands in just changed. Ask the one scanner to
      // re-read git now, rather than on its next eight-second pass: without
      // this the row keeps its old checkout until a timer happens to fire.
      askGit(true);
    } catch {
      // No database on this machine, or a locked one: labels still work.
    }
  });
}

// The folders the agents' sessions are in, by terminal. A space keeps the
// folder its terminal actually stands in: a session move is where the agent
// works, not a reason to tear the space out of its original place. The views
// use these folders to find the checkout the agent moved into, and the scanner
// uses them to read that repo's worktrees.
export function agentFolders() {
  const out = new Map();
  if (typeof terminals !== "function") return out;
  for (const t of terminals()) {
    const at = (t.address && agentDirs.get(t.address)) || t?.labels?.["herdr.cwd"];
    if (at && t.address) out.set(t.address, tidyPath(at));
  }
  return out;
}

// One session can be reported by two terminals: opencode resumes a session in a
// new terminal and leaves the old view running, so the same agent was drawn
// twice in the same place (and once in each place in the sheet). The report
// names the session ids a terminal is attached to, so two rows sharing one are
// one agent. Keep the focused row, else a pinned one, else the one that changed
// last; a terminal that reports no session is never merged, so nothing is
// hidden on a guess.
export function dedupeSessions(list, all = frameCache("terminals", terminals)) {
  if (list.length < 2) return list;
  const byAddress = new Map(all.map((t) => [t.address, t]));
  const sessionsOf = (a) => {
    const records = byAddress.get(a.address)?.records;
    return records ? Object.keys(records) : [];
  };
  // Some agents report a status but no session record at all (opencode does
  // this for `--auto`): a resumed view and the old view are then two rows with
  // no id to join them. They still agree on the program, the title the program
  // set, and the folder the TUI published — the same agent, resumed. Two agents
  // can share a title, so the folder is required; two folders keep two rows.
  const tidy = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const looseOf = (a) => {
    const term = byAddress.get(a.address);
    const app = a.app ?? a.program?.key ?? a.program?.name ?? "";
    const title = String(a.title ?? "").trim().toLowerCase();
    const folder = tidy(term?.labels?.["herdr.cwd"] ?? term?.cwd ?? "");
    return app && title && folder ? `same\u0000${app}\u0000${title}\u0000${folder}` : null;
  };
  const keysOf = (a) => {
    const ids = sessionsOf(a);
    if (ids.length) return ids;
    const loose = looseOf(a);
    return loose ? [loose] : [];
  };
  const better = (a, b) => (a.focused !== b.focused ? a.focused
    : a.pinned !== b.pinned ? a.pinned : (a.seq ?? 0) > (b.seq ?? 0));
  const chosen = new Map();
  const keys = new Map();
  for (const a of list) {
    const ks = keysOf(a);
    keys.set(a.address, ks);
    for (const k of ks) {
      const current = chosen.get(k);
      if (!current || better(a, current)) chosen.set(k, a);
    }
  }
  const dropped = new Set();
  for (const a of list) {
    if ((keys.get(a.address) ?? []).some((k) => chosen.get(k) !== a)) dropped.add(a.address);
  }
  return dropped.size ? list.filter((a) => !dropped.has(a.address)) : list;
}

// Addresses of live terminals that are running an agent, not a plain shell.
// The Sessions snapshot is published by a page that is a hidden stack child in
// Spaces mode, so its `dormant` flag can still describe the agent that was in a
// slot when the page last rendered. Live terminal state is the proof that a
// session is actually still open.
export function liveAgentTerminals() {
  if (typeof terminals !== "function") return null;
  const out = new Set();
  const list = terminals();
  for (const t of list) {
    const addr = t?.address;
    if (!addr || (t.state && t.state !== "live")) continue;
    const status = t.status ?? t.report?.state ?? null;
    if (status || t.program?.agent) out.add(addr);
  }
  return out;
}

// The Settled shelf stays on the Sessions page. A dormant save and a session
// with the settled mark are not find-sheet rows. A live agent already has a
// native row, so it is not added again. A session whose slot is now a plain
// shell is closed even if a stale snapshot still calls it live: it belongs on
// the Sessions page, never as a row that cannot be opened here. Leaving the
// shelf (unsettle, new work, or resume) clears this and the agent row comes
// back.
export function findSheetSessions(rows, liveAddresses, agentTerminals = null) {
  const live = liveAddresses instanceof Set ? liveAddresses : new Set(liveAddresses ?? []);
  const running = agentTerminals instanceof Set ? agentTerminals
    : agentTerminals ? new Set(agentTerminals)
    : null;
  return (Array.isArray(rows) ? rows : []).filter((r) => {
    if (!r || typeof r !== "object") return false;
    if (r.settled || r.dormant) return false;
    if (r.address && live.has(r.address)) return false;
    // When live terminal evidence is available, only keep sessions that are
    // actually running as agents. A stale non-dormant snapshot row for a shell
    // slot is closed and must not be shown as openable.
    if (running && r.address && !running.has(r.address)) return false;
    return true;
  });
}

// A settled session whose agent has not closed yet. The spaces list, the find
// sheet, and the presence rail drop these addresses. Unsettle and new work
// clear the mark, so the same address is drawn again. A dormant save has no
// live agent row.
export function settledAgentAddresses(rows, agentTerminals = null) {
  const out = new Set();
  if (!Array.isArray(rows)) return out;
  const running = agentTerminals instanceof Set ? agentTerminals
    : agentTerminals ? new Set(agentTerminals)
    : null;
  for (const r of rows) {
    if (!r?.settled || r.dormant || !r.address) continue;
    if (running && !running.has(r.address)) continue;
    out.add(r.address);
  }
  return out;
}

// A shell that has cd'd into a checkout stands there even when its agent's
// session folder still names the repo it started in. Letting the session folder
// win in that case is how a worktree got drawn as an ordinary space, once under
// its repo and once again in a priority group. The path guess covers a checkout
// git has not answered for yet; the listed checkouts cover the rest.
export function inCheckout(folder) {
  const at = tidyPath(folder);
  if (!at) return false;
  for (const c of frameCache("checkouts.all", listedCheckouts)) {
    if (!c.main && tidyPath(c.path) === at) return true;
  }
  for (const g of Object.values(workspace.git ?? {})) {
    if (g?.linked && tidyPath(g.root) === at) return true;
  }
  return /(?:^|\/)worktrees?\/[^/]+\/[^/]+\/?$/.test(norm(at));
}

// Tab -> the first pane (in list order) that shows it. `panes()` copies the whole
// list, and one frame asks for a space's folder many times against that one copy.
const paneAt = new WeakMap();
function paneIndex(all) {
  const hit = paneAt.get(all);
  if (hit) return hit;
  const byTab = new Map();
  let i = 0;
  for (const p of all) {
    if (p?.tab && !byTab.has(p.tab) && p.cwd) byTab.set(p.tab, { cwd: p.cwd, i });
    i++;
  }
  paneAt.set(all, byTab);
  return byTab;
}

// Where a space is now: its first terminal's live folder, else where it was made.
// `null` is not "use the default": a caller that has no snapshot passes null and
// gets the folder the space was made in, without asking the host for panes.
export function place(s, all = panes()) {
  if (!s) return null;
  if (!all || typeof all !== "object") return s.folder || null;
  const byTab = paneIndex(all);
  let best = null;
  let bestI = Infinity;
  for (const c of s.tabs ?? []) {
    const hit = byTab.get(c?.id);
    if (hit && hit.i < bestI) {
      best = hit.cwd;
      bestI = hit.i;
    }
  }
  return best || s.folder || null;
}

// Checkouts the worktrees dialog has already taken off the list. It hides one on
// confirm and the sidebar does the git work behind it, so neither view may offer
// a row that is on its way out as if it were still there. The same array for one
// second: `shared` hands back a fresh copy, and a frame asks this per row.
export const removingList = () => {
  const bucket = (Date.now() / 1000) | 0;
  // A frame asks once per row. The list does not change mid-paint, so the
  // later rows reuse this read instead of copying it out of the host again.
  if (removingList.kept && removingList.at && (Date.now() - removingList.at) < 16 && removingList.bucket === bucket) {
    return removingList.kept;
  }
  removingList.at = Date.now();
  const list = shared("worktree.removing");
  if (!Array.isArray(list)) {
    if (removingList.bucket === bucket && removingList.mark === "") return removingList.kept;
    removingList.bucket = bucket;
    removingList.mark = "";
    return (removingList.kept = []);
  }
  const mark = list.map((r) => `${r?.machine ?? ""}\u0000${r?.path ?? ""}\u0000${r?.at ?? ""}`).join("\u0001");
  if (removingList.bucket === bucket && removingList.mark === mark) return removingList.kept;
  removingList.bucket = bucket;
  removingList.mark = mark;
  // Fifteen minutes: longer than git's own 600 s removal timeout, so a slow
  // removal never reads as finished just because this net expired.
  const since = Date.now() - 15 * 60_000;
  return (removingList.kept = list.filter((r) => (r.at ?? 0) > since));
};
export const isRemoving = (path, machine) => Boolean(path) && removingList()
  .some((r) => (r.machine ?? null) === (machine ?? null) && tidyPath(r.path) === tidyPath(path));

// A checkout's removal as a row reads it: "removing" while git is working on
// it, "failed" when it came back with a reason. The row keeps its place in both
// cases — hiding it before git agreed is what made a failed removal look done.
export const removalOf = (path, machine) => {
  if (!path) return null;
  const entry = removingList().find((r) => (r.machine ?? null) === (machine ?? null) && tidyPath(r.path) === tidyPath(path));
  if (entry) return { status: "removing", error: entry.error ?? "", at: entry.at ?? 0 };
  const failed = shared("worktree.removalFailed");
  if (!failed || typeof failed !== "object") return null;
  const hit = failed[`${machine ?? ""}\u0000${tidyPath(path)}`];
  if (!hit) return null;
  // A reason is for the person who just tried; half an hour is long enough to
  // read it, and short enough that a checkout made later at the same path is
  // never born wearing an old failure.
  if (Date.now() - (hit.at ?? 0) > 30 * 60_000) return null;
  return { status: "failed", error: hit.error || "git worktree remove failed.", at: hit.at ?? 0 };
};

// A removal that came back with a reason stays on its row until the next
// attempt (or until the checkout is gone), so the person can read it without
// chasing a toast. The worktrees dialog is its own mod and writes the same key.
export const setRemovalFailure = (path, machine, error) => {
  if (!path) return;
  const all = shared("worktree.removalFailed");
  const next = all && typeof all === "object" ? { ...all } : {};
  next[`${machine ?? ""}\u0000${tidyPath(path)}`] = { error: String(error ?? ""), at: Date.now() };
  setShared("worktree.removalFailed", next);
};

export const clearRemovalFailure = (path, machine) => {
  if (!path) return;
  const all = shared("worktree.removalFailed");
  if (!all || typeof all !== "object") return;
  const key = `${machine ?? ""}\u0000${tidyPath(path)}`;
  if (!(key in all)) return;
  const next = { ...all };
  delete next[key];
  setShared("worktree.removalFailed", next);
};

// The space already standing in a folder — the same place, not one of its
// subfolders. A pin is a place, so this is what says "there is a space here".
// Only the live place counts: a space made in the folder and used somewhere
// else is somewhere else, and claiming it for a pin would turn the pin into
// that other place (the "reel" pin showing a `~` space's row and opening it).
export function spaceAt(folder, on, all = spaces(), ps = panes()) {
  const f = norm(folder);
  if (!f) return null;
  return all.find((s) => (s.machine ?? null) === (on ?? null)
    && norm(place(s, ps) ?? "") === f) ?? null;
}

// The git read a space stands for: where it is now, never the folder it was
// made in. A space made in `reel` and used at `~` is at `~`: giving it reel's
// repo made its row read `~` beside a `reel`/`herdr-app` tail, two names for
// one place, and claimed checkouts it was no longer standing in. A worktree's
// sticky record keeps its own repo across a `cd`; the scan does not need to
// re-read the made folder to keep it a checkout.
export function spaceRead(s, git = workspace.git, ps = panes()) {
  if (!s) return null;
  const at = place(s, ps) ?? s.folder;
  const g = git?.[`${s.machine ?? ""}${SEP}${tidyPath(at ?? "")}`];
  if (!g?.repo) return null;
  return {
    key: g.repo,
    main: g.repo.split(SEP)[1] ?? "",
    root: g.root,
    branch: g.branch,
    linked: Boolean(g.linked),
  };
}

export async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

// Git answers the sidebar and the sheet both ask for, remembered for a few
// seconds. A second open of the sheet, or the sidebar's timer, must not start
// the same rev-parse again. A failed read is remembered only briefly, so a
// repo that was busy is tried again; a drop forgets an answer that a worktree
// add or remove has already made wrong. An in-flight read is shared, and a
// drop while it is running keeps its result from being stored afterwards.
const GIT_OK = 20000;
const GIT_MISS = 2000;
const repoCache = new Map();
const treeCache = new Map();

function remember(map, key, run) {
  const hit = map.get(key);
  if (hit?.pending) return hit.pending;
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.value);
  if (map.size > 128) {
    const now = Date.now();
    for (const [k, old] of map) if (!old.pending && now - old.at >= old.ttl) map.delete(k);
  }
  let pending;
  pending = Promise.resolve().then(run).then((value) => {
    if (map.get(key)?.pending === pending) map.set(key, { at: Date.now(), ttl: value == null ? GIT_MISS : GIT_OK, value });
    return value;
  }, (error) => {
    if (map.get(key)?.pending === pending) map.delete(key);
    throw error;
  });
  map.set(key, { at: 0, ttl: 0, value: undefined, pending });
  return pending;
}

// Forget cached git. A main checkout forgets just that repo; nothing forgets
// every repo, which is what a worktree add does before the path's repo is known.
export function dropGitCache(main) {
  if (!main) {
    repoCache.clear();
    treeCache.clear();
    return;
  }
  const m = tidyPath(main);
  for (const key of repoCache.keys()) {
    const hit = repoCache.get(key);
    if ((hit?.value?.main && tidyPath(hit.value.main) === m) || key.endsWith(`${SEP}${m}`)) repoCache.delete(key);
  }
  for (const key of treeCache.keys()) if (key.endsWith(`${SEP}${m}`)) treeCache.delete(key);
}

// The one picture both views draw. The sidebar writes it — that copy stays
// mounted, hidden or not — and the sheet reads it. Two private lists are how a
// checkout could hang under one space in the sidebar and under another, or be
// gone, in the sheet.
//
// `spacePins` is the sticky half: once git says a space stands in a worktree,
// the space stays that checkout's space even when its shell `cd`s into the main
// checkout, a subfolder, or somewhere with no repo at all. `order` is the
// per-repo worktree order the sidebar and the sheet both draw, kept apart from
// Herdr's global `spaces()` order. Both are persisted in shared state.
export const workspace = {
  git: {},
  gitAt: {},
  trees: {},
  treesAt: {},
  spacePins: {},
  order: {},
  checkoutById: new Map(),
  treesGen: 0,
  rev: 0,
  notedAt: 0,
  want: false,
  wantForce: false,
  hydrated: false,
  dirty: false,
  savedAt: 0,
  saved: "",
};

// The shared record every copy reads. One object, so the sheet's first frame
// (before the sidebar's next scan) already knows the repos, the checkouts and
// the worktree order — no git, no localStorage guess.
const STATE_KEY = "workspace.state";
const asObject = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

// Checkout paths git no longer has, as { path: at }. A view that starts while
// the sidebar is hidden has no scanner to refresh the checkout list: without
// this, a worktree deleted outside Herdr leaves a cached row whose folder is
// gone, so the removal dialog cannot even name its repo and the row is stuck.
const GONE_KEY = "workspace.gone";
export const goneCheckouts = () => {
  const all = shared(GONE_KEY);
  if (!all || typeof all !== "object") return new Set();
  const since = Date.now() - 15 * 60_000;
  const out = new Set();
  for (const [path, at] of Object.entries(all)) if ((at ?? 0) > since) out.add(tidyPath(path));
  return out;
};
const markGoneCheckouts = (paths) => {
  if (!paths.size) return;
  const all = shared(GONE_KEY);
  const next = all && typeof all === "object" ? { ...all } : {};
  for (const p of paths) next[p] = Date.now();
  setShared(GONE_KEY, next);
};
// A checkout made again at a path we marked gone takes its row back.
const clearGoneMarks = (paths) => {
  if (!paths.size) return;
  const all = shared(GONE_KEY);
  if (!all || typeof all !== "object") return;
  const next = { ...all };
  for (const p of paths) delete next[p];
  setShared(GONE_KEY, next);
};
const withoutGone = (list, gone) => Array.isArray(list) ? list.filter((c) => !gone.has(tidyPath(c?.path))) : list;

// A whole demo or temp repo can be deleted, not just one checkout in it. No git
// command can answer for a missing main folder, so a failed read alone looks the
// same as a busy repo; check the folder itself before trusting the cached list.
async function folderExists(folder, on) {
  if (!folder) return false;
  try {
    const r = await exec("sh", ["-c", 'test -d "$1"', "sh", folder], on ? { on } : {});
    return r.code === 0;
  } catch { return null; } // e.g. Windows without sh: let git decide
}

export function workspaceState() {
  return asObject(shared(STATE_KEY)) ?? {};
}

// Fill the in-memory picture from shared state once. The maps are mutated in
// place: the views bind to these objects by reference, and replacing one would
// leave a view reading last restart's picture.
export function hydrateWorkspace() {
  if (workspace.hydrated) return;
  workspace.hydrated = true;
  const state = workspaceState();
  const usable = (key) => typeof key === "string" && key.includes(SEP);
  const gone = goneCheckouts();
  const live = new Set(spaces().map((s) => s.id));
  // The agent folders are part of the shared picture too. Without this the
  // first frame only knows the terminals' own labels; the async session query
  // then publishes the map and moves agent rows under their worktrees after
  // the user already sees the list.
  const dirs = asObject(shared("workspace.agentDirs"));
  if (dirs) {
    const liveTerms = new Set((typeof terminals === "function" ? terminals() : []).map((t) => t?.address).filter(Boolean));
    for (const [address, dir] of Object.entries(dirs)) {
      if (typeof dir !== "string" || !dir) continue;
      if (liveTerms.size && !liveTerms.has(address)) continue;
      agentDirs.set(address, tidyPath(dir));
    }
  }
  for (const [key, value] of Object.entries(asObject(state.git) ?? {})) {
    if (!usable(key) || key in workspace.git) continue;
    if (value?.linked && gone.has(tidyPath(value.root))) continue;
    workspace.git[key] = value;
  }
  for (const [key, value] of Object.entries(asObject(state.trees) ?? {})) {
    if (!usable(key) || key in workspace.trees) continue;
    workspace.trees[key] = withoutGone(value, gone);
  }
  for (const [id, value] of Object.entries(asObject(state.spaces) ?? {})) {
    if (value?.isWorktree && gone.has(tidyPath(value.worktreePath)) && !live.has(id)) continue;
    workspace.spacePins[id] = value;
  }
  Object.assign(workspace.order, asObject(state.order) ?? {});
  workspace.rev = Math.max(workspace.rev ?? 0, Number(state.rev) || 0);
}

// Write the picture for the other copy (and for the next start). Debounced, and
// skipped when nothing changed: setShared repaints every mod, and a scan that
// found nothing new must not do that. `force` is for the moment a scan ends.
export function persistWorkspace(force = false) {
  const now = Date.now();
  if (!force && now - (workspace.savedAt ?? 0) < 1000) {
    workspace.dirty = true;
    return false;
  }
  workspace.savedAt = now;
  workspace.dirty = false;
  // Keys that crossed shared state under an older separator (or arrived from a
  // corrupt file) cannot be addressed any more. Drop them here as well, so one
  // stale entry cannot ride along forever.
  const clean = (map) => Object.fromEntries(Object.entries(map ?? {}).filter(([key]) => key.includes(SEP)));
  // A checkout pruned while no sidebar copy was running is gone from the shared
  // picture. A copy that hydrated before the prune must not write its old rows
  // back over it.
  const gone = goneCheckouts();
  const live = new Set(spaces().map((s) => s.id));
  const git = Object.fromEntries(Object.entries(clean(workspace.git))
    .filter(([, value]) => !(value?.linked && gone.has(tidyPath(value.root)))));
  const trees = Object.fromEntries(Object.entries(clean(workspace.trees))
    .map(([key, value]) => [key, withoutGone(value, gone)]));
  const pins = Object.fromEntries(Object.entries(workspace.spacePins ?? {})
    .filter(([id, value]) => !(value?.isWorktree && gone.has(tidyPath(value.worktreePath)) && !live.has(id))));
  // `at` is when the picture was written, not part of it. Keeping it out of the
  // comparison matters: with it in, every scan looked like a change, so an idle
  // window rewrote shared state (and repainted every mod) once per scan.
  const state = {
    rev: workspace.rev ?? 0,
    git,
    trees,
    spaces: pins,
    order: workspace.order,
  };
  const json = JSON.stringify(state);
  // The file can hold a picture this copy never had: a space record written by
  // another copy, a key from an older build, or an edit between restarts.
  // Compare with what is actually there, not only with the last write, so a
  // ghost (a removed worktree's record) is corrected instead of riding along
  // until a reload.
  const raw = workspaceState();
  const rawState = {
    rev: workspace.rev ?? 0,
    git: Object.fromEntries(Object.entries(clean(asObject(raw.git)))
      .filter(([, value]) => !(value?.linked && gone.has(tidyPath(value.root))))),
    trees: Object.fromEntries(Object.entries(clean(asObject(raw.trees)))
      .map(([key, value]) => [key, withoutGone(value, gone)])),
    spaces: Object.fromEntries(Object.entries(asObject(raw.spaces) ?? {})
      .filter(([id, value]) => !(value?.isWorktree && gone.has(tidyPath(value.worktreePath)) && !live.has(id)))),
    order: asObject(raw.order) ?? {},
  };
  const stale = JSON.stringify(rawState) !== json
    || ["git", "trees"].some((name) =>
      Object.keys(asObject(raw[name]) ?? {}).some((key) => !key.includes(SEP)))
    || Object.keys(asObject(raw.order) ?? {}).some((key) => !key.includes(SEP));
  if (json === workspace.saved && !stale) return false;
  workspace.saved = json;
  setShared(STATE_KEY, { ...state, at: now });
  return true;
}

// Checkouts removed by another agent or a terminal (`git worktree remove`)
// while no sidebar copy is mounted: nothing runs refreshTrees, so the shared
// list keeps a row for a folder that is gone. The removal dialog cannot name a
// repo for that folder, which is how the row becomes impossible to remove.
// Both views start here, so opening the sheet cleans the picture too.
let pruning = false;
export async function pruneStaleCheckouts() {
  if (pruning) return;
  pruning = true;
  try {
    const state = workspaceState();
    const trees = asObject(state.trees);
    if (!trees) return;
    const gone = new Set();
    const goneRepos = new Set();
    const seenPaths = new Set();
    const next = {};
    for (const [key, list] of Object.entries(trees)) {
      if (!Array.isArray(list)) { next[key] = list; continue; }
      const at = key.indexOf(SEP);
      const on = at >= 0 ? (key.slice(0, at) || null) : null;
      const main = at >= 0 ? key.slice(at + 1) : "";
      const exists = await folderExists(main, on);
      if (exists === false) {
        // The repo itself is gone: every checkout it had went with it.
        goneRepos.add(key);
        next[key] = [];
        for (const c of list) gone.add(tidyPath(c?.path));
        continue;
      }
      // A failed read keeps the list, the same rule the sidebar's scan uses.
      let fresh = null;
      if (main) {
        try { fresh = await readCheckouts({ main }, on); } catch { fresh = null; }
      }
      if (fresh == null) { next[key] = list; continue; }
      const live = new Set(fresh.map((c) => tidyPath(c.path)));
      for (const p of live) seenPaths.add(p);
      next[key] = list.filter((c) => live.has(tidyPath(c?.path)));
      for (const c of list) if (!live.has(tidyPath(c?.path))) gone.add(tidyPath(c?.path));
    }
    // A path git lists again (a new worktree at the same place) gets its row back.
    const marked = goneCheckouts();
    const back = new Set([...marked].filter((p) => seenPaths.has(p)));
    clearGoneMarks(back);
    for (const p of back) gone.delete(p);
    if (!gone.size && !back.size) return;
    markGoneCheckouts(gone);
    for (const [key, list] of Object.entries(next)) workspace.trees[key] = list;
    for (const [key, value] of Object.entries(workspace.git ?? {})) {
      if ((value?.linked && gone.has(tidyPath(value.root))) || goneRepos.has(value?.repo)) delete workspace.git[key];
    }
    const liveIds = new Set(spaces().map((s) => s.id));
    for (const [id, value] of Object.entries(workspace.spacePins ?? {})) {
      if (!liveIds.has(id) && value?.isWorktree && gone.has(tidyPath(value.worktreePath))) delete workspace.spacePins[id];
    }
    // A cached answer from before the checkout went must not put it back.
    dropGitCache();
    persistWorkspace(true);
  } finally { pruning = false; }
}

// A space's sticky record: { groupKey, main, worktreePath, root, branch,
// isWorktree }. `groupKey` is `<machine>\0<git-common-dir's repo>`: the canonical
// identity of a repository, so a worktree always binds to its parent no matter
// where its folder lives. The record outlives a `cd`, a restart and a re-scan.
export function spaceRecord(s) {
  return asObject(workspace.spacePins?.[s?.id]) ?? null;
}

export function noteSpaceRecord(s, next) {
  if (!s?.id) return false;
  const prev = workspace.spacePins[s.id];
  if (!next) {
    if (!prev) return false;
    delete workspace.spacePins[s.id];
    workspace.dirty = true;
    return true;
  }
  const same = prev && prev.groupKey === next.groupKey
    && tidyPath(prev.worktreePath ?? "") === tidyPath(next.worktreePath ?? "")
    && prev.isWorktree === next.isWorktree;
  if (same) {
    // Same checkout: keep the object, refresh the branch. A `cd` out of the
    // checkout does not rewrite which checkout the space is.
    if (prev.branch !== next.branch) { prev.branch = next.branch; workspace.dirty = true; }
    return false;
  }
  workspace.spacePins[s.id] = next;
  workspace.dirty = true;
  return true;
}

// Fold one git read into a space's sticky record. `read` is the scanner's
// answer for the space's primary pane: { key, main, root, branch, linked } or
// null (not a repository, or asleep).
//
// A linked read of a worktree always wins. A main-checkout read of the SAME repo
// is a shell that `cd`ed out of its worktree: the space is still that checkout's,
// so the pinned path and branch stay — but only when the space really belongs
// there (it was made in the checkout, or is standing in it). A space made in the
// main checkout whose agent moved away and back, or whose label went away, is a
// main place again: keeping the old checkout would strip the repo of the space
// its worktrees hang under and orphan every row in the tree.
//
// A pinned space is the exception, because a pin is the promise that the place
// stays where it was pinned. Its worktree record is held wherever its shell
// wanders — another checkout of the same repo is followed, anything else keeps
// the checkout it was pinned in. Without that, a `cd` into the main checkout or
// a subfolder demoted the pinned place, and the worktrees it held fell out of
// the Pinned row.
export function pinSpace(s, read, ps = panes()) {
  if (!s?.id) return false;
  const prev = spaceRecord(s);
  if (!read) return false;
  const at = norm(place(s, ps) ?? s.folder ?? "");
  const madeInMain = Boolean(s.folder) && inside(norm(s.folder), norm(read.main ?? ""));
  const movedOn = read.linked && !inside(at, norm(prev?.worktreePath ?? ""));
  // A pinned worktree is the place the pin keeps. A linked read of its own repo
  // is the checkout its shell stands in, so it is followed; every other read
  // (the main checkout, a subfolder, another repo, no repo at all) leaves the
  // record alone. Only a pin is this sticky: an unpinned space follows its shell.
  if (prev?.isWorktree && prev.worktreePath) {
    if (read.linked && read.key === prev.groupKey) {
      return noteSpaceRecord(s, {
        groupKey: read.key, main: read.main, worktreePath: tidyPath(read.root),
        root: tidyPath(read.root), branch: read.branch, isWorktree: true,
      });
    }
    if (isPinned(s)) {
      const here = read.key === prev.groupKey && tidyPath(read.root) === tidyPath(prev.worktreePath);
      return noteSpaceRecord(s, { ...prev, branch: here ? read.branch : prev.branch });
    }
  }
  // A shell in the repo's main checkout whose agent works in one of its
  // checkouts has not left a worktree behind: the place stays at the repo and
  // the checkout is where the agent is drawn. Holding the worktree here is what
  // made the space vanish and left only the checkout on screen.
  const mine = new Set();
  const byTab = new Map((ps ?? []).map((p) => [p.tab, p.terminal]));
  for (const tab of s.tabs ?? []) if (byTab.get(tab.id)) mine.add(byTab.get(tab.id));
  const atMain = !read.linked && tidyPath(read.root) === tidyPath(read.main);
  const folders = agentFolders();
  const agentInCheckout = atMain && [...mine].some((addr) => {
    const dir = tidyPath(folders.get(addr) ?? "");
    if (!dir) return false;
    const c = listedCheckouts().find((w) => !w.main && tidyPath(w.path) === dir);
    return Boolean(c) && `${c.on ?? ""}${SEP}${tidyPath(c.repoMain ?? "")}` === read.key;
  });
  const held = prev?.worktreePath && !madeInMain && !movedOn && !agentInCheckout;
  if (prev?.isWorktree && prev.groupKey === read.key && held) {
    const branch = tidyPath(read.root) === tidyPath(prev.worktreePath ?? "") ? read.branch : prev.branch;
    return noteSpaceRecord(s, {
      groupKey: prev.groupKey, main: prev.main, worktreePath: prev.worktreePath,
      root: prev.root, branch, isWorktree: true,
    });
  }
  return noteSpaceRecord(s, {
    groupKey: read.key,
    main: read.main,
    worktreePath: read.linked ? tidyPath(read.root) : null,
    root: tidyPath(read.root),
    branch: read.branch,
    isWorktree: Boolean(read.linked),
  });
}

// Worktrees of one repo, in the order the person put them in. The paths not
// named yet keep the order they arrived in, after the named ones: a new
// checkout appears at the end, where `git worktree list` puts it.
export function orderOf(groupKey) {
  const list = workspace.order?.[groupKey];
  return Array.isArray(list) ? list.map(tidyPath).filter(Boolean) : [];
}

// The checkout shape the views draw, from the sticky record. Null before the
// first scan; the views then fall back to their in-memory git answer.
export function checkoutRecordOf(s) {
  const rec = spaceRecord(s);
  if (!rec) return null;
  return {
    main: rec.main ?? null,
    root: rec.worktreePath ?? rec.root ?? null,
    linked: Boolean(rec.isWorktree),
    branch: rec.branch ?? null,
  };
}

// A space's repo identity (`<machine>\0<main checkout>`), from its record or
// from the git summary of where it is now.
export function groupKeyOf(s, ps) {
  const rec = spaceRecord(s);
  if (rec?.groupKey) return rec.groupKey;
  const at = ps ? place(s, ps) : place(s);
  const key = `${s?.machine ?? ""}${SEP}${tidyPath(at ?? s?.folder ?? "")}`;
  return workspace.git?.[key]?.repo ?? null;
}

// Every worktree of one repo, opened as a space or not: what a repo group's
// worktree rows are, in the order they belong in. `checkoutList` is
// listedCheckouts() once per paint.
export function worktreeSiblings(groupKey, all, checkoutList) {
  const out = [];
  for (const s of all ?? []) {
    const rec = spaceRecord(s);
    if (!rec?.isWorktree || rec.groupKey !== groupKey || !rec.worktreePath) continue;
    out.push({ path: rec.worktreePath, space: s });
  }
  for (const c of checkoutList ?? []) {
    if (`${c.on ?? ""}${SEP}${tidyPath(c.repoMain ?? "")}` !== groupKey) continue;
    if (out.some((x) => tidyPath(x.path) === tidyPath(c.path))) continue;
    out.push({ path: c.path, checkout: c });
  }
  return orderedPaths(groupKey, out, (x) => x.path);
}

export function orderedPaths(groupKey, rows, pathOf) {
  const order = orderOf(groupKey);
  if (!order.length || rows.length < 2) return rows;
  const rank = new Map(order.map((p, i) => [p, i]));
  return rows
    .map((row, i) => ({ row, i, rank: rank.get(tidyPath(pathOf(row))) }))
    .sort((a, b) => (a.rank == null ? 1 : 0) - (b.rank == null ? 1 : 0)
      || (a.rank == null ? a.i - b.i : a.rank - b.rank))
    .map(({ row }) => row);
}

// Put `path` at `targetPath`'s place in the drawn order. Used for worktrees,
// which Herdr does not reorder (`space.move` is about spaces, not checkouts):
// the answer is a persisted array per repo, never a shuffle of `spaces()`.
export function movePathWithin(groupKey, paths, path, targetPath, dir = 0) {
  if (!groupKey || !path) return null;
  const p = tidyPath(path);
  const t = tidyPath(targetPath);
  const list = paths.map(tidyPath).filter((x) => x !== p);
  const at = list.indexOf(t);
  if (at < 0 || p === t) return null;
  list.splice(at + (dir > 0 ? 1 : 0), 0, p);
  workspace.order[groupKey] = list;
  workspace.dirty = true;
  return list;
}

// Which index `space.move` wants for a row dropped on `target`: a position
// inside that space's own machine block, 1-based. The sidebar and the sheet
// draw filtered, grouped and nested rows; the raw `spaces()` index is not what
// the drop means, and a cross-machine drop is not a move at all.
export function machineIndexOf(all, machine, id) {
  const list = (all ?? []).filter((s) => (s.machine ?? null) === (machine ?? null));
  const at = list.findIndex((s) => s.id === id);
  return at < 0 ? null : at + 1;
}

let gitAsk = null;

// The sidebar registers the one scanner. The sheet asks it to read, instead of
// starting a second git walk that can finish last and disagree.
export function onGitRefresh(fn) { gitAsk = fn; }

export function askGit(force = false) {
  workspace.want = true;
  if (force) workspace.wantForce = true;
  gitAsk?.();
}

// What the sheet asked for, once. Cleared here so a scan does not see its own
// request and start another.
export function takeGitAsk() {
  const force = Boolean(workspace.wantForce);
  const live = Boolean(workspace.want);
  workspace.want = false;
  workspace.wantForce = false;
  return { force, live };
}

// The sheet repaints when this moves. It reads the revision while it draws, and
// a bump that did not change the value would redraw forever.
export function touchWorkspace() {
  const next = (workspace.rev ?? 0) + 1;
  workspace.rev = next;
  if (shared("workspace.rev") !== next) setShared("workspace.rev", next);
}

// A checkout the dialog just made, in the list both views draw this frame. The
// git scan that follows replaces the guess. The same timestamp is one add: the
// sidebar and the sheet both see it, and the second must not bump the scan
// generation again.
export function noteCheckout(path, at, on = null) {
  if (at && workspace.notedAt === at) return false;
  const clean = tidyPath(path);
  // <root>/<repo>/<branch>: the root is the person's `worktrees.directory`, so
  // the layout of the path below it is all this may assume.
  const parts = clean.split("/").filter(Boolean);
  const branch = parts.pop();
  const repo = parts.pop();
  if (!repo || !branch) return false;
  if (at) workspace.notedAt = at;
  let known = false;
  for (const key of Object.keys(workspace.trees)) {
    const [keyOn, main = ""] = key.split(SEP);
    // A checkout made here belongs to this machine's repo, never to a repo on
    // another machine that happens to share its folder name.
    if ((keyOn || null) !== (on ?? null)) continue;
    if (base(main) !== repo) continue;
    known = true;
    dropGitCache(main);
    const list = Array.isArray(workspace.trees[key]) ? workspace.trees[key] : [];
    if (!list.some((c) => tidyPath(c.path) === clean)) {
      workspace.trees[key] = [...list, { path: clean, branch, main: false }];
    }
    delete workspace.treesAt[key];
  }
  // The repo is not cached yet. Drop every checkout list so the scan that
  // follows cannot treat a stale one as fresh.
  if (!known) {
    dropGitCache();
    for (const key of Object.keys(workspace.treesAt)) delete workspace.treesAt[key];
  }
  workspace.treesGen = (workspace.treesGen ?? 0) + 1;
  touchWorkspace();
  return true;
}

// Every checkout the sidebar has read, in the shape the shared tree takes.
// Both views build their forest from this, so neither keeps a second list.
export function listedCheckouts() {
  const out = [];
  for (const [key, list] of Object.entries(workspace.trees)) {
    if (!Array.isArray(list)) continue;
    const at = key.indexOf(SEP);
    const on = key.slice(0, at) || null;
    const repoMain = key.slice(at + 1);
    for (const c of list) out.push({ path: c.path, branch: c.branch, main: false, on, repoMain });
  }
  return out;
}

// The checkouts the picture already lists, by the place a space would stand in.
// A space living in one of them *is* that checkout before git has answered for
// its folder: a scan that is behind, or a checkout made outside
// `<home>/worktrees/<repo>/`, otherwise read as a place of its own while this
// very list already drew its row under the repo — the same worktree twice.
// One map per paint; the list is the sidebar's, so both views agree.
export function knownCheckouts() {
  return frameCache("checkouts.byPath", () => {
    const map = new Map();
    for (const c of listedCheckouts()) {
      if (c.main) continue;
      map.set(`${c.on ?? ""}${SEP}${tidyPath(c.path)}`, c);
    }
    return map;
  });
}

// The listed checkout a space stands in, from the folders it may be at: where it
// is now and where it was made. `null` leaves the answer to git and the path
// guess, exactly as before.
export function knownCheckoutAt(on, folders) {
  const map = knownCheckouts();
  for (const folder of folders ?? []) {
    if (!folder) continue;
    const hit = map.get(`${on ?? ""}${SEP}${tidyPath(folder)}`);
    if (hit) return hit;
  }
  return null;
}

// A space's listed checkout, when its own view has no pane snapshot.
export function knownCheckoutFor(s, ps) {
  if (!s) return null;
  const at = ps ? place(s, ps) : place(s);
  return knownCheckoutAt(s.machine ?? null, [at, s.folder]);
}

// The repo a folder belongs to: main checkout, name, and whether this is a linked worktree.
export async function repoOf(folder, on) {
  const key = `${on ?? ""}${SEP}${tidyPath(folder)}`;
  return remember(repoCache, key, async () => {
    const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
    const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
    if (!top.ok || !common.ok) return null;
    const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
    return { top: top.out, main, name: main.split("/").pop(), linked: main !== top.out };
  });
}

// Every checkout of a repo, the main one first, then most recently committed.
// The sidebar and the sheet both read the same git answer through this.
async function readCheckouts(repo, on) {
  const list = await git(repo.main, ["worktree", "list", "--porcelain"], on);
  // null, not []: a failed read must not look like a repo with no checkouts,
  // or the sidebar would wipe the list it already drew.
  if (!list.ok) return null;
  const refs = await git(repo.main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"], on);
  const when = new Map(refs.out.split("\n").filter(Boolean).map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) || 0]));
  const out = [];
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, main: out.length === 0, at: branch ? (when.get(branch) ?? 0) : 0 });
  }
  return out.sort((a, b) => b.main - a.main || b.at - a.at);
}

export async function checkouts(repo, on) {
  const key = `${on ?? ""}${SEP}${tidyPath(repo?.main ?? "")}`;
  return remember(treeCache, key, () => readCheckouts(repo, on));
}

export const norm = (p) => (p ?? "").replace(/\\/g, "/");
export const tidyPath = (p) => norm(p).replace(/\/+$/, "");
export const base = (p) => norm(p).replace(/\/+$/, "").split("/").pop() ?? "";

// A pin with no live space opens a new space in its folder, and Herdr names a
// space after the folder it starts in. So a pin row must read the name the click
// will give it, never the name the space had while it was open somewhere else:
// "reel" opening as "herdr-app" is a row that lied. A pin somebody named keeps
// that name, because opening it asks for the name too.
export const pinLabel = (p) => (p?.named && p.name ? p.name : base(p?.folder));
export const inside = (p, dir) => p === dir || p.startsWith(dir.replace(/\/+$/, "") + "/");

// The colour a saved space keeps while it has no terminals: from its folder,
// so the same pin reads the same across restarts.
export function folderColor(folder) {
  let h = 0;
  for (const ch of norm(folder)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

// Herdr keeps linked checkouts at <home>/worktrees/<repo>/<branch>, so a space
// standing there is a worktree even before git has answered for it. The sidebar
// and the sheet read the same path, so neither can call it a space of its own.
export const inWorktrees = (folder) => /(?:^|\/)worktrees?\/[^/]+\/[^/]+\/?$/.test(norm(folder ?? ""));

// Pinned spaces: the id is what a pin belongs to, the folder is what lets it
// still open a shell once its space is gone. A pin is never dropped for missing
// a field (that would lose it on the next write): an id alone is enough.
export function pinnedList() {
  const list = shared("spaces.pinned");
  return Array.isArray(list) ? list.filter((p) => p && (p.id || p.folder)) : [];
}

// The repo a pin names, as a group key (`<machine>\0<main checkout>`): the
// record taken when it was pinned, else the scan's answer for its folder, else
// the folder itself is the main checkout. A pin is a place, and its repo is
// what its checkouts hang under while the space is gone.
export function pinnedRepo(p, git = workspace.git) {
  if (!p) return null;
  if (p.repo) return p.repo;
  if (!p.folder) return null;
  const key = `${p.machine ?? ""}${SEP}${tidyPath(p.folder)}`;
  return git?.[key]?.repo ?? key;
}

// Every pin in its own slot: one row per pin, in the order the pins were made,
// which is the order the Pinned section draws. A place whose space is gone keeps
// its line, and the space the place opens takes that line back. `s` is the live
// space, or null for a place with nothing in it right now.
export function pinRows(all = spaces()) {
  const live = new Map(all.map((s) => [s.id, s]));
  // Pins saved before pins had ids name their place by folder, never a space.
  // Only the live place counts; a space made there and used elsewhere is not
  // the place, and handing it the pin would move the pin out of its folder.
  // Two spaces in one folder are two places, so such a pin cannot say which one
  // it means and stays a place row of its own.
  const at = (p) => {
    const hits = all.filter((s) => (s.machine ?? null) === (p.machine ?? null)
      && norm(place(s) ?? "") === norm(p.folder));
    return hits.length === 1 ? hits[0] : null;
  };
  return pinnedList().map((p) => ({ p, s: (p.id ? (live.get(p.id) ?? null) : at(p)) }));
}

// The live space a pin's row opens: its space by id, but only while that space
// still stands at the place the pin names. A space that moved into a worktree is
// the checkout row under its repo, not the pin's place — the pin keeps the
// folder it was made for (the repo's main checkout), so its row opens a shell
// there. A pin made in the checkout itself names that path, so its worktree
// space is still the place, and it follows a move into another checkout.
export function pinPlace(p, all = spaces(), isWorktree = () => false) {
  const own = p?.id ? all.find((s) => s.id === p.id) : null;
  if (!own) return null;
  const folder = norm(p?.folder ?? "");
  if (!folder) return own;
  const rec = spaceRecord(own);
  if (!(rec?.isWorktree || isWorktree(own))) return own;
  // A folder inside the repo's main checkout is that repo's place, even after
  // its space moved into a branch; a pin made outside it names the checkout.
  return rec?.main && inside(folder, norm(rec.main)) ? null : own;
}

// What both headers count: places to work, never agents and never a checkout
// hung under its repo. A pin is a place whether or not its space is open: its
// row stays, and a click starts a shell in the folder, so a pinned place whose
// shell exited must not take a number off the count while its row is still
// there. A pinned worktree is still a checkout drawn under its repo, so it
// counts only in the Pinned ribbon. `pins` is `shownPins(all)`; `isWorktree`
// is the view's own test, so a worktree space is never counted twice.
export function placeCount(all = [], pins = [], isWorktree = () => false) {
  const live = (all ?? []).filter((s) => !isWorktree(s)).length;
  const waiting = (pins ?? []).filter((row) => !row?.s).length;
  return live + waiting;
}

// The group a reorder stays inside: the Pinned ribbon, or one status section.
// The ribbon has its own order (the pin list), and a status section is regrouped
// on every status tick, so a row moved across either line would not stay where
// it was put. `pinned` is the row's own section, never a guess from the space.
export const placeGroup = (s, pinned = false) => (pinned ? "pinned" : String(RANK[s?.status ?? "idle"] ?? RANK.idle));

// One group's places, in the order that group draws them: a pinned place in the
// order the pins were made, a status section in the app's order inside it.
// Agents, worktrees and unopened checkouts are not places here.
export function groupPlaces(all, pins, group, machine = null, isWorktree = () => false) {
  const mine = (all ?? []).filter((s) => (s.machine ?? null) === (machine ?? null) && !isWorktree(s));
  const pinnedLive = new Set((pins ?? []).filter(({ s }) => s).map(({ s }) => s.id));
  if (group === "pinned") {
    const live = new Set(mine.map((s) => s.id));
    return (pins ?? []).filter(({ p, s }) => (p.machine ?? null) === (machine ?? null) && s && live.has(s.id))
      .map(({ s }) => s);
  }
  return mine.filter((s) => !pinnedLive.has(s.id) && placeGroup(s) === group);
}

// The slots the Pinned ribbon draws: one row per pin — a live place, or a place
// whose space has exited — minus a pinned worktree, which is drawn under its
// repo instead. A step goes through these slots, so one press always moves a row
// by one: stepping through the live places only skipped the empty row and made
// the press after it jump two rows at once.
export function ribbonPins(pins, isWorktree = () => false) {
  return (pins ?? []).filter(({ s }) => !s || !isWorktree(s));
}

// A pinned space is never closed. The same rule, spelled the same way, in the
// sidebar, the dialogs and here: a pin names its space by id, or — pins saved
// before ids — by the place it was pinned at.
export const isPinned = (s) => Boolean(s?.id) && pinnedList().some((p) => (p.id
  ? p.id === s.id
  : (p.machine ?? null) === (s.machine ?? null) && norm(place(s) ?? s.folder ?? "") === norm(p.folder)
    && (typeof spaces !== "function" || spaces().filter((x) => (x.machine ?? null) === (p.machine ?? null)
      && norm(place(x) ?? x.folder ?? "") === norm(p.folder)).length === 1)));

// Every pin write goes through here, and a shrinking list is said out loud: a
// pin that vanishes without a line in the log came from another mod.
export function writePins(next, why) {
  const before = pinnedList();
  if (next.length < before.length) console.log(`pins ${before.length} -> ${next.length} (${why})`);
  setShared("spaces.pinned", next);
}
export const pinKey = (folder, on) => `${on ?? ""}\u0000${norm(folder ?? "")}`;
// Two reads of the same pin are two objects, so a pin is matched by its id, else
// by the folder and machine it was saved with.
export const samePin = (a, b) => (a?.id && b?.id
  ? a.id === b.id
  : a?.id === b?.id && pinKey(a?.folder, a?.machine) === pinKey(b?.folder, b?.machine));

// The space already showing a checkout, if any. The space's live place is asked
// first, then the folder it was made in: a shell that cd'd out of its worktree is
// still the space standing in it, and opening the checkout again must go there
// rather than start a duplicate.
export function openSpaceFor(path, on, all = spaces(), ps = panes()) {
  const target = norm(path);
  return all.find((s) => (s.machine ?? null) === (on ?? null)
    && (inside(norm(place(s, ps)), target) || inside(norm(s.folder), target)));
}

// The terminal a place already has on its own branch: a pane in one of the
// space's tabs that is standing inside the place's checkout. An agent's session
// is never it — Enter on an agent row focuses that agent, and opening a place
// must not hijack a session — so a space whose only terminals are agents still
// starts a shell. A plain shell wins over a tab running an editor or a server,
// and the tab the space already shows wins over another tab; any other terminal
// on the branch is still gone to rather than duplicated.
export function shellInSpace(s, folder, all = panes()) {
  const dir = tidyPath(folder ?? "");
  if (!s?.id || !dir) return null;
  const tabs = new Map((s.tabs ?? []).map((t) => [t?.id, Boolean(t?.active)]));
  const here = (all ?? []).filter((p) => p?.terminal && p?.pane && tabs.has(p.tab)
    && p.cwd && inside(tidyPath(p.cwd), dir)
    && !p.app && !p.program?.agent && p.status == null);
  const isShell = (p) => Boolean(p.program?.shell || p.program?.key === "shell");
  const shown = here.filter((p) => tabs.get(p.tab));
  return shown.find(isShell) ?? here.find(isShell) ?? shown[0] ?? here[0] ?? null;
}

// Where a new space should start when the focused place is a worktree. A space
// is a place; a worktree is a checkout under its repo, and a second space in
// that checkout is drawn as another worktree row instead of a place. So the new
// space starts in the repo's main checkout. A shell that has cd'd out of the
// checkout keeps Herdr's own default — the folder it is in now — because that is
// the place the person moved to. Null means "leave the default".
export function newSpaceFolder(all = spaces(), ps = panes()) {
  const active = (all ?? []).find((s) => s.active);
  if (!active) return null;
  const rec = spaceRecord(active);
  const panesNow = ps ?? [];
  const at = panesNow.find((p) => p.focused && p.cwd)?.cwd ?? place(active, panesNow);
  if (rec?.isWorktree && rec.main) {
    const root = rec.worktreePath ?? rec.root ?? null;
    if (!root) return null;
    if (!at || !inside(norm(at), norm(root))) return null;
    return { folder: rec.main, machine: active.machine ?? null };
  }
  return null;
}

// What a frame's tree depends on. Both views skip rebuilding it while this stays
// put: an agent changing status, or a character typed into the sheet, does not
// move a checkout. `all` is the space list already in hand, so this does not
// ask the host for another copy.
export function pictureKey(ps, all) {
  const list = all ?? frameCache("spaces", spaces);
  let gone = "";
  for (const r of removingList()) gone += `${r.machine ?? ""}\u0000${tidyPath(r.path)}\u0001`;
  const owner = shared("worktree.owner");
  const own = owner && Date.now() - (owner.at ?? 0) < 2 * 60000 ? (owner.space ?? "") : "";
  let body = `${workspace.rev ?? 0}\u0000${gone}\u0000${own}\u0000`;
  for (const s of list) {
    const at = ps ? place(s, ps) : place(s);
    body += `${s.id}\u0002${s.machine ?? ""}\u0002${s.folder ?? ""}\u0002${at ?? ""}\u0001`;
  }
  return body;
}

// Where every checkout hangs: the one tree both views draw.
//
// A worktree space *is* a checkout, so it is drawn under the space that holds its
// repo, never as a space of its own — and it stays one when its shell cds
// somewhere else. A checkout nobody has opened is drawn there too, so a repo's
// line reads the same before and after opening one.
//
// `gitOf(s)` is the view's git answer for a space ({main, root, linked, branch});
// `trees` every checkout it can see ({path, branch, main, on, repoMain}).
export function worktreeTree(all, gitOf, trees, ps) {
  const keyOf = (t) => `${t.on ?? ""}\u0000${t.path}`;
  const onOf = (s) => s.machine ?? null;
  // One pane snapshot for the whole tree. `place` copies the pane list out of
  // the host when no snapshot is passed, and this walks every space.
  const at = (s) => place(s, ps);
  // A space's checkout: a listed checkout it actually stands in first, then the
  // sticky record (a shell that `cd`ed out of its worktree is still that
  // checkout's space), then git's answer, then the path itself. The list has to
  // outrank a record that still calls the space a main place: an agent's session
  // folder can lag its shell, and that made a worktree read as an ordinary
  // space in both views — once under its repo and once in a priority group.
  const checkoutOf = (s) => {
    const rec = spaceRecord(s);
    // The list is where the row under the repo comes from, so a space standing
    // in a checkout must be that row, never a space beside it (a checkout
    // outside `<home>/worktrees/<repo>/` had no other way to be recognised).
    const known = knownCheckoutAt(onOf(s), [at(s), s.folder]);
    if (known) {
      return {
        main: known.repoMain ? norm(known.repoMain) : null,
        root: norm(known.path),
        linked: true,
        branch: known.branch ?? null,
      };
    }
    if (rec) {
      return {
        main: rec.main ? norm(rec.main) : null,
        root: rec.worktreePath ? norm(rec.worktreePath) : (rec.root ? norm(rec.root) : null),
        linked: Boolean(rec.isWorktree),
        branch: rec.branch ?? null,
      };
    }
    const g = gitOf(s);
    if (g?.main) {
      return { main: norm(g.main), root: g.root ? norm(g.root) : null, linked: Boolean(g.linked), branch: g.branch ?? null };
    }
    const path = [at(s), s.folder].map(norm)
      .find((p) => /(?:^|\/)worktrees?\/[^/]+\/[^/]+\/?$/.test(p)) ?? norm(at(s) ?? s.folder ?? "");
    const m = path.match(/(?:^|\/)worktrees?\/([^/]+)\/[^/]+\/?$/);
    return m ? { main: null, root: path, linked: true, branch: null, name: m[1] } : null;
  };
  const checkout = new Map(all.map((s) => [s.id, checkoutOf(s)]));
  const owner = shared("worktree.owner");
  const ownerId = owner && Date.now() - (owner.at ?? 0) < 2 * 60000 ? owner.space : null;
  const folderOf = (s) => at(s) ?? s.folder ?? "";
  // The space that holds a repo: the one a checkout was just made from, else the
  // one named like the repo, else its first space. Never another checkout.
  // Unopened checkouts of one repo share a holder; that lookup is remembered.
  // A worktree skips itself, so that case is not shared.
  const held = new Map();
  const holder = (main, name, on, skip) => {
    const memo = skip == null;
    const memoKey = memo ? `${on ?? ""}\u0000${main ?? ""}\u0000${name ?? ""}` : "";
    if (memo && held.has(memoKey)) return held.get(memoKey);
    const kin = all.filter((p) => p !== skip && (p.machine ?? null) === (on ?? null)
      && !checkout.get(p.id)?.linked
      && (main ? checkout.get(p.id)?.main === main : Boolean(name) && base(folderOf(p)) === name));
    const found = kin.find((p) => p.id === ownerId)
      ?? kin.find((p) => base(folderOf(p)) === (name ?? base(main ?? "")))
      ?? kin[0] ?? null;
    if (memo) held.set(memoKey, found);
    return found;
  };
  const worktrees = new Set();
  const parents = new Map();
  for (const s of all) {
    const c = checkout.get(s.id);
    if (!c?.linked) continue;
    const p = holder(c.main, c.main ? base(c.main) : c.name, onOf(s), s);
    // A checkout with no space holding its repo has nowhere to hang. Keep that
    // space in the places list instead of crashing on a missing parent or
    // hiding it in a stray Worktrees section.
    if (!p) continue;
    worktrees.add(s.id);
    parents.set(s.id, p.id);
  }
  // Which checkout paths are already spaces, so none is drawn twice.
  // Both views read this set instead of walking every space per checkout.
  const opened = new Set();
  for (const s of all) {
    const c = checkout.get(s.id);
    if (c?.linked && c.root) opened.add(`${onOf(s) ?? ""}\u0000${c.root.replace(/\/+$/, "")}`);
  }
  const checkoutParents = new Map();
  for (const t of trees) {
    if (t.main) continue;
    const key = keyOf(t);
    if (opened.has(`${t.on ?? ""}\u0000${norm(t.path).replace(/\/+$/, "")}`)) continue;
    const main = norm(t.repoMain ?? "");
    const p = holder(main, base(main), t.on ?? null, null);
    if (p) checkoutParents.set(key, p.id);
  }
  return { worktrees, parents, checkoutParents, keyOf, opened };
}

export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

// The one order every view draws places in: pinned places first, in the order
// they were pinned, then what needs you, then done, working and idle. The app's
// own order holds inside a group, so a reorder stays where it landed and a
// status tick only moves a place between groups. `pins` is `pinRows(all)`; an
// orphan pin has no place here. A worktree is a checkout, not a place: callers
// leave worktrees out and draw them under their repo.
export function orderedPlaces(all, pins = []) {
  const pinAt = new Map();
  for (const row of pins ?? []) {
    const id = row?.s?.id ?? row?.id;
    if (id && !pinAt.has(id)) pinAt.set(id, pinAt.size);
  }
  const at = new Map((all ?? []).map((s, i) => [s.id, i]));
  return [...(all ?? [])].sort((a, b) => {
    const ap = pinAt.get(a.id);
    const bp = pinAt.get(b.id);
    if (ap != null || bp != null) {
      if (ap == null) return 1;
      if (bp == null) return -1;
      if (ap !== bp) return ap - bp;
    }
    const ar = RANK[a.status ?? "idle"] ?? RANK.idle;
    const br = RANK[b.status ?? "idle"] ?? RANK.idle;
    return br - ar || (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0);
  });
}

// What both views inherit. Everything here is one rule with two callers: a pin,
// a removal, a worktree, a step, an action on the selected row.
export class Workspace extends View {
  // Called by both inits. The step state lives on the view, never at module
  // scope: two copies (the sidebar block and the open sheet) must not share one
  // held key.
  initShared(cx) {
    // The picture the other copy has already written: repos, checkouts, sticky
    // worktree records and their order. The sheet's first frame draws from it
    // without running git.
    hydrateWorkspace();
    // No sidebar copy means no scanner: clean checkouts deleted outside Herdr
    // here instead of leaving a row whose folder is gone and cannot be removed.
    if (cx) cx.spawn(async () => { await pruneStaleCheckouts(); });
    // One poller for both views: OpenCode's session folder changes on a move
    // without a terminal cwd change. The label from the TUI plugin wins when
    // present; this is the fallback for agents started before it existed.
    refreshAgentDirs(cx);
    if (cx && !agentDirTimer) {
      agentDirTimer = true;
      cx.timer.every(5000, (cx) => refreshAgentDirs(cx));
    }
    this.reorderHold = null;
    this.reorderId = null;
    this.reorderDir = 0;
    this.reorderSteps = 0;
    this.reorderStepAt = 0;
    this.reorderAim = null;
    this.reorderRaw = null;
    this.reorderRawAt = 0;
    this.reorderIds = null;
    this.reorderPins = null;
    this.reorderAfter = null;
    this.pathHold = null;
    this.pathDir = 0;
    this.pathGroup = null;
    this.pathNow = null;
    this.pathPaths = null;
    this.walkTick = null;
    this.worktreeSpaces ??= new Set();
    this.bindWorkspace();
    this.bindPins();
  }

  // Point this copy at the one picture. The removal job writes `this.trees`,
  // and that has to be the list the sheet draws.
  bindWorkspace() {
    this.git = workspace.git;
    this.gitAt = workspace.gitAt;
    this.trees = workspace.trees;
    this.treesAt = workspace.treesAt;
    this.spacePins = workspace.spacePins;
    this.order = workspace.order;
    this.checkoutById = workspace.checkoutById;
  }

  get treesGen() { return workspace.treesGen; }
  set treesGen(n) { workspace.treesGen = n; }

  async noteCreated(path, at, on = null) {
    if (at && workspace.notedAt === at) return false;
    const clean = tidyPath(path);
    try {
      const r = await exec("test", ["-d", clean], on ? { on } : undefined);
      if (r.code !== 0) {
        // Stale creation signal (checkout was removed or never materialised).
        // Clear it so it can't keep re-injecting a phantom worktree on restart.
        if (shared("worktree.createdAt") === at) {
          setShared("worktree.created", null);
          setShared("worktree.createdOn", null);
          setShared("worktree.createdAt", 0);
        }
        return false;
      }
    } catch {
      return false;
    }
    const noted = noteCheckout(path, at, on);
    if (noted && shared("worktree.createdAt") === at) {
      setShared("worktree.created", null);
      setShared("worktree.createdOn", null);
      setShared("worktree.createdAt", 0);
    }
    return noted;
  }

  noteTree() { touchWorkspace(); }

  // The pin of exactly this space, by its id: the menu, the refusal to close and
  // the pin toggle all ask about the space in hand. Two spaces can share a folder
  // and both be pinned, so the folder decides nothing here; `bindPins` is what
  // gives a place row's pin to the space a click opens there, by writing its id.
  spacePin(s) {
    if (!s) return null;
    return pinnedList().find((p) => p.id === s.id) ?? null;
  }

  // A pin names a place, and its space id is how it finds that place while the
  // space lives. When the space is gone, the pin waits as a place row: its own
  // row starts a new space there, and only that space takes the pin back. A
  // space another click or a shell made in the same folder is a different place,
  // even when the folder is where it was made — claiming it was how the reel pin
  // became the `~` space and opened from home. Pins saved before pins had ids are
  // given one once, and only to a space actually standing in their folder.
  bindPins(all = spaces()) {
    const list = pinnedList();
    const byId = new Map(all.map((s) => [s.id, s]));
    const held = new Set(list.filter((p) => p.id && byId.has(p.id)).map((p) => p.id));
    // The space a pin's own row just opened (see `openRow`). Fresh for a minute,
    // just long enough for the core to make the space and the next paint to see
    // it; folder and machine name the place, the id names the pin.
    const opening = shared("pin.opening");
    const fresh = opening && Date.now() - (opening.at ?? 0) < 60_000 ? opening : null;
    const openedFor = (p) => Boolean(fresh)
      && norm(fresh.folder ?? "") === norm(p.folder ?? "")
      && (fresh.machine ?? null) === (p.machine ?? null)
      && (fresh.id ? fresh.id === p.id : !p.id);
    // The one space this pin's place holds that no other pin has claimed.
    const released = new Set();
    const claim = (p) => {
      if (!p.folder) return null;
      if (p.id && !openedFor(p)) return null;
      const at = all.filter((s) => !held.has(s.id) && !released.has(s.id)
        && (s.machine ?? null) === (p.machine ?? null)
        && norm(place(s) ?? "") === norm(p.folder));
      return at.length === 1 ? at[0] : null;
    };
    let changed = false;
    let usedOpening = false;
    for (const p of list) {
      const bound = p.id ? byId.get(p.id) : null;
      const rec = bound ? spaceRecord(bound) : null;
      // A pin at a repo does not belong to a space that has left the place:
      // one that moved into a worktree is the checkout row under the repo, and
      // one that moved into another repo or folder is its own unpinned space
      // there. Let the pin go, so its row stands for the place it names and its
      // checkouts stay under that place, never under the moved space.
      const folder = norm(p.folder ?? "").replace(/\/+$/, "");
      const repo = norm(rec?.main ?? "").replace(/\/+$/, "");
      const pinRepo = folder ? pinnedRepo(p, this.git ?? {}) : null;
      const pinMain = norm(pinRepo ? (pinRepo.split(SEP)[1] ?? "") : "").replace(/\/+$/, "");
      // A folder inside a repo's main checkout is that repo's place. A pin
      // made inside a checkout names that checkout and stays put (see
      // pinSpace), so only a repo pin lets go when its space leaves.
      const repoPin = Boolean(folder && pinMain && inside(folder, pinMain));
      const movedToCheckout = Boolean(bound) && Boolean(rec?.isWorktree)
        && Boolean(repo) && (folder === repo || folder.startsWith(`${repo}/`));
      const leftPlace = Boolean(bound) && repoPin
        && !inside(norm(place(bound) ?? ""), pinMain);
      if (movedToCheckout || leftPlace) {
        p.id = null;
        released.add(bound.id);
        changed = true;
      }
      const here = (movedToCheckout || leftPlace) ? null : bound;
      // A pin taken before pins kept their repo learns it while the space is
      // still here, so its checkouts can stay listed when the space goes.
      if (here && !p.repo) {
        const gk = spaceRecord(here)?.groupKey;
        if (gk) { p.repo = gk; changed = true; }
      }
      // A rename belongs to the pinned place too: a space the person named is
      // the pin's name once it closes, and clearing the name goes back to the
      // folder. Without this a rename lived only while the space did.
      if (here?.named && (p.name !== here.name || !p.named)) {
        p.name = here.name;
        p.named = true;
        changed = true;
      } else if (here && !here.named && p.named) {
        p.named = false;
        changed = true;
      }
      if (here) continue;
      const opened = openedFor(p);
      const s = claim(p);
      if (!s) continue;
      held.add(s.id);
      p.id = s.id;
      p.name = p.name || s.name;
      changed = true;
      if (opened) usedOpening = true;
    }
    if (usedOpening || (opening && !fresh)) setShared("pin.opening", null);
    if (changed) writePins(list, "gave a pin the place it names");
  }

  // One pin, by id: pinning a space never touches another space in its folder,
  // and unpinning removes exactly that pin. Pins are compared by value, never by
  // object: every read of shared state is a fresh copy. Pins are a toggle.
  setPin(s) {
    if (!s) return;
    // Where the space is now, not the folder it was made in: a space created in
    // one place and used in another is named after the second, and reopening the
    // pin must land there too.
    const folder = place(s) ?? s.folder;
    if (!folder) return;
    const list = pinnedList();
    const mine = this.spacePin(s);
    writePins(mine
      ? list.filter((p) => !samePin(p, mine))
      : [...list, {
        id: s.id, folder, machine: s.machine ?? null, name: s.name, named: Boolean(s.named),
        // The repo and the colour belong to the place, not the space id: they are
        // what its checkouts hang under, and what its avatar wears, while the
        // space is gone.
        repo: spaceRecord(s)?.groupKey ?? groupKeyOf(s) ?? null,
        color: spaceColors()[s.id] ?? null,
      }],
      mine ? `unpinned ${s.name}` : `pinned ${s.name}`);
  }

  unpinPin(p) {
    if (!p) return;
    writePins(pinnedList().filter((x) => !samePin(x, p)), `unpinned the row ${p.name ?? p.folder ?? ""}`);
  }

  // The branch a row shows, when it says something the name does not: not the
  // name's own, not master/main, which nearly every space is on. Shared by the
  // sidebar and the sheet so a place reads the same way in both.
  gitTag(g, name) {
    const raw = g?.branch ?? "detached";
    const same = (a) => a.toLowerCase() === name.toLowerCase();
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    return branch ? { text: branch, kind: "branch" } : null;
  }

  // Git for a space, from where it stands now. A space made in one folder and
  // used in another is where the shell is, not where it was made: the made-in
  // folder must never lend its name, branch or ahead/behind to the row. A
  // worktree still keeps the checkout it was made in (until its sticky record
  // is written), and the record is the answer whenever it exists.
  spaceGit(s, ps) {
    const rec = checkoutRecordOf(s);
    if (rec) {
      const snap = ps ?? this.paneSnap;
      const at = snap ? place(s, snap) : place(s);
      const live = this.git?.[`${s?.machine ?? ""}${SEP}${tidyPath(at ?? "")}`] ?? null;
      const onCheckout = rec.root && tidyPath(at ?? "") === tidyPath(rec.root);
      return {
        ...(live ?? {}),
        name: rec.main ? base(rec.main) : (live?.name ?? base(rec.root ?? "")),
        branch: rec.branch,
        repo: rec.main ? `${s?.machine ?? ""}${SEP}${rec.main}` : (live?.repo ?? null),
        root: rec.root,
        linked: Boolean(rec.linked),
        ahead: onCheckout ? (live?.ahead ?? 0) : 0,
        behind: onCheckout ? (live?.behind ?? 0) : 0,
      };
    }
    const snap = ps ?? this.paneSnap;
    const at = snap ? place(s, snap) : place(s);
    const probe = (folder) => this.git?.[`${s?.machine ?? ""}${SEP}${tidyPath(folder ?? "")}`];
    const live = probe(at);
    const made = probe(s?.folder);
    if (live?.linked) return live;
    // A worktree space keeps the checkout it was made in until its record is
    // scanned, but a main checkout's read belongs to the place it was made in,
    // never to a space that has moved on to another folder.
    if (made?.linked && (!live || made.repo === live.repo)) return made;
    // git has not answered for this space yet: a checkout the picture already
    // lists is still the truth, and it carries the branch the row reads before
    // the scan. Only the folder where it stands counts here.
    const known = knownCheckoutAt(s?.machine ?? null, [at]);
    if (known) {
      return {
        name: base(known.repoMain ?? known.path),
        branch: known.branch ?? null,
        repo: known.repoMain ? `${s?.machine ?? ""}${SEP}${known.repoMain}` : null,
        root: known.path,
        linked: true,
        ahead: 0,
        behind: 0,
      };
    }
    if (live !== undefined) return live;
    // Herdr already carries the live checkout's branch; show it on the first
    // frame instead of waiting for the scanner to read the new folder.
    if (s?.branch) {
      return {
        name: base(at ?? s?.folder ?? ""),
        branch: s.branch,
        repo: null,
        root: at ?? s?.folder ?? null,
        linked: false,
        ahead: 0,
        behind: 0,
      };
    }
    return null;
  }

  // A worktree space whose checkout is gone. The sticky record still says
  // worktree, but the repo's checkout list (a successful read, made after this
  // process started) no longer holds its path: git has removed the checkout, so
  // the branch it was for is gone. The stale git summary for the deleted folder
  // says nothing either way — a failed read keeps it on purpose — which is why
  // the checkout list decides. A pin never keeps the row: a removed checkout is
  // not a place to show, pinned or not.
  removedWorktree(s) {
    const rec = spaceRecord(s);
    if (!rec?.isWorktree || !rec.worktreePath) return false;
    // A deleted repo cannot answer git, but the path it marked gone is proof.
    if (goneCheckouts().has(tidyPath(rec.worktreePath))) return true;
    const groupKey = rec.groupKey;
    if (!groupKey || !(groupKey in (this.trees ?? {}))) return false;
    // Only a this-session read can call a path gone. A hydrated list is as old
    // as the last start, and a failed read leaves the old list and no `treesAt`.
    if (!(this.treesAt?.[groupKey] > 0)) return false;
    const list = this.trees[groupKey];
    if (!Array.isArray(list)) return false;
    const root = tidyPath(rec.worktreePath);
    return !list.some((c) => tidyPath(c.path) === root);
  }

  // The ids of every live worktree space whose checkout has gone.
  removedWorktrees(all = spaces(), ps = null) {
    const out = new Set();
    for (const s of all) if (this.removedWorktree(s, ps)) out.add(s.id);
    return out;
  }

  // The checkout paths those spaces were made in, for a pin that outlives its
  // space: a removed worktree's pin row goes with the row.
  removedWorktreeRoots(all = spaces(), ps = null) {
    const out = new Set();
    for (const s of all) {
      const rec = spaceRecord(s);
      if (rec?.isWorktree && this.removedWorktree(s, ps)) out.add(tidyPath(rec.worktreePath));
    }
    return out;
  }

  // The pins to draw, minus a pin whose checkout was removed. `all` may already
  // have the removed spaces filtered out (the sheet's list); the sockets are
  // read from the raw spaces, so a pin keeps no line for a checkout that is gone.
  shownPins(all = spaces(), ps = null) {
    const raw = frameCache("spaces", spaces);
    const removed = this.removedWorktrees(raw, ps);
    const roots = this.removedWorktreeRoots(raw, ps);
    return pinRows(all).filter(({ p, s }) => !(s && removed.has(s.id))
      && !(p?.id && removed.has(p.id))
      && !roots.has(tidyPath(p?.folder ?? "")));
  }

  // The checkout a space stands in. The sticky record wins over every path
  // heuristic: it is what keeps a worktree a worktree after its shell `cd`s
  // out of it. The in-memory git answer is the fallback for the first frame, and
  // the listed checkout (the row already drawn under its repo) the frame after
  // a space is made, when git has not answered for its folder yet.
  checkoutRecord(s, ps) {
    const rec = checkoutRecordOf(s);
    if (rec) return rec;
    const g = this.gitCheckout(s, ps);
    if (g) return g;
    const known = knownCheckoutFor(s, ps ?? this.paneSnap);
    return known ? { main: known.repoMain ?? null, root: known.path, linked: true, branch: known.branch ?? null } : null;
  }

  // The git-only answer, used before the first scan and by the scanner. Only
  // the folder the space stands in now (plus the checkout a worktree space was
  // made in) can answer: a made-in main checkout belongs to another place once
  // the shell moves on.
  gitCheckout(s, ps) {
    if (!s) return null;
    const snap = ps ?? this.paneSnap;
    const at = snap ? place(s, snap) : place(s);
    const rec = (folder) => this.git?.[`${s.machine ?? ""}${SEP}${tidyPath(folder ?? "")}`] ?? null;
    const live = rec(at);
    const made = rec(s.folder);
    const g = live?.linked ? live
      : made?.linked && (!live || made.repo === live.repo) ? made
        : live;
    const source = g?.repo ? g : null;
    if (!source) return null;
    const main = source.repo.split(SEP)[1] ?? null;
    const root = source.root ?? null;
    const linked = Boolean(source.linked);
    const branch = source.branch ?? null;
    const prev = this.checkoutById?.get(s.id);
    if (prev && prev.main === main && prev.root === root && prev.linked === linked && prev.branch === branch) return prev;
    const known = { main, root, linked, branch };
    this.checkoutById?.set(s.id, known);
    return known;
  }

  // A worktree space: the sticky record decides; path and git are how a space
  // is recognised before it has one. Once pinned, a `cd` cannot detach it.
  isWorktree(s) {
    if (!s) return false;
    const rec = spaceRecord(s);
    if (rec) return Boolean(rec.isWorktree);
    if (this.worktreeSpaces?.has(s.id)) return true;
    // One place for this space. The frame's pane snapshot, when the view has
    // one, so a row does not ask the host for a fresh pane list.
    // Both where the space is now and where it was made: a worktree is a checkout
    // for good, and its shell wandering off does not make it a space again.
    const here = this.paneSnap ? place(s, this.paneSnap) : place(s);
    if (inWorktrees(here) || inWorktrees(s.folder)) return true;
    // The checkout the picture lists, whatever its folder is called: a worktree
    // made anywhere is a worktree from the frame it is opened, not a tick later.
    if (knownCheckoutAt(s.machine ?? null, [here, s.folder])) return true;
    if (!this.git) return false;
    const on = s.machine ?? "";
    if (this.git[`${on}${SEP}${tidyPath(here ?? "")}`]?.linked) return true;
    if ((here ?? "") !== (s.folder ?? "") && this.git[`${on}${SEP}${tidyPath(s.folder ?? "")}`]?.linked) return true;
    return false;
  }

  // The name a worktree space keeps: its branch, else its checkout folder. A
  // view answers this from its own git read; the default is `s.name`.
  worktreeName(_s) { return null; }

  // What a place is called — the one rule for both views and the command bar.
  //
  // A pin is a place: its name is the one it was pinned with (`pinLabel`: the
  // pin's own name, else the folder it names), so a shell that `cd`s into a
  // subfolder never renames the row. A rename made after pinning is newer than
  // the pin and wins. An unpinned space is only a spot to work: Herdr names it
  // after its first terminal's live folder, so it follows the person. A
  // worktree is named by its checkout, never by where its shell happens to be.
  spaceName(s) {
    const checkout = this.worktreeName(s);
    if (checkout) return checkout;
    const pin = this.spacePin(s);
    if (pin) return s?.named ? (s.name ?? "") : pinLabel(pin);
    const at = this.paneSnap ? place(s, this.paneSnap) : place(s);
    const live = base(at ?? s?.folder ?? "");
    return live || s?.name || "";
  }

  // The top of a space's family: a worktree's repo, else the space itself. The
  // sheet never puts a checkout at the top of a section — it is its repo's child,
  // so a section that starts from the space in use starts from the top. `all` is
  // the list already in hand, so this asks the host for nothing.
  rootSpace(s, all = spaces()) {
    if (!s || !this.parent) return s;
    let top = s;
    const seen = new Set([s.id]);
    for (let id = this.parent.get(top.id); id && !seen.has(id); id = this.parent.get(top.id)) {
      const p = all.find((x) => x.id === id);
      if (!p) break;
      seen.add(p.id);
      top = p;
    }
    return top;
  }

  // A checkout nobody has opened becomes a space there, named after its branch so
  // Herdr does not rename it the moment the shell changes directory.
  openCheckout(r) {
    if (!r?.path) return;
    const existing = openSpaceFor(r.path, r.on ?? null);
    if (existing) return this.openSpace(existing);
    const name = r.c?.branch ?? r.branch ?? base(r.path);
    // "" is this computer. Omitting machine follows whichever space is focused,
    // so a local checkout opened from a remote space would land on that machine.
    run("space.new", { folder: r.path, name, machine: r.on ?? "" });
  }

  // Opening a space goes back to the shell that place already has on its own
  // branch. A place with no terminal in its checkout — or only an agent's
  // session — gets a shell there, so a pinned space whose terminal is gone
  // still lands somewhere to type. The folder is the place the row names: a
  // worktree's checkout, a pin's folder, else where an unpinned space's shell
  // is now. A space made in `reel` and used in `~` is at `~`: opening it goes
  // to that shell, not to a fresh one in the folder it was made in.
  openSpace(s) {
    const cur = spaces().find((x) => x.id === s.id) ?? s;
    run("space.select", { id: cur.id });
    // A worktree keeps its checkout whatever its shell does: a shell cd'd into
    // another checkout is not the place the row names. A pin keeps its folder;
    // any other space follows its shell, and the folder it was made in is only
    // the fallback when no pane is left to ask.
    const rec = spaceRecord(cur);
    const pin = this.spacePin(cur);
    // A recorded worktree path only ever means a worktree; `root` is the same
    // checkout when the path was not kept.
    const checkout = rec?.worktreePath ?? (rec?.isWorktree ? rec.root : null);
    // The record of a plain space scopes the search only while the space still
    // stands in it: a shell that cd'd out left the folder behind, and the row
    // follows the shell, so the old folder must not open a new shell back there.
    const at = place(cur);
    const inRepo = at && rec?.root && !rec.isWorktree && inside(norm(at), norm(rec.root)) ? rec.root : null;
    const folder = checkout ?? pin?.folder ?? inRepo ?? at ?? cur.folder ?? null;
    const shell = shellInSpace(cur, folder);
    if (shell) {
      run("tab.select", { id: shell.tab });
      run("pane.focus", { pane: shell.pane });
      return;
    }
    run("tab.new", { space: cur.id, ...(folder ? { folder } : {}) });
  }


  // New space: a place, never a second checkout of the same repo. From a
  // worktree it belongs in the repo's main checkout; a space actually standing
  // there is gone to instead of opening a second one in that folder. Anywhere
  // else Herdr's own default — the focused terminal's folder — is already the
  // place the person is working. True means a space was made; false means an
  // existing place was opened.
  newSpace() {
    // The sheet is a place to choose where to work, never a place to stay. It
    // cannot be trusted to notice the new id by repainting: its own render can
    // be missed while it floats over the space it is about to leave, and then
    // it sits there with a list that no longer has the space in it. A signal
    // its timer watches closes it even when no frame arrives.
    const signal = Math.max(Date.now(), (shared("search.close") ?? 0) + 1);
    setShared("search.close", signal);
    const all = spaces();
    const ps = panes();
    const next = newSpaceFolder(all, ps);
    if (!next) { run("space.new"); return true; }
    const at = all.find((s) => (s.machine ?? null) === (next.machine ?? null)
      && !spaceRecord(s)?.isWorktree
      && norm(place(s, ps) ?? "") === norm(next.folder));
    if (at) { this.openSpace(at); return false; }
    run("space.new", { folder: next.folder, machine: next.machine ?? "" });
    return true;
  }

  // Hand a pin to the space actually standing in its place (the pin row found
  // it there), without touching another pin's space. This is the one path that
  // binds a pin to a space it did not open itself.
  bindPin(p, s) {
    if (!p || !s?.id) return false;
    const list = pinnedList();
    const i = list.findIndex((x) => (p.id ? x.id === p.id : samePin(x, p)));
    if (i < 0 || list[i].id === s.id) return false;
    const next = [...list];
    next[i] = { ...next[i], id: s.id, name: next[i].name || s.name };
    if (s.named) {
      next[i].name = s.name;
      next[i].named = true;
    }
    writePins(next, `bound ${next[i].name ?? p.folder} to the space in its folder`);
    return true;
  }

  // An agent's own pane when it has one (the listed agent wins over a stale row),
  // else the terminal address, else a peek: one rule for a click and for Enter.
  focusAgent(a) {
    if (!a) return;
    const listed = agents().find((x) => x.address === a.address);
    if (listed?.pane) return run("pane.focus", { pane: listed.pane });
    if (a.pane) return run("pane.focus", { pane: a.pane });
    run("terminal.peek", { terminal: a.address });
  }

  // The space a row belongs to: a space row is itself, an agent row the space it
  // runs in. A checkout owns none.
  spaceOfRow(r) {
    if (r?.kind === "space") return r.s ?? null;
    if (r?.kind === "agent") return spaces().find((x) => x.id === r.a?.space) ?? null;
    return null;
  }

  // A row's removal, read by both views: a checkout while git works on it, the
  // space standing in it, or null. Only the checkout row and a worktree space can
  // be on their way out; a plain space close has no git step to show.
  removalForRow(r) {
    if (!r) return null;
    if (r.kind === "worktree") return removalOf(r.c?.path, r.on ?? null);
    if (r.kind !== "space" || !r.s) return null;
    const rec = this.checkoutRecord(r.s, this.paneSnap);
    if (!rec) return null;
    return removalOf(rec.root ?? r.s.folder, r.s.machine ?? null);
  }

  // How a view opens a dialog. The sidebar adds its own flag so it can take the
  // keyboard back when the dialog closes; an overlay over the sheet does not
  // need that. Both views call this, so every action asks in the same place.
  openDialog(opts) {
    openOverlay({ frame: "none", ...opts });
  }

  // Hooks the views answer differently: the sheet closes before it acts; the
  // sidebar drops keyboard mode after, without pulling focus back to a pane.
  beforeOpen() {}
  afterOpen() {}
  beforeRename() {}
  beforeWorktree() {}

  // Enter on a row, and a click on it: one implementation for both views.
  openRow(r, cx) {
    if (!r) return;
    // A row on its way out is not a place to go while git is working on it:
    // the folder may be half gone, and the row is already saying so.
    if (this.removalForRow(r)?.status === "removing") return;
    this.beforeOpen(cx);
    if (r.kind === "space") {
      this.openSpace(r.s);
    } else if (r.kind === "pin") {
      const p = r.pin;
      // The pin's own space first, by id, but only while it is still the place
      // the pin names. A space that moved into a worktree is drawn as that
      // checkout under its repo, so the pin row opens its own folder (the main
      // checkout) instead of following the space into the branch.
      const own = pinPlace(p, spaces(), (x) => this.isWorktree(x));
      // A place with no space of its own: another space actually standing in
      // that folder is that place. Go to it and give the pin to it, so one place
      // has one row. A space merely made in the folder but working elsewhere is
      // not there (`spaceAt` reads the live place, never the made-in folder).
      const found = own ? null : spaceAt(p.folder, p.machine ?? null);
      const existing = found && !this.isWorktree(found) ? found : null;
      if (own) {
        setShared("pin.opening", null);
        this.openSpace(own);
      } else if (existing) {
        setShared("pin.opening", null);
        if (!this.spacePin(existing)) this.bindPin(p, existing);
        this.openSpace(existing);
        notify({
          title: "That folder already has a space",
          body: `${existing.name} is open there. Went to it instead of opening a second one.`,
          level: "warning",
        });
      } else {
        // The row starts the space it promises. The marker gives that space the
        // pin when it appears; no later space made in the folder can take it.
        setShared("pin.opening", {
          id: p.id ?? null, folder: p.folder, machine: p.machine ?? null, at: Date.now(),
        });
        run("space.new", { folder: p.folder, ...(p.named ? { name: p.name } : {}), machine: p.machine ?? "" });
      }
    } else if (r.kind === "checkout") {
      this.openCheckout(r);
    } else if (r.kind === "agent") {
      this.focusAgent(r.a);
    }
    this.afterOpen(cx);
  }

  // Ctrl+D on an agent: never silent, and never on a sub-agent, which its parent
  // is waiting for. The dialog says what is lost; Enter stops, Esc keeps it.
  askStop(a) {
    if (!a) return;
    if (a.parent) return notify({ title: "A sub-agent ends with its parent", body: `${a.title || a.program?.name || a.address} reports to ${a.parent}.` });
    // The same dialog that asks about a space or a worktree; Esc leaves it.
    this.openDialog({ mod: "worktrees", kind: "dialog", width: 440, height: 156, props: { agent: a.address } });
  }

  // Ctrl+D on the selected row: close a space, remove a checkout, stop an agent,
  // or take a pin away. One rule for both views.
  closeRow(r) {
    if (!r) return;
    // Already on its way out: asking again would queue a second removal for the
    // same checkout. A failed one stays available, so Ctrl+D retries it.
    if (this.removalForRow(r)?.status === "removing") return;
    if (r.kind === "agent") return this.askStop(r.a);
    if (r.kind === "pin") return this.unpinPin(r.pin);
    if (r.kind === "checkout") {
      return this.openDialog({ mod: "worktrees", kind: "dialog", width: 440, height: 155,
        props: { folder: r.path, machine: r.on ?? null, action: "remove" } });
    }
    if (r.kind !== "space") return;
    const s = r.s;
    const tree = this.isWorktree(s);
    // A pinned space is never closed, and the view says so rather than opening a
    // dialog that could only refuse. A worktree's space is a checkout: removing
    // it stays on offer, pinned or not.
    if (!tree && isPinned(s)) return notify({
      title: "Pinned space",
      body: `${s.name} stays: pinned spaces are never closed. Unpin it (Ctrl+P), then close it.`,
    });
    // A worktree's checkout is the folder it was made in, not necessarily where
    // its shell is now: a `cd` out of the checkout must not point the removal at
    // some other repo (the dialog would then only say "not a worktree"). The
    // sticky record knows the checkout even after that `cd`.
    const rec = checkoutRecordOf(s);
    const folder = tree ? (rec?.root ?? (inWorktrees(s.folder) ? s.folder : (place(s) ?? s.folder))) : null;
    this.openDialog({ mod: "worktrees", kind: "dialog", width: 440, height: tree ? 155 : 150,
      props: { space: s.id, ...(folder ? { folder } : {}), action: tree ? "remove" : "space" } });
  }

  // Ctrl+P on the selected row.
  pinRow(r) {
    if (!r) return;
    if (r.kind === "pin") return this.unpinPin(r.pin);
    if (r.kind === "agent") return this.setPin(this.spaceOfRow(r));
    if (r.kind !== "space") return;
    // A pin belongs to a space; a worktree is a checkout under its repo.
    if (this.isWorktree(r.s)) return notify({
      title: "A worktree is not pinned",
      body: `${r.s.name} lives under its repo. Pins belong to spaces.`,
    });
    this.setPin(r.s);
  }

  // Ctrl+A on the selected row: a worktree of the row — its checkout if the row
  // is one, else the repo of the space it belongs to (an agent row works on its
  // space).
  worktreeRow(r) {
    if (!r) return;
    if (r.kind === "checkout") {
      return this.openDialog({ mod: "worktrees", kind: "dialog", width: 460, height: 170,
        props: { folder: r.path, machine: r.on ?? null, action: "new" } });
    }
    const s = this.spaceOfRow(r);
    if (!s) return;
    this.beforeWorktree(s);
    // The repo's own checkout, not wherever a wandering shell stands: a worktree
    // is made from the repo the space belongs to.
    const folder = checkoutRecordOf(s)?.root ?? place(s) ?? s.folder;
    this.openDialog({ mod: "worktrees", kind: "dialog", width: 460, height: 170,
      props: { space: s.id, folder, action: "new" } });
  }

  // Ctrl+R on the selected row: the workspace's Omarchy-styled rename prompt.
  renameRow(r) {
    if (r?.kind !== "space" || !r.s?.id) return;
    this.beforeRename();
    this.openDialog({ mod: "workspace-prompt", kind: "dialog", width: 380, frame: "none",
      props: { title: "Rename space", value: r.s.named ? r.s.name : "",
        command: { name: "space.rename", args: { id: r.s.id } } } });
  }

  // The find sheet's map, key for key, used by both views: walking with
  // Ctrl+J/K, reordering with Ctrl+Shift+J/K, pinning with Ctrl+P, renaming with
  // Ctrl+R, closing or removing with Ctrl+D, a worktree with Ctrl+A. Shift is
  // read before plain Ctrl — the other order makes the reorder keys unreachable.
  chord(e, cx) {
    const k = e.key;
    const m = e.modifiers ?? {};
    if (!m.control) return false;
    if (m.shift && (k === "j" || k === "k")) {
      // The OS key repeat is ignored: `startReorder` repeats the step itself, so
      // there is one source of steps. Counting both made a held key move two
      // rows per repeat and fight its own aim.
      if (!e.is_held) this.beginReorder(k === "j" ? 1 : -1, cx);
      return true;
    }
    // Only Ctrl+Shift+J/K belong to the list. Other shifted chords are the
    // app's (`ctrl-shift-p` palette, `ctrl-shift-d` new worktree), and taking
    // them here meant they stopped working whenever the panel had the keyboard.
    if (m.shift) return false;
    if (k === "j" || k === "k") {
      this.walk(k === "j" ? 1 : -1, cx);
      return true;
    }
    if (k === "p") { this.pinRow(this.selectedRow()); return true; }
    if (k === "r") { this.renameRow(this.selectedRow()); return true; }
    if (k === "d") { this.closeRow(this.selectedRow()); return true; }
    if (k === "a") { this.worktreeRow(this.selectedRow()); return true; }
    return false;
  }

  // One step of a reorder, and the held repeat that follows it. The scope (which
  // rows are being stepped through) is the caller's: both views step inside the
  // group the row is drawn in, never across its edge. A pinned row steps through
  // the ribbon's slots (`opts.pins`), a status row through its section's places.
  startReorder(s, dir, opts, cx) {
    if (!s || !dir) return;
    this.stopReorder();
    this.reorderId = s.id;
    this.reorderDir = dir;
    this.reorderSteps = 0;
    this.reorderIds = opts.ids;
    this.reorderPins = opts.pins ?? null;
    this.reorderAfter = opts.after ?? null;
    // Nothing to step (the end of the group) means nothing to repeat: a hold
    // that kept repainting for a move it cannot make is a flicker, not a step.
    if (!this.reorderStep(s, dir)) return;
    // Holding the key repeats the step here, not through the OS key repeat: the
    // repeat events are ignored (see `chord`), so there is exactly one source of
    // steps and the speed is the same on every desktop.
    this.reorderHold = cx?.timer.after(250, (cx2) => {
      this.reorderHold = cx2.timer.every(50, (cx3) => {
        const live = spaces().find((x) => x.id === this.reorderId);
        if (!live || ++this.reorderSteps > 600) return this.stopReorder();
        if (!this.reorderStep(live, this.reorderDir)) return this.stopReorder();
        cx3.notify();
      });
    }) ?? null;
  }

  // The raw order the app will have once the moves already sent have landed.
  //
  // `space.move` is asynchronous, and a held key asks for the next step before
  // the last one landed: `spaces()` then still returns the order from *before*
  // it. The index read from that stale order is applied by the app to its newer
  // order, which is how one press used to swap two spaces instead of moving one.
  // So each step is computed against this prediction and the prediction is
  // advanced by the same move, in the order the app receives them.
  predictedSpaces() {
    const live = spaces();
    const byId = new Map(live.map((s) => [s.id, s]));
    const ids = live.map((s) => s.id);
    const raw = this.reorderRaw;
    const usable = Array.isArray(raw)
      && raw.length === ids.length
      && raw.every((id) => byId.has(id))
      && Date.now() - (this.reorderRawAt ?? 0) < 2000;
    if (!usable) {
      this.reorderRaw = ids.slice();
      this.reorderRawAt = Date.now();
    }
    return (this.reorderRaw ?? ids).map((id) => byId.get(id)).filter(Boolean);
  }

  // Fold the move just asked for into the prediction: `index` is the 1-based
  // final position inside that machine's block, which is what `space.move` takes.
  noteSpaceMove(list, machine, id, index) {
    const block = list.filter((s) => (s.machine ?? null) === (machine ?? null));
    const held = block.find((s) => s.id === id);
    if (!held) return;
    const rest = block.filter((s) => s.id !== id);
    rest.splice(Math.max(0, Math.min(rest.length, index - 1)), 0, held);
    let i = 0;
    this.reorderRaw = list.map((s) => ((s.machine ?? null) === (machine ?? null) ? (rest[i++]?.id ?? s.id) : s.id));
    this.reorderRawAt = Date.now();
  }

  // The order the steps are aiming at: the drawn, visual order (worktrees are
  // never stepped through; they belong to their parent). A move lands
  // asynchronously, so two presses close together would read the same list
  // twice, aim at the same neighbour and the second would do nothing. Read the
  // aim while it still describes the live set of spaces.
  aimedReorder() {
    const live = this.reorderIds?.(this.predictedSpaces()) ?? [];
    const ids = this.reorderAim;
    // Only while a step may still be landing: an order changed from anywhere else
    // is read from the app, not remembered.
    const fresh = Date.now() - (this.reorderStepAt ?? 0) < 2000;
    return fresh && Array.isArray(ids) && ids.length === live.length && ids.every((id) => live.includes(id)) ? ids : live;
  }

  // Put `s` where `target` is, in `ids`. `ids` is the group's own order: a
  // status row moves in the app's order inside its section, so a step lands
  // exactly where the row is drawn. Returns the space's place in the aim,
  // 1-based. A pinned drag comes here too; a pinned *step* goes through
  // `pinnedStep`, because the ribbon also has slots with no live space.
  landReorder(s, target, ids, dir = 0) {
    const place = this.moveSpaceWithin(s, target, ids, dir);
    if (place === null) return null;
    // The Pinned section reads the pin list, so a move between two pinned rows
    // moves the pin too: `space.move` alone would reorder Herdr's spaces and
    // leave the row drawn where it was.
    this.movePinRow(s, target, dir);
    return place;
  }

  // The `space.move` half of a step: fold the move into the aim, send it, and
  // advance the prediction. Returns the place in the aim, 1-based.
  moveSpaceWithin(s, target, ids, dir = 0) {
    if (!s || !target || s.id === target.id) return null;
    // `space.move` is scoped to one machine's block; a drop onto another
    // machine is not a move, and there is no index to give it.
    if ((s.machine ?? null) !== (target.machine ?? null)) return null;
    const list = this.predictedSpaces();
    const at = machineIndexOf(list, s.machine ?? null, target.id);
    if (at == null) return null;
    const rest = ids.filter((id) => id !== s.id);
    const ti = rest.indexOf(target.id);
    if (ti < 0) return null;
    const cut = ti + (dir > 0 ? 1 : 0);
    this.reorderAim = [...rest.slice(0, cut), s.id, ...rest.slice(cut)];
    // The drop row maps back to the *machine-scoped* position, never the raw
    // index in spaces(): the sidebar draws sections, filter, and nested rows.
    run("space.move", { id: s.id, index: at });
    this.noteSpaceMove(list, s.machine ?? null, s.id, at);
    return this.reorderAim.indexOf(s.id) + 1;
  }

  // A pin keeps the slot it was given, and both views draw the Pinned section
  // from the pin list, so a drag between two pins moves the pin. Moving by value
  // (`samePin`), never by index.
  movePinRow(s, target, dir) {
    const mine = this.spacePin(s);
    const theirs = this.spacePin(target);
    if (!mine || !theirs) return false;
    return this.movePinSlot(mine, theirs, dir);
  }

  // One pin, one slot: `pin` takes the place next to `neighbour`, in `dir`, in
  // the pin list both views draw. The neighbour may be a pin whose space has
  // exited — its row is still there, so a step has to be able to pass it.
  movePinSlot(pin, neighbour, dir) {
    if (!pin || !neighbour) return false;
    const list = pinnedList();
    const at = list.findIndex((p) => samePin(p, pin));
    if (at < 0) return false;
    const [held] = list.splice(at, 1);
    const to = list.findIndex((p) => samePin(p, neighbour));
    if (to < 0) { list.splice(at, 0, held); return false; }
    list.splice(to + (dir > 0 ? 1 : 0), 0, held);
    writePins(list, `moved ${pin.name ?? pin.id ?? pin.folder}`);
    return true;
  }

  reorderStep(s, dir) {
    if (!s || !dir || !this.reorderIds) return null;
    if (this.reorderPins) return this.pinnedStep(s, dir);
    // Read the aim before stamping this step: aimedReorder asks how long ago the
    // LAST one was.
    const list = this.predictedSpaces();
    const ids = this.aimedReorder();
    this.reorderStepAt = Date.now();
    const at = ids.indexOf(s.id);
    const target = at < 0 ? null : list.find((x) => x.id === ids[at + dir]) ?? null;
    // The end of the group: not a wrap, and nothing to say.
    if (!target) return null;
    const step = this.landReorder(s, target, ids, dir);
    if (step) this.reorderAfter?.(s, step, ids.length);
    return step;
  }

  // A pinned row steps through the ribbon's slots, not through the live places:
  // the ribbon draws a row for every pin, and a pin whose shell exited keeps its
  // row. Stepping the live places only skipped that row, so the press after it
  // jumped two rows at once.
  pinnedStep(s, dir) {
    // The aim first: `aimedReorder` asks how long ago the LAST step was.
    const list = this.predictedSpaces();
    const ids = this.aimedReorder();
    this.reorderStepAt = Date.now();
    const slots = this.reorderPins?.(list) ?? [];
    // The pin of this row, found the way the view found it: by the space it
    // stands for. A pin saved before pins had ids has no id to ask `spacePin`.
    const mine = slots.find(({ s: live }) => live?.id === s.id)?.p ?? null;
    if (!mine) return null;
    const at = slots.findIndex(({ p }) => samePin(p, mine));
    const next = at < 0 ? null : slots[at + dir] ?? null;
    // The end of the ribbon: not a wrap, and nothing to say.
    if (!next) return null;
    if (!this.movePinSlot(mine, next.p, dir)) return null;
    // `space.move` follows only when that slot still holds a space: an empty
    // place has no index to give the app, and the pin move is the whole step.
    if (next.s) this.moveSpaceWithin(s, next.s, ids, dir);
    const after = this.reorderPins?.(this.predictedSpaces()) ?? slots;
    const place = after.findIndex(({ p }) => samePin(p, mine)) + 1;
    if (!place) return null;
    this.reorderAfter?.(s, place, after.length);
    return place;
  }

  // One step of a worktree reorder, and the held repeat. Worktrees are not
  // spaces: Herdr has no order for checkouts, so the step writes the persisted
  // per-repo order both views draw (`workspace.order`), never `space.move`.
  startPathReorder(groupKey, path, paths, dir, cx, after) {
    if (!groupKey || !path || !dir || !paths || paths.length < 2) return;
    this.stopReorder();
    this.pathDir = dir;
    this.pathGroup = groupKey;
    this.pathNow = tidyPath(path);
    this.pathPaths = paths.map(tidyPath);
    this.pathAfter = after ?? null;
    const step = () => {
      const list = this.pathPaths;
      const at = list.indexOf(this.pathNow);
      const target = at < 0 ? null : list[at + dir];
      if (!target) return false;
      const next = movePathWithin(this.pathGroup, list, this.pathNow, target, dir);
      if (!next) return false;
      this.pathPaths = next;
      this.pathStepAt = Date.now();
      this.pathAfter?.(this.pathNow, next.indexOf(this.pathNow) + 1, next.length);
      touchWorkspace();
      persistWorkspace();
      return true;
    };
    if (!step()) return;
    this.pathHold = cx.timer.after(250, (cx2) => {
      this.pathHold = cx2.timer.every(50, (cx3) => {
        if (!step()) return this.stopReorder();
        cx3.notify();
      });
    });
    cx.notify();
  }

  // The worktree rows of a repo in the order drawn: opened checkouts and
  // unopened ones in one list, whichever the step is on.
  pathSiblings(groupKey, all, checkoutList) {
    return worktreeSiblings(groupKey, all, checkoutList).map((x) => x.path);
  }

  stopReorder() {
    this.reorderHold?.cancel();
    this.reorderHold = null;
    this.pathHold?.cancel();
    this.pathHold = null;
    this.pathDir = 0;
    this.reorderDir = 0;
    this.reorderPins = null;
    // `reorderId` and `pathNow` stay behind on purpose: a press that lands
    // before the next paint still has to move the row this reorder is about,
    // not whatever row its old index points at now. `reorderSubject` and
    // `pathSubject` time them out.
  }

  // The space the keys are still reordering, if the last step was a moment ago.
  reorderSubject() {
    if (!this.reorderId) return null;
    if (Date.now() - (this.reorderStepAt ?? 0) > 900) return null;
    return spaces().find((x) => x.id === this.reorderId) ?? null;
  }

  // The checkout path the keys are still reordering, under the same rule.
  pathSubject() {
    if (!this.pathNow) return null;
    if (Date.now() - (this.pathStepAt ?? 0) > 900) return null;
    return this.pathNow;
  }

  // Ctrl+J/K are the app's keys (the sidebar's dir commands), so a view with the
  // keyboard cannot see them. The sidebar hands the walk over through a shared
  // value. That write already repaints this view: the highlight moves in that
  // paint. A timer used to notice the write up to 70ms later, and dropped
  // repeats that landed in the same gap.
  watchWalk(cx, on, channel) {
    this.walkTick?.cancel();
    this.walkTick = null;
    this.walkOn = Boolean(on);
    if (!on) return;
    this.walkChannel = channel;
    // A count left from the last session is not a jump waiting to happen.
    if (this.walkMark == null) this.walkMark = shared(channel) ?? "";
    // The hand-off is a shared write from the sidebar. A copy of a mod is
    // its own view: another copy's write does not repaint this one, so without
    // this the key moved nothing until some unrelated timer happened to paint.
    // Poll the one small string; ask for a paint only when it changed, and the
    // paint's `pendingSteps` consumes it.
    this.walkSeen = this.walkMark;
    this.walkTick = cx.timer.every(16, (cx2) => {
      const now = shared(channel) ?? "";
      if (now === this.walkSeen) return;
      this.walkSeen = now;
      cx2.notify();
    });
  }

  // How many steps the handed-back walk gained since this view last drew it.
  // Positive is down. Zero when nothing new arrived. Taken once per paint.
  pendingSteps() {
    if (!this.walkOn || !this.walkChannel) return 0;
    const m = shared(this.walkChannel);
    if (m == null || m === this.walkMark) return 0;
    const read = (s) => {
      const text = String(s ?? "");
      const i = text.lastIndexOf(":");
      const n = i < 0 ? 0 : Number(text.slice(i + 1));
      return { dir: i < 0 ? text : text.slice(0, i), n: Number.isFinite(n) ? n : 0 };
    };
    const prev = read(this.walkMark);
    const next = read(m);
    this.walkMark = m;
    // The poll below must not repaint for a step this paint already consumed.
    this.walkSeen = m;
    let count = next.n - prev.n;
    // The sidebar's counter starts at zero each launch, so the first step after
    // a restart is a lower number, not a leap back through the old count.
    if (count <= 0 || count > 40) count = 1;
    return next.dir === "up" ? -count : count;
  }
}
