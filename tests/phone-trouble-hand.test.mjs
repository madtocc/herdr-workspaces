// Handing a trouble to the agent that's there, from a phone (phone/trouble.js trouble_hand): once, to the one that was shown, or not at all.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { BEN, endAll, number, until } from "./phone-code-world.mjs";
import { KEY, there } from "./phone-trouble-world.mjs";

after(endAll);
const WHAT = ["checks", "conflicts"];

test("the free agent gets the words that were shown, once, and has it from then on", async () => {
  const { w, m, agent, look, press, book, hand } = await there(), x = await agent(w.cart, "idle", "claude"), l = await look(WHAT), act = number();
  assert.equal(l.how, "tell");
  const r = await press(l, WHAT, { act });
  assert.deepEqual([r.is, r.hand?.session, r.hand?.state, r.hand?.from, r.hand?.kinds], ["in", x.address, "told", "phone", WHAT], JSON.stringify(r));
  assert.deepEqual(m.engine.got.map((g) => [g.to, g.text.trim()]), [[x.address, l.text]]);
  assert.deepEqual([(await press(l, WHAT, { act })).is, (await m.did(act)).is, m.engine.got.length], ["in", "in", 1]);
  const { rec } = await book.of(KEY);
  assert.deepEqual([rec.by, rec.state, rec.act, rec.made], ["phone", "sent", act, x.created_ms]);
  assert.deepEqual([(await press(l, WHAT)).why, (await look(WHAT)).how, m.engine.got.length], ["taken", "has", 1]);
  assert.equal((await hand()).session, x.address);
});

test("another text, another agent or none any more: nothing is typed, and it's shown anew", async () => {
  const { w, m, agent, look, press, book } = await there(), x = await agent(w.cart, "idle", "claude"), l = await look(WHAT);
  w.gh.pull(12, { mergeable: "MERGEABLE" });
  let r = await press(l, WHAT);
  assert.deepEqual([r.is, r.why, r.now.what], ["no", "changed", ["checks"]]);
  w.gh.pull(12, { mergeable: "CONFLICTING" });
  m.engine.quits(x);
  await until(() => !m.worker.reads.engine.terminals.get(x.address).status);
  r = await press(l, WHAT);
  assert.deepEqual([r.why, r.now.how], ["changed", "start"]);
  await agent(w.cart, "idle", "codex");
  assert.equal((await press(l, WHAT)).why, "changed");
  assert.deepEqual([m.engine.got, m.engine.keys, await book.of(KEY)], [[], [], null]);
});

test("an agent in a turn or asking has it, and one with a person's words in its line isn't typed into: the record goes", async () => {
  const { w, m, agent, look, press, book } = await there(), x = await agent(w.cart, "idle", "claude"), l = await look(WHAT);
  for (const state of ["blocked", "working"]) { await m.says(x, state); const r = await press(l, WHAT); assert.deepEqual([r.why, r.hand.state], ["taken", state === "working" ? "works" : "asks"]); }
  await m.says(x, "idle");
  x.line = "my own words";
  const r = await press(l, WHAT);
  assert.deepEqual([r.is, r.why, x.line, await book.of(KEY)], ["no", "busy", "my own words", null]);
});

test("whether it went in can't be told: unsure, the record stays, nobody else gets it, and it's in once its agent works", async () => {
  const { w, m, agent, look, press, book } = await there(), x = await agent(w.cart, "idle", "claude"), l = await look(WHAT), act = number();
  m.engine.onEnter = () => { for (const s of m.engine.socks) s.destroy(); };
  m.worker.troubles.types = ((types) => async function (...a) { await types.apply(this, a); return null; })(m.worker.troubles.types);
  assert.equal((await press(l, WHAT, { act })).is, "unsure");
  assert.equal((await book.of(KEY)).rec.act, act);
  await until(() => m.worker.reads.engine.state === "running", 15000);
  assert.deepEqual([(await press(l, WHAT)).why, m.engine.got.length], ["taken", 1]);
  await m.says(x, "working");
  assert.deepEqual([(await m.did(act)).is, m.engine.got.length], ["in", 1]);
});

test("two phones at once: one is told, the other hears whose it is; a workspace switched off right before gets nothing", async () => {
  const { w, m, agent, look, press, book } = await there();
  await agent(w.cart, "idle", "claude");
  const l = await look(WHAT), both = await Promise.all([press(l, WHAT), press(l, WHAT, {}, { who: BEN, l: m.line() })]);
  assert.deepEqual([both.map((r) => r.why ?? r.is).sort(), m.engine.got.length], [["in", "taken"], 1]);
  await book.drop((await book.of(KEY)).rec);
  const { takes } = m.worker.troubles;
  m.worker.troubles.takes = async function (...a) { const r = await takes.apply(this, a); w.off("acme"); return r; };
  await press(l, WHAT);
  assert.deepEqual([m.engine.got.length, await book.of(KEY)], [1, null]);
});
