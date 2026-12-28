// Putting things away from a phone, and what the Mac put away: the phone's Needs you, its Hidden, `boards` and the calls,
// against the very rows the Mac's Needs you has.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { demo, fill, phone, macRows, macView, macPut, logLines, put, card, STEPS, runner, spec, until, wait, I, P } from "./phone-away-world.mjs";
import { keyOf, wasOf } from "../mods/ws-switcher/phone/away.js";
import { PutAway } from "../mods/ws-switcher/putawaywatch.js";

const posix = { skip: process.platform === "win32" };
// The rows of a phone's `needs` that can be put away.
const rows = (n) => [...n.waits, ...n.rest.runs, ...n.rest.allow, ...n.rest.prs];
const things = (sections) => ["specs", "review", "allow", "prs"].flatMap((section) => sections[section].map((item) => ({ section, item, thing: P.thingOf(section, item) })));
const waits = (n) => n.waits.map((w) => w.id).sort();
const open = async (d, opts) => { const p = await phone(d, opts); await p.ready(); return p; };
const setup = async (t, opts) => { const d = demo(); fill(d); const p = await open(d, opts); t.after(p.close); return { d, p }; };

describe("one sign for both sides", posix, () => {
  test("what the Mac puts away leaves the phone, for every kind, and is listed under Hidden", async (t) => {
    const { d, p } = await setup(t);
    const mac = macRows(d), all = things(mac);
    assert.deepEqual(all.map((x) => x.thing.section), ["specs", "specs", "specs", "specs", "specs", "review", "review", "review", "allow", "allow", "prs"]);
    const before = await p.needs();
    // Each row the phone has says the same of itself as the Mac's: its key and how it is now.
    for (const row of rows(before)) {
      const x = all.find((y) => keyOf(y.thing.key) === row.key && y.thing.ws === row.ws);
      assert.ok(x, `the Mac has no row for ${JSON.stringify(row)}`);
      assert.equal(row.was, wasOf(x.thing.sign), row.key);
      assert.deepEqual(row.how, ["later", "archive"]);
    }
    assert.equal(rows(before).length, 6);
    macPut(d, all.flatMap((x) => P.putLines(x.section, x.item, "later")));
    const n = await p.needs();
    assert.deepEqual([n.waits, n.rest.allow, n.rest.prs, n.rest.try], [[], [], [], { n: 0, ws: {} }]);
    assert.deepEqual([n.away.n, n.away.some, n.away.ws], [11, true, {}]);
    const h = await p.ask("needs_hidden");
    assert.equal(h.n, 11);
    const by = Object.fromEntries(h.things.map((x) => [`${x.ws} ${x.title}`, x]));
    const kinds = h.things.map((x) => x.kind).sort();
    assert.deepEqual(kinds, ["allow", "allow", "card", "card", "card", "checks", "decision", "decision", "pr", "questions", "spec"]);
    assert.deepEqual([by["acme Bills by month"].count, by["acme Bills by month"].open], [2, { of: "spec", item: "acme/bills" }]);
    assert.deepEqual([by["acme Pay twice"].kind, by["acme Pay twice"].count], ["checks", 1]);
    assert.deepEqual([by["acme Cash is counted twice"].kind, by["acme Cash is counted twice"].open], ["decision", { of: "decision", item: "acme/ADR-0002" }]);
    assert.deepEqual([by["acme Send a receipt"].count, by["acme Send a receipt"].open], [2, { of: "card", card: "ACM-1" }]);
    assert.deepEqual(by["acme PR #41 Send a receipt"].open, { of: "pr", url: "https://github.com/acme/app/pull/41", number: 41 });
    assert.deepEqual([by["acme nightly's check"].kind, by["acme nightly's check"].open, by["acme nightly's check"].how], ["allow", null, "later"]);
    assert.ok(h.things.every((x) => typeof x.at === "number" && /^[0-9a-f]{16}$/.test(x.key)));
    assert.ok(!JSON.stringify(h).includes(d.h), "no path goes to a phone");
  });

  test("what a phone puts away, one thing each, leaves the Mac's Needs you, by the Mac's own rows", async (t) => {
    const { d, p } = await setup(t);
    for (const x of things(macRows(d))) {
      const answer = await p.ask("needs_put", { ws: x.thing.ws, key: keyOf(x.thing.key), was: wasOf(x.thing.sign), how: "later" });
      assert.deepEqual(answer, { is: "in" }, `${x.section} ${x.thing.key}`);
    }
    const v = macView(d);
    assert.deepEqual([v.total, v.over, v.hidden.count], [0, [], 11]);
    const n = await p.needs();
    assert.deepEqual([n.away.n, rows(n), n.rest.try.n], [11, [], 0]);
    assert.equal(p.did.length, 11);
  });

  test("an archived workspace hides the specs, decisions and cards, also later ones; its checks and pull request show", async (t) => {
    const { d, p } = await setup(t);
    const before = await p.needs();
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", all: true, how: "archive", was: "" }), { is: "in" });
    put(`${d.ws("acme")}/specs/new/spec.md`, spec("A newer one", "proposed"));
    const n = await until(async () => { const r = await p.needs(); return r.away.n === 7 && r; });
    assert.deepEqual([waits(n), n.rest.allow.length, n.rest.prs.length, n.rest.try.ws], [[], 2, 1, { blog: 1, globex: 1 }]);
    assert.ok(before.away.ws.acme.n > 0 && !n.away.ws.acme);
    const h = await p.ask("needs_hidden");
    assert.deepEqual([h.things, h.workspaces.map((w) => [w.ws, w.count])], [[], [["acme", 7]]]);
    assert.deepEqual(h.workspaces[0].things.map((x) => x.how ?? x.at), h.workspaces[0].things.map(() => undefined));
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", all: true, how: "archive", was: "" }), { is: "gone" });
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", all: true }), { is: "in" });
    assert.equal((await p.needs()).away.n, 0);
    assert.equal(macView(d).hidden.count, 0);
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", all: true }), { is: "gone" });
  });

  test("Not now on a whole workspace takes what waits, and says changed when it isn't that any more", async (t) => {
    const { d, p } = await setup(t);
    const was = (await p.needs()).away.ws.acme;
    assert.equal(was.n, 6);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", all: true, how: "later", was: "0000000000000000" }), { is: "changed" });
    assert.equal(logLines(d).length, 0);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", all: true, how: "later", was: was.was }), { is: "in" });
    const n = await p.needs();
    assert.deepEqual([n.away.ws.acme, n.rest.allow.length, n.rest.prs.length, n.rest.try.ws.acme], [undefined, 2, 1, undefined]);
    put(`${d.ws("acme")}/specs/new/spec.md`, spec("A newer one", "proposed"));
    await until(async () => (await p.needs()).waits.length === 1);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", all: true, how: "later", was: "x" }), { is: "changed" });
  });
});

describe("Not now ends when the thing changed", posix, () => {
  test("a new question, a new step, another check and another need show again, and the line that says so is written once", async (t) => {
    const { d, p } = await setup(t);
    const all = things(macRows(d));
    macPut(d, all.flatMap((x) => P.putLines(x.section, x.item, x.item.key?.startsWith("card:blog") ? "archive" : "later")));
    assert.equal((await p.needs()).away.n, 11);
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "shaping", { open: [1, 2, 3] }));
    put(`${d.ws("acme")}/tasks/ACM-1.md`, card({ id: "ACM-1", title: "Send a receipt", status: "review" }, [...STEPS, "- [ ] Refund it"]));
    put(`${d.ws("blog")}/tasks/BLG-1.md`, card({ id: "BLG-1", title: "Draft the post", status: "review" }, ["- [ ] Read it", "- [ ] Share it"]));
    runner(d.h, { check: "test -f other", label: "Conflicts" });
    const n = await until(async () => { const r = await p.needs(); return r.waits.length === 1 && r.rest.allow.length === 1 && r.rest.prs.length === 1 && r.rest.try.ws.acme === 1 && r; });
    assert.deepEqual([waits(n), n.rest.allow[0].title], [["acme/bills"], "Allow nightly's check?"]);
    assert.equal(n.rest.try.ws.blog, undefined, "archived stays");
    await wait(1200);
    const over = logLines(d).filter((l) => l.act === "over");
    assert.deepEqual(over.map((l) => l.key).sort(), ["allow:nightly:check", "card:acme/ACM-1", `pr:${d.ws("acme")}/tasks/ACM-1.md#41`, "spec:acme/bills"]);
    assert.ok(over.every((l) => l.why === "changed"));
    // Back as it was, it stays shown: the Not now is used up.
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "shaping", { open: [1, 2] }));
    await wait(800);
    assert.deepEqual(waits(await p.needs()), ["acme/bills"]);
    assert.equal(macView(d).hidden.count, 7);
  });

  test("a tick, an edit elsewhere and fewer questions don't bring anything back", async (t) => {
    const { d, p } = await setup(t);
    macPut(d, things(macRows(d)).flatMap((x) => P.putLines(x.section, x.item, "later")));
    put(`${d.ws("acme")}/tasks/ACM-1.md`, card({ id: "ACM-1", title: "Send a receipt today", status: "review" }, ["- [x] Open the page", "- [x] Pay once", "- [ ] Turn it over"]));
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "shaping", { open: [2] }));
    await wait(800);
    const n = await p.needs();
    assert.deepEqual([rows(n), n.away.n, logLines(d).filter((l) => l.act === "over")], [[], 11, []]);
  });
});

describe("what a phone is told when it can't be done", posix, () => {
  test("changed, gone, a file that can't be read, one that can't be written and a workspace that's off", async (t) => {
    const { d, p } = await setup(t);
    const [row] = (await p.needs()).waits, ask = { ws: row.ws, key: row.key, was: row.was, how: "later" };
    assert.deepEqual(await p.ask("needs_put", { ...ask, was: "0000000000000000" }), { is: "changed" });
    assert.deepEqual(await p.ask("needs_put", { ...ask, how: "archive", was: "0000000000000000" }), { is: "in" }, "Archive doesn't look at it");
    assert.deepEqual(await p.ask("needs_put", ask), { is: "gone" }, "hidden already");
    assert.deepEqual(await p.ask("needs_put", { ...ask, key: "0000000000000000" }), { is: "gone" });
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", key: row.key }), { is: "in" });
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", key: row.key }), { is: "gone" });
    const log = `${d.h}/${P.LOG_FILE}`, kept = fs.readFileSync(log, "utf8");
    fs.writeFileSync(log, "garbage\n");
    const n = await p.needs();
    assert.deepEqual([n.away.broken, n.waits.length, n.away.n], [true, 3, 0]);
    assert.equal((await p.ask("needs_hidden")).broken, true);
    assert.deepEqual(await p.ask("needs_put", ask), { is: "no", why: "broken" });
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", key: row.key }), { is: "no", why: "broken" });
    assert.equal(fs.readFileSync(log, "utf8"), "garbage\n", "never written over");
    fs.rmSync(log);
    fs.mkdirSync(log);
    assert.deepEqual(await p.ask("needs_put", ask), { is: "no", why: "broken" });
    fs.rmdirSync(log);
    fs.writeFileSync(log, kept);
    fs.chmodSync(`${d.h}/.herdr`, 0o500);
    try {
      if (process.getuid?.() !== 0) assert.deepEqual(await p.ask("needs_put", { ...ask, how: "later" }), { is: "no", why: "write" });
    } finally { fs.chmodSync(`${d.h}/.herdr`, 0o700); }
    put(`${d.h}/off.json`, ["acme"]);
    assert.deepEqual(await p.ask("needs_put", ask), { error: "not_there" });
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", all: true }), { error: "not_there" });
    assert.deepEqual(await p.ask("needs_put", { ...ask, ws: "nothing" }), { error: "not_there" });
  });

  test("a workspace that's off gives Hidden nothing: no name, no number", async (t) => {
    const { d, p } = await setup(t);
    macPut(d, [...P.workspaceLines(P.emptyState(), {}, "blog", "archive"), ...things(macRows(d)).flatMap((x) => (x.thing.ws === "globex" ? P.putLines(x.section, x.item, "later") : []))]);
    let h = await p.ask("needs_hidden");
    assert.deepEqual([h.n, h.things.map((x) => x.ws), h.workspaces.map((w) => w.ws)], [2, ["globex"], ["blog"]]);
    put(`${d.h}/off.json`, ["blog", "globex"]);
    h = await p.ask("needs_hidden");
    assert.deepEqual([h.n, h.things, h.workspaces], [0, [], []]);
    assert.doesNotMatch(JSON.stringify([h, await p.needs()]), /blog|globex|BLG|GLX|Draft the post|Count the stock/i);
  });

  test("an archived workspace with nothing waiting has its row, and counts nothing", async (t) => {
    const { d, p } = await setup(t);
    fs.rmSync(`${d.ws("blog")}/tasks/BLG-1.md`);
    macPut(d, P.workspaceLines(P.emptyState(), {}, "blog", "archive"));
    await wait(500);
    const n = await until(async () => { const r = await p.needs(); return r.away.some && r; });
    assert.equal(n.away.n, 0);
    assert.deepEqual((await p.ask("needs_hidden")).workspaces.map((w) => [w.ws, w.count, w.things]), [["blog", 0, []]]);
  });

  test("200 things at most in all, and n says how many there are", async (t) => {
    const { d, p } = await setup(t);
    for (let i = 0; i < 230; i++) put(`${d.ws("acme")}/tasks/ACM-${i + 100}.md`, card({ id: `ACM-${i + 100}`, title: `Card ${i}`, status: "review" }, ["- [ ] x"]));
    macPut(d, [...P.workspaceLines(P.emptyState(), {}, "blog", "archive"), ...macRows(d, ["acme"]).review.flatMap((item) => P.putLines("review", item, "later"))]);
    const h = await until(async () => { const r = await p.ask("needs_hidden"); return r.n >= 232 && r; }, 15000);
    assert.equal(h.things.length + h.workspaces.reduce((a, w) => a + w.things.length, 0), 200);
  });
});

describe("cards in the finish column", posix, () => {
  test("asked with away, a hidden card says so and is whole; without it, it has no steps; n changes and whoever follows hears", async (t) => {
    const { d, p } = await setup(t);
    const follow = p.m.line();
    await p.m.ask(follow, "boards", { follow: true });
    await p.m.ask(follow, "watch", { also: ["boards"] });
    const plain = await p.ask("boards"), away = await p.ask("boards", { away: true });
    assert.equal(plain.n, away.n);
    const row = away.cards.find((c) => c.card === "ACM-1");
    assert.deepEqual([row.how, row.away, row.try], [["later", "archive"], false, { all: 3, open: 2, failed: 1 }]);
    assert.ok(!("key" in plain.cards.find((c) => c.card === "ACM-1")));
    const before = follow.said.filter((o) => o.what === "boards").length;
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    await until(() => follow.said.filter((o) => o.what === "boards").length > before);
    const later = await p.ask("boards", { away: true }), today = await p.ask("boards");
    assert.notEqual(later.n, away.n);
    const hidden = later.cards.find((c) => c.card === "ACM-1");
    assert.deepEqual([hidden.away, hidden.try, hidden.key], [true, row.try, row.key]);
    assert.deepEqual([today.cards.find((c) => c.card === "ACM-1").try, today.cards.length], [null, plain.cards.length]);
    assert.doesNotMatch(JSON.stringify(today), /"away"|"how"|"was"/);
    const one = await p.ask("card", { card: "ACM-1" }), board = await p.ask("board");
    assert.equal(one.try.all, 3, "card says nothing of it");
    assert.doesNotMatch(JSON.stringify([one, board]), /"away"|"how"/);
    assert.deepEqual(await p.ask("needs_back", { ws: "acme", key: row.key }), { is: "in" });
    assert.equal((await p.ask("boards", { away: true })).cards.find((c) => c.card === "ACM-1").away, false);
  });
});

describe("together with the Mac", posix, () => {
  test("a phone and the Mac at once, both are hidden; of one thing the later line counts", async (t) => {
    const { d, p } = await setup(t);
    const [a, b] = things(macRows(d)).filter((x) => x.section === "specs" && x.thing.ws === "acme").slice(2);
    const lines = Array.from({ length: 30 }, (_, i) => P.putLines("specs", a.item, "later", Date.now() + i)).flat();
    const [first, second] = await Promise.all([p.ask("needs_put", { ws: "acme", key: keyOf(b.thing.key), was: wasOf(b.thing.sign), how: "archive" }), (async () => { macPut(d, lines); return 1; })()]);
    assert.deepEqual([first, second], [{ is: "in" }, 1]);
    assert.equal(macView(d).hidden.count, 2);
    assert.equal((await p.needs()).away.n, 2);
    macPut(d, P.backLines({ ws: "acme", key: b.thing.key }));
    assert.equal((await p.needs()).away.n, 1, "the later one counts");
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: keyOf(b.thing.key), was: wasOf(b.thing.sign), how: "later" }), { is: "in" });
    assert.equal(macView(d).hidden.count, 2);
  });
});

describe("when a read is late, short or broken", posix, () => {
  test("a log that couldn't be read for a moment is read again, though nobody wrote it since", async (t) => {
    const { d, p } = await setup(t);
    const log = `${d.h}/${P.LOG_FILE}`, mine = (n) => [n.away.broken ?? false, n.away.n, n.waits.length];
    macPut(d, things(macRows(d)).flatMap((x) => P.putLines(x.section, x.item, "later")));
    assert.deepEqual(mine(await p.needs()), [false, 11, 0]);
    // A new line, and the read of it fails: too many open files, no permission for a moment.
    const read = fs.readFileSync;
    t.after(() => { fs.readFileSync = read; });
    let failed = 0;
    fs.readFileSync = (f, ...more) => { if (f !== log) return read(f, ...more); failed++; throw Object.assign(new Error("EMFILE"), { code: "EMFILE" }); };
    macPut(d, [JSON.stringify({ act: "forget", ws: "nothing", at: Date.now() })]);
    assert.deepEqual(mine(await p.needs()), [true, 0, 3]);
    assert.ok(failed > 0);
    fs.readFileSync = read;
    assert.deepEqual(mine(await p.needs()), [false, 11, 0]);
  });

  test("a log that only lost its permission is seen as one that can't be read, and is read again with it", { skip: process.getuid?.() === 0 }, async (t) => {
    const { d, p } = await setup(t);
    const log = `${d.h}/${P.LOG_FILE}`, mine = (n) => [n.away.broken ?? false, n.away.n, n.waits.length];
    macPut(d, things(macRows(d)).flatMap((x) => P.putLines(x.section, x.item, "later")));
    assert.deepEqual(mine(await p.needs()), [false, 11, 0]);
    // Neither its text nor its time changes.
    fs.chmodSync(log, 0o000);
    assert.deepEqual(mine(await p.needs()), [true, 0, 3]);
    fs.chmodSync(log, 0o600);
    assert.deepEqual(mine(await p.needs()), [false, 11, 0]);
  });

  test("an older read of a spec doesn't use up a Not now pressed on the Mac since", async (t) => {
    const { d, p } = await setup(t);
    const real = p.m.reads.papers.read.bind(p.m.reads.papers);
    let late = true;
    p.m.reads.papers.read = (ws) => (late ? Promise.resolve() : real(ws)); // the worker's reading is late
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "proposed"));
    const bills = macRows(d).specs.find((x) => x.key === "spec:acme/bills");
    await wait(20);
    macPut(d, P.putLines("specs", bills, "later"));
    await wait(1200);
    assert.deepEqual(logLines(d).filter((l) => l.act === "over"), []);
    late = false;
    p.m.reads.papers.read("acme").catch(() => {});
    await until(async () => !(await p.needs()).waits.some((w) => w.id === "acme/bills"), 15000);
    await wait(500);
    assert.deepEqual(logLines(d).filter((l) => l.act === "over"), []);
    assert.ok(macView(d).hidden.things.some((x) => x.key === "spec:acme/bills"));
  });

  test("a newer read is asked for once: while herdr-ws-spec fails it isn't started over and over", async (t) => {
    const { d, p } = await setup(t);
    const bills = macRows(d).specs.find((x) => x.key === "spec:acme/bills"), starts = `${d.h}/starts`;
    put(`${d.h}/fails.mjs`, `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(starts)}, "x");\nprocess.exit(1);\n`);
    // What the test's own herdr-ws-spec touched is read before the command starts to fail.
    await wait(2500);
    await until(() => !p.m.reads.papers.busy.size);
    p.m.reads.papers.bin = `${d.h}/fails.mjs`;
    const count = () => (fs.existsSync(starts) ? fs.readFileSync(starts, "utf8").length : 0);
    // Put away as something else than the worker has read, so only a newer read can say whether it changed.
    macPut(d, P.putLines("specs", { ...bills, reason: "hand_checks", count: 5 }, "later"));
    await wait(3000);
    // One for the Not now; a file seen to have changed may add one. Asked at every look it would be a dozen.
    assert.ok(count() >= 1 && count() <= 2, `${count()} starts`);
  });

  test("any change to what's under Hidden changes away.sum, and whoever follows hears", async (t) => {
    const { d, p } = await setup(t);
    const follow = p.m.line();
    await p.m.ask(follow, "watch", {});
    fs.rmSync(`${d.ws("blog")}/tasks/BLG-1.md`);
    fs.rmSync(`${d.ws("globex")}/tasks/GLX-1.md`);
    const sum = async () => (await p.needs()).away.sum, under = async () => { const { at, ...h } = await p.ask("needs_hidden"); return JSON.stringify(h); };
    const nudges = () => follow.said.filter((o) => o.event === "changed" && o.what === "needs").length;
    const changes = async (what, make) => {
      await wait(1500);
      const was = [await sum(), await under()], had = nudges();
      assert.match(was[0], /^[0-9a-f]{16}$/, what);
      make();
      await until(async () => (await under()) !== was[1], 15000);
      assert.notEqual(await sum(), was[0], what);
      await until(() => nudges() > had, 5000);
    };
    const receipt = () => macRows(d).review.find((x) => x.key === "card:acme/ACM-1");
    await changes("an empty workspace archived", () => macPut(d, P.workspaceLines(P.emptyState(), {}, "blog", "archive")));
    await changes("a second one", () => macPut(d, P.workspaceLines(P.emptyState(), {}, "globex", "archive")));
    await changes("one of two brought back", () => macPut(d, P.workspaceBackLines("blog")));
    await changes("a card put away", () => macPut(d, P.putLines("review", receipt(), "later")));
    await changes("archived instead of Not now", () => macPut(d, P.putLines("review", receipt(), "archive")));
    await changes("a step ticked on a hidden card", () => put(`${d.ws("acme")}/tasks/ACM-1.md`, card({ id: "ACM-1", title: "Send a receipt", status: "review" }, ["- [x] Open the page", "- [x] Pay once", "- [ ] Turn it over"])));
  });

  // What Herdr saved when it was last open, hours ago: the check had another text and the pull request another need. wrote: when
  // the lists in it were written; the file itself is saved anew, as Herdr does with any change.
  const kept = (d, wrote) => {
    const now = JSON.parse(fs.readFileSync(`${d.h}/.herdr/runner/state.json`, "utf8")), older = structuredClone(now);
    older.automations.acme[0].check = older.runs[0].cmd = "test -f before";
    Object.values(older.prs)[0].label = "Conflicts";
    put(`${d.h}/.config/herdr-app/shared.json`, { "workspaces.automation.runs": older.runs, "workspaces.automations": older.automations, "workspaces.prs": older.prs, ...(wrote && { "workspaces.automations.at": wrote, "workspaces.prs.at": wrote }), tick: Date.now() });
  };
  const HIDDEN = [["Allow tidy's script?"], 0, 2, []];
  // The check and the pull request put away for now, on the phone, and what it shows of them since.
  async function putBoth(p, d) {
    const before = await p.needs(), check = before.rest.allow.find((x) => /nightly/.test(x.title)), [pr] = before.rest.prs;
    await wait(20);
    for (const row of [check, pr]) assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    return async () => { const n = await p.needs(); return [n.rest.allow.map((x) => x.title), n.rest.prs.length, n.away.n, logLines(d).filter((l) => l.act === "over").map((l) => l.why)]; };
  }

  for (const [name, wrote] of [["written hours ago", Date.now() - 8 * 3600e3], ["that don't say when they were written", null]]) {
    test(`after a restart of the Mac, lists ${name} in a file saved anew neither show what was put away nor say it changed`, async (t) => {
      const { d, p } = await setup(t);
      kept(d, wrote);
      const mine = await putBoth(p, d);
      assert.deepEqual(await mine(), HIDDEN);
      // The runner's sign of life is hours old until it beats again, and Herdr opens first and saves its file.
      put(`${d.h}/.herdr/runner/switch`, "off\n");
      await wait(600);
      kept(d, wrote);
      await wait(1200);
      assert.deepEqual(await mine(), HIDDEN);
      assert.equal((await p.ask("needs_hidden")).n, 2);
      // The runner beats, with what was put away: still hidden. Then with a text and a need that did change.
      put(`${d.h}/.herdr/runner/switch`, "on\n");
      runner(d.h);
      await wait(1200);
      assert.deepEqual(await mine(), HIDDEN);
      runner(d.h, { check: "test -f after", label: "Changes requested" });
      await until(async () => (await mine())[1] === 1, 15000);
      const [allow, prs, n] = await mine();
      assert.deepEqual([allow.length, prs, n], [2, 1, 0]);
      await until(async () => (await mine())[3].join() === "changed,changed", 15000);
    });
  }

  test("a runner that doesn't say when it wrote keeps what was put away hidden until it does", async (t) => {
    const { d, p } = await setup(t), mine = await putBoth(p, d);
    runner(d.h, { check: "test -f after", label: "Changes requested", wrote: null });
    await wait(1200);
    assert.deepEqual(await mine(), HIDDEN);
    runner(d.h, { check: "test -f after", label: "Changes requested" });
    await until(async () => (await mine())[1] === 1 && (await mine())[3].length === 2, 15000);
  });

  // The list a phone's `was` was compared with is the one its Not now goes by, not the time of the press.
  test("a list written after the one a phone's Not now was compared with says it changed, also one written before the press", async (t) => {
    const { d, p } = await setup(t), drawn = Date.now() - 10000;
    runner(d.h, { wrote: drawn });
    const mine = await putBoth(p, d);
    assert.deepEqual(await mine(), HIDDEN);
    runner(d.h, { check: "test -f after", label: "Changes requested", wrote: drawn });
    await wait(1200);
    assert.deepEqual(await mine(), HIDDEN, "the same list, as old as the drawn one");
    runner(d.h, { check: "test -f after", label: "Changes requested", wrote: drawn + 1000 });
    await until(async () => (await mine())[1] === 1 && (await mine())[3].length === 2, 15000);
    const [allow, prs, n, why] = await mine();
    assert.deepEqual([allow.length, prs, n, why], [2, 1, 0, ["changed", "changed"]]);
  });

  test("the Mac's own watcher goes by when the lists were written, not by when it saw them", async () => {
    const d = demo(), lines = [], at = Date.now() - 1000, file = "/w/acme/tasks/ACM-1.md";
    const mark = (key, section, sign) => JSON.stringify({ act: "put", ws: "acme", key, section, how: "later", sign, at, ...(section === "prs" && { file }) });
    let log = [mark("allow:nightly:check", "allow", { t: P.hashOf("test -f now") }), mark(`pr:${file}#41`, "prs", { l: "Checks failing" })].join("\n");
    const shared = {};
    const w = new PutAway({ home: () => d.h, readTextFile: async () => log, exec: async (_c, args) => { lines.push(...args.slice(4)); return { code: 0, stdout: "" }; }, shared: (k) => shared[k], setShared: () => {}, specCli: () => "/nonexistent" });
    const look = async (when) => { await w.tick(when); return lines.splice(0).map((l) => JSON.parse(l)).map((l) => [l.key, l.why]); };
    const lists = (check, label, wrote) => Object.assign(shared, { "workspaces.automations": { acme: [{ name: "nightly", check, allowed: false }] }, "workspaces.prs": { [file]: { number: 41, label } }, "workspaces.automations.at": wrote, "workspaces.prs.at": wrote });
    // Kept from the last time Herdr was open, and ones that don't say: older than what the phone put away.
    lists("test -f before", "Conflicts", at - 3600e3);
    assert.deepEqual(await look(Date.now()), []);
    lists("test -f other", "Changes requested", undefined);
    assert.deepEqual(await look(Date.now() + 6000), []);
    // Written since: it says what changed, also when this one has only just started.
    lists("test -f after", "Changes requested", at + 500);
    assert.deepEqual(await look(Date.now() + 12000), [["allow:nightly:check", "changed"], [`pr:${file}#41`, "changed"]]);
    // Lines that say which list their row was drawn from: that one says nothing, a later one does, before the press too.
    log = log.split("\n").map((l) => JSON.stringify({ ...JSON.parse(l), list: at - 5000 })).join("\n");
    lists("test -f after", "Changes requested", at - 5000);
    assert.deepEqual(await look(Date.now() + 18000), []);
    lists("test -f after", "Changes requested", at - 1000);
    assert.deepEqual(await look(Date.now() + 24000), [["allow:nightly:check", "changed"], [`pr:${file}#41`, "changed"]]);
  });
});
