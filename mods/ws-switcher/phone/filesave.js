// A file out of Files that a phone changes: a Markdown or a plain text that's there already, whole, and Put it back.
//
//   file_edit { ws, place, path }                  the whole text and its sum, or why it can't be changed here
//   file_differs { ws, place, path, with }         what differs between the Mac's text and the phone's. Changes nothing
//   file_save { ws, act, place, path, was, with }  or signed { ws, text, sig, with }: actsigned.js do file
//   file_back { ws, act, place, path, was, to }    or signed { ws, text, sig }. to: the press whose text goes
//
// What may be changed says may(), and only that: for the read answer, for the editor and for the save. Which files are the
// workspace's is the fence's (fence.js). A file that tells agents what to do (steerfacts.js) takes a signature each time. How it's
// written, kept and judged is textput.js's, the same as for a workspace's texts. A press counts once or not at all (does.js).
//
// No text goes into sets.jsonl, only sums, and of the path what Settings > Phone says of it: the one in its project. The real one
// stands in before/list.json alone.

import fs from "node:fs";
import path from "node:path";
import * as A from "../actsigned.js";
import * as S from "../steerfacts.js";
import { unbase64 } from "../signfacts.js";
import { opened, dress, sumOf, linesOf, sameLines, EDIT_MOST } from "./texts.js";
import { TextPut, Stop, bytesOf, printOf } from "./textput.js";
import { isSecretName, isSecretPage, mask } from "./secret.js";
import { inside, inOf, isGit, holds, same } from "./fence.js";
import { textFile } from "./setfacts.js";
import { sweep } from "./put.js";
import { markOf } from "./mark.js";
import { no as stop } from "./homes.js";

const ENDS = /\.(?:md|markdown|txt)$/i;
const PATH = 1000;           // characters of a path that can be signed for
const FOR = 300000;          // ms a signed press counts
const SLOW = 2000;           // ms an answer may take
const SOON = 700;            // ms the read answer waits for whether it may be changed
const NAMED = 500;           // ms to find out what the files for agents take in,
const DEEP = 5, FILES = 50, BYTES = 1 << 20, WORDS = 2000; // and how much of it. Beyond that it isn't sure
const ROWS = 2000, AROUND = 3; // of what differs
const TRIES = 3;
const SUM = /^[0-9a-f]{64}$/;
const io = fs.promises;
const no = (why, more) => ({ is: "no", why, ...more });
const within = (p, ms, or) => { let t; p.catch(() => {}); return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };
const missing = (e) => ["ENOENT", "ENOTDIR", "ELOOP", "ENAMETOOLONG"].includes(e?.code);
const line = (v) => v.length > 0 && v.length <= PATH && !/[\p{Cc}\p{Cs}]/u.test(v);
const size = (t) => Buffer.byteLength(t);

// What a file says by its names alone: why it can't be changed here, or null. asked: as the phone named it, path: where it is in
// its place, at: where it really is.
export function byName({ asked, path: rel, at }) {
  if ([asked, rel, at].some((p) => p.split("/").some(isGit))) return "git";
  if (!ENDS.test(at)) return "kind";
  if ([asked, rel, at].some((p) => isSecretName(p) || isSecretPage(p))) return "secret";
  return line(asked) && line(rel) ? null : "mac";
}

// Two texts as git shows a change: rows with a space, "-" (the first) or "+" (the second) before them, and [number in the first,
// number in the second, how many rows] of each piece.
export function changesOf(a, b) {
  const A = linesOf(a), B = linesOf(b), from = sameLines(A, B), all = [], put = (sign, text, i, j) => {
    all.push({ sign, text: `${sign}${text.replace(/\n$/, "")}`, i, j });
    if (!text.endsWith("\n")) all.push({ sign, text: "\\ No newline at end of file", i, j, end: true });
  };
  let i = 0, news = [];
  const flush = (to) => { while (i < to) put("-", A[i], i++, news[0] ?? null); for (const j of news) put("+", B[j], i, j); news = []; };
  for (let j = 0; j < B.length; j++) {
    if (from[j] < 0) { news.push(j); continue; }
    flush(from[j]);
    put(" ", A[i], i++, j);
  }
  flush(A.length);
  const rows = [], pieces = [];
  let more = false;
  for (let k = 0, old = 0, now = 0; k < all.length && !more;) {
    // The next one that differs, from three before it to three behind the last one that has no more than six between.
    let first = k, last;
    while (first < all.length && all[first].sign === " ") first++;
    if (first === all.length) break;
    for (let q = last = first; q < all.length && q - last <= 2 * AROUND; q++) if (all[q].sign !== " ") last = q;
    const begin = Math.max(k, first - AROUND), end = Math.min(all.length, last + AROUND + 1), count = (l, sign) => l.filter((r) => !r.end && r.sign !== sign).length;
    old += count(all.slice(k, begin), "+"); now += count(all.slice(k, begin), "-");
    const piece = all.slice(begin, Math.min(end, begin + ROWS - rows.length)), o = count(piece, "+"), n = count(piece, "-");
    more = piece.length < end - begin;
    if (piece.length) pieces.push([old + (o ? 1 : 0), now + (n ? 1 : 0), piece.length]);
    rows.push(...piece.map((r) => r.text));
    old += o; now += n; k = end;
  }
  return { changes: rows.join("\n"), pieces, ...(more && { more }) };
}

export class FileSave {
  // reads: reads.js. does: does.js. before: the one Before there is. dir: ~/.herdr/phone. between: a test's, once the file was opened.
  constructor({ reads, does, before, dir, now = Date.now, log = () => {}, waits, between }) {
    const { gate, homes, files } = reads;
    Object.assign(this, { reads, does, before, gate, homes, files, fence: files.fence, now, log, between, writer: new TextPut({ dir, homes, before, log, waits }), words: new Map(), asking: new Map(), left: new WeakMap(), owed: new Set(), from: { gate, homes } });
    const file = this.fence.kind(), named = (args, on) => (on?.args ? { ...args, ...on.args } : args), here = (ws, now) => now.on.some((d) => d.id === ws);
    // A press names its file in what's signed, when it's signed.
    gate.kind("filesave", {
      find: async (args, now) => {
        if (!here(args.ws, now)) return null;
        const its = this.named(args);
        return its.bad ? { ws: args.ws, bad: its.bad } : Object.assign((await files.find(file, { ws: args.ws, ...its.at }, now)) ?? { none: true }, { p: its.p, args: its.at });
      },
      may: (args, now, on) => (on.bad || on.says ? here(args.ws, now) : !on.none && file.may(named(args, on), now, on)),
    });
    gate.add("file_edit", "file", (phone, args, _line, on) => this.edit(phone, args, on), (_line, ok, _word, args) => this.shown(ok, args))
      .add("file_differs", "file", (_phone, args, _line, on) => this.differs(args, on))
      .add("file_save", "filesave", (phone, args, _line, on) => this.press(phone, args, on, false), null, false, null, true)
      .add("file_back", "filesave", (phone, args, _line, on) => this.press(phone, args, on, true), null, false, null, true);
    does.kind("file-save", { judge: (x) => this.judge(x), tells: (x) => this.tells(x), nows: (x) => this.nows(x) });
    files.edits = (args, on, ok) => this.edits(args, on, ok);
  }
  // At the worker's start, once the presses are read: what was begun and has no end is judged by the files.
  async start() {
    for (const x of [...this.does.presses.known()?.values() ?? []]) {
      if (x.what !== "file-save" || x.state !== "begun" || x.going) continue;
      const e = this.entry(x);
      if (e) sweep(e.file);
      await this.asks(x);
      if (!x.going) this.does.presses.settle(x);
    }
  }

  // --- one file ---

  // Opened by the fence and read once: { it } or { says }, a state in the words of `file`. it: { ws, def, ground, asked, place, path,
  // name, at, stat, size, bytes, o }, bytes null when it's too long to be one that can be changed. A disk that doesn't answer holds up the reader of
  // files, and only what that one has just opened is touched here.
  async open(ws, place, rel, until) {
    const state = (o) => ({ says: { place, path: rel, ...o } }), slow = state({ state: "slow" }), left = () => Math.max(200, until - Date.now());
    const ground = await within(this.fence.ground(ws), left(), null);
    if (!ground) return slow;
    if ((await this.files.reader.ask({ fn: "locked", ground, args: { place, path: rel } }, { within: left() })).slow) return slow;
    const get = async () => {
      for (let i = 0; i < TRIES; i++) {
        const o = await this.fence.open(ws, place, rel, { dir: false });
        if (!o.h) return { says: o };
        try {
          const n = Number(o.stat.size), bytes = n > EDIT_MOST ? null : await o.h.readFile(), after = await o.h.stat({ bigint: true });
          if (markOf(after) !== markOf(o.stat)) continue; // written to meanwhile
          await this.fence.learn(ws, o.at); // for the look right before a save, which can't wait
          const it = { ws, def: this.gate.ws(ws), ground, asked: rel, place: o.place, path: o.path, name: o.path.split("/").at(-1), at: o.at, stat: o.stat, size: n, bytes, o: bytes && opened(bytes) };
          return { it };
        } finally { await o.h.close().catch(() => {}); }
      }
      throw stop("busy", "it's written to all the time");
    };
    return within(get(), left(), slow);
  }
  // The same by its real path, for one that's named in before/list.json.
  async openAt(ws, at) {
    const until = Date.now() + SLOW, ground = await within(this.fence.ground(ws), SLOW, null), p = ground && inside(ground, at);
    return p ? this.open(ws, p.key, inOf(at, p.at), until) : { says: { state: "gone" } };
  }
  head(it) { return { place: it.place, path: it.path, name: it.name, state: "here" }; }

  // --- whether it may be changed ---

  // The one rule: { edit: true, sign?, steers? } or { edit: "<why not>", item?, note? }. it: as open() has it; of the read answer without
  // o, for which the text is no matter.
  async may(it, until = Date.now() + SLOW) {
    const name = byName(it);
    if (name) return { edit: name };
    const own = (await this.kept(it)) ?? (await this.paper(it, until));
    if (own) return own;
    if (it.size > EDIT_MOST) return { edit: "long" };
    if (it.o && it.o.edit !== true) return { edit: it.o.edit };
    try { await io.access(it.at, fs.constants.W_OK); } catch { return { edit: "locked" }; }
    const steers = await this.steers(it);
    return { edit: true, ...(steers && { sign: true, steers }) };
  }
  // A card or a note, in a folder that's kept in a project through a link. Another workspace's says no more than that.
  async kept({ ws, at }) {
    const now = this.gate.look();
    for (const d of now.all) for (const [folder, edit] of [["tasks", "card"], ["notes", "note"]]) {
      const real = d.dir && (await this.homes.real(`${d.dir}/${folder}`));
      if (!real || !holds(real, at)) continue;
      if (d.id !== ws) return { edit: "mac" };
      const rel = inOf(at, real), list = edit === "card" ? this.reads.cards : this.reads.notes, name = rel.replace(/\.md$/, "");
      // As the folder is now, and once it's known where its links lead (notes.js ready).
      list.touch(ws);
      list.read(d, now);
      await this.reads.needs.told([ws]);
      const one = rel.includes("/") ? null : list.named(d, this.gate.look(), name);
      return { edit, ...(one && { [edit === "card" ? "item" : "note"]: one.name }) };
    }
    return null;
  }
  // A spec or a decision, by the lists of every workspace that has them read; also its copy in another worktree of its repo.
  // While this workspace's own list isn't read nobody can say.
  async paper({ ws, at, ground }, until) {
    const { papers } = this.reads;
    if (!papers.isRead(ws)) {
      const read = papers.wanting(ws, () => papers.read(ws)); // a phone waits for it: it comes first
      await within(read, Math.max(0, until - Date.now()), null);
      if (!papers.isRead(ws)) { read.then(() => papers.isRead(ws) && this.gate.nudge("files", ws), () => {}); return { edit: "mac" }; } // it asks again then
    }
    const spots = (p) => ground.places.filter((x) => x.git && holds(x.at, p)).map((x) => `${x.of ?? x.key} ${inOf(p, x.at)}`), here = new Set(spots(at));
    for (const [id, k] of papers.kept) for (const [list, edit] of [["specs", "spec"], ["decisions", "decision"]]) {
      const reals = await Promise.all(k[list].map((x) => (typeof x.file === "string" ? this.homes.real(x.file) : null)));
      const i = reals.findIndex((r) => r && (same(r, at) || spots(r).some((s) => here.has(s))));
      if (i >= 0) return id === ws ? { edit, item: k[list][i].r.id } : { edit: "mac" };
    }
    return null;
  }

  // --- whether it tells agents what to do ---

  async steers(it) {
    const its = { asked: it.asked, path: it.path, up: this.up(it), real: it.at };
    return S.steers(its) ?? S.steers({ ...its, texts: await this.texts(it), ...(await this.takenIn(it)) });
  }
  // The place's own folders from the workspace's root on. One that lies elsewhere: its name, and every folder with a dot around it. Of a
  // worktree elsewhere its name alone: Herdr keeps them in ~/.herdr.
  up({ ground, place }) {
    const p = ground.places.find((x) => x.key === place), root = ground.places.find((x) => x.kind === "root"), alone = (at) => {
      const all = (holds(this.homes.home, at) ? inOf(at, this.homes.home) : at).split("/").filter(Boolean);
      return all.filter((n, i) => i === all.length - 1 || n.startsWith(".")).join("/");
    };
    if (root && holds(root.at, p.at)) return `${alone(root.at)}/${inOf(p.at, root.at)}`;
    return p.kind === "tree" ? path.basename(p.at) : alone(p.at);
  }
  // The real paths of every workspace's own texts and of the Herdr guide; and the file itself when it lies in what a workspace's folder keeps
  // elsewhere through a link (its presets, its automations).
  async texts({ at }) {
    const now = this.gate.look(), out = [];
    for (const d of now.all) {
      for (const w of ["instructions", "brief", "pr", "guide"]) { const f = textFile(d, w, { ...this.from, now }); if (f) out.push(await this.homes.real(f.file)); }
      const list = d.dir ? await io.readdir(d.dir, { withFileTypes: true }).catch(() => []) : [];
      for (const e of list) if (e.isSymbolicLink()) { const real = await this.homes.real(`${d.dir}/${e.name}`); if (real && holds(real, at)) out.push(at); }
    }
    return out.filter(Boolean);
  }
  // { named, sure }: whether an AGENTS.md, CLAUDE.md or the like on the way down to it leads to it, or takes it in.
  async takenIn(it) {
    try { return await within(this.reaches(it), NAMED, { sure: false }); } catch { return { sure: false }; }
  }
  async reaches({ ground, at, stat }) {
    const seen = new Set(), unsure = { sure: false }, dirs = [];
    let next = [], files = 0, bytes = 0, words = 0;
    for (let d = path.dirname(at); inside(ground, d); d = path.dirname(d)) { dirs.push(d, `${d}/.claude`); if (d === "/") break; }
    for (const d of dirs) {
      try { next.push(...(await io.readdir(d)).filter(S.isName).map((n) => `${d}/${n}`)); } catch (e) { if (!missing(e)) return unsure; }
    }
    for (let deep = 0; next.length; deep++) {
      const more = [];
      for (const f of next) {
        let real, st;
        try { real = await io.realpath(f); st = await io.stat(real, { bigint: true }); } catch (e) { if (missing(e)) continue; return unsure; }
        if (st.ino === stat.ino && st.dev === stat.dev) return { named: [at] };
        if (seen.has(real) || !st.isFile() || !inside(ground, real)) continue; // what's elsewhere isn't looked into
        seen.add(real);
        bytes += Number(st.size);
        if (deep > DEEP || ++files > FILES || bytes > BYTES) return unsure;
        let text;
        try { text = await io.readFile(real, "utf8"); } catch { return unsure; }
        const taken = S.takesIn(text);
        if ((words += taken.length) > WORDS) return unsure;
        for (const w of taken) for (const by of new Set([path.dirname(real), path.dirname(f)])) more.push(w.startsWith("~/") ? `${this.homes.home}/${w.slice(2)}` : path.resolve(by, w));
      }
      next = [...new Set(more)];
    }
    return { sure: true };
  }

  // --- what's read ---

  // Beside a fresh answer of `file`: whether there's a button. A Mac that can't say it soon says that it's for the Mac.
  async edits(args, on, ok) {
    if (["mark", "from", "before"].some((k) => args[k] !== undefined) || (ok.kind === undefined && !ok.same && !ok.changed)) return {};
    const at = [on.at ?? []].flat()[0], p = at && on.ground && inside(on.ground, at);
    if (!p) return {};
    if (ok.kind !== undefined && ok.text === undefined) return { edit: "kind" };
    const it = { ws: on.ws, ground: on.ground, asked: args.path, place: p.key, path: inOf(at, p.at), at };
    const look = async () => { const stat = await io.stat(at, { bigint: true }); return { ...it, stat, size: Number(stat.size) }; };
    const key = `${on.ws} ${at}`, job = look().then((x) => this.may(x, Date.now() + SOON)), soon = await within(job, SOON, null).catch(() => ({ edit: "mac" }));
    // Said too soon: whoever has it open is told once to ask again. Not each time, or a slow Mac would be asked without end.
    if (soon) this.owed.delete(key);
    else if (!this.owed.has(key)) { this.owed.add(key); job.then(() => this.gate.nudge("files", on.ws), () => {}); }
    const { edit, sign, item, note } = soon ?? { edit: "mac" };
    return { edit, ...(sign && { sign }), ...(item && { item }), ...(note && { note }) };
  }
  async edit(phone, args, on) {
    if (on.says) return on.says;
    const { says, it } = await this.open(on.ws, args.place, args.path, on.until);
    if (says) return says;
    on.at = it.at;
    const m = await this.may(it);
    if (m.edit !== true) return { ...this.head(it), ...m };
    const keys = mask(it.o.text), back = this.back(it, m);
    if (keys.length) this.left.set(args, { phone, ws: on.ws, on: this.files.nameOf(it.ground, it.at) });
    return { ...this.head(it), text: it.o.text, sum: it.o.sum, bytes: it.size, ...m, ...(keys.length && { keys }), ...(back && { back }) };
  }
  // What looks like a key left for a phone: that's written down as after Show.
  shown(ok, args) {
    const it = this.left.get(args);
    this.left.delete(args);
    if (ok && it) this.gate.looked?.note({ ...it, what: "show", of: "text" });
  }
  async differs({ place, path: rel, with: mine }, on) {
    if (on.says) return on.says;
    if (typeof mine !== "string" || !mine.isWellFormed() || mine.includes("\0")) throw stop("failed", "file_differs: no text");
    if (size(mine) > EDIT_MOST) throw stop("too_long");
    const { says, it } = await this.open(on.ws, place, rel, on.until);
    if (says) return says;
    on.at = it.at;
    const now = this.now_(it, await this.may(it));
    return now.edit !== true ? { ...this.head(it), ...now } : { state: "here", ...now, ...changesOf(now.text, mine) };
  }
  // The file as a phone gets it beside a refusal.
  now_(it, { edit, sign }) { return edit === true ? { sum: it.o.sum, text: it.o.text, edit, ...(sign && { sign }) } : { edit }; }
  // What Put it back would bring, while nobody changed the file since; and never nothing: no file is taken away from here.
  back(it, { sign }) {
    const b = this.before.of(it.at, it.bytes), old = b && this.before.take(b.act, it.at)?.bytes, o = old && opened(old);
    return o?.edit === true && old.length <= EDIT_MOST ? { act: b.act, at: b.at, until: b.until, sum: o.sum, ...(sign && { sign }) } : null;
  }

  // --- a press ---

  // Which file it's about: { p?, at: { place, path } }, p: what was signed, or { bad: why }.
  named({ place, path: rel, text, sig }) {
    if (text === undefined && sig === undefined) return typeof place === "string" && typeof rel === "string" ? { at: { place, path: rel } } : { bad: "text" };
    const bytes = typeof text === "string" && text.length <= 32768 ? unbase64(text) : null, p = bytes && A.partsOf(bytes);
    if (p?.do !== "file") return { bad: bytes && A.otherVersion(bytes) ? "version" : "text" };
    const i = p.item.indexOf(" ");
    return { p, at: { place: p.item.slice(0, i), path: p.item.slice(i + 1) } };
  }
  press(phone, args, on, back) {
    if (on.bad) return no(on.bad);
    if (on.none) throw stop("not_there");
    const { p, args: at } = on, asked = [back ? "back" : "save", at.place, at.path, p ? args.text : args.was, back ? args.to ?? null : typeof args.with === "string" ? sumOf(args.with) : null];
    return this.does.once({ phone, ws: on.ws, what: "file-save", act: p ? p.n : args.act, asked }, async (run) => {
      const its = { back, p, at, with: args.with, was: p ? p.seen : args.was, to: p ? (p.back === "-" ? null : p.back) : args.to };
      const why = this.wrong(run, its, args);
      if (why) return no(why);
      if (on.says) return on.says.state === "slow" ? no("busy") : no("edit", { edit: "mac" });
      for (let i = 0; i < TRIES; i++) {
        const r = await this.once(run, its, on);
        if (r) return r;
      }
      return no("busy");
    });
  }
  // What's wrong with what was sent, or null.
  wrong(run, its, { text, sig }) {
    if (its.p) {
      const { why } = this.does.signed(run, { text, sig }, "file");
      if (why) return why;
      if (its.back !== (its.p.back !== "-")) return "text";
    }
    if (!SUM.test(its.was)) return "text";
    if (its.back) return typeof its.to === "string" && its.with === undefined ? null : "text";
    if (typeof its.with !== "string" || !its.with.isWellFormed() || its.with.includes("\0")) return "text";
    if (size(its.with) > EDIT_MOST) return "long";
    return its.p && sumOf(its.with) !== its.p.to ? "text" : null;
  }
  // One go at it: its answer, or null when the file was another one meanwhile with the same text in it.
  async once(run, its, on) {
    const { says, it } = await this.open(on.ws, its.at.place, its.at.path, Date.now() + SLOW), { entry: x } = run;
    if (says) return this.refused(says);
    x.its = { ...its.at }; // for `now`, which is made anew each time it's asked for
    let m = await this.may(it);
    if (m.edit !== true) return no("edit", m);
    if (m.sign && !its.p) return no("sign", { sign: true, steers: m.steers });
    await this.between?.(it);
    let edit = "mac";
    const stands = () => {
      this.does.still(x, run.key); // first: for a workspace that's off, or a phone that may not come in any more, it throws, and the press never was
      let st;
      try { if (fs.realpathSync.native(it.at) !== it.at) return "changed"; st = fs.statSync(it.at, { bigint: true }); } catch (e) { return missing(e) ? "gone" : "write"; }
      if (st.ino !== it.stat.ino || st.dev !== it.stat.dev) return "changed";
      const name = byName(it);
      if (name) edit = name;
      return name || this.fence.opens(it.ws, it.at) !== true ? "edit" : null;
    };
    const r = await this.writer.put(it.at, {
      exact: true, stands, entry: { act: x.act, file: it.at, which: "file", ws: it.ws, by: its.back ? "back" : "save" },
      // An AGENTS.md may have begun to name it.
      within: async () => { const steers = await this.steers(it); m = { edit: true, ...(steers && { sign: true, steers }) }; if (steers && !its.p) throw new Stop("sign"); },
      next: (raw) => {
        const said = this.next(raw, it, its);
        if (said?.edit) edit = said.edit;
        return said;
      },
      still: () => (its.p && this.now() - its.p.at > FOR ? "clock" : null), // the Mac may have slept in the middle
      begin: ({ next, was, to }) => run.begin({ look: this.told(it, its, m), by: { file: true, act: x.act, was, to, sum: opened(next).sum, bytes: next.length } }),
    });
    if (r.is === "in") {
      const bytes = bytesOf(r.text);
      if (r.kept) { this.gate.nudge("files", it.ws); if (m.steers === "named") this.reads.settings.touched(it.def); }
      return { is: "in", ...(!r.kept && { same: true }), sum: opened(bytes).sum, bytes: bytes.length };
    }
    if (r.why === "changed") return (await this.open(it.ws, its.at.place, its.at.path, Date.now() + SLOW)).it?.o?.sum === its.was ? null : no("changed");
    if (r.why === "gone" && !its.back) return this.refused((await this.open(it.ws, its.at.place, its.at.path, Date.now() + SLOW)).says ?? { state: "gone" });
    return r.why === "edit" ? no("edit", { edit }) : r.why === "unsafe" ? no("edit", { edit: "not_text" }) : r.why === "sign" ? no("sign", { sign: true, steers: m.steers }) : no(r.why);
  }
  // A state of the file as a press hears it.
  refused({ state, up, tree }) {
    if (state === "gone") return no("gone", { ...(up && { up }), ...(tree && { tree }) });
    const edit = { git: "git", denied: "locked", folder: "kind", other: "kind", outside: "mac", nowhere: "mac" }[state];
    return edit ? no("edit", { edit }) : no("busy");
  }
  // The file's new text, or { no: why }.
  next(raw, it, its) {
    const old = bytesOf(raw), o = opened(old), not = (edit) => ({ no: "edit", edit });
    if (old === null) return { no: "gone" };
    if (old.length > EDIT_MOST) return not("long");
    if (o.edit !== true) return not(o.edit);
    if (o.sum !== its.was) return { no: "changed" };
    let next;
    if (its.back) {
      next = this.before.of(it.at, old)?.act === its.to ? this.before.take(its.to, it.at)?.bytes : null;
      if (!next || opened(next).edit !== true) return { no: "gone" };
      if (its.p && opened(next).sum !== its.p.to) return { no: "text" };
    } else if (!(next = dress(old, its.with))) return { no: "text" };
    return next.length > EDIT_MOST ? { no: "long" } : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(next);
  }
  // Its line in Settings > Phone: the file in its project, with the repo and the branch when it's in one.
  told(it, { back }, { sign }) {
    const p = it.ground.places.find((x) => x.key === it.place), repo = (p.of && it.ground.places.find((x) => x.key === p.of)) || p;
    return { what: "file", how: `${back ? "back" : "save"}${sign ? "-steers" : ""}`, ...(p.branch ? { on: `${repo.name} · ${p.branch}: ${it.path}` } : { on: it.path, item: p.name }) };
  }

  // --- what became of one ---

  entry({ act, ws }) { return this.before.look().find((e) => e.act === act && e.ws === ws && e.which === "file") ?? null; }
  judge(x) {
    const word = this.words.get(x);
    if (word) return { is: word };
    this.asks(x);
    return { is: "unsure", later: true };
  }
  // Looks at the file without holding anybody up, and keeps what that said.
  asks(x) {
    if (!this.asking.has(x)) this.asking.set(x, this.became(x).then((word) => { if (word !== "later") this.words.set(x, word); }, (e) => this.log("a file that was begun:", e?.word ?? e?.code ?? e?.name)).finally(() => this.asking.delete(x)));
    return this.asking.get(x);
  }
  async became(x) {
    const e = this.entry(x);
    if (!e) return "never"; // the old text is kept before it's begun, and goes when nothing was written
    try { await this.homes.bytes(e.file, (at) => at === e.file, 1 << 23); } catch (err) { return err?.word === "not_there" ? "unsure" : "later"; }
    return this.writer.judge(x, () => e.file);
  }
  async tells(x) {
    if (x.more?.same) return {};
    const e = this.entry(x), { it } = e ? await this.openAt(x.ws, e.file).catch(() => ({})) : {}, m = it?.bytes && printOf(it.bytes) === x.by.to ? await this.may(it) : null;
    const back = m?.edit === true ? this.back(it, m) : null;
    return { sum: x.by.sum, bytes: x.by.bytes, ...(back && { back }) };
  }
  // The file as it is by now, for one that was changed since. After a new start of this program nobody knows which one that was.
  async nows(x) {
    if (x.why !== "changed") return null;
    const { it } = x.its ? await this.open(x.ws, x.its.place, x.its.path, Date.now() + SLOW).catch(() => ({})) : {};
    return { now: it ? this.now_(it, await this.may(it)) : null };
  }
}
