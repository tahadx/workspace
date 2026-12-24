// The sessions sheet: fuzzy matching across a session's place, worktree, agent
// and session title, and the related family every match brings with it.
//
//   node tests/session-search.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.SESSION_SEARCH_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/sessions/session-search.js"), "utf8");
const search = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const { buildSessionIndex, searchSessionEntries } = search;
const mainSrc = readFileSync(join(root, "mods/sessions/main.js"), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

const SEP = "\u001f";
const spaces = [
  { id: "s-ws", name: "workspace", folder: "/p/herdr-app", branch: "main", machine: null },
  { id: "s-volt", name: "volt", folder: "/p/volt", branch: "main", machine: null },
  { id: "s-wt", name: "feat/quiet-shortcuts", folder: "/p/volt-quiet-shortcuts", branch: "feat/quiet-shortcuts", machine: null },
  { id: "s-onyx", name: "onyx", folder: "/p/onyx", branch: "main", machine: null },
];
const state = {
  spaces: {
    "s-ws": { groupKey: `${SEP}/p/herdr-app`, main: "/p/herdr-app", root: "/p/herdr-app", branch: "main", isWorktree: false },
    "s-volt": { groupKey: `${SEP}/p/volt`, main: "/p/volt", root: "/p/volt", branch: "main", isWorktree: false },
    "s-wt": { groupKey: `${SEP}/p/volt`, main: "/p/volt", worktreePath: "/p/volt-quiet-shortcuts", root: "/p/volt-quiet-shortcuts", branch: "feat/quiet-shortcuts", isWorktree: true },
    "s-onyx": { groupKey: `${SEP}/p/onyx`, main: "/p/onyx", root: "/p/onyx", branch: "main", isWorktree: false },
  },
  git: {
    [`${SEP}/p/volt-quiet-shortcuts`]: { name: "volt", branch: "feat/quiet-shortcuts", repo: `${SEP}/p/volt`, root: "/p/volt-quiet-shortcuts", linked: true },
  },
  trees: {
    [`${SEP}/p/volt`]: [
      { path: "/p/volt-quiet-shortcuts", branch: "feat/quiet-shortcuts", main: false },
      { path: "/p/volt-experiment", branch: "feat/experiment", main: false },
    ],
  },
};
const program = (key, name) => ({ key, name, agent: true });
const rows = [
  {
    id: "t1", sid: "th1", title: "Fix quiet shortcuts", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "feat/quiet-shortcuts", spaceId: "s-wt",
    spaceFolder: "/p/volt-quiet-shortcuts", cwd: "/p/volt-quiet-shortcuts",
    branch: "feat/quiet-shortcuts", machine: null, status: "working", session: "ses_1", focused: true, agent: true,
  },
  {
    id: "t2", sid: "th2", title: "Tab navigation polish", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "volt", spaceId: "s-volt",
    spaceFolder: "/p/volt", cwd: "/p/volt", branch: "main", machine: null,
    status: "idle", session: "ses_2", agent: true,
  },
  {
    id: "t3", sid: "th3", title: "Sidebar cards", program: program("claude", "Claude Code"),
    app: "claude", spaceName: "workspace", spaceId: "s-ws",
    spaceFolder: "/p/herdr-app", cwd: "/p/herdr-app", branch: "main", machine: null,
    status: "done", session: "ses_3", agent: true,
  },
  {
    id: "t4", sid: "th4", title: "Restore open agent", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "workspace", spaceId: "s-ws",
    spaceFolder: "/p/herdr-app", cwd: "/p/herdr-app", branch: "main", machine: null,
    status: "idle", session: "ses_4", agent: true,
  },
  {
    id: "t5", sid: "th5", title: "Onyx build", program: program("codex", "Codex"),
    app: "codex", spaceName: "onyx", spaceId: "s-onyx",
    spaceFolder: "/p/onyx", cwd: "/p/onyx", branch: "main", machine: null,
    status: "blocked", session: "ses_5", agent: true,
  },
];
const entries = buildSessionIndex(rows, spaces, state);
const byId = new Map(entries.map((e) => [e.row.id, e]));
const sessionRows = (r) => r.rows.filter((x) => x.kind === "session");

check("a worktree session knows its repo space and family",
  byId.get("t1").isWorktree && byId.get("t1").parentSpace?.id === "s-volt"
  && byId.get("t1").familyLabel === "volt"
  && byId.get("t1").familyKey === byId.get("t2").familyKey);
check("an empty query lists every session flat", (() => {
  const r = searchSessionEntries(entries, "");
  return r.rows.length === 5 && r.pick.length === 5 && r.rows.every((x) => x.kind === "session" && !x.hit && !x.related);
})());
check("searching a space finds the worktree sessions under it and keeps them together", (() => {
  const r = searchSessionEntries(entries, "volt");
  const t = sessionRows(r);
  return r.hits === 2 && r.related === 0 && t.length === 2
    && t.every((x) => x.hit) && r.rows[0].kind === "head" && r.rows[0].label === "volt";
})());
check("a matched worktree branch brings its sibling worktree session as related", (() => {
  const r = searchSessionEntries(entries, "quiet-shortcuts");
  const t = sessionRows(r);
  return t.length === 2 && r.hits === 1 && r.related === 1
    && t[0].row.id === "t1" && t[0].hit === true
    && t[1].row.id === "t2" && t[1].related === true;
})());
check("an unopened worktree on the workspace still brings its repo's sessions", (() => {
  const r = searchSessionEntries(entries, "experiment");
  const t = sessionRows(r);
  return r.hits === 0 && r.related === 2 && r.placeMatches === 1
    && t.length === 2 && t.every((x) => x.related)
    && r.rows[0].kind === "head" && r.rows[0].placeHit === true;
})());
check("searching an agent name finds its sessions and related siblings", (() => {
  const r = searchSessionEntries(entries, "claude");
  const t = sessionRows(r);
  return r.hits === 1 && r.related === 1
    && t.some((x) => x.row.id === "t3" && x.hit)
    && t.some((x) => x.row.id === "t4" && x.related);
})());
check("searching a session title is case-insensitive and substring fuzzy", (() => {
  const r = searchSessionEntries(entries, "SIDEBAR");
  const t = sessionRows(r);
  return r.hits === 1 && t.some((x) => x.row.id === "t3" && x.hit)
    && t.some((x) => x.row.id === "t4" && x.related);
})());
check("terms are ANDed across fields", (() => {
  const r = searchSessionEntries(entries, "volt opencode");
  const t = sessionRows(r);
  return r.hits === 2 && t.length === 2 && t.every((x) => x.row.spaceId !== "s-onyx");
})());
check("a session id finds its session", (() => {
  const r = searchSessionEntries(entries, "ses_5");
  return r.hits === 1 && sessionRows(r)[0].row.id === "t5";
})());
check("no match yields no rows", (() => {
  const r = searchSessionEntries(entries, "zzzz-nothing");
  return r.rows.length === 0 && r.pick.length === 0;
})());
check("the sidebar publishes its rows for the unified find sheet", (() => {
  return /setShared\("sessions\.document", this\.doc\)/.test(mainSrc)
    && /publishSearch\(rows\)/.test(mainSrc)
    && /setShared\("sessions\.search", snapshot\)/.test(mainSrc)
    && /setShared\("sessions\.rev",/.test(mainSrc)
    && /this\.publishSearch\(this\.sessions\)/.test(mainSrc);
})());
check("the unified find sheet nests sessions under native places", (() => {
  const paletteSrc = readFileSync(join(root, "mods/agents-list/palette.js"), "utf8");
  const sidebarSrc = readFileSync(join(root, "mods/agents-list/sidebar.js"), "utf8");
  const barSrc = readFileSync(join(root, "mods/command-bar/main.js"), "utf8");
  const rootSrc = readFileSync(join(root, "mods/agents-list/main.js"), "utf8");
  return /kind: "session"/.test(paletteSrc)
    && /sessionsByPlace\(/.test(paletteSrc)
    && /sessionHome\(/.test(paletteSrc)
    && /sessions\.search/.test(paletteSrc)
    && /this\.showSessions = true/.test(paletteSrc)
    && /visibleAgents\(\)/.test(paletteSrc)
    && /dedupeSessions\(agents\(\)\)/.test(paletteSrc)
    && /setShared\("sessions\.action"/.test(paletteSrc)
    && /openRow\(r, cx\)/.test(paletteSrc)
    && /closeRow\(r\)/.test(paletteSrc)
    && /findSheetSessions\(/.test(paletteSrc)
    && /settledAgentAddresses\(/.test(paletteSrc)
    && /settledAgentAddresses\(shared\("sessions\.search"\)/.test(sidebarSrc)
    && /liveAgentTerminals\(\)/.test(paletteSrc)
    && /liveAgentTerminals\(\)/.test(sidebarSrc)
    && /child\("saved"\)/.test(paletteSrc)
    && !/child\("settled"\)/.test(paletteSrc)
    && /kind: "remove"/.test(paletteSrc)
    && /actionAt !== this\.actionAt/.test(mainSrc)
    && /mod: "worktrees"[\s\S]{0,180}props: \{ agent: address \}/.test(mainSrc)
    && /programTile\(t, prog, 20, 13\)/.test(paletteSrc)
    && /mod: "agents-list"[\s\S]{0,160}frame: "none"/.test(barSrc)
    && !/props: \{ sessions:/.test(barSrc)
    && /child\("Spaces"\)/.test(paletteSrc)
    && /Search spaces, worktrees, agents, sessions/.test(paletteSrc);
})());
check("session cards take live status from agents() so done is shown too", (() => {
  return /const statusOf = new Map\(\)/.test(mainSrc)
    && /statusOf\.get\(addr\)/.test(mainSrc)
    && /status === "done"[^\n]*bg\(t\.done\)/.test(mainSrc);
})());
check("session mode has Inbox actions and pinned Working/Settled shelves", (() => {
  const menuSrc = readFileSync(join(root, "mods/workspace-new-menu/main.js"), "utf8");
  return /props\(\)\?\.session/.test(menuSrc)
    && /Resume saved session/.test(menuSrc)
    && /Start an agent/.test(menuSrc)
    && /setShared\("sessions\.action"/.test(menuSrc)
    && /props: \{ session: true \}/.test(mainSrc)
    && /Resume session/.test(mainSrc)
    && !/Focus terminal/.test(mainSrc)
    && /Settle/.test(mainSrc)
    && /Unsettle/.test(mainSrc)
    && /Close session/.test(mainSrc)
    && /Remove settled session/.test(mainSrc)
    && /setSessionSettled/.test(mainSrc)
    && /sessions-shelf/.test(mainSrc)
    && /sessions-working/.test(mainSrc)
    && /sessions-footer/.test(mainSrc)
    && /sessions-undo/.test(mainSrc)
    && /settleAgent\(th\)/.test(mainSrc)
    && /run\("pane\.close", \{ pane: a\.pane \}\)/.test(mainSrc)
    && /run\("tab\.new", \{ space: s\.id \}\)/.test(mainSrc)
    && /Working/.test(mainSrc)
    && /Settled/.test(mainSrc)
    && /workOpen/.test(mainSrc)
    && !/Pin to top/.test(mainSrc)
    && !/setSessionPinned/.test(mainSrc);
})());
check("expanded shelves keep their height and scroll without Show more", (() => {
  return /const SHELF_LIST_MAX_H = SHELF_ROWS \* ROW_H/.test(mainSrc)
    && /id\("sessions-working-list"\)/.test(mainSrc)
    && /id\("sessions-shelf-list"\)/.test(mainSrc)
    && /on_scroll_wheel\(\(e, cx\) => this\.shelfWheel\("working", e, cx\)\)/.test(mainSrc)
    && /on_scroll_wheel\(\(e, cx\) => this\.shelfWheel\("settled", e, cx\)\)/.test(mainSrc)
    && /this\.shelfWheel\("settled", e, cx\)/.test(mainSrc)
    && /listBudget/.test(mainSrc)
    && !/moreRow\(/.test(mainSrc)
    && !/Show \$\{item\.more\} more/.test(mainSrc)
    && !/sessions-shelf-more/.test(mainSrc);
})());
check("session menu scrolls saved sessions without growing tall", (() => {
  const menuSrc = readFileSync(join(root, "mods/workspace-new-menu/main.js"), "utf8");
  return /id\("session-saved"\)/.test(menuSrc)
    && /overflow_y_scroll\(\)/.test(menuSrc)
    && !/overflow_y_scrollbar/.test(menuSrc)
    && /Math\.min\(420/.test(menuSrc);
})());
check("missing-worktree sessions are swept", (() => {
  return /sweepMissing\(cx\)/.test(mainSrc)
    && /dropSessions\(this\.doc, missing\)/.test(mainSrc)
    && /test -d "\$1"/.test(mainSrc);
})());
check("resuming a saved session reuses a live space in the same folder", (() => {
  return /const sameFolder = \(a, b\)/.test(mainSrc)
    && /s\.folder, folder\)/.test(mainSrc)
    && /run\("tab\.new", args\)/.test(mainSrc);
})());
check("opening a saved session never borrows a same-title live row", (() => {
  return /liveSessionFor\(rec/.test(mainSrc)
    && /r\.sid && r\.sid === rec\.id/.test(mainSrc)
    && /rec\.session && r\.session === rec\.session/.test(mainSrc)
    && /rec\.address && r\.address === rec\.address/.test(mainSrc)
    && !/matchingLiveRow/.test(mainSrc);
})());

console.log(failures ? `\n${failures} session search check(s) failed` : "\nall session search checks passed");
process.exit(failures ? 1 : 0);
