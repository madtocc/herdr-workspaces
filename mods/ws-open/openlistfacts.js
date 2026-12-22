// How many rows Open file (Cmd+O) draws at most in one render. It held its caps before the long-lists rule
// (longlistfacts.js): it ranks at most OPEN_SHOW matches, and of those draws only the lines in sight in its strip
// (LIST_MAX tall, rows of ROW, Go to…'s way: scrolled with the wheel and the lit row). This file is that strip, so
// scripts/check-long-lists.mjs counts what stripOf draws for 200 matches against OPEN_CEILING. No imports, so node can
// test it.

// Matches ranked and kept at most (the rest are counted, never listed).
export const OPEN_SHOW = 60;
// A file row's and the heading's heights, and the strip's most (px).
export const ROW = 32, HEAD = 25, LIST_MAX = 352;
// Rows the strip draws at most: as many as are in sight, one cut at the top and one at the bottom. Timed in the sandbox
// on 2026-12-22 (Herdr 0.1.21, the whole render(), its window at normal priority): 12 lines drew in 1-2 ms.
export const OPEN_CEILING = Math.ceil(LIST_MAX / ROW) + 1;
// How many rows of it were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const OPEN_TIMED = 12;

// The strip for lines [{ kind: "head" | "file", i }] (i: the file's place among the matches), scroll (px) and at (the
// lit file's i): { tops, height, scroll, fixed, drawn } — each line's y, the strip's height, the scroll kept within it
// and moved to keep the lit row in sight, whether it scrolls, and the indices of the lines in sight (the ones drawn).
export function stripOf(lines, { scroll = 0, at = 0 } = {}) {
  const list = Array.isArray(lines) ? lines : [];
  const H = (l) => (l?.kind === "head" ? HEAD : ROW);
  const tops = [];
  let y = 0;
  for (const l of list) { tops.push(y); y += H(l); }
  const height = Math.min(LIST_MAX, y), maxScroll = Math.max(0, y - height), fixed = y > height;
  let s = Math.max(0, Math.min(Number(scroll) || 0, maxScroll));
  const li = list.findIndex((l) => l?.kind === "file" && l.i === at);
  if (li >= 0) {
    if (tops[li] < s) s = tops[li];
    if (tops[li] + ROW > s + height) s = tops[li] + ROW - height;
  }
  const drawn = [];
  list.forEach((l, i) => { if (!fixed || (tops[i] + H(l) > s && tops[i] < s + height)) drawn.push(i); });
  return { tops, height, scroll: s, maxScroll, fixed, drawn };
}
