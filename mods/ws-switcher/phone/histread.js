// When the agents' conversations are read for a phone. The reading is a program of its own that ends (ws-history/scan.js
// --phone): it takes hundreds of megabytes for a moment, and a live session must not wait for it. It keeps its cache and
// what it said last (rows.ndjson) in ~/.herdr/phone/history and prints only what's new since then, so what was known last
// is there right after a start.
//
// The first time it reads the last 7 days, then everything, as soon as Phone is on. From then on only while a phone is
// there: once when one comes, and while one follows History, a moment after something moved in the agents' folders.
// `whole` (a file beside its cache) says that everything was read once.
//
// Codex packs its older conversations, and counting those takes minutes: a run of its own does it (--packed), after a read is
// through and until the next one is due, which never waits for it. What it counted comes with the read after that.
//
// Between two visits a conversation may have gone on in a workspace that's off. So after a start, when a phone comes, and when one
// that doesn't follow History asks for it, each one's files are looked at: one whose files aren't as they were when they were
// read is in doubt (ties.js) until it's read again.
//
// One that's wiped on the Mac is gone from the folder at once, with or without a phone: the wipe takes it out itself
// (ws-history/forget.js) and says so in wiped.ndjson, and it's let go of here. One whose files went another way is noticed within
// a minute, and then everything is read once.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { write } from "./book.js";

const APART = 5000;   // ms from the end of one read to the next
const AGAIN = 60000;  // a read without a sign that something moved, one after a failed one, and how old the last may be when a phone comes
const AWAY = 10;      // times that: how often the files are looked at for one that's gone, while no phone is there
const LONGEST = 90000;
const PACKING = 600000; // of a run over the packed ones: what it counted until then stays
const BUSY = 75;      // its exit code when another one reads
const FIRST = 7;      // days
const EVERYTHING = 36500;
const MANY = 500;     // lines read in one go
const SPELL = 8;      // ms of looking at files until others run
const EARLY = 2000;   // ms: a wipe right before a read began still counts for it, as in forget.js
const breath = () => new Promise((r) => setImmediate(r));

// The reader, beside this copy of the package's files, else in the package.
const SCAN = ["../history/scan.js", "../../ws-history/scan.js"].map((p) => fileURLToPath(new URL(p, import.meta.url)));
// What a wipe does on the disk (forget.js beside it) is done here in the memory. Without the History mod nothing is wiped.
const FORGET = SCAN.map((f) => path.join(path.dirname(f), "forget.js")).find((f) => fs.existsSync(f));
const { places, ledgerText } = FORGET ? await import(pathToFileURL(FORGET).href) : {};

// The folders the agents write in, and the notes about who started whom.
const FOLDERS = [".claude/projects", ".codex/sessions", ".pi/agent/sessions", ".grok/sessions", ".local/share/opencode", ".gemini/antigravity-cli", ".herdr/resume"];
// macOS tells of a file only once whoever writes in it closes it, and an agent keeps its database open: a new title of
// Codex would wait for minutes. So these are looked at. SQLite writes in the -wal first; the -shm moves when somebody reads.
const DATABASES = [[".codex", /^state_\d+\.sqlite(-wal)?$/], [".local/share/opencode", /^opencode\.db(-wal)?$/], [".gemini/antigravity-cli", /^conversation_summaries\.db(-wal)?$/]];
// These two keep the folders of a conversation in there, the others in its own file. agent -> which of the above.
const IN_DATABASE = { opencode: 1, agy: 2 };
const OF_ONE = /(\.sqlite|\.db)(-wal|-shm|-journal)?$/;

export class HistRead {
  // ties: ties.js, which gets the rows. on(): whether History is on in the Mac's Settings. followed(): whether a line
  // follows it now. onChange(): the rows, or what's said of the reading, changed. onDoubt(codex): which are in doubt was looked at. codex: one of Codex's is new here.
  // times, scan: for a test.
  constructor({ home, node = process.execPath, ties, on = () => true, followed = () => false, onChange = () => {}, onDoubt = () => {}, log = () => {}, scan = null, times = {} }) {
    Object.assign(this, { home, node, ties, on, followed, onChange, onDoubt, log, scan, dir: `${home}/.herdr/phone/history`, t: { apart: APART, again: AGAIN, longest: LONGEST, packing: PACKING, ...times } });
    this.t.away ??= AWAY * this.t.again;
    Object.assign(this, { at: null, state: null, missing: [], whole: false, lines: false, asked: false, moved: false, ended: 0, wait: 0, child: null, late: new Set(), packed: new Set(), watchers: new Map(), databases: null, loading: null, known: false, over: false, changed: 0, asRead: { at: 0 }, checking: null, turn: 0, checkedAt: 0, readAt: 0 });
    // wanted: conversation -> how its file was when a read was asked for it. noted: the agents that couldn't be read at all. missed: a
    // file is gone, and lost: those a read was asked for already. wipes: wiped.ndjson as it was read last. began: when the last read did.
    Object.assign(this, { wanted: new Map(), noted: new Set(), missed: false, lost: new Set(), going: null, missedAt: Date.now(), wipes: "", began: 0, shut: "" });
    // later: how many packed ones aren't counted yet. stuck: how many of them nothing more can be done about. counted: a run over
    // them is through, and a read has to bring what it found. given: those that run had to count, conversation -> its time.
    // tried: the same of the last one that got through: what's still left of those is stuck.
    Object.assign(this, { packer: null, later: 0, stuck: 0, counted: false, packWait: 0, given: null, tried: null });
  }

  // Each second, with or without a phone: the first one also brings back what was known last.
  look() {
    this.over = false;
    this.loading ??= this.load().catch((e) => this.log("what was known of History:", place(e))).finally(() => { this.known = true; this.onChange(); this.plan(); });
    if (this.known) this.takeWiped();
    if (this.lines && Math.abs(Date.now() - this.watched) >= this.t.again) this.watch();
    this.lookGone();
    // While nobody follows nothing is read, so after a while it's as if the phone had just come.
    if (this.lines && !this.child && Math.abs(Date.now() - Math.max(this.readAt, this.checkedAt)) > 2 * this.t.again) this.check();
    // Read whether or not one went on, or the time of the last read would say that something did.
    if (this.lines && this.checkedAt > this.readAt && (this.ties.doubtful() || Math.abs(Date.now() - this.readAt) > this.t.again)) this.asked = true;
    if (this.lines && !this.child && !this.moved && this.followed()) this.moved = this.databases !== this.stamps();
    this.plan();
  }
  // A file that's gone is noticed within a minute while a phone is there, else within ten.
  lookGone() {
    if (this.whole && !this.child && !this.going && Math.abs(Date.now() - Math.max(this.missedAt, this.readAt)) >= (this.lines ? this.t.again : this.t.away)) this.going = this.anyGone().catch(() => {}).finally(() => { this.going = null; this.missedAt = Date.now(); this.plan(); });
  }
  // A phone is there: it's read when the last time is a while ago.
  come() {
    const first = !this.lines;
    if (first) this.check();
    this.lines = true;
    if (first) { this.missedAt = 0; this.lookGone(); } // what went while nobody was there, at once
    if (this.at === null || Math.abs(Date.now() - this.at) > this.t.again) this.asked = true;
    this.watch();
    this.plan();
  }
  // No phone any more, or the worker ends. A read that runs is given up: the next one says the same again.
  stop() {
    this.over = true;
    this.lines = this.asked = this.moved = false;
    this.wanted.clear();
    clearTimeout(this.timer);
    this.endPacking();
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
    if (this.child) { this.child.dropped = true; this.child.kill("SIGKILL"); }
  }
  // Something is wanted that may not be read yet.
  soon() { this.asked = true; this.plan(); }
  // A conversation that a session holds and that isn't read: once for each state of its file. One in which nothing was asked
  // stays unread whatever is read, and this is asked each second.
  want(conv) {
    let is = "";
    for (const h of this.ties.holds.held()) if (h.conv === conv && h.file) { const st = stat(h.file); is += `${h.file} ${st?.size} ${st?.mtimeMs}\n`; }
    if (this.wanted.get(conv) === is) return;
    this.wanted.set(conv, is);
    this.soon();
  }
  // Asked for by a phone that may not follow History: then nothing was read since whatever moved.
  async recent() {
    if (this.lines && this.whole && !this.child && !this.checking && !this.followed() && Math.abs(Date.now() - Math.max(this.readAt, this.checkedAt)) > this.t.apart) { this.check(); this.look(); }
    await this.looked();
  }

  // --- what's gone from the Mac ---

  takeWiped() {
    const file = `${this.dir}/wiped.ndjson`, st = stat(file), is = st ? `${st.ino} ${st.size} ${st.mtimeMs}` : "";
    if (is === this.wipes || !places) return;
    this.wipes = is;
    const out = this.wiped(this.began), mine = new Set([...this.ties.by.values()].filter((r) => r.removed || out.has(r.conv.split("/")[0])).map((r) => r.conv)); // a place nobody needs any more goes too
    if (!mine.size) return;
    const kept = this.kept(this.ties.by, mine, this.readAt), gone = [...mine].filter((c) => !kept.some((r) => r.conv === c));
    this.ties.rows(kept, gone);
    this.uncounted(kept, gone);
    this.changed++;
    this.onChange();
  }
  // Those of `out` that started one that stays, or may have, as what's left of them (forget.js). rows: conv -> row, all of them.
  // since: when they were read, if what was started after that has no row yet.
  kept(rows, out, since = null) {
    const there = new Map(), gone = new Map();
    for (const [c, r] of rows) (out.has(c) ? gone : there).set(c, r);
    return gone.size ? places(there, gone, ledgerText(`${this.home}/.herdr/resume/origins`, `${this.home}/.herdr/phone/owed.json`), since) : [];
  }
  // What was wiped since then.
  wiped(ms) {
    const out = new Set();
    let text = "";
    try { text = fs.readFileSync(`${this.dir}/wiped.ndjson`, "utf8"); } catch {}
    for (const l of text.split("\n")) if (l) { try { const [at, conv] = JSON.parse(l); if (at >= ms - EARLY) out.add(conv); } catch {} }
    return out;
  }
  async anyGone() {
    let from = performance.now();
    for (const r of [...this.ties.by.values()]) {
      for (const [, , file] of r.seen ?? []) if (!this.lost.has(file) && !stat(file)) { this.lost.add(file); this.missed = true; }
      if (performance.now() - from > SPELL) { await breath(); from = performance.now(); }
    }
  }

  // --- whether what's known is still true ---

  // Until it's known which are in doubt.
  async looked() { while (this.checking) await this.checking; }
  // agents: only of these, after a read that couldn't read them. While it's looked at, nothing is given (ties.js).
  check(agents = null) {
    if (!this.known || !this.ties.by.size) return;
    const turn = ++this.turn, rows = [...this.ties.by.values()];
    if (!agents) this.checkedAt = Date.now();
    this.ties.doubt(null);
    const mine = (this.checking = Promise.all([this.doubted(rows, agents), this.ties.freshen()]).then(([set]) => {
      if (turn !== this.turn) return; // it was read meanwhile
      this.doubt(set);
      this.onChange();
    }).finally(() => { if (this.checking === mine) this.checking = null; }));
  }
  doubt(set, codex = false) { this.turn++; this.ties.doubt(set); this.onDoubt(codex); }
  // Those of the rows whose files aren't as they were then, or that have a new one. When that can't be told, all of them. While a
  // folder is closed to this program, what's in there stays as it was read last: a session that takes one up still says where. Once
  // that's another agent's, or no longer, one read says so.
  async doubted(rows, agents = null) {
    const out = new Set(), claude = new Set(), files = new Set(), shut = new Set(), now = {};
    let from = performance.now();
    const rest = async () => { if (performance.now() - from > SPELL) { await breath(); from = performance.now(); } };
    try {
      for (const r of rows) {
        const agent = r.conv.slice(0, r.conv.indexOf(":"));
        if (agents && !agents.has(agent)) continue;
        if (r.removed) { if (agent === "claude") claude.add(r.conv); continue; } // it has no file, unless it comes back
        if (agent in IN_DATABASE) { if ((now[agent] ??= this.stamp(IN_DATABASE[agent])) !== this.asRead[agent]) out.add(r.conv); continue; }
        const is = (r.seen ?? []).map(isAsRead);
        if (!is.length || is.includes(false)) out.add(r.conv); else if (is.includes(null)) shut.add(agent);
        if (agent === "claude") { claude.add(r.conv); for (const s of r.seen ?? []) files.add(s[2]); }
        await rest();
      }
      // One that Claude went on with from another folder has a second file there, and a new sub-agent one of its own.
      const root = path.join(this.home, ".claude/projects"), list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
      const added = (dir, name, conv) => { const f = path.join(dir, name); if (name.endsWith(".jsonl") && claude.has(conv) && !files.has(f) && !(stat(f)?.ctimeMs <= this.asRead.at)) out.add(conv); };
      if (claude.size) for (const d of list(root)) {
        if (!d.isDirectory()) continue;
        const dir = path.join(root, d.name);
        for (const e of list(dir)) {
          if (e.isFile()) added(dir, e.name, `claude:${e.name.slice(0, -6)}`);
          else if (e.isDirectory() && claude.has(`claude:${e.name}`)) {
            const conv = `claude:${e.name}`, subs = path.join(dir, e.name, "subagents"), flows = path.join(subs, "workflows");
            for (const f of list(subs)) added(subs, f.name, conv);
            // Those of its workflows, each run in a folder of its own. What else is in there isn't an agent's.
            for (const w of list(flows)) if (w.isDirectory()) { for (const f of list(path.join(flows, w.name))) if (f.name.startsWith("agent-")) added(path.join(flows, w.name), f.name, conv); await rest(); }
          }
          await rest();
        }
      }
      if (!agents && String([...shut].sort()) !== this.shut) { this.shut = String([...shut].sort()); this.soon(); }
      return out;
    } catch (e) { this.log("whether the conversations went on:", String(e?.code ?? e)); return new Set(rows.map((r) => r.conv)); }
  }

  // --- when ---

  // When the next read is due, in ms from now, or null: none.
  due(now = Date.now()) {
    if (this.over || !this.known || this.child || !this.on()) return null;
    const after = (ms) => Math.max(0, this.ended + ms - now, this.wait - now);
    if (this.state === "failed") return this.lines || !this.whole || this.counted || this.missed ? after(this.t.again) : null;
    if (!this.whole || this.counted || this.missed) return after(0);
    if (!this.lines) return null;
    if (this.asked || (this.followed() && this.moved)) return after(this.t.apart);
    return this.followed() ? after(this.t.again) : null;
  }
  plan() {
    clearTimeout(this.timer);
    const ms = this.due();
    if (ms !== 0 && this.mayPack()) this.pack();
    if (ms === null) return;
    this.timer = setTimeout(() => { if (this.due() === 0) this.read(); else this.plan(); }, ms);
    this.timer.unref?.();
  }

  // --- the packed ones ---

  mayPack(now = Date.now()) { return !this.over && this.known && this.whole && !this.child && !this.packer && this.state !== "failed" && this.later > 0 && this.later !== this.stuck && now >= this.packWait && this.on(); }
  pack() {
    let p, err = "", clock;
    const end = (code, why) => {
      clearTimeout(clock);
      if (this.packer !== p) return; // ended for a read
      this.packer = null;
      if (code === 0) { this.counted = true; this.tried = this.given; }
      else { if (code !== BUSY) this.log("counting the packed conversations failed:", why || `code ${code}`); this.packWait = Date.now() + this.t.again; }
      this.plan();
    };
    this.given = new Map([...this.late].map((c) => [c, this.ties.by.get(c)?.at]));
    p = this.packer = this.start("--packed", this.dir);
    p.stdout.resume();
    p.stderr.on("data", (b) => { err = (err + b).slice(-300); });
    p.on("error", (e) => end(null, String(e.code ?? e.message)));
    p.on("close", (code, signal) => end(code, signal ?? place(err)));
    clock = setTimeout(() => p.kill("SIGKILL"), this.t.packing);
    clock.unref?.();
  }
  endPacking() { const p = this.packer; this.packer = null; p?.kill("SIGKILL"); }

  // --- the program ---

  start(...args) {
    return spawn(this.node, [this.scan ?? SCAN.find((f) => fs.existsSync(f)) ?? SCAN[0], ...args], { cwd: this.home, env: { HOME: this.home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, stdio: ["ignore", "pipe", "pipe"] });
  }

  async read() {
    const days = this.whole || this.week ? EVERYTHING : FIRST, from = Date.now() - days * 86400e3;
    // Without what it said last there's nothing its news could be laid over: then it says everything.
    const args = ["--phone", this.dir, "--days", String(days), ...(this.at === null ? ["--all"] : [])];
    const said = this.said();
    this.asked = this.moved = false;
    this.endPacking();
    this.databases = this.stamps();
    const asRead = { at: Date.now(), ...Object.fromEntries(Object.entries(IN_DATABASE).map(([agent, i]) => [agent, this.stamp(i)])) };
    let end = { code: null }, done = null, why = null, clock, child = null;
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      child = this.child = this.start(...args);
      let err = "";
      child.stderr.on("data", (b) => { err = (err + b).slice(0, 5000); });
      const over = new Promise((r) => { child.on("error", (e) => r({ code: null, why: String(e.code ?? e.message) })); child.on("close", (code, signal) => r({ code, why: signal ?? place(err) })); });
      clock = setTimeout(() => { why = "it took too long"; child.kill("SIGKILL"); }, this.t.longest);
      const list = [], gone = [];
      try {
        await lines(child.stdout, (o) => { if (o.done) done = o.done; else if (o.gone) gone.push(...o.gone); else list.push(o); });
      } catch (e) { why ??= place(e); child.kill("SIGKILL"); }
      end = await over;
      // All of a read counts at once. Half of one could show a helper whose starter comes in the other half.
      if (done && !why && end.code === 0) await this.ties.know(list);
      if (done && !why && end.code === 0 && !child.dropped) this.take(list, gone, done, days === EVERYTHING ? true : from, asRead);
    } catch (e) { why = place(e); }
    clearTimeout(clock);
    this.child = null;
    // One that was ended in the middle of a write left that behind, and a wipe has to find all there is.
    if (child && end.code !== 0 && end.code !== BUSY) for (const n of ["rows.ndjson.tmp", "index.json.tmp"]) fs.rmSync(`${this.dir}/${n}`, { force: true });
    this.ended = Date.now();
    this.wait = 0;
    if (child?.dropped) return this.plan();
    if (end.code === BUSY) { this.asked = true; this.wait = this.ended + this.t.apart; }
    else if (!done || why || end.code !== 0) {
      this.log("reading the conversations failed:", why ?? (end.why || `code ${end.code}`));
      this.state = "failed";
    } else {
      this.state = null;
      if (days === EVERYTHING) { if (!this.whole) this.wrote(); this.whole = true; } else this.week = true;
    }
    await breath();
    this.ties.warm();
    await breath();
    if (said !== this.said()) this.onChange();
    this.plan();
  }
  take(list, gone, done, whole, asRead) {
    this.began = asRead.at;
    const wiped = this.wiped(this.began);
    if (wiped.size) {
      const all = new Map(this.ties.by), last = new Set(gone);
      for (const c of gone) all.delete(c);
      for (const r of list) all.set(r.conv, r);
      const mine = new Set([...all.values()].filter((r) => !r.removed && wiped.has(r.conv.split("/")[0])).map((r) => r.conv)), kept = this.kept(all, mine);
      list = [...list.filter((r) => !mine.has(r.conv)), ...kept];
      for (const c of mine) if (!kept.some((r) => r.conv === c)) last.add(c);
      gone = [...last];
    }
    this.missed = false;
    this.at = Number(done.at) || Date.now();
    this.missing = (Array.isArray(done.notes) ? done.notes : []).filter((n) => n && ["node", "unreadable"].includes(n.why)).map((n) => ({ agent: String(n.agent), why: n.why }));
    this.noted = new Set(this.missing.map((m) => m.agent));
    this.uncounted(list, gone);
    this.later = Number.isSafeInteger(done.later) ? done.later : this.late.size;
    // Packed ones that this Node can't unpack are said once for the agent, whichever they are.
    if (this.packed.size && !this.missing.some((m) => m.agent === "codex")) this.missing.push({ agent: "codex", why: "node" });
    const codex = list.some((r) => r.conv.startsWith("codex:") && !this.ties.by.has(r.conv));
    this.ties.rows(list, gone, whole);
    this.counted = false;
    // One that was packed, or went on, since the run began its work wasn't tried yet.
    if (this.tried) this.stuck = this.later - [...this.late].filter((c) => !this.tried.has(c) || this.tried.get(c) !== this.ties.by.get(c)?.at).length;
    // Now all are as they were read just now, but those of an agent that couldn't be.
    const bad = new Set((Array.isArray(done.notes) ? done.notes : []).map((n) => n?.agent));
    this.readAt = asRead.at;
    for (const agent of bad) if (agent in IN_DATABASE) asRead[agent] = this.asRead[agent]; else if (agent === "claude") asRead.at = this.asRead.at;
    this.asRead = asRead;
    try { write(`${this.dir}/asread.json`, JSON.stringify(asRead)); } catch (e) { this.log("history/asread.json:", place(e)); }
    this.doubt(new Set(), codex);
    if (bad.size) this.check(bad);
    if (list.length || gone.length) this.changed++;
  }
  // Which ones are packed and not counted: later, or never by this Node.
  uncounted(list, gone = []) {
    for (const [set, why] of [[this.late, "later"], [this.packed, "node"]]) {
      for (const c of gone) set.delete(c);
      for (const r of list) if (r.why === why) set.add(r.conv); else set.delete(r.conv);
    }
  }
  wrote() { try { write(`${this.dir}/whole`, `${Date.now()}\n`); } catch (e) { this.log("history/whole:", place(e)); } }

  // What was known when the worker ended. Until everything was read once, ties.js gives none of it to anybody.
  async load() {
    const file = `${this.dir}/rows.ndjson`;
    let st;
    try { st = await fs.promises.stat(file); } catch { return; }
    try { this.asRead = { at: 0, ...JSON.parse(fs.readFileSync(`${this.dir}/asread.json`, "utf8")) }; } catch {} // then all in a database are in doubt
    this.began = this.asRead.at || st.mtimeMs;
    const list = [];
    await lines(fs.createReadStream(file), (o) => { if (o.conv) list.push(o); });
    const whole = fs.existsSync(`${this.dir}/whole`);
    await this.ties.know(list);
    const doubts = await this.doubted(list);
    this.checkedAt = Date.now();
    this.uncounted(list);
    this.later = this.late.size;
    if (this.packed.size) this.missing = [{ agent: "codex", why: "node" }];
    this.whole = whole; // only now: a phone that asks before gets "reading", and not a list with nothing in it
    this.ties.rows(list, [], whole ? true : undefined);
    this.doubt(doubts);
    await breath();
    this.ties.warm();
    await breath();
    this.at = st.mtimeMs;
  }

  // What a phone hears of the reading. "reading" only until everything was read once.
  is() { return !this.whole && this.state !== "failed" ? "reading" : this.state; }
  said() { return JSON.stringify([this.changed, this.is(), this.missing]); }

  // --- what moved ---

  watch() {
    this.watched = Date.now();
    for (const name of FOLDERS) {
      const dir = path.join(this.home, name);
      if (this.watchers.has(dir)) continue;
      try {
        const w = fs.watch(dir, { recursive: true }, (_e, f) => { if (!OF_ONE.test(f ?? "")) this.stirs(); });
        w.on("error", () => { w.close(); this.watchers.delete(dir); });
        this.watchers.set(dir, w);
        if (this.whole) this.moved = true; // whatever happened before it was watched
      } catch {} // that agent isn't here (yet)
    }
  }
  stirs() { this.moved = true; this.plan(); }
  // The databases' sizes and times, as a word that's another one once something was written. An empty -wal is made and
  // taken away by whoever only reads.
  stamps() { return DATABASES.map((_d, i) => this.stamp(i)).join("\n"); }
  stamp(i) {
    const [name, own] = DATABASES[i], dir = path.join(this.home, name);
    try { return fs.readdirSync(dir).filter((f) => own.test(f)).sort().map((f) => { const s = fs.statSync(path.join(dir, f)); return s.size ? `${f} ${s.size} ${s.mtimeMs}` : ""; }).filter(Boolean).join("\n"); } catch { return ""; }
  }
}

const stat = (file) => { try { return fs.statSync(file, { throwIfNoEntry: false }) ?? null; } catch { return null; } };
const isAsRead = ([size, time, file]) => { try { const st = fs.statSync(file, { throwIfNoEntry: false }); return st?.size === size && st.mtimeMs === time; } catch (e) { return e.code === "EACCES" || e.code === "EPERM" ? null : false; } }; // null: closed to this program
// An error as the log may have it: its code, or its kind and the line of the program it came from. Its own sentence can quote what
// was being read, a title or a question.
function place(e) {
  if (e === "") return ""; // it said nothing
  const text = String(e?.stack ?? e), kind = e?.code ?? e?.name ?? /^(?:\w*Error|E[A-Z]+)\b/m.exec(text)?.[0] ?? "it said something else", at = /(?:^\s+at .*?|^\S+ at )([\w-]+\.js:\d+)/m.exec(text)?.[1];
  return at ? `${kind} at ${at}` : String(kind);
}

// One JSON a line out of a stream, a few hundred at a time, so that others run in between.
async function lines(stream, each) {
  let rest = [], n = 0;
  const line = async (b) => { if (!b.length) return; each(JSON.parse(b)); if (++n % MANY === 0) await breath(); };
  for await (let b of stream) {
    for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10)) {
      await line(rest.length ? Buffer.concat([...rest, b.subarray(0, i)]) : b.subarray(0, i));
      rest = [];
      b = b.subarray(i + 1);
    }
    if (b.length) rest.push(b);
  }
  if (rest.length) await line(Buffer.concat(rest)); // cut off in the middle: that's an error
}
