// How many rows the switcher (a click on the workspace's name) draws at most in one render, and which (longlistfacts.js
// has the rule). Its rows under Active (the groups' headers and workspaces, Hidden, Scratch) are one list, and so are
// a typed filter's matches; scripts/check-long-lists.mjs counts what switcherDraw gives for 200 workspaces against the
// ceiling below. Active itself (the workspaces with a live agent, the shown one, those left lately) draws whole. No
// imports but the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the list draws at most. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole render(), its window at
// normal priority): 30 of 200 workspaces drew in 2-3 ms.
export const SWITCHER_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const SWITCHER_TIMED = 30;

// The rows as the rule's one list: rows [{ key, … }] (main.js rowsOf, or filterfacts.js filterRows); paged: { key:
// "rows", end } or null; searching: the filter holds text (nothing pages; "narrow the search"); pin: the lit row's key
// (the keyboard's), drawn even past the window. Returns [{ key, items, w, rows }].
export function switcherDraw(rows, { paged = null, searching = false, pin = null } = {}) {
  const secs = [{ key: "rows", items: Array.isArray(rows) ? rows : [] }];
  return listsLayout(secs, SWITCHER_CEILING, { paged, searching, pin, idOf: (r) => r?.key }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a switcherDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
