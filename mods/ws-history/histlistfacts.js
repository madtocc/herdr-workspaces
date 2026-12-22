// How many rows History draws at most in one render, and which. History held a cap before the long-lists rule
// (longlistfacts.js) and keeps its own paging: it starts at HIST_PAGE conversations (or runs), "Show 40 more" grows the
// page up to HIST_CEILING rows, then the page slides ("Show 40 newer" at its top). This file is that cap, so
// scripts/check-long-lists.mjs counts what convWindow and runsWindow give for 200 rows against it. A conversation's
// tree (its helpers and sub-agents, unfolded) counts row by row, and stops at the ceiling too. No imports, so node can
// test it.

// Conversations (or runs) drawn at first, and how many "Show more" / "Show newer" move by.
export const HIST_PAGE = 40;
// Rows History draws at most, trees included (it was MAX_DRAWN in main.js). Timed in the sandbox on 2026-12-22 (Herdr
// 0.1.21, the whole render(), its window at normal priority): 80 of 200 conversations, none unfolded, drew in 4-5 ms;
// one with 199 helpers unfolded, 3-6 ms, 15 at most; the Automations side, 80 of 200 runs, 4-5 ms, 13 at most.
export const HIST_CEILING = 80;
// How many rows of it were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const HIST_TIMED = 80;

const n0 = (n) => Math.max(0, Math.floor(Number(n) || 0));

// The Conversations list's page. shown: the rows in order, [{ depth, … }] (depth 0: a conversation, deeper: its
// unfolded tree); skip: conversations scrolled past; max: the page's size (HIST_PAGE up to HIST_CEILING); pin(row): the
// one row asked for, drawn even where its conversation's tree is cut (the ceiling plus that one). Returns
// { skip, rows, roots, drawnRoots, rem, cut }: skip as it applies (past the end, the last page), the rows to draw, the
// number of conversations, how many were drawn, how many are left below, and how many tree rows under the last one
// drawn were left out at the ceiling.
export function convWindow(shown, { skip = 0, max = HIST_PAGE, pin = null } = {}) {
  const list = Array.isArray(shown) ? shown : [];
  let roots = 0;
  for (const x of list) if (x?.depth === 0) roots++;
  const sk = roots && n0(skip) >= roots ? Math.max(0, roots - HIST_PAGE) : n0(skip);
  const page = Math.min(HIST_CEILING, Math.max(1, n0(max)));
  const rows = [];
  let rootIdx = -1, drawnRoots = 0, cut = 0, stopped = false;
  for (const x of list) {
    if (x?.depth === 0) {
      rootIdx++;
      if (rootIdx < sk) continue;
      if (stopped || rows.length >= page) break;
      drawnRoots++;
    } else if (rootIdx < sk) continue;
    // A tree that would pass the ceiling: its rows past it are left out (cut), counted under it.
    if (rows.length >= HIST_CEILING) { stopped = true; if (pin?.(x)) rows.push(x); else cut++; continue; }
    rows.push(x);
  }
  return { skip: sk, rows, roots, drawnRoots, rem: roots - (sk + drawnRoots), cut };
}

// The Automations side's page: shown, its runs in order; kidsOf(run): how many tree rows it draws under it (its
// conversation's helpers, unfolded). Returns { skip, runs: [{ run, kids }] (kids: how many of its tree rows to draw),
// rem, cut }: the runs drawn, their tree rows within the ceiling, the runs left below and the tree rows left out.
export function runsWindow(shown, { skip = 0, max = HIST_PAGE, kidsOf = () => 0 } = {}) {
  const list = Array.isArray(shown) ? shown : [];
  const sk = list.length && n0(skip) >= list.length ? Math.max(0, list.length - HIST_PAGE) : n0(skip);
  const page = Math.min(HIST_CEILING, Math.max(1, n0(max)));
  const runs = [];
  let drawn = 0, cut = 0;
  for (const r of list.slice(sk, sk + page)) {
    if (drawn >= HIST_CEILING) break;
    drawn++;
    const want = n0(kidsOf(r)), kids = Math.min(want, HIST_CEILING - drawn);
    drawn += kids;
    cut += want - kids;
    runs.push({ run: r, kids });
  }
  return { skip: sk, runs, rem: list.length - (sk + runs.length), cut };
}

// How many conversations (or runs) a page drew: what its paging steps by, since an unfolded tree takes rows from them.
const drawnTops = (d) => d.drawnRoots ?? d.runs.length;

// The paging, for both lists. page: { skip, max }; at(skip, max): the list's window there (convWindow or runsWindow).
// "Show more": the page grows while that draws more, then slides on by half of what it drew (HIST_PAGE at most), so no
// conversation or run is passed that wasn't drawn.
export function pageMore(page, at) {
  const now = at(page.skip, page.max), grown = Math.min(HIST_CEILING, page.max + HIST_PAGE);
  if (grown > page.max && drawnTops(at(now.skip, grown)) > drawnTops(now)) return { skip: now.skip, max: grown };
  const n = drawnTops(now);
  return { skip: now.skip + Math.min(HIST_PAGE, Math.max(1, Math.floor(n / 2) || n)), max: grown };
}
// "Show newer": back by HIST_PAGE, or by fewer when the ones in between wouldn't all be drawn (at least one).
export function pageNewer(page, at) {
  const { skip } = at(page.skip, page.max);
  let n = Math.min(HIST_PAGE, skip);
  while (n > 1 && drawnTops(at(skip - n, page.max)) < n) n--;
  return { skip: skip - n, max: page.max };
}
// The page that draws the one at index i (a run the bell asked for): this one when it does, else from the top, else
// up to 10 before it.
export function pageAt(i, page, at) {
  const draws = (p) => { const d = at(p.skip, p.max); return i >= d.skip && i < d.skip + drawnTops(d); };
  if (draws(page)) return page;
  const top = { skip: 0, max: Math.min(HIST_CEILING, Math.max(page.max, i + 1)) };
  if (draws(top)) return top;
  let back = Math.min(10, i);
  while (back > 0 && !draws({ skip: i - back, max: HIST_PAGE })) back--;
  return { skip: i - back, max: HIST_PAGE };
}

// The page for a helper asked for, under the conversation at index i: pageAt's when that draws it (draws(page)), else
// that conversation starts the page, so its tree gets every row (and convWindow's pin draws the one past them).
export function pageAtKid(i, page, at, draws) {
  const p = pageAt(i, page, at);
  return draws(p) ? p : { skip: i, max: HIST_PAGE };
}

// How many rows a convWindow() or runsWindow() result draws (the check's count).
export const drawnRows = (d) => (d?.rows ? d.rows.length : (d?.runs ?? []).reduce((a, x) => a + 1 + x.kids, 0));
