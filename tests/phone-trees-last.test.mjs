// What comes into a worktree while a phone has it taken away (phone/treejobs.js): the last look is after everything that's waited for.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mac, endAll, number, until, wait } from "./phone-code-world.mjs";
import { StandIn } from "./phone-start-world.mjs";
import { LONG, made, rowOf, ends, press, signed } from "./phone-trees-world.mjs";

test.afterEach(endAll);
const ignore = (w, text) => fs.writeFileSync(`${w.shop}/.git/info/exclude`, text);
const look = (m, place) => m.ask("tree_look", { place });
// Where the one that's under way is.
const step = (w) => { try { return fs.readdirSync(`${w.dir}/longs`).filter((n) => !fs.existsSync(`${w.dir}/longs/${n}/end.json`)).map((n) => { try { return JSON.parse(fs.readFileSync(`${w.dir}/longs/${n}/step`, "utf8")).step; } catch { return null; } }).find(Boolean); } catch { return null; } };

test("a repo that comes while the script runs, under a signature: the worktree is whole", LONG, async () => {
  const w = made(), t = w.tree("a");
  ignore(w, "tmp/\n"); fs.mkdirSync(`${t.at}/tmp/try`, { recursive: true }); fs.writeFileSync(`${t.at}/ideas.md`, "one\n"); fs.writeFileSync(`${t.at}/tmp/x`, "1");
  w.script('git init -q "$HERDR_WORKTREE/tmp/try/clone"');
  const m = await mac(w), x = await rowOf(m, "feat/a"), l = await look(m, x.place), r = await press(m, "trees_remove", { trees: [{ place: x.place, seen: l.seen }], ...(await signed(m, l)) });
  assert.deepEqual([r.is, r.why, w.there(t)], ["no", "mac", true]);
});

test("a file saved while another git's lock is waited for: kept", LONG, async () => {
  const w = made(), t = w.tree("a"); fs.writeFileSync(`${t.at}/ideas.md`, "one\n");
  const m = await mac(w), x = await rowOf(m, "feat/a"), l = await look(m, x.place), s = await signed(m, l), lock = `${w.git(t.at, "rev-parse", "--absolute-git-dir")}/index.lock`;
  fs.writeFileSync(lock, "");
  const first = m.ask("trees_remove", { ...s, trees: [{ place: x.place, seen: l.seen }] });
  await until(() => step(w) === "removes", 20000);
  await wait(1500);
  fs.writeFileSync(`${t.at}/new.md`, "new\n"); fs.rmSync(lock);
  await first;
  const r = await ends(m, s.act);
  assert.deepEqual([r.is, r.why, fs.existsSync(`${t.at}/new.md`)], ["no", "changed", true]);
});

test("a file saved while the engine is asked for the last time: kept", LONG, async () => {
  let save = null;
  class Late extends StandIn {
    call(c, q) { if (q.method === "events.subscribe" && save?.()) return void setTimeout(() => super.call(c, q), 200); return super.call(c, q); }
  }
  const w = made();
  for (const nth of [1, 2]) { // whichever of its questions is the last one
    const t = w.tree(`a${nth}`); fs.writeFileSync(`${t.at}/ideas.md`, "one\n");
    const m = await mac(w, { Engine: Late }), x = await rowOf(m, t.branch), l = await look(m, x.place), s = await signed(m, l);
    let n = 0, saved = false;
    save = () => { if (step(w) !== "removes" || ++n !== nth) return false; fs.writeFileSync(`${t.at}/new.md`, "new\n"); return saved = true; };
    const r = await press(m, "trees_remove", { ...s, trees: [{ place: x.place, seen: l.seen }] });
    assert.deepEqual([r.is, w.there(t)], saved ? ["no", true] : ["in", false], `saved at its question ${nth}`);
    assert.ok(saved || nth > 1);
  }
});

test("a run button starts nothing in a worktree that's being taken away", LONG, async () => {
  const w = made(), t = w.tree("a", { pr: 20 }), button = { id: "web", name: "Web", command: "sleep 9", folderMode: "space" };
  w.put(".herdr/workspaces/acme/commands.json", { commands: [button] }); w.put(".herdr/workspaces/.run-commands.json", { "acme/web": button.command });
  w.script('echo > "$HOME/begun"; while [ ! -e "$HOME/go" ]; do sleep 0.05; done');
  const m = await mac(w), x = await rowOf(m, "feat/a"), page = await until(async () => { const p = await m.ask("button", { button: "web", place: x.place }); return p?.seen && p; }), act = number(), first = m.ask("trees_remove", { act, trees: [{ place: x.place, seen: x.seen }] });
  await until(() => fs.existsSync(`${w.h}/begun`), 20000);
  const r = await press(m, "button_do", { do: "start", button: "web", place: x.place, seen: page.seen });
  fs.writeFileSync(`${w.h}/go`, "");
  await first;
  assert.deepEqual([r.is, r.why, m.engine.runs.length, (await ends(m, act)).is], ["no", "busy", 0, "in"]);
});

test("one that goes only in part: unsure, with what became of the others", { ...LONG, skip: process.getuid?.() === 0 }, async () => {
  const w = made(), a = w.tree("a", { pr: 20 }), b = w.tree("b"), shut = `${b.at}/shut`;
  fs.mkdirSync(shut); fs.writeFileSync(`${shut}/x`, "1\n"); w.git(b.at, "add", "."); w.git(b.at, "commit", "-qm", "shut"); w.git(b.at, "push", "-q", "origin", "feat/b");
  w.gh.set((g) => g.repos["acme/shop"].pulls.push({ number: 21, title: "b", headRefName: "feat/b", headRefOid: w.git(b.at, "rev-parse", "HEAD"), state: "MERGED" }));
  fs.chmodSync(shut, 0o555);
  try {
    const m = await mac(w), x = await rowOf(m, "feat/a"), y = await rowOf(m, "feat/b"), r = await press(m, "trees_remove", { trees: [x, y].map(({ place, seen }) => ({ place, seen })) });
    assert.deepEqual([r.is, r.stands, r.done?.map((d) => [d.branch, d.is]), w.there(a), w.there(b)], ["unsure", { branch: "feat/b", said: "partly removed" }, [["feat/a", "gone"], ["feat/b", "unsure"]], false, true]);
  } finally { fs.chmodSync(shut, 0o755); }
});
