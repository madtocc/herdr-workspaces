// The file an agent keeps a conversation in: finding it by the conversation's id, reading it from the start in pieces,
// and following it while it grows, moves or is replaced. What a line means is somebody else's (chatclaude.js).
//
// A conversation may go on in another file, so it's a list of them, read one behind the other: [{ path, until, back,
// packed }], oldest first. `until` is where it leaves that file (null: its end), packed: it's zstd. back: what stands behind
// `until` was taken back, so it's read all the same, and back() says from where. Only the last one is followed.
// A place (`pos`) counts through all of them, in unpacked bytes, and only this file turns one back into a file and a place.
//
// Only whole lines are handed on: one that's still being written waits for its end. A file that moved goes on where it
// was, one that got shorter or holds other bytes than those already read is read anew, and one that's gone is looked for
// once more before it counts as gone.

import fs from "node:fs";
import path from "node:path";
import { Readable, pipeline } from "node:stream";
import zlib from "node:zlib";

const PIECE = 4 << 20;    // read at once; between two pieces others have their turn
const SAME = 4096;        // bytes at the start, and before the place read up to, by which a file is known again
const LINE = 64 << 20;    // a longer line isn't kept: it's passed over and counted
const LOOK = 500;         // ms between two looks at a followed file
const WIDE = 5000;        // ms until it's looked for in all folders again: a longer one may have come, or a next one
const AGAIN = 2000;       // ms until one that's gone is looked for once more

export const no = (word) => Object.assign(new Error(word), { word });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const turn = () => new Promise((r) => setImmediate(r));
const none = (e) => e.code === "ENOENT" || e.code === "ENOTDIR";

// --- where Claude Code keeps them ---

const ID = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/(agent-[A-Za-z0-9_-]{1,100}))?$/;
const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
const there = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return !none(e); } };

// Whether a folder has just this name in it. One that can't be read might.
const holds = (dir, name) => { try { return fs.readdirSync(dir).includes(name); } catch (e) { return !none(e); } };

// The file of conversation `id` in all project folders of `root` (~/.claude/projects): the longest one, because a
// conversation that moved may have left a part behind. An agent's own agent ("<id>/agent-<its id>") stands beside the
// one that started it, a workflow's one folder further down. When somebody speaks to a workflow's agent again later, it goes on
// in a file beside the others: then it's both, the workflow's first.
export function claudeFiles(root) {
  return (id) => {
    const [, one, sub] = ID.exec(String(id)) ?? [], found = [];
    if (!one) return [];
    for (const dir of names(root)) {
      if (!sub) { found.push([path.join(root, dir), `${one}.jsonl`]); continue; }
      const own = path.join(root, dir, one, "subagents");
      if (!there(own)) continue;
      found.push([own, `${sub}.jsonl`]);
      for (const w of names(path.join(own, "workflows"))) found.push([path.join(own, "workflows", w), `${sub}.jsonl`]);
    }
    // macOS finds a name in other capitals, too, and that would be a second name for the same conversation.
    const best = longest(found.filter(([dir, name]) => there(path.join(dir, name)) && holds(dir, name)).map(([dir, name]) => path.join(dir, name)));
    if (!best) return [];
    const own = sub && best.slice(0, best.lastIndexOf("/subagents/") + 10), next = `${own}/${sub}.jsonl`, first = sub && longest(found.map(([dir, name]) => path.join(dir, name)).filter((p) => p.startsWith(`${own}/workflows/`) && there(p)));
    const list = first && there(next) && goesOn(next) ? [first, next] : [best];
    return list.map((p) => ({ path: p, until: null, packed: false }));
  };
}
// Whether a file begins in the middle: its first line with a place in the tree hangs on one that isn't there.
function goesOn(p) {
  const { fd } = open(p);
  try { return /"parentUuid":(null|")/.exec(bytesAt(fd, 0, 256 << 10).toString("latin1"))?.[1] === '"'; } finally { fs.closeSync(fd); }
}
// The longest of these that's a file, or null. Something of that name, but no file: unreadable.
function longest(paths) {
  let best = null, size = -1, odd = false;
  for (const p of paths) {
    try { const s = fs.lstatSync(p); if (!s.isFile()) odd = true; else if (s.size > size) [best, size] = [p, s.size]; } catch (e) { if (!none(e)) odd = true; }
  }
  if (!best && odd) throw no("unreadable");
  return best;
}

// --- bytes ---

function open(p) {
  let fd;
  // No link, and nothing that would wait for somebody to write (a pipe).
  try { fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) { throw no(none(e) ? "not_there" : "unreadable"); }
  try { const s = fs.fstatSync(fd); if (s.isFile()) return { fd, s }; } catch {}
  fs.closeSync(fd);
  throw no("unreadable");
}
function bytesAt(fd, pos, len) {
  const b = Buffer.allocUnsafe(len);
  let got = 0;
  while (got < len) { const n = fs.readSync(fd, b, got, len - got, pos + got); if (n <= 0) break; got += n; }
  return b.subarray(0, got);
}
async function* unpacked(fd) {
  if (!zlib.createZstdDecompress) throw no("node");
  const z = zlib.createZstdDecompress();
  pipeline(Readable.from(pieces(fd)), z, () => {}); // its errors come out of z
  try { for await (const b of z) yield b; } catch { throw no("unreadable"); } finally { z.destroy(); }
}
// Not one of fs's own streams: those close the file when they end, whatever they're told.
function* pieces(fd) {
  for (let at = 0, b; (b = bytesAt(fd, at, 1 << 20)).length; at += b.length) yield b;
}

const shared = { buf: null }; // one for all: a piece is used up before the next one is read

// --- one conversation ---

export class ChatFile {
  // files(): the list, looked up anew each time. line(buffer, pos): a whole line without its newline, and the place of its
  // first byte; the buffer is good only during the call. piece(): after each piece of the file, so what came of its lines can
  // be taken together. back(from): everything from that place on until now was taken back. anew(quiet): everything handed on
  // so far is void; quiet: no file is another one than it was, only what counts of them is. lost(e): a line was passed over, because it's too long
  // to keep (no e) or line() threw. turn(): it goes on, after others may have had their turn. times: { look, wide, again } in ms and sizes: { piece, line } in bytes, for a test.
  constructor({ files, line, piece = () => {}, back = () => {}, anew = () => {}, lost = () => {}, turn = () => {}, times = {}, sizes = {} }) {
    Object.assign(this, { files, line, piece, back, anew, lost, goes: turn, times: { look: LOOK, wide: WIDE, again: AGAIN, ...times }, sizes: { piece: PIECE, line: LINE, ...sizes } });
    this.over = false;
    this.void = false; // what was handed on is void, and whoever asks next hears it
    this.fd = null;    // of the file that's read now
    this.blank();
  }
  blank() {
    this.shut();
    this.parts = [];   // those read, or being read: { path, until, back, packed, ino, dev, start, head, tail, stamp }
    this.seen = 0;     // bytes read so far, through all of them
    this.clear();
  }
  clear() {
    this.pos = this.seen; // where the line begins that isn't whole yet
    this.half = [];       // what's there of it
    this.halfLen = 0;
    this.skips = false;   // it's too long: its bytes are passed over
  }
  get last() { return this.parts.at(-1); }

  // Reads what's new, and answers { lines, anew }: how many lines came, and whether it began from the start again.
  // Throws not_there, unreadable or node (this Node can't unpack it). Whoever asks while it reads gets a reading that
  // began after they asked.
  update() {
    if (this.next) return this.next;
    const mine = this.next = (this.now ?? Promise.resolve()).catch(() => {}).then(() => { this.next = null; this.now = mine; return this.run(); });
    // Whoever follows hears of it, also when it was read because somebody asked.
    mine.then((did) => this.tell(null, did), (e) => this.tell(e));
    return mine;
  }
  // The next reading begins from the start again, because more is known now of what its lines mean.
  again() { this.redo = true; }
  async run() {
    const did = { lines: 0, anew: false };
    if (this.redo) { this.redo = false; this.lose(true); }
    let list = this.due();
    for (let gone = false; ; ) {
      if (this.over) throw no("not_there");
      try {
        if (list && !list.length) throw no("not_there");
        if (list) this.take(list);
        if (!this.changed(did)) return did;
        break;
      } catch (e) {
        if (e.word !== "not_there") throw e;
        if (gone || !this.parts.length) { this.lose(); throw e; }
      }
      gone = true;
      await wait(this.times.again);
      list = this.files();
    }
    for (;;) {
      try { await this.read(did); } catch (e) { this.lose(); throw e; } // half of it is no conversation
      const next = this.list[this.parts.length];
      if (!next) return did;
      const p = this.last;
      if (p.back) { this.back(p.start + p.until); this.piece(); did.lines++; }
      this.shut();
      this.clear(); // half a line at the end of a file stays half
      this.begin(next);
    }
  }
  // The list, when it has to be looked up: the last file isn't where it was, or it's been a while.
  due() {
    const now = Date.now();
    let here = false;
    if (this.parts.length) try { here = Boolean(fs.lstatSync(this.last.path)); } catch (e) { if (!none(e)) throw no("unreadable"); }
    if (here && now - this.wide < this.times.wide) return null;
    this.wide = now;
    return this.files();
  }
  // What was read stands when each file is still the same one, wherever it is now.
  take(list) {
    // Of one that's read to its end already, other parts count now: they went back once more, to a place before.
    const moved = this.parts.slice(0, -1).some((p, i) => list[i]?.path === p.path && (list[i].until !== p.until || Boolean(list[i].back) !== Boolean(p.back)));
    const good = this.parts.length <= list.length && this.parts.every((p, i) => {
      const to = list[i], read = (this.parts[i + 1]?.start ?? this.seen) - p.start;
      if (to.packed !== p.packed || (!to.back && to.until !== null && to.until < read)) return false;
      if (to.path === p.path) return true; // changed() looks into it
      const { fd, s } = open(to.path);
      try { return (s.ino === p.ino && s.dev === p.dev) || (!p.packed && this.same(p, fd, s.size, read)); } finally { fs.closeSync(fd); }
    });
    if (!good || moved) this.lose(good && moved);
    else this.parts.forEach((p, i) => { p.path = list[i].path; p.until = list[i].until; p.back = list[i].back; });
    this.list = list;
  }
  // Makes sure that the file in hand is the right one, and says whether there's something to read.
  changed(did) {
    if (!this.parts.length) { this.begin(this.list[0], did); return true; }
    const p = this.last, more = this.list.length > this.parts.length;
    const { fd, s } = open(p.path), stamp = `${s.dev} ${s.ino} ${s.size} ${s.mtimeMs}`;
    if (stamp === p.stamp && this.fd !== null) { fs.closeSync(fd); return more; }
    if (p.packed ? p.stamp !== null : !this.same(p, fd, s.size, this.seen - p.start)) {
      fs.closeSync(fd);
      this.lose();
      this.begin(this.list[0], did);
      return true;
    }
    this.shut();
    this.fd = fd;
    Object.assign(p, { ino: s.ino, dev: s.dev, stamp });
    return true;
  }
  begin(to, did) {
    const { fd, s } = open(to.path);
    this.fd = fd;
    this.parts.push({ ...to, ino: s.ino, dev: s.dev, start: this.seen, head: Buffer.alloc(0), tail: Buffer.alloc(0), stamp: `${s.dev} ${s.ino} ${s.size} ${s.mtimeMs}` });
    if (did && this.void) Object.assign(did, { lines: 0, anew: true });
    this.void = false;
  }
  // Whether a file begins with what was read of p, by its first bytes and the last ones read.
  same(p, fd, size, read) {
    return size >= read && bytesAt(fd, 0, p.head.length).equals(p.head) && bytesAt(fd, read - p.tail.length, p.tail.length).equals(p.tail);
  }
  lose(quiet = false) {
    if (!this.parts.length) return;
    this.blank();
    this.void = true;
    this.anew(quiet);
  }

  async read(did) {
    const p = this.last, room = () => (p.back ? Infinity : p.start + (p.until ?? Infinity) - this.seen);
    if (p.packed) {
      if (this.seen > p.start) return; // read already: another one would have begun anew
      for await (const b of unpacked(this.fd)) {
        if (this.over) throw no("not_there");
        this.goes();
        this.eat(room() < b.length ? b.subarray(0, room()) : b, p, did);
        this.piece();
        if (room() <= 0) return;
        await turn();
      }
      return;
    }
    const size = this.sizes.piece;
    while (room() > 0) {
      if (shared.buf?.length !== size) shared.buf = Buffer.allocUnsafeSlow(size);
      const n = fs.readSync(this.fd, shared.buf, 0, Math.min(size, room()), this.seen - p.start);
      if (n <= 0) return;
      this.goes();
      this.eat(shared.buf.subarray(0, n), p, did);
      this.piece();
      await turn();
      if (this.over) throw no("not_there");
    }
  }
  // The next bytes, in lines.
  eat(b, p, did) {
    const base = this.seen, most = this.sizes.line;
    if (p.head.length < SAME) p.head = Buffer.concat([p.head, b.subarray(0, SAME - p.head.length)]);
    p.tail = b.length >= SAME ? Buffer.from(b.subarray(b.length - SAME)) : Buffer.from(Buffer.concat([p.tail, b]).subarray(-SAME));
    this.seen += b.length;
    let from = 0, end;
    while ((end = b.indexOf(10, from)) >= 0) {
      const rest = b.subarray(from, end), long = this.skips || this.halfLen + rest.length > most, pos = this.pos;
      const whole = long ? null : this.halfLen ? Buffer.concat([...this.half, rest]) : rest;
      Object.assign(this, { half: [], halfLen: 0, skips: false, pos: base + end + 1 });
      from = end + 1;
      if (!long && !whole.length) continue;
      did.lines++;
      if (long) this.lost();
      else try { this.line(whole, pos); } catch (e) { this.lost(e); }
    }
    if (from === b.length || this.skips) return;
    this.halfLen += b.length - from;
    if (this.halfLen > most) Object.assign(this, { half: [], halfLen: 0, skips: true });
    else this.half.push(Buffer.from(b.subarray(from)));
  }

  // The bytes at a place, for what a tap opens; fewer when that file ends before.
  async bytes(pos, len) {
    const i = this.parts.findLastIndex((p) => p.start <= pos), p = this.parts[i];
    if (!p) throw no("not_there");
    const most = Math.min(len, (this.parts[i + 1]?.start ?? this.seen) - pos), at = pos - p.start, mine = i === this.parts.length - 1 && this.fd !== null;
    if (most <= 0) return Buffer.alloc(0);
    const fd = mine ? this.fd : open(p.path).fd;
    try {
      if (!p.packed) return bytesAt(fd, at, most);
      const got = [];
      let seen = 0;
      for await (const b of unpacked(fd)) {
        const from = Math.max(0, at - seen);
        if (from < b.length) got.push(Buffer.from(b.subarray(from, at + most - seen)));
        seen += b.length;
        if (seen >= at + most) break;
      }
      this.goes();
      return Buffer.concat(got);
    } finally { if (!mine) fs.closeSync(fd); }
  }

  // --- following ---

  // From now on fn(null, { lines, anew }) after each change, and fn(error) once it's gone or can't be read any more. It's
  // looked at whenever its folder says so and every half second besides, because a folder doesn't say everything.
  follow(fn) {
    this.unfollow();
    const mine = this.tells = { fn, bad: null, looks: false };
    const look = () => {
      if (this.tells !== mine) return;
      if (mine.looks) { mine.more = true; return; } // it was written to while it's read
      if (mine.bad && Date.now() - this.wide < this.times.wide) return; // it's gone: there's no hurry to find it again
      mine.looks = true;
      this.update().catch(() => {}).then(() => {
        mine.looks = false;
        if (this.tells !== mine) return;
        this.watch(look);
        if (mine.more) { mine.more = false; look(); }
      });
    };
    this.timer = setInterval(look, this.times.look);
    look();
  }
  tell(e, did) {
    const t = this.tells, bad = e && (e.word ?? "failed");
    if (!t || (bad ? bad === t.bad : !did.lines && !did.anew && !t.bad)) return;
    t.bad = bad;
    t.fn(e, did);
  }
  watch(look) {
    const p = this.last?.path, dir = p ? path.dirname(p) : null;
    if (p === this.watched) return;
    this.watcher?.close();
    this.watcher = null;
    this.watched = p;
    if (!dir) return;
    const name = path.basename(p);
    try {
      const w = this.watcher = fs.watch(dir, (_e, f) => { if (!f || f === name) look(); });
      w.on("error", () => w.close()); // the clock goes on
    } catch {}
  }
  unfollow() {
    this.tells = null;
    clearInterval(this.timer);
    this.watcher?.close();
    this.watcher = this.watched = null;
  }

  // --- for whoever has to know where it ran ---

  paths() { return this.parts.map((p) => p.path); }
  // Whether it's another one than it was when the last reading of it began. One that's gone isn't.
  grew() { const p = this.last, s = p && fs.lstatSync(p.path, { throwIfNoEntry: false }); return Boolean(s) && `${s.dev} ${s.ino} ${s.size} ${s.mtimeMs}` !== p.stamp; }
  // Whether all its files are as History read them: files has [size, time, path] of each.
  asKnown({ files }) { return Boolean(this.list?.length) && this.list.every((p) => { const s = fs.lstatSync(p.path, { throwIfNoEntry: false }), was = files.find((x) => x[2] === p.path); return Boolean(s && was) && was[0] === s.size && was[1] === s.mtimeMs; }); }

  shut() { if (this.fd != null) fs.closeSync(this.fd); this.fd = null; }
  close() { this.over = true; this.unfollow(); this.shut(); }
}
