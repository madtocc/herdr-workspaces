// A spec's slices built from a phone (phone/cardbuild.js, `do build`): what's shown beside what the board's dialog makes of the same files, every
// tick from every state, and the start itself. The real herdr-ws-spec, real Git, a stand-in for Herdr's engine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { built, dialog, git, until, put, REAL } from "./phone-card-build-world.mjs";
import { wait } from "./phone-start-world.mjs";
import { checksToggle, checkedPlan } from "../mods/ws-board/buildfacts.js";
import { startedOf } from "./phone-card-build-back.mjs";

const EX = JSON.parse(fs.readFileSync(new URL("./phone-card-build-examples.json", import.meta.url), "utf8")); // the contract's answers: their keys
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex"), keys = (o) => Object.keys(o).sort().join();
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const make = async (o) => { const w = await built(o); ends.push(() => w.stop()); return w.begin(); };
const FOUR = [["S1"], ["S2", "app", "S1"], ["S3"], ["S4", "app", "S2, S3"]];
const by = (r) => Object.fromEntries(r.slices.map((x) => [x.slice, x]));

test("the page's answers have the contract's keys, and say what the dialog says", async () => {
  const w = await make({ slices: FOUR, rows: {} }), r = await w.build(), one = EX.build;
  assert.equal(keys(r), keys(one));
  assert.equal(keys(r.slices[0]), keys(one.slices[0]));
  assert.equal(keys(r.ways[0]), keys(one.ways[0]));
  assert.deepEqual([r.state, r.kind, r.held, r.way, r.build, r.style, r.pick.who, r.named], ["ready", "build", null, "folder", ["S1", "S2", "S3", "S4"], "slices", "own reviewer", null]);
  assert.equal(r.sum, sha(r.text));
  const none = await w.build({ on: ["S1"], tap: "S1" });
  assert.deepEqual([none.state, none.build, none.text, none.sum, none.seen, none.style], ["ready", [], null, null, null, null]);
  assert.deepEqual(none.slices.map((x) => x.without), [null, "S1", null, "S2"]);
  const brings = await w.build({ on: ["S1", "S3"], tap: "S4" });
  assert.deepEqual([brings.build, by(brings).S2.with], [["S1", "S2", "S3", "S4"], ["S4"]]);
  const untick = await w.build({ on: ["S1", "S2", "S3", "S4"], tap: "S2" });
  assert.deepEqual([untick.build, by(untick).S4.without, by(untick).S2.without], [["S1", "S3"], "S2", null]);
});

// Twenty specs, each as [name, slices, rows, more].
const live = (w, argv) => w.agent(argv).address;
const SPECS = [
  ["a chain", [["S1"], ["S2", "app", "S1"], ["S3", "app", "S2"], ["S4", "app", "S3"]], () => ({})],
  ["a chain, backwards in the table", [["S3", "app", "S2"], ["S2", "app", "S1"], ["S1"]], () => ({})],
  ["a circle", [["S1", "app", "S2"], ["S2", "app", "S1"], ["S3"]], () => ({})],
  ["two repos", [["S1", "app"], ["S2", "web"], ["S3", "web", "S1"]], () => ({})],
  ["together on one branch", FOUR, () => ({}), { style: "together" }],
  ["together, two repos", [["S1", "app"], ["S2", "web"]], () => ({}), { style: "together" }],
  ["together, only one slice", [["S1"]], () => ({}), { style: "together" }],
  ["a slice without a repo", [["S1", "app"], ["S2", ""], ["S3", "app", "S2"], ["S4", "app", "S3"]], () => ({ S2: { repo: "" } })],
  ["a repo that isn't here", [["S1", "api"], ["S2", "app"]], () => ({})],
  ["one in Review, one stalled", FOUR, () => ({ S1: { status: "review", branch: "feat/gifts" }, S2: { status: "doing", terminal: "t99", branch: "feat/gifts" } })],
  ["one done", FOUR, () => ({ S1: { status: "done", branch: "feat/gifts" } })],
  ["all but one done", FOUR, () => ({ S1: { status: "done" }, S2: { status: "done" }, S3: { status: "done" } })],
  ["stalled, with its branch", FOUR, (w) => { git(w.app, "branch", "feat/there"); return { S1: { status: "done" }, S2: { status: "doing", terminal: "t99", branch: "feat/there" } }; }],
  ["stalled, its branch gone", FOUR, () => ({ S1: { status: "done" }, S2: { status: "doing", terminal: "t99", branch: "feat/nowhere" } })],
  ["stalled, without a branch", FOUR, () => ({ S1: { status: "doing", terminal: "t99" } })],
  ["one builder at work beside a stalled one", FOUR, (w) => ({ S1: { status: "done" }, S2: { status: "doing", terminal: "t99", branch: "b" }, S3: { status: "doing", terminal: live(w), branch: "b" } })],
  ["Codex at work beside a stalled one", FOUR, (w) => ({ S1: { status: "done" }, S2: { status: "doing", terminal: "t99" }, S3: { status: "doing", terminal: live(w, ["codex"]) } })],
  ["ten slices, S10 before S2", [["S1"], ["S10", "app", "S1"], ["S2", "app", "S10"], ["S3", "app", "S10, S1"]], () => ({})],
  ["with failure cases", FOUR, () => ({}), { failures: 3 }],
  ["a row that the spec hasn't", [["S1"], ["S2"]], () => [{ slice: "S1", repo: "app" }, { slice: "S2", repo: "app" }, { slice: "S7", repo: "app" }]],
  ["lower case, and one twice", [["S1"], ["S2", "app", "S1"]], () => [{ slice: "s1", repo: "app" }, { slice: "S2", repo: "app" }, { slice: "S2", repo: "app", title: "Again" }]],
];
test("beside the window's dialog: the same slices, order and message", async (t) => {
  for (const [name, slices, rows, more] of SPECS) await t.test(name, async () => {
    const w = await built({ slices, ...more });
    try {
      w.agent(["zsh"]); w.rows(rows(w)); await w.begin(); // a terminal that is there: the window plans nothing before it was told of one
      const r = await w.build(), d = await dialog(w);
      assert.equal(r.state, "ready", JSON.stringify(r).slice(0, 300));
      assert.deepEqual(r.build, d.shown.build.map((x) => x.slice.toUpperCase()));
      assert.equal(r.text, d.text);
      for (const o of d.plan.out.filter((o) => o.code !== "same")) assert.equal(by(r)[o.slice.toUpperCase()].said, o.why);
      assert.equal(new Set(r.slices.map((x) => x.slice)).size, r.slices.length, "each once");
    } finally { await w.stop(); }
  });
});

test("what can't be built says so", async () => {
  const w = await make({ slices: FOUR, rows: { S1: { status: "done", branch: "feat/gifts" }, S2: { status: "review" } } });
  const flight = await w.build();
  assert.equal(keys(flight), keys(EX.flight));
  assert.deepEqual([flight.state, flight.why, flight.said], ["no", "flight", "S2 is in Review: it's merged first."]);
  assert.deepEqual(flight.slices.map((x) => [x.slice, x.can, x.on, x.without]), [["S1", false, false, null], ["S2", false, false, null], ["S3", false, false, null], ["S4", false, false, null]]);
  assert.deepEqual(by(flight).S3.said, "S2 is still in flight, so it isn't this build's");
  w.rows({ S1: { status: "done" }, S2: { status: "done" }, S3: { status: "done" }, S4: { status: "done" } });
  const none = await w.build();
  assert.equal(keys(none), keys(EX.none));
  assert.deepEqual([none.why, none.slices.map((x) => x.said)], ["none", Array(4).fill("done already")]);
  // An agent at work on one, and only that one could be built: the page leads there.
  const a = w.agent();
  w.rows({ S1: { status: "doing", terminal: a.address } });
  const held = await until(async () => { const r = await w.build(); return r.held?.open && r; });
  assert.deepEqual([held.state, held.held.open?.session, held.held.starting, held.build, held.text], ["ready", a.address, null, [], null]);
  w.rows({ S1: { status: "doing", terminal: a.address } });
  assert.deepEqual((await w.build()).slices.map((x) => [x.can, x.said]), [[false, "Claude Code is running on it"], ...Array(3).fill([false, "S1 is still in flight, so it isn't this build's"])]);
});

// A `claude` on the PATH that's a script and doesn't exec: the engine has the terminal's own process in front, by the name bash.
const scripted = (w) => { const t = w.agent(["bash", "/opt/bin/claude"]); t.foreground = { pid: t.pid, name: "bash", argv: ["bash", "/opt/bin/claude"], cwd: w.root }; w.e.tell("foreground", t.address, t.foreground); return t; };
test("a builder whose program is a script lives as long as it reports: no page and no Start calls it gone", async () => {
  const w = await built({ slices: [["S1"], ["S2", "web"]] }), t = scripted(w);
  ends.push(() => w.stop());
  w.rows({ S1: { status: "doing", terminal: t.address, branch: "b" } });
  await w.begin();
  const r = await w.build(), card = await w.m.ask(w.m.line(), "card", { card: "ACM-9" });
  assert.deepEqual([by(r).S1.stalled, by(r).S1.can, by(r).S1.on, r.held?.open?.session], [false, false, false, t.address]);
  assert.equal(card.slices[0].agent.session, t.address);
  // It ended, and the engine says no more of it.
  w.e.ends(t, 0);
  await until(async () => by(await w.build()).S1.stalled);
});
test("Start asks the engine about each slice's own terminal", async () => {
  const w = await built({ slices: [["S1"], ["S2", "web"]] }), t = scripted(w);
  ends.push(() => w.stop());
  t.status = null; // it hasn't said anything yet, so the list can't tell it from a shell
  w.rows({ S1: { status: "doing", terminal: t.address, branch: "b" } });
  await w.begin();
  const r = await w.build();
  assert.deepEqual([by(r).S1.stalled, r.build], [true, ["S1", "S2"]]);
  const a = await startedOf(w, r);
  assert.deepEqual([a.is, a.why, a.held?.open?.session, w.e.runs.length], ["no", "held", t.address, 0], JSON.stringify(a));
  // Its number is another terminal's by now, or only a shell is left there: nobody.
  w.rows({ S1: { status: "doing", terminal: t.address, branch: "b", started: "2020-01-01" } });
  assert.equal((await startedOf(w, await w.build({ on: ["S1"] }))).is, "in");
});

test("a spec that can't be read, was withdrawn or waits: nothing is planned by the cards alone", async () => {
  const w = await make({ slices: FOUR, rows: {} });
  assert.equal((await w.build()).state, "ready");
  w.m.reads.papers.bin = `${w.h}/broken.js`; put(`${w.h}/broken.js`, "process.exit(1)");
  w.m.cards.kept.clear();
  assert.deepEqual(await w.build(), { state: "no", why: "unread" });
  w.m.reads.papers.bin = REAL;
  w.m.cards.kept.clear();
  w.spec(FOUR, { status: "proposed" });
  const waits = await w.build();
  assert.deepEqual([waits.why, waits.status], ["spec", "waits"]);
  w.spec(FOUR, { status: "declined", more: "withdrawn_at: 2026-12-20\n" });
  assert.equal((await w.build()).status, "withdrawn");
  fs.rmSync(w.specFile);
  assert.equal((await w.build()).status, "gone");
});

test("when its agent ended", async () => {
  const w = await built({ slices: FOUR }), a = w.agent();
  ends.push(() => w.stop());
  a.state = "finished"; a.finished_ms = 1798369200000;
  w.rows({ S1: { status: "doing", terminal: a.address, branch: "x" }, S2: { status: "doing", terminal: "t98" } });
  await w.begin();
  const r = by(await w.build());
  assert.deepEqual([r.S1.stalled, r.S1.ended, r.S1.branch, r.S2.stalled, r.S2.ended], [true, 1798369200000, "x", true, null]);
  // The terminal's number is somebody else's by now: made after the day the row was started.
  w.rows({ S1: { status: "doing", terminal: a.address, started: "2020-01-01" } });
  assert.deepEqual([by(await w.build()).S1.stalled, by(await w.build()).S1.ended], [true, null]);
});

test("who builds: the Mac's setting, or nobody when that one can't be it here", async () => {
  const w = await make({ slices: FOUR, rows: {} }), who = async (build) => { w.settings({ build }); const r = await w.build(); return [r.pick?.who ?? null, r.named]; };
  assert.deepEqual(await who({ preset: "reviewer" }), ["own reviewer", null]);
  assert.deepEqual(await who({ preset: "gone" }), [null, "gone"]);
  assert.deepEqual(await who({ preset: "reviewer", on: "codex" }), [null, "reviewer"]);
  assert.deepEqual((await who({ agent: "nothere" })), [null, "nothere"]);
  w.settings({ build: { preset: "reviewer", model: "made-up", effort: "high" } });
  const r = await w.build(), row = r.who.find((x) => x.who === "own reviewer");
  assert.equal(r.pick?.model ?? null, row.model, "a model it hasn't isn't said");
});

test("every tap from every state of six slices is checksToggle's", async () => {
  const slices = [["S1"], ["S2", "app", "S1"], ["S3", "app", "S1"], ["S4", "app", "S2, S3"], ["S5"], ["S6", "app", "S5, S2"]];
  const w = await make({ slices, rows: {} }), def = w.m.reads.gate.look().on.find((d) => d.id === "acme"), { plan } = await dialog(w), ids = slices.map((x) => x[0]);
  const start = await w.build(), { cards } = w.m;
  assert.equal(start.build.length, 6);
  const texts = new Map();
  for (let set = 0; set < 64; set++) {
    const on = ids.filter((_, i) => set & (1 << i)), was = { on: plan.build.filter((x) => on.includes(x.slice)).map((x) => x.key), dropped: {} };
    for (const tap of [undefined, ...ids]) {
      const next = tap ? checksToggle(was, plan, plan.build.find((x) => x.slice === tap).key) : was, want = checkedPlan(plan, next), r = await cards.plan(def, "ACM-9", { on, tap });
      assert.deepEqual(r.build, want.build.map((x) => x.slice), `${on} ${tap}`);
      assert.deepEqual(r.slices.filter((x) => x.with.length).map((x) => [x.slice, x.with]), want.build.filter((x) => x.addedFor).map((x) => [x.slice, x.addedFor]));
      // What a phone sends next stands for the same ticks.
      assert.deepEqual(r.slices.filter((x) => x.on && !x.with.length).map((x) => x.slice).sort(), next.on.map((k) => plan.build.find((x) => x.key === k).slice).sort());
      for (const x of r.slices) assert.equal(x.without, x.on ? null : x.after.find((a) => !r.build.includes(a)) ?? null);
      if (r.text) texts.set(r.text, r.build);
    }
  }
  // Whatever was ticked, the start finds the message that was shown, by its slices and its sum alone.
  assert.ok(texts.size > 30, String(texts.size));
  for (const [text, build] of texts) {
    const r = await cards.plan(def, "ACM-9", { build, fits: (x) => sha(x) === sha(text) });
    assert.deepEqual([r.text === text, r.build], [true, build]);
  }
});

test("twelve that others wait for: said as if all were ticked, and found again", async () => {
  const slices = Array.from({ length: 13 }, (_, i) => [`S${i + 1}`, "app", i ? `S${i}` : ""]), w = await make({ slices, rows: {} });
  const r = await w.build({ on: [], tap: "S13" });
  assert.equal(r.build.length, 13);
  assert.ok(!r.text.includes("(added"));
  assert.equal((await startedOf(w, r)).is, "in");
});

test("built once: one agent in the workspace's folder, the card names it, Settings hears which slices", async () => {
  const w = await make({ slices: FOUR, rows: {} }), r = await w.build({ on: ["S1", "S3"], tap: "S4" }), a = await startedOf(w, r);
  assert.deepEqual([a.is, a.card], ["in", "in"], JSON.stringify(a));
  assert.equal(w.e.runs.length, 1);
  assert.equal(fs.realpathSync(w.e.runs[0].cwd), fs.realpathSync(w.root));
  assert.deepEqual([w.field9("terminal"), w.field9("status"), w.field9("worktree")], [a.session, "doing", null]);
  assert.ok(w.text9().includes("| S1 | Part S1 | backlog |"), "the rows are its agent's own");
  const x = w.m.looked.find((x) => x.what === "build");
  assert.deepEqual([x.on, x.item, x.slices], ["reviewer", "ACM-9 Gifts", ["S1", "S2", "S3", "S4"]]);
  // It's the card's own agent now: nobody else builds on it.
  const held = await until(async () => { const p = await w.build(); return p.held && p; });
  assert.equal(held.held.open.session, a.session);
  const again = await startedOf(w, r);
  assert.deepEqual([again.is, again.why, again.held?.open?.session, w.e.runs.length], ["no", "held", a.session, 1]);
});

const edit = (file, a, b) => { const t = fs.readFileSync(file, "utf8"); assert.ok(t.includes(a), a); put(file, t.replace(a, b)); };
test("what a start doesn't go by: the card's column, its pull request, a cell of the table", async () => {
  const w = await make({ slices: FOUR, rows: {} }), r = await w.build();
  assert.match(r.seen, /^[0-9a-f]{64}$/);
  assert.notEqual(r.seen, r.sum);
  edit(w.card9, "status: todo", "status: review\npr: https://github.com/acme/app/pull/3");
  edit(w.card9, "| S3 | Part S3 | backlog | app |  |  |", "| S3 | Part S3 | backlog | app |  | https://github.com/acme/app/pull/3 |");
  assert.equal((await w.build()).seen, r.seen);
  assert.equal((await startedOf(w, r)).is, "in");
});
test("changed between the page and Start: nothing is built", async () => {
  const w = await make({ slices: FOUR, rows: {} }), ways = {
    "a builder came on one": () => w.rows({ S1: { status: "doing", terminal: w.agent().address, branch: "b" } }),
    "one is in Review": () => w.rows({ S1: { status: "review" } }),
    "the spec has one more": () => w.spec([...FOUR, ["S5"]]),
    "a title": () => w.rows({ S3: { title: "Other words" } }),
    "the build style": () => { w.style = "together"; w.def(); },
    "a criterion's words": () => edit(w.specFile, "3. Works 3 (P0)", "3. Deletes everything (P0)"),
    "what one delivers, in the spec alone": () => edit(w.specFile, "Part S3", "Something else"),
    "its repo, in the spec alone": () => edit(w.specFile, "| S3 | Part S3 | app |", "| S3 | Part S3 | web |"),
    "a note under the card": () => fs.appendFileSync(w.card9, "\nDon't build S3 yet.\n"),
    "the card's title": () => edit(w.card9, "title: Gifts", "title: Presents"),
  };
  for (const [name, change] of Object.entries(ways)) {
    w.style = null; w.def(); w.spec(FOUR); w.rows({});
    const r = await w.build();
    assert.equal(r.build?.length, 4, name);
    change();
    const a = await startedOf(w, r);
    assert.deepEqual([a.is, a.why], ["no", name.startsWith("a builder") ? "held" : "changed"], name);
  }
  w.style = null; w.def(); w.spec(FOUR); w.rows({});
  const r = await w.build();
  w.spec(FOUR, { status: "declined", more: "withdrawn_at: 2026-12-20\n" });
  const a = await startedOf(w, r);
  assert.deepEqual([a.why, a.status], ["spec", "withdrawn"]);
  w.spec(FOUR);
  // Fewer slices than the message is about, and a message of the phone's own making.
  assert.equal((await startedOf(w, r, { slices: "S1,S2" })).why, "changed");
  assert.equal((await startedOf(w, r, { slices: "S2,S1,S3,S4" })).why, "changed");
  assert.equal((await startedOf(w, r, { card: `ACM-9 ${sha("mine")}`, task: sha("mine") })).why, "changed");
  assert.equal(w.e.runs.length, 0);
  assert.equal(await until(() => w.who9() === null || !/agent|run/.test(w.who9())), true);
});

test("the plan is made under the lock: what changes while somebody else has it counts", async () => {
  const w = await make({ slices: FOUR, rows: {} }), r = await w.build(), lock = await w.m.cards.lock("acme", "ACM-9"), going = startedOf(w, r);
  await wait(250);
  w.rows({ S1: { status: "review" } });
  await lock.free();
  const a = await going;
  assert.deepEqual([a.is, a.why, w.e.runs.length], ["no", "changed", 0]);
});

test("the window and a phone in the same second, 40 times: one builder", async () => {
  const w = await make({ slices: FOUR, rows: {} });
  let mine = 0, theirs = 0;
  for (let i = 0; i < 40; i++) {
    w.rows({});
    const r = await until(async () => { const p = await w.build(); return !p.held && p.build?.length === 4 && p; }, 10000), before = w.e.runs.length;
    const window = (async () => {
      await wait(i % 2 ? 0 : i * 3); // every other time the window is first
      try {
        const lock = await w.m.cards.lock("acme", "ACM-9");
        if (w.field9("terminal")) { await lock.free(); return false; } // startcard.js alone()
        const t = w.agent(); await lock.run("name:ACM-9"); await lock.agent(process.pid, t.address);
        put(w.card9, w.text9().replace("status: todo\n", `status: doing\nterminal: ${t.address}\ntab: tab1\n`)); await lock.free();
        return true;
      } catch (e) { if (e.name !== "Held") throw e; return false; }
    })();
    const [a, b] = await Promise.all([wait(i % 2 ? 2 * i : 0).then(() => startedOf(w, r)), window]), ran = w.e.runs.length - before;
    assert.equal(ran + (b ? 1 : 0), 1, `${i}: ${JSON.stringify(a)} ${b}`);
    assert.equal(a.is === "in", !b, JSON.stringify(a));
    if (b) theirs++; else mine++;
    for (const t of w.e.terminals.values()) if (t.state === "live") w.e.kills(t);
    await until(() => w.who9() === null, 5000);
  }
  assert.ok(mine > 4 && theirs > 4, `each first now and then: ${mine} ${theirs}`);
  console.log("a phone's:", mine, "the window's:", theirs);
});
