// How many rows the + menu draws at most in one render, and which (longlistfacts.js has the rule): the installed agents
// and the presets under them. scripts/check-long-lists.mjs counts what menuDraw gives for 200 presets against the ceiling
// below. No imports but the rule, so node can test it.
import { listsLayout, drawnOf, moreLine, earlierLine } from "./longlistfacts.js";

// Rows the menu draws at most, agents and presets together. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the
// whole render(), its window at normal priority): 30 of 200 presets drew in 2-3 ms, 7 at most.
export const MENU_CEILING = 30;
// How many rows of it were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const MENU_TIMED = 30;

// A row's height and a "N more · Show 20 more" line's, in px: the menu is as tall as what it draws.
export const ROW = 31;
export const LINE = 25;

// The two lists: agents (installed, not hidden: { key, … }) and presets ({ name, … }); paged: { key: "agents" |
// "presets", end } or null; pin: the agent whose small menu is open (its key). Returns [agents, presets], each { key,
// items, w, rows }.
export function menuDraw(agents, presets, { paged = null, pin = null } = {}) {
  const secs = [{ key: "agents", items: Array.isArray(agents) ? agents : [] }, { key: "presets", items: Array.isArray(presets) ? presets : [] }];
  return listsLayout(secs, MENU_CEILING, { paged, pin, idOf: (x) => x?.key }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}
// How tall a drawn list is: its rows and its lines.
export const listPx = (d) => d.rows.length * ROW + (moreLine(d.w) ? LINE : 0) + (earlierLine(d.w) ? LINE : 0);

// How many rows a draw's result holds (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
