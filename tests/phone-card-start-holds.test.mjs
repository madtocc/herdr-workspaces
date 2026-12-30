// What the reviews of a card's start from a phone found (phone/cardrun.js, owes.js, start.js): the folder the script runs in, what's looked at once
// more after Git, a script that outlives the Mac's part, a card that's owed its agent while its workspace is off, the branch it names.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { endOf, until } from "./phone-start-world.mjs";
import { world as made, put } from "./phone-card-start-world.mjs";
import { shellArgv } from "../mods/ws-switcher/phone/cardrun.js";

const ends = [], CHILD = fileURLToPath(new URL("./phone-card-start-child.mjs", import.meta.url));
after(async () => { for (const f of ends.reverse()) await f(); });
const world = async (shape = () => {}, o = {}) => { const w = await made(o); ends.push(() => w.stop()); shape(w); return w.begin(); };
const child = (w, point, text) => new Promise((done) => spawn(process.execPath, [CHILD, w.h, point, text], { stdio: ["ignore", "ignore", "inherit"] }).on("exit", (code, signal) => done(endOf(code, signal))));
const press = async (w, args) => { const a = await w.asks(args), r = await w.send(a); return { n: a.n, ...(r.is === "running" ? await w.end(a.n) : r) }; };
const git = (at, ...a) => execFileSync("git", ["-C", at, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const left = (w) => { try { return fs.readdirSync(`${w.h}/.herdr/phone/cardruns`); } catch { return []; } };
const FISH = [process.env.FISH, "/opt/homebrew/bin/fish", "/usr/local/bin/fish"].find((f) => f && fs.existsSync(f));

describe("a card's start from a phone, what the reviews found", { concurrency: 4 }, () => {
for (const [name, shell] of [["zsh", "/bin/zsh"], ["bash", "/bin/bash"], ["fish", FISH]]) test(`${name}'s own files go elsewhere: the script and Git run in the folder they were shown for`, { skip: !(shell && fs.existsSync(shell)) && `no ${name} here` }, async () => {
  const rc = 'cd "$HOME"\nalias cd="echo no"\nalias command="echo no"\n', w = await world((w) => { for (const f of [".zshrc", ".bash_profile"]) put(`${w.h}/${f}`, rc); put(`${w.h}/.config/fish/config.fish`, 'cd "$HOME"\n'); w.script('pwd >> "$HOME/script.log"; touch made-by-setup'); }, { shell });
  assert.equal((await press(w)).is, "in");
  assert.deepEqual([w.ran(), fs.existsSync(`${w.tree}/made-by-setup`), fs.existsSync(`${w.h}/made-by-setup`), left(w)], [[w.tree], true, false, []]);
  // Nowhere to go: nothing runs.
  const out = fs.mkdtempSync(`${w.h}/out-`), [file, ...args] = shellArgv(["touch", `${w.h}/ran`], { shell, dir: `${w.h}/nowhere`, out });
  assert.notEqual(spawnSync(file, args, { input: "go\n", env: { ...process.env, HOME: w.h } }).status, 0);
  assert.equal(fs.existsSync(`${w.h}/ran`), false);
});

for (const [what, change, why] of [
  ["its workspace is switched off", (w) => put(`${w.h}/off.json`, '["acme"]'), null],
  ["its phone is removed", (w) => w.m.shut.set("p0123456789", "removed"), "phone"],
  ["the card is deleted", (w) => fs.rmSync(w.file), "gone"],
  ["the card is changed", (w) => w.card({}, "Other words.\n"), "changed"],
  ["the script isn't allowed any more", (w) => put(`${w.h}/.herdr/workspaces/.worktree-scripts.json`, {}), "not-allowed"],
  ["another line is allowed", (w) => w.script('echo other >> "$HOME/script.log"'), "not-allowed"],
]) test(`while Git makes the worktree ${what}: the script doesn't run, and no agent starts`, async () => {
  const w = await world((w) => w.script('echo ran >> "$HOME/script.log"')), begin = w.m.presses.begin.bind(w.m.presses), a = await w.asks();
  w.m.presses.begin = (x, o) => { begin(x, o); if (o.step === "tree") change(w); };
  await w.send(a).catch(() => {});
  await until(() => !w.m.start.runs.size, 9000);
  assert.deepEqual([w.ran(), w.e.runs.length], [[], 0]);
  await until(() => w.who() === null);
  if (why) return assert.equal((await w.end(a.n)).why, why);
  // On again: it was told to stop, and the Mac didn't end in the middle. Also for the next program.
  put(`${w.h}/off.json`, "[]");
  assert.deepEqual(await w.did(a.n), { is: "never" });
  await w.m.ends(); await w.begin();
  assert.deepEqual(await w.did(a.n), { is: "never" });
});

test("a card that couldn't be written is written though its workspace is off for phones by then, and no phone is there", async () => {
  const w = await world(), dir = path.dirname(w.file), a = await w.asks({ way: "folder" });
  fs.chmodSync(dir, 0o500);
  try { await w.send(a); await until(() => w.owed()[0]?.session && !w.m.start.runs.size, 9000); put(`${w.h}/off.json`, '["acme","shop"]'); w.l.end(); w.m.reads.rest(); } finally { fs.chmodSync(dir, 0o700); }
  assert.notEqual(w.m.reads.engine.state, "running");
  await until(() => !w.owed().length && w.who() === null, 9000);
  assert.deepEqual([w.field("terminal"), w.field("status")], ["t1", "doing"]);
  await until(() => w.m.reads.engine.state !== "running");
});

test("switched off between the agent's start and the card's writing: the card names it all the same, and no phone hears of it", async () => {
  const w = await world(), a = await w.asks({ way: "folder" });
  w.e.on("run", () => put(`${w.h}/off.json`, '["acme"]'));
  const heard = w.l.said.length;
  await w.send(a).catch(() => {});
  await until(() => w.field("terminal") === "t1" && w.who() === null, 9000);
  assert.equal(w.l.said.slice(heard).some((s) => JSON.stringify(s).includes("t1")), false);
});

test("the card gets the branch that's checked out right before the agent", async () => {
  const w = await world((w) => w.script("git checkout -q -b elsewhere"));
  assert.equal((await press(w)).is, "in");
  assert.equal(w.field("branch"), "elsewhere");
  const v = await world((v) => execFileSync("git", ["-C", v.app, "worktree", "add", "-q", "-b", "mine", v.tree], { stdio: "ignore" }));
  assert.equal((await press(v)).is, "in");
  assert.deepEqual([v.field("branch"), v.e.runs[0].cwd], ["mine", v.tree]);
});

test("an agent that asks more in the new worktree than was signed starts at the first press; one that asks less doesn't", async () => {
  const branch = (w, mode) => { git(w.app, "checkout", "-q", "-b", "task/acm-14-sign-in"); put(`${w.app}/.claude/settings.json`, { permissions: { defaultMode: mode } }); git(w.app, "add", "-A"); git(w.app, "commit", "-qm", "x"); git(w.app, "checkout", "-q", "main"); };
  const w = await world((w) => { git(w.app, "branch", "task/acm-14-sign-in"); put(`${w.app}/.claude/settings.json`, { permissions: { defaultMode: "bypassPermissions" } }); git(w.app, "add", "-A"); git(w.app, "commit", "-qm", "x"); });
  w.m.start.verify = async () => null;
  const a = await w.asks();
  await w.send({ ...a, sig: "c2ln" });
  assert.equal((await w.end(a.n)).is, "in");
  const v = await world((v) => branch(v, "bypassPermissions")), r = await press(v);
  assert.deepEqual([r.why, v.e.runs.length], ["changed", 0]);
});

test("what a failed script said is there for the next program, in no log and only for a day", async () => {
  const w = await world((w) => w.script("echo the reason; exit 3")), r = await press(w);
  assert.deepEqual([r.why, r.said, r.code], ["script", "the reason", 3]);
  await w.m.ends(); const logs = w.m.logs; await w.begin();
  const { n: _n, ...said } = r;
  assert.deepEqual(await w.did(r.n), said);
  const [name] = left(w), at = `${w.h}/.herdr/phone/cardruns/${name}`;
  assert.deepEqual([left(w).length, fs.statSync(at).mode & 0o777, JSON.stringify([logs, w.m.logs]).includes("reason"), w.m.file().includes("reason")], [1, 0o600, false, false]);
  fs.utimesSync(at, 1, 1);
  await until(() => !left(w).length);
});

for (const [how, point, want] of [["is killed", "in script", "SIGKILL"], ["is stopped in order", "off in script", 0]]) test(`the Mac's part ${how} while a script talks: it runs to its end, and the next one says so`, async () => {
  const w = await made(); ends.push(() => w.stop());
  // It talks on until the test has seen that it runs without the program that began it.
  w.script(`echo begun; touch "$HOME/begun"; i=0; while [ ! -e "$HOME/go" ] && [ $i -lt 600 ]; do echo "line $i"; sleep 0.2; i=$((i + 1)); done; echo ran >> "$HOME/script.log"`);
  await w.begin();
  const a = await w.asks();
  await w.m.ends();
  assert.equal(await child(w, point, a.text), want);
  assert.deepEqual(w.ran(), []);
  await w.begin();
  const now = await w.did(a.n);
  assert.deepEqual([now.is, now.step, typeof now.since], ["running", "setup", "number"]);
  const line = w.m.line();
  await w.m.ask(line, "start_did", { act: a.n });
  put(`${w.h}/go`, "");
  await until(() => w.ran().length === 1, 9000);
  await until(() => line.said.some((s) => s.event === "start" && s.is === "never" && s.step === "setup"));
  assert.deepEqual([await w.did(a.n), w.e.runs.length], [{ is: "never", step: "setup" }, 0]);
  await until(() => w.who() === null && !left(w).length);
});

test("what a script says never fills the disk, and nobody else may read it", async () => {
  const w = await world((w) => w.script('yes 0123456789 | head -c 30000000; touch "$HOME/begun"; sleep 0.8; echo last; exit 1')), a = await w.asks();
  w.send(a).catch(() => {});
  await until(() => fs.existsSync(`${w.h}/begun`), 9000);
  const dir = `${w.h}/.herdr/phone/cardruns/${left(w)[0]}`, files = fs.readdirSync(dir).map((f) => fs.statSync(`${dir}/${f}`));
  assert.ok(files.length && files.every((s) => s.size <= 65536 && (s.mode & 0o77) === 0) && (fs.statSync(dir).mode & 0o77) === 0);
  assert.ok((await w.end(a.n)).said.endsWith("last"));
});

test("a script that leaves a program running which talks: the start goes on, and that program lives", async () => {
  const w = await world((w) => w.script('(for i in 1 2 3 4 5 6; do echo "$i"; sleep 0.3; done; echo ran >> "$HOME/script.log") & echo up'));
  assert.equal((await press(w)).is, "in");
  await until(() => w.ran().length === 1, 9000);
});

test("the phone goes while the script runs, and none is there: the agent starts and the card names it", async () => {
  const w = await world((w) => w.script('touch "$HOME/begun"; sleep 0.6; echo ran >> "$HOME/script.log"')), a = await w.asks();
  w.send(a).catch(() => {});
  await until(() => fs.existsSync(`${w.h}/begun`), 9000);
  w.l.end(); w.m.reads.rest();
  await until(() => w.field("terminal") && w.who() === null && !w.owed().length, 9000);
  assert.deepEqual([w.ran(), w.e.runs.length, w.field("status")], [["ran"], 1, "doing"]);
});

test("an agent that somebody else put on the card since the page: held, and not changed", async () => {
  const w = await world(), a = await w.asks(), t = w.e.add({ cwd: w.app, argv: ["claude"], labels: { "herdr.space": "s-acme", "herdr.tab": "tb9" } });
  w.e.says(t, "working");
  await until(() => w.m.reads.sessions.at(t.address, t.created_ms));
  w.card({ terminal: t.address, tab: "tb9", status: "doing", worktree: w.app.replace(w.h, "~") }, "Face ID.\nAnd a note.\n");
  const r = await w.send(a);
  assert.deepEqual([r.why, r.held?.open?.session, w.e.runs.length], ["held", t.address, 0]);
});

test("the Mac's part ends right before what it owes is written down: the card is free at once", async () => {
  const w = await world(), a = await w.asks({ way: "folder" });
  await w.m.ends();
  assert.equal(await child(w, "before owed", a.text), "SIGKILL");
  assert.match(w.who(), / run /);
  await w.begin();
  assert.deepEqual(await w.did(a.n), { is: "never" });
  await until(() => w.who() === null, 1500);
  assert.equal((await press(w, { way: "folder" })).is, "in");
});

test("a worktree whose Git was ended hard: it's said, and no agent starts in it", async () => {
  const w = await world((w) => { git(w.app, "worktree", "add", "-q", "-b", "task/acm-14-sign-in", w.tree); fs.writeFileSync(`${w.app}/.git/worktrees/${path.basename(w.tree)}/locked`, "initializing"); }), r = await press(w);
  assert.deepEqual([r.is, r.why, w.e.runs.length], ["no", "tree", 0]);
  assert.match(r.said, /^Git was stopped while it made this card's worktree.*start again\.$/s);
  const v = await world((v) => put(`${v.tree}/notes.txt`, "x")), o = await press(v, { way: "new" });
  assert.deepEqual([o.why, /no worktree of app/.test(o.said), v.e.runs.length], ["tree", true, 0]);
});

// A start on the Mac that ended once its agent was there and before the card named it, its two minutes over: [what, where that agent is, more].
const OLD = async (w) => { assert.equal((await w.m.cards.once(["card", "take", "acme", "ACM-14", "theirs", "-", "1", "window run 1000 name:ACM-14"])).code, 0); await until(() => w.who() === null); };
const placed = (w, far, more = {}) => { const t = w.e.add({ cwd: far ? "/tmp" : w.app, argv: ["claude"], labels: { "herdr.space": far ? "s-x" : "s-acme", "herdr.tab": "tb1", ...more } }); t.pid = process.pid; w.e.says(t, "working"); return until(() => w.m.reads.engine.terminals.get(t.address)); };
for (const [what, far, once] of [["that isn't in the phone's list", true, false], ["that the engine fails to name once", false, true]]) test(`an old start's agent ${what}: held at every try, and no second one`, async () => {
  const w = await world(() => {}, { runs: { coming: 1500 } }), a = await w.asks({ way: "folder" }), c = w.m.cards, made = c.made.bind(c);
  await OLD(w); await placed(w, far, { where: "app / ACM-14" });
  let n = 0;
  if (once) c.made = async (says) => { if (++n === 1) throw new Error("no answer"); return made(says); };
  assert.equal((await w.send(a)).why, "held");
  assert.deepEqual([w.e.runs.length, w.field("terminal")], [0, null]);
  assert.match(w.who(), /^window agent \d+ t1$/, "the lock stands on it");
  assert.equal((await press(w, { way: "folder" })).why, "held");
  assert.equal(w.e.runs.length, 0);
});

test("a tab that has no place's name yet may be an old start's: held, never taken for it; one that says whose it is isn't", async () => {
  const w = await world(), a = await w.asks({ way: "folder" });
  await OLD(w); await placed(w, true);
  const r = await w.send(a);
  assert.deepEqual([r.why, r.held?.open ?? null, w.e.runs.length, w.field("terminal")], ["held", null, 0, null]);
  assert.match(w.who() ?? "window run 1000 name:ACM-14", /^window run 1000 name:ACM-14$/);
  const v = await world(), b = await v.asks({ way: "folder" });
  await OLD(v); await placed(v, true, { "ws.task": "a/1" });
  let s = await v.send(b); if (s.is === "running") s = await v.end(b.n);
  assert.equal(s.is, "in");
});

test("a lock that stands on the shell its agent left behind keeps nobody out", async () => {
  const w = await world(), t = w.e.add({ cwd: w.app, argv: ["claude"], labels: { "herdr.space": "s-acme", "herdr.tab": "tb8" } });
  t.pid = process.pid;
  w.e.says(t, "working");
  await until(() => w.m.reads.sessions.at(t.address, t.created_ms));
  assert.equal((await w.m.cards.once(["card", "take", "acme", "ACM-14", "theirs", String(process.pid), "0", `window agent ${Date.now()} ${t.address}`])).code, 0);
  t.foreground = { ...t.foreground, argv: ["claude"] };
  assert.equal((await w.page({ way: "folder" })).held?.open?.session ?? "held", t.address);
  t.foreground = { ...t.foreground, argv: ["-zsh"], name: "zsh" };
  assert.equal((await w.page({ way: "folder" })).held, null);
  assert.equal((await press(w, { way: "folder" })).is, "in");
});
});
