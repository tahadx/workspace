// Saved threads: agents are remembered like T3 Code threads and the open one
// is reopened on start. Shells stay live-only.
//
//   node tests/threads.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.THREADS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/threads/thread-store.js"), "utf8");
const store = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

const program = { key: "opencode", name: "OpenCode", icon: "icons/opencode.svg", tint: true, shell: false, agent: true };

const agentRow = (over = {}) => ({
  id: "t2jm",
  tid: null,
  address: "t2jm",
  session: "ses_abc",
  spaceId: "sp1",
  tabId: "tb2",
  spaceName: "workspace",
  spaceFolder: "/home/taha/.config/herdr-app",
  title: "Restore open agent like t3code",
  status: "working",
  program,
  app: "opencode",
  cwd: "/home/taha/.config/herdr-app",
  branch: "main",
  machine: null,
  when: 1000,
  created: 500,
  focused: true,
  pinned: false,
  agent: true,
  argv: ["opencode", "--auto", "--session", "ses_abc"],
  ...over,
});

const shellRow = (over = {}) => ({
  id: "t2jm",
  tid: null,
  address: "t2jm",
  session: null,
  spaceId: "sp1",
  tabId: "tb2",
  spaceName: "workspace",
  title: "Shell",
  status: null,
  program: { key: "shell", name: "bash", shell: true, agent: false },
  app: null,
  cwd: "/home/taha/.config/herdr-app",
  branch: "main",
  machine: null,
  when: 2000,
  created: 500,
  focused: true,
  pinned: false,
  agent: false,
  argv: [],
  ...over,
});

check("first focus saves the live agent as a thread",
  (() => {
    const { doc } = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    return doc.threads.length === 1
      && doc.threads[0].session === "ses_abc"
      && doc.threads[0].title === "Restore open agent like t3code"
      && doc.threads[0].argv.includes("--session")
      && doc.threads[0].argv.includes("--auto");
  })());

check("a second frame updates the same saved thread instead of duplicating",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const second = store.syncThreads(first.doc, [agentRow({ title: "Renamed" })], 3000);
    return second.doc.threads.length === 1
      && second.doc.threads[0].title === "Renamed"
      && second.rows.length === 1
      && second.rows[0].tid === first.doc.threads[0].id;
  })());

check("the open thread is the focused live agent, not a focused shell",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow({ focused: false }), shellRow({ address: "t2dc", id: "t2dc" })], 2000);
    const opened = store.noteOpen(first.doc, "t2jm", first.rows);
    const shellFocus = store.noteOpen(opened, "t2dc", first.rows);
    return opened.open === first.doc.threads[0].id && shellFocus.open === opened.open;
  })());

check("saved thread stays in the list when its terminal is gone",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const { doc, rows } = store.syncThreads(first.doc, [], 4000);
    return doc.threads.length === 1
      && rows.length === 1
      && rows[0].dormant
      && rows[0].title === "Restore open agent like t3code"
      && rows[0].address === "t2jm";
  })());

check("a recovered shell holds the saved thread's slot without a duplicate card",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const { rows } = store.syncThreads(first.doc, [shellRow()], 4000);
    return rows.length === 1
      && rows[0].dormant
      && rows[0].shellAt
      && rows[0].title === "Restore open agent like t3code"
      && rows[0].program.key === "opencode";
  })());

check("other live shells still show alongside saved threads",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const other = shellRow({ id: "t2dd", address: "t2dd", spaceId: "sp2", spaceName: "cliamp", title: "Shell" });
    const { rows } = store.syncThreads(first.doc, [shellRow(), other], 4000);
    return rows.length === 2
      && rows.some((r) => r.dormant)
      && rows.some((r) => !r.dormant && r.address === "t2dd");
  })());

check("a reopened agent binds back to the saved thread by session",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const reopened = store.syncThreads(first.doc, [agentRow({ address: "t9zz", id: "t9zz", focused: true })], 5000);
    return reopened.doc.threads.length === 1
      && reopened.rows.length === 1
      && !reopened.rows[0].dormant
      && reopened.rows[0].tid === first.doc.threads[0].id
      && reopened.doc.threads[0].address === "t9zz";
  })());

check("a spawned thread with no session yet binds through its opening slot",
  (() => {
    const rec = {
      id: "a:t2jm", address: null, session: null, programKey: "opencode",
      program: store.programSnapshot(program), argv: ["opencode"], cwd: "/repo", spaceId: "sp1",
      spaceName: "workspace", title: "Old", updatedAt: 1000, openingAt: 5000,
    };
    const doc = { v: 1, threads: [rec], open: "a:t2jm" };
    const row = agentRow({ id: "t9zz", address: "t9zz", session: null, cwd: "/repo", created: 5100 });
    const { doc: next, rows } = store.syncThreads(doc, [row], 6000);
    return next.threads.length === 1
      && next.threads[0].id === "a:t2jm"
      && next.threads[0].address === "t9zz"
      && !next.threads[0].openingAt
      && rows.length === 1
      && rows[0].tid === "a:t2jm";
  })());

check("documents survive a JSON round trip and reject garbage",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const parsed = store.parseDoc(JSON.stringify(first.doc));
    const broken = store.parseDoc("{not json");
    return parsed.threads.length === 1 && parsed.threads[0].title === first.doc.threads[0].title
      && broken.threads.length === 0 && broken.open === null;
  })());

check("launch commands resume the reported session without dropping flags",
  (() => {
    const opencode = store.launchArgv({
      key: "opencode", session: "ses_abc", original: ["/usr/lib/opencode/opencode", "--auto"],
    });
    const claude = store.launchArgv({ key: "claude", session: "abc-123", original: ["claude", "--verbose"] });
    const again = store.launchArgv({ key: "opencode", session: "ses_abc", original: opencode });
    return opencode.join(" ") === "opencode --auto --session ses_abc"
      && claude.join(" ") === "claude --verbose --resume abc-123"
      && again.join(" ") === opencode.join(" ");
  })());

check("the session id is read from the terminal's records",
  (() => {
    const sid = store.sessionOf({ records: { ses_xyz: { app: "opencode", state: "working" } } });
    const none = store.sessionOf({ records: {}, argv: ["/bin/bash"] });
    return sid === "ses_xyz" && none === null;
  })());

check("original argv prefers the agent command over its shell",
  (() => {
    const fromBash = store.originalArgv(
      { argv: ["/bin/bash"], foreground: { argv: ["/usr/lib/opencode/opencode", "--auto"] } },
      program,
    );
    const direct = store.originalArgv({ argv: ["opencode", "--auto"] }, program);
    const shell = store.originalArgv({ argv: ["/bin/bash"], foreground: { argv: ["/bin/bash"] } }, { shell: true });
    return fromBash.join(" ") === "opencode --auto"
      && direct.join(" ") === "opencode --auto"
      && shell.length === 0;
  })());

check("shell commands quote paths and arguments",
  (() => {
    const out = store.commandString(["opencode", "--session", "ses_abc", "/home/taha/My Projects/app"]);
    return out === "opencode --session ses_abc '/home/taha/My Projects/app'";
  })());

check("only agent rows are saved, not plain shells or stale app labels",
  (() => {
    const stale = shellRow({ id: "t2dc", address: "t2dc", app: "opencode" });
    const { doc, rows } = store.syncThreads(store.emptyDoc(), [shellRow(), stale], 2000);
    return doc.threads.length === 0 && rows.length === 2 && rows.every((r) => !r.dormant);
  })());

check("a reopened thread keeps its saved title over a generic program title",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const savedTitle = first.doc.threads[0].title;
    const generic = store.syncThreads(
      first.doc,
      [agentRow({ title: "opencode", address: "t9zz", id: "t9zz" })],
      5000,
    );
    const still = generic.doc.threads[0].title === savedTitle && generic.rows[0].title === savedTitle;
    const real = store.syncThreads(
      generic.doc,
      [agentRow({ title: "Fix the login bug", address: "t9zz", id: "t9zz" })],
      6000,
    );
    return still
      && real.doc.threads[0].title === "Fix the login bug"
      && real.rows[0].title === "Fix the login bug";
  })());

check("a dormant thread keeps its saved title in the list",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const { rows } = store.syncThreads(first.doc, [shellRow()], 4000);
    const { rows: gone } = store.syncThreads(first.doc, [], 4000);
    return rows[0].title === "Restore open agent like t3code"
      && gone[0].title === "Restore open agent like t3code";
  })());

check("clicking a thread moves focus but never its row",
  (() => {
    const a = agentRow({ id: "t1", address: "t1", session: "ses_1", title: "Alpha", when: 1000, focused: false });
    const b = agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: true });
    const first = store.syncThreads(store.emptyDoc(), [a, b], 5000);
    const order = (rows) => rows.map((r) => r.address).join(",");
    const before = order(first.rows);
    const clicked = store.syncThreads(
      first.doc,
      [
        agentRow({ id: "t1", address: "t1", session: "ses_1", title: "Alpha", when: 1000, focused: true }),
        agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: false }),
      ],
      6000,
    );
    return before === "t2,t1" && order(clicked.rows) === before
      && clicked.rows.find((r) => r.address === "t1").focused;
  })());

check("reopening a saved thread in a new terminal keeps its list slot",
  (() => {
    const a = agentRow({ id: "t1", address: "t1", session: "ses_1", title: "Alpha", when: 1000, focused: false });
    const b = agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: true });
    const first = store.syncThreads(store.emptyDoc(), [a, b], 5000);
    const reopened = store.syncThreads(
      first.doc,
      [
        agentRow({ id: "t9", address: "t9", session: "ses_1", title: "Alpha", when: 9000, created: 8900, focused: true }),
        agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: false }),
      ],
      10000,
    );
    return reopened.rows.map((r) => r.session).join(",") === "ses_2,ses_1"
      && reopened.rows.find((r) => r.session === "ses_1").when === 1000;
  })());

check("reopening in the same recovered shell also keeps its slot",
  (() => {
    const a = agentRow({ id: "t1", address: "t1", session: "ses_1", title: "Alpha", when: 1000, focused: false });
    const b = agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: true });
    const first = store.syncThreads(store.emptyDoc(), [a, b], 5000);
    const old = first.doc.threads.find((t) => t.session === "ses_1");
    old.openingAt = 7000;
    const reopened = store.syncThreads(
      first.doc,
      [
        agentRow({ id: "t1", address: "t1", session: "ses_1", title: "Alpha", when: 9000, focused: true }),
        agentRow({ id: "t2", address: "t2", session: "ses_2", title: "Beta", when: 2000, focused: false }),
      ],
      10000,
    );
    return reopened.rows.map((r) => r.session).join(",") === "ses_2,ses_1"
      && reopened.rows.find((r) => r.session === "ses_1").when === 1000
      && !reopened.doc.threads.find((t) => t.session === "ses_1").openingAt;
  })());

console.log(failures ? `\n${failures} threads check(s) failed` : "all threads checks passed");
process.exit(failures ? 1 : 0);
