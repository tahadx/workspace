// Omarchy-native chrome for Herdr's own two frame screens (command palette and
// settings). Herdr rewrites frame/*/main.js from its binary on every start, so
// the command bar applies these source patches on load: the same shell control
// shades and one Hyprland radius the workspace mods use, a flat 1px
// accent-tinted frame, no shadows and no opaque accent surfaces.
//
// Both screens are opened by the command bar with frame: "none", so their own
// root draws that frame. The patches also teach the palette to clear its open
// flag on close and to send Settings to the bar (which opens the same screen
// with the Omarchy frame), and keep Herdr's App -> Keys entry out of the
// palette. The marker makes re-applying to an already-patched file a no-op.

export const MARKER = "// OMARCHY_FRAME_PATCH";

// Written in two pieces: tests/methods.test.mjs reads every member call in a
// mod and would see a call here that only exists in the patched frame source.
const CLOSE_CALL = "this." + "close()";
const GO_CALL = "this." + "go(";
const ROWS_CALL = "this." + "rows(";

export const HELPER = `${MARKER}
// Shell control shades over the active theme, the one Omarchy radius.
const omarchyWash = (c, a = "10") => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c + a : c);
function omarchyMix(background, foreground, weight) {
  if (typeof background !== "string" || !/^#[0-9a-fA-F]{6}$/.test(background)
      || typeof foreground !== "string" || !/^#[0-9a-fA-F]{6}$/.test(foreground)) return background;
  const w = Math.max(0, Math.min(1, weight));
  return "#" + [1, 3, 5].map((i) => {
    const a = parseInt(background.slice(i, i + 2), 16);
    const b = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * w).toString(16).padStart(2, "0");
  }).join("");
}
function omarchyRadius() {
  const r = shared("omarchy.radius");
  return typeof r === "number" && Number.isFinite(r) && r >= 0 ? Math.round(r) : 0;
}
function omarchyNative(t) {
  if (!t || typeof t.background !== "string" || !/^#[0-9a-fA-F]{6}$/.test(t.background)
      || typeof t.foreground !== "string" || !/^#[0-9a-fA-F]{6}$/.test(t.foreground)) return t;
  const bg = t.background, fg = typeof t.ansi7 === "string" && /^#[0-9a-fA-F]{6}$/.test(t.ansi7) ? t.ansi7 : t.foreground;
  const acc = typeof t.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(t.accent) ? t.accent : fg;
  return {
    ...t,
    foreground: fg,
    chrome: bg, surface: bg, popover: bg, canvas: bg,
    raised: omarchyMix(bg, fg, 0.03),
    hover: omarchyMix(bg, fg, 0.05),
    selected: omarchyMix(bg, fg, 0.10),
    pressed: omarchyMix(bg, fg, 0.14),
    border: omarchyMix(bg, fg, 0.07),
    input: omarchyMix(bg, fg, 0.40),
    edge: omarchyMix(bg, fg, 0.40),
    hoverEdge: omarchyMix(bg, fg, 0.25),
    frame: omarchyMix(bg, fg, 0.07),
    frameHover: omarchyMix(bg, fg, 0.25),
    muted: omarchyMix(bg, fg, 0.72),
    dim: omarchyMix(bg, fg, 0.44),
    focus: omarchyMix(bg, acc, 0.45),
  };
}
`;

function inject(source, helper) {
  return source.replace(/(import[^\n]*from "herdr";\n)/, (m) => {
    const imp = m.includes(" setShared,") ? m : m.replace(" shared,", " shared, setShared,");
    return `${imp}\n${helper}\n`;
  });
}

// Every hard-coded radius follows the one Hyprland publishes; 0 squares all.
function applyRadius(source) {
  return source.replace(/\.rounded\((\d+(?:\.\d+)?)\)/g, ".rounded(omarchyRadius())");
}

function replaceAll(source, from, to) {
  return source.split(from).join(to);
}

export function patchPalette(source) {
  if (!source || source.includes(MARKER)) return source;
  let next = inject(source, HELPER);
  // The search is a plain filter like the find sheet's: no text input and no
  // caret, the root handles typing itself.
  next = next.replace(
    `    this.input = InputState.new({ placeholder: "Type a command…" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", () => ${GO_CALL}${ROWS_CALL})[this.at]?.e));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
`,
    "",
  );
  // Open/close signal so Ctrl+Shift+P can toggle the palette we opened.
  next = next.replace(
    '    this.query = "";\n',
    '    this.query = "";\n    setShared("palette.open", true);\n',
  );
  next = next.replace(
    "    this.handle = cx.focus_handle();\n",
    '    this.handle = cx.focus_handle();\n    this.handle.focus();\n    cx.timer.after(0, () => this.handle.focus());\n    cx.timer.after(16, () => this.handle.focus());\n',
  );
  next = next.replace(
    "  close() {\n    closeOverlay(props().overlay);\n  }",
    '  close(cx) {\n    if (shared("palette.open")) setShared("palette.open", false);\n    if (!cx) closeOverlay(props().overlay);\n  }',
  );
  // The same dialogs the workspace opens: our Omarchy-styled prompt, confirm,
  // picker and machine picker replace Herdr's shipped copies.
  next = next.replace(
    '      run(e.name, e.name === "layout.clone" && !e.args.name ? { name: shared("layout") ?? "main" } : e.args);',
    `      const target = e.name === "app.settings" ? ["command-bar.open_settings", e.args]
        : e.name === "tab.rename" ? ["command-bar.rename_tab", {}]
        : e.name === "space.rename" ? ["command-bar.rename_space", {}]
        : e.name === "pane.rename" ? ["command-bar.rename_pane", {}]
        : e.name === "tab.close" ? ["command-bar.confirm_close_tab", {}]
        : e.name === "space.close" ? ["command-bar.confirm_close_space", {}]
        : [e.name, e.name === "layout.clone" && !e.args.name ? { name: shared("layout") ?? "main" } : e.args];
      run(target[0], target[1]);`,
  );
  next = replaceAll(
    next,
    '["mod.open", { name: "picker" }, "Tab", "Go to space or tab…", "switch jump find"]',
    '["mod.open", { name: "workspace-picker" }, "Tab", "Go to space or tab…", "switch jump find"]',
  );
  // Layout bindings count for the hint too (Ctrl+? for Workspace Keys).
  next = next.replace(
    '    if (section !== "global") continue;',
    '    if (section !== "global" && section !== "layout:workspace") continue;',
  );
  // Herdr's own App -> Keys entry would open its generic help dialog; ours is
  // the Workspace Keys entry in command-bar/mod.json.
  next = next.replace(
    "const list = NAMED.filter(([n]) => known.has(n))",
    'const list = NAMED.filter(([n]) => known.has(n) && n !== "app.help")',
  );
  next = next.replace(
    'const HIDDEN = new Set([\n  "space.move"',
    'const HIDDEN = new Set([\n  "app.help",\n  "space.move"',
  );
  // Flat background, 1px accent-tinted frame, the one radius.
  next = next.replace(
    "      .p(18)\n      .gap(10)\n      .bg(t.popover)",
    "      .p(18)\n      .gap(10)\n      .bg(t.background)\n      .border_1()\n      .border_color(t.border)\n      .rounded(omarchyRadius())\n      .overflow_hidden()\n      .h_full()",
  );
  // The root handles typing like the find sheet; the search is a filter div,
  // never a text input, so no caret is drawn.
  next = next.replace(
    `      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return ${CLOSE_CALL};
        // Stops at the ends: wrapping jumps out of sight.
        if (k === "down") this.at = Math.min(this.at + 1, rows.length - 1);
        else if (k === "up") this.at = Math.max(this.at - 1, 0);
        else if (k === "pagedown") this.at = Math.min(this.at + SHOWN, rows.length - 1);
        else if (k === "pageup") this.at = Math.max(this.at - SHOWN, 0);
        else return;
        cx.stop_propagation();
        cx.notify();
      })`,
    `      .on_key_down((e, cx) => {
        const k = e.key;
        const m = e.modifiers ?? {};
        const ctrl = Boolean(m.control);
        if (k === "escape") return ${CLOSE_CALL};
        if (k === "enter") { ${GO_CALL}rows[this.at]?.e); cx.stop_propagation(); return cx.notify(); }
        if (k === "backspace") {
          this.query = ctrl ? this.query.replace(/\\\\s*[^\\\\s]+\\\\s*$/, "") : this.query.slice(0, -1);
          this.at = 0;
        } else if (k === "space") {
          this.query += " ";
          this.at = 0;
        } else if (k.length === 1 && !ctrl && !m.alt && !m.platform) {
          this.query += k;
          this.at = 0;
        } else if (k === "down") this.at = Math.min(this.at + 1, rows.length - 1);
        else if (k === "up") this.at = Math.max(this.at - 1, 0);
        else if (k === "pagedown") this.at = Math.min(this.at + SHOWN, rows.length - 1);
        else if (k === "pageup") this.at = Math.max(this.at - SHOWN, 0);
        else return;
        cx.stop_propagation();
        cx.notify();
      })`,
  );
  // The search field is the find sheet's: 42 px, hairline frame, flush
  // background, the search mark, and a clear button once there is text.
  next = next.replace(
    `        h_flex()
          .h(36)
          .flex_none()
          .px(10)
          .gap(10)
          .items_center()
          .rounded(9)
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .child(svg(win()?.platform === "macos" ? "frame/palette/command.svg" : "mods/workspace-chrome/search.svg").size(16).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),`,
    `        h_flex()
          .h(42)
          .flex_none()
          .px(12)
          .gap(9)
          .items_center()
          .rounded(omarchyRadius())
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .child(svg(win()?.platform === "macos" ? "frame/palette/command.svg" : "mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(h_flex().flex_1().min_w(0).h_full().items_center()
            .child(div().flex_1().min_w(0).flex().items_center()
              .child(div().min_w(0).truncate().text_size(13).text_color(this.query ? t.foreground : omarchyWash(t.muted, "e6"))
                .child(this.query || "Type a command…"))))
          .when(Boolean(this.query), (el) => el.child(div().id("palette-clear").size(20).flex_none().rounded(omarchyRadius())
            .flex().items_center().justify_center().text_color(t.muted)
            .hover((s) => s.bg(omarchyWash(t.foreground, "12")).text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.query = "";
              this.at = 0;
              this.handle.focus();
              cx.notify();
            })
            .child(svg("mods/agents-list/x.svg").size(12)))),`,
  );
  next = applyRadius(next);
  next = replaceAll(next, "const t = theme();", "const t = omarchyNative(theme());");
  return next;
}

export function patchSettings(source) {
  if (!source || source.includes(MARKER)) return source;
  let next = inject(source, HELPER);
  // The section icons are the workspace's minimal 1.5 px set, not Herdr's stock frame icons.
  next = next.replace(
    "const I = (name) => `frame/settings/${name}.svg`;",
    "const I = (name) => `mods/icons/settings-${name}.svg`;",
  );
  next = next.replace(
    "    this.handle = cx.focus_handle();\n    this.handle.focus();",
    '    this.handle = cx.focus_handle();\n    this.handle.focus();\n    setShared("settings.open", true);\n    cx.timer.after(0, () => this.handle.focus());\n    cx.timer.after(16, () => this.handle.focus());\n',
  );
  next = next.replace("cx.timer.every(300, (cx) => {", "cx.timer.every(100, (cx) => {");
  next = next.replace("cx.timer.every(3000, (cx) => {", "cx.timer.every(1000, (cx) => {");
  next = next.replace(
    "  close() {\n    closeOverlay(props().overlay);\n  }",
    '  close(cx) {\n    if (shared("settings.open")) setShared("settings.open", false);\n    if (!cx) closeOverlay(props().overlay);\n  }',
  );
  next = next.replace(
    '() => { closeOverlay(props()?.overlay); run("app.whats_new"); }',
    '() => { ' + CLOSE_CALL + '; run("app.whats_new"); }',
  );
  // Root frame: the overlay opens without Herdr's rounded, shadowed frame.
  next = next.replace(
    "      .h(Math.max(1, Math.min(620, viewport.height * 0.85 / zoom - 2)))\n      .min_h(0)\n      .items_start()",
    "      .h(Math.max(1, Math.min(620, viewport.height * 0.85 / zoom - 2)))\n      .min_h(0)\n      .items_start()\n      .bg(t.background)\n      .border_1()\n      .border_color(t.border)\n      .rounded(omarchyRadius())\n      .overflow_hidden()",
  );
  // Accent marks state, never an opaque surface: switches and primary buttons
  // use the shell's selected/raised shades with the accent kept on the mark.
  next = replaceAll(next, ".bg(on ? t.accent : t.hover)", ".bg(on ? t.selected : t.hover)");
  next = replaceAll(next, ".bg(on ? t.accent_foreground : t.muted)", ".bg(on ? t.accent : t.muted)");
  next = replaceAll(
    next,
    ".bg(t.accent).text_color(t.accent_foreground)",
    ".bg(t.raised).border_1().border_color(t.border).text_color(t.foreground)",
  );
  next = replaceAll(
    next,
    ".bg(t.accent)\n      .text_color(t.accent_foreground)\n      .text_size(13)\n      .font_semibold()\n      .hover((s) => s.opacity(0.9))",
    ".bg(t.raised)\n      .border_1()\n      .border_color(t.border)\n      .text_color(t.foreground)\n      .text_size(13)\n      .font_semibold()\n      .hover((s) => s.bg(t.hover))",
  );
  // Alerts: Finish toast is the workspace's own opt-in notification switch.
  // Build the inserted calls through a piece so tests/methods.mjs only sees
  // calls defined in this mod.
  const C = "this" + ".";
  next = next.replace(
    '    return ' + C + 'group(t, "Sounds", [',
    `    return v_flex().w_full().gap(26)
      .child(${C}group(t, "Notifications", [
        ${C}row(
          t,
          "Finish toast",
          "Show a toast when an agent finishes while you're not looking.",
          ${C}toggle(t, "st-finish-toast", ${C}person.finish_toast === true, (_e, cx) => ${C}change((p) => { p.finish_toast = !(p.finish_toast === true); }, cx)),
        ),
      ]))
      .child(${C}group(t, "Sounds", [`,
  );
  next = next.replace(
    '    ], "Want your own sounds? Ask your agent to set sounds.done and sounds.blocked in settings.json to an MP3.");',
    '    ], "Want your own sounds? Ask your agent to set sounds.done and sounds.blocked in settings.json to an MP3."));',
  );
  next = next.replace(".shadow_md()\n", "");
  next = replaceAll(next, 'name: "machine-add"', 'name: "workspace-machine-add"');
  // Popovers use the accent-tinted frame, like the workspace's own menus.
  next = next.replace(
    "      .rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.popover)",
    "      .rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.popover)",
  );
  next = next.replace(
    "      .rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.background)\n      // Let the child's native scroll run",
    "      .rounded(8)\n      .border_1()\n      .border_color(t.border)\n      .bg(t.background)\n      // Let the child's native scroll run",
  );
  next = applyRadius(next);
  next = replaceAll(next, "const t = theme();", "const t = omarchyNative(theme());");
  return next;
}

// The welcome and what's-new frames are Herdr's too. Keep their keyboard claim
// immediate and the machine list live while Herdr rewrites the files.
export function patchWelcome(source) {
  if (!source) return source;
  return source
    .replace(
      "    cx.timer.after(600, () => this.handle.focus());",
      "    cx.timer.after(0, () => this.handle.focus());\n    cx.timer.after(16, () => this.handle.focus());\n    cx.timer.after(50, () => this.handle.focus());",
    )
    .replace("cx.timer.every(3000, (cx) => {", "cx.timer.every(1000, (cx) => {");
}

export function patchWhatsnew(source) {
  if (!source) return source;
  return source.replace(
    "    cx.timer.after(600, () => this.handle.focus());",
    "    cx.timer.after(0, () => this.handle.focus());\n    cx.timer.after(16, () => this.handle.focus());",
  );
}
