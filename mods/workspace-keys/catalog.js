// What the keybinds sheet shows: the bindings keys.json gives this workspace,
// grouped by what a person is trying to do and named in their words.
//
// The sheet reads keys.json live. This file only says how a raw action name
// ("command-bar.cycle_sidebar") reads in the sheet and which group it belongs
// to; a binding with no home here still appears under "Also bound", so a new
// key can never be silently missing. The panel-local keys at the bottom
// (the sidebar's and the find sheet's own keyboard) are not in keys.json —
// the mods read them from the event themselves — so they are kept here and
// checked against docs/bindings.md by the tests.

// A binding written the way the menus write it ("ctrl-shift-b" -> "Ctrl Shift B").
export function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map((stroke) => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = parts[i + 2] ?? part;
        i++;
      } else {
        return stroke;
      }
    }
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter((mod) => held.has(mod)).map((mod) => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

const GROUPS = [
  { id: "spaces", title: "Spaces", column: 0 },
  { id: "tabs", title: "Tabs", column: 0 },
  { id: "panes", title: "Panes", column: 0 },
  { id: "agents", title: "Agents", column: 1 },
  { id: "worktrees", title: "Worktrees", column: 1 },
  { id: "sidebar", title: "Sidebar & sheet", column: 1 },
  { id: "terminal", title: "Terminal", column: 0 },
  { id: "app", title: "App & window", column: 1 },
  { id: "other", title: "Also bound", column: 1 },
];

// Raw bindings and the plain description of each row. `match` takes a capture
// group (the number in space.select:3); `actions` merges several raw action
// names into one semantic row (a layout's command-bar key and the global key it
// replaces) so the same job is never listed twice.
const RULES = [
  // Spaces
  { group: "spaces", id: "space.select", match: /^space\.select:([1-9])$/, range: true, title: "Show space by number" },
  { group: "spaces", id: "space.next", actions: ["space.next"], title: "Next space" },
  { group: "spaces", id: "space.prev", actions: ["space.prev"], title: "Previous space" },
  { group: "spaces", id: "space.new", actions: ["command-bar.new_space", "space.new"], title: "New space" },
  { group: "spaces", id: "space.rename", actions: ["space.rename", "command-bar.rename_space"], title: "Rename the space" },
  { group: "spaces", id: "space.close", actions: ["command-bar.close_space", "space.close"], title: "Close the space" },

  // Tabs
  { group: "tabs", id: "tab.select", match: /^tab\.select:([1-9])$/, range: true, title: "Show tab by number" },
  { group: "tabs", id: "tab.next", actions: ["tab.next"], title: "Next tab" },
  { group: "tabs", id: "tab.prev", actions: ["tab.prev"], title: "Previous tab" },
  { group: "tabs", id: "tab.new", actions: ["tab.new"], title: "New tab" },
  { group: "tabs", id: "tab.rename", actions: ["tab.rename", "command-bar.rename_tab"], title: "Rename the tab" },
  { group: "tabs", id: "tab.close", actions: ["tab.close", "command-bar.close_tab"], title: "Close the tab" },

  // Panes
  { group: "panes", id: "pane.left", actions: ["pane.go:left"], title: "Focus the pane left" },
  { group: "panes", id: "pane.right", actions: ["pane.go:right"], title: "Focus the pane right" },
  { group: "panes", id: "pane.up", actions: ["pane.go:up", "command-bar.dir_up"], title: "Focus the pane above" },
  { group: "panes", id: "pane.down", actions: ["pane.go:down", "command-bar.dir_down"], title: "Focus the pane below" },
  { group: "panes", id: "pane.swap.left", actions: ["pane.swap:left"], title: "Move the pane left" },
  { group: "panes", id: "pane.swap.right", actions: ["pane.swap:right"], title: "Move the pane right" },
  { group: "panes", id: "pane.swap.up", actions: ["pane.swap:up"], title: "Move the pane up" },
  { group: "panes", id: "pane.swap.down", actions: ["pane.swap:down"], title: "Move the pane down" },
  { group: "panes", id: "pane.split.right", actions: ["pane.split:right", "command-bar.split_right"], title: "Split the pane right" },
  { group: "panes", id: "pane.split.down", actions: ["pane.split:down", "command-bar.split_down"], title: "Split the pane down" },
  { group: "panes", id: "pane.zoom", actions: ["pane.zoom"], title: "Zoom the pane, or all again" },
  { group: "panes", id: "pane.close", actions: ["pane.close", "command-bar.close_pane"], title: "Close the pane" },

  // Agents
  { group: "agents", id: "agent.next", actions: ["agent.next", "command-bar.agent_next"], title: "Next agent" },
  { group: "agents", id: "agent.prev", actions: ["agent.prev", "command-bar.agent_prev"], title: "Previous agent" },

  // Worktrees
  { group: "worktrees", id: "worktree.new", actions: ["command-bar.worktree_new"], title: "New worktree" },
  { group: "worktrees", id: "worktree.open", actions: ["command-bar.worktree_open"], title: "Open a worktree" },
  { group: "worktrees", id: "worktree.remove", actions: ["command-bar.worktree_remove"], title: "Remove a worktree" },

  // Sidebar and find sheet
  { group: "sidebar", id: "sidebar.cycle", actions: ["command-bar.cycle_sidebar"], title: "Show or hide the sidebar" },
  { group: "sidebar", id: "sidebar.view", actions: ["command-bar.toggle_sidebar_view"], title: "Switch Spaces & agents / Sessions" },
  { group: "sidebar", id: "sidebar.focus", actions: ["command-bar.focus_sidebar"], title: "Focus the sidebar, and back" },
  { group: "sidebar", id: "sidebar.flip", actions: ["command-bar.flip_layout"], title: "Move the sidebar to the other side" },
  { group: "sidebar", id: "sheet.open", actions: ["command-bar.open_sheet", "mod.open:agents-list"], title: "Find spaces, agents and worktrees" },
  { group: "sidebar", id: "keys.open", actions: ["command-bar.open_keys", "app.help"], title: "Show this keybinds sheet" },

  // Terminal
  { group: "terminal", id: "terminal.copy", actions: ["terminal.copy"], title: "Copy the selection" },
  { group: "terminal", id: "terminal.paste", actions: ["terminal.paste"], title: "Paste" },
  { group: "terminal", id: "terminal.paste_image", actions: ["terminal.paste_image"], title: "Paste an image as a file" },
  { group: "terminal", id: "terminal.search", actions: ["terminal.search"], title: "Search the terminal" },
  { group: "terminal", id: "terminal.program", actions: ["terminal"], match: /^send:/, title: "Straight to the program, not the workspace" },

  // App and window
  { group: "app", id: "app.palette", actions: ["app.palette", "command-bar.open_palette"], title: "Command palette" },
  { group: "app", id: "app.settings", actions: ["app.settings", "command-bar.open_settings", "command-bar.open_settings_machines"], title: "Settings" },
  { group: "app", id: "layout.switch", actions: ["layout.switch"], title: "Switch layout" },
  { group: "app", id: "app.zoom_in", actions: ["app.zoom_in"], title: "Bigger" },
  { group: "app", id: "app.zoom_out", actions: ["app.zoom_out"], title: "Smaller" },
  { group: "app", id: "app.zoom_reset", actions: ["app.zoom_reset"], title: "Reset the size" },
  { group: "app", id: "overlay.close", actions: ["overlay.close"], title: "Close the dialog or popup" },
];

// Keys the sidebar and the find sheet read themselves while they hold the
// keyboard, so they never shadow a terminal.
const PANEL_GROUPS = [
  {
    id: "sidebar-keys", title: "On the sidebar's keyboard", column: 1,
    rows: [
      { keys: ["ctrl-j", "ctrl-k"], title: "Walk the rows (↑ ↓ too)" },
      { keys: ["home", "end"], title: "The first or last row" },
      { keys: ["enter"], title: "Open the row: a shell, an agent or a checkout" },
      { keys: ["ctrl-p"], title: "Pin or unpin the space" },
      { keys: ["ctrl-r"], title: "Rename the space" },
      { keys: ["ctrl-a"], title: "New worktree of the row's repo" },
      { keys: ["ctrl-d"], title: "Close the space, stop the agent or remove the worktree" },
      { keys: ["ctrl-shift-j", "ctrl-shift-k"], title: "Move the space down or up" },
      { keys: ["n"], title: "New space" },
      { keys: ["g"], title: "Open one of the repo's worktrees" },
      { keys: ["f"], title: "Fold or unfold the row" },
      { keys: ["escape"], title: "Leave: the keyboard goes back to the pane" },
    ],
  },
  {
    id: "sheet-keys", title: "On the find sheet's keyboard", column: 0,
    rows: [
      { keys: ["ctrl-j", "ctrl-k"], title: "Walk the rows" },
      { keys: ["enter"], title: "Open the row or focus the agent" },
      { keys: ["ctrl-a"], title: "New worktree of the row's repo" },
      { keys: ["ctrl-p"], title: "Pin or unpin the space" },
      { keys: ["ctrl-r"], title: "Rename the space" },
      { keys: ["ctrl-d"], title: "Close the space, stop the agent or remove the worktree" },
      { keys: ["ctrl-shift-j", "ctrl-shift-k"], title: "Move the space down or up" },
      { keys: ["ctrl-backspace"], title: "Delete the word behind the caret" },
      { keys: ["escape"], title: "Close the sheet" },
    ],
  },
  {
    id: "dialog-keys", title: "In dialogs and popups", column: 1,
    rows: [
      { keys: ["enter"], title: "Confirm the dialog's action" },
      { keys: ["escape"], title: "Close the dialog or popup" },
      { keys: ["up", "down"], title: "Walk a picker's rows" },
    ],
  },
];

function ruleFor(action) {
  for (const rule of RULES) {
    if (rule.actions?.includes(action)) return { rule, arg: null };
    if (rule.match) {
      const m = rule.match.exec(action);
      if (m) return { rule, arg: m[1] ?? null };
    }
  }
  return null;
}

// Ctrl bindings read before Alt ones; fewer modifiers first. Applied to one
// row's keys so the sheet advertises the same key the header would.
function rank(binding) {
  const parts = binding.split("-");
  const family = parts.includes("ctrl") ? 0 : parts.includes("alt") ? 1 : 2;
  return [family, parts.length];
}

function sortKeys(keys) {
  return [...keys].sort((a, b) => {
    const [fa, la] = rank(a), [fb, lb] = rank(b);
    return fa - fb || la - lb || a.localeCompare(b);
  });
}

// "ctrl-1" … "ctrl-9" reads as "Ctrl 1–9" when they are one contiguous run on
// the same modifier. Anything else is listed one cap per binding.
function rangeKeys(entries, mac) {
  const sorted = [...entries].sort((a, b) => Number(a.arg) - Number(b.arg));
  const numbers = sorted.map((e) => Number(e.arg));
  const contiguous = sorted.length > 1 && numbers.every((n, i) => n === i + 1);
  const parts = sorted.map((e) => /^(.*-)(\d)$/.exec(e.key));
  const samePrefix = parts.every(Boolean) && parts.every((p) => p[1] === parts[0][1]);
  if (contiguous && samePrefix) {
    const one = formatShortcut(`${parts[0][1]}1`, mac);
    const at = one.lastIndexOf("1");
    if (at >= 0) return [one.slice(0, at) + `1–${numbers.length}`];
  }
  return sortKeys(sorted.map((e) => e.key)).map((k) => formatShortcut(k, mac));
}

// Build the sheet from the live keymap: { sections: [{ title, column, rows }] }.
// Each row is { title, keys: [cap labels] }.
export function sheet(bindings, mac) {
  const app = new Map(); // key -> action; layout:workspace wins over global
  for (const b of bindings ?? []) if (b.section === "global") app.set(b.keys, b.action);
  for (const b of bindings ?? []) if (b.section === "layout:workspace") app.set(b.keys, b.action);

  const collected = new Map(); // rule.id -> { rule, entries }
  const extra = new Map(); // unmatched action -> keys[]
  const add = (action, key) => {
    const hit = ruleFor(action);
    if (!hit) {
      if (!extra.has(action)) extra.set(action, []);
      extra.get(action).push(key);
      return;
    }
    if (!collected.has(hit.rule.id)) collected.set(hit.rule.id, { rule: hit.rule, entries: [] });
    collected.get(hit.rule.id).entries.push({ key, arg: hit.arg });
  };
  for (const [key, action] of app) add(action, key);
  for (const b of bindings ?? []) if (b.section === "terminal") add(b.action, b.keys);

  const rowsFor = (group) => RULES.filter((rule) => rule.group === group.id).flatMap((rule) => {
    const hit = collected.get(rule.id);
    if (!hit) return [];
    const caps = rule.range
      ? rangeKeys(hit.entries, mac)
      : sortKeys([...new Set(hit.entries.map((e) => e.key))]).map((k) => formatShortcut(k, mac));
    return caps.length ? [{ title: rule.title, keys: caps }] : [];
  });

  const sections = GROUPS.map((group) => {
    const rows = group.id === "other"
      ? [...extra].map(([action, keys]) => ({
          title: action.replace(/^send:.*$/, "send to the program").replace(/[._]/g, " "),
          keys: sortKeys(keys).map((k) => formatShortcut(k, mac)),
        }))
      : rowsFor(group);
    return { id: group.id, title: group.title, column: group.column, rows };
  });

  for (const group of PANEL_GROUPS) {
    sections.push({
      id: group.id, title: group.title, column: group.column,
      rows: group.rows.map((row) => ({ title: row.title, keys: row.keys.map((k) => formatShortcut(k, mac)) })),
    });
  }

  // Walk order down each column: live bindings first, the panels' own keys
  // under the surface they belong to, unmatched bindings last.
  const order = ["spaces", "tabs", "panes", "sheet-keys", "agents", "worktrees", "sidebar", "terminal", "app", "sidebar-keys", "dialog-keys", "other"];
  sections.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return { sections };
}

export { RULES, PANEL_GROUPS };
