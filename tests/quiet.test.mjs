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
  const busy = "while (process.cpuUsage().user < 1e6); require('node:fs').writeFileSync(process.argv[2], ''); setInterval(() => {}, 1000)", script = `${w.h}/busy.cjs`, burnt = async (name) => { for (let i = 0; i < 400 && !fs.existsSync(`${w.h}/${name}`); i++) await new Promise((r) => setTimeout(r, 50)); };
  fs.writeFileSync(script, busy);
  const c = w.agent("t1", { state: "idle" }), t = w.agent("t2", { parent: "t1", runs: ["sh", ["-c", `sleep 600 & wait`]] });
  await w.look(); await w.after(19);
  assert.ok(w.helper("t2").quiet > 15 * MIN);
  // Below the agent.
  t.foreground.pid = w.program("sh", ["-c", `"${process.execPath}" "${script}" "${w.h}/one" & wait`]).pid;
  await burnt("one"); await w.after(1);
  assert.equal(w.helper("t2").quiet, 0);
  // In a terminal it started.
  await w.after(19); assert.ok(w.helper("t2").quiet > 15 * MIN);
  const p = w.program(process.execPath, [script, `${w.h}/two`]);
  w.e.terminals.set("t3", { address: "t3", state: "live", parent: "t2", created_ms: Date.now(), pid: p.pid, cols: 80, rows: 24, argv: ["node", "busy"], foreground: { pid: p.pid, name: "node", argv: ["node", "busy"] }, status: null, labels: {}, screen: "", line: "" });
  await burnt("two"); await w.after(1);
  assert.equal(w.helper("t2").quiet, 0);
  // Let go of, as a build's daemon: only the terminal it began in tells whose it is.
  await w.after(19); assert.ok(w.helper("t2").quiet > 15 * MIN);
  const env = { ...process.env, HC_TERMINAL_ID: "t2", HC_TERMINAL_SOCKET: `${w.h}/e.sock` };
  const pid = Number(execFileSync(process.execPath, ["-e", `const p = require("node:child_process").spawn(process.execPath, [${JSON.stringify(script)}, ${JSON.stringify(`${w.h}/three`)}], { detached: true, stdio: "ignore" }); p.unref(); console.log(p.pid)`], { env, encoding: "utf8" }));
  try {
    await burnt("three"); await w.after(1);
    assert.equal(w.helper("t2").quiet, 0);
  } finally { process.kill(pid, "SIGKILL"); }
  assert.deepEqual([w.e.got, c.line], [[], ""]);
});

on("a run of many short programs without a word isn't reported, nor stepped up; a loop that polls is", async (w) => {
  delete w.env.HERDR_QUIET_STEPS; // the close look as it is
  const script = `${w.h}/short.cjs`; fs.writeFileSync(script, "const e = process.cpuUsage().user + 250000; while (process.cpuUsage().user < e);");
  w.agent("t1", { state: "idle" });
  w.agent("t2", { parent: "t1", name: "suite", msg: "Running sh run-tests.sh", runs: ["sh", ["-c", `sh -c 'while :; do "${process.execPath}" "${script}"; done' & wait`]] });
  w.agent("t3", { parent: "t1", name: "polls", runs: ["sh", ["-c", `sh -c 'until grep -q PASSED "${w.file}.none" 2>/dev/null; do sleep 1; done' & wait`]] });
  await new Promise((r) => setTimeout(r, 500));
  await w.look(); await w.after(20);
  assert.deepEqual(w.e.got.map((x) => [x.to, /your helper polls \(t3\)/.test(x.text)]), [["t1", true]]);
  assert.deepEqual([w.helper("t2").quiet, w.helper("t2").due, w.helper("t3").told > 0], [0, null, true]);
});

on("a helper so new that the engine doesn't know its program yet, or one that ends during the look, doesn't stop the look for the others", async (w) => {
  await pair(w);
  const young = w.agent("t3", { parent: "t1", name: "new" }), gone = w.agent("t4", { parent: "t1", name: "gone" });
  young.foreground = null; // no program, and no file of Claude's to look for
  w.e.onRead = (x) => (x === gone ? "gone" : null);
  await w.after(20);
  assert.deepEqual(w.e.got.map((x) => /your helper review \(t2\)/.test(x.text)), [true]);
  assert.deepEqual(Object.values(w.state().helpers).map((h) => h.a), ["t2", "t3", "t4"]);
});

on("a wrong entry in its file is dropped and the look goes on", async (w) => {
  await pair(w);
  const bad = w.agent("t3", { parent: "t1", name: "build" }), key = `t3@${bad.created_ms}`;
  await w.after(1); w.later(20);
  const s = w.state(); s.helpers[key] = { a: "t3", up: [null] }; s.helpers.x = null; fs.writeFileSync(w.file, JSON.stringify(s));
  await w.look();
  assert.deepEqual([w.helper("t3").quiet, w.helper("t3").up.map((x) => x.a), w.e.got.length], [0, ["t1"], 1]);
});
