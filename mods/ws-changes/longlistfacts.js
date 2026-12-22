// Long lists stay drawn: how many rows each list of a screen draws, so one render never draws more than the screen's
// ceiling. Herdr cuts a mod's render off after 50 ms and keeps its last frame under "This view could not be
// re-rendered", and each row costs time, so a screen draws at most its ceiling (a fixed row count, timed where it's
// set), shared between the lists it draws side by side or one under another (columns, sections, groups):
//
// - Every list gets up to STEP rows, shrinking evenly to at least FLOOR each when they don't all fit; a list shorter
//   than its share leaves the rest to the long ones. With so many lists that FLOOR each would pass the ceiling, the
//   floor drops to what fits (at least 1 each), and past one row each the last lists draw only their line.
// - "Show 20 more" under a list (moreLine) grows that list by STEP and the others give way, down to their first FLOOR.
//   Past what the screen holds, the pressed list's window slides: its first rows give way and "Show 20 earlier"
//   shows at its top (earlierLine).
// - One pinned row (a card that just landed, or one Open on board asked for) is always drawn, even
//   past its list's window: the screen then draws its ceiling plus that one row at most.
// - When the pressed list gets shorter (its rows moved away), its window moves back to show its last rows.
// - A list with a search typed doesn't grow: its line says "narrow the search".
//
// The board draws its Board and List views and the GitHub view by it; Specs, the bell and Needs you by byte copies
// (scripts/copies.txt). No imports, so node can test it (scripts/check-long-lists.mjs counts each screen's rows).

// What a list draws at first, and how many rows "Show 20 more" and "Show 20 earlier" move by.
export const STEP = 20;
// What a list keeps when the others need the room.
export const FLOOR = 5;

const count = (n) => Math.max(0, Math.floor(Number(n) || 0));

// Water-fill: each list gets at least its floor, then rows go one at a time to the lists still under their cap, in
// order, while the budget lasts. floors[i] <= caps[i]; floorsOf() keeps the floors within the budget.
function fill(caps, floors, budget) {
  const got = floors.slice();
  let left = budget - got.reduce((a, b) => a + b, 0);
  while (left > 0) {
    let gave = false;
    for (let i = 0; i < got.length && left > 0; i++) if (got[i] < caps[i]) { got[i]++; left--; gave = true; }
    if (!gave) break;
  }
  return got;
}

// What each list keeps when the others need the room: FLOOR, or less when FLOOR for every list with rows would pass the
// ceiling (an even share, at least 1); with more lists than rows to give, the last ones keep none (the pressed list p
// keeps its row). The floors never add up past the ceiling (unless the ceiling is 0 and a list is pressed).
export function floorsOf(totals, cap, p = -1) {
  const k = totals.filter((n) => n > 0).length;
  const f = k ? Math.min(FLOOR, Math.max(1, Math.floor(cap / k))) : FLOOR;
  const floors = totals.map((n) => Math.min(n, f));
  let over = floors.reduce((a, b) => a + b, 0) - cap;
  for (let i = floors.length - 1; i >= 0 && over > 0; i--) if (i !== p && floors[i] > 0) { over -= floors[i]; floors[i] = 0; }
  return floors;
}

// How many rows each list may draw. lists: [{ key, total }]; ceiling: the screen's row count; paged: the list "Show 20
// more" or "Show 20 earlier" was last pressed on, { key, end } or null (end: where its window ends). Returns the rooms
// in the lists' order.
export function rooms(lists, ceiling, paged = null) {
  const totals = (lists ?? []).map((l) => count(l?.total));
  const keys = (lists ?? []).map((l) => l?.key);
  const cap = count(ceiling);
  const p = paged ? keys.indexOf(paged.key) : -1;
  const want = totals.map((n, i) => Math.min(n, i === p ? Math.max(STEP, count(paged.end)) : STEP));
  if (want.reduce((a, b) => a + b, 0) <= cap) return want;
  const floors = floorsOf(totals, cap, p);
  if (p < 0) return fill(want, floors, cap);
  // The pressed list first, the others down to their floors; then what's left is shared out among the others.
  const others = floors.reduce((a, b, i) => (i === p ? a : a + b), 0);
  const mine = Math.max(floors[p], Math.min(want[p], cap - others));
  const rest = fill(want.map((w, i) => (i === p ? mine : w)), floors.map((f, i) => (i === p ? mine : f)), cap);
  return rest;
}

// One list's window: { key, total, from, to, pin, earlier, more, step, back } where rows [from, to) are drawn, pin is
// the pinned row's index when it's drawn outside them (else -1), earlier the rows above the window and more those
// below it that aren't drawn (the pin left out), step how many rows "Show N more" adds and back how many "Show N
// earlier" brings back (never more than the list has room for, so no row is skipped). end: the list's paged end, or
// null; most: the room the list would have if it were the pressed one.
export function windowOf(key, total, room, end = null, pinAt = -1, most = room) {
  const n = count(total), r = Math.min(count(room), n);
  const to = Math.min(n, Math.max(r, end == null ? 0 : count(end)));
  const from = Math.max(0, to - r);
  const pin = Number.isInteger(pinAt) && pinAt >= 0 && pinAt < n && (pinAt < from || pinAt >= to) ? pinAt : -1;
  return {
    key, total: n, from, to, pin,
    earlier: from - (pin >= 0 && pin < from ? 1 : 0), more: n - to - (pin >= to ? 1 : 0),
    step: Math.max(0, Math.min(STEP, n - to, Math.max(1, count(most)))), back: Math.min(STEP, from, Math.max(1, r)),
  };
}

// Every list's window. lists: [{ key, total, pinAt? }] (pinAt: the pinned row's index in that list, or -1); ceiling;
// paged: { key, end } or null; searching: a search is typed (paging is set aside: every list starts at its first rows).
// Only one pin counts: the first list's that has one.
export function layout(lists, ceiling, paged = null, searching = false) {
  const pg = searching ? null : paged;
  const all = lists ?? [];
  const r = rooms(all, ceiling, pg);
  let pinned = false;
  return all.map((l, i) => {
    const most = rooms(all, ceiling, { key: l?.key, end: Infinity })[i];
    const w = windowOf(l?.key, l?.total, r[i], pg && pg.key === l?.key ? pg.end : null, pinned ? -1 : l?.pinAt ?? -1, most);
    if (w.pin >= 0) pinned = true;
    return w;
  });
}

// layout() for a screen's lists as it holds them: sections [{ key, items, shut }] (shut: folded, so it draws none of
// its rows and leaves its share to the others); pin: the id of the row always drawn (idOf reads a row's id).
export function listsLayout(sections, ceiling, { paged = null, searching = false, pin = null, idOf = (x) => x?.id } = {}) {
  const lists = (sections ?? []).map((s) => {
    const items = s?.shut ? [] : Array.isArray(s?.items) ? s.items : [];
    return { key: s?.key, total: items.length, pinAt: pin == null ? -1 : items.findIndex((x) => idOf(x) === pin) };
  });
  return layout(lists, ceiling, paged, searching);
}

// The items a window draws, in their order: the pin above or below the window when it's outside it.
export function drawnOf(items, w) {
  const list = Array.isArray(items) ? items : [];
  const rows = list.slice(w.from, w.to);
  if (w.pin < 0) return rows;
  return w.pin < w.from ? [list[w.pin], ...rows] : [...rows, list[w.pin]];
}

// How many rows a layout draws (the check's count).
export const drawnCount = (windows) => (windows ?? []).reduce((a, w) => a + (w.to - w.from) + (w.pin >= 0 ? 1 : 0), 0);

// The line under a cut list: null when nothing is left below; else { count: "180 more", action: "Show 20 more" (or
// "Show N more" when fewer are left, or the screen has room for fewer), note: null } or, with a search typed, { count, action: null, note: "narrow the
// search" }.
export function moreLine(w, searching = false) {
  if (!w || w.more <= 0) return null;
  const count = `${w.more} more`;
  if (searching) return { count, action: null, note: "narrow the search" };
  return { count, action: `Show ${w.step} more`, note: null };
}

// The line at the top of a slid list: null at its first rows; else "Show 20 earlier" (or "Show N earlier").
export const earlierLine = (w) => (w && w.from > 0 ? `Show ${w.back} earlier` : null);

// What "Show 20 more" under a list leaves paged: its window ends STEP rows further on (or at its end).
export const pressMore = (w) => ({ key: w.key, end: Math.min(w.total, w.to + w.step) });
// What "Show 20 earlier" leaves paged: its window starts STEP rows sooner (or at its first row).
export const pressEarlier = (w) => ({ key: w.key, end: w.to - w.back });
