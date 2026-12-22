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

check("the open thread is the focused live agent; focusing a shell clears it",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow({ focused: false }), shellRow({ address: "t2dc", id: "t2dc" })], 2000);
    const opened = store.noteOpen(first.doc, "t2jm", first.rows);
    const shellFocus = store.noteOpen(opened, "t2dc", first.rows);
    return opened.open === first.doc.threads[0].id && shellFocus.open === null;
  })());

check("a recovered shell in the open thread's own slot keeps it open for restore",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const opened = store.noteOpen(first.doc, "t2jm", first.rows);
    const recovered = store.syncThreads(opened, [shellRow()], 4000);
    const after = store.noteOpen(recovered.doc, "t2jm", recovered.rows);
    return after.open === opened.open;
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

check("plain live shells never show in the thread list",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const other = shellRow({ id: "t2dd", address: "t2dd", spaceId: "sp2", spaceName: "cliamp", title: "Shell" });
    const { rows } = store.syncThreads(first.doc, [shellRow(), other], 4000);
    return rows.length === 1
      && rows[0].dormant
      && rows.every((r) => r.dormant || r.agent);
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

check("every agent Herdr supports resumes its own session",
  (() => {
    const forms = [
      ["claude", ["claude", "--verbose"], "claude --verbose --resume sid"],
      ["codex", ["codex", "--no-daemon"], "codex --no-daemon resume sid"],
      ["pi", ["pi"], "pi --session /tmp/pi-session.jsonl"],
      ["opencode", ["opencode", "--auto"], "opencode --auto --session sid"],
      ["cursor", ["agent"], "cursor-agent --resume sid"],
      ["copilot", ["copilot"], "copilot --resume=sid"],
      ["devin", ["devin"], "devin --resume sid"],
      ["droid", ["droid"], "droid --resume sid"],
      ["kimi", ["kimi", "--yolo"], "kimi --yolo --session sid"],
      ["mastracode", ["mastracode"], "mastracode --thread sid"],
      ["omp", ["omp"], "omp --resume=sid"],
      ["hermes", ["hermes"], "hermes --resume sid"],
      ["qoder", ["qodercli"], "qodercli --resume sid"],
      ["qwen", ["qwen"], "qwen --resume sid"],
      ["kilo", ["kilo"], "kilo --session sid"],
      ["antigravity", ["agy"], "agy --conversation sid"],
      ["grok", ["grok"], "grok --resume sid"],
      ["letta", ["letta"], "letta --conversation sid"],
      ["letta", ["letta"], "letta --conversation default --agent agent-7"],
      ["kiro", ["kiro-cli"], "kiro-cli --resume-id sid"],
      ["gemini", ["gemini"], "gemini --resume sid"],
      ["amp", ["amp"], "amp threads continue sid"],
      ["crush", ["crush"], "crush --session sid"],
      ["prime-agent", ["prime-agent"], "prime-agent --resume sid"],
    ];
    return forms.every(([key, original, want]) => {
      const session = want.startsWith("letta --conversation default") ? "default:agent-7" : "sid";
      const path = key === "pi" ? "/tmp/pi-session.jsonl" : null;
      const got = store.launchArgv({ key, session, path, original });
      return got.join(" ") === want;
    });
  })());

check("resumed launch commands are not duplicated when saved again",
  (() => {
    const opencode = store.launchArgv({ key: "opencode", session: "ses_abc", original: ["opencode", "--auto"] });
    const again = store.launchArgv({ key: "opencode", session: "ses_abc", original: opencode });
    const codex = store.launchArgv({ key: "codex", session: "sid", original: ["codex", "--no-daemon"] });
    const codexAgain = store.launchArgv({ key: "codex", session: "sid", original: codex });
    return again.join(" ") === opencode.join(" ") && codexAgain.join(" ") === codex.join(" ");
  })());

check("the last known session is read from the agent's command line",
  (() => {
    const opencode = store.sessionOf({
      foreground: { argv: ["/usr/lib/opencode/opencode", "--auto", "--session", "ses_abc"] },
    });
    const codex = store.sessionOf({ argv: ["codex", "--no-daemon", "resume", "codex-123"] });
    const copilot = store.sessionOf({ foreground: { argv: ["copilot", "--resume=cop-9"] } });
    const letta = store.sessionOf({
      foreground: { argv: ["letta", "--conversation", "default", "--agent", "agent-7"] },
    });
    const fresh = store.sessionOf({ foreground: { argv: ["opencode", "--auto"] } });
    return opencode === "ses_abc"
      && codex === "codex-123"
      && copilot === "cop-9"
      && letta === "default:agent-7"
      && fresh === null;
  })());

check("an unknown session opens the last session instead of starting fresh",
  (() => {
    const forms = [
      ["opencode", ["opencode", "--auto"], "opencode --auto --continue"],
      ["claude", ["claude"], "claude --continue"],
      ["pi", ["pi"], "pi --continue"],
      ["omp", ["omp"], "omp --continue"],
      ["codex", ["codex", "--no-daemon"], "codex --no-daemon resume --last"],
      ["cursor", ["agent"], "cursor-agent --continue"],
      ["copilot", ["copilot"], "copilot --continue"],
      ["grok", ["grok"], "grok --continue"],
      ["hermes", ["hermes"], "hermes --continue"],
      ["kimi", ["kimi", "--yolo"], "kimi --yolo --continue"],
      ["kiro", ["kiro-cli"], "kiro-cli --resume"],
      ["gemini", ["gemini"], "gemini --resume latest"],
      ["amp", ["amp"], "amp threads continue --last"],
      ["crush", ["crush"], "crush --continue"],
      ["antigravity", ["agy"], "agy --continue"],
    ];
    return forms.every(([key, original, want]) =>
      store.launchArgv({ key, original }).join(" ") === want);
  })());

check("the session id is read from records and report fields",
  (() => {
    const sid = store.sessionOf({ records: { ses_xyz: { app: "opencode", state: "working" } } });
    const reported = store.sessionOf({ report: { agent_session_id: "u-1" } });
    const path = store.sessionPathOf({ report: { agent_session_path: "/tmp/p.jsonl" } });
    const none = store.sessionOf({ records: {}, argv: ["/bin/bash"] });
    return sid === "ses_xyz" && reported === "u-1"
      && path === "/tmp/p.jsonl" && none === null;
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

check("only agent rows are saved or shown, not shells or build runners with a stale app label",
  (() => {
    const staleShell = shellRow({ id: "t2dc", address: "t2dc", app: "opencode" });
    const staleMake = agentRow({
      id: "t2k0", address: "t2k0", session: null, status: null, app: "opencode", agent: false,
      program: { key: "make", name: "Make", icon: "icons/make.svg", shell: false, agent: false },
      argv: ["make", "run"],
    });
    const { doc, rows } = store.syncThreads(store.emptyDoc(), [shellRow(), staleShell, staleMake], 2000);
    return doc.threads.length === 0 && rows.length === 0;
  })());

check("a stale saved non-agent record is pruned from the store",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    first.doc.threads.push({
      id: "a:t2k0", address: "t2k0", title: "OpenCode", programKey: "make", app: "opencode",
      program: { key: "make", name: "Make", shell: false, agent: false }, argv: ["make", "run"], when: 1000,
    });
    const { doc, rows } = store.syncThreads(first.doc, [agentRow()], 3000);
    return doc.threads.length === 1 && doc.threads[0].programKey === "opencode"
      && rows.length === 1 && rows[0].program.key === "opencode";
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

check("removing a thread hides its saved record and live terminal",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const opened = { ...first.doc, open: first.doc.threads[0].id };
    const removed = store.removeThread(opened, { session: "ses_abc", address: "t2jm" }, 3000);
    const live = store.syncThreads(removed, [agentRow()], 4000);
    const shell = store.syncThreads(removed, [shellRow()], 4000);
    return removed.threads.length === 0
      && removed.hidden.length === 1
      && removed.open === null
      && live.rows.length === 0
      && live.doc.threads.length === 0
      && shell.rows.length === 0;
  })());

check("a removed session stays hidden but a new session in the same terminal shows",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const removed = store.removeThread(first.doc, { session: "ses_abc", address: "t2jm" }, 3000);
    const fresh = store.syncThreads(
      removed,
      [agentRow({ id: "t9", address: "t9", session: "ses_new", title: "New work", when: 5000 })],
      6000,
    );
    return fresh.rows.length === 1
      && fresh.rows[0].session === "ses_new"
      && fresh.doc.threads.length === 1
      && fresh.rows[0].title === "New work";
  })());

check("removing a shell card hides its terminal without hiding a future agent there",
  (() => {
    const removed = store.removeThread(store.emptyDoc(), { session: null, address: "t2jm" }, 3000);
    const shell = store.syncThreads(removed, [shellRow()], 4000);
    const agent = store.syncThreads(removed, [agentRow()], 4000);
    const round = store.parseDoc(JSON.stringify(removed));
    return shell.rows.length === 0
      && agent.rows.length === 1
      && agent.rows[0].session === "ses_abc"
      && round.hidden.length === 1
      && round.hidden[0].address === "t2jm";
  })());

check("two live terminals on the same session make one thread row",
  (() => {
    const a = agentRow({ id: "t1", address: "t1", session: "ses_same", focused: false, when: 1000 });
    const b = agentRow({ id: "t2", address: "t2", session: "ses_same", focused: true, when: 2000 });
    const { doc, rows } = store.syncThreads(store.emptyDoc(), [a, b], 3000);
    return rows.length === 1
      && doc.threads.length === 1
      && rows[0].address === "t2"
      && rows[0].tid === doc.threads[0].id;
  })());

check("duplicate saved records for one session collapse into one thread",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const doc = JSON.parse(JSON.stringify(first.doc));
    const dup = { ...doc.threads[0], id: "a:t2jm", address: "t2jm", title: "Agent", argv: ["opencode"], updatedAt: 1000 };
    doc.threads.push(dup);
    const next = store.syncThreads(doc, [], 3000);
    return next.doc.threads.length === 1
      && next.rows.length === 1
      && next.doc.threads[0].session === "ses_abc"
      && next.doc.threads[0].title === "Restore open agent like t3code";
  })());

check("a title-only duplicate without a session folds into the known session thread",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const doc = JSON.parse(JSON.stringify(first.doc));
    doc.threads.push({
      ...doc.threads[0], id: "a:t9", address: "t9", session: null, argv: ["opencode", "--continue"], updatedAt: 2500,
    });
    const next = store.syncThreads(doc, [], 3000);
    return next.doc.threads.length === 1
      && next.rows.length === 1
      && next.doc.threads[0].session === "ses_abc";
  })());

check("two duplicate title-only threads make one row",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow()], 2000);
    const doc = JSON.parse(JSON.stringify(first.doc));
    const base = { ...doc.threads[0], session: null };
    doc.threads = [
      { ...base, id: "a:t1", address: "t1", updatedAt: 1000 },
      { ...base, id: "a:t2", address: "t2", updatedAt: 2500 },
    ];
    const next = store.syncThreads(doc, [], 3000);
    return next.doc.threads.length === 1
      && next.rows.length === 1
      && next.doc.threads[0].id === "a:t2";
  })());

check("opening a saved thread focuses an already-open matching thread",
  (() => {
    const rec = {
      id: "a:t1", address: "t1", session: null, sessionPath: null,
      title: "Fix the login bug", programKey: "opencode",
      program: { key: "opencode", name: "OpenCode", agent: true },
      spaceId: "sp1", cwd: "/repo",
    };
    const sameSession = store.matchingLiveRow({ ...rec, session: "ses_1" }, [
      { id: "t9", tid: "s:ses_1", address: "t9", session: "ses_1", title: "Renamed",
        program: { key: "opencode", name: "OpenCode", agent: true }, spaceId: "sp2", cwd: "/other",
        agent: true, dormant: false },
    ]);
    const sameTitle = store.matchingLiveRow(rec, [
      { id: "t8", tid: "a:t8", address: "t8", session: null,
        title: "Fix the login bug", program: { key: "opencode", name: "OpenCode", agent: true },
        spaceId: "sp1", cwd: "/repo", agent: true, dormant: false },
    ]);
    const other = store.matchingLiveRow(rec, [
      { id: "t7", tid: "a:t7", address: "t7", session: null,
        title: "Other work", program: { key: "opencode", name: "OpenCode", agent: true },
        spaceId: "sp2", cwd: "/other", agent: true, dormant: false },
    ]);
    const differentSession = store.matchingLiveRow({ ...rec, session: "ses_1" }, [
      { id: "t6", tid: "s:ses_2", address: "t6", session: "ses_2", title: "Fix the login bug",
        program: { key: "opencode", name: "OpenCode", agent: true }, spaceId: "sp1", cwd: "/repo",
        agent: true, dormant: false },
    ]);
    const unknownSamePlace = store.matchingLiveRow(rec, [
      { id: "t5", tid: "a:t5", address: "t5", session: null, title: "Renamed session",
        program: { key: "opencode", name: "OpenCode", agent: true }, spaceId: "sp1", cwd: "/repo",
        agent: true, dormant: false },
    ]);
    return sameSession?.address === "t9" && sameTitle?.address === "t8"
      && other === null && differentSession === null && unknownSamePlace?.address === "t5";
  })());

check("a live agent with the same title and place binds to the saved thread instead of a second one",
  (() => {
    const first = store.syncThreads(store.emptyDoc(), [agentRow({ session: null, argv: ["opencode", "--auto"] })], 2000);
    const again = store.syncThreads(
      first.doc,
      [agentRow({ id: "t9", address: "t9", session: null, argv: ["opencode", "--auto"], created: 2500 })],
      3000,
    );
    return again.doc.threads.length === 1
      && again.rows.length === 1
      && again.rows[0].tid === first.doc.threads[0].id;
  })());

console.log(failures ? `\n${failures} threads check(s) failed` : "all threads checks passed");
process.exit(failures ? 1 : 0);
