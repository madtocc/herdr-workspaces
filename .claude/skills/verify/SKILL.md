---
name: verify
description: Press what you changed before you say it's done. Use after any edit to a mod in this repo (mods/ws-*) that touches what a person sees or presses, such as a button, menu, dialog, key, list, label or what a click does, and when reviewing such a change. One command draws the mod's real code, lists its controls, presses them and prints what changed and what it asked for, with no window open and nothing real touched.
---

# Verify a change to a screen

Reading the code or `herdr-app check` doesn't show that a button works. Press it:

```sh
node scripts/drive.mjs ws-notes                                   # the screen's words, then each control: id, kind, words, tooltip
node scripts/drive.mjs ws-notes press note-new type editor "Hi"   # the screen after that, and all it asked for on the way
```

- Steps, several in one call: `press <id>`, `right <id>`, `double <id>`, `type <id> <text>`, `key <name>` (enter, escape, cmd-enter), `wait <ms>`, `look`. A dialog or menu a press opens can be pressed in the same call.
- `<id>` is the control's `.id("…")` in the code. One that isn't there exits 1 and lists those that are.
- Nothing is done for real: programs, writes, Herdr's commands, dialogs and toasts are listed under "Asked for". Check that list: the right command, with the right arguments, once.
- "Nobody gave it an answer" means the stand-in doesn't know that program. Give it one with `--state`.

## Fill the screen

It opens on two demo workspaces, Acme and Blog (`scripts/drive/demo.mjs`). `--workspace blog` shows the other, `--empty` none, and `--props '{"dialog":"…"}'` opens a dialog as its caller does. For the case you changed, write a file and pass `--state <file>`:

```json
{ "keep": true,
  "files": { "~/.herdr/workspaces/acme/tasks/x.md": "---\nid: X-1\ntitle: One more\nstatus: todo\n---\n" },
  "programs": { "git status": { "code": 128, "stderr": "fatal" }, "gh pr list": "[]" } }
```

`keep` adds to the demo; without it the file replaces it. `node scripts/drive.mjs --help` has the rest.

## What to do for each change

1. Press what you changed, and look at the screen and the calls after it.
2. Press what could go wrong with it: twice, cancelled, empty, with the program failing (`programs`).
3. Keep it: a test in `tests/<screen>.test.mjs`, in the way of `tests/worktrees.test.mjs`, that fails without your change. Demo names only.
4. Run `sh scripts/check.sh`. It runs every test, and draws every mod and presses each control it opens with (`node scripts/check-screens.mjs <mod> --list` for one). That only catches what throws: whether a press does the right thing is your test's job.

## When how it looks changed

The same steps on a second Herdr's real window, with a picture. It opens behind the other windows, so tell the person first when one is there; an automation with nobody there may just open it.

```sh
export HERDR_WS_SANDBOX=/tmp/herdr-ws-sandbox-mine                # a folder of your own; nine characters at most after the last dash
sh scripts/sandbox.sh up
sh scripts/sandbox.sh drive ws-notes press note-new --shot /tmp/after.png
sh scripts/sandbox.sh drive --compare ws-notes                    # what the window shows and scripts/drive.mjs doesn't
sh scripts/sandbox.sh down
```

It tries this checkout's mods, on the same demo workspaces. Look at the picture yourself: words cut off, things that overlap or run out of the window. Keep it outside the repo (whose pictures are drawings), say where it is, and always end with `down`. A press is real in there; `sandbox.sh`'s head says what's held back.

Can't be tried either way: hover, drag, a real key press, the clipboard, the system's own dialogs, real accounts and agents.

## Report

Say what you pressed (the command), what it showed, and what couldn't be tried and why. Never say a button works when you didn't press it.
