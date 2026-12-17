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

// --- Adding and removing projects: workspace.jsonc's "folders", edited in place (comments and layout kept) ---

// JSON with // and /* */ comments and trailing commas (the switcher's defs.js parseJsonc(), copied: this file has no imports).
export function parseJsonc(text) {
  const pass = (s, other) => {
    let out = "";
    for (let i = 0; i < s.length;) {
      if (s[i] === '"') {
        let j = i + 1;
        while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
        out += s.slice(i, j + 1);
        i = j + 1;
      } else {
        const r = other(s, i);
        out += r.text;
        i = r.next;
      }
    }
    return out;
  };
  const uncommented = pass(text, (s, i) => {
    if (s.startsWith("//", i)) { const e = s.indexOf("\n", i); return { text: "", next: e < 0 ? s.length : e }; }
    if (s.startsWith("/*", i)) { const e = s.indexOf("*/", i + 2); return { text: "", next: e < 0 ? s.length : e + 2 }; }
    return { text: s[i], next: i + 1 };
  });
  return JSON.parse(pass(uncommented, (s, i) => {
    if (s[i] !== ",") return { text: s[i], next: i + 1 };
    let j = i + 1;
    while (j < s.length && /\s/.test(s[j])) j++;
    return { text: s[j] === "}" || s[j] === "]" ? "" : ",", next: i + 1 };
  }));
}

// A folder as workspace.jsonc writes it: relative to the root when under it, else with ~ for the home folder.
export function folderEntry(path, root, home) {
  const p = strip(path), r = root ? strip(root) : "", h = home ? strip(home) : "";
  if (r && p !== r && p.startsWith(r + "/")) return p.slice(r.length + 1);
  if (h && (p === h || p.startsWith(h + "/"))) return `~${p.slice(h.length)}`;
  return p;
}
// An entry back to a full path (as defs.js reads it).
export function entryPath(entry, root, home) {
  const s = String(entry ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home : s.startsWith("~/") ? home + s.slice(1) : s;
  const e = full.length > 1 ? full.replace(/\/+$/, "") : full;
  return e.startsWith("/") ? e : `${strip(root)}/${e}`;
}

// The significant spans of the top object: each key's value range, and for an array value its string
// elements' ranges. Strings and comments are skipped. Returns null when the text isn't an object.
function topSpans(text) {
  const keys = {};
  let depth = 0, i = 0, key = null, lastKey = null, open = -1, close = -1, arr = null;
  const skipStr = (j) => { j++; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1; return j + 1; };
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; continue; }
    if (c === '"') {
      const end = skipStr(i);
      if (depth === 1 && key) { keys[key].start = i; keys[key].end = end; key = null; }
      else if (depth === 1) lastKey = JSON.parse(text.slice(i, end));
      else if (depth === 2 && arr) arr.elements.push({ start: i, end, value: JSON.parse(text.slice(i, end)) });
      i = end;
      continue;
    }
    if (c === ":" && depth === 1 && lastKey !== null) { key = lastKey; lastKey = null; keys[key] = { start: -1, end: -1 }; i++; continue; }
    if (c === "{" || c === "[") {
      depth++;
      if (depth === 1 && c === "{") open = i;
      if (depth === 2 && key) { keys[key].start = i; if (c === "[") arr = keys[key].array = { elements: [] }; }
      i++;
      continue;
    }
    if (c === "}" || c === "]") {
      if (depth === 2 && key) { keys[key].end = i + 1; key = null; arr = null; }
      depth--;
      if (depth === 0) { close = i; break; }
      i++;
      continue;
    }
    if (depth === 1 && key && !/[\s,]/.test(c) && keys[key].start < 0) {
      // A plain value (a number, true): to the next comma or brace at this depth.
      keys[key].start = i;
      let j = i;
      while (j < text.length && !/[,}\s]/.test(text[j])) j++;
      keys[key].end = j;
      key = null;
      i = j;
      continue;
    }
    if (c === "," && depth === 1) { if (key && keys[key].end >= 0) key = null; }
    i++;
  }
  return open < 0 || close < 0 ? null : { keys, open, close };
}

const lineStart = (text, at) => text.lastIndexOf("\n", at - 1) + 1;
const lineEnd = (text, at) => { const e = text.indexOf("\n", at); return e < 0 ? text.length : e; };
const indentOf = (text, at) => /^[ \t]*/.exec(text.slice(lineStart(text, at)))[0];

// workspace.jsonc with its "folders" changed: { text } or { error }. add: a full path to append; remove: a full path
// to take out (by where its entry leads, so "api" and "~/work/acme/api" are the same). auto: the projects the
// workspace lists while "folders" is empty (the root, or its folders): that list is written out first, so the
// person's list is kept from then on. Comments and the layout of everything else stay as they are; an array
// that has entries keeps its own layout (one per line, or on one line). Refused: the text isn't valid JSONC, the
// folder is listed already, or the result wouldn't read back as the list meant.
export function withFolders(text, { add = null, remove = null, auto = [], root = "", home = "" } = {}) {
  let obj;
  try { obj = parseJsonc(text); } catch (e) { return { error: "invalid", detail: String(e?.message ?? e) }; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: "invalid", detail: "not an object" };
  const had = Array.isArray(obj.folders) ? obj.folders.filter((x) => typeof x === "string") : [];
  const listed = had.length ? had : auto.map((p) => folderEntry(p, root, home));
  const paths = listed.map((e) => entryPath(e, root, home));
  if (add && paths.includes(strip(add))) return { error: "listed" };
  const want = remove ? listed.filter((_e, i) => paths[i] !== strip(remove)) : [...listed, ...(add ? [folderEntry(add, root, home)] : [])];
  if (remove && want.length === listed.length) return { error: "absent" };
  const spans = topSpans(text);
  if (!spans) return { error: "invalid", detail: "not an object" };
  const arr = spans.keys.folders?.array;
  let out;
  if (arr && arr.elements.length && had.length) {
    // Edit the list where it is.
    if (remove) {
      // Every element leading to the folder goes (a list can name it twice).
      out = text;
      const gone = arr.elements.filter((el) => entryPath(el.value, root, home) === strip(remove)).reverse();
      for (const el of gone) {
        const ls = lineStart(out, el.start), le = lineEnd(out, el.end);
        const before = out.slice(ls, el.start), after = out.slice(el.end, le);
        if (!before.trim() && /^\s*,?\s*$/.test(after)) out = out.slice(0, ls) + out.slice(Math.min(out.length, le + 1));
        else {
          const m = /^\s*,[ \t]*/.exec(out.slice(el.end));
          if (m) out = out.slice(0, el.start) + out.slice(el.end + m[0].length);
          else {
            const prev = out.slice(0, el.start).search(/,\s*$/);
            out = prev >= 0 ? out.slice(0, prev) + out.slice(el.end) : out.slice(0, el.start) + out.slice(el.end);
          }
        }
      }
    } else {
      const last = arr.elements[arr.elements.length - 1];
      const multi = text.slice(spans.keys.folders.start, last.end).includes("\n");
      const entry = JSON.stringify(folderEntry(add, root, home));
      const comma = /^\s*,/.exec(text.slice(last.end));
      if (multi) {
        const ind = indentOf(text, last.start);
        out = comma ? text.slice(0, last.end + comma[0].length) + `\n${ind}${entry},` + text.slice(last.end + comma[0].length)
          : text.slice(0, last.end) + `,\n${ind}${entry}` + text.slice(last.end);
      } else {
        out = comma ? text.slice(0, last.end + comma[0].length) + ` ${entry},` + text.slice(last.end + comma[0].length)
          : text.slice(0, last.end) + `, ${entry}` + text.slice(last.end);
      }
    }
  } else {
    // No list of entries yet: the whole list, on one line, where "folders" is, or a new key before the closing brace.
    const value = `[${want.map((e) => JSON.stringify(e)).join(", ")}]`;
    const k = spans.keys.folders;
    if (k && k.start >= 0 && k.end > k.start) out = text.slice(0, k.start) + value + text.slice(k.end);
    else {
      // After the last thing in the object: a comma first when it needs one.
      let p = spans.close - 1;
      const body = text.slice(0, spans.close);
      // The last significant character before the brace, comments aside.
      const plain = body.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length)).replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
      while (p > spans.open && /\s/.test(plain[p])) p--;
      const needs = p > spans.open && plain[p] !== "," ;
      const ind = indentOf(text, p) || "  ";
      out = text.slice(0, p + 1) + `${needs ? "," : ""}\n${ind}"folders": ${value}` + text.slice(p + 1);
    }
  }
  // It has to read back as the list meant.
  try {
    const back = parseJsonc(out).folders;
    if (!Array.isArray(back) || JSON.stringify(back.map((e) => entryPath(e, root, home))) !== JSON.stringify(want.map((e) => entryPath(e, root, home)))) return { error: "edit" };
  } catch { return { error: "edit" }; }
  return { text: out, folders: want };
}

// The + menu's rows: the root's folders not listed yet (hidden ones are never in `children`), as full paths.
export function addable(ws, listedPaths) {
  if (!ws?.root) return [];
  const have = new Set(listedPaths.map(strip));
  return (ws.children ?? []).map((c) => `${strip(ws.root)}/${c}`).filter((p) => !have.has(p) && p !== strip(ws.root));
}

// A project row's right-click menu: [{ id, label, icon, sep?, danger?, disabled?, tip? }]. f: { git (a repository),
// missing (its folder is gone: only Remove), broken (workspace.jsonc doesn't read: Remove is refused), pull (Pull is
// offered: behind on a named branch with an upstream), status (its git status is read: Refresh status), busy ("pull" or
// "fetch" runs for it) }.
export function projectMenuItems(f = {}) {
  const off = Boolean(f.missing);
  const items = [
    { id: "files", label: "Open in Files", icon: "mods/ws-files/folder.svg", disabled: off },
    { id: "changes", label: "Open in Changes", icon: "mods/ws-changes/changes.svg", disabled: off },
    { id: "agent", label: "Start agent…", icon: "icons/agent.svg", disabled: off, sep: true },
    { id: "terminal", label: "Open terminal", icon: "icons/shell.svg", disabled: off },
  ];
  if (f.git) items.push({ id: "worktree", label: "New worktree…", icon: "mods/workspace-chrome/branch.svg", disabled: off });
  if (f.git && f.pull) items.push({ id: "pull", label: f.busy === "pull" ? "Pulling…" : "Pull", icon: "mods/ws-spaces/pull.svg", disabled: off || Boolean(f.busy), sep: true });
  if (f.git && f.status) items.push({ id: "refresh", label: "Refresh status", icon: "mods/ws-files/refresh.svg", disabled: off || Boolean(f.busy), sep: !(f.git && f.pull) });
  items.push({ id: "remove", label: "Remove from Projects", icon: "mods/ws-agents/trash.svg", danger: true, sep: true, disabled: Boolean(f.broken),
    tip: f.broken ? "workspace.jsonc has an error: fix it first" : "Takes it off the list; nothing on disk changes" });
  return items;
}
// The popup's height: its title row, 31 px a row, 9 px a separator, the padding.
export const menuHeight = (items) => 10 + 24 + items.length * 31 + items.filter((it) => it.sep).length * 9;
