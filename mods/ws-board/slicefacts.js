// slicefacts.js: how the board draws slice cards and the card they came from (Specs, option A),
// as rules `node` can test (main.js draws).
//
// - A card with `parent: <id>` (herdr-ws-spec spec cards writes it) is a slice of that card.
// - A parent card (one that cards on the board name) shows one quiet line, slicesLine's
//   "4 slices · 1 in review · 1 done", with a fold chevron; unfolded, a slim row per slice:
//   its id, its title and the column it's in. It has no Start, Worktree or Start with…: its work is
//   its slices.
// - A slice card whose parent is on the board says "Slice of ACM-7" under its title. Slice cards
//   stay in their own columns.
// - A group card (loose cards built together, parentfacts.js isGroup) is drawn the same way, in its own
//   words: "3 cards · 1 in review", and "Part of ACM-41" under each card under it.
//
// parentfacts.js here is a byte-for-byte copy of ws-switcher's (a mod can't import from another
// mod's folder); change both together.

import { slicesOf, slicesLine, isGroup } from "./parentfacts.js";

const low = (s) => String(s ?? "").trim().toLowerCase();

// A column's name as the board writes it ("todo" → "Todo", "in-progress" → "In progress").
export const columnLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };

// The column a card sits in: its status when that is one of the board's columns, else the first.
export function columnOf(task, columns) {
  const cols = columns ?? [];
  return cols.includes(task?.status) ? task.status : cols[0];
}

// ids in the board's order: ACM-9 before ACM-10.
const byId = (a, b) => String(a.id ?? "").localeCompare(String(b.id ?? ""), undefined, { numeric: true, sensitivity: "base" });

// tasks: every card on the board (not only the ones a search shows), columns: the board's.
// Returns { parents: Map(parent id, lowercased → { kids, line, group, id, title }), parentOf: Map(slice id, lowercased
// → the parent's id as its card has it) }. Only parents that are cards on this board count: a
// card naming a parent that isn't here is drawn as any other card. A slice counts with the column
// it's drawn in, so the line agrees with the columns.
export function sliceView(tasks, columns, finish = null) {
  const list = tasks ?? [];
  const cards = new Map(list.map((t) => [low(t.id), t]));
  const parents = new Map();
  const parentOf = new Map();
  for (const [pid, kids] of slicesOf(list)) {
    const parent = cards.get(pid);
    if (!parent) continue;
    const sorted = [...kids].sort(byId);
    const counted = sorted.map((k) => ({ ...k, status: columnOf(k, columns) }));
    parents.set(pid, { kids: sorted, line: slicesLine(counted, columns, finish), group: isGroup(sorted), id: String(parent.id), title: String(parent.title ?? "") });
    for (const k of sorted) parentOf.set(low(k.id), String(parent.id));
  }
  return { parents, parentOf };
}

// The parent's entry for a card, or null when it has no slices on the board.
export const slicesFor = (view, task) => view?.parents?.get(low(task?.id)) ?? null;

// The muted line under a slice card's title, or null when its parent isn't on the board: "Slice of
// ACM-7", or "Part of ACM-41" under a group card.
export function sliceOfLine(view, task) {
  const p = view?.parentOf?.get(low(task?.id));
  if (!p) return null;
  return `${view.parents?.get(low(p))?.group ? "Part of" : "Slice of"} ${p}`;
}

// That line's tooltip: the line with the parent's title ("Part of ACM-41, Small fixes before launch").
export function sliceOfTip(view, task) {
  const line = sliceOfLine(view, task);
  if (!line) return null;
  const title = view.parents?.get(low(view.parentOf.get(low(task?.id))))?.title;
  return title ? `${line}, ${title}` : line;
}

// The fold's tooltip on a parent card: "Show the slices" / "Fold the cards" (a group).
export const foldTip = (entry, unfolded) => `${unfolded ? "Fold" : "Show"} the ${entry?.group ? "cards" : "slices"}`;

// Whether a card gets Start, Worktree and Start with…: not while it has slices on the board.
export const offersStart = (view, task) => !slicesFor(view, task);

// A slice's title in its parent's rows, without the parent's title in front of it ("Gift
// subscriptions · S1 Gift schema" under Gift subscriptions reads "S1 Gift schema"): the row is
// inside the parent already. Kept whole when nothing would be left or the front differs.
export function shortTitle(title, parentTitle) {
  const t = String(title ?? "").trim(), p = String(parentTitle ?? "").trim();
  if (!p || t.length <= p.length || t.slice(0, p.length).toLowerCase() !== p.toLowerCase()) return t;
  const m = /^\s*(?:·|:|-|–|—|\|)\s*(\S.*)$/.exec(t.slice(p.length));
  return m ? m[1] : t;
}

// The unfolded rows: [{ id, title, column }] with the title shortened under its parent's and the
// column's name as the board writes it.
export function sliceRows(kids, columns, parentTitle) {
  return (kids ?? []).map((k) => ({ id: String(k.id ?? ""), title: shortTitle(k.title, parentTitle), column: columnLabel(columnOf(k, columns) ?? "") }));
}

// From this column width (layout px; ws-board's columnWidth) a row is one line: id, title, column.
// Narrower, the title alone has too little room, so it takes the first line and id · column the
// second. 0 (width not known yet) draws one line.
export const ONE_LINE_ROWS = 220;
export const rowLines = (colWidth) => (colWidth > 0 && colWidth < ONE_LINE_ROWS ? 2 : 1);

// A fold's key in the board's memory: per workspace and parent, so two boards don't share one.
export const foldKey = (workspace, id) => `${workspace ?? ""}\u0000${low(id)}`;
