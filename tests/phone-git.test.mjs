// A checkout on a phone's Commit, Push and Pull pages, through the Mac's part as it runs, with no window: what it says, and the presses, each once.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, mac, endAll, number, until, BEN } from "./phone-code-world.mjs";

test.after(endAll);
const MAC = { skip: process.platform !== "darwin" && "git's box is the Mac's own", timeout: 60000 };
// The world with an origin of cart's in a folder.
async function begin(o) {
  const w = world(), bare = `${w.h}/shop.git`;
  w.git(w.h, "init", "-q", "--bare", bare);
  w.git(w.shop, "remote", "set-url", "origin", bare);
  w.git(w.shop, "push", "-q", "-u", "origin", "main");
  w.git(w.shop, "remote", "set-head", "origin", "main");
  const m = await mac(w, o), at = async (dir) => (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === dir).key;
  return { w, m, bare, at, place: await at(w.cart) };
}
const save = (w, name, text) => fs.writeFileSync(`${w.cart}/${name}`, text);
const subjects = (w, at = w.cart) => w.git(at, "log", "--format=%s").split("\n");
const hook = (w, text) => fs.writeFileSync(`${w.shop}/.git/hooks/pre-commit`, `#!/bin/sh\n${text}\n`, { mode: 0o755 });

test("how a checkout stands: its files with the secret one first, its counts, and what can be done", MAC, async () => {
  const { w, m, at, place } = await begin();
  save(w, "a.js", "a"); save(w, ".env.local", "K=1"); save(w, "cart.js", "changed\n");
  const l = await m.ask("git_look", { place });
  assert.deepEqual(l.files, [{ path: ".env.local", letter: "A", secret: true }, { path: "a.js", letter: "A" }, { path: "cart.js", letter: "M" }]);
  assert.deepEqual([l.repo, l.branch, l.base, l.main, l.unpushed, l.count, l.can, l.why], ["shop", "feat/cart", "main", undefined, 1, 3, { commit: true, push: true, pull: false, open: false }, { pull: "none", open: "origin" }], "origin isn't on GitHub here");
  assert.match(l.seen.commit, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(l).includes(w.h), "no folder of the Mac's in it");
  const main = await m.ask("git_look", { place: await at(w.shop) });
  assert.deepEqual([main.main, main.why], [true, { commit: "none", push: "none", pull: "none", open: "main" }]);
  assert.deepEqual(await m.ask("git_look", { place: await at(`${w.h}/work/acme`) }), { state: "no_repo" });
  w.off("acme");
  assert.deepEqual(await m.ask("git_look", { place }), { error: "not_there" });
});

test("a commit with a slow hook: a second press starts nothing, the first is one commit, asked for again after a dropped line", MAC, async () => {
  const { w, m, place } = await begin();
  save(w, "a.js", "a");
  hook(w, `while [ ! -e "${w.h}/go" ]; do sleep 0.1; done`);
  const { seen } = await m.ask("git_look", { place }), act = number(), press = { place, act, seen: seen.commit, message: "Add a" };
  const l = m.line(), one = m.ask("git_commit", press, { l });
  await until(async () => (await m.ask("git_look", { place })).busy?.step === "commits");
  l.end();
  const other = await m.ask("git_commit", { ...press, act: number() }, { who: BEN, l: m.line() });
  assert.deepEqual([other.is, other.why, other.now.what, other.now.act], ["no", "running", "commit", undefined]);
  fs.writeFileSync(`${w.h}/go`, "");
  await one;
  const again = await m.ask("git_commit", press);
  assert.deepEqual([again.is, again.files, again.left, again.commit.subject], ["in", 1, 0, "Add a"]);
  assert.deepEqual(await m.did(act), again);
  assert.deepEqual(subjects(w), ["Add a", "feat: a cart", "first"]);
});

test("this program is killed while the hook runs: the next one says that it goes on, and then that it's in; one commit", MAC, async () => {
  const { w, m, place } = await begin();
  save(w, "a.js", "a");
  hook(w, `touch "${w.h}/hooked"; while [ ! -e "${w.h}/go" ]; do sleep 0.1; done`);
  const { seen } = await m.ask("git_look", { place }), act = number(), press = { place, act, seen: seen.commit, message: "Add a" };
  m.ask("git_commit", press);
  await until(() => fs.existsSync(`${w.h}/hooked`));
  await m.end();
  const next = await mac(w), now = await next.did(act), busy = (await next.ask("git_look", { place })).busy;
  assert.deepEqual([now.is, now.step, busy.what, busy.act], ["running", "commits", "commit", act]);
  const second = await next.ask("git_commit", { ...press, act: number() });
  assert.deepEqual([second.is, second.why, second.now.act], ["no", "running", act]);
  fs.writeFileSync(`${w.h}/go`, "");
  const r = await until(async () => { const d = await next.did(act); return d.is !== "running" && d; });
  assert.deepEqual([r.is, r.files, r.commit.subject], ["in", 1, "Add a"]);
  assert.deepEqual(subjects(w), ["Add a", "feat: a cart", "first"]);
});

test("a commit is refused in words: another file by now, no message, the repo's own check", MAC, async () => {
  const { w, m, place } = await begin();
  save(w, "a.js", "a");
  const { seen } = await m.ask("git_look", { place }), press = (more) => m.ask("git_commit", { place, act: number(), seen: seen.commit, message: "Add a", ...more });
  assert.deepEqual(await press({ message: " \n" }), { is: "no", why: "text" });
  hook(w, "echo 'lint: a.js unused'; exit 1");
  assert.deepEqual(await press(), { is: "no", why: "hook", code: 1, lines: ["lint: a.js unused"] });
  save(w, "b.js", "b");
  const c = await press();
  assert.deepEqual([c.is, c.why, c.now?.files.map((f) => f.path)], ["no", "changed", ["a.js", "b.js"]]);
  assert.deepEqual(subjects(w), ["feat: a cart", "first"]);
});

test("a push and a pull: the main branch asks first, a branch doesn't, and what diverged is as it was", MAC, async () => {
  const { w, m, bare, at, place } = await begin();
  const seen = async (p) => (await m.ask("git_look", { place: p })).seen.push, press = async (call, p, more = {}) => m.ask(call, { place: p, act: number(), seen: await seen(p), ...more });
  const r = await press("git_push", place);
  assert.deepEqual(r, { is: "in", branch: "feat/cart", head: w.git(w.cart, "rev-parse", "HEAD"), n: 1 });
  assert.equal(w.git(bare, "rev-parse", "feat/cart"), r.head);
  const shop = await at(w.shop);
  fs.writeFileSync(`${w.shop}/b.txt`, "b"); w.git(w.shop, "add", "."); w.git(w.shop, "commit", "-qm", "feat: b");
  const was = w.git(bare, "rev-parse", "main");
  assert.deepEqual(await press("git_push", shop), { is: "no", why: "asks", into: "main", known: true });
  assert.equal(w.git(bare, "rev-parse", "main"), was);
  assert.equal((await press("git_push", shop, { sure: true })).is, "in");
  const far = `${w.h}/far`;
  w.git(w.h, "clone", "-q", bare, far);
  fs.writeFileSync(`${far}/c.txt`, "c"); w.git(far, "add", "."); w.git(far, "commit", "-qm", "feat: c"); w.git(far, "push", "-q");
  assert.deepEqual(await press("git_pull", shop), { is: "in", branch: "main", head: w.git(far, "rev-parse", "HEAD"), n: 1 });
  fs.writeFileSync(`${far}/d.txt`, "d"); w.git(far, "add", "."); w.git(far, "commit", "-qm", "feat: d"); w.git(far, "push", "-q");
  fs.writeFileSync(`${w.shop}/e.txt`, "e"); w.git(w.shop, "add", "."); w.git(w.shop, "commit", "-qm", "feat: e");
  const head = w.git(w.shop, "rev-parse", "HEAD"), no = await press("git_pull", shop);
  assert.deepEqual([no.is, no.why, no.hand, w.git(w.shop, "rev-parse", "HEAD"), w.git(w.shop, "status", "--porcelain")], ["no", "diverged", true, head, ""]);
});

test("a filter that has to work: a file that was only touched is off the list after one `changed`, and what's left goes in", MAC, async () => {
  const { w, m, place } = await begin(), up = (k, v) => w.git(w.shop, "config", `filter.up.${k}`, v);
  up("clean", "tr a-z A-Z"); up("smudge", "tr A-Z a-z"); up("required", "true");
  save(w, ".gitattributes", "*.big filter=up\n"); save(w, "one.big", "hello\n"); w.git(w.cart, "add", "."); w.git(w.cart, "commit", "-qm", "big");
  const other = new Date(Date.now() - 60000); // one to come would stay unsure for git
  fs.utimesSync(`${w.cart}/one.big`, other, other); save(w, "a.js", "a");
  const press = async () => m.ask("git_commit", { place, act: number(), seen: (await m.ask("git_look", { place })).seen.commit, message: "Add a" }), one = await press();
  assert.deepEqual([one.why, one.now.files], ["changed", [{ path: "a.js", letter: "A" }]]);
  const two = await press();
  assert.deepEqual([two.is, two.files, w.git(w.cart, "show", "--name-only", "--format=")], ["in", 1, "a.js"]);
});

test("a repo with a folder in it that's another workspace's: its name and branch, and no count", MAC, async () => {
  const { w, m, at } = await begin();
  fs.mkdirSync(`${w.shop}/inner`); fs.writeFileSync(`${w.shop}/inner/plan.md`, "x\n"); w.git(w.shop, "add", "."); w.git(w.shop, "commit", "-qm", "inner: a plan"); fs.writeFileSync(`${w.shop}/mine.md`, "z\n");
  w.put(".herdr/workspaces/inner/workspace.jsonc", { name: "Inner", root: `${w.shop}/inner`, folders: [] });
  w.off("inner");
  const place = await at(w.shop), l = await until(async () => { const r = await m.ask("git_look", { place }); return r.why?.commit === "mac" && r; });
  assert.deepEqual([l.repo, l.branch, l.head, l.main, l.unpushed, l.count, l.seen, l.why], ["shop", "main", undefined, undefined, 0, 0, undefined, { commit: "mac", push: "mac", pull: "mac", open: "mac" }]);
  const b = await m.ask("pr_before", { place });
  assert.deepEqual([b.branch, b.head, b.unpushed, b.commits, b.can, b.why], ["main", undefined, 0, [], false, "mac"]);
  assert.equal((await m.ask("git_commit", { place, act: number(), seen: "0".repeat(64), message: "x" })).why, "mac");
});

test("what a check says: no colours, no key that a colour cuts in two, and a picture's name is no address", MAC, async () => {
  const { w, m, place } = await begin(), k = `ghp_${"a1B2".repeat(9)}`;
  save(w, "a.js", "a");
  hook(w, `printf '\\033[31mbad\\033[0m\\n'; printf 'split ${k.slice(0, 12)}\\033[1m${k.slice(12)}\\n'; echo 'icons/logo${"@"}2x.png is too large'; echo 'ask bob@example.com'; exit 1`);
  const { lines } = await m.ask("git_commit", { place, act: number(), seen: (await m.ask("git_look", { place })).seen.commit, message: "Add a" });
  assert.deepEqual([lines[0], lines[2], lines[3]], ["bad", `icons/logo${"@"}2x.png is too large`, "ask •••"]);
  assert.ok(!lines[1].includes(k.slice(12)), lines[1]);
});
