// The Projects list (a normal workspace's folders, in place of its spaces): which folders, what each
// row is called, how tall the block is, and the asks a click sends. No imports, so `node --test` can
// check it; main.js reads Herdr's live data and hands it in.

const strip = (p) => (p.length > 1 ? String(p).replace(/[\\/]+$/, "") : String(p));
const base = (p) => strip(p).split(/[\\/]/).pop();
const parent = (p) => { const s = strip(p); const at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : ""; };

// Whether a workspace lists Projects: any chosen workspace but Scratch (All spaces has none chosen).
export const projectsMode = (ws) => Boolean(ws) && !ws.scratch;

// A workspace's projects, as full paths, in order: its "folders" (the switcher's defs.js has them
// absolute, and [root] when the root is the project itself), else the root's non-hidden child folders.
// Each path once, by its resolved form when defs.js knows it (`real`: path -> real path).
export function projectPaths(ws) {
  if (!ws) return [];
  const list = ws.folders?.length ? ws.folders : (ws.children ?? []).map((c) => `${ws.root}/${c}`);
  const seen = new Set(), out = [];
  for (const p of list) {
    if (typeof p !== "string" || !p) continue;
    const key = strip(ws.real?.[p] ?? p);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(strip(p));
  }
  return out;
}

// Each project's row: { path, name, label }. label is the folder's name, and where two projects share
// one (~/a/api and ~/b/api), its parent's name before it ("a/api", "b/api"), going up until they differ.
export function projectRows(paths) {
  const rows = paths.map((path) => ({ path, name: base(path), label: base(path) }));
  const byName = new Map();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    for (let up = 1; up < 6; up++) {
      for (const r of same) {
        let p = r.path, parts = [];
        for (let i = 0; i <= up && p; i++) { parts.unshift(base(p)); p = parent(p); }
        r.label = parts.join("/");
      }
      if (new Set(same.map((r) => r.label)).size === same.length) break;
    }
  }
  return rows;
}

// The block's height in layout px, for layout.resize: its header, the project rows (one at least, so a
// one-project workspace keeps its row; at most MAX_ROWS before the list scrolls), what's under them (the
// remote machines' section, an error line), and the bottom padding. dragged: a height the person dragged
// the divider to, kept when it's taller. room: the sidebar's lists together (Projects + Agents), when
// known: Agents keeps AGENTS_MIN of it.
export const HEAD = 31;
export const ROW = 30;
export const MAX_ROWS = 6;
export const PAD = 8;
export const AGENTS_MIN = 90;
export const BLOCK_MIN = 60;
export function blockPx({ rows = 0, extra = 0, dragged = null, room = null } = {}) {
  const fit = HEAD + Math.max(1, Math.min(rows, MAX_ROWS)) * ROW + Math.max(0, extra) + PAD;
  let px = dragged > fit ? dragged : fit;
  if (room > 0) px = Math.min(px, room - AGENTS_MIN);
  return Math.max(BLOCK_MIN, Math.round(px));
}

// A click on a project row: where it goes. Changes shown full size stays Changes (pinned there), else
// Files; ⌥ (alt): beside the shown tab's terminals (the switcher falls back to full size where a pane
// can't open). Returns the shared key and the ask to push onto it.
export function projectAsk(path, { screen = null, alt = false, now = Date.now(), id } = {}) {
  const changes = screen?.screen === "changes";
  const placement = alt ? "beside" : "full";
  if (changes) return { key: "workspaces.changes.open", ask: { id, path, placement, at: now } };
  return { key: "workspaces.files.open", ask: { id, path, isDir: true, pin: true, placement, at: now } };
}

// A short ask list (shared "workspaces.files.open" / "workspaces.changes.open"), newest last, none older
// than 15 s, at most 64: the same rule as ws-files' pushOpen().
export function pushAsk(queue, ask, now) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000);
  return [...list, ask].slice(-64);
}

// Which project row is lit: the folder Files or Changes is pinned to while it's shown full size
// (shared "workspaces.screen".folder).
export function litPath(screen, paths) {
  const f = screen?.folder;
  return typeof f === "string" && paths.includes(strip(f)) ? strip(f) : null;
}
