// Specs and decisions, as herdr-ws-spec reads them, the copy of it that lies beside this file's. It runs without `hc` on
// its PATH, because hc would start the engine. What it says is taken field by field: its answers hold paths, branches and
// folders, and none of those goes further.
//
// The lists are kept, and read again when a file of the workspace or a listed file changed, and each minute (with no phone
// there, but alerts on: each two hours). A whole spec
// or decision is read when it's asked for, its text from the file itself: every byte, because a phone signs its answer
// over them.
//
// A command that hangs holds up as little as it can: what a phone asks for has places of its own, its answer comes within
// 20 seconds, and a workspace whose command hung twice in a row is left alone for a while.

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import * as F from "../specfacts.js";
import { liveLines } from "../withdrawfacts.js";
import { terminalFits } from "../slicetable.js";
import { no, short, textOf } from "./homes.js";
import { fenceOf } from "./fence.js";

const PATHS = "/usr/bin:/bin:/usr/sbin:/sbin";
const LONGEST = 700 * 1024;
const AGAIN = 60000;  // every list is read again this often, and one that failed is tried again after it
const AWAKE = 7200000; // while only alerts are on: then somebody tells what changed (alertawake.js)
const FILES = 2000;   // how often the listed files are looked at
const AT_ONCE = 2;    // commands running side by side
const ASKED = 3;      // and this many more for what a phone is waiting for
const ONE = 20000;    // the longest one command may take
const WITHIN = 19500; // and a phone's ask for a whole one, from its turn
const FIRST = 60000;  // how long a workspace whose command hung twice in a row isn't read by itself
const PAUSE = 300000; // and after each one more
const ONCE = 10000;   // after which a worktree that Files didn't open is asked for once more: its list may have been older
const COMING = 100;   // folders that are looked at for a spec that isn't there yet
// The groups as Specs heads them (ws-specs/viewfacts.js GROUPS and SPEC_GROUPS: change them together).
export const TITLES = {
  spec: { unreadable: "Can't be read", waiting: "Waiting for you", shaping: "Being shaped", branch: "Not merged yet", "not-started": "Not started", building: "Building", "in-review": "In review", done: "Done", declined: "Declined" },
  decision: { unreadable: "Can't be read", paths: "Paths proposed", agent: "Accepted by an agent, not seen by you", waiting: "Waiting for you", branch: "Not merged yet", inForce: "In force", nothing: "Covers nothing", deferred: "Deferred", declined: "Declined", replaced: "Replaced" },
};
const STATUS = ["shaping", "proposed", "accepted", "deferred", "declined", "replaced"];
const VERDICTS = ["met", "partly", "differs", "follows", "against"];

const arr = (v) => (Array.isArray(v) ? v : []);
const ms = (s) => { const t = Date.parse(s ?? ""); return Number.isFinite(t) ? t : null; };
const text = (s) => (typeof s === "string" ? s : null);
const whole = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const stampOf = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return "none"; } };
// What a folder of specs holds: each name and its spec.md. A spec's folder is there before its file.
const heldBy = (dir) => { let names; try { names = fs.readdirSync(dir).sort(); } catch { return ""; } return names.map((n) => `${n} ${stampOf(`${dir}/${n}/spec.md`)}`).join("\n"); };

export class Papers {
  // bin: herdr-ws-spec. onChange(ws id): its lists aren't what they were.
  constructor({ home, homes, gate, sessions, engine, bin, node = process.execPath, log = () => {}, onChange = () => {}, longest = ONE, within = WITHIN, first = FIRST, pause = PAUSE }) {
    this.fence = fenceOf(homes, gate);
    Object.assign(this, { home, homes, gate, sessions, engine, bin, node, log, onChange, longest, within, first, pause, on: false, kept: new Map(), said: new Map(), seen: null, busy: new Map(), own: 0, asked: 0, slow: 0, line: [], wanted: new Map(), hung: new Map(), tools: null, filesAt: 0, children: new Set(), awake: false, watching: null, coming: new Map() });
  }
  // awake: only alerts are on. What's known stays known when that changes, and what's being read is read on.
  start({ awake = false } = {}) { Object.assign(this, { on: true, awake, tools: null }); this.look(); }
  stop() {
    this.on = false;
    for (const w of this.line.splice(0)) w.go(null); // first, or one that's waiting starts as a killed one ends
    for (const c of this.children) c.kill("SIGKILL");
    this.kept.clear();
    this.said.clear();
    this.seen = null;
  }

  // --- the command ---

  // Without Apple's command line tools /usr/bin/git only opens a window that offers them, so then it isn't on the PATH.
  path() {
    return (this.tools ??= new Promise((done) => execFile("/usr/bin/xcode-select", ["-p"], { timeout: 5000 }, (e) => done(e ? "/bin" : PATHS))));
  }
  // Whose turn it is. A command takes one of the two places, or, while a phone waits for its workspace, one of the others.
  // A workspace that hung lately only ever takes one of those, and one such at a time.
  // Not after one: a busy Mac, or one that slept in the middle of a command, looks the same.
  hungLately(ws, now = Date.now()) {
    const h = this.hung.get(ws);
    return h?.n > 1 && Math.abs(now - h.at) < (h.n > 2 ? this.pause : Math.min(this.first, this.pause));
  }
  // began: two that were running side by side when the first ran out count as one.
  hangs(ws, began) {
    const h = this.hung.get(ws);
    if (!h || began >= h.at) this.hung.set(ws, { n: (h?.n ?? 0) + 1, at: Date.now() });
  }
  pump() {
    for (let i = 0; i < this.line.length;) {
      const w = this.line[i], slow = this.hungLately(w.ws), wanted = this.wanted.has(w.ws) && this.asked < ASKED;
      const place = !slow && this.own < AT_ONCE ? "own" : wanted && !(slow && this.slow) ? "asked" : null;
      if (!place) { i++; continue; }
      this.line.splice(i, 1);
      this[place]++;
      if (slow) this.slow++;
      w.go(() => { this[place]--; if (slow) this.slow--; this.pump(); });
    }
  }
  // A place, as a function that gives it back, or null when everything stopped. by: give up then.
  turn(ws, by) {
    return new Promise((done, fail) => {
      let t;
      const w = { ws, go: (back) => { clearTimeout(t); done(back); } };
      this.line.push(w);
      if (by !== null) t = setTimeout(() => { const i = this.line.indexOf(w); if (i >= 0) { this.line.splice(i, 1); fail(no("failed", "no turn in time")); } }, Math.max(0, by - Date.now()));
      this.pump();
    });
  }
  // While a phone waits for something of this workspace.
  async wanting(ws, fn) {
    this.wanted.set(ws, (this.wanted.get(ws) ?? 0) + 1);
    this.pump();
    try { return await fn(); }
    finally { const n = this.wanted.get(ws) - 1; if (n) this.wanted.set(ws, n); else this.wanted.delete(ws); }
  }
  // begins(): called right before the command starts.
  async ask(ws, args, by = null, begins = null) {
    const gone = () => new Error(`herdr-ws-spec ${args[0]}: no phone is there`);
    const back = await this.turn(ws, by);
    if (!back) throw gone();
    try {
      const PATH = await this.path();
      if (!this.on) throw gone();
      const left = by === null ? this.longest : Math.min(this.longest, by - Date.now());
      if (left <= 0) throw no("failed", "no time left");
      return await new Promise((done, fail) => {
        const began = Date.now();
        begins?.();
        const child = execFile(this.node, [this.bin, "--workspace", ws, ...args, "--json"], { cwd: this.home, env: { HOME: this.home, PATH }, timeout: left, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 }, (e, out, err) => {
          this.children.delete(child);
          let o = null;
          try { o = JSON.parse(out); } catch {}
          const hung = this.on && Boolean(e?.killed) && left >= this.longest * 0.75;
          if (hung) this.hangs(ws, began);
          if (e || !o || o.ok === false) fail(Object.assign(new Error(`herdr-ws-spec ${args[0]}: ${o?.error ?? (e?.killed ? "it took too long" : String(err).trim().slice(0, 300) || "no answer")}`), { said: o?.error ?? null, hung }));
          else { this.hung.delete(ws); done(o); }
        });
        this.children.add(child);
      });
    } finally { back(); }
  }

  // --- the lists ---

  isRead(ws) { return this.kept.has(ws) && !this.kept.get(ws).failed; }
  // Each second: what's off is let go, what isn't known is read, and what may have changed.
  look(at = Date.now()) {
    if (!this.on) return;
    const now = this.gate.look(), { on } = now, files = !this.awake && Math.abs(at - this.filesAt) >= FILES;
    if (files) this.filesAt = at;
    for (const id of this.kept.keys()) if (!on.some((d) => d.id === id)) { this.kept.delete(id); this.said.delete(id); }
    // Whose folder is whose changed: what may be told of the lists may have too, without one of their files changing.
    if (this.homes.known(now.all)) {
      const seen = JSON.stringify(now.all.map((d) => [d.id, now.isOff(d.id), d.root, d.listed]));
      if (seen !== this.seen) {
        this.seen = seen;
        for (const d of on) if (this.kept.has(d.id)) { this.tell(d, this.kept.get(d.id), now); this.relearn(d.id); }
      }
    }
    for (const [id, k] of this.kept) if (k.once && at >= k.once) { k.once = null; this.relearn(id); }
    for (const d of on) {
      const k = this.kept.get(d.id);
      if (this.hungLately(d.id, at)) continue;
      if (!k || Math.abs(at - k.tried) >= (this.awake && !k.failed && !k.missed ? AWAKE : AGAIN)) { if (!this.busy.has(d.id)) this.read(d.id); } // not once more after
      else if (files && [...k.files].some(([f, s]) => stampOf(f) !== s)) this.read(d.id);
    }
    if (files) this.lookOut();
  }
  // A phone's start asked the agent in this session for a spec in this folder, as <dir>/<name>/spec.md. No list knows that
  // file yet, so the folder is looked at with the listed files: until the session has ended, or a spec names it as its
  // agent and the lists were read once more after that.
  expects(ws, dir, { id, made }) {
    const key = `${id} ${made}`;
    this.coming.delete(key);
    this.coming.set(key, { ws, dir, id, made, print: heldBy(dir), seen: false, named: null });
    while (this.coming.size > COMING) this.coming.delete(this.coming.keys().next().value);
    if (this.on && this.kept.has(ws)) this.read(ws); // what was made before the folder was first looked at
  }
  lookOut() {
    for (const [key, c] of this.coming) {
      const k = this.kept.get(c.ws);
      if (!k) continue; // its lists are being read anyway
      const print = heldBy(c.dir);
      if (print !== c.print) {
        c.print = print;
        this.fence.old([...this.fence.repos.keys()]); // it may be in a worktree that was made just now
        this.read(c.ws);
      }
      const t = this.engine.terminals.get(c.id), here = Boolean(t?.live && t.made === c.made);
      c.seen ||= here;
      if (c.named) { if (k !== c.named) this.coming.delete(key); }
      else if (k.specs.some((x) => F.isAgent(x.by) && F.splitBy(x.by).terminal === c.id && !(x.at && c.made > x.at + 1000))) { c.named = k; this.read(c.ws); }
      else if (this.engine.state === "running" && !here && (t || c.seen)) this.coming.delete(key);
    }
  }
  // The Mac was asleep that long, or its clock was set back: a list that was read isn't older for it.
  slept(ms) { for (const k of this.kept.values()) if (!k.failed && !k.missed) k.tried += ms; }
  // Says that a workspace's lists changed when what may be told of them isn't what it was when last said. So one that's
  // taken away looks like one that was deleted.
  tell(def, k, now) {
    const print = this.print(def, k, now);
    if (this.said.get(def.id) === print) return;
    this.said.set(def.id, print);
    this.onChange(def.id);
  }
  // Reads one again. Asked for while it's being read, it's read once more after. One that hung lately is left alone.
  read(ws) {
    const b = this.busy.get(ws);
    if (b) { b.more = true; return b.done; }
    if (this.hungLately(ws)) return Promise.resolve();
    const mine = { more: false };
    mine.done = (async () => {
      do {
        mine.more = false;
        const was = this.kept.get(ws);
        let k;
        try { k = await this.make(ws); this.watching?.ends(ws, k); }
        catch (e) {
          if (!this.on) return;
          this.watching?.ends(ws, null);
          this.log(`the specs of ${ws}:`, e.message);
          if (e.hung && !this.awake) mine.more = true; // a phone is there: once more at once, and if it hangs again it's left alone
          k = was ? { ...was, missed: true, tried: Date.now() } : { failed: true, on: false, why: null, specs: [], decisions: [], files: new Map(), tried: Date.now() };
        }
        await this.homes.settle(() => this.gate.look().all); // what may be seen isn't known before
        k.once = (await this.learn(ws, k)) ? Date.now() + ONCE : null;
        const now = this.gate.look(), def = now.on.find((d) => d.id === ws);
        if (!this.on || !def) return;
        this.kept.set(ws, k);
        this.tell(def, k, now);
      } while (mine.more && !this.hungLately(ws));
    })().finally(() => { this.busy.delete(ws); });
    this.busy.set(ws, mine);
    return mine.done;
  }
  async make(ws) {
    const began = Date.now();
    const list = await this.ask(ws, ["list"], null, () => this.watching?.begins(ws)), more = list.on === false ? list : await this.ask(ws, ["spec", "list"]), files = new Map();
    // Specs may be switched off between the two. "On, and there are none" would make a phone throw away what's half written.
    if (more.on === false) return { on: false, why: ["master", "workspace", "jsonc"].includes(more.why) ? more.why : null, specs: [], decisions: [], files, tried: Date.now() };
    if (!Array.isArray(more.specs) || !Array.isArray(list.decisions)) throw new Error("an answer without its list");
    const specs = more.specs, decisions = list.decisions, told = this.told(ws);
    for (const x of [...specs, ...decisions]) if (typeof x.file === "string") files.set(x.file, stampOf(x.file));
    const k = {
      on: true, why: null, files, tried: Date.now(), began,
      specs: specs.filter((s) => text(s.id)).map((s) => ({ raw: rawSpec(s), file: s.file, tree: s.worktree ?? null, by: s.proposed_by, at: ms(s.proposed_at), hand: whole(s.criteria?.handChecks), names: arr(s.decisions).map((d) => ({ id: String(d?.id ?? ""), own: d?.own === true })), r: specRecord(s, told) })),
      decisions: decisions.filter((d) => text(d.id)).map((d) => ({ raw: rawDecision(d), file: d.file, tree: d.worktree ?? null, by: d.proposed_by, at: ms(d.proposed_at), r: decisionRecord(d) })),
    };
    return k;
  }
  // What a change is measured by: only of what may be told. A file that's withheld is read again when it changes, and
  // says nothing.
  print(ws, k, now) {
    if (k.failed) return "failed";
    const seen = (list) => list.filter((x) => this.may(x, ws, now, true)).map((x) => [x, k.files.get(x.file)]);
    return k.on ? JSON.stringify([seen(k.specs), seen(k.decisions)]) : `off ${k.why}`;
  }
  // What the person told the agents about the workspace's specs and decisions (specfacts.js foldTold).
  told(ws) {
    const dir = `${this.homes.root}/${ws}/decisions`, lines = (n) => { try { return F.parseJsonl(fs.readFileSync(`${dir}/${n}`, "utf8")); } catch { return []; } };
    return F.foldTold(liveLines(lines("told.jsonl")), lines("told-done.jsonl"));
  }

  // One out of a worktree is given when Files would open it (fence.js): a worktree may lie anywhere, and whose it is, its
  // repo says. That has to be looked up before may() can say it. Answers whether some weren't opened, or not yet.
  // One in the workspace's folders goes by those, but a link, or a folder in one of them, may lead it into an off one's: each is looked
  // at where it really lies (strays.js).
  async learn(ws, { specs, decisions }) {
    const files = [...specs, ...decisions].filter((x) => typeof x.file === "string"), list = files.filter((x) => x.tree);
    await this.lies(files.filter((x) => !x.tree));
    let left = false;
    for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(async (x) => { if (!(await this.looked(ws, x))) left = true; }));
    return left;
  }
  async lies(list) {
    const at = await Promise.all(list.map((x) => (typeof x.file === "string" ? this.homes.real(x.file) : null)));
    await this.homes.strays?.see(at.filter(Boolean).map((p) => path.dirname(p)));
  }
  async looked(ws, x) {
    const at = await this.homes.real(x.file);
    if (at === null) return false;
    await this.fence.learn(ws, at);
    return this.fence.opens(ws, at) === true;
  }
  // The same again for lists that are there, and whoever follows them hears when that made a difference.
  relearn(ws) {
    const k = this.kept.get(ws);
    this.learn(ws, k).then(() => { const now = this.gate.look(), def = now.on.find((d) => d.id === ws); if (this.on && def && this.kept.get(ws) === k) this.tell(def, k, now); }).catch((e) => this.log(`the worktrees of ${ws}:`, e?.word ?? e?.code ?? e?.name));
  }
  // Whether a listed file may be read for this workspace, as it lies now: a link may have been put in its place. gone:
  // one that isn't there any more is judged by where it was, so that deleting one is a change too.
  may(x, ws, now, gone = false) {
    const real = (f) => { try { return fs.realpathSync(f); } catch (e) { if (gone && e.code === "ENOENT") return f; throw e; } };
    try { return typeof x.file === "string" && this.mayAt(real(x.file), x, ws, now); } catch { return false; }
  }
  // One that a link leads to where nobody has looked yet is closed until then.
  mayAt(at, x, ws, now) {
    if (x.tree) return this.fence.opens(ws.id, at) === true;
    if (at !== x.file && this.homes.strays && !this.homes.strays.has(path.dirname(at)) && now.all.some((d) => now.isOff(d.id))) return false;
    return this.homes.mayRead(at, ws, now.all, now.isOff);
  }
  // The same for whoever is about to do something with it (decide.js): looked up anew, and by what's on right now.
  async still(ws, x) {
    if (x.tree) await this.looked(ws.id, x);
    else await this.lies([x]);
    const now = this.gate.look(), def = now.on.find((d) => d.id === ws.id);
    return Boolean(def) && this.may(x, def, now);
  }
  // A workspace's specs and decisions that may be told: [{ …, r: the record with its agent as it is now }].
  // only(x): the others are left out before it's looked where each lies, which costs far more. It gets the record as it's kept.
  of(ws, now = this.gate.look(), only = () => true) {
    const k = this.kept.get(ws.id), may = (x) => only(x) && this.may(x, ws, now), one = (x) => ({ ...x, r: { ...x.r, agent: this.agent(x, now) } });
    return k ? { on: k.on, why: k.why, specs: k.specs.filter(may).map(one), decisions: k.decisions.filter(may).map(one) } : { on: false, why: null, specs: [], decisions: [] };
  }
  // The agent that proposed it: still there, ended, or unknown while the engine isn't. One that's now in a workspace that's
  // off counts as ended, and one in none has no id: a phone can't open it.
  agent(x, now) {
    const b = F.splitBy(x.by);
    if (!F.isAgent(x.by) || !b.program) return null;
    const a = { name: short(b.program, 40), id: null, made: null, state: "unknown" };
    if (this.engine.state !== "running") return a;
    const { t, stands } = this.stands(b.terminal, x.at, now);
    return stands === "off" ? { ...a, state: "ended" } : stands === "none" ? { ...a, state: "here" } : { ...a, id: t.id, made: t.made, state: "here" };
  }
  // The terminal of an agent that was there at that time, and where it stands: "off" when it has ended, too.
  stands(terminal, at, now) {
    const t = terminal ? this.engine.terminals.get(terminal) : null;
    return { t, stands: t?.live && !(at && t.made > at + 1000) ? this.sessions.stands(t.id, now) : "off" };
  }

  // The agent that builds a slice: the terminal its row on the card names, matched and hidden like the one that proposed.
  builder(row, now) {
    const at = text(row?.terminal);
    if (!at) return null;
    const a = { name: "agent", id: null, made: null, state: "unknown" };
    if (this.engine.state !== "running") return a;
    const t = this.engine.terminals.get(at), here = t?.live && t.status && terminalFits(row.started, t.made), stands = here ? this.sessions.stands(t.id, now) : "off";
    if (stands === "off") return { ...a, state: "ended" };
    const app = short(t.status.app, 40), name = app === "claude-code" ? "claude" : app || a.name;
    return stands === "none" ? { ...a, name, state: "here" } : { name, id: t.id, made: t.made, state: "here" };
  }

  list(ws, now) {
    if (!this.isRead(ws.id)) this.wanting(ws.id, () => this.read(ws.id)).catch(() => {}); // a phone looks at it: it comes first
    const o = this.of(ws, now), groups = [];
    for (const [of, rows] of [["spec", o.specs], ["decision", o.decisions]]) for (const [key, title] of Object.entries(TITLES[of])) {
      const ids = rows.filter((x) => x.r.group === key).map((x) => x.r.id);
      if (ids.length) groups.push({ of, key, title, ids });
    }
    return { on: o.on, ...(o.why ? { why: o.why } : {}), read: this.isRead(ws.id), groups, specs: o.specs.map((x) => x.r), decisions: o.decisions.map((x) => x.r) };
  }
  // What a spec or decision names, for a phone: only with a name while it's in a workspace that's on.
  elsewhere(id, now = this.gate.look()) {
    const want = String(id).toLowerCase(); // as herdr-ws-spec takes an id
    for (const d of now.on) for (const x of [...this.of(d, now).decisions, ...this.of(d, now).specs]) if (x.r.id.toLowerCase() === want) return { id: x.r.id, title: x.r.title, status: x.r.status };
    return null;
  }
  named(id, now) { return id ? this.elsewhere(id, now) ?? { elsewhere: true } : null; }

  // --- a whole one ---

  // While the lists aren't read, nobody knows whether it's there: "failed", never "not_there".
  async find(ws, id, what, by) {
    if (typeof id !== "string") throw no("not_there");
    if (!this.isRead(ws.id)) await before(this.read(ws.id), by);
    if (!this.isRead(ws.id)) throw no("failed", "its lists aren't read");
    const now = this.gate.look(), x = this.of(ws, now)[what].find((o) => o.r.id === id);
    if (!x) throw no("not_there");
    if (x.r.group === "unreadable") throw no("unreadable", "herdr-ws-spec can't read it");
    return { x, now };
  }
  // Its file and what the command says of it, both of the same moment: read before and after, and once more if it changed.
  async both(ws, x, by, ...args) {
    for (let i = 0; i < 2; i++) {
      const file = async () => { await (x.tree ? this.looked(ws.id, x) : this.lies([x])); return this.homes.bytes(x.file, (at) => this.mayAt(at, x, ws, this.gate.look()), LONGEST); };
      const before = await file(), t = textOf(before.bytes);
      let said;
      try { said = await this.ask(ws.id, [...args, "--at", x.file], by); } catch (e) { if ((await file()).stamp !== before.stamp) continue; throw e; }
      // Specs was switched off since the lists were read: they're read again, and nothing here changed.
      if (said.on === false) { this.read(ws.id).catch(() => {}); throw no("failed", "Specs is off"); }
      const after = await file();
      if (after.stamp === before.stamp && after.bytes.equals(before.bytes) && said.file === x.file) return { said, text: t };
    }
    throw no("failed", "the file kept changing");
  }
  // since: when the call's turn came. The limit is around all of it: reading the file may hang as well as the command.
  spec(ws, id, since = Date.now()) { const by = since + this.within; return this.wanting(ws.id, () => before(this.wholeSpec(ws, id, by), by)); }
  decision(ws, id, since = Date.now()) { const by = since + this.within; return this.wanting(ws.id, () => before(this.wholeDecision(ws, id, by), by)); }
  async wholeSpec(ws, id, by) {
    const { x, now } = await this.find(ws, id, "specs", by), { said, text: t } = await this.both(ws, x, by, "spec", "show", x.r.id), cols = F.boardColumns({ board: ws.board }, ws.id);
    if (said.error) throw no("unreadable", "herdr-ws-spec can't read it");
    const reviews = (c) => ({ n: whole(c.n), reviews: arr(c.answers).map(review) }), names = (own) => arr(said.decisions).filter((d) => (d.own === true) === own).map((d) => this.named(String(d.id), now));
    return {
      ...x.r, ...specFacts(said), ...byPhone(said), text: t, criteria: arr(said.criteria).map(reviews), failures: arr(said.failures).map(reviews),
      slices: arr(said.slices).map((s) => ({ id: short(s.id, 20), what: String(s.what ?? ""), after: arr(s.after).map((a) => short(a, 20)), criteria: arr(s.criteria).map(whole), state: stage(s, cols), agent: this.builder(s.row, now) })),
      questions: arr(said.open).map((q) => ({
        n: whole(q.n), text: String(q.text ?? ""), why: text(q.why), options: arr(q.options).map((o) => ({ letter: short(o.letter, 2), text: String(o.text ?? "") })), recommended: text(q.recommendedLetter),
        answer: q.answer ? { letter: text(q.answer.letter), note: text(q.answer.note) } : null,
      })),
      told: arr(said.told).map(toldRow), proposes: names(true), decisions: names(false),
    };
  }
  async wholeDecision(ws, id, by) {
    const { x, now } = await this.find(ws, id, "decisions", by), { said, text: t } = await this.both(ws, x, by, "show", x.r.id, "--no-scan");
    if (said.error) throw no("unreadable", "herdr-ws-spec can't read it");
    const from = this.of(ws, now).specs.find((s) => s.names.some((n) => n.own && n.id.toLowerCase() === x.r.id.toLowerCase()));
    return { ...x.r, ...byPhone(said), text: t, told: arr(said.told).map(toldRow), replaces: this.named(text(said.replaces), now), replacedBy: this.named(text(said.replaced_by), now), spec: from ? { id: from.r.id, title: from.r.title, status: from.r.status } : null };
  }
}

// A promise, or "failed" once `by` has passed. It goes on.
export function before(promise, by) {
  let t;
  return Promise.race([promise, new Promise((_, fail) => { t = setTimeout(() => fail(no("failed", "not in time")), Math.max(0, by - Date.now())); })]).finally(() => clearTimeout(t));
}

// --- records ---

const since = (x) => (x.status === "accepted" ? ms(x.accepted_at) : ms(x.proposed_at)) ?? ms(x.changed_at) ?? ms(x.proposed_at);
const common = (x, of) => ({ id: String(x.id), title: short((!x.error && x.title) || x.slug || x.localId || x.id, 200), status: STATUS.includes(x.status) ? x.status : null, group: x.group in TITLES[of] ? x.group : "unreadable", since: since(x) });
// What spec list and spec show say alike.
const specFacts = (s) => ({ drawings: arr(s.diagrams).length });
function specRecord(s, told) {
  return {
    ...common(s, "spec"), asked: F.specChangesAsked(told, s), open: whole(s.open), unanswered: whole(s.unanswered), slices: { total: whole(s.slices?.total), done: whole(s.slices?.done) },
    criteria: { total: whole(s.criteria?.total), met: whole(s.criteria?.met), differs: whole(s.criteria?.differs) }, ...specFacts(s), agent: null,
  };
}
// What the Mac's Needs you makes its row of (inboxfacts.js specItems), so what's put away on one side is on the other.
const rawSpec = (s) => ({ of: "spec", id: s.id, file: s.file, title: s.title, status: s.status, open: s.open, criteria: { handChecks: s.criteria?.handChecks }, ...(Array.isArray(s.questions) && { questions: s.questions }), error: s.error });
const rawDecision = (d) => ({ of: "decision", id: d.id, file: d.file, title: d.title, status: d.status, settle: d.settle && { waits: d.settle.waits, check: d.settle.check && { agent: d.settle.check.agent, say: d.settle.check.say, phase: d.settle.check.phase } }, error: d.error });
// asked: changes were asked for, so it's with its agent (specfacts.js changesAsked, which the command goes by).
const decisionRecord = (d) => ({ ...common(d, "decision"), asked: d.asked === true, agent: null });
const review = (r) => ({ verdict: VERDICTS.includes(r.verdict) ? r.verdict : null, said: text(r.said), by: short(F.answerWho(r), 80) || null, at: ms(r.at), pr: Number.isInteger(Number(r.pr)) && r.pr ? Number(r.pr) : null });
// Which phone it was accepted from, and the requests and answers that came from one since it was last proposed.
const byPhone = (s) => ({
  accepted_from: s.accepted_from ? { name: short(s.accepted_from.name, 80), at: ms(s.accepted_from.at) } : null,
  from: arr(s.from).map((f) => ({ do: short(f.do, 20), name: short(f.name, 80), at: ms(f.at), ...(f.count ? { count: whole(f.count) } : {}) })),
});
const toldRow = (t) => ({ what: short(t.what, 40), at: ms(t.at), said: text(t.said) });
// Where a slice stands, from its row's column on the board (specfacts.js specBuildOf).
function stage(s, { columns, start, finish }) {
  const at = columns.indexOf(String(s.cardStatus ?? "").toLowerCase()), from = columns.indexOf(start), to = columns.indexOf(finish);
  return s.done === true ? "done" : at < 0 || at < from ? "not-started" : to >= 0 && at >= to ? "in-review" : "building";
}
