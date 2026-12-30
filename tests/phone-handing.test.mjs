// A phone hands an agent's work on to another one (phone/handing.js): what the page says, what the new agent gets, and each way in which the
// first one is gone, is another one by now, or is somewhere a phone may not look. A stand-in engine and a made-up home each.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BEN, sha, until } from "./phone-start-world.mjs";
import { id, put, world } from "./phone-handing-world.mjs";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";
import { handoffPrompt } from "../mods/ws-history/menufacts.js";
import { typedIn } from "../mods/ws-switcher/startwords.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
async function made(o) { const w = await world(o); ends.push(() => w.stop()); return w; }
const A = `claude:${id(1)}`, B = `claude:${id(2)}`, no = (why) => ({ is: "no", why }), said = ({ n: _n, ...r }) => r;
const claude = async (o) => { const w = await made(), c = w.conv(A), t = await w.session(c, o); return { w, c, t }; };

describe("handing on from a phone", { concurrency: 8 }, () => {

// --- the page ---

test("the page: where, who can take it, who's picked first, and the same number while nothing changed", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c));
  assert.deepEqual([p.state, p.from, "ended" in p, p.face, p.place.name], ["ready", `${t.address} ${t.created_ms} ${A}`, false, true, "acme"]);
  assert.deepEqual([p.hand.pick, p.hand.who.map((r) => r.who)], ["agent claude", ["agent claude", "agent codex", "agent antigravity", "agent pi", "own other", "own reviewer"]], "Grok takes no first message");
  assert.ok(p.hand.who.every((r) => r.task === "first" && r.pics === false && r.sign === (r.asks !== "yes")));
  assert.deepEqual(await w.page(w.of(t)), p, "the conversation is what it holds, not what the phone says");
  assert.ok(!JSON.stringify(p).includes(w.h) && !JSON.stringify(p).includes("Kitchen"), "no path, and not what it's called");
  // What's shown stays the same when the agent goes on, or is called something else by now.
  w.e.says(t, "working"); t.title = "Something else"; w.e.tell("title", t.address, { title: t.title });
  await until(async () => { await w.m.ask(w.l, "sessions"); return w.m.reads.sessions.by.get("acme")[0].name === "Something else"; });
  assert.equal((await w.page(w.of(t, c))).n, p.n);
});

test("a preset that doesn't go through the launcher isn't offered: its text and path would stand in front of the message", async () => {
  const { w, c, t } = await claude();
  w.share({ "workspaces.launcher": false });
  assert.deepEqual((await w.page(w.of(t, c))).hand.who.map((r) => r.who), ["agent claude", "agent codex", "agent antigravity", "agent pi", "own other"]);
  assert.deepEqual(said(await w.send(w.text("hand", { ...await w.page(w.of(t, c)), hand: { ...(await w.page(w.of(t, c))).hand, who: [{ who: "own reviewer", sum: sha("x"), asks: "yes" }] } }, { who: "own reviewer" }))), no("who"));
});

test("each other state: reading, no folder, a mistake in the workspace's file, no engine, gone, and switched off", async () => {
  const { w, c, t } = await claude(), of = w.of(t, c), { ties } = w.m.reads, file = `${w.h}/.herdr/workspaces/acme/workspace.jsonc`, had = fs.readFileSync(file, "utf8");
  ties.doubt(null);
  const r = await w.asks(of);
  assert.deepEqual([r.state, r.n, r.place, r.from], ["reading", 0, null, `${t.address} ${t.created_ms} ${A}`]);
  ties.doubt(new Set());
  for (const a of [{}, { session: "t99", made: 5 }, { session: "x y", made: 1, conv: A }, { session: t.address, made: t.created_ms + 1 }, { conv: `claude:${id(9)}` }, { session: "t99", made: 5, conv: "nonsense" }]) assert.deepEqual(Object.keys(await w.page(a)), ["state", "n"], JSON.stringify(a));
  assert.equal((await w.page({})).state, "gone");
  const page = await w.page(of), start = w.text("hand", page);
  fs.renameSync(w.acme, `${w.h}/away`);
  const f = await w.page(of);
  assert.deepEqual([f.state, f.place, f.hand, f.fork, f.from], ["no-folder", null, undefined, undefined, page.from]);
  assert.deepEqual(said(await w.send(start)), no("place"));
  fs.renameSync(`${w.h}/away`, w.acme);
  fs.writeFileSync(file, "{ nope");
  assert.deepEqual(await w.page(of).then((x) => [x.state, x.place, x.hand]), ["broken", null, undefined]);
  fs.writeFileSync(file, had);
  w.off("acme");
  assert.deepEqual([await w.asks(of), await w.m.ask(w.l, "start", w.text("hand", page).args)], [{ error: "not_there" }, { error: "not_there" }]);
  w.off();
  assert.equal((await w.page(of)).state, "ready", "and there again after it");
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  const n = await w.page(of);
  assert.deepEqual([n.state, n.ended, n.hand.who.length > 0], ["not-running", undefined, true], "all is shown, and nobody says that it ended");
  assert.deepEqual([await w.page(w.of(t)).then((x) => x.state), said(await w.send(w.text("hand", page)))], ["not-running", no("engine")]);
  assert.equal(w.e.runs.length, 0);
});

// --- what the new agent gets ---

test("the message is the window's own, for each of the four as the first one, and the new agent has a tab beside it", async () => {
  const w = await made();
  await w.spaces({ sp1: ["acme", w.acme], sp2: ["acme", w.acme] });
  for (const [i, [agent, name]] of [["claude", "Claude Code"], ["codex", "Codex"], ["agy", "Antigravity"], ["pi", "Pi"]].entries()) {
    const c = w.conv(`${agent}:${id(i + 1)}`), t = await w.session(c, { labels: { "herdr.space": "sp2" } }), calls = w.e.calls.length, p = await w.page(w.of(t, c));
    assert.deepEqual([p.from.split(" ")[2], p.hand.pick, Boolean(p.fork)], [c, agent === "agy" ? "agent antigravity" : `agent ${agent}`, ["claude", "pi"].includes(agent)]);
    const r = await w.hand(p, { who: "agent codex", task: "  Finish the list.\n" }), run = w.e.runs.at(-1);
    assert.equal(r.is, "in", agent);
    assert.equal(w.message(r.n), handoffPrompt({ name, program: name, address: t.address, file: w.fileOf(c), cwd: w.acme }, "Finish the list."));
    assert.deepEqual([run.labels["herdr.space"], run.labels["herdr.seen"], run.no_parent, run.cwd, startOf(run.labels).name], ["sp2", "0", true, w.acme, "Codex"]);
    assert.ok(/^tb[0-9a-f]{32}$/.test(run.labels["herdr.tab"]));
    assert.deepEqual(w.e.calls.slice(calls).filter(([m, x]) => x === t.address && !/^terminal\.(get|read)$/.test(m)), [], "the first one is neither typed into nor told");
    assert.ok(!run.argv.join("\n").includes("Finish"), "never on a command line");
  }
  await w.over();
  assert.deepEqual(w.m.went.map(([, , x]) => x.text), Array(4).fill("  Finish the list.\n"), "its chat has what was typed, alone");
  const look = w.m.file().trim().split("\n").map(JSON.parse).find((x) => x.look).look;
  assert.deepEqual(look, { what: "hand", on: "Codex", how: "acme" });
});

test("nothing written: the Mac's one sentence, and no empty message in the chat", async () => {
  const { w, c, t } = await claude(), r = await w.hand(w.of(t, c));
  assert.equal(r.is, "in");
  assert.ok(w.message(r.n).endsWith("\n\nInspect the referenced session above as context, summarize where things stand, and wait for my next instruction."));
  assert.deepEqual(w.m.went, []);
});

test("a name of many lines is one line of 120 signs at most", async () => {
  const { w, c, t } = await claude();
  t.title = `Fix\nthe \u202elist ${"x".repeat(300)}`;
  w.e.tell("title", t.address, { title: t.title });
  await until(async () => { await w.m.ask(w.l, "sessions"); return w.m.reads.sessions.by.get("acme").some((r) => r.name.startsWith("Fix")); });
  const { n } = await w.hand(w.of(t, c)), line = w.message(n).split("\n")[1];
  assert.match(line, /^- Agent: Fix the list x+…? \(Claude Code, terminal t1\)$/);
  assert.ok([...line.slice(9, line.indexOf(" (Claude"))].length <= 120);
});

test("what was typed gets there byte for byte: quotes, commands, a flag, new lines, 60 KB", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), long = "é".repeat(30 * 1024);
  for (const task of ["it's \"so\" $(touch /tmp/no) `id` \\ $HOME", "--flag\n\n- one\n\ttwo\r\nthree", "@file", long]) {
    const r = await w.hand(p, { task });
    assert.equal(r.is, "in", task.slice(0, 20));
    assert.ok(w.message(r.n).endsWith(`\n\n${task}`));
    assert.ok(!w.e.runs.at(-1).argv.some((a) => a.includes(task)));
  }
  assert.deepEqual(said(await w.hand(p, { task: `${long}x` })), no("long"));
});

test("the model and the effort that were picked and signed are those it runs on", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), row = p.hand.who.find((r) => r.who === "agent claude"), model = row.models.at(-1), effort = row.efforts.at(-1);
  assert.ok(model && effort);
  assert.equal((await w.hand(p, { who: "agent claude", model, effort })).is, "in");
  const { argv } = w.e.runs.at(-1);
  assert.deepEqual([argv[argv.indexOf("--model") + 1], argv[argv.indexOf("--effort") + 1]], [model, effort]);
});

test("a folder with a line break in its name isn't named: the chat shows what was typed, alone", async () => {
  const w = await made(), odd = `${w.h}/work/two\nlines`;
  fs.mkdirSync(odd);
  put(`${w.h}/.herdr/workspaces/acme/workspace.jsonc`, { name: "Acme", root: odd });
  await until(async () => { await w.m.ask(w.l, "sessions"); return w.m.reads.files.fence.known("acme")?.places.some((p) => p.at === odd); });
  for (const [conv, file, named] of [[A, undefined, true], [`pi:${id(4)}`, `${w.h}/.pi/agent/sessions/two\nlines/1.jsonl`, false]]) {
    const c = w.conv(conv, { folder: odd, ...(file && { file }) }), t = await w.session(null, { agent: conv.split(":")[0], cwd: odd, drawer: "acme" });
    if (file) put(`${w.h}/.herdr/agents/e/${t.address}.json`, { agent: "pi", pid: t.foreground.pid, status: { session_id: id(4), session_file: file } }); else w.holds(t, c);
    const p = await until(async () => { const p = await w.page(w.of(t, c)); return p.from.endsWith(c) && p; });
    for (const what of process.platform === "darwin" ? ["hand", "second"] : ["hand"]) { // a second opinion needs macOS's box
      const r = await w.send(w.text(what, { ...p, hand: p[what] }, { who: "agent claude", task: "Is it right?" })), text = w.message(r.n);
      assert.deepEqual([r.is, typedIn(text), text.includes("two"), text.includes("- Transcript: ")], ["in", "Is it right?", false, named], `${what} ${conv}`);
    }
  }
});

test("a preset of the workspace's own, and an agent that asks nothing only with a signature", async () => {
  const { w, c, t } = await claude(), of = w.of(t, c), r = await w.hand(of, { who: "own reviewer", task: "Look" }), { argv } = w.e.runs.at(-1);
  assert.equal(r.is, "in");
  assert.deepEqual([argv.includes("--instructions"), argv.at(-2), argv.at(-1), w.message(r.n).endsWith("\n\nLook")], [true, "--model", "opus", true]);
  for (const [who, asks] of [["agent pi", "never"], ["agent antigravity", "unknown"]]) {
    const p = await w.page(of), a = w.text("hand", p, { who });
    assert.deepEqual([p.hand.who.find((x) => x.who === who).asks, said(await w.send(a, { sig: undefined })), (await w.send(a)).is], [asks, no("signature"), "in"], who);
  }
  put(w.preset, "---\ncommand: claude --dangerously-skip-permissions\n---\nRead it.\n");
  assert.equal((await w.page(of)).hand.who.find((x) => x.who === "own reviewer").sign, true);
});

// --- the first one is gone, or another one by now ---

test("it ended before the page: its conversation is handed on, and nobody is told to read its screen", async () => {
  for (const gone of [true, false]) {
    const { w, c, t } = await claude();
    await w.spaces({ sp1: ["acme", w.acme], sp2: ["acme", `${w.h}/work/shop`] });
    t.labels = { ...t.labels, "herdr.space": "sp2" };
    await w.ends(t, { gone });
    const p = await w.page(w.of(t, c));
    assert.deepEqual([p.state, p.ended, p.from, p.second, p.hand.pick], ["ready", true, `${t.address} ${t.created_ms} ${A}`, { why: "from" }, "agent claude"]);
    const r = await w.hand(p, { task: "Go on" }), text = w.message(r.n);
    assert.equal(r.is, "in");
    assert.equal(text, handoffPrompt({ name: "Kitchen", program: "Claude Code", file: w.fileOf(c), cwd: w.acme }, "Go on"));
    assert.ok(!text.includes("hc read") && !text.includes(t.address));
    assert.equal(w.e.runs.at(-1).labels["herdr.space"], gone ? "sp1" : "sp2", "at its shell its space is still its own");
    assert.equal((await w.page(w.of(t))).state, "gone", "without its conversation there's nothing to go by");
  }
});

test("it ends between the page and Start: it goes on by the conversation, unless that was wiped too", async () => {
  for (const wiped of [false, true]) {
    const { w, c, t } = await claude(), p = await w.page(w.of(t, c));
    await w.ends(t, { gone: true });
    if (wiped) w.wipe(c);
    const r = await w.hand(p);
    if (wiped) { assert.deepEqual([said(r), (await w.page(w.of(t, c))).state, w.e.runs.length], [no("from"), "gone", 0]); continue; }
    assert.equal(r.is, "in");
    assert.ok(!w.message(r.n).includes("hc read") && w.message(r.n).includes(w.fileOf(c)));
  }
});

test("its file is gone though History still has a row: that can't be read, so it's gone", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c));
  await w.ends(t);
  fs.rmSync(w.fileOf(c));
  assert.deepEqual([(await w.page(w.of(t, c))).state, said(await w.hand(p))], ["gone", no("from")]);
});

test("it ends in the very moment in which it's compared: all is read again, and its terminal isn't named", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), { starts } = w.m, { all } = starts;
  let once = false;
  starts.all = async function (...a) { const r = await all.apply(this, a); if (!once) { once = true; await w.ends(t, { gone: true }); } return r; };
  const r = await w.hand(p);
  assert.deepEqual([r.is, once, w.message(r.n).includes("hc read")], ["in", true, false]);
});

test("it holds another conversation by now (/clear), or stands in another folder: changed, and the page shows it anew", async () => {
  const { w, c, t } = await claude(), of = w.of(t, c), p = await w.page(of);
  w.holds(t, w.conv(B));
  assert.deepEqual(said(await w.hand(p)), no("changed"));
  const now = await w.page(of);
  assert.deepEqual([now.from.endsWith(B), now.n !== p.n], [true, true]);
  fs.mkdirSync(`${w.acme}/web`);
  t.foreground = { ...t.foreground, cwd: `${w.acme}/web` };
  w.e.tell("foreground", t.address, t.foreground);
  await until(() => w.m.reads.engine.terminals.get(t.address).folder.endsWith("web"));
  assert.deepEqual([said(await w.hand(now)), (await w.page(of)).place.name, w.e.runs.length], [no("changed"), "web", 0]);
});

test("something else than was shown: another sum, seen, place or model", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c));
  for (const more of [{ sum: sha("x") }, { seen: sha("x") }, { seen: p.fork.seen }, { place: "k3v0q8m2xw1a" }, { model: "nonesuch" }]) assert.deepEqual(said(await w.hand(p, more)), no("changed"), JSON.stringify(more));
  assert.deepEqual(said(await w.hand(p, { asks: "never" })), no("signature"));
  assert.equal(w.e.runs.length, 0);
});

// --- what a phone may not see ---

test("it was moved into another workspace: it's gone here, and lives; and into one that's off nothing says so", async () => {
  const { w, c, t } = await claude(), of = w.of(t, c), p = await w.page(of), never = await w.page({ session: "t99", made: 5, conv: `claude:${id(8)}` });
  await until(async () => { await w.m.reads.holds.look(); return w.m.reads.holds.held().some((h) => h.id === t.address); }); // it's looked at most each second who holds what
  t.labels = { "ws.drawer": "shop" };
  assert.deepEqual([await w.page(of), await w.page(w.of(t))], [never, never], "nobody says that it ended");
  assert.deepEqual([said(await w.hand(p)), w.e.runs.length], [no("from"), 0]);
  w.off("shop");
  assert.deepEqual([await w.page(of), await w.page(w.of(t))], [never, never], "the very same answer as for one that never was");
  assert.deepEqual(said(await w.hand(p)), no("from"));
});

test("an ended one's conversation counts only where it's one of the workspace's own, whatever other one is on", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), d = w.conv(B, { folder: `${w.h}/work/shop`, folders: [`${w.h}/work/shop`] });
  await w.ends(t);
  assert.deepEqual([(await w.page(w.of(t, d))).state, (await w.page({ conv: d })).state, (await w.page({ conv: d, ws: "shop" })).state], ["gone", "gone", "ready"]);
  assert.deepEqual([said(await w.hand({ ...p, from: `${t.address} ${t.created_ms} ${d}` })), w.e.runs.length], [no("from"), 0]);
});

test("its conversation is held back by a workspace that's off: only its terminal is named, and there's no fork", async () => {
  const w = await made(), c = w.conv(A, { folders: [w.acme, `${w.h}/work/shop`], title: "Secret plan" }), t = await w.session(c), p = await w.page(w.of(t, c));
  w.off("shop");
  const q = await w.page(w.of(t, c));
  assert.deepEqual([q.from, q.fork, q.hand.pick, q.state], [`${t.address} ${t.created_ms} -`, undefined, "agent claude", "ready"]);
  assert.deepEqual(said(await w.hand(p)), no("changed"));
  const r = await w.hand(q, { task: "Go on" }), text = w.message(r.n);
  assert.equal(text, handoffPrompt({ name: "Claude Code", program: "Claude Code", address: t.address, cwd: w.acme }, "Go on"));
  assert.ok(!text.includes(id(1)) && !text.includes("Secret"));
  await w.ends(t);
  assert.deepEqual([(await w.page(w.of(t, c))).state, said(await w.hand(q))], ["gone", no("from")]);
});

test("a helper as the first one: its work goes into the space of the one that started it, as a tab of its own", async () => {
  const w = await made(), top = w.conv(A), c = w.conv(B, { helper: true });
  await w.spaces({ sp1: ["acme", w.acme], sp2: ["acme", w.acme] });
  const boss = await w.session(top, { labels: { "herdr.space": "sp2" } }), t = await w.session(c, { parent: boss.address }), r = await w.hand(w.of(t, c)), run = w.e.runs.at(-1);
  assert.deepEqual([r.is, run.labels["herdr.space"], run.no_parent, run.parent], ["in", "sp2", true, undefined]);
});

test("a space of another workspace is none, and with none it gets a new one", async () => {
  const { w, c, t } = await claude();
  await w.spaces({ sp9: ["shop", `${w.h}/work/shop`] });
  t.labels = { ...t.labels, "herdr.space": "sp9" };
  assert.equal((await w.hand(w.of(t, c))).is, "in");
  assert.match(w.e.runs.at(-1).labels["herdr.space"], /^sp[0-9a-f]{32}$/);
});

test("a plain terminal is no agent, also while a program runs in it", async () => {
  const w = await made(), t = w.e.add({ cwd: w.acme, argv: ["zsh"], labels: { "ws.drawer": "acme" } });
  t.foreground = { ...t.foreground, name: "vim" };
  w.e.tell("foreground", t.address, t.foreground);
  assert.deepEqual(Object.keys(await w.page(w.of(t))), ["state", "n"]);
});

test("another phone's number is its own: the same page, and each hands on once", async () => {
  const { w, c, t } = await claude(), p = await w.page(w.of(t, c)), a = w.text("hand", p);
  assert.deepEqual([(await w.send(a)).is, (await w.send(a)).is, w.e.runs.length], ["in", "in", 1]);
  assert.deepEqual(await w.m.ask(w.l, "start", a.args, BEN), no("phone"));
});

test("in what's kept for good and in the log there's no word of it, no path and no name", async () => {
  const { w, c, t } = await claude();
  await w.hand(w.of(t, c), { task: "A secret plan" });
  await w.over();
  assert.ok(!/secret|Kitchen/i.test(w.m.file()) && !w.m.file().includes(w.h) && !w.m.logs.join("\n").includes(w.h), w.m.logs.join("\n"));
});
});
