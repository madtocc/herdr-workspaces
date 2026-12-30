// A terminal and a new space from a phone (phone/making.js), and the sessions they make as a phone lists them.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ANN, sha, until, wait } from "./phone-start-world.mjs";
import { SPACE, world as made } from "./phone-making-world.mjs";
import { Homes } from "../mods/ws-switcher/phone/homes.js";
import { Making } from "../mods/ws-switcher/phone/making.js";
import { isShell, spaceAsked } from "../mods/ws-switcher/phone/spacefacts.js";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";

const ends = [];
after(async () => { for (const f of ends) await f(); });
const world = async (o) => { const w = await made(o); ends.push(() => w.stop()); return w; };

describe("made from a phone", { concurrency: 6 }, () => {
test("the list: starts' own answer, the shell, and the workspace's spaces, the one used last first", async () => {
  const w = await world({
    spaces: [{ ...SPACE, id: "s-old" }, { id: "s-runs", name: "Automations", tabs: [] }, { id: "s-shop", name: "Shop", tabs: [] }, { id: "s-none", name: "Nobody's", tabs: [] }, { id: "other/s1", name: "Another Mac", tabs: [] }, { id: "s-new", name: "", tabs: [] }, { id: "s-last", name: "Kitchen", tabs: [] }],
    assigned: { "s-old": "acme", "s-runs": "acme", "s-shop": "shop", "s-none": false, "other/s1": "acme", "s-new": "acme", "s-last": "acme" },
  }), { m, e, h } = w;
  e.add({ cwd: `${w.at()}`, labels: { "herdr.space": "s-old" } });
  e.add({ cwd: `${w.at()}`, labels: { "herdr.space": "s-new" } });
  const theirs = await m.ask(m.l, "starts"), r = await until(async () => { const r = await m.page(); return r.spaces[0]?.space === "s-new" && r; });
  for (const k of ["state", "place", "who", "places", "last", "face"]) assert.deepEqual(r[k], theirs[k], k);
  assert.deepEqual(r.shell, { who: "shell", name: "Terminal", sum: sha("shell"), asks: "-", sign: false });
  assert.deepEqual([r.scratch, r.seen], [false, sha(JSON.stringify(["Acme", r.place, r.places.root.name]))]);
  assert.deepEqual(r.spaces, [{ space: "s-new", name: "acme", folder: "acme", place: r.place, last: true }, { space: "s-old", name: "Acme", folder: "acme", place: r.place }, { space: "s-last", name: "Kitchen", folder: "acme", place: r.place }]);
  w.window({ "workspaces.last": { acme: "s-last", shop: "s-shop" } });
  const then = await m.page();
  assert.deepEqual(then.spaces.map((s) => [s.space, s.last]), [["s-last", true], ["s-new", undefined], ["s-old", undefined]]);
  assert.notEqual(then.n, r.n);
  assert.equal((await m.page()).n, then.n);
  assert.ok(!JSON.stringify(r).includes(h));
});

test("no space, no such folder, the Scratch workspace, and Herdr's engine away", async () => {
  const w = await world({ spaces: [], assigned: {}, before: (w) => fs.writeFileSync(`${w.h}/.herdr/workspaces/shop/workspace.jsonc`, JSON.stringify({ name: "Scratch", scratch: true, root: `${w.h}/.herdr/scratch` })) }), { m } = w;
  assert.deepEqual([(await m.page()).state, (await m.page()).spaces], ["ready", []]);
  const gone = await m.page({ place: "k3v0q8m2xw1a" });
  assert.deepEqual([gone.state, gone.place, gone.seen], ["no-folder", null, null]);
  const scratch = await m.page({ ws: "shop" }); // phone-scratch.test.mjs has the rest
  assert.deepEqual([scratch.state, scratch.scratch, scratch.spaces, scratch.places.root.name], ["ready", true, [], "Scratch"]);
  await w.e.close();
  await until(() => m.reads.engine.state !== "running");
  const away = await m.page();
  assert.deepEqual([away.state, Boolean(away.place), away.who.length > 0, away.shell.who], ["not-running", true, true, "shell"]);
});

test("a terminal in the picked space: the engine's own shell, once, and a plain terminal from its first moment on", async () => {
  const w = await world({ chat: { starts: () => assert.fail("no agent began"), went: () => assert.fail("nothing was sent"), isNew: () => false } }), { m, e } = w;
  const kinds = new Set(), t = setInterval(() => { for (const r of m.reads.sessions.by.get("acme") ?? []) kinds.add(`${r.kind} ${r.state} ${r.app}`); }, 5);
  const { n, r } = await m.does("terminal");
  assert.deepEqual({ ...r, at: 0 }, { is: "in", session: "t1", made: r.made, at: 0, how: "up" });
  const [run, ...more] = e.runs;
  assert.deepEqual([more.length, Object.keys(run).sort(), run.cwd], [0, ["cwd", "keep", "labels", "no_parent"], w.at()]);
  const { "herdr.tab": tab, ...labels } = run.labels;
  assert.deepEqual(labels, { "herdr.space": "s-acme", "herdr.seen": "0", "ws.phone.is": "shell", "ws.phone": `acme/${ANN.id}/${n}`, "ws.phone.name": "Terminal" });
  assert.match(tab, /^tb[0-9a-f]{32}$/);
  const plain = async () => {
    const [x, ...others] = await m.list();
    assert.deepEqual([others.length, x.kind, x.state, x.app, x.conv, x.convIs, x.name, x.space, "begins" in x, "pics" in x, x.unread], [0, "terminal", null, null, null, null, "zsh", "Acme", false, false, undefined]);
    const waits = await m.ask(m.l, "needs");
    assert.deepEqual([waits.waits, waits.finished], [[], []]);
  };
  await plain();
  await m.over();
  assert.deepEqual([(await m.did(n)).is, (await m.did(n)).how], ["in", "up"]);
  await wait(20000); // the time a shell may take before an agent of a phone's counts as gone
  await plain();
  clearInterval(t);
  assert.deepEqual([...kinds], ["terminal null null"]);
  // An agent that's started in it by hand is one, as in any terminal.
  e.says(e.terminals.get("t1"), "working");
  await until(async () => { const [x] = await m.list(); return x.kind === "agent" && x.app === "claude-code" && x.name === "Claude Code"; });
});

test("the space is only one of this workspace's: any other word is no space, and nothing runs", async () => {
  const w = await world({ spaces: [SPACE, { id: "s-shop", name: "Shop", tabs: [] }, { id: "s-runs", name: "Automations", tabs: [] }, { id: "s-none", name: "x", tabs: [] }], assigned: { "s-acme": "acme", "s-shop": "shop", "s-runs": "acme", "s-none": false } }), { m, e } = w;
  for (const space of ["s-shop", "s-runs", "s-none", "sp-made-up", "other/s1"]) assert.deepEqual((await m.does("terminal", { in: space })).r, { is: "no", why: "space" }, space);
  w.off("shop");
  assert.deepEqual((await m.page()).spaces.map((s) => s.space), ["s-acme"]);
  assert.deepEqual((await m.does("terminal", { in: "s-shop" })).r, { is: "no", why: "space" });
  assert.equal(e.runs.length, 0);
  // One of Acme's that stands in the folder of the switched-off one: neither that folder nor its name is told.
  w.spaces([{ ...SPACE, name: "", folder: w.at("shop") }], { "s-acme": "acme" });
  await until(() => m.reads.engine.spaces.length === 1);
  assert.deepEqual((await m.page()).spaces, [{ space: "s-acme", name: "Space", folder: null }]);
});

test("a space tells the key of its folder: a project's, through a link too, and none for a folder that isn't in the list", async () => {
  const w = await world({ before: ({ at }) => { fs.mkdirSync(at("acme/web"), { recursive: true }); execFileSync("git", ["-C", at("acme/web"), "init", "-q", "-b", "main"], { env: { PATH: process.env.PATH, HOME: at("..") } }); } }), { m } = w;
  const page = await until(async () => { const r = await m.page(); return r.state === "ready" && r.places.projects.length && r; }), one = page.places.projects[0];
  fs.mkdirSync(w.at("acme/deep/in/it"), { recursive: true });
  fs.symlinkSync(w.at(`acme/${one.name}`), w.at("acme/a-link"));
  const S = (id, folder) => ({ id, name: id, tabs: [], folder });
  w.spaces([S("s-root", w.at()), S("s-one", w.at(`acme/${one.name}`)), S("s-link", w.at("acme/a-link")), S("s-deep", w.at("acme/deep/in/it")), S("s-shop", w.at("shop")), S("s-gone", w.at("acme/nothing"))],
    { "s-root": "acme", "s-one": "acme", "s-link": "acme", "s-deep": "acme", "s-shop": "acme", "s-gone": "acme" });
  await until(() => m.reads.engine.spaces.length === 6);
  assert.deepEqual(Object.fromEntries((await m.page()).spaces.map((s) => [s.space, s.place])), { "s-root": page.places.root.place, "s-one": one.place, "s-link": one.place, "s-deep": undefined, "s-shop": undefined, "s-gone": undefined });
});

test("moved to another workspace after the list, and also in the last moment before the engine is asked", async () => {
  const w = await world(), { m, e } = w, a = await m.wants("terminal"), b = await m.wants("terminal");
  const find = m.start.more.get("terminal").find;
  m.start.more.get("terminal").find = async (...x) => { const f = await find(...x); if (!f.why) w.window({ "workspaces.assigned": { "s-acme": "shop" } }); return f; };
  assert.deepEqual(await m.send(a), { is: "no", why: "space" });
  m.start.more.get("terminal").find = find;
  assert.deepEqual([await m.send(b), e.runs.length], [{ is: "no", why: "space" }, 0]);
});

test("a new space: a new id, the name beside it, and the asked name in its record until the window gave it one", async () => {
  const w = await world(), { m, e, h } = w, { n, r } = await m.does("space", { given: "Garden \u201cplans\u201d" }), [{ labels }] = e.runs;
  assert.equal(r.is, "in");
  assert.match(labels["herdr.space"], /^sp[0-9a-f]{32}$/);
  assert.deepEqual([labels["ws.phone.space"], labels["ws.phone.is"], labels["ws.phone.name"], e.runs[0].argv], ["Garden \u201cplans\u201d", "shell", "Terminal", undefined]);
  assert.deepEqual(spaceAsked(labels), { space: labels["herdr.space"], act: n, name: "Garden \u201cplans\u201d" });
  const space = async () => (await m.list()).find((x) => x.id === "t1").space;
  assert.equal(await space(), "Garden \u201cplans\u201d");
  const id = labels["herdr.space"], own = { id, tabs: [{ id: labels["herdr.tab"], name: "", root: {} }] };
  w.spaces([SPACE, { ...own, name: "" }], { "s-acme": "acme" }); // it's there, and nobody saw to it yet
  await wait(300);
  assert.equal(await space(), "Garden \u201cplans\u201d");
  w.spaces([SPACE, { ...own, name: "By hand" }], { "s-acme": "acme", [id]: "acme" });
  await until(async () => await space() === "By hand");
  assert.deepEqual((await m.page()).spaces.map((s) => s.name), ["By hand", "Acme"]);
  await m.over();
  for (const f of ["sets.jsonl", "looked.json"].map((f) => path.join(m.dir, f)).filter((f) => fs.existsSync(f))) assert.ok(!fs.readFileSync(f, "utf8").includes("Garden"), f);
  assert.ok(m.file().includes('"what":"space","on":"Terminal","how":"acme"'));
  assert.ok(!m.logs.some((s) => s.includes("Garden") || s.includes(h)));
});

test("a new space with an agent in it: as any start, with its task, and an agent from its first moment", async () => {
  const w = await world(), { m, e } = w, { n, r } = await m.does("space", { who: "own reviewer", task: "Read the kitchen page" }), [run] = e.runs;
  assert.equal(r.is, "in");
  assert.deepEqual([run.argv.includes("herdr-ws-agent"), isShell(run.labels), run.labels["ws.phone.space"], run.labels["ws.phone.name"], startOf(run.labels).act], [true, false, undefined, "reviewer", n]);
  assert.notEqual(run.labels["herdr.space"], "s-acme");
  assert.equal((await m.list())[0].kind, "agent");
  assert.deepEqual(m.went.map((x) => x[2].text), ["Read the kitchen page"]);
});

test("the shell counts without a signature; an agent that never asks doesn't, and nothing goes as a shell that isn't one", async () => {
  const w = await world({ before: (w) => fs.writeFileSync(`${w.h}/.herdr/workspaces/acme/agents/reviewer.md`, "---\ncommand: claude --dangerously-skip-permissions\n---\nRead it.\n") }), { m, e } = w;
  const row = (await m.page()).who.find((x) => x.who === "own reviewer");
  assert.deepEqual([row.asks, row.sign], ["never", true]);
  assert.deepEqual((await m.does("space", { who: "own reviewer" })).r, { is: "no", why: "signature" });
  assert.deepEqual((await m.does("space", { who: "own reviewer", asks: "yes" })).r, { is: "no", why: "changed" });
  assert.deepEqual((await m.does("space", { sum: sha("another") })).r, { is: "no", why: "changed" });
  assert.equal(e.runs.length, 0);
  assert.equal((await m.does("space", { who: "own reviewer", sig: "good" })).r.is, "in");
  assert.deepEqual([(await m.does("space")).r.is, (await m.does("terminal")).r.is, e.runs.length], ["in", "in", 3]);
});

test("shown one thing and another is there: the workspace has another name", async () => {
  const w = await world(), { m, e } = w, a = await m.wants("space");
  fs.writeFileSync(`${w.h}/.herdr/workspaces/acme/workspace.jsonc`, JSON.stringify({ name: "Northwind", root: w.at() }));
  assert.deepEqual([await m.send(a), e.runs.length], [{ is: "no", why: "changed" }, 0]);
});

test("the same number twice, on one line and on another: one session", async () => {
  const w = await world(), { m, e } = w;
  for (const kind of ["terminal", "space"]) {
    const a = await m.wants(kind), n = e.runs.length, [x, y, z] = await Promise.all([m.send(a), m.send(a, m.line()), m.send(a)]);
    assert.deepEqual([x.is, y.session, z.session, e.runs.length], ["in", x.session, x.session, n + 1]);
    await m.over();
    assert.deepEqual([(await m.send(a)).session, (await m.did(a.n)).session, e.runs.length], [x.session, x.session, n + 1]);
  }
});

test("the engine's answer never came, the line to it was cut, or it said no", async () => {
  const w = await world(), { m, e } = w;
  for (const [how, is, there] of [["never", "in", 1], ["cut", "in", 2], ["refuse", "no", 2], ["lost", "unsure", 2]]) {
    e.answers = how;
    const kind = how === "cut" ? "terminal" : "space", { n } = await m.does(kind);
    await m.over();
    e.answers = "ok";
    await until(async () => (await m.did(n)).is === is, 10000);
    assert.deepEqual([e.terminals.size, e.runs.length], [there, there + (how === "refuse" ? 1 : how === "lost" ? 2 : 0)], how);
    await until(() => m.reads.engine.state === "running");
  }
});

for (const kind of ["terminal", "space"]) test(`${kind}: the Mac's part ends before the start is written down, right after, and once the engine was asked`, async () => {
  const w = await world({ begins: false }), { e } = w, all = {};
  for (const [name, point, how] of [["before", "before"], ["begun", "begun"], ["ran", "", "never"], ["lost", "", "lost"]]) all[name] = await w.killed(kind, point, how);
  assert.deepEqual([e.runs.length, e.terminals.size], [2, 1]);
  const m = w.begin(), is = async (name) => (await m.did(all[name].n)).is;
  await until(() => m.reads.engine.state === "running");
  await until(async () => await is("ran") === "in");
  assert.deepEqual([(await m.did(all.ran.n)).session, await is("before")], ["t1", "never"]);
  for (const name of ["begun", "lost"]) assert.ok(["running", "unsure"].includes(await is(name)), name); // nobody can say more
  for (const a of Object.values(all)) await m.send(a);
  assert.deepEqual([e.runs.length, e.terminals.size], [2, 1], "none runs a second time, also the one that said never");
  assert.equal((await m.list())[0].kind, "terminal");
});

test("the Mac's part begins again: a shell is up, and an agent that said nothing yet begins", async () => {
  const w = await world({ begins: false }), { e } = w, killed = { terminal: await w.killed("terminal", "", "never"), space: await w.killed("space", "", "never") };
  let m = w.begin();
  const how = async (n) => { const r = await until(async () => { const r = await m.did(n); return r.is === "in" && r; }); return [Boolean(r.session), r.how]; };
  await until(() => m.reads.engine.state === "running");
  for (const [kind, a] of Object.entries(killed)) assert.deepEqual(await how(a.n), [true, "up"], `${kind}, killed right after the run`);
  // Two that were through, and the next program is asked first while the engine is away.
  const shell = await m.does("terminal"), agent = await m.does("space", { who: "agent claude" });
  await m.over();
  await m.stop();
  await e.close();
  m = w.begin();
  assert.deepEqual((await m.did(shell.n)).is, "in");
  await e.open();
  await until(() => m.reads.engine.state === "running", 10000);
  assert.deepEqual([await how(shell.n), await how(agent.n), e.runs.length], [[true, "up"], [true, "begins"], 4]);
});

test("the window closed: a new space, then a terminal into it, which has the space's name too", async () => {
  const w = await world({ spaces: [], assigned: {} }), { m, e } = w;
  assert.deepEqual((await m.page()).spaces, []);
  assert.equal((await m.does("space", { given: "Garden" })).r.is, "in");
  const id = e.runs[0].labels["herdr.space"], page = await m.page();
  assert.deepEqual(page.spaces, [{ space: id, name: "Garden", folder: "acme", place: page.place, last: true }]);
  assert.equal((await m.does("terminal")).r.is, "in");
  assert.deepEqual([e.runs[1].labels["herdr.space"], e.runs[1].labels["ws.phone.space"]], [id, "Garden"]);
  assert.notEqual(e.runs[1].labels["herdr.tab"], e.runs[0].labels["herdr.tab"]);
  assert.deepEqual((await m.list()).map((x) => [x.space, x.kind]), [["Garden", "terminal"], ["Garden", "terminal"]]);
  // Its first session ends: the other one still says what it's called, and the window hears it from that one.
  await m.over();
  e.kills(e.terminals.get("t1"));
  await until(async () => (await m.list()).length === 1);
  assert.deepEqual([(await m.page()).spaces.map((s) => s.name), (await m.list())[0].space, spaceAsked(e.terminals.get("t2").labels)?.name], [["Garden"], "Garden", "Garden"]);
  // One without a name is called after its folder. Another workspace's isn't there, and none of a session that no phone started.
  assert.equal((await m.does("space")).r.is, "in");
  e.add({ cwd: w.at(), labels: { "herdr.space": "sp-by-hand" } });
  assert.deepEqual((await m.page()).spaces.map((s) => s.name), ["acme", "Garden"]);
  assert.deepEqual((await m.page({ ws: "shop" })).spaces, []);
  // Moved by hand to Shop, and nobody made it here yet.
  w.window({ "workspaces.assigned": { [id]: "shop" } });
  assert.deepEqual((await m.page()).spaces.map((s) => s.name), ["acme"]);
  // The window has it, with a name of its own: a terminal into it asks for none.
  w.spaces([{ id, name: "Mine", tabs: [] }], { [id]: "acme" });
  await until(async () => (await m.page()).spaces.some((s) => s.name === "Mine"));
  assert.equal((await m.does("terminal", { in: id })).r.is, "in");
  assert.deepEqual([e.runs.at(-1).labels["herdr.space"], e.runs.at(-1).labels["ws.phone.space"]], [id, undefined]);
});

test("an agent of a phone goes into its folder's space as before, never into one that only a label names", async () => {
  const w = await world({ spaces: [], assigned: {} }), { m, e } = w;
  await m.does("space");
  await m.starts1(m.l, "agent claude");
  assert.notEqual(e.runs[1].labels["herdr.space"], e.runs[0].labels["herdr.space"]);
  w.spaces([SPACE], { "s-acme": "acme" });
  await until(() => m.reads.engine.spaces.length);
  await m.starts1(m.l, "agent claude");
  assert.equal(e.runs[2].labels["herdr.space"], "s-acme");
});

test("switched off between the list and the start, the folder renamed, and the engine away: nothing runs", async () => {
  const w = await world(), { m, e } = w, all = [];
  for (const kind of ["terminal", "space", "terminal", "space", "terminal", "space"]) all.push(await m.wants(kind));
  w.off("acme");
  assert.deepEqual([await m.send(all[0]), await m.send(all[1]), await m.ask(m.l, "make_starts")], [{ error: "not_there" }, { error: "not_there" }, { error: "not_there" }]);
  w.off();
  fs.renameSync(w.at(), `${w.at()}-away`);
  assert.deepEqual([await m.send(all[2]), await m.send(all[3])], [{ is: "no", why: "place" }, { is: "no", why: "place" }]);
  fs.renameSync(`${w.at()}-away`, w.at());
  await e.close();
  await until(() => m.reads.engine.state !== "running");
  assert.deepEqual([await m.send(all[4]), await m.send(all[5]), e.runs.length], [{ is: "no", why: "engine" }, { is: "no", why: "engine" }, 0]);
});

test("a shell whose own files end it is a no, and nothing of it stays", async () => {
  const w = await world(), { m, e } = w, plays = e.plays;
  e.plays = (t, p) => { plays(t, p); setTimeout(() => e.kills(t), 50); };
  const { n } = await m.does("terminal");
  await until(async () => (await m.did(n)).is === "no");
  assert.deepEqual([(await m.did(n)).why, e.terminals.size], ["ended", 0]);
});

test("in the Scratch workspace neither starts, though its folder and its space are there", async () => {
  const shop = (w, more) => fs.writeFileSync(`${w.h}/.herdr/workspaces/shop/workspace.jsonc`, JSON.stringify({ name: "Shop", root: w.at("shop"), ...more }));
  const w = await world({ spaces: [SPACE, { id: "s-shop", name: "Shop", tabs: [] }], assigned: { "s-acme": "acme", "s-shop": "shop" }, before: shop }), { m, e } = w;
  const starts = async () => { const all = []; for (const a of asks) all.push(await m.send(a)); return all.map((r) => r.why ?? r.is); };
  let asks = [await m.wants("terminal", { ws: "shop" }), await m.wants("space", { ws: "shop" })];
  assert.deepEqual([await starts(), e.runs.length], [["in", "in"], 2], "as any other workspace");
  asks = [await m.wants("terminal", { ws: "shop", in: "s-shop" }), await m.wants("space", { ws: "shop" })];
  shop(w, { scratch: true });
  assert.deepEqual([await starts(), e.runs.length], [["place", "place"], 2]);
});

test("the labels: a name is cleaned again, one that was seen to is asked no more, and beside no whole label of a start it's none", () => {
  const act = "0123456789abcdef", labels = { "herdr.space": "sp1", "ws.phone": `acme/${ANN.id}/${act}`, "ws.phone.name": "Terminal", "ws.phone.space": " two\nlines\u202e " };
  assert.deepEqual(spaceAsked(labels), { space: "sp1", act, name: "two lines" });
  assert.equal([...spaceAsked({ ...labels, "ws.phone.space": "\u{1f642}".repeat(200) }).name].length, 80);
  assert.ok(spaceAsked({ ...labels, "ws.phone.space.in": "0000000000000000" }));
  for (const no of [{ "ws.phone.space.in": act }, { "ws.phone.space": undefined }, { "ws.phone.space": "\u200b" }, { "ws.phone": "acme/x/1" }, { "herdr.space": "" }]) assert.equal(spaceAsked({ ...labels, ...no }), null, JSON.stringify(no));
  for (const none of [null, undefined, {}]) assert.deepEqual([spaceAsked(none), isShell(none)], [null, false]);
  assert.deepEqual([isShell({ "ws.phone.is": "shell" }), isShell({ "ws.phone.is": "helper" })], [true, false]);
});

test("what else is known of an agent stands in its record, and never in a plain terminal's", async () => {
  const w = await world(), { e, m } = w, l = m.l, cwd = w.at();
  const labels = { "ws.drawer": "acme" }, agent = e.add({ cwd, argv: ["claude"], labels }), shell = e.add({ cwd, labels });
  shell.foreground = { ...shell.foreground, name: "zsh" };
  e.tell("foreground", shell.address, shell.foreground);
  e.says(agent, "working");
  const asked = [], list = async () => (await m.ask(l, "sessions")).list, of = async (t) => (await list()).find((r) => r.id === t.address);
  await until(async () => (await of(agent))?.kind === "agent" && (await of(shell))?.kind === "terminal");
  assert.ok(!("model" in await of(agent)));
  m.reads.sessions.more = (t) => { asked.push(t.id); return { model: "Opus 5.6" }; };
  e.says(agent, "idle");
  await until(async () => (await of(agent)).model === "Opus 5.6");
  assert.ok(asked.includes(shell.address)); // it was there to be given, and the record left it out
  assert.ok(!("model" in await of(shell)));
});
});

// Behind all others, as nothing else may ask for a folder meanwhile.
test("spaces on a share that doesn't answer: no more of their folders are asked for at once than homes.js lets hang", async () => {
  const h = fs.mkdtempSync("/tmp/keys-"), own = fs.promises.realpath, homes = new Homes(h), out = [];
  ends.push(() => { fs.promises.realpath = own; fs.rmSync(h, { recursive: true, force: true }); });
  fs.promises.realpath = (p, ...a) => { if (!String(p).startsWith("/Volumes/share")) return own.call(fs.promises, p, ...a); out.push(p); return new Promise(() => {}); };
  const spaces = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, at: `/Volumes/share/${i}` }));
  const its = Object.assign(Object.create(Making.prototype), { reads: { homes, sessions: { spacesOf: () => spaces } }, starts: { folders: async () => ({ places: [{ key: "k", at: h }] }) } });
  assert.equal((await its.keys({ id: "acme" }, { root: { place: "k" }, projects: [] })).size, 0);
  assert.equal(out.length, 2);
});
