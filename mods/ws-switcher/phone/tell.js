// What a phone tells an agent: an answer to what it asks, a message, and Interrupt. Each is an outcome (acts.js): `in`,
// `not-in` (nothing was typed), `stands` (the words stand in the agent's line and weren't sent) or `unsure`.
//
// Each step is one key or one paste. Right before it the screen is read, and it goes in only if that's still the screen the
// step was made for; behind it the screen is read until it holds still. Anything unexpected ends it there, with nothing
// more typed. How each agent takes an answer was tried with the versions asks.js names.

import { knows, lineOf, atItsEnd, visible } from "./asks.js";
import { readPicture } from "./picture.js";
import { agree, same } from "./asked.js";
import { takes, withPictures } from "../picfacts.js";
import { WHY, WORD, notIn, gone, ended, meant, barred, away, old, clean, marksPastes, drawn } from "./acts.js";

export const LOOK = 50, HOLDS = 1000; // ms: between two looks, and until nothing counts as "it did nothing"
const MOST = 3000;                    // and at most
export const GAP = 200;               // between a message's text and its Enter, as Herdr itself does it
export const ENTER = "\r";
const TAB = "\t", UP = "\x1b[A", DOWN = "\x1b[B", STASH = "\x13", ESC = "\x1b", STOPS = 5000;
const STAYS = 500;                          // how long a question right behind an answer is watched
const IN = { is: "in" }, UNSURE = { is: "unsure" }, STANDS = (why) => ({ is: "stands", why });

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (s) => s.replace(/\s+/g, "");
export const pasted = (text) => `\x1b[200~${text}\x1b[201~`;

// The keys and pastes of one answer to what the phone saw at `mark`. late: the next one wasn't typed because that mark is
// too old by now.
class Hand {
  constructor(live, T, mark) { Object.assign(this, { live, T, mark, late: false }); }
  // now: what was seen with nothing to wait for since. false: the line is over.
  write(bytes, now) {
    if (!this.live.allowed() || !this.T.write(Buffer.from(bytes))) return false;
    this.live.all.went(this.live.key, now.text);
    return true;
  }
  // The same, if the screen is still `was`.
  async next(bytes, was) {
    const { is, front, now } = await this.live.stand();
    if (barred(this.live) || gone(this.live, is, front) !== null || !same(was, now) || was.reports !== now.reports) return false;
    this.late = old(this.live, this.mark);
    return !this.late && this.write(bytes, now);
  }
  // The screen once it holds still: another one than `was`, or still that one after a while. null: it doesn't. Also when the
  // phone has left meanwhile: it asks later what became of it.
  async after(was) {
    let a = null;
    for (const from = Date.now(); Date.now() - from < MOST;) {
      await wait(LOOK);
      const b = await this.live.asked.look();
      if (a && agree(a, b) && (!same({ ...was, count: b.count }, b) || Date.now() - from >= HOLDS)) return b;
      a = b;
    }
    return null;
  }
  // Types it and looks: what came of it, or null.
  async step(bytes, was) { return await this.next(bytes, was) ? this.after(was) : null; }
}

// Whether the question `was` is answered: something else is asked, or nothing. On a screen that can't be read only the
// agent's own word tells, that it works again.
const answered = (was, now) => Boolean(now) && now.name !== was.name && (now.name !== "unknown" || (now.is.report?.state === "working" && was.is.report?.state !== "working"));
// What that means for the phone. Someone at the Mac may have answered `was` in the moment before the agent drew it: then
// this key goes to the next question, which the phone never had. So it's not said to be in when one came and went, by the
// agent's own word or, when one stands there now, by what's seen of it for a moment more.
async function taken(live, was, now) {
  if (!answered(was, now) || ended(live, now.is)) return UNSURE; // one that ends takes its question along
  const next = now.q !== null && now.name !== "unknown"; // on that one it works, or it wouldn't count as answered
  if (now.came - was.came > (next ? 1 : 0)) return UNSURE;
  for (const by = Date.now() + STAYS; next && Date.now() < by;) {
    await wait(LOOK);
    const b = await live.asked.look();
    if (b.name !== now.name || b.count !== now.count || b.came - was.came > 1 || ended(live, b.is)) return UNSURE;
  }
  return IN;
}
// Whether that's still the same question, and not another one with the same words.
const on = (now, was) => Boolean(now?.q) && now.q.id === was.q.id && now.count === was.count && now.reports === was.reports;
const sameTicks = (a, b) => JSON.stringify(a?.options.map((o) => o.ticked)) === JSON.stringify(b.options.map((o) => o.ticked));
const at = (q) => q.options.findIndex((o) => o.picked);

// To an option by the arrows, one row at a time and each one looked at.
async function moves(hand, now, to) {
  for (let i = at(now.q); i !== to; i = at(now.q)) {
    const next = i + Math.sign(to - i), then = i < 0 ? null : await hand.step(to > i ? DOWN : UP, now);
    if (!on(then, now) || at(then.q) !== next) return null;
    now = then;
  }
  return now;
}
async function enters(hand, now) { return taken(hand.live, now, await hand.step(ENTER, now)); }

// An option by its number, or by the arrows where numbers do nothing. A number is one key and nothing follows it: when the
// same words stand there again afterwards, that may be the next question.
async function picks(hand, agent, now, i, first) {
  const q = now.q;
  if (agent === "pi") {
    const there = i === at(q) ? now : await moves(hand, now, i);
    return there ? enters(hand, there) : UNSURE;
  }
  if (!first(String(i + 1))) return notIn("late");
  const then = await hand.after(now);
  if (q.kind === "ticks" && on(then, now)) return then.q.options[i].ticked !== q.options[i].ticked ? IN : UNSURE;
  return taken(hand.live, now, then);
}
// Words of one's own: the row for them is opened, the words go in whole, and Enter only when they stand there.
async function says(hand, agent, now, i, text, first) {
  const was = now, { q } = was;
  if (q.line === null) {
    if (agent === "pi") { now = i === at(q) ? now : await moves(hand, now, i); now = now && await hand.step(ENTER, now); }
    else if (agent === "codex") { now = i === at(q) ? now : await moves(hand, now, i); now = now && await hand.step(TAB, now); }
    else { if (!first(String(i + 1))) return notIn("late"); now = await hand.after(now); }
    if (!on(now, was) || now.q.line !== "") return UNSURE;
    if (!await hand.next(pasted(text), now)) return UNSURE;
  } else if (!first(pasted(text))) return notIn("late");
  const then = await hand.after(now);
  if (!on(then, was) || bare(then.q.line ?? "") !== bare(visible(text))) return on(then, was) && then.q.line ? STANDS("changed") : UNSURE;
  if (!await hand.next(ENTER, then)) return hand.late ? STANDS("late") : UNSURE;
  return taken(hand.live, then, await hand.after(then));
}
async function submits(hand, agent, now, first) {
  const { q } = now;
  if (q.submit.picked) { if (!first(ENTER)) return notIn("late"); return taken(hand.live, now, await hand.after(now)); }
  if (agent !== "claude") return notIn("keys");
  if (!first(TAB)) return notIn("late");
  const then = await hand.after(now);
  if (q.submit.label === "Next") return taken(hand.live, now, then); // one of several: Tab goes on, with these ticks
  return on(then, now) && then.q.submit?.picked && sameTicks(q, then.q) ? enters(hand, then) : UNSURE;
}

// What the connection waits for when the phone leaves: until it's known what became of this, and of what came before it.
export function seen(live, said) { live.proof = Promise.allSettled([live.proof, said]).then(() => {}); return said; }

// q: the id of the question the phone shows. Then one of: option, its number; own, words of one's own; submit, for ticks.
// from: "alert" was pressed under what an alert said, maybe long ago: only for the asking it was made of (s, asking.js).
// Once the phone has left, nothing more of it is typed (next()), but what became of it is still seen.
export const answer = (live, args) => seen(live, answers(live, args));
async function answers(live, { mark, q: id, option = null, own = null, submit = false, from, s: asking }) {
  const agent = knows(live.agent);
  if (live.agent === null) return notIn("question");
  if (!agent) return notIn("agent");
  let T, s;
  try { await live.sure(); T = await live.typist(); s = await live.stand(); } catch { return notIn("late"); } // nothing was typed yet
  if (barred(live)) return notIn("late");
  // Whether it begins with a number. Enter, Tab and the arrows go by the highlight, and a turn of the wheel may still move that.
  const { now } = s, number = agent !== "pi" && !submit && (own === null || (agent !== "codex" && now.q?.line === null));
  const why = live.whyNot(mark, s.is, s.front, (_live, m) => meant(live, m, now, { looks: false, turns: !number }));
  if (why !== null) return notIn(WORD[why]);
  if (!now.q || !now.q.id || now.q.id !== id) return notIn("question");
  if (from === "alert" && asking !== live.all.askings.of(live.session, now.is, live.all.questions(live.session))) return notIn("question");
  const { q } = now, hand = new Hand(live, T, mark), i = q.options.findIndex((o) => o.own), n = q.options.findIndex((o) => o.n === option);
  const first = (bytes) => hand.write(bytes, now); // nothing was waited for since the look, so it isn't looked at again
  try {
    if (q.held) return notIn("line-full");       // Claude wants its line sent or cleared before it takes an answer
    // An answer names its row, but a tick is turned round, and what's submitted are the ticks: they have to be the phone's.
    if (q.kind === "ticks" && !sameTicks(live.marks.get(mark)?.asked?.q, q)) return notIn("question");
    if (submit) return q.submit && q.line === null ? await submits(hand, agent, now, first) : notIn("question");
    if (own !== null) {
      const text = clean(own).replace(/\n+/g, " ").trim();
      if (!text) return notIn("refused");
      if (i < 0 || !q.options[i].own || q.kind !== "choice" || q.title === "Queued follow-up inputs") return notIn("keys"); // not known how
      if (q.line) return notIn("line-full");
      return await says(hand, agent, now, i, text, first);
    }
    if (n < 0) return notIn("question");
    if (q.line !== null) return notIn("line-open"); // a digit is a letter there
    if ((q.options[n].own && agent !== "codex") || (agent !== "pi" && n > 8)) return notIn("keys");
    return await picks(hand, agent, now, n, first);
  } catch { return UNSURE; }
}

// The bytes of a session's own key for sending or stopping, where it names one that's known here.
export function keyOf(name, usual) {
  if (name === null) return usual;
  const n = name.toLowerCase(), c = /^ctrl\+([a-z])$/.exec(n);
  return { enter: ENTER, return: ENTER, tab: TAB, esc: ESC, escape: ESC }[n] ?? (c ? String.fromCharCode(c[1].charCodeAt(0) - 96) : null);
}
// The row for messages and the screen it was read on: { now, line, end, marks, picture }. line: asks.js lineOf(), end: atItsEnd(). null: it doesn't hold
// still, or something is asked.
export async function lineNow(live) {
  for (let i = 0; i < 5; i++) {
    const a = await live.asked.look();
    if (a.q !== null) return { now: a, line: null, end: false, marks: false };
    const bytes = await live.snapshot(a.is.size), picture = readPicture(bytes, a.is.size), b = await live.asked.look();
    if (a.text === b.text) return { now: b, line: picture && lineOf(live.agent, picture), end: Boolean(picture) && atItsEnd(live.agent, picture), marks: marksPastes(bytes), picture };
  }
  return null;
}

// onto: what to do when the line holds text already. null: say so, both: behind it, aside: put that text away (Claude).
// alone: nobody pressed Send just now (back.js), so someone at the Mac may begin to type behind it: Enter is pressed only
// when nothing but this text stands in the line.
// pics: pictures that go with it, get(pic) one of them as picput.js has it, or null. They're a part of the text (picfacts.js),
// so all of it goes in or nothing does.
export async function message(live, { mark, text, onto = null, pics = null, alone = false }, { done, get = () => null }) {
  const agent = knows(live.agent), brings = Boolean(pics?.length), files = brings && takes(agent) ? pics.map((p) => get(p)?.file ?? null) : [];
  if (brings && !takes(agent)) return notIn("no-pictures");
  if (!agent) return notIn("agent");
  const lacks = () => pics.filter((p, i) => !files[i] || get(p)?.file !== files[i]), without = (list) => ({ ...notIn("pictures"), pics: list });
  if (brings && lacks().length) return without(lacks());
  // Behind a name it would open a list, and Enter would only pick from that.
  let said = clean(brings ? withPictures(agent, text, files) : text), free;
  if (brings || /(^|\s)@\S*$/.test(said)) said += " ";
  if (!said.trim()) return notIn("refused");
  const { talk } = live;
  let T, front, l;
  try { await live.sure(); T = await live.typist(); front = await live.front.look(); if (talk) await talk.look(); l = await lineNow(live); } catch { return notIn("late"); }
  if (barred(live)) return notIn("late");
  if (!l) return notIn("changed");
  const check = (now, f) => live.whyNot(mark, now.is, f, (_live, m) => meant(live, m, now)), why = check(l.now, front), enter = keyOf(l.now.is.submit, ENTER);
  if (why !== null) return notIn(WORD[why]);
  if (l.now.q !== null) return notIn("question");
  if (enter === null) return notIn("keys");
  if (!l.marks && said.includes("\n")) return notIn("lines");
  if (brings && lacks().length) return without(lacks()); // one may have gone while the screen was read
  // Ctrl S doesn't need to read what it puts away. It only has to be sure that something's there, and afterwards nothing.
  const draft = l.line?.empty === false ? l.line : null, had = l.line?.empty ? "" : l.line?.text ?? null, aside = had !== "" && onto === "aside";
  if (had !== "") {
    if (had === null && !(draft && aside && agent === "claude")) return notIn("line-unread");
    if (onto === null || (onto === "aside" && agent !== "claude")) return notIn("line-full");
    if (onto === "both" && !l.end) return notIn("cursor"); // it would go into the middle of the old words
    if (onto === "both") said = `\n${said}`;
    else {
      if (!live.allowed() || !T.write(Buffer.from(STASH))) return notIn("late");
      try {
        for (const by = Date.now() + HOLDS; ; ) { await wait(LOOK); front = await live.front.look(); if (talk) await talk.look(); l = await lineNow(live); if (l?.line?.empty || Date.now() > by) break; }
      } catch { return UNSURE; }
      if (barred(live) || !l?.line?.empty || gone(live, l.now.is, front) !== null) return UNSURE;
    }
  }
  // Behind Ctrl S it isn't true any more that nothing was typed.
  if (!l.marks && said.includes("\n")) return UNSURE;
  const { is } = l.now;
  if (!live.allowed() || !T.write(Buffer.from(l.marks ? pasted(said) : said))) return aside ? UNSURE : notIn("late");
  // From here on it's finished also when the phone goes: its text is in the agent's line. The size waits for the Enter only.
  live.enter = new Promise((r) => { free = r; });
  const proof = (async () => {
    try {
      const pause = Math.min(is.gap ?? GAP, 2000);
      await wait(Math.max(0, pause - LOOK));
      let a;
      // A busy one draws later. Only a text that was seen in the line can be seen to leave it.
      for (const by = Date.now() + HOLDS; ;) { a = await stood(live, agent, l, `${had ?? ""}${said}`); await wait(LOOK); if (!a.clear || a.there || Date.now() > by) break; }
      let s = await live.stand();
      if (alone) {
        // The last look before Enter is at the line. One that can't be read may have more in it, so there it isn't pressed either.
        let z;
        for (const by = Date.now() + HOLDS; ; s = await live.stand()) { z = await stood(live, agent, l, said); if (!z.clear || z.there || Date.now() > by) break; await wait(LOOK); }
        if (!z.clear) return STANDS("question");
        if (!z.there || more(z.raw, said)) return STANDS("changed");
      }
      const may = live.all.gate.may(live.session, live.made);
      const other = gone(live, s.is, s.front);
      // The agent ended: its text went with it, and nobody asks.
      if (other === WHY.program) return UNSURE;
      // A question that opened meanwhile would be answered by the Enter. So it isn't pressed, and the text stands there.
      if (!a.clear || !(s.now.q === null || same(a.now, s.now)) || s.is.report?.state === "blocked" && l.now.is.report?.state !== "blocked") return STANDS("question");
      // In another conversation the line may have been emptied.
      if (other !== null) return other === WHY.conversation && !a.there ? UNSURE : STANDS(WORD[other]);
      if (may !== true || away(live) || old(live, mark) || !T.write(Buffer.from(enter))) return STANDS("late");
      const at = Date.now();
      if (talk) talk.entered();
      const stays = talk ? talk.stays(at) : true;
      free();
      await live.wire.get(live.session);
      await drawn();
      done();
      const became = await sent(live, s.now, aside ? draft : null, a, said);
      return became.is !== "in" || await stays ? became : UNSURE;
    } catch { return UNSURE; } finally { free(); }
  })();
  return seen(live, proof);
}
const parts = (r) => r.trim().split(/\s{2,}| · /).filter(Boolean); // its hints change places, and are longer where there's room
// Whether the text fills Codex's line, from its sign to the cursor's row, with nothing below that wasn't there before.
export function fills(rows, row, text, was) {
  const top = (list) => list.findLastIndex((r) => r.startsWith("›")), from = top(rows), below = was.slice(top(was) + 1).flatMap(parts);
  return from >= 0 && bare(rows.slice(from, row + 1).join(" ")) === `›${bare(text)}` && rows.slice(row + 1).flatMap(parts).every((r) => below.some((b) => r === b || r.startsWith(`${b} `)));
}
// The screen with the message in the agent's line: { now, clear: nothing is asked, there: the line really has text, text:
// what it reads as }.
async function stood(live, agent, was, text) {
  const l = await lineNow(live), now = l?.now ?? await live.asked.look();
  if (now.q === null) return { now, clear: true, there: Boolean(l?.line && !l.line.empty), text: l?.line?.text ?? null, raw: l?.line?.empty === false ? rawOf(l.line) : null };
  // asks.js can't tell Codex's line with an empty row in it from an older message with a question below. Here the words are
  // known: they fill it from its sign to the cursor, and below stands nothing that wasn't there before.
  if (agent !== "codex" || now.name !== "unknown" || !text.includes("\n\n") || now.is.report?.state === "blocked") return { now, clear: false, there: false };
  const p = readPicture(await live.snapshot(now.is.size), now.is.size), whole = Boolean(p?.cursor?.shown) && fills(p.rows, p.cursor.row, text, was.now.rows);
  return { now, clear: whole, there: whole };
}
// All the words in a line that has some, without a space.
const rawOf = (line) => (line.text === null ? line.raw : bare(line.text));
// Whether more stands in the line than what was pasted. An agent may draw a paste as a word for it, all of it or its middle; what it
// can't draw counts on neither side. raw: rawOf(), null: it can't be read.
const TAIL = 20, FOLD = /\[[^[\]]{0,9}(?:paste|truncated)[^[\]]{0,40}\]/i, unseen = (s) => bare(s).replace(/[\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/gu, "");
export function more(raw, said) {
  const line = unseen(raw ?? ""), own = unseen(said), parts = line.split(FOLD);
  if (own.includes(line)) return false;
  // Of a tall text some agents draw only the end, with a word above it for the rest: what's typed behind it still shows.
  if (parts.length === 1) return line.length > own.length || !own.endsWith(line.slice(-TAIL));
  if (parts.length > 2) return true; // a second paste behind ours
  return /truncated/i.test(FOLD.exec(line)[0]) ? !own.startsWith(parts[0]) || !own.endsWith(parts.at(-1)) : parts.some(Boolean);
}
// Whether nothing but this text stands in a line that was read (lineNow()).
export const only = (l, said) => l?.line?.empty === false && !more(rawOf(l.line), clean(said));
// Whether it was taken: only when the agent's line had it and lets go of it (or has back what was put away). That it works or
// has finished a turn says nothing: it may do so by itself. was: the last look before Enter; stood: the line then; back: what
// was put away. When that has the same words as the message, only an empty line tells.
export async function sent(live, was, back, stood, said) {
  const returned = (line) => back !== null && rawOf(line) === rawOf(back), twin = back !== null && [stood.raw, bare(said)].includes(rawOf(back));
  let l = null, { there } = stood;
  for (const by = Date.now() + MOST; Date.now() < by;) {
    await wait(LOOK);
    l = await lineNow(live);
    if (!l) continue;
    if (!l.now.is.live || l.now.is.pid !== live.pid) return UNSURE;
    if (!l.line) continue;
    if (there && (l.line.empty || (!twin && returned(l.line)))) return l.now.came === was.came ? IN : UNSURE;
    there ||= !l.line.empty;
  }
  // It said since the look before that it asks: the Enter may have answered that, and then something did go in.
  if (l && l.now.came !== was.came) return UNSURE;
  const left = l?.line?.empty === false && !returned(l.line) ? l.line : null;
  return left && (left.text === null || left.text === stood.text || bare(left.text).includes(bare(said))) ? STANDS("changed") : UNSURE;
}

// Only while the agent works and asks nothing: its key for that is Esc, which answers a question with no. What an agent that
// isn't known here asks can't be told, so there it has to be Esc or Ctrl C, which say yes to nothing. It's typed here, in the
// same moment as the look. The engine's own call for it may wait behind a message another agent is sending, and
// would come when something else is on the screen.
export const interrupt = (live, args, how) => seen(live, interrupts(live, args, how));
async function interrupts(live, { mark }, { done }) {
  if (live.agent === null) return notIn("agent");
  const known = knows(live.agent) !== null;
  let T, s;
  try { await live.sure(); T = await live.typist(); s = await live.stand(); } catch { return notIn("late"); }
  if (barred(live)) return notIn("late");
  const why = live.whyNot(mark, s.is, s.front, () => null), key = keyOf(s.is.stop, ESC);
  if (why !== null) return notIn(WORD[why]);
  if (known && s.now.q !== null) return notIn("question");
  if (s.is.report?.state !== "working") return notIn("changed");
  if (key === null || (!known && key !== ESC && key !== "\x03")) return notIn("keys");
  if (!live.allowed() || !T.write(Buffer.from(key))) return notIn("late");
  if (s.now.q) live.all.went(live.key, s.now.text);
  try {
    for (const by = Date.now() + STOPS; Date.now() < by;) {
      await wait(LOOK);
      const is = await live.wire.get(live.session);
      if (Date.now() > by - STOPS + 300) done(); // whether it stops may take a while; a key right behind an Esc would be one with it
      if (!is.live || is.pid !== live.pid) return UNSURE;
      const { state } = is.report ?? {};
      if (state === "idle" || state === "done" || (state === "working" && is.turn > s.is.turn)) return IN;
      if (state !== "working") return UNSURE; // it asks something, and nobody knows whether it stopped
    }
    return { is: "still-working" };
  } catch { return UNSURE; }
}
