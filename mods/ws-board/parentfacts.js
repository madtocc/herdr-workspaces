// Slice cards and the card they came from: a card with `parent: <id>` (spec cards writes it) is one
// of that card's slices. When every slice card of a parent is in the board's last column, the parent
// moves to the finish column (Review), once: you close it. prs.js runs this after reading the cards.
// No imports: the board (ws-board) and the tests use it too.
//
// A group card (the board's Build together… makes one for loose cards) is a parent the same way, and only
// the words differ ("3 cards" where a spec's parent says "3 slices"). A parent is a spec's when one card
// under it is a slice card, else a group: a spec's parent keeps that with a card the spec doesn't name or
// one whose spec: line went, and a group keeps it when one of its cards is shaped into a spec later.

// A slice card: what Create slice cards writes, `spec:` and `slice:` both. A card shaped into a spec gets
// `spec:` and no `slice:`.
export const isSliceCard = (c) => Boolean(String(c?.spec ?? "").trim() && String(c?.slice ?? "").trim());
// Whether a parent's cards are a group rather than a spec's slices: none of them is a slice card.
export const isGroup = (kids) => (kids ?? []).length > 0 && !(kids ?? []).some(isSliceCard);
// What a parent's cards are called: "slice"/"slices", or "card"/"cards" for a group.
export const kidsNoun = (kids, n) => (isGroup(kids) ? (n === 1 ? "card" : "cards") : (n === 1 ? "slice" : "slices"));

// cards: [{ id, file, status, parent, spec, slice, rows }] of one workspace (rows: a spec card's Slices table, parentMoves). Returns parent id -> { kids, done }.
export function slicesOf(cards) {
  const out = new Map();
  for (const c of cards ?? []) {
    const p = String(c?.parent ?? "").trim();
    if (!p || p.toLowerCase() === String(c.id ?? "").toLowerCase()) continue;
    const k = p.toLowerCase();
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(c);
  }
  return out;
}

// One line for a parent card: "4 slices · 1 in review · 1 done": the count, then how many are in
// the finish column (Review) and each column after it; the columns before it go unnamed. A slice
// in a column the board doesn't have counts only in the total.
export function slicesLine(kids, columns, finish = null) {
  const n = kids.length;
  const order = [...(columns ?? [])].map((c) => String(c).toLowerCase());
  const last = order[order.length - 1];
  const from = Math.max(0, order.indexOf(String(finish ?? "").toLowerCase()));
  const named = finish != null && order.includes(String(finish).toLowerCase()) ? order.slice(from) : order.slice(-2);
  const parts = [`${n} ${kidsNoun(kids, n)}`];
  for (const c of named) {
    const k = kids.filter((x) => String(x.status ?? "").toLowerCase() === c).length;
    if (k) parts.push(`${k} ${c === last ? "done" : `in ${c}`}`);
  }
  return parts.join(" · ");
}

// What to move: [{ parent (its card), to }] for parents whose slices are all in the last column,
// that are in a column before the finish one and weren't moved for these slices before.
// state: { [parent file]: the slice ids it was moved for, joined } (kept by the caller).
// Returns { moves, state } with the state brought up to date (a parent whose slices aren't all
// done any more is forgotten, so finishing again moves it again).
export function parentMoves(cards, { columns, finish }, state = {}) {
  const cols = (columns ?? []).map((c) => String(c).toLowerCase());
  const last = cols[cols.length - 1];
  const to = String(finish ?? last).toLowerCase();
  const byId = new Map((cards ?? []).map((c) => [String(c.id ?? "").toLowerCase(), c]));
  const next = {};
  const moves = [];
  for (const [pid, kids] of slicesOf(cards)) {
    const parent = byId.get(pid);
    // A spec card (spec: and a ## Slices table's rows): its slices are its rows, which spec done and the merge
    // follow; cards that still name it in parent: (slice cards from before) don't move it.
    if (!parent || !kids.length || (Array.isArray(parent.rows) && parent.rows.length && String(parent.spec ?? "").trim())) continue;
    const allDone = kids.every((k) => String(k.status ?? "").toLowerCase() === last);
    if (!allDone) continue;
    const sig = kids.map((k) => String(k.id)).sort().join(",");
    next[parent.file] = sig;
    if (state[parent.file] === sig) continue;
    // Never backwards (a parent in Review or a column after it stays), and never into the last
    // column: closing it is yours (a board with no Review gets no move).
    const st = String(parent.status ?? "").toLowerCase();
    if (to === last || !cols.includes(to)) continue;
    if (cols.includes(st) && cols.indexOf(st) >= cols.indexOf(to)) continue;
    moves.push({ parent, to, kids: kids.length, group: isGroup(kids) });
  }
  return { moves, state: next };
}
