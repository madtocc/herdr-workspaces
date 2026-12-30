---
name: spec
description: Shape a new feature into one spec file (problem, outcome, scope, acceptance criteria, slices) by asking the person only the real choices, then stop for approval. Use only in a workspace whose instructions mention the spec skill; not for fixes or routine changes.
---

# Shaping a feature into a spec

1. Read workspace `AGENTS.md`, decisions (`herdr-ws-spec list`/`show`), existing specs (`herdr-ws-spec spec list`), named docs (`herdr-ws-spec docs`), and relevant code before asking anything.
2. Start the spec with `herdr-ws-spec spec new "<title>"` (see `herdr-ws-spec --help`; never create the spec file by hand). Use `references/spec-template.md`.
3. Ask only genuine choices that change scope, decisions or criteria. Write each round under `## Open questions` in the spec file before replying, following `references/questions.md`. Only explicit answers settle a question.
4. Fill in Problem, Outcome, Scope, Decisions, observable Acceptance criteria, Failure cases (`F1…`), and Slices. When the feature overlaps something already there (a preset, a setting, a screen, a build style), Scope says which: `Replaces: …` names what gets removed, with a criterion for the removal, or `Sits beside: …` says why both stay. When both would be reasonable, ask it in a round and recommend replacing. Propose decisions with `herdr-ws-spec new` only when ruling out a reasonable alternative. Aim for 2–4 slices: when the request holds several capabilities, propose splitting it into smaller specs that each ship on their own (a choice for the person, so ask it in a round). When you draw screens first with `plain-ui`, draw only the key ones the person picks from, not a catalog of every state.
5. Optional, when the feature changes the architecture, a flow, a state machine or a schema: draw one to three change-marked Archify diagrams beside `spec.md`. Only if `herdr-ws-spec map engine status --json` shows Archify installed (never install it or run npm or npx); read its `SKILL.md`, `references/pr-review.md` and the schema of the type; name each `<name>.<type>.json` with `meta.feedback_links: false`, mark what the spec adds, changes or removes with `change: added | modified | removed`, reuse the component ids from `herdr-ws-spec map list`, and check each with `herdr-ws-spec map render --spec <id> <file>`.
6. Run `herdr-ws-spec spec check` / `spec propose <id>` and fix any issues it reports. Stop and wait for approval in Specs (never accept or build before approval).
7. Never silently change an accepted spec; re-propose and stop.
