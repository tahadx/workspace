// The shared workspace engine: the sticky worktree record, the persisted
// worktree order, and the machine-scoped index `space.move` takes.
//
// The failures this guards against:
//
//   1. A worktree detached from its repo when its shell `cd`ed into the main
//      checkout, a subfolder, or a folder with no repo at all.
//   2. A nested worktree reorder went through `space.move`, which moves spaces,
//      not checkouts — corrupting Herdr's global order.
//   3. A drop row's visual position was passed to `space.move` as if it were an
//      index in the raw `spaces()` array, so a filtered or multi-machine list
//      moved the wrong space.
//
//   node tests/engine.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.ENGINE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/agents-list/workspace-engine.js"), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

// A top-level function, from `export function name(` to its closing brace.
function lift(name) {
  const at = src.indexOf(`export function ${name}(`);
  if (at < 0) throw new Error(`no function ${name}`);
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1).replace(/^export /, "");
  }
  throw new Error(`unbalanced ${name}`);
}
const constant = (name) => {
  const at = src.indexOf(`export const ${name} =`);
  if (at < 0) throw new Error(`no const ${name}`);
  const end = src.indexOf(";", at) + 1;
  return src.slice(at, end).replace(/^export /, "");
};

const norm = (p) => (p ?? "").replace(/\\/g, "/");
const tidyPath = (p) => norm(p).replace(/\/+$/, "");
const base = (p) => tidyPath(p).split("/").pop() ?? "";

function engine(pinned = false) {
  const workspace = { spacePins: {}, order: {}, dirty: false };
  const factory = new Function("workspace", "tidyPath", "base", "place", "inside", "norm", "panes", "isPinned", "agentFolders", "listedCheckouts",
    `const asObject = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
     ${constant("RANK")}
     ${lift("spaceRecord")}
     ${lift("noteSpaceRecord")}
     ${lift("pinSpace")}
     ${lift("orderOf")}
     ${lift("orderedPaths")}
     ${lift("movePathWithin")}
     ${lift("machineIndexOf")}
     ${lift("orderedPlaces")}
     return { spaceRecord, noteSpaceRecord, pinSpace, orderOf, orderedPaths, movePathWithin, machineIndexOf, orderedPlaces };`);
  // The tests pass a pane snapshot explicitly; `place` mirrors the engine rule.
  const at = (s, ps) => (ps ?? []).find((p) => p.tab === s.tabs?.[0]?.id)?.cwd ?? s.folder ?? null;
  return { workspace, api: factory(workspace, tidyPath, base, at,
    new Function("norm", `${constant("inside")}; return inside;`)(norm), norm, () => [], () => pinned, () => new Map(), () => []) };
}

const space = { id: "s1", name: "wt", machine: null, folder: "/repo/.herdr/worktrees/repo/feat" };
const MAIN = "/home/me/repo";
const WT = "/home/me/.herdr/worktrees/repo/feat";
const key = (main) => `\u001f${main}`;

// ---- a read of the checkout pins the space --------------------------------
{
  const { workspace, api } = engine();
  api.pinSpace(space, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true });
  const rec = api.spaceRecord(space);
  check("a linked read pins the space to its repo",
    rec?.groupKey === key(MAIN) && rec?.worktreePath === WT && rec?.isWorktree === true && rec?.branch === "feat",
    JSON.stringify(rec));
  check("the record is written once, and a repeat changes nothing",
    api.noteSpaceRecord(space, { ...rec }) === false && Object.keys(workspace.spacePins).length === 1);
}

// ---- the shell wanders off -------------------------------------------------
{
  const { api } = engine();
  api.pinSpace(space, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true });
  // cd into the main checkout: same repo, different toplevel.
  api.pinSpace(space, { key: key(MAIN), main: MAIN, root: MAIN, branch: "main", linked: false });
  let rec = api.spaceRecord(space);
  check("cd into the main checkout keeps the worktree (and its branch)",
    rec?.worktreePath === WT && rec?.isWorktree === true && rec?.branch === "feat",
    JSON.stringify(rec));
  // cd into an ordinary subfolder of the checkout: root is still the checkout.
  api.pinSpace(space, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true });
  // Not a repo at all: keep the record.
  api.pinSpace(space, null);
  rec = api.spaceRecord(space);
  check("a folder with no repo keeps the record", rec?.worktreePath === WT, JSON.stringify(rec));
  // A completely different repository root: re-evaluate.
  api.pinSpace(space, { key: key("/other/repo"), main: "/other/repo", root: "/other/repo", branch: "main", linked: false });
  rec = api.spaceRecord(space);
  check("a different repository root re-pins the space",
    rec?.groupKey === key("/other/repo") && rec?.isWorktree === false && rec?.worktreePath === null,
    JSON.stringify(rec));
}

// ---- a pinned worktree keeps its place wherever the shell goes -------------
{
  const { api } = engine(true);
  const other = "/home/me/elsewhere/repo/feat2";
  // Made in the main checkout, then used in the worktree — the reel space that
  // demoted itself on a `cd`, taking the repo's worktree list with it.
  const at = { id: "p1", name: "reel", machine: null, folder: MAIN, tabs: [{ id: "t" }] };
  const ps = (cwd) => [{ tab: "t", terminal: "t7", cwd }];
  api.pinSpace(at, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true }, ps(WT));
  let rec = api.spaceRecord(at);
  check("a pinned space reads its checkout while it stands in the worktree",
    rec?.worktreePath === WT && rec?.isWorktree === true, JSON.stringify(rec));
  // The pinned shell cd's into the main checkout: the pin keeps its checkout.
  api.pinSpace(at, { key: key(MAIN), main: MAIN, root: MAIN, branch: "main", linked: false }, ps(MAIN));
  rec = api.spaceRecord(at);
  check("a pinned worktree stays its checkout across a cd into the main checkout",
    rec?.worktreePath === WT && rec?.isWorktree === true && rec?.branch === "feat",
    JSON.stringify(rec));
  // A subfolder of the main checkout reads the same way.
  api.pinSpace(at, { key: key(MAIN), main: MAIN, root: MAIN, branch: "main", linked: false }, ps(`${MAIN}/internal`));
  rec = api.spaceRecord(at);
  check("a pinned worktree stays its checkout across a cd into a subfolder",
    rec?.worktreePath === WT && rec?.isWorktree === true, JSON.stringify(rec));
  // Another repository, a folder with no repo: the pinned checkout is still the place.
  api.pinSpace(at, { key: key("/other/repo"), main: "/other/repo", root: "/other/repo", branch: "main", linked: false },
    ps("/other/repo"));
  rec = api.spaceRecord(at);
  check("a pinned worktree keeps its checkout in another repository",
    rec?.groupKey === key(MAIN) && rec?.worktreePath === WT && rec?.isWorktree === true,
    JSON.stringify(rec));
  // A different checkout of its own repo is where the shell really is: follow it.
  api.pinSpace(at, { key: key(MAIN), main: MAIN, root: other, branch: "feat2", linked: true }, ps(other));
  rec = api.spaceRecord(at);
  check("a pinned worktree follows a move into another checkout of its repo",
    rec?.worktreePath === other && rec?.branch === "feat2" && rec?.isWorktree === true,
    JSON.stringify(rec));
}

// ---- worktree order is per repo, never Herdr's space order -----------------
{
  const { workspace, api } = engine();
  const g = key(MAIN);
  const drawn = [WT, `${WT}2`, `${WT}3`];
  const next = api.movePathWithin(g, drawn, `${WT}3`, WT, 0);
  check("a worktree moves before its target in the drawn list",
    JSON.stringify(next) === JSON.stringify([`${WT}3`, WT, `${WT}2`]), JSON.stringify(next));
  check("the order is persisted per repo", JSON.stringify(workspace.order[g]) === JSON.stringify(next));
  const ordered = api.orderedPaths(g, [{ path: WT }, { path: `${WT}2` }, { path: `${WT}3` }], (x) => x.path);
  check("both views draw that order",
    JSON.stringify(ordered.map((x) => x.path)) === JSON.stringify(next), JSON.stringify(ordered));
  check("a path with no saved place keeps scan order after the saved ones",
    JSON.stringify(api.orderedPaths(g, [{ path: "/new" }, { path: WT }], (x) => x.path).map((x) => x.path))
      === JSON.stringify([WT, "/new"]));
}

// ---- one order for the sidebar and the sheet ------------------------------
{
  const { api } = engine();
  const all = [
    { id: "idle1", name: "idle one", status: "idle" },
    { id: "work", name: "working", status: "working" },
    { id: "pinB", name: "pinned idle", status: "idle" },
    { id: "blocked", name: "blocked", status: "blocked" },
    { id: "done", name: "done", status: "done" },
    { id: "pinA", name: "pinned done", status: "done" },
    { id: "idle2", name: "idle two", status: "idle" },
  ];
  const pins = [{ s: { id: "pinA" } }, { s: { id: "pinB" } }, { s: null, id: "gone" }];
  const got = api.orderedPlaces(all, pins).map((s) => s.id);
  check("places read pinned first, then needs you, done, working, idle",
    JSON.stringify(got) === JSON.stringify(["pinA", "pinB", "blocked", "done", "work", "idle1", "idle2"]),
    JSON.stringify(got));
  check("the app's order holds inside a group",
    api.orderedPlaces(all, []).map((s) => s.id).join(",") === "blocked,done,pinA,work,idle1,pinB,idle2",
    JSON.stringify(api.orderedPlaces(all, []).map((s) => s.id)));
  check("a pin whose place is gone does not drop a place",
    api.orderedPlaces(all, [{ s: null, id: "gone" }]).length === all.length);
  check("a missing status reads as idle",
    api.orderedPlaces([{ id: "unknown" }, { id: "idle", status: "idle" }], []).map((s) => s.id).join(",") === "unknown,idle");
}

// ---- space.move takes a machine-scoped position ----------------------------
{
  const { api } = engine();
  const all = [
    { id: "a", machine: null }, { id: "b", machine: "vps" },
    { id: "c", machine: null }, { id: "d", machine: null },
  ];
  check("the local drop row maps to its place in the local block",
    api.machineIndexOf(all, null, "d") === 3, String(api.machineIndexOf(all, null, "d")));
  check("another machine's row maps inside that machine's block",
    api.machineIndexOf(all, "vps", "b") === 1, String(api.machineIndexOf(all, "vps", "b")));
  check("a row of another machine is not a local index",
    api.machineIndexOf(all, null, "b") === null);
}

// ---- the sheet's open path runs no git ------------------------------------
{
  const palette = readFileSync(join(root, "mods/agents-list/palette.js"), "utf8");
  const at = palette.indexOf("  init(_props, cx) {");
  const end = palette.indexOf("\n  }", at) + 4;
  const init = palette.slice(at, end);
  check("opening the sheet asks for no git", !init.includes("askGit") && !init.includes("this.load("), init.slice(0, 80));
  check("the sheet hydrates the shared picture first",
    /this\.initShared\([^)]*\);/.test(init));
  check("a space's checkout comes from the sticky record first",
    /checkoutRecord\(s, ps\) \{\n    const rec = checkoutRecordOf\(s\);\n    if \(rec\) return rec;/.test(src));
  check("worktree identity is the record, not a folder prefix",
    /isWorktree\(s\) \{\n    if \(!s\) return false;\n    const rec = spaceRecord\(s\);\n    if \(rec\) return Boolean\(rec\.isWorktree\);/.test(src));
  // Ctrl+J/K arrive as a shared write from the sidebar; another copy's write does
  // not repaint this view, so the consumer must notice it without one.
  check("the handed-back walk notices a signal from another copy",
    /this\.walkTick = cx\.timer\.every\(16,/.test(src) && /this\.walkSeen = this\.walkMark;/.test(src));
  check("the sheet subscribes its walk channel on open",
    /this\.watchWalk\(cx, true, "search\.move"\);/.test(palette));
}

// ---- a new space from a worktree is the repo's place -----------------------
{
  const inside = new Function("norm", `${constant("inside")}; return inside;`)(norm);
  const newSpaceFolder = new Function("spaceRecord", "place", "inside", "norm",
    `${lift("newSpaceFolder")}; return newSpaceFolder;`)(
    (s) => s.record ?? null,
    (s, ps) => (ps ?? []).find((p) => p.focused)?.cwd ?? s.live ?? s.folder,
    inside, norm);
  const wt = "/home/me/worktrees/reel/typing";
  const active = { id: "w", name: "typing", active: true, machine: null, folder: wt,
    record: { isWorktree: true, main: "/home/me/repo", worktreePath: wt, root: wt } };
  const at = (cwd) => [{ focused: true, cwd }];
  check("a new space from a worktree starts at the repo's main checkout",
    newSpaceFolder([active], at(`${wt}/src`))?.folder === "/home/me/repo",
    JSON.stringify(newSpaceFolder([active], at(`${wt}/src`))));
  check("a shell that cd'd out of the checkout keeps Herdr's default",
    newSpaceFolder([active], at("/home/me/repo")) === null);
  check("a plain space keeps Herdr's default",
    newSpaceFolder([{ ...active, record: { isWorktree: false, main: "/home/me/repo" } }], at(wt)) === null);
  check("no record yet leaves the default alone",
    newSpaceFolder([{ ...active, record: null }], at(wt)) === null);
}

// ---- a stale checkout record gives the repo back its place ------------------
{
  const { api } = engine();
  const mainSpace = { id: "m", folder: MAIN, tabs: [{ id: "t" }] };
  const held = { id: "w", folder: WT, tabs: [{ id: "t" }] };
  const read = { key: key(MAIN), main: MAIN, root: MAIN, branch: "main", linked: false };
  const ps = [{ tab: "t", terminal: "t7", cwd: MAIN }];
  // A space made in the main checkout, once recorded as a worktree, is a main
  // place again — otherwise no space is left to hold that repo's checkouts.
  api.pinSpace(mainSpace, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true }, ps);
  api.pinSpace(mainSpace, read, ps);
  let rec = api.spaceRecord(mainSpace);
  check("a space made in the main checkout re-pins when its agent comes back",
    rec?.isWorktree === false && rec?.worktreePath === null, JSON.stringify(rec));
  // A real worktree space whose shell wanders out still keeps its checkout.
  api.pinSpace(held, { key: key(MAIN), main: MAIN, root: WT, branch: "feat", linked: true }, ps);
  api.pinSpace(held, read, ps);
  rec = api.spaceRecord(held);
  check("a worktree space keeps its checkout after cd into the main checkout",
    rec?.isWorktree === true && rec?.worktreePath === WT && rec?.branch === "feat", JSON.stringify(rec));
  // An agent that moved to a different worktree re-pins to that one.
  const other = "/home/me/.herdr/worktrees/repo/fix";
  api.pinSpace(held, { key: key(MAIN), main: MAIN, root: other, branch: "fix", linked: true },
    [{ tab: "t", terminal: "t7", cwd: other }]);
  rec = api.spaceRecord(held);
  check("moving into another worktree of the same repo re-pins the space",
    rec?.worktreePath === other && rec?.branch === "fix", JSON.stringify(rec));
}

// ---- a space at the repo's main checkout is not its agent's worktree --------
{
  const SEP = "\u001f";
  const MAIN = "/home/me/repo";
  const WT = "/home/me/repo-feat";
  const s = { id: "s", folder: "/home/me/start", tabs: [{ id: "t" }] };
  const prev = { groupKey: SEP + MAIN, main: MAIN, worktreePath: WT, root: WT, branch: "feat", isWorktree: true };
  const ps = [{ tab: "t", terminal: "t7", cwd: MAIN }];
  let wrote = null;
  const pin = new Function("spaceRecord", "noteSpaceRecord", "place", "norm", "tidyPath", "inside", "isPinned", "agentFolders", "listedCheckouts", "SEP", "panes",
    `${lift("pinSpace")}; return pinSpace;`)(
    () => prev, (_id, next) => { wrote = next; return true; }, () => MAIN, norm, tidyPath,
    new Function("norm", `${constant("inside")}; return inside;`)(norm),
    () => false,
    () => new Map([["t7", WT]]), () => [{ path: WT, main: false, on: null, repoMain: MAIN }], SEP, () => ps);
  pin(s, { key: SEP + MAIN, main: MAIN, root: MAIN, branch: "main", linked: false }, ps);
  check("a place whose agent works in a checkout does not become that checkout",
    wrote?.isWorktree === false && wrote?.root === MAIN, JSON.stringify(wrote));
}

// ---- the agent's own folder, keyed by terminal, not by a shared title -------
function body(name) {
  const at = src.indexOf(`function ${name}(`);
  if (at < 0) throw new Error(`no function ${name}`);
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`unbalanced ${name}`);
}
{
  const WT = "/home/me/worktrees/repo/feat";
  const list = [
    { address: "t7", title: "OC | Feature work", labels: {} },
    { address: "t8", title: "OC | Feature work", labels: { "herdr.cwd": "/home/me/label" } },
    { address: "t9", title: "Plain shell", labels: {} },
  ];
  const cwds = new Function("terminals", "tidyPath",
    `let agentDirs = new Map([["t7", "${WT}"]]);
     ${body("agentFolders")}
     return agentFolders;`)(() => list, tidyPath);
  const got = cwds();
  check("an agent's session folder is the place its terminal is in", got.get("t7") === WT, String(got.get("t7")));
  check("two terminals with one title keep two different folders", got.get("t8") === "/home/me/label", String(got.get("t8")));
  check("a terminal with no folder uses the pane cwd", got.has("t9") === false, String(got.get("t9")));
}

// ---- a space keeps the folder its terminal stands in -------------------------
{
  const WT = "/home/me/repo-feat";
  const paneIndex = new Function(
    `const paneAt = new WeakMap();
     ${body("paneIndex")}
     return paneIndex;`)();
  const at = paneIndex([{ tab: "tab", terminal: "t7", cwd: "/home/me/repo" }]).get("tab").cwd;
  check("a session move does not tear the space out of its terminal's folder", at === "/home/me/repo", String(at));
  check("a shell that cd'd into a checkout is where its space stands",
    paneIndex([{ tab: "tab", terminal: "t7", cwd: WT }]).get("tab").cwd === WT);
}

// ---- a move is matched by session id and repaints both views ----------------
{
  const list = [
    { address: "t7", title: "OC | Same title", records: { ses_a: { app: "opencode", state: "working" } }, labels: {} },
    { address: "t8", title: "OC | Same title", records: { ses_b: { app: "opencode", state: "working" } },
      labels: { "herdr.cwd": "/home/me/label" } },
  ];
  const rows = JSON.stringify({
    byId: { ses_a: "/home/me/wt/a", ses_b: "/home/me/wt/b" },
    byTitle: { "same title": "/home/me/stale/title" },
  });
  let shared = null;
  let asks = 0;
  const refresh = new Function("checking", "exec", "home", "tidyPath", "terminals", "setShared", "askGit",
    `const SESSION_SQL = ""; let agentDirs = new Map(); let agentDirAt = 0;
     ${body("refreshAgentDirs")}
     return refreshAgentDirs;`)(() => false, async () => ({ code: 0, stdout: rows }), () => "/home/me", tidyPath,
      () => list, (k, v) => { shared = v; }, () => { asks++; });
  let work;
  refresh({ spawn: (fn) => { work = fn({ spawn: () => {} }); return work; } });
  await work;
  check("a moved session is found by its id, not a colliding title", shared?.t7 === "/home/me/wt/a" && shared?.t8 === "/home/me/wt/b", JSON.stringify(shared));
  check("a change asks the scanner to repaint the sidebar and the sheet", asks === 1, String(asks));
}


// Enter on a place goes back to the terminal that place already has on its own
// branch; a place without one starts a shell there. An agent's session and a
// shell standing in another checkout are never reused.
{
  const at = src.indexOf("  openSpace(s) {");
  if (at < 0) throw new Error("no method openSpace");
  let depth = 0, endAt = -1;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) { endAt = i; break; }
  }
  const body = src.slice(at, endAt + 1).replace("  openSpace(s) {", "function openSpace(s) {");
  const insideFn = new Function("norm", `${constant("inside")}; return inside;`)(norm);
  const shellBody = `${lift("shellInSpace")}; return shellInSpace;`;
  const space = { id: "s", tabs: [{ id: "t" }], folder: "/repo" };
  const shell = (cwd, extra = {}) => ({ pane: `pane-${cwd}`, terminal: `term-${cwd}`, tab: "t", cwd,
    program: { key: "shell", shell: true }, status: null, app: null, ...extra });
  const open = (rec = null, pin = null, paneList = []) => {
    const calls = [];
    const shellInSpace = new Function("tidyPath", "inside", "panes", shellBody)(tidyPath, insideFn, () => paneList);
    const place = (s) => paneList.find((p) => p?.cwd && (s.tabs ?? []).some((t) => t?.id === p.tab))?.cwd ?? s.folder ?? null;
    const fn = new Function("spaces", "run", "spaceRecord", "shellInSpace", "place", "norm", "inside",
      `${body}; return openSpace;`)(
      () => [space], (name, args) => calls.push([name, args]), () => rec, shellInSpace, place, norm, insideFn);
    fn.call({ spacePin: () => pin }, space);
    return calls;
  };
  const names = (calls) => calls.map((c) => c[0]).join(",");

  let calls = open();
  check("a place with no shell starts one in its own root",
    names(calls) === "space.select,tab.new" && calls[1]?.[1]?.folder === "/repo", JSON.stringify(calls));
  calls = open(null, null, [shell("/repo/src")]);
  check("a shell already on the place's branch is focused, not duplicated",
    names(calls) === "space.select,tab.select,pane.focus" && calls[2]?.[1]?.pane === "pane-/repo/src", JSON.stringify(calls));
  calls = open(null, null, [shell("/repo", { program: { key: "nvim", shell: false }, cwd: "/repo" })]);
  check("a tab running a program on the branch is gone to as well",
    names(calls) === "space.select,tab.select,pane.focus", JSON.stringify(calls));
  calls = open(null, null, [shell("/repo", { program: { key: "claude", agent: true }, status: "idle", app: "claude-code" })]);
  check("an agent's session is never reused for the place",
    names(calls) === "space.select,tab.new", JSON.stringify(calls));
  calls = open(null, null, [shell("/other")]);
  check("an unpinned place follows its shell out of the folder it was made in",
    names(calls) === "space.select,tab.select,pane.focus" && calls[2]?.[1]?.pane === "pane-/other", JSON.stringify(calls));
  calls = open({ root: "/repo" }, null, [shell("/other")]);
  check("a record left behind by a cd does not open a shell back there",
    names(calls) === "space.select,tab.select,pane.focus" && calls[2]?.[1]?.pane === "pane-/other", JSON.stringify(calls));
  calls = open({ root: "/repo" }, null,
    [shell("/repo/src", { program: { key: "claude", agent: true }, status: "idle", app: "claude-code" }), shell("/repo")]);
  check("a space still in its repo reuses a shell anywhere in that repo",
    names(calls) === "space.select,tab.select,pane.focus" && calls[2]?.[1]?.pane === "pane-/repo", JSON.stringify(calls));
  calls = open(null, null, [shell("/repo", { tab: "u" })]);
  check("a shell in another space's tab does not count",
    names(calls) === "space.select,tab.new", JSON.stringify(calls));
  calls = open({ worktreePath: "/repo/wt", root: "/repo" }, null, [shell("/repo/src")]);
  check("a worktree place does not reuse the main checkout's shell",
    names(calls) === "space.select,tab.new" && calls[1]?.[1]?.folder === "/repo/wt", JSON.stringify(calls));
  calls = open({ worktreePath: "/repo/wt", root: "/repo" }, null,
    [shell("/repo/wt", { program: { key: "opencode", agent: true }, status: "working", app: "opencode" })]);
  check("a worktree space holding only an agent starts its own shell there",
    names(calls) === "space.select,tab.new" && calls[1]?.[1]?.folder === "/repo/wt", JSON.stringify(calls));
  calls = open({ worktreePath: "/repo/wt", root: "/repo" }, null, [shell("/repo/wt/src")]);
  check("a worktree place reuses the shell on its own branch",
    names(calls) === "space.select,tab.select,pane.focus" && calls[2]?.[1]?.pane === "pane-/repo/wt/src", JSON.stringify(calls));
  calls = open(null, { folder: "/pinned" }, [shell("/pinned/work")]);
  check("a pinned place reuses the shell in the place it keeps",
    names(calls) === "space.select,tab.select,pane.focus", JSON.stringify(calls));
  calls = open(null, { folder: "/pinned" });
  check("a pinned place without a shell starts one in the place it keeps",
    names(calls) === "space.select,tab.new" && calls[1]?.[1]?.folder === "/pinned", JSON.stringify(calls));
}

// ---- settled sessions stay off the find sheet until they leave ------------
{
  const factory = new Function(`${lift("findSheetSessions")}\n${lift("settledAgentAddresses")}\nreturn { findSheetSessions, settledAgentAddresses };`);
  const { findSheetSessions, settledAgentAddresses } = factory();
  const rows = [
    { address: "a1", dormant: false, settled: false, title: "live" },
    { address: "a2", dormant: true, settled: false, title: "saved" },
    { address: "a3", dormant: true, settled: true, title: "settled save" },
    { address: "a4", dormant: false, settled: true, title: "settled live" },
    { address: "a5", dormant: false, settled: false, title: "not an agent yet" },
  ];
  const shown = findSheetSessions(rows, new Set(["a1"]));
  const hidden = settledAgentAddresses(rows);
  check("the settled shelf stays out of the find sheet",
    shown.length === 1 && shown[0].address === "a5" && hidden.has("a4") && !hidden.has("a2") && !hidden.has("a3"),
    JSON.stringify(shown));
  const back = rows.map((r) => (r.address === "a4" ? { ...r, settled: false } : r));
  check("leaving settled puts the live agent back and keeps the save off the sheet",
    !settledAgentAddresses(back).has("a4")
    && !findSheetSessions(back, new Set(["a1", "a4"])).some((r) => r.address === "a4")
    && findSheetSessions(back, new Set(["a1"])).some((r) => r.address === "a4"));
}

console.log(failures ? `\n${failures} engine check(s) failed` : "all engine checks passed");
process.exit(failures ? 1 : 0);
