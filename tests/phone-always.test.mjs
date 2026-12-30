// The other always-on agents on a phone: what they found, the presses on it, and Check now (mods/ws-switcher/phone/tasks.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as F from "../mods/ws-switcher/alwaysfacts.js";
import { Taker } from "../mods/ws-switcher/phoneasks.js";
import { filesOf } from "../mods/ws-switcher/phone/askfiles.js";
import { thingWords } from "../mods/ws-settings/phonelists.js";
import { world, finding, until, wait, number, now } from "./phone-tasks-world.mjs";

const w1 = async (t, o, times) => { const w = await world(o); w.times = times; const m = w.start(); t.after(() => w.close()); return { w, m }; };
const REV = now - 3600e3, change = (w, fn) => { const f = F.parseAgentsFile(fs.readFileSync(w.files.agents, "utf8")); fs.writeFileSync(w.files.agents, F.serializeAgentsFile({ ...f, agents: f.agents.map(fn) })); };

test("the agents of a workspace without the assistant, and nothing that came out of a workspace that's off", async (t) => {
  const { w, m } = await w1(t, { findings: [finding("f-1"), finding("f-dark", { source: "site" }), finding("f-over", { handled: { at: now } })] });
  let r = await m.ask("always", { ws: "acme" });
  assert.deepEqual([r.state, r.agents.length, r.agents[0].needs.map((f) => f.id), r.agents[0].over.map((f) => f.id), r.agents[0].can], ["here", 1, ["f-1", "f-dark"], ["f-over"], ["check", "pause"]]);
  assert.deepEqual((await m.ask("always", { ws: "docs" })).agents, [], "the assistant has a page of its own");
  w.off("blog");
  r = await m.ask("always", { ws: "acme" });
  assert.deepEqual([r.agents[0].needs.map((f) => f.id), JSON.stringify(r).includes("dark")], [["f-1"], false]);
  assert.deepEqual([await m.always({ do: "handled", finding: "f-dark", rev: REV }), await m.always({ do: "handled", finding: "f-never", rev: REV })].map((x) => ({ is: x.is, why: x.why, now: x.now })), Array(2).fill({ is: "no", why: "gone", now: undefined }));
  w.off("acme");
  assert.deepEqual([await m.ask("always", { ws: "acme" }), await m.ask("always", { ws: "nowhere" }), await m.always({ do: "pause" })], Array(3).fill({ error: "not_there" }));
  assert.equal(w.agent().paused, false);
});

test("handled and snoozed as they were shown, once, and what changed meanwhile isn't", async (t) => {
  const { w, m } = await w1(t), act = number(), soon = Date.now() + 3 * 3600e3;
  let r = await m.always({ do: "handled", finding: "f-1", rev: REV, act });
  assert.deepEqual([r.is, r.agent.needs.map((f) => f.id), r.agent.over.map((f) => f.id)], ["in", ["f-2"], ["f-1"]]);
  const text = fs.readFileSync(w.files.state, "utf8");
  assert.equal((await m.always({ do: "handled", finding: "f-1", rev: REV, act })).is, "in");
  assert.equal(fs.readFileSync(w.files.state, "utf8"), text);
  r = await m.always({ do: "snooze", finding: "f-2", rev: REV - 1, until: soon });
  assert.deepEqual([r.is, r.why, r.now.needs[0].id], ["no", "changed", "f-2"]);
  assert.equal((await m.always({ do: "snooze", finding: "f-2", rev: REV, until: 5 })).why, "state");
  assert.equal((await m.always({ do: "handled", finding: "f-2" })).why, "changed", "without a rev it isn't known what was shown");
  r = await m.always({ do: "snooze", finding: "f-2", rev: REV, until: soon });
  assert.deepEqual([r.is, r.agent.needs.length, r.agent.later[0].snoozed >= soon - 60000], ["in", 0, true]);
  assert.deepEqual([await m.always({ do: "seen", findings: ["f-2"] }), await m.always({ do: "visit" }), Boolean(w.report().findings["f-2"].seenAt), Boolean(w.report().visitAt)], [{ is: "in" }, { is: "in" }, true, true]);
});

test("paused and resumed, also a watch that was stopped; one that's over, set up, or made anew", async (t) => {
  const { w, m } = await w1(t);
  assert.deepEqual([(await m.always({ do: "pause" })).agent.can, w.agent().paused, (await m.always({ do: "pause" })).is], [["resume"], true, "in"]);
  change(w, (a) => ({ ...a, watches: a.watches.map((x) => ({ ...x, state: "stopped" })) }));
  const r = await m.always({ do: "resume", watch: "w" });
  assert.deepEqual([r.is, r.agent.paused, r.agent.watch, w.agent().watches[0].state], ["in", false, null, "active"]);
  change(w, (a) => ({ ...a, paused: true, watches: a.watches.map((x) => ({ ...x, until: new Date(now - 60000).toISOString() })) }));
  assert.equal((await m.always({ do: "resume" })).why, "ended");
  assert.deepEqual(await m.always({ do: "resume", gen: "g9" }), { is: "no", why: "gone" });
  change(w, (a) => ({ ...a, mode: "setup" }));
  assert.equal((await m.always({ do: "pause" })).why, "setup");
  fs.writeFileSync(w.files.agents, "{");
  assert.deepEqual([(await m.ask("always", { ws: "acme" })).state, (await m.always({ do: "pause" })).why], ["damaged", "damaged"]);
  assert.equal(fs.readFileSync(w.files.agents, "utf8"), "{");
});

test("it ends behind the write, or before it: the file says which", async (t) => {
  for (const [args, before] of [[{ do: "pause" }, false], [{ do: "pause" }, true], [{ do: "snooze", finding: "f-1", rev: REV, until: Date.now() + 9e6 }, false], [{ do: "handled", finding: "f-1", rev: REV }, true]]) {
    const { w, m } = await w1(t), act = number(), { begin } = m.presses;
    m.presses.end = () => {};
    if (before) m.presses.begin = function (...a) { begin.apply(this, a); throw new Error("killed"); };
    await m.always({ ...args, act });
    const next = w.start();
    assert.equal((await next.ask("act_did", { ws: "acme", act })).is, before ? "never" : "in", JSON.stringify([args, before]));
  }
});

test("it was done, and the Mac changed it again before anybody asks: never isn't said", async (t) => {
  const report = (w, fn) => fs.writeFileSync(w.files.state, F.serializeState(fn(w.report())));
  for (const [args, then, before] of [
    [{ do: "pause" }, (w) => change(w, (a) => ({ ...a, paused: false }))],
    [{ do: "handled", finding: "f-1", rev: REV }, (w) => report(w, (s) => ({ ...s, findings: { "f-2": s.findings["f-2"] } }))],
    [{ do: "snooze", finding: "f-1", rev: REV, until: Date.now() + 9e6 }, (w) => report(w, (s) => ({ ...s, findings: { ...s.findings, "f-1": { ...s.findings["f-1"], snoozed: null } } }))],
    [{ do: "pause" }, (w) => change(w, (a) => ({ ...a, name: "Looker" })), true], // it wasn't, but nobody can tell any more
  ]) {
    const { w, m } = await w1(t), act = number(), { begin } = m.presses;
    m.presses.end = () => {};
    if (before) m.presses.begin = function (...a) { begin.apply(this, a); throw new Error("killed"); };
    await m.always({ ...args, act });
    await m.end();
    then(w);
    assert.equal((await w.start().ask("act_did", { ws: "acme", act })).is, "unsure", JSON.stringify([args, before]));
  }
});

test("Check now: nobody there and no file, taken back when nobody takes it, taken once, and off", async (t) => {
  const { w, m } = await w1(t, {}, { taken: 150 }), dir = `${w.on}/acme/watcher/.phone-in`;
  let r = await m.always({ do: "check" });
  assert.deepEqual([r.is, r.why, r.now.id, fs.existsSync(dir)], ["no", "nobody", "watcher", false]);
  w.runner();
  r = await m.always({ do: "check" });
  assert.deepEqual([r.is, r.why, fs.readdirSync(dir)], ["no", "silent", []]);
  // Whoever takes them comes with the assistant's other asks: a stand-in here, by the shared file's own rules.
  const f = filesOf(dir), took = [], taker = new Taker({ ...f, by: () => ({ pid: process.pid }) }).on("agent-check", async (ask) => { took.push([ask.do, ask.agent]); return { is: "in" }; });
  const beat = setInterval(() => taker.look(), 10), act = number();
  t.after(() => clearInterval(beat));
  r = await m.always({ do: "check", act });
  assert.deepEqual([r.is, r.agent.id, took], ["in", "watcher", [["agent-check", { ws: "acme", id: "watcher", gen: "g2" }]]]);
  await m.always({ do: "check", act });
  assert.equal(took.length, 1);
  await until(() => !fs.readdirSync(dir).length);
  await m.always({ do: "pause" });
  assert.equal((await m.always({ do: "check" })).why, "paused");
  fs.writeFileSync(`${w.h}/.herdr/settings.jsonc`, JSON.stringify({ features: { automations: false } }));
  r = await m.always({ do: "check" });
  assert.deepEqual([r.why, r.off], ["off", "automations"]);
});

test("a change on the Mac is heard while a phone follows, and the runner's sign of life isn't one", async (t) => {
  const { w, m } = await w1(t);
  w.runner();
  const first = await m.ask("always", { ws: "acme", follow: true });
  assert.equal(first.runner.by, "runner");
  await wait(20);
  w.runner();
  m.tasks.look();
  await wait(30);
  assert.deepEqual([m.nudges(), (await m.ask("always", { ws: "acme" })).n], [0, first.n]);
  change(w, (a) => ({ ...a, paused: true }));
  m.tasks.look();
  await until(() => m.nudges() === 1);
});

test("each press is a line in Settings, Phone, with the agent's name or the task's title, and nothing of what was found or typed", async (t) => {
  const { w, m } = await w1(t);
  w.runner();
  await m.ask("task_do", { task: "t-1", rev: 3, act: number(), do: "place", ws: "shop" });
  await m.always({ do: "handled", finding: "f-1", rev: REV });
  await m.always({ do: "pause" });
  await m.always({ do: "pause" }); // it was so already
  await m.always({ do: "seen", findings: ["f-2"] });
  const lines = m.file().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.look).map((x) => thingWords(x.look));
  assert.deepEqual(lines, ["Put a task in Shop: Title t-1", "Marked something Watcher found as handled", "Paused Watcher"]);
  assert.equal(thingWords({ what: "agent-resume", on: "Watcher", unsure: true }), "May have resumed Watcher");
  assert.doesNotMatch(m.file(), /Found f-1/);
});
