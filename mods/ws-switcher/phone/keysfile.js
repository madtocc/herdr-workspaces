// Our lines in ~/.ssh/authorized_keys, the file sshd reads. Only lines that end in "herdr-phone:<an id of ours>" are ever
// changed; every other byte stays as it is, whatever it is. A line of ours that was commented out isn't ours any more.
//
// A line is only added with `add`, which pairing alone passes. Everything else changes a line that's there or takes it out:
// someone who takes a phone's line out by hand means it, and nothing here puts it back.
//
// The file is written anew and renamed into place, so sshd never reads half of it, and a stop in between leaves the old
// one. A file that another program renamed there in the microseconds between the last look and that is gone: it can't be
// kept, but it's seen afterwards, and said.
//
// A program that had the old file open may still write into that one, so it's looked at for 10 minutes. A line added there
// goes into the file that's there now only while the very process that replaced it has watched it without a gap: after one,
// somebody may have added that line by hand and taken it out again, and nothing a person took out ever comes back. Then,
// and when the old one was written anew or the new one is empty or gone, the key is only said to be missing. Nothing of
// ours is taken from an old file, and a key that stands in the file in another line isn't said. So that a kill can be said
// too, it keeps a second name in keys-old/ beside the lock.
//
// A line taken out of the old one (or changed there) stays in the new one: which was meant can't be told, and no key of the
// person's is taken out by guessing. What's said is in worker.log, and in keys-kept.json for the page.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { locked, read, write } from "./book.js";
import { isNet } from "./homenet.js";
import { SameFile } from "./samefile.js";

const OURS = /^(?![ \t]*#).* herdr-phone:([cp][0-9a-f]{10})\r?$/;
// One of ours that was altered on the way: it starts our `line` for an id of ours, whatever stands behind it.
const LIKE_OURS = /^(?![ \t]*#).*\/line' ([cp][0-9a-f]{10})/;
export const FROM = "100.64.0.0/10,fd7a:115c:a1e0::/48"; // Tailscale's addresses, nothing else gets as far as the key
// Behind them, while a phone may come in from the home network: this mark and that network's range. The mark lets nobody
// in, it's a pattern that can only refuse. It says that the range is from here, so that it can be taken out again.
const MARK = "!herdr-home", RANGE = new RegExp(`,${MARK},([\\d./]+)"`);
export const opened = (from, range) => (range ? `${from},${MARK},${range}` : from);

// kind: "live" starts `line` for this id; "used" and "removed" only say so.
export function lineFor({ id, key, kind, dir, from = FROM, end = null }) {
  if (!/^[cp][0-9a-f]{10}$/.test(id) || !/^(ssh-ed25519|ecdsa-sha2-nistp256) [A-Za-z0-9+/]+={0,2}$/.test(key)) throw new Error("not a key of ours");
  if (!["live", "used", "removed"].includes(kind)) throw new Error("not a kind of line");
  // eslint-disable-next-line no-control-regex
  if (/["\\'\x00-\x1f\x7f]/.test(dir) || /[^\x00-\x7f]/.test(from)) throw new Error("a quote or a backslash in the home folder's name can't go into this line");
  const command = kind === "live" ? `/bin/sh '${dir}/line' ${id}` : `/bin/echo 'HRDRPH1 ${kind}'`;
  const ends = end ? `expiry-time="${new Date(end).toISOString().replace(/[-:T]|\.\d+/g, "")}",` : "";
  return `restrict,from="${from}",${ends}command="${command}" ${key} herdr-phone:${id}`;
}

// The file is read and written as latin1, which gives every byte back as it was; ours are written as UTF-8 bytes.
const bytes = (line) => Buffer.from(line, "utf8").toString("latin1");

// The file itself: a link (a dotfiles folder) is followed and stays a link. A link whose file isn't there now (a disk
// that's away) throws: written then, ours would take the link's place, and the person's own keys would be gone.
function target(file) {
  try { return fs.realpathSync(file); } catch (e) { if (e.code !== "ENOENT") throw e; }
  let st = null;
  try { st = fs.lstatSync(file); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (st?.isSymbolicLink()) throw new Error("authorized_keys is a link, and the file it leads to isn't there");
  return file;
}

const kept = new SameFile(), says = (real) => kept.of(real, () => (read(real) ?? Buffer.alloc(0)).toString("latin1"));

// What the file says now: our lines (id -> line), whether there's nothing in it (or it isn't there), and a stamp that's
// another one after any change. One that can't be read throws.
export function look(file) {
  const real = target(file), lines = new Map();
  let st = null;
  try { st = fs.statSync(real, { bigint: true }); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const text = says(real);
  for (const l of text.split("\n")) { const id = OURS.exec(l)?.[1]; if (id && !lines.has(id)) lines.set(id, l); }
  return { lines, empty: !text.trim(), stamp: st ? `${st.ino} ${st.mtimeNs} ${st.size} ${text.length}` : "none" };
}
export const ours = (file) => look(file).lines;

// A phone's entry when it's exactly as lineFor() writes it: { kind, net (the home network's range in it, or null) }. null:
// somebody changed it by hand. how: { dir, from, ranges }.
export function entryOf(line, p, { dir, from = FROM, ranges }) {
  const net = RANGE.exec(line)?.[1] ?? null;
  if (net && !isNet(net, ranges)) return null;
  for (const kind of ["live", "removed"]) {
    try { if (line === bytes(lineFor({ id: p.id, key: p.lineKey, kind, dir, from: opened(from, net) }))) return { kind, net }; } catch {}
  }
  return null;
}
// The same phone's entry may be there more than once (someone copied it), and sshd goes on to the next when one refuses:
// so each is looked at by itself. phones: Map id -> phone. Answers Map id -> { nets (of each that's ours), hand (one was
// changed by hand), mark (one has our mark) }.
export function entriesIn(text, phones, how) {
  const all = new Map();
  for (const l of text.split("\n")) {
    const id = (OURS.exec(l) ?? LIKE_OURS.exec(l))?.[1], p = phones.get(id);
    if (!p) continue;
    const e = entryOf(l, p, how), x = all.get(id) ?? { nets: [], hand: false, mark: false };
    if (e) x.nets.push(e.net); else x.hand = true;
    if (l.includes(MARK)) x.mark = true;
    all.set(id, x);
  }
  return all;
}
// The same text with this range (null: none) in each entry that's ours, in its place. Nothing is added or taken out.
export function withRange(text, phones, range, how) {
  if (range && !isNet(range, how.ranges)) throw new Error("not a range for authorized_keys");
  return text.split("\n").map((l) => {
    const p = phones.get(OURS.exec(l)?.[1]), e = p ? entryOf(l, p, how) : null;
    return e && e.net !== range ? bytes(lineFor({ id: p.id, key: p.lineKey, kind: e.kind, dir: how.dir, from: opened(how.from ?? FROM, range) })) : l;
  }).join("\n");
}
export const textOf = (file) => says(target(file));

// want: Map id -> line (null: take it out). Ids not in it stay as they are. The same id twice (someone copied the line)
// becomes one.
export function edit(text, want, add = false) {
  const done = new Set(), out = [];
  for (const l of text.split("\n")) {
    const id = OURS.exec(l)?.[1];
    if (!id || !want.has(id)) { out.push(l); continue; }
    const w = want.get(id);
    if (w && !done.has(id)) out.push(bytes(w));
    done.add(id);
  }
  const body = out.join("\n");
  const more = add ? [...want].filter(([id, w]) => w && !done.has(id)).map(([, w]) => bytes(w)) : [];
  return more.length ? `${body}${body && !body.endsWith("\n") ? "\n" : ""}${more.join("\n")}\n` : body;
}

const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));

// The whole of an open file, whatever its name is by now.
function readOpen(fd) {
  const b = Buffer.alloc(fs.fstatSync(fd).size);
  let n = 0;
  for (let r = 1; r && n < b.length; n += r) r = fs.readSync(fd, b, n, b.length - n, n);
  return b.subarray(0, n);
}

// The words of a line, and which of them is its key: what follows a key's type, the last such pair in the line, because a
// command in front of it may hold anything. -1: there's none.
function keyIn(line) {
  const words = Buffer.from(line, "latin1").toString("utf8").split(/\s+/).filter(Boolean);
  return [words, words.findLastIndex((w, n) => n > 0 && /^AAAA[A-Za-z0-9+/]+={0,3}$/.test(w) && /^(ssh|ecdsa|sk)-[A-Za-z0-9@.-]+$/.test(words[n - 1]))];
}
// A key as the person knows it: the comment behind it, or else its last characters.
function nameOf(line) {
  const [words, i] = keyIn(line), name = i < 0 ? "a line without a name" : words.slice(i + 1).join(" ") || `…${words[i].slice(-12)}`;
  return name.replace(/\p{C}/gu, "").slice(0, 60);
}
// Those of these lines whose key isn't in the text: in no line that counts, whatever stands in front of it there. Who is told
// that a key is missing adds it, and a second line without its `from=` would open what the first one bounds.
function notIn(text, lines) {
  const key = (l) => { const [words, i] = keyIn(l); return words[i]; }, has = new Set(text.split("\n").filter((l) => !l.trimStart().startsWith("#")).map(key));
  return lines.filter((l) => key(l) === undefined || !has.has(key(l)));
}
// keys-kept.json: names (left in), missing ({ name, at: when it was written }), lost (when a whole file was).
function saidIn(file) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const list = (l, ok) => (Array.isArray(l) ? l.filter(ok) : []);
  return { names: list(j?.names, (n) => typeof n === "string"), missing: list(j?.missing, (m) => typeof m?.name === "string" && Number.isFinite(m.at)), lost: list(j?.lost, Number.isFinite) };
}
// The page has shown these. What was said since it read them stays, also a name it had with another time.
export const heard = (lock, shown) => locked(lock, () => {
  const file = `${path.dirname(lock)}/keys-kept.json`, had = saidIn(file), one = (x) => (typeof x === "object" ? JSON.stringify([x?.name, x?.at]) : x);
  const now = Object.fromEntries(Object.entries(had).map(([k, l]) => { const those = new Set(Array.isArray(shown?.[k]) ? shown[k].map(one) : []); return [k, l.filter((x) => !those.has(one(x)))]; }));
  if (Object.values(now).some((l) => l.length)) write(file, `${JSON.stringify(now)}\n`); else fs.rmSync(file, { force: true });
});
const LOST = "another program saved this file in the same moment, and that was lost";
// Says which keys were left in, which may be missing, or that a whole file was lost (lost), and when that was (at): in the
// log, and in a file the page reads. Both are beside the lock, in our own folder.
function say(lock, at, { left = [], missing = [], lost = false }) {
  const dir = path.dirname(lock), file = `${dir}/keys-kept.json`, had = saidIn(file), names = missing.map(nameOf); // every one: the page counts those it doesn't show
  write(file, `${JSON.stringify({ names: [...new Set([...had.names, ...left.map(nameOf)])], missing: [...had.missing.filter((m) => !names.includes(m.name)), ...[...new Set(names)].map((name) => ({ name, at }))], lost: lost ? [...had.lost, at] : had.lost })}\n`);
  const log = (what) => fs.appendFileSync(`${dir}/worker.log`, `${new Date().toISOString()} authorized_keys: ${what}\n`, { mode: 0o600 });
  if (left.length) log(`taken out or changed while it was being written, and left in: ${left.map(nameOf).join(", ")}`);
  if (missing.length) log(`added while it was being written, and not in it now: ${names.join(", ")}`);
  if (lost) log(LOST);
}

// --- the old files ---

const BEHIND = /^(?![ \t]*#).* herdr-phone:[cp][0-9a-f]{10}/; // one of ours, and whatever was added right behind it
const LATER = 1000;    // how long nothing may have come before a last line without its line break counts as whole
const KEEP = 600000;   // how long an old file is looked at
const GAP = 15000;     // two looks further apart than this didn't watch it: this Mac slept, or the program hung
const WHOLE = /(?:^|\s)(?:ssh|ecdsa|sk)-[\w@.-]+[ \t]+AAAA[A-Za-z0-9+/]+={0,3}(?:\s[^"]*)?$/; // a line with a key in it, to its end
const isKey = (l) => l.trim() !== "" && !l.trimStart().startsWith("#") && !isOurs(l); // what's worth saying
// Ours, also when it was altered: none of these is ever put into the file from an old one.
const isOurs = (l) => !l.trimStart().startsWith("#") && (OURS.test(l) || LIKE_OURS.test(l) || l.includes(`,${MARK},`) || l.includes("'HRDRPH1 "));

// The second name: when it was replaced, a number of its own, whose it is (the program that replaced it, or that took it
// over from one that ended), and how much of its text was seen to, with the sum of that.
const NAME = /^((\d+)-[0-9a-f]{6})-((\d+)\.[0-9a-f]{6})-(\d+)-([0-9a-f]{16})$/;
const ME = `${process.pid}.${crypto.randomBytes(3).toString("hex")}`;
const folder = (lock) => `${path.dirname(lock)}/keys-old`;
const sum = (text) => crypto.createHash("sha256").update(text, "latin1").digest("hex").slice(0, 16);
const nameFor = (which, seen) => `${which}-${ME}-${seen.length}-${sum(seen)}`;
const beside = (real, which) => `${real}.herdr-${which}`; // the new file, until it's renamed into place
const inode = (f) => fs.statSync(f, { bigint: true, throwIfNoEntry: false })?.ino ?? null;
const gone = (f) => { try { fs.lstatSync(f); return false; } catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR"; } }; // not: one that can't be looked at
const runs = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== "ESRCH"; } };

// The old files this process sees to: which -> { which, until (when the last look is), file, lock, fd (open till then), now
// (the clock), name (its second one, or null), mine (this process replaced it and has watched it ever since), seen (its text as
// far as it was seen to; null: that isn't known), at (the last look), stamp and since (how it is, and since when), done
// (nothing more to do while it stays so), timer }.
const olds = new Map();
const stampOf = (st) => `${st.mtimeNs} ${st.size}`;

function secondName(real, which, text, lock) {
  try {
    fs.mkdirSync(folder(lock), { recursive: true, mode: 0o700 });
    fs.linkSync(real, `${folder(lock)}/${nameFor(which, text)}`);
    return nameFor(which, text);
  } catch { return null; }
}
function end(o) {
  clearTimeout(o.timer);
  olds.delete(o.which);
  try { if (o.name) fs.rmSync(`${folder(o.lock)}/${o.name}`, { force: true }); } finally { fs.closeSync(o.fd); }
}

// The text t with these lines in it, and those that weren't put in. They go in front of a last line without its line break,
// which somebody may still be writing. whole: the one of them of which `half` was there before. It goes in the half's place;
// where the half is gone, somebody took it out. A file that's empty or gone stays so.
function withLines(t, lines, whole, half) {
  if (!t.trim()) return [t, lines];
  const rows = t.split("\n"), has = new Set(rows), more = [], not = [];
  for (const l of lines) {
    if (has.has(l)) continue;
    const i = l === whole ? rows.lastIndexOf(half) : -1;
    if (i < 0) { (l === whole ? not : more).push(l); continue; }
    rows[i] = l;
    if (i === rows.length - 1) rows.push("");
  }
  rows.splice(-1, 0, ...more);
  return [rows.join("\n"), not];
}

// One look at an old file, under the lock. last: nobody looks at it again, so what isn't settled is said.
function seeTo(o, at, last) {
  // Another program took it over, because this one didn't look for so long.
  if (o.name && gone(`${folder(o.lock)}/${o.name}`)) {
    let names = [];
    try { names = fs.readdirSync(folder(o.lock)); } catch {}
    o.name = null;
    if (names.some((n) => n.startsWith(`${o.which}-`))) { end(o); return; }
  }
  const st = fs.fstatSync(o.fd, { bigint: true });
  if (stampOf(st) !== o.stamp) Object.assign(o, { stamp: stampOf(st), since: at, done: false });
  const text = readOpen(o.fd).toString("latin1").slice(0, Number(st.size)), still = Math.abs(at - o.since) >= LATER, quiet = last || still;
  const there = () => { try { return textOf(o.file); } catch { return ""; } }; // one that can't be read has none of them, as far as anybody knows
  const wrote = Math.min(Math.max(Number(st.mtimeMs), parseInt(o.which)), at); // when somebody did, for what's said; a program may set that time to any
  let seen = text;
  if (o.seen !== null && text.startsWith(o.seen)) {
    // From the last line that had no line break on (open): whole lines (rows), and what follows the last line break (tail).
    // Behind one of ours that had none, a line of its own begins.
    const start = o.seen.lastIndexOf("\n") + 1, from = start + (BEHIND.exec(o.seen.slice(start))?.[0].length ?? 0), to = Math.max(text.lastIndexOf("\n") + 1, from);
    const open = o.seen.slice(from), rows = text.slice(from, to).split("\n").slice(0, -1), tail = text.slice(to);
    const news = tail !== "" && !(to === from && tail === open), settled = still && WHOLE.test(tail);
    if (news && (last || settled)) rows.push(tail); else if (news) seen = text.slice(0, Math.max(to, o.seen.length));
    let whole = null;
    if (open && rows.length) {
      const rest = rows[0].slice(open.length);
      if (!rest) rows.shift(); // only its line break came
      else if (WHOLE.test(open) && WHOLE.test(rest)) rows[0] = rest; // a key pasted right behind one that was whole
      else whole = rows[0];
    }
    const has = new Set(there().split("\n")), half = news && last && !settled ? rows.at(-1) : null; // still being written, so it's only said
    const all = [...new Set(rows)].filter((l) => l.trim() && !isOurs(l) && !has.has(l)), put = all.filter((l) => l !== half);
    let not = all;
    if (put.length && o.mine) replace(o.file, (t) => { const [next, left] = withLines(t, put, whole, open); not = all.filter((l) => l === half || left.includes(l)); return next; }, o.lock, { now: o.now }); // each try begins with all: the one before may not have come to anything
    not = not.filter(isKey);
    if (not.length) not = notIn(there(), not);
    if (not.length) try { say(o.lock, wrote, { missing: not }); } catch (e) { o.mine = false; throw e; } // it's said at the next look, and nothing is put in twice
  } else {
    // Written anew, from its beginning. A look may fall between two pieces of it, and a line made of both was in neither
    // text: nothing of it is put in any more. The sum alone doesn't tell what was in it before (seen: null).
    o.mine = false;
    const rows = (t) => t.split("\n").map((l) => l.trimEnd()), was = rows(o.seen ?? ""), is = rows(text), tail = is.at(-1);
    const going = tail !== "" && was.some((l) => l !== tail && l.startsWith(tail)); // it ends in half of a line it had: more is to come
    if (!quiet || (going && !last)) seen = o.seen;
    else {
      const now = there(), has = new Set(rows(now)), only = (a, b) => [...new Set(a)].filter((l) => isKey(l) && !b.includes(l));
      const left = only(was, is).filter((l) => has.has(l) && !(l === was.at(-1) && is.some((r) => r.startsWith(l)))), // half of a line that got its rest wasn't taken out
         missing = notIn(now, only(going ? is.slice(0, -1) : is, was).filter((l) => !has.has(l)));
      if (left.length || missing.length) say(o.lock, wrote, { left, missing });
    }
  }
  if (seen !== o.seen) {
    o.seen = seen;
    if (o.name) try { const n = nameFor(o.which, seen); fs.renameSync(`${folder(o.lock)}/${o.name}`, `${folder(o.lock)}/${n}`); o.name = n; } catch {} // then it's said twice at the most
  }
  Object.assign(o, { at, done: quiet || seen === text });
}

// Looks at each old file this process sees to: one stat of each, and more only when something came or its time is up. most:
// as for locked(). leaving: this process ends, and nobody finds one again that has no second name.
function tend(lock, at, most, leaving = false) {
  const todo = [];
  let bad = null;
  for (const o of olds.values()) {
    if (o.lock !== lock) continue;
    // What couldn't be put in for so long, because the file is locked or somebody holds the lock, wasn't watched either. A
    // program that waited while this Mac slept goes on only now, so the 10 minutes begin anew, only to say what comes.
    if (Math.abs(at - o.at) > GAP) Object.assign(o, { mine: false, until: at + KEEP });
    if (at >= o.until) o.mine = false;
    if (!o.done || at >= o.until || (leaving && !o.name) || stampOf(fs.fstatSync(o.fd, { bigint: true })) !== o.stamp) todo.push(o);
    else o.at = at;
  }
  if (todo.length) locked(lock, () => {
    for (const o of todo) try { const last = at >= o.until || (leaving && !o.name); seeTo(o, at, last); if (last && olds.has(o.which)) end(o); } catch (e) { bad ??= e; }
  }, most);
  if (bad) throw bad;
}

// Takes over an old file whose program ended. From here on what comes into it is only said: nobody watched it meanwhile,
// and somebody may have added the same line by hand and taken it out again.
function takeOver(name, file, lock, now) {
  const [, which, when, , , length, was] = NAME.exec(name), one = `${folder(lock)}/${name}`, real = target(file);
  let fd;
  try { fd = fs.openSync(one, "r"); } catch (e) { if (e.code === "ENOENT") return; throw e; }
  try {
    // Stopped before the rename: it's the file that's there still, or it was until another program replaced it, and then the
    // new one still lies beside it.
    if (fs.fstatSync(fd, { bigint: true }).ino === inode(real) || fs.existsSync(beside(real, which))) {
      fs.rmSync(one, { force: true });
      fs.rmSync(beside(real, which), { force: true });
      return;
    }
    const st = fs.fstatSync(fd, { bigint: true }), text = readOpen(fd).toString("latin1").slice(0, Number(length)), mine = `${which}-${ME}-${length}-${was}`;
    fs.renameSync(one, `${folder(lock)}/${mine}`);
    olds.set(which, { which, until: Math.min(Number(when), now()) + KEEP, file, lock, fd, now, name: mine, mine: false, seen: sum(text) === was ? text : null, at: now(), stamp: stampOf(st), since: Number(st.mtimeMs), done: false });
    fd = null;
  } finally { if (fd !== null) fs.closeSync(fd); }
}

// The worker's look, each second, and one at each run of the command. One that belongs to a program that still runs is left
// to it, for as long as it could be looking. Nobody's lock is waited for (most): the next look does it.
export function lookBack(file, lock, { now = Date.now, most = 0 } = {}) {
  const at = now();
  let free = [], bad = null;
  // Only a plain file is one of ours: opening a pipe would wait for ever. Where the folder can't be read, this process still
  // sees to those it holds itself.
  try {
    free = fs.readdirSync(folder(lock)).sort().filter((n) => { const m = NAME.exec(n); return m && m[3] !== ME && (Number(m[4]) === process.pid || !runs(Number(m[4])) || Math.abs(at - Number(m[2])) >= KEEP + 2 * GAP) && fs.lstatSync(`${folder(lock)}/${n}`, { throwIfNoEntry: false })?.isFile(); });
  } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") bad = e; }
  if (free.length) locked(lock, () => { for (const n of free) try { takeOver(n, file, lock, now); } catch (e) { bad ??= e; } }, most);
  tend(lock, at, most);
  if (bad) throw bad;
}

// The look a second after a change, also in a program that never looks back. It's made again when somebody held the lock or
// is in the middle of a line, for 10 seconds.
function soon(o, tries) {
  o.timer = null;
  let again = true;
  try { tend(o.lock, o.now(), 0); again = !o.done; } catch {}
  if (again && tries < 10 && olds.has(o.which)) o.timer = setTimeout(soon, LATER, o, tries + 1);
}
process.on("exit", () => {
  for (const o of new Map([...olds.values()].map((x) => [x.lock, x])).values()) try { tend(o.lock, o.now(), undefined, true); }
  catch (e) { console.error(`authorized_keys: a change another program made just now may be missing: ${e.message}`); }
});
// For a program that's about to end: how long it should wait for that look (ms).
export const settling = () => ([...olds.values()].some((o) => o.timer) ? LATER + 100 : 0);

// --- changing the file ---

// Whether somebody's own file was there between the old one (fd) and ours (made), and is lost: one rename gives both, and
// the folder, the same change time, within 3 microseconds. When theirs came first, the old one's is at least 50 earlier. A
// write changes that time too. Into ours: then the folder's tells. Into the old one: then the folder has two names less than
// at the last look, theirs from before its rename and ours, and not one. was, had: the old one and the folder at that look.
function tookTheirs(fd, made, real, was, had) {
  const old = fs.fstatSync(fd, { bigint: true }), a = fs.fstatSync(made, { bigint: true }).ctimeNs, dir = fs.statSync(path.dirname(real), { bigint: true }), b = dir.mtimeNs;
  if (old.mtimeNs !== was.mtimeNs && old.mtimeNs === old.ctimeNs) return had.nlink - dir.nlink >= 2n;
  return (a < b ? a : b) - old.ctimeNs > 10000n;
}

// Changes the file, or leaves it exactly as it was and throws. want: as for edit(), or what makes the new text of the one
// that's there. most: as for locked(). now: the clock. between and renamed: for tests, called right before the last
// look and right after the file is in its place (with the old file, open for writing at its end).
export const change = (file, want, lock, { most, ...more } = {}) => locked(lock, () => replace(file, want, lock, more), most);
// The same under the lock. The only way anything gets into the file.
function replace(file, want, lock, { add = false, now = Date.now, between = () => {}, renamed = null }) {
  for (let tries = 1; tries <= 20; tries++) {
    const real = target(file), when = now(), which = `${when}-${crypto.randomBytes(3).toString("hex")}`, tmp = beside(real, which);
    let st = null, fd = null, made = null, name = null, kept = false;
    try { st = fs.statSync(real); } catch (e) { if (e.code !== "ENOENT") throw e; }
    if (st && (!st.isFile() || st.size > 1e6)) throw new Error("authorized_keys isn't a file this can change");
    try {
      try { if (st) fd = fs.openSync(real, "r"); } catch (e) { if (e.code === "ENOENT") continue; throw e; } // gone just now
      const before = fd === null ? null : readOpen(fd);
      const text = (before ?? Buffer.alloc(0)).toString("latin1"), after = Buffer.from(typeof want === "function" ? want(text) : edit(text, want, add), "latin1");
      if (after.equals(before ?? Buffer.alloc(0))) return { tries, changed: false };
      if (!before && !fs.existsSync(path.dirname(file))) fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      made = fs.openSync(tmp, "wx", 0o600);
      if (before) name = secondName(real, which, text, lock); // once tmp is there: as long as it is, nothing was replaced (takeOver)
      fs.writeFileSync(made, after);
      if (st) fs.fchmodSync(made, st.mode & 0o777);
      fs.fsyncSync(made);
      between(tries);
      if (!same(read(real), before)) continue; // someone else wrote meanwhile: again, on theirs
      if (before) {
        const test = renamed ? fs.openSync(real, "a") : null, was = fs.fstatSync(fd, { bigint: true }), had = fs.statSync(path.dirname(real), { bigint: true });
        if (inode(real) !== was.ino) { if (test !== null) fs.closeSync(test); continue; } // the last look, right before the rename
        fs.renameSync(tmp, real);
        try { if (tookTheirs(fd, made, real, was, had)) say(lock, now(), { lost: true }); } catch (e) { console.error(`authorized_keys: ${LOST}, and the page can't be told: ${e.message}`); }
        const o = { which, until: when + KEEP, file, lock, fd, now, name, mine: true, seen: text, at: when, stamp: null, since: when, done: false };
        kept = true;
        olds.set(which, o);
        o.timer = setTimeout(soon, LATER, o, 1);
        if (test !== null) { renamed(test); fs.closeSync(test); }
        try { seeTo(o, now(), false); } catch {} // the next look tries again
      } else try { fs.linkSync(tmp, real); } catch (e) { if (e.code === "EEXIST") continue; throw e; } // never over a file that's there now
      return { tries, changed: true };
    } finally {
      if (name && !kept) fs.rmSync(`${folder(lock)}/${name}`, { force: true });
      fs.rmSync(tmp, { force: true });
      if (made !== null) fs.closeSync(made);
      if (fd !== null && !kept) fs.closeSync(fd);
    }
  }
  throw new Error("another program keeps writing authorized_keys");
}
