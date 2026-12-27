// What a phone sent out of a chat and the agent didn't read yet. Claude writes down itself what waits; the other three say
// nothing, so for all four the Mac keeps each message that went in until the conversation has it. Then its row carries the
// number the phone gave it, for that phone alone. In memory only, and masked as a row is.
//
// where, in every call: { conv, sessions: [{ id, made }, …] }, the conversation (null before the first message) and the
// sessions that hold it now.

import { Rows } from "./chatrows.js";
import { partsIn } from "./chatend.js";

const HOUR = 3600000, MOST = 50; // how long one is kept, and how many for a session
const LONG = 20000;              // characters, as many as a row of the person's has
const REST = 3000;               // ms: a turn ended and no other one began by then, so what isn't saved went into none
const SILENT = 10000;            // the same where no turn ended: a command makes none
const GAP = 3000;                // not looked at for so long: what it did meanwhile isn't known
const BUSY = new Set(["working", "blocked"]);

const keyOf = ({ id, made }) => `${id} ${made}`;
// eslint-disable-next-line no-control-regex
const typed = (text) => String(text).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").replace(/\n+$/, ""); // as acts.js clean()

export class Unread {
  // engine: engine.js, how a session stands. mask(text): secret.js.
  constructor({ engine, mask = () => [], now = Date.now }) { Object.assign(this, { engine, now, texts: new Rows({ mask }), by: new Map(), ids: 0 }); }

  // A message went in (live.js act()). phone: { id }. session: { id, made, conv }. text: as the phone sent it. first: the session was
  // started with it (start.js), so its conversation is a new one, and it takes a while until that's read. pics: the pictures it brought.
  went(phone, { id, made, conv = null }, { n, text, at, first = false, pics = [] }) {
    const key = keyOf({ id, made }), kept = this.by.get(key) ?? { id, made, list: [], at: this.now() }, whole = typed(text).trim(), { text: words, more } = this.texts.text(whole, LONG);
    if ((!words.trim() && !pics.length) || kept.list.some((x) => x.phone === phone.id && x.n === n)) return;
    // turn: the engine's. busy: when it was last seen at work. waits: its id in the file's own `unread`. row: that of the conversation.
    kept.list.push({ id: `p.${++this.ids}`, phone: phone.id, n, conv, first, pics, text: words, more, ...(more > 0 && { parts: partsIn(this.texts.text(whole, Infinity).text) }), at, turn: this.terminal(kept)?.turn ?? 0, busy: this.now(), waits: null, row: null, lost: false });
    if (kept.list.length > MOST) kept.list.splice(Math.max(0, kept.list.findIndex((x) => x.row !== null)), 1);
    this.by.set(key, kept);
  }

  // What the process is told with `chat`, for it to find their rows: [{ n, text, more, parts, pics, at, row }], oldest first, or undefined.
  // n: a name of this file's own, not the phone's. text: masked and cut as a row's, more: how many characters are missing.
  // row: the one it was given before, else left out; its words aren't kept any longer then.
  sent(where) {
    const list = this.of(where).sort((a, b) => a.at - b.at);
    return list.length ? list.map((x) => ({ n: x.id, text: x.text, more: x.more, ...(x.parts && { parts: x.parts }), ...(x.pics.length && { pics: x.pics }), at: x.at, ...(x.row !== null && { row: x.row }) })) : undefined;
  }

  // Whether one went in since sent() said these.
  isMore(where, sent) { return this.of(where).some((x) => !sent.some((y) => y.n === x.id)); }

  // An answer of `chat` as this phone gets it: { rows, unread }. rows, unread, came: what the process said. came: { n: the id
  // of its row, or the one in `unread` }, none while it hasn't read the whole file.
  given(phone, where, { rows, unread = [], came = null }) {
    const list = this.of(where);
    if (came) for (const x of list) {
      const id = came[x.id] ?? null;
      if (id !== null) x.conv ??= where.conv;
      if (x.row !== null) continue;
      if (id === null || id.startsWith("u.")) x.waits = id;
      else Object.assign(x, { row: id, waits: null, text: "", more: 0, parts: undefined });
    }
    // A row may hold several, also of two phones.
    const own = (is) => list.find((x) => x.phone === phone.id && is(x))?.n ?? null;
    const there = new Set(unread.map((u) => u.id)), mine = list.filter((x) => x.row === null && !there.has(x.waits));
    return {
      // Who began a conversation is written down a while after it began. What a phone sent is the person's, whichever phone it was.
      rows: rows.map((r) => {
        if (r.k !== "me" || !list.some((x) => x.row === r.id)) return r;
        const { unsure, ...row } = r, n = own((x) => x.row === r.id);
        return n === null ? row : { ...row, n };
      }),
      unread: [
        ...unread.map((u) => ({ ...u, n: own((x) => x.waits === u.id), ...(list.some((x) => x.waits === u.id) && { by: "me" }) })),
        // Before the whole file is read nobody knows that it isn't there.
        ...mine.map((x) => ({ id: x.id, n: x.phone === phone.id ? x.n : null, by: "me", text: x.text, at: x.at, pics: x.pics.length, lost: x.lost && (came !== null || where.conv === null) })),
      ].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    };
  }

  // Another word when `unread` would be another one for a reason the file doesn't tell: one went in, or is lost.
  version(where) {
    const list = this.of(where);
    for (const { id, made } of where.sessions) this.judge(this.by.get(keyOf({ id, made })));
    return list.filter((x) => x.row === null).map((x) => `${x.id}${x.lost ? " lost" : ""}`).join();
  }

  // Whether a message sent into this session before it had a conversation is neither saved nor lost yet: then nobody may say
  // that it holds none.
  pending(session) {
    const kept = this.by.get(keyOf(session));
    this.judge(kept);
    return Boolean(kept?.list.some((x) => x.conv === null && x.row === null && !x.lost));
  }

  // Whether any message sent into this session is neither known to be in its conversation nor lost (close.js).
  coming(session) { const kept = this.by.get(keyOf(session)); this.judge(kept); return Boolean(kept?.list.some((x) => x.row === null && !x.lost)); }

  // Each second: what's lost, and what's forgotten.
  look() {
    for (const [key, kept] of this.by) {
      this.judge(kept);
      kept.list = kept.list.filter((x) => this.now() - x.at < HOUR);
      const over = this.engine.state === "running" && !this.terminal(kept);
      if (over || !kept.list.length) this.by.delete(key);
    }
  }

  // --- in here ---

  // Those of a conversation, whichever session they went into. One sent before there was any belongs to what its session holds.
  of({ conv, sessions }) {
    const here = new Set(sessions.map(keyOf));
    return [...this.by].flatMap(([key, { list }]) => list.filter((x) => (x.conv === null ? here.has(key) : x.conv === conv)));
  }
  // The engine's word for a session, or null.
  terminal({ id, made }) { const t = this.engine.terminals.get(id); return t?.live && t.made === made ? t : null; }
  // Which of its messages are lost: the agent rests, and none of them is in the conversation. given() still looks before it
  // says so. What the file itself has as waiting isn't.
  judge(kept) {
    const t = kept && this.engine.state === "running" ? this.terminal(kept) : null, now = this.now();
    if (!t) return;
    const blind = now - kept.at > GAP, works = BUSY.has(t.status?.state) || Boolean(this.engine.how?.(t)); // it asks something before it begins: its first message waits
    kept.at = now;
    for (const x of kept.list) {
      if (x.row !== null || x.lost) continue;
      if (blind || works || x.waits !== null) x.busy = now;
      else if (now - x.busy >= (t.turn > x.turn && !(x.first && x.conv === null) ? REST : SILENT)) x.lost = true;
    }
  }
}
