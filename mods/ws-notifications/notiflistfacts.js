// How many rows the bell draws at most in one render, and which (longlistfacts.js has the rule). Its Needs you and
// Updates sections lay out here, and scripts/check-long-lists.mjs counts what bellDraw gives for 200 rows in each
// against the ceiling below. No imports but the rule, so node can test it.
import { listsLayout, drawnOf, moreLine, earlierLine } from "./longlistfacts.js";

// Rows the bell draws at most, across Needs you and Updates. A row is a title, a time, a detail, a place line and a
// quiet ×, lighter than a board card (which has an agent area). Timed in the sandbox on 2026-12-21 (Herdr 0.1.21),
// render() with 200 Needs you rows and 400 updates in the list (a sandbox-only patch fed the Needs you rows; the
// whole render, building the list included): 30 rows drew in 3-5 ms, 100 in 6-12 ms, 200 in 11-14 ms. Held to the
// board's 30 (scripts/check-long-lists.mjs counts it).
export const BELL_CEILING = 30;
// How many bell rows were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it): the 100 above, in
// 6-12 ms; the 200 (11-14 ms) isn't counted, since a row with a button or an open panel costs more than the plain ones timed.
export const BELL_TIMED = 100;
// The height of the line under a cut section ("180 more · Show 20 more") and of "Show 20 earlier" above one, so the
// popup's height can add them up.
export const MORE_H = 24;

// The bell's two sections as lists: sections [{ key: "needs" | "updates", items }]; paged: { key, end } or null (the
// section "Show 20 more" or "Show 20 earlier" was last pressed on); pin: the id of the row always drawn, even past its
// section's window (the row the keyboard is on, or the one opened in place with its panel). Returns the sections with
// `w` (longlistfacts.js windowOf's window) and `rows`, the rows to draw in order.
export function bellDraw(sections, { paged = null, pin = null } = {}) {
  const secs = sections ?? [];
  return listsLayout(secs, BELL_CEILING, { paged, pin }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i]?.items, w) }));
}

// How many rows a bellDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);

// The place of a drawn row among the list's children, for scroll_to_item (each non-empty section's header, its "Show 20
// earlier" and "N more" lines count); -1 when the row isn't drawn. d: a bellDraw() result.
export function childAt(d, id) {
  let at = 0;
  for (const s of d ?? []) {
    if (!s.items.length) continue;
    at++;
    if (earlierLine(s.w)) at++;
    for (const r of s.rows) { if (r.id === id) return at; at++; }
    if (moreLine(s.w)) at++;
  }
  return -1;
}
