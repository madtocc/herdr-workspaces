// A phone has an agent compact its context: `/compact` goes into its line as a message does (tell.js), and from then on it's
// followed here until it's known what came of it. Only where the agent rests, asks nothing and its line is empty: at a
// question a letter may answer it, Pi cuts its answer off for it, and what somebody has typed stays theirs. Anything else
// is `not-in`, with nothing typed. The Mac never takes `/compact` out of the line again.
//
// Under way and its end stand in the session's record (numbers.js asks of()), so every phone sees them:
//   { is: "runs", since }, then done, short (there's nothing to compact), stopped, or unsure (nobody knows)
// That it's done only the conversation's file tells: a new compaction behind the place where it ended right before Enter. The agent's
// state says that it rests, not why. An end stays until the next turn, 10 minutes at most, and all of it is in memory only.
// While one runs it's looked at each second, also with no phone there, and nothing here goes on once none does.
//
// How each agent takes it was tried with Claude Code 2.1.358, Codex 0.180.0 and Pi 1.6.0.

import fs from "node:fs";
import * as claude from "./chatclaude.js";
import * as codex from "./chatcodex.js";
import * as pi from "./chatpi.js";
import { knows } from "./asks.js";
import { WHY, WORD, notIn, gone, meant, barred, away, old, drawn } from "./acts.js";
import { ENTER, GAP, HOLDS, LOOK, keyOf, lineNow, pasted, seen, sent, wait } from "./tell.js";
import { no } from "./homes.js";

const WORDS = "/compact";
const EACH = 1000;          // ms between two looks at one that runs
const LONGEST = 600000;     // ms after which nobody knows any more what became of one, and so long an end is said
const SETTLES = 2000;       // ms after its end in which its own turn may still be counted
const QUIET = 2, NEVER = 15; // looks at which it rests with nothing in the file: once a turn has ended since, and where none has
const LOST = 5;             // looks in a row at which its file isn't the one it was
const HELD = 10;            // looks in a row at which its conversation is held back: it's that for some seconds also when its file was moved
const PIECE = 4 << 20;
const READERS = { claude, codex, pi };

// What stands in Pi's status when a compaction failed. It stays there until the next turn, so it's at rest with it.
const FAILED = /^Compaction failed\b/, NOTHING = /Nothing to compact|Already compacted/;
const failed = (agent, report) => agent === "pi" && report?.state === "error" && FAILED.test(report.msg ?? "");
const rests = (agent, report) => report?.state === "idle" || report?.state === "done" || failed(agent, report);

// Whether nothing at all stands in the line that lineOf() calls empty: it calls blanks so, too. Codex shows its hint only in an
// empty one, and Pi's own cursor is in the first column then. Claude Code's stands right behind its sign, and behind that nothing is
// drawn, no blank either, unless it's the hint. With the cursor moved back before them, blanks in Pi can't be told, nor those that Claude Code doesn't draw.
export function nothingIn(agent, picture) {
  const { rows, cursor, at, drawn } = picture;
  if (agent === "codex") { let r = cursor.row; while (r > 0 && !rows[r].startsWith("›")) r--; return Boolean(rows[r].slice(1).trim()); }
  if (agent === "pi") return at(rows.findLastIndex((r, i) => /^──.*──$/.test(r) && at(i, 0).fg !== null) - 1, 0).inverse;
  return rows[cursor.row].startsWith("❯") && cursor.col === 2 && (Boolean(rows[cursor.row].slice(2).trim()) || drawn(cursor.row) <= 2);
}

export class Compacts {
  constructor({ reads, lives, now = Date.now, log = () => {}, times = {} }) {
    Object.assign(this, { reads, lives, now, log, by: new Map(), clock: null, t: { each: EACH, longest: LONGEST, settles: SETTLES, ...times } });
    reads.compacts = this;
    lives.act("compact", (live, a, how) => seen(live, this.types(live, a, how)), { talks: true, check: (a) => { if (!Number.isInteger(a.mark)) throw no("failed", "no mark"); } });
  }

  // --- it goes in ---

  async types(live, { mark, conv }, { done }) {
    const agent = knows(live.agent), { talk } = live;
    if (!Object.hasOwn(READERS, agent ?? "")) return notIn("agent");
    if (!talk || !conv) return notIn("conversation"); // there's nothing to compact, or nobody says in what
    let T, front, l;
    try { await live.sure(); T = await live.typist(); ({ front } = await live.stand()); l = await lineNow(live); } catch { return notIn("late"); } // nothing was typed yet
    // From here to the first byte nothing is waited for.
    if (barred(live)) return notIn("late");
    if (!l) return notIn("changed");
    const { now } = l, { is } = now, enter = keyOf(is.submit, ENTER), why = live.whyNot(mark, is, front, (_live, m) => (now.q === null ? meant(live, m, now) : null));
    if (why !== null) return notIn(WORD[why]);
    if (this.by.get(live.session)?.over === null) return notIn("compacts");
    // A list it has open can't be read either. It asks something only where that's seen, or where it says so.
    if (now.q !== null) return notIn(now.q.kind === "unknown" && is.report?.state !== "blocked" ? (is.report?.state === "working" ? "works" : "line-unread") : "question");
    if (!rests(agent, is.report)) return notIn(is.report?.state === "error" ? "changed" : "works");
    if (!l.line || !l.marks) return notIn("line-unread");
    if (l.line.empty !== true || !nothingIn(agent, l.picture)) return notIn("line-full");
    if (enter === null) return notIn("keys");
    const e = this.noted(live, agent, conv);
    if (!e || !live.allowed() || !T.write(Buffer.from(pasted(WORDS)))) return notIn("late");
    // What's begun is finished also when the phone goes, up to Enter.
    let free;
    live.enter = new Promise((r) => { free = r; });
    try {
      await wait(Math.min(is.gap ?? GAP, 2000));
      let s, z;
      for (const by = Date.now() + HOLDS; ; await wait(LOOK)) { s = await live.stand(); z = await lineNow(live); if (!z || z.now.q !== null || z.line?.text === WORDS || Date.now() > by) break; }
      if (!z) return stands("changed");
      const other = gone(live, z.now.is, s.front), { report } = z.now.is;
      if (other === WHY.program) return UNSURE; // its line went with it
      if (z.now.q !== null || report?.state === "blocked") return stands("question");
      if (z.line?.empty) return UNSURE; // somebody at the Mac sent it, or took it out
      if (other !== null) return stands(WORD[other]);
      if (z.line?.text !== WORDS) return stands("changed");
      if (!rests(agent, report)) return stands("works");
      if (live.all.gate.may(live.session, live.made) !== true || away(live) || old(live, mark) || !this.ends(e) || !T.write(Buffer.from(enter))) return stands("late");
      // From here on nobody says that it wasn't sent: it's in, or nobody knows.
      const stays = talk.stays(Date.now());
      Object.assign(e, { turn: z.now.is.turn, since: this.now() });
      this.leave(this.by.get(e.id));
      this.by.set(e.id, e); // a second one is refused from now on, also before it's known whether this one is in
      free();
      await live.wire.get(live.session);
      await drawn();
      done();
      const became = await sent(live, z.now, null, { there: true, text: WORDS, raw: WORDS }, WORDS), same = await stays;
      if (became.is !== "in" || !same) { this.leave(e); return UNSURE; }
      this.runs(e);
      return became;
    } catch { this.leave(e); return UNSURE; } finally { free(); }
  }
  // What has to be known of it before the first byte: its conversation's file. null: there's none now.
  noted(live, agent, conv) {
    const e = { id: live.session, made: live.made, front: live.ran, agent, conv, file: null, ino: null, at: 0, half: [], lost: 0, held: 0, others: 0, quiet: 0, is: null, since: 0, over: null, turn: 0 };
    e.reader = READERS[agent].newReader();
    return this.ends(e) ? e : null;
  }
  // Where its file ends now, once more right before Enter: a compaction that was over by then is another one.
  ends(e) {
    e.file = this.fileOf(e);
    try { const s = fs.statSync(e.file); Object.assign(e, { ino: s.ino, at: s.size }); return true; } catch { return false; }
  }
  fileOf(e) { return this.reads.holds.held().find((h) => h.id === e.id && h.made === e.made && h.conv === e.conv)?.file ?? e.file; }

  // --- it runs ---

  runs(e) {
    e.is = "runs";
    // Without a phone the engine is let go, and only that one says whether its program is still there.
    const over = new Promise((r) => { e.free = r; });
    this.reads.borrow(() => over).catch((x) => this.log("a compaction without the engine:", x?.name ?? "?"));
    this.clock ??= setInterval(() => this.look(), this.t.each);
    this.reads.moved();
  }
  look() {
    let on = false;
    for (const e of [...this.by.values()]) {
      if (e.is === null || e.free === null) continue;
      try { this.look1(e); } catch (x) { this.log("a compaction:", x?.code ?? x?.name ?? "?"); }
      if (e.free) on = true;
    }
    if (!on) { clearInterval(this.clock); this.clock = null; }
  }
  look1(e) {
    const { engine } = this.reads, known = engine.state === "running" && Boolean(engine.spaces), t = engine.terminals.get(e.id), there = known && t?.live && t.made === e.made, may = there ? this.may(e) : undefined;
    // Switched off, or held back: its file stays shut, and it's let go of.
    if (may === false) { this.leave(e); return this.reads.moved(); }
    if (e.over === null) {
      const is = (may ? this.fileSays(e) : null) ?? (may || (known && !there) ? this.engineSays(e, t) : null) ?? (this.now() - e.since >= this.t.longest ? "unsure" : null);
      if (!is) return;
      Object.assign(e, { is, over: this.now(), turn: t?.turn ?? e.turn });
      e.timer = setTimeout(() => { this.leave(e); this.reads.moved(); }, this.t.longest).unref();
      return this.reads.moved();
    }
    if (this.now() - e.over < this.t.settles) { e.turn = t?.turn ?? e.turn; return; }
    if (known && t && this.past(e, t)) { this.leave(e); return this.reads.moved(); }
    e.free();
    e.free = null;
  }
  // Whether a phone may have that session and its conversation, as the gate asks before it says that one changed. undefined: not now, and it's asked again.
  may(e) {
    const { gate } = this.reads, on = gate.may(e.id, e.made), is = on ? gate.allowed(gate.kinds.get("conv"), { conv: e.conv }, null) : on;
    if (is) e.held = 0;
    return on && is === false && ++e.held < HELD ? undefined : is;
  }
  // What's new in its file says of it, or null. The lines are read as the chat reads them, so words in a message are none of it.
  fileSays(e) {
    const bad = () => (++e.lost >= LOST ? "unsure" : null);
    let fd;
    e.file = this.fileOf(e);
    try { fd = fs.openSync(e.file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { return bad(); }
    try {
      const s = fs.fstatSync(fd);
      if (s.ino !== e.ino || s.size < e.at) return bad();
      e.lost = 0;
      const b = Buffer.allocUnsafe(Math.min(PIECE, s.size - e.at));
      for (let n; b.length && (n = fs.readSync(fd, b, 0, b.length, e.at)) > 0;) {
        let from = 0, end;
        e.at += n;
        while ((end = b.subarray(0, n).indexOf(10, from)) >= 0) {
          const is = lineSays(e, Buffer.concat([...e.half, b.subarray(from, end)]));
          e.half = [];
          from = end + 1;
          if (is) return is;
        }
        e.half.push(Buffer.from(b.subarray(from, n)));
      }
      return null;
    } finally { fs.closeSync(fd); }
  }
  // What the engine says of it, or null: another program, another conversation, or that it rests.
  engineSays(e, t) {
    if (!t?.live || t.made !== e.made) return "unsure";
    e.others = another(e, t) ? e.others + 1 : 0; // for a moment another one may be there
    if (e.others >= 2 || this.elsewhere(e)) return "unsure";
    const { status } = t, over = t.turn > e.turn;
    if (over && failed(e.agent, status)) return NOTHING.test(status.msg) ? "short" : "stopped";
    if (e.others || !["idle", "done", "error"].includes(status?.state)) { e.quiet = 0; return null; }
    // The file may be a moment behind.
    return ++e.quiet >= (over ? QUIET : NEVER) ? "stopped" : null;
  }
  // Whether its session holds another conversation now. What nobody can tell says nothing.
  elsewhere(e) { const h = this.reads.holds.at(e.id); return h?.made === e.made && h.is === "sure" && h.conv !== e.conv; }

  // --- what a record says ---

  // t: the terminal, as engine.js has it.
  of(t) {
    const e = this.by.get(t.id);
    if (!e || e.is === null || e.made !== t.made) return null;
    if (e.over !== null && this.past(e, t)) { this.leave(e); return null; }
    return { compact: { is: e.is, since: e.since } };
  }
  // Whether its end is old: a turn began behind it, or something else is there.
  past(e, t) {
    if (this.now() - e.over >= this.t.longest || this.elsewhere(e) || (another(e, t) && t.status?.state)) return true;
    return this.now() - e.over >= this.t.settles && (t.turn > e.turn || t.status?.state === "working" || t.status?.state === "blocked");
  }
  leave(e) {
    if (!e) return;
    clearTimeout(e.timer);
    e.free?.();
    e.free = null;
    if (this.by.get(e.id) === e) this.by.delete(e.id);
  }
  stop() {
    clearInterval(this.clock);
    this.clock = null;
    for (const e of [...this.by.values()]) this.leave(e);
  }
}

// Whether another program is in front than the one it went to. The engine doesn't always name one.
const another = (e, t) => t.front !== null && e.front !== null && t.front !== e.front;
const UNSURE = { is: "unsure" }, stands = (why) => ({ is: "stands", why });
// What a whole line of the conversation's file says of a compaction, or null.
const SAID = /^<local-command-stdout>(Not enough messages to compact|Compaction canceled)\b/;
function lineSays({ agent, reader }, line) {
  const kind = READERS[agent].kindOf(line), events = reader.eventsOf(kind, line, 0) ?? [];
  // Codex writes this line, and right behind it the item that the chat shows.
  if ((agent === "codex" && kind === "compacted") || events.some((x) => x.e === "note" && x.what === "compacted")) return "done";
  if (agent === "codex" && events.some((x) => x.e === "stop")) return "stopped";
  if (kind !== "system/local_command") return null;
  let o = null;
  try { o = JSON.parse(line.toString("utf8")); } catch {}
  const said = o?.isSidechain ? null : SAID.exec(String(o?.content ?? ""));
  return !said ? null : said[1].startsWith("Not") ? "short" : "stopped";
}
