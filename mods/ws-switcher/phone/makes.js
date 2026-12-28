// What a phone makes anew on this Mac, a card or a note: once or not at all, whatever ends in between, and never over
// something that's there.
//
//   card_new { ws, act, title, text?, col?, priority?, folder?, runs? }
//   made_did { ws, act }     what became of a press that made something, whichever call it came with
//
// The order that makes it one, for each of them (once()): the text lies whole in a hidden file, the line `begun` with both names is
// on the disk (~/.herdr/phone/makes.jsonl, presses.js), link() gives the file its name, the line `in` is on the disk, and only then the
// hidden name goes. When the program ended in between, the next one judges by what's there (judged()) before it takes any
// hidden file away. The file's name is taken by making it: when somebody else was faster, the next one is tried.
//
// A `no` made nothing, so it doesn't use up its number: the same call again is tried again. Lines stay for 400 days, because a card that
// waits on a phone may wait that long. A note's name has its first line in it, so the list has only a fingerprint of the name, the
// minute it begins with, and the hidden name's own signs: the folder says which file that is, and the same call again its name (named()).

import fs from "node:fs";
import path from "node:path";
import { boardOf, cardFromText } from "../boardplan.js";
import { withFields } from "../cardfields.js";
import { nextIdFrom } from "../idfacts.js";
import { bodyOf, oneLine, titleOf } from "../notesfacts.js";
import { no as stop } from "./homes.js";
import { Presses, sumOf } from "./presses.js";
import { make } from "./put.js";
import { dayOf } from "./steps.js";
import { TEXT } from "./cards.js";

const DAYS = 400, TRIES = 20, TITLE = 300;
const OLD = 60000; // a hidden file nobody knows of is somebody's at work until it's that old
const MAKES = { card_new: "tasks", note_card: "tasks", note_new: "notes" }; // each kind, and the folder it goes into
const HIDDEN = /^\.(.+\.md)\.phone-([0-9a-f]{8})\.tmp$/;
const LEFT = /^.+\.md\.\d+\.tmp$/; // herdr-ws-spec's, which a phone's answers and put-backs run: one that was killed left it, and nothing else sweeps the cards
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const no = (why) => ({ is: "no", why });
const stat = (f) => { try { return fs.lstatSync(f, { bigint: true }); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

// A title and a text as they were typed, as a card has them: { title, text }, or { no: "title" | "long" }. One that's undefined stays out.
export function typed({ title, text }) {
  const said = {};
  if (title !== undefined) {
    said.title = oneLine(title.toWellFormed());
    if (!said.title) return { no: "title" };
    if ([...said.title].length > TITLE) return { no: "long" };
  }
  if (text !== undefined) {
    said.text = text.toWellFormed().replace(/\r\n?/g, "\n");
    if (Buffer.byteLength(said.text) > TEXT) return { no: "long" };
  }
  return said;
}

class Once extends Presses {
  once(id, asked, fn) {
    const had = this.of(id);
    if (had?.state === "no" && !had.going && had.ws === id.ws && had.sum === sumOf([id.act, asked])) this.known().delete(`${id.phone} ${id.act}`);
    return super.once(id, asked, fn);
  }
  // kept: whether how it ended is on the disk. It isn't when that's full, say.
  end(x, ...how) { x.kept = false; super.end(x, ...how); }
  write(o) { super.write(o); const x = this.of(o); if (x) x.kept = true; }
}

export class Makes {
  // reads, refuses, phones, did, now, log: as writing.js has them. picks: picks.js. file: makes.jsonl. days: for a test.
  constructor({ reads, picks, refuses, phones, did, file, now, log, days = DAYS }) {
    Object.assign(this, { reads, picks, refuses, phones, did, now, log });
    this.presses = new Once({ file, gate: {}, phones, now, log, days });
    for (const what of Object.keys(MAKES)) this.presses.judge(what, (x) => this.judged(x));
    reads.gate.add("card_new", "one", (phone, a, _l, [ws]) => this.card(phone, a, ws.id), null, false, null, true)
      .add("made_did", "none", (phone, a) => this.became(phone, a), null, false, null, true);
  }
  dir(ws, what) { return `${this.reads.homes.root}/${ws}/${MAKES[what]}`; }

  // --- once ---

  // Makes one. what: one of MAKES. asked: all that came with the call, for telling it from another one with its number. plan(): what has
  // to be looked up before; answers { no: why }, or next(names, def, now): the file's { name, text, said }, out of the names that are
  // there at that moment, asked again for each try. said: what the answer says of it; it's kept with the number. at: a note's minute: that is kept
  // instead, and after a new start the answer has { at, print } (named()).
  // Answers { is: "in", ...said }, no with why, never or unsure, the same each time. Throws not_there: nothing was made, and with this number nothing will be.
  async once({ phone, ws, act, what }, asked, plan) {
    const id = { act, phone: phone.id, ws, what };
    let made = null, it = null;
    const r = await this.presses.once(id, asked, async (x) => {
      await this.reads.homes.settle(() => this.reads.gate.look().all);
      const next = await plan();
      if (next.no) return no(next.no);
      for (let i = 0; i < TRIES; i++) {
        const now = this.reads.gate.look(), def = this.may(phone, ws, now), at = this.folder(def, what);
        it = next(fs.readdirSync(at), def, now);
        const file = `${at}/${it.name}`;
        if (path.basename(file) !== it.name || it.name.startsWith(".")) return no("write"); // the board's prefix is whatever somebody wrote
        if (!this.mine(def, file, now)) { await this.reads.needs.told([ws]); if (!this.mine(def, file, now)) return no("write"); }
        const m = make(file, it.text, {
          begin: (tmp) => this.presses.begin(x, { was: null, to: it.text, by: { name: it.at ? sumOf([act, it.name]) : it.name, tmp: HIDDEN.exec(tmp)[2], stamp: String(stat(`${at}/${tmp}`).ctimeNs), said: it.at ? { at: it.at } : it.said }, look: {} }),
          last: () => { const then = this.reads.gate.look(); if (!this.mine(this.may(phone, ws, then), file, then)) throw stop("not_there"); },
        });
        // Somebody was faster. One that makes many in a row would be each time, so a little longer after each try.
        if (m === "taken") { await pause(Math.random() * 10 * (i + 1)); continue; }
        if (m === "write") return no("write");
        made = m;
        return { is: "in", now: it.said };
      }
      return no("busy");
    });
    if (made) {
      // Without its line on the disk the hidden name is all that says it was made: the next start judges by it.
      if (this.kept(id)) made.done();
      if (MAKES[what] === "tasks") this.reads.cards.touch(ws);
      this.tell(this.presses.of(id), it.name, it.text);
    }
    return r.is === "in" ? { is: "in", ...r.now } : r.is === "no" ? no(r.why) : { is: r.is };
  }
  // Whether it's on the disk that this one was made: only then may something else go for it.
  kept(id) { const x = this.presses.of(id.phone?.id ? { act: id.act, phone: id.phone.id } : id); return x?.state === "in" && x.kept !== false; }
  // The workspace, while it's on and the phone may come in.
  may(phone, ws, now) {
    const def = now.on.find((d) => d.id === ws);
    if (!def || this.refuses(phone.id) !== null) throw stop("not_there");
    return def;
  }
  // The folder by its real path. It's made only straight in the workspace's own.
  folder(def, what) {
    const dir = this.dir(def.id, what);
    try { fs.mkdirSync(dir); } catch (e) { if (e.code !== "EEXIST") throw e; }
    return fs.realpathSync.native(dir);
  }
  // Whether that file may be touched there: the folder may be a link, and then goes by the rule of needs.js, also right before.
  mine(def, file, now) { return this.reads.needs.may(file, def, now); }
  tell(x, file, text) {
    const name = file.slice(0, -3), card = MAKES[x.what] === "tasks", c = card && text !== null ? cardFromText(text, file, "") : null;
    this.did({ phone: this.phones().find((p) => p.id === x.phone) ?? { id: x.phone, name: null }, ws: x.ws, what: x.what, [card ? "card" : "note"]: name, on: card ? [name, c?.title].filter(Boolean).join(" ") : titleOf(bodyOf(text ?? "")) });
  }

  // --- after an end ---

  // What the files say of one that was begun. Two names for the hidden file: it was linked. The very text at its place: that's it.
  // One name, never linked (a link changes the file's own time) and nothing at its place: it never was. All else nobody can
  // tell: somebody may have changed or removed it since.
  judged(x) {
    const { stamp, said } = x.by, dir = this.dir(x.ws, x.what), it = { is: "in", now: said.at ? { ...said, print: x.by.name } : said };
    if (x.state === "in") return it;
    const { name, tmp } = this.files(x), hidden = tmp && stat(`${dir}/${tmp}`);
    if (hidden?.nlink > 1n) return it;
    const there = name !== null && stat(`${dir}/${name}`) !== null;
    if (there && this.presses.is(x, "to", fs.readFileSync(`${dir}/${name}`, "utf8"))) return it;
    return { is: !there && hidden && String(hidden.ctimeNs) === stamp ? "never" : "unsure" };
  }
  // The names of its file and of its hidden one, or null: out of the folder's list, because of a note only a fingerprint is written down.
  files(x) {
    let names = [];
    try { names = fs.readdirSync(this.dir(x.ws, x.what)); } catch (e) { if (e.code !== "ENOENT") throw e; }
    return { name: names.find((n) => (x.by.said.at ? sumOf([x.act, n]) : n) === x.by.name) ?? null, tmp: names.find((n) => HIDDEN.exec(n)?.[2] === x.by.tmp) ?? null };
  }
  // The name that a note got when it was made, after a new start: the same text gives the same one, but for the number behind it. Null: not this text's.
  named({ act, at, print }, of) {
    const taken = [];
    for (let i = 0; i < 1000; i++) { const name = of(at, taken); if (sumOf([act, name]) === print) return name; taken.push(name); }
    return null;
  }
  // At the worker's start, before a phone can come in. While the list can't be read nothing is taken away: it would be needed.
  start() {
    if (!this.presses.known()) return;
    const open = this.presses.open().filter((x) => Object.hasOwn(MAKES, x.what) && x.by);
    for (const x of open) {
      this.presses.settle(x);
      if (x.state !== "in") continue;
      let name = null, text = null;
      try {
        const f = this.files(x);
        name = f.name ?? HIDDEN.exec(f.tmp ?? "")?.[1] ?? null; // it may have another name by now, or be gone
        text = fs.readFileSync(`${this.dir(x.ws, x.what)}/${f.name ?? f.tmp}`, "utf8");
      } catch {}
      this.tell(x, name ?? x.by.name, text);
    }
    // Those whose end is written down go, and those of a program that ended before it wrote down what it was about.
    const over = new Set([...this.presses.known().values()].filter((x) => x.kept !== false).map((x) => x.by?.tmp));
    for (const { id } of this.reads.gate.look().on) for (const what of ["card_new", "note_new"]) {
      let names = [];
      try { names = fs.readdirSync(this.dir(id, what)); } catch {}
      for (const n of names) if (HIDDEN.test(n)) this.sweep(`${this.dir(id, what)}/${n}`, over.has(HIDDEN.exec(n)[2]) ? 0 : OLD); else if (what === "card_new" && LEFT.test(n)) this.sweep(`${this.dir(id, what)}/${n}`, OLD);
    }
  }
  sweep(file, age = 0) { try { if (Date.now() - fs.lstatSync(file).mtimeMs >= age) fs.unlinkSync(file); } catch {} }

  // --- the calls ---

  async card(phone, { act, title, text = null, col = null, priority = null, folder = null, runs = null }, ws) {
    const said = [title, text, col, priority, folder, runs];
    if (typeof title !== "string" || !said.slice(1).every((v) => v === null || typeof v === "string") || !["high", "medium", "low", null].includes(priority)) throw stop("failed", "not a card");
    const words = typed({ title, text: text ?? "" });
    if (words.no) return no(words.no);
    const board = await this.reads.board.one(ws);
    if (board.instead) return board.instead;
    return this.once({ phone, ws, act, what: "card_new" }, ["card_new", ...said], async () => {
      const p = await this.picks.of(board.ws), mine = { folder, col, runs }, left = Object.keys(mine).filter((f) => mine[f] !== null && !p.has(f, mine[f]));
      return this.cardIn({ title: words.title, col: left.includes("col") ? null : col, folder: left.includes("folder") ? null : folder, priority, runs: left.includes("runs") ? null : runs, left }, words.text);
    });
  }
  // next() for a card (once()), also for one made of a note. col null: the board's first column. left: what the answer says beside it, if anything.
  cardIn({ title, col = null, folder = null, priority = null, runs = null, left = null }, body) {
    return (names, def, now) => {
      const b = boardOf(def), status = col ?? b.columns[0];
      this.reads.cards.touch(def.id); // a card may name a parent that's gone, and its number isn't given again
      const id = nextIdFrom(names, b.prefix, this.reads.cards.of(def, now).map((e) => e.card.parent));
      const text = withFields("---\n---\n", { id, title, status, folder, priority, agent: runs, created: dayOf(this.now()) }, body);
      return { name: `${id}.md`, text, said: { card: id, id, ...(left && { col: status, left }) } };
    };
  }

  // By the phone and the number alone, so also for a workspace that's off now: it says nothing but whether it was made.
  async became(phone, { act, ws }) {
    const id = { act, phone: phone.id }, had = this.presses.of(id), r = had?.state === "no" && !had.going ? no() : await this.presses.did({ ...id, ws: had?.ws ?? String(ws).slice(0, 200) });
    if (r.is === "no") this.presses.burn({ ...id, ws: this.presses.of(id).ws }); // or the same call, still on its way, would be tried again
    return { is: r.is === "no" ? "never" : r.is };
  }
}
