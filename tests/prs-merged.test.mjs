// What a merged pull request does to its cards, as the window's watch does it (prs.js), and a merge asked for in the window's dialog (mergerun.js).
// Both run as the window has them, with the runner's stand-in for Herdr, a made-up GitHub (phone-gh.mjs) and real git repos.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { world } from "./phone-code-world.mjs";

const MOD = fileURLToPath(new URL("../mods/ws-switcher", import.meta.url)), URL12 = "https://github.com/acme/shop/pull/12";
const HEAD = "| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n";
const card = (id, status, more = "", rows = "") => `---\nid: ${id}\ntitle: Card ${id}\nstatus: ${status}\n${more}---\n\nText.\n${rows && `\n## Slices\n\n${HEAD}${rows}`}`;
// A program in the window's place: `code` with w (a PrWatcher), defs and out(value).
function inWindow(w, code, more = "") {
  const run = `import { setShared, shared } from "herdr"; import { boardOf } from ${JSON.stringify(`${MOD}/automations.js`)}; import { PrWatcher } from ${JSON.stringify(`${MOD}/prs.js`)}; ${more}
    const H = process.env.HOME, defs = [{ id: "acme", name: "Acme", root: H + "/work/acme", folders: [], children: ["blog", "shop"], decisions: { keep: "out" } }];
    setShared("workspaces.defs", defs);
    const w = new PrWatcher(), out = (v) => fs.writeFileSync(H + "/out", JSON.stringify(v)); import fs from "node:fs";
    const cx = { spawn: (fn) => fn(cx), sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20))), notify() {} };
    ${code}
    process.exit(0);`;
  const r = spawnSync(process.execPath, ["--import", `${MOD}/runner/register.js`, "--input-type=module", "-e", run], { cwd: w.h, env: { HOME: w.h, PATH: `${w.h}/bin:/usr/bin:/bin`, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8", timeout: 30000 });
  try { return JSON.parse(fs.readFileSync(`${w.h}/out`, "utf8")); } catch { assert.fail(r.stderr || r.stdout || "nothing said"); }
}
const read = (w, n) => fs.readFileSync(`${w.h}/.herdr/workspaces/acme/tasks/${n}.md`, "utf8");
const status = (t) => /^status: (.*)$/m.exec(t)[1], rows = (t) => t.split("\n").filter((l) => /^\| S\d/.test(l)).map((l) => l.split("|").map((c) => c.trim())).map((c) => `${c[1]} ${c[4]}${c[6] ? " linked" : ""}`);
// #12 is merged on GitHub, and the cards are read as the window reads them, twice.
function merged(cards, spec = null, before = () => {}) {
  const w = world();
  w.gh.pull(12, { state: "MERGED", mergedAt: "2026-12-30T10:00:00Z" });
  for (const [n, t] of Object.entries(cards)) w.put(`.herdr/workspaces/acme/tasks/${n}.md`, t);
  if (spec) w.put(".herdr/workspaces/acme/specs/cart/spec.md", spec);
  before(w);
  inWindow(w, `for (let i = 0; i < 2; i++) { await w.load(); for (const t of Object.values(w.tasks)) await w.read(t); } out(w.state.items);`);
  return w;
}

test("a plain card goes to the last column, by its link or its branch; one of another pull request stays", () => {
  const w = merged({ "ACM-1": card("ACM-1", "review", `pr: ${URL12}\n`), "ACM-2": card("ACM-2", "doing", "folder: shop\nbranch: feat/cart\n"), "ACM-3": card("ACM-3", "review", "pr: https://github.com/acme/tools/pull/3\n"), "ACM-4": card("ACM-4", "done", `pr: ${URL12}\n`) });
  assert.deepEqual(["ACM-1", "ACM-2", "ACM-3", "ACM-4"].map((n) => status(read(w, n))), ["done", "done", "review", "done"]);
});

test("two spec cards: each one's rows of that branch close with the link, and the card once all of its are closed", () => {
  const w = merged({
    "ACM-1": card("ACM-1", "review", "", "| S1 | One | shop | review | feat/cart |  |  | 2026-12-20 |\n| S2 | Two | shop | doing | feat/cart |  |  | 2026-12-21 |\n"),
    "ACM-2": card("ACM-2", "doing", "", "| S1 | One | shop | review | feat/cart | " + URL12 + " |  |  |\n| S2 | Two | shop | doing | feat/other |  |  |  |\n| S3 | Three | blog | doing | feat/cart |  |  |  |\n"),
  });
  assert.deepEqual([status(read(w, "ACM-1")), rows(read(w, "ACM-1"))], ["done", ["S1 done linked", "S2 done linked"]]);
  assert.deepEqual([status(read(w, "ACM-2")), rows(read(w, "ACM-2"))], ["doing", ["S1 done linked", "S2 doing", "S3 doing"]]);
});

test("a row whose branch has commits after the merge is held back, and so is its card", () => {
  const w = merged({ "ACM-1": card("ACM-1", "review", "", "| S1 | One | shop | review | feat/cart | " + URL12 + " |  |  |\n| S2 | Two | shop | review | feat/cart |  |  |  |\n") }, null, (w) => { w.put("work/trees/cart/more.js", "1\n"); w.git(w.cart, "add", "."); w.git(w.cart, "commit", "-qm", "more"); });
  assert.deepEqual([status(read(w, "ACM-1")), rows(read(w, "ACM-1"))], ["review", ["S1 done linked", "S2 review"]]);
});

test("a spec that can't be read, or isn't one of the workspace's: the rows close, the card stays", () => {
  const row = "| S1 | One | shop | review | feat/cart |  |  |  |\n", w = merged({ "ACM-1": card("ACM-1", "review", "spec: acme/cart\n", row), "ACM-2": card("ACM-2", "review", "spec: nowhere/cart\n", row) }, null, (w) => w.put(".herdr/settings.jsonc", { experimental: { specs: true } }));
  assert.deepEqual([status(read(w, "ACM-1")), rows(read(w, "ACM-1")), status(read(w, "ACM-2")), rows(read(w, "ACM-2"))], ["review", ["S1 done linked"], "review", ["S1 done linked"]]);
});

const MERGE = `const { MergeRunner } = await import(${JSON.stringify(`${MOD}/mergerun.js`)}), K = "workspaces.pr.merge", m = new MergeRunner();
  const ask = { id: "a", key: "github.com/acme/shop#12", url: "${URL12}", number: 12, title: "", branch: "feat/cart", base: "main", head: process.env.HOME && JSON.parse(fs.readFileSync(H + "/github/state.json")).repos["acme/shop"].pulls[0].headRefOid, method: "SQUASH", at: Date.now(), state: "ask" };
  const steps = []; const put = m.put.bind(m); m.put = (e, f) => { put(e, f); steps.push(shared(K)[ask.key].state); };`;
test("the window's own merge: done once, and only merged when GitHub says so; a queue, and a commit that came in between", () => {
  const go = (set) => { const w = world(); set(w); const e = inWindow(w, `${MERGE} setShared(K, { [ask.key]: ask }); m.tick(cx); m.tick(cx); while (m.running.size) await cx.sleep(20); const e = shared(K)[ask.key]; out({ result: e.result, line: e.line ?? null, beats: steps.filter((s) => s === "merging").length });`); return { ...e, deeds: w.gh.deeds().map((d) => `${d.do} ${d.how}`) }; };
  assert.deepEqual(go(() => {}), { result: "merged", line: null, beats: 2, deeds: ["merge --squash"] });
  assert.deepEqual(go((w) => w.gh.set((g) => { g.late = 2; })), { result: "merged", line: null, beats: 4, deeds: ["merge --squash"] }, "each look says that it's still at it");
  assert.deepEqual(go((w) => w.gh.set((g) => { g.repos["acme/shop"].queue = true; })), { result: "queued", line: null, beats: 2, deeds: ["queue --squash"] });
  assert.deepEqual(go((w) => w.gh.set((g) => { g.before = { "pr merge": { repo: "acme/shop", number: 12, set: { headRefOid: "b".repeat(40) } } }; })), { result: "moved", line: null, beats: 2, deeds: [] });
  assert.equal(go((w) => w.gh.set((g) => { g.repos["acme/shop"].refuses = "the base branch policy prohibits the merge."; })).result, "refused");
});
