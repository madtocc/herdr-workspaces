// A session as a chat: which conversation it holds at this moment, the question its agent asks, and how it stands (`live`).
// live.js asks here before a key that names a conversation. What it holds and says is chatwitness.js, a phone's messages
// the conversation doesn't have yet chatunread.js, a question brought into view and a session looked at chatview.js.

import path from "node:path";
import { asks, lineOf, visible } from "./asks.js";
import { agree } from "./asked.js";
import { askOf } from "./chatask.js";
import { base, tall as readTall } from "./chattall.js";
import { Unread } from "./chatunread.js";
import { View } from "./chatview.js";
import { holds as says, leaving, witness, none, planFile, planStamp } from "./chatwitness.js";
import { hide } from "./chatwords.js";
import { readPicture } from "./picture.js";
import { isSecretName, mask } from "./secret.js";
import { record } from "./sessions.js";
import { Wire } from "./wire.js";
import { unpictured } from "../picfacts.js";

const APART = 50, BUSY = 250, CALM = 1000; // ms between two looks: until they agree, while it works or waits, and else
const BEGUN = 4000;        // ms after a first message in which a phone waits for its conversation instead of hearing that nobody can tell
const EVERY = 3000;    // an event at least this often: the phone sees that the Mac is there
const STAYS = 9000;    // how long one that nobody follows stands after its last call: as long as its mark takes keys
const LOOSE = 3;       // of those, on one line
const FIRST = 1000;    // how long a call waits for the first reading
const NOTED = 1000;    // how long a message waits for Claude's note, when its screen says that another conversation is about to begin
const DOUBT = 2000;    // ms until it's said that nobody can tell which conversation it holds
const YOUNG = 2000;    // a question that isn't whole is made again for so long: its call may be saved after it's asked
const LATE = 1500;     // of the conversation's end, for a question: a long one is still being read for the first time
const TEXT = 4000;     // characters of what stands unsent
const FULL = 256 * 1024; // with more than this waiting for a phone it gets no event
const NAMES = { "claude-code": "claude", claude: "claude", codex: "codex", pi: "pi", antigravity: "agy", agy: "agy" };
const BUSY_IN = new Set(["working", "blocked"]);
const STATES = { asks: "waits", works: "works", finished: "finished", idle: "idle" };

const agentOf = (t) => NAMES[t?.coder] ?? NAMES[t?.status?.app] ?? null;
const letters = (s) => String(s ?? "").replace(/[^\p{L}\p{N}]/gu, "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, undefined); })]).finally(() => clearTimeout(t)); };

// How a chat reads a screen, for asked.js: { q, raw, tall, form }. raw: what asks() says of it. tall: chattall.js, for a
// question higher than its screen, and then q is that one's. form: something is asked though no question stands there and the
// line for messages is open: "folded" (Codex laid it aside) or "plan" (Antigravity's, which a message answers), else null.
export function reads(agent, screen, report = null) {
  const raw = asks(agent, screen, report), part = raw?.kind === "unknown" || (raw?.kind === "plan" && raw.cut) ? readTall(agent, screen) : null;
  const form = raw !== null ? null : isFolded(screen.rows) ? "folded" : report?.state === "blocked" ? "plan" : null;
  return { q: part ? part.q : raw, raw, tall: part, form };
}
const isFolded = (rows) => {
  const line = rows.findLastIndex((r) => r.startsWith("›")), over = rows.slice(0, Math.max(0, line)).filter((r) => r.trim()).slice(-3).map((r) => r.trimEnd());
  return over[0] === "• Queued follow-up inputs" && /^ {2}\? \d+ questions?$/.test(over[1]) && over[2] === "    ⇧← to answer";
};

// A sign that turns, or a clock: such a row says nothing new of a question.
const TURNS = /^\s*[\u2800-\u28ff✻✽✶✳✢·•*](?=\s)/;
const still = (a, b) => a.length === b.length && a.every((r, i) => r === b[i] || (TURNS.test(r) && TURNS.test(b[i])));
// A path as the workspace shows it. spots: chats.js spots(). One in none of its folders has only its own name.
const namer = (spots) => (p) => {
  const q = path.posix.normalize(String(p ?? ""));
  if (!/^[/~]/.test(q)) return hide(q.startsWith("..") ? base(q) : q, mask);
  const [at, name] = spots.filter(([a]) => q === a || q.startsWith(`${a}/`)).sort((a, b) => b[0].length - a[0].length)[0] ?? [];
  return hide(at ? name + q.slice(at.length) : base(q), mask);
};

// One session that a line has as a chat. It's read as long as the line follows that chat, or a mark of it counts. What the
// others read of it:
//   line, phone { id, name }, id, made, agent ("claude" | "codex" | "agy" | "pi"), conv (null: it holds none)
//   v         live.js's Live that stands for it, null while it can't
//   is        the last reading that counts (two in a row agreed): asked.js's, with raw, tall, form and pic. null: none yet
//   now       { is, ask, text }: that reading with what was made of it, all three of one moment. A mark is always of this one
//   rec()     the session's record of sessions.js at this moment, null when it's gone
//   works()   whether Interrupt has something to stop
//   followed()  whether the line follows this chat now
class Stand {
  constructor(all, line, phone, { id, made }, conv, agent) {
    Object.assign(this, { all, line, phone, id, made, conv, agent, v: null, is: null, now: null, last: null, over: false, called: Date.now(), out: false, told: null, nudged: null, event: null, due: false, shown: null, seen: true, only: false, seenAt: 0, seenOn: null, doubt: null, lineAt: 0, lineOn: null, first: null, wakes: null, woken: false });
    this.ready = new Promise((r) => { this.first = r; });
    this.run().catch((e) => all.d.log("a session as a chat:", e?.name ?? "?")).finally(() => this.stop());
  }
  get ask() { return this.now?.ask ?? null; }
  get text() { return this.now?.text ?? null; }
  get key() { return this.conv ?? `${this.id} ${this.made}`; }
  get at() { return { id: this.id, made: this.made, conv: this.conv }; }
  get t() { const t = this.all.d.engine.terminals.get(this.id); return t?.live && t.made === this.made ? t : null; }
  rec() {
    const { gate, sessions } = this.all.d, at = gate.sessionAt(this.id, this.made);
    return at && this.t && agentOf(this.t) ? sessions.by.get(at.ws)?.find((r) => r.id === this.id && r.made === this.made) ?? { ...record(this.t), ws: at.ws } : null;
  }
  works() { return this.t?.status?.state === "working" && !this.now?.is.q; }
  followed() { return this.all.of(this.line).cur === this && this.all.d.chats.follows().some((f) => f.line === this.line && f.key === this.key); }

  // --- its readings ---

  async run() {
    while (!this.over && !this.line.over && (this.followed() || Date.now() - this.called < STAYS)) {
      let ms = CALM;
      try { ms = await this.round(); } catch { if (this.v?.over) this.drop(); this.first(); } // the engine is gone, or it ended meanwhile
      if (!this.over) await this.pause(ms);
    }
  }
  pause(ms) {
    if (this.woken) { this.woken = false; return null; }
    return new Promise((r) => { const t = setTimeout(done, ms), me = this; function done() { clearTimeout(t); me.wakes = null; me.woken = false; r(); } this.wakes = done; });
  }
  wake() { this.woken = true; this.wakes?.(); }
  // Another program is there, or its connection ended: what was read says nothing any more.
  drop() { const { v } = this; Object.assign(this, { v: null, is: null, now: null, last: null, shown: null }); if (v && !v.over) this.all.lives.unstand(v); this.tell(); }
  stop() {
    if (this.over) return;
    this.over = true;
    this.drop();
    this.first();
    this.wake();
    this.all.gone(this);
  }
  async stands() {
    if (this.v && (this.v.over || this.v.changed)) this.drop();
    if (this.v) return true;
    if (!this.rec() || !this.all.lives) return false;
    const { live: v } = await this.all.lives.stand(this.line, this.phone, { session: this.id, made: this.made }, { reads, hears: (e) => { if (e.event === "acted") this.due = true; if (e.event !== "typing") this.wake(); } });
    if (this.over) { this.all.lives.unstand(v); return false; }
    this.v = v;
    return true;
  }
  // One look, and how long it may be until the next.
  async round() {
    if (!await this.stands()) { this.first(); this.tell(); return CALM; }
    const { v, last } = this, b = this.last = await v.asked.look();
    if (this.over || this.v !== v || v.over) return APART;
    if (!last || !agree(last, b)) return APART;
    this.is = b;
    if (this.shown && this.shown.no !== b.count) this.shown = null;
    if (this.followed() && await this.all.view.settled(this)) return APART;
    await this.saysSame(b);
    // The plan's file, before it's read: written into later, it's another question to say yes to.
    const text = await this.unsent(b), had = this.now, plan = this.agent === "claude" && b.tall?.file ? await planStamp(this.all.d.home, b.tall.file) : null;
    let { shown } = this, ask = this.isSame(had, b) && had.plan === plan ? had.ask : await this.question(b);
    // Show was tapped while this was made: then it's made again, or the question would be locked once more.
    while (shown !== this.shown) { ({ shown } = this); ask = await this.question(b); }
    if (this.over || this.v !== v || v.over) return APART;
    this.now = { is: b, ask, text, shown, plan };
    this.first();
    this.tell(had !== null && !agree(had.is, b));
    if (b.keys < 0 || b.turns < 0 || b.words === null) return 2 * APART;
    return Math.min(ask || this.works() ? BUSY : CALM, Math.max(APART, (this.event?.at ?? Infinity) + EVERY - Date.now()));
  }
  // Whether what was made of the reading before holds for this one.
  isSame(had, b) {
    if (!had || this.late || had.shown !== this.shown || had.is.count !== b.count || had.is.name !== b.name || had.is.face !== b.face || had.is.words !== b.words || had.is.form !== b.form) return false;
    if (b.q === null && b.form === null) return true;
    if (had.ask?.why === "cut" && Date.now() - this.asked < YOUNG) return false;
    return had.is.is.size.join() === b.is.size.join() && had.is.is.report?.msg === b.is.report?.msg && still(had.is.rows, b.rows);
  }

  // --- what it asks ---

  // The end of its conversation, for the Mac alone: { waits, last, size }, or null. ties.js has heard of its folders by then,
  // and was asked once more.
  async tail() {
    if (!this.conv) return null;
    const { chats } = this.all.d, got = await within(chats.ask("tail", this.conv, {}).catch(() => null), LATE);
    this.late = got === undefined;
    return Array.isArray(got?.waits) ? got : null;
  }
  // The contract's `ask` of one reading, and as it is with what this line had shown. open: Show was tapped.
  async question(is, shown = this.shown) {
    if (is.q === null && is.form === null) return null;
    if (this.asking !== is.count) Object.assign(this, { asking: is.count, asked: Date.now() });
    for (let i = 0; ; i++) {
      const ask = await this.makes(is, shown);
      if (ask?.why !== "cut" || i >= 2 || !this.conv || Date.now() - this.asked > YOUNG) return ask;
      await wait(APART);
    }
  }
  async makes(is, shown) {
    const { d } = this.all, tail = await this.tail(), c = tail && d.ties.may(this.conv), now = d.gate.look();
    const texts = !c ? [] : this.agent === "claude" ? is.tall?.file ? await planFile(d.home, is.tall.file) : [] : tail.waits;
    const open = shown !== null && shown.no === is.count, pic = is.pic;
    const ask = askOf({
      agent: this.v?.agent ?? this.agent, reading: { q: is.raw, rows: pic?.rows ?? is.rows, cols: is.is.size[0], at: pic?.at ?? null, report: is.is.report }, tall: is.tall,
      texts, shown: open ? [shown.id] : [], isSecretName, mask, nameOf: namer(c ? d.chats.spots(c, now) : []),
    });
    if (!ask) return null;
    // What was said before is the conversation's: only while that one may be seen, and not a second time below its own row.
    const said = letters(ask.before?.text).slice(-60);
    if (!c || !said || letters(tail.last?.said?.text).endsWith(said)) ask.before = null;
    return { no: is.count, ...ask };
  }
  // Show: from now on this very question is open on this line. locks: the names of the locked files in it.
  async show(id) {
    const { now } = this, ask = now?.ask;
    if (!ask || !id || ask.q.id !== id || this.shown?.no === ask.no) return null;
    const locks = ask.why === "secret" && ask.q.kind === "permission" && !ask.q.options.length ? ask.q.text.split("\n") : ask.changes.filter((c) => c.secret).map((c) => c.name);
    if (!locks.length && !ask.masked.length && !ask.changes.some((c) => c.masked.length)) return;
    const shown = this.shown = { id, no: ask.no, locks }, open = await this.question(now.is, shown);
    if (this.shown === shown && this.now?.is.count === ask.no) this.now = { ...this.now, ask: open, shown };
  }

  // --- the rest of how it stands ---

  // What stands unsent in its line. A picture for it is taken once a second at most, and only when something changed.
  async unsent(b) {
    if (b.q !== null) return null;
    let pic = b.pic;
    if (!pic) {
      if (b.text === this.lineOn || (this.now && Date.now() - this.lineAt < CALM)) return this.text;
      Object.assign(this, { lineOn: b.text, lineAt: Date.now() });
      pic = await this.v.snapshot(b.is.size).then((x) => readPicture(x, b.is.size), () => null);
    }
    const line = pic && lineOf(this.v?.agent ?? this.agent, pic);
    return line ? { empty: line.empty, text: line.text === null || line.text.length > TEXT ? null : hide(visible(unpictured(line.text, `${this.all.d.home}/.herdr/phone/pictures`)), mask) } : null;
  }
  // Whether its screen says the same as holds.js. Claude's own record is enough; a question may cover the others' words.
  async saysSame(b) {
    if (this.agent === "claude" || b.q !== null || b.form !== null) return;
    if (this.conv === null) { this.seen = this.t?.status?.state === "working" || none(this.agent, { rows: b.rows, cols: b.is.size[0] }); return; }
    const at = Date.now(), several = this.all.d.holds.several(this.id, this.made).length > 0;
    if (!several) this.only = false;
    if (at - this.seenAt < CALM || (this.seen && b.text === this.seenOn && at - this.seenAt < EVERY)) return;
    Object.assign(this, { seenAt: at, seenOn: b.text });
    if (several) { this.seen = this.only = (await this.all.who({ ...this.at, words: true })).sure; return; }
    // At work its words may have scrolled away, and only at a turn's end another conversation begins.
    const tail = await this.tail();
    if (tail) this.seen = this.all.witnessed(this, b, tail) || this.t?.status?.state === "working";
  }
  // Which conversation it holds, as `live.conv` says it, and whether its question and its line are this chat's. One that's
  // held back and one that nobody can tell are the same, also in how long it takes until that's said.
  away(now) {
    const { holds, ties } = this.all.d, h = holds.at(this.id);
    const other = !this.only && (h?.made !== this.made || h.is === "unknown" || (h.conv ?? null) !== this.conv);
    if (other && h?.made === this.made && h.is === "sure" && ties.may(h.conv, now)) { this.doubt = null; return { conv: h.conv, blank: true }; }
    if (!other && (this.seen || this.now?.ask)) { this.doubt = null; return { conv: null, blank: false }; }
    // Its first conversation is no other one, however long it takes until somebody can tell which it is.
    if (this.conv === null && this.all.isNew(this)) { this.doubt = null; return { conv: null, blank: other }; }
    this.doubt ??= Date.now();
    const said = Date.now() - this.doubt >= DOUBT;
    return { conv: said ? "" : null, blank: other || said };
  }
  // `live` without its mark, or null when it's gone.
  facts(now = this.all.d.gate.look()) {
    const { gate, holds, sessions } = this.all.d, r = this.rec(), at = r && gate.sessionAt(this.id, this.made);
    if (!at) return null;
    const { conv, blank } = this.away(now), t = record(this.t), ask = blank ? null : this.ask, error = t.state === "error" ? (t.seen !== null && t.turn > t.seen ? "finished" : "idle") : null;
    const others = this.conv ? holds.of(this.conv).filter((h) => h.id !== this.id && gate.sessionAt(h.id, h.made)) : [];
    return {
      session: this.id, made: this.made, ws: at.ws, name: r.name, state: ask ? "waits" : error ?? STATES[t.state] ?? "idle", since: t.since, works: this.works(), conv, ask,
      line: blank ? null : this.text, also: others.map((h) => ({ session: h.id, made: h.made, name: sessions.named(h.id)?.name ?? "" })), quick: [...this.all.view.quick()], ...(t.pics && { pics: true }),
    };
  }
  marks() { return Boolean(this.v && !this.v.over && !this.v.changed && this.now); }
  mark() { return this.marks() ? this.v.markOf(this.now.is) : 0; }
  // One word for all that a phone is told beside its marks. When it's another one, it asks again.
  sign(facts) { return facts ? JSON.stringify([facts, this.marks(), this.all.unread.version(this.all.where(this.conv, this))]) : "null"; }
  // For an answer that leaves right now.
  live() {
    const facts = this.facts();
    this.told = this.nudged = this.sign(facts);
    return facts && { ...facts, mark: this.mark() };
  }

  // The events and the nudge, for a line that follows and has its first answer.
  tell(moved = false) {
    if (this.over || !this.out || !this.followed()) return;
    const { d } = this.all, now = d.gate.look();
    if (this.conv ? !d.ties.may(this.conv, now) : !this.empty()) return;
    const facts = this.facts(now), sign = this.sign(facts), at = Date.now();
    if (sign !== this.told && sign !== this.nudged && !d.chats.of(this.line).busy) { this.nudged = sign; d.gate.nudge("chat", this.key, this.line); }
    if (!facts || !this.marks() || this.line.waiting > FULL || this.v.allowed() !== true) return;
    const ask = facts.ask?.no ?? null;
    if (!moved && !this.due && this.event?.ask === ask && this.event.state === facts.state && at - this.event.at < EVERY) return;
    const mark = this.mark();
    if (!mark) return;
    Object.assign(this, { due: false, event: { ask, state: facts.state, at } });
    this.line.say({ event: "chat", conv: this.conv, session: this.id, mark, ask, state: facts.state });
  }
  // Whether it still holds no conversation, for a chat before the first message: one that's held back by now falls silent.
  empty() { const h = this.all.d.holds.at(this.id); return h?.made === this.made && h.is === "none"; }
}

export class ChatLives {
  // gate, ties, holds, sessions, engine, chats, home, log: as in reads.js. lives: live.js's Lives, put there by the worker.
  constructor({ log = () => {}, ...d }) {
    Object.assign(this, { d: { ...d, log }, lives: null, by: new Map(), was: new Map(), seen: new Map(), lookedFor: new Set(), shown: new Set(), started: new Set() });
    this.unread = new Unread({ engine: d.engine, mask });
    this.view = new View({ home: d.home, log });
  }

  // --- for live.js ---

  // Which conversation this session holds at this moment, asked anew: { conv: "<id>" | null, sure }. conv null and sure: it
  // holds none. Not sure: nothing is typed. words: a message goes in, so for Codex, Antigravity and Pi the last words of that
  // conversation have to stand on its screen, too, and Claude's mustn't say that it's just leaving it. by: whoever reads that screen, when it isn't one that stands for it.
  async who({ id, made, conv = null, words = false, by = null }) {
    const no = { conv: null, sure: false }, { engine, holds, ties, chats } = this.d, h = await holds.now(id, made), t = engine.terminals.get(id), agent = agentOf(t);
    if (!agent) return no;
    if (h.is === "none") {
      if (this.unread.pending({ id, made }) || t.status?.state === "working") return no;
      if (agent !== "claude") { const b = await this.screen(id, made, by); if (!b || (b.q === null && !none(agent, { rows: b.rows, cols: b.is.size[0] }))) return no; }
      return { conv: null, sure: true };
    }
    // Two at once: the one the phone names, when its words stand on the screen and those of no other one do. Also when that was seen a
    // moment ago (which()).
    const several = holds.several(id, made), held = several.includes(conv) ? conv : h.is === "sure" ? h.conv : null;
    if (held === null || !ties.may(held)) return no;
    if (held === conv && agent === "claude" && words) return this.stayed({ id, made, conv }, by);
    if (held === conv && agent !== "claude" && (words || several.length)) {
      const tail = (c) => chats.ask("tail", c, {}).then((x) => (Array.isArray(x?.waits) ? x : null), () => null), others = several.filter((c) => c !== conv);
      const [b, mine, ...rest] = await Promise.all([this.screen(id, made, by), tail(conv), ...others.map(tail)]);
      if (!b || !mine || !this.witnessed({ id, made, conv, agent }, b, mine)) return no;
      if (rest.some((x) => !x || says(agent, { rows: b.rows, cols: b.is.size[0] }, x.last) !== null)) return no;
      // Words of this one also stand there when a tool of the other one prints them. Which one works was seen before.
      if (words && others.length && (await this.which({ id, made })) !== conv) return no;
    }
    return { conv: held, sure: true };
  }
  // The same for Claude, whose note named this conversation just now. The note is read again behind each look: it's the first to change.
  async stayed({ id, made, conv }, by) {
    const { holds, ties } = this.d, no = { conv: null, sure: false };
    for (const until = Date.now() + NOTED; ;) {
      const b = await this.screen(id, made, by), h = await holds.now(id, made);
      if (h.is === "unknown" && Date.now() < until) { await wait(APART); continue; } // it may be written this very moment
      if (h.is !== "sure" || !ties.may(h.conv)) return no;
      if (h.conv !== conv || !b || b.q !== null || !leaving(b)) return { conv: h.conv, sure: true };
      if (Date.now() >= until) return no;
      await wait(APART);
    }
  }
  // Which of the conversations a Codex holds at once its screen shows: the one whose last words stand there, when those of no other one do.
  // null: that can't be told. It holds two for up to a minute after /clear and a first message, and after /resume.
  async which({ id, made }) {
    const { chats, engine, holds } = this.d, key = `${id} ${made}`, t = engine.terminals.get(id), convs = holds.several(id, made);
    if (convs.length < 2 || !t) return null;
    const tail = (c) => chats.ask("tail", c, {}).then((x) => (Array.isArray(x?.waits) ? x : null), () => null);
    const [rows, ...tails] = await Promise.all([this.rowsOf(id, made), ...convs.map(tail)]), had = this.seen.get(key), now = new Map();
    if (!rows || tails.some((x) => !x)) return null;
    const screen = { rows }, is = { agent: "codex", screen, front: t.front, turn: t.turn, works: BUSY_IN.has(t.status?.state), alone: false };
    convs.forEach((conv, i) => now.set(conv, witness({ ...is, last: tails[i].last, size: tails[i].size, conv }, had?.get(conv) ?? null)));
    this.seen.set(key, now);
    const ok = convs.filter((c) => now.get(c).ok), others = convs.filter((c, i) => c !== ok[0] && says("codex", screen, tails[i].last) !== null);
    return ok.length === 1 && !others.length ? ok[0] : null;
  }
  // Each second, for those of the workspaces that are on.
  tellTwo() {
    const { engine, gate, holds } = this.d, keys = new Set();
    for (const t of engine.terminals.values()) {
      if (!t.live || agentOf(t) !== "codex" || holds.several(t.id, t.made).length < 2 || !gate.sessionAt(t.id, t.made)) continue;
      const at = { id: t.id, made: t.made }, key = `${t.id} ${t.made}`;
      keys.add(key);
      if (this.lookedFor.has(key)) continue;
      this.lookedFor.add(key);
      this.which(at).catch(() => null).then((conv) => holds.shows(at, conv)).finally(() => this.lookedFor.delete(key));
    }
    for (const key of this.seen.keys()) if (!keys.has(key)) this.seen.delete(key);
  }
  // The rows of a screen, by one that stands for it or by a look of its own.
  async rowsOf(id, made) {
    const b = await this.screen(id, made);
    if (b) return b.rows;
    const w = new Wire(this.d.engine.socket());
    try { await w.connect(); return (await w.read(id)).split("\n"); } catch { return null; } finally { w.close(); }
  }
  // Its screen, by one that stands for it.
  async screen(id, made, by = null) {
    const v = by ?? this.all().find((s) => s.id === id && s.made === made && s.v && !s.v.over)?.v;
    return v?.asked ? v.asked.look().catch(() => null) : null;
  }
  // Whether it asks something at this moment, by its screen: an agent may not say so. null: it can't be told. One look, by whoever
  // stands for it or for this call alone.
  async asking(phone, line, { id, made }) {
    const agent = agentOf(this.d.engine.terminals.get(id)), own = () => this.lives?.with(phone, { session: id, made }, line, false, async (v) => v.asked?.look() ?? null);
    const b = agent && await within(this.screen(id, made).then((x) => x ?? own()).catch(() => null), LATE);
    if (!b?.rows) return null;
    // What that reading says, never its text read anew: where the text alone can't tell (words unsent in a line, say) it took a picture.
    if (b.raw !== undefined) return b.raw !== null || b.form !== null;
    return b.q !== null || isFolded(b.rows) || b.is.report?.state === "blocked";
  }
  // The second witness (chatwitness.js). What it saw is kept for each session, and with another conversation it begins anew.
  witnessed({ id, made, conv, agent }, b, { last, size }) {
    const t = this.d.engine.terminals.get(id), key = `${id} ${made}`, had = this.was.get(key);
    if (!t) return false;
    const is = witness({ agent, screen: { rows: b.rows, cols: b.is.size[0] }, last, size, conv, front: t.front, turn: t.turn, works: BUSY_IN.has(t.status?.state), alone: this.d.holds.of(conv).length === 1 }, had?.conv === conv ? had.is : null);
    this.was.set(key, { conv, is });
    return is?.ok === true;
  }

  // The question as this line would be given it right now, from a screen read just before: { no, id, keys, why, k, stops },
  // or null when nothing is asked.
  async askOf(line, { id, made, conv = null }, seen) {
    const s = this.by.get(line)?.all.get(`${id} ${made}`);
    if (!s || s.over || s.conv !== conv) return null;
    const ask = await s.makes(seen, s.shown);
    return ask && { no: ask.no, id: ask.q.id, keys: ask.keys, why: ask.why, k: ask.k, stops: ask.stops };
  }

  // A phone's message went in: it stands in `unread` under n until the conversation has it.
  went(phone, session, message) { this.unread.went(phone, session, message); for (const s of this.all()) if (s.id === session.id) s.wake(); }

  // --- one that a phone started (start.js) ---

  // It's an agent's first moment, so it goes on with no conversation of before. app: as starts.js names it. Only of these is it
  // ever known which conversation they hold (holds.js): any other one's chat would stay an empty one for good.
  starts({ id, made }, app) { if (Object.values(NAMES).includes(app)) this.started.add(`${id} ${made}`); this.d.engine.tell(); }
  // Whether that's all there is to know of it: nothing says yet which conversation it holds, but it has said nothing of itself, or its
  // first message isn't in one yet. Then its chat is an empty one with that message, for whoever reads it. Nothing is typed by this: who() asks for more.
  isNew({ id, made }) {
    const t = this.started.has(`${id} ${made}`) ? this.d.engine.terminals.get(id) : null;
    return Boolean(t?.live && t.made === made && (!t.status?.state || this.unread.pending({ id, made })));
  }

  // --- for chats.js ---

  // Whether a phone's first message went into this session a moment ago: then nobody knows yet which conversation it holds, whoever's it is.
  begun({ id, made }) { const l = this.lives; return Boolean(l) && l.now() - (l.firsts.get(`${id} ${made}`) ?? -Infinity) < BEGUN; }

  all() { return [...this.by.values()].flatMap((l) => [...l.all.values()]); }
  of(line) {
    let l = this.by.get(line);
    if (!l) { this.by.set(line, (l = { all: new Map(), cur: null, named: null, conv: null, nudged: null })); line.onEnd(() => { for (const s of [...l.all.values()]) s.stop(); this.by.delete(line); }); }
    return l;
  }
  gone(s) { const l = this.by.get(s.line), key = `${s.id} ${s.made}`; if (l?.all.get(key) === s) l.all.delete(key); if (l?.cur === s) l.cur = null; if (!this.all().some((x) => x.id === s.id && x.made === s.made)) this.was.delete(key); }
  where(conv, session) { return { conv, sessions: conv ? this.d.holds.of(conv) : [{ id: session.id, made: session.made }] }; }

  // The session that stands for a conversation: the one that was named, while an agent is in it, else of those that hold it
  // the one used last. Whoever stands already stays while it works or asks,
  // and when nobody holds it any more: after /clear that one says which it holds now. null: none, so it can only be read.
  pick(conv, named, cur = null) {
    const { gate, engine, holds } = this.d, there = (s) => { const t = engine.terminals.get(s.id); return Boolean(t?.live && t.made === s.made && agentOf(t) && gate.sessionAt(s.id, s.made)); };
    if (conv?.includes("/")) return null; // a sub-agent has no line of its own
    if (named && there(named)) return named;
    if (!conv) return null;
    const list = holds.of(conv).filter(there);
    if (!list.length) return cur?.conv === conv && there(cur) ? cur : null;
    const mine = list.find((s) => s.id === cur?.id && s.made === cur.made);
    if (mine && BUSY_IN.has(engine.terminals.get(mine.id).status?.state)) return mine;
    return list.sort((a, b) => (engine.terminals.get(b.id).at ?? 0) - (engine.terminals.get(a.id).at ?? 0))[0];
  }
  // Before the process is asked: the stand for this call, read already, for a second at most. news: the call for the newest
  // end, which is what's followed. named: { id, made } or null. show: the id of a question. Gives { stand }.
  async stand(line, phone, { conv, named, news, show = null }) {
    const l = this.of(line), at = this.pick(conv, named, l.cur), key = at && `${at.id} ${at.made}`;
    let s = at && l.all.get(key);
    if (at && (!s || s.over || s.conv !== conv)) {
      const loose = [...l.all.values()].filter((x) => x !== s && x !== l.cur).sort((a, b) => a.called - b.called);
      for (const x of loose.slice(0, Math.max(0, loose.length - LOOSE + 1))) x.stop();
      s?.stop();
      s = new Stand(this, line, phone, at, conv, agentOf(this.d.engine.terminals.get(at.id)));
      l.all.set(key, s);
    }
    if (news) Object.assign(l, { cur: s, named, conv, nudged: null });
    if (!s) return { stand: null };
    s.called = Date.now();
    await within(s.ready, FIRST);
    if (typeof show === "string") await s.show(show);
    return { stand: s };
  }
  // What stands open after Show in the question that leaves with `live`, or null: with the next answer too, when the one Show
  // was tapped for never left. Once for each question and phone, so it's asked again when it's written down (opens()).
  opened(s, live) {
    const { shown = null } = s?.now ?? {}, id = shown && live?.ask?.no === shown.no ? `${s.phone.id} ${s.id} ${s.made} ${shown.id}` : null;
    return id && !this.shown.has(id) ? { of: "step", ask: id, on: shown.locks.join(", ") } : null;
  }
  opens(id) {
    if (this.shown.has(id)) return false;
    this.shown.add(id);
    if (this.shown.size > 500) this.shown.delete(this.shown.values().next().value);
    return true;
  }
  // The answer has left: from here on its events go.
  left(s, ok) { if (!s || s.over) return; if (ok) s.out = true; else s.told = null; s.tell(); s.wake(); }
  // Each second: whether another session, or none, would stand for what's followed now.
  look() {
    this.unread.look();
    if (this.d.engine.state === "running") for (const key of this.started) { const [id, made] = key.split(" "), t = this.d.engine.terminals.get(id); if (!t?.live || String(t.made) !== made) this.started.delete(key); }
    this.tellTwo();
    for (const { line, key } of this.d.chats.follows()) {
      const l = this.by.get(line);
      if (!l || (l.conv ?? `${l.named?.id} ${l.named?.made}`) !== key || this.d.chats.of(line).busy) continue;
      const at = this.pick(l.conv, l.named, l.cur), now = at ? `${at.id} ${at.made}` : "none", was = l.cur ? `${l.cur.id} ${l.cur.made}` : "none";
      if (now === was) { l.nudged = null; continue; }
      if (l.nudged === now) continue;
      l.nudged = now;
      this.d.gate.nudge("chat", key, line);
    }
  }
  stop() { for (const s of this.all()) s.stop(); this.was.clear(); this.seen.clear(); }
}
