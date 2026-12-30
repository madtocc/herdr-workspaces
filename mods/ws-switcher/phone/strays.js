// Which folders lie in a worktree of a switched-off workspace's repo, or in the copy of its folder in another worktree of the
// repo around it, for all that isn't opened: where a session stands, where a conversation ran, what a workspace's projects are.
// It's the rule of Files (closes() in fence.js) and nothing beside it. Files looks on its way to a thing. Here each folder is
// looked at once and again after a while (see()), and then of() says it without waiting, by what's off at that moment.
//
// One that wasn't looked at isn't known, and whoever asks waits for see(). While a repo hasn't said its worktrees, or a disk
// doesn't answer, a folder in it counts as an off one's, if any is off. One that's gone has no .git any more: it's what the
// repos of the workspaces still list. What git forgot too is judged by the folders alone (homes.js).

import fs from "node:fs";
import path from "node:path";
import { covers, holds, deep, letters } from "./homes.js";
import { leadsTo, linkOf, closes, read } from "./fence.js";

const AGAIN = 10000;  // ms after which a folder is looked at again, as the lists of worktrees in fence.js
const SLOW = 2000;    // ms one repo may take
const PAUSE = 100;    // ms before one that was late is looked at again
const MOST = 50000;   // folders that are remembered
const io = fs.promises;
const missing = (e) => e?.code === "ENOENT" || e?.code === "ENOTDIR";
const join = (d, n) => (d === "/" ? `/${n}` : `${d}/${n}`);
const nfc = (p) => p.normalize("NFC");
const UNSAID = { unsaid: true };
// Which .git file it is and when it was written. "": it's a folder.
const signOf = (s) => (s.isFile() ? `${s.ino} ${s.size} ${s.mtimeMs}` : "");
const sameDefs = (m, defs) => !defs.unsure && !m.defs.unsure && m.defs.length === defs.length && defs.every((d, i) => d === m.defs[i] && defs.isOff(d.id) === m.dark[i]);

export class Strays {
  // homes: homes.js, fence: fence.js. onOther(): something is known now that wasn't, or is another.
  constructor({ homes, fence, now = Date.now, onOther = () => {} }) {
    Object.assign(this, { homes, fence, now, onOther, at: new Map(), links: new Map(), n: 0, due: new Map(), lists: { at: -Infinity, version: null, text: null, job: null }, memo: null });
  }
  has(p) { return !p?.startsWith("/") || this.at.has(p); }
  // Whether it's known whose it is, whatever is off.
  sure(p) { const e = this.at.get(p); return !p?.startsWith("/") || (Boolean(e?.links) && !e.links.some((l) => l.late)); }

  // Looks at those that aren't known or were looked at longer ago than age. real: where they are, for whoever knows it already.
  // lists: false for homes.js itself, which the lists of worktrees wait for. files: also those with a .git file on the way that isn't
  // the one that was read: for the few folders sessions stand in, at each look.
  async see(list, { age = AGAIN, real = null, lists = true, files = false } = {}) {
    const all = [...new Set(list)].filter((p) => p?.startsWith("/")), others = files ? await this.others(all) : null;
    const old = all.filter((p) => !(Math.abs(this.now() - (this.at.get(p)?.read ?? -Infinity)) < age) || this.at.get(p).links?.some((l) => others?.has(l)));
    const pass = new Map(), slow = new Map(); // slow: folder -> its repos that are late
    let other = false;
    for (const p of old) {
      const had = this.at.get(p), r = (real?.has(p) ? real.get(p) : await this.homes.real(p)) ?? null, way = r === null ? null : await this.way(r, pass);
      const e = way ? { real: r, ...way } : { real: had?.real ?? p, links: had?.links ?? null, gone: had?.gone ?? false }; // what was known stays
      if (had && (had.real !== e.real || had.gone !== e.gone || had.links?.length !== e.links?.length || had.links?.some((l, i) => l !== e.links[i]))) other = true;
      this.at.delete(p);
      this.at.set(p, { ...e, read: this.now() });
      const late = [...new Set((e.links ?? []).filter((l) => l.late && l.common).map((l) => l.common))].sort();
      if (late.length) slow.set(p, late);
    }
    for (const p of this.at.keys()) { if (this.at.size <= MOST) break; this.at.delete(p); }
    if (old.length) this.memo = null;
    // Whose a worktree's repo is may be known only by a folder of an off one's that names it, and that the lists of repos know.
    if (lists && all.some((p) => this.at.get(p)?.gone || this.at.get(p)?.links?.some((l) => l.linked))) other = (await this.listed()) || other;
    if (slow.size) this.again(slow, lists);
    if (other) { this.n++; this.onOther(); }
  }
  // Those that were late, once their repos have said it: one look on its way for each, however many ask meanwhile. Never at once: while a disk doesn't
  // answer (homes.js stuck) nothing is asked of it, and promises alone would go round for good and let neither a timer nor the disk have its turn.
  // Each waits for its own repos alone: one that never says it holds up no other folder.
  again(slow, lists) {
    const waits = new Map();
    for (const [p, late] of slow) {
      const key = late.join("\0");
      if (!this.due.has(p)) waits.set(key, { late, mine: [...waits.get(key)?.mine ?? [], p] });
      this.due.set(p, lists || this.due.get(p) === true);
    }
    for (const { late, mine } of waits.values()) read(late).then(() => new Promise((r) => { setTimeout(r, PAUSE).unref(); })).then(() => {
      const any = mine.some((p) => this.due.get(p));
      for (const p of mine) this.due.delete(p);
      return this.see(mine, { age: 0, lists: any });
    }).catch(() => {});
  }
  // Of the .git files on the way to these: those that are written anew since. A .git folder changes with all that git does, so it isn't asked.
  async others(all) {
    const links = new Set(all.flatMap((p) => this.at.get(p)?.links ?? [])), out = new Set();
    await Promise.all([...links].map(async (l) => { const sign = this.links.get(l.at)?.sign; if (sign && (await this.homes.held(l.at, () => io.lstat(join(l.at, ".git")).then(signOf, () => "gone"))) !== sign) out.add(l); }));
    return out;
  }
  // The .git files from a real path up to the top, as fence.js has them, or null when a disk doesn't answer.
  async way(at, pass) {
    const links = [];
    for (let d = at; ; d = path.dirname(d)) {
      if (!pass.has(d)) pass.set(d, await this.linkAt(d));
      const l = pass.get(d);
      if (l === undefined) return null;
      if (l) links.push(l);
      if (d === "/") break;
    }
    const there = await this.homes.held(at, () => io.lstat(at).then(() => ({ gone: false }), (e) => ({ gone: missing(e) })));
    return there && { links, gone: there.gone };
  }
  // Of one folder: null when it has none, undefined when the disk doesn't answer. The same object while it says the same.
  async linkAt(d) {
    const said = await this.homes.held(d, async () => {
      let sign = "gone";
      try { sign = signOf(await io.lstat(join(d, ".git"))); } catch (e) { if (missing(e) || e.code === "EACCES" || e.code === "EPERM") return { lead: null }; }
      return { sign, lead: await leadsTo(d).catch(() => UNSAID) };
    });
    if (!said) return undefined;
    if (!said.lead || said.lead.shut) { this.links.delete(d); return null; } // where nobody is let in there's nothing to tell
    let t;
    const link = await Promise.race([linkOf(d, said.lead), new Promise((r) => { t = setTimeout(async () => r({ ...(await linkOf(d, UNSAID)), common: null, late: true }), SLOW); })]);
    clearTimeout(t);
    const plain = (l) => ({ ...l, trees: l.trees && [...l.trees].sort(), near: (l.near ?? []).map(plain).map((x) => JSON.stringify(x)).sort() }), text = JSON.stringify(plain(link)), had = this.links.get(d);
    if (had?.text === text) { had.sign = said.sign; return had.link; }
    this.links.set(d, { text, link, sign: said.sign });
    return link;
  }
  // The worktrees the workspaces' repos list, also those that are gone. Answers whether they're others now.
  async listed() {
    const l = this.lists;
    if (l.text !== null && l.version === this.homes.version && Math.abs(this.now() - l.at) < AGAIN) return false;
    await (l.job ??= this.fence.ready().catch(() => {}).finally(() => { l.job = null; }));
    const w = this.fence.kept()?.world, text = w ? JSON.stringify(w.trees.map((t) => [t.at, t.gone, t.common]).sort()) : l.text, other = text !== l.text;
    Object.assign(l, { at: this.now(), version: this.homes.version, text });
    return other;
  }

  // The workspace that's off and whose worktree this path is in, or null. undefined: that isn't known (yet). defs: as gate.look()
  // has them. A path below one that was looked at goes by that one.
  of(at, defs) {
    const m = this.world(defs);
    if (!m) return undefined;
    if (!m.is.has(at)) m.is.set(at, this.find(at, m));
    return m.is.get(at);
  }
  // What's said by the same workspaces, switches and folders is kept. Each look has a list of its own, mostly of the same workspaces. fits: the
  // fence's world was made with these very ones on and off. A list from before a switch has it from after, so no other look goes by that.
  world(defs) {
    const { homes, fence, n } = this, m = this.memo;
    if (m && m.n === n && m.version === homes.version && m.sizes === `${homes.folders.size} ${fence.repos.size}` && m.turns === fence.turns && (m.defs === defs || (m.fits && sameDefs(m, defs)))) return m;
    const dark = defs.map((d) => defs.isOff(d.id)), now = () => sameDefs({ defs, dark }, fence.look().all), before = now(), w = fence.kept()?.world;
    if (!w) return null;
    const fits = before && now(), off = defs.filter((d) => defs.isOff(d.id)), any = off.find((d) => !d.gone && !d.error) ?? off[0] ?? null;
    return (this.memo = { defs, dark, fits, n, version: homes.version, sizes: `${homes.folders.size} ${fence.repos.size}`, turns: fence.turns, w, any, is: new Map(), shut: new Map(), on: new Set([...w.lit, ...w.trees.filter((t) => !t.off && !t.gone).map((t) => t.at)].map(nfc)), theirs: new Map(w.trees.filter((t) => t.off).map((t) => [letters(t.at), t.d])) });
  }
  find(at, m) {
    const { w } = m;
    if (!w.dark.length || !at?.startsWith("/")) return null;
    let e, p = at;
    while (!(e = this.at.get(p))) { if (p === "/") return undefined; p = path.dirname(p); }
    if (!e.links) return m.any;
    const real = p === at ? e.real : path.join(e.real, at.slice(p.length));
    let most = -1, whose = null;
    for (const l of e.links) {
      if (!m.shut.has(l)) m.shut.set(l, closes(w, l));
      for (const o of m.shut.get(l)) if (deep(o) > most && covers(o, real)) { most = deep(o); whose = this.whose(l, m); }
    }
    if (e.gone) {
      if (this.lists.text === null) return m.any;
      for (let d = real; deep(d) > Math.max(most, 0); d = path.dirname(d)) if (m.theirs.has(letters(d))) { most = deep(d); whose = m.theirs.get(letters(d)); }
    }
    if (most < 0) return null;
    for (let d = real; deep(d) > most; d = path.dirname(d)) if (m.on.has(nfc(d))) return null; // a folder or worktree of one that's on lies closer
    return m.defs.find((d) => d.id === whose?.id && m.defs.isOff(d.id)) ?? m.any;
  }
  // Which of those that are off a .git file leads to.
  whose(l, { w }) {
    for (const p of [l.common, l.main, ...(l.trees ?? [])]) { const c = p && w.strong(p); if (c?.off) return c.d; }
    return w.claims.find((c) => c.off && (l.trees ?? []).some((t) => holds(t, c.at)))?.d ?? null;
  }
}
