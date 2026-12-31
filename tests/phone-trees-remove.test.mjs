// A worktree taken away from a phone (phone/trees.js, treejobs.js): nothing goes that somebody is in, or that has something unsaved nobody signed
// for, and nothing after a new start. Every branch stays.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mac, endAll, until, wait, number } from "./phone-code-world.mjs";
import { LONG, made, list, rowOf, ends, press, signed } from "./phone-trees-world.mjs";

test.afterEach(endAll);

test("two finished ones go, the one with a session in it stays, and every branch is there", LONG, async () => {
  const w = made(), a = w.tree("a", { pr: 20 }), b = w.tree("b", { pr: 21 }), c = w.tree("c", { pr: 22 }), m = await mac(w), rows = [];
  for (const t of [a, b, c]) rows.push(await rowOf(m, t.branch));
  await until(async () => (await rowOf(m, "feat/a")).size);
  m.engine.add({ cwd: `${c.at}`, argv: ["zsh"] }); // it came after the page was read
  const act = number(), args = { act, trees: rows.map(({ place, seen }) => ({ place, seen })) }, r = await press(m, "trees_remove", args);
  assert.deepEqual([r.is, r.done.map((x) => [x.branch, x.is, x.why])], ["in", [["feat/a", "gone", undefined], ["feat/b", "gone", undefined], ["feat/c", "kept", "session"]]]);
  assert.ok(r.freed > 0);
  assert.deepEqual([w.there(a), w.there(b), w.there(c), w.branches()], [false, false, true, ["feat/a", "feat/b", "feat/c", "feat/cart", "main"]]);
  assert.deepEqual(await press(m, "trees_remove", args), r);
  assert.deepEqual((await list(m)).repos[1].rows.map((x) => x.branch).sort(), ["feat/c", "feat/cart"]);
});

test("a session that starts while the script before it runs: the worktree is whole", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 });
  w.script('echo begun > "$HOME/begun"; while [ ! -e "$HOME/go" ]; do sleep 0.05; done');
  const m = await mac(w), x = await rowOf(m, "feat/a"), before = w.sum(t.at), act = number(), first = m.ask("trees_remove", { act, trees: [{ place: x.place, seen: x.seen }] });
  await until(() => fs.existsSync(`${w.h}/begun`), 20000);
  const leaves = (at) => m.worker.starting.leaves(at), row = await until(async () => { const r = (await m.ask("trees")).repos?.flatMap((g) => g.rows).find((r) => r.branch === "feat/a"); return r?.busy && r; });
  assert.deepEqual([leaves(t.at), leaves(`${t.at}/web`), leaves(w.shop), row.busy.act, row.can.remove, row.why.remove], [true, true, false, act, false, "running"], "nothing is started there meanwhile");
  m.engine.add({ cwd: `${t.at}`, argv: ["zsh"] });
  fs.writeFileSync(`${w.h}/go`, "");
  await first;
  const r = await ends(m, act);
  assert.deepEqual([r.is, r.why, r.done[0].is, w.sum(t.at)], ["no", "session", "kept", before]);
  assert.equal(leaves(t.at), false);
});

test("something unsaved: shown, signed for, and only exactly that goes", LONG, async () => {
  const w = made(), t = w.tree("draft", { push: false });
  fs.writeFileSync(`${w.shop}/.git/info/exclude`, "node_modules\n.env.local\n");
  fs.mkdirSync(`${t.at}/node_modules`); fs.writeFileSync(`${t.at}/node_modules/x`, "1"); fs.writeFileSync(`${t.at}/.env.local`, "K=1"); fs.writeFileSync(`${t.at}/ideas.md`, "one\n");
  const m = await mac(w), x = await rowOf(m, "feat/draft"), look = () => m.ask("tree_look", { place: x.place }), one = await look();
  assert.deepEqual([one.open, one.unpushed, one.ignored, one.can], [{ count: 1, files: [{ path: "ideas.md", letter: "?" }] }, { count: 1, commits: ["draft.txt"] }, { count: 2, names: [".env.local", "node_modules"] }, true]);
  const trees = [{ place: x.place, seen: one.seen }];
  const bare = await press(m, "trees_remove", { trees });
  assert.deepEqual([bare.is, bare.why, bare.done[0].is], ["no", "changed", "kept"], "without a signature");
  const s = await signed(m, one);
  fs.writeFileSync(`${t.at}/ideas.md`, "two\n"); // saved after the signature
  assert.equal((await press(m, "trees_remove", { trees, ...s })).why, "changed");
  assert.equal(fs.readFileSync(`${t.at}/ideas.md`, "utf8"), "two\n");
  const other = await signed(m, { ...(await look()), sign: { ...(await look()).sign, item: "another" } });
  assert.equal((await press(m, "trees_remove", { trees, ...other })).why, "changed", "signed for another one");
  const r = await press(m, "trees_remove", { trees, ...(await signed(m, await look())) });
  assert.deepEqual([r.is, w.there(t), w.git(w.shop, "rev-parse", "feat/draft")], ["in", false, t.head], "the branch keeps its commit");
});

test("a file saved while the script runs, after the signature: kept", LONG, async () => {
  const w = made(), t = w.tree("draft");
  fs.writeFileSync(`${t.at}/ideas.md`, "one\n");
  w.script('echo more >> "$HERDR_WORKTREE/ideas.md"');
  const m = await mac(w), x = await rowOf(m, "feat/draft"), one = await m.ask("tree_look", { place: x.place }), r = await press(m, "trees_remove", { trees: [{ place: x.place, seen: one.seen }], ...(await signed(m, one)) });
  assert.deepEqual([r.why, fs.readFileSync(`${t.at}/ideas.md`, "utf8")], ["changed", "one\nmore\n"]);
  w.script("exit 1", false);
  assert.deepEqual([(await m.ask("tree_look", { place: x.place })).why, (await m.ask("tree_look", { place: x.place })).script], ["script", "waits"]);
});

test("three finished ones, and all of the Mac's part killed after the first: one gone, two kept, all said, none later", LONG, async () => {
  const w = made(), all = ["a", "b", "c"].map((n, i) => w.tree(n, { pr: 20 + i }));
  w.script('case "$HERDR_BRANCH" in feat/b) echo $$ > "$HOME/hook"; sleep 60;; esac');
  const m = await mac(w, { longs: { times: { again: 200 } } }), rows = [];
  for (const t of all) rows.push(await rowOf(m, t.branch));
  const act = number();
  m.ask("trees_remove", { act, trees: rows.map(({ place, seen }) => ({ place, seen })) });
  const pid = Number(await until(() => { try { return fs.readFileSync(`${w.h}/hook`, "utf8").trim(); } catch { return null; } }, 20000));
  const dir = `${w.dir}/longs/${fs.readdirSync(`${w.dir}/longs`)[0]}`, run = JSON.parse(fs.readFileSync(`${dir}/run.json`, "utf8"));
  m.worker.longs.stop();
  process.kill(run.pid, "SIGKILL"); process.kill(-run.child.pid, "SIGKILL"); try { process.kill(pid, "SIGKILL"); } catch {}
  const n = await mac(w, { longs: { times: { again: 200 } } }), r = await ends(n, act);
  assert.deepEqual([r.is, r.done.map((x) => [x.is, x.why])], ["in", [["gone", undefined], ["kept", "late"], ["kept", "late"]]]);
  await wait(500);
  assert.deepEqual(all.map(w.there), [false, true, true]);
});

test("what can't be removed at all: the main checkout, a locked one, another repo or worktree in it, one of a workspace that's off", LONG, async () => {
  const w = made(), t = w.tree("outer", { pr: 20 }), l = w.tree("held", { pr: 21 }), n = w.tree("inner", { pr: 22 });
  fs.writeFileSync(`${w.shop}/.git/info/exclude`, "in\nown\n");
  w.git(w.shop, "worktree", "add", "-q", "-b", "deep", `${t.at}/in/deep`);
  w.repo(`${n.at}/own`);
  w.git(w.shop, "worktree", "lock", l.at);
  const m = await mac(w), ground = await m.worker.reads.files.fence.ground("acme"), shop = ground.places.find((p) => p.at === w.shop), go = async (place) => { const look = await m.ask("tree_look", { place }); return [look.can, look.why, (await press(m, "trees_remove", { trees: [{ place, seen: look.seen ?? "0" }] })).done?.[0].why]; };
  assert.deepEqual([await go(shop.key), await go((await rowOf(m, "feat/outer")).place), await go((await rowOf(m, "feat/inner")).place), await go((await rowOf(m, "feat/held")).place)], [[false, "mac", "mac"], [false, "mac", "mac"], [false, "mac", "mac"], [false, "locked", "locked"]]);
  assert.deepEqual([t, l, n].map(w.there), [true, true, true]);
  const x = await rowOf(m, "feat/held");
  assert.deepEqual(await m.ask("tree_look", { place: "nowhere" }), { error: "not_there" });
  w.off("acme");
  assert.deepEqual([await m.ask("trees"), await m.ask("tree_look", { place: x.place }), await m.ask("trees_remove", { act: number(), trees: [{ place: x.place, seen: x.seen }] })], [{ error: "not_there" }, { error: "not_there" }, { error: "not_there" }]);
});
