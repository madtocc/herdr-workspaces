// Which folders a phone may make a workspace of: those that lie beside the own folder of a workspace that's on for phones, and a
// new one there. Any other folder needs the Mac.
//
//   ws_picks {}    { state, n, colors: [{ v, hex }], color, groups: [{ ws, beside: [names], place, folders: [{ place, name, ws? }], more? }] }
//
// A group is one folder with the workspaces whose own folders lie in it, only those that are on. Whether another folder in there may
// be picked says one rule, mayUse(), for the list and for whoever makes the workspace. One that is, holds or lies in a folder of a
// workspace that's off isn't in the list, and nothing says that it was left out. A phone names a folder by its key, and that
// counts only when the list made at that moment has it: no key opens anything else.
//
// Such a folder is also known by its number on the disk, as long as it's on the same one: it was given another name or put elsewhere,
// and the settings of the one that's off don't say so. Only here: elsewhere on the phone it's what the path says that counts.
//
// A folder is looked at from outside: macOS asks the person before a program opens Documents and some others. Only the
// folder they lie in is opened, for their names, and one with a .git, for whose repo it is.

import crypto from "node:crypto";
import fs from "node:fs";
import { execFile } from "node:child_process";
import path from "node:path";
import { MARK, PALETTE } from "../notif.js";
import { covers, letters } from "./homes.js";
import { fold, numberOf, numbersOf } from "./book.js";
import { placeKey, realOf } from "./fence.js";
import { freeColor, indexable } from "./newwsfacts.js";

const MOST = 500;     // folders of a group
const LONG = 5000;    // ms one list may take a phone, then it's "reading" and goes on
const SEEN = 5000;    // ms that a look at the disk counts
const TOLD = 5000;    // keys that are remembered
const NOTED = 60000;  // ms until it's looked again which folders those that are off have
const DATA = "/System/Volumes/Data"; // macOS' second name for the disk
const io = fs.promises;
const missing = (e) => e?.code === "ENOENT" || e?.code === "ENOTDIR";
const join = (d, n) => (d === "/" ? `/${n}` : `${d}/${n}`);
const usual = (p) => (p === DATA ? "/" : p.startsWith(`${DATA}/`) ? p.slice(DATA.length) : p);
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" }), byName = (a, b) => collator.compare(a, b) || (a < b ? -1 : 1);
// No workspace's id has a slash, so no key of a workspace's own places (fence.js) is one of these.
const keyOf = (at) => placeKey("/beside", at);
// From a path in letters() up to the top, itself first.
function* up(p) { for (let d = p; ; d = path.dirname(d)) { yield d; if (d === "/" || d === ".") return; } }

// Which folder a path leads to, by its number, and on which disk: { number, dev }, or "none".
const which = (at) => io.stat(at, { bigint: true }).then((s) => (s.isDirectory() ? { number: numberOf(s), dev: s.dev } : "none"), () => "none");
// Where the folder with this number is now, or null. macOS finds it by its number, and a program that's started in it says its path.
// Elsewhere nothing does.
async function lost(number, dev) {
  const cwd = `/.vol/${dev}/${number.split(" ")[0]}`;
  if (process.platform !== "darwin" || (await which(cwd)).number !== number) return null; // deleted, most of the time
  const at = await new Promise((done) => execFile("/bin/pwd", ["-P"], { cwd, timeout: 1500 }, (e, out) => done(e ? null : out.replace(/\n$/, ""))));
  return at && (await which(at)).number === number ? at : null;
}

export class Beside {
  constructor({ reads, long = LONG }) {
    Object.assign(this, { reads, long, seen: new Map(), told: new Map(), its: new Map(), going: null, next: null, home: null, notedAt: -Infinity, notedOf: "" });
    reads.gate.add("ws_picks", "all", () => this.answer());
  }

  async answer() {
    const { gate, homes } = this.reads, l = await this.list(), on = gate.look().on, has = new Set(homes.listed(on).map((d) => d.color));
    for (const g of l.groups) for (const at of [g.at, ...g.folders.map((f) => f.at)]) { const k = keyOf(at); this.told.delete(k); this.told.set(k, at); }
    for (const k of this.told.keys()) { if (this.told.size <= TOLD) break; this.told.delete(k); }
    const a = {
      colors: PALETTE.map((v) => ({ v, hex: MARK[v] })), color: freeColor(PALETTE.filter((v) => has.has(MARK[v])), on.length),
      groups: l.groups.map((g) => ({ ws: g.ws, beside: g.beside, place: keyOf(g.at), folders: g.folders.map(({ at, name, ws }) => ({ place: keyOf(at), name, ...(ws && { ws }) })), ...(g.more && { more: true }) })),
    };
    return { state: l.state, n: parseInt(crypto.createHash("sha256").update(JSON.stringify([l.state, a])).digest("hex").slice(0, 12), 16), ...a };
  }

  // What a key stands for beside this workspace: { at, name, parent, ws? } (ws: it's that one's own folder, which is on), and for a new
  // folder { at: the folder it goes into, name: null, parent: null }. Else { why }: "place", it was in a list and isn't there any
  // more; "reading"; and "folder" for every other key, whether somebody made it up or it's of a folder the list leaves out.
  async find(ws, place) {
    const l = await this.list(), g = l.groups.find((x) => x.ids.includes(ws));
    if (l.state === "reading" || l.late.includes(ws)) return { why: "reading" };
    if (g && keyOf(g.at) === place) return { at: g.at, name: null, parent: null };
    const f = g?.folders.find((x) => keyOf(x.at) === place);
    if (f) return { at: f.at, name: f.name, parent: g.at, ...(f.ws && { ws: f.ws }) };
    const at = this.told.get(place);
    if (!at) return { why: "folder" };
    await this.see([at]);
    return { why: this.mayUse(at, this.reads.gate.look()) === "place" ? "place" : "folder" };
  }

  // --- the rule ---

  // Looks at folders on the disk, also at some that aren't there yet. mayUse() goes by it for a few seconds.
  async see(list) {
    const { homes } = this.reads, found = [];
    await this.ready();
    const numbers = await this.numbers(list);
    for (const at of list) {
      const is = await homes.held(at, () => io.lstat(at).then((s) => (s.isDirectory() ? "folder" : "other"), (e) => (missing(e) ? "gone" : "other")));
      found.push([at, { is, real: is && (await homes.real(at)) }]);
    }
    await homes.strays.see(list, { age: 0 });
    const when = performance.now();
    for (const [at, s] of found) this.seen.set(at, { ...s, when, numbers });
    for (const [at, s] of this.seen) if (when - s.when > SEEN) this.seen.delete(at);
  }
  async ready() {
    const { homes, files } = this.reads, home = (await homes.real(homes.home)) ?? this.home;
    await files.fence.ready();
    this.home = home && usual(home);
    await this.note();
  }
  // The numbers of these folders and of all they lie in: path -> number.
  async numbers(list) {
    const has = new Map();
    for (const at of list) for (const d of up(at)) if (!has.has(d)) { const w = await this.reads.homes.held(d, () => which(d)); has.set(d, w?.number ?? null); }
    return has;
  }
  // Which folders those that are off have, noted with the switches while they're there, and where one that isn't at its place any
  // more went. its: of each that's off, number -> where it is now, or null: at its place, gone, or nobody can say.
  async note() {
    const { gate, homes } = this.reads, now = gate.look();
    if (!now.sure) return;
    const was = gate.options().was ?? {}, off = now.all.filter((d) => now.all.isOff(d.id)), found = new Map();
    this.notedAt = performance.now();
    this.notedOf = this.offs(now);
    for (const d of off) {
      const k = fold(d.id), here = new Set(), devs = new Set();
      if (!this.its.has(k)) this.its.set(k, new Map());
      const its = this.its.get(k);
      for (const n of numbersOf(was[k])) if (!its.has(n)) its.set(n, null);
      for (const p of new Set([d.root, ...d.listed])) if (p.startsWith("/")) {
        const w = await homes.held(p, () => which(p));
        if (w?.number) { here.add(w.number); devs.add(w.dev); its.set(w.number, null); }
        // The disk it was on is the one of what's left of the way there.
        else if (w) for (const up1 of up(path.dirname(p))) { const u = await homes.held(up1, () => which(up1)); if (u?.dev) devs.add(u.dev); if (u !== "none") break; }
      }
      for (const [n, at] of its) if (!here.has(n) && !(at && (await homes.held(at, () => which(at)))?.number === n)) {
        let to = null;
        for (const dev of devs) to ??= await lost(n, dev);
        its.set(n, to);
      }
      const more = [...its.keys()].filter((n) => !numbersOf(was[k]).includes(n));
      if (was[k] && more.length) found.set(k, { folders: more });
    }
    if (found.size) homes.keep(found);
  }
  offs(now) { return now.all.filter((d) => now.all.isOff(d.id)).map((d) => [d.id, d.root, ...d.listed].join("\n")).join("\n\n"); }
  // At the worker's look: soon after something was switched off, also with no phone there, and now and then.
  look() {
    if (this.noting) return;
    const now = this.reads.gate.look();
    if (performance.now() - this.notedAt < NOTED && this.offs(now) === this.notedOf) return;
    this.noting = this.note().catch(() => {}).finally(() => { this.noting = null; });
  }
  // Whether this folder may be picked as things stand now, without waiting: null, or a word. "folder": it can't be used, for whatever
  // reason; "place": nobody has anything against it, and it isn't there; "reading": that's not known, or see() wasn't asked just before.
  // at: by its real path. now: gate.look() of this moment. For a new folder "place" is the yes, and null says that it's there.
  mayUse(at, now) {
    const s = this.seen.get(at), rule = this.rule(now, s?.numbers);
    if (!rule || !s?.real || performance.now() - s.when > SEEN) return "reading";
    const why = rule(at);
    if (why) return why;
    if (letters(usual(s.real)) !== letters(usual(at))) return "folder"; // there's a link on the way
    return s.is === "folder" ? null : s.is === "gone" ? "place" : "folder";
  }
  // The rule for a path alone, by what's on and off now: a function that says null, "folder" or "reading". Null while whose the folders
  // are isn't known. numbers: as numbers() says them, of the folders that are asked for.
  rule(now, numbers = new Map()) {
    const { homes, files: { fence } } = this.reads, { all } = now, w = now.sure && this.home ? fence.kept()?.world : null;
    if (!w) return null;
    // Also as they're written, those one had before, and those noted of one without a file (homes.js view()); then its repos, their
    // worktrees, and the same folder in other worktrees of the repo around it.
    const off = all.filter((d) => all.isOff(d.id)).flatMap((d) => [...homes.ways(d, d.dir), ...fence.folders(d, true)]);
    for (const k of this.its.keys()) if (!all.isOff(k)) this.its.delete(k); // once it's switched on nothing of it counts
    const theirs = [...this.its.values()], number = new Set(theirs.flatMap((m) => [...m.keys()]));
    const dark = [...off, ...w.dark, ...w.trees.filter((t) => t.off).map((t) => t.at), ...theirs.flatMap((m) => [...m.values()].filter(Boolean))].flatMap((p) => [p, usual(p)]).map(letters);
    const its = new Set(dark), above = new Set([...dark, ...fence.shut.map(letters)].flatMap((p) => [...up(p)]));
    const library = [homes.home, this.home].map((h) => letters(join(h, "Library")));
    return (at) => {
      const p = letters(at);
      if (path.basename(at).startsWith(".") || library.includes(p) || above.has(p) || fence.keeps(at) || !indexable(at)) return "folder"; // no agent in one that .index can't have gets its instructions
      for (const d of up(p)) if (its.has(d)) return "folder";
      for (const d of up(at)) if (number.has(numbers.get(d))) return "folder";
      const stray = homes.strays.of(at, all), owner = homes.owner(at, all);
      return stray === undefined ? "reading" : stray || (owner && all.isOff(owner.id)) ? "folder" : null;
    };
  }

  // --- the list ---

  // Read after it was asked for: whoever asks while one is being read gets the next one, all of them the same. One that takes long is
  // read on, so the next one finds most of it known.
  async list() {
    const read = () => { const l = this.read().finally(() => { if (this.going === l) this.going = null; }); return (this.going = l); };
    const mine = this.going ? (this.next ??= this.going.catch(() => {}).then(() => { this.next = null; return read(); })) : read();
    let t;
    try { return await Promise.race([mine, new Promise((r) => { t = setTimeout(r, this.long, { state: "reading", groups: [], late: [] }); })]); }
    finally { clearTimeout(t); }
  }
  async read() {
    const { gate, homes, files: { fence } } = this.reads, reading = { state: "reading", groups: [], late: [] };
    await this.ready();
    const first = gate.look(), dirs = new Map(), late = [];
    if (!this.rule(first)) return reading;
    for (const d of this.inOrder(first.on)) {
      const at = await this.lies(d);
      if (at === undefined) late.push(d.id);
      if (!at || this.high(at) || fence.keeps(at) || !indexable(at)) continue;
      const g = dirs.get(letters(at));
      if (g) g.defs.push(d); else dirs.set(letters(at), { at, defs: [d], names: [], numbers: new Map() });
    }
    for (const g of dirs.values()) {
      const l = await homes.held(g.at, async () => {
        try { const l = await io.readdir(g.at, { withFileTypes: true }); return (await realOf(g.at)) === g.at ? l : "swapped"; } catch { return "shut"; }
      });
      g.names = Array.isArray(l) ? l.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort(byName) : null;
      if (l === null) late.push(...g.defs.map((d) => d.id));
      // Only as many as it takes: a folder may hold thousands.
      for (let i = 0; g.names && i < g.names.length && this.rows(g, gate.look(), i).length <= MOST; i += MOST) {
        const some = g.names.slice(i, i + MOST).map((n) => join(g.at, n));
        await homes.strays.see(some, { real: new Map(some.map((p) => [p, p])) });
        for (const [p, n] of await this.numbers(some)) g.numbers.set(p, n);
      }
    }
    // Nothing is waited for from here on: it's all of one moment.
    const now = gate.look();
    if (!this.rule(now)) return reading;
    const groups = [];
    for (const g of dirs.values()) {
      const defs = g.defs.filter((d) => now.on.includes(d)); // one whose settings changed meanwhile is another object
      if (!g.names || !defs.length) continue;
      const rows = this.rows(g, now), names = new Map(homes.listed(now.on).map((d) => [d.id, d.name]));
      groups.push({ at: g.at, ws: defs[0].id, ids: defs.map((d) => d.id), beside: defs.map((d) => names.get(d.id)), folders: rows.slice(0, MOST), more: rows.length > MOST });
    }
    return { state: groups.length ? "ready" : late.length ? "reading" : "none", groups, late };
  }
  // Those of a group that may be picked, the first `n` alone when it's given, and the own folders of workspaces that are on.
  rows(g, now, n = g.names.length) {
    const rule = this.rule(now, g.numbers), own = this.owned(now);
    if (!rule) return [];
    return g.names.slice(0, n).map((name) => { const at = join(g.at, name), ws = own.get(letters(usual(at))); return { at, name, ...(ws && { ws }) }; }).filter((f) => !rule(f.at) || (f.ws && this.shows(f.ws)));
  }
  // The own folder of one that's on may hold one of another that's off. It can't be picked anyway, and left out it would say that
  // there's something. So it's in the list when the phone has it in that workspace's Files too.
  shows(ws) { return Boolean(this.reads.files.fence.known(ws)?.places.some((p) => p.kind === "root" && !p.gone)); }
  // The workspace that's on and whose own folder this is, by its real path, or null.
  ownOf(at, now) { return this.owned(now).get(letters(usual(at))) ?? null; }
  owned(now) { const m = new Map(); for (const d of this.inOrder(now.on)) { const p = letters(usual(this.reads.homes.ways(d, d.root).at(-1))); if (!m.has(p)) m.set(p, d.id); } return m; }
  // Whether one that's on had this as its own folder when its file could last be read, and it can't be now.
  unread(at, now) {
    const { homes } = this.reads;
    return now.on.filter((d) => d.error).map((d) => homes.good.get(fold(d.id))).some((d) => d?.root.startsWith("/") && letters(usual(homes.ways(d, d.root).at(-1))) === letters(usual(at)));
  }
  // Those that can have a group, as the phone lists them.
  inOrder(on) { return this.reads.homes.listed(on).map((x) => on.find((d) => d.id === x.id)).filter((d) => d && !d.scratch && !d.error && d.root.startsWith("/")); }
  // The folder that its own is written in, by its real path. Null: there's none; undefined: the disk doesn't answer.
  async lies(d) {
    const { homes } = this.reads, ends = [".", ".."].includes(path.basename(d.root)), from = ends ? homes.ways(d, d.root).at(-1) : d.root;
    const r = await homes.held(path.dirname(from), () => realOf(path.dirname(from)).then((at) => ({ at }), () => ({ at: null })));
    return r ? r.at : undefined;
  }
  // The disk itself, where disks and the home folders of all lie, and what holds this home folder.
  high(at) { return ["/volumes", "/users"].includes(letters(at)) || [this.reads.homes.home, this.home].some((h) => letters(h) !== letters(at) && covers(at, h)); }
}
