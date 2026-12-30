// The parts under a phone's automations, each by itself: a run's log keeps its end, and what's asked of whoever runs the automations is taken once.
import test from "node:test";
import assert from "node:assert/strict";
import { runShellScript, LOG_MAX } from "../mods/ws-switcher/check.js";

const prints = (stdout, stderr = "", code = 0) => async () => ({ code, stdout, stderr });

test("a long run keeps its end, and says how much of its beginning went", async () => {
  const lines = Array.from({ length: 40000 }, (_, i) => `line ${i} of the copy`), all = `${lines.join("\n")}\n`;
  const r = await runShellScript(prints(all, "rsync: connection refused\n", 1), {});
  assert.ok(r.combined.endsWith("--- stderr ---\nrsync: connection refused\n"), "the end is there");
  assert.ok(r.combined.length <= LOG_MAX + 100);
  const [first, second] = r.combined.split("\n");
  assert.match(first, /^… \(cut here/);
  assert.match(second, /^line \d+ of the copy$/, "it goes on with a whole line");
  assert.equal(r.logCut.lines, Number(second.split(" ")[1]), "as many lines went as stood before it");
  assert.equal(r.logCut.chars, lines.slice(0, r.logCut.lines).join("\n").length + 1);
});
test("one line without an end is cut behind a blank, and a short run isn't cut", async () => {
  const r = await runShellScript(prints(`${"word ".repeat(80000)}end`), {});
  assert.ok(r.combined.endsWith("word end"));
  assert.match(r.combined.split("\n")[1], /^word word/);
  assert.equal(r.logCut.lines, 0);
  assert.equal((await runShellScript(prints("ok\n"), {})).logCut, null);
});

// --- the files that are taken once ---

import fs from "node:fs";
import { Asker, Taker, WAIT, SILENT } from "../mods/ws-switcher/phoneasks.js";

const dirs = [];
process.on("exit", () => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tick = (ms = 1) => new Promise((r) => setTimeout(r, ms));
const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const put = (f, t) => { fs.writeFileSync(`${f}.tmp`, t, { mode: 0o600 }); fs.renameSync(`${f}.tmp`, f); };
const move = (a, b) => { try { fs.renameSync(a, b); return true; } catch { return false; } };
function folder(clock) {
  const d = fs.mkdtempSync("/tmp/p6-asks."), how = { dir: () => d, read: text, put, move, now: () => clock.now };
  dirs.push(d);
  const asker = new Asker({ ...how, list: (at) => fs.readdirSync(at), drop: (f) => fs.rmSync(f, { force: true }), lives: (by) => clock.lives?.(by) ?? true, sleep: () => tick() });
  const taker = (did, by = { pid: 1 }, mv = move) => new Taker({ ...how, by: () => by, list: async (at) => fs.readdirSync(at), read: async (f) => { await tick(0); return text(f); }, put: async (f, t) => put(f, t), move: async (a, b) => { await tick(0); return mv(a, b); } }).on("run", async (ask, say) => { say({ step: "check" }); await tick(0); did.push(ask.act); return { is: "in", run: `r-${ask.act}` }; });
  return { d, asker, taker };
}
const id = (i) => ({ phone: "p0123456789", act: i.toString(16).padStart(16, "0") });

test("a runner and a window take the same ask at once, 200 times: it's done once each time", async () => {
  const { asker, taker } = folder({ now: 1000 }), did = [], a = taker(did), b = taker(did, { window: "w" });
  for (let i = 0; i < 200; i++) {
    asker.send(id(i), { do: "run" });
    const [end] = await Promise.all([asker.end(id(i)), a.look(), b.look()]);
    assert.deepEqual([end.is, end.run], ["in", `r-${id(i).act}`]);
    await Promise.all([a.look(), b.look()]); // and not again
    asker.clear(id(i));
  }
  assert.equal(did.length, 200);
  assert.equal(new Set(did).size, 200);
});

test("nobody takes it in time: it's taken back, and nobody can take it later", async () => {
  const clock = { now: 1000 }, { asker, taker, d } = folder(clock), did = [];
  asker.send(id(1), { do: "run" });
  clock.now += WAIT;
  assert.equal(asker.stands(id(1)).is, "waits");
  clock.now += 1;
  assert.equal(asker.stands(id(1)).is, "back");
  clock.now -= 500; // also by one whose clock says that there's still time
  await taker(did).look();
  await tick(5);
  assert.deepEqual([did, fs.readdirSync(d).length], [[], 1]);
});

test("a taker that wakes in the very last moment: it runs, or it's silent, and never both", async () => {
  let ran = 0, back = 0;
  for (let i = 0; i < 100; i++) {
    const clock = { now: 1000 }, { asker, taker } = folder(clock), did = [];
    asker.send(id(i), { do: "run" });
    clock.now += WAIT - 100;
    // It looked at the time before it was over, and moves the file after.
    const t = taker(did, { pid: 1 }, (a, b) => move(a, b)).look();
    if (i % 2) await tick(0);
    clock.now += 101;
    const end = await asker.end(id(i));
    await t;
    await tick(2);
    assert.equal(did.length, end.is === "in" ? 1 : 0, end.is);
    if (end.is === "in") ran++; else { assert.equal(end.is, "back"); back++; }
  }
  assert.equal(ran + back, 100);
});

test("a taken one is never done again, and its taker that's gone or silent leaves it open", async () => {
  const clock = { now: 1000 }, { asker, taker, d } = folder(clock), did = [];
  asker.send(id(1), { do: "run" });
  fs.renameSync(`${d}/${id(1).phone}-${id(1).act}.ask`, `${d}/${id(1).phone}-${id(1).act}.taken`); // it was killed right behind the move
  await taker(did).look();
  assert.deepEqual([did, asker.stands(id(1)).is], [[], "running"]);
  clock.now += SILENT + 1;
  assert.equal(asker.stands(id(1)).is, "lost");
  clock.now = 2000;
  clock.lives = () => false;
  assert.equal(asker.stands(id(1)).is, "lost");
  assert.equal(asker.stands(id(2)).is, "none");
});

test("one of a kind it doesn't know, a torn one and another's name stay where they are", async () => {
  const { asker, taker, d } = folder({ now: 1000 }), did = [];
  asker.send(id(1), { do: "allow" });
  fs.writeFileSync(`${d}/p0123456789-00000000000000aa.ask`, "{\"v\":1,");
  fs.copyFileSync(`${d}/${id(1).phone}-${id(1).act}.ask`, `${d}/p0123456789-00000000000000bb.ask`);
  await taker(did).look();
  await tick(5);
  assert.deepEqual([did, fs.readdirSync(d).filter((n) => n.endsWith(".ask")).length], [[], 3]);
  assert.equal(asker.stands(id(1), { over: true }).is, "back"); // whoever asked has ended, so it isn't taken any more
});

// --- a run's state ---

import { runWord } from "../mods/ws-switcher/autofacts.js";

test("what a run is, in one word for the Mac and a phone", () => {
  const ended = { status: "started", closed: 5, closedWhy: "finished" }, shell = { ...ended, kind: "shell" };
  const cases = [
    [{ status: "needs_auth" }, {}, "signin", "needs sign-in"], [{ status: "failed", check: true }, {}, "check", "check failed"], [{ status: "failed" }, {}, "failed", "failed"], [{ status: "waiting" }, {}, "waiting", "waiting"],
    [{ ...ended, timedOut: true, outcome: "failed" }, {}, "timeout", "timed out"], [{ ...shell, outcome: "failed", exitCode: 1 }, {}, "failed", "exit 1"], [{ ...shell, outcome: "nothing to do" }, {}, "nothing", "nothing to do"], [{ ...shell, outcome: "done", exitCode: 0 }, {}, "done", "exit 0"],
    [{ ...shell, outcome: null, closedWhy: "gone" }, {}, "closed", "closed"], [{ ...ended, reports: true }, {}, "unsaid", "no outcome"], [{ ...ended, reports: true }, { notifications: false }, "done", "finished, closed"],
    [{ status: "started" }, { agent: "working", live: true }, "running", "working"], [{ status: "started" }, { agent: "blocked", live: true }, "asks", "needs you"], [{ status: "started", turnOutcome: "failed" }, { agent: "done", live: true }, "failed", "finished"],
    [{ status: "started", stuck: true }, { live: true }, "asks", "needs you"], [{ status: "started" }, { young: true }, "running", "open"], [{ status: "started" }, {}, "closed", "closed"],
  ];
  for (const [r, how, state, also] of cases) assert.deepEqual(runWord(r, how), { state, also }, JSON.stringify([r, how]));
});
