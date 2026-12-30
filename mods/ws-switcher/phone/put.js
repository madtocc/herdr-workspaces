// The one writer for what a phone changes in the person's own files: whole or not at all, through a link to the file it
// leads to, with the file's mode kept, and never over something that was written since it was read.
//
// workspace.jsonc has a lock file that herdr-ws-spec takes too, so the two never write at once. Herdr's window takes none,
// so what's there is compared once more right before the new text takes its place. A window can't be kept from
// writing in between, as it can't today between itself and herdr-ws-spec: that's 0.5 ms as a rule, 4 ms for one in twenty, 10 ms
// at most (measured on a Mac at work). With a write about every 30 ms from both, 2 to 3 of 100 of the other one's are lost.
// Whoever asks for `exact` (an automation's switch) loses none: there the two files change places, and what came out is looked at.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const TRIES = 5;       // how often the change is made again because somebody else wrote in between
const WAITS = 150;     // how often to look for the lock again,
const APART = 20;      // so many ms apart
const LEFT = 60000;    // a lock older than that was left behind, whoever has it
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
const token = () => `${process.pid}.${Date.now()}.${crypto.randomBytes(5).toString("hex")}`;

// --- one file ---

// What's in a file now: { bytes, text }. bytes is null when it isn't there, text is null when it isn't UTF-8: written
// again it would change where nobody typed. Throws when it can't be read.
export function seen(file) {
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (e) { if (e.code === "ENOENT") return { bytes: null, text: null }; throw e; }
  try { return { bytes, text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) }; } catch { return { bytes, text: null }; }
}
// The same, but one that's empty is looked at once more a moment later: an editor may empty a file before it writes it.
export async function settled(file) { const now = seen(file); if (now.bytes?.length !== 0) return now; await pause(APART); return seen(file); }
const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));

// Puts `next` where `was` (seen()) is: "in", "changed" when it isn't there any more, or "write" when it can't be written.
// was.bytes null: the file is made, and never over one that came meanwhile. next null: it goes. last(): asked when all is
// ready, right before; what it throws goes on, and nothing was written. Never makes a folder.
export function swap(file, was, next, last = () => {}, exact = false) {
  let at = file, mode = 0o644, tmp = null;
  if (next === null) return away(file, was, last);
  try {
    if (was.bytes === null) { if (isThere(file)) return seen(file).bytes === null ? "write" : "changed"; } // a link to nowhere
    else {
      at = fs.realpathSync(file);
      const st = fs.statSync(at);
      if (!st.isFile()) return "write";
      mode = st.mode & 0o7777;
      fs.accessSync(at, fs.constants.W_OK); // a new file could take a read-only one's place, but it's read-only for a reason
    }
    tmp = `${path.dirname(at)}/.${path.basename(at)}.phone-${crypto.randomBytes(4).toString("hex")}.tmp`;
    const h = fs.openSync(tmp, "wx", 0o600);
    try { fs.writeFileSync(h, next); fs.fchmodSync(h, mode); fs.fsyncSync(h); } finally { fs.closeSync(h); }
  } catch (e) { drop(tmp); return e.code === "ENOENT" && was.bytes !== null && !isThere(file) ? "changed" : "write"; }
  try {
    last();
    if ((was.bytes !== null && fs.realpathSync(file) !== at) || !same(seen(file).bytes, was.bytes)) { drop(tmp); return "changed"; }
  } catch (e) { drop(tmp); if (e?.syscall) return "write"; throw e; }
  if (exact && was.bytes !== null) { const r = trade(at, tmp, was.bytes, Buffer.from(next)); if (r) return r; }
  try { if (was.bytes === null) { fs.linkSync(tmp, at); drop(tmp); } else fs.renameSync(tmp, at); }
  catch (e) { drop(tmp); return was.bytes === null && e.code === "EEXIST" ? "changed" : "write"; }
  flush(path.dirname(at));
  return "in";
}
const flush = (dir) => { try { const d = fs.openSync(dir, "r"); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch {} };

// Two files change places in one step (RENAME_SWAP on a Mac, RENAME_EXCHANGE on Linux), which node can't and perl can. It's all in one small
// program, so what doesn't belong out is out for a few microseconds, and it finishes when this one is ended meanwhile. It compares
// once more, swaps, and looks at what came out. Not what the change was made from: somebody wrote right then, and that goes back in at
// once; what comes out this time is the new text, or something later still, which goes back in as well. The file is never missing. Says
// in, changed (whoever asked makes the change again on what's there now), cant, or stuck (the disk swapped once and won't again).
// Lost can only be what somebody wrote twice within those microseconds, the second time without the first.
export const SWAP = { perl: "/usr/bin/perl", code: `use strict;
my ($call, $cwd, $at, $tmp) = @ARGV; $call += 0; $cwd += 0;
sub inside { open(my $h, "<:raw", $_[0]) or return ""; local $/; my $t = <$h>; defined $t ? $t : "" }
sub trade { syscall($call, $cwd, $tmp, $cwd, $at, 2) == 0 }
sub says { print $_[0]; exit 0 }
binmode(STDIN); my $was = do { local $/; <STDIN> }; $was = "" unless defined $was;
my $put = inside($tmp);
says("changed") if inside($at) ne $was;
# compared
trade() or says(-e $at ? "cant" : "changed");
# swapped
my $out = inside($tmp);
says("in") if $out eq $was;
while (trade()) { my $now = inside($tmp); says("changed") if $now eq $put; $put = $out; $out = $now; }
says(-e $at ? "stuck" : "changed");
` };
const CALL = { darwin: { any: [488, -2] }, linux: { x64: [316, -100], arm64: [276, -100] } }[process.platform]; // renameatx_np, renameat2; and "from this folder"
const short = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
function traded(at, tmp, was) {
  const call = CALL?.any ?? CALL?.[process.arch];
  if (!call) return "cant";
  return spawnSync(SWAP.perl, ["-e", SWAP.code, ...call.map(String), at, tmp], { input: was, env: {}, encoding: "utf8" }).stdout || "ended";
}
// "in", "changed", or null: this disk can't swap, or there's no perl. Then it's renamed as every other file, with the gap that has.
// The hidden file says in its name whose it is, what the change was made from and what it is, so sweep() knows what it holds.
function trade(at, tmp, was, next) {
  const mine = `${tmp.slice(0, -4)}.${process.pid}.${short(was)}.${short(next)}.tmp`;
  try { fs.renameSync(tmp, mine); } catch { return null; } // a name too long for it
  const r = traded(at, mine, was);
  if (r !== "in" && r !== "changed") try { // it didn't begin, or didn't end: by what is where
    if (same(fs.readFileSync(mine), next) && same(seen(at).bytes, was)) { fs.renameSync(mine, tmp); return null; }
    return !back(at, mine, true) ? "write" : same(seen(at).bytes, next) ? "in" : "changed";
  } catch { return "write"; }
  drop(mine);
  flush(path.dirname(at));
  return r;
}
const MINE = /\.phone-[0-9a-f]{8}\.(\d+)\.([0-9a-f]{12})\.([0-9a-f]{12})\.tmp$/;
// One that was ended around its swap. What it holds is the new text, what that was made from, or what the file has: it goes. Else it's
// what somebody wrote at that very moment: it goes back in, unless the file was written since. Then it stays where it is, and this
// says false, as it does while somebody else is still at it.
function back(at, tmp, own = false) {
  try {
    const [, pid, was, next] = MINE.exec(tmp), held = fs.readFileSync(tmp);
    if (!own && Number(pid) !== process.pid && Date.now() - fs.statSync(tmp).ctimeMs < LEFT && !gone(Number(pid))) return false;
    const now = seen(at).bytes;
    if (![was, next].includes(short(held)) && !(now && same(now, held))) {
      if (!now || short(now) !== next || traded(at, tmp, now) !== "in") return false;
      flush(path.dirname(at));
    }
    drop(tmp);
    return true;
  } catch (e) { return e?.code === "ENOENT"; }
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e?.code !== "EPERM"; } };
// Makes a file that isn't there yet, and never over one that is: { is: "in", done }, "taken" (something has that name) or "write". The
// text goes into a hidden file beside it, and link() gives that one its second name. begin(the hidden one's name): once it's
// whole on the disk, last(): right before the link; what either throws goes on, and nothing was made. done(): takes the hidden
// name away. Until then two names say that it was made, whatever ended in between. Never makes a folder.
export function make(file, text, { begin = () => {}, last = () => {} } = {}) {
  const dir = path.dirname(file), tmp = `${dir}/.${path.basename(file)}.phone-${crypto.randomBytes(4).toString("hex")}.tmp`, names = () => { try { return fs.lstatSync(tmp).nlink; } catch { return 0; } };
  try {
    const h = fs.openSync(tmp, "wx", 0o600);
    try { fs.writeFileSync(h, text); fs.fchmodSync(h, 0o644); fs.fsyncSync(h); } finally { fs.closeSync(h); }
  } catch { drop(tmp); return "write"; }
  try { begin(path.basename(tmp)); last(); } catch (e) { drop(tmp); throw e; }
  try { fs.linkSync(tmp, file); }
  catch (e) { if (names() < 2) { drop(tmp); return e.code === "EEXIST" ? "taken" : "write"; } } // a disk over a network may do it and say that it didn't
  try { const d = fs.openSync(dir, "r"); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch {}
  return { is: "in", done: () => { try { drop(tmp); } catch {} } };
}
// A link stays: where it leads is somebody's own doing.
function away(file, was, last) {
  try {
    if (was.bytes === null) return isThere(file) ? "changed" : "in";
    if (!fs.lstatSync(file).isFile()) return "write";
    last();
    if (!same(seen(file).bytes, was.bytes)) return "changed";
    fs.unlinkSync(file);
    return "in";
  } catch (e) { if (e?.syscall) return isThere(file) ? "write" : "changed"; throw e; }
}
const isThere = (file) => { try { fs.lstatSync(file); return true; } catch { return false; } };
const drop = (tmp) => { if (tmp) fs.rmSync(tmp, { force: true }); };
// What a writer that was ended in the middle left beside a file. False: something is left there still, a change of somebody's (back()).
export function sweep(file) {
  let at = file;
  try { at = fs.realpathSync(file); } catch {}
  const begin = `.${path.basename(at)}.phone-`;
  let clean = true;
  try { for (const n of fs.readdirSync(path.dirname(at))) if (n.startsWith(begin) && n.endsWith(".tmp")) { const f = `${path.dirname(at)}/${n}`; if (MINE.test(n)) clean = back(at, f) && clean; else drop(f); } } catch {}
  return clean;
}

// --- the lock ---

// workspace.jsonc's lock, by the file's folder in ~/.herdr/workspaces, as herdr-ws-spec has it.
export const lockOf = (file) => `${path.dirname(file)}/.${path.basename(file)}.lock`;

// Whether whoever made this lock is gone: herdr-ws-spec's own rule, so neither takes a lock the other still counts on.
function leftBehind(word, age) {
  let pid = null;
  try { pid = Number(JSON.parse(word)?.pid) || null; } catch {}
  if (age > LEFT || !pid) return age > 5000;
  try { process.kill(pid, 0); return false; } catch (e) { return e?.code !== "EPERM"; }
}
// Taken away by one of those that wait: whoever makes the file beside it, and only while it's still the very lock that was
// read. False: somebody else is at it.
function takeBack(lock, word) {
  const over = `${lock}.takeover`, mine = `${token()}\n`;
  try { fs.writeFileSync(over, mine, { flag: "wx" }); }
  catch (e) {
    if (e?.code !== "EEXIST") return false;
    try { const t = text(over); if (t !== null && Date.now() - fs.statSync(over).mtimeMs > 5000 && text(over) === t) fs.rmSync(over, { force: true }); } catch {}
    return false;
  }
  try { if (text(lock) === word) fs.rmSync(lock, { force: true }); return true; }
  finally { if (text(over) === mine) fs.rmSync(over, { force: true }); }
}
// Takes it: { still(), free() }, or "busy" when somebody else had it all the time, or "write" when none can be made there.
// Waiting for it holds nobody else up.
export async function hold(lock, { waits = WAITS, apart = APART } = {}) {
  const mine = `${JSON.stringify({ pid: process.pid, token: token(), at: new Date().toISOString() })}\n`;
  const still = () => text(lock) === mine;
  for (let i = 0; i < waits; i++) {
    try {
      fs.writeFileSync(lock, mine, { flag: "wx" });
      return { still, free: () => { try { if (still()) fs.rmSync(lock, { force: true }); } catch {} } };
    } catch (e) { if (e?.code !== "EEXIST") { try { if (e?.code === "ENOSPC" && text(lock) === "") fs.rmSync(lock, { force: true }); } catch {} return "write"; } }
    const word = text(lock);
    let age = 0;
    try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
    if (word !== null && leftBehind(word, age) && takeBack(lock, word)) continue;
    await pause(apart);
  }
  return "busy";
}

// --- a change ---

// change(text) gives the new text, { gone: true } for no file any more, or { no: why }. It's asked again when somebody else
// wrote in between, so it looks at what's there and not at what it knew. text is null when there's no file, and a text
// given then makes one; else it's the file's, a byte order mark and its line ends too. exact: nothing that's written
// meanwhile is lost (trade()). begin(was, to): after it and before anything is written, each time; not when nothing changes. lock: a file to hold meanwhile, or null. last(): as in swap().
// Answers { is: "in", text } or { is: "no", why }: why is change()'s own word, or write, unsafe (not UTF-8) or busy.
export async function put(file, change, { lock = null, begin = () => {}, last = () => {}, waits, exact = false } = {}) {
  const held = lock ? await hold(lock, { waits }) : null;
  if (typeof held === "string") return { is: "no", why: held };
  try {
    for (let i = 0; i < TRIES; i++) {
      let was;
      try { was = await settled(file); } catch { return { is: "no", why: "write" }; }
      if (was.bytes !== null && was.text === null) return { is: "no", why: "unsafe" };
      const said = change(was.text), next = said?.gone === true ? null : said;
      if (next !== null && typeof next !== "string") return { is: "no", why: next?.no ?? "unsafe" };
      if (next === was.text) return { is: "in", text: next };
      begin(was.text, next);
      // One that stood still for over a minute (the Mac slept) may have lost its lock to somebody who writes now.
      const r = swap(file, was, next, () => { last(); if (held && !held.still()) throw new Lost(); }, exact);
      if (r === "in") return { is: "in", text: next };
      if (r === "write") return { is: "no", why: "write" };
    }
    return { is: "no", why: "busy" };
  } catch (e) { if (e instanceof Lost) return { is: "no", why: "busy" }; throw e; }
  finally { held?.free(); }
}
class Lost extends Error {}
