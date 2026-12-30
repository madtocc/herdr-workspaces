// A phone goes on with an old conversation (phone/goeson.js): each reason why it can't, what it starts, and that one
// conversation never gets two sessions, from two phones or from a phone and the Mac's window.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, MAC, PRESET, TIMES, StandIn, home, keys, mac, number, sha, until, wait } from "./phone-start-world.mjs";
import { GoesOn, openElsewhere } from "../mods/ws-switcher/phone/goeson.js";
import { placeKey } from "../mods/ws-switcher/phone/fence.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";
import { signedBy } from "../mods/ws-switcher/phone/startsig.js";
import crypto from "node:crypto";

const ONCE = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-once", import.meta.url));
const shot = (name) => fs.readFileSync(new URL(`./phone-start-screens/${name}.txt`, import.meta.url), "utf8");
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

// args: what ps says of a program, by its number.
async function world(o = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), shared = `${h}/.config/herdr-app/shared.json`, args = new Map(), kids = new Set();
  const s = JSON.parse(fs.readFileSync(shared, "utf8")), run = (key, name, program = key) => ({ key, name, installed: true, run: ["herdr-ws-agent", program] });
  s["new-menu.agents"][""] = [run("claude", "Claude Code"), run("codex", "Codex"), run("antigravity", "Antigravity", "agy"), run("pi", "Pi"), { key: "grok", name: "Grok", installed: true, run: ["grok"] }];
  fs.writeFileSync(shared, JSON.stringify(s));
  // On a busy Mac a start is still running when its answer is due: here the answer waits for what became of it.
  const m = mac(h, { ...o, times: { ...TIMES, answer: 30000, ...o.times } }), l = m.line();
  const ask = (file, words, env) => (file === "/bin/ps" ? { code: 0, out: words.at(-1).split(",").map((p) => `${p} ${args.get(Number(p)) ?? "agent"}`).join("\n") } : new Promise((done) => execFile(file, words, { env }, (x, out) => done({ code: x ? x.code : 0, out }))));
  m.start.verify = (_p, _b, sig) => (sig === "good" ? null : "signature");
  const goes = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h, log: (...a) => m.logs.push(a.join(" ")), ask });
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop(), () => { for (const k of kids) k.kill("SIGKILL"); });
  await m.ask(l, "sessions");
  await until(() => m.reads.histread.whole && !m.reads.histread.child, 20000);
  const w = {
    h, e, m, l, goes, args, kids, shared,
    // A conversation as History has it.
    conv(conv, more = {}) {
      const agent = conv.slice(0, conv.indexOf(":")), folder = more.folder ?? `${h}/work/acme`, file = more.file ?? `${h}/.${agent}/projects/x/${conv.split(":")[1]}.jsonl`;
      put(file, "");
      m.reads.ties.rows([{ conv, agent, id: conv.split(":")[1], seen: [], folders: [folder], folder, folderGone: false, title: "Kitchen", first: "Do the kitchen", last: "", said: null, model: "", branch: "", began: 1000, at: 2000, parent: null, helper: null, sub: null, totals: null, why: null, family: null, turns: [], ...more, file }], [], true);
      return conv;
    },
    // A session of an agent; holds: the conversation it says it holds.
    session(agent, { holds = null, cwd = `${h}/work/acme`, words = "" } = {}) {
      const t = e.add({ cwd, argv: [agent], labels: { "ws.drawer": path.relative(`${h}/work`, cwd).split("/")[0] } });
      t.foreground = { ...t.foreground, name: agent };
      if (words) args.set(t.foreground.pid, words);
      if (holds) w.holds(t, holds);
      e.tell("foreground", t.address, t.foreground);
      return t;
    },
    // Claude's own record of a running process.
    holds(t, conv) { put(`${h}/.claude/sessions/${t.foreground.pid}.json`, JSON.stringify({ pid: t.foreground.pid, sessionId: conv.split(":")[1], startedAt: t.created_ms + 10, cwd: t.cwd })); },
    asks: (conv, line = l) => m.ask(line, "goes_on", { conv }),
    async text(conv, { phone = ANN, ws = "acme", line = l, is = null, ...more } = {}) {
      const g = is ?? await w.asks(conv, line), n = number();
      const parts = { do: "continue", ws, who: conv, sum: g.sum, place: g.place, asks: g.asks, model: g.model ?? "-", effort: g.effort ?? "-", task: "-", pics: "-", mac: MAC, phone: phone.id, at: Date.now(), n, ...more };
      return { n, args: { ws, text: messageOf(parts).toString("base64"), ...(g.sign && { sig: "good" }) } };
    },
    async cont(conv, o = {}) { const { n, args: a } = await w.text(conv, o); return { n, ...await m.ask(o.line ?? l, "start", a, o.phone ?? ANN) }; },
    // What the launcher does with the guard, and Claude's record once it's up. Answers whether it had the conversation.
    async launch(t, conv) {
      const kid = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
      kids.add(kid);
      const code = await new Promise((done) => execFile("/bin/sh", [ONCE, "take", conv.split(":")[0], conv.split(":")[1], String(kid.pid), t.address], { env: { ...process.env, HOME: h, HERDR_WS_RESUME_DIR: `${h}/.herdr/resume`, HC_TERMINAL_SOCKET: `${h}/e.sock` } }, (x) => done(x ? x.code : 0)));
      if (code === 0) { t.kid = kid; w.holds(t, conv); e.says(t, "idle"); return true; }
      kid.kill("SIGKILL");
      e.ends(t, code, "That conversation is open already");
      return false;
    },
  };
  return w;
}
const won = { phone: 0, window: 0 };
const no = (why, open) => ({ can: false, why, ...(open !== undefined && { open }) });
const here = (t, ws = "acme") => ({ session: t.address, made: t.created_ms, ws });

describe("going on with a conversation from a phone", { concurrency: 8 }, () => {
test("it can: with the launcher's words where they're noted, else the menu's, and it says what it'll be", async () => {
  const { h, e, m, asks, conv, cont } = await world(), c = conv(`claude:${id(1)}`), file = `${h}/.herdr/workspaces/acme/agents/reviewer.md`;
  const g = await asks(c);
  assert.deepEqual({ ...g, sum: 0 }, { can: true, sum: 0, place: placeKey("acme", `${h}/work/acme`), name: "Claude Code", who: "agent", asks: g.asks, sign: g.asks !== "yes", model: null, effort: null });
  assert.equal(g.sum, sha(`${JSON.stringify(["env", "HERDR_WS_ONCE=1", "herdr-ws-agent", "claude", "--resume", id(1)])}\n-`));
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' 'claude'\n${id(1)}\t'herdr-ws-agent' '--account' 'work' '--instructions' '${file}' 'claude' '--model' 'opus' '--effort' 'high'\n`);
  const p = await asks(c);
  assert.deepEqual([p.name, p.who, p.model, p.effort, p.sum === g.sum], ["reviewer", "preset", "opus", "high", false]);
  const { n, is } = await cont(c), [r] = e.runs;
  assert.equal(is, "in");
  const copy = `${m.dir}/tasks/${ANN.id}-${n}.preset`;
  assert.deepEqual(r.argv.slice(4), ["env", "HERDR_WS_ONCE=1", "herdr-ws-agent", "--checked", copy, "--account", "work", "--instructions", file, "claude", "--model", "opus", "--effort", "high", "--resume", id(1)]);
  assert.equal(r.cwd, `${h}/work/acme`);
  assert.deepEqual([m.tasks(), m.went, m.start.last(ANN.id, "acme")], [[path.basename(copy)], [], null], "no first message, and it isn't the last start");
  assert.equal(JSON.parse(m.file().split("\n")[0]).look.what, "continue");
});

test("its preset is one of a workspace that's off: it goes on without that one's words, as the plain agent; on again as before", async () => {
  const { h, e, m, conv, asks, cont } = await world(), file = `${h}/.herdr/workspaces/shop/agents/margins.md`, c = conv(`claude:${id(1)}`), note = (line) => put(`${h}/.herdr/resume/started`, `${id(1)}\t${line}\n`);
  put(file, "---\ncommand: claude --model opus\n---\nMargins are 40 percent.\n");
  note(`'herdr-ws-agent' 'claude' '--model' 'opus'`);
  const plain = await asks(c);
  note(`'herdr-ws-agent' '--instructions' '${file}' 'claude' '--model' 'opus'`);
  const on = await asks(c);
  assert.deepEqual([on.name, on.who, on.sum !== plain.sum], ["margins", "preset", true]);
  fs.writeFileSync(`${h}/off.json`, JSON.stringify(["shop"]));
  assert.deepEqual(await asks(c), plain);
  assert.equal((await cont(c, { is: on })).why, "changed");
  // Switched off while the start reads: what was read of it doesn't count any more.
  fs.writeFileSync(`${h}/off.json`, "[]");
  assert.deepEqual(await asks(c), on);
  const { asks: real } = m.starts;
  let once = false;
  m.starts.asks = async function (...a) { const r = await real.apply(this, a); if (!once) { once = true; fs.writeFileSync(`${h}/off.json`, JSON.stringify(["shop"])); } return r; };
  assert.deepEqual([(await cont(c, { is: on })).why, once, e.runs.length], ["changed", true, 0]);
  assert.equal((await cont(c)).is, "in");
  assert.deepEqual([e.runs.at(-1).argv.slice(4), m.tasks()], [["env", "HERDR_WS_ONCE=1", "herdr-ws-agent", "claude", "--model", "opus", "--resume", id(1)], []]);
});

test("a preset that's gone: the agent's name, and the launcher goes on without it; one that's another by then is changed", async () => {
  const { h, m, l, asks, conv, text } = await world(), c = conv(`claude:${id(1)}`), file = `${h}/.herdr/workspaces/acme/agents/reviewer.md`;
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' '--instructions' '${file}' 'claude'\n`);
  const a = await text(c);
  fs.appendFileSync(file, "And more.\n");
  assert.equal((await m.ask(l, "start", a.args)).why, "changed");
  fs.rmSync(file);
  const g = await asks(c);
  assert.deepEqual([g.can, g.name, g.who], [true, "Claude Code", "agent"]);
});

test("the four agents' own words", async () => {
  const { h, e, conv, cont } = await world(), pi = `${h}/.pi/agent/sessions/x/1_${id(4)}.jsonl`;
  for (const c of [conv(`codex:${id(2)}`), conv(`agy:${id(3)}`), conv(`pi:${id(4)}`, { file: pi })]) assert.equal((await cont(c)).is, "in", c);
  assert.deepEqual(e.runs.map((r) => r.argv.slice(6)), [["herdr-ws-agent", "codex", "resume", id(2)], ["herdr-ws-agent", "agy", "--conversation", id(3)], ["herdr-ws-agent", "pi", "--session", pi]]);
});

// The same key and rules as any other start's: whose signature it is, and what's looked at once more right before the run.
const A = keys(), B = keys(), sign = (text, k = A) => crypto.sign("sha256", Buffer.from(text, "base64"), k.privateKey).toString("base64");
async function signing() {
  const w = await world(), { m, l, text } = w;
  m.phones.splice(0, 2, { ...ANN, signKey: A.signKey, face: false }, { ...BEN, signKey: B.signKey });
  m.start.verify = signedBy(m.start.book);
  const ask = (args, sig) => m.ask(l, "start", { ...args, sig });
  return { ...w, ask, async bare(c) { const { args } = await text(c); delete args.sig; return args; } };
}
test("all four go on with the phone's signature, and none without: one that never asks, and one where it can't be told", async () => {
  const { h, e, m, ask, asks, bare, conv } = await signing(), pi = `${h}/.pi/agent/sessions/x/1_${id(4)}.jsonl`;
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' 'claude' '--dangerously-skip-permissions'\n`);
  for (const [c, is] of [[conv(`claude:${id(1)}`), "never"], [conv(`codex:${id(2)}`), "unknown"], [conv(`agy:${id(3)}`), "unknown"], [conv(`pi:${id(4)}`, { file: pi }), "never"]]) {
    assert.deepEqual(await asks(c).then((g) => [g.asks, g.sign]), [is, true], c);
    const had = [m.file(), e.runs.length], a = await bare(c);
    for (const s of [undefined, null, "", sign(a.text, B), sign((await bare(c)).text)]) assert.deepEqual(await ask(a, s), { is: "no", why: "signature" }, `${c} ${s}`);
    assert.deepEqual([m.file(), e.runs.length], had, "nothing began, and the number is free");
    const sig = sign(a.text);
    assert.equal((await ask(a, sig)).is, "in", c);
    assert.equal(e.runs.length, had[1] + 1);
    await until(() => !m.start.runs.size); // its end is written down too
    const begun = m.file().trim().split("\n").map(JSON.parse).findLast((x) => x.by);
    assert.deepEqual([begun.by, begun.look], [{ text: a.text, sig }, { what: "continue", on: begun.look.on, how: null }], "in the workspace's own folder none is named");
  }
});

test("what's saved right before the run: another start's line holds nothing up; its own words, its preset or its settings do", async () => {
  const file = (h) => `${h}/.herdr/workspaces/acme/agents/reviewer.md`, line = (h, n, more = "") => `${id(n)}\t'herdr-ws-agent' '--instructions' '${file(h)}' 'claude' '--permission-mode' 'manual'${more}\n`;
  for (const [what, fn, why, agent = "claude"] of [
    ["another conversation's words", (h) => fs.appendFileSync(`${h}/.herdr/resume/started`, line(h, 9)), null],
    ["its own words", (h) => fs.appendFileSync(`${h}/.herdr/resume/started`, line(h, 1, " '--model' 'opus'")), "changed"],
    ["its preset", (h) => fs.appendFileSync(file(h), "And more.\n"), "changed"],
    ["the project's settings", (h) => put(`${h}/work/acme/.claude/settings.local.json`, '{"permissions":{"allow":["Bash"]}}'), "changed"],
    ["the + menu's command", (h) => { const f = `${h}/.config/herdr-app/shared.json`; fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('"herdr-ws-agent","codex"', '"herdr-ws-agent","codex","--search"')); }, "changed", "codex"],
  ]) {
    const { h, e, m, ask, asks, bare, conv } = await signing(), c = conv(`${agent}:${id(1)}`);
    put(`${h}/.herdr/resume/started`, line(h, 1));
    assert.equal((await asks(c)).asks, agent === "claude" ? "yes" : "unknown", what);
    const a = await bare(c), sig = agent === "claude" ? undefined : sign(a.text), stands = m.start.stands.bind(m.start);
    let looks = 0;
    m.start.stands = async (at) => { const is = await stands(at); if (!looks++) fn(h); return is; };
    const r = await ask(a, sig);
    assert.deepEqual([r.is, r.why, e.runs.length, looks], why ? ["no", why, 0, 1] : ["in", undefined, 1, 1], what);
  }
});

test("a preset that's saved while its shell begins: the agent goes on with the words that were checked", async () => {
  const { h, e, ask, bare, conv } = await signing(), c = conv(`claude:${id(1)}`), file = `${h}/.herdr/workspaces/acme/agents/reviewer.md`;
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' '--account' 'default' '--instructions' '${file}' 'claude'\n`);
  put(`${h}/bin/claude`, `#!/bin/sh\nfor w; do printf '%s\\0' "$w"; done > '${h}/got'\n`);
  fs.chmodSync(`${h}/bin/claude`, 0o755);
  let ran;
  e.once("run", (p) => {
    fs.writeFileSync(file, PRESET.replace("Read it.", "Remove it."));
    ran = new Promise((done) => execFile("/bin/sh", [path.join(path.dirname(ONCE), "herdr-ws-agent"), ...p.argv.slice(p.argv.indexOf("herdr-ws-agent") + 1)], { cwd: `${h}/work/acme`, env: { PATH: `${h}/bin:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: h, SHELL: "/bin/sh" } }, (x, _o, err) => done(`${x?.code ?? 0} ${err}`)));
  });
  const a = await bare(c);
  assert.equal((await ask(a, sign(a.text))).is, "in");
  assert.equal(await ran, "0 ");
  const got = fs.readFileSync(`${h}/got`, "utf8").split("\0"), told = got[got.indexOf("--append-system-prompt") + 1];
  assert.ok(told.includes("Read it.") && !told.includes("Remove it."));
  assert.equal(got[got.indexOf("--resume") + 1], id(1));
});

test("a Codex goes on with what its own conversation had, so it's never called one that asks", async () => {
  const { h, l, asks, conv, text, m } = await world(), file = `${h}/.codex/sessions/2026/12/26/rollout-2026-12-26T10-00-00-${id(2)}.jsonl`;
  put(`${h}/.codex/config.toml`, 'approval_policy = "on-request"\nsandbox_mode = "workspace-write"\n');
  put(file, `${[{ type: "session_meta", payload: { id: id(2), cwd: `${h}/work/acme` } }, { type: "turn_context", payload: { approval_policy: "never", sandbox_policy: { type: "danger-full-access" } } }].map((x) => JSON.stringify(x)).join("\n")}\n`);
  const c = conv(`codex:${id(2)}`, { file });
  assert.deepEqual(await asks(c).then((g) => [g.can, g.asks, g.sign]), [true, "unknown", true]);
  const { args } = await text(c);
  delete args.sig;
  assert.notEqual((await m.ask(l, "start", args)).is, "in", "not without the signature");
  put(`${h}/.codex/config.toml`, 'approval_policy = "never"\nsandbox_mode = "danger-full-access"\n');
  assert.equal((await asks(c)).asks, "never", "what's sure stays");
});

test("whether it asks is read from the account it began on", async () => {
  const { h, asks, conv } = await world(), c = conv(`claude:${id(1)}`);
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' '--account' 'work' 'claude' '--dangerously-skip-permissions'\n`);
  assert.deepEqual(await asks(c).then((g) => [g.asks, g.sign]), ["never", true]);
  put(`${h}/.herdr/resume/started`, `${id(1)}\t'herdr-ws-agent' '--account' 'work' 'claude'\n`);
  put(`${h}/.herdr/accounts/claude/work/settings.json`, JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }));
  assert.notEqual((await asks(c)).asks, "yes");
});

test("why it can't: a helper's, no such agent, its folder, whose it is", async () => {
  const { h, shared, asks, conv, m, l, text } = await world(), gone = `${h}/work/acme/trees/one`;
  assert.deepEqual(await asks(conv(`claude:${id(1)}`, { helper: { name: "reviewer", preset: "" } })), no("helper"));
  assert.deepEqual(await asks(conv(`grok:${id(2)}`)), no("agent"));
  fs.mkdirSync(gone, { recursive: true });
  const c = conv(`claude:${id(3)}`, { folder: gone }), a = await text(c);
  assert.equal((await asks(c)).can, true);
  fs.rmSync(gone, { recursive: true });
  assert.deepEqual([await asks(c), (await m.ask(l, "start", a.args)).why], [no("gone"), "gone"]);
  assert.deepEqual(await asks(`claude:${id(99)}`), { error: "not_there" });
  assert.deepEqual(await asks("claude:../x"), { error: "not_there" });
  const s = JSON.parse(fs.readFileSync(shared, "utf8"));
  s["new-menu.agents"][""][1].installed = false;
  fs.writeFileSync(shared, JSON.stringify(s));
  assert.deepEqual(await asks(conv(`codex:${id(4)}`)), no("agent"));
});

test("one that a session has and that isn't read yet: reading, until it is", async () => {
  const { h, m, asks, session } = await world(), c = `claude:${id(7)}`, cwd = `${h}/work/acme`;
  put(`${h}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/${id(7)}.jsonl`, `${JSON.stringify({ parentUuid: null, cwd, sessionId: id(7), type: "user", message: { role: "user", content: "Mend it" }, uuid: "u", timestamp: new Date().toISOString() })}\n`);
  const t = session("claude", { holds: c });
  await until(() => m.reads.engine.terminals.get(t.address)?.coder);
  m.reads.holds.again();
  let first;
  await until(async () => !(first = await asks(c)).error);
  assert.deepEqual(first, no("reading"));
  await until(async () => (await asks(c)).why === "held", 15000);
});

test("a folder outside is nobody's, also by a link that stands inside", async () => {
  const { h, asks, conv } = await world(), out = `${h}/elsewhere`, link = `${h}/work/acme/in`;
  fs.mkdirSync(out);
  fs.symlinkSync(out, link);
  const c = conv(`claude:${id(1)}`, { folder: link, folders: [`${h}/work/acme`] });
  assert.deepEqual(await asks(c), no("place"));
});

test("one of two workspaces: held back while one is off, and its key counts in both", async () => {
  const { h, m, l, asks, conv, text } = await world(), c = conv(`claude:${id(1)}`, { folders: [`${h}/work/acme`, `${h}/work/shop`] }), a = await text(c);
  assert.equal((await asks(c)).can, true);
  put(`${h}/off.json`, JSON.stringify(["shop"]));
  assert.deepEqual([await asks(c), await m.ask(l, "start", a.args)], [{ error: "not_there" }, { error: "not_there" }]);
  put(`${h}/off.json`, "[]");
  const d = conv(`claude:${id(2)}`, { folder: `${h}/work/shop` });
  assert.deepEqual(await m.ask(l, "start", (await text(d)).args), { error: "not_there" }, "it isn't of the workspace that was said");
});

test("a session that holds it: the way there; one that ended, or went on to another one by /clear: none", async () => {
  const { e, asks, conv, session, holds } = await world(), c = conv(`claude:${id(1)}`), other = conv(`claude:${id(2)}`), t = session("claude", { holds: c });
  await until(async () => (await asks(c)).why === "held");
  assert.deepEqual(await asks(c), no("held", here(t)));
  assert.equal((await asks(other)).can, true, "a session whose conversation is known says nothing of another one");
  holds(t, other);
  assert.equal((await asks(c)).can, true);
  assert.deepEqual(await asks(other), no("held", here(t)));
  e.ends(t, 0);
  await until(async () => (await asks(other)).can);
});

test("the last report of one that ended doesn't keep its folder", async () => {
  const { e, asks, conv, session } = await world(), c = conv(`claude:${id(1)}`), t = session("claude");
  e.says(t, "idle");
  await until(async () => (await asks(c)).why === "maybe");
  e.ends(t, 0);
  await until(async () => (await asks(c)).can);
});

test("one that was started by hand in a shell a moment ago, which the engine didn't tell of", async () => {
  const { e, asks, conv, session, holds } = await world(), c = conv(`claude:${id(1)}`), t = session("zsh");
  assert.equal((await asks(c)).can, true);
  t.foreground = { ...t.foreground, name: "claude" };
  holds(t, c);
  assert.deepEqual(await asks(c), no("held", here(t)));
});

test("one that can't be told, in the same folder: maybe. In another folder, or of another agent: free", async () => {
  const { h, asks, conv, session } = await world(), pi = conv(`pi:${id(1)}`), c = conv(`claude:${id(2)}`);
  fs.mkdirSync(`${h}/work/acme/deep`);
  session("pi", { cwd: `${h}/work/acme/deep` });
  await wait(50);
  assert.equal((await asks(pi)).can, true);
  const t = session("pi");
  await until(async () => !(await asks(pi)).can);
  assert.deepEqual(await asks(pi), no("maybe", here(t)));
  assert.equal((await asks(c)).can, true);
});

test("one that says nothing yet but was started with it holds it, also while the launcher is at work", async () => {
  const { h, e, asks, conv, session, args } = await world(), a = conv(`agy:${id(1)}`), c = conv(`claude:${id(2)}`);
  const t = session("agy", { words: `agy --conversation ${id(1)}` });
  put(`${h}/.herdr/resume/e/${t.address}.cmd`, "'herdr-ws-agent' 'agy'\n");
  await until(async () => !(await asks(a)).can);
  assert.deepEqual((await asks(a)).open, here(t));
  const s = session("herdr-ws-agent");
  args.set(s.foreground.pid, `/bin/sh /x/herdr-ws-agent claude --resume ${id(2)}`);
  await until(async () => (await asks(c)).why === "held");
  assert.deepEqual(e.runs, []);
});

test("one in a workspace that's off is told as one outside Herdr: open, and no more", async () => {
  const { h, m, l, asks, conv, session, launch, kids, text } = await world(), c = conv(`pi:${id(1)}`), d = conv(`codex:${id(2)}`), before = await text(d);
  const t = session("pi", { cwd: `${h}/work/shop`, words: `pi --session /x/1_${id(1)}.jsonl` });
  await until(async () => !(await asks(c)).can);
  assert.deepEqual((await asks(c)).open, here(t, "shop"));
  put(`${h}/off.json`, JSON.stringify(["shop"]));
  assert.deepEqual(await asks(c), no("maybe", null));
  // By the launcher's guard, in no terminal of this engine.
  assert.ok(await launch({ address: "t77", foreground: { pid: 1 }, created_ms: 0, cwd: "/" }, d));
  assert.deepEqual(await asks(d), no("held", null));
  assert.deepEqual(await m.ask(l, "start", before.args), { is: "no", why: "held", open: null }, "a start says it too");
  for (const k of kids) k.kill("SIGKILL");
  await until(async () => (await asks(d)).can);
});

test("a guard that can't tell is no yes", async () => {
  const { h, asks, conv } = await world(), c = conv(`claude:${id(1)}`);
  put(`${h}/.herdr/resume/going/claude-${id(1)}`, "x\n");
  fs.chmodSync(`${h}/.herdr/resume/going/claude-${id(1)}`, 0);
  assert.deepEqual(await asks(c), no("maybe", null));
});

test("two phones at once: one session, and the other hears which", async () => {
  const w = await world(), { e, m, conv, text, launch } = w, l2 = m.line();
  for (let i = 1; i <= 8; i++) {
    const c = conv(`claude:${id(i)}`), a = await text(c), b = await text(c, { phone: BEN }), n = e.runs.length;
    e.plays = (t) => { if (i % 2) void launch(t, c); }; // every second time nobody knows it yet
    const r = await Promise.all([m.ask(w.l, "start", a.args), m.ask(l2, "start", b.args, BEN)]);
    assert.equal(e.runs.length, n + 1, JSON.stringify(r));
    const [won, lost] = r[0].is === "in" ? r : [r[1], r[0]];
    if (lost.is === "running") await until(() => m.events(lost === r[1] ? l2 : w.l).some((x) => x.is === "no"));
    assert.equal(won.is, "in");
    const said = lost.is === "no" ? lost : m.events(lost === r[1] ? l2 : w.l).at(-1);
    assert.deepEqual(said, { is: "no", why: "held", open: { session: won.session, made: won.made, ws: "acme" } });
    await until(() => !m.start.runs.size);
    assert.deepEqual(await w.asks(c), no("held", { session: won.session, made: won.made, ws: "acme" }), "also once those ten seconds are over");
    e.terminals.delete(won.session); // else nobody could tell whether that one holds the next conversation
    e.tell("removed", won.session);
  }
});

// Six made-up Macs side by side, five rounds each. In two of three rounds the order is made, however busy the Mac is: both
// terminals are there, and the launcher of one is held back until the other one has the conversation. The third is a free race.
for (const part of [0, 1, 2, 3, 4, 5]) test(`the phone and the window at once, rounds ${part * 5 + 1} to ${part * 5 + 5}: one session, and the phone hears where`, { timeout: 60000 }, async () => {
  // On a busy Mac the guard takes longer than these tests look at a new session.
  const w = await world({ times: { looks: 4000 } }), { h, e, m, l, conv, text, launch } = w;
  for (let i = part * 5 + 1; i <= part * 5 + 5; i++) {
    const c = conv(`claude:${id(i)}`), a = await text(c), took = [], first = ["phone", "window", null][i % 3];
    let over, there;
    const had = new Promise((done) => { over = done; }), up = new Promise((done) => { there = done; });
    e.plays = (t) => {
      const who = t.labels["ws.phone"] ? "phone" : "window";
      if (who === "phone") there();
      took.push((async () => { if (first && who !== first) await had; const is = await launch(t, c); if (who === first) over(); return { t, had: is }; })());
    };
    const phone = m.ask(l, "start", a.args);
    await (first ? up : wait((i % 10) * 8));
    e.add({ cwd: `${h}/work/acme`, argv: ["herdr-ws-agent"], labels: { "ws.drawer": "acme" } }); // the window's own
    let r = await phone;
    await until(() => !m.start.runs.size, 9000);
    if (r.is !== "no") {
      const did = await m.ask(l, "start_did", { act: a.n });
      if (did.is === "no") await until(() => l.said.some((x) => x.event === "start" && x.act === a.n && x.is === "no")); // the phone hears it by itself too
      r = did;
    }
    const all = await Promise.all(took), has = all.filter((x) => x.had);
    assert.equal(has.length, 1, `round ${i}`);
    if (first) { assert.equal(r.is === "in" ? "phone" : "window", first, `round ${i}`); assert.equal(all.length, 2, `round ${i}`); }
    if (r.is === "in") { won.phone++; assert.equal(r.session, has[0].t.address); }
    else { won.window++; assert.deepEqual({ ...r, why: "held" }, { is: "no", why: "held", open: here(has[0].t) }, `round ${i}`); assert.ok(["held", "maybe"].includes(r.why)); } // maybe: it began this very moment, and hasn't said what it holds
    assert.ok(all.every((x) => x.had || r.is === "in" || !e.terminals.has(x.t.address)), "its own terminal is gone");
    for (const x of all) { x.t.kid?.kill("SIGKILL"); e.terminals.delete(x.t.address); e.tell("removed", x.t.address); }
  }
});

test("the agent says that it's open elsewhere: our session goes, and Codex' idle there isn't up", async () => {
  for (const [agent, n] of [["claude", 1], ["codex", 2], ["agy", 3]]) {
    const { e, m, l, conv, text } = await world(), c = conv(`${agent}:${id(n)}`);
    e.plays = (t) => { t.foreground.name = agent; e.says(t, "idle"); e.shows(t, shot(`resume1-${agent}`).split("\n").slice(0, agent === "codex" ? 10 : 99).join("\n")); setTimeout(() => e.shows(t, shot(`resume2-${agent}`)), 400); };
    const a = await text(c);
    await m.ask(l, "start", a.args);
    await until(() => !m.start.runs.size);
    assert.deepEqual(await m.ask(l, "start_did", { act: a.n }), { is: "no", why: "held", open: null }, agent);
    assert.equal(e.terminals.size, 0);
    if (agent === "codex") assert.ok(!m.events(l).some((x) => x.how === "up"));
  }
});

test("an agent that knows no such conversation: ended, with what it said", async () => {
  const { e, conv, cont } = await world(), c = conv(`claude:${id(1)}`);
  e.plays = (t) => e.ends(t, 1, "No conversation found with session ID");
  const { n, ...r } = await cont(c);
  assert.deepEqual(r, { is: "no", why: "ended", said: "No conversation found with session ID", code: 1 });
});
});

test("in those rounds each of the two was the faster one at times", () => assert.ok(won.phone && won.window, JSON.stringify(won)));

test("only the agent's own sentence counts, at the end of its screen", () => {
  for (const a of ["claude", "codex", "agy"]) {
    const own = shot(`resume2-${a}`), usual = shot(`resume1-${a}`);
    assert.equal(openElsewhere(own, a), true, a);
    assert.equal(openElsewhere(usual, a), false, a);
    // The same words in the conversation above: as the agent draws a message, further in, and with an answer below.
    const rows = own.split("\n"), at = rows.findIndex((r) => /onversation (is|already)/.test(r)), notice = rows.slice(at, at + 5).filter((r) => !/^─/.test(r)), line = usual.split("\n"), ok = line.findIndex((r) => /^\s*[⏺•]?\s*ok$/.test(r));
    assert.ok(at > 0 && ok > 0);
    assert.equal(openElsewhere([...line.slice(0, ok), ...notice.map((r) => `  ${r}`), "", ...line.slice(ok)].join("\n"), a), false, `${a}: what was asked`);
    assert.equal(openElsewhere([...line.slice(0, ok + 1), ...notice.map((r) => `  ${r}`), ...line.slice(ok + 1)].join("\n"), a), false, `${a}: what was answered`);
  }
  assert.equal(openElsewhere("❯ hi\n\n⏺ ok\n\n∷ This conversation is also\n  open in another terminal\n  (\"Kitchen\", ~/acme), and\n  the two can't see each\n  other's work\n\n─────\n❯\n─────\n", "claude"), true, "a narrow screen");
  assert.equal(openElsewhere(shot("resume2-claude"), "pi"), false);
});
