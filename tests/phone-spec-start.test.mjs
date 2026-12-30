// A phone starts a spec from an idea (phone/specstart.js): the same as Specs' Start a spec in Herdr's window, in a worktree that's made once and
// taken back whole when no agent came of it. Real Git, the real herdr-ws-spec, a stand-in engine, a made-up home each.
// Run by itself as the program that is ended in the middle: node phone-spec-start.test.mjs child <home> <point> <text> <idea>.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { endOf, ANN, BEN, trashed, until, wait } from "./phone-start-world.mjs";
import { PRESET, git, inWindow, part, put, world } from "./phone-spec-start-world.mjs";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";
import { NEW } from "../mods/ws-switcher/startsigned.js";
import { specTask } from "../mods/ws-specs/pickfacts.js";

if (process.argv[2] === "child") {
  const [, , , h, point, text, idea] = process.argv, m = part(h), l = m.line(), end = () => process.kill(process.pid, "SIGKILL"), [when, what] = point.split(": "), write = m.presses.write.bind(m.presses);
  m.presses.write = (o) => { const hit = JSON.stringify(o).includes(what); if (hit && when === "before") end(); write(o); if (hit && when === "after") end(); };
  // Between the parts of undo(): right before Git takes the branch, and around the Trash.
  if (when === "undo") {
    const { git } = m.cards, { bin } = m.specs;
    // A command by its first words, `behind` it once Git did it.
    m.cards.git = async function (at, args, ...more) { const its = args.join(" "); if (its.startsWith(what)) end(); const r = await git.call(this, at, args, ...more); if (its.startsWith(what.replace(/^behind /, ""))) end(); return r; };
    const { renameSync } = fs;
    fs.renameSync = (a, b) => { const its = String(b).includes("-not-started-"); if (its && what === "rename") end(); renameSync(a, b); if (its && what === "behind rename") end(); };
    // Its command waits for a word, and goes on without the program that began it.
    if (what === "outlived") m.specs.bin = async (at) => { spawn("/bin/sh", ["-c", 'while ! [ -e "$HOME/go" ]; do sleep 0.05; done; trash "$1"; : > "$HOME/went"', "sh", at], { detached: true, stdio: "ignore", env: { ...process.env, HOME: h } }).unref(); await wait(50); end(); };
    else m.specs.bin = async (...a) => { if (what === "goes") end(); const r = await bin(...a); if (what === "went") end(); return r; };
  }
  if (when === "in") setInterval(() => { if (fs.existsSync(`${h}/begun`)) end(); }, 10);
  // The stand-in engine is in the program that waits for this one's end, and that one says when it took too long.
  while (m.reads.engine.state !== "running") await wait(10);
  const said = await m.ask(l, "start", { text, task: idea });
  setTimeout(() => { console.error(`${point} never came: ${JSON.stringify(said)}`, m.logs); process.exit(20); }, 20000);
} else {

const IDEA = "A kitchen list for guests", SLUG = "kitchen-list-guests", ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const asking = (w) => { put(w.preset, PRESET); return w; }; // a preset whose agent asks before it acts
async function made(before = () => {}, o = {}) {
  const w = await world({ before: (w) => { asking(w); return before(w); }, ...o });
  ends.push(() => w.stop());
  return w;
}
const ready = async (...a) => (await made(...a)).begin();
const bare = (w, at) => { const l = w.left(at); assert.deepEqual([l.branches.map((b) => b.split(" ")[0]), l.trees, l.entries, l.folders], [["main"], [], [], []]); };
const over = (w) => until(() => !w.m.start.runs.size);
const HOLD = 'touch "$HOME/begun"; while [ -e "$HOME/hold" ]; do sleep 0.05; done';
// Git talks to a filter of the repo's while it writes that file: what's there then is half a worktree.
const slowly = (w, line) => { put(`${w.app}/b.slow`, "b\n"); put(`${w.app}/.gitattributes`, "*.slow filter=slow\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "b"); git(w.app, "config", "filter.slow.smudge", line); };

// "in", or the whole answer, so that a no in a run nobody watched says why.
const says = (r) => (r?.is === "in" ? "in" : JSON.stringify(r));
describe("a spec from an idea, from a phone", { concurrency: 8 }, () => {

// --- the page ---

test("the page: the repos and the one Specs begins with, who shapes it, and the same number while nothing changed", async () => {
  const w = await ready(), r = await w.page(), [app, web] = r.places;
  assert.deepEqual([r.state, r.places.map((p) => [p.name, p.branch]), r.place, r.named, r.face, /^[0-9a-f]{64}$/.test(r.seen)], ["ready", [["app", "main"], ["web", "main"]], app.place, null, true, true]);
  const { sum, ...who } = r.who;
  assert.deepEqual([who, sum.length], [{ who: "every spec", name: "Claude Code", kind: "preset", app: "claude", text: "Shapes a feature.", asks: "yes", sign: false, model: "opus", effort: null, models: [], efforts: [], task: "first", pics: false }, 64]);
  assert.deepEqual(await w.page(), r);
  const two = await w.page({ place: web.place });
  assert.deepEqual([two.place, two.seen !== r.seen, two.n !== r.n], [web.place, true, true]);
  assert.ok(!JSON.stringify([r, two]).includes(w.h));
  // The repo of this phone's last spec is the one it begins with, and only this phone's.
  assert.equal(says((await w.starts(IDEA, { place: web.place })).r), "in");
  assert.deepEqual([(await w.page()).place, (await w.page({}, w.l, BEN)).place], [web.place, app.place]);
  put(`${w.h}/off.json`, ["acme"]);
  assert.deepEqual(await w.m.ask(w.l, "spec_starts"), { error: "not_there" });
});

test("the page: Specs off, a mistake in the file, no folder, no agent, no engine", async () => {
  const w = await ready();
  w.config({ decisions: { on: false } });
  assert.deepEqual(await w.page(), { off: "specs" });
  w.config({ decisions: undefined });
  assert.deepEqual(await w.page(), { off: "specs" });
  w.config(); w.settings({ experimental: {} });
  assert.deepEqual(await w.page(), { off: "specs" });
  w.settings();
  fs.writeFileSync(w.ws, "{ nope");
  let r = await w.page();
  assert.deepEqual([r.state, r.who, r.places], ["broken", null, []]);
  w.config();
  r = await w.page({ place: "aaaaaaaaaaaa" });
  assert.deepEqual([r.state, r.place, r.who, r.places?.map((p) => p.name)], ["no-folder", null, null, ["app", "web"]]);
  w.settings({ spec: { agent: "codex" } });
  r = await w.page();
  assert.deepEqual([r.state, r.who, r.named, r.places.length], ["no-agent", null, "Codex", 2]);
  w.settings(); put(w.preset, "---\ncommand: opencode\n---\nAsk.\n");
  r = await w.page();
  assert.deepEqual([r.state, r.named], ["no-agent", "opencode"]);
  asking(w);
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  r = await w.page();
  assert.deepEqual([r.state, r.who.name, r.places.length], ["not-running", "Claude Code", 2]);
});

test("a page that heard reading hears when there's more, and one that was read doesn't", async () => {
  const w = await ready((w) => w.config(), { runs: { answer: 1 } }), slow = w.m.line(), whole = w.m.line(), said = (l) => l.said.filter((o) => o.event === "changed" && o.what === "files").length;
  assert.equal((await w.m.ask(slow, "spec_starts")).state, "reading");
  w.m.specs.times.answer = 20000;
  assert.equal((await w.page({}, whole)).state, "ready");
  w.m.reads.gate.nudge("files", "acme");
  await until(() => said(slow));
  assert.deepEqual([said(slow), said(whole)], [1, 0]);
  await w.page({}, slow);
  w.m.reads.gate.nudge("files", "acme");
  await wait(300);
  assert.equal(said(slow), 1, "it has the page now");
});

test("only repos of the workspace's own: none without a commit, none that's only a folder in one, none that's a link out", async () => {
  const w = await ready((w) => {
    fs.mkdirSync(`${w.root}/empty`); git(`${w.root}/empty`, "init", "-q", "-b", "main");
    put(`${w.root}/big/sub/a.txt`, "a"); git(`${w.root}/big`, "init", "-q", "-b", "main"); git(`${w.root}/big`, "add", "."); git(`${w.root}/big`, "commit", "-q", "-m", "a");
    fs.mkdirSync(`${w.root}/plain`);
    w.config({ folders: ["empty", "big/sub", "plain", "gone", "app"] });
  });
  assert.deepEqual((await w.page()).places.map((p) => p.name), ["app"]);
});

test("the repos are there, and none has a branch to start from: that's said, and not that the folder is gone", async () => {
  const w = await ready((w) => {
    fs.mkdirSync(`${w.root}/empty`); git(`${w.root}/empty`, "init", "-q", "-b", "main");
    git(w.web = `${w.root}/web`, "checkout", "-q", "--detach"); git(w.web, "branch", "-m", "main", "other");
    w.config({ folders: ["empty", "web"] });
  }), r = await w.page();
  assert.deepEqual([r.state, r.place, r.places, r.who, r.named], ["no-branch", null, [], null, null]);
  w.config({ folders: ["empty", "web", "app"] });
  assert.deepEqual([(await w.page()).state, (await w.page()).places.map((p) => p.name), (await w.page({ place: "aaaaaaaaaaaa" })).state], ["ready", ["app"], "no-folder"]);
  const a = await w.asks(IDEA);
  git(w.app, "checkout", "-q", "--detach"); git(w.app, "branch", "-m", "main", "other");
  assert.deepEqual([(await w.presses(a)).r, w.e.runs.length], [{ is: "no", why: "changed" }, 0]);
});

// --- the same as in Herdr's window ---

const HARD = `Say "hi" to $(touch "$HOME/ran") and \`touch ran\`\n\n> quoted\n--flag @file /compact\r\n'end' \\ \u2028 💡`;
const sameAs = [
  ["the preset that comes with Specs", IDEA, (w) => fs.rmSync(w.preset), { sig: "good" }],
  ["the preset for all workspaces, with quotes, blanks, a shell's signs and line breaks", `  ${HARD}\n `, () => {}],
  ["the workspace's own preset, and a pick for every workspace", "Größere Küche — für alle!", (w) => { put(`${w.h}/.herdr/workspaces/acme/agents/spec.md`, "---\ncommand: env A=b claude\n---\nMine.\n"); w.settings({ spec: { agent: "claude", model: "sonnet", effort: "low" } }); }],
  ["the workspace's own pick over that one, another agent", "日本語だけ", (w) => { w.settings({ spec: { model: "sonnet" } }); w.config({ decisions: { agents: { spec: { agent: "pi", model: "gpt-6" } } } }); }, { sig: "good" }],
  ["its own pick that isn't installed: the one for every workspace", IDEA, (w) => w.config({ decisions: { agents: { spec: { agent: "codex" } } } })],
  ["a mistake where its own pick is", IDEA, (w) => { w.settings({ spec: { model: "haiku" } }); w.config({ decisions: { agents: { spec: { agent: "claude", model: "opus" } }, keep: "nowhere" } }); }],
  ["without the launcher", IDEA, (w) => w.window({ "workspaces.launcher": false })],
  ["without the launcher, on Pi", "@all of it", (w) => { w.window({ "workspaces.launcher": false }); put(w.preset, "---\ncommand: pi\n---\n"); }, { sig: "good" }],
  ["a preset without instructions", IDEA, (w) => put(w.preset, "---\ncommand: claude --model opus\n---\n")],
  ["out of the repos", IDEA, (w) => w.config({ decisions: { keep: "out" } })],
  ["a workspace without a repo", IDEA, (w) => w.config({ folders: [] })],
  ["from what origin has, with a name that's taken there and one here", IDEA, (w) => {
    git(w.h, "clone", "-q", "--bare", w.app, `${w.h}/origin.git`); git(w.app, "remote", "add", "origin", `${w.h}/origin.git`);
    git(w.app, "push", "-q", "origin", `main:trunk`, `main:spec/${SLUG}`); git(w.app, "fetch", "-q", "origin"); git(w.app, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    git(w.app, "commit", "-q", "--allow-empty", "-m", "not there yet"); git(w.app, "branch", `spec/${SLUG}-2`); put(`${w.trees}/app/spec-${SLUG}-3/x`, "x");
  }],
  ["worktrees elsewhere, by the window's own setting", IDEA, (w) => put(`${w.h}/.config/herdr-app/settings.json`, { worktrees: { directory: "~/trees/" } })],
];
for (const [name, idea, before, more = {}] of sameAs) test(`the same as the window starts: ${name}`, async () => {
  const w = await ready(before), v = await made(before), { r } = await w.starts(idea, more);
  assert.equal(r.is, "in", JSON.stringify(r));
  const page = await w.page(), out = page.places[0].branch === null, its = w.got(w.e.runs[0]), theirs = await inWindow(v, { text: idea, where: out ? "out" : "app" });
  const mine = (s) => String(s).split(w.h).join(v.h);
  // Without the launcher Herdr gives the task to the agent as it has to be, and here start.js does.
  const own = its.argv[0] === "herdr-ws-agent" || its.argv.includes("herdr-ws-agent") ? its.argv : its.argv.slice(0, theirs.argv.length);
  assert.deepEqual([own.map(mine), mine(its.task).trimStart(), mine(its.cwd)], [theirs.argv, theirs.task, theirs.cwd]);
  assert.equal(its.checked === null, !its.argv.includes("--instructions"));
  if (its.checked !== null) assert.equal(mine(its.checked), fs.readFileSync(theirs.argv[theirs.argv.indexOf("--instructions") + 1], "utf8"));
  const [a, b] = [w.left(), v.left()], names = (l) => [l.branches.map((x) => x.split(" ")[0]), l.trees.map(mine), l.folders, l.entries];
  assert.deepEqual(names(a), names(b));
  if (theirs.made.branch) assert.equal(git(its.cwd, "rev-parse", "HEAD") === git(w.app, "rev-parse", "main"), git(theirs.cwd, "rev-parse", "HEAD") === git(v.app, "rev-parse", "main"));
  assert.equal(fs.existsSync(`${w.h}/ran`), false);
});

test("60 KB go in word for word, and one byte more doesn't", async () => {
  const w = await ready(), idea = "word ".repeat(12288), { r } = await w.starts(idea);
  assert.equal(r.is, "in");
  assert.equal(w.got(w.e.runs[0]).task, specTask({ workspace: "acme", wsName: "Acme", text: idea, where: { kind: "repo", repo: "app", path: "~/.herdr/worktrees/app/spec-word-word-word-word-word", branch: "spec/word-word-word-word-word", base: "main", fresh: true } }));
  assert.ok(!w.e.runs[0].argv.some((a) => a.includes("word")));
  for (const [bad, why] of [[`${idea}wordwords`, "long"], [" \n ", "text"], ["a\0b", "text"]]) assert.equal((await w.starts(bad)).r.why, why);
  assert.equal(w.e.runs.length, 1);
});

test("a space of its own for a worktree, the workspace's own out of the repos; the chat has the idea alone, and the new spec is looked for", async () => {
  for (const keep of ["repos", "out"]) {
    const said = [], w = await ready((w) => w.config({ decisions: keep === "out" ? { keep } : {} }), { chat: { starts() {}, went: (...a) => said.push(a[2].text) } }), asked = [];
    w.m.reads.papers.expects = (...a) => asked.push(a);
    const { r } = await w.starts(IDEA), [run] = w.e.runs, space = run.labels["herdr.space"], specs = keep === "out" ? `${w.h}/.herdr/workspaces/acme/specs` : `${fs.realpathSync(`${w.trees}/app/spec-${SLUG}`)}/docs/specs`;
    assert.deepEqual([r.is, keep === "out" ? space : /^sp[0-9a-f]{32}$/.test(space), said, asked], ["in", keep === "out" ? "s-acme" : true, [IDEA], [["acme", specs, { id: r.session, made: r.made }]]]);
  }
});

test("its tab is named as Specs in the window names it, and only there", async () => {
  for (const keep of ["repos", "out"]) {
    const w = await ready((w) => w.config({ decisions: keep === "out" ? { keep } : {} })), theirs = await inWindow(w, { text: "Theirs first", where: keep === "out" ? "out" : "app" });
    assert.equal(says((await w.starts("Mine second")).r), "in");
    assert.deepEqual([theirs.name, startOf(w.e.runs[0].labels).name], keep === "out" ? ["Start spec", "Start spec"] : ["theirs-first", "mine-second"]);
  }
});

test("the Mac's part begins again before the agent made its spec: its folder is looked at again, once, and the spec is there within 5 seconds", async () => {
  for (const keep of ["repos", "out"]) {
    const w = await ready((w) => w.config({ decisions: keep === "out" ? { keep } : {} })), { r } = await w.starts(IDEA), run = w.e.runs[0];
    w.e.answers = "refuse"; await w.starts("Another"); w.e.answers = "ok"; // a no isn't looked for
    // Another session of a phone's, one whose folder is nobody's, and one that only says it's a spec's.
    w.e.add({ cwd: w.root, argv: [], labels: { ...run.labels, "ws.phone": `acme/${ANN.id}/${"0".repeat(16)}` } });
    await w.m.ends();
    const asked = [], { m } = await w.begin(), { papers } = m.reads, { expects } = papers, tick = setInterval(() => m.reads.look(), 1000);
    papers.expects = function (...a) { asked.push(a); return expects.apply(this, a); };
    ends.push(() => clearInterval(tick));
    const dir = keep === "out" ? `${w.h}/.herdr/workspaces/acme/specs` : `${fs.realpathSync(run.cwd)}/docs/specs`;
    await until(() => asked.length);
    await until(async () => (await m.ask(w.l, "specs")).read, 20000);
    await wait(1500);
    assert.deepEqual(asked, [["acme", dir, { id: r.session, made: r.made }]]);
    // Within 5 seconds, for one of three: a busy Mac tells of a save seconds late now and then, and never telling would be the look each minute.
    let took = Infinity;
    for (let i = 1; took >= 5000 && i <= 3; i++) {
      const since = Date.now(), title = `Later ${i}`;
      put(`${dir}/later-${i}/spec.md`, `---\ntitle: "${title}"\nstatus: shaping\nproposed_by: claude ${r.session}\ndecisions: []\ndocuments: []\n---\n\n# ${title}\n\n## Problem\n\nPeople wait.\n`);
      await until(async () => (await m.ask(w.l, "specs")).specs.some((s) => s.title === title), 15000);
      console.log(`file to phone after a restart: ${took = Date.now() - since} ms`);
    }
    assert.ok(took < 5000);
    clearInterval(tick);
  }
});

test("nothing of the idea, its branch or a full path stands anywhere but in the agent's task", async () => {
  const w = await ready(), { r, n } = await w.starts(IDEA);
  w.e.answers = "refuse";
  const two = await w.starts("A pantry list");
  assert.deepEqual([r.is, two.r.why], ["in", "engine"]);
  await over(w);
  const files = fs.readdirSync(w.m.dir, { recursive: true }).map((f) => path.join(w.m.dir, f)).filter((f) => fs.statSync(f).isFile() && !f.includes("/tasks/")), { "ws.phone.name": name, ...labels } = w.e.runs[0].labels, all = [...files.map((f) => fs.readFileSync(f, "utf8")), JSON.stringify([w.m.logs, labels, r, two.r])].join("\n");
  for (const word of ["kitchen", "pantry", w.h, "worktrees"]) assert.ok(!all.toLowerCase().includes(word.toLowerCase()), word);
  assert.deepEqual([startOf(w.e.runs[0].labels).act, name], [n, SLUG]); // the tab's name alone
  assert.deepEqual(w.m.file().trim().split("\n").map((l) => JSON.parse(l).look).filter(Boolean), [{ what: "spec", on: "Claude Code", how: "app" }, { what: "spec", on: "Claude Code", how: "app" }]);
});

// --- something else than what was shown ---

test("changed between the page and Start: nothing starts, nothing is left, and one word says why", async () => {
  const w = await ready(), tries = [
    [() => w.config({ decisions: { on: false } }), { is: "no", why: "off", off: "specs" }], [() => w.settings({ experimental: {} }), { is: "no", why: "off", off: "specs" }],
    [() => put(w.preset, PRESET.replace("real", "hard")), { is: "no", why: "changed" }], [() => w.settings({ spec: { agent: "claude", model: "haiku" } }), { is: "no", why: "changed" }], [() => w.settings({ spec: { agent: "codex" } }), { is: "no", why: "who" }],
    [() => fs.writeFileSync(w.ws, "{ nope"), { is: "no", why: "changed" }],
    [() => w.config({ decisions: { keep: "out" } }), { is: "no", why: "changed" }], [() => w.config({ name: "Shop" }), { is: "no", why: "changed" }], [() => w.config({ folders: ["web"] }), { is: "no", why: "place" }],
    [() => git(w.app, "branch", "-m", "main", "master"), { is: "no", why: "changed" }, () => git(w.app, "branch", "-m", "master", "main")],
    [() => fs.renameSync(w.app, `${w.h}/away`), { is: "no", why: "place" }, () => fs.renameSync(`${w.h}/away`, w.app)],
    [() => put(`${w.h}/off.json`, ["acme"]), { error: "not_there" }, () => put(`${w.h}/off.json`, [])],
  ];
  for (const [change, want, back = () => {}] of tries) {
    const a = await w.asks(IDEA);
    change();
    assert.deepEqual([change.toString(), (await w.presses(a)).r], [change.toString(), want]);
    back(); w.config(); w.settings(); asking(w);
    bare(w);
  }
  assert.equal(w.e.runs.length, 0);
  const a = await w.asks(IDEA);
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  assert.deepEqual(await w.send(a), { is: "no", why: "engine" });
  bare(w);
});

test("switched off, or the engine gone, while Git makes the worktree: no agent, and it's taken back", async () => {
  for (const [change, want] of [[(w) => w.config({ decisions: { on: false } }), { is: "no", why: "off", off: "specs" }], [(w) => put(`${w.h}/off.json`, ["acme"]), { error: "not_there" }], [(w) => w.e.close(), { is: "no", why: "engine" }]]) {
    const w = await ready((w) => w.hook(HOLD)), a = await w.asks(IDEA);
    put(`${w.h}/hold`, "");
    const going = w.send(a);
    await until(() => fs.existsSync(`${w.h}/begun`), 60000); // the person's shell and Git come first, and only their files say how far they are
    assert.deepEqual([(await w.m.start.runs.values().next().value.says).step, w.left().trees.length], ["tree", 1]);
    await change(w);
    fs.rmSync(`${w.h}/hold`);
    assert.deepEqual(await going, want);
    await over(w);
    assert.equal(w.e.runs.length, 0);
    bare(w);
  }
});

test("Specs switched off after it was read, and before the engine is asked: read once more", async () => {
  const w = await ready((w) => w.config({ decisions: { keep: "out" } })), a = await w.asks(IDEA), { lists } = w.m.starts;
  w.m.starts.lists = function (...x) { w.config({ decisions: { on: false } }); w.m.starts.lists = lists; return lists.apply(this, x); };
  assert.deepEqual([(await w.presses(a)).r, w.e.runs.length], [{ is: "no", why: "off", off: "specs" }, 0]);
});

test("the phone goes away while Git makes the worktree: it starts all the same", async () => {
  const w = await ready((w) => w.hook(HOLD)), a = await w.asks(IDEA);
  put(`${w.h}/hold`, "");
  w.send(a).catch(() => {});
  await until(() => fs.existsSync(`${w.h}/begun`), 60000); // the person's shell and Git come first, and only their files say how far they are
  w.l.end();
  await until(() => !w.m.reads.on);
  fs.rmSync(`${w.h}/hold`);
  assert.equal((await w.end(a.n)).is, "in");
});

test("an agent that never asks takes a signature, also when only the new worktree says so", async () => {
  const w = await ready();
  put(w.preset, PRESET.replace("claude", "claude --dangerously-skip-permissions"));
  const r = await w.page();
  assert.deepEqual([r.who.asks, r.who.sign, (await w.starts(IDEA)).r.why, (await w.starts(IDEA, { asks: "yes" })).r.why, (await w.starts(IDEA, { sig: "bad" })).r.why], ["never", true, "signature", "changed", "signature"]);
  bare(w);
  assert.equal(says((await w.starts(IDEA, { sig: "good" })).r), "in");
  asking(w);
  const at = `${w.root}/web`, set = `${at}/.claude/settings.json`;
  put(set, { permissions: { defaultMode: "bypassPermissions" } }); git(at, "add", "."); git(at, "commit", "-q", "-m", "never ask"); fs.rmSync(set);
  const { places: [, web] } = await w.page(), two = await w.page({ place: web.place });
  assert.equal(two.who.asks, "yes");
  for (const sig of [undefined, "good"]) assert.equal((await w.starts(IDEA, { place: web.place, sig })).r.why, "changed");
  bare(w, at);
  assert.equal(w.e.runs.length, 1);
});

// --- the worktree ---

test("it can't be made: no agent, no worktree, no branch, Git's own words, and everybody else's as they were", async () => {
  const full = async (w) => { put(`${w.h}/file`, ""); put(`${w.h}/.config/herdr-app/settings.json`, { worktrees: { directory: "~/file" } }); };
  for (const [name, before, said] of [["its folder can't be made", full, /file/], ["a hook that fails", (w) => w.hook('echo "no room for $HOME/x" >&2; exit 3'), /no room for ~\/x/], ["a hook that ends Git", (w) => w.hook("kill -9 $PPID"), null], ["Git ended in the middle", (w) => slowly(w, "kill -9 0"), null]]) {
    const w = await ready((w) => { git(w.app, "branch", "spec/other"); git(w.app, "worktree", "add", "-q", "-b", `spec/${SLUG}`, `${w.h}/mine`); return before(w); });
    const was = w.left(), { r } = await w.starts(IDEA);
    assert.deepEqual([name, r.is, r.why, w.e.runs.length], [name, "no", "tree", 0]);
    if (said) assert.match(r.said, said);
    assert.ok(!r.said.includes(w.h));
    await over(w);
    assert.deepEqual(w.left(), was, name);
  }
});

test("Git takes longer than it may: ended, no, and nothing left", async () => {
  const w = await ready((w) => w.hook('touch "$HOME/begun"; sleep 30'), { runs: { long: 5000 } }), { r } = await w.starts(IDEA);
  assert.deepEqual([r.is, r.why, fs.existsSync(`${w.h}/begun`)], ["no", "tree", true]);
  bare(w);
});

test("the same idea from two phones and from the window at the same moment: each has a branch and a folder of its own", async () => {
  const w = await ready();
  for (let i = 0; i < 4; i++) {
    const idea = `Garden ${i} plan`, slug = `garden-${i}-plan`, [a, b] = [await w.asks(idea), await w.asks(idea, { phone: BEN })], line = w.m.line();
    // As launch.js makeTree() does it: when somebody was faster it fails, and takes the next name.
    const window = (async () => { for (let n = 1; ; n++) { const name = n > 1 ? `spec/${slug}-${n}` : `spec/${slug}`, to = `${w.trees}/app/${name.replace("/", "-")}`; await wait(0); if (fs.existsSync(to)) continue; try { git(w.app, "worktree", "add", "-q", "--no-track", "-b", name, to, "main"); return to; } catch (e) { if (n > 9) throw e; } } })();
    const [{ r: x }, { r: y }, z] = await Promise.all([w.presses(a), w.presses(b, line, BEN), window]), its = w.e.runs.slice(-2).map((r) => r.cwd);
    assert.deepEqual([x.is, y.is, new Set([...its, z]).size], ["in", "in", 3], JSON.stringify({ i, ann: x, ben: y, its, window: z }));
    const heads = [...its, z].map((t) => git(t, "symbolic-ref", "--short", "HEAD")).sort();
    assert.deepEqual(heads, [`spec/${slug}`, `spec/${slug}-2`, `spec/${slug}-3`]);
  }
});

test("one is taken back while another of the same idea stays", async () => {
  const w = await ready();
  assert.equal(says((await w.starts(IDEA)).r), "in");
  const was = w.left();
  w.e.answers = "refuse";
  assert.equal((await w.ends(IDEA)).why, "engine");
  assert.deepEqual(w.left(), was);
});

test("the engine's no, and an agent that ended at once: taken back. Nobody can tell: it stays", async () => {
  const w = await ready();
  w.e.answers = "refuse";
  assert.equal((await w.ends(IDEA)).why, "engine");
  bare(w);
  w.e.answers = "ok"; w.e.plays = (t) => w.e.ends(t, 1, "not signed in");
  const { r, n } = await w.starts(IDEA);
  assert.deepEqual([r.why, (await w.did(n)).why], ["ended", "ended"]);
  await over(w);
  bare(w);
  w.e.plays = () => {}; w.e.answers = "lost";
  w.e.once("run", () => { for (const s of w.e.socks) s.destroy(); });
  assert.equal((await w.starts(IDEA)).r.is, "unsure");
  await wait(300);
  assert.deepEqual([w.left().trees.length, w.left().branches.length], [1, 2]);
});

const kept = (w) => trashed(w.h).map((t) => [path.relative(w.trees, t.from), t.at]);
const was = (n) => `spec-${SLUG}-not-started-${n}`; // what a worktree is called from when it's taken back
test("an ordinary failure puts nothing into the Trash", async () => {
  const w = await ready((w) => { put(`${w.app}/.gitignore`, ".env\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "i"); });
  w.e.answers = "refuse";
  assert.deepEqual((await w.starts(IDEA)).r, { is: "no", why: "engine" });
  bare(w);
  assert.deepEqual(kept(w), []);
  // Told not to look at a file that isn't there, as Git itself does with a part of a repo: that's as made.
  w.e.once("run", (r) => { git(r.cwd, "update-index", "--skip-worktree", "a.txt"); fs.rmSync(`${r.cwd}/a.txt`); });
  assert.deepEqual((await w.starts(IDEA)).r, { is: "no", why: "engine" });
  bare(w);
  assert.deepEqual(kept(w), []);
});
const LIB = (w) => { const lib = `${w.h}/lib`; put(`${lib}/l.txt`, "l\n"); git(lib, "init", "-q", "-b", "main"); git(lib, "add", "."); git(lib, "commit", "-q", "-m", "l"); git(w.app, "-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "vendor"); git(w.app, "commit", "-q", "-m", "s"); };
const FILL = "unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; git -c protocol.file.allow=always submodule update --init -q";
const whole = [ // name, what's in the repo before, what happens as the engine is asked (or null: Git's part itself fails), what has to lie in the Trash
  ["a hook that fails and leaves a file", (w) => w.hook("echo x > made.txt; exit 3"), null, { "made.txt": "x\n" }],
  ["a hook that fails and changes a file", (w) => w.hook("echo y > a.txt; exit 3"), null, { "a.txt": "y\n" }],
  ["a hook that leaves a file, then the engine's no", (w) => w.hook("echo x > made.txt"), () => {}, { "made.txt": "x\n" }],
  ["a hook that fills the submodules", (w) => { LIB(w); w.hook(FILL); }, () => {}, { "vendor/l.txt": "l\n" }],
  ["line ends that make it look changed", (w) => { put(`${w.app}/crlf.txt`, "a\r\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "c"); put(`${w.app}/.gitattributes`, "*.txt text eol=lf\n"); git(w.app, "add", ".gitattributes"); git(w.app, "commit", "-q", "-m", "at"); }, () => {}, null],
  ["a file of a person's", () => {}, (at) => put(`${at}/mine.txt`, "mine"), { "mine.txt": "mine" }],
  ["one that Git ignores", (w) => { put(`${w.app}/.gitignore`, ".env\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "i"); }, (at) => put(`${at}/.env`, "MINE=1"), { ".env": "MINE=1" }],
  ["one that Git is set not to speak of", (w) => git(w.app, "config", "status.showUntrackedFiles", "no"), (at) => put(`${at}/mine.txt`, "mine"), { "mine.txt": "mine" }],
  ...["skip-worktree", "assume-unchanged"].map((flag) => [`one of Git's that it was told not to look at (${flag})`, () => {}, (at) => { git(at, "update-index", `--${flag}`, "a.txt"); put(`${at}/a.txt`, "mine"); }, { "a.txt": "mine" }]),
  ["a filter that Git doesn't find", (w) => { put(`${w.app}/b.odd`, "b\n"); put(`${w.app}/.gitattributes`, "*.odd filter=odd\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "b"); git(w.app, "config", "filter.odd.smudge", "cat"); git(w.app, "config", "filter.odd.clean", "no-such-program"); git(w.app, "config", "filter.odd.required", "true"); }, (at) => fs.utimesSync(`${at}/b.odd`, 1, 1), { "b.odd": "b\n" }],
];
for (const [name, before, does, files] of whole) test(`taken back whole, and what's in it lies in the Trash: ${name}`, async () => {
  const w = await ready(before);
  if (does) { w.e.answers = "refuse"; w.e.once("run", (r) => does(r.cwd)); }
  const { r, n } = await w.starts(IDEA), end = r.is === "running" ? await w.end(n) : r;
  assert.deepEqual([end.is, end.why, "left" in end], ["no", does ? "engine" : "tree", false]);
  await over(w);
  bare(w);
  const had = kept(w);
  if (files) assert.deepEqual([had.map(([from]) => from), Object.fromEntries(Object.keys(files).map((f) => [f, fs.readFileSync(`${had[0][1]}/${f}`, "utf8")]))], [[`app/${was(n)}`], files]);
  assert.ok(!w.m.logs.join("\n").includes("stays"));
});
test("a filter that only the person's shell finds: Git finds it here too, so nothing goes into the Trash", async () => {
  const w = await ready((w) => {
    put(`${w.h}/bin/odd-filter`, "#!/bin/sh\nexec cat\n"); fs.chmodSync(`${w.h}/bin/odd-filter`, 0o755);
    for (const f of [".zshrc", ".bash_profile"]) put(`${w.h}/${f}`, 'echo SHELL-FILES-SAY-THIS\nexport PATH="$HOME/bin:$PATH"\n');
    put(`${w.app}/b.odd`, "b\n"); put(`${w.app}/.gitattributes`, "*.odd filter=odd\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "b");
    for (const k of ["smudge", "clean"]) git(w.app, "config", `filter.odd.${k}`, "odd-filter");
    git(w.app, "config", "filter.odd.required", "true");
  });
  w.e.answers = "refuse"; w.e.once("run", (r) => fs.utimesSync(`${r.cwd}/b.odd`, 1, 1)); // so Git has to read it again
  assert.equal((await w.ends(IDEA)).why, "engine");
  bare(w);
  assert.deepEqual([kept(w), fs.readdirSync(`${w.m.dir}/specruns`)], [[], []]);
});
test("no Trash here: beside the workspaces when that's its disk, else it stays, and the phone hears that", async () => {
  const w = await ready(), bin = `${w.h}/.herdr/workspaces/.trash`;
  put(`${w.h}/no-trash`, "");
  w.e.answers = "refuse";
  w.e.once("run", (r) => put(`${r.cwd}/mine.txt`, "mine"));
  assert.deepEqual((await w.starts(IDEA)).r, { is: "no", why: "engine" });
  bare(w);
  const [one] = fs.readdirSync(bin);
  assert.equal(fs.readFileSync(`${bin}/${one}/mine.txt`, "utf8"), "mine");
  fs.rmSync(bin, { recursive: true });
  fs.symlinkSync("/dev", bin); // another disk
  assert.equal(w.m.specs.beside(w.app), null);
  w.e.once("run", (r) => put(`${r.cwd}/mine.txt`, "mine"));
  const { n } = await w.starts(IDEA);
  assert.deepEqual(await w.end(n), { is: "no", why: "engine", left: true });
  assert.deepEqual([w.left().trees.length, w.left().branches.length, fs.existsSync(`${w.left().trees[0]}/mine.txt`)], [1, 2, true]);
});
test("somebody's folder where the worktree was isn't touched, nor one that's put there right before the Trash", async () => {
  const w = await ready(), at = `${w.trees}/app/spec-${SLUG}`;
  w.e.answers = "refuse";
  w.e.once("run", (r) => { fs.renameSync(r.cwd, `${w.h}/moved`); put(`${at}/mine.txt`, "mine"); });
  const { n } = await w.starts(IDEA);
  assert.equal((await w.end(n)).left, true);
  assert.deepEqual([fs.readFileSync(`${at}/mine.txt`, "utf8"), kept(w)], ["mine", []]);
});
test("nobody's path leads there while it's looked at and taken away: what's written then finds no folder", async () => {
  for (const before of [() => {}, (w) => { LIB(w); w.hook(FILL); }]) {
    const w = await ready((w) => { put(`${w.app}/.gitignore`, ".env\n"); git(w.app, "add", "."); git(w.app, "commit", "-q", "-m", "i"); return before(w); }), at = `${w.trees}/app/spec-${SLUG}`, own = w.m.cards.git, said = [];
    const writes = () => { try { fs.writeFileSync(`${at}/.env`, "MINE=1"); said.push("wrote"); } catch (e) { said.push(e.code); } };
    w.m.cards.git = async function (dir, args, ...more) { const its = args[0] === "status" || (args[0] === "worktree" && args[1] === "remove"); if (its) writes(); const r = await own.call(this, dir, args, ...more); if (its) writes(); return r; };
    w.e.answers = "refuse";
    assert.equal((await w.ends(IDEA)).why, "engine");
    await over(w);
    bare(w);
    assert.ok(said.length > 1 && said.every((s) => s === "ENOENT"), String(said));
  }
});
for (const away of [false, true]) test(`somebody checks its branch out the moment it's free${away ? ", on a disk that's away then" : ""}: theirs isn't taken for it`, async () => {
  const w = await ready(), own = w.m.cards.git, disk = `${w.h}/disk`, at = `${disk}/app/spec-${SLUG}`; let once = 0;
  w.m.cards.git = async function (dir, args, ...more) { const r = await own.call(this, dir, args, ...more); if (args[0] === "worktree" && args[1] === "remove" && !once++) { git(w.app, "worktree", "add", "-q", at, `spec/${SLUG}`); if (away) fs.renameSync(disk, `${w.h}/away`); } return r; };
  w.e.answers = "refuse";
  const { n } = await w.starts(IDEA), end = await w.end(n);
  assert.deepEqual([end, once], [{ is: "no", why: "engine", left: true }, 1]);
  if (away) fs.renameSync(`${w.h}/away`, disk);
  assert.deepEqual([git(at, "status", "--porcelain"), w.left().branches.length], ["", 2]);
});
test("another worktree of the person's in a folder that ends the same, on a disk that's away: Git keeps it", async () => {
  const { w, n } = await killed('before: "step":"run"'), disk = `${w.h}/disk`, at = `${disk}/app/spec-${SLUG}`;
  git(w.app, "worktree", "add", "-q", "-b", "theirs", at); put(`${at}/s.txt`, "staged"); git(at, "add", "s.txt");
  fs.renameSync(disk, `${w.h}/away`);
  await w.begin();
  assert.deepEqual(await w.end(n), { is: "never", step: "tree" });
  fs.renameSync(`${w.h}/away`, disk);
  assert.deepEqual([git(at, "status", "--porcelain"), w.left().folders, w.left().branches.length], ["A  s.txt", [], 2]);
});
const REFUSES = (w) => { put(`${w.h}/no-trash`, ""); fs.mkdirSync(`${w.h}/.herdr/workspaces`, { recursive: true }); fs.symlinkSync("/dev", `${w.h}/.herdr/workspaces/.trash`); };
test("the Trash refuses one with submodules: it has its first name again, where Git knows it", async () => {
  const w = await ready((w) => { REFUSES(w); LIB(w); w.hook(FILL); });
  w.e.answers = "refuse"; w.e.once("run", (r) => { put(`${r.cwd}/mine.txt`, "mine"); git(r.cwd, "add", "mine.txt"); });
  const { n } = await w.starts(IDEA);
  assert.deepEqual([await w.end(n), w.left().folders], [{ is: "no", why: "engine", left: true }, [`spec-${SLUG}`]]);
  git(w.app, "worktree", "prune");
  assert.equal(git(kitchen(w), "status", "--porcelain"), "A  mine.txt");
});
for (const when of ["after the Trash refused it", "while it's looked at"]) test(`a person moves the one with the new name ${when}: it isn't one that went, so Git keeps it`, async () => {
  const w = await ready(REFUSES), { cards, specs } = w.m, { git: own } = cards, { takesBack } = specs, theirs = `${w.h}/theirs`; let mine, once = 0;
  const moves = () => { if (!once++) fs.renameSync(mine, theirs); };
  cards.git = async function (dir, args, ...more) { if (args[0] === "status" && when.startsWith("while")) moves(); return own.call(this, dir, args, ...more); };
  specs.takesBack = async function (x) { mine = `${kitchen(w)}-not-started-${x.act}`; try { return await takesBack.call(this, x); } catch (e) { moves(); throw e; } };
  w.e.answers = "refuse"; w.e.once("run", (r) => { put(`${r.cwd}/mine.txt`, "mine"); git(r.cwd, "add", "mine.txt"); });
  const { n } = await w.starts(IDEA);
  assert.deepEqual([await w.end(n), git(theirs, "status", "--porcelain"), w.left().branches.length], [{ is: "no", why: "engine", left: true }, "A  mine.txt", 2]);
});
test("that it goes is noted before it's looked at, so nothing stands between that look and Git's removing", async () => {
  const w = await ready(), { cards, presses } = w.m, { git: own } = cards, step = presses.step.bind(presses), did = [];
  presses.step = (x, s, note) => { if (note?.goes) did.push("goes"); return step(x, s, note); };
  cards.git = async function (dir, args, ...more) { if (args[0] === "status" || args[1] === "remove") did.push(args[0] === "status" ? "look" : "remove"); return own.call(this, dir, args, ...more); };
  w.e.answers = "refuse";
  assert.equal((await w.ends(IDEA)).why, "engine");
  assert.deepEqual(did, ["goes", "look", "remove"]);
});
test("somebody commits on it while the person's shell says its PATH: it keeps its name", async () => {
  const w = await ready(); let once = 0;
  w.m.specs.path = async () => { if (!once++) git(kitchen(w), "commit", "-q", "--allow-empty", "-m", "theirs"); return null; };
  w.e.answers = "refuse";
  const { n } = await w.starts(IDEA);
  assert.deepEqual([await w.end(n), w.left().folders], [{ is: "no", why: "engine", left: true }, [`spec-${SLUG}`]]);
});
test("a repo whose name has its é in two parts: taken back like any other", async () => {
  const NAME = "Cafe\u0301", w = await ready((w) => { w.repo(NAME); w.config({ folders: ["app", "web", NAME] }); }), { place } = (await w.page()).places.find((p) => p.name.normalize("NFC") === NAME.normalize("NFC"));
  w.e.answers = "refuse";
  for (const does of [() => {}, (at) => put(`${at}/mine.txt`, "mine")]) {
    w.e.once("run", (r) => does(r.cwd));
    const { r, n } = await w.starts(IDEA, { place });
    assert.deepEqual(r.is === "running" ? await w.end(n) : r, { is: "no", why: "engine" });
    bare(w, `${w.root}/${NAME}`);
  }
  assert.equal(kept(w).length, 1);
});
test("no branch in it, and its own was deleted: it stands, and the phone hears `left`, also from the next program", async () => {
  const frees = (at, w) => { git(at, "checkout", "-q", "--detach"); git(w.app, "branch", "-D", `spec/${SLUG}`); }, one = await ready();
  one.e.answers = "refuse"; one.e.once("run", (r) => frees(r.cwd, one));
  assert.deepEqual([await one.end((await one.starts(IDEA)).n), one.left().folders], [{ is: "no", why: "engine", left: true }, [`spec-${SLUG}`]]);
  const { w, n } = await killed('before: "step":"run"');
  frees(kitchen(w), w);
  await w.begin();
  assert.deepEqual([await w.end(n), w.left().folders], [{ is: "never", step: "tree", left: true }, [`spec-${SLUG}`]]);
});
const kitchen = (w) => `${w.trees}/app/spec-${SLUG}`;
for (const [name, does, sees] of [ // what a person did, and what has to be there still
  ["another branch in it", (at) => git(at, "switch", "-q", "-c", "theirs"), (w) => [git(kitchen(w), "branch", "--show-current"), "theirs"]],
  ["no branch in it", (at) => { git(at, "checkout", "-q", "--detach"); put(`${at}/mine.txt`, "mine"); }, (w) => [fs.readFileSync(`${kitchen(w)}/mine.txt`, "utf8"), "mine"]],
  ["its branch called something else", (at) => git(at, "branch", "-m", "theirs"), (w) => [git(kitchen(w), "branch", "--show-current"), "theirs"]],
  ["moved by hand", (at, w) => { put(`${at}/mine.txt`, "mine"); git(at, "add", "mine.txt"); fs.renameSync(at, `${w.h}/theirs`); }, (w) => [git(`${w.h}/theirs`, "status", "--porcelain"), "A  mine.txt"]],
  ["moved by hand, with a link in its place", (at, w) => { fs.renameSync(at, `${w.h}/theirs`); fs.symlinkSync(`${w.h}/theirs`, at); }, (w) => [`${fs.readdirSync(`${w.h}/theirs`)} ${fs.lstatSync(kitchen(w)).isSymbolicLink()} ${git(`${w.h}/theirs`, "status", "--porcelain")}`, ".git,a.txt true "]],
  ["moved by Git to a place that ends the same", (at, w) => { put(`${at}/mine.txt`, "mine"); fs.mkdirSync(`${w.h}/Work/app`, { recursive: true }); git(w.app, "worktree", "move", at, `${w.h}/Work/app/spec-${SLUG}`); }, (w) => [fs.readFileSync(`${w.h}/Work/app/spec-${SLUG}/mine.txt`, "utf8"), "mine"]],
  ["a folder that Git forgot", (at, w) => { fs.renameSync(at, `${w.h}/x`); git(w.app, "worktree", "prune"); fs.renameSync(`${w.h}/x`, at); }, (w) => [String(fs.readdirSync(kitchen(w))), ".git,a.txt"]],
]) test(`something of it stays, so the phone hears \`left\`: ${name}`, async () => {
  const w = await ready();
  w.e.answers = "refuse"; w.e.once("run", (r) => does(r.cwd, w));
  const { n } = await w.starts(IDEA), { why, ...end } = await w.end(n);
  assert.deepEqual([end, ["engine", "place"].includes(why)], [{ is: "no", left: true }, true]); // place: the agent's folder isn't there
  const [is, want] = sees(w);
  assert.deepEqual([is, w.left().branches.length, kept(w)], [want, name.startsWith("another") ? 3 : 2, []]);
  assert.ok(!/kitchen|\//.test(w.m.logs.join("\n")));
});
test("a hook that puts another branch into it: `left`", async () => {
  const w = await ready((w) => w.hook('unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; [ "$(git branch --show-current)" = theirs ] || git switch -q -c theirs; exit 0'));
  w.e.answers = "refuse";
  const { r, n } = await w.starts(IDEA), end = r.is === "running" ? await w.end(n) : r;
  assert.deepEqual([end.is, end.left, w.left().trees.length], ["no", true, 1]);
});
test("the repo's own .git is gone, and its folder lies in another repo: that one isn't asked, and nobody can tell until it's back", async () => {
  const { w, n } = await killed('before: "step":"run"');
  git(w.root, "init", "-q", "-b", "main"); git(w.root, "commit", "-q", "--allow-empty", "-m", "r");
  fs.renameSync(`${w.app}/.git`, `${w.h}/away`);
  await w.begin();
  await until(async () => (await w.did(n)).is === "unsure");
  assert.ok(fs.existsSync(`${kitchen(w)}/a.txt`));
  fs.renameSync(`${w.h}/away`, `${w.app}/.git`);
  assert.deepEqual(await w.end(n, ["running", "unsure"]), { is: "never", step: "tree" });
  bare(w);
});
test("a hook that commits: it stays, and the phone hears that, also from the next program", async () => {
  const w = await ready((w) => w.hook('unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; git -c user.name=a -c user.email=a@example.com commit -q --allow-empty -m "of a hook"; exit 3'));
  const { r, n } = await w.starts(IDEA), end = r.is === "running" ? await w.end(n) : r;
  assert.deepEqual([end.is, end.why, end.left, typeof end.said], ["no", "tree", true, "string"]);
  assert.deepEqual([w.left().trees.length, w.left().branches.length, kept(w)], [1, 2, []]);
  await w.m.ends();
  await w.begin();
  assert.deepEqual(await w.did(n), { is: "no", why: "tree", left: true });
});

test("what isn't only its own any more stays: a commit on it, a lock. Three looks, no name in the log, and then it's a no", async () => {
  for (const [name, does] of [["a commit", (at) => git(at, "commit", "-q", "--allow-empty", "-m", "mine")], ["a lock", (at) => git(at, "worktree", "lock", at)], ["a lock, and a file", (at) => { git(at, "worktree", "lock", at); put(`${at}/mine.txt`, "mine"); }]]) {
    const w = await ready();
    w.e.answers = "refuse";
    w.e.once("run", (r) => does(r.cwd));
    const { n } = await w.starts(IDEA);
    assert.deepEqual([name, await w.end(n)], [name, { is: "no", why: "engine", left: true }]);
    assert.deepEqual(kept(w), []);
    const l = w.left(), stays = w.m.logs.filter((s) => s.includes("stays"));
    assert.deepEqual([l.trees.length, l.branches.length, stays.length, w.m.logs.filter((s) => s.includes("what a start left")).length, /kitchen|\//.test(w.m.logs.join("\n"))], [1, 2, 1, 2, false], `${name}\n${w.m.logs.join("\n")}`);
  }
});

test("a branch that only has the name isn't its own: somebody made it again, or checked it out elsewhere", async () => {
  const w = await ready(), at = () => `${w.trees}/app/spec-${SLUG}`;
  w.e.answers = "refuse";
  w.e.once("run", (r) => { git(w.app, "worktree", "remove", r.cwd); git(w.app, "branch", "-D", `spec/${SLUG}`); git(w.app, "worktree", "add", "-q", "-b", `spec/${SLUG}`, at(), "main"); });
  assert.equal((await w.ends(IDEA)).why, "engine");
  assert.deepEqual([w.left().trees.length, w.left().branches.length], [1, 2], "the one with the name was made by somebody else");
  git(w.app, "worktree", "remove", at()); git(w.app, "branch", "-D", `spec/${SLUG}`);
  w.e.once("run", (r) => { git(w.app, "worktree", "remove", r.cwd); git(w.app, "worktree", "add", "-q", `${w.h}/elsewhere`, `spec/${SLUG}`); });
  const { n } = await w.starts(IDEA);
  assert.equal((await w.end(n)).why, "place");
  assert.ok(fs.existsSync(`${w.h}/elsewhere/a.txt`));
  assert.equal(git(`${w.h}/elsewhere`, "rev-parse", "HEAD"), git(w.app, "rev-parse", "main"));
});

test("Git ended before the new worktree had its branch: found by its folder, and only when it stays so", async () => {
  const w = await ready(), at = `${w.trees}/app/spec-garden`, x = (act) => ({ act, phone: ANN.id, ws: "acme", state: "begun", step: "tree", note: { pids: [] } }), mark = "0123456789abcdef";
  git(w.app, "update-ref", "--create-reflog", "-m", `herdr-phone ${mark}`, "refs/heads/spec/garden", "main");
  git(w.app, "worktree", "add", "-q", "--detach", at);
  const its = `${w.app}/.git/worktrees/spec-garden`;
  put(`${its}/locked`, "initializing"); put(`${its}/HEAD`, `${"0".repeat(40)}\n`); fs.rmSync(`${its}/index`);
  w.m.specs.repos.set(`${ANN.id}-${mark}`, w.app);
  await w.m.specs.undo(x(mark));
  bare(w);
  await w.m.specs.undo({ ...x("f".repeat(16)), note: undefined }); // one that never came to its worktree
});

test("Git's number is another program's by now: nothing of it runs any more, and that program is left alone", async () => {
  const w = await ready(), other = spawn("/bin/sleep", ["60"], { stdio: "ignore" }), x = { act: "0123456789abcdef", phone: ANN.id, ws: "acme", state: "begun", step: "tree", note: { pids: [other.pid] } };
  w.m.specs.repos.set(`${ANN.id}-${x.act}`, w.app);
  assert.equal(w.m.specs.runsOn(x), false);
  await w.m.specs.undo(x);
  assert.equal(other.exitCode ?? other.signalCode, null);
  other.kill("SIGKILL");
});

// --- the program ends in the middle ---

async function killed(point, before = () => {}, idea = IDEA) {
  const w = await made(before), m = part(w.h), l = m.line();
  // A page of a part that ends right after: the child is the one that starts.
  w.m = m; w.l = l;
  await until(() => m.reads.engine.state === "running");
  const a = await w.asks(idea, { is: (r) => r.who?.asks === "yes" }); // a settings file that isn't read in time makes it "unknown", and that needs a signature
  await m.ends();
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "child", w.h, point, a.text, idea], { stdio: ["ignore", "ignore", "inherit"] });
  let end = null;
  p.on("exit", (c, s) => { end = endOf(c, s); });
  try { await until(() => end !== null, 60000); } catch (e) { p.kill("SIGTERM"); throw e; }
  assert.equal(end, "SIGKILL");
  return { w, n: a.n };
}
test("killed while Git makes it: it runs for as long as Git does, and then it's never, with all of it gone", async () => {
  const { w, n } = await killed("in: tree", (w) => { slowly(w, `${HOLD}; cat`); put(`${w.h}/hold`, ""); });
  await w.begin();
  const now = await w.did(n);
  await wait(400);
  assert.deepEqual([now.is, now.step, (await w.did(n)).is, w.left().trees.length], ["running", "tree", "running", 1]);
  fs.rmSync(`${w.h}/hold`);
  assert.deepEqual([await w.end(n), w.e.runs.length], [{ is: "never", step: "tree" }, 0]);
  bare(w);
  assert.deepEqual(fs.readdirSync(`${w.m.dir}/specruns`), []);
});
for (const [name, does, files] of [
  ["as Git left it, Git takes it", () => {}, null],
  ["a person's file in it", (at) => put(`${at}/mine.txt`, "mine"), { "mine.txt": "mine" }],
  ["one that Git ignores", (at) => put(`${at}/.env`, "MINE=1"), { ".env": "MINE=1" }],
  ["a file of Git's that a person changed", (at) => put(`${at}/.gitignore`, "mine"), { ".gitignore": "mine" }],
  ["a person's file, and Git hadn't come to its branch", (at, its) => { put(`${its}/HEAD`, `${"0".repeat(40)}\n`); put(`${at}/mine.txt`, "mine"); }, { "mine.txt": "mine" }],
]) test(`killed while Git makes it, and Git with it: half a worktree goes too: ${name}`, async () => {
  const { w, n } = await killed("in: tree", (w) => { put(`${w.app}/.gitignore`, ".env\n"); slowly(w, 'touch "$HOME/begun"; sleep 0.3; kill -9 0'); });
  const its = `${w.app}/.git/worktrees/spec-${SLUG}`;
  await wait(600);
  assert.equal(fs.readFileSync(`${its}/locked`, "utf8").trim(), "initializing");
  does(`${w.trees}/app/spec-${SLUG}`, its);
  await w.begin();
  assert.deepEqual([await w.end(n), w.e.runs.length], [{ is: "never", step: "tree" }, 0]);
  bare(w);
  const had = kept(w);
  assert.deepEqual(had.map(([from, at]) => [from, Object.fromEntries(Object.keys(files ?? {}).map((f) => [f, fs.readFileSync(`${at}/${f}`, "utf8")]))]), files ? [[`app/${was(n)}`, files]] : []);
});
test("killed while a hook hangs: Git's ten minutes end for the next program too", async () => {
  const { w, n } = await killed("in: tree", (w) => w.hook('touch "$HOME/begun"; sleep 60'));
  await w.begin(); // with all of its ten minutes, or they could be over before anybody asks
  assert.equal((await w.did(n)).is, "running");
  w.m.specs.steps.times.long = 1500;
  assert.deepEqual(await w.end(n), { is: "never", step: "tree" });
  bare(w);
});
for (const point of ['before: "step":"tree"', 'after: "step":"tree"', 'before: "pids"', 'after: "pids"', 'before: "step":"run"']) test(`killed ${point.replace(/"/g, "")}: never, and nothing is left`, async () => {
  const { w, n } = await killed(point);
  await w.begin();
  const r = await w.end(n);
  assert.deepEqual([r.is, w.e.runs.length], ["never", 0]);
  bare(w);
});
const DIRTY = (w) => w.hook("echo x > made.txt; exit 3");
const SUBS = (w) => { LIB(w); w.hook(`${FILL}; echo x > made.txt; exit 3`); }; // Git doesn't move one with submodules in it
for (const [name, point, stood, before = DIRTY] of [ // stood: branches, worktrees Git knows, folders, in the Trash
  ["before its folder is noted", 'before: "took"', [2, 1, 1, 0]], ["before it's moved", 'after: "took"', [2, 1, 1, 0]], ["behind the move", "undo: behind worktree move", [2, 1, 1, 0]],
  ["before it's moved, with submodules", "undo: rename", [2, 1, 1, 0], SUBS], ["behind the move, with submodules", "undo: behind rename", [2, 1, 1, 0], SUBS],
  ["before it's noted that it goes", 'before: "goes"', [2, 1, 1, 0]], ["behind that", 'after: "goes"', [2, 1, 1, 0]],
  ["before the Trash", "undo: goes", [2, 1, 1, 0]], ["with the folder in the Trash, and Git still knowing it", "undo: went", [2, 1, 0, 1]], ["the same, with submodules", "undo: went", [2, 1, 0, 1], SUBS],
  ["with the worktree gone, and the branch there", "undo: update-ref -d", [2, 0, 0, 1]], ["with the branch gone too", "undo: behind update-ref -d", [1, 0, 0, 1]],
]) test(`killed while it's taken back, ${name}: the next program goes on`, async () => {
  const { w, n } = await killed(point, before), l = w.left();
  assert.deepEqual([l.branches.length, l.trees.length, l.folders.length, kept(w).length], stood);
  await w.begin();
  assert.deepEqual([await w.end(n), kept(w).map(([from, at]) => [from, fs.readFileSync(`${at}/made.txt`, "utf8")])], [{ is: "never", step: "tree" }, [[`app/${was(n)}`, "x\n"]]]);
  bare(w);
});
for (const point of ["undo: worktree remove", "undo: behind worktree remove"]) test(`killed around Git's own removing (${point}): the next program goes on, and nothing is in the Trash`, async () => {
  const { w, n } = await killed(point, (w) => w.hook("exit 3"));
  await w.begin();
  assert.deepEqual([await w.end(n), kept(w)], [{ is: "never", step: "tree" }, []]);
  bare(w);
});
for (const point of ["undo: behind worktree move", "undo: worktree remove"]) test(`killed (${point}), and half of it is gone: the rest goes into the Trash`, async () => {
  const { w, n } = await killed(point, (w) => w.hook("exit 3")), at = `${w.trees}/app/${was(n)}`;
  fs.rmSync(`${at}/.git`); put(`${at}/mine.txt`, "mine");
  await w.begin();
  assert.deepEqual([await w.end(n), kept(w).map(([from, at]) => [from, fs.readFileSync(`${at}/mine.txt`, "utf8")])], [{ is: "never", step: "tree" }, [[`app/${was(n)}`, "mine"]]]);
  bare(w);
});
test("killed before it's moved, and then a person moves it: it isn't one that this start took", async () => {
  for (const [point, before] of [['after: "took"', DIRTY], ["undo: rename", SUBS]]) {
    const { w, n } = await killed(point, before), at = `${w.trees}/app/spec-${SLUG}`;
    fs.renameSync(at, `${w.h}/theirs`);
    await w.begin();
    assert.deepEqual([await w.end(n), w.left().branches.length, w.left().entries.length, fs.readFileSync(`${w.h}/theirs/made.txt`, "utf8")], [{ is: "never", step: "tree", left: true }, 2, 1, "x\n"]);
  }
});
for (const [name, does] of [["", () => {}], [" and takes its branch away", (w) => git(w.app, "branch", "-D", `spec/${SLUG}`)]]) test(`killed behind the move, and then a person works in there on another branch${name}: it stays`, async () => {
  const { w, n } = await killed("undo: behind worktree move", DIRTY), at = `${w.trees}/app/${was(n)}`;
  fs.rmSync(`${w.app}/.git/hooks/post-checkout`);
  git(at, "switch", "-q", "-c", "theirs");
  does(w);
  await w.begin();
  assert.deepEqual([await w.end(n), fs.readFileSync(`${at}/made.txt`, "utf8"), kept(w)], [{ is: "never", step: "tree", left: true }, "x\n", []]);
});
test("a command for the Trash that outlives the program can't take the worktree of the same idea, started again", async () => {
  const { w, n } = await killed("undo: outlived", (w) => w.hook('[ -e "$HOME/good" ] && exit 0; echo x > made.txt; exit 3')), first = `${w.trees}/app/spec-${SLUG}`;
  await w.begin();
  assert.deepEqual(await w.end(n), { is: "never", step: "tree" });
  put(`${w.h}/good`, "");
  assert.equal(says((await w.starts(IDEA)).r), "in");
  put(`${first}/work.txt`, "the agent's");
  put(`${w.h}/go`, "");
  await until(() => fs.existsSync(`${w.h}/went`));
  assert.deepEqual([w.e.runs[0].cwd.endsWith(`/spec-${SLUG}`), fs.readFileSync(`${first}/work.txt`, "utf8"), kept(w).filter(([, at]) => fs.existsSync(at)).length], [true, "the agent's", 1]);
});
test("killed right before the engine is asked: nobody can tell, so it stays", async () => {
  const { w, n } = await killed('after: "step":"run"');
  await w.begin();
  assert.deepEqual([(await w.end(n)).is, w.left().trees.length, w.left().branches.length], ["unsure", 1, 2]);
});
test("killed in between, and its workspace switched off or gone, or its repo taken out of it: gone all the same", async () => {
  const one = await killed('before: "step":"run"');
  put(`${one.w.h}/off.json`, ["acme"]);
  await one.w.begin();
  await until(() => one.w.left().branches.length === 1);
  bare(one.w);
  const two = await killed('before: "step":"run"');
  two.w.config({ folders: ["web"] });
  await two.w.begin();
  assert.deepEqual(await two.w.end(two.n), { is: "never", step: "tree" });
  bare(two.w);
  const three = await killed('before: "step":"run"');
  fs.renameSync(path.dirname(three.w.ws), `${three.w.h}/no-workspace`);
  await three.w.begin();
  await until(() => three.w.left().branches.length === 1);
  bare(three.w);
  assert.deepEqual(await three.w.did(three.n), { error: "not_there" });
});
test("killed in between, and its repo's disk is away: nobody can tell for as long, then it's taken back and never", async () => {
  const { w, n } = await killed('before: "step":"run"');
  fs.renameSync(w.app, `${w.h}/away`);
  await w.begin();
  const line = w.m.line();
  await until(async () => (await w.m.ask(line, "start_did", { act: n })).is === "unsure");
  await wait(500); // ten looks
  assert.deepEqual([await w.did(n), w.m.logs.filter((s) => s.includes("what a start left")).length, w.m.logs.some((s) => s.includes("stays"))], [{ is: "unsure" }, 1, false]);
  await w.m.ends();
  await w.begin();
  const next = w.m.line();
  await until(async () => (await w.m.ask(next, "start_did", { act: n })).is === "unsure");
  fs.renameSync(`${w.h}/away`, w.app);
  await until(() => w.m.events(next).at(-1)?.is === "never");
  assert.deepEqual(await w.did(n), { is: "never", step: "tree" });
  bare(w);
});
for (const link of [false, true]) test(`the disk of the worktrees is away${link ? ", and their folder is a link to it" : ""}: it isn't forgotten there`, async () => {
  const { w, n } = await killed('before: "step":"run"', (w) => { if (link) { fs.mkdirSync(`${w.h}/disk`); fs.symlinkSync(`${w.h}/disk`, w.trees); } }), disk = link ? `${w.h}/disk` : w.trees;
  fs.renameSync(disk, `${w.h}/away`);
  await w.begin();
  const { path: own, takesBack } = w.m.specs; let asked = 0, looks = 0;
  Object.assign(w.m.specs, { path(x) { asked++; return own.call(this, x); }, takesBack(x) { looks++; return takesBack.call(this, x); } });
  await until(async () => (await w.did(n)).is === "unsure" && looks > 3);
  assert.deepEqual([w.left().trees.length, w.left().branches.length, asked < 2], [1, 2, true]); // the person's shell isn't started at each look
  fs.renameSync(`${w.h}/away`, disk);
  assert.equal((await w.end(n, ["running", "unsure"])).is, "never");
  bare(w);
});

test("the worker makes it and the others that start something new: each brings its call, and no kind is there without one", async () => {
  const w = await made(), dir = `${w.h}/.herdr/phone`, x = new Worker({ dir, keysFile: `${w.h}/.ssh/authorized_keys`, settingsFile: `${w.h}/.herdr/settings.jsonc`, user: "ann", hostKey: async () => null, around: async () => ({}), home: w.h, appHome: `${w.h}/.config/herdr-app`, socket: () => null }), names = x.gate.names();
  const CALLS = { spec_starts: ["spec"], hand_starts: ["hand", "second", "fork"], make_starts: ["terminal", "space", "scratch"] }, kinds = [...x.starting.more.keys()];
  for (const [call, its] of Object.entries(CALLS)) assert.ok(names.includes(call) && kinds.some((k) => its.includes(k)), call);
  // The app offers a kind by its call alone, so one of the new words that none of them stands for would never be seen.
  assert.deepEqual([Object.values(CALLS).flat().sort(), kinds.filter((k) => !["start", "continue", "card", "build"].includes(k) && !NEW.includes(k))], [[...NEW].sort(), []]);
  x.agentNumbers.look(); x.agentNumbers.stop();
  x.reads.stop();
});

test("Herdr's window is closed: the same start, by what it kept of its agents", async () => {
  const w = await ready();
  w.e.spaces = [];
  w.window({ "new-menu.agents": undefined });
  put(`${w.h}/.config/herdr-app/programs.json`, { programs: { claude: { name: "Claude Code", run: ["herdr-ws-agent", "claude"] } } });
  assert.equal(says((await w.starts(IDEA)).r), "in");
});
});
}
