// Saved sessions for the T3 Code-style sidebar.
//
// Live terminals are the source of truth while they run. A session is the
// durable record of an agent session: what it was called, where it lived, how
// it was started and how to open it again. Shells stay live-only; the saved
// records keep the last open agent and its place across app and core restarts,
// and reopen it the way T3 Code reopens its last session.

export const STORE_KEY = "sessions.store";
export const MAX_SESSIONS = 200;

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
  return { v: 1, sessions: [], open: null, hidden: [] };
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

// A session is an agent session, not a shell, editor or build runner. A stale
// `app` left on another program is not a live agent either.
export function isAgentSession(row) {
  if (!row) return false;
  const program = row.program ?? null;
  if (program?.shell) return Boolean(row.status);
  return Boolean(program?.agent || row.status);
}

// The session id an agent reports (OSC 7501/7577 records), so a reopened
// session can resume the same conversation instead of starting a new one.
function fieldString(term, names) {
  for (const source of [term, term?.report]) {
    if (!source || typeof source !== "object") continue;
    for (const name of names) {
      const value = source[name];
      if (typeof value === "string" && value) return value;
    }
  }
  return null;
}

const SESSION_FIELDS = [
  "agent_session_id", "agentSessionId", "session_id", "sessionId", "session",
  "conversation_id", "conversationId", "thread_id", "threadId",
];

export function sessionOf(term) {
  const direct = fieldString(term, SESSION_FIELDS);
  if (direct) return direct;
  for (const argv of [term?.foreground?.argv, term?.argv]) {
    const fromArgv = sessionFromArgv(argv);
    if (fromArgv) return fromArgv;
  }
  const records = term?.records ?? term?.report?.records;
  if (records && typeof records === "object" && !Array.isArray(records)) {
    const keys = Object.keys(records).filter(Boolean);
    if (keys.length) return keys[0];
  }
  return null;
}

// A resumed command line carries the session it opened (opencode --session X,
// codex resume X, ...). Reading it recovers the last known session even when
// the agent's live report is missing or idle.
export function sessionFromArgv(argv) {
  const args = strings(argv);
  if (!args.length) return null;
  const valueAfter = (index) => {
    const next = args[index + 1];
    return typeof next === "string" && !next.startsWith("-") ? next : null;
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.match(/^(--session|--session-id|--resume|--resume-id|--conversation|--thread|--continue)=(.+)$/);
    if (eq) {
      const value = eq[2];
      if (eq[1] === "--continue" || value === "latest") continue;
      return value;
    }
    if (arg === "--conversation") {
      const value = valueAfter(i);
      if (!value) continue;
      if (value === "default") {
        const agentAt = args.indexOf("--agent", i + 2);
        const agentId = agentAt >= 0 ? valueAfter(agentAt) : null;
        if (agentId) return `default:${agentId}`;
        continue;
      }
      return value;
    }
    if (["--session", "--session-id", "--resume", "--resume-id", "--thread"].includes(arg)) {
      const value = valueAfter(i);
      if (value && value !== "latest") return value;
      continue;
    }
    if (arg === "-s" || arg === "-S" || arg === "-r") {
      const value = valueAfter(i);
      if (value && value !== "latest") return value;
      continue;
    }
    if (arg === "resume" && (args[i - 1] === "codex" || i > 0)) {
      const value = valueAfter(i);
      if (value) return value;
    }
    if (arg === "continue" && args[i - 1] === "threads") {
      const value = valueAfter(i);
      if (value) return value;
    }
  }
  return null;
}

// Pi and OMP resume from their transcript path when Herdr reports one.
export function sessionPathOf(term) {
  return fieldString(term, [
    "agent_session_path", "agentSessionPath", "session_path", "sessionPath",
  ]);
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

// How each agent Herdr supports resumes a session. These follow Herdr's own
// agent_resume table and the CLIs' resume flags, so reopening a session lands
// in the same conversation rather than starting a new one.
function agentKind(key, command, program, app) {
  const names = [key, command, program?.key, program?.name, app]
    .filter((x) => typeof x === "string" && x)
    .map((x) => x.toLowerCase());
  for (const name of names) {
    if (name === "claude" || name === "claude-code" || name === "claude code") return "claude";
    if (name === "codex") return "codex";
    if (name === "opencode") return "opencode";
    if (name === "copilot" || name === "github-copilot" || name === "github copilot") return "copilot";
    if (name === "cursor" || name === "cursor-agent" || name === "agent") return "cursor";
    if (name === "agy" || name === "antigravity" || name === "antigravity-cli" || name === "antigravity_cli") return "antigravity";
    if (name === "kimi" || name === "kimi-code" || name === "kimicodecli") return "kimi";
    if (name === "kiro" || name === "kiro-cli") return "kiro";
    if (name === "qoder" || name === "qodercli") return "qodercli";
    if (name === "pi") return "pi";
    if (name === "omp" || name === "oh-my-pi" || name === "oh my pi") return "omp";
    if (name === "hermes") return "hermes";
    if (name === "grok" || name === "grok-build") return "grok";
    if (name === "mastracode" || name === "mastra code") return "mastracode";
    if (name === "devin") return "devin";
    if (name === "droid") return "droid";
    if (name === "qwen" || name === "qwen-code") return "qwen";
    if (name === "kilo" || name === "kilo-code") return "kilo";
    if (name === "letta" || name === "letta-code") return "letta";
    if (name === "gemini") return "gemini";
    if (name === "crush") return "crush";
    if (name === "amp") return "amp";
    if (name === "prime-agent" || name === "prime agent") return "prime-agent";
    if (name === "pig") return "pig";
    if (name === "dsh-tui") return "dsh-tui";
  }
  return String(key ?? program?.key ?? command ?? "").toLowerCase();
}

// The command that reopens the agent and resumes its session. Keeps the flags
// the terminal was started with (--auto, --no-daemon, etc.).
export function launchArgv({ key, program, app, session, path, original, runs } = {}) {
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
  const kind = agentKind(k, base[0], program, app);
  const command = base[0];
  const flags = base.slice(1);
  const has = (...names) => flags.some((arg) =>
    names.some((name) => arg === name || arg.startsWith(`${name}=`)));
  const trail = (args) => [command, ...flags, ...args];
  const resume = session || path;
  const noResume = () => {
    // No session id was reported or recorded: reopen the agent's last session
    // in this folder rather than starting a fresh conversation when it can.
    switch (kind) {
      case "opencode":
      case "claude":
      case "pi":
      case "omp":
      case "copilot":
      case "grok":
      case "hermes":
      case "kimi":
      case "kilo":
      case "crush":
      case "antigravity":
      case "devin":
      case "droid":
      case "qodercli":
      case "qwen":
      case "mastracode":
      case "letta":
        if (has("--continue", "-c")) return base;
        return trail(["--continue"]);
      case "cursor":
        if (flags.includes("--continue")) return ["cursor-agent", ...flags];
        return ["cursor-agent", ...flags, "--continue"];
      case "codex":
        if (flags.includes("resume")) return base;
        return trail(["resume", "--last"]);
      case "kiro":
        if (has("--resume", "-r", "--resume-id")) return base;
        return trail(["--resume"]);
      case "gemini":
        if (has("--resume", "-r")) return base;
        return trail(["--resume", "latest"]);
      case "amp":
        if (flags.includes("threads") || flags.includes("last")) return base;
        return trail(["threads", "continue", "--last"]);
      default:
        return base;
    }
  };
  if (!resume) return noResume();

  switch (kind) {
    case "opencode":
      if (!session || has("--session", "-s", "--continue", "-c")) return base;
      return trail(["--session", session]);
    case "claude":
      if (!session || has("--resume", "-r", "--continue", "-c")) return base;
      return trail(["--resume", session]);
    case "pi":
      if (!(path || session) || has("--session", "--session-id", "--resume", "-r", "--continue", "-c")) return base;
      return trail(["--session", path || session]);
    case "omp":
      if (!(path || session) || has("--resume", "-r")) return base;
      return trail([`--resume=${path || session}`]);
    case "codex":
      if (!session || flags.includes("resume")) return base;
      return trail(["resume", session]);
    case "copilot":
      if (!session || has("--resume", "-r")) return base;
      return trail([`--resume=${session}`]);
    case "devin":
    case "droid":
    case "hermes":
    case "qodercli":
    case "qwen":
    case "grok":
    case "gemini":
    case "prime-agent":
      if (!session || has("--resume", "--continue", "-c")) return base;
      return trail(["--resume", session]);
    case "kimi":
    case "kilo":
    case "crush":
      if (!session || has("--session", "-S", "--continue", "-c")) return base;
      return trail(["--session", session]);
    case "mastracode":
      if (!session || has("--thread")) return base;
      return trail(["--thread", session]);
    case "kiro":
      if (!session || has("--resume-id", "--resume", "-r")) return base;
      return trail(["--resume-id", session]);
    case "cursor":
      if (!session || has("--resume", "--continue")) return base;
      return ["cursor-agent", ...flags, "--resume", session];
    case "antigravity":
      if (!session || has("--conversation", "-r")) return base;
      return trail(["--conversation", session]);
    case "amp":
      if (!session || flags.includes("threads") || has("--continue")) return base;
      return trail(["threads", "continue", session]);
    case "letta": {
      if (!session || has("--conversation")) return base;
      if (session.startsWith("default:")) {
        const agentId = session.slice("default:".length);
        if (!agentId) return base;
        return trail(["--conversation", "default", "--agent", agentId]);
      }
      return trail(["--conversation", session]);
    }
    case "pig":
    case "dsh-tui":
      if (!session || has("--session", "--resume", "-r")) return base;
      return trail(["--session", session]);
    default:
      return noResume();
  }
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
  // Older saves called the records "threads"; keep reading them once.
  const records = Array.isArray(doc.sessions) ? doc.sessions : Array.isArray(doc.threads) ? doc.threads : [];
  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const id = typeof rec.id === "string" && rec.id ? rec.id : null;
    if (!id || ids.has(id)) continue;
    ids.add(id);
    out.sessions.push({ ...rec, id });
  }
  for (const entry of Array.isArray(doc.hidden) ? doc.hidden : []) {
    if (!entry || typeof entry !== "object") continue;
    const session = typeof entry.session === "string" && entry.session ? entry.session : null;
    const address = typeof entry.address === "string" && entry.address ? entry.address : null;
    const sid = typeof entry.sid === "string" && entry.sid ? entry.sid : null;
    if (!session && !address && !sid) continue;
    out.hidden.push({ session, address, ...(sid ? { sid } : {}), at: Number(entry.at) || 0 });
  }
  out.hidden = out.hidden.slice(-MAX_SESSIONS);
  if (typeof doc.open === "string" && ids.has(doc.open)) out.open = doc.open;
  return out;
}

function isHidden(hidden, session, address, recordId = null) {
  return (Array.isArray(hidden) ? hidden : []).some((entry) => {
    if (recordId && entry.sid && entry.sid === recordId) return true;
    if (session && entry.session && entry.session === session) return true;
    // A row with no reported session id (opencode --auto --continue) is hidden
    // by its terminal slot until a new session id shows up there.
    if (!session && address && entry.address === address) return true;
    return false;
  });
}

// Remove a session from the list for good: hide the saved record and any live
// terminal still carrying this session (or, for a plain shell card, this
// address). `sid` is the saved record id, used when the live row reports no
// session id of its own. A later agent with a new session in the same terminal
// shows again.
export function removeSession(doc, { session, address, sid: recordId } = {}, now = Date.now()) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  const hidden = (Array.isArray(base.hidden) ? base.hidden : []).map((entry) => ({ ...entry }));
  const sid = typeof session === "string" && session ? session : null;
  const addr = typeof address === "string" && address ? address : null;
  const rid = typeof recordId === "string" && recordId ? recordId : null;
  if (!sid && !addr && !rid) return base;
  const exists = hidden.some((entry) =>
    (rid && entry.sid === rid)
    || (sid && entry.session === sid)
    || (!sid && !rid && !entry.session && !entry.sid && addr && entry.address === addr));
  if (!exists) hidden.push({ session: sid, address: addr, ...(rid ? { sid: rid } : {}), at: now });
  const trimmed = hidden.slice(-MAX_SESSIONS);
  const sessions = (Array.isArray(base.sessions) ? base.sessions : [])
    .filter((rec) => !isHidden(trimmed, rec.session ?? null, rec.address ?? null, rec.id ?? null));
  const open = sessions.some((rec) => rec.id === base.open) ? base.open : null;
  return { ...base, v: 1, hidden: trimmed, sessions, open: open ?? null };
}

// Drop saved sessions whose worktree/checkout folder is gone. Missing paths
// are decided by the caller (it can check another machine); this keeps the one
// pure list update: the records leave, and an open record falls back to null.
export function dropSessions(doc, ids) {
  const drop = new Set(Array.isArray(ids) ? ids : []);
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  const all = Array.isArray(base.sessions) ? base.sessions : [];
  const sessions = all.filter((rec) => !drop.has(rec.id));
  if (sessions.length === all.length) return base;
  const open = sessions.some((rec) => rec.id === base.open) ? base.open : null;
  return { ...base, v: 1, sessions, open };
}

// Settle a session into the quiet shelf, or bring it back. Dormant saved
// sessions can carry the mark too; resuming one clears it. New work clears it
// in syncSessions. A settled open session stops being the restore target.
export function setSessionSettled(doc, sid, settled, now = Date.now()) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  if (typeof sid !== "string" || !sid) return base;
  const all = Array.isArray(base.sessions) ? base.sessions : [];
  const at = all.findIndex((rec) => rec.id === sid);
  if (at < 0) return base;
  const rec = all[at];
  if (settled) {
    if (rec.settledAt) return base;
    const sessions = all.map((r, i) => (i === at ? { ...r, settledAt: Number(now) || Date.now() } : r));
    const open = base.open === sid ? null : (base.open ?? null);
    return { ...base, v: 1, sessions, open };
  }
  if (rec.settledAt == null) return base;
  const sessions = all.map((r, i) => {
    if (i !== at) return r;
    const next = { ...r };
    delete next.settledAt;
    return next;
  });
  return { ...base, v: 1, sessions };
}

const sameFolder = (a, b) => {
  const x = String(a ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const y = String(b ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return Boolean(x && y && x === y);
};

// A terminal's title before the agent has named its session reads as the
// program or a bare shell; a saved session keeps its real title over that.
export function genericTitle(title, program, app) {
  const text = String(title ?? "").trim().toLowerCase();
  if (!text) return true;
  if (text === "shell" || text === "terminal") return true;
  if (program?.name && text === String(program.name).toLowerCase()) return true;
  if (program?.key && text === String(program.key).toLowerCase()) return true;
  if (app && text === String(app).toLowerCase()) return true;
  return false;
}

function newId(sessions, row, now) {
  const ids = new Set(sessions.map((t) => t.id));
  const seed = row.session ? `s:${row.session}` : `a:${row.address ?? "session"}`;
  if (!ids.has(seed)) return seed;
  let n = 2;
  while (ids.has(`${seed}:${n}`)) n++;
  return `${seed}:${n}`;
}

function updateFromRow(rec, row, now) {
  const wasAddress = rec.address ?? null;
  const reopening = Boolean(rec.openingAt);
  const snapshot = () => JSON.stringify([
    rec.address, rec.session, rec.sessionPath, rec.title, rec.spaceId, rec.tabId, rec.spaceName,
    rec.spaceFolder, rec.cwd, rec.branch, rec.machine, rec.programKey, rec.app,
    rec.status, rec.argv, rec.when, rec.settledAt,
  ]);
  const before = snapshot();
  rec.address = row.address ?? rec.address ?? null;
  if (row.session) rec.session = row.session;
  if (row.sessionPath) rec.sessionPath = row.sessionPath;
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
  if (row.status) rec.status = row.status;
  // New work brings a settled session back to the active cards. Looking at a
  // finished agent only moves done to idle, which is not new work.
  if (rec.settledAt && (row.status === "working" || row.status === "blocked")) {
    delete rec.settledAt;
  }
  if (row.argv?.length) rec.argv = strings(row.argv);
  // Reopening a saved session in a new terminal must not move its row: keep
  // the time it already had, and only follow activity while it stays in the
  // same terminal.
  if (rec.when == null || (wasAddress === row.address && !reopening)) rec.when = row.when ?? rec.when ?? now;
  row.when = rec.when;
  if (snapshot() !== before) rec.updatedAt = now;
  delete rec.openingAt;
}

function recordRow(rec, shell) {
  return {
    id: rec.address ?? rec.id,
    sid: rec.id,
    address: rec.address ?? null,
    session: rec.session ?? null,
    space: null,
    spaceId: rec.spaceId ?? null,
    tabId: rec.tabId ?? null,
    spaceFolder: rec.spaceFolder ?? null,
    spaceName: rec.spaceName || "Herdr",
    title: rec.title || "Agent",
    status: rec.status ?? null,
    program: rec.program ?? null,
    app: rec.app ?? null,
    cwd: rec.cwd ?? "",
    branch: rec.branch ?? null,
    machine: rec.machine ?? null,
    when: rec.when ?? rec.updatedAt ?? rec.createdAt ?? 0,
    updatedAt: rec.updatedAt ?? rec.settledAt ?? rec.createdAt ?? null,
    settled: Boolean(rec.settledAt),
    settledAt: rec.settledAt ?? null,
    focused: false,
    agent: true,
    dormant: true,
    shellAt: Boolean(shell),
    argv: rec.argv ?? [],
  };
}

function trimSessions(sessions, keep, now) {
  if (sessions.length <= MAX_SESSIONS) return sessions;
  const ordered = [...sessions].sort((a, b) => {
    const ka = keep.has(a.id) ? 1 : 0;
    const kb = keep.has(b.id) ? 1 : 0;
    return kb - ka || (b.updatedAt ?? b.when ?? 0) - (a.updatedAt ?? a.when ?? 0);
  });
  return ordered.slice(0, MAX_SESSIONS);
}

// Find an already-open session row for a saved session: same session, path,
// terminal slot, or the same meaningful title in the same program/place.
// Opening that row takes priority over starting a duplicate session.
export function matchingLiveRow(rec, rows) {
  if (!rec || !Array.isArray(rows)) return null;
  const title = typeof rec.title === "string" ? rec.title.trim().toLowerCase() : "";
  let fallback = null;
  for (const row of rows) {
    if (!row || row.dormant || !row.agent) continue;
    if (row.sid && row.sid === rec.id) return row;
    if (rec.session && row.session === rec.session) return row;
    if (rec.sessionPath && row.sessionPath === rec.sessionPath) return row;
    if (rec.session && row.session && rec.session !== row.session) continue;
    if (rec.address && row.address === rec.address) return row;
    if (title && !genericTitle(rec.title, rec.program, rec.app)
      && typeof row.title === "string" && row.title.trim().toLowerCase() === title
      && (rec.programKey ?? "") === (row.program?.key ?? "")
      && ((rec.spaceId ?? null) === (row.spaceId ?? null) || sameFolder(rec.cwd, row.cwd))) {
      return row;
    }
    // A session saved before its session id was captured is only the same
    // open session as a live agent of that program in that place when the title
    // agrees too; otherwise every old saved session of that program would open
    // the currently running one instead of resuming its own.
    const sameTitle = Boolean(title) && typeof row.title === "string"
      && row.title.trim().toLowerCase() === title;
    if (!rec.session && !rec.sessionPath && !fallback
      && sameTitle
      && rec.programKey && rec.programKey === (row.program?.key ?? "")
      && ((rec.spaceId ?? null) === (row.spaceId ?? null) || sameFolder(rec.cwd, row.cwd))) {
      fallback = row;
    }
  }
  return fallback;
}

function mergeSession(keep, drop) {
  if (!keep.session && drop.session) keep.session = drop.session;
  if (!keep.sessionPath && drop.sessionPath) keep.sessionPath = drop.sessionPath;
  if (!keep.program?.agent && drop.program?.agent) keep.program = drop.program;
  if (!keep.programKey && drop.programKey) keep.programKey = drop.programKey;
  if (!keep.app && drop.app) keep.app = drop.app;
  if (!keep.status && drop.status) keep.status = drop.status;
  if (typeof drop.title === "string" && drop.title && genericTitle(keep.title, keep.program, keep.app)
    && !genericTitle(drop.title, drop.program, drop.app)) keep.title = drop.title;
  const hasSession = (argv, session) => Boolean(session && argv?.includes(session));
  if (!keep.argv?.length
    || (keep.session && !hasSession(keep.argv, keep.session) && hasSession(drop.argv, keep.session))) {
    if (drop.argv?.length) keep.argv = [...drop.argv];
  }
  if (!keep.cwd && drop.cwd) keep.cwd = drop.cwd;
  if (!keep.spaceId && drop.spaceId) keep.spaceId = drop.spaceId;
  if (!keep.spaceName && drop.spaceName) keep.spaceName = drop.spaceName;
  if (!keep.address && drop.address) keep.address = drop.address;
  if (!keep.machine && drop.machine) keep.machine = drop.machine;
  if (drop.createdAt && (!keep.createdAt || drop.createdAt < keep.createdAt)) keep.createdAt = drop.createdAt;
  if (drop.updatedAt && (!keep.updatedAt || drop.updatedAt > keep.updatedAt)) keep.updatedAt = drop.updatedAt;
  if (drop.when && (!keep.when || drop.when < keep.when)) keep.when = drop.when;
  if (drop.settledAt && (!keep.settledAt || drop.settledAt > keep.settledAt)) keep.settledAt = drop.settledAt;
}

// One session per session and per meaningful session title: duplicates left by
// a double open, a restarted resume, or an older build collapse into the best
// record instead of showing or opening twice.
function dedupeSessions(sessions, openId) {
  const score = (rec) => (rec.id === openId ? 1000 : 0)
    + (rec.session ? 100 : 0)
    + (rec.sessionPath ? 50 : 0)
    + (rec.program?.agent ? 20 : 0)
    + (Number(rec.updatedAt ?? rec.when ?? 0) / 1e15);
  const bySession = new Map();
  let out = [];
  for (const rec of sessions) {
    const sid = rec.session;
    if (!sid) {
      out.push(rec);
      continue;
    }
    const prev = bySession.get(sid);
    if (!prev) {
      bySession.set(sid, rec);
      out.push(rec);
      continue;
    }
    if (score(rec) > score(prev)) {
      mergeSession(rec, prev);
      const at = out.indexOf(prev);
      if (at >= 0) out[at] = rec;
      bySession.set(sid, rec);
    } else {
      mergeSession(prev, rec);
    }
  }
  const byTitle = new Map();
  const sig = (rec) => {
    const title = String(rec.title ?? "").trim().toLowerCase();
    if (!title || genericTitle(rec.title, rec.program, rec.app)) return null;
    const folder = String(rec.cwd || rec.spaceFolder || "").replace(/\\/g, "/").replace(/\/+$/, "");
    return [title, folder || (rec.spaceId ?? ""), rec.programKey ?? ""].join("\u0000");
  };
  const kept = [];
  for (const rec of out) {
    const key = sig(rec);
    if (!key) {
      kept.push(rec);
      continue;
    }
    const prev = byTitle.get(key);
    if (!prev) {
      byTitle.set(key, rec);
      kept.push(rec);
      continue;
    }
    if (score(rec) > score(prev)) {
      mergeSession(rec, prev);
      const at = kept.indexOf(prev);
      if (at >= 0) kept[at] = rec;
      byTitle.set(key, rec);
    } else {
      mergeSession(prev, rec);
    }
  }
  return kept;
}

// Fold this frame's live terminals into the saved document and return the rows
// both views draw: live agents, unsaved shells, and saved sessions whose
// terminal is gone (or now only holds a recovered shell). One row per session.
export function syncSessions(doc, liveRows, now = Date.now()) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  const hidden = Array.isArray(base.hidden) ? base.hidden : [];
  const loaded = (Array.isArray(base.sessions) ? base.sessions : [])
    .map((rec) => ({ ...rec }))
    .filter((rec) => !(rec.program?.shell && !rec.session && (!rec.programKey || rec.programKey === "shell")))
    .filter((rec) => rec.program?.agent || rec.session || Boolean(AGENT_RUN[String(rec.programKey ?? "").toLowerCase()]))
    .filter((rec) => !isHidden(hidden, rec.session ?? null, rec.address ?? null, rec.id ?? null));
  const sessions = dedupeSessions(loaded, base.open ?? null);
  const rows = Array.isArray(liveRows) ? liveRows : [];
  const claimed = new Set();
  const suppressed = new Set();

  for (const row of rows) {
    row.sid = row.id;
    row.dormant = false;
    row.saved = false;
    row.shellAt = false;
    row.agent = isAgentSession(row);
  }

  // Two terminals attached to the same agent session are one session; keep the
  // focused/active one and hide the duplicate row.
  const rowWeight = (row) => (row.focused ? 2 : 0) + (row.space?.active ? 1 : 0);
  const liveBySession = new Map();
  for (const row of rows) {
    if (!row.agent || !row.session) continue;
    const prev = liveBySession.get(row.session);
    if (!prev) liveBySession.set(row.session, row);
    else if (rowWeight(row) > rowWeight(prev)) {
      prev.duplicate = true;
      liveBySession.set(row.session, row);
    } else row.duplicate = true;
  }

  for (const rec of sessions) {
    if (rec.openingAt && now - rec.openingAt > 120000) delete rec.openingAt;
  }

  const findRecord = (row) => {
    if (row.session) {
      const bySession = sessions.find((rec) => rec.session === row.session && !claimed.has(rec.id));
      if (bySession) return bySession;
    }
    if (row.address) {
      const byAddress = sessions.find((rec) =>
        rec.address === row.address
        && !claimed.has(rec.id)
        && (!rec.session || !row.session || rec.session === row.session));
      if (byAddress) return byAddress;
    }
    for (const rec of sessions) {
      if (!rec.openingAt || claimed.has(rec.id)) continue;
      if (now - rec.openingAt > 120000) continue;
      if (rec.programKey && row.program?.key && rec.programKey !== row.program.key) continue;
      if (!sameFolder(rec.cwd, row.cwd) && (rec.spaceId ?? null) !== (row.spaceId ?? null)) continue;
      if (row.created && row.created < rec.openingAt - 5000) continue;
      return rec;
    }
    if (row.agent && typeof row.title === "string" && !genericTitle(row.title, row.program, row.app)) {
      const title = row.title.trim().toLowerCase();
      const byTitle = sessions.find((rec) =>
        !claimed.has(rec.id)
        && rec.programKey === (row.program?.key ?? "")
        && (!rec.session || !row.session || rec.session === row.session)
        && (sameFolder(rec.cwd, row.cwd) || (rec.spaceId ?? null) === (row.spaceId ?? null))
        && typeof rec.title === "string"
        && rec.title.trim().toLowerCase() === title
        && !genericTitle(rec.title, rec.program, rec.app));
      if (byTitle) return byTitle;
    }
    return null;
  };

  for (const row of rows) {
    if (!row.agent || row.duplicate) continue;
    if (isHidden(hidden, row.session ?? null, row.address ?? null)) {
      row.hidden = true;
      continue;
    }
    let rec = findRecord(row);
    if (!rec) {
      rec = {
        id: newId(sessions, row, now),
        createdAt: now,
        updatedAt: now,
        title: row.title || "Agent",
        programKey: row.program?.key ?? "",
        program: programSnapshot(row.program),
        argv: strings(row.argv),
        session: row.session ?? null,
        sessionPath: row.sessionPath ?? null,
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
        status: row.status ?? null,
      };
      sessions.push(rec);
      updateFromRow(rec, row, now);
    } else {
      updateFromRow(rec, row, now);
    }
    claimed.add(rec.id);
    row.sid = rec.id;
    // A live agent that did not report its session id (`opencode --auto
    // --continue`) still is the saved record it matched: carry its session id
    // so removing the row hides the session by id too.
    if (!row.session && rec.session) row.session = rec.session;
    row.title = rec.title;
    row.saved = true;
    row.settled = Boolean(rec.settledAt);
    row.settledAt = rec.settledAt ?? null;
    row.updatedAt = rec.updatedAt ?? null;
  }

  const shellsByAddress = new Map();
  for (const row of rows) {
    if (row.agent || !row.address) continue;
    if (!shellsByAddress.has(row.address)) shellsByAddress.set(row.address, row);
  }

  const dormant = [];
  for (const rec of sessions) {
    if (claimed.has(rec.id)) continue;
    const shell = rec.address ? shellsByAddress.get(rec.address) : null;
    if (shell && !suppressed.has(shell.id)) {
      // A core restart turns a kept agent terminal into a shell at the same
      // address. Keep the saved session in that slot; opening it runs the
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
    if (!row.agent || row.duplicate) continue;
    if (suppressed.has(row.id)) continue;
    if (row.hidden || isHidden(hidden, row.session ?? null, row.address ?? null)) continue;
    out.push(row);
  }
  out.push(...dormant);

  for (const row of out) {
    if (row.dormant) continue;
    if (row.sid == null) row.sid = row.id;
  }

  // Clicking a session only moves the focused mark, never its row; the view
  // separates quiet sessions into its shelf. Keep the session's own time order.
  out.sort((a, b) =>
    (b.when ?? 0) - (a.when ?? 0)
    || String(a.id).localeCompare(String(b.id)));

  const keep = new Set([...claimed, base.open].filter(Boolean));
  const kept = trimSessions(sessions, keep, now);
  const open = kept.some((rec) => rec.id === base.open) ? base.open : null;
  return { doc: { v: 1, sessions: kept, open, hidden: hidden.slice(-MAX_SESSIONS) }, rows: out };
}

// The focused live agent is the open session, as T3 Code's active session. A
// focused shell clears it, unless that shell is the recovered slot of the open
// session itself; nothing opens in the background when a shell is focused.
export function noteOpen(doc, focusedTerminal, rows) {
  const base = doc && typeof doc === "object" ? doc : emptyDoc();
  if (!focusedTerminal) return base;
  const row = (Array.isArray(rows) ? rows : []).find((r) =>
    !r.dormant && !r.settled && r.address === focusedTerminal && r.agent);
  if (row?.sid) return base.open === row.sid ? base : { ...base, open: row.sid };
  if (!base.open) return base;
  const slot = (Array.isArray(rows) ? rows : []).find((r) =>
    r.dormant && r.shellAt && r.sid === base.open && r.address === focusedTerminal);
  return slot ? base : { ...base, open: null };
}
