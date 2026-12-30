// A phone's messages to the assistant and to another always-on agent: written as the Mac's part for phones does it, answered by the
// background runner's or a window's own code over the same files. The model is a stand-in that keeps each prompt it's given.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { world, row, until, number, put, finding, ANN } from "./phone-tasks-world.mjs";
import { AlwaysChat } from "../mods/ws-switcher/phone/alwayschat.js";
import * as F from "../mods/ws-switcher/alwaysfacts.js";
import { aboutOf } from "../mods/ws-switcher/alwaysphone.js";
import { newsOf } from "../mods/ws-switcher/assistfacts.js";
import { eveningMessage } from "../mods/ws-switcher/assistday.js";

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
  opts.before?.(w);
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
  // The first one may be in the middle of a look when it's ended, and answer this one, too: whoever did was told the same.
  const told = [...t.prompts.slice(1), ...u.prompts];
  assert.equal(told.length, 1);
  assert.ok(told[0].includes("Invoice"));
  assert.doesNotMatch(told[0], /Zeppelin|blog|What is open/i);
}));

test("the rows of What needs me? go with the answer, and nothing dark in them, asked again each time", () => on({ rows: [row("t-1", { title: "Invoice", state: "needs", why: "result" }), row("t-2", { ws: "blog", title: "Zeppelin launch" })], findings: [finding("f-1", { title: "Red build" }), finding("f-2", { title: "Zeppelin down", source: "site", evidence: [] })] }, async (w, m, answers) => {
  for (let i = 1; i <= 10; i++) put(`${w.h}/.herdr/workspaces/acme/tasks/AC-${i}.md`, `---\nid: AC-${i}\ntitle: More\nstatus: review\n---\n`);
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

// One program takes beside its own answer (chatLook, chatSoon), so a take can have read a Cancel that another one takes in and removes, and come
// to the conversation when the message is being answered again. Here it's held until just then.
for (const [who, a, kind] of [["the assistant", HELPER, "ask"], ["another agent", WATCHER, "ask"], ["a setup in a window", WATCHER, "setup"]]) test(`${who}: a Cancel that's taken late doesn't let go of what was tried again since, and one in time does`, { timeout: 60000 }, () => on({}, async (w, m, answers) => {
  let go = null;
  const t = answers({ says: () => new Promise((r) => { go = () => r({ reply: "One thing.", actions: [] }); }) }), x = agentOf(w, a), { run } = t, edit = run.editChat;
  t.end();
  if (kind === "setup") t.s.setup.attach(run);
  const asked = (n) => until(() => t.prompts.length === n), now = Date.now();
  mac(w, "w-1", "One", a, { kind, at: now });
  mac(w, "w-2", undefined, a, { kind: "cancel", turn: "w-1", at: now + 1 });
  let free, held = false;
  run.editChat = async (...l) => { run.editChat = edit; held = true; await new Promise((r) => { free = r; }); return edit.apply(run, l); };
  const late = run.chatTake(x);
  await until(() => held);
  await run.chatTake(x);
  assert.equal(chatOf(w, a).turns[0].cancelled, true);
  mac(w, "w-3", undefined, a, { kind: "retry", turn: "w-1", at: now + 2 });
  let pump = run.chatPump(x);
  await asked(1);
  free();
  await late;
  go();
  await pump;
  let c = chatOf(w, a);
  assert.deepEqual([c.turns.map((y) => y.id), c.pending, c.running, t.prompts.length], [["w-1", "w-1-a"], [], null, 1]);
  // In time: the answer under way is let go of at once, also when Try again is taken in with it, and that one is answered.
  mac(w, "w-4", "Two", a, { kind, at: now + 3 });
  pump = run.chatPump(x);
  await asked(2);
  mac(w, "w-5", undefined, a, { kind: "cancel", turn: "w-4", at: now + 4 });
  mac(w, "w-6", undefined, a, { kind: "retry", turn: "w-4", at: now + 5 });
  await run.chatTake(x);
  await asked(3);
  go();
  await pump;
  c = chatOf(w, a);
  assert.deepEqual([c.turns.slice(2).map((y) => y.id), c.pending, c.running, t.prompts.length], [["w-4", "w-4-a"], [], null, 3]);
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

test("it ended before its last line: a message that's no longer kept, and a cancel that was tried again since, aren't said to be never", () => on({}, async (w, m) => {
  w.runner(false);
  m.presses.end = () => {};
  const said = number(), cancel = number(), id = (act) => `${ANN.id}-${act}`, its = id(said);
  await m.say("How is the invoice?", HELPER, said);
  await m.ask("always_unsay", { ws: "docs", agent: "helper", act: cancel, turn: its });
  assert.deepEqual((await m.chat()).turns.map((x) => x.is), ["cancelled"]);
  await m.end();
  const file = `${folder(w, HELPER)}/chat.json`, inbox = `${folder(w, HELPER)}/.chat-in`, sets = fs.readFileSync(`${m.dir}/sets.jsonl`, "utf8"), turn = (x, more = {}) => ({ id: x, role: "me", kind: "ask", text: "Hi", at: 1, ...more });
  const did = async (act, turns, pending = []) => { for (const f of fs.readdirSync(inbox)) fs.rmSync(`${inbox}/${f}`); put(file, F.serializeChat({ ...F.emptyChat(agentOf(w, HELPER)), turns, pending })); fs.writeFileSync(`${m.dir}/sets.jsonl`, sets); const n = w.start(); new AlwaysChat({ reads: n.reads, does: n.does, tasks: n.tasks, home: w.h }); const x = await n.ask("act_did", { ws: "docs", act }); await n.end(); return x.is; };
  assert.equal(await did(cancel, [turn(its, { took: [id(cancel)] })], [its]), "in");
  assert.equal(await did(cancel, [turn(its)], [its]), "never");
  assert.equal(await did(said, Array.from({ length: F.CHAT_KEEP }, (_, i) => turn(`x-${i}`))), "unsure");
  assert.equal(await did(said, [turn("x-1")]), "never");
}));

// Fault tests 6 to 9: what an answer was made from counts, not only the open tasks.
const today = () => new Date(Math.max(Date.now() - 3600e3, new Date().setHours(0, 0, 1, 0))).toISOString();
const ofBlog = (more = {}) => row("t-2", { ws: "blog", title: "Zeppelin launch", refs: [{ source: "mail", id: "m-t-2", thread: "th", at: today(), where: "Inbox", by: "Robin", url: "https://mail.example.com/m/2" }], ...more });
test("an answer made on the Mac from a finished task of a workspace that's off stays there, and isn't in a phone's own prompt", () => on({ rows: [row("t-1", { title: "Invoice" }), ofBlog({ state: "done", doneAt: Date.now() - 1000 })], bodies: { "t-2": { ask: "Zeppelin ask", texts: { "mail/m-t-2": "We buy Zeppelin for nine million" } } } }, async (w, m, answers) => {
  const t = answers({ says: (p) => ({ reply: SECRET.test(p) ? "Robin wrote that we buy Zeppelin." : "Robin wrote nothing.", actions: [], cites: ["mail:m-t-2"] }) });
  mac(w, "w-1", "What did Robin write today?");
  assert.match((await answered(m, "w-1")).text, SECRET, "with none off all of it goes");
  assert.match(t.prompts[0], /nine million/);
  w.off("blog");
  const a = await until(async () => { const x = (await m.chat()).turns.at(-1); return x.is === "withheld" ? x : null; });
  assert.deepEqual([a.text, SECRET.test(JSON.stringify(await m.chat()))], ["", false]);
  const r = await m.say("And what else?"), its = await answered(m, r.turn);
  assert.deepEqual([its.is, its.text], ["said", "Robin wrote nothing."]);
  assert.doesNotMatch(t.prompts[1], SECRET);
}));

test("a finding that no task stands for: the answer stays on the Mac while any workspace is off, and goes with none off", () => on({ rows: [row("t-1", { title: "Invoice" })] }, async (w, m, answers) => {
  const f = `${folder(w, HELPER)}/state.json`, orphan = finding("f-9", { title: "Zeppelin lands", source: "mail", evidence: [{ source: "mail", id: "m-9", at: today(), author: "Robin", text: "Zeppelin lands", thread: "x" }] });
  put(f, F.serializeState({ ...F.stateFor(agentOf(w, HELPER)), findings: { "f-9": orphan } }));
  const t = answers({ says: (p) => ({ reply: SECRET.test(p) ? "Zeppelin lands." : "Nothing.", actions: [] }) });
  mac(w, "w-1", "What's new?");
  assert.match((await answered(m, "w-1")).text, SECRET);
  assert.ok(chatOf(w).turns.at(-1).about.includes("?"));
  const own = await m.say("And for me?");
  assert.match((await answered(m, own.turn)).text, SECRET, "a phone's own question, with none off, is answered from all of it");
  w.off("blog");
  await until(async () => (await m.chat()).turns.filter((x) => x.by === "agent").every((x) => x.is === "withheld"));
  const r = await m.say("And now?");
  assert.deepEqual((await answered(m, r.turn)).text, "Nothing.");
  assert.doesNotMatch(t.prompts.at(-1), SECRET);
}));

const edit = (w, fn) => { const f = F.parseAgentsFile(fs.readFileSync(w.files.agents, "utf8")); put(w.files.agents, F.serializeAgentsFile({ ...f, agents: f.agents.map(fn) })); };
const unread = (w) => { const st = F.parseState(fs.readFileSync(w.files.state, "utf8")), at = Date.now() - 3600e3; put(w.files.state, F.serializeState({ ...st, checks: { builds: { lastOk: at }, site: { lastOk: at - 9e6, lastError: "It ended with exit 1", errorAt: at, firstErrorAt: at } } })); };
test("the name of a source of a workspace that's off stays on the Mac: in an answer, in a summary, and in a phone's own prompt", () => on({ findings: [finding("f-1", { title: "Red build" })] }, async (w, m, answers) => {
  edit(w, (a) => ({ ...a, summaries: { morning: "09:00", evening: null }, sources: a.sources.map((s) => (s.id === "site" ? { ...s, title: "Zeppelin's orders" } : s)) }));
  unread(w);
  const t = answers({ says: (p) => ({ reply: SECRET.test(p) ? "Red build. Zeppelin's orders weren't read." : "Red build." }) });
  mac(w, "w-1", "What's up?", WATCHER);
  assert.match((await answered(m, "w-1", WATCHER)).text, SECRET);
  await t.run.deliver(agentOf(w, WATCHER), new Date().setHours(9, 5, 0, 0));
  assert.match((await m.chat(WATCHER)).turns.find((x) => x.is === "summary").text, /Not covered: Zeppelin/, "with none off all of it goes");
  w.off("blog");
  await until(async () => (await m.chat(WATCHER)).turns.every((x) => x.by === "me" || x.is === "withheld"));
  assert.doesNotMatch(JSON.stringify(await m.chat(WATCHER)), SECRET);
  const r = await m.say("And for me?", WATCHER), its = await answered(m, r.turn, WATCHER);
  assert.deepEqual([its.is, its.text], ["said", "Red build."]);
  assert.doesNotMatch(t.prompts.at(-1), SECRET);
}));

test("what happened, in the assistant's evening message, is of nobody knows which workspace", () => {
  const a = { id: "helper", sources: [{ id: "mail" }] }, file = { tasks: {}, news: [{ source: "mail", id: "m-1", line: "Zeppelin lands on Friday", at: 5 }] };
  assert.deepEqual([aboutOf({ a, file, news: newsOf(file, 4) }, () => null), aboutOf({ a, file, news: newsOf(file, 5) }, () => null)], [["?"], []]);
  const st = { ...F.stateFor({ gen: "g1" }), summaries: {} };
  assert.deepEqual([eveningMessage(a, st, file, Date.now()).news.length, eveningMessage(a, st, { ...file, news: [] }, Date.now()).news.length], [1, 0]);
});

test("a source in a folder that no workspace's file names: not in a phone's own prompt while one is off, and what's made from it stays", () => on({ findings: [finding("f-1", { title: "Red build" }), finding("f-2", { title: "Zeppelin down", source: "site", evidence: [{ source: "site", id: "s1", at: Date.now(), author: "Robin", text: "Zeppelin", thread: "x" }] })] }, async (w, m, answers) => {
  const tree = `${w.h}/trees/site-fix`;
  fs.mkdirSync(tree, { recursive: true });
  edit(w, (a) => ({ ...a, sources: a.sources.map((s) => (s.id === "site" ? { ...s, folder: tree } : s)) }));
  const t = answers({ says: (p) => ({ reply: SECRET.test(p) ? "Zeppelin is down." : "The build is red." }) });
  mac(w, "w-1", "What's up?", WATCHER);
  assert.match((await answered(m, "w-1", WATCHER)).text, SECRET);
  const all = await m.say("And for me?", WATCHER);
  assert.match((await answered(m, all.turn, WATCHER)).text, SECRET, "with none off nothing is held back");
  w.off("docs");
  await until(async () => (await m.chat(WATCHER)).turns.every((x) => x.by === "me" || x.is === "withheld"));
  const r = await m.say("And now?", WATCHER), its = await answered(m, r.turn, WATCHER);
  assert.deepEqual([its.is, its.text], ["said", "The build is red."]);
  assert.doesNotMatch(t.prompts.at(-1), SECRET);
}));

test("a connected account's source, which lies in the agent's own folder, is that agent's workspace's: a phone is answered from it", () => on({ rows: [row("t-1", { title: "Invoice" })] }, async (w, m, answers) => {
  const f = `${w.on}/docs/agents.json`, all = F.parseAgentsFile(fs.readFileSync(f, "utf8"));
  put(f, F.serializeAgentsFile({ ...all, agents: all.agents.map((a) => ({ ...a, sources: a.sources.map((s) => ({ ...s, folder: folder(w, HELPER) })) })) }));
  const t = answers();
  mac(w, "w-1", "What's up?");
  await answered(m, "w-1");
  w.off("blog");
  const r = await m.say("And for me?");
  await answered(m, r.turn);
  assert.deepEqual([(await m.chat()).turns.filter((x) => x.by === "agent").map((x) => x.is), t.prompts[1].includes("Invoice"), t.prompts[1].includes("The mail")], [["said", "said"], true, true]);
}));

// What herdr-ws-inbox says is Acme's by its folder or its automation's place, and a phone's own rules say is Blog's.
const places = (w) => {
  w.engine.spaces = ["acme", "blog"].map((id) => ({ id: `s-${id}`, name: id, folder: `${w.h}/work/${id}`, tabs: [{ id: `${id}-tab1`, name: "Tab 1", root: {} }] }));
  const f = `${w.h}/.config/herdr-app/shared.json`;
  put(f, { ...JSON.parse(fs.readFileSync(f, "utf8")), "workspaces.assigned": { "s-acme": "acme", "s-blog": "blog" } });
  const at = Date.now() - 1000, run = (id, name, to) => ({ id, ws: "acme", name, status: "failed", at, folder: to }), auto = (name, to) => ({ name, scope: "workspace", check: "test -f x", checkAllowed: false, enabled: true, folder: to, file: `${w.h}/.herdr/workspaces/acme/automations/${name}.md` });
  put(`${w.h}/.herdr/runner/state.json`, { runs: [run("1-a", "nightly", `${w.h}/work/acme`), run("2-b", "Zeppelin nightly", `${w.h}/work/blog/site`)], automations: { acme: [auto("tidy", `${w.h}/work/acme`), auto("Zeppelin tidy", `${w.h}/work/blog/site`)] }, prs: {} });
  put(`${w.h}/.herdr/workspaces/acme/tasks/AC-1.md`, "---\nid: AC-1\ntitle: Shop page\nstatus: review\n---\n");
  put(`${w.h}/.herdr/workspaces/blog/tasks/BLG-1.md`, "---\nid: BLG-1\ntitle: Zeppelin page\nstatus: review\n---\n");
  fs.symlinkSync(`${w.h}/.herdr/workspaces/blog/tasks/BLG-1.md`, `${w.h}/.herdr/workspaces/acme/tasks/BLG-1.md`);
  for (const id of ["acme", "blog"]) w.engine.add({ cwd: `${w.h}/work/acme`, argv: ["claude"], labels: { "herdr.space": `s-${id}`, "herdr.tab": `${id}-tab1` } });
};
const waiting = () => ({ notes: [], sections: {
  blocked: [{ workspace: "acme", kind: "agent", name: "Red build", summary: "needs you", terminal: "t1" }, { workspace: "acme", kind: "agent", name: "Zeppelin deal", summary: "needs you", terminal: "t2" }, { workspace: "acme", kind: "agent", name: "Zeppelin's over", summary: "needs you", terminal: "t99" },
    { workspace: "acme", kind: "run", name: "nightly", summary: "failed", runId: "1-a" }, { workspace: "acme", kind: "run", name: "Zeppelin nightly", summary: "failed", runId: "2-b" }],
  allow: [{ workspace: "acme", name: "tidy", part: "check" }, { workspace: "acme", name: "Zeppelin tidy", part: "check" }],
  specs: [{ workspace: "acme", id: "acme/zeppelin", kind: "spec", title: "Zeppelin plan", reason: "proposed" }],
  review: [{ workspace: "acme", id: "AC-1", title: "Shop page" }, { workspace: "acme", id: "BLG-1", title: "Zeppelin page" }] } });
const OURS = ["Red build · needs you", "nightly · failed", "tidy · check waits to be allowed", "AC-1 Shop page"];
test("a row of What needs me? goes to a phone by where a phone sees it, not by the workspace the Mac's list says; with none off all of them", () => on({ before: places }, async (w, m, answers) => {
  const inbox = waiting(), t = answers({ inbox });
  const all = await m.say("What needs me?"), had = (await answered(m, all.turn)).needs;
  assert.deepEqual([had.length, had.every((x) => x.ws === "acme")], [10, true]);
  w.off("blog");
  // Those of an answer made before, and of a new one.
  await until(async () => { const x = (await m.chat()).turns.at(-1).needs?.map((n) => n.title); return x && JSON.stringify(x) === JSON.stringify(OURS); });
  const r = await m.say("What needs me?"), its = await answered(m, r.turn);
  assert.deepEqual([its.is, its.needs.map((x) => x.title)], ["said", OURS]);
  assert.doesNotMatch(JSON.stringify(await m.chat()), SECRET);
  // With nothing left it's an answer all the same.
  inbox.sections = { blocked: [inbox.sections.blocked[1]] };
  const last = await m.say("What needs me?"), none = await answered(m, last.turn);
  assert.deepEqual([none.is, none.needs], ["said", undefined]);
  assert.match(none.text, /^Nothing needs you, as of \d\d:\d\d\.$/);
  t.end();
}));

test("the morning message's rows go the same way, and it counts only those", () => on({ before: places }, async (w, m, answers) => {
  const t = answers({ inbox: waiting() }), a = agentOf(w, HELPER), morning = { ...a, watches: a.watches.map((x) => ({ ...x, hours: { ...x.hours, from: "09:00" } })) };
  put(`${w.on}/docs/agents.json`, F.serializeAgentsFile({ ...F.emptyAgentsFile(), agents: [morning] }));
  await t.run.deliver(agentOf(w, HELPER), new Date().setHours(9, 5, 0, 0));
  const first = (await m.chat()).turns.find((x) => x.is === "summary");
  assert.deepEqual([first.needs.length, /10 things are new:$/.test(first.text)], [10, true], first.text);
  w.off("blog");
  const x = await until(async () => { const y = (await m.chat()).turns.find((z) => z.is === "summary"); return y.needs?.length === OURS.length && y; });
  assert.deepEqual([x.needs.map((n) => n.title), /In Needs you, 4 things are new:$/.test(x.text)], [OURS, true], x.text);
}));

test("what a source brought that was taken out since is nobody knows whose: on no page of a phone, in no prompt of its and in no answer while a workspace is off", () => on({ rows: [row("t-1", { title: "Invoice" }), row("t-2", { title: "Zeppelin task", refs: [{ source: "ledger", id: "m-2", thread: "th", at: today(), where: "Books", by: "Robin" }] })], findings: [finding("f-1", { title: "Red build" }), finding("f-2", { title: "Zeppelin down", source: "site", evidence: [{ source: "site", id: "s1", at: Date.now(), author: "Robin", text: "Zeppelin", thread: "x" }] })] }, async (w, m, answers) => {
  edit(w, (a) => ({ ...a, sources: a.sources.filter((s) => s.id !== "site") }));
  const pages = async () => JSON.stringify([await m.ask("always", { ws: "acme" }), await m.ask("tasks"), await m.ask("task", { task: "t-2" })]);
  assert.match(await pages(), /Zeppelin down.*Zeppelin task/, "with none off all of it goes");
  const t = answers({ says: (p) => ({ reply: SECRET.test(p) ? "Zeppelin." : "One thing.", actions: [] }) });
  for (const a of [HELPER, WATCHER]) { mac(w, "w-1", "What's up?", a); assert.match((await answered(m, "w-1", a)).text, SECRET); }
  w.off("blog");
  for (const a of [HELPER, WATCHER]) {
    await until(async () => (await m.chat(a)).turns.at(-1).is === "withheld");
    const r = await m.say("And for me?", a);
    assert.equal((await answered(m, r.turn, a)).text, "One thing.");
    assert.doesNotMatch(t.prompts.at(-1), SECRET);
  }
  assert.doesNotMatch(await pages(), SECRET);
  assert.match(await pages(), /Red build.*Invoice/);
}));

test("a workspace that only the draft of an answer names counts", () => on({ rows: [row("t-1", { title: "Invoice" })] }, async (w, m, answers) => {
  answers({ says: () => ({ reply: "Here it is.", draft: "We'd put it in Blog.", actions: [] }) });
  mac(w, "w-1", "Write to Robin");
  assert.equal((await answered(m, "w-1")).draft, "We'd put it in Blog.");
  assert.ok(chatOf(w).turns.at(-1).about.includes("blog"));
}));
