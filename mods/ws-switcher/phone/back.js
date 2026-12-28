// The steps of a card that didn't work, sent to the agent that works on it: once, or not at all.
//
//   card_back { ws, card, was, act }   all steps of the card that are marked, in one message
//   card_back_did { ws, act }          what became of that
//
// What a phone sent stands in ~/.herdr/phone/backs.json, one entry for each number (act):
//   { act, phone, by, ws, card, state, session, made, name, steps, was, text, files, pics, sums, term, at }
// state: `waits`, `going`, then `in`, `nobody`, `replaced`, `unsure`, `none` and `gone` (no such step or card any more), `no` (Herdr can't
// type into that agent) or `never`. A number and what became of it stay for 400 days, so one that comes again after a long time isn't typed
// again. Words (text) and pictures' names stand there only with `nobody`, for the agent that's started with them, and for a day. A file
// that was damaged leaves `lost`, when that was seen: what isn't in the list may have gone in before, so it's `unsure`.
//
// The order that keeps it at one: `going` is on the disk before the first byte is typed. A program that ended in between says nothing
// about whether it went in, so one that's found `going` at the start is `unsure`, and nothing is ever typed a second time. One that
// `waits` was never typed and goes on waiting.
//
// It's typed as any message of a phone (live.js, tell.js): behind what others sent, on a line that nobody reads, with every check and
// proof of tell.js. While the agent is in a turn, asks something or has a person's words in its line, it waits here, on a
// connection to the engine that hears of that one session; nothing else of the worker is kept awake for it, and only for as long as it's
// tried the engine's list (reads.js borrow()). Right before it's typed it's looked once more whose card it is: an agent that was started
// anew in that terminal gets it only while the card still names it and it's the same program. The words are made at that moment, out of
// the steps that were sent and still stand on the card as they were. No text goes into a log.

import fs from "node:fs";
import crypto from "node:crypto";
import { read, write } from "./book.js";
import { no, short } from "./homes.js";
import { Wire } from "./wire.js";
import { Queues, plain } from "./acts.js";
import { message } from "./tell.js";
import { knows } from "./asks.js";
import { agentFor, trySum, tryOf } from "./boardrows.js";
import { sameAgent } from "./engine.js";
import { atShell } from "../handfacts.js";
import { dayOf } from "./steps.js";
import { folderPath, field, split } from "../boardplan.js";
import { tildeOf } from "../buildfacts.js";
import { withFields } from "../cardfields.js";
import { startOf } from "../phonestartfacts.js";

const DAY = 24 * 3600000, HOUR = 3600000, KNOWN = 400 * DAY;
const ANSWER = 4500;     // ms: the longest a phone waits for an answer
const RESTS = 2000;      // how long a turn has to be over
const LOOK = 1000;       // between two looks at one that rests but couldn't take it yet: each time twice as long,
const SLOW = 15000;      // up to this, until the engine says something new of it
const TURN = 60000;      // the same at one that's at work: the engine says when that ends
const AGAIN = 5000;      // an engine that isn't there, and a card that couldn't be written
const TWICE = 30000;     // the same list from another phone so long after it went in: that phone can't have seen it yet
const WAITING = 5, MANY = 200; // of one phone: how many wait at most, and how many in a day
const PIC = /\/(p[0-9a-f]{10})\/([0-9a-f]{16})\.(?:png|jpg)$/;
const ACT = /^[0-9a-f]{16}$/;
const OPEN = new Set(["waits", "going"]), ENDS = new Set(["in", "nobody", "replaced", "unsure", "none", "gone", "no", "never"]);
const NO_WORDS = { text: "", files: [], pics: [] };
const LATER = new Set(["line-full", "line-unread", "question", "late", "changed", "conversation", "cursor", "pictures", "program"]); // nothing was typed, and it may go in later
const SAYS = new Set(["title", "size", "labels", "keep"]); // what the engine tells of a session that changes nothing here: a title may turn each second
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sumOf = (step) => sha(JSON.stringify([step.text, step.failed?.day, step.failed?.said, step.failed?.pics])).slice(0, 16);
const failedOf = (tries) => tries.items.filter((x) => x.failed && !x.checked);
const whole = (r) => Boolean(r) && ACT.test(r.act) && (OPEN.has(r.state) || ENDS.has(r.state)) && Number.isFinite(r.at) && typeof r.phone === "string" && typeof r.ws === "string" && [r.sums, r.files, r.pics].every(Array.isArray);

// A line for lives.js that no phone is on.
class Quiet {
  constructor() { Object.assign(this, { over: false, ends: [] }); }
  onEnd(fn) { if (this.over) fn(); else this.ends.push(fn); }
  send() {} say() {} put() {}
  close() { if (this.over) return; this.over = true; for (const fn of this.ends.splice(0)) fn(); }
}

// What the agent reads. The card's file is named as the Mac's own Start names it, for an agent that was never told where cards lie.
// there(path): whether that picture is still here.
export function wordsFor(card, steps, there, home) {
  const files = [], many = steps.length > 1, lines = steps.map((x, i) => {
    const mine = x.failed.pics.filter(there).map((p) => files.push(p));
    return `${i + 1}. ${x.text} (${x.failed.day})${x.failed.said ? `: ${x.failed.said}` : ""}${mine.length ? ` [picture ${mine.join(", ")}]` : ""}`;
  });
  const text = [
    `${card.id}, ${short(card.title, 200)}: ${many ? `${steps.length} steps` : "one step"} under its To try didn't work.`, `Card: ${tildeOf(card.file, home)}`, "", ...lines, "",
    `On the card, take a step's "Didn't work" line and the "Picture" lines below it out once you've mended it, and leave its box open: I try it again. Then tell me what you changed.`,
  ].join("\n");
  return { text, files };
}

export class Backs {
  // file: backs.json. pictures: picput.js. put: cardput.js. folders(def): the places a start knows (starts.js). socket(): the engine's.
  // refuses(phone id): why it may not come in, or null. did(): what phones did. times: for a test.
  constructor({ reads, lives, pictures, put, folders, socket, refuses, file, did = () => {}, now = Date.now, log = () => {}, times = {} }) {
    Object.assign(this, { reads, lives, pictures, put, folders, socket, refuses, file, did, now, log, times: { answer: ANSWER, rests: RESTS, look: LOOK, slow: SLOW, turn: TURN, again: AGAIN, twice: TWICE, ...times } });
    Object.assign(this, { list: [], lost: null, cards: new Queues(), watched: new Map(), starting: new Set(), stopped: false }); // starting: the tabs of starts that run in this program
    reads.gate.add("card_back", "one", (phone, a, _line, [ws]) => this.back(phone, a, ws), null, false, null, true).add("card_back_did", "one", (phone, a, _line, [ws]) => this.ask(phone, a, ws.id));
    reads.board.backOf = (ws, card) => this.of(ws, card);
  }

  // --- what's kept ---

  start() {
    fs.rmSync(`${this.file}.broken`, { force: true });
    try {
      const b = read(this.file), o = b === null ? { v: 1, list: [] } : JSON.parse(b.toString("utf8"));
      if (o?.v !== 1 || !Array.isArray(o.list)) throw new Error("not a list");
      this.list = o.list.filter(whole);
      this.lost = Number.isFinite(o.lost) && this.now() - o.lost < KNOWN ? o.lost : null;
      if (this.list.length < o.list.length) throw new Error("not all of it");
    } catch (e) {
      this.log("what was sent to a card's agent can't be read:", e?.code ?? e?.name);
      this.lost = this.now();
      try { fs.copyFileSync(this.file, `${this.file}.broken`); } catch {} // it's written over only by what says that something was lost
    }
    for (const r of this.list) {
      if (r.state === "going") Object.assign(r, { state: "unsure", at: this.now() });
      if (r.state !== "nobody") Object.assign(r, NO_WORDS);
      if (r.began) r.began.busy = false;
    }
    try { this.keep(); } catch (e) { this.log("what was sent to a card's agent:", e?.code ?? e?.name); }
    for (const r of this.list) if (r.state === "waits") this.wait(r);
  }
  stop() { this.stopped = true; for (const w of this.watched.values()) w.stir(); }
  keep() { this.by = null; write(this.file, `${JSON.stringify({ v: 1, ...(this.lost !== null && { lost: this.lost }), list: this.list })}\n`); }
  // What it is from now on, on the disk or not at all: throws when it can't be written.
  set(r, to) {
    const was = { ...r };
    Object.assign(r, to, { at: this.now() });
    try { this.keep(); } catch (e) { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, was); throw e; }
    this.told(r);
  }
  // The same for an end that's known whatever the disk says: it counts here, and a program that starts later finds `going`.
  end(r, to) { try { this.set(r, to); } catch (e) { Object.assign(r, to, { at: this.now() }); this.log("what became of steps that were sent:", e?.code ?? e?.name); this.told(r); } }
  told(r) { this.reads.gate.nudge("board", r.ws); this.watched.get(r)?.stir(); }

  // Each second. A workspace that's off and a phone that was removed: what waits isn't sent, and nothing of it is kept but its number.
  // rest: no phone is there and it was looked a moment ago (worker.js); before anything is typed it's looked anyway.
  look(rest = false) {
    if (rest || !this.list.length) return;
    const g = this.reads.gate.look(), now = this.now(), off = (r) => g.sure && !g.on.some((d) => d.id === r.ws), old = (r) => !OPEN.has(r.state) && now - r.at >= KNOWN;
    let any = false;
    for (const r of this.list) {
      if (r.state === "waits" && (off(r) || this.refuses(r.phone) === "removed")) Object.assign(r, { ...NO_WORDS, state: "never", at: now, session: null, made: null, name: null, sums: [] });
      // Nothing was sent, and with its words gone nobody can start with them. One that a start has, and nobody could look for it: who knows.
      else if (r.state === "nobody" && now - r.at >= DAY && !this.starting.has(r.tab)) Object.assign(r, { ...NO_WORDS, state: r.tab ? "unsure" : "never", at: now });
      else continue;
      any = true;
      this.watched.get(r)?.stir();
    }
    if (this.list.some(old)) { this.list = this.list.filter((r) => !old(r)); any = true; }
    if (any) try { this.keep(); } catch (e) { this.log("what was sent to a card's agent:", e?.code ?? e?.name); }
    this.finds();
    for (const r of this.list) if (r.began && !r.began.done && !r.began.busy && Math.abs(now - r.began.at) >= this.times.again) this.names(r);
  }

  mine(phone, ws, act) { return this.list.find((r) => r.act === act && r.phone === phone && r.ws === ws) ?? null; }
  // For the card (board.js): what became of the last one of a day, and when a step's very words went to an agent.
  of(ws, card) {
    const k = (r) => `${r.ws}\n${r.card}`;
    if (!this.by) { this.by = new Map(); for (const r of this.list) if (r.card !== null && !["never", "replaced", "gone"].includes(r.state)) this.by.set(k(r), [...this.by.get(k(r)) ?? [], r]); }
    const all = this.by.get(k({ ws, card })), last = all?.at(-1);
    if (!last) return null;
    return { back: OPEN.has(last.state) || this.now() - last.at < DAY ? { act: last.act, ...this.says(last), at: last.at } : null, sent: (step) => { const s = sumOf(step); return all.findLast((r) => r.state === "in" && r.sums.includes(s))?.at ?? null; } };
  }
  // Whether one waits for that session: closing it asks (close.js).
  waits({ id, made }) { return this.list.some((r) => OPEN.has(r.state) && r.session === id && r.made === made); }
  // Its agent is named only while a phone may go there: its workspace may have been switched off, or it was moved into one that is.
  says(r) {
    const there = r.session !== null && this.reads.gate.sessionAt(r.session, r.made), who = { session: there ? r.session : null, made: there ? r.made : null, name: there ? r.name : null, steps: r.steps };
    switch (r.state) {
      case "waits": case "going": return { is: "waits", ...who };
      case "in": case "unsure": return { is: r.state, ...who };
      case "nobody": return this.held(r) ? { is: "unsure", ...who } : { is: "nobody", steps: r.steps, place: r.place ?? null, task: r.text };
      case "no": return { is: "no", why: "agent" };
      default: return { is: r.state };
    }
  }

  // --- the calls ---

  async ask(phone, { act }, ws) {
    if (!ACT.test(act ?? "")) throw no("failed", "not a number of ours");
    await this.reads.sessionsNow(); // whether its agent may be named
    this.finds();
    const r = this.mine(phone.id, ws, act);
    if (r) return this.says(r);
    // From here on nothing can go in under this number. Whether something did before a list was lost nobody knows.
    const state = this.lost === null ? "never" : "unsure";
    this.add({ act, phone: phone.id, by: phone.name, ws, card: null, state, session: null, made: null, name: null, steps: 0, was: null, text: "", files: [], pics: [], sums: [], term: null, at: this.now() });
    return this.says(this.mine(phone.id, ws, act));
  }
  add(r, changes = () => {}) {
    if (this.list.filter((x) => x.phone === r.phone && this.now() - x.at < DAY).length >= MANY) throw no("busy");
    const was = this.list, kept = was.map((x) => ({ ...x }));
    this.list = [...was, r];
    changes();
    try { this.keep(); } catch (e) { this.list = was; this.by = null; was.forEach((x, i) => Object.assign(x, kept[i])); throw e; }
    this.told(r);
  }

  async back(phone, { card, was, act }, ws) {
    if (typeof card !== "string" || typeof was !== "string" || !ACT.test(act ?? "")) throw no("failed", "not what to send");
    const r = await this.cards.run(`${ws.id}\n${card}`, () => this.decide(phone, { card, was, act }, ws));
    if (!r.act) return r;
    // What's quick is waited for. All else is told as waiting, and the nudge says when that changed.
    const by = Date.now() + this.times.answer;
    while (OPEN.has(r.state) && Date.now() < by && (r.state === "going" || this.watched.get(r)?.tries)) await sleep(20);
    return this.says(r);
  }
  // One at a time for each card. The entry, or an answer of which nothing is kept.
  async decide(phone, { card, was, act }, { id: ws }) {
    const had = this.mine(phone.id, ws, act);
    if (had) { await this.reads.sessionsNow(); this.finds(); return had; }
    this.reads.cards.touch(ws); // the cards as they are now, not as of when the folder was last heard of
    const b = await this.reads.board.one(ws);
    if (b.instead) return b.instead;
    const e = this.reads.cards.named(b.ws, b.now, card);
    if (!e) return { is: "gone" };
    if (trySum(e.tries) !== was) return { is: "changed", try: tryOf(e.tries, { there: (p) => this.reads.board.picture(p), sent: this.of(ws, card)?.sent }) };
    const steps = failedOf(e.tries);
    if (!steps.length) return { is: "none" };
    if (!b.ctx.who.known) return { is: "no", why: "engine" };
    const who = agentFor(e.card, b.ctx.who);
    if (who?.state === "unknown") return { is: "no", why: "agent" };
    const app = who?.session ? this.appOf(who) : null;
    if (who?.session && knows(app) === null) return { is: "no", why: "agent" }; // nor could it ever be told whether it asks something
    const its = { act, phone: phone.id, by: phone.name }, r = {
      ...its, ws, card, state: who?.session ? "waits" : "nobody", session: who?.session ?? null, made: who?.made ?? null, name: who?.name ?? null, steps: steps.length, was,
      app, ...NO_WORDS, sums: steps.map(sumOf), term: e.card.terminal || null, at: this.now(),
    };
    const twin = this.list.findLast((x) => x.ws === ws && x.card === card && ["in", "unsure"].includes(x.state) && !x.joined);
    if (this.maybe(r, steps)) r.state = "unsure";
    // Another phone sent this very list a moment ago, and this one can't have seen that.
    else if (twin && twin.phone !== phone.id && twin.was === was && this.now() - twin.at < this.times.twice) Object.assign(r, { ...twin, ...its, joined: true, ...(twin.began && { began: { ...twin.began, done: true } }) });
    else if (r.state === "nobody") Object.assign(r, this.words(e.card, steps));
    if (r.state === "nobody") r.place = await this.place(b.ws, e.card);
    // Called off meanwhile (ask()): its number is burned, and nothing goes in under it.
    const burned = this.mine(phone.id, ws, act);
    if (burned) return burned;
    // One that's being typed at this moment: this one waits for what comes of it (settled()).
    r.behind = this.list.find((x) => x.ws === ws && x.card === card && x.state === "going")?.act ?? null;
    const before = !["waits", "nobody"].includes(r.state) ? [] : this.list.filter((x) => x.ws === ws && x.card === card && x.state === "waits");
    if (r.state === "waits" && this.list.filter((x) => x.phone === phone.id && x.state === "waits" && !before.includes(x)).length >= WAITING) return { is: "no", why: "busy" };
    try { this.add(r, () => { for (const x of before) if (x.state === "waits") Object.assign(x, { state: "replaced", at: this.now() }); }); }
    catch (x) { if (x?.word === "busy") return { is: "no", why: "busy" }; this.log("steps for a card's agent can't be written down:", x?.code ?? x?.name); return { is: "no", why: "write" }; }
    for (const x of before) this.watched.get(x)?.stir();
    if (r.state === "waits") this.wait(r);
    return r;
  }
  // Whether these steps may have gone in before a list was lost: a phone sends the same number again after a dropped line, and nobody knows
  // which it was. So the first one of each phone for each card is unsure, and once that was said, the next one is the person's own wish. A
  // step marked on a later day was in none.
  maybe({ phone, ws, card }, steps) {
    if (this.lost === null || this.list.some((x) => x.phone === phone && x.ws === ws && x.card === card && x.at >= this.lost)) return false;
    return steps.every((x) => !(x.failed.day > dayOf(this.lost)));
  }
  // What an agent gets of these steps, and their pictures that are still here.
  words(card, steps) {
    const { board, home } = this.reads, { text, files } = wordsFor(card, steps, (p) => PIC.test(p) && board.picture(p), home);
    return { text, files: files.map((f) => (f.startsWith("~/") ? home + f.slice(1) : f)), pics: files.map((f) => PIC.exec(f).slice(1, 3)) };
  }
  // What's left of what was sent, by the card as it is now: { def, card, steps, was }, { is: "none" | "gone" }, or null: that can't be told now.
  // was: what stands for the list when that's all that's marked on it, for another phone that sends the same.
  left(r) {
    const { cards, gate } = this.reads, g = gate.look(), def = g.on.find((d) => d.id === r.ws);
    if (!def || def.error) return null;
    cards.touch(r.ws);
    const e = cards.named(def, g, r.card);
    if (!e) return { is: "gone" };
    const all = failedOf(e.tries), steps = all.filter((x) => r.sums.includes(sumOf(x)));
    return steps.length ? { def, card: e.card, steps, was: steps.length === all.length ? trySum(e.tries) : null } : { is: "none" };
  }
  // Until it's known of a card that's a link whether it may be read: before that it would look like one that's gone.
  async links(ws) {
    const { cards, gate, needs } = this.reads, g = gate.look(), def = g.on.find((d) => d.id === ws);
    if (def && !def.error) { cards.read(def, g); await needs.told([ws]); }
  }
  // Where the card's work lies, as a start names it, or null when that folder is gone or not one of the workspace's.
  async place(def, card) {
    const { home } = this.reads, at = card.worktree || card.folder ? folderPath(def, card.worktree || card.folder, home) : null;
    const { places } = await this.folders(def);
    let real = at;
    try { if (at) real = await fs.promises.realpath(at); } catch {}
    return places.find((p) => !p.gone && (at ? p.at === at || p.at === real : p.kind === "root"))?.key ?? null;
  }

  // --- until its turn has ended ---

  wait(r) {
    if (this.watched.has(r)) return;
    const w = { tries: true, stir: () => {} };
    this.watched.set(r, w);
    this.watch(r, w).catch((e) => this.log("waiting for a card's agent:", e?.kind ?? e?.name ?? "?")).finally(() => { w.tries = false; this.watched.delete(r); });
  }
  // Behind one that's being typed: two never go in at once, and what went in with the same list is this one too.
  async settled(r) {
    const old = this.list.find((x) => x.act === r.behind && x.ws === r.ws && x.card === r.card && x !== r);
    while (old?.state === "going" && !this.stopped) await sleep(20);
    if (this.stopped || r.state !== "waits") return;
    if (old?.was === r.was && ["in", "unsure"].includes(old.state)) this.end(r, { state: old.state, session: old.session, made: old.made, name: old.name, steps: old.steps, sums: old.sums, joined: true, behind: null });
    else r.behind = null;
  }
  // Whether it may go in, as far as the switches and the phones say. When they can't be read it can't, and goes on waiting.
  may(r) { return r.state === "waits" && !this.stopped && this.refuses(r.phone) === null && this.reads.gate.look().on.some((d) => d.id === r.ws); }
  // w.tries: whether a phone's call may still wait for what comes of it.
  async watch(r, w) {
    let wire = null, news = false, at = -Infinity, text = null, first = true, slow = this.times.look;
    const later = async () => { w.tries = false; await nap(slow); slow = news ? this.times.look : Math.min(slow * 2, this.times.slow); };
    const waits = () => !this.stopped && r.state === "waits", nap = (ms) => new Promise((ok) => { if (news || !waits()) return ok(); const t = setTimeout(ok, ms); w.stir = () => { news = true; clearTimeout(t); ok(); }; });
    w.stir = () => { news = true; };
    if (r.behind) await this.settled(r);
    try {
      while (waits()) {
        news = false;
        try {
          if (!wire || wire.over) { wire = null; wire = await new Wire(this.socket() ?? "").connect(); wire.onEnd(() => w.stir()); await wire.events((type) => { if (!SAYS.has(type)) w.stir(); }, r.session); }
          const is = await wire.get(r.session);
          if (!waits()) return;
          if (!is.live || is.made !== r.made || atShell({ pid: is.pid, foreground: { pid: is.front, name: is.program } })) { await this.nobody(r); if (r.state !== "waits") return; await later(); continue; }
          if (["working", "blocked"].includes(is.report?.state)) { at = -Infinity; text = null; first = w.tries = false; await nap(this.times.turn); continue; }
          // It rests: for a while already when it did so as it was sent, else since just now.
          if (at === -Infinity) { at = first ? 0 : Date.now(); first = false; }
          const left = at + this.times.rests - Date.now();
          if (left > 0) { await sleep(Math.min(left, 100)); continue; }
          const screen = this.may(r) ? await wire.read(r.session) : text;
          if (screen === text) { await later(); continue; }
          const why = await this.go(r);
          if (r.state !== "waits") return;
          text = why === "late" ? null : screen;
          await later();
        } catch (e) {
          w.tries = false;
          if (e?.kind === "not_found" && waits()) await this.nobody(r).catch(() => {});
          if (!waits()) return;
          await nap(this.times.again); // no engine: what runs in it comes back with it, or is gone then
        }
      }
    } finally { wire?.close(); }
  }
  // Its agent ended first: nothing was sent, and the phone may start another one with what's left of it.
  async nobody(r) {
    await this.links(r.ws);
    const l = this.left(r);
    if (!l || r.state !== "waits") return; // it can't be read now, or its workspace is off, and look() calls it off
    if (l.is) return this.end(r, { state: l.is });
    const place = await this.place(l.def, l.card).catch(() => null);
    if (r.state === "waits") this.end(r, { state: "nobody", place, steps: l.steps.length, sums: l.steps.map(sumOf), was: l.was, ...this.words(l.card, l.steps) });
  }

  // --- it goes in ---

  // Tries it once. Answers why not, while nothing was typed: then it goes on waiting.
  async go(r) {
    const { reads, lives } = this, line = new Quiet(), phone = { id: r.phone, name: r.by }, a = { session: r.session, made: r.made };
    try {
      return await reads.borrow(() => lives.place(`${r.session} ${r.made}`, a, async () => {
        await this.links(r.ws);
        if (!this.may(r)) return "late";
        const its = async () => { const is = this.its(r); if (is === false) await this.nobody(r); return is === true; };
        if (!await its()) return "late";
        let seen;
        try { seen = await lives.askedOf(phone, a, line); } catch { return "late"; }
        if (seen.q !== null) return "question";
        if (!await its()) return "late"; // again, behind the mark: from there on message() sees another program
        let l = null, text = "", files = [], pics = [];
        const said = await lives.with(phone, a, line, false, async (v) => {
          if (["working", "blocked"].includes((await v.wire.get(r.session)).report?.state) || !this.may(r)) return { is: "not-in", why: "late" };
          l = this.left(r); // the steps as they are now: one that was ticked, taken back or changed meanwhile isn't sent
          if (l?.is) this.end(r, { state: l.is });
          if (!l || l.is) return { is: "not-in", why: "late" };
          ({ text, files, pics } = this.words(l.card, l.steps));
          try { this.set(r, { state: "going" }); } catch (e) { this.log("steps for a card's agent can't be written down:", e?.code ?? e?.name); return { is: "not-in", why: "late" }; }
          try { return await message(v, { mark: seen.mark, text: plain(text), alone: true, pics: files.length ? files.map((_, i) => i) : null }, { done: () => lives.places.get(a)?.(), get: (i) => (reads.board.picture(files[i]) ? { file: files[i] } : null) }); } catch { return { is: "unsure" }; }
        });
        if (r.state !== "going") return said.why ?? "late";
        if (said.is === "not-in") { this.end(r, { state: !LATER.has(said.why) ? "no" : this.list.some((x) => x !== r && x.behind === r.act && x.state === "waits") ? "replaced" : "waits" }); return said.why; }
        this.end(r, { state: said.is === "in" ? "in" : "unsure", steps: l.steps.length, sums: l.steps.map(sumOf), was: l.was });
        if (said.is === "in") this.went(r, a, { text, pics });
        return null;
      }));
    } catch (e) { this.log("steps for a card's agent:", e?.kind ?? e?.word ?? e?.name ?? "?"); if (r.state === "going") this.end(r, { state: "unsure" }); return "late"; }
    finally { line.close(); }
  }
  // Whether the card's agent is still the one it was sent to, by the board's own rule and by its program. null: that can't be told now.
  its(r) {
    const { cards, gate, board } = this.reads, g = gate.look(), def = g.on.find((d) => d.id === r.ws);
    if (!def || def.error) return null;
    cards.touch(r.ws);
    const e = cards.named(def, g, r.card), { who } = board.context(), a = e && agentFor(e.card, who);
    if (!who.known || a?.state === "unknown") return null;
    if (!a || a.session !== r.session || a.made !== r.made) return false;
    return sameAgent(this.appOf(r), r.app);
  }
  // The agent in that session, as the engine has it at this moment.
  appOf({ session, made }) { const t = this.reads.engine.terminals.get(session); return t?.live && t.made === made ? (t.status?.state ? t.status.app || "agent" : t.coder) : null; }
  // It's in: the chat has it as the person's own, its pictures' days begin anew, and Settings hears of it.
  went(r, { session, made }, { text, pics }) {
    const { reads, lives } = this, t = reads.engine.terminals.get(session);
    for (const [phone, pic] of pics) this.pictures.sent(phone, r.ws, [pic]);
    try {
      const h = t?.made === made ? reads.sessions.holding(t, reads.gate.look()) : null;
      lives.chat?.went({ id: r.phone, name: r.by }, { id: session, made, conv: h?.is === "sure" ? h.conv : null }, { n: r.act, text, at: r.at, pics: pics.filter(([p]) => p === r.phone).map(([, pic]) => pic) });
    } catch (e) { this.log("steps that went in:", e?.name ?? "?"); }
    this.did({ phone: r.phone, name: r.by, what: "back", ws: r.ws, card: r.card });
  }

  // --- nobody was there, and one is started with it ---

  // All that nobody was there for with the very same words, from any phone: one start is for all of them.
  same(r) { return this.list.filter((x) => x.state === "nobody" && x.ws === r.ws && x.card === r.card && x.text === r.text); }
  // Whether a start has it already. Until that one is in or none, nobody else is asked to start one.
  held(r) { return this.same(r).some((x) => x.tab); }
  // For start.js, before it reads anything: the card that a task of the last hour is of, by its sum, and who works on that card by now:
  // { card, by: { session, made } or null }, or null when it's no card's. One that was started with these very words has them.
  whose(ws, sum) {
    const r = this.list.findLast((x) => x.ws === ws && (x.state === "nobody" ? sha(x.text) === sum : x.state === "in" && x.began?.sum === sum) && Math.abs(this.now() - x.at) < HOUR);
    if (!r) return null;
    const { cards, gate, board, engine } = this.reads, g = gate.look(), def = g.on.find((d) => d.id === ws);
    cards.touch(ws);
    const e = def && !def.error ? cards.named(def, g, r.card) : null, a = e && agentFor(e.card, board.context().who), t = r.state === "in" ? engine.terminals.get(r.session) : null;
    const by = a?.session ? a : t?.live && t.made === r.made ? r : null;
    return { card: r.card, by: by && { session: by.session, made: by.made } };
  }
  // For start.js: what belongs to a task of the last hour, by its sum, or null, also when another start has it. files: its pictures.
  // takes(tab): right before it runs, on the disk or it throws, so it's found again whatever ends (finds()). begun(session): it's in.
  // ends(ran): that start is over; when nothing runs, the next one may have it.
  adds(ws, sum) {
    const r = this.list.findLast((x) => x.ws === ws && x.state === "nobody" && Math.abs(this.now() - x.at) < HOUR && sha(x.text) === sum);
    if (!r || this.held(r)) return null;
    let mine = null;
    return {
      files: r.files.filter((f) => this.reads.board.picture(f)),
      takes: (tab) => {
        const all = this.same(r);
        if (r.state !== "nobody" || this.held(r)) return;
        for (const x of all) x.tab = tab;
        try { this.keep(); } catch (e) { for (const x of all) x.tab = null; throw e; }
        this.starting.add(mine = tab);
        this.told(r);
      },
      begun: (it, name = null) => (mine ? this.begun(mine, it, name) : null),
      ends: (ran) => {
        if (!mine) return;
        this.starting.delete(mine);
        if (!ran) return this.frees(mine);
        for (const x of this.list) if (x.began?.tab === mine) Object.assign(x, NO_WORDS);
        try { this.keep(); } catch (e) { this.log("steps that an agent was started with:", e?.code ?? e?.name); }
      },
    };
  }
  // The agent that was started in that tab has them. The card is written once.
  begun(tab, { id, made }, name) {
    const [r, ...others] = this.list.filter((x) => x.state === "nobody" && x.tab === tab), words = this.starting.has(tab) ? {} : NO_WORDS;
    if (!r || this.stopped) return null;
    const { pics } = r, sum = sha(r.text);
    for (const x of [r, ...others]) this.end(x, { ...words, state: "in", session: id, made, name, tab: null, began: { tab, at: 0, busy: false, done: x !== r, sum } });
    for (const [phone, pic] of pics) this.pictures.sent(phone, r.ws, [pic]);
    this.did({ phone: r.phone, name: r.by, what: "back", ws: r.ws, card: r.card });
    return this.names(r);
  }
  // Nothing runs in that tab: what it had is on offer again, also when it was in for a moment. tried: whom the card may name by now.
  frees(tab) {
    if (this.stopped) return;
    for (const x of this.list) {
      if (x.state === "nobody" && x.tab === tab) x.tab = null;
      else if (x.state === "in" && x.began?.tab === tab) Object.assign(x, { state: "nobody", at: this.now(), tried: [...x.tried ?? [], x.session], session: null, made: null, name: null, began: null });
      else continue;
      this.told(x);
    }
    try { this.keep(); } catch (e) { this.log("steps that an agent was started with:", e?.code ?? e?.name); }
  }
  // Those a start had when the program ended, or whose start never heard whether it runs: by the tab, as soon as the engine's list is there.
  finds() {
    const { engine } = this.reads, tabs = new Set(this.list.filter((x) => x.state === "nobody" && x.tab && !this.starting.has(x.tab)).map((x) => x.tab));
    if (tabs.size && engine.state === "running") for (const tab of tabs) {
      const t = [...engine.terminals.values()].find((x) => x.live && !x.id.includes("/") && x.labels["herdr.tab"] === tab);
      if (t) this.begun(tab, t, startOf(t.labels)?.name ?? null); else this.frees(tab);
    }
  }
  // Writes the new agent on its card, answers whether that's done, and tries again while that can't be written. Not over another one that was put there since.
  async names(r) {
    const { began, session } = r, ours = (text) => [r.term, ...r.tried ?? []].includes(field(split(text).head, "terminal") || null);
    Object.assign(began, { busy: true, at: this.now() });
    try {
      const said = await this.put.edit(r.ws, r.card, (text) => (r.began === began && ours(text) ? withFields(text, { terminal: session, tab: began.tab }) : text), { id: r.phone });
      began.done = said.is === "gone" || said.is === "not_there" || (said.is === "in" && !ours(said.text)); // what stands there now, not what was written
    } catch (e) { began.done = e?.word === "not_there"; } finally { began.busy = false; }
    try { this.keep(); } catch {}
    return began.done;
  }
}
