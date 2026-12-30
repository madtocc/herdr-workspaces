// Compact out of a chat: when it's typed and when nothing is, what a phone hears of it, and how it's known what came of it. With stand-ins
// that draw each agent's line as it was seen (phone-compact-world.mjs). `bytes` is all that a session got: where nothing may be typed it's empty.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BEN } from "./phone-start-world.mjs";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { didView } from "../mods/ws-settings/phonelists.js";
import { DONE, WORDS, event, made, number, until, wait } from "./phone-compact-world.mjs";

const PASTE = "\x1b[200~/compact\x1b[201~", IN = { is: "in" }, not = (why) => ({ is: "not-in", why }), stands = (why) => ({ is: "stands", why });
const APPS = ["claude", "codex", "pi"], PART = process.env.PART; // "1" or "2": half of them, for two side by side
let n = 0;
const it = (name, how, fn) => { if (PART && String(n++ % 2 + 1) !== PART) return; test(name, { timeout: 40000 }, async () => { const w = await made(how); try { await fn(w, await w.chat()); } finally { await w.stop(); } }); };
const none = async (w, c, why, more) => { const was = w.e.bytes.length; assert.deepEqual(await w.press(c, more), not(why)); assert.equal(w.e.bytes.length, was, "nothing is typed"); };

for (const app of APPS) {
  it(`${app}: it's pasted, sent once, under way, and done when the file has it`, { app, ms: 700 }, async (w, c) => {
    w.write(...WORDS[w.t.app]);
    assert.deepEqual(await w.press(c), IN);
    assert.deepEqual(w.e.bytes, [PASTE, "\r"]);
    assert.equal(w.says(), "runs"); // the one from before, in the same file, is none
    assert.equal(w.record().compact.is, "runs");
    w.write(...WORDS[w.t.app]); // words of one in what a tool said are none either
    await until(() => w.says() === "done");
    assert.equal(w.t.turn, 4);
    assert.deepEqual(Object.keys(w.record().compact), ["is", "since"]);
    await wait(500); // its own turn's end doesn't take it away
    assert.equal(w.says(), "done");
    assert.equal(w.compacts.clock, null);
    w.e.says(w.t, "working");
    await until(() => w.says() === null && !w.record().compact);
  });
  it(`${app}: stopped with Esc`, { app, how: "esc" }, async (w, c) => {
    assert.deepEqual(await w.press(c), IN);
    await until(() => w.says() === "stopped");
    w.t.how = "done";
    await wait(250);
    assert.deepEqual(await w.press(c), IN); // and it can be tried again
    await until(() => w.says() === "done");
  });
  it(`${app}: nothing is typed over somebody's text, however long, nor where the line can't be read`, { app }, async (w, c) => {
    for (const text of ["half a thought", Array.from({ length: 60 }, (_, i) => `row ${i}`).join("\n")]) { w.t.line = text; await none(w, c, "line-full"); assert.equal(w.t.line, text); }
    w.t.line = "";
    const mark = await c.mark();
    w.t.unread = true;
    await none(w, c, "line-unread", { mark });
  });
  it(`${app}: nothing is typed while it works, asks or says nothing of itself`, { app }, async (w, c) => {
    const mark = await c.mark();
    w.e.says(w.t, "working");
    await none(w, c, "works", { mark });
    w.e.says(w.t, null);
    await none(w, c, "works", { mark });
    w.t.asks = app !== "pi";
    w.e.says(w.t, "blocked", "May I?", "permission");
    await none(w, c, "question");
    assert.deepEqual(w.e.bytes, []);
  });
  it(`${app}: what happens between the look and the paste, or between the words and Enter, keeps Enter away`, { app }, async (w, c) => {
    for (const [change, back, why] of [
      [() => { w.t.line += " the kettle"; }, () => {}, "changed"],
      [() => w.e.says(w.t, "working"), () => w.e.says(w.t, "idle"), "works"],
      [() => { w.t.asks = app !== "pi"; w.e.says(w.t, "blocked", "May I?", "permission"); }, () => { w.t.asks = false; w.e.says(w.t, "idle"); }, "question"],
    ]) {
      w.e.bytes.length = 0;
      w.e.onTyped = (_t, s) => { if (s === PASTE) setTimeout(change, 20); };
      assert.deepEqual(await w.press(c), stands(why));
      assert.deepEqual(w.e.bytes, [PASTE]);
      assert.equal(w.says(), null);
      w.e.onTyped = () => {};
      back();
      w.t.line = "";
      await wait(60);
    }
  });
}

it("Claude Code: a line of blanks isn't empty, wherever the cursor stands, and its hint is none", {}, async (w, c) => {
  for (const s of [" ", "   ", "\t", "\u00a0", "\u00a0 "]) for (const back of [false, true]) { Object.assign(w.t, { line: s, back }); await none(w, c, "line-full"); assert.equal(w.t.line, s); }
  Object.assign(w.t, { line: "", back: false, hint: "Try \"fix the kettle\"" });
  assert.deepEqual(await w.press(c), IN);
});
it("Codex: a line of blanks isn't empty", { app: "codex" }, async (w, c) => {
  w.t.line = "   ";
  await none(w, c, "line-full");
  w.t.back = true; // with the cursor moved back Codex still shows no hint
  await none(w, c, "line-full");
});
it("Pi: a line of blanks isn't empty", { app: "pi" }, async (w, c) => { for (const s of [" ", "   "]) { w.t.line = s; await none(w, c, "line-full"); } });
it("Pi: too short, said again right after, and another failure", { app: "pi", how: "short" }, async (w, c) => {
  for (const [how, is] of [["short", "short"], ["already", "short"], ["fails", "stopped"], ["done", "done"]]) {
    w.t.how = how;
    assert.deepEqual(await w.press(c), IN, how); // it's at rest with the words of the one before
    await until(() => w.says() === is);
    await wait(250);
  }
});
it("Pi: another error isn't at rest", { app: "pi" }, async (w, c) => { w.e.says(w.t, "error", "529 overloaded"); await none(w, c, "changed"); });
it("Claude Code: too short, which never works for it", { how: "short" }, async (w, c) => { assert.deepEqual(await w.press(c), IN); await until(() => w.says() === "short"); });
it("with a message behind it: done, and gone from the record as that turn goes on", { ms: 300 }, async (w, c) => {
  const { says } = w.e;
  w.e.says = function (t, state, ...more) { return state === "done" ? undefined : says.call(this, t, state, ...more); }; // it goes on working, for the message
  assert.deepEqual(await w.press(c), IN);
  await until(() => w.says() === "done");
  await until(() => w.says() === null);
});
it("Codex: its line `compacted` is enough, before anything else comes", { app: "codex", how: "line" }, async (w, c) => {
  assert.deepEqual(await w.press(c), IN);
  await until(() => w.says() === "done");
});
for (const app of APPS) it(`${app}: one that was over before Enter isn't this one`, { app, how: "hangs" }, async (w, c) => {
  w.e.onTyped = (_t, s) => { if (s === PASTE) w.write(...DONE[w.t.app], ...(app === "codex" ? [event("task_complete")] : [])); };
  assert.deepEqual(await w.press(c), IN);
  await wait(500);
  assert.equal(w.says(), "runs");
  w.write(...DONE[w.t.app]);
  await until(() => w.says() === "done");
});
for (const [why, how] of [["its workspace is switched off", (w) => w.off("acme")], ["its conversation is held back", (w) => { w.held = true; }]]) it(`${why} while one runs: it's let go of, and its file isn't opened any more`, { how: "hangs" }, async (w, c) => {
  const opens = [], { openSync } = fs;
  assert.deepEqual(await w.press(c), IN);
  fs.openSync = (f, ...a) => { if (f === w.file) opens.push(f); return openSync(f, ...a); };
  try {
    await until(() => opens.length > 1); // it's looked at
    how(w);
    await until(() => !w.compacts.clock);
    opens.length = 0;
    await wait(400);
    assert.deepEqual(opens, []);
    assert.equal(w.says(), null);
    assert.equal(w.compacts.by.size, 0);
  } finally { fs.openSync = openSync; }
});
// A conversation is held back for some seconds also when its file was moved.
for (const [what, on, off] of [["nobody can say whose it is", (w) => { w.m.reads.gate.may = () => undefined; }, (w) => { delete w.m.reads.gate.may; }], ["its conversation is held back", (w) => { w.held = true; }, (w) => { w.held = false; }]]) it(`for a moment ${what}: its file waits, and it's followed after`, { how: "hangs", times: { each: 100, settles: 200 } }, async (w, c) => {
  const opens = [], { openSync } = fs;
  assert.deepEqual(await w.press(c), IN);
  on(w);
  fs.openSync = (f, ...a) => { if (f === w.file) opens.push(f); return openSync(f, ...a); };
  try {
    w.write(...DONE["claude-code"]);
    await wait(400);
    assert.deepEqual([opens, w.says()], [[], "runs"]);
  } finally { fs.openSync = openSync; off(w); }
  await until(() => w.says() === "done");
});
it("it rests with nothing in the file: stopped, and not done", { how: "nothing" }, async (w, c) => { assert.deepEqual(await w.press(c), IN); await until(() => w.says() === "stopped"); });
it("one that runs: a second press, from any phone, says so, and types nothing", { how: "hangs" }, async (w, c) => {
  const ben = await w.chat(BEN), marks = [await c.mark(), await ben.mark()];
  assert.deepEqual((await Promise.all([w.press(c, { mark: marks[0] }), w.press(ben, { mark: marks[1] })])).map((r) => r.why ?? r.is), ["in", "compacts"]);
  assert.deepEqual(w.e.bytes, [PASTE, "\r"]);
  await none(w, ben, "compacts");
});
it("a number counts once, on two lines too, and says later what came of it", { how: "hangs" }, async (w, c) => {
  const two = await w.chat(), id = number(), both = await Promise.all([w.press(c, { n: id }), w.press(two, { n: id })]);
  assert.deepEqual(both, [IN, IN]);
  assert.deepEqual(w.e.bytes, [PASTE, "\r"]);
  assert.deepEqual(await w.m.ask(two.l, "outcome", { n: id }), IN);
});
for (const [when, cut] of [["the words", PASTE], ["Enter", "\r"]]) it(`the line drops after ${when}: it's finished, and followed with no phone there`, { ms: 400 }, async (w, c) => {
  const id = number(), mark = await c.mark();
  w.e.onTyped = (_t, s) => { if (s === cut) { c.l.end(); c.live.leave(null); } };
  w.press(c, { n: id, mark }).catch(() => {}); // nobody hears the answer
  await until(() => w.e.bytes.length === 2);
  assert.deepEqual(w.e.bytes, [PASTE, "\r"]);
  assert.deepEqual(await w.m.ask(w.m.line(), "outcome", { n: id }), IN);
  await until(() => w.says() === "done");
});
it("its program ends while one runs: nobody knows, and a new one there has nothing of it", { how: "hangs" }, async (w, c) => {
  assert.deepEqual(await w.press(c), IN);
  w.t.foreground = { ...w.t.foreground, pid: 1, name: "zsh" }; w.t.status = null;
  w.e.tell("foreground", w.t.address, w.t.foreground); w.e.tell("status", w.t.address, { status: null, status_ms: Date.now() });
  await until(() => w.says() === "unsure");
  w.e.says(w.t, "idle");
  await until(() => w.says() === null);
});
it("10 minutes, and its file taken away", { how: "hangs", times: { each: 60, settles: 200, longest: 900 } }, async (w, c) => {
  assert.deepEqual(await w.press(c), IN);
  await until(() => w.says() === "unsure");
  await until(() => w.says() === null); // and so long it's said
  w.e.says(w.t, "idle");
  assert.deepEqual(await w.press(c), IN);
  fs.renameSync(w.file, `${w.file}.gone`);
  await until(() => w.says() === "unsure");
});
it("the Mac's part ends while one runs: no clock goes on, and the record has nothing", { how: "hangs" }, async (w, c) => {
  assert.deepEqual(await w.press(c), IN);
  assert.ok(w.compacts.clock);
  w.compacts.stop();
  assert.equal(w.compacts.clock, null);
  assert.equal(w.says(), null);
});
it("another conversation is there: /clear right before, and while one runs", { how: "hangs" }, async (w, c) => {
  const mark = await c.mark(), at = `${w.h}/.claude/sessions/${process.pid}.json`, note = fs.readFileSync(at, "utf8"), other = "11111111-2222-4333-8444-555555555555";
  const clear = () => fs.writeFileSync(at, JSON.stringify({ ...JSON.parse(note), sessionId: other }));
  clear();
  await none(w, c, "conversation", { mark });
  fs.writeFileSync(at, note);
  await w.sees();
  assert.deepEqual(await w.press(c), IN);
  fs.writeFileSync(w.file.replace(/[^/]+$/, `${other}.jsonl`), "{}\n");
  clear();
  await w.sees(`claude:${other}`);
  await until(() => w.says() === null); // it isn't that one's
  await until(() => !w.compacts.clock);
});
it("no conversation, an old mark, no mark", {}, async (w, c) => {
  await none(w, c, "conversation", { conv: undefined });
  await none(w, c, "late", { mark: 999999 });
  assert.equal((await w.press(c, { mark: "x" })).error?.kind ?? (await w.press(c, { mark: "x" })).error, "failed");
});
it("Antigravity and a shell take none", { app: "agy" }, async (w, c) => {
  await none(w, c, "agent");
  const t = w.e.add({ cwd: w.t.cwd, argv: ["zsh"], labels: { "ws.drawer": "acme", "herdr.tab": "tb1" } });
  Object.assign(t, { line: "", app: "zsh", screen: "$", cols: 100, rows: 40, pid: process.pid, foreground: { pid: process.pid, name: "zsh", cwd: t.cwd } });
  w.e.tell("created", t.address, t);
  await until(() => w.m.reads.engine.terminals.get(t.address));
  assert.equal((await w.m.ask(c.l, "compact", { session: t.address, made: t.created_ms, mark: 1, n: number() })).is, "not-in");
  assert.deepEqual(w.e.bytes, []);
});
it("its workspace is switched off: it isn't there, and nothing is typed", {}, async (w, c) => {
  const mark = await c.mark();
  w.off("acme");
  const r = await w.press(c, { mark });
  assert.ok(r.error === "not_there" || r.error?.kind === "not_there" || r.error?.word === "not_there", JSON.stringify(r));
  assert.deepEqual(w.e.bytes, []);
});
it("the engine goes away: nothing is typed", {}, async (w, c) => {
  const mark = await c.mark(), id = number();
  await w.e.close();
  await w.press(c, { mark, n: id }).catch(() => {}); // its line may end before the answer
  assert.notEqual((await w.m.ask(w.m.line(), "outcome", { n: id })).is, "in");
  assert.deepEqual(w.e.bytes, []);
});
it("where it stands: in the calls a Mac names, on the page Phone, and not on a Mac without it", {}, async (w, c) => {
  assert.ok(w.m.reads.gate.names().includes("compact"));
  const did = [];
  w.lives.did = (x) => did.push(x);
  assert.deepEqual(await w.press(c), IN);
  assert.deepEqual(did.map((x) => [x.kind, x.is, x.session]), [["compact", "in", w.t.address]]);
  const list = new Did({ file: `${w.h}/did.json`, homes: w.m.reads.homes, sessionOf: () => ({ ws: "acme", name: "Bills" }), later: 0 });
  list.session(did[0]);
  list.stop();
  assert.match(JSON.stringify(didView(list.list, { now: Date.now() })), /"Compacted Bills/);
  w.m.reads.gate.by.delete("compact"); // as an older one has it
  assert.equal((await w.press(c, { n: number() })).error?.kind ?? (await w.press(c, { n: number() })).error, "unknown_call");
});
it("whatever changes at whichever look, Enter goes to nothing else", {}, async (w, c) => {
  for (const [change, back] of [[() => { w.t.line += "hey"; }, () => {}], [() => w.e.says(w.t, "working"), () => w.e.says(w.t, "idle")]]) for (let k = 1; k <= 9; k++) {
    w.e.bytes.length = w.e.got.length = 0;
    const mark = await c.mark(), from = w.e.reads;
    w.e.onRead = (_t, r) => { if (r === from + k) change(); };
    const r = await w.press(c, { mark });
    w.e.onRead = () => {};
    // What came after the last look, in the same moment as the byte, is the one thing nobody can see.
    if (r.is === "not-in") assert.deepEqual(w.e.bytes, [], `${k} ${r.why}`);
    if (r.is === "stands") assert.deepEqual(w.e.bytes, [PASTE], `${k} ${r.why}`);
    assert.ok(w.e.got.every((g) => g.text === "/compact"), `${k}: ${JSON.stringify(w.e.got)}`);
    if (w.e.bytes.length > 1) assert.ok(["in", "unsure"].includes(r.is), `${k} ${JSON.stringify(r)}`);
    assert.ok(["not-in", "stands"].includes(r.is) || k > 5, `${k} ${JSON.stringify(r)}`);
    await until(() => w.says() !== "runs");
    back();
    w.t.line = "";
    await wait(40);
  }
});
it("how it stands counts at its turn, not when it was pressed", {}, async (w, c) => {
  const mark = await c.mark();
  w.lives.queues.run(`${w.t.address} ${w.t.created_ms}`, () => wait(300));
  setTimeout(() => w.e.says(w.t, "working"), 100);
  await none(w, c, "works", { mark });
});
it("nothing is sent twice: Enter did nothing, or somebody took it out", {}, async (w, c) => {
  w.e.deaf = true;
  assert.deepEqual(await w.press(c), { is: "unsure" }); // once Enter was written nothing says that it wasn't sent
  assert.equal(w.t.line, "/compact");
  assert.deepEqual(w.e.bytes, [PASTE, "\r"]);
  assert.equal(w.says(), null);
  Object.assign(w.t, { line: "" });
  w.e.bytes.length = 0;
  w.e.onTyped = (t) => setTimeout(() => { t.line = ""; }, 20);
  const id = number();
  assert.deepEqual([await w.press(c, { n: id }), await w.press(c, { n: id })], [{ is: "unsure" }, { is: "unsure" }]);
  assert.deepEqual(w.e.bytes, [PASTE]);
});
it("moved to a switched-off workspace between the words and Enter: Enter isn't pressed", {}, async (w, c) => {
  w.off("shop");
  w.e.onTyped = () => { w.t.labels = { ...w.t.labels, "ws.drawer": "shop" }; w.e.tell("labels", w.t.address, { labels: w.t.labels }); };
  const r = await w.press(c);
  assert.deepEqual(w.e.bytes, [PASTE]);
  assert.notEqual(r.is ?? r.error, "in");
  await none({ ...w, press: async (...a) => { const x = await w.press(...a); return x.error ? not("gone") : x; } }, c, "gone", { mark: 1 });
});
it("a helper takes it as any other", { parent: "t9" }, async (w, c) => { assert.deepEqual(await w.press(c), IN); await until(() => w.says() === "done"); });
