// The board, one card whole, and what's in motion in every workspace, for a phone: the calls `board`, `card` and `boards`, and the
// nudges for those that follow them. What's read is read here and in cards.js, what's made of it in boardrows.js. No command runs,
// and GitHub is never asked: a pull request is what the background runner last read, with when that was.

import fs from "node:fs";
import path from "node:path";
import { no, short, under } from "./homes.js";
import { entryOf } from "./cards.js";
import { shelfOf, terminalsFor, boardAnswer, boardsAnswer, cardAnswer, wordOf, treeOf } from "./boardrows.js";

const STEPS = new Set(["tree", "setup"]);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export class Board {
  // backOf(ws id, card's name): what became of what was sent to its agent, { back, sent(step) -> ms or null }, or null. Whoever
  // sends it sets this. startingOf(ws id, name): the card's lock, { by, step, since }, or null (cardstarts.js). owed(ws id, name): owes.js on().
  constructor({ reads, home }) { Object.assign(this, { reads, home, backOf: () => null, startingOf: async () => null, owed: () => null, said: new Map(), stood: new Map(), watch: null }); }
  forget() { this.said.clear(); }
  on() { return this.reads.features()?.board !== false; }

  // --- what's read ---

  // For one answer, all at one moment: each session is asked of the gate once.
  context() {
    const { engine, gate, sessions, needs, holds } = this.reads, asked = new Map(), by = new Map([...sessions.by.values()].flat().map((s) => [s.id, s]));
    const session = (address) => {
      if (!asked.has(address)) { const t = engine.terminals.get(address), s = by.get(address); asked.set(address, s && t && s.made === t.made && gate.sessionAt(address, t.made) ? s : null); }
      return asked.get(address);
    };
    // An agent in a workspace that's off is unknown to a phone, and stays so once it ended. The engine forgets it then, so where a
    // card's terminal stood last is kept in `stood`, and after a restart holds.js says it of one that held a conversation.
    let now, stand;
    const away = (address) => {
      stand ??= sessions.stand(now = gate.look());
      const t = engine.terminals.get(address), ws = t && stand.at(address, t.made);
      if (ws) this.stood.set(address, { ws, made: t.made, tab: t.labels["herdr.tab"] ?? null, tab_name: tabs.get(t.labels["herdr.tab"]) ?? null });
      else if (t?.live && ws === null) return null;
      const was = this.stood.get(address) ?? holds.lastIn(address);
      return was?.ws && !now.on.some((d) => d.id === was.ws) ? { address, tab: was.tab, tab_name: was.tab_name, created_ms: was.made, state: "live", program: { name: "" } } : null;
    };
    const tabs = new Map((engine.spaces ?? []).flatMap((s) => s.tabs).map((t) => [t.id, t.name]));
    return { home: this.home, now: Date.now(), items: obj(needs.file(`${this.home}/.herdr/runner/prs.json`, JSON.parse)?.items), who: { known: gate.running(), terminals: terminalsFor(engine.terminals.values(), tabs), session, away } };
  }
  // read: { name, text } of a card that's shown as this text has it, whatever its file says by now.
  shelf(ws, now, read = null) {
    const list = this.reads.cards.of(ws, now);
    return shelfOf(ws, read === null ? list : list.map((e) => (e.name === read.name ? entryOf(`${e.name}.md`, e.card.file, Buffer.from(read.text)) : e)));
  }
  // Until the sessions are known, and of every card that's a link whether it may be read.
  async ready(ids) {
    const { reads } = this, all = () => { const now = reads.gate.look(); for (const w of now.on) if (!w.error && (!ids || ids.includes(w.id))) reads.cards.read(w, now); return now.on.map((w) => w.id); };
    await reads.sessionsNow();
    await reads.needs.told(all());
  }
  // One workspace as it is now, or what's said instead of its board.
  async one(id, read = null) {
    if (!this.on()) return { instead: { off: "board" } };
    await this.ready([id]);
    return this.here(id, read);
  }
  here(id, read = null) {
    const now = this.reads.gate.look(), ws = now.on.find((d) => d.id === id);
    if (!ws) throw no("not_there");
    if (!this.on()) return { instead: { off: "board" } };
    if (ws.error) return { instead: { state: "broken", line: this.reads.settings.mistake(ws).line } };
    return { ws, now, s: this.shelf(ws, now, read), ctx: this.context() };
  }

  // --- the calls ---

  async board(id, args) {
    const r = await this.one(id);
    this.heard(id);
    return r.instead ?? this.stamped(boardAnswer(r.s, r.ctx, args));
  }
  async boards({ away } = {}) {
    if (this.on()) await this.ready();
    const said = this.motion(away === true);
    if (!this.said.has("")) this.said.set("", said.n ?? "off");
    return said.off ? said : this.stamped(said);
  }
  // text: the card's whole file as the answer has it, for whoever just read or wrote it (cardset.js), else its file as it is now.
  async card(id, { card: name }, text = null) {
    const read = text === null ? null : { name, text };
    let r = await this.one(id, read), there = new Map();
    const find = () => (r.instead ? null : r.s.cards.find((c) => r.s.entry(c).name === name) ?? null), tree = () => { const c = find(); return c ? treeOf(c, r.ws, this.home) : null; };
    // Its worktree may lie anywhere, so that's looked at without holding up the others, and the rest is read once more after.
    for (let i = 0, t; i < 2 && (t = tree()) && !there.has(t); i++) { there.set(t, await this.isThere(t)); r = this.here(id, read); }
    this.heard(id);
    if (r.instead) return r.instead;
    const c = find();
    if (!c) return { state: "gone" };
    return this.stamped(cardAnswer(r.s, c, r.ctx, { spec: this.spec(r.ws, c, r.now), there: (p) => there.get(p) !== false, picture: (p) => this.picture(p), back: this.backOf(id, name), starting: await this.starts(id, name), owed: this.owed(id, name) }));
  }
  // An agent is being started on it at this moment, by whomever: { step, since, by }, or null. One that runs already isn't.
  async starts(ws, name) {
    if (!fs.existsSync(`${this.locks()}/${ws}/${name}`)) return null;
    const lock = await this.startingOf(ws, name);
    return lock && lock.step !== "agent" ? { step: STEPS.has(lock.step) ? lock.step : "begins", since: lock.since, by: lock.by === "phone" ? "phone" : "mac" } : null;
  }
  locks() { return `${this.home}/.herdr/starting`; }
  // A word for what the cards' locks say, and whether anybody still has them: a start that ended by itself changes no file.
  lockWord(ws, name) {
    let text;
    try { text = fs.readFileSync(`${this.locks()}/${ws}/${name}`, "utf8"); } catch { return null; }
    const [pids, , until] = text.split("\n"), over = Number(until) !== 0 && Number(until) * 1000 <= Date.now();
    return [text, !over && (pids === "-" || pids.split(",").some((p) => { try { process.kill(Number(p), 0); return true; } catch (e) { return e.code === "EPERM"; } }))];
  }
  stamped({ state, n, ...rest }) { return { ...(state && { state }), n, at: Date.now(), ...rest }; }

  // Every board's cards in motion, in the order in which the workspaces stand.
  motion(away = false) {
    if (!this.on()) return { off: "board" };
    const { gate, homes, needs } = this.reads, now = gate.look(), by = new Map(now.on.map((d) => [d.id, d])), ctx = this.context(), order = homes.listed(now.on).map((w) => by.get(w.id)).filter(Boolean);
    const open = order.filter((w) => !w.error), marks = this.marks(open, now, needs);
    return boardsAnswer(open.map((w) => ({ s: { ...this.shelf(w, now), marks: marks.get(w.id) }, ctx })), order.filter((w) => w.error).map((w) => w.id), { away });
  }
  // By workspace and card name, what a finish column's card can be asked (away.js), and whether it's hidden now.
  marks(on, now, needs) {
    const rows = on.flatMap((w) => needs.cardRows(w, now)), v = needs.away.view({ review: rows }, on), shown = new Set(v.shown.review), out = new Map();
    for (const item of rows) {
      const t = needs.mark("review", item), name = path.basename(item.file, ".md");
      if (!out.has(item.workspace)) out.set(item.workspace, new Map());
      out.get(item.workspace).set(name, { ...t, away: !shown.has(item) });
    }
    return out;
  }

  // The folder is there: true, false, or null when a disk doesn't answer.
  isThere(p) { return this.reads.homes.held(p, () => fs.promises.stat(p).then((s) => s.isDirectory(), () => false)); }
  // A picture that a step names, while it's still where a phone's pictures are.
  picture(p) {
    const dir = `${this.home}/.herdr/phone/pictures`, at = path.resolve(String(p).startsWith("~/") ? this.home + String(p).slice(1) : String(p));
    try { return at !== dir && under(at, dir) && fs.lstatSync(at).isFile(); } catch { return false; }
  }
  // The spec a card names. One whose spec was deleted says so itself; status is null while the specs aren't read.
  spec(ws, card, now) {
    const { papers } = this.reads, id = String(card.spec ?? "").trim() || String(card.deletedSpec ?? "").trim(), title = short(card.title, 200);
    if (!id) return null;
    if (!String(card.spec ?? "").trim()) return { item: id, title, status: "deleted", hand: 0, here: false };
    const x = papers.of(ws, now, (o) => o.r.id.toLowerCase() === id.toLowerCase()).specs[0], other = x ? null : papers.elsewhere(id, now);
    return x ? { item: x.r.id, title: x.r.title, status: x.r.status, hand: x.hand, here: x.r.group !== "unreadable" } : { item: id, title: other?.title ?? title, status: other?.status ?? null, hand: 0, here: false };
  }

  // --- who follows hears of it ---

  follows(what, key) { return [...this.reads.gate.watching].some((l) => !l.over && this.reads.gate.hears(l, what, key)); }
  // A word for all of one workspace's board, or why there's none.
  word(id) {
    try { const r = this.here(id); return r.instead ? JSON.stringify(r.instead) : wordOf(r.s, r.ctx, r.s.cards.map((c) => { const { name } = r.s.entry(c); return [this.backOf(id, name)?.back ?? null, this.lockWord(id, name), this.owed(id, name)?.session ?? null]; })); } catch (e) { if (e.word) return null; throw e; }
  }
  // An answer left: what it was made of is what the next look compares with, or a change in between would go unheard.
  heard(id) { if (!this.said.has(id) && this.follows("board", id)) this.said.set(id, this.word(id)); }
  // The cards' locks, watched only while somebody follows a board.
  watches(on) {
    if (!on) { this.watch?.close(); this.watch = null; return; }
    if (this.watch) return;
    let t = null;
    try {
      this.watch = fs.watch(this.locks(), { recursive: true, persistent: false }, () => { t ??= setTimeout(() => { t = null; if (this.watch) this.look(); }, 50); t.unref?.(); });
      this.watch.on("error", () => { this.watch?.close(); this.watch = null; });
    } catch { this.watch = null; } // there's no such folder yet: the next look tries again
  }
  // Each second, and when a file or a session changed. Nothing is worked out for a board that nobody follows.
  look() {
    const { gate, log } = this.reads, on = gate.look().on.map((d) => d.id), now = new Map();
    this.watches(on.some((id) => this.follows("board", id)));
    try {
      for (const id of on) if (this.follows("board", id)) now.set(id, this.word(id));
      if (this.follows("boards", null)) now.set("", this.motion().n ?? "off");
    } catch (e) { log("the board:", String(e?.stack ?? e)); return; }
    const was = this.said;
    this.said = now;
    for (const [id, word] of now) if (was.has(id) && was.get(id) !== word) { if (id) gate.nudge("board", id); else gate.nudge("boards"); }
  }
}
