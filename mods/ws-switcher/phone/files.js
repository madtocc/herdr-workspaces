// The files of a workspace for a phone: folders, the search, a file's text, where a path leads, what's shared, and the bytes
// of a whole file. Here is what the calls have in common: who may ask, how long it may take, and what's written down. The
// person's files themselves are only touched by the reader (filereader.js, over fileask.js), by the rule of fence.js.
//
// A call works with `on`, what the gate found, and never with the workspace the phone named. on.says: there's nothing to
// open (the settings have a mistake, or a disk doesn't answer), and this is the answer.

import { no, short } from "./homes.js";
import { fenceOf, namesOf, holds, covers, inOf, isDark } from "./fence.js";
import { Reader } from "./fileask.js";
import { Follow } from "./filefollow.js";
import { Bytes } from "./bytes.js";
import { isSecretName } from "./secret.js";
import { briefOf } from "./setfacts.js";

const SLOW = 2000;          // ms an answer may take
const LEAST = 200;          // ms the reader gets, however long the rest took
const PIECE = 10000;        // ms for the next bytes of an open file
const HOUR = 3600000;       // so long bytes may follow a yes
const SESSIONS = 50, TEXTS = 40, KEPT = 5000;
const SHARED = ["file", "text", "lines"];

const tick = (ms) => { let t; const p = new Promise((r) => { t = setTimeout(r, ms, "late"); }); return { p, stop: () => clearTimeout(t) }; };
const join = (dir, names) => [dir === "/" ? "" : dir, ...names].join("/") || "/";
// The closest place by its name alone, whatever is there and whoever's it is.
const closest = (ground, at) => ground.places.reduce((best, p) => (holds(p.at, at) && !(best && holds(p.at, best.at)) ? p : best), null);
// What a phone may hand to the reader. Full folders come from the Mac alone.
const plain = ({ folders, follow, z, ...args }) => args;

export class Files {
  // home, homes, gate, engine, log: as in reads.js. appHome: the folder of Herdr's window. chats: folders(conv, row) says
  // where the agent of a conversation worked, { now, began, branch }, and nameOf(conv) which session holds it, or null.
  // mistake(def): the mistake in a workspace's settings, { line }, null for one that isn't in a line (settings.js).
  constructor({ home, appHome, homes, gate, engine, sessions = null, papers = null, chats = null, mistake, now = Date.now, log = () => {}, reader = {}, follow = {} }) {
    Object.assign(this, { appHome, homes, gate, engine, sessions, papers, chats, mistake, now, log, used: new Set(), acts: new Map(), shown: new Set(), left: new WeakMap(), open: new Map(), ends: new WeakSet() });
    this.fence = fenceOf(homes, gate, log);
    this.reader = new Reader({ home, log, tell: (ws) => gate.nudge("files", ws), saved: (key) => this.follow.saved(key), opened: (notes) => this.fence.opened(notes), ...reader });
    this.follow = new Follow({ look: (...a) => this.look(...a), nudge: (ws) => gate.nudge("files", ws), watch: (list) => this.reader.watch(list), may: (ws, at) => this.fence.mayRead(ws, at), log, now, ...follow });
    const file = this.fence.kind(), after = (call) => (line, ok, _word, args) => this.after(call, line, ok, args), follows = { what: "files", key: (args, on) => (Array.isArray(on) ? on[0].id : on.ws) };
    gate.kind("file", { find: (args, now) => this.find(file, args, now), may: (args, now, on) => (on?.says ? now.on.some((d) => d.id === on.ws) : file.may(args, now, on)) });
    // sound: a spec's episode, which listens.js knows how to find and who may have it.
    this.sound = null;
    gate.kind("from", { find: (args, now, line) => (args.what === "sound" ? this.sound?.find(args, now) ?? null : this.from(args, now, line)), may: (args, now, on) => (args.what === "sound" ? this.sound?.may(args, now) === true : args.session !== undefined ? gate.may(args.session, args.made) : args.item !== undefined ? this.mayPaper(args, now) : gate.kinds.get(this.kindOf(args))?.may(args, now, on)) });
    gate.add("files", "one", (phone, args, _line, [w]) => this.start(phone, args, w), after("files"), false, follows)
      .add("files_in", "file", (phone, args, _line, on) => this.read("files_in", phone, args, on, (ok) => Array.isArray(ok.rows)), after("files_in"), false, follows)
      .add("files_find", "one", (_phone, args, line, [w]) => this.search(args, line, w))
      .add("file", "file", (phone, args, _line, on) => this.read("file", phone, args, on, (ok) => ok.kind !== undefined), after("file"), false, follows)
      .add("file_line", "file", (phone, args, _line, on) => this.read("file_line", phone, args, on, (ok) => ok.text !== undefined), after("file_line"))
      .add("file_words", "file", (phone, args, _line, on) => this.read("file_words", phone, args, on), after("file_words"))
      .add("files_lead", "from", (_phone, args, line, on) => this.lead(args, line, on))
      .add("files_tell", "file", (_phone, args, _line, on) => this.told(args, on))
      .add("files_share", "from", (phone, args, _line, on) => this.share(phone, args, on));
    this.colors = null; // (args, on, part): the colours beside a part of a file, by changes.js
    this.edits = null;  // (args, on, ok): whether that file may be changed from a phone, by filesave.js
    this.bytes = new Bytes({ gate, kind: "from", log }).from("file", (args, on, phone) => this.whole(phone, args, on));
    gate.onOff((on) => this.onOff(on));
  }
  stop() { this.follow.stop(); this.reader.stop(); }

  // --- who may ask ---

  broken(def) { return { state: "broken", line: this.mistake(def).line }; }
  // What a workspace may see now, or null when that took too long: a disk doesn't answer. until: when it has to be known.
  async ground(ws, until) {
    this.used.add(ws);
    const t = tick(Math.max(0, until - Date.now())), g = this.fence.ground(ws);
    g.catch(() => {});
    try {
      const r = await Promise.race([g, t.p]);
      if (r !== "late") return { ...r, app: this.appHome };
      g.then(this.later(ws), () => {});
      return null;
    } finally { t.stop(); }
  }
  async find(file, args, now) {
    const { ws, place, path } = args, until = Date.now() + SLOW, def = now.on.find((d) => d.id === ws);
    if (!def || typeof place !== "string" || typeof path !== "string") return null;
    if (def.error) return { ws, says: this.broken(def) };
    namesOf(path);
    const t = tick(SLOW), found = file.find(args, now);
    this.used.add(ws);
    found.catch(() => {});
    try {
      const on = await Promise.race([found, t.p]);
      if (on === "late") { found.then(this.later(ws), () => {}); return { ws, slow: true, says: { place, path, state: "slow" } }; }
      return on && Object.assign(on, { until, ground: { ...on.ground, app: this.appHome } });
    } finally { t.stop(); }
  }
  kindOf(args) { return args.conv !== undefined ? "conv" : "file"; }
  // From one thing alone: a conversation, a session, a place, or a spec, a decision or the brief (item). A whole file or a
  // picture out of a place never goes by the right to one of the others.
  async from(args, now, line) {
    if (["conv", "session", "place", "item"].filter((k) => args[k] !== undefined).length !== 1) return null;
    if (args.of === "chat" ? args.conv === undefined : args.place === undefined && ["whole", "screen"].includes(args.what)) return null;
    if (args.item !== undefined) return this.paper(args, now);
    if (args.session === undefined) return (await this.gate.kinds.get(this.kindOf(args))?.find(args, now, line)) ?? null;
    await this.gate.settle();
    return { ws: this.gate.session(args.session, args.made).ws, until: Date.now() + SLOW };
  }

  // A spec, a decision or the brief of a workspace: { ws, item: what it's called }, or null.
  async paper({ ws, item }, now) {
    const def = now.on.find((d) => d.id === ws), until = Date.now() + SLOW;
    if (!def || typeof item !== "string") return null;
    await this.gate.settle();
    if (item === "brief") return (await briefOf(def, { gate: this.gate, homes: this.homes, now })) && { ws, item };
    for (const what of ["specs", "decisions"]) {
      try { return { ws, item: (await this.papers.find(def, item, what, until)).x.r.title }; } catch (e) { if (e?.word !== "not_there") throw e; }
    }
    return null;
  }
  mayPaper({ ws, item }, now) {
    const def = now.on.find((d) => d.id === ws), of = def && item !== "brief" ? this.papers.of(def, now) : null;
    return Boolean(def) && (!of || [...of.specs, ...of.decisions].some((x) => x.r.id === item));
  }

  // --- the reader's answers ---

  // One call of the reader for what the gate found: its ok, or null when it took too long.
  async ask(fn, args, on, after = null) {
    const r = await this.reader.ask({ fn, ground: on.ground, args: plain(args) }, { within: Math.max(LEAST, on.until - Date.now()), after });
    if (r.slow) return null;
    if ("at" in on) on.at = r.at;
    return r.ok;
  }
  // The calls with a path. sees(ok): whether the phone sees something of the workspace by it.
  async read(fn, phone, args, on, sees = () => false) {
    const ok = on.says ?? (await this.ask(fn, args, on, this.later(on.ws))) ?? { place: args.place, path: args.path, state: "slow" };
    if (fn === "file" && ok.text !== undefined) Object.assign(ok, await this.colors?.(args, on, ok));
    if (fn === "file") Object.assign(ok, await this.edits?.(args, on, ok));
    const { opened = false, ...says } = ok, content = says.text !== undefined || says.hits !== undefined || (says.kind !== undefined && says.mark !== undefined);
    this.leaves(args, { ws: on.ws, ok: says, at: [on.at ?? []].flat()[0] ?? null, ground: on.ground }, () => {
      if (sees(says)) this.gate.looked?.at({ phone, ws: on.ws, what: "files" });
      if (content) this.showed(phone, on, args, opened);
    });
    return says;
  }
  // Done once the answer has left. The gate hands the same args to both.
  leaves(args, it, fn) { this.left.set(args, { it, fn }); }
  after(call, line, ok, args) {
    const { it, fn } = this.left.get(args) ?? {};
    this.left.delete(args);
    if (args.follow === false && !["files", "files_in"].some((c) => line.follows?.has(c))) this.closes(line);
    if (!ok) return;
    fn?.();
    this.follow.heard(line, call, args, it);
    // Whoever opens Files may search next: the names are read once the folder is on its way. Not for one further down.
    if (args.follow !== false && it?.ground && (call === "files" || (call === "files_in" && (it.ok.path ?? args.path) === ""))) {
      this.opens(line, it.ws);
      this.reader.ahead(it.ws, it.ground);
    }
  }
  // Which workspace's Files a phone has open. When none has, names that nobody asked for aren't read on.
  opens(line, ws) {
    if (this.open.get(line) === ws) return;
    this.closes(line);
    this.open.set(line, ws);
    if (!this.ends.has(line)) { this.ends.add(line); line.onEnd(() => this.closes(line)); }
  }
  closes(line) {
    const ws = this.open.get(line);
    if (this.open.delete(line) && ![...this.open.values()].includes(ws)) this.reader.leave(ws);
  }
  // What a followed call would answer now, for nobody: { ok, at }, or null for a workspace that's off.
  async look(call, ws, args) {
    const def = this.gate.look().on.find((d) => d.id === ws), on = { until: Date.now() + SLOW, at: null };
    if (!def) return null;
    if (def.error) return { ok: this.broken(def) };
    on.ground = await this.ground(ws, on.until);
    if (on.ground && call !== "files" && !on.ground.places.some((p) => p.key === args.place)) throw no("not_there");
    const ok = on.ground && (await this.ask(call, args, on));
    return { ok: ok ?? { state: "slow" }, at: on.at?.[0] ?? null };
  }

  // Something behind a lock was opened: once for each time, and also when a phone comes to it another way than by opening it.
  showed(phone, on, { path }, opened) {
    const at = [on.at ?? []].flat()[0];
    if (!at || ![path, at].some(isSecretName)) return;
    const key = `${phone.id} ${on.ws} ${at}`, had = this.shown.has(key);
    this.shown.add(key);
    if (this.shown.size > KEPT) this.shown.delete(this.shown.keys().next().value);
    if (opened || !had) this.gate.looked?.note({ phone, what: "show", ws: on.ws, on: this.nameOf(on.ground, at), of: "file" });
  }
  // A file's name as the search shows it: with its project in front, but for one in the root itself.
  nameOf(ground, at) {
    const p = closest(ground, at), rel = inOf(at, p.at);
    return p.kind === "root" ? rel : `${p.name}/${rel}`;
  }

  // The calls of a whole workspace. The gate only asks at the end whether it's still on. So what the answer was made from is
  // held against what's known then: with something of it switched off meanwhile it's made anew.
  async steady(ws, until, make) {
    for (let i = 0; i < 3; i++) {
      const ground = await this.ground(ws, until), r = await make(ground, until);
      if (!ground || this.still(ground)) return r;
      until = Date.now() + SLOW;
    }
    throw no("busy", "what's on changes all the time");
  }
  still(was) {
    const g = this.fence.known(was.ws);
    if (!g) return false;
    const keys = new Set(g.places.map((p) => p.key));
    return was.places.every((p) => keys.has(p.key)) && g.off.every((o) => was.off.includes(o)) && g.dark.every((d) => was.dark.includes(d));
  }
  later(ws) { return () => this.gate.nudge("files", ws); }

  async start(phone, args, def) {
    const until = Date.now() + SLOW, ws = def.id, on = { at: null };
    const ok = def.error ? this.broken(def) : await this.steady(ws, until, async (ground, until) => (ground && (await this.ask("files", args, Object.assign(on, { ground, until }), this.later(ws)))) ?? this.bare(ws));
    this.leaves(args, { ws, ok, at: on.at?.[0] ?? null, ground: on.ground }, () => { if (ok.projects) this.gate.looked?.at({ phone, ws, what: "files" }); });
    return ok;
  }
  // The folders by their names, while a disk doesn't answer.
  bare(ws) {
    const g = this.fence.known(ws);
    if (!g) throw no("busy", "folders are still being read");
    const line = (p) => ({ place: p.key, name: p.name, ...(p.branch ? { branch: p.branch } : p.commit ? { commit: p.commit } : {}), state: "reading" });
    const all = (p) => ({ ...line(p), trees: g.places.filter((t) => t.of === p.key).map(line) }), root = g.places.find((p) => p.kind === "root");
    return { n: 0, at: this.now(), state: "reading", ...(root ? { root: all(root), rest: { rows: [], total: 0, next: null } } : { none: "no_root" }), projects: g.places.filter((p) => p.kind === "project").map(all) };
  }

  // While an answer says that names are still being read, its line hears of more without a word of its own.
  hears(line, call, ws) { this.gate.follow(line, call, { what: "files", key: () => ws }, {}, null); }
  async search(args, line, def) {
    if (def.error) return this.broken(def);
    const until = Date.now() + SLOW, ws = def.id;
    this.hears(line, "files_find", ws);
    this.opens(line, ws); // its box is
    let ok = null;
    try {
      ok = await this.steady(ws, until, async (ground, until) => (ground && (await this.ask("files_find", args, { ground, until }, this.later(ws)))) ?? { n: 0, at: this.now(), words: String(args.words ?? ""), state: "reading", rows: [], total: 0, names: 0 });
    } finally { if (ok?.state !== "reading") this.gate.unfollow(line, "files_find"); }
    return ok;
  }

  async lead(args, line, on) {
    const text = Array.isArray(args.text) ? args.text : [];
    if (args.item !== undefined) throw no("not_there");
    if (text.length > TEXTS) throw no("too_long");
    if (on.says && !on.slow) return on.says;
    let folders = null, { ws } = on;
    if (args.session !== undefined) {
      const t = this.engine.terminals.get(args.session);
      folders = { now: t?.folder || null, began: t?.began || null };
    } else if (args.conv !== undefined) {
      folders = (await this.chats?.folders(args.conv, args.row)) ?? {};
      const of = [on.ws ?? []].flat(), own = this.fence.ownerOf(folders.now ?? folders.began ?? "/")?.id;
      ws = of.includes(own) ? own : of[0];
      if (!ws) return { ws: null, leads: text.map(() => ({ to: "outside" })) };
    }
    const def = this.gate.ws(ws), until = on.until ?? Date.now() + SLOW, given = folders ? { text } : { text, place: args.place, path: args.path };
    if (def.error) return this.broken(def);
    const reading = { ws, leads: text.map(() => ({ to: "reading" })) };
    this.hears(line, "files_lead", ws);
    let ok = null;
    try {
      ok = on.slow ? reading : await this.steady(ws, until, async (ground, until) => {
        const r = ground && (await this.reader.ask({ fn: "files_lead", ground, args: { ...given, ...(folders && { folders }) } }, { within: Math.max(LEAST, until - Date.now()), after: this.later(ws) }));
        return r?.ok ?? reading;
      });
    } finally { if (!ok?.leads.some((l) => l.to === "reading")) this.gate.unfollow(line, "files_lead"); }
    return ok;
  }

  // --- what leaves the app ---

  // By the names alone, so the answer is the same whether something is there, or whose it is.
  async told(args, on) {
    if (on.says) return on.says;
    const sessions = Array.isArray(args.sessions) ? args.sessions : [], names = namesOf(args.path), { ground } = on;
    if (sessions.length > SESSIONS) throw no("too_long");
    if (isSecretName(args.path)) return { no: "secret" };
    const full = join(ground.places.find((p) => p.key === args.place).at, names), near = closest(ground, full)?.key;
    // Only when it opens, the name of what a link leads to counts for the lock.
    const r = await this.reader.ask({ fn: "locked", ground, args: { place: args.place, path: args.path } }, { within: Math.max(LEAST, on.until - Date.now()) }).catch(() => null);
    if (r?.ok === true) return { no: "secret" };
    await this.gate.settle();
    const rows = [];
    for (const s of sessions) {
      const [session, made] = Array.isArray(s) ? s : [], t = this.engine.terminals.get(session);
      if (!t || this.gate.sessionAt(session, made)?.ws !== on.ws) continue;
      let at = this.real(on.ws, t.folder);
      // It stands in what's switched off: not a word of that.
      if (at && (isDark(ground, at) || ground.off.some((d) => covers(d, at)))) at = null;
      const inIt = at && holds(at, full);
      rows.push({ session, made, path: inIt ? inOf(full, at) || "." : full, ...(at && near && closest(ground, at)?.key === near && { near: true }) });
    }
    return { full, rows };
  }
  // A session's folder as the disk has it, by what's known of the workspace's folders: it may be written through a link.
  real(ws, folder) {
    const def = this.gate.ws(ws);
    for (const f of [def.root, ...def.listed]) { const [as, is] = f ? this.homes.ways(def, f) : []; if (is && holds(as, folder)) return join(is, inOf(folder, as).split("/").filter(Boolean)); }
    return folder || null;
  }

  async share(phone, args, on) {
    if (on.says) return on.says;
    const { act, what } = args, now = this.now();
    // Out of a session or a spec only its whole text goes.
    if (typeof act !== "string" || !/^[0-9a-f]{16}$/.test(act) || !SHARED.includes(what) || ((args.session ?? args.item) !== undefined && what !== "text")) throw no("failed", "files_share: no act, or nothing that's shared");
    const one = { phone: phone.id, what, ws: on.ws ?? null, at: null, mark: null, conv: args.conv ?? null, row: args.row ?? null, session: args.session ?? null, made: args.made ?? null, item: args.item ?? null, when: now };
    let name = null, item = null; // which file, and which session or spec
    const from = args.conv !== undefined ? "chat" : null;
    if (args.conv !== undefined) {
      one.ws = [on.ws ?? []].flat()[0] ?? null;
      item = await this.chats?.nameOf?.(args.conv);
    } else if (args.session !== undefined) item = this.sessions?.named(args.session)?.name;
    else if (args.item !== undefined) item = on.item;
    else {
      if (!on.ground) throw no("not_there");
      if (typeof args.mark !== "string") throw no("changed");
      const ok = await this.ask("file", { place: args.place, path: args.path, since: args.mark }, on);
      if (!ok) return { place: args.place, path: args.path, state: "slow" };
      if (ok.state) return ok;
      if (ok.secret) return { no: "secret" };
      if (ok.changed && what === "file") throw no("changed"); // words on the screen may be of the version before
      Object.assign(one, { at: on.at[0], mark: args.mark });
      name = this.nameOf(on.ground, one.at);
    }
    item = item == null ? null : short(item, 80);
    // One number is for one thing. The Mac's list still has it after a restart.
    const key = `${phone.id} ${act}`, had = this.acts.get(key), same = (a, b, keys) => keys.every((k) => (a[k] ?? null) === (b[k] ?? null));
    const noted = this.gate.looked?.things.find((e) => e.phone === phone.id && e.n === act), of = what;
    if (had ? !same(had, one, ["what", "ws", "at", "mark", "conv", "row", "session", "made", "item"]) : noted && !same(noted, { what: "share", ws: one.ws, on: name, item, from, of }, ["what", "ws", "on", "item", "from", "of"])) throw no("failed", "files_share: the act of something else");
    // Nothing leaves that isn't on the Mac's list.
    if (!this.gate.looked?.note({ phone, what: "share", ws: one.ws, on: name, item, from, of, n: act, first: true })) throw no("failed", "files_share: the list can't be written");
    for (const [k, a] of this.acts) if (Math.abs(now - a.when) >= HOUR || this.acts.size >= KEPT) this.acts.delete(k); else break;
    this.acts.delete(key);
    this.acts.set(key, one);
    return { yes: true };
  }

  // A whole file for bytes.js.
  async whole(phone, args, on) {
    if (on.says) return { head: on.says };
    if (!on.ground) throw no("not_there");
    const r = await this.reader.ask({ fn: "bytes", ground: on.ground, args: plain(args) }, { within: Math.max(LEAST, on.until - Date.now()) });
    if (r.slow) return { head: { place: args.place, path: args.path, state: "slow" } };
    on.at = r.at;
    const { head: { opened = false, ...head }, h } = r.ok;
    if (!h) return { head };
    const held = async (fn, more = {}) => {
      const x = await this.reader.ask({ fn, h, ...more }, { within: PIECE, reader: r.reader });
      if (x.slow) throw no("failed", "a file isn't read on");
      return x.ok;
    };
    const close = () => (r.reader.over ? null : held("close"));
    if (args.act !== undefined) {
      const a = this.acts.get(`${phone.id} ${args.act}`), yes = a && a.what === "file" && a.ws === on.ws && a.at === r.at[0] && Math.abs(this.now() - a.when) < HOUR;
      if (!yes || a.mark !== head.mark) { await close(); throw no(yes ? "changed" : "not_asked"); }
    }
    let began = false;
    const read = async (at, most) => {
      const b = await held("read", { at, most });
      if (!began) {
        began = true;
        this.gate.looked?.at({ phone, ws: on.ws, what: "files" });
        this.showed(phone, on, args, opened);
      }
      return b;
    };
    return { head, read, check: () => held("check"), close };
  }

  // --- switched off ---

  onOff(on) {
    for (const ws of this.used) {
      if (on.includes(ws)) continue;
      this.used.delete(ws);
      this.follow.drop(ws);
      this.reader.drop(ws);
      for (const [k, a] of this.acts) if (a.ws === ws) this.acts.delete(k);
      for (const k of this.shown) if (k.split(" ")[1] === ws) this.shown.delete(k);
    }
    this.follow.again();
    this.fence.ready().catch(() => {}); // the folders of one that was on are only looked at again now and then
  }
}
