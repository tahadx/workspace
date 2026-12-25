// The window's top-left: the search pill that opens the find sheet and the
// control that tucks the sidebar away. The find sheet is this layout's own
// (Alt+F), so the pill says what it finds and carries the key. A press stops
// here so the row still drags the window. Colours go through Omarchy's native
// chrome, so the row follows the active theme.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme as herdrTheme, run, layout as herdrLayout, shared as herdrShared, setShared, settings as herdrSettings, window as herdrWindow } from "herdr";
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
const layout = () => cached("layout", herdrLayout);
const shared = (key) => cached(`shared:${key}`, () => herdrShared(key));
const settings = () => cached("settings", herdrSettings);
const window = () => cached("window", herdrWindow);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Two states, as the rules say: shown at the width it remembers, or hidden.
// This row has no rail to fold to.
function hideSidebar() {
  const node = find(layout(), "sidebar");
  if (!node || node.hidden) return;
  setShared("sidebar.width", node.size?.px ?? 223);
  run("layout.hide", { id: "sidebar" });
}

// The sidebar holds one of two pages: the spaces/agents list or Herdr's live
// terminals drawn as T3 Code-style session cards. The stack's active child is
// the source of truth; the shared value only nudges every mod to redraw.
function sidebarView() {
  const stack = find(layout(), "sidebar-body");
  return stack?.active === "sessions" ? "sessions" : "agents";
}

function toggleSidebarView() {
  run("command-bar.toggle_sidebar_view");
}

export default class SidebarTop extends View {
  init() {
    this.width = 0;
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
    const w = window();
    const lights = w?.platform === "macos" && !w?.fullscreen;
    // The label gives way first: below 240 px "Search anything" becomes
    // "Search"; below 216 px the hint goes too and the tooltip still names it.
    // The pill never truncates its own label to an ellipsis.
    // `on_size_change` reports window pixels; the widths this file reasons about
    // are the layout's own, so the zoom comes back out first. Before the first
    // resize callback, use the width the layout remembers: the search pill
    // should not flash the compact label on the first frame.
    const fallback = shared("sidebar.width") ?? find(layout(), "sidebar")?.size?.px ?? 223;
    const px = this.width || fallback;
    const hint = px >= 216;
    const label = px >= 240 ? "Search anything" : "Search";
    const view = sidebarView();
    // The app's own spelling of the binding: words on Linux, glyphs on mac.
    const shortcut = window()?.platform === "macos" ? "⌥F" : "Alt F";
    const viewShortcut = window()?.platform === "macos" ? "⌥T" : "Alt T";
    return h_flex()
      .id("sidebar-top")
      .size_full()
      .min_w(0)
      .items_end()
      // The command bar's 1 px bottom border sits inside its 46 px, lifting its
      // 35 px tab band one pixel; leave the same pixel here to line up.
      .pb(1)
      .pl(lights ? 76 : 10)
      .pr(8)
      .on_size_change((size, cx) => {
        const next = size.width / (settings().zoom ?? 1);
        if (Math.abs(next - this.width) < 0.5) return;
        this.width = next;
        cx.notify();
      })
      // Same 35 px band as the command bar's tabs, so the search pill and hide
      // control centre on the tabs' line.
      .child(
        h_flex()
          .h(35)
          .flex_1()
          .min_w(0)
          .items_center()
          .gap(4)
          .child(
            h_flex()
              .id("sidebar-search")
              .h(28)
              .flex_1()
              .min_w(0)
              .px(9)
              .gap(8)
              .items_center()
              .rounded(radius())
              .bg(t.raised)
              .border(1)
              .border_color(t.border)
              .text_color(t.dim)
              .tooltip(`${view === "sessions" ? "Sessions, spaces, agents" : "Spaces, agents, worktrees"} · ${shortcut}`)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx.stop_propagation();
                run("command-bar.open_sheet");
              })
              .child(svg("mods/icons/search.svg").size(14).flex_none().text_color(t.dim))
              .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(label))
              // A keycap here read as a button inside the pill; the app's own
              // search shows the binding as quiet text, so this does too.
              .when(hint, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(shortcut)))
          )
          // Switch the sidebar's page: Spaces (the agents/worktrees list) or
          // Sessions (Herdr terminals as T3 Code-style cards). The layout keeps
          // the chosen page per window.
          .child(
            div()
              .id("sidebar-view")
              .size(28)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(radius())
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(`${view === "sessions" ? "Show spaces and agents" : "Show sessions"} · ${viewShortcut}`)
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx.stop_propagation();
                toggleSidebarView();
              })
              .child(svg(view === "sessions" ? "mods/sidebar-top/spaces.svg" : "mods/sidebar-top/sessions.svg").size(15))
          )
          // The one control for the sidebar's two states, next to the search.
          .child(
            div()
              .id("sidebar-toggle")
              .size(28)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(radius())
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Hide the sidebar")
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx.stop_propagation();
                hideSidebar();
              })
              .child(svg("mods/icons/sidebar.svg").size(15))
          )
      );
  }
}
