// The assistant's tasks on a phone: the fence, the presses that count once, and who wins when two write (mods/ws-switcher/phone/tasks.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, row, until, wait, number, put, now, BEN } from "./phone-tasks-world.mjs";
import * as A from "../mods/ws-switcher/assistfacts.js";

const w1 = async (t, o) => { const w = await world(o), m = w.start(); t.after(() => w.close()); return { w, m }; };
const reply = { kind: "reply", state: "needs", why: "reply" }, box = { "mail/x": "Hi" };

test("the fence: nothing of a task in a workspace that's off, or that ran there, is in any answer, and it's gone like one that never was", async (t) => {
  const open = [row("t-1"), row("t-2", { ws: null, why: "which", maybe: ["blog", "acme"] })], dark = [row("t-dark", { ws: "blog", title: "Secret one" }), row("t-ran", { ws: "acme", title: "Secret two", state: "needs", why: "result", run: { ws: "blog", n: 1 } })];
  const { w, m } = await w1(t, { rows: open });
  w.off("blog");
  const clean = await m.ask("tasks", { shown: { suggested: 40 } });
  w.save([...open, ...dark]);
  for (const r of dark) w.body(r);
  const said = await m.ask("tasks", { shown: { suggested: 40 }, follow: true });
  assert.deepEqual(said, clean);
  assert.deepEqual([said.groups.suggested.count, said.groups.needs.count, said.spaces.map((s) => s.ws)], [2, 0, ["acme", "docs", "shop"]]);
  assert.doesNotMatch(JSON.stringify(said), /blog|secret|dark|t-ran/i);
  for (const task of ["t-dark", "t-ran", "t-never"]) {
    assert.deepEqual(await m.ask("task", { task }), { is: "gone" });
    for (const what of ["done", "away", "undo", "place", "reply", "seen"]) assert.deepEqual(await m.do({ task, do: what, ws: "acme", key: "k", text: "a", was: "b" }), { is: "no", why: "gone" }, `${task} ${what}`);
  }
  assert.deepEqual(await m.do({ do: "place", ws: "blog" }).then((r) => [r.is, r.why]), await m.do({ do: "place", ws: "nowhere" }).then((r) => [r.is, r.why]));
  // Another change to one of them: no other number, and no nudge. One to a task that's shown: a nudge.
  m.tasks.look();
  w.save([...open, { ...dark[0], rev: 9, title: "Other" }, dark[1]]);
  m.tasks.look();
  await wait(50);
  assert.deepEqual([(await m.ask("tasks", { shown: { suggested: 40 } })).n, m.nudges()], [clean.n, 0]);
  w.save([{ ...open[0], rev: 4, title: "New" }, open[1], ...dark]);
  m.tasks.look();
  await until(() => m.nudges() === 1);
});

test("the assistant's own workspace off: byte for byte the answer for no assistant", async (t) => {
  const { w, m } = await w1(t);
  const all = async () => JSON.stringify([await m.ask("tasks"), await m.ask("task", { task: "t-1" }), await m.do({ do: "done" }), await m.do({ do: "seen" })]);
  w.off("docs");
  const off = await all();
  w.off();
  fs.rmSync(w.files.assistant);
  assert.equal(off, await all());
  assert.deepEqual(JSON.parse(off), [{ state: "none" }, { error: "not_there" }, { error: "not_there" }, { error: "not_there" }]);
  // Its file damaged: only said while no workspace is off, because nobody can tell whose it was.
  put(w.files.assistant, "{");
  assert.equal((await m.ask("tasks")).state, "damaged");
  w.off("blog");
  assert.deepEqual(await m.ask("tasks"), { state: "none" });
});

test("each press by the Mac's rule: done, back, away, undo, placed, and what isn't as it was shown", async (t) => {
  const { w, m } = await w1(t, { rows: [row("t-1"), row("t-2", { state: "working", run: { ws: "acme", n: 1 } })] });
  let r = await m.do({ do: "done" });
  assert.deepEqual([r.is, r.task.state, r.task.rev, r.task.can], ["in", "done", 4, ["back"]]);
  r = await m.do({ do: "away" });
  assert.deepEqual([r.is, r.why, r.now.rev, r.now.state, JSON.stringify(r).includes("stale")], ["no", "changed", 4, "done", false]);
  assert.equal((await m.do({ do: "back", rev: 4 })).task.state, "suggested");
  assert.equal((await m.do({ do: "away", rev: 5 })).task.state, "away");
  assert.equal((await m.do({ do: "undo", rev: 6 })).task.state, "suggested");
  const { spaces } = await m.ask("tasks"), key = spaces.find((s) => s.ws === "acme").projects.find((p) => p.name === "store").key;
  r = await m.do({ do: "place", rev: 7, ws: "acme", project: key });
  assert.deepEqual([r.is, r.task.ws, r.task.project, w.task("t-1").project], ["in", "acme", "store", `${w.h}/work/acme/store`]);
  assert.deepEqual([(await m.do({ do: "place", rev: 8, ws: "acme", project: "000000000000" })).why, (await m.do({ task: "t-2", do: "done" })).why, (await m.do({ do: "dance" })).why, (await m.do({ do: "back", rev: 8 })).why], ["place", "state", "state", "state"]);
  assert.deepEqual([await m.do({ do: "seen" }), w.task("t-1").seenAt >= now, w.task("t-1").rev], [{ is: "in" }, true, 8]);
  put(w.files.tasks, "{");
  assert.deepEqual([(await m.ask("tasks")).state, await m.do({ do: "done" }).then((x) => [x.is, x.why, typeof x.said])], ["damaged", ["no", "damaged", "string"]]);
  assert.deepEqual(fs.readFileSync(w.files.tasks, "utf8"), "{");
});

test("a reply goes by what it was, not by rev, and one that was changed elsewhere comes back beside it", async (t) => {
  const { w, m } = await w1(t, { rows: [row("t-1", reply)], bodies: { "t-1": { texts: box, reply: { key: "mail/m-t-1", text: "Hello", edited: null, newer: null } } } });
  let r = await m.do({ do: "reply", rev: 1, key: "mail/m-t-1", text: "Hello Robin", was: "Hello" });
  assert.deepEqual([r.is, r.task.draft.text, r.task.draft.edited, r.task.rev, w.textOf("t-1").reply.edited], ["in", "Hello Robin", true, 3, "Hello Robin"]);
  r = await m.do({ do: "reply", key: "mail/m-t-1", text: "Mine", was: "Hello" });
  assert.deepEqual([r.is, r.why, r.now.draft.text], ["no", "changed", "Hello Robin"]);
  assert.deepEqual([(await m.do({ do: "reply", key: "mail/m-t-1", text: "x".repeat(4001), was: "" })).why, (await m.do({ do: "reply", key: "mail/m-t-1", was: "" })).why, (await m.do({ do: "take", key: "mail/none" })).why], ["long", "text", "changed"]);
  const lines = fs.readFileSync(`${m.dir}/sets.jsonl`, "utf8");
  assert.doesNotMatch(lines, /Hello|Mine/, "nothing that was typed is in the list of presses");
});

test("the file moves between read and write: nothing of the other's is lost, whoever moved it", async (t) => {
  const { w, m } = await w1(t, { rows: [row("t-1"), row("t-2")] });
  // Somebody writes without the lock, right behind the press's own read, once.
  const io = m.tasks.io.bind(m.tasks);
  let moved = 0;
  m.tasks.io = (file, before) => { const x = io(file, before), { writeTextFile } = x; return { ...x, writeTextFile: (f, ...a) => { if (f === file && !moved++) w.save([row("t-1"), row("t-2", { rev: 9, title: "Theirs" })]); return writeTextFile(f, ...a); } }; };
  assert.equal((await m.do({ do: "done" })).is, "in");
  assert.deepEqual([moved, w.task("t-1").state, w.task("t-2").title], [2, "done", "Theirs"]);
  // The very task it's about: it changed, and nothing is written.
  moved = 0;
  m.tasks.io = (file, before) => { const x = io(file, before), { writeTextFile } = x; return { ...x, writeTextFile: (f, ...a) => { if (f === file && !moved++) w.save([row("t-1", { rev: 7, title: "Asks now" })]); return writeTextFile(f, ...a); } }; };
  w.save([row("t-1")]);
  const r = await m.do({ do: "done" });
  assert.deepEqual([r.why, r.now.title, w.task("t-1").state], ["changed", "Asks now", "suggested"]);
  m.tasks.io = io;
});

test("two presses at once, of two phones: one counts and the other hears that it changed", async (t) => {
  const { w, m } = await w1(t), other = m.other(), ask = (l, what, phone) => m.reads.gate.run(phone, { call: "task_do", id: 900, task: "t-1", rev: 3, act: number(), do: what }, l).then(() => l.said.find((o) => o.re === 900).ok);
  const [a, b] = await Promise.all([ask(m.line, "done", m.phones[0]), ask(other, "away", BEN)]);
  assert.deepEqual([a, b].map((r) => r.why ?? r.is).sort(), ["changed", "in"]);
  assert.equal(w.task("t-1").rev, 4);
});

test("switched off while it waits for the lock: gone or not there, and nothing is written", async (t) => {
  const { w, m } = await w1(t), lock = `${w.on}/docs/.lock`, was = fs.readFileSync(w.files.tasks, "utf8");
  const held = async (off) => { fs.mkdirSync(lock); fs.writeFileSync(`${lock}/at`, `${Math.floor(Date.now() / 1000)}\n`); const p = m.do({ do: "done" }); await wait(150); w.off(off); fs.rmSync(lock, { recursive: true }); const r = await p; w.off(); return r; };
  assert.deepEqual(await held("acme"), { is: "no", why: "gone" });
  assert.deepEqual(await held("docs"), { error: "not_there" });
  assert.equal(fs.readFileSync(w.files.tasks, "utf8"), was);
  assert.doesNotMatch(m.file(), /begun/);
});

test("it ends between the write and its last line: it counted, once; before the write: never", async (t) => {
  const { w, m } = await w1(t), act = number(), press = { do: "done", act };
  // The program is gone right after the write: no last line, no answer.
  m.presses.end = () => {};
  await m.do(press);
  assert.match(m.file(), /begun/);
  assert.doesNotMatch(m.file(), /"state":"in"/);
  await m.end();
  let next = w.start();
  let r = await next.ask("act_did", { ws: "docs", act });
  assert.deepEqual([r.is, r.task.state, r.task.rev], ["in", "done", 4]);
  const text = fs.readFileSync(w.files.tasks, "utf8");
  assert.deepEqual([(await next.do(press)).is, fs.readFileSync(w.files.tasks, "utf8") === text], ["in", true]);
  // And right before it.
  const second = number(), begin = next.presses.begin;
  next.presses.end = () => {};
  next.presses.begin = function (...a) { begin.apply(this, a); throw new Error("killed"); };
  await next.do({ do: "back", rev: 4, act: second });
  await next.end();
  next = w.start();
  r = await next.ask("act_did", { ws: "docs", act: second });
  assert.deepEqual([r, w.task("t-1").state], [{ is: "never" }, "done"]);
});

test("a reply that was written, and put back on the Mac before anybody asks: never isn't said", async (t) => {
  for (const [before, want] of [[false, "unsure"], [true, "never"]]) {
    const { w, m } = await w1(t, { rows: [row("t-1", reply)], bodies: { "t-1": { texts: box, reply: { key: "mail/m-t-1", text: "Hello", edited: null, newer: null } } } }), act = number(), { begin } = m.presses;
    m.presses.end = () => {};
    if (before) m.presses.begin = function (...a) { begin.apply(this, a); throw new Error("killed"); };
    await m.do({ do: "reply", key: "mail/m-t-1", text: "Hello Robin", was: "Hello", act });
    await m.end();
    if (!before) { const r = { ...w.task("t-1"), body: 3 }; w.save([r]); w.body(r, { texts: box, reply: { key: "mail/m-t-1", text: "Hello", edited: null, newer: null } }); }
    assert.equal((await w.start().ask("act_did", { ws: "docs", act })).is, want);
  }
});

test("what's kept beside a no is asked anew: a task that went dark since isn't in it", async (t) => {
  const { w, m } = await w1(t), act = number();
  assert.equal((await m.do({ do: "done", rev: 2, act })).now.title, "Title t-1");
  w.off("acme");
  assert.deepEqual(await m.ask("act_did", { ws: "docs", act }), { is: "no", why: "changed", now: null });
  assert.deepEqual(await m.do({ do: "done", rev: 2, act }), { is: "no", why: "changed", now: null });
});

test("a task's projects lie under a folder of one that's off: neither shown nor pressed", async (t) => {
  const { w, m } = await w1(t);
  w.save([row("t-1", { ws: "acme", project: `${w.h}/work/blog/site` })]);
  assert.equal((await m.ask("task", { task: "t-1" })).is, "here");
  w.off("blog");
  assert.deepEqual([await m.ask("task", { task: "t-1" }), await m.do({ do: "done" })], [{ is: "gone" }, { is: "no", why: "gone" }]);
  assert.equal(A.parseTasks(fs.readFileSync(w.files.tasks, "utf8")).tasks["t-1"].state, "suggested");
});
