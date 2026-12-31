// Quiet helpers: how the message gets into a coordinator (herdr-ws-quiet). Never into somebody's half-typed text, a question or a
// shell, never twice, and not when the helper went on.
import assert from "node:assert/strict";
import fs from "node:fs";
import { on, pair } from "./quiet-world.mjs";

on("a coordinator in a turn hears of it after the turn; one that sits in hc wait hears at once", async (w) => {
  const { c } = await pair(w, {}, { state: "working", msg: "Running git status" });
  await w.after(20); await w.after(1);
  assert.deepEqual(w.e.got, []);
  w.says(c, "done"); await w.after(1);
  assert.equal(w.e.got.length, 1);
  assert.match(w.e.got[0].text, /, 22 minutes: /);
});
on("in hc wait", async (w) => {
  const bin = `${w.h}/bin`; fs.mkdirSync(bin); fs.writeFileSync(`${bin}/hc`, "#!/bin/sh\nexec sleep 600\n", { mode: 0o755 });
  await pair(w, {}, { state: "working", msg: "Running hc wait --children all", runs: ["sh", ["-c", `perl -e '$0 = "hc wait --children all"; sleep 600' & wait`]] });
  await new Promise((r) => setTimeout(r, 300));
  await w.after(20);
  assert.equal(w.e.got.length, 1);
});

on("somebody's half-typed text is neither sent nor lost: the message waits until the line is empty", async (w) => {
  const { c } = await pair(w);
  c.line = "wait, first look at the";
  await w.after(20); await w.after(1);
  assert.deepEqual([w.e.got, c.line], [[], "wait, first look at the"]);
  // The line is empty at the look, and somebody begins to type before the message is in: it's called back.
  c.line = ""; c.typing = true;
  await w.after(1);
  assert.deepEqual([w.e.got, w.helper("t2").told], [[], null]);
  c.typing = false; await w.after(1);
  assert.deepEqual(w.e.got.map((x) => x.text.slice(0, 6)), ["Herdr:"]);
});

on("nothing is typed into a coordinator that asks, has failed, or has left its shell behind, nor into one whose line can't be read", async (w) => {
  const { c } = await pair(w);
  w.later(20); w.says(c, "blocked"); await w.look();
  w.says(c, "error"); await w.after(1);
  w.ends(c); await w.after(1);
  assert.deepEqual(w.e.got, []);
});
on("a line that can't be read", async (w) => {
  await pair(w, {}, { app: "opencode" });
  await w.after(20);
  assert.deepEqual(w.e.calls.filter(([m]) => m === "terminal.send"), []);
});

on("one that ends between the look at its line and the message gets nothing: its shell would run it", async (w) => {
  const { c } = await pair(w, {}, { state: "done" });
  let n = 0;
  w.e.onLook = (t) => { if (t === c && ++n === 2) w.ends(c); };
  await w.after(20);
  assert.deepEqual([n, w.e.calls.filter(([m]) => m === "terminal.send"), w.helper("t2").told, w.helper("t2").why], [2, [], null, "it has ended"]);
});
on("the engine is given the word it was seen with, which it checks as it types; there's none for done", async (w) => {
  const { c, t } = await pair(w), only = () => w.e.calls.filter(([m]) => m === "terminal.send").map(([, , p]) => p.if ?? null);
  await w.after(20); w.says(c, "working", "1 shell still running"); t.screen += "\na"; await w.after(1); await w.after(20); w.says(c, "done"); t.screen += "\nb"; await w.after(1); await w.after(20);
  assert.deepEqual(only(), ["idle", "working", null]);
});

on("helpers that go quiet together come in one message, also a minute apart", async (w) => {
  await pair(w);
  await w.after(1);
  w.agent("t3", { parent: "t1", name: "build", titles: ["Build\u001b[31m it\nall"] }); w.agent("t4", { parent: "t1", name: "docs" });
  await w.after(0.9);
  await w.after(19); w.e.terminals.get("t4").screen = "⏺ Written"; await w.after(1); await w.after(1);
  assert.equal(w.e.got.length, 1);
  assert.match(w.e.got[0].text, /^Herdr: 2 of your helpers have been quiet, .* review \(t2\), quiet since .* build \(t3\), quiet since .*, waits for a background command: "Build \[31m it all"\. Look: hc read --lines 60 <address>\./);
});

on("one that goes on just before the message isn't told of", async (w) => {
  const { t } = await pair(w);
  let n = 0;
  w.e.onRead = (x) => { if (x === t && ++n === 2) t.screen = "⏺ The suite passed"; };
  await w.after(20);
  assert.deepEqual([w.e.got, w.helper("t2").quiet, w.helper("t2").told], [[], 0, null]);
});

on("one that hangs in a command of its own is told of while a helper under it works or is expected", async (w) => {
  w.agent("t1", { state: "idle" }); w.agent("t2", { parent: "t1", name: "mid", msg: "Running npm test" });
  const a = w.agent("t3", { parent: "t2", name: "a" }); w.agent("t4", { parent: "t2", name: "dev", msg: "1 shell still running", titles: ["npm run dev"] });
  await w.look(); await w.run("expected", "t4", "--for", "24h");
  await w.after(19); a.screen += "\na step"; await w.after(1);
  assert.deepEqual(w.e.got.map((x) => [x.to, /helper mid \(t2\).*a command: "npm test"/.test(x.text)]), [["t1", true]]);
});
on("one that sits in hc wait isn't, while that helper works", async (w) => {
  w.agent("t1", { state: "idle" }); w.agent("t2", { parent: "t1", name: "mid", msg: "Running hc wait --children all", runs: ["sh", ["-c", `perl -e '$0 = "hc wait --children all"; sleep 600' & wait`]] });
  const a = w.agent("t3", { parent: "t2", name: "a" });
  await new Promise((r) => setTimeout(r, 300));
  await w.look(); await w.after(19); a.screen += "\na step"; await w.after(1); a.screen += "\nanother"; await w.after(1);
  assert.deepEqual([w.e.got, w.helper("t2").quiet], [[], 0]);
});

on("quiet, at work, quiet again: a new message after 20 new minutes", async (w) => {
  const { t } = await pair(w);
  await w.after(20); t.screen = "⏺ Going on"; await w.after(5); await w.after(19);
  assert.equal(w.e.got.length, 1);
  await w.after(1);
  assert.equal(w.e.got.length, 2);
});

on("one that waits for a helper of its own isn't quiet while that one works, asks or is quiet itself", async (w) => {
  w.agent("t1", { state: "idle" }); const mid = w.agent("t2", { parent: "t1", msg: "1 shell still running", titles: ["hc wait"] }), low = w.agent("t3", { parent: "t2", name: "low" });
  await w.look(); w.says(mid, "idle"); mid.records = {}; await w.after(20);
  assert.deepEqual(w.e.got.map((x) => [x.to, /low \(t3\)/.test(x.text)]), [["t2", true]]);
  mid.records = { b: { state: "working", title: "hc wait" } }; w.says(mid, "working", "1 shell still running"); w.says(low, "blocked");
  await w.after(1); await w.after(20);
  assert.equal(w.e.got.length, 1);
  w.says(low, "done"); await w.after(20); await w.after(1);
  assert.deepEqual(w.e.got.slice(1).map((x) => x.to), ["t1"]);
});

on("the engine goes away in the middle of a look: what was known stays, and nobody is told twice of the same quiet", async (w) => {
  await pair(w);
  await w.after(20);
  assert.equal(w.e.got.length, 1);
  const before = w.helper("t2");
  w.later(1);
  const quiet = w.helper("t2").quiet;
  w.e.onRead = () => "cut";
  assert.notEqual((await w.run("look")).code, 0);
  assert.equal(w.helper("t2").quiet, quiet, "the time it was quiet for is still there");
  assert.ok(w.helper("t2").told !== null && before.told !== null);
  w.e.onRead = () => {};
  await w.look();
  await w.after(5);
  assert.equal(w.e.got.length, 1);
});
