import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme as herdrTheme, spaces as herdrSpaces, panes as herdrPanes, terminals as herdrTerminals, knownAgents, run, openOverlay, closeOverlay, props, window as herdrWindow, keys as herdrKeys, shared as herdrShared, setShared as herdrSetShared } from "herdr";
import { native, radius } from "./native.js";

let _paintDepth = 0;
const _paintBox = new Map();
function beginPaint() { if (_paintDepth === 0) _paintBox.clear(); _paintDepth++; }
function endPaint() { _paintDepth = Math.max(0, _paintDepth - 1); if (_paintDepth === 0) _paintBox.clear(); }
function cached(key, read) {
  if (_paintDepth === 0) return read();
  if (_paintBox.has(key)) return _paintBox.get(key);
  const value = read();
  _paintBox.set(key, value);
  return value;
}
const theme = () => cached("theme", herdrTheme);
const spaces = () => cached("spaces", herdrSpaces);
const panes = () => cached("panes", herdrPanes);
const terminals = () => cached("terminals", herdrTerminals);
const keys = () => cached("keys", herdrKeys);
const window = () => cached("window", herdrWindow);
const shared = (key) => cached(`shared:${key}`, () => herdrShared(key));
const setShared = (key, value) => { _paintBox.delete(`shared:${key}`); return herdrSetShared(key, value); };

// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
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
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// A layout binding wins over the global map, the way the key itself resolves;
// New space lives on both Ctrl+Shift+N and Alt+Shift+N there, and Ctrl reads first.
function shortcut(name) {
  const wanted = [name, ...(name === "space.new" ? ["command-bar.new_space"] : [])];
  const effective = new Map();
  for (const b of keys()) if (b.section === "global") effective.set(b.keys, { ...b });
  for (const b of keys()) if (b.section === "layout:workspace") effective.set(b.keys, { ...b });
  const fewest = (a, b) => a.keys.split("-").length - b.keys.split("-").length;
  const ctrlFirst = (a, b) => (/(^|-)ctrl(-|$)/.test(a.keys) ? 0 : 1) - (/(^|-)ctrl(-|$)/.test(b.keys) ? 0 : 1);
  const hit = [...effective.values()]
    .filter((b) => wanted.includes(b.action))
    .sort((a, b) =>
      (b.section === "layout:workspace") - (a.section === "layout:workspace") ||
      fewest(a, b) || ctrlFirst(a, b))[0];
  return formatShortcut(hit?.keys, window()?.platform === "macos");
}

export default class NewMenu extends View {
  init(_props, cx) {
    const machine = spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  row(id, icon, name, action, hint = "", enabled = true) {
    const t = native(theme());
    return h_flex().id(id).h(31).px(9).gap(10).rounded(radius()).items_center().flex_none()
      .text_color(enabled ? t.muted : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected).text_color(t.foreground)))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }
  render() {
    beginPaint();
    try {
      return this.paint();
    } finally {
      endPaint();
    }
  }

  paint() {
    const t = native(theme());
    const space = spaces().find(s => s.active);
    const sessionMenu = Boolean(props()?.session);
    const folder = space?.folder ?? "";
    const startAgent = agent => run("tab.new", { space: space?.id, ...(folder ? { folder } : {}), argv: agent.run });
    const installed = this.agents.filter(a => a.installed);
    const choices = this.failed ? installed : [...installed, ...this.agents.filter(a => !a.installed).slice(0, 2)];
    const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
    const same = (a, b) => Boolean(a && b && norm(a) === norm(b));
    const liveAddresses = new Set(terminals().map(x => x.address));
    const saved = sessionMenu
      ? (shared("sessions.document")?.sessions ?? [])
          .filter(rec => rec && !(rec.address && liveAddresses.has(rec.address)))
          .filter(rec => (space?.id && rec.spaceId === space.id)
            || same(rec.cwd, folder) || same(rec.spaceFolder, folder))
          .sort((a, b) => (b.when ?? b.updatedAt ?? 0) - (a.when ?? a.updatedAt ?? 0))
      : [];
    const savedIcon = rec => rec.program?.icon
      ? (rec.program.tint ? svg(rec.program.icon).size(14).text_color(t.foreground) : image(rec.program.icon).size(14))
      : svg("mods/icons/branch.svg").size(14);
    const resumeSaved = rec => {
      closeOverlay(props().overlay);
      setShared("sessions.action", {
        kind: "open",
        sid: rec.id ?? null,
        session: rec.session ?? null,
        address: rec.address ?? null,
        at: Date.now(),
      });
    };
    // The menu stays compact: at most four saved rows and a 420px menu, with
    // any longer saved-session or agent list scrolling without a scrollbar
    // instead of stretching the popup into empty space.
    const savedRows = Math.min(saved.length, 4);
    const savedHeight = savedRows * 31;
    const fixedHeight = saved.length ? 169 : 136;
    const agentRows = Math.max(1, choices.length + (this.failed ? 1 : 0));
    const height = Math.min(420, fixedHeight + savedHeight + agentRows * 31);
    return v_flex().min_h(0).w_full().h(height).bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden()
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        closeOverlay(props().overlay);
        startAgent(agent);
      })
      .when(!sessionMenu, el => el.child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", () => run("tab.new", { space: space?.id }), shortcut("tab.new"))))
      .when(saved.length > 0, el => el
        .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Resume saved session"))
        .child(v_flex().id("session-saved").flex_none().h(savedHeight).min_h(0).overflow_y_scroll()
          .children(saved.map(rec => this.row(`resume-${rec.id}`, savedIcon(rec), rec.title || rec.spaceName || "Session",
            () => resumeSaved(rec), rec.branch || rec.spaceName || "saved", true))))
        .child(div().h(1).mx(4).my(5).bg(t.border)))
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scroll()
        .children(choices.map((a, i) => this.row(a.key, a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), a.name,
          () => startAgent(a), a.installed ? (i < 9 ? String(i + 1) : "") : "not installed", a.installed)))
        .when(this.failed || this.agents.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim).child(this.failed ? "Could not check installed agents" : "Checking installed agents…"))))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new")))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "workspace-worktree", kind: "dialog", width: 460, height: 280, frame: "none", props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "new" } }), shortcut("command-bar.worktree_new"), Boolean(space)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", () => openOverlay({ mod: "workspace-worktree", kind: "dialog", width: 560, height: 480, frame: "none", props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } }), shortcut("command-bar.worktree_open"), Boolean(space)));
  }
}
