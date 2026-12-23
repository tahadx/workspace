# Local notes

Read these before changing anything in this setup:

- [docs/rules.md](docs/rules.md) — the behaviour contract. Follow every rule
  in it, including the ones the task did not name. It wins over this file, the
  README, the recipe, and the current code. When the code breaks a rule, fix
  the code. When a rule can be read two ways, stop and ask.
- [docs/design.md](docs/design.md) — the design language: theme colours, type, radii,
  hairlines and motion.
- [RECIPE.md](RECIPE.md) — what the layout and each mod is for.
- [docs/bindings.md](docs/bindings.md) — every key binding this setup uses.

Working rules:

- This directory is the running app's config. Edit files in place; the GUI
  reloads them.
- Never edit Herdr's shipped mods. On the next start Herdr moves the changed
  copy to `<name>-edited` and restores its own. Clone the mod or keep the
  change in a personal mod instead.
- The sidebar has two states: shown at `shared("sidebar.width")` or hidden.
  There is no compact rail.
- Verify a change with `node tests/*.test.mjs` and
  `herdr-app check mods/<name>`; `herdr-app status` must have no errors.
- Commit and push only when asked for that task. Leave `themes/omarchy.json`
  alone — Omarchy rewrites it on every theme switch.
