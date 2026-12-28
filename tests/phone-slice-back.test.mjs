// Slices whose builder is gone, put back from a phone (phone/sliceback.js, `slice_back`): the real herdr-ws-spec spec unstart and the real
// lock, a stand-in for Herdr's engine, and what's in the way: a builder that lives, one that's coming, two phones, a command that's killed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { built, git, until, put, REAL } from "./phone-card-build-world.mjs";
import { wait } from "./phone-start-world.mjs";
import { SliceBack } from "../mods/ws-switcher/phone/sliceback.js";

const EX = JSON.parse(fs.readFileSync(new URL("./phone-card-build-examples.json", import.meta.url), "utf8"));
const keys = (o) => Object.keys(o).sort().join(), ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const SLICES = [["S1"], ["S2", "app", "S1"], ["S3", "web"]], GONE = { S1: { status: "doing", terminal: "t99" }, S2: { status: "doing", terminal: "t98" } };
async function make({ rows = GONE, longest, ...o } = {}) {
  const w = await built({ slices: SLICES, ...o });
  ends.push(() => w.stop());
  w.shell = w.agent(["zsh"]);
  w.rows(typeof rows === "function" ? rows(w) : rows);
  await w.begin();
  w.noted = []; w.barred = null;
  w.one = new SliceBack({ reads: w.m.reads, cards: w.m.cards, refuses: () => w.barred, did: (x) => w.noted.push(x), log: (...a) => w.m.logs.push(a.join(" ")), ...(longest && { longest }) });
  w.back = (slices, l = w.l) => w.m.ask(l, "slice_back", { card: "ACM-9", slices });
  return w;
}

test("put back: its keys, the row, the branch with and without commits", async () => {
  const w = await make({ rows: (w) => {
    git(w.app, "branch", "feat/empty"); git(w.app, "checkout", "-q", "-b", "feat/work"); put(`${w.app}/b.txt`, "b\n"); git(w.app, "add", "b.txt"); git(w.app, "commit", "-q", "-m", "b"); git(w.app, "checkout", "-q", "main");
    return { S1: { status: "doing", terminal: "t99", branch: "feat/work" }, S2: { status: "doing", terminal: "t98", branch: "feat/empty" } };
  } });
  const head = git(w.app, "rev-parse", "feat/work"), r = await w.back(["S2", "S1"]);
  assert.equal(r.is, "in", JSON.stringify(r));
  assert.equal(keys(r), keys(EX.back));
  assert.equal(keys(r.slices[0]), keys(EX.back.slices[0]));
  assert.deepEqual(r.slices.map((x) => [x.slice, x.branch, x.kept]), [["S2", "feat/empty", false], ["S1", "feat/work", true]]);
  assert.match(r.slices[1].said, /1 commit not on main/);
  assert.deepEqual([w.row("S1").status, w.row("S1").terminal, w.row("S1").branch, w.row("S2").status, w.row("S2").branch], ["backlog", "", "feat/work", "backlog", ""]);
  assert.equal(git(w.app, "rev-parse", "feat/work"), head);
  assert.deepEqual([r.card.state, r.card.slices.map((x) => x.col)], ["here", ["backlog", "backlog", "backlog"]]);
  assert.deepEqual(w.noted.map((x) => [x.what, x.card, x.slices, x.on]), [["put-back", "ACM-9", ["S2", "S1"], "ACM-9 Gifts"]]);
  assert.equal(w.who9(), null, "the lock is given back");
  // Once more: it's so already, and nothing is noted twice.
  const again = await w.back(["S1", "S2"]);
  assert.deepEqual([again.is, again.slices.map((x) => [x.slice, x.branch, x.kept])], ["in", [["S1", "feat/work", true], ["S2", null, false]]]);
  assert.equal(w.noted.length, 1);
});

test("one is back already, and the others of the call too", async () => {
  const w = await make({ rows: { S1: { status: "todo" }, S2: { status: "doing", terminal: "t98" } } }), r = await w.back(["S1", "S2"]);
  assert.deepEqual([r.is, r.slices.map((x) => x.slice), w.row("S2").status, w.row("S1").status], ["in", ["S1", "S2"], "backlog", "todo"]);
  assert.deepEqual(w.noted.map((x) => x.slices), [["S2"]]);
});

test("a builder that lives keeps its slice, and nothing of the call is written", async () => {
  const w = await make({ rows: (w) => ({ S1: { status: "doing", terminal: "t99" }, S2: { status: "doing", terminal: (w.a = w.agent()).address } }) }), was = w.text9();
  const r = await until(async () => { const x = await w.back(["S1", "S2"]); return x.held?.open && x; });
  assert.equal(keys(r), keys(EX.held));
  assert.deepEqual([r.is, r.slice, r.held.open.session, r.held.starting, w.text9() === was, w.noted.length], ["held", "S2", w.a.address, null, true, 0]);
  // Its agent ended, and its shell is still there.
  w.a.foreground = { ...w.a.foreground, pid: w.a.pid, name: "zsh", argv: ["-zsh"] };
  delete w.a.status;
  assert.equal((await w.back(["S2"])).is, "in");
});

test("a builder in a workspace that's off: held, as the page has it, also once it ended", async () => {
  const w = await make({ rows: (w) => {
    w.e.spaces.push({ id: "s-shop", name: "shop", folder: `${w.h}/work/shop`, tabs: [{ id: "tab9", name: "", root: {} }] });
    put(`${w.h}/.config/herdr-app/shared.json`, { ...JSON.parse(fs.readFileSync(`${w.h}/.config/herdr-app/shared.json`, "utf8")), "workspaces.assigned": { "s-acme": "acme", "s-shop": "shop" } });
    w.a = w.agent(["claude"], { cwd: `${w.h}/work/shop`, labels: { "herdr.space": "s-shop", "herdr.tab": "tab9" } });
    return { S1: { status: "doing", terminal: w.a.address }, S2: { status: "doing", terminal: "t98" } };
  } }), was = w.text9(), said = async () => { const r = await w.build(), x = r.slices.find((x) => x.slice === "S1"); return [x.stalled, x.said]; };
  await said();
  put(`${w.h}/off.json`, ["shop"]);
  assert.deepEqual(await said(), [false, "An agent is running on it"]);
  assert.deepEqual([await w.back(["S1"]), w.text9() === was], [{ is: "held", slice: "S1", held: { open: null, starting: null } }, true]);
  w.e.kills(w.a);
  await until(() => !w.m.reads.engine.terminals.get(w.a.address)?.live);
  assert.deepEqual(await said(), [false, "An agent is running on it"]);
  assert.deepEqual([await w.back(["S2", "S1"]), w.text9() === was], [{ is: "held", slice: "S1", held: { open: null, starting: null } }, true]);
  assert.equal((await w.back(["S2"])).is, "in");
});

test("its terminal is somebody else's by now", async () => {
  const w = await make({ rows: (w) => ({ S1: { status: "doing", terminal: w.agent().address, started: "2020-01-01" } }) });
  assert.equal((await w.back(["S1"])).is, "in");
});

test("while an agent is being started on the card: held, and nothing is asked", async () => {
  const w = await make(), lock = await w.m.cards.lock("acme", "ACM-9"), was = w.text9(), r = await w.back(["S1"]);
  assert.deepEqual([r.is, r.slice, r.held.starting?.by, r.held.open, w.text9() === was], ["held", "S1", "phone", null, true]);
  await lock.free();
  assert.equal((await w.back(["S1"])).is, "in");
});

test("two phones at once, 10 times: one writes, the other hears what's so", async () => {
  const w = await make();
  for (let i = 0; i < 10; i++) {
    w.rows(GONE);
    const all = await Promise.all([w.back(["S1", "S2"], w.m.line()), w.back(["S1", "S2"], w.m.line())]);
    assert.ok(all.some((r) => r.is === "in"), JSON.stringify(all));
    for (const r of all) assert.ok(r.is === "in" || (r.is === "held" && r.held.starting), JSON.stringify(r));
    assert.equal(w.row("S1").status, "backlog");
  }
  assert.equal(w.noted.length, 10);
});

test("what isn't there, and what's further on", async () => {
  const w = await make({ rows: { S1: { status: "review", terminal: "t99" }, S2: { status: "doing", terminal: "t98" } } }), was = w.text9();
  assert.deepEqual(await w.back(["S1", "S2"]), { is: "no", why: "finished", slice: "S1" });
  assert.deepEqual(await w.back(["S9"]), { is: "gone", slice: "S9" });
  assert.deepEqual(await w.m.ask(w.l, "slice_back", { card: "ACM-77", slices: ["S1"] }), { is: "gone" });
  assert.equal(w.text9(), was);
  w.settings({ experimental: { specs: false } });
  assert.deepEqual(await w.back(["S2"]), { is: "no", why: "spec" });
  w.settings();
  w.barred = "removed";
  const r = await w.back(["S2"]).catch((e) => e);
  assert.notEqual(r?.is, "in");
  assert.equal(w.text9(), was);
  for (const bad of [[], ["--me"], ["S1; rm"], Array(21).fill("S1"), "S1"]) assert.notEqual((await w.m.ask(w.l, "slice_back", { card: "ACM-9", slices: bad }).catch(() => ({})))?.is, "in");
});

test("the engine away: the command isn't run, and no engine is begun", async () => {
  const w = await make();
  assert.equal((await w.back(["S2"])).is, "in"); // from then on its hc is there
  const was = w.text9();
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  assert.deepEqual(await w.back(["S1"]), { is: "no", why: "engine" });
  assert.equal(w.text9(), was);
  assert.equal(w.who9(), null);
  // What the command has as hc: without an engine it says that nobody could be asked, and begins none.
  const hc = `${w.h}/.herdr/phone/hc/hc`, sock = `${w.h}/none.sock`;
  const r = spawnSync(hc, ["get", "t1", "--json"], { env: { PATH: "/usr/bin:/bin", HC_SOCKET: sock, HERDR_WS_NODE: process.execPath, HERDR_WS_HCGET: new URL("../mods/ws-switcher/phone/hcget.js", import.meta.url).pathname } });
  assert.deepEqual([r.status, fs.existsSync(sock)], [1, false]);
});

test("the command killed after it wrote, and before: the card says what counts", async () => {
  const w = await make({ longest: 1500 }), slow = (before) => put(`${w.h}/slow.js`, `import { spawnSync } from "node:child_process";\n${before ? "" : `spawnSync(process.execPath, [${JSON.stringify(REAL)}, ...process.argv.slice(2)], { env: process.env });\n`}setInterval(() => {}, 1000);`);
  put(`${w.h}/package.json`, { type: "module" });
  w.m.reads.papers.bin = `${w.h}/slow.js`;
  slow(true);
  const was = w.text9();
  assert.deepEqual([await w.back(["S1"]), w.text9() === was], [{ is: "no", why: "busy" }, true]);
  slow(false);
  const r = await w.back(["S1"]);
  assert.deepEqual([r.is, r.slices, w.row("S1").status, w.noted.length], ["in", [{ slice: "S1", branch: null, kept: false, said: null }], "backlog", 1]);
  assert.equal(w.who9(), null);
  await wait(0);
});
