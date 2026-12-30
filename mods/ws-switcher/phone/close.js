// A phone closes a session: that one, once, and only as its question showed it.
//
//   close_asks { ws, session, made }           what closing it would end, and `seen`, a word for all that this said
//   close { ws, session, made, n, seen, run? }  what became of it: in, changed, gone, still, no or unsure
//
// run: an automation's run whose session this is: it's Stop of that run then, and Settings says so. Any other is left out of account.
//
// The helpers that end are those that end with Close session on the Mac. With a pane that's the engine's own doing: those that were
// started to end with it. For an agent without one the window also ends each helper below it that has no pane, whatever it was
// started as (herdr-app window.rs kill_targets), and so does this. A plain terminal in the bottom panel closes there by its ×,
// which ends no more than the engine does.
//
// Right before that the engine is asked once more, and from its answer to the kill nothing waits: whether it's the same
// session, still in that workspace, the workspace is on, the phone may, and it's still what `seen` stands for. After the kill
// nothing is asked of the engine a second time but how the session stands. No name and no program goes into worker.log.

import crypto from "node:crypto";
import { no as stop, short } from "./homes.js";
import { Numbers } from "./acts.js";
import { howOf } from "./engine.js";
import { record } from "./sessions.js";
import { Front, SHELLS } from "./front.js";
import { Wire } from "./wire.js";

const TURN = 5000;    // how long it waits for what was already going into the session
const STILL = 10000;  // from the kill: how long the session may take to end
const EACH = 200;     // how often it's looked whether it has
const MORE = 1000;    // how much longer an engine may take that says nothing at all
const HEARD = 1000;   // how long the lists may take to hear that it ended
const FIND = 1000;    // how long it may take to find its conversation in History
const LOOK = 1000;    // how long a look at the processes, or at the window's layout, may take
const REPORTS = 30000; // how long an agent may take to report something after a message that went in
const TRIES = 3;      // how often it begins again because folders were being read
const HOUR = 3600000; // how long it's known that a phone closed one

const no = (why) => ({ is: "no", why });
const keyOf = ({ session, made }) => `${session} ${made}`; // as in live.js, or it has no place among what goes in there
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };
const clock = () => performance.now();

// --- what the question says ---

const mark = ({ id, made }, salt = "") => crypto.createHash("sha256").update(`${salt}${id} ${made}`).digest("hex").slice(0, 8);
const WORD = /^1\.([0-9a-f]{8})\.(agent|terminal)\.([012])\.(\d{1,12})\.(\d{1,12})\.([01x])((?:\.[0-9a-f]{8})*)$/;

// What stands in front in a plain terminal: { runs: true, name }, runs false: its shell at the prompt, null: nobody can tell. The
// engine looks only twice a second, and of a shell's own script it says no more than the shell. front: what front.js saw a moment
// before, null: it couldn't look.
function inFront(t, program, front) {
  const bare = (name) => name?.replace(/^-/, "") || null, own = t.front === null || t.front === t.pid, shell = SHELLS.has(bare(t.front === null ? front?.name : program));
  if (!front) return t.front === null || (own && shell) ? { runs: null } : { runs: true, name: bare(program) };
  if (front.shell && own && shell) return { runs: false };
  // A shell at its prompt by ps, and something else by the engine: it began right after ps looked, or ended right before.
  return { runs: true, name: bare(t.front === null || (!front.shell && front.group !== t.front) ? short(front.name, 40) : program) };
}

// What closing t would end. t, all: from wire.list(). how(t): what one asks before it begins (engine.js). front: as above. panes:
// wire.panes(). sent: the number of the last message that went into it. salt: this program's own, so no word outlives it.
// level: 2 it waits for an answer, 1 it works or a plain terminal isn't at its prompt, else 0. kills: the helpers that the engine
// doesn't end by itself, or that the window would tell it to.
export function facts(t, all, { how = howOf, front = null, panes = null, sent = 0, salt = "" } = {}) {
  const is = (x) => record(x, { how: how(x) }), { name, kind, app, state, ask, program } = is(t), agent = kind === "agent";
  const at = agent ? { runs: null } : inFront(t, program, front), panel = Boolean(t.labels["ws.drawer"]), placed = (x) => panes.has(x.id) || Boolean(x.labels["herdr.space"]);
  // Not known whether it has a pane, or one the window will give it: as with one.
  const walks = panes !== null && !panes.has(t.id) && (panel ? agent : !t.labels["herdr.space"]);
  const met = new Map([[t.id, walks]]), chain = [t]; // grows while it's walked, each once
  for (const x of chain) for (const k of all) {
    if (k.parent !== x.id || !k.live || met.has(k.id)) continue;
    const walked = met.get(x.id) && !placed(k);
    if (walked || k.dies) { met.set(k.id, walked); chain.push(k); }
  }
  const helpers = chain.slice(1), states = helpers.map((x) => is(x).state), count = (s) => states.filter((x) => x === s).length;
  const level = state === "asks" ? 2 : state === "works" || (!agent && at.runs !== false) ? 1 : 0;
  const what = agent || at.runs === false ? "0" : at.runs ? "1" : "x";
  return {
    name, kind, app, state, ask, runs: at.runs, program: at.name ?? null,
    helpers: { count: helpers.length, working: count("works"), waiting: count("asks") },
    seen: ["1", mark(t, salt), kind, level, t.turn, sent, what, ...helpers.map((x) => mark(x)).sort()].join("."),
    kills: helpers.filter((x) => met.get(x.id)).map((x) => x.id),
  };
}

// Whether what's there now (facts()) is still what a question said by its `seen`: it may have come to rest and have lost helpers. One
// that was at rest may not have had a turn since, and no message may have gone in. In a plain terminal nothing may run that
// the question didn't tell of: whichever program it was, the person was told that what runs there stops.
export function still(seen, now) {
  const a = typeof seen === "string" ? WORD.exec(seen) : null, b = WORD.exec(now.seen);
  if (!a || a[1] !== b[1] || a[2] !== b[2] || (b[3] !== "0" && b[3] !== a[3])) return false;
  if ((a[3] === "0" && a[4] !== b[4]) || Number(b[5]) > Number(a[5]) || (b[6] !== "0" && a[6] !== "1" && b[6] !== a[6])) return false;
  const had = new Set(a[7].split("."));
  return b[7].split(".").every((x) => had.has(x));
}

// --- the calls ---

export class Closing {
  // reads: reads.js. lives: live.js, for the numbers and the order of what goes into a session. refuses(phone id): why it may not come
  // in, or null. socket(): the engine's. did(x): as live.js tells it, with `was`: { ws, name } from before the end. front(pid): what `ps`
  // says is in front (front.js). times: both for a test.
  constructor({ reads, lives, refuses = () => null, socket, did = () => {}, now = Date.now, log = () => {}, front = (pid) => new Front(pid).look(), times = {} }) {
    Object.assign(this, { reads, front, gate: reads.gate, lives, refuses, socket, did, now, log, times: { turn: TURN, still: STILL, each: EACH, more: MORE, ...times }, closing: new Map(), off: new WeakSet(), sent: new Map(), nth: 0, salt: crypto.randomBytes(8).toString("hex") });
    // What a phone sends has its place in its session's queue from here on.
    const { turn } = this.gate;
    this.gate.turn = (call, a, line, fn) => (call === "message" || call === "answer" ? this.sends(turn, call, a, line, fn) : turn(call, a, line, fn));
    this.gate.add("close_asks", "one", (phone, a) => this.asks(phone, a), null, true).add("close", "one", (phone, a) => this.close(phone, a), null, true);
  }

  async asks(phone, a) {
    formed(a);
    const wire = await this.wire();
    if (!wire) return no("engine");
    try {
      const r = await this.look(wire, phone, a, (now) => now);
      if (r.why === "busy") throw stop("busy");
      return r;
    } catch (e) { if (["gone", "late"].includes(e?.kind)) return no("engine"); throw e; } finally { wire.close(); }
  }

  // The same number does it once and hears the same again, also by `outcome` (live.js). That the workspace is off is an error, and an
  // outcome can't be one: it says then that there was nothing to close.
  async close(phone, a) {
    formed(a);
    if (!Numbers.good(a.n)) throw stop("failed", "not a number of ours");
    const said = await this.lives.numbers.take(phone.id, a.n, () => this.inTurn(a, () => this.once(phone, a)));
    if (this.off.has(said)) throw stop("not_there");
    return said.is === "not-in" ? no("busy") : said; // its outcome was asked before it came, so it can't happen any more
  }
  ranBy({ ws, session, run }) {
    const { needs, autoruns } = this.reads;
    return typeof run === "string" ? needs.runner().runs.find((r) => r?.id === run && r.ws === ws && autoruns.own(r)?.id === session) ?? null : null;
  }
  // Behind what's already going into that session. One whose turn doesn't come in time never runs.
  inTurn(a, fn) {
    return new Promise((ok, fail) => {
      let late = false;
      const t = setTimeout(() => { late = true; ok(no("busy")); }, this.times.turn);
      this.lives.place(keyOf(a), a, async () => { clearTimeout(t); return late ? null : fn(); }).then(ok, fail);
    });
  }

  async once(phone, a) {
    const key = keyOf(a), wire = await this.wire();
    if (!wire) return no("engine");
    const run = { wire, refused: null, killed: null, over: false };
    let was = null, ran = null;
    try {
      const r = await this.look(wire, phone, a, (now, kills) => {
        if (!still(a.seen, now)) return { is: "changed", now };
        was = now;
        ran = this.ranBy(a);
        this.note(key, phone, a);
        run.killed = wire.call("terminal.kill", { terminal: a.session }, () => null).catch((e) => { run.refused = e?.kind ?? "unknown"; });
        for (const terminal of kills) wire.call("terminal.kill", { terminal }, () => null).catch(() => {});
        return null;
      });
      if (r) return r;
      const is = await within(this.ended(run, a), this.times.still + this.times.more, "unsure");
      if (is === "gone" || is === "still") { this.closing.delete(key); return is === "gone" ? { is, by: null } : { is }; }
      if (is === "in") await this.heard(a);
      if (ran && (is === "in" || is === "unsure")) this.gate.looked?.note({ phone, what: "auto", ws: a.ws, on: ran.name, how: "stop", n: a.n, ...(is === "unsure" && { unsure: true }) });
      try { this.did({ phone: phone.id, name: phone.name, kind: "close", session: a.session, made: a.made, is, was: { ws: a.ws, name: was.name }, ...(ran && { run: ran.id }) }); } catch (e) { this.log("what a phone did:", e?.name ?? "?"); }
      return is === "in" ? { is, name: was.name, app: was.app, conv: was.conv } : { is };
    } catch (e) {
      if (was) { this.log("a session that was told to end:", e?.kind ?? e?.name ?? "?"); return { is: "unsure" }; }
      if (e?.word === "not_there") { const gone = { is: "gone", by: null }; this.off.add(gone); return gone; }
      if (!["gone", "late"].includes(e?.kind)) this.log("a session that wasn't closed:", e?.kind ?? e?.word ?? e?.name ?? "?");
      return no("engine");
    } finally { run.over = true; run.wire?.close(); }
  }

  // --- what phones send into a session ---

  // Every message and answer gets a number as it comes, from whichever page or alert. Those that didn't go in lose it again. last: the
  // highest that did, or that may have. open: those nobody knows of yet. page: the last message that no chat keeps
  // (chatunread.js), with how often the agent had reported something right before it was typed.
  sends(turn, call, a, line, fn) {
    const { engine } = this.reads, key = keyOf(a), said = () => [...this.lives.numbers.by.values()].map((m) => m.get(a.n)).find(Boolean);
    if (said()) return turn(call, a, line, fn); // the same once more types nothing
    for (const k of this.sent.keys()) if (engine.state === "running" && !engine.terminals.has(k.split(" ")[0]) && !this.sent.get(k).open.size) this.sent.delete(k);
    const s = this.sent.get(key) ?? { last: 0, open: new Map(), page: null }, n = ++this.nth;
    this.sent.set(key, s);
    s.open.set(n, call);
    let reports = null;
    const mine = turn(call, a, line, () => { reports = engine.reports(a.session); return fn(); }), over = async () => {
      const is = (await said()?.said)?.is;
      s.open.delete(n);
      if (is !== "in" && is !== "unsure") return;
      s.last = Math.max(s.last, n);
      if (call === "message" && (a.conv === undefined || is === "unsure")) s.page = { at: this.now(), reports };
    };
    mine.then(over, over).catch((e) => this.log("what a phone sent:", e?.name ?? "?"));
    return mine;
  }
  // The number of the last one that went in, or is about to.
  last(t) { const s = this.sent.get(keyOf({ session: t.id, made: t.made })); return s ? Math.max(s.last, ...s.open.keys()) : 0; }
  // Whether a message is on its way into it: steps of a card wait for it (back.js), it waits, its conversation doesn't have it, or the agent has reported nothing since.
  coming(t) {
    const { engine, chatlive } = this.reads, s = this.sent.get(keyOf({ session: t.id, made: t.made }));
    if ([...s?.open.values() ?? []].includes("message") || chatlive.unread.coming(t) || this.backs?.waits(t)) return true;
    return Boolean(s?.page) && Math.abs(this.now() - s.page.at) < REPORTS && engine.reports(t.id) === s.page.reports;
  }

  // --- the look ---

  async wire() { try { return await new Wire(this.socket() ?? "").connect(); } catch { return null; } }

  // How the session stands at this moment, as then(answer of close_asks, helpers to end), called in the same go as the engine's answer is read:
  // nothing waits in between, also not in what then() does first. Else why there's nothing to look at. Throws not_there for a
  // workspace that's off.
  async look(wire, phone, a, then) {
    const { gate, reads } = this;
    for (let i = 0; i < TRIES; i++) {
      await reads.ready();
      // One that isn't there now is looked at no closer, or it would take longer to say so than for one that never was.
      const stood = gate.sessionAt(a.session, a.made), here = stood?.ws === a.ws, had = here ? reads.engine.terminals.get(a.session) : null;
      if (stood === undefined) continue; // whose its folder is is being read
      const [found, panes] = here ? await Promise.all([within(this.found(a), FIND, null), within(wire.panes().catch(() => null), LOOK, null), within(this.lands(a), FIND, null)]) : [null, null];
      // The processes last, so that what was typed just now is seen; the list takes well under a millisecond more.
      const pid = had?.pid ?? null, front = pid ? await within(this.front(pid).catch(() => null), LOOK, null) : null, all = await wire.list();
      // --- from here on nothing waits ---
      const now = gate.look();
      if (!now.on.some((d) => d.id === a.ws)) throw stop("not_there");
      // With the engine's lists away every session would look as if it had ended.
      if (this.refuses(phone.id) !== null || wire.over || !gate.running()) return no("engine");
      const t = all.find((x) => x.id === a.session && x.made === a.made), at = t ? gate.sessionAt(a.session, a.made) : null;
      if (at === undefined) continue;
      if (at?.ws !== a.ws) return { is: "gone", by: this.by(a) };
      if (!here) continue; // it came meanwhile
      const { kills, ...said } = this.answer(t, all, now, at.ws, { found, panes, front: t.pid === pid ? front : null });
      return then(said, kills);
    }
    return no("busy");
  }
  answer(t, all, now, ws, { found, panes, front }) {
    const { engine, sessions } = this.reads, { seen, ...f } = facts(t, all, { how: (x) => engine.how(x), front, panes, sent: this.last(t), salt: this.salt });
    const holds = f.kind === "agent" ? sessions.holding(t, now) : null;
    const talk = f.kind !== "agent" ? null : holds?.is === "none" ? "none" : holds?.is === "sure" && holds.conv === found ? "stays" : "unknown";
    const name = sessions.by.get(ws)?.find((r) => r.id === t.id && r.made === t.made)?.name ?? f.name;
    return { is: "asks", ...f, name, talk, conv: talk === "stays" ? found : null, coming: this.coming(t), seen };
  }
  // The conversation it holds, if History has it for a phone, else null. Looked up ahead, because that may wait for files.
  async found({ session, made }) {
    const { engine, sessions, history, chats } = this.reads, t = engine.terminals.get(session);
    try {
      const h = t?.made === made && history.on() ? sessions.holding(t, this.gate.look()) : null;
      return h?.is === "sure" && await chats.find({ conv: h.conv }) ? h.conv : null;
    } catch (e) { this.log("a session's conversation:", e?.word ?? e?.name ?? "?"); return null; }
  }

  // What a phone sent and nobody saw arrive may have arrived: only the conversation itself says so.
  async lands({ session, made }) {
    const { engine, sessions, chats, chatlive } = this.reads, t = engine.terminals.get(session);
    try {
      const h = t?.made === made && chatlive.unread.coming(t) ? sessions.holding(t, this.gate.look()) : null;
      if (h?.is === "sure") await chats.lands(h.conv, { id: session, made });
    } catch (e) { this.log("a message on its way:", e?.word ?? e?.name ?? "?"); }
  }

  // --- its end ---

  // "in" once it has ended, "still" when it hasn't in time, "gone" when the engine had none to end, "unsure" when nobody can say.
  async ended(run, { session, made }) {
    const end = clock() + this.times.still;
    let again = false;
    await Promise.race([run.killed, sleep(this.times.each)]);
    while (!run.over) {
      try {
        const t = await run.wire.get(session);
        if (!t.live || t.made !== made) return "in";
      } catch (e) {
        if (e?.kind === "not_found") return run.refused === "not_found" ? "gone" : "in";
        if (run.wire.over) { // another one, once: whether the kill got there shows on it
          if (again || run.over) return "unsure";
          again = true;
          const wire = await this.wire();
          if (!wire) return "unsure";
          run.wire = wire;
          if (run.over) wire.close();
          continue;
        }
      }
      if (clock() >= end) return "still";
      await sleep(this.times.each);
    }
    return "unsure";
  }
  // The lists have it as ended before the phone hears so, or it would show it for a moment longer.
  async heard({ session, made }) {
    const { engine } = this.reads, there = () => { const t = engine.terminals.get(session); return t?.live && t.made === made; };
    for (const end = clock() + HEARD; there() && clock() < end;) await sleep(20);
    try { this.reads.tellSessions(); } catch (e) { this.log("the sessions:", e?.name ?? "?"); }
  }

  // --- who closed it ---

  note(key, phone, { ws }) {
    for (const [k, x] of this.closing) if (Math.abs(this.now() - x.at) >= HOUR) this.closing.delete(k);
    this.closing.set(key, { at: this.now(), phone: phone.id, ws });
  }
  // Said only of the workspace it was closed in: a call that names another one hears no more than that it isn't there.
  by(a) { const x = this.closing.get(keyOf(a)); return x && x.ws === a.ws && Math.abs(this.now() - x.at) < HOUR ? "phone" : null; }
  // Whether a phone closed it, or is just doing so (start.js).
  shut(session, made) { return this.closing.has(keyOf({ session, made })); }
}
function formed({ session, made }) {
  if (typeof session !== "string" || !session || session.length > 64 || !Number.isSafeInteger(made)) throw stop("failed", "not a session");
}
