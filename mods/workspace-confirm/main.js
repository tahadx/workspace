// Asks before something destructive, the workspace's Omarchy-native copy of
// Herdr's confirm mod. Props: { title, detail, command: { name, args } }.
// Enter confirms (runs the command), Esc cancels.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, setShared } from "herdr";
import { native, radius } from "./native.js";

export default class Confirm extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() {
    closeOverlay(props().overlay);
    setShared("overlay.closed", Date.now());
  }

  yes() {
    const p = props();
    this.close();
    run(p.command.name, p.command.args ?? {});
  }

  render(cx) {
    const t = native(theme());
    const p = props() ?? {};
    const button = (id, label, primary, onClick) =>
      h_flex().id(id).h(32).px(14).items_center().rounded(radius())
        .border(1).border_color(primary ? t.border : t.border)
        .bg(primary ? t.selected : t.raised).text_color(t.foreground)
        .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click(onClick).child(label);
    return v_flex()
      .id("confirm")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.yes();
        else if (e.key === "escape") this.close();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .bg(t.background)
      .border(1).border_color(t.border).rounded(radius()).overflow_hidden()
      .text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().min_h(0).overflow_y_scrollbar().text_color(t.muted).child(p.detail ?? ""))
      .child(
        h_flex().justify_end().gap(8).text_size(12)
          .child(button("no", "Cancel", false, () => this.close()))
          .child(button("yes", "Confirm", true, () => this.yes())),
      );
  }
}
