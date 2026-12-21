// How many rows Specs draws at most in one render, and which (longlistfacts.js has the rule). The four tabs
// (Decisions, Specs, Docs, Maps) draw their groups here, and scripts/check-long-lists.mjs counts what specsDraw gives
// for 200 rows in a group against the ceiling below. No imports but the rule, so node can test it.
import { rooms, windowOf, drawnOf, layout } from "./longlistfacts.js";

// Rows a tab draws at most, across all its groups. A row is one line of text and a dot, so it costs less than a board
// card (30 plain cards drew in 6-8 ms in the sandbox on 2026-12-21, Herdr 0.1.21; 100 in 18-19 ms), and the ceiling is held
// to the board's 30. NOT timed on Specs itself yet: the sandbox window wouldn't show the Specs screen on 2026-12-21,
// so put the figure for 200 rows in one group of each tab here once it's measured.
export const SPECS_CEILING = 30;
// How many Specs rows were really timed: null, untimed (see above). scripts/check-long-lists.mjs says so and holds an untimed
// ceiling to the board's real-card 30; put the count here once it's measured, and the check holds the ceiling to it.
export const SPECS_TIMED = null;
// The selected item's own lists that grow (a decision's "Checked in reviews" and "Not reviewed yet", a map's
// "Components") are drawn in the same render as the list: together they draw at most this many rows, taken out of the
// ceiling, as the board takes its folds' rows (boardlistfacts.js FOLD_ROWS). Each one past its share ends with its own
// "N more · Show N more".
export const DETAIL_ROWS = 10;

// A group longer than LONG draws its first FIRST rows and "N more · Show 20 more" under them; a shorter one draws all.
export const LONG = 8;
export const FIRST = 5;

// A group's rows at first (before anything is pressed): all of a short group, the first FIRST of a long one; with a
// search typed every matching row counts, up to what the rule gives a list.
const firstRows = (n, searching) => (searching || n <= LONG ? n : Math.min(n, FIRST));

// What the selected item's lists draw. lists: [{ key, total }] (the lists that grow, in the order drawn; an empty one
// draws nothing); paged: { key, end } or null. Returns { room, windows: Map key -> window }: room is the rows taken out of
// the tab's ceiling (0 with no long list), windows the lists' own (longlistfacts.js windowOf).
export function detailDraw(lists, { paged = null } = {}) {
  const ls = (lists ?? []).filter((l) => Number(l?.total) > 0);
  const room = Math.min(DETAIL_ROWS, SPECS_CEILING, ls.reduce((a, l) => a + Math.floor(Number(l.total)), 0));
  const windows = new Map();
  layout(ls, room, paged).forEach((w, i) => windows.set(ls[i].key, w));
  return { room, windows };
}

// What a tab draws, the one place main.js and scripts/check-long-lists.mjs get it from. groups: [{ key, title, total,
// rows }] as viewfacts.js groupItems / groupsOf give them (rows: every row that matches the filter, in order); paged:
// { key, end } or null (the group "Show 20 more" or "Show 20 earlier" was last pressed on); q: the filter typed (with
// one, nothing pages and a cut group says "narrow the search"); ceiling: SPECS_CEILING less the detail's room; sel: the
// key of the selected row, always drawn even past its group's window; keyOf reads a row's key. Returns the groups with
// `rows` the rows to draw, `w` the group's window (longlistfacts.js windowOf) and `searching`.
export function specsDraw(groups, { paged = null, q = "", ceiling = SPECS_CEILING, sel = null, keyOf = (x) => x?.id } = {}) {
  const gs = groups ?? [];
  const searching = String(q ?? "").trim() !== "";
  const pg = searching ? null : paged;
  // The rule shares the ceiling out between lists that want rows: a list not pressed wants only its first rows.
  const lists = gs.map((g) => ({ key: g.key, total: pg && pg.key === g.key ? g.rows.length : firstRows(g.rows.length, searching) }));
  const r = rooms(lists, ceiling, pg);
  let pinned = false;
  return gs.map((g, i) => {
    // The room the group would have if it were the one pressed: it wants all its rows then, the others their first.
    const most = rooms(lists.map((l, j) => (j === i ? { ...l, total: g.rows.length } : l)), ceiling, { key: g.key, end: Infinity })[i];
    const at = !pinned && sel != null ? g.rows.findIndex((x) => keyOf(x) === sel) : -1;
    const w = windowOf(g.key, g.rows.length, r[i], pg && pg.key === g.key ? pg.end : null, at, most);
    if (w.pin >= 0) pinned = true;
    return { ...g, w, rows: drawnOf(g.rows, w), searching };
  });
}

// How many rows a specsDraw() result draws (the check's count).
export const drawnRows = (groups) => (groups ?? []).reduce((a, g) => a + g.rows.length, 0);
