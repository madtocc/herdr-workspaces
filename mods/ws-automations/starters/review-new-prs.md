---
description: Reviews each pull request someone else opens
when: github * pr opened by others
agent: reviewer
---
A pull request was just opened:

{{pr}}

Review it:

1. Read the change with `gh pr diff {{number}}`, against what the pull request says it does. Don't check it out in this folder: other work may be going on here. If you need to run it, use a worktree of your own (`git worktree add`).
2. Run the checks that cover it, if you can.
3. Say what's worth fixing before it merges: what, where and why. Leave style alone unless it hides a bug.
4. Write the comment I could post in a file of its own outside the repo (`/tmp/<repo>-pr-{{number}}-comment.md`, or the system's temp folder, by its full path, on Windows), with nothing else in it: GitHub Markdown, addressed to the pull request's author in my name, what must be fixed first, each point with its file (from the repo's root) and line, like `src/pay.js:42`. Leave out what the author can't look up: board card ids, helpers, how you reviewed. With nothing to fix, it says so in a line.

Don't push to its branch and don't comment on GitHub: posting the comment is mine to do. Report here, in this order: the file's path, the comment's text as it is in the file, then your verdict in one sentence.
