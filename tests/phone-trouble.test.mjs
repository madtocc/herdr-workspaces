// Who has a trouble in hand, as a phone hears it (phone/trouble.js): the one record of the window and phones, and who is at work without one.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { endAll, until } from "./phone-code-world.mjs";
import { there } from "./phone-trouble-world.mjs";

after(endAll);
test("the window's record is a phone's too, under the pull request's name or the checkout's", async () => {
  const { w, agent, book, rec, hand } = await there();
  assert.equal(await hand(), null);
  const x = await agent(w.cart, "working"), r = rec(x);
  assert.ok((await book.take(r, () => false)).ok);
  const h = await hand({ pr: "github.com/Acme/Shop#12" });
  assert.deepEqual({ ...h, who: 0 }, { who: 0, kinds: ["checks", "conflicts"], session: x.address, state: "works", since: r.at, from: "mac" });
  await book.drop(r);
  await book.take({ ...r, key: `git:${fs.realpathSync(w.cart)}`, kinds: ["pull"], by: "phone" }, () => false);
  assert.deepEqual([(await hand()).kinds, (await hand()).from], [["pull"], "phone"]);
});

test("one that's over is nobody's, and a number that's another session's by now isn't it", async () => {
  const { w, agent, book, rec, hand } = await there(), x = await agent(w.cart, "idle");
  await book.take(rec(x, { worked: true }), () => false);
  assert.equal(await hand(), null);
  await book.take(rec(x, { made: 1 }), () => true);
  assert.equal(await hand(), null);
});

test("who is at work in the checkout has it without a record, one that's free there or works elsewhere doesn't", async () => {
  const { w, agent, hand } = await there();
  await agent(w.shop, "working"); await agent(w.cart, "idle", "claude");
  assert.equal(await hand(), null);
  const x = await agent(w.cart, "blocked");
  assert.deepEqual([(await hand()).state, (await hand()).session, (await hand()).kinds], ["asks", x.address, []]);
});

test("one that this phone may not see has no name and no session", async () => {
  const { w, m, agent, book, rec, hand } = await there(), x = await agent(w.tools, "working", "codex", "garden");
  await book.take(rec(x, { ws: "garden" }), () => false);
  w.off("garden");
  await until(() => m.worker.gate.look().on.every((d) => d.id !== "garden"));
  const h = await hand();
  assert.deepEqual([h.who, h.session, h.state], ["an agent", undefined, "works"]);
});

test("a hand of an older window's own file counts, and records that can't be read are nobody's free pass", async () => {
  const { w, agent, hand, t } = await there(), x = await agent(w.shop, "working");
  w.put(".herdr/runner/prs.json", { items: { "/a.md": { repo: "acme/shop", f: { number: 12 } } } });
  w.put(".herdr/runner/prhands.json", { "/a.md@12": { key: "/a.md", number: 12, ws: "acme", taskId: "A-1", state: "sent", agent: "codex", terminal: x.address, at: Date.now() } });
  assert.equal((await hand()).session, x.address);
  w.put(".herdr/runner/prhands.json", {});
  assert.equal(await hand(), null);
  t.book.io = { ...t.book.io, list: async () => { throw Object.assign(new Error("no"), { code: "EACCES" }); } };
  await assert.rejects(hand());
});

test("a hand of a workspace that's off: that somebody has it and how it stands, and no more", async () => {
  const { w, m, book, rec, hand } = await there();
  await book.take({ ...rec(null), ws: "garden", state: "starting", agent: "garden's reviewer" }, () => false);
  assert.equal((await hand()).who, "garden's reviewer");
  w.off("garden"); await until(() => m.worker.gate.look().on.every((d) => d.id !== "garden"));
  assert.deepEqual(await hand(), { who: "an agent", state: "starting" });
});
