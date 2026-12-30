// Quiet helpers (herdr-ws-quiet): told once however many look, the answer "expected", the switch, and time in which nobody looked.
import assert from "node:assert/strict";
import fs from "node:fs";
import { MIN, on, pair } from "./quiet-world.mjs";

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
