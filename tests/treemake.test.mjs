// A worktree for a pull request's branch (treemake.js), on real repos in a folder of the test's own; origin is a bare one beside them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { makeTree, differs, rootFrom, gitRepo } from "../mods/ws-switcher/treemake.js";

function world(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "treemake-")));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(`${home}/gitconfig`, "[user]\n name = Sam\n email = sam@example.com\n[init]\n defaultBranch = main\n");
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: `${home}/gitconfig`, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const io = { git: (cwd, args) => new Promise((r) => execFile("git", ["-C", cwd, ...args], { env, encoding: "utf8" }, (e, stdout, stderr) => r({ code: e ? e.code : 0, stdout, stderr }))), exists: async (p) => fs.existsSync(p) };
  const shop = `${home}/shop`, other = `${home}/other`, root = `${home}/trees`;
  git(home, "init", "-q", "--bare", "origin.git"); git(home, "clone", "-q", `${home}/origin.git`, "shop");
  const commit = (at, name) => { fs.writeFileSync(`${at}/${name}`, name); git(at, "add", name); git(at, "commit", "-qm", name); };
  commit(shop, "a"); git(shop, "push", "-q", "origin", "main"); git(home, "clone", "-q", `${home}/origin.git`, "other");
  git(other, "checkout", "-qb", "feat/cart"); commit(other, "b"); git(other, "push", "-q", "origin", "feat/cart");
  return { home, git, io, shop, other, root, commit, make: (branch = "feat/cart") => makeTree(io, { folder: shop, branch, root }) };
}

test("a branch only origin has is fetched and checked out, and the next press finds that worktree", async (t) => {
  const w = world(t), a = await w.make();
  assert.deepEqual([a.path, a.made, a.local, a.name], [`${w.root}/shop/feat-cart`, true, false, "shop"]);
  assert.equal(w.git(a.path, "rev-parse", "HEAD"), w.git(w.other, "rev-parse", "HEAD"));
  assert.equal((await w.make()).made, false);
  assert.deepEqual(await gitRepo(w.io, a.path), { repo: w.shop, name: "shop" });
});

test("a local branch that's behind is brought up to origin's, one with commits of its own is said to differ", async (t) => {
  const w = world(t);
  w.git(w.shop, "branch", "feat/cart", "main");
  const a = await w.make();
  assert.equal(a.local, true);
  assert.equal(await differs(w.io, a.path, "feat/cart", { fetched: a.fetched, ff: true }), false);
  assert.equal(w.git(a.path, "rev-parse", "HEAD"), w.git(w.other, "rev-parse", "HEAD"));
  w.commit(a.path, "mine"); w.commit(w.other, "theirs"); w.git(w.other, "push", "-q", "origin", "feat/cart");
  assert.equal(await differs(w.io, a.path, "feat/cart", { ff: true }), true);
  assert.equal(w.git(a.path, "log", "-1", "--format=%s"), "mine");
});

test("a worktree whose folder is gone is made anew, and a branch nobody has says git's words", async (t) => {
  const w = world(t), a = await w.make();
  fs.rmSync(a.path, { recursive: true });
  assert.equal((await w.make()).made, true);
  await assert.rejects(w.make("feat/none"), /couldn't find remote ref/i);
});

test("where they go: Herdr's own setting, else its own folder", () => {
  assert.equal(rootFrom(null, "/home/sam"), "/home/sam/.herdr/worktrees");
  assert.equal(rootFrom('{"worktrees":{"directory":"~/trees/"}}', "/home/sam"), "/home/sam/trees");
  assert.equal(rootFrom('{"worktrees":{"directory":"trees"}}', "/home/sam"), "/home/sam/.herdr/worktrees");
});
