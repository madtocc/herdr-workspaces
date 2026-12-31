// What a worktree can hold that git's own lists don't say: none of it goes with a removal from a phone (phone/treeread.js) unless it was shown and
// signed for. What comes into it at the last moment: phone-trees-last.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { mac, endAll, until } from "./phone-code-world.mjs";
import { LONG, made, rowOf, press, signed } from "./phone-trees-world.mjs";
import { inside, stateOf } from "../mods/ws-switcher/phone/treeread.js";
import { whyKept } from "../mods/ws-switcher/phone/treejobs.js";

test.afterEach(endAll);
const ignore = (w, text) => fs.writeFileSync(`${w.shop}/.git/info/exclude`, text);
const look = (m, place) => m.ask("tree_look", { place });
const goes = (m, x, more) => press(m, "trees_remove", { trees: [{ place: x.place, seen: x.seen }], ...more });

test("a repo of its own, wherever it lies and however it got there: only on the Mac", { timeout: 120000 }, async () => {
  const w = made(), names = ["deep", "added", "bare", "file", "none"], t = Object.fromEntries(names.map((n, i) => [n, w.tree(n, { pr: 20 + i })]));
  ignore(w, "tmp/\n");
  const own = (at) => { w.repo(at, { files: { "x.txt": "1\n" } }); w.git(at, "checkout", "-q", "-b", "side"); fs.writeFileSync(`${at}/y.txt`, "2\n"); w.git(at, "add", "."); w.git(at, "commit", "-qm", "only here"); w.git(at, "checkout", "-q", "main"); };
  own(`${t.deep.at}/tmp/try/clone`);
  own(`${t.added.at}/clone`);
  w.git(t.added.at, "-c", "advice.addEmbeddedRepo=false", "add", "clone"); w.git(t.added.at, "commit", "-qm", "with a repo in it"); w.git(t.added.at, "push", "-q", "origin", "feat/added");
  w.gh.pull(21, { headRefOid: w.git(t.added.at, "rev-parse", "HEAD") });
  fs.mkdirSync(`${t.bare.at}/tmp/a/store`, { recursive: true }); w.git(`${t.bare.at}/tmp/a/store`, "init", "-q", "--bare");
  fs.mkdirSync(`${t.file.at}/tmp/a/b/c`, { recursive: true }); fs.writeFileSync(`${t.file.at}/tmp/a/b/c/.git`, "gitdir: /somewhere/else\n");
  fs.mkdirSync(`${t.none.at}/tmp/a/b`, { recursive: true }); fs.writeFileSync(`${t.none.at}/tmp/a/HEAD`, "not a repo\n");
  const m = await mac(w);
  for (const n of names.slice(0, 4)) {
    const x = await rowOf(m, `feat/${n}`), l = await look(m, x.place);
    assert.deepEqual([n, x.can.remove, x.why.remove, x.finished, l.can, l.why, l.sign], [n, false, "mac", undefined, false, "mac", undefined]);
    assert.deepEqual([(await goes(m, x)).done[0].why, w.there(t[n])], ["mac", true]);
  }
  const x = await rowOf(m, "feat/none");
  assert.deepEqual([x.finished, (await goes(m, x)).is, w.there(t.none)], [true, "in", false]);
});

test("the disk can't be read to its end: it counts as there", LONG, async () => {
  const w = made(), t = w.tree("a");
  assert.equal(await inside(t.at), false);
  assert.equal(await inside(t.at, 0), "late", "no time for it");
  assert.equal(await inside(t.at, 1), "late", "not through in time");
  fs.mkdirSync(`${t.at}/shut`); fs.chmodSync(`${t.at}/shut`, 0);
  const shut = await inside(t.at);
  fs.chmodSync(`${t.at}/shut`, 0o755);
  assert.ok(shut || process.getuid() === 0);
  fs.symlinkSync(w.shop, `${t.at}/link`);
  assert.equal(await inside(t.at), false, "git takes a link away, not what it leads to");
  w.repo(`${t.at}/own`); fs.symlinkSync(t.at, `${w.h}/way`);
  assert.equal(await inside(`${w.h}/way`), true, "the folder by a link that leads to it");
});

test("not through in time: busy and not the Mac's, in the row and the look, and asked again after a while", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 }), m = await mac(w, { trees: { times: { disk: 0, late: 300 } } }), { times } = m.worker.trees;
  const x = await rowOf(m, "feat/a"), l = await look(m, x.place);
  assert.deepEqual([x.can.remove, x.why.remove, x.finished, l.can, l.why, l.sign], [false, "busy", undefined, false, "busy", undefined]);
  times.disk = 10000;
  assert.equal((await until(async () => { const y = await rowOf(m, "feat/a"); return y.can.remove && y; })).finished, true);
  // What's sure is said first, and a repo in it is the Mac's however long the look took.
  const s = { head: "a", nested: false, late: true };
  assert.deepEqual([whyKept({ sessions: [], s }), whyKept({ sessions: [1], s }), whyKept({ sessions: [], s: { ...s, nested: true } }), whyKept({ sessions: [], s: { ...s, late: false } })], ["busy", "session", "mac", null]);
});

test("a press on one that wasn't looked through in time: the job looks itself, and takes only what it may", LONG, async () => {
  const w = made(), [a, b, c] = ["a", "b", "c"].map((n, i) => w.tree(n, { pr: 20 + i })), m = await mac(w, { trees: { times: { disk: 0 } } });
  ignore(w, "tmp/\n"); w.repo(`${b.at}/tmp/try/clone`); fs.writeFileSync(`${c.at}/ideas.md`, "one\n");
  const [x, y, z] = [await rowOf(m, "feat/a"), await rowOf(m, "feat/b"), await rowOf(m, "feat/c")];
  assert.deepEqual([x, y, z].map((r) => r.why.remove), ["busy", "busy", "busy"]);
  assert.deepEqual([(await goes(m, x)).is, w.there(a)], ["in", false]);
  assert.deepEqual([(await goes(m, y)).done[0].why, w.there(b)], ["mac", true], "a repo in it");
  assert.deepEqual([(await goes(m, z)).done[0].why, w.there(c)], ["changed", true], "a file that isn't saved, and nobody signed for it");
  const l = await look(m, z.place);
  assert.deepEqual([l.can, l.why, l.open.count], [false, "busy", 1], "it's shown and can be signed for all the same");
  assert.deepEqual([(await press(m, "trees_remove", { trees: [{ place: z.place, seen: l.seen }], ...(await signed(m, l)) })).is, w.there(c)], ["in", false]);
  assert.deepEqual([(await goes(m, { ...y, seen: x.seen })).is, w.there(b)], ["no", true], "not the one that was shown");
});

test("another disk mounted in it: only on the Mac", { timeout: 60000, skip: process.platform !== "darwin" }, async () => {
  const w = made(), t = w.tree("a"), at = `${t.at}/disk`, image = `${w.h}/disk.dmg`;
  fs.mkdirSync(at);
  execFileSync("/usr/bin/hdiutil", ["create", "-quiet", "-size", "2m", "-fs", "HFS+", "-volname", "tree-test", image]);
  execFileSync("/usr/bin/hdiutil", ["attach", "-quiet", "-nobrowse", "-noautoopen", "-mountpoint", at, image]);
  try { assert.equal(await inside(t.at), true); } finally { execFileSync("/usr/bin/hdiutil", ["detach", "-quiet", "-force", at]); }
  assert.equal(await inside(t.at), false);
});

test("files git ignores: the row counts them, and one that nobody was shown keeps it", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 }), u = w.tree("b");
  ignore(w, ".env.local\ndata.sqlite\nnode_modules\n");
  fs.writeFileSync(`${t.at}/.env.local`, "K=1\n"); fs.mkdirSync(`${t.at}/node_modules`); fs.writeFileSync(`${t.at}/node_modules/x`, "1"); fs.writeFileSync(`${u.at}/ideas.md`, "one\n");
  w.script('case "$HERDR_BRANCH" in feat/a) rm -r "$HERDR_WORKTREE/node_modules"; [ -e "$HOME/quiet" ] || echo rows > "$HERDR_WORKTREE/data.sqlite";; esac');
  const m = await mac(w), x = await rowOf(m, "feat/a"), y = await rowOf(m, "feat/b"), l = await look(m, y.place), s = await signed(m, l);
  assert.deepEqual([x.ignored, y.ignored, x.finished], [2, undefined, true]);
  fs.writeFileSync(`${u.at}/data.sqlite`, "rows");
  assert.deepEqual([(await press(m, "trees_remove", { ...s, trees: [{ place: y.place, seen: l.seen }] })).why, w.there(u)], ["changed", true], "it came after the signature");
  assert.deepEqual([(await goes(m, x)).why, w.there(t)], ["changed", true], "it came while the script ran");
  fs.writeFileSync(`${w.h}/quiet`, ""); fs.mkdirSync(`${t.at}/node_modules`); fs.writeFileSync(`${t.at}/node_modules/x`, "1");
  assert.deepEqual([(await goes(m, await rowOf(m, "feat/a"))).is, w.there(t)], ["in", false], "less than was there is fine");
});

test("a shell that was started in it with its program elsewhere, and a git am that stopped: kept", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 }), u = w.tree("b", { pr: 21 }), m = await mac(w), x = await rowOf(m, "feat/a"), y = await rowOf(m, "feat/b");
  m.engine.add({ cwd: t.at, argv: ["zsh"] }).foreground = { pid: 77, name: "node", argv: ["node", "dev"], cwd: w.h };
  fs.writeFileSync(`${w.h}/p.patch`, "From 0123456789012345678901234567890123456789 Mon Sep 17 00:00:00 2001\nFrom: A <a@example.com>\nDate: Mon, 1 Jan 2026 00:00:00 +0000\nSubject: [PATCH] x\n\n---\n b.txt | 2 +-\n\ndiff --git a/b.txt b/b.txt\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1 @@\n-nothing\n+else\n--\n2\n");
  assert.throws(() => w.git(u.at, "am", `${w.h}/p.patch`));
  assert.deepEqual([(await goes(m, x)).why, (await goes(m, y)).why, w.there(t), w.there(u)], ["session", "midway", true, true]);
});

test("commits that only the worktree's own git folder still names are shown as lost for good", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 }), u = w.tree("b", { pr: 21 }), save = (at, f) => { fs.writeFileSync(`${at}/${f}`, f); w.git(at, "add", f); w.git(at, "commit", "-qm", f); };
  w.git(t.at, "checkout", "-q", "--detach"); save(t.at, "one.txt"); save(t.at, "two.txt"); w.git(t.at, "commit", "-q", "--amend", "-m", "two again"); w.git(t.at, "checkout", "-q", "feat/a");
  w.git(u.at, "checkout", "-q", "-b", "over"); save(u.at, "gone.txt"); w.git(u.at, "checkout", "-q", "feat/b"); w.git(u.at, "branch", "-qD", "over"); // taken away on purpose
  const m = await mac(w), x = await rowOf(m, "feat/a"), l = await look(m, x.place), y = await rowOf(m, "feat/b");
  assert.deepEqual([x.finished, l.loose, l.open.count, Boolean(l.sign), y.finished], [undefined, 2, 0, true, true]);
  assert.deepEqual([(await goes(m, x)).why, w.there(t)], ["changed", true]);
  assert.equal((await press(m, "trees_remove", { trees: [{ place: x.place, seen: l.seen }], ...(await signed(m, l)) })).is, "in");
  const git = async (args) => { try { return { code: 0, out: w.git(u.at, ...args) }; } catch { return { code: 1, out: "" }; } }, gitDir = w.git(u.at, "rev-parse", "--absolute-git-dir");
  assert.equal((await stateOf(git, { at: u.at, gitDir })).loose, 0);
  w.git(u.at, "update-ref", "refs/worktree/kept", w.git(u.at, "commit-tree", "-m", "aside", "HEAD^{tree}"));
  assert.equal((await stateOf(git, { at: u.at, gitDir })).loose, 1);
});

test("a helper of git that says nothing changed isn't believed, and what's only staged is signed for too", LONG, async () => {
  const w = made(), t = w.tree("a");
  fs.writeFileSync(`${t.at}/a.txt`, "staged\n"); w.git(t.at, "add", "a.txt"); fs.writeFileSync(`${t.at}/a.txt`, "x\n");
  const m = await mac(w), x = await rowOf(m, "feat/a"), l = await look(m, x.place), s = await signed(m, l), at = fs.statSync(`${t.at}/a.txt`);
  fs.writeFileSync(`${t.at}/a.txt`, "other\n"); w.git(t.at, "add", "a.txt"); fs.writeFileSync(`${t.at}/a.txt`, "x\n"); fs.utimesSync(`${t.at}/a.txt`, at.atime, at.mtime);
  assert.deepEqual([(await press(m, "trees_remove", { ...s, trees: [{ place: x.place, seen: l.seen }] })).why, w.there(t)], ["changed", true]);
  w.git(t.at, "checkout", "-q", "-f", "HEAD");
  fs.writeFileSync(`${t.at}/ideas.md`, "one\n");
  w.put("bin/nothing", "#!/bin/sh\nprintf 'token\\0'\n", 0o755);
  w.git(w.shop, "config", "core.fsmonitor", `${w.h}/bin/nothing`); w.git(t.at, "status");
  w.script('echo more >> "$HERDR_WORKTREE/a.txt"');
  const k = await look(m, x.place), r = await press(m, "trees_remove", { trees: [{ place: x.place, seen: k.seen }], ...(await signed(m, k)) });
  assert.deepEqual([r.why, fs.readFileSync(`${t.at}/a.txt`, "utf8")], ["changed", "x\nmore\n"]);
});

test("stashes made in it stay with the repo", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 });
  fs.writeFileSync(`${t.at}/a.txt`, "later\n"); w.git(t.at, "stash", "-q");
  const m = await mac(w), r = await goes(m, await rowOf(m, "feat/a"));
  assert.deepEqual([r.is, w.git(w.shop, "stash", "show", "-p", "stash@{0}").includes("+later")], ["in", true]);
});
