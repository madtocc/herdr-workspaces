// Where a session stands that a phone started, and that it says when it waits: by the worker's own reading (phone/reads.js), over a
// made-up engine and a made-up home. Acme and Blog have the same repo; Attic is switched off for phones.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { Book } from "../mods/ws-switcher/phone/book.js";
import { record } from "../mods/ws-switcher/phone/sessions.js";
import { labelsOf, startOf } from "../mods/ws-switcher/phonestartfacts.js";
import { liveDir } from "../mods/ws-switcher/windowfacts.js";

const SCREENS = path.join(import.meta.dirname, "phone-start-screens"), screen = (n) => fs.readFileSync(`${SCREENS}/${n}.txt`, "utf8");
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(20)) { const v = await f(); if (v) return v; } return false; };
const PHONE = "p0123456789", act = (n) => n.toString(16).padStart(16, "0");
const chosen = (ws, space, name = "reviewer", n = 1) => labelsOf({ ws, phone: PHONE, act: act(n), name, space, tab: `tb-${space}` });

const open = [];
after(async () => { for (const w of open) await w.end(); });

// One made-up Mac. assigned, spaces: what the window wrote and has. window: whether it's open now.
async function mac({ assigned = {}, spaces = [], off = ["attic"], window = false, never = false } = {}) {
  const D = fs.realpathSync(fs.mkdtempSync("/tmp/phone-places.")), home = `${D}/home`, app = `${home}/.config/herdr-app`, phone = `${home}/.herdr/phone`, sock = `${D}/e.sock`;
  const W = { home, D, web: `${home}/code/web`, attic: `${home}/code/attic`, terminals: new Map(), spaces, screens: new Map(), asked: [], log: [] };
  for (const f of [W.web, W.attic, `${home}/code/acme`, `${home}/code/blog`]) fs.mkdirSync(f, { recursive: true });
  const ws = (id, name, root, folders) => put(`${home}/.herdr/workspaces/${id}/workspace.jsonc`, JSON.stringify({ name, root, folders }));
  // By folder alone the shared repo is Acme's: it comes first.
  ws("acme", "Acme", "~/code/acme", [W.web]); ws("blog", "Blog", "~/code/blog", [W.web]); ws("attic", "Attic", "~/code/attic", []);
  put(`${home}/.herdr/settings.jsonc`, '{ "experimental": { "phone": true } }');
  W.off = (...ids) => put(`${phone}/options.json`, JSON.stringify({ v: 1, awake: false, off: ids }));
  W.off(...off);
  W.assign = (map) => put(`${app}/shared.json`, JSON.stringify({ "workspaces.assigned": map }));
  W.window = () => put(`${liveDir(home)}/main-1.json`, JSON.stringify({ key: "main-1", home: app, ws: "acme", at: Date.now(), since: 1, main: true }));
  if (never) fs.mkdirSync(app, { recursive: true }); else W.assign(assigned);
  if (window) W.window();
  const conns = new Set(), subs = new Set(), say = (s, m) => s.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  W.event = (type, terminal, data) => { for (const s of subs) say(s, { method: "event", params: { type, terminal, data } }); };
  W.start = (address, { labels, cwd = W.web, program = "claude", argv = ["/bin/zsh", "-lic", '"$@"', "/bin/zsh", "herdr-ws-agent", "--instructions", "x.md", "claude"], ...more } = {}) => {
    const t = { address, argv, cwd, created_ms: Date.now(), state: "live", labels: labels ?? {}, name: null, title: "", parent: null, turn: 0, status: null, status_ms: null, records: {}, pid: 41, foreground: { name: program, argv: [program], cwd, pid: 42 }, ...more };
    W.terminals.set(address, t); W.event("created", address, t); return t;
  };
  W.report = (id, status, records = {}) => { const t = W.terminals.get(id); Object.assign(t, { status, records, ...(status ? { status_ms: Date.now() } : {}) }); W.event("status", id, { status, records, status_ms: t.status_ms }); };
  const server = net.createServer((s) => {
    conns.add(s); s.on("error", () => {}); s.on("close", () => { conns.delete(s); subs.delete(s); });
    let b = "";
    s.on("data", (d) => {
      b += d;
      for (let i; (i = b.indexOf("\n")) >= 0;) {
        const m = JSON.parse(b.slice(0, i)), all = [...W.terminals.values()]; b = b.slice(i + 1);
        W.asked.push(m.method === "terminal.read" ? `read ${m.params.terminal}` : m.method);
        if (m.method === "events.subscribe") subs.add(s);
        say(s, { id: m.id, result: { hello: { generation: 1, version: "0" }, "events.subscribe": { terminals: all }, "terminal.list": { terminals: all.filter((t) => t.state === "live") }, "terminal.read": { text: W.screens.get(m.params.terminal) ?? "" }, "doc.get": { value: { spaces: W.spaces } } }[m.method] });
      }
    });
  });
  await new Promise((r) => server.listen(sock, r));
  const reads = W.reads = new Reads({ home, appHome: app, options: () => new Book(phone).options(), socket: () => sock, node: process.execPath, bin: `${D}/none`, log: (...a) => W.log.push(a.join(" ")), linger: 50 });
  const tick = setInterval(() => reads.look(), 250), ends = [];
  let id = 0;
  W.begin = () => {
    const out = [], line = { over: false, waiting: 0, onEnd: (f) => ends.push(f), put: (x) => { out.push(JSON.parse(x.subarray(5))); return true; }, say: (o) => { out.push(o); return true; } };
    reads.come(line);
    W.call = async (call, args = {}) => { const n = ++id; reads.gate.run({ id: PHONE }, { call, id: n, ...args }, line); const r = await until(() => out.find((m) => m.re === n), 20000); return r.ok ?? r; };
  };
  W.of = async (w) => ((await W.call("sessions", { ws: w })).list ?? []).map((s) => s.id);
  W.one = async (w, t) => ((await W.call("sessions", { ws: w })).list ?? []).find((s) => s.id === t);
  W.everywhere = async () => ({ acme: await W.of("acme"), blog: await W.of("blog") });
  W.end = async () => { clearInterval(tick); for (const f of ends.splice(0)) f(); reads.stop(); for (const s of conns) s.destroy(); await new Promise((r) => server.close(r)); await wait(100); fs.rmSync(D, { recursive: true, force: true }); };
  open.push(W);
  W.begin();
  return W;
}

test("the labels: made and read in one place, and what isn't exactly so is none", () => {
  const l = chosen("blog", "sp1");
  assert.deepEqual(l, { "herdr.space": "sp1", "herdr.tab": "tb-sp1", "herdr.seen": "0", "ws.phone": `blog/${PHONE}/${act(1)}`, "ws.phone.name": "reviewer" });
  assert.deepEqual(startOf(l), { ws: "blog", phone: PHONE, act: act(1), name: "reviewer" });
  for (const who of [`blog/${PHONE}`, `../blog/${PHONE}/${act(1)}`, `../${PHONE}/${act(1)}`, `/${PHONE}/${act(1)}`, `blog/p1/${act(1)}`, `blog/${PHONE}/${act(1)}/x`, `blog/${PHONE}/${act(1)}\n`, `bl\nog/${PHONE}/${act(1)}`, "", null, 5]) assert.equal(startOf({ ...l, "ws.phone": who }), null, String(who));
  for (const name of ["", " ", "a\nb", "x".repeat(297), undefined]) assert.equal(startOf({ ...l, "ws.phone.name": name }), null);
  for (const no of [undefined, null, {}]) assert.equal(startOf(no), null);
  assert.throws(() => labelsOf({ ws: "a/b", phone: PHONE, act: act(1), name: "x", space: "s", tab: "t" }));
  assert.throws(() => labelsOf({ ws: "a", phone: PHONE, act: act(1), name: "x", tab: "t" }));
});

test("the window closed, and never opened: the workspace that was chosen, not the first by folder", async () => {
  for (const never of [false, true]) {
    const W = await mac({ never });
    W.start("t1", { labels: chosen("blog", "new1") });
    W.start("t2", { labels: chosen("acme", "new2") });
    W.start("t3", { parent: "t1", program: "codex" });
    assert.ok(await until(async () => (await W.of("blog")).length === 2), W.log.join("\n"));
    assert.deepEqual(await W.everywhere(), { acme: ["t2"], blog: ["t1", "t3"] });
  }
});

test("opened later: held back for nobody, then where the window put it", async () => {
  const W = await mac();
  W.start("t1", { labels: chosen("blog", "new1") });
  assert.ok(await until(async () => (await W.of("blog")).length === 1));
  W.window(); W.spaces = [{ id: "new1", name: "", folder: W.web, tabs: [{ id: "tb-new1", name: "" }] }]; W.event("doc", null, { name: "herdr-app" });
  await wait(400);
  assert.deepEqual(await W.everywhere(), { acme: [], blog: ["t1"] }, "while the window hasn't said whose it is");
  W.start("t2", { labels: { "herdr.space": "new1" } }); await wait(300);
  assert.deepEqual(await W.everywhere(), { acme: [], blog: ["t1"] }, "the label places its own session, not the space");
  W.assign({ new1: "blog" });
  assert.ok(await until(async () => (await W.of("blog")).length === 2));
  W.assign({ new1: "acme" });
  assert.ok(await until(async () => (await W.of("acme")).length === 2), "moved by hand");
  assert.deepEqual(await W.of("blog"), []);
});

test("the window knows the space and nobody assigned it: the choice counts for more than the folder", async () => {
  const W = await mac({ spaces: [{ id: "new1", name: "", folder: "/", tabs: [] }] });
  W.start("t1", { labels: chosen("blog", "new1") });
  assert.ok(await until(async () => (await W.of("blog")).length === 1));
  assert.deepEqual(await W.of("acme"), []);
});

test("an assignment wins: another workspace's, kept out of all, one that's off, also once the space is gone", async () => {
  const s = (id) => ({ id, name: id, folder: "/", tabs: [] }), W = await mac({ assigned: { a: "acme", none: false, off: "attic" }, spaces: ["a", "none", "off"].map(s) });
  ["a", "none", "off"].forEach((id, i) => W.start(`t${i + 1}`, { labels: chosen("blog", id, "x", i + 1) }));
  assert.ok(await until(async () => (await W.of("acme")).length === 1));
  await wait(300);
  assert.deepEqual(await W.everywhere(), { acme: ["t1"], blog: [] });
  W.spaces = [s("a")]; W.event("doc", null, { name: "herdr-app" }); W.assign({ a: "acme" });
  await wait(700);
  assert.deepEqual(await W.everywhere(), { acme: ["t1"], blog: [] });
});

test("switched off after the start, and labels that name one that's off or isn't there", async () => {
  const W = await mac({ assigned: { b: "blog" }, spaces: [{ id: "b", name: "b", folder: "/", tabs: [] }] });
  W.start("t1", { labels: chosen("blog", "new1") });
  assert.ok(await until(async () => (await W.of("blog")).length === 1));
  W.start("t2", { labels: chosen("attic", "new2") });
  W.start("t3", { labels: chosen("attic", "b") }); // in Blog's space: where two differ and one is off, it's off
  W.start("t4", { labels: chosen("nowhere", "new3") });
  W.start("t5", { labels: { ...chosen("blog", "new4"), "ws.phone": "blog" } });
  await wait(500);
  assert.deepEqual(await W.everywhere(), { acme: [], blog: ["t1"] });
  W.off("attic", "blog");
  const r = await W.call("sessions", { ws: "blog" });
  assert.equal(r.list, undefined); assert.deepEqual(await W.of("acme"), []);
});

test("which space a start goes to: this workspace's own in that folder, by its real path", async () => {
  const s = (id, folder, name = id) => ({ id, name, folder, tabs: [] }), W = await mac();
  fs.symlinkSync(W.web, `${W.D}/link`);
  W.spaces = [s("other", W.web), s("runs", W.web, "Automations"), s("far/s", W.web), s("free", W.web), s("moved", W.web), s("mine", `${W.D}/link`)];
  W.assign({ other: "acme", runs: "blog", "far/s": "blog", moved: "blog", mine: "blog" });
  W.start("t1", { labels: { "herdr.space": "moved" }, cwd: `${W.home}/code/blog` });
  W.event("doc", null, { name: "herdr-app" });
  await until(async () => (await W.of("blog")).length === 1);
  const { sessions } = W.reads;
  assert.equal(sessions.spaceFor({ id: "blog" }, W.web), "mine");
  assert.equal(sessions.spaceFor({ id: "blog" }, `${W.home}/code/blog`), "moved", "where its first terminal is now");
  assert.equal(sessions.spaceFor({ id: "acme" }, W.web), "other");
  assert.equal(sessions.spaceFor({ id: "acme" }, `${W.home}/code/acme`), null);
  W.assign({ runs: "blog", "far/s": "blog" });
  assert.equal(sessions.spaceFor({ id: "blog" }, W.web), null, "never another one's, the runs' or another machine's");
  assert.equal(sessions.spaceFor({ id: "acme" }, W.web), null, "nor one that nobody assigned, though by its folder it's Acme's");
});

const example = { kind: "agent", app: "claude", name: "reviewer", state: "idle", ask: null, line: null, parent: null, tab: null, panel: false, pinned: false, turn: 0, seen: 0, program: "claude", conv: null, begins: true };
const same = (r, want) => { for (const [k, v] of Object.entries(want)) assert.deepEqual(r[k], v, k); };

test("its record from the first moment, until it reports something of its own or its agent is gone", async () => {
  const W = await mac();
  W.start("t1", { labels: chosen("blog", "new1"), program: "zsh" });
  const r = await until(() => W.one("blog", "t1"));
  same(r, { ...example, program: "zsh" });
  W.report("t1", { state: "working", app: "claude-code", kind: null, msg: "" });
  const up = await until(async () => { const x = await W.one("blog", "t1"); return x.state === "works" && x; });
  assert.equal("begins" in up, false); assert.equal(up.name, "reviewer"); assert.equal(up.app, "claude-code");
  Object.assign(W.terminals.get("t1"), { status: null }); W.event("status", "t1", { status: null, records: {}, status_ms: Date.now() });
  assert.ok(await until(async () => (await W.one("blog", "t1")).kind === "terminal"), "it exited and its shell stayed");
  // One that never came: an agent for as long as a shell may take, then a terminal.
  const t = { ...W.reads.engine.terminals.get("t1"), at: null, coder: null, made: 1000 };
  assert.equal(record(t, { now: 2000 }).kind, "agent"); assert.equal(record(t, { now: 60000 }).kind, "terminal");
});

test("each agent that asks to trust its folder: in sessions and in Needs you, also one started on the Mac", async () => {
  const W = await mac({ assigned: { b: "blog" }, spaces: [{ id: "b", name: "b", folder: "/", tabs: [] }] }), blocked = (app, msg, kind = "permission") => ({ state: "blocked", app, kind, msg });
  const asks = (id) => until(async () => { const x = await W.one("blog", id); return x?.ask === "trust" && x; }, 9000);
  W.start("t1", { labels: chosen("blog", "n1") }); W.report("t1", blocked("claude-code", "trust this folder"));
  W.start("t2", { labels: { "herdr.space": "b" }, program: "agy" }); W.report("t2", blocked("antigravity", "Trust this folder?"));
  W.start("t3", { labels: { "herdr.space": "b" }, program: "codex" }); W.report("t3", null, { "startup/trust": { state: "blocked" } });
  W.start("t4", { labels: { "herdr.space": "b" }, program: "pi" }); W.screens.set("t4", screen("pi-trust-empty-home"));
  W.start("t5", { labels: { "herdr.space": "b" }, program: "pi" }); W.screens.set("t5", `${screen("pi-trust-empty-home")}\n${"it went on\n".repeat(4)}`);
  same(await asks("t1"), { ...example, app: "claude-code", state: "asks", ask: "trust" }); // its report has another word for Claude than its program
  for (const [id, app] of [["t2", "antigravity"], ["t3", "codex"], ["t4", "pi"]]) { const r = await asks(id); assert.ok(r, id); same(r, { kind: "agent", app, state: "asks", ask: "trust", line: null, begins: true }); }
  assert.equal((await W.one("blog", "t5")).kind, "terminal", "its words scrolled by");
  const needs = (await W.call("needs")).waits.filter((x) => x.kind === "agent"), t1 = needs.find((x) => x.id === "t1");
  assert.deepEqual(needs.map((x) => x.id).sort(), ["t1", "t2", "t3", "t4"]);
  assert.deepEqual(Object.keys(t1).sort(), ["ask", "how", "id", "key", "kind", "made", "since", "title", "was", "ws"]); same(t1, { ask: "trust", title: "reviewer", ws: "blog" });
  // Answered: each says so in its own way.
  W.report("t1", { state: "working", app: "claude-code", kind: null, msg: "" }); W.report("t3", null, {}); W.screens.set("t4", "pi is up");
  assert.ok(await until(async () => !(await W.call("needs")).waits.some((x) => ["t1", "t3", "t4"].includes(x.id)), 9000));
  // A question of its own later isn't one about trust.
  W.report("t1", blocked("claude-code", "Run: echo trust this folder"));
  const q = await until(async () => { const x = await W.one("blog", "t1"); return x.state === "asks" && x; });
  assert.equal(q.ask, "permission"); assert.equal((await W.call("needs")).waits.find((x) => x.id === "t1").ask, undefined);
});

test("what start.js saw of it, and Antigravity's moment", async () => {
  const W = await mac(), { engine } = W.reads, one = () => W.one("blog", "t1");
  W.start("t1", { labels: chosen("blog", "n1"), program: "pi" });
  await until(one);
  engine.begins("t1", "trust"); same(await one(), { state: "asks", ask: "trust", begins: true });
  engine.begins("t1", "asks"); same(await one(), { state: "asks", ask: null, begins: true });
  engine.begins("t1", "begins"); same(await one(), { state: "idle", ask: null, begins: true });
  engine.begins("t1", "trust"); W.report("t1", { state: "idle", app: "pi", kind: null, msg: "" });
  assert.ok(await until(async () => (await one()).state === "idle")); assert.equal((await one()).begins, undefined); assert.equal(engine.begun.size, 0, "forgotten");
  engine.begins("t1", "trust"); assert.equal((await one()).state, "idle", "it has said something itself");
  W.start("t2", { labels: chosen("blog", "n2", "Antigravity", 2), program: "agy" });
  W.report("t2", { state: "blocked", app: "antigravity", kind: "auth", msg: "Sign in required" });
  await wait(200); same(await W.one("blog", "t2"), { kind: "agent", state: "idle", ask: null, line: null, begins: true });
  assert.ok(await until(async () => (await W.one("blog", "t2")).ask === "auth", 4000), "it stood");
});

test("the look at the screens: only workspaces that are on, five at most, each 3 seconds, none for longer than 10 minutes", async () => {
  const W = await mac({ assigned: { b: "blog", x: "attic" }, spaces: ["b", "x"].map((id) => ({ id, name: id, folder: "/", tabs: [] })) }), old = Date.now() - 60000;
  for (let i = 1; i <= 7; i++) W.start(`t${i}`, { labels: { "herdr.space": "b" }, program: "pi", created_ms: old + i });
  W.start("t8", { labels: { "herdr.space": "x" }, program: "pi", created_ms: old + 90 });
  W.start("t9", { labels: { "herdr.space": "b" }, program: "vim", created_ms: old + 91 });
  await until(async () => (await W.of("blog")).length === 8);
  const read = async (now) => { W.asked.length = 0; await looks(now); return W.asked.filter((x) => x.startsWith("read")).map((x) => x.slice(5)).sort(); };
  // Only this test's looks count, by its own clock: the desk's are stopped, and what they still ask is answered before (in turn).
  const { sessions, engine } = W.reads, { looked } = sessions, looks = sessions.looks.bind(sessions), t0 = Date.now() + 1e6;
  sessions.looks = () => {}; await engine.screen("t1"); looked.clear();
  assert.deepEqual(await read(t0), ["t3", "t4", "t5", "t6", "t7"]);
  assert.deepEqual(await read(t0 + 2000), []);
  assert.equal((await read(t0 + 3000)).length, 5);
  assert.deepEqual(await read(t0 + 600001), ["t1", "t2"], "the newest have had their time");
});
