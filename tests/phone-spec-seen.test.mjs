// A spec that a phone's start asked for is seen at once. The lists are otherwise read again when a file they know changes, or
// once a minute, and no list knows the new one's file: so its folder is looked at, from papers.expects() on. Real Git, the
// real herdr-ws-spec and a stand-in engine, in a made-up home.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, StandIn, home, number, until, wait } from "./phone-start-world.mjs";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { labelsOf } from "../mods/ws-switcher/phonestartfacts.js";

const CLI = process.env.SEEN_CLI ?? fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
const AIM = 5000; // ms from the file to the nudge
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

async function world() {
  const h = home(), engine = await new StandIn(`${h}/e.sock`).open(), bin = `${h}/bin`, root = `${h}/work/acme`;
  console.log("HOME of this test:", h);
  fs.mkdirSync(bin, { recursive: true });
  for (const n of ["hc", "trash", "gio"]) { fs.writeFileSync(`${bin}/${n}`, "#!/bin/sh\nexit 1\n"); fs.chmodSync(`${bin}/${n}`, 0o755); }
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/workspace.jsonc`, JSON.stringify({ name: "Acme", root, decisions: {} }));
  fs.writeFileSync(`${h}/.herdr/settings.jsonc`, JSON.stringify({ experimental: { specs: true } }));
  const env = { HOME: h, PATH: `${bin}:/usr/bin:/bin`, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const run = (cwd, cmd, args, more = {}) => execFileSync(cmd, args, { cwd, env: { ...env, ...more }, encoding: "utf8" });
  const git = (cwd, ...args) => run(cwd, "/usr/bin/git", args);
  git(root, "init", "-q", "-b", "main");
  git(root, "commit", "-q", "--allow-empty", "-m", "first");
  const reads = new Reads({ home: h, appHome: `${h}/.config/herdr-app`, options: () => ({ off: new Set(JSON.parse(fs.readFileSync(`${h}/off.json`, "utf8"))), was: {}, loose: false }), socket: () => `${h}/e.sock`, node: process.execPath, bin: CLI, linger: 50 });
  const tick = setInterval(() => reads.look(), 1000); // as worker.js does it
  const nudges = [], nudge = reads.gate.nudge.bind(reads.gate);
  reads.gate.nudge = (what, key, ...more) => { if (what === "specs") nudges.push({ ws: key, at: Date.now() }); return nudge(what, key, ...more); };
  const line = () => { const l = { over: false, ends: [], said: [], onEnd(f) { this.ends.push(f); }, say(o) { this.said.push(o); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {}, end() { this.over = true; for (const f of this.ends.splice(0)) f(); } }; reads.come(l); return l; };
  let phone = line(), id = 0;
  const w = {
    h, engine, reads, nudges, root,
    papers: reads.papers,
    // What the app sees of the workspace's specs.
    specs: async () => { await reads.gate.run(ANN, { call: "sessions", id: ++id, ws: "acme" }, phone); const n = ++id; await reads.gate.run(ANN, { call: "specs", id: n, ws: "acme" }, phone); return phone.said.find((o) => o.re === n).ok; },
    ids: async () => (await w.specs()).specs.map((s) => s.id).sort(),
    // A worktree as a start makes it.
    tree(name) { const at = `${h}/.herdr/worktrees/acme/spec-${name}`; git(root, "worktree", "add", "-q", at, "-b", `spec/${name}`); return at; },
    // What the agent in that session does there.
    writes: (cwd, terminal, title) => JSON.parse(run(cwd, process.execPath, [CLI, "--workspace", "acme", "spec", "new", title, "--json"], { HC_TERMINAL_ID: terminal })),
    session: (cwd) => { const t = engine.add({ cwd, argv: ["claude"], labels: labelsOf({ ws: "acme", phone: ANN.id, act: number(), name: "Claude Code", space: "sp1", tab: "tb1" }) }); return { id: t.address, made: t.created_ms }; },
    leaves: () => phone.end(),
    comes: () => { phone = line(); },
    // How long after `since` the next nudge came, once the lists had it.
    nudged: async (since, ms = AIM) => (await until(() => nudges.find((n) => n.at >= since), ms)).at - since,
    calm: async () => { await until(async () => (await w.specs()).read); await wait(2500); },
  };
  ends.push(async () => { clearInterval(tick); phone.end(); reads.stop(); await engine.close(); fs.rmSync(h, { recursive: true, force: true }); });
  await w.calm();
  return w;
}
const spec = (terminal) => `---\ntitle: "Later"\nstatus: shaping\nproposed_by: claude ${terminal}\ndecisions: []\ndocuments: []\n---\n\n# Later\n\n## Problem\n\nPeople wait.\n`;

test("the folder first and its file later, in a worktree made after the lists were read: told within 5 seconds of the file", async () => {
  const w = await world(), tree = w.tree("later"), s = w.session(tree), dir = `${tree}/docs/specs`;
  w.papers.expects("acme", dir, s);
  await wait(2500);
  fs.mkdirSync(`${dir}/later`, { recursive: true });
  await wait(4500);
  assert.deepEqual(await w.ids(), [], "a folder alone is no spec");
  const since = Date.now();
  fs.writeFileSync(`${dir}/later/spec.md`, spec(s.id));
  const ms = await w.nudged(since);
  console.log(`file to nudge: ${ms} ms`);
  assert.deepEqual((await w.specs()).specs.map((x) => [x.id, x.agent.id, x.agent.made]), [["acme/later", s.id, s.made]]);
  // The spec names the session: one more read, and the folder is let go.
  await until(() => !w.papers.coming.size, 8000);
});

test("two specs from two starts: each is told, with its own agent; without expects() a new one waits for the minute", async () => {
  const w = await world(), trees = ["one", "two", "three"].map((n) => w.tree(n));
  const [a, b, c] = trees.map((t) => w.session(t));
  w.papers.expects("acme", `${trees[0]}/docs/specs`, a);
  w.papers.expects("acme", `${trees[1]}/docs/specs`, b);
  await wait(2500);
  for (const [i, s] of [a, b].entries()) {
    const since = Date.now(), made = w.writes(trees[i], s.id, `Gift ${i}`);
    const ms = await until(async () => (await w.ids()).includes(made.id), AIM).then(() => Date.now() - since);
    console.log(`spec new to the lists: ${ms} ms`);
  }
  assert.deepEqual((await w.specs()).specs.map((x) => [x.agent.id, x.agent.made]).sort(), [[a.id, a.made], [b.id, b.made]]);
  await until(() => !w.papers.coming.size, 8000);
  await wait(2500); // until the reads they asked for are over
  w.writes(trees[2], c.id, "Gift three");
  await wait(6000);
  assert.equal((await w.ids()).length, 2, "nothing told the third one's folder");
});

// Git's worktrees are asked for again only every 10 seconds (fence.js), and a spec in one that isn't known isn't told.
test("a worktree made right after the repos were asked, and its spec written at once: told within 5 seconds", async () => {
  const w = await world(), old = w.tree("old"), o = w.session(old);
  w.papers.expects("acme", `${old}/docs/specs`, o);
  w.writes(old, o.id, "The one before");
  await until(async () => (await w.ids()).length === 1, AIM);
  const tree = w.tree("quick"), s = w.session(tree);
  w.papers.expects("acme", `${tree}/docs/specs`, s);
  const since = Date.now(), made = w.writes(tree, s.id, "A quick one");
  await until(async () => (await w.ids()).includes(made.id), AIM);
  console.log(`spec new to the lists, the worktree just made: ${Date.now() - since} ms`);
});

test("a session that ended is let go; with no phone, or the workspace off, nothing is looked at, and it's there after", async () => {
  const w = await world(), tree = w.tree("off"), other = w.tree("gone"), s = w.session(tree), t = w.session(other);
  w.papers.expects("acme", `${other}/docs/specs`, t);
  await wait(2500);
  w.engine.kills(w.engine.terminals.get(t.id));
  await until(() => !w.papers.coming.size, 8000);
  // Off.
  w.papers.expects("acme", `${tree}/docs/specs`, s);
  fs.writeFileSync(`${w.h}/off.json`, JSON.stringify(["acme"]));
  await until(() => !w.reads.gate.look().on.some((d) => d.id === "acme"));
  await wait(2500);
  let asked = 0;
  const ask = w.papers.ask.bind(w.papers);
  w.papers.ask = (...args) => { asked++; return ask(...args); };
  const before = w.nudges.length;
  fs.mkdirSync(`${tree}/docs/specs/off`, { recursive: true });
  fs.writeFileSync(`${tree}/docs/specs/off/spec.md`, spec(s.id));
  await wait(3000);
  assert.deepEqual([w.nudges.slice(before).filter((n) => n.ws === "acme"), w.papers.kept.has("acme")], [[], false]);
  fs.writeFileSync(`${w.h}/off.json`, "[]");
  await until(async () => (await w.ids()).includes("acme/off"), 8000);
  // No phone.
  w.leaves();
  // And the look that was under way is over: its next command is refused before it runs, but it's asked for here.
  await until(() => !w.papers.on && !w.papers.busy.size, 8000);
  asked = 0;
  fs.writeFileSync(`${tree}/docs/specs/off/spec.md`, spec(s.id).replace("Later", "Later still"));
  await wait(3000);
  assert.equal(asked, 0, "no command ran");
  w.comes();
  await until(async () => (await w.specs()).specs.some((x) => x.title === "Later still"), 8000);
});

test("100 folders at most: the oldest goes", async () => {
  const w = await world(), s = w.session(w.root);
  for (let i = 0; i < 105; i++) w.papers.expects("acme", `${w.h}/nowhere/${i}`, { id: `t${100 + i}`, made: 1 });
  assert.deepEqual([w.papers.coming.size, [...w.papers.coming.values()][0].dir], [100, `${w.h}/nowhere/5`]);
  w.papers.expects("acme", `${w.h}/nowhere/again`, s);
  w.papers.expects("acme", `${w.h}/nowhere/again`, s);
  assert.equal(w.papers.coming.size, 100, "the same session once");
  assert.ok(path.isAbsolute(w.h));
});
