// Saved threads for the T3 Code-style sidebar.
//
// Live terminals are the source of truth while they run. A thread is the
// durable record of an agent session: what it was called, where it lived, how
// it was started and how to open it again. Shells stay live-only; the saved
// records keep the last open agent and its place across app and core restarts,
// and reopen it the way T3 Code reopens its last thread.

export const STORE_KEY = "threads.store";
export const MAX_THREADS = 200;

const SHELLS = new Set([
  "sh", "bash", "zsh", "fish", "nu", "nushell", "dash", "ksh", "tcsh", "csh",
  "elvish", "xonsh",
]);

// The agents people start from the menu, used when the live terminal's own
// command line is not known yet (for example right after a core restart).
export const AGENT_RUN = {
  claude: ["claude"],
  codex: ["codex", "--no-daemon"],
  pi: ["pi"],
  opencode: ["opencode"],
  cursor: ["agent"],
  copilot: ["copilot"],
  amp: ["amp"],
  gemini: ["gemini"],
  grok: ["grok"],
  antigravity: ["agy"],
  crush: ["crush"],
  "dsh-tui": ["dsh-tui"],
  goose: ["goose"],
  hermes: ["hermes"],
  kimi: ["kimi"],
  kiro: ["kiro-cli"],
  omp: ["omp"],
  pig: ["pig"],
  qoder: ["qodercli"],
};

export function emptyDoc() {
  return { v: 1, threads: [], open: null };
}

const strings = (value) =>
  Array.isArray(value) ? value.filter((x) => typeof x === "string" && x.length) : [];

function baseName(path) {
  const clean = String(path ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return clean.split("/").pop() ?? "";
}

function six(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : null;
}

export function programSnapshot(program) {
  if (!program || typeof program !== "object") return null;
  return {
    key: typeof program.key === "string" ? program.key : "",
    name: typeof program.name === "string" ? program.name : "",
    icon: typeof program.icon === "string" ? program.icon : null,
    tint: Boolean(program.tint),
    tile: six(program.tile) ?? (typeof program.tile === "string" ? program.tile : null),
    color: six(program.color),
    shell: Boolean(program.shell),
    agent: Boolean(program.agent),
  };
}

// A thread is an agent session, not a plain shell or editor terminal. A stale
// `app` on a shell (the agent exited, leaving the shell) is not a live agent.
export function isAgentThread(row) {
  if (!row) return false;
  const program = row.program ?? null;
  if (program?.shell) return Boolean(row.status);
  return Boolean(row.agent || program?.agent || row.status || row.app);
}

// The session id an agent reports (OSC 7501/7577 records), so a reopened
// thread can resume the same conversation instead of starting a new one.
export function sessionOf(term) {
  const records = term?.records ?? term?.report?.records;
  if (records && typeof records === "object" && !Array.isArray(records)) {
    const keys = Object.keys(records).filter(Boolean);
    if (keys.length) return keys[0];
  }
  for (const value of [term?.report?.session, term?.session, term?.session_id, term?.report?.session_id]) {
    if (typeof value === "string" && value) return value;
  }
  return null;
}

// What the terminal is actually running, without the binary's folder: the
// command someone launched when it is not a shell, else the foreground agent.
export function originalArgv(term, program) {
  const spec = strings(term?.argv);
  const foreground = strings(term?.foreground?.argv);
  if (spec.length && !SHELLS.has(baseName(spec[0]).toLowerCase())) {
    return [baseName(spec[0]), ...spec.slice(1)];
  }
  if (foreground.length && !SHELLS.has(baseName(foreground[0]).toLowerCase())) {
    return [baseName(foreground[0]), ...foreground.slice(1)];
  }
  return [];
}

// The command that reopens the agent and resumes its session when the agent
// supports it. Keeps the flags the terminal was started with (--auto, etc.).
export function launchArgv({ key, program, app, session, original, runs } = {}) {
  const k = String(key ?? program?.key ?? "").toLowerCase();
  let base = strings(original);
  if (!base.length) {
    const run = strings(runs?.[k]);
    base = run.length ? [...run] : [...(AGENT_RUN[k] ?? [])];
  }
  if (!base.length && app) base = [String(app)];
  if (!base.length && program?.name) base = [String(program.name)];
  if (!base.length) return [];
  base[0] = baseName(base[0]) || base[0];
  const cmd = base[0].toLowerCase();
  const flags = base.slice(1);
  const has = (pattern) => flags.some((arg) => pattern.test(arg));
  if (session) {
    if (k === "opencode" || cmd === "opencode") {
      if (!has(/^(--session|-s|--continue|-c)$/)) base.push("--session", session);
    } else if (k === "claude" || cmd === "claude") {
      if (!has(/^(--resume|-r|--continue|-c)$/)) base.push("--resume", session);
    } else if (k === "pi" || cmd === "pi") {
      if (!has(/^(--session|--session-id|--resume|-r|--continue|-c)$/)) base.push("--session", session);
    } else if (k === "codex" || cmd === "codex") {
      if (!flags.includes("resume")) base.push("resume", session);
    }
  }
  return base;
}

export function shellQuote(arg) {
  const s = String(arg ?? "");
  if (s && /^[A-Za-z0-9_\/.:@%+=,-]+$/.test(s)) return s;
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

export function commandString(argv) {
  return strings(argv).map(shellQuote).join(" ");
}

export function parseDoc(raw) {
  let doc = null;
  try {
    doc = JSON.parse(raw ?? "null");
  } catch {
    doc = null;
  }
  const out = emptyDoc();
  if (!doc || typeof doc !== "object") return out;
  const ids = new Set();
  for (const rec of Array.isArray(doc.threads) ? doc.threads : []) {
    if (!rec || typeof rec !== "object") continue;
    const id = typeof rec.id === "string" && rec.id ? rec.id : null;
    if (!id || ids.has(id)) continue;
    ids.add(id);
    out.threads.push({ ...rec, id });
  }
  if (typeof doc.open === "string" && ids.has(doc.open)) out.open = doc.open;
  return out;
}

const sameFolder = (a, b) => {
  const x = String(a ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const y = String(b ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return Boolean(x && y && x === y);
};

// A terminal's title before the agent has named its session reads as the
// program or a bare shell; a saved thread keeps its real title over that.
export function genericTitle(title, program, app) {
  const text = String(title ?? "").trim().toLowerCase();
  if (!text) return true;
  if (text === "shell" || text === "terminal") return true;
  if (program?.name && text === String(program.name).toLowerCase()) return true;
  if (program?.key && text === String(program.key).toLowerCase()) return true;
  if (app && text === String(app).toLowerCase()) return true;
  return false;
}

function newId(threads, row, now) {
  const ids = new Set(threads.map((t) => t.id));
  const seed = row.session ? `s:${row.session}` : `a:${row.address ?? "thread"}`;
  if (!ids.has(seed)) return seed;
  let n = 2;
  while (ids.has(`${seed}:${n}`)) n++;
  return `${seed}:${n}`;
}

function updateFromRow(rec, row, now) {
  const wasAddress = rec.address ?? null;
  const reopening = Boolean(rec.openingAt);
  const snapshot = () => JSON.stringify([
    rec.address, rec.session, rec.title, rec.spaceId, rec.tabId, rec.spaceName,
    rec.spaceFolder, rec.cwd, rec.branch, rec.machine, rec.programKey, rec.app,
    rec.argv, rec.when, rec.pinned,
  ]);
  const before = snapshot();
  rec.address = row.address ?? rec.address ?? null;
  if (row.session) rec.session = row.session;
  const incoming = typeof row.title === "string" ? row.title.trim() : "";
  if (incoming && !genericTitle(incoming, row.program, row.app)) {
    rec.title = incoming;
  } else if (!rec.title || genericTitle(rec.title, rec.program ?? row.program, rec.app ?? row.app)) {
    rec.title = incoming || rec.title || "Agent";
  }
  rec.spaceId = row.spaceId ?? rec.spaceId ?? null;
  rec.tabId = row.tabId ?? rec.tabId ?? null;
  rec.spaceName = row.spaceName || rec.spaceName || "Herdr";
  rec.spaceFolder = row.spaceFolder ?? rec.spaceFolder ?? null;
  rec.cwd = row.cwd || rec.cwd || "";
  rec.branch = row.branch ?? rec.branch ?? null;
  rec.machine = row.machine ?? rec.machine ?? null;
  rec.programKey = row.program?.key ?? rec.programKey ?? "";
  if (row.program) rec.program = programSnapshot(row.program);
  rec.app = row.app ?? rec.app ?? null;
  if (row.argv?.length) rec.argv = strings(row.argv);
  // Reopening a saved thread in a new terminal must not move its row: keep
  // the time it already had, and only follow activity while it stays in the
  // same terminal.
  if (rec.when == null || (wasAddress === row.address && !reopening)) rec.when = row.when ?? rec.when ?? now;
  row.when = rec.when;
  rec.pinned = Boolean(row.pinned);
  if (snapshot() !== before) rec.updatedAt = now;
  delete rec.openingAt;
}

function recordRow(rec, shell) {
  return {
    id: rec.address ?? rec.id,
    tid: rec.id,
    address: rec.address ?? null,
    session: rec.session ?? null,
    space: null,
    spaceId: rec.spaceId ?? null,
    tabId: rec.tabId ?? null,
    spaceFolder: rec.spaceFolder ?? null,
    spaceName: rec.spaceName || "Herdr",
    title: rec.title || "Agent",
    status: null,
    program: rec.program ?? null,
    app: rec.app ?? null,
    cwd: rec.cwd ?? "",
    branch: rec.branch ?? null,
    machine: rec.machine ?? null,
    when: rec.when ?? rec.updatedAt ?? rec.createdAt ?? 0,
    focused: false,
    pinned: Boolean(rec.pinned),
    agent: true,
    dormant: true,
    shellAt: Boolean(shell),
    argv: rec.argv ?? [],
  };
}

function trimThreads(threads, keep, now) {
  if (threads.length <= MAX_THREADS) return threads;
  const ordered = [...threads].sort((a, b) => {
    const ka = keep.has(a.id) || a.pinned ? 1 : 0;
    const kb = keep.has(b.id) || b.pinned ? 1 : 0;
    return kb - ka || (b.updatedAt ?? b.when ?? 0) - (a.updatedAt ?? a.when ?? 0);
  });
  return ordered.slice(0, MAX_THREADS);
}

// Fold this frame's live terminals into the saved document and return the rows
// both views draw: live agents, unsaved shells, and saved threads whose
// terminal is gone (or now only holds a recovered shell). One row per thread.
export function syncThreads(doc, liveRows, now = Date.now()) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  const threads = (Array.isArray(base.threads) ? base.threads : [])
    .map((rec) => ({ ...rec }))
    .filter((rec) => !(rec.program?.shell && !rec.session && (!rec.programKey || rec.programKey === "shell")));
  const rows = Array.isArray(liveRows) ? liveRows : [];
  const claimed = new Set();
  const suppressed = new Set();

  for (const row of rows) {
    row.tid = row.id;
    row.dormant = false;
    row.saved = false;
    row.shellAt = false;
    row.agent = isAgentThread(row);
  }

  for (const rec of threads) {
    if (rec.openingAt && now - rec.openingAt > 120000) delete rec.openingAt;
  }

  const findRecord = (row) => {
    if (row.session) {
      const bySession = threads.find((rec) => rec.session === row.session && !claimed.has(rec.id));
      if (bySession) return bySession;
    }
    if (row.address) {
      const byAddress = threads.find((rec) =>
        rec.address === row.address
        && !claimed.has(rec.id)
        && (!rec.session || !row.session || rec.session === row.session));
      if (byAddress) return byAddress;
    }
    for (const rec of threads) {
      if (!rec.openingAt || claimed.has(rec.id)) continue;
      if (now - rec.openingAt > 120000) continue;
      if (rec.programKey && row.program?.key && rec.programKey !== row.program.key) continue;
      if (!sameFolder(rec.cwd, row.cwd) && (rec.spaceId ?? null) !== (row.spaceId ?? null)) continue;
      if (row.created && row.created < rec.openingAt - 5000) continue;
      return rec;
    }
    return null;
  };

  for (const row of rows) {
    if (!row.agent) continue;
    let rec = findRecord(row);
    if (!rec) {
      rec = {
        id: newId(threads, row, now),
        createdAt: now,
        updatedAt: now,
        title: row.title || "Agent",
        programKey: row.program?.key ?? "",
        program: programSnapshot(row.program),
        argv: strings(row.argv),
        session: row.session ?? null,
        address: row.address ?? null,
        spaceId: row.spaceId ?? null,
        tabId: row.tabId ?? null,
        spaceName: row.spaceName || "Herdr",
        spaceFolder: row.spaceFolder ?? null,
        cwd: row.cwd ?? "",
        branch: row.branch ?? null,
        machine: row.machine ?? null,
        app: row.app ?? null,
        when: row.when ?? now,
        pinned: Boolean(row.pinned),
      };
      threads.push(rec);
      updateFromRow(rec, row, now);
    } else {
      updateFromRow(rec, row, now);
    }
    claimed.add(rec.id);
    row.tid = rec.id;
    row.title = rec.title;
    row.saved = true;
  }

  const shellsByAddress = new Map();
  for (const row of rows) {
    if (row.agent || !row.address) continue;
    if (!shellsByAddress.has(row.address)) shellsByAddress.set(row.address, row);
  }

  const dormant = [];
  for (const rec of threads) {
    if (claimed.has(rec.id)) continue;
    const shell = rec.address ? shellsByAddress.get(rec.address) : null;
    if (shell && !suppressed.has(shell.id)) {
      // A core restart turns a kept agent terminal into a shell at the same
      // address. Keep the saved thread in that slot; opening it runs the
      // agent again in this shell.
      suppressed.add(shell.id);
      rec.spaceId = shell.spaceId ?? rec.spaceId ?? null;
      rec.tabId = shell.tabId ?? rec.tabId ?? null;
      rec.spaceFolder = shell.spaceFolder ?? rec.spaceFolder ?? null;
      rec.cwd = shell.cwd || rec.cwd || "";
      rec.branch = shell.branch ?? rec.branch ?? null;
      rec.machine = shell.machine ?? rec.machine ?? null;
      rec.updatedAt = rec.updatedAt ?? now;
      dormant.push(recordRow(rec, true));
    } else {
      dormant.push(recordRow(rec, false));
    }
  }

  const out = [];
  for (const row of rows) {
    if (suppressed.has(row.id)) continue;
    out.push(row);
  }
  out.push(...dormant);

  for (const row of out) {
    if (row.dormant) continue;
    if (row.tid == null) row.tid = row.id;
  }

  // Clicking a thread only moves the focused mark, never its row: order by
  // pinned, then the thread's own time, then identity.
  out.sort((a, b) =>
    Number(b.pinned) - Number(a.pinned)
    || (b.when ?? 0) - (a.when ?? 0)
    || String(a.id).localeCompare(String(b.id)));

  const keep = new Set([...claimed, base.open].filter(Boolean));
  const kept = trimThreads(threads, keep, now);
  const open = kept.some((rec) => rec.id === base.open) ? base.open : null;
  return { doc: { v: 1, threads: kept, open }, rows: out };
}

// The focused live agent is the open thread, as T3 Code's active thread. A
// focused shell leaves the last open agent in place.
export function noteOpen(doc, focusedTerminal, rows) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  if (!focusedTerminal) return base;
  const row = (Array.isArray(rows) ? rows : []).find((r) =>
    !r.dormant && r.address === focusedTerminal && r.agent);
  if (!row?.tid || base.open === row.tid) return base;
  return { ...base, open: row.tid };
}
