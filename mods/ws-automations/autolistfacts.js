// How many automations the Automations screen's list draws at most in one render, and which (longlistfacts.js has the
// rule). Its two groups (this workspace's, Every workspace's) share the ceiling below; the ready-made ones are the
// package's own few and draw whole. scripts/check-long-lists.mjs counts what autosDraw gives for 200 automations
// against the ceiling. No imports but the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the list draws at most, across both groups. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the whole
// render(), its window at normal priority): 30 of this workspace's 200 drew in 5-10 ms. With 200 for every workspace
// too, 18-20 ms: most of that is reading the whole shared list, not the rows, so a lower ceiling wouldn't change it.
export const AUTOS_CEILING = 30;
// How many rows of this list were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const AUTOS_TIMED = 30;

// An automation's id in the list: its scope and name ("workspace:triage", "global:triage").
export const autoKey = (scope, name) => `${scope}:${name}`;

// The two groups as the rule's lists: own (this workspace's) and forAll (every workspace's, the replaced ones last);
// scopeOf(a) gives a row's scope; paged: { key: "own" | "all", end } or null; pin: the open automation's autoKey, drawn
// even past its group's window. Returns [{ key, items, w, rows }] for own, then forAll.
export function autosDraw(own, forAll, { paged = null, pin = null, scopeOf = (a) => a?.scope } = {}) {
  const secs = [{ key: "own", items: own ?? [] }, { key: "all", items: forAll ?? [] }];
  return listsLayout(secs, AUTOS_CEILING, { paged, pin, idOf: (a) => autoKey(scopeOf(a), a?.name) }).map((w, i) => ({ ...secs[i], w, rows: drawnOf(secs[i].items, w) }));
}

// How many rows an autosDraw() result draws (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
