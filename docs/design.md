---
version: alpha
name: Workspace
description: "A keyboard-driven Herdr window with quiet chrome, one command bar, and a focused terminal card."
colors:
  background: "#142620"
  foreground: "#dfede5"
  selection: "#2b5147"
  cursor: "#f0faf4"
  accent: "#8bcbb1"
  accent-foreground: "#142620"
  solid: "#8bcbb1"
  solid-foreground: "#142620"
typography:
  sans:
    fontFamily: Geist
    fontSize: 13px
  mono:
    fontFamily: JetBrains Mono
    fontSize: 15px
rounded:
  chip: 4px
  control: 8px
  card: 11px
---

## Overview

An Operate surface: the window is a place to work, not a showcase. Its chrome
is quiet and its information is dense but scannable. Expression is spent on
precise detail — one hairline, one accent, one status mark — never on
decoration.

## Colors

Every mod reads its colours from `theme()`, so the chrome follows the Omarchy
theme instead of carrying its own palette. The accent marks the pane with the
keyboard, the active row's spine, the working state, and the translucent wash on
the row the keyboard is on; it is never an opaque surface. Space marks and
program tiles are the only saturated fills: a colour chip by default, or a tile
whose initials stay white on the solid colour, chosen in Settings.

## Typography

The UI font carries labels and rows; the mono face carries terminals and data.
Control labels and counts stay in the UI font's small scale, which is recorded
in `RECIPE.md`. Weight, not size, separates an active row from the rest; the row
under the keyboard is separated by its wash, never by weight.

## Layout

One command bar carries the place and its folder tabs; the sidebar's top row
holds the mark, the way into the find sheet and the control that hides the
sidebar; the work area frames the active tab as a card. The sidebar drags the
window, but its rows and buttons stop the press so a click stays a click. When
the sidebar is hidden, the command bar's right edge takes on the live agents as
a compact presence rail: one quiet chip per agent with its space's mark and
name, its program's mark and its state inline (a breathing `!`, a turning ring, a
finished dot, a hollow idle ring). Every chip has the same parts. Only the agent
on screen is filled and ringed in `accent`, matching
the active tab's filled card; the rest are plain text until hovered. The chips
are the only count — no label, no aggregate pill. Seven fit on a wide bar; `+N`
opens a scrollable list of the rest. `Alt+J` / `Alt+K` step the focused agent in the
rail's order (`Alt+N` / `Alt+P` are aliases); its chip is filled and ringed in
`accent`, and one small `ALT J/K` keycap sits before the chips. It is the sidebar's
list kept in view, never a second copy of it.

## Elevation & Depth

A half-pixel, low-alpha hairline and a soft shadow are the whole depth language.
Focus is carried by the active tab, and inside a split by a half-pixel `accent`
ring on the focused pane. Every pane is an 11 px rounded card cut smoothly by
the app, and the ring follows that curve. Its resting border is the same half-pixel in the pane's
background, so gaining focus never moves or reflows the text, and nothing dims.
Split panes are joined by a 1 px seam where the `chrome` field shows through —
the default's divider, never a gutter. Hairlines are either the
theme's `border` (the sidebar/work divider) or a low-alpha foreground wash (the
find sheet's section rules), so they stay quiet on every surface. A selected row is a wash, never a border:
changing the selection must not move the row's text by a pixel.

## Shapes

Corners follow the `rounded` roles: chips, then controls and rows, then cards.
The sidebar keeps 7 px corners and its older, subtler geometry; the find sheet
uses 9 px corners, 36 px space/agent rows and a 20 px mark. Both share one 18 px child
step: a worktree or checkout row uses its branch mark as the tree mark, and an
agent row carries the quiet `↳`. Icons are Herdr's own set, drawn and never font glyphs,
copied whole from the app so a refresh after a Herdr update is one copy.

## Do's and Don'ts

- Do keep row and group counts in the same pill; the sidebar's total is quiet
  text beside `Spaces`. Keep the three marks distinct: the
  keyboard's row takes the accent wash, the focused agent the neutral selected
  fill, and the active place only its spine and heavier name (its fill returns
  only when no agent inside it has the window). The sheet opens with its first
  highlight on the current place. A worktree or checkout row's branch mark is
  its tree mark; an agent row uses one quiet `↳`. There is no hairline gutter.
- Do keep the hidden sidebar's agents in the command bar's presence rail:
  the app's order, one chip per agent that names its space, the state inline, and
  a click that lands on the agent it drew. Fill and ring only the agent on screen,
  and name the step keys in one small keycap beside the rail. It leaves when the
  sidebar returns, so the Spaces row is still the one aggregate there.
- Do show the search binding in the top-left pill as quiet text (`Alt F`, or
  `⌥F` on mac), the way the app's own search does. The label shortens first, then
  the hint drops. The find sheet shows its New space binding as a keycap,
  preferring Ctrl when both Ctrl and Alt are bound.
- Do keep the sidebar's two states — shown at its remembered width, or hidden —
  reachable from one control and from the same key.
- Don't add floating tabs, a second accent, a selected-row border, or looping
  motion beyond the slow breath of a `Needs you` chip.
