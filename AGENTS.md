# Working on Workspaces

Instructions for an agent changing this package. `RECIPE.md` is what it is and
how it behaves; this file is how to change it without breaking what others
rely on. Read Herdr's own guide, `~/.config/herdr-app/AGENTS.md`, before
touching a mod or the layout.

## Where things live

- **The live files** are in your Herdr home, `~/.config/herdr-app/` (`layouts/workspaces.json`, `mods/ws-*`). Herdr reloads them within a second. Edit those.
- **This repo** is the package for sharing: `RECIPE.md`, `README.md`, `CHANGELOG.md`, the picture, the scripts, and copies of the live files that `scripts/sync-from-home.sh` makes. Don't edit the copies under `layouts/` and `mods/` here; edit the live ones and sync.
- **The examples** are edited here, in the repo: `examples/presets/*.md` (agent presets) and `examples/skills/<name>/` (Agent Skills, a `SKILL.md` with front matter `name` and `description` only and no other file named `SKILL.md` below it; no personal paths or model ids, since every agent reads it). The sync script doesn't touch them. A preset that wraps a skill (`decision.md` wraps `skills/decision`, `spec.md` wraps `skills/spec`) keeps inline only what must hold when the skill isn't installed.
- **A person's own data** lives in `~/.herdr/` (workspaces, tasks, automations, presets, runner state). It's personal: never copy any of it into this repo.

## Read before touching

Two guides hold the reference this file leaves out. Read the one that fits before you change what it covers.

| What you're touching | Read |
| --- | --- |
| A file copied between mods, a shared `workspaces.*` key, mod commands, drag and drop, the background runner, copies of Herdr's own mods | `docs/dev/shared.md` |
| A dialog or popup's keys (Esc, Cmd+W, Cmd+Enter), menus and the keyboard, a press that can't be undone (delete, discard, rename, a run started) | `docs/dev/shared.md` |
| The sandbox, reading or driving Herdr, a unit check (which `*facts.js` file tests what) | `docs/dev/testing.md` |

## Each change

1. Edit the live files. Run `herdr-app check ~/.config/herdr-app/mods/<mod>` for each changed mod; `herdr-app status` must show no errors. Try it in the sandbox (`docs/dev/testing.md`), and check it looks like the screens beside it (Looks the same everywhere).
2. Update `RECIPE.md` in the same change: always How it behaves, Watch out and Done when; What you see when the look changes; Built from when the pieces change. Update the README's "What it touches" when a mod reads, writes or runs something new, or reaches the network.
3. Add a line under `## [Unreleased]` in `CHANGELOG.md` for anything a person would notice, in Herdr's format: `### New` or `### Fixed`, then `- **Headline.** detail`. Say what an existing install must do by hand (copy a new mod folder, link a new script). A new mod also changes the README's count of folders to copy.
4. Redraw the picture when the look it shows changes (below).
5. Run `scripts/sync-from-home.sh`. A new mod first needs adding to the list in that script, and a file copied between mods to its checks.
6. Keep the installers (`install.sh`, and `install.ps1` for Windows) doing what the README's Install by hand says. Keep each one's `release=''` (`$Release = ""`) line as it is: the publish workflow writes the release's number there. They copy every `mods/ws-*` folder, so a new mod needs nothing there, and every `examples/skills/*/` folder holding a `SKILL.md` (to `~/.agents/skills`, linked for Claude), so a new skill needs nothing there either; a new skill does need its line in the README's Install by hand and the CHANGELOG. A new command in `ws-switcher/bin` is added to `commands` in `install.sh` (on Windows the whole folder is on `Path`), and a new step of Install by hand to both scripts.
7. Check the package for personal paths and names (`/Users/`, `/home/`, real workspace or client names, emails) before committing.
8. Commit, push and release only when the person asks.

## The picture

`preview.png` (in the README and RECIPE) is rendered from the drawing `mods/ws-switcher/preview.svg`, which is also the picture Herdr's layout settings show. It's a drawing with demo names, never a screenshot: a screenshot would show someone's real workspaces, folders and agents. The same goes for the pictures in `previews/`.

- **Redraw it** when anything it shows changes: the sidebar (switcher, spaces, agents, footer rows), the switcher menu (its rows, their order and icons), the tab bar (view tabs, tabs, +, the bell), a pane's header or the status bar. Check it against RECIPE's What you see after each such change.
- **Every drawing, not only this one.** The sidebar, the tab bar's right end (+, Beside, the bell) and the status bar are in every screen's drawing (below). A change to them (a new footer row, a new button by the bell, a view tab that comes or goes, a dot or count that comes or goes) is copied into all of them in the same change, then every picture is rendered again. `scripts/check-drawings.sh` compares the shared parts (sidebar, the switcher, spaces, footer) with this drawing's and looks for the bell in each; `render-preview.sh` and `release.sh` run it and stop when a drawing disagrees. Each part sits under its own comment (`<!-- footer -->` …): keep those comments when redrawing. A part the check doesn't cover yet, because a screen really draws it differently (the right-click drawing highlights an agent row), still has to change everywhere: look at each picture.
- **Edit the live drawing** (`~/.config/herdr-app/mods/ws-switcher/preview.svg`), sync, then run `scripts/render-preview.sh` and look at `preview.png`. `release.sh` refuses a release where a drawing changed and its picture didn't.
- **Icons** are the mods' own SVGs inlined (`<g transform="translate(x y) scale(0.583)">` with their paths for 14px), so the drawing stands alone.
- **Demo names**: workspaces Acme (blue `#5b8def`), Globex (orange `#e3814f`), Initech (green `#3fae6a`); spaces and folders `api`, `web`, `docs`, `infra`, `design-system`; paths under `~/work/acme/`. Reuse them in any new picture so they agree.
- **Each screen has its own drawing** beside its mod, rendered into `previews/` by the same script: `mods/ws-board/preview.svg` (the task board, `previews/board.png`), `mods/ws-board/preview-github.svg` (its GitHub view, `previews/github.png`), `mods/ws-worktrees/preview.svg` (`previews/worktrees.png`), `mods/ws-history/preview.svg` (`previews/history.png`), `mods/ws-notes/preview.svg` (`previews/notes.png`), `mods/ws-automations/preview.svg` (`previews/automations.png`), `mods/ws-agents/preview.svg` (the Agents list's right-click menu, `previews/agent-menu.png`) `mods/ws-settings/preview.svg` (the Settings window on Agents, `previews/settings.png`) `mods/ws-tabs/preview.svg` (every view's tab in the bar and the Views menu open, with Changes beside an agent, `previews/views.png`), `mods/ws-notifications/preview.svg` (the bell's list open, `previews/notifications.png`) `mods/ws-inbox/preview.svg` (Needs you on This workspace, a card's To try steps under it, `previews/inbox.png`) `mods/ws-vault/preview.svg` (Secrets open on a Protected secret, `previews/vault.png`) `mods/ws-specs/preview.svg` (Specs on a decision in force, `previews/specs.png`) and `mods/ws-files/preview-floating.svg` (a workspace's AGENTS.md floating in Files' one-file editor over a terminal tab, `previews/floating.png`). They share the first drawing's sidebar, tab bar (every view's tab before the tabs, + and the bell at its right end), colors and demo data (cards ACM-1 to ACM-14: ACM-11 the gift spec's card, its slices S1 to S3 rows on it, group-small-fixes a GROUP card (no ticket id) over ACM-4 and ACM-5, which are rows of its fold, not cards in their columns, GitHub items #200 to #211, pull requests #12, #27, #31 (ACM-11's S1, merged) and #33 (ACM-5's)), so a card shown in one agrees with the others. Redraw one when its screen's look changes, and check it against RECIPE's What you see.
- **A new screen** worth showing gets a drawing beside its mod, a line in the lists in `render-preview.sh` and `release.sh`, and a section with its picture in the README's "What you get".

## Looks the same everywhere

Someone moving between the board, Presets, History and the Agents menu should meet one way of doing each thing. A control changed in one screen and not the others is how the Agents menu's dialogs kept a written "Esc" hint after every other dialog had a Close ×.

- **Copy before you draw.** Before drawing a control (a dialog's header, a Close ×, a chip, a button, a section label, an ask line, a toast), find where the package already draws one and copy its look, behaviour and words. Draw a new kind only when none fits, and say why in the recipe.
- **Change a pattern everywhere or nowhere.** When a change alters how a shared control looks or behaves, find every place that draws it (`grep -rn` over `mods/`) and change them all in the same change, or name the ones left out, and why, in its CHANGELOG line. Herdr's own shipped mods (`prompt`, `confirm`, `help`, `picker`) are left as Herdr draws them.
- **The patterns as they are now:**
  - **A dialog's header**: the title (15px semibold), then the Close × at its right (`closeX()`: 26px, 6px corners, `x.svg` at 14px in `muted`, a `hover` fill, tooltip "Close"). Never a written "Esc": Esc works anyway.
  - **Asking before dropping what was typed**: "Press Esc again to close and drop what you typed." or "Click × again to close and drop what you typed.", in `working` (`docs/dev/shared.md`, Keys in a dialog or popup).
  - **Section labels** inside a dialog: 11.5px `dim`, `pt(10).pb(5)`.
  - **Choices in a row are chips**: 26px tall, 13px corners, 12px text; when on, an `accent` border on `selected`, else an `input` border on `background`. A "Default" chip comes first where leaving it unset is a choice.
  - **A dialog's footer**: its key hint on the left (11px `dim`), then Cancel, then the main button (`solid`) at the right; a button that deletes is filled `blocked`.
  - **Write | Preview over a Markdown box**: `ws-changes/mdpreview.js` (`writePreviewToggle`, `markdownPreview`), Files' Source | Preview look; the PR dialog draws it (the PR rules are edited in Files' one-file editor). A new Markdown box copies that file (with `previewLink` and `PREVIEW_EMPTY` from `prdrafter.js`) rather than drawing its own.
  - **Rows inside a scroll area get `flex_none()`.** Otherwise the last ones shrink to nothing instead of the area scrolling (Hand off's Effort chips did).
- **Look at it beside its neighbour.** In the sandbox, take a shot of the new or changed screen and of one that already has the same control (`sandbox.sh app shot`), and compare them before calling it done.
- **A quick check**: `grep -rn 'child("Esc")' mods/ws-*` finds only `ws-open`, whose "Esc" chip copies Go to… (Herdr's `picker`, on Cmd+P beside its Cmd+O) by the owner's pick.

## Releases

`CHANGELOG.md` is what people read to update; `VERSION` (copied into `mods/ws-switcher/VERSION`) says which version a copy is. The middle number is for anything new, the last for fixes only.

- `scripts/release.sh <version>` turns `## [Unreleased]` into that version, writes `VERSION`, commits and tags. `--publish` pushes and makes the GitHub release from those notes; people watching the repo's releases are notified.
- **Publishing the release also publishes the installers.** `.github/workflows/pages.yml` runs when a release is published: it checks out that tag and puts its `install.sh` and `install.ps1` at the short address, with the release's number written into each one's `release` line, so the one-line install gets that version. A change to the installers on main reaches nobody until it's released. Check the workflow's run in Actions after a release; to publish again (or an older tag), run it by hand there with the tag.
- After a release, copy `VERSION` to the live `~/.config/herdr-app/mods/ws-switcher/VERSION`. `release.sh` only writes this repo's copies, and the sync goes the other way (it takes this repo's `VERSION`), so the live copy says which version is installed only if you set it.
- A release is one coherent thing. When unrelated work is pending (another feature half-done), release the finished part alone and leave the rest under Unreleased.
