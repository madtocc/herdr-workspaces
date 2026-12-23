// How many rows an always-on agent's screen draws at most in one render, for its lists from data that grows. They held these
// caps before the long-lists rule and keep them; this file is where they live, so scripts/check-long-lists.mjs counts them.
// No imports, so node can test it.

// The conversation: its last messages; the earlier ones are said ("170 earlier messages are kept and used"). Not timed:
// the sandbox has no such agent with a conversation, so held to the 30 every untimed list is.
export const TURNS_CEILING = 30;
// Beside a report fewer: a message there can hold a dozen links and a draft's box.
export const REPORT_TURNS_CEILING = 20;
// A source's channels, and its people: the first matches of each; the rest are found by typing. Not timed
// either (they need a connected source).
export const LIST_CEILING = 30;
// How many rows of each were really timed (scripts/check-long-lists.mjs fails when a ceiling is over it).
export const TURNS_TIMED = null;
export const LIST_TIMED = null;

// The conversation's messages to draw: { rows, earlier } (earlier: how many aren't drawn). beside: a report is shown too.
export function turnsDraw(turns, beside = false) {
  const all = Array.isArray(turns) ? turns : [], most = beside ? REPORT_TURNS_CEILING : TURNS_CEILING;
  return { rows: all.slice(-most), earlier: Math.max(0, all.length - most) };
}
// A list's matches to draw: { rows, more } (more: how many aren't drawn).
export function listDraw(hits) {
  const all = Array.isArray(hits) ? hits : [];
  return { rows: all.slice(0, LIST_CEILING), more: Math.max(0, all.length - LIST_CEILING) };
}
// The assistant's tasks: each group draws its first 10; "N more" opens one group, which then draws at most 30 of its own,
// further down with each press, and the others stay at 10. Timed at 200 tasks in Herdr's engine (TASKS_TIMED rows).
export const TASKS_FIRST = 10, TASKS_OPEN = 30;
export const TASKS_CEILING = 3 * TASKS_FIRST + TASKS_OPEN;
export const TASKS_TIMED = 60;
// groups: { [key]: { count, rows } }, rows at least tasksShown() of them; opened: { key, end } or null. Gives each group as
// { count, rows, earlier, more }: the rows to draw, and how many are above and below them.
export const tasksShown = (opened) => (opened ? { [opened.key]: Math.max(TASKS_OPEN, opened.end) } : {});
export function tasksDraw(groups, opened = null) {
  return Object.fromEntries(Object.entries(groups).map(([k, g]) => {
    const size = opened?.key === k ? TASKS_OPEN : TASKS_FIRST, to = Math.min(g.count, opened?.key === k ? Math.max(size, opened.end) : size), from = Math.max(0, to - size);
    return [k, { count: g.count, rows: g.rows.slice(from, to), earlier: from, more: g.count - to }];
  }));
}
