// What the part for phones asks of whoever has the window's rules in hand (the background runner, else a window), as files that
// are taken once, and what that one says back. No imports: whoever uses it hands in how files are read and moved.
//
//   <folder>/<phone>-<act>.ask     { v: 1, act, phone, at, until, do, … }, written whole by the part for phones, 0600
//            <phone>-<act>.taken   the same file, moved by whoever takes it: the move decides who has it
//            <phone>-<act>.said    { v: 1, act, by, at, is: "running" | "in" | "no", step?, why?, … }, written whole, again with each step
//            <phone>-<act>.back    the same file, moved back by the one who asked, once nobody took it in time
//
// An .ask that was moved is never there again, so it's taken or taken back, never both. One past its `until` isn't taken any
// more, and a .taken is never done a second time, also not by a taker that starts anew. A file of a kind that a taker from before
// doesn't know stays where it is, and is taken back. It's no wall: a program on this Mac can write such a file, too.
//
// by: { pid } of the background runner, or { window } (its record's key), so the one who asked can see that it's gone.

export const WAIT = 8000;        // ms until nobody takes it any more
export const SILENT = 300000;    // a taker that said nothing for so long isn't heard of again
// What a run says that a phone cancelled: also how the part for phones sees that it was that.
export const CANCEL_PHONE = "Cancelled from a phone.";
const AGAIN = 60000;             // it says that it still runs at least this often
export const OLD = 24 * 3600000; // what's left of one goes after a day
// Writes $2 whole into $1, for the person alone: a taker's put.
export const PUT = 'umask 077; t=$1.$$.tmp; printf %s "$2" >"$t" && mv -f "$t" "$1"';
const NAME = /^(p[0-9a-f]{10})-([0-9a-f]{16})\.(ask|taken|said|back)$/;

export const nameOf = ({ phone, act }) => `${phone}-${act}`;
// { phone, act, kind }, or null for any other file.
export function partsOf(file) { const m = NAME.exec(String(file ?? "")); return m ? { phone: m[1], act: m[2], kind: m[3] } : null; }
const parsed = (text) => { try { const o = JSON.parse(text); return o && typeof o === "object" && o.v === 1 ? o : null; } catch { return null; } };
// What an .ask says, if it's this file's own and whole.
function askIn(text, { phone, act }) {
  const a = parsed(text);
  return a && a.phone === phone && a.act === act && typeof a.do === "string" && Number.isFinite(a.at) && Number.isFinite(a.until) ? a : null;
}

// --- whoever takes them ---

export class Taker {
  // dir(): the folder. list(dir): its names. read(file): its text, or null. put(file, text): written whole, 0600. move(from, to):
  // whether it was moved, by one rename that fails when `from` is gone. by(): who this is.
  constructor({ dir, list, read, put, move, by = () => ({}), now = () => Date.now(), log = () => {} }) { Object.assign(this, { dir, list, read, put, move, by, now, log, kinds: new Map(), going: new Set(), looking: null, more: false }); }

  // fn(ask, say) does one, and answers { is: "in", … } or { is: "no", why, … }. say({ step }): how far it is.
  on(word, fn) { this.kinds.set(word, fn); return this; }

  // One look at a time; a change in the middle of one is looked at after it. Each ask goes on by itself: it's not waited for here.
  look() {
    for (const g of this.going) if (this.now() - g.at >= AGAIN) g.again();
    this.more = true;
    return (this.looking ??= (async () => { while (this.more) { this.more = false; await this.once(); } })().catch((e) => this.log(`asks from a phone: ${e?.message ?? e}`)).finally(() => { this.looking = null; }));
  }
  async once() {
    const dir = this.dir();
    let names = [];
    try { names = await this.list(dir); } catch { return; } // no folder: nobody asked
    for (const file of [...names].sort()) {
      const its = partsOf(file);
      if (its?.kind !== "ask") continue;
      const at = `${dir}/${nameOf(its)}`, ask = askIn(await Promise.resolve(this.read(`${at}.ask`)).catch(() => null), its), now = this.now();
      if (!ask || now > ask.until || now < ask.at - WAIT || !this.kinds.has(ask.do)) continue; // too late, from another clock, or of a kind that came after this one
      if (await this.move(`${at}.ask`, `${at}.taken`)) this.does(ask, at);
    }
  }
  async does(ask, at) {
    // One file after another, and nothing after the last word.
    let turn = Promise.resolve(), over = false, last = {};
    const g = { at: 0, again: () => say(last) };
    const put = (o) => (turn = turn.then(() => this.put(`${at}.said`, JSON.stringify({ v: 1, act: ask.act, by: this.by(), at: (g.at = this.now()), ...o }))).catch((e) => this.log(`saying what became of a phone's press: ${e?.message ?? e}`)));
    const say = (o) => { if (!over) { g.at = this.now(); put({ is: "running", ...(last = o) }); } };
    this.going.add(g);
    say({});
    let r;
    try { r = await this.kinds.get(ask.do)(ask, say); } catch (e) { this.log(`a phone's press: ${e?.message ?? e}`); r = { is: "no", why: "busy" }; }
    over = true;
    this.going.delete(g);
    await put(r?.is === "in" || r?.is === "no" ? r : { is: "no", why: "busy" });
  }
}

// --- whoever asks ---

export class Asker {
  // As above, but at once and not as promises: list, read, put, move, and drop(file). lives(by): whether that taker is still there; null: it hasn't said who it is, so whether anybody is.
  constructor({ dir, list, read, put, move, drop, lives = () => true, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), every = 200 }) { Object.assign(this, { dir, list, read, put, move, drop, lives, now, sleep, every }); }
  at(id, kind) { return `${this.dir()}/${nameOf(id)}.${kind}`; }

  // Throws when it can't be written: then nothing was asked.
  send({ phone, act }, what, wait = WAIT) { const at = this.now(); this.put(this.at({ phone, act }, "ask"), JSON.stringify({ v: 1, act, phone, at, until: at + wait, ...what })); }

  // How it stands, at this moment:
  //   none     there's no file of it: it was never asked
  //   waits    nobody took it yet
  //   back     nobody took it, and now nobody can
  //   running  taken: step and since, as its taker says
  //   in, no   what its taker said last, whole
  //   lost     its taker is gone, or silent for too long, without a last word
  // over: also one that could still be taken is taken back (whoever asked has ended meanwhile).
  stands(id, { over = false } = {}) {
    const ask = parsed(this.read(this.at(id, "ask"))), now = this.now();
    if (ask) {
      if (!over && now <= ask.until && now >= ask.at - WAIT) return { is: "waits" };
      if (this.move(this.at(id, "ask"), this.at(id, "back"))) return { is: "back" };
    }
    const said = parsed(this.read(this.at(id, "said")));
    if (said?.is === "in" || said?.is === "no") return said;
    const taken = parsed(this.read(this.at(id, "taken")));
    if (!taken && !said) return { is: this.read(this.at(id, "back")) === null ? "none" : "back" };
    return { is: !this.lives(said?.by ?? null) || now - (said?.at ?? taken.at) > SILENT ? "lost" : "running", step: said?.step ?? null };
  }
  // Until it ends: { is: "back" | "lost" | "in" | "no" | "none", … }. onStep(step): each time it's another one.
  async end(id, onStep = () => {}) {
    for (let step; ; await this.sleep(this.every)) {
      const s = this.stands(id);
      if (s.is !== "waits" && s.is !== "running") return s;
      const is = s.is === "waits" ? "waits" : s.step;
      if (is && is !== step) onStep(step = is);
    }
  }
  // Once its end is written down elsewhere.
  clear(id) { for (const kind of ["ask", "back", "taken", "said"]) this.drop(this.at(id, kind)); }
  // keep(id): whether one still needs its files. at(file): when it was written, in ms.
  sweep(keep, at) {
    let names = [];
    try { names = this.list(this.dir()); } catch { return; }
    for (const file of names) { const its = partsOf(file); if (its && !keep(its) && this.now() - at(`${this.dir()}/${file}`) > OLD) this.drop(`${this.dir()}/${file}`); }
  }
}
