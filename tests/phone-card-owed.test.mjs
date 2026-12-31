// What a long step leaves to be written on a card (phone/cardowed.js): once, by the worker, whatever ends in between.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, mac, endAll } from "./phone-code-world.mjs";

test.afterEach(endAll);
const card = (id, more = "") => `---\nid: ${id}\ntitle: Card ${id}\nstatus: review\n${more}---\n\nText.\n`;
const HOW = {
  change: (text, _def, _name, end) => (!text.includes(`pr: ${end.facts.url}`) ? null : text.includes("kept: yes") ? { text, held: ["S2"] } : text.replace("status: review", "status: done")),
  says: (text, name) => (text.includes("status: done") ? { id: name, to: "done" } : null),
};
async function owing() {
  const w = world(), of = (ws, n) => `.herdr/workspaces/${ws}/tasks/${n}.md`, dir = `${w.dir}/longs/p0123456789-00000000000000a1`;
  w.put(of("acme", "ACM-1"), card("ACM-1", "pr: u1\n")); w.put(of("acme", "ACM-2"), card("ACM-2", "pr: u2\n")); w.put(of("garden", "GAR-1"), card("GAR-1", "pr: u1\n"));
  const end = (url, card = "owed") => w.put(`.herdr/phone/longs/p0123456789-00000000000000a1/end.json`, { v: 1, is: "in", result: "merged", card, facts: { url } });
  const m = await mac(w), about = { ws: "acme", dir };
  return { w, m, dir, end, about, settle: (how) => m.worker.cardOwed.settle(null, about, { ...HOW, ...how }), text: (ws, n) => fs.readFileSync(`${w.h}/${of(ws, n)}`, "utf8"), put: (ws, n, t) => w.put(of(ws, n), t), kept: () => JSON.parse(fs.readFileSync(`${dir}/end.json`, "utf8")) };
}

test("the cards that are its are written once, and what the job wrote down for that goes", async () => {
  const o = await owing(); o.end("u1");
  const [a, b] = await Promise.all([o.settle({ all: true }), o.settle({ all: true })]);
  assert.equal(a, b, "one at a time");
  assert.deepEqual(a, { v: 1, is: "in", result: "merged", card: "moved", cards: [{ id: "ACM-1", to: "done" }] });
  assert.deepEqual([o.kept(), o.text("acme", "ACM-1").includes("done"), o.text("acme", "ACM-2").includes("done"), o.text("garden", "GAR-1").includes("done")], [a, true, false, true]);
  o.put("acme", "ACM-1", card("ACM-1", "pr: u1\n"));
  await o.settle();
  assert.ok(o.text("acme", "ACM-1").includes("review"), "not a second time");
});

test("none that is its, one that stays, and only the press's own workspace without `all`", async () => {
  const o = await owing(); o.end("u9");
  assert.deepEqual(await o.settle(), { v: 1, is: "in", result: "merged", card: "none", cards: [] });
  o.end("u1"); o.put("acme", "ACM-1", card("ACM-1", "pr: u1\nkept: yes\n"));
  assert.deepEqual(await o.settle(), { v: 1, is: "in", result: "merged", card: "held", cards: [], held: [{ id: "ACM-1", title: "Card ACM-1", held: ["S2"] }] });
  assert.ok(o.text("garden", "GAR-1").includes("review"));
});

test("a workspace that's off, or a card that can't be written now: it stays owed, and is done later", async () => {
  const o = await owing(); o.end("u1");
  o.w.off("acme");
  assert.equal((await o.settle()).card, "owed");
  assert.ok(o.text("acme", "ACM-1").includes("review"));
  o.w.off();
  const tasks = `${o.w.h}/.herdr/workspaces/acme/tasks`;
  fs.chmodSync(tasks, 0o500);
  try { assert.equal((await o.settle()).card, "owed"); } finally { fs.chmodSync(tasks, 0o700); }
  assert.deepEqual([(await o.settle()).card, o.text("acme", "ACM-1").includes("done")], ["moved", true]);
});
