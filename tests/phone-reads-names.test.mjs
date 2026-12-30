// A name that fits several conversations or calendars, or none, looked up as the Mac looks it up (claude is a stand-in): nothing
// can be allowed before one is picked, and then that one alone is read, once.
import test from "node:test";
import assert from "node:assert/strict";
import { pressing, until, claude, called, change, SLACK, CALENDAR } from "./phone-reads-world.mjs";

const opts = { skip: process.platform === "win32" };
// An agent asks, the phone picks the account: the page once the name was looked up.
async function looked(w, account, ask) {
  const a = await w.asks(ask);
  const first = await until(async () => { const p = await w.page(a.id); return p.state === "waits" && p; }, 15000);
  assert.deepEqual([first.pick, first.seen], [null, null]);
  assert.equal((await w.m.ask(w.p.line, "read_pick", { read: a.id, account })).pick.is, "looking");
  const page = await until(async () => { const p = await w.page(a.id); return p.pick?.is !== "looking" && p; }, 20000);
  return { a, page };
}
const nothing = async (w, a, page, account) => {
  assert.equal(page.seen, null);
  assert.deepEqual([(await w.allow(w.signs({ ...page, pick: { account } }, a.id))).why, w.one(a.id).state], ["changed", "pending"]);
};
const picks = async (w, a, account, found) => w.m.ask(w.p.line, "read_pick", { read: a.id, account, found });

test("a Slack name that two conversations have, and one that none has", opts, async (t) => {
  const w = await pressing(); t.after(w.end);
  claude(w, { slack: { channels: [{ id: "C0AAAA1111", name: "team" }, { id: "C0BBBB2222", name: "team" }, { id: "C0CCCC3333", name: "team-blog" }], said: { C0BBBB2222: [["1766318400.000100", "Ship the shop"]] } } });
  const read = ["slack", "messages"];
  const { a, page } = await looked(w, SLACK, { read, what: "#team", limit: "3" });
  assert.deepEqual([page.pick.is, page.pick.found], ["several", [{ found: page.pick.found[0].found, name: "#team", more: "…1111" }, { found: page.pick.found[1].found, name: "#team", more: "…2222" }]]);
  await nothing(w, a, page, SLACK);
  assert.equal(called(w.h).filter((x) => x.tool === "slack_read_channel").length, 0, "a look reads no message");

  const before = called(w.h).length, one = await picks(w, a, SLACK, page.pick.found[1].found);
  assert.deepEqual([one.pick.is, one.pick.name, one.asks.in, called(w.h).length], ["one", "#team", "#team", before]);
  const s = w.signs(one, a.id);
  assert.equal((await w.allow(s)).is, "in");
  await until(() => a.said(), 20000);
  assert.deepEqual([a.said().status, a.said().resource, a.said().items.map((x) => x.excerpt)], ["ok", "#team", ["Ship the shop"]]);
  assert.match(a.said().items[0].url, /acme\.slack\.com\/archives\/C0BBBB2222\//);
  assert.equal((await w.allow(s)).is, "in");
  assert.deepEqual(called(w.h).filter((x) => x.tool === "slack_read_channel").map((x) => x.input.channel_id), ["C0BBBB2222"]);

  const none = await looked(w, SLACK, { read, what: "#nowhere" });
  assert.deepEqual([none.page.pick.is, none.page.pick.found], ["none", null]);
  assert.match(none.page.pick.said, /Acme Slack has no conversation "#nowhere"/);
  await nothing(w, none.a, none.page, SLACK);
  assert.equal(called(w.h).filter((x) => x.tool === "slack_read_channel").length, 1);
});

test("a calendar name that two calendars have, and one that none has", opts, async (t) => {
  const w = await pressing(); t.after(w.end);
  const A = "team-aa7c1d@example.com", B = "team-bb90be@example.com";
  claude(w, { calendar: { calendars: [{ id: A, name: "Team" }, { id: B, name: "Team" }], events: { [B]: [{ id: "made1", title: "Shop review", start: "2026-12-21T10:00:00Z", end: "2026-12-21T11:00:00Z" }] } } });
  const read = ["google-calendar", "changes"], more = ["--from", "2026-12-21", "--to", "2026-12-22"];
  const reads = () => called(w.h).filter((x) => x.tool === "list_events" && x.input.calendarId);

  const none = await looked(w, CALENDAR, { read, more, what: "Elsewhere" });
  assert.deepEqual([none.page.pick.is, none.page.pick.found], ["none", null]);
  await nothing(w, none.a, none.page, CALENDAR);

  const { a, page } = await looked(w, CALENDAR, { read, more, what: "Team" });
  assert.deepEqual([page.pick.is, page.pick.found.map((x) => [x.name, x.more])], ["several", [["Team", "…7c1d"], ["Team", "…90be"]]]);
  assert.ok(!JSON.stringify(page).includes("@"), "no id is sent");
  await nothing(w, a, page, CALENDAR);
  assert.deepEqual(reads(), [], "a look reads no event");

  const one = await picks(w, a, CALENDAR, page.pick.found[1].found);
  assert.equal(one.pick.is, "one");
  assert.equal((await w.allow(w.signs(one, a.id))).is, "in");
  await until(() => a.said(), 20000);
  assert.deepEqual([a.said().status, a.said().items.map((x) => x.title)], ["ok", ["Shop review"]]);
  assert.deepEqual(reads().map((x) => x.input.calendarId), [B]);
});

test("the account's own main calendar is said as that and never by its address, also before an account is picked; another person's keeps its address", opts, async (t) => {
  const w = await pressing();
  t.after(() => w.end());
  const ME = "ann@example.com", BEN = "ben@example.com", MAIN = "the main calendar";
  claude(w, { calendar: { calendars: [{ id: ME, name: ME }, { id: BEN, name: BEN }], events: {} } });
  const read = ["google-calendar", "changes"], more = ["--from", "2026-12-21", "--to", "2026-12-22"];
  const row = async (id) => (await w.m.ask(w.p.line, "needs", {})).reads.find((r) => r.read === id);
  for (const what of [ME, "primary"]) {
    const a = await w.asks({ read, more, what }), page = await until(async () => { const p = await w.page(a.id); return p.state === "waits" && p; }, 15000);
    assert.deepEqual([page.pick, page.asks.in], [null, MAIN], what);
    await w.m.ask(w.p.line, "read_pick", { read: a.id, account: CALENDAR });
    const p = await until(async () => { const x = await w.page(a.id); return x.pick?.is === "one" && x; }, 20000);
    assert.deepEqual([p.pick.name, p.asks.in, p.words], [MAIN, MAIN, "up to 5 event changes in the main calendar from 21 Dec 2026 to 22 Dec 2026"], what);
    assert.match((await row(a.id)).words, /in the main calendar from/);
    assert.doesNotMatch(JSON.stringify([p, await row(a.id)]), /ann@/);
    // What's signed is still over the calendar itself.
    change(w.h, a.id, (r) => ({ resource: { ...r.resource, id: BEN } }));
    assert.notEqual((await w.page(a.id)).seen, p.seen, what);
  }
  const a = await w.asks({ read, more, what: BEN });
  await until(async () => (await w.page(a.id)).state === "waits", 15000);
  await w.m.ask(w.p.line, "read_pick", { read: a.id, account: CALENDAR });
  const p = await until(async () => { const x = await w.page(a.id); return x.pick?.is === "one" && x; }, 20000);
  assert.deepEqual([p.pick.name, p.asks.in, (await row(a.id)).words.includes(BEN)], [BEN, BEN, true]);
});
