// One connection to Herdr's engine for what's live: streams of a session's picture, typing and size, calls, and events, in
// the engine's framed protocol ([channel u32][kind u8][length u32][payload], the smallest byte first). engine.js keeps the
// lists; this is what a phone's open session (live.js), and whatever holds a size (fit.js), talk through.
//
// The engine answers a call only after it took everything that was sent before it on the same connection. So a call sent
// right behind a key proves that the key arrived.
//
// What the engine says of a session holds its command line and its folder. Only bare() of it leaves this file, of a whole list
// what engine.js keeps, and of an error only its kind.

import net from "node:net";
import { agentOf, keep, startedOf } from "./engine.js";

const DATA = 0, CREDIT = 1, CLOSE = 2, RESIZE = 3;
const HEAD = 9;
const MOST = 16 * 1024 * 1024;  // the engine's own limit for a frame
const SILENT = 35;              // seconds without a byte; the engine sends a heartbeat every 15
const LATE = 10000;             // for one answer
const CALLS = ["events.subscribe", "terminal.get", "terminal.attach", "terminal.label", "terminal.read", "terminal.run", "terminal.kill", "terminal.rm", "machine.exec", "doc.get"];

const num = (v) => (Number.isFinite(v) ? v : null), str = (v) => (typeof v === "string" ? v : null);
const reportOf = (s) => (typeof s?.state === "string" ? { state: s.state, msg: str(s.msg) ?? "" } : null);
export const bare = (t) => ({ live: t?.state === "live", pid: num(t?.pid), made: num(t?.created_ms), agent: agentOf(t?.status, t?.foreground), front: num(t?.foreground?.pid), program: str(t?.foreground?.name), report: reportOf(t?.status), turn: num(t?.turn) ?? 0, submit: str(t?.submit), stop: str(t?.stop), gap: num(t?.paste_gap_ms), size: [num(t?.cols) ?? 0, num(t?.rows) ?? 0] , starts: startedOf(t?.argv) });

export function frame(channel, kind, payload = Buffer.alloc(0)) {
  const h = Buffer.alloc(HEAD);
  h.writeUInt32LE(channel, 0);
  h[4] = kind;
  h.writeUInt32LE(payload.length, 5);
  return Buffer.concat([h, payload]);
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const wrong = (kind) => Object.assign(new Error(`the engine: ${kind}`), { kind });

// One channel. what: { open(stream), data(bytes), size(cols, rows), over() }, called in the order the engine sent them, and
// open before anything that came behind the answer, also an event.
class Stream {
  constructor(wire, channel, what, is) { Object.assign(this, { wire, channel, what, is, over: false }); }
  write(bytes) { if (this.over) return false; return this.wire.send(this.channel, DATA, bytes); }
  resize(cols, rows) { const b = Buffer.alloc(4); b.writeUInt16LE(cols, 0); b.writeUInt16LE(rows, 2); return !this.over && this.wire.send(this.channel, RESIZE, b); }
  credit(n) { if (!this.over && n > 0) this.wire.send(this.channel, CREDIT, u32(n)); }
  close() { if (this.over) return; this.over = true; this.wire.streams.delete(this.channel); this.wire.send(this.channel, CLOSE); }
}

export class Wire {
  constructor(path) { Object.assign(this, { path, calls: new Map(), streams: new Map(), n: 0, over: false, ends: [], can: new Set(), version: null }); }

  // Connects and says hello. Throws when nobody is there, or an engine of another generation.
  async connect() {
    const s = this.s = net.connect(this.path);
    let parts = [], held = 0, want = 1, framed = false, greeted;
    const hello = new Promise((ok, no) => { greeted = { ok, no }; });
    hello.catch(() => {});
    this.quiet = 0;
    // Counted and not read off a clock: after the Mac slept, the engine gets its time to say something again.
    this.clock = setInterval(() => { if (++this.quiet > SILENT) this.close(); }, 1000);
    s.on("error", () => {});
    s.on("close", () => { greeted.no(wrong("gone")); this.close(); });
    s.on("data", (b) => {
      this.quiet = 0;
      if (this.over) return;
      parts.push(b);
      held += b.length;
      while (!this.over && held >= want) {
        const all = parts.length > 1 ? Buffer.concat(parts) : parts[0];
        parts = [all];
        if (!framed) { // the answer to hello is a line; the frames begin right behind it
          const i = all.indexOf(10);
          if (i < 0) { want = held + 1; break; }
          framed = true;
          parts = [all.subarray(i + 1)];
          held -= i + 1;
          want = HEAD;
          try { greeted.ok(JSON.parse(all.subarray(0, i)).result); } catch { this.close(); }
          continue;
        }
        const size = all.readUInt32LE(5);
        if (size > MOST) return this.close();
        if (held < HEAD + size) { want = HEAD + size; break; }
        parts = [all.subarray(HEAD + size)];
        held -= HEAD + size;
        want = HEAD;
        this.take(all.readUInt32LE(0), all[4], all.subarray(HEAD, HEAD + size));
      }
    });
    s.write(`${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: { framed: true, features: ["resize_notifications", "automatic_input"] } })}\n`);
    const late = setTimeout(() => this.close(), LATE), hi = await hello.finally(() => clearTimeout(late));
    if (hi?.generation !== 1 || hi.framed !== true) { this.close(); throw wrong("another generation"); }
    this.can = new Set(Array.isArray(hi.features) ? hi.features : []);
    this.version = String(hi.version ?? "");
    return this;
  }

  take(channel, kind, payload) {
    if (channel === 0) {
      let m = null;
      try { m = JSON.parse(payload); } catch {}
      const c = this.calls.get(m?.id);
      if (!c) return;
      this.calls.delete(m.id);
      if (m.error) c.no(wrong(typeof m.error.data?.kind === "string" ? m.error.data.kind : "refused")); else c.ok(m.result);
      return;
    }
    const st = this.streams.get(channel);
    if (!st) return; // one that was closed here just now
    if (kind === DATA) st.what.data?.(payload);
    else if (kind === RESIZE && payload.length === 4) st.what.size?.(payload.readUInt16LE(0), payload.readUInt16LE(2));
    else if (kind === CLOSE) { st.over = true; this.streams.delete(channel); st.what.over?.(); }
  }

  send(channel, kind, payload) { if (this.over) return false; this.s.write(frame(channel, kind, payload)); return true; }

  // take(result): runs before any later frame is looked at, so a new stream misses nothing.
  call(method, params = {}, take = (r) => r) {
    return new Promise((ok, no) => {
      if (!CALLS.includes(method)) return no(new Error(`${method} isn't asked from here`));
      if (this.over) return no(wrong("gone"));
      const id = ++this.n, late = setTimeout(() => { this.calls.delete(id); no(wrong("late")); this.close(); }, LATE); // an engine that says nothing for so long isn't there
      this.calls.set(id, { ok: (r) => { clearTimeout(late); try { ok(take(r)); } catch (e) { no(e); } }, no: (e) => { clearTimeout(late); no(e); } });
      this.send(0, DATA, Buffer.from(JSON.stringify({ jsonrpc: "2.0", id, method, params })));
    });
  }

  async get(terminal) { return this.call("terminal.get", { terminal }, bare); }
  // Every live session on this Mac at this moment. Not by terminal.list: that one asks the person's other machines too, for up
  // to 3 seconds, and what it says of this Mac is from before that. The first answer to a subscription is this Mac's, at once.
  async list() {
    return this.call("events.subscribe", {}, (r) => {
      if (Number.isInteger(r?.channel)) new Stream(this, r.channel, {}, null).close();
      if (!Array.isArray(r?.terminals)) throw wrong("no list");
      return r.terminals.map(keep).filter((t) => t.live && t.id);
    });
  }
  // Which sessions sit in a pane of Herdr's window, by the layout it wrote last, also while it's closed: a Set, or null when there's none to read.
  async panes() {
    return this.call("doc.get", { name: "herdr-app" }, (r) => {
      if (!Array.isArray(r?.value?.spaces)) return null;
      const all = new Set(), into = (n) => { if (str(n?.content?.terminal)) all.add(n.content.terminal); if (Array.isArray(n?.children)) n.children.forEach(into); };
      for (const s of r.value.spaces) for (const tab of Array.isArray(s?.tabs) ? s.tabs : []) into(tab?.root);
      return all;
    });
  }
  // The screen's text as it is now, and nothing of what's above it: more lines would scroll the program.
  async read(terminal) { return this.call("terminal.read", { terminal, lines: 0 }, (r) => str(r?.text) ?? ""); }
  // A stream that only looks. Nothing sent on it reaches the program, and it never has a size.
  watch(terminal, [cols, rows], what, { history = 0, sizes = true } = {}) {
    return this.attach({ terminal, cols, rows, observe: true, resize_notifications: sizes, history }, what);
  }
  // A stream at 0 by 0: whoever has no size of its own changes none, whatever is typed on it. `resumed`: not even by opening.
  still(terminal, what = {}) {
    return this.attach({ terminal, cols: 0, rows: 0, resumed: true, ...(this.can.has("size_control") ? { size_control: true } : {}) }, what);
  }
  attach(params, what) {
    return this.call("terminal.attach", params, (r) => { const st = new Stream(this, r.channel, what, bare(r.terminal)); this.streams.set(r.channel, st); what.open?.(st); return st; });
  }
  // Every event (of one terminal, or of all) as fn(type, terminal, data). "missed": some were lost on the way.
  events(fn, terminal = null) {
    let rest = "";
    const text = new TextDecoder();
    return this.call("events.subscribe", terminal ? { terminal } : {}, (r) => {
      const st = new Stream(this, r.channel, { data: (b) => {
        st.credit(b.length);
        const lines = (rest + text.decode(b, { stream: true })).split("\n");
        rest = lines.pop();
        for (const l of lines) {
          let m = null;
          try { m = JSON.parse(l); } catch {}
          if (m?.method === "event") fn(m.params?.type, m.params?.terminal ?? null, m.params?.data ?? {}); else if (m?.method === "missed") fn("missed", null, {});
        }
      }, over: () => this.close() }, null);
      this.streams.set(r.channel, st);
      return st;
    });
  }

  onEnd(fn) { if (this.over) fn(); else this.ends.push(fn); }
  close() {
    if (this.over) return;
    this.over = true;
    clearInterval(this.clock);
    this.s?.destroy();
    this.streams.clear();
    for (const c of this.calls.values()) c.no(wrong("gone"));
    this.calls.clear();
    for (const fn of this.ends.splice(0)) { try { fn(); } catch {} }
  }
}
