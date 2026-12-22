// How many rows Projects and Spaces draw at most in one render, and which (longlistfacts.js has the rule).
// scripts/check-long-lists.mjs counts what projectsDraw and spacesDraw give for 200 rows against the ceilings below. No
// imports but the rule, so node can test it.
import { listsLayout, drawnOf, moreLine, earlierLine } from "./longlistfacts.js";

// Project rows drawn at most. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the
// whole render(), its window at normal priority): 30 of 200
// projects and, under them, 30 of 200 spaces of another machine drew in 6-8 ms together.
export const PROJECTS_CEILING = 30;
// Space rows drawn at most, across the machines; each machine's own row draws beside them. Timed the same way: 30 of 200
// spaces on this computer (stand-ins, each with a branch and its counts) drew in 5-7 ms, 16 at most.
export const SPACES_CEILING = 30;
// How many rows of each were really timed (scripts/check-long-lists.mjs fails when a ceiling is over it).
export const PROJECTS_TIMED = 30;
export const SPACES_TIMED = 30;

// A "N more · Show 20 more" line's height in px, for the Projects block's height.
export const LINE = 25;

// The projects as the rule's one list: rows [{ path, … }]; paged: { key: "projects", end } or null; pin: the lit
// project's path. Returns [{ key, items, w, rows }].
export function projectsDraw(rows, { paged = null, pin = null } = {}) {
  const secs = [{ key: "projects", items: Array.isArray(rows) ? rows : [] }];
  return listsLayout(secs, PROJECTS_CEILING, { paged, pin, idOf: (r) => r?.path }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}
// The spaces, a list per machine: groups [{ key, rows: [{ w: { id }, … }], shut }] (shut: the machine is folded); paged:
// { key: a machine's, end } or null; pin: the shown space's id. Returns the groups with items, w and rows.
export function spacesDraw(groups, { paged = null, pin = null } = {}) {
  const secs = (groups ?? []).map((g) => ({ ...g, items: Array.isArray(g?.rows) ? g.rows : [] }));
  return listsLayout(secs, SPACES_CEILING, { paged, pin, idOf: (r) => r?.w?.id }).map((w, i) => ({ ...secs[i], w, rows: secs[i].shut ? [] : drawnOf(secs[i].items, w) }));
}
// How tall a drawn list's lines are ("Show 20 earlier" and "N more"), and how many rows sit above its first one.
export const linesPx = (d) => (moreLine(d.w) ? LINE : 0) + (earlierLine(d.w) ? LINE : 0);
export const linesAbove = (d) => (earlierLine(d.w) ? 1 : 0);

// Whether a new height of the list comes from a press on one of its lines (the Projects block grows with its rows a
// moment after): that one doesn't bring the shown row back into view. pressedAt: when a line was last pressed.
export const PRESS_MS = 1000;
export const pressSized = (pressedAt, now = Date.now()) => pressedAt != null && now - pressedAt >= 0 && now - pressedAt < PRESS_MS;

// How many rows a draw's result holds (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
