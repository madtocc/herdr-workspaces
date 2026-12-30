// What the tests of a start from a phone stand on: a home with two workspaces, an engine that only plays one, and phones.
// The engine speaks the protocol of the real one (phone/wire.js, phone/engine.js) and keeps terminals that a test moves by hand.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Starts } from "../mods/ws-switcher/phone/starts.js";
import { Start } from "../mods/ws-switcher/phone/start.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";

export const MAC = "AAAAC3NzaC1lZDI1NTE5AAAAIAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcH";
export const ANN = { id: "p0123456789", name: "Ann's phone", confirmed: true, signKey: "k1" }, BEN = { id: "pabcdefabcd", name: "Ben's phone", confirmed: true, signKey: "k2" };
// answer: as long as the product's, or a busy Mac is heard as "running". A test about a slow engine takes a shorter one.
export const TIMES = { answer: 2000, early: 300, looks: 1500, each: 50 };
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// ms: of this program's own time. The tests of one file share it with their stand-in engines and the Mac's parts, and Git, asked at once by one of them,
// holds them all up, for seconds on a busy Mac: nothing that's waited for can come meanwhile, so that doesn't count.
export async function until(fn, ms = 5000) {
  let held = 0, was = performance.now();
  const beat = setInterval(() => { const now = performance.now(); held += Math.max(0, now - was - 100); was = now; }, 20), began = was;
  try { for (;; await wait(10)) { const v = await fn(); if (v) return v; if (performance.now() - began - held > ms) throw new Error(`waited for ${fn}`); } } finally { clearInterval(beat); }
}
// A page whose agent is known to ask or not to. While its preset or a settings file isn't read yet, which a busy Mac takes a moment for, that's "unknown", and
// a start of that page needs a signature. Where it stays unknown that's what it is. asks(page): what it says of the agent that's meant.
export async function sure(page, asks) { for (let i = 0; ; i++) { const r = await page(); if (asks(r) !== "unknown" || i === 5) return r; await wait(100); } }
// macOS tells nothing of what's saved in the first moments after a watch began (50 ms, more on a busy Mac), and the Mac's part only finds that at its look each
// minute. So a test whose first save comes right after its phone saves this first, until it's heard. Nobody else hears of it.
export async function heard(reads) {
  const { touch } = reads, name = ".heard", at = `${reads.homes.root}/${name}`;
  let is = false;
  reads.touch = function (f) { if (f === name) is = true; else touch.call(this, f); };
  await until(() => { if (!is) fs.writeFileSync(at, ""); return is; }, 20000);
  fs.rmSync(at);
}
// The Mac's part leaves its watch open (reads.js shut()). A test's program ends because nothing is left to do, and then Node closes each of them and waits
// for macOS every time. So it ends as the Mac's part does, once all is said: this comes last of those that hear of the end.
process.once("beforeExit", () => process.on("exit", (code) => process.reallyExit(process.exitCode ?? code)));
// How a program ended, from its "exit". Linux now and then gives one that killed itself the code 9 and no signal.
export const endOf = (code, signal) => signal ?? (code === 9 && process.platform === "linux" ? "SIGKILL" : code);
export const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
export const number = () => crypto.randomBytes(8).toString("hex");
// A phone's key as phones.json has it, and as the phone holds it.
export function keys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }), { x, y } = publicKey.export({ format: "jwk" });
  const part = (b) => { const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  return { signKey: `ecdsa-sha2-nistp256 ${Buffer.concat([part(Buffer.from("ecdsa-sha2-nistp256")), part(Buffer.from("nistp256")), part(point)]).toString("base64")}`, privateKey };
}

// A stand-in `trash` first on the PATH of every test, and of the programs it starts: the real one goes past a made-up HOME into the signed-in person's Trash.
// `gio`, which is asked when that fails, always fails here: Homebrew's reaches the same Trash.
// It puts each thing into a folder of its own, with where it was beside it. A file `no-trash` in the test's home: it fails there, as if there were none.
if (!process.env.STAND_IN_TRASH) {
  const at = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "trash-")));
  fs.mkdirSync(`${at}/bin`); fs.mkdirSync(`${at}/in`);
  fs.writeFileSync(`${at}/bin/trash`, `#!/bin/sh\ncase $1 in */.herdr/*) [ -e "\${1%%/.herdr/*}/no-trash" ] && exit 1;; esac\nd=$(/usr/bin/mktemp -d "${at}/in/XXXXXXXX") && printf %s "$1" > "$d/from" && /bin/mv "$1" "$d/it"\n`, { mode: 0o755 });
  fs.writeFileSync(`${at}/bin/gio`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  Object.assign(process.env, { STAND_IN_TRASH: `${at}/in`, PATH: `${at}/bin:${process.env.PATH}` });
  console.log("the Trash of this test:", process.env.STAND_IN_TRASH);
  process.on("exit", () => fs.rmSync(at, { recursive: true, force: true }));
}
// What of a home lies in there: [{ from, at }].
export const trashed = (h) => fs.readdirSync(process.env.STAND_IN_TRASH).map((d) => { const at = `${process.env.STAND_IN_TRASH}/${d}`; try { return { from: fs.readFileSync(`${at}/from`, "utf8"), at: `${at}/it` }; } catch { return null; } }).filter((x) => x?.from.startsWith(`${h}/`));

// --- the engine ---

export const frame = (channel, kind, payload) => { const h = Buffer.alloc(9); h.writeUInt32LE(channel, 0); h[4] = kind; h.writeUInt32LE(payload.length, 5); return Buffer.concat([h, payload]); };
export class StandIn extends EventEmitter {
  // answers: how it takes the next terminal.run: "ok", "refuse", "never" (it runs, and nobody hears), "lost" (it doesn't run, and
  // nobody hears), "cut" (it runs, and the connection breaks), or a number of ms it takes.
  // shell(params): what the person's shell prints when it's asked for its settings folders (shellenv.js), null: this engine can't.
  constructor(file) { super(); Object.assign(this, { file, answers: "ok", n: 0, terminals: new Map(), runs: [], calls: [], hears: new Set(), socks: new Set(), screen: "", plays: () => {}, shell: () => `hello\n__herdr_ws_env__=${path.dirname(file)}\n__herdr_ws_env__\n__herdr_ws_env__\n` }); }
  async open() {
    this.server = net.createServer((s) => this.talk(s));
    await new Promise((r) => this.server.listen(this.file, r));
    return this;
  }
  close() { for (const s of this.socks) s.destroy(); return new Promise((r) => this.server.close(r)); }
  talk(s) {
    this.socks.add(s);
    s.on("error", () => {});
    s.on("close", () => { this.socks.delete(s); this.hears.delete(c); });
    let held = Buffer.alloc(0);
    const c = { s, framed: false, send: (o) => s.write(c.framed ? frame(0, 0, Buffer.from(JSON.stringify(o))) : `${JSON.stringify(o)}\n`) };
    s.on("data", (b) => {
      held = Buffer.concat([held, b]);
      for (;;) {
        if (c.framed) {
          if (held.length < 9 || held.length < 9 + held.readUInt32LE(5)) return;
          const n = held.readUInt32LE(5), channel = held.readUInt32LE(0), kind = held[4], m = held.subarray(9, 9 + n);
          held = held.subarray(9 + n);
          if (channel === 0) this.call(c, JSON.parse(m)); else this.typed(c, channel, kind, m);
        } else {
          const i = held.indexOf(10);
          if (i < 0) return;
          const m = JSON.parse(held.subarray(0, i));
          held = held.subarray(i + 1);
          this.call(c, m);
        }
      }
    });
  }
  call(c, { id, method, params = {} }) {
    const ok = (result) => c.send({ jsonrpc: "2.0", id, result }), no = (kind) => c.send({ jsonrpc: "2.0", id, error: { message: `cannot do it in /secret/folder: ${kind}`, data: { kind } } }), t = this.terminals.get(params.terminal);
    this.calls.push([method, params.terminal ?? null]);
    if (method === "hello") { ok({ generation: 1, framed: params.framed === true, features: [], version: "0" }); if (params.framed) c.framed = true; return; }
    if (method === "events.subscribe") { this.hears.add(c); return ok({ terminals: this.list() }); }
    if (method === "terminal.list") return ok({ terminals: this.list() });
    if (method === "doc.get") return ok({ value: { spaces: this.spaces ?? [] } });
    if (method === "machine.exec") { const out = this.shell(params); return out === null ? no("unknown") : ok({ code: 0, timed_out: false, stdout: Buffer.from(out).toString("base64"), stderr: "" }); }
    if (method === "terminal.run") return this.run(c, params, ok, no);
    if (!t) return no("not_found");
    if (method === "terminal.get") return ok(t);
    if (method === "terminal.read") return ok({ text: t.screen });
    if (method === "terminal.kill" && this.stays) return this.stays === "cut" ? c.s.destroy() : no("refused"); // the session goes on
    if (method === "terminal.kill") { this.kills(t); return ok(t); }
    if (method === "terminal.rm") { if (t.state === "live") return no("live"); this.terminals.delete(t.address); this.tell("removed", t.address); return ok({}); }
    no("unknown");
  }
  typed() {} // a frame on a stream: phone-back.test.mjs has streams
  // Its helpers that were started to end with it end too, as the engine does it.
  kills(t) { t.state = "finished"; this.tell("finished", t.address); for (const k of this.list()) if (k.parent === t.address && k.die_with_parent) this.kills(k); }
  list() { return [...this.terminals.values()].filter((t) => t.state === "live"); }
  tell(type, terminal, data = {}) { for (const c of this.hears) c.send({ jsonrpc: "2.0", method: "event", params: { type, terminal, data } }); }
  add(params) {
    const address = `t${++this.n}`, t = { address, state: "live", created_ms: 1766480000000 + this.n, pid: 100 + this.n, cwd: params.cwd, argv: params.argv, labels: params.labels ?? {}, parent: params.parent ?? null, die_with_parent: params.dies === true, foreground: { pid: 5000 + this.n, name: "claude", cwd: params.cwd }, cols: 200, rows: 120, turn: 0, status: null, screen: "" };
    this.terminals.set(address, t);
    this.tell("created", address, t);
    this.plays(t, params);
    return t;
  }
  run(c, params, ok, no) {
    this.runs.push(params);
    this.emit("run", params);
    const how = this.answers;
    if (how === "refuse") return no("spawn_failed");
    if (how === "lost") return;
    if (typeof how === "number") return void setTimeout(() => ok(this.add(params)), how);
    const t = this.add(params);
    if (how === "cut") return c.s.destroy();
    if (how !== "never") ok(t);
  }
  // What an agent does.
  says(t, state, msg = "", kind = null) { t.status = { state, app: "claude-code", msg, kind }; t.status_ms = Date.now(); this.tell("status", t.address, { status: t.status, status_ms: t.status_ms }); }
  shows(t, screen) { t.screen = screen; }
  ends(t, code, said = "") { t.screen = `${said}\n\n[herdr-exit:${code}]\nann@mac acme %`; t.foreground = { pid: t.pid, name: "zsh", cwd: t.cwd }; this.tell("foreground", t.address, t.foreground); t.status = null; this.tell("status", t.address, { status: null, status_ms: Date.now() }); }
}

// --- the home ---

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text)); };
export const PRESET = "---\ndescription: Reads a change.\ncommand: claude --model opus\n---\nRead it.\n";
export function home() {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-"))), ws = `${h}/.herdr/workspaces`, appHome = `${h}/.config/herdr-app`;
  for (const [id, name] of [["acme", "Acme"], ["shop", "Shop"]]) { put(`${ws}/${id}/workspace.jsonc`, { name, root: `${h}/work/${id}` }); fs.mkdirSync(`${h}/work/${id}`, { recursive: true }); }
  put(`${ws}/acme/agents/reviewer.md`, PRESET);
  put(`${ws}/acme/agents/other.md`, "---\ncommand: opencode\n---\n");
  const agent = (key, name) => ({ key, name, installed: true, run: ["herdr-ws-agent", key] });
  put(`${appHome}/shared.json`, { "new-menu.agents": { "": [agent("claude", "Claude Code"), agent("pi", "Pi"), { key: "opencode", name: "OpenCode", installed: true, run: ["opencode"] }] }, "workspaces.launcher": true, "workspaces.assigned": {} });
  put(`${h}/.claude/settings.json`, { permissions: { defaultMode: "default" } });
  put(`${h}/.herdr/phone/hostkey`, `ssh-ed25519 ${MAC}\n`);
  put(`${h}/off.json`, []);
  return h;
}

// --- the Mac's part, as worker.js puts it together ---

export function mac(h, { now = Date.now, times = TIMES, chat = null, look, starts: other = (s) => s } = {}) {
  const dir = `${h}/.herdr/phone`, logs = [], log = (...a) => logs.push(a.join(" ")), phones = [ANN, BEN], shut = new Map(), went = [];
  const reads = new Reads({ home: h, appHome: `${h}/.config/herdr-app`, options: () => ({ off: new Set(JSON.parse(fs.readFileSync(`${h}/off.json`, "utf8"))), was: {}, loose: false }), socket: () => `${h}/e.sock`, node: process.execPath, bin: "/nonexistent", log, linger: 50 });
  const presses = new Presses({ file: `${dir}/sets.jsonl`, gate: reads.gate, phones: () => phones, now, log });
  let start;
  const starts = other(new Starts({ reads, home: h, appHome: `${h}/.config/herdr-app`, log, last: (p, ws) => start.last(p, ws) }));
  start = new Start({ reads, starts, presses, socket: () => `${h}/e.sock`, book: { phones: () => phones }, dir, refuses: (id) => shut.get(id) ?? null, chat: chat === "real" ? reads.chatlive : chat ?? { went: (...a) => went.push(a) }, now, log, times, shell: "/bin/zsh", ...(look && { look }) });
  const lines = [], line = () => { const l = { over: false, ends: [], said: [], onEnd(f) { this.ends.push(f); }, say(o) { this.said.push(o); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {}, end() { this.over = true; for (const f of this.ends.splice(0)) f(); } }; reads.come(l); lines.push(l); return l; };
  let id = 0;
  const m = {
    h, dir, reads, presses, starts, start, logs, phones, shut, went, line,
    async ask(l, call, args = {}, phone = ANN) { const n = ++id; await reads.gate.run(phone, { call, id: n, ws: "acme", ...args }, l); const r = l.said.find((o) => o.re === n); return r.error ? { error: r.error } : r.ok; },
    events: (l) => l.said.filter((o) => o.event === "start").map(({ event, act, ...o }) => o),
    // A start as the phone makes it from what `starts` says, once that has the folder: a busy Mac says "reading" first.
    async asks(l, who = "agent claude", { task = "", phone = ANN, n = number(), at = now(), ...more } = {}) {
      const list = await until(async () => { const r = await m.ask(l, "starts", {}, phone); return r.state !== "reading" && r; }), row = list.who.find((w) => w.who === who);
      const parts = { do: "start", ws: "acme", who, sum: row.sum, place: list.place, asks: row.asks, model: row.model ?? "-", effort: row.effort ?? "-", task: task.trim() ? sha(task) : "-", pics: "-", mac: MAC, phone: phone.id, at, n, ...more };
      return { n, text: messageOf(parts).toString("base64"), ...(parts.task !== "-" && { task }) };
    },
    async starts1(l, who, o = {}) { const { n, ...a } = await m.asks(l, who, o); return { n, ...await m.ask(l, "start", a, o.phone ?? ANN) }; },
    file: () => { try { return fs.readFileSync(`${dir}/sets.jsonl`, "utf8"); } catch { return ""; } },
    tasks: () => { try { return fs.readdirSync(`${dir}/tasks`); } catch { return []; } },
    async stop() { start.stop(); for (const l of lines) l.end(); await until(() => !start.runs.size); reads.stop(); },
  };
  return m;
}
