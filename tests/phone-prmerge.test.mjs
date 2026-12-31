// Merging a pull request from a phone (phone/prmerge.js, prmergejob.js), with no window: once, only the commit that was shown, never said before GitHub
// says it, and its cards after it. GitHub is phone-gh.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, BEN, endAll, mac, until, world } from "./phone-code-world.mjs";
import { repoKey } from "../mods/ws-switcher/phone/tools.js";

const LONG = { timeout: 90000 }, SHOP = repoKey({ host: "github.com", repo: "acme/shop" }), URL12 = "https://github.com/acme/shop/pull/12", OTHER = "b".repeat(40);
const HEAD = "\n## Slices\n\n| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n";
const card = (id, status, more = "", rows = "") => `---\nid: ${id}\ntitle: Card ${id}\nstatus: ${status}\n${more}---\n\nText.\n${rows && HEAD + rows}`;
const homes = [];
test.afterEach(async () => { for (const h of homes.splice(0)) fs.rmSync(`${h}/github/hold`, { force: true }); await endAll(); });

async function start(w = world(), o) {
  homes.push(w.h);
  const m = await mac(w, o);
  m.worker.pulls.agents = () => ({ agents: [] });
  const say = (l, more = {}) => ({ do: "merge", item: l.sign.item, seen: l.seen, head: l.sign.head, into: l.sign.into, method: "squash", ...more });
  Object.assign(m, {
    look: (more) => m.ask("pr_look", { repo: SHOP, number: 12 }, more),
    press: (l, { act, who = ANN, ...more } = {}, line) => m.signed(say(l, more), { who, ...(act && { act }) }),
    send: (signed, more) => m.ask("pr_merge", { repo: SHOP, number: 12, ...signed }, more),
    ends: (act, more) => until(async () => { const r = await m.did(act, more); return !["running"].includes(r.is) && r; }, "the end", 30000),
  });
  return { w, m };
}
const deeds = (w) => w.gh.deeds().map((d) => `${d.do} ${d.number} ${d.how}`);
const task = (w, ws, n, t) => w.put(`.herdr/workspaces/${ws}/tasks/${n}.md`, t), read = (w, ws, n) => fs.readFileSync(`${w.h}/.herdr/workspaces/${ws}/tasks/${n}.md`, "utf8");
const status = (t) => /^status: (.*)$/m.exec(t)[1], rows = (t) => t.split("\n").filter((l) => /^\| S\d/.test(l)).map((l) => l.split("|").map((c) => c.trim())).map((c) => `${c[1]} ${c[4]}${c[6] ? " linked" : ""}`);

test("merged once, however often it's pressed, and its cards go on in every workspace that's on", LONG, async () => {
  const w = world();
  task(w, "acme", "ACM-1", card("ACM-1", "review", `pr: ${URL12}\n`)); task(w, "acme", "ACM-2", card("ACM-2", "review", "folder: shop\nbranch: feat/cart\n")); task(w, "acme", "ACM-3", card("ACM-3", "review", "folder: blog\nbranch: feat/cart\n"));
  task(w, "acme", "ACM-4", card("ACM-4", "review", "folder: shop\npr: 12\n")); task(w, "acme", "ACM-5", card("ACM-5", "review", `folder: shop\nbranch: feat/cart\npr: https://github.com/acme/shop/pull/9\n`)); task(w, "garden", "GAR-1", card("GAR-1", "review", `pr: ${URL12}\n`));
  const { m } = await start(w), l = await m.look(), s = m.press(l), theirs = m.press(l, { who: BEN });
  assert.equal(l.can, true, JSON.stringify(l));
  const want = { is: "in", result: "merged", cards: ["ACM-1", "ACM-2", "ACM-4"].map((id) => ({ id, title: `Card ${id}`, to: "done" })) };
  w.put("github/hold", "");
  const mine = [m.send(s), m.send(s), m.send(s)];
  await until(() => deeds(w).length, "GitHub has it", 30000);
  const other = await m.send(theirs, { who: BEN, l: m.line() });
  fs.rmSync(`${w.h}/github/hold`);
  await m.ends(s.act);
  const all = [...(await Promise.all(mine)).map((r) => (r.is === "running" ? want : r)), other]; // a slow computer: it goes on after 10 s
  assert.deepEqual(all.slice(0, 3), [want, want, want]);
  assert.deepEqual([all[3].is, all[3].why, all[3].now.what, "act" in all[3].now], ["no", "running", "pr-merge", false]);
  assert.deepEqual([deeds(w), w.gh.deeds()[0].head], [["merge 12 --squash"], l.head]);
  assert.deepEqual([["acme", "ACM-1"], ["acme", "ACM-2"], ["acme", "ACM-3"], ["acme", "ACM-4"], ["acme", "ACM-5"], ["garden", "GAR-1"]].map(([ws, n]) => status(read(w, ws, n))), ["done", "done", "review", "done", "review", "done"]);
  assert.deepEqual(await m.did(s.act), want);
  assert.equal((await m.send(m.press(l))).why, "changed", "it's over now, so what was shown isn't so any more");
});

test("a commit pushed between look and press, and one between the Mac's look and the merge: nothing is merged, and the new one is shown", LONG, async () => {
  const { w, m } = await start(), l = await m.look();
  w.gh.pull(12, { headRefOid: OTHER });
  const a = await m.send(m.press(l));
  assert.deepEqual([a.is, a.why, a.now.head], ["no", "changed", OTHER]);
  const b = m.press(await m.look());
  w.gh.set((g) => { g.before = { "pr merge": { repo: "acme/shop", number: 12, set: { headRefOid: "c".repeat(40) } } }; });
  const r = await m.send(b);
  assert.deepEqual([r.is, r.why, r.now?.head], ["no", "changed", "c".repeat(40)]);
  assert.deepEqual(deeds(w), []);
  const again = await start(w);
  assert.equal((await again.m.did(b.act)).now.head, "c".repeat(40), "also after a new start");
});

test("its base becomes another branch: nothing is merged; in the very last moment, it's said where it went", LONG, async () => {
  const { w, m } = await start(), l = await m.look(), { longs } = m.worker, go = longs.go.bind(longs);
  longs.go = (...a) => { w.gh.pull(12, { baseRefName: "release" }); return go(...a); };
  const r = await m.send(m.press(l)); longs.go = go;
  assert.deepEqual([r.is, r.why, r.now?.into, deeds(w)], ["no", "changed", "release", []]);
  w.gh.pull(12, { baseRefName: "main" });
  w.gh.set((g) => { g.before = { "pr merge": { repo: "acme/shop", number: 12, set: { baseRefName: "release" } } }; });
  const s = m.press(await m.look()); await m.send(s);
  const { is, result, into } = await m.ends(s.act);
  assert.deepEqual([is, result, into, deeds(w)], ["in", "merged", "release", ["merge 12 --squash"]]);
});

for (const [name, said] of [["the line breaks", "error connecting to api.github.com"], ["GitHub stumbles", "HTTP 502: Bad Gateway (https://api.github.com/graphql)"]]) test(`${name} after it merged, and GitHub still says open: running, never a no`, LONG, async () => {
  const w = world(); task(w, "acme", "ACM-1", card("ACM-1", "review", `pr: ${URL12}\n`));
  const { m } = await start(w), s = m.press(await m.look()), heard = [];
  w.gh.set((g) => { g.after = { fails: said }; g.late = 2; });
  const first = m.send(s).then((r) => heard.push(r.is));
  await until(async () => { const r = await m.did(s.act); heard.push(r.is); return r.is !== "running"; }, "the end", 45000); await first;
  assert.ok(!heard.includes("no"), heard.join());
  assert.deepEqual([(await m.ends(s.act)).result, deeds(w), status(read(w, "acme", "ACM-1"))], ["merged", ["merge 12 --squash"], "done"]);
});

test("GitHub says it late: running until then, and never merged before", LONG, async () => {
  const { w, m } = await start(), l = await m.look();
  w.gh.set((g) => { g.late = 3; });
  const s = m.press(l), said = m.send(s), steps = [];
  const r = await until(async () => { const x = await m.did(s.act), late = w.gh.now().late; if (x.is === "in") assert.equal(late, 0); steps.push(`${x.is} ${x.step ?? ""}`); return x.is === "in" && x; }, "the end", 30000);
  assert.equal(r.result, "merged");
  assert.ok(steps.includes("running confirms"), steps.join());
  assert.equal((await said).is, "in");
  assert.deepEqual(deeds(w), ["merge 12 --squash"]);
});

test("a queue: it's in it, and that isn't merged, also when gh says nothing of a queue; its card stays", LONG, async () => {
  for (const queue of [true, "quiet"]) {
    const w = world(); task(w, "acme", "ACM-1", card("ACM-1", "review", `pr: ${URL12}\n`));
    w.gh.set((g) => { g.repos["acme/shop"].queue = queue; });
    const { m } = await start(w), l = await m.look(), s = m.press(l);
    await m.send(s);
    assert.deepEqual([await m.ends(s.act), deeds(w), status(read(w, "acme", "ACM-1"))], [{ is: "in", result: "queued" }, ["queue 12 --squash"], "review"]);
    // Its turn comes: whoever looks at the list or the page next hears it, and the card follows then, also after a new start.
    w.gh.pull(12, { state: "MERGED", isInMergeQueue: false, mergedAt: "2026-12-30T11:00:00Z" });
    const next = queue === "quiet" ? (await start(w)).m : m;
    await until(() => next.worker.merges.waits.size, "it's waited for");
    await (queue === "quiet" ? next.ask("pr", { repo: SHOP, number: 12 }) : next.ask("prs", { fresh: true }));
    await until(() => status(read(w, "acme", "ACM-1")) === "done", "the card follows", 30000);
    assert.deepEqual(await until(async () => { const r = await next.did(s.act); return r.result === "merged" && r; }, "it says so"), { is: "in", result: "merged", cards: [{ id: "ACM-1", title: "Card ACM-1", to: "done" }] });
  }
});

test("refused, closed, signed out: each a no with its word, and nothing merged", LONG, async () => {
  const { w, m } = await start(), l = await m.look();
  w.gh.set((g) => { g.repos["acme/shop"].refuses = "At least 1 approving review is required."; });
  assert.deepEqual(await m.send(m.press(l)), { is: "no", why: "refused", said: "GitHub said no: At least 1 approving review is required." });
  assert.equal((await m.send(m.press(l, { method: "merge" }))).why, "changed", "a way of merging that the repo doesn't allow");
  assert.equal((await m.send({ ...m.press(l), text: m.press({ ...l, sign: { ...l.sign, item: "github.com/acme/shop#13" } }).text })).why, "text");
  assert.equal((await m.send({ ...m.press(l), sig: "AAAA" })).why, "signature");
  w.gh.set((g) => { g.down = "signed_out"; });
  assert.equal((await m.send(m.press(l))).why, "signed_out");
  assert.deepEqual(deeds(w), []);
});

test("gh is killed after it merged and before it answered, and so are the job and the Mac's part: one merge, and the next start says it", LONG, async () => {
  const w = world(); task(w, "acme", "ACM-1", card("ACM-1", "review", `pr: ${URL12}\n`));
  const one = await start(w), l = await one.m.look(), s = one.m.press(l), dir = `${w.dir}/longs/${ANN.id}-${s.act}`;
  w.put("github/hold", "");
  one.m.send(s).catch(() => {});
  await until(() => deeds(w).length, "GitHub has it", 30000);
  const run = JSON.parse(fs.readFileSync(`${dir}/run.json`, "utf8"));
  one.m.worker.longs.stop();
  process.kill(run.pid, "SIGKILL"); process.kill(-run.child.pid, "SIGKILL");
  fs.rmSync(`${w.h}/github/hold`);
  const two = await start(w);
  assert.deepEqual(await two.m.ends(s.act), { is: "in", result: "merged", cards: [{ id: "ACM-1", title: "Card ACM-1", to: "done" }] });
  assert.deepEqual([deeds(w), status(read(w, "acme", "ACM-1"))], [["merge 12 --squash"], "done"]);
});

test("GitHub goes away right after it was asked: running, not a no, and then what became of it", LONG, async () => {
  const { w, m } = await start(), l = await m.look(), s = m.press(l);
  w.gh.set((g) => { g.after = { down: "offline", fails: true }; });
  const said = m.send(s);
  await until(() => deeds(w).length, "GitHub has it", 30000);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((await m.did(s.act)).is, "running");
  w.gh.set((g) => { delete g.down; });
  assert.equal((await m.ends(s.act)).result, "merged");
  await said;
  assert.deepEqual(deeds(w), ["merge 12 --squash"]);
});

test("spec cards: the rows of that branch close with the link; what came after the merge holds one back", LONG, async () => {
  const w = world();
  task(w, "acme", "ACM-1", card("ACM-1", "review", "", "| S1 | One | shop | review | feat/cart |  |  | 2026-12-20 |\n| S2 | Two | shop | doing | feat/cart |  |  | 2026-12-21 |\n"));
  task(w, "acme", "ACM-2", card("ACM-2", "doing", "", `| S1 | One | shop | review | feat/cart | ${URL12} |  |  |\n| S2 | Two | shop | doing | feat/other |  |  |  |\n| S3 | Three | blog | doing | feat/cart |  |  |  |\n`));
  const { m } = await start(w), r = await m.send(m.press(await m.look()));
  assert.deepEqual(r, { is: "in", result: "merged", cards: [{ id: "ACM-1", title: "Card ACM-1", to: "done" }] });
  assert.deepEqual([rows(read(w, "acme", "ACM-1")), status(read(w, "acme", "ACM-2")), rows(read(w, "acme", "ACM-2"))], [["S1 done linked", "S2 done linked"], "doing", ["S1 done linked", "S2 doing", "S3 doing"]]);
  await endAll();
  const x = world(); task(x, "acme", "ACM-1", card("ACM-1", "review", "", "| S1 | One | shop | review | feat/cart |  |  |  |\n"));
  const head = x.git(x.cart, "rev-parse", "HEAD"); x.put("work/trees/cart/more.js", "1\n"); x.git(x.cart, "add", "."); x.git(x.cart, "commit", "-qm", "more"); x.gh.pull(12, { headRefOid: head });
  const b = await start(x), held = await b.m.send(b.m.press(await b.m.look()));
  assert.deepEqual([held, rows(read(x, "acme", "ACM-1"))], [{ is: "in", result: "merged", cards: [], held: [{ id: "ACM-1", title: "Card ACM-1", held: [{ slice: "S1", why: "after" }] }] }, ["S1 review"]]);
});

test("a repo of a workspace that's off: as one that never was", LONG, async () => {
  const { w, m } = await start(), l = await m.look(), s = m.press(l);
  w.off("acme");
  const never = await m.ask("pr_merge", { repo: SHOP, number: 12, ...s, ws: "nowhere" });
  assert.deepEqual([await m.send(s), deeds(w)], [never, []]);
  assert.deepEqual(never, { error: "not_there" });
});
