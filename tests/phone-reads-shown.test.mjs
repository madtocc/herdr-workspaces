// An agent's request for a one-time read reaches the phone, also with Herdr's window closed, and only where it belongs.
import test from "node:test";
import assert from "node:assert/strict";
import { world, until, wait, requests, change, reads, put } from "./phone-reads-world.mjs";

const skip = process.platform === "win32";
const inNeeds = async (w, id) => (await w.p.needs()).reads.find((r) => r.read === id);

test("no window, no phone there: it rings and stands in Needs you within 10 seconds; a no takes it away", { skip }, async (t) => {
  const w = await world({ alerts: true });
  t.after(w.end);
  await w.leaves();
  const a = await w.asks();
  await until(() => w.rang(a.id).length, 20000);
  const x = w.bodies().at(-1).list.find((y) => y.to.read === a.id), took = w.rang(a.id)[0].at - a.at;
  console.log(`rang after ${took} ms`);
  assert.ok(took < 10000, `${took} ms`);
  assert.deepEqual([x.kind, x.what, x.is, x.to], ["asks", "agent", "asks", { kind: "read", ws: "acme", read: a.id }]);
  assert.ok(!JSON.stringify(w.bodies()).includes("store"), "no word of what's asked");
  const line = w.m.line(), n = await w.m.ask(line, "needs"), r = n.reads.find((y) => y.read === a.id);
  assert.deepEqual([r.ws, r.since, r.until, r.words], ["acme", a.at, a.at + 600000, "up to 5 pull requests waiting for review in acme/store"]);
  assert.equal((await w.m.ask(line, "workspaces")).list.find((y) => y.id === "acme").reads, 1);
  a.kid.kill("SIGKILL");
  await until(() => !w.stands(a.id), 15000);
  await until(() => a.request().state === "closed");
  assert.equal(reads(w.h), 0);
});

test("a window that closes and a part for phones that ends hand it over; its end stays the old one", { skip }, async (t) => {
  const w = await world();
  t.after(w.end);
  const a = await w.asks();
  await until(async () => inNeeds(w, a.id), 10000);
  assert.match(a.request().shownBy, new RegExp(`^${process.pid}@`));
  change(w.h, a.id, () => ({ shownBy: "999999@Tue Dec 29 10:00:00 2026" })); // who showed it isn't there any more
  await until(() => a.request().shownBy.startsWith(`${process.pid}@`), 10000);
  assert.deepEqual([a.request().state, a.request().expiresAt], ["pending", a.at + 600000]);
  assert.ok(await inNeeds(w, a.id));
  change(w.h, a.id, () => ({ expiresAt: Date.now() - 1 }));
  await until(() => a.request().state === "expired", 10000);
  assert.equal(await inNeeds(w, a.id), undefined);
});

test("asked from a terminal of another workspace, from one that's off, or by a process outside its terminal: it's in no list", { skip }, async (t) => {
  const w = await world({ alerts: true });
  t.after(w.end);
  const good = await w.asks(), wrong = await w.asks({ in: "blog", from: "acme" }), stray = await w.asks({ bound: false });
  put(`${w.h}/off.json`, ["blog"]);
  const off = await w.asks({ in: "blog" }), seen = new Set();
  for (let i = 0; i < 60; i++) { for (const r of (await w.p.needs()).reads) seen.add(r.read); await wait(150); }
  assert.deepEqual([...seen], [good.id]);
  assert.deepEqual([wrong, stray].map((x) => x.request().state), ["refused", "refused"]);
  assert.equal(off.request().state, "pending", "nobody looks into one that's off");
  assert.equal(off.request().shownBy, undefined);
  assert.deepEqual([wrong, stray, off].flatMap((x) => w.rang(x.id)), []);
});
