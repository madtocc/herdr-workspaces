// Herdr's engine (herdr-core) as the worker hears it: over its own socket, never through `hc`, because nearly every hc
// command starts the engine when it isn't running, and one started from here would be the wrong one. A socket nobody
// listens on is an answer: it isn't running.
//
// Two connections, only while a phone is there: one hears every change, one asks. Of each terminal only what's named in
// keep() stays in memory: the engine sends whole command lines, and they go no further than this file.

import fs from "node:fs";
import net from "node:net";

const ASKS = ["hello", "events.subscribe", "terminal.list", "doc.get"]; // nothing else is ever sent
const AGAIN = 2000;      // how often a socket is tried
const SILENT = 40000;    // it sends a heartbeat every 15 seconds
const FRESH = 30000;     // where a program stands isn't always told as a change, so the list is read again this often
const LONG = 64 * 1024 * 1024;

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
const statusOf = (s) => (s && typeof s === "object" ? { state: str(s.state), app: str(s.app), kind: str(s.kind) || null, msg: str(s.msg) } : null);
// What's kept of a terminal.
function keep(t) {
  return {
    id: str(t.address), parent: str(t.parent) || null, live: t.state === "live", made: num(t.created_ms), name: str(t.name), title: str(t.title),
    labels: t.labels && typeof t.labels === "object" ? t.labels : {}, status: statusOf(t.status), at: num(t.status_ms), turn: num(t.turn) ?? 0,
    folder: str(t.foreground?.cwd) || str(t.cwd), program: str(t.foreground?.name),
  };
}

export class Engine {
  // socket(): its path, or null. onChange(): something is different, asked for at most every 150 ms.
  constructor({ socket, onChange = () => {}, log = () => {} }) {
    Object.assign(this, { socket, onChange, log, wanted: false, state: null, terminals: new Map(), spaces: null, hear: null, ask: null, waits: [] });
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.connect();
    this.clock = setInterval(() => {
      if (!this.hear) return this.connect();
      if (Date.now() - this.heardAt > SILENT) return this.lost(this.state === "unknown" ? "unknown" : "not-running");
      if (this.state === "running" && Date.now() - this.listedAt > FRESH) this.list();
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
  lost(state) {
    for (const c of [this.hear, this.ask]) if (c) { c.over = true; c.s.destroy(); for (const w of c.calls.values()) w.no(new Error("the engine's connection ended")); c.calls.clear(); }
    this.hear = this.ask = null;
    this.terminals = new Map();
    this.spaces = null;
    this.set(state);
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
    c.call = (method, params = {}) => new Promise((ok, no) => {
      if (!ASKS.includes(method)) throw new Error(`${method} isn't asked from here`);
      const id = ++c.n, t = setTimeout(() => { if (c.calls.delete(id)) no(new Error(`no answer to ${method}`)); }, 10000);
      c.calls.set(id, { ok: (r) => { clearTimeout(t); ok(r); }, no: (e) => { clearTimeout(t); no(e); } });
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
      const first = await hear.call("events.subscribe", {});
      if (this.hear !== hear) return;
      this.take(first?.terminals);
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

  take(list) {
    this.listedAt = Date.now();
    this.terminals = new Map((Array.isArray(list) ? list : []).map(keep).filter((t) => t.id).map((t) => [t.id, t]));
    this.tell();
  }
  // The live ones again. Those that ended stay known, because a helper's place may come from its parent.
  async list() {
    if (this.listing || !this.ask) return;
    this.listing = true;
    try {
      const r = await this.ask.call("terminal.list", {});
      if (!this.ask || !Array.isArray(r?.terminals)) return;
      const live = new Map(r.terminals.map(keep).map((t) => [t.id, t]));
      this.listedAt = Date.now();
      this.terminals = new Map([...[...this.terminals].map(([id, t]) => [id, live.has(id) ? live.get(id) : { ...t, live: false }]), ...live]);
      this.tell();
    } catch {} finally { this.listing = false; }
  }
  // The window's spaces and tabs, by name and id.
  async readSpaces() {
    if (this.reading) { this.readAgain = true; return; }
    this.reading = true;
    try {
      const v = (await this.ask?.call("doc.get", { name: "herdr-app" }))?.value;
      this.spaces = (Array.isArray(v?.spaces) ? v.spaces : []).filter((s) => s && typeof s.id === "string")
        .map((s) => ({ id: s.id, name: str(s.name), folder: str(s.folder), tabs: (Array.isArray(s.tabs) ? s.tabs : []).filter((x) => x && typeof x.id === "string").map((x) => ({ id: x.id, name: str(x.name) })) }));
      this.tell();
    } finally {
      this.reading = false;
      if (this.readAgain) { this.readAgain = false; this.readSpaces().catch(() => {}); }
    }
  }

  note(method, p) {
    if (method === "missed") { this.take(p.terminals); this.readSpaces().catch(() => {}); return; }
    if (method !== "event") return;
    if (p.type === "doc") { if (p.data?.name === "herdr-app" && !p.machine && this.ask) this.readSpaces().catch(() => {}); return; }
    const t = this.terminals.get(p.terminal), d = p.data ?? {};
    switch (p.type) {
      case "created": case "restarted": if (d.address) { const n = keep(d); this.terminals.set(n.id, n); } else this.list(); break;
      case "removed": this.terminals.delete(p.terminal); break;
      case "finished": if (t) t.live = false; break;
      case "status": if (t) { t.status = statusOf(d.status); t.at = num(d.status_ms); } break;
      case "turn": if (t) t.turn = num(d.turn) ?? t.turn; break;
      case "title": if (t) t.title = str(d.title); break;
      case "labels": if (t) t.labels = d.labels && typeof d.labels === "object" ? d.labels : {}; else if (d.record) { const n = keep(d.record); this.terminals.set(n.id, n); } break;
      case "foreground": if (t) { t.program = str(d.name); t.folder = str(d.cwd) || t.folder; } break;
      case "size": case "keep": return;
      default: this.list(); // a change nobody knew of when this was written
    }
    this.tell();
  }
}
