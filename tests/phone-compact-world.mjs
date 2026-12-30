// What the tests of phone/compact.js stand on: the engine that only plays one (phone-back-world.mjs), with agents that draw their line, their
// list of commands and a question as Claude Code 2.1.358, Codex 0.180.0 and Pi 1.6.0 did when it was tried, take `/compact`, and write into
// their conversation's file what those wrote. No real agent, no real conversation.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Streams, world } from "./phone-back-world.mjs";
import { ANN, frame, number, until, wait } from "./phone-start-world.mjs";
import { Compacts } from "../mods/ws-switcher/phone/compact.js";
import { AgentNumbers } from "../mods/ws-switcher/phone/numbers.js";

export { ANN, number, until, wait };
const COLS = 100, RULE = "─".repeat(COLS), DIM = "\x1b[2m", GREY = "\x1b[90m", OFF = "\x1b[0m", BACK = "\x1b[7m";
const plain = (s) => s.replace(/\x1b\[[\d;]*m/g, ""); // eslint-disable-line no-control-regex

// Its rows with their colours, and where the cursor is: [row, column].
function draws(t) {
  const { line = "" } = t, said = line.split("\n"), many = said.length > 5, list = line === "/compact", at = t.back ? 0 : null;
  if (t.app === "claude-code") {
    if (t.asks) return { rows: ["⏺ I'll make that file.", "", RULE, " Bash command", "", "   touch x", "", " Do you want to proceed?", " ❯ 1. Yes", "   2. No"], cursor: [8, 1] };
    const l = many ? [`[Pasted text #1 +${said.length - 1} lines]`] : line === "" && t.hint ? [`${DIM}${t.hint}${OFF}`] : said.map((x) => x.replaceAll("\t", "    ")), above = ["⏺ Hi", "", ...(list ? ["  ❯ /compact                                    Free up context by summarizing the conversation"] : []), RULE];
    return { rows: [...above, ...l.map((x, i) => `${i ? "  " : "❯\u00a0"}${x}`), RULE, "  ? for shortcuts"], cursor: [above.length + l.length - 1, 2 + (at ?? (line === "" ? 0 : l.at(-1).length))] };
  }
  if (t.app === "codex") {
    if (t.asks) return { rows: ["• I'll ask to run that.", "", "  Would you like to run the following command?", "", "  Environment: local", "", "  $ touch x", "", "› 1. Yes, proceed (y)", "  2. Yes, and don't ask again for commands that start with `touch x` (p)", "  3. No, and tell Codex what to do differently (esc)", "", "  Press enter to confirm or esc to cancel"], cursor: [8, 0] };
    const l = many ? [`[Pasted Content ${line.length} chars]`] : said, above = ["• Hi", "", ...(list ? ["› /compact  summarize conversation to prevent hitting the context limit", "  /config   configure Codex preferences", ""] : [])];
    return { rows: [...above, ...(line === "" ? [`› ${DIM}Ask Codex to do anything${OFF}`] : l.map((x, i) => `${i ? " " : "›"} ${x}`)), "", "  gpt-6 high · ~/work/acme"], cursor: [above.length + l.length - 1, 2 + (at ?? l.at(-1).length)] };
  }
  const l = many ? [`[paste #1 +${said.length - 1} lines]`] : said, last = l.at(-1), col = at ?? last.length;
  const drawn = l.map((x, i) => (i < l.length - 1 ? x : `${x.slice(0, col)}${BACK}${x[col] ?? " "}${OFF}${x.slice(col + 1)}`));
  return { rows: [" Hi", "", `${GREY}${RULE}${OFF}`, ...drawn, `${GREY}${RULE}${OFF}`, ...(list ? ["→ compact             Manually compact the session context"] : []), "~/work/acme", "↑9 ↓16 3.1%/1.1M (auto)"], cursor: [2 + l.length, col] };
}

export class Agents extends Streams {
  // bytes: all that was typed into a session, in order. onRead(t, n), onTyped(t, bytes): something else happens right then.
  constructor(file) { super(file); Object.assign(this, { bytes: [], onRead: () => {}, onTyped: () => {}, onEnter: (t) => this.compacts(t), reads: 0 }); }
  rows(t) { return t.unread ? ["  Something else", "", "  that nobody can read"] : draws(t).rows.map(plain); }
  call(c, m) {
    const { id, method, params = {} } = m, t = this.terminals.get(params.terminal);
    if (method === "terminal.read" && t) this.onRead(t, ++this.reads);
    if (method !== "terminal.attach" || !t || !params.observe) return super.call(c, m);
    this.calls.push([method, t.address]);
    const channel = ++this.streams, d = t.unread ? { rows: this.rows(t), cursor: [0, 0] } : draws(t);
    (c.at ??= new Map()).set(channel, t);
    c.send({ jsonrpc: "2.0", id, result: { channel, terminal: t } });
    c.s.write(frame(channel, 0, Buffer.from(`\x18\x1b[!p\x1b[?2004h\x1b[H${d.rows.join("\r\n")}\x1b[${d.cursor[0] + 1};${d.cursor[1] + 1}H\x1b[?9001h`)));
  }
  typed(c, channel, kind, bytes) {
    const t = c.at?.get(channel);
    if (!t || kind !== 0 || !bytes.length) return;
    const s = String(bytes);
    this.bytes.push(s);
    this.onTyped(t, s);
    if (s === "\r") { if (this.deaf) return; this.got.push({ to: t.address, text: t.line }); t.line = ""; this.onEnter(t); return; }
    if (t.asks || t.mute) return; // a paste is ignored at a question
    setTimeout(() => { t.line += s.replace(/^\x1b\[200~|\x1b\[201~$/g, ""); }, this.slow); // eslint-disable-line no-control-regex
  }
  turns(t, n = 1) { t.turn = (t.turn ?? 0) + n; this.tell("turn", t.address, { turn: t.turn }); }

  // What each of them does with it. how: done, short, esc, hangs (it goes on without an end), or line (so does Codex, but `compacted` is in its file).
  async compacts(t) {
    const { how = "done", ms = 150, app } = t;
    if (app === "claude-code" && how === "short") { this.turns(t); return t.writes(local("Not enough messages to compact.")); }
    this.says(t, "working", app === "pi" ? "Compacting context" : "");
    if (app === "codex") t.writes(event("task_started"));
    if (how === "line") t.writes(DONE.codex[0]);
    if (how === "hangs" || how === "line") return;
    await wait(how === "short" ? 40 : ms);
    if (t.gone) return;
    if (how === "done") t.writes(...DONE[app]);
    if (how === "esc" && app !== "pi") t.writes(app === "codex" ? event("turn_aborted", { reason: "interrupted" }) : local("Compaction canceled."));
    if (app === "codex" && how === "done") t.writes(event("task_complete"));
    if (how === "short" || how === "already" || how === "fails") this.says(t, "error", `Compaction failed: ${{ short: "Nothing to compact (session too small)", already: "Already compacted", fails: "529 overloaded" }[how]}`);
    else this.says(t, how === "esc" ? "idle" : "done");
    this.turns(t);
  }
}
const now = () => new Date().toISOString();
export const local = (words) => ({ parentUuid: "a1", isSidechain: false, type: "system", subtype: "local_command", content: `<local-command-stdout>${words}</local-command-stdout>`, level: "info", timestamp: now(), uuid: crypto.randomUUID(), isMeta: false, sessionId: "s", version: "2.1.358" });
export const boundary = (trigger = "manual") => ({ parentUuid: null, logicalParentUuid: "a1", isSidechain: false, type: "system", subtype: "compact_boundary", content: "Conversation compacted", level: "info", compactMetadata: { trigger, preTokens: 44782, postTokens: 14993, durationMs: 3579 }, timestamp: now(), uuid: crypto.randomUUID(), sessionId: "s", version: "2.1.358" });
export const event = (type, more = {}) => ({ timestamp: now(), ordinal: 7, type: "event_msg", payload: { type, turn_id: "u1", ...more } });
export const DONE = {
  "claude-code": [boundary()],
  codex: [{ timestamp: now(), ordinal: 8, type: "compacted", payload: { message: "", replacement_history: [] } }, event("item_completed", { item: { type: "ContextCompaction", id: "i1" } })],
  pi: [{ type: "compaction", id: "2003167a", parentId: "81017e04", timestamp: now(), summary: "## Goal\n- The pans.", firstKeptEntryId: "04991ca8", tokensBefore: 32038 }],
};
// Words of a compaction in a message and in what a tool said, which are none.
export const WORDS = {
  "claude-code": [{ parentUuid: "a1", isSidechain: false, type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: JSON.stringify(boundary()) }] }, timestamp: now(), uuid: crypto.randomUUID(), sessionId: "s" }],
  codex: [{ timestamp: now(), ordinal: 5, type: "response_item", payload: { type: "function_call_output", call_id: "x", output: JSON.stringify(DONE.codex) } }],
  pi: [{ type: "message", id: "m9", parentId: "m1", timestamp: now(), message: { role: "toolResult", toolCallId: "x", content: [{ type: "text", text: JSON.stringify(DONE.pi[0]) }] } }],
};

// A Mac with one agent that rests in a conversation of its own, and a phone that shows it as a chat.
export async function made({ app = "claude", times = { each: 60, settles: 200 }, now: clock, ...more } = {}) {
  delete process.env.CLAUDE_CONFIG_DIR;
  const w = await world({ part: false }), { h } = w, old = w.e;
  await old.close();
  fs.rmSync(`${h}/e.sock`, { force: true });
  w.e = await new Agents(`${h}/e.sock`).open();
  w.e.spaces = old.spaces;
  const id = crypto.randomUUID(), conv = `${app}:${id}`, cwd = `${h}/work/acme`, file = { claude: `${h}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/${id}.jsonl`, codex: `${h}/.codex/sessions/2026/12/29/rollout-${id}.jsonl`, pi: `${h}/.pi/agent/sessions/x/${id}.jsonl`, agy: `${h}/agy` }[app];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (...l) => fs.appendFileSync(file, l.map((x) => `${JSON.stringify(x)}\n`).join(""));
  const first = { claude: { parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content: "Hi" }, cwd, sessionId: id, timestamp: now(), uuid: "a1" }, codex: { timestamp: now(), type: "session_meta", payload: { id, cwd } }, pi: { type: "session", version: 3, id, cwd, timestamp: now() }, agy: {} }[app];
  write(first, ...(DONE[app === "claude" ? "claude-code" : app] ?? [])); // it was compacted before, too
  // The stand-ins have the plain terminal's places in their engine; the agent in front is this very process.
  const t = w.e.add({ cwd, argv: ["x"], labels: { "ws.drawer": "acme", "herdr.tab": "tb1" } });
  Object.assign(t, { line: "", turn: 3, app: app === "claude" ? "claude-code" : app, writes: write, pid: process.pid, cols: COLS, rows: 40, paste_gap_ms: 60, foreground: { pid: process.pid, name: app, cwd }, ...more });
  fs.writeFileSync(`${h}/fronts.json`, JSON.stringify([[t.pid, t]]));
  w.e.says(t, "idle");
  fs.mkdirSync(`${h}/.claude/sessions`, { recursive: true });
  if (app === "claude") fs.writeFileSync(`${h}/.claude/sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: id, cwd, startedAt: Date.now() }));
  await w.begin();
  const { reads } = w.m, { holds } = reads, is = { conv, is: "sure", file };
  // What `lsof` and the words on the screen say of a Codex and a Pi isn't tried here: chatlive.js has that.
  if (app !== "claude") {
    holds[`${app}_`] = async () => is;
    reads.chatlive.who = async ({ id: s, made: at }) => { const r = await holds.now(s, at); return { conv: r.conv, sure: r.is === "sure" }; };
  }
  reads.ties.may = (c, look) => (w.held ? false : Boolean(c) || look === undefined);
  Object.assign(w, { t, conv, file, write, is });
  w.moved = 0;
  const { moved } = reads;
  reads.moved = function () { w.moved++; return moved.call(this); };
  new AgentNumbers({ reads, home: h, node: process.execPath, io: { stat: () => null, read: () => { throw new Error("nothing is read here"); }, branch: async () => null } });
  w.compacts = new Compacts({ reads, lives: w.lives, times, ...(clock && { now: clock }), log: (...a) => w.m.logs.push(a.join(" ")) });
  // Who holds what is looked at each second by the worker, which isn't there.
  w.sees = (which = conv) => until(async () => { holds.lookedAt = 0; await holds.look(); return holds.at(t.address)?.conv === which && holds.held().some((x) => x.conv === which && x.file); }, 15000);
  await w.sees();
  // A phone with that chat on its line. ask(more, on, phone): Compact is pressed.
  w.chat = async (phone = ANN) => {
    const l = w.m.line(), { live } = await w.lives.stand(l, phone, { session: t.address, made: t.created_ms });
    return { l, live, phone, mark: async () => live.markOf(await live.asked.look()) };
  };
  w.press = async (c, more = {}) => w.m.ask(c.l, "compact", { session: t.address, made: t.created_ms, conv, n: number(), mark: more.mark ?? await c.mark(), ...more }, c.phone);
  w.says = () => { const e = reads.engine.terminals.get(t.address); return e ? w.compacts.of(e)?.compact?.is ?? null : null; };
  w.record = () => [...reads.sessions.by.values()].flat().find((r) => r.id === t.address);
  const { stop } = w;
  w.stop = async () => { w.compacts.stop(); await stop.call(w); await w.e.close(); }; // world() closes the one it made
  return w;
}
