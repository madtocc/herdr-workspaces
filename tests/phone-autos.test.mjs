// A phone's automations, their runs and Run now: what the calls answer, that a start counts once or not at all, and that nothing of a
// workspace that's off gets out.
import test from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { PHONE, auto, home, part, put, runner, state, takes, text } from "./phone-autos-world.mjs";
import { fits, like } from "./phone-autos-fits.mjs";
import { AlertItems } from "../mods/ws-switcher/phone/alertitems.js";
import { mark } from "../mods/ws-switcher/phone/alertfacts.js";
import { leftBehind } from "../mods/ws-switcher/autofacts.js";
import { liveDir } from "../mods/ws-switcher/windowfacts.js";

const V = JSON.parse(fs.readFileSync(new URL("./phone-act-vectors.json", import.meta.url), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = Date.now() - 3600000, id = (min, tail) => `${T + min * 60000}-${tail}`;
const run = (min, tail, o) => ({ id: id(min, tail), ws: "acme", name: "backup", at: T + min * 60000, why: "The 02:00 schedule", status: "started", kind: "shell", closed: T + min * 60000 + 41000, finishedAt: T + min * 60000 + 41000, durationMs: 41000, exitCode: 0, outcome: "done", summary: "Copied 1,204 files", closedWhy: "finished", ...o });
const pub = (o) => ({ scope: "workspace", description: "", summary: "daily at 02:00", next: T + 9e7, enabled: true, error: null, warning: null, checkAllowed: true, scriptAllowed: true, trigger: { kind: "at" }, run: "agent", body: "Look at it", ...o });
let acts = 0;
const act = () => (++acts).toString(16).padStart(16, "0");

test("the list, the runs and one run say what the contract's examples say, field by field", async () => {
  const h = home(), w = part(h);
  put(`${h}/.herdr/runner/logs/${id(5, "b2m8x")}.log`, "sending\nAPI_TOKEN=a1B2a1B2a1B2a1B2a1B2\nrsync: connection refused\n");
  runner(h, {
    runs: [run(9, "q1aaa", { name: "review", kind: undefined, status: "queued", closed: undefined, finishedAt: undefined, durationMs: undefined, exitCode: undefined, outcome: undefined, summary: undefined, note: "Waiting for a parallel slot (2 of 2 busy)" }),
      run(5, "b2m8x", { exitCode: 1, outcome: "failed", summary: "rsync: connection refused, password=\"a1B2a1B2a1B2a1B2a1B2\"", logFile: "/anywhere", logCut: { chars: 100, lines: 3 } }), run(1, "k3v0q", {}),
      { id: id(0, "c1aaa"), ws: "acme", name: "review", at: T, why: "The 09:00 schedule", status: "failed", check: true, cmd: "gh pr list", what: "gh: command not found (exit 127)", times: 3, first: T - 9e7, note: "Its check failed, 3 times in a row: gh: command not found" }],
    automations: { acme: [pub({ name: "backup", run: "shell", body: "cp a b", scriptAllowed: false, warning: "Its script hasn't been allowed yet" }), pub({ name: "review", description: "Reads yesterday's pull requests", model: "opus" })], blog: [pub({ name: "brief", scope: "global", enabled: false })] },
  });
  const list = await w.ask("autos"), runs = await w.ask("runs", { ws: "acme" }), one = await w.ask("run_one", { ws: "acme", run: id(5, "b2m8x") });
  fits(list, like("autos"));
  fits(runs, like("runs"));
  fits(one, like("run_one"));
  assert.deepEqual(list.list.map((a) => [a.ws, a.name, a.kind, a.waits, a.sign, a.every, a.on]), [["acme", "backup", "script", ["script"], false, false, true], ["acme", "review", "agent", [], true, false, true], ["blog", "brief", "agent", [], true, true, false]]);
  assert.deepEqual([list.runner.by, list.runner.on, list.list[1].who, list.list[0].last.state], ["runner", true, { name: "claude", model: "opus" }, "failed"]);
  assert.deepEqual(runs.list.map((r) => r.state), ["queued", "failed", "done", "check"]);
  assert.deepEqual([runs.list[3].times, runs.count, runs.fresh, runs.more], [3, 4, 0, false]);
  assert.doesNotMatch(JSON.stringify([runs, one]), /a1B2a1B2/);
  assert.deepEqual([one.out.missing, one.out.hidden, one.out.text.split("\n").at(-2)], [{ bytes: 100, lines: 3 }, 1, "rsync: connection refused"]);
  assert.deepEqual((await w.ask("run_one", { ws: "acme", run: id(0, "c1aaa") })).check, { line: "gh pr list", said: "gh: command not found (exit 127)" });
  assert.deepEqual(await w.ask("run_one", { ws: "acme", run: "1-zzzzz" }), { state: "gone" });
  assert.equal((await w.ask("runs", { ws: "acme" })).n, runs.n, "the same again has the same number");
  put(`${h}/.herdr/settings.jsonc`, { features: { automations: false } });
  assert.deepEqual([await w.ask("autos"), await w.ask("runs")], [{ off: "automations" }, { off: "automations" }]);
});

test("a page goes on behind the last row, also when that one is gone by now", async () => {
  const h = home(), w = part(h), all = Array.from({ length: 12 }, (_, i) => run(i, `r${i}aaa`));
  runner(h, { runs: all });
  const first = await w.ask("runs", { most: 5 });
  assert.deepEqual([first.list.length, first.count, first.more], [5, 12, true]);
  runner(h, { runs: all.filter((r) => r.id !== first.list[4].run) });
  const next = await w.ask("runs", { most: 5, before: first.list[4].run });
  assert.deepEqual(next.list.map((r) => r.run), [6, 5, 4, 3, 2].map((i) => id(i, `r${i}aaa`)));
});

test("looked at is one mark for both: nothing is new without one, then only what ended after it", async () => {
  const h = home(), w = part(h), log = `${h}/.herdr/needs-you.jsonl`;
  runner(h, { runs: [run(1, "old00")] });
  assert.equal((await w.ask("runs")).fresh, 0);
  assert.equal(await w.ask("runs_seen", { upto: T + 10 * 60000 }), true);
  assert.equal(text(log).match(/runs-seen/g).length, 2, "one for each workspace");
  await w.ask("runs_seen", { upto: T + 11 * 60000 });
  assert.equal(text(log).match(/runs-seen/g).length, 2, "nothing newer, so nothing is written");
  runner(h, { runs: [run(20, "new00", { outcome: "failed", exitCode: 1 }), { ...run(21, "quiet"), status: "quiet", closed: undefined }, run(1, "old00")] });
  assert.deepEqual((await w.ask("runs")).list.map((r) => r.fresh), [false, true, false]);
  await w.ask("runs_seen", { upto: Date.now() });
  assert.equal((await w.ask("runs")).fresh, 0);
});

test("the runner is off: the files are read anew, nothing is due, and Run now starts nothing later", async () => {
  const h = home(), w = part(h, { wait: 200 });
  auto(h, "acme", "backup", { run: "shell", when: "daily 02:00", description: "Copies it" }, "cp a b");
  auto(h, "*", "brief", { when: "daily 07:30", off: "blog, kitchen" });
  runner(h, { on: false, automations: { acme: [pub({ name: "gone-by-now" })] } });
  const list = await w.ask("autos");
  assert.deepEqual([list.runner.by, list.runner.on], ["nobody", false]);
  assert.deepEqual(list.list.map((a) => [a.ws, a.name, a.on, a.next, a.waits]), [["acme", "backup", true, null, ["script"]], ["acme", "brief", true, null, []], ["blog", "brief", false, null, []]]);
  assert.doesNotMatch(JSON.stringify(list), /kitchen/);
  const press = { ws: "acme", name: "backup", act: act() };
  assert.deepEqual(await w.ask("run_now", press), { is: "no", why: "nobody" });
  assert.deepEqual(fs.readdirSync(`${h}/.herdr/workspaces/.inbox`), []);
  // On, but it doesn't take it: the ask is taken back, and one that wakes after that finds nothing.
  runner(h, {});
  assert.deepEqual(await w.ask("run_now", { ...press, act: act() }), { is: "no", why: "silent" });
  const t = takes(h);
  await sleep(60);
  t.stop();
  assert.deepEqual([t.did, fs.readdirSync(`${h}/.herdr/workspaces/.inbox`)], [[], []]);
});

test("Run now: the run that came of it, once, and the same again for the same number", async () => {
  const h = home(), w = part(h), t = takes(h);
  auto(h, "acme", "backup", { run: "shell" }, "cp a b");
  runner(h, {});
  const press = { ws: "acme", name: "backup", act: act() }, r = await w.ask("run_now", press);
  fits(r, like("run_now"));
  assert.deepEqual([r.is, r.run.state, r.run.why], ["in", "running", "Started by hand on a phone"]);
  assert.equal((await w.ask("run_now", press)).run.run, r.run.run);
  assert.equal((await part(h).ask("act_did", press)).run.run, r.run.run);
  runner(h, {});
  assert.deepEqual(await w.ask("act_did", press), { is: "in", run: null });
  assert.equal(t.did.length, 1);
  assert.deepEqual(fs.readdirSync(`${h}/.herdr/workspaces/.inbox`), []);
  assert.deepEqual(w.looked.filter((x) => !x.unsure).map((x) => [x.what, x.on, x.how, x.n]), [["auto", "backup", "run", press.act]]);
  assert.deepEqual(await w.ask("run_now", { ...press, act: act(), name: "nothing" }), { is: "no", why: "gone" });
  assert.deepEqual(await w.ask("run_now", { ...press, act: act(), name: "../../blog/automations/x" }), { is: "no", why: "gone" });
  assert.deepEqual(await w.ask("run_now", { ...press, ws: "kitchen", act: act() }), { error: "not_there" });
  t.stop();
});

test("words of the person's own need the signature over them and over what would run", async () => {
  const h = home(), key = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }), pub = key.publicKey.export({ format: "jwk" });
  const ssh = (b) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b]), point = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, "base64url"), Buffer.from(pub.y, "base64url")]);
  const w = part(h, { signKey: `ecdsa-sha2-nistp256 ${Buffer.concat([ssh(Buffer.from("ecdsa-sha2-nistp256")), ssh(Buffer.from("nistp256")), ssh(point)]).toString("base64")}` }), t = takes(h);
  put(`${h}/.herdr/phone/hostkey`, `ssh-ed25519 ${V.mac}\n`);
  auto(h, "acme", "read", { when: "link" }, "Read {{text}}");
  runner(h, { on: true, automations: {} });
  const { messageOf } = await import("../mods/ws-switcher/actsigned.js"), sha = (v) => crypto.createHash("sha256").update(v).digest("hex"), seen = w.autos.runs.fromFile.call(w.autos.runs, w.gate.look().on[0], "read");
  const { seenSum } = await import("../mods/ws-switcher/phone/autoruns.js"), words = "https://example.com/notes";
  const signed = (more = {}, n = act()) => { const b = messageOf({ do: "run", ws: "acme", item: "own read", seen: seenSum(seen), text: sha(words), mac: V.mac, phone: PHONE.id, at: Date.now(), n, ...more }); return { ws: "acme", name: "read", act: n, words, text: b.toString("base64"), sig: crypto.sign("sha256", b, key.privateKey).toString("base64") }; };
  assert.deepEqual(await w.ask("run_now", { ws: "acme", name: "read", act: act(), words }), { is: "no", why: "signature" });
  assert.equal((await w.ask("run_now", { ...signed(), words: "another" })).why, "text");
  assert.equal((await w.ask("run_now", signed({ item: "every read" }))).why, "text");
  assert.equal((await w.ask("run_now", { ...signed(), words: "x".repeat(8193) })).why, "long");
  const old = signed();
  auto(h, "acme", "read", { when: "link" }, "Send {{text}} to everybody");
  const no = await w.ask("run_now", old);
  assert.deepEqual([no.why, no.now.name], ["changed", "read"]);
  fits(no, like("run_now"));
  auto(h, "acme", "read", { when: "link" }, "Read {{text}}");
  assert.equal(t.did.length, 0);
  assert.equal((await w.ask("run_now", signed())).is, "in");
  assert.deepEqual([t.did.length, t.did[0].text, sha(t.did[0].seen)], [1, words, seenSum(seen)], "whoever starts it compares it once more");
  assert.doesNotMatch(text(`${h}/.herdr/phone/sets.jsonl`), /example\.com/);
  t.stop();
  // It changed behind this look: whoever starts it says so, and the row is as it is now.
  const u = takes(h, { start: () => ({ is: "no", why: "changed" }) }), late = await w.ask("run_now", signed());
  assert.deepEqual([late.is, late.why, late.now.name], ["no", "changed", "read"]);
  fits(late, like("run_now"));
  u.stop();
});

test("this program is killed in the middle: right behind its first line, with the ask there, taken, and with the run there", async () => {
  const at = async (stop, then = () => {}) => {
    const h = home(), w = part(h), press = { ws: "acme", name: "backup", act: act() }, dir = `${h}/.herdr/workspaces/.inbox`, file = `${dir}/${PHONE.id}-${press.act}`;
    auto(h, "acme", "backup", { run: "shell" }, "cp a b");
    runner(h, {});
    if (stop === "begun") w.autos.asker.send = () => new Promise(() => {});
    w.ask("run_now", press).catch(() => {}); // nobody hears its answer
    for (let i = 0; i < 200 && !text(`${h}/.herdr/phone/sets.jsonl`)?.includes("begun"); i++) await sleep(5);
    if (stop === "begun") fs.rmSync(`${file}.ask`, { force: true });
    if (stop === "taken" || stop === "ran") fs.renameSync(`${file}.ask`, `${file}.taken`);
    Object.assign(w.autos.asker, { stands: () => ({ is: "running" }), sleep: () => new Promise(() => {}) }); // the killed one does nothing more, and isn't waited for
    if (stop === "ran") runner(h, { runs: [run(59, "n0www", { ask: `${PHONE.id}-${press.act}` })] });
    const next = part(h);
    next.start();
    await then(h, file, press);
    const t = takes(h);
    await sleep(60);
    t.stop();
    return { is: (await next.ask("act_did", press)).is, taken: t.did.length };
  };
  const [begun, asked, taken, ran] = await Promise.all([at("begun"), at("asked"), at("taken", async (h, file, press) => {
    runner(h, { runs: [run(59, "n0www", { ask: `${PHONE.id}-${press.act}` })] });
    fs.writeFileSync(`${file}.said`, JSON.stringify({ v: 1, act: press.act, by: { pid: 4242 }, at: Date.now(), is: "in", run: id(59, "n0www") }));
    await sleep(250);
  }), at("ran")]);
  assert.deepEqual([begun, asked, taken, ran], [{ is: "never", taken: 0 }, { is: "never", taken: 0 }, { is: "in", taken: 0 }, { is: "in", taken: 0 }]);
});

test("nothing of a workspace that's off gets out: no row, no count, no mark, no nudge, no alert", async () => {
  const h = home(), off = ["blog"], w = part(h, { off });
  fs.symlinkSync(`${h}/work/blog/app`, `${h}/work/acme/link`);
  auto(h, "blog", "secret-plan", { run: "shell" }, "echo");
  const failed = { outcome: "failed", exitCode: 1 }, runs = [run(5, "b1aaa", { ws: "blog", name: "secret-plan", ...failed }), run(4, "b2aaa", { name: "strays", folder: `${h}/work/blog/app`, ...failed }), run(3, "b3aaa", { name: "linked", ...failed }), run(2, "a1aaa", failed)];
  runner(h, { runs, automations: { acme: [pub({ name: "backup" }), pub({ name: "strays", folder: `${h}/work/blog/app` }), pub({ name: "linked", folder: "link" }), pub({ name: "brief", scope: "global", off: ["blog"] })], blog: [pub({ name: "secret-plan" })] } });
  const list = await w.ask("autos"), page = await w.ask("runs"), needs = await w.ask("needs");
  assert.deepEqual([list.list.map((a) => a.name), list.workspaces.map((x) => x.ws), page.list.map((r) => r.run), page.count], [["backup", "brief"], ["acme"], [id(2, "a1aaa")], 1]);
  assert.deepEqual(needs.rest.runs.map((x) => x.run), [id(2, "a1aaa")]);
  assert.doesNotMatch(JSON.stringify([list, page, needs]), /blog|secret-plan|strays|linked/);
  assert.deepEqual([await w.ask("runs", { ws: "blog" }), await w.ask("run_one", { ws: "acme", run: id(4, "b2aaa") }), await w.ask("run_now", { ws: "blog", name: "secret-plan", act: act() })], [{ error: "not_there" }, { state: "gone" }, { error: "not_there" }]);
  await w.ask("runs_seen", { upto: Date.now() });
  assert.doesNotMatch(text(`${h}/.herdr/needs-you.jsonl`), /blog/);
  const on = w.gate.look().on, { items, hidden } = new (await import("../mods/ws-switcher/phone/alertitems.js")).AlertItems({ reads: w.reads }).items(on, Date.now());
  assert.deepEqual([...items, ...hidden].map((x) => x.to), [{ kind: "run", ws: "acme", run: id(2, "a1aaa") }]);
  // A nudge comes of what a phone would get, not of the file.
  const heard = [], line = { over: false, waiting: 0, onEnd() {}, say: (x) => heard.push(x.what) };
  w.gate.follow(line, "autos", { what: "autos" }, {}, null);
  const look = async (next) => { runner(h, { ...state(h), runs: next }); w.reads.autoruns.look(); await sleep(30); };
  await look(runs);
  await look([run(8, "b9aaa", { ws: "blog", name: "secret-plan" }), ...runs]);
  assert.deepEqual(heard, []);
  await look([run(9, "a9aaa"), ...runs]);
  assert.deepEqual(heard, ["autos"]);
});

test("a page that follows hears of a change that comes right behind its answer, before the next look", async () => {
  const h = home(), w = part(h), heard = [], line = { over: false, waiting: 0, onEnd() {}, say: (x) => heard.push(x.what) };
  runner(h, { runs: [run(1, "old00")] });
  await w.gate.answer(PHONE, w.gate.by.get("autos"), "autos", 7, { follow: true }, line, Date.now());
  runner(h, { runs: [run(2, "new00"), run(1, "old00")] });
  w.reads.autoruns.look();
  await sleep(30);
  assert.deepEqual(heard, ["autos"]);
  w.reads.autoruns.look();
  await sleep(30);
  assert.deepEqual(heard, ["autos"], "and once");
});

// The window saw the runs when it was last open; the runner went on by itself and was turned off after that.
function after(h) {
  const failed = { outcome: "failed", exitCode: 1 }, going = { closed: undefined, finishedAt: undefined, durationMs: undefined, exitCode: undefined, outcome: undefined, summary: undefined };
  const old = run(1, "old00", { ...failed, name: "nightly", summary: "the old one" });
  const seen = run(5, "seen0", { ...failed, name: "tidy", summary: "read in the bell" });
  const night = [run(9, "que00", { ...going, name: "review", kind: undefined, status: "queued" }), run(8, "go000", { ...going, status: "running" }), run(7, "new00", { ...failed, name: "nightly", summary: "rsync: gone", logFile: `${h}/.herdr/runner/logs/${id(7, "new00")}.log` })];
  const autos = { acme: ["backup", "nightly", "review", "tidy"].map((name) => pub({ name, run: name === "review" ? "agent" : "shell" })) };
  put(`${h}/.herdr/runner/logs/${id(7, "new00")}.log`, "rsync: gone\n");
  put(`${h}/.config/herdr-app/shared.json`, { "workspaces.automation.runs": [seen, old], "workspaces.automations": autos });
  put(`${h}/.herdr/runner/automations.json`, { runs: [...night, seen, old] });
  put(`${h}/.herdr/notifications.json`, { read: {}, dismissed: { [`run:${seen.id}`]: T + 6 * 60000 }, events: [] });
  return { autos, runs: [...night, seen, old], ids: [...night, seen, old].map((r) => r.id) };
}
const rows = async (w) => (await w.ask("runs")).list.map((r) => [r.run, r.state]);
const needed = async (w) => (await w.ask("needs")).rest.runs.map((x) => x.run).sort();
const items = (w) => new AlertItems({ reads: w.reads }).items(w.gate.look().on, Date.now()).items.map((x) => x.to.run).sort();

test("nobody runs automations: the runs are the newest there are, and what was going when the runner ended is over", async () => {
  const h = home(), w = part(h), { ids: [queued, going, newer, seen, old], autos } = after(h);
  auto(h, "acme", "backup", { run: "shell" }, "cp a b");
  // Turned off a while after the last run began: state.json is as old as the window's list.
  runner(h, { on: false, at: T + 10 * 60000, automations: autos });
  assert.deepEqual(await rows(w), [[queued, "skipped"], [going, "failed"], [newer, "failed"], [seen, "failed"], [old, "failed"]]);
  const one = await w.ask("run_one", { ws: "acme", run: going });
  assert.deepEqual([one.run.said, one.run.took, one.run.stop, one.run.cancel, one.run.ends], ["The runner stopped while its script ran.", 120000, null, false, null]);
  assert.equal((await w.ask("run_one", { ws: "acme", run: queued })).run.note, "The runner stopped while it waited for a slot.");
  assert.equal((await w.ask("run_one", { ws: "acme", run: newer })).out.text, "rsync: gone\n");
  // In Needs you: the newer failure in place of the old one, the script that was stopped, and not what was closed in the bell.
  assert.deepEqual(await needed(w), [going, newer].sort());
  assert.deepEqual(items(w), [going, newer].sort());
  await w.ask("runs_seen", { upto: Date.now() });
  assert.equal((await w.ask("runs")).fresh, 0);
});

test("what's going stays going while a window runs it, or while the runner's process is there", async () => {
  const stale = Date.now() - 600000, ended = spawnSync(process.execPath, ["-e", ""]).pid;
  for (const [what, is, states] of [
    ["asleep", { at: stale, pid: process.pid }, ["queued", "running"]],
    ["ended without a word", { at: stale, pid: ended }, ["skipped", "failed"]],
    ["off, a window open", { on: false, at: stale, window: true }, ["queued", "running"]],
    ["off a moment ago, before it noticed", { on: false, pid: ended }, ["queued", "running"]],
    ["off and quiet", { on: false, at: stale, pid: process.pid }, ["skipped", "failed"]],
  ]) {
    const h = home(), w = part(h);
    after(h);
    runner(h, is);
    if (is.window) put(`${liveDir(h)}/main.json`, { key: "main", home: h, at: Date.now(), main: true });
    assert.deepEqual((await rows(w)).slice(0, 2).map((r) => r[1]), states, what);
  }
});

test("the runner turned off and on again rings for a stopped script once, and for no run again", async () => {
  const h = home(), w = part(h), { autos, runs, ids: [, going] } = after(h);
  let marks = {};
  // The alerts' marks by the run each one opens: another one of them is another ring.
  const look = async () => {
    await w.ask("needs");
    const found = new AlertItems({ reads: w.reads }).items(w.gate.look().on, Date.now()).items;
    const out = mark(marks, found, Date.now(), new Set(), false, []);
    marks = out.marks;
    return Object.fromEntries(out.items.map((x) => [x.to.run, x.v]));
  };
  runner(h, { runs, automations: autos });
  const living = await look();
  runner(h, { on: false, at: Date.now() - 600000, runs, automations: autos });
  const off = await look();
  assert.deepEqual([Object.keys(off).length, Object.keys(living).length], [2, 1]);
  assert.deepEqual(Object.entries(living).map(([k]) => off[k]), Object.values(living));
  // Back: it says of the script what the phone did, at a time of its own.
  const back = runs.map((r) => leftBehind(r, Date.now()));
  put(`${h}/.herdr/runner/automations.json`, { runs: back });
  runner(h, { runs: back, automations: autos });
  assert.equal((await look())[going], off[going]);
});
