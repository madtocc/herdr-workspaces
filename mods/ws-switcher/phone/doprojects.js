// A folder that a phone adds to a workspace's projects or takes out of them: `folders` in workspace.jsonc, and its entry in
// `hiddenProjects`. Nothing else in that file changes, and no folder on the disk is touched. The phone names a place, never a
// path, and it counts only while the projects are the ones it was shown.

import { projectPaths, hiddenNow, settingsText } from "../projfacts.js";
import { put, hold, lockOf } from "./put.js";
import { projectsOf } from "./setfacts.js";
import { under } from "./homes.js";

export const DOES = ["project"];
const TRIES = 5;
const WHY = { last: "last", edit: "unsafe", invalid: "broken" }; // projfacts.js's words
const no = (why, more) => ({ is: "no", why, ...more });
class Stop extends Error { constructor(word) { super(word); this.why = word; } }

export class DoProjects {
  // waits: how often to look for the lock, for a test.
  constructor({ gate, homes, log = () => {}, waits }) { Object.assign(this, { DOES, gate, homes, log, waits }); }

  // parts: changefacts.js, `to` is "add <place>" or "remove <place>". ctx: { still(), begin(was, to, more) }. Answers
  // { is: "in", now } or { is: "no", why, now? }, now: the sum of the projects as they are then.
  async act(ws, parts, ctx) {
    const [way, place] = parts.to.split(" ");
    for (let i = 0; i < TRIES; i++) {
      this.homes.stale(); // a folder made a moment ago is written out with the others, or the sum says it's there
      const def = await this.settled(ws.id);
      if (!def) return no(ctx.still() ?? "not_there");
      const file = `${def.dir}/workspace.jsonc`;
      let out = null;
      const r = await put(file, (text) => {
        out = this.next(ws.id, text, way === "add", place, parts.was, ctx);
        return out.text ?? { no: out.why };
      }, {
        lock: lockOf(file), waits: this.waits,
        begin: () => ctx.begin(parts.was, parts.to, { by: { place }, look: { on: `project_${way}`, item: out.name } }),
        last: () => { const why = ctx.still(); if (why) throw new Stop(why); },
      }).catch((e) => { if (e instanceof Stop) return no(e.why); throw e; });
      if (r.why === "unread") continue; // its folders were changed after they were read
      if (r.is !== "in") return no(r.why, r.why === "changed" && out?.now ? { now: out.now } : {});
      const now = await this.settled(ws.id);
      return { is: "in", now: (now && projectsOf(now, this)?.sum) ?? null };
    }
    return no("busy");
  }

  // The new text of workspace.jsonc: { text, name (the project's) } or { why, now? }.
  next(id, text, add, place, was, ctx) {
    const now = this.gate.look(), def = now.on.find((d) => d.id === id), { homes } = this, { home } = homes;
    if (!def) return { why: ctx.still() ?? "not_there" };
    if (def.scratch) return { why: "scratch" };
    if (def.error) return { why: "broken" };
    if (!homes.known(now.all)) return { why: "unread" };
    const p = projectsOf(def, { gate: this.gate, homes, now });
    if (!p) return { why: "broken" };
    if (p.sum !== was) return { why: "changed", now: p.sum };
    const listed = p.list.find((x) => x.place === place), one = add ? p.add.find((x) => x.place === place) : listed;
    if (add && listed) return { why: "listed" };
    if (!one) return { why: "gone" };
    if (!add && p.list.length === 1) return { why: "last" }; // also when a switched-off workspace's folder would be left
    const why = ctx.still();
    if (why) return { why };
    const { children, own, real } = homes.about(def), at = (f) => real[f] ?? (def.root && real[def.root] && under(f, def.root) ? real[def.root] + f.slice(def.root.length) : f);
    // All its folders, also another workspace's that p.list leaves out: while Herdr finds them itself, whatever isn't handed in
    // goes from the workspace. But none that's a switched-off one's: once it stood in the file it would be this one's too, and
    // a phone would see it and read in it. One that's listed already isn't touched by this.
    const theirs = (f) => { const o = homes.owner(at(f), now.all); return Boolean(o && now.isOff(o.id)); };
    const members = projectPaths({ folders: def.listed.length ? def.listed : own ? [def.root] : [], children: def.root ? children : [], root: def.root, real }).filter((f) => !theirs(f));
    const hides = hiddenNow(text, members, home);
    if (!hides) return { why: "broken" };
    // The same folder by another way: out of the workspace it's out by each, and one that's added starts shown.
    const same = [...new Set([...def.listed, ...hides.all])].filter((f) => f !== one.path && at(f) === one.at);
    const n = settingsText(text, { members, hide: hides.hidden, add: add ? [one.path] : [], remove: add ? same : [one.path, ...same], home });
    if (n.error || !n.changed) return { why: WHY[n.error] ?? "unsafe" };
    // A file whose lines all end in CRLF goes on so.
    return { text: /\r\n/.test(text) && !/(^|[^\r])\n/.test(text) ? n.text.replace(/\r?\n/g, "\r\n") : n.text, name: one.name };
  }

  // The workspace as its file is now, once every one's folders are read. Undefined when it's off or gone.
  async settled(id) {
    await this.homes.settle(() => this.gate.look().all);
    return this.gate.look().on.find((d) => d.id === id);
  }

  // What became of one that was begun and never ended: "in", "never", "unsure", or "later" while it can't be looked at. entry: { ws, parts }.
  async judge({ ws, parts }) {
    const def = await this.settled(ws), held = def && await hold(lockOf(`${def.dir}/workspace.jsonc`), { waits: this.waits });
    if (!held || typeof held === "string") return "later";
    try {
      const p = projectsOf(def, this), [way, place] = parts.to.split(" ");
      if (!p) return "later";
      if (p.list.some((x) => x.place === place) === (way === "add")) return "in";
      return p.sum === parts.was ? "never" : "unsure";
    } finally { held.free(); }
  }
}
