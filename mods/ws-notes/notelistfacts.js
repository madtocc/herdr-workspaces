// How many notes the Notes list draws at most in one render, and which (longlistfacts.js has the rule).
// scripts/check-long-lists.mjs counts what notesDraw gives for 200 notes against the ceiling below. No imports but the
// rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the list draws at most. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole render(), its window at
// normal priority): 30 of 200 notes drew in 1-3 ms.
export const NOTES_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const NOTES_TIMED = 30;

// The list as the rule's one list: notes, newest edited first; paged: { key: "notes", end } or null ("Show 20 more" or
// "Show 20 earlier" last pressed); searching: a search is typed (nothing pages; the line says "narrow the search");
// pin: the open note's file name, drawn even past the window. Returns [{ key, items, w, rows }] (w: longlistfacts.js
// windowOf's window, rows: the notes to draw in order).
export function notesDraw(notes, { paged = null, searching = false, pin = null } = {}) {
  const secs = [{ key: "notes", items: Array.isArray(notes) ? notes : [] }];
  return listsLayout(secs, NOTES_CEILING, { paged, searching, pin, idOf: (n) => n?.name }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a notesDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
