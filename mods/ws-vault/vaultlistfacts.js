// How many secrets the Secrets list draws at most in one render, and which (longlistfacts.js has the rule). Its groups
// (this workspace's, Every workspace's) share the ceiling below, and scripts/check-long-lists.mjs counts what vaultDraw
// gives for 200 secrets against it. No imports but the rule, so node can test it.
import { listsLayout, drawnOf, moreLine, earlierLine } from "./longlistfacts.js";

// Rows the list draws at most, across its groups. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole render(),
// its window at normal priority): 30 of 400 secrets, over two groups, drew in 2-3 ms.
export const VAULT_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const VAULT_TIMED = 30;

// The list's groups as the rule's lists: groups [{ title, rows }] (vaultview.js listGroups: every row that matches);
// paged: { key: a group's title, end } or null; searching: a search is typed (nothing pages; "narrow the search"); pin:
// the open secret's key, drawn even past its group's window. Returns the groups with items (every row), w (longlistfacts.js
// windowOf's window) and rows (the rows to draw, in order).
export function vaultDraw(groups, { paged = null, searching = false, pin = null } = {}) {
  const secs = (groups ?? []).map((g) => ({ ...g, key: g?.title, items: Array.isArray(g?.rows) ? g.rows : [] }));
  return listsLayout(secs, VAULT_CEILING, { paged, searching, pin, idOf: (r) => r?.key }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows a vaultDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);

// The place of a drawn row among the list's children, for scroll_to_item: lead children first (the unreadable line),
// then each group's title, its "Show 20 earlier" line, its rows and its "N more" line. -1 when it isn't drawn.
export function childAt(d, key, lead = 0, searching = false) {
  let at = lead;
  for (const g of d ?? []) {
    at++;
    if (earlierLine(g.w)) at++;
    for (const r of g.rows) { if (r?.key === key) return at; at++; }
    if (moreLine(g.w, searching)) at++;
  }
  return -1;
}
