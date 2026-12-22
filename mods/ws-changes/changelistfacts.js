// How many changed files Changes' list draws at most in one render, and which (longlistfacts.js has the rule).
// scripts/check-long-lists.mjs counts what filesDraw gives for 200 changed files against the ceiling below. No imports
// but the rule, so node can test it.
import { listsLayout, drawnOf, earlierLine } from "./longlistfacts.js";

// Rows the list draws at most. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole render(), its window at
// normal priority): 30 of 200 changed files and 30 of 200 worktrees in the rail beside them drew in 1-2 ms together.
export const CHANGES_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const CHANGES_TIMED = 30;

// The changed files as the rule's one list: files [{ path, … }] (git's order, at most the first 1,000 read); paged:
// { key: "files", end } or null; pin: the open file's path, drawn even past the window. Returns [{ key, items, w, rows }].
export function filesDraw(files, { paged = null, pin = null } = {}) {
  const secs = [{ key: "files", items: Array.isArray(files) ? files : [] }];
  return listsLayout(secs, CHANGES_CEILING, { paged, pin, idOf: (f) => f?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// The checkouts' rail (or the narrow picker): worktree rows it draws at most, across its repos. Each repo's own row
// draws whole beside them: the scan stops at 40 repos (repos.js MAX_REPOS). Timed with the files, in one
// render (above).
export const RAIL_CEILING = 30;

// The rail's repos as the rule's lists, one per repo, its worktrees the rows: groups [{ id, worktrees }] (repos.js
// filterGroups); paged: { key: a repo's id, end } or null; searching: the filter holds text (nothing pages); pin: the
// path of the checkout shown, drawn even past its repo's window. Returns the groups with items (every worktree), w
// and rows (the worktrees to draw).
export function railDraw(groups, { paged = null, searching = false, pin = null } = {}) {
  const secs = (groups ?? []).map((g) => ({ ...g, key: g?.id, items: Array.isArray(g?.worktrees) ? g.worktrees : [] }));
  return listsLayout(secs, RAIL_CEILING, { paged, searching, pin, idOf: (w) => w?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a filesDraw() or railDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);

// The place of a drawn file among the list's children ("Show 20 earlier" first when it shows), for scroll_to_item; -1
// when it isn't drawn.
export function childAt(d, path) {
  const [s] = d ?? [];
  if (!s) return -1;
  const i = s.rows.findIndex((f) => f?.path === path);
  return i < 0 ? -1 : i + (earlierLine(s.w) ? 1 : 0);
}
