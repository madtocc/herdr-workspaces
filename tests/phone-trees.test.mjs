// A workspace's worktrees from a phone (phone/trees.js, treejobs.js, treeread.js): the list, and one brought up to date. Real git in throwaway repos, a
// made-up GitHub, and an engine that a test moves by hand. An update that can't go in leaves all as it was.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { mac, endAll, until, number, ANN } from "./phone-code-world.mjs";
import { LONG, made, list, rowOf, ends, press } from "./phone-trees-world.mjs";

test.afterEach(endAll);

// A git before 2.41 can't count how far a branch is behind: the list then leaves it out, as the Worktrees screen does.
const [, major, minor] = /(\d+)\.(\d+)/.exec(execFileSync("git", ["--version"], { encoding: "utf8" })), COUNTS = { ...LONG, skip: major < 2 || (major === "2" && minor < 41) ? "this git counts no commits behind" : false };

test("the list: how far behind, what's open, who is in it, and which are finished", COUNTS, async () => {
  const w = made(), a = w.tree("done", { pr: 20 }), b = w.tree("later", { pr: 21 }), c = w.tree("quiet", { pr: 22 }), d = w.tree("locked", { pr: 23 });
  w.main("news.txt", "1\n"); w.git(w.shop, "fetch", "-q", "origin"); w.git(w.shop, "remote", "set-head", "origin", "main");
  w.save(b.at, "more.txt", "after the merge\n");
  w.git(c.at, "update-index", "--assume-unchanged", "quiet.txt"); fs.writeFileSync(`${c.at}/quiet.txt`, "changed, and git keeps still\n");
  w.git(w.shop, "worktree", "lock", "--reason", "kept for the fair", d.at);
  fs.writeFileSync(`${w.cart}/new.js`, "1\n");
  const m = await mac(w);
  await m.worker.reads.engine.start?.();
  m.engine.add({ cwd: `${w.cart}`, argv: ["zsh"] });
  const r = await list(m), rows = Object.fromEntries(r.repos.flatMap((g) => g.rows).map((x) => [x.branch, x]));
  assert.deepEqual(r.repos.map((g) => [g.name, g.base]), [["blog", "main"], ["shop", "main"]]);
  const done = rows["feat/done"];
  assert.deepEqual([done.finished, done.behind, done.ahead, done.open, done.unpushed, done.pr.state, done.can, done.why, done.sessions], [true, 1, 1, 0, 0, "merged", { update: false, remove: true }, { update: "none" }, []]);
  assert.deepEqual([rows["feat/later"].finished, rows["feat/later"].unpushed, rows["feat/later"].can], [undefined, 1, { update: true, remove: true }], "commits after the merge");
  assert.deepEqual([rows["feat/quiet"].finished, rows["feat/quiet"].open], [undefined, 1], "git status alone would call it clean");
  assert.deepEqual([rows["feat/locked"].finished, rows["feat/locked"].locked, rows["feat/locked"].why.remove], [undefined, { said: "kept for the fair" }, "locked"]);
  const cart = rows["feat/cart"];
  assert.deepEqual([cart.open, cart.pr.state, cart.can, cart.why, cart.sessions.length], [1, "open", { update: false, remove: false }, { update: "pr", remove: "session" }, 1]);
  assert.equal(r.finished, 1);
  assert.ok(!JSON.stringify(r).includes(w.h), "no folder of this Mac's leaves it");
  assert.ok((await until(async () => { const x = await rowOf(m, "feat/done"); return x.size && x; })).size > 0, "sizes come later");
});

test("GitHub away: nothing is finished. The engine silent: nothing can be removed", LONG, async () => {
  const w = made(); w.tree("done", { pr: 20 });
  w.gh.set((g) => { g.down = "offline"; });
  const m = await mac(w), r = await list(m);
  assert.deepEqual([r.trouble, r.finished, r.repos[1].rows[0].pr], [{ why: "offline" }, 0, undefined]);
  w.gh.set((g) => { delete g.down; });
  m.engine.call = () => {}; // it's there, and says nothing
  const x = await until(async () => { m.worker.trees.last.clear(); const y = await rowOf(m, "feat/done"); return y?.pr && y; }, 15000);
  assert.deepEqual([x.unsure, x.can.remove, x.why.remove, x.finished], [true, false, "engine", undefined]);
});

test("update: fetched and merged, once, and nothing pushed", LONG, async () => {
  const w = made(), t = w.tree("one"), was = w.git(w.shop, "ls-remote", "origin", "feat/one");
  w.main("news.txt", "1\n");
  const m = await mac(w), x = await rowOf(m, "feat/one"), act = number(), r = await press(m, "tree_update", { place: x.place, seen: x.seen, act });
  assert.deepEqual(r, { is: "in", head: w.git(t.at, "rev-parse", "HEAD"), n: 1 });
  assert.ok(fs.existsSync(`${t.at}/news.txt`));
  assert.deepEqual([await press(m, "tree_update", { place: x.place, seen: x.seen, act }), w.git(w.shop, "ls-remote", "origin", "feat/one")], [r, was]);
  assert.equal((await press(m, "tree_update", { place: x.place, seen: x.seen })).why, "changed", "what was shown is no more");
});

test("an update that conflicts, and one a hook refuses: head, index and files as they were", LONG, async () => {
  const w = made({ hook: "echo no merges on Fridays; exit 3" }), t = w.tree("clash", { file: "same.txt", text: "ours\n" }), q = w.tree("hooked");
  fs.writeFileSync(`${w.shop}/.git/info/exclude`, "kept.env\n"); fs.writeFileSync(`${t.at}/kept.env`, "KEY=1\n");
  w.main("same.txt", "theirs\n");
  const before = [w.sum(t.at), w.sum(q.at)], m = await mac(w), x = await rowOf(m, "feat/clash"), y = await rowOf(m, "feat/hooked");
  assert.deepEqual(await press(m, "tree_update", { place: x.place, seen: x.seen }), { is: "no", why: "conflict", hand: true, files: ["same.txt"] });
  const r = await press(m, "tree_update", { place: y.place, seen: y.seen });
  assert.deepEqual([r.is, r.why, r.lines.at(0)], ["no", "hook", "no merges on Fridays"]);
  assert.deepEqual([w.sum(t.at), w.sum(q.at)], before);
  fs.writeFileSync(`${t.at}/draft.txt`, "x\n");
  assert.deepEqual(await press(m, "tree_update", { place: x.place, seen: x.seen }), { is: "no", why: "dirty", open: 1 });
});

test("an ignored file that main brings too isn't written over by an update", LONG, async () => {
  const w = made(), t = w.tree("env");
  fs.writeFileSync(`${w.shop}/.git/info/exclude`, "kept.env\n"); fs.writeFileSync(`${t.at}/kept.env`, "KEY=mine\n");
  w.main("kept.env", "KEY=theirs\n");
  const m = await mac(w), x = await rowOf(m, "feat/env"), r = await press(m, "tree_update", { place: x.place, seen: x.seen });
  assert.deepEqual([r.is, fs.readFileSync(`${t.at}/kept.env`, "utf8")], ["no", "KEY=mine\n"]);
});

test("the job and its git killed in the merge: unsure with midway, never in, and nothing is taken back", LONG, async () => {
  const w = made(), t = w.tree("cut");
  w.put("work/acme/shop/.git/hooks/commit-msg", '#!/bin/sh\necho $$ > "$HOME/hook"; exec sleep 60\n', 0o755);
  w.main("news.txt", "1\n");
  const m = await mac(w, { longs: { times: { again: 200 } } }), x = await rowOf(m, "feat/cut"), act = number(), first = m.ask("tree_update", { place: x.place, seen: x.seen, act });
  const pid = Number(await until(() => { try { return fs.readFileSync(`${w.h}/hook`, "utf8").trim(); } catch { return null; } }, 20000));
  const dir = `${w.dir}/longs/${fs.readdirSync(`${w.dir}/longs`)[0]}`, run = JSON.parse(fs.readFileSync(`${dir}/run.json`, "utf8"));
  process.kill(run.pid, "SIGKILL"); process.kill(-run.child.pid, "SIGKILL"); try { process.kill(pid, "SIGKILL"); } catch {}
  await first;
  const r = await ends(m, act);
  assert.deepEqual([r.is, r.stands.midway, r.stands.head], ["unsure", "merge", t.head]);
  assert.ok(fs.existsSync(`${w.shop}/.git/worktrees/cut/MERGE_HEAD`));
});


test("a page that stays open: its card, the base fetched by itself, and a word when something is another", COUNTS, async () => {
  const w = made(), t = w.tree("one");
  w.main("news.txt", "1\n"); // not fetched here yet
  w.put(".herdr/workspaces/acme/tasks/one.md", `---\nid: ACM-1\ntitle: Cart keeps its items\nstatus: doing\nworktree: ${t.at}\n---\nText.\n`);
  const asked = [], m = await mac(w, { trees: { hand: async (ws, phone, of) => { asked.push([ws, phone.id, of]); if (of.at === w.cart) throw new Error("records"); return { who: "Codex", state: "works" }; }, times: { every: 300, tick: 50, sizes: 100 } } }), l = m.line(), rows = async () => (await m.ask("trees", { follow: true }, { l })).repos?.flatMap((g) => g.rows).find((x) => x.branch === "feat/one");
  const x = await until(async () => { const r = await rows(); return r?.behind === 1 && r; }, 20000);
  assert.deepEqual([x.card, x.open, x.hand], [{ id: "ACM-1", title: "Cart keeps its items" }, 0, { who: "Codex", state: "works" }]);
  assert.deepEqual([asked.find((a) => a[2].at === t.at), asked.find((a) => a[2].at === w.cart && a[2].pr)[2].pr], [["acme", ANN.id, { at: t.at, card: "ACM-1" }], ["github.com/acme/shop#12"]]);
  const heard = () => l.said.filter((e) => e.event === "changed" && e.what === "code" && e.ws === "acme").length;
  assert.ok(heard() > 0);
  await until(async () => { const n = heard(); await new Promise((r) => setTimeout(r, 900)); return heard() === n; }, 20000); // nothing new, nothing said
  const n = heard();
  fs.writeFileSync(`${t.at}/draft.txt`, "x\n");
  await until(() => heard() > n, 10000);
  assert.equal((await rows()).open, 1);
  l.end();
  await until(() => m.worker.trees.timer === null, 5000);
});
