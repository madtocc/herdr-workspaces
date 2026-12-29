// The numbers of an agent on a phone (phone/numbers.js, phone/numread.js): where each comes from, when it's read, and that nothing is
// touched while no phone is there. Made-up homes and conversations; phone-numbers-world.mjs has them.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { execFileSync, fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AgentNumbers } from "../mods/ws-switcher/phone/numbers.js";
import { ID, T0, agy, claude, codex, home, put, reads, status, text, through } from "./phone-numbers-world.mjs";
import { StandIn, home as macHome, mac, until, wait } from "./phone-start-world.mjs";

const conv = (h, name, ...lines) => put(`${h}/convs/${name}.jsonl`, text(...lines));
const one = (h, x) => through(h, [{ key: "t1", file: null, status: null, pid: 7, ...x }]).t1;

describe("where each number comes from", { concurrency: 4 }, () => {
test("Claude Code: its status file, else the last reply in its file", () => {
  const h = home(), file = conv(h, "c", claude.ask(1), claude.reply(2, 50000), claude.reply(3, 9000, { side: true })), its = put(`${h}/s.json`, status.claude(5));
  const x = { agent: "claude", conv: ID.claude, file };
  assert.deepEqual(one(h, { ...x, status: its }), { model: "Opus 5.6", effort: "high", used: 92000, size: 200000, pct: 46, usd: 1.27 });
  // What it reported is less than its own tokens cost: then it's the estimate.
  put(its, status.claude(5, { cost: 0.0001 }));
  const h2 = home();
  assert.equal(one(h2, { ...x, status: its }).about, true);
  // Without a status file, or with another conversation's: by the reply; the window's size as another status file says it for that model.
  const h3 = home(), bare = { model: "Opus 5.6", used: 50000, usd: 0.0158, about: true }; // its sub-agent's reply costs too
  assert.deepEqual(one(h3, x), bare);
  assert.deepEqual(one(h3, { ...x, status: put(`${h}/o.json`, status.claude(5, { id: ID.other, model: "claude-opus-5-5", cost: 9 })) }), bare);
  assert.deepEqual(one(h3, { ...x, status: `${h}/none.json` }), bare);
  one(h3, { agent: "claude", conv: ID.other, status: put(`${h}/o.json`, status.claude(5, { id: ID.other })) });
  assert.deepEqual(one(h3, x), { ...bare, size: 200000, pct: 25 });
});
test("Pi: its status file, only when it's that process's and that conversation's", () => {
  const h = home(), x = { agent: "pi", conv: ID.pi, status: put(`${h}/p.json`, status.pi(1)) };
  assert.deepEqual(one(h, x), { model: "Sonnet 5.6", effort: "low", used: 18000, size: 1000000, pct: 2, usd: 0.0412 });
  assert.deepEqual(one(h, { ...x, pid: 8 }), {});
  assert.deepEqual(one(h, { ...x, conv: ID.other }), {});
  assert.deepEqual(one(h, { ...x, status: `${h}/none.json` }), {});
  put(`${h}/p.json`, status.pi(1, { tokens: null, cost: 0 }));
  assert.deepEqual(one(h, x), { model: "Sonnet 5.6", effort: "low" });
});
test("Codex: its last turn and its last count; nothing after a compaction until the next count", () => {
  const h = home(), l = [codex.turn(1), codex.count(2, 41200, 41200)], x = { agent: "codex", conv: ID.codex, file: conv(h, "x", ...l) };
  assert.deepEqual(one(h, x), { model: "gpt-6.2-sol", effort: "medium", used: 41200, size: 272000, pct: 15, usd: 0.084, about: true });
  fs.appendFileSync(x.file, text(codex.compacted(3)));
  assert.deepEqual(one(h, x), { model: "gpt-6.2-sol", effort: "medium", usd: 0.084, about: true });
  fs.appendFileSync(x.file, text(codex.turn(4, "gpt-6.2-sol", "high"), codex.count(5, 9000, 50200)));
  const r = one(h, x);
  assert.deepEqual([r.effort, r.used, r.pct], ["high", 9000, 3]);
});
test("Antigravity: its last reply, with no size; any other agent nothing", () => {
  const h = home(), x = { agent: "agy", conv: ID.agy, file: conv(h, "a", agy.ask(1), agy.reply(2, 30500)) };
  assert.deepEqual(one(h, x), { model: "Gemini 4 Neon", effort: "high", used: 30500, usd: 0.1065, about: true });
  assert.ok(!fs.readFileSync(`${h}/.herdr/phone/numbers.json`, "utf8").includes("nobody may keep"));
  fs.appendFileSync(x.file, text(agy.checkpoint(3)));
  assert.ok(!("used" in one(h, x)));
  assert.deepEqual(one(h, { agent: "opencode", conv: "x", file: x.file }), {});
});
test("a compaction in Claude Code: what it kept, then the next reply, never the number from before it", () => {
  const h = home(), its = put(`${h}/s.json`, status.claude(5)), x = { agent: "claude", conv: ID.claude, status: its, file: conv(h, "c", claude.ask(1), claude.reply(4, 92000), claude.compacted(10)) };
  assert.deepEqual([one(h, x).used, one(h, x).pct], [12000, 6]);
  // The reply is there and the status file still says what it said before.
  fs.appendFileSync(x.file, text(claude.reply(12, 15000)));
  assert.equal(one(h, x).used, 15000);
  fs.appendFileSync(x.file, text(claude.compacted(20, null)));
  assert.ok(!("used" in one(h, x)));
});
test("a model without a price has no cost, and an empty conversation no number", () => {
  const h = home();
  assert.deepEqual(one(h, { agent: "claude", conv: ID.claude, file: conv(h, "c", claude.ask(1), claude.reply(2, 5000, { model: "some-model" })) }), { model: "some-model", used: 5000 });
  assert.deepEqual(one(h, { agent: "claude", conv: ID.claude, file: conv(h, "d", claude.ask(1)) }), {});
  assert.deepEqual(one(h, { agent: "claude", conv: ID.claude, file: `${h}/gone.jsonl` }), {});
});
});

describe("how it's read", { concurrency: 4 }, () => {
test("half a line waits, and what's new is read on from there", () => {
  const h = home(), x = { agent: "claude", conv: ID.claude, file: conv(h, "c", claude.ask(1), claude.reply(2, 5000)) }, more = text(claude.reply(3, 7000)), was = one(h, x);
  fs.appendFileSync(x.file, more.slice(0, 200));
  assert.deepEqual(one(h, x), was);
  fs.appendFileSync(x.file, more.slice(200));
  const now = one(h, x), h2 = home();
  assert.equal(now.used, 7000);
  assert.deepEqual(now, one(h2, x), "the same as read in one go");
});
test("a file that got shorter, or is another one, is read from its start", () => {
  const h = home(), l = [claude.ask(1), claude.reply(2, 5000), claude.reply(3, 7000)], x = { agent: "claude", conv: ID.claude, file: conv(h, "c", ...l) };
  one(h, x);
  fs.writeFileSync(x.file, text(...l.slice(0, 2)));
  assert.equal(one(h, x).used, 5000);
  fs.renameSync(x.file, `${x.file}.before`); // kept: Linux gives a new file the inode of one that just went, macOS never does
  conv(h, "c", claude.ask(1), claude.reply(9, 6000), claude.reply(10, 6500), claude.ask(11));
  const h2 = home();
  assert.deepEqual(one(h, x), one(h2, x));
});
test("two in turn on one cache, a broken cache, and what nobody asked for in a day", () => {
  const h = home(), a = { key: "a", agent: "claude", conv: ID.claude, file: conv(h, "a", claude.reply(1, 5000)) }, b = { key: "b", agent: "codex", conv: ID.codex, file: conv(h, "b", codex.turn(1), codex.count(2, 4000, 4000)) }, cache = `${h}/.herdr/phone/numbers.json`;
  const both = [reads(h, [a]).by.a, reads(h, [b]).by.b];
  assert.deepEqual([reads(h, [a]).by.a, reads(h, [b]).by.b], both);
  assert.equal(fs.statSync(cache).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(`${h}/.herdr/phone`), ["numbers.json"]);
  const j = JSON.parse(fs.readFileSync(cache, "utf8"));
  j.files[a.file].at -= 2 * 86400000;
  put(cache, j);
  reads(h, [b]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cache, "utf8")).files), [b.file]);
  put(cache, "{ half");
  assert.deepEqual(reads(h, [a]).by.a, both[0]);
});
test("a cache of another shape, whole as it is, is started anew", () => {
  const h = home(), a = { key: "a", agent: "claude", conv: ID.claude, file: conv(h, "a", claude.reply(1, 5000)) }, b = { key: "b", agent: "codex", conv: ID.codex, file: conv(h, "b", codex.turn(1), codex.count(2, 4000, 4000)) }, cache = `${h}/.herdr/phone/numbers.json`;
  const want = reads(h, [a, b]).by, good = JSON.parse(fs.readFileSync(cache, "utf8")), its = good.files[a.file];
  const odd = { sizes: [{ x: null }, { x: 7 }, null], files: [{ "/x": null }, { "/x": 7 }, { [a.file]: null }, { [a.file]: [] }, ...[{ t: {} }, { t: 7 }, { scan: null }, { scan: 7 }, { off: "x" }, { off: -5 }].map((o) => ({ [a.file]: { ...its, ...o } }))] };
  for (const [k, list] of Object.entries(odd)) for (const v of list) {
    put(cache, { ...good, [k]: v });
    const r = reads(h, [a, b]);
    assert.deepEqual([r.code, r.err, r.by], [0, "", want], JSON.stringify(v));
    assert.deepEqual([reads(h, [a, b]).by, Object.keys(JSON.parse(fs.readFileSync(cache, "utf8")).files).sort()], [want, [a.file, b.file].sort()], JSON.stringify(v));
  }
});
test("it opens nothing but its list, names no file, and leaves the window's files as they are", () => {
  const h = home(), dir = `${h}/.herdr/agents/default`, old = put(`${dir}/t9.json`, status.claude(1)), its = put(`${dir}/t1.json`, status.claude(5)), stats = put(`${h}/.herdr/cache/agentstats.json`, { files: {} });
  const before = Date.now() / 1000 - 3 * 86400;
  fs.utimesSync(old, before, before);
  const all = () => [old, its, stats].map((f) => [fs.readFileSync(f, "utf8"), fs.statSync(f).mtimeMs]), was = all();
  const r = reads(h, [{ key: "t1", agent: "claude", conv: ID.claude, status: its, file: conv(h, "c", claude.reply(1, 5000)) }]);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["t1.json", "t9.json"], "also one of three days ago stays");
  assert.deepEqual([all(), r.out.includes(h), r.err], [was, false, ""]);
  assert.equal(r.by.t1.used, 92000);
});
test("a file of 200 MB, while the worker goes on", async () => {
  const h = home(), file = conv(h, "big", claude.ask(1)), fd = fs.openSync(file, "a"), fill = Buffer.from(text({ ...claude.ask(1), toolUseResult: { stdout: "x".repeat(20000) } }).repeat(10)), its = Buffer.from(text(...Array.from({ length: 1000 }, (_, i) => claude.reply(i, 5000))));
  for (let n = 0; n < 200e6; n += fill.length + its.length) { fs.writeSync(fd, fill); fs.writeSync(fd, its); }
  fs.writeSync(fd, text(claude.reply(3, 77000)));
  fs.closeSync(fd);
  const w = plays(h, { conv: `claude:${ID.claude}`, file, status: null }), t0 = performance.now();
  let lag = 0, last = performance.now(), first = null;
  w.each = setInterval(() => w.n.look(), 200);
  for (;;) { await wait(10); const t = performance.now(); lag = Math.max(lag, t - last - 10); last = t; const m = w.more(); if (m.model && first === null) first = t - t0; if (m.cost) break; assert.ok(t - t0 < 40000); }
  clearInterval(w.each);
  console.log(`200 MB: model and context after ${Math.round(first)} ms, the cost after ${Math.round(performance.now() - t0)} ms in ${w.runs.length} runs, the worker waited ${Math.round(lag)} ms at most`);
  assert.equal(w.more().context.used, 77000);
  assert.ok(w.runs.every((r) => r.took < 5000));
  assert.ok(lag < 250, `${lag}`);
});
});

// numbers.js with a stand-in for the rest of the worker, and its own clock. fake: the reader is a stand-in too: says(list) answers.
function plays(h, held, { says = null, ...o } = {}) {
  const t = { id: "t1", made: 5, front: 7, live: true, folder: "", turn: 1, status: { state: "idle" } }, w = { t, held, off: false, numbers: true, moves: 0, looks: 0, runs: [], at: Date.now() };
  const r = (w.reads = {
    lines: 1, knows: () => true, features: () => ({ numbers: w.numbers }), moved: () => { w.moves++; }, engine: { state: "running", terminals: new Map([["t1", t]]) },
    gate: { look: () => ({ on: w.shut ? [] : [{ id: "acme" }] }) }, files: { fence: { known: () => null } },
    holds: { core: "default", at: () => (w.held ? { made: 5, conv: w.held.conv, is: "sure" } : { made: 5, conv: null, is: "none" }), held: () => (w.held ? [{ id: "t1", made: 5, ...w.held }] : []) },
    sessions: { where: new Map([["t1", "acme"]]), holding: () => (w.held && !w.off ? { conv: w.held.conv, is: "sure" } : { conv: null, is: "unknown" }) },
  });
  const n = (w.n = new AgentNumbers({ reads: r, home: h, node: process.execPath, log: (...a) => { w.said = a.join(" "); }, ...(o.clock && { now: () => w.at }) }));
  const { stat, read } = n.io;
  n.io.stat = (f) => { w.looks++; return stat(f); };
  n.io.read = (args) => {
    const run = { from: performance.now() };
    w.runs.push(run);
    w.looks++;
    if (!says) { const c = read(args); c.on("close", () => { run.took = performance.now() - run.from; }); return c; }
    const c = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => { run.killed = true; setImmediate(() => c.emit("close", null, "SIGKILL")); } });
    let asked = "";
    c.stdin.on("data", (b) => { asked += b; }).on("end", async () => { run.list = JSON.parse(asked); const a = await says(run.list, run); if (a === "hangs") return; c.stdout.end(a.text ?? a.map((l) => `${JSON.stringify(l)}\n`).join("")); await wait(5); c.emit("close", a.code ?? 0, null); });
    return c;
  };
  n.io.branch = async () => ({ git: null, branch: null });
  w.more = () => r.sessions.more(t);
  // Time goes on by ms, a look each second, and what's read meanwhile comes in.
  w.pass = async (ms) => { for (let i = 0; i < ms; i += 1000) { w.at += Math.min(1000, ms - i); n.look(); await wait(12); } };
  return w;
}
const claudeHeld = (h) => ({ conv: `claude:${ID.claude}`, file: conv(h, "c", claude.reply(1, 5000)) });
const answers = (model = "Opus 5.6") => (list) => list.map(({ key }) => ({ key, model, used: 5000, usd: 0.1 }));

describe("when it's read", { concurrency: 6 }, () => {
test("a change is read at once while the agent rests, and at most each 10 seconds while it works", async () => {
  const h = home(), w = plays(h, claudeHeld(h), { says: answers(), clock: true });
  await w.pass(3000);
  assert.deepEqual([w.runs.length, w.more(), w.moves], [1, { model: "Opus 5.6", context: { used: 5000 }, cost: { usd: 0.1 } }, 1]);
  fs.appendFileSync(w.held.file, text(claude.reply(2, 6000)));
  await w.pass(1000);
  assert.equal(w.runs.length, 2);
  w.t.status.state = "working";
  for (let i = 0; i < 20; i++) { fs.appendFileSync(w.held.file, text(claude.reply(3 + i, 6000))); await w.pass(1000); assert.ok(w.more().model); }
  assert.equal(w.runs.length, 4);
});
test("a turn that ended is read twice, whatever the files say: the status file comes 3 seconds late", async () => {
  const h = home(), its = `${h}/.herdr/agents/default/t1.json`, w = plays(h, claudeHeld(h));
  put(its, status.claude(5));
  w.each = setInterval(() => w.n.look(), 1000);
  try {
    await until(() => w.more().context?.used === 92000);
    w.t.status.state = "working";
    await wait(1100);
    const t0 = Date.now();
    Object.assign(w.t, { turn: 2, status: { state: "idle" } });
    const n = w.runs.length;
    setTimeout(() => put(its, status.claude(9, { used: 99000 })), 3000);
    await until(() => w.more().context?.used === 99000, 10000);
    console.log(`the number of a turn that ended was there after ${Date.now() - t0} ms, its file after 3000`);
    assert.ok(w.runs.length >= n + 2);
  } finally { clearInterval(w.each); w.n.stop(); }
});
// The file is written so that its size and time are as before: only the turn tells.
test("the second look 3 seconds after a turn's end doesn't wait for the files to move", async () => {
  const h = home(), w = plays(h, claudeHeld(h), { says: answers(), clock: true });
  await w.pass(3000);
  w.t.turn = 2;
  await w.pass(2000);
  assert.equal(w.runs.length, 2);
  await w.pass(3000);
  assert.equal(w.runs.length, 3);
  await w.pass(20000);
  assert.equal(w.runs.length, 3);
});
test("what couldn't be read again within 10 seconds is dropped: a reader that hangs, one that's killed, one that says rubbish", async () => {
  for (const how of ["hangs", { text: "", code: 9 }, { text: "rubbish\n{\"key\":\"t8\"}\n[1]\nnull\n" }]) {
    const h = home(), good = answers(), w = plays(h, claudeHeld(h), { says: (l) => (w.bad ? how : good(l)), clock: true });
    await w.pass(3000);
    w.bad = true;
    fs.appendFileSync(w.held.file, text(claude.reply(2, 6000)));
    await w.pass(7000);
    assert.equal(w.more().model, "Opus 5.6");
    await w.pass(3000);
    assert.deepEqual(w.more(), {}, JSON.stringify(how)); // 10 seconds after it moved, and not a look later
    w.bad = false;
    await w.pass(12000);
    assert.equal(w.more().model, "Opus 5.6");
    if (how === "hangs") assert.ok(w.runs.some((r) => r.killed));
  }
});
test("another conversation in that session: the old one's numbers are gone at once, also before the next look", async () => {
  const h = home(), w = plays(h, claudeHeld(h), { says: answers(), clock: true });
  await w.pass(3000);
  w.held = { conv: `claude:${ID.other}`, file: null }; // /clear, /resume
  assert.deepEqual(w.more(), {});
  await w.pass(2000);
  w.held = null; // nothing was asked in it yet
  assert.deepEqual(w.more(), {});
  await w.pass(2000);
  assert.deepEqual(w.more(), {});
});
test("one that's held back, a workspace that's off and \"Agent numbers\" off: nothing is given, and nothing is read", async () => {
  for (const off of [{ off: true }, { numbers: false }, { shut: true }]) {
    const h = home(), w = plays(h, claudeHeld(h), { says: answers(), clock: true });
    await w.pass(3000);
    Object.assign(w, off);
    if (!off.shut) assert.deepEqual(w.more(), {});
    await w.pass(1000);
    assert.deepEqual(w.more(), {});
    const n = w.looks;
    fs.appendFileSync(w.held.file, text(claude.reply(2, 6000)));
    await w.pass(15000);
    assert.equal(w.looks, n);
    Object.assign(w, { off: false, numbers: true, shut: false });
    await w.pass(3000);
    assert.equal(w.more().model, "Opus 5.6");
  }
});
test("with no line open nothing is touched and nothing said; the next phone gets only what still counts", async () => {
  const h = home(), w = plays(h, claudeHeld(h), { says: answers(), clock: true });
  w.reads.lines = 0;
  w.reads.on = true; // as for a minute after the last one, and with alerts on
  await w.pass(70000);
  w.t.turn++;
  assert.deepEqual([w.looks, w.more()], [0, {}]);
  w.reads.lines = 1;
  await w.pass(6000);
  assert.equal(w.more().model, "Opus 5.6");
  w.reads.lines = 0;
  assert.deepEqual(w.more(), {});
  const n = w.looks, runs = w.runs.length;
  await w.pass(70000);
  assert.equal(w.looks, n);
  w.reads.lines = 1;
  assert.deepEqual(w.more(), {}, "not before it was looked at");
  await w.pass(1000);
  assert.deepEqual([w.more().model, w.runs.length], ["Opus 5.6", runs], "nothing moved: it's still true");
  w.reads.lines = 0;
  await w.pass(1000);
  w.t.turn++;
  w.reads.lines = 1;
  w.n.look();
  assert.deepEqual(w.more(), {});
});
test("the last line ends in the middle of a reading: it's stopped, and the worker's end stops it too", async () => {
  for (const end of [(w) => { w.reads.lines = 0; return w.pass(1000); }, (w) => w.n.stop()]) {
    const h = home(), w = plays(h, claudeHeld(h), { says: () => "hangs", clock: true });
    await w.pass(1000);
    await end(w);
    assert.deepEqual([w.runs.length, w.runs[0].killed, w.n.run], [1, true, null]);
  }
});
});

// The whole of the Mac's part, with a made-up engine and real repos: what a phone gets from `sessions`.
const git = (at, ...a) => execFileSync("git", ["-C", at, "-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-c", "commit.gpgsign=false", ...a], { env: { PATH: process.env.PATH, HOME: at, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
function repo(at) { fs.mkdirSync(at, { recursive: true }); git(at, "init", "-q", "-b", "main"); git(at, "commit", "-q", "--allow-empty", "-m", "one"); return at; }
const ends = [];
process.on("exit", () => { for (const h of ends) fs.rmSync(h, { recursive: true, force: true }); });
async function whole() {
  const h = macHome();
  ends.push(h);
  console.log("the HOME of this test:", h);
  const e = await new StandIn(`${h}/e.sock`).open(), m = mac(h), w = { h, e, m, looks: 0, line: m.line() };
  const n = (w.n = new AgentNumbers({ reads: m.reads, home: h, node: process.execPath, log: m.logs.push.bind(m.logs) }));
  for (const k of ["stat", "read", "branch"]) { const f = n.io[k]; n.io[k] = (...a) => { w.looks++; return f(...a); }; }
  const each = setInterval(() => { if (w.quiet) return; m.reads.look(); n.look(); }, 500);
  w.claude = (cwd, id, ...lines) => {
    const t = e.add({ cwd, argv: ["claude"], labels: { "ws.drawer": "acme" } }), file = `${h}/.claude/projects/-work/${id}.jsonl`;
    w.holds = (id2) => put(`${h}/.claude/sessions/${t.foreground.pid}.json`, { pid: t.foreground.pid, sessionId: id2, cwd, startedAt: t.created_ms + 10 });
    if (id) { put(file, text(...lines)); w.holds(id); }
    e.says(t, "idle");
    return { t, file };
  };
  w.of = async (t, ws = "acme") => (await m.ask(w.line, "sessions", { ws })).list?.find((r) => r.id === t.address) ?? {};
  w.stop = async () => { clearInterval(each); n.stop(); await m.stop(); await e.close(); };
  return w;
}
const nums = ({ model, effort, branch, context, cost, never }) => JSON.parse(JSON.stringify({ model, effort, branch, context, cost, never }));

describe("what a phone gets", { concurrency: 3 }, () => {
test("the numbers and the branch of a session, /clear, and what isn't an agent", async () => {
  const w = await whole(), { h, e } = w, cwd = repo(`${h}/work/acme`), said = (id, s, used) => [claude.ask(s, cwd, id), claude.reply(s + 1, used, { cwd, id })];
  try {
    const { t } = w.claude(cwd, ID.claude, ...said(ID.claude, 1, 50000)), shell = e.add({ cwd, labels: { "ws.drawer": "acme" } });
    shell.foreground = { pid: shell.pid, name: "zsh", cwd };
    e.tell("foreground", shell.address, shell.foreground);
    put(`${h}/.herdr/agents/${w.m.reads.holds.core}/${t.address}.json`, status.claude(5));
    await until(async () => (await w.of(t)).cost && (await w.of(t)).branch, 15000);
    assert.deepEqual(nums(await w.of(t)), { model: "Opus 5.6", effort: "high", branch: "main", context: { used: 92000, size: 200000, pct: 46 }, cost: { usd: 1.27 } });
    assert.deepEqual(nums(await w.of(shell)), {});
    w.holds(ID.other); // /clear: nothing is asked in the new one yet
    await until(async () => (await w.of(t)).conv === null, 5000);
    assert.deepEqual(nums(await w.of(t)), { branch: "main" });
    // "Agent numbers" off: the branch stays, as on the Mac.
    w.holds(ID.claude);
    await until(async () => (await w.of(t)).model, 15000);
    put(`${h}/.herdr/settings.jsonc`, { features: { numbers: false } });
    await until(async () => !(await w.of(t)).model, 5000);
    assert.deepEqual(nums(await w.of(t)), { branch: "main" });
    // The last line ends, and nothing of all this is touched any more.
    w.line.end();
    await wait(600);
    const n = w.looks;
    e.says(t, "working");
    t.turn = 9;
    e.tell("turn", t.address, { turn: 9 });
    await wait(3000);
    assert.equal(w.looks, n);
  } finally { await w.stop(); }
});
test("the branch follows its folder: switched, detached, in no repo, and one of a workspace that's off", async () => {
  const w = await whole(), { h, e } = w, cwd = repo(`${h}/work/acme/web`), theirs = repo(`${h}/work/shop`);
  try {
    const { t } = w.claude(cwd, null), is = (b) => until(async () => (await w.of(t)).kind === "agent" && (await w.of(t)).branch === b, 8000);
    const goes = (at) => { t.foreground = { ...t.foreground, cwd: at }; e.tell("foreground", t.address, t.foreground); };
    await is("main");
    git(cwd, "switch", "-q", "-c", "feat/order-page");
    await is("feat/order-page");
    git(cwd, "checkout", "-q", "--detach");
    await is(undefined);
    git(cwd, "switch", "-q", "main");
    await is("main");
    fs.mkdirSync(`${h}/work/acme/plain`);
    goes(`${h}/work/acme/plain`);
    await is(undefined);
    goes(cwd);
    await is("main");
    // A repo of a workspace that's off, also when this session steps into it.
    put(`${h}/off.json`, ["shop"]);
    goes(theirs);
    await is(undefined);
    await wait(1500);
    assert.equal((await w.of(t)).branch, undefined);
    // One that's switched off itself says nothing at all.
    put(`${h}/off.json`, ["shop", "acme"]);
    await until(async () => !(await w.of(t)).id, 5000);
  } finally { await w.stop(); }
});
test("the branch of a repo whose workspace is switched off is gone with the next answer", async () => {
  const w = await whole(), { h, e } = w, cwd = repo(`${h}/work/acme/app`), theirs = repo(`${h}/work/shop/site`);
  git(theirs, "switch", "-q", "-c", "feat/zebra");
  git(theirs, "worktree", "add", "-q", `${h}/work/acme/borrowed`, "-b", "theirs"); // so it's one this workspace may see
  put(`${h}/off.json`, ["shop"]);
  try {
    const { t } = w.claude(cwd, null);
    t.foreground = { ...t.foreground, cwd: theirs };
    e.tell("foreground", t.address, t.foreground);
    await wait(1200);
    put(`${h}/off.json`, []);
    await until(async () => (await w.of(t)).branch === "feat/zebra", 8000);
    w.quiet = true; // no look comes between
    put(`${h}/off.json`, ["shop"]);
    assert.equal((await w.of(t)).branch, undefined);
    put(`${h}/off.json`, []);
    w.quiet = false;
    await until(async () => (await w.of(t)).branch === "feat/zebra", 8000);
  } finally { await w.stop(); }
});
test("a list asks which workspaces are on no oftener for sixty sessions than for one", async () => {
  const w = await whole(), { h, m } = w, cwd = repo(`${h}/work/acme`), all = [];
  const id = (i) => `0b6f3c1e-1111-4a11-8a11-${String(i).padStart(12, "0")}`;
  try {
    const asks = () => { const { gate, sessions } = m.reads, look = gate.lookNow; let n = 0; gate.lookNow = (...a) => { n++; return look.apply(gate, a); }; try { sessions.make(); } finally { delete gate.lookNow; } return n; };
    const there = () => until(async () => { for (const { t } of all) { const r = await w.of(t); if (!r.context || !r.branch) return false; } return true; }, 20000);
    all.push(w.claude(cwd, id(1), claude.ask(1, cwd, id(1)), claude.reply(2, 5000, { cwd, id: id(1) })));
    await there();
    const one = asks();
    for (let i = 2; i <= 60; i++) all.push(w.claude(cwd, id(i), claude.ask(1, cwd, id(i)), claude.reply(2, 5000, { cwd, id: id(i) })));
    await there();
    assert.equal(asks(), one);
  } finally { await w.stop(); }
});
test("a repo that git doesn't trust has no branch", async () => {
  const w = await whole(), { h, m } = w, at = repo(`${h}/work/acme`);
  fs.appendFileSync(`${h}/.gitconfig`, "[safe]\n\tdirectory =\n"); // forgets what the whole machine's settings trust: some trust everything
  try {
    await wait(800);
    const ground = await m.reads.files.fence.ground("acme");
    // The files' reader as it is, and one for which every file is another account's.
    const asks = (...execArgv) => new Promise((done, fail) => {
      const p = fork(fileURLToPath(new URL("../mods/ws-switcher/phone/filereader.js", import.meta.url)), [], { execArgv, env: { HOME: h, PATH: "/usr/bin:/bin" } });
      p.on("error", fail);
      p.on("message", (o) => { if (o.up) p.send({ n: 1, fn: "branch", ground, args: { at } }); if (o.n === 1) { p.send({ end: true }); done(o.ok); } });
    });
    const [mine, other] = await Promise.all([asks(), asks("--import", "data:text/javascript,process.getuid=()=>4242")]);
    assert.deepEqual([mine, other], [{ git: `${at}/.git`, branch: "main" }, { git: null, branch: null }]);
  } finally { await w.stop(); }
});
});
