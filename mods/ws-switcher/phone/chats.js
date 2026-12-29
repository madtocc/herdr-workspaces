// One conversation as a chat, for a phone: opened, paged and followed, and what a tap in it opens. The reading is a process of
// its own (chatread.js), so an open session never waits for it. Here it's said which conversation is meant, what the process
// has to know of it that its file doesn't say, and what of the process's answer may leave.
//
// The rule who may see what is ties.js's alone. It's asked before the reading and right before the answer leaves: after the last
// wait of a call everything here is done in one go. A conversation is asked for by its id, or by the session that holds it.
// By its id, one that's held back, one that's gone and one that never was are `not_there`. By a session, one that's held back is
// `none: "unknown"`, as one that nobody can tell.
//
// Rows speak of other conversations: an agent that was started, whoever put a message in, the one before. The process names them
// beside each answer (`speaks`), giver() says which a phone may open, and the process leaves the others out (`known.hold`).

// What a phone follows is the gate's to know (line.follows). The process watches just those (step()), and look() asks it again
// when something else is known of one: its session ended, say, or another conversation was switched off.

import fs from "node:fs";
import path from "node:path";
import { no, short } from "./homes.js";
import { fenceOf } from "./fence.js";
import { mostOf } from "./smaller.js";
import { over } from "./chatopen.js";
import { unpictured } from "../picfacts.js";
import { typedLine } from "../startwords.js";
import { stretchesOf } from "./chatheld.js";
import { Reading, readable } from "./chatread.js";

const TRIES = 4;            // times a question is asked again because other conversations are held back by now
const QUIET = 2 * 60000;    // a file nobody's session holds and that wasn't written for so long: what runs in it has ended
const DOUBT = 5000;         // ms a question waits for a conversation that's in doubt: that ends once it's read again
const YOUNG = 2000;         // ms from a session's start in which nobody says that its conversation can't be told
const UNREAD = 60000;        // ms until one that began just now has to be read for the list
const EARLY = 5000;         // clocks, and the order of writes
const KNOWN = 200;          // conversations of which it's remembered what was said of them
const NODE = "22.15";       // unpacks Codex's packed conversations
const NAMES = { "claude-code": "claude", claude: "claude", codex: "codex", pi: "pi", antigravity: "agy", agy: "agy" };
const PLACES = ["before", "after", "around"];

const agentOf = (conv) => conv.slice(0, conv.indexOf(":")), familyOf = (conv) => conv.split("/")[0];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const some = (args, ...keys) => Object.fromEntries(keys.filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));
const words = (args, ...keys) => Object.fromEntries(keys.map((k) => [k, typeof args[k] === "string" ? args[k] : ""]));
const keep = (map, key, v) => { map.delete(key); map.set(key, v); if (map.size > KNOWN) map.delete(map.keys().next().value); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const namesIn = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
const statOf = (f) => { try { return fs.statSync(f, { throwIfNoEntry: false }) ?? null; } catch { return null; } }; // null also when nobody may look: an error's words would have the path
const isFile = (f) => statOf(f)?.isFile() === true;

export class Chats {
  // gate, homes, ties, holds, sessions, engine, history: as in reads.js. ready(): until whose a folder is and who holds what is known.
  // reading: { limits, times } of chatread.js, for a test.
  constructor({ gate, homes, ties, holds, sessions, engine, history, ready, home, node, log = () => {}, reading = {} }) {
    Object.assign(this, { gate, homes, ties, holds, sessions, engine, history, ready, home, node, log, options: reading, r: null, hold: new Map(), speaks: new Map(), signs: new Map(), following: new Map(), lines: new Map(), asked: new WeakMap(), shown: new WeakMap(), young: new Map(), whos: 0, pictures: null }); // pictures: picput.js, put there by the worker
    this.fence = fenceOf(homes, gate, log); // the one of Files
    this.lives = null; // chatlive.js: how the session stands that holds it, and a phone's messages (reads.js)
    gate.kind("chat", { find: (a) => this.find(a), may: (a, now, found) => this.may(a, now, found), gone: (conv, line) => this.removed(conv, line) });
    const key = (_a, on) => on.c?.conv ?? `${on.session.id} ${on.session.made}`;
    const after = (l, ok, _w, a) => this.left(l, ok, a), part = (what, keys, content) => gate.add(what, "chat", (p, a, l, on) => this.part(what, p, a, on, { ...keys(a), ...(what === "chat_find" && { who: this.who(l) }) }, content), after);
    gate.add("chat", "chat", (p, a, l, on) => this.chat(p, a, l, on), after, false, { what: "chat", key });
    gate.add("chat_last", "chat", (p, a, l, on) => this.last(p, a, l, on), after);
    part("chat_in", (a) => ({ ...words(a, "row"), from: a.from }), (x) => x.rows.length);
    part("chat_step", (a) => ({ ...words(a, "step"), part: a.part, from: a.from, show: a.show === true }), (x) => !x.secret);
    part("chat_text", (a) => ({ ...words(a, "row"), from: a.from, show: a.show === true }), () => true);
    part("chat_find", (a) => ({ ...words(a, "words"), from: a.from }), (x) => x.hits.length);
  }
  // It begins with the first question, and a new one after stop().
  get reading() { return (this.r ??= new Reading({ home: this.home, node: this.node, log: this.log, went: (conv, folders) => { for (const at of folders) this.ties.went(conv, at); }, ...this.options })); }
  stop() { this.lives?.stop(); this.r?.stop(); this.r = null; for (const m of [this.hold, this.speaks, this.signs, this.following, this.young]) m.clear(); }

  // --- which one is meant ---

  // { c: as ties.may() says, or null, session: { id, made }, agent, is: as holds.now() says }, or null. With a conversation that
  // alone decides, also when the session beside it has ended.
  async find(a) {
    const session = typeof a.session === "string" ? { id: a.session, made: a.made } : null;
    if (typeof a.conv === "string") {
      for (const until = Date.now() + DOUBT; ;) {
        await this.ready();
        const c = this.ties.may(a.conv);
        if (c) return { c, session };
        if (!this.doubted(a.conv) || Date.now() > until) return null;
        await wait(50);
      }
    }
    if (!session) return null;
    const until = a.made + YOUNG;
    for (let i = 0; i < TRIES; i++) {
      await this.ready();
      const s = this.gate.sessionAt(a.session, a.made);
      if (s === undefined) continue;
      if (!s) return null;
      const { conv, is } = await this.holds.now(a.session, a.made);
      // The rule goes by the list of who holds what. Is that behind, it's made anew first, whichever the conversation is.
      if (is === "sure" && this.holds.at(a.session)?.conv !== conv && i < TRIES - 1) { this.holds.again(); continue; }
      const c = is === "sure" ? this.ties.may(conv) : null;
      if (c === null && is !== "none" && this.lives?.isNew(session)) return { c, session, is: "none", agent: NAMES[s.agent] ?? null };
      // One that began just now is unknown until the engine names its program. One that's held back waits as long. The same right after the first message.
      if (c === null && is !== "none" && ((Date.now() < until && until - Date.now() <= YOUNG) || this.lives?.begun(session))) { i = -1; await wait(100); continue; }
      if (c !== undefined) return { c, session, is, agent: NAMES[s.agent] ?? null };
    }
    return { c: null, session, is: "unknown", agent: "claude" };
  }
  // Whether one is held back only until it's read, or read again. None of a workspace that's off ever is (ties.js).
  doubted(conv, now) { return this.early(conv) || ["doubt", "later"].includes(typeof conv === "string" ? this.ties.unsure(now)?.get(familyOf(conv)) : null); }
  // Whether one that a phone was given is too new to have been read for the list: once its session has gone on to another one (/clear)
  // nothing says whose it is until then. Whoever follows hears nothing meanwhile (reads.js), and isn't forgotten.
  early(conv) { return this.young.has(conv) && !this.ties.isRead(conv) && !this.isHeld(conv) && Math.abs(Date.now() - this.young.get(conv)) < UNREAD; }
  // found null: before a nudge, whether the session holds none yet, or one that the phone may have.
  may(a, now, found) {
    if (!found) { const h = this.holds.at(a.session); return h?.is === "none" && h.made === a.made ? this.gate.may(a.session, a.made) : this.lives?.isNew({ id: a.session, made: a.made }) ? this.gate.may(a.session, a.made) : this.begun(a, now); }
    const c = typeof a.conv === "string" ? a.conv : found.c?.conv ?? null;
    if (typeof a.conv !== "string") { const s = this.gate.may(a.session, a.made); if (s !== true) return s; }
    if (c === null) return typeof a.conv !== "string";
    const is = this.ties.may(c, now);
    return is === undefined ? undefined : Boolean(is);
  }

  // Whether that session holds a conversation by now that the phone may have.
  begun(a, now) {
    const h = this.holds.at(a.session), c = h?.is === "sure" && h.made === a.made ? this.ties.may(h.conv, now) : null;
    return c === undefined ? undefined : Boolean(c);
  }

  // --- what's known of it ---

  isHeld(conv) { const top = this.ties.root(familyOf(conv)); return this.holds.held().some((h) => h.conv === top); }
  // Whether nothing runs in it any more. One outside Herdr has no session here, so there its file says it. Where that isn't any
  // more, it was moved, and nobody knows until it's read again.
  ended(c) {
    if (this.isHeld(c.conv)) return false;
    const file = c.file ?? this.ties.may(familyOf(c.conv))?.file, at = file && statOf(file)?.mtimeMs;
    return at != null && Math.abs(Date.now() - at) >= QUIET;
  }
  // From when to when sessions held it, out of the ledger and what isn't in there yet. undefined: that can't be read.
  stretches(conv) {
    const unsaid = this.holds.unsaid.join("\n");
    let stamp = "none";
    try {
      const s = fs.statSync(this.holds.file, { bigint: true, throwIfNoEntry: false });
      if (s) stamp = `${s.ino} ${s.mtimeNs} ${s.size}`;
      if (this.led?.stamp !== stamp || this.led.unsaid !== unsaid) this.led = { stamp, unsaid, sat: null, of: stretchesOf(`${s ? fs.readFileSync(this.holds.file, "utf8") : ""}\n${unsaid}`) };
    } catch (e) { if (!this.led) { this.log("who held a conversation can't be read:", String(e?.code ?? e?.name)); return undefined; } }
    return this.led.of.get(conv) ?? [];
  }
  // The one its session held right after, when nobody holds it any more: { id, c: as gives() has it, at, ended }, or null. Two at
  // once: nobody can say. One that's held back is the same as none, in all that's made of this.
  next(conv, gives) {
    const mine = this.stretches(conv) ?? [], ends = mine.filter((s) => s.to !== null);
    if (!ends.length || ends.length !== mine.length || this.isHeld(conv)) return null;
    const sat = (this.led.sat ??= [...this.led.of].reduce((m, [c, l]) => { for (const s of l) { if (!m.has(s.session)) m.set(s.session, []); m.get(s.session).push({ conv: c, from: s.from }); } return m; }, new Map()));
    const behind = (s) => sat.get(s.session).filter((x) => x.conv !== conv && x.from >= s.to), last = ends.reduce((a, b) => (b.to >= a.to ? b : a));
    const all = behind(last), at = Math.min(...all.map((x) => x.from)), first = all.filter((x) => x.from === at), c = first.length === 1 ? gives(first[0].conv) : null;
    return c && { id: `into.${at.toString(36)}`, c, at, ended: last.to };
  }
  known(c) {
    const held = this.stretches(c.conv);
    return { by: { who: c.by?.who ?? "unknown", name: c.by?.name ? this.wrote(c.by.name) : null },folder: c.row?.folder ?? c.folders?.[0] ?? null, ...(held && { held }), hold: this.hold.get(c.conv) ?? [] };
  }

  // The folders whose names a path may be said with, [[full path, name], …]: those the agent worked in and those of the first
  // workspace that lists it, as that one shows them. A path in none of them leaves with its last name alone.
  spots(c, now) {
    const def = now.on.find((d) => d.id === c.ws[0]);
    if (!def) return [];
    const out = new Map(), add = (at) => { const name = at && !out.has(at) ? this.homes.shown(at, def, now.all) : null; if (name) out.set(at, name); };
    for (const at of [c.row?.folder, ...(c.folders ?? []), ...def.listed, def.dir]) for (const way of at ? this.homes.ways(def, at) : []) add(way);
    for (const name of def.root ? this.homes.about(def).children ?? [] : []) add(`${def.root}/${name}`);
    return [...out];
  }

  // --- a question, and its answer as it may leave ---

  // Whether a phone could open one that a row speaks of, as it is at `now`: its entry, or null.
  giver(now) {
    const had = new Map(), listed = new Map();
    return (conv) => {
      if (typeof conv !== "string") return null;
      if (!had.has(conv)) { const c = readable(agentOf(conv)) ? this.ties.may(conv, now) : null; had.set(conv, c && this.hasFile(c, now, listed) ? c : null); }
      return had.get(conv);
    };
  }
  // Any name of a sub-agent under a conversation that may be seen is one for ties.js, so its file is looked for. Those of a
  // workflow have theirs a folder deeper. listed: the folders that were read already, for one look: a chat can name hundreds.
  hasFile(c, now, listed) {
    if (c.row || c.conv === familyOf(c.conv)) return true;
    const file = this.ties.may(familyOf(c.conv), now)?.file, name = `${c.conv.slice(c.conv.indexOf("/") + 1)}.jsonl`;
    if (!file?.endsWith(".jsonl")) return false;
    const dir = path.join(file.slice(0, -6), "subagents"), flows = path.join(dir, "workflows");
    if (!listed.has(dir)) listed.set(dir, new Map([...namesIn(flows).map((w) => path.join(flows, w)), dir].flatMap((d) => namesIn(d).map((n) => [n, path.join(d, n)]))));
    const at = listed.get(dir).get(name);
    return at !== undefined && isFile(at);
  }
  // What History has read of it, of the whole family's own file, too: what was written since, the process looks through for the folders it
  // went on in, before it answers.
  read(c) { return { at: this.history.reading?.asRead?.at ?? 0, files: [...new Set([c.conv, familyOf(c.conv)])].flatMap((x) => this.ties.by.get(x)?.seen ?? []) }; }
  // Until it's known what a phone may see.
  async sure() { for (let i = 0; i < 20 && this.ties.all() === undefined; i++) await this.ready(); }

  // Asks the process, and once more when other conversations are held back than it was told: then its answer, or its word that
  // something is gone, was about other rows. done(said, c, gives, now) makes the answer, right before it leaves.
  async ask(what, conv, args, done = (x) => x) {
    let c = this.ties.may(conv);
    for (let i = 0; i < TRIES; i++) {
      if (!c) throw no("not_there");
      if (this.off(conv)) return { off: "history" };
      let said = null, bad = null;
      const known = this.known(c), ended = this.ended(c);
      keep(this.signs, conv, JSON.stringify([known, ended]));
      try { said = await this.reading.ask(what, { ...args, conv, read: this.read(c), spots: this.spots(c, this.gate.look()), known, ended }); } catch (e) { bad = e; }
      const { speaks, beside = {}, lies = [], ...all } = said ?? { speaks: bad.speaks };
      await this.learn(lies);
      await this.sure();
      const now = this.gate.look(), gives = this.giver(now);
      c = this.ties.may(conv, now);
      if (!c) throw no("not_there");
      const ok = this.lit(all, lies);
      if (this.holdBack(conv, speaks, gives)) continue;
      if (bad) throw bad;
      if (this.off(conv)) return { off: "history" };
      return done(ok.rows ? { ...ok, rows: this.rows(ok.rows, beside, gives) } : ok, c, gives, now);
    }
    throw no("busy");
  }
  // Looks which messages of phones this conversation has by now, as it's done for a phone that reads it (chatunread.js).
  async lands(conv, session) {
    const { unread } = this.lives, where = this.lives.where(conv, session);
    await this.ask("chat", conv, { most: 1, went: unread.sent(where) ?? [] }, (said) => { if (said.rows) unread.given({ id: null }, where, said); });
  }
  // Whether others of those its rows speak of are to be held back than the process was told last. speaks: none when it said none.
  holdBack(conv, speaks = this.speaks.get(conv) ?? [], gives) {
    keep(this.speaks, conv, speaks);
    const hold = speaks.filter((x) => !gives(x)).sort(), other = !same(hold, this.hold.get(conv) ?? []);
    if (other) keep(this.hold, conv, hold);
    return other;
  }
  off(conv) { return !this.history.on() && !this.isHeld(conv); }
  title(c) { return over(short(this.wrote(c.row?.title || c.row?.first || ""), 200)); }
  // What was asked, as History says it (history.js).
  wrote(t) { const w = unpictured(t, this.sentTo); return typedLine(w) ?? w; }
  get sentTo() { return `${this.home}/.herdr/phone/pictures`; }
  // The rows as they leave. The process left out what's held back already. What it couldn't know is put in here: who wrote from
  // another session, and the names of the conversations before and after.
  rows(list, beside, gives) {
    const numbers = this.history.on("numbers"), out = [];
    for (const row of list) {
      const r = { ...row };
      if (r.k === "agent" && r.conv && !gives(r.conv)) continue;
      if (r.k === "put") { const c = gives(r.conv ?? this.sat(beside[r.id])); r.conv = c?.conv ?? null; }
      if (r.k === "note" && (r.what === "from" || r.what === "into")) { const c = gives(r.conv); r.conv = c?.conv ?? null; r.title = (c && this.title(c)) || null; }
      if (!numbers) { delete r.tokens; if (r.what === "compacted") { delete r.before; delete r.after; } }
      out.push(r);
    }
    return out;
  }
  // Whether a picture that lies on the disk may be seen goes by the rule of Files (fence.js), for the rows that offer it and for the
  // picture itself, before each piece. Only what the agent keeps for this very conversation may lie outside the folders of the
  // workspaces that are on. learn() finds out what shows() then says without waiting.
  // One that came from a phone lies in Herdr's own folder, which is closed there. It's shown while it's kept (picput.js), and only when
  // the workspace that it was sent in is on.
  async learn(lies) {
    const all = [...new Map(lies.filter((p) => !p.sent).map((p) => [`${p.own} ${p.real}`, p])).values()];
    for (const until = Date.now() + DOUBT; all.length;) {
      await Promise.all(all.map((p) => this.fence.learnShown(p.real, p.own === true)));
      if (Date.now() > until || all.every((p) => this.fence.shows(p.real, p.own === true) !== undefined)) return;
      await wait(50);
    }
  }
  shows({ real, own, sent }) {
    if (sent) return this.gate.look().on.some((d) => Boolean(this.pictures?.get(sent[0], d.id, sent[1])));
    return this.fence.shows(real, own === true) === true;
  }
  // An answer with only the pictures that may be seen. lies: chatopen.js. One that a phone sent only says that it's gone.
  lit(said, lies) {
    const dark = lies.filter((p) => !this.shows(p));
    if (!dark.length) return said;
    const but = (x, gone) => (gone.length ? { ...x, pics: Array.isArray(x.pics) ? x.pics.flatMap((p) => { const d = gone.find((d) => d.pic === p.pic); return !d ? [p] : d.sent ? [{ ...p, w: null, h: null, size: null, gone: true }] : []; }) : x.pics - gone.length } : x);
    return said.rows ? { ...said, rows: said.rows.map((r) => but(r, dark.filter((d) => d.row === r.id))) } : but(said, dark);
  }
  // The conversation that was in a terminal at a time. Another machine's ("name/t7") isn't this Mac's.
  sat(from) {
    if (!from || String(from.from).includes("/") || !Number.isFinite(from.at)) return null;
    let last = null;
    for (const x of this.holds.known()?.tenures.values() ?? []) if (x.terminal === from.from && x.from <= from.at && !(last?.from > x.from)) last = x;
    return last?.conv ?? null;
  }

  // What's said instead of an answer where there's no chat. alone: only a session was named, so a conversation that a phone may
  // not have by now is one that nobody can tell.
  async told(args, on, fn, empty = () => ({ none: "empty" })) {
    const alone = typeof args.conv !== "string";
    if (!on.c) return on.is === "none" ? empty() : { none: on.agent ? "unknown" : "agent" };
    try { return await fn(on.c.conv); } catch (e) {
      if (alone && (e?.word === "not_there" || !this.ties.may(on.c.conv))) { on.c = null; return { none: "unknown" }; }
      if (e?.word === "unreadable") return { none: "unreadable" };
      if (e?.word === "node") return { none: "node", needs: NODE };
      throw e;
    }
  }

  // --- the calls ---

  // One that opens something of a conversation, which is asked for by its id. What's opened after Show is taken off here.
  async part(what, phone, args, on, asked, content) {
    if (typeof args.conv !== "string") throw no("not_there");
    return this.one(what, args.conv, asked, ({ opened, ...said }, c) => {
      if (content(said)) this.leaves(args, { phone, c, opened });
      return said;
    });
  }
  // A packed conversation that can't be unpacked here is one that can't be read, for all but the calls that say so.
  one(what, conv, args, done) { return this.ask(what, conv, args, done).catch((e) => { throw e?.word === "node" ? no("unreadable") : e; }); }
  // A search goes on for the line that asked.
  who(line) { return String((this.of(line).who ??= ++this.whos)); }

  // The words a turn ended with last, in the conversation this session holds. They count as looked at unless it works or asks, which
  // its screen says too, for an agent that doesn't.
  async last(phone, args, line, on) {
    return this.told(args, on, async (conv) => {
      const asks = on.session && this.lives ? await this.lives.asking(phone, line, on.session) : false;
      return this.ask("chat_last", conv, {}, (said, c) => {
        if (said.none) return said;
        const { status: { state } = {}, turn = null } = this.engine.terminals.get(on.session?.id) ?? {};
        this.leaves(args, { phone, c });
        if (on.session && asks === false && !["working", "blocked"].includes(state)) this.saw(args, phone, on.session, turn);
        return { ...said, works: state === "working", asks: state === "blocked" || asks === true };
      });
    });
  }

  async chat(phone, args, line, on) {
    const news = !PLACES.some((k) => typeof args[k] === "string"), at = this.of(line);
    if (news) Object.assign(at, { busy: true, due: undefined, told: null });
    this.asked.set(args, { news });
    try {
      const sure = on.c || on.is === "none", { stand = null } = (sure && await this.lives?.stand(line, phone, { conv: on.c?.conv ?? null, named: on.session, news, show: args.show })) || {};
      this.asked.set(args, { news, stand });
      const given = (conv, said) => this.lives?.unread.given(phone, this.lives.where(conv, on.session), said) ?? { rows: said.rows, unread: said.unread };
      return await this.told(args, on, async (conv) => {
        for (let i = 0; i < TRIES; i++) {
          let last = null, late = false;
          const make = (said, c, gives) => {
            // A message went in since the process was asked: it couldn't say that its row is here, and both would be shown.
            if (i < TRIES - 1 && this.lives?.unread.isMore(this.lives.where(conv, on.session), went)) { late = true; return null; }
            const one = this.next(conv, gives), id = one?.id ?? null, end = said.rows.at(-1), quiet = !said.all && !end && news;
            // Nothing new but what it goes on in: then the last row is sent once more, with that behind it, or without. What a phone
            // was told of that on another line isn't known here. So on a new one it's always sent, whatever is known of any other
            // conversation: else its coming would say that one is held back.
            const other = at.conv !== conv || at.into !== id;
            if (quiet && other && !last) { last = said.n; return null; }
            if (end && said.newer === null && one && !(end.at > one.ended + EARLY)) said.rows.push({ id, k: "note", at: one.at, turn: id, what: "into", conv: one.c.conv, title: this.title(one.c) || null });
            if (news) Object.assign(at, { conv, n: said.n, into: id, was: c });
            if (!this.ties.isRead(conv)) keep(this.young, conv, Date.now());
            const { came, ...ok } = said, live = stand?.live() ?? null, opened = this.lives?.opened(stand, live) ?? null;
            if (said.rows.length || opened) this.leaves(args, { phone, c, opened });
            if (news && args.follow === true && said.newer === null && said.state !== "reading" && live?.state === "finished" && !live.ask && live.conv === null) this.saw(args, phone, live, this.engine.terminals.get(live.session)?.turn);
            return { ...ok, ...given(conv, { rows: said.rows, unread: said.unread, came }), conv, agent: c.agent, ws: [...c.ws], title: this.title(c), outside: c.row?.outside === true, live };
          };
          const went = this.lives?.unread.sent(this.lives.where(conv, on.session)) ?? [], sent = went.length ? { went } : {};
          const ok = await this.ask("chat", conv, { ...some(args, "since", "most", ...PLACES), ...sent }, make);
          if (late) continue;
          if (last === null) return ok;
          const again = await this.ask("chat", conv, { most: 1, ...sent }, (said, ...more) => (said.n === last && said.rows.length ? make({ ...said, all: false, from: said.rows[0].id, older: null }, ...more) : null));
          if (again) return again;
        }
        throw no("busy");
      }, () => {
        const live = stand?.live() ?? null, opened = this.lives?.opened(stand, live);
        if (opened) this.leaves(args, { phone, at: { ws: live.ws, item: live.name }, opened });
        return { none: "empty", live, unread: given(null, { rows: [], unread: [] }).unread };
      });
    } finally { this.step(); }
  }

  // --- what the person can read on the Mac later: which conversations a phone looked at, and what it opened there ---

  // of: { phone, c, opened }, written down once the answer has left. at: { ws, item } in place of c, for what a session asks before
  // it holds a conversation.
  leaves(args, of) { this.asked.set(args, { ...this.asked.get(args), of }); }
  // The end of a finished turn is in this answer: it counts as looked at, as in the Mac's own window (chatview.js).
  saw(args, phone, { session, id = session, made }, turn) { if (Number.isFinite(turn)) this.asked.set(args, { ...this.asked.get(args), saw: { phone, session: { id, made }, turn } }); }
  // Never a word that was read: only the names of locked files. What's opened after Show comes in pieces, and is said once for each
  // step or row on a line, a question once for each phone (chatlive.js). A picture has no line here: it's said each time.
  looked({ phone, c, at, opened }, line = null) {
    const ws = at ? at.ws : c.ws[0] ?? null;
    this.gate.looked?.at({ phone, ws, what: "chats" });
    if (opened?.ask) { if (!this.lives.opens(opened.ask)) return; } else if (opened && line) {
      const key = JSON.stringify([c.conv, opened.of, opened.id, opened.on]), had = this.shown.get(line) ?? new Set();
      if (had.has(key)) return;
      this.shown.set(line, had.add(key));
    }
    if (opened) this.gate.looked?.note({ phone, what: "show", ws, item: at ? at.item : this.nameOf(c.conv), from: "chat", of: opened.of, ...(opened.on && { on: opened.on }) });
  }

  // --- for the calls of files (files.js, bytes.js) ---

  // The name of the session that holds it, or null. Never its title: that's often the first thing asked.
  nameOf(conv) {
    const now = this.gate.look();
    for (const h of this.holds.of(this.ties.root(familyOf(conv)))) { const s = this.sessions.named(h.id); if (s && now.on.some((d) => d.id === s.ws)) return s.name; }
    return null;
  }
  // The folder its agent worked in at this row and the one it began in, whole paths, for the Mac alone: { now, began, branch }.
  async folders(conv, row = null) {
    const { now = null, began = null, branch = null } = await this.one("folders", conv, { row: typeof row === "string" ? row : null });
    return { now, began, branch };
  }
  // A picture, as bytes.js takes it: { head, read(at, most), check(), close() }. most: pixels of its long side, for a screen;
  // without it the picture comes as it is. Who may have the conversation the gate asks before each piece, and the rule of Files is
  // asked here about one that lies on the disk: before anything is made of it, and before each piece again.
  async picture(args, _on, phone) {
    const conv = String(args.conv), c = this.ties.may(conv), show = args.show === true;
    if (!c || this.off(conv)) throw no("not_there");
    const p = await this.reading.picture({ conv, pic: String(args.pic), show, known: this.known(c), read: this.read(c) }).catch((e) => { throw e?.word === "node" ? no("unreadable") : e; });
    const lies = p.at === null ? [] : [{ real: p.at, own: p.own, sent: p.sent }], dark = () => !lies.every((x) => this.shows(x)), { type, ...first } = p.head;
    let head, began = false;
    try {
      await this.learn(lies);
      await this.sure();
      if (dark() || !this.ties.may(conv)) throw no("not_there");
      head = { ...first, ...(await p.fit(args.most === undefined ? null : mostOf(args.most))) };
      if (dark()) throw no("not_there");
    } catch (e) { await p.close(); throw e; }
    return {
      head,
      read: async (at, most) => {
        const b = await p.read(at, most);
        if (!began) { began = true; this.looked({ phone, c, opened: p.opened }); }
        return b;
      },
      check: async () => {
        if (dark()) await this.learn(lies); // it may only not be known just now
        return dark() ? "not_there" : p.check();
      },
      close: () => p.close(),
    };
  }

  // --- following ---

  // What a phone's line was told last: { conv, n, into }, and while its question is answered `busy`.
  of(line) {
    let at = this.lines.get(line);
    if (!at) { this.lines.set(line, (at = {})); line.onEnd(() => { this.lines.delete(line); setImmediate(() => this.step()); }); }
    return at;
  }
  follows() { return [...this.gate.watching].flatMap((line) => [...line.follows].filter(([, f]) => f.what === "chat").map(([call, f]) => ({ line, call, key: f.key }))); }
  // The process watches what's followed now, and nothing else.
  step() {
    const want = new Set(this.follows().map((f) => f.key).filter((k) => !k.includes(" ")));
    for (const [conv, end] of [...this.following]) if (!want.has(conv)) { this.following.delete(conv); end(); }
    for (const conv of want) if (!this.following.has(conv)) this.following.set(conv, this.reading.follow(conv, (n) => this.changed(conv, n)));
  }
  // n: its number now, null: another process reads it, or it's gone. A line that has it already hears nothing. One whose answer
  // is being made hears of it once that has left, when it isn't in there: else it would ask twice each time it opens a chat.
  changed(conv, n) {
    for (const { line, key } of this.follows()) {
      const at = this.of(line);
      if (key !== conv) continue;
      if (at.busy) at.due = at.due === null || n === null ? null : Math.max(at.due ?? 0, n);
      else if (n === null || at.conv !== conv || n > at.n) this.gate.nudge("chat", conv, line);
    }
  }
  left(line, ok, args) {
    const at = this.lines.get(line), asked = this.asked.get(args);
    if (ok && asked?.of) this.looked(asked.of, line);
    if (ok && asked?.saw) this.lives?.view.looked(this.lives.lives, asked.saw.phone, line, asked.saw.session, asked.saw.turn)?.catch?.((e) => this.log("a finished turn:", e?.name ?? "?"));
    if (!at || !asked?.news) { this.lives?.left(asked?.stand, ok); return; }
    const { due } = at;
    at.busy = false;
    at.due = undefined;
    if (!ok) at.n = -1;
    if (due !== undefined) this.changed(at.conv, due);
    this.lives?.left(asked.stand, ok);
  }
  // Whether one this line follows was removed on the Mac while it might still have it. That's told once more before it's let go,
  // whoever's list found it out first. One that's held back ends without a word, also when its file has another place by now.
  removed(conv, line, now = this.gate.look()) {
    const { was } = this.of(line), row = this.ties.by.get(conv);
    if (was?.conv !== conv || (row && !row.removed) || (was.file && isFile(was.file))) return false;
    return was.ws.length ? was.ws.some((ws) => now.on.some((d) => d.id === ws)) : now.loose;
  }
  // Each second, and when who holds what is different.
  look() {
    const now = this.gate.look();
    if (this.ties.all(now) === undefined) return;
    const gives = this.giver(now);
    for (const { line, call, key } of this.follows()) {
      const at = this.of(line), cut = key.indexOf(" ");
      if (cut >= 0) {
        if (at.busy || at.told === key || !this.begun({ session: key.slice(0, cut), made: Number(key.slice(cut + 1)) }, now)) continue;
        at.told = key;
        this.gate.nudge("chat", key, line);
        continue;
      }
      const c = this.ties.may(key, now);
      if (c && at.was?.conv === key) at.was = c;
      if (!c && !this.doubted(key, now)) { if (!this.removed(key, line, now)) this.gate.unfollow(line, call); else if (!at.busy) this.gate.nudge("chat", key, line); }
      else if (!at.busy && at.conv === key && at.into !== undefined && at.into !== (this.next(key, gives)?.id ?? null)) { at.into = undefined; this.gate.nudge("chat", key, line); }
    }
    this.step();
    this.lives?.look();
    for (const conv of this.following.keys()) {
      const c = this.ties.may(conv, now);
      if (!c) continue;
      this.holdBack(conv, undefined, gives);
      const known = this.known(c), ended = this.ended(c), sign = JSON.stringify([known, ended]);
      if (this.signs.get(conv) === sign) continue;
      keep(this.signs, conv, sign);
      this.reading.ask("chat", { conv, most: 1, known, ended }).catch(() => {}); // it says itself when that makes other rows
    }
  }
}
