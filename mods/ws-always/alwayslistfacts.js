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
