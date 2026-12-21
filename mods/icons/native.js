// Omarchy native chrome. Every mod draws on the active Omarchy palette from
// theme(), using the shell's own control shades: foreground over background at
// 4% (resting fill), 8% (hover/focus), 12% (hairline), 18% (selected), 22%
// (pressed), 25% (hover edge) and 40% (control edge). Surfaces stay on the
// theme background; menus, popovers and dialogs frame that background with a
// muted 1 px accent-tinted edge (35% accent over background) so borders sit back
// instead of pulling attention. One radius comes from
// Hyprland's live decoration:rounding and is
// published as shared("omarchy.radius"); 0 squares every surface, dots included.
import { shared, theme } from "herdr";

const six = (c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);

export function mix(background, foreground, weight) {
  if (!six(background) || !six(foreground)) return background;
  const w = Math.max(0, Math.min(1, weight));
  return "#" + [1, 3, 5].map((i) => {
    const a = parseInt(background.slice(i, i + 2), 16);
    const b = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * w).toString(16).padStart(2, "0");
  }).join("");
}

export function radius() {
  const r = shared("omarchy.radius");
  return typeof r === "number" && Number.isFinite(r) && r >= 0 ? Math.round(r) : 0;
}

export function native(t = theme()) {
  if (!six(t?.background) || !six(t?.foreground)) return t;
  const bg = t.background;
  const fg = t.foreground;
  const acc = six(t.accent) ? t.accent : fg;
  return {
    ...t,
    chrome: bg,
    surface: bg,
    popover: bg,
    canvas: bg,
    raised: mix(bg, fg, 0.04),
    hover: mix(bg, fg, 0.08),
    selected: mix(bg, fg, 0.18),
    pressed: mix(bg, fg, 0.22),
    border: mix(bg, fg, 0.12),
    input: mix(bg, fg, 0.40),
    edge: mix(bg, fg, 0.40),
    hoverEdge: mix(bg, fg, 0.25),
    frame: mix(bg, acc, 0.35),
    frameHover: mix(bg, acc, 0.55),
    muted: six(t.ansi8) ? t.ansi8 : mix(bg, fg, 0.58),
    dim: mix(bg, fg, 0.44),
    focus: mix(bg, acc, 0.75),
  };
}
