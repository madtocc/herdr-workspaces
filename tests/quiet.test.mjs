// Quiet helpers (herdr-ws-quiet): which helper counts as quiet, and what its coordinator hears, on an engine that only plays one.
// How the message gets in is quiet-tell.test.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import * as Q from "../mods/ws-switcher/quietfacts.js";
import { MIN, SQUEEZED, on, pair } from "./quiet-world.mjs";

on("after 20 minutes its coordinator gets one message: who, since when, and what it waits for", async (w) => {
  await pair(w);
  await w.after(19);
  assert.deepEqual(w.e.got, []);
  await w.after(1);
  assert.equal(w.e.got.length, 1);
  const [{ to, text }] = w.e.got, since = Q.clock(w.helper("t2").since, Date.now());
  assert.equal(to, "t1");
  assert.match(text, /^Herdr: your helper review \(t2\) has been quiet since (\d{4}-\d\d-\d\d )?\d\d:\d\d, 20 minutes: nothing new on its screen, and its programs stand still\. It waits for a background command: "Run the full suite"\. Look: hc read --lines 60 t2\. If the wait is expected: herdr-ws-quiet expected t2 --for 1h /);
  assert.ok(!/[\n\x00-\x1f]/.test(text) && !/stuck/i.test(text) && since);
  await w.after(1); await w.after(1);
  assert.equal(w.e.got.length, 1, "once");
  assert.match((await w.run("list")).stdout, /^review \(t2\), a helper of t1: quiet since .*, told at /);
});

on("one whose turn is over counts while a command of its own runs, reported or not; without one, or with a person above it, it isn't looked at", async (w) => {
  const boss = { parent: "t1" };
  w.agent("t1", { state: "idle" });
  w.agent("t2", { ...boss, state: "done", titles: ["Wait for the log"] });
  w.agent("t3", { ...boss, msg: "1 shell still running", titles: ["Wait for the log"] });
  w.agent("t4", { ...boss, state: "done", runs: ["sh", ["-c", "sh -c 'sleep 600; :' & wait"]] });
  w.agent("t5", { ...boss, state: "done" });
  w.agent("t6", { ...boss, state: "blocked" }); w.agent("t7", { ...boss, state: "error" });
  w.agent("t8", {});
  Object.assign(w.agent("t9", { state: null }), { argv: ["zsh"], foreground: { pid: 1, name: "zsh", argv: ["-zsh"] } });
  w.agent("t10", { parent: "t9" });
  w.agent("t11", { parent: "mini/t4" });
  await new Promise((r) => setTimeout(r, 300));
  await w.look();
  assert.deepEqual(Object.values(w.state().helpers).map((h) => h.a).sort(), ["t2", "t3", "t4"]);
  await w.after(20);
  assert.equal(w.e.got.length, 1);
  assert.match(w.e.got[0].text, /^Herdr: 3 of your helpers have been quiet/);
});

on("one that works isn't reported: a line in its conversation, a word on its screen, what its command prints, a program that computes", async (w) => {
  const { t } = await pair(w), add = w.talks(t);
  await w.after(1);
  const still = async (what) => { await w.after(19); assert.ok(w.helper("t2").quiet > 15 * MIN, `quiet before ${what}`); };
  const moves = async (what) => { await w.after(1); assert.equal(w.helper("t2").quiet, 0, what); };
  await still("a message"); add({ type: "assistant", message: { content: [] } }); await moves("a message");
  await still("a screen"); t.screen += "\n⏺ Found one"; await moves("a screen");
  await still("a sub-agent"); const own = `${w.h}/.claude/projects/-work-acme/11111111-2222-3333-4444-555555555555`; fs.mkdirSync(`${own}/subagents`, { recursive: true }); fs.writeFileSync(`${own}/subagents/agent-a1.jsonl`, "{}\n"); await moves("a sub-agent");
  const out = `${w.h}/tmp/claude-${process.getuid()}/-work-acme/11111111-2222-3333-4444-555555555555/tasks`;
  await still("an output"); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(`${out}/b0.output`, "ok 1\n"); await moves("an output");
  // Its own clock, spinner and footer, and what Claude writes by itself.
  await still("a clock"); t.foot = "5h 44%"; add(...SQUEEZED); fs.writeFileSync(`${own}/subagents/agent-acompact-1.jsonl`, "{}\n"); t.screen = "✻ Conversation compacted"; await w.after(0.9);
  assert.ok(w.helper("t2").quiet > 15 * MIN, "compacted while it rests");
  assert.deepEqual(w.e.got, []);
});

on("a build that computes for half an hour without a word isn't reported, also in a terminal of its own or let go of by what started it", async (w) => {
  const busy = "const e = Date.now() + 1500; while (Date.now() < e); setInterval(() => {}, 1000)", script = `${w.h}/busy.mjs`;
  fs.writeFileSync(script, busy);
  const c = w.agent("t1", { state: "idle" }), t = w.agent("t2", { parent: "t1", runs: ["sh", ["-c", `sleep 600 & wait`]] });
  await w.look(); await w.after(19);
  assert.ok(w.helper("t2").quiet > 15 * MIN);
  // Below the agent.
  t.foreground.pid = w.program("sh", ["-c", `"${process.execPath}" "${script}" & wait`]).pid;
  await new Promise((r) => setTimeout(r, 2000)); await w.after(1);
  assert.equal(w.helper("t2").quiet, 0);
  // In a terminal it started.
  await w.after(19); assert.ok(w.helper("t2").quiet > 15 * MIN);
  const p = w.program(process.execPath, [script]);
  w.e.terminals.set("t3", { address: "t3", state: "live", parent: "t2", created_ms: Date.now(), pid: p.pid, cols: 80, rows: 24, argv: ["node", "busy"], foreground: { pid: p.pid, name: "node", argv: ["node", "busy"] }, status: null, labels: {}, screen: "", line: "" });
  await new Promise((r) => setTimeout(r, 2000)); await w.after(1);
  assert.equal(w.helper("t2").quiet, 0);
  // Let go of, as a build's daemon: only the terminal it began in tells whose it is.
  await w.after(19); assert.ok(w.helper("t2").quiet > 15 * MIN);
  const env = { ...process.env, HC_TERMINAL_ID: "t2", HC_TERMINAL_SOCKET: `${w.h}/e.sock` };
  const pid = Number(execFileSync(process.execPath, ["-e", `const p = require("node:child_process").spawn(process.execPath, [${JSON.stringify(script)}], { detached: true, stdio: "ignore" }); p.unref(); console.log(p.pid)`], { env, encoding: "utf8" }));
  try {
    await new Promise((r) => setTimeout(r, 2000)); await w.after(1);
    assert.equal(w.helper("t2").quiet, 0);
  } finally { process.kill(pid, "SIGKILL"); }
  assert.deepEqual([w.e.got, c.line], [[], ""]);
});

on("two that look at the same moment tell once, and one that comes too early does nothing", async (w) => {
  await pair(w);
  w.later(20);
  await Promise.all([w.look(), w.look(), w.look()]);
  assert.equal(w.e.got.length, 1);
  const { at } = w.state();
  await w.look();
  assert.equal(w.state().at, at);
});

on("expected: nothing more is said until then, also when it goes on and is quiet again; then it's told anew, saying so", async (w) => {
  const { t } = await pair(w);
  await w.after(20);
  const r = await w.run("expected", "review", "--for", "1h");
  assert.match(r.stdout, /^Nothing more is said about review \(t2\) until .*\d\d:\d\d\.\n$/);
  await w.after(30); t.screen += "\nmore"; await w.after(1); await w.after(25);
  assert.equal(w.e.got.length, 1);
  assert.match((await w.run("list")).stdout, /expected until/);
  await w.after(5); await w.after(1);
  assert.equal(w.e.got.length, 2);
  assert.match(w.e.got[1].text, /You said at .*\d\d:\d\d that this wait was expected, until .*\d\d:\d\d: that time is over\./);
  await w.after(5);
  assert.equal(w.e.got.length, 2);
});

on("expected says what's wrong with it", async (w) => {
  await pair(w);
  const says = async (code, re, ...args) => { const r = await w.run(...args); assert.equal(r.code, code, args.join(" ")); assert.match(r.stderr, re); };
  await says(1, /there's no terminal t99 on this computer/, "expected", "t99");
  await says(1, /t1 isn't a helper/, "expected", "t1");
  await says(2, /--for 3d: say it as 30m, 2h/, "expected", "t2", "--for", "3d");
  await says(2, /which helper\?/, "expected");
  await says(2, /usage/, "stop", "t2");
  w.e.terminals.get("t2").state = "finished";
  w.e.list = () => [...w.e.terminals.values()];
  await says(1, /t2 has ended/, "expected", "t2");
  w.set({ "quiet-helpers": false });
  await says(1, /off in Settings > Agents/, "expected", "t2");
});

on("of a helper Herdr only reads: its record and its screen as it stands", async (w) => {
  const { t } = await pair(w);
  await w.after(20); await w.after(1);
  assert.equal(w.e.got.length, 1);
  const its = w.e.calls.filter(([, a]) => a === t.address);
  assert.deepEqual([...new Set(its.map(([m]) => m))], ["terminal.read"]);
  assert.ok(its.every(([, , p]) => p.lines === 0));
  assert.deepEqual([...new Set(w.e.calls.filter(([m]) => m === "terminal.send").map(([, a]) => a))], ["t1"]);
});

on("off in Settings > Agents nothing is looked at or said, and what was known is forgotten", async (w) => {
  await pair(w);
  w.later(20); w.set({ "quiet-helpers": false });
  const n = w.e.calls.length;
  await w.look();
  assert.deepEqual([w.e.calls.length, fs.existsSync(w.file), w.e.got], [n, false, []]);
  assert.match((await w.run("list")).stdout, /off in Settings > Agents/);
  w.set({ "quiet-helpers": true }); await w.look(); await w.after(5);
  assert.deepEqual(w.e.got, []);
});

on("the time in which the Mac slept or nobody looked isn't quiet time, and a start tells nobody at once", async (w) => {
  await pair(w);
  await w.after(19); await w.after(480, { seen: false });
  assert.deepEqual([w.e.got, Math.round(w.helper("t2").quiet / MIN)], [[], 19]);
  await w.after(1);
  assert.equal(w.e.got.length, 1);
  await w.after(30, { seen: false }); await w.after(1);
  assert.equal(w.e.got.length, 1, "the same stretch after a restart");
});

on("an end in the middle of the sending never tells twice", async (w) => {
  await pair(w);
  w.e.breaks = true; await w.after(20); w.e.breaks = false;
  assert.ok(w.helper("t2").told);
  await w.after(1);
  assert.deepEqual(w.e.got, []);
});
