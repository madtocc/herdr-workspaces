// Our lines in ~/.ssh/authorized_keys, the file sshd reads. Only lines that end in "herdr-phone:<an id of ours>" are ever
// changed; every other byte stays as it is, whatever it is. A line of ours that was commented out isn't ours any more.
//
// A line is only added with `add`, which pairing alone passes. Everything else changes a line that's there or takes it out:
// someone who takes a phone's line out by hand means it, and nothing here puts it back.
//
// The file is written anew and renamed into place, so sshd never reads half of it, and a stop in between leaves the old
// one. A program that had the old file open may still write into that one: it's looked at once more right after the rename
// and a second later, and lines added there are added to the new file. A line taken out of the old one (or changed there)
// stays in the new one: which was meant can't be told, and no key of the person's is taken out by guessing. It's written
// in worker.log, and in keys-kept.json for the page.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { locked, read, write } from "./book.js";
import { isNet } from "./homenet.js";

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

// What the file says now: our lines (id -> line), whether there's nothing in it (or it isn't there), and a stamp that's
// another one after any change. One that can't be read throws.
export function look(file) {
  const real = target(file), lines = new Map();
  let st = null;
  try { st = fs.statSync(real, { bigint: true }); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const text = (read(real) ?? Buffer.alloc(0)).toString("latin1");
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
export const textOf = (file) => (read(target(file)) ?? Buffer.alloc(0)).toString("latin1");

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

// A key as the person knows it: the comment behind it, or else its last characters. The key is what follows its type, the
// last such pair in the line, because a command in front of it may hold anything.
function nameOf(line) {
  const words = Buffer.from(line, "latin1").toString("utf8").split(/\s+/).filter(Boolean);
  const i = words.findLastIndex((w, n) => n > 0 && /^AAAA[A-Za-z0-9+/]+={0,3}$/.test(w) && /^(ssh|ecdsa|sk)-[A-Za-z0-9@.-]+$/.test(words[n - 1]));
  const name = i < 0 ? "a line without a name" : words.slice(i + 1).join(" ") || `…${words[i].slice(-12)}`;
  return name.replace(/\p{C}/gu, "").slice(0, 60);
}
// Says which keys were left in: in the log, and in a file the page reads. Both are beside the lock, in our own folder.
function sayKept(lock, lines) {
  const dir = path.dirname(lock), file = `${dir}/keys-kept.json`, names = lines.map(nameOf);
  let had = [];
  try { had = JSON.parse(fs.readFileSync(file, "utf8")).names; } catch {}
  write(file, `${JSON.stringify({ names: [...new Set([...had, ...names])].slice(-20) })}\n`);
  fs.appendFileSync(`${dir}/worker.log`, `${new Date().toISOString()} authorized_keys: taken out or changed while it was being written, and left in: ${names.join(", ")}\n`, { mode: 0o600 });
}

// Lines that someone added to the old file since it was read go into the file that's there now. last: the second look,
// which also takes a last line without its line break (at the first it may be half written) and says what was left in.
// What the first look added is remembered: if the person takes it out in between, it stays out.
function carryOver({ fd, before, file, lock, carried }, last) {
  const now = readOpen(fd);
  if (same(now, before)) return;
  const all = now.toString("latin1").split("\n"), rows = [...all], had = new Set(before.toString("latin1").split("\n"));
  const tail = rows.pop(); // what follows the last line break
  if (last && tail) rows.push(tail);
  const real = target(file), there = (read(real) ?? Buffer.alloc(0)).toString("latin1"), has = new Set(there.split("\n"));
  const more = [...new Set(rows)].filter((l) => l.trim() && !had.has(l) && !has.has(l) && !carried.has(l) && !OURS.test(l) && !LIKE_OURS.test(l));
  if (more.length) {
    fs.appendFileSync(real, Buffer.from(`${there && !there.endsWith("\n") ? "\n" : ""}${more.join("\n")}\n`, "latin1"));
    for (const l of more) carried.add(l);
  }
  if (!last) return;
  const still = new Set(all.map((l) => l.trimEnd()));
  const kept = [...had].filter((l) => l.trim() && !l.trimStart().startsWith("#") && !OURS.test(l) && !still.has(l.trimEnd()) && has.has(l));
  if (kept.length) sayKept(lock, kept);
}

// The old files that are still to be looked at once more. A program that ends before that does it on its way out.
const old = new Set();
// most: 0 in a worker that runs, which has lines to end meanwhile: it tries again a second later, for 10 seconds.
function lastLook(o, most) {
  if (!old.has(o)) return;
  clearTimeout(o.timer);
  let why = null;
  try { locked(o.lock, () => carryOver(o, true), most); } catch (e) { why = e; }
  if (why && most === 0 && ++o.tries < 10) { o.timer = setTimeout(() => lastLook(o, 0), LATER); return; }
  old.delete(o);
  if (why) console.error(`authorized_keys: a change another program made just now may be missing: ${why.message}`);
  try { fs.closeSync(o.fd); } catch {}
}
process.on("exit", () => { for (const o of [...old]) lastLook(o); });
// For a program that's about to end: how long it should wait for that look (ms).
export const settling = () => (old.size ? LATER + 100 : 0);
const LATER = 1000;

// Changes the file, or leaves it exactly as it was and throws. want: as for edit(), or what makes the new text of the one
// that's there. most: as for locked(). between and renamed: for tests, called right before the last
// look and right after the rename (with the old file, open for writing at its end).
export function change(file, want, lock, { add = false, most, between = () => {}, renamed = null } = {}) {
  return locked(lock, () => {
    for (let tries = 1; tries <= 20; tries++) {
      const real = target(file);
      let st = null, fd = null, kept = false;
      try { st = fs.statSync(real); } catch (e) { if (e.code !== "ENOENT") throw e; }
      if (st && (!st.isFile() || st.size > 1e6)) throw new Error("authorized_keys isn't a file this can change");
      const tmp = `${real}.herdr-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
      try {
        try { if (st) fd = fs.openSync(real, "r"); } catch (e) { if (e.code === "ENOENT") continue; throw e; } // gone just now
        const before = fd === null ? null : readOpen(fd);
        const text = (before ?? Buffer.alloc(0)).toString("latin1"), after = Buffer.from(typeof want === "function" ? want(text) : edit(text, want, add), "latin1");
        if (after.equals(before ?? Buffer.alloc(0))) return { tries, changed: false };
        if (!before && !fs.existsSync(path.dirname(file))) fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const n = fs.openSync(tmp, "wx", 0o600);
        try { fs.writeFileSync(n, after); if (st) fs.fchmodSync(n, st.mode & 0o777); fs.fsyncSync(n); } finally { fs.closeSync(n); }
        between(tries);
        if (!same(read(real), before)) continue; // someone else wrote meanwhile: again, on theirs
        const test = renamed && before ? fs.openSync(real, "a") : null;
        if (before) fs.renameSync(tmp, real);
        else try { fs.linkSync(tmp, real); } catch (e) { if (e.code === "EEXIST") continue; throw e; } // never over a file that's there now
        if (test !== null) { renamed(test); fs.closeSync(test); }
        if (before) {
          const o = { fd, before, file, lock, carried: new Set(), tries: 0 };
          kept = true;
          old.add(o);
          o.timer = setTimeout(() => lastLook(o, 0), LATER);
          try { carryOver(o, false); } catch {} // the look a second later tries again
        }
        return { tries, changed: true };
      } finally { fs.rmSync(tmp, { force: true }); if (fd !== null && !kept) fs.closeSync(fd); }
    }
    throw new Error("another program keeps writing authorized_keys");
  }, most);
}
