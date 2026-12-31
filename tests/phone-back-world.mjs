// What the tests of phone/back.js stand on: the engine that only plays one, with streams, so that what's typed is really typed; an agent
// with an empty line for messages, as Claude Code draws it; a card; and the Mac's part with Lives and Backs, as worker.js puts them together.
import fs from "node:fs";
import path from "node:path";
import { ANN, StandIn, TIMES as STARTS, frame, home, mac, number, sha, until } from "./phone-start-world.mjs";
import { Backs } from "../mods/ws-switcher/phone/back.js";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { CardStarts } from "../mods/ws-switcher/phone/cardstarts.js";
import { GoesOn } from "../mods/ws-switcher/phone/goeson.js";
import { Front } from "../mods/ws-switcher/phone/front.js";
import { Lives } from "../mods/ws-switcher/phone/live.js";
import { triesOf } from "../mods/ws-switcher/phone/steps.js";
import { trySum } from "../mods/ws-switcher/phone/boardrows.js";

export const CARD = "ACM-12", PIC = "0123456789abcdef", TIMES = { rests: 200, look: 60, slow: 120, turn: 5000, again: 100 };
export const HEAD = "---\nid: ACM-12\ntitle: Bills\nstatus: review\n";
export const card = ({ name = CARD, terminal = "t1", tab = "tb1", steps = "- [ ] Pull the list down\n  - Didn't work (2026-12-27): it stays empty\n" } = {}) => `${HEAD.replace(CARD, name)}${terminal ? `terminal: ${terminal}\ntab: ${tab}\n` : ""}---\nBills load again.\n\n## To try\n\n${steps}\n## Notes\n\n- built\n`;

// `ps` as the engine has it: these terminals have no processes of their own. Their numbers are of programs that live.
export const fronts = new Map();
Front.prototype.look = async function () { const t = fronts.get(this.pid); return t ? { group: t.foreground.pid, agent: t.foreground.name === "zsh" ? null : t.inside ?? t.foreground.name, shell: t.foreground.name === "zsh", name: t.foreground.name } : null; };
let pids = 900000;

const COLS = 100, RULE = "─".repeat(COLS);
export class Streams extends StandIn {
  // got: what was sent with Enter; keys: all that was typed. slow: ms until its line has a paste; deaf: Enter does nothing.
  constructor(file) { super(file); Object.assign(this, { got: [], keys: [], streams: 0, slow: 0, deaf: false, folds: true, onEnter: () => {} }); }
  // A paste of more than a few lines is drawn as Claude Code does it: a word for it, with what's typed in front and behind. folds: false: as it is.
  shown(t) { const n = (t.pasted ?? "").split("\n").length; return n > 1 && this.folds ? t.line.replace(t.pasted, () => `[Pasted text #1 +${n - 1} lines]`) : t.line; }
  lines(t) { return this.shown(t).split("\n").flatMap((x) => x.match(/.{1,98}/g) ?? [""]); } // as many as fit into a row behind its sign
  rows(t) { const l = this.lines(t); return ["⏺ Hi", "", RULE, `❯ ${l[0]}`, ...l.slice(1).map((x) => `  ${x}`), RULE, "  ? for shortcuts"]; }
  call(c, m) {
    const { id, method, params = {} } = m, ok = (result) => c.send({ jsonrpc: "2.0", id, result }), t = this.terminals.get(params.terminal);
    if (method === "events.subscribe" && c.framed) { this.calls.push([method, params.terminal ?? null]); (c.on ??= new Map()).set(++this.streams, { of: params.terminal ?? null }); this.hears.add(c); return ok({ channel: this.streams, terminals: this.list() }); }
    if (method === "terminal.attach" && t) {
      this.calls.push([method, t.address]);
      const channel = ++this.streams;
      (c.at ??= new Map()).set(channel, t);
      ok({ channel, terminal: t });
      if (params.observe) { const l = this.lines(t), row = 3 + l.length; c.s.write(frame(channel, 0, Buffer.from(`\x18\x1b[!p\x1b[?2004h\x1b[H${this.rows(t).join("\r\n")}\x1b[${row};${3 + l.at(-1).length}H\x1b[?9001h`))); }
      return;
    }
    if (method === "terminal.read" && t) { this.calls.push([method, t.address]); return ok({ text: t.line === undefined ? t.screen : this.rows(t).join("\n") }); }
    return super.call(c, m);
  }
  typed(c, channel, kind, bytes) {
    const t = c.at?.get(channel);
    if (!t || kind !== 0 || !bytes.length) return;
    const s = String(bytes);
    this.keys.push(s);
    if (s !== "\r") return void setTimeout(() => { t.pasted = s.replace(/^\x1b\[200~|\x1b\[201~$/g, "").replace(/\r/g, "\n"); t.line += t.pasted; }, this.slow); // eslint-disable-line no-control-regex
    if (this.deaf || /(^|\s)@\S*$/.test(t.line)) return;
    this.got.push({ to: t.address, text: t.line });
    t.line = "";
    this.onEnter(t);
  }
  tell(type, terminal, data = {}) {
    for (const c of this.hears) {
      if (!c.framed) { c.send({ jsonrpc: "2.0", method: "event", params: { type, terminal, data } }); continue; }
      for (const [channel, { of }] of c.on) if (of === null || of === terminal) c.s.write(frame(channel, 0, Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type, terminal, data } })}\n`)));
    }
  }
  says(t, state, msg = "", kind = null) { t.status = { state, app: t.app, msg, kind }; t.status_ms = Date.now(); this.tell("status", t.address, { status: t.status, status_ms: t.status_ms }); }
  quits(t) { t.foreground = { ...t.foreground, pid: t.pid, name: "zsh" }; t.status = null; this.tell("foreground", t.address, t.foreground); this.tell("status", t.address, { status: null, status_ms: Date.now() }); }
}

// The Mac's part on a home. w: { unread }: its switches can't be read.
export function part(h, w = {}) {
  try { for (const [pid, t] of JSON.parse(fs.readFileSync(`${h}/fronts.json`, "utf8"))) if (!fronts.has(pid)) fronts.set(pid, t); } catch {}
  const m = mac(h, { times: { ...STARTS, answer: 20000 } }), sock = `${h}/e.sock`, refuses = (id) => m.shut.get(id) ?? null, fits = { look() {}, stop() {}, off() {}, has: () => false, hold: async () => {}, release: async () => {} };
  const { options } = m.reads.gate;
  m.reads.gate.options = () => (w.unread ? { ...options(), off: null } : options());
  const lives = new Lives({ gate: m.reads.gate, socket: () => sock, refuses, typing: () => ({ ok: true }), colorsFile: `${h}/colors.json`, fits, chat: m.reads.chatlive, reports: (s) => m.reads.engine.reports(s), questions: (s) => m.reads.engine.questions(s) });
  const sent = [], did = [], place = `${h}/work/acme`;
  const backs = new Backs({ reads: m.reads, lives, pictures: { sent: (...a) => sent.push(a) }, put: new CardPut({ reads: m.reads, refuses }), folders: async () => ({ places: [{ key: "root", at: place, kind: "root" }] }), socket: () => sock, refuses, file: `${m.dir}/backs.json`, did: (x) => did.push(x), log: (...a) => m.logs.push(a.join(" ")), times: TIMES });
  m.start.adds = (ws, sum) => backs.adds(ws, sum);
  const goesOn = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h }), cards = new CardStarts({ reads: m.reads, starts: m.starts, goesOn, home: h, appHome: `${h}/.config/herdr-app` });
  m.start.locks = { whose: (ws, sum) => backs.whose(ws, sum), take: (ws, name) => cards.lock(ws, name) };
  backs.start();
  return { m, lives, backs, cards, sent, did };
}
export async function world({ part: whole = true } = {}) {
  const h = home(), e = await new Streams(`${h}/e.sock`).open(), file = `${h}/.herdr/phone/backs.json`, cardFile = `${h}/.herdr/workspaces/acme/tasks/${CARD}.md`, pic = `~/.herdr/phone/pictures/${ANN.id}/${PIC}.jpg`;
  console.log("HOME of this test:", h);
  e.spaces = [{ id: "sp1", name: "x", tabs: [{ id: "tb1", name: "", root: { id: "r", type: "block", content: { terminal: "t1" } } }] }];
  fs.mkdirSync(path.dirname(cardFile), { recursive: true });
  fs.mkdirSync(`${h}/.herdr/phone/pictures/${ANN.id}`, { recursive: true });
  fs.writeFileSync(pic.replace("~", h), "a picture");
  const w = {
    h, e, file, cardFile, pic, sha, root: "root", unread: false,
    async begin() { Object.assign(w, part(h, w)); w.l = w.m.line(); await until(() => w.m.reads.engine.state === "running"); },
    card: (o = {}) => fs.writeFileSync(cardFile.replace(CARD, o.name ?? CARD), card(o)),
    text: () => fs.readFileSync(cardFile, "utf8"),
    sum: (name = CARD) => trySum(triesOf(name, fs.readFileSync(cardFile.replace(CARD, name), "utf8"))),
    off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    kept: () => { try { return JSON.parse(fs.readFileSync(file, "utf8")).list; } catch { return []; } },
    async agent({ state = "idle", app = "claude", draft = "", script = false } = {}) {
      const t = e.add({ cwd: `${h}/work/acme`, argv: ["x"], labels: { "ws.drawer": "acme", "herdr.tab": "tb1" } });
      Object.assign(t, { line: draft, app: app === "claude" ? "claude-code" : app, pid: ++pids, cols: COLS, rows: 40, paste_gap_ms: 60, foreground: { pid: process.pid, name: app, cwd: t.cwd } });
      // A script that doesn't exec: the terminal's own process is in front, by the shell's name, with the agent behind it.
      if (script) Object.assign(t, { pid: process.pid, inside: app, foreground: { pid: process.pid, name: "bash", argv: ["bash", `/opt/bin/${app}`], cwd: t.cwd } });
      fronts.set(t.pid, t);
      fs.writeFileSync(`${h}/fronts.json`, JSON.stringify([...fronts])); // for the program that's killed
      e.says(t, state, state === "blocked" ? "May I?" : "", state === "blocked" ? "permission" : null);
      if (w.m) { e.tell("created", t.address, t); await until(() => w.m.reads.engine.terminals.get(t.address)?.pid === t.pid); }
      return t;
    },
    ask: (call, args, phone) => w.m.ask(w.l, call, args, phone),
    send: ({ card: name = CARD, was, act = number() } = {}, phone) => w.call("card_back", { card: name, was: was ?? w.sum(name), act }, phone),
    did1: (act, phone) => w.call("card_back_did", { act }, phone),
    // Each on a line of its own, gone after the answer.
    async call(name, args, phone) { const l = w.m.line(); try { return await w.m.ask(l, name, args, phone); } finally { l.end(); } },
    async stop() { w.backs?.stop(); await w.m?.stop(); await e.close(); fs.rmSync(h, { recursive: true, force: true }); },
  };
  w.card();
  if (whole) await w.begin();
  return w;
}
