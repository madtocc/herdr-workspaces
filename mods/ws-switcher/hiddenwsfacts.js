// hiddenwsfacts.js: hidden workspaces in the switcher (main.js menu()). No imports, so node can test it.
//
// A workspace is hidden from the switcher's list only: its id is in "hidden" in ~/.herdr/workspaces/.order.json
// (arrange.js reads and writes the file; "hiddenFolded" there: the Hidden section is folded, the default).
// Nothing else changes: its workspace.jsonc, folder matching, which spaces join it, its automations. A hidden
// workspace that's the shown one, or holds an agent that's blocked or done, surfaces: in the Active section at
// the top (activefacts.js) with a dim "Hidden" beside it, never in its place in the list. The others are
// "buried", open spaces or a working agent or not: under the one Hidden header at the end of the workspace list,
// shown only while it's opened from the switcher's footer link "Hidden <n>" (which has the count), and a group left
// with none of its own loses its header. Visiting one doesn't keep it in Active.
// Scratch is never hidden. An id no workspace has (one deleted) counts for nothing and goes on the next save.

// The hidden ids that still name a workspace, Scratch left out, each once, in the order they were hidden.
// ids: the workspaces' ids (Scratch's too: it's dropped by scratchId), or null to keep every string.
export function cleanHidden(list, ids = null, scratchId = null) {
  const known = ids ? new Set(ids) : null;
  const out = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (typeof id !== "string" || !id || id === scratchId || (known && !known.has(id)) || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

// The list with the workspace hidden (on) or shown again.
export function withHidden(list, id, on) {
  const now = cleanHidden(list).filter((x) => x !== id);
  return on && typeof id === "string" && id ? [...now, id] : now;
}

// Whether the Hidden section is folded: anything but false is (a missing or odd value too).
export const hiddenShut = (saved) => saved?.hiddenFolded !== false;

// Whether a hidden workspace surfaces (in Active): it's the shown one (active: the shown id), or its most
// urgent agent (status: "blocked", "done", "working" or null) is blocked or done.
export const surfaces = (id, active, status) => (Boolean(id) && id === active) || status === "blocked" || status === "done";

// The switcher's hidden workspaces, from arrange()'s tree: `buried` [{ def, group }] in the list's order
// (a group's members where the group is), `surfaced` the ids shown in Active instead, `hidden` every
// hidden id that names a workspace in the tree. up(def): it surfaces (surfaces() above).
export function splitHidden(tree, list, up = () => false) {
  const set = new Set(cleanHidden(list));
  const buried = [], surfaced = new Set(), hidden = new Set();
  const one = (def, group) => {
    if (!def || def.scratch || !set.has(def.id)) return;
    hidden.add(def.id);
    if (up(def)) surfaced.add(def.id); else buried.push({ def, ...(group ? { group } : {}) });
  };
  for (const it of Array.isArray(tree) ? tree : []) {
    if (!it || it.pinned) continue;
    if (it.group) for (const d of it.members ?? []) one(d, it.group);
    else one(it.ws, null);
  }
  return { buried, surfaced, hidden };
}
