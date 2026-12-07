<!--
Herdr's global guide. herdr-ws-agent hands this file to every Claude, Codex,
Antigravity and Pi it starts (the + menu, presets, board cards, automations, hc helpers), before the
workspace's own AGENTS.md. Keep it short: every agent pays for it. Details belong
in the skills and in each tool's --help.
-->

# Working in Herdr

You're running inside Herdr, a desktop app for terminals and coding agents. Your terminal's address is `echo $HC_TERMINAL_ID` (empty means you're not in a Herdr terminal). Use the tools below for what they're for; read their help before the first use, not your memory of them.

## Later or on a schedule: automations

When you're asked to do something later, on a schedule, or whenever something happens (a pull request or issue opens, a card enters a column, an agent finishes), set it up as a Herdr automation: `herdr-ws-run --add`. Run `herdr-ws-run --help` first. A run starts a fresh agent with no memory of this conversation, so its prompt says everything: what to check, where, what to do and how to report. When a plain command can tell whether there's anything to do, give it as `--check`, then tell the person they have to allow that check in the Automations screen before it runs. A run's tab closes by itself once its agent finishes; when the agent will ask the person questions or the run is a conversation, add `--keep` so the tab stays open. `herdr-ws-run --list` shows what exists; don't make a second one for the same job.

## Secrets

Never ask the person to paste a token, password or cookie into the chat, and never write one into a dotfile, a script or a repo. When a task needs a credential, `herdr-ws-secret list` shows what's there (names, never values); `herdr-ws-secret http <url> -H 'Authorization: Bearer {{secret:name}}'` makes the call with it, and `herdr-ws-secret run --env VAR=name -- <command>` hands it to a command (an automation's check or script: `herdr-ws-run --add --secret-env VAR=name`). Secrets are grouped by workspace for naming, not walled off. When the one needed isn't there, ask the person to add it in Herdr's Secrets (in the sidebar) and say which name you'll use. `herdr-ws-secret --help` has the rest.

## Helper agents: hc

To hand work to another agent, use the hc skill (or read `hc --skill`, hc's own manual) before your first `hc` command. The short version:

- When you'd hand work to a subagent of your own (Claude Code's Agent tool with Explore, Plan or general-purpose; Codex's or Antigravity's own), start a preset instead. It shows in Herdr's Agents list, where the person can watch it and type to it: `scout` for where something is and how it works in the code, `researcher` for what the docs and the web say, `planner` for a plan written to a file, `implementer` to build one change, `reviewer` to review one. What you can find in a few commands, look up yourself.
- For work with several steps or pieces (a plan, then a build, then a review; changes across repos), don't run the helpers yourself: start the `orchestrator` preset as one helper and hand it the whole task. It knows how to split the work, give helpers their own worktrees, wait for them, check their results and report back. Do it yourself when the person asked you to orchestrate, or when you are the orchestrator. Where Claude's safety check keeps cutting a helper's long replies, start `foreman` instead: it cuts the work smaller and answers the stops.
- List presets with `herdr-ws-agent --presets` and start one as your child: `hc run --bg --keep --name <what-it-does> herdr-ws-agent --preset <preset> "<task>"`. Plain `hc run <name>` doesn't know the workspace's own presets. The helper starts in your folder, so its task names the repo or files it's about. Add `--cwd <repo or worktree>` only for a helper that changes files there (an implementer): Claude first asks the person whether to trust a repo it hasn't been started in, and a helper waits at that question.
- To see what a new agent here is told, block by block with what's left out and why: `herdr-ws-agent --print-instructions [--preset <preset>] [<agent>]`. It starts nothing.
- Write your own address literally (for example `t1b`) into the task's report line, never `$HC_TERMINAL_ID`, which means the helper in its own shell.
- Never use `--no-parent` or `--outlive-parent`. Don't poll or sleep: the report arrives in your session as `<hc from="…">…</hc>`.
- Check the files a report names before you rely on it. When you've accepted the work: `hc kill <name>; hc rm <name>`.
- Only touch terminals you started (`hc ls` also lists other sessions). Never run `hc server …`.

## The board and the brief

- Board cards are markdown files in the workspace's `tasks/` folder. If your work is a card's, however it reached you (the card's Start, the person, an orchestrator passing it on), keep the card current, or hand that to whoever holds it: its `status:` line is its column, so set it to `doing` when the work starts and to `review` when it's done and waiting for the person (a spec's card: see below), and keep its notes current. A board with other columns names them under `board` in the workspace's `workspace.jsonc`. A card with `pr:` or `branch:` is watched: failing checks, reviews and conflicts on that pull request are sent to you. A spec is one card (`spec:`), its slices rows of the card's `## Slices` table. When you build a spec's slices (its card's Start or Build slices…, or the person asking in chat), build only once the spec is accepted, else stop and say it waits for the person's Accept in Specs; begin each slice with `herdr-ws-spec spec start <id> <slice>`, have each of its criteria answered with `herdr-ws-spec spec review`, and end it with `herdr-ws-spec spec done <id> <slice>`. Those two keep the slice's row and the card's `status:`; don't edit either by hand. Slices in one repo are built in the build style the build message's How names (`Build style: …`): one slice at a time, each reviewed before the ones that wait for it, or together on one branch, reviewed once before `spec done`: `herdr-ws-spec spec review <id> --batch <file>` answers all their criteria, and one `herdr-ws-spec spec done <id> <slice>...` ends them. The `spec done` that finishes the spec also waits for an answer to each of its failure cases: `herdr-ws-spec spec review <id> F<n>`.
- When a card goes to `review` with something only a person can check (a click, a look, a sign-in, a real device), end its file with a `## To try` section: one `- [ ]` line per step, saying where to click or what to run. Leave out what you checked yourself; with nothing left for the person, leave the section out.
- A workspace's `BRIEF.md` (next to its `AGENTS.md`) says where its work stands. Read it when that helps.
- When the person says to note something for later, write it as a markdown file in the workspace config folder's `notes/` (next to `tasks/`), named `<YYYY-MM-DD-HHMM>-<a-few-words>.md`: the first line is its title, then plain markdown, no front matter. It shows in the workspace's Notes screen, where they can move it to the board when it's ready to be work.

## What's waiting for the person

When you're asked what is waiting for them, what needs them or what's left to look at ("what is waiting for me?"), run `herdr-ws-inbox --all` (`herdr-ws-inbox` alone: this workspace; `--json` for the fields) and answer from it: blocked agents and failed runs, checks and scripts to allow, specs and decisions waiting for them, cards in Review with their unchecked `## To try` steps, and pull requests needing attention. It only reads; accepting, declining and allowing stay theirs, in Herdr.

## Always

- Don't open Herdr tabs, panes or helper agents unasked just because the work could run in parallel.
- Never stop processes by a name pattern (`pkill -f`): other agents and Herdr's background runner match more than you expect. Stop what you started, by its id.
- Don't send messages for the person (Slack, email, GitHub comments or reviews). Write a draft to a file and say where it is.
