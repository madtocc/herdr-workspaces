// The one way a phone's text gets into a file of the person's: a workspace's texts (dotexts.js) and a file out of Files
// (filesave.js). Whole or not at all, only over what the phone was shown, and what stood there is kept first (before.js).
//
// Two phones come one after the other (texts.lock). The Mac's own editors and the agents know no such lock: against them the
// file is compared once more right before the new one takes its place (put.js).

import fs from "node:fs";
import crypto from "node:crypto";
import { put, hold } from "./put.js";

const READ_MOST = 8 << 20; // a longer file was never one of these
const no = (why) => ({ is: "no", why });
export const bytesOf = (text) => (text === null ? null : Buffer.from(text, "utf8"));
export const printOf = (bytes) => (bytes === null ? null : crypto.createHash("sha256").update(bytes).digest("hex"));
// Thrown in the middle of one: nothing is written, and this is why.
export class Stop extends Error { constructor(word) { super(word); this.why = word; } }

export class TextPut {
  // dir: ~/.herdr/phone. before: the one Before there is. waits: how often to look for the lock, for a test.
  constructor({ dir, homes, before, log = () => {}, waits }) { Object.assign(this, { homes, before, log, waits, lock: `${dir}/texts.lock` }); }

  // entry: { act, file, which, ws, by } for before.js. within(): waited for once the lock is held. next(raw): the file's new text,
  // { gone: true } or { no: why }; raw is what's in it, its mark and line ends too, null for no file. stands(): why it isn't the file
  // that was looked at any more, or null. still(): why this phone may not, or null. Both are asked right before the write, with
  // nothing waited for. begin({ next, was, to }): the bytes, and the sums of the old and the new ones. exact: as in put.js.
  // Answers { is: "in", text, kept }, kept false: it said that already. Or { is: "no", why }.
  async put(file, { entry, within, next, stands, still, begin, exact = false }) {
    const held = await hold(this.lock, { waits: this.waits }), stops = (why) => { if (why) throw new Stop(why); };
    if (typeof held === "string") return no(held);
    let kept = false, r = null;
    try {
      await within?.();
      r = await put(file, (raw) => { const why = stands(); return why ? { no: why } : next(raw); }, {
        exact,
        begin: (was, to) => {
          const old = bytesOf(was), now = bytesOf(to);
          this.keep({ ...entry, was: old, to: now });
          kept = true;
          begin({ next: now, was: printOf(old), to: printOf(now) });
          stops(stands()); // the hidden file for the new text is made beside it next
        },
        last: () => stops(stands() ?? still() ?? (held.still() ? null : "busy")), // a Mac that slept may have lost the lock
      });
    } catch (e) { if (!(e instanceof Stop)) throw e; r = no(e.why); }
    finally { if (kept && r?.is !== "in") this.drop(entry.act); held.free(); }
    return r.is === "in" ? { ...r, kept } : r;
  }

  // --- the text from before ---

  keep(what) {
    try { this.before.keep(what); }
    catch (e) { if (e?.held) throw new Stop("busy"); if (e?.syscall) throw new Stop("write"); throw e; }
  }
  // Its change wasn't written: left there, it would hide the one before it. When it can't go now, tidy() finds it.
  drop(act) { try { this.before.drop(act); } catch (e) { this.log("a text from before that wasn't needed:", e?.code ?? e?.name); } }

  // --- after a stop ---

  // What became of one that was begun and never ended: "in", "never", "unsure" (something else stands there since), or "later"
  // while it can't be looked at. by: { was, to } as begin() had them. where(): its file, or null while that can't be said.
  async judge({ act, by }, where) {
    const held = await hold(this.lock, { waits: this.waits });
    if (typeof held === "string") return "later";
    try {
      const at = where();
      if (at === null) return "later";
      const now = printOf(readOr(at));
      if (now === by.to) return "in";
      if (now !== by.was) return "unsure";
      this.drop(act);
      return "never";
    } catch (e) { this.log("a text that was begun:", e?.code ?? e?.name); return "later"; }
    finally { held.free(); }
  }
  // At the start, once all that were begun are judged. A text that was kept, and then the program ended before the change was
  // begun: nobody asks for that one, and it would hide the entry before it. counted(act): whether that change was begun or is in.
  async tidy(counted) {
    const held = await hold(this.lock, { waits: this.waits });
    if (typeof held === "string") return;
    try {
      const seen = new Set();
      for (const e of this.before.look().reverse()) {
        if (seen.has(e.file)) continue; // only the newest of a file, and the next one once that has gone
        const r = counted(e.act) ? null : await this.homes.bytes(e.file, (at) => at === e.file, READ_MOST).catch((x) => (x.word === "not_there" && !isThere(e.file) ? { bytes: null } : null));
        if (r && printOf(r.bytes) === e.was) this.drop(e.act); else seen.add(e.file);
      }
    } finally { held.free(); }
  }
}
const isThere = (f) => { try { fs.lstatSync(f); return true; } catch { return false; } };
const readOr = (f) => { try { return fs.readFileSync(f); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
