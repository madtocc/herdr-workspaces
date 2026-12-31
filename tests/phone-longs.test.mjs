// A long step that a phone asked for (phone/longs.js, longjob.js): done once or not at all, whatever is killed in between.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { part, PHONES } from "./phone-longs-child.mjs";
import { claim } from "../mods/ws-switcher/phone/longjob.js";
import { lockOf, remotesOf, repoKey, toolEnv } from "../mods/ws-switcher/phone/tools.js";
import { thingWords } from "../mods/ws-settings/phonelists.js";

const CHILD = fileURLToPath(new URL("./phone-longs-child.mjs", import.meta.url)), A = "00000000000000a1", B = "00000000000000b2", LONG = { timeout: 60000 };
const homes = [], parts = [];
process.on("exit", () => { for (const h of homes) { fs.rmSync(`${h}/hold`, { force: true }); fs.rmSync(h, { recursive: true, force: true }); } });
test.afterEach(() => { for (const p of parts.splice(0)) p.longs.stop(); });
const home = () => { const h = fs.realpathSync(fs.mkdtempSync("/tmp/code-longs.")); homes.push(h); return h; };
const world = (h = home(), more) => { const p = part(h, more); parts.push(p); return p; };
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } assert.fail(`never: ${what}`); };
const hold = (h) => fs.writeFileSync(`${h}/hold`, ""), go = (h) => fs.rmSync(`${h}/hold`, { force: true });
const run = (dir) => JSON.parse(fs.readFileSync(`${dir}/run.json`, "utf8"));
const worker = (h, ...args) => spawn(process.execPath, [CHILD, "worker", ...args], { env: { HOME: h, PATH: "/usr/bin:/bin" }, stdio: "ignore" });
const ended = (c) => (c.exitCode !== null || c.signalCode !== null ? null : new Promise((r) => c.once("exit", r)));

test("a step to its end: the phone hears it, and hears the same after a new start", LONG, async () => {
  const p = world(), r = await p.press(A, "one");
  assert.deepEqual(r, { is: "in", said: "a word of it in ~/x" });
  assert.deepEqual([await p.press(A, "one"), p.lines("deeds"), fs.existsSync(`${p.folder(A)}/job.json`), p.longs.busy("git:one")], [r, ["one"], false, null]);
  assert.ok(p.nudges.includes("code acme"));
  const q = world(p.h); q.start();
  assert.deepEqual([await q.did(A), q.lines("deeds")], [r, ["one"]]);
});

test("a refusal keeps its words after a new start, and one that takes too long is ended and says so", LONG, async () => {
  const p = world(), r = await p.press(A, "one", { job: { code: 3 } });
  assert.deepEqual(r, { is: "no", why: "hook", code: 3, lines: ["a word of it", "in ~/x"] });
  const q = world(p.h); q.start();
  assert.deepEqual(await q.did(A), r);
  hold(p.h);
  assert.deepEqual(await q.press(B, "two", { job: { cap: 300 } }), { is: "no", why: "late", stands: { branch: "main" } });
  assert.deepEqual(q.lines("deeds"), ["one"]);
});

test("the worker is killed in the middle: a new one says that it runs, then its end, and it's done once", LONG, async () => {
  const h = home(); hold(h);
  const c = worker(h, A, "one");
  const p = world(h);
  await until(() => p.lines("began").length, "the deed begins");
  c.kill("SIGKILL"); await ended(c);
  p.start();
  const said = await p.did(A);
  assert.deepEqual([said.is, said.step, p.longs.busy("git:one", PHONES[0].id)?.act, p.longs.busy("git:one", PHONES[1].id)?.act], ["running", "works", A, undefined]);
  assert.equal((await p.press(B, "one")).why, "running", "the new one knows what's taken");
  go(h);
  assert.equal((await until(async () => { const r = await p.did(A); return r.is !== "running" && r; }, "the end")).is, "in");
  await until(() => !p.longs.busy("git:one"), "it's free again");
  assert.deepEqual([p.lines("began").length, p.lines("deeds")], [1, ["one"]]);
});

test("the job is killed while its program goes on: running, then how it stands, never a second time", LONG, async () => {
  const p = world(); hold(p.h);
  const press = p.press(A, "one", { wait: 200 });
  await until(() => p.lines("began").length, "the deed begins");
  assert.equal((await press).is, "running");
  process.kill(run(p.folder(A)).pid, "SIGKILL");
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual([(await p.did(A)).is, fs.existsSync(`${p.folder(A)}/end.json`)], ["running", false]);
  go(p.h);
  assert.equal((await until(async () => { const r = await p.did(A); return r.is !== "running" && r; }, "the end")).is, "in");
  assert.deepEqual([p.lines("began").length, p.lines("deeds")], [1, ["one"]]);
});

test("both the job and its program are killed: nobody can tell, and how it stands is said beside it", LONG, async () => {
  const p = world(); hold(p.h); fs.writeFileSync(`${p.h}/away`, "");
  await p.press(A, "one", { wait: 200 });
  const { pid, child } = await until(() => { try { const r = run(p.folder(A)); return r.child && p.lines("began").length && r; } catch { return null; } }, "it runs");
  process.kill(pid, "SIGKILL"); process.kill(-child.pid, "SIGKILL");
  await new Promise((r) => setTimeout(r, 500));
  assert.equal((await p.did(A)).is, "running", "while it can't be looked at");
  fs.rmSync(`${p.h}/away`);
  assert.deepEqual(await until(async () => { const r = await p.did(A); return r.is !== "running" && r; }, "the end"), { is: "unsure", stands: { branch: "main", ahead: 1 } });
  assert.deepEqual(p.lines("deeds"), []);
});

test("the worker ends before its job began: never, and a job that comes late does nothing", LONG, async () => {
  const h = home(), c = worker(h, A, "one", "15000", "dies");
  await ended(c);
  const p = world(h);
  assert.ok(fs.existsSync(`${p.folder(A)}/job.json`) && !fs.existsSync(`${p.folder(A)}/run.json`));
  p.start();
  assert.deepEqual(await p.did(A), { is: "never" });
  spawnSync(process.execPath, [CHILD, p.folder(A)], { env: { HOME: h, PATH: "/usr/bin:/bin" } });
  assert.deepEqual([p.lines("began"), await p.did(A)], [[], { is: "never" }]);
  assert.equal(claim(p.folder(A), "job"), false);
  // And one that's too late by the clock of the program that began it.
  const q = world(home(), { times: { until: -1 } });
  assert.deepEqual([await q.press(A, "one"), q.lines("began")], [{ is: "never" }, []]);
});

test("two phones at once on one thing: one does it, the other hears that it runs, without whose number", LONG, async () => {
  const p = world(); hold(p.h);
  const first = p.press(A, "one", { wait: 300 }), second = await p.press(B, "one", { phone: PHONES[1] });
  assert.deepEqual([second.is, second.why, second.now.what, "act" in second.now], ["no", "running", "commit", false]);
  assert.equal((await p.press(B, "one")).now.act, A, "its own phone hears the number");
  assert.equal((await first).is, "running");
  go(p.h);
  await until(() => !p.longs.busy("git:one"), "it ends");
  assert.deepEqual(p.lines("deeds"), ["one"]);
});

test("a job that can't be started at all: never, and what it was about is free again", LONG, async () => {
  const p = world(), was = p.longs.node;
  p.longs.begins = function (args, dir) { fs.mkdirSync(`${dir}/wrong.log`, { recursive: true }); return Object.getPrototypeOf(this).begins.call(this, args, dir); };
  assert.deepEqual([await p.press(A, "one"), p.longs.busy("git:one"), p.lines("began")], [{ is: "never" }, null, []]);
  delete p.longs.begins;
  p.longs.node = "/tmp/none/node";
  assert.deepEqual([await p.press("00000000000000a3", "one"), p.longs.busy("git:one")], [{ is: "never" }, null]);
  p.longs.node = was;
  assert.equal((await p.press(B, "one")).is, "in");
});

test("switched off while it runs: it ends well, and act_did says no more than how", LONG, async () => {
  const p = world(); hold(p.h);
  await p.press(A, "one", { wait: 200 });
  p.on.length = 0; go(p.h);
  assert.deepEqual(await until(async () => { const r = await p.did(A); return r.is !== "running" && r; }, "the end"), { is: "in" });
  assert.deepEqual(p.lines("deeds"), ["one"]);
});

test("what git and gh are given, and the names of a repo", async () => {
  const was = { ...process.env };
  Object.assign(process.env, { GH_TOKEN: "x", GITHUB_TOKEN: "x", GIT_DIR: "/x", GH_HOST: "x", SSH_AUTH_SOCK: "/tmp/agent" });
  const env = toolEnv("/tmp/none", "/tmp/none/phone");
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_HOST"]) { delete process.env[k]; if (was[k]) process.env[k] = was[k]; }
  delete process.env.GIT_DIR; if (was.SSH_AUTH_SOCK) process.env.SSH_AUTH_SOCK = was.SSH_AUTH_SOCK; else delete process.env.SSH_AUTH_SOCK;
  assert.deepEqual([env.HOME, env.SSH_AUTH_SOCK, env.GH_PROMPT_DISABLED, ["GH_TOKEN", "GITHUB_TOKEN", "GH_HOST", "GIT_DIR"].filter((k) => k in env)], ["/tmp/none", "/tmp/agent", "1", []]);
  const of = (u) => remotesOf(`origin\t${u} (fetch)\norigin\t${u} (push)`).map((r) => `${r.host} ${r.repo}`).join();
  for (const u of ["https://github.com/Acme/shop.git", `https://${"me:pw"}@github.com/Acme/shop`, "git@github.com:Acme/shop.git", "ssh://git@github.com:22/Acme/shop.git/"]) assert.equal(of(u), "github.com Acme/shop", u);
  for (const u of ["/tmp/bare/shop.git", "../shop", "https://github.com/shop", "https://git.example.com/a/b/c"]) assert.equal(of(u), "", u);
  assert.equal(repoKey({ host: "GitHub.com", repo: "Acme/Shop" }), repoKey({ host: "github.com", repo: "acme/shop" }));
  const d = home();
  assert.equal(await lockOf(d), null);
  fs.writeFileSync(`${d}/index.lock`, "");
  assert.equal("old" in (await lockOf(d)), false);
});

test("what Settings says of each", () => {
  const says = (what, how, on = "Shop #12 · feat/cart") => thingWords({ at: 1, phone: "p", name: "Phone", what, on, how, n: A, ws: "acme", place: "Acme" });
  const text = (t) => JSON.stringify(t);
  assert.match(text(says("pr-merge", "squash")), /Merged Shop #12 · feat\/cart \(squash\)/);
  assert.match(text(says("pr-merge", "queue")), /Put Shop #12 · feat\/cart into the merge queue/);
  assert.match(text(says("commit", "4 files", "Shop · feat/cart")), /Committed 4 files in Shop/);
  assert.match(text(says("hand-over", "checks+conflicts")), /Handed failing checks and conflicts of Shop #12/);
});
