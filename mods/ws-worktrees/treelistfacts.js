// How many worktrees the Worktrees screen draws at most in one render, and which (longlistfacts.js has the rule). Its
// repos share the ceiling below, each repo's own row (and its scripts panel) drawn beside them; scripts/check-long-lists.mjs
// counts what treesDraw gives for 200 worktrees against it. No imports but the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Worktree rows the screen draws at most, across its repos. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole
// render(), its window at normal priority): 30 of 200 drew in 3-5 ms in every one of 317 renders, while
// their statuses and sizes were read included. With 200 workspaces as well, 18-20 ms: each row reads every workspace's
// definition for its folder's name (main.js where()).
export const TREES_CEILING = 30;
// How many rows of this screen were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const TREES_TIMED = 30;

// The repos as the rule's lists: repos [{ main, rows }] (rows: the repo's worktrees the filter shows); paged: { key: a
// repo's main path, end } or null. Returns the repos with items (every row shown), w and rows (the rows to draw).
export function treesDraw(repos, { paged = null } = {}) {
  const secs = (repos ?? []).map((r) => ({ ...r, key: r?.main, items: Array.isArray(r?.rows) ? r.rows : [] }));
  return listsLayout(secs, TREES_CEILING, { paged, idOf: (x) => x?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a treesDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
