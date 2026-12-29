// The rows of a chat, made from what a conversation's file says (its events, chatclaude.js and the other agents' readers).
// The same for every agent. No files, so `node` can test it directly.
//
// Events go into turns: a message and all that was done for it. The turn that runs stands open, row by row. A finished one
// is its message, one line for the work, what stands outside that line (questions, plans, agents, files, notes), and the
// answer or what stopped it. Which turn a line belongs to is said by the line it hangs on, so two sessions that write into
// one conversation don't get mixed up. The order is always the file's.
//
// A message that hangs on a line from before says one of two things. With an `explicit` line behind it the person went back:
// what hung there until then becomes one row. Without one two sessions write here: everything stays, and a note says so.
// The same when what was there before the message goes on behind it (a helper that's written to while it runs goes on twice):
// then the turn before didn't break off, and goes on in its own place.
//
// Nothing is worked out before somebody asks. Then only the turns that changed are made again, and the lowest row that
// came out differently is kept beside the new number `n`, which is what a phone that follows has to replace from.

import { picturesIn, unpictured } from "../picfacts.js";
import { typedIn, typedLine } from "../startwords.js";

const MOST = 40, BYTES = 64 * 1024;       // a part's rows and size
const CHANGES = 500;                      // how many changes back a phone can ask from
const TOGETHER = 10000;                   // ms: messages without an answer between them, sent as one
const LONG = 20000, SHORT = 2000;         // characters of a text: messages, answers and plans, and all the others
const SHOWN = new Set(["prompt", "told", "words", "call", "stop", "note", "odd"]);
const COUNTS = { run: "ran", read: "read", search: "searched", web: "web" };
const SENT = new Set(["me", "put", "told", "odd"]);
const ENDS = { finished: "ok", failed: "failed", stopped: "stopped" };
const ADDRESS = /^(?:[\w.-]{1,60}\/)?t[0-9a-z]{1,12}$/;   // a terminal's, maybe on another machine
const clusters = new Intl.Segmenter("en", { granularity: "grapheme" });

const idOf = (pos, i) => `${pos.toString(36)}-${(i ?? 0).toString(36)}`;
const isKnown = (x) => x.is !== "odd", due = (x) => !["told", "command", "note", "odd"].includes(x.is);   // due: an answer is
// When a step ended. Where only the end of its program is known, nobody knows.
const endOf = (x) => (x.res && x.res.state !== "none" ? x.res.at : null);
// The same unknown kind several times in a row is one.
const once = (list) => list.filter((x, i) => !(x.is === "odd" && list[i - 1]?.is === "odd" && list[i - 1].row.line === x.row.line));
const outermost = (group) => { while (group?.outer) group = group.outer; return group; };
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const sizeOf = (row) => Buffer.byteLength(JSON.stringify(row)) + 1;

// Where a text of UTF-16 units can be cut at `most` or before it without taking a letter or an emoji apart.
export function cutAt(text, most) {
  if (text.length <= most) return text.length;
  const from = Math.max(0, most - 64), at = clusters.segment(text.slice(from, most + 64)).containing(most - from)?.index ?? 0;
  if (at > 0) return from + at;
  const c = text.charCodeAt(most - 1);
  return c >= 0xd800 && c < 0xdc00 ? most - 1 : most;
}

export class Rows {
  // n: the number before the first change. tree: the way back from the newest line is the conversation, and nothing is ever
  // written by two (Pi). mask(text) -> [[from, length], …]: what has to be dots. It gets the whole text, which is kept nowhere.
  // pictured: the folder where pictures from phones lie, so the lines that name them are known (picfacts.js).
  constructor({ n = 0, tree = false, mask = () => [], pictured = null } = {}) {
    Object.assign(this, { tree, mask, pictured, number: n, log: [], held: new Set(), speaks: new Set() });
    this.entries = []; this.byId = new Map(); this.calls = new Map(); this.runs = []; this.orphans = 0;
    this.root = { n: -1, up: null, gone: null, turn: null }; this.nodes = []; this.lines = new Map(); this.last = this.root;
    this.open = new Set(); this.waiting = new Set(); this.over = false;                 // unfinished turns; things in the background
    this.lies = new Map();                                                              // pictures on the disk, by row
    this.queue = []; this.folder = null; this.branch = null; this.began = null; this.fork = null; this.passed = 0;
    this.times = 0; this.ends = null; this.next = 0; this.latest = -Infinity; this.guess = null;        // when nobody held it any more; the time read up to
    this.all = []; this.blocks = []; this.dirty = new Set(); this.anew = false; this.quiet = "[]"; this.dirtyQueue = false;
  }

  // ---- what comes in ----

  // The events of whole lines, in the file's order.
  add(events) {
    for (let a = 0; a < events.length;) {
      let b = a + 1; while (b < events.length && events[b].pos === events[a].pos) b++;
      this.line(events.slice(a, b)); a = b;
    }
    return this;
  }

  line(events) {
    this.passes(events);
    const starts = events.find((e) => (e.e === "prompt" || e.e === "told") && !e.mid || e.e === "note" && e.what === "command");
    if (starts) this.two();
    const node = this.hang(events, starts); let lost = node.lost;
    if (this.over && events.some((e) => e.e === "prompt" || e.e === "words" || e.e === "call" || e.e === "told")) this.back(events, node, starts);
    for (const e of events) {
      if (e.e === "prompt" || e.e === "told" || e === starts) { this.message(e, node, lost, starts); lost = false; }
      else if (e.e === "words" || e.e === "call" || e.e === "stop") this.did(e, node);
      else if (e.e === "odd") this.strange(e, node);
      else if (e.e === "note") this.note(e, node);
      else if (e.e === "result") this.result(e);
      else if (e.e === "also") this.alsoAt(e);
      else if (e.e === "back") this.backTo(e.from);
      else if (e.e === "end") this.end(node.turn);
      else if (e.e === "queue") this.queued(e);
      else if (e.e === "explicit" && this.fork) { const { up, node: by } = this.fork; this.fork = null; this.takeBack(up, by); }
      else if (e.e === "cwd") { this.folder = e.folder; this.branch = e.branch ?? null; this.began ??= e.folder; }
    }
  }

  // The line in the tree. One without a name of its own belongs to the line before it. Where no line has a name (Codex,
  // Antigravity) each one hangs on the one before.
  hang(events, starts) {
    const e = events[0];
    if (e.uuid == null) {
      if (this.lines.size || !events.some((x) => SHOWN.has(x.e))) return this.last;
      const { last } = this, node = { n: this.nodes.length, pos: e.pos, up: last, gone: null, turn: last.turn, starts: !!starts, lost: false, forked: false };
      this.nodes.push(node); this.last = node; return node;
    }
    const found = e.parent == null ? null : this.lines.get(e.parent) ?? null, lost = e.parent != null && !found;
    // Only a message can begin at the very start again. Anything else without a parent (a compaction) goes on from the last line.
    const up = found ?? (e.parent === null && starts && this.nodes.some((x) => x.starts) ? this.root : this.last);
    const node = { n: this.nodes.length, pos: e.pos, up, gone: null, turn: up.turn, starts: !!starts, lost: lost && this.entries.length > 0, forked: false };
    if (this.tree) { if (up !== this.last) this.anew = true; }
    else if (starts && up !== this.last) {
      // Somebody writes on behind something taken back: then it wasn't, or not for them.
      if (up.gone) this.revive(up.gone);
      if (this.below(up).some((x) => x.starts)) this.fork = { up, node };
    } else if (!starts) node.gone = up.gone;   // a late line of what was taken back stays with it
    if (!this.tree && up !== this.root) {
      if (!starts) node.past = up.begun ? up : up.past ?? null;
      else if (!up.begun) { if (up !== this.last) for (const x of this.below(up)) x.past ??= up; up.begun = node; node.times = this.times; }
    }
    this.nodes.push(node); this.lines.set(e.uuid, node); this.last = node;
    return node;
  }

  // Everything that hangs below `up`, until the line `to`. From the very start only from the first message on.
  below(up, to = this.nodes.length) {
    const below = new Set([up]), out = [];
    for (let n = up.n + 1; n < to; n++) { const x = this.nodes[n]; if (below.has(x.up)) { below.add(x); if (up !== this.root || out.length || x.starts) out.push(x); } }
    return out;
  }
  // It was taken back by the message in `node`. Where two sessions parted nobody can tell whose side is meant: it stays.
  takeBack(up, node) {
    const gone = this.below(up, node.n); if (up.forked || !gone.some((x) => x.starts && !x.gone)) return;
    const group = { up, by: node, outer: null, block: null };
    for (const x of gone) if (!x.gone) x.gone = group; else { const o = outermost(x.gone); if (o !== group && o.up !== up) o.outer = group; }   // gone back to the same place twice: two rows, not one in the other
    this.anew = true;
  }
  // The same, said by whoever reads the file: everything from this place on until now.
  backTo(pos) {
    const at = this.nodes.findIndex((x) => x.pos >= pos), gone = at < 0 ? [] : this.nodes.slice(at), group = { up: null, by: null, outer: null, block: null };
    for (const x of gone) if (!x.gone) x.gone = group; else { const o = outermost(x.gone); if (o !== group) o.outer = group; }
    let to = at - 1; while (to >= 0 && this.nodes[to].gone) to--;
    if (gone.length) { this.last = this.nodes[to] ?? this.root; this.anew = true; }
  }
  // Somebody goes on from there after all.
  revive(group) {
    const groups = new Set(); for (let g = group; g; g = g.outer) groups.add(g);
    for (const x of this.nodes) if (groups.has(x.gone)) x.gone = null; else for (let g = x.gone; g; g = g.outer) if (groups.has(g.outer)) g.outer = null;
    this.anew = true; for (const g of groups) this.parted(g.up, g.by);
  }
  // Nothing said that the last message went back: two sessions write here. A note stands before it, once for each place.
  two() { if (this.fork) { const { up, node } = this.fork; this.fork = null; this.parted(up, node); } }
  parted(up, node) {
    if (up.forked) return; up.forked = true;
    const at = this.entries.findIndex((x) => x.node === node); if (at < 0) return;
    const e = this.entries[at], turn = node.turn, note = this.entry({ pos: e.pos, len: e.len, i: e.i, at: e.at }, node, "note", this.alone(), "t.");
    node.turn = turn; note.row = { what: "two" }; this.entries.pop(); this.entries.splice(at, 0, note); this.anew = true;
  }
  // What was there before a message goes on behind it: two write here since then. Unless its program had ended in between.
  goesOn(node) {
    const up = node.past, by = up.begun, t = node.turn; if (by.gone || node.gone || by.times !== this.times || by.turn === t) return;
    this.parted(up, by);
    if (t.closed || t.next !== by.turn || !t.fell) return;
    t.next = null; this.open.add(t); this.touch(t);
    for (const x of t.fell.dead) { x.dead = false; this.touch(x.turn); }
    for (const x of t.fell.waiting) if (!x.told) this.waiting.add(x);
  }
  // Pi: what doesn't lie on the way back from the newest line is taken back.
  path() {
    const on = new Set([this.root]); for (let x = this.last; x && x !== this.root; x = x.up) on.add(x);
    for (const x of this.nodes) x.gone = on.has(x) ? null : x.up.gone ?? (x.group ??= { up: x.up, by: null, outer: null, block: null });
  }

  // ---- turns ----

  turn(node, begins) {
    const before = node.turn, t = { entries: [], alone: false, closed: false, cut: false, next: null, ended: false, block: null };
    if (begins && before && !before.alone) { before.next ??= t; if (this.open.delete(before)) before.fell = this.asked(before) ? this.died(before) : { dead: [], waiting: [] }; this.touch(before); }
    this.open.add(t); node.turn = t; return t;
  }
  alone() { return { entries: [], alone: true, closed: true, cut: false, next: null, ended: false, block: null }; }
  asked(t) { return t.entries.some(due); }   // whether an answer was due
  isOpen(t) { return !!t && !t.alone && !t.closed && !t.next; }
  // Whether a turn has nothing yet but what was sent in. What's looked at once stays that: only a stop is ever taken out again.
  onlySent(t) { const all = t.entries; for (t.sent ??= 0; t.sent < all.length && SENT.has(all[t.sent].is);) t.sent++; return t.sent === all.length; }

  entry(e, node, is, turn, mark = "") {
    const x = { id: mark + idOf(e.pos, e.i), is, at: e.at ?? null, pos: e.pos, len: e.len, i: e.i ?? 0, node, turn, folder: this.folder, branch: this.branch, row: null, call: null, res: null, dead: false };
    this.entries.push(x); this.byId.set(x.id, x); turn.entries.push(x); if (turn.cut) { turn.cut = false; } this.touch(turn); node.turn = turn;
    return x;
  }
  touch(t) { this.dirty.add(t); }

  message(e, node, lost, starts) {
    let t = node.turn;
    const mid = !!e.mid && this.isOpen(t);
    if (!mid) {
      // Several sent at once, or in one line: all of them are what the turn answers.
      const joined = e.e !== "note" && this.isOpen(t) && !lost && !t.cut && this.asked(t) && this.onlySent(t)
        && (t.entries.at(-1).pos === e.pos || Math.abs((e.at ?? 0) - (t.entries.findLast(isKnown).at ?? 0)) <= TOGETHER);
      if (!joined) {
        // What it hangs on isn't in the file: a line says so, unless the turn before has no end anyway.
        if (lost && !this.isOpen(t)) this.entry(e, node, "stop", this.alone(), "l.").row = { why: "broke", line: null };
        node.turn = t; t = this.turn(node, true);
      }
    }
    if (e.e === "note") { this.entry(e, node, "command", t).row = { what: "command", line: e.line ?? "" }; this.came(e.line ?? ""); return; }
    if (e.e === "told") return this.told(e, node, t, mid);
    const is = e.by === "me" ? "me" : "put", x = this.entry(e, node, is, t); x.mid = mid; x.from = e.from ?? null; x.picsAt = e.picsAt ?? null;
    const { text: wrote, pics, typed } = this.sent(x, e), text = this.text(wrote, is === "me" ? LONG : SHORT);
    let line = pics.length ? unpictured(e.line ?? "", this.pictured) : e.line ?? "";
    if (typed) line = typedLine(line) ?? line;
    x.row = is === "me" ? { ...text, pics: this.pictures(x, pics), ...(e.sure === false ? { unsure: true } : {}) } : { by: e.by ?? "unknown", name: e.name ?? null, line, ...text, pics: this.pictures(x, pics), conv: e.conv ?? null };
    this.came(e.text ?? "");
  }

  // What was written, and all its pictures: those in the agent's own file and those that came from a phone, whose lines aren't
  // the person's words. typed: it's out of words that the Mac put around it (startwords.js). sent: which ones, for chatend.js.
  sent(x, e) {
    const { text, files } = picturesIn(String(e.text ?? ""), this.pictured), own = e.pics ?? [], idea = typedIn(text), typed = idea !== null;
    if (!files.length) return { text: idea ?? e.text, pics: own, typed };
    x.sent = files.map((f) => f.pic);
    // Their size is what the disk says, and nothing is held against the message's own time: Antigravity's is a whole second, and the
    // picture came right before it. That it's the one that came, picput.js says. A line may hold several messages.
    return { text: idea ?? text, typed, pics: [...own, ...files.map((f, k) => ({ pic: `${e.pos.toString(36)}-p${(e.i ?? 0) * 100 + k}`, kind: f.kind === "png" ? "png" : "jpeg", w: null, h: null, size: null, disk: { path: f.path, at: Infinity, sent: [f.phone, f.pic] } }))] };
  }

  // Something in the background ended, or has news.
  told(e, node, t, mid) {
    const news = e.text != null || e.state == null, of = e.call == null ? null : this.calls.get(e.call) ?? null;
    if (e.state != null) { const x = this.entry(e, node, "told", t); x.of = of; x.mid = mid; x.row = { what: "ended", line: e.line ?? null, state: e.state }; }
    if (news) { const x = this.entry(e, node, "told", t, e.state != null ? "p." : ""); x.of = of; x.put = true; x.mid = mid; x.row = { by: "program", name: null, line: e.line ?? "", ...this.text(e.text ?? e.line, SHORT), pics: [], conv: null }; }
    const c = of; if (!c || e.state == null) return;
    c.told = { state: e.state, at: e.at }; if (c.big && e.row) c.row = { ...c.row, ...e.row }; else if (c.big === "agent") c.row = { ...c.row, state: e.state };
    this.waiting.delete(c); this.touch(c.turn);
  }

  did(e, node) {
    if (node.past) this.goesOn(node);
    let t = node.turn; const last = e.e === "words" && e.last;
    // A try that failed and was made again didn't stop anything: only the last word counts.
    const tried = t && !t.alone && t.closed && !t.next && t.entries.findLast(isKnown); if (tried && tried.is === "stop" && tried.row.why === "error") {
      t.entries.splice(t.entries.lastIndexOf(tried), 1); this.entries.splice(this.entries.lastIndexOf(tried), 1); this.byId.delete(tried.id); this.passed++; t.closed = false; this.open.add(t); this.touch(t);
    }
    const more = last && t && !t.alone && t.closed && !t.next && t.entries.at(-1).is === "answer" && isKnown(this.entries.at(-1));   // an answer in two parts
    if (!more && !this.isOpen(t)) t = this.turn(node, false);
    const x = this.entry(e, node, e.e === "words" ? (last ? "answer" : "said") : e.e, t);
    if (e.e === "words") x.row = this.text(e.text, LONG);   // whether they're an answer can turn out later
    else if (e.e === "stop") x.row = { why: e.why, line: e.line ?? null };
    else {
      Object.assign(x, { call: e.call, tool: e.tool, big: e.big ?? null, step: e.step ?? null, paths: e.paths ?? null, row: e.row ? { ...e.row } : null });
      if (x.big === "plan") Object.assign(x.row, this.text(x.row.text, LONG));
      this.calls.set(e.call, x);
    }
    // Something new is done, or a second turn ends: the row of what left the queue isn't coming any more.
    if (this.queue.some((q) => q.leaving)) {
      const done = e.e === "call" ? 2 : last || e.e === "stop" ? 1 : 0; for (const q of this.queue) if (q.leaving) q.leaving += done;
      const stay = this.queue.filter((q) => !(q.leaving > 2)); if (stay.length < this.queue.length) { this.queue = stay; this.dirtyQueue = true; }
    }
    if (last || e.e === "stop") { if (e.why === "broke") this.died(t); t.closed = true; this.open.delete(t); }
  }

  // Something nobody here knows. It neither begins a turn nor goes on with one, so between two it stands alone, together with
  // those right before it. Behind a try that failed it stays with that turn, which may go on.
  strange(e, node) {
    const t = node.turn, before = this.entries.at(-1), last = t && !t.alone && t.closed && !t.next ? t.entries.findLast(isKnown) : null;
    const open = this.isOpen(t) && !t.cut || last?.is === "stop" && last.row.why === "error";
    this.entry(e, node, "odd", open ? t : before?.is === "odd" && before.turn.alone ? before.turn : this.alone()).row = { line: e.line };
    node.turn = t;
  }

  // The program says itself that the turn is over, with last words or without.
  end(t) {
    if (!this.isOpen(t)) return;
    const x = t.entries.findLast(isKnown); if (x?.is === "said") x.is = "answer";
    for (const y of t.entries) if ((y.big === "question" || y.big === "plan") && !y.res) this.waiting.add(y);
    t.closed = t.ended = true; this.open.delete(t); this.touch(t);
  }

  note(e, node) {
    const { e: _e, at: _at, pos: _p, len: _l, i: _i, uuid: _u, parent: _pa, ...row } = e;
    if (e.what === "resumed") { this.queue = []; this.dirtyQueue = true; this.over = false; }
    const open = this.isOpen(node.turn); if (e.what === "resumed") for (const t of this.open) this.died(t);
    this.entry(e, node, "note", open ? node.turn : this.alone()).row = row;
  }

  result(e) {
    const x = this.calls.get(e.call); if (!x) { this.orphans++; return; }
    const all = e.row?.pics ?? e.pics, pics = Array.isArray(all) ? this.pictures(x, all) : null;
    x.res = { state: e.state, at: e.at ?? null, out: e.out ?? 0, pics: pics?.length ?? all ?? 0, pos: e.pos, len: e.len, i: e.i ?? 0 };
    if (e.files) { x.step = { ...x.step, files: e.files, filesMore: e.filesMore ?? 0 }; if (e.paths) x.paths = e.paths; }
    if (e.row && !x.big) x.step = { ...x.step, ...e.row };
    else if (e.row) { x.row = { ...x.row, ...e.row, ...(e.row.pics && { pics }) }; if (x.big === "plan" && e.row.text != null) Object.assign(x.row, this.text(e.row.text, LONG)); }
    if (e.run) { if (!x.run) this.runs.push(x); x.run = e.run; }
    if (e.state !== "none") x.first ??= x.res.at;
    x.dead = false; this.waiting.delete(x);
    if (x.row?.state === "waits" || !x.told && (x.step?.background && e.state === "ok" || x.big === "agent" && x.row?.state === "works")) this.waiting.add(x);
    this.touch(x.turn);
  }

  // Pictures of a step that stand in another line than its result: a script of Codex shows them, and its command has ended before.
  alsoAt(e) {
    const x = this.calls.get(e.call), n = e.pics.filter(Boolean).length; if (!x || x.big || !n) return;
    (x.also ??= []).push({ pos: e.pos, len: e.len, n }); this.touch(x.turn);
  }

  // The pictures a row offers. One that can't be shown (null, picOf in chatwords.js) isn't among them. Whether one on the disk (`disk`)
  // opens is only known when somebody asks: its place stays here, by row, for chatopen.js, and is never in the row.
  pictures(x, pics) {
    const all = pics.filter(Boolean), lies = all.filter((p) => p.disk);
    if (lies.length) this.lies.set(x.id, lies.map(({ pic, disk }) => ({ pic, ...disk }))); else this.lies.delete(x.id);
    return all.map(({ disk: _d, ...p }) => p);
  }

  // Its program ended: what it still had running has no end. -> what that was
  died(t) {
    const waiting = [...this.waiting], dead = [...t.entries.filter((x) => x.is === "call" && !x.res), ...waiting].filter((x) => !x.dead);
    for (const x of dead) x.dead = true;
    for (const x of waiting) this.touch(x.turn);
    this.waiting.clear(); this.touch(t); return { dead, waiting };
  }

  // ended: no session holds the conversation any more, so what has no last words is finished without them.
  settle({ ended = false } = {}) {
    if (this.ends) { const over = ended || this.next < this.ends.length; if (over && !this.over) this.shut(); else if (!over && this.guess) this.reopen(); return this; }
    if (!ended) this.over = false; else if (!this.over) this.shut();
    return this;
  }
  shut() {
    const gone = [...this.open].flatMap((t) => t.entries.filter((x) => x.is === "call" && !x.res)), waiting = [...this.waiting];
    this.guess = { cut: [...this.open].filter((t) => !t.cut), dead: [...gone, ...waiting].filter((x) => !x.dead), waiting }; this.over = true; this.times++;
    for (const t of this.open) { t.cut = true; this.died(t); }
    for (const x of this.waiting) { x.dead = true; this.touch(x.turn); }
    this.waiting.clear();
  }
  // It wasn't over after all: as if nobody had said so.
  reopen() {
    const { cut, dead, waiting } = this.guess; this.guess = null; this.over = false; this.times--;
    for (const t of cut) t.cut = false;
    for (const x of dead) x.dead = false;
    this.waiting = new Set(waiting); for (const t of [...cut, ...dead.map((x) => x.turn)]) this.touch(t);
  }

  // When nobody held it any more, oldest first (endsOf in chatheld.js). Said once, these moments alone decide where a line
  // `resumed` stands, so it's at the same place whoever reads the file and whenever. What settle() says is then only true
  // until the next line. null: what was read already would look different, so the file has to be read again.
  endsAt(ends) {
    if (this.over && this.ends === null) return null;
    const read = (list) => (list ?? []).filter((e) => e < this.latest);
    if (!same(read(ends), read(this.ends))) return null;
    this.ends = ends; this.next = read(ends).length; return this;
  }
  // Before each line: whether such a moment lies between it and what was read so far.
  passes(events) {
    const at = events.find((e) => e.at != null)?.at ?? null, from = this.next; this.latest = Math.max(this.latest, at ?? -Infinity);
    if (!this.ends || at === null && !events.some((e) => SHOWN.has(e.e))) return;
    if (at === null && this.over) this.next = this.ends.length;
    while (this.ends[this.next] < at) this.next++;
    const due = this.next > from && this.entries.length > 0;
    if (!due) { if (this.guess) this.reopen(); return; }
    if (!this.over) this.shut();
    this.guess = null;
  }
  // Lines after all: it was resumed. A file that says so itself needs no second line.
  // In front of a message it stands behind the turn that broke off, else in it.
  back(events, node, starts) {
    this.over = false; this.queue = this.queue.filter((q) => q.pos >= events[0].pos); this.dirtyQueue = true;
    if (events.some((e) => e.what === "resumed")) return;
    const before = node.turn, open = this.isOpen(before) && !starts;
    this.entry(events[0], node, "note", open ? before : this.alone(), "n.").row = { what: "resumed" };
    if (!open) node.turn = before;
  }

  // ---- messages the agent hasn't read ----

  queued(e) {
    const q = this.queue; this.dirtyQueue = true;
    if (e.op === "popAll" && e.text == null) { this.queue = []; return; }   // else each one is named
    if (e.op === "enqueue") {
      const { text: wrote, files } = picturesIn(String(e.text ?? ""), this.pictured), { text } = this.text(typedIn(wrote) ?? wrote, LONG);
      q.push({ sent: files.map((f) => f.pic), pos: e.pos, words: e.text ?? "", came: false, leaving: 0, quiet: !!e.quiet, row: { id: "u." + idOf(e.pos, e.i), n: null, by: e.by ?? "me", text, at: e.at ?? null, pics: (e.pics ?? 0) + files.length, lost: false } }); return;
    }
    const there = q.filter((x) => !x.leaving);
    // Some go in without their words being saved: when nothing else fits it's the oldest of those.
    const x = (e.text == null ? null : there.find((y) => y.came && y.words === e.text) ?? there.find((y) => y.words === e.text)) ?? (e.op === "dequeue" ? there.find((y) => !y.came) ?? there[0] : there.find((y) => !y.words));
    if (!x) return;
    // It leaves in the same change in which its row comes, which is a line or two later.
    if (x.came || x.quiet || e.op === "popAll") q.splice(q.indexOf(x), 1); else x.leaving = 1;
  }
  came(words) {
    const left = this.queue.filter((q) => q.leaving), here = left.filter((q) => q.words && words.includes(q.words));   // several can come as one
    if (left.length) { const gone = here.length ? here : [left[0]]; this.queue = this.queue.filter((q) => !gone.includes(q)); this.dirtyQueue = true; if (here.length) return; }
    if (left.length) return;
    const free = this.queue.filter((q) => !q.came && !q.quiet), x = free.find((q) => q.words === words) ?? free.find((q) => !q.words); if (x) { x.came = true; x.words = words; this.dirtyQueue = true; }
  }

  // It came from a phone (chatend.js came()), so it's the person's, whoever the file says put it in.
  owned(x) { if (x.is !== "put") return; const { text, more, masked, pics } = x.row; x.is = "me"; x.row = { text, more, masked, pics }; this.touch(x.turn); }

  // ---- texts ----

  text(whole, most) {
    const text = String(whole ?? ""), marks = this.mask(text) ?? [], to = cutAt(text, most); let out = text.slice(0, to); const masked = [];
    for (const [from, length] of marks) { if (from >= to) continue; const n = Math.min(length, to - from); masked.push([from, n]); out = out.slice(0, from) + "•".repeat(n) + out.slice(from + n); }
    if (to < text.length) out = Buffer.from(out, "utf16le").toString("utf16le");   // a copy, so the whole one isn't kept alive
    return { text: out, more: text.length - to, masked };
  }

  short(x) {
    const { text, more, masked } = x.row, to = cutAt(text, SHORT); if (to === text.length) return x.row;
    return { text: text.slice(0, to), more: more + text.length - to, masked: masked.filter(([from]) => from < to).map(([from, n]) => [from, Math.min(n, to - from)]) };
  }

  // Conversations a phone may not see, or that are gone: their agents are only the step that started them, and no row names them.
  // `speaks` has all that these rows ever named, held or not, so that whoever knows can say which of them to hold.
  hold(convs) { const next = new Set(convs); if (next.size !== this.held.size || [...next].some((c) => !this.held.has(c))) { this.held = next; this.anew = true; } return this; }

  // Its workflows, for whoever reads their files (chatflow.js): how many agents each has, and how many of them are done.
  flows() { return this.runs.map((x) => ({ id: x.id, run: x.run.id, works: !x.told && !x.dead && x.row?.state === "works" })); }
  counts(id, { done, all }) {
    const x = this.byId.get(id); if (!x || x.flow && x.flow.done === done && x.flow.all === all) return;
    x.flow = { done, all }; this.touch(x.turn);
  }
  // The workflow in this row: { run, turn, state }, or null when it's none, or one that's held back.
  flowOf(id) {
    const x = this.byId.get(id); if (!x || x.big !== "agent" || x.row?.kind !== "workflow" || this.heldBack(x)) return null;
    const row = this.build(x.turn, x.node.gone).rows.find((r) => r.id === id); return row ? { run: x.run?.id ?? null, turn: row.turn, state: row.state } : null;
  }

  // ---- a row of each thing ----

  outside(x) { return x.is === "me" || x.is === "note" || x.is === "command" || x.is === "told" || x.is === "odd" || x.is === "call" && !!x.big && !this.heldBack(x); }
  // That an agent ended whose chat isn't there for the phone: only the step that started it stands there.
  hushed(x) { return x.is === "told" && x.of?.big === "agent" && this.heldBack(x.of); }
  heldBack(x) { return x.big === "agent" && (this.held.has(x.id) || x.row?.conv != null && this.held.has(x.row.conv)); }

  rowOf(x, t, over) {
    const base = { id: x.id, k: x.is, at: x.at, turn: this.begins(t) };
    if (x.is === "command" || x.is === "note" || x.is === "told" && !x.put) return { ...base, k: "note", ...x.row, ...(this.held.has(x.row.conv) ? { conv: null, title: null } : {}) };
    if (x.is === "told") return { ...base, k: "put", ...x.row };
    if (x.is === "said") return { ...base, ...this.short(x) };
    if (x.is === "put") return { ...base, ...x.row, conv: this.held.has(x.row.conv) ? null : x.row.conv };
    if (x.is !== "call") return { ...base, ...x.row };
    // What's asked at the end of a turn that is over by the program's own word waits for the next message.
    const asks = x.big === "question" || x.big === "plan", ended = x.dead || over && !(asks && t.ended && !t.next && !x.node.gone);
    if (x.big && !this.heldBack(x)) {
      const row = { ...base, k: x.big, ...x.row };
      if (asks && x.dead && row.state === "waits") row.state = "none";
      if (asks) row.state ??= x.res ? (x.res.state === "refused" ? "refused" : "none") : ended ? "none" : "waits";
      if (x.big === "agent") {
        row.state ??= x.res ? { ok: "finished", failed: "failed" }[x.res.state] ?? "stopped" : "works";
        if (row.state === "works" && !x.told && (x.res ? x.dead : ended)) row.state = "none";
        if (row.kind === "workflow") Object.assign(row, { done: x.flow ? x.flow.done : null, works: x.flow ? row.state === "works" ? x.flow.all - x.flow.done : 0 : null });
      }
      return row;
    }
    const s = x.step ?? { what: x.big === "agent" ? "agent" : "tool", line: x.row?.for || x.tool, files: [], filesMore: 0 }, state = this.stateOf(x, ended);
    const end = x.told?.at ?? endOf(x);
    return { ...base, k: "step", what: s.what, line: s.line, state, ms: state === "runs" ? null : s.ms ?? (end == null || x.at == null ? null : Math.max(0, end - x.at)), files: s.files ?? [], filesMore: s.filesMore ?? 0, out: x.res?.out ?? 0, pics: (x.also ?? []).reduce((n, l) => n + l.n, x.res?.pics ?? 0), ...(s.secret ? { secret: true } : {}), ...(s.background ? { background: true } : {}), ...(s.masked ? { masked: true } : {}) };
  }
  stateOf(x, ended) {
    if (!x.res) return x.told ? ENDS[x.told.state] ?? "ok" : ended ? "none" : "runs";
    if (x.step?.background && x.res.state === "ok") return x.told ? ENDS[x.told.state] ?? "ok" : x.dead ? "none" : "runs";
    return x.res.state;
  }

  // The id of the row that began it.
  begins(t) { return (t.entries.find((x) => !this.hushed(x)) ?? t.entries[0]).id; }

  // A turn's rows, as far as it lies in `scope` (null: the conversation, else a group that was taken back).
  build(t, scope) {
    const all = t.entries.filter((x) => x.node.gone === scope), part = all.length < t.entries.length, list = all.filter((x) => !this.hushed(x));
    if (t.alone || !list.length) return { rows: once(list).map((x) => this.rowOf(x, t, true)), inside: () => [] };
    const over = t.closed || !!t.next || t.cut || part || scope !== null, row = (x) => this.rowOf(x, t, over);
    if (!over) return { rows: once(list).map(row), inside: () => [] };
    // What nobody knows stands between messages or behind the last words only when they're on both sides of it.
    let a = 0, b = list.length; while (a < b && !list[a].mid && ["me", "put", "told", "command", "odd"].includes(list[a].is)) a++;
    while (a && list[a - 1].is === "odd") a--;
    while (b > a && ["answer", "stop", "odd"].includes(list[b - 1].is)) b--;
    while (b < list.length && list[b].is === "odd") b++;
    const middle = list.slice(a, b), works = middle.some((x) => !this.outside(x) && x.is !== "put"), out = (x) => !works || this.outside(x), folded = middle.filter((x) => !out(x)), shown = new Set(once(middle.filter(out)));
    const rows = once(list.slice(0, a)).map(row);
    if (works) rows.push(this.work(t, list, middle, folded, row));
    rows.push(...[...shown].map(row), ...once(list.slice(b)).map(row));
    if (b === list.length && !(t.ended && !part && scope === null) && list.some(due)) {
      const x = list.at(-1); rows.push({ id: "s." + x.id, k: "stop", at: x.res?.at ?? x.at, turn: this.begins(t), why: part || scope !== null ? "person" : t.next ? "broke" : "ended", line: null });
    }
    return { rows, inside: () => middle.filter((x) => !out(x) || shown.has(x)).map((x) => out(x) ? { id: "r." + x.id, k: "ref", at: x.at, turn: this.begins(t), row: x.id } : row(x)) };
  }

  work(t, list, middle, folded, row) {
    const did = {}, add = (k, n = 1) => { if (n) did[k] = (did[k] ?? 0) + n; }, calls = middle.filter((x) => x.is === "call"), steps = calls.filter((x) => !String(x.call).includes("#"));
    const edited = new Set(), read = new Set(); let waited = 0;
    for (const x of steps) {
      const big = this.heldBack(x) ? null : x.big, state = big ? x.res?.state : this.stateOf(x, true), ok = state === "ok" || state === "runs";
      if (big === "question" || big === "plan") { add("asked"); if (x.first != null && x.at != null) waited += Math.max(0, x.first - x.at); }
      else if (big === "agent") add("agents"); else if (big === "file") add("other");
      else {
        const what = x.step?.what ?? "agent", edits = what === "edit" || what === "write", paths = x.paths ?? [];
        if (what === "read") for (const p of paths.length ? paths : [x.id]) read.add(p);
        else { if (!edits) add(COUNTS[what] ?? "other"); if (ok) for (const p of paths.length ? paths : edits ? [x.id] : []) edited.add(p); }
      }
      if (state === "failed" || state === "refused" || state === "stopped") add(state);
    }
    add("edited", edited.size); add("read", read.size);
    const lines = steps.map((x) => x.big && !this.heldBack(x) ? null : row(x)), from = list[0].at;
    // It worked until the last thing that's known of it. After a kill that's before it was taken up again, however long that took.
    const until = (l) => Math.max(0, ...l.map((x) => Math.max(x.at ?? 0, x.step?.background ? 0 : endOf(x) ?? 0)));
    const seen = list.filter((x) => isKnown(x) && !(x.is === "stop" && x.row.why === "broke")), tail = seen.at(-1), to = until(tail.is === "call" ? seen : [tail]);
    seen.forEach((x, i) => { if (i && x.row?.what === "resumed" && x.at != null) waited += Math.max(0, x.at - until(seen.slice(0, i))); });
    const one = lines.length === 1 ? lines[0] : null, last = lines.length && lines.every((r) => r?.what === "run") ? lines.at(-1) : null;
    return { id: "w." + folded[0].id, k: "work", at: folded[0].at, turn: this.begins(t), did, steps: steps.length, said: folded.filter((x) => x.is === "said").length,
      ms: from == null || !to ? null : Math.max(0, to - from - waited), one: one?.line ?? null, last: last?.line ?? null, ...(one?.masked || last?.masked ? { masked: true } : {}) };
  }

  // The turns and taken back parts of one scope, each where it began.
  list(scope) {
    const out = [], seen = new Set();
    for (const x of this.entries) {
      let g = x.node.gone; if (g !== scope) { while (g && g.outer !== scope) g = g.outer; if (!g) continue; }
      const key = g === scope ? x.turn : g; if (seen.has(key)) continue; seen.add(key);
      out.push(g === scope ? { turn: x.turn, group: null } : { turn: null, group: g, first: x });
    }
    return out;
  }
  rowsOf(block, scope) {
    if (block.turn) return this.build(block.turn, scope).rows;
    const { group, first } = block, id = `b${this.begunAt(first).indexOf(group) || ""}.${first.id}`;
    const count = this.entries.filter((x) => (x.is === "me" || x.is === "put") && x.node.gone === group).length;
    return [{ id, k: "note", at: first.at, turn: id, what: "back", count, in: true }];
  }

  // ---- what changed ----

  commit() {
    let changed = null;
    if (this.anew || this.dirty.size) {
      for (const t of this.dirty) for (const x of t.entries) if (x.row?.conv) this.speaks.add(x.row.conv);
      if (this.anew && this.tree) this.path();
      let low = 0;
      if (this.anew) { for (const t of this.blocks) if (t.turn) t.turn.block = null; else t.group.block = null; this.blocks = this.list(null); this.blocks.forEach((b) => { if (b.turn) b.turn.block = b; else b.group.block = b; }); }
      else {
        low = this.blocks.length;
        for (const t of this.dirty) { if (t.block) { t.block.rows = null; low = Math.min(low, t.block.n); } else if (t.entries.some((x) => x.node.gone === null)) this.blocks.push(t.block = { turn: t, group: null }); }
      }
      const at = low < this.blocks.length && low > 0 ? this.blocks[low].from ?? this.all.length : low ? this.all.length : 0, old = this.all.splice(at);
      for (let i = low; i < this.blocks.length; i++) { const b = this.blocks[i]; b.n = i; b.from = this.all.length; b.rows ??= this.rowsOf(b, null); for (const r of b.rows) this.all.push(r); }
      let i = 0; while (i < old.length && at + i < this.all.length && same(old[i], this.all[at + i])) i++;
      if (i < old.length || at + i < this.all.length) changed = { i: at + i, id: old[i]?.id ?? null };
      this.dirty.clear(); this.anew = false;
    }
    if (this.dirtyQueue) { this.dirtyQueue = false; const now = JSON.stringify(this.waits()); if (now !== this.quiet) { this.quiet = now; changed ??= { i: Infinity, id: null }; } }
    if (changed) { this.log.push({ n: ++this.number, ...changed }); if (this.log.length > CHANGES) this.log.shift(); }
    return this;
  }
  waits() { return this.queue.filter((q) => !q.came && !q.quiet).map((q) => q.row); }

  // ---- what's asked ----

  get n() { this.commit(); return this.number; }
  get rows() { this.commit(); return this.all; }
  get unread() { this.commit(); return this.waits(); }

  // What a phone with the number n has to replace: { from, rows }, from null when it has it all. { all: true }: it needs the newest end.
  since(n) {
    this.commit(); if (n === this.number) return { from: null, rows: [] };
    if (!(n < this.number) || !this.log.length || n < this.log[0].n - 1) return { all: true };
    let low = { i: Infinity, id: null }; for (const x of this.log) if (x.n > n && x.i < low.i) low = x;
    if (low.i === Infinity) return { from: null, rows: [] };
    // Only new ones at the end: the last row it has is sent once more, so that there's something to put them behind.
    const i = low.id == null ? low.i - 1 : low.i; if (i < 0) return { all: true };
    const rows = this.all.slice(i); let bytes = 0; for (const r of rows) if ((bytes += sizeOf(r)) > BYTES) return { all: true };
    return { from: low.id ?? rows[0].id, rows };
  }

  // Where a row stands among the ones outside: its own place, or the one of what it's folded into. -1: there's no such row.
  topOf(id) {
    this.commit(); const x = this.found(id); if (!x) return -1;
    const b = x.node.gone ? outermost(x.node.gone).block : x.turn.block; if (!b) return -1;
    if (b.group) return b.from;
    for (const is of [(r) => r.id === id, (r) => r.id === x.id, (r) => r.k === "work"]) { const i = b.rows.findIndex(is); if (i >= 0) return b.from + i; }
    return b.from;
  }
  found(id) {
    const x = this.byId.get(id); if (x) return this.hushed(x) ? null : x;
    return (/^(b\d*|[wrs])\./.test(id) ? this.byId.get(id.slice(id.indexOf(".") + 1)) : undefined) ?? null;
  }

  // Whole rows, as many as fit: the newest end, those before or after a row, or those around one. null: there's no such row.
  part({ before = null, after = null, around = null, most = MOST, bytes = BYTES } = {}) {
    this.commit(); const all = this.all, id = before ?? after ?? around, i = id == null ? all.length : this.topOf(id); if (i < 0) return null;
    let a = before != null || id == null ? i : after != null ? i + 1 : i, b = a, left = bytes, up = after == null, down = after != null || around != null;
    const take = (r) => { const size = sizeOf(r); if (b - a >= Math.max(1, most) || b > a && size > left) return false; left -= size; return true; };
    if (around != null) { take(all[i]); b++; up = i > 0; }
    while (up || down) {
      if (up && (up = a > 0 && take(all[a - 1]))) a--;
      if (down && (down = b < all.length && take(all[b]))) b++;
    }
    const rows = all.slice(a, b);
    return { rows, older: a > 0 && rows.length ? rows[0].id : null, newer: b < all.length && rows.length ? rows.at(-1).id : null };
  }

  // Everything in a folded row, in the order it happened. What stands outside it is only named there. null: nothing to open.
  inside(id) {
    this.commit(); const x = this.found(id); if (!x) return null;
    const deep = /^b(\d*)\./.exec(id); if (deep) { const g = this.begunAt(x)[Number(deep[1])]; return g ? this.list(g).flatMap((b) => this.rowsOf(b, g)) : null; }
    if (!id.startsWith("w.")) return null;
    const { rows, inside } = this.build(x.turn, x.node.gone); return rows.some((r) => r.id === id) ? inside() : null;
  }
  // The taken back parts that begin with this one, from the outside in: going back twice can begin at the same row.
  begunAt(x) { const out = []; for (let g = x.node.gone; g; g = g.outer) if (this.firstOf(g) === x) out.unshift(g); return out; }
  firstOf(group) { return this.entries.find((x) => { for (let g = x.node.gone; g; g = g.outer) if (g === group) return true; return false; }); }

  // For a place in the file: the row it's in, and what that's folded into. `in` is the nearest fold, `outer` the row in the chat.
  where(pos, i) {
    this.commit(); const x = this.found(idOf(pos, i)); if (!x) return null;
    const top = this.all[this.topOf(x.id)], rows = this.build(x.turn, x.node.gone).rows, own = rows.some((r) => r.id === x.id);
    return { row: x.id, in: own ? (x.node.gone ? top?.id ?? null : null) : rows.find((r) => r.k === "work")?.id ?? null, outer: top?.id ?? null };
  }

  // Of these rows, the ones another agent put in that the file knows only by its address: { row: { from, at } }.
  beside(rows) {
    const out = {}; for (const r of rows) { const x = r.k === "put" && !r.conv ? this.byId.get(r.id) : null; if (x && ADDRESS.test(x.from ?? "")) out[r.id] = { from: x.from, at: x.at }; }
    return out;
  }

  // Where a row comes from in the file, for what's read only once it's opened. Never leaves the Mac.
  placeOf(id) {
    const x = this.found(id); if (!x) return null;
    return { pos: x.pos, len: x.len, i: x.i, result: x.res ? { pos: x.res.pos, len: x.res.len, i: x.res.i } : null, also: x.also ?? [], folder: x.folder, branch: x.branch, began: this.began, call: x.call, from: x.from ?? null, run: x.run ?? null };
  }
}
