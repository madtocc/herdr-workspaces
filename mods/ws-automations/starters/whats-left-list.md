---
description: Ticks off a what's-left list when a board task reaches done
when: task enters done
---
The list: <the list's path, like ~/work/acme/scratch/whats-left.md>

That file lists what's left to do here. Keep it in step with the board: tick off what's now finished, and change nothing else.

A task just reached done:

{{task}}

1. If the list's path above is still the example in angle brackets, or there's no file at that path, change nothing and say: write the list's path on the first line of this automation's prompt.
2. Gather the proof. Read the task's file. If it has a `pr:` line, read that pull request (`gh pr view <url>`): what it changed, and whether it's merged. A pull request proves something only once it's merged. Read the test and QA reports the task names, and those in the list's own folder: a passing run of what a line asks for counts as proof too, with or without a task.
   Run now names no task (a placeholder in braces stays where the task would be). Then go through the tasks in done in this workspace's tasks folder, and the reports, the same way.
3. An open line is a list item (`- `, `* `, `1. `) with no `[x]` and no ✓; headings and other text are never ticked or counted. Tick each open line the proof shows finished: `- [ ]` becomes `- [x]`, and an item with no box gets ` ✓` at its end. Put what proves it at the end of the same line, in parentheses: the task's ID, the pull request (`#123`) or the report's file name, like `- [x] Sign-in works (T-12, #123)`.
4. Leave a line alone when the proof covers only part of it, or you aren't sure: say so in your reply instead. Never untick, reword, reorder, add or remove a line, and edit no file but the list. Make small edits in place, never rewrite the whole file. Don't commit.
5. Reply with what you ticked (the line and its proof), what you left and why, and what's still open: how many open lines, and the first 15 of them. If nothing was proved, change nothing and say so in one line.
