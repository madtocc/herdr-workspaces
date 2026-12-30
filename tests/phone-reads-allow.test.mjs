// A phone allows or refuses an agent's one-time read: one signed yes, one read, exactly what was shown, or nothing is read.
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pressing, until, wait, requests, change, reads, put, file, connection, ACCOUNT, ANN, BEN } from "./phone-reads-world.mjs";
import { thingWords } from "../mods/ws-settings/phonelists.js";
import { answer, hooks } from "../mods/ws-switcher/connectors/lookup.js";

const opts = { skip: process.platform === "win32" };
// The Mac's own window: the same claim, in this process.
const mac = (w, id, decision) => { process.env.HOME = w.h; process.env.PATH = `${w.h}/bin:${process.env.PATH}`; hooks.rootOf = () => w.kid.pid; const r = w.one(id); return answer({ ws: "acme", request: id, decision, shown: JSON.stringify([r.service, r.op, r.in, null, null, r.limit, null, r.connection, r.resource.id, r.resource.name]) }); };
const over = (w, id) => until(() => !["pending", "reading"].includes(w.one(id).state) && w.one(id), 20000);

describe("allowing a one-time read", opts, () => {
  test("found by name, allowed with a lower limit: read once, and the agent has it; the same press again does nothing", async (t) => {
    const w = await pressing(); t.after(w.end);
    const a = await w.asks(), first = await until(async () => { const p = await w.page(a.id); return p.state === "waits" && p; });
    assert.deepEqual([first.pick, first.seen, first.sign, first.accounts], [null, null, true, [{ account: ACCOUNT, name: "Acme", can: true, why: null }]]);
    assert.equal((await w.m.ask(w.p.line, "read_pick", { read: a.id, account: ACCOUNT })).pick.is, "looking");
    const p = await until(async () => { const q = await w.page(a.id); return q.pick?.is === "one" && q; });
    assert.equal(p.pick.name, "acme/store"); assert.match(p.seen, /^[0-9a-f]{64}$/); assert.ok(p.n > first.n); assert.equal(reads(w.h), 0);
    assert.deepEqual(await w.allow(w.signs(p, a.id, { limit: 6 })), { is: "no", why: "limit" });
    const s = w.signs(p, a.id, { limit: 3 }), r = await w.allow(s);
    assert.equal(r.is, "in");
    await over(w, a.id);
    assert.equal((await w.allow(s)).is, "in");
    assert.deepEqual(await w.did(s.act), { is: "in", state: "done" });
    assert.deepEqual([reads(w.h), w.one(a.id).approvedLimit, w.one(a.id).answeredBy], [1, 3, { by: ANN.id, act: s.act }]);
    await until(() => a.said()?.status === "ok");
    const mine = await w.page(a.id), other = await w.page(a.id, BEN);
    assert.deepEqual([mine.state, mine.by, mine.results, other.by, mine.seen], ["done", "this", 1, "phone", null]);
    assert.deepEqual(await w.allow(w.signs(p, a.id, { phone: BEN }), BEN), { is: "no", why: "answered", by: "phone" });
  });

  test("what isn't signed for exactly this is no yes: nothing is read", async (t) => {
    const w = await pressing(); t.after(w.end);
    const id = w.waits(), other = w.waits(), p = await w.page(id), q = await w.page(other), good = w.signs(p, id);
    const why = async (s, phone) => { const r = await w.allow(s, phone); return `${r.is} ${r.why}`; };
    assert.equal(await why({ text: good.text }), "no signature");
    assert.equal(await why(w.signs(p, id, { by: BEN })), "no signature");
    assert.equal(await why(w.signs(p, id, { phone: BEN })), "no phone");
    assert.equal(await why(w.signs(p, other)), "no changed", "one for another request");
    assert.equal(await why(w.signs(p, id, { at: Date.now() - 400000 })), "no clock");
    // The request is written anew after its page: another repository, more of it, another end.
    for (const more of [{ resource: { id: "56", name: "acme/board" } }, { limit: 20 }, { in: "acme/board" }, { expiresAt: Date.now() + 900000 }, { page: "p1.abcdef" }]) {
      const x = w.waits(), s = w.signs(await w.page(x), x);
      change(w.h, x, () => more);
      const r = await w.allow(s);
      assert.deepEqual([r.is, r.why, r.now.state], ["no", "changed", "waits"], JSON.stringify(more));
      assert.equal(w.one(x).state, "pending");
    }
    // Between the look here and the claim: the claim itself says no.
    const late = w.waits(), s = w.signs(await w.page(late), late), run = w.m.reads.shows.run.bind(w.m.reads.shows);
    w.m.reads.shows.run = (...a) => { change(w.h, late, () => ({ resource: { id: "56", name: "acme/board" } })); return run(...a); };
    assert.equal(await why(s), "no changed");
    w.m.reads.shows.run = run;
    // The account is another one by now, under the same name.
    const swap = w.waits(), z = w.signs(await w.page(swap), swap);
    put(file(w.h, "acme", "connections.json"), { v: 2, connections: [connection({ identity: { user: "102", userName: "ben" } })], pending: [] });
    await w.allow(z);
    assert.equal((await over(w, swap)).state, "failed");
    assert.equal(reads(w.h), 0);
    assert.equal(w.one(other).state, "pending", q.state);
  });

  test("the agent ends or the time runs out during Face ID: nothing is read, and the page says so", async (t) => {
    const w = await pressing(); t.after(w.end);
    const late = w.waits(), l = w.signs(await w.page(late), late), a = await w.asks();
    change(w.h, late, () => ({ expiresAt: Date.now() - 1 }));
    assert.deepEqual(await w.allow(l), { is: "no", why: "expired" });
    assert.equal((await w.page(late)).state, "expired");
    change(w.h, a.id, () => ({ connection: ACCOUNT, account: "Acme", resource: { id: "55", name: "acme/store" }, print: w.one(late).print }));
    const s = w.signs(await until(async () => { const p = await w.page(a.id); return p.seen && p; }), a.id);
    a.kid.kill("SIGKILL"); await wait(100);
    assert.deepEqual(await w.allow(s), { is: "no", why: "closed" });
    assert.equal((await w.page(a.id)).state, "closed");
    assert.deepEqual(await w.deny(a.id), { is: "no", why: "closed" });
    assert.equal(reads(w.h), 0);
  });

  test("a name that several have: nothing to allow before one is picked, and only one of those", async (t) => {
    const w = await pressing(); t.after(w.end);
    const found = [{ id: "team-aa7c1d@example.com", name: "Team" }, { id: "team-bb90be@example.com", name: "Team" }];
    const id = w.waits({ resource: null, resolveKind: "ambiguous", resolveError: "2 match", found }), p = await w.page(id);
    assert.deepEqual([p.pick.is, p.seen, p.pick.found.map((x) => x.more)], ["several", null, ["…7c1d", "…90be"]]);
    assert.ok(!JSON.stringify(p).includes("@"), "no id is sent");
    assert.equal((await w.allow(w.signs(p, id))).why, "changed");
    const bad = await w.m.ask(w.p.line, "read_pick", { read: id, account: ACCOUNT, found: "f0123456789" });
    assert.equal(bad.pick.is, "several");
    const q = await w.m.ask(w.p.line, "read_pick", { read: id, account: ACCOUNT, found: p.pick.found[1].found });
    assert.deepEqual([q.pick.is, q.pick.name, w.one(id).resource.id], ["one", "Team", found[1].id]);
    assert.match(q.seen, /^[0-9a-f]{64}$/);
    const none = w.waits({ connection: null, account: null, resource: null, in: "acme/none" });
    await w.m.ask(w.p.line, "read_pick", { read: none, account: ACCOUNT });
    const n = await until(async () => { const x = await w.page(none); return x.pick?.is === "none" && x; });
    assert.equal(n.seen, null); assert.match(n.pick.said, /has no repository/);
  });

  test("a press that was stopped can't count later, and a new start of this program knows what became of one", async (t) => {
    const w = await pressing(); t.after(w.end);
    const id = w.waits(), s = w.signs(await w.page(id), id), run = w.m.reads.shows.run, args = [];
    let lets;
    w.m.reads.shows.run = async (a) => { args.push(a); return new Promise((r) => { lets = r; }); }; // the command hangs before its claim
    const hangs = w.allow(s);
    await until(() => args.length);
    w.m.reads.shows.run = run;
    w.start();
    assert.equal((await w.did(s.act)).is, "running");
    const at = args[0].indexOf("--until");
    args[0][at + 1] = String(Date.now() - 1);
    assert.equal((await w.m.reads.shows.run(args[0], 9000)).ok, false);
    assert.equal(w.one(id).state, "pending");
    w.presses.of({ act: s.act, phone: ANN.id, ws: "acme" }).at -= 60000;
    assert.equal((await w.did(s.act)).is, "never");
    assert.equal(reads(w.h), 0);
    lets(null);
    await hangs;
  });
});

for (const [name, decision] of [["a yes", "allow"], ["a no", "deny"]]) test(`${name} on the Mac and a yes on the phone at once, 50 times: one counts, and the other hears which`, opts, async (t) => {
  const w = await pressing(); t.after(w.end);
  let phone = 0, read = 0;
  for (let i = 0; i < 10; i++) await Promise.all(Array.from({ length: 5 }, (_, k) => k).map(async (k) => {
    const id = w.waits(), s = w.signs(await w.page(id), id), [r, m] = await Promise.all([w.allow(s), wait(20 * ((i + k) % 10)).then(() => mac(w, id, decision))]);
    const x = await over(w, id), mine = x.answeredBy.by !== "mac";
    if (mine) phone++;
    if (x.state === "done") read++;
    assert.deepEqual(mine ? [r.is, m.ok] : [r, m.ok], mine ? ["in", false] : [{ is: "no", why: "answered", by: "mac" }, true]);
  }));
  console.log(`${name}: ${phone} of 50 were the phone's`);
  assert.equal(reads(w.h), read);
  assert.equal(read, decision === "allow" ? 50 : phone);
  assert.equal(requests(w.h).filter((r) => r.state === "reading").length, 0);
});

test("two phones allow at once, 50 times: one claim, one read, and the other hears that another phone answered", opts, async (t) => {
  const w = await pressing(); t.after(w.end);
  let ann = 0;
  for (let i = 0; i < 10; i++) await Promise.all(Array.from({ length: 5 }, (_, k) => k).map(async (k) => {
    const id = w.waits(), p = await w.page(id), press = (phone) => w.allow(w.signs(p, id, { phone }), phone);
    // Who presses first changes, and by how much: from together to 90 ms apart.
    const late = () => wait(20 * ((i + k) % 5)), first = (i + k) % 2 === 0;
    const [a, b] = await Promise.all([first ? press(ANN) : late().then(() => press(ANN)), first ? late().then(() => press(BEN)) : press(BEN)]);
    const x = await over(w, id);
    assert.ok([ANN.id, BEN.id].includes(x.answeredBy.by));
    const mine = x.answeredBy.by === ANN.id;
    if (mine) ann++;
    assert.deepEqual([x.state, mine ? a.is : b.is, mine ? b : a], ["done", "in", { is: "no", why: "answered", by: "phone" }]);
  }));
  console.log(`two phones: ${ann} of 50 were the first one's`);
  assert.equal(reads(w.h), 50);
  const lines = fs.readFileSync(file(w.h, "acme", "usage.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.filter((l) => l.outcome === "reading").length, 50, "one claim each");
});

test("what a phone allowed or refused, in Settings' words, and the name of an account that is an address", opts, async (t) => {
  assert.equal(thingWords({ what: "read", on: "up to 3 pull requests waiting for review in acme/store", item: "Acme", how: "allow" }), "Allowed reading up to 3 pull requests waiting for review in acme/store, with Acme");
  assert.equal(thingWords({ what: "read", on: "the latest message in #launch", how: "deny", unsure: true }), "May have said no to reading the latest message in #launch");
  const w = await pressing(); t.after(w.end);
  put(file(w.h, "acme", "connections.json"), { v: 2, connections: [connection({ name: "ann@example.com" })], pending: [] });
  const id = w.waits({ resource: null, resolveKind: "not_found", resolveError: 'ann@example.com has no repository "acme/store" it can read' }), p = await w.page(id);
  assert.deepEqual([p.accounts[0].name, p.pick.said], ["GitHub 1", 'GitHub 1 has no repository "acme/store" it can read']);
  assert.ok(!JSON.stringify(p).includes("ann@"));
  const r = await w.deny(id);
  assert.deepEqual(r, { is: "in", state: "denied" });
  assert.equal((await w.page(id, BEN)).by, "phone");
});
