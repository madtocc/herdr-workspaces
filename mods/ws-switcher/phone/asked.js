// What an agent asks at this moment, and what it asked at each mark a phone has. asks.js reads a screen; here is when
// it's read, and what two readings say of each other.
//
// - One reading isn't enough: a screen may be half drawn. So a question counts once two readings in a row, some time
//   apart, say the same.
// - A mark never knows more than the picture in front of it shows. The engine's answers come before its pictures, so a
//   reading may be ahead of what the phone gets. It's used only once nothing more of the picture came for a moment, and
//   then for the marks behind everything that's here by then. The other way round is harmless: a phone that shows a newer
//   question than its mark knows is refused.
// - Two questions may have the same words. So a reading also says how often the question changed, how often the agent
//   reported something, and how many keys (and turns of the wheel) from phones went in while something was asked. All that read one session share
//   the first of these.

import { asks, knows, wordsOf } from "./asks.js";
import { readPicture } from "./picture.js";
import { WHY } from "./acts.js";

const APART = 50;       // ms between two readings that have to agree
const EASY = 100;       // and while the picture moves but nothing seems to change
const CALM = 20;        // nothing of the picture for so long: what was printed before the reading is here
const DRAWN_BY = 1000;  // a key that changed nothing by then does nothing
const RESIZED = 500;    // after another size the rows may still be broken as before
const NEVER = 500;      // a screen that didn't hold still for so long may never do it

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nameOf = (q) => (q === null ? "none" : q.kind === "unknown" ? "unknown" : q.id);
// What may differ while it's the same question: the highlight, the ticks, the words being typed into it.
const faceOf = (q) => (q === null ? "" : JSON.stringify([q.options.map((o) => [o.picked, o.ticked]), q.submit?.picked ?? null, q.line, q.held, q.cut]));
// A screen that can't be read is still the same one while only its numbers (a clock) and the sign that turns at the start
// of a row differ. Any other word may be another question.
const calm = (row) => row.trimEnd().replace(/^(\s*)[\u2800-\u28ff✻✽✶✳✢·•◦◐◓◑◒*](?=\s|$)/, "$1*").replace(/\d+/g, "0");
export function alike(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? "") !== (b[i] ?? "") && calm(a[i] ?? "") !== calm(b[i] ?? "")) return false; return true; }
const near = (a, b) => a.name !== "unknown" || alike(a.rows, b.rows);

// A name leaves out the spaces, because every width breaks the rows elsewhere. At one size they count too: `a b` isn't `ab`.
const apart = (a, b) => a.words !== null && b.words !== null && a.words !== b.words && a.is.size.join() === b.is.size.join();

// The same question in the same state, with nothing in between.
export const same = (a, b) => a.name === b.name && a.face === b.face && a.count === b.count && near(a, b) && !apart(a, b);
export const agree = (a, b) => same(a, b) && a.reports === b.reports && a.keys === b.keys && a.turns === b.turns && (a.words === null) === (b.words === null);

// Why a turn of the wheel that was meant for `then` can't go in now, or null: another question stands there, or none.
export function moved(then, now) {
  if (!then) return WHY.unwhole;
  return then.name !== now.name || (now.q !== null && then.count !== now.count) ? WHY.question : null;
}
// The same for anything else. went: how many keys and turns went in, and all of them have to be drawn. An answer names its
// row, so it goes in with another highlight or other ticks too (looks: false), and one that begins with a number also behind
// a turn of the wheel (turns: false). A key such as Enter does something else on another row, and a turn may move it there.
export function wrong(then, now, went, { looks = true, turns = true } = {}) {
  const other = moved(then, now);
  if (other !== null || now.q === null) return other;
  if (then.reports !== now.reports || !near(then, now) || apart(then, now)) return WHY.question;
  if (then.keys !== went.keys || (turns && then.turns !== went.turns)) return WHY.undrawn;
  return looks && then.face !== now.face ? WHY.question : null;
}

// The keys that went in while something was asked, or the turns of the wheel, for each session: how many, when the last one
// did, and on which screen.
export class Pressed {
  constructor() { this.by = new Map(); }
  add(key, text) {
    const n = this.count(key) + 1;
    this.by.delete(key);
    this.by.set(key, { n, at: Date.now(), text });
    if (this.by.size > 200) this.by.delete(this.by.keys().next().value);
  }
  count(key) { return this.by.get(key)?.n ?? 0; }
  // Whether what the last one did can be seen on this screen.
  drawn(key, text) { const p = this.by.get(key); return !p || p.text !== text || Date.now() - p.at >= DRAWN_BY; }
  due(key) { const p = this.by.get(key); return p ? p.at + DRAWN_BY : 0; }
}

// What all readings of one session share, whichever call or phone they're for: how often the question changed, what was
// read last, and the turn they wait for. It lasts as long as anybody reads. A new one counts from another number, so that
// it never agrees with one before.
export class Shares {
  constructor() { Object.assign(this, { by: new Map(), from: 0 }); }
  take(key) {
    const s = this.by.get(key) ?? { users: 0, count: (this.from += 1e6), last: null, size: null, sizeAt: 0, seen: null, turn: Promise.resolve() };
    s.users++;
    this.by.set(key, s);
    return s;
  }
  leave(key) { const s = this.by.get(key); if (s && --s.users === 0) this.by.delete(key); }
}

export class Asked {
  // live: live.js. is: the reading that counts, for the next mark. A live may bring a reader of its own (live.reads, of a
  // chat: chatlive.js), which knows more questions than asks(). It counts only with its like: else a phone in the terminal
  // and one in the chat would make each other's marks old.
  constructor(live) {
    this.key = `${live.key} ${live.pid} ${live.agent}${live.reads ? " chat" : ""}`;
    Object.assign(this, { live, is: null, before: null, began: 0, stirred: 0, timer: null, over: false, all: live.all.shares.take(this.key) });
  }
  stop() { if (!this.over) this.live.all.shares.leave(this.key); this.over = true; clearTimeout(this.timer); }

  // The screen as it is now: { q, name, words, face, count, reports, came, keys, turns, at, is, text, rows }. words: null while its rows
  // may still be broken for another size. One reading at a time.
  look() {
    const { all } = this, mine = all.turn.then(() => this.read());
    all.turn = mine.catch(() => {});
    return mine;
  }
  async read() {
    const { live, all } = this, taken = {};
    for (let tries = 0; ; tries++) {
      // What comes in the middle of a reading is news for the next one, too.
      const at = Date.now(), before = this.told(), [is, text] = await Promise.all([live.wire.get(live.session), live.wire.read(live.session)]);
      const rows = text.split("\n"), key = `${is.size} ${is.report?.state} ${text}`;
      if (live.reads) {
        const r = await this.readMore(rows, `${key} ${is.report?.msg}`, is, tries, taken);
        if (r) return this.counted(r, { at, is, text, rows, before });
        continue;
      }
      let q = asks(live.agent, { rows, cols: is.size[0] }, is.report);
      // The text doesn't tell everything: then a picture does, as in readMore().
      if (q?.look) {
        const now = `${key} ${live.all.reports(live.session)}`;
        if (taken.now === now) all.seen = { key, q: taken.q };
        if (all.seen?.key === key) q = all.seen.q;
        else if (tries < 3) {
          const p = readPicture(await live.snapshot(is.size), is.size);
          Object.assign(taken, { now, q: p ? asks(live.agent, p, is.report) : { ...q, look: false } });
          continue;
        }
      }
      return this.counted({ q }, { at, is, text, rows, before });
    }
  }
  // With the live's own reader: { q, raw, tall, form, pic }. While something is asked a picture is read too, if the text is
  // the same before and after it: the colours tell some of it. A picture that was taken of another screen is kept for none, or a
  // question that closed just then would read as nothing asked when it comes again. taken: this reading's. null: look again.
  async readMore(rows, key, is, tries, taken) {
    const { live, all } = this, first = live.reads(live.agent, { rows, cols: is.size[0] }, is.report);
    if (first.raw === null && first.form === null) return { ...first, pic: null };
    if (all.seen?.key === key) return all.seen.more;
    const now = `${key} ${live.all.reports(live.session)}`;
    if (taken.now === now) { all.seen = { key, more: taken.more }; return taken.more; }
    if (tries >= 3) return { ...first, pic: null };
    const pic = readPicture(await live.snapshot(is.size), is.size);
    Object.assign(taken, { now, more: pic ? { ...live.reads(live.agent, pic, is.report), pic } : { ...first, pic: null } });
    return null;
  }
  // How often its agent said that it asks, and anything at all.
  told() { const { all, session } = this.live; return { came: all.questions(session), told: Number(all.reports(session).split(" ")[1]) || 0 }; }
  // The reading, with the numbers that all who read this session share.
  counted({ q, ...more }, { at, is, text, rows, before }) {
    const { live, all } = this, name = q === null ? more.form ?? "none" : nameOf(q), size = is.size.join();
    if (all.size !== size) { all.sizeAt = all.size === null ? 0 : at; all.size = size; }
    const words = at - all.sizeAt < RESIZED ? null : wordsOf(q), reports = live.all.reports(live.session), { came, told } = this.told();
    const now = { name, words, is, ...before }, { last } = all;
    // A chat has no picture that shows it: the same question may be asked again before anybody looked. Then the agent said that
    // it asks, and something else in between; one that only says twice that it asks said nothing else.
    const again = Boolean(live.reads) && last !== null && name !== "none" && last.name === name && came > last.came && told - last.told > came - last.came;
    if (last !== null && (last.name !== name || apart(last, now) || again)) all.count++;
    all.last = now;
    const n = (went) => (went.drawn(live.key, text) ? went.count(live.key) : -1);
    return { ...more, q, name, words, face: faceOf(q), count: all.count, reports, came, keys: n(live.all.pressed), turns: n(live.all.turned), at, is, text, rows };
  }

  // Two readings in a row that agree, with the picture as far as the first of them. That one is given, and it's the one
  // for the next mark. null: none in ms.
  async settle(ms = 2000) {
    let a = await this.look();
    for (const by = Date.now() + ms; Date.now() < by && !this.live.over;) {
      await wait(APART);
      const b = await this.look();
      if (agree(a, b) && this.calm(a)) return a;
      a = b;
    }
    return null;
  }
  // Whether everything printed before this reading has come. The engine stops sending when the phone is behind.
  calm(r) { const v = this.live; return v.alone || (Date.now() - v.gotAt >= CALM && v.got - v.given < v.most && v.fullAt < r.at); }

  // Something may be different: a byte of the picture, a report, a key. From here on it's read until it holds still.
  stir() { this.stirred = Date.now(); this.arm(APART); }
  arm(ms) {
    const v = this.live;
    if (this.timer || this.over || v.over || v.alone || v.agent === null || v.changed) return;
    this.timer = setTimeout(() => { this.timer = null; this.round().catch(() => {}); }, Math.max(1, ms)); // without its engine the line ends
  }
  async round() {
    const a = this.before, b = this.before = await this.look(), v = this.live;
    if (this.over || v.over) return;
    const holds = Boolean(a) && agree(a, b), counts = holds && this.calm(a);
    this.began ||= b.at;
    if (counts) this.stands(a);
    // An agent nobody knows here may change its screen all the while it works. Then its marks get a reading that no other one
    // agrees with: no key goes in on it, but those that need none (acts.js stops()).
    else if (!this.is && b.at - this.began >= NEVER && !knows(v.agent) && b.is.report?.state === "working") this.stands({ ...b, keys: -1 });
    if (!counts || a.at <= this.stirred) return this.arm(holds && this.is?.name === b.name ? EASY : APART);
    const due = [b.keys < 0 && v.all.pressed.due(v.key), b.turns < 0 && v.all.turned.due(v.key)].filter(Boolean);
    if (due.length) this.arm(Math.min(...due) - Date.now() + 5);
    if (b.words === null) this.arm(EASY);
  }
  // From now on this is what's asked, behind everything of the picture that's here. The phone hears of a change right
  // before the mark it can answer on.
  stands({ text: _text, rows, ...r }) {
    const v = this.live;
    v.then(() => {
      if (this.over || v.over) return;
      const was = this.is, now = this.is = { ...r, rows: r.name === "unknown" ? rows : null };
      const other = !was || JSON.stringify(was.q) !== JSON.stringify(now.q) || (now.q !== null && was.count !== now.count);
      if (other) v.say({ event: "asks", q: now.q });
      if (other || (now.q !== null && !(agree(was, now)))) v.mark();
    });
  }
}
