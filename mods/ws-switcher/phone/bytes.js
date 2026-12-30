// Whole files and pictures for a phone, on a line of their own: the call `bytes`. Its answer says what comes, and then frames
// of kind 34 follow, 32 KB each and an empty one at the end. Whole is only what has that empty one, so it's sent in one
// place alone: after the last look that says it's still the same file and the phone may still have it. Anything else ends with
// a word instead ({ re, error }), or with the line.
//
// Who has the bytes is told with from(). The next piece is read once the phone took the ones before, so a slow phone and a
// large file cost no memory. Closing the line stops it. One at a time: the line may ask for the next after the empty frame, or
// after a word that ended the one before.

import { no } from "./homes.js";

export const BYTES = 34;
const PIECE = 32 * 1024;
const WAITING = 64 * 1024; // with so much on its way to the phone nothing more is read
const LOOK = 10;           // ms until it's looked at again how much that is

const tick = (ms) => new Promise((r) => (ms ? setTimeout(r, ms) : setImmediate(r)));

export class Bytes {
  // gate: gate.js. kind: the kind of the gate that knows who may have it.
  constructor({ gate, kind = "from", log = () => {} }) {
    Object.assign(this, { gate, kind, log, by: new Map() });
    gate.add("bytes", kind, (phone, args, line, on) => this.ask(phone, args, line, on), (line, ok, _word, args, id) => this.answered(line, ok, args, id));
  }
  // of: "file", "chat", "screen" or "sound". await fn(args, on, phone) gives { head, read(at, most), check(), close() }: what the answer
  // says, with the size of what follows; the bytes from a place on; null or the word that ends it, asked before each piece;
  // and the end of it, called once however it went. A head without a size is an answer with nothing behind it: a state, a no.
  from(of, fn) {
    if (this.by.has(of) || typeof fn !== "function") throw new Error(`${of}: there already, or nothing that gives its bytes`);
    this.by.set(of, fn);
    return this;
  }

  async ask(phone, args, line, on) {
    if (line.bytes) throw no("busy");
    const fn = this.by.get(args.of === "chat" ? "chat" : args.what === "screen" ? "screen" : args.what === "whole" ? "file" : args.what === "sound" ? "sound" : "");
    if (!fn) throw no("failed", "bytes: nobody gives these");
    const mine = (line.bytes = { on, src: null, closed: false });
    try {
      const src = await fn(args, on, phone);
      if (typeof src.head?.size !== "number") { await src.close?.(); line.bytes = null; return src.head; }
      mine.src = src;
      line.onEnd(() => this.close(mine));
      return src.head;
    } catch (e) { line.bytes = null; throw e; }
  }
  close(mine) {
    if (mine.closed) return;
    mine.closed = true;
    Promise.resolve().then(() => mine.src.close?.()).catch((e) => this.log("bytes: closing:", String(e?.message ?? e)));
  }
  // The answer left, or didn't.
  answered(line, ok, args, id) {
    const mine = line.bytes;
    if (!mine?.src || mine.began) return; // a second one on this line: it was told so, and the first goes on
    mine.began = true;
    const over = () => { line.bytes = null; };
    if (!ok) { over(); return this.close(mine); }
    this.send(line, mine, args).finally(over).then((word) => { if (word && !line.over) line.say({ re: id, error: word }); }, (e) => {
      if (line.over) return; // the phone stopped it, which closes the file under what was still being asked
      this.log("bytes failed:", String(e?.stack ?? e).slice(0, 2000));
      line.say({ re: id, error: "failed" });
    }).finally(() => this.close(mine));
  }

  // Null: the phone may still have it, and it's still the same. Whether it may is asked once more at the very end: looking at
  // the file takes a moment, and it may be switched off in that.
  async check(line, mine, args) {
    const may = () => this.gate.allowed(this.gate.kinds.get(this.kind), args, mine.on);
    for (let n = 0; n < 5; n++) {
      const is = may();
      if (is === undefined) { await this.gate.settle(); continue; }
      const word = is === true ? await mine.src.check?.() : "not_there";
      if (word) return word;
      if (may() === true) return null;
    }
    return "not_there";
  }
  // Sends all of it. Gives the word that ended it before, or null.
  async send(line, mine, args) {
    const { size } = mine.src.head;
    for (let at = 0; ;) {
      for (let n = 0; line.waiting >= WAITING && !line.over; n++) await tick(n < 20 ? 0 : LOOK);
      if (line.over) return null;
      // Read first and looked at then, so a piece that was read while it changed doesn't leave.
      const b = at < size ? await mine.src.read(at, Math.min(PIECE, size - at)) : null;
      const word = await this.check(line, mine, args);
      if (word || line.over) return word;
      if (!b) { line.send(BYTES, Buffer.alloc(0)); return null; }
      if (!b.length) return "changed";
      line.send(BYTES, Buffer.isBuffer(b) ? b : Buffer.from(b.buffer, b.byteOffset, b.byteLength));
      at += b.length;
    }
  }
}
