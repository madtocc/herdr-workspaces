// What a phone reads right after something was done from it: nothing from before. And checkouts without a change, a hand-over that stands unsent in the
// agent's line, "Check again", and names. Through the Mac's part as it runs, with no window.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, mac, endAll, number, until, ANN } from "./phone-code-world.mjs";
import { KEY, PR, there } from "./phone-trouble-world.mjs";
import { made, list, ends } from "./phone-trees-world.mjs";

test.afterEach(endAll);
const MAC = { skip: process.platform !== "darwin" && "git's box is the Mac's own", timeout: 90000 };
const save = (at, name, text) => fs.writeFileSync(`${at}/${name}`, text);
async function begin(o, set = () => {}) {
  const w = world(), bare = `${w.h}/shop.git`;
  w.git(w.h, "init", "-q", "--bare", bare);
  w.git(w.shop, "remote", "set-url", "origin", bare);
  w.git(w.shop, "push", "-q", "-u", "origin", "main");
  w.git(w.shop, "remote", "set-head", "origin", "main");
  set(w);
  const m = await mac(w, o), at = async (dir) => (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === dir).key;
  const other = () => { const d = `${w.h}/other-${number()}`; w.git(w.h, "clone", "-q", bare, d); save(d, "theirs.txt", "1\n"); w.git(d, "add", "."); w.git(d, "commit", "-qm", "theirs"); w.git(d, "push", "-q", "origin", "main"); return w.git(d, "rev-parse", "HEAD"); };
  return { w, m, bare, at, other };
}
const known = (m, more) => until(async () => { const r = await m.ask("changes", { follow: true, ...more }); return r.state !== "reading" && r; }, 20000);
const open = async (m, place) => { const r = await m.ask("changes_files", { place, what: "open" }); return [r.files, r.state]; };
const nudges = (m, what) => m.own.said.filter((x) => JSON.stringify(x).includes(`"${what}"`) && x.re === undefined).length;

test("a commit's end: the files are read anew at once, and `changes` is told, also when nothing is heard of the folder", MAC, async () => {
  const { w, m, at } = await begin(), place = await at(w.cart);
  save(w.cart, "a.js", "a"); save(w.cart, "b.js", "b");
  await known(m);
  await until(async () => (await open(m, place))[0] === 2);
  const { seen } = await m.ask("git_look", { place }), told = nudges(m, "changes"), r = await m.ask("git_commit", { place, act: number(), seen: seen.commit, message: "Add two" });
  assert.equal(r.is, "in", JSON.stringify(r));
  assert.deepEqual(await open(m, place), [0, undefined]);
  await until(() => nudges(m, "changes") > told, 1500);
  const row = (await m.ask("changes", {})).rows.find((x) => x.place === place);
  assert.deepEqual([row.open, row.commits], [undefined, 2]);
});

test("after an update the old rows stand, with `reading`, until the new ones are in, and then it's told", MAC, async () => {
  const w = made(), t = w.tree("a");
  w.main("more.txt", "1\n"); w.git(w.shop, "fetch", "-q", "origin");
  const m = await mac(w), { trees } = m.worker, before = await list(m, { follow: true }), names = (r) => r.repos.flatMap((g) => g.rows.map((x) => x.branch)).sort(), x = before.repos.flatMap((g) => g.rows).find((r) => r.branch === t.branch);
  assert.ok(x.can.update, JSON.stringify(x));
  const { make } = trees;
  let go;
  const held = new Promise((r) => { go = r; });
  trees.times.wait = 100;
  trees.make = async function (...a) { await held; return make.apply(this, a); };
  const act = number(), r = await m.ask("tree_update", { place: x.place, act, seen: x.seen });
  assert.equal((r.is === "running" ? await ends(m, act) : r).is, "in");
  const now = await m.ask("trees", { follow: true }), told = nudges(m, "code");
  assert.deepEqual([now.reading, names(now)], [true, names(before)]);
  go();
  await until(() => nudges(m, "code") > told);
  assert.equal((await list(m)).repos.flatMap((g) => g.rows).find((r) => r.branch === t.branch).behind, 0);
  // Switched off: nothing of before stands any more.
  m.worker.gate.check(); w.off("acme"); m.worker.gate.check();
  assert.deepEqual(await m.ask("trees"), { error: "not_there" });
  assert.equal(trees.last.size, 0);
});

test("a reading that says the same as before is told too, to whoever heard `reading`", MAC, async () => {
  const w = made(), m = await mac(w), { trees } = m.worker;
  await list(m, { follow: true });
  const { make } = trees;
  let go;
  const held = new Promise((r) => { go = r; });
  trees.times.wait = 100;
  trees.make = async function (...a) { await held; return make.apply(this, a); };
  trees.anew("acme");
  assert.equal((await m.ask("trees", { follow: true })).reading, true);
  const told = nudges(m, "code");
  go();
  await until(() => nudges(m, "code") > told);
});

test("a list that takes longer than a phone waits is read once for its nudge, not on and on", MAC, async () => {
  const w = made(), m = await mac(w), { trees } = m.worker, { make } = trees;
  let reads = 0;
  trees.times.wait = 50;
  trees.make = async function (...a) { reads++; await new Promise((r) => setTimeout(r, 200)); return make.apply(this, a); };
  // As the app does it: it follows, and asks again each time it's told.
  let r = await m.ask("trees", { follow: true }), told = 0;
  assert.equal(r.reading, true);
  const end = Date.now() + 4000;
  while (Date.now() < end) { const n = nudges(m, "code"); if (n > told) { told = n; r = await m.ask("trees", { follow: true }); } await new Promise((x) => setTimeout(x, 20)); }
  assert.deepEqual([reads <= 2, r.reading, r.repos.length > 0], [true, undefined, true], `${reads} readings`);
  const before = reads; // once something was done it's read anew, however soon that is
  trees.anew("acme");
  await until(() => reads > before);
});

test("a commit right after the list was told of something: its row is read anew, or says that it's from before", MAC, async () => {
  const w = made(), m = await mac(w), { trees } = m.worker, t = w.tree("a");
  await list(m);
  await m.ask("trees", { follow: true });
  const place = (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === t.at).key, row = (r) => r.repos.flatMap((g) => g.rows).find((x) => x.place === place), n = nudges(m, "code");
  save(t.at, "new.txt", "1\n");
  await trees.read("acme");
  await until(() => nudges(m, "code") > n);
  const { seen } = await m.ask("git_look", { place }), r = await m.ask("git_commit", { place, act: number(), seen: seen.commit, message: "One" });
  assert.equal(r.is, "in", JSON.stringify(r));
  const now = await m.ask("trees", { follow: true });
  assert.ok(now.reading || row(now).open === 0, JSON.stringify(row(now)));
  assert.equal((await until(async () => { const x = await m.ask("trees", { follow: true }); return !x.reading && row(x); })).open, 0);
});

test("checkouts without a change, for who asks: by the fence of the rows, a hundred at most, and one of them can be pulled", MAC, async () => {
  const { w, m, at, other } = await begin({}, (w) => w.git(w.shop, "worktree", "add", "-q", "-b", "feat/idle", `${w.h}/work/trees/idle`)), shop = await at(w.shop), idle = await at(`${w.h}/work/trees/idle`), blog = await at(w.blog), cart = await at(w.cart);
  assert.equal((await known(m)).clean, undefined, "an app that doesn't ask hears nothing of it");
  const r = await known(m, { clean: true }), by = (a, b) => (a.place < b.place ? -1 : 1);
  assert.deepEqual(r.rows.map((x) => x.place), [cart]);
  assert.deepEqual([...r.clean].sort(by), [{ place: shop, name: "shop", branch: "main", kind: "project" }, { place: blog, name: "blog", branch: "main", kind: "project" }, { place: idle, name: "shop", branch: "feat/idle", kind: "worktree" }].sort(by));
  assert.equal((await known(m)).n, r.n, "the same number, asked for or not: or who follows would be told on and on");
  assert.ok(!JSON.stringify(r).includes(w.h));
  // One that's behind: its page has Pull.
  const theirs = other();
  let l = await m.ask("git_look", { place: shop, follow: true });
  l = await until(async () => { const x = await m.ask("git_look", { place: shop, fresh: true }); return x.can.pull && x; }, 20000);
  assert.equal(l.behind, 1);
  assert.equal((await m.ask("git_pull", { place: shop, act: number(), seen: l.seen.push })).is, "in");
  assert.equal(w.git(w.shop, "rev-parse", "HEAD"), theirs);
  // One with a file now is a row and no longer clean.
  save(w.blog, "new.md", "1\n");
  m.worker.reads.changes.done("acme", [`${w.blog}/.git`]); // the folder's watch may miss a save on a busy Mac
  await until(async () => { const x = await m.ask("changes", { clean: true }); return x.rows.some((y) => y.place === blog) && !x.clean.some((y) => y.place === blog); }, 10000);
});

test("a checkout of a workspace that's off, inside this one, is in neither list, and more than a hundred are cut", MAC, async () => {
  const { w, m, at } = await begin({}, (w) => {
    w.repo(`${w.h}/work/acme/secret`);
    w.put(".herdr/workspaces/hidden/workspace.jsonc", { name: "Hidden", root: `${w.h}/work/acme/secret`, folders: [], decisions: { keep: "out" } });
    w.off("hidden");
    for (let i = 0; i < 101; i++) w.git(w.shop, "worktree", "add", "-q", "-b", `idle/${i}`, `${w.h}/work/trees/idle-${i}`);
  });
  const r = await until(async () => { const x = await m.ask("changes", { follow: true, clean: true }); return x.state !== "reading" && x; }, 60000);
  assert.equal(r.clean.length, 100);
  assert.ok(!JSON.stringify(r).includes("secret"), "its name");
  assert.equal(r.looked, 104, "nor is it counted");
  assert.ok(await at(w.shop));
});

test("the agent doesn't take the Enter: `stands`, with its session; the record goes, and a second press types nothing on top", MAC, async () => {
  const { w, m, agent, look, press, book } = await there(), x = await agent(w.cart, "idle", "claude"), what = ["checks", "conflicts"], l = await look(what), act = number();
  m.engine.deaf = true;
  const r = await press(l, what, { act }), typed = x.line;
  assert.deepEqual([r.is, r.why, r.session, typed.trim()], ["no", "stands", x.address, l.text], JSON.stringify(r));
  assert.deepEqual(await m.did(act), r);
  assert.equal(await book.of(KEY), null);
  const again = await press(l, what);
  assert.deepEqual([again.is, again.why, again.session, x.line], ["no", "stands", x.address, typed]);
  // What's there is somebody's own by now: that's not ours.
  x.line = "my own words";
  assert.deepEqual([(await press(l, what)).why, x.line, m.engine.got], ["busy", "my own words", []]);
});

test("a hand that's still being made has no session and says `starting`", MAC, async () => {
  const { t, book } = await there();
  await book.take({ key: KEY, kinds: [], ws: "acme", at: Date.now(), since: Date.now(), by: "phone", state: "starting", agent: "an agent", act: number() }, () => false);
  const h = await t.hand("acme", ANN, { pr: PR });
  assert.deepEqual([h.state, h.session, h.who], ["starting", undefined, "an agent"]);
});

test("Check again asks origin and GitHub really, at most each 5 seconds; without it as before", MAC, async () => {
  const { w, m, at, other } = await begin(), shop = await at(w.shop), { gitDo } = m.worker, look = (more) => m.ask("git_look", { place: shop, ...more });
  let ahead = 0, asked = 0;
  gitDo.now = () => Date.now() + ahead;
  gitDo.pullOf = async (_ws, _place, _branch, ask, fresh) => { if (ask) asked += fresh ? 100 : 1; return null; };
  await look({ follow: true });
  await until(() => gitDo.fetching.size === 0 && gitDo.heard.size === 1);
  other();
  const { at: first } = [...gitDo.heard.values()][0];
  await look({ follow: true }); await look({ fresh: true });
  assert.deepEqual([gitDo.fetching.size, [...gitDo.heard.values()][0].at], [0, first], "5 seconds aren't over");
  ahead = 6000;
  await look({ follow: true });
  assert.equal(gitDo.fetching.size, 0);
  await look({ fresh: true });
  assert.equal((await until(async () => { const l = await look(); return l.behind && l; })).behind, 1);
  assert.equal(asked, 203);
});

test("Check again asks GitHub for the branch's pull request too", MAC, async () => {
  const w = world(), m = await mac(w), place = (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === w.cart).key, { prOpen } = m.worker;
  let ahead = 0;
  prOpen.now = () => Date.now() + ahead;
  await m.ask("git_look", { place, follow: true });
  assert.ok(await until(async () => (await m.ask("git_look", { place })).pr));
  w.gh.pull(12, { state: "CLOSED" });
  ahead = 6000;
  await m.ask("git_look", { place, follow: true });
  assert.ok((await m.ask("git_look", { place })).pr, "a minute isn't over");
  await m.ask("git_look", { place, fresh: true });
  await until(async () => !(await m.ask("git_look", { place })).pr);
});

test("GitHub is there again: a page that's followed says so without being asked, long before its minute is over", MAC, async () => {
  const w = world(), m = await mac(w, { pulls: { times: { each: 600000, runs: 300, tick: 25, again: 0, fresh: 0 } } }), { repos } = await m.worker.remotes.of("acme"), of = { repo: repos[0].key, number: 12, follow: true }, { pulls } = m.worker, { read } = pulls;
  await m.ask("pr", of);
  let away = true;
  pulls.read = { few: () => false, said: (t) => t, query: async (...a) => (away ? { trouble: { why: "offline" } } : read.query(...a)) };
  assert.equal((await m.ask("pr", { ...of, fresh: true })).pr.number, 12);
  await until(async () => pulls.pages.values().next().value.trouble?.why === "offline");
  const told = nudges(m, "code");
  away = false;
  await until(() => nudges(m, "code") > told, 5000);
  assert.equal((await m.ask("pr", of)).trouble, undefined);
});

test("who works in a folder is said by the agent's name, never by its key", MAC, async () => {
  const { m, w, agent, rec, book, hand, place } = await there(), x = await agent(w.cart, "working", "codex");
  await agent(w.cart, "working", "claude");
  assert.deepEqual((await m.ask("git_look", { place })).agents.map((a) => a.name).sort(), ["Claude Code", "Codex"]);
  await book.take(rec(null, { state: "starting", agent: "codex", terminal: undefined, made: undefined }), () => false);
  assert.equal((await hand({ pr: PR })).who, "Codex");
  assert.ok(x);
});
