// A phone's start, answer, Stop and Check now, which whoever runs the checks takes: the background runner's or a window's
// AlwaysStore over the same files as the Mac's part for phones. What runs the agents is a stand-in: no agent, no engine.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { world, row, until, number, now } from "./phone-tasks-world.mjs";
import * as F from "../mods/ws-switcher/alwaysfacts.js";

const { AlwaysStore } = await import("./phone-takers-store.mjs");
const sh = (cmd, args, o = {}) => new Promise((r) => execFile(cmd, args, { timeout: 20000, ...o }, (e, stdout, stderr) => r({ code: e ? e.code || 1 : 0, stdout, stderr })));
const read = async (f) => fs.readFileSync(f, "utf8");
const write = async (f, text, was) => {
  if (was !== undefined && (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null) !== (was ?? null)) throw new Error("it changed meanwhile");
  const tmp = `${f}.${number()}`;
  fs.writeFileSync(tmp, text); fs.renameSync(tmp, f);
};

// Whoever runs the checks. work: { check, launch, answer, end } of the stand-in.
function taker(w, work = {}, by = { pid: process.pid }, features = () => true) {
  const did = [], shared = { "workspaces.defs": ["acme", "blog", "docs"].map((id) => ({ id, name: id, root: `${w.h}/work/${id}`, folders: [] })) };
  const s = new AlwaysStore({ list: async (d) => fs.readdirSync(d), by: () => by, featureOn: features, home: () => w.h, exec: sh, readTextFile: read, writeTextFile: write, watchFolder: () => new Promise(() => {}), shared: (k) => shared[k], setShared() {}, notify() {}, openFile() {},
    work: () => ({ check: async () => ({ space: "sp1", tab: "tb1" }), launch: async (_a, r) => { did.push(["launch", r.id, r.run.by]); return { terminal: "t9" }; }, answer: async (r, _q, text) => { did.push(["answer", r.id, text]); return { state: "done" }; }, end: async (_a, r) => { did.push(["end", r.id]); }, ...work }) });
  const t = setInterval(() => { s.phoneAt = 0; s.phoneLook(); }, 15);
  return { did, s, end: () => clearInterval(t) };
}
const asks = (more = {}) => row("t-1", { state: "needs", why: "ask", run: { n: 1, id: "t-1#1", terminal: "t9", tab: "tb1", started: now - 1e5, ws: "acme" }, ...more });
const QUESTION = { question: { text: "Left or right?", menu: false } };
const inFolder = (w, ws = "docs", id = "helper") => { try { return fs.readdirSync(`${w.on}/${ws}/${id}/.phone-in`); } catch { return []; } };
async function on(opts, fn) { const w = await world(opts), its = []; w.runner(true); try { await fn(w, (...x) => { const t = taker(w, ...x); its.push(t); return t; }); } finally { for (const t of its) t.end(); await w.close(); } }

test("an answer goes to the agent once, also when it's sent again, and its words are nowhere in Settings", () => on({ rows: [asks()], bodies: { "t-1": QUESTION } }, async (w, take) => {
  const t = take(), m = w.start(), act = number(), a = { do: "answer", act, text: "The left one", question: "Left or right?" };
  const r = await m.do(a);
  assert.deepEqual([r.is, r.task.state], ["in", "working"]);
  assert.equal((await m.do(a)).is, "in");
  assert.deepEqual(t.did, [["answer", "t-1", "The left one"]]);
  assert.deepEqual(inFolder(w), []);
  assert.ok(!fs.readFileSync(`${m.dir}/sets.jsonl`, "utf8").includes("left one"));
}));
test("an answer to another question, to one that went on, to a menu, and one that couldn't be delivered", () => on({ rows: [asks()], bodies: { "t-1": QUESTION } }, async (w, take) => {
  const t = take({ answer: async () => ({ state: "failed", word: "ended", why: "Its tab was closed, so there's no one to answer" }) }), m = w.start();
  const old = await m.do({ do: "answer", text: "x", question: "Up or down?" });
  assert.deepEqual([old.is, old.why, old.now.question.text], ["no", "asks", "Left or right?"]);
  const not = await m.do({ do: "answer", text: "The left one", question: "Left or right?" });
  assert.deepEqual([not.is, not.why, not.now.question.draft], ["no", "ended", "The left one"]);
  w.save([asks({ state: "working", why: null })]);
  assert.equal((await m.do({ do: "answer", text: "x", question: "Left or right?" })).why, "on");
  const r = asks(); w.save([r]); w.body(r, { question: { text: "Pick", menu: true } });
  assert.equal((await m.do({ do: "answer", text: "x", question: "Pick" })).why, "menu");
  assert.deepEqual(t.did, []);
}));
test("Stop ends its agent; one the board started is stopped on the Mac", () => on({ rows: [asks({ state: "working", why: null })] }, async (w, take) => {
  const t = take(), m = w.start(), r = await m.do({ do: "stop" });
  assert.deepEqual([r.is, r.task.state, r.task.why, t.did], ["in", "needs", "stopped", [["end", "t-1"]]]);
  w.save([asks({ state: "working", why: null, run: { ...asks().run, handed: true } })]);
  assert.equal((await m.do({ do: "stop" })).why, "board");
}));
test("Check now is taken and leaves the Mac's own file; with Automations off it isn't", () => on({}, async (w, take) => {
  const t = take({}, undefined, () => false), m = w.start();
  assert.deepEqual([(await m.always({ do: "check" })).why, fs.existsSync(`${w.on}/acme/watcher/.check-now`)], ["off", false]);
  t.end(); take();
  assert.equal((await m.always({ do: "check" })).is, "in");
  assert.ok(fs.existsSync(`${w.on}/acme/watcher/.check-now`));
}));
test("nobody there: no file. Nobody takes it: silent, and whoever wakes later does nothing", () => on({ rows: [asks({ state: "working", why: null })] }, async (w, take) => {
  w.times = { taken: 150 };
  w.runner(false);
  const m = w.start(), act = number();
  assert.deepEqual([(await m.do({ do: "stop" })).why, inFolder(w)], ["nobody", []]);
  w.runner(true);
  assert.equal((await m.do({ do: "stop", act })).why, "silent");
  const t = take();
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual([t.did, w.task("t-1").state], [[], "working"]);
}));

// A start as the part for phones hands it over: its page is another file's.
const start = (w, over = {}) => { const id = { phone: "p0000000001", act: number() }, at = Date.now(), dir = `${w.on}/docs/helper/.phone-in`; fs.mkdirSync(dir, { recursive: true });
  const f = `${dir}/${id.phone}-${id.act}`; fs.writeFileSync(`${f}.tmp`, JSON.stringify({ v: 1, ...id, at, until: at + 60000, last: at + 180000, do: "task-start", agent: { ws: "docs", id: "helper", gen: "g1" }, task: "t-1", rev: 3, asked: { workspace: "acme", project: null, branch: false, preset: "p", mark: "m", text: "Do it", uses: null }, ...over })); fs.renameSync(`${f}.tmp`, `${f}.ask`);
  return { by: `${id.phone}-${id.act}`, said: async () => { let s; await until(() => { try { s = JSON.parse(fs.readFileSync(`${f}.said`, "utf8")); } catch { s = null; } return s && s.is !== "running"; }); return s; } }; };

test("the runner and a window at the same moment, two hundred times: one start, by the press it names", () => on({}, async (w, take) => {
  const a = take(), b = take({}, { window: "w1" });
  for (let i = 0; i < 200; i++) {
    w.runner(true);
    const r = row("t-1"); w.save([r]); w.body(r);
    const s = start(w);
    assert.equal((await s.said()).is, "in");
    assert.deepEqual([w.task("t-1").state, w.task("t-1").run.by], ["working", s.by]);
    assert.equal(a.did.length + b.did.length, i + 1);
  }
}));
test("asked too long ago, at the daily limit, or another task by now: no agent, and the task stays as it is", () => on({}, async (w, take) => {
  const t = take();
  assert.equal((await start(w, { last: Date.now() - 1 }).said()).why, "silent");
  assert.equal((await start(w, { rev: 2 }).said()).why, "changed");
  assert.equal((await start(w, { agent: { ws: "docs", id: "helper", gen: "g0" } }).said()).why, "gone");
  const helper = F.parseAgentsFile(fs.readFileSync(`${w.on}/docs/agents.json`, "utf8")).agents[0];
  fs.writeFileSync(`${w.on}/docs/helper/state.json`, F.serializeState({ ...F.stateFor({ ...helper, ws: "docs" }), turns: { day: F.dayKey(Date.now()), used: helper.dailyTurns ?? F.DAILY_TURNS } }));
  assert.equal((await start(w).said()).why, "limit");
  assert.deepEqual([t.did, w.task("t-1").state, w.task("t-1").rev], [[], "suggested", 3]);
}));
test("switched off for phones while an answer or a Stop waits: neither reaches its agent", () => Promise.all([[asks(), { do: "answer", text: "The left one", question: "Left or right?" }], [asks({ state: "working", why: null }), { do: "stop" }]].map(([r, a]) => on({ rows: [r], bodies: { "t-1": QUESTION } }, async (w, take) => {
  const go = w.start().do(a);
  await until(() => inFolder(w).some((f) => f.endsWith(".ask")));
  fs.writeFileSync(`${w.h}/.herdr/phone/options.json`, JSON.stringify({ off: ["acme"] }));
  const t = take(), said = await go;
  assert.deepEqual([said.is, said.why, t.did, w.task("t-1").state], ["no", "not_there", [], r.state]);
}))));
