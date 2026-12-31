// What's followed of workspaces' checkouts: their folders and git folders are watched, and it's said when it's time to read a
// checkout again. Here is only when, never what: whatever is read is read by checkouts.js, and by what may be seen then.
//
// A checkout is read 300 ms after the last thing that was heard of it, 600 at most after the first, and not again within 2
// seconds after a reading, or five times as long as that took when it took over half a second (a minute at most). When it can't
// be read soon the phone is told all the same that something changed: within a second (750 ms, or 900 while it's being
// read; the rest is the way there on a busy Mac), or after 4 when its last reading was slow or brought nothing new (a build writes on and on into what git ignores).
//
// macOS doesn't tell of everything: what's saved in the moment another watch of this process is opened or closed is lost, and some
// when the whole Mac is busy. So each is read once more after any watch came or went, and none is taken as known for over a minute.
//
// Only what git goes by counts of a git folder. One of our own readings changes nothing there, so it wakes nobody.

import fs from "node:fs";
import path from "node:path";
import { covers, groundAt, holds, inOf, inside, isGit } from "./fence.js";

const TIMES = { quiet: 300, most: 600, pause: 2000, slow: 500, longest: 60000, soon: 750, read: 900, late: 4000, blind: 4000, again: 60000, lost: 40000, old: 60000, echo: 1000 };
const FOLDERS = 50; // of one checkout's, looked at for whose they are

export class Watches {
  // due({ ws, trees }): it's time to read something of ws. trees: a repo whose worktrees are others now, or null. tell(ws):
  // something changed that can't be read yet. watch: fs.watch, times: for a test.
  constructor({ due, tell, watch = fs.watch, times = {}, now = () => performance.now() }) {
    Object.assign(this, { due, tell, watch, now, times: { ...TIMES, ...times }, by: new Map(), roots: new Map(), timer: null });
  }

  // --- which ---

  // From now on ws is followed, with what may be seen of it now: ground, and its repos (git.js repoOf) by the places that are
  // read. A folder that's read with another one isn't among them: what's saved in it is the other one's.
  follow(ws, ground, repos) {
    const w = this.by.get(ws) ?? { ws, spots: new Map(), trees: new Map(), asked: -Infinity }, spots = new Map();
    for (const p of ground.places) {
      const r = repos[p.key];
      if (p.gone || !r || r.why) continue;
      const s = w.spots.get(p.key) ?? { key: p.key, first: -1, last: -1, missed: -1, began: -1, ended: -1, going: null, knew: -1, brought: false, meant: true, spare: false, sum: null, told: false, open: false, folders: new Set() };
      spots.set(p.key, Object.assign(s, { at: p.at, git: r.git, common: r.common, branch: r.branch }));
    }
    Object.assign(w, { ground, spots });
    this.by.set(ws, w);
    for (const s of spots.values()) if (!w.trees.has(s.common)) w.trees.set(s.common, namesIn(s.common));
    this.set();
  }
  leave(ws) { if (this.by.delete(ws)) this.set(); }
  // Only these are followed any more.
  only(list) { for (const ws of [...this.by.keys()]) if (!list.includes(ws)) this.by.delete(ws); this.set(); }
  has(ws) { return this.by.has(ws); }
  get any() { return this.by.size > 0; }
  stop() { this.by.clear(); this.set(); }

  // A folder in one that's watched needs no watch of its own.
  set() {
    const all = new Set();
    for (const w of this.by.values()) for (const s of w.spots.values()) for (const d of [s.at, s.git, s.common]) all.add(d);
    const tops = new Set();
    let turned = false;
    for (const d of [...all].sort((a, b) => a.length - b.length)) if (![...tops].some((t) => holds(t, d))) tops.add(d);
    for (const [at, r] of this.roots) if (!tops.has(at) || (!r.w && this.now() - r.since > this.times.again)) { turned ||= Boolean(r.w); r.w?.close(); r.w = null; this.roots.delete(at); }
    for (const at of tops) {
      if (this.roots.has(at)) continue;
      const r = { at, w: null, since: this.now() }, lost = () => { r.w?.close(); r.w = null; r.since = this.now(); this.missed(); this.plan(); };
      this.roots.set(at, r);
      try {
        r.w = this.watch(at, { recursive: true }, (_event, name) => { if (this.roots.get(at) === r) this.heard(at, name); });
        r.w.on("error", lost);
        turned = true;
      } catch { r.w = null; }
    }
    if (turned) this.missed();
    this.plan();
  }
  // A watch came or went: only a reading that begins a moment from now knows what was saved meanwhile.
  missed() { const at = this.now() + this.times.quiet; for (const w of this.by.values()) for (const s of w.spots.values()) s.missed = at; }
  // Whether all of a checkout is watched. One that isn't is read again and again.
  sees(s) { return [s.at, s.git, s.common].every((d) => { for (const [at, r] of this.roots) if (holds(at, d)) return Boolean(r.w); return false; }); }

  // --- what's heard ---

  heard(root, name) {
    const full = name ? path.join(root, name) : root;
    for (const w of this.by.values()) {
      if (!name) { for (const s of w.spots.values()) if ([s.at, s.git, s.common].some((d) => holds(root, d))) this.touch(w, s, null); continue; }
      // A worktree may lie in the git folder itself (a bare repo with its worktrees in it): what's saved there is the worktree's.
      let tree = 0, git = 0;
      for (const s of w.spots.values()) { if (holds(s.at, full)) tree = Math.max(tree, s.at.length); for (const d of [s.git, s.common]) if (holds(d, full)) git = Math.max(git, d.length); }
      if ((git && tree > git) || !this.inGit(w, full)) this.inTree(w, full);
    }
    this.plan();
  }
  inTree(w, full) {
    let s = null;
    for (const x of w.spots.values()) if (holds(x.at, full) && !(s && s.at.length >= x.at.length)) s = x;
    if (!s) return;
    const names = inOf(full, s.at).split("/"), g = names.findIndex(isGit); // of a repo in this one
    if (g >= 0 && (names[g + 1] === "objects" || full.endsWith(".lock"))) return;
    if (w.ground.off.some((o) => covers(o, full))) return;
    this.touch(w, s, full);
  }
  // True: it lies in a git folder, and whoever it's about was told.
  inGit(w, full) {
    let own = null, common = null;
    for (const s of w.spots.values()) {
      if (s.git !== s.common && holds(s.git, full)) own = s;
      if (holds(s.common, full) && !(common && common.length >= s.common.length)) common = s.common;
    }
    if (!own && !common) return false;
    const [a = "", b = "", ...c] = inOf(full, own ? own.git : common).split("/"), its = [...w.spots.values()].filter((s) => s.common === (own?.common ?? common));
    const all = () => its.forEach((s) => this.touch(w, s, null));
    if (full.endsWith(".lock") || ["", "objects", "hooks", "lfs"].includes(a) || a.startsWith("fsmonitor--daemon")) return true;
    if (a === "FETCH_HEAD") all();
    else if (own) { if (a !== "logs" || b === "HEAD") this.touch(w, own, null); }
    else if (a === "worktrees") this.trees(w, common, c.length === 1 && c[0] === "gitdir");
    else if (a === "refs") {
      const name = c.join("/");
      if (b === "remotes" ? c[0] === "origin" : b === "heads" && ["main", "master"].includes(name)) all();
      else if (b === "heads") for (const s of its) if (s.branch === name) this.touch(w, s, null);
    } else if (["packed-refs", "config", "config.worktree", "info", "shallow", "reftable"].includes(a)) all();
    else if (a !== "logs" || b === "HEAD") for (const s of its) if (s.git === s.common) this.touch(w, s, null);
    return true;
  }
  // A worktree was made or taken away. One that may not be seen writes in there too, and that's nobody's to know: only
  // whether there are others than before is looked at, and then the worker reads the places again.
  trees(w, common, moved = false) {
    const names = namesIn(common), had = w.trees.get(common);
    w.trees.set(common, names);
    if (moved || had !== names) this.due({ ws: w.ws, trees: common });
  }

  // Something was done to the checkouts with these git folders, whether it's heard or not. The others of their repos are compared with what it may have moved.
  past(ws, gits) {
    const w = this.by.get(ws), all = [...(w?.spots.values() ?? [])], commons = all.filter((s) => gits.includes(s.git)).map((s) => s.common);
    for (const s of all) if (commons.includes(s.common)) this.touch(w, s, null);
    this.plan();
  }

  // at: what changed in it, null for something of git's.
  touch(w, s, at) {
    const now = this.now();
    if (s.last <= s.began) Object.assign(s, { first: now, told: false, open: false, folders: new Set() });
    s.last = now;
    if (at === null || !w.ground.dark.length) s.open = true;
    else if (!s.open && s.folders.size < FOLDERS && !s.folders.has(path.dirname(at))) { s.folders.add(path.dirname(at)); this.look(w, s, path.dirname(at), now); }
  }
  // While something is switched off, whether a phone may know that something happens there: a folder's own .git may say that
  // it's one of those. Until it's looked at nobody is told, and it's read all the same.
  async look(w, s, dir, now) {
    let d = dir;
    while (d.length > s.at.length && !fs.existsSync(d)) d = path.dirname(d);
    const g = await groundAt(w.ground, d).catch(() => null);
    if (g && inside(g, d) && s.first <= now) { s.open = true; this.plan(); }
  }

  // --- when ---

  // Something was heard of it that no reading knows yet.
  unread(s) { return s.last > s.began; }
  // Nothing was heard of it, and that says nothing: a watch came or went since it was read, or that's long ago.
  doubt(s) { return s.missed > s.began || this.now() - s.ended >= this.times.old; }
  // It's being read. What's heard meanwhile counts once that's over.
  goes(s) { return s.going !== null && this.now() - s.going < this.times.lost; }
  took(s) { return s.ended - s.began; }
  // When it may be read again.
  // A quick one that nothing was heard before is no reason to wait: the pause is for what writes on and on.
  free(s) { if (s.spare && this.sees(s)) return s.ended; const { pause, slow, longest } = this.times; return s.ended < 0 ? -Infinity : s.ended + (this.took(s) > slow ? Math.min(longest, Math.max(pause, 5 * this.took(s))) : pause); }
  next(s) {
    if (this.goes(s)) return Infinity;
    if (this.unread(s)) return Math.max(Math.min(s.last + this.times.quiet, s.first + this.times.most), this.free(s));
    if (!this.sees(s)) return Math.max(s.ended + this.times.blind, this.free(s));
    return Math.max(s.missed > s.began ? s.missed : s.ended + this.times.old, this.free(s));
  }
  early(s) { return this.unread(s) && s.open && !s.told ? s.first + (this.took(s) > this.times.slow || !s.meant ? this.times.late : this.goes(s) ? this.times.read : this.times.soon) : Infinity; }
  plan() {
    clearTimeout(this.timer);
    let at = Infinity;
    for (const w of this.by.values()) { const from = w.asked + this.times.blind; for (const s of w.spots.values()) at = Math.min(at, Math.max(from, this.next(s))); }
    for (const w of this.by.values()) for (const s of w.spots.values()) at = Math.min(at, this.early(s));
    if (at < Infinity) this.timer = setTimeout(() => this.tick(), Math.max(1, at - this.now() + 1));
  }
  tick() {
    const now = this.now();
    for (const w of this.by.values()) {
      const all = [...w.spots.values()], late = all.filter((s) => this.early(s) <= now);
      for (const s of late) s.told = true;
      if (late.length) this.tell(w.ws);
      const ready = w.asked + this.times.blind <= now ? all.filter((s) => this.next(s) <= now) : [];
      if (!ready.length) continue;
      w.asked = now;
      this.due({ ws: w.ws, trees: ready.find((s) => !fs.existsSync(s.at))?.common ?? null }); // its folder went
    }
    this.plan();
  }

  // Somebody asks for ws now. The places that needn't be read, because nothing was heard of them since, or mayn't yet, or are
  // being read already: what was heard since that began is read once it may be, or whoever asks in a build would have git run
  // without a pause. The others are read from now on. reads: the places whoever asks reads at all; the rest stays as it was.
  ask(ws, reads) {
    const w = this.by.get(ws), keep = new Set(), now = this.now();
    if (!w) return keep;
    w.asked = -Infinity;
    for (const s of w.spots.values()) {
      if (!reads.has(s.key) || this.goes(s) || (s.ended >= 0 && (this.free(s) > now || (this.sees(s) && !this.unread(s) && !this.doubt(s))))) keep.add(s.key);
      else Object.assign(s, { going: now, knew: s.last });
    }
    this.plan();
    return keep;
  }
  // Of these a phone may know that something changed that isn't in what's known, and it's been so for a while: Map place -> ms.
  held(ws) {
    const now = this.now(), out = new Map();
    for (const s of this.by.get(ws)?.spots.values() ?? []) if (this.unread(s) && s.open && (s.told || this.early(s) <= now)) out.set(s.key, now - s.first);
    return out;
  }
  // A place was read: when that began and ended, and a word for what came of it.
  saw(ws, key, { began, ended, sum }) {
    const s = this.by.get(ws)?.spots.get(key);
    if (!s || began <= s.began) return;
    // macOS tells of a save up to half a second late: what was heard just after a reading that brought something new began was in it.
    const heard = s.going !== null ? s.knew : s.last, echo = s.brought && heard <= s.began + this.times.echo;
    if (s.going !== null && began >= s.going) s.going = null;
    const news = s.sum !== null && s.sum !== sum;
    // A reading that nothing else was heard before says nothing of the last save: whether that was one of a build stays as it was.
    Object.assign(s, { began, ended, meant: s.sum === null || news || echo || (s.last <= s.began && s.meant), brought: news, spare: s.last <= s.began && ended - began <= this.times.slow, sum });
    if (this.unread(s) && s.first <= began) Object.assign(s, { first: s.last, told: false });
    this.plan();
    // Whoever asked for it knows. The others that follow don't, and nothing is left that would be heard again.
    if (news) this.due({ ws, trees: null });
  }
}

const namesIn = (common) => { try { return fs.readdirSync(`${common}/worktrees`).sort().join("/"); } catch { return ""; } };
