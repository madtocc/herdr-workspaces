// How many rows the Agents list draws at most in one render, and which (longlistfacts.js has the rule). Its groups
// (Pinned, then a space's, a project's or a priority section's agents) share the ceiling below, an agent's helpers
// drawn under it counting as rows; scripts/check-long-lists.mjs counts what agentsDraw gives for 200 agents against it.
// No imports but the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the list draws at most, helpers included, across its groups. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21,
// the whole render(), its window at normal priority): 30 of 200 stand-in agents (the sandbox can't sign one in), each
// with its second line of numbers, drew in 5-7 ms. In 60 groups of 2, whose headers and lines draw beside the rows, 30
// drew in 7-8 ms, 11 at most, so the headers aren't counted.
export const AGENTS_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const AGENTS_TIMED = 30;

// The groups as the rule's lists: groups [{ id, rows, shut }] (rows: each agent, then its helpers that show, in the
// list's order, each { id: its terminal's address, … }; shut: the group is folded and draws none); paged: { key: a
// group's id, end } or null; pin: the address of the agent shown (focused), drawn even past its group's window. Returns
// the groups with items (every row), w and rows (the rows to draw).
export function agentsDraw(groups, { paged = null, pin = null } = {}) {
  const secs = (groups ?? []).map((g) => ({ ...g, key: g?.id, items: Array.isArray(g?.rows) ? g.rows : [] }));
  return listsLayout(secs, AGENTS_CEILING, { paged, pin }).map((w, i) => ({ ...secs[i], w, rows: secs[i].shut ? [] : drawnOf(secs[i].items, w) }));
}

// The agents whose row the list draws by its own window: what the tab bar may leave out (Hide agent tabs). One drawn only
// as the pin (the agent shown, past the window) isn't in it, so its tab stays put when it's clicked, instead of going
// while another's comes back.
export function listedIn(d) {
  return new Set((d ?? []).flatMap((s) => (s.shut ? [] : s.items.slice(s.w.from, s.w.to).map((r) => r?.id))));
}

// The agents the list has no place for now, so the tab bar keeps their tabs (Hide agent tabs): past the drawn rows. One
// folded away has a place, the row or heading it's under (`under`: Map of address to that row's address or group's id,
// the outermost fold), while that one is drawn: folding a parent must not bring its helpers' tabs into the bar.
export function lostIn(d, addresses, under = new Map()) {
  const placed = new Set([...listedIn(d), ...(d ?? []).map((s) => s.id)]); // a group's heading is always drawn
  return (addresses ?? []).filter((x) => !placed.has(x) && !placed.has(under.get(x)));
}

// The rows to light for these agents: its own, or the row or heading it's folded under.
export function litIn(d, addresses, under = new Map()) {
  const drawn = listedIn(d);
  return new Set([...(addresses ?? [])].map((x) => (drawn.has(x) ? x : under.get(x) ?? x)));
}

// How many rows an agentsDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
