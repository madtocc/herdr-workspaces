// A spec's episode on a phone (phone/listens.js), with the Mac's part as worker.js makes it and no window: how far it is,
// making and stopping one once or not at all, its sound, and what a switched-off workspace never says.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { thingWords } from "../mods/ws-settings/phonelists.js";
import { started } from "../mods/ws-switcher/listen/files.js";
import { world, mac, endAll, quiet, number, sha, until, wait, SPEC, OTHER, THEIRS, ANN, BEN } from "./phone-listen-world.mjs";

const MAC = process.platform === "darwin" ? {} : { skip: "episodes are made on macOS only" };
after(endAll);

// An episode that's there, ready.
async function ready(o) {
  const w = world(), m = await mac(w, o), l = m.line();
  await m.start(l);
  const s = await m.ready(l);
  await quiet(w);
  return { w, m, l, s };
}

describe("on a phone", { concurrency: 4 }, () => {

test("press, the line drops, act_did, the episode is made with no window, and its sound comes whole, also after a cut", MAC, async () => {
  const w = world(), m = await mac(w), first = m.line();
  const shown = await m.listen(first);
  assert.deepEqual([shown.state, shown.about, shown.sign, typeof shown.n, shown.seen.length], ["none", "The script stays on this computer.", true, "number", 64]);
  const args = m.signed(shown), pressed = m.ask(first, "listen_start", args);
  first.end();                                                  // the line is gone before the answer is
  await pressed;
  const l = m.line();
  const did = await until(async () => { const d = await m.did(l, args.act); return d.is !== "running" && d; }, 30000);
  assert.deepEqual([did.is, did.listen.state === "none"], ["in", false]);
  const s = await m.ready(l);
  assert.deepEqual([s.script.length, s.script[0].who, s.mark.length, s.size > 40000, Math.abs(s.seconds - 40) < 1, s.made_at > Date.now() - 60000], [8, "Explains", 64, true, true, true]);
  assert.equal(m.keeps.length, 1, "the Mac was held awake for its job");
  assert.equal(w.spoken(), 1);

  const all = await m.sound({ mark: s.mark });
  assert.deepEqual([all.head, all.whole], [{ size: s.size, whole: s.size, mark: s.mark, seconds: s.seconds, kind: "sound" }, true]);
  assert.equal(sha(all.bytes), s.mark);
  // The line ends after the first piece, and it goes on from what's there.
  const cut = await m.sound({ mark: s.mark }, { after: (n, line) => { if (n === 1) line.end(); } });
  assert.deepEqual([cut.whole, cut.bytes.length > 0 && cut.bytes.length < s.size], [false, true]);
  const rest = await m.sound({ mark: s.mark, from: cut.bytes.length });
  assert.deepEqual([rest.head.size, rest.head.whole, rest.whole], [s.size - cut.bytes.length, s.size, true]);
  assert.equal(sha(Buffer.concat([cut.bytes, rest.bytes])), s.mark);
  // Another episode by now, or a sum that's none: changed, and nothing comes.
  for (const bad of [{ mark: "0".repeat(64) }, { mark: s.mark, from: s.size + 1 }, {}]) assert.equal((await m.sound(bad)).error, "changed", JSON.stringify(bad));
});

test("a press counts once: two phones at once, the window and a phone at once, and the same number twice", MAC, async () => {
  const w = world(), m = await mac(w), a = m.line(), b = m.line();
  w.put("hold", "");
  const [one, two] = await Promise.all([m.start(a, { who: ANN }), m.start(b, { who: BEN })]);
  assert.deepEqual([one.answer.is, two.answer.is], ["in", "in"]);
  assert.deepEqual([one.answer.joined, two.answer.joined].sort(), [false, true], "one made it, one joined it");
  assert.equal(one.answer.listen.job, two.answer.listen.job);
  const again = await m.ask(a, "listen_start", one.args);
  assert.deepEqual([again.is, again.joined], ["in", one.answer.joined]);
  await until(() => w.calls() === 1);
  await wait(500);
  assert.equal(w.calls(), 1, "one writer: one job");
  fs.rmSync(`${w.h}/hold`);
  await m.ready(a);
  await quiet(w);
  assert.equal(w.spoken(), 1);
  // Something else with the same number is no number.
  assert.deepEqual(await m.ask(a, "listen_start", { ...one.args, spec: OTHER }), { is: "no", why: "number" });

  // The window presses just before the phone's press arrives.
  const w2 = world(), m2 = await mac(w2), c = m2.line();
  w2.put("hold", "");
  const shown = await m2.listen(c);
  const args = m2.signed(shown);
  const window = w2.window("start");
  const answer = await m2.ask(c, "listen_start", args);
  assert.deepEqual([window.state, answer.is, answer.joined], ["writing", "in", true]);
  fs.rmSync(`${w2.h}/hold`);
  await m2.ready(c);
  await quiet(w2);
  assert.deepEqual([w2.calls(), w2.spoken()], [2, 1]);
});

test("a press is signed, holds what was shown, and says why it isn't done", MAC, async () => {
  const { w, m, l, s } = await ready();
  const made = w.spoken();
  const none = m.signed(s);
  delete none.sig;
  for (const [name, args, why] of [
    ["no signature", none, "signature"],
    ["another phone's key", { ...m.signed(s), sig: m.signed(s, { who: BEN }).sig }, "signature"],
    ["signed for another spec", { ...m.signed(s, { spec: OTHER }), spec: SPEC }, "text"],
    ["too old", m.signed(s, { at: Date.now() - 600000 }), "clock"],
  ]) assert.deepEqual(await m.ask(l, "listen_start", args), { is: "no", why }, name);
  // What was shown isn't so any more: an episode that's another one, a voice maker that's another one.
  const other = await m.ask(l, "listen_start", m.signed(s, { seen: "0".repeat(64) }));
  assert.deepEqual([other.why, other.now.state, other.now.mark], ["changed", "ready", s.mark]);
  const voice = await m.ask(l, "listen_start", m.signed(s, { about: "The script goes to another service." }));
  assert.deepEqual([voice.is, voice.why, voice.now.about], ["no", "changed", s.about]);
  w.settings({ listen: false });
  assert.deepEqual(await m.listen(l), { off: "listen" });
  assert.deepEqual(await m.ask(l, "listen_start", m.signed(s)), { is: "no", why: "off", off: "listen" });
  w.settings({ listen: true });
  await quiet(w);
  assert.equal(w.spoken(), made, "none of them made anything");
});

test("stopped by its number, never the one after it, and said in Settings > Phone", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  w.put("hold", "");
  const { answer } = await m.start(l), job = answer.listen.job;
  const stale = await m.ask(l, "listen_stop", { spec: SPEC, act: number(), job: "0123456789abcdef" });
  assert.deepEqual([stale.is, stale.why, stale.now.job], ["no", "changed", job]);
  const act = number(), stopped = await m.ask(l, "listen_stop", { spec: SPEC, act, job });
  assert.deepEqual([stopped.is, ["stopping", "none"].includes(stopped.listen.state), "joined" in stopped], ["in", true, false]);
  await quiet(w);
  assert.equal((await m.listen(l)).state, "none");
  assert.equal((await m.did(l, act)).is, "in");
  const late = await m.ask(l, "listen_stop", { spec: SPEC, act: number(), job });
  assert.deepEqual([late.why, late.now.state], ["changed", "none"]);
  fs.rmSync(`${w.h}/hold`);
  const lines = m.worker.looked.things.filter((t) => t.what === "listen").map((t) => thingWords(t));
  assert.deepEqual(lines, ["Stopped the episode of “Order emails”", "Made an episode of “Order emails”"]);
});

test("while one is made the old one can still be had, and a stop leaves it", MAC, async () => {
  const { w, m, l, s } = await ready();
  w.spec(SPEC, "Order emails", "\nAnd a receipt.\n");
  w.put("speak.json", { step: 9 });
  const old = await until(async () => { const x = await m.listen(l); return x.old && x; });
  w.put("hold", "");
  const { answer } = await m.start(l);
  assert.equal(answer.is, "in");
  const busy = await m.listen(l);
  assert.deepEqual([busy.state, busy.while.mark, busy.while.seconds, busy.while.made_at, busy.while.size, busy.while.old, busy.while.script.length], ["writing", s.mark, s.seconds, s.made_at, s.size, true, 8]);
  assert.equal((await m.sound({ mark: busy.while.mark })).whole, true);
  assert.notEqual(old.seen, busy.seen);
  fs.rmSync(`${w.h}/hold`);
  const next = await until(async () => { const x = await m.listen(l); return x.state === "ready" && x.mark !== s.mark && x; }, 60000);
  assert.deepEqual([next.old, next.n > busy.n], [undefined, true]);
});

test("a new one that's made in the middle of a sound doesn't mix into it", MAC, async () => {
  const { w, m, l, s } = await ready();
  w.put("speak.json", { step: 9 });
  let release;
  const held = new Promise((r) => { release = r; });
  const line = m.line();
  const got = m.sound({ mark: s.mark }, { l: line, after: (n, x) => { if (n === 1) { x.waiting = 1e6; held.then(() => { x.waiting = 0; }); } } });
  await until(() => line.sent.length === 1);
  w.window("start");
  const next = await until(async () => { const x = await m.listen(l); return x.state === "ready" && x.mark !== s.mark && x; }, 60000);
  release();
  const r = await got;
  assert.deepEqual([r.whole, sha(r.bytes)], [true, s.mark]);
  assert.equal((await m.sound({ mark: s.mark, from: 100 })).error, "changed");
  assert.equal((await m.sound({ mark: next.mark })).whole, true);
});

test("switched off in the middle of a sound, the workspace or the experiment: not one byte more, and no end", MAC, async () => {
  for (const [name, off, error] of [["the workspace", (w) => w.off("acme"), "not_there"], ["the experiment", (w) => w.settings({ listen: false }), "failed"]]) {
    const { w, m, s } = await ready();
    let sent = 0;
    const r = await m.sound({ mark: s.mark }, { after: (n) => { if (n === 1) { sent = n; off(w); } } });
    assert.deepEqual([r.whole, r.l.sent.length, sent, r.error], [false, 1, 1, error], name);
  }
});

test("nothing of a workspace that's off, by the same word as one that isn't there, and no path in any answer", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  // The other one holds the turn: its title is told only while its workspace is on.
  w.put("hold", "");
  w.window("start", THEIRS);
  await until(() => w.calls() === 1);
  await m.start(l);
  const waits = await until(async () => { const x = await m.listen(l, SPEC, { follow: true }); return x.state === "waiting" && x.waitsFor && x; });
  assert.equal(waits.waitsFor, "Parcels");
  const theirs = await m.listen(l, THEIRS);
  const press = m.signed(theirs, { spec: THEIRS });
  const nudges = () => l.said.filter((x) => x.what === "listen").length;
  w.off("shop");
  const hidden = await until(async () => { const x = await m.listen(l, SPEC, { follow: true }); return x.waitsFor === null && x; });
  assert.equal(hidden.state, "waiting");
  for (const [call, args] of [["listen", { spec: THEIRS }], ["listen_start", press], ["listen_stop", { spec: THEIRS, act: number(), job: theirs.job }], ["bytes", { what: "sound", spec: THEIRS, mark: "0".repeat(64) }]]) {
    assert.deepEqual(await m.ask(m.line(), call, { ...args, ws: "shop" }), { error: "not_there" }, `${call}, off`);
    assert.deepEqual(await m.ask(m.line(), call, { ...args, ws: "acme", spec: "acme/none" }), { error: "not_there" }, `${call}, none`);
  }
  assert.deepEqual(await m.did(l, press.act, ANN, "shop"), { is: "never" });
  // Followed and switched off: not one word more of it, also when it ends.
  const other = m.line();
  w.off();
  await until(async () => (await m.listen(other, THEIRS, { follow: true })).state === "writing");
  w.off("shop");
  fs.rmSync(`${w.h}/hold`);
  await quiet(w);
  await wait(500);
  assert.equal(other.said.filter((x) => x.what === "listen").length, 0);
  assert.ok(nudges() > 0, "its own one was nudged");
  const said = JSON.stringify(m.said());
  assert.ok(!said.includes(w.h) && !/"[^"]*(~\/|\/Users\/|\/private\/|\/var\/|\.herdr\/)/.test(said), "no path in any answer");
});

test("a follower hears of a step, an end and a changed file within a second, and nothing after follow: false", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  await m.listen(l, SPEC, { follow: true });
  const count = () => l.said.filter((x) => x.event === "changed" && x.what === "listen" && x.ws === "acme").length;
  w.put("hold", "");
  w.window("start");
  const began = Date.now();
  await until(() => count() === 1, 3000);
  assert.ok(Date.now() - began < 1000);
  await m.listen(l, SPEC, { follow: true });
  await wait(700);
  const steady = count();
  await wait(1200);
  assert.equal(count(), steady, "nothing changes, nothing is said");
  fs.rmSync(`${w.h}/hold`);
  await m.ready(m.line());
  await until(() => count() > steady, 3000);
  await m.listen(l, SPEC, { follow: false });
  await quiet(w);
  await wait(700);
  const then = count();
  w.put(".herdr/listen/acme/acme__order-emails/state.json", "{}");
  await wait(1000);
  assert.equal(count(), then);
});

test("what went wrong is the Mac's own words, without its paths", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  w.put("speak.json", { why: "Nobody is signed in", todo: `Look at ${w.h}/.herdr/settings.jsonc.` });
  await m.start(l);
  const s = await until(async () => { const x = await m.listen(l); return x.state === "failed" && x; }, 60000);
  assert.deepEqual([s.why, s.todo, s.kept, s.script.length], ["Nobody is signed in", "Look at •••.", true, 8]);
  await quiet(w);
});

test("while Specs is off nothing says that the spec is gone, so a phone keeps its copy", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  await m.start(l);
  const { mark } = await m.ready(l);
  await quiet(w);
  const shown = await m.listen(l), specs = async (on) => { w.settings({ specs: on, listen: true }); await m.worker.reads.papers.read("acme"); };
  await specs(false);
  const no = { error: "failed" };
  assert.deepEqual([await m.listen(l), await m.ask(l, "listen_start", m.signed(shown)), await m.ask(l, "listen_stop", { spec: SPEC, act: number(), job: "0123456789abcdef" })], [no, no, no]);
  assert.ok((await m.sound({ mark })).error);
  w.off("acme");
  assert.deepEqual(await m.listen(l), { error: "not_there" }, "and of a workspace that's off nothing");
  w.off();
  await specs(true);
  assert.equal((await m.listen(l)).mark, mark);
});

test("what was refused is told as it is by now, not as it was: a workspace or Listen switched off since, or the spec gone", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line(), got = {};
  w.put("hold", "");
  w.window("start", THEIRS);
  await until(() => w.calls() === 1);
  await m.listen(l, THEIRS);
  await m.start(l);
  const shown = await until(async () => { const x = await m.listen(l); return x.waitsFor && x; });
  const start = m.signed(shown, { about: "The script goes to another service." }), halt = { spec: SPEC, act: number(), job: "0123456789abcdef" };
  got.then = [(await m.ask(l, "listen_start", start)).now.waitsFor, (await m.ask(l, "listen_stop", halt)).now.waitsFor];
  w.off("shop");
  got.shop = [];
  for (const its of [await m.did(l, start.act), await m.did(l, halt.act), await m.ask(l, "listen_start", start), await m.ask(l, "listen_stop", halt)]) got.shop.push([its.why, its.now.waitsFor]);
  w.off();
  fs.rmSync(`${w.h}/hold`);
  const s = await m.ready(l);
  await quiet(w);
  const old = m.signed(s, { seen: "0".repeat(64) });
  got.ready = (await m.ask(l, "listen_start", old)).now.script.length;
  w.settings({ listen: false });
  got.listen = [await m.did(l, old.act), await m.ask(l, "listen_start", old)];
  w.settings({ listen: true });
  fs.rmSync(`${w.h}/.herdr/workspaces/acme/specs/order-emails/spec.md`);
  got.gone = await m.did(l, old.act);
  const none = [["changed", null], ["changed", null], ["changed", null], ["changed", null]], off = { is: "no", why: "changed", now: { off: "listen" } };
  assert.deepEqual(got, { then: ["Parcels", "Parcels"], shop: none, ready: 8, listen: [off, off], gone: { is: "no", why: "changed", now: null } });
});

// Once: at the next `show` that runs after the command `after` (null: the next one), `then` happens before its answer is here.
function meanwhile(m, after, then) {
  const its = m.worker.listens;
  let armed = after === null;
  its.command = async function (ws, words) {
    const r = await Object.getPrototypeOf(its).command.call(its, ws, words);
    if (armed && words[0] === "show") { delete its.command; then(); }
    if (words[0] === after) armed = true;
    return r;
  };
}
test("switched off while the command runs: a press's answer, and what's asked of it later, say nothing of the spec", MAC, async () => {
  const w = world();
  // acme's specs lie in a folder that shop has too, so switching shop off withholds them while acme stays on.
  w.put(".herdr/workspaces/shop/workspace.jsonc", { name: "Shop", root: `${w.h}/work/shop`, folders: [`${w.h}/.herdr/workspaces/acme/specs`], decisions: { keep: "out" } });
  const m = await mac(w), l = m.line(), got = {};
  // One call with shop switched off during the `show` after the command `after`, and on again. An answer of `listen` shows as its state.
  const during = async (after, call) => {
    meanwhile(m, after, () => w.off("shop"));
    const r = await call();
    w.off();
    const state = (x) => x && (x.now?.state ?? x.listen?.state);
    return state(r) ? { is: r.is, told: state(r) } : r;
  };
  w.put("hold", "");
  const shown = await m.listen(l), args = m.signed(shown);
  got.refusedStart = await during(null, () => m.ask(l, "listen_start", m.signed(shown, { about: "Another." })));
  got.start = await during("start", () => m.ask(l, "listen_start", args));
  got.did = await during(null, () => m.did(l, args.act));
  const { job } = await m.listen(l);
  got.refusedStop = await during(null, () => m.ask(l, "listen_stop", { spec: SPEC, act: number(), job: "0123456789abcdef" }));
  got.stop = await during("stop", () => m.ask(l, "listen_stop", { spec: SPEC, act: number(), job }));
  const no = { error: "not_there" };
  assert.deepEqual(got, { refusedStart: no, start: { is: "in", joined: false }, did: { is: "in", joined: false }, refusedStop: no, stop: { is: "in" } });
  fs.rmSync(`${w.h}/hold`);
  await quiet(w);
});

// Before the command `verb` runs, `first` is waited for.
function before(m, verb, first) {
  const its = m.worker.listens;
  its.command = async function (ws, words) {
    if (words[0] === verb) await first();
    return Object.getPrototypeOf(its).command.call(its, ws, words);
  };
}
const FOLDER = ".herdr/listen/acme/acme__order-emails";

test("a press that would join one that's over by then makes no second one", MAC, async () => {
  const w = world(), m = await mac(w, { grace: 60000 }), l = m.line();
  w.put("hold", "");
  w.window("start");
  const shown = await m.listen(l), args = m.signed(shown);
  // The job ends between the look and the command.
  before(m, "start", async () => { fs.rmSync(`${w.h}/hold`); await quiet(w); });
  const answer = await m.ask(l, "listen_start", args);
  assert.deepEqual([answer.is, answer.why, answer.now.state], ["no", "changed", "ready"]);
  assert.equal((await m.did(l, args.act)).why, "changed");
  await quiet(w);
  assert.equal(w.spoken(), 1);
});

test("a press whose command comes later than the grace isn't taken: never, and nothing is made or stopped", MAC, async () => {
  const w = world(), m = await mac(w, { grace: 300 }), l = m.line(), late = () => wait(500);
  before(m, "start", late);
  const { args, answer } = await m.start(l);
  assert.deepEqual(answer, { is: "never" });
  assert.deepEqual(await m.did(l, args.act), { is: "never" });
  await quiet(w);
  assert.deepEqual([(await m.listen(l)).state, w.calls()], ["none", 0]);
  w.put("hold", "");
  w.window("start");
  before(m, "stop", late);
  const { job } = await m.listen(l);
  assert.deepEqual(await m.ask(l, "listen_stop", { spec: SPEC, act: number(), job }), { is: "never" });
  assert.equal((await m.listen(l)).state, "writing", "it goes on");
  fs.rmSync(`${w.h}/hold`);
  await quiet(w);
});

test("beside the lock a killed job left, the Mac is held awake for the new one, never for whoever has its number now", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line();
  w.put(`${FOLDER}/.making/owner.json`, { pid: process.pid, started: "then" }); // the dead one's number is this test's by now
  w.put("hold", "");
  assert.equal((await m.start(l)).answer.is, "in");
  assert.deepEqual([m.keeps.length, m.keeps.includes(process.pid)], [1, false]);
  fs.rmSync(`${w.h}/hold`);
  await quiet(w);
});

test("a follower hears of a job's end also beside an older job's lock", MAC, async () => {
  const w = world(), m = await mac(w), l = m.line(), job = spawn("/bin/sleep", ["30"]);
  try {
    w.put(`${FOLDER}/.making/owner.json`, { pid: process.pid, started: "then" });
    w.put(`${FOLDER}/.begun.json`, { pid: job.pid, started: started(job.pid) });
    w.put(`${FOLDER}/job.json`, { state: "writing" });
    assert.equal((await m.listen(l, SPEC, { follow: true })).state, "writing");
    await wait(200);
    job.kill("SIGKILL");
    await until(() => l.said.some((x) => x.what === "listen"), 3000);
  } finally { job.kill("SIGKILL"); }
});

test("the job is killed between the new sound and the state: the sound that's there can still be had", MAC, async () => {
  const { w, m, l, s } = await ready();
  w.put("speak.json", { step: 9 });
  const end = `import fs from "node:fs";const to=fs.renameSync;fs.renameSync=(a,b)=>{to(a,b);if(String(b).endsWith("episode.m4a"))process.kill(process.pid,"SIGKILL")};`;
  assert.equal(w.window("job", SPEC, ["--import", `data:text/javascript,${encodeURIComponent(end)}`]), "SIGKILL");
  const now = await m.listen(l);
  assert.deepEqual([now.state, now.mark !== s.mark], ["ready", true]);
  assert.equal((await m.sound({ mark: now.mark })).whole, true);
});

// The program ends at one point of a press, and another one is asked what became of it.
async function killed(point) {
  const w = world(), act = number();
  w.put("hold", "");
  const child = spawn(process.execPath, [fileURLToPath(new URL("./phone-listen-child.mjs", import.meta.url)), w.h, point, act], { stdio: ["ignore", "pipe", "inherit"] });
  const code = await new Promise((r) => child.on("close", (c, signal) => r(signal ?? c)));
  assert.equal(code, "SIGKILL", point);
  const m = await mac(w, { grace: 300 }), l = m.line();
  const did = await until(async () => { const d = await m.did(l, act); return d.is !== "running" && d; }, 20000);
  return { w, m, l, did };
}
test("the program ends between writing the press down and starting it: it never came, and nothing is made", MAC, async () => {
  const { w, m, l, did } = await killed("before");
  assert.deepEqual(did, { is: "never" });
  assert.deepEqual([(await m.listen(l)).state, w.calls()], ["none", 0]);
});
test("the program ends after the start and before the answer: it's in, and the job goes on", MAC, async () => {
  const { w, m, l, did } = await killed("after");
  assert.equal(did.is, "in");
  assert.equal(m.keeps.length, 1, "the next one holds the Mac awake for its job");
  fs.rmSync(`${w.h}/hold`);
  await m.ready(l);
  await quiet(w);
  assert.equal(w.spoken(), 1);
});
});
