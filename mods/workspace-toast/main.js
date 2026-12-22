// Notifications, the workspace's Omarchy-native copy of Herdr's toast mod,
// chosen by the layout root's "toast". Anything can post one with
// notify({ title, body, level, icon, action }); click to run its action and
// dismiss it, or press the ✕ at the top right to dismiss without acting.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, layoutOptions, settings } from "herdr";
import { native, radius } from "./native.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const wash = (c, a = "10") => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c + a : c);

// Two letters for a Letter-mode mark: first letters of the first two words
// ("Agent finished" -> AF), else first and last letter of one word.
function initials(name) {
  const words = String(name ?? "").trim().split(/[\s\-_/]+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = (word) => [...word].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  if (words.length >= 2) {
    const a = letters(words[0])[0], b = letters(words[1])[0];
    if (a && b) return (a + b).toUpperCase();
  }
  const first = letters(words[0]);
  if (first.length >= 2) return (first[0] + first[first.length - 1]).toUpperCase();
  if (first.length === 1) return first[0].toUpperCase();
  return ([...words[0]][0] ?? "?").toUpperCase();
}

export default class Toast extends View {
  render(cx) {
    const t = native(theme());
    const p = props() ?? {};
    // Agent-finish notices are opt-in (Settings > Alerts > Finish toast, off by
    // default): a completed agent already marks its row and its sound is the
    // attention cue, so the toast would just cover the work.
    const finished = /\bfinished\b/i.test(String(p.title ?? ""));
    if (finished && settings().finish_toast !== true) {
      if (p.overlay) closeOverlay(p.overlay);
      return div();
    }
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const tone = t[DOT[p.level] ?? "accent"] ?? t.accent;
    const letters = (layoutOptions().space_marks ?? "color") === "letter";
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    const dismiss = () => closeOverlay(p.overlay);
    return v_flex()
      .id("toast")
      .relative()
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none())
      .when(!p.fitHeight, (el) => el.size_full())
      .bg(t.background)
      .border(1)
      .border_color(t.border)
      .rounded(radius())
      .overflow_hidden()
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        dismiss();
      })
      .child(
        h_flex()
          .flex_1()
          .w_full()
          .min_h(0)
          .px(14)
          .py(12)
          .pr(34)
          .gap(10)
          .items_start()
          .child(
            // The leading mark is the same 18 px tile as the workspace marks:
            // the program icon when given, else the space-mark setting's shape —
            // two initials in Letter mode, a small coloured square in Color mode.
            h_flex()
              .size(18)
              .flex_none()
              .mt(2)
              .rounded(radius())
              .bg(p.icon ? wash(t.foreground, "08") : wash(tone, letters ? "26" : "24"))
              .border(1)
              .border_color(p.icon ? wash(t.foreground, "12") : wash(tone, letters ? "3a" : "38"))
              .items_center()
              .justify_center()
              .when(Boolean(p.icon), (el) => el.child(image(p.icon).w(12).h(12).flex_none()))
              .when(!p.icon && letters, (el) => el.text_size(8.5).font_semibold().text_color(tone).child(initials(p.title ?? p.body ?? "")))
              .when(!p.icon && !letters, (el) => el.child(div().size(7).flex_none().rounded(radius()).bg(tone))),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").font_semibold().text_size(12.5).text_color(t.foreground))
              .when(!login && Boolean(p.body), (el) => el.child(text(p.body).text_size(11.5).text_color(t.muted)))
              .when(Boolean(login), (el) => el.child(h_flex().gap(6).items_center()
                .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(11.5).text_color(t.muted).child(command))
                .child(div().id("toast-login-copy").flex_none().px(6).py(2).rounded(radius()).border(1).border_color(t.border).bg(t.raised)
                  .text_size(11).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
                  .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
                  .child(this.copied ? "Copied" : "Copy")))),
          ),
      )
      // The close icon sits at the dialog's top right and dismisses without
      // running the notification's action.
      .child(
        div()
          .id("toast-close")
          .absolute()
          .top(5)
          .right(5)
          .size(20)
          .flex()
          .items_center()
          .justify_center()
          .rounded(radius())
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Dismiss")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); dismiss(); })
          .child(svg("mods/icons/x.svg").size(12)),
      );
  }
}
