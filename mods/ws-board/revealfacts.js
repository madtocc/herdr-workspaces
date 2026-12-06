// Revealing one card on the board (Specs' Open on board, its toast): the board is shown, the search emptied when it
// would hide the card, its column or list section opened, the card scrolled into view and its border lit for a moment,
// with no dialog over it. The ask is shared "workspaces.board.open" with mode "reveal" (ws-switcher's
// "show/board/<workspace>/<card>/reveal"); without the mode it still opens the card's dialog (a pull request's toast,
// the bell). No imports, so node can test it.

// How long the card's border stays lit.
export const REVEAL_MS = 2500;
// How long a reveal waits for a card that isn't read yet (Add to board made it a moment ago).
export const REVEAL_WAIT_MS = 4000;

export const isReveal = (ask) => ask?.mode === "reveal";

// What the board does with an ask it took, for a card it has (found) or not: "dialog" (the card's dialog), "reveal",
// "wait" (a reveal whose card isn't read yet, still young: looked at again on the next beat, not taken) or "none".
export function askStep(ask, found, now = Date.now()) {
  if (!isReveal(ask)) return found ? "dialog" : "none";
  if (found) return "reveal";
  const d = now - Number(ask?.at ?? 0);
  return d >= 0 && d < REVEAL_WAIT_MS ? "wait" : "none";
}

// Whether the card's border is lit now. rv: { id, at } as the board keeps it. A clock set back never keeps it lit.
export function revealLit(rv, id, now = Date.now()) {
  if (!rv?.id || rv.id !== id) return false;
  const d = now - Number(rv.at ?? 0);
  return d >= 0 && d < REVEAL_MS;
}

// The card to show and light: the card itself when the board draws it (shown: boardCards' list), else the GROUP card
// whose fold holds it (nested: slicefacts.js sliceView's map of a card's file to its group's id), else null.
export function revealTarget(task, shown, nested) {
  const list = Array.isArray(shown) ? shown : [];
  if (!task) return null;
  const own = list.find((x) => x.id === task.id);
  if (own) return own;
  const g = nested?.get?.(String(task.file ?? ""));
  return g ? list.find((x) => String(x.id).toLowerCase() === String(g).toLowerCase()) ?? null : null;
}

// The card's place among a scroll area's direct children (the board view's column list: its cards, in order),
// or -1.
export const cardIndex = (ids, id) => (Array.isArray(ids) ? ids.indexOf(id) : -1);

// The list view's row index of a card: each column is its header, then its rows unless folded. sections:
// [{ col, ids, shut }] in the board's order. -1 when the card isn't drawn.
export function listIndex(sections, id) {
  let i = 0;
  for (const s of Array.isArray(sections) ? sections : []) {
    i += 1; // the section's header
    if (s.shut) continue;
    const at = (s.ids ?? []).indexOf(id);
    if (at >= 0) return i + at;
    i += (s.ids ?? []).length;
  }
  return -1;
}

// What must change for the card to show: { clearSearch, unfoldLast, showAll, openSection }.
// matches: whether the search (if any) keeps the card; view: "board" | "list"; last: whether its column is the last;
// lastFolded: the board view's last column folded to a strip; folded: the list's folded sections (a Set or null:
// null is the last column folded, as the list starts); beyondLimit: the card is past the last column's first cards.
export function revealNeeds({ matches = true, view = "board", col, last = false, lastFolded = false, folded = null, beyondLimit = false } = {}) {
  const shut = folded ? folded.has(col) : last;
  return {
    clearSearch: !matches,
    unfoldLast: view === "board" && last && Boolean(lastFolded),
    showAll: view === "board" && last && Boolean(beyondLimit),
    openSection: view === "list" && shut,
  };
}
