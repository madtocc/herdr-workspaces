// Specs: Decisions. The rules herdr-ws-spec (bin/herdr-ws-spec) reads and writes decisions by,
// with no imports, so `node` can test them. Nothing here touches the disk or runs git: the CLI
// hands it file text and git's answers.
//
// A decision is a Markdown file in a decisions folder: a repo's (docs/adr by default, per repo in
// workspace.jsonc's "decisions"."folders") or the workspace's own ("dir"). It's read as it was
// written, with front matter or without (a status line, bold bullets). Its id comes from its file
// name and its title line, kept as written (ADR-004 stays three digits), and carries its home:
// api/ADR-004 for the repo api, acme/ADR-004 for the workspace acme. What Herdr keeps beside the
// files (covers proposed and accepted, who proposed and accepted a file with no front matter) is
// .herdr.json in the same folder; a file's own front matter wins over it.

// ---------------------------------------------------------------------------------------------
// JSONC (workspace.jsonc, settings.jsonc)

// The text with // and /* */ comments blanked to spaces (line breaks kept), strings untouched, so
// indexes into it are indexes into the text.
export function blankComments(text) {
  const s = String(text ?? "");
  let out = "";
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else if (s.startsWith("//", i)) {
      let e = s.indexOf("\n", i);
      if (e < 0) e = s.length;
      out += " ".repeat(e - i);
      i = e;
    } else if (s.startsWith("/*", i)) {
      let e = s.indexOf("*/", i + 2);
      e = e < 0 ? s.length : e + 2;
      out += s.slice(i, e).replace(/[^\n]/g, " ");
      i = e;
    } else { out += c; i++; }
  }
  return out;
}

// JSON with comments and trailing commas. Throws as JSON.parse does.
export function parseJsonc(text) {
  const b = blankComments(text);
  let out = "";
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      out += b.slice(i, j + 1);
      i = j;
    } else if (c === ",") {
      let j = i + 1;
      while (j < b.length && /\s/.test(b[j])) j++;
      if (b[j] !== "}" && b[j] !== "]") out += c;
    } else out += c;
  }
  return JSON.parse(out);
}

// The master switch: Settings > Features' "specs" in ~/.herdr/settings.jsonc. On unless false;
// a file that can't be read leaves it on, as every feature.
export function masterOn(settingsText) {
  if (settingsText == null || !String(settingsText).trim()) return true;
  try { return parseJsonc(settingsText)?.features?.specs !== false; } catch { return true; }
}

// ---------------------------------------------------------------------------------------------
// The workspace's "decisions" block

export const DEFAULT_FOLDER = "docs/adr";
export const ACCEPT_MODES = ["you", "agent"];
export const KEEP_MODES = ["in", "out"];

// What workspace.jsonc says about Specs. cfg: the parsed file. at: { id, wsDir, root, home }.
// No block: off. A block that isn't an object, or an accept/keep Herdr doesn't know: on with the
// defaults, and configError says what's wrong.
export function readBlock(cfg, at = {}) {
  const raw = cfg && typeof cfg === "object" ? cfg.decisions : undefined;
  if (raw === undefined) return { on: false };
  const errors = [];
  const ok = raw !== null && typeof raw === "object" && !Array.isArray(raw);
  if (!ok) errors.push('"decisions" isn\'t an object');
  const b = ok ? raw : {};
  let accept = "you", keep = "in";
  if (b.accept !== undefined) {
    if (ACCEPT_MODES.includes(b.accept)) accept = b.accept;
    else errors.push(`"accept" is ${JSON.stringify(b.accept)}, not "you" or "agent"`);
  }
  if (b.keep !== undefined) {
    if (KEEP_MODES.includes(b.keep)) keep = b.keep;
    else errors.push(`"keep" is ${JSON.stringify(b.keep)}, not "in" or "out"`);
  }
  const folders = {};
  if (b.folders !== undefined) {
    if (b.folders && typeof b.folders === "object" && !Array.isArray(b.folders)) {
      for (const [k, v] of Object.entries(b.folders)) {
        if (typeof v === "string" && v.trim()) folders[k] = v.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
        else errors.push(`"folders"."${k}" isn't a folder`);
      }
    } else errors.push('"folders" isn\'t an object');
  }
  let dir = `${at.wsDir ?? ""}/decisions`, dirRaw = null;
  if (b.dir !== undefined) {
    if (typeof b.dir === "string" && b.dir.trim()) {
      dirRaw = b.dir.trim();
      dir = resolveDir(dirRaw, at);
    } else errors.push('"dir" isn\'t a folder');
  }
  return { on: true, accept, keep, folders, dir, dirRaw, ...(errors.length ? { configError: errors.join("; ") } : {}) };
}

// "dir": ~ or absolute as written, else under the workspace's root.
export function resolveDir(d, at = {}) {
  const home = at.home ?? "";
  let p = d === "~" ? home : d.startsWith("~/") ? home + d.slice(1) : d;
  if (!p.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(p)) p = `${(at.root ?? "").replace(/\/+$/, "")}/${p.replace(/^\.\/+/, "")}`;
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

// A repo's name: the basename of its path as workspace.jsonc lists it.
export const repoName = (path) => String(path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// A repo's decisions folder, relative to its checkout.
export const repoFolder = (block, name) => block?.folders?.[name] ?? DEFAULT_FOLDER;

// workspace.jsonc's text with the decisions block added (keep: "out" adds that line), the rest of
// the file as it was: comments, trailing commas and the other keys' text. Returns { text } with
// the new text, { text: same, already: true } when there's a block already, or { error } when the
// file can't be changed safely (it doesn't parse, isn't an object, or the edit doesn't read back).
export function withDecisionsBlock(text, { keep = "in" } = {}) {
  const s = String(text ?? "");
  let was;
  try { was = parseJsonc(s); } catch (e) { return { error: `doesn't parse: ${e.message}` }; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return { error: "isn't an object" };
  if (Object.prototype.hasOwnProperty.call(was, "decisions")) return { text: s, already: true };
  const b = blankComments(s);
  const open = b.search(/\S/), close = b.search(/\}\s*$/);
  if (open < 0 || b[open] !== "{" || close < 0) return { error: "isn't an object" };
  // The last thing in the object before its }: a value, a trailing comma, or the { itself.
  let last = close - 1;
  while (last > open && /\s/.test(b[last])) last--;
  const comma = b[last] === "{" || b[last] === "," ? "" : ",";
  // Indent as the file's first key is.
  const m = /\n([ \t]+)"/.exec(s.slice(open, close));
  const ind = m ? m[1] : "  ";
  const value = keep === "out" ? `{ "keep": "out" }` : "{}";
  const between = s.slice(last + 1, close).replace(/[ \t\r\n]+$/, "");
  const next = `${s.slice(0, last + 1)}${comma}${between}\n${ind}"decisions": ${value}\n${s.slice(close)}`;
  let now;
  try { now = parseJsonc(next); } catch { return { error: "the edit wouldn't read back" }; }
  const { decisions, ...rest } = now;
  if (JSON.stringify(rest) !== JSON.stringify(was)) return { error: "the edit wouldn't read back" };
  if (JSON.stringify(decisions) !== (keep === "out" ? '{"keep":"out"}' : "{}")) return { error: "the edit wouldn't read back" };
  return { text: next };
}

// ---------------------------------------------------------------------------------------------
// Which files, and their ids

// Not decisions: _*.md, README.md, index.md, and anything that isn't .md.
export function isDecisionFile(name) {
  const n = String(name);
  return /\.md$/i.test(n) && !n.startsWith("_") && !n.startsWith(".") && !/^(readme|index)\.md$/i.test(n);
}
// The folder's template: an underscore file with "template" in its name (_TEMPLATE.md).
export const isTemplateFile = (name) => /^_.*template.*\.md$/i.test(String(name));

// The id a file name gives: ADR-004-queue.md is ADR-004, 0004-queue.md is 0004 (a number alone).
export function idFromName(name) {
  const n = String(name).replace(/\.md$/i, "");
  const m = /^([A-Za-z]+-\d+)(?=$|[-_. ])/.exec(n) || /^(\d+)(?=$|[-_. ])/.exec(n);
  return m ? m[1] : null;
}

// A title line: "# ADR-004 — Title", "# ADR-004: Title", "# ADR-004 - Title", "# 4. Title",
// or "# Title". { id, title } (id null when the line names none).
export function parseTitleLine(line) {
  const t = String(line ?? "").replace(/^#+\s*/, "").trim();
  let m = /^([A-Za-z]+-\d+)\s*(?:[—–:]|\s-\s|-\s|\s-)\s*(.*)$/.exec(t);
  if (m) return { id: m[1], title: m[2].trim() };
  m = /^([A-Za-z]+-\d+)$/.exec(t);
  if (m) return { id: m[1], title: "" };
  m = /^(\d+)\s*(?:[.:—–]|\s-\s)\s*(.*)$/.exec(t);
  if (m) return { id: m[1], title: m[2].trim() };
  return { id: null, title: t };
}

// An id Herdr puts in instructions and command lines: letters, digits, . _ -, starting with a letter or digit.
export const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// A title as agents are shown it: one line, at most 120 characters.
export function shortTitle(t, max = 120) {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

// A bare number is ADR-<number> as written: 0004 is ADR-0004.
export const fullLocal = (id) => (/^\d+$/.test(String(id)) ? `ADR-${id}` : String(id));

// Do a file name's id and a title line's id name the same decision? Same text (case aside), or a
// bare number on one side that's the other's number (adr-tools' "# 4. Title" in 0004-title.md).
export function sameId(a, b) {
  if (!a || !b) return true;
  if (String(a).toLowerCase() === String(b).toLowerCase()) return true;
  const num = (x) => /^\d+$/.test(x) ? x : null;
  const tail = (x) => (/-(\d+)$/.exec(x) || [])[1] ?? null;
  const na = num(a), nb = num(b);
  if (na && nb) return Number(na) === Number(nb);
  if (na) return tail(b) !== null && (tail(b) === na || Number(tail(b)) === Number(na) && !/^0/.test(na));
  if (nb) return tail(a) !== null && (tail(a) === nb || Number(tail(a)) === Number(nb) && !/^0/.test(nb));
  return false;
}

// ---------------------------------------------------------------------------------------------
// Statuses

// The first word Herdr reads, and what it means.
export const STATUS_WORDS = {
  proposed: "proposed", accepted: "accepted", deferred: "deferred",
  declined: "declined", rejected: "declined",
  replaced: "replaced", superseded: "replaced", deprecated: "replaced",
};
export const STATUSES = ["proposed", "accepted", "deferred", "declined", "replaced"];

// A status value's first word, its status, and the prose after it.
export function readStatus(value) {
  const v = String(value ?? "").trim();
  const m = /^\**\s*([A-Za-z][A-Za-z-]*)/.exec(v);
  const word = m ? m[1].toLowerCase() : "";
  return { word, status: STATUS_WORDS[word] ?? null, text: v };
}

// "superseded by [ADR-011](ADR-011-outbox.md)": the link's text and target, or a bare id after "by".
export function readReplacedBy(value) {
  const v = String(value ?? "");
  let m = /\bby\s+\[([^\]]+)\]\(([^)\s]+)\)/i.exec(v);
  if (m) return { text: m[1].trim(), file: m[2].trim() };
  m = /\bby\s+`?([A-Za-z0-9/_-]+-\d+)`?/i.exec(v);
  if (m) return { text: m[1], file: null };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Front matter (simple YAML: key: value, lists as "- item" lines or [a, b])

export function splitFront(text) {
  const s = String(text ?? "");
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(s);
  if (!m) return null;
  return { head: m[1], body: s.slice(m[0].length), end: m[0].length };
}

function yamlScalar(raw) {
  let v = String(raw ?? "").trim();
  if (v.startsWith('"')) { try { return JSON.parse(v.replace(/\s+#.*$/, "")); } catch { return v.slice(1, v.lastIndexOf('"') > 0 ? v.lastIndexOf('"') : undefined); } }
  if (v.startsWith("'")) { const e = v.indexOf("'", 1); return (e > 0 ? v.slice(1, e) : v.slice(1)).replace(/''/g, "'"); }
  const hash = v.search(/(^|\s)#/);
  if (hash >= 0) v = v.slice(0, hash).trim();
  if (v === "" || v === "null" || v === "~") return null;
  return v;
}

export function parseFront(head) {
  const out = {};
  const lines = String(head ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = m[1], rest = m[2];
    const inline = /^\[(.*)\]\s*(#.*)?$/.exec(rest.trim());
    if (inline) { out[key] = inline[1].split(",").map(yamlScalar).filter((x) => x != null && x !== ""); continue; }
    if (yamlScalar(rest) === null && i + 1 < lines.length && /^\s*-\s/.test(lines[i + 1])) {
      const list = [];
      while (i + 1 < lines.length && /^\s*-\s/.test(lines[i + 1])) list.push(yamlScalar(lines[++i].replace(/^\s*-\s/, "")));
      out[key] = list.filter((x) => x != null && x !== "");
      continue;
    }
    out[key] = yamlScalar(rest);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// One decision file

// A body's status line: the `status:` value of a "- **Status:** x", "- Status: x", "**Status:** x"
// or "Status: x" line, or the first line under a "## Status" heading. { index, line, label, value }
// where label is the line up to the value, so a rewrite keeps it byte for byte.
export function findStatusLine(body) {
  const lines = String(body ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = /^(\s*(?:[-*]\s+)?(?:\*\*|__)?status(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*)(.*?)(\r?)$/i.exec(l);
    if (m) return { index: i, line: l, label: m[1], value: m[2], cr: m[3] };
    if (/^#{1,6}\s+status\s*$/i.test(l.trim())) {
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].trim()) continue;
        if (/^#/.test(lines[j])) break;
        const n = /^(\s*(?:[-*]\s+)?)(.*?)(\r?)$/.exec(lines[j]);
        return { index: j, line: lines[j], label: n[1], value: n[2], cr: n[3] };
      }
    }
  }
  return null;
}

// A bullet or line "Label: value" in the body (Replaces, Date…), value as written.
function bodyField(body, label) {
  const re = new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*|__)?${label}(?:\\*\\*|__)?\\s*:\\s*(?:\\*\\*|__)?\\s*(.*?)\\s*$`, "i");
  for (const l of String(body ?? "").split(/\r?\n/)) { const m = re.exec(l); if (m) return m[1]; }
  return null;
}

// The first heading line (# …) of a body.
function titleLineOf(body) {
  for (const l of String(body ?? "").split(/\r?\n/)) {
    if (/^#\s/.test(l)) return l;
    if (/^#{2,}\s/.test(l)) return null;
  }
  return null;
}

// A decision file, read: { localId, title, status, statusWord, statusText, front (or null),
// covers, replaces, replacedBy {text, file} | null, proposed_by, …, error }. error says why it
// can't be read (then the rest is whatever was found). name: the file's name; text: its text.
export function parseDecision(name, text) {
  const s = String(text ?? "");
  const fm = splitFront(s);
  const front = fm ? parseFront(fm.head) : null;
  const body = fm ? fm.body : s;
  const fromName = idFromName(name);
  const tl = titleLineOf(body);
  const fromTitle = tl ? parseTitleLine(tl) : { id: null, title: "" };
  // Front matter that opens on the first line and never closes: the file can't be read as meant.
  const unclosed = !fm && /^---[ \t]*\r?\n/.test(s);
  const out = {
    name, front: front ? true : false, localId: null, title: "", status: null, statusWord: "", statusText: "",
    covers: [], replaces: null, replacedBy: null,
    proposed_by: null, proposed_at: null, accepted_by: null, accepted_at: null, card: null, error: null,
  };
  // The id: front matter's, else the title line's, else the file name's; written as a full id
  // (api/ADR-0003) it's the part after the slash.
  let fmId = front?.id ? String(front.id) : null;
  if (fmId && fmId.includes("/")) fmId = fmId.slice(fmId.lastIndexOf("/") + 1);
  const ids = [fmId, fromTitle.id, fromName].filter(Boolean);
  out.localId = ids.length ? fullLocal(fmId ?? (fromTitle.id && !/^\d+$/.test(fromTitle.id) ? fromTitle.id : fromName ?? fromTitle.id)) : null;
  out.title = (front?.title ? String(front.title) : "") || fromTitle.title || String(name).replace(/\.md$/i, "").replace(/^([A-Za-z]+-)?\d+[-_ ]*/, "").replace(/[-_]+/g, " ").trim();
  if (unclosed) {
    out.error = "The front matter that opens on line 1 never closes (no second --- line)";
  } else if (fromName && fromTitle.id && !sameId(fromName, fromTitle.id)) {
    out.error = `The file name says ${fullLocal(fromName)} and its title line says ${fullLocal(fromTitle.id)}`;
  } else if (fmId && fromName && !sameId(fromName, fmId)) {
    out.error = `The file name says ${fullLocal(fromName)} and its front matter says ${fmId}`;
  } else if (!out.localId) {
    out.error = "Neither its file name nor its title line has an id (ADR-0001 or 0001)";
  } else if (!SAFE_ID.test(out.localId)) {
    out.error = `Its id ${JSON.stringify(out.localId.slice(0, 40))} isn't one Herdr can use (letters, digits, . _ -)`;
  }
  // The status.
  let value = null;
  if (front && front.status != null) value = String(front.status);
  else { const line = findStatusLine(body); if (line) value = line.value; }
  if (value == null || !String(value).trim()) {
    out.error ??= "It has no status line";
  } else {
    const st = readStatus(value);
    out.statusWord = st.word;
    out.statusText = st.text;
    out.status = st.status;
    if (!st.status) out.error ??= `Its status word "${st.word || st.text}" isn't one Herdr knows (proposed, accepted, deferred, declined, replaced)`;
  }
  if (out.status === "replaced") out.replacedBy = readReplacedBy(value);
  if (front) {
    out.covers = Array.isArray(front.covers) ? front.covers.map(String) : front.covers ? [String(front.covers)] : [];
    out.replaces = front.replaces ? String(front.replaces) : null;
    if (front.replaced_by) out.replacedBy = { text: String(front.replaced_by), file: null };
    for (const k of ["proposed_by", "proposed_at", "accepted_by", "accepted_at", "card"]) out[k] = front[k] != null ? String(front[k]) : null;
  } else {
    const r = bodyField(body, "replaces");
    if (r) out.replaces = (/\[([^\]]+)\]/.exec(r) || [null, r])[1].replace(/`/g, "").trim();
  }
  return out;
}

// The body a detail shows: front matter and the title line out, trimmed.
export function bodyText(text) {
  const fm = splitFront(text);
  const body = fm ? fm.body : String(text ?? "");
  const lines = body.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim());
  if (i >= 0 && /^#\s/.test(lines[i])) lines.splice(i, 1);
  return lines.join("\n").trim();
}

// ---------------------------------------------------------------------------------------------
// .herdr.json

export function parseHerdrJson(text) {
  if (text == null) return { decisions: {} };
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== "object" || Array.isArray(j)) return { decisions: {}, error: "it isn't a JSON object" };
    const d = j.decisions && typeof j.decisions === "object" && !Array.isArray(j.decisions) ? j.decisions : {};
    return { decisions: d };
  } catch (e) { return { decisions: {}, error: String(e.message ?? e) }; }
}

export function herdrJsonText(decisions) {
  return JSON.stringify({ version: 1, decisions }, null, 2) + "\n";
}

// One entry's covers split into accepted (in force for check) and proposed (waiting for the person).
export function coversOf(entry) {
  const list = Array.isArray(entry?.covers) ? entry.covers.filter((c) => c && typeof c.glob === "string") : [];
  return {
    accepted: list.filter((c) => c.state === "accepted").map((c) => c.glob),
    proposed: list.filter((c) => c.state !== "accepted").map((c) => ({ glob: c.glob, why: c.why ?? null, by: c.by ?? null, at: c.at ?? null })),
  };
}

// Entries for one decision from more than one .herdr.json (its folder's, and the workspace folder's
// by full id): covers joined (accepted wins over proposed for one glob), other fields first found.
export function mergeEntries(...entries) {
  const got = entries.filter((e) => e && typeof e === "object");
  if (!got.length) return null;
  const out = {};
  const covers = new Map();
  for (const e of got) {
    for (const [k, v] of Object.entries(e)) if (k !== "covers" && out[k] == null && v != null) out[k] = v;
    for (const c of Array.isArray(e.covers) ? e.covers : []) {
      if (!c || typeof c.glob !== "string") continue;
      const had = covers.get(c.glob);
      if (!had || (had.state !== "accepted" && c.state === "accepted")) covers.set(c.glob, c);
    }
  }
  out.covers = [...covers.values()];
  return out;
}

// The entry with these globs proposed (once each; one already there keeps its state).
export function proposeCovers(entry, globs, { why, by, at }) {
  const e = { ...(entry ?? {}) };
  const list = Array.isArray(e.covers) ? [...e.covers] : [];
  for (const g of globs) if (!list.some((c) => c.glob === g)) list.push({ glob: g, state: "proposed", why: why ?? null, by: by ?? null, at });
  e.covers = list;
  return e;
}
export function acceptCovers(entry, { by, at, globs = null }) {
  const e = { ...(entry ?? {}) };
  e.covers = (Array.isArray(e.covers) ? e.covers : []).map((c) =>
    c.state !== "accepted" && (!globs || globs.includes(c.glob)) ? { ...c, state: "accepted", accepted_by: by, accepted_at: at } : c);
  return e;
}
export function dropCover(entry, glob) {
  const e = { ...(entry ?? {}) };
  const before = Array.isArray(e.covers) ? e.covers : [];
  e.covers = before.filter((c) => c.glob !== glob);
  return { entry: e, dropped: before.length - e.covers.length };
}

// ---------------------------------------------------------------------------------------------
// Globs: ** any folders, * within one name, ? one character. A glob with none of them names a file
// or a folder (and everything under it). A workspace decision's glob names its repo: api:src/**.

export function globRegex(glob) {
  const g = String(glob).replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
  if (!/[*?]/.test(g)) {
    const p = g.replace(/\/+$/, "").replace(/[.+^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${p}(?:/.*)?$`);
  }
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      i++;
      if (g[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

// A glob's repo and its glob inside it: "api:src/**" is { repo: "api", glob: "src/**" }.
export function splitGlob(g) {
  const m = /^([A-Za-z0-9._-]+):(?!\/\/)(.+)$/.exec(String(g));
  return m && !/^[A-Za-z]$/.test(m[1]) ? { repo: m[1], glob: m[2] } : { repo: null, glob: String(g) };
}

// Does a decision cover this file? repo: the file's repo name; rel: its path in the repo (/ apart).
// A repo decision covers its own repo's files; a workspace decision the repo each glob names.
export function covers(decision, repo, rel) {
  const path = String(rel).replace(/\\/g, "/").replace(/^\.\/+/, "");
  for (const raw of decision.covers ?? []) {
    const { repo: named, glob } = splitGlob(raw);
    const home = decision.repo ? decision.repo : named;
    if (decision.repo && named && named !== decision.repo) continue;
    if (!home || home !== repo) continue;
    if (globRegex(glob).test(path)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Numbering a new decision

// The next id in a folder: the prefix and width its ids use (ADR-004 → ADR-005; 0007 → ADR-0008
// in a folder of numbered files), ADR-0001 in an empty folder. ids: the local ids there; names: the
// file names (to name the new file as they are).
export function nextId(ids, names = []) {
  let prefix = "ADR-", width = 4, max = 0, bareNames = false;
  const nums = [];
  for (const id of ids) {
    const m = /^([A-Za-z]+-)?(\d+)$/.exec(String(id));
    if (!m) continue;
    nums.push({ prefix: m[1] ?? "ADR-", digits: m[2] });
  }
  if (nums.length) {
    const count = (f) => nums.reduce((m, n) => m.set(f(n), (m.get(f(n)) ?? 0) + 1), new Map());
    const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
    prefix = top(count((n) => n.prefix));
    width = top(count((n) => n.digits.length));
    max = Math.max(...nums.map((n) => Number(n.digits)));
  }
  const named = names.filter(isDecisionFile);
  if (named.length) bareNames = named.filter((n) => /^\d/.test(n)).length > named.length / 2;
  const digits = String(max + 1).padStart(width, "0");
  return { id: `${prefix}${digits}`, fileId: bareNames ? digits : `${prefix}${digits}` };
}

export function slugOf(title, max = 48) {
  return String(title ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "") || "decision";
}

// ---------------------------------------------------------------------------------------------
// Writing a new decision

const today = (at) => String(at).slice(0, 10);

// A new decision's file with front matter (no template in the folder).
export function newFileText({ id, title, by, at, covers = [], replaces = null, card = null, why = null }) {
  const lines = ["---", `id: ${id}`, `title: ${yamlQuote(title)}`, "status: proposed", `proposed_by: ${yamlQuote(by)}`, `proposed_at: ${at}`];
  if (card) lines.push(`card: ${card}`);
  if (covers.length) { lines.push("covers:"); for (const c of covers) lines.push(`  - ${yamlQuote(c)}`); }
  if (replaces) lines.push(`replaces: ${replaces}`);
  lines.push("---", "", why ? String(why).trim() : "What was decided, in a paragraph.", "", "## Why", "", "## What it weighed", "");
  return lines.join("\n");
}

function yamlQuote(v) {
  const s = String(v ?? "");
  return /^[A-Za-z0-9_./~@(][^:#"'{}\[\]\n]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|-?[0-9.]+)$/i.test(s) ? s : JSON.stringify(s);
}

// A new decision from the folder's template: its title line with the id and title (the template's
// separator kept), its status line set to proposed, its date lines to today, <title> filled in.
export function fromTemplate(template, { id, title, at, replaces = null }) {
  const lines = String(template).replace(/\r\n/g, "\n").split("\n");
  let titled = false, statused = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!titled && /^#\s/.test(l)) {
      const m = /^#\s+\S+?\s*([—–:]|\s-\s)\s*.*$/.exec(l);
      const sep = m ? m[1].trim() : "—";
      lines[i] = `# ${id} ${sep === ":" ? ":" : sep} ${title}`.replace(" : ", ": ");
      titled = true;
      continue;
    }
    if (!statused) {
      const m = /^(\s*(?:[-*]\s+)?(?:\*\*|__)?status(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*)(.*)$/i.exec(l);
      if (m) { lines[i] = `${m[1]}proposed`; statused = true; continue; }
    }
    if (/^(\s*(?:[-*]\s+)?(?:\*\*|__)?date(?:\*\*|__)?\s*:)/i.test(l)) lines[i] = l.replace(/YYYY-MM-DD|\d{4}-\d{2}-\d{2}/, today(at));
    if (replaces && /^(\s*(?:[-*]\s+)?(?:\*\*|__)?(?:related|replaces)(?:\*\*|__)?\s*:)/i.test(l) && /replaces/i.test(l)) lines[i] = l.replace(/:\s*.*$/, `: ${replaces}`);
    lines[i] = lines[i].replace(/<title>/gi, title);
  }
  let text = lines.join("\n");
  if (!titled) text = `# ${id} — ${title}\n\n${text}`;
  if (!statused) text = text.replace(/^(# .*\n)/, `$1\n- **Status:** proposed\n`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// Rewriting a status: the person's own act (accept, decline, reopen, and replaced on the old one
// when its replacement is accepted). Front matter: status, accepted_by and accepted_at (and
// replaced_by) set, the rest as it was. No front matter: only the status line's first word, with
// the date after it ("accepted (2026-12-02)"); the rest of the file byte for byte.
export function rewriteStatus(text, status, { by = null, at, replacedBy = null } = {}) {
  const s = String(text);
  const fm = splitFront(s);
  const date = today(at);
  if (fm) {
    const nl = /\r\n/.test(fm.head) ? "\r\n" : "\n";
    let lines = fm.head.split(/\r?\n/);
    const set = (key, value, after) => {
      const i = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
      if (value == null) { if (i >= 0) lines.splice(i, 1); return; }
      if (i >= 0) {
        const comment = /(\s+#.*)$/.exec(lines[i].slice(lines[i].indexOf(":") + 1));
        lines[i] = `${key}: ${value}${comment && key === "status" ? comment[1] : ""}`;
        return;
      }
      const j = after ? lines.findIndex((l) => new RegExp(`^${after}\\s*:`).test(l)) : -1;
      lines.splice(j >= 0 ? j + 1 : lines.length, 0, `${key}: ${value}`);
    };
    set("status", status);
    if (status === "accepted") { set("accepted_by", yamlQuote(by ?? "you"), "status"); set("accepted_at", date, "accepted_by"); }
    if (status === "proposed") { set("accepted_by", null); set("accepted_at", null); }
    if (status === "replaced" && replacedBy) set("replaced_by", replacedBy.id, "status");
    const closeAt = s.lastIndexOf("---", fm.end - 1);
    return `---${nl}${lines.join(nl)}${nl}${s.slice(closeAt)}`;
  }
  const line = findStatusLine(s);
  if (!line) return null;
  const all = s.split("\n");
  const value = line.value;
  const m = /^(\**\s*)([A-Za-z][A-Za-z-]*)(\s*\(\d{4}-\d{2}-\d{2}\))?(.*)$/.exec(value);
  if (!m) return null;
  const was = m[2];
  let word = status;
  if (/^[A-Z][a-z]/.test(was)) word = word[0].toUpperCase() + word.slice(1);
  else if (/^[A-Z]+$/.test(was) && was.length > 1) word = word.toUpperCase();
  let rest = m[4];
  // An earlier "by [ADR-011](…)" goes when the word changes from replaced.
  if (STATUS_WORDS[was.toLowerCase()] === "replaced") rest = rest.replace(/^\s*by\s+(\[[^\]]*\]\([^)]*\)|`?[A-Za-z0-9/_-]+-\d+`?)/i, "");
  const link = status === "replaced" && replacedBy ? ` by [${replacedBy.id}](${replacedBy.file})` : "";
  all[line.index] = `${line.label}${m[1]}${word}${link} (${date})${rest}${line.cr}`;
  return all.join("\n");
}

// The status line as a file has it (for putting it back later), or null.
export function statusLineOf(text) {
  if (splitFront(text)) return null;
  const line = findStatusLine(text);
  return line ? line.line : null;
}

// An old decision put back in force when the one that replaced it is reopened or declined: only when
// it says it was replaced by byId (a local id). Front matter: status accepted, replaced_by out, the
// rest as it is. A status line: the line as it was before (prior), else its word back to accepted
// with the link and the date the replace wrote taken out. Null when it wasn't replaced by byId.
export function restoreReplaced(text, byId, prior = null) {
  const s = String(text);
  const same = (x) => String(x ?? "").replace(/^.*\//, "").toLowerCase() === String(byId).replace(/^.*\//, "").toLowerCase();
  const fm = splitFront(s);
  if (fm) {
    const front = parseFront(fm.head);
    if (STATUS_WORDS[readStatus(front.status).word] !== "replaced" || !same(front.replaced_by ?? readReplacedBy(front.status)?.text)) return null;
    const nl = /\r\n/.test(fm.head) ? "\r\n" : "\n";
    const lines = fm.head.split(/\r?\n/).filter((l) => !/^replaced_by\s*:/.test(l)).map((l) => {
      if (!/^status\s*:/.test(l)) return l;
      const comment = /(\s+#.*)$/.exec(l.slice(l.indexOf(":") + 1));
      return `status: accepted${comment ? comment[1] : ""}`;
    });
    const closeAt = s.lastIndexOf("---", fm.end - 1);
    return `---${nl}${lines.join(nl)}${nl}${s.slice(closeAt)}`;
  }
  const line = findStatusLine(s);
  if (!line) return null;
  const st = readStatus(line.value);
  if (st.status !== "replaced" || !same(readReplacedBy(line.value)?.text)) return null;
  const all = s.split("\n");
  if (prior != null) { all[line.index] = `${String(prior).replace(/\r$/, "")}${line.cr}`; return all.join("\n"); }
  const m = /^(\**\s*)([A-Za-z][A-Za-z-]*)\s*by\s+(?:\[[^\]]*\]\([^)]*\)|`?[A-Za-z0-9/_-]+-\d+`?)(\s*\(\d{4}-\d{2}-\d{2}\))?(.*)$/i.exec(line.value);
  if (!m) return null;
  let word = "accepted";
  if (/^[A-Z][a-z]/.test(m[2])) word = "Accepted"; else if (/^[A-Z]+$/.test(m[2]) && m[2].length > 1) word = "ACCEPTED";
  all[line.index] = `${line.label}${m[1]}${word}${m[4]}${line.cr}`;
  return all.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Who: an agent and its terminal ("claude t2a"), or "you".

export function programOf(app) {
  const a = String(app ?? "").toLowerCase();
  if (!a) return null;
  if (/claude/.test(a)) return "claude";
  if (/codex/.test(a)) return "codex";
  if (/antigravity|^agy\b|gemini/.test(a)) return "agy";
  if (/^pi\b|pi-coding|\bpi$/.test(a)) return "pi";
  return a.split(/[\s/]/).pop();
}
export const isAgent = (by) => Boolean(by) && String(by).trim() !== "you";
// "claude t2a": { program: "claude", terminal: "t2a" }.
export function splitBy(by) {
  const m = /^(\S+)(?:\s+(\S+))?$/.exec(String(by ?? "").trim());
  return m ? { program: m[1], terminal: m[2] ?? null } : { program: null, terminal: null };
}

// ---------------------------------------------------------------------------------------------
// Reviews: the latest answer per (id, pr), or per (id, branch) for a review with no pr.

export function parseJsonl(text) {
  const out = [];
  for (const l of String(text ?? "").split("\n")) {
    if (!l.trim()) continue;
    try { const j = JSON.parse(l); if (j && typeof j === "object") out.push(j); } catch {}
  }
  return out;
}
export const reviewKey = (r) => `${r.id}|${r.pr != null ? `pr:${r.pr}` : `branch:${r.branch ?? ""}`}`;
// The reviews that count: the last line for each key (lines are appended in order).
export function latestReviews(reviews) {
  const m = new Map();
  for (const r of reviews) if (r && r.id) m.set(reviewKey(r), r);
  return [...m.values()];
}
// Goes against that still count, per decision: { id: n }.
export function againstCounts(reviews) {
  const out = {};
  for (const r of latestReviews(reviews)) if (r.verdict === "against") out[r.id] = (out[r.id] ?? 0) + 1;
  return out;
}

// ---------------------------------------------------------------------------------------------
// told.jsonl: pending answers and their outcomes, folded per key.

// lines: told.jsonl's (pending answers, which herdr-ws-spec appends) then told-done.jsonl's
// (outcomes, which only the tell tick appends); an outcome may also sit in told.jsonl, as older files have it.
export function foldTold(lines, done = []) {
  const byKey = new Map();
  for (const l of [...lines.filter((x) => x?.what), ...lines.filter((x) => !x?.what), ...done]) {
    if (!l || !l.key) continue;
    if (l.what) byKey.set(l.key, { ...(byKey.get(l.key) ?? {}), ...l });
    else {
      const had = byKey.get(l.key);
      if (!had) continue;
      if (l.told_at) had.told_at = l.told_at;
      if (l.noted_at) { had.noted_at = l.noted_at; if (l.card) had.card = l.card; }
      if (l.nobody) { had.nobody = l.nobody; had.nobody_at = l.at ?? null; }
    }
  }
  return [...byKey.values()];
}
export const toldPending = (t) => !t.told_at && !t.noted_at && !t.nobody;

// The message the waiting agent gets (specstell.js sends it). d: { id, title }.
export function toldMessage(what, d, said) {
  const name = `${d.id} ${shortTitle(d.title)}`.trim();
  if (what === "accept") return `${name} was accepted in Herdr. It's in force now; carry on.`;
  if (what === "decline") return `${name} was declined in Herdr. Don't build on it; plan without it or ask what to do instead.`;
  if (what === "changes") return `Changes asked for ${name}: "${said ?? ""}". Revise that file; it stays proposed. Stop when it's done.`;
  if (what === "reopen") return `${name} was reopened in Herdr. It's proposed again, not in force; don't build more on it until it's accepted.`;
  return "";
}

// ---------------------------------------------------------------------------------------------
// The list: where each decision is drawn.

// origin: "herdr" when Herdr recorded who accepted it, "outside" when it was seen as something else
// before and is accepted now with nobody recorded, "before" when Herdr first saw it accepted.
// A file Herdr recorded a proposer for (front matter or .herdr.json) that turns accepted with nobody
// recorded was accepted outside Herdr too, even when nobody listed it in between.
export function originOf(d, seenEntry) {
  if (d.status !== "accepted") return d.accepted_by ? "herdr" : (seenEntry?.origin === "outside" ? "outside" : "before");
  if (d.accepted_by) return "herdr";
  if (seenEntry?.origin) return seenEntry.origin;
  if (seenEntry && seenEntry.status && seenEntry.status !== "accepted") return "outside";
  if (d.proposed_by) return "outside";
  return "before";
}

// The .seen.json entry after this look (null: no change). Keeps origin "outside" until Keep it.
export function nextSeen(d, entry, at) {
  const origin = originOf(d, entry);
  const want = { ...(entry ?? {}), status: d.status };
  if (d.status === "accepted" && origin === "outside") want.origin = "outside";
  if (!entry) want.first_at = at;
  if (entry && entry.status === want.status && (entry.origin ?? null) === (want.origin ?? null)) return null;
  return want;
}

// Groups in the brief's order.
export const GROUPS = ["unreadable", "paths", "agent", "waiting", "branch", "inForce", "nothing", "deferred", "declined", "replaced"];

// d: a decision with status, merged, accepted_by, origin, kept, covers, proposedCovers.
// anyHerdrCovers: a starting step proposed paths for some decision in the workspace.
export function groupOf(d, { anyHerdrCovers = false } = {}) {
  if (d.error) return "unreadable";
  const live = ["accepted", "proposed", "deferred"].includes(d.status);
  if (live && d.proposedCovers?.length) return "paths";
  if (d.status === "accepted" && !d.merged) return "branch";
  if (d.status === "accepted" && !d.kept && (d.origin === "outside" || (d.origin === "herdr" && isAgent(d.accepted_by)))) return "agent";
  if (d.status === "proposed") return "waiting";
  if (d.status === "accepted") return d.covers?.length || !anyHerdrCovers ? "inForce" : "nothing";
  if (d.status === "deferred") return "deferred";
  if (d.status === "declined") return "declined";
  if (d.status === "replaced") return "replaced";
  return "unreadable";
}

// Two files with one full id in one checkout: both can't be read, and neither reaches agents.
export function markDuplicates(decisions) {
  const by = new Map();
  for (const d of decisions) {
    if (d.error || !d.id) continue;
    const k = `${d.checkoutKey ?? ""}|${d.id.toLowerCase()}`;
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    for (const d of list) d.error = `Two files say ${d.id}`;
  }
  return decisions;
}

// ---------------------------------------------------------------------------------------------
// What a launched agent is told (herdr-ws-agent puts it with the workspace's instructions).

export const BLOCK_MAX = 40;
export const PROPOSE_RULE = "Propose a new decision only when the choice rules out an alternative someone would reasonably pick later.";
export const CHECK_LINE = `Before planning a change, run \`herdr-ws-spec check <the files>\`. A decision in force wins. To change one, propose a replacement with \`herdr-ws-spec new\` and stop; don't edit an accepted decision. ${PROPOSE_RULE} Never pass \`--me\`.`;

// The skills the package ships (examples/skills), as the launcher finds them installed: a SKILL.md
// whose front matter names it and that speaks of herdr-ws-spec, so a person's own skill of the same
// name is never named in its place. text: the file's text, or null.
export function skillOk(name, text) {
  const fm = splitFront(text);
  if (!fm) return false;
  return parseFront(fm.head).name === name && /herdr-ws-spec/.test(fm.body);
}

// With the decision skill there, the sentence on when to propose points at it (by name, and by
// file for an agent that doesn't list skills); without it, the rule itself stays.
export function decisionSkillLine(file) {
  return `Before proposing a new decision, read the \`decision\` skill (${file}): when a choice deserves one, and how to propose it.`;
}
export function checkLine(skills = {}) {
  return skills.decision ? CHECK_LINE.replace(PROPOSE_RULE, decisionSkillLine(skills.decision)) : CHECK_LINE;
}

// decisions: as this checkout sees them. In force first, then deferred, then waiting; no paths.
// opts.skills: { decision, spec }, each the installed SKILL.md's path or null. The spec skill's
// line comes with the spec skill (Build 2, step 3); until then `spec` is only carried.
export function agentBlock(decisions, { skills = {} } = {}) {
  const rank = { accepted: 0, deferred: 1, proposed: 2 };
  const list = decisions.filter((d) => !d.error && d.id && d.status in rank)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.id.localeCompare(b.id, undefined, { numeric: true }));
  if (!list.length) return "";
  const lines = list.slice(0, BLOCK_MAX).map((d) => `- ${d.id} ${shortTitle(d.title)}${d.status === "deferred" ? " (deferred)" : d.status === "proposed" ? " (proposed)" : ""}`);
  if (list.length > BLOCK_MAX) lines.push(`- and ${list.length - BLOCK_MAX} more: herdr-ws-spec list`);
  return [`This workspace's architectural decisions (\`herdr-ws-spec show <id>\` reads one):`, ...lines, "", checkLine(skills)].join("\n");
}

// ---------------------------------------------------------------------------------------------
// Commits on a decision's own branch

export const decisionBranch = (b) => /^decisions?\//.test(String(b ?? ""));

export function isConventional(subject) {
  return /^[a-z]+(\([^)]*\))?!?: \S/.test(String(subject ?? ""));
}
export function looksConventional(subjects) {
  const own = (subjects ?? []).map((s) => String(s ?? "").trim()).filter((s) => s && !/^Merge (pull request|branch|remote-tracking branch) /.test(s));
  if (own.length < 3) return false;
  return own.filter(isConventional).length / own.length >= 0.7;
}
// "Accept api/ADR-0008: Title", with "docs: " in front where the repo's subjects are Conventional.
export function commitMessage(verb, d, conventional) {
  const text = `${verb} ${d.id}${d.title ? `: ${d.title}` : ""}`;
  return conventional ? `docs: ${text[0].toLowerCase()}${text.slice(1)}` : text;
}

// ---------------------------------------------------------------------------------------------
// The review automation turning Specs on adds (the brief's, word for word).

export const REVIEW_AUTOMATION = `---
description: "Review each new pull request against the decisions it touches"
when: "github * pr opened"
agent: "reviewer"
check: "herdr-ws-spec check --pr \\"$HERDR_NUMBER\\""
notify: results
---
A pull request opened in this workspace changes files that decisions cover:
{{pr}}

The decisions it touches:
{{check}}

Read each decision with \`herdr-ws-spec show <id>\` and the change with \`gh pr diff {{number}}\`. For each decision, record one answer: \`herdr-ws-spec review <id> follows|against --said "<one sentence>" --pr {{number}}\`. Don't change any file, don't comment on the pull request and don't merge it. End with one line per decision: its id, Follows or Goes against, and your sentence.
`;

// Does an automation (or its preset's text) already review against the decisions?
export const runsSpecCheck = (text) => /herdr-ws-spec\s+check\b/.test(String(text ?? ""));

// An automation file's agent: (its preset's name), from its front matter.
export function automationAgent(text) {
  const fm = splitFront(text);
  if (!fm) return null;
  const a = parseFront(fm.head).agent;
  return a ? String(a) : null;
}

// ---------------------------------------------------------------------------------------------
// Cards

// A card's adrs: [api/ADR-0005, …] (an inline list, one id, or a list under the key).
export function cardAdrs(text) {
  const fm = splitFront(text);
  if (!fm) return [];
  const v = parseFront(fm.head).adrs;
  return (Array.isArray(v) ? v : v ? String(v).split(/[\s,]+/) : []).map((x) => String(x).trim()).filter(Boolean);
}
export function cardField(text, key) {
  const fm = splitFront(text);
  if (!fm) return null;
  const v = parseFront(fm.head)[key];
  return v == null ? null : Array.isArray(v) ? v : String(v);
}
