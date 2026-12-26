// Where a conversation ran, as far as the disk says it right now. What a phone may see goes by that (ties.js), and the History
// reader finds out a minute or two later. So the process that reads a chat says it before any word of it leaves (chatread.js).
//
// The folders are the ones History's reader takes (ws-history/scan.js), from the same places, or the two would hold back different
// conversations:
//
//   Claude       every line's own "cwd", the one with the session right behind it, of the conversation and of its sub-agents
//   Codex        the lines session_meta and turn_context
//   Pi           the first line
//   Antigravity  its list of conversations, a database: the file of one says nothing of it
//
// Nothing here is ever logged, and no error leaves with a path in it.

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { pathOf } from "./chatcodex.js";

const EARLY = 2000;       // ms: what was written right before History's read began may not be in it
const WIDE = 5000;        // ms until all project folders are looked through again
const PIECE = 4 << 20;    // bytes read at once; between two pieces others have their turn
const LINE = 64 << 20;    // half a line longer than that isn't kept, as in chatfile.js
const CWD = Buffer.from('"cwd":"'), SESSION = Buffer.from(',"sessionId":'), NONE = [];
const turn = () => new Promise((r) => setImmediate(r));
const names = (dir) => { try { return fs.readdirSync(dir); } catch { return NONE; } };
const stat = (f) => { try { return fs.lstatSync(f, { throwIfNoEntry: false }) ?? null; } catch { return null; } };
const stampOf = (s) => `${s.dev} ${s.ino} ${s.size} ${s.mtimeMs}`;

// The end of the JSON string that begins at `from`, its ", or -1.
function endOf(b, from) {
  for (let to = b.indexOf(34, from); to >= 0; to = b.indexOf(34, to + 1)) { let n = 0; while (b[to - 1 - n] === 92) n++; if (n % 2 === 0) return to; }
  return -1;
}
const textAt = (b, from, to) => { try { return JSON.parse(b.toString("utf8", from - 1, to + 1)); } catch { return ""; } };
const whole = (dir) => typeof dir === "string" && dir.startsWith("/");

// --- in a line ---

// A "cwd" without the session behind it is something a tool wrote. Mostly it's the folder of the line before again, so its
// bytes are kept. b: a line, or any number of them.
let last = { bytes: null, dir: "" };
export function claudeFolders(_kind, b) {
  const out = new Set(), add = (dir) => { out.add(dir); };
  for (let i = b.indexOf(CWD); i >= 0; i = b.indexOf(CWD, i)) {
    const from = i = i + CWD.length;
    if (last.bytes && b.compare(last.bytes, 0, last.bytes.length, from, Math.min(b.length, from + last.bytes.length)) === 0) { add(last.dir); continue; }
    const to = endOf(b, from), end = to + 1 + SESSION.length;
    if (to < 0 || end > b.length || b.compare(SESSION, 0, SESSION.length, to + 1, end) !== 0) continue;
    const dir = textAt(b, from, to);
    if (!whole(dir)) continue;
    last = { bytes: Buffer.from(b.subarray(from, end)), dir };
    add(dir);
  }
  return out.size ? [...out] : NONE;
}
// Only the folder is wanted of a long line, and it's the first of that name.
export function codexFolders(kind, b) {
  if (kind !== "session_meta" && kind !== "turn_context") return NONE;
  const i = b.indexOf(CWD), from = i + CWD.length, to = i < 0 ? -1 : endOf(b, from), dir = to < 0 ? "" : pathOf(textAt(b, from, to));
  return whole(dir) ? [dir] : NONE;
}
export function piFolders(kind, b) {
  if (kind !== "session") return NONE;
  try { const dir = JSON.parse(b.toString("utf8")).cwd; return whole(dir) ? [dir] : NONE; } catch { return NONE; }
}

// --- beside its file ---

// A Claude conversation and its sub-agents are held back as one, by the folders of all of them, so whoever reads one looks at the
// others too. Only at what History hasn't read: of a file that's as it was then, only its time is asked.
export class ClaudeBeside {
  constructor(root, id) { Object.assign(this, { root, one: id.split("/")[0], files: new Map(), dirs: [], wide: 0, goes: () => {} }); }

  // The folders named since the last look. read: { at, files }: when History began to read last, and [size, time, file] of those
  // of this conversation as they were then. own: the files somebody else reads. Those who ask at once are answered one by one.
  look(read, own) { return (this.now = (this.now ?? Promise.resolve()).catch(() => {}).then(() => this.run(read, new Set(own)))); }
  async run(read, own) {
    const out = new Set();
    for (const file of this.list(own)) {
      const s = own.has(file) ? null : stat(file);
      if (!s?.isFile()) continue;
      const stamp = stampOf(s), had = this.files.get(file);
      if (had?.stamp === stamp) continue;
      let from = had && had.ino === s.ino && had.to <= s.size ? had.to : 0;
      if (!had) {
        const seen = read.files.find((x) => x[2] === file);
        if (seen ? seen[0] === s.size && seen[1] === s.mtimeMs : s.ctimeMs < read.at - EARLY) from = s.size;
        else if (seen?.[0] < s.size) from = seen[0];
      }
      this.files.set(file, { stamp, ino: s.ino, to: from < s.size ? await this.scan(file, from, out) : from });
    }
    return out;
  }
  list(own) {
    const { root, one } = this, name = `${one}.jsonl`;
    if (Math.abs(Date.now() - this.wide) >= WIDE) {
      this.wide = Date.now();
      this.dirs = names(root).map((d) => path.join(root, d)).filter((d) => stat(path.join(d, name)) || stat(path.join(d, one)));
    }
    // One that just moved is where its own file is.
    const at = own.size ? path.join(root, path.relative(root, [...own].at(-1)).split(path.sep)[0]) : null;
    return [...new Set([...this.dirs, ...(at ? [at] : [])])].flatMap((d) => {
      const subs = path.join(d, one, "subagents"), flows = path.join(subs, "workflows");
      return [path.join(d, name), ...[subs, ...names(flows).map((w) => path.join(flows, w))].flatMap((s) => names(s).filter((n) => n.startsWith("agent-") && n.endsWith(".jsonl")).map((n) => path.join(s, n)))];
    });
  }
  // Adds what's named from there on, and says how far whole lines went. Where no line begins, it isn't the file it was.
  async scan(file, from, out) {
    let fd;
    try {
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const before = Buffer.alloc(1);
      if (from > 0 && (fs.readSync(fd, before, 0, 1, from - 1) !== 1 || before[0] !== 10)) from = 0;
      let to = from, half = Buffer.alloc(0);
      for (;;) {
        const b = Buffer.allocUnsafe(PIECE), n = fs.readSync(fd, b, 0, PIECE, to + half.length);
        if (n <= 0) return to;
        const all = half.length ? Buffer.concat([half, b.subarray(0, n)]) : b.subarray(0, n), end = all.lastIndexOf(10) + 1;
        this.goes();
        for (const dir of claudeFolders(null, all.subarray(0, end))) out.add(dir);
        to += end;
        half = all.subarray(end);
        if (half.length > LINE) { to += half.length; half = Buffer.alloc(0); }
        await turn();
      }
    } catch { return from; } finally { if (fd !== undefined) fs.closeSync(fd); }
  }
}

// Antigravity's list of conversations has the folders of each one. It's asked again once something was written in it.
// The folders of one that History hasn't read, for holds.js, or null: the list doesn't have it yet, or another one
// started it, and then who may see it is History's to find out.
const NEW = new Map();
export async function agyNew(home, id) {
  const file = `${home}/.gemini/antigravity-cli/conversation_summaries.db`, stamp = stampsOf(file), had = NEW.get(id);
  if (had?.stamp === stamp) return had.folders;
  if (!stat(file) || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const rows = await ask(file, `select workspace_uris, parent_conversation_id, nesting_depth from conversation_summaries where conversation_id = '${id}'`), [r] = rows ?? [];
  if (!rows) return null;
  let uris = [];
  try { uris = JSON.parse(r?.workspace_uris || "[]"); } catch {}
  const all = r && !r.parent_conversation_id && !(r.nesting_depth > 0) ? [...agyFolders(uris, `${home}/.herdr/agy`)] : [], folders = all.length ? all : null;
  NEW.delete(id);
  NEW.set(id, { stamp, folders });
  if (NEW.size > 50) NEW.delete(NEW.keys().next().value);
  return folders;
}
const stampsOf = (file) => [file, `${file}-wal`].map((f) => { const s = stat(f); return s?.size ? stampOf(s) : ""; }).join("\n");
export class AgyBeside {
  constructor(home, id) { Object.assign(this, { home, id, stamp: null, rules: new Map() }); }
  async look() {
    const file = `${this.home}/.gemini/antigravity-cli/conversation_summaries.db`, stamp = stampsOf(file);
    if (stamp === this.stamp || !stat(file) || !/^[0-9a-f-]{36}$/.test(this.id)) return NONE;
    const rows = await ask(file, `select workspace_uris from conversation_summaries where conversation_id = '${this.id}'`);
    if (!rows) return NONE; // the next answer asks again
    this.stamp = stamp;
    let uris = [];
    try { uris = JSON.parse(rows[0]?.workspace_uris || "[]"); } catch {}
    return agyFolders(uris, `${this.home}/.herdr/agy`);
  }
}
async function ask(file, sql) {
  try {
    const { DatabaseSync } = await import("node:sqlite"), db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare(sql).all(); } finally { db.close(); }
  } catch {} // an older Node, or it couldn't open it
  return new Promise((done) => execFile("/usr/bin/sqlite3", ["-readonly", "-json", file, sql], { timeout: 5000 }, (e, text) => { try { done(e ? null : text.trim() ? JSON.parse(text) : []); } catch { done(null); } }));
}
// As agyFolders() of ws-history/histfacts.js: what runs for a phone may be without that mod. A folder of the launcher's own stands
// for the one its rules name.
function agyFolders(uris, own) {
  const out = new Set();
  for (const u of Array.isArray(uris) ? uris : []) {
    if (typeof u !== "string" || !u.startsWith("file://")) continue;
    let p;
    try { p = decodeURIComponent(u.slice(7)).replace(/\/+$/, "") || "/"; } catch { continue; }
    if (p !== own && !p.startsWith(`${own}/`) && !/\/\.herdr\/agy\/[^/]+\/[^/]+$/.test(p)) { out.add(p); continue; }
    let rules = "";
    try { rules = fs.readFileSync(path.join(p, "AGENTS.md"), "utf8").slice(-4096); } catch {}
    const m = /Your working folder is (.+?)\. Run every command there/.exec(rules);
    if (m) out.add(m[1]);
  }
  return out;
}
