// One phone's line, as the worker has it: a connection to the socket of that phone's key (the script `line` is the other
// end, started by sshd). The first thing a phone reads is "HRDRPH1" and a line break, and then frames follow, or
// "HRDRPH1 <word>", which says why there's nothing: off, not-running, no-node, used, ended, removed, busy.
//
// A frame: the kind (1 byte), the length (4 bytes, the smallest first), and at most 1 MB. Kind 32 is a call, an answer or
// the end, as JSON: { call, id, … } from the phone, { re: id, ok } or { re: id, error } back, { end: word } before the Mac
// closes. Kinds 1 to 31 are a live session's. A kind nobody knows is skipped, so older and newer go on together.

export const MAGIC = "HRDRPH1\n";
export const CALL = 32;
export const LONGEST = 1024 * 1024;
const MOST = 8 * LONGEST; // may wait for a phone that doesn't read; more ends its line
const HIGH = 256 * 1024;  // with more than this waiting, nothing is read from the phone
const PIECE = 32 * 1024;  // how much is written at once
const HEAD = 5;

export function frame(kind, payload) {
  const h = Buffer.alloc(HEAD);
  h[0] = kind;
  h.writeUInt32LE(payload.length, 1);
  return Buffer.concat([h, payload]);
}
export const message = (o) => frame(CALL, Buffer.from(JSON.stringify(o)));

// A call as JSON, or null: anything that isn't one. Its id comes back in the answer, so only a number or a short word.
export function callOf(payload) {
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
    Object.assign(this, { socket, now, silence, started: false, over: false, heard: now(), ends: [], frames: new Frames(longest), queue: [], waiting: 0, writing: false });
    socket.on("error", () => {});
    socket.on("close", () => this.gone());
  }
  // Says the word, and hands every frame to onFrame({ kind, payload }). One bad byte ends the line.
  start(onFrame) {
    this.started = true;
    this.socket.write(MAGIC);
    this.socket.on("data", (b) => {
      if (!this.waiting) this.heard = this.now(); // one that sends and takes nothing isn't there
      if (this.over) return;
      try { for (const f of this.frames.feed(b)) { if (this.over) return; onFrame(f); } } catch { this.close(); }
    });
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
    if (this.waiting > MOST) { this.close(); return false; }
    this.flush();
    if (this.waiting <= HIGH) return true;
    this.socket.pause();
    return false;
  }
  flush() {
    if (this.writing || !this.queue.length) return;
    let piece = this.queue[0];
    if (piece.length > PIECE) { this.queue[0] = piece.subarray(PIECE); piece = piece.subarray(0, PIECE); } else this.queue.shift();
    this.writing = true;
    let waited = false; // a piece that goes at once only went into a buffer: that says nothing about the phone
    this.socket.write(piece, (e) => {
      this.writing = false;
      if (e || this.over) return;
      this.waiting -= piece.length;
      if (waited) this.heard = this.now();
      if (this.waiting <= HIGH) this.socket.resume();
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
    this.socket.resume();
    setTimeout(() => this.close(), 2000).unref();
  }
  close() { this.over = true; this.socket.destroy(); this.gone(); }
  quiet() { return this.now() - this.heard > this.silence; }
}

// What a phone may ask, by name: (phone, args, line) => the answer. A later part of the package adds its own with add().
// `phone` is on the list, not removed, and everything is on: the worker checks that before each call.
export class Calls {
  constructor() { this.by = new Map(); }
  add(name, fn) { this.by.set(name, fn); return this; }
  names() { return [...this.by.keys()]; }
  async run(phone, { call, id, ...args }, line) {
    const fn = this.by.get(call);
    if (!fn) return line.say({ re: id, error: "unknown_call" });
    try { line.say({ re: id, ok: (await fn(phone, args, line)) ?? null }); }
    catch (e) { line.say({ re: id, error: e?.word ?? "failed" }); }
  }
}
