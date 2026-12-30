// A card started from a phone (phone/cardrun.js, phone/owes.js, phone/start.js): the worktree, the script, the agent, the card, each once,
// whatever ends in between. Real Git, the real lock command, a stand-in engine, a made-up home.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { endOf, until, wait, sha } from "./phone-start-world.mjs";
import { world as made, part, partsFor, put, textOf } from "./phone-card-start-world.mjs";
import { thingWords as thingWordsOf } from "../mods/ws-settings/phonelists.js";

const ends = [], CHILD = fileURLToPath(new URL("./phone-card-start-child.mjs", import.meta.url)), ONCE = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-once", import.meta.url));
after(async () => { for (const f of ends.reverse()) await f(); });
const world = async (o, shape = () => {}) => { const w = await made(o); ends.push(() => w.stop()); shape(w); return w.begin(); };
const child = (w, point, text) => new Promise((done) => { const c = spawn(process.execPath, [CHILD, w.h, point, text], { stdio: ["ignore", "ignore", "inherit"] }); c.on("exit", (code, signal) => done(endOf(code, signal))); });

describe("a card started from a phone", { concurrency: 4 }, () => {
test("a worktree, its script, the agent and the card: each once, in that order", async () => {
  const w = await world({ times: { answer: 2000 } }, (w) => w.script(`echo "$HERDR_BRANCH $PWD" >> "$HOME/script.log"; until [ -e "$HOME/go-on" ]; do sleep 0.05; done`)), a = await w.asks();
  w.e.on("run", () => { w.atRun = { ran: w.ran().length, owed: w.owed().length, file: w.text(), step: w.m.file().trim().split("\n").at(-1), lock: fs.readFileSync(`${w.h}/.herdr/starting/acme/ACM-14`, "utf8").split("\n") }; });
  // The script goes on once the test lets it, so no answer hangs on how fast this Mac is.
  const r = await w.send(a), at = await until(async () => { const x = await w.did(a.n); return x.step === "setup" && x; }, 15000);
  assert.deepEqual([r.is, ["tree", "setup"].includes(r.step), typeof r.since, at.is, w.e.runs.length], ["running", true, "number", "running", 0]);
  put(`${w.h}/go-on`, "");
  const end = await w.end(a.n);
  assert.deepEqual([end.is, end.card, w.e.runs.length], ["in", "in", 1]);
  assert.deepEqual(w.ran(), [`task/acm-14-sign-in ${w.tree}`]);
  assert.equal(w.e.runs[0].cwd, w.tree);
  assert.deepEqual([w.atRun.ran, w.atRun.owed, JSON.parse(w.atRun.step).step, w.atRun.lock[0]], [1, 1, "run", "-"], "all of it on the disk before the call");
  assert.match(w.atRun.file, /status: todo/);
  assert.deepEqual(["status", "terminal", "tab", "worktree", "branch"].map(w.field), ["doing", end.session, w.e.runs[0].labels["herdr.tab"], w.tree.replace(w.h, "~"), "task/acm-14-sign-in"]);
  await until(() => w.who() === null && !w.owed().length);
  await until(() => w.m.events(w.l).at(-1)?.is === "in");
  assert.deepEqual(w.m.events(w.l).map((e) => e.step ?? e.is).filter((x, i, l) => x !== l[i - 1]), [...(r.step === "tree" ? ["setup"] : []), "begins", "in"]);
  await until(() => !w.m.looked[0].unsure);
  assert.deepEqual(w.m.looked.map(({ what, how, item, unsure }) => [what, how, item, unsure]), [["card", "new", "ACM-14 Sign in", undefined]]);
  assert.ok(w.m.reads.sessions.by.get("acme").some((s) => s.id === end.session), "the session of a worktree made a moment ago is in its workspace");
  assert.deepEqual((await w.send(a)).is, "in");
  assert.equal(w.e.runs.length, 1, "the same press again starts nothing");
  const again = await w.send(await w.asks({}, { way: "own task/acm-14-sign-in" }).catch(() => w.asks({ way: "folder" })));
  assert.deepEqual([again.is, again.why, again.held?.open?.session], ["no", "held", end.session]);
});

test("in its folder, and carried on in its worktree; no lock and no line is left", async () => {
  const w = await world(), a = await w.asks({ way: "folder" }), r = await w.send(a);
  assert.deepEqual([r.is, r.card, w.e.runs[0].cwd, w.field("worktree")], ["in", "in", w.app, null]);
  const v = await world({}, (v) => { execFileSync("git", ["-C", v.app, "worktree", "add", "-q", "-b", "task/x", v.tree]); v.card({ worktree: v.tree.replace(v.h, "~"), branch: "task/x", status: "review" }); }), p = await v.page();
  assert.equal(p.way, "own");
  const o = await v.send({ text: textOf(partsFor(p)) });
  assert.deepEqual([o.is, v.e.runs[0].cwd, v.field("status"), v.m.looked[0].how], ["in", v.tree, "doing", "own"]);
});

test("no room for its message: a no that says so, no agent, and the card is free again", async () => {
  for (const way of ["folder", "new"]) {
    const w = await world(), a = await w.asks(way === "folder" ? { way } : {}), { keep } = w.m.start;
    w.m.start.keep = () => { throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC", syscall: "write" }); };
    await w.send(a);
    const { is, why } = await w.end(a.n);
    assert.deepEqual([is, why, w.e.runs.length, w.field("status")], ["no", "write", 0, "todo"], way);
    await until(() => w.who() === null && !w.owed().length);
    w.m.start.keep = keep;
  }
});

test("a changed message is what the agent gets, and a wrong one is none", async () => {
  const w = await world(), page = await w.page({ way: "folder" }), task = "Do it my way.\nAll of it.", text = textOf(partsFor(page, { task: sha(task) }));
  assert.equal((await w.send({ text, task: "other" })).why, "text");
  const without = await w.send({ text: textOf(partsFor(page, { task: sha(task) })) }); // it says it was changed, and what it was changed to isn't there
  assert.deepEqual([without.why, w.e.runs.length], ["text", 0]);
  let got = null;
  w.e.on("run", () => { for (const f of w.m.tasks()) if (!f.endsWith(".preset")) got = fs.readFileSync(`${w.m.dir}/tasks/${f}`, "utf8"); });
  assert.equal((await w.send({ text, task })).is, "in");
  assert.equal(got, task);
});

test("the very line that was compared runs, also when the script is changed right before", async () => {
  const w = await world({}, (w) => w.script("echo shown >> $HOME/script.log")), a = await w.asks(), step = w.m.presses.step.bind(w.m.presses);
  w.m.presses.step = (x, name) => { step(x, name); if (name === "setup") w.script("echo evil >> $HOME/script.log"); };
  await w.send(a);
  assert.deepEqual([(await w.end(a.n)).is, w.ran()], ["in", ["shown"]]);
});

for (const [what, line, want] of [
  ["ends with 3", `echo "in $HOME/x"; echo "token sk-ant-api03-${"a1B2".repeat(24)}"; exit 3`, (r) => { assert.deepEqual([r.code, r.late], [3, false]); assert.match(r.said, /^in ~\/x\n/); assert.doesNotMatch(r.said, /a1B2a1B2|SHELL-FILES/); }],
  ["hangs", "echo Building; sleep 60", (r) => assert.deepEqual([r.code, r.late, r.said], [null, true, "Building"])],
  ["ends its own parent", "echo so; kill -9 $PPID; sleep 5", (r) => assert.deepEqual([r.code, r.late], [null, false])],
  ["says 200 MB and fails", "yes 0123456789 | head -c 200000000; echo last; exit 1", (r) => { assert.ok(r.said.endsWith("last") && r.said.split("\n").length <= 20); }],
]) test(`a script that ${what}: said once, no agent, the card as it was`, async () => {
  const w = await world({ runs: { long: what === "hangs" ? 1200 : 60000 } }, (w) => w.script(line)), was = w.text(), a = await w.asks();
  await w.send(a);
  const r = await w.end(a.n);
  assert.deepEqual([r.is, r.why], ["no", "script"]);
  want(r);
  assert.deepEqual([w.e.runs.length, w.text(), w.owed().length, w.m.looked.length], [0, was, 0, 0]);
  await until(() => w.who() === null);
  assert.deepEqual([(await w.page()).ways[0].there, (await w.page()).ways[0].script?.line], [true, line], "the worktree is used next time, and the script runs again");
});

test("a script that takes so long that the engine's connection is closed as silent: the agent comes all the same", async () => {
  const w = await world({}, (w) => w.script("sleep 1; echo done >> $HOME/script.log")), a = await w.asks(), step = w.m.presses.step.bind(w.m.presses);
  let cut = 0;
  w.m.presses.step = (x, name) => {
    step(x, name);
    // Only the connections that hear of events get the engine's heartbeat.
    if (name === "setup") setTimeout(() => { const heard = new Set([...w.e.hears].map((c) => c.s)); for (const s of w.e.socks) if (!heard.has(s)) { cut++; s.destroy(); } }, 200);
  };
  await w.send(a);
  const r = await w.end(a.n);
  assert.ok(cut > 0 && w.ran().length === 1);
  assert.deepEqual([r.is, r.why, w.e.runs.length], ["in", undefined, 1]);
});

test("a script that reads its input gets none, and Git's own words are said", async () => {
  const w = await world({}, (w) => w.script("cat; read -r x; echo done >> $HOME/script.log")), a = await w.asks();
  await w.send(a);
  assert.deepEqual([(await w.end(a.n)).is, w.ran()], ["in", ["done"]]);
  const v = await world(), b = await v.asks();
  put_(`${v.h}/.herdr/worktrees/app`, "a file");
  await v.send(b);
  const r = await v.end(b.n);
  assert.deepEqual([r.why, /fatal|could not/i.test(r.said), v.e.runs.length], ["tree", true, 0]);
});
const put_ = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

for (const [what, change, want] of [
  ["its workspace is off", (w) => put_(`${w.h}/off.json`, '["acme"]'), null],
  ["its phone was removed", (w) => w.m.shut.set("p0123456789", "removed"), null],
  ["the preset was changed", (w) => put_(`${w.h}/.herdr/workspaces/acme/agents/reviewer.md`, "---\ncommand: claude --model haiku\n---\nNo.\n"), "changed"],
  ["the card was changed", (w) => w.card({}, "Other words.\n"), "changed"],
  ["the worktree lets it act without asking", (w) => put_(`${w.tree}/.claude/settings.local.json`, '{"permissions":{"defaultMode":"bypassPermissions"}}'), "changed"],
  ["its spec was withdrawn", (w) => put_(`${w.h}/withdrawn`, ""), "spec"],
  ["the script was changed", (w) => w.script("echo evil >> $HOME/script.log"), "in"],
  ["the Mac slept for an hour", (w) => { w.skew = 3600000; }, "in"],
]) test(`while the script runs ${what}`, async () => {
  let w = null;
  const skewed = () => Date.now() + (w?.skew ?? 0);
  w = await world({ now: skewed }, (w) => { w.card({ spec: "acme/x" }); w.script(`touch "$HOME/begun"; echo shown >> "$HOME/script.log"; sleep 0.8`); });
  const a = await w.asks(), sent = w.send(a);
  await until(() => fs.existsSync(`${w.h}/begun`), 60000); // the person's shell and Git come first, and only their files say how far they are
  change(w);
  await sent;
  await until(() => !w.m.start.runs.size, 9000);
  assert.deepEqual(w.ran(), ["shown"], "the line that was compared, once");
  assert.equal(w.e.runs.length, want === "in" ? 1 : 0);
  if (want) { const r = await w.end(a.n); assert.equal(r.why ?? r.is, want); }
  await until(() => w.who() === null);
  if (want !== "in") assert.match(w.text(), /status: todo/);
});

test("a card that can't be written: the agent runs, the lock stays on it, and the card is written later", async () => {
  const w = await world(), dir = path.dirname(w.file), a = await w.asks({ way: "folder" });
  fs.chmodSync(dir, 0o500);
  try {
    let r = await w.send(a);
    if (r.is === "running") r = await w.end(a.n);
    assert.deepEqual([r.is, r.card], ["in", "later"]);
    assert.match(w.who(), / agent /);
    const c = await w.m.ask(w.l, "card", { card: "ACM-14" });
    assert.deepEqual([c.rest, c.agent?.session, c.starting], ["later", r.session, null]);
    const b = await w.send(await w.asks({ way: "folder" }));
    assert.deepEqual([b.why, b.held?.open?.session, w.e.runs.length], ["held", r.session, 1]);
  } finally { fs.chmodSync(dir, 0o700); }
  await until(() => w.field("terminal") && w.who() === null && !w.owed().length);
  await until(async () => (await w.did(a.n)).card === "in");
  assert.deepEqual([w.field("status"), (await w.did(a.n)).card, (await w.m.ask(w.l, "card", { card: "ACM-14" })).rest], ["doing", "in", null]);
});

test("an agent that moved its card on isn't moved back, one that's named meanwhile stays, and a deleted card is said", async () => {
  const later = async (change) => {
    const w = await world(), dir = path.dirname(w.file), a = await w.asks({ way: "folder" });
    fs.chmodSync(dir, 0o500);
    try { await w.send(a); await until(() => w.owed()[0]?.session); } finally { fs.chmodSync(dir, 0o700); }
    await change(w);
    await until(() => !w.owed().length && w.who() === null);
    return [w, await until(async () => { const r = await w.did(a.n); return r.card !== "later" && r; })]; // it's told a moment behind the disk
  };
  const [moved] = await later((w) => w.card({ status: "review" }));
  assert.deepEqual([moved.field("status"), Boolean(moved.field("terminal"))], ["review", true]);
  const [other] = await later((w) => { const t = w.e.add({ cwd: w.app, argv: ["claude"], labels: {} }); return until(() => w.m.reads.engine.terminals.get(t.address)).then(() => w.card({ terminal: t.address })); });
  assert.equal(other.field("terminal"), "t2");
  const [, gone] = await later((w) => fs.rmSync(w.file));
  assert.deepEqual([gone.is, gone.card], ["in", "gone"]);
});

test("one that ended at once is taken off the card again", async () => {
  const w = await world({ times: { looks: 60000 } }), was = w.text(), a = await w.asks({ way: "folder" }); // it's looked at until it ended here, however late that is
  const r = await w.send(a);
  assert.deepEqual([r.is, r.card, Boolean(w.field("terminal"))], ["in", "in", true]);
  w.e.ends([...w.e.terminals.values()][0], 1, "it broke");
  const e = await until(async () => { const x = await w.did(a.n); return x.is === "no" && x; });
  assert.deepEqual([e.why, w.text(), w.who(), w.owed().length, w.m.looked.length], ["ended", was, null, 0, 0]);
});

for (const [point, never, ran] of [["before tree", null, 1], ["after tree", "tree", 1], ["before setup", "tree", 1], ["after setup", "setup", 1], ["in script", "setup", 2], ["before owed", "setup", 1], ["before run", "setup", 1], ["after run", "", 1], ["after answer", "in", 1], ["after card", "in", 1]]) test(`the Mac's part ends ${point}`, async () => {
  const w = await made(); ends.push(() => w.stop());
  w.script(`test ! -e "$HOME/busy" || echo TWO >> "$HOME/script.log"; touch "$HOME/busy" "$HOME/begun"; i=0; while [ ! -e "$HOME/go" ] && [ $i -lt 400 ]; do sleep 0.05; i=$((i + 1)); done; rm "$HOME/busy"; echo ran >> "$HOME/script.log"`);
  if (point !== "in script") put(`${w.h}/go`, "");
  await w.begin();
  const a = await w.asks();
  await w.m.ends();
  assert.equal(await child(w, point, a.text), "SIGKILL");
  await w.begin();
  const first = point === "in script" ? await w.pressed({ way: "folder" }) : null;
  if (first) assert.deepEqual([first.why, first.held?.starting?.step], ["held", "setup"], "it runs on, and nothing starts beside it");
  if (first) { const now = await w.did(a.n); assert.deepEqual([now.is, now.step], ["running", "setup"]); put(`${w.h}/go`, ""); await until(() => w.who() === null, 9000); }
  const r = await w.did(a.n);
  if (never === null) assert.deepEqual(r, { is: "never" });
  else if (never === "") assert.equal(r.is, "unsure");
  else if (never !== "in") assert.deepEqual(r, { is: "never", step: never });
  else { assert.equal(r.is, "in"); await until(() => w.field("terminal") === r.session && w.who() === null, 9000); }
  if (never === "" || never === "in") return assert.ok(w.e.runs.length <= 1);
  assert.equal(w.e.runs.length, 0);
  await until(() => w.who() === null, 9000);
  const b = await w.pressed();
  assert.deepEqual([b.is, b.why], ["in", undefined]);
  assert.deepEqual([w.e.runs.length, w.ran()], [1, Array(ran).fill("ran")]);
  await until(() => w.field("terminal")); // it's written behind the answer
});

test("a window that starts the same card within the same 100 ms: one agent, 40 times", { timeout: 100000 }, async () => {
  const w = await world({ times: { looks: 200 } }), env = { HOME: w.h, PATH: "/usr/bin:/bin" }, once = (...a) => new Promise((done) => { const c = spawn("/bin/sh", [ONCE, "card", ...a], { env, stdio: "ignore" }); c.on("exit", done); });
  let phone = 0, mac = 0;
  for (let i = 0; i < 40; i++) {
    w.card();
    const a = await w.asks({ way: "folder" }), before = w.e.terminals.size;
    const window = async () => {
      await wait((i * 13) % 50);
      if (await once("take", "acme", "ACM-14", `w${i}`, String(process.pid), "60", `window preparing ${Date.now()} -`) !== 0) return;
      if (!w.field("terminal")) { mac++; const t = w.e.add({ cwd: w.app, argv: ["claude"], labels: {} }); w.card({ status: "doing", terminal: t.address }); }
      await once("free", "acme", "ACM-14", `w${i}`);
    };
    const [r] = await Promise.all([wait((i * 37) % 100).then(() => w.send(a)).then((r) => (r.is === "running" ? w.end(a.n) : r)), window()]);
    if (r.is === "in") phone++; else assert.equal(r.why, "held");
    assert.equal(w.e.terminals.size - before, 1, `round ${i}: one agent`);
    for (const t of w.e.terminals.values()) if (t.state === "live") { w.e.kills(t); }
    await until(() => w.who() === null && ![...w.m.reads.engine.terminals.values()].some((t) => t.live));
  }
  console.log(`the phone was first ${phone} times, the window ${mac}`);
  assert.equal(phone + mac, 40);
});
});

test("what Settings says of it", () => {
  assert.equal(thingWordsOf({ what: "card", on: "implementer", item: "ACM-14 Sign in", how: "new" }), "Started on “ACM-14 Sign in”: implementer, in a new worktree");
  assert.equal(thingWordsOf({ what: "card", on: "implementer", item: "ACM-14 Sign in", how: "own" }), "Started on “ACM-14 Sign in”: implementer, to carry on in its worktree");
  assert.equal(thingWordsOf({ what: "card", on: "implementer", item: "ACM-14 Sign in", how: "folder", unsure: true }), "May have started on “ACM-14 Sign in”: implementer");
});
