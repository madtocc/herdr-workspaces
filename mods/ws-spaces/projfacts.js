// The Projects list (a normal workspace's folders, in place of its spaces): which folders, what each
// row is called, how tall the block is, and the asks a click sends. Its one import is arrange.js (the switcher's
// group rules, a byte copy), so `node --test` can check it; main.js reads Herdr's live data and hands it in.

import { groupName, withGroup, arrange, flatten, groupOf } from "./arrange.js";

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
  // on: null: a project is a folder on this computer, whatever machine the shown space is on.
  return { key: "workspaces.files.open", ask: { id, path, isDir: true, pin: true, on: null, placement, at: now } };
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

// A folder as workspace.jsonc writes it: relative to the root when under it ("." for the root itself, so it moves
// with the root), else with ~ for the home folder.
export function folderEntry(path, root, home) {
  const p = strip(path), r = root ? strip(root) : "", h = home ? strip(home) : "";
  if (r && p === r) return ".";
  if (r && p.startsWith(r + "/")) return p.slice(r.length + 1);
  if (h && (p === h || p.startsWith(h + "/"))) return `~${p.slice(h.length)}`;
  return p;
}
// An entry back to a full path (as defs.js reads it).
export function entryPath(entry, root, home) {
  const s = String(entry ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home : s.startsWith("~/") ? home + s.slice(1) : s;
  const e = full.length > 1 ? full.replace(/\/+$/, "") : full;
  if (e === ".") return strip(root);
  return e.startsWith("/") ? e : `${strip(root)}/${e}`;
}

// The significant spans of the top object: each key's value range, and for an array value its string
// elements' ranges. Strings and comments are skipped. Returns null when the text isn't an object.
// name: where the key's own quoted name starts.
function topSpans(text) {
  const keys = {};
  let depth = 0, i = 0, key = null, lastKey = null, lastAt = -1, open = -1, close = -1, arr = null;
  const skipStr = (j) => { j++; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1; return j + 1; };
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; continue; }
    if (c === '"') {
      const end = skipStr(i);
      if (depth === 1 && key) { keys[key].start = i; keys[key].end = end; key = null; }
      else if (depth === 1) { lastKey = JSON.parse(text.slice(i, end)); lastAt = i; }
      else if (depth === 2 && arr) arr.elements.push({ start: i, end, value: JSON.parse(text.slice(i, end)) });
      i = end;
      continue;
    }
    if (c === ":" && depth === 1 && lastKey !== null) { key = lastKey; lastKey = null; keys[key] = { start: -1, end: -1, name: lastAt }; i++; continue; }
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

// The text with its comments turned to spaces (line breaks kept), strings left alone: a "//" in a path isn't one.
export function blankComments(text) {
  let out = "";
  for (let i = 0; i < text.length;) {
    if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (text.startsWith("//", i)) {
      const e = text.indexOf("\n", i), end = e < 0 ? text.length : e;
      out += " ".repeat(end - i);
      i = end;
    } else if (text.startsWith("/*", i)) {
      const e = text.indexOf("*/", i + 2), end = e < 0 ? text.length : e + 2;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else out += text[i++];
  }
  return out;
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
  // The last one stays: an empty list reads as none, and the root's folders would all show again.
  if (remove && !want.length) return { error: "last" };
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
      const multi = text.slice(spans.keys.folders.start, spans.keys.folders.end).includes("\n");
      const entry = JSON.stringify(folderEntry(add, root, home));
      const comma = /^[ \t]*,/.exec(text.slice(last.end));
      if (multi) {
        const ind = indentOf(text, last.start);
        // On a line of its own after the last entry, and after a comment on that entry's line (it stays with its entry).
        const after = last.end + (comma ? comma[0].length : 0), le = lineEnd(text, after);
        const at = /^\s*$/.test(blankComments(text).slice(after, le)) ? le : after;
        out = comma ? text.slice(0, at) + `\n${ind}${entry},` + text.slice(at)
          : text.slice(0, last.end) + "," + text.slice(last.end, at) + `\n${ind}${entry}` + text.slice(at);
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
      const plain = blankComments(body);
      while (p > spans.open && /\s/.test(plain[p])) p--;
      const needs = p > spans.open && plain[p] !== "," ;
      const ind = indentOf(text, p) || "  ";
      // After a comment on that line too (it stays with what it's about).
      const le = lineEnd(text, p + 1), at = le <= spans.close && /^\s*$/.test(plain.slice(p + 1, le)) ? le : p + 1;
      out = text.slice(0, p + 1) + (needs ? "," : "") + text.slice(p + 1, at) + `\n${ind}"folders": ${value}` + text.slice(at);
    }
  }
  // It has to read back as the list meant.
  try {
    const back = parseJsonc(out).folders;
    if (!Array.isArray(back) || JSON.stringify(back.map((e) => entryPath(e, root, home))) !== JSON.stringify(want.map((e) => entryPath(e, root, home)))) return { error: "edit" };
  } catch { return { error: "edit" }; }
  return { text: out, folders: want };
}

// --- Hidden projects: workspace.jsonc's optional "hiddenProjects", which only the Projects list reads ---
// The workspace's folders (its "folders", or what it finds in its root) stay its members for the workspace
// menu, Agents and Specs; a hidden one only has no row in Projects. Entries are paths as "folders" writes
// them ("api", "~/tools", "/abs"), and "." for the root when the root is the one project. An entry that
// leads to no member hides nothing.

// An entry as a full path ("" for one that says nothing).
export function hiddenPath(entry, root, home) {
  if (typeof entry !== "string" || !entry.trim()) return "";
  const e = entry.trim().replace(/^(\.\/)+/, "");
  if (e === "." || e === "") return root ? strip(root) : "";
  return entryPath(e, root, home);
}

// The full paths a hiddenProjects list hides (anything that isn't a list hides nothing).
export function hiddenSet(entries, root, home) {
  return new Set((Array.isArray(entries) ? entries : []).map((e) => hiddenPath(e, root, home)).filter(Boolean));
}

// Whether a project is hidden: by its path, or by where it really is (real: path -> real path, the switcher's defs).
export const isHidden = (path, hidden, real = {}) => hidden.has(strip(path)) || Boolean(real?.[path] && hidden.has(strip(real[path])));

// The rows Projects draws: the workspace's projects less the hidden ones, in the workspace's order.
export function visibleRows(rows, hidden, real = {}) {
  return hidden.size ? rows.filter((r) => !isHidden(r.path, hidden, real)) : rows;
}

// The entry a hidden project gets: "." for the root, the "folders" entry that leads to it as written, else
// relative to the root, then to the home folder, else the full path (folderEntry).
export function hiddenEntry(path, { root = "", home = "", folders = [] } = {}) {
  const p = strip(path);
  if (root && p === strip(root)) return ".";
  const own = (Array.isArray(folders) ? folders : []).find((e) => typeof e === "string" && entryPath(e, root, home) === p);
  return own ?? folderEntry(p, root, home);
}

// hiddenProjects after a change: entries stay where they are (one that leads to no member too, untouched),
// a member that's shown again loses its entries, one hidden now that had none gets one at the end. members: the
// workspace's projects (full paths); hide: the members to hide (a Set or list of paths); drop: folders taken out
// of the workspace, whose entries go with them. folders: "folders" as written, for an entry's spelling.
export function nextHidden(entries, { members = [], hide = [], drop = [], root = "", home = "", folders = [] } = {}) {
  const want = new Set([...hide].map(strip)), gone = new Set([...drop].map(strip)), member = new Set(members.map(strip));
  const out = [], covered = new Set();
  for (const e of Array.isArray(entries) ? entries : []) {
    if (typeof e !== "string") continue;
    const p = hiddenPath(e, root, home);
    if (gone.has(p)) continue;
    if (member.has(p)) {
      if (!want.has(p) || covered.has(p)) continue;
      covered.add(p);
    }
    out.push(e);
  }
  for (const p of members.map(strip)) if (want.has(p) && !covered.has(p) && !gone.has(p)) { covered.add(p); out.push(hiddenEntry(p, { root, home, folders })); }
  return out;
}

// workspace.jsonc with one top-level key set to `value` (written on one line: a list as ["a", "b"]) or, with
// value undefined, taken out (its line too, when it had one to itself). Everything else, comments and
// trailing commas included, stays as it was; a new key goes last, after a comment on the last line, with a
// trailing comma when the file ends its keys with one. { text } or { error: "invalid" | "edit" }.
export function withKey(text, key, value) {
  let obj;
  try { obj = parseJsonc(text); } catch (e) { return { error: "invalid", detail: String(e?.message ?? e) }; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: "invalid", detail: "not an object" };
  const spans = topSpans(text);
  if (!spans) return { error: "invalid", detail: "not an object" };
  const json = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : JSON.stringify(v));
  const k = spans.keys[key], plain = blankComments(text);
  let out;
  if (value === undefined) {
    if (!k) return { text };
    let src = text, s = k.name, e = k.end, j = e;
    while (j < src.length && /[ \t]/.test(plain[j])) j++;
    if (plain[j] === ",") e = j + 1;
    else {
      // The last key: the comma before it goes too (it was there for this key).
      let p = s - 1;
      while (p > spans.open && /\s/.test(plain[p])) p--;
      if (plain[p] === ",") { src = src.slice(0, p) + src.slice(p + 1); s--; e--; }
    }
    const ls = lineStart(src, s), le = lineEnd(src, e);
    const own = !blankComments(src).slice(ls, s).trim() && !src.slice(e, le).trim();
    out = own ? src.slice(0, ls) + src.slice(Math.min(src.length, le + 1)) : src.slice(0, s) + src.slice(e).replace(/^[ \t]+/, "");
  } else if (k && k.start >= 0 && k.end > k.start) {
    out = text.slice(0, k.start) + json(value) + text.slice(k.end);
  } else {
    // After the last thing in the object (as withFolders adds "folders").
    let p = spans.close - 1;
    while (p > spans.open && /\s/.test(plain[p])) p--;
    const trailing = plain[p] === ",";
    const needs = p > spans.open && !trailing;
    const ind = indentOf(text, p) || "  ";
    const le = lineEnd(text, p + 1), at = le <= spans.close && /^\s*$/.test(plain.slice(p + 1, le)) ? le : p + 1;
    out = text.slice(0, p + 1) + (needs ? "," : "") + text.slice(p + 1, at) + `\n${ind}${JSON.stringify(key)}: ${json(value)}${trailing ? "," : ""}` + text.slice(at);
  }
  // It has to read back as the object meant: the key as asked, every other key as it was.
  try {
    const back = parseJsonc(out), want = { ...obj };
    if (value === undefined) delete want[key]; else want[key] = value;
    const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((x) => [x, o[x]]));
    if (sorted(back) !== sorted(want)) return { error: "edit" };
  } catch { return { error: "edit" }; }
  return { text: out };
}

// The workspace's root as the file says it (the same rule as the switcher's defs.js expand()).
export function rootOf(obj, home) {
  const s = String(obj?.root ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home : s.startsWith("~/") ? home + s.slice(1) : s;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}

// The members the file hides now: { hidden: Set of member paths, all: every path its entries lead to (members or
// not: the dialog's members can lag the file), entries: the list as written, root }, null when the text doesn't read.
export function hiddenNow(text, members, home) {
  let obj;
  try { obj = parseJsonc(text); } catch { return null; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const root = rootOf(obj, home), set = hiddenSet(obj.hiddenProjects, root, home);
  return { hidden: new Set(members.map(strip).filter((p) => set.has(p))), all: set, entries: Array.isArray(obj.hiddenProjects) ? obj.hiddenProjects : [], root };
}

// One save of the workspace's Projects choices, from the text the change was made on: folders added at the end of
// the list (add: paths, each written relative to the root, else with ~, else absolute) and taken out of the
// workspace (remove: paths); while "folders" is empty, the members are written out first, hidden ones too
// (withFolders). Adds go first, so a folder added can stand in for the last one removed. hiddenProjects is set to
// hide the members in `hide` (a member removed loses its entry; one added starts shown unless `hide` has it).
// Nothing else in the file changes. { text, changed } or { error: "invalid" | "last" | "edit" }: "last" when the
// workspace would be left with no folder (an empty list means finding them in the root again).
export function settingsText(text, { members = [], hide = [], remove = [], add = [], home = "" } = {}) {
  let obj;
  try { obj = parseJsonc(text); } catch (e) { return { error: "invalid", detail: String(e?.message ?? e) }; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: "invalid", detail: "not an object" };
  const root = rootOf(obj, home);
  let out = text;
  for (const a of add) {
    const res = withFolders(out, { add: a, auto: members, root, home });
    if (res.error === "listed") continue;
    if (res.error) return { error: res.error };
    out = res.text;
  }
  for (const r of remove) {
    const res = withFolders(out, { remove: r, auto: members, root, home });
    if (res.error === "absent") continue;
    if (res.error) return { error: res.error };
    out = res.text;
  }
  const gone = new Set(remove.map(strip));
  const now = parseJsonc(out);
  const next = nextHidden(obj.hiddenProjects, { members: [...members, ...add].filter((p) => !gone.has(strip(p))), hide, drop: remove, root, home,
    folders: Array.isArray(now.folders) ? now.folders : [] });
  const same = Array.isArray(obj.hiddenProjects) ? JSON.stringify(next) === JSON.stringify(obj.hiddenProjects) : !next.length;
  if (!same) {
    const res = withKey(out, "hiddenProjects", next.length ? next : undefined);
    if (res.error) return { error: res.error };
    out = res.text;
  }
  return { text: out, changed: out !== text };
}

// --- Workspace details: name, group and mark color (the switcher's own rules for each) ---

// A typed mark color as written: "#rrggbb" in lower case, from "#RRGGBB" or "rrggbb"; null when it isn't six hex digits.
export function hexColor(v) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(v ?? "").trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

// A group as the switcher reads it (defs.js): trimmed, its spaces made one, 40 characters at most; "" for none.
const groupRead = (g) => (typeof g === "string" && g.trim() ? g.trim().replace(/\s+/g, " ").slice(0, 40) : "");

// The details the file says: { name (the switcher's: "name", else the id), group ("" for none), color (as written,
// null when absent) }; null when the text doesn't read.
export function detailsNow(text, id = "") {
  let obj;
  try { obj = parseJsonc(text); } catch { return null; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  return { name: String(obj.name || id), group: groupRead(obj.group), color: obj.color ? String(obj.color) : null };
}

// The group a typed name stands for, by the switcher's rule (arrange.js groupName: an existing group that matches
// but for case, else as typed, trimmed, 40 characters at most), and a word when that isn't what was typed.
// saved: the group as the file writes it: while the field says that, it stays exactly as written (a "clients"
// beside another workspace's "Clients" isn't changed until the field is). { group ("" for none), hint (null, or what
// the field shows under it) }.
export function groupHint(typed, names, saved = "") {
  const t = String(typed ?? "").trim().replace(/\s+/g, " ");
  if (saved && t.slice(0, 40) === saved) return { group: saved, hint: null };
  const group = t ? groupName(t, names) : "";
  if (!t) return { group, hint: null };
  if (names.includes(group) && group !== t) return { group, hint: `Joins the ${group} group.` };
  if (t.length > 40) return { group, hint: `Group names keep 40 characters: ${group}.` };
  return { group, hint: null };
}

// The Workspace details written into workspace.jsonc, from the text the draft was made on: name and color (withKey)
// and group (the switcher's withGroup, its note line and all; "" or null takes it out). A field left undefined isn't
// touched, so custom values stay as written. { text, changed } or { error: "invalid" | "edit" }.
export function detailsText(text, { name, group, color } = {}) {
  let out = text;
  for (const [key, value] of [["name", name], ["color", color]]) {
    if (value === undefined) continue;
    const res = withKey(out, key, value);
    if (res.error) return { error: res.error };
    out = res.text;
  }
  if (group !== undefined) {
    let before, next;
    try { before = parseJsonc(out); next = withGroup(out, group || null); } catch { return { error: "invalid" }; }
    // It has to read back as meant: the group as asked, every other key as it was.
    try {
      const back = parseJsonc(next), want = { ...before };
      if (group) want.group = group; else delete want.group;
      const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((x) => [x, o[x]]));
      if (sorted(back) !== sorted(want)) return { error: "edit" };
    } catch { return { error: "edit" }; }
    out = next;
  }
  return { text: out, changed: out !== text };
}

// The switcher's ask (workspaces.arrange) that follows a saved group: the menu's order with the workspace in its
// new group (null: none), every other workspace and group where it was (as the switcher's setGroup()).
export function groupAsk(defs, saved, id, group, at) {
  const next = (defs ?? []).map((d) => (d.id === id ? { ...d, group: group || null } : d));
  return { order: flatten(arrange(next, saved ?? {})), groups: { [id]: group || null }, at };
}

// The groups there are, for the Group field's choices: the switcher's (groupOf), in the menu's order.
export function groupNames(defs, saved) {
  return arrange((defs ?? []).filter((d) => groupOf(d)), saved ?? {}).filter((it) => it.group).map((it) => it.group);
}

// --- Root change: what a new root does to the workspace's folders, for the review before it's saved ---

// The root as workspace.jsonc writes it: with ~ for the home folder, else the full path.
export const rootEntry = (path, home) => folderEntry(path, "", home);
// An entry that moves with the root: written relative to it ("api", "."), not "~/…" or "/…".
const relative = (e) => typeof e === "string" && Boolean(e.trim()) && !/^(~$|~\/|\/)/.test(e.trim());

// A new root's preview, from the text the draft was made on. members: the workspace's folders now (full paths;
// while it has no "folders" list, what it finds in the old root, or [root] when the root is the project); added and
// removed: the draft's; hide: the paths the draft hides; to: the new root; next: what the workspace would find at
// the new root (only read without a "folders" list); real: path -> real path (two paths to one folder are one).
// Entries written relative to the root move with it, "~/…" and "/…" stay; a hidden entry moves as it's written,
// so a folder hidden by its name stays hidden under the new root. rows: [{ old, next, kind, hidden, same }]: kind
// "move" (its path changes), "keep" (a fixed path, or one added in this draft: unchanged), "gone" (found only at the
// old root), "new" (found only at the new one); same: the earlier row's path when two lead to one folder (its
// entry stays written; the sidebar shows one row). Also what the save needs: members (at the new root, one per
// folder), hide and removed (moved too), and counts. null when the text doesn't read.
export function rootChange(text, { members = [], added = [], removed = [], hide = [], to = "", next = [], real = {}, home = "" } = {}) {
  let obj;
  try { obj = parseJsonc(text); } catch { return null; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const from = rootOf(obj, home), dest = strip(to);
  const folders = Array.isArray(obj.folders) ? obj.folders.filter((x) => typeof x === "string" && x.trim()) : [];
  const auto = !folders.length;
  const go = new Map(); // old path -> new path, for what moves
  const set = (p, n) => { if (p && !go.has(p)) go.set(p, n); };
  if (auto) {
    for (const m of members.map(strip)) {
      if (m === from) set(m, dest);
      else if (from && m.startsWith(from + "/")) set(m, `${dest}/${m.slice(from.length + 1)}`);
    }
  } else for (const e of folders) if (relative(e)) set(entryPath(e, from, home), entryPath(e, dest, home));
  for (const e of Array.isArray(obj.hiddenProjects) ? obj.hiddenProjects : []) if (relative(e)) set(hiddenPath(e, from, home), hiddenPath(e, dest, home));
  const move = (p) => go.get(strip(p)) ?? strip(p);
  const out = new Set(removed.map(strip)), outNext = new Set([...out].map(move));
  const rows = [];
  if (auto) {
    const found = new Set(next.map(strip)), seen = new Set();
    for (const m of members.map(strip)) {
      if (out.has(m)) continue;
      const n = go.get(m);
      if (n && found.has(n)) { rows.push({ old: m, next: n, kind: "move" }); seen.add(n); } else rows.push({ old: m, next: null, kind: "gone" });
    }
    for (const n of next.map(strip)) if (!seen.has(n) && !outNext.has(n)) rows.push({ old: null, next: n, kind: "new" });
  } else {
    for (const e of folders) {
      const old = entryPath(e, from, home);
      if (out.has(old)) continue;
      rows.push(relative(e) ? { old, next: entryPath(e, dest, home), kind: "move" } : { old, next: old, kind: "keep" });
    }
  }
  for (const a of added) rows.push({ old: strip(a), next: strip(a), kind: "keep", added: true });
  const newHide = new Set([...hide].map(move));
  const key = (p) => strip(real?.[p] ?? p), first = new Map(), list = [];
  for (const r of rows) {
    r.hidden = r.kind === "gone" ? [...hide].map(strip).includes(r.old) : newHide.has(r.next) || Boolean(real?.[r.next] && newHide.has(key(r.next)));
    if (!r.next) continue;
    const k = key(r.next);
    if (first.has(k)) { r.same = first.get(k); continue; }
    first.set(k, r.next);
    if (!r.added) list.push(r.next);
  }
  const live = rows.filter((r) => r.next && !r.same);
  return {
    from, to: dest, auto, rows, members: list, hide: newHide, removed: [...outNext],
    moved: rows.filter((r) => r.old && r.next && r.old !== r.next).length,
    hidden: live.filter((r) => r.hidden).length,
    found: rows.filter((r) => r.kind === "new").length, lost: rows.filter((r) => r.kind === "gone").length,
    same: rows.filter((r) => r.same).length,
  };
}

// The save of a root change (rootChange()'s result): "root" set to the new one, then the draft's Projects choices
// at the new root (settingsText), so relative entries and their hidden entries stay together and fixed paths stay.
// { text, changed } or { error }.
export function rootText(text, change, { add = [], home = "" } = {}) {
  const res = withKey(text, "root", rootEntry(change.to, home));
  if (res.error) return res;
  const out = settingsText(res.text, { members: change.members, hide: change.hide, remove: change.removed, add, home });
  return out.error ? out : { text: out.text, changed: out.text !== text };
}

// The dialog's search: the rows whose name or path (also as ~/…) holds the words, in any case, in the list's order.
export function matchRows(rows, query, home = "") {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return rows;
  const h = home ? strip(home) : "";
  const tilde = (p) => (h && (p === h || p.startsWith(h + "/")) ? `~${p.slice(h.length)}` : p);
  return rows.filter((r) => [r.label, r.name, r.path, tilde(r.path)].some((x) => String(x ?? "").toLowerCase().includes(q)));
}

// The settings dialog's own read of the root (while the workspace finds its folders there) against what the
// workspace needs now: "scan" when it needs one and has none for this root (it started finding them there, a broken
// file fixed, or its root changed), "drop" when it no longer finds them there, "slow" once a read has taken slowMs
// (Retry is offered), else null. scan: { root, at, state, slow } or null.
export function scanDue(scan, { finds = false, root = "", now = 0, slowMs = 3000 } = {}) {
  if (!finds) return scan ? "drop" : null;
  if (!scan || scan.root !== root) return "scan";
  return scan.state === "loading" && !scan.slow && now - (scan.at ?? 0) >= slowMs ? "slow" : null;
}

// Repos only / Show all, over every row of the list (paths): the hidden set after it, once. "repos" hides each row
// that isn't a git repository (facts: path -> "g" a repository, "y" a folder, "n" missing; unknown counts as not
// one), "all" hides none. Paths outside the list keep what they had.
export function bulkHidden(hidden, paths, facts = {}, kind = "all") {
  const out = new Set(hidden);
  for (const p of paths) { if (kind === "repos" && facts[p] !== "g") out.add(p); else out.delete(p); }
  return out;
}

// The +'s picker, with the dialog's choices: every member of the workspace in its order, ticked while Projects
// shows it (a tick hides or shows its row, nothing else), then, under Add to workspace, the root's folders that
// aren't members (while "folders" lists them, or the root is the project itself: else every one is a member). wanted: { path: true | false } for
// clicks sent and not in the file yet (shown as asked). { rows: [{ path, label, on }], add: [{ path, label }] }.
export function pickerRows(ws, members, hidden = new Set(), wanted = {}) {
  const listed = members.map(strip);
  const rows = projectRows(listed).map((r) => ({ path: r.path, label: r.label, on: r.path in wanted ? Boolean(wanted[r.path]) : !isHidden(r.path, hidden, ws?.real) }));
  const root = ws?.root ? strip(ws.root) : "";
  const have = new Set([...listed, ...listed.map((p) => strip(ws?.real?.[p] ?? p))]);
  const explicit = Boolean(ws?.folders?.length);
  const add = explicit && root ? (ws.children ?? []).map((c) => `${root}/${c}`).filter((p) => p !== root && !have.has(p)).map((path) => ({ path, label: base(path) })) : [];
  return { rows, add };
}

// A project row's right-click menu: [{ id, label, icon, sep?, danger?, disabled?, tip? }]. f: { git (a repository),
// missing (its folder is gone), broken (workspace.jsonc doesn't read: Hide and Remove are refused), pull (Pull is
// offered: behind on a named branch with an upstream), status (its git status is read: Refresh status), last (the
// workspace's only folder: Remove asks, then offers Hide instead), busy ("pull" or "fetch" runs for it) }.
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
  items.push({ id: "hide", label: "Hide from Projects", icon: "mods/ws-switcher/eye-off.svg", sep: true, disabled: Boolean(f.broken),
    tip: f.broken ? "workspace.jsonc has an error: fix it first" : "Only its row here goes: the workspace menu, Agents and Specs keep it. Show it again from + or Workspace settings" });
  items.push({ id: "remove", label: "Remove from workspace…", icon: "mods/ws-agents/trash.svg", danger: true, disabled: Boolean(f.broken),
    tip: f.broken ? "workspace.jsonc has an error: fix it first" : "Takes it out of the workspace's folders, after asking; nothing on disk changes" });
  return items;
}

// The confirmation before a folder leaves the workspace: { title, body, button, hide }. hide: the only folder,
// which stays (an empty "folders" would mean finding folders in the root again): the button hides its row instead.
export function removeWords({ label, ws, last = false } = {}) {
  if (last) return { title: `${label} is ${ws}'s only folder`, hide: true, button: "Hide from Projects",
    body: `Removing it would leave ${ws} with no folders, and Herdr would go back to finding them in its root on its own, so it stays. You can hide its row from Projects instead.` };
  return { title: `Remove ${label} from ${ws}?`, hide: false, button: "Remove from workspace",
    body: `It leaves ${ws}'s workspace menu, its agent grouping and its repos in Specs. Its files stay on disk. To take only its row out of Projects, hide it instead.` };
}
// The popup's height: its title row, 31 px a row, 9 px a separator, the padding.
export const menuHeight = (items) => 10 + 24 + items.length * 31 + items.filter((it) => it.sep).length * 9;

// --- Git status, fetch and Pull (S3) ---

// One project's refs, read in one sh run (ref-only: no index or worktree scan): its git common dir, its branch
// (or "\u0001detached"), its upstream (or "\u0001none") and "ahead<TAB>behind" against it. The script's own text
// is STATUS_SH; this reads what it printed. null: not a repository (or the run failed).
export const STATUS_SH = 'cd "$1" || exit 1; git rev-parse --path-format=absolute --git-common-dir || exit 1; '
  + 'git symbolic-ref -q --short HEAD || echo "\x01detached"; '
  + 'git rev-parse --abbrev-ref --symbolic-full-name "@{upstream}" 2>/dev/null || echo "\x01none"; '
  + 'git rev-list --left-right --count "HEAD...@{upstream}" 2>/dev/null || echo "0 0"';
export function parseStatus(stdout) {
  const lines = String(stdout ?? "").split("\n");
  if (lines.length < 4 || !lines[0]) return null;
  const detached = lines[1] === "\x01detached", none = lines[2] === "\x01none";
  const [ahead, behind] = lines[3].trim().split(/\s+/).map((n) => Number(n) || 0);
  return { common: lines[0].replace(/\/+$/, ""), branch: detached ? null : lines[1], upstream: none ? null : lines[2], ahead: ahead || 0, behind: behind || 0 };
}

// The 5-minute background fetch: once per repository (git common dir), FETCH_GAP after its last try, whatever
// came of it. A non-interactive run with a time limit: no password or host-key question can hang it.
export const FETCH_GAP = 5 * 60 * 1000;
export const FETCH_SH = 'cd "$1" || exit 1; GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o BatchMode=yes" git fetch --quiet';
export const fetchDue = (rec, now, gap = FETCH_GAP) => !rec || !(now - (rec.at ?? 0) >= 0 && now - (rec.at ?? 0) < gap);
// The repositories to fetch now: each common dir once, with the first project in it as where to run.
// rows: [{ path, status }] in the list's order; fetches: common -> { at, ok, failed }.
export function dueRepos(rows, fetches, now, gap = FETCH_GAP) {
  const out = new Map();
  for (const r of rows) {
    const c = r.status?.common;
    if (!c || out.has(c) || !fetchDue(fetches[c], now, gap)) continue;
    out.set(c, r.path);
  }
  return [...out].map(([common, cwd]) => ({ common, cwd }));
}

// "3 min ago", "2 h ago", "just now".
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

// What a row's tail shows: the branch ("detached" without one), ↑N, ↓N (only above 0) and a quiet ✓ when both are
// 0, there's an upstream and a fetch has worked this session (so it's known, not assumed).
export function tailOf(s, fetch) {
  if (!s) return null;
  const branch = s.branch ?? "detached";
  const ahead = s.branch && s.upstream ? s.ahead : 0, behind = s.branch && s.upstream ? s.behind : 0;
  const check = Boolean(s.branch && s.upstream && !ahead && !behind && fetch?.ok);
  return { branch, ahead, behind, check };
}
// Pull is offered: behind on a named branch with an upstream.
export const pullOffered = (s) => Boolean(s?.branch && s.upstream && s.behind > 0);

// The tooltip's fetch line.
export function fetchWord(s, fetch, now, { git = true } = {}) {
  if (!git) return "Not a git repository";
  if (s && !s.upstream && s.branch) return "No upstream branch";
  if (fetch?.failed && (!fetch.ok || fetch.at > fetch.ok)) return "Couldn't fetch";
  if (fetch?.ok) return `Fetched ${ago(now - fetch.ok)}`;
  return "Not fetched yet";
}
// The tooltip's status line: "main · 2 ahead · 3 behind".
export function statusWords(s) {
  if (!s) return "";
  const t = tailOf(s, null);
  return [t.branch, t.ahead ? `${t.ahead} ahead` : "", t.behind ? `${t.behind} behind` : "", s.branch && s.upstream && !t.ahead && !t.behind ? `even with ${s.upstream}` : ""].filter(Boolean).join(" · ");
}

// Pull's toast.
export const pulledTitle = (name, n) => (n > 0 ? `Updated ${name} (${n} commit${n === 1 ? "" : "s"})` : `${name} is already up to date`);
// Why a fast-forward was refused, in a line: git's own reason, shortened where it's one we know.
export function pullWhy(stderr, { branch = "", upstream = "" } = {}) {
  const text = String(stderr ?? "");
  if (/not possible to fast-forward|diverg/i.test(text)) return `Can't fast-forward: ${branch || "this branch"} and ${upstream || "its upstream"} have diverged`;
  if (/would be overwritten|uncommitted changes|unstaged changes|commit your changes or stash/i.test(text)) return "Uncommitted changes would be overwritten";
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !/^hint:/i.test(l)) ?? "";
  return line.replace(/^(error|fatal):\s*/i, "") || "Pull failed";
}
// Hand to agent after a refused Pull: what the agent is told.
export function pullHandMessage({ name, path, branch, upstream, why }) {
  return [
    `Pull ${upstream} into ${branch} in ${name} (${path}). Pull in the sidebar tried a fast-forward and git refused it, so nothing is changed yet: ${why}.`,
    `Bring ${upstream} in: fetch, then merge it (or rebase onto it if this branch was never pushed), keeping what each side meant and any uncommitted work (don't reset, check out or delete it; stash only if you put it back).`,
    "Resolve any conflicts and commit. Don't push.",
  ].join("\n");
}
