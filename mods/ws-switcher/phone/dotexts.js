// What a phone changes in a workspace's texts: its instructions, brief or PR rules saved whole, a rule added to the
// instructions or to the Herdr guide, and Put it back. The file is written whole or not at all, only while the text the phone
// was shown still stands there, and what stood there is kept first (before.js).
//
// Two phones come one after the other (texts.lock). The Mac's own editors and the agents know no such lock: against them the
// file is compared once more right before the new one takes its place (put.js).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { instructionsStarter } from "../rulesfacts.js";
import { put, hold } from "./put.js";
import { textFile } from "./setfacts.js";
import { opened, dress, sumOf, WHOLE_MOST } from "./texts.js";
import { putRule, ruleOk } from "./ruleput.js";

export const DOES = ["instructions", "brief", "pr", "rule", "back"];
const TEXTS = ["instructions", "brief", "pr"];
const TRIES = 3;
const READ_MOST = 8 << 20; // a longer file isn't read: it's too long for each of these
const SLOW = 2000;         // ms a file may take to open. Then macOS is asking the person, or a share doesn't answer

const no = (why) => ({ is: "no", why });
const bytesOf = (text) => (text === null ? null : Buffer.from(text, "utf8"));
const printOf = (bytes) => (bytes === null ? null : crypto.createHash("sha256").update(bytes).digest("hex"));
class Stop extends Error { constructor(word) { super(word); this.why = word; } }

export class DoTexts {
  // dir: ~/.herdr/phone. before: the one Before there is. waits: how often to look for the lock, for a test.
  constructor({ dir, gate, homes, before, log = () => {}, waits }) { Object.assign(this, { DOES, gate, homes, before, log, waits, lock: `${dir}/texts.lock` }); }

  // parts: changefacts.js. ctx: { with, still(), begin(was, to, more) }. Answers { is: "in", now, same? }, now: the sum of the
  // text that was written, null when the file went, or { is: "no", why }.
  async act(ws, parts, ctx) {
    for (let i = 0; i < TRIES; i++) {
      await this.settle();
      if (parts.do === "back" && parts.for !== "all") await this.looks(ws.id); // which() asks for all three
      const r = await this.once(ws, parts, ctx);
      if (r.why !== "unread") return r;
    }
    return no("busy");
  }
  // Whose a file is can be said only once every workspace's folders are read, also after one of them got other folders.
  settle() { return this.homes.settle(() => this.gate.look().all); }
  async looks(id) {
    for (const w of TEXTS) {
      const def = this.gate.look().on.find((d) => d.id === id), f = def && textFile(def, w, this), at = f && await this.homes.real(f.file);
      if (at) await f.look(at);
    }
  }
  async once(ws, parts, ctx) {
    const which = this.which(ws.id, parts);
    if (!which) return no(ctx.still() ?? "gone");
    const shut = await this.opens(ws.id, which), first = shut ?? this.find(ws.id, which);
    if (typeof first === "string") return no(ctx.still() ?? first);
    // The file that the settings name now, and where it leads: still the one that was looked at.
    const stands = () => { const f = this.find(ws.id, which); return typeof f === "string" ? f : f.file !== first.file || f.at !== first.at ? "changed" : null; };
    let kept = false, r = null;
    try {
      r = await put(first.file, (raw) => {
        const why = stands();
        return why ? { no: why } : this.next(parts, raw, first, ctx);
      }, {
        lock: this.lock, waits: this.waits,
        begin: (was, to) => {
          const old = bytesOf(was), next = bytesOf(to);
          this.keep({ act: parts.n, file: first.at, which, ws: ws.id, by: parts.do === "rule" || parts.do === "back" ? parts.do : "save", was: old, to: next });
          kept = true;
          ctx.begin(parts.was, opened(next).sum, { by: { which, was: printOf(old), to: printOf(next) }, ...(parts.do === "back" ? { look: { how: which } } : {}) });
        },
        last: () => { const why = stands() ?? ctx.still(); if (why) throw new Stop(why); },
      });
    } catch (e) { if (!(e instanceof Stop)) throw e; r = no(e.why); }
    finally { if (kept && r?.is !== "in") this.drop(parts.n); }
    if (r.is === "in") return { is: "in", now: opened(bytesOf(r.text)).sum, ...(kept ? {} : { same: true }) };
    if (r.why === "unsafe") return no(parts.do === "back" ? "changed" : "not_text"); // it isn't UTF-8, so next() was never asked
    return no(r.why);
  }

  // The file's new text, { gone: true } or { no: why }. raw: what's in the file, its mark and line ends too, null for no file.
  next(parts, raw, { at, def }, ctx) {
    const old = bytesOf(raw), o = opened(old), refuse = (why) => ({ no: why });
    if (TEXTS.includes(parts.do) && o.edit !== true) return refuse(o.edit);
    if (parts.do === "rule" && o.state !== "none" && o.sum === null) return refuse(o.edit); // not text, or over 1 MB
    if ((o.state === "none" ? "-" : o.sum) !== parts.was) return refuse("changed");
    const why = ctx.still();
    if (why) return refuse(why);
    if (parts.do === "back") {
      if (this.before.of(at, old)?.act !== parts.to) return refuse("gone");
      const was = this.before.take(parts.to, at);
      return !was ? refuse("gone") : was.bytes === null ? { gone: true } : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(was.bytes);
    }
    if (parts.do === "rule") {
      const odd = ruleOk(parts.to);
      if (odd) return refuse(odd);
      const text = putRule(raw ?? (parts.for === "all" ? guideStarter() : instructionsStarter(def.name)), parts.to);
      return Buffer.byteLength(text) > WHOLE_MOST ? refuse("long") : text; // it couldn't be summed up any more, nor put back
    }
    if (typeof ctx.with !== "string" || sumOf(ctx.with) !== parts.to) return refuse("text");
    return dress(old, ctx.with)?.toString("utf8") ?? refuse("text");
  }

  // --- its file ---

  // Which text it's about. Of a Put it back: the one that the entry is of, while the settings still name that file. Or null.
  which(id, parts) {
    if (parts.for === "all") return "guide";
    if (parts.do !== "back") return parts.do === "rule" ? "instructions" : parts.do;
    const e = this.before.look().find((x) => x.act === parts.to);
    return (e && [e.which, ...TEXTS].find((w) => TEXTS.includes(w) && this.find(id, w).at === e.file)) ?? null;
  }
  // The file as the settings name it now: { def, file, at }, at: where it really is or would be. Or why it can't be had.
  find(id, which) {
    const def = this.gate.look().on.find((d) => d.id === id), f = def && textFile(def, which, this);
    if (!def) return "not_there";
    if (!f) return def.error ? "broken" : "elsewhere";
    let at;
    try { at = fs.realpathSync.native(f.file); }
    catch (e) {
      if (e.code !== "ENOENT" || isThere(f.file)) return "elsewhere"; // a link to nowhere
      try { at = path.join(fs.realpathSync.native(path.dirname(f.file)), path.basename(f.file)); } catch { return "write"; } // no folder is made for it
    }
    const may = f.may(at);
    if (!may) return may === false && this.homes.known(this.gate.look().all) ? "elsewhere" : "unread";
    const st = fs.statSync(at, { throwIfNoEntry: false });
    if (st && !st.isFile()) return "not_text";
    return st?.size > READ_MOST ? "long" : { def, file: f.file, at };
  }
  // Whether it opens, without holding up the others: null, or why not. After that it's read at once. One that's slow is busy:
  // a moment later it may open.
  async opens(id, which) {
    const def = this.gate.look().on.find((d) => d.id === id), f = def && textFile(def, which, this);
    if (!f) return null; // find() says why
    const at = await this.homes.real(f.file);
    if (at === null) return "busy";
    await f.look(at);
    if (!f.may(at)) return null;
    let t;
    const said = this.homes.bytes(f.file, f.may, 1, true).then(() => null, (e) => ({ failed: "busy", unreadable: "not_text" })[e.word] ?? null);
    return Promise.race([said, new Promise((done) => { t = setTimeout(done, SLOW, "busy"); })]).finally(() => clearTimeout(t));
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
  // while it can't be looked at. entry: { act, ws, by }, by as begin() had it.
  async judge({ act, ws, by }) {
    await this.settle();
    if (!by?.which || await this.opens(ws, by.which)) return "later";
    const held = await hold(this.lock, { waits: this.waits });
    if (typeof held === "string") return "later";
    try {
      const f = this.find(ws, by.which);
      if (typeof f === "string") return "later";
      const now = printOf(readOr(f.at));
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
// What the Mac starts the guide with. Without it there's no guide to add to: a rule alone would take its place for good.
const guideStarter = () => { try { return fs.readFileSync(new URL("../guide.md", import.meta.url), "utf8"); } catch { throw new Stop("write"); } };
