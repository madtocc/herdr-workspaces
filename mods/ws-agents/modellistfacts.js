// How many rows a model box ("Other model…") draws at most in one render, and which (longlistfacts.js has the rule).
// The + menu's start dialog, Agent presets, Automations and the Agents list's Hand off each draw their box's rows
// (knobs.js typeahead) by modelsDraw: the same file is in all four (scripts/copies.txt).
// scripts/check-long-lists.mjs counts what it gives for 200 models. No imports but the rule, so node can test it.
import { windowOf, drawnOf, moreLine } from "./longlistfacts.js";

// Rows a box draws at most, and the highlighted one always. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole
// render(), its window at normal priority): 30 of 200 matches drew in 2-3 ms, 4 at most, in the + menu's dialog; in Agent
// presets, with 30 presets beside them, in 3 ms, 4 at most. Automations and Hand off draw the same row as Agent presets.
export const MODELS_CEILING = 30;
// How many rows of it were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const MODELS_TIMED = 30;

// rows: the box's rows in order (providers, models, or the one row for a name used as typed); hi: the highlighted
// row's place among all of them (↑ ↓ walk every one); typed: what's in the box. Returns { rows: [{ r, i }] (i: its
// place among all of them), hi (kept inside the list), at (which of the drawn rows it is: what to scroll to), w, more }.
// more: the line under them, "124 more · narrow the search" ("type to search" while nothing is typed), or null.
export function modelsDraw(rows, hi = 0, typed = "") {
  const all = Array.isArray(rows) ? rows : [];
  const on = Math.max(0, Math.min(all.length - 1, Math.floor(Number(hi) || 0)));
  const w = windowOf("models", all.length, MODELS_CEILING, null, on);
  const drawn = drawnOf(all.map((r, i) => ({ r, i })), w);
  const more = moreLine(w, true);
  return { rows: drawn, hi: on, at: Math.max(0, drawn.findIndex((x) => x.i === on)), w,
    more: more ? `${more.count} \u00b7 ${String(typed ?? "").trim() ? more.note : "type to search"}` : null };
}
