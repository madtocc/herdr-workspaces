// An agent that a phone started, and the alerts: the real lists, start and alerts over an engine that only plays one. Google
// and the reading of a screen are stand-ins that keep what they're given.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createDecipheriv } from "node:crypto";
import { ANN, BEN, StandIn, home, mac, until, wait } from "./phone-start-world.mjs";
import { Alerts } from "../mods/ws-switcher/phone/alerts.js";
import { Numbers } from "../mods/ws-switcher/phone/acts.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const screen = (name) => fs.readFileSync(new URL(`./phone-start-screens/${name}.txt`, import.meta.url), "utf8");
const TRUST = screen("claude-2-trust"), PI = screen("pi-trust-empty-home"), PI_AFTER = screen("pi-trust-empty-home-after"), OUT = screen("fail-out-claude");
const QUESTION = { id: "q-1", kind: "permission", title: "Bash command", text: "npm test\n\nDo you want to proceed?", cut: false, held: false, submit: false, options: [[1, "Yes"], [2, "No"]].map(([n, label]) => ({ n, label, about: "", picked: n === 1, ticked: null, lasting: false, own: false })) };
function open({ s }, key, phone) {
  const b = Buffer.from(s, "base64url"), d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), b.subarray(1, 13));
  d.setAAD(Buffer.from(`herdr-alert 1 ${phone}`)); d.setAuthTag(b.subarray(-16));
  const p = Buffer.concat([d.update(b.subarray(13, -16)), d.final()]);
  return JSON.parse(p.subarray(2, 2 + p.readUInt16BE(0)));
}
// late: how many ms the alerts' own clock is ahead, for what they only do after a minute.
async function world({ times = {}, ...o } = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h, o), l = m.line(), w = { h, e, m, l, sent: [], read: [], late: 0 };
  const sender = { to: {}, worked: true, ready: () => null, project: async () => ({ project: "made", app: "a", key: "k", sender: "s" }), send: async (_fid, make) => { const it = await make(); if (it) w.sent.push(it); return it ? { ok: true } : { ok: false, why: null, again: null }; } };
  const lives = { asks: async (_p, { session }) => { w.read.push(session); return { mark: 1, s: "asking-1", q: QUESTION }; } };
  const a = w.a = new Alerts({ file: `${m.dir}/alerts.json`, home: h, reads: m.reads, lives, phones: () => m.phones, refuses: () => null, sender, now: () => Date.now() + w.late, log: (...x) => m.logs.push(x.join(" ")), times: { gather: 100, more: 50, asks: 50, slept: 1e9, ...times } });
  a.start(); a.set(true);
  const turnOn = () => m.ask(l, "alerts_here", { fid: "made-up", fresh: true, kinds: { asks: true, specs: true, runs: true, done: true }, off: [], quiet: false, bare: false, may: true, held: false, slowed: null }, BEN);
  const { key } = await until(async () => { const r = await turnOn(); return r.key && r; });
  // As the worker's look does, once a second.
  const beat = setInterval(() => { m.reads.look(); a.look(); }, 100);
  Object.assign(w, {
    bodies: () => w.sent.map((x) => ({ kind: x.kind, ...open(x, key, BEN.id) })),
    rings: () => w.bodies().filter((b) => b.kind === "ring"),
    last: () => w.bodies().at(-1),
    // Every phone leaves: only the alerts are awake then.
    leaves: async () => { l.end(); await until(() => !m.reads.on); await until(() => m.reads.sessions.by.size); await wait(300); },
    agent: (t, name) => { t.foreground = { pid: t.foreground.pid, name, cwd: t.cwd }; e.tell("foreground", t.address, t.foreground); },
  });
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop(), () => a.stop(), () => clearInterval(beat));
  return w;
}
const works = (e, t) => { t.screen = "* Working"; e.says(t, "working"); }, rests = (e, t) => { t.turn++; e.tell("turn", t.address, { turn: t.turn }); e.says(t, "idle"); };
const TRUSTS = { kind: "trust", title: "", text: "Do you trust this folder?", masked: false, cut: false, answers: [], open: true };

describe("alerts of an agent that a phone started", { concurrency: 6 }, () => {
test("one that asks whether to trust its folder rings once, says so without a button, and goes once it's answered", async () => {
  const w = await world(), { e, m, l } = w;
  e.plays = (t) => { t.screen = TRUST; };
  const r = await m.starts1(l, "own reviewer");
  assert.deepEqual([r.is, r.how], ["in", "trust"]);
  await until(() => w.rings().length);
  await wait(500);
  // It says so itself a moment later, which is the same question.
  e.says(e.terminals.get("t1"), "blocked", "Trust this folder?", "permission");
  await wait(500);
  const [ring, ...more] = w.rings(), [x] = ring.list, { q, s, ...says } = x.ask;
  assert.deepEqual([more, ring.n, x.what, x.is, x.place, x.name, x.ring], [[], 1, "agent", "asks", "Acme", "reviewer", true]);
  assert.deepEqual(x.to, { kind: "session", ws: "acme", session: "t1", made: r.made });
  assert.deepEqual(says, TRUSTS);
  assert.ok(q && s);
  assert.deepEqual(w.read, [], "its screen is never read for words");
  works(e, e.terminals.get("t1"));
  await until(() => w.last().n === 0);
  assert.deepEqual([w.last().kind, w.last().list, w.rings().length], ["state", [], 1]);
});

test("the first question behind it is another alert, also when its words can't be read", async () => {
  const w = await world(), { e, m, l } = w;
  e.plays = (t) => { t.screen = TRUST; };
  await m.starts1(l, "own reviewer");
  await until(() => w.rings().length);
  const [trust] = w.rings()[0].list, t = e.terminals.get("t1");
  w.a.lives.asks = async () => { throw new Error("not read"); };
  e.says(t, "blocked", "Claude needs your permission", "permission");
  await until(() => w.rings().length === 2);
  const [x, ...more] = w.last().list;
  assert.deepEqual([more, x.ask], [[], undefined]);
  assert.notEqual(x.k, trust.k); // else the phone keeps the words it had
});

for (const [who, asks, answered] of [
  ["Claude Code, which reports it", (e, t) => e.says(t, "blocked", "Trust this folder?", "permission"), (e, t) => works(e, t)],
  ["Codex, which only leaves a record", (e, t) => { t.records = { "startup/trust": { state: "blocked" } }; e.tell("status", t.address, { status: null, records: t.records, status_ms: Date.now() }); }, (e, t) => { t.records = {}; e.tell("status", t.address, { status: null, records: {}, status_ms: null }); }],
  ["Pi, where only its screen tells", (_e, t) => { t.screen = PI; }, (_e, t) => { t.screen = PI_AFTER; }],
]) test(`the same with every phone gone: ${who}`, async () => {
  const w = await world(), { e, m, l } = w, name = who.split(/[ ,]/)[0].toLowerCase();
  e.plays = (t) => { t.foreground = { pid: t.foreground.pid, name, cwd: t.cwd }; };
  assert.equal((await m.starts1(l, "own reviewer")).is, "in");
  await until(() => !m.start.runs.size);
  const t = e.terminals.get("t1");
  t.created_ms = Date.now() - 20000; // start.js is done with it
  e.tell("restarted", t.address, t);
  await w.leaves();
  assert.equal(w.sent.length, 0);
  asks(e, t);
  await until(() => w.rings().length, 8000);
  const { q: _q, s: _s, ...says } = w.last().list[0].ask;
  assert.deepEqual([w.last().n, says], [1, TRUSTS]);
  await wait(600);
  assert.equal(w.sent.length, 1);
  answered(e, t);
  await until(() => w.last().n === 0, 8000);
  assert.equal(w.rings().length, 1);
});

test("Antigravity's moment without a sign-in rings nowhere, and one that stays does, with every phone gone", async () => {
  const w = await world(), { e, m, l } = w;
  e.plays = (t) => { t.foreground = { pid: t.foreground.pid, name: "agy", cwd: t.cwd }; };
  await m.starts1(l, "own reviewer");
  await until(() => !m.start.runs.size);
  await w.leaves();
  const t = e.terminals.get("t1"), says = (state, msg, kind) => { t.status = { state, app: "antigravity", msg, kind }; t.status_ms = Date.now(); e.tell("status", t.address, { status: t.status, status_ms: t.status_ms }); };
  says("blocked", "Sign in required", "auth");
  await wait(700);
  says("idle", "", null);
  await wait(2500);
  assert.equal(w.sent.length, 0);
  says("blocked", "Sign in required", "auth");
  await until(() => w.rings().length, 5000);
  assert.equal(w.last().list[0].is, "asks");
});

// Made just now, by the engine's clock. Else a stand-in's are from long ago, so nothing waits for their first ten seconds.
const young = (e) => { e.n = Date.now() - 1766480000000; };
test("one that ends within its first ten seconds leaves no alert and never rang, whatever it asked", async () => {
  const w = await world(), { e, m, l } = w;
  young(e);
  m.start.times = { ...m.start.times, looks: 6000 };
  for (const s of [OUT, TRUST]) { // signed out it looks like a question at first
    e.plays = (t) => { t.screen = s; };
    const r = await m.starts1(l, "own reviewer");
    await wait(600);
    if (s === TRUST) { assert.equal(r.how, "trust"); e.ends(e.terminals.get(r.session), 1, "it broke"); }
    await until(() => !e.terminals.size, 6000);
  }
  await wait(500);
  assert.deepEqual(w.sent, []);
});

test("one that asks and stays rings when its first ten seconds are over, by itself, and one that ends later goes", async () => {
  const w = await world(), { e, m, l } = w;
  young(e);
  e.plays = (t) => { t.screen = TRUST; };
  const r = await m.starts1(l, "own reviewer");
  await wait(800);
  assert.equal(w.sent.length, 0);
  w.late = 9000 - (Date.now() - r.made);
  await wait(400);
  assert.equal(w.sent.length, 0);
  w.late = 10000;
  await until(() => w.rings().length);
  const t = e.terminals.get(r.session);
  t.state = "finished";
  e.tell("finished", t.address);
  await until(() => w.last().n === 0);
  assert.deepEqual([w.rings().length, w.last().list, w.last().also], [1, [], []]);
});

test("one that only begins is nothing that's done, and one that finished rings a minute later, once", async () => {
  const w = await world(), { e, m, l } = w;
  const r = await m.starts1(l, "own reviewer");
  assert.equal(r.how, "begins");
  await until(() => !m.start.runs.size);
  await w.leaves();
  w.late = 5 * 60000;
  w.a.changed();
  await wait(500);
  assert.equal(w.sent.length, 0);
  const t = e.terminals.get("t1");
  works(e, t);
  await wait(200);
  rests(e, t);
  t.status_ms = Date.now();
  w.late = 0;
  await wait(500);
  assert.equal(w.sent.length, 0, "not before its minute is over");
  w.late = 61000;
  await until(() => w.rings().length);
  await wait(500);
  const [x] = w.last().list;
  assert.deepEqual([w.rings().length, x.kind, x.is, x.name, x.to.session], [1, "done", "done", "reviewer", "t1"]);
});

test("in a workspace that's switched off for phones it rings nowhere, and what stood there goes", async () => {
  const w = await world(), { h, e, m, l } = w;
  e.plays = (t) => { t.screen = TRUST; };
  await m.starts1(l, "own reviewer");
  await until(() => w.rings().length);
  fs.writeFileSync(`${h}/off.json`, JSON.stringify(["acme"]));
  await until(() => w.last().n === 0, 8000);
  const n = w.sent.length;
  e.says(e.terminals.get("t1"), "blocked", "Claude needs your permission", "permission");
  await wait(800);
  assert.equal(w.sent.length, n);
  assert.ok(!w.read.length);
});

test("an answer and a start may have the same number: each has its own list", async () => {
  const w = await world(), { m, l, e } = w, numbers = new Numbers(Date.now), r = await m.starts1(l, "own reviewer");
  let typed = 0;
  const said = () => numbers.take(ANN.id, r.n, async () => { typed++; return { is: "in", why: null }; });
  assert.deepEqual([await said(), await said()].map((x) => x.is), ["in", "in"]);
  assert.deepEqual([typed, e.runs.length], [1, 1]);
  assert.equal((await m.ask(l, "start_did", { act: r.n })).is, "in");
  // One that only an answer had never started anything.
  const other = "00000000000000aa";
  await numbers.take(ANN.id, other, async () => ({ is: "in", why: null }));
  assert.equal((await m.ask(l, "start_did", { act: other })).is, "never");
  assert.equal((await numbers.ask(ANN.id, other)).is, "in");
});
});

test("beside what phones used before, only a start, a run button and the question for the shell's folders are asked of the engine", () => {
  const dir = new URL("../mods/ws-switcher/phone/", import.meta.url), calls = new Map();
  for (const n of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) for (const [, c] of fs.readFileSync(new URL(n, dir), "utf8").matchAll(/\bcall\(\s*["'`]((?:terminal|machine|events|doc|space|window)\.[a-z_]+)["'`]/g)) calls.set(c, [...(calls.get(c) ?? []), n]);
  const by = (c) => [...new Set(calls.get(c))].sort();
  assert.deepEqual([...calls.keys()].sort(), ["doc.get", "events.subscribe", "machine.exec", "terminal.attach", "terminal.get", "terminal.kill", "terminal.label", "terminal.list", "terminal.read", "terminal.rm", "terminal.run"]);
  assert.deepEqual([by("machine.exec"), by("terminal.run")], [["shellenv.js"], ["buttonrun.js", "start.js", "trial.js"]]);
});
