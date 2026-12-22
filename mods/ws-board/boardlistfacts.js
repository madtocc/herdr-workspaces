// How many cards and rows the board draws at most in one render, and which (longlistfacts.js has the rule). Its Board and
// List views and both GitHub views lay their columns or sections out here, and scripts/check-long-lists.mjs counts
// what these give for 200 cards against the ceilings below. No imports but the rule, so node can test it.
import { listsLayout, layout, drawnOf } from "./longlistfacts.js";

// The Tasks side's Board view: cards drawn at most, across all columns. A card with a live agent, a pull request and
// its chips costs about 1 ms in Herdr's QuickJS (a board of 66 such cards stopped at about card 45, 2026-12-17), so
// 30 of them take about 30 ms. Timed again in the sandbox on 2026-12-21 (Herdr 0.1.21, plain cards with no agent):
// 30 cards drew in 6-8 ms, 60 in 11-14 ms, 100 in 18-19 ms.
export const BOARD_CEILING = 30;
// The Tasks side's List view: rows drawn at most, across all sections (a row draws what a card does, on one line).
// Sandbox, 2026-12-21, plain rows: 30 drew in 4-8 ms, 60 in 12-13 ms, 100 in 19-24 ms; held to the cards' 30.
export const LIST_CEILING = 30;
// The GitHub view, as a board and as a list: items drawn at most. An item has no agent area, so it costs less than a
// card; not timed (the sandbox has no GitHub sign-in), so held to the cards' 30.
export const GITHUB_CEILING = 30;

// How many rows of each were really timed, which scripts/check-long-lists.mjs holds the ceiling to (it fails when a ceiling is
// over it). A real card with an agent, a pull request and its chips costs about 1 ms (see BOARD_CEILING), so plain cards'
// 100 in 18-19 ms don't count: the figure is 30, the real-card one. Raise it only with a timing of real cards.
export const BOARD_TIMED = 30;
export const LIST_TIMED = 30;
export const GITHUB_TIMED = null; // not timed (see GITHUB_CEILING)

const CEILINGS = { board: BOARD_CEILING, list: LIST_CEILING, github: GITHUB_CEILING };
const TIMED = { board: BOARD_TIMED, list: LIST_TIMED, github: GITHUB_TIMED };
export const ceilingOf = (view) => CEILINGS[view] ?? BOARD_CEILING;
export const timedOf = (view) => (view in TIMED ? TIMED[view] : BOARD_TIMED);

// An unfolded GROUP or spec card's slice rows, all folds together: at most this many in one render, taken out of the
// view's ceiling (a slim row costs less than a card; counted as one all the same). Each fold past its share ends
// with its own "N more · Show N more".
export const FOLD_ROWS = 10;

// The Tasks side's columns as sections: the cards of each column, in the board's order. columnOf: a card's column;
// shutOf: whether a column draws none of its cards (the Board view's folded last column, the List's folded sections).
export function sectionsOf(columns, cards, columnOf, shutOf = () => false) {
  return (columns ?? []).map((key) => ({ key, items: (cards ?? []).filter((x) => columnOf(x) === key), shut: Boolean(shutOf(key)) }));
}

// What a view draws, the one place main.js and scripts/check-long-lists.mjs get it from. view: "board" | "list" |
// "github"; sections: [{ key, items, shut }] in the board's order; paged: { key, end } or null; searching: a search is
// typed; pin: the id of the card always drawn; idOf reads a card's or item's id; foldsOf(card): how many slice rows
// its fold would draw (0 when folded or none); foldPaged: { key: card id, end } or null, for the folds' own paging.
// Returns { sections: [{ key, items, shut, w, rows }] (rows: the cards to draw, in order), folds: Map card id -> w }.
// The cards and fold rows together stay within the view's ceiling (plus the pin): the folds' rows (FOLD_ROWS at most)
// are taken out of what the cards get.
export function boardDraw(view, sections, { paged = null, searching = false, pin = null, idOf = (x) => x?.id, foldsOf = () => 0, foldPaged = null } = {}) {
  const secs = sections ?? [];
  const ceiling = ceilingOf(view);
  const draw = (cap) => listsLayout(secs, cap, { paged, searching, pin, idOf }).map((w, i) => ({ ...secs[i], w, rows: secs[i]?.shut ? [] : drawnOf(secs[i]?.items, w) }));
  const unfolded = (drawn) => drawn.flatMap((s) => s.rows.map((x) => ({ key: idOf(x), total: Math.max(0, Number(foldsOf(x)) || 0) }))).filter((f) => f.total > 0);
  // First as if no fold were open; then the folds' rows come out of the cards' share.
  const want = unfolded(draw(ceiling)).reduce((a, f) => a + f.total, 0);
  const room = Math.min(FOLD_ROWS, want, ceiling);
  const out = room ? draw(ceiling - room) : draw(ceiling);
  const folds = new Map();
  const fl = unfolded(out);
  layout(fl, room, foldPaged).forEach((w, i) => folds.set(fl[i].key, w));
  return { sections: out, folds };
}

// How many cards and fold rows a boardDraw() result draws (the check's count).
export const drawnRows = (d) => (d?.sections ?? []).reduce((a, s) => a + s.rows.length, 0) + [...(d?.folds?.values() ?? [])].reduce((a, w) => a + (w.to - w.from), 0);

// The one card drawn even past its column's drawn cards. why: "reveal" (Open on board), "add" (a card just added),
// "move" (this board's own drop or dialog) or "seen" (a column change the board read, an agent's or another
// window's). A "seen" one doesn't take the place of another kind for PIN_HOLD_MS, so a card Open on board showed stays
// drawn while something else moves. cur: { id, why, at } or null.
export const PIN_HOLD_MS = 30000;
export function nextPin(cur, id, why, now = Date.now()) {
  if (why !== "seen" || !cur || cur.why === "seen") return { id, why, at: now };
  const d = now - Number(cur.at ?? 0);
  return d >= 0 && d < PIN_HOLD_MS ? cur : { id, why, at: now };
}
