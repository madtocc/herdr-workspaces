// Herdr's engine (herdr-core) as the worker hears it: over its own socket, never through `hc`, because nearly every hc
// command starts the engine when it isn't running, and one started from here would be the wrong one. A socket nobody
// listens on is an answer: it isn't running.
//
// Two connections, while a phone is there and for a moment each minute (reads.js glance()): one hears every change, one asks. Of each terminal only what's named in
// keep() stays in memory: the engine sends whole command lines, and they go no further than this file and neverfacts.js, which keeps none.

import fs from "node:fs";
import net from "node:net";
import crypto from "node:crypto";
import { startOf } from "../phonestartfacts.js";
import { AGENTS, atStart, bySettings, canForbid, forbidden, isFirst, plain, saidBy, wordsGone } from "./neverfacts.js";
import { atShell } from "../handfacts.js";

const ASKS = ["hello", "events.subscribe", "terminal.list", "terminal.read", "doc.get"]; // nothing else is ever sent
const AGAIN = 2000;      // how often a socket is tried
const SILENT = 40000;    // it sends a heartbeat every 15 seconds
const FRESH = 30000;     // where a program stands isn't always told as a change, so the list is read again this often
const FADES = 5000;      // how long a removed one is still known
const LONG = 64 * 1024 * 1024;
const PROGRAMS = 8;      // of one terminal's agents, how many are remembered: one may start another in front of itself
const PASSES = 2000;     // Antigravity says "Sign in required" for a moment at each start: it counts once it has stood this long

// Where the engine listens, as hc finds it (runner/herdr.js coreSocketPath()). In a home that isn't the account's own only
// what its stand-in says, or a test would reach the person's.
export function socketOf(place, env = process.env) {
  if (!place.own) return typeof place.standin?.socket === "string" ? place.standin.socket : null;
  if (env.HC_SOCKET) return env.HC_SOCKET;
  try {
    const m = /^\s*socket\s*=\s*["']([^"']+)["']/m.exec(fs.readFileSync(`${env.XDG_CONFIG_HOME || `${place.home}/.config`}/herdr-core/config.toml`, "utf8"));
    if (m) return m[1];
  } catch {}
  const session = (env.HC_SESSION || "default").trim() || "default";
  return env.XDG_RUNTIME_DIR ? `${env.XDG_RUNTIME_DIR}/herdr-core/${session}.sock` : `${env.XDG_STATE_HOME || `${place.home}/.local/state`}/herdr-core/${session}/${session}.sock`;
}

const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (Number.isFinite(v) ? v : null);
// An agent among these words of a command line, or null.
export const agentIn = (words) => words.map(plain).find((n) => AGENTS.has(n)) ?? null;
const coderOf = (f) => agentIn([f?.name, ...(Array.isArray(f?.argv) ? f.argv.slice(0, 2) : [])]);
// The agent in a terminal by what it reports, else by the program in front; null: a plain terminal.
export const agentOf = (status, foreground) => (status?.state ? str(status.app) || "agent" : coderOf(foreground));
// Whether only its own shell is left in a terminal. state: what it reports, if anything. An agent that's a script stands there as a
// shell too, and no list here has its words; but the engine drops a report within half a second once the shell is back.
export const onlyShell = ({ pid, front, program }, state) => !state && atShell({ pid, foreground: { pid: front, name: program } });
const statusOf = (s) => (s && typeof s === "object" ? { state: str(s.state), app: str(s.app), kind: str(s.kind) || null, msg: str(s.msg) } : null);
// Whether two keys are the same agent: Claude and Antigravity have one for their program and one for their reports.
const PAIRS = [["claude", "claude-code"], ["agy", "antigravity"]];
export const sameAgent = (a, b) => a === b || PAIRS.some((p) => p.includes(a) && p.includes(b));
// The agent that a start runs, from its command, for the moment in which the person's shell is still in front of it.
export function startedOf(argv) {
  const words = (Array.isArray(argv) ? argv : []).map(str), at = words.findIndex((w) => plain(w) === "herdr-ws-agent");
  if (at < 0) return agentIn(words);
  let i = at + 1;
  while (words[i]?.startsWith("-")) i += words[i] === "--skip-permissions" || words[i].includes("=") ? 1 : 2;
  return i < words.length ? agentIn([words[i]]) : null;
}
// Whether a report is only that moment of Antigravity's.
export const passing = (t, now = Date.now()) => t.status?.state === "blocked" && t.status.kind === "auth" && sameAgent(t.status.app, "agy") && t.at !== null && now - t.at < PASSES;
// What an agent asks before it begins: "trust" (its folder), "asks" (something else), or null. Claude and Antigravity report it,
// Codex leaves only a record of its own, and of the others only their screen tells: `seen` is what a look at it said.
export function howOf(t, seen = null) {
  const s = t.status;
  if (s?.state && !passing(t)) return s.state === "blocked" && s.kind === "permission" && /^\s*trust this folder\s*\??\s*$/i.test(s.msg) ? "trust" : null;
  return t.trust ? "trust" : seen;
}
const trustIn = (records) => records?.["startup/trust"]?.state === "blocked";
// What's kept of a terminal. pid, size, front (the number of the program in front) and coder (an agent it is) are for the worker alone: sessions.js
// makes a phone's record field by field, without them. trust: Codex's own word that it asks about its folder. starts: the agent a phone started.
// dies: it ends with the one that started it. shows() adds never: true, or nothing at all: its agent was started to never ask.
export function keep(t) {
  return {
    pid: num(t.pid), size: [num(t.cols), num(t.rows)], front: num(t.foreground?.pid), coder: coderOf(t.foreground),
    id: str(t.address), parent: str(t.parent) || null, live: t.state === "live", made: num(t.created_ms), name: str(t.name), title: str(t.title),
    labels: t.labels && typeof t.labels === "object" ? t.labels : {}, status: statusOf(t.status), at: num(t.status_ms), turn: num(t.turn) ?? 0,
    folder: str(t.foreground?.cwd) || str(t.cwd), began: str(t.cwd), program: str(t.foreground?.name),
    trust: trustIn(t.records), starts: startOf(t.labels) ? startedOf(t.argv) : null, dies: t.die_with_parent === true,
  };
}

// The panes of a tab's tree: how many there are, and the name of each terminal's (null: none).
function panesOf(root) {
  const names = new Map();
  let panes = 0;
  const walk = (n) => {
    if (n?.content && (n.content.terminal || n.content.mod)) { panes++; if (n.content.terminal) names.set(str(n.content.terminal), str(n.title) || null); }
    if (Array.isArray(n?.children)) n.children.forEach(walk);
  };
  walk(root);
  return { panes, names };
}

export class Engine {
  // socket(): its path, or null. onChange(): something is different, asked for at most every 150 ms. titles(): whether a title
  // alone is something: a working agent turns its own each second, and with no phone there nobody reads it.
  // home: whose settings an agent reads. mayRead(t): whether they may be read for that terminal now. opens(t, folder, above): whether those in that folder
  // may, as neverfacts.js mayOpen(). signed(phone, act, ws): whether the text of that
  // start says that its agent never asks (worker.js). first: neverfacts.js isFirst(), or a test's own.
  constructor({ socket, home = null, mayRead = () => false, opens = async () => false, signed = () => false, first = isFirst, onChange = () => {}, titles = () => true, log = () => {} }) {
    Object.assign(this, { socket, home, mayRead, opens, signed, first, onChange, titles, log, programs: new Map(), key: crypto.randomBytes(32), wanted: false, state: null, terminals: new Map(), spaces: null, hear: null, ask: null, waits: [], told: new Map(), blocked: new Map(), begun: new Map(), era: 0 });
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.connect();
    this.clock = setInterval(() => {
      if (!this.hear) return this.connect();
      if (Date.now() - this.heardAt > SILENT) return this.lost(this.state === "unknown" ? "unknown" : "not-running");
      if (this.state !== "running") return;
      if (Date.now() - this.listedAt > FRESH) this.list(); else if (this.due()) this.words();
    }, AGAIN);
  }
  stop() {
    this.wanted = false;
    clearInterval(this.clock);
    clearTimeout(this.later);
    this.later = null;
    this.lost(null);
  }
  // "running", "not-running" or "unknown" (an engine of another generation), once that's known.
  async known(ms = 3000) {
    if (this.wanted && this.state === null) {
      let t;
      await new Promise((done) => { this.waits.push(done); t = setTimeout(done, ms); });
      clearTimeout(t);
    }
    return this.state ?? "not-running";
  }

  set(state) {
    const was = this.state;
    this.state = state;
    if (state !== null) for (const done of this.waits.splice(0)) done();
    if (state !== was) this.tell();
  }
  tell() { this.later ??= setTimeout(() => { this.later = null; if (this.wanted) this.onChange(); }, 150); }
  // How often a terminal's program has reported something of itself, as a word that only counts as the same or another one.
  reports(id) { return `${this.era} ${this.told.get(id) ?? 0}`; }
  // How often it said that it asks something. A gap in what was heard counts as many.
  questions(id) { return this.era * 1e6 + (this.blocked.get(id) ?? 0); }
  // What a look at a new session's screen said (start.js, sessions.js): "trust", "asks", or "begins" and null for nothing. It counts for
  // that very program, until it reports something itself or ends.
  begins(id, how) {
    const t = this.terminals.get(id), was = this.begun.get(id)?.how ?? null, is = t?.live && ["trust", "asks"].includes(how) && !(t.status?.state && !passing(t)) ? how : null;
    if (is) this.begun.set(id, { how: is, made: t.made, front: t.front }); else this.begun.delete(id);
    if (is || was) this.tell();
  }
  how(t) { const b = this.begun.get(t.id); return howOf(t, b && t.live && b.made === t.made && b.front === t.front ? b.how : null); }
  // The screen of one, for that look alone: it's kept nowhere. Null: it can't be read.
  async screen(id) { try { const r = await this.ask?.call("terminal.read", { terminal: id, lines: 0 }); return typeof r?.text === "string" ? r.text : null; } catch { return null; } }
  // Something new of a terminal's reports: what was seen on its screen before that is over.
  reported(t) {
    if (passing(t)) setTimeout(() => this.tell(), PASSES + 50).unref(); else if (t.status?.state || !t.live) this.begun.delete(t.id);
  }
  lost(state) {
    this.era++; // reports may be missed from here on
    for (const c of [this.hear, this.ask]) if (c) { c.over = true; c.s.destroy(); for (const w of c.calls.values()) w.no(new Error("the engine's connection ended")); c.calls.clear(); }
    this.hear = this.ask = null;
    this.terminals = new Map();
    this.spaces = null;
    this.set(state);
  }

  // --- "it was started to never ask" ---

  // An agent's program came to the front, or is listed there: what its words say of it, and what only a look at its settings tells: that they say so, or
  // that they forbid what its words say. Its words stay in here: of them a sum under a key that ends with this process tells whether it's still the same
  // program, and of which agent they said it (who). line: what its terminal was started with, where that came along.
  judge(t, argv, line) {
    const had = (this.programs.get(t.id) ?? []).filter((p) => p.made === t.made), { front, coder, made } = t;
    if (!t.live || onlyShell(t, t.status?.state)) this.programs.delete(t.id); // the agent that was there has ended
    else if (coder && front) {
      const sum = crypto.createHmac("sha256", this.key).update(JSON.stringify(argv ?? null)).digest("hex"), gone = wordsGone(argv);
      let p = had.find((x) => x.front === front);
      // One that wrote over its words is the same program, and keeps what was known of it.
      if (p && (p.sum === sum || (gone && sameAgent(p.coder, coder)))) p.sum = sum;
      else { const who = saidBy(argv), never = who !== null && !canForbid(who); p = { made, front, coder, sum, who, never, due: !never && !t.id.includes("/") }; } // one with a / is on another machine
      this.programs.set(t.id, [...had.filter((x) => x.front !== front), p].slice(-PROGRAMS));
      if (p.due && (p.who || !gone || line) && this.mayRead(t)) { p.due = false; this.reads(t, p, argv, line); }
    } else if (had.length) this.programs.set(t.id, had); else this.programs.delete(t.id);
    this.shows(t);
  }
  // Read once for each program, and nothing waits for it. Where it can't be told yet whether a folder opens, the clock asks again.
  async reads(t, p, argv, line) {
    const s = startOf(t.labels), { made, front, pid, began } = t, { home } = this;
    let late = false;
    const may = async (at, above) => { const is = await this.opens(t, at, above); if (is === undefined) late = true; return is ?? false; };
    const never = async (who, words, folder) => (who ? !(await forbidden(who, { home, folder, may })) : bySettings(words, { home, folder, made, may }));
    try {
      p.never = await never(p.who, argv, front === pid ? began : t.folder);
      // Its words are gone, but it's what a phone started and signed for: then by the line of that start.
      if (!p.who && wordsGone(argv) && s && this.signed(s.phone, s.act, s.ws) === true && await this.first({ pid, front })) { const { who, words } = atStart(line); p.never = await never(who, words, began); }
    } catch { this.log("whether an agent asks: it can't be told"); }
    p.due = late && !p.never;
    const now = this.terminals.get(t.id);
    if (p.never && now && this.programs.get(t.id)?.includes(p)) { this.shows(now); this.tell(); }
  }
  // The words of those that wait for that look, which aren't here any more. Nothing else is taken from this list: it comes on another connection than the
  // changes, so it may be older than a title or a state that was heard.
  async words() {
    if (this.listing || !this.ask) return;
    this.listing = true;
    try {
      for (const r of (await this.ask.call("terminal.list", {}))?.terminals ?? []) {
        const t = this.terminals.get(r?.address);
        if (t && t.made === r.created_ms && t.front !== null && t.front === r.foreground?.pid) this.judge(t, r.foreground.argv, r.argv ?? []);
      }
    } catch {} finally { this.listing = false; }
  }
  // Whether one waits for that look and may have it now.
  due() { return [...this.terminals.values()].some((t) => t.live && this.programs.get(t.id)?.some((p) => p.due && p.front === t.front) && this.mayRead(t)); }
  // The mark goes with the agent that the terminal is said to hold: a tool of it that's in front for a moment takes neither away.
  shows(t) {
    const all = this.programs.get(t.id) ?? [], app = str(t.status?.state && t.status.app), of = (p) => !app || sameAgent(p.coder, app);
    const p = t.live && (app || t.coder) ? all.find((x) => x.front === t.front && of(x)) ?? (app ? all.findLast(of) : null) : null;
    if (p?.never) t.never = true; else delete t.never;
  }

  // A removed one stays known as ended for a moment, with where it was last: what's still on its way to a phone is judged by
  // that (sessions.js at()).
  fades(t) {
    Object.assign(t, { live: false, gone: true });
    this.judge(t);
    setTimeout(() => { if (this.terminals.get(t.id)?.gone) { this.terminals.delete(t.id); this.tell(); } }, FADES).unref();
  }

  // One connection: a line of JSON each way. onNote(method, params): what comes unasked.
  dial(path, onNote) {
    const c = { s: net.connect(path), calls: new Map(), n: 0, over: false };
    let parts = [], size = 0;
    c.s.on("data", (b) => {
      for (;;) {
        const i = b.indexOf(10);
        if (i < 0) break;
        const line = parts.length ? Buffer.concat([...parts, b.subarray(0, i)]) : b.subarray(0, i);
        parts = []; size = 0;
        b = b.subarray(i + 1);
        let m = null;
        try { m = JSON.parse(line); } catch {}
        if (!m || c.over) continue;
        this.heardAt = Date.now();
        const w = c.calls.get(m.id);
        if (w) { c.calls.delete(m.id); if (m.error) w.no(new Error(str(m.error.message) || "refused")); else w.ok(m.result); } else if (m.method) onNote?.(m.method, m.params ?? {});
      }
      if (b.length) { parts.push(b); size += b.length; if (size > LONG) c.s.destroy(); }
    });
    c.s.on("error", () => {});
    c.s.on("close", () => { if (!c.over) this.lost("not-running"); });
    // at(result): at once, before the next line is read. What waits for the promise comes behind all that arrived with the answer.
    c.call = (method, params = {}, at = () => {}) => new Promise((ok, no) => {
      if (!ASKS.includes(method)) throw new Error(`${method} isn't asked from here`);
      const id = ++c.n, t = setTimeout(() => { if (c.calls.delete(id)) no(new Error(`no answer to ${method}`)); }, 10000);
      c.calls.set(id, { ok: (r) => { clearTimeout(t); try { at(r); } catch (e) { return no(e); } ok(r); }, no: (e) => { clearTimeout(t); no(e); } });
      c.s.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
    return c;
  }

  async connect() {
    if (this.hear || !this.wanted) return;
    const path = this.socket();
    if (!path) return this.set("not-running");
    this.heardAt = this.listedAt = Date.now();
    const hear = this.hear = this.dial(path, (method, p) => this.note(method, p));
    try {
      const hi = await hear.call("hello", {});
      if (hi?.generation !== 1) { // its words may mean something else now
        hear.over = true;
        hear.s.destroy();
        this.hear = { ...hear, calls: new Map(), s: { destroy() {} } }; // tried again when it's silent for long
        return this.set("unknown");
      }
      // Its changes follow on this very line, so the list is taken before them, or it'd be laid over what's newer.
      await hear.call("events.subscribe", {}, (first) => this.take(first?.terminals));
      if (this.hear !== hear) return;
      this.ask = this.dial(path);
      await this.ask.call("hello", {});
      await this.readSpaces();
      if (this.hear === hear) this.set("running");
    } catch (e) {
      if (this.hear !== hear) return;
      if (!/connection ended/.test(e.message)) this.log("the engine:", e.message);
      this.lost("not-running");
    }
  }

  // A list of the engine's, as [what's kept of one, the words of the program in front, the line it was started with]: those two are for judge() alone.
  kept(list) { return (Array.isArray(list) ? list : []).map((t) => [keep(t), t.foreground?.argv, t.argv ?? []]).filter(([t]) => t.id); }
  take(list) {
    this.listedAt = Date.now();
    const all = this.kept(list);
    this.terminals = new Map(all.map(([t]) => [t.id, t]));
    for (const id of this.programs.keys()) if (!this.terminals.has(id)) this.programs.delete(id);
    for (const [t, ...words] of all) { this.reported(t); this.judge(t, ...words); }
    this.tell();
  }
  // The live ones again. Those that ended stay known, because a helper's place may come from its parent.
  async list() {
    if (this.listing || !this.ask) return;
    this.listing = true;
    try {
      const r = await this.ask.call("terminal.list", {});
      if (!this.ask || !Array.isArray(r?.terminals)) return;
      const all = this.kept(r.terminals), live = new Map(all.map(([t]) => [t.id, t]));
      this.listedAt = Date.now();
      this.terminals = new Map([...[...this.terminals].map(([id, t]) => [id, live.has(id) ? live.get(id) : { ...t, live: false }]), ...live]);
      for (const [t, ...words] of all) { this.reported(t); this.judge(t, ...words); }
      for (const t of this.terminals.values()) if (!t.live) this.judge(t);
      this.tell();
    } catch {} finally { this.listing = false; }
  }
  // The window's spaces and tabs, by name and id, and of each tab how many panes it holds and which session sits in which, by
  // its pane's own name: what a name a phone gave is worked out from (namefacts.js).
  async readSpaces() {
    if (this.reading) { this.readAgain = true; return; }
    this.reading = true;
    try {
      const v = (await this.ask?.call("doc.get", { name: "herdr-app" }))?.value;
      this.spaces = (Array.isArray(v?.spaces) ? v.spaces : []).filter((s) => s && typeof s.id === "string")
        .map((s) => ({ id: s.id, name: str(s.name), folder: str(s.folder), tabs: (Array.isArray(s.tabs) ? s.tabs : []).filter((x) => x && typeof x.id === "string").map((x) => ({ id: x.id, name: str(x.name), ...panesOf(x.root) })) }));
      this.tell();
    } finally {
      this.reading = false;
      if (this.readAgain) { this.readAgain = false; this.readSpaces().catch(() => {}); }
    }
  }

  comes(record) { for (const [t, ...words] of this.kept([record])) { this.terminals.set(t.id, t); this.judge(t, ...words); } }

  note(method, p) {
    if (method === "missed") { this.era++; this.take(p.terminals); this.readSpaces().catch(() => {}); return; }
    if (method !== "event") return;
    if (p.type === "doc") { if (p.data?.name === "herdr-app" && !p.machine && this.ask) this.readSpaces().catch(() => {}); return; }
    const t = this.terminals.get(p.terminal), d = p.data ?? {};
    switch (p.type) {
      case "created": case "restarted": if (d.address) this.comes(d); else this.list(); break;
      case "removed": if (t) this.fades(t); this.told.delete(p.terminal); this.blocked.delete(p.terminal); this.begun.delete(p.terminal); break;
      case "finished": if (t) { t.live = false; this.judge(t); } this.begun.delete(p.terminal); break;
      case "status": this.told.set(p.terminal, (this.told.get(p.terminal) ?? 0) + 1); if (d.status?.state === "blocked") this.blocked.set(p.terminal, (this.blocked.get(p.terminal) ?? 0) + 1); if (t) { t.status = statusOf(d.status); t.at = num(d.status_ms); if ("records" in d) t.trust = trustIn(d.records); if (t.at !== null && !t.status?.state) this.begun.delete(t.id); this.reported(t); this.shows(t); } break;
      case "turn": if (t) t.turn = num(d.turn) ?? t.turn; break;
      case "title": if (t) t.title = str(d.title); if (this.titles()) break; return;
      case "labels": if (t) t.labels = d.labels && typeof d.labels === "object" ? d.labels : {}; else if (d.record) this.comes(d.record); break;
      case "foreground": if (t) { const b = this.begun.get(t.id); if (b?.front === t.front && !t.coder) b.front = num(d.pid); /* it was looked at before it was known here */ t.program = str(d.name); t.front = num(d.pid); t.folder = str(d.cwd) || t.folder; t.coder = coderOf(d); this.judge(t, d.argv); } break;
      case "size": if (t) t.size = [num(d.cols), num(d.rows)]; return;
      case "keep": return;
      default: this.list(); // a change nobody knew of when this was written
    }
    this.tell();
  }
}
