# Working on Workspaces

This repo packages Herdr layouts and mods. `RECIPE.md` says how each part behaves (grep for the section you need; it's large). Check `~/.config/herdr-app/AGENTS.md` only when you need a Herdr API detail not visible in existing mods (it's 94 KB).

- Live files are in `~/.config/herdr-app/` (Herdr reloads them). `layouts/` and `mods/` here are copies that `scripts/sync-from-home.sh` overwrites; in a feature worktree never run it—edit or copy only your feature's files. `examples/` is edited here. Never copy anything from `~/.herdr/` into this repo.
- Changed what a screen shows or a press does? Press it before you say it's done: `node scripts/drive.mjs <mod> press <id>` (no window, nothing real touched), and keep a test in `tests/`. The `verify` skill says how.
- For each change: run `sh scripts/check.sh` (must pass) and `herdr-app check <mod>` / `herdr-app status` with no errors; try visual or interactive changes in the sandbox (`scripts/sandbox.sh up`—tell the person first, `down` after); update `RECIPE.md` and `CHANGELOG.md` under `## [Unreleased]` for anything a person would notice.
- Pictures are drawings with demo names (`scripts/render-preview.sh`), never screenshots.
- Never stop processes by a name pattern; stop what you started.
- Commit, push and release only when the person asks.
