// Putting things away in Needs you: the rules (putawayfacts.js) and the log they're kept in, written for real
// into a folder of the test's own. The bell, the switcher's watcher and herdr-ws-inbox are in
// hide-needs-you-bell.test.mjs and hide-needs-you-inbox.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, chmodSync, statSync, readdirSync, renameSync, realpathSync, symlinkSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as P from "../mods/ws-switcher/putawayfacts.js";
import * as I from "../mods/ws-switcher/inboxfacts.js";
import { buildItems } from "../mods/ws-switcher/notif.js";
import { PutAway } from "../mods/ws-switcher/putawaywatch.js";

const DAY = 86400e3, T = new Date("2026-12-28T10:00:00").getTime();
const exec = (cmd, args) => new Promise((done) => execFile(cmd, args, { encoding: "utf8", maxBuffer: 16 * DAY }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, stdout, stderr })));
const readTextFile = async (f) => {
  try { if (statSync(f).size > 1024 * 1024) throw new Error("too long"); return readFileSync(f, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
};
const fresh = () => join(mkdtempSync(join(tmpdir(), "needs-")), ".herdr", "needs-you.jsonl");
const read = (file) => P.readState({ readTextFile, exec, file });
const write = (file, lines, state) => P.write({ exec, file }, lines, state);

const spec = (more = {}) => I.specItems("acme", { decisions: [] }, { specs: [{ id: "acme/gifts", title: "Gift subscriptions", status: "accepted", open: 0, criteria: { handChecks: 3 }, ...more }] })[0];
const decision = () => I.specItems("acme", { decisions: [{ id: "acme/ADR-1", title: "One ledger", status: "proposed" }] }, null)[0];
const cardText = (steps = "- [ ] Open the page\n- [ ] Pay once\n", status = "review") => `---\nid: ACM-1\ntitle: Send a receipt\nstatus: ${status}\n---\n\n## To try\n\n${steps}`;
const card = (steps, status) => I.reviewItem("acme", "ACM-1.md", "/w/acme/tasks/ACM-1.md", cardText(steps, status));
const bellRows = ({ check = "test -f x", label = "Checks failing" } = {}) => buildItems({
  defs: [{ id: "acme", name: "Acme" }], now: T,
  runs: [{ id: "r1", ws: "acme", name: "weekly", status: "waiting", at: T }],
  automations: { acme: [{ name: "weekly", check, allowed: false }] },
  prs: { "/w/acme/tasks/ACM-2.md": { ws: "acme", taskId: "ACM-2", number: 7, label } },
});
const sections = ({ specs = [spec(), decision()], review = [card()], bell = bellRows() } = {}) => ({ ...I.emptySections(), ...I.bellSections(bell), specs, review });
const put = (state, section, item, how = "later", at = T) => P.withLines(state, P.putLines(section, item, how, at));
const shownIn = (state, s = sections()) => { const v = P.view(s, state); return Object.fromEntries(Object.entries(v.shown).filter(([, l]) => l.length).map(([k, l]) => [k, l.length])); };

test("a spec, a decision, a card, a check and a pull request can each be put away; the count drops and Hidden has them", () => {
  const s = sections();
  let st = P.emptyState();
  assert.deepEqual(shownIn(st), { allow: 1, specs: 2, review: 1, prs: 1 });
  st = put(st, "specs", s.specs[0]);
  st = put(st, "specs", s.specs[1], "archive", T + 1);
  st = put(st, "review", s.review[0], "later", T + 2);
  st = put(st, "allow", s.allow[0], "later", T + 3);
  st = put(st, "prs", s.prs[0], "archive", T + 4);
  const v = P.view(s, st);
  assert.equal(v.total, 0);
  assert.equal(v.hidden.count, 5);
  assert.deepEqual(v.over, []);
  assert.deepEqual(v.hidden.things.map((x) => [x.section, x.how, x.ws]), [["prs", "archive", "acme"], ["allow", "later", "acme"], ["review", "later", "acme"], ["specs", "archive", "acme"], ["specs", "later", "acme"]]);
  assert.equal(v.hidden.things[2].title, "Send a receipt");
  assert.equal(v.hidden.things[2].at, T + 2);
  // Bring back puts it under its heading at once.
  st = P.withLines(st, P.backLines(v.hidden.things[2], T + 5));
  assert.deepEqual(shownIn(st, s), { review: 1 });
});

test("an agent's question and a run only have Not now, and aren't kept in the log", () => {
  assert.deepEqual(P.howFor("blocked"), ["later"]);
  assert.deepEqual(P.howFor("review"), ["later", "archive"]);
  assert.deepEqual(P.howFor("agents"), []);
  assert.deepEqual(P.putLines("blocked", { key: "agent:t1:x:blocked", workspace: "acme" }, "later"), []);
});

test("Not now on a workspace hides what waits now; what's new there shows, and its check and pull request stay", () => {
  const s = sections();
  let st = put(P.emptyState(), "review", s.review[0], "archive");
  st = P.withLines(st, P.workspaceLines(st, s, "acme", "later", T + 1));
  assert.deepEqual(shownIn(st, s), { allow: 1, prs: 1 });
  assert.equal(st.marks["acme\ncard:acme/ACM-1"].how, "archive", "what was archived stays archived");
  const later = spec({ id: "acme/coupons" });
  assert.deepEqual(P.view(sections({ specs: [later] }), st).shown.specs, [later]);
});

test("Archive on a workspace hides what comes later too, in one row, and Bring back returns all of it", () => {
  const s = sections();
  let st = put(P.emptyState(), "specs", s.specs[0]);
  st = P.withLines(st, P.workspaceLines(st, s, "acme", "archive", T + 1));
  const more = sections({ specs: [spec(), decision(), spec({ id: "acme/coupons" })] });
  let v = P.view(more, st);
  assert.deepEqual(shownIn(st, more), { allow: 1, prs: 1 });
  assert.equal(v.hidden.things.length, 0);
  assert.deepEqual(v.hidden.workspaces.map((w) => [w.ws, w.count, w.things.length]), [["acme", 4, 4]]);
  assert.equal(v.hidden.count, 4);
  // Another scope doesn't list it; one with nothing waiting there still does.
  assert.equal(P.view(I.emptySections(), st, { ids: ["blog"], all: false }).hidden.workspaces.length, 0);
  assert.equal(P.view(I.emptySections(), st, { ids: ["acme"], all: false }).hidden.workspaces[0].count, 0);
  st = P.withLines(st, P.workspaceBackLines("acme", T + 2));
  v = P.view(more, st);
  assert.deepEqual([v.total, v.hidden.count], [6, 0]);
});

test("a spec or decision comes back at another status, a new question or more checks by hand, not at fewer or an answer", () => {
  const hidden = (was, now) => shownIn(put(P.emptyState(), "specs", was), sections({ specs: [now], review: [], bell: [] })).specs !== 1;
  assert.ok(hidden(spec(), spec()));
  assert.ok(hidden(spec(), spec({ criteria: { handChecks: 1 } })), "fewer checks");
  assert.ok(!hidden(spec(), spec({ criteria: { handChecks: 4 } })), "more checks");
  const asking = spec({ status: "shaping", open: 2, questions: [1, 2] });
  assert.ok(hidden(asking, spec({ status: "shaping", open: 1, questions: [2] })), "one answered");
  assert.ok(!hidden(asking, spec({ status: "shaping", open: 2, questions: [2, 3] })), "a new one");
  assert.ok(!hidden(asking, spec({ status: "proposed" })), "another status");
  const kept = { ...decision(), reason: "keep_or_out" };
  assert.ok(!hidden(decision(), kept));
});

test("a card comes back at a new or failing To try step, not at a tick or another edit", () => {
  const steps = "- [ ] Open the page\n- [ ] Pay once\n";
  const hidden = (now, was = steps) => shownIn(put(P.emptyState(), "review", card(was)), sections({ specs: [], review: [now], bell: [] })).review !== 1;
  assert.ok(hidden(card()));
  assert.ok(hidden(card("- [x] Open the page\n- [ ] Pay once\n")), "a tick");
  assert.ok(hidden(card("- [ ] Pay once\n\nNotes of an agent.\n")), "a step gone, other words");
  assert.ok(!hidden(card(`${steps}- [ ] Pay twice\n`)), "a new step");
  assert.ok(!hidden(card(`${steps}- [ ] Pay once\n`)), "the same words again is a new step");
  const failed = "- [ ] Open the page\n  - Didn't work (2026-12-28): it stays empty\n  - Picture: ~/p.jpg\n- [ ] Pay once\n";
  assert.ok(!hidden(card(failed)), "marked as not working");
  assert.ok(hidden(card(failed), failed), "it already was");
  assert.ok(hidden(card("- [x] Open the page\n  - **Didn’t work** (2026-12-28)\n- [ ] Pay once\n")), "a ticked step didn't fail");
});

test("a check comes back with another text, a pull request with another need", () => {
  const s = sections();
  let st = put(put(P.emptyState(), "allow", s.allow[0]), "prs", s.prs[0]);
  const rows = (o) => P.bellShown(bellRows(o), st).map((x) => (x.allow ? "allow" : "pr"));
  assert.deepEqual(rows(), []);
  assert.deepEqual(rows({ check: "test -f y" }), ["allow"]);
  assert.deepEqual(rows({ label: "Conflicts" }), ["pr"]);
  st = put(st, "allow", s.allow[0], "archive", T + 1);
  st = put(st, "prs", s.prs[0], "archive", T + 1);
  assert.deepEqual(P.bellShown(bellRows({ check: "other", label: "Conflicts" }), st), [], "archived stays away through every change");
});

// The lists with the checks and pull requests say when they were written (listTimes). A Not now keeps that of the list
// its row was drawn from, so what's written after it counts, also before the press.
test("a Not now on a check or pull request goes by the list its row was drawn from: a later one is believed, that one and an older one aren't", () => {
  const s = sections(), other = sections({ bell: bellRows({ check: "test -f y", label: "Conflicts" }) });
  const putBoth = (listAt) => P.withLines(P.emptyState(), ["allow", "prs"].flatMap((x) => P.putLines(x, s[x][0], "later", T, listAt)));
  const shown = (st, wrote) => { const v = P.view(other, st, { listAt: { allow: wrote, prs: wrote } }); return [v.shown.allow.length, v.shown.prs.length, v.over.length]; };
  const drawn = T - 1000, st = putBoth({ allow: drawn, prs: drawn });
  for (const wrote of [drawn + 1, T - 500, T + 500]) assert.deepEqual(shown(st, wrote), [1, 1, 2], `written ${wrote - T}`);
  for (const wrote of [drawn, drawn - 1, null]) assert.deepEqual(shown(st, wrote), [0, 0, 0], `written ${wrote && wrote - T}`);
  // A line that doesn't say (an older version's, or a list whose age isn't known) goes by the time of the press.
  for (const none of [undefined, { allow: null, prs: null }]) {
    const old = putBoth(none);
    assert.deepEqual([T - 500, T, T + 500].map((w) => shown(old, w)[0]), [0, 1, 1], JSON.stringify(none));
  }
});

test("Archive stays through a restart, more than a week and every change", async () => {
  const file = fresh(), s = sections();
  assert.deepEqual(await write(file, P.putLines("specs", s.specs[0], "archive", T - 30 * DAY)), { ok: true, why: null });
  await write(file, P.putLines("review", s.review[0], "archive", T - 30 * DAY));
  const after = sections({ specs: [spec({ status: "proposed" })], review: [card("- [ ] All new\n")], bell: [] });
  assert.deepEqual(shownIn(await read(file), after), {});
});

test("once a thing came back it stays back, also when it changes back", () => {
  const s = sections({ specs: [spec()], review: [], bell: [] });
  let st = put(P.emptyState(), "specs", s.specs[0]);
  const v = P.view(sections({ specs: [spec({ status: "proposed" })], review: [], bell: [] }), st, { now: T + 1 });
  assert.equal(v.over.length, 1);
  st = P.withLines(st, v.over);
  assert.deepEqual(shownIn(st, s), { specs: 1 });
});

test("what changed between being drawn and Not now being pressed shows again with its change", () => {
  const drawn = card();
  const st = put(P.emptyState(), "review", drawn);
  assert.equal(P.view(sections({ specs: [], bell: [], review: [card("- [ ] Open the page\n- [ ] Pay once\n- [ ] Refund\n")] }), st).shown.review.length, 1);
});

test("a late line about an earlier Not now leaves a newer one alone; of two acts the later counts", () => {
  const item = spec();
  let st = put(P.emptyState(), "specs", item, "later", T);
  st = put(st, "specs", item, "later", T + 5);
  st = P.withLines(st, [JSON.stringify({ act: "over", ws: "acme", key: item.key, of: T, at: T + 9, why: "left" })]);
  assert.equal(Object.keys(st.marks).length, 1);
  st = P.withLines(st, [...P.backLines({ ws: "acme", key: item.key }, T + 6), ...P.putLines("specs", item, "archive", T + 7)]);
  assert.equal(st.marks[`acme\n${item.key}`].how, "archive");
  st = P.withLines(st, P.backLines({ ws: "acme", key: item.key }, T + 8));
  assert.deepEqual(st.marks, {});
});

test("two that write at the same moment both count, and nothing earlier is lost", async () => {
  const file = fresh(), many = (name) => Array.from({ length: 60 }, (_x, i) => P.putLines("specs", spec({ id: `acme/${name}-${i}`, title: "t".repeat(400) }), "later", T + i)[0]);
  await write(file, P.putLines("specs", spec({ id: "acme/first" }), "later", T));
  const results = await Promise.all([write(file, many("mac")), write(file, many("phone")), write(file, many("window"))]);
  assert.ok(results.every((r) => r.ok));
  assert.equal(Object.keys((await read(file)).marks).length, 181);
});

test("a half-written line is skipped and takes no other with it", async () => {
  const file = fresh();
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, '{"act":"put","ws":"acme","key":"spec:x","how":"la');
  await write(file, P.putLines("specs", spec(), "later", T));
  const st = await read(file);
  assert.deepEqual([st.broken, Object.keys(st.marks)], [false, ["acme\nspec:acme/gifts"]]);
});

test("a file that can't be read hides nothing, says so and isn't written over", { skip: process.getuid?.() === 0 || process.platform === "win32" }, async () => {
  const file = fresh();
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, "not a log at all\n{nor this\n");
  let st = await read(file);
  assert.ok(st.broken);
  assert.deepEqual(shownIn(st), { allow: 1, specs: 2, review: 1, prs: 1 });
  assert.deepEqual(await write(file, P.putLines("specs", spec(), "later"), st), { ok: false, why: P.BROKEN_WHY });
  assert.equal(readFileSync(file, "utf8"), "not a log at all\n{nor this\n");
  chmodSync(file, 0o000);
  st = await read(file);
  assert.ok(st.broken);
  assert.deepEqual(await write(file, P.putLines("specs", spec(), "later")), { ok: false, why: P.BROKEN_WHY });
  chmodSync(file, 0o600);
  assert.equal(readFileSync(file, "utf8"), "not a log at all\n{nor this\n");
});

test("past 1 MiB, which a mod can't read itself, the log is still read", async () => {
  const file = fresh();
  mkdirSync(join(file, ".."), { recursive: true });
  const line = P.putLines("specs", spec(), "later", T)[0];
  writeFileSync(file, `${line}\n`.repeat(Math.ceil(1.2e6 / line.length)));
  const st = await read(file);
  assert.deepEqual([st.broken, Object.keys(st.marks).length], [false, 1]);
});

test("a workspace made again with the same name has nothing hidden", () => {
  const s = sections();
  let st = put(put(P.emptyState(), "specs", s.specs[0]), "allow", s.allow[0], "archive");
  st = P.withLines(st, P.workspaceLines(st, s, "acme", "archive", T));
  assert.ok(P.hasWorkspace(st, "acme"));
  st = P.withLines(st, P.forgetLines("acme", T + 1));
  assert.deepEqual([P.hasWorkspace(st, "acme"), shownIn(st)], [false, { allow: 1, specs: 2, review: 1, prs: 1 }]);
});

// --- the watcher ---

const watcher = (file, shared = {}, files = {}, specs = null) => new PutAway({
  home: () => file.slice(0, -"/.herdr/needs-you.jsonl".length), exec: specs ? (cmd, args) => (cmd === "spec-cli" ? specs(args) : exec(cmd, args)) : exec,
  readTextFile: async (f) => (f in files ? (files[f] instanceof Error ? Promise.reject(files[f]) : files[f]) : readTextFile(f)),
  shared: (k) => shared[k], setShared: (k, v) => { shared[k] = v; }, specCli: () => "spec-cli",
});
const FILE = "/w/acme/tasks/ACM-1.md";

test("a card that leaves Review with no Needs you open shows when it's back; one that can't be read didn't leave", async () => {
  const file = fresh(), shared = { "workspaces.defs": [{ id: "acme" }] }, files = { [FILE]: cardText() };
  await write(file, P.putLines("review", card(), "later", T));
  const w = watcher(file, shared, files);
  const marks = async (now) => { await w.tick(now); return Object.keys((await read(file)).marks).length; };
  assert.equal(await marks(T + 10000), 1);
  files[FILE] = new Error("busy");
  assert.equal(await marks(T + 20000), 1);
  files[FILE] = "";
  assert.equal(await marks(T + 30000), 1, "half written");
  files[FILE] = null;
  assert.equal(await marks(T + 40000), 1, "gone once");
  files[FILE] = cardText();
  assert.equal(await marks(T + 50000), 1);
  files[FILE] = cardText(undefined, "doing");
  assert.equal(await marks(T + 60000), 0);
});

test("the watcher sees a spec that changed or stopped waiting, and nothing when specs can't be read", async () => {
  const file = fresh(), shared = {};
  let answer = null;
  const specs = async (args) => (answer ? { code: 0, stdout: JSON.stringify(args[0] === "list" ? { on: true, decisions: [] } : { on: true, specs: answer }) } : { code: 1, stdout: "" });
  await write(file, P.putLines("specs", spec(), "later", T));
  const w = watcher(file, shared, {}, specs);
  const marks = async (now) => { await w.tick(now); return Object.keys((await read(file)).marks).length; };
  assert.equal(await marks(T + 100000), 1, "unread");
  answer = [];
  assert.equal(await marks(T + 200000), 1, "a list without it says nothing");
  answer = [{ id: "acme/gifts", status: "accepted", criteria: { handChecks: 0 } }];
  assert.equal(await marks(T + 300000), 0, "answered: it stopped waiting");
});

test("the watcher records a check's new text and a pull request that got fine, for the bell", async () => {
  const file = fresh(), s = sections();
  const shared = { "workspaces.automations": { acme: [{ name: "weekly", check: "test -f x", allowed: false }] }, "workspaces.prs": { "/w/acme/tasks/ACM-2.md": { number: 7, label: "Checks failing" } } };
  await write(file, [...P.putLines("allow", s.allow[0], "later", T), ...P.putLines("prs", s.prs[0], "later", T)]);
  const w = watcher(file, shared);
  await w.tick(T + 10000);
  assert.equal(Object.keys((await read(file)).marks).length, 2);
  assert.equal(Object.keys(shared[P.BELL_KEY].marks).length, 2);
  assert.ok(!JSON.stringify(shared).includes("weekly's check"), "no titles in shared state");
  shared["workspaces.automations"].acme[0].check = "test -f y";
  shared["workspaces.prs"]["/w/acme/tasks/ACM-2.md"].label = "Ready to merge";
  Object.assign(shared, { "workspaces.automations.at": T + 15000, "workspaces.prs.at": T + 15000 });
  await w.tick(T + 20000);
  assert.deepEqual((await read(file)).marks, {});
});

test("a press is read at once while a look still waits for herdr-ws-spec", async () => {
  const file = fresh(), shared = {};
  await write(file, P.putLines("specs", spec(), "later", T));
  let answer;
  const w = watcher(file, shared, {}, () => new Promise((done) => { answer = done; }));
  const slow = w.tick(T + 100000);
  while (!answer) await new Promise((r) => setTimeout(r, 5));
  await write(file, P.putLines("specs", spec({ id: "acme/coupons" }), "later", T + 1));
  shared[P.CHANGED_KEY] = { at: T + 1 };
  await w.tick(T + 100500);
  assert.equal(Object.keys(w.state.marks).length, 2);
  answer({ code: 1, stdout: "" });
  await slow;
});

// --- what the review found ---

test("lines of 2 KB and 20 KB from two and from thirty writers all arrive whole", { skip: process.platform === "win32" }, async () => {
  for (const writers of [2, 30]) for (const bytes of [2000, 20000]) {
    const file = fresh();
    const line = (i, k) => JSON.stringify({ act: "put", ws: "acme", key: `card:acme/${i}-${k}`, how: "later", at: T, section: "review", title: "t", sign: {}, file: "x".repeat(bytes) });
    let sent = 0;
    for (let round = 0; round < (writers === 2 ? 10 : 1); round++) {
      const results = await Promise.all(Array.from({ length: writers }, (_, i) => write(file, Array.from({ length: 5 }, (_x, k) => line(`${round}-${i}`, k)))));
      assert.ok(results.every((r) => r.ok));
      sent += writers * 5;
    }
    const got = readFileSync(file, "utf8").split("\n").filter(Boolean);
    assert.deepEqual([got.length, got.filter((l) => l.length > bytes && l.endsWith("}")).length], [sent, sent], `${writers} writers, ${bytes} bytes`);
    assert.deepEqual(readdirSync(dirname(file)), ["needs-you.jsonl"], "no writer's own file is left");
  }
});

test("a card is gone only when its folder can be listed without it, two looks in a row", { skip: process.platform === "win32" }, async () => {
  const file = fresh(), dir = mkdtempSync(join(tmpdir(), "needs-tasks-")), tasks = join(dir, "tasks"), at = join(tasks, "ACM-1.md");
  mkdirSync(tasks);
  writeFileSync(at, cardText());
  await write(file, P.putLines("review", { ...card(), file: at }, "later", T));
  const w = watcher(file, { "workspaces.defs": [{ id: "acme" }] });
  const marks = async (now) => { await w.tick(now); return Object.keys((await read(file)).marks).length; };
  assert.equal(await marks(T + 10000), 1);
  renameSync(tasks, `${tasks}.away`);
  for (const s of [20, 30, 40]) assert.equal(await marks(T + s * 1000), 1, "the folder is away");
  renameSync(`${tasks}.away`, tasks);
  assert.equal(await marks(T + 50000), 1);
  renameSync(at, join(dir, "kept.md"));
  assert.equal(await marks(T + 60000), 1, "not in its folder once");
  assert.equal(await marks(T + 70000), 0, "twice");
});

test("a spec that's deleted ends its Not now after two reads; one that can't be read, or whose folder is away, doesn't", { skip: process.platform === "win32" }, async () => {
  const file = fresh(), root = mkdtempSync(join(tmpdir(), "needs-specs-"));
  const specs = join(file.slice(0, -"/.herdr/needs-you.jsonl".length), ".herdr/workspaces/acme/specs"), at = join(specs, "gifts", "spec.md");
  mkdirSync(dirname(at), { recursive: true });
  writeFileSync(at, "x");
  let answer = [];
  const w = watcher(file, {}, {}, async (args) => ({ code: 0, stdout: JSON.stringify(args[0] === "list" ? { on: true, decisions: [] } : { on: true, specs: answer }) }));
  await write(file, P.putLines("specs", spec({ file: at }), "later", T));
  const marks = async (now) => { await w.tick(now); return Object.keys((await read(file)).marks).length; };
  answer = [{ id: "acme/gifts", error: "it doesn't parse", status: null }];
  assert.equal(await marks(T + 100000), 1, "can't be read");
  assert.equal(await marks(T + 200000), 1);
  answer = [];
  renameSync(specs, `${specs}.away`);
  assert.equal(await marks(T + 300000), 1, "its folder is away");
  assert.equal(await marks(T + 400000), 1);
  renameSync(`${specs}.away`, specs);
  renameSync(join(specs, "gifts"), join(root, "deleted"));
  assert.equal(await marks(T + 500000), 1, "one read without it");
  assert.equal(await marks(T + 600000), 0, "two: it left, so one made again with that name shows");
});

test("a step marked as not working again, and a proposed spec's new question, bring a thing back; an older line alone doesn't", () => {
  const steps = (said) => `- [ ] Open the page\n  - Didn't work (2026-12-28): ${said}\n- [ ] Pay once\n`;
  const shows = (st, section, now) => shownIn(st, sections({ specs: [], review: [], bell: [], [section]: [now] }))[section] === 1;
  const again = card(steps("still empty"));
  assert.ok(shows(put(P.emptyState(), "review", card(steps("it stays empty"))), "review", again), "the same day, other words");
  assert.ok(!shows(put(P.emptyState(), "review", again), "review", again));
  const proposed = (questions) => spec({ status: "proposed", open: questions.length, questions });
  assert.ok(shows(put(P.emptyState(), "specs", proposed([])), "specs", proposed([3])), "a question on a proposed spec");
  assert.ok(!shows(put(P.emptyState(), "specs", proposed([3])), "specs", proposed([3])));
  // Lines written without what was said, or without a proposed spec's questions.
  const older = (section, item, drop) => P.withLines(P.emptyState(), P.putLines(section, item, "later", T).map((l) => { const x = JSON.parse(l); delete x.sign[drop]; return JSON.stringify(x); }));
  assert.ok(!shows(older("review", card(steps("it stays empty")), "n"), "review", card(steps("it stays empty"))));
  assert.ok(!shows(older("specs", proposed([3]), "q"), "specs", proposed([3])));
});

test("a row without a Not now has no sign worked out", () => {
  let read = 0;
  const watched = (id) => { const it = { ...card(), key: `card:acme/${id}`, id }, steps = it.toTryItems; return Object.defineProperty(it, "toTryItems", { get: () => { read++; return steps; } }); };
  const list = [watched("ACM-1"), watched("ACM-2"), watched("ACM-3")];
  const st = put(put(P.emptyState(), "review", { ...card(), key: "card:acme/ACM-2" }), "review", { ...card(), key: "card:acme/ACM-3" }, "archive");
  read = 0;
  assert.deepEqual(P.view({ review: list }, st).shown.review.map((x) => x.id), ["ACM-1"]);
  assert.equal(read, 1, "ACM-2's alone: it has a Not now");
});

// The workspace's decisions and specs, and a repo's, as the real herdr-ws-spec lists them.
test("a spec or decision kept in a repo says nothing while its checkout is on another branch", { skip: process.platform === "win32" }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "needs-repo-"))), api = `${home}/work/api`, file = `${home}/.herdr/needs-you.jsonl`;
  const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" };
  const run = (cmd, args) => new Promise((done) => execFile(cmd, args, { env, cwd: home, encoding: "utf8" }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, stdout, stderr })));
  const git = (...a) => execFileSync("git", ["-C", api, ...a], { env, stdio: "pipe" });
  const put = (f, t) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
  const cli = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
  const json = async (...a) => JSON.parse((await run(cli, [...a, "--workspace", "acme", "--json"])).stdout);
  put(`${home}/.herdr/settings.jsonc`, '{ "experimental": { "specs": true } }\n');
  put(`${home}/.herdr/workspaces/acme/workspace.jsonc`, `{ "name": "Acme", "root": "${home}/work", "folders": ["api"], "decisions": {} }\n`);
  const spec = (t) => `---\ntitle: "${t}"\nstatus: proposed\nproposed_by: claude t1\ndecisions: []\ndocuments: []\n---\n\n# ${t}\n\n## Problem\n\nx\n`;
  const decision = "---\nstatus: proposed\nproposed_by: claude t1\ncovers: []\n---\n\n# ADR-0002: Keep sessions\n\n## Decision\n\nx\n\n## Why\n\ny\n";
  mkdirSync(api, { recursive: true });
  git("init", "-q", "-b", "main");
  put(`${api}/docs/specs/old/spec.md`, spec("Old"));
  put(`${api}/docs/adr/README.md`, "x\n");
  git("add", "-A"); git("commit", "-qm", "one"); git("branch", "older");
  put(`${api}/docs/specs/gifts/spec.md`, spec("Gifts"));
  put(`${api}/docs/adr/ADR-0002-two.md`, decision);
  git("add", "-A"); git("commit", "-qm", "two");
  const mine = I.specItems("acme", await json("list"), await json("spec", "list")).filter((x) => /gifts|ADR-0002/.test(x.key));
  assert.equal(mine.length, 2);
  await write(file, mine.flatMap((x) => P.putLines("specs", x, "later", T)));
  const w = new PutAway({ home: () => home, readTextFile, exec: run, shared: () => undefined, setShared: () => {}, specCli: () => cli });
  const marks = async () => Object.keys((await read(file)).marks).length;
  await w.tick(T + 70000);
  git("checkout", "-q", "older");
  await w.tick(T + 140000); await w.tick(T + 210000);
  assert.equal(await marks(), 2);
  git("checkout", "-q", "main");
  await w.tick(T + 280000);
  assert.equal(await marks(), 2);
});

test("only what really lies in the workspace's own folder can be gone", { skip: process.platform === "win32" }, async () => {
  const file = fresh(), home = file.slice(0, -"/.herdr/needs-you.jsonl".length), own = join(home, ".herdr/workspaces/acme");
  const repo = mkdtempSync(join(tmpdir(), "needs-linked-"));
  mkdirSync(own, { recursive: true });
  symlinkSync(repo, join(own, "specs"));
  await write(file, P.putLines("specs", spec({ file: join(own, "specs/gifts/spec.md") }), "later", T));
  const w = watcher(file, {}, {}, async (args) => ({ code: 0, stdout: JSON.stringify(args[0] === "list" ? { on: true, decisions: [] } : { on: true, specs: [] }) }));
  for (const s of [100, 200, 300]) await w.tick(T + s * 1000);
  assert.equal(Object.keys((await read(file)).marks).length, 1, "a link into a repo");
});

test("a card under another file name isn't gone, and its folder is read only when a card is missing", { skip: process.platform === "win32" }, async () => {
  const file = fresh(), tasks = mkdtempSync(join(tmpdir(), "needs-renamed-")), at = join(tasks, "ACM-1.md");
  writeFileSync(at, cardText());
  await write(file, P.putLines("review", { ...card(), file: at }, "later", T));
  const w = watcher(file, { "workspaces.defs": [{ id: "acme" }] });
  let folderReads = 0;
  const real = w.exec;
  w.exec = (cmd, args) => { if (args.includes(I.CARDS_SH)) folderReads++; return real(cmd, args); };
  const marks = async (now) => { await w.tick(now); return Object.keys((await read(file)).marks).length; };
  assert.equal(await marks(T + 10000), 1);
  assert.equal(folderReads, 0, "nothing is missing");
  const renamed = join(tasks, "ACM-1-send-a-receipt.md");
  renameSync(at, renamed);
  for (const s of [20, 30, 40]) assert.equal(await marks(T + s * 1000), 1, "renamed, still in Review");
  assert.equal(folderReads, 1, "the new name is remembered");
  writeFileSync(renamed, cardText(undefined, "doing"));
  assert.equal(await marks(T + 50000), 0, "it left Review under its new name");
});

test("a row's sign is worked out once for each read of it, and a tick makes a new one", () => {
  let read = 0;
  const item = card(), steps = item.toTryItems;
  Object.defineProperty(item, "toTryItems", { get: () => { read++; return steps; } });
  const st = put(P.emptyState(), "review", card());
  for (let i = 0; i < 3; i++) assert.equal(P.view({ review: [item] }, st).shown.review.length, 0);
  assert.equal(read, 1);
  assert.equal(P.view({ review: [card("- [ ] Open the page\n- [ ] Pay once\n- [ ] Refund\n")] }, st).shown.review.length, 1, "the next read's item counts for itself");
});
