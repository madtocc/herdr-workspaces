// What a tap in a chat opens: a step, the rest of a long text, a picture. The same for every agent: its own `opened`,
// `textAt` and `pictures` say what stands in the lines of the file, and here it's decided what of it may leave the Mac.
//
//   c: { agent: { kindOf, newReader, opened, textAt, pictures, keeps }, id, file: a ChatFile, rows: a Rows }
//   await open(c, { step, part, from, show, spots })   the call chat_step
//   await restOf(c, { row, from, show })               the call chat_text, the rest of a long text
//   await picture(c, { pic, show })                    a picture, to be read in pieces
//   placed(c, rows, spots)                          rows as they leave: a file's path as the workspace shows it, as in a step
//   offered(c, answer, step)                        an answer with only the pictures that open now
//   textOf(row), sealed(answer)                        a row, an answer as it leaves: dots in every field that has any words
//
// Two rules stand before everything. A step that names a file whose name says that it holds secrets (also in what came back
// from it, or only in what it's said to be for) gives only the names, and what looks like a key is dots, until the person tapped Show (`show: true`). Dots are put over the whole text and
// only then is it cut, so half a key never slips through, and every place in it stays where it was. The same goes for a
// path before its name is taken out of it, and for the place where the agent itself cut an output.
// `opened` is in every answer after Show, wherever in the text it begins. It's for the worker alone, which writes down that this
// phone saw something, and takes it off.
// It has the names of locked files and never a word that was read.

import fs from "node:fs";
import path from "node:path";
import { no } from "./chatfile.js";
import { cutAt } from "./chatrows.js";
import { base, dotted, hide, kindIn, locksIn, sizeOf, unslashed } from "./chatwords.js";
import { isSecretName, mask } from "./secret.js";
import { picturesIn } from "../picfacts.js";
import { typedIn } from "../startwords.js";

const PIECE = 60000;          // characters of a text at a time
const ROOM = 62 * 1024;       // bytes of an answer, without its small fields
const RAN = 16 * 1024;        // of them for the command, when more has to fit beside it
const CHANGED = 24 * 1024;    // and for the changes, when there's an output
const WIDE = 4000;            // characters of one changed line
const DRAWN = 64 << 20;       // bytes of a picture on the disk

const bytesOf = (x) => Buffer.byteLength(JSON.stringify(x));

// --- rows ---

export const over = (s) => hide(s, mask);
// Every word in it with its dots, whatever the field is called: a new one is covered, too. Only a text that says itself where
// its dots are (`masked`) has them already. seen(): there were some to put.
function veiled(x, seen) {
  if (typeof x === "string") { const d = over(x); if (d !== x) seen(); return d; }
  if (Array.isArray(x)) return x.map((y) => veiled(y, seen));
  if (x === null || typeof x !== "object") return x;
  const own = Array.isArray(x.masked);
  return Object.fromEntries(Object.entries(x).map(([f, y]) => [f, own && (f === "text" || f === "lines") ? y : veiled(y, seen)]));
}
// Where the dots are is only said by a row that has one text. The others with a Show say that there are some.
const SHOWN = new Set(["step", "work", "question"]);
export function textOf(row) {
  let any = false;
  const out = veiled(row, () => { any = true; });
  any ||= [row.line, row.one, row.last].some((s) => typeof s === "string" && s.includes("•")); // put there before it was cut
  return any && SHOWN.has(row.k) ? { ...out, masked: true } : out;
}
// The one door: nothing leaves but through here, or because the person tapped Show.
export function sealed(x) {
  if (Array.isArray(x)) return x.map(sealed);
  if (x === null || typeof x !== "object") return veiled(x, () => {});
  if (typeof x.k === "string") return textOf(x);
  const own = Array.isArray(x.masked);
  return Object.fromEntries(Object.entries(x).map(([f, y]) => [f, own && (f === "text" || f === "lines") ? y : sealed(y)]));
}

// --- where an agent cut an output ---

const CUTS = /\.\.\. ?\[?\d[\d,]* (?:lines|characters|chars|bytes) (?:truncated|omitted)[^\n]*|…\s?\d+ (?:chars|tokens) truncated…|<truncated \d[^<>\n]*>/g;
const MORE = "A0".repeat(60); // it fits every form that mask knows
const ENDS = [MORE, `${MORE}"`, `${MORE}.eyJ${MORE}.${MORE}`, `${MORE}.${MORE}`, `eyJ${MORE}.${MORE}`, `${MORE}@h`, ...Array.from({ length: 40 }, (_, n) => `${MORE.slice(0, n + 1)} `)];
const TRIED = 40000; // characters before cuts that are looked at in all these ways
// Half a key has no form. So what stands before such a cut is dots when it would be a key had it gone on, and then what
// stands right behind the cut is dots, too. In an output with very many cuts the word before each later one is dots, whatever it is.
function halves(text) {
  const out = [];
  let tried = 0;
  for (const [end, next] of [...[...text.matchAll(CUTS)].map((m) => [m.index, m.index + m[0].length]), [text.length, null]]) {
    let to = end, from;
    while (to > 0 && /\s/.test(text[to - 1])) to--;
    for (from = to; from > 0 && to - from < 20000 && !/\s/.test(text[from - 1]);) from--;
    const word = from;
    from = Math.max(0, from - 200);
    const piece = text.slice(from, to), at = tried > TRIED ? (word < to ? word - from : Infinity) : Math.min(...ENDS.flatMap((more) => mask(piece + more).filter(([f, n]) => f < piece.length && f + n > piece.length).map(([f]) => f)));
    tried += piece.length;
    if (at === Infinity || /^\d{1,5}$/.test(piece.slice(at))) continue; // a port isn't a password
    out.push([from + at, to - from - at]);
    const rest = next === null ? null : /^(\s*(?:\.\.\.\]?\s*)?)(\S+)/.exec(text.slice(next, next + 20000));
    if (rest) out.push([next + rest[1].length, rest[2].length]);
  }
  return out;
}
// The marks of an output. kept: whether the agent kept all of it.
export function outMarks(text, kept) {
  const all = mask(text);
  if (kept !== false) return all;
  const out = [];
  for (const [from, n] of [...all, ...halves(text)].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[0] + last[1]) last[1] = Math.max(last[1], from + n - last[0]); else out.push([from, n]);
  }
  return out;
}

// --- a piece of a text ---

// Where a piece from `from` on ends that takes at most `left` bytes.
function endOf(text, from, left) {
  let to = cutAt(text, Math.min(text.length, from + PIECE));
  for (let size; to > from && (size = bytesOf(text.slice(from, to))) > left;) {
    const next = from + Math.floor((to - from) * (left / size) * 0.98), at = cutAt(text, next);
    to = at > from ? at : next;
  }
  return to;
}
// A place as a phone sent it, which may be anything: a number, or of a change [line, sign], where the line counts.
const placeOf = (from) => { const at = Array.isArray(from) ? from[0] : from; return typeof at === "number" || typeof at === "string" ? Math.max(0, Math.floor(Number(at) || 0)) : 0; };
const placeIn = (text, from) => {
  const at = Math.min(text.length, placeOf(from));
  const c = text.charCodeAt(at);
  return at > 0 && c >= 0xdc00 && c < 0xe000 ? at - 1 : at; // never half of a sign
};
function pieceOf(whole, from, left, show, kept) {
  const marks = show ? [] : outMarks(whole, kept), text = dotted(whole, marks), at = placeIn(text, from), to = endOf(text, at, left);
  const masked = marks.filter(([f, n]) => f < to && f + n > at).map(([f, n]) => { const a = Math.max(f, at); return [a - at, Math.min(f + n, to) - a]; });
  return { text: text.slice(at, to), from: at, all: text.length, masked };
}

// The marks in the lines of a change. They're looked for in all of them together, because a key can go over several.
export function marksOf(lines) {
  const marks = mask(lines.map((l) => l[3]).join("\n")), out = [];
  let n = 0, start = 0;
  for (const [from, length] of marks) {
    for (let at = from, end = from + length; at < end;) {
      while (start + lines[n][3].length < at) start += lines[n++][3].length + 1;
      const long = lines[n][3].length, to = Math.min(end, start + long);
      if (to > at) out.push([n, at - start, to - at]);
      at = start + long + 1;
    }
  }
  return out;
}
function changeOf(s, k, from, left, show, name) {
  const c = s.changes[k], marks = show ? [] : marksOf(c.lines), start = Math.min(c.lines.length, placeOf(from));
  const of = new Map();
  for (const [n, f, l] of marks) { if (!of.has(n)) of.set(n, []); of.get(n).push([f, l]); }
  const lines = [], masked = [];
  let size = 0;
  for (let n = start; n < c.lines.length; n++) {
    const [sign, old, now, text] = c.lines[n], mine = of.get(n) ?? [], to = cutAt(text, WIDE), line = [sign, old, now, dotted(text, mine).slice(0, to), ...(to < text.length ? [text.length - to] : [])];
    size += bytesOf(line) + 1;
    if (size > left && (lines.length || left < 1024)) break;
    for (const [f, l] of mine) if (f < to) masked.push([lines.length, f, Math.min(l, to - f)]);
    lines.push(line);
  }
  return { name: base(show ? c.path : over(c.path)), path: name(c.path), ...(c.from ? { was: name(c.from) } : {}), new: c.new === true, whole: c.whole === true, from: start, lines, more: c.lines.length - start - lines.length, secret: false, masked };
}

// --- names of places ---

// spots: [[full path, name], …], the folders of the workspace. Without one the folder the agent began in goes by its name.
// Whatever lies elsewhere has only its own name. No answer has a full path. put: what puts the dots, over whole paths.
function namer({ folder: own, began: first }, spots, put) {
  const folder = own && put(own), began = first && put(first);
  const all = [...(spots ?? []).map(([at, name]) => [put(at), put(name)]), ...(began ? [[began, base(began)]] : [])].map(([at, name]) => [unslashed(at), name]).filter(([at]) => at);
  const within = (p, at) => p === at || p.startsWith(`${at}/`);
  const where = (full) => {
    if (!full) return null;
    const p = put(full);
    const [at, name] = all.filter(([a]) => within(p, a)).sort((a, b) => b[0].length - a[0].length)[0] ?? [];
    return at ? name + p.slice(at.length) : base(p);
  };
  const inside = folder && unslashed(folder);
  const file = (p) => {
    if (!p) return null;
    const full = put(String(p)), q = full.length > 4096 ? full : path.posix.normalize(full); // none is that long
    if (!/^[/~]/.test(q)) return q.startsWith("..") ? base(q) : q;
    return folder && within(q, inside) && q !== folder ? q.slice(inside.length + 1) : where(q);
  };
  return { where, file };
}

// Rows keep a file's whole path, which never leaves.
export const placed = (c, rows, spots = null) => rows.map((r) => (r.k === "file" ? { ...r, path: namer(c.rows.placeOf(r.id), spots, over).file(r.path) } : r));

// --- a step ---

async function lineAt(c, place) {
  if (!place) return null;
  const b = await c.file.bytes(place.pos, place.len);
  if (b.length !== place.len) throw no("changed");
  return b;
}
// The files of a step whose names say that they hold secrets.
export function locksOf(x, s) {
  const names = [s.path, ...s.changes.flatMap((c) => [c.path, c.from]), ...s.named].filter((p) => p && isSecretName(p));
  names.push(...locksIn(x.step?.what, s, isSecretName, mask));
  if (!names.length && x.step?.secret) names.push(...String(x.step.line ?? "").split(", "));
  return [...new Set(names.map((p) => base(over(p))))];
}
export const isStep = (x) => x?.is === "call" && x.big !== "question" && x.big !== "plan";

export async function open(c, { step, part = null, from = 0, show = false, spots = null }) {
  const x = c.rows.found(step);
  if (!isStep(x) || x.id !== step) throw no("changed"); // the conversation is there, only this isn't
  const at = c.rows.placeOf(step), call = await lineAt(c, at), result = await lineAt(c, at.result), s = c.agent.opened(call, result, at.i, at.result?.i ?? 0);
  if (part !== null && part !== "ran" && part !== "out" && !(Number.isInteger(part) && s.changes[part])) throw no("changed");
  const locks = locksOf(x, s), yes = show === true;
  if (locks.length && !yes) return { secret: true, names: locks };
  const name = namer(at, spots, yes ? String : over), first = part === null, want = (p) => first || part === p;
  // An answer has room for so much. What's short leaves its room to the others.
  let left = ROOM;
  const text = (whole, most, more, kept) => { if (!whole) return null; const { masked, ...t } = pieceOf(whole, first ? 0 : from, Math.min(left, most), yes, kept); left -= bytesOf(t.text); return { ...t, ...more, masked }; };
  const about = s.about ? cover(s.about, yes) : null;
  left -= about ? bytesOf(about) : 0;
  const ran = want("ran") ? text(s.ran, first && (s.out || s.changes.length) ? RAN : ROOM, { cut: false }) : null;
  const wide = first ? Math.min(CHANGED, s.changes.reduce((n, x) => n + 200 + x.lines.reduce((m, l) => m + Math.min(WIDE, l[3].length) + 24, 0), 0)) : 0;
  const out = want("out") ? text(s.out, left - wide, { cut: s.kept === false }, s.kept) : null;
  const changes = [];
  s.changes.forEach((_, k) => {
    if (!first && part !== k) return;
    const c = changeOf(s, k, first ? 0 : from, first ? Math.floor(left / (s.changes.length - k)) : ROOM, yes, name.file);
    left = Math.max(0, left - bytesOf(c));
    changes.push(c);
  });
  const place = (at.result ?? at).pos.toString(36), more = [];
  if (first) for (const l of at.also) c.agent.pictures(await lineAt(c, l)).forEach((p, n) => more.push({ ...p, pic: `${l.pos.toString(36)}-${n}` }));
  return {
    ran, about: first ? about : null, where: name.where(s.where ?? at.folder), path: name.file(s.path), line: s.line ?? null, out, changes,
    named: first ? s.named.map(name.file) : [],
    pics: first ? [...s.pics.map((p) => ({ ...p, pic: `${place}-${p.pic}` })), ...more].filter((p) => !p.data || kindIn(p.data)).map((p) => ({ pic: p.pic, kind: p.kind ?? null, ...(p.data ? { ...measured(p.data), size: p.data.length } : { w: p.w ?? null, h: p.h ?? null, size: p.size ?? null }) })) : [],
    ...(yes ? { opened: { of: "step", id: step, on: locks.join(", ") } } : {}),
  };
}
const cover = (text, show) => { const s = show ? text : over(text); return s.slice(0, cutAt(s, 2000)); };

// --- the rest of a text ---

// The whole text of a row, or null when it has none.
export async function wholeOf(c, x) {
  if (!x.row || typeof x.row.text !== "string") return null;
  const at = c.rows.placeOf(x.id), long = x.row.text.length + (x.row.more ?? 0);
  // A plan can come back changed. The one that's shown is as long as the row says.
  if (x.big === "plan" && at.result) { const t = c.agent.textAt(await lineAt(c, at.result), at.result.i); if (typeof t === "string" && t.length === long) return t; }
  const t = c.agent.textAt(await lineAt(c, at), at.i);
  return typeof t === "string" ? t : null;
}
// The same as it was written: without the lines that name a phone's pictures, and without the Mac's words around an idea.
export async function writtenOf(c, x) {
  const t = await wholeOf(c, x);
  if (t === null || (x.is !== "me" && x.is !== "put")) return t;
  const { text } = picturesIn(t, c.rows.pictured);
  return typedIn(text) ?? text;
}
export async function restOf(c, { row, from = 0, show = false }) {
  const x = c.rows.found(row), yes = show === true;
  if (!x || x.id !== row) throw no("changed");
  if (x.big === "question") return { row, asks: yes ? x.row.asks : sealed(x.row.asks), ...(yes ? { opened: { of: "text", id: row, on: "" } } : {}) };
  const whole = await writtenOf(c, x);
  if (whole === null) throw no("changed");
  const { text, from: at, all, masked } = pieceOf(whole, from, ROOM, yes);
  return { row, from: at, text, all, more: all - at - text.length, masked, ...(yes ? { opened: { of: "text", id: row, on: "" } } : {}) };
}

// --- pictures ---

const measured = (b) => { const s = sizeOf(b.subarray(0, 192 << 10).toString("base64")); return { w: s?.w ?? null, h: s?.h ?? null }; };

// Whether a picture opens: the one rule, for the rows and steps that offer it and for the tap, whichever agent it is. p: { data },
// or { path, size, at } as shown() takes it, where size null is whatever the disk says. Answers what's read of it, or null. own: it
// lies in the folder the agent keeps for this very conversation. sent: it came from a phone, [phone, pic], in Herdr's own folder.
function drawn(c, p) {
  let disk = null;
  try { disk = p.data ? null : shown({ ...p, size: p.size ?? fs.statSync(p.path).size }); } catch { return null; }
  const start = p.data ? p.data.subarray(0, 256 << 10) : disk.start, kind = kindIn(start);
  if (!kind) { disk?.close(); return null; }
  return {
    kind, ...measured(start), size: p.data ? p.data.length : disk.size, at: disk?.at ?? null, own: disk !== null && inOwn(c, disk.at), sent: p.sent ?? null,
    read: async (at, most) => (p.data ? p.data.subarray(at, at + most) : disk.read(at, most)),
    check: () => (disk ? disk.check() : null),
    close: () => disk?.close(),
  };
}
function inOwn(c, at) { try { return c.agent.keeps?.(c.id, at) === true; } catch { return false; } }

// What isn't there any more, was written anew or is no picture is taken out of an answer before it leaves; a step's row only has
// their number. One that a phone sent stays, and says that it's gone. step: whose answer it is, when it has no rows. `lies`: [{ row, pic, real, own, sent }], where the others are, for the
// worker alone, which knows whose folders those are and takes more out.
export function offered(c, said, step = null) {
  const lies = [];
  const only = (row, x) => {
    const all = x.pics === undefined ? undefined : c.rows.lies.get(row);
    if (!all) return x;
    const here = new Map(all.map((p) => [p.pic, drawn(c, p)])), sent = new Set(all.filter((p) => p.sent).map((p) => p.pic));
    for (const [pic, d] of here) if (d) { d.close(); lies.push({ row, pic, real: d.at, own: d.own, ...(d.sent && { sent: d.sent }) }); }
    return { ...x, pics: Array.isArray(x.pics) ? x.pics.filter((p) => here.get(p.pic) !== null || sent.has(p.pic)).map((p) => { const d = here.get(p.pic); return d === null ? { ...p, gone: true } : d ? { ...p, w: p.w ?? d.w, h: p.h ?? d.h, size: p.size ?? d.size } : p; }) : x.pics - [...here.values()].filter((d) => !d).length };
  };
  const out = step === null ? said : only(step, said);
  return { said: Array.isArray(out.rows) ? { ...out, rows: out.rows.map((r) => only(r.id, r)) } : out, lies };
}

// A picture that a row or a step of this very conversation shows: { head, at, read(at, most), check(), close() }, as bytes.js
// takes it. Everything else is not_there, whatever the phone made up. `at`: where it lies on the disk, else null, and `own` as in
// drawn(), and `sent`; they stay inside the Mac, and whoever sends it asks first whether that folder may be seen. `opened`: as in a step when it was locked,
// else null.
export async function picture(c, { pic, show = false }) {
  const [, where, file, nth] = /^([0-9a-z]{1,11})-([fp]?)(\d{1,4})$/.exec(String(pic)) ?? [], pos = parseInt(where, 36), n = Number(nth);
  if (!where) throw no("not_there");
  const mine = c.rows.entries.filter((x) => (x.picsAt ?? x).pos === pos || x.res?.pos === pos || x.also?.some((l) => l.pos === pos));
  let found = null, name = "picture", locks = [];
  for (const x of mine) {
    if (found) break;
    if (file === "p") { found = c.rows.lies.get(x.id)?.find((p) => p.sent && p.pic === pic) ?? null; continue; }
    if (x.is !== "call") { if (!file && x.row?.pics?.some?.((p) => p.pic === pic)) found = c.agent.pictures(await lineAt(c, x.picsAt ?? x))[n] ?? null; continue; }
    const at = c.rows.placeOf(x.id), also = at.also.find((l) => l.pos === pos);
    if (!isStep(x) || (!also && (at.result ?? at).pos !== pos)) continue;
    const s = c.agent.opened(await lineAt(c, at), await lineAt(c, at.result), at.i, at.result?.i ?? 0), p = also ? !file && c.agent.pictures(await lineAt(c, also))[n] : s.pics.find((q) => `${pos.toString(36)}-${q.pic}` === pic);
    if (!p) continue;
    locks = locksOf(x, s);
    if (locks.length && show !== true) throw no("not_there");
    if (s.path) name = base(over(s.path)).replace(/\.\w{1,5}$/, "") || name;
    found = p;
  }
  const p = found && drawn(c, found);
  if (!p) throw no("not_there");
  const { kind, w, h, size, at, own, sent, read, check, close } = p;
  return {
    head: { name: `${over(name)}.${kind === "jpeg" ? "jpg" : kind}`, kind: "picture", type: `image/${kind}`, size, mark: String(pic), width: w, height: h },
    at, own, sent, read, check, close,
    opened: locks.length ? { of: "step", on: locks.join(", ") } : null,
  };
}

// Git's own folder and those Herdr keeps for the workspaces open nowhere on a phone, so no picture in them does.
const KEPT = /\/(?:\.git|\.herdr\/workspaces)(?:\/|$)/i;
// The very file that a step showed: opened once, no link, as large as it was then and not written to since. A link on the
// way to it has to be older than the step, so nobody can put another place there afterwards. A file with a second name that got
// one since may be another one's, put in its place: then it isn't taken.
function shown({ path: p, size, at }) {
  let fd = null;
  const gone = () => { if (fd !== null) fs.closeSync(fd); return no("not_there"); };
  try {
    if (!path.isAbsolute(p) || path.normalize(p) !== p || !at) throw gone();
    for (let dir = path.dirname(p); dir !== "/"; dir = path.dirname(dir)) { const s = fs.lstatSync(dir); if (s.isSymbolicLink() && Math.max(s.ctimeMs, s.birthtimeMs) > at) throw gone(); }
    fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const s = fs.fstatSync(fd), real = fs.realpathSync(p), r = fs.lstatSync(real);
    if (!s.isFile() || r.ino !== s.ino || r.dev !== s.dev || s.size !== size || s.size > DRAWN || s.mtimeMs > at || (s.nlink > 1 && s.ctimeMs > at) || isSecretName(real) || KEPT.test(p) || KEPT.test(real)) throw gone();
    const read = (from, most) => { const b = Buffer.alloc(Math.max(0, Math.min(most, s.size - from))); return b.subarray(0, fs.readSync(fd, b, 0, b.length, from)); };
    let open = true;
    return {
      size: s.size, at: real, start: read(0, 256 << 10), read,
      check: () => { const now = fs.fstatSync(fd); return now.size === s.size && now.mtimeMs === s.mtimeMs && now.nlink > 0 ? null : "changed"; },
      close: () => { if (open) { open = false; fs.closeSync(fd); } },
    };
  } catch (e) { throw e?.word ? e : gone(); }
}
