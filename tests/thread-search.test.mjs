// The threads sheet: fuzzy matching across a thread's place, worktree, agent
// and session title, and the related family every match brings with it.
//
//   node tests/thread-search.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.THREAD_SEARCH_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/threads/thread-search.js"), "utf8");
const search = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const { buildThreadIndex, searchThreadEntries } = search;
const mainSrc = readFileSync(join(root, "mods/threads/main.js"), "utf8");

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
    id: "t1", tid: "th1", title: "Fix quiet shortcuts", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "feat/quiet-shortcuts", spaceId: "s-wt",
    spaceFolder: "/p/volt-quiet-shortcuts", cwd: "/p/volt-quiet-shortcuts",
    branch: "feat/quiet-shortcuts", machine: null, status: "working", session: "ses_1", focused: true, agent: true,
  },
  {
    id: "t2", tid: "th2", title: "Tab navigation polish", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "volt", spaceId: "s-volt",
    spaceFolder: "/p/volt", cwd: "/p/volt", branch: "main", machine: null,
    status: "idle", session: "ses_2", agent: true,
  },
  {
    id: "t3", tid: "th3", title: "Sidebar cards", program: program("claude", "Claude Code"),
    app: "claude", spaceName: "workspace", spaceId: "s-ws",
    spaceFolder: "/p/herdr-app", cwd: "/p/herdr-app", branch: "main", machine: null,
    status: "done", session: "ses_3", agent: true,
  },
  {
    id: "t4", tid: "th4", title: "Restore open agent", program: program("opencode", "OpenCode"),
    app: "opencode", spaceName: "workspace", spaceId: "s-ws",
    spaceFolder: "/p/herdr-app", cwd: "/p/herdr-app", branch: "main", machine: null,
    status: "idle", session: "ses_4", agent: true,
  },
  {
    id: "t5", tid: "th5", title: "Onyx build", program: program("codex", "Codex"),
    app: "codex", spaceName: "onyx", spaceId: "s-onyx",
    spaceFolder: "/p/onyx", cwd: "/p/onyx", branch: "main", machine: null,
    status: "blocked", session: "ses_5", agent: true,
  },
];
const entries = buildThreadIndex(rows, spaces, state);
const byId = new Map(entries.map((e) => [e.row.id, e]));
const threadRows = (r) => r.rows.filter((x) => x.kind === "thread");

check("a worktree thread knows its repo space and family",
  byId.get("t1").isWorktree && byId.get("t1").parentSpace?.id === "s-volt"
  && byId.get("t1").familyLabel === "volt"
  && byId.get("t1").familyKey === byId.get("t2").familyKey);
check("an empty query lists every thread flat", (() => {
  const r = searchThreadEntries(entries, "");
  return r.rows.length === 5 && r.pick.length === 5 && r.rows.every((x) => x.kind === "thread" && !x.hit && !x.related);
})());
check("searching a space finds the worktree threads under it and keeps them together", (() => {
  const r = searchThreadEntries(entries, "volt");
  const t = threadRows(r);
  return r.hits === 2 && r.related === 0 && t.length === 2
    && t.every((x) => x.hit) && r.rows[0].kind === "head" && r.rows[0].label === "volt";
})());
check("a matched worktree branch brings its sibling worktree thread as related", (() => {
  const r = searchThreadEntries(entries, "quiet-shortcuts");
  const t = threadRows(r);
  return t.length === 2 && r.hits === 1 && r.related === 1
    && t[0].row.id === "t1" && t[0].hit === true
    && t[1].row.id === "t2" && t[1].related === true;
})());
check("an unopened worktree on the workspace still brings its repo's threads", (() => {
  const r = searchThreadEntries(entries, "experiment");
  const t = threadRows(r);
  return r.hits === 0 && r.related === 2 && r.placeMatches === 1
    && t.length === 2 && t.every((x) => x.related)
    && r.rows[0].kind === "head" && r.rows[0].placeHit === true;
})());
check("searching an agent name finds its threads and related siblings", (() => {
  const r = searchThreadEntries(entries, "claude");
  const t = threadRows(r);
  return r.hits === 1 && r.related === 1
    && t.some((x) => x.row.id === "t3" && x.hit)
    && t.some((x) => x.row.id === "t4" && x.related);
})());
check("searching a session title is case-insensitive and substring fuzzy", (() => {
  const r = searchThreadEntries(entries, "SIDEBAR");
  const t = threadRows(r);
  return r.hits === 1 && t.some((x) => x.row.id === "t3" && x.hit)
    && t.some((x) => x.row.id === "t4" && x.related);
})());
check("terms are ANDed across fields", (() => {
  const r = searchThreadEntries(entries, "volt opencode");
  const t = threadRows(r);
  return r.hits === 2 && t.length === 2 && t.every((x) => x.row.spaceId !== "s-onyx");
})());
check("a session id finds its thread", (() => {
  const r = searchThreadEntries(entries, "ses_5");
  return r.hits === 1 && threadRows(r)[0].row.id === "t5";
})());
check("no match yields no rows", (() => {
  const r = searchThreadEntries(entries, "zzzz-nothing");
  return r.rows.length === 0 && r.pick.length === 0;
})());
check("the sheet reads the sidebar's full saved document, not a partial copy", (() => {
  return /setShared\("threads\.document", this\.doc\)/.test(mainSrc)
    && /const sharedDoc = shared\("threads\.document"\)/.test(mainSrc)
    && /searchRows\(\)/.test(mainSrc)
    && /const rowsNow = this\.searchRows\(\)/.test(mainSrc)
    && !/const rowsNow = this\.sync\(\)/.test(mainSrc);
})());
check("thread cards take live status from agents() so done is shown too", (() => {
  return /const statusOf = new Map\(\)/.test(mainSrc)
    && /statusOf\.get\(addr\)/.test(mainSrc)
    && /status === "done"[^\n]*bg\(t\.done\)/.test(mainSrc);
})());

console.log(failures ? `\n${failures} thread search check(s) failed` : "\nall thread search checks passed");
process.exit(failures ? 1 : 0);
