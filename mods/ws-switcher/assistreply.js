// The replies the assistant writes before the person looks, for whoever runs its checks (a window, or the background runner):
// AssistWork (assistwork.js) looks whether one is due and hands it here; assistown.js has what's the same for every run by itself. The rules, the prompt and what a reply is on its
// task are in assistfacts.js, how the person writes in assisthow.js. Nothing is ever sent: a reply is text on a task.
//
// One run: AlwaysRunner.model(), the turn a check is (no tools, no MCP server, no connector, on the agent's own engine). It's
// told that conversation's messages, how the person writes and what was looked up, and nothing else.
// The order: a message kept only in part is read whole; then, under the lock, the run is booked (a turn of the day in the
// agent's state, and a lease in tasks.json's runs: { task, kind, for, rev, at, until, n, asked }); then the model; then the
// reply is saved if the task is still as it was. A stop in between leaves the lease, and past it the run is booked once more;
// a second one that gives nothing leaves the task to the person ("Write a reply", ask task-write), which counts as no turn.
import { turnsLeft, dayKey, parseEngineOutput, blockerOf } from "./alwaysfacts.js";
import { REPLY_KEEP, LEASE_MS, AGAIN_RUN_MS, MESSAGE_MAX, refKey, putRow, change, logged, emptyBody, line, long, isCut, isWriting, liveRun,
  replyTo, talkOf, wantsReply, withReplied, repliesDue, replyWaits, looksFirst, replySchema, replyPrompt, plainReply, withReply } from "./assistfacts.js";
import { readHow } from "./assisthow.js";
import { OwnWork, PAUSE, TRIES, without, liveRuns, count } from "./assistown.js";

const leaseOf = (id) => `reply-${id}`;

export class ReplyWork extends OwnWork {
  constructor(work) { super(work); this.asked = new Set(); }
  waiting(file, now) { return repliesDue(file, now); }
  // The next one written, or those that can't be moved to Suggested with why. What's looked up for one comes first.
  async one({ a, who, file, st, now }) {
    const left = turnsLeft(a, st, now), first = looksFirst(file, who.by, left, now), rows = repliesDue(file, now, first);
    const wait = !who.by.replies ? "off" : left <= REPLY_KEEP ? "limit" : null;
    if (wait) { if (replyWaits(file, wait, now, first) !== file) await this.files.editTasks(a, async (f) => ({ file: replyWaits(f, wait, now, first) })); return false; }
    if (!rows.length || this.held(a, file, now) || this.stuck(a, file, now, "writing")) return false;
    if (!(await this.whole(a, rows[0]))) return true;
    const b = await this.book(a, rows[0].id, {});
    if (!b.lease) return Boolean(b.gaveUp);
    const kept = await this.write(a, b);
    if (!kept) this.rest = this.work.clock() + PAUSE;
    return kept;
  }
  // "Write a reply" pressed: booked at once, so of two presses one counts, and written beside everything else.
  async press(a, ask) {
    if (!this.work.always()) throw new Error("No reply can be written from here");
    const b = await this.book(a, String(ask.task ?? ""), { rev: ask.rev });
    if (b.gone) throw new Error("That task isn't there any more");
    if (b.stale) return b;
    if (!b.lease) throw new Error(b.why);
    const run = this.whole(a, b.row).then(() => this.write(a, b)).catch((e) => this.work.log(`a reply: ${String(e?.message ?? e)}`)).finally(() => this.asked.delete(run));
    this.asked.add(run);
    return { task: b.row.id, rev: b.row.rev };
  }

  // rev: what the person saw, for a press. { lease, row }, or why there's none: { stale } | { gone } | { why } | { gaveUp }.
  book(a, id, { rev = null } = {}) {
    const asked = rev != null, now = this.work.clock(), k = leaseOf(id);
    return this.files.editTasks(a, async (file) => {
      const r = Object.hasOwn(file.tasks, id) ? file.tasks[id] : null;
      if (!r) return { gone: true };
      if (asked && r.rev !== rev) return { stale: true, ok: false, error: "Already done in another window" };
      const to = replyTo(r), key = to && refKey(to), had = file.runs[k]?.for === key ? file.runs[k] : null, n = had && !had.asked ? had.n + 1 : 1;
      if (!wantsReply(r)) return { why: to && r.replied === key ? "It has a reply already" : "Nothing in it waits for a reply" };
      if (isWriting(r, now) || had?.until > now) return { why: "A reply is being written already" };
      if (!asked && (r.tried === key || liveRun(file, now) || !(await this.files.assistant()).file.by.replies)) return { why: "not now" };
      const bodies = async (fn) => ({ [id]: fn((await this.files.bodies(a, [r]))[id] ?? emptyBody()) });
      if (!asked && n > TRIES) return { gaveUp: true, ...this.leave(file, r, key, k, now), bodies: await bodies((b) => logged({ ...b, unwritten: "It stopped twice before it was ready" }, "The reply wasn't written", now)) };
      const day = dayKey(now), lease = { task: id, kind: "reply", for: key, rev: r.rev + (asked ? 1 : 0), at: now, until: now + LEASE_MS + (asked ? AGAIN_RUN_MS : 0), n, asked };
      if (!asked && !(await this.turn(a, 1, now, now))) return { why: "The day's limit is reached" };
      const row = { ...r, rev: lease.rev, writing: lease.until }, days = asked ? file.days : count(file.days, day, "replies", 1);
      return { lease, row, file: { ...putRow(file, row), days, runs: { ...liveRuns(file, now), [k]: lease } } };
    });
  }
  // Writing it gave nothing: it's the person's to start from here on. One that needs them stays there.
  leave(file, r, key, k, now) {
    const patch = { tried: key, writing: null, body: r.body + 1 };
    return { file: { ...putRow(file, r.state === "suggested" ? change(r, { ...patch, why: "gate" }, now) : change(r, patch, now)), runs: without(file.runs, k) } };
  }

  // The model's turn for a booked run, and what came of it on the task. Whether the next one can be looked for right away.
  async write(a, { lease, row }) {
    const got = await this.ask(a, row).catch((e) => ({ ok: false, error: `The reply couldn't be written: ${String(e?.message ?? e).slice(0, 160)}` }));
    const k = leaseOf(row.id);
    let kept = false;
    await this.files.editTasks(a, async (file) => {
      const l = file.runs[k], now = this.work.clock();
      if (!l || l.at !== lease.at) return null; // given up on, or booked again, since
      const r = Object.hasOwn(file.tasks, row.id) ? file.tasks[row.id] : null, over = { ...file, runs: without(file.runs, k) };
      // Answered, started, put away, asked more or changed in any way since it began: what was written is about an earlier task.
      const same = r && r.rev === l.rev && wantsReply(r) && refKey(replyTo(r)) === l.for, unsent = got.used === false && !l.asked;
      if (unsent) { await this.turn(a, -1, l.at, now); over.days = count(over.days, dayKey(l.at), "replies", -1); }
      const waits = !got.ok && ["plan", "access", "model"].includes(got.kind) || unsent;
      if (waits) Object.assign(over, this.holding(a, file, got, now, "writing"));
      if (!same) { kept = got.ok; return { file: r ? putRow(over, { ...r, writing: null }) : over }; }
      const body = (await this.files.bodies(a, [r]))[r.id] ?? emptyBody();
      if (got.ok) {
        kept = true;
        const patch = { replied: l.for, tried: null, writing: null, body: r.body + 1 };
        return { file: putRow(over, withReplied(r, patch, now)), bodies: { [r.id]: logged(withReply(body, { key: l.for, ...got.reply, at: now, ...(l.asked ? { pressed: true } : {}) }), "Wrote a reply", now) } };
      }
      const told = (b) => ({ [r.id]: logged({ ...b, unwritten: line(got.error, 300) }, "The reply wasn't written", now) });
      if (!l.asked && waits) return { file: putRow(over, { ...r, writing: null }) }; // it waits for its account or its model, and that's no try
      if (l.asked || l.n >= TRIES) return { ...this.leave(over, r, l.for, k, now), bodies: told(body) };
      return { file: { ...putRow(over, { ...r, writing: null }), runs: { ...over.runs, [k]: { ...l, until: now } } } };
    });
    this.work.log(`${row.id}: ${kept ? "a reply is written" : got.ok ? "its reply was dropped" : got.error}`);
    return kept;
  }
  // { ok, reply: { text, language, left, part } }, or as AlwaysRunner.model says that it didn't.
  async ask(a, booked) {
    // As it is now: reading its message whole gave its texts a new number.
    const row = (await this.files.tasks(a)).file.tasks[booked.id] ?? booked;
    const always = this.work.always(), to = replyTo(row), body = (await this.files.bodies(a, [row]))[row.id], again = body?.again;
    const messages = (to ? talkOf(row, to) : []).map((r) => {
      const key = refKey(r), was = body?.texts[key] ?? "", now = isCut(was) && again?.key === key && ["same", "edited"].includes(again.state) ? again.text : was;
      return { by: r.by || "somebody", at: r.at, text: long(now, MESSAGE_MAX) };
    });
    if (!body || !messages.at(-1)?.text) return { ok: false, error: "Herdr doesn't have the message any more" };
    const how = await readHow({ exec: (...x) => this.work.exec(...x), readTextFile: this.files.readTextFile }, (await this.files.assistant()).file.how, this.files.home());
    const found = (Array.isArray(body.look?.claims) ? body.look.claims : []).map((c) => long(c?.text, 1000)).filter(Boolean);
    const prompt = replyPrompt({ messages, where: to.where, how: { text: how.text, files: how.files.filter((f) => !f.wrong) }, found, now: this.work.clock() });
    const r = await always.model(a, prompt, { work: "writing", kind: "review", schema: replySchema(), file: `.reply-${row.id}.txt`, what: "reply" });
    if (!r.ok) return r;
    const p = parseEngineOutput(r.provider, r.stdout, r.last), text = p.ok ? plainReply(p.review.reply) : "";
    if (!p.ok && blockerOf(`${p.error} ${r.stderr ?? ""}`)) return { ok: false, kind: "access", error: "The reply's account needs a sign-in: sign in to it, then try again" };
    if (!text) return { ok: false, kind: "review", error: "The answer held no reply" };
    return { ok: true, reply: { text, language: line(p.review.language, 40), left: how.files.filter((f) => f.wrong).map(({ name, wrong }) => ({ name, wrong })), part: messages.some((m) => isCut(m.text)) } };
  }
}
