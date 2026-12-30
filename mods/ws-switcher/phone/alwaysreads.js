// What a phone hears of the assistant's tasks and of the other always-on agents: read from ~/.herdr/always-on as the Mac keeps
// it, behind the fence of alwaysphone.js. tasks.js has the calls.
//
// Nothing here is told of by a watch: while a phone follows one of these calls, each look of the worker (every second) asks the
// files whether they changed, and the nudge `always` leaves only when what a phone would get is another. So what happens to a task
// that stays on the Mac makes no sound at all.

import crypto from "node:crypto";
import { agentsPath, parseAgentsFile, statePath, parseState } from "../alwaysfacts.js";
import { assistantPath, parseAssistant, tasksPath, parseTasks, emptyTasks, bodyPath, parseBody } from "../assistfacts.js";
import { tasksOf, taskOf, agentOf, rowOf, groupsOf, wantsBody, lit, darkOf, placesOf, ringsFor } from "../alwaysphone.js";
import { placeKey } from "./fence.js";

const AGAIN = 60000; // how often it is looked whose the folders are while a phone follows
const ELSE = "\0";   // whose a folder is when that isn't known: nobody's id, so it stays on the Mac
export const sumOf = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

export class AlwaysReads {
  constructor({ reads, home, log = () => {} }) { Object.assign(this, { reads, home, log, was: null, at: 0, chats: () => null }); } // chats: the conversations in short (alwayschat.js)

  file(f, parse) { return this.reads.needs.file(f, parse, parse(null)); }
  assistant() { return this.file(assistantPath(this.home), parseAssistant); }
  agents(ws) { return this.file(agentsPath(this.home, ws), parseAgentsFile); }
  // null: it never checked anything yet.
  state(a) { return this.reads.needs.file(statePath(this.home, a), parseState, null); }
  tasks(a) {
    const file = this.file(tasksPath(this.home, a), parseTasks);
    return !file.corrupt && file.gen && file.gen !== a.gen ? { ...emptyTasks(), corrupt: "an earlier agent's" } : file;
  }
  body(a, row) { return this.reads.needs.file(bodyPath(this.home, a, row), parseBody, null); }

  // Who runs the checks at this moment: whoever runs automations.
  runner() { return this.reads.autoruns.runner(); }

  // --- the fence ---

  // What alwaysphone.js needs to know, as it is at this moment.
  world(now = this.reads.gate.look()) {
    const { homes, gate } = this.reads, on = new Map(now.on.map((d) => [d.id, d]));
    const owner = (folder) => {
      if (now.all.unsure || !homes.known(now.all) || (homes.strays && homes.strays.of(folder, now.all) === undefined)) return ELSE;
      return homes.owner(folder, now.all)?.id ?? null;
    };
    return {
      look: now, none: now.sure && !now.all.some((d) => now.isOff(d.id)) && !now.all.lost?.length, on: (id) => on.has(id), owner, now: Date.now(), runner: this.runner(),
      defs: now.on.filter((d) => !d.error).map((d) => ({ id: d.id, name: d.name, root: d.root, folders: homes.foldersOf(d) })),
      key: (ws, folder) => placeKey(ws, homes.about(on.get(ws)).real[folder] ?? folder),
      goes: (id) => { const made = this.reads.engine.terminals.get(id)?.made, at = made === undefined ? null : gate.sessionAt(id, made); return at ? { session: id, made } : null; },
    };
  }
  // Until it's known whose every folder is that a task or a source names, and what's open.
  async settle(ws = null) {
    await this.reads.ready();
    const { homes, gate } = this.reads, now = gate.look(), who = ws === null ? this.who(now) : null;
    const agents = who?.a ? [who.a] : ws !== null && now.on.some((d) => d.id === ws) ? this.agents(ws).agents : [];
    const folders = [...agents.flatMap((a) => (a.sources ?? []).map((s) => s.folder)), ...(who?.a ? Object.values(this.tasks(who.a).tasks).map((r) => r.project) : []), ...(who?.a ? now.on.flatMap((d) => homes.foldersOf(d)) : [])];
    await homes.strays?.see([...new Set(folders.filter((f) => typeof f === "string" && f.startsWith("/")))]);
  }

  // --- the assistant ---

  // Which agent it is: { a } while its workspace is on, { none } when there's no such thing for a phone, or { damaged }: the Mac's
  // sentence. While one is off nobody can say whose a damaged file is about, so it's none then.
  who(now = this.reads.gate.look()) {
    const f = this.assistant();
    if (f.corrupt) return now.sure && now.all.every((d) => !now.isOff(d.id)) ? { damaged: "Your assistant's file is damaged: nothing is changed" } : { none: true };
    if (!f.agent || !now.on.some((d) => d.id === f.ws)) return { none: true };
    const file = this.agents(f.ws), a = file.agents.find((x) => x.id === f.agent && x.gen === f.gen);
    if (file.corrupt) return { damaged: "Its agents file is damaged; it was left as it is" };
    return a ? { a: { ...a, ws: f.ws } } : { none: true };
  }
  // The task with this id, or null: also for one that stays on the Mac.
  row(a, id, w) {
    const { tasks } = this.tasks(a), r = typeof id === "string" && Object.hasOwn(tasks, id) ? tasks[id] : null;
    return r && !darkOf(r, w, a) ? r : null;
  }
  tasksNow(shown) {
    const now = this.reads.gate.look(), { a, damaged, none } = this.who(now);
    if (none) return { state: "none" };
    const w = this.world(now), n = (o) => ({ state: o.state, n: numberOf(o), ...o });
    if (damaged) return n({ state: "damaged", agent: null, groups: null, spaces: [], limit: null, runner: w.runner, said: damaged });
    const file = this.tasks(a), groups = file.corrupt ? {} : groupsOf(file, w, a, shown), bodies = {};
    for (const g of Object.values(groups)) for (const r of g.rows) if (wantsBody(r)) bodies[r.id] = this.body(a, r);
    return n(tasksOf({ a, st: this.state(a), assistant: this.assistant(), file, bodies, shown }, w));
  }
  // Null: it isn't there for a phone.
  taskNow(id) {
    const now = this.reads.gate.look(), { a } = this.who(now);
    if (!a) return null;
    const w = this.world(now), r = this.row(a, id, w);
    return r ? taskOf(r, this.body(a, r), w, a) : null;
  }
  places(w) { return placesOf(this.assistant(), w); }

  // --- the others ---

  alwaysNow(ws) {
    const now = this.reads.gate.look(), file = this.agents(ws), w = this.world(now), its = this.assistant();
    if (file.corrupt) return { state: "damaged", said: `${now.on.find((d) => d.id === ws)?.name ?? ws}'s agents file is damaged; it was left as it is` };
    const agents = file.agents.filter((a) => !(its.agent === a.id && its.ws === ws && its.gen === a.gen)).map((a) => this.agentIn({ ...a, ws }, w)), o = { state: "here", agents, runner: w.runner };
    return { state: o.state, n: numberOf(o), ...o };
  }
  agentIn(a, w = this.world()) { return agentOf(a, this.state(a), w); }
  // One of them as sent, or null.
  agentNow(ws, id, gen) {
    if (!this.reads.gate.look().on.some((d) => d.id === ws)) return null;
    const a = this.agents(ws).agents.find((x) => x.id === id && x.gen === gen);
    return a ? this.agentIn({ ...a, ws }) : null;
  }

  // --- what rings ---

  // Every agent of these workspaces that may need the person: [{ a, file }], file being the assistant's tasks, else null. While nobody can
  // say which one is the assistant, one that has tasks is left out.
  keepers(on) {
    const its = this.assistant();
    return on.flatMap((d) => this.agents(d.id).agents.filter((a) => a.mode === "live" && !a.paused).flatMap((a0) => {
      const a = { ...a0, ws: d.id };
      if (its.corrupt) return Object.keys(this.tasks(a).tasks).length ? [] : [{ a, file: null }];
      return [{ a, file: its.agent === a.id && its.ws === a.ws && its.gen === a.gen ? this.tasks(a) : null }];
    }));
  }
  // [{ a, ...one of alwaysphone.js ringsFor() }]. now: ms.
  rings(on, now) {
    const w = { ...this.world(), now };
    return this.keepers(on).flatMap(({ a, file }) => ringsFor(a, this.state(a), file, w).map((x) => ({ a, ...x })));
  }
  // The folders whose workspace isn't known yet, so that what's about them stays on the Mac until it is.
  unknown(on) {
    const { strays } = this.reads.homes;
    return !strays ? [] : [...new Set(this.keepers(on).flatMap(({ a, file }) => [...(a.sources ?? []).map((s) => s.folder), ...Object.values(file?.tasks ?? {}).map((r) => r.project)]))].filter((f) => typeof f === "string" && f.startsWith("/") && !strays.has(f));
  }
  async know(on) { const l = this.unknown(on); if (l.length) await this.reads.homes.strays.see(l); }

  // --- hearing of changes ---

  // All a phone could get, in short: each of its tasks and not only those a group shows.
  all() {
    const now = this.reads.gate.look(), { a } = this.who(now), list = this.tasksNow();
    const w = a && this.world(now), rows = a ? Object.values(lit(this.tasks(a), w, a).tasks).map((r) => [rowOf(r, w), r.body, r.look ?? null, r.writing ?? null, r.run?.terminal ? w.goes(r.run.terminal) : null]) : [];
    return sumOf([list.n ?? list.state, rows, now.on.map((d) => { const x = this.alwaysNow(d.id); return [d.id, x.n ?? x.said]; }), this.chats(now)]);
  }
  followed() { const { gate } = this.reads; return [...gate.watching].some((l) => gate.hears(l, "always", null)); }
  // Each second, from the worker's look.
  look() {
    if (!this.reads.on || !this.followed()) { this.was = null; return; }
    // Whether a folder's owner is known again a moment later is no change of a task.
    const { homes, gate } = this.reads;
    if (!homes.known(gate.look().all)) return;
    let sum;
    try { sum = this.all(); } catch (e) { this.log("the always-on agents:", String(e?.stack ?? e).slice(0, 2000)); return; }
    if (this.was !== null && this.was !== sum) gate.nudge("always");
    this.was = sum;
    if (Math.abs(Date.now() - this.at) >= AGAIN) { this.at = Date.now(); this.settle().catch(() => {}); }
  }
  // A phone begins to follow right after its answer: what changes from here on is news.
  begin() { if (this.was === null) try { this.was = this.all(); } catch {} }
}
// Over what's sent, but for the runner's sign of life, which is another every few seconds.
const numberOf = ({ runner, ...o }) => sumOf([o, { on: runner.on, by: runner.by }]);
