// The demo workspaces, Acme and Blog: the one definition of them. scripts/drive.mjs draws with it in memory, and
// it can be written to a folder as it is (files, then repos with their commits), so the same screens show in a real
// window. Paths start with "~"; times are counted back from `now`. Demo names only.
//
// repos: { "~/folder": { remote, base, commits: [{ id, after, parents, subject, body, days, author, files }], branches:
// { name: commit id }, remotes: { … on origin }, worktrees: { "~/folder": branch } } }; a commit's files are what it
// changes (null deletes); what `files` holds in a checkout beside them is uncommitted.
const HOUR = 3600e3, DAY = 24 * HOUR;
// A fixed moment (a Wednesday morning), so a screen reads the same whenever it's drawn.
export const NOW = new Date(2026, 0, 14, 10, 0).getTime();

const card = (front, body) => `---\n${Object.entries(front).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${body}\n`;
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

const SPEC = `---
title: "Filter search by date"
status: proposed
proposed_by: claude t2
decisions: []
documents: []
---

# Filter search by date

## Problem

Search returns every invoice ever made, and people scroll for the one from last month.

## Outcome

Search takes a from and a to date, and shows only what's between them.

## Scope

- In: two date boxes above the results.
- Out: saved searches.

## Decisions

- Builds on: None.
- Proposes: None.

## Acceptance criteria

1. With a from date, no invoice older than it is listed. (P0)
2. An empty date box filters nothing. (P1)

## Failure cases to check

- The to date is before the from date → the boxes say so, and the list stays.

## Slices

| Slice | What it delivers | Repo | Depends on | Criteria |
|---|---|---|---|---|
| S1 | The filter in the API | api | | 1 |
| S2 | The two boxes | web | S1 | 2 |

## Clarifications

None.

## Open questions

None.
`;

export function demo(now = NOW) {
  const day = (n) => { const d = new Date(now - n * DAY), p = (x) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const at = (hours, text) => ({ text, at: now - hours * HOUR });
  const acme = "~/.herdr/workspaces/acme", blog = "~/.herdr/workspaces/blog";
  const files = {
    [`${acme}/workspace.jsonc`]: `{\n  "name": "Acme",\n  "color": "ansi4",\n  "root": "~/work/acme",\n  "folders": ["api", "web"],\n  "decisions": {},\n}\n`,
    [`${acme}/AGENTS.md`]: "# Acme\n\nRun `npm test` in api before a pull request.\n",
    [`${acme}/BRIEF.md`]: "# Acme\n\nSearch is being built; billing waits for a review.\n",
    [`${acme}/tasks/acm-1.md`]: at(30, card({ id: "ACM-1", title: "Search across invoices", status: "doing", priority: "high", created: day(3), folder: "api", branch: "feat/search", worktree: "~/work/acme/api.wt/search", agent: "claude", terminal: "t1", tab: "tab1" }, "Search by customer, number and amount.\n\n- [x] The query\n- [ ] The index")),
    [`${acme}/tasks/acm-2.md`]: at(50, card({ id: "ACM-2", title: "Send a receipt by email", status: "todo", priority: "medium", created: day(4), folder: "api" }, "After each payment.")),
    [`${acme}/tasks/acm-3.md`]: at(20, card({ id: "ACM-3", title: "Billing totals round to cents", status: "review", priority: "high", created: day(5), folder: "api", branch: "fix/totals", pr: "https://github.com/acme/api/pull/12" }, "Totals were off by a cent.\n\n## To try\n\n- [ ] Open an invoice of 3 × 0.10 and read its total")),
    [`${acme}/tasks/acm-4.md`]: at(90, card({ id: "ACM-4", title: "Dark mode for the dashboard", status: "backlog", priority: "low", created: day(9), folder: "web" }, "Follow the system's.")),
    [`${acme}/tasks/acm-5.md`]: at(60, card({ id: "ACM-5", title: "Set up the repos", status: "done", created: day(20) }, "Both are up.")),
    [`${acme}/specs/filter-search-by-date/spec.md`]: at(5, SPEC),
    [`${acme}/decisions/ADR-0001-amounts-are-kept-in-cents.md`]: at(150, `---\nid: ADR-0001\ntitle: Amounts are kept in cents\nstatus: accepted\naccepted_by: you\naccepted_at: ${day(10)}\nproposed_by: claude t9\nproposed_at: ${day(11)}T09:00:00Z\ncovers: ["api/src/invoices.js"]\n---\n\n# Amounts are kept in cents\n\n## Context\n\nTotals were off by a cent.\n\n## Decision\n\nEvery amount is a whole number of cents.\n\n## Consequences\n\nScreens divide by 100.\n`),
    [`${acme}/notes/${day(1)}-0930-questions-for-the-demo.md`]: at(24, "Questions for the demo\n\n- Which customer do we show?\n- Is the export ready?\n"),
    [`${acme}/notes/${day(6)}-1500-names-for-the-plans.md`]: at(140, "Names for the plans\n\nStarter, Team, Company.\n"),
    [`${acme}/automations/weekly-report.md`]: at(200, card({ description: "What was merged this week", when: "every friday at 16:00", agent: "claude", enabled: "true" }, "List the pull requests merged this week in api and web, one line each.")),
    [`${blog}/workspace.jsonc`]: `{\n  "name": "Blog",\n  "color": "ansi5",\n  "root": "~/work/blog",\n  "folders": ["site"],\n}\n`,
    [`${blog}/AGENTS.md`]: "# Blog\n\nPosts are Markdown files in site/posts.\n",
    [`${blog}/tasks/blo-1.md`]: at(10, card({ id: "BLO-1", title: "Post: what we learned from the launch", status: "doing", created: day(2), folder: "site", agent: "codex", terminal: "t3", tab: "tab3" }, "800 words.")),
    [`${blog}/tasks/blo-2.md`]: at(70, card({ id: "BLO-2", title: "An RSS feed", status: "todo", created: day(7), folder: "site" }, "")),
    [`${blog}/tasks/blo-3.md`]: at(75, card({ id: "BLO-3", title: "Comments", status: "backlog", created: day(8) }, "")),
    [`${blog}/tasks/blo-4.md`]: at(26, card({ id: "BLO-4", title: "A faster front page", status: "review", created: day(6), folder: "site" }, "")),
    [`${blog}/tasks/blo-5.md`]: at(99, card({ id: "BLO-5", title: "Pick a theme", status: "done", created: day(15) }, "")),
    [`${blog}/notes/${day(2)}-1100-ideas-for-posts.md`]: at(47, "Ideas for posts\n\n- A day without meetings\n"),
    "~/.herdr/settings.jsonc": json({ experimental: { specs: true } }),
    "~/.herdr/automations/": null,
    "~/.config/herdr-core/templates/reviewer.md": card({ description: "Reviews a change", command: "claude" }, "Review what you are given and say what you would change."),
    "~/.config/herdr-core/templates/implementer.md": card({ description: "Builds one change", command: "claude" }, "Build the task you are given."),
    // Uncommitted, in web.
    "~/work/acme/web/src/app.js": at(1, "document.title = 'Acme dashboard';\ndocument.body.dataset.theme = 'system';\n"),
    "~/work/acme/web/src/theme.js": at(1, "export const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;\n"),
  };
  const repos = {
    "~/work/acme/api": {
      remote: "https://github.com/acme/api.git",
      commits: [
        { id: "a1", subject: "feat: invoices", days: 20, files: { "README.md": "# api\n\nInvoices and payments.\n", "package.json": '{\n  "name": "api",\n  "scripts": { "test": "node --test" }\n}\n', "src/invoices.js": "export const total = (lines) => lines.reduce((s, l) => s + l.count * l.price, 0);\n", ".gitignore": "node_modules\n" } },
        { id: "a2", after: "a1", subject: "feat: payments", days: 12, files: { "src/payments.js": "export const paid = (x) => x.payments.length > 0;\n" } },
        { id: "s1", after: "a2", subject: "feat: search invoices by customer", days: 2, files: { "src/search.js": "export function search(all, words) {\n  return all.filter((x) => x.customer.includes(words));\n}\n" } },
        { id: "s2", after: "s1", subject: "test: search", days: 1, files: { "test/search.test.js": "// finds a customer by a part of the name\n" } },
        { id: "t1", after: "a2", subject: "fix: totals round to cents", days: 3, files: { "src/invoices.js": "const cents = (n) => Math.round(n * 100) / 100;\nexport const total = (lines) => cents(lines.reduce((s, l) => s + l.count * l.price, 0));\n" } },
        { id: "a3", after: "a2", subject: "docs: how to run it", days: 1.5, files: { "README.md": "# api\n\nInvoices and payments.\n\n    npm test\n" } },
        { id: "a4", after: "a3", subject: "feat: health check", days: 1, author: "Ana", files: { "src/health.js": "export const health = () => ({ ok: true });\n" } },
        { id: "a5", after: "a4", subject: "chore: node 22", days: 0.5, author: "Ana", files: { ".nvmrc": "22\n" } },
      ],
      branches: { main: "a5", "feat/search": "s2", "fix/totals": "t1" },
      remotes: { main: "a5", "fix/totals": "t1" },
      worktrees: { "~/work/acme/api.wt/search": "feat/search", "~/work/acme/api.wt/totals": "fix/totals" },
    },
    "~/work/acme/web": {
      remote: "https://github.com/acme/web.git",
      commits: [{ id: "w1", subject: "feat: the dashboard", days: 15, files: { "README.md": "# web\n", "src/app.js": "document.title = 'Acme';\n" } }],
      branches: { main: "w1" }, remotes: { main: "w1" },
    },
    "~/work/blog/site": {
      remote: "https://github.com/blog/site.git",
      commits: [{ id: "b1", subject: "feat: the site", days: 15, files: { "README.md": "# site\n", "posts/hello.md": "# Hello\n\nThe first post.\n" } }],
      branches: { main: "b1" }, remotes: { main: "b1" },
    },
  };
  // Three spaces (a program each); two agents, of which Blog's waits on the person.
  const claude = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, tile: null, color: "#d97757", shell: false, agent: true };
  const codex = { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: true, tile: null, color: "#d7dae0", shell: false, agent: true };
  const zsh = { key: "shell", name: "zsh", icon: "icons/shell.svg", tint: true, tile: null, color: null, shell: true, agent: false };
  const runs = [
    { n: 1, space: "search", folder: "~/work/acme/api.wt/search", branch: "feat/search", status: "working", app: "claude-code", program: claude, title: "Search across invoices", argv: ["claude"], since: 12 },
    { n: 2, space: "web", folder: "~/work/acme/web", branch: "main", status: null, app: null, program: zsh, title: "zsh", argv: ["zsh"] },
    { n: 3, space: "site", folder: "~/work/blog/site", branch: "main", status: "blocked", app: "codex", program: codex, title: "What we learned from the launch", argv: ["codex"], since: 4 },
  ];
  const ago = (min) => now - (min ?? 60) * 60e3, active = 1;
  const spaces = runs.map((r) => ({ id: `s${r.n}`, index: r.n, name: r.space, named: true, folder: r.folder, machine: null, branch: r.branch, active: r.n === active, status: r.status, tabs: [{ id: `tab${r.n}`, index: 1, name: "1", named: false, active: true, status: r.status, panes: 1, zoomed: false, settled: false, settled_at: null, changed_at: ago(r.since), working_since: r.status === "working" ? ago(r.since) : null }] }));
  const panes = runs.map((r) => ({ pane: `p${r.n}`, terminal: `t${r.n}`, tab: `tab${r.n}`, title: r.title, name: null, cwd: r.folder, branch: r.branch, status: r.status, app: r.app, program: r.program, focused: r.n === active, zoomed: false, movable: false, scroll: null, program_background: null }));
  const agents = runs.filter((r) => r.status).map((r) => ({ address: `t${r.n}`, pane: `p${r.n}`, space: `s${r.n}`, space_name: r.space, tab: `tab${r.n}`, tab_index: 1, tab_name: "1", status: r.status, since: ago(r.since), app: r.app, program: r.program, title: r.title, pane_name: null, seq: r.n, pinned: false, focused: r.n === active }));
  const terminals = runs.map((r) => ({ address: `t${r.n}`, id: `t${r.n}`, state: "live", argv: r.argv, name: null, template: null, parent: null, labels: {}, cwd: r.folder, title: r.title, status: r.status, app: r.app, report: r.status ? { app: r.app, status: r.status } : null, program: r.program, pid: 5000 + r.n, selection: null, created_at: ago(180), screen: `${r.title}\n` }));
  const focused = { space: "s1", tab: "tab1", pane: "p1", terminal: "t1", shown: null, agent: "t1", cwd: "~/work/acme/api.wt/search", selection: null };
  const github = {
    user: "sam",
    repos: {
      "acme/api": { prs: [{ number: 12, title: "fix: totals round to cents", url: "https://github.com/acme/api/pull/12", headRefName: "fix/totals", headRefOid: "", author: { login: "sam" }, reviewDecision: "", statusCheckRollup: [], reviews: [], comments: [], updatedAt: new Date(now - 20 * HOUR).toISOString() }] },
      "acme/web": { prs: [] }, "blog/site": { prs: [] },
    },
  };
  // The agents' own programs aren't signed in here, and there's no Mac to ask.
  const programs = { osascript: { code: 1 }, "herdr-ws-window.sh": { code: 1 }, "herdr-ws-icon": { code: 1, stderr: "not on this computer" }, "herdr-ws-notify": { code: 1 }, claude: { code: 1, stderr: "Not logged in" }, codex: { code: 1, stderr: "Not logged in" }, agy: { code: 1, stderr: "Not logged in" } };
  return { now, workspace: "acme", programs, files, repos, spaces, panes, agents, terminals, focused, github };
}
// A computer with Herdr on it and nothing in it yet.
export const empty = (now = NOW) => ({ now, files: { "~/.herdr/workspaces/": null, "~/.config/herdr-core/templates/": null }, repos: {}, spaces: [], panes: [], agents: [], terminals: [], focused: null, github: null });
