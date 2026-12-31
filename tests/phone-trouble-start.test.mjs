// Handing a trouble to a new agent, from a phone: a start's `hand` (phone/start.js, phone/trouble.js). It's taken before the engine is asked, given back
// when nothing runs, and kept while nobody can tell.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BEN, endAll, mac, number, until } from "./phone-code-world.mjs";
import { Streams } from "./phone-back-world.mjs";
import { KEY, there as world } from "./phone-trouble-world.mjs";

after(endAll);
const WHAT = ["checks", "conflicts"], TIMES = { answer: 2000, early: 300, looks: 1500, each: 50 };
const there = (o) => world({ starting: { times: TIMES }, ...o });
const card = (w, m, more = "") => { w.put(".herdr/workspaces/acme/tasks/shp-1.md", `---\nid: SHP-1\ntitle: The cart\nstatus: review\npr: https://github.com/acme/shop/pull/12\n${more}---\nIts words.\n`); m.worker.reads.cards.touch("acme"); };
const read = (w) => fs.readFileSync(`${w.h}/.herdr/workspaces/acme/tasks/shp-1.md`, "utf8");
// How a start ends: a busy Mac says that it's running first.
const goes = async (m, { act, more }, o) => { const r = await m.ask("start", more, o); return r.is === "running" ? ended(m, act, o) : r; };
const ended = async (m, act, o) => until(async () => { const r = await m.ask("start_did", { act }, o); return r.is !== "running" && r; }, 9000);

test("a new agent starts with the words that were shown, has the trouble from then on, and its card names it", async () => {
  const { w, m, look, begin, book, hand } = await there();
  card(w, m, "terminal: t99\n");
  const l = await look(WHAT);
  assert.deepEqual([l.how, l.to.new.who], ["start", "agent claude"]);
  const s = await begin(l, WHAT, { task: `${l.text}\n\nMind the totals.` }), { act, more } = s, r = await goes(m, s);
  assert.equal(r.is, "in", JSON.stringify(r));
  assert.equal(m.engine.runs.length, 1);
  assert.equal(fs.realpathSync(m.engine.runs[0].cwd), fs.realpathSync(w.cart));
  const [t] = m.engine.list(), { rec } = await until(async () => { const x = await book.of(KEY); return x.rec.state === "handed" && x; });
  assert.deepEqual([rec.by, rec.act, rec.terminal, rec.made, rec.agent, rec.kinds, rec.card], ["phone", act, t.address, t.created_ms, "claude", WHAT, "SHP-1"]);
  await until(() => read(w).includes(`terminal: ${t.address}`));
  assert.match(read(w), /status: review/);
  assert.deepEqual([(await look(WHAT)).how, (await hand()).session], ["has", t.address]);
  // The same press again is the same start, and another one hears whose it is.
  assert.equal((await m.ask("start", more)).is, "in");
  const next = await begin({ ...l }, WHAT), no = await goes(m, next);
  assert.deepEqual([no.is, no.why, no.hand?.session, m.engine.runs.length], ["no", "taken", t.address, 1]);
});

test("somebody has it by now, it's another trouble by now, or the task isn't its words: nothing starts, and nothing is taken", async () => {
  const { w, m, look, begin, book, rec, agent } = await there(), l = await look(WHAT), starts = async (o) => goes(m, await begin(l, WHAT, o));
  assert.equal((await starts({ task: "Something else." })).why, "text");
  const other = m.worker.trees && (await m.ask("starts")).place;
  let r = await starts({ at: other });
  assert.deepEqual([r.why, r.now?.how], ["changed", "start"]);
  w.gh.pull(12, { mergeable: "MERGEABLE" });
  r = await starts();
  assert.deepEqual([r.why, r.now.what], ["changed", ["checks"]]);
  w.gh.pull(12, { mergeable: "CONFLICTING" });
  assert.equal(await book.of(KEY), null);
  await book.take(rec(null, { state: "starting" }), () => false);
  r = await starts();
  assert.deepEqual([r.why, r.hand.from, r.hand.state], ["taken", "mac", "starting"]);
  await book.drop((await book.of(KEY)).rec);
  const x = await agent(w.cart, "idle", "claude");
  assert.deepEqual([(await starts()).now?.how, m.engine.runs.length, await book.of(KEY)], ["tell", 0, null]);
  await m.says(x, "working");
  assert.deepEqual([(await starts()).why, m.engine.runs.length], ["taken", 0]);
});

test("an agent that comes while the start is under way: nothing starts, and it's given back", async () => {
  const { w, m, look, begin, book, agent } = await there(), l = await look(WHAT), s = await begin(l, WHAT), { starts } = m.worker, { one } = starts;
  starts.one = async function (...a) { await agent(w.cart, "working", "codex"); return one.apply(this, a); };
  const r = await goes(m, s);
  assert.deepEqual([r.is, r.why, r.hand?.state, m.engine.runs.length, await book.of(KEY)], ["no", "taken", "works", 0, null]);
});

test("the start is none: the engine says no, or its agent ends at once. The trouble and its card are free again", async () => {
  const { w, m, look, begin, book } = await there();
  card(w, m, "terminal: t99\n");
  let l = await look(WHAT), s = await begin(l, WHAT);
  m.engine.answers = "refuse";
  assert.equal((await goes(m, s)).is, "no");
  assert.equal(await book.of(KEY), null);
  m.engine.answers = "ok";
  m.engine.plays = (t) => setTimeout(() => m.engine.ends(t, 1, "claude: not signed in"), 100);
  s = await begin(l = await look(WHAT), WHAT);
  await m.ask("start", s.more);
  assert.equal((await ended(m, s.act)).is, "no");
  assert.deepEqual([await book.of(KEY), read(w).includes("terminal: t99"), m.engine.runs.length], [null, true, 2]);
  m.engine.plays = () => {};
  s = await begin(await look(WHAT), WHAT);
  assert.equal((await goes(m, s)).is, "in");
});

test("whether it runs can't be told: it stays taken, for the next program too, and whoever turns up by then has it", async () => {
  const { w, m, look, begin, book } = await there(), l = await look(WHAT), s = await begin(l, WHAT);
  m.engine.answers = "lost";
  await m.ask("start", s.more);
  assert.equal((await ended(m, s.act)).is, "unsure");
  const { rec } = await book.of(KEY);
  assert.deepEqual([rec.act, rec.state], [s.act, "starting"]);
  assert.deepEqual([(await goes(m, await begin(l, WHAT))).why, m.engine.runs.length], ["taken", 1]);
  await m.end();
  const next = await mac(w, { Engine: Streams }), t = next.worker.troubles;
  await next.ask("sessions");
  const looks = () => { t.looked = 0; t.tick(); return t.looking; };
  await looks();
  assert.equal((await book.of(KEY)).rec.state, "starting");
  const x = next.engine.add(m.engine.runs[0]);
  await until(() => next.worker.reads.engine.terminals.has(x.address));
  await looks();
  assert.deepEqual([(await book.of(KEY)).rec.terminal, (await book.of(KEY)).rec.state], [x.address, "handed"]);
});

test("the program ended in the middle: what its start had taken is given back by the next one, unless that start may still be under way", async () => {
  const { m, book, rec } = await there(), t = m.worker.troubles, looks = () => { t.left = true; t.looked = 0; t.tick(); return t.looking; };
  const left = (more) => rec(null, { by: "phone", state: "starting", act: number(), ...more });
  await book.take(left(), () => false);
  await looks();
  assert.ok(await book.of(KEY));
  assert.equal(t.left, true);
  await book.take(left({ at: Date.now() - 20000 }), () => true);
  await looks();
  assert.deepEqual([await book.of(KEY), t.left], [null, false]);
});

test("two phones start one at once: one agent", async () => {
  const { m, look, begin } = await there(), l = await look(WHAT), a = await begin(l, WHAT), b = await begin(l, WHAT, { phone: BEN });
  const both = await Promise.all([goes(m, a), goes(m, b, { who: BEN, l: m.line() })]);
  assert.deepEqual([both.map((r) => r.why ?? r.is).sort(), m.engine.runs.length], [["in", "taken"], 1], JSON.stringify(both));
});
