// idfacts.js: the next free card id, one rule for every maker of cards on a board: the board's New task,
// Take and Build together… (ws-board), Notes' Move to the board (ws-notes) and an automation's card
// (ws-switcher/automations.js). No imports. It is copied byte for byte into ws-board, ws-notes and
// ws-switcher (a mod can't import from another's folder; the sync script checks the copies), and
// herdr-ws-spec's nextCardId (ws-switcher/specfacts.js) has the same lines.
//
// names: the tasks folder's file names. taken: the ids cards name in `parent:`. The id is one more than the
// highest PREFIX-n.md, stepped over while a card names that id in `parent:`, so a deleted parent's id isn't
// given to a new card while its cards still name it. The named ids are compared as text, never as numbers,
// so a mistyped or huge `parent:` never moves or blocks the numbering.
export function nextIdFrom(names, prefix, taken = []) {
  const re = new RegExp(`^${String(prefix).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)\\.md$`, "i");
  let n = 0;
  for (const name of Array.isArray(names) ? names : []) { const m = re.exec(String(name)); if (m) n = Math.max(n, Number(m[1])); }
  const named = new Set((Array.isArray(taken) ? taken : []).map((t) => (typeof t === "string" ? t.trim().toLowerCase() : "")).filter(Boolean));
  let next = n + 1;
  while (named.has(`${prefix}-${next}`.toLowerCase())) next++;
  return `${prefix}-${next}`;
}
