// One case of pause-engine.test.mjs: the automations' own runner under the background runner's stand-ins, in a home of
// its own, with the clock set by the case. Scripts and checks run for real there; gh is a stand-in that answers from files.
import { mock } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setShared, shared } from "herdr";
import { Runner } from "../mods/ws-switcher/automations.js";
import { loadDefs } from "../mods/ws-switcher/defs.js";
import { pauseText, pauseTo, resumeNow, readPause, pausedNow, pauseChoices, pausedWords, PAUSED_NOTE } from "../mods/ws-switcher/pausefacts.js";
import { filesNow } from "../mods/ws-switcher/runner/poll.js";

const HOME = process.env.HOME, WS = join(HOME, ".herdr/workspaces");
const at = (s) => new Date(`2026-12-${s}`).getTime(); // "28T14:00:10", local time; the 28th is a Monday
const MIN = 60e3, HOUR = 3600e3;
let clock = false;
const set = (t) => { if (clock) mock.timers.setTime(t); else { clock = true; mock.timers.enable({ apis: ["Date"], now: t }); } };
const write = (f, text) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, text); };
const auto = (ws, name, front, body = "echo hello") => write(ws === "*" ? join(HOME, `.herdr/automations/${name}.md`) : join(WS, ws, `automations/${name}.md`), `---\n${Object.entries({ run: "shell", ...front }).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n${body}\n`);
const pauseFile = (ws) => join(WS, ws, ".paused.json");
const pause = (ws, until) => write(pauseFile(ws), pauseText(pauseTo(existsSync(pauseFile(ws)) ? readPause(readFileSync(pauseFile(ws), "utf8")) : null, until, Date.now())));
const resume = (ws) => write(pauseFile(ws), pauseText(resumeNow(readPause(readFileSync(pauseFile(ws), "utf8")), Date.now())));
for (const ws of ["acme", "blog"]) {
  mkdirSync(join(HOME, "work", ws), { recursive: true });
  write(join(WS, ws, "workspace.jsonc"), JSON.stringify({ name: ws, root: `~/work/${ws}`, folders: [] }));
}

// A runner as it starts: load() reads the files, step(t) is a tick at that moment with all it set off finished.
async function runner({ on = () => true } = {}) {
  const jobs = new Set(), cx = { notify() {}, spawn(f) { const p = Promise.resolve(f(cx)).finally(() => jobs.delete(p)); jobs.add(p); } };
  const r = new Runner({ featureOn: (k) => (k === "automations" ? on() : true), presetsFor: () => [], automationSetting: () => 2 });
  r.watchFiles = () => {}; // its watch never ends: the case says what changed (filesSeen)
  const settle = async () => { for (let i = 0; i < 3; i++) { while (jobs.size) await Promise.all(jobs); await new Promise((ok) => setImmediate(ok)); } await r.store.turn; };
  const load = async () => {
    setShared("workspaces.defs", await loadDefs());
    if (!r.restored) await r.load(cx);
    for (const [ws, autos] of Object.entries(r.list)) for (const a of autos) { r.state.allowed[r.akey(ws, a)] = a.check; r.state.allowedScripts[r.akey(ws, a)] = a.body; }
    await r.load(cx); await settle();
  };
  const step = async (t) => { if (t) set(t); r.tick(cx); await settle(); };
  // Every half minute up to t, as a window left open.
  const until = async (t) => { while (Date.now() + 30e3 < t) await step(Date.now() + 30e3); await step(t); };
  const ran = (name, ws = "acme") => r.state.runs.filter((x) => x.ws === ws && x.name === name && x.status === "started").length;
  const next = (name, ws = "acme") => shared("workspaces.automations")[ws].find((a) => a.name === name).next;
  await load();
  return { r, cx, load, step, until, ran, next, settle, notes: (name) => r.state.runs.filter((x) => x.name === name).map((x) => `${x.status}: ${x.note ?? ""}`) };
}
const paused = async (e, ws, until) => { pause(ws, until); await e.load(); };
const resumed = async (e, ws) => { resume(ws); await e.load(); };

const CASES = {
  async "only the paused workspace is held"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:05" }); auto("blog", "clock", { when: "daily 14:05" }); auto("*", "shared", { when: "daily 14:05" });
    const e = await runner();
    await paused(e, "acme", null);
    await e.until(at("28T14:06:00"));
    assert.deepEqual([e.ran("clock"), e.ran("shared"), e.ran("clock", "blog"), e.ran("shared", "blog")], [0, 0, 1, 1]);
  },
  async "no check runs"() {
    set(at("28T14:00:10"));
    auto("acme", "checked", { when: "every 1m", check: `echo x >> ${HOME}/checks; date +%s%N` });
    const e = await runner();
    await e.until(at("28T14:02:00"));
    const before = readFileSync(join(HOME, "checks"), "utf8");
    assert.ok(before.length > 0);
    await paused(e, "acme", null);
    await e.until(at("28T14:20:00"));
    assert.equal(readFileSync(join(HOME, "checks"), "utf8"), before);
  },
  async "cards, files, agents and followers set nothing off, during it or after it"() {
    set(at("28T14:00:10"));
    auto("acme", "card", { when: "task enters review" }); auto("acme", "files", { when: "files inbox" });
    auto("acme", "hand", { when: "link" }); auto("acme", "after", { when: "automation done hand" });
    write(join(WS, "acme/tasks/a.md"), "---\nid: A-1\ntitle: One\nstatus: todo\n---\n"); write(join(HOME, "work/acme/inbox/a.txt"), "a");
    const e = await runner(), inbox = join(HOME, "work/acme/inbox");
    const move = async (to) => { write(join(WS, "acme/tasks/a.md"), `---\nid: A-1\ntitle: One\nstatus: ${to}\n---\n`); e.r.boardCheck("acme", e.cx); await e.settle(); };
    await paused(e, "acme", null);
    await move("review");
    e.r.filesSeen(inbox, [join(inbox, "a.txt")]);
    await e.until(at("28T14:02:00"));
    // Run now starts one; the one waiting on it stays.
    e.r.fire(e.cx, "acme", e.r.find("acme", "hand"), "Started by hand", {}, { manual: true }); await e.settle();
    assert.deepEqual([e.ran("hand"), e.ran("after"), e.ran("card"), e.ran("files")], [1, 0, 0, 0]);
    await resumed(e, "acme");
    await e.until(at("28T14:04:00"));
    assert.deepEqual([e.ran("after"), e.ran("card"), e.ran("files")], [0, 0, 0]);
    await move("todo"); await move("review");
    e.r.filesSeen(inbox, [join(inbox, "a.txt")]);
    await e.until(at("28T14:06:00"));
    e.r.fire(e.cx, "acme", e.r.find("acme", "hand"), "Started by hand", {}, { manual: true }); await e.settle();
    assert.deepEqual([e.ran("after"), e.ran("card"), e.ran("files")], [1, 1, 1]);
  },
  async "an agent that finishes sets nothing off"() {
    set(at("28T14:00:10"));
    auto("acme", "agent", { when: "agent done" });
    const e = await runner(), fired = [], fire = e.r.fire.bind(e.r);
    e.r.fire = (cx, ws, a, why, vars, how) => { fired.push(a.name); fire(cx, ws, a, why, vars, how); };
    await paused(e, "acme", null);
    fire(e.cx, "acme", e.r.find("acme", "agent"), "Claude finished", {}, { key: "t1" }); await e.settle();
    assert.equal(e.ran("agent"), 0);
    await resumed(e, "acme");
    fire(e.cx, "acme", e.r.find("acme", "agent"), "Claude finished", {}, { key: "t1" }); await e.settle();
    assert.equal(e.ran("agent"), 1);
  },
  async "a pause with a time ends by itself, and what came due in it doesn't run late"() {
    set(at("28T14:00:10"));
    auto("acme", "in", { when: "daily 14:30" }); auto("acme", "end", { when: "daily 15:00" }); auto("acme", "every", { when: "every 20m" });
    const e = await runner();
    await e.until(at("28T14:05:00"));
    await paused(e, "acme", at("28T15:00:00"));
    assert.deepEqual([e.next("in"), e.next("end"), e.next("every")], [at("29T14:30:00"), at("28T15:00:00"), at("28T15:20:00")]);
    await e.until(at("28T14:59:59"));
    assert.deepEqual([e.ran("in"), e.ran("end"), e.ran("every")], [0, 0, 0]);
    await e.until(at("28T15:00:30"));
    assert.deepEqual([e.ran("in"), e.ran("end"), e.ran("every")], [0, 1, 0]);
    await e.until(at("28T15:19:30"));
    assert.equal(e.ran("every"), 0);
    await e.until(at("28T15:21:00"));
    assert.deepEqual([e.ran("in"), e.ran("every")], [0, 1]);
  },
  async "Resume ends one without an end, and files are as they were"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:30" }); auto("acme", "off", { when: "daily 14:40", enabled: false }); auto("acme", "flipped", { when: "daily 14:40" });
    const file = (n) => join(WS, `acme/automations/${n}.md`), was = ["clock", "off"].map((n) => readFileSync(file(n), "utf8"));
    const e = await runner();
    await paused(e, "acme", null);
    assert.deepEqual([e.next("clock"), e.next("off")], [null, null]);
    auto("acme", "flipped", { when: "daily 14:40", enabled: false }); auto("acme", "added", { when: "daily 14:40" }); await e.load();
    await e.until(at("28T14:35:00"));
    await resumed(e, "acme");
    await e.until(at("28T14:41:00"));
    assert.deepEqual([e.ran("clock"), e.ran("off"), e.ran("flipped"), e.ran("added")], [0, 0, 0, 1]);
    assert.deepEqual(["clock", "off"].map((n) => readFileSync(file(n), "utf8")), was);
    assert.equal(e.next("clock"), at("29T14:30:00"));
  },
  async "closed over the pause's end: over at the next start, and nothing from it runs late"() {
    set(at("28T14:00:10"));
    auto("acme", "in", { when: "daily 14:30" }); auto("acme", "after", { when: "daily 15:30" }); auto("acme", "always", { when: "daily 14:30", missed: "always" }); auto("blog", "in", { when: "daily 14:30" });
    const a = await runner(); await a.step(at("28T14:01:00"));
    await paused(a, "acme", at("28T15:00:00"));
    set(at("28T16:00:10"));
    const e = await runner();
    await e.step();
    assert.deepEqual([e.ran("in"), e.ran("always"), e.ran("after"), e.ran("in", "blog")], [0, 0, 1, 1]);
  },
  async "asleep over the end: the same"() {
    set(at("28T14:00:10"));
    auto("acme", "in", { when: "daily 14:30" }); auto("acme", "after", { when: "daily 15:30" }); auto("acme", "wake", { when: "wake" });
    const e = await runner(); await e.step();
    await paused(e, "acme", at("28T15:00:00"));
    await e.step(at("28T14:10:00"));
    await e.step(at("28T16:00:10")); await e.step(at("28T16:00:11"));
    assert.deepEqual([e.ran("in"), e.ran("after"), e.ran("wake")], [0, 1, 1]);
  },
  async "a restart, or the other runner taking over, keeps it with the same end"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:30" }); auto("acme", "start", { when: "startup" });
    const a = await runner(); await a.step();
    const started = a.ran("start");
    await paused(a, "acme", at("28T15:00:00"));
    set(at("28T14:20:10"));
    const e = await runner();
    await e.until(at("28T14:31:00"));
    assert.deepEqual([e.ran("clock"), e.ran("start") - started, e.r.pauseOf("acme").until], [0, 0, at("28T15:00:00")]);
  },
  async "a one-time one whose time falls in it doesn't run, stays on and says so"() {
    set(at("28T14:00:10"));
    auto("acme", "once", { when: "once 2026-12-28 14:30" });
    const e = await runner(), file = join(WS, "acme/automations/once.md"), was = readFileSync(file, "utf8");
    await paused(e, "acme", at("28T15:00:00"));
    assert.equal(e.next("once"), null);
    await e.until(at("28T15:05:00"));
    const a = shared("workspaces.automations").acme[0];
    assert.deepEqual([e.ran("once"), a.enabled, a.warning], [0, true, "Its time has passed and it didn't run. Change the date, or use Run now."]);
    assert.equal(readFileSync(file, "utf8"), was);
  },
  async "one under way finishes, and one waiting its turn is skipped and says why"() {
    set(at("28T14:00:10"));
    for (let i = 1; i <= 4; i++) auto("acme", `slow${i}`, { when: "link" }, `while [ ! -f ${HOME}/go ]; do sleep 0.05; done; echo done`);
    auto("acme", "waits", { when: "every 1m", check: "echo news" });
    const e = await runner();
    for (let i = 1; i <= 4; i++) e.r.fire(e.cx, "acme", e.r.find("acme", `slow${i}`), "Started by hand", {}, { manual: true });
    const wait = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(ok()); };
    await wait(() => e.r.state.runs.filter((x) => x.status === "running").length === 4);
    set(at("28T14:01:30")); e.r.tick(e.cx);
    await wait(() => e.r.state.runs.some((x) => x.name === "waits" && x.status === "queued"));
    pause("acme", null); setShared("workspaces.defs", await loadDefs());
    e.r.tick(e.cx);
    assert.deepEqual(e.notes("waits"), [`skipped: ${PAUSED_NOTE}`]);
    write(join(HOME, "go"), ""); await e.settle();
    assert.deepEqual([1, 2, 3, 4].map((i) => e.r.state.runs.find((x) => x.name === `slow${i}`).outcome), ["done", "done", "done", "done"]);
    // What its check printed, which nobody got to see, is news again after the pause.
    await resumed(e, "acme"); await e.until(at("28T14:04:00"));
    assert.equal(e.ran("waits"), 1);
  },
  async "a pause made a moment ago holds before its file has been read"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:01" });
    const e = await runner(); await e.step();
    pause("acme", null);
    await e.step(at("28T14:01:00"));
    assert.deepEqual(e.notes("clock"), [`skipped: ${PAUSED_NOTE}`]);
    assert.equal(e.r.state.last["acme/clock"], undefined);
  },
  async "GitHub: what happened in the pause sets nothing off, what happened after it does"() {
    set(at("28T14:00:10"));
    const iso = (t) => new Date(t).toISOString(), gh = join(HOME, "gh"), bin = join(HOME, "bin");
    mkdirSync(gh, { recursive: true }); mkdirSync(bin, { recursive: true });
    write(join(bin, "gh"), `#!/bin/sh\ncase "$2" in user) echo sam ;; *pulls*) cat ${gh}/pulls ;; *labels*|*state=open*) cat ${gh}/open ;; *) cat ${gh}/issues ;; esac\n`); chmodSync(join(bin, "gh"), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    const say = (issues, pulls, open) => { write(join(gh, "issues"), JSON.stringify(issues)); write(join(gh, "pulls"), JSON.stringify(pulls)); write(join(gh, "open"), JSON.stringify(open)); };
    const issue = (n, t) => ({ number: n, title: `i${n}`, created_at: iso(t), labels: [] }), pull = (n, t) => ({ number: n, title: `p${n}`, merged_at: iso(t) }), bug = (n) => ({ number: n, title: `b${n}`, labels: [{ name: "bug" }] });
    auto("acme", "opened", { when: "github acme/api issue opened" }); auto("acme", "merged", { when: "github acme/api pr merged" }); auto("acme", "label", { when: "github acme/api issue labeled:bug" });
    auto("blog", "opened", { when: "github acme/api issue opened" });
    const t0 = at("28T13:00:00");
    say([issue(1, t0)], [pull(1, t0)], [bug(1)]);
    const a = await runner(); await a.step(); await a.step();
    // Seen while it's paused.
    await paused(a, "acme", at("28T15:00:00"));
    say([issue(2, at("28T14:10:00")), issue(1, t0)], [pull(2, at("28T14:10:00")), pull(1, t0)], [bug(1), bug(2)]);
    await a.until(at("28T14:20:00"));
    assert.deepEqual([a.ran("opened"), a.ran("merged"), a.ran("label"), a.ran("opened", "blog")], [0, 0, 0, 1]);
    // Closed over the end: 3 is from the pause, 4 from after it. A label has no time, so the first look only notes it.
    say([issue(4, at("28T15:30:00")), issue(3, at("28T14:40:00")), issue(1, t0)], [pull(4, at("28T15:30:00")), pull(3, at("28T14:40:00"))], [bug(1), bug(2), bug(3)]);
    set(at("28T16:00:10"));
    const e = await runner(); await e.step(); await e.step();
    assert.deepEqual([e.ran("opened"), e.ran("merged"), e.ran("label")], [1, 1, 0]);
    assert.match(e.r.state.runs.find((x) => x.name === "opened" && x.ws === "acme").why, /#4/);
    say([issue(4, at("28T15:30:00"))], [pull(4, at("28T15:30:00"))], [bug(1), bug(2), bug(3), bug(5)]);
    await e.until(at("28T16:05:00"));
    assert.equal(e.ran("label"), 1);
  },
  async "GitHub: one kind of look that always fails doesn't hold back the others after a pause"() {
    set(at("28T14:00:10"));
    const bin = join(HOME, "bin"), open = join(HOME, "open"), asks = join(HOME, "asks"), bug = (n) => ({ number: n, title: `b${n}`, labels: [{ name: "bug" }] });
    write(join(bin, "gh"), `#!/bin/sh\ncase "$1 $2" in "api user") echo sam ;; repo*) echo main ;; *actions*) echo 'HTTP 403' >&2; exit 1 ;; *search*) cat ${asks} ;; *) cat ${open} ;; esac\n`); chmodSync(join(bin, "gh"), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    const say = (...n) => { write(open, JSON.stringify(n.map(bug))); write(asks, JSON.stringify({ items: n.map((x) => ({ number: x, title: "r", pull_request: {} })) })); };
    auto("acme", "label", { when: "github acme/api issue labeled:bug" }); auto("acme", "ask", { when: "github acme/api pr review-requested" }); auto("acme", "ci", { when: "github acme/api ci failed" });
    say(1);
    const e = await runner(); await e.step(); await e.step();
    await paused(e, "acme", null); await e.until(at("28T14:05:00")); say(1, 2); await e.until(at("28T14:08:00")); await resumed(e, "acme");
    await e.until(at("28T14:11:00"));
    assert.deepEqual([e.ran("label"), e.ran("ask")], [0, 0]);
    say(1, 2, 3); await e.until(at("28T14:15:00"));
    assert.deepEqual([e.ran("label"), e.ran("ask")], [1, 1]);
    say(1, 2, 3, 4); await e.until(at("28T18:00:00"));
    assert.deepEqual([e.ran("label"), e.ran("ask")], [2, 2]);
  },
  async "paused while a start looks at its account: no tab opens, and a one-time one stays on"() {
    set(at("28T14:00:10"));
    auto("acme", "agent", { when: "daily 14:01", run: "agent", agent: "claude" }, "Do it."); auto("acme", "once", { when: "once 2026-12-28 14:01", run: "agent", agent: "claude" }, "Do it.");
    const e = await runner(), opened = [], was = readFileSync(join(WS, "acme/automations/once.md"), "utf8");
    e.r.h.open = async (ws, name) => { opened.push(name); return { terminal: "t1", tab: "b1", space: "s1" }; };
    e.r.authLook = async () => { pause("acme", null); return { go: true }; };
    await e.step(at("28T14:01:00"));
    assert.deepEqual([opened, e.notes("agent"), e.notes("once")], [[], [`skipped: ${PAUSED_NOTE}`], [`skipped: ${PAUSED_NOTE}`]]);
    assert.equal(readFileSync(join(WS, "acme/automations/once.md"), "utf8"), was);
  },
  async "a queued one stopped by a pause not read yet: its check's news is news again after it"() {
    set(at("28T14:00:10"));
    for (let i = 1; i <= 4; i++) auto("acme", `slow${i}`, { when: "link" }, `while [ ! -f ${HOME}/go ]; do sleep 0.05; done`);
    auto("acme", "waits", { when: "every 1m", check: "echo news" });
    const e = await runner(), wait = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(ok()); };
    for (let i = 1; i <= 4; i++) e.r.fire(e.cx, "acme", e.r.find("acme", `slow${i}`), "Started by hand", {}, { manual: true });
    await wait(() => e.r.state.runs.filter((x) => x.status === "running").length === 4);
    set(at("28T14:01:30")); e.r.tick(e.cx);
    await wait(() => e.r.state.runs.some((x) => x.name === "waits" && x.status === "queued"));
    pause("acme", null); write(join(HOME, "go"), ""); await e.settle();
    await e.step();
    assert.deepEqual(e.notes("waits"), [`skipped: ${PAUSED_NOTE}`]);
    await e.load(); await resumed(e, "acme"); await e.until(at("28T14:04:00"));
    assert.equal(e.ran("waits"), 1);
  },
  async "missed before the pause and found in it: skipped, and the runs say so"() {
    set(at("28T13:00:10"));
    auto("acme", "clock", { when: "daily 13:30" });
    const a = await runner(); await a.step(at("28T13:01:00"));
    set(at("28T14:00:00")); pause("acme", at("28T15:00:00"));
    set(at("28T14:15:10"));
    const e = await runner(); await e.until(at("28T15:30:00"));
    assert.equal(e.ran("clock"), 0);
    assert.deepEqual(e.notes("clock"), [`skipped: ${PAUSED_NOTE}`]);
  },
  async "two pauses while it's closed: nothing from either runs late"() {
    set(at("28T13:00:10"));
    auto("acme", "first", { when: "daily 14:30" }); auto("acme", "between", { when: "daily 15:30" }); auto("acme", "second", { when: "daily 16:15" });
    const a = await runner(); await a.step(at("28T13:01:00"));
    set(at("28T14:00:00")); pause("acme", at("28T15:00:00"));
    set(at("28T16:00:00")); pause("acme", at("28T16:30:00"));
    set(at("28T17:00:10"));
    const e = await runner(); await e.step();
    assert.deepEqual([e.ran("first"), e.ran("between"), e.ran("second")], [0, 1, 0]);
  },
  async "a second pause leaves one that wasn't due in it where it was"() {
    set(at("28T12:30:10"));
    auto("acme", "every", { when: "every 2h" });
    const e = await runner(); await e.step();
    set(at("28T14:00:00")); await paused(e, "acme", at("28T15:00:00"));
    assert.equal(e.next("every"), at("28T17:00:00")); // due 14:30, in it
    set(at("28T16:00:00")); await paused(e, "acme", at("28T16:05:00"));
    assert.equal(e.next("every"), at("28T17:00:00"));
    await e.step(at("28T16:06:00")); await e.step(at("28T16:59:00"));
    assert.equal(e.ran("every"), 0);
    await e.step(at("28T17:00:30"));
    assert.equal(e.ran("every"), 1);
  },
  async "a pause file that can't be opened holds too"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:05" }); pause("acme", null); chmodSync(pauseFile("acme"), 0);
    const e = await runner(); await e.until(at("28T14:06:00"));
    assert.deepEqual([e.ran("clock"), e.r.pauseOf("acme").broken], process.getuid?.() === 0 ? [0, undefined] : [0, true]);
  },
  async "off in Settings > Features too: nothing starts until both are over"() {
    set(at("28T14:00:10"));
    let on = false;
    auto("acme", "clock", { when: "daily 14:10,14:20,14:30" });
    const e = await runner({ on: () => on });
    await paused(e, "acme", null);
    on = true; await e.until(at("28T14:11:00")); assert.equal(e.ran("clock"), 0);
    on = false; await e.step(); await resumed(e, "acme"); await e.until(at("28T14:21:00")); assert.equal(e.ran("clock"), 0);
    on = true; await e.until(at("28T14:31:00")); assert.equal(e.ran("clock"), 1);
  },
  async "a pause that can't be read holds that workspace only, says so once, and Resume ends it"() {
    set(at("28T14:00:10"));
    auto("acme", "clock", { when: "daily 14:05,14:15" }); auto("blog", "clock", { when: "daily 14:05" });
    write(pauseFile("acme"), "{ half a fi"); mkdirSync(join(WS, "gone"), { recursive: true }); write(pauseFile("gone"), "nonsense");
    const said = [], log = console.log; console.log = (...x) => said.push(x.join(" "));
    try {
      const e = await runner();
      await e.until(at("28T14:06:00")); await e.load();
      assert.deepEqual([e.ran("clock"), e.ran("clock", "blog")], [0, 1]);
      assert.equal(said.filter((x) => x.includes("acme/.paused.json can't be read")).length, 1);
      await resumed(e, "acme"); await e.until(at("28T14:16:00"));
      assert.equal(e.ran("clock"), 1);
    } finally { console.log = log; }
  },
  async "the minute's look sees a pause its watch missed"() {
    set(at("28T14:00:10"));
    const before = await filesNow(WS, join(HOME, ".herdr/automations"));
    pause("acme", null);
    const now = await filesNow(WS, join(HOME, ".herdr/automations"));
    assert.notEqual(now, before);
    rmSync(pauseFile("acme"));
    assert.equal(await filesNow(WS, join(HOME, ".herdr/automations")), before);
  },
  async "the choices and the words"() {
    const ends = (t) => pauseChoices(t).map((c) => [c.label, c.until && new Date(c.until).toString().slice(0, 21)]);
    assert.deepEqual(ends(at("28T14:40:23")), [["For 1 hour", "Mon Dec 28 2026 15:40"], ["Until tomorrow morning", "Tue Dec 29 2026 06:00"], ["Until I resume", null]]);
    assert.equal(ends(at("28T00:30:00"))[1].join(), "Until this morning,Mon Dec 28 2026 06:00");
    assert.equal(ends(at("28T06:00:00"))[1].join(), "Until tomorrow morning,Tue Dec 29 2026 06:00");
    const now = at("28T14:40:23"), first = pauseTo(null, at("28T15:40:00"), now), again = pauseTo(first, null, now + 5 * MIN);
    assert.deepEqual(again, { from: now, until: null }); // one pause, the newer end
    assert.deepEqual([pausedWords(first, now), pausedWords(again, now), pausedWords(pauseTo(null, at("29T06:00:00"), now), now)], ["Paused until 15:40", "Paused until you resume", "Paused until Tue 06:00"]);
    assert.deepEqual([pausedNow(first, first.until - 1), pausedNow(first, first.until), pausedNow(null, now)], [true, false, false]);
    assert.deepEqual(resumeNow(first, first.until + HOUR), first); // ended by itself: its end stays
    let p = null;
    for (let i = 0; i < 30; i++) p = pauseTo(p, now + i * HOUR + MIN, now + i * HOUR);
    assert.equal(p.past.length, 40); // the last 20 that are over
    assert.deepEqual(readPause(pauseText(p)), p);
    assert.equal(readPause('{"from":1,"until":2,"past":[1]}').broken, true);
  },
};

if (process.argv[2] === "--list") console.log(JSON.stringify(Object.keys(CASES)));
else { await CASES[process.argv[2]](); console.log("done"); process.exit(0); }
