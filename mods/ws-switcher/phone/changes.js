// What differs from the main branch, for a phone: the calls, who may ask them, and word when something changed. All reading of
// repos is done by a process of its own (changesread.js), kept by the same Reader as that of files (fileask.js). What a
// workspace may see goes along with each question, made anew each time, so a switch counts from the next one on.
//
// on.says: there's nothing to read (the settings have a mistake, or a disk doesn't answer), and this is the answer.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { no } from "./homes.js";
import { Reader } from "./fileask.js";
import { LINES, languageOf } from "./colours.js";

const FILE = fileURLToPath(new URL("changesread.js", import.meta.url));
const SLOW = 2000, SPARE = 300; // ms a list may take, and what of it is for the way
const HANGS = 20000;            // ms one call may take before the process is a new one
const PIECE = 10000;            // ms for the next bytes of a picture
const BESIDE = 100;             // ms a file's text waits for its colours
const IDLE = 60000;             // ms without a call after which the process ends
const TICK = 1000, EVERY = 30000; // how often it's looked who follows, and all that's followed is asked for whatever was heard
const LONGEST = 60000, KEPT = 5000;

const pick = (args, ...names) => Object.fromEntries(names.filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));
const ONE = ["place", "path", "what", "from", "upto", "most", "mark", "since", "line", "old_line", "words", "show", "row", "char"];

export class Changes {
  // home, gate, log: as in reads.js. files: files.js, whose rules for a place, a path and a workspace are taken here too.
  constructor({ home, gate, files, now = Date.now, log = () => {}, reader = {}, tick = TICK, every = EVERY }) {
    Object.assign(this, { gate, files, now, log, tick, every, used: new Set(), shown: new Set(), left: new WeakMap(), saidTo: new WeakMap(), lines: new Map(), looking: new Map(), timer: null, watched: "[]", lookedAt: 0, began: 0, wait: TICK });
    this.reader = new Reader({ home, file: FILE, idle: IDLE, hangs: HANGS, log: (...a) => log("changes:", ...a), tell: (ws) => this.nudge(ws), saved: (m) => this.saved(m), opened: (notes) => files.fence.opened(notes), ...reader });
    const file = gate.kinds.get("file"), whole = (args) => ({ ...args, path: "" }), after = (line, ok, _word, args) => this.after(line, ok, args);
    // A place without a path: by the rule of a path.
    gate.kind("place", { find: (args, now, line) => file.find(whole(args), now, line), may: (args, now, on) => file.may(whole(args), now, on) });
    gate.add("changes", "one", (phone, args, _line, [def]) => this.list(phone, args, def), (line, ok, _word, args) => { this.after(line, ok, args); this.heard(line, ok, args); }, false, { what: "changes", key: (_args, on) => on[0].id })
      .add("changes_files", "place", (phone, args, _line, on) => this.checkout(phone, args, on), after)
      .add("changes_file", "file", (phone, args, _line, on) => this.one("changes_file", phone, args, on), after)
      .add("changes_line", "file", (phone, args, _line, on) => this.one("changes_line", phone, args, on), after)
      .add("colors", "file", (phone, args, _line, on) => this.one("colors", phone, args, on), after);
    files.colors = (args, on, part) => this.beside(args, on, part);
    files.bytes.from("screen", (args, on, phone) => this.screen(phone, args, on));
    gate.onOff((on) => this.onOff(on));
  }

  // --- the calls ---

  // One question for the process: { ok, at }, or null when it takes too long. after(): it's worth asking again.
  async ask(fn, args, ground, { within, ms, after = null }) {
    this.used.add(ground.ws);
    const r = await this.reader.ask({ fn, ground, args, ms }, { within, after });
    return r.slow ? null : r;
  }
  // A list: after two seconds there's an answer, whatever is still being read.
  short(ws, fn, args, ground, until) {
    const within = Math.max(200, until - Date.now());
    return this.ask(fn, args, ground, { within, ms: Math.max(100, within - SPARE), after: () => this.nudge(ws) });
  }
  async list(phone, args, def) {
    if (def.error) return this.files.broken(def);
    const ws = def.id, ok = await this.files.steady(ws, Date.now() + SLOW, async (ground, until) => (ground && (await this.short(ws, "changes", { ...pick(args, "since"), follow: args.follow === true, clean: args.clean === true }, ground, until))?.ok) || { n: 0, at: this.now(), all: true, state: "reading", looked: 0, rows: [], ...(args.clean === true && { clean: [] }) });
    this.saidTo.set(args, ok.n);
    if (ok.rows && !ok.none) this.leaves(args, () => this.gate.looked?.at({ phone, ws, what: "changes" }));
    return ok;
  }
  async checkout(phone, args, on) {
    if (on.says) return on.says;
    const { ws } = on, ok = await this.files.steady(ws, on.until, async (ground, until) => {
      if (!ground) return null;
      if (!ground.places.some((p) => p.key === args.place)) throw no("not_there");
      const r = await this.short(ws, "changes_files", pick(args, "place", "what", "from", "most", "n", "since"), ground, until);
      Object.assign(on, { ground, at: r?.at ?? null });
      return r?.ok.late ? null : r?.ok;
    });
    if (!ok) return this.names(args, on);
    if (ok.rows) this.leaves(args, () => this.gate.looked?.at({ phone, ws, what: "changes" }));
    return ok;
  }
  // A checkout by its names, while git or a disk doesn't answer. A next part has none to give: the app keeps what it shows.
  names(args, { ground }) {
    if (args.n !== undefined || args.from > 0) return { place: args.place, path: "", state: "slow" };
    const p = ground.places.find((x) => x.key === args.place), of = ground.places.find((x) => x.key === p.of) ?? p;
    return { n: 0, at: this.now(), what: args.what === "open" ? "open" : "all", row: { place: p.key, repo: of.name, kind: p.kind === "tree" ? "worktree" : "project", ...(p.branch ? { branch: p.branch } : p.commit ? { commit: p.commit.slice(0, 7) } : {}), state: "reading" }, files: 0, state: "reading", from: 0, rows: [] };
  }
  async one(fn, phone, args, on) {
    if (on.says) return on.says;
    const r = await this.ask(fn, pick(args, ...ONE), on.ground, { within: HANGS });
    if (!r) throw no("failed", `${fn} took too long`);
    on.at = r.at;
    const { lock = false, ...ok } = r.ok, what = fn === "colors" && args.what === undefined ? "files" : "changes";
    if (ok.kind !== undefined || ok.text !== undefined || ok.colors !== undefined) this.leaves(args, () => {
      this.gate.looked?.at({ phone, ws: on.ws, what });
      if (lock) this.showed(phone, on, args, what, fn === "changes_file" && ["from", "mark", "since", "line", "old_line", "words"].every((k) => args[k] === undefined));
    });
    return ok;
  }

  // The colours that go along with a part of a file in Files: { colors }, { later: true } while they're being made, or {}. They
  // come from here so that they're the ones `colors` gives, made once. The process isn't to blame when they take longer than
  // the text waits, so it isn't told of that. Text that's asked for in full is for reading as Markdown or for copying, but a drawing's.
  async beside(args, on, { mark, kind, text, first, char, lines }) {
    const breaks = text.split("\n").length - 1, upto = first + breaks + (text.endsWith("\n") ? 0 : 1);
    if (!text || !(lines <= LINES) || (args.full === true && kind !== "drawing") || (first === 1 && !languageOf(args.path, text.slice(0, 200).split("\n")[0]))) return {};
    const made = this.ask("colors", { ...pick(args, "place", "path", "show"), mark, from: first, upto }, on.ground, { within: HANGS })
      .then((r) => r?.ok.colors, (e) => { if (e?.word !== "changed") this.log("colours beside a file:", e?.word ?? e?.name); });
    let timer;
    const late = new Promise((r) => { timer = setTimeout(r, Math.max(0, Math.min(BESIDE, on.until - Date.now())), null); }), colors = await Promise.race([made, late]);
    clearTimeout(timer);
    if (colors === null) return { later: true };
    if (colors === undefined) return {};
    return { colors: char ? colors.replace(/^[^;]*/, "") : colors }; // it begins inside a line, and they're counted from its start
  }

  // Done once the answer has left. The gate hands the same args to both.
  leaves(args, fn) { this.left.set(args, fn); }
  after(_line, ok, args) { const fn = this.left.get(args); this.left.delete(args); if (ok) fn?.(); }
  // Something behind a lock was opened: once for each time, and also when a phone comes to it another way than by opening it.
  // opened: by the call that opens a change, not by one that goes on in it. Files knows itself what was opened there.
  showed(phone, on, args, what, opened) {
    if (what === "files") return this.files.showed(phone, on, args, false);
    const p = on.ground.places.find((x) => x.key === args.place), at = path.join(p.at, args.path), key = `${phone.id} ${on.ws} ${at}`, had = this.shown.has(key);
    this.shown.add(key);
    if (this.shown.size > KEPT) this.shown.delete(this.shown.keys().next().value);
    if (opened || !had) this.gate.looked?.note({ phone, what: "show", ws: on.ws, on: this.files.nameOf(on.ground, at), of: "change" });
  }

  // A picture for the screen, as it is or was, for bytes.js.
  async screen(phone, args, on) {
    if (on.says) return { head: on.says };
    if (!on.ground) throw no("not_there");
    const r = await this.reader.ask({ fn: "screen", ground: on.ground, args: pick(args, "place", "path", "most", "side", "for", "show") }, { within: HANGS });
    if (r.slow) throw no("failed", "a picture took too long");
    this.used.add(on.ws);
    on.at = r.at;
    const { head: { lock = false, ...head }, h } = r.ok, what = args.side === "old" || args.for !== undefined ? "changes" : "files";
    if (!h) return { head };
    const held = async (fn, more = {}) => {
      const x = await this.reader.ask({ fn, h, ...more }, { within: PIECE, reader: r.reader });
      if (x.slow) throw no("failed", "a picture isn't read on");
      return x.ok;
    };
    let began = false;
    const read = async (at, most) => {
      const b = await held("read", { at, most });
      if (!began) {
        began = true;
        this.gate.looked?.at({ phone, ws: on.ws, what });
        if (lock) this.showed(phone, on, args, what, false);
      }
      return b;
    };
    return { head, read, check: () => held("check"), close: () => (r.reader.over ? null : held("close")) };
  }

  // --- who follows, and what they hear ---

  nudge(ws) { this.gate.nudge("changes", ws); }
  // An answer of `changes` left on a line, or didn't. The gate knows whom the line follows (gate.js follow()).
  heard(line, ok, args) {
    const ws = line.follows?.get("changes")?.key;
    if (args.follow === true && !ok) this.watched = null; // the process watches for it already
    const first = ok && args.follow === true && ![...this.lines.values()].some((l) => l.ws === ws);
    if (!ws || line.over) this.lines.delete(line);
    else if (ok && args.ws === ws) this.lines.set(line, { ws, n: this.saidTo.get(args) ?? this.lines.get(line)?.n ?? null });
    this.told();
    if (first && this.lines.size) this.anew(ws);
  }
  // The worktrees of ws are looked up once more: what's known of them may be some seconds old, and one that was made before
  // anybody followed is never heard of.
  anew(ws) {
    const { fence } = this.files, def = this.gate.look().on.find((d) => d.id === ws);
    if (def && !def.error) fence.old(fence.tops(def));
    this.news(ws);
  }
  // Something was done to the checkouts with these git folders, and it's over (longs.js): the next answer reads them anew, whatever the watch heard.
  done(ws, gits) {
    if (!gits.length) return;
    this.reader.past(ws, gits);
    this.anew(ws);
    this.nudge(ws);
  }
  // The workspaces the process watches, when they're others than before.
  told() {
    const list = [...new Set([...this.lines.values()].map((l) => l.ws))].sort(), text = JSON.stringify(list);
    if (list.length) this.timer ??= setInterval(() => this.look(), this.tick);
    else { clearInterval(this.timer); this.timer = null; }
    if (text === this.watched) return;
    this.watched = text;
    this.reader.watch(list);
  }
  look() {
    for (const [line, l] of this.lines) if (line.over || line.follows?.get("changes")?.key !== l.ws) this.lines.delete(line);
    this.told();
    if (!this.lines.size) return;
    const now = performance.now();
    // It ended while something is followed: a new one goes on. One that ends again and again is begun more and more rarely.
    if (!this.reader.now) {
      if (now - this.began < this.wait) return;
      this.wait = now - this.began > LONGEST ? TICK : Math.min(LONGEST, this.wait * 2);
      this.began = now;
      this.reader.watch(this.reader.watched);
      for (const { ws } of this.lines.values()) this.anew(ws);
    } else if (now - this.lookedAt >= this.every) {
      this.lookedAt = now;
      for (const ws of new Set([...this.lines.values()].map((l) => l.ws))) this.news(ws);
    }
  }
  // The process heard of something. trees: worktrees of this repo were made or taken away, so the lists of them are old.
  saved({ ws, trees }) {
    if (trees) this.files.fence.oldOf(trees);
    this.news(ws);
  }
  // Reads the list anew, and tells the lines that have another one.
  async news(ws) {
    if (this.looking.has(ws)) { this.looking.set(ws, true); return; }
    try {
      do {
        this.looking.set(ws, false);
        const def = this.gate.look().on.find((d) => d.id === ws), its = () => [...this.lines.values()].filter((l) => l.ws === ws);
        if (!def || !its().length) return;
        const ok = def.error ? { n: "broken" } : await this.files.steady(ws, Date.now() + SLOW, async (ground, until) => (ground && its().length && (await this.short(ws, "changes", { follow: true }, ground, until))?.ok) || null); // asked with nobody there any more, it would be watched for good
        const other = ok ? its().filter((l) => l.n !== ok.n) : [];
        for (const l of other) l.n = ok.n;
        if (other.length) this.nudge(ws);
      } while (this.looking.get(ws));
    } catch (e) { if (e?.word !== "not_there") this.log("changes: following:", e?.word ?? e?.name); } finally { this.looking.delete(ws); }
  }

  // --- switched off ---

  onOff(on) {
    for (const ws of this.used) {
      if (on.includes(ws)) continue;
      this.used.delete(ws);
      this.reader.drop(ws);
      for (const [line, l] of this.lines) if (l.ws === ws) this.lines.delete(line);
      for (const k of this.shown) if (k.split(" ")[1] === ws) this.shown.delete(k);
    }
    this.told();
    for (const ws of new Set([...this.lines.values()].map((l) => l.ws))) this.news(ws); // a folder in it may be one of those
  }
  stop() {
    clearInterval(this.timer);
    Object.assign(this, { timer: null, watched: "[]" });
    this.lines.clear();
    this.reader.stop();
  }
}
