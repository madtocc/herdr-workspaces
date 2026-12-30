// More of a card's start from a phone: the steps nobody was there for, which a new agent gets, go through what the Mac owes the card
// (phone/owes.js) too; fish and bash as the person's shell; the Mac's part switched off, or its lock in other hands, while a script runs.
// A shell that isn't on this machine is left out: FISH=/path/to/fish names one.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CARD } from "./phone-back-world.mjs";
import { world as backWorld } from "./phone-card-start-back.mjs";
import { world as cardWorld } from "./phone-card-start-world.mjs";
import { endOf, number, until, wait } from "./phone-start-world.mjs";

const ends = [], own = (f) => fileURLToPath(new URL(f, import.meta.url));
const child = (f, ...args) => new Promise((done) => spawn(process.execPath, [own(f), ...args], { stdio: ["ignore", "ignore", "inherit"] }).on("exit", (code, signal) => done(endOf(code, signal))));
after(async () => { for (const f of ends.reverse()) await f(); });
const DONE = "terminal: t50\ntab: tb50\n"; // the agent it had, which is gone
const withSteps = async (begin = true) => {
  const w = await backWorld();
  ends.push(() => w.stop());
  w.card({ terminal: "t50", tab: "tb50" });
  if (begin) await w.begin();
  return w;
};
const starts = (w, task) => w.m.starts1(w.l, "agent claude", { task });
const settled = (w) => until(async () => !w.m.start.runs.size && !w.owed().length && await w.lock() === null, 9000);

describe("steps that nobody was there for, sent to a new agent", { concurrency: 4 }, () => {
test("it's owed on the disk before the agent is asked for; the card names it, its column stays, the lock is free", async () => {
  const w = await withSteps(), act = number(), { is, task } = await w.send({ act });
  assert.equal(is, "nobody");
  let at = null;
  w.e.once("run", () => { at = { owed: w.owed(), text: w.text() }; });
  const r = await starts(w, task);
  assert.deepEqual([r.is, at.owed.length, at.owed[0].card, at.owed[0].session, at.text.includes(DONE)], ["in", 1, CARD, null, true]);
  await settled(w);
  assert.deepEqual([w.field("terminal"), w.field("tab"), w.field("status"), w.e.runs.length], [r.session, w.e.runs[0].labels["herdr.tab"], "review", 1]);
  assert.equal((await w.did1(act)).session, r.session);
  assert.equal((await starts(w, task)).open?.session, r.session, "the same words again lead there");
  assert.equal(w.e.runs.length, 1);
});

test("a card that can't be written: the lock stands on the agent, and is given back once the card names it", async () => {
  const w = await withSteps(), { task } = await w.send(), dir = path.dirname(w.cardFile);
  let r;
  fs.chmodSync(dir, 0o500);
  try {
    r = await starts(w, task);
    await until(() => !w.m.start.runs.size);
    assert.deepEqual([r.is, (await w.lock())?.address, w.owed()[0]?.session], ["in", r.session, r.session]);
    assert.equal((await starts(w, task)).why, "held");
  } finally { fs.chmodSync(dir, 0o700); }
  await settled(w);
  assert.deepEqual([w.field("terminal"), w.e.runs.length], [r.session, 1]);
});

test("Herdr refuses it: nothing is owed, the card is as it was, and the next one goes through at once", async () => {
  const w = await withSteps(), { task } = await w.send(), was = w.text();
  w.e.answers = "refuse";
  assert.equal((await starts(w, task)).why, "engine");
  await settled(w);
  assert.equal(w.text(), was);
  w.e.answers = "ok";
  assert.equal((await starts(w, task)).is, "in");
});

test("its agent has ended, and the shell under it stays: the card names the new one all the same", async () => {
  const w = await withSteps(), old = await w.agent();
  w.e.quits(old);
  w.card({ terminal: old.address, tab: "tb1" });
  const { is, task } = await w.send();
  assert.equal(is, "nobody");
  const r = await starts(w, task);
  assert.equal(r.is, "in");
  await settled(w);
  await wait(300);
  assert.deepEqual([w.field("terminal"), w.e.runs.length], [r.session, 1]);
});

test("one that ended at once is taken off the card, and the steps are on offer again", async () => {
  const w = await withSteps(), act = number(), { task } = await w.send({ act });
  w.m.start.times.looks = 60000; // it's looked at until it ended here, however late that is
  w.e.plays = (t) => { t.pid = process.pid; };
  const r = await starts(w, task);
  assert.equal(r.is, "in");
  w.e.ends(w.e.terminals.get(r.session), 1, "not signed in");
  await settled(w);
  assert.equal((await w.did1(act)).is, "nobody");
  assert.notEqual(w.field("terminal"), r.session);
});

for (const [point, runs] of [["before run", 0], ["after run", 0], ["after answer", 1]]) test(`the Mac's part ends ${point}: at most one agent, and the card is free once that's known`, async () => {
  const w = await withSteps(false), act = number();
  assert.equal(await child("./phone-card-start-back.mjs", w.h, act, w.sum(), point), "SIGKILL");
  assert.equal(w.e.runs.length, runs);
  await w.begin();
  if (runs) {
    await settled(w);
    assert.equal(w.field("terminal"), w.e.list()[0].address);
    assert.equal((await w.did1(act)).is, "in");
  } else {
    const r = await w.did1(act);
    assert.deepEqual([r.is, w.text().includes(DONE)], ["nobody", true]);
    // Before the word is on the disk the lock goes with its process; behind it nobody knows whether an agent runs.
    if (point === "after run") assert.equal((await starts(w, r.task)).why, "held");
  }
  assert.equal(w.e.runs.length, runs);
});

test("the Mac's part ends while it asks for the agent, and the card can't be written then: the lock is put on the agent", async () => {
  const w = await withSteps(false), dir = path.dirname(w.cardFile);
  w.e.answers = "never";
  let c = null;
  w.e.once("run", () => c.kill("SIGKILL"));
  await new Promise((done) => { c = spawn(process.execPath, [own("./phone-card-start-back.mjs"), w.h, number(), w.sum(), "-"], { stdio: ["ignore", "ignore", "inherit"] }); c.on("exit", done); });
  const [t] = w.e.list();
  fs.chmodSync(dir, 0o500);
  try {
    await w.begin();
    await until(async () => (await w.lock())?.address === t.address);
    assert.match(w.text(), /^terminal: t50$/m);
  } finally { fs.chmodSync(dir, 0o700); }
  await settled(w);
  assert.deepEqual([w.field("terminal"), w.e.runs.length], [t.address, 1]);
});
});

const FISH = [process.env.FISH, "/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/usr/bin/fish"].find((f) => f && fs.existsSync(f)), BASH = ["/bin/bash", "/usr/bin/bash"].find((f) => fs.existsSync(f));
const world = async (o, line) => { const w = await cardWorld(o); ends.push(() => w.stop()); w.script(line); return w.begin(); };
const press = async (w, args) => { const a = await w.asks(args); await w.send(a); return w.end(a.n); };

for (const [name, shell] of [["bash", BASH], ["fish", FISH]]) describe(`${name} as the login shell`, { concurrency: 4, skip: !shell && `no ${name} here` }, () => {
  test("the worktree, the script with its variables, the agent", async () => {
    const w = await world({ shell }, `x="it's  two"; printf '%s|%s|%s\\n' "$HERDR_BRANCH" "$PWD" "$x" >> "$HOME/script.log"`), r = await press(w);
    assert.deepEqual([r.is, r.card, w.ran()], ["in", "in", [`task/acm-14-sign-in|${w.tree}|it's  two`]]);
  });
  test("a script that fails: its code, its words and nothing of the shell's own files", async () => {
    const w = await world({ shell }, "echo out; echo err >&2; exit 7"), r = await press(w);
    assert.deepEqual([r.is, r.why, r.code, r.late, r.said, w.e.runs.length], ["no", "script", 7, false, "out\nerr", 0]);
  });
  // Bash with -i gives each command a group of its own.
  test("one that hangs is ended with all it began", async () => {
    const w = await world({ shell, runs: { long: 1500 } }, `sleep 61 & echo $! > "$HOME/pid"; echo Building; wait`), r = await press(w);
    assert.deepEqual([r.why, r.code, r.late, r.said], ["script", null, true, "Building"]);
    const left = Number(fs.readFileSync(`${w.h}/pid`, "utf8"));
    try { assert.throws(() => process.kill(left, 0), /ESRCH/); } finally { try { process.kill(left); } catch {} }
  });
  test("one that ends its parent doesn't end the Mac's part", async () => {
    const w = await world({ shell }, "echo so; kill -9 $PPID; sleep 5"), r = await press(w);
    assert.deepEqual([r.why, r.late, w.e.runs.length], ["script", false, 0]);
  });
  test("Git's own words when the worktree can't be made", async () => {
    const w = await world({ shell }, "echo no");
    fs.mkdirSync(`${w.h}/.herdr/worktrees`, { recursive: true });
    fs.writeFileSync(`${w.h}/.herdr/worktrees/app`, "a file");
    const r = await press(w);
    assert.deepEqual([r.why, /fatal|could not/i.test(r.said), w.ran().length], ["tree", true, 0]);
  });
});

describe("while a script runs", { concurrency: 2 }, () => {
  test("the Mac's part is switched off: the script runs to its end, once, the card stays held till then, no agent", async () => {
    const w = await world({}, `touch "$HOME/begun"; sleep 3; echo ran >> "$HOME/script.log"`), was = w.text(), a = await w.asks();
    await w.m.ends();
    assert.equal(await child("./phone-card-start-child.mjs", w.h, "off in script", a.text), 0);
    assert.deepEqual(w.ran(), [], "it still runs");
    await w.begin();
    const now = await w.did(a.n);
    assert.deepEqual([now.is, now.step], ["running", "setup"]);
    const other = await w.pressed({ way: "folder" });
    assert.deepEqual([other.why, other.held?.starting?.step], ["held", "setup"]);
    await until(() => w.ran().length === 1 && w.who() === null, 9000);
    assert.deepEqual([w.text(), w.e.runs.length, w.owed().length], [was, 0, 0]);
    assert.deepEqual(await w.did(a.n), { is: "never", step: "setup" });
    assert.equal((await press(w)).is, "in");
    assert.equal(w.e.runs.length, 1);
  });
  test("the lock is in other hands when its time begins anew: the script is ended, no agent, and it stays with them", async () => {
    const w = await world({ runs: { renew: 200 } }, `echo $$ > "$HOME/pid"; touch "$HOME/begun"; sleep 30; echo ran >> "$HOME/script.log"`), was = w.text(), a = await w.asks(), lock = `${w.h}/.herdr/starting/acme/ACM-14`;
    w.send(a).catch(() => {});
    await until(() => fs.existsSync(`${w.h}/begun`), 9000);
    // As after a long sleep: the time was over, and a window took it.
    fs.rmSync(lock, { recursive: true });
    assert.equal(await new Promise((done) => spawn("/bin/sh", [w.m.goesOn.once, "card", "take", "acme", "ACM-14", "theirs", String(process.pid), "60", `window preparing ${Date.now()} -`], { env: { HOME: w.h, PATH: "/usr/bin:/bin" }, stdio: "ignore" }).on("exit", done)), 0);
    const r = await w.end(a.n);
    assert.deepEqual([r.is, r.why, r.held?.starting?.by], ["no", "held", "mac"]);
    await wait(100);
    assert.throws(() => process.kill(Number(fs.readFileSync(`${w.h}/pid`, "utf8")), 0), /ESRCH/);
    assert.deepEqual([w.text(), w.ran(), w.e.runs.length, / window|window /.test(w.who() ?? "")], [was, [], 0, true]);
  });
});
