# Workspace: the rules this setup must keep

This is the behaviour contract for the Herdr workspace. Read it before changing the
layout, sidebar, find sheet, command bar or keys. `mods/agents-list/workspace-engine.js`
is the mechanics; `sidebar.js` and `palette.js` only draw it. If the code and this file
disagree, stop and ask — do not pick one.

## Terms

| Word | Means |
| --- | --- |
| space | A live Herdr space, or the pinned place that replaces it |
| place | A space, or a pin whose live space is gone |
| worktree | A git checkout, nested under its repo |
| pin | A place kept on purpose (see **Pins**) |
| agent | A live agent terminal; sub-agents nest under their starter |
| row | One line in the sidebar or the find sheet |
| the views | The sidebar and the find sheet together |

## Agents

- **Live, never saved.** Agents come from terminals. One row per session; a sub-agent
  nests under the agent that started it and is not also listed on its own.
- **Placement follows where the agent is active.** Working on the repo's main checkout →
  under that space, above its worktrees. Working in a checkout → under that worktree,
  one child step in. Never both, never duplicated, never left on the old place.
- **Moves are followed.** When an agent's session moves into another worktree — including
  one it just created — both views move its row at once. The person never opens the
  worktree or the agent by hand to correct it. This is live data, not a refresh button:
  both views read the same resolved picture.
- **Clicking an agent selects the agent**, not its space or worktree. The filled highlight
  moves to that row in both views; the parent keeps only its spine and heavier name.
- **A split follows the agent, not its shell.** `Ctrl+Shift+O` / `Ctrl+Shift+E` (and
  `Alt+Shift+Enter` / `Alt+Enter`) open the new pane in the session's folder, never in the
  main checkout its shell still sits in.
- **State is a mark, never a word.** Working is a ring, blocked is a `Needs you` chip,
  done is a filled dot, idle is a hollow ring. Status never reorders a row or a rail chip.
- While the sidebar is shown, the fixed **Spaces** row carries agent activity. While the
  sidebar is hidden, the command bar carries the same agents as a presence rail: one chip
  per agent in the app's stable order, with its space's mark and name, its program and its
  state. The focused agent's chip is filled and marked with its space's mark; borders stay the
  7% foreground hairline, never accent. The chips are the count.
  A click focuses that agent; a right click opens its menu; `+N` opens the rest with
  arrows/Home/End, `Enter` to focus and `Esc` to close. `Alt+J` / `Alt+K` step them
  (`Alt+N` / `Alt+P` are aliases); with the sidebar shown, the same keys use its order.

## The window

- **One layout** (`layouts/workspace.json`). The sidebar has two states: shown at its
  remembered width (223 px by default) or hidden. There is no compact rail. Switching
  states never restarts a mod, resets a list or loses a selection.
- **Shown** — a 46 px top row with the find-sheet pill and the hide control; the list below it; the 46 px command bar beside it. The sidebar is not
  resizable; its width comes from `shared("sidebar.width")`. A remembered width below
  160 px is ignored when showing.
- **Hidden** — the command bar only, with a control that restores the sidebar at
  its left edge. Every layout key still works from the bar, and the bar's
  right edge carries the presence rail, so no live agent disappears with the list.
- The search pill's hint is quiet text, not a keycap: `Alt F` on Linux, `⌥F` on mac.
  The label shortens first (`Search anything` → `Search` at 240 px), then the hint drops
  below 200 px. The pill never ellipsizes its own label.
- `Ctrl+Shift+B` toggles shown ↔ hidden; the top row hides, the bar's left edge restores.
  `Alt+B` puts the keyboard in the sidebar and takes it back, opening a hidden sidebar.
  Focus never resizes a sidebar that is already shown, and only a hidden one reopens at
  the remembered width.
- The find sheet (`Alt+F`) exists in both states and never depends on the sidebar being
  visible or focused. `Alt+F` runs `command-bar.open_sheet`, which opens the sheet without
  Herdr's rounded, shadowed frame so the mod draws the same flat 1 px 7%
  foreground hairline as the sidebar and top bar itself; the sidebar pill and the hidden bar's mark run the same command.
- **The keys are in reach.** `Ctrl+?`, the keyboard button in the sidebar footer,
  Keybinds in the right-click menu and Keys under Workspace in the command
  palette open the workspace's keybinds sheet (`mods/workspace-keys/`). It reads
  `keys.json` live, shows only this layout's (`layout:workspace` over `global`)
  and terminal bindings, groups them by task in plain words, and lists the
  sidebar's, sheet's and dialogs' own keys under their headings. A binding
  `catalog.js` does not name still appears under Also bound, so nothing bound is
  hidden. The palette's entry comes from `command-bar/mod.json`'s `palette`;
  Herdr's built-in App → Keys entry is dropped from `frame/palette/main.js` by
  the command bar on every load (Herdr rewrites that frame on start), so the
  palette's only Keys entry is this one. The command palette button sits on the
  command bar beside Files and Changes, and the footer carries the keys and
  settings controls.

## One list, two views

- The sidebar and the find sheet are **the same list drawn twice**. They live in one mod,
  `agents-list`: the engine decides, the two views draw and walk their own rows.
- They agree on **everything**: membership, tree shape, ordering, pins, worktrees, agents,
  icons, colours, add/remove/rename and the keys that act on a row.
- **Never implement a rule in one view.** Put it in the engine, cover it with a test, and
  let both views render it. A change only in `sidebar.js` or only in `palette.js` is a bug.
- A view may abbreviate presentation (a chip instead of a full title); it may never change
  which rows exist, their order or what an action does. “Update the view” means both.
- Tree depth is the same in both views: one **18 px step** per level. A worktree or
  checkout row carries the quiet `↳` before its branch mark; an agent carries the same `↳`.
  No hairline gutter or branch ladder. The sidebar's worktree/checkout rows keep a 22 px
  gutter so their branch mark still reads as one step in.

## Pins

- **Unpinned is the default**: an exited space is gone. A pin is the deliberate exception
  that keeps a place in the list when no live space backs it.
- `Ctrl+P` toggles the pin on the row under the keyboard, in both views. Pinned places sit
  first, in the order they were pinned, then every other place in the shared order (needs
  you, done, working, idle). There is no Pinned header and no status header: the state
  shows on the row itself, and the fixed Spaces row carries the activity readout.
- **A pin fixes the place's name.** A pinned row keeps the name it was pinned with (the
  pin's own name, else its folder) wherever its shell `cd`s. An unpinned space follows its
  shell. A rename made after pinning is newer than the pin and wins.
- **One name, every view.** The engine's `spaceName` decides; the command bar reads the same
  `spaces.pinned` list with the same rule and never falls back to Herdr's live name for a
  pinned place.
- **A pin is a place, not a folder label.** It keeps its slot; reopening it comes back to
  that slot. A pin whose space is gone opens a shell in its folder; a pin whose space is
  live opens by id.
- **A pin at a repo opens the repo, not a branch.** When the pinned space moves into a
  worktree, that space is the checkout row under its repo; the pin still opens the main
  checkout. Only a pin made inside a checkout names that worktree.
- **A pinned worktree keeps its checkout** across a `cd` into the main checkout, a
  subfolder, another repo or a folder with no repo. Only a move into another checkout of
  the same repo follows the shell. An unpinned worktree space follows its shell. The
  `pinSpace` record is what keeps both views showing the repo's worktrees under the pin.
- A pin whose space is gone still counts as a place. A pinned worktree is a checkout, not
  an extra place — never count it twice.
- **The pin is an action, not a badge.** It appears only on the row under the pointer or
  keyboard, in both views. Clicking it runs the same pin/unpin action as `Ctrl+P` and must
  not also open the row. A pinned place shows the unpin mark.

## Ordering

- Order changes **one step at a time**, up or down (`Ctrl+Shift+K` / `Ctrl+Shift+J`), the
  same in both views. No drag-only path and no command that skips rows.
- It applies to pinned places, plain spaces and worktree siblings under their repo, per
  machine. A worktree step moves that checkout among its siblings, never a top-level space.
- Holding the key repeats; the order persists (`workspace.state.order` for checkouts,
  `space.move` for spaces). The selected row moves with the item and stays selected.
  Ordering never rebuilds the list or flashes another row.

## Search (`Alt+F`)

- The sheet searches **everything**: spaces, pins, worktrees, branches, folders, agent
  names and tab titles. Terms are ANDed (`web hotfix`).
- **It searches the name it draws.** The rank follows the name rule above, so typing what
  a row says finds it and a result never wears a name the query did not match. The live
  folder is a low-weight field with its own tag: a pinned `laravel` whose shell went into
  `go-framework` answers either word and still reads `laravel`.
- The **first highlight** is where the person already is: the focused agent, else the
  active space or worktree. One row carries it, never the agent and its parent together.
- **A matched space brings its family**: the space, all its worktrees and their agents.
- **A matched worktree, checkout or agent is highlighted, never shown bare.** Its space,
  or the pin that holds its repo, the sibling worktrees and the agents stay visible around
  it. This also holds after the repo's live space has closed: the worktree climbs to its
  pin row instead of appearing as a top-level result.
- The header carries the **New space** binding as a keycap, preferring Ctrl when both
  `Ctrl+Shift+N` and `Alt+Shift+N` are bound. The top right does not repeat close; `Esc`
  closes and the footer says so. `Enter` acts on the highlighted row: show a space, focus
  an agent, open a worktree, open a pin's place.
- Opening the sheet shows the current truth on the first frame — the same live data as the
  sidebar, no stale snapshot and no git call of its own before the first paint.

## Sessions page

- The page is an **Inbox**: live, unsettled agent sessions that need
  attention or are finished stay up top as active cards. **Working** live
  sessions move into a folded **Working** shelf pinned above Settled; expand
  it to see the working cards. The header activity readout still counts active
  and working sessions, never the quiet Settled shelf.
- **Settle** a finished (`done` or `idle`) card with the hover check or
  right-click menu to end its agent run and leave the space on a shell, the way
  stopping an agent does, while its saved record moves to the folded
  **Settled** shelf — a pinned footer at the bottom that never scrolls away
  with the active cards. **Unsettle** brings it back. A settled card shows a
  5-second Undo bar. Settling is saved on the session record. New work
  (`working` or `blocked`) clears it and brings the session back to the active
  cards; merely looking at a done agent (done -> idle) keeps it settled. A
  settled session is no longer the open session restored on start.
- Saved dormant sessions live in the same quiet **Settled** shelf; resuming one
  clears any settled mark and opens it as an active card. Both Working and
  Settled are pinned footers anchored to the bottom, Working above Settled;
  their folded headers show counts, and expanded headers stay on top with rows
  opening below them, showing five rows then **Show N more**.
- The **New session** `+` opens the session menu: **Start an agent** in the
  current space/worktree from the agent picker, or **Resume saved session** for
  a dormant saved session in that place. It keeps the secondary New space /
  New worktree actions below. The menu stays compact (at most 420 px), and
  the saved-session and agent lists scroll without a visible scrollbar rather
  than stretching the popup.
- Right-click a session card: **Settle** (finished live), **Unsettle** (settled
  live), **Close session** (live, asks before ending its terminal/agent),
  **Resume session** (saved), and **Remove session / Remove settled session**.
  Live cards have no Focus terminal menu item because clicking the card itself
  focuses it. In the find sheet, `Ctrl+D` on a settled session removes it from
  the list; on a live agent row it opens the close confirmation, and a
  sub-agent reports that it ends with its parent.
- A saved session whose worktree/checkout folder no longer exists is dropped
  automatically from the list and the search sheet; the card's bottom line
  shows its worktree branch (including `main` / `master`), not the machine.

## Find sheet (`Alt+F`)

- **One find sheet everywhere**, titled **Spaces**, owned by `agents-list`.
  `Alt+F` and every search pill open it; `Alt+T` only switches the sidebar page
  and never swaps or closes the sheet.
- Native **space, pin, worktree and agent rows** come from the workspace
  engine with their existing opening, pinning, renaming, worktree, removal,
  reorder and `Ctrl+D` stop actions. Agents show their program icon on the left
  as the row's main mark, with no space or worktree icon repeated on the row.
- **Saved sessions are merged under their places**, not shown as a second
  sheet: the Sessions sidebar publishes its live/dormant/settled rows as a
  plain snapshot (`sessions.search`, revisioned by `sessions.rev`), and the
  sheet adds the dormant saved sessions (live agents already have native agent
  rows) as session leaf rows under their space, worktree or pin. No separate
  session store is kept in the sheet.
- Sessions stay searchable by title, program/app, space, worktree branch and
  folder, machine, status, saved/settled markers and session id, with the same
  fuzzy term scoring as places. A matched saved session brings its
  repo/space/worktree family; sessions without a live place appear in their own
  section.
- Session rows keep the saved/settled state. `Enter` or a click on a saved
  session row uses the shared `sessions.action` to resume it; `Ctrl+D` removes
  it. Settled rows are marked **settled** (not "saved") in the find sheet. Resuming matches
  only that save's own session id, session path or terminal slot, never another
  live agent that merely shares its title and program. Live agents use the
  native agent row and focus action. Live session closing is available from the
  Sessions sidebar and the find sheet's `Ctrl+D` on a live agent row.
- Empty query shows the workspace tree with agents and saved sessions nested
  under their places. The focused agent is highlighted first. Switching the
  sidebar between Spaces & agents and Sessions with `Alt+T` keeps the same
  sheet open.

## Worktrees

- A worktree made or removed **shows immediately in both views**, with no manual refresh,
  no reopened sheet and no restart.
- Immediacy is driven by watching the **repo's git directory** (HEAD, refs, worktree
  records), not the working tree, because agents write source files constantly. A burst of
  events is read once after it settles; one scan feeds both views.
- A worktree created by an agent counts exactly like one created by hand.
- The row appears in its repo's group, in order, with its branch and ahead/behind marks
  once git answers. Until then it may read as pending, never as missing.
- A worktree is either a **checkout row under its repo** or **open as a space under that
  repo** — never both. Opening a checkout moves the row; closing it puts the checkout row
  back. A worktree left with no repo space or pin is drawn in the Worktrees section, never
  as a top-level place. When a pinned repo's live space closes, its checkouts stay under
  the pin.
- **Every place keeps its own shell.** The repo's shell and a worktree's shell are
  different terminals. Opening a worktree uses its own space's plain shell, starting one in
  the checkout when the space holds only an agent. Never borrow the repo space's shell or
  an agent's tab.

## Add, remove, rename

- All three are **optimistic and in place**: the row appears, changes or leaves at once;
  the list is keyed by identity and updated in place, with no flicker, scroll jump or lost
  selection.
- **Remove** keeps the row where it is, dims it and shows a spinner with “Removing…”.
  `Enter` and clicks do nothing while it goes. On success it leaves once; on failure it
  stays with the reason. Never remove it before git confirms, and never show it twice.
- **Rename** applies at once through Herdr's prompt and keeps the row in place. If a rename
  becomes slow, it gets the same dim-and-block treatment as removal.
- **New space / new worktree** appears in its place immediately. When the sheet made it,
  the sheet closes onto the new place instead of hovering over it with an old list.
- A pinned space is never closed; it is unpinned first. A worktree removal is about the
  checkout, not a pin: it closes the spaces inside it and drops pins for that checkout,
  while a pin on the repo's main checkout stays.

## Terminal hover

- Hovering a terminal **focuses** it (the same `pane.focus` as a click), so focus and the
  active look follow the pointer like a tiling window manager.
- Only while the window is active and only over terminal panes. Leaving does not unfocus:
  hover moves focus in, it does not fight the keyboard.
- Clicks and text selection still reach the program underneath.

## The space count

- There is **one number**, the same in both headers: live spaces plus pins whose space is
  gone, with worktree spaces counted as checkouts, not extra places, and pins deduplicated.
- It is not `spaces().length`: a pinned place whose shell exits keeps its row and its
  number.
- It updates with the list, from the same derivation — no separate timer, no cached header.

## Settings and look

- **One set of settings for the whole window.** Fonts, sizes, UI font, zoom, theme,
  appearance, terminal metrics, sounds and the worktree directory come from one source
  everywhere. No mod keeps its own copy of a setting; only identity marks (a place's avatar
  and a program's tile) use fixed colours.
- **A settings change lands everywhere at once** — sidebar, find sheet, command bar, pane
  chrome, terminals, dialogs and overlays — with no restart and no layout switch.
- The layout's own live choices are **Pane gaps** (Off / 4 / 8 / 12, Off by default),
  **Space marks** (Color / Letter, Color by default), **Helpers** (Show / Folded, Show
  by default) and **Finish toasts** (off by default; when off, an agent finishing
  while away does not post a toast, while its sound and status marks remain). No choice may be honoured in one view only; mods read `layoutOptions()`.
  A space's mark is one small 18 px tile in every view, tinted and edged in the
  space's own colour: Color holds only a 7 px square of that colour, Letter holds
  the space's two initials in that colour (`spaceInitials`: first letters of the
  first two words, else the first and last letter of the word), never white on a
  solid fill.
- **Notification sounds.** The T3 Code completion chime is `sounds/t3code-done.mp3`
  (`sounds.done`) and its input-needed chime is `sounds/t3code-blocked.mp3`
  (`sounds.blocked`); `install.sh` copies them and fills only empty paths in
  `settings.json`, so a sound the person chose stays.
- **The palette and Settings follow it too.** They are Herdr's own frame screens;
  the command bar opens them with `frame: "none"` and re-applies the Omarchy
  chrome on every load (`mods/command-bar/frame-omarchy.js`, because Herdr
  rewrites `frame/*/main.js` on start): flat `background`, the same 1 px 7%
  foreground hairline as the sidebar and find sheet (never an accent border),
  the one radius, shell shades, no shadows and no opaque accent surfaces. The
  Settings section icons are the workspace's own 1.5 px line icons
  (`mods/icons/settings-*.svg`), not Herdr's heavier stock frame icons.
  Their keys (`ctrl-shift-p`, `ctrl-,`), the command bar's palette button, the
  footer's settings button, the palette's Settings entry and its Workspace Keys
  entry all go through the bar; the palette carries no Herdr App → Keys entry.
  The Files and Changes panels and every Herdr dialog that opens over the
  workspace (rename prompt, confirm, Go to picker, Add a machine) are the
  bundle's own Omarchy-styled mods (`workspace-files`, `workspace-changes`,
  `workspace-prompt`, `workspace-confirm`, `workspace-picker`,
  `workspace-machine-add`), opened with `frame: "none"`; the palette redirects
  Herdr's picker/Rename/Settings/close entries to them and Settings redirects
  Add a machine to the styled copy. Notifications are the bundle's
  `workspace-toast` (the layout root's `toast`): the same flat 1 px frame with
  the close icon at its top right, and its leading mark is the space-mark tile —
  the two-letter initials in Letter mode, the colour-only square in Color mode,
  or the program icon in that tile.
- **Omarchy native chrome.** Every surface sits on the theme's `background`; controls use
  the shell's foreground-over-background shades (3% resting fill, 5% hover/focus, 7%
  hairline, 10% selected, 14% pressed, 25% hover edge, 40% control edge). Menus, popovers,
  dialogs, panels, inputs, notifications and every other framed surface are flat
  `background` on the same 7% foreground hairline as the sidebar and top bar, with
  no accent in any border, frame, icon tile or search field and no shadow; tooltips
  use a 4% fill and the same hairline. Every framed surface takes the one
  radius published by the command bar as `shared("omarchy.radius")`, read live from
  Hyprland's `decoration:rounding` (0 squares everything, dots and pills included); the
  command bar also syncs the fontconfig `monospace` alias into `settings.json`'s `font` and
  `ui_font`. Overlays open with `frame: "none"` and draw their own flat frame.
- The command bar's identity tile is the active space's mark. A worktree space
  wears the mark of the space holding its repo, while its name stays the branch.
- The sidebar and the work area are divided by a very muted 1 px `border`, and
  the command bar carries the same 1 px `border` along its bottom edge: clean
  separation, no frame.
- Every pane is a flat `background` card cut by the one Omarchy radius and separated by
  the 1 px seam. Focus is the 1 px `border` hairline on the focused card, following its
  corners. The resting border is the same 1 px in the pane background, so focus never moves text,
  nothing dims, and a lone pane has no ring.
- Read colours from `theme()` through each mod's `native.js`, write sizes in px at
  **zoom 1**, and take fonts and terminal metrics from settings. Never hardcode a font
  family, a hex colour, a corner radius or a window-pixel size that assumes the current
  zoom.
- **A value has one owner.** Fonts and terminal metrics belong to `settings.json`, so the
  layout leaves those fields unset and the Settings screen can change the window. The
  layout owns geometry, theme and colours.
- Settings Herdr applies itself — zoom, the theme picker, fonts, sounds, worktree
  directory — must land live everywhere. Dialogs and menus follow the same rules: no
  separate text scale and no fixed widths that fit only one font size.

## No duplication

- **Every thing appears exactly once**: one row per space, worktree and agent session — in
  one view, between the views and across machines.
- A worktree is nested under its repo or open as a space under it, never both. A pinned
  place that still has its live space is one row, not a pin row plus a space row. A pin
  whose space is gone still appears once.
- An agent is one row per session even when two terminals report the same session id. When
  a terminal reports no session record at all (opencode `--auto` does this), the same
  program + title + published folder count as one session; two folders or two programs keep
  two rows. A sub-agent stays under its starter and is not also listed on its own.
- De-duplication lives in the engine. When two sources can describe the same thing
  (`spaces()`, the checkout list, agent terminals, pins), the engine resolves it to **one
  identity**. Identity is id / path / machine, **not name**: two branches with the same
  title are two rows; one checkout seen through two sources is one.

## Rows and controls

- `Enter` on a space or worktree goes back to **the terminal that place already has on its
  own branch**: a pane inside the folder the row names — a worktree's recorded checkout,
  a pin's folder, an unpinned space's recorded checkout while it still stands there, else
  where its shell is now. The made-in folder is only the fallback when no pane is left.
  Only when there is no such shell does it start a **new shell** in that folder.
- Opening a place never reuses an agent's session and never treats a shell that `cd`ed into
  another checkout as the place's shell. A plain shell wins over an editor or server; any
  other terminal on the branch is gone to rather than duplicated.
- Fold chevrons are **quiet until needed**: they appear on the hovered or keyboard-focused
  row, never on every row at rest. A fold must not select or open its row; the button stops
  both the press and the matching release.
- The header's New space control is a `+` with a tooltip, never a text row. A new-space row
  in an empty list shows its bound key as plain dim text on hover/focus. The sheet's header
  is the exception: it shows the keycap.
- Row and group counts use one pill. The sidebar's total is quiet text beside `Spaces`, not
  a badge. A row's tag is a quiet badge with its own mark (branch or folder), never grey
  leftover text: the branch when it says something the name does not; the folder in the
  sheet, or when a pinned place's shell moved. The tag sits against the name, never at the
  row's end. The sidebar shows the branch alone; the sheet has room for both.
- **Three row marks, never reused.** The keyboard's row takes the quiet accent wash (`14`), the
  focused agent the neutral selected fill, and the active place its 2 px accent spine with
  a medium name (its fill returns only when no agent inside it has the window). A selected
  row carries no border — changing the selection must not shift its text by a pixel. The
  sheet's left spine belongs to the active place, never the keyboard-selected row.

## Files and tests

| Piece | File |
| --- | --- |
| Window, sidebar block, command bar, pane chrome | `layouts/workspace.json` |
| Layout preview (the Settings → Look thumbnail) | `layouts/workspace.svg` — flat Omarchy vector: sidebar marks, active tab, main pane, Files/Changes panel |
| Files and Changes panels | `mods/workspace-files/`, `mods/workspace-changes/` (Omarchy-styled copies of Herdr's) |
| Prompt, confirm, machine-add and picker dialogs | `mods/workspace-prompt/`, `mods/workspace-confirm/`, `mods/workspace-machine-add/`, `mods/workspace-picker/` |
| Notifications | `mods/workspace-toast/` (layout root `toast`) |
| Shared rules, tree, pins, ordering, removals, git, agent placement | `mods/agents-list/workspace-engine.js` |
| A place's name (pin vs live folder, worktree branch) | `mods/agents-list/workspace-engine.js` (`spaceName`), mirrored by `mods/command-bar/main.js` |
| Sidebar drawing and keyboard | `mods/agents-list/sidebar.js` |
| Find sheet drawing and keyboard | `mods/agents-list/palette.js` |
| Sidebar visibility and control | `mods/sidebar-top/main.js` (hide), `mods/command-bar/main.js` (restore) |
| Native chrome, Hyprland corners and font sync | `mods/*/native.js`, `mods/command-bar/main.js` (`syncOmarchy`, `open_sheet`) |
| Omarchy chrome for the palette and Settings frames | `mods/command-bar/frame-omarchy.js` |
| Native menus, new-tab menu and worktree dialog | `mods/workspace-menu/`, `mods/workspace-new-menu/`, `mods/workspace-worktree/` |
| Hover-to-focus and pane header | `mods/glass-pane/main.js` |
| Settings and look | `settings.json`, the layout's look fields, `themes/` |
| Bindings | `keys.json`, `docs/bindings.md` |
| The workspace keybinds sheet | `mods/workspace-keys/` (`catalog.js` names the groups and rows) |
| Shared state | `spaces.pinned`, `workspace.state` (`git`, `trees`, `spacePins`, `order`), `worktree.removing`, `worktree.removalFailed`, `space.closing`, `sidebar.width` |

Verify a change with:

```sh
node tests/*.test.mjs
herdr-app check mods/agents-list
herdr-app check mods/sidebar-top
herdr-app check mods/command-bar
herdr-app check mods/glass-pane
herdr-app check mods/worktrees
herdr-app check mods/workspace-keys
herdr-app check mods/workspace-toast
herdr-app check mods/workspace-files
herdr-app check mods/workspace-changes
```

The tests named `engine`, `search`, `names`, `count`, `pins`, `pinned`, `reorder`, `removed`,
`pending`, `sessions`, `split`, `children`, `worktree`, `stale-worktree`, `presence`,
`bindings`, `keybinds`, `initials` and `install` guard these rules. If a rule has no
test, add one before changing the behaviour.
