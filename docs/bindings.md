# Bindings

Every key this setup binds, what it does, and the file itself. Bindings are
written the way `keys.json` writes them: lowercase modifiers, joined with `-`
(`ctrl-shift-x`, `alt-1`). In the workspace layout, `ctrl-?` (or the keyboard
button in the sidebar footer, Keybinds in the right-click menu, or Keys under
Workspace in the command palette) opens the workspace's own keybinds sheet: it
reads this file live, shows only the keys this layout uses and groups them by
task. Herdr's own keys sheet (`app.help`) is unchanged in the other layouts.

The tables group the bindings by what they do. *This layout* is what this setup
adds for itself; `keys.json` also carries the layout's overrides for its own
session (tab and space numbers, agents, the sheet) plus the `global` and
`terminal` keys. The sections after it are keys the panels and dialogs read
themselves, only while they hold the keyboard, so they never shadow a terminal.

## Tabs

| Key | Action |
| --- | --- |
| `alt-1` / `alt-2` / `alt-3` / `alt-4` / `alt-5` / `alt-6` / `alt-7` / `alt-8` / `alt-9` | Show the tab in that position |
| `ctrl-pagedown` / `ctrl-tab` / `alt-]` | Show the next tab |
| `ctrl-pageup` / `ctrl-shift-tab` / `alt-[` | Show the previous tab |
| `ctrl-shift-t` | Make a tab |
| `ctrl-shift-w` | Close the tab |
| `f2` | Rename the tab |

## Spaces and agents

| Key | Action |
| --- | --- |
| `ctrl-1` / `ctrl-2` / `ctrl-3` / `ctrl-4` / `ctrl-5` / `ctrl-6` / `ctrl-7` / `ctrl-8` / `ctrl-9` | Show the space in that position |
| `ctrl-shift-pagedown` / `alt-down` | Show the next space |
| `ctrl-shift-pageup` / `alt-up` | Show the previous space |
| `ctrl-shift-n` / `alt-shift-n` | Make a space (from a worktree: the repo's main checkout) |
| `shift-f2` | Rename the space |
| `alt-j` / `alt-k` (also `alt-n` / `alt-p`) | Step agents. With the sidebar hidden, the focused chip on the agent rail is filled and ringed; with the sidebar shown it steps agents in the sidebar's order |

## Panes

| Key | Action |
| --- | --- |
| `alt-h` / `alt-left` | Focus the pane to the left |
| `alt-l` / `alt-right` | Focus the pane to the right |
| `alt-shift-j` | Focus the pane below |
| `alt-shift-k` | Focus the pane above |
| `alt-shift-left` | Swap the pane with the one to the left |
| `alt-shift-right` | Swap the pane with the one to the right |
| `alt-shift-up` | Swap the pane with the one above |
| `alt-shift-down` | Swap the pane with the one below |
| `ctrl-shift-o` / `alt-shift-enter` | Split the pane to the right |
| `ctrl-shift-e` / `alt-enter` | Split the pane down |

The split opens in the folder the focused agent's session is working in. An agent can move
its session into a worktree while its shell stays in the repo's main checkout; the new
pane follows the worktree, not the shell.
| `ctrl-shift-x` / `alt-escape` | Close the pane |
| `ctrl-shift-z` | Zoom the pane, or all of them again |

## Layout and the app

| Key | Action |
| --- | --- |
| `ctrl-shift-l` | Show the next layout |
| `ctrl-shift-p` | The command palette |
| `alt-f` | Find: spaces, pins, worktrees, branches and agents — plus sessions under their places on the Sessions page |
| `ctrl-?` / `ctrl-shift-/` / `ctrl-shift-?` | The workspace's keybinds sheet (Herdr's own `app.help` in the other layouts; `keys.json` overrides it for this layout) |
| `ctrl-,` | Settings |
| `ctrl-+` / `ctrl-=` | Bigger |
| `ctrl--` | Smaller |
| `ctrl-0` | Back to normal size |
| `ctrl-q` | Close the dialog or popup on top |

## This layout

These keys live on the always-mounted command bar, so they keep working whether
the sidebar is shown or hidden.

| Key | Action |
| --- | --- |
| `ctrl-j` / `ctrl-k` | Move to the pane below or above — or walk the search sheet or the sidebar while it has the keyboard. In a terminal the key goes to the program instead |
| `ctrl-shift-b` | Toggle the sidebar: shown at its last width, or hidden |
| `ctrl-shift-m` | Move the sidebar to the other side |
| `ctrl-shift-d` | Make a worktree in the active space's repo |
| `alt-b` | Put the keyboard in the sidebar, and back |
| `alt-t` | Switch the sidebar between Spaces & agents and Sessions (an open find sheet swaps with it) |
| `alt-shift-n` / `ctrl-shift-n` | Make a space (from a worktree: the repo's main checkout) |
| `alt-shift-q` | Close the active space |
| `alt-w` | Make a worktree |
| `alt-shift-w` | Open one of the repo's worktrees |
| `alt-shift-r` | Remove a worktree |
| `ctrl-shift-x` | Close this pane (this layout's own, not Herdr's) |
| `ctrl-shift-w` | Close this tab (this layout's own, not Herdr's) |

## The terminal

| Key | Action |
| --- | --- |
| `ctrl-shift-c` | Copy the selection |
| `ctrl-shift-v` | Paste |
| `ctrl-v` | Paste an image as a file |
| `ctrl-insert` | Copy the selection |
| `shift-insert` | Paste |
| `ctrl-shift-f` | Find in the terminal's screen and scrollback |
| `ctrl-left` | Back one word |
| `ctrl-right` | Forward one word |
| `ctrl-backspace` | Delete the word behind the caret |
| `ctrl-j` / `ctrl-k` | Go to the program, not the app's pane walk: Neovim's `C-j` / `C-k` |
| `ctrl-q` | Send Ctrl+Q to the program |

## The sidebar, with its keyboard

| Key | Action |
| --- | --- |
| `ctrl-j` / `ctrl-k` | Walk the rows (Up and Down do the same) |
| `home` | The first row |
| `end` | The last row |
| `enter` | Go there: the shell already on the space/worktree branch (start one if none), focus the agent, open the checkout |
| `ctrl-d` | Close the space, stop the agent, or remove the worktree (asks first) |
| `ctrl-p` | Pin or unpin the space |
| `ctrl-r` | Rename the space |
| `ctrl-a` | Make a worktree of the row's repo |
| `ctrl-shift-j` | Move the space a row down (hold to keep moving) |
| `ctrl-shift-k` | Move the space a row up (hold to keep moving) |
| `n` | Make a space |
| `g` | Open one of the repo's worktrees |
| `f` | Fold or unfold the row |
| `escape` | Leave: the keyboard goes back to the pane |

## The search sheet

| Key | Action |
| --- | --- |
| `ctrl-j` / `ctrl-k` | Walk the rows |
| `enter` | Go there: the shell already on that branch (start one if none), or the agent itself for an agent row |
| `ctrl-a` | Make a worktree of the row's repo |
| `ctrl-p` | Pin or unpin the space |
| `ctrl-r` | Rename the space |
| `ctrl-d` | Close the space, stop the agent, or remove the worktree |
| `ctrl-shift-j` / `ctrl-shift-k` | Move the space down or up |
| `ctrl-backspace` | Delete the word behind the caret |
| `escape` | Close the sheet |

## Dialogs and popups

| Key | Action |
| --- | --- |
| `enter` | Confirm the dialog's action |
| `escape` | Close the dialog or popup |
| `up` / `down` | Walk the worktree picker's checkouts |

## The file

Copy this into `~/.config/herdr-app/keys.json`, or run `install.sh`, which keeps
your other sections and merges this layout's. The three sections are `global`,
`layout:workspace` and `terminal`, in the order Herdr reads them.

```json
{
  "global": {
    "alt-1": "tab.select:1",
    "alt-2": "tab.select:2",
    "alt-3": "tab.select:3",
    "alt-4": "tab.select:4",
    "alt-5": "tab.select:5",
    "alt-6": "tab.select:6",
    "alt-7": "tab.select:7",
    "alt-8": "tab.select:8",
    "alt-9": "tab.select:9",
    "alt-h": "pane.go:left",
    "alt-l": "pane.go:right",
    "alt-left": "pane.go:left",
    "alt-right": "pane.go:right",
    "alt-j": "agent.next",
    "alt-k": "agent.prev",
    "alt-shift-j": "pane.go:down",
    "alt-shift-k": "pane.go:up",
    "alt-shift-left": "pane.swap:left",
    "alt-shift-right": "pane.swap:right",
    "alt-shift-up": "pane.swap:up",
    "alt-shift-down": "pane.swap:down",
    "ctrl-+": "app.zoom_in",
    "ctrl--": "app.zoom_out",
    "ctrl-0": "app.zoom_reset",
    "ctrl-=": "app.zoom_in",
    "ctrl-1": "space.select:1",
    "ctrl-2": "space.select:2",
    "ctrl-3": "space.select:3",
    "ctrl-4": "space.select:4",
    "ctrl-5": "space.select:5",
    "ctrl-6": "space.select:6",
    "ctrl-7": "space.select:7",
    "ctrl-8": "space.select:8",
    "ctrl-9": "space.select:9",
    "ctrl-pagedown": "tab.next",
    "ctrl-pageup": "tab.prev",
    "ctrl-tab": "tab.next",
    "ctrl-shift-tab": "tab.prev",
    "alt-]": "tab.next",
    "alt-[": "tab.prev",
    "ctrl-shift-pagedown": "space.next",
    "ctrl-shift-pageup": "space.prev",
    "alt-down": "space.next",
    "alt-up": "space.prev",
    "ctrl-?": "app.help",
    "ctrl-shift-/": "app.help",
    "ctrl-shift-?": "app.help",
    "ctrl-shift-t": "tab.new",
    "alt-f": "mod.open:agents-list",
    "ctrl-shift-p": "app.palette",
    "ctrl-,": "app.settings",
    "ctrl-shift-o": "pane.split:right",
    "ctrl-shift-e": "pane.split:down",
    "ctrl-shift-w": "tab.close",
    "ctrl-shift-x": "pane.close",
    "ctrl-shift-z": "pane.zoom",
    "ctrl-shift-l": "layout.switch",
    "f2": "tab.rename",
    "shift-f2": "space.rename",
    "alt-n": "agent.next",
    "alt-p": "agent.prev",
    "alt-enter": "pane.split:down",
    "alt-shift-enter": "pane.split:right",
    "alt-escape": "pane.close",
    "ctrl-q": "overlay.close"
  },
  "layout:workspace": {
    "alt-1": "tab.select:1",
    "alt-2": "tab.select:2",
    "alt-3": "tab.select:3",
    "alt-4": "tab.select:4",
    "alt-5": "tab.select:5",
    "alt-6": "tab.select:6",
    "alt-7": "tab.select:7",
    "alt-8": "tab.select:8",
    "alt-9": "tab.select:9",
    "ctrl-1": "space.select:1",
    "ctrl-2": "space.select:2",
    "ctrl-3": "space.select:3",
    "ctrl-4": "space.select:4",
    "ctrl-5": "space.select:5",
    "ctrl-6": "space.select:6",
    "ctrl-7": "space.select:7",
    "ctrl-8": "space.select:8",
    "ctrl-9": "space.select:9",
    "alt-down": "space.next",
    "alt-up": "space.prev",
    "alt-j": "command-bar.agent_next",
    "alt-k": "command-bar.agent_prev",
    "alt-n": "command-bar.agent_next",
    "alt-p": "command-bar.agent_prev",
    "alt-f": "command-bar.open_sheet",
    "ctrl-?": "command-bar.open_keys",
    "ctrl-shift-/": "command-bar.open_keys",
    "ctrl-shift-?": "command-bar.open_keys",
    "ctrl-shift-p": "command-bar.open_palette",
    "ctrl-,": "command-bar.open_settings",
    "f2": "command-bar.rename_tab",
    "shift-f2": "command-bar.rename_space",
    "alt-enter": "command-bar.split_down",
    "alt-shift-enter": "command-bar.split_right",
    "alt-escape": "pane.close",
    "ctrl-shift-o": "command-bar.split_right",
    "ctrl-shift-e": "command-bar.split_down",
    "ctrl-j": "command-bar.dir_down",
    "ctrl-k": "command-bar.dir_up",
    "ctrl-shift-x": "command-bar.close_pane",
    "ctrl-shift-w": "command-bar.close_tab",
    "ctrl-shift-m": "command-bar.flip_layout",
    "ctrl-shift-d": "command-bar.worktree_new",
    "ctrl-shift-b": "command-bar.cycle_sidebar",
    "alt-b": "command-bar.focus_sidebar",
    "alt-t": "command-bar.toggle_sidebar_view",
    "alt-shift-n": "command-bar.new_space",
    "ctrl-shift-n": "command-bar.new_space",
    "alt-shift-q": "command-bar.close_space",
    "alt-w": "command-bar.worktree_new",
    "alt-shift-w": "command-bar.worktree_open",
    "alt-shift-r": "command-bar.worktree_remove"
  },
  "terminal": {
    "ctrl-backspace": "send:\u0017",
    "ctrl-left": "send:\u001bb",
    "ctrl-right": "send:\u001bf",
    "ctrl-j": "terminal",
    "ctrl-k": "terminal",
    "ctrl-shift-c": "terminal.copy",
    "ctrl-shift-v": "terminal.paste",
    "ctrl-shift-f": "terminal.search",
    "ctrl-v": "terminal.paste_image",
    "ctrl-insert": "terminal.copy",
    "shift-insert": "terminal.paste",
    "ctrl-q": "send:\u0011"
  }
}
```
