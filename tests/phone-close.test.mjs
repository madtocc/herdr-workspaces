// A phone closes a session (phone/close.js): that one, once, and only while it's still as its question showed it.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, BEN, StandIn, home, mac, number, until, wait } from "./phone-start-world.mjs";
import { Closing, facts, still } from "../mods/ws-switcher/phone/close.js";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { Lives } from "../mods/ws-switcher/phone/live.js";
import { Wire } from "../mods/ws-switcher/phone/wire.js";
import { keep } from "../mods/ws-switcher/phone/engine.js";
import { readFront, SHELLS } from "../mods/ws-switcher/phone/front.js";
import { didView } from "../mods/ws-settings/phonelists.js";

// What happens in one world's connection at the two moments that count: the list is here, and the kill is sent.
const hooks = new Map(), { list, call } = Wire.prototype;
Wire.prototype.list = async function () { const r = await list.call(this); hooks.get(this.path)?.listed?.(); return r; };
Wire.prototype.call = function (method, ...a) { if (method === "terminal.kill") hooks.get(this.path)?.kill?.(); return call.call(this, method, ...a); };

// kills: how it takes a kill: "ok", "deaf" (it answers, and the program stays), "never" (no answer, nothing ends), "silent" (nothing is
// answered any more), "cut" (it ends, and the connection breaks), "lost" (the connection breaks, nothing ends), "dies" (the engine goes with it).
class Engine extends StandIn {
  kills1 = "ok";
  call(c, m) {
    const how = this.kills1, t = this.terminals.get(m.params?.terminal);
    if (this.mute && c.framed) return;
    if (m.method !== "terminal.kill" || how === "ok" || !t) return super.call(c, m);
    this.calls.push([m.method, t.address]);
    if (how === "deaf") return c.send({ jsonrpc: "2.0", id: m.id, result: t });
    if (how === "silent") this.mute = true;
    if (how === "cut") this.kills(t);
    if (how === "cut" || how === "lost") c.s.destroy();
    if (how === "dies") this.close();
  }
  get killed() { return this.calls.filter(([m]) => m === "terminal.kill").map(([, t]) => t); }
}

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const TIMES = { turn: 5000, still: 500, each: 20, more: 200 };
async function world({ times = {}, ...o } = {}) {
  const h = home(), e = await new Engine(`${h}/e.sock`).open(), m = mac(h, o), l = m.line(), told = [], sock = `${h}/e.sock`;
  const fits = { look() {}, stop() {}, off() {}, has: () => false, release: async () => {} }, refuses = (id) => m.shut.get(id) ?? null;
  const lives = new Lives({ gate: m.reads.gate, socket: () => sock, refuses, typing: () => ({ ok: true }), colorsFile: `${h}/colors.json`, fits, chat: m.reads.chatlive, did: (x) => told.push(x) });
  m.reads.chatlive.lives = lives;
  const closing = new Closing({ reads: m.reads, lives, refuses, socket: () => sock, did: (x) => lives.did(x), front: async (pid) => w.front(pid), now: () => Date.now() + w.ahead, log: (...a) => m.logs.push(a.join(" ")), times: { ...TIMES, ...times } });
  m.start.shut = (id, made) => closing.shut(id, made);
  const w = {
    h, e, m, l, lives, closing, told, ahead: 0, hook: {}, ps: new Map(),
    // What `ps` says of a terminal: as the engine does, unless a test says otherwise.
    looks: 0,
    front(pid) {
      w.looks++;
      if (w.ps.has(pid)) return w.ps.get(pid);
      const f = [...e.terminals.values()].find((t) => t.pid === pid)?.foreground, name = f?.name.replace(/^-/, "");
      return f ? { group: f.pid, agent: null, shell: f.pid === pid && SHELLS.has(name), name } : null;
    },
    // The window's layout: these sit in its panes.
    panes(...all) { e.spaces = [{ id: "sp1", name: "x", tabs: [{ id: "tb1", name: "", root: { id: "r", type: "row", children: all.map((t) => ({ id: t.address, type: "block", content: { terminal: t.address } })) } }] }]; },
    // How a message or an answer of a phone ends, without anything being typed: "in", "unsure" or "not-in".
    async sends(t, is, { call = "message", phone = BEN, n = number(), ...o } = {}) {
      lives.with = lives.talked = async () => ({ is });
      const more = call === "answer" ? { q: "q", option: 1 } : { text: "Then the garden" };
      return m.ask(m.line(), call, { session: t.address, made: t.created_ms, n, mark: 1, ...more, ...o }, phone);
    },
    off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    // A session in a workspace's bottom panel, or in none: an agent that rests, or with { shell } a plain terminal.
    async add({ ws = "acme", shell = false, state = "idle", ...p } = {}) {
      const t = e.add({ cwd: ws ? `${h}/work/${ws}` : h, argv: ["x"], labels: ws ? { "ws.drawer": ws } : {}, ...p });
      if (shell) w.runs(t, "-zsh"); else e.says(t, state);
      await w.heard(t);
      return t;
    },
    runs(t, name) { t.foreground = { ...t.foreground, pid: SHELLS.has(name.replace(/^-/, "")) ? t.pid : 5000 + t.pid, name }; e.tell("foreground", t.address, t.foreground); },
    says: async (t, state, ...a) => { e.says(t, state, ...a); await until(() => m.reads.engine.terminals.get(t.address)?.status?.state === state); },
    heard: (t) => until(() => { const x = m.reads.engine.terminals.get(t.address); return x && (x.status?.state || x.program !== "claude"); }),
    asks: (t, o = {}, phone) => m.ask(w.l, "close_asks", { session: t.address, made: t.created_ms, ...o }, phone),
    close: (t, seen, o = {}, phone, line = w.l) => m.ask(line, "close", { session: t.address, made: t.created_ms, n: number(), seen, ...o }, phone),
    outcome: (n, phone) => m.ask(w.l, "outcome", { n }, phone),
  };
  hooks.set(sock, w.hook);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  await until(() => m.reads.engine.state === "running");
  return w;
}
const GONE = { is: "gone", by: null }, own = (s) => s.split(".")[1];

describe("closing a session from a phone", { concurrency: 6 }, () => {
test("the question says what would end, and Close ends it with its helpers, in one kill", async () => {
  const w = await world(), t = await w.add({ state: "working" }), kid = await w.add({ parent: "t1", dies: true, state: "working" }), far = await w.add({ ws: "shop", parent: kid.address, dies: true });
  await w.says(far, "blocked", "May I?", "permission");
  const stays = await w.add({ parent: "t1" }), under = await w.add({ parent: stays.address, dies: true }), other = await w.add();
  w.panes(t);
  w.off("shop"); // helpers count wherever they stand
  const q = await w.asks(t), { seen, ...said } = q;
  assert.deepEqual(said, { is: "asks", name: "Claude Code", kind: "agent", app: "claude-code", state: "works", ask: null, runs: null, program: null, helpers: { count: 2, working: 1, waiting: 1 }, talk: "unknown", conv: null, coming: false });
  assert.match(seen, /^1\.[0-9a-f]{8}\.agent\.1\.0\.0\.0(\.[0-9a-f]{8}){2}$/);
  assert.deepEqual(w.e.killed, []);
  assert.deepEqual(await w.close(t, seen), { is: "in", name: "Claude Code", app: "claude-code", conv: null });
  assert.deepEqual(w.e.killed, [t.address]);
  assert.deepEqual([t, kid, far, stays, under, other].map((x) => x.state), ["finished", "finished", "finished", "live", "live", "live"]);
  assert.ok(!w.m.reads.sessions.by.get("acme").some((r) => r.id === t.address), "the list has it as gone when the answer comes");
  assert.deepEqual(w.told, [{ phone: ANN.id, name: ANN.name, kind: "close", session: t.address, made: t.created_ms, is: "in", was: { ws: "acme", name: "Claude Code" } }]);
});

test("Stop of an automation's run: the same as closing its session, and Settings says whose run it was; another run's name counts for nothing", async () => {
  const w = await world(), t = await w.add({ state: "working" }), other = await w.add({ state: "working" }), looked = [], dir = `${w.h}/.herdr/runner`;
  w.m.reads.gate.looked = { note: (x) => looked.push([x.what, x.on, x.how, x.ws, x.n]), drop() {} };
  const run = (id, x) => ({ id, ws: "acme", name: "review", at: Date.now(), status: "started", terminal: x.address });
  t.labels["automation.run"] = other.labels["automation.run"] = "review";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/switch`, "on\n");
  fs.writeFileSync(`${dir}/alive`, JSON.stringify({ at: Date.now(), pid: 1 }));
  fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ runs: [run("1-aaaaa", t), run("2-bbbbb", other)], automations: {}, prs: {} }));
  const { autoruns } = w.m.reads, own = autoruns.own(run("1-aaaaa", t)), { seen } = await w.asks(t); // by then it's known whose folder that is
  assert.equal(own?.id, t.address);
  assert.deepEqual(autoruns.over(run("1-aaaaa", t), null), { stop: { session: t.address, made: t.created_ms }, cancel: false, ends: null });
  const n = number();
  assert.equal((await w.close(t, seen, { run: "1-aaaaa", n })).is, "in");
  assert.deepEqual([looked, w.told.at(-1).run], [[["auto", "review", "stop", "acme", n]], "1-aaaaa"]);
  assert.equal(autoruns.over(run("1-aaaaa", t), null).stop, null);
  assert.equal((await w.close(other, (await w.asks(other)).seen, { run: "1-aaaaa" })).is, "in");
  assert.deepEqual([looked.length, w.told.at(-1).run], [1, undefined]);
});

test("a plain terminal: at its prompt, with a program, and with one nobody can read", async () => {
  const w = await world(), t = await w.add({ shell: true }), at = await w.asks(t);
  assert.deepEqual([at.kind, at.app, at.state, at.program, at.talk, at.seen.split(".")[3]], ["terminal", null, null, null, null, "0"]);
  w.runs(t, "node");
  const runs = await w.asks(t);
  assert.deepEqual([runs.program, runs.seen.split(".")[3]], ["node", "1"]);
  const r = await w.close(t, at.seen);
  assert.deepEqual([r.is, r.now.program, r.now.seen, w.e.killed], ["changed", "node", runs.seen, []]);
  w.runs(t, "");
  assert.equal((await w.close(t, at.seen)).is, "changed", "something runs there, whatever it is");
  w.runs(t, "zsh");
  assert.equal((await w.close(t, runs.seen)).is, "in", "its program ended meanwhile");
});

test("what came to rest closes, and what's more than the question said doesn't", async () => {
  const w = await world(), t = await w.add({ state: "working" }), works = (await w.asks(t)).seen;
  await w.says(t, "blocked", "May I?", "permission");
  const asks = await w.close(t, works);
  assert.deepEqual([asks.is, asks.now.state, asks.now.ask], ["changed", "asks", "permission"], "it works -> it waits for an answer");
  await w.says(t, "idle");
  const idle = (await w.asks(t)).seen;
  await w.says(t, "working");
  assert.equal((await w.close(t, idle)).is, "changed", "it rests -> it works");
  assert.equal((await w.close(t, asks.now.seen)).is, "changed", "it waited -> it works");
  // One helper gone and another one come: as many as before.
  const a = await w.add({ parent: t.address, dies: true }), one = (await w.asks(t)).seen;
  w.e.kills(a);
  const b = await w.add({ parent: t.address, dies: true }), two = await w.close(t, one);
  assert.deepEqual([two.is, two.now.helpers.count], ["changed", 1]);
  await w.says(t, "idle");
  t.status = null;
  w.runs(t, "zsh");
  w.e.tell("status", t.address, { status: null, status_ms: Date.now() });
  await until(async () => (await w.asks(t)).kind === "terminal");
  assert.equal((await w.close(t, two.now.seen)).is, "changed", "an agent -> a shell");
  for (const seen of [undefined, null, 7, "", "1", "2" + idle.slice(1), `${idle} `, `${idle}\n`, [idle]]) assert.equal((await w.close(t, seen)).is, "changed");
  assert.deepEqual(w.e.killed, []);
  const now = (await w.asks(t)).seen;
  w.e.kills(b);
  assert.equal((await w.close(t, now)).is, "in", "a helper less");
});

test("working -> done still closes", async () => {
  const w = await world(), t = await w.add({ state: "working" }), { seen } = await w.asks(t);
  await w.says(t, "idle");
  assert.equal((await w.close(t, seen)).is, "in");
});

test("the word of one session closes no other one", async () => {
  const w = await world(), a = await w.add(), b = await w.add(), { seen } = await w.asks(a), r = await w.close(b, seen);
  assert.deepEqual([r.is, own(r.now.seen) !== own(seen), w.e.killed], ["changed", true, []]);
});

test("the same number does it once: twice at once, on a new line, and by outcome", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), n = number(), l2 = w.m.line();
  const all = await Promise.all([w.close(t, seen, { n }), w.close(t, seen, { n }), w.close(t, seen, { n }, ANN, l2), w.outcome(n)]);
  for (const r of all) assert.deepEqual(r, { is: "in", name: "Claude Code", app: "claude-code", conv: null });
  assert.deepEqual([w.e.killed, w.told.length], [[t.address], 1]);
  assert.deepEqual(await w.outcome(n), all[0]);
});

test("two phones at once: one closed it, the other hears that a phone did", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), l2 = w.m.line();
  const all = await Promise.all([w.close(t, seen), w.close(t, seen, {}, BEN, l2)]);
  assert.deepEqual(all.map((r) => r.is), ["in", "gone"]);
  assert.equal(all[1].by, "phone");
  assert.deepEqual(w.e.killed, [t.address]);
  assert.deepEqual(await w.asks(t), { is: "gone", by: "phone" });
  assert.deepEqual(await w.asks(t, { ws: "shop" }), GONE);
  w.ahead = 3600001;
  assert.deepEqual(await w.asks(t), GONE, "an hour later");
});

test("one that ended by itself, and one that never was", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  w.e.kills(t);
  assert.deepEqual([await w.close(t, seen), await w.asks(t)], [GONE, GONE]);
  assert.deepEqual(await w.asks({ address: "t99", created_ms: 1 }), GONE);
  assert.deepEqual([w.e.killed, w.told], [[], []]);
});

test("asked for by outcome before it came, it can't happen any more", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), n = number();
  assert.equal((await w.outcome(n)).is, "never");
  assert.deepEqual(await w.close(t, seen, { n }), { is: "no", why: "busy" });
  assert.deepEqual(w.e.killed, []);
});

test("another one at that address isn't it", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), made = t.created_ms;
  t.created_ms += 5;
  w.e.tell("created", t.address, t);
  await until(() => w.m.reads.engine.terminals.get(t.address).made === t.created_ms);
  assert.deepEqual(await w.close({ address: t.address, created_ms: made }, seen), GONE);
  // The lists may still have the one from before, when a new engine gave its address again.
  w.m.reads.engine.terminals.get(t.address).made = made;
  assert.deepEqual(await w.close({ address: t.address, created_ms: made }, seen), GONE);
  assert.deepEqual(w.e.killed, []);
});

test("one of another workspace, of one that's off and of none is as gone as one that never was", async () => {
  const w = await world(), shop = await w.add({ ws: "shop" }), none = await w.add({ ws: null }), seen = (await w.asks(shop, { ws: "shop" })).seen;
  assert.deepEqual([await w.asks(shop), await w.close(shop, seen), await w.asks(none), await w.close(none, seen)], [GONE, GONE, GONE, GONE]);
  w.off("shop");
  assert.deepEqual([await w.asks(shop), await w.close(shop, seen)], [GONE, GONE]);
  assert.deepEqual([await w.asks(shop, { ws: "shop" }), await w.close(shop, seen, { ws: "shop" }), await w.close(shop, seen, { ws: "nope" })], Array(3).fill({ error: "not_there" }));
  assert.deepEqual(w.e.killed, []);
});

test("switched off between the question and Close, and just before the last look", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  w.off("acme");
  assert.deepEqual(await w.close(t, seen), { error: "not_there" });
  w.off();
  w.hook.listed = () => w.off("acme");
  const n = number();
  assert.deepEqual(await w.close(t, seen, { n }), { error: "not_there" });
  assert.deepEqual(await w.outcome(n), GONE);
  w.hook.listed = null;
  w.off();
  assert.deepEqual(await w.close(t, seen, { n }), { error: "not_there" }, "the same number says the same");
  assert.deepEqual(w.e.killed, []);
});

test("nothing gets in between the last look and the kill", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  let off = false, then = null;
  w.hook.listed = () => { process.nextTick(() => queueMicrotask(() => setImmediate(() => { off = true; w.off("acme"); }))); };
  w.hook.kill = () => { then = off; };
  await w.close(t, seen);
  assert.deepEqual([then, w.e.killed], [false, [t.address]]);
});

test("a phone that's shut out meanwhile closes nothing", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  w.hook.listed = () => w.m.shut.set(ANN.id, "removed");
  assert.deepEqual(await w.close(t, seen), { is: "no", why: "engine" });
  assert.deepEqual(w.e.killed, []);
});

test("what was already going in goes first, and is seen", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), args = { session: t.address, made: t.created_ms };
  let done;
  w.lives.place(`${t.address} ${t.created_ms}`, args, () => new Promise((r) => { done = r; }));
  const r = w.close(t, seen);
  await wait(100);
  assert.deepEqual(w.e.killed, []);
  await w.says(t, "working"); // the message went in
  done();
  assert.deepEqual([(await r).is, w.e.killed], ["changed", []]);
});

test("one that has to wait too long is busy, and never runs later", async () => {
  const w = await world({ times: { turn: 200 } }), t = await w.add(), { seen } = await w.asks(t), n = number();
  let done;
  w.lives.place(`${t.address} ${t.created_ms}`, {}, () => new Promise((r) => { done = r; }));
  assert.deepEqual(await w.close(t, seen, { n }), { is: "no", why: "busy" });
  done();
  await wait(100);
  assert.deepEqual([w.e.killed, await w.outcome(n)], [[], { is: "no", why: "busy" }]);
  assert.equal((await w.close(t, seen)).is, "in", "the next tap does it");
});

test("a program that stays, and a kill that's never answered", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  w.e.kills1 = "deaf";
  assert.deepEqual(await w.close(t, seen), { is: "still" });
  w.e.kills1 = "never";
  assert.deepEqual(await w.close(t, seen), { is: "still" });
  assert.deepEqual([w.told, w.e.killed.length, w.closing.closing.size], [[], 2, 0]);
  w.e.kills(t);
  assert.deepEqual(await w.asks(t), GONE, "no phone closed that one");
});

test("the engine says nothing any more", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), n = number();
  w.e.kills1 = "silent";
  assert.deepEqual(await w.close(t, seen, { n }), { is: "unsure" });
  assert.deepEqual([await w.outcome(n), w.told.map((x) => x.is), w.e.killed.length], [{ is: "unsure" }, ["unsure"], 1]);
});

test("the connection breaks: another one tells how it ended", async () => {
  for (const [how, is] of [["cut", "in"], ["lost", "still"], ["dies", "unsure"]]) {
    const w = await world(), t = await w.add(), { seen } = await w.asks(t);
    w.e.kills1 = how;
    assert.equal((await w.close(t, seen)).is, is, how);
    assert.deepEqual(w.e.killed, [t.address], `${how}: never a second kill`);
  }
});

test("without an engine nothing is closed", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  await w.e.close();
  assert.deepEqual([await w.asks(t), await w.close(t, seen)], [{ is: "no", why: "engine" }, { is: "no", why: "engine" }]);
});

test("with the lists' own connection away nobody says that it has ended", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), { engine } = w.m.reads;
  Object.assign(engine, { state: "not-running", terminals: new Map() });
  assert.deepEqual([await w.asks(t), await w.close(t, seen), w.e.killed], [{ is: "no", why: "engine" }, { is: "no", why: "engine" }, []]);
});

test("its conversation: in History, none yet, or nobody can tell", async () => {
  const w = await world(), { sessions, chats, history } = w.m.reads, t = await w.add(), conv = "claude:10000000-0000-4000-8000-000000000001";
  let holds = { conv, is: "sure" }, there = true;
  sessions.holding = () => holds;
  chats.find = async (a) => (there && a.conv === conv ? { c: { conv } } : null);
  const says = async () => { const r = await w.asks(t); return [r.talk, r.conv]; };
  assert.deepEqual(await says(), ["stays", conv]);
  there = false;
  assert.deepEqual(await says(), ["unknown", null]);
  there = true;
  history.on = () => false;
  assert.deepEqual(await says(), ["unknown", null]);
  delete history.on;
  holds = { conv: null, is: "none" };
  assert.deepEqual(await says(), ["none", null]);
  holds = { conv, is: "sure" };
  assert.equal((await w.close(t, (await w.asks(t)).seen)).conv, conv);
});

test("while folders are being read it's looked at again, three times at most", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t), { gate } = w.m.reads, at = gate.sessionAt;
  let left = 9;
  gate.sessionAt = (...a) => (left-- > 0 ? undefined : at(...a));
  assert.deepEqual([await w.close(t, seen), await w.asks(t), w.e.killed], [{ is: "no", why: "busy" }, { error: "busy" }, []]);
  left = 2;
  assert.equal((await w.close(t, seen)).is, "in");
});

test("one that ended just before the kill: no phone closed it", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  w.hook.kill = () => { w.e.kills(t); w.e.terminals.delete(t.address); };
  assert.deepEqual([await w.close(t, seen), w.told], [GONE, []]);
  assert.deepEqual(await w.asks(t), GONE);
});

test("a message on its way: until its conversation has it, whichever phone sent it, also one that waits to go in", async () => {
  const w = await world(), { chatlive } = w.m.reads, id = "10000000-0000-4000-8000-000000000001", file = `${w.h}/.claude/projects/-work-acme/${id}.jsonl`, at = Date.now();
  const line = (n, text) => fs.appendFileSync(file, `${JSON.stringify({ type: "user", uuid: `20000000-0000-4000-8000-00000000000${n}`, sessionId: id, cwd: `${w.h}/work/acme`, timestamp: new Date(at + n).toISOString(), origin: { kind: "human" }, message: { role: "user", content: text } })}\n`);
  fs.mkdirSync(`${w.h}/.claude/projects/-work-acme`, { recursive: true });
  line(1, "Paint the kitchen");
  const t = await w.add(), s = { id: t.address, made: t.created_ms, conv: `claude:${id}` };
  fs.mkdirSync(`${w.h}/.claude/sessions`, { recursive: true });
  fs.writeFileSync(`${w.h}/.claude/sessions/${t.foreground.pid}.json`, JSON.stringify({ pid: t.foreground.pid, sessionId: id, startedAt: t.created_ms + 10, cwd: t.cwd }));
  await until(async () => { w.m.reads.holds.again(); return (await w.asks(t)).conv === s.conv; }, 15000);
  const coming = async (x = t) => (await w.asks(x)).coming;
  assert.equal(await coming(), false);
  chatlive.went(BEN, s, { n: number(), text: "Then the garden", at: Date.now() });
  assert.equal(await coming(), true, "nobody reads that conversation, and it doesn't have it");
  assert.equal(await coming(await w.add()), false, "that's another session");
  line(2, "Then the garden");
  await until(async () => !(await coming()));
  // One that still waits in the queue.
  let done;
  w.lives.place(`${t.address} ${t.created_ms}`, {}, () => new Promise((r) => { done = r; }));
  const sent = w.m.ask(w.m.line(), "message", { session: t.address, made: t.created_ms, n: number(), mark: 1, text: "x" }, BEN);
  assert.equal(await coming(), true);
  done();
  assert.equal((await sent).is, "not-in");
  assert.equal(await coming(), false, "it didn't go in");
});

test("what isn't a session or a number of ours", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  for (const o of [{ session: 7 }, { session: "" }, { made: null }, { made: "x" }, { n: "x" }, { n: undefined }]) assert.deepEqual(await w.close(t, seen, o), { error: "failed" });
  assert.deepEqual(w.e.killed, []);
});

test("one that a phone started and closed within its first seconds isn't a start that failed", async () => {
  const w = await world({ times: {} }), { m, l } = w, a = await m.asks(l, "own reviewer", { task: "x" });
  const r = await m.ask(l, "start", a), t = w.e.terminals.get(r.session);
  assert.equal(r.is, "in");
  await wait(200);
  assert.equal((await w.close(t, (await w.asks(t)).seen)).is, "in");
  await until(() => !m.start.runs.size);
  await wait(50);
  assert.deepEqual([...m.events(l), await m.ask(l, "start_did", { act: a.n })].filter((x) => x.is !== "in"), []);
  assert.equal((await m.ask(l, "start_did", { act: a.n })).session, null);
});

test("Settings, Phone says it with the name from before the end", async () => {
  const { h, m } = await world(), did = new Did({ file: `${h}/did.json`, homes: m.reads.homes });
  const x = { phone: ANN.id, name: ANN.name, kind: "close", session: "t1", made: 1, was: { ws: "acme", name: "Fix the login" } };
  for (const is of ["still", "gone", "in"]) did.session({ ...x, is });
  did.stop();
  assert.deepEqual(did.list.map(({ at, ...e }) => e), [{ what: "closed", phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: "Fix the login", s: "t1 1" }]);
  assert.equal(didView(did.list, { now: Date.now() }).days[0].rows[0].what, "Closed Fix the login");
});

test("a script, a subshell and what the engine hasn't seen yet run in a plain terminal", async () => {
  const w = await world(), t = await w.add({ shell: true }), at = (await w.asks(t)).seen, is = async () => { const r = await w.close(t, at); return [r.is, r.now?.program]; };
  // In front, and not the terminal's own shell: ./deploy.sh, bash -c, (…).
  t.foreground = { ...t.foreground, pid: 7000, name: "sh" };
  w.e.tell("foreground", t.address, t.foreground);
  assert.deepEqual(await is(), ["changed", "sh"]);
  w.runs(t, "-zsh");
  // Typed just now: the engine looks only twice a second.
  w.ps.set(t.pid, { group: 7001, agent: null, shell: false, name: "sleep" });
  assert.deepEqual(await is(), ["changed", "sleep"]);
  // The terminal's own program is a shell with a script.
  w.ps.set(t.pid, { group: t.pid, agent: null, shell: false, name: "zsh" });
  assert.deepEqual(await is(), ["changed", "zsh"]);
  assert.deepEqual(w.e.killed, []);
  w.ps.clear();
  // And started right after ps looked: then the engine's word counts.
  t.foreground = { ...t.foreground, pid: 7002, name: "sh" };
  w.e.tell("foreground", t.address, t.foreground);
  w.ps.set(t.pid, { group: t.pid, agent: null, shell: true, name: "zsh" });
  assert.equal((await is())[0], "changed");
  w.runs(t, "-zsh");
  assert.equal((await w.close(t, at)).is, "in");
});

test("a loop that starts one program after another: the first Close closes it", async () => {
  const w = await world(), t = await w.add({ shell: true }), runs = (pid, name) => { t.foreground = { ...t.foreground, pid, name }; w.e.tell("foreground", t.address, t.foreground); }, at = await w.asks(t);
  assert.deepEqual([at.runs, at.program], [false, null]);
  runs(7000, "make");
  const r = await w.close(t, at.seen);
  assert.deepEqual([r.is, r.now.runs, r.now.program, w.e.killed], ["changed", true, "make", []], "it was at its prompt");
  runs(7001, "sleep");
  assert.equal((await w.close(t, r.now.seen)).is, "in", "the question said that what runs in it stops");
});

test("something ran at the question: at its prompt now, or nobody can tell now, it closes too", async () => {
  for (const now of ["prompt", "unknown"]) {
    const w = await world(), t = await w.add({ shell: true });
    w.runs(t, "make");
    const { seen } = await w.asks(t);
    w.runs(t, "-zsh");
    if (now === "unknown") w.ps.set(t.pid, null);
    assert.equal((await w.close(t, seen)).is, "in", now);
  }
});

test("when nobody can tell what runs: asked again once, and what's known to run then is something else", async () => {
  const w = await world(), t = await w.add({ shell: true }), at = await w.asks(t);
  w.ps.set(t.pid, null);
  const r = await w.close(t, at.seen);
  assert.deepEqual([r.is, r.now.runs, r.now.program], ["changed", null, null]);
  // Something began since, and the engine knows it, though ps still can't look.
  t.foreground = { ...t.foreground, pid: 7000, name: "sleep" };
  w.e.tell("foreground", t.address, t.foreground);
  const s = await w.close(t, r.now.seen);
  assert.deepEqual([s.is, s.now.runs, s.now.program], ["changed", true, "sleep"]);
  assert.deepEqual(w.e.killed, []);
  assert.equal((await w.close(t, s.now.seen)).is, "in");
});

test("when nobody could tell and still can't, the second Close goes through", async () => {
  const w = await world(), t = await w.add({ shell: true }), at = await w.asks(t);
  t.foreground = null;
  w.e.tell("foreground", t.address, {});
  w.ps.set(t.pid, null);
  const r = await w.close(t, at.seen);
  assert.deepEqual([r.is, r.now.runs, w.e.killed], ["changed", null, []]);
  assert.equal((await w.close(t, r.now.seen)).is, "in", "the person was told so");
});

test("one that isn't in that workspace, or whose workspace is off, is looked at no closer than one that never was", async () => {
  const w = await world(), t = await w.add({ ws: "shop", shell: true }), { seen } = await w.asks(t, { ws: "shop" });
  w.looks = 0;
  w.off("shop");
  assert.deepEqual([await w.asks(t), await w.close(t, seen)], [GONE, GONE]);
  w.off();
  assert.deepEqual([await w.asks(t), await w.close(t, seen)], [GONE, GONE]);
  assert.equal(w.looks, 0);
});

test("what's in front, by ps: its name and whether it's a shell at its prompt", () => {
  const at = (...rows) => { const { group, shell, name } = readFront(rows.join("\n"), 10); return [group, shell, name]; };
  assert.deepEqual(at("   10    10    10 -zsh"), [10, true, "zsh"]);
  assert.deepEqual(at("   10    10    10 /bin/sh -c sleep 600; echo done", "   11    10    10 sleep 600"), [10, false, "sh"]);
  assert.deepEqual(at("   10    10    10 sh ./deploy.sh"), [10, false, "sh"]);
  for (const c of ["zsh -o NO_RCS -i", "bash --rcfile /tmp/rc", "/bin/bash --init-file /tmp/rc -i", "zsh -fo NO_RCS"]) assert.equal(at(`   10    10    10 ${c}`)[1], true, c);
  for (const c of ["zsh -o NO_RCS x.sh", "bash --rcfile /tmp/rc x.sh", "sh -eo pipefail x.sh", "zsh -O x.sh", "sh -ec x", "bash --posix x.sh"]) assert.equal(at(`   10    10    10 ${c}`)[1], false, c);
  assert.deepEqual(at("   10    10    12 -zsh", "   12    12    12 /bin/sleep 600"), [12, false, "sleep"]);
});

test("a message or an answer that went in after the question: from a page, a chat or an alert", async () => {
  const w = await world(), t = await w.add();
  const after = async (is, o) => { const { seen } = await w.asks(t); assert.equal((await w.sends(t, is, o)).is, is); return (await w.close(t, seen)).is; };
  assert.equal(await after("in"), "changed");
  assert.equal(await after("unsure"), "changed");
  assert.equal(await after("in", { conv: null }), "changed");
  assert.equal(await after("in", { call: "answer", from: "alert" }), "changed");
  assert.deepEqual(w.e.killed, []);
  // The same one once more types nothing.
  const n = number();
  await w.sends(t, "in", { n });
  assert.equal(await after("in", { n }), "in");
  const b = await w.add(), { seen } = await w.asks(b);
  await w.sends(b, "not-in");
  assert.equal((await w.close(b, seen)).is, "in", "one that didn't go in counts for nothing");
});

test("one that's typed, and nobody knows yet whether it went in", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  let end;
  w.lives.with = (_phone, a) => { w.lives.places.get(a)(); return new Promise((r) => { end = r; }); }; // the next in the queue may go
  const sent = w.m.ask(w.m.line(), "message", { session: t.address, made: t.created_ms, n: number(), mark: 1, text: "x" }, BEN), r = await w.close(t, seen);
  assert.deepEqual([r.is, r.now.coming, w.e.killed], ["changed", true, []]);
  end({ is: "in" });
  await sent;
});

test("one that waited at the question and went in after it was in the question", async () => {
  const w = await world(), t = await w.add();
  let done;
  w.lives.place(`${t.address} ${t.created_ms}`, {}, () => new Promise((r) => { done = r; }));
  const first = w.sends(t, "not-in"), q = await w.asks(t);
  assert.equal(q.coming, true);
  const second = w.sends(t, "in"), r = w.close(t, q.seen);
  await wait(50);
  done();
  await first;
  await second;
  assert.equal((await r).is, "changed", "the first one didn't go in, and another one did");
  const again = await w.asks(t);
  assert.equal((await w.close(t, again.seen)).is, "in");
});

test("coming: from the terminal's page, until the agent reports something or 30 seconds are over", async () => {
  const w = await world(), t = await w.add(), coming = async () => (await w.asks(t)).coming;
  await w.sends(t, "in");
  assert.equal(await coming(), true);
  await w.says(t, "working");
  await until(async () => !(await coming()));
  await w.sends(t, "unsure", { conv: null });
  assert.equal(await coming(), true, "out of a chat, and nobody knows whether it went in");
  w.ahead = 30001;
  assert.equal(await coming(), false);
  await w.sends(t, "not-in");
  assert.equal(await coming(), false);
});

test("a whole turn since the question: at rest then, it isn't closed; at work then, it is", async () => {
  const w = await world(), t = await w.add(), { seen } = await w.asks(t);
  t.turn = 1;
  assert.equal((await w.close(t, seen)).is, "changed");
  await w.says(t, "working");
  const works = (await w.asks(t)).seen;
  t.turn = 2;
  await w.says(t, "idle");
  assert.equal((await w.close(t, works)).is, "in");
});

test("without a pane the helpers are those that the window ends, each by its own kill", async () => {
  const w = await world(), t = await w.add(), stays = await w.add({ parent: t.address, labels: {} }), under = await w.add({ parent: stays.address, labels: {} });
  const paned = await w.add({ parent: t.address, labels: {} }), below = await w.add({ parent: paned.address, labels: {} }), space = await w.add({ parent: t.address, labels: { "herdr.space": "sp9" } });
  const dies = await w.add({ parent: t.address, dies: true, labels: { "herdr.space": "sp9" } }), other = await w.add();
  w.panes(paned);
  const q = await w.asks(t);
  assert.equal(q.helpers.count, 3);
  const late = await w.add({ parent: under.address, labels: {} }), r = await w.close(t, q.seen);
  assert.deepEqual([r.is, r.now.helpers.count, "kills" in r.now, w.e.killed], ["changed", 4, false, []]);
  assert.equal((await w.close(t, r.now.seen)).is, "in");
  await until(() => late.state === "finished");
  assert.deepEqual(w.e.killed.sort(), [t, stays, under, late].map((x) => x.address).sort());
  assert.deepEqual([dies, paned, below, space, other].map((x) => x.state), ["finished", "live", "live", "live", "live"]);
});

test("with a pane, in one that's coming, in the panel as a plain terminal, or when nobody can tell: only what the engine ends", async () => {
  for (const how of ["pane", "coming", "plain", "unknown"]) {
    const w = await world(), t = await w.add({ shell: how === "plain" }), stays = await w.add({ parent: t.address, labels: {} });
    if (how === "pane") w.panes(t);
    if (how === "coming") { t.labels = { "ws.phone": `acme/${ANN.id}/${number()}`, "herdr.space": "sp9" }; }
    if (how === "unknown") w.e.spaces = 7;
    const kept = keep(t), panes = how === "unknown" ? null : new Set(how === "pane" ? [t.address] : []), f = facts(kept, [kept, keep(stays)], { panes });
    assert.deepEqual([f.helpers.count, f.kills], [0, []], how);
    if (how === "coming") continue;
    assert.equal((await w.close(t, (await w.asks(t)).seen)).is, "in", how);
    assert.deepEqual([w.e.killed, stays.state], [[t.address], "live"], how);
  }
});

test("a word from before the Mac's part began anew says nothing", () => {
  const t = keep({ address: "t1", state: "live", created_ms: 1, status: { state: "done", app: "codex" }, turn: 0 }), was = facts(t, [t], { salt: "a" }).seen;
  assert.deepEqual([still(was, facts(t, [t], { salt: "a" })), still(was, facts(t, [t], { salt: "b" }))], [true, false]);
});

test("a loop among the parents ends", () => {
  const one = (address, parent) => keep({ address, parent, state: "live", created_ms: 1, die_with_parent: true, status: { state: "working", app: "codex" }, turn: 0 });
  const all = [one("t1", "t3"), one("t2", "t1"), one("t3", "t2"), one("t4", "t4")], f = facts(all[0], all);
  assert.deepEqual([f.helpers.count, still(f.seen, f)], [2, true]);
});
});
