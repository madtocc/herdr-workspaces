// A worktree for a pull request's branch that's checked out nowhere, from a phone (tree_open: phone/trouble.js, phone/treeopen.js), and the start in it.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { endAll, number, until } from "./phone-code-world.mjs";
import { KEY, there as world } from "./phone-trouble-world.mjs";

after(endAll);
const WHAT = ["checks", "conflicts"], SETUP = "acme/shop/setup";
// #12's branch is on a made-up origin alone: a bare repo beside it, and nothing of it is checked out.
async function there({ local = false } = {}) {
  const x = await world({ starting: { times: { answer: 2000, early: 300, looks: 1500, each: 50 } } }), { w, m } = x, { git, shop, cart, h } = w, bare = `${h}/origin.git`;
  git(h, "clone", "-q", "--bare", shop, bare);
  git(shop, "worktree", "remove", "--force", cart);
  if (!local) git(shop, "branch", "-qD", "feat/cart");
  // ssh to the made-up GitHub: what git asks for there is run here, on that folder.
  w.put("bin/ssh", `#!/bin/sh\nfor a; do last=$a; done\ncase $last in git-upload-pack*) exec git-upload-pack "${bare}";; esac\nexit 255\n`, 0o755);
  const tree = `${h}/.herdr/worktrees/shop/feat-cart`, script = (line, allowed = line) => { w.put(".herdr/workspaces/acme/worktrees.json", { shop: { setup: line } }); w.put(".herdr/workspaces/.worktree-scripts.json", { [SETUP]: allowed }); };
  const unlisted = async () => { m.worker.trees.anew("acme"); await until(async () => (await x.look(WHAT)).how === "tree", 20000); }; // its lists are up to 10 s old
  await unlisted();
  const open = async (act = number(), more = {}) => { const r = await m.ask("tree_open", { repo: x.of.repo, number: 12, act, ...more }); return r.is === "running" ? until(async () => { const d = await m.did(act); return d.is !== "running" && d; }, 60000) : r; };
  return { ...x, bare, tree, script, open, unlisted };
}
const why = (r) => [r.is, r.why];

test("it's made where the board makes them, its setup runs once, and the agent starts in it", async () => {
  const { w, m, look, open, tree, script, begin, book } = await there();
  script('echo "$HERDR_BRANCH" >> "$HERDR_WORKTREE/made.txt"');
  const act = number(), r = await open(act);
  assert.equal(r.is, "in", JSON.stringify([r, m.logs]));
  assert.ok(r.place);
  assert.ok(!JSON.stringify(r).includes(w.h));
  assert.deepEqual([w.git(tree, "branch", "--show-current"), w.git(tree, "rev-parse", "--abbrev-ref", "@{upstream}"), fs.readFileSync(`${tree}/made.txt`, "utf8")], ["feat/cart", "origin/feat/cart", "feat/cart\n"]);
  assert.deepEqual([(await open(act)).place, (await m.did(act)).place, (await open()).place], [r.place, r.place, r.place]);
  assert.equal(fs.readFileSync(`${tree}/made.txt`, "utf8"), "feat/cart\n");
  const l = await look(WHAT);
  assert.deepEqual([l.how, l.start.place], ["start", r.place]);
  const s = await begin(l, WHAT), a = await m.ask("start", s.more);
  assert.notEqual(a.is, "no", JSON.stringify(a));
  await until(async () => (await book.of(KEY))?.rec.state === "handed");
  assert.deepEqual(m.engine.runs.map((x) => fs.realpathSync(x.cwd)), [fs.realpathSync(tree)]);
});

test("a branch that's here already is brought up to origin's", async () => {
  const { w, open, tree, bare } = await there({ local: true }), { git, shop, h } = w, was = git(shop, "rev-parse", "feat/cart");
  git(h, "clone", "-q", "-b", "feat/cart", bare, `${h}/other`); git(`${h}/other`, "commit", "-q", "--allow-empty", "-m", "more"); git(`${h}/other`, "push", "-q");
  assert.equal((await open()).is, "in");
  assert.deepEqual([git(tree, "rev-parse", "HEAD"), git(shop, "merge-base", "feat/cart", was)], [git(`${h}/other`, "rev-parse", "HEAD"), was]);
});

test("a script that fails says so and leaves the worktree; one that isn't allowed doesn't run", async () => {
  const { w, look, open, tree, script, unlisted } = await there();
  script("echo 'npm error network'; exit 3");
  const r = await open();
  assert.deepEqual([...why(r), r.code, r.lines], ["no", "script", 3, ["npm error network"]]);
  assert.equal((await look(WHAT)).how, "start");
  w.git(w.shop, "worktree", "remove", "--force", tree);
  await unlisted();
  script('touch "$HERDR_WORKTREE/made.txt"', "another line");
  assert.equal((await look(WHAT)).setup, "waits");
  assert.deepEqual([(await open()).is, fs.existsSync(`${tree}/made.txt`)], ["in", false]);
});

test("a fork's, one that's closed, no line to origin, and a folder that's in the way: nothing is made", async () => {
  const { w, open, tree } = await there(), { shop, git } = w, trees = () => git(shop, "worktree", "list").split("\n").length;
  w.gh.pull(12, { isCrossRepository: true });
  assert.deepEqual(why(await open()), ["no", "fork"]);
  w.gh.pull(12, { isCrossRepository: false, state: "CLOSED" });
  assert.deepEqual(why(await open()), ["no", "changed"]);
  w.gh.pull(12, { state: "OPEN" });
  w.put(".herdr/worktrees/shop/feat-cart/mine.txt", "mine");
  const r = await open();
  assert.deepEqual([...why(r), r.said], ["no", "refused", "~/.herdr/worktrees/shop/feat-cart is there already, and isn't this branch's"]);
  fs.rmSync(tree, { recursive: true });
  w.put("bin/ssh", "#!/bin/sh\necho 'ssh: Could not resolve hostname github.com' >&2\nexit 255\n", 0o755);
  assert.deepEqual([...why(await open()), trees(), fs.existsSync(tree)], ["no", "offline", 1, false]);
});

test("two presses at once: one works on it, and nothing starts in there yet; cut off while its script runs, the worktree is there and nothing runs again", async () => {
  const { w, m, look, begin, book, open, tree, script } = await there();
  script('echo $$ > "$HOME/pid"; echo x >> "$HOME/ran"; exec sleep 60');
  const act = number(), first = m.ask("tree_open", { repo: (await m.worker.remotes.of("acme")).repos[0].key, number: 12, act });
  await until(() => fs.existsSync(`${w.h}/ran`) && fs.existsSync(`${w.h}/pid`), 20000);
  m.worker.trees.anew("acme");
  const place = await until(async () => (await m.worker.remotes.of("acme")).repos[0].places.find((p) => p.branch === "feat/cart")?.key, 20000), l = await look(WHAT);
  assert.deepEqual([l.how, l.hand.state, l.hand.from, why(await open()), why(await m.ask("start", (await begin(l, WHAT, { at: place })).more)), (await book.of(KEY))?.rec.act], ["has", "starting", "phone", ["no", "running"], ["no", "taken"], act]);
  const dir = m.worker.longs.at({ phone: "p0123456789", act }), run = JSON.parse(fs.readFileSync(`${dir}/run.json`, "utf8"));
  process.kill(run.pid, "SIGKILL");
  process.kill(-run.child.pid, "SIGKILL");
  await first;
  const r = await until(async () => { const d = await m.did(act); return d.is !== "running" && d; }, 40000);
  assert.deepEqual([...why(r), fs.existsSync(`${tree}/cart.js`), fs.readFileSync(`${w.h}/ran`, "utf8")], ["no", "late", true, "x\n"]);
  await until(async () => (await book.of(KEY)) === null);
});

test("its branch is checked out in a switched-off workspace's folder: only the Mac, and nothing is said of where", async () => {
  const { w, m, open, of } = await there({ local: true }), { git, shop, h } = w;
  git(shop, "worktree", "add", "-q", `${h}/work/garden/cart`, "feat/cart");
  w.off("garden");
  m.worker.trees.anew("acme");
  const r = await open(), l = await m.ask("trouble_look", { of, what: WHAT });
  assert.ok((r.is === "no" && r.why === "mac") || r.error, JSON.stringify(r));
  assert.ok(!/garden/.test(JSON.stringify([r, l])), JSON.stringify([r, l]));
  assert.notEqual(l.how, "start");
});
