---
version: alpha
name: Workspace
description: "A keyboard-driven Herdr window that follows Omarchy's native chrome: the theme palette, the shell's control shades, Hyprland corners and the monospace font."
colors:
  background: "#201c16"
  foreground: "#ebddc0"
  selection: "#414d34"
  cursor: "#fff4d9"
  accent: "#eab869"
  accent-foreground: "#201c16"
  raised: "#26221b"
  hover: "#2a261f"
  border: "#2e2a24"
  selected: "#342f27"
  muted: "#b2a791"
  edge: "#71695a"
typography:
  ui:
    fontFamily: JetBrainsMono Nerd Font
    fontSize: 13px
  terminal:
    fontFamily: JetBrainsMono Nerd Font
    fontSize: 16px
rounded:
  base: 0px
---

## Overview

An Operate surface: the window is a place to work, not a showcase. Its chrome
is quiet and its information is dense but scannable. It is drawn as a native
Omarchy application, the way T3 Code follows the shell: the active Omarchy
theme supplies the palette, the shell's control tokens supply every fill and
edge, Hyprland's live rounding supplies the one corner radius, and the
fontconfig `monospace` alias supplies the font. Expression is spent on exact
state — one hairline or frame, one accent, one status mark — never on
decoration.

## Colors

Every mod reads the active palette through `theme()` and maps it into Omarchy's
native chrome (one `native.js` in each mod). Surfaces — window, sidebar,
command bar, work area, panes, menus and sheets — sit on `background`. Foreground
over background supplies the shell's control shades: `raised` at 3%, `hover` and
focus at 5%, the hairline `border` at 7%, selected at 10%, pressed at 14%, the
hover edge at 25% and the control edge at 40%. `muted` is a 72% foreground mix
for normal-weight text and metadata, and `dim` is a 44% foreground mix for
quiet hints. Text selection is the theme's
`selection` with the bright foreground.

`accent` marks focus (the active place's spine, the keyboard row's wash, the
working state, the active tab's unzoom mark); it is never an opaque surface and
never draws a border. Menus, popovers, dialogs, panels, notifications, tooltips
and inputs are flat `background` (or the shell's small fills) framed with the
same 1 px 7% foreground hairline as the sidebar and top bar, with no accent in
any frame, icon tile or search field and never a full-strength accent or white
border. Focus is carried by fills, weight and spines, not an accent outline. The
sidebar search pill stays on the same 7% foreground hairline as the separators. There are no shadows, gradients or translucent chrome. Space marks and
program tiles are the only saturated fills. A space mark is one small square
tile in both modes, tinted with the space's colour and edged in that same colour:
Color mode holds only a small solid square of the colour; Letter mode holds the
space's two uppercase initials in the colour (first letters of the first two
words, else the first and last letter) — never white on a solid fill, chosen in
Settings. Both keep their identity colours from the theme or program table.
A notification's leading mark is the same 18 px tile: the program icon inside
it, or the level colour's two-letter initials / small square following the Space
marks setting.

Space marks, program tiles and status colours follow the theme palette;
`working`, `blocked`, `done` and `idle` are the theme's own semantic colours,
never a second accent.

## Typography

One family carries the whole window: the monospace family the fontconfig alias
`omarchy font set` writes. The command bar syncs `font` and `ui_font` in
`settings.json` from `fc-match monospace`, so changing the Omarchy font lands in
the UI and terminals together. There is no sans face of its own. Control labels
and counts stay in the UI font's small scale, recorded in `RECIPE.md`; weight
and ink separate emphasis: medium and semibold labels use `foreground`,
normal-weight rows and copy use `muted`, and quiet metadata uses `dim`, coloured
state marks keeping their semantic colour. The row
under the keyboard is separated by its wash, never by weight.

## Layout

One command bar carries the place and its folder tabs, each tab separated by a
smooth 1 px hairline; the sidebar's top row
holds the search pill that opens the find sheet and the control that hides the
sidebar; the work area frames the active tab as a card. A very muted 1 px
`border` separates the sidebar from the work column and the top bar from the
work area, clean enough to read as two regions without drawing a frame. The sidebar drags the
window, but its rows and buttons stop the press so a click stays a click. When
the sidebar is hidden, the command bar's right edge takes on the live agents as
a compact presence rail: one quiet chip per agent with its space's mark and
name, its program's mark and its state inline (a quiet `!`, a working spinner,
a finished dot, a hollow idle ring). Every chip has the same parts. Only the agent
on screen is filled in `selected`, matching the active tab's filled card, with
the neutral hairline; the rest are plain text until hovered. The chips
are the only count — no label, no aggregate pill. Seven fit on a wide bar; `+N`
opens a scrollable list of the rest. `Alt+J` / `Alt+K` step the focused agent in the
rail's order (`Alt+N` / `Alt+P` are aliases); its chip is filled in `selected`
with the neutral hairline. It is the sidebar's list kept in view, never a second copy of it.

## Elevation & Depth

Flatness is the native depth language. There are no soft shadows, blur or
gradients: depth is carried by the shell's 4/8/12/18/22/40% foreground mixes
and by 1 px 7% foreground hairlines on controls, menus, popovers, dialogs,
panels, notifications and rules alike. Never an accent-tinted, full-strength
accent or white border. Every overlay opens without Herdr's own rounded, shadowed frame so
the mod draws that flat soft edge itself. Focus is carried by the active tab,
and inside a split by a 1 px `border` hairline on the focused pane. Every pane's
corners follow the one Omarchy radius, and the ring follows that curve. Its
resting border is the same 1 px in the pane's background, so gaining focus
never moves or reflows the text, and nothing dims. Split panes are joined by a
1 px seam where the shared background shows through. A selected row is a wash,
never a border: changing the selection must not move the row's text by a pixel.

## Shapes

Corners follow one source, not a scale: Hyprland's live
`decoration:rounding`, read by the command bar and published as
`shared("omarchy.radius")` just as Omarchy's T3 Code stylesheet follows it.
Every framed surface — controls, rows, tabs, chips, keycaps, menus, dialogs,
the find sheet and pane cards — takes that one radius. When the rounding is 0,
every surface is square, including pills and status dots; when it is N, the
same N rounds them all and small dots clamp to circles. The sidebar keeps its
two states at its remembered width; the find sheet uses 36 px space/agent rows
and a 20 px mark. Both share one 18 px child step: a worktree or checkout row
carries the quiet `↳` before its branch mark, and an agent row carries the same `↳` before its program mark.
Icons are Herdr's own set, drawn and never font glyphs, copied whole from the
app so a refresh after a Herdr update is one copy.

## Do's and Don'ts

- Do keep row and group counts in the same pill; the sidebar's total is quiet
  text beside `Spaces`. Keep the three marks distinct: the
  keyboard's row takes the quiet accent wash, the focused agent the neutral selected
  fill, and the active place only its spine and heavier name (its fill returns
  only when no agent inside it has the window). The sheet opens with its first
  highlight on the current place. A worktree or checkout row carries the quiet
  `↳` before its branch mark, and an agent row carries the same `↳` before its
  program mark. There is no hairline gutter.
- Do keep the hidden sidebar's agents in the command bar's presence rail:
  the app's order, one chip per agent that names its space, the state inline, and
  a click that lands on the agent it drew. Fill and ring only the agent on screen.
  It leaves when the sidebar returns, so the Spaces row is still the one aggregate
  there.
- Do show the search binding in the top-left pill as quiet text (`Alt F`, or
  `⌥F` on mac), the way the app's own search does. The label shortens first, then
  the hint drops. The find sheet shows its New space binding as a keycap,
  preferring Ctrl when both Ctrl and Alt are bound.
- Do keep the sidebar's two states — shown at its remembered width, or hidden —
  reachable from one control and from the same key.
- Do keep every colour on `theme()` and the shell's 4/8/12/18/22/25/40% mixes,
  every framed surface on the one Omarchy radius and its flat 1 px 7% foreground
  hairline with no shadow — sidebar, find sheet, panels, menus, dialogs,
  notifications, palette, Settings and inputs alike — never an accent-tinted,
  full-strength accent or white border.
- Do let the Omarchy theme, `omarchy font set` and Hyprland's corners land
  live: the shell and T3 Code already follow them, and this window must too.
- Don't add floating tabs, a second accent, a selected-row border, a second
  font, hardcoded radii or colours, shadows, gradients, or looping motion
  beyond the working spinner. Every spinner is that one native ring and keeps a
  stable element identity, so a live update or a sibling appearing never
  restarts its turn.
- Don't edit `themes/omarchy.json` or Herdr's shipped mods; Omarchy and Herdr
  rewrite them, and this layout owns its copies.
