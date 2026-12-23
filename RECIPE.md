# Workspace

A Herdr window driven entirely from the keyboard: folder tabs in a quiet
command bar, the find sheet at the top left, and a
pane that reveals a quiet header on hover. Alt+F is the
search sheet: pinned places, spaces, worktrees and agents in one tree, matched
on name, branch, folder, title or state, and acting there — switch, pin,
rename, reorder, close, new space, new worktree. Ctrl+P pins a place: it keeps
its line and slot. The sidebar lists spaces and agents; terminals are already
on screen as panes, and the sidebar is either shown at its remembered width or
hidden — there is no compact rail. The behaviour contract is
[docs/rules.md](docs/rules.md). Follow that file in full. Where this brief
disagrees with it, follow the file.

![Workspace](preview.png)

## What you see

Left to right:

**The sidebar**, 223 px wide, `background` surface, no divider of its own (the
window edge is its edge), not resizable by its edge — it collapses instead.

- **The top row**, 46 px, `background` surface, dragging the window: the search
  pill — "Search anything", `Alt F` at the right — which opens the find sheet,
  then one 28 px button that hides the sidebar. The key hint is quiet text, not a keycap. Under 240 px the label
  becomes "Search"; below 200 px the hint goes too and the pill keeps the label.
  The pill and the button stop the press, so a click stays a click.
- **The list header** (top, 2.15 weight, min 90 px): a 38 px row — 3 px above the
  label, 4 below — with a 12 px muted `Spaces` label, a quiet 10 px count beside
  it, the activity readout, and one 28 px `+` button — new space, with a tooltip
  and no text. It carries no hairline of its own and no sort control: the list has
  one view. Under it, one flat list: pinned places first in the order the pins
  were made, then every other place in the shared order (what needs you, done,
  working, idle). There is no `Pinned` header and no status header; a place's
  state shows on its own row. Rows are 30 px: a 20 px
  program tile, the agent's name at `12.5 px` (foreground when the row is focused), an
  optional space chip, the time since its state changed (`<1m`, `2m`, `1h`,
  `3d`) and a trailing status mark.
- **No terminals list.** Every terminal is already on screen as a pane; the
  sidebar gives its whole height to the spaces and agents list. Files and
  Changes moved to the command bar.
- **The footer**, 32 px, `background` surface: a 20 px
  monitor/server tile and the machine's name at `11.5 px` on the left, the
  command palette and a gear on the right, 28 px each.
- **A bar of its own.** When a list outgrows its box, a 3 px `accent` thumb sits
  3 px in from the panel's edge — fully rounded, no track, 4 px while the
  pointer is on the bar. The list scrolls inside the mod (`scroller` in
  `sidebar.js`): the wheel moves an offset, the rows are drawn at it, and the
  thumb is the mod's. Reaching a row from the keyboard sums each row's measured
  height (`reveal`).

**The command bar**, 46 px, `background` surface,
drags the window. Left: the space's own mark — the theme-coloured chip, or the
lettered tile in Settings > Look — and the space's name. Then the space's
tabs, drawn as folder tabs: 35 px tall, flush with the bar's lower edge,
rounded at the top by the one Omarchy radius, the active one filled with the
terminal's `background` (or the colour a full-screen program paints) and lifted
by small feet at its base; inactive tabs are quiet text. Adjacent tabs are
separated by a smooth 1 px 10% foreground hairline. A tab carries the program's tile, its live
name, a working spinner or a blocked/done dot, an `accent` unzoom mark when
zoomed, and a close button on the active one; the `+` after them opens the
New-tab menu. Click selects, the wheel switches, a drag reorders, a double
click renames, a right click opens the tab menu, and tabs scrolled off either
end show as a quiet `‹ 3` / `2 ›` pill — a click lists them. With the sidebar
hidden, the right side carries the live agents as a presence rail: one quiet
chip per agent, in the app's stable order. Every chip carries its space's mark and name, the
program's mark and the state inline — a quiet `!`, a working spinner,
a filled `done` dot or a hollow `idle` ring. Only the agent on screen is filled
and ringed in `accent`; the rest stay plain until hovered. The chips are the
count; there is no aggregate label. Seven chips fit on a wide bar (five or three
as it narrows); `+N` opens a scrollable list of the rest with arrows, Home/End,
Enter and Esc. A chip focuses its agent, right-click opens the agent's menu, and
a hairline separates the rail from the controls. Right: Files and Changes — 28 px
icon buttons with tooltips — which open the panel and remember the choice per
space. There is no palette, new-space or sidebar button in the
bar: the palette lives in the footer, the quiet row at the end of the list,
with its key in dim type, creates spaces, and the hide control sits in the
sidebar's top row (with the sidebar hidden, the bar's left edge shows a button
that brings it back). Every colour is read from `theme()` through
the mod's `native.js`, so the bar follows the Omarchy theme and both
appearances.

**The work area**, `background` surface — the same field as the command bar — no
top/bottom margin and no bottom strip, with 8 px side padding: the `main` block
paints `background` and the active tab's every pane is a flat `background` card cut by the pane style's
`corners` (outside `background`) at the one Omarchy radius, no shadow and no
drawn resting border. Split panes are joined by a 1 px seam of the shared
background showing through — the default's quiet divider, with no gutter
(4/8/12 in Settings > Look only widen the seam), framed even when the tab has a
single pane. The card meets the tab bar, its curves are cut smooth by the app,
and the 8 px bottom strip closes the window.
Focus is marked without a frame: the active tab is the same `background` as the
card, and in a split the focused pane takes a 1 px `accent` ring that
follows its card's corners. The ring's resting border is the same 1 px in
the pane's `background`, so gaining focus never moves or reflows the terminal,
nothing dims, and a lone pane shows no ring at all. Terminal text sits 2 px from
the top/bottom and 6 px from the side, at 1.15 line height. Every pane also carries a
`glass-pane` header, 5000 px tall: a 32 px strip in `surface` with a hairline
under it shows the program's tile, its
name, its folder and its state, plus split, zoom and close buttons. The rest
is transparent and runs `pane.focus`, so moving the pointer onto a terminal
still focuses it. Herdr's hover reveal can leave its container drawn after
the pointer leaves, so the strip keeps its place in the tree and goes fully
transparent instead: it appears while the pointer is on the pane and vanishes
when it leaves. Both the bar and the strip use theme colours only.

**No floating tabs.** The tabs live in the command bar, as folder tabs on its
lower edge, and nowhere else. The sidebar has two states, toggled from its own
top row or with `Ctrl+Shift+B`: shown at its remembered width, and hidden. A
hidden sidebar gives the terminal the whole window; the bar still carries the
space and its tabs and the panel buttons, and a button at its left brings the
sidebar back at its last width.
Agent activity lives on the fixed `Spaces` row in the sidebar, not in the bar.
**Settings > Look.** The layout declares three choices of its own: **Pane gaps**
(Off / 4 / 8 / 12, Off by default), **Space marks** (Color / Letter, Color by
default) and **Helpers** (Show / Folded, Show by default). **Finish toast** is a
Settings > Alerts switch (`finish_toast` in settings.json, off by default) that
lets an agent-finished toast show when enabled. Off leaves the 1 px
seam; the others widen the gap. Every pane stays a card at the one Omarchy radius. Pane
gaps patches the pane frame's gap through the layout's `set` map; the other two
are read live by the sidebar and its find sheet (`layoutOptions()`), so the
marks change in both views — and in the bar's identity — without a restart, and
a fold the person makes is kept.

**Omarchy native follow.** Every mod maps `theme()` through its own `native.js`
to Omarchy's shell control tokens: `background` surfaces, foreground over
background at 3% (`raised`), 5% (hover/focus), 7% (hairline border), 10%
(selected), 14% (pressed), 25% (hover edge) and 40% (control edge), plus the
theme's `muted` and `accent`. Menus, popovers, dialogs and the find sheet open
with `frame: "none"` and draw their flat 1 px edge themselves: menus and dialogs
an accent-tinted edge (18% accent over background), the find sheet the same 7%
foreground hairline as the sidebar and top bar, all with no shadow, gradient,
full-strength accent or high-contrast white border. The search pill is a 4%
raised control on that same 7% hairline (no accent), and other focused inputs
step up to 45% accent. The command bar reads Hyprland's live `decoration:rounding` and
publishes it as `shared("omarchy.radius")`, which every `.rounded()` and the
pane corners use (0 squares every surface, pills and dots included), and syncs
the `fc-match monospace` family into `settings.json`'s `font` and `ui_font` —
the same sources `omarchy hyprland corners` and `omarchy font set` write.
The sync only runs when `/usr/share/omarchy` or `~/.local/state/omarchy/current`
exists; without Omarchy it is skipped, the committed theme stays as-is, corners
stay square and `settings.json` fonts are not touched.

The whole window has no title bar; on macOS the traffic lights sit at (12, 16),
and with the sidebar hidden the bar's left edge leaves them the same room.
The sidebar's chrome drags the window, while its rows and buttons stop the
press so a click stays a click. The sidebar's three parts are cut by no horizontal rule: the top row, list and
footer share one `background` field, divided from the work area by a very
muted 1 px theme `border`; the command bar carries the same 1 px `border` along
its bottom edge, so the sidebar and top bar separate cleanly without drawing
attention.

**Visual system.** The bar is 46 px with 35 px tabs, rows and controls sit on a
4 px grid at
28 px, and text uses only 10 / 11 / 12 / 13 px. Icons are Herdr's own set,
copied whole into `mods/icons` from the app's `workspace-chrome`; refreshing
them after a Herdr update is one copy, never a redraw.
Corners are one value, not a scale: Hyprland's live `decoration:rounding`,
applied through `native.js` to every framed surface — chips, rows, controls,
tabs, cards, menus and dialogs alike — and 0 turns every one of them square,
status dots included. Type is one family, the fontconfig `monospace` alias
`omarchy font set` writes (`JetBrainsMono Nerd Font` on this machine), for both
`ui_font` and `font`. A space is marked by a colour chip by default (9 px, in
the theme's palette); Settings > Look switches it to the lettered tile, whose
white initials sit on its solid colour. Row and group counts are always the same quiet pill; the sidebar's
total is quiet 10 px text beside `Spaces`. Selection is the filled focused agent
row; the active space keeps its spine and heavier name.
The only motion is the working spinner; everything else holds still.

## How it behaves

**Agent status** — the state is never a word, always a mark:

- *working*: a spinning ring in `theme.accent` (900 ms per turn) at the row's
  trailing edge. The fixed `Spaces` row carries the spinner and the working count;
  the hidden bar's presence chip carries the same ring after its space name.
- *blocked*: a `Needs you` chip — `blocked` at 12 % fill, `10 px` semibold — in
  the row, and the same readout from `agents()` on the fixed `Spaces` row. With
  the sidebar hidden the bar's presence rail keeps that readout: a tinted
  `2 need you` head and a `!` on the agent's chip. Only the working spinner
  moves; the blocked mark holds still.
- *done*: a filled 6 px dot in `theme.done`. The row stays in the `Done` group
  after you look at it (it becomes idle) until you leave the space, so a finish
  you just noticed does not jump away under the pointer.
- *idle*: a hollow 6 px ring with a 1.5 px `idle`-coloured edge — quiet enough to
  scan past.

Places are one list: the pins first, in the order they were made, then what needs
you, done, working and idle. There is no
sort menu and no second list style: the sidebar draws the search sheet's tree,
always on screen — one flat list of places,
every space listed (the ones no agent runs in too), a worktree
space under its checkout, and its agents nested under it. The rows are drawn the
way Herdr's own spaces list draws them: a 9 px colour chip at the one radius from the
theme's palette (or, in Settings > Look, an 18 px tile with the space's initial),
a branch icon for a worktree, the name as given, and right after
it, only where it is unusual, one quiet branch badge in the find sheet's style —
the branch with its branch mark — with `↑ahead`/`↓behind` in fixed slots after it
so a branch coming and going never moves the counts. The name keeps its room up to
120 px, then truncates rather than run under them. The folder name rides beside
the branch in the find sheet, which has the room for both; a sidebar row keeps
the branch alone. A worktree or unopened checkout carries the quiet `↳` in front of its branch
mark, and a nested agent carries the same `↳` in front of its program mark. Both views use one 18 px child step, and the sidebar's worktree/checkout
rows sit 22 px in so the branch mark still reads as one step. The sidebar's
agent rows use a 5 px gap, an 18 px program mark and a 22 px age slot, which is
what keeps `OpenCode` whole at 223 px. The space in use wears a 2 px accent
spine (and an accent ring on its tile when marks are letters), and a pinned row
carries its state dot beside its name
(there is no section name to say the state). A pin is quiet
until the pointer is on the row, so a column of them reads as a stripe rather
than as five buttons. The agent the window is in is the one filled row; its
space keeps the 2 px spine and accent ring but drops its own fill, so parent and
current row read as a pair instead of two filled blocks.

**Counts mean spaces.** The sidebar's header count and the sheet's subtitle count
places to work — never agents, never the worktrees hung under their repo — so the
number matches the spaces you can name (a worktree space is drawn under its
checkout and is not counted again). A pin is a place on the same terms: a pinned
space whose shell exits keeps its row above the others, and it keeps its number
with it, so closing a pinned place never reads as a place quietly disappearing
while its line is still there. A pin's glyph belongs to a space row: an
agent's pin lives in its right-click menu, a worktree row shows none (hovered or
not, in the sidebar and in the sheet), and neither the worktree's space menu nor
the sheet's `Ctrl+P` offers to pin one — a pin keeps a place, and a checkout is
not a place of its own.

**A new space is a place, never a checkout.** Made while the focused terminal is
in a worktree, it starts in the repo's main checkout — and goes to the space
actually standing there when one is — because a space inside the checkout would
be drawn as another worktree row instead of a place. A shell that has `cd`'d out
of the worktree keeps Herdr's own default, the folder it is in now. The sidebar's
header `+`, `N`, `Alt+Shift+N` and the layout's `Ctrl+Shift+N` all take this
rule. The search sheet is a chooser, so it closes onto the place it
made — even when the sheet's own repaint is missed, its timer sees the new space
by id and cannot stay over it with an old list.

**A pinned space is never closed, and nothing else is protected with it.** The pin
is the promise: the sidebar's two-second sweep skips a pinned space even when its
folder is gone (it stays in the list, named `(deleted)`, with one toast), the space
menu does not offer "Close space" while it is pinned, and the sheet answers `Ctrl+D`
with a line instead of a dialog. A pin is also the place: its row keeps the slot it
was pinned in, and the space the pin row itself starts there takes that pin, so
the row comes back pinned in the same line. A space made in the folder by another
path does not take it: two spaces in one folder are two places, and the pin waits
as a place row instead of guessing which one it means. A place keeps the repo it
names: with the space gone, its unopened checkouts and the worktree spaces that
hang under no space any more stay under the place row, whose avatar keeps the
colour the space wore, and the sidebar keeps reading that repo while no space
stands there, so a space opened there binds its checkouts at once instead of after
a scan. A pin covers only that space: its worktrees stay
removable — the sheet's `Ctrl+D` and the sidebar's menu and `x` still ask and then
delete the checkout, closing only the spaces that are not pinned, and a pinned space
standing in that checkout stays behind (its folder goes, the space does not) — and
its agents still stop. A removal only names a space when that checkout is the one
the space stands in: an unopened checkout's dialog says "Deletes … The branch
stays." and never mentions closing anything. A removal is optimistic — the press
is the answer: the checkout leaves the list at once and the dialog closes, then
git runs behind it (the sidebar does the work, because a dialog's tasks end with
it) and the spaces close when git has actually removed the folder. Only a failure
brings the row back, with a toast saying why, and closes no space. Stopping an
agent never takes its space either — where the agent is the
only terminal in the space, a shell opens there first, and the dialog says so.
A dialog opened from the sidebar hands the keyboard back to the list when it
closes, so a removal never drops the person into the terminal behind it.

**A pin fixes the name; a space without one follows its shell.** A pinned row reads the name
it was pinned with — the pin's own name, else the folder it names — so pinning `laravel` and
then `cd go-framework` inside it still reads `laravel`, and the command bar at the top says
the same thing. An unpinned space is only a place its shell is in, so it follows: `cd` into
a subfolder and Herdr names it after that folder. A worktree is always named by its
checkout's branch, pinned or not. The find sheet searches the name it draws, so typing what a
row says finds it; when a pinned place's shell has moved on, the folder it moved into is the
quiet tag beside the name, never a second name. A pin at a repo lets go when its space leaves
the repo's main checkout for another repo or folder: the moved space is an unpinned space
there, and the pin stays a place row for the repo it names.

The sidebar's keys are the search sheet's own, so one map works in both places:
`Ctrl+J`/`Ctrl+K` walk the rows (Up/Down too), `Enter` goes there, `Ctrl+D`
closes the space / stops the agent / removes the worktree, `Ctrl+P` pins,
`Ctrl+R` renames, `Ctrl+A` starts a worktree of the row's repo, and
`Ctrl+Shift+J`/`Ctrl+Shift+K` move the space a row — held down, they keep
stepping, at the same 70 ms pace as the sheet, aimed past the row they just
left so two quick presses do not aim at the same neighbour. `Esc` leaves, and
`N`, `G`, `F` stay for a new space, opening a worktree and folding. Walking with
`Ctrl+J`/`K` goes through the sidebar itself, like the sheet's: the app's keymap takes
those keys, so the sidebar says `shared("sidebar.kb")` while it holds the
keyboard and answers with `shared("sidebar.move")`, polled only then. The
sidebar owns the layout's keys (`Ctrl+J/K`, the flip, close pane/tab, a new
worktree) because it stays mounted even while the sidebar is hidden.
`Ctrl+Shift+B` and `Alt+B` belong to the command bar instead: `Ctrl+Shift+B`
toggles the sidebar (its hide control is in the sidebar's top row, and the bar
shows the way back when it is hidden), and `Alt+B` always brings the list to
the keyboard — a
hidden sidebar opens at its remembered width and the selection lands on the
list. Pressing it again keeps the list focused; it never hands the keyboard away.
The sheet lists all of these under "Sidebar · with its keyboard"; the
sidebar itself draws no hint row. Adding or removing a space from the list keeps
the keyboard there: the sidebar re-claims its focus handle as the app settles
(0/16/50/120 ms), and a removal that closes spaces only after git re-claims
only if the person is still in the list. A press anywhere outside the panel ends
keyboard mode — even on the footer or the background, where the app leaves the
focus where it was — and a press inside brings it back. Opening a row does not
pull focus back to the pane that was current: the action's own focus stands.

The fixed `Spaces` row carries the activity readout: a `blocked` chip, a spinner
with the working count, a `done` dot with its count, or "All clear" — the same
readout from `agents()` in both views. The one ribbon left is `Worktrees`, for
checkouts with no repo space above them: 11 px medium label, its count, a hairline
and a chevron that appears on hover. A folded space says
how many rows it hides and how urgent the most urgent of them is. The panel's own heading is "Spaces" (or "Agents") at 11.5 px, the way
Herdr's default lists read. Right-click opens the space menu (rename,
new/open/remove worktree, close, new space), and an unopened checkout has its own
menu (open it, remove it). Drag reorders inside a group; the chevron on the hovered row folds it.
With more than one machine the list is grouped by it — this computer first, then
servers by name, each with a connection dot, its own `+`, the `hc machine login …`
command with Copy when one needs a login, and Connect when a machine was rebuilt.
Folding a group is per session; a folded machine header still shows how many
spaces it holds and how urgent they are. With no spaces at all the view says so
and offers to make one.

**In the sidebar**

- Click an agent row: that agent gets the keyboard (`agent.focus`). An agent's
  pin lives in its right-click menu (`terminal.pin`), not on the row; a space row
  reveals its own pin button on hover (accent when pinned, `setPin`). The pin
  slot is the row's last control, so a pinned place and the row the keyboard is
  on both show it at the right edge — a place with no git tail yet (a new space)
  keeps that edge with a spacer where the tail would be. A sub-agent
  sits indented under its parent behind a `↳`, with its own state mark.
- Click a terminal row: `tab.select` then `pane.focus` — the row is the tab and
  the pane at once. Clicking the `Files` or `Changes` button shows that panel on
  the right (accent while shown) and clicking it again hides the panel, per
  space. The `+` makes a tab in the space. The tab chip says which tab a row
  belongs to when there is more than one; the status dot is the agent's.
- Right-click a terminal row: Herdr's own pane menu, aimed at *that* pane. Right-
  click anywhere in the sidebar (headers included): this setup's menu, with one
  row — *Move sidebar to the right/left* (`Ctrl+Shift+M`). Sidebar visibility
  belongs to its top row (and to the bar while it is hidden), so the menu does
  not carry its own toggle.
- Drag the footer: the window moves (the strip is the drag handle; its buttons
  stop the press). `Ctrl+Shift+B` toggles the sidebar from the bar and from the
  terminal, whatever state it is in.
- The sidebar never folds to a rail. A hidden sidebar opens at `shared("sidebar.width")`,
  which the panel keeps at the last width it settled at; a remembered width below 160 px
  is treated as 223. Focusing a sidebar that is already shown leaves its width alone. The
  footer keeps its machine name and both controls at every width.

**In the panes**

- Move the pointer onto a terminal: it takes the keyboard (`pane.focus`), no
  click. The pane header stays out of the way until the pointer finds it; the
  sidebar's agent and terminal rows remain click-only.

**Keys this layout adds** (see the table in `docs/bindings.md`)

- `Alt+F` the search sheet; `Ctrl+Shift+X` closes the focused pane, `Ctrl+Shift+W`
  its tab — closing the last pane of a tab closes the tab, and closing the last
  tab of a space opens a fresh tab in that space first, so Herdr never jumps to
  another space's terminal.
- `Alt+J` / `Alt+K` step agents in the presence rail's order while the sidebar is
  hidden (`Alt+N` / `Alt+P` are aliases). The focused chip is filled and ringed in
  `accent`; an agent past the chip cap takes the last slot instead of disappearing. With the sidebar shown the
  same keys step agents in its order.
- `Ctrl+J` / `Ctrl+K` move focus down/up through panes (`pane.go`), or move the
  highlight in the search sheet while it is open.
- `Ctrl+Shift+M` flips the whole sidebar to the other side (the layout's two root
  children swap, and with them the panel and the terminal pane); `Ctrl+Shift+D`
  opens the new-worktree dialog for the space you are in.
- `Ctrl+Shift+O` / `Ctrl+Shift+E` (and the `Alt+Enter` pair) split from the
  focused agent's session folder: an agent that moved into a worktree gets its
  new pane there, not in the main checkout its shell still reports.
- Those keys, and `Ctrl+Shift+X` / `Ctrl+Shift+W`, are `command-bar.*` commands.
  The command bar is mounted in every sidebar mode: it runs the walk itself and
  relays the sidebar-only commands to the sidebar copy, so they still work when
  the sidebar is fully hidden — `<mod>.<command>` reaches shown copies only, and
  a hidden sidebar gets none.

**The search sheet** (720 × 560, opened by `Alt+F` or the top row's search pill)

- Pinned places first, in the order the pins were made (a place whose space is
  gone keeps its line), then every space, with worktrees nested under their space
  carrying a `↳` before their branch mark, and agents under theirs behind a `↳`. The active space wears the 2 px accent
  spine wherever it appears — no separate `current` pill on top of it; a pinned
  row also carries its state dot, since no section name says the state. A space the person named something other
  than its folder shows the real folder name in the same quiet badge, beside the
  branch's, in the sheet; the sidebar row keeps the branch alone. The sheet
  draws the same row language at dialog scale: a 20 px mark, a 13 px name with
  its badges hard against it, the `↑ahead`/`↓behind` ticks at their own width,
  and a pin/status slot at the row's end, in 36 px rows at the one Omarchy radius. The
  three marks are the sidebar's, not one colour reused: the row the keyboard is
  on takes the accent wash and nothing else — no border, so moving between rows
  never nudges their text; the focused agent keeps the neutral `selected` fill;
  the active place keeps the 2 px spine, and its neutral fill only when no agent
  inside it has the window. The search well is a 42 px field with an accent ring
  while it has the keyboard.
- The header is a live summary: how many spaces, then one clickable chip per
  state that has something in it (`2 need you`, a spinner and its count for
  working, `1 done`). A chip is also the
  filter it names, so the fastest way to the blocked work is one click and Enter.
  Its New space hint comes from the keymap and prefers Ctrl when both
  `Ctrl+Shift+N` and `Alt+Shift+N` are bound, so it reads `Ctrl+Shift+N`; the top
  right carries no second close shortcut — `Esc` closes and the footer says so.
- Type to filter (keys, not fields: the whole dialog takes the keyboard). Every
  term must land somewhere, and terms may land in different places, so
  `kleeamp desk` finds the space and its desktop checkout, `needs` finds what is
  blocked, and the matched characters are drawn semibold in the row. `↑`/`↓` to
  move, `Enter` to go (space → select it, agent → focus it, worktree → open it,
  pin → open a space there, or go to the space already there). A space or worktree
  goes back to the shell it already has on that place's own branch — a worktree's
  recorded path, else a pin's folder, else the repo an unpinned space still stands
  in, else where its shell is now. Only a place with no shell there starts one, in
  that folder (the folder it was made in when no pane is left).
  A space and its worktree keep separate shells: opening one never takes the other's
  terminal, and a worktree whose space holds only an agent starts a shell of its own
  there. The worktree dialog opens the same shell. A live folder a shell has wandered
  into is never the place's branch, and an agent's session is never reused. On open,
  the first
  highlight sits on the focused agent, else the active space or worktree; the
  focused agent is filled with an accent ring on its tile. The 2 px spine stays
  on the active space/worktree row and never follows the keyboard selection.
- **`Ctrl+J`/`Ctrl+K` are shared with pane movement, and separated by the panel.**
  `keys.json` (under `layout:workspace`) binds them to `command-bar.dir_down`/`dir_up`,
  which moves pane focus when no panel is open, hands them to the search sheet when
  it is (`shared("search.open")` → `shared("search.move")`), and to the sidebar
  when its keyboard is there (`shared("sidebar.kb")` → `shared("sidebar.move")`).
  The sheet polls every 16 ms; the sidebar's walk does too. Each also handles
  `ctrl+j`/`ctrl+k` itself in case nothing binds them. One press is one row, never two.
  Close pane/tab and the flip run in the bar itself; new space, the worktree
  dialogs and close space travel as `shared("agents.command")`, because the
  sidebar's 30 ms timer keeps running while it is hidden and takes them there.
  `new_space` falls back to `space.new` if no sidebar copy has started this
  launch. `Ctrl+P` pins or unpins the row, `Ctrl+R` renames the
  space, `Ctrl+A` makes a worktree for the selection, `Ctrl+Shift+J`/`K` slide the
  highlighted space through the order, `Ctrl+Backspace` deletes a word, `Esc` closes.
- **A hit comes with what it belongs to, all the way up.** A matched branch (a
  checkout row) is drawn under the space that holds it, a matched worktree space
  under its repo's space, and a matched agent under the space it runs in — and a
  hit inside a worktree climbs to the top of the family (`rootOf`), so a branch is
  never drawn as a place of its own. The typing lands the highlight on the hit
  itself, never on the parent that came along with it (`search()` marks rows
  `hit`, the render resolves `at = -1` to the first hit).
- `Ctrl+D` closes what is highlighted: a space (the space dialog, which is the
  worktree-remove dialog when the space is a worktree), a worktree (remove), a pin
  row (just the pin) or an agent (a dialog asks first; a sub-agent is refused with
  a toast, it reports to its parent).
- The footer of the sheet is its own cheat line: `↵ switch`, `^J/^K move`,
  `^R rename`, `^A worktree`, `^P unpin`/`^P pin`, `^⇧J/^⇧K reorder`.
- **A step is one row in the group, and only a space steps.** A group is the
  pins or one status. A pinned row steps through the pin
  slots, one per pin, in the order the pins were made: a pin whose space has
  exited keeps its row, so the step passes it too (skipping it made the press
  after it jump two rows at once). An unpinned row steps in the app's order
  inside its own status. Neither view steps across a group edge: the pin list and
  a status group are rebuilt from their own lists, so a row put across one would
  not stay there, and a reorder never pins or unpins (that is `Ctrl+P` alone).
  The step reads `aimedReorder()`, not `spaces()`: a `space.move` lands
  asynchronously, and reading the app's order twice within one frame aimed two
  presses at the same neighbour — the second then did nothing ("it only moves one
  row"). The aim is trusted for 1.2 s and only while it still lists the same
  spaces. With a search the footer says where the space landed
  (`reel-studio · 2 of 5`), since a ranked list does not move; at the end of the
  group nothing happens, nothing is said, and a held key stops repeating instead
  of repainting a list that cannot move. **Only a space row moves** — a worktree
  row, an agent row and a pin row are not places in the order, so they get no
  `move` hint and the keys do nothing on them.

**The rest of the furniture**

- The footer's command palette opens Herdr's app palette (`Ctrl+Shift+P` does
  the same). The keys sheet (660 × 580) is still installed but has no button:
  one row per command, every key for it together, the first clause as the label.
- Worktrees are Herdr's own (`<home>/.herdr/worktrees/<repo>/<branch>`): a dialog
  asks for the branch and makes or opens one, and removing one takes its pins out
  of the search sheet.
- A space whose folder is gone is named `… (deleted)` by Herdr; after six seconds
  the footer closes that space and drops its pin, so a deleted checkout cannot
  come back from the search sheet.

## Built from

The layout, `layouts/workspace.json` (a clone of Herdr's `main`, 0.1.14):

```
row root                     background background · theme {light,dark: omarchy}
                             terminal_padding [6,2] · titlebar none
                             traffic_lights [12,16] · terminal_menu workspace-menu
├─ column sidebar            223 px · min 160 · max 480 · background background ·
│  │                         resizable false · no shadow
│  ├─ block sidebar-top     mod sidebar-top · 46 px · window_drag
│  ├─ block agents          mod agents-list · props {sidebar:true} · min 90
│  └─ block sidebar-footer   mod footer · 32 px · window_drag
└─ column work               resizable false
   ├─ block command-bar      mod command-bar · 46 px · window_drag
   ├─ row work-body          padding [0,8] · gap 8
   │  ├─ block main          tab active · background background ·
   │  │                      pane {gap 1, lone true, border 1 background,
   │  │                      focus 1 accent, focus_lone false,
   │  │                      corners 0 outside background (synced to Hyprland),
   │  │                      header glass-pane 5000 hover}
   │  └─ column panel        368 px · min 280 · max 900 · hidden
   │     └─ stack panel-body active changes
   │        ├─ block files   mod files (Herdr's)
   │        └─ block changes mod changes (Herdr's)
   └─ row work-bottom        8 px
```

Mods, all `"place": "none"` (the layout decides where they draw):

| Mod | Props | What it does |
|---|---|---|
| `agents-list` | `{sidebar:true}`; no props: the `Alt+F` palette; `{menu}`: its popup | The sidebar and the search sheet, one mod. `workspace-engine.js` is the logic both use (spaces, pins, removals, worktrees, order, row actions); `sidebar.js` and `palette.js` are the two drawings. `agents()`, `setAgentOrder`, `terminal.pin`, `agent.focus`, `keys()`; agent state in `localStorage` (`changed`). |
| `footer` | — | The footer, the command palette and the sidebar menu trigger, plus the deleted-space sweep. It still answers `dir_down`/`dir_up`, `flip_layout` and `worktree_new` when a key is rebound onto it. `spaces()`, `layout()`, `layout.set`, `shared` `sidebar.width`, `spaces.pinned`, `search.open`, `search.move`. |
| `icons` | — | Icons every other mod loads (`mods/icons/*.svg`), plus a top bar used by other layouts: space chip (`git worktree list --porcelain` for the repo's name), search, settings, sidebar toggle, window buttons where the OS draws none. |
| `worktrees` | `{space?, folder?, machine?, action}` or `{agent}` | Dialogs: new, open, remove worktree; remove a space; stop an agent. Runs `git worktree list/add/remove` with `exec`, `spaces()`, `space.new/close`, `terminal.kill`; finds `$HOME` with `sh -c 'printf %s "$HOME"'` (PowerShell on Windows). |
| `sidebar-menu` | overlay | The sidebar's right-click menu. `layout()`, `layout.set` (flip), `layout.resize` (collapse/expand), `keys()` for the hints. |
| `sidebar-top` | — | The top-left row: the search pill that opens `agents-list` (`Alt+F`), and the one control that hides the sidebar. `layout()`, `layout.hide`, `shared` / `setShared` `sidebar.width`. |
| `command-bar` | — | The 46 px bar: the current space, its folder tabs (live names, state marks, unzoom, close, drag, wheel, rename, tab menu, the `+`), and the Files/Changes panel buttons. It keeps the panel's per-space choice in `localStorage` (`panels`). Drags the window and owns the layout keys while the sidebar is hidden, relaying the sidebar-only ones. Owns `command-bar.open_sheet` (Alt+F; opens the sheet with `frame: "none"`), and syncs `omarchy.radius` from Hyprland and `font`/`ui_font` from `fc-match monospace` into shared/settings live. |
| `workspace-menu` | overlay | Personal native clone of Herdr's `menu`: tab/pane/space/terminal context menu with the flat Omarchy frame; opens `workspace-worktree`. Set as the layout's `terminal_menu`. |
| `workspace-new-menu` | overlay | Personal native clone of Herdr's `new-menu`: the `+` tab menu, including the installed agent list; opens `workspace-worktree`. |
| `workspace-worktree` | overlay | Personal native clone of Herdr's `worktree`: new/open/remove worktree dialogs with the flat Omarchy frame and native inputs. |
| `glass-pane` | — | The pane header: a 30 px strip inside a pane-height transparent layer — program, folder, state, split, zoom, close. The layer runs `pane.focus` on pointer entry, so terminals follow the mouse; mod panes render nothing. |

The keys are the repository's `keys.json`: `install.sh` updates its
`layout:workspace` section in the person's file and adds its `global` and
`terminal` keys only where theirs has none, so the file they read is the file
they install while their own bindings are kept. `docs/bindings.md` lists every
key that file holds, plus the keys the panels read themselves, and embeds the
file ready to copy; `tests/bindings.test.mjs` fails when a key is missing from
the page, when the page names a key the file lost, when the embedded copy
drifts, or when `install.sh` keeps a map of its own.

Art: every icon is an SVG in each mod's folder, drawn with `svg()` so it takes
the theme's colour; program marks come from the app's program table (`icons/`).
No images, no fonts of our own.

Settings the look assumes (the layout leaves them unset, so the Settings screen
is the one owner; the command bar keeps the fonts synced to the Omarchy
fontconfig alias): `font: "JetBrainsMono Nerd Font"`, `font_size: 16`,
`ui_font: "JetBrainsMono Nerd Font"`, `font_ligatures: false`,
`terminal_line_height: 1.15`, and
`themes/omarchy.json` — the palette Omarchy writes for the current theme
(background, foreground, selection and the 16 ANSI colours). It is generated,
so read the file, never a copy of its hex values.

## Watch out

- **Round panes with `corners`, not `radius`.** The pane style's `corners` cut
  is anti-aliased and smooth; the frame `radius` clips with a hard, aliased edge
  that reads as sharp, especially on a 1 px seam. The tab block must paint the
  `outside` colour itself (`main` is `background` here) or the pane corners are
  ignored. The command bar updates the four `corners.radii` through `layout.set`
  when Hyprland's `decoration:rounding` changes; keep the layout's authored
  radii at 0 to match a sharp session.
- **Native overlays open with `frame: "none"`.** Herdr's own overlay frame is
  rounded and shadowed; the sheet draws the sidebar's 7% foreground hairline,
  menus, new-tab menu and worktree dialogs draw Omarchy's muted 1 px
  accent-tinted edge, all with the one radius themselves. Herdr's
  shipped mods (`menu`, `new-menu`, `worktree`, `toast`, etc.) are never edited:
  the three native variants are personal clones in `workspace-*` folders.
- **Ids are the contract.** `sidebar`, `agents`, `terminals`, `sidebar-footer`,
  `main`, `panel`, `panel-body`, `work-body`, `sidebar-lists` are all found by id
  from mods. Renaming one silently drops a panel or the flip half.
- **The sidebar and the sheet are one mod, and cannot be split again.** Herdr
  rejects an import outside a mod's own folder (and a symlink to one), so the
  shared rules in `workspace-engine.js` only work with both views in `mods/agents-list/`.
  The sheet draws `mods/agents-list/{layers,pin,x}.svg` from its own folder.
  Its cross-mod needs are the `worktrees` dialogs behind `Ctrl+A` and `Ctrl+D`.
  The sidebar owns the `Ctrl+J`/`Ctrl+K` handshake itself (it is mounted only
  while shown); `↑`/`↓` work without the handshake. The footer still answers those commands if a key is pointed at it. The layout's block must carry `"props": {"sidebar": true}`: without
  it the block is the sheet.
- **The root draws its view itself; it never hands back a `cx.new` child.**
  Herdr re-renders a mod's root view on every live change (spaces, agents,
  terminals, focus, shared state) and stops there. A retained child is rebuilt
  only when *it* is notified, so mounting the sidebar and the sheet with
  `cx.new` left the panel up to a minute behind — a pin chosen in the popup, an
  agent's status, or a space selected from the keyboard arrived only when one of
  the panel's own timers happened to fire (the highlight stayed on the old
  space). `main.js` builds the view with `new`, calls its `init(props, cx)` with
  the root's context, and returns `this.inner.render(cx)`; `close(cx)` forwards
  to the view's own teardown.
- **The shared picture is written only when it moved.** `persistWorkspace`
  compares the picture without `at` (when it was written). Including it made
  every scan look like a change, so an idle window rewrote shared state — and
  therefore repainted every mod — once per eight-second scan.
- **The worktree tree is one function, `worktreeTree` in `workspace-engine.js`.** Both views
  pass it their git answer and it returns which space holds each worktree and
  each unopened checkout. Do not build parent maps in a view: the sheet's copy
  silently fell over (helpers it no longer imported) and listed every worktree
  as a bare row. The answer comes from the sticky `workspace.spacePins` record
  (below), so a shell that `cd`s out of its checkout stays nested. A row is
  labelled with the checkout's branch, never `s.name`: Herdr renames an unnamed
  space after its live folder (`test` became `tmp` after one `cd`). For the same
  reason a checkout that is opened becomes a space **named** after its branch.
- **A worktree is pinned by `--git-common-dir`, not by path.** `repo.groupKey` is
  `<machine>\0<repo>`, where `<repo>` is the main checkout for both a main
  checkout and a linked worktree (`rev-parse --path-format=absolute
  --git-common-dir`, minus `/.git`). `spacePins` keeps `{groupKey, main,
  worktreePath, root, branch, isWorktree}` per space in `shared.json`
  (`workspace.state`). A `cd` into the main checkout, a subfolder, or a folder
  with no repo keeps the record; a `cd` into a *different* repository root
  re-pins it. Never decide "worktree" from a folder prefix or a `.git` check:
  checkouts can live anywhere (`worktrees.directory`).
- **The sheet opens with no git.** `hydrateWorkspace()` fills the in-memory
  picture from `workspace.state` before the first frame. `askGit` is only called
  for an explicit creation or removal, and the sidebar's scanner is the only
  place that runs `git rev-parse` / `git worktree list`. Never call `exec` from a
  render, a status tick, or the sheet's open path.
- **Worktrees reorder in their own list.** `space.move` indexes spaces inside
  one machine's block; it cannot order checkouts. Nested worktrees (opened or
  not) step through `workspace.order[groupKey]`, a persisted path array written
  by `movePathWithin`. `machineIndexOf` is the only conversion from a drawn row
  to a `space.move` index, and a cross-machine drop is refused.
- **Half the icons are Herdr's, not this bundle's.** The mods point at
  `mods/workspace-chrome/*.svg` (search, branch, plus, spinner, chevron, check,
  server, monitor, sidebar), `mods/files/file.svg` and
  `mods/changes/changes.svg`, and the mark is `frame/welcome/herdr.png`, which
  Herdr rewrites on every start. Those folders are Herdr's shipped mods and are not
  copied into this repository — they exist on any Herdr install, but a rebuild must
  not expect them in the bundle, and renaming a path here means drawing nothing.
  The folder tabs' feet (`foot-left.svg`, `foot-right.svg`) belong to this
  bundle's `mods/icons`.
- **The bar is the mod's, not the app's.** `overflow_y_scrollbar` paints a
  16 px, square, `foreground`-grey bar whose width, colours and radius are the
  base theme's; no style a mod can set reaches it. `scroller` therefore owns the
  offset: `overflow_y_scroll`, a translated content column, an `accent` thumb,
  and one measured wrapper per row so `reveal` can put a row on screen. Do not
  "simplify" it back to `overflow_y_scrollbar`.
- **The layout must be a clone.** `layout.set` — the flip and the panel's width
  bookkeeping — refuses structural edits on a shipped layout, so this file is a
  clone of `main` and must stay one.
- **Width thresholds are gone from the sidebar.** It has one width, remembered in
  `shared("sidebar.width")`, and a hidden state. Only `icons`'s own top bar still
  has a tight-mode threshold.
- **The panel needs `workspace.panels`.** Files and Changes are shown only when
  `shared("workspace.panels")` (written by Herdr's welcome screen) lists them;
  otherwise the buttons are absent. They default to `["files", "changes"]`.
- **Pins are ids, not folders.** Two spaces in one folder can both be pinned;
  a pin without an id (older state) matches by folder, and only while no other
  live space sits there. A pin with an id keeps waiting as a place row when its
  space is gone; only the space its own row starts takes it, so a space made in
  the folder (or an agent that reports it) cannot steal the pin.
- **A pin is saved where the space is, not where it was made.** A space created
  in one folder and used in another is named after the second; a pin saved with
  the first opens a shell in the wrong place and comes up under another name. So
  `setPin` stores `place(space)`, and a row reads the name its click will give it
  (`pinLabel`: a named pin keeps its name, an unnamed one reads its folder). A
  pinned row draws the pin's place, not the program's report inside it: an agent
  at `~` must not turn the reel pin's row into `~`.
- **A space's repo is read from where it is, not where it was made.** A space
  made in `reel` and used at `~` is at `~`: it has no repo tail and does not
  claim reel's checkouts. A worktree's sticky record keeps its own repo across a
  `cd`; a pin is what keeps a closed place's repo and checkouts.
- **A pin is the exception.** A pinned row names its place (`pinLabel`) even when
  the program inside reports another folder, because the row is the place, not
  the shell. Any other unnamed row is the path it is in; a named space is its
  name.
- **A space stands where it works.** `spaceAt` matches only the live place, never
  the folder a space was made in: a space made in `reel` and used at `~` is at
  `~`, and handing it a `reel` pin moved the pin out of its place. The space's
  own folder is the fallback for its git read, not for "which place is this".
- **One place, one space.** A pin row never opens a second space in a folder that
  already has one: it goes to the space actually standing there, gives the pin
  that space and says so with a warning toast. A pin whose space is gone stays a
  place row; its own click starts the one space that takes the pin back.
- **No paths in the sheet.** A pin row is read by its name; another machine's name
  is the only extra it shows. Where a shell starts is Herdr's own bookkeeping.
- **`theme: "omarchy"` must exist.** Without `themes/omarchy.json` the window
  falls back to Herdr's own theme and the intended contrast is gone. Omarchy's
  `omarchy-theme-set-herdr-app` rewrites that file on every theme switch. The
  command bar also follows Hyprland's live rounding and the fontconfig
  `monospace` alias, so `omarchy hyprland corners` and `omarchy font set` reach
  the whole window without a restart.
- **`command-bar.open_sheet` toggles.** `Alt+F` is `command-bar.open_sheet`:
  with the sheet open, pressing it again closes it through `search.close` — do
  not "open it again" to raise it. It opens `agents-list` with `frame: "none"`
  so the sheet draws Omarchy's flat border itself. The layout block is a second
  copy of the same mod, with `sidebar: true`.
- **No git, no worktrees.** On a folder that is not a checkout the worktree rows
  and dialogs have nothing to offer; a remote space's `git` runs over `exec`'s
  `on:` there, so a disconnected machine just leaves the dialog empty.
- **Sub-agents are not killable from here**: `Ctrl+D` on one says so instead of
  ending it, because the parent owns its life.
- Worktrees live at `<home>/.herdr/worktrees/<repo>/<branch>` on the space's
  machine — the same place Herdr's own space menu uses; nothing is custom.
- No network of its own. The programs it runs are `git`, `hc` (the machine
  list and a reconnect) and a shell for `$HOME`; a remote space's `git` runs
  there, over its connection.

## Done when

- `herdr-app do layout.switch --name workspace` shows the sidebar, the cards and
  the footer, with no tab bar and no title bar.
- The keys from `docs/bindings.md` work: `Alt+F` opens the search sheet,
  `Ctrl+Shift+X` closes a pane, `Ctrl+Shift+W` a tab, `Ctrl+Shift+M` swaps the
  sidebar to the right and back, `Ctrl+Shift+D` opens a new-worktree dialog.
- `Alt+F` then typing `herd` narrows the sheet to matching spaces and agents;
  `↑`/`↓` move the highlight; `Enter` switches; `Ctrl+P` pins the highlighted row
  and it appears at the top. The pin mark shows on the highlighted
  or hovered row and clicking it runs the same action; `Ctrl+D` on an agent
  opens the confirmation instead of closing it.
- `node tests/bindings.test.mjs` passes: every key in `keys.json` has a row in
  `docs/bindings.md`, the page names nothing the file lost, and the file block on
  the page is `keys.json` itself (install.sh merges that same file).
- An agent working shows a spinning ring; blocked shows `Needs you`; finished
  shows a filled dot and stays in the `Done` group when you look at it.
- A terminal running `ls` keeps its terminal icon (no purple flash); an agent
  keeps its program's mark.
- `Ctrl+Shift+B` hides the sidebar and shows it again at its remembered width;
  an old width below 160 px falls back to 223. No edge tab, no rail, no drag.
- Right-clicking the sidebar opens the two-row menu with `Ctrl+Shift+M` and
  `Ctrl+Shift+B` beside the rows; right-clicking a terminal row opens Herdr's
  pane menu aimed at that row's pane.
- The footer's palette opens the command palette, where typing `search` finds
  bindings and `Esc` closes it.
- `herdr-app check mods/<each>` passes for every mod this setup installs, and `herdr-app status`
  reports no errors.
- The sidebar overflows: a 3 px `accent` thumb runs down its right edge with no
  track, the wheel moves the rows, pressing the track jumps, dragging the thumb
  follows the pointer, and `Ctrl+J`/`K` keeps the selected row on screen.
- The thirteen test files pass: `node tests/*.test.mjs`. They cut functions out of
  the mods and run them with stubs, so they fail when the code changes rather
  than when the test drifts.
- Reorder: `Ctrl+Shift+K` three times on the last space moves it three places
  (not one), with a search active it says where it landed, at either end nothing
  happens (no wrap, no message), and on an agent or worktree row the keys do
  nothing at all.
- Search: typing `desk` shows the space that owns that worktree above the row,
  the highlight sits on the matched row, and `Enter` goes to it.
