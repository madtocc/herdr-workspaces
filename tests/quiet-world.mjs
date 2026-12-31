// What the tests of herdr-ws-quiet stand on: a home, an engine that only plays one (phone-start-world.mjs) with screens, half-typed
// lines and messages that wait and can be called back, and real programs as the agents' own.
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { StandIn, frame, home } from "./phone-start-world.mjs";

export const CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-quiet", import.meta.url)), MIN = 60e3;
const COLS = 100, RULE = "─".repeat(COLS), BORN = Date.now() - 5 * 3600e3;

export class Desks extends StandIn {
  constructor(file) { super(file); Object.assign(this, { got: [], held: new Map(), streams: 0, onRead: () => {}, onLook: () => {} }); }
  rows(t) { return [...t.screen.split("\n"), "", RULE, `❯ ${t.line}`, RULE, `  ${t.foot ?? "? for shortcuts"}`]; }
  call(c, m) {
    const { id, method, params = {} } = m, ok = (result) => c.send({ jsonrpc: "2.0", id, result }), no = (kind) => c.send({ jsonrpc: "2.0", id, error: { message: kind, data: { kind } } }), t = this.terminals.get(params.terminal);
    if (method === "$/cancelRequest") return this.held.get(params.id)?.();
    if (!["terminal.read", "terminal.attach", "terminal.send"].includes(method) || !t) return super.call(c, m);
    this.calls.push([method, t.address, params]);
    if (method === "terminal.read") { const is = this.onRead(t); if (is === "gone") return no("not_found"); if (is === "cut") return c.s.destroy(); return ok({ text: this.rows(t).join("\n") }); }
    if (method === "terminal.attach") {
      const channel = ++this.streams, rows = this.rows(t);
      ok({ channel, terminal: t });
      this.onLook(t); // its line is being read
      return c.s.write(frame(channel, 0, Buffer.from(`\x18\x1b[!p\x1b[?2004h\x1b[H${rows.join("\r\n")}\x1b[${rows.length - 2};${3 + t.line.length}H\x1b[?9001h`)));
    }
    // As the real one: a message waits behind someone who types, can be called back only for so long, and then goes in with what stands there.
    const types = () => { this.held.delete(id); this.got.push({ to: t.address, text: t.line + params.text }); t.line = ""; ok({ status: t.status?.state ?? null, turn: 0, started: true }); };
    if (t.status?.state === "blocked") return no("blocked");
    if (params.if && params.if !== t.status?.state) return no("status_mismatch");
    if (this.breaks) return c.s.destroy();
    if (!t.typing) return types();
    const late = setTimeout(types, 5000);
    this.held.set(id, () => { clearTimeout(late); this.held.delete(id); no("cancelled"); });
  }
}

export async function world() {
  const h = home(), e = await new Desks(`${h}/e.sock`).open(), kids = [], file = `${h}/.herdr/runner/quiet.json`;
  const env = { ...process.env, HOME: h, HC_SOCKET: `${h}/e.sock`, CLAUDE_CODE_TMPDIR: `${h}/tmp`, HERDR_QUIET_STEPS: "2x20", TZ: "Europe/Berlin" };
  for (const k of ["CLAUDE_CONFIG_DIR", "HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SESSION", "HERDR_QUIET_MS"]) delete env[k];
  const w = {
    h, e, file, env,
    program(cmd, args) { const p = spawn(cmd, args, { stdio: "ignore", env, detached: true }); kids.push(p); return p; },
    // An agent: state is what it reports (null: its shell is back), runs what its own programs are: [command, args].
    agent(address, { parent = null, name = null, state = "working", msg = "", titles = [], screen = "⏺ Reading the change", line = "", app = "claude-code", runs = ["sleep", ["600"]], at = 0 } = {}) {
      const p = w.program(...runs), t = { address, name, parent, state: "live", created_ms: BORN + at + e.terminals.size, pid: 1, cwd: h, cols: COLS, rows: 30, argv: ["claude"], labels: {}, foreground: { pid: p.pid, name: "claude", argv: ["claude"], cwd: h },
        status: state && { state, app, msg }, status_ms: BORN, turn: 0, records: Object.fromEntries(titles.map((x, i) => [`b${i}`, { state: "working", app, title: x }])), screen, line };
      e.terminals.set(address, t);
      return t;
    },
    says(t, state, msg = "") { t.status = { state, app: "claude-code", msg }; },
    ends(t) { t.status = null; t.foreground = { pid: t.pid, name: "zsh", argv: ["-zsh"], cwd: h }; },
    // Claude Code's file of this agent's conversation. Returns add(line, …).
    talks(t, id = "11111111-2222-3333-4444-555555555555") {
      const at = `${h}/.claude/projects/-work-acme/${id}.jsonl`;
      fs.mkdirSync(path.dirname(at), { recursive: true }); fs.mkdirSync(`${h}/.claude/sessions`, { recursive: true });
      fs.writeFileSync(`${h}/.claude/sessions/${t.foreground.pid}.json`, JSON.stringify({ pid: t.foreground.pid, sessionId: id, cwd: "/work/acme" }));
      fs.writeFileSync(at, `${JSON.stringify({ type: "user", message: { content: "Review it" } })}\n`);
      return (...lines) => fs.appendFileSync(at, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
    },
    run: (...args) => new Promise((r) => execFile(process.execPath, [CLI, ...args], { env, timeout: 60000 }, (err, stdout, stderr) => r({ code: err ? err.code ?? err.signal : 0, stdout, stderr }))),
    async look() { const r = await w.run("look"); if (r.code !== 0) throw new Error(`look: ${r.code} ${r.stderr}`); return r; },
    state: () => JSON.parse(fs.readFileSync(file, "utf8")),
    helper: (a) => Object.values(w.state().helpers).find((x) => x.a === a) ?? null,
    // So many minutes later, as if it had been looked each minute but for the last one and nothing had moved. seen: false: nobody looked.
    later(minutes, { seen = true } = {}) {
      const s = w.state(), by = minutes * MIN, back = (o, ...keys) => { for (const k of keys) if (o?.[k] != null) o[k] -= by; };
      s.at -= seen ? MIN : by;
      for (const x of Object.values(s.helpers)) { back(x, "since", "due", "told"); back(x.expected, "from", "until"); back(x.over, "from", "until"); for (const step of x.steps ?? []) back(step, "at", "sent"); if (seen && x.ev) x.quiet += by - MIN; }
      fs.writeFileSync(file, JSON.stringify(s));
    },
    async after(minutes, o) { w.later(minutes, o); await w.look(); },
    set: (o) => fs.writeFileSync(`${h}/.herdr/settings.jsonc`, JSON.stringify(o)),
    async end() { for (const p of kids) try { process.kill(-p.pid, "SIGKILL"); } catch {} await e.close(); fs.rmSync(h, { recursive: true, force: true, maxRetries: 5 }); },
  };
  return w;
}

export const on = (name, fn) => test(name, { timeout: 120000 }, async () => { const w = await world(); try { await fn(w); } finally { await w.end(); } });
// A coordinator at rest and its helper, seen once.
export async function pair(w, helper = {}, boss = {}) {
  const c = w.agent("t1", { name: "lead", state: "idle", ...boss }), t = w.agent("t2", { parent: "t1", name: "review", msg: "Running the suite", titles: ["Run the full suite"], ...helper });
  await w.look();
  return { c, t };
}

// What Claude Code wrote 55 minutes into the stall that this was made for (its kinds and order; the words are made up).
export const SQUEEZED = [
  { type: "derived-from", v: 1 }, { type: "api-request-route" }, { type: "data-flow-records", records: [] },
  { type: "system", subtype: "compact_boundary", content: "Conversation compacted" }, { type: "data-flow-records", records: [] },
  { type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued" } },
  ...["compact_file_reference", "task_status", "deferred_tools_delta", "agent_listing_delta", "environment", "model", "auto_mode"].map((type) => ({ type: "attachment", attachment: { type } })),
  { type: "system", subtype: "informational", content: "Compacted while idle, before the prompt cache expired" },
  { type: "last-prompt" }, { type: "ai-title" }, { type: "mode" }, { type: "permission-mode" }, { type: "file-history-snapshot" },
];
