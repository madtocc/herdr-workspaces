// What an agent says of itself: its model and effort, how full its context is, what its conversation cost, and the branch of the
// folder it stands in. sessions.js asks more() for each record, and more() only looks up what's known.
//
// Only while a phone's line is open (`reads.lines`; `reads.on` stays true for a minute after the last one). Then each second the
// files behind these numbers are looked at, no more than their size and time: the conversation's (holds.js says which it is) and the
// agent's status file. When something moved a program of its own reads them (numread.js), one at a time. There's no timer here:
// everything goes by look(), so with no line open nothing goes on. What was known stays in memory, and counts for the next phone
// only where neither the files nor the turn have moved since.
//
// Where the Mac couldn't read again what moved, the numbers are left out and not shown old. Every file is touched through `io`.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { short } from "./homes.js";

const APART = 1000;     // ms from the end of one reading to the next
const WORKING = 10000;  // ms from one reading of an agent that works to the next
const ENDED = [500, 3000]; // ms after a turn's end: its status file comes behind
const OLD = 8000;       // ms after it was due that what couldn't be read again is dropped: it's looked at each second, and 10 s after the change it has to be gone
const LONGEST = 15000;  // of one reading
const FAILED = 3000;    // ms to the next one after one that failed
const BRANCH = 60000;   // ms after which a folder's repo is asked for again, though nothing of it moved
const SLOW = 5000;      // ms for that answer
const READER = fileURLToPath(new URL("./numread.js", import.meta.url));
const AGENTS = { claude: true, pi: true, codex: false, agy: false }; // whether it has a status file

const agentOf = (conv) => conv.slice(0, conv.indexOf(":")), idOf = (conv) => conv.slice(conv.indexOf(":") + 1);

export class AgentNumbers {
  // io: { stat(file): "ino size time" or null, read(list, args): the program, branch(ws, folder): { git, branch } }: for a test.
  constructor({ reads, home, node, now = Date.now, log = () => {}, io = {}, times = {} }) {
    Object.assign(this, { reads, home, node, now, log, by: new Map(), asked: new WeakMap(), run: null, next: 0, awake: false, t: { apart: APART, working: WORKING, old: OLD, longest: LONGEST, failed: FAILED, ...times } });
    this.file = `${home}/.herdr/phone/numbers.json`;
    this.io = { stat, read: (args) => spawn(node, [READER, ...args], { cwd: home, env: { HOME: home, PATH: "/usr/bin:/bin" }, stdio: ["pipe", "pipe", "pipe"] }), branch: (ws, at) => this.branchOf(ws, at), ...io };
    reads.sessions.more = (t, now) => this.more(t, now);
  }
  // The one place that says whether anything here may be looked at or said.
  open() { return this.reads.lines > 0; }
  on() { return this.reads.features().numbers !== false; }

  // What a session's record says more. Whose conversation and whose repo it is, is asked again right here: it may have been switched off since.
  // now: what gate.look() said for the list this is for. A look goes to the files of every workspace, so a list has one, and not one for each session.
  more(t, now) {
    const e = this.open() ? this.by.get(t.id) : null, mine = e?.made === t.made, out = {};
    if (mine && e.facts && e.sure && this.on() && this.convOf(t, now) === e.conv) Object.assign(out, e.facts);
    if (mine && e.tree?.at === t.folder && e.tree.sure && e.tree.branch) { if (this.groundAt(e.tree.ws, now) === e.tree.ground) out.branch = short(e.tree.branch, 120); else e.tree.held = true; }
    return { ...out, ...(t.never && { never: true }), ...this.reads.compacts?.of(t) };
  }
  // The conversation it holds, as a phone may know it, or null.
  convOf(t, now = this.reads.gate.look()) { const h = this.reads.sessions.holding(t, now); return h?.is === "sure" ? h.conv : null; }

  // Each second.
  look() {
    if (!this.open()) return this.sleep();
    const { reads } = this, at = this.now();
    if (this.run && at - this.run.at > this.t.longest) this.run.child.kill("SIGKILL");
    if (!reads.knows()) return; // for a moment nobody can say whose a conversation is, and nothing is compared
    const now = reads.gate.look(), numbers = this.on(), there = new Set();
    let news = false;
    if (reads.engine.state === "running") for (const [id, ws] of reads.sessions.where ?? []) {
      const t = reads.engine.terminals.get(id), h = reads.holds.at(id);
      if (!t?.live || h?.made !== t.made || !now.on.some((d) => d.id === ws)) continue;
      there.add(id);
      let e = this.by.get(id);
      if (e?.made !== t.made) this.by.set(id, (e = { id, made: t.made, word: null, conv: null, facts: null, sure: false, again: [], tree: null }));
      if (this.moved(e, t, numbers ? this.convOf(t, now) : null, at)) news = true;
      this.treeOf(e, t, ws, at);
    }
    for (const id of this.by.keys()) if (!there.has(id)) this.by.delete(id);
    this.awake = true;
    this.read(at);
    if (news) reads.moved();
  }
  // Whether something is due of one, by its files and its turn. True: what a phone may know of it is different now.
  moved(e, t, conv, at) {
    const had = e.sure && e.facts, held = this.reads.holds.held().find((h) => h.id === t.id && h.made === t.made && h.conv === conv), agent = conv && agentOf(conv);
    if (!conv || !(agent in AGENTS)) { Object.assign(e, { word: null, conv: null, facts: null, sure: false, due: null, again: [] }); return Boolean(had); }
    const word = `${conv}\n${t.front}`, status = AGENTS[agent] && /^[\w.-]+$/.test(t.id) ? `${this.home}/.herdr/agents/${this.reads.holds.core}/${t.id}.json` : null;
    if (e.word !== word) Object.assign(e, { word, conv, agent, facts: null, sure: false, is: null, turn: t.turn, again: [], due: at, readAt: 0 });
    Object.assign(e, { file: held?.file ?? null, status, pid: t.front });
    const works = t.status?.state === "working", is = [e.agent === "pi" ? null : e.file, status].map((f) => (f ? this.io.stat(f) : null)).join("\n");
    // Nobody was there meanwhile: what's known counts again where nothing moved.
    if (!this.awake && e.facts) { if (e.is === is && e.turn === t.turn && !e.due && !e.again.length) e.sure = true; else Object.assign(e, { facts: null, sure: false, turn: t.turn, due: at }); }
    if (e.turn !== t.turn || (e.works && !works)) { e.again = ENDED.map((ms) => at + ms); e.turn = t.turn; }
    e.works = works;
    e.now = is;
    if (e.is !== null && e.is !== is && !e.due) e.due = works ? Math.max(at, e.readAt + this.t.working) : at;
    if (e.due && !works) e.due = Math.min(e.due, at); // it doesn't work any more
    if (e.sure && e.due && at - e.due > this.t.old) { e.facts = null; e.sure = false; }
    return Boolean(had) !== Boolean(e.sure && e.facts);
  }

  // One reading of all that's due.
  read(at) {
    if (this.run || at < this.next) return;
    const list = [...this.by.values()].filter((e) => e.conv && ((e.due && e.due <= at) || e.again[0] <= at));
    if (!list.length) return;
    let child;
    try { child = this.io.read([this.file]); } catch (e) { this.next = at + this.t.failed; return this.log("reading the agents' numbers:", String(e.code ?? e.name)); }
    const run = (this.run = { child, at, of: new Map(list.map((e) => [e.id, { e, word: e.word, is: e.now }])), said: new Map() });
    for (const e of list) { e.due ??= at; e.again = e.again.filter((ms) => ms > at); }
    let rest = "", err = "", over = false;
    const end = (code, why) => {
      if (over) return;
      over = true;
      if (this.run === run) this.run = null;
      if (run.dropped) return;
      const failed = code !== 0 && code !== 4, ended = this.now();
      if (code !== 0) this.log("reading the agents' numbers failed:", why ?? /\b(\w*Error|E[A-Z]{3,}|its cache: \w+)\b/.exec(err)?.[0] ?? `code ${code}`);
      this.next = ended + (failed ? this.t.failed : this.t.apart);
      if (!failed && this.take(run, ended)) this.reads.moved();
    };
    child.stdout.setEncoding("utf8").on("data", (b) => {
      const all = (rest + b).split("\n");
      rest = all.pop();
      for (const l of all) { try { const o = JSON.parse(l); if (run.of.has(o?.key)) run.said.set(o.key, o); } catch { /* no line of it */ } }
    });
    child.stderr.setEncoding("utf8").on("data", (b) => { err = (err + b).slice(0, 2000); });
    child.stdin.on("error", () => {});
    child.on("error", (e) => end(null, String(e.code ?? e.name)));
    child.on("close", (code, signal) => end(code, signal ?? undefined));
    child.stdin.end(JSON.stringify(list.map((e) => ({ key: e.id, agent: e.agent, file: e.file, status: e.status, conv: idOf(e.conv), pid: e.pid }))));
  }
  // What it said, for those that are still as they were asked for. True when a phone gets something else now.
  take({ of, said }, at) {
    let news = false;
    if (!this.open()) return false;
    for (const [id, { e, word, is }] of of) {
      const o = said.get(id);
      if (!o || this.by.get(id) !== e || e.word !== word) continue;
      const facts = factsOf(o), was = e.sure ? JSON.stringify(e.facts) : null;
      Object.assign(e, { facts, sure: true, is, readAt: at, due: o.more ? at : null });
      if (JSON.stringify(facts) !== (was ?? "{}")) news = true;
    }
    return news;
  }

  // The branch of the folder it stands in. The files' reader says it, by what this workspace may see (fence.js); after that only
  // the HEAD of that repo is looked at, until the folder or what may be seen is another.
  treeOf(e, t, ws, at) {
    const ground = this.groundOf(ws), head = (git) => (git ? this.io.stat(`${git}/HEAD`) : null);
    let f = e.tree;
    if (!f || f.at !== t.folder || f.ws !== ws || f.ground !== ground) f = e.tree = { at: t.folder, ws, ground, git: null, branch: null, head: null, next: 0, sure: false, asks: false };
    if (f.asks || !t.folder?.startsWith("/")) return;
    const is = head(f.git);
    if (f.held) { f.held = false; this.reads.moved(); } // for a moment it couldn't be told
    if (f.head === is && at < f.next) { if (!f.sure && !f.failed) { f.sure = true; if (f.branch) this.reads.moved(); } return; }
    f.asks = true;
    // HEAD as it was before it's read: the first time that isn't known, so it's asked twice then.
    Promise.resolve().then(() => this.io.branch(ws, t.folder)).catch(() => null).then((r) => {
      f.asks = false;
      if (!this.open() || e.tree !== f) return;
      const was = f.sure ? f.branch : null;
      Object.assign(f, { git: r?.git ?? null, branch: r?.branch ?? null, head: is, next: this.now() + (r ? BRANCH : FAILED), sure: Boolean(r), failed: !r });
      if (was !== f.branch) this.reads.moved();
    });
  }
  // What a workspace may see now, as a word that's another one when that is.
  groundOf(ws) {
    let g = null;
    try { g = this.reads.files.fence.known(ws); } catch { /* it's off */ }
    if (!g) return "";
    this.grounds ??= new WeakMap();
    if (!this.grounds.has(g)) this.grounds.set(g, JSON.stringify([g.places.map((p) => [p.at, p.gone]), g.off, g.dark, g.lit]));
    return this.grounds.get(g);
  }
  // The same, once for each workspace and look.
  groundAt(ws, now) {
    if (!now) return this.groundOf(ws);
    if (!this.asked.has(now)) this.asked.set(now, new Map());
    const of = this.asked.get(now);
    if (!of.has(ws)) of.set(ws, this.groundOf(ws));
    return of.get(ws);
  }
  async branchOf(ws, at) {
    const { files } = this.reads, ground = await files.fence.ground(ws);
    if (!this.open()) return null;
    return (await files.reader.ask({ fn: "branch", ground, args: { at } }, { within: SLOW })).ok ?? null;
  }

  // No line is open: a reading is ended, and nothing counts until it was looked at again.
  sleep() {
    if (!this.awake && !this.run) return;
    this.awake = false;
    for (const e of this.by.values()) { e.sure = false; if (e.tree) e.tree.sure = false; }
    const { run } = this;
    this.run = null;
    if (run) { run.dropped = true; run.child.kill("SIGKILL"); }
  }
  stop() { this.sleep(); this.by.clear(); }
}

// A file's state as one word; null: it isn't there.
function stat(file) { try { const s = fs.statSync(file, { bigint: true }); return `${s.ino} ${s.size} ${s.mtimeNs}`; } catch { return null; } }
// The fields of a record, each only where it's known.
function factsOf({ model, effort, used, size, pct, usd, about }) {
  return {
    ...(model && { model: short(String(model), 80) }), ...(effort && { effort: short(String(effort), 20) }),
    ...(used > 0 && { context: { used, ...(size > 0 && { size, pct }) } }), ...(usd > 0 && { cost: { usd, ...(about && { about: true }) } }),
  };
}
