// What the assistant does by itself, whichever it is: a reply (assistreply.js) or something looked up (assistlook.js). When one is
// due, the order they go in, and how one is booked, so that nothing is done twice or over its limit.
//
// One run by itself at a time, whoever works (a window, or the background runner), and after the checks. A run is booked
// before it begins, under the workspace's lock: a turn of the day in the agent's state, or one of the day's looks in tasks.json's
// days, and a lease in its runs: { task, kind, for, rev, at, until, … }. What came of it is kept only while that lease is
// there and the task is as it was. A stop in between leaves the lease; past it the run is booked once more, and no more.
import { statePath, parseState, serializeState, stateFor, belongsTo, turnsLeft, turnsToday, useTurns, dayKey, runsChecks } from "./alwaysfacts.js";
import { REPLY_KEEP, AGAIN_RUN_MS, refKey, line, isCut, canReadAgain, wantsAgain, replyTo, talkOf, liveRun } from "./assistfacts.js";
import { runAgain, readFirst } from "./assistagain.js";

export const PAUSE = 60e3;   // after a try that gave nothing, and between looks while nothing can be done
const HOLD = 15 * 60e3;      // its account can't be used: tried again after this, or at its plan's reset
export const TRIES = 2;
export const without = (runs, k) => Object.fromEntries(Object.entries(runs).filter(([x]) => x !== k));
export const liveRuns = (file, now) => Object.fromEntries(Object.entries(file.runs).filter(([, l]) => l.until > now));
// What a day had of something by itself ("replies", "research"), for Setup's "what today used" and research's limit.
export function count(days, day, what, n) {
  const d = days[day] ?? {};
  return { ...days, [day]: { ...d, [what]: Math.max(0, (Number(d[what]) || 0) + n) } };
}

export class OwnWork {
  // work: the AssistWork. Its always() is the AlwaysRunner of the same copy; with none, nothing is done by itself here.
  constructor(work) { this.work = work; this.busy = false; this.quiet = { key: "", until: 0 }; this.rest = 0; }
  get files() { return this.work.files; }
  // Each kind has: waiting(file, now, by), the tasks it may have something to do for; one(day), which does the next one and says whether
  // another can be looked for right away; and mend(a, file, now), for what a stop left, which says whether it changed anything.
  async mend() { return false; }

  // Whether a look is worth it, from what the look at the agents read already. Nothing new since the last one: a minute's wait.
  due(who, file, now = this.work.clock()) {
    if (this.busy || now < this.rest || !this.work.always() || liveRun(file, now) || !this.waiting(file, now, who.by).length) return false;
    const key = `${file.rev}/${who.rev}/${dayKey(now)}`;
    return key !== this.quiet.key || now >= this.quiet.until;
  }
  async next() {
    if (this.busy) return;
    this.busy = true;
    const now = this.work.clock();
    let key = "", soon = false;
    try {
      const always = this.work.always(), { file: who } = await this.files.assistant();
      if (who.corrupt || !who.agent) return;
      const a = (await always.agents(who.ws)).find((x) => x.id === who.agent && x.gen === who.gen), { file } = a ? await this.files.tasks(a) : {};
      if (!a || file.corrupt) return;
      key = `${file.rev}/${who.rev}/${dayKey(now)}`;
      if (await this.mend(a, file, now)) { soon = true; return; }
      if (a.paused || !runsChecks(a) || !always.featureOn("automations")) return;
      // Its checks go first, and one run by itself at a time.
      if (always.queues[`${a.ws}/${a.id}`] || liveRun(file, now)) { soon = true; return; }
      if (!this.waiting(file, now, who.by).length) return;
      const st = parseState((await this.files.read(statePath(this.files.home(), a))) ?? "");
      if (!st.corrupt) soon = await this.one({ a, who, file, st, now });
    } catch (e) { this.work.log(`by itself: ${String(e?.message ?? e)}`); }
    finally { this.busy = false; this.quiet = soon ? { key: "", until: 0 } : { key: key || this.quiet.key, until: this.work.clock() + PAUSE }; }
  }

  // The start of its conversation, read whole when only a part was kept and its source can say the rest. false: that's being
  // read for a Start card now, so this waits.
  async whole(a, row) {
    const first = row.refs[0], to = replyTo(row), body = (await this.files.bodies(a, [row]))[row.id], src = (a.sources ?? []).find((s) => s.id === first?.source);
    if (!to || !body || !talkOf(row, to).includes(first) || !isCut(body.texts[refKey(first)]) || !canReadAgain(src)) return true;
    const now = Date.now();
    if (wantsAgain(row, body, src, now)) { await readFirst(this.files, a, row.id, () => runAgain((...x) => this.work.exec(...x), this.mods(), a, row.id)); this.work.always().costs?.reads(a); return true; }
    return !(body.again?.key === refKey(first) && now - (body.again.reading ?? 0) < AGAIN_RUN_MS);
  }
  mods() { return this.work.always().readers().replace(/\/ws-switcher\/always\/$/, ""); }

  // A turn of the day booked (1) or given back (-1), in the agent's state. Under the workspace's lock, which the caller has.
  async turn(a, n, at, now) {
    const path = statePath(this.files.home(), a), text = await this.files.read(path), st = text == null ? stateFor(a) : parseState(text);
    if (st.corrupt || !belongsTo(a, st)) return false;
    if (n > 0 ? turnsLeft(a, st, now) <= REPLY_KEEP : dayKey(at) !== dayKey(now) || turnsToday(st, now) < 1) return false;
    await this.files.writeTextFile(path, serializeState(useTurns(st, n, now)), text);
    return true;
  }

  // While its account is signed out or at its plan's limit, nothing is tried: { until, why, on }, on being that account. Another
  // account picked since isn't held. Never another account instead.
  accountOf(a) { const e = this.work.always().engine(a); return `${e.provider}/${e.account || ""}`; }
  held(a, file, now) { return file.hold?.until > now && (file.hold.on ?? this.accountOf(a)) === this.accountOf(a); }
  // A model that isn't there holds only its kind of work: until another one is picked, else tried again after the same while.
  onModel(a, work) { return `${this.accountOf(a)}/${this.work.always().engine(a, work).model || ""}`; }
  stuck(a, file, now, work) { const s = file.noModel?.[work]; return s?.until > now && s.on === this.onModel(a, work); }
  // What a try that couldn't be made leaves in the file, by its reason.
  holding(a, file, got, now, work) {
    return got.kind === "model" ? { noModel: { ...file.noModel, [work]: { until: now + HOLD, why: line(got.error, 200), on: this.onModel(a, work) } } } : { hold: this.holdFor(a, got, now) };
  }
  holdFor(a, got, now) { return { until: got.until > now ? got.until : now + HOLD, why: line(got.error, 200), on: this.accountOf(a) }; }
}
