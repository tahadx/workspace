// Omarchy native chrome. Every mod draws on the active Omarchy palette from
// theme(), using the shell's own control shades: foreground over background at
// 3% (resting fill), 5% (hover/focus), 7% (hairline), 10% (selected), 14%
// (pressed), 25% (hover edge) and 40% (control edge). Surfaces stay on the
// theme background; menus, popovers and dialogs frame that background with a
// muted 1 px accent-tinted edge (18% accent over background) so borders sit back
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

let _radiusVal = 0;
let _radiusFresh = false;

export function radius() {
  if (_radiusFresh) return _radiusVal;
  _radiusFresh = true;
  Promise.resolve().then(() => { _radiusFresh = false; });
  const r = shared("omarchy.radius");
  _radiusVal = typeof r === "number" && Number.isFinite(r) && r >= 0 ? Math.round(r) : 0;
  return _radiusVal;
}

let _nativeKey = "";
let _nativeVal = null;

export function native(t = theme()) {
  if (!six(t?.background) || !six(t?.foreground)) return t;
  const bg = t.background;
  // The palette's bright stop is ansi7 (foreground in Omarchy's theme file);
  // the foreground token can lag behind a theme switch, so prefer ansi7.
  const fg = six(t.ansi7) ? t.ansi7 : t.foreground;
  const acc = six(t.accent) ? t.accent : fg;
  const key = bg + "\0" + fg + "\0" + acc;
  if (key === _nativeKey && _nativeVal) return _nativeVal;
  _nativeKey = key;
  _nativeVal = {
    ...t,
    foreground: fg,
    chrome: bg,
    surface: bg,
    popover: bg,
    canvas: bg,
    raised: mix(bg, fg, 0.03),
    hover: mix(bg, fg, 0.05),
    selected: mix(bg, fg, 0.10),
    pressed: mix(bg, fg, 0.14),
    border: mix(bg, fg, 0.07),
    input: mix(bg, fg, 0.40),
    edge: mix(bg, fg, 0.40),
    hoverEdge: mix(bg, fg, 0.25),
    frame: mix(bg, acc, 0.18),
    frameHover: mix(bg, acc, 0.30),
    muted: mix(bg, fg, 0.72),
    dim: mix(bg, fg, 0.44),
    focus: mix(bg, acc, 0.45),
  };
  return _nativeVal;
}
