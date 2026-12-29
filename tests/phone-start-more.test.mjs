// What start.js, startsigned.js and presses.js do for every other kind of start than those on their own: a kind plugs in with start.more.set(), and here
// each one is a stand-in. Run by itself as the program that is ended in the middle of a start:
//   node phone-start-more.test.mjs child <home> <act> <point>: its step is on the disk and "made", or "before" that thing is made.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { endOf, ANN, BEN, MAC, StandIn, TIMES, home, mac, number, sha, until, wait } from "./phone-start-world.mjs";
import { unsigned } from "../mods/ws-switcher/phone/start.js";
import { startOf } from "../mods/ws-switcher/phonestartfacts.js";
import { NEW, fromOf, messageOf, partsOf } from "../mods/ws-switcher/startsigned.js";
import { unbase64, verified } from "../mods/ws-switcher/signfacts.js";
import { exitOf } from "../mods/ws-switcher/agentargv.js";

const C = "claude:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", SEEN = sha("seen"), SHELL = { who: "shell", sum: sha("shell"), asks: "-" };
// Its parts beside those of base(), for each word: what a phone sends of it.
const PARTS = {
  spec: { who: "own reviewer", task: "A kitchen list" }, hand: { who: "agent codex", from: `t9 1766480000000 ${C}`, task: "Go on" }, second: { who: "agent codex", from: "t9 1766480000000 -" }, fork: { who: C, from: `- 0 ${C}` },
  terminal: { ...SHELL, seen: "-", in: "sp1" }, space: { who: "agent claude", given: "Garden" }, scratch: { ...SHELL, given: "Northwind" },
};
// What a phone sends: { n, args }. task, given: as typed.
function asked(m, what, { task, given, ...more } = {}) {
  const { task: t = task, given: g = given, ...its } = { ...PARTS[what], ...(task !== undefined && { task }), ...(given !== undefined && { given }) }, n = number();
  const text = messageOf({ do: what, ws: "acme", sum: sha("row"), place: "k3v0q8m2xw1a", asks: "yes", model: "-", effort: "-", task: t ? sha(t) : "-", pics: "-", from: "-", seen: SEEN, in: "-", name: g ? sha(g) : "-", mac: MAC, phone: ANN.id, at: Date.now(), n, ...its, ...more });
  return { n, args: { text: text.toString("base64"), ...(t && { task: t }), ...(g && { name: g }) } };
}
// A kind that stands in for one: what it was asked is in `had`. row, found: more of what it finds. The rest is the kind's own.
function plugs(m, what, { row = {}, found = {}, ...kind } = {}) {
  const had = { finds: [], after: [] }, shell = (p) => p.who === "shell";
  m.start.more.set(what, {
    find: async (def, p, phone, how) => {
      had.finds.push({ p, phone: phone.id, made: how.made, task: how.run.task, name: how.run.name });
      return { row: { sum: p.sum, asks: p.asks, sign: !unsigned(p), name: shell(p) ? "Terminal" : "Codex", app: shell(p) ? null : "codex", model: null, effort: null, pics: true, ...row }, place: { key: p.place, at: how.made ?? `${m.h}/work/acme`, name: "Acme", own: true }, launch: (task) => (shell(p) ? { argv: null } : { argv: ["codex"], task }), ...found };
    },
    after: (p, it, phone) => had.after.push([p.do, it.id, phone.id]), ...kind,
  });
  return had;
}
// One with a step: it makes a folder, and undo() takes it away. The files `hold` and `fail` in the home stop it or break it; each undo is a line in `undone`.
function makes(m, what, o = {}) {
  const at = (act) => `${m.h}/made-${act}`, ls = { undone: () => { try { return fs.readFileSync(`${m.h}/undone`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } }, there: (act) => fs.existsSync(at(act)) };
  return Object.assign(plugs(m, what, {
    prepare: async (run, f) => {
      if (run.made) return null;
      m.start.step(run, f, "tree", { print: sha(`early ${run.x.act}`) });
      m.start.step(run, f, "tree", { print: sha(run.x.act) });
      o.point?.("before");
      fs.mkdirSync(at(run.x.act));
      run.made = fs.realpathSync(at(run.x.act));
      o.point?.("made");
      return { made: run.made };
    },
    undo: async (x) => {
      fs.appendFileSync(`${m.h}/undone`, `${JSON.stringify([x.act, x.state, x.note ?? null])}\n`);
      if (fs.existsSync(`${m.h}/fail`)) throw new Error("not now");
      while (fs.existsSync(`${m.h}/hold`)) await wait(10);
      if (x.note?.print === sha(x.act)) fs.rmSync(at(x.act), { recursive: true, force: true });
    }, ...o,
  }), ls);
}

if (process.argv[2] === "child") {
  const [, , , h, act, point] = process.argv, m = mac(h), end = () => process.kill(process.pid, "SIGKILL");
  makes(m, "spec", { point: (now) => { if (now === point) end(); } });
  const { args } = asked(m, "spec", { n: act }), l = m.line();
  await m.ask(l, "start", args);
  setInterval(() => {}, 1000); // the test ends it
} else {

const VECTORS = JSON.parse(fs.readFileSync(new URL("./phone-start-more-vectors.json", import.meta.url), "utf8"));
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const looks = (m) => { const t = setInterval(() => m.start.look(), 50); ends.push(() => clearInterval(t)); return t; };
async function world(o = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), chat = { began: [], said: [], starts: (...a) => chat.began.push(a), went: (...a) => chat.said.push(a) }, m = mac(h, { chat, times: { ...TIMES, answer: 10000 }, ...o });
  console.log("HOME", h);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  return { h, e, m, chat, l: m.line() };
}
const does = async (w, what, o) => { const a = asked(w.m, what, o); return { n: a.n, r: await w.m.ask(w.l, "start", a.args) }; };
const lines = (m) => m.file().trim().split("\n").filter(Boolean).map((s) => JSON.parse(s));
const over = (m) => until(() => !m.start.runs.size);

describe("kinds of a start that plug in", { concurrency: 6 }, () => {
test("the seven words: the same bytes on both sides, and nothing else is one", () => {
  for (const g of VECTORS.good) {
    const bytes = Buffer.from(g.text, "base64");
    assert.deepEqual([bytes.toString(), partsOf(bytes), messageOf(g.parts)?.toString("base64")], [g.utf8, g.parts, g.text], g.name);
    assert.ok(verified(bytes, unbase64(g.sig), VECTORS.signKey), g.name);
    assert.deepEqual([g.parts.task, g.parts.name], [g.task ? sha(g.task) : "-", g.given ? sha(g.given) : "-"], g.name);
  }
  for (const b of VECTORS.bad) {
    const bytes = Buffer.from(b.text, "base64"), p = Object.fromEntries(bytes.toString().trim().split("\n").slice(1).map((l) => [l.split(" ")[0], l.slice(l.indexOf(" ") + 1)]));
    assert.equal(partsOf(bytes), null, b.name);
    const made = messageOf({ ...p, at: Number(p.at) }); // of the same parts comes nothing, or other bytes
    assert.ok(made === null || !made.equals(bytes), b.name);
  }
  assert.deepEqual([new Set(VECTORS.good.map((g) => g.parts.do)), VECTORS.bad.length >= 20], [new Set(NEW), true]);
  assert.deepEqual([fromOf(`t1b 5 ${C}`), fromOf("t1b 5 -"), fromOf(`- 0 ${C}`), fromOf("- 0 -"), fromOf("-")], [{ session: "t1b", made: 5, conv: C }, { session: "t1b", made: 5, conv: null }, { session: null, made: 0, conv: C }, null, null]);
});

test("each word goes to its own kind, once, and the page Phone hears the folder's name, also of the workspace's own", async () => {
  const w = await world(), { m, e, l } = w;
  for (const [i, what] of NEW.entries()) {
    const had = plugs(m, what), { n, r } = await does(w, what);
    assert.deepEqual([r.is, r.session, had.finds.length], ["in", `t${i + 1}`, 1], what);
    assert.deepEqual(had.after, [[what, `t${i + 1}`, ANN.id]]);
    assert.deepEqual(startOf(e.runs[i].labels), { ws: "acme", phone: ANN.id, act: n, name: PARTS[what].who === "shell" ? "Terminal" : "Codex" });
    const begun = lines(m).filter((x) => x.act === n && x.state === "begun");
    assert.deepEqual([begun.length, begun[0].look, "step" in begun[0]], [1, { what, on: PARTS[what].who === "shell" ? "Terminal" : "Codex", how: "Acme" }, false], what);
    assert.equal((await m.ask(l, "start_did", { act: n })).is, "in");
  }
  m.start.more.delete("spec");
  assert.deepEqual((await does(w, "spec")).r, { is: "no", why: "text" }, "a word nobody has a kind for");
  assert.equal(e.runs.length, NEW.length);
});

test("the same number twice at once is one start", async () => {
  const w = await world(), { m, e, l } = w, had = plugs(m, "hand"), a = asked(m, "hand"), [x, y] = await Promise.all([m.ask(l, "start", a.args), m.ask(m.line(), "start", a.args)]);
  assert.deepEqual([x.session, y.session, e.runs.length, had.finds.length], ["t1", "t1", 1, 1]);
  assert.equal((await m.ask(l, "start", a.args)).session, "t1");
  assert.equal(e.runs.length, 1);
});

test("a kind has the message made around what was typed, and the chat shows only what was typed", async () => {
  const w = await world(), { m, e, chat } = w, typed = [], had = plugs(m, "hand", { found: { text: (t) => { typed.push(t); return `Go on from t9.\n${t}`; } } }), { n, r } = await does(w, "hand", { task: "Fix the \"cart\"" });
  assert.equal(r.is, "in");
  assert.deepEqual([had.finds[0].task, ...new Set(typed)], ["Fix the \"cart\"", "Fix the \"cart\""]);
  assert.equal(e.runs[0].argv.at(-1), "Go on from t9.\nFix the \"cart\"");
  assert.deepEqual(chat.said.map((x) => [x[2].n, x[2].text]), [[n, "Fix the \"cart\""]]);
  // Without a word typed the message is there all the same, and an agent that takes none can't have it.
  assert.equal((await does(w, "second")).r.why, "text", "no kind yet");
  plugs(m, "second", { found: { text: () => "Look at it" }, row: { task: "after" } });
  assert.equal((await does(w, "second")).r.why, "changed");
  plugs(m, "second", { found: { text: () => "Look at it" } });
  assert.equal((await does(w, "second")).r.is, "in");
  assert.equal(e.runs[1].argv.at(-1), "Look at it");
  assert.equal((await does(w, "second", { task: "" })).r.is, "in");
  assert.deepEqual([chat.said.length, e.runs.length], [1, 3], "no empty message in the chat");
  // A picture without a word is one.
  m.start.brought = () => ({ files: ["/tmp/a.png"], lacks: [] });
  m.start.pictures = { sent() {} };
  const pic = "0123456789abcdef", a = asked(m, "space", { given: "", pics: sha("a picture") });
  plugs(m, "space");
  assert.equal((await m.ask(w.l, "start", { ...a.args, pics: [pic] })).is, "in");
  assert.deepEqual([chat.said.length, chat.said[1]?.[2].text, chat.said[1]?.[2].pics], [2, "", [pic]]);
});

test("words in front of the whole command: the launcher is found all the same, the task stays off the command line, and no phone can send them", async () => {
  const w = await world(), { m, e, l } = w, file = (n) => `${m.dir}/tasks/${ANN.id}-${n}`, launch = (task) => ({ argv: ["herdr-ws-agent", "codex"], task, checked: "Read it.\n" });
  plugs(m, "second", { found: { launch }, goes: (f, run) => ({ labels: { "herdr.tab": run.tab }, box: ["box-it", "-p", "no writing"] }) });
  const { n, r } = await does(w, "second", { task: "Is the cart right?" }), { argv } = e.runs[0];
  assert.equal(r.is, "in");
  assert.deepEqual(argv.slice(3), ["/bin/zsh", "box-it", "-p", "no writing", "herdr-ws-agent", "--checked", `${file(n)}.preset`, "--task-file", file(n), "codex"]);
  assert.equal(fs.readFileSync(file(n), "utf8"), "Is the cart right?");
  assert.ok(!argv.some((v) => v.includes("cart")));
  // From a phone they're nothing, beside the message, and in it they make it none.
  plugs(m, "hand", { found: { launch } });
  const a = asked(m, "hand");
  assert.equal((await m.ask(l, "start", { ...a.args, box: ["box-it"], goes: { box: ["box-it"] } })).is, "in");
  assert.deepEqual(e.runs[1].argv.slice(3, 6), ["/bin/zsh", "herdr-ws-agent", "--checked"]);
  const b = asked(m, "hand").args;
  assert.equal((await m.ask(l, "start", { ...b, text: Buffer.concat([Buffer.from(b.text, "base64"), Buffer.from("box box-it\n")]).toString("base64") })).why, "text");
});

test("no room for the task or the preset's text: that's said, and what its step made is taken back first", async () => {
  const w = await world(), { m, e, l } = w, { keep } = m.start, launch = (task) => ({ argv: ["herdr-ws-agent", "codex"], task, checked: "Read it.\n" });
  const full = (end) => { m.start.keep = function (file, text) { if (file.endsWith(".preset") === (end === ".preset")) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC", syscall: "write" }); return keep.call(this, file, text); }; };
  const had = makes(m, "spec", { found: { launch } });
  plugs(m, "second", { found: { launch } }); // one without a step
  for (const what of ["spec", "second"]) for (const end of [".preset", ""]) {
    full(end);
    const { n, r } = await does(w, what, { task: "Is the cart right?" });
    assert.deepEqual([r, had.there(n), m.tasks()], [{ is: "no", why: "write" }, false, []], `${what} ${end}`);
    await over(m);
    assert.deepEqual(await m.ask(l, "start_did", { act: n }), { is: "no", why: "write" });
  }
  assert.deepEqual([had.undone().length, e.runs.length], [2, 0]);
  m.start.keep = keep;
});

test("the session it was to belong to is gone: that's said as such, and undone; without one it's the engine's own no", async () => {
  const w = await world(), { m, e } = w, { run } = e;
  e.run = function (c, params, ok, no) { this.runs.push(params); no("not_found"); };
  const had = makes(m, "hand", { goes: () => ({ labels: {}, parent: "t9" }) }), one = await does(w, "hand");
  assert.deepEqual([one.r, had.undone().length, had.there(one.n)], [{ is: "no", why: "from" }, 1, false]);
  plugs(m, "second", { goes: () => ({ labels: {} }) });
  assert.deepEqual((await does(w, "second")).r, { is: "no", why: "engine" });
  e.run = run;
});

test("a name counts by its sum, before the kind is asked, and it's one line of up to 80 signs", async () => {
  const w = await world(), { m, e, l } = w, had = plugs(m, "space"), long = "🙂".repeat(80);
  for (const given of ["Garden", long]) assert.equal((await does(w, "space", { given })).r.is, "in");
  assert.deepEqual(had.finds.map((f) => f.name), ["Garden", long]);
  const a = asked(m, "space", { given: "Garden" }).args, bare = asked(m, "space", { given: "" }).args;
  const bad = [{ ...a, name: "Kitchen" }, { ...a, name: undefined }, { ...a, name: ["Garden"] }, { ...bare, name: "Garden" }, ...["🙂".repeat(81), "two\nlines", " Garden", "a\u200bb", "a  b"].map((given) => asked(m, "space", { given }).args)];
  for (const args of bad) assert.deepEqual(await m.ask(l, "start", args), { is: "no", why: "text" }, JSON.stringify(args.name));
  assert.deepEqual([had.finds.length, e.runs.length], [2, 2]);
  assert.equal((await m.ask(l, "start", bare)).is, "in");
  assert.equal(had.finds[2].name, null);
  assert.ok(!m.file().includes("Garden"), "it isn't written down");
});

test("a shell: no signature, no command of ours, and nothing about it in the chat", async () => {
  const w = await world(), { m, e, h, chat } = w;
  for (const what of ["terminal", "scratch"]) {
    plugs(m, what);
    assert.equal((await does(w, what)).r.is, "in", what);
    assert.deepEqual(Object.keys(e.runs.at(-1)).sort(), ["cwd", "keep", "labels", "no_parent"]);
  }
  await over(m);
  assert.deepEqual([e.runs[0].cwd, chat.began, chat.said, m.tasks(), exitOf("")], [`${h}/work/acme`, [], [], [], null]);
  plugs(m, "space");
  assert.equal((await does(w, "space")).r.is, "in");
  assert.deepEqual(chat.began, [[{ id: "t3", made: 1766480000003 }, "codex"]], "an agent's is");
});

test("only what asks before it acts, or has no agent, goes without a signature", async () => {
  assert.deepEqual([["yes", "agent claude"], ["-", "shell"], ["-", "agent claude"], ["-", "own shell"], ["never", "agent claude"], ["unknown", "agent claude"], ["never", "shell"]].map(([asks, who]) => unsigned({ asks, who })), [true, true, false, false, false, false, false]);
  const w = await world(), { m, e, l } = w;
  // A kind that would run an agent where a shell was asked for, or the other way round.
  plugs(m, "terminal", { found: { launch: () => ({ argv: ["codex"] }) } });
  plugs(m, "space", { found: { launch: () => ({ argv: null }) } });
  plugs(m, "scratch", { row: { asks: "yes" } });
  for (const what of ["terminal", "space", "scratch"]) assert.equal((await does(w, what)).r.why, "changed", what);
  plugs(m, "spec");
  assert.equal((await does(w, "spec", { asks: "never" })).r.why, "signature");
  const forged = asked(m, "spec").args;
  assert.equal((await m.ask(l, "start", { text: Buffer.from(Buffer.from(forged.text, "base64").toString().replace("asks yes", "asks -")).toString("base64"), task: forged.task })).why, "text");
  assert.equal(e.runs.length, 0);
});

test("a place of its own: its labels as they are, never in place of the start's two, and its parent", async () => {
  const w = await world(), { m, e } = w, seen = [];
  plugs(m, "hand", { goes: (f, run) => { seen.push(run.tab); return { labels: { "herdr.space": "sp9", "herdr.tab": run.tab, "ws.phone.is": "helper", "ws.phone": `shop/${BEN.id}/${"0".repeat(16)}`, "ws.phone.name": "Somebody" }, parent: "t9" }; } });
  const { n, r } = await does(w, "hand"), [p] = e.runs;
  assert.equal(r.is, "in");
  assert.deepEqual(p.labels, { "herdr.space": "sp9", "herdr.tab": seen[0], "ws.phone.is": "helper", "ws.phone": `acme/${ANN.id}/${n}`, "ws.phone.name": "Codex" });
  assert.deepEqual([p.parent, "no_parent" in p, /^tb[0-9a-f]{32}$/.test(seen[0])], ["t9", false, true]);
  plugs(m, "second", { goes: () => ({ labels: {} }) });
  assert.equal((await does(w, "second")).r.is, "in", "found by the two alone");
  assert.deepEqual([e.runs[1].no_parent, "parent" in e.runs[1]], [true, false]);
});

test("a name for the tab: in the label alone, in its folder's space or elsewhere; without one it's the agent's", async () => {
  const w = await world(), { m, e } = w;
  plugs(m, "spec", { goes: () => ({ name: "kitchen-list" }) });
  plugs(m, "hand", { goes: () => ({ name: "kitchen-list", labels: { "herdr.tab": "tb9" } }) });
  plugs(m, "space");
  for (const k of ["spec", "hand", "space"]) assert.equal((await does(w, k)).r.is, "in");
  await over(m);
  assert.deepEqual(e.runs.map(({ labels: l }) => [l["ws.phone.name"], Boolean(l["herdr.space"]), l["herdr.tab"] === "tb9"]), [["kitchen-list", true, false], ["kitchen-list", false, true], ["Codex", true, false]]);
  assert.ok(m.file().includes("Codex") && !m.file().includes("kitchen-list") && !m.logs.join().includes("kitchen-list"));
});

test("why not, in the kind's own words, also when it's asked later", async () => {
  const w = await world(), { m, e, l } = w;
  m.start.more.set("spec", { find: async () => ({ why: "off", off: "specs" }) });
  const { n, r } = await does(w, "spec");
  assert.deepEqual([r, await m.ask(l, "start_did", { act: n }), e.runs.length], [{ is: "no", why: "off", off: "specs" }, { is: "no", why: "off", off: "specs" }, 0]);
});

test("steps before the agent: on the disk before they're done, everything compared again behind them, the note gone once it's over", async () => {
  const w = await world(), { m, e } = w, had = makes(m, "spec", { point: (now) => now === "before" && had.disk.push(lines(m).at(-1)) });
  had.disk = [];
  const { n, r } = await does(w, "spec");
  assert.equal(r.is, "in");
  await over(m);
  assert.deepEqual([had.disk[0].step, had.disk[0].note], ["tree", { print: sha(n) }]);
  assert.deepEqual(lines(m).map((x) => [x.state, x.step ?? null, x.note ? "note" : null]), [["begun", "tree", "note"], ["begun", "tree", "note"], ["begun", "run", null], ["in", null, null]]);
  assert.deepEqual([had.finds.map((f) => f.made === null), e.runs[0].cwd, had.undone(), had.there(n)], [[true, false], fs.realpathSync(`${w.h}/made-${n}`), [], true]);
  assert.equal(m.presses.of({ act: n, phone: ANN.id }).note, undefined);
  m.presses.acts = null;
  assert.equal(m.presses.of({ act: n, phone: ANN.id }).note, undefined, "nor when it's read again");
  // What's there then asks less than what was signed for: nothing runs, and it's taken back.
  let asks = "yes";
  const later = makes(m, "spec", { point: (now) => { if (now === "made") asks = "never"; } }), { find } = m.start.more.get("spec");
  m.start.more.get("spec").find = async (...a) => { const f = await find(...a); f.row.asks = asks; return f; };
  const two = await does(w, "spec");
  assert.deepEqual([two.r.why, later.undone().map((u) => u[0]), later.there(two.n), e.runs.length], ["changed", [two.n], false, 1]);
});

test("the engine's own no, and a session that ended at once and was taken away: undone before the phone hears no", async () => {
  const w = await world(), { h, m, e, l } = w, had = makes(m, "spec");
  e.answers = "refuse";
  fs.writeFileSync(`${h}/hold`, "");
  const a = asked(m, "spec"), asking = m.ask(l, "start", a.args);
  await until(() => had.undone().length);
  assert.deepEqual([(await Promise.race([asking, wait(100)])) ?? null, had.there(a.n)], [null, true], "not before it's through");
  fs.rmSync(`${h}/hold`);
  assert.deepEqual([await asking, had.there(a.n), had.undone()], [{ is: "no", why: "engine" }, false, [[a.n, "begun", { print: sha(a.n) }]]]);
  e.answers = "ok";
  e.plays = (t) => e.ends(t, 1, "not signed in");
  const { n, r } = await does(w, "spec");
  assert.deepEqual([r.is, r.why, e.terminals.size, had.there(n), had.undone().length], ["no", "ended", 0, false, 2]);
  assert.deepEqual((await m.ask(l, "start_did", { act: n })).why, "ended");
});

test("no answer at all: nobody can tell, and nothing is undone, then or later", async () => {
  const w = await world(), { m, e, l } = w, had = makes(m, "spec");
  e.answers = "lost";
  e.once("run", () => { for (const s of e.socks) s.destroy(); });
  looks(m);
  const { n, r } = await does(w, "spec");
  await over(m);
  await wait(300);
  assert.deepEqual([r, await m.ask(l, "start_did", { act: n }), had.undone(), had.there(n)], [{ is: "unsure" }, { is: "unsure" }, [], true]);
});

test("it can't be signed in, and the engine doesn't take it away: no no and no undo, it's asked again, and then nobody can tell", async () => {
  const w = await world({ look: () => ({ why: "signin" }), times: { ...TIMES, answer: 200 } }), { m, e, l } = w, had = makes(m, "spec");
  looks(m);
  for (const how of ["cut", "no"]) {
    e.stays = how;
    m.start.times.looks = 60000; // its seconds are over when the test says so
    const kills = () => e.calls.filter(([c]) => c === "terminal.kill").length, killed = kills();
    const { n } = await does(w, "spec"), did = () => m.ask(l, "start_did", { act: n }), before = had.undone().length;
    await until(() => kills() > killed + 1, 20000); // asked again: with a no each time that's after two seconds of trying (start.js clear())
    assert.deepEqual([(await did()).is, had.undone().length, had.there(n)], ["running", before, true], how);
    if (how === "cut") { // the line is there again
      e.stays = null;
      await until(async () => (await did()).is !== "running");
      assert.deepEqual([(await did()).why, had.there(n), e.terminals.size], ["signin", false, 0]);
      continue;
    }
    m.start.times.looks = 0;
    await until(() => m.events(l).at(-1)?.is === "unsure", 20000); // the try that's under way has two seconds of its own
    await over(m);
    await wait(200);
    assert.deepEqual([await did(), had.there(n), had.undone().length], [{ is: "unsure" }, true, before]);
  }
});
test("its session is taken away and its program doesn't end: undone only once it did", async () => {
  const w = await world({ look: () => ({ why: "signin" }), times: { ...TIMES, answer: 200, looks: 5000 } }), { m, e, l } = w, had = makes(m, "spec");
  let agent;
  e.plays = (t) => { agent = spawn("/bin/sleep", ["60"], { detached: true, stdio: "ignore" }); t.foreground = { pid: agent.pid, name: "claude", cwd: t.cwd }; };
  const { n } = await does(w, "spec"), did = () => m.ask(l, "start_did", { act: n });
  await until(() => e.calls.some(([c]) => c === "terminal.rm"));
  await wait(600);
  assert.deepEqual([(await did()).is, had.undone().length, had.there(n), e.terminals.size], ["running", 0, true, 0]);
  agent.kill("SIGKILL");
  await until(async () => (await did()).is !== "running");
  assert.deepEqual([(await did()).why, had.there(n)], ["signin", false]);
});
test("the four starts of before: a no, whatever the engine does", async () => {
  const w = await world({ look: () => ({ why: "signin" }) }), { m, e } = w;
  plugs(m, "start");
  e.stays = "no";
  assert.equal((await does(w, "start", { task: "Go", who: "agent codex" })).r.why, "signin");
});

test("switched off between a step and the agent: undone, and the phone hears no more than of any workspace that's off", async () => {
  const w = await world(), { h, m, e } = w, had = makes(m, "spec", { point: (now) => now === "made" && fs.writeFileSync(`${h}/off.json`, JSON.stringify(["acme"])) });
  const { n, r } = await does(w, "spec");
  assert.deepEqual([r, had.undone().map((u) => u[0]), had.there(n), e.runs.length, lines(m).at(-1).state], [{ error: "not_there" }, [n], false, 0, "void"]);
});

test("an undo that fails is asked again at the next look, until it's through the start runs, and then it's the no it was", async () => {
  const w = await world({ times: { ...TIMES, answer: 1000 } }), { h, m, e, l } = w, had = makes(m, "spec");
  e.answers = "refuse";
  fs.writeFileSync(`${h}/fail`, "");
  const { n, r } = await does(w, "spec");
  await over(m);
  const did = () => m.ask(l, "start_did", { act: n });
  assert.deepEqual([r.is, (await did()).is, (await did()).step, had.undone().length], ["running", "running", "begins", 1], "asking doesn't ask it");
  m.start.look();
  await until(() => had.undone().length === 2);
  await wait(50);
  assert.deepEqual([(await did()).is, had.there(n)], ["running", true]);
  fs.rmSync(`${h}/fail`);
  m.start.look();
  await until(() => m.events(l).at(-1)?.is === "no");
  assert.deepEqual([m.events(l).at(-1), await did(), had.there(n), had.undone().length], [{ is: "no", why: "engine" }, { is: "no", why: "engine" }, false, 3]);
});

test("what a step said when it failed is told once its undo got through, stands nowhere on the disk, and the next program says never", async () => {
  const w = await world({ times: { ...TIMES, answer: 500 } }), { h, m, l } = w, had = makes(m, "spec"), kind = m.start.more.get("spec"), { prepare } = kind, no = { is: "no", why: "tree", said: "fatal: no room left", off: "specs" };
  kind.prepare = async (...a) => { await prepare(...a); return no; };
  const fails = async () => { fs.writeFileSync(`${h}/fail`, ""); const s = await does(w, "spec"); await over(m); assert.equal((await m.ask(l, "start_did", { act: s.n })).is, "running"); fs.rmSync(`${h}/fail`); return s.n; };
  const one = await fails();
  m.start.look();
  await until(() => m.events(l).at(-1)?.is === "no");
  assert.deepEqual([m.events(l).at(-1), await m.ask(l, "start_did", { act: one }), had.there(one)], [no, no, false]);
  const two = await fails();
  await m.stop();
  const next = mac(h), its = makes(next, "spec"), line = next.line();
  ends.push(() => next.stop());
  next.start.look();
  await until(async () => (await next.ask(line, "start_did", { act: two })).is === "never");
  assert.equal(its.there(two), false);
  const files = fs.readdirSync(m.dir, { recursive: true }).map((f) => path.join(m.dir, f)).filter((f) => fs.statSync(f).isFile());
  assert.ok(files.length && !files.some((f) => fs.readFileSync(f, "utf8").includes("no room left")));
});

test("each kind is asked for its own: what still runs, what's let go, what was kept, and all of them to tidy, once each", async () => {
  const w = await world(), { m, l } = w, asks = [], own = { runsOn: (x) => { asks.push(["runsOn", x.act]); return on; }, lets: (x) => asks.push(["lets", x.act]), kept: () => ({ said: "mine" }), tidy: () => asks.push(["tidy"]) };
  let on = true;
  const spec = makes(m, "spec", own), both = { tidy: () => asks.push(["both"]), runsOn: () => assert.fail("another kind's"), lets: () => assert.fail("another kind's") };
  m.start.more.set("hand", both).set("second", both);
  const a = asked(m, "spec"), x = { act: a.n, phone: ANN.id, ws: "acme", what: "start", sum: "0" };
  m.presses.known().set(`${ANN.id} ${a.n}`, x);
  m.presses.begin(x, { was: null, to: null, by: { text: a.args.text }, look: { what: "spec", on: "Codex", how: "Acme" }, step: "tree", note: { print: sha(a.n) } });
  m.start.look();
  await wait(50);
  assert.deepEqual([(await m.ask(l, "start_did", { act: a.n })).step, spec.undone(), asks.filter((q) => q.length === 1)], ["tree", [], [["tidy"], ["both"]]]);
  on = false;
  m.start.look();
  await until(() => x.state === "void");
  assert.deepEqual([await m.ask(l, "start_did", { act: a.n }), spec.undone().length, asks.filter((q) => q[0] === "lets")], [{ is: "never", step: "tree" }, 1, [["lets", a.n]]]);
  const y = { ...x, act: number(), state: "no", why: "tree", by: { text: a.args.text } };
  m.presses.known().set(`${ANN.id} ${y.act}`, y);
  assert.deepEqual(await m.ask(l, "start_did", { act: y.act }), { is: "no", why: "tree", said: "mine" });
});

// The program is killed in the middle, and another one begins.
async function killed(point, { how = null, holds = false, when, times = TIMES } = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), act = number(), p = spawn(process.execPath, [fileURLToPath(import.meta.url), "child", h, act, point], { stdio: ["ignore", "ignore", "inherit"] }), kill = () => p.kill("SIGKILL");
  console.log("HOME", h);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close());
  if (holds) fs.writeFileSync(`${h}/hold`, "");
  if (how) { e.answers = how; if (!when) e.once("run", kill); }
  const gone = new Promise((r) => p.on("exit", (c, s) => r(endOf(c, s)))), late = setTimeout(() => p.kill("SIGTERM"), 20000);
  if (when) { await until(() => when(h), 15000); kill(); }
  assert.equal(await gone, "SIGKILL");
  clearTimeout(late);
  e.answers = "ok";
  const m = mac(h, { times }), had = makes(m, "spec"), l = m.line();
  ends.push(() => m.stop());
  return { h, e, m, l, act, had, did: () => m.ask(l, "start_did", { act }) };
}
for (const point of ["before", "made"]) test(`killed in a step, ${point === "made" ? "the thing made" : "before it's made"}: undone by the next program with that step's note, and only then never`, async () => {
  const { h, m, l, e, act, had, did } = await killed(point, { holds: true });
  assert.deepEqual([had.there(act), (await did()).step], [point === "made", "tree"], "nobody looked yet");
  looks(m);
  await until(() => had.undone().length);
  assert.deepEqual([(await did()).is, had.there(act)], ["running", point === "made"]);
  fs.rmSync(`${h}/hold`);
  await until(() => m.events(l).length);
  assert.deepEqual([m.events(l), await did(), had.there(act), had.undone(), e.runs.length], [[{ is: "never", step: "tree" }], { is: "never", step: "tree" }, false, [[act, "begun", { print: sha(act) }]], 0]);
});
test("killed right after the run, and the session isn't listed yet: it runs, and only an old one is unsure", async () => {
  const { h, m, e, l, act, had, did } = await killed("", { how: "lost", times: { ...TIMES, answer: 600, looks: 6000 } });
  looks(m);
  await until(() => m.reads.engine.state === "running");
  const now = await did();
  assert.deepEqual([now.is, now.step], ["running", "begins"]);
  e.add({ cwd: h, argv: [], labels: e.runs[0].labels });
  await until(() => m.events(l).length);
  assert.deepEqual([m.events(l)[0].is, (await did()).is, had.undone()], ["in", "in", []]);
});
test("killed from the run on: in by its label, else unsure, and nothing is undone", async () => {
  for (const [how, is] of [["never", "in"], ["lost", "unsure"]]) {
    const { m, e, act, had, did } = await killed("", { how });
    looks(m);
    await until(async () => (await did()).is === is);
    await wait(200);
    assert.deepEqual([(await did()).is, had.undone(), had.there(act), e.runs.length], [is, [], true, 1]);
  }
});
test("killed while what the engine refused was being undone: it's still a no, so the next program goes on with it", async () => {
  const { h, m, act, had, did, e } = await killed("", { how: "refuse", holds: true, when: (h) => fs.existsSync(`${h}/undone`) && fs.readFileSync(`${h}/undone`, "utf8").endsWith("\n") }); // the file is there a moment before its line
  assert.deepEqual([(await did()).is, had.there(act)], ["running", true]);
  fs.rmSync(`${h}/hold`);
  looks(m);
  await until(async () => (await did()).is === "never");
  assert.deepEqual([had.there(act), had.undone().length, had.undone()[1][2], e.runs.length], [false, 2, { print: sha(act) }, 1]);
});
});
}
