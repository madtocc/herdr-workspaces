// The alert for what an always-on agent or the assistant marks as needing the person: the Mac's real files, checks, fence and
// alerts over a made-up home. Google, a model and what a source reads are stand-ins.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import * as W from "./phone-tasks-world.mjs";
import { Alerts } from "../mods/ws-switcher/phone/alerts.js";
import { body } from "../mods/ws-switcher/phone/alertseal.js";
import * as F from "../mods/ws-switcher/alwaysfacts.js";
import * as A from "../mods/ws-switcher/assistfacts.js";
import { NOTIF_FILE } from "../mods/ws-switcher/notif.js";
import { mark, plan, sent, tidy, joined } from "../mods/ws-switcher/phone/alertfacts.js";
import { ringsFor } from "../mods/ws-switcher/alwaysphone.js";
import "./phone-takers-store.mjs"; // the runner's stand-in for "herdr"
const { AlwaysRunner } = await import("../mods/ws-switcher/alwaysrun.js"), { Assistant } = await import("../mods/ws-switcher/assistant.js");

const { until, wait, BEN, HOUR, row, finding } = W;
const FOUR = { asks: true, specs: true, runs: true, done: true }, FIVE = { ...FOUR, agents: true };
const HERE = { fid: "made-up", fresh: true, kinds: FIVE, off: [], quiet: false, bare: false, may: true, held: false, slowed: null };
function open({ s }, key) {
  const b = Buffer.from(s, "base64url"), d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), b.subarray(1, 13));
  d.setAAD(Buffer.from(`herdr-alert 1 ${BEN.id}`)); d.setAuthTag(b.subarray(-16));
  const p = Buffer.concat([d.update(b.subarray(13, -16)), d.final()]);
  return JSON.parse(p.subarray(2, 2 + p.readUInt16BE(0)));
}
const asks = (id, more = {}) => row(id, { state: "needs", why: "ask", run: { terminal: null, n: 1, turn: 1 }, ...more });
const elsewhen = () => (new Date().getHours() < 12 ? { from: "14:00", to: "15:00", days: "every" } : { from: "01:00", to: "02:00", days: "every" });
const ALWAYS = { from: "00:00", to: "23:59", days: "every" };

// sends: whether Google takes it, or what happens right before a message is made.
async function world(o = {}, { here = HERE } = {}) {
  const w = await W.world({ rows: [], findings: [], ...o }), sent = [], lanes = [];
  // Its terminals are in a space of Acme's.
  w.engine.spaces = [{ id: "s-acme", name: "acme", folder: `${w.h}/work/acme`, tabs: [] }];
  fs.mkdirSync(`${w.h}/.config/herdr-app`, { recursive: true });
  put(`${w.h}/.config/herdr-app/shared.json`, JSON.stringify({ "workspaces.assigned": { "s-acme": "acme" } }));
  w.before = null; w.question = "q-1"; // what a terminal asks
  w.late = 0; // how many ms the alerts' own clock is ahead: an agent counts as done after a minute
  const sender = { to: {}, worked: true, ready: () => null, project: async () => ({ project: "made", app: "a", key: "k", sender: "s" }), send: async (_fid, make) => { await w.before?.(); const it = await make(); if (it) sent.push(it); return it ? { ok: true } : { ok: false, why: null, again: null }; } };
  let m, a, beat;
  const start = () => {
    m = w.start();
    a = new Alerts({ file: `${m.dir}/alerts.json`, home: w.h, reads: m.reads, lives: { asks: async () => ({ mark: 1, s: `s-${w.question}`, q: { id: w.question, kind: "permission", title: "Bash command", text: "npm test\n\nDo you want to proceed?", cut: false, held: false, submit: false, options: [1, 2].map((n) => ({ n, label: n === 1 ? "Yes" : "No", about: "", picked: n === 1, ticked: null, lasting: false, own: false })) } }) }, phones: () => m.phones, refuses: () => null, sender, always: m.tasks.from, now: () => Date.now() + w.late, log: (...x) => m.logs.push(x.join(" ")), times: { gather: 60, more: 20, asks: 20, slept: 1e9, again: 100 } });
    a.start(); a.set(true);
    beat = setInterval(() => { m.reads.look(); if (!w.blind) a.look(); }, 40);
  };
  const stop = async () => { clearInterval(beat); await a.stop(); await m.end(); };
  start();
  const turn = (more = {}) => m.ask("alerts_here", { ...here, ...more }, BEN);
  let key;
  try { key = await until(async () => (await turn()).key); } catch (e) { await stop(); await w.close(); throw e; } // else its timers keep the program
  const bodies = () => sent.map((x) => ({ kind: x.kind, ...open(x, key) }));
  Object.assign(w, {
    turn, bodies, rings: () => bodies().filter((b) => b.kind === "ring"), last: () => bodies().at(-1), key: (k) => { key = k; },
    ask: (call, args) => m.ask(call, args, BEN), file: () => JSON.parse(fs.readFileSync(`${m.dir}/alerts.json`, "utf8")), logs: () => m.logs,
    stands: (n) => until(() => (w.last()?.list ?? []).filter((x) => x.kind === "agents").length === n, 5000),
    again: async () => { await stop(); start(); await until(() => a.items.length || a.marked, 5000); await wait(400); },
    // The Mac's report and its agent, as it saves them: whole, by a move.
    report1: (fn) => put(w.files.state, F.serializeState(fn(w.report()))), agents1: (file, fn) => { const f = F.parseAgentsFile(fs.readFileSync(file, "utf8")); put(file, F.serializeAgentsFile({ ...f, agents: f.agents.map(fn) })); },
    finds: (...l) => w.report1((st) => ({ ...st, findings: { ...st.findings, ...Object.fromEntries(l.map((f) => [f.id, f])) } })),
    end: async () => { await stop(); await w.close(); },
  });
  return w;
}
const put = (f, text) => { fs.writeFileSync(`${f}.new`, text); fs.renameSync(`${f}.new`, f); };
const on = (name, fn, o, how) => test(name, async () => { const w = await world(o, how); try { await fn(w); } finally { await w.end(); } });

describe("alerts of always-on agents", { concurrency: 4, skip: process.platform === "win32" }, () => {
on("what stands when they're turned on doesn't ring; a new one does, once, also after a new start; it goes when it's dealt with", async (w) => {
  await wait(300);
  assert.equal(w.rings().length, 0);
  const t0 = Date.now();
  w.finds(finding("f-new", { title: "The build of Shop fails" }));
  await until(() => w.rings().length, 5000);
  assert.ok(Date.now() - t0 < 3000);
  const x = w.rings()[0].list.find((e) => e.ring);
  assert.deepEqual([x.kind, x.what, x.is, x.name, x.place, x.title, x.to], ["agents", "finding", "needs", "Watcher", "Acme", "The build of Shop fails", { kind: "finding", ws: "acme", agent: "watcher", id: "f-new" }]);
  w.finds(finding("f-new", { title: "The build of Shop still fails", updated: Date.now() }));
  await wait(400);
  await w.again();
  assert.equal(w.rings().length, 1, "neither an update of it nor a new start rings");
  w.report1((st) => F.handleFinding(st, "f-new").state);
  await w.stands(1); // what stood at first
  assert.equal(w.rings().length, 1);
  const kept = fs.readFileSync(`${w.h}/.herdr/phone/alerts.json`, "utf8");
  for (const word of ["f-new", "f-old", "Watcher", "acme", "Shop"]) assert.ok(!kept.includes(word), word);
}, { findings: [finding("f-old")] });

on("a snooze takes it away, and once it's over it rings again; another question of the same agent rings", async (w) => {
  w.finds(finding("f-1"));
  await until(() => w.rings().length === 1, 5000);
  w.finds({ ...w.report().findings["f-1"], snoozed: { until: new Date(Date.now() + 2500).toISOString(), at: Date.now() } });
  await w.stands(0);
  await until(() => w.rings().length === 2, 5000);
  w.save([asks("t-1")]);
  await until(() => w.rings().length === 3, 5000);
  const x = w.rings()[2].list.find((e) => e.what === "task");
  assert.deepEqual([x.name, x.place, x.to], ["Helper", "Docs", { kind: "task", id: "t-1" }], "the place is where the agent is kept");
  w.save([asks("t-1", { rev: 4, updated: Date.now(), state: "working", why: null })]);
  await w.stands(1);
  w.save([asks("t-1", { rev: 5, updated: Date.now(), run: { terminal: null, n: 1, turn: 2 } })]);
  await until(() => w.rings().length === 4, 5000);
  w.save([row("t-1", { rev: 6, state: "done", from: "needs/ask", run: { terminal: null, n: 1, turn: 2 } })]);
  await w.stands(1);
  await wait(300);
  assert.equal(w.rings().length, 4);
});

on("outside the agent's hours it waits; one that rang before they ended stays", async (w) => {
  const hours = (h) => w.agents1(w.files.agents, (a) => ({ ...a, watches: a.watches.map((x) => ({ ...x, hours: h })) }));
  w.finds(finding("f-1"));
  await until(() => w.rings().length === 1, 5000);
  hours(elsewhen());
  await wait(300);
  w.finds(finding("f-2"));
  await wait(600);
  assert.deepEqual([w.rings().length, w.last().list.map((x) => x.to.id)], [1, ["f-1"]]);
  assert.deepEqual((await w.ask("alerts", { since: 0 })).stands.list.map((x) => x.to.id), ["f-1"]);
  hours(ALWAYS);
  await until(() => w.rings().length === 2, 5000);
  assert.deepEqual(w.rings()[1].list.map((x) => x.to.id).sort(), ["f-1", "f-2"]);
});

on("a paused agent and one in trial ring for nothing", async (w) => {
  w.agents1(w.files.agents, (a) => ({ ...a, paused: true }));
  w.finds(finding("f-1"));
  await wait(400);
  w.agents1(w.files.agents, (a) => ({ ...a, paused: false, mode: "trial" }));
  await wait(400);
  assert.equal(w.rings().length, 0);
});

// --- switched off between planning and sealing ---

on("a task of a workspace that's switched off right before it's sealed never leaves, nor a finding from a folder of one", async (w) => {
  w.before = async () => { w.off("blog"); await wait(20); };
  w.save([asks("t-1", { ws: "blog", title: "Fix the footer" })]);
  w.finds(finding("f-1", { source: "site", title: "The site is down" }));
  await wait(900);
  assert.deepEqual(w.bodies().flatMap((b) => b.list), []);
  w.before = null;
  w.save([asks("t-1", { ws: "blog", title: "Fix the footer" }), asks("t-2")]);
  await until(() => w.rings().length === 1, 5000);
  assert.deepEqual([w.rings()[0].n, w.rings()[0].list.map((x) => x.to.id)], [1, ["t-2"]], "it isn't counted either");
});

on("the workspace of the agent switched off: nothing rings, and what stood goes", async (w) => {
  w.save([asks("t-1")]);
  await until(() => w.rings().length === 1, 5000);
  w.off("docs");
  await w.stands(0);
  w.save([asks("t-1"), asks("t-2")]);
  await wait(500);
  assert.equal(w.rings().length, 1);
});

// --- a question of a task's agent is one thing with what its terminal asks ---

// The task's agent in a terminal of Acme, which asks: q(turn) as the assistant writes it down a moment later.
const asker = (w) => { const t = w.engine.add({ cwd: `${w.h}/work/acme`, argv: ["claude"], labels: { "herdr.space": "s-acme", "ws.task": "docs/helper/t-1" } }); return { t, says: (s) => w.engine.says(t, s, s === "blocked" ? "Run the tests?" : "", s === "blocked" ? "permission" : null), q: (turn, more) => w.save([asks("t-1", { rev: 3 + turn, updated: Date.now(), run: { terminal: t.address, n: 1, turn }, ...more })]) }; };
const kindsOf = (b) => b.list.map((x) => x.kind).sort();

on("with both kinds on a question rings once, as the one that can be answered, and both go when it's answered; the next one rings once", async (w) => {
  const a = asker(w);
  a.says("blocked"); a.q(1);
  await until(() => w.rings().length === 1, 8000);
  await wait(700);
  assert.deepEqual([w.rings().length, w.rings()[0].n, kindsOf(w.last()), w.last().n], [1, 1, ["asks"], 1]);
  assert.equal(w.last().list[0].ask.answers.length, 2, "it can be answered");
  assert.deepEqual((await w.ask("alerts", { since: 0 })).stands.list.map((x) => x.kind), ["asks"], "the app hears of one, too");
  await w.again();
  assert.equal(w.rings().length, 1, "nor after a new start");
  a.says("working"); // answered: the task's file still says that it asks
  await until(() => w.last().list.length === 0, 5000);
  await wait(500);
  assert.equal(w.rings().length, 1);
  w.question = "q-2"; a.says("blocked"); a.t.turn = 2; w.engine.tell("turn", a.t.address, { turn: 2 });
  await until(() => w.rings().length === 2, 8000);
  a.q(2);
  await wait(700);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [2, ["asks"]]);
}, {}, { here: { ...HERE, kinds: { ...FIVE, done: false } } });

on("with the agents' questions off it rings as the assistant's, once, and goes when it's answered in the terminal", async (w) => {
  const a = asker(w);
  a.says("blocked"); a.q(1);
  await until(() => w.rings().length === 1, 8000);
  assert.deepEqual(kindsOf(w.last()), ["agents"]);
  a.says("working");
  await until(() => w.last().list.length === 0, 5000);
  a.says("blocked"); a.q(2);
  await until(() => w.rings().length === 2, 8000);
  assert.deepEqual(kindsOf(w.last()), ["agents"]);
}, {}, { here: { ...HERE, kinds: { ...FIVE, asks: false, done: false } } });

on("where the terminal's isn't there the assistant's rings; one closed in the Mac's bell after it rang doesn't make the other ring", async (w) => {
  w.save([asks("t-1", { run: { terminal: "t99", n: 1, turn: 1 } })]);
  await until(() => w.rings().length === 1, 5000);
  assert.deepEqual(kindsOf(w.last()), ["agents"]);
  w.save([]);
  await w.stands(0);
  const a = asker(w);
  a.says("blocked"); a.q(5);
  await until(() => w.rings().length === 2, 8000);
  assert.deepEqual(kindsOf(w.last()), ["asks"]);
  await wait(300);
  fs.mkdirSync(`${w.h}/${NOTIF_FILE}`.replace(/\/[^/]+$/, ""), { recursive: true });
  put(`${w.h}/${NOTIF_FILE}`, JSON.stringify({ read: {}, events: [], dismissed: { [`agent:${a.t.address}:null:blocked`]: Date.now() + 1000 } }));
  await until(() => kindsOf(w.last()).join() === "agents", 5000);
  await wait(300);
  assert.equal(w.rings().length, 2, "it stands, and doesn't ring");
}, {}, { here: { ...HERE, kinds: { ...FIVE, done: false } } });

test("the agent's own that's found only after the task's rang doesn't ring as well, but its next question does", () => {
  const phone = { fid: "f", key: "k", may: true, kinds: FIVE }, now = 1e12, task = { key: "task a", kind: "agents", what: "task", is: "needs", ws: "docs", since: now, sign: "s1", with: ["agent t1 5"] }, own = { key: "agent t1 5", kind: "asks", what: "agent", is: "asks", ws: "acme", since: now - 3000, turn: 1, sign: "q1" };
  const step = (p, marks, items, at) => { const m = mark(marks, items, at), q = joined(tidy(p, m.marks), m.items, m.marks), l = plan(q, m.items, { now: at, away: false }); return { p: sent(q, l, at), marks: m.marks, send: l.send, kinds: l.list.map((x) => x.kind) }; };
  let r = step(phone, {}, [task], now);
  assert.deepEqual([r.send, r.kinds], ["ring", ["agents"]]);
  r = step(r.p, r.marks, [task, own], now + 1000);
  assert.deepEqual([r.send, r.kinds], ["state", ["asks"]]);
  r = step(r.p, r.marks, [task, { ...own, since: now + 60000, turn: 2, sign: "q2" }], now + 61000);
  assert.deepEqual([r.send, r.kinds], ["ring", ["asks"]]);
  assert.equal(step(phone, {}, [task, { ...own, since: now + 9000 }], now + 9000).send, "ring");
});

// --- a task's result is one thing with its agent's being done ---

// The task's agent in a terminal of Acme: at work, then at rest with one more turn, as the engine says it. says(): what the task's row is then.
const worker = (w, labels = { "ws.task": "docs/helper/t-1" }) => {
  const t = w.engine.add({ cwd: `${w.h}/work/acme`, argv: ["claude"], labels: { "herdr.space": "s-acme", ...labels } });
  let rev = 3;
  return {
    t, works: () => w.engine.says(t, "working"), rests: () => { t.turn++; w.engine.tell("turn", t.address, { turn: t.turn }); w.engine.says(t, "idle"); },
    says: (state, why, turn = 1, more = {}) => w.save([row("t-1", { rev: ++rev, updated: Date.now(), state, why, run: { terminal: t.address, n: 1, turn }, ...more })]),
    looked: () => { t.labels = { ...t.labels, "herdr.seen": String(t.turn) }; w.engine.tell("labels", t.address, { labels: t.labels }); },
  };
};
const minute = async (w) => { w.late += 61000; await wait(700); };
const NOASK = { here: { ...HERE, kinds: { ...FIVE, asks: false } } };

on("a task's result rings once, also a minute later and after a new start; its agent's being done stands silently once the task is dealt with, and a later turn rings", async (w) => {
  const a = worker(w);
  a.works(); await wait(150); a.rests(); await wait(50); a.says("needs", "result");
  await until(() => w.rings().length === 1, 5000);
  assert.deepEqual(kindsOf(w.last()), ["agents"]);
  await minute(w);
  await w.again();
  assert.deepEqual([w.rings().length, kindsOf(w.last()), w.last().n], [1, ["agents"], 1]);
  assert.deepEqual((await w.ask("alerts", { since: 0 })).stands.list.map((x) => x.kind), ["agents"], "the app hears of one, too");
  a.says("done", null, 1, { from: "needs/result" });
  await until(() => kindsOf(w.last()).join() === "done", 5000);
  await wait(300);
  assert.equal(w.rings().length, 1, "nobody looked at its terminal, but that's no news");
  a.looked();
  await until(() => w.last().list.length === 0, 5000);
  a.works(); await wait(150); a.rests();
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [2, ["done"]]);
}, {}, NOASK);

on("a result that's dealt with within the minute doesn't ring again as done; one of a card that was in Review before its agent stopped neither", async (w) => {
  const a = worker(w);
  a.works(); await wait(150); a.rests(); await wait(50); a.says("needs", "result");
  await until(() => w.rings().length === 1, 5000);
  a.says("away", null, 1, { from: "needs/result" });
  await until(() => w.last().list.length === 0, 5000);
  await minute(w);
  assert.equal(w.rings().length, 1);
  a.works(); await wait(150); a.says("needs", "review", 2);
  await until(() => w.rings().length === 2, 5000);
  await wait(200); a.rests();
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [2, ["agents"]]);
  assert.deepEqual(kindsOf((await w.ask("alerts", { since: 0 })).stands), ["agents"]);
  a.works(); await wait(150); a.rests(); // told more in its terminal: the task says nothing of that
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [3, ["agents", "done"]]);
}, {}, NOASK);

on("a result found because its agent stopped, and dealt with before the files are looked at again, goes away, too", async (w) => {
  const a = worker(w);
  a.works(); await wait(150);
  w.blind = true; // no look at the files in between: only the engine tells
  a.says("needs", "result"); a.rests();
  await until(() => w.rings().length === 1, 5000);
  a.says("away", null, 1, { from: "needs/result" });
  w.blind = false;
  await until(() => w.last().list.length === 0, 5000);
  assert.equal(w.rings().length, 1);
}, {}, NOASK);

on("one that rang as done, before the task said its result, doesn't ring as the task; a session of no task rings as ever", async (w) => {
  const a = worker(w);
  a.works(); await wait(150); a.says("working", null); a.rests();
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [1, ["done"]]);
  a.says("needs", "result");
  await until(() => kindsOf(w.last()).join() === "agents", 5000);
  await wait(300);
  assert.equal(w.rings().length, 1);
  const b = worker(w, {});
  b.works(); await wait(150); b.rests();
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [2, ["agents", "done"]]);
}, {}, NOASK);

for (const [name, kinds] of [["with the assistant's kind off", { ...FIVE, agents: false }], ["on an app from before", FOUR]]) on(`${name} the agent rings as done, a minute later, once`, async (w) => {
  const a = worker(w);
  a.works(); await wait(150); a.rests(); await wait(50); a.says("needs", "result");
  await wait(500);
  assert.equal(w.rings().length, 0);
  await minute(w);
  assert.deepEqual([w.rings().length, kindsOf(w.last())], [1, ["done"]]);
}, {}, { here: { ...HERE, kinds } });

// --- an app from before ---

on("an app with four kinds never gets it, and is told nothing it can't show", async (w) => {
  w.finds(finding("f-1")); w.save([asks("t-1")]);
  await wait(600);
  const r = await w.ask("alerts", { since: 0 });
  assert.deepEqual([w.bodies().length, r.stands.list, r.stands.n, r.mine.kinds, r.all], [0, [], 0, FOUR, ["asks", "specs", "runs", "done", "agents"]]);
  // The app learned it meanwhile: turned on there, what waits counts as seen, and the next one rings.
  await w.turn({ fresh: false, kinds: FIVE });
  await w.stands(2);
  assert.equal(w.rings().length, 0);
  w.finds(finding("f-2"));
  await until(() => w.rings().length === 1, 5000);
}, {}, { here: { ...HERE, kinds: FOUR } });

on("four kinds after five were stored: nothing is refused, and the fifth stays as it was", async (w) => {
  assert.equal((await w.turn({ fresh: false, kinds: { ...FOUR, runs: false } })).is, "on");
  assert.deepEqual((await w.ask("alerts", { since: 0 })).mine.kinds, { ...FIVE, runs: false });
  w.key((await w.turn({ kinds: FOUR })).key);
  assert.deepEqual((await w.ask("alerts", { since: 0 })).mine.kinds, FIVE, "also with a new key");
  await w.turn({ fresh: false, kinds: { ...FIVE, agents: false } });
  await w.turn({ fresh: false, kinds: FOUR });
  w.finds(finding("f-1"));
  await wait(500);
  assert.equal(w.rings().length, 0);
  assert.match((await w.turn({ fresh: false, kinds: { ...FIVE, more: true } })).error?.said ?? "refused", /./);
  assert.ok((await w.turn({ fresh: false, kinds: { asks: true, specs: true, runs: true, agents: true } })).error);
});

// --- what was there from the start ---

const sh = (cmd, args, o = {}) => new Promise((r) => execFile(cmd, args, { timeout: 20000, ...o }, (e, stdout, stderr) => r({ code: e ? e.code || 1 : 0, stdout, stderr })));
const read = async (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const write = async (f, text) => { put(f, text); };
// The Mac's own checks: pages, each a list of ids, and a review that makes a thing of each.
async function checks(w, file, folder, own) {
  fs.writeFileSync(`${folder}/read.mjs`, "// reads\n");
  const defs = ["acme", "blog", "docs"].map((id) => ({ id, name: id, dir: `${w.h}/.herdr/workspaces/${id}`, root: `${w.h}/work/${id}`, folders: [] }));
  const run = new AlwaysRunner({ home: () => w.h, exec: sh, readTextFile: read, writeTextFile: write, defs: () => defs, presetsFor: () => [], log() {}, secretCli: () => "none" });
  const f = F.parseAgentsFile(fs.readFileSync(file, "utf8")), src = f.agents[0].sources[0], pin = await F.pinSource(sh, src);
  w.agents1(file, (a) => ({ ...a, sources: a.sources.map((s) => (s.id === src.id ? F.approveSource(s, pin) : s)) }));
  let page = null, n = 0;
  run.fetchPage = async () => ({ ok: true, page: { version: 1, items: page.ids.map((id) => ({ id, thread: id, revision: 1, at: new Date().toISOString(), author: "Robin", text: `About ${id}`, url: `https://mail.example.com/${id}` })), next: `c${++n}`, more: false } });
  run.model = async () => {
    const r = own ? { tasks: page.ids.map((id, i) => ({ title: `Answer ${id}`, kind: "reply", observations: [`d${i + 1}`], by: "Robin", deadline: null, alert: "alert", reason: "Asks", needsAnswer: true })), news: [] }
      : { findings: page.ids.map((id) => ({ key: `k-${id}`, status: "open", alert: "alert", kind: "request", title: `Found ${id}`, who: "Robin", reason: "It asks", next: "Look", due: null, evidence: [id] })) };
    return { ok: true, provider: "claude", stdout: JSON.stringify({ type: "result", is_error: false, structured_output: r, result: JSON.stringify(r) }), stderr: "" };
  };
  const a = f.agents[0], ws = file === w.files.agents ? "acme" : "docs";
  return { run, check: async (...ids) => { page = { ids }; const r = await run.check(ws, a.id, src.id); assert.equal(r.ok, true, JSON.stringify(r)); }, deliver: async () => run.deliver({ ...F.parseAgentsFile(fs.readFileSync(file, "utf8")).agents[0], ws }) };
}

on("a first reading with five findings rings for none, the sixth rings once, also after a new start", async (w) => {
  const c = await checks(w, w.files.agents, `${w.h}/work/acme`);
  await c.check("a", "b", "c", "d", "e");
  assert.equal(Object.keys(w.report().quiet).length, 5);
  await wait(600);
  assert.equal(w.bodies().length, 0);
  await c.check("f");
  await until(() => w.rings().length === 1, 5000);
  assert.deepEqual(w.rings()[0].list.map((x) => x.title), ["Found f"]);
  await c.deliver(); // the Mac tells its own notice: that's no word to a phone
  await w.again();
  assert.deepEqual([w.rings().length, w.last().list.length], [1, 1]);
});

on("the same for the assistant's tasks, and a trial of its that goes live rings for nothing it made", async (w) => {
  const docs = `${w.on}/docs/agents.json`, c = await checks(w, docs, `${w.h}/work/docs`, true);
  await c.check("a", "b");
  await wait(500);
  assert.equal(w.bodies().length, 0, "a first reading");
  await c.check("c");
  await until(() => w.rings().length === 1, 5000);
  await c.deliver(); // told on the Mac, too
  w.agents1(docs, (a) => ({ ...a, mode: "trial" }));
  await c.check("d", "e");
  await c.deliver();
  w.agents1(docs, (a) => ({ ...a, mode: "live" }));
  await wait(600);
  assert.equal(w.rings().length, 1);
  await c.check("g");
  await until(() => w.rings().length === 2, 5000);
  assert.deepEqual(w.rings()[1].list.filter((x) => x.ring).map((x) => x.title).sort(), ["Answer c", "Answer g"]);
});
});

test("tasks that were saved before a stop, of a first reading, are as quiet once the next check finishes the page", () => {
  const src = { id: "mail" }, one = (id, refs) => row(id, { state: "needs", why: "reply", kind: "reply", alert: "alert", refs });
  const file = A.noteBatch({ ...A.emptyTasks("g1"), tasks: { "t-1": one("t-1", [{ source: "mail", id: "m1" }]), "t-2": one("t-2", [{ source: "mail", id: "m1" }, { source: "mail", id: "m0" }]) } }, "mail", { from: null, next: "c1", more: false, owner: null, seen: { m1: 1 }, skipped: [], id: "b1" });
  const st = { ...F.emptyState(), gen: "g1" };
  assert.deepEqual(Object.keys(A.finishPage(st, file, src).quiet), ["t|t-1|new"]);
  assert.equal(A.finishPage({ ...st, checks: { mail: { lastOk: 1 } } }, file, src).quiet, undefined, "not a first reading");
});

// --- what a locked phone shows ---

test("a locked phone's words are the agent's name and its workspace, for every kind of thing; the title is apart", () => {
  const rows = [asks("t-1", { title: "Send Acme the invoice" }), ...["result", "failed", "closed", "review"].map((why) => asks(`t-${why}`, { why, title: "Send Acme the invoice" })),
    row("t-new", { state: "needs", why: "decide", alert: "alert", title: "Send Acme the invoice" }), row("t-wait", { state: "suggested", kind: "reply", why: "conn", alert: "alert", title: "Send Acme the invoice" })];
  const a = { ws: "docs", id: "helper", gen: "g1", name: "Helper", mode: "live", sources: [], watches: [] }, w = { on: () => true, none: true, owner: () => null, now: Date.now() };
  const its = ringsFor(a, null, { tasks: Object.fromEntries(rows.map((r) => [r.id, r])) }, w);
  assert.ok(its.length >= 6, JSON.stringify(its.map((x) => x.id)));
  for (const x of its) {
    const e = { k: "k", v: "v", ring: true, since: 1, kind: "agents", what: x.what, is: "needs", place: "Docs", name: a.name, to: { kind: "task", id: x.id }, title: x.title };
    const { title, ...locked } = body({ c: 1, at: 1, list: [e] }).list[0];
    assert.equal(title, "Send Acme the invoice");
    assert.ok(!JSON.stringify(locked).includes("invoice"));
    assert.deepEqual([locked.name, locked.place], ["Helper", "Docs"]);
    assert.ok(!JSON.stringify(body({ c: 1, at: 1, bare: true, list: [e] })).match(/invoice|Helper|Docs/));
  }
  const key = body({ c: 1, at: 1, list: [{ k: "k", v: "v", kind: "agents", since: 1, what: "task", is: "needs", place: "D", name: "H", to: {}, title: `Use ghp_${"a1".repeat(18)} here` }] }).list[0].title;
  assert.ok(!key.includes("a1a1"));
  // Titles go before entries do.
  const many = body({ c: 1, at: 1, list: Array.from({ length: 14 }, (_, i) => ({ k: `key-${i}`, v: "v", kind: "agents", since: i, ring: i === 13, what: "task", is: "needs", place: "Docs", name: "Helper", to: { kind: "task", id: `t-${i}` }, title: "x".repeat(110) })) });
  assert.deepEqual([many.list.length, Boolean(many.list[0].title), many.list.at(-1).title], [14, true, undefined]);
});

test("the assistant's tasks given back as findings are quiet", async () => {
  assert.deepEqual(F.markQuiet({ delivered: { x: 1 } }, ["a"], 5), { delivered: { a: 5, x: 1 }, quiet: { a: 5 } });
  assert.deepEqual(F.markQuiet({ delivered: { x: 1 } }, [], 5), { delivered: { x: 1 } });
  assert.ok(Assistant.prototype.asFindings.toString().includes("markQuiet"));
});
