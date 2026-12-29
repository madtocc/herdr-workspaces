// A file that a list or a start goes by, and that doesn't answer within two seconds (it's still in iCloud, the Mac stands still): it's never taken for
// one that isn't there. The page of each start says `reading`, and the start `busy`; none of them shows a shorter list or another preset without a word.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as Spec from "./phone-spec-start-world.mjs";
import * as Card from "./phone-card-start-world.mjs";
import * as Making from "./phone-making-world.mjs";
import * as Handing from "./phone-handing-world.mjs";
import { built } from "./phone-card-build-world.mjs";
import { maker } from "./phone-makes-child.mjs";
import { PRESET, StandIn, home, until } from "./phone-start-world.mjs";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ends = [], put = Spec.put;
after(async () => { for (const f of ends.reverse()) await f(); });
const kept = (w) => { ends.push(() => w.stop()); return w; };
// What fn says while that file hangs: whoever asks for its text waits for good. Those of the Mac's part that read it at once, and hold all of it for as
// long, aren't meant here.
// Then it answers: all that waited hears of it, and the next look is a new one.
const hung = new Map();
for (const what of ["readFile", "readdir", "stat"]) { const own = fs.promises[what]; fs.promises[what] = (at, ...how) => { const h = hung.get(at), go = () => own.call(fs.promises, at, ...how); if (!h?.of.includes(what)) return go(); const r = h.gate.then(go); h.all.push(r); return r; }; }
async function hangs(file, fn, of = ["readFile", "readdir"]) {
  const h = { of, all: [] };
  h.gate = new Promise((r) => { h.free = r; });
  hung.set(file, h);
  try { return await fn(); } finally { hung.delete(file); h.free(); await Promise.allSettled(h.all); await new Promise((r) => setImmediate(r)); }
}
const no = (r) => [r.is, r.why], BUSY = ["no", "busy"];
const own = (h) => `${h}/.herdr/workspaces/acme/agents/reviewer.md`, settings = (h) => `${h}/.herdr/settings.jsonc`, trees = (h) => `${h}/.config/herdr-app/settings.json`;

// Two at once, each with one file that hangs: while both do, nothing else is looked at (phone/disk.js), and each only waits for `reading` or `busy` then.
describe("a file that doesn't answer in time", { concurrency: 2, skip: process.platform === "win32" }, () => {
  test("Start an agent: the page says reading and is told to ask again; the start says busy, and it's all there after", async () => {
    const w = kept(await Making.world()), { m, h } = w, ask = (line) => m.ask(line, "starts"), who = (r) => r.who.map((x) => x.who);
    const page = await until(async () => { const r = await ask(m.l); return r.state === "ready" && r; }), a = await m.asks(m.l, "own reviewer");
    for (const file of [own(h), own(h).replace(/\/[^/]+$/, ""), `${h}/.herdr/agent-menu.json`, `${h}/.herdr/cache/models-claude.json`, `${h}/.codex/config.toml`]) {
      const line = m.line(), r = await hangs(file, () => ask(line));
      assert.deepEqual([r.state, r.who, r.place], ["reading", [], null], file);
      await until(() => line.said.some((o) => o.event === "changed" && o.what === "files" && o.ws === "acme"));
      assert.deepEqual(await ask(line), page, file);
    }
    assert.deepEqual(no(await hangs(own(h), () => m.ask(m.l, "start", a))), BUSY);
    assert.equal(w.e.runs.length, 0);
    // One that can't be read, or is gone, is left out, as before.
    fs.rmSync(own(h)); fs.mkdirSync(own(h));
    const left = await ask(m.l);
    assert.deepEqual([left.state, who(left)], ["ready", who(page).filter((x) => x !== "own reviewer")]);
    fs.rmdirSync(own(h));
    assert.deepEqual(await ask(m.l), left);
  });

  test("a window that never opened: the programs it kept", async () => {
    const w = kept(await Making.world()), { m, h } = w, file = `${h}/.config/herdr-app/programs.json`;
    put(file, { programs: { claude: { name: "Claude Code", run: ["claude"] } } });
    w.window({ "new-menu.agents": undefined });
    assert.equal((await hangs(file, () => m.ask(m.l, "starts"))).state, "reading");
    const r = await m.ask(m.l, "starts");
    assert.deepEqual([r.state, r.who.some((x) => x.who === "agent claude")], ["ready", true]);
  });

  test("Start a spec: never Herdr's own preset for the person's, another agent than is set, or worktrees in another folder", async () => {
    const w = kept(await Spec.world({ before: (w) => put(w.preset, Spec.PRESET) }));
    await w.begin();
    const page = await w.page(), a = await w.asks("A kitchen list");
    assert.deepEqual([page.state, page.who.text], ["ready", "Shapes a feature."]);
    for (const file of [w.preset, settings(w.h), trees(w.h)]) assert.equal((await hangs(file, () => w.m.ask(w.l, "spec_starts"))).state, "reading", file);
    assert.equal((await w.page()).n, page.n);
    assert.deepEqual(no(await hangs(w.preset, () => w.send(a))), BUSY);
    assert.deepEqual([w.e.runs.length, w.left().trees], [0, []]);
    fs.rmSync(w.preset);
    assert.notEqual((await w.page()).who.text, "Shapes a feature.", "one that's gone: Herdr's own, as before");
  });

  test("a new space, and handing on: their pages say reading, their starts busy", async () => {
    const w = kept(await Making.world()), a = await w.m.wants("space", { who: "own reviewer", given: "Garden" });
    assert.equal((await hangs(own(w.h), () => w.m.ask(w.m.l, "make_starts"))).state, "reading");
    assert.deepEqual(no(await hangs(own(w.h), () => w.m.send(a))), BUSY);
    assert.equal((await w.m.page()).state, "ready");
    assert.equal(w.e.runs.length, 0);
    const v = kept(await Handing.world()), c = v.conv(`claude:${Handing.id(1)}`), of = v.of(await v.session(c), c), page = await v.page(of), text = v.text("hand", page, { who: "own reviewer" });
    assert.equal((await hangs(v.preset, () => v.asks(of))).state, "reading");
    assert.deepEqual(no(await hangs(v.preset, () => v.send(text))), BUSY);
    // The folders that a second opinion may not write in: those of the accounts are among them.
    assert.equal((await hangs(`${v.h}/.herdr/accounts`, () => v.asks(of))).state, "reading");
    assert.deepEqual([(await v.page(of)).n, v.e.runs.length], [page.n, 0]);
  });

  test("going on with a conversation: its preset isn't taken for one that's gone", async () => {
    const w = kept(await Handing.world()), n = Handing.id(1), c = w.conv(`claude:${n}`), ask = () => w.m.ask(w.l, "goes_on", { conv: c });
    put(`${w.h}/.herdr/resume/started`, `${n}\t'herdr-ws-agent' '--instructions' '${w.preset}' 'claude'\n`);
    const r = await until(async () => { const r = await ask(); return r.why !== "reading" && r; });
    assert.deepEqual([r.can, r.who, r.name], [true, "preset", "reviewer"]);
    assert.deepEqual(await hangs(w.preset, ask), { can: false, why: "reading" });
    assert.deepEqual(await ask(), r);
  });

  test("a start on a card, and the build of a spec's slices", async () => {
    const w = kept(await Card.world({ times: { answer: 20000 } }));
    await w.begin();
    const page = await w.page(), a = await w.asks(), ask = () => w.m.ask(w.l, "card_starts", { card: "ACM-14" });
    for (const file of [own(w.h), trees(w.h)]) assert.equal((await hangs(file, ask)).state, "reading", file);
    assert.deepEqual(no(await hangs(own(w.h), () => w.send(a))), BUSY);
    await until(() => w.who() === null); // its lock is given back behind the answer
    assert.deepEqual([(await w.page()).n, w.e.runs.length], [page.n, 0]);
    const v = kept(await built({ slices: [["S1", "app"]], times: { answer: 20000 } }));
    if (!v.m) await v.begin();
    v.rows();
    const build = await v.build();
    assert.equal(build.pick?.who, "own reviewer", JSON.stringify(build).slice(0, 300));
    assert.equal((await hangs(settings(v.h), () => v.m.ask(v.l, "card_starts", { card: "ACM-9" }))).state, "reading");
    assert.equal((await v.build()).n, build.n);
  });

  test("a card's own worktree that doesn't answer isn't one that's gone: no new one is offered for it", async () => {
    const w = kept(await Card.world({ times: { answer: 20000 } })), git = (...a) => execFileSync("git", ["-C", w.app, ...a], { stdio: "ignore" });
    git("worktree", "add", "-q", "-b", "task/acm-14-x", w.tree); w.card({ worktree: w.tree, branch: "task/acm-14-x" });
    await w.begin();
    const page = await w.page(), ask = () => w.m.ask(w.l, "card_starts", { card: "ACM-14" });
    assert.equal(page.way, "own");
    for (let i = 0; i < 2; i++) assert.equal((await hangs(w.tree, async () => { await ask(); return ask(); }, ["stat"])).state, "reading");
    assert.equal((await w.page()).n, page.n);
  });

  test("Scratch's page says reading too", async () => {
    const w = kept(await Making.world({ before: ({ h }) => { put(`${h}/.herdr/workspaces/scratch/workspace.jsonc`, { name: "Scratch", root: "~/.herdr/scratch", scratch: true }); fs.mkdirSync(`${h}/.herdr/scratch`, { recursive: true }); put(`${h}/.config/herdr-core/templates/late.md`, PRESET); } }));
    const ask = () => w.m.ask(w.m.l, "make_starts", { ws: "scratch" }), page = await until(async () => { const r = await ask(); return r.state === "ready" && r; }), r = await hangs(`${w.h}/.config/herdr-core/templates/late.md`, ask);
    assert.deepEqual([r.state, r.who, r.place, r.places], ["reading", [], null, page.places]);
    assert.deepEqual(await ask(), page);
  });

  test("who a card is given to: a preset that doesn't answer isn't one that a card can't have", async () => {
    const h = home(), e = await new StandIn(`${h}/e.sock`).open(), file = `${h}/.herdr/workspaces/acme/tasks/ACM-1.md`, text = "---\nid: ACM-1\ntitle: Bills\nstatus: todo\n---\nBills.\n";
    put(own(h), PRESET); put(file, text);
    const m = maker(h);
    ends.push(async () => { await m.stop(); await e.close(); fs.rmSync(h, { recursive: true, force: true }); });
    const c = await until(async () => { const c = await m.asks1("card", { card: "ACM-1" }); return c.state === "here" && c; });
    const set = () => m.asks1("card_set", { card: "ACM-1", from: { title: c.title, col: c.col, priority: c.priority, folder: c.folder, runs: c.runs, text: c.text }, set: { runs: "reviewer" } });
    assert.deepEqual([await hangs(own(h), set), fs.readFileSync(file, "utf8")], [{ error: "busy" }, text]);
    assert.equal((await set()).is, "in");
  });
});

// With real pipes that nobody writes into: opening one holds a thread of node's for files. In a test there are four, and the Mac's part lets two hang; as
// `serve` starts it there are 16, and it's six (phone/disk.js), which the last test has another program look at.
const MANY = Number(process.env.UV_THREADPOOL_SIZE) >= 16;
describe("a file that never answers", { skip: process.platform === "win32" }, () => {
  const pipes = new Set(), late = (x, ws) => `${x.h}/.herdr/workspaces/${ws}/agents/late.md`;
  const pipe = (file) => { fs.mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true }); execFileSync("mkfifo", [file]); pipes.add(file); };
  // It answers: whoever waits in it is let go, and from now on it's a plain file. At once, as there may be no thread left.
  const free = (file) => { const h = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NONBLOCK); put(`${file}.new`, PRESET); fs.renameSync(`${file}.new`, file); fs.writeSync(h, PRESET); fs.closeSync(h); pipes.delete(file); };
  after(() => { for (const f of [...pipes]) free(f); });
  const inTime = (p, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(no, 6000, new Error(`nothing in 6 s: ${what}`)); })]).finally(() => clearTimeout(t)); };
  const starts = (x, ws = "acme", line = x.m.l) => inTime(x.m.ask(line, "starts", { ws }), `starts in ${ws}`), ready = (x, ws) => until(async () => { const r = await starts(x, ws); return r.state === "ready" && r; });
  const others = async (x) => { await inTime(fs.promises.stat(x.h), "a look at the disk"); assert.equal((await inTime(x.m.ask(x.m.l, "brief", { ws: "shop" }), "a brief"))?.error, undefined); };
  const answers = async (x, ws) => { free(late(x, ws)); const t = Date.now(), r = await ready(x, ws); assert.ok(r.who.some((p) => p.who === "own late") && Date.now() - t < 3000, `${ws} after ${Date.now() - t} ms`); };

  test("it holds one thread however often it's asked for, two of them two, and all else is answered", { skip: MANY }, async () => {
    const w = kept(await Making.world()), v = kept(await Making.world()), had = await ready(v), a = await v.m.asks(v.m.l, "own reviewer");
    pipe(late(w, "acme"));
    for (let i = 1, t = Date.now(); i <= 5; i++) {
      assert.deepEqual([(await starts(w)).state, `ask ${i}`], ["reading", `ask ${i}`]);
      if (i === 1) t = Date.now(); else assert.ok(Date.now() - t < 1500, "at once, once it's known to be late");
    }
    await others(w);
    assert.equal((await starts(w, "shop")).state, "ready");
    // Several at once, and a second one that hangs.
    pipe(late(w, "shop"));
    assert.deepEqual((await Promise.all(Array.from({ length: 5 }, () => starts(w, "shop", w.m.line())))).map((r) => r.state), Array(5).fill("reading"));
    await others(w);
    // No third one may hang, so nobody looks whether another file would: that page waits too, and nothing of it is taken for gone.
    const r = await starts(v);
    assert.deepEqual([r.state, r.places, no(await v.m.ask(v.m.l, "start", a)), v.e.runs.length], ["reading", had.places, BUSY, 0]);
    await answers(w, "acme");
    assert.deepEqual(await starts(v), had);
    await answers(w, "shop");
  });

  test("with the threads that `serve` gives: five that hang, and a workspace whose files are fine is told all the same", { skip: !MANY }, async () => {
    const [w, v, u] = [kept(await Making.world()), kept(await Making.world()), kept(await Making.world())], had = await ready(u), hang = [[w, "acme"], [w, "shop"], [v, "acme"], [v, "shop"], [u, "shop"]];
    for (const [x, ws] of hang) pipe(late(x, ws));
    for (let i = 0; i < 2; i++) assert.deepEqual((await Promise.all(hang.map(([x, ws]) => starts(x, ws)))).map((r) => r.state), Array(5).fill("reading"));
    await others(u);
    assert.deepEqual(await starts(u), had);
    for (const [x, ws] of hang) await answers(x, ws);
  });
  test("the same, as `serve` starts it", { skip: MANY }, async () => {
    const r = await new Promise((done) => execFile(process.execPath, ["--test-name-pattern", "with the threads that", fileURLToPath(import.meta.url)], { env: { ...process.env, UV_THREADPOOL_SIZE: "16", NODE_TEST_CONTEXT: undefined }, timeout: 90000, killSignal: "SIGKILL" }, (e, out) => done({ ok: !e, out: String(out) })));
    assert.ok(r.ok && /^(?:ℹ|#) pass 1$/m.test(r.out), r.out.slice(-3000));
  });
});
