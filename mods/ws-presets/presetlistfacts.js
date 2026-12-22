// How many rows the Agent presets list draws at most in one render, and which (longlistfacts.js has the rule).
// scripts/check-long-lists.mjs counts what presetsDraw gives for 200 presets against the ceiling below. No imports but
// the rule, so node can test it.
import { listsLayout, drawnOf } from "./longlistfacts.js";

// Rows the list draws at most, across its two groups. Timed in the sandbox on 2026-12-22 (Herdr 0.1.21, the
// whole render(), its window at normal priority): 30 of 200 presets drew in 1-2 ms.
export const PRESETS_CEILING = 30;
// How many rows of it were really timed (scripts/check-long-lists.mjs fails when the ceiling is over it).
export const PRESETS_TIMED = 30;

// A preset's id across the groups (a workspace's preset may have a global one's name).
export const presetKey = (scope, name) => `${scope}:${name}`;
// The two groups as the rule's lists: own (this workspace's presets) and global (every workspace's); paged: { key:
// "workspace" | "global", end } or null; pin: the open preset's presetKey, drawn even past its group's window. Returns
// [this workspace's, every workspace's], each { key, items, w, rows }.
export function presetsDraw(own, global, { paged = null, pin = null } = {}) {
  const secs = [["workspace", own], ["global", global]].map(([key, list]) => ({ key, items: (Array.isArray(list) ? list : []).map((p) => ({ id: presetKey(key, p?.name), p })) }));
  return listsLayout(secs, PRESETS_CEILING, { paged, pin }).map((w, i) => ({ key: secs[i].key, items: secs[i].items.map((x) => x.p), w, rows: drawnOf(secs[i].items, w).map((x) => x.p) }));
}

// How many rows a draw's result holds (the check's count).
export const drawnRows = (d) => (d ?? []).reduce((a, s) => a + s.rows.length, 0);
