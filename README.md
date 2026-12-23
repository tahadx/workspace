# Herdr Workspace

A [Herdr](https://herdr.dev) window driven entirely from the keyboard: folder
tabs in a quiet command bar, the find sheet at the top left, and every action on
a key, from anywhere in the window.

<p align="center">
  <img src="preview.png?v=10" alt="The workspace with the sidebar shown, lettered space marks, a music player in the active tab, and the space list beside it" width="24%">
  <img src="preview-sessions.png?v=1" alt="The Sessions page with saved agent sessions beside a terminal" width="24%">
  <img src="preview-find.png?v=3" alt="The find sheet over the workspace" width="24%">
  <img src="preview-hidden.png?v=2" alt="The workspace with the sidebar hidden and the presence rail in the command bar" width="24%">
</p>
<p align="center">
  <img src="preview-editor.png?v=1" alt="A Neovim pane beside the sidebar" width="24%">
  <img src="preview-keybinds.png?v=1" alt="The workspace keybinds sheet" width="24%">
  <img src="preview-palette.png?v=1" alt="The Omarchy-styled command palette" width="24%">
  <img src="preview-settings.png?v=1" alt="The Omarchy-styled Settings screen" width="24%">
</p>

*Top: the sidebar with Spaces & agents, the Sessions page with saved agent sessions, the find sheet over the workspace, and the sidebar hidden with the presence rail in the command bar. Bottom: an editor pane, the workspace keybinds sheet, the command palette and Settings — all in the same Omarchy chrome.*

## The search sheet — `Alt+F`

**One tree over everything.** Pinned places, spaces, worktrees nested under the
repo they belong to, agents with the sub-agents they started under them. The
header counts the tree and chips what needs you, what is working, what is done;
its New space hint reads `Ctrl+Shift+N` (the binding the keymap picks first).

**Found by what you remember.** Typing matches names, branches, folders, tab
titles and states at once, so `web hotfix` finds a space and its checkout and
`needs you` finds what is waiting. A matched space brings its agents and
worktrees with it; a matched agent can be reached through its space.

**It acts, not just jumps.** `↑`/`↓` or `Ctrl+J`/`Ctrl+K` walk, `Enter` switches
to a space and the shell it already has there (starting one if none), focuses an
agent, opens a checkout or a pin's shell. Then `Ctrl+P`
pins the place, `Ctrl+R` renames it, `Ctrl+Shift+J`/`Ctrl+Shift+K` move the
space a row, `Ctrl+A` starts a worktree from it, `Ctrl+D` closes the space,
stops the agent or removes the checkout. `Esc` or `Alt+F` closes the sheet.

## Pins

`Ctrl+P` in the sheet or the sidebar pins the place under the row. A pinned
place keeps its line above the spaces: no dialog closes it, a shell exiting
leaves the row with its checkouts under it, and the header still counts it as a
space — the number never drops while the row is there. Opening it again comes
back to the same slot. A pin opens its own space by id and falls back to its
folder only when that space is gone; a pinned row names the place, never a
folder the program inside happens to report, and a new space started from it
opens there. Every other unnamed row is the path it is in. `Ctrl+P` again
unpins it. The pin sits at the row's end, visible when pinned and on the row
the keyboard is on.

## The sidebar

The mark and the find-sheet pill at the top, then spaces and agents in one
223 px column. The pill reads "Search anything" (just "Search" when the
sidebar is narrow) and shows `Alt F` as quiet text at its right; the button
beside it hides the sidebar, which reappears at the width it remembered.

- **Agents, by what they need.** Groups run Needs you → Done → Working → Idle,
  each with a count and a chevron that folds it. Rows carry the program's mark,
  the agent's name, its space, how long it has been in that state and a status
  mark, and a sub-agent sits under the agent that started it. Other machines
  get their own foldable header with its connection state, and a machine that
  needs a login says the command to run.
- **Worktrees.** Nested under their repo with branch, ahead/behind and
  uncommitted marks; the row's menu makes, opens and removes them. A worktree
  row carries the quiet `↳` before its branch mark, and children sit one 18 px step in, so
  `feat/share-exports` and `OpenCode` stay readable at 223 px.
- **New space is a place.** Made while you are in a worktree it starts in the
  repo's main checkout — or goes to the space already open there — instead of
  becoming another row in the same checkout. The search sheet closes onto the
  place it made, so it never sits over the new space with an old list.
- **Pins first**, then the rest. Click a row to go there, right-click for its
  menu.
- **Settings > Look.** This layout's own choices: pane gaps (off by default, a 1 px seam; 4, 8 or 12 widen it),
  space marks and helpers (shown or folded). A space's mark is a compact 18 px
  tinted tile in its own colour everywhere — the sidebar, pins, find sheet,
  command bar and notifications: **Color** holds only the small colour square,
  **Letter** holds the space's two initials in that colour (`VT` for `volt`,
  `RM` for `reel-main`).
- **A bar of its own.** When a list outgrows its box, a 3 px accent thumb runs
  down its edge — no track, 4 px under the pointer — and the keyboard keeps its
  row on screen.

**Sidebar or hidden.** `Ctrl+Shift+B`, or the button beside the search, hides
the sidebar; it reopens at its remembered width and there is no compact rail.
The layout's keys stay on the always-mounted command bar and keep working while
it is hidden; with the sidebar gone, the bar's left edge keeps the mark and a
button that brings the sidebar back. Agent activity sits on the Pinned header,
and fold chevrons and the pin appear only on the hovered or focused row.

## The command bar

The space, then its tabs as folder tabs: 35 px, flush with the bar's lower edge,
the active one filled with the terminal's own background (or the colour a
full-screen program paints) and lifted by small feet. A tab carries the
program's tile, its live name, a working spinner or a blocked/done dot, an
`accent` unzoom mark and a close button on the active one. `+` opens the new-tab
menu; the command palette button, `Files` and `Changes` sit at the right. Click
selects, the wheel switches, a drag reorders, a double click renames, a right
click opens the tab menu. The sidebar footer carries the keyboard button for
the keybinds sheet and Settings.

## Install

Herdr **0.1.15+** and `git`; the machine list uses `hc`, which ships with Herdr.

```sh
git clone https://github.com/tahadx/workspace.git
cd workspace
./install.sh
herdr-app do layout.switch --name workspace
```

`install.sh` copies the layout, its mods and its theme into
`~/.config/herdr-app`, then merges this layout's keys into `keys.json`, adding
only the bindings your file is missing. `HERDR_APP_HOME` installs elsewhere.

## Keys

`Ctrl+Shift+B` toggles the sidebar shown/hidden, `Alt+B` puts the
keyboard in it, `Alt+F` opens the search sheet. The sidebar's own keys live on
the command bar, so they keep working while it is hidden. `Ctrl+?` or the
keyboard button in the sidebar footer opens the workspace's own keybinds
sheet; the command palette has the same command under **Workspace → Keys**:
written in the workspace's words, grouped by task, and read live from
`keys.json`. Every binding is in [docs/bindings.md](docs/bindings.md).

## Theme

`themes/omarchy.json` is the palette it is drawn for; any theme works by
pointing the layout's `theme` at a name in `themes/`. Omarchy rewrites that file
from your current theme on every theme switch, so a local diff after switching
is expected: the committed copy is the default for users without the Omarchy
integration, and everyone else's is generated on their own machine. The chrome
follows Omarchy natively: the shell's 4/8/12/18/22/25/40% control shades and
flat 1 px 7% foreground hairlines on every frame, menu and input (no accent edges),
Hyprland's live corner rounding (0 makes every surface square), and the fontconfig `monospace` alias `omarchy font set`
writes for both UI and terminals. Without Omarchy those two syncs are skipped:
the committed theme stays as-is, corners stay square, and the user's own font
settings are left untouched. Herdr's command palette, Settings screen, Files and
Changes panels, notifications, and its dialogs (rename, confirm, Add a machine,
Go to…) are replaced by workspace-owned mods in the same chrome and opened
without Herdr's rounded, shadowed frame; the command bar re-applies the frame
look on every load. Notification marks follow the Space marks setting.

## Sounds

Notifications use T3 Code's chimes: `sounds/t3code-done.mp3` when an agent
finishes and `sounds/t3code-blocked.mp3` when one needs you. `install.sh` copies
them and fills `settings.json`'s `sounds.done` / `sounds.blocked` when those
paths are empty, keeping any sound you already chose. Settings → Alerts previews
and replaces them like any other Herdr sound.

## More

`RECIPE.md` is the brief another agent can rebuild it from,
[docs/rules.md](docs/rules.md) is the behaviour contract it must keep,
[docs/design.md](docs/design.md) records
the design language, and `layouts/workspace.json` is the window. The checks are
`node tests/*.test.mjs` and `herdr-app check mods/<name>`. Listed at
[herdr.dev/layouts/tahadx/workspace](https://herdr.dev/layouts/tahadx/workspace).
MIT — see [LICENSE](LICENSE).
