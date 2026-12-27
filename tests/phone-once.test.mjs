// One conversation, one session: bin/herdr-ws-once, the launcher's guard (HERDR_WS_ONCE=1) and History's Resume. The agents are
// stand-ins that write down that they started, and stay.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "../scripts/drive.mjs";

const bin = process.env.ONCE_BIN ?? fileURLToPath(new URL("../mods/ws-switcher/bin/", import.meta.url)), once = join(bin, "herdr-ws-once"), launcher = join(bin, "herdr-ws-agent");
const skip = process.platform === "win32" ? "no lock there, and the word is never given" : false;
const root = realpathSync(mkdtempSync(join(tmpdir(), "phone-once-"))), alive = new Set();
after(() => { for (const c of alive) c.kill("SIGKILL"); rmSync(root, { recursive: true, force: true }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 600; i++) { const v = f(); if (v) return v; await wait(20); } assert.fail(`never: ${what}`); };

let homes = 0;
// A home with stand-ins for the agents, and what runs in it.
function world() {
  const home = join(root, `h${++homes}`), tools = join(home, "tools"), log = join(home, "started"), going = join(home, ".herdr/resume/going");
  mkdirSync(join(home, "work"), { recursive: true }); mkdirSync(tools);
  writeFileSync(log, "");
  for (const a of ["claude", "codex", "agy", "pi"]) { writeFileSync(join(tools, a), `#!/bin/sh\necho "$$ ${a} \${HERDR_WS_ONCE:-}" >> "$HOME/started"\nexec sleep 600\n`); chmodSync(join(tools, a), 0o755); }
  const env = (t, more) => ({ HOME: home, PATH: `${tools}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh", TMPDIR: root, HC_TERMINAL_ID: t, HC_TERMINAL_SOCKET: "/nowhere/default.sock", ...more });
  const start = (words, { t = "t1", more = { HERDR_WS_ONCE: "1" }, before = [] } = {}) => {
    const [cmd, ...args] = [...before, launcher, ...words], c = spawn(cmd, args, { cwd: join(home, "work"), env: env(t, more), stdio: ["ignore", "pipe", "pipe"] });
    c.said = ""; c.stderr.on("data", (d) => { c.said += d; }); c.stdout.on("data", (d) => { c.said += d; });
    alive.add(c);
    c.ended = new Promise((r) => c.on("close", (code) => { alive.delete(c); c.over = true; r(code); }));
    return c;
  };
  const ask = (...a) => spawnSync(once, a, { env: env("t9"), encoding: "utf8" });
  const ran = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
  const files = () => (existsSync(going) ? readdirSync(going).filter((f) => !f.startsWith(".")) : []);
  return { home, going, env, start, ask, ran, files, runs: (n = 1) => until(() => ran().length >= n, `${n} agents started`) };
}
const end = async (c) => { c.kill("SIGKILL"); await c.ended; };

test("two at the same moment, 50 times: one agent, and the other one says where", { skip }, async () => {
  // Five side by side, ten rounds each.
  await Promise.all([...Array(5)].map(async () => { const w = world(); for (let i = 0; i < 10; i++) await round(w, i); }));
  async function round(w, i) {
    const had = w.ran().length, two = ["t1", "t2"].map((t) => w.start(["claude", "--resume", `c-${i}`], { t }));
    const code = await Promise.race(two.map((c) => c.ended));
    assert.equal(code, 75, two.map((c) => c.said).join(""));
    const [lost, won] = two[0].over ? two : [two[1], two[0]];
    assert.equal(lost.said, `That conversation is open already, in ${won === two[0] ? "t1" : "t2"}\n`);
    await w.runs(had + 1);
    assert.ok(!won.over);
    assert.deepEqual(w.ran().slice(had), [`${won.pid} claude `], "one agent, with the launcher's number, and without the word");
    await end(won);
  }
});

test("the holder ended: free, also when its number is another process's now", { skip }, async () => {
  const w = world(), a = w.start(["codex", "resume", "c1"]);
  await w.runs();
  assert.equal(w.ask("who", "codex", "c1").stdout, "t1\tdefault\n");
  await end(a);
  assert.equal(w.ask("who", "codex", "c1").status, 1);
  const file = join(w.going, "codex-c1"), lines = readFileSync(file, "utf8").split("\n");
  assert.notEqual(lines[1], "Thu Jan 1 00:00:00 1970");
  lines[0] = String(process.pid);
  writeFileSync(file, lines.join("\n").replace(lines[1], "Thu Jan 1 00:00:00 1970"));
  assert.equal(w.ask("who", "codex", "c1").status, 1);
  const b = w.start(["codex", "resume", "c1"], { t: "t2" });
  await w.runs(2);
  assert.equal(w.ask("who", "codex", "c1").stdout, "t2\tdefault\n");
  await end(b);
});

test("a dead one's file of another core goes when the next is taken; a live one of another core counts", { skip }, async () => {
  const w = world(), other = { HERDR_WS_ONCE: "1", HC_TERMINAL_SOCKET: "/nowhere/second.sock" };
  const dead = w.start(["claude", "--resume", "old"], { more: other }), live = w.start(["claude", "--resume", "c1"], { t: "t7", more: other });
  await w.runs(2);
  await end(dead);
  assert.deepEqual(w.files().sort(), ["claude-c1", "claude-old"]);
  assert.equal(w.ask("who", "claude", "c1").stdout, "t7\tsecond\n");
  const b = w.start(["claude", "--resume", "c1"]);
  assert.equal(await b.ended, 75);
  assert.equal(b.said, "That conversation is open already\n", "a terminal of another core isn't one the person finds here");
  const c = w.start(["claude", "--resume", "c2"]);
  await w.runs(3);
  assert.deepEqual(w.files().sort(), ["claude-c1", "claude-c2"]);
  await end(live); await end(c);
});

test("each agent's words for going on; a fork and a new start take nothing", { skip }, async () => {
  const w = world(), pi = "/x/sessions/a b/2026-01-01T00-00-00-000Z_c1.jsonl";
  const ways = [["claude", ["--model", "opus", "--resume", "c1"], "c1"], ["codex", ["resume", "c1"], "c1"], ["codex", ["--yolo", "resume", "c2"], "c2"], ["agy", ["--conversation", "c1"], "c1"],
    ["pi", ["--session", pi], pi], ["pi", ["--session", "/x/it's my own.jsonl"], "/elsewhere/it's my own.jsonl"], ["claude", ["--resume=c3"], "c3"]];
  for (const [agent, words, id] of ways) {
    const n = w.ran().length, a = w.start([agent, ...words]);
    await w.runs(n + 1);
    assert.equal(w.ask("who", agent, id).stdout, "t1\tdefault\n", words.join(" "));
    const b = w.start([agent, ...words], { t: "t2" });
    assert.equal(await b.ended, 75, words.join(" "));
    await end(a);
  }
  const n = w.ran().length, more = [["claude"], ["claude", "--resume", "c9", "--fork-session"], ["codex", "fork", "c9"], ["pi", "--fork", "c9"]].map((x) => w.start(x));
  await w.runs(n + more.length);
  assert.deepEqual(w.files().filter((f) => f.endsWith("c9")), []);
  for (const c of more) await end(c);
});

test("it can't tell which, or can't write it down: no agent, 2 and a line", { skip }, async () => {
  const w = world();
  for (const words of [["claude", "--continue"], ["claude", "--resume"], ["codex", "resume", "--last"], ["claude", "--resume", "../../x"], ["claude", "--resume", "my talk"]]) {
    const c = w.start(words);
    assert.equal(await c.ended, 2, words.join(" "));
    assert.match(c.said, /can't/);
  }
  // Nothing more fits: a limit of no bytes for files stands in for a full disk.
  const full = w.start(["claude", "--resume", "c1"], { before: ["/bin/sh", "-c", 'ulimit -f 0; exec "$@"', "sh"] });
  assert.equal(await full.ended, 2);
  assert.match(full.said, /so it isn't opened a second time/);
  assert.deepEqual(w.files(), []);
  // The folder and its lock are there, and no new file can be made.
  chmodSync(w.going, 0o500);
  const no = w.ask("take", "claude", "c1", String(process.pid), "t1");
  chmodSync(w.going, 0o700);
  assert.deepEqual([no.status, no.stdout], [2, ""]);
  assert.match(no.stderr, /can't write /);
  const shut = world();
  writeFileSync(join(shut.home, ".herdr"), "");
  const c = shut.start(["claude", "--resume", "c1"]);
  assert.equal(await c.ended, 2);
  assert.match(c.said, /can't make /);
  assert.deepEqual([...w.ran(), ...shut.ran()], []);
});

test("Claude's session that went to another conversation (/clear) leaves the old one free", { skip }, async () => {
  const w = world(), a = w.start(["claude", "--resume", "c1"]), notes = join(w.home, ".herdr/resume/default");
  await w.runs();
  mkdirSync(notes, { recursive: true });
  await wait(1100); // sh compares files' times by the second
  writeFileSync(join(notes, "t1.session"), "c1\n/x\n");
  assert.equal(w.ask("who", "claude", "c1").status, 0);
  writeFileSync(join(notes, "t1.session"), "c2\n/x\n");
  assert.equal(w.ask("who", "claude", "c1").status, 1);
  const b = w.start(["claude", "--resume", "c1"], { t: "t2" });
  await w.runs(2);
  assert.equal(w.ask("who", "claude", "c1").stdout, "t2\tdefault\n");
  await end(a); await end(b);
});

test("a note an earlier agent left in that terminal says nothing", { skip }, async () => {
  const w = world(), notes = join(w.home, ".herdr/resume/default");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "t1.session"), "c0\n/x\n");
  assert.equal(w.ask("take", "claude", "c1", String(process.pid), "t1").status, 0);
  assert.equal(w.ask("who", "claude", "c1").status, 0);
});

test("without the word all is as before: two run, nothing is written; a dry run prints the same words", { skip }, async () => {
  const w = world(), two = ["t1", "t2"].map((t) => w.start(["claude", "--resume", "c1"], { t, more: {} }));
  await w.runs(2);
  assert.equal(existsSync(w.going), false);
  for (const c of two) await end(c);
  for (const words of [["claude", "--resume", "c1"], ["codex", "resume", "c1"], ["agy", "--conversation", "c1"], ["pi", "--session", "/x/c1.jsonl"], ["claude"]]) {
    const dry = (more) => spawnSync(launcher, words, { cwd: join(w.home, "work"), env: w.env("t1", { HERDR_WS_AGENT_DRY: "1", ...more }), encoding: "utf8" });
    assert.equal(dry({ HERDR_WS_ONCE: "1" }).stdout, dry({}).stdout);
  }
  assert.equal(existsSync(w.going), false);
});

// --- History's Resume ---
const NOW = Date.UTC(2026, 0, 5, 12), HOME = ["", "home", "sam"].join("/"), WHO = "/herdr-ws-once who codex c1$/", MAKE = "/^herdr-app do (tab|space)\\.new/";
const row = { provider: "codex", id: "c1", cwd: `${HOME}/work/acme/api`, title: "Fix the login", updated: NOW - 60e3, created: NOW - 120e3 };
const free = { code: 1 }, by = (t, core = "default") => ({ stdout: `${t}\t${core}\n` });
// History with one conversation, its launcher's command and what the programs answer; Resume is pressed.
async function resumed(programs, { terminals = [], panes = [], ...more } = {}) {
  const screen = await open("ws-history", { state: { keep: true, home: HOME, now: NOW, knownAgents: [{ key: "codex", name: "Codex", run: ["herdr-ws-agent", "codex"], installed: true }], terminals, panes, ...more,
    programs: { "/scan\\.js/": { stdout: JSON.stringify({ v: 1, sessions: [row], core: "default" }) }, [MAKE]: { stdout: '{"terminal":"t5"}' }, ...programs } } });
  await screen.press("re-codex/c1");
  await screen.wait(4000);
  const calls = screen.asked().map((a) => a.full ?? a.text);
  return { screen, made: screen.asked("exec").filter((a) => a.cmd === "herdr-app").map((a) => JSON.parse(a.args[2])), calls, went: calls.filter((c) => /^(pane\.focus \{"terminal|terminal\.peek|pane\.close)/.test(c)), said: calls.filter((c) => c.includes("Couldn't resume")) };
}

test("History: a free one starts with the word in front, and nothing else is said or gone to", async () => {
  const r = await resumed({ [WHO]: [free, by("t5")] });
  assert.deepEqual(r.made.map((m) => m.argv), [["env", "HERDR_WS_ONCE=1", "herdr-ws-agent", "codex", "resume", "c1"]]);
  assert.deepEqual([r.went, r.said], [[], []]);
  assert.equal(r.screen.shared("workspaces.history.resumed")["codex/c1"], "t5");
});

test("History: one that's held is gone to and nothing starts; in another Herdr it says so", async () => {
  const r = await resumed({ [WHO]: by("t3") });
  assert.deepEqual([r.made, r.said], [[], []]);
  assert.deepEqual(r.went, ['terminal.peek {"terminal":"t3"}']);
  const far = await resumed({ [WHO]: by("t3", "second") });
  assert.deepEqual([far.made, far.went], [[], []]);
  assert.match(far.said.join(), /open already, in another Herdr/);
});

// Herdr runs the launcher in the person's shell, which stays at its prompt after it: that terminal never ends by itself.
test("History: somebody was faster: its own tab goes, and it goes to the other one", async () => {
  const live = { terminals: [{ address: "t3", state: "live" }, { address: "t5", state: "live" }], panes: [{ pane: "p3", terminal: "t3", tab: "w" }, { pane: "p5", terminal: "t5", tab: "x" }] };
  // Also when the launcher needs a while: until then nobody has it.
  for (const who of [[free, by("t3")], [free, free, free, by("t3")]]) {
    const r = await resumed({ [WHO]: who }, live);
    assert.equal(r.made.length, 1);
    assert.deepEqual(r.went, ['pane.close {"pane":"p5"}', 'pane.focus {"terminal":"t3"}']);
    assert.deepEqual(r.said, []);
    assert.equal(r.screen.shared("workspaces.history.resumed")["codex/c1"], undefined);
  }
  const far = await resumed({ [WHO]: [free, by("t3", "second")] }, live);
  assert.deepEqual(far.went, ['pane.close {"pane":"p5"}']);
  assert.match(far.said.join(), /open already, in another Herdr/);
  assert.deepEqual((await resumed({ [WHO]: [free, free, by("t5")] }, live)).went, [], "its own stays");
});

test("History: an agent that ended by itself, or a computer without the command: as before", async () => {
  const own = await resumed({ [WHO]: [free, free] }, { terminals: [{ address: "t5", state: "finished", exit_code: 1 }] });
  assert.deepEqual([own.made.length, own.went, own.said], [1, [], []]);
  const win = await resumed({}, { platform: "windows" });
  assert.deepEqual(win.made.map((m) => m.argv), [["herdr-ws-agent", "codex", "resume", "c1"]]);
  assert.equal(win.calls.some((c) => c.includes("herdr-ws-once")), false);
});
