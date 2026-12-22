// How many rows Needs you draws at most in one render, and which (longlistfacts.js has the rule). Its six sections
// (Blocked, From always-on agents, Checks & scripts to allow, Specs, Cards in Review, Pull requests) lay out here, under
// This workspace and under Everywhere alike, and scripts/check-long-lists.mjs counts what inboxDraw gives for 200 rows in
// each against the ceiling below. No imports but the rule, so node can test it.
import { listsLayout, layout, drawnOf } from "./longlistfacts.js";

// Rows Needs you draws at most, across all its sections, the steps of the Review cards' To try lists included (see
// TRY_ROWS). 100, as many as INBOX_TIMED: its rows are cards with no agent area, a few lines each, and 100 of them
// drew in 6-8 ms (the board's 30 is for cards with an agent, about 1 ms each).
export const INBOX_CEILING = 100;
// How many rows of this screen were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
// Sandbox, 2026-12-22, Herdr 0.1.21, the whole render(), its window at normal priority: 40 of 200 cards in Review with
// 60 To try steps drew in 5-8 ms, and 100 Allow rows (a check nobody allowed) in 7-8 ms. A row opened in place wasn't
// timed.
export const INBOX_TIMED = 100;

// A Review card's To try steps, all the drawn cards' together: at most this many step rows in one render, taken out of
// the ceiling (a step is a quiet 24px line with a box), as the board takes its folds' rows (boardlistfacts.js FOLD_ROWS).
// 60: a few cards' ordinary checklists (3 cards of 5 steps, 6 of 10) draw whole. Each card past its share ends its steps
// with its own "N more · Show N more".
export const TRY_ROWS = 60;

// The screen's sections as lists: sections [{ key, items }] in the screen's order (inboxfacts.js SECTIONS); paged: { key,
// end } or null (the section "Show 20 more" or "Show 20 earlier" was last pressed on); pin: the key of the row always
// drawn, even past its section's window (the one opened in place with its panel); stepsOf(row): how many To try steps the
// row has (0 for a row that has none); stepPaged: { key: a card's key, end } or null, for the steps' own paging.
// Returns { sections: [{ key, items, w, rows }] (w: longlistfacts.js windowOf's window, rows: the rows to draw in order),
// steps: Map card key -> the window of its steps }. The rows and the steps together stay within the ceiling (plus the pin).
export function inboxDraw(sections, { paged = null, pin = null, stepsOf = () => 0, stepPaged = null } = {}) {
  const secs = sections ?? [];
  const draw = (cap) => listsLayout(secs, cap, { paged, pin, idOf: (x) => x?.key }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i]?.items, w) }));
  const cards = (drawn) => drawn.flatMap((s) => s.rows.map((x) => ({ key: x?.key, total: Math.max(0, Math.floor(Number(stepsOf(x)) || 0)) }))).filter((c) => c.total > 0);
  // First as if no steps were drawn; then the steps' rows come out of the rows' share.
  const want = cards(draw(INBOX_CEILING)).reduce((a, c) => a + c.total, 0);
  const room = Math.min(TRY_ROWS, want, INBOX_CEILING);
  const sectionsOut = draw(INBOX_CEILING - room);
  const steps = new Map();
  const cs = cards(sectionsOut);
  layout(cs, room, stepPaged).forEach((w, i) => steps.set(cs[i].key, w));
  return { sections: sectionsOut, steps };
}

// How many rows and steps an inboxDraw() result draws (the check's count).
export const drawnRows = (d) => (d?.sections ?? []).reduce((a, s) => a + s.rows.length, 0) + [...(d?.steps?.values() ?? [])].reduce((a, w) => a + (w.to - w.from), 0);
