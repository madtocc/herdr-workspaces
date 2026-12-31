// What a phone does with an automation, an always-on agent or a task: each press counts once or not at all, whatever ends in
// between, and the phone can ask what became of it. A press's number is one of the phone's one list (presses.js), which its
// settings and starts share. This is the thin layer all of these go through, and only it says how one ended:
//
//   act_did { ws, act }      what became of the press with that number, whichever of these it was
//
//   { is: "in", … }          done, once. With the call's own fields, as they are by now
//   { is: "no", why, … }     nothing was done, and nothing will be
//   { is: "running", step, since }
//   { is: "never" }          it never came, or was stopped before anything was done, and can't count any more
//   { is: "unsure", stands? } the part for phones ended at that very moment, and nothing on this Mac tells. stands: how the thing is now
//
// While its workspace is off it says `is` alone.
//
//   does.kind(what, { judge(entry), tells(entry), nows?(entry), stands?(entry), nevers?(entry), off?, over?(entry) })
//     judge: what this Mac's files say of one that was begun and has no end: { is: "in" | "no" | "never" | "unsure", why?, later?, step?, since? }; later:
//     it still goes on, at that step. At once, and without waiting. tells: the fields beside `in`, asked each time (may be a promise). off: which
//     switch in Settings, Features it needs. nows: what stands beside a `no` ({ now }), asked each time as tells is and never kept, for what may
//     have to stay on this Mac by the time it's asked again. over: its end is on the disk, so what it left can go.
//     stands: the fields beside `unsure`, nevers: those beside `never`, as nows.
//   does.once({ phone, ws, what, act, asked, wait }, async (run) => …)
//     asked: all that was asked with it, so the same number with other words is no number. What fn answers: { is: "in", … }, { is: "no",
//     why, … }, or null: judge() is to say. An error with a word of the gate's ends it before anything counts.
//     run.begin({ look, by })  puts it on the disk, right before the deed and with nothing waited for in between. It looks once more whether this phone
//                              may still do this here, and throws when it may not or when it can't be written: then nothing is done.
//     run.step(word)           how far it is, for what takes longer. run.entry: the press itself.
//   does.signed(run, { text, sig }, word, free?) → { p } or { why }: a message of actsigned.js that this phone signed for this very press.
//     free(p): whether this one counts without a signature too. One that's there has to be this phone's all the same.

import fs from "node:fs";
import * as A from "../actsigned.js";
import { verified, unbase64, LONGEST } from "../signfacts.js";
import { keyOf } from "./book.js";
import { redact } from "../alwaysfacts.js";
import { no as stop } from "./homes.js";

const FOR = 300000, AHEAD = 60000;       // how old a message may be, and how far ahead of this Mac's clock
const TEXT = Math.ceil(LONGEST / 3) * 4; // the longest it may be, in base64
const WAIT = 10000;                      // ms until the phone hears that it goes on
const ACT = /^[0-9a-f]{16}$/;
const no = (why, more) => ({ is: "no", why, ...more });
const later = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };

// What Settings lists of a press holds no address and nothing that looks like a key, whoever put one into a task's title or a name.
// A picture's name for sharp screens (logo, @2x and .png) is none.
const ADDRESS = /\b(?:https?:\/\/|www\.)\S+|[^\s@<>]+@(?!\dx\.(?:png|jpe?g|gif|webp|avif)\b)[^\s@<>]+\.[^\s@<>]+/g;
export const masked = (text) => redact(text).replace(ADDRESS, "•••"); // before it's cut: half of one isn't found any more
const plain = (look) => ({ ...look, ...Object.fromEntries(["on", "item"].filter((k) => typeof look[k] === "string").map((k) => [k, masked(look[k])])) });

export class Does {
  // presses: setting.js's. book: book.js. dir: ~/.herdr/phone. refuses(phone id): why it may not come in, or null. used(number): whether a
  // check of an account had it.
  constructor({ gate, presses, book, dir, refuses, used = () => false, now = Date.now, log = () => {} }) {
    Object.assign(this, { gate, presses, book, dir, refuses, used, now, log, kinds: new Map() });
    gate.add("act_did", "none", (phone, a) => this.did(phone, a));
  }
  kind(what, its) {
    if (this.kinds.has(what)) throw new Error(`${what}: there already`);
    this.kinds.set(what, its);
    this.presses.judge(what, (x) => its.judge(x));
    return this;
  }
  on(ws) { return this.gate.look().on.some((d) => d.id === ws); }

  // phone: its record. ws: the workspace's id.
  async once({ phone, ws, what, act, asked, wait = WAIT }, fn) {
    if (!this.kinds.has(what)) throw new Error(`${what}: no such press`);
    if (typeof act !== "string" || this.used(act)) return no("number");
    const id = { act, phone: phone.id, ws, what }, done = this.presses.once(id, [what, asked ?? null], (x) => this.run(x, phone, fn));
    // One that takes longer goes on. Its end is tidied up whether anybody waits for it or not.
    const end = done.then((r) => { this.over(this.presses.of(id)); return r; });
    end.catch(() => {});
    const r = await later(end, wait, null), x = this.presses.of(id);
    return r?.is === "no" && (!x || r.why === "number" || r.why === "write") ? r : this.says(x);
  }
  async run(x, phone, fn) {
    const key = keyOf(this.book, phone.id);
    x.how = { step: "waits", since: this.now() };
    const run = {
      entry: x, phone, key,
      step: (word) => { x.how.step = word; },
      begin: ({ look, by }) => {
        this.still(x, key);
        this.presses.begin(x, { was: null, to: x.sum, by, look: plain(look) });
      },
    };
    const { is, why, ...more } = (await fn(run)) ?? {};
    x.more = more;
    return is === "in" ? { is } : is === "no" ? no(why) : null;
  }
  // Right before the deed. Whoever may not do it any more hears what somebody hears who never could.
  still(x, key) {
    if (!this.on(x.ws) || this.refuses(x.phone) || keyOf(this.book, x.phone) !== key) throw stop("not_there");
  }
  over(x) { if (x && !x.tidied && !x.unkept && ["in", "no", "void"].includes(x.state)) try { x.tidied = true; this.kinds.get(x.what)?.over?.(x); } catch (e) { this.log("what a press left:", e?.code ?? e?.name); } }

  // As the phone hears it.
  async says(x, twice = false) {
    const running = (at) => ({ is: "running", step: x.how?.step ?? at?.step ?? "begins", since: x.how?.since ?? at?.since ?? x.at });
    if (!x.going && x.state === "begun") { this.presses.settle(x); this.over(x); }
    let r;
    if (x.going) r = running();
    else if (x.state === "begun") {
      const kind = this.kinds.get(x.what), said = kind.judge(x);
      if (!twice && ["in", "no", "never"].includes(said?.is) && !said.later) return this.says(x, true); // it ended since it was settled above
      r = said?.later ? running(said) : { is: "unsure", ...(await kind.stands?.(x)) };
    }
    else if (x.state === "in") r = { is: "in", ...x.more, ...(await this.kinds.get(x.what).tells?.(x)) };
    // What it was refused with isn't written down: after a new start of this program it's to be asked again.
    else if (x.state === "no") { const { off, nows } = this.kinds.get(x.what); r = no(x.why, { ...(x.more ?? (x.why === "changed" ? { now: null } : x.why === "off" && off ? { off } : {})), ...(await nows?.(x)) }); }
    else r = { is: "never", ...(await this.kinds.get(x.what)?.nevers?.(x)) };
    return this.on(x.ws) ? r : { is: r.is };
  }
  async did(phone, { ws, act }) {
    if (!ACT.test(act) || typeof ws !== "string" || !ws || ws.length > 200 || this.used(act)) return { is: "never" };
    if (!this.presses.known()) return { is: "unsure" };
    const id = { act, phone: phone.id, ws }, had = this.presses.of(id);
    if (!had) { this.presses.burn(id); return { is: "never" }; } // what is still on its way can't count later
    // Another workspace's, or a setting or a start: none of these can have that number.
    return had.ws === ws && this.kinds.has(had.what) ? this.says(had) : { is: "never" };
  }

  // --- what's signed ---

  mac() { try { return fs.readFileSync(`${this.dir}/hostkey`, "utf8").trim().split(/\s+/)[1] ?? null; } catch { return null; } }
  signed({ entry: x, phone, key }, { text, sig }, word, free = () => false) {
    if (text === undefined && sig === undefined) return { why: "signature" };
    const bytes = typeof text === "string" && text.length <= TEXT ? unbase64(text) : null, p = bytes && A.partsOf(bytes);
    if (!p) return { why: bytes && A.otherVersion(bytes) ? "version" : "text" };
    if (p.do !== word || p.ws !== x.ws || p.n !== x.act) return { why: "text" };
    if (p.phone !== phone.id || !key) return { why: "phone" }; // a phone hands over its own alone
    if (this.mac() !== p.mac) return { why: "mac" };
    if (!((sig === undefined || sig === null) && free(p)) && (typeof sig !== "string" || !verified(bytes, unbase64(sig), key))) return { why: "signature" };
    const age = this.now() - p.at;
    return age > FOR || age < -AHEAD ? { why: "clock" } : { p };
  }
}
