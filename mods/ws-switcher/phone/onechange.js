// One changed file, for a phone: what kind of change it is, its rows in parts, the rest of a long line, and the colours.
//
// The old side is what git has, the new side always what's on the disk now, also where git's own list of files says
// otherwise. git compares the two, but its word alone isn't taken for the new side: a folder on the way could be swapped
// for a link while it reads. So the file is also read here, through the opened file (fence.js), and rows that don't stand
// in it never leave. A file saved meanwhile: it begins again, twice, then "busy".
//
// Each change has a mark. A part asked for with another one is "changed", so two versions never stand together.
// Nothing here is written down or logged but the code of an error.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { covers, inOf, inside, same } from "./fence.js";
import { mayName } from "./git.js";
import { decode, textOf } from "./filekind.js";
import { LEFT_OUT, nfc } from "./gitwords.js";

const MB = 1024 * 1024;
const LARGE = 16 * MB;               // a side over it: only its size
const OUTPUT = 48 * MB;              // of git's comparison
const PICTURE = 64 * MB;             // of an old picture that's looked at whole
const ROWS = 400, BYTES = 64 * 1024; // a part of a change
const WIDE = 2000, LINE = 60_000;    // of a row: what its part has of it, and what one call brings of the rest
const FULL = 200 * 1024;             // of the rest of a line, or of colours, as they're sent
const LINES = 1000;                  // rows or lines whose colours are asked for at once
const FIRST = 100, WAIT = 10_000;    // ms for the colours that go along with a text, and for those asked for alone
const ABOVE = 40;                    // rows above the one that's gone back to, when its place is longer than a part
const KEPT = 4, MEMORY = 40 * MB;    // changes that are kept
const TRIES = 3, GIT = 10_000;

const no = (word) => Object.assign(new Error(word), { word });
const sum = (...parts) => { const h = crypto.createHash("sha1"); for (const p of parts) h.update(p).update("\0"); return h.digest("hex").slice(0, 12); };
const literal = (file) => `:(top,literal)${file}`; // a name is a name, whatever signs are in it
// One path in other capitals, too: git's list may have a name so, and most disks take it for the same.
const alike = (a, b) => covers(a, b) && covers(b, a);
const isText = (b) => !b.subarray(0, 8000).includes(0); // as git tells
const bytesOf = (s) => Buffer.byteLength(JSON.stringify(s));
const plain = (text) => text.replace(/^\ufeff/, "").replaceAll("\r\n", "\n"); // as Files shows it, so both have the same colours
const count = (lines) => lines.length - (lines.at(-1) === "" ? 1 : 0);
// Another path of the place as its repo has it: the repo can begin deeper or further up.
const inRepo = (root, other, repo) => inOf(path.join(root, other), repo.top);
// What stands behind a command's "--" for one file. Of repo.paths only the excluding ones: the others would add all that's in
// the workspace's folders. ls-tree and a comparison with one text (alone) take a single path and refuse those.
function pathsOf(repo, command, file, alone) {
  if (command === "check-attr") return [file];
  return [literal(file), ...(alone || command === "ls-tree" ? [] : (repo.paths ?? []).filter((p) => p.startsWith(LEFT_OUT)))];
}
const NAMELESS = { "cat-file": /^[0-9a-f]{40,64}$/, config: /^[\w.-]+$/ }; // the commands without a file, and how their last word looks: an id that old() gave, a setting
const within = (v, least, most, other) => (Number.isFinite(v) ? Math.min(most, Math.max(least, Math.trunc(v))) : other);

// --- git's rows ---

const PLACE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

// git diff's output for one file: { binary, body, rows, pieces, add, del }. A row is its sign and its text; a piece is
// [old number, new number, how many rows]. body: the bytes the rows were made from.
export function takeApart(out) {
  const at = out.indexOf("\n@@ "), rows = [], pieces = [];
  if (at < 0) return { binary: /^(Binary files |GIT binary patch)/m.test(out.toString("latin1")), body: Buffer.alloc(0), rows, pieces, add: 0, del: 0 };
  const body = out.subarray(at + 1), lines = body.toString("utf8").split("\n");
  if (lines.at(-1) === "") lines.pop(); // git's own last line break
  let add = 0, del = 0;
  for (let i = 0; i < lines.length;) {
    const m = PLACE.exec(lines[i++]);
    if (!m) throw no("failed");
    let old = Number(m[2] ?? 1), now = Number(m[4] ?? 1);
    const first = rows.length;
    while (i < lines.length && (old > 0 || now > 0 || lines[i][0] === "\\")) {
      const row = lines[i++] || " "; // diff.suppressBlankEmpty leaves the sign of an empty line out
      if (row[0] === "+") { now--; add++; } else if (row[0] === "-") { old--; del++; } else if (row[0] === " ") { old--; now--; } else if (row[0] !== "\\") throw no("failed");
      rows.push(row);
    }
    if (old || now) throw no("failed"); // cut off
    pieces.push([Number(m[1]), Number(m[3]), rows.length - first]);
  }
  return { binary: false, body, rows, pieces, add, del };
}

// A file that's gone, as git would say it.
function allGone(text) {
  const lines = text.split("\n"), whole = lines.at(-1) === "", n = count(lines), rows = [];
  for (let i = 0; i < n; i++) rows.push(`-${lines[i]}`);
  if (n && !whole) rows.push("\\ No newline at end of file");
  return { rows, pieces: rows.length ? [[1, 0, rows.length]] : [], add: 0, del: n };
}

// fn(row, its number, old number, new number) for the rows from up to and without upto: the numbers they have or would have.
function each({ rows, pieces }, from, upto, fn) {
  let first = 0;
  for (const [o, n, many] of pieces) {
    if (first >= upto) return;
    if (first + many > from) {
      let old = o, now = n;
      for (let i = first; i < first + many && i < upto; i++) {
        const sign = rows[i][0];
        if (i >= from) fn(rows[i], i, old, now);
        if (sign !== "+" && sign !== "\\") old++;
        if (sign !== "-" && sign !== "\\") now++;
      }
    }
    first += many;
  }
}

// Do the rows stand in the two texts? old: yes or no. now: "whole", "ends" when only the \r in front of the line breaks is
// missing (git takes it out where a repo says so), or null.
function standsIn(change, old, now) {
  let o = true, whole = true, ends = true;
  each(change, 0, change.rows.length, (row, _i, a, b) => {
    const text = row.slice(1);
    if (row[0] === " " || row[0] === "-") o &&= old[a - 1] === text;
    if (row[0] === " " || row[0] === "+") {
      const line = now[b - 1];
      if (line !== text) { whole = false; ends &&= line !== undefined && line.endsWith("\r") && line.slice(0, -1) === text; }
    }
  });
  return { old: o, now: whole ? "whole" : ends ? "ends" : null };
}

// How a text ends its lines: "crlf", "lf", or null for both or for no line.
function endsOf(text) {
  const all = text.split("\n").length - 1, cr = text.split("\r\n").length - 1;
  return !all ? null : cr === all ? "crlf" : cr ? null : "lf";
}

// --- parts ---

// The first signs of a text, never half of one that's made of two.
function head(text, most) {
  if (text.length <= most) return text;
  const c = text.charCodeAt(most - 1);
  return text.slice(0, c >= 0xd800 && c <= 0xdbff ? most - 1 : most);
}
const shown = (row) => (row.length > WIDE + 1 ? row[0] + head(row.slice(1, WIDE + 2), WIDE) : row);

// The part of a change that begins at from; or, when it goes backwards, the one that ends at upto.
function partOf(change, { from = 0, upto = null, most = ROWS }) {
  const all = change.rows.length, back = upto !== null;
  let a = within(from, 0, all, 0), b = back ? within(upto, a, all, all) : a, bytes = 0;
  const text = [], long = [], limit = within(most, 1, ROWS, ROWS), low = a;
  if (back) a = b;
  while (text.length < limit && (back ? a > low : b < all)) {
    const i = back ? a - 1 : b, row = shown(change.rows[i]);
    bytes += bytesOf(row);
    if (bytes > BYTES && text.length) break;
    text.push(row);
    if (change.rows[i].length > WIDE + 1) long.push([i, change.rows[i].length - 1]);
    if (back) a--; else b++;
  }
  if (back) { text.reverse(); long.reverse(); }
  const pieces = [];
  let first = 0;
  for (const [o, n, many] of change.pieces) {
    const x = Math.max(first, a), y = Math.min(first + many, b);
    if (x < y) {
      if (x === first) pieces.push([o, n, y - x]);
      else each(change, x, x + 1, (_row, _i, old, now) => pieces.push([old, now, y - x])); // it goes on: with its next numbers
    }
    first += many;
  }
  return { from: a, upto: b, text: text.join("\n"), pieces, ...(long.length && { long }) };
}

// The row somebody was at: the nearest that has these words, else the nearest by its number.
const begin = (text) => { const t = text.slice(0, 200).replace(/\r$/, ""); return /[\ud800-\udbff]$/.test(t) ? t.slice(0, -1) : t; };
function find(change, { line, old_line, words }) {
  const byOld = !Number.isFinite(line), at = byOld ? old_line : line, want = typeof words === "string" && words.trim() ? begin(words) : null;
  let best = null, close = null;
  each(change, 0, change.rows.length, (row, i, old, now) => {
    if (row[0] === "\\") return;
    // On the side that was asked for a row counts before one that only would stand there.
    const far = Math.abs((byOld ? old : now) - at) * 2 + (row[0] === (byOld ? "+" : "-") ? 1 : 0);
    if (!close || far < close.far) close = { i, far };
    if (want !== null && (!best || far < best.far) && begin(row.slice(1)) === want) best = { i, far };
  });
  return (best ?? close)?.i ?? 0;
}

// ---

export class OneChange {
  // checkouts: checkouts.js. openIn: fence.js. git: { run } of git.js. colours: colours.js. about: pictures.js.
  // markOf: mark.js. isSecretName: secret.js. log: (…words) => void
  constructor({ checkouts, openIn, git, colours, about, markOf, isSecretName, now = Date.now, log = () => {} }) {
    Object.assign(this, { checkouts, openIn, git, colours, about, markOf, isSecretName, now, log, kept: new Map() });
  }

  // --- the three calls: on as the worker sends it along, args as the phone asked. They throw errors with a word. ---

  file(on, args) {
    return this.told(async () => {
      const c = await this.see(on, args), at = this.now();
      if (c.instead) return c.instead;
      if (args.since !== undefined) return { mark: c.mark, at, [args.since === c.mark ? "same" : "changed"]: true };
      if (args.mark !== undefined && args.mark !== c.mark) throw no("changed");
      const answer = { mark: c.mark, at, kind: c.kind, ...c.names, ...c.facts };
      if (!c.change) return answer;
      const all = c.change.rows.length;
      let part, here;
      if (all && args.mark === undefined && (Number.isFinite(args.line) || Number.isFinite(args.old_line))) {
        here = find(c.change, args);
        let first = 0;
        for (const [, , many] of c.change.pieces) { if (first + many > here) break; first += many; }
        for (const from of [first, Math.max(first, here - ABOVE), here]) {
          part = partOf(c.change, { from, most: args.most });
          if (here < part.upto) break;
        }
      } else part = partOf(c.change, args);
      const { upto, ...rest } = part, made = await this.paint(on, c, part.from, upto, FIRST);
      return { ...answer, rows: all, pieces_all: c.change.pieces.length, ...rest, ...(made.colors !== undefined ? { colors: made.colors } : made.later && { later: true }), ...(here !== undefined && { here }) };
    });
  }

  line(on, args) {
    return this.told(async () => {
      const c = await this.see(on, args);
      if (c.instead) return c.instead;
      if (args.mark !== c.mark) throw no("changed");
      const row = Number.isInteger(args.row) ? c.change?.rows[args.row] : undefined;
      if (row === undefined) throw no("not_there");
      const text = row.slice(1);
      let char = within(args.char, 0, text.length, Math.min(WIDE, text.length));
      if (char && /[\udc00-\udfff]/.test(text[char] ?? "") && /[\ud800-\udbff]/.test(text[char - 1])) char--; // it was cut in front of a sign made of two
      const rest = text.slice(char, char + LINE + 1);
      let most = within(args.most, 2, LINE, LINE), part = head(rest, most);
      while (bytesOf(part) > FULL) part = head(rest, most = Math.floor(most / 2));
      return { mark: c.mark, row: args.row, char, text: part, length: text.length };
    });
  }

  colors(on, args) {
    return this.told(async () => {
      if (args.what === undefined) return this.fileColors(on, args);
      const c = await this.see(on, args);
      if (c.instead) return c.instead;
      if (args.mark !== c.mark) throw no("changed");
      if (!c.change) return { mark: c.mark, none: "language" };
      const all = c.change.rows.length, from = within(args.from, 0, all, 0), upto = within(args.upto, from, Math.min(all, from + LINES), Math.min(all, from + LINES));
      const made = await this.paint(on, c, from, upto, WAIT);
      return { mark: c.mark, ...(made.colors !== undefined ? { from, colors: made.colors } : { none: made.none ?? "slow" }) };
    });
  }

  // Forgets what's kept of a workspace.
  drop(ws) { for (const [key, c] of this.kept) if (c.ws === ws) this.kept.delete(key); }

  // --- what it is ---

  async told(fn) {
    try { return await fn(); } catch (e) {
      if (e?.word) throw no(e.word);
      if (e?.why === "unreadable") throw no("unreadable");
      this.log("one change:", e?.code ?? e?.name ?? "failed"); // never its words: they could be the file's
      throw no("failed");
    }
  }

  // The change as it is at this moment: { mark, kind, names, facts, change?, … }, or { instead } with the whole answer: a
  // lock, or why it can't be opened.
  async see(on, args) {
    const { place, path: file } = args, what = args.what === "open" ? "open" : "all";
    if (typeof file !== "string" || file.includes("\0") || (file && file.split("/").some((p) => !p || p === "." || p === ".."))) throw no("not_there");
    const at = on.places.find((p) => p.key === place)?.at;
    if (!at) throw no("not_there");
    const state = ({ state, up, tree }) => ({ instead: { place, path: file, state, ...(up && { up }), ...(tree && { tree }) } });
    if (!file) return state({ state: "folder" });
    if (!on.deep && !on.repos[place]) return { instead: { place, state: "no_repo" } };
    let why = "busy";
    const gone = async () => { // it isn't there, or it's switched off: git would still have its old text
      const o = await this.openIn(on.ground, place, file, { dir: false });
      await o.h?.close();
      return state(o.state ? o : { state: "gone" });
    };
    if (!inside(on.ground, path.join(at, file))) return gone();
    for (let i = 0; i < TRIES; i++) {
      let one;
      try { one = await this.checkouts.one(on, place, file, what); } catch (e) { if (e?.why === "slow") return state({ state: "slow" }); throw e; }
      if (one && !mayName(one.repo, one.inside ?? file)) return gone();
      if (one) one = this.mayTell(on, at, one);
      const secret = Boolean(one?.secret) || [file, one?.was, one?.went].some((n) => n && this.isSecretName(n));
      if (one && secret && args.show !== true) return { instead: { at: this.now(), letter: one.letter, secret: true } };
      const c = await this.look({ on, place, file, what, one, root: at, real: path.join(at, file), last: i === TRIES - 1 });
      if (c?.state) return state(c);
      if (!c?.kind) { why = c?.failed ? "failed" : "busy"; continue; } // it was saved, or swapped, while it was read
      if (one) c.names = { letter: one.letter, ...((one.open || c.open) && { open: true }), ...(c.was && { was: c.was }), ...(secret && { secret: true }) };
      return c;
    }
    throw no(why);
  }

  // What checkouts.one() says, without an old or a new name that lies where nothing may be told of: then it's a new file, or a
  // deleted one, and whether that name has a lock isn't said either.
  mayTell(on, root, one) {
    const hidden = (n) => Boolean(n) && !(inside(on.ground, path.join(root, n)) && mayName(one.repo, inRepo(root, n, one.repo)));
    const [was, went] = [hidden(one.was), hidden(one.went)];
    return was || went ? { ...one, was: was ? null : one.was, went: went ? null : one.went, secret: false } : one;
  }

  // Null: something moved underneath, { failed }: git gave up, maybe because of that. { state }: it can't be opened.
  async look(a) {
    const { one, on, place, file } = a;
    if (!one) {
      const o = await this.openIn(on.ground, place, file, { dir: false });
      if (!o.h) return o;
      await o.h.close();
      return { kind: "same", mark: sum("same"), names: {}, facts: {} };
    }
    const disk = await this.disk(a);
    try {
      if (disk.state) return disk;
      Object.assign(a, { disk, repo: one.repo, from: one.from, now: one.inside ?? file });
      const token = JSON.stringify([one.from, one.was, one.kind, disk.h ? [this.markOf(disk.stat), runs(disk.stat)] : disk.none ? "none" : null]);
      const key = JSON.stringify([on.ground.ws, place, a.what, file]), had = this.kept.get(key);
      if (had?.token === token) { this.kept.delete(key); this.kept.set(key, had); return { ...had.c }; }
      this.kept.delete(key);
      a.old = one.was ? await this.old(a, inRepo(a.root, one.was, one.repo)) : null;
      if (a.old) a.was = one.was; else a.old = await this.old(a, a.now);
      const c = await this.kindOf(a);
      if (c?.change) this.keep(key, { ws: on.ground.ws, token, c, size: c.size });
      return c && { ...c };
    } catch (e) {
      if (e === SLOW) return { state: "slow" };
      if (e === MOVED) return null;
      throw e;
    } finally { await disk.h?.close().catch(() => {}); }
  }

  keep(key, one) {
    this.kept.set(key, one);
    let all = 0;
    for (const c of this.kept.values()) all += c.size;
    for (const [k, c] of this.kept) { if (this.kept.size <= KEPT && all <= MEMORY) break; this.kept.delete(k); all -= c.size; }
  }

  // What's on the disk under this very name: { h, stat } an opened file, { link } where a link leads, { folder }, { none },
  // or { state }. A link isn't followed, and behind a folder that is one there's nothing: git sees it so, too.
  async disk({ on, place, file, real }) {
    const o = await this.openIn(on.ground, place, file, { dir: false });
    if (o.h && same(o.at, real)) return o;
    if (!o.h) { if (o.state === "gone") return { none: true }; if (UNSURE.has(o.state) || !o.state) return o; }
    let keep = false, up = null;
    try {
      const dir = path.dirname(file) === "." ? "" : path.dirname(file);
      up = await this.openIn(on.ground, place, dir, { dir: true });
      if (!up.h) return UNSURE.has(up.state) || up.state === "denied" ? up : { none: true };
      if (!alike(up.at, path.dirname(real))) return { none: true };
      // By the opened folder's number: its name could lead elsewhere by now.
      try { return { link: await fs.readlink(`/.vol/${up.stat.dev}/${up.stat.ino}/${path.basename(file)}`) }; } catch {
        if (!o.h) return o.state === "folder" ? { folder: true } : o;
        keep = alike(o.at, real); // no link: the same name in other capitals
        return keep ? o : { none: true };
      }
    } finally { if (!keep) await o.h?.close().catch(() => {}); await up?.h?.close().catch(() => {}); }
  }

  // The one way to git, so nothing is asked past the rule above. A command that's about a file has it as `file`, never in args.
  async run(repo, args, { file, alone = false, exact = false, most = 1024 * 1024 } = {}) {
    const fine = file === undefined ? NAMELESS[args[0]]?.test(args.at(-1)) : mayName(repo, file);
    if (!fine || args.includes("--")) throw no("failed");
    const r = await this.git.run(repo, file === undefined ? args : [...(exact ? EXACT : []), ...args, "--", ...pathsOf(repo, args[0], file, alone)], { within: GIT, most });
    if (r.late) throw SLOW;
    if (r.code !== 0 && !r.cut) throw no("failed");
    return r;
  }

  // The file as git has it in the commit it's compared with: { oid, size, kind, runs }, or null.
  async old({ repo, from }, file) {
    if (!from) return null;
    let m = null;
    // git puts a letter and its accent together in a name it's asked for, so one that has them apart is asked for as it is first.
    for (const exact of nfc(file) === file ? [false] : [true, false]) m ??= /^(\d+) (blob|commit) ([0-9a-f]+) +(\d+|-)\t/.exec((await this.run(repo, ["ls-tree", "-z", "-l", from], { file, exact })).out.toString("latin1"));
    return m && { oid: m[3], size: Number(m[4]) || 0, kind: m[2] === "commit" ? "repo" : m[1] === "120000" ? "link" : "file", runs: m[1] === "100755" };
  }
  async blob(repo, oid, most = LARGE + 1) { return (await this.run(repo, ["cat-file", "blob", oid], { most })).out; }

  // The opened file's bytes, or null when it was saved meanwhile.
  async bytes({ h, stat }) {
    const b = Buffer.allocUnsafe(Number(stat.size));
    let got = 0;
    while (got < b.length) { const { bytesRead } = await h.read(b, got, b.length - got, got); if (!bytesRead) return null; got += bytesRead; }
    return this.markOf(await h.stat({ bigint: true })) === this.markOf(stat) ? b : null;
  }

  async kindOf(a) {
    const { disk, old, one, repo } = a;
    if (disk.link !== undefined || old?.kind === "link") return this.links(a);
    if (old?.kind === "repo" || (disk.folder && one.kind === "repo")) return this.repos(a);
    // Not there, and the list knows nothing of that: many programs save a file by putting another one in its place.
    if (!disk.h && one.letter !== "D" && !a.last) return null;
    if (!disk.h) return old ? this.deleted(a) : { state: disk.folder ? "folder" : "gone" };
    const mark = this.markOf(disk.stat), size = Number(disk.stat.size);
    if (!old) {
      const b = size > LARGE ? null : await this.bytes(disk);
      if (!b && size <= LARGE) return null;
      const lines = b && isText(b) ? count(b.toString("latin1").split("\n")) : null;
      return { kind: "new", mark: sum("new", a.from ?? "", b ?? mark), facts: { ...(lines !== null && { add: lines, del: 0 }), file: mark } };
    }
    const sizes = { old: old.size, new: size };
    if (one.kind === "picture") { const c = await this.pictures(a, mark); if (c) return c; }
    if (old.size > LARGE || size > LARGE) return { kind: "large", mark: sum("large", a.from, old.oid, mark), facts: { sizes } };

    const now = await this.bytes(disk);
    if (!now) return null;
    const [r, was] = await Promise.all([
      this.run(repo, ["diff", old.oid, "-U3", "--inter-hunk-context=0", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--no-relative"], { file: a.now, alone: true, most: OUTPUT }),
      this.blob(repo, old.oid),
    ]).catch((e) => { if (e === SLOW) throw e; return []; });
    const after = await this.disk(a);
    await after.h?.close().catch(() => {});
    if (!after.h || this.markOf(after.stat) !== mark) return null;
    if (!r) return { failed: true };
    if (r.cut) return { kind: "large", mark: sum("large", a.from, old.oid, mark), facts: { sizes } };
    const change = takeApart(r.out);
    if (change.binary) return await this.pictures(a, mark) ?? { kind: "binary", mark: sum("binary", a.from, old.oid, now), facts: { sizes } };

    const oldText = was.toString("utf8"), newText = now.toString("utf8"), oldLines = oldText.split("\n"), newLines = newText.split("\n");
    const stands = standsIn(change, oldLines, newLines);
    if (!stands.old) return null;
    // Only a repo that has its files changed on the way in can say something else than what's in the file.
    if (!stands.now && !await this.filtered(a)) return null;
    let mode = null;
    if (old.runs !== runs(disk.stat)) {
      const { out } = await this.run(repo, ["config", "--type=bool", "--default=true", "--get", "core.fileMode"]);
      if (out.toString().trim() !== "false") mode = { runs: runs(disk.stat) };
    }
    const file = { file: mark }, m = (kind) => sum(kind, a.from, a.was ?? "", mode ? String(mode.runs) : "", change.body);
    if (!change.rows.length) {
      if (a.was) return { kind: "moved", mark: m("moved"), was: a.was, facts: { add: 0, del: 0, ...mode, ...file } };
      return mode ? { kind: "mode", mark: m("mode"), facts: { ...mode, ...file } } : { kind: "same", mark: sum("same"), facts: {} };
    }
    const asGit = stands.now === "ends" ? newText.replaceAll("\r\n", "\n") : newText, x = endsOf(oldText), y = stands.now ? endsOf(asGit) : null;
    const ends = x && y && x !== y ? { ends: [x, y] } : null;
    if (ends && !a.was && oldText.replaceAll("\r\n", "\n") === asGit.replaceAll("\r\n", "\n")) return { kind: "ends", mark: m("ends"), facts: { ...ends, ...mode, ...file } };
    const { body, binary, add, del, ...rows } = change;
    return {
      kind: "change", mark: m("change"), was: a.was, change: rows, size: body.length * 2 + rows.rows.length * 32,
      facts: { lines: { old: count(oldLines), ...(stands.now && { new: count(newLines) }) }, add, del, ...ends, ...mode, ...file },
      sides: { old: { ...side(oldText), key: old.oid, path: a.was ?? a.file, repo }, now: stands.now ? { ...side(newText), key: mark, path: a.file, place: a.place } : null },
    };
  }

  // git's word on whether it changes a file itself on its way in (another encoding, $Id$). A filter is a program, and git.js
  // starts none: a file under one, like Git LFS, is compared as it lies on the disk, with the pointer git has of it.
  async filtered({ repo, now }) {
    const { out } = await this.run(repo, ["check-attr", "-z", "working-tree-encoding", "ident"], { file: now });
    const w = out.toString("utf8").split("\0");
    return [2, 5].some((i) => w[i] && w[i] !== "unspecified" && w[i] !== "unset");
  }

  async deleted(a) {
    const { old, one, repo } = a, sizes = { old: old.size };
    if (one.kind === "picture") { const c = await this.pictures(a, ""); if (c) return c; }
    if (old.size > LARGE) return { kind: "large", mark: sum("large", a.from, old.oid), facts: { sizes } };
    const b = await this.blob(repo, old.oid);
    if (one.kind === "binary" || !isText(b)) return await this.pictures(a, "") ?? { kind: "binary", mark: sum("binary", a.from, old.oid), facts: { sizes } };
    const text = b.toString("utf8"), { add, del, ...rows } = allGone(text);
    return {
      kind: "deleted", mark: sum("deleted", a.from, old.oid), change: rows, size: b.length * 2 + rows.rows.length * 32,
      facts: { lines: { old: del, new: 0 }, add, del }, sides: { old: { ...side(text), key: old.oid, path: a.file, repo }, now: null },
    };
  }

  // Null when one of the sides is something else than a picture.
  async pictures(a, mark) {
    const { on, place, file, disk, old, repo } = a, facts = {};
    const say = (p, size) => p?.kind === "picture" && { size, ...Object.fromEntries(["width", "height", "moves", "clear", "too_large", "broken"].filter((k) => p[k]).map((k) => [k, p[k]])) };
    if (old) { const b = await this.blob(repo, old.oid, PICTURE); facts.old = say(await this.about(() => b), old.size); }
    if (disk.h) {
      facts.new = say(await this.about(async () => {
        const o = await this.openIn(on.ground, place, file, { dir: false }); // about() closes it
        if (o.h && this.markOf(o.stat) === mark) return o.h;
        await o.h?.close();
        throw MOVED;
      }), Number(disk.stat.size));
    }
    return Object.values(facts).some((p) => !p) ? null : { kind: "picture", mark: sum("picture", a.from, old?.oid ?? "", mark), facts: { pictures: facts } };
  }

  async links(a) {
    const { disk, old, repo } = a, links = {}, says = {};
    if (old?.kind === "link") links.old = await this.leads(a, says.old = (await this.blob(repo, old.oid, 8192)).toString("utf8"));
    if (disk.link !== undefined) links.new = await this.leads(a, says.new = disk.link);
    if (says.old !== undefined && says.old === says.new && !a.was) return { kind: "same", mark: sum("same"), facts: {} };
    return { kind: "link", mark: sum("link", a.from ?? "", JSON.stringify(links)), was: a.was, facts: { links } }; // the mark never knows more than the answer
  }

  // Where a link leads, as it's written there, or "outside". A whole path of the Mac is said from the link's own folder.
  async leads({ on, real }, target) {
    const dir = path.dirname(real), to = path.resolve(dir, target), base = inside(on.ground, to);
    if (!base) return "outside";
    const o = await this.openIn(on.ground, base.key, inOf(to, base.at));
    await o.h?.close();
    if (o.state === "outside" || o.state === "git") return "outside";
    return path.isAbsolute(target) ? path.relative(nfc(dir), nfc(to)) || "." : target;
  }

  // A repo inside the repo: its commits.
  async repos(a) {
    const { disk, old, one, repo } = a, commits = {};
    if (!disk.folder && one.letter !== "D") return disk.h ? { state: "file" } : { state: "gone" };
    if (old?.kind === "repo") commits.old = old.oid.slice(0, 7);
    let open = false;
    if (disk.folder && a.from) {
      const { out } = await this.run(repo, ["diff", a.from, "--submodule=short", "--ignore-submodules=none", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames"], { file: a.now });
      const m = /^\+Subproject commit ([0-9a-f]+)(-dirty)?$/m.exec(out.toString("latin1"));
      // Whose work makes it dirty git can't say. With something switched off the list has looked (one.open).
      if (m) { commits.new = m[1].slice(0, 7); open = Boolean(m[2]) && !repo.dark?.length; }
    }
    return { kind: "repo", mark: sum("repo", a.from ?? "", JSON.stringify(commits), String(open)), open, facts: { commits } };
  }

  // --- colours ---

  // Of some rows: { colors }, { later: true } or { none }. Each from its own side's whole text: a "-" from the old one, the
  // others from the new one.
  async paint(on, c, from, upto, wait) {
    let old = false, now = false;
    each(c.change, from, upto, (row) => { if (row[0] === "-") old = true; else if (row[0] !== "\\") now = true; });
    const none = { none: "language" };
    const of = async (s, text) => { try { return s ? await this.colours.lines({ key: s.key, path: s.path, text, within: wait }) : none; } catch (e) { if (e === MOVED) throw no("changed"); this.log("colours:", e?.code ?? e?.name ?? "failed"); return { none: "slow" }; } };
    const { old: x, now: y } = c.sides, made = await Promise.all([
      old && of(x, async () => plain((await this.blob(x.repo, x.key)).toString("utf8"))),
      now && of(y, async () => {
        const o = await this.openIn(on.ground, y.place, y.path, { dir: false });
        try { const b = o.h && this.markOf(o.stat) === y.key && await this.bytes(o); if (!b) throw MOVED; return plain(b.toString("utf8")); } finally { await o.h?.close().catch(() => {}); }
      }),
    ]), asked = made.filter(Boolean);
    if (asked.some((m) => m.later)) return { later: true };
    if (asked.length && !asked.some((m) => m.lines)) return { none: asked[0].none };
    const [a, b] = made, colors = [];
    each(c.change, from, upto, (row, _i, o, n) => {
      const [m, s, line] = row[0] === "-" ? [a, x, o] : [b, y, n], runs = row[0] === "\\" ? "" : m.lines?.[line - 1] ?? "";
      colors.push(runs && line === 1 && s.bom ? `.${runs}` : runs); // a mark in front of the text is a sign of the row
    });
    return { colors: fitting(colors) };
  }

  // Of a file as Files shows it: mark is the one of the file, from and upto are lines, the first is 1.
  async fileColors(on, { place, path: file, mark, from, upto, show }) {
    if (typeof file !== "string") throw no("not_there");
    const o = await this.openIn(on.ground, place, file, { dir: false });
    if (!o.h) { if (!o.state) throw no("not_there"); return { place, path: file, state: o.state, ...(o.up && { up: o.up }), ...(o.tree && { tree: o.tree }) }; }
    try {
      if (show !== true && [file, o.path].some((n) => n && this.isSecretName(n))) return { secret: true };
      if (this.markOf(o.stat) !== mark) throw no("changed");
      if (Number(o.stat.size) > LARGE) return { mark, none: "lines" };
      const made = await this.colours.lines({ key: mark, path: file, within: WAIT, text: async () => { const b = await this.bytes(o); if (!b) throw no("changed"); const t = textOf(b, true); return t ? plain(decode(b.subarray(t.start), t.enc)) : ""; } }); // git takes UTF-16 for no text, Files doesn't
      if (!made.lines) return { mark, none: made.none ?? "slow" };
      const all = made.lines.length + 1, first = within(from, 1, all, 1), end = within(upto, first, Math.min(all, first + LINES), Math.min(all, first + LINES));
      return { mark, from: first, colors: fitting(made.lines.slice(first - 1, end - 1)) };
    } finally { await o.h.close().catch(() => {}); }
  }
}

const UNSURE = new Set(["slow", "reading"]); // it can't be said yet what's there
const EXACT = ["-c", "core.precomposeunicode=false"];
const SLOW = new Error("slow"), MOVED = new Error("moved");
const runs = (stat) => Boolean(Number(stat.mode) & 0o100);
const side = (text) => ({ bom: text.startsWith("\ufeff") });
// As many as one answer may have.
function fitting(colors) {
  let bytes = 0, n = 0;
  while (n < colors.length && (bytes += colors[n].length + 1) <= FULL) n++;
  return colors.slice(0, n || 1).join(";");
}
