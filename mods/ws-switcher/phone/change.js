// The door for what a phone may change only with its key: a workspace's texts, a rule, which folders are its projects, the
// choices under Specs, Put it back, and the phone's own switch "Ask for Face ID". And what it reads for that.
//
//   settings_change { ws, text, with?, sig? }                 the change as changefacts.js writes it, in base64
//   settings_text { ws, which }                               instructions, brief or pr, whole
//   settings_try { ws, what, for, text? | rule? }             what agents would get of a draft
//
// Everything a message says is compared with what's true here: its phone, its workspace, this Mac. It counts signed by that
// phone's key, or without a signature while that phone's switch is off, for five minutes, and each number once (presses.js,
// one list with settings_set). What's refused before its number is looked up isn't written down. Then one small file for
// each area compares `was` with what stands there, under its lock, asks still() once more, begins and writes: dotexts.js,
// doprojects.js, dospecs.js.
//
// The Herdr guide is the person's word to every agent, in all workspaces. Of its text nothing goes out here: only its sum.
//
// ~/.herdr/phone/sets.jsonl keeps the message and its signature with each number, a rule's sentence in it too, for 30 days.
// Nothing of it goes into worker.log or to the page Phone.

import fs from "node:fs";
import * as S from "../signfacts.js";
import { partsOf, otherVersion, sentenceOk } from "../changefacts.js";
import { instructionsStarter, briefStarter } from "../rulesfacts.js";
import { PR_STARTER_WS } from "../prdrafter.js";
import { no as stop } from "./homes.js";
import { onList } from "./book.js";
import { opened, dress, part, sumOf, EDIT_MOST } from "./texts.js";
import { gets, getsRule } from "./told.js";
import { putRule } from "./ruleput.js";
import { faceOf, setFace } from "./face.js";
import { textFile, projectsOf, projectsRead } from "./setfacts.js";
import { sweep } from "./put.js";

const FOR = 300000, AHEAD = 60000;        // how old a message may be, and how far ahead of this Mac's clock
const TEXT = Math.ceil(S.LONGEST / 3) * 4; // the longest it may be, in base64
const SENT = 64 * 1024;                    // of a text that's too long to edit, a phone gets so much
const MOST = 8 << 20;                      // a longer file isn't read whole
const WAIT = 15000, ASKED = 2000;          // how long a phone waits for a change, and for what became of one
const AGAIN = 60000, TRIES = 5;            // one that was begun and never ended is judged again so often
const DAY = 24 * 3600000;
const WHICH = ["instructions", "brief", "pr"];
const SPECS = ["specs", "keep", "accept", "style"];
// What a rule for all goes into while there's no guide yet. Read here, so that a copy without it doesn't pass its test.
const GUIDE = fs.readFileSync(new URL("../guide.md", import.meta.url), "utf8");

const no = (why, more) => ({ is: "no", why, ...more });
const word = (off) => (off ? "off" : "on");
const later = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };

export class Changes {
  // reads: reads.js. book: book.js. sets: setting.js, whose list of presses this one shares. before: before.js. areas: those
  // that write, each { DOES, act(ws, parts, ctx), judge(entry), tidy? }. used(number): whether a check of an account had it.
  constructor({ reads, dir, book, refuses, sets, before, areas, used = () => false, now = Date.now, log = () => {}, wait = WAIT }) {
    const { gate, homes, settings } = reads;
    Object.assign(this, { gate, homes, settings, dir, book, refuses, sets, presses: sets.presses, before, used, now, log, wait, areas: new Map(), turns: new Map(), words: new WeakMap(), tried: new Map(), tidied: 0, from: { gate, homes } });
    for (const a of areas) for (const d of a.DOES) this.areas.set(d, a);
    settings.back = (def, which, sum) => this.back(def, which, sum);
    settings.face = (phone) => faceOf(book, phone.id);
    this.presses.judge("change", (x) => { const is = this.words.get(x) ?? "later"; return is === "later" ? { is: "unsure", later: true } : { is }; });
    // Turning the switch on again needs no signature: it only ever asks for more.
    sets.add("face", (x, was, to) => this.faceOn(x, was, to), (x) => { const now = faceOf(book, x.phone); return { is: now === true ? "in" : now === false ? "never" : "unsure", now: now ?? undefined }; });
    gate.add("settings_change", "one", (phone, a, line, [ws]) => this.change(phone, a, ws, line))
      .add("settings_text", "one", (_p, a, _l, [ws]) => this.text(ws, a.which))
      .add("settings_try", "one", (_p, a, _l, [ws]) => this.try(ws, a));
  }

  // --- a change ---

  async change(phone, { text, with: typed, sig }, ws, line) {
    const bytes = typeof text === "string" && text.length <= TEXT ? S.unbase64(text) : null, p = bytes && partsOf(bytes);
    if (!p) return no(bytes && otherVersion(bytes) ? "version" : "text");
    const bad = this.typed(p, typed ?? null);
    if (bad) return no(bad);
    if (p.phone !== phone.id) return no("phone"); // a phone hands over its own changes only
    if (p.ws !== ws.id) return no("text");
    if (this.mac() !== p.mac) return no("mac");
    // Only nothing at all is no signature: whatever else came has to be this phone's, also while its switch is off.
    const unsigned = sig === undefined || sig === null;
    // And without one it has to come in through sshd, which says from where (worker.js). A program on this Mac can start
    // ~/.herdr/phone/line by itself and speak as the phone. One that lies about the address isn't stopped by this.
    const came = Boolean(line?.from) && line.from !== "?";
    if (unsigned && (p.do === "face" || !came || faceOf(this.book, phone.id) !== false)) return no("signature");
    const key = this.keyOf(phone.id);
    if (!key) return no("phone");
    if (!unsigned && !S.verified(bytes, S.unbase64(sig), key)) return no("signature");
    if (this.used(p.n)) return no("number");
    if (!this.presses.known()) throw stop("failed", "the presses can't be read");
    const id = { act: p.n, phone: phone.id, ws: ws.id, what: "change" };
    await this.judged(id);
    const done = this.presses.once(id, ["change", text], (x) => this.make(x, p, { text, sig: unsigned ? null : sig }, typed ?? null, key));
    done.then((r) => { if (r.is === "no") this.log(`${phone.id}: a change didn't count: ${r.why}`); }, () => {});
    // One that takes longer goes on: the phone asks with its number.
    return this.valued(id, await later(done, this.wait, { is: "unsure" }));
  }
  // Why the text that came beside a message can't be the one it was signed for, or null.
  typed(p, typed) {
    if (!WHICH.includes(p.do)) return typed === null ? null : "text";
    if (typeof typed !== "string" || !typed.isWellFormed()) return "text";
    if (Buffer.byteLength(typed) > EDIT_MOST) return "long";
    // A mark or a CR LF that was typed is for dress() to refuse (texts.js): it knows whether the file had one already.
    return typed.includes("\0") || sumOf(typed) !== p.to ? "text" : null;
  }
  mac() { try { return fs.readFileSync(`${this.dir}/hostkey`, "utf8").trim().split(/\s+/)[1] ?? null; } catch { return null; } }
  // The key a phone signs with, while it's on the list.
  keyOf(id) {
    let p;
    try { p = this.book.phones().find((x) => x.id === id); } catch { throw stop("failed", "the list of phones can't be read"); }
    return p && onList(p) ? p.signKey : null;
  }

  // Under its number: from here on whatever becomes of it is kept.
  async make(x, p, message, typed, key) {
    const age = this.now() - p.at, unsigned = message.sig === null, all = p.for === "all";
    if (age > FOR || age < -AHEAD) return no("clock");
    const d = this.sets.on(x.ws);
    if (!d) throw stop("not_there");
    if (d.scratch && (p.do === "pr" || p.do === "project" || SPECS.includes(p.do))) return no("scratch");
    if (d.error && !(all && !SPECS.includes(p.do))) return no("broken");
    const ctx = {
      with: typed, message,
      still: () => this.still(x, key, unsigned) ?? (this.now() - p.at > FOR ? "clock" : null), // the Mac may have slept in the middle
      begin: (was, to, more = {}) => this.presses.begin(x, { was, to, by: { ...more.by, ...message }, look: { ...this.told(p), ...more.look, ...(unsigned && { face: false }) } }),
    };
    const area = this.areas.get(p.do), r = p.do === "face" ? this.faceOff(x, ctx) : await this.turn(area, () => area.act(d, p, ctx));
    // The person's own doing in the middle of it, which no phone is told: as for one that comes only now.
    if (r.why === "not_there") throw stop("not_there");
    if (r.why === "stopped") throw stop("failed", "the phones are shut out");
    if (r.is === "in" && !r.same) for (const w of all ? this.gate.look().on : [d]) this.settings.touched(w);
    return r;
  }
  // Those of one area one after another: two that wait for the same lock would only be in each other's way.
  turn(area, fn) {
    const mine = (this.turns.get(area) ?? Promise.resolve()).then(fn);
    this.turns.set(area, mine.then(() => {}, () => {}));
    return mine;
  }
  // Right before the write, and under its lock: whether the same phone may still change this, by the same key or without one.
  // null, or why not. Never throws.
  still(x, key, unsigned) {
    if (!this.sets.on(x.ws)) return "not_there";
    const shut = this.refuses(x.phone);
    if (shut) return shut === "removed" ? "phone" : "stopped";
    try { if (this.keyOf(x.phone) !== key) return "phone"; } catch { return unsigned ? "signature" : "stopped"; }
    return unsigned && faceOf(this.book, x.phone) !== false ? "signature" : null;
  }
  // What the page Phone may say of it: what was changed, and for a choice what to. Never a text, a rule or a typed name.
  told(p) {
    const choice = SPECS.includes(p.do) || p.do === "face";
    return { on: p.do, ...(choice && { how: p.to.split(" ")[0] }), ...(p.for === "all" && { for: "all" }) };
  }

  // --- the switch for Face ID ---

  faceOff(x, ctx) {
    const why = ctx.still(), now = faceOf(this.book, x.phone);
    if (why) return no(why);
    if (now === false) return no("changed", { now: "off" });
    ctx.begin("on", "off");
    const r = setFace(this.book, x.phone, true, false);
    return r.is === "in" ? { is: "in", now: "off" } : no(r.why, r.now === undefined ? {} : { now: word(r.now === false) });
  }
  faceOn(x, was, to) {
    if (to === false) return no("signature");
    if (to !== true || (typeof was !== "boolean" && was !== null)) return no("text");
    const now = faceOf(this.book, x.phone);
    if ((now === false) !== (was === false)) return no("changed", { now });
    if (now === true) return { is: "in", now, same: true };
    this.sets.may(x);
    this.presses.begin(x, { was, to, look: { on: "face", how: "on", for: "all" } });
    const r = setFace(this.book, x.phone, was, true);
    if (r.why === "phone") throw stop("removed", "the phone may not come in any more");
    return r;
  }

  // --- what became of one ---

  // settings_did. It burns a number it doesn't know, so whoever else has presses is asked first.
  async did(phone, { act }, ws) {
    const id = { act, phone: phone.id, ws: ws.id }, mine = this.presses.of(id)?.what === "change";
    const r = (async () => { await this.judged(id); return this.valued(id, await this.sets.did(phone, { act }, ws)); })();
    r.catch(() => {});
    return mine ? later(r, ASKED, { is: "running" }) : r;
  }
  // One that was begun and never ended is judged by its area, which may take a command, before the list is asked.
  async judged(id) {
    const x = this.presses.of(id);
    if (x?.what !== "change" || x.state !== "begun" || x.going) return;
    try { this.words.set(x, await this.judge(x)); } catch (e) { this.log("a change that was begun:", e?.word ?? e?.code ?? e?.name); }
  }
  async judge(x) {
    const p = this.partsIn(x);
    if (!p) return "unsure";
    if (p.do === "face") { const now = faceOf(this.book, x.phone); return now === false ? "in" : now === true ? "never" : "later"; }
    if (p.do === "project") await projectsRead(x.ws, this.from);
    const { act, phone, ws, at, by } = x;
    return this.areas.get(p.do).judge({ act, phone, ws, at, parts: p, by });
  }
  partsIn(x) { const b = S.unbase64(x.by?.text); return b && partsOf(b); }
  // Its value, where the program was started again since: what stands there now.
  async valued(id, r) {
    if (r.is !== "in" || r.now !== undefined) return r;
    const x = this.presses.of(id), p = x?.what === "change" ? this.partsIn(x) : null;
    if (p) try { x.now = await this.nowOf(p, x); } catch (e) { this.log("a change that counted:", e?.word ?? e?.code ?? e?.name); }
    return { ...r, now: x?.now };
  }
  async nowOf(p, x) {
    if (p.do === "face") return word(faceOf(this.book, x.phone) === false);
    const which = this.whichOf(p, x), d = this.sets.on(x.ws);
    if (which) { const f = await this.raw(d, which); return f.bytes ? opened(f.bytes).sum : null; }
    if (p.do === "project") { await projectsRead(x.ws, this.from); return projectsOf(d, this.from)?.sum; }
    const s = await this.settings.specs(d, this.gate.look());
    if (typeof s?.on !== "boolean") return undefined;
    if (p.do === "specs") return s.on ? "on" : "off";
    if (p.do !== "style") return s[p.do];
    const { v, from, every } = s.style;
    return p.for === "all" ? `every ${every}${from === "own" ? ` own ${v}` : ""}` : from && `${from} ${v}`;
  }
  // The text a change was of, or null.
  whichOf(p, x) {
    if (WHICH.includes(p.do)) return p.do;
    if (p.do === "rule") return p.for === "all" ? "guide" : "instructions";
    return p.do === "back" ? x.look?.how ?? null : null;
  }

  // At the worker's start, before a phone can come in and before the list of presses is opened: what was half done.
  async start() {
    const open = this.open();
    for (const x of open) {
      const p = this.partsIn(x), which = p && this.whichOf(p, x), d = this.sets.on(x.ws);
      const f = which && (which === "guide" || d) ? textFile(d, which, this.from) : null;
      if (f) sweep(f.file);
      if (p?.do === "project" && d) sweep(`${d.dir}/workspace.jsonc`);
    }
    // Then what an area kept for a change that was never begun.
    const began = (act) => [...this.presses.known().values()].some((x) => x.act === act && ["begun", "in"].includes(x.state));
    const all = Promise.all(open.map((x) => this.finish(x))).then(async () => { if (this.presses.known()) for (const a of new Set(this.areas.values())) await a.tidy?.(began); })
      .catch((e) => this.log("what was half done:", e?.word ?? e?.code ?? e?.name));
    await later(all, 5000);
    this.tidy();
    this.elsewhere();
  }
  // What herdr-ws-spec change wrote and this program never handed over: another one here can, while a phone's switch is off.
  // The page Phone hears of it now, as of an answer to a spec (did.js).
  elsewhere() {
    let text;
    try { text = fs.readFileSync(`${this.dir}/changed.jsonl`, "utf8"); } catch (e) { if (e.code !== "ENOENT") this.log("the changes under Specs can't be read:", e.code ?? e.name); return; }
    const by = new Map();
    for (const l of text.split("\n")) try { const o = JSON.parse(l); by.set(o.n, { ...by.get(o.n), ...o }); } catch {} // half a line, from a power cut
    for (const r of by.values()) {
      if (!["in", "begun", "unsure"].includes(r.state) || r.same || !(this.now() - r.at < 30 * DAY)) continue;
      const p = typeof r.text === "string" && partsOf(S.unbase64(r.text) ?? Buffer.alloc(0)), id = { act: r.n, phone: r.phone, ws: r.ws };
      const had = this.presses.of(id), mine = had?.by?.text === r.text && ["in", "begun"].includes(had.state); // its number may have been another change here
      if (p && !mine) this.presses.note({ ...id, at: r.at, look: { ...this.told(p), ...(r.sig === null && { face: false }) } }, r.state !== "in");
    }
  }
  open() { return [...this.presses.known()?.values() ?? []].filter((x) => x.what === "change" && x.state === "begun" && !x.going); }
  async finish(x) {
    this.tried.set(x, { n: (this.tried.get(x)?.n ?? 0) + 1, at: this.now() });
    await this.judged(x);
    if (!x.going) this.presses.settle(x);
    if (x.state !== "begun") this.tried.delete(x);
    else if (this.tried.get(x)?.n >= TRIES) this.presses.note(x, true); // it isn't asked again
  }
  // Every few seconds: one whose command was still at it is asked about again, and once a day old texts and old presses go.
  look() {
    for (const x of this.open()) {
      const t = this.tried.get(x) ?? { n: 0, at: this.now() };
      this.tried.set(x, t);
      if (t.n < TRIES && Math.abs(this.now() - t.at) >= AGAIN) this.finish(x);
    }
    if (Math.abs(this.now() - this.tidied) >= DAY) { this.tidy(); this.elsewhere(); }
  }
  tidy() {
    this.tidied = this.now();
    try { this.before.tidy(); } catch (e) { this.log("the texts from before:", e?.code ?? e?.name); }
    try { this.presses.tidy(); } catch (e) { this.log("the old presses:", e?.code ?? e?.name); }
  }

  // --- the texts ---

  // A text's file as it is: { is: "there", real, bytes, at, size }, "none", "elsewhere" (one a phone may not have), "huge"
  // (only its start is read) or "unreadable". Which one it is never says more than settings.js does.
  async raw(def, which) {
    await this.homes.settle(() => this.gate.look().all); // whose a file is can't be said before
    const f = textFile(def, which, this.from);
    const at = f && await this.settings.where(f.file);
    if (at) await f.look(at.real);
    if (!at || !f.may(at.real)) return { is: "elsewhere", bytes: null };
    const real = at.real;
    if (!at.there) return { is: "none", real, bytes: null };
    const read = async (most, cut) => { const r = await this.homes.bytes(f.file, f.may, most, cut); return { real, bytes: r.bytes, at: Math.round(r.at) }; };
    try { const r = await read(MOST, false); return { is: "there", ...r, size: r.bytes.length }; }
    catch (e) {
      if (e.word === "failed") return { is: "elsewhere", bytes: null };
      const s = await fs.promises.stat(real).catch(() => null), has = { size: s?.isFile() ? s.size : 0, at: s ? Math.round(s.mtimeMs) : null };
      if (e.word === "too_long") try { return { is: "huge", ...await read(SENT + 8, true), ...has }; } catch {}
      return { is: "unreadable", real, bytes: null, ...has };
    }
  }
  starter(def, which) { return { instructions: () => instructionsStarter(def.name), brief: () => briefStarter(def.name), pr: () => PR_STARTER_WS, guide: () => GUIDE }[which](); }

  async text(def, which) {
    if (!WHICH.includes(which)) throw stop("failed", "no such text");
    if (def.error) return { which, state: "broken" };
    if (def.scratch && which === "pr") return { which, state: "scratch" };
    const f = await this.raw(def, which), none = { which, state: "unreadable", text: null, sum: null, at: null, bytes: 0, cut: false };
    if (f.is === "elsewhere") return { ...none, edit: "elsewhere" };
    if (f.is === "none") return { ...none, state: "none", text: this.starter(def, which), edit: true };
    const has = { ...none, at: f.at, bytes: f.size }, o = f.bytes && opened(f.is === "huge" ? unhalved(f.bytes) : f.bytes);
    if (!o || o.edit === "not_text") return { ...has, edit: "not_text" };
    if (f.is === "huge") return { ...has, state: "some", text: part(o.text, SENT), cut: true, edit: "long" };
    const text = o.edit === "long" ? part(o.text, SENT) : o.text;
    return { ...has, state: o.state, text, sum: o.sum, cut: text.length < o.text.length, edit: o.edit };
  }

  // settings_try: nothing is written.
  async try(def, { what, for: whom = "ws", text, rule }) {
    const bad = (w) => { throw stop(w, "a draft that can't be tried"); };
    if (what === "rule") {
      const all = whom === "all", why = sentenceOk(rule);
      if (why || !["ws", "all"].includes(whom)) bad(why === "long" ? "too_long" : "failed");
      if (def.error && !all) bad("unreadable"); // which file it is stands in the one with the mistake
      const which = all ? "guide" : "instructions", f = await this.raw(def, which), o = f.bytes && opened(f.bytes);
      if (f.is === "huge" || (o?.edit === "long" && o.sum === null)) bad("too_long");
      if (f.is !== "none" && (!o || o.edit === "not_text")) bad("unreadable");
      const old = o ? f.bytes.toString("utf8") : this.starter(def, which), next = putRule(old, rule);
      return getsRule(whom, old, next, rule, { size: Buffer.byteLength(next), on: all ? (await this.settings.guide(def, this.from)).on : true });
    }
    if (!WHICH.includes(what) || typeof text !== "string") bad("failed");
    if (def.error || (def.scratch && what === "pr")) bad("unreadable");
    const f = await this.raw(def, what), b = (f.is !== "huge" && dress(f.bytes, text)) || Buffer.from(text); // as it would be written
    return gets(what, b.toString("utf8"), { size: b.length });
  }

  // What Put it back would do with a text, while it's still what a phone left: { act, at, until, by }, or null. sum: of the
  // text that's shown beside it.
  async back(def, which, sum) {
    try {
      const f = textFile(def, which, this.from), at = f && await this.settings.where(f.file);
      if (at) await f.look(at.real);
      if (!at || !f.may(at.real) || !this.before.look().some((e) => e.file === at.real)) return null; // most have none: then nothing is read
      const r = await this.raw(def, which);
      return ["there", "none"].includes(r.is) && r.real === at.real && opened(r.bytes).sum === sum ? this.before.of(r.real, r.bytes) : null;
    } catch (e) { this.log("the texts from before:", e?.word ?? e?.code ?? e?.name); return null; }
  }
}
// Without the character that its end cuts in half.
function unhalved(b) {
  let i = b.length;
  while (i > 0 && (b[i - 1] & 0xc0) === 0x80) i--;
  return i > 0 && b[i - 1] >= 0xc0 ? b.subarray(0, i - 1) : b;
}
