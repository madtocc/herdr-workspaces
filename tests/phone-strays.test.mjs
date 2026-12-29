// Whose worktree a folder is, while its repo is late to say so and the disk doesn't answer (phone/strays.js): it's looked at again and again, and between two
// looks everybody else gets a turn. Without that pause the Mac's part went round and round for good, and the disk's own answer never came through.
// Each case is a program of its own, node phone-strays.test.mjs <case> <home>, because one that spins can only be ended from outside.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { home, mac, until, wait } from "./phone-start-world.mjs";
import { Homes } from "../mods/ws-switcher/phone/homes.js";
import { Strays } from "../mods/ws-switcher/phone/strays.js";

const [, , what, h] = process.argv, say = (o) => fs.writeSync(1, `SAYS ${JSON.stringify(o)}\n`);

// A folder that was late when it was looked at last, and a disk that doesn't answer there until free() is called.
async function stuck() {
  const at = `${h}/work/acme`, homes = new Homes(h), strays = new Strays({ homes, fence: { ready: async () => {}, kept: () => null } }), { see } = strays, w = { at, homes, strays, rounds: 0 };
  strays.at.set(at, { real: at, links: [{ at, late: true, common: `${at}/.git`, linked: false, trees: null }], gone: false, read: -Infinity });
  homes.held(at, () => new Promise((r) => { w.free = r; }));
  await until(() => homes.stuck.has(at));
  strays.see = function (...a) { w.rounds++; return see.apply(this, a); };
  return w;
}

if (what === "turns") {
  const w = await stuck(), asked = 30;
  const said = await Promise.all(Array.from({ length: asked }, () => w.strays.see([w.at], { age: 0 })));
  await wait(1000);
  const rounds = w.rounds - asked, sure = w.strays.sure(w.at);
  w.free("there");
  await until(() => w.strays.sure(w.at), 2000);
  const known = w.rounds;
  await wait(500);
  say({ said: said.every((x) => x === undefined), rounds, sure, more: w.rounds - known });
  process.exit(0);
} else if (what === "ends") {
  const w = await stuck();
  await w.strays.see([w.at], { age: 0 });
  say({}); // and nothing is left to do but that look
} else if (what === "owner") {
  // Shop is off, and a worktree of its repo lies in Acme's folder. git is slow to say which worktrees it has, and then the disk doesn't answer.
  const shop = `${h}/work/shop`, loan = `${h}/work/acme/loan`, git = (...a) => execFileSync("git", ["-C", shop, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", "-c", "maintenance.auto=false", ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main"); git("commit", "-q", "--allow-empty", "-m", "a"); git("worktree", "add", "-q", loan);
  fs.writeFileSync(`${h}/off.json`, JSON.stringify(["shop"]));
  const { readdir } = fs.promises;
  let lists, slow = false, free;
  const listed = new Promise((r) => { lists = r; });
  fs.promises.readdir = async (at, ...a) => { if (slow && String(at).endsWith("/shop/.git/worktrees")) await listed; return readdir.call(fs.promises, at, ...a); };
  const { reads } = mac(h), { homes } = reads, { strays } = homes, all = () => reads.gate.look().all;
  const told = () => { const d = strays.of(loan, all()); return { sure: strays.sure(loan), nobodys: d === null, whose: d?.id ?? null }; };
  await reads.files.fence.ready();
  await wait(1200); // what a repo said is kept for a second (fence.js SOON)
  slow = true;
  await strays.see([loan], { lists: false });
  const first = told();
  homes.held(loan, () => new Promise((r) => { free = r; }));
  await until(() => homes.stuck.has(loan));
  slow = false; lists();
  await wait(1000);
  const during = told(), at = Date.now();
  free("there");
  await until(() => strays.sure(loan) && told().whose, 5000);
  say({ first, during, then: told(), ms: Date.now() - at });
  process.exit(0);
} else if (what === "each") {
  // Two folders that are looked at together: git says the worktrees of the one's repo after 3 s, and those of the other's never.
  const git = (at, ...a) => execFileSync("git", ["-C", at, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", "-c", "maintenance.auto=false", ...a], { stdio: "ignore" });
  for (const n of ["never", "slow"]) { const at = `${h}/${n}`; fs.mkdirSync(at); git(at, "init", "-q", "-b", "main"); git(at, "commit", "-q", "--allow-empty", "-m", "a"); git(at, "worktree", "add", "-q", `${at}-tree`); }
  const { readdir } = fs.promises;
  let lists;
  const listed = new Promise((r) => { lists = r; });
  fs.promises.readdir = async (at, ...a) => { if (String(at) === `${h}/never/.git/worktrees`) await new Promise(() => {}); if (String(at) === `${h}/slow/.git/worktrees`) await listed; return readdir.call(fs.promises, at, ...a); };
  const strays = new Strays({ homes: new Homes(h), fence: { ready: async () => {}, kept: () => null } }), [never, slow] = [`${h}/never-tree`, `${h}/slow-tree`], sure = () => [strays.sure(never), strays.sure(slow)];
  await strays.see([never, slow], { age: 0, lists: false });
  await strays.see([slow], { age: 0, lists: false }); // somebody asks once more meanwhile
  const first = sure(), at = Date.now();
  lists();
  await until(() => strays.sure(slow), 5000).catch(() => {});
  say({ first, then: sure(), ms: Date.now() - at });
  process.exit(0);
} else {

const homes = [];
after(() => { for (const at of homes) fs.rmSync(at, { recursive: true, force: true }); });
async function run(name) {
  const at = home();
  homes.push(at);
  const r = await new Promise((done) => execFile(process.execPath, [fileURLToPath(import.meta.url), name, at], { timeout: 25000, killSignal: "SIGKILL" }, (e, out, err) => done({ killed: e?.signal === "SIGKILL", code: e?.code ?? 0, out: String(out), err: String(err).slice(0, 600) })));
  assert.deepEqual([r.killed, r.code], [false, 0], `it never came to its end, or broke: ${r.err}`);
  return JSON.parse(r.out.split("\n").find((l) => l.startsWith("SAYS ")).slice(5));
}

test("a late repo and a disk that doesn't answer: the others get their turn, and one look at a time goes on, however many asked", async () => {
  const r = await run("turns");
  assert.deepEqual([r.said, r.sure], [true, false], "who asked hears nothing else, and it isn't known");
  assert.ok(r.rounds >= 3 && r.rounds <= 11, `${r.rounds} looks in a second`);
  assert.equal(r.more, 0, "once it's known nobody looks again");
});

test("a folder whose repo comes late doesn't wait for another one's that never comes", async () => {
  const r = await run("each");
  assert.deepEqual([r.first, r.then], [[false, false], [false, true]]);
  assert.ok(r.ms <= 2000, `${r.ms} ms`);
});

test("that look keeps no program alive", async () => {
  await run("ends");
});

test("whose it is: not known while the disk doesn't answer, and right within a second after", async () => {
  const r = await run("owner");
  for (const now of [r.first, r.during]) assert.deepEqual([now.sure, now.nobodys], [false, false], JSON.stringify(r));
  assert.deepEqual(r.then, { sure: true, nobodys: false, whose: "shop" });
  assert.ok(r.ms <= 1000, `${r.ms} ms`);
});
}
