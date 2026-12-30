// What the second review of phone/back.js found: a Send that went in is known for long, nothing of a person goes along, what's typed is the
// list as it is then, and one start goes with what nobody was there for.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, number, until, wait } from "./phone-start-world.mjs";
import { CARD, TIMES, card, world } from "./phone-back-world.mjs";
import * as tell from "../mods/ws-switcher/phone/tell.js";
const { message, more } = tell;

const DAY = 24 * 3600000, STEP = "- [ ] Pull the list down\n  - Didn't work (2026-12-27): it stays empty\n", TWO = `${STEP}- [ ] Turn the phone\n  - Didn't work (2026-12-27): it flickers\n`;
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
// A start is answered once it's decided, and one that ends is looked at until it did, however long a busy Mac takes for both. looks: ms, for one that nobody hears of.
const calmly = (w, looks = 60000) => Object.assign(w.m.start.times, { answer: 60000, looks });
// What's sent to an agent that's free: the answer waits for what became of it, where a phone's says `waits` after 4.5 seconds.
const goes = async (w, ...a) => { const { times } = w.backs, { answer } = times; times.answer = 60000; try { return await w.send(...a); } finally { times.answer = answer; } };
const make = async (o) => { const w = await world(o); ends.push(() => w.stop()); if (w.m) calmly(w, 1500); return w; };
const is = async (w, act, phone) => (await w.did1(act, phone)).is, back = async (w, phone) => (await w.ask("card", { card: CARD }, phone)).back;
const older = (w, ms) => { for (const r of w.backs.list) r.at -= ms; w.backs.keep(); };
// The program anew, on what's on the disk by then.
const anew = async (w, change = () => {}) => { w.backs.stop(); await w.m.stop(); change(); await w.begin(); };
const ended = async (w, act, phone) => until(async () => { const r = await w.did1(act, phone); return r.is !== "waits" && r; }, 9000);

describe("sending what doesn't work, second review", { concurrency: 6 }, () => {
test("one that went in stays so when its workspace was off or its phone removed, and isn't typed again", async () => {
  for (const cut of ["off", "removed"]) {
    const w = await make(), t = await w.agent(), act = number();
    assert.equal((await goes(w, { act })).is, "in");
    if (cut === "off") w.off("acme"); else w.m.shut.set(ANN.id, "removed");
    w.backs.look();
    w.off(); w.m.shut.clear();
    const r = { is: "in", session: t.address, made: t.created_ms, name: "Claude Code", steps: 1 };
    assert.deepEqual([await w.did1(act), await w.send({ act }), (await back(w)).is, w.e.got.length], [r, r, "in", 1], cut);
    // The card says which press it speaks of: the app drops what it knew of an older one by that.
    const { at, ...says } = await back(w);
    assert.deepEqual([says, typeof at], [{ act, ...r }, "number"]);
  }
  const w = await make(), act = number();
  await w.agent();
  w.e.deaf = true;
  await w.send({ act });
  await until(async () => await is(w, act) === "unsure", 20000);
  w.off("acme"); w.backs.look(); w.off();
  assert.equal(await is(w, act), "unsure");
});

test("a day later, and nearly 400: the same number still says what became of it, and no word is kept", async () => {
  const w = await make(), act = number();
  await w.agent();
  await w.send({ act });
  const no = () => assert.ok(!/stays empty|Pull the list|Bills/.test(fs.readFileSync(w.file, "utf8")), "no word of the card");
  no();
  for (const ms of [25 * 3600000, 398 * DAY]) {
    older(w, ms);
    w.backs.look();
    await anew(w);
    assert.deepEqual([await is(w, act), (await w.send({ act })).is, await back(w), w.e.got.length], ["in", "in", null, 1]);
  }
  older(w, 2 * DAY);
  w.backs.look();
  assert.deepEqual(w.kept(), []);
});

test("what nobody was there for is never after a day, with no word left, and old ones don't make a phone too busy", async () => {
  const w = await make(), act = number();
  w.card({ terminal: null });
  assert.equal((await w.send({ act })).is, "nobody");
  older(w, 25 * 3600000);
  w.backs.look();
  assert.deepEqual([await w.did1(act), w.kept()[0].text], [{ is: "never" }, ""]);
  for (let i = 0; i < 210; i++) w.backs.list.push({ ...w.backs.list[0], act: number(), at: Date.now() - 3 * DAY });
  assert.equal((await w.send()).is, "nobody");
});

test("a damaged file: what may have gone in is unsure, once for each card, and nothing is typed again", async () => {
  for (const [what, harm] of [
    ["cut in half", (s) => s.slice(0, s.length / 2)], ["empty", () => ""], ["no list", () => "{}"],
    ["one entry", (s) => { const o = JSON.parse(s); o.list[0].act = "?"; return JSON.stringify(o); }], ["an entry's state", (s) => s.replace('"state":"in"', '"state":"on"')],
  ]) {
    const w = await make(), t = await w.agent(), act = number(), who = { session: t.address, made: t.created_ms, name: "Claude Code", steps: 1 };
    assert.equal((await goes(w, { act })).is, "in");
    await anew(w, () => fs.writeFileSync(w.file, harm(fs.readFileSync(w.file, "utf8"))));
    await anew(w);
    assert.deepEqual([await w.send({ act }), await w.send({ act }), await is(w, act), await is(w, number()), w.e.got.length], [{ is: "unsure", ...who }, { is: "unsure", ...who }, "unsure", "unsure", 1], what);
    assert.equal((await goes(w)).is, "in", "pressed again by the person, it goes in");
    assert.equal(w.e.got.length, 2);
  }
});

test("a damaged file, and a step marked on a later day: that list can't have gone in, so it does", async () => {
  const w = await make(), act = number();
  await w.agent();
  await anew(w, () => fs.writeFileSync(w.file, "{"));
  w.card({ steps: "- [ ] Turn the phone\n  - Didn't work (2099-01-01): it flickers\n" });
  assert.equal((await goes(w, { act })).is, "in");
});

test("what somebody types on the Mac around the paste isn't sent along", async () => {
  await Promise.all([[-1, true], [-1, false], [0, true], [100, true], [170, true], [0, false], [100, false]].map(async ([ms, folds]) => {
    const w = await make(), t = await w.agent({ state: "working" }), act = number(), { typed } = w.e;
    t.paste_gap_ms = 200;
    w.e.folds = folds;
    await w.send({ act });
    w.e.typed = function (c, ch, kind, bytes) {
      const theirs = () => { t.line += "wait no"; }, its = String(bytes).includes("Bills");
      if (its && ms < 0) theirs(); // in the moment before the paste
      typed.call(this, c, ch, kind, bytes);
      if (its && ms >= 0) setTimeout(theirs, ms);
    };
    w.e.says(t, "idle");
    assert.equal((await ended(w, act)).is, "unsure", `${ms} ${folds}`);
    await wait(3 * TIMES.rests);
    assert.deepEqual([w.e.got, w.e.keys.includes("\r"), t.line.includes("wait no")], [[], false, true], `${ms} ${folds}`);
  }));
});

test("a paste drawn as it is goes in, and a phone's ordinary message goes in as it did", async () => {
  const w = await make(), t = await w.agent(), { typed } = w.e;
  w.e.folds = false;
  assert.equal((await goes(w)).is, "in");
  w.e.typed = function (c, ch, kind, bytes) { typed.call(this, c, ch, kind, bytes); if (bytes.length > 9) t.line += "x"; };
  const a = { session: t.address, made: t.created_ms }, l = w.m.line(), { mark } = await w.lives.askedOf(ANN, a, l);
  assert.equal((await w.lives.with(ANN, a, l, false, (v) => message(v, { mark, text: "hello there" }, { done() {} }))).is, "in");
  l.end();
});

test("what stands in the line beyond a paste", () => {
  const said = `ACM-12, Bills: ${"a long word or two ".repeat(80)}\n\nTell me.`, bare = said.replace(/\s/g, "");
  for (const raw of [null, undefined, bare, bare.slice(20), "[Pastedtext#1+12lines]", "[Pastedtext#1]", "[PastedContent1520chars]", "[paste#1+12lines]", `${bare.slice(0, 300)}[...Truncatedtext#1+12lines...]${bare.slice(-300)}`]) assert.equal(more(raw, said), false, String(raw).slice(0, 60));
  for (const raw of [`${bare}x`, `x${bare}`, "[Pastedtext#1+12lines]x", "x[PastedContent1520chars]", `${bare.slice(0, 300)}[...Truncatedtext#1+12lines...]${bare.slice(-300)}x`]) assert.equal(more(raw, said), true, String(raw).slice(-60));
  for (const raw of [`↑3more${bare.slice(200)}`, `${bare.slice(200)}`]) assert.equal(more(raw, said), false, "only the end is drawn");
  for (const raw of [`↑3more${bare.slice(200)}x`, `↑3more${bare.slice(200)}andthistoo`, "[Pastedtext#1+12lines][Pastedtext#2+3lines]", "[paste#1+12lines][paste#2+3lines]"]) assert.equal(more(raw, said), true, raw.slice(-40));
  assert.equal(more("Lookat[Pastedtext#1]", "Look at [Pasted text #1]"), false, "the words themselves have it");
});

test("the same list from another phone within 30 seconds of its going in answers that; from the same phone, and later, it goes in", async () => {
  for (const ms of [0, 300]) {
    const w = await make(), t = await w.agent(), was = w.sum(), b = number();
    w.e.onEnter = (x) => w.e.says(x, "working");
    const a = await w.send({ was });
    await wait(ms);
    assert.deepEqual([a.is, await w.send({ was, act: b }, BEN), await w.did1(b, BEN)], ["in", a, a]);
    w.e.says(t, "idle");
    await wait(4 * TIMES.rests);
    assert.equal(w.e.got.length, 1);
    w.e.onEnter = () => {};
    assert.equal((await goes(w, { was })).is, "in");
    assert.equal(w.e.got.length, 2, "the same phone means it");
    older(w, 31000);
    assert.equal((await goes(w, { was }, BEN)).is, "in");
    assert.equal(w.e.got.length, 3, "later it's another one");
  }
});

test("another phone that hears that it went in doesn't push out what waits by now", async () => {
  const w = await make(), t = await w.agent(), was = w.sum(), act = number();
  w.e.onEnter = (x) => w.e.says(x, "working");
  await w.send({ was });
  assert.equal((await w.send({ was, act })).is, "waits");
  assert.equal((await goes(w, { was }, BEN)).is, "in");
  assert.equal(await is(w, act), "waits");
  w.e.says(t, "idle");
  assert.equal((await ended(w, act)).is, "in");
});

test("what's typed is the list as it is by then: ticked, taken back, changed and new ones are left out, and none is none", async () => {
  for (const [what, steps, said] of [
    ["ticked", "- [x] Pull the list down\n", null], ["taken back", "- [ ] Pull the list down\n", null], ["the section is gone", "", null], ["changed", STEP.replace("empty", "black"), null],
    ["one of two", TWO.replace(STEP, "- [x] Pull the list down\n"), ["it flickers"]], ["one more", `${TWO}- [ ] Close it\n  - Didn't work (2026-12-27): it hangs\n`, ["it stays empty", "it flickers"]],
  ]) {
    const w = await make(), act = number();
    w.card({ steps: TWO });
    if (said === null) w.card({ steps: STEP });
    const t = await w.agent({ state: "working" });
    await w.send({ act });
    w.card({ steps });
    w.e.says(t, "idle");
    const r = await ended(w, act), text = w.e.got[0]?.text ?? "";
    if (said === null) assert.deepEqual([r, (await back(w)).is, w.e.keys], [{ is: "none" }, "none", []], what);
    else assert.deepEqual([r.is, r.steps, ["it stays empty", "it flickers", "it hangs"].filter((x) => text.includes(x))], ["in", said.length, said], what);
  }
});

test("its agent ends while it waits: the words for a new one are the list as it is by then", async () => {
  const w = await make(), act = number();
  w.card({ steps: TWO });
  const t = await w.agent({ state: "working" });
  await w.send({ act });
  w.card({ steps: TWO.replace(STEP, "- [x] Pull the list down\n") });
  w.e.kills(t);
  const r = await ended(w, act);
  assert.deepEqual([r.is, r.steps, r.task.includes("it flickers"), r.task.includes("stays empty")], ["nobody", 1, true, false]);
});

test("the card is deleted while it waits: gone, whether its agent rests or ends", async () => {
  for (const end of ["says", "kills"]) {
    const w = await make(), t = await w.agent({ state: "working" }), act = number();
    await w.send({ act });
    fs.rmSync(w.cardFile);
    w.e[end](t, "idle");
    assert.deepEqual([await ended(w, act), w.e.keys], [{ is: "gone" }, []]);
    w.card();
    w.m.reads.cards.touch("acme"); // the folder's watch may miss a file that comes right behind its end
    assert.equal((await w.ask("card", { card: CARD })).state, "here");
    assert.equal(await back(w), null, "one that's there again isn't gone");
  }
});

test("no agent is named that's in a workspace that's off", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number(), moves = async (ws) => { t.labels = { ...t.labels, "ws.drawer": ws }; w.e.tell("labels", t.address, { labels: t.labels }); await wait(300); };
  await w.send({ act });
  const none = { session: null, made: null, name: null, steps: 1 };
  w.off("shop");
  await moves("shop");
  for (const phone of [ANN, BEN]) { const { at, ...b } = await back(w, phone); assert.deepEqual([b, Number.isFinite(at)], [{ act, is: "waits", ...none }, true]); }
  assert.deepEqual(await w.did1(act), { is: "waits", ...none });
  await moves("acme");
  assert.equal((await w.did1(act)).session, t.address);
  w.e.says(t, "idle");
  assert.equal((await ended(w, act)).is, "in");
  await moves("shop");
  assert.deepEqual([await w.did1(act), await w.send({ act })], [{ is: "in", ...none }, { is: "in", ...none }]);
});

test("a card whose number begins with ! or -: a blank stands in front", async () => {
  for (const id of ["!touch x #", "--help"]) {
    const w = await make();
    await w.agent();
    fs.writeFileSync(w.cardFile, card().replace("id: ACM-12", `id: "${id}"`));
    assert.equal((await goes(w)).is, "in");
    assert.ok(w.e.got[0].text.startsWith(` ${id}, Bills`), w.e.got[0].text.slice(0, 30));
  }
});

test("switches that can't be read: the gate alone keeps it from being typed too", async () => {
  const w = await make(), t = await w.agent({ state: "working" });
  await w.send();
  w.backs.may = (r) => r.state === "waits" && !w.backs.stopped;
  w.backs.its = () => true;
  const { left } = w.backs, known = left.call(w.backs, w.backs.list[0]);
  w.backs.left = () => known;
  w.unread = true;
  w.e.says(t, "idle");
  await wait(1500);
  assert.deepEqual(w.e.keys, []);
});

// --- a start with those words ---

// How a start ended. A busy machine hears "running" first, as a phone does, and asks until it's over.
const itsEnd = async (w, line, n, r, phone) => (r.is === "running" ? until(async () => { const x = await w.m.ask(line, "start_did", { act: n }, phone); return x.is !== "running" && x; }, 20000) : r);

test("one start goes with it: its tab is on the disk before it runs, a second one gets nothing, and every phone hears that it's in", async () => {
  const w = await make(), a = number(), b = number();
  w.card({ terminal: null, steps: `- [ ] Pull the list down\n  - Didn't work (2026-12-27)\n  - Picture: ${w.pic}\n` });
  const { task } = await w.send({ act: a });
  assert.equal((await w.send({ act: b }, BEN)).task, task);
  let then = null;
  w.e.on("run", (p) => { then ??= { tab: p.labels["herdr.tab"], kept: w.kept().map((r) => r.tab), more: w.backs.adds("acme", w.sha(task)) }; });
  w.e.answers = 300;
  const first = w.m.starts1(w.l, "agent claude", { task });
  await until(() => then);
  assert.deepEqual([then.kept, then.more], [[then.tab, then.tab], null]);
  assert.deepEqual([await is(w, a), await is(w, b, BEN)], ["unsure", "unsure"], "nobody is asked to start another one");
  const f = await first, s = await itsEnd(w, w.l, f.n, f), all = [await w.did1(a), await w.did1(b, BEN)];
  assert.deepEqual(all, Array(2).fill({ is: "in", session: s.session, made: s.made, name: "Claude Code", steps: 1 }));
  await until(() => w.text().includes(`tab: ${then.tab}`));
  assert.match(w.text(), new RegExp(`^terminal: "?${s.session}"?$`, "m"));
  await until(() => !w.m.start.runs.size);
  assert.deepEqual([w.kept().map((r) => r.text), w.backs.adds("acme", w.sha(task))], [["", ""], null]);
});

test("two phones press Start with the same words: one agent, and the other hears which", async () => {
  await Promise.all([0, 0, 5, 40, 150, 400, 900, 2500].map(async (after) => {
    const w = await make(), line = w.m.line();
    w.card({ terminal: null });
    const { task } = await w.send();
    assert.equal((await w.send({}, BEN)).task, task);
    const a = await w.m.asks(w.l, "agent claude", { task }), b = await w.m.asks(line, "agent claude", { task, phone: BEN });
    const [one, two] = await Promise.all([w.m.ask(w.l, "start", a), wait(after).then(() => w.m.ask(line, "start", b, BEN))]).then(([x, y]) => Promise.all([itsEnd(w, w.l, a.n, x), itsEnd(w, line, b.n, y, BEN)])), [won, lost] = one.is === "in" ? [one, two] : [two, one];
    // Which one: also a second and a half after the other's press it may not be there yet on a busy machine. Then nobody's said.
    assert.deepEqual([won.is, { ...lost, open: lost.open ?? "not yet" }, w.e.runs.length], ["in", { is: "no", why: "held", open: lost.open === null ? "not yet" : { session: won.session, made: won.made, ws: "acme" } }, 1], `${after} ms later`);
    await until(() => !w.m.start.runs.size);
    assert.match(w.text(), new RegExp(`^terminal: "?${won.session}"?$`, "m"));
    await until(async () => await w.cards.starting("acme", CARD) === null); // the card names it: the lock is free
  }));
});

test("another start was over between the look and the lock: it's asked once more who has the card", async () => {
  const w = await make(), line = w.m.line(), { locks } = w.m.start, { take } = locks;
  w.card({ terminal: null });
  const { task } = await w.send(), a = await w.m.asks(w.l, "agent claude", { task }), b = await w.m.asks(line, "agent claude", { task, phone: BEN });
  // The first is held at the lock until the second has looked and is there too; that one goes on once the first is through.
  let n = 0;
  locks.take = async (...x) => { if (n++) await until(async () => w.kept()[0].state === "in" && await w.cards.starting("acme", CARD) === null, 20000); else await until(() => n > 1, 20000); return take(...x); };
  const [one, two] = await Promise.all([w.m.ask(w.l, "start", a), until(() => n, 20000).then(() => w.m.ask(line, "start", b, BEN))]);
  assert.deepEqual([one.is, two.why, two.open?.session, w.e.runs.length], ["in", "held", one.session, 1]);
  await until(async () => await w.cards.starting("acme", CARD) === null);
});

test("the card's lock and a start with its words: held by the Mac, by nobody any more, and as each start ends", async () => {
  const w = await make(), lock = () => w.cards.starting("acme", CARD), of = async (o) => w.m.starts1(w.l, "agent claude", o);
  w.card({ terminal: null });
  const { task } = await w.send(), t = await w.agent(), mine = await w.cards.lock("acme", CARD);
  assert.deepEqual([(await of({ task })).why, w.e.runs.length], ["held", 0]);
  await mine.agent(process.pid, t.address);
  assert.deepEqual((await of({ task })).open, { session: t.address, made: t.created_ms, ws: "acme" }, "one that the card doesn't name yet");
  assert.equal((await of({ task: "Something else" })).is, "in", "a task that's no card's asks no lock");
  await mine.free();
  w.e.answers = "refuse";
  assert.deepEqual([(await of({ task })).why, await until(async () => await lock() === null)], ["engine", true]);
  w.e.answers = "ok";
  await until(() => !w.m.start.runs.size); // the one with the other task isn't looked at any more
  calmly(w);
  w.e.plays = (x) => setTimeout(() => w.e.ends(x, 1, "not signed in"), 450);
  await of({ task });
  await until(() => !w.m.start.runs.size);
  await until(async () => await lock() === null);
  w.e.plays = () => {};
  // The engine never says whether it runs: nobody may start another one for a while.
  calmly(w, 1500);
  w.e.answers = "lost";
  w.e.once("run", () => setTimeout(() => { for (const s of w.e.socks) s.destroy(); }, 30));
  assert.equal((await of({ task })).is, "unsure");
  await until(() => !w.m.start.runs.size && w.m.reads.engine.state === "running", 9000);
  assert.equal((await lock()).step, "run");
  w.e.answers = "ok";
  assert.deepEqual([(await of({ task })).why, w.e.runs.length], ["held", 4]);
});

test("a card that can't be written names its agent later: until then the lock stands on that agent", async () => {
  const w = await make(), { put } = w.backs, { edit } = put;
  w.card({ terminal: null });
  const { task } = await w.send();
  put.edit = async () => { throw Object.assign(new Error("no"), { word: "failed" }); };
  w.e.plays = (t) => { t.pid = process.pid; };
  const r = await w.m.starts1(w.l, "agent claude", { task });
  await until(() => !w.m.start.runs.size);
  assert.deepEqual([r.is, await w.cards.starting("acme", CARD)].map((x) => x?.address ?? x), ["in", r.session]);
  put.edit = edit;
});

test("a start that didn't run, and one that ended at once, leave it on offer, and the next one is named", async () => {
  const w = await make(), act = number();
  calmly(w);
  w.card({ terminal: null });
  const { task } = await w.send({ act });
  w.e.answers = "refuse";
  assert.equal((await w.m.starts1(w.l, "agent claude", { task })).is, "no");
  assert.deepEqual([await is(w, act), w.kept()[0].tab ?? null], ["nobody", null]);
  w.e.answers = "ok";
  w.e.plays = (t) => setTimeout(() => w.e.ends(t, 1, "not signed in"), 450); // it was in by then
  await w.m.starts1(w.l, "agent claude", { task });
  await until(() => !w.m.start.runs.size);
  const r = await w.did1(act);
  assert.deepEqual([r.is, r.task], ["nobody", task]);
  w.e.plays = () => {};
  const s = await w.m.starts1(w.l, "agent claude", { task });
  assert.equal(s.is, "in");
  await until(() => new RegExp(`^terminal: "?${s.session}"?$`, "m").test(w.text()));
  assert.equal((await w.did1(act)).session, s.session);
});

for (const how of ["ok", "lost"]) test(`the program ends between the start and its session, ${how === "ok" ? "which runs: the card names it, and no second one is offered" : "which never ran: it's on offer again"}`, async () => {
  const w = await make({ part: false }), act = number();
  w.card({ terminal: null });
  const c = spawn(process.execPath, [fileURLToPath(new URL("./phone-back-child.mjs", import.meta.url)), w.h, act, w.sum(), "run"], { stdio: ["ignore", "inherit", "inherit"] });
  w.e.answers = how;
  w.e.on("run", () => c.kill("SIGKILL"));
  await new Promise((r) => c.on("exit", r));
  assert.deepEqual([w.kept()[0].state, w.kept()[0].tab], ["nobody", w.e.runs[0].labels["herdr.tab"]]);
  await w.begin();
  const r = await w.did1(act);
  if (how === "lost") { assert.equal(r.is, "nobody"); assert.ok(w.backs.adds("acme", w.sha(r.task))); return; }
  const [t] = w.e.list();
  assert.deepEqual(r, { is: "in", session: t.address, made: t.created_ms, name: "Claude Code", steps: 1 });
  await until(() => new RegExp(`^terminal: "?${t.address}"?$`, "m").test(w.text()));
  assert.equal(w.e.runs.length, 1);
});
});
