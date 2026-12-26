// Reading one file for a phone: what it is, its text in parts, a line by its number, where words stand in it, and its bytes
// to send whole. It runs in the reader (filereader.js), over what openIn of fence.js opened, and never by a path.
//
// A file may have any size, so nothing here holds more of it than a part. And it may be written to at any moment: each
// answer is from one version, whose word is its mark. The opened file is looked at before and after a part, and where it
// isn't the same any more, nothing of it leaves.
//
// tools.real(at) hears the real path of what was opened, so that the gate can ask for it again before the answer leaves.

import { isAscii } from "node:buffer";
import { no } from "./homes.js";
import { markOf } from "./mark.js";
import { saw, seenAt } from "./filefolder.js";
import { kindOf, decode, readAt, wholeUtf8 } from "./filekind.js";

const PART = 64 * 1024, PART_MOST = 256 * 1024, PART_LEAST = 1024; // bytes of the text as it's sent
const LINES = 1000;       // in a part
const LONG = 2000;        // characters of a line, the rest by file_line
const REST = 60000;       // of file_line at once
const ABOVE = 40;         // lines above the one that was asked for
const NEAR = 2000;        // lines around it in which its words are looked for
const WORDS = 200;        // characters of a line that say it's the same one
const HITS = 1000;        // places in an answer
const STEP = 256;         // of so many lines the start of one is kept
const KEPT = 4;           // files, and searches in each
const PIECE = 1024 * 1024, SOME = 128 * 1024, SEARCHED = 64 * 1024; // read at once
const TRIES = 3;          // for a file that's written to while its first part is read
const BREATH = 10;        // ms until the others in this process get their turn
// ms since the ask: until the line that was asked for has to be found, until words are counted, and for the number of lines
// with the first part and with the next ones, which go on counting. The one who asked gives up after 2 seconds.
const FIND = 1500, COUNT = 800, COUNT_ON = 200, SEARCH = 900;
const GIT = 300;          // the letter may take so long; the page of the folder has it too

const changed = () => no("changed");
class Late extends Error { constructor(read) { super("late"); this.read = read; } }

class Pace {
  constructor(from, most) { this.end = from + most; this.last = performance.now(); }
  get late() { return performance.now() > this.end; }
  get due() { return performance.now() - this.last > BREATH; }
  async breathe() { if (this.due) { await new Promise((r) => setImmediate(r)); this.last = performance.now(); } }
}

// --- lines ---

// A line's end. Of UTF-16 only one at a whole sign counts, so b always begins at one.
function breakIn(b, from, enc) {
  let i = b.indexOf(10, from);
  if (enc === "utf16le") while (i >= 0 && ((i & 1) || b[i + 1] !== 0)) i = b.indexOf(10, i + 1);
  else if (enc === "utf16be") { while (i >= 0 && (!(i & 1) || b[i - 1] !== 0)) i = b.indexOf(10, i + 1); if (i >= 0) i--; }
  return i;
}
function lastBreakIn(b, end, enc) {
  const back = (i) => (i > 0 ? b.lastIndexOf(10, i - 1) : -1);
  let i = back(end);
  if (enc === "utf16le") while (i >= 0 && ((i & 1) || b[i + 1] !== 0)) i = back(i);
  else if (enc === "utf16be") { while (i >= 0 && (!(i & 1) || b[i - 1] !== 0)) i = back(i); if (i >= 0) i--; }
  return i;
}
const lowAt = (b, i, enc) => i + 1 < b.length && (b[enc === "utf16le" ? i + 1 : i] & 0xfc) === 0xdc;
// The end of the last whole sign at or before n, and the start of the first one at or behind it. A pair is one sign.
function wholeTo(b, n, enc) {
  if (n >= b.length) n = b.length;
  if (enc === "utf8") return wholeUtf8(b, n);
  n &= ~1;
  return n > 1 && lowAt(b, n, enc) ? n - 2 : n;
}
function wholeFrom(b, n, enc) {
  if (enc !== "utf8") return (n += n & 1) && lowAt(b, n, enc) ? n + 2 : n;
  for (let i = n; i < n + 4 && i < b.length; i++) if ((b[i] & 0xc0) !== 0x80) return i;
  return n;
}
const lengthOf = (b, enc) => (enc === "utf8" ? (isAscii(b) ? b.length : decode(b, enc).length) : b.length >> 1);
const high = (s, i) => (s.charCodeAt(i) & 0xfc00) === 0xd800, low = (s, i) => (s.charCodeAt(i) & 0xfc00) === 0xdc00;
const cut = (s, n) => (s.length <= n ? s : s.slice(0, high(s, n - 1) && low(s, n) ? n - 1 : n));
const costOf = (s) => Buffer.byteLength(JSON.stringify(s)) - 2;

// What's known of one version of a file: where every 256th line starts, as far as it was counted, how long its long lines
// are, and how far searches in it came. No text of it.
class Known {
  constructor(size, start, enc) { Object.assign(this, { size, start, enc, w: enc === "utf8" ? 1 : 2, pos: start, lines: 0, ended: true, at: [start], longs: new Map(), tallies: new Map(), back: null }); }
  get done() { return this.pos >= this.size; }
  get total() { return this.done ? this.lines + (this.ended ? 0 : 1) : undefined; }
  // Counts on until so many lines have ended. Two may do it at once: what the other one has read meanwhile isn't taken twice.
  async count(h, pace, until = Infinity) {
    // One piece at least, so each ask comes further, whatever else took its time.
    for (let i = 0; !this.done && this.lines < until; i++) {
      if (i && pace.late) throw new Late(this.pos);
      const from = this.pos, b = await readAt(h, from, Math.min(PIECE, this.size - from)), at = [];
      if (!b.length) throw changed();
      let n = this.lines, last = -1;
      for (let i = breakIn(b, 0, this.enc); i >= 0; i = breakIn(b, i + this.w, this.enc)) {
        last = i;
        if (++n % STEP === 0) { at.push(from + i + this.w); if (pace.due) await pace.breathe(); }
      }
      if (this.pos !== from) continue;
      for (const x of at) this.at.push(x);
      this.lines = n;
      this.ended = last >= 0 && last + this.w === b.length;
      this.pos = from + b.length;
      await pace.breathe();
    }
  }
}
const known = new Map();
function knownOf(key, size, { start, enc }) {
  const k = known.get(key) ?? new Known(size, start, enc);
  known.delete(key);
  known.set(key, k);
  if (known.size > KEPT) known.delete(known.keys().next().value);
  return k;
}

// The text of one opened file. Positions are bytes in the file, and characters as JavaScript counts them.
class Text {
  constructor(h, k, pace) { Object.assign(this, { h, k, pace, size: k.size, enc: k.enc, w: k.w, some: null, behind: null }); }
  // The file from pos on, n bytes or more where there are.
  async near(pos, n) {
    const s = this.some;
    if (s && pos >= s.at && Math.min(pos + n, this.size) <= s.at + s.b.length) return s.b.subarray(pos - s.at);
    const b = await readAt(this.h, pos, Math.min(Math.max(n, SOME), this.size - pos));
    if (b.length < Math.min(n, this.size - pos)) throw changed();
    this.some = { at: pos, b };
    await this.pace.breathe();
    return b;
  }
  // How long the line is that begins at pos, and where it ends. Of one that's longer than what's read at once, how far it was
  // measured is kept, with a place to begin from for each megabyte.
  async measure(pos) {
    let l = this.k.longs.get(pos);
    if (!l) {
      l = { pos, chars: 0, cr: false, done: false, end: null, next: null, steps: [[0, pos]] };
      if (this.k.longs.size > 4 * LINES) this.k.longs.delete(this.k.longs.keys().next().value);
      this.k.longs.set(pos, l);
    }
    for (let n = 0; !l.done; n++) {
      if (n && this.pace.late) throw new Late(l.pos);
      const from = l.pos, b = await readAt(this.h, from, Math.min(PIECE, this.size - from));
      if (l.pos !== from || l.done) continue;
      if (!b.length && from < this.size) throw changed();
      const i = breakIn(b, 0, this.enc), last = from + b.length >= this.size;
      const to = i >= 0 ? i : last ? b.length : wholeTo(b, b.length - 4, this.enc), s = b.subarray(0, to);
      l.chars += lengthOf(s, this.enc);
      if (to) l.cr = this.enc === "utf8" ? s[to - 1] === 13 : decode(s.subarray(to - 2), this.enc) === "\r";
      l.pos = from + to;
      if (i >= 0 || last) {
        if (i >= 0 && l.cr) { l.chars--; l.end = l.pos - this.w; } else l.end = l.pos;
        l.next = i >= 0 ? l.pos + this.w : l.pos;
        l.done = true;
      } else l.steps.push([l.chars, l.pos]);
      await this.pace.breathe();
    }
    return l;
  }
  async after(pos) {
    for (const n of [this.w, SOME]) {
      const i = breakIn(await this.near(pos, n), 0, this.enc);
      if (i >= 0) return pos + i + this.w;
    }
    return (await this.measure(pos)).next;
  }
  // Where the line begins that pos is in, or right behind the end of.
  async startOf(pos) {
    let to = this.k.back?.pos === pos ? this.k.back.to : pos;
    for (let n = 0; to > this.k.start; n++) {
      if (n && this.pace.late) { this.k.back = { pos, to }; throw new Late(pos - to); }
      if (!(this.behind && to > this.behind.at && to <= this.behind.at + this.behind.b.length)) {
        const at = Math.max(this.k.start, to - (to === pos ? SOME : PIECE));
        this.behind = { at, b: await readAt(this.h, at, to - at) };
        await this.pace.breathe();
        if (this.behind.b.length < to - at) throw changed();
      }
      const { at, b } = this.behind, i = lastBreakIn(b, to - at, this.enc);
      if (i >= 0) return at + i + this.w;
      to = at;
    }
    return this.k.start;
  }
  // The line of this number, or the last one: { line, pos }.
  async find(line) {
    await this.k.count(this.h, this.pace, line);
    line = Math.max(1, Math.min(line, this.k.total ?? line));
    const i = Math.floor((line - 1) / STEP);
    let pos = this.k.at[i];
    for (let n = i * STEP + 1; n < line; n++) pos = await this.after(pos);
    return { line, pos };
  }
  // The line closest to this one that begins with these words, else this one.
  async same(line, words) {
    const q = Buffer.from(this.enc === "utf8" ? words : words, this.enc === "utf8" ? "utf8" : "utf16le");
    if (this.enc === "utf16be") q.swap16();
    let { line: n, pos } = await this.find(Math.max(1, line - NEAR)), best = null;
    try {
      for (; pos < this.size && n <= line + NEAR && !(best && n - line >= line - best.line); n++) {
        const b = await this.near(pos, q.length);
        if (b.length >= q.length && b.compare(q, 0, q.length, 0, q.length) === 0 && !(best && Math.abs(best.line - line) <= Math.abs(n - line))) best = { line: n, pos };
        pos = await this.after(pos);
      }
    } catch (e) { if (!(e instanceof Late) || !best) throw e; }
    return best ?? this.find(line);
  }

  // The line that begins at pos: { text, next, cost, br, cr }, br when it has an end. One that's too long has `long`, its length;
  // with `full` it has `upto` instead: so far does its text go.
  async line(pos, full, most) {
    const b = await this.near(pos, full ? most + 8 : 4 * LONG), i = breakIn(b, 0, this.enc), ends = i >= 0 || pos + b.length >= this.size;
    const w = this.w, cr = i >= w && (this.enc === "utf8" ? b[i - 1] === 13 : decode(b.subarray(i - 2, i), this.enc) === "\r"), end = i < 0 ? b.length : cr ? i - w : i;
    const next = i >= 0 ? pos + i + w : this.size, br = i >= 0;
    if (!full) {
      const text = decode(b.subarray(0, ends && end <= 4 * LONG ? end : wholeTo(b, Math.min(end, 4 * LONG), this.enc)), this.enc);
      if (ends && text.length <= LONG && end <= 4 * LONG) return { text, next, br, cr, cost: costOf(text) + 2 };
      const short = cut(text, LONG);
      if (ends) return { text: short, next, br, cr, cost: costOf(short) + 2, long: lengthOf(b.subarray(0, end), this.enc) };
      const l = await this.measure(pos);
      return { text: short, next: l.next, br: l.next > l.end, cr: l.cr && l.next > l.end, cost: costOf(short) + 2, long: l.chars };
    }
    let n = Math.min(end, most), text;
    for (;;) {
      if (n < end) n = wholeTo(b, n, this.enc);
      text = decode(b.subarray(0, n), this.enc);
      const cost = costOf(text);
      if (cost <= most) return n < end || !ends ? { text, upto: pos + n, cost } : { text, next, br, cr, cost: cost + 2 };
      n = Math.max(8, Math.floor((n * most) / cost) - 8);
    }
  }
  // The lines from pos on. lead: those that stand before it already.
  // upto: the last line that was asked for, 0 for none. What goes on from there keeps it.
  async part(pos, line, char, full, most, lead = [], upto = 0) {
    const items = [...lead], first = line - lead.length, firstChar = lead.length ? 0 : char;
    let cost = lead.reduce((n, x) => n + x.cost, 0), next = null, goesOn = false;
    for (;;) {
      if (pos >= this.size || (upto && line > upto)) break;
      next = placeOf(pos, line, char, upto);
      if (items.length >= LINES) break;
      let x;
      try { x = await this.line(pos, full, most); } catch (e) { if (e instanceof Late && items.length) break; throw e; }
      if (items.length && (x.upto || cost + x.cost > most)) break;
      items.push(x);
      if (x.upto) { goesOn = true; next = placeOf(x.upto, line, char + x.text.length, upto); break; }
      if (x.long) x.long += char;
      cost += x.cost;
      pos = x.next;
      line++;
      char = 0;
      next = null;
    }
    return { ...joined(items, first), ...(goesOn && { goesOn }), ...(firstChar && { char: firstChar }), next };
  }
  async from(pos, line, char, upto, full, most) {
    return { ...(await this.part(pos, line, char, full, most, [], upto)), prev: pos > this.k.start && !upto ? placeOf(pos, line, char) : null };
  }
  async these(first, upto, full, most) {
    const { line, pos } = await this.find(first);
    return line === first && upto >= first ? this.from(pos, line, 0, upto, full, most) : { text: "", first, prev: null, next: null };
  }
  async around(line, full, most) {
    const here = await this.find(line), top = await this.find(Math.max(1, here.line - ABOVE)), lead = [];
    for (let { pos } = top; pos < here.pos;) {
      const x = await this.line(pos, full, most);
      if (x.upto) lead.length = 0; // it's longer than a part, so the part begins below it
      else lead.push(Object.assign(x, { pos }));
      pos = x.upto ? await this.after(pos) : x.next;
    }
    // The line itself has to be in it, so what's above takes half at most, and nothing where the line alone is too long.
    const own = await this.line(here.pos, full, most);
    let cost = lead.reduce((n, x) => n + x.cost, 0);
    while (lead.length && (own.upto || cost > most / 2 || cost + own.cost > most)) cost -= lead.shift().cost;
    const pos = lead[0]?.pos ?? here.pos, first = here.line - lead.length;
    return { ...(await this.part(here.pos, here.line, 0, full, most, lead)), here: here.line, prev: pos > this.k.start ? placeOf(pos, first) : null };
  }
  // What stands before pos, as much as a part holds.
  async before(pos, line, char, full, most) {
    const next = pos < this.size ? placeOf(pos, line, char) : null, items = [];
    if (char) {
      const tail = await this.tail(await this.startOf(pos), pos, most);
      const c = Math.max(0, char - tail.text.length);
      return { text: tail.text, first: line, goesOn: true, ...(c && { char: c }), prev: tail.pos > this.k.start ? placeOf(tail.pos, line, c) : null, next };
    }
    let cost = 0, c = 0;
    while (pos > this.k.start && items.length < LINES) {
      const start = await this.startOf(pos - this.w);
      let x;
      try { x = await this.line(start, full, most); } catch (e) { if (e instanceof Late && items.length) break; throw e; }
      if (items.length && (x.upto || cost + x.cost > most)) break;
      line--;
      if (x.upto) {
        const l = await this.measure(start), tail = await this.tail(start, l.end, most - 2);
        items.push({ text: tail.text, br: l.next > l.end, cr: l.next - l.end > this.w });
        c = l.chars - tail.text.length;
        pos = tail.pos;
        break;
      }
      items.push(x);
      cost += x.cost;
      pos = start;
    }
    return { ...joined(items.reverse(), line), ...(c && { char: c }), prev: pos > this.k.start ? placeOf(pos, line, c) : null, next };
  }
  // The end of what lies between two places in a line.
  async tail(from, to, most) {
    let pos = Math.max(from, to - most);
    pos += (to - pos) % this.w; // an odd `most` would begin in the middle of a sign
    const b = await readAt(this.h, pos, to - pos), at = pos;
    for (let n = pos > from ? wholeFrom(b, 0, this.enc) : 0;;) {
      const text = decode(b.subarray(n), this.enc), cost = costOf(text);
      if (cost <= most) return { text, pos: at + n };
      n = wholeFrom(b, b.length - Math.max(8, Math.floor(((b.length - n) * most) / cost) - 8), this.enc);
    }
  }
}
function joined(items, first) {
  const long = items.flatMap((x, i) => (x.long ? [[first + i, x.long]] : []));
  return { text: items.map((x) => (x.br ? `${x.text}\n` : x.text)).join(""), first, ...(long.length && { long }), ...(items.some((x) => x.cr) && { ends: "crlf" }) };
}

// A place to go on from, as the phone keeps it: the byte, the line, and what else there is, without zeros at its end.
function placeOf(...n) {
  while (n.length > 2 && !n.at(-1)) n.pop();
  return `b${n.join(".")}`;
}
function placeIn(s, k) {
  const m = /^b(\d{1,15}(?:\.\d{1,15}){1,4})$/.exec(typeof s === "string" ? s : "");
  if (!m) throw changed();
  const [pos, line, ...more] = m[1].split(".").map(Number);
  if (pos < k.start || pos > k.size || line < 1 || (pos - k.start) % k.w) throw changed();
  return [pos, line, ...more, 0, 0, 0];
}

// --- one ask ---

const stateOf = (args, o) => ({ place: args.place, path: args.path, ...o });
const wholeNumber = (n, least, most, other) => (Number.isFinite(n) ? Math.max(least, Math.min(most, Math.floor(n))) : other);

// Opens what was asked for and hands it on with what every answer says. A lock ends it here, before a byte was read.
// again: the ask knows no mark yet, so a file that was written to meanwhile is read anew.
async function opened(ground, args, tools, again, fn) {
  const began = performance.now();
  for (let n = 1; ; n++) {
    const o = await tools.open(ground, args.place, args.path, { dir: false });
    if (o.state) {
      const at = o.state === "gone" ? seenAt(ground, tools.seen, o.place, o.path) : undefined; // as the disk has it, not by the link
      return stateOf(args, { ...o, ...(at !== undefined && { seen: at }) });
    }
    tools.real?.(o.at);
    try {
      const st = await o.h.stat({ bigint: true }), name = o.up?.at(-1)?.name || String(o.path).split("/").pop();
      const f = { o, st, mark: markOf(st), size: Number(st.size), saved: Number(st.mtimeNs / 1000000n), name, at: tools.now(), began };
      f.key = `${st.dev} ${f.mark}`;
      f.secret = [args.path, o.path, o.at].some((p) => tools.secret.isSecretName(p));
      f.says = { place: o.place, path: o.path, up: o.up, name, at: f.at, size: f.size, saved: f.saved };
      if (tools.seen) saw(tools.seen, ground.ws, o.place, o.path, f.at);
      // Whether it's still the version it was, and still the one that stands under its name.
      f.still = async () => { const now = await o.h.stat({ bigint: true }); return markOf(now) === f.mark && now.nlink > 0n; };
      f.keep = async () => { if (!(await f.still())) { known.delete(f.key); throw changed(); } };
      if (f.secret && args.show !== true) return { ...f.says, secret: true };
      return await fn(f);
    } catch (e) {
      if (e instanceof Late) { const st = await o.h.stat({ bigint: true }); return { place: o.place, path: o.path, mark: markOf(st), size: Number(st.size), state: "counting", read: e.read }; }
      if (!again || e?.word !== "changed" || n >= TRIES) throw e;
    } finally { await o.h.close().catch(() => {}); }
  }
}
const asked = (f, args) => { if (args.mark !== f.mark) throw changed(); };
async function textIn(f, kind, most) {
  kind ??= await kindOf(f.o.h, f.size, f.name);
  if (!kind.enc) throw no("unreadable");
  return new Text(f.o.h, knownOf(f.key, f.size, kind), new Pace(f.began, most));
}

// The letter and the branch, when git has them soon.
async function gitSays(ground, o, git) {
  if (!git) return {};
  const ask = (async () => {
    const repo = await git.repoOf(ground, o.at.slice(0, o.at.lastIndexOf("/")));
    if (!repo) return {};
    const letter = (await git.status(repo))?.letters?.get(o.at.slice(repo.top.length + 1).normalize("NFC")); // git.js names them so
    return { ...(letter && { letter }), ...(repo.branch && { branch: repo.branch }) };
  })().catch(() => ({}));
  let later;
  const said = await Promise.race([ask, new Promise((r) => { later = setTimeout(r, GIT, {}); })]);
  clearTimeout(later);
  return said;
}
const PICTURE = ["width", "height", "moves", "clear", "too_large", "broken"];
async function pictureSays(o, tools) {
  if (!tools.picture) return {};
  const says = (await tools.picture(o).catch(() => null)) ?? {};
  return Object.fromEntries(PICTURE.filter((k) => says[k] !== undefined).map((k) => [k, says[k]]));
}

// The call `file`. `opened: true` is for the one who writes down what was seen behind a lock, and isn't for the phone.
export function file(ground, args, tools) {
  const going = args.from !== undefined || args.before !== undefined, fresh = args.mark === undefined && !going;
  return opened(ground, args, tools, fresh, async (f) => {
    const { o, mark, size } = f;
    if (args.since !== undefined) return args.since === mark ? { mark, at: f.at, same: true } : { mark, at: f.at, changed: true, size, saved: f.saved };
    if (!fresh) asked(f, args);
    const git = gitSays(ground, o, tools.git), kind = await kindOf(o.h, size, f.name);
    const says = { ...f.says, mark, kind: kind.kind, ...(kind.type && { type: kind.type }), ...(kind.plays !== undefined && { plays: kind.plays }), ...(kind.locked && { locked: true }), ...(f.secret && { secret: true, ...(fresh && { opened: true }) }) };
    if (kind.kind === "picture" || kind.kind === "drawing") Object.assign(says, await pictureSays(o, tools));
    if (!kind.enc || (kind.kind === "drawing" && args.full !== true)) {
      Object.assign(says, await git);
      await f.keep();
      return says;
    }
    const text = await textIn(f, kind, FIND), k = text.k, full = args.full === true, most = wholeNumber(args.most, PART_LEAST, PART_MOST, PART);
    let part;
    if (going) {
      const [pos, line, char, upto] = placeIn(args.from ?? args.before, k);
      part = await (args.from !== undefined ? text.from(pos, line, char, upto, full, most) : text.before(pos, line, char, full, most));
    } else if (args.line !== undefined) {
      let line = wholeNumber(args.line, 1, Number.MAX_SAFE_INTEGER, 1);
      if (typeof args.words === "string") line = (await text.same(line, cut(args.words, WORDS))).line;
      part = await text.around(line, full, most);
    } else if (args.first !== undefined) {
      const first = wholeNumber(args.first, 1, Number.MAX_SAFE_INTEGER, 1);
      part = await text.these(first, wholeNumber(args.upto, 0, Number.MAX_SAFE_INTEGER, first), full, most);
    } else part = await text.from(k.start, 1, 0, 0, full, most);
    Object.assign(says, await git);
    await f.keep();
    // The part is whole by now. While the lines are counted the file may change: then only their number is missing.
    try {
      await k.count(o.h, new Pace(going ? performance.now() : f.began, going ? COUNT_ON : COUNT));
      await f.keep();
    } catch (e) { if (!(e instanceof Late) && e?.word !== "changed") throw e; }
    const lines = known.has(f.key) ? k.total : undefined;
    return { ...says, ...part, ...(lines !== undefined && { lines }), ...(k.start && { bom: true }) };
  });
}

// The call `file_line`: more of a line that was cut.
export function line(ground, args, tools) {
  return opened(ground, args, tools, false, async (f) => {
    asked(f, args);
    const text = await textIn(f, null, FIND), want = wholeNumber(args.line, 1, Number.MAX_SAFE_INTEGER, 1), { line: n, pos } = await text.find(want);
    if (n !== want || pos >= f.size) throw no("not_there");
    const l = await text.measure(pos), most = wholeNumber(args.most, 2, REST, REST);
    let char = wholeNumber(args.char, 0, l.chars, 0), i = l.steps.findLastIndex(([c]) => c <= Math.max(0, char - 1)), s = "", [at, from] = l.steps[i];
    // One sign before it is read too, so a place inside a pair is seen.
    for (; from < l.end && at + s.length < char + most + 1; i++) {
      const to = l.steps[i + 1]?.[1] ?? l.end;
      s += decode(await readAt(f.o.h, from, Math.min(to, l.end) - from), text.enc);
      from = to;
      if (at + s.length < char) { at += s.length - 1; s = s.slice(-1); }
      await text.pace.breathe();
    }
    if (char > at && low(s, char - at) && high(s, char - at - 1)) char--;
    const said = cut(s.slice(char - at), most);
    await f.keep();
    return { mark: f.mark, line: n, char, text: said, length: l.chars };
  });
}

// --- words ---

const APOSTROPHE = /[‘’ʼ]/g;
const small = (s) => s.toLowerCase().replace(APOSTROPHE, "'").replaceAll("ς", "σ");
const folded = (s) => small(s.normalize("NFC"));
// What NFC may make one sign of, and any other sign with what stands on it.
const SIGN = /[\u1100-\u1112][\u1161-\u1175][\u11a8-\u11c2]?|[^]\p{M}*/yu;

// A text as it's searched, and for each place in it the one in the text as it is, -1 inside a sign that's written another
// way there. Without `at` the places are the same. null: the words aren't in it.
function searched(s, ascii, q) {
  if (ascii) return { s: small(s) };
  const one = s.normalize("NFC"), whole = small(one);
  if (!whole.includes(q)) return null;
  if (one === s && whole.length === s.length) return { s: whole };
  const at = [], out = [];
  let from = 0;
  for (const l of s.split(/(?<=\n)/)) {
    const f = folded(l);
    if (f.length === l.length && l.normalize("NFC") === l) { for (let i = 0; i < l.length; i++) at.push(from + i); out.push(f); }
    else {
      for (let i = 0; i < l.length;) {
        const c = l.charCodeAt(i);
        // Plain signs with nothing on them, the most there are, one by one.
        if (c < 128 && !(l.charCodeAt(i + 1) >= 0x300)) { at.push(from + i); out.push(c > 64 && c < 91 ? String.fromCharCode(c + 32) : l[i]); i++; continue; }
        SIGN.lastIndex = i;
        const sign = SIGN.exec(l)[0], g = folded(sign), same = g.length === sign.length && sign.normalize("NFC") === sign;
        for (let n = 0; n < g.length; n++) at.push(n === 0 || same ? from + i + n : -1);
        out.push(g);
        i += sign.length;
      }
    }
    from += l.length;
  }
  at.push(s.length);
  return { s: out.join(""), at };
}

// Goes on from `t` = { pos, line, count, char, skip } over one piece: the byte, its line and the place in that, how many were
// found before it, and how many characters behind it belong to the last one found. hit(line, char, length) says false
// to stop right there.
async function look(text, t, q, hit) {
  const over = q.length * 12 + 64, some = Math.max(SEARCHED, over * 4), b = (await text.near(t.pos, some)).subarray(0, some), size = text.size, enc = text.enc;
  const last = t.pos + b.length >= size, br = last ? -1 : lastBreakIn(b, b.length, enc);
  let to = last ? b.length : br + text.w;
  if (!last && br < 0) {
    // A line that's longer: up to a sign nothing stands on, and what's found from there on is the next piece's.
    const aim = b.length - over;
    to = wholeTo(b, aim, enc);
    if (enc === "utf8") for (let i = aim; i > aim - 4096 && i > 0; i--) if (b[i] < 0x80) { to = i; break; }
  }
  const one = decode(b.subarray(0, to), enc), more = last || br >= 0 ? "" : decode(b.subarray(to, wholeTo(b, b.length - 4, enc)), enc);
  const s = more ? one + more : one, f = searched(s, enc === "utf8" ? isAscii(b) : isAscii(Buffer.from(s, "utf8")), q);
  let end = t.skip, count = t.count, line = t.line, start = -t.char, nl = one.indexOf("\n");
  if (f) {
    let i = f.at ? f.at.findIndex((x) => x >= t.skip) : t.skip;
    for (let n = 1; ; n++) {
      const found = f.s.indexOf(q, i);
      if (found < 0) break;
      const from = f.at ? f.at[found] : found, upto = f.at ? f.at[found + q.length] : found + q.length;
      if (from >= one.length) break;
      if (from < 0 || upto < 0) { i = found + 1; continue; }
      count++;
      end = upto;
      i = found + q.length;
      if (hit) {
        while (nl >= 0 && nl < from) { line++; start = nl + 1; nl = one.indexOf("\n", start); }
        if (hit(line, from - start, upto - from) === false) return { ...t, count, skip: end };
      }
      if (n % 4096 === 0) await text.pace.breathe();
    }
  }
  for (let n = 1; nl >= 0; n++) { line++; start = nl + 1; nl = one.indexOf("\n", start); if (n % 4096 === 0) await text.pace.breathe(); }
  await text.pace.breathe();
  return { pos: t.pos + to, line, count, char: one.length - start, skip: Math.max(0, end - one.length) };
}

// The call `file_words`. The places come from where the phone goes on; how many there are in all is counted beside it, and
// with the next ask it goes on where it came to.
export function words(ground, args, tools) {
  return opened(ground, args, tools, false, async (f) => {
    asked(f, args);
    const text = await textIn(f, null, SEARCH), k = text.k, asks = typeof args.words === "string" ? args.words : "", q = folded(asks), hits = [];
    const nothing = !q || /[\r\n]/.test(q);
    let here = { pos: k.start, line: 1, count: 0, char: 0, skip: 0 };
    if (args.from !== undefined && args.from !== null) { const [pos, line, count, char, skip] = placeIn(args.from, k); here = { pos, line, count, char, skip }; }
    if (nothing) { await f.keep(); return { mark: f.mark, words: asks, hits, total: 0, next: null }; }
    const more = (l, c, n) => hits.push([l, c, n]) < HITS;
    do { if (here.pos < f.size) here = await look(text, here, q, more); } while (here.pos < f.size && hits.length < HITS && !text.pace.late);
    let all = k.tallies.get(q) ?? here;
    if (all.pos < here.pos || (all.pos === here.pos && all.skip < here.skip)) all = here;
    while (all.pos < f.size && !text.pace.late) all = await look(text, all, q, null);
    await f.keep();
    k.tallies.delete(q);
    k.tallies.set(q, all);
    if (k.tallies.size > KEPT) k.tallies.delete(k.tallies.keys().next().value);
    const done = all.pos >= f.size, next = done && here.count >= all.count ? null : placeOf(here.pos, here.line, here.count, here.char, here.skip);
    return { mark: f.mark, words: asks, hits, total: all.count, next, ...(!done && { state: "counting" }) };
  });
}

// --- bytes ---

// A whole file for bytes.js: { head, read(at, most), check(), close() }, or { head } alone where nothing of it may leave.
// The file stays open until close(). Whether the phone asked first (`act`) was looked at before.
export async function whole(ground, args, tools) {
  const o = await tools.open(ground, args.place, args.path, { dir: false });
  if (o.state) return { head: stateOf(args, o) };
  tools.real?.(o.at);
  let kept = false;
  try {
    const secret = [args.path, o.path, o.at].some((p) => tools.secret.isSecretName(p)), act = args.act !== undefined;
    if (secret && (act || args.show !== true)) return { head: { no: "secret" } };
    const st = await o.h.stat({ bigint: true }), mark = markOf(st), size = Number(st.size), name = o.up?.at(-1)?.name || String(o.path).split("/").pop();
    const from = args.from ?? 0;
    if ((args.mark !== undefined && args.mark !== mark) || (from !== 0 && args.mark === undefined) || !Number.isInteger(from) || from < 0 || from > size) throw changed();
    const kind = await kindOf(o.h, size, name);
    // To look at, or to hear. Anything else only leaves as a share.
    if (!act && !["picture", "drawing", "pdf"].includes(kind.kind) && !kind.plays) throw no("not_asked");
    const says = kind.kind === "picture" || kind.kind === "drawing" ? await pictureSays(o, tools) : {};
    // ctime too: whoever writes to it and puts its time back changes that one all the same.
    const check = async () => { const now = await o.h.stat({ bigint: true }); return markOf(now) === mark && now.ctimeNs === st.ctimeNs && now.nlink > 0n ? null : "changed"; };
    if (await check()) throw changed();
    kept = true;
    let open = true;
    return {
      head: { name, kind: kind.kind, size: size - from, ...(from && { whole: size }), mark, ...says, ...(secret && { opened: from === 0 }) },
      read: (at, most) => readAt(o.h, from + at, Math.min(most, size - from - at)),
      check,
      close: async () => { if (open) { open = false; await o.h.close(); } },
    };
  } finally { if (!kept) await o.h.close().catch(() => {}); }
}
