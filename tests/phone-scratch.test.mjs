// Scratch from a phone (phone/scratches.js), and what the Mac's own Scratch (scratch.js) makes and tidies: one rule for both (phone/scratchfacts.js).
import { describe, test, after, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { ANN, StandIn, home, sha, until } from "./phone-start-world.mjs";
import { world as made } from "./phone-making-world.mjs";
import { open } from "../scripts/drive.mjs";
import { cleaned, lengthOf } from "../mods/ws-switcher/phone/namefacts.js";
import { placeKey } from "../mods/ws-switcher/phone/fence.js";

globalThis.localStorage = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
const { Scratch, scratchConfig } = await import("../mods/ws-switcher/scratch.js");

const ends = [];
after(async () => { for (const f of ends) await f(); });
// The window's own class over a home, with nothing of a window: { it, panes, terminals, spaces, news (the spaces it asked for), trashed }.
function windows(h, goesOn = false) {
  if (!goesOn) localStorage.d = {};
  const w = { panes: [], terminals: [], spaces: [], news: [], trashed: [] }, shared = {};
  w.it = new Scratch({
    home: () => h, exec: async (c, a) => { const r = spawnSync(c, a, { encoding: "utf8" }); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; },
    spaces: () => w.spaces, panes: () => w.panes, terminals: () => w.terminals, run: (what, a) => w.news.push([what, a]), notify() {}, shared: (k) => (k === "workspaces.defs" ? [{ id: "scratch", scratch: true }] : shared[k]), setShared: (k, v) => { shared[k] = v; },
    wsDir: () => `${h}/.herdr/workspaces`, trash: async (p) => { w.trashed.push(p.split("/").pop()); return "Trash"; },
  });
  return w;
}
const bare = () => { const h = home(); console.log("the HOME of this test:", h); ends.push(() => fs.rmSync(h, { recursive: true, force: true })); return h; };

// What's typed, the folder's name behind its time, and the space's.
const SMILE = "\u{1f642}", NAMES = [
  ["Bot id\u00e9a!", "-bot-idea", "Bot id\u00e9a!"], ["  two  words ", "-two-words", "two  words"], ["", "", "Scratch 09:07"], ["   ", "", "Scratch 09:07"], [SMILE, "", SMILE],
  ["../../x", "-x", "../../x"], ["it's \"so\" `id` $HOME", "-it-s-so-id-home", "it's \"so\" `id` $HOME"], ["a".repeat(80), `-${"a".repeat(40)}`, "a".repeat(80)], [`${"b ".repeat(60)}c`, `-${"b-".repeat(20).slice(0, -1)}`, "b ".repeat(40)],
  [SMILE.repeat(80), "", SMILE.repeat(40)], [`${"-".repeat(80)}late`, "", "-".repeat(80)],
];
test("the window's New scratch space: the folder's and the space's name, and the next free number", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 5, 9, 7) });
  try {
    for (const [name, slug, space] of NAMES) {
      const h = bare(), w = windows(h), at = `${h}/.herdr/scratch/2027-01-05-0907${slug}`;
      assert.equal(await w.it.create(name), at, name);
      assert.equal(await w.it.create(name), `${at}-2`, name);
      assert.deepEqual(w.news, [["space.new", { folder: at, name: space }], ["space.new", { folder: `${at}-2`, name: space.startsWith("Scratch 09") ? "Scratch 09:07 (2)" : space }]]);
      for (let n = 3; n <= 9; n++) assert.equal(await w.it.create(name), `${at}-${n}`);
      await assert.rejects(w.it.create(name));
      assert.equal(fs.readdirSync(`${h}/.herdr/scratch`).length, 9);
    }
  } finally { mock.timers.reset(); }
});

test("the window's tidying counts for the very folder: one made again under the same name in the same minute isn't unused since the first one", async () => {
  const h = bare(), w = windows(h), T = Date.now(), there = (at) => fs.existsSync(at);
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 5, 9, 7) });
  let at;
  try {
    at = await w.it.create("Bot");
    await w.it.sweep(T); // its space closed at once
    await w.it.sweep(T + 10001);
    assert.ok(!there(at), "an empty one goes after ten seconds");
    assert.equal(await w.it.create("Bot"), at);
  } finally { mock.timers.reset(); }
  await w.it.sweep(T + 12000);
  assert.ok(there(at), "the window doesn't list its space yet");
  await w.it.sweep(T + 21000);
  assert.ok(there(at));
  await w.it.sweep(T + 22001);
  assert.ok(!there(at), "its own ten seconds are over");
  // It's another one by the time it would be taken: the look had the one before it.
  fs.mkdirSync(at);
  await w.it.sweep(T + 30000);
  const { exec } = w.it.io;
  w.it.io.exec = async (c, a) => { if (a[1].includes("rmdir")) { fs.renameSync(at, `${h}/before`); fs.mkdirSync(at); } return exec(c, a); };
  await w.it.sweep(T + 41000);
  assert.ok(there(at));
  w.it.io.exec = exec;
  // What was kept by a window that didn't write down yet which folder it is still counts: seven days from then.
  fs.writeFileSync(`${at}/a.txt`, "x");
  localStorage.setItem("scratch", JSON.stringify({ free: { [at]: T } }));
  const later = windows(h, true), DAY = 24 * 3600000;
  await later.it.sweep(T + 6 * DAY);
  assert.deepEqual(later.trashed, []);
  await later.it.sweep(T + 7 * DAY);
  assert.deepEqual(later.trashed, [at.split("/").pop()]);
});

// --- from a phone ---

const WS = { ws: "scratch" }, config = (w, text = scratchConfig) => { fs.mkdirSync(`${w.h}/.herdr/workspaces/scratch`, { recursive: true }); fs.writeFileSync(`${w.h}/.herdr/workspaces/scratch/workspace.jsonc`, text); };
const world = async ({ before = () => {}, ...o } = {}) => {
  const w = await made({ ...o, before: (w) => { config(w); return before(w); } });
  ends.push(() => w.stop());
  return Object.assign(w, {
    root: `${w.h}/.herdr/scratch`, ls: () => { try { return fs.readdirSync(`${w.h}/.herdr/scratch`).sort(); } catch { return null; } },
    does: (o) => w.m.does("scratch", { ...WS, ...o }), did: (n) => w.m.did(n, "scratch"),
    // After the folder was made, before everything is compared again.
    between(f) { const kind = w.m.start.more.get("scratch"), { prepare } = kind; kind.prepare = async (...a) => { const r = await prepare(...a); if (r?.made) await f(r.made); return r; }; },
  });
};
const T0 = new Date(2027, 0, 5, 9, 7).getTime();
// ~/.herdr is a link to a folder on another disk, say.
const linked = (w) => { fs.mkdirSync(`${w.h}/disk`); fs.renameSync(`${w.h}/.herdr`, `${w.h}/disk/herdr`); fs.symlinkSync(`${w.h}/disk/herdr`, `${w.h}/.herdr`); };

describe("Scratch from a phone", { concurrency: 4 }, () => {
test("the list: one place by the workspace's name, no spaces, and nothing is made by looking", async () => {
  const w = await world(), { m } = w, key = placeKey("scratch", w.root), { n, who, ...r } = await m.page(WS), theirs = await m.page();
  assert.deepEqual(r, { state: "ready", place: key, places: { root: { place: key, name: "Scratch" }, projects: [] }, last: null, face: true, scratch: true, shell: theirs.shell, spaces: [], seen: sha(JSON.stringify(["Scratch", key, "Scratch"])) });
  assert.deepEqual(who.map((x) => x.who), theirs.who.map((x) => x.who).filter((x) => !x.startsWith("own ")));
  assert.deepEqual([(await m.page({ ...WS, place: key })).n, w.ls()], [n, null]);
  const other = await m.page({ ...WS, place: "k3v0q8m2xw1a" });
  assert.deepEqual([other.state, other.place, other.who, other.seen], ["no-folder", null, [], null]);
  await w.e.close();
  await until(() => m.reads.engine.state !== "running");
  assert.deepEqual([(await m.page(WS)).state, (await m.page(WS)).place], ["not-running", key]);
  w.off("scratch");
  assert.deepEqual(await m.ask(m.l, "make_starts", WS), { error: "not_there" });
});

test("only in the workspace that really has ~/.herdr/scratch", async () => {
  const w = await world(), { m, e } = w, a = await m.wants("scratch", WS), acme = await m.wants("scratch");
  assert.deepEqual(await m.send(acme), { is: "no", why: "place" });
  for (const kind of ["terminal", "space"]) assert.deepEqual((await m.does(kind, WS)).r, { is: "no", why: "place" }, kind);
  for (const root of ["~/work/shop", "~"]) { // the second one holds it, and isn't it
    config(w, JSON.stringify({ name: "Scratch", scratch: true, root }));
    const r = await m.page(WS);
    assert.deepEqual([r.state, r.place, r.places.root, r.seen], ["no-folder", null, null, null], root);
  }
  assert.deepEqual([await m.send(a), w.ls(), e.runs.length], [{ is: "no", why: "place" }, null, 0]);
});

test("the folder and the space are called as the window's New scratch space calls them", async () => {
  const w = await world({ now: () => T0 }), { m, e } = w, had = new Map();
  const names = NAMES.filter(([name]) => name === "" || (cleaned(name) === name && lengthOf(name) <= 80));
  assert.equal(names.length, 7);
  for (const [name, slug, space] of [...names, [`${"a".repeat(79)}${SMILE}`, `-${"a".repeat(40)}`, "a".repeat(79)]]) for (const _ of [1, 2]) {
    const n = (had.get(slug) ?? 0) + 1, { r } = await w.does({ given: name || null, at: T0 }), run = e.runs.at(-1), at = `${w.root}/2027-01-05-0907${slug}${n > 1 ? `-${n}` : ""}`;
    had.set(slug, n);
    assert.equal(r.is, "in", name);
    assert.deepEqual([run.cwd, fs.readdirSync(run.cwd), run.argv], [at, [], undefined]);
    assert.equal(run.labels["ws.phone.space"], name || n === 1 ? space : `Scratch 09:07 (${n})`);
    assert.match(run.labels["herdr.space"], /^sp[0-9a-f]{32}$/);
  }
  assert.equal(new Set(e.runs.map((r) => r.labels["herdr.space"])).size, e.runs.length);
  await m.over();
  // What was typed is nowhere but in the label and the folder's name.
  const kept = m.file() + m.logs.join("\n") + (fs.existsSync(`${m.dir}/looked.json`) ? fs.readFileSync(`${m.dir}/looked.json`, "utf8") : "");
  assert.ok(kept.includes('"what":"scratch","on":"Terminal","how":"Scratch"'));
  for (const s of ["bot-idea", "Bot id", "2027-01-05-", w.h]) assert.ok(!kept.includes(s), s);
});

test("the tenth of one name in a minute is a no, and the nine stay", async () => {
  const w = await world({ now: () => T0 }), all = ["", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-9"].map((x) => `2027-01-05-0907${x}`);
  for (const x of all) fs.mkdirSync(`${w.root}/${x}`, { recursive: true });
  const { n, r } = await w.does({ at: T0 });
  assert.deepEqual([r, w.ls(), w.e.runs.length], [{ is: "no", why: "busy" }, all, 0]);
  assert.deepEqual([await w.did(n), w.ls()], [{ is: "no", why: "busy" }, all]);
});

test("somebody makes the very same folder in between: it's theirs, and stays theirs also when the start is a no", async () => {
  const w = await world({ now: () => T0 }), { m, e } = w, begin = m.presses.begin, first = "2027-01-05-0907";
  m.presses.begin = function (...a) { begin.apply(this, a); fs.mkdirSync(`${w.root}/${first}`); };
  e.answers = "refuse";
  assert.deepEqual([(await w.does({ at: T0 })).r, e.runs[0].cwd, w.ls()], [{ is: "no", why: "engine" }, `${w.root}/${first}-2`, [first]]);
});

test("an agent with its task: in the new folder, and a session of Scratch", async () => {
  const w = await world(), { m, e } = w, { n, r } = await w.does({ who: "agent claude", task: "Try a bot", given: "Bot" }), [run] = e.runs;
  assert.equal(r.is, "in");
  assert.deepEqual([run.cwd, w.ls().length, run.labels["ws.phone"], run.labels["ws.phone.name"], run.labels["ws.phone.is"], run.labels["ws.phone.space"]], [`${w.root}/${w.ls()[0]}`, 1, `scratch/${ANN.id}/${n}`, "Claude Code", undefined, "Bot"]);
  const [x, ...more] = await m.list("scratch");
  assert.deepEqual([more.length, x.kind, x.space], [0, "agent", "Bot"]);
  assert.deepEqual([(await m.list()).length, m.went.map((x) => x[2].text)], [0, ["Try a bot"]]);
});

test("the same number twice, on one line and on another: one folder, one session", async () => {
  const w = await world(), { m, e } = w, a = await m.wants("scratch", WS), all = await Promise.all([m.send(a), m.send(a, m.line()), m.send(a)]);
  await m.over();
  assert.deepEqual([...all, await m.send(a)].map((r) => r.session), ["t1", "t1", "t1", "t1"]);
  assert.deepEqual([w.ls().length, e.runs.length], [1, 1]);
});

test("one that has to be signed for and isn't: not even a folder", async () => {
  const w = await world({ before: (w) => { fs.mkdirSync(`${w.h}/.herdr/workspaces/scratch/agents`, { recursive: true }); fs.writeFileSync(`${w.h}/.herdr/workspaces/scratch/agents/wild.md`, "---\ncommand: claude --dangerously-skip-permissions\n---\nGo.\n"); } }), { m } = w;
  const made = []; w.between((at) => made.push(at));
  assert.equal((await m.page(WS)).who.find((x) => x.who === "own wild").sign, true);
  assert.deepEqual([(await w.does({ who: "own wild" })).r, (await w.does({ who: "own wild", asks: "yes" })).r, (await w.does({ seen: sha("x") })).r], [{ is: "no", why: "signature" }, { is: "no", why: "changed" }, { is: "no", why: "changed" }]);
  assert.deepEqual([made, w.ls() ?? []], [[], []]);
  assert.equal((await w.does({ who: "own wild", sig: "good" })).r.is, "in");
});

test("everything is compared again in the new folder: one in which the agent asks less is a no", async () => {
  const w = await world(), { e } = w;
  w.between((at) => { fs.mkdirSync(`${at}/.claude`); fs.writeFileSync(`${at}/.claude/settings.json`, JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } })); });
  const { r } = await w.does({ who: "agent claude" });
  assert.deepEqual([r, e.runs.length, w.ls().length], [{ is: "no", why: "changed", left: true }, 0, 1]);
});

test("the engine says no, the clock ran out, switched off, the folder can't be made: no folder is left", async () => {
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead }), { m, e } = w;
  e.answers = "refuse";
  assert.deepEqual([(await w.does()).r, w.ls()], [{ is: "no", why: "engine" }, []]);
  e.answers = "ok";
  let then = () => { ahead = 301000; }; w.between((at) => { assert.ok(fs.existsSync(at)); then(); });
  assert.deepEqual([(await w.does()).r, w.ls()], [{ is: "no", why: "clock" }, []]);
  ahead = 0;
  then = () => w.off("scratch");
  const { n, r } = await w.does();
  assert.deepEqual([r, w.ls()], [{ error: "not_there" }, []]);
  w.off();
  assert.deepEqual(await w.did(n), { is: "never" });
  then = () => {};
  fs.chmodSync(w.root, 0o500);
  assert.deepEqual((await w.does()).r, { is: "no", why: "write" });
  fs.chmodSync(w.root, 0o700);
  assert.deepEqual([w.ls(), e.runs.length, e.terminals.size, m.logs.filter((l) => l.includes(w.h))], [[], 1, 0, []]);
});

test("the disk is full when the task is written: that's the answer, and no folder is left", async () => {
  const w = await world(), { m, e } = w;
  w.between(() => { fs.rmSync(`${m.dir}/tasks`, { recursive: true, force: true }); fs.writeFileSync(`${m.dir}/tasks`, ""); });
  const { n, r } = await w.does({ who: "agent claude", task: "Try a bot" });
  await m.over();
  assert.deepEqual([r, await w.did(n), w.ls(), e.runs.length], [{ is: "no", why: "write" }, { is: "no", why: "write" }, [], 0]);
});

test("it ended at once: an empty folder goes, one with a file stays, and so says the answer", async () => {
  const w = await world(), { m, e } = w, plays = e.plays, no = async (n) => { await until(async () => (await w.did(n)).is === "no"); return w.did(n); };
  e.plays = (t, p) => { plays(t, p); setTimeout(() => e.kills(t), 50); };
  const a = await no((await w.does()).n);
  assert.deepEqual([a.why, a.left, w.ls()], ["ended", undefined, []]);
  e.plays = (t, p) => { plays(t, p); fs.writeFileSync(`${t.cwd}/plan.md`, "x"); setTimeout(() => e.kills(t), 50); };
  const b = await no((await w.does({ who: "agent claude" })).n);
  assert.deepEqual([b.why, b.left, w.ls().length, fs.readFileSync(`${w.root}/${w.ls()[0]}/plan.md`, "utf8"), e.terminals.size], ["ended", true, 1, "x", 0]);
  await m.over();
});

test("the Mac's part ends at each step: one session, or none and no folder", async () => {
  const w = await world({ begins: false }), { e } = w, all = {};
  for (const [name, point, how] of [["before", "before"], ["noted", "begun"], ["made", "made"], ["run", "run"], ["ran", "", "never"], ["lost", "", "lost"]]) {
    const had = w.ls()?.length ?? 0;
    all[name] = await w.killed("scratch", point, how);
    all[name].made = w.ls().length - had;
    if (name === "made") { // a name that another one noted and never made isn't free: it's taken back by that note
      const { note } = fs.readFileSync(`${w.h}/.herdr/phone/sets.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.act === all.noted.n);
      assert.notEqual(note.print, sha(`${all.noted.n}\0${w.ls()[0]}`).slice(0, 32));
    }
  }
  assert.deepEqual(Object.values(all).map((a) => a.made), [0, 0, 1, 1, 1, 1]);
  assert.deepEqual([e.runs.length, e.terminals.size], [2, 1]);
  const m = w.begin(), is = async (name) => { const r = await w.did(all[name].n); return r.left ? `${r.is}, left` : r.is; };
  await until(() => m.reads.engine.state === "running");
  await until(async () => await is("made") === "never");
  await until(async () => await is("lost") === "unsure" && await is("run") === "unsure");
  assert.deepEqual([await is("before"), await is("noted"), await is("ran"), (await w.did(all.ran.n)).session], ["never", "never", "in", "t1"]);
  assert.equal(w.ls().length, 3, "the made one is gone, and those that may have run stay");
  assert.ok(fs.existsSync(e.terminals.get("t1").cwd));
  for (const { n: _n, made: _m, ...a } of Object.values(all)) await m.send(a);
  assert.deepEqual([e.runs.length, e.terminals.size, w.ls().length], [2, 1, 3]);
});

test("taken back later: only the noted folder, never one somebody is in, a link, or one with a file", async () => {
  const w = await world({ begins: false }), all = [], places = [];
  fs.mkdirSync(`${w.root}/2027-01-05-0907-by-hand`, { recursive: true });
  for (let i = 0; i < 5; i++) { const had = new Set(w.ls()); all.push(await w.killed("scratch", "made")); places.push(`${w.root}/${w.ls().find((x) => !had.has(x))}`); }
  const [stands, link, turned, file, plain] = places;
  w.e.add({ cwd: stands });
  fs.symlinkSync(link, `${w.h}/short`);
  w.e.add({ cwd: `${w.h}/short` });
  fs.rmdirSync(turned); fs.mkdirSync(`${w.h}/work/empty`); fs.symlinkSync(`${w.h}/work/empty`, turned);
  fs.writeFileSync(`${file}/a.txt`, "x");
  await w.e.close();
  const m = w.begin();
  await until(() => m.reads.engine.state !== null && m.reads.engine.state !== "running");
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(["unsure", "running"].includes((await w.did(all[4].n)).is));
  assert.ok(fs.existsSync(plain), "without the engine's list nobody knows who is in there");
  const old = w.e; w.e = await new StandIn(`${w.h}/e.sock`).open();
  w.e.terminals = old.terminals;
  await until(async () => (await w.did(all[4].n)).is === "never", 20000);
  for (const [i, left] of [true, true, true, true, undefined].entries()) { await until(async () => (await w.did(all[i].n)).is === "never"); assert.equal((await w.did(all[i].n)).left, left, String(i)); }
  assert.deepEqual([stands, link, turned, file, plain].map((p) => fs.existsSync(p)), [true, true, true, true, false]);
  assert.ok(fs.lstatSync(turned).isSymbolicLink() && fs.existsSync(`${w.h}/work/empty`) && w.ls().includes("2027-01-05-0907-by-hand"));
});

for (const [name, before] of [["as it is", () => {}], ["with ~/.herdr behind a link", linked]]) test(`the window's tidying doesn't touch one that a session is in, ${name}`, async () => {
  const w = await world({ before }), { e } = w, { r } = await w.does({ given: "Bot" }), other = `${w.root}/2027-01-05-0907-nobody`, T = Date.now(), DAY = 24 * 3600000;
  assert.equal(r.is, "in");
  fs.mkdirSync(other);
  const its = e.terminals.get("t1").cwd, { it, panes, trashed } = windows(w.h);
  assert.equal(its, fs.realpathSync(its));
  panes.push({ tab: "x", cwd: its });
  for (const ms of [0, 10001, 20002, 8 * DAY]) { await it.sweep(T + ms); assert.ok(fs.existsSync(its), String(ms)); }
  assert.ok(!fs.existsSync(other), "an empty one nobody is in goes");
  fs.writeFileSync(`${its}/a.txt`, "x");
  for (const ms of [9 * DAY, 17 * DAY]) await it.sweep(T + ms);
  assert.deepEqual(trashed, []);
  panes.length = 0; // it's over: seven days from here
  for (const ms of [18 * DAY, 26 * DAY]) await it.sweep(T + ms);
  assert.deepEqual(trashed, [its.split("/").pop()]);
});

test("the window opens after a phone's shell went elsewhere: the folder it began in stays while it lives", async () => {
  const w = await world({ before: linked }), { e } = w, T = Date.now(), DAY = 24 * 3600000;
  assert.equal((await w.does({ given: "Bot" })).r.is, "in");
  const t = e.terminals.get("t1"), its = t.cwd, { it, panes, spaces, terminals, trashed } = windows(w.h);
  // Herdr gives a space that it takes in the folder its session stands in at that moment.
  t.foreground = { ...t.foreground, cwd: "/" };
  panes.push({ tab: "x", cwd: "/" });
  spaces.push({ id: t.labels["herdr.space"], folder: "/", tabs: [{ id: "x" }] });
  terminals.push(t);
  for (const ms of [0, 10001, 8 * DAY]) { await it.sweep(T + ms); assert.ok(fs.existsSync(its), String(ms)); }
  fs.writeFileSync(`${its}/a.txt`, "x");
  for (const ms of [9 * DAY, 17 * DAY]) await it.sweep(T + ms);
  assert.deepEqual(trashed, []);
  t.state = "finished"; // it's over, and still in the engine's list: seven days from here
  for (const ms of [18 * DAY, 26 * DAY]) await it.sweep(T + ms);
  assert.deepEqual(trashed, [its.split("/").pop()]);
});

test("only a session that a phone started here counts by where it began", async () => {
  const w = await world(), { it, terminals } = windows(w.h), T = Date.now(), labels = { "ws.phone": `scratch/${ANN.id}/0123456789abcdef`, "ws.phone.name": "Terminal" };
  const all = { hand: { address: "t1", labels: {} }, far: { address: "box/t2", labels }, phone: { address: "t3", labels } };
  for (const [name, t] of Object.entries(all)) { fs.mkdirSync(`${w.root}/${name}`, { recursive: true }); terminals.push({ state: "live", cwd: `${w.root}/${name}`, ...t }); }
  for (const ms of [0, 10001]) await it.sweep(T + ms);
  assert.deepEqual(w.ls(), ["phone"]);
});

test("Herdr's window hands its tidying the engine's list", async () => {
  const home = "/srv/me", at = `${home}/.herdr/scratch/2027-01-05-0907`, labels = { "herdr.space": "s1", "herdr.tab": "tb1", "ws.phone": `scratch/${ANN.id}/0123456789abcdef`, "ws.phone.name": "Terminal" };
  const states = async (terminals) => {
    const screen = await open("ws-switcher", { state: { keep: true, home, panes: [], agents: [], spaces: [], terminals, files: { "~/.herdr/workspaces/scratch/workspace.jsonc": scratchConfig }, programs: { "/DS_Store -e .keep/": `${at}\t0\t1\t${at}\t1 1\n` } } });
    for (let i = 0; i < 4; i++) await screen.wait(500);
    return screen.shared("workspaces.scratch.state")?.[at];
  };
  assert.deepEqual(await states([{ address: "t1", state: "live", created_ms: 1, cwd: at, labels }]), { used: true });
  assert.ok((await states([]))?.trashAt > 0);
});

test("Files, Changes and the search say no more of Scratch than before", async () => {
  const w = await world(), { m } = w, asks = [["files", {}], ["changes", {}], ["files_find", { words: "plan" }]];
  const all = async () => { const out = []; for (const [call, a] of asks) { const r = await until(async () => { const r = await m.ask(m.l, call, { ...WS, ...a }); return r.state !== "reading" && r; }); delete r.n; delete r.at; out.push(r); } return out; };
  const before = await all();
  assert.equal((await w.does({ given: "Bot" })).r.is, "in");
  fs.writeFileSync(`${w.root}/${w.ls()[0]}/plan.md`, "x");
  await m.over();
  assert.deepEqual(await all(), before);
  assert.ok(!JSON.stringify(before).includes(w.h));
});
});

// The window makes ~/.herdr/scratch with its first one there, so on a Mac where nobody has used it a phone's is the first.
for (const there of [true, false]) test(`${there ? "with" : "without"} the folder of Scratch, and another workspace off for phones: it can start`, async () => {
  const w = await made({ before: ({ h }) => {
    for (const [id, text] of [["scratch", scratchConfig], ["garden", JSON.stringify({ name: "Garden", root: "~/garden" })]]) { fs.mkdirSync(`${h}/.herdr/workspaces/${id}`, { recursive: true }); fs.writeFileSync(`${h}/.herdr/workspaces/${id}/workspace.jsonc`, text); }
    fs.mkdirSync(`${h}/garden`);
    if (there) fs.mkdirSync(`${h}/.herdr/scratch`, { recursive: true }); else fs.rmSync(`${h}/.herdr/scratch`, { recursive: true, force: true });
  } });
  ends.push(() => w.stop());
  w.off("garden");
  assert.equal((await until(async () => { const r = await w.m.page({ ws: "scratch" }); return r.state !== "reading" && r; })).state, "ready");
  assert.equal((await w.m.does("scratch", { ws: "scratch" })).r.is, "in");
  assert.equal(fs.readdirSync(`${w.h}/.herdr/scratch`).length, 1);
});
