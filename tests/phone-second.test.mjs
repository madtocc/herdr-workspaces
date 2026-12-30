// A phone asks another agent for a second opinion (phone/handing.js, `do second`): who can give one, what it's started with, and that nothing starts
// without the box. A stand-in engine and a made-up home each. What the box itself holds is in phone-boxed.test.mjs.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, until, wait } from "./phone-start-world.mjs";
import { id, put, world } from "./phone-handing-world.mjs";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";
import { secondOpinionPrompt } from "../mods/ws-history/menufacts.js";
import { how } from "../mods/ws-switcher/phone/boxed.js";

const MAC = process.platform === "darwin" ? {} : { skip: "macOS's box" }, ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const A = `claude:${id(1)}`, B = `codex:${id(2)}`, no = (why) => ({ is: "no", why }), said = ({ n: _n, ...r }) => r;
async function claude(o = {}) { const w = await world(o); ends.push(() => w.stop()); const c = w.conv(A), t = await w.session(c, o); return { w, c, t, of: w.of(t, c) }; }
// The signed text of one, by a page or one that's asked for now.
const text = (w, page, { who = page.second.pick, ...more } = {}) => w.text("second", { ...page, hand: page.second }, { who, ...more });
const second = async (w, a, more) => w.send(text(w, a.state ? a : await w.page(a), more));
// The command as it stands in the box, and the box in front of it.
function parts(run) {
  const { argv } = run, at = argv.indexOf("OSC7577_TOKEN") + 1;
  return { box: argv.slice(argv.indexOf("/usr/bin/sandbox-exec"), at), cmd: argv.slice(at) };
}
const preset = (w, name, command) => put(`${w.h}/.herdr/workspaces/acme/agents/${name}.md`, `---\ncommand: ${command}\n---\nRead it.\n`);

describe("a second opinion from a phone", { concurrency: 4, ...MAC }, () => {

test("the page: only those that can be held, Codex as one that never asks, and another program than the first one's is picked", async () => {
  const { w, of } = await claude(), p = await w.page(of), s = p.second, row = (who) => s.who.find((r) => r.who === who);
  assert.deepEqual([s.pick, s.who.map((r) => r.who)], ["agent codex", ["agent claude", "agent codex", "agent pi", "own reviewer"]], "neither Antigravity nor OpenCode");
  assert.deepEqual([row("agent codex").asks, row("agent codex").sign, row("agent claude").asks, row("agent claude").sign], ["never", true, "yes", false]);
  assert.ok(s.who.every((r) => r.task === "first" && r.pics === false && r.sum === p.hand.who.find((x) => x.who === r.who).sum));
  assert.ok(s.seen !== p.hand.seen && s.seen !== p.fork.seen);
  assert.ok(!JSON.stringify(p).includes(w.h), "no path");
  assert.deepEqual(await w.page(of), p);
  w.share({ "new-menu.agents": { "": [{ key: "claude", name: "Claude Code", installed: true, run: ["herdr-ws-agent", "claude"] }] } });
  preset(w, "second-opinion", "claude --model opus");
  assert.equal((await w.page(of)).second.pick, "own second-opinion", "with no other program the preset for it");
});

test("it stands under the first one, in the box, with the window's own words, and nowhere as a tab", async () => {
  const { w, c, t, of } = await claude();
  await w.spaces({ sp1: ["acme", w.acme] });
  const r = await second(w, of, { task: "  Is the list right?\n" }), run = w.e.runs.at(-1), { box, cmd } = parts(run);
  assert.equal(r.is, "in");
  assert.deepEqual([run.keep, /exec "\$0"/.test(run.argv[2]), run.argv[2].includes("[herdr-exit:")], [false, false, true], "the engine doesn't bring it back, and no shell stays when it ends");
  assert.deepEqual(box.slice(-3), ["/usr/bin/env", "-u", "OSC7577_TOKEN"]);
  assert.deepEqual([run.parent, "no_parent" in run, run.cwd, run.keep, Object.keys(run.labels).filter((k) => !k.startsWith("ws.phone")), startOf(run.labels).name], [t.address, false, w.acme, false, [], "Codex"]);
  assert.equal(w.message(r.n), secondOpinionPrompt({ name: "Claude Code", program: "Claude Code", address: t.address, file: w.fileOf(c), cwd: w.acme }, "Is the list right?"));
  assert.ok(box.includes(`HOME=${w.h}`));
  assert.deepEqual(cmd, ["herdr-ws-agent", "--task-file", `${w.m.dir}/tasks/${ANN.id}-${r.n}`, "codex", "-s", "danger-full-access", "--no-daemon"]);
  assert.ok(!run.argv.join("\n").includes("Is the list"));
  const mine = await until(async () => (await w.m.ask(w.l, "sessions", { ws: "acme" }), w.m.reads.sessions.by.get("acme").find((x) => x.id === r.session)));
  assert.equal(mine.parent, t.address, "on the phone it's under the first one, in its workspace");
  await w.over();
  assert.deepEqual(w.m.went.map(([, , x]) => x.text), ["  Is the list right?\n"]);
  assert.deepEqual(w.m.file().trim().split("\n").map(JSON.parse).find((x) => x.look).look, { what: "second", on: "Codex", how: "acme" });
  assert.ok(!/Is the list|Kitchen/.test(w.m.file()) && !w.m.file().includes(w.h) && !w.m.logs.join("\n").includes(w.h));
});

test("the folders to shut are those of the workspace as they are at the start", async () => {
  const { w, of } = await claude(), away = `${w.h}/.projects/web`;
  fs.mkdirSync(away, { recursive: true });
  put(`${w.h}/.herdr/workspaces/acme/workspace.jsonc`, { name: "Acme", root: w.acme, folders: [away] });
  await until(async () => { await w.m.ask(w.l, "sessions"); return w.m.reads.files.fence.known("acme")?.places.some((p) => p.at === away); });
  assert.equal((await second(w, of)).is, "in");
  assert.ok(parts(w.e.runs.at(-1)).box.includes(`W0=${away}`));
});

test("Codex never asks in there, so it takes a signature, whatever its command says of a sandbox", async () => {
  const { w, of } = await claude();
  for (const [name, own] of [["one", "codex -s workspace-write -a on-request"], ["two", "codex --sandbox=read-only"], ["three", "codex -c sandbox_mode=read-only -m gpt-x"]]) {
    preset(w, name, own);
    const p = await w.page(of), a = text(w, p, { who: `own ${name}` }), row = p.second.who.find((r) => r.who === `own ${name}`);
    assert.deepEqual([row.asks, row.sign], ["never", true]);
    assert.deepEqual(said(await w.send(a, { sig: undefined })), no("signature"));
    assert.deepEqual(said(await w.send(text(w, p, { who: `own ${name}`, asks: "yes" }), { sig: undefined })), no("changed"), "a text that says it asks");
    assert.equal((await w.send(a)).is, "in");
    const { cmd } = parts(w.e.runs.at(-1)), its = cmd.slice(cmd.indexOf("codex"));
    assert.deepEqual([its.slice(0, 4), its.some((x) => /workspace-write|read-only|sandbox/.test(x)), cmd.includes("--instructions")], [["codex", "-s", "danger-full-access", "--no-daemon"], false, true]);
  }
  assert.ok(parts(w.e.runs.at(-1)).cmd.includes("gpt-x"));
});

test("the model and the effort that were picked and signed are those it runs on", async () => {
  const { w, of } = await claude(), p = await w.page(of), row = p.second.who.find((r) => r.who === "agent claude"), model = row.models.at(-1), effort = row.efforts.at(-1);
  assert.ok(model && effort);
  assert.equal((await second(w, p, { who: "agent claude", model, effort })).is, "in");
  const { cmd } = parts(w.e.runs.at(-1));
  assert.deepEqual([cmd[cmd.indexOf("--model") + 1], cmd[cmd.indexOf("--effort") + 1]], [model, effort]);
});

test("Claude Code with a sandbox of its own switched on isn't offered: no command would run in there", async () => {
  const ON = { sandbox: { enabled: true } }, has = async (w, of, who = "agent claude") => (await w.page(of)).second.who.some((r) => r.who === who);
  const { w, of } = await claude(), p = await w.page(of), own = `${w.h}/.claude/settings.json`, was = fs.readFileSync(own, "utf8"), side = `${w.h}/.claude/other.json`;
  put(side, ON); put(`${w.h}/.claude/off.json`, { sandbox: { enabled: false } });
  for (const [n, command, is] of [["one", `claude --settings '${JSON.stringify(ON)}'`, false], ["two", `claude --settings=${side}`, false], ["three", `claude --settings ${w.h}/.claude/none.json`, false], ["four", "claude --settings '{nope'", false], ["five", `claude --settings ${w.h}/.claude/off.json`, true], ["six", `env CLAUDE_CONFIG_DIR=${w.h}/x claude`, false], ["seven", `claude -- --settings ${side}`, true]]) {
    preset(w, n, command);
    assert.equal(await has(w, of, `own ${n}`), is, command);
  }
  for (const file of [own, `${w.acme}/.claude/settings.json`, `${w.acme}/.claude/settings.local.json`]) {
    for (const text of [ON, "{ nope"]) {
      put(file, text);
      assert.equal(await has(w, of), false, file);
      assert.deepEqual(said(await second(w, p, { who: "agent claude" })), no("who"));
    }
    if (file === own) put(own, was); else fs.rmSync(file);
    assert.equal(await has(w, of), true);
  }
  // Switched on while the start reads.
  const { starts } = w.m, { all } = starts, q = await w.page(of);
  let once = false;
  starts.all = async function (...a) { const r = await all.apply(this, a); if (!once) { once = true; setTimeout(() => put(own, ON), 0); await wait(30); } return r; };
  assert.deepEqual([said(await second(w, q, { who: "agent claude" })), w.e.runs.length], [no("who"), 0]);
});

test("the person's shell names another home folder, or an agent's own folder that would be shut: there's no box", async () => {
  const env = (home, claude = null, codex = null) => `hello\n__herdr_ws_env__=${home}\n__herdr_ws_env__${claude ? `=${claude}` : ""}\n__herdr_ws_env__${codex ? `=${codex}` : ""}\n`;
  for (const [what, is, say] of [["its own", true, (h) => env(h)], ["another home", false, () => env("/tmp")], ["Claude's in the work", false, (h) => env(h, `${h}/work/acme/claude`)], ["Codex' in the home folder", false, (h) => env(h, null, `${h}/codex-work`)], ["Claude's behind a dot", true, (h) => env(h, `${h}/.claude-work`)]]) {
    const w = await world();
    ends.push(() => w.stop());
    w.e.shell = () => say(w.h);
    const c = w.conv(A), t = await w.session(c), { second: s } = await w.page(w.of(t, c));
    assert.equal(Boolean(s.who), is, what);
    if (!is) assert.deepEqual(s, { why: "box" }, what);
  }
  // An account of the person's: its folder may be a link into the work.
  const { w, of } = await claude();
  fs.mkdirSync(`${w.h}/.herdr/accounts/claude`, { recursive: true });
  fs.symlinkSync(w.acme, `${w.h}/.herdr/accounts/claude/work`);
  assert.deepEqual((await w.page(of)).second, { why: "box" });
});

test("while it lives there's no fork of it, which would have no box; of another helper there is", async () => {
  const { w, of } = await claude(), r = await second(w, of, { who: "agent claude" }), it = w.e.terminals.get(r.session), c = w.conv(`claude:${id(5)}`);
  await w.over();
  it.foreground = { ...it.foreground, name: "claude" };
  w.e.tell("foreground", it.address, it.foreground);
  w.holds(it, c);
  w.e.says(it, "idle");
  const p = await until(async () => { const p = await w.page(w.of(it, c)); return p.from.endsWith(c) && p; }, 10000);
  assert.deepEqual([p.state, p.fork, p.hand.who.length > 0], ["ready", undefined, true]);
  const d = w.conv(`claude:${id(6)}`), other = await w.session(d, { parent: it.parent }), q = await w.page(w.of(other, d));
  assert.equal(q.fork.who, d);
  assert.deepEqual(said(await w.send(w.text("fork", { ...p, fork: { ...q.fork, who: c } }))), no("from"));
});

test("one that ends at once is said to have ended, also when its terminal ended with it", async () => {
  const { w, of } = await claude();
  w.e.plays = (t) => { t.screen = "it can't begin\n\n[herdr-exit:3]\n"; w.e.kills(t); };
  const r = await second(w, of);
  assert.deepEqual([r.is, r.why, r.code, r.said, w.e.runs.length], ["no", "ended", 3, "it can't begin", 1]);
  assert.ok(![...w.e.terminals.values()].some((t) => t.parent), "and it's gone");
});

test("one that can't be held isn't started when it's sent all the same", async () => {
  const { w, of } = await claude(), p = await w.page(of);
  preset(w, "away", "codex --remote ws://x");
  for (const who of ["agent antigravity", "agent grok", "own other", "own away", "own nobody"]) {
    const row = { ...p.second.who[0], who, sign: true };
    assert.deepEqual(said(await w.send(text(w, { ...p, second: { ...p.second, who: [row] } }, { who }))), no("who"), who);
  }
  w.share({ "new-menu.agents": { "": [{ key: "antigravity", name: "Antigravity", installed: true, run: ["herdr-ws-agent", "agy"] }] } });
  for (const n of ["reviewer", "away"]) fs.rmSync(`${w.h}/.herdr/workspaces/acme/agents/${n}.md`);
  assert.deepEqual((await w.page(of)).second, { why: "who" });
  assert.equal(w.e.runs.length, 0);
});

test("something else than was shown: the hand-off's words, another sum, place or folder", async () => {
  const { w, of } = await claude(), p = await w.page(of);
  for (const more of [{ seen: p.hand.seen }, { sum: "0".repeat(64) }, { place: "k3v0q8m2xw1a" }, { model: "nonesuch" }]) assert.deepEqual(said(await second(w, p, more)), no("changed"), JSON.stringify(more));
  assert.equal(w.e.runs.length, 0);
});

test("the workspace's folder is the home folder: there's no second opinion, all else is there", async () => {
  const w = await world();
  ends.push(() => w.stop());
  put(`${w.h}/.herdr/workspaces/acme/workspace.jsonc`, { name: "Acme", root: w.h });
  const c = w.conv(A, { folder: w.h }), t = await w.session(c, { cwd: w.h, drawer: "acme" }), p = await w.page(w.of(t, c));
  assert.deepEqual([p.state, p.second, p.hand.who.length > 0], ["ready", { why: "box" }, true]);
});

// --- the first one is gone ---

test("it ended before the page, before the press, and in the very moment: nothing runs", async () => {
  const { w, of, t } = await claude(), p = await w.page(of);
  await w.ends(t);
  assert.deepEqual([(await w.page(of)).second, said(await second(w, p)), w.e.runs.length], [{ why: "from" }, no("from"), 0], "its shell is in front again");
  const x = await claude(), q = await x.w.page(x.of), { starts } = x.w.m, { all } = starts;
  let once = false;
  starts.all = async function (...a) { const r = await all.apply(this, a); if (!once) { once = true; await x.w.ends(x.t, { gone: true }); } return r; };
  assert.deepEqual([said(await second(x.w, q)), once, x.w.e.runs.length], [no("from"), true, 0]);
});

test("it ends while the engine starts the helper, or seconds later: the helper is taken away again", async () => {
  for (const later of [0, 3000]) {
    const { w, of, t } = await claude({ times: { looks: 8000 } }), p = await w.page(of);
    // The engine takes one that has just ended as a parent, and ends nobody for it.
    w.e.once("run", () => { if (!later) w.e.kills(t); });
    const going = second(w, p), n = await until(() => w.e.runs.length);
    if (later) { assert.equal((await going).is, "in"); await wait(later); w.e.kills(t); }
    await w.over();
    const [run] = w.m.file().trim().split("\n").map(JSON.parse).slice(-1), it = [...w.e.terminals.values()].filter((x) => x.parent === t.address);
    assert.deepEqual([n, it, run.why ?? run.state], [1, [], "from"], `${later} ms`);
    if (!later) assert.deepEqual(said(await going), { ...no("from"), open: null });
  }
});

test("the engine doesn't know it any more: from", async () => {
  const { w, of } = await claude(), p = await w.page(of);
  w.e.run = function (_c, params, _ok, refuse) { this.runs.push(params); refuse("not_found"); };
  assert.deepEqual(said(await second(w, p)), no("from"));
});

test("without the engine all is shown, and nobody says that it ended", async () => {
  const { w, of } = await claude();
  await w.page(of);
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  const p = await w.page(of);
  assert.deepEqual([p.state, p.second.who.length > 0], ["not-running", true]);
  assert.deepEqual(said(await second(w, p)), no("engine"));
});

// --- afterwards ---

test("its conversation counts as a helper's in History, so nobody goes on with it from there", async () => {
  const { w, t, of } = await claude(), r = await second(w, of), it = w.e.terminals.get(r.session);
  assert.equal(it.parent, t.address);
  const c = w.conv(B, { title: "Look", first: "You're giving a second opinion", folder: w.acme, began: it.created_ms + 10 });
  it.foreground = { ...it.foreground, name: "codex" };
  w.e.tell("foreground", it.address, it.foreground);
  w.holds(it, c);
  w.e.says(it, "idle");
  await until(async () => { await w.m.reads.holds.look(); return w.m.reads.holds.held().some((h) => h.id === it.address && h.conv === c); }, 10000);
  await w.over();
  w.e.kills(it);
  const g = await until(async () => { const a = await w.m.ask(w.l, "goes_on", { conv: c }); return a.why !== "reading" && a; });
  assert.deepEqual([g.can, g.why], [false, "helper"]);
});
});

// One box for the whole program, so these stand alone.
describe("the box can't be put up", { ...MAC }, () => {
  const real = how.sandbox;
  after(() => { how.sandbox = real; });
  test("between the page and Start: changed, and nothing ran; then the page says it", async () => {
    const { w, of } = await claude(), p = await w.page(of), gone = `${w.h}/sandbox-exec`, a = text(w, p);
    // The same words, and it can't be put up any more.
    fs.writeFileSync(gone, `#!/bin/sh\n[ ! -e '${w.h}/broken' ]\n`, { mode: 0o755 });
    how.sandbox = gone;
    const q = await w.page(of);
    assert.equal(q.second.seen, p.second.seen);
    fs.writeFileSync(`${w.h}/broken`, "");
    assert.deepEqual([said(await w.send(a)), w.e.runs.length], [no("changed"), 0]);
    assert.deepEqual((await w.page(of)).second, { why: "box" });
  });
  test("nothing starts one without its box, whoever asks", async () => {
    const { w, of } = await claude(), kind = w.m.start.more.get("second"), { find } = kind;
    how.sandbox = real;
    kind.find = async (...x) => ({ ...await find(...x), box: null });
    const r = await second(w, await w.page(of)).catch((e) => e);
    assert.ok(r.is !== "in", JSON.stringify(r));
    assert.equal(w.e.runs.length, 0);
  });
});
