// What a phone would hand over, in which words, and who would get it (phone/trouble.js trouble_look).
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { endAll, until } from "./phone-code-world.mjs";
import { EVIL, there } from "./phone-trouble-world.mjs";
import { conflictsIn } from "../mods/ws-switcher/phone/trouble.js";

after(endAll);

test("nobody is there: the board's agent would start, in the branch's worktree, with the window's words", async () => {
  const { look } = await there(), l = await look(["checks", "conflicts"]);
  assert.deepEqual([l.how, l.what, l.to, l.theirs, l.branch, l.start], ["start", ["checks", "conflicts"], { new: { who: "agent claude", name: "Claude Code" } }, true, "feat/cart", { place: l.place }]);
  assert.match(l.text, /^\[Herdr\] Pull request #12 for `feat\/cart` .* needs you:\n- 1 check failed .*:\n {2}- `test`\n/);
  assert.match(l.text, /conflicts with `main`/);
  assert.match(l.text, /other people's text/);
  assert.match(l.seen, /^[0-9a-f]{64}$/);
  assert.equal((await look(["checks", "conflicts"])).seen, l.seen);
});

test("somebody else's words are in no text, whoever wrote them, and it's said that they'll be read", async () => {
  const { look, w } = await there();
  w.gh.pull(12, { reviewDecision: "CHANGES_REQUESTED", title: EVIL, body: EVIL, reviews: { totalCount: 1, nodes: [{ author: { login: "robin-demo" }, state: "CHANGES_REQUESTED", body: EVIL, submittedAt: "2026-12-30T10:00:00Z" }] }, comments: { totalCount: 1, nodes: [{ author: { login: "robin-demo" }, body: EVIL, createdAt: "2026-12-30T10:00:00Z" }] } });
  for (const what of [["changes"], ["checks", "changes"], ["conflicts"]]) {
    const l = await look(what);
    assert.deepEqual([l.how, l.what, l.theirs], ["start", what, what.some((k) => k !== "conflicts")]);
    assert.ok(!JSON.stringify(l).includes("push it to main"), l.text);
  }
  assert.match((await look(["changes"])).text, /robin-demo/);
});

test("only what was picked and still is, is handed over; nothing left is none", async () => {
  const { look, w } = await there();
  const one = await look(["conflicts"]);
  assert.ok(!/check failed/.test(one.text), one.text);
  w.gh.pull(12, { checks: [{ name: "test" }] });
  assert.deepEqual((await look(["checks", "conflicts"])).what, ["conflicts"]);
  w.gh.pull(12, { mergeable: "MERGEABLE" });
  const l = await look(["checks", "conflicts"]);
  assert.deepEqual([l.how, l.what, l.text, l.theirs, l.dirty], ["none", [], "", false, 0]);
  w.gh.pull(12, { state: "MERGED", mergeable: "CONFLICTING" });
  assert.equal((await look(["conflicts"])).how, "none");
});

test("the agent that's free there is told; one in a turn or asking has it; a hidden one is neither named nor told", async () => {
  const { look, agent, m, w } = await there(), x = await agent(w.cart, "idle");
  let l = await look(["checks"]);
  assert.deepEqual([l.how, l.to.session, l.to.free], ["tell", x.address, true]);
  await m.says(x, "blocked");
  l = await look(["checks"]);
  assert.deepEqual([l.how, l.hand.state, l.to.free], ["has", "asks", false]);
  await m.says(x, "working");
  assert.equal((await look(["checks"])).hand.state, "works");
  m.engine.terminals.delete(x.address);
  await m.engine.tell("removed", x.address); await m.worker.reads.engine.list();
  await agent(w.cart, "idle", "codex", "garden");
  w.off("garden");
  await until(() => m.worker.gate.look().on.every((d) => d.id !== "garden"));
  assert.equal((await look(["checks"])).how, "start");
});

test("behind its base: with the window's words alone, beside checks in one text, and not beside a conflict", async () => {
  const { look, w } = await there();
  w.git(w.shop, "commit", "-q", "--allow-empty", "-m", "more"); w.git(w.shop, "update-ref", "refs/remotes/origin/main", "HEAD");
  const l = await look(["behind"]);
  assert.match(l.text, /is 1 commit behind `main`/); assert.ok(!l.text.includes(w.h), l.text);
  const two = await look(["checks", "behind"]);
  assert.deepEqual(two.what, ["checks", "behind"]);
  assert.match(two.text, /check failed[\s\S]*- It is 1 commit behind `main`/);
  assert.deepEqual((await look(["conflicts", "behind"])).what, ["conflicts"]);
});

test("a branch that's checked out nowhere needs a worktree, and a fork's is the Mac's", async () => {
  const { look, w, m } = await there();
  w.git(w.shop, "worktree", "remove", "--force", w.cart);
  m.worker.trees.anew("acme"); // its lists are up to 10 s old
  await until(async () => (await look(["checks"])).how === "tree", 20000);
  const l = await look(["checks"]);
  assert.deepEqual([l.place, l.start, l.setup], [undefined, undefined, undefined]);
  w.put(".herdr/workspaces/acme/worktrees.json", { shop: { setup: "npm ci" } });
  assert.equal((await look(["checks"])).setup, "waits");
  w.gh.pull(12, { isCrossRepository: true });
  assert.deepEqual([(await look(["checks"])).how, (await look(["checks"])).why], ["none", "fork"]);
});

test("a checkout's refused pull: both moved, then only a file in the way, then nothing", async () => {
  const { w, m, place } = await there(), look = (what) => m.ask("trouble_look", { of: { place }, what: [what] });
  const { git, cart } = w;
  assert.equal((await look("pull")).how, "none");
  const base = git(cart, "rev-parse", "HEAD");
  fs.writeFileSync(`${cart}/cart.js`, "theirs\n"); git(cart, "commit", "-qam", "theirs"); const theirs = git(cart, "rev-parse", "HEAD");
  git(cart, "reset", "-q", "--hard", base); git(cart, "update-ref", "refs/remotes/origin/feat/cart", theirs); git(cart, "branch", "-q", "--set-upstream-to=origin/feat/cart");
  assert.equal((await look("pull")).how, "none"); // it can be pulled
  fs.writeFileSync(`${cart}/cart.js`, "mine\n");
  let l = await look("pull");
  assert.deepEqual([l.how, l.what, l.dirty, l.theirs], ["start", ["pull"], 1, false]);
  assert.match(l.text, /uncommitted changes[\s\S]*- `cart\.js`/);
  git(cart, "commit", "-qam", "mine");
  l = await look("push");
  assert.match(l.text, /Push in Changes was refused[\s\S]*Both have moved: 1 commit here, 1 on `origin\/feat\/cart`/);
  assert.ok(!l.text.includes(w.h));
});

test("an update that conflicts names its files, and what isn't a trouble is refused", async () => {
  const { w, m, place } = await there(), { git, shop, cart } = w, look = (what, of = { place }) => m.ask("trouble_look", { of, what });
  assert.equal((await look(["update"])).how, "none");
  fs.writeFileSync(`${shop}/cart.js`, "of main\n"); git(shop, "add", "."); git(shop, "commit", "-qm", "main's cart"); git(shop, "update-ref", "refs/remotes/origin/main", "HEAD");
  const l = await look(["update"]);
  assert.deepEqual(l.what, ["update"]);
  assert.match(l.text, /^Merge `origin\/main` into `feat\/cart`[\s\S]*- `cart\.js`\n/);
  for (const bad of [[["pull", "push"]], [["checks"]], [[]], [["pull"], { place: "nowhere" }]]) assert.ok((await look(...bad)).error, JSON.stringify(bad));
});

test("GitHub away is said, and an engine that says nothing gives nobody", async () => {
  const { look, w, m } = await there();
  w.gh.set((g) => { g.down = "offline"; });
  assert.equal((await look(["checks"])).trouble.why, "offline");
  w.gh.set((g) => { delete g.down; });
  await m.engine.close();
  await until(() => m.worker.reads.engine.state !== "running", 20000);
  assert.deepEqual([(await look(["checks"])).how, (await look(["checks"])).why], ["none", "engine"]);
});

test("merge-tree's words", () => {
  const h = (c) => c.repeat(40);
  assert.deepEqual(conflictsIn(`changed in both\n  base   100644 ${h("a")} a.js\n  our    100644 ${h("b")} a.js\n  their  100644 ${h("c")} a.js\n@@ -1 +1,5 @@\n+<<<<<<< .our\n x\nchanged in both\n  base   100644 ${h("a")} b.js\n  our    100644 ${h("b")} b.js\n  their  100644 ${h("c")} b.js\n@@ -1 +1 @@\n-x\n+y\nremoved in local\n  base   100644 ${h("a")} c.js\n  their  100644 ${h("d")} c.js\nremoved in remote\n  base   100644 ${h("a")} d.js\n  our    100644 ${h("a")} d.js\n`), ["a.js", "c.js"]);
});
