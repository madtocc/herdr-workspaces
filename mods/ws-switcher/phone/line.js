// One phone's line, as the worker has it: a connection to the socket of that phone's key (the script `line` is the other
// end, started by sshd). The first thing a phone reads is "HRDRPH1" and a line break, and then frames follow, or
// "HRDRPH1 <word>", which says why there's nothing: off, not-running, no-node, used, ended, removed, busy, home (this Mac isn't open to that network).
//
// A frame: the kind (1 byte), the length (4 bytes, the smallest first), and at most 1 MB. Kind 32 is a call, an answer or
// the end, as JSON: { call, id, … } from the phone, { re: id, ok } or { re: id, error } back, { end: word } before the Mac
// closes. Kind 0 is the script's own (left.js). Kinds 1 to 31 are a live session's to the phone, 65 to 95 from it (live.js).
// Kind 33 is an answer as kind 32 has it, packed with raw deflate, for a call that said z: 1.
// A kind nobody knows is skipped, so older and newer go on together.

import { deflateRawSync } from "node:zlib";

export const MAGIC = "HRDRPH1\n";
export const CALL = 32;
export const PACKED = 33;
export const LONGEST = 1024 * 1024;
const MOST = 8 * LONGEST; // may wait for a phone that doesn't read, and as much of what it sent may wait here; more ends its line
const MANY = 2000;        // and so many frames, each way
const PIECE = 32 * 1024;  // how much is written at once
const HEAD = 5;
const SMALL = 64 * 1024; // of a call that isn't its one long text
const PACK = 4096;        // bytes of JSON that go as they are
const COSTS = 20;         // a byte of JSON that's no long text can take so many once it's read

export function frame(kind, payload) {
  const h = Buffer.alloc(HEAD);
  h[0] = kind;
  h.writeUInt32LE(payload.length, 1);
  return Buffer.concat([h, payload]);
}
export const message = (o) => frame(CALL, Buffer.from(JSON.stringify(o)));
// An answer's frame, packed when that makes a long one shorter. In one go (1 MB takes 4 ms), so nothing is switched off
// between the gate's last look and the sending.
export function packed(b) {
  if (b.length - HEAD <= PACK) return b;
  const p = deflateRawSync(b.subarray(HEAD), { level: 4 });
  return p.length < b.length - HEAD ? frame(PACKED, p) : b;
}

// How much of a call isn't its longest text. It's looked at before the JSON is read, because a megabyte of "{},{}" takes
// twenty of them.
function besides(b) {
  let longest = 0;
  for (let i = b.indexOf(34); i >= 0;) {
    let end = b.indexOf(34, i + 1);
    for (; end >= 0; end = b.indexOf(34, end + 1)) { let k = end; while (b[k - 1] === 92) k--; if ((end - k) % 2 === 0) break; }
    if (end < 0) break;
    longest = Math.max(longest, end - i);
    i = b.indexOf(34, end + 1);
  }
  return b.length - longest;
}
// What a frame counts for while it waits here.
const weight = (f) => (f.kind === CALL ? f.payload.length + (COSTS - 1) * besides(f.payload) : f.payload.length);

// A call as JSON, or null: anything that isn't one, also one whose size isn't in one text (a paste, a message). Its id
// comes back in the answer, so only a number or a short word.
export function callOf(payload) {
  if (payload.length > SMALL && besides(payload) > SMALL) return null;
  let o = null;
  try { o = JSON.parse(payload); } catch {}
  if (!o || typeof o !== "object" || typeof o.call !== "string") return null;
  return o.id === undefined || typeof o.id === "number" || (typeof o.id === "string" && o.id.length <= 64) ? o : null;
}

// Cuts what comes in into frames. Throws at a frame that's too long.
export class Frames {
  constructor(longest = LONGEST) { this.longest = longest; this.parts = []; this.held = 0; this.want = HEAD; }
  feed(chunk) {
    this.parts.push(chunk);
    this.held += chunk.length;
    const out = [];
    while (this.held >= this.want) {
      const b = this.parts.length > 1 ? Buffer.concat(this.parts) : this.parts[0];
      this.parts = [b];
      const n = b.readUInt32LE(1);
      if (n > this.longest) throw new Error("a frame that's too long");
      if (b.length < HEAD + n) { this.want = HEAD + n; break; }
      out.push({ kind: b[0], payload: b.subarray(HEAD, HEAD + n) });
      this.parts = [b.subarray(HEAD + n)];
      this.held -= HEAD + n;
      this.want = HEAD;
    }
    return out;
  }
}

export class Line {
  // silence: how long a phone may say nothing before it counts as gone (its network may have died without a word).
  constructor(socket, { now = Date.now, silence = 20000, longest = LONGEST } = {}) {
    Object.assign(this, { socket, now, silence, started: false, over: false, heard: now(), ends: [], frames: new Frames(longest), queue: [], waiting: 0, undone: 0, many: 0, writing: false, half: false, dropped: false });
    socket.on("error", () => {});
    socket.on("close", () => this.gone());
  }
  // Says the word, and hands every frame to onFrame({ kind, payload }), which may answer with a promise: until that's done,
  // the frame counts as waiting here. One bad byte ends the line.
  // It's always read, also while much waits for the phone: the script behind it does one thing at a time, and would wait
  // for us to read while we wait for it.
  start(onFrame) {
    this.started = true;
    this.socket.write(MAGIC);
    this.socket.on("data", (b) => {
      if (!this.waiting) this.heard = this.now(); // one that sends and takes nothing isn't there
      if (this.over) return;
      try { for (const f of this.frames.feed(b)) { if (this.over) return; this.hand(f, onFrame); } } catch { this.close(); }
    });
  }
  hand(f, onFrame) {
    const n = weight(f), done = onFrame(f);
    if (typeof done?.then !== "function") return;
    this.undone += n;
    this.many++;
    const less = () => { this.undone -= n; this.many--; };
    done.then(less, less);
    if (this.undone > MOST || this.many > MANY) this.close();
  }
  // Runs once when the line is over, however it ended. Only a killed worker skips it.
  onEnd(fn) { if (this.done) fn(); else this.ends.push(fn); }
  gone() {
    if (this.done) return;
    this.over = this.done = true;
    for (const fn of this.ends.splice(0)) { try { fn(); } catch {} }
  }
  // What a phone is sent waits here and goes a piece at a time, so each piece it takes is seen: one that reads slowly
  // stays, one that doesn't read is silent and is let go. Node, given it all at once, says nothing until all is through.
  put(b) {
    if (this.over) return false;
    this.queue.push(b);
    this.waiting += b.length;
    if (this.waiting > MOST || this.queue.length > MANY) { this.close(); return false; }
    this.flush();
    return true;
  }
  flush() {
    if (this.writing || !this.queue.length) return;
    let piece = this.queue[0];
    this.half = piece.length > PIECE; // the rest of this frame is still to go
    if (this.half) { this.queue[0] = piece.subarray(PIECE); piece = piece.subarray(0, PIECE); } else this.queue.shift();
    this.writing = true;
    let waited = false; // a piece that goes at once only went into a buffer: that says nothing about the phone
    this.socket.write(piece, (e) => {
      this.writing = false;
      if (e || this.over) return;
      this.waiting -= piece.length;
      if (waited) this.heard = this.now();
      this.flush();
    });
    waited = this.socket.writableLength > 0;
  }
  send(kind, payload) { return this.put(frame(kind, payload)); }
  say(o) { return this.put(message(o)); }
  // The last thing it hears. A phone that doesn't read it any more is let go 2 seconds later.
  end(word) {
    if (this.over) return;
    this.over = true;
    for (const b of this.queue.splice(0)) this.socket.write(b); // what waits goes first
    this.socket.end(this.started ? message({ end: word }) : `${MAGIC.trimEnd()} ${word}\n`);
    setTimeout(() => { if (!this.done) this.close(); }, 2000).unref();
  }
  // As end(), but nothing that still waits is sent: it may be of a workspace that was switched off just now. With an answer
  // that's half out there's no way to say a word any more.
  cut(word) {
    if (this.over) return;
    const half = this.half;
    this.queue.splice(0);
    this.waiting = 0;
    if (half) this.close(); else this.end(word);
  }
  // dropped: it was this side that let go.
  close() { if (!this.done) this.dropped = true; this.over = true; this.socket.destroy(); this.gone(); }
  quiet() { return this.now() - this.heard > this.silence; }
}
