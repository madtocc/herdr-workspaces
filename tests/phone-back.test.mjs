// A card's steps that didn't work, sent to its agent from a phone (phone/back.js): once, or not at all, and never into a shell.
// The agent only plays one, but all that types is the product's own: live.js, tell.js and a connection with streams.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, number, until, wait } from "./phone-start-world.mjs";
import { CARD, HEAD, PIC, TIMES, card, world } from "./phone-back-world.mjs";
import { wordsFor } from "../mods/ws-switcher/phone/back.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const make = async (o) => { const w = await world(o); ends.push(() => w.stop()); return w; };
const who = (t, steps = 1) => ({ session: t.address, made: t.created_ms, name: "Claude Code", steps });
const got = (w) => w.e.got.map((g) => g.text), rests = (t) => t.status.state !== "working";

describe("sending what doesn't work", { concurrency: 6 }, () => {
test("at rest it goes in at once, whole, once, and the card says when", async () => {
  const w = await make(), t = await w.agent(), act = number();
  w.card({ steps: `- [x] Open Billing\n- [ ] Pull the list down\n  - Didn't work (2026-12-27): it stays empty\n  - Picture: ${w.pic}\n- [ ] Turn the phone\n  - Didn't work (2026-12-26)\n- [ ] Close it\n` });
  assert.deepEqual(await w.send({ act }), { is: "in", ...who(t, 2) });
  assert.equal(w.e.got.length, 1);
  const { text } = w.e.got[0];
  assert.ok(text.startsWith("ACM-12, Bills: 2 steps under its To try didn't work.\nCard: ~/.herdr/workspaces/acme/tasks/ACM-12.md\n\n1. Pull the list down (2026-12-27): it stays empty [picture 1]\n2. Turn the phone (2026-12-26)\n\n"), text);
  assert.ok(text.trimEnd().endsWith(`@${w.h}/.herdr/phone/pictures/${ANN.id}/${PIC}.jpg`), text);
  assert.ok(!text.includes("Open Billing") && !text.includes("Close it"));
  assert.deepEqual([w.sent, w.did], [[[ANN.id, "acme", [PIC]]], [{ phone: ANN.id, name: ANN.name, what: "back", ws: "acme", card: CARD }]]);
  const c = await w.ask("card", { card: CARD });
  assert.deepEqual([c.back.is, c.back.steps, Number.isFinite(c.back.at), c.try.steps.map((s) => Number.isFinite(s.sent))], ["in", 2, true, [false, true, true, false]]);
  assert.deepEqual([await w.did1(act), await w.send({ act })], [{ is: "in", ...who(t, 2) }, { is: "in", ...who(t, 2) }], "the same number does it once");
  assert.equal(w.e.got.length, 1);
  assert.equal(fs.statSync(w.file).mode & 0o777, 0o600);
});

test("an agent that's a script stands there as a shell by its name: it gets it all the same, at rest and after its turn", async () => {
  for (const state of ["idle", "working"]) {
    const w = await make(), t = await w.agent({ state, script: true }), act = number();
    const r = await w.send({ act });
    assert.deepEqual([r.is, r.agent?.session ?? r.session], [state === "idle" ? "in" : "waits", t.address], JSON.stringify(r));
    if (state === "working") { w.e.says(t, "idle"); await until(async () => (await w.did1(act)).is === "in", 9000); }
    assert.equal(w.e.got.length, 1);
  }
});

test("the answers for which nothing is sent and nothing is kept", async () => {
  const w = await make(), t = await w.agent();
  const none = async (o) => { const r = await w.send(o); assert.deepEqual([got(w), w.kept()], [[], []]); return r; };
  const r = await none({ was: "0".repeat(16) });
  assert.deepEqual([r.is, r.try.failed], ["changed", 1]);
  assert.deepEqual(await none({ card: "ACM-99", was: "x" }), { is: "gone" });
  w.card({ steps: "- [ ] Pull the list down\n" });
  assert.deepEqual(await none(), { is: "none" });
  w.card({ steps: "- [x] Pull the list down\n  - Didn't work (2026-12-27): it stays empty\n" });
  assert.deepEqual(await none(), { is: "none" }, "a tick wins");
  w.card();
  assert.deepEqual(await none({ act: "zz" }), { error: "failed" });
  w.off("acme");
  assert.deepEqual(await none(), { error: "not_there" });
  assert.equal(t.status.state, "idle");
});

test("in a turn it waits, and goes in once that's been over for a while", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number(), from = Date.now();
  assert.deepEqual(await w.send({ act }), { is: "waits", ...who(t) });
  assert.ok(Date.now() - from < 4500);
  assert.ok(w.backs.waits({ id: t.address, made: t.created_ms }) && !w.backs.waits({ id: t.address, made: 1 }), "closing it asks");
  await wait(3 * TIMES.rests);
  w.e.says(t, "idle");
  await wait(TIMES.rests / 2);
  w.e.says(t, "working"); // the next turn began at once
  await wait(2 * TIMES.rests);
  assert.deepEqual([got(w), (await w.did1(act)).is], [[], "waits"]);
  const ended = Date.now();
  w.e.says(t, "idle");
  await until(() => w.e.got.length);
  assert.ok(Date.now() - ended >= TIMES.rests, "it rests for a while first");
  await until(async () => (await w.did1(act)).is === "in");
  assert.ok(!w.backs.waits({ id: t.address, made: t.created_ms }));
});

test("while it asks something it waits, and answers nothing", async () => {
  const w = await make(), t = await w.agent({ state: "blocked" }), act = number();
  assert.equal((await w.send({ act })).is, "waits");
  await wait(3 * TIMES.rests);
  assert.deepEqual([w.e.keys, (await w.did1(act)).is], [[], "waits"]);
  w.e.says(t, "working");
  await wait(2 * TIMES.rests);
  assert.deepEqual(w.e.keys, []);
  w.e.says(t, "idle");
  await until(async () => (await w.did1(act)).is === "in");
  assert.equal(w.e.got.length, 1);
});

test("a person's words in its line are neither sent along nor put away", async () => {
  const w = await make(), t = await w.agent({ draft: "my own words" }), act = number();
  assert.equal((await w.send({ act })).is, "waits");
  await wait(400);
  assert.deepEqual([w.e.keys, t.line], [[], "my own words"]);
  t.line = "";
  await until(async () => (await w.did1(act)).is === "in");
  assert.ok(w.e.got.length === 1 && !got(w)[0].includes("my own words"));
});

test("it ends while it waits: nobody, with the words and the place for a new one", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number();
  await w.send({ act });
  w.e.kills(t);
  const r = await until(async () => { const x = await w.did1(act); return x.is !== "waits" && x; });
  assert.deepEqual([r.is, r.steps, r.place, r.task.startsWith("ACM-12, Bills: one step"), r.task.split("\n")[1]], ["nobody", 1, w.root, true, "Card: ~/.herdr/workspaces/acme/tasks/ACM-12.md"]);
  assert.deepEqual(w.e.keys, []);
});

test("back at the shell, at Send and while it waits: no word goes into a shell", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number();
  await w.send({ act });
  w.e.quits(t);
  await until(async () => (await w.did1(act)).is === "nobody");
  await until(() => w.m.reads.engine.terminals.get(t.address).program === "zsh");
  assert.equal((await w.send()).is, "nobody");
  assert.deepEqual(w.e.keys, []);
});

test("another terminal at that address isn't it", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number();
  await w.send({ act });
  t.created_ms += 5;
  w.e.says(t, "idle");
  await until(async () => (await w.did1(act)).is === "nobody");
  assert.deepEqual(w.e.keys, []);
});

test("a session opened while its launcher is still in front waits for its agent, and isn't said to have ended", async () => {
  // made: when it was started. front: what's in front as it's opened, and argv: what it was started with. waits: whether whoever opens it waits.
  for (const [what, { front, argv = ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "herdr-ws-agent", "claude"], made = Date.now(), waits }] of [
    ["the shell", { front: { name: "zsh" }, waits: true }],
    ["the launcher", { front: { name: "bash", argv: ["bash", "/opt/bin/herdr-ws-agent", "claude"] }, waits: true }],
    ["a plain terminal", { front: { name: "zsh" }, argv: ["/bin/zsh", "-li"], waits: false }],
    ["one from before", { front: { name: "zsh" }, made: Date.now() - 60000, waits: false }],
  ]) {
    const w = await make(), t = await w.agent(), l = Object.assign(w.m.line(), { send: () => true, put: () => true });
    w.lives.fits.take = () => null; // the size is another matter
    Object.assign(t, { argv, created_ms: made, status: null, foreground: { pid: process.ppid, cwd: t.cwd, ...front } });
    w.e.tell("created", t.address, t);
    await until(() => w.m.reads.engine.terminals.get(t.address)?.made === made);
    const began = performance.now(), comes = () => { t.foreground = { pid: process.pid, name: "claude", cwd: t.cwd }; w.e.tell("foreground", t.address, t.foreground); }, late = waits && setTimeout(comes, 400);
    const said = await w.lives.open(ANN, { session: t.address, made, cols: 100, rows: 40 }, l), took = performance.now() - began;
    clearTimeout(late);
    if (!waits) { assert.ok(took < 390, `${what}: ${took}`); l.end(); continue; }
    const live = w.lives.by.get(l);
    live.begin();
    // Two looks in a row would tell the phone of another process.
    await new Promise((r) => setTimeout(r, 3300));
    assert.deepEqual([said.app, live.changed, live.ran], ["claude", false, process.pid], what);
    assert.ok(took >= 390 && took < 3000, `${what}: ${took}`);
    l.end();
  }
});

test("an agent started anew in the same terminal: the card still names it and it's the same program, or nobody", async () => {
  for (const [what, change, is] of [
    ["the same program", (w, t) => { t.foreground = { ...t.foreground, pid: process.ppid }; }, "in"],
    ["another program", (w, t) => { t.foreground = { ...t.foreground, pid: process.ppid, name: "codex" }; t.app = "codex"; }, "nobody"],
    ["the card names another one", (w) => { w.card({ terminal: "t77" }); }, "nobody"],
    ["the card names another tab", (w) => { w.card({ tab: "tb9" }); }, "nobody"],
    ["the card is gone", (w) => { fs.rmSync(w.cardFile); }, "gone"],
  ]) {
    const w = await make(), t = await w.agent({ state: "working" }), act = number();
    assert.equal((await w.send({ act })).is, "waits", what);
    change(w, t);
    w.e.tell("foreground", t.address, t.foreground);
    w.e.says(t, "idle");
    const r = await until(async () => { const x = await w.did1(act); return x.is !== "waits" && x; });
    assert.deepEqual([r.is, w.e.got.length], [is, is === "in" ? 1 : 0], what);
  }
});

test("Send twice: the new one takes its place with the steps as they are then", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), a = number(), b = number();
  await w.send({ act: a });
  w.card({ steps: "- [ ] Turn the phone\n  - Didn't work (2026-12-27): it flickers\n" });
  assert.equal((await w.send({ act: b }, BEN)).is, "waits");
  assert.deepEqual(await w.did1(a), { is: "replaced" });
  w.e.says(t, "idle");
  await until(async () => (await w.did1(b, BEN)).is === "in");
  await wait(2 * TIMES.rests);
  assert.deepEqual([w.e.got.length, got(w)[0].includes("it flickers"), got(w)[0].includes("stays empty")], [1, true, false]);
});

test("two phones at once: one goes in, and both hear that", async () => {
  const w = await make(), t = await w.agent();
  const all = await Promise.all([w.send(), w.send({}, BEN), w.send()]);
  assert.ok(all.every((r) => ["in", "replaced"].includes(r.is)) && all.some((r) => r.is === "in"), JSON.stringify(all));
  await wait(2 * TIMES.rests);
  assert.equal(w.e.got.length, 1);
  assert.equal(t.line, "");
});

test("Send while one is being typed: the same list went in, another one goes in behind it", async () => {
  const w = await make(), t = await w.agent(), same = number(), other = number();
  w.e.slow = 400;
  const first = w.send();
  await until(() => w.kept()[0]?.state === "going");
  const r = w.send({ act: same }, BEN);
  await until(() => w.kept().length === 2);
  w.card({ steps: "- [ ] Turn the phone\n  - Didn't work (2026-12-27): it flickers\n" });
  assert.equal((await w.did1(same, BEN)).is, "waits");
  assert.deepEqual([(await first).is, (await r).is, w.e.got.length], ["in", "in", 1]);
  w.e.slow = 0;
  assert.equal((await w.send({ act: other })).is, "in");
  assert.deepEqual([w.e.got.length, got(w)[1].includes("it flickers"), t.line], [2, true, ""]);
});

test("a phone removed and a workspace switched off while it waits: never, and nothing of it is kept", async () => {
  for (const cut of [(w) => w.m.shut.set(ANN.id, "removed"), (w) => w.off("acme")]) {
    const w = await make(), t = await w.agent({ state: "working" }), act = number();
    await w.send({ act });
    cut(w);
    w.backs.look();
    assert.deepEqual([w.kept()[0].state, w.kept()[0].text, w.kept()[0].act], ["never", "", act]);
    w.m.shut.clear();
    w.off();
    w.e.says(t, "idle");
    await wait(3 * TIMES.rests);
    assert.deepEqual([w.e.keys, await w.did1(act)], [[], { is: "never" }]);
  }
});

test("switches that can't be read: it goes on waiting, and is sent once they can", async () => {
  const w = await make(), t = await w.agent({ state: "working" }), act = number();
  await w.send({ act });
  w.unread = true;
  w.backs.look();
  w.e.says(t, "idle");
  await wait(4 * TIMES.rests);
  assert.deepEqual([w.e.keys, w.kept()[0].state], [[], "waits"]);
  w.unread = false;
  await until(async () => (await w.did1(act)).is === "in");
});

test("called off before it came, or while it's looked at: nothing goes in under that number", async () => {
  const w = await make(), act = number(), late = number();
  await w.agent();
  assert.deepEqual([await w.did1(act), await w.send({ act })], [{ is: "never" }, { is: "never" }]);
  const { one } = w.m.reads.board;
  w.m.reads.board.one = async function (...a) { const r = await one.apply(this, a); await w.did1(late); return r; };
  assert.deepEqual(await w.send({ act: late }), { is: "never" });
  await wait(2 * TIMES.rests);
  assert.deepEqual([w.e.keys, w.kept().map((r) => r.act)], [[], [act, late]]);
});

test("a sixth waiting one of the same phone is refused, on five other cards", async () => {
  const w = await make(), t = await w.agent({ state: "working" });
  for (let i = 1; i <= 6; i++) w.card({ name: `ACM-${i}` });
  for (let i = 1; i <= 5; i++) assert.equal((await w.send({ card: `ACM-${i}` })).is, "waits");
  assert.deepEqual(await w.send({ card: "ACM-6" }), { is: "no", why: "busy" });
  assert.equal((await w.send({ card: "ACM-5" })).is, "waits", "one in another's place isn't one more");
  assert.equal((await w.send({ card: "ACM-6" }, BEN)).is, "waits");
  assert.equal(t.status.state, "working");
});

test("when it can't be written down, nothing is typed", async () => {
  const w = await make(), t = await w.agent();
  fs.chmodSync(path.dirname(w.file), 0o500);
  try { assert.deepEqual(await w.send(), { is: "no", why: "write" }); } finally { fs.chmodSync(path.dirname(w.file), 0o700); }
  t.line = "a draft";
  const act = number();
  await w.send({ act });
  fs.chmodSync(path.dirname(w.file), 0o500);
  try { t.line = ""; await wait(6 * TIMES.look); assert.deepEqual(w.e.keys, []); } finally { fs.chmodSync(path.dirname(w.file), 0o700); }
  await until(async () => (await w.did1(act)).is === "in");
});

test("an agent that Herdr can't type into, and one whose Enter does nothing", async () => {
  const w = await make();
  await w.agent({ app: "nobodyknows" });
  assert.deepEqual(await w.send(), { is: "no", why: "agent" });
  assert.deepEqual(w.e.keys, []);
  const v = await make(), act = number();
  await v.agent();
  v.e.deaf = true;
  assert.ok(["waits", "unsure"].includes((await v.send({ act })).is));
  await until(async () => (await v.did1(act)).is === "unsure", 20000);
  await wait(3 * TIMES.rests);
  assert.equal(v.e.keys.filter((k) => k.includes("Bills")).length, 1, "and it isn't typed again");
});

test("nobody, then a start with those words: the card names who has them", async () => {
  const w = await make(), act = number();
  w.card({ terminal: null, steps: `- [ ] Pull the list down\n  - Didn't work (2026-12-27)\n  - Picture: ${w.pic}\n` });
  const r = await w.send({ act }), { sha } = w;
  assert.deepEqual([r.is, r.place], ["nobody", w.root]);
  const more = w.backs.adds("acme", sha(r.task));
  assert.deepEqual([more.files.length, w.backs.adds("shop", sha(r.task)), w.backs.adds("acme", sha("other"))], [1, null, null]);
  const t = await w.agent();
  more.takes("tb7");
  await more.begun({ id: t.address, made: t.created_ms }, "Claude Code");
  more.ends(true);
  assert.match(w.text(), /^terminal: "?t1"?$/m);
  assert.match(w.text(), /^tab: "?tb7"?$/m);
  assert.deepEqual(await w.did1(act), { is: "in", ...who(t) });
  assert.equal(w.backs.adds("acme", sha(r.task)), null);
});

test("another program writes over the card right after the new agent was put on it: it's put there again", async () => {
  const w = await make();
  w.card({ terminal: null });
  const r = await w.send(), old = w.text(), { put } = w.backs, { edit } = put;
  let n = 0;
  put.edit = async function (...a) { const x = await edit.apply(this, a); if (n++) return x; fs.writeFileSync(w.cardFile, old); return { ...x, text: old }; };
  const more = w.backs.adds("acme", w.sha(r.task));
  more.takes("tb7");
  await more.begun({ id: "t9", made: 5 });
  assert.equal(w.text(), old);
  await until(() => { w.backs.look(); return /^terminal: "?t9"?$/m.test(w.text()); });
  await until(() => w.kept()[0].began.done);
  fs.writeFileSync(w.cardFile, w.text().replace(/^terminal: .*$/m, "terminal: t50"));
  await wait(3 * TIMES.again);
  w.backs.look();
  await wait(100);
  assert.match(w.text(), /^terminal: t50$/m, "somebody's own word since then stays");
});

test("with no phone there only the engine is read, and only while it's tried", async () => {
  const w = await make(), t = await w.agent({ state: "working" });
  await w.send();
  const { reads } = w.m;
  w.l.end();
  await until(() => !reads.on);
  assert.equal(reads.engine.wanted, false);
  w.e.calls.length = 0;
  for (let i = 0; i < 20; i++) { w.e.tell("title", t.address, { title: `working ${i}` }); await wait(10); }
  assert.deepEqual(w.e.calls, [], "a title that turns wakes nothing");
  const { come } = reads;
  let came = 0;
  reads.come = function (...a) { came++; return come.apply(this, a); };
  w.e.says(t, "idle");
  await until(() => w.e.got.length);
  await until(() => w.kept()[0].state === "in");
  await until(() => !reads.engine.wanted);
  assert.deepEqual([came, reads.on, reads.sessions.by.size], [0, false, 0]);
});
});

// --- the program ends ---

const child = fileURLToPath(new URL("./phone-back-child.mjs", import.meta.url));
for (const [state, point, is, typed] of [["working", "waits", "waits", 0], ["idle", "going", "unsure", 0], ["idle", "typed", "unsure", 1]]) test(`the Mac's part is killed ${point === "typed" ? "after it typed" : `at "${point}"`}: ${is}, and nothing is typed twice`, async () => {
  const w = await make({ part: false }), t = await w.agent({ state }), act = number(), c = spawn(process.execPath, [child, w.h, act, w.sum(), point], { stdio: ["ignore", "inherit", "inherit"] });
  if (point === "typed") w.e.onEnter = () => c.kill("SIGKILL");
  await new Promise((r) => c.on("exit", r));
  assert.equal(w.kept()[0].state, point === "waits" ? "waits" : "going");
  await w.begin();
  assert.equal((await w.did1(act)).is, is);
  await wait(3 * TIMES.rests);
  assert.equal(w.e.got.length, typed);
  if (is === "waits") { w.e.says(t, "idle"); await until(async () => (await w.did1(act)).is === "in"); assert.equal(w.e.got.length, 1); }
  assert.ok(rests(t));
});

test("the words for one step, and a picture that's gone", () => {
  const step = (o) => ({ text: "Open it", failed: { day: "2026-12-27", said: "", pics: [], ...o } });
  const { text, files } = wordsFor({ id: "ACM-1", title: "Bills", file: "/elsewhere/ACM-1.md" }, [step({ pics: ["a", "b"] })], (p) => p === "b", "/h");
  assert.deepEqual([files, text.split("\n").slice(1, 4)], [["b"], ["Card: /elsewhere/ACM-1.md", "", "1. Open it (2026-12-27) [picture 1]"]]);
  assert.ok(HEAD.startsWith("---") && card().includes("To try"));
});
