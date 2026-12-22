// The workspace's keybinds sheet, opened by Ctrl+? or the footer's keys button.
// The rows come from keys.json through catalog.js, so it shows the keys this
// layout actually uses (layout:workspace, then global, then terminal) and a
// rebind lands here with no edit to this file. Context keys the sidebar and the
// find sheet read themselves sit under their own headings.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { keys, props, closeOverlay, theme, window, shared, setShared } from "herdr";
import { native, radius } from "./native.js";
import { sheet } from "./catalog.js";

const wash = (c, a = "10") => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? c + a : c);

export default class WorkspaceKeys extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    this.filter = "";
    this.closeAt = shared("keys.close") ?? 0;
    setShared("keys.open", true);
    this.handle = cx.focus_handle();
    // The overlay mounts after init: ask for the keyboard on the first frame
    // and again once it has laid out, or typing would land on the pane behind.
    this.handle.focus();
    cx.timer.after(100, () => this.handle.focus());
    cx.timer.every(200, (cx) => {
      const at = shared("keys.close") ?? 0;
      if (at !== this.closeAt) { this.closeAt = at; this.close(); }
    });
  }

  // Esc and the header's button close it; the host calls close(cx) on teardown.
  close(cx) {
    if (shared("keys.open")) setShared("keys.open", false);
    if (!cx) {
      const overlay = this.overlay ?? props()?.overlay;
      if (overlay) closeOverlay(overlay);
    }
  }

  render(cx) {
    const t = native(theme());
    const mac = window()?.platform === "macos";
    const terms = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const sections = sheet(keys(), mac).sections
      .map((section) => ({
        ...section,
        rows: section.rows.filter((row) =>
          !terms.length || terms.every((term) =>
            `${section.title} ${row.title} ${row.keys.join(" ")}`.toLowerCase().includes(term))),
      }))
      .filter((section) => section.rows.length > 0);
    const columns = [0, 1].map((column) => sections.filter((section) => section.column === column));
    const cap = (label) => div().flex_none().h(19).px(5).rounded(radius())
      .bg(wash(t.foreground, "10")).border(1).border_color(wash(t.foreground, "1c"))
      .text_size(9.5).font_medium().text_color(t.foreground).flex().items_center().child(label);
    const row = (r) => h_flex().flex_none().items_start().gap(10).py(2).min_h(24)
      .child(h_flex().w(185).flex_none().flex_wrap().gap(4).items_center().children(r.keys.map(cap)))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(r.title));
    const column = (list) => v_flex().flex_1().min_w(0).gap(14).children(
      list.map((section) =>
        v_flex().gap(2)
          .child(div().text_size(11).font_medium().text_color(t.dim).child(section.title))
          .children(section.rows.map(row))),
    );

    return v_flex()
      .id("workspace-keys")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const k = e.key;
        const m = e.modifiers ?? {};
        const ctrl = Boolean(m.control);
        if (k === "escape") this.close();
        else if (k === "backspace") {
          this.filter = ctrl ? this.filter.replace(/\s*[^\s]+\s*$/, "") : this.filter.slice(0, -1);
        } else if (k === "space") {
          this.filter += " ";
        } else if (k.length === 1 && !ctrl && !m.alt && !m.platform) {
          this.filter += k;
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .size_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden()
      .text_size(13)
      .child(
        h_flex().items_center().justify_between()
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Keybinds"))
          .child(
            div().id("workspace-keys-esc").px(6).py(2).rounded(radius()).text_size(11).text_color(t.dim)
              .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => this.close())
              .child("Esc"),
          ),
      )
      .child(div().text_size(11).text_color(t.dim).child("Only the keys this workspace uses, read live from keys.json."))
      .child(
        h_flex().h(42).flex_none().px(12).gap(9).items_center().rounded(radius())
          .border(1).border_color(t.border).bg(t.background)
          .child(svg("mods/icons/search.svg").size(15).flex_none().text_color(t.dim))
          .child(h_flex().flex_1().min_w(0).h_full().items_center()
            .child(div().flex_1().min_w(0).flex().items_center()
              .child(div().min_w(0).truncate().text_size(13).text_color(this.filter ? t.foreground : wash(t.muted, "e6"))
                .child(this.filter || "Search keys or actions…"))))
          .when(Boolean(this.filter), (el) => el.child(div().id("workspace-keys-clear").size(20).flex_none().rounded(radius())
            .flex().items_center().justify_center().text_color(t.muted)
            .hover((s) => s.bg(wash(t.foreground, "12")).text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.filter = "";
              this.handle.focus();
              cx.notify();
            })
            .child(svg("mods/agents-list/x.svg").size(12)))),
      )
      .child(
        div().flex_1().min_h(0).overflow_y_scrollbar().py(2)
          .when(sections.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No matching keys.")))
          .when(sections.length > 0, (el) => el.child(h_flex().items_start().gap(20).children(columns.map(column)))),
      )
      .child(
        h_flex().flex_none().justify_between().text_size(11).text_color(t.dim)
          .child("Type to filter"),
      );
  }
}
