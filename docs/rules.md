# Workspace: the rules this setup must keep

This file is the behaviour contract for this Herdr setup: read it before changing the
layout, the sidebar, the find sheet, or their keys. `mods/agents-list/workspace-engine.js`
is the mechanics. If the code and this file disagree, stop and ask — do not pick one.

## 1. The window

- It is **one layout** (`layouts/workspace.json`). The sidebar has **two states**: shown
  at the width it remembers (223 px by default), or hidden. There is no compact rail.
  Switching states must never restart a mod, reset a list, or lose a selection.
- **shown** — the sidebar, whose 46 px top row carries the Herdr mark, the find-sheet
  pill and the button that hides it, plus the 46 px command bar. The sidebar is not
  resizable; its width comes from `shared("sidebar.width")`. A remembered width below
  160 px is ignored when showing, so an old rail width can never open a squeezed full list.
- **hidden** — the command bar only, with the mark and a button that brings the sidebar
  back at its left edge. Every layout key still works from the bar (it stays mounted);
  the sidebar being gone must not disable a command. The bar's right edge carries the
  compact agent presence rail (§14), so no live agent disappears with the list.
- The top-left search pill's key hint is **quiet text**, not a keycap: `Alt F` on
  Linux, `⌥F` on mac, the same spelling the app's own search uses. The label gives
  way first (`Search anything` → `Search` at 240 px), then the hint (below 200 px);
  the pill never ellipsizes its own label.
- `Ctrl+Shift+B` toggles shown ↔ hidden; the sidebar's top row hides it, and the bar's
  left-edge button restores it. `Alt+B` puts the keyboard in the sidebar and takes it back,
  opening the sidebar if it is hidden. Focus never resizes a sidebar that is already shown:
  it keeps the width it has, and only a hidden one is reopened at the remembered width.
- The **find sheet** (`Alt+F`) exists in both states. It must never depend on the sidebar
  being visible or focused.

Terminology used in this file:

| Word | Means |
| --- | --- |
| space | A Herdr space, live or pinned |
| place | A space, or a pin whose space is gone |
| worktree | A git checkout, nested under its repo |
| pin | A place kept on purpose (see §3) |
| agent | A live agent terminal; sub-agents nest under their starter |
| row | One line in the sidebar or the sheet |
| the views | The sidebar and the find sheet together |

## 2. Two views, one logic — non-negotiable

- The sidebar and the find sheet are **the same list drawn twice**. They live in one mod,
  `agents-list`: `workspace-engine.js` decides, `sidebar.js` and `palette.js` only draw
  and walk their own rows.
- They must agree on **everything**: membership, tree shape, ordering, pins, worktrees,
  agents, icons and colours, add/remove/rename, and the keys that act on a row.
- **Never implement a rule in one view.** Put it in the engine, cover it with a test, and
  let both views render it. A change that exists only in `palette.js` or only in
  `sidebar.js` is a bug.
- A view may abbreviate *presentation* (a chip instead of a full title); it may never
  change *which rows exist*, their order, or what an action does.
- Tree depth is drawn the same in both views. A child sits one **18 px step** in;
  a worktree or checkout row's branch mark is its tree mark, while an agent row
  carries the quiet `↳` in front of its program mark. No hairline gutter or branch
  ladder in either view. The sidebar's worktree/checkout rows keep a 22 px gutter
  so the branch mark still reads as one step in.
- When the person says "update the view", they mean **both**.

## 3. Pins

- Why pins exist: in stock Herdr a space disappears when its shell exits. Some projects
  must stay available. A pin keeps the place in the list even when no live space backs it.
- **Unpinned is the default**: exited means gone. A pin is the deliberate exception, not
  a second kind of space.
- `Ctrl+P` toggles a pin on the row under the keyboard (both views). Pinned places sit
  **first**, in their own order, then every other place in the shared order (what needs
  you, done, working, idle). There is no Pinned block and no status header: a place's
  state shows on its own row, and the fixed Spaces row carries the activity readout.
- **A pin fixes the place's name.** A pinned row keeps the name it was pinned with — the
  pin's own name, else the folder it names — wherever its shell `cd`s afterwards: pinned in
  `laravel`, gone into `laravel/go-framework`, it still reads `laravel`. An **unpinned**
  space is only a spot to work, so it follows where its shell is (Herdr's live name). A
  rename made after pinning is newer than the pin and wins.
- **One rule, every view.** A row's name comes from the engine (`spaceName`), never from
  how the row is drawn or grouped, so a pinned place reads the same in the sidebar, a search
  result and the command bar. The bar cannot import another mod, so it reads the same
  `spaces.pinned` list with the same rule; it must never fall back to Herdr's live name
  for a pinned place.
- A pin is a **place**, not a folder label: its name survives a `cd`, and a shell started
  from it opens in its folder. A pin keeps its slot; reopening it comes back to that slot.
  If its space is gone, open by folder; otherwise open the space by id.
- **A pin at a repo opens the repo, not a branch.** When the pinned space moves into a
  worktree, that space is the checkout row under its repo (see §6); the pin still names the
  main checkout it was made for, so its row opens a shell there, never `feat/…`. Only a pin
  made inside that checkout names the worktree and opens it.
- **A pinned worktree keeps its checkout.** A pin is also the promise that the place stays
  put: a pinned space standing in a worktree keeps its worktree record wherever its shell
  `cd`s — into the main checkout, a subfolder, another repo, or a folder with no repo. Only
  a move into another checkout of the same repo follows the shell. An unpinned worktree
  space still follows its shell. `pinSpace` holds the record for a pinned space, so both
  views keep the repo's worktrees under the pin; a `cd` must never demote it to an ordinary
  space and drop its rows.
- A pin that is gone still counts as a place (§10). A pinned worktree is a checkout, not an
  extra place — never count it twice.
- The pin is an **action, not a badge**: it appears only on the row under the keyboard or the
  pointer, in both views. Clicking it runs the same pin/unpin action as `Ctrl+P` and must not
  also open the row. A pinned place shows the unpin mark (`pin-off`), never the add-pin mark.

## 4. Ordering

- Order is changed **one step at a time, up or down** (`Ctrl+Shift+K` / `Ctrl+Shift+J`),
  the same in both views. No drag-only path, no jump commands that skip rows.
- It applies to pinned places, plain spaces, and worktree siblings under their repo, per
  machine. Reordering inside a repo's worktrees moves that checkout among its siblings,
  not the top-level spaces.
- Holding the key repeats the step; the order persists (the `order` map inside
  `workspace.state` for checkouts, `space.move` for spaces).
- The selected row moves with the item and stays selected. Ordering must not rebuild the
  list or flash another row.

## 5. Search (`Alt+F`)

- The sheet searches **everything**: spaces, pins, worktrees, branches, folders, agent
  names and tab titles. Terms are ANDed (`web hotfix`).
- **It searches the name it draws.** A result is ranked by the place's name from §3 (the
  pin's name for a pinned place, the live folder for an unpinned one), so typing what a row
  says finds that row and a result never wears a name the query did not match. The live
  folder a shell is in is still a low-weight field, marked with its own tag — a pinned
  `laravel` whose shell went into `go-framework` answers a search for either, and reads
  `laravel` with a `go-framework` tag in both cases.
- Its **first highlight** is where the person already is: the focused agent, else the
  active space or worktree. One row carries it, never the agent and its parent together.
- **A matched space brings its family**: the space, all its worktrees, and their agents.
- The sheet's header carries the **New space** binding as a keycap, read from the
  keymap and preferring Ctrl when both `Ctrl+Shift+N` and `Alt+Shift+N` are bound.
  The top right does not repeat the close binding; `Esc` closes and the footer says so.
- **A matched worktree or agent is highlighted, never shown bare**: its space (or its
  repo/pin family), the sibling worktrees and the agents stay visible around it, so the
  result reads as the place it belongs to.
- `Enter` acts on the highlighted row: a space is shown, an agent is focused, a worktree
  is opened, a pin opens its place. `Esc` or `Alt+F` closes and returns the keyboard.
- Opening the sheet must show the current truth on the first frame — same live data as the
  sidebar, no stale snapshot, no git call of its own before the first paint.

## 6. Worktrees

- A worktree made or removed **shows immediately in both views**, with no manual refresh,
  no reopening the sheet, and no app restart.
- "Immediately" is driven by watching the **repo's git directory** (HEAD, refs, worktree
  records), not the working tree, because agents write source files constantly. A burst
  of events is read once after it settles; one scan feeds both views.
- A worktree created by an agent while working counts exactly like one created by hand.
- The row appears in its repo's group, in order, with its branch, ahead/behind and
  uncommitted marks once git answers; until then it may show as pending, never missing.

## 7. Agents

- Agents are **live, derived from terminals** — never a saved copy or a configured list.
  One row per session; a sub-agent nests under the agent that started it.
- Placement follows where the agent is **active**:
  - working on the repo's main checkout → under the space, **above that space's
    worktrees**;
  - working in a checkout → under **that worktree**, indented as its child (never appended
    after it at the checkout's own level);
  - never both, never duplicated, never left on the old place.
- **Follow moves automatically.** When an agent's space/cwd moves to another worktree —
  including one it just created — both views move its row at once: the new place shows it,
  the old place loses it. The person must not have to open the worktree or open the agent
  by hand, and must not see it in two places in between.
- This is a watcher/live-data concern, not a refresh button. The sheet and sidebar read the
  same resolved picture. No code here may pick a different agent than the one the person
  clicked: the highlight follows the agent (§14), never just its space or worktree.
- **A split follows the agent, not its shell.** `Ctrl+Shift+O` / `Ctrl+Shift+E` (and
  `Alt+Shift+Enter` / `Alt+Enter`) open the new pane in the folder the agent's session
  moved to, never in the main checkout its shell still sits in. If the shell is already
  there, the split is a normal split.

## 8. Add, remove, rename

- All three are **optimistic and in place**: the row appears, changes, or leaves at once;
  the list is keyed by identity and updated in place, never rebuilt (no flicker, scroll
  jump, or lost selection).
- **Remove** (space or worktree): the row stays where it is, dims, shows a spinner and
  "Removing…"; `Enter` and clicks do nothing on it while it is going. On success it leaves
  once; on failure it stays with the reason. Never remove it before git confirms, and never
  show it twice.
- **Rename** applies at once through Herdr's prompt and keeps the row in place. If a rename
  ever becomes slow, give it the same dim-and-block treatment as removal.
- **New space / new worktree** appears in its place immediately. When the sheet made it,
  the sheet closes onto the new place instead of hovering over it with an old list.

## 9. Terminal hover

- Hovering a terminal **focuses** it (the same `pane.focus` a click runs), so the focus and
  active look follow the pointer like a tiling window manager.
- Only when the window is active, and only for terminal panes. Leaving does not unfocus —
  hover moves focus in, it does not fight the keyboard.
- Clicks and text selection must still reach the program underneath.

## 10. The space count

- There is **one number**, the same in the sidebar header and the sheet header, derived from
  places: live spaces **plus** pins whose space is gone, with worktree spaces counted as
  checkouts rather than extra places, and pins deduplicated.
- It is not `spaces().length`. A pinned space whose shell exits must not drop the number,
  because its row is still there.
- It updates with the list, from the same derivation — no separate timer, no cached header.

## 11. Settings

- **One set of settings for the whole window.** Fonts, font sizes, the UI font, zoom,
  theme and appearance, terminal line height / cell width / scroll speed, sounds and the
  worktree directory come from the same source everywhere. No mod keeps its own copy of a
  setting — no duplicated font, text size or theme colour. The only fixed colours are
  identity marks (a place's avatar, a program's tile), which look the same in both views.
- **A settings change must land across the whole setup at once** — sidebar, find sheet,
  command bar, pane chrome, terminals, dialogs and overlays — with no restart and no
  layout switch. Changing the font size must not leave one panel at the old size.
- The layout's own choices live in its `options` and are read live: **Pane gaps**
  (Off / 4 / 8 / 12, Off by default), **Space marks** (Color / Letter, Color by
  default) and **Helpers** (Show / Folded, Show by default). No choice may be
  honoured in one view only; the mods read them from `layoutOptions()` in render.
- Every pane is an 11 px rounded card separated by the 1 px `chrome` seam. Focus
  is a half-pixel `accent` ring on the focused card, following its corners; the
  resting border is the same width in the pane background, so focus never moves
  text, nothing dims, and a lone pane has no ring.
- Read colours from `theme()`, write sizes in px at **zoom 1** (the app scales them), and
  take fonts and terminal metrics from the layout/settings. Never hardcode a font family,
  a hex colour, or a window-pixel size that assumes the current zoom.
- **A value has one owner: never state it twice.** Fonts and terminal metrics belong to
  `settings.json`; the layout leaves those fields **unset** so the Settings screen can
  change the window. The layout owns its geometry, theme and colours. Stating a
  settings-owned field in the layout silently shadows the setting — that is how the
  screen came to promise `terminal_line_height: 1` while the window drew `1.15`.
- Settings Herdr applies itself — zoom, the theme picker, fonts, sounds, the worktree
  directory — must land live everywhere. Nothing may keep a second copy or ignore one.
- Dialogs and menus follow the same rules: no separate text scale, no fixed widths that
  only fit one font size.

## 12. No duplication

- **Every thing appears exactly once**: one row per space, one per worktree, one per agent
  session. No view may show the same thing twice — not inside one view, not between the
  sidebar and the sheet, not across machines.
- A worktree is either **nested under its repo** (as a checkout row) or **open as its own
  space** under that repo — never both. Opening a checkout moves the row; it does not add
  one, and closing it puts the checkout row back.
- A **pinned place that still has its live space** is one row, not a pin row plus a space
  row. A pin whose space is gone still appears once.
- An **agent is one row per session**, even when two terminals report the same session id.
  When a terminal reports no session record at all (opencode `--auto` does this), the same
  program + title + the folder its TUI published still count as one session — two folders
  or two programs keep two rows. A sub-agent stays under the agent that started it and is
  not also listed on its own.
- De-duplication lives in the engine and both views consume it. When two sources can
  describe the same thing (`spaces()`, the checkout list, agent terminals, pins), the
  engine resolves them to **one identity**.
- Identity is id / path / machine, **not name**: two different branches with the same title
  are two rows; one checkout seen through two sources is one.

## 13. Where this lives

| Piece | File |
| --- | --- |
| Window, sidebar block, command bar, pane chrome | `layouts/workspace.json` |
| Shared rules, tree, pins, ordering, removals, git, agent placement | `mods/agents-list/workspace-engine.js` |
| A place's name (pin vs live folder, worktree branch) | `mods/agents-list/workspace-engine.js` (`spaceName`), mirrored by `mods/command-bar/main.js` |
| Sidebar drawing and its keyboard | `mods/agents-list/sidebar.js` |
| Find sheet drawing and its keyboard | `mods/agents-list/palette.js` |
| Sidebar visibility and its control | `mods/sidebar-top/main.js` (hide), `mods/command-bar/main.js` (restore) |
| Hover-to-focus and the pane header | `mods/glass-pane/main.js` |
| Settings and look | `settings.json`, the layout root's look fields, `themes/` |
| Bindings | `keys.json`, `docs/bindings.md` |
| Shared state keys | `spaces.pinned`, `workspace.state` (its `git`, `trees`, `spacePins` and `order`), `worktree.removing`, `worktree.removalFailed`, `space.closing`, `sidebar.width` |

Verify a change with:

```sh
node tests/*.test.mjs
herdr-app check mods/agents-list
herdr-app check mods/sidebar-top
herdr-app check mods/command-bar
herdr-app check mods/glass-pane
herdr-app check mods/worktrees
```

## 14. Row controls and status

- **An agent click highlights the agent.** Clicking an agent row focuses its terminal and
  the filled selection marker moves to that agent row in both views. Its space or
  worktree may keep a spine and heavier name to show where it sits, but must not keep the
  filled highlight on its own. Never leave the parent row marked while the agent the person
  clicked is unmarked.
- `Enter` on a **space or worktree** goes back to the **terminal that place already
  has on its own branch** — a pane in one of the space's tabs standing inside the
  folder the row names: a worktree's recorded checkout, else the folder a pin keeps,
  else the recorded checkout of an unpinned space while that space still stands in
  it, else where that space's shell is now. The folder a space was made in is only
  the fallback when no pane is left. Only when there is no such shell does it start
  a **new shell** there, in that same folder. A `cd` out of the recorded checkout
  moves an unpinned space with its shell: opening its row goes to that shell, never
  back to the folder it was made in.
  Never reuse an agent's session — `Enter` on an agent row focuses that agent — and
  never treat a shell that has cd'd into another checkout as the place's shell. A
  plain shell wins over a tab running an editor or a server; any other terminal on
  the branch is still gone to rather than duplicated.
- **A space and a worktree keep separate shells.** Every place owns its shell: the
  repo space's shell and the worktree's shell are different terminals. `Enter` on a
  worktree uses the shell in the **worktree's own space** — starting one there, in
  the checkout, when that space holds only an agent — never the repo space's shell
  and never an agent's tab. The worktree dialog follows the same rule: it focuses
  that place's own plain shell, or starts one in the checkout when the space has
  none.
- Fold chevrons are **quiet until needed**: they appear on the hovered or keyboard-focused
  row, never on every row at rest. A fold must not also select or open its space, worktree
  or agent — the button stops both the press and the matching release.
- The header's New space button is a `+` with a tooltip, never a text row; where a
  new-space row remains (the empty list), its bound key is plain dim text on
  hover/focus, not a permanent keycap. The sheet's header is the exception: it shows
  the binding as a keycap. Both views read the same keymap for that hint.
- Row and group counts use one pill in both views; the sidebar's total is quiet
  text beside `Spaces`, not a badge. A space is tagged with the find sheet's quiet
  badge, never grey leftover text: the branch when the branch says something the name
  does not (the sidebar's only badge), and the real folder name beside it in the
  sheet, where there is room for both — or when a pinned place's shell has moved into
  another folder (the name stays pinned, the tag says where it went). Each
  carries its own mark (a branch, a folder), so a tag never reads as part of the name
  and the two can sit side by side in the sheet. The
  tag sits right against the name, never floating at the row's end. A sidebar row
  shows the branch alone; the folder name belongs to the sheet. The **focused agent**
  is the filled row, in both list
  styles and in the find sheet: clicking an agent highlights the agent, not just its space
  or worktree. The sheet's left spine belongs to the active space/worktree, never to the
  keyboard-selected row.
- The active space or worktree keeps its 2 px accent spine and medium name, but drops its
  fill while an agent inside it is focused. Parent and current row read as a pair, never as
  two filled blocks.
- **Three row marks, never one reused.** The keyboard's row takes the accent wash
  (`26`), the focused agent the neutral selected fill, and the active place the spine
  (with its neutral fill only when no agent inside it has the window). A selected row
  carries no border — changing the selection must not shift its text by a pixel.
- Agent activity (blocked chip, working spinner and count, done dot and count, or "All
  clear") lives on the fixed **Spaces** row while the sidebar is shown. When the sidebar
  is hidden, the command bar carries the same live agents as a compact presence rail at
  its right: the app's agent order (space, tab, pane), one chip per agent carrying
  its space's own mark and name, the program's mark and the live state inline. Status
  never reorders a chip; the order is stable like the tab strip. Every
  chip has the same parts, so a lone agent and a busy space read as one design. The
  focused agent's chip is filled and ringed in `accent`, so the space on screen reads
  as the selected chip. There is no count label of any kind: the chips
  are the count. A wide bar shows seven chips; five or three as it narrows. `+N` opens
  a scrollable list of the rest with the same rows, arrows/Home/End, Enter to focus and
  Esc to close. A chip click focuses that agent; a right click opens its
  menu. The rail is a second drawing of `agents()`, not a second source of truth, and it
  disappears the moment the sidebar is shown so the Spaces row stays the one readout
  there. Both views show the same states from `agents()`.
- `Alt+J` / `Alt+K` step agents in the rail's stable order while the sidebar is
  hidden; `Alt+N` / `Alt+P` are the same pair for people who reach for next/previous.
  The focused agent's chip is filled and ringed in `accent`, and the rail carries a
  quiet `Alt+J/K` hint before the chips, so each press visibly moves the selection.
  If the focused agent falls past the seven-chip cap, its chip takes the last slot so
  it stays in view. With the sidebar shown there is no rail, so the same keys step
  agents in the sidebar's order as before.

The tests named `engine`, `search`, `names`, `count`, `pins`, `pinned`, `reorder`, `removed`, `pending`,
`sessions`, `split`, `children`, `worktree`, `stale-worktree` and `presence` guard the rules above. If a rule here
has no test, add one before changing the behaviour.
