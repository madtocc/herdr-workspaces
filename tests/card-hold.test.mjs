// One start at a time on a card: bin/herdr-ws-once card, and how a start goes through it (cardhold.js). A home of its own; the
// agents are sleeping stand-ins that write down that they began.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const bin = process.env.ONCE_BIN ?? fileURLToPath(new URL("../mods/ws-switcher/bin/", import.meta.url)), once = join(bin, "herdr-ws-once");
const { hold, holdBy, saysOf, wasMade, agentGone, nameLabel, Held, COUNTS } = await import(process.env.HOLD_JS ?? "../mods/ws-switcher/cardhold.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const asked = (home, args) => new Promise((r) => execFile(once, args.map(String), { env: { HOME: home, PATH: "/usr/bin:/bin" } }, (e, stdout, stderr) => r({ code: e ? e.code ?? null : 0, stdout, stderr })));
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// --- a starter: this file run with "start" <home> <card> <token> <dies at> <seconds its script takes, or a file it waits for> ---
if (process.argv[2] === "start") {
  const [home, card, token, dies, secs] = process.argv.slice(3), file = join(home, "cards", card), log = join(home, "agents");
  const at = (where) => { if (where === dies) process.kill(process.pid, "SIGKILL"); }, says = (x) => { console.log(x); process.exit(0); };
  const io = { once: (args) => asked(home, args), own: process.pid }, runs = (line, ...a) => spawn("/bin/sh", ["-c", line, "sh", ...a], { detached: true, stdio: "ignore" });
  try {
    const held = await hold(io, { ws: "acme", card, by: "phone", token });
    at("held");
    const on = Number(readFileSync(file, "utf8"));
    if (on && lives(on)) { await held.free(); says("on it already"); }
    await held.step("tree"); at("tree");
    const script = runs('case $1 in /*) until [ -e "$1" ]; do sleep 0.05; done ;; *) sleep "$1" ;; esac; echo "$2" >> "$3"', secs, card, join(home, "scripts")), over = new Promise((r) => script.on("exit", r));
    await held.step("setup", [process.pid, script.pid]); at("script runs");
    await over; await held.step("preparing"); at("script over");
    await held.run(); at("before the agent");
    const agent = runs('echo "$$ $1" >> "$2"; exec sleep 300', card, log); at("with the agent");
    await held.agent(agent.pid, "t1"); at("lock on the agent");
    writeFileSync(file, String(agent.pid)); at("card written");
    await held.free(); says("started");
  } catch (e) { if (!(e instanceof Held)) console.error(e); says(e instanceof Held ? "held" : "failed"); }
}

const skip = process.platform === "win32" ? "no phones there, so no lock" : false;
const root = realpathSync(mkdtempSync(join(tmpdir(), "card-hold-"))), sleepers = new Set(), homes = [];
console.log(`HOME: ${root}/h*`);
after(() => {
  for (const s of sleepers) s.kill("SIGKILL");
  for (const h of homes) for (const a of agentsOf(h)) if (lives(a.pid)) process.kill(a.pid, "SIGKILL");
  rmSync(root, { recursive: true, force: true });
});
function agentsOf(home, card = null) {
  const log = join(home, "agents");
  return (existsSync(log) ? readFileSync(log, "utf8") : "").split("\n").filter(Boolean).map((l) => ({ pid: Number(l.split(" ")[0]), card: l.slice(l.indexOf(" ") + 1) })).filter((a) => card === null || a.card === card);
}
function world() {
  const home = join(root, `h${homes.length + 1}`), dir = join(home, ".herdr/starting");
  mkdirSync(join(home, "cards"), { recursive: true });
  homes.push(home);
  return { home, dir, card: (...a) => asked(home, ["card", ...a]), code: async (...a) => (await asked(home, ["card", ...a])).code, file: (c) => join(dir, "acme", c),
    start: (card, token, dies = "-", secs = 0.1) => new Promise((r) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "start", home, card, token, dies, String(secs)], { stdio: ["ignore", "pipe", "inherit"] });
      let said = ""; p.stdout.on("data", (d) => { said += d; }); p.on("close", () => r(said.trim() || "killed"));
    }) };
}
const sleeper = () => { const s = spawn("/bin/sleep", ["600"], { stdio: "ignore" }); sleepers.add(s); return s; };
const end = (s) => new Promise((r) => { s.on("exit", () => { sleepers.delete(s); r(); }); s.kill("SIGKILL"); });
const me = process.pid;

// Side by side: each has a home of its own.
describe("a card's lock", { concurrency: 5 }, () => {
test("each verb's answers", { skip }, async () => {
  const w = world();
  assert.equal(await w.code("who", "acme", "ACM-1"), 1);
  assert.equal(existsSync(w.dir), false, "asking makes nothing");
  assert.equal(await w.code("free", "acme", "ACM-1", "a"), 0);
  assert.equal(await w.code("keep", "acme", "ACM-1", "a", me, 60, "phone tree 1 -"), 75, "nobody keeps what they never had");
  assert.equal(await w.code("take", "acme", "ACM-1", "a", me, 60, "phone preparing 1 -"), 0);
  assert.deepEqual(await w.card("take", "acme", "ACM-1", "b", me, 60, "window preparing 2 -"), { code: 75, stdout: "phone preparing 1 -\n", stderr: "" });
  assert.equal(await w.code("take", "acme", "ACM-1", "a", me, 60, "phone tree 3 -"), 0, "its own again");
  assert.deepEqual(await w.card("who", "acme", "ACM-1"), { code: 0, stdout: "phone tree 3 -\n", stderr: "" });
  assert.equal(await w.code("free", "acme", "ACM-1", "b"), 0);
  assert.equal(await w.code("who", "acme", "ACM-1"), 0, "another one's stays");
  assert.equal(await w.code("free", "acme", "ACM-1", "a"), 0);
  assert.equal(await w.code("who", "acme", "ACM-1"), 1);
  assert.equal(await w.code("take", "blog", "ACM-1", "b", me, 60, "x"), 0, "another workspace's card of that name");
  const lines = readFileSync(join(w.dir, "blog/ACM-1"), "utf8").split("\n");
  assert.equal(lines.length, 6);
  assert.deepEqual([lines[0], lines[3], lines[4], lines[5]], [String(me), "b", "x", ""]);
  // "mine" is whoever ran it.
  assert.equal(await w.code("take", "acme", "mine", "a", "mine", 60, "x"), 0);
  assert.equal(readFileSync(w.file("mine"), "utf8").split("\n")[0], String(me));
  for (const words of [[], ["take"], ["take", "acme", "A", "a", me, 60], ["take", "acme", "A", "a b", me, 60, "x"], ["take", "acme", "A", "a", "1,2,3", 60, "x"], ["take", "acme", "A", "a", "", 60, "x"], ["take", "acme", "A", "a", "x", 60, "x"],
    ["take", "acme", "A", "a", me, "soon", "x"], ["take", "acme", "A", "a", "-", 0, "x"], ["take", "acme", "A", "a", "-", 301, "x"], ["take", "acme", "A", "a", me, 60, ""], ["take", "acme", "A", "a", me, 60, "x\ny"], ["who", "acme"], ["go", "acme", "A"]]) {
    const r = await w.card(...words);
    assert.deepEqual([r.code, r.stdout], [2, ""], words.join(" "));
    assert.match(r.stderr, /^herdr-ws-once: usage: /);
  }
  const none = await w.card("take", "acme", "A", "a", 999999, 60, "x");
  assert.deepEqual([none.code, none.stderr], [2, "herdr-ws-once: there's no process 999999\n"]);
});

test("odd card names", { skip }, async () => {
  const w = world();
  for (const name of ["Größe & co", "it's $(touch x) `y`", "two  blanks ", "a\\tb", "*", "-k", "x".repeat(252), "ACM-1.new"]) {
    assert.equal(await w.code("take", "acme", name, "a", me, 60, "back\\slash %s"), 0, name);
    assert.deepEqual(await w.card("take", "acme", name, "b", me, 60, "x"), { code: 75, stdout: "back\\slash %s\n", stderr: "" }, name);
    assert.equal(await w.code("free", "acme", name, "a"), 0, name);
    assert.equal(await w.code("who", "acme", name), 1, name);
  }
  assert.deepEqual(readdirSync(join(w.dir, "acme")), []);
  for (const [ws, name] of [["acme", "../x"], ["acme", ".."], ["acme", ".lock"], ["acme", ""], ["", "x"], ["..", "x"], ["a/b", "x"], ["acme", "a/b"], ["acme", "a\nb"]]) {
    for (const words of [["take", ws, name, "a", me, 60, "x"], ["free", ws, name, "a"], ["who", ws, name]]) assert.equal(await w.code(...words), 2, `${words[0]} ${ws}/${name}`);
  }
});

test("it counts while one of its processes lives and its time isn't over", { skip }, async () => {
  const w = world(), a = sleeper(), b = sleeper();
  await w.code("take", "acme", "A", "a", `${a.pid},${b.pid}`, 60, "a");
  await end(a);
  assert.equal(await w.code("take", "acme", "A", "b", me, 60, "b"), 75, "the other one lives");
  await end(b);
  assert.equal(await w.code("who", "acme", "A"), 1);
  assert.equal(await w.code("take", "acme", "A", "b", me, 60, "b"), 0);
  assert.deepEqual(await w.card("keep", "acme", "A", "a", me, 60, "a"), { code: 75, stdout: "b\n", stderr: "" }, "the first one's next step");
  // Without a process: for its time. Then it's anybody's, and still its own while nobody took it.
  const over = async () => { for (let i = 0; i < 200; i++) { if (await w.code("who", "acme", "A") === 1) return; await wait(50); } assert.fail("it never ended"); };
  assert.equal(await w.code("keep", "acme", "A", "b", "-", 3, "b"), 0);
  assert.equal(await w.code("take", "acme", "A", "c", me, 60, "c"), 75);
  await over();
  assert.equal(await w.code("keep", "acme", "A", "b", "-", 1, "b"), 0, "it went on late");
  await over();
  assert.equal(await w.code("take", "acme", "A", "c", me, 60, "c"), 0);
  assert.equal(await w.code("keep", "acme", "A", "b", me, 60, "b"), 75);
  // On the agent's own process, without an end.
  const agent = sleeper();
  assert.equal(await w.code("keep", "acme", "A", "c", agent.pid, 0, "c"), 0);
  assert.equal(await w.code("take", "acme", "A", "d", me, 60, "d"), 75);
  await end(agent);
  assert.equal(await w.code("take", "acme", "A", "d", me, 60, "d"), 0);
});

test("a number that's another process's by now, a clock put back, a file that's none", { skip }, async () => {
  const w = world(), change = (f) => { const l = readFileSync(w.file("A"), "utf8").split("\n"); f(l); writeFileSync(w.file("A"), l.join("\n")); };
  await w.code("take", "acme", "A", "a", me, 0, "a");
  assert.equal(await w.code("who", "acme", "A"), 0);
  change((l) => { l[1] = `${me}@Thu_Jan_1_00:00:00_1970`; });
  assert.equal(await w.code("who", "acme", "A"), 1);
  assert.equal(await w.code("take", "acme", "A", "a", "-", 120, "a"), 0);
  change((l) => { l[2] = String(Number(l[2]) + 3600); });
  assert.equal(await w.code("who", "acme", "A"), 1, "an hour longer than it can have been given");
  for (const text of ["", "\n\n\n\n\n", "x", `${me}\n`, `${me}\nx\nsoon\na\nb\n`]) {
    writeFileSync(w.file("A"), text);
    assert.deepEqual(await w.card("who", "acme", "A"), { code: 1, stdout: "", stderr: "" }, JSON.stringify(text));
    assert.equal(await w.code("take", "acme", "A", "a", me, 60, "a"), 0);
  }
});

test("it can't write it down: 2 and a line, and what was there stays", { skip: skip || (process.getuid?.() === 0 && "root writes anywhere") }, async () => {
  const w = world(), full = (...a) => spawnSync("/bin/sh", ["-c", 'ulimit -f 0; exec "$@"', "sh", once, "card", ...a.map(String)], { env: { HOME: w.home, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  await w.code("take", "acme", "A", "a", me, 60, "a");
  // A limit of no bytes for files stands in for a full disk (there the shell itself is ended as it writes).
  for (const words of [["take", "acme", "B", "b", me, 60, "b"], ["keep", "acme", "A", "a", me, 60, "a2"]]) {
    const r = full(...words);
    assert.deepEqual([r.status, r.stdout], [2, ""]);
    assert.match(r.stderr, /can't (write|lock) /);
  }
  assert.equal((await w.card("who", "acme", "A")).stdout, "a\n");
  assert.equal(await w.code("who", "acme", "B"), 1);
  assert.equal(full("free", "acme", "A", "a").status, 0, "giving back needs no room");
  await w.code("take", "acme", "A", "a", me, 60, "a");
  chmodSync(join(w.dir, "acme"), 0o500);
  assert.equal(await w.code("take", "acme", "B", "b", me, 60, "b"), 2);
  const no = await w.card("free", "acme", "A", "a");
  chmodSync(join(w.dir, "acme"), 0o700);
  assert.equal(no.code, 2);
  assert.match(no.stderr, /can't take .* away/);
  assert.deepEqual(readdirSync(w.dir).sort(), [".lock", "acme"], "nothing half-written is left");
  const shut = world();
  writeFileSync(join(shut.home, ".herdr"), "");
  const r = await shut.card("take", "acme", "A", "a", me, 60, "a");
  assert.equal(r.code, 2);
  assert.match(r.stderr, /can't make /);
});

test("three at the same moment, 40 times: one has it", { skip }, async () => {
  const w = world();
  for (let i = 0; i < 40; i++) assert.deepEqual((await Promise.all(["window", "phone", "assistant"].map((by) => w.code("take", "acme", `ACM-${i}`, by, me, 60, by)))).sort(), [0, 75, 75]);
});

test("takers killed on the way leave nothing that lasts", { skip }, async () => {
  const w = world();
  for (let i = 0; i < 30; i++) {
    const c = spawn(once, ["card", "take", "acme", "A", `k${i}`, "mine", "60", "k"], { env: { HOME: w.home, PATH: "/usr/bin:/bin" }, stdio: "ignore" });
    await wait(i * 1.5); c.kill("SIGKILL");
    assert.equal(await w.code("free", "acme", "A", `k${i}`), 0);
  }
  await wait(100);
  assert.equal(await w.code("take", "acme", "B", "x", me, 60, "x"), 0);
});

// --- cardhold.js ---

test("a start through it: how long each step counts, on which processes, and what the next one is told", { skip }, async () => {
  const w = world(), agent = sleeper(), io = { once: (args) => asked(w.home, args), own: me, clock: () => 1798372758000 };
  const held = await hold(io, { ws: "acme", card: "A", by: "phone" });
  const now = () => { const [pids, , until, , says] = readFileSync(w.file("A"), "utf8").split("\n"); return { pids, left: until === "0" ? 0 : Number(until) - Date.now() / 1000, says }; };
  const is = (pids, seconds, says) => { const n = now(); assert.deepEqual([n.pids, n.says], [String(pids), says]); assert.ok(Math.abs(n.left - seconds) < 5, `${says}: ${n.left} s`); };
  is(me, 60, "phone preparing 1798372758000 -");
  await held.step("tree"); is(me, 60, "phone tree 1798372758000 -"); // nobody but the host behind it
  await held.step("setup", [me, agent.pid]); is(`${me},${agent.pid}`, 620, "phone setup 1798372758000 -");
  await held.run(); is("-", 120, "phone run 1798372758000 -");
  await held.agent(agent.pid, "t12"); is(agent.pid, 0, "phone agent 1798372758000 t12");
  await assert.rejects(hold(io, { ws: "acme", card: "A", by: "window" }), (e) => {
    assert.ok(e instanceof Held);
    assert.deepEqual([e.by, e.step, e.since, e.address, e.message], ["phone", "agent", 1798372758000, "t12", "Its agent runs already in t12, started from a phone."]);
    return true;
  });
  assert.equal(await held.free(), true);
  // Its process isn't known: a while longer.
  const other = await hold(io, { ws: "acme", card: "A", by: "assistant" });
  await other.agent(null, "t13"); is("-", 120, "assistant agent 1798372758000 t13");
  await other.free();
  const words = async (by) => { const h = await hold(io, { ws: "acme", card: "A", by }); const e = await hold(io, { ws: "acme", card: "A", by: "window" }).catch((x) => x); await h.free(); return e.message; };
  assert.deepEqual([await words("phone"), await words("assistant"), await words("window")], ["It's being started from a phone.", "It's being started from the assistant.", "It's being started in Herdr's window."]);
  assert.deepEqual(COUNTS, { preparing: 60, tree: 620, setup: 620, run: 120, agent: 0 });
  assert.deepEqual(["", "x", "phone run soon -", null].map(saysOf), [null, null, null, null]);
});

test("a step that finds it in other hands throws Held; one that can't be written down says so", { skip }, async () => {
  const w = world(), io = { once: (args) => asked(w.home, args), own: me };
  for (const next of [(h) => h.step("tree"), (h) => h.step("setup", [me]), (h) => h.run(), (h) => h.agent(me, "t1")]) {
    const held = await hold(io, { ws: "acme", card: "A", by: "phone" });
    await w.code("free", "acme", "A", readFileSync(w.file("A"), "utf8").split("\n")[3]);
    const other = await hold(io, { ws: "acme", card: "A", by: "window" });
    await assert.rejects(next(held), (e) => e instanceof Held && e.by === "window");
    assert.equal(await held.free(), true);
    assert.equal(await w.code("who", "acme", "A"), 0, "its free leaves the other's");
    await other.free();
    const gone = await hold(io, { ws: "acme", card: "A", by: "phone" });
    rmSync(w.file("A"));
    await assert.rejects(next(gone), (e) => e instanceof Held && e.by === null && e.message === "It's being started elsewhere.");
  }
  for (const r of [{ code: 2, stderr: "herdr-ws-once: can't write /x\n" }, { code: null }, undefined]) await assert.rejects(hold({ once: async () => r }, { ws: "acme", card: "A", by: "phone" }), (e) => !(e instanceof Held) && /^Nothing was started, because its start couldn't be written down(: herdr-ws-once didn't answer$|\. Make sure the folder ~\/\.herdr\/starting can be written and the disk has room, then try again\.$)/.test(e.message));
  const half = await hold({ once: async ([, verb]) => (verb === "take" ? { code: 0 } : { code: 2, stderr: "herdr-ws-once: can't write /x\n" }) }, { ws: "acme", card: "A", by: "phone" });
  for (const next of [() => half.step("tree"), () => half.run(), () => half.agent(me, "t1")]) await assert.rejects(next(), (e) => !(e instanceof Held) && /couldn't be written down\. Make sure/.test(e.message));
  const kept = await hold({ once: async () => ({ code: 0 }) }, { ws: "acme", card: "A", by: "phone" });
  assert.equal(await kept.free(), true);
  let n = 0; const lost = await hold({ once: async () => { if (n++) throw new Error("no"); return { code: 0 }; } }, { ws: "acme", card: "A", by: "phone" });
  assert.equal(await lost.free(), false, "never throws");
});

// --- a lock that outlives its agent, and a start that ended before it named one ---

test("an agent's lock whose agent has ended is taken; a live one's, and one that nobody can tell of, stays", { skip }, async () => {
  const w = world(), shell = sleeper(), says = "phone agent 1000 t12", who = async () => (await w.card("who", "acme", "A")).stdout.trim();
  const take = (there) => hold({ once: (args) => asked(w.home, args), own: me, there }, { ws: "acme", card: "A", by: "window" });
  const on = { pid: 5, shell: false, made: 900 };
  for (const [what, there, free] of [["it runs", async () => on, false], ["the engine is silent", async () => { throw new Error("no"); }, false], ["nobody asks", null, false],
    ["its terminal is gone", async () => null, true], ["only its shell is left", async () => ({ ...on, shell: true }), true], ["another terminal's address by now", async () => ({ ...on, made: 1100 }), true]]) {
    assert.equal(await w.code("take", "acme", "A", "p", shell.pid, 0, says), 0);
    assert.equal(await agentGone(saysOf(says), there), free, what);
    if (!free) { await assert.rejects(take(there), (e) => e instanceof Held && e.address === "t12", what); assert.equal(await who(), says, what); await w.code("free", "acme", "A", "p"); continue; }
    const mine = await take(there);
    assert.match(await who(), /^window preparing /, what);
    await mine.free();
  }
  // Somebody else took it while the engine was asked: theirs.
  assert.equal(await w.code("take", "acme", "A", "p", shell.pid, 0, says), 0);
  await assert.rejects(take(async () => { await w.code("free", "acme", "A", "p"); await w.code("take", "acme", "A", "q", me, 60, "assistant tree 5 -"); return null; }), (e) => e instanceof Held && e.by === "assistant");
  assert.equal(await agentGone(saysOf("phone run 1 tab:tb1"), async () => null), false, "only an agent's");
});

test("an old run is looked up by its label before it's taken", { skip }, async () => {
  const w = world(), agent = sleeper(), who = async () => (await w.card("who", "acme", "A")).stdout.trim(), heard = [];
  const old = async () => { assert.equal(await w.code("take", "acme", "A", "w", "-", 1, "window run 1000 name:ACM-1"), 0); while (await w.code("who", "acme", "A") === 0) await wait(100); };
  const take = (find, there = async () => ({ pid: agent.pid, shell: false, made: 1100 })) => hold({ once: (args) => asked(w.home, args), own: me, find: async (s) => { heard.push(s); return find(); }, there }, { ws: "acme", card: "A", by: "phone" });
  await old();
  await assert.rejects(take(async () => "t9"), (e) => e instanceof Held && e.address === "t9" && e.step === "agent" && e.by === "window");
  assert.match(await who(), /^window agent \d+ t9$/, "it stands on that agent from then on");
  assert.deepEqual(heard[0], { by: "window", step: "run", since: 1000, address: null, label: "name:ACM-1" });
  await end(agent);
  assert.equal(await w.code("who", "acme", "A"), 1);
  // The engine doesn't say: held, and the next one asks again.
  await old();
  for (let i = 0; i < 2; i++) { await assert.rejects(take(async () => { throw new Error("silent"); }), (e) => e instanceof Held && e.message === "Its last start may still be coming. Try again in a minute."); while (await who()) await wait(100); }
  // None came of it, or only a shell is left there.
  for (const [find, there] of [[async () => null], [async () => "t9", async () => ({ pid: me, shell: true, made: 1100 })], [async () => "t9", async () => null]]) { await old(); const mine = await take(find, there); assert.match(await who(), /^phone preparing /); await mine.free(); }
  // An hour later, and a start that came to its agent, whose process is known no more: the same.
  assert.equal(await w.code("take", "acme", "A", "w", "-", 1, "window agent 1000 t9"), 0);
  while (await who()) await wait(100);
  await assert.rejects(take(null, async () => ({ pid: me, shell: false, made: 900 })), (e) => e instanceof Held && e.address === "t9");
});

test("which terminal a start made", () => {
  const t = (o = {}, labels = { "herdr.tab": "tb1", where: "acme / app / ACM-1" }) => ({ address: "t1", state: "live", created_ms: 2000, labels, ...o }), name = { label: nameLabel("ACM-1"), since: 1000 };
  assert.equal(wasMade(t(), name), true);
  assert.equal(wasMade(t({ created_ms: 900 }), name), false, "an earlier start's");
  assert.equal(wasMade(t({ state: "finished" }), name), false);
  assert.equal(wasMade(t({}, { "herdr.tab": "tb1", where: "acme / ACM-11" }), name), false);
  assert.equal(wasMade(t({}, { "herdr.tab": "tb1", where: "acme / XACM-1" }), name), false);
  assert.equal(wasMade(t({}, { "herdr.tab": "tb1" }), name), null, "its place's name isn't written yet: nobody can tell");
  assert.equal(wasMade(t({ created_ms: 900 }, { "herdr.tab": "tb1" }), name), false);
  for (const mark of ["ws.phone", "ws.task", "ws.run"]) for (const where of [{}, { where: "acme / ACM-1" }]) assert.equal(wasMade(t({}, { "herdr.tab": "tb1", [mark]: "x", ...where }), name), false, `${mark}: whose it is`);
  assert.equal(wasMade(t({}, { "herdr.tab": "tb1", "ws.phone": "x" }), { label: "tab:tb1", since: 1000 }), true, "by its tab's number it's found whoever made it");
  assert.equal(wasMade(t({}, {}), name), false, "none of Herdr's tabs");
  assert.equal(wasMade(t({}, { where: "x / Größe & co" }), { label: nameLabel("Größe & co"), since: 1000 }), true);
  assert.equal(wasMade(t({ created_ms: 1 }), { label: "tab:tb1", since: 1000 }), true, "a tab's number is one start's alone");
  assert.equal(wasMade(t(), { label: "tab:tb2", since: 1000 }), false);
  for (const label of [undefined, "", "x", "name:%"]) assert.equal(wasMade(t(), { label, since: 0 }), false, String(label));
  assert.deepEqual(saysOf(`window run 5 ${nameLabel("a b")}`), { by: "window", step: "run", since: 5, address: null, label: "name:a%20b" });
  assert.match(new Held({ by: "window", step: "run", since: Date.now() - 60000 }).message, /may still be coming/);
  assert.equal(new Held({ by: "window", step: "run", since: Date.now() }).message, "It's being started in Herdr's window.");
});

// --- Git and the script, run with their own process in the lock ---

test("card run: the command's output, exit, place and environment are its own; the lock stands on it, then on who called", { skip }, async () => {
  const w = world(), lines = () => readFileSync(w.file("A"), "utf8").split("\n");
  await w.code("take", "acme", "A", "a", me, 60, "window preparing 1 -");
  const run = (seconds, ...cmd) => new Promise((r) => { const p = spawn(once, ["card", "run", "acme", "A", "a", String(seconds), "window setup 2 -", ...cmd], { cwd: join(w.home, "cards"), env: { HOME: w.home, PATH: "/bin:/usr/bin:/x y", ODD: "a b" }, stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; }); p.on("close", (code) => r({ code, out, err })); });
  const r = await run(620, "sh", "-c", 'echo "$PATH|$ODD|$PWD|$(umask)|$1"; echo oh >&2; head -1 "$HOME/.herdr/starting/acme/A"; exit 7', "sh", "it's $(x)  *"), [first, pids] = r.out.trim().split("\n");
  assert.equal(first, `/bin:/usr/bin:/x y|a b|${join(w.home, "cards")}|${process.umask().toString(8).padStart(4, "0")}|it's $(x)  *`);
  assert.deepEqual([r.code, r.err], [7, "oh\n"]);
  assert.ok(!pids.split(",").includes(String(me)), "not on who called");
  assert.deepEqual([lines()[0], lines()[4]], [String(me), "window setup 2 -"]);
  assert.ok(Math.abs(Number(lines()[2]) - Date.now() / 1000 - 60) < 5);
  assert.equal((await run(620, "sh", "-c", "exit 75")).code, 75);
  // Somebody else has it: nothing runs.
  await w.code("free", "acme", "A", "a"); await w.code("take", "acme", "A", "b", me, 60, "phone tree 1 -");
  assert.deepEqual(await run(620, "touch", join(w.home, "ran")), { code: 75, out: "phone tree 1 -\n", err: "" });
  assert.equal(existsSync(join(w.home, "ran")), false);
  await w.code("free", "acme", "A", "b");
  for (const words of [[], ["acme", "A", "a", "620", "x"], ["acme", "A", "a", "20", "x", "true"], ["acme", "A", "a", "soon", "x", "true"]]) assert.equal((await w.card("run", ...words)).code, 2);
});

test("card run: too long, and it's ended with all it started", { skip }, async () => {
  const w = world(), pid = join(w.home, "pid"), began = Date.now();
  await w.code("take", "acme", "A", "a", me, 60, "x");
  const r = await w.card("run", "acme", "A", "a", 22, "x", "sh", "-c", 'sleep 300 & echo $! > "$1"; wait', "sh", pid);
  assert.deepEqual([r.code, r.stderr], [124, "It took longer than 0 minutes and was ended.\n"]);
  assert.ok(Date.now() - began < 9000);
  assert.equal(lives(Number(readFileSync(pid, "utf8"))), false);
});

// A `date` that adds what's in ~/ahead: the Mac slept for that long.
function sleepy(w) {
  mkdirSync(join(w.home, "bin")); writeFileSync(join(w.home, "ahead"), "0");
  writeFileSync(join(w.home, "bin/date"), '#!/bin/sh\nn=$(/bin/date +%s)\nread -r a < "$HOME/ahead"\necho $((n + a))\n', { mode: 0o755 });
  const env = { HOME: w.home, PATH: `${w.home}/bin:/usr/bin:/bin` }, lock = () => { try { return readFileSync(w.file("A"), "utf8").split("\n"); } catch { return []; } };
  const run = (seconds, line) => { const p = spawn(once, ["card", "run", "acme", "A", "a", String(seconds), `window setup 2 ${w.home}`, "sh", "-c", line], { env, stdio: "ignore" }); sleepers.add(p); return { p, over: new Promise((r) => p.on("close", (code, signal) => { sleepers.delete(p); r(signal ?? code); })) }; };
  return { lock, run, ahead: (s) => { writeFileSync(join(w.home, "ahead.new"), String(s)); renameSync(join(w.home, "ahead.new"), join(w.home, "ahead")); }, who: () => spawnSync(once, ["card", "who", "acme", "A"], { env }).status, begun: until(() => lock()[0]?.includes(",") && existsSync(join(w.home, "begun"))) };
}
const until = async (fn, ms = 9000) => { for (const end = Date.now() + ms; ; await wait(20)) { const v = fn(); if (v) return v; if (Date.now() > end) assert.fail(`waited for ${fn}`); } };
const WAITS = 'touch "$HOME/begun"; i=0; while [ ! -e "$HOME/go" ] && [ $i -lt 600 ]; do sleep 0.05; i=$((i + 1)); done; echo over >> "$HOME/over"; exit 7';

test("card run: the Mac slept for longer than the lock counts, and it's kept anew; ten minutes are ten awake", { skip }, async () => {
  const w = world(), s = sleepy(w);
  await w.code("take", "acme", "A", "a", me, 60, "x");
  const r = s.run(620, WAITS); await s.begun;
  s.ahead(5000);
  await until(() => Number(s.lock()[2]) - Date.now() / 1000 > 5000);
  assert.equal(s.who(), 0);
  assert.equal(s.lock()[0].split(",").length, 2, "on both");
  writeFileSync(join(w.home, "go"), "");
  assert.equal(await r.over, 7);
  assert.equal(existsSync(join(w.home, "over")), true);
});

test("card run: somebody else took the card while the Mac slept: the command is ended with all it started, and theirs stays", { skip }, async () => {
  const w = world(), s = sleepy(w), child = join(w.home, "child");
  await w.code("take", "acme", "A", "a", me, 60, "x");
  const r = s.run(620, `sleep 300 & echo $! > "$HOME/child"; ${WAITS}`); await s.begun;
  await w.code("free", "acme", "A", "a"); await w.code("take", "acme", "A", "b", me, 0, "phone tree 1 -");
  s.ahead(5000);
  assert.equal(await r.over, 75);
  assert.deepEqual([existsSync(join(w.home, "over")), lives(Number(readFileSync(child, "utf8"))), s.lock()[3]], [false, false, "b"]);
});

test("card run ended hard: what watches its time ends with it", { skip }, async () => {
  const w = world(), s = sleepy(w);
  await w.code("take", "acme", "A", "a", me, 60, "x");
  const r = s.run(620, WAITS); await s.begun;
  // The runner and what watches, by the words they were called with.
  const mine = () => spawnSync("ps", ["-A", "-ww", "-o", "args="], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.includes(`card run acme A a 620 window setup 2 ${w.home} `));
  await until(() => mine().length >= 2);
  r.p.kill("SIGKILL");
  await r.over;
  await until(() => mine().length === 0);
  assert.equal(await w.code("who", "acme", "A"), 0, "its script runs");
  writeFileSync(join(w.home, "go"), "");
  await until(() => existsSync(join(w.home, "over")));
});

test("the host, the runner or the script ended alone: the lock stands as long as the script runs", { skip }, async () => {
  const w = world();
  // host: takes it and runs the script through it, as Herdr's exec does; ended hard with the script under way.
  const script = 'echo $$ >> "$HOME/on"; until [ -e "$HOME/go" ]; do sleep 0.05; done; echo over >> "$HOME/over"', runner = () => Number(readFileSync(w.file("A"), "utf8").split("\n")[0].split(",")[0]);
  for (const ends of ["host", "runner"]) {
    const host = spawn("/bin/sh", ["-c", '"$0" card take acme A a mine 60 x; "$0" card run acme A a 620 x sh -c "$1"; sleep 60', once, script], { env: { HOME: w.home, PATH: "/usr/bin:/bin" }, stdio: "ignore", detached: true });
    sleepers.add(host);
    for (let i = 0; i < 1000 && !(existsSync(join(w.home, "on")) && existsSync(w.file("A")) && readFileSync(w.file("A"), "utf8").split("\n")[0].includes(",")); i++) await wait(20);
    if (ends === "runner") process.kill(runner(), "SIGKILL");
    await end(host);
    assert.equal(await w.code("take", "acme", "A", "b", me, 60, "b"), 75, `${ends}: its script runs`);
    assert.equal(existsSync(join(w.home, "over")), false);
    writeFileSync(join(w.home, "go"), "");
    for (let i = 0; i < 100 && await w.code("who", "acme", "A") === 0; i++) await wait(100);
    assert.equal(existsSync(join(w.home, "over")), true, `${ends}: free only once it's over`);
    for (const f of ["on", "over", "go"]) rmSync(join(w.home, f));
  }
});

test("three starters each for 40 cards: one agent a card", { skip }, async () => {
  const w = world(), cards = [...Array(40)].map((_, i) => `ACM-${i}`), said = {};
  for (const c of cards) writeFileSync(join(w.home, "cards", c), "0");
  await Promise.all([0, 1, 2, 3, 4, 5].map(async (lane) => { for (let i = lane; i < 40; i += 6) {
    const r = await Promise.all([w.start(cards[i], "x"), w.start(cards[i], "y"), wait(60 + i * 12).then(() => w.start(cards[i], "z"))]);
    for (const x of r) said[x] = (said[x] ?? 0) + 1;
    assert.equal(agentsOf(w.home, cards[i]).length, 1, `${cards[i]}: ${r}`);
  } }));
  assert.equal(said.started, 40, JSON.stringify(said));
  assert.equal(said.failed, undefined);
});

test("a starter killed at each step, a second one right behind it: never two agents, never two scripts at once", { skip }, async () => {
  // What the second one hears, and whether the first one's agent is there.
  const ends = { held: ["started", 1], tree: ["started", 1], "script runs": ["held", 0], "script over": ["started", 1], "before the agent": ["held", 0], "with the agent": ["held", 1], "lock on the agent": ["held", 1], "card written": ["held", 1] };
  const w = world();
  await Promise.all(Object.entries(ends).map(async ([dies, [hears, agents]], i) => {
    const card = `ACM-${i}`;
    writeFileSync(join(w.home, "cards", card), "0");
    // A script that's to run on does so until the second one has said its word, however long a busy computer takes for that.
    const go = join(w.home, "go");
    assert.equal(await w.start(card, "a", dies, dies === "script runs" ? go : 0.1), "killed", dies);
    const second = await w.start(card, "b");
    await wait(100);
    assert.deepEqual([second, agentsOf(w.home, card).length], [hears, agents], dies);
    if (dies === "script runs") { // its script lived on alone, and ends
      writeFileSync(go, "");
      for (let k = 0; k < 100 && await w.code("who", "acme", card) === 0; k++) await wait(100);
      assert.equal(await w.start(card, "c"), "started", "free once the script is over");
      assert.equal(agentsOf(w.home, card).length, 1);
    }
  }));
});
});
