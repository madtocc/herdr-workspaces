// A phone makes a workspace: of a folder beside the own folder of one that's on for phones, or of a new folder there. Signed with
// its key every time, whatever its switch for Face ID says. It needs neither Herdr's engine nor its window.
//
//   ws_make { ws, text, sig, name, folder? }   the message as newwssigned.js writes it, in base64, and the two names it has the sums of
//   ws_did { ws, act }                         what became of the one with that number
//
// { is: "in", ws }: it's there. { is: "no", why }: nothing was made; why "used" has `ws`, whose own folder it is. Which folder may be
// picked is beside.js's rule alone, how a workspace is written newwsfacts.js's, each number counts once by presses.js.
//
// It's put together in a hidden folder in ~/.herdr/workspaces, .phone-<act>, which no reader takes for a workspace, and one rename()
// makes it one, whole. Right before that all is compared once more, and nothing is waited for in between. So after a crash the
// hidden folder's inode says it: a workspace has it, or none was made. What was begun and isn't there is taken back at the next
// start: only the two files by their names, and folders only empty ones, by the inode that was noted, a new one also only under the name
// it was made with. Neither a name nor a path is in what's noted (a fingerprint of that name is), nor in worker.log. While another
// program holds the lock then, it's tried again, and until it was done none that was begun is judged.
//
// Its lines in .index are there before it is: the launcher gives an agent its instructions by them, and else only a window writes them.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import * as S from "../signfacts.js";
import * as P from "../putawayfacts.js";
import { readOrder } from "../arrange.js";
import { folderIds, fold, keyOf } from "./book.js";
import { no as stop, under } from "./homes.js";
import { cleaned, lengthOf, LONGEST } from "./namefacts.js";
import { configText, idFor, indexLines, instructionsStarter, withIndex, withoutIndex } from "./newwsfacts.js";
import { otherVersion, partsOf } from "./newwssigned.js";
import { sumOf } from "./presses.js";
import { hold, put, sweep } from "./put.js";

const FOR = 300000, AHEAD = 60000;         // how old a message may be, and how far ahead of this Mac's clock
const TEXT = Math.ceil(S.LONGEST / 3) * 4; // the longest it may be, in base64
const FOLDER = 100;                        // signs of a new folder's name
const WAIT = 15000, ASKED = 2000;          // how long a phone waits for it, and for what became of one
const AGAIN = 5;                           // how often it's compared anew because something changed meanwhile
const LATER = 5000;                        // ms until what was half made is looked after again
const FILES = ["workspace.jsonc", "AGENTS.md"];
const HIDDEN = /^\.phone-[0-9a-f]{16}$/;

const no = (why, more) => ({ is: "no", why, ...more });
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const later = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };
const exec = (cmd, args, { timeout } = {}) => new Promise((done, fail) => execFile(cmd, args, { timeout, maxBuffer: 9 * 1024 * 1024 }, (e, stdout) => (e && typeof e.code !== "number" ? fail(e) : done({ code: e ? e.code : 0, stdout }))));
// Which folder this is, whatever it's called. Null: there's nothing. Throws when that can't be said.
const inode = (at) => { try { return String(fs.lstatSync(at, { bigint: true }).ino); } catch (e) { if (["ENOENT", "ENOTDIR"].includes(e.code)) return null; throw e; } };
const onDisk = (dir) => { try { const h = fs.openSync(dir, "r"); try { fs.fsyncSync(h); } finally { fs.closeSync(h); } } catch {} };
function write(file, text) {
  const h = fs.openSync(file, "wx", 0o644);
  try { fs.writeFileSync(h, text); fs.fchmodSync(h, 0o644); fs.fsyncSync(h); } finally { fs.closeSync(h); }
}

export class NewWs {
  // reads: reads.js. beside: beside.js. presses: setting.js's. book: book.js. dir: ~/.herdr/phone. refuses(phone id): why it may not come
  // in, or null. used(number): whether a check of an account had it.
  constructor({ reads, beside, presses, book, dir, refuses, used = () => false, now = Date.now, log = () => {}, again = LATER }) {
    Object.assign(this, { gate: reads.gate, homes: reads.homes, beside, presses, book, dir, refuses, used, now, log, again, begun: false, timer: null, over: false, lock: `${dir}/workspaces.lock`, last: Promise.resolve() });
    this.root = this.homes.root;
    this.index = `${this.root}/.index`;
    presses.judge("workspace", (x) => this.says(x));
    this.gate.add("ws_make", "one", (phone, a, _l, [ws]) => this.asked(phone, a, ws)).add("ws_did", "one", (phone, a, _l, [ws]) => this.did(phone, a, ws));
  }

  // --- what's asked ---

  async asked(phone, { text, sig, name, folder }, ws) {
    const bytes = typeof text === "string" && text.length <= TEXT ? S.unbase64(text) : null, p = bytes && partsOf(bytes);
    if (!p) return no(bytes && otherVersion(bytes) ? "version" : "text");
    if (!this.named(p, name, folder ?? null)) return no("text");
    if (p.phone !== phone.id) return no("phone"); // a phone hands over its own alone
    if (p.ws !== ws.id) return no("text");
    if (this.mac() !== p.mac) return no("mac");
    const key = keyOf(this.book, phone.id);
    if (!key) return no("phone");
    if (typeof sig !== "string" || !S.verified(bytes, S.unbase64(sig), key)) return no("signature");
    if (this.used(p.n)) return no("number");
    if (!this.presses.known()) throw stop("failed", "the presses can't be read");
    const id = { act: p.n, phone: phone.id, ws: ws.id, what: "workspace" };
    const done = this.presses.once(id, ["workspace", text], (x) => this.turn(() => this.make(x, p, name, folder ?? null, key)));
    done.then((r) => { if (r.is === "no") this.log(`${phone.id}: a workspace wasn't made: ${r.why}`); }, () => {});
    // One that takes longer goes on: the phone asks with its number.
    return this.told(id, await later(done, WAIT, { is: "running" }));
  }
  // Whether these are the names it was signed for, and names that can be given. The phone tidies them by the same rule before it signs.
  named(p, name, folder) {
    const is = (v, sum, most) => typeof v === "string" && v !== "" && lengthOf(v) <= most && cleaned(v) === v && sha(v) === sum;
    if (!is(name, p.name, LONGEST)) return false;
    return p.folder === "-" ? folder === null : is(folder, p.folder, FOLDER) && !/^\.|[/:]/.test(folder) && Buffer.byteLength(folder) <= 255;
  }
  mac() { try { return fs.readFileSync(`${this.dir}/hostkey`, "utf8").trim().split(/\s+/)[1] ?? null; } catch { return null; } }
  // One after another: two phones may want the same folder.
  turn(fn) {
    const mine = this.last.then(fn);
    this.last = mine.then(() => {}, () => {});
    return mine;
  }
  // As the phone hears it. A workspace is named only while it's on.
  told(id, r) {
    const on = (ws) => (this.gate.look().on.some((d) => d.id === ws) ? ws : null);
    if (r.is === "in") return { is: "in", ws: on(r.now) };
    const own = r.why === "used" ? on(this.presses.of(id)?.own) : null;
    return r.is === "no" ? no(r.why, own ? { ws: own } : {}) : { is: r.is === "unsure" && !this.begun ? "running" : r.is };
  }
  async did(phone, { act }, ws) {
    const id = { act, phone: phone.id, ws: ws.id }, had = this.presses.of(id);
    if (this.used(act) || (had?.what && had.what !== "workspace")) return { is: "never" }; // it's another press's, so none of these can have it
    return this.told(id, await later(this.presses.did(id), ASKED, { is: "running" }));
  }

  // --- making it ---

  // Under its number: from here on whatever becomes of it is kept.
  async make(x, p, name, folder, key) {
    const age = this.now() - p.at;
    if (age > FOR || age < -AHEAD) return no("clock");
    const f = await this.beside.find(x.ws, p.place);
    if (f.why) return no(f.why === "reading" ? "busy" : f.why);
    if ((folder === null) !== (f.name !== null)) return no("folder"); // a new one goes right into the group's folder, and that one itself is none
    if (f.name !== null && sha(f.name) !== p.seen) return no("changed");
    if (f.ws) return no("used", { own: f.ws });
    // had: the folder's inode. made: the same of a new one, once it's there.
    const at = folder === null ? f.at : `${f.at === "/" ? "" : f.at}/${folder}`, run = { x, p, key, name, at, fresh: folder !== null, had: null, made: null, id: null, ino: null, hidden: `${this.root}/.phone-${x.act}`, def: null, done: false };
    const held = await hold(this.lock);
    if (typeof held === "string") return no(held);
    try { return await this.makes(run, p.color, held); }
    finally {
      if (!run.done && !(await this.takeBack({ ...run, act: x.act }, at, run.def))) this.presses.leave(x, this.noted(run));
      held.free();
    }
  }
  async makes(run, color, held) {
    const { x, at, name, hidden } = run, wrong = (await this.fits(run)) ?? this.alone(run);
    if (wrong) return wrong;
    const root = this.written(at);
    if (root.trim() !== root) return no("folder"); // its settings would be read as another folder's
    run.id = this.free(at);
    fs.mkdirSync(hidden, { mode: 0o700 });
    run.ino = inode(hidden);
    this.presses.begin(x, { was: null, to: run.id, by: this.noted(run), look: { what: "workspace", how: path.basename(at) } });
    if (run.fresh) {
      try { fs.mkdirSync(at); } catch (e) {
        if (e.code === "EEXIST") return (await this.fits(run)) ?? no("busy");
        if (e.code === "ENOENT" || e.code === "ENOTDIR") return no("place");
        if (e.code === "ENAMETOOLONG" || e.code === "EILSEQ") return no("text");
        throw e;
      }
      run.made = run.had = inode(at);
      this.presses.step(x, "folder", this.noted(run));
    }
    write(`${hidden}/workspace.jsonc`, configText(name, color, root, []));
    write(`${hidden}/AGENTS.md`, instructionsStarter(name));
    onDisk(hidden);
    const its = await this.within(at);
    run.def = this.defOf(run, its);
    const listed = await this.lists(null, run.def);
    if (listed) return listed;
    for (let i = 0; i < AGAIN; i++) {
      const why = await this.fits(run);
      if (why) return why;
      // Nothing is waited for from here to the rename.
      if (!held.still()) return no("busy");
      const there = `${this.root}/${run.id}`;
      if (this.taken(run.id)) {
        const was = run.def;
        run.id = this.free(at);
        this.presses.step(x, "id", this.noted(run));
        run.def = this.defOf(run, its);
        const said = await this.lists(was, run.def);
        if (said) return said;
        continue;
      }
      if (inode(hidden) !== run.ino) return no("write");
      if (inode(there) !== null) continue;
      const other = this.alone(run);
      if (other) return other;
      try { fs.renameSync(hidden, there); } catch (e) { if (inode(there) !== run.ino) { if (["EEXIST", "ENOTEMPTY"].includes(e.code)) continue; throw e; } } // a disk over a network may do it and say that it didn't
      run.done = true;
      onDisk(this.root);
      await this.after(run.id);
      return { is: "in", now: run.id };
    }
    return no("busy");
  }
  // print: which name its new folder has, for finding that one again.
  noted({ x, at, fresh, id, ino, made }) { return { id, ino, made, ...(fresh && { print: sumOf([x.act, path.basename(at)]) }) }; }

  // Whether it may still be made, as things stand at this moment: null, or how it's refused. Nothing is waited for after the last look.
  async fits(run) {
    for (let i = 0; i < AGAIN; i++) {
      await this.homes.settle(() => this.gate.look().all);
      await this.beside.see([run.at]);
      const r = this.fitsNow(run);
      if (r !== "again") return r;
    }
    return no("busy");
  }
  fitsNow(run) {
    const { x, p, key, at } = run, now = this.gate.look(), shut = this.refuses(x.phone);
    if (!now.on.some((d) => d.id === x.ws)) throw stop("not_there");
    if (shut && shut !== "removed") throw stop("failed", "the phones are shut out");
    if (shut || keyOf(this.book, x.phone) !== key) return no("phone");
    if (this.now() - p.at > FOR) return no("clock"); // the Mac may have slept in the middle
    if (!now.sure || !this.homes.known(now.all)) return "again"; // one that's new is compared by where its folder really is
    const why = this.beside.mayUse(at, now), own = this.beside.ownOf(at, now);
    if (why === "reading") return "again";
    if (run.fresh && !run.made) return why === "place" ? null : why === null || own ? no("taken") : no("folder");
    if (own) return no("used", { own });
    if (this.beside.unread(at, now)) return no("busy"); // one that's on has it as its own, as far as anybody knows
    if (why) return no(why);
    run.had ??= inode(at);
    return inode(at) === run.had ? null : no("place"); // another folder was put where it was
  }

  // The id: none of a folder that's there, and none that the switches name as off, or it would be off from its first moment.
  free(at) { return idFor(path.basename(at), (id) => this.taken(id)); }
  taken(id) {
    const { all } = this.gate.look();
    return inode(`${this.root}/${id}`) !== null || all.isOff?.(id) === true || all.some((d) => fold(d.id) === fold(id)) || this.hides(id);
  }
  // Whether the switcher still has it as hidden, from one that was deleted: a new one would be made under Hidden.
  hides(id) { try { return readOrder(fs.readFileSync(`${this.root}/.order.json`, "utf8")).hidden.some((x) => fold(x) === fold(id)); } catch { return false; } }
  // One that's off is looked for under other ids too, by its name and its root (book.js follow()): one like it isn't made, or a switch
  // couldn't tell the two apart. Null, or how it's refused.
  alone(run) {
    const root = this.full(run.at);
    try { return this.book.takenForOff({ mark: `root ${fold(root)}`, root, listed: [], name: run.name }) ? no("name") : null; }
    catch (e) { if (e?.unread) return no("write"); throw e; }
  }

  // --- what's written ---

  // Its folder as workspace.jsonc has it, and as that's read again.
  written(at) { const { home } = this.beside; return under(at, home) ? `~${at.slice(home.length)}` : at; }
  full(at) { const s = this.written(at); return s.startsWith("~") ? this.homes.home + s.slice(1) : s; }
  // What's in it, as defs.js looks for it: its folders, and whether it's a project itself.
  async within(at) {
    const all = (await this.homes.list(at)) ?? [], children = all.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
    return { children, own: (await this.homes.isProject(at, all, children)).own };
  }
  defOf({ id, at }, { children, own }) { const root = this.full(at); return { id, root, instructions: `${this.root}/${id}/AGENTS.md`, folders: own ? [root] : [], children }; }
  // Its lines into .index, and those it had under another id out of it. Null, or how it's refused.
  async lists(was, def) {
    if (!was && (!def || !indexLines(def).length)) return null;
    const gone = new Set(was ? indexLines(was) : []), without = (text) => (gone.size ? String(text ?? "").split("\n").filter((l) => !gone.has(l)).join("\n") : text);
    const r = await put(this.index, (text) => (def ? withIndex(without(text), def) : text === null ? { gone: true } : without(text)));
    return r.is === "in" ? null : no(r.why === "busy" ? "busy" : "write");
  }

  // --- once it's there ---

  // A failure takes nothing back: it's there. since: when it was made, for one that a program before this one made.
  async after(id, since = null) {
    try { await this.forget(id, since); } catch (e) { this.log("what was put away under a new workspace's id:", e?.code ?? e?.name); }
    try { await this.homes.look(); } catch (e) { this.log("a new workspace's folders:", e?.code ?? e?.name); }
    this.gate.nudge("workspaces");
  }
  // What was put away in Needs you of one that had this id before, as the window does it (main.js forgetPutAway()).
  async forget(id, since) {
    const file = `${this.homes.home}/${P.LOG_FILE}`, readTextFile = async (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
    const state = await P.readState({ readTextFile, exec, file });
    if (state.broken || !P.hasWorkspace(state, id)) return;
    if (since !== null && [state.archived[id] ?? 0, ...Object.values(state.marks).filter((m) => m.ws === id).map((m) => m.at)].some((at) => at > since)) return; // the person's own doing since
    const r = await P.write({ exec, file }, P.forgetLines(id));
    if (!r.ok) this.log("what was put away under a new workspace's id:", r.why);
  }

  // --- what was begun and isn't there ---

  // Takes back what one made, each thing only while it's the very one that was made. at: its new folder. def: its lines in .index, else all
  // under an id that nobody has. Never throws; false: something of it is still there. The files first: on a full disk .index has room
  // again then. A new folder with something in it is the person's.
  async takeBack({ act, id, ino, made }, at, def = null) {
    let all = true;
    const stays = (what, why) => { all = false; this.log(`${what} stays:`, why); }, tries = async (what, fn) => { try { await fn(); } catch (e) { stays(what, e?.code ?? e?.name); } }, hidden = `${this.root}/.phone-${act}`;
    if (!ino) return true;
    await tries("a hidden folder", () => {
      if (inode(hidden) !== ino) return;
      for (const n of FILES) try { fs.unlinkSync(`${hidden}/${n}`); } catch (e) { if (e.code !== "ENOENT") throw e; }
      fs.rmdirSync(hidden);
    });
    if (made && at === undefined) stays("a new folder", "it can't be looked for now");
    if (made && at) await tries("a new folder", () => { try { if (inode(at) === made) fs.rmdirSync(at); } catch (e) { if (!["ENOTEMPTY", "EEXIST"].includes(e.code)) throw e; } });
    await tries("a line in .index", async () => {
      let r = null;
      if (def) r = await this.lists(def, null);
      else if (inode(this.index) !== null && inode(`${this.root}/${id}`) === null) r = await put(this.index, (text) => (text === null ? { gone: true } : withoutIndex(text, id)));
      if (r?.is === "no") stays("a line in .index", r.why);
    });
    return all;
  }
  // The folder with this inode among those beside a workspace's own, under the name it was made with, or null: there's none, or somebody
  // gave it another name, so it's theirs. Undefined: that can't be said now.
  async where({ ws, act }, { made, print }) {
    if (!made) return null;
    const d = this.homes.all().find((x) => x.id === ws), dir = d && await this.beside.lies(d), all = dir && await this.homes.list(dir);
    if (!all) return undefined;
    const its = all.find((e) => e.isDirectory() && sumOf([act, e.name]) === print);
    return its && inode(path.join(dir, its.name)) === made ? path.join(dir, its.name) : null;
  }

  // Which workspace has this inode, whatever it's called by now, or null.
  idOf(ino, id) { return ino ? [id, ...folderIds(this.root)].find((i) => i && inode(`${this.root}/${i}`) === ino) ?? null : null; }
  says(x) {
    if (!this.begun) return { is: "unsure", later: true };
    const { id, ino } = { ...x.by, ...x.note }, now = this.idOf(ino, id);
    return { is: now ? "in" : "never", now };
  }

  // At the worker's start, before a phone can come in and before the presses that were begun are judged.
  async start() {
    this.begun = await this.clear();
    if (!this.begun) this.later();
  }
  // Again until it was done, in the turn of those that are made. Those that were begun are judged then.
  later() {
    if (this.over) return;
    this.timer = setTimeout(() => this.turn(async () => {
      this.begun = await this.clear();
      if (!this.begun) return this.later();
      for (const x of this.mine()) if (x.state === "begun" && !x.going) this.presses.settle(x);
    }).catch((e) => this.log("workspaces that were half made:", e?.code ?? e?.name)), this.again);
    this.timer.unref?.();
  }
  stop() { this.over = true; clearTimeout(this.timer); }
  mine() { return [...(this.presses.known()?.values() ?? [])].filter((x) => x.what === "workspace"); }
  // Takes back what was half made and isn't there. False: it couldn't be begun.
  async clear() {
    if (!this.presses.known()) return false;
    let left = [];
    try { left = fs.readdirSync(this.root).filter((n) => HIDDEN.test(n)); } catch {}
    if (!left.length && this.mine().every((x) => x.state === "in")) return true;
    // The program before this one may still be at it.
    const held = await hold(this.lock);
    if (typeof held === "string") { if (this.why !== held) this.log("workspaces that were half made:", held); this.why = held; return false; }
    try {
      const mine = this.mine().filter((x) => !x.going);
      sweep(this.index);
      // Also of those that ended: what they made may not have gone then, and what's gone already stays so.
      for (const x of mine.filter((x) => x.state !== "in")) {
        const its = { ...x.by, ...x.note, ...x.rest };
        try {
          const id = this.idOf(its.ino, its.id);
          if (id) { if (x.state === "begun") await this.after(id, x.at); continue; }
          const all = await this.takeBack({ act: x.act, ...its }, await this.where(x, its));
          if (!all || x.rest) this.presses.leave(x, all ? null : its);
        } catch (e) { this.presses.leave(x, its); throw e; }
      }
      // One that ended before its number was written down is empty. Anything else in there isn't this program's.
      for (const n of left) if (!this.mine().some((x) => x.by && n === `.phone-${x.act}`)) try { fs.rmdirSync(`${this.root}/${n}`); } catch {}
    } catch (e) { this.log("a workspace that was half made:", e?.code ?? e?.name); }
    finally { held.free(); }
    return true;
  }
}
