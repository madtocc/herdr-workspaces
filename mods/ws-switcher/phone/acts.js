// What a phone does to a session: a press and a paste; answers, messages and Interrupt are in tell.js. Each goes in once or
// not at all, and the phone is told which.
//
// Everything that acts on one session, from all phones, waits in one queue, in the order in which it came (live.js turn()).
// Each asks the engine first how the session
// stands and then, in the same turn of the loop, checks and types. Behind it goes a second question on the same
// connection: its answer means that the engine has the bytes. Nothing of what's typed is ever kept, logged or put into
// an error.

import { knows } from "./asks.js";
import { wrong, moved, agree } from "./asked.js";

const HOUR = 3600000;
export const AGE = 8000;         // a mark older than that says nothing about the screen any more
const NUMBERS = 1000;      // outcomes kept for one phone
export const LONGEST_PASTE = 512 * 1024;
const HOLD = 150;          // ms: how long an Enter holds up what's behind it

// Why a press isn't typed, as the phone hears it (REFUSED), and the same for an outcome.
export const WHY = { late: 1, question: 2, program: 3, typing: 4, behind: 5, undrawn: 6, unwhole: 7, conversation: 8 };
export const WORD = { [WHY.late]: "late", [WHY.question]: "question", [WHY.program]: "program", [WHY.typing]: "typing", [WHY.behind]: "refused", [WHY.undrawn]: "late", [WHY.unwhole]: "late", [WHY.conversation]: "conversation" };
export const notIn = (why) => ({ is: "not-in", why });

// One after another for each session.
export class Queues {
  constructor() { this.last = new Map(); }
  run(key, fn) {
    const mine = (this.last.get(key) ?? Promise.resolve()).then(fn);
    const quiet = mine.then(() => {}, () => {});
    this.last.set(key, quiet);
    quiet.then(() => { if (this.last.get(key) === quiet) this.last.delete(key); });
    return mine;
  }
}

// The numbers a phone gave to what it sent, and what became of each. In memory only.
export class Numbers {
  constructor(now = Date.now) { Object.assign(this, { now, began: now(), by: new Map() }); }
  of(phone) {
    const m = this.by.get(phone) ?? new Map(), old = this.now() - HOUR;
    this.by.set(phone, m);
    for (const [n, x] of m) { if (x.at >= old && m.size <= NUMBERS) break; m.delete(n); }
    return m;
  }
  static good(n) { return typeof n === "string" && /^[0-9a-f]{16}$/.test(n); }
  // Does it, unless the number was there before: then it's the same outcome, and nothing is typed.
  take(phone, n, fn) {
    const m = this.of(phone), had = m.get(n);
    if (had) return had.said ?? Promise.resolve(notIn("refused"));
    const said = Promise.resolve().then(fn).catch(() => ({ is: "unsure" })), x = { at: this.now(), said, over: false };
    m.set(n, x);
    said.then(() => { x.over = true; });
    return said;
  }
  // Whether it was there before and its end isn't known yet.
  awaited(phone, n) { const had = this.of(phone).get(n); return Boolean(had?.said) && !had.over; }
  // What became of it. One that never came is burned, so if it's still on its way it can't go in later. up: how long this
  // program has been running, when it's younger than its memory: what was sent before that, it can't tell.
  async ask(phone, n) {
    const m = this.of(phone), had = m.get(n);
    if (had?.said) return had.said;
    if (!had) m.set(n, { at: this.now(), said: null });
    const up = this.now() - this.began;
    return { is: "never", ...(up < HOUR ? { up } : {}) };
  }
}

// Why something with this mark can't go in at this moment, or null. is: how the engine says the session stands, asked just
// now, and front: what `ps` said is in front of it at the same time. live: live.js. agent(live, mark, is): what a call asks
// of an agent's session (null: it may); without it nothing is typed there. key: a press's bytes (gone(), below). Nothing may
// wait between this and the write.
export function whyNot(live, mark, is, front, agent = null, key = null) {
  const other = gone(live, is, front, key);
  if (other !== null) return other;
  if (live.agent !== null && !agent) return WHY.typing;
  if (live.refused !== null) return WHY.behind;
  const m = live.marks.get(mark);
  if (!m) return live.marks.old(mark) ? WHY.late : WHY.unwhole;
  const age = live.all.now() - m.at;
  if (!(age >= 0 && age <= AGE)) return WHY.late;
  // Also a mark of an agent that was started anew since: a session that isn't open is opened afresh by each call.
  if (m.start !== live.start || !m.whole || live.anew(m.ran)) return WHY.unwhole;
  if (mark <= live.deaf) return WHY.behind;
  return live.agent !== null ? agent(live, mark, is) : null;
}

// Whether this mark is too old by now, for what goes on typing after its first key.
export const old = (live, mark) => { const m = live.marks.get(mark), age = m ? live.all.now() - m.at : -1; return !(age >= 0 && age <= AGE); };

// Whether the engine says that it's another session or program than the phone has open, or none any more. An agent's also
// when another process is in front: it may have been started anew.
const another = (live, is) => !is.live || is.pid !== live.pid || is.made !== live.made || live.anew(is.front) || !live.still(is, live.named) || live.changed;
// The same for an agent that may have ended just now: the engine still names it for up to half a second.
export const ended = (live, is) => another(live, is) || (is.front !== null && !alive(is.front));
// Ctrl C as the one byte it is, with nothing behind it.
const stopsIt = (key) => key.length === 1 && key[0] === 0x03;
// Whether it's another one, by `ps` too, or typing is stopped. key: the bytes of a press, and only of a press. The engine is
// up to half a second behind, so in a plain terminal, with no agent in front, two of them needn't wait for it: Ctrl C, which
// says yes to nothing and has to stop a loop of short programs, and any key while the session's own shell stands at its
// prompt (front.prompt, live.js stand()). Into a program that has just begun nothing else goes: it may be an agent that
// neither knows yet.
export function gone(live, is, front, key = null) {
  if (another(live, is)) return WHY.program;
  if (live.agent === null && front?.agent) { live.began(front.agent); return WHY.program; } // the engine doesn't know it yet, or not at all
  // The engine names no program when it can't read one (a root shell's, say): then there's nothing to compare.
  const sure = live.agent === null && key !== null && (stopsIt(key) || front?.prompt === true);
  if (!front || (is.front !== null && front.group !== is.front && !sure)) return WHY.program;
  // With no front named by the engine, `ps` still sees an agent that was started anew.
  if (live.anew(is.front ?? front.group)) return WHY.program;
  // For up to half a second it still names an agent that has just ended.
  if (live.agent !== null && ((live.named === null && front.agent !== live.agent) || !alive(is.front ?? front.group))) return WHY.program;
  if (live.talk && live.talk.other !== null) return live.talk.other;
  return live.all.typing().ok ? null : WHY.typing;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// What an act out of a chat asks beside all this (live.talk, for as long as it has the session to itself): that the session
// still holds the conversation the phone shows and, for an answer, that its question can be answered and is word for word
// what this phone was given. all: live.js Lives. a: what the call says. other: why it can't go in, as of the last look, which
// gone() says wherever it's asked for the program.
// TRIES: looks until a screen stands still. SETTLED: ms until an agent's own note names a conversation begun just now. FIRST:
// so long after a first message nobody waits for that: the session holds a conversation, whatever is known of it.
const TRIES = 6, SETTLED = 600, FIRST = 5000;
// A sign that turns, in the first column. Nothing of a question stands there with one.
const TURNING = /^(?:[*·✻✽✶✳✢\u2800-\u28ff] |• Working \()/;
export class Talk {
  constructor(all, line, name, a) { Object.assign(this, { all, chat: all.chat, line, name, a, live: null, other: WHY.conversation, asked: 0 }); }
  get key() { return `${this.a.session} ${this.a.made}`; }
  get session() { return { id: this.a.session, made: this.a.made, conv: this.a.conv }; }
  // Whether the session holds that conversation, or none for conv null: true, false, or null when it can't be told. words:
  // also by what stands on the screen, which only a message and /compact need: an answer's own question stands there. by: the screen is read by
  // the one this act began on, which goes on when its line has dropped and the stand is closed.
  async holds(words = this.name === "message" || this.name === "compact") {
    if (this.a.conv === null && this.all.now() - (this.all.firsts.get(this.key) ?? -Infinity) < FIRST) return false;
    try {
      const w = await this.chat.who({ ...this.session, words, by: this.live });
      return w?.sure !== true ? null : (w.conv ?? null) === this.a.conv;
    } catch { return null; }
  }
  async look() { this.other = await this.holds() ? null : WHY.conversation; }
  // Whether that reading is what the phone was given, made anew from it.
  async given(now) {
    const { k, q } = this.a;
    if (typeof k !== "string" || !k) return false;
    try { const ask = await this.chat.askOf(this.line, this.session, now); return ask?.keys === true && ask.k === k && ask.id === q; } catch { return false; }
  }
  // live.js stand(). The screen is always looked at last. An answer's question takes a while to be made, so then it has to
  // be the same screen still. With words of one's own the question changes as they go in: it's asked for before the first key.
  async stand(live) {
    this.other = WHY.conversation;
    if (this.name !== "answer" || (this.a.own !== undefined && this.asked > 0)) {
      const [front] = await Promise.all([live.front.look(), this.look()]), now = await live.asked.look();
      return { is: now.is, front, now };
    }
    this.asked++;
    for (let was = await live.asked.look(), i = 1; ; i++) {
      const [front, given] = await Promise.all([live.front.look(), this.given(was), this.look()]), now = await live.asked.look();
      const still = unmoved(was, now);
      if (this.other === null && (!given || (!still && i === TRIES))) this.other = WHY.question;
      if (still || this.other !== null) return { is: now.is, front, now };
      was = now;
    }
  }
  // Its Enter was pressed.
  entered() {
    if (this.a.conv !== null) return;
    const { all } = this, now = all.now();
    for (const [key, at] of all.firsts) if (now - at >= FIRST) all.firsts.delete(key);
    all.firsts.set(this.key, now);
  }
  // Whether a message that went in just now (at) is in that conversation: right after /clear or /resume an agent's own note
  // still names the one from before, so it's asked for a while longer, and any other one meanwhile means no. With conv null
  // the session holds one now, and that's what the message was for.
  async stays(at) {
    if (this.a.conv === null) return true;
    for (;;) {
      await new Promise((r) => setTimeout(r, SETTLED / 4));
      const holds = await this.holds(false), over = Date.now() - at;
      if (holds === false || over >= 2 * SETTLED) return holds === true;
      if (holds && over >= SETTLED) return true;
    }
  }
}
const unmoved = (a, b) => agree(a, b) && a.came === b.came && a.is.size.join() === b.is.size.join() && a.rows.length === b.rows.length && a.rows.every((r, i) => r === b.rows[i] || (TURNING.test(r) && TURNING.test(b.rows[i])));

// Whether nothing of this phone may go in any more. Asked right before each write, with nothing to wait for in between.
export function barred(live) { return live.over || live.line.over || away(live); }
// The same for what's finished also after the phone's line ended.
export function away(live) {
  const word = live.all.refuses(live.phone.id);
  if (word && !live.over) { live.line.cut(word); live.leave(null); }
  return Boolean(word);
}

// Whether an agent's session still asks what it did at this mark, or still nothing. now, how: asked.js.
export const meant = (live, mark, now, how) => wrong(live.marks.get(mark)?.asked, now, { keys: live.all.pressed.count(live.key), turns: live.all.turned.count(live.key) }, how);

// Under a question one press is one key: one sign, or one of these sequences (arrows, Home, End, the page keys, Insert,
// Delete, Shift+Tab, and a key by its number, also with what Shift makes of it and whether it was pressed or let go). A second
// key in it would answer what comes behind the first. Only in the line for own words it may be more signs, but nothing that
// ends or leaves that line. With nothing asked (q null) an Enter may be the last key only: what it opens nobody has seen.
/* eslint-disable no-control-regex */
const SEQUENCE = /^\x1b(?:\[(?:1;\d{1,3}(?::[1-3])?)?[ABCDHF]|\[Z|O[ABCDHF]|\[[2356](?:;\d{1,3}(?::[1-3])?)?~|\[\d{1,6}(?::\d{0,6}){0,2}(?:;\d{1,3}(?::[1-3])?)?u)$/, SIGNS = /^[^\x00-\x1f\x7f-\x9f]+$/;
const ENTER = /[\r\n]|\x1bOM|\x1b\[(?:13|57414)(?:[:;][\d:;]*)?u/, WHEEL = /\x1b\[<6[45];\d/, TURNS = /^(?:\x1b\[<6[45];\d{1,4};\d{1,4}M)+$/;
/* eslint-enable no-control-regex */
// Where a turn happens is said here and not by the phone: should an agent take the signs one by one after all, because the
// question that opened just now has the mouse off, none of them is a 1, 2 or 3, which would answer the question behind it.
const placed = (said) => Buffer.from(said.replace(/;\d+;\d+M/g, ";9;9M"));
const textOf = (bytes) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; } };
// One sign may be made of several (a heart in colour, a vowel on its letter). With a plain letter or a digit among them it
// isn't one: a program may take that one alone. It's looked at as it came, because that's how it's typed: a letter whose
// accent comes apart is a plain letter first. Phones send it joined.
const split = new Intl.Segmenter("en", { granularity: "grapheme" });
const oneSign = (s) => [...s].length === 1 || (SIGNS.test(s) && !/[ -~]/.test(s) && [...split.segment(s)].length === 1);
export function goesIn(q, bytes) {
  const s = textOf(bytes);
  if (s === null) return false;
  if (q === null) { const m = ENTER.exec(s); return !m || m.index + m[0].length === s.length; }
  return oneSign(s) || SEQUENCE.test(s) || (q.line !== null && SIGNS.test(s));
}
// Esc and Ctrl C, for an agent that isn't known here, while it says that it works. Its screen may change all the time, and
// neither of them says yes to anything.
const stops = (live, now, bytes) => bytes.length === 1 && (bytes[0] === 0x1b || bytes[0] === 0x03) && !knows(live.agent) && now.is.report?.state === "working";

// After an Enter with nothing asked: what it opens would get the next key before anybody has seen it. So what's behind it
// waits, and always this long: what changes on the screen meanwhile may as well be a letter typed before, or an answer that
// goes on. A question that an agent draws later than that can still get the next key.
export const drawn = () => new Promise((r) => setTimeout(r, HOLD));

// One press: TYPED, REFUSED, or nothing when the line ends first. It never waits for a phone.
export async function press(live, n, mark, bytes) {
  if (live.over) return;
  // Behind a refused one nothing is asked: a hundred stuck keys are refused at once.
  if (live.refused !== null) return live.refuse(n, WHY.behind);
  await live.sure();
  // The wheel answers nothing, so keys before it don't hold it up, but it goes only to an agent that asked for the mouse, and
  // only while the question is the mark's: for another agent, or in a question that opened just now, the same signs may be an
  // Esc and digits.
  const said = live.asked ? textOf(bytes) ?? "" : "", wheel = WHEEL.test(said);
  const T = await live.typist(), mouse = wheel && takesWheel(await live.snapshot().catch(() => Buffer.alloc(0))), { is, front, now } = await live.stand(!stopsIt(bytes));
  if (barred(live)) return;
  const turns = Boolean(now) && mouse && TURNS.test(said), free = turns || (Boolean(now) && stops(live, now, bytes));
  const why = whyNot(live, mark, is, front, (_live, m) => (turns ? moved(live.marks.get(m).asked, now) : free ? null : meant(live, m, now)), bytes);
  if (why !== null) return live.refuse(n, why);
  if (now && !free && ((wheel && !mouse) || !goesIn(now.q, bytes))) return live.refuse(n, WHY.question);
  const may = live.allowed();
  if (may === undefined) return live.refuse(n, WHY.late);
  if (!may || !T.write(turns ? placed(said) : bytes)) return; // the line ends, and that says it
  if (now?.q) live.all.went(live.key, now.text, turns);
  const then = await live.wire.get(live.session);
  if (!then.live || then.pid !== live.pid || T.over) return live.leave("finished");
  live.typed(n, TURNS.test(textOf(bytes) ?? ""));
  if (now?.q === null && ENTER.test(said)) await drawn();
}

// Line ends as one sign, and no other control sign but Tab: nothing in a paste can end it early or press a key. What's
// behind the last line is left out, so its last line doesn't run by itself.
// eslint-disable-next-line no-control-regex
export const clean = (text) => text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").replace(/\n+$/, "");

// As an agent's first words: with a dash in front they'd be a flag, and a ! may be a line for its shell.
export const plain = (text) => (/^[-!]/.test(text) ? ` ${text}` : text);

// What the program asked its terminal for, from a whole picture of it: the numbers of what's on.
function modes(picture) {
  const on = new Set();
  for (const m of picture.toString("latin1").matchAll(/\x1b\[\?([\d;]+)([hl])/g)) for (const n of m[1].split(";")) if (m[2] === "h") on.add(n); else on.delete(n); // eslint-disable-line no-control-regex
  return on;
}
// Whether it marks pastes, and whether it takes the wheel as ESC[<64;x;yM: the mouse is on, in that way of writing it.
export const marksPastes = (picture) => modes(picture).has("2004");
export function takesWheel(picture) { const on = modes(picture); return on.has("1006") && ["1000", "1002", "1003"].some((n) => on.has(n)); }

// A paste: an outcome. lines: the person said yes to typing several lines into a program that doesn't mark pastes. An agent
// never gets them like that.
export async function paste(live, { mark, text, lines }) {
  const said = clean(text);
  if (!said || live.refused !== null) return notIn("refused");
  let T, is, front, now, marks;
  try {
    await live.sure();
    T = await live.typist();
    marks = marksPastes(await live.snapshot());
    ({ is, front, now } = await live.stand());
  } catch { return notIn("late"); } // nothing was typed yet
  if (barred(live)) return notIn("late");
  const why = whyNot(live, mark, is, front, (_live, m) => meant(live, m, now));
  if (why !== null) return notIn(WORD[why]);
  if (now?.q && now.name !== "unknown" && now.q.line === null) return notIn("question"); // there's no line for it
  if (!marks && said.includes("\n") && (now || lines !== true)) return notIn("lines");
  if (!marks && now?.q && !goesIn(now.q, Buffer.from(said))) return notIn("question"); // each of its signs is a key
  if (!live.allowed() || !T.write(Buffer.from(marks ? `\x1b[200~${said}\x1b[201~` : said.replaceAll("\n", "\r")))) return notIn("late");
  if (now?.q) live.all.went(live.key, now.text);
  try {
    const then = await live.wire.get(live.session);
    return then.live && then.pid === live.pid && !T.over ? { is: "in" } : { is: "unsure" };
  } catch { return { is: "unsure" }; }
}
