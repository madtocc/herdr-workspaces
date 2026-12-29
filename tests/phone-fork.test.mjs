// A phone goes on beside a conversation (phone/handing.js, `do fork`): with the window's own command, in the folder the conversation runs in, from
// a session and from History; and going on with the conversation itself works beside it (phone/goeson.js).
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, BEN, until } from "./phone-start-world.mjs";
import { id, put, world } from "./phone-handing-world.mjs";
import { forkArgv } from "../mods/ws-history/menufacts.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
async function made(o) { const w = await world(o); ends.push(() => w.stop()); return w; }
const A = `claude:${id(1)}`, B = `claude:${id(2)}`, P = `pi:${id(4)}`, no = (why) => ({ is: "no", why }), said = ({ n: _n, ...r }) => r;
const claude = async (o) => { const w = await made(), c = w.conv(A), t = await w.session(c, o); return { w, c, t }; };
const words = (run) => run.argv.slice(4);
const noted = (w, conv, line) => put(`${w.h}/.herdr/resume/started`, `${conv.split(":")[1]}\t${line}\n`);

describe("a fork from a phone", { concurrency: 8 }, () => {

test("beside a session that goes on: the window's command, its space, no message, and nobody is asked who has it", async () => {
  const w = await made();
  await w.spaces({ sp1: ["acme", w.acme], sp2: ["acme", w.acme] });
  for (const c of [w.conv(A), w.conv(P)]) {
    const [agent, n] = c.split(":"), t = await w.session(c, { labels: { "herdr.space": "sp2" } }), p = await w.page(w.of(t, c));
    const { seen, sum, ...row } = p.fork;
    assert.deepEqual([row, seen.length, sum.length, seen !== p.hand.seen], [{ who: c, name: { claude: "Claude Code", pi: "Pi" }[agent], kind: "agent", app: agent, asks: { claude: "unknown", pi: "never" }[agent], sign: true, model: null, effort: null }, 64, 64, true]);
    assert.deepEqual(said(await w.send(w.text("fork", p), { sig: undefined })), no("signature"));
    const r = await w.fork(p), run = w.e.runs.at(-1);
    assert.equal(r.is, "in", agent);
    assert.deepEqual(words(run), forkArgv({ kind: agent, session: n, file: w.fileOf(c) }));
    assert.deepEqual(words(run), agent === "claude" ? ["herdr-ws-agent", "claude", "--resume", n, "--fork-session"] : ["herdr-ws-agent", "pi", "--fork", w.fileOf(c)]);
    assert.deepEqual([run.labels["herdr.space"], run.cwd, run.no_parent], ["sp2", w.acme, true]);
  }
  await w.over();
  assert.deepEqual([w.m.went, w.m.tasks()], [[], []]);
  assert.deepEqual(w.m.file().trim().split("\n").map(JSON.parse).filter((x) => x.look).map((x) => x.look), [{ what: "fork", on: "Claude Code", how: "acme" }, { what: "fork", on: "Pi", how: "acme" }]);
});

test("as the launcher noted it: its preset, its account and its model, without the words that pick a conversation", async () => {
  const { w, c, t } = await claude();
  noted(w, c, `'herdr-ws-agent' '--account' 'work' '--instructions' '${w.preset}' 'claude' '--model' 'opus' '--resume' '${id(7)}' '--fork-session' '--effort' 'high'`);
  const p = await w.page(w.of(t, c)), { name, kind, model, effort } = p.fork;
  assert.deepEqual([name, kind, model, effort], ["reviewer", "preset", "opus", "high"]);
  const r = await w.fork(p), copy = `${w.m.dir}/tasks/${ANN.id}-${r.n}.preset`;
  assert.equal(r.is, "in");
  assert.deepEqual(words(w.e.runs.at(-1)), ["herdr-ws-agent", "--checked", copy, "--account", "work", "--instructions", w.preset, "claude", "--model", "opus", "--effort", "high", "--resume", id(1), "--fork-session"]);
  fs.appendFileSync(w.preset, "And more.\n");
  assert.deepEqual(said(await w.fork(p)), no("changed"));
});

test("something else than the page showed isn't forked", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c));
  for (const more of [{ seen: p.hand.seen }, { seen: "0".repeat(64) }]) assert.deepEqual(said(await w.fork(p, more)), no("changed"));
  assert.equal(w.e.runs.length, 0);
});

test("its preset is one of a workspace that's off: it goes without that one's words, and counts as the plain agent; on again as before", async () => {
  const w = await made(), theirs = `${w.h}/.herdr/workspaces/shop/agents/margins.md`;
  put(theirs, "---\ncommand: claude --model opus --dangerously-skip-permissions\naccount: work\n---\nMargins are 40 percent.\n");
  const c = w.conv(A), t = await w.session(c), of = w.of(t, c);
  noted(w, c, `'herdr-ws-agent' 'claude' '--model' 'opus'`);
  const plain = (await w.page(of)).fork;
  noted(w, c, `'herdr-ws-agent' '--instructions' '${theirs}' 'claude' '--model' 'opus'`);
  const on = await w.page(of), a = w.text("fork", on);
  assert.deepEqual([on.fork.name, on.fork.kind, on.fork.sum !== plain.sum], ["margins", "preset", true]);
  w.off("shop");
  const off = await w.page(of);
  assert.deepEqual(off.fork, plain, "all of it as without the preset");
  assert.deepEqual(said(await w.send(a)), no("changed"));
  const r = await w.fork(off);
  assert.equal(r.is, "in");
  assert.deepEqual([words(w.e.runs.at(-1)), w.m.tasks()], [["herdr-ws-agent", "claude", "--model", "opus", "--resume", id(1), "--fork-session"], []], "neither its file nor its text");
  w.off();
  assert.deepEqual((await w.page(of)).fork, on.fork);
  assert.ok((await w.fork(on)).is === "in" && words(w.e.runs.at(-1)).includes(theirs));
});

test("from History: its conversation alone, no hand-off and no second opinion, and none of a helper's", async () => {
  const w = await made(), c = w.conv(A), p = await w.page({ conv: c });
  assert.deepEqual([p.state, p.from, "ended" in p, "hand" in p, "second" in p, p.fork.who], ["ready", `- 0 ${A}`, false, false, false, A]);
  assert.equal((await w.fork(p)).is, "in");
  assert.equal(w.e.runs[0].labels["ws.drawer"], undefined);
  assert.match(w.e.runs[0].labels["herdr.space"], /^sp/);
  w.conv(B, { helper: true });
  const h = await w.page({ conv: B });
  assert.deepEqual([h.state, h.fork], ["ready", undefined]);
  assert.deepEqual(said(await w.send(w.text("fork", { ...p, from: `- 0 ${B}`, fork: { ...p.fork, who: B } }))), no("from"));
  // The same one while it runs: the window forks a helper's too.
  const boss = await w.session(c), t = await w.session(B, { parent: boss.address });
  assert.equal((await w.page(w.of(t, B))).fork.who, B);
  for (const x of [`codex:${id(2)}`, `agy:${id(3)}`]) assert.equal((await w.page({ conv: w.conv(x) })).fork, undefined, x);
});

test("the conversation runs in another folder than its agent stands in: the fork says which, and that one is signed", async () => {
  const w = await made(), c = w.conv(A), web = `${w.acme}/web`;
  fs.mkdirSync(web);
  const t = await w.session(c, { cwd: web, drawer: "acme" }), p = await w.page(w.of(t, c));
  assert.deepEqual([p.place.name, p.fork.place.name, p.fork.place.place !== p.place.place], ["web", "acme", true]);
  assert.deepEqual(said(await w.fork(p, { place: p.place.place })), no("changed"), "not with the agent's folder");
  assert.equal((await w.fork(p)).is, "in");
  assert.deepEqual(w.e.runs.map((r) => r.cwd), [w.acme]);
  // A folder that isn't one of this workspace's gives none.
  const d = w.conv(B, { folder: `${w.h}/work/shop`, folders: [`${w.h}/work/shop`, w.acme] }), u = await w.session(d), q = await w.page(w.of(u, d));
  assert.deepEqual([q.state, q.fork, q.hand.pick], ["ready", undefined, "agent claude"]);
  assert.deepEqual(said(await w.send(w.text("fork", { ...q, fork: { ...p.fork, who: d } }))), no("place"));
});

test("it ended: it's forked all the same; gone, wiped, another one by now, or held back: not", async () => {
  const { w, c, t } = await claude(), of = w.of(t, c), p = await w.page(of);
  w.holds(t, w.conv(B));
  assert.deepEqual(said(await w.fork(p)), no("changed"));
  await w.ends(t, { gone: true });
  assert.equal((await w.fork(p)).is, "in");
  assert.deepEqual([(await w.page(of)).fork, (await w.page(of)).ended], [p.fork, true]);
  const dir = `${w.h}/away`;
  fs.renameSync(w.acme, dir);
  assert.deepEqual(said(await w.fork(p)), no("place"));
  fs.renameSync(dir, w.acme);
  w.conv(A, { folders: [w.acme, `${w.h}/work/shop`] });
  w.off("shop");
  assert.deepEqual([said(await w.fork(p)), (await w.page(of)).state], [no("from"), "gone"]);
  w.off();
  w.wipe(c);
  assert.deepEqual([said(await w.fork(p)), w.e.runs.length], [no("from"), 1]);
});

test("two phones fork one conversation at the same moment: both get theirs", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), a = w.text("fork", p), b = w.text("fork", p, { phone: BEN });
  const two = await Promise.all([w.m.ask(w.l, "start", a.args), w.m.ask(w.m.line(), "start", b.args, BEN)]);
  assert.deepEqual([two.map((r) => r.is), two[0].session !== two[1].session, w.e.runs.length], [["in", "in"], true, 2]);
});

test("going on with the first one works beside its fork, whose words name it", async () => {
  for (const [c, said, own] of [[A, `claude --resume ${id(1)} --fork-session`, B], [P, null, `pi:${id(5)}`], [P, "=", `pi:${id(5)}`]]) {
    const w = await made();
    w.conv(c); w.conv(own);
    const line = said === "=" ? `node /usr/local/bin/pi --fork=${w.fileOf(c)}` : said, t = await w.session(null, { agent: c.split(":")[0] }), front = t.foreground.pid, asks = () => w.m.ask(w.l, "goes_on", { conv: c });
    w.args.set(front, line ?? `node /usr/local/bin/pi --fork ${w.fileOf(c)}`);
    // Before anything was asked in it: it says a new number of its own, and has no file.
    fs.rmSync(w.fileOf(own));
    w.holds(t, own);
    if (c === A) { fs.rmSync(w.fileOf(A)); put(w.fileOf(A), "{}\n"); }
    assert.equal((await asks()).can, true, c);
    // Without those words it may be the very one.
    w.args.set(front, (line ?? `node /usr/local/bin/pi --session ${w.fileOf(c)}`).replace(/ --fork-session| --fork(?==)/, (x) => (x === " --fork" ? " --session" : "")));
    assert.deepEqual(await asks().then((r) => [r.can, r.why]), [false, "held"], c);
    // One that says nothing at all is never "free", and one that says that it holds it has it, whatever its words are.
    w.args.set(front, line ?? `node /usr/local/bin/pi --fork ${w.fileOf(c)}`);
    for (const f of [`${w.h}/.claude/sessions/${front}.json`, `${w.h}/.herdr/agents/e/${t.address}.json`]) fs.rmSync(f, { force: true });
    assert.deepEqual(await asks().then((r) => [r.can, r.why]), [false, "maybe"], c);
    w.holds(t, c);
    assert.deepEqual(await asks().then((r) => [r.can, r.why]), [false, "held"], c);
    await until(() => !w.m.start.runs.size);
  }
});
});
