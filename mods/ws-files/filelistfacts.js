// How many rows Files' tree and its filter's flat list draw at most in one render, and which (longlistfacts.js has the
// rule). scripts/check-long-lists.mjs counts what treeDraw and foundDraw give for 200 rows against the ceilings below.
// No imports but the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the tree draws at most (its open folders' rows included: the tree is one list, depth first). Timed in the
// sandbox on 2026-12-22 (Herdr 0.1.21, the whole render(), its window at normal priority): 30 of 200 files drew in 5-7
// ms.
export const TREE_CEILING = 30;
// Rows the filter's flat list draws at most, of the matches read (FOUND_MAX). Timed the same
// way: 30 of about 200 matches drew in 1-4 ms.
export const FOUND_CEILING = 30;
// How many rows of each were really timed (scripts/check-long-lists.mjs fails when a ceiling is over it).
export const TREE_TIMED = 30;
export const FOUND_TIMED = 30;

// The tree's rows as the rule's one list: rows [{ path, depth, … }] (filesfacts.js filterEntries); paged: { key: "tree",
// end } or null; searching: the filter holds text (nothing pages; "narrow the search"); pin: the path always drawn
// (treePin's). Returns [{ key, items, w, rows }].
export function treeDraw(rows, { paged = null, searching = false, pin = null } = {}) {
  const secs = [{ key: "tree", items: Array.isArray(rows) ? rows : [] }];
  return listsLayout(secs, TREE_CEILING, { paged, searching, pin, idOf: (r) => r?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// The tree row always drawn: the first of these that's a row now. reveal: the path about to be scrolled to (a file opened
// from elsewhere, Reveal in tree, a new file or folder); editing: the row whose name is being typed, or the folder a new
// one goes in; asked: the row last revealed, or the file last opened, kept until the person moves in the tree (so it
// doesn't go once it was scrolled to); cursor: the row last clicked or walked to; file: the open file.
export function treePin(rows, { reveal = null, editing = null, asked = null, cursor = null, file = null } = {}) {
  const has = new Set((Array.isArray(rows) ? rows : []).map((r) => r?.path));
  return [reveal, editing, asked, cursor, file].find((p) => p != null && has.has(p)) ?? null;
}

// The flat list of matches: a search is always typed there, so it draws its first FOUND_CEILING and "N more · narrow
// the search"; pin: the selected match's path (↑ ↓ walk every match).
export function foundDraw(rows, { pin = null } = {}) {
  const secs = [{ key: "found", items: Array.isArray(rows) ? rows : [] }];
  return listsLayout(secs, FOUND_CEILING, { searching: true, pin, idOf: (r) => r?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a treeDraw() or foundDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
