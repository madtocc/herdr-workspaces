// The agents' conversations as a phone may know them: the list with its chips, the search, what one started, and one with
// all its numbers. histread.js brings the rows, ties.js says which a phone may see. Everything here is made from what's
// left after that, the numbers too, so nothing has to be taken off again and nothing shows that something is missing.
//
// A row is made field by field. Each list a phone looks at (one workspace's, or all of them) counts its own changes (`n`),
// and only while somebody asks for it or follows it.

import fs from "node:fs";
import path from "node:path";
import { wordsOf, hasAll, fold } from "./words.js";
import { no, short } from "./homes.js";
import { unpictured } from "../picfacts.js";
import { typedLine } from "../startwords.js";

const PAGE = 50, MOST = 200;       // rows of one answer
const FIRST = 64 * 1024;           // of a first page
const LONGEST = 240 * 1024;        // and of any other
const WORDS = 10000;               // letters of a search
const PARTS = 200;                 // of one conversation's costs
const FORGET = 60000;              // a list nobody asked for so long is let go
const GONE = 2000;                 // how many that went are remembered
const MISSED = 600000;             // how long it's known since when one is looked for
const RESTED = 60000;               // and while nobody looks at that page
const COUNTED = 5000;               // how old the number for the page Phone may get
const SPELL = 8;                   // ms of work until others run
const STEPS = 100;                 // up from a sub-agent: more than ties.js lets through, and an end to a circle
const MINUTE = 60000;              // how often the time of the last read moves in a list where nothing changed
const breath = () => new Promise((r) => setImmediate(r));
const NAMES = { claude: "Claude Code", codex: "Codex", agy: "Antigravity", pi: "Pi", grok: "Grok", opencode: "OpenCode" };
const FIRST_ASKED = ["codex", "grok"]; // of these the last question isn't known
const NO_CHAT = ["grok", "opencode"];
const CONV = /^(claude|codex|agy|pi|grok|opencode):[\w.\/-]{1,200}$/;

const num = (v) => (Number.isFinite(v) ? v : null);
// What a conversation cost, or null. One whose model was never called has a 0 that says nothing; what the agent itself reported
// counts without a call.
const costOf = (t) => (t?.calls > 0 || t?.cost > 0 ? num(t.cost) : null);
const cents = (usd) => Math.round(usd * 1e4) / 1e4;
const byTime = (a, b) => b.at - a.at || (a.conv < b.conv ? -1 : a.conv > b.conv ? 1 : 0); // the order of every list
const place = (o) => (o && typeof o === "object" && Number.isFinite(o.at) && typeof o.conv === "string" ? { at: o.at, conv: o.conv } : null);
const most = (v) => (Number.isSafeInteger(v) && v > 0 ? Math.min(v, MOST) : PAGE);
// Claude's own sub-agent: it ran in its conversation's process, so its numbers are in that one's `family`.
const inside = (conv) => conv.startsWith("claude:") && conv.includes("/agent-");
const agentOf = (conv) => conv.slice(0, conv.indexOf(":"));
// The kinds of costs in a sum: 1 reported, 2 estimated.
const KIND = { reported: 1, estimated: 2, mixed: 3 }, KINDS = [null, "reported", "estimated", "mixed"];

export class History {
  // reading: histread.js. features(): the Mac's switches. ready(): until whose a folder is and who holds what is known.
  // mistake(def): the mistake in a workspace's settings, { line }, null for one that isn't in a line (settings.js). nudge(): the phones that follow hear it.
  constructor({ gate, homes, ties, sessions, reading, features, ready, mistake, log = () => {} }) {
    Object.assign(this, { gate, homes, ties, sessions, reading, features, ready, mistake, log, view: null, left: new WeakMap(), kept: new Map(), last: new Map(), texts: new Map(), wanted: new Map(), missed: new Map(), shown: new Map(), due: new Set(), open: new Set(), lacked: "[]", views: 0, was: null, busy: Promise.resolve() });
  }

  on(what = "history") { return this.features()?.[what] !== false; }
  followed() { return [...this.gate.watching].some((l) => !l.over && this.gate.hears(l, "history", null)); }
  // state.json: no name in it. loose: how many belong to no workspace, null while that isn't known. It's asked for each
  // second, with no phone there too, and counted again when the conversations or who holds one changed, else only now and then.
  // seen: whether somebody may look at that page, or a phone is there.
  state(now = Date.now(), seen = true) {
    const on = this.on(), c = this.counted, n = `${this.ties.n} ${this.ties.holds?.n}`;
    if (on && !(c && c.n === n && (c.loose !== null || !seen) && Math.abs(now - c.at) < (seen ? COUNTED : RESTED))) this.counted = { n, at: now, loose: this.ties.loose() ?? null };
    return { read: this.reading.at, reading: on && this.reading.is() === "reading", loose: on ? this.counted.loose : null };
  }

  // Which agents couldn't be read, [{ agent, why }], made after the cut as every number is: an agent of which only a workspace
  // that's off has some isn't named. null: not known at this moment.
  lacks(now) {
    const { missing, noted, packed } = this.reading;
    if (!missing.length && !packed.size) return [];
    const all = this.ties.all(now), unsure = this.ties.unsure(now);
    if (!all || !unsure) return null;
    // As a whole: when one of it is given out or only waits, or when none of it is known.
    const has = new Set([...all.keys(), ...unsure.keys()].map(agentOf)), known = new Set([...this.ties.by.keys()].map(agentOf));
    const out = missing.filter((m) => noted.has(m.agent) && (has.has(m.agent) || !known.has(m.agent))).map((m) => ({ ...m }));
    // Packed ones that this Node can't unpack: they show while nothing is off, and wait else. Said the same in both cases.
    const off = now.all.lost.length > 0 || now.all.some((d) => now.isOff(d.id));
    const some = off ? [...unsure.values()].includes("node") : [...packed].some((c) => this.ties.by.has(c) && !this.ties.by.get(c).stub);
    if (some && !out.some((m) => m.agent === "codex")) out.push({ agent: "codex", why: "node" });
    return out;
  }
  // When the agents' files were read last, for one list ("": all). A read that only something else brought about would tell of
  // it, so the time moves with a change of that very list, or once a minute.
  readOf(ws) {
    const { at } = this.reading, n = this.kept.get(ws)?.n ?? null, was = this.shown.get(ws);
    if (was && at !== null && (was.n === n || n === null) && Math.abs(at - was.at) < MINUTE) return was.at;
    if (at !== null) this.shown.set(ws, { n, at });
    return at;
  }

  // --- what may be seen, put in order ---

  // Which session holds which, by the sessions a phone sees. The first one, when there are two.
  opens() {
    const out = new Map();
    for (const [ws, list] of this.sessions.by) for (const s of list) if (s.convIs === "sure" && s.conv && !out.has(s.conv)) out.set(s.conv, { session: s.id, made: s.made, ws });
    return out;
  }
  // Whether v is what may be seen at this moment.
  holds(v, now = this.gate.look()) { return Boolean(v) && this.ties.all(now) === v.all && v.numbers === this.on("numbers") && v.open === JSON.stringify([...this.opens()]); }

  // Every one that may be seen, in one go: { all, by: conv -> node, order: the nodes, a starter before those it started }.
  // node: { conv, e, r, kids, up, at, live, usd, kinds, … }.
  make(now) {
    const all = this.ties.all(now);
    if (!all) return null;
    const opens = this.opens(), by = new Map(), order = [];
    for (const [conv, e] of all) if (e.row) by.set(conv, { conv, e, r: e.row, sub: inside(conv), kids: [], up: null, at: num(e.row.at) ?? 0, began: num(e.row.began) ?? 0, open: opens.get(conv) ?? null, live: opens.has(conv), usd: null, kinds: 0, seen: false });
    for (const x of by.values()) { const up = by.get(x.r.parent) ?? by.get(x.e.by?.conv); if (up !== x) x.up = up ?? null; }
    // An agent's own sub-agent is only ever there with the conversation it ran for (`of`), as in the Mac's own History.
    for (const x of by.values()) { x.of = x; for (let i = 0; x.of && (x.of.sub || x.of.r.sub); i++) x.of = i < STEPS ? x.of.up : null; }
    for (const x of [...by.values()]) if (!x.of) by.delete(x.conv);
    for (const x of by.values()) if (x.up?.of) x.up.kids.push(x); else x.up = null;
    const walk = (top) => {
      for (const todo = [top]; todo.length;) {
        const x = todo.pop();
        if (x.seen) continue;
        x.seen = true;
        order.push(x);
        todo.push(...x.kids);
      }
    };
    for (const x of by.values()) if (!x.up) walk(x);
    // Two that started each other: the first one stands on its own.
    for (const x of by.values()) if (!x.seen) { x.up.kids.splice(x.up.kids.indexOf(x), 1); x.up = null; walk(x); }
    // From the lowest up: the newest of a tree, whether one of it is open, and what it cost with all that's under it.
    for (let i = order.length - 1; i >= 0; i--) {
      const x = order[i], own = x.sub ? null : x.r.family;
      let below = 0, kinds = 0, any = false;
      const add = (usd, k) => { if (usd !== null) { below += usd; kinds |= k; any = true; } };
      add(costOf(own), KIND[own?.costKind] ?? 2);
      x.price = x.r.why === "price";
      for (const k of x.kids) { x.at = Math.max(x.at, k.at); x.live ||= k.live; x.price ||= k.price; add(k.passes, k.passKinds); }
      // A sub-agent's own cost is in the family of the one above, so it passes on only what others under it cost.
      x.passes = any ? below : null;
      x.passKinds = kinds;
      if (x.sub) { add(costOf(x.r.totals), KIND[x.r.totals?.costKind] ?? 2); for (const k of x.kids) if (k.sub) add(k.own, k.ownKinds); }
      x.usd = any ? cents(below) : null;
      x.kinds = kinds;
      // Of a sub-agent under a sub-agent, for the one above: without what's passed on already.
      if (x.sub) { x.own = costOf(x.r.totals); x.ownKinds = KIND[x.r.totals?.costKind] ?? 2; for (const k of x.kids) if (k.sub && k.own !== null) { x.own = (x.own ?? 0) + k.own; x.ownKinds |= k.ownKinds; } }
    }
    return { all, now, by, order, numbers: this.on("numbers"), open: JSON.stringify([...opens]), defs: new Map(now.on.map((d) => [d.id, d])), folders: new Map(), tops: new Map() };
  }

  // The conversations of one list, newest first: those nobody in the same list started. ws "": of all workspaces.
  tops(v, ws) {
    let list = v.tops.get(ws);
    if (list) return list;
    list = [];
    const under = new Set();
    for (const x of v.order) {
      const has = !ws || x.of.e.ws.includes(ws), below = Boolean(x.up && under.has(x.up));
      if (has || below) under.add(x);
      if (has && !below) list.push(x);
    }
    v.tops.set(ws, list.sort(byTime));
    return list;
  }

  folder(v, x) {
    const ws = x.e.ws[0], at = x.r.folder;
    if (!ws || !at) return "";
    const key = `${ws}\n${at}`;
    if (!v.folders.has(key)) v.folders.set(key, this.homes.shown(at, v.defs.get(ws), v.now.all) ?? "");
    return v.folders.get(key);
  }
  // What was asked, without the names of a phone's pictures and the Mac's words around an idea: those aren't the person's.
  wrote(t) { const w = unpictured(t, `${this.homes.home}/.herdr/phone/pictures`); return typedLine(w) ?? w; }
  title(x) { return short(this.wrote(x.r.title || x.r.first || ""), 200); }
  helper(x) { const { helper: h, sub: s } = x.r; return h?.name || h?.preset ? { name: short(h.name || h.preset, 80), preset: short(h.preset, 80) } : x.sub || s ? { name: short(s?.type, 80), preset: "" } : h ? { name: "", preset: "" } : null; }
  name(x) { return this.helper(x)?.name || short(this.title(x), 60); }
  // What a part was asked for in short; "" when only its number is known (scan.js calls such a sub-agent by it).
  askedFor(x) { const t = this.wrote(x.r.title || x.r.first || ""); return t === `sub-agent ${x.conv.split("/agent-")[1]?.slice(0, 8)}` ? "" : short(t, 200); }
  why(x) { return x.r.why || (NO_CHAT.includes(x.e.agent) ? "counts" : "calls"); }
  // Of a tree without a cost: its first one's own, but "never called" isn't so when something under it was.
  whyAll(x) { const why = this.why(x); return why === "calls" && x.price ? "price" : why; }
  asked(x) {
    const which = !FIRST_ASKED.includes(x.e.agent) && (x.r.last || !x.r.first) ? "last" : "first", text = short(this.wrote(which === "last" ? x.r.last : x.r.first), 240);
    const title = this.title(x), cut = title.endsWith("…") ? title.slice(0, -1).trimEnd() : null;
    return text === title || (cut && text.startsWith(cut)) ? { asked: "", which } : { asked: text, which };
  }
  row(v, x) {
    if (x.row) return x.row;
    const { e, r } = x, sub = x.sub || Boolean(r.sub), names = [];
    const kids = [...x.kids].sort((a, b) => Number(a.sub || Boolean(a.r.sub)) - Number(b.sub || Boolean(b.r.sub)) || byTime(a, b)), subs = kids.filter((k) => k.sub || k.r.sub).length;
    for (const k of kids) { const n = this.name(k); if (n && !names.includes(n)) names.push(n); if (names.length === 6) break; }
    return (x.row = {
      conv: x.conv, title: this.title(x), ...this.asked(x), ws: [...e.ws], folder: this.folder(v, x), folderGone: r.folderGone === true, branch: short(r.branch, 120), model: short(r.model, 80),
      began: x.began, at: x.at, ...(v.numbers ? { cost: x.usd === null ? null : { usd: x.usd, kind: KINDS[x.kinds] }, noCost: x.usd === null ? this.whyAll(x) : null } : {}),
      by: { who: e.by?.who ?? "unknown", name: e.by?.name ? short(this.wrote(e.by.name), 200) : null, conv: e.by?.conv ?? null }, outside: r.outside === true, helper: this.helper(x), sub,
      under: kids.length ? { helpers: kids.length - subs, subs, names } : null, ...(v.numbers ? { compacted: num(r.compactions) } : {}), open: x.open, chat: !NO_CHAT.includes(e.agent),
    });
  }

  // --- what waits behind a chip, and what changed ---

  // As History on the Mac has it (histfacts.js behindChip()): a tree with an open one shows, and the folder comes first.
  behind(x, { auto, gone }) {
    if (x.live) return null;
    if (x.r.folderGone === true && !gone) return "gone";
    return x.e.by?.who === "automation" && !auto ? "auto" : null;
  }

  // A view that's true now, and the numbers of the lists in `keys` counted from it. Others run in between, so when
  // something changed meanwhile it's made anew. What comes after the await is still of the same moment.
  async upTo(keys) {
    const before = this.busy;
    let done;
    this.busy = new Promise((r) => { done = r; });
    await before;
    try {
      for (let i = 0; i < 20; i++) {
        // It's looked at who holds what since the last read, as for a call: one that only its session or its starter holds back would
        // be counted before that, and be told of as gone right after.
        await this.ready();
        let now = this.gate.look(), v = this.view; // of its own: look() may let go of this.view meanwhile
        if (!this.holds(v, now)) {
          // Two pieces of work, the rule and what's made of it: others run in between.
          if (!this.ties.all(now)) continue;
          if (i < 10) { await breath(); now = this.gate.look(); }
          v = this.view = this.make(now);
          if (!v) continue;
          v.no = ++this.views;
          if (i < 10) await breath();
        }
        const texts = [];
        let from = performance.now();
        for (const ws of keys) {
          const list = [];
          for (const x of this.tops(v, ws)) {
            list.push([x, (x.text ??= JSON.stringify([this.row(v, x), this.behind(x, {}), x.live]))]);
            // The last tries don't wait for others: something changes all the time.
            if (i < 10 && performance.now() - from > SPELL) { await breath(); from = performance.now(); }
          }
          texts.push([ws, list]);
        }
        if (!this.holds(v)) continue;
        // Whoever's call it was that saw a change first: all who follow hear of it.
        const moved = texts.filter(([ws, list]) => this.count(ws, list));
        for (const [ws] of texts) this.kept.get(ws).no = v.no;
        if (moved.length) this.gate.nudge("history");
        return { v };
      }
      throw no("failed", "which conversations a phone may see isn't known");
    } finally { done(); }
  }
  // What's new in one list, each change with its number. It begins at the time, so one from before a restart is never
  // taken for a later one. Answers whether something changed since it was counted last.
  count(ws, list) {
    let k = this.kept.get(ws), changed = false;
    const fresh = !k;
    if (fresh) { k = { n: Math.max(Date.now(), (this.last.get(ws) ?? 0) + 1), at: new Map(), gone: new Map(), asked: Date.now() }; k.from = k.n; this.kept.set(ws, k); }
    const next = fresh ? k.n : k.n + 1, here = new Set();
    for (const [x, text] of list) {
      here.add(x.conv);
      if (k.at.get(x.conv)?.text === text) continue;
      k.at.set(x.conv, { text, n: next });
      k.gone.delete(x.conv);
      changed = true;
    }
    for (const conv of [...k.at.keys()]) if (!here.has(conv)) { k.at.delete(conv); k.gone.set(conv, next); changed = true; }
    for (const [conv, n] of k.gone) { if (k.gone.size <= GONE) break; k.gone.delete(conv); k.from = n; }
    if (changed) this.last.set(ws, (k.n = next));
    return changed && !fresh;
  }

  // Each second, and when rows came: whoever follows hears when one of the lists they look at isn't what it was.
  look() {
    const now = Date.now(), followed = this.followed(), look = this.gate.look(), { on, sure } = look;
    for (const [ws, k] of this.kept) if ((ws && !on.some((d) => d.id === ws)) || (!followed && Math.abs(now - k.asked) > FORGET)) this.kept.delete(ws);
    if (!this.kept.size) { this.view = null; if (this.texts.size && !followed && Math.abs(now - this.searched) > FORGET) this.texts.clear(); }
    if (!followed) { this.was = null; return; }
    const lacks = this.lacks(look);
    if (lacks) this.lacked = JSON.stringify(lacks);
    const said = JSON.stringify([this.on(), this.on("numbers"), this.reading.is(), this.lacked, on.filter((d) => d.error).map((d) => d.id), sure]);
    if (this.was !== null && this.was !== said) this.gate.nudge("history");
    this.was = said;
    for (const [conv, w] of this.wanted) {
      // Read, but nothing was asked in it yet (a stub): it still waits. One that turns out to be held back goes without a word.
      const row = this.ties.by.get(conv), c = this.ties.may(conv, look), read = Boolean(c?.row), held = c === null && row && !row.stub && !this.ties.unsure(look)?.has(conv.split("/")[0]);
      const over = !read && !w.said && inside(conv) && this.reading.readAt > w.at; // and it isn't there
      if (read || over) this.gate.nudge("history");
      w.said ||= over;
      if (read || held || Math.abs(now - w.at) > FORGET) this.wanted.delete(conv);
    }
    // What still() waits for: a read that began after the question, and agents of which nothing is unsure any more. One nudge
    // for each, and none later: a read may be about a workspace that's off and nothing else.
    let settled = false;
    for (const ms of this.due) if (this.reading.readAt > ms) { this.due.delete(ms); settled = true; }
    if (this.open.size && this.ties.unsure(look)) { const open = this.unsettled(look); for (const a of this.open) if (!open.has(a)) { this.open.delete(a); settled = true; } }
    if (settled) this.gate.nudge("history");
    if (this.looking || !this.kept.size || !this.on() || (this.holds(this.view) && [...this.kept.values()].every((k) => k.no === this.view.no))) return;
    this.looking = this.upTo([...this.kept.keys()]).catch((e) => this.log("history:", String(e?.message ?? e))).finally(() => { this.looking = null; });
  }
  forget() { this.view = null; this.was = null; this.kept.clear(); this.texts.clear(); this.wanted.clear(); this.missed.clear(); this.shown.clear(); this.due.clear(); this.open.clear(); }

  // --- what the person can read on the Mac later: that a phone looked at conversations ---

  // An answer with rows, or with a conversation's own words, counts once it has left; after() is told by the gate, with the same
  // args. at: whose it was, { ws } or { all: true }. The app leaves History with a call that only ends its following.
  looks(phone, args, ok, at) {
    if (args.follow !== false && (ok.list?.length || ok.row)) this.left.set(args, { phone, what: "chats", ...at });
    return ok;
  }
  after(ok, args) { const at = this.left.get(args); this.left.delete(args); if (ok && at) this.gate.looked?.at(at); }

  // --- the calls ---

  // Which list is asked for, or what's said instead of it.
  which(args, on) {
    const every = args.ws === undefined || args.ws === null, ws = every ? "" : args.ws, def = every ? null : on.find((d) => d.id === ws);
    if (!every && !def) throw no("not_there");
    if (!this.on()) return { instead: { off: "history" } };
    if (def?.error) return { instead: { state: "broken", line: this.mistake(def).line } };
    if (this.reading.is() === "failed" && this.reading.at === null) return { instead: { state: "failed" } };
    return { ws };
  }
  // How many belong to no workspace: said only where all are asked for.
  loose(v, ws) { return ws ? null : { on: v.now.loose, count: this.ties.waits(v.now) ? null : this.ties.loose(v.now) }; }
  // The rows that fit into one answer, from a list in order. more: whether there's one that didn't.
  fill(v, list, many, room, as = (r) => r) {
    const rows = [];
    let size = 0;
    for (const x of list) {
      const r = as(this.row(v, x), x);
      size += Buffer.byteLength(JSON.stringify(r)) + 1;
      if (rows.length === many || (rows.length && size > room)) return { rows, more: true };
      rows.push(r);
    }
    return { rows, more: false };
  }

  async list(args, on) {
    const { ws, instead } = this.which(args, on);
    if (instead) return instead;
    await this.reading.recent();
    const { v } = await this.upTo([ws]), k = this.kept.get(ws), show = { auto: args.auto === true, gone: args.gone === true };
    k.asked = Date.now();
    if (!this.ahead) this.ahead = breath().then(() => this.readied(v)).catch((e) => this.log("history:", String(e?.message ?? e))).finally(() => { this.ahead = null; });
    const chips = { all: 0, agents: {}, auto: 0, gone: 0 }, seen = [];
    for (const x of this.tops(v, ws)) {
      // Each chip's number is what waits behind it, or would with it off.
      if (this.behind(x, { ...show, gone: false }) === "gone") chips.gone++;
      if (this.behind(x, { ...show, auto: false }) === "auto") chips.auto++;
      if (this.behind(x, show)) continue;
      chips.all++;
      chips.agents[x.e.agent] = (chips.agents[x.e.agent] ?? 0) + 1;
      if (args.agent === undefined || args.agent === null || x.e.agent === args.agent) seen.push(x);
    }
    const before = place(args.before), low = place(args.low), since = args.since;
    let part = null, gone = [];
    if (!before && low && Number.isSafeInteger(since) && since >= k.from && since <= k.n) {
      const news = seen.filter((x) => byTime(x, low) <= 0 && k.at.get(x.conv).n > since), at = new Set(news.map((x) => x.conv));
      part = this.fill(v, news, MOST, LONGEST);
      gone = [...new Set([...k.gone, ...[...k.at].map(([conv, c]) => [conv, c.n])].filter(([conv, n]) => n > since && !at.has(conv)).map(([conv]) => conv))];
      if (part.more || gone.length > GONE) part = null; // too much of it is new: it begins again
      else part.more = seen.length > 0 && byTime(seen.at(-1), low) > 0;
    }
    const all = !part;
    if (all) { gone = []; part = this.fill(v, before ? seen.filter((x) => byTime(x, before) > 0) : seen, most(args.most), before ? LONGEST : FIRST); }
    const read = this.readOf(ws), state = this.reading.is();
    return {
      n: k.n, at: state === "failed" ? read : Date.now(), read, state, all, list: part.rows, gone, more: part.more, chips,
      loose: this.loose(v, ws), missing: this.lacks(v.now) ?? [], numbers: v.numbers,
    };
  }

  // What the words are looked for in, made once for each row. A folder as a phone sees it: its full path is never said.
  text(v, x) {
    const by = x.e.by?.who === "automation" ? x.e.by.name ?? "" : "", folder = this.folder(v, x), had = this.texts.get(x.conv);
    if (had?.r === x.r && had.by === by && had.folder === folder) return had;
    const { r } = x, h = r.helper, of = [this.wrote(r.title), this.wrote(r.last)?.slice(0, 240), folder, r.branch, r.model, NAMES[x.e.agent], x.e.agent, h?.name, h?.preset, r.sub?.type, by];
    const one = { r, by, folder, text: fold(of.filter(Boolean).join("\n")), first: fold(this.wrote(r.first)?.slice(0, 240)), id: fold(x.conv) };
    this.texts.set(x.conv, one);
    return one;
  }
  // The texts of all, a few at a time: made ahead once somebody looks at a list, so that the first search is quick too.
  async readied(v) {
    this.searched = Date.now();
    let from = performance.now();
    for (const x of v.by.values()) {
      this.text(v, x);
      if (performance.now() - from > SPELL) { await breath(); if (this.view !== v) return false; from = performance.now(); }
    }
    if (this.texts.size > v.by.size + GONE) for (const conv of this.texts.keys()) if (!v.by.has(conv)) this.texts.delete(conv);
    return true;
  }
  async find(args, on) {
    const { ws, instead } = this.which(args, on);
    if (instead) return instead;
    await this.reading.recent();
    const words = typeof args.words === "string" ? args.words.slice(0, WORDS) : "", asked = wordsOf(words), before = place(args.before), found = [];
    let { v } = await this.upTo([]);
    if (asked.length) for (let i = 0; i < 10 && !(await this.readied(v) && this.holds(v)); i++) ({ v } = await this.upTo([]));
    // An id is only looked into for a word of 8 letters or more: a shorter one would be in many by chance. first: a word
    // stands in the first question and nowhere else, so that's what the row shows.
    const first = new Set();
    if (asked.length) for (const x of v.by.values()) {
      if ((ws && !x.of.e.ws.includes(ws)) || (typeof args.agent === "string" && x.e.agent !== args.agent)) continue;
      const t = this.text(v, x);
      if (!hasAll(t.text, asked)) {
        const left = asked.filter((w) => !hasAll(t.text, [w]) && !(w.length >= 8 && hasAll(t.id, [w])));
        if (left.length && !hasAll(t.first, left)) continue;
        if (left.length) first.add(x);
      }
      found.push(x);
    }
    found.sort(byTime);
    const { rows, more } = this.fill(v, before ? found.filter((x) => byTime(x, before) > 0) : found, most(args.most), before ? LONGEST : FIRST, (r, x) => (first.has(x) ? { ...r, asked: short(this.wrote(x.r.first), 240), which: "first" } : r));
    return { words, read: this.readOf(ws), state: this.reading.is(), list: rows, more, count: found.length, loose: this.loose(v, ws), missing: this.lacks(v.now) ?? [], numbers: v.numbers };
  }

  // Any sub-agent's id under a conversation that may be seen is one for ties.js, as one that has just begun: it's there when it
  // has a file.
  isFile(c) {
    if (c.row || !inside(c.conv)) return true;
    const [top, name] = c.conv.split("/"), file = this.ties.may(top)?.file, own = `/${top.slice(top.indexOf(":") + 1)}.jsonl`;
    return [file, ...[...this.ties.seen(top).keys()].filter((f) => f.endsWith(own))].some((f) => f?.endsWith(".jsonl") && fs.existsSync(path.join(f.slice(0, -6), "subagents", `${name}.jsonl`)));
  }
  // One conversation in the view. One that a session holds and that isn't read yet is asked for, and whoever follows hears
  // when it's there. So is a sub-agent with a file, but one that a read since then passed over isn't there.
  async one({ conv }) {
    const { v } = await this.upTo([]), x = v.by.get(conv), c = v.all.get(conv) ?? this.ties.may(conv, v.now);
    if (x) return { v, x };
    const w = this.wanted.get(conv), sub = inside(conv);
    if (!c || c.row || !this.isFile(c) || (sub && w && this.reading.readAt > w.at)) throw no("not_there");
    if (!sub || !w) this.wanted.set(conv, { at: Date.now(), said: false });
    if (!sub) this.reading.want(conv);
    else if (!w) this.reading.soon();
    return { instead: { state: "reading" } };
  }
  async under(args, found) {
    if (!this.on()) return { off: "history" };
    const { v, x, instead } = await this.one(found);
    if (instead) return instead;
    const kids = [...x.kids].sort(byTime), before = place(args.before);
    const { rows, more } = this.fill(v, before ? kids.filter((k) => byTime(k, before) > 0) : kids, most(args.most), before ? LONGEST : FIRST);
    return { of: x.conv, list: rows, more, count: kids.length };
  }

  // Which of the conversations a phone keeps are still there. It throws away what's `gone`, so that's only said once a read
  // that began after the question didn't find it either: one that began since the last read isn't known yet. That goes for
  // every one a phone doesn't get, so why it doesn't can't be told. Until then, and while it isn't known what's off, whose a
  // folder is or whether everything of that agent is read: "reading". What's no conversation's id isn't said again.
  async still(args) {
    if (!this.on()) return { off: "history" };
    const convs = [...new Set((Array.isArray(args.convs) ? args.convs : []).filter((c) => typeof c === "string" && CONV.test(c)))].slice(0, MOST), reading = { state: "reading" };
    await this.reading.recent(); // as for a list: a phone that follows nothing brings about no read, and an agent tidies up by itself
    for (let i = 0; i < 10; i++) {
      const now = this.gate.look();
      if (!now.sure || this.ties.whole !== true || now.on.some((d) => d.error)) return reading; // look() says when that's another
      if (!this.ties.all(now)) { await this.ready(); continue; }
      const gone = [], ws = [], at = Date.now(), open = this.unsettled(now);
      let wait = false, read = false, ask = false;
      for (const conv of convs) {
        const c = this.ties.may(conv, now);
        if (c && this.isFile(c)) { ws.push([conv, [...c.ws]]); this.missed.delete(conv); continue; }
        const since = this.missed.get(conv);
        if (since === undefined || Math.abs(at - since) > MISSED) { this.missed.delete(conv); this.missed.set(conv, at); ask = true; }
        if (!(this.reading.readAt > this.missed.get(conv))) { read = true; this.due.add(this.missed.get(conv)); }
        else if (open.has(agentOf(conv))) { wait = true; this.open.add(agentOf(conv)); } // it was read since: asking for one more doesn't help
        else gone.push(conv);
      }
      for (const conv of this.missed.keys()) { if (this.missed.size <= GONE) break; this.missed.delete(conv); }
      // Asked again while the read for it runs, or waits its turn: that one is enough.
      if (ask || (read && !this.reading.child && !this.reading.asked)) this.reading.soon();
      if (read || wait) return reading;
      for (const conv of gone) this.missed.delete(conv);
      return { gone, ws: Object.fromEntries(ws) };
    }
    return reading;
  }
  // The agents of which one that's held back may turn out not to be: some of theirs are in doubt, couldn't be read, or are
  // packed and still to be counted. Those that a workspace that's off has for sure stay held back, and say nothing here.
  unsettled(now) {
    const out = new Set((this.lacks(now) ?? []).filter((m) => m.why === "unreadable").map((m) => m.agent)), counts = this.reading.later !== this.reading.stuck;
    for (const [conv, why] of this.ties.unsure(now) ?? []) if (why === "doubt" || (why === "later" && counts)) out.add(agentOf(conv));
    return out;
  }

  async details(found) {
    if (!this.on()) return { off: "history" };
    const { v, x, instead } = await this.one(found);
    if (instead) return instead;
    const { r } = x;
    const out = { row: this.row(v, x), first: short(this.wrote(r.first), 240), last: short(this.wrote(r.last), 240), said: r.said ? short(r.said, 240) : null, from: x.began, to: num(r.at) ?? x.began };
    if (!v.numbers) return { ...out, numbers: false };
    const all = [], seen = new Set();
    const visit = (y) => { if (seen.has(y)) return; seen.add(y); all.push(y); for (const k of [...y.kids].sort((a, b) => a.began - b.began || byTime(a, b))) visit(k); };
    visit(x);
    const parts = all.slice(0, PARTS).map((y) => {
      const t = y.r.totals ?? null, cost = costOf(t), inParent = y.r.inParent === true && y !== x;
      return {
        conv: y.conv, name: this.name(y), title: this.askedFor(y), agent: y.e.agent, model: short(y.r.model, 80), self: y === x, sub: y.sub || Boolean(y.r.sub), in: num(t?.in), cacheWrite: num(t?.cacheWrite), cacheRead: num(t?.cacheRead), out: num(t?.out), calls: num(t?.calls),
        cost, kind: cost === null ? null : KIND[t.costKind] ? t.costKind : "estimated", workMs: num(t?.workMs), inParent, why: cost === null && !inParent ? this.why(y) : null,
      };
    });
    const list = Array.isArray(r.compacted) ? r.compacted : [];
    return {
      ...out, context: num(r.context), compactions: list.slice(-20).reverse().map((c) => ({ at: num(c.at), trigger: ["auto", "manual"].includes(c.trigger) ? c.trigger : null, before: num(c.pre), after: num(c.post) })),
      total: this.total(all, x), parts, more: all.length - parts.length, numbers: true,
    };
  }
  // A tree's numbers: each conversation with its own sub-agents is one family that the reader added up (no message twice),
  // and the families are added up here, their working time laid over each other.
  total(all, top) {
    const t = { in: 0, cacheWrite: 0, cacheRead: 0, out: 0, calls: 0 }, turns = [];
    let any = false;
    for (const y of all) {
      // Asked for a sub-agent itself: its own numbers, and those of its own.
      const of = !y.sub ? y.r.family : top.sub && under(y, top) ? y.r.totals : null;
      if (!of) continue;
      any = true;
      for (const n of Object.keys(t)) t[n] += num(of[n]) ?? 0;
      if (Array.isArray(y.r.turns)) for (const [a, b] of y.r.turns) turns.push([a, b]);
    }
    return any ? { count: all.length, ...t, cost: top.usd, kind: KINDS[top.kinds], workMs: laid(turns) } : null;
  }
}

// Whether y is top, or a sub-agent under it with nothing but sub-agents in between.
function under(y, top) { for (let i = 0; y?.sub && i < 50; i++, y = y.up) if (y === top) return true; return false; }
// How long the turns took together, the ones at the same time once.
function laid(turns) {
  let ms = 0, end = -Infinity;
  for (const [a, b] of turns.sort((x, y) => x[0] - y[0])) { if (b > end) { ms += b - Math.max(a, end); end = b; } }
  return ms;
}
