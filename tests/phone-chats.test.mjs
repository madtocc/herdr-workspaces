// A phone's messages to the assistant and to another always-on agent: written as the Mac's part for phones does it, answered by the
// background runner's or a window's own code over the same files. The model is a stand-in that keeps each prompt it's given.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { world, row, until, number, put, finding } from "./phone-tasks-world.mjs";
import { AlwaysChat } from "../mods/ws-switcher/phone/alwayschat.js";
import * as F from "../mods/ws-switcher/alwaysfacts.js";

const { AlwaysStore } = await import("./phone-takers-store.mjs");
const { AlwaysRunner } = await import("../mods/ws-switcher/alwaysrun.js");
const sh = (cmd, args, o = {}) => new Promise((r) => execFile(cmd, args, { timeout: 20000, ...o }, (e, stdout, stderr) => r({ code: e ? e.code || 1 : 0, stdout, stderr })));
const read = async (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const write = async (f, text, was) => {
  if (was !== undefined && (await read(f)) !== was) throw new Error("it changed meanwhile");
  const tmp = `${f}.${number()}`;
  fs.writeFileSync(tmp, text); fs.renameSync(tmp, f);
};
const HELPER = { ws: "docs", agent: "helper", gen: "g1" }, WATCHER = { ws: "acme", agent: "watcher", gen: "g2" };
const folder = (w, a) => `${w.on}/${a.ws}/${a.agent}`;
const chatOf = (w, a = HELPER) => F.parseChat(fs.existsSync(`${folder(w, a)}/chat.json`) ? fs.readFileSync(`${folder(w, a)}/chat.json`, "utf8") : null);
const used = (w, a = HELPER) => { try { return F.turnsToday(F.parseState(fs.readFileSync(`${folder(w, a)}/state.json`, "utf8"))); } catch { return 0; } };
const useUp = (w, a, all) => put(`${folder(w, a)}/state.json`, F.serializeState(F.useTurns({ ...F.stateFor(all), checks: {} }, 500)));
const agentOf = (w, a) => ({ ...F.parseAgentsFile(fs.readFileSync(`${w.on}/${a.ws}/agents.json`, "utf8")).agents.find((x) => x.id === a.agent), ws: a.ws });

// Somebody who answers. says(prompt): the model's answer, or what the turn itself gives. open: whether a window is.
function answerer(w, { inbox = null, says = () => ({ reply: "One thing.", actions: [] }), open = () => false } = {}) {
  const prompts = [], shared = { "workspaces.defs": ["acme", "blog", "docs"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), dir: `${w.h}/.herdr/workspaces/${id}`, root: `${w.h}/work/${id}`, folders: id === "acme" ? [`${w.h}/work/acme/store`] : [] })) };
  const exec = async (cmd, args, o) => (inbox && String(args[0]).endsWith("/herdr-ws-inbox") ? { code: 0, stdout: JSON.stringify(inbox), stderr: "" } : sh(cmd, args, o));
  const run = new AlwaysRunner({ home: () => w.h, exec, readTextFile: read, writeTextFile: write, defs: () => shared["workspaces.defs"], presetsFor: () => [], log() {}, secretCli: () => "/none/bin/herdr-ws-secret" });
  run.model = async (_a, prompt) => { prompts.push(prompt); const r = await says(prompt, prompts.length); return r.ok === false ? r : { ok: true, provider: "claude", stdout: JSON.stringify({ type: "result", is_error: false, structured_output: r, result: JSON.stringify(r) }), stderr: "" }; };
  const s = new AlwaysStore({ list: async (d) => fs.readdirSync(d), home: () => w.h, exec: sh, readTextFile: read, writeTextFile: write, watchFolder: () => new Promise(() => {}), shared: (k) => shared[k], setShared() {}, notify() {}, openFile() {}, runner: () => run });
  const t = setInterval(() => { s.chatAt = 0; s.chatLook(open()); }, 20);
  return { run, s, prompts, end: () => clearInterval(t) };
}
async function on(opts, fn) {
  const w = await world(opts), its = [];
  w.runner(true);
  put(`${folder(w, HELPER)}/state.json`, F.serializeState(F.stateFor(agentOf(w, HELPER))));
  const start = () => { const m = w.start(); new AlwaysChat({ reads: m.reads, does: m.does, tasks: m.tasks, home: w.h }); return { ...m, chat: (a = HELPER, more = {}) => m.ask("always_chat", { ws: a.ws, agent: a.agent, ...more }), say: (text, a = HELPER, act = number(), more = {}) => m.ask("always_say", { ...a, act, text, ...more }), unsay: (turn, again, a = HELPER) => m.ask("always_unsay", { ws: a.ws, agent: a.agent, act: number(), turn, again }) }; };
  try { await fn(w, start(), (o) => { const t = answerer(w, o); its.push(t); return t; }); } finally { for (const t of its) t.end(); await w.close(); }
}
const mac = (w, id, text, a = HELPER, more = {}) => put(`${folder(w, a)}/.chat-in/${id}.json`, { id, kind: "ask", text, at: Date.now(), ...more });
const answered = async (m, turn, a) => until(async () => (await m.chat(a)).turns.find((t) => t.id === `${turn}-a`));

test("a message stays while nobody can answer, is answered once somebody can, once, and counts", () => on({}, async (w, m, answers) => {
  w.runner(false);
  const act = number(), r = await m.say("How is the invoice?", HELPER, act);
  assert.equal(r.is, "in");
  let c = await m.chat();
  assert.deepEqual([c.by, c.waiting.why, c.turns.map((t) => [t.by, t.is])], ["nobody", "nobody", [["me", "waits"]]]);
  w.runner(true);
  const t = answers();
  assert.equal((await answered(m, r.turn)).text, "One thing.");
  assert.equal((await m.say("How is the invoice?", HELPER, act)).turn, r.turn);
  c = await m.chat();
  assert.deepEqual([c.by, c.waiting, c.turns.map((x) => x.is), c.limit.used, t.prompts.length, used(w)], ["runner", null, ["said", "said"], 1, 1, 1]);
}));

for (const a of [HELPER, WATCHER]) test(`${a.agent}: at the limit a phone's message asks no model and stays; the Mac's own is answered and never counted`, () => on({}, async (w, m, answers) => {
  useUp(w, a, agentOf(w, a));
  const t = answers(), r = await m.say("And now?", a);
  const c = await until(async () => { const x = await m.chat(a); return x.waiting?.why === "limit" ? x : null; });
  assert.deepEqual([c.turns.map((x) => x.is), t.prompts.length], [["waits"], 0]);
  mac(w, "w-1", "From the Mac", a);
  await answered(m, "w-1", a);
  assert.deepEqual([t.prompts.length, used(w, a)], [1, 500]);
  // Tried again on the Mac it's the Mac's.
  put(`${folder(w, a)}/.chat-in/w-2.json`, { id: "w-2", kind: "retry", turn: r.turn, at: Date.now() });
  await answered(m, r.turn, a);
  assert.deepEqual([t.prompts.length, used(w, a), chatOf(w, a).turns.find((x) => x.id === r.turn).from], [2, 500, undefined]);
}));

test("a turn is given back when nothing was sent, and kept when it failed after that", () => on({}, async (w, m, answers) => {
  answers({ says: (_p, n) => (n === 1 ? { ok: false, used: false, error: "It needs a sign-in" } : { ok: false, error: "It ended with exit 1" }) });
  const a = await m.say("One");
  assert.deepEqual([(await answered(m, a.turn)).is, used(w)], ["failed", 0]);
  await until(() => chatOf(w).running === null);
  const b = await m.say("Two");
  await answered(m, b.turn);
  assert.equal(used(w), 1);
}));

// Fault test 1.
// Four homes side by side, 50 times each, so that it's over in half a minute.
test("two programs and one message at the same moment, 200 times: one answer, one turn", { timeout: 170000 }, () => Promise.all([1, 2, 3, 4].map(() => on({}, async (w) => {
  const a = agentOf(w, HELPER), TIMES = (Number(process.env.TIMES) || 200) / 4, two = [answerer(w), answerer(w)];
  for (const t of two) t.end();
  put(`${w.on}/docs/agents.json`, F.serializeAgentsFile({ ...F.emptyAgentsFile(), agents: [{ ...a, dailyTurns: 100000 }] }));
  const big = agentOf(w, HELPER);
  for (let i = 0; i < TIMES; i++) {
    put(`${folder(w, HELPER)}/.chat-in/p-${i}.json`, { id: `p-${i}`, kind: "ask", text: `Number ${i}`, at: Date.now(), from: "phone", without: [] });
    await Promise.all(two.map((t) => t.run.chatPump(big)));
    if (!chatOf(w).turns.some((t) => t.id === `p-${i}-a`)) assert.fail(`${i} has no answer: ${JSON.stringify(chatOf(w).turns.at(-1))}`);
  }
  assert.deepEqual([two[0].prompts.length + two[1].prompts.length, used(w)], [TIMES, TIMES]);
}))));

test("an answer that comes after somebody else began it anew is dropped, also while that one still writes", () => on({}, async (w) => {
  const held = (text) => { let go; const until = new Promise((r) => { go = r; }), t = answerer(w, { says: async () => { await until; return { reply: text, actions: [] }; } }); t.end(); return { ...t, go }; };
  const slow = held("Late"), quick = held("In time"), a = agentOf(w, HELPER), said = () => chatOf(w).turns.filter((t) => t.role === "agent").map((t) => t.text);
  mac(w, "w-1", "Hello");
  const first = slow.run.chatPump(a);
  await until(() => slow.prompts.length === 1);
  const c = chatOf(w);
  put(`${folder(w, HELPER)}/chat.json`, F.serializeChat({ ...c, running: { ...c.running, at: Date.now() - F.CHAT_RUNNING_STALE_MS - 1 } }));
  const second = quick.run.chatPump(a);
  await until(() => quick.prompts.length === 1);
  slow.go(); await first;
  assert.deepEqual(said(), []);
  quick.go(); await second;
  assert.deepEqual(said(), ["In time"]);
}));

// Fault test 5.
const SECRET = /Zeppelin/;
test("nothing of a workspace that's off is in the prompt or in what's sent", () => on({ rows: [row("t-1", { title: "Invoice" }), row("t-2", { ws: "blog", title: "Zeppelin launch" }), row("t-3", { title: "Zeppelin site", project: null, run: { n: 1, id: "x", ws: "blog" } })], bodies: { "t-2": { ask: "Zeppelin ask", texts: { "mail/m-t-2": "Zeppelin text" } } } }, async (w, m, answers) => {
  const t = answers({ says: () => ({ reply: "The invoice, and the Zeppelin launch.", actions: [] }) });
  mac(w, "w-1", "What is open?");
  assert.match((await answered(m, "w-1")).text, SECRET);
  assert.match(t.prompts[0], SECRET);
  assert.ok(chatOf(w).turns.at(-1).about.includes("blog"));
  w.off("blog"); put(`${w.h}/.herdr/phone/options.json`, { v: 1, off: ["blog"] });
  const c = await until(async () => { const x = await m.chat(); return x.turns.at(-1).is === "withheld" ? x : null; });
  assert.deepEqual([c.turns.at(-1).text, SECRET.test(JSON.stringify(c)), JSON.stringify(c).includes("blog")], ["", false, false]);
  t.end();
  const u = answers(), r = await m.say("And for me?");
  const its = await answered(m, r.turn);
  assert.equal(its.is, "said", its.text);
  assert.ok(u.prompts[0].includes("Invoice"));
  assert.doesNotMatch(u.prompts[0], /Zeppelin|blog|What is open/i);
}));

test("the rows of What needs me? go with the answer, and nothing dark in them, asked again each time", () => on({ rows: [row("t-1", { title: "Invoice", state: "needs", why: "result" }), row("t-2", { ws: "blog", title: "Zeppelin launch" })], findings: [finding("f-1", { title: "Red build" }), finding("f-2", { title: "Zeppelin down", source: "site", evidence: [] })] }, async (w, m, answers) => {
  const its = (home, agent, title, o) => ({ workspace: home, home, agent, agentName: agent, title, findingId: null, task: null, ...o });
  const inbox = { notes: [], sections: {
    agents: [its("docs", "helper", "Invoice", { workspace: "acme", task: "t-1", findingId: "t-1" }), its("acme", "watcher", "Red build", { findingId: "f-1" }), its("acme", "watcher", "Zeppelin down", { findingId: "f-2" }), its("acme", "watcher", "The Zeppelin site can't be read")],
    review: [{ workspace: "acme", id: "AC-1", title: "Shop page" }, ...Array.from({ length: 9 }, (_, i) => ({ workspace: "acme", id: `AC-${i + 2}`, title: "More" }))], prs: Array.from({ length: 9 }, (_, i) => ({ workspace: "acme", number: i, title: "Change" })) } };
  const t = answers({ inbox });
  const r = await m.say("What needs me?"), a = await answered(m, r.turn);
  assert.equal(t.prompts.length, 0);
  assert.equal(a.needs?.length, 20, a.text);
  assert.deepEqual(a.needs.slice(0, 5), [{ title: "Invoice", task: "t-1" }, { title: "Red build", ws: "acme", agent: "watcher", finding: "f-1" }, { title: "Zeppelin down", ws: "acme", agent: "watcher", finding: "f-2" }, { title: "The Zeppelin site can't be read", ws: "acme", agent: "watcher" }, { title: "AC-1 Shop page", ws: "acme" }]);
  // The same answer, once one is off: what a source of that one brought is out of it. And with Acme off the whole answer stays here.
  w.off("blog");
  const now = await until(async () => { const x = (await m.chat()).turns.at(-1); return x.needs?.[2].title !== "Zeppelin down" ? x : null; });
  assert.deepEqual([now.is, now.needs[2].title, SECRET.test(JSON.stringify(now))], ["said", "AC-1 Shop page", false]);
  w.off("acme");
  assert.deepEqual(await until(async () => { const x = (await m.chat()).turns.at(-1); return x.is === "withheld" ? [x.text, x.needs] : null; }), ["", undefined]);
  // One that belongs to no workspace isn't a phone's to have.
  w.off();
  Object.assign(inbox.sections, { agents: [], review: [], prs: [], blocked: [{ workspace: null, kind: "agent", name: "Somewhere" }, { workspace: "acme", kind: "agent", name: "Here" }] });
  const again = await m.say("What needs me?");
  assert.deepEqual((await answered(m, again.turn)).needs, [{ title: "Here", ws: "acme" }]);
}));

test("another agent's findings from a source of a workspace that's off, too, and one switched off after the message was written", () => on({ findings: [finding("f-1", { title: "Red build" }), finding("f-2", { title: "Zeppelin down", source: "site", evidence: [{ source: "site", id: "s1", at: Date.now(), author: "Robin", text: "Zeppelin", thread: "x" }] })] }, async (w, m, answers) => {
  const r = await m.say("What is wrong?", WATCHER);
  put(`${w.h}/.herdr/phone/options.json`, { v: 1, off: ["blog"] });
  const t = answers();
  await answered(m, r.turn, WATCHER);
  assert.ok(t.prompts[0].includes("Red build"));
  assert.doesNotMatch(t.prompts[0], SECRET);
}));

test("a phone never changes how an agent is set up, and a message only a window can answer holds up nobody", () => on({}, async (w, m, answers) => {
  const t = answers({ says: () => ({ reply: "", setup: "Check every hour", actions: [] }) });
  let set = 0; t.run.onSetup = async () => { set++; };
  const r = await m.say("Check every hour");
  assert.match((await answered(m, r.turn)).text, /on your Mac, in Setup/);
  assert.equal(set, 0);
  t.run.onSetup = null;
  mac(w, "w-1", "Watch the docs", WATCHER, { kind: "setup" });
  const q = await m.say("What is wrong?", WATCHER);
  await answered(m, q.turn, WATCHER);
  assert.deepEqual(chatOf(w, WATCHER).pending, ["w-1"]);
}));

test("a Cancel and a Try again that are taken twice count once", () => {
  const take = (c, ...l) => l.reduce((x, r) => F.takeRequest(x, r, 1), c), ask = { id: "p-1", kind: "ask", text: "One", at: 1 }, cancel = { id: "p-2", kind: "cancel", turn: "p-1", at: 2 }, again = { id: "p-3", kind: "retry", turn: "p-1", at: 3 };
  let c = take(F.emptyChat({ gen: "g1" }), ask, cancel, again, ask, cancel);
  assert.deepEqual([c.pending, c.turns[0].cancelled], [["p-1"], undefined]);
  c = take(F.giveAnswer(c, "p-1", { error: "It ended" }), again);
  assert.deepEqual(c.pending, []);
});

test("Cancel and Try again, also before anybody took the message, and what's refused", () => on({}, async (w, m, answers) => {
  const r = await m.say("One");
  assert.equal((await m.unsay(r.turn)).is, "in");
  assert.deepEqual((await m.chat()).turns.map((t) => t.is), ["cancelled"]);
  assert.equal((await m.unsay(r.turn)).why, "state");
  assert.equal((await m.unsay("nothing")).why, "gone");
  const t = answers();
  await until(() => chatOf(w).turns[0]?.cancelled);
  assert.equal((await m.unsay(r.turn, true)).is, "in");
  await answered(m, r.turn);
  assert.equal(t.prompts.length, 1);
  assert.deepEqual([(await m.say("  ")).why, (await m.say("x".repeat(4001))).why, (await m.say("x", { ...HELPER, gen: "old" })).why], ["text", "long", "gone"]);
  put(`${folder(w, HELPER)}/chat.json`, "{");
  assert.deepEqual([(await m.say("x")).why, (await m.chat()).waiting.why], ["damaged", "busy"]);
}));

test("an open window has a message to itself for 20 seconds, then the runner takes it", () => on({}, async (w, m, answers) => {
  const t = answers({ open: () => true });
  mac(w, "w-1", "Now");
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(t.prompts.length, 0);
  for (const [k, at] of t.s.chatIn) t.s.chatIn.set(k, at - 21000);
  put(`${folder(w, HELPER)}/.chat-in/w-1.json`, { id: "w-1", kind: "ask", text: "Now", at: Date.now() - 21000 });
  await answered(m, "w-1");
  assert.equal(t.prompts.length, 1);
}));
