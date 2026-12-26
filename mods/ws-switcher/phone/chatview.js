// What a chat does to a session's terminal by itself, for a phone that follows it: it brings a question that's scrolled away
// or folded into view, and says that a finished turn was looked at. And the Mac's quick replies.

import fs from "node:fs";
import { parseSettings } from "../settingsfacts.js";
import { barred, gone } from "./acts.js";
import { knows, lineOf } from "./asks.js";
import { isFar } from "./chatask.js";

const END = "\x1b[1;5F", OPEN = "\x1b[1;2D"; // Ctrl+End, to Claude's newest end; Shift+Left, which opens what Codex laid aside
const KNOWN = 200;
const BUSY = new Set(["working", "blocked"]);

// The key that brings what this reading (asked.js, with chatlive.js reads()) says is asked into view, or null. Codex's only
// while its line is empty and its turn runs: behind a turn's end nothing is folded any more, and in a line with words the
// key goes one letter to the left.
export function keyFor(agent, now) {
  const who = knows(agent);
  if (!now || !BUSY.has(now.is.report?.state)) return null;
  if (who === "claude") return now.raw?.kind === "unknown" && !now.tall && isFar((now.pic?.rows ?? now.rows).map((r) => r.trimEnd())) ? END : null;
  return who === "codex" && now.form === "folded" && now.pic && lineOf(agent, now.pic)?.empty === true ? OPEN : null;
}

export class View {
  // home: whose ~/.herdr/settings.jsonc.
  constructor({ home, log = () => {} }) { Object.assign(this, { file: `${home}/.herdr/settings.jsonc`, log, done: new Map(), kept: null }); }

  // After each reading that counts of a session that's followed. stand: chatlive.js. true: a key went in, so the screen has to
  // be read again. Once for each question: a person at the Mac who scrolls up again is left alone.
  async settled(stand) {
    const { v, is } = stand;
    if (!v || v.over || !stand.followed() || keyFor(v.agent, is) === null || this.was(v, is)) return false;
    try { return await v.all.queues.run(v.key, () => this.press(stand, v)); } catch (e) { if (!v.over) this.log("a question out of sight:", e?.kind ?? e?.word ?? e?.name ?? "?"); return false; }
  }
  // As acts.js does it: looked at again, and nothing is waited for between that and the key.
  async press(stand, v) {
    if (v.over || !await v.sure()) return false;
    const T = await v.typist(), { is, front, now } = await v.stand();
    if (barred(v) || stand.v !== v || !stand.followed() || gone(v, is, front) !== null) return false;
    const key = keyFor(v.agent, now);
    if (key === null || this.was(v, now) || v.allowed() !== true || !T.write(Buffer.from(key))) return false;
    this.done.delete(v.key);
    this.done.set(v.key, questionOf(now));
    if (this.done.size > KNOWN) this.done.delete(this.done.keys().next().value);
    v.all.went(v.key, now.text);
    await v.wire.get(v.session); // its answer means that the engine has the key
    return true;
  }
  was(v, now) { return this.done.get(v.key) === questionOf(now); }

  // ["Yes, go on", …], the same list as long as nothing changed. Not over needs.js file(): that keeps one value for a file,
  // and reads.js has its features from this one.
  quick() {
    let at = "none", text = "";
    try { const s = fs.statSync(this.file, { bigint: true }); at = `${s.ino} ${s.mtimeNs} ${s.size}`; } catch {}
    if (this.kept?.at === at) return this.kept.list;
    if (at !== "none") try { text = fs.readFileSync(this.file, "utf8"); } catch {}
    this.kept = { at, list: parseSettings(text).quickReplies };
    return this.kept.list;
  }

  // The newest end of a turn that ended was sent. turn: the session's when the answer was made. Only ever up, as Live.seen()
  // does it. Works with and without a Live that stands on that line.
  async looked(lives, phone, line, { id, made }, turn) {
    const now = lives.gate.sessionAt(id, made);
    if (!now || !Number.isInteger(turn) || turn > now.turn || (now.seen !== null && now.seen >= turn)) return;
    const say = (v) => v.wire.call("terminal.label", { terminal: id, labels: { "herdr.seen": String(turn) } }, () => null), v = line.stood?.get(`${id} ${made}`);
    try { await (v && !v.over ? say(v) : lives.with(phone, { session: id, made }, line, false, say)); } catch (e) { if (!line.over) this.log("a session that was looked at:", e?.kind ?? e?.word ?? e?.name ?? "?"); }
  }
}
// One question: the turn, and how often the agent said that it asks.
const questionOf = (now) => `${now.is.pid} ${now.is.turn} ${now.came}`;
