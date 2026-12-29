// What a phone started, or went on with, in Settings > Phone's list: one line for each that counts, none for one that was no
// start, and never the task (phone/presses.js, phone/looked.js, ws-settings/phonelists.js).
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ANN, BEN, StandIn, home, mac, number, until } from "./phone-start-world.mjs";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Looked, read, MOST } from "../mods/ws-switcher/phone/looked.js";
import { kept, didView } from "../mods/ws-settings/phonelists.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

const HOMES = { all: () => [{ id: "acme", name: "Acme" }] };
// The presses and the list as the Mac's part has them, on the files of one folder. Again on the same folder: after a restart.
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "start-list-")); ends.push(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
function list(dir = folder(), phones = [ANN, BEN], now = Date.now) {
  const looked = new Looked({ file: `${dir}/looked.json`, homes: HOMES, now });
  looked.start();
  ends.push(() => looked.stop());
  const presses = new Presses({ file: `${dir}/sets.jsonl`, gate: { looked }, phones: () => phones, now });
  return { dir, looked, presses, things: () => read(`${dir}/looked.json`).things };
}
const LOOK = { what: "start", on: "reviewer", how: "web" };
// One press up to where it's begun, then what's given. Answers what it's waiting with, so a test says how it ends.
async function press({ presses }, { look = LOOK, act = number(), phone = ANN.id, ws = "acme" } = {}) {
  let ends_, begun;
  const at = new Promise((r) => { begun = r; });
  const done = presses.once({ act, phone, ws, what: "start" }, ["start", act], (x) => { presses.begin(x, { was: null, to: null, look }); begun(); return new Promise((r) => { ends_ = r; }); });
  await at;
  return { act, done, end: (r) => { ends_(r); return done; } };
}
const IN = { is: "in", now: { id: "t1", made: 1 } };
const words = (things, phones = [ANN, BEN]) => didView([], { things: kept(JSON.stringify({ v: 1, things, stretches: [] })).things, phones, now: Date.now(), most: 100 }).days.flatMap((d) => d.rows);

describe("the line of a start", () => {
  test("from the moment it's begun nobody can be sure, and once it counted it's one sure line", async () => {
    const l = list(), p = await press(l);
    assert.deepEqual(l.things().map((e) => [e.what, e.on, e.how, e.unsure, e.n]), [["start", "reviewer", "web", true, p.act]]);
    assert.equal(words(l.things())[0].what, "May have started reviewer in web");
    await p.end(IN);
    const [e, ...more] = l.things();
    assert.deepEqual([more, { ...e, at: 0 }], [[], { at: 0, phone: ANN.id, name: ANN.name, what: "start", ws: "acme", place: "Acme", on: "reviewer", how: "web", n: p.act }]);
    assert.deepEqual(words(l.things()).map((r) => [r.what, r.place, r.ws, r.phone, r.without]), [["Started reviewer in web", "Acme", "acme", ANN.name, null]]);
  });

  test("one that was no start has no line, and the others stay", async () => {
    const l = list(), a = await press(l);
    await a.end(IN);
    const b = await press(l);
    assert.equal(l.things().length, 2);
    await b.end({ is: "no", why: "ended" });
    assert.deepEqual(l.things().map((e) => e.n), [a.act]);
    // The same number from another phone is another start.
    const c = await press(l, { act: a.act, phone: BEN.id });
    await c.end({ is: "no", why: "signin" });
    assert.deepEqual(l.things().map((e) => [e.n, e.phone]), [[a.act, ANN.id]]);
  });

  test("after a restart it's there once, and one that was no start doesn't come back", async () => {
    const l = list(), a = await press(l), b = await press(l);
    await a.end(IN);
    await b.end({ is: "no", why: "ended" });
    const again = list(l.dir);
    again.presses.open();
    again.presses.open();
    assert.deepEqual(again.things().map((e) => [e.n, e.unsure]), [[a.act, undefined]]);
  });

  test("the program ended in the middle: the line says that nobody is sure, until the engine's list says", async () => {
    const l = list(), a = await press(l), b = await press(l);
    const again = list(l.dir);
    again.presses.judge("start", (x) => (x.act === a.act ? IN : { is: "unsure" }));
    for (const x of again.presses.open()) again.presses.settle(x);
    assert.deepEqual(again.things().map((e) => [e.n, e.unsure]).sort(), [[a.act, undefined], [b.act, true]].sort());
  });

  test("one that turns out a day later to have run keeps its time and its place in the list, also after a restart", async () => {
    let now = Date.now() - 2 * 24 * 3600000;
    const at = now, l = list(folder(), [ANN, BEN], () => now), a = await press(l), b = await press(l);
    now += 3600000;
    const c = await press(l);
    await c.end(IN);
    now += 24 * 3600000;
    await a.end(IN);
    const has = (x) => x.things().map((e) => [e.n, e.at, e.unsure]).filter(([n]) => n !== b.act);
    assert.deepEqual(has(l), [[c.act, at + 3600000, undefined], [a.act, at, undefined]]);
    const again = list(l.dir, [ANN, BEN], () => now);
    again.presses.judge("start", () => IN);
    for (const x of again.presses.open()) again.presses.settle(x);
    assert.deepEqual(has(again), has(l));
    assert.deepEqual(again.things().filter((e) => e.n === b.act).map((e) => [e.at, e.unsure]), [[at, undefined]]);
  });

  test("an end of no that was written down, and the program gone before the line was: the next start takes it out", async () => {
    const l = list(), a = await press(l);
    l.presses.write({ act: a.act, state: "no", at: Date.now(), phone: ANN.id, ws: "acme", why: "ended" });
    const again = list(l.dir);
    again.presses.open();
    assert.deepEqual(again.things(), []);
  });

  test("a Continue goes its own word, and what the line says it is wins over the press's kind", async () => {
    const l = list(), a = await press(l, { look: { what: "continue", on: "Claude Code", how: "web" } });
    assert.equal(words(l.things())[0].what, "May have gone on with Claude Code in web");
    await a.end(IN);
    assert.deepEqual(l.things().map((e) => e.what), ["continue"]);
    assert.equal(words(l.things())[0].what, "Went on with Claude Code in web");
    // A setting's note names no kind of its own.
    l.presses.note({ act: number(), phone: ANN.id, ws: "acme", look: { on: "name" } });
    assert.equal(l.things()[0].what, "setting");
  });

  test("a setting that didn't count has no line, begun or not", async () => {
    const l = list(), act = number();
    await l.presses.once({ act, phone: ANN.id, ws: "acme", what: "name" }, ["name"], (x) => { l.presses.begin(x, { was: "a", to: "b", look: { on: "name" } }); return { is: "no", why: "changed" }; });
    assert.ok(!fs.existsSync(`${l.dir}/looked.json`));
    l.presses.open();
    assert.ok(!fs.existsSync(`${l.dir}/looked.json`));
  });

  test("a phone that was removed: the line it has keeps its name", async () => {
    const l = list(), a = await press(l);
    await a.end(IN);
    const again = list(l.dir, [BEN]);
    again.presses.open();
    assert.deepEqual(words(again.things(), []).map((r) => r.phone), [ANN.name]);
  });
});

describe("the words", () => {
  const at = Date.now(), line = (more) => ({ at, phone: ANN.id, name: ANN.name, what: "start", ws: "acme", place: "Acme", on: "reviewer", how: "web", n: number(), ...more });
  const say = (more) => words([line(more)])[0]?.what;

  test("each case", () => {
    assert.equal(say({}), "Started reviewer in web");
    assert.equal(say({ how: undefined }), "Started reviewer in the workspace's folder");
    assert.equal(say({ what: "continue", on: "Claude Code", how: undefined }), "Went on with Claude Code in the workspace's folder");
    assert.equal(say({ unsure: true }), "May have started reviewer in web");
    assert.equal(say({ on: `the "careful" one's`, how: "a “b” c" }), `Started the "careful" one's in a “b” c`);
    assert.equal(say({ on: undefined }), undefined, "nothing to name");
    assert.equal(say({ what: "brew" }), undefined, "a word this page doesn't know");
  });

  test("Last: on the page's row", () => {
    const view = didView([], { things: kept(JSON.stringify({ v: 1, things: [line({ what: "continue" })], stretches: [] })).things, phones: [ANN], now: at });
    assert.match(view.line, /^Last: Ann's phone, .+, went on with reviewer in web$/);
  });

  test("a very long name, a workspace that's gone, a removed phone", async () => {
    const l = list(), long = "x".repeat(3000), a = await press(l, { look: { what: "start", on: long, how: long }, ws: "gone-one" });
    await a.end(IN);
    const [row] = words(l.things(), []);
    assert.deepEqual([row.ws, row.place, row.phone], ["gone-one", "gone-one", ANN.name]);
    assert.ok(row.what.length < 1100 && /^Started x+… in x{79}…$/.test(row.what), row.what.slice(-90));
    const b = await press(list(l.dir, []), {});
    await b.end(IN);
    assert.equal(words(read(`${l.dir}/looked.json`).things, [])[0].phone, "A phone");
  });

  test("a full list takes the new one and drops the oldest", async () => {
    const dir = folder(), now = Date.now();
    fs.writeFileSync(`${dir}/looked.json`, JSON.stringify({ v: 1, things: Array.from({ length: MOST }, (_, i) => line({ at: now - 1000 - i, n: undefined, what: "share", on: `f${i}` })), stretches: [] }));
    const l = list(dir), a = await press(l);
    await a.end(IN);
    const things = l.things();
    assert.deepEqual([things.length, things[0].what, things.at(-1).on], [MOST, "start", `f${MOST - 2}`]);
    const b = await press(l);
    await b.end({ is: "no", why: "ended" });
    assert.deepEqual([l.things().length, l.things()[0].n], [MOST - 1, a.act]);
  });
});

// Through the call a phone makes, with the engine's stand-in.
describe("from the phone's call", () => {
  async function world() {
    const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h), l = m.line();
    const looked = new Looked({ file: `${m.dir}/looked.json`, homes: m.reads.homes });
    looked.start();
    m.reads.gate.looked = looked;
    ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop(), () => looked.stop());
    return { h, e, m, l, things: () => read(`${m.dir}/looked.json`).things };
  }
  const TASK = "Fix the Kitchen page";

  test("in the workspace's own folder, with the preset's name, and the task in no file", async () => {
    const { m, l, things } = await world(), a = await m.asks(l, "own reviewer", { task: TASK, effort: "high" });
    assert.equal((await m.ask(l, "start", a)).is, "in");
    await until(() => !m.start.runs.size);
    assert.deepEqual(things().map((e) => [e.what, e.on, e.how, e.unsure, e.n]), [["start", "reviewer", undefined, undefined, a.n]]);
    assert.equal(words(things())[0].what, "Started reviewer in the workspace's folder");
    assert.doesNotMatch(fs.readFileSync(`${m.dir}/looked.json`, "utf8"), /Kitchen|opus|high/);
  });

  test("one that ends at once leaves no line", async () => {
    const { e, m, l, things } = await world();
    e.plays = (t) => setTimeout(() => e.ends(t, 1, "no"), 60);
    assert.equal((await m.ask(l, "start", await m.asks(l, "agent claude", { task: TASK }))).is, "no");
    await until(() => !m.start.runs.size);
    assert.deepEqual(things(), []);
  });
});
