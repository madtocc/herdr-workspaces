// A phone starts an agent once or not at all (phone/start.js): every no, the same number twice, what changes between the look
// and the run, an engine that answers late or never, and a program that ends in the middle.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ANN, BEN, MAC, TIMES, PRESET, StandIn, home, mac, number, until, wait } from "./phone-start-world.mjs";
import { Holds } from "../mods/ws-switcher/phone/holds.js";
import { Unread } from "../mods/ws-switcher/phone/chatunread.js";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
async function world(o = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h, o), l = m.line();
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  return { h, e, m, l };
}
const signedAs = (m) => { m.start.verify = (_p, _b, sig) => (sig === "good" ? null : "signature"); };
const OUT = fs.readFileSync(new URL("./phone-start-screens/fail-out-claude.txt", import.meta.url), "utf8"), TRUST = fs.readFileSync(new URL("./phone-start-screens/claude-2-trust.txt", import.meta.url), "utf8");

// Each has a home and an engine of its own.
describe("a start from a phone", { concurrency: 6 }, () => {
test("it runs once, as the text says, and the task is nowhere but in its own file", async () => {
  const { h, e, m, l } = await world(), task = "- Fix the \"Kitchen\" page\n$HOME `x`\n\n";
  const a = await m.asks(l, "own reviewer", { task, effort: "high" }), r = await m.ask(l, "start", a);
  assert.deepEqual({ ...r, at: 0 }, { is: "in", session: "t1", made: 1766480000001, at: 0, how: "begins" });
  const [p] = e.runs, file = `${m.dir}/tasks/${ANN.id}-${a.n}`;
  assert.deepEqual(Object.keys(p).sort(), ["argv", "cwd", "keep", "labels", "no_parent"]);
  assert.deepEqual([p.cwd, p.keep, p.no_parent], [`${h}/work/acme`, true, true]);
  assert.deepEqual(p.argv.slice(3), ["/bin/zsh", "herdr-ws-agent", "--checked", `${file}.preset`, "--task-file", file, "--instructions", `${h}/.herdr/workspaces/acme/agents/reviewer.md`, "claude", ...p.argv.slice(12)]);
  assert.match(p.argv.slice(12).join(" "), /--model opus.*--effort high|--effort high.*--model opus/);
  assert.equal(fs.readFileSync(file, "utf8"), task);
  assert.deepEqual([fs.statSync(file).mode & 0o777, fs.statSync(`${m.dir}/tasks`).mode & 0o777], [0o600, 0o700]);
  assert.deepEqual(startOf(p.labels), { ws: "acme", phone: ANN.id, act: a.n, name: "reviewer" });
  assert.match(`${p.labels["herdr.space"]} ${p.labels["herdr.tab"]}`, /^sp[0-9a-f]{32} tb[0-9a-f]{32}$/);
  assert.deepEqual(m.went, [[{ id: ANN.id, name: ANN.name }, { id: "t1", made: 1766480000001, conv: null }, { n: a.n, text: task, at: r.at, first: true }]]);
  assert.equal(m.reads.sessions.named("t1").ws, "acme");
  await until(() => !m.start.runs.size);
  const kept = m.file().trim().split("\n").map(JSON.parse);
  assert.deepEqual(kept.map((x) => x.state), ["begun", "in"]);
  assert.deepEqual([kept[0].by, kept[0].look], [{ text: a.text }, { what: "start", on: "reviewer", how: null }]);
  assert.ok(![m.file(), ...m.logs].some((s) => s.includes("Kitchen")));
  assert.ok(!m.logs.some((s) => s.includes(`${h}/work`) || s.includes("/tasks/")));
  assert.equal(m.start.last(ANN.id, "acme"), "own reviewer");
  assert.equal(m.start.last(BEN.id, "acme"), null);
});

test("a ! in front is no line for an agent's own shell, where the launcher doesn't see to it", async () => {
  const { h, e, m, l } = await world(), window = `${h}/.config/herdr-app/shared.json`, was = JSON.parse(fs.readFileSync(window, "utf8"));
  signedAs(m);
  was["new-menu.agents"][""].push({ key: "codex", name: "Codex", installed: true, run: ["codex", "--no-daemon"] });
  fs.writeFileSync(window, JSON.stringify(was));
  assert.equal((await m.ask(l, "start", { ...await m.asks(l, "agent codex", { task: "!touch written" }), sig: "good" })).is, "in");
  assert.deepEqual(e.runs[0].argv.slice(4), ["codex", "--no-daemon", " !touch written"]);
  assert.equal((await m.ask(l, "start", { ...await m.asks(l, "own other", { task: "!touch written" }), sig: "good" })).is, "in");
  assert.equal(fs.readFileSync(e.runs[1].argv[6], "utf8"), " !touch written");
});

test("a dash in front is no flag for any other agent, with the launcher and without", async () => {
  const { h, e, m, l } = await world(), window = `${h}/.config/herdr-app/shared.json`;
  signedAs(m);
  const r = await m.ask(l, "start", { ...await m.asks(l, "own other", { task: "-v of it" }), sig: "good" });
  assert.equal(r.is, "in");
  assert.deepEqual(e.runs[0].argv.slice(4), ["herdr-ws-agent", "--task-file", `${m.dir}/tasks/${m.tasks()[0]}`, "opencode"]);
  assert.equal(fs.readFileSync(e.runs[0].argv[6], "utf8"), " -v of it");
  assert.equal((await m.ask(l, "start", { ...await m.asks(l, "agent opencode", { task: "x y" }), sig: "good" })).why, "changed", "it can't take one at its start");
  fs.writeFileSync(window, JSON.stringify({ ...JSON.parse(fs.readFileSync(window, "utf8")), "workspaces.launcher": false }));
  assert.equal((await m.ask(l, "start", { ...await m.asks(l, "own other", { task: "-v of it" }), sig: "good" })).is, "in");
  assert.deepEqual([e.runs[1].argv.slice(4), m.tasks().length], [["opencode", " -v of it"], 1]);
});

test("refused before its number counts: nothing is written, and the number stays free", async () => {
  const { e, m, l } = await world(), a = await m.asks(l, "agent claude", { task: "Do it" }), b64 = (s) => Buffer.from(s).toString("base64"), plain = Buffer.from(a.text, "base64").toString();
  const no = async (why, args) => assert.deepEqual(await m.ask(l, "start", args), { is: "no", why }, why);
  await no("text", {});
  await no("text", { text: "?" });
  await no("text", { text: b64(`${plain}more\n`) });
  await no("version", { text: b64(plain.replace("start 1", "start 2")) });
  await no("text", { text: b64(plain.replace("ws acme", "ws shop")), task: "Do it" });
  await no("mac", { text: b64(plain.replace(MAC, `${MAC.slice(0, -4)}AAAA`)), task: "Do it" });
  await no("phone", await m.asks(l, "agent claude", { phone: BEN }));
  await no("text", { text: a.text });
  await no("text", { text: a.text, task: "Do it " });
  await no("text", { ...await m.asks(l), task: "Do it" });
  await no("text", await m.asks(l, "agent claude", { task: "a\0b" }));
  await no("long", await m.asks(l, "agent claude", { task: "é".repeat(31000) }));
  await no("pictures", await m.asks(l, "agent claude", { pics: "a".repeat(64) }));
  const never = await m.asks(l, "agent pi", { task: "Do it" });
  await no("signature", never);
  await no("signature", { ...never, sig: "any" });
  await no("signature", { ...await m.asks(l), sig: "" });
  assert.deepEqual([m.file(), e.runs.length], ["", 0]);
  signedAs(m);
  await no("signature", { ...never, sig: "bad" });
  assert.equal((await m.ask(l, "start", { ...never, sig: "good" })).is, "in", "the same number, signed");
  assert.equal((await m.ask(l, "start", await m.asks(l, "agent claude", { task: "é".repeat(30720) }))).is, "in");
  m.phones.splice(0, 1);
  await no("phone", await m.asks(l));
});

test("refused under its number: nothing runs, and the number is used", async () => {
  const { h, e, m, l } = await world(), no = async (why, a) => { assert.deepEqual(await m.ask(l, "start", a), { is: "no", why }, why); assert.deepEqual(await m.ask(l, "start_did", { act: a.n }), { is: "no", why }); };
  signedAs(m);
  await no("clock", await m.asks(l, "agent claude", { at: Date.now() - 301000 }));
  await no("clock", await m.asks(l, "agent claude", { at: Date.now() + 65000 }));
  await no("changed", await m.asks(l, "agent claude", { sum: "0".repeat(64) }));
  await no("changed", { ...await m.asks(l, "agent claude", { asks: "never" }), sig: "good" });
  await no("changed", await m.asks(l, "agent claude", { model: "gone-9" }));
  await no("changed", await m.asks(l, "own reviewer", { model: "-" }));
  await no("changed", await m.asks(l, "agent claude", { effort: "huge" }));
  await no("who", await m.asks(l, "agent claude", { who: "own nobody" }));
  await no("place", await m.asks(l, "agent claude", { place: "zzzzzzzzzzzz" }));
  const a = await m.asks(l), b = await m.asks(l);
  fs.renameSync(`${h}/work/acme`, `${h}/work/acme-2`);
  await no("place", a);
  fs.renameSync(`${h}/work/acme-2`, `${h}/work/acme`);
  await e.close();
  await until(() => m.reads.engine.state !== "running");
  await no("engine", b);
  assert.deepEqual([e.runs.length, m.tasks()], [0, []]);
  assert.ok(!m.file().includes("begun"));
});

test("the engine's own no is one, and none of its words go out", async () => {
  const { h, e, m, l } = await world();
  e.answers = "refuse";
  assert.deepEqual(await m.starts1(l, "agent claude", { task: "x" }).then(({ n, ...r }) => r), { is: "no", why: "engine" });
  e.once("run", () => fs.renameSync(`${h}/work/acme`, `${h}/work/b`));
  assert.deepEqual(await m.starts1(l, "agent claude", { task: "x" }).then(({ n, ...r }) => r), { is: "no", why: "place" });
  assert.deepEqual(m.tasks(), []);
  assert.ok(!m.logs.some((s) => s.includes("secret")));
});

test("the same number twice at once is one start with one answer; another text with it is none; two phones are two", async () => {
  const { e, m, l } = await world(), a = await m.asks(l, "agent claude", { task: "One" }), b = await m.asks(l, "agent claude", { task: "Two", n: a.n }), l2 = m.line();
  const begun = until(() => m.start.runs.size), [r1, r2, r3, r4] = await Promise.all([m.ask(l, "start", a), m.ask(l2, "start", a), begun.then(() => m.ask(m.line(), "start", b)), begun.then(() => m.ask(m.line(), "start_did", { act: a.n }))]);
  assert.equal(r1.is, "in");
  assert.deepEqual([r2, r3, r4], [r1, { is: "no", why: "number" }, r1]);
  await until(() => !m.start.runs.size);
  assert.deepEqual(await m.ask(l, "start", a), r1);
  assert.equal(e.runs.length, 1);
  const c = await m.asks(l, "agent claude", { task: "Three", phone: BEN, n: a.n });
  assert.equal((await m.ask(l, "start", c, BEN)).session, "t2");
  assert.deepEqual(m.tasks().map((n) => fs.readFileSync(`${m.dir}/tasks/${n}`, "utf8")).sort(), ["One", "Three"], "each has a file of its own");
  assert.deepEqual([(await m.starts1(l, "agent claude")).is, e.runs.length], ["in", 3]);
});

// What changes after the last look at what's to start, and right before it runs.
const between = async (fn, o = {}) => {
  let w, looks = 0;
  const starts = (s) => ({ list: (...a) => s.list(...a), last: s.last, one: async (...a) => { if (++looks === 1 && o.first) await fn(w); const r = await s.one(...a); if (looks === 1 && !o.first) await fn(w); return r; } });
  w = await world({ starts });
  const r = await w.m.starts1(w.l, "own reviewer", { task: "x" });
  assert.deepEqual([w.e.runs.length, w.m.tasks(), w.m.file().includes("begun")], [0, [], false]);
  return r.error ?? r.why;
};
test("between the look and the run: switched off, removed, shut out, too old, renamed, a link, another preset", async () => {
  assert.equal(await between(({ h }) => fs.writeFileSync(`${h}/off.json`, '["acme"]')), "not_there");
  assert.equal(await between(({ m }) => m.shut.set(ANN.id, "removed")), "phone");
  assert.equal(await between(({ m }) => m.shut.set(ANN.id, "off")), "failed");
  assert.equal(await between(({ m }) => { m.start.now = () => Date.now() + 301000; }), "clock");
  assert.equal(await between(({ m }) => { m.phones[0] = { ...ANN, signKey: "k3" }; }), "phone");
  assert.equal(await between(({ h }) => fs.renameSync(`${h}/work/acme`, `${h}/work/b`)), "place");
  assert.equal(await between(({ h }) => { fs.renameSync(`${h}/work/acme`, `${h}/work/b`); fs.symlinkSync(`${h}/work/b`, `${h}/work/acme`); }), "place");
  assert.equal(await between(({ h }) => fs.writeFileSync(`${h}/.herdr/workspaces/acme/agents/reviewer.md`, PRESET.replace("Read it", "Remove it")), { first: true }), "changed");
  assert.equal(await between(({ h }) => fs.writeFileSync(`${h}/.herdr/workspaces/acme/agents/reviewer.md`, PRESET.replace("opus", "opus --dangerously-skip-permissions")), { first: true }), "changed");
  assert.equal(await between(({ m }) => { m.start.stop(); }), "engine");
});

test("what can't be written down doesn't run", async () => {
  const { e, m, l } = await world(), write = m.presses.write;
  m.presses.write = () => { throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC", syscall: "write" }); };
  assert.equal((await m.starts1(l, "agent claude", { task: "x" })).why, "write");
  m.presses.write = write;
  fs.rmSync(`${m.dir}/tasks`, { recursive: true });
  fs.writeFileSync(`${m.dir}/tasks`, "");
  assert.equal((await m.starts1(l, "agent claude", { task: "x" })).why, "write");
  assert.equal(e.runs.length, 0);
});

test("a program that's missing is a no at once, one that ends later a no that comes by itself, and its terminal goes", async () => {
  const { h, e, m, l } = await world({ times: { ...TIMES, early: 1500, looks: 3000 } });
  const other = e.add({ cwd: `${h}/work/acme`, argv: ["zsh"], labels: { "herdr.space": "sp1" } });
  e.plays = (t) => setTimeout(() => e.ends(t, 127, `herdr-ws-agent: claude isn't installed: not found on PATH (${h}/bin)\nFix the Kitchen page`), 120);
  const { n, ...r } = await m.starts1(l, "agent claude", { task: "Fix the Kitchen page" });
  assert.deepEqual(r, { is: "no", why: "missing", said: "herdr-ws-agent: claude isn't installed: not found on PATH" });
  assert.deepEqual([[...e.terminals.keys()], m.tasks()], [[other.address], []]);
  assert.deepEqual(await m.ask(l, "start_did", { act: n }), r);
  e.plays = () => {};
  const b = await m.starts1(l, "agent claude", { task: "x" }), t = e.terminals.get(b.session);
  assert.equal(b.is, "in");
  e.ends(t, 3, "bad flag");
  await until(() => m.events(l).length);
  assert.deepEqual(m.events(l), [{ is: "no", why: "ended", said: "bad flag", code: 3 }]);
  assert.deepEqual([[...e.terminals.keys()], m.presses.of({ phone: ANN.id, act: b.n }).state], [[other.address], "no"]);
});

test("only that very terminal is taken away: another one at its address, or without its label, stays", async () => {
  for (const change of [(t) => { t.created_ms++; }, (t) => { t.labels = { ...t.labels, "ws.phone": `acme/${ANN.id}/${number()}` }; }, (t) => { t.labels = {}; }]) {
    const { e, m, l } = await world();
    e.plays = (t) => setTimeout(() => e.ends(t, 1, "no"), 60);
    // Between the look that saw the end and the kill.
    const clear = m.start.clear.bind(m.start);
    m.start.clear = (run, it) => { change(e.terminals.get(it.id)); return clear(run, it); };
    assert.equal((await m.starts1(l, "agent claude")).why, "ended");
    assert.deepEqual([e.terminals.size, e.calls.some(([c]) => c === "terminal.kill")], [1, false]);
  }
});

test("what it asks comes as it's seen: trust, then up; signed out ends it, a task that only says so doesn't", async () => {
  const { e, m, l } = await world({ times: { ...TIMES, looks: 3500 } });
  e.plays = (t) => e.shows(t, TRUST);
  const a = await m.starts1(l, "agent claude", { task: "x" });
  assert.equal(a.how, "trust");
  await until(() => m.reads.sessions.by.get("acme")?.find((s) => s.id === a.session)?.ask === "trust");
  const t = e.terminals.get(a.session);
  e.shows(t, "");
  e.says(t, "working");
  await until(() => m.events(l).length);
  assert.deepEqual(m.events(l).map((o) => [o.is, o.session, o.how]), [["in", a.session, "up"]]);
  const task = "Build a form. Its words:\nPlease sign in\nNot logged in\nChoose the text style that looks best with your terminal\nLet's get started.", l2 = m.line(), l3 = m.line();
  e.plays = (t) => { e.shows(t, `❯ ${task.replaceAll("\n", "\n  ")}\n\n${task}`); };
  const b = await m.starts1(l2, "agent claude", { task });
  e.plays = (t) => e.shows(t, OUT);
  const c = await m.starts1(l3, "agent claude");
  assert.deepEqual([b.is, c.is, c.how], ["in", "in", "asks"]);
  await until(() => m.events(l3).some((o) => o.why === "signin"));
  await until(() => !m.start.runs.size);
  assert.deepEqual([m.events(l2), e.terminals.has(b.session), e.terminals.has(c.session)], [[], true, false]);
});

// The app opens it at once: `convIs` in the list says whether it has a chat, and its chat has to have the task.
test("its chat has the task from the first moment, while nobody can tell yet which conversation it holds, also while it asks for trust", async () => {
  const { e, m, l } = await world({ chat: "real", times: { ...TIMES, looks: 1000 } }), it = () => m.reads.sessions.by.get("acme").find((s) => s.id === r.session);
  e.plays = (t, p) => { t.foreground = { pid: t.pid, name: "zsh", cwd: p.cwd }; }; // the person's shell is still in front
  const a = await m.asks(l, "agent claude", { task: "Mend the form\n" }), r = await m.ask(l, "start", a), t0 = Date.now();
  const chat = () => m.ask(l, "chat", { session: r.session, made: r.made, follow: true }), told = (c) => [c.none, c.unread?.map((x) => [x.n, x.by, x.text, x.lost])], has = ["empty", [[a.n, "me", "Mend the form", false]]];
  assert.deepEqual([told(await chat()), Date.now() - t0 < 1000], [has, true]);
  await until(() => it().convIs === "none");
  const t = e.terminals.get(r.session);
  t.foreground = { pid: 5001, name: "claude", cwd: t.cwd };
  e.tell("foreground", t.address, t.foreground);
  e.says(t, "blocked", "trust this folder", "permission");
  await until(() => it().ask === "trust");
  assert.deepEqual([told(await chat()), it().convIs], [has, "none"]);
  assert.equal((await m.reads.chatlive.who({ id: r.session, made: r.made, words: true })).sure, false, "nothing is typed by that");
  // Another one, of which nobody here knows how it began, stays what it was.
  const other = e.add({ cwd: t.cwd, argv: ["claude"], labels: { ...t.labels, "ws.phone": `acme/${ANN.id}/${number()}` } });
  e.says(other, "idle");
  await until(() => m.reads.sessions.by.get("acme").some((s) => s.id === other.address));
  assert.deepEqual([(await m.ask(l, "chat", { session: other.address, made: other.created_ms })).none, m.reads.sessions.by.get("acme").find((s) => s.id === other.address).convIs], ["unknown", "unknown"]);
});
// What the app says under the first message goes by `live.conv`: "" there would be another conversation that it isn't told of.
test("a session that a phone just started never went on with another conversation, however long nobody can tell its first; behind that one it did", async () => {
  const { h, e, m, l } = await world({ chat: "real", times: { ...TIMES, looks: 1000 } });
  e.plays = (t, p) => { t.foreground = { pid: t.pid, name: "zsh", cwd: p.cwd }; };
  const a = await m.asks(l, "agent claude", { task: "Mend the form" }), r = await m.ask(l, "start", a), at = { session: r.session, made: r.made };
  const chat = () => m.ask(l, "chat", { ...at, follow: true }), over = async (ms) => { const all = []; for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const c = await chat(); all.push(JSON.stringify([c.none ?? c.conv, c.live?.conv])); } return [...new Set(all)]; };
  assert.deepEqual(await over(2500), ['["empty",null]'], "its program isn't there yet");
  const t = e.terminals.get(r.session);
  t.foreground = { pid: 5001, name: "claude", cwd: t.cwd };
  e.tell("foreground", t.address, t.foreground);
  e.says(t, "working");
  assert.deepEqual(await over(2500), ['["empty",null]'], "it works, and has named none");
  const holds = (id) => {
    fs.mkdirSync(`${h}/.claude/sessions`, { recursive: true });
    fs.mkdirSync(`${h}/.claude/projects/-acme`, { recursive: true });
    fs.writeFileSync(`${h}/.claude/projects/-acme/${id}.jsonl`, `${JSON.stringify({ type: "user", uuid: `${id}-1`, parentUuid: null, timestamp: new Date().toISOString(), cwd: t.cwd, sessionId: id, message: { role: "user", content: "Mend the form" } })}\n`);
    fs.writeFileSync(`${h}/.claude/sessions/5001.json`, JSON.stringify({ pid: 5001, sessionId: id, cwd: t.cwd, startedAt: Date.now() }));
  };
  holds("aaaaaaaa-0000-4000-8000-000000000001");
  const first = await until(async () => { const c = await chat(); return c.conv && c; });
  assert.deepEqual([first.conv, first.live.conv, first.unread, first.rows.filter((x) => x.k === "me").length], ["claude:aaaaaaaa-0000-4000-8000-000000000001", null, [], 1]);
  // It's the person's, long before the launcher has written down who began the conversation, and on their other phone too.
  const mine = (c) => c.rows.filter((x) => x.k === "me").map((x) => [x.text, x.n ?? null, x.unsure ?? false]);
  assert.deepEqual([mine(first), mine(await m.ask(m.line(BEN), "chat", { conv: first.conv }, BEN))], [[["Mend the form", a.n, false]], [["Mend the form", null, false]]]);
  // /clear at the Mac: whoever reads the first one hears which it is now, and "" once nobody can tell.
  holds("bbbbbbbb-0000-4000-8000-000000000002");
  const old = (want) => until(async () => { await m.reads.holds.look(); return (await m.ask(l, "chat", { conv: first.conv, ...at, follow: true })).live?.conv === want; }); // the worker looks once a second
  await old("claude:bbbbbbbb-0000-4000-8000-000000000002");
  fs.unlinkSync(`${h}/.claude/sessions/5001.json`);
  await old("");
});
// Seen with 0.180.0: up to three older ones for some 100 ms each, before the first message is in one of its own.
test("a Codex that looks through older conversations as it starts holds none of them, and after /clear or /resume it holds both", async () => {
  const id = (n) => `01a2b5c3-1bd2-7362-88cf-${String(n).padStart(12, "0")}`, conv = (n) => `codex:${id(n)}`, file = (n, how) => `f${50 + n}\na${how}\nn/x/sessions/2026/12/27/rollout-2026-12-27T01-29-52-${id(n)}.jsonl\n`;
  const t = { id: "t1", live: true, made: 5, front: 100, turn: 0, coder: "codex", status: { state: "idle", app: "codex" }, folder: "/x" }, asked = [];
  let open = "";
  const holds = new Holds({ engine: { terminals: new Map([["t1", t]]), socket: () => "/x/e.sock" }, home: "/nonexistent", ask: async (file, args) => { asked.push(args); return file === "/bin/ps" ? " 100 1\n" : `p100\nfcwd\na \nn/x\n${open}`; } });
  const now = async () => { const { conv, is } = await holds.now("t1", 5); return [conv, is, holds.several("t1", 5)]; };
  open = file(1, "r") + file(2, "r");
  assert.deepEqual(await now(), [null, "none", []]);
  t.status.state = "working";
  open = file(1, "r") + file(3, "u");
  assert.deepEqual(await now(), [conv(3), "sure", []]);
  open = file(3, "u") + file(4, "u");
  assert.deepEqual(await now(), [null, "unknown", [conv(3), conv(4)]]);
  assert.ok(asked.some((a) => a.includes("-Fan")), "lsof is asked how each is open");
});
test("one whose conversations nobody here can read has no empty chat: the app goes to its terminal", async () => {
  const { h, e, m, l } = await world({ chat: "real" }), is = async (r) => [(await m.ask(l, "chat", { session: r.session, made: r.made })).none, m.reads.sessions.by.get("acme").find((s) => s.id === r.session).convIs];
  signedAs(m);
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/agents/mine.md`, "---\ncommand: my-agent\n---\n");
  for (const [who, want] of [["agent opencode", "unknown"], ["own other", "unknown"], ["own mine", "unknown"], ["agent claude", "empty"], ["agent pi", "empty"]]) {
    const a = await m.asks(l, who), r = await m.ask(l, "start", { ...a, sig: "good" });
    assert.equal(r.is, "in");
    if (want === "empty") await until(async () => (await is(r))[1] === "none");
    assert.deepEqual(await is(r), [want, want === "empty" ? "none" : want], who);
  }
  assert.equal(e.runs.length, 5);
});
test("a first message isn't lost while a question stands in front of it, whichever way that's known", () => {
  let now = 0, how = "trust";
  const t = { live: true, made: 5, turn: 0, status: null }, u = new Unread({ engine: { state: "running", terminals: new Map([["t1", t]]), how: () => how }, now: () => now }), of = { conv: null, sessions: [{ id: "t1", made: 5 }] };
  u.went(ANN, { id: "t1", made: 5 }, { n: "a", text: "x", at: 0 });
  const lost = () => u.given(ANN, of, { rows: [] }).unread[0].lost, pass = (s) => { for (let i = 0; i < s; i++) { now += 1000; u.look(); } };
  pass(60);
  assert.equal(lost(), false);
  how = null;
  pass(9);
  assert.equal(lost(), false);
  pass(2);
  assert.equal(lost(), true);
  // One that a session was started with has a new conversation, which is read a while after a short turn has ended.
  for (const [first, after] of [[false, true], [true, false]]) {
    u.by.clear();
    u.went(ANN, { id: "t1", made: 5 }, { n: "a", text: "x", at: 0, first });
    t.turn++;
    pass(5);
    assert.equal(lost(), after);
  }
});

test("an engine that's slow, or whose answer never comes: found by its label, or unsure for good, and never asked twice", async () => {
  const { e, m, l } = await world({ times: { ...TIMES, answer: 1000, looks: 3000 } });
  e.answers = 1400;
  const a = await m.starts1(l, "agent claude", { task: "x" });
  assert.equal(a.is, "running");
  await until(() => m.events(l).length);
  assert.deepEqual(m.events(l).map((o) => [o.is, o.session]), [["in", "t1"]]);
  e.answers = "cut";
  const b = await m.starts1(l, "agent claude");
  assert.deepEqual([b.is, b.session], ["in", "t2"]);
  await until(() => !m.start.runs.size);
  assert.equal(m.went.length, 1);
  // It broke, and nothing runs.
  const l2 = m.line(), c = await m.asks(l2);
  e.answers = "lost";
  e.once("run", () => { for (const s of e.socks) if (![...e.hears].some((x) => x.s === s)) s.destroy(); });
  assert.equal((await m.ask(l2, "start", c)).is, "running");
  await until(() => m.events(l2).length);
  assert.deepEqual(m.events(l2), [{ is: "unsure" }]);
  e.answers = "ok";
  assert.deepEqual([await m.ask(l2, "start", c), await m.ask(l2, "start_did", { act: c.n })], [{ is: "unsure" }, { is: "unsure" }]);
  assert.equal(e.runs.length, 3);
});

test("start_did: a number that never came can't start any more, another press's is none, a session that ended has no name", async () => {
  const { h, e, m, l } = await world(), a = await m.asks(l);
  assert.deepEqual(await m.ask(l, "start_did", { act: a.n }), { is: "never" });
  assert.deepEqual([await m.ask(l, "start", a), e.runs.length], [{ is: "never" }, 0]);
  await m.presses.once({ act: "00000000000000aa", phone: ANN.id, ws: "acme", what: "name" }, 1, () => ({ is: "in", now: 1 }));
  assert.deepEqual(await m.ask(l, "start_did", { act: "00000000000000aa" }), { is: "never" });
  assert.deepEqual(await m.ask(l, "start_did", { act: "x" }), { is: "never" });
  const b = await m.starts1(l, "agent claude");
  assert.deepEqual(await m.ask(l, "start_did", { act: b.n, ws: "shop" }), { is: "never" });
  await until(() => !m.start.runs.size);
  assert.equal((await m.ask(l, "start_did", { act: b.n })).session, b.session);
  e.terminals.get(b.session).state = "finished";
  e.tell("finished", b.session);
  await until(async () => (await m.ask(l, "start_did", { act: b.n })).session === null);
  assert.deepEqual({ ...await m.ask(l, "start_did", { act: b.n }), at: 0 }, { is: "in", session: null, made: null, at: 0, how: null });
  fs.writeFileSync(`${h}/off.json`, '["acme"]');
  assert.deepEqual(await m.ask(l, "start_did", { act: b.n }), { error: "not_there" });
});

test("with the engine away a session that started is still the one it was, and has ended only when the next one doesn't have it", async () => {
  const { h, e, m, l } = await world(), a = await m.starts1(l), is = (o) => ({ is: "in", session: a.session, made: a.made, at: a.at, how: "begins", ...o }), did = () => m.ask(l, "start_did", { act: a.n });
  await until(() => !m.start.runs.size);
  await e.close();
  await until(() => m.reads.engine.state === "not-running");
  assert.deepEqual(await did(), is());
  fs.rmSync(`${h}/e.sock`, { force: true });
  e.terminals.clear();
  await e.open();
  await until(() => m.reads.engine.state === "running", 8000);
  assert.deepEqual(await did(), is({ session: null, made: null, how: null }));
});
test("nothing more is said of a workspace that was switched off meanwhile, and the start goes on", async () => {
  const { h, e, m, l } = await world(), a = await m.starts1(l, "agent claude");
  fs.writeFileSync(`${h}/off.json`, '["acme"]');
  e.says(e.terminals.get(a.session), "working");
  await until(() => !m.start.runs.size);
  await wait(50);
  assert.deepEqual([m.events(l), e.terminals.size], [[], 1]);
});

test("what's typed into the list later is no start's: a file nobody read goes after a while", async () => {
  const { m, l } = await world(), a = await m.starts1(l, "agent claude", { task: "x" });
  await until(() => !m.start.runs.size);
  m.start.look();
  assert.deepEqual(m.tasks(), [`${ANN.id}-${a.n}`], "a slow shell still reads it");
  fs.utimesSync(`${m.dir}/tasks/${ANN.id}-${a.n}`, 1, 1);
  m.start.look();
  assert.deepEqual(m.tasks(), []);
});

// The program is killed in the middle, and another one begins.
const child = fileURLToPath(new URL("./phone-start-child.mjs", import.meta.url));
async function killed(point, how = null) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), p = spawn(process.execPath, [child, h, point, "agent claude", "Fix it"], { stdio: ["ignore", "pipe", "inherit"] });
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close());
  if (how) { e.answers = how; e.once("run", () => p.kill("SIGKILL")); }
  const gone = new Promise((r) => p.on("exit", (_c, s) => r(s))), first = new Promise((r) => createInterface(p.stdout).once("line", (s) => r(JSON.parse(s)))), late = setTimeout(() => p.kill("SIGTERM"), 20000);
  const a = await first;
  assert.equal(await gone, "SIGKILL");
  clearTimeout(late);
  e.answers = "ok";
  const m = mac(h);
  m.start.look();
  const l = m.line();
  ends.push(() => m.stop());
  return { h, e, m, l, a };
}
test("killed before it was begun: it never ran, and can't any more once that was asked", async () => {
  const { e, m, l, a } = await killed("before");
  assert.deepEqual([await m.ask(l, "start_did", { act: a.n }), await m.ask(l, "start", a), e.runs.length], [{ is: "never" }, { is: "never" }, 0]);
});
test("killed between the two: nobody can tell, and it isn't run again", async () => {
  const { e, m, l, a } = await killed("begun");
  assert.deepEqual([await m.ask(l, "start_did", { act: a.n }), await m.ask(l, "start", a), e.runs.length], [{ is: "unsure" }, { is: "unsure" }, 0]);
});
test("killed right after the run: it's found by its label, and one that never began or is gone is unsure", async () => {
  const w = await killed("", "never"), r = await w.m.ask(w.l, "start_did", { act: w.a.n });
  assert.deepEqual([r.is, r.session, r.how, w.e.runs.length], ["in", "t1", "begins", 1]);
  assert.equal((await w.m.ask(w.l, "start", w.a)).session, "t1");
  assert.equal(w.e.runs.length, 1);
  const g = await killed("", "lost");
  assert.deepEqual([await g.m.ask(g.l, "start_did", { act: g.a.n }), g.e.runs.length], [{ is: "unsure" }, 1]);
});
});
