// The agent presence rail: the sidebar's list, kept in view when it is hidden.
//
// The failure this guards against: hiding the sidebar used to take every live
// agent with it. The command bar stayed mounted but carried only the mark and
// the tabs, so a working or blocked agent had no row anywhere but its own tab.
// The rail must draw the same live `agents()`, urgency first, and it must leave
// the moment the sidebar is shown so the Spaces readout stays the one aggregate.
//
//   node tests/presence.test.mjs
//   PRESENCE_ROOT=/some/other/checkout node tests/presence.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.PRESENCE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name, file = "main.js") => readFileSync(join(root, "mods", name, file), "utf8");
const readFile = (path) => readFileSync(join(root, path), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

// The same balanced scan the other tests use, so the rule runs against the real
// function rather than a copy of it.
function pickFn(src, name) {
  const at = src.indexOf(`function ${name}(`);
  if (at < 0) throw new Error(`no ${name}`);
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") {
      depth--;
      if (depth === 0 && c === "}") return src.slice(at, i + 1);
    }
  }
  return src.slice(at);
}

const bar = read("command-bar");
const rules = readFile("docs/rules.md");
const design = readFile("docs/design.md");

const { presenceOrder, spaceFill, presenceLimit, setColors } = new Function(`
  const AGENT_RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
  const PRESENCE_MAX = 7;
  const MARK = { ansi6: "#22a99a" };
  const FALLBACK = "ansi6";
  let spaceColors = {};
  const shared = (key) => key === "space.colors" ? spaceColors : null;
  ${pickFn(bar, "presenceOrder")}
  ${pickFn(bar, "spaceFill")}
  ${pickFn(bar, "presenceLimit")}
  return { presenceOrder, spaceFill, presenceLimit, setColors: (v) => { spaceColors = v; } };
`)();

const agent = (address, status, extra = {}) => ({ address, status, seq: 0, focused: false, pinned: false, ...extra });

// ---------------------------------------------------------------- the order
const urgent = presenceOrder([
  agent("idle", "idle"),
  agent("working", "working"),
  agent("done", "done"),
  agent("blocked", "blocked"),
]);
check("the rail puts what needs you first, then done, working, idle",
  urgent.map((a) => a.status).join(",") === "blocked,done,working,idle",
  urgent.map((a) => a.status).join(","));

const focused = presenceOrder([
  agent("b", "done", { seq: 99 }),
  agent("a", "done", { focused: true }),
]);
check("a focused agent leads its own status group", focused[0].address === "a");

const pinned = presenceOrder([
  agent("b", "working", { seq: 99 }),
  agent("a", "working", { pinned: true }),
]);
check("a pinned agent leads its own status group", pinned[0].address === "a");

const recency = presenceOrder([
  agent("old", "idle", { seq: 1 }),
  agent("new", "idle", { seq: 9 }),
]);
check("within a group the most recently changed leads", recency[0].address === "new");

const ragged = presenceOrder([
  agent("x", "unknown"),
  agent("y", "working"),
]);
check("an unknown status sorts last without dropping the agent",
  ragged.length === 2 && ragged[0].address === "y", ragged.map((a) => a.address).join(","));

// ---------------------------------------------------------------- the view
check("the rail is built from live agents(), never a saved copy",
  /const liveAgents = shown \? \[\] : presenceOrder\(agents\(\)\)/.test(bar),
  "render must derive the rail from agents() only while the sidebar is hidden");
check("the rail appears only while the sidebar is hidden",
  /\.when\(!shown && liveAgents\.length > 0, \(el\) => el\.child\(this\.presenceStrip/.test(bar),
  "the presence strip must not draw beside the shown sidebar");
check("the rail leaves agent.next / agent.prev to the sidebar's list",
  !/setAgentOrder\(/.test(bar),
  "two live copies publishing different orders would fight on every status tick");
check("a mark focuses its agent through the sidebar's rule",
  /const pane = live\?\.pane \?\? a\.pane;[\s\S]{0,120}run\("pane\.focus", \{ pane \}\)[\s\S]{0,80}run\("terminal\.peek", \{ terminal: a\.address \}\)/.test(bar),
  "focusPresence must prefer pane.focus and fall back to terminal.peek");
check("the rail is only the chips, with no count label",
  !/cb-agents-head/.test(bar) && !/presenceHead/.test(bar)
  && /\.children\(shown\.map\(\(a\) => this\.presenceChip/.test(bar),
  "the bar should carry the agents themselves, not a second aggregate label");
check("the overflow opens its own list, not the whole find sheet",
  /props: \{ agents: hidden\.map\(\(a\) => a\.address\) \}/.test(bar)
  && /renderAgentMenu/.test(bar)
  && !/cb-agents-more[\s\S]{0,800}run\("mod\.open"/.test(bar),
  "the +N must list the hidden agents, not open a second search");
check("the wide bar carries seven chips, narrower ones fewer",
  /PRESENCE_MAX = 7/.test(bar)
  && presenceLimit(1800) === 7 && presenceLimit(1300) === 5 && presenceLimit(900) === 3);
check("the overflow list scrolls and the keyboard walks it",
  /renderAgentMenu\(t\)[\s\S]{0,3200}overflow_y_scrollbar\(\)[\s\S]{0,900}scroll_to_item\(this\.agentMenu\.at\)/.test(bar)
  && /renderAgentMenu\(t\)[\s\S]{0,3600}e\.key === "end"/.test(bar)
  && /const at = Math\.max\(0, ids\.findIndex/.test(bar),
  "more rows than fit must scroll, with arrows/Home/End and Enter; it opens on the current agent when hidden");
check("hidden urgency shows on the +N pill",
  /hiddenBlocked/.test(bar) && /hiddenDone/.test(bar),
  "a blocked agent beyond the cut must not disappear behind a quiet count");
check("the visible chips are the first slice, the rest go to the list",
  /const shown = list\.slice\(0, limit\)/.test(bar)
  && /const hidden = list\.slice\(limit\)/.test(bar));

// The reason the rail exists: an agent is no use if you cannot tell its space.
check("each chip finds its space by id and names it by the sidebar's rule",
  /const space = agentSpace\(a\)/.test(bar)
  && /const label = spaceLabel\(space, a\)/.test(bar)
  && /function agentSpace/.test(bar)
  && /function spaceLabel[\s\S]{0,120}placeName\(space\)/.test(bar),
  "a chip must show the space the agent is in, not just the program");
check("the chip's mark is the same space colour the sidebar uses",
  /const fill = spaceFill\(space, marks, t\)/.test(bar),
  "the chip and the sidebar must not disagree about a place's colour");
check("only the agent on screen is filled",
  /\.when\(a\.focused, \(el\) => el\.bg\(t\.selected\)\.border_color\(wash\(t\.accent/.test(bar)
  && /\.when\(!a\.focused && a\.status === "blocked"/.test(bar));
check("a space with several agents adds the program mark",
  /const perSpace = new Map\(\)/.test(bar)
  && /presenceChip\(t, a, marks, \(perSpace\.get\(a\.space\) \?\? 0\) > 1\)/.test(bar)
  && /\.when\(many && Boolean\(pic\)/.test(bar),
  "two agents in one space must not read as the same chip");
check("the state is inline on the chip, not a corner bead",
  /presenceStatus\(t, a\)/.test(bar)
  && /\.child\(this\.presenceStatus\(t, a\)\)/.test(bar)
  && !/bottom\(-3\)/.test(bar));
check("the rail is separated from the panel controls by a hairline",
  /\.child\(div\(\)\.w\(1\)\.h\(18\)\.flex_none\(\)\.bg\(t\.border\)\.mx\(3\)\)/.test(bar));

// ---------------------------------------------------------------- the mark
const theme = { ansi6: "#00aa00", ansi3: "#cc5500", ansi2: "#2266cc", accent: "#ffffff", dim: "#777777" };
setColors({ s1: "ansi3" });
check("a space named by a theme key takes that theme colour",
  spaceFill({ id: "s1", name: "one" }, "color", theme) === theme.ansi3);
setColors({ s1: "ansi6" });
check("Letter mode gives the space its strong tile colour",
  spaceFill({ id: "s1", name: "one" }, "letter", theme) === "#22a99a");
setColors({ s1: "#123456" });
check("a space saved with a literal colour keeps it",
  spaceFill({ id: "s1", name: "one" }, "color", theme) === "#123456");
setColors({});
check("the home folder takes the quiet dim mark",
  spaceFill({ id: "s1", name: "~" }, "color", theme) === theme.dim);

// ---------------------------------------------------------------- the contract
check("the rules promise the hidden sidebar's agents in the bar",
  /presence rail/.test(rules) && /sidebar\s+is\s+hidden/i.test(rules),
  "docs/rules.md must describe the rail");
check("the design language names the presence rail",
  /presence rail/.test(design),
  "docs/design.md must keep the rail in the one design language");

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall checks passed");
