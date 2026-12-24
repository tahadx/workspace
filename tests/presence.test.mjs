// The agent presence rail: the sidebar's list, kept in view when it is hidden.
//
// The failure this guards against: hiding the sidebar used to take every live
// agent with it. The command bar stayed mounted but carried only the mark and
// the tabs, so a working or blocked agent had no row anywhere but its own tab.
// The rail must draw the same live `agents()`, in the app's stable order, and it must leave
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
const sidebar = read("agents-list", "sidebar.js");
const rules = readFile("docs/rules.md");
const design = readFile("docs/design.md");
const bindings = readFile("docs/bindings.md");
const keys = JSON.parse(readFile("keys.json"));

const { presenceOrder, spaceFill, presenceLimit, setColors } = new Function(`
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
const input = [
  agent("idle", "idle"),
  agent("blocked", "blocked"),
  agent("done", "done"),
  agent("working", "working"),
];
const stable = presenceOrder(input);
check("the rail keeps the app's agent order, never urgency",
  stable.map((a) => a.address).join(",") === "idle,blocked,done,working",
  stable.map((a) => a.status).join(","));
check("the rail does not mutate the live list",
  input.map((a) => a.address).join(",") === "idle,blocked,done,working");
const focused = presenceOrder([
  agent("b", "done", { seq: 99 }),
  agent("a", "working", { focused: true }),
]);
check("focus does not move a chip either", focused[0].address === "b");

// ---------------------------------------------------------------- the view
check("the rail is built from live agents(), never a saved copy",
  /const liveAgents = shown \? \[\] : presenceOrder\(openAgents\(\)\)/.test(bar)
  && /function openAgents\(\)/.test(bar)
  && /r\?\.settled && !r\.dormant && r\.address/.test(bar)
  && /agents\(\)/.test(bar.slice(bar.indexOf("function openAgents"))),
  "render must derive the rail from live agents while the sidebar is hidden, and drop settled ones");
check("the Spaces activity readout drops settled agents like the list and the rail", (() => {
  const at = sidebar.indexOf("const activityReadout =");
  const readout = sidebar.slice(at, sidebar.indexOf("export class Sidebar", at));
  return at >= 0
    && /settledAgentAddresses\(shared\("sessions\.search"\)/.test(readout)
    && /liveAgentTerminals\(\)/.test(readout)
    && /agents\(\)\.filter\(\(a\) => !hidden\.has\(a\?\.address\)\)/.test(readout);
})(), "the Spaces readout must count only the agents its list draws");
check("the rail appears only while the sidebar is hidden",
  /\.when\(!shown && liveAgents\.length > 0, \(el\) => el\.child\(this\.presenceStrip/.test(bar),
  "the presence strip must not draw beside the shown sidebar");
check("the rail leaves agent.next / agent.prev to the sidebar's list",
  !/setAgentOrder\(/.test(bar),
  "two live copies publishing different orders would fight on every status tick");
check("a mark focuses its agent through the sidebar's rule",
  /const pane = live\?\.pane \?\? a\.pane;[\s\S]{0,120}run\("pane\.focus", \{ pane \}\)[\s\S]{0,80}run\("terminal\.peek", \{ terminal: a\.address \}\)/.test(bar),
  "focusPresence must prefer pane.focus and fall back to terminal.peek");
check("the rail has no count label",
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
check("the visible chips are the first stable slice, the rest go to the list",
  /const shown = list\.slice\(0, limit\)/.test(bar)
  && /const hidden = list\.slice\(limit\)/.test(bar));

// ---------------------------------------------------------------- stepping agents
check("Alt+J / Alt+K walk the rail's order",
  keys["layout:workspace"]?.["alt-j"] === "command-bar.agent_next"
  && keys["layout:workspace"]?.["alt-k"] === "command-bar.agent_prev",
  "the workspace must route the step keys to the rail, not straight to agent.prev/next");
check("Alt+N / Alt+P stay as aliases",
  keys["layout:workspace"]?.["alt-n"] === "command-bar.agent_next"
  && keys["layout:workspace"]?.["alt-p"] === "command-bar.agent_prev");
check("stepping focuses the next agent in that order",
  /stepAgent\(step, cx\)[\s\S]{0,900}const at = list\.findIndex\(\(a\) => a\.focused\)[\s\S]{0,300}focusPresence\(list\[\(at \+ step \+ list\.length\) % list\.length\]\)/.test(bar),
  "the pressed key must move focus to the next chip, not open a list");
check("the sidebar shown still uses the app's agent order",
  /if \(sidebarShown\(\)\) \{\s*run\(step > 0 \? "agent\.next" : "agent\.prev"\);/.test(bar));
check("the focused chip is filled with the neutral hairline, no bottom border",
  /\.when\(a\.focused, \(el\) => el\.bg\(t\.selected\)\.border_color\(t\.border\)/.test(bar)
  && !/\.bottom\(2\)/.test(bar),
  "the selection must read from the chip's own fill and ring, not an underline");
check("the rail carries no step-key hint",
  !/cb-agent-keys/.test(bar) && !/"J\/K"/.test(bar),
  "the agent rail should show the chips only, no Alt J/K label");
check("the rail never reorders to make room for the focused agent",
  !/shown = \[\.\.\.shown\.slice/.test(bar) && !/list\.find\(\(a\) => a\.focused\)/.test(bar));
check("there is no separate rail mode or keyboard handle",
  !/track_focus\(this\.handle\)|railKey|stepRail|this\.rail/.test(bar),
  "stepping must move the real focus, not park the keyboard on the bar");
check("the step keys are in the bindings table",
  /alt-j/.test(bindings) && /alt-k/.test(bindings) && /rail/i.test(bindings));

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
  /\.when\(a\.focused, \(el\) => el\.bg\(t\.selected\)\.border_color\(t\.border\)/.test(bar)
  && /\.when\(!a\.focused && a\.status === "blocked"/.test(bar));
check("every chip carries the same parts: space, program, state",
  /const label = spaceLabel\(space, a\)/.test(bar)
  && /const pic = p\?\.icon/.test(bar)
  && /\.when\(Boolean\(pic\), \(el\) => el\.child\(pic\)\)/.test(bar)
  && /\.child\(this\.presenceStatus\(t, a\)\)/.test(bar)
  && !/perSpace/.test(bar),
  "a lone agent and a busy space must not read as two different designs");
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
