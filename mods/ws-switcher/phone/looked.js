// What phones opened after Show, shared, changed and started, and from when to when they looked at files, changes or
// conversations, for the page Phone in Settings: 30 days, newest first, in ~/.herdr/phone/looked.json. What else they did is in did.js.
//
//   { v: 1, things:    [{ at, phone, name, what, ws, place, on, item, from, of, how, kept, for, face, unsure, n }],
//           stretches: [{ phone, name, ws, place, all, what, from, to }] }
//
// what: show, share, setting, start (of an agent), continue (of a conversation), card or build (an agent on a card or on a spec's slices: item is the card's number and title, how new, own or folder, slices: those that are built), workspace (one was made: how is its folder's name, its own name isn't here); of a stretch files, changes or chats. ws: null for the conversations without a workspace,
// and with all: true for a list over every workspace.
// listen: a spec's episode was made or its making stopped (how: made or stopped; on: the spec's title).
// Of the assistant's tasks: task-… with the task's title (on), of what an always-on agent found: found-…, and agent-… with that agent's name.
// name (the phone's) and place (the workspace's) are as they were then. on: a file with its path in the project, a
// setting's name, the name of the agent or preset that was started, or an automation's. kept: which texts were allowed, by their sums (keptexts.js). item: the name of the project, the session or the spec it was about. from "chat": it was shared out of
// a conversation, else it's the item's own text. how: what a setting was set to, in a word; of a start the folder's name,
// never its path, and none for the workspace's own folder. for "all": it counts for every workspace. face false: it went
// without Face ID. unsure true: it was begun, and nobody can tell whether it was written (of a start: whether it runs). n: the
// phone's own number for it. Never in it: anything that was read or written, so no task and no conversation's title. No call
// hands it to a phone.

import fs from "node:fs";
import { read as bytes, write } from "./book.js";
import { short } from "./homes.js";

export const MOST = 5000;        // things, and stretches
export const KEEP = 30 * 24 * 3600000;
const SAME = 5 * 60000;
const LATER = 5000;              // ms until something without a number is written down
const MINUTE = 60000, HOUR = 3600000;
const THINGS = ["show", "share", "setting", "start", "continue", "card", "build", "spec", "hand", "second", "fork", "terminal", "space", "scratch", "workspace", "auto", "read",
  "task-done", "task-away", "task-back", "task-undo", "task-place", "task-reply", "task-start", "task-answer", "task-stop", "found-handled", "found-snooze", "agent-check", "agent-pause", "agent-resume", "chat-say", "chat-cancel", "chat-again", "listen",
  "pr-merge", "pr-ready", "pr-open", "pr-text", "commit", "push", "pull", "tree-open", "tree-update", "tree-remove", "hand-over", "button", "file"], OF = ["file", "change", "step", "text", "lines"], AREAS = ["files", "changes", "chats"];

// What the file holds. None there: nothing yet. Throws when it isn't such a list.
export function read(file) {
  const b = bytes(file);
  if (b === null) return { things: [], stretches: [] };
  const { v, things, stretches } = JSON.parse(b.toString("utf8")) ?? {};
  const all = (list, ...times) => Array.isArray(list) && list.every((e) => e && typeof e.what === "string" && times.every((t) => Number.isFinite(e[t])));
  if (v !== 1 || !all(things, "at") || !all(stretches, "from", "to")) throw new Error("not a list");
  return { things, stretches };
}

export class Looked {
  // file: looked.json. homes: homes.js, for the workspaces' names.
  constructor({ file, homes, now = Date.now, log = () => {}, later = LATER }) { Object.assign(this, { file, homes, now, log, later, things: [], stretches: [], stayed: 0, timer: null, hourly: null, unwritten: false }); }

  start() {
    this.dropBroken();
    try { Object.assign(this, read(this.file)); } catch (e) {
      this.log("what phones looked at can't be read, so a new list begins:", e?.code ?? e?.name);
      try { fs.renameSync(this.file, `${this.file}.broken`); } catch {}
    }
    // Also when no phone comes any more. Each hour, because a Mac that sleeps doesn't count a day.
    this.clean();
    this.hourly = setInterval(() => { this.dropBroken(24 * HOUR); this.clean(); }, HOUR);
    this.hourly.unref?.();
  }
  // after: whoever keeps something for as long as a line names it (keptexts.js).
  clean() { if (this.tidy()) this.write(); this.after?.(this.things); }
  // One that couldn't be read holds names as well, and nobody can say how old they are: it's there for a day at most.
  dropBroken(age = -Infinity) {
    const f = `${this.file}.broken`;
    try { if (this.now() - fs.statSync(f).ctimeMs >= age) fs.rmSync(f); } catch {}
  }

  place(ws) { return ws === null ? null : short(this.homes.all().find((d) => d.id === ws)?.name ?? ws, 80); }

  // --- what happens ---

  // One thing. phone: its record. n: the same number from the same phone for the same thing in a workspace is one line, also after a
  // restart, and it's on the disk when this returns; one that says it for certain takes an unsure one's place and
  // keeps its time (it was made then, however late that's sure), never the other way round. Without a number the same thing within 5 minutes is one line. at: when
  // it was, if not just now. first: it's only done once it's written here. When that fails it isn't kept, and the answer is false.
  note({ phone, what, ws = null, on, item, from, of, n, how, slices, kept, for: all, face, unsure, at, first = false }) {
    const now = this.now(), when = Number.isFinite(at) ? at : now;
    if (!THINGS.includes(what)) { this.log("a thing of no known kind isn't written down"); return; }
    const e = {
      at: when, phone: phone.id, name: short(phone.name, 80), what, ws, place: this.place(ws),
      ...(on != null ? { on: short(on, 1000) } : {}), ...(item != null ? { item: short(item, 80) } : {}), ...(from === "chat" ? { from } : {}), ...(OF.includes(of) ? { of } : {}), ...(how != null ? { how: short(how, 80) } : {}), ...(Array.isArray(slices) ? { slices: slices.slice(0, 50).map((x) => short(x, 20)) } : {}), ...(Array.isArray(kept) ? { kept } : {}),
      ...(all === "all" ? { for: "all" } : {}), ...(face === false ? { face: false } : {}), ...(unsure === true ? { unsure } : {}), ...(n != null ? { n } : {}),
    };
    const had = n == null ? null : this.things.find((x) => x.n === n && x.phone === phone.id && x.ws === ws && ["what", "on", "how", "for"].every((k) => x[k] === e[k]));
    if (had && (!had.unsure || e.unsure)) { if (this.unwritten) this.write(); return true; }
    if (had) { e.at = had.at; if (had.item !== undefined) e.item ??= had.item; /* a press that's judged after a restart doesn't know it */ this.things.splice(this.things.indexOf(had), 1); }
    if (n == null && this.things.some((x) => x.n === undefined && near(when, x.at) && ["phone", "what", "ws", "on", "item", "from", "of", "how", "for", "face", "unsure"].every((k) => x[k] === e[k]))) return;
    // What comes late goes where it belongs. What happens now is first, also after the clock was put back.
    const i = e.at < now - MINUTE ? this.things.findIndex((x) => x.at <= e.at) : 0;
    this.things.splice(i < 0 ? this.things.length : i, 0, e);
    if (n == null) return this.soon();
    if (this.write() || !first) return true;
    this.things.splice(this.things.indexOf(e), 1);
    return false;
  }

  // A start that turned out to be none: its line goes, because nothing runs.
  drop(phone, n, what) {
    const had = this.things.length;
    this.things = this.things.filter((x) => !(x.n === n && x.phone === phone && x.what === what));
    if (this.things.length < had) this.write();
  }

  // The phone looked at files, changes or conversations, just now. Within 5 minutes the same goes on. all: true: at those of
  // every workspace in one list.
  at({ phone, ws = null, what, all }) {
    if (!AREAS.includes(what)) { this.log("a stretch of no known kind isn't written down"); return; }
    all = all === true;
    if (all) ws = null;
    const now = this.now(), s = this.last(phone, ws, what, all);
    if (s && near(now, s.to)) s.to = Math.max(s.to, now); // the clock may have been put back
    else this.stretches.unshift({ phone: phone.id, name: short(phone.name, 80), ws, place: this.place(ws), ...(all ? { all } : {}), what, from: now, to: now });
    this.soon();
  }
  last(phone, ws, what, all = false) { return this.stretches.find((x) => x.phone === phone.id && x.ws === ws && x.what === what && (x.all === true) === all); }
  // What phones have open: a list of { phone, ws, what }. Whoever reads one long file asks for nothing more, so each goes on as
  // with at(). One the phone never got anything of (its settings are broken, or it's still being read) has nothing to go on.
  stays(open) { for (const o of open) if (this.last(o.phone, o.ws, o.what)) this.at(o); }
  // From each look of the worker. open(): that list as it is now, asked for once a minute.
  look(open) {
    const now = this.now();
    if (Math.abs(now - this.stayed) < MINUTE) return;
    this.stayed = now;
    this.stays(open());
  }

  // --- its file ---

  // As the file has it, with what wasn't written yet and without what's too old by now.
  list() { if (this.unwritten || this.tidy()) this.write(); return read(this.file); }
  // Takes out what's older than 30 days or too much, and says whether there was any.
  tidy() {
    const from = this.now() - KEEP, had = this.things.length + this.stretches.length;
    this.things = this.things.filter((e) => e.at >= from).slice(0, MOST);
    this.stretches = this.stretches.filter((e) => e.to >= from).slice(0, MOST);
    return this.things.length + this.stretches.length < had;
  }
  soon() { this.unwritten = true; this.timer ??= setTimeout(() => this.write(), this.later); }
  write() {
    clearTimeout(this.timer);
    this.timer = null;
    this.unwritten = true;
    this.tidy();
    try { write(this.file, `${JSON.stringify({ v: 1, things: this.things, stretches: this.stretches })}\n`); this.unwritten = false; return true; } catch (e) { this.log("what phones looked at:", e?.code ?? e?.name); return false; }
  }
  stop() { clearInterval(this.hourly); if (this.unwritten) this.write(); }
}
// Within 5 minutes, and not from before the clock was put back.
const near = (now, then) => Math.abs(now - then) < SAME;
