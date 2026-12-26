// What a phone changes in a workspace's settings without signing it: name, color, group, place in the list, hidden or not,
// and whether a project shows in the sidebar. Only that one value changes, only while what the phone was shown is still
// there, and each press counts once or not at all (presses.js).
//
// Nothing of what was typed goes into the log or into what the page Phone reads.

import { readOrder, orderText, arrange, flatten, move } from "../arrange.js";
import { withHidden } from "../hiddenwsfacts.js";
import { PALETTE } from "../notif.js";
import * as P from "../projfacts.js";
import { no as stop, groupText } from "./homes.js";
import { put, swap, seen, settled, sweep, hold, lockOf } from "./put.js";
import { Presses, same, sumOf } from "./presses.js";
import { nowOf, projectsOf, projectsRead } from "./setfacts.js";
import { Spelled } from "./spelled.js";
import { sweepDir } from "./book.js";

const TRIES = 5;
const LONGEST = 200; // signs of a name

const no = (why, more) => ({ is: "no", why, ...more });
const fileOf = (d) => `${d.dir}/workspace.jsonc`;
const WHY = { invalid: "broken", edit: "unsafe" }; // projfacts.js's words
const onOff = (v) => (v ? "on" : "off");
const lineless = (s) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s) && s.isWellFormed();

export class Sets {
  // dir: ~/.herdr/phone. refuses(phone id): the worker's word for one that may not come in any more, or null. phones(): the
  // list. waits: how often to look for a lock, for a test.
  constructor({ dir, gate, homes, refuses = () => null, phones, now, log = () => {}, waits }) {
    Object.assign(this, { dir, gate, homes, refuses, log, waits, last: Promise.resolve(), orderFile: `${homes.root}/.order.json`, orderLock: `${dir}/order.lock` });
    this.presses = new Presses({ file: `${dir}/sets.jsonl`, gate, phones, now, log, ready: (x) => projectsRead(x.ws, { gate, homes }) });
    this.spelled = homes.spelled = new Spelled({ file: `${dir}/spelled.json`, log });
    this.kinds = new Map();
    for (const what of ["name", "color", "group", "project", "hidden", "place"]) this.add(what, (x, was, to) => this[what](x, was, to), (x) => (what === "place" ? this.placeSays(x) : this.says(x)));
  }
  // One more thing to set. fn(entry, was, to), after all others that came before it, answers { is: "in", now } or
  // { is: "no", why }; judge: as in presses.js.
  add(what, fn, judge) { this.kinds.set(what, fn); this.presses.judge(what, judge); return this; }

  // settings_set
  set(phone, { act, what, was, to }, ws) {
    const fn = this.kinds.get(what);
    if (!fn) return Promise.resolve(no("text")); // a newer app's
    return this.presses.once({ act, phone: phone.id, ws: ws.id, what }, [what, was, to], (x) => this.turn(() => fn(x, was, to)));
  }
  // settings_did. It burns a number it doesn't know, so whoever else has presses is asked first.
  did(phone, { act }, ws) { return this.presses.did({ act, phone: phone.id, ws: ws.id }); }

  // The list's order has no lock that Herdr's window knows. Two workers, while one takes over from the other, have this one.
  inOrder(change, more) { return put(this.orderFile, change, { lock: this.orderLock, waits: this.waits, ...more }); }
  // One after another, whatever they change: a place takes two files, and the list's order is one for all.
  turn(fn) {
    const mine = this.last.then(fn);
    this.last = mine.then(() => {}, () => {});
    return mine;
  }

  // At the worker's start, before a phone can come in.
  async start() {
    sweepDir(this.dir);
    const open = this.presses.open();
    if (!open.length) return;
    sweep(this.orderFile);
    for (const d of this.homes.all()) if (open.some((x) => x.ws === d.id)) sweep(fileOf(d));
    for (const x of open) {
      if (x.what === "place") try { await this.finish(x); } catch (e) { this.log("a place that was half done:", e?.word ?? e?.code ?? e?.name); }
      if (x.what !== "project") this.presses.settle(x);
    }
    if (!open.some((x) => x.what === "project")) return;
    for (const x of open) { await projectsRead(x.ws, this); this.presses.settle(x); }
  }

  // What became of one that was begun when the program ended: the file has what was to come, or what stood there, or
  // something else. Then nobody can tell.
  says(x) {
    const d = this.on(x.ws), v = d && this.value(x.what, d, x.by?.place), is = (field) => this.presses.is(x, field, v);
    return { is: !d || v === undefined ? "unsure" : is("to") ? "in" : is("was") ? "never" : "unsure", now: v };
  }
  // For a place, was and to are of the list's order and its group.
  placeSays(x) {
    const d = this.on(x.ws), v = d && this.value("place", d);
    if (!v) return { is: "unsure" };
    const stands = { order: sumOf(readOrder(seen(this.orderFile).text).order), group: v.group };
    return { is: this.presses.is(x, "to", stands) ? "in" : this.presses.is(x, "was", stands) ? "never" : "unsure", now: v };
  }
  // A place whose group is in its file and whose row isn't in the list, because the program was ended between the two. The
  // rest is done now, while the list is still what it was. The old group isn't kept, and where the others stand may hang on it,
  // so each one there is gets tried until the move gives the very order that was begun. (One that nobody else is in is gone,
  // and without it the others stand as with none.)
  finish(x) {
    return this.inOrder((text) => {
      const d = this.on(x.ws);
      if (!d || !x.by || sumOf(readOrder(text).order) !== x.by.order) return { no: "done" };
      const all = this.defs(), now = all.find((o) => o.id === x.ws)?.group ?? null, group = this.value("place", d)?.group;
      for (const from of new Set([null, ...all.map((o) => o.group ?? null)])) {
        const m = from !== now && this.moved(text, x.ws, x.by.beside, x.by.below, from);
        if (!m || !m.group || m.group.real !== now || !this.presses.is(x, "to", { order: sumOf(m.order), group })) continue;
        return this.orderWith(text, "order", () => m.order) ?? { no: "unsafe" };
      }
      return { no: "done" };
    }, { last: () => this.may(x) });
  }

  // --- what each needs ---

  // One that's on, as its file is now.
  on(id) { return this.gate.look().on.find((d) => d.id === id) ?? null; }
  value(what, d, place) { return nowOf(what, { ws: d, gate: this.gate, homes: this.homes, place }); }
  // Right before a write: whether this phone may still come in, and the workspace is still on.
  may(x) {
    const word = this.refuses(x.phone);
    if (word) throw stop(word === "removed" ? "removed" : "failed", "the phone may not come in any more");
    if (!this.on(x.ws)) throw stop("not_there");
  }
  // The workspace while what the phone was shown is still so, else how to refuse. Read again at each try.
  check(x, was, place) {
    const d = this.on(x.ws);
    if (!d) throw stop("not_there");
    if (d.scratch && x.what !== "name") return no("scratch");
    if (d.error) return no("broken");
    const now = this.value(x.what, d, place);
    if (now === undefined) return no("gone");
    return same(now, was) ? { d, now } : no("changed", { now });
  }

  // One value of workspace.jsonc. next(text, d) -> { text, to } or a refusal; to: as the phone will see it.
  async inFile(x, was, next, place) {
    const first = this.check(x, was, place);
    if (first.is) return first;
    const file = fileOf(first.d);
    let out = null, n = null;
    const r = await put(file, (text) => {
      const c = this.check(x, was, place);
      if (c.is) { out = c; return { no: c.why }; }
      n = next(text, c.d);
      if (n.is) { out = n; return { no: n.why }; }
      out = { is: "in", now: n.to, ...(same(n.to, c.now) ? { same: true } : {}) };
      return out.same ? text : n.text;
    }, {
      lock: lockOf(file), last: () => this.may(x), waits: this.waits,
      begin: () => { this.presses.begin(x, { was, to: n.to, by: n.by, look: n.look ?? { on: x.what } }); n.before?.(); },
    });
    return r.is === "in" ? out : out?.why === r.why ? out : r;
  }

  // --- the settings ---

  async name(x, was, to) {
    const name = typeof to === "string" ? to.trim() : null;
    if (name === "") return no("empty");
    if (name === null || !lineless(name) || [...name].length > LONGEST) return no("text");
    return this.inFile(x, was, (text) => this.details(text, { name }, name));
  }
  async color(x, was, to) {
    const color = PALETTE.includes(to) ? to : typeof to === "string" ? P.hexColor(to) : null;
    return this.inFile(x, was, (text) => (color ? { ...this.details(text, { color }, color), look: { on: "color", how: color } } : no("color")));
  }
  async group(x, was, to) {
    const typed = to === null ? "" : typeof to === "string" ? groupText(to) : null;
    if (typed === null || !lineless(typed)) return no("text");
    const r = await this.inFile(x, was, (text, d) => {
      const g = this.joined(typed, d), n = this.details(text, { group: g.real }, g.shown);
      return n.is ? n : { ...n, look: { on: "group", ...g.look }, before: () => { if (g.typed) this.spelled.note(d.id, g.typed, g.real); } };
    });
    this.spelled.names(this.gate.look().on); // what was typed for the group before ends now
    return r;
  }
  async project(x, was, to) {
    if (typeof to?.shown !== "boolean" || typeof to.place !== "string" || was?.place !== to.place) return no("gone");
    await projectsRead(x.ws, this);
    return this.inFile(x, was, (text, d) => {
      const list = projectsOf(d, { gate: this.gate, homes: this.homes })?.list ?? [], one = list.find((p) => p.place === to.place), home = this.homes.home;
      if (!one) return no("gone");
      const members = list.map((p) => p.path), hides = P.hiddenNow(text, members, home);
      if (!hides) return no("broken");
      const hide = new Set(hides.hidden); // all that are hidden now: left out, they'd show again
      if (to.shown) hide.delete(one.path); else hide.add(one.path);
      const n = P.settingsText(text, { members, hide, home });
      if (n.error) return no(WHY[n.error] ?? "unsafe");
      // One that's hidden by another way to the same folder isn't an entry of its own here.
      const after = P.hiddenNow(n.text, members, home);
      if (!after || P.isHidden(one.path, after.all, this.homes.about(d).real) === to.shown) return no("unsafe");
      return { text: n.text, to: { place: to.place, shown: to.shown }, by: { place: to.place }, look: { on: "project_shown", how: onOff(to.shown), item: one.name } };
    }, to.place);
  }
  async hidden(x, was, to) {
    if (typeof to !== "boolean") return no("text");
    let out = null;
    const r = await this.inOrder((text) => {
      const c = this.check(x, was);
      if (c.is) { out = c; return { no: c.why }; }
      out = { is: "in", now: to };
      if (c.now === to) { out.same = true; return { no: "same" }; }
      const next = this.orderWith(text, "hidden", (saved) => withHidden(saved.hidden, x.ws, to));
      if (next === null) { out = no("unsafe"); return { no: "unsafe" }; }
      return next;
    }, { begin: () => this.presses.begin(x, { was, to, look: { on: "hidden", how: onOff(to) } }), last: () => this.may(x) });
    if (out?.same) return out;
    return r.is === "in" || out?.why === r.why ? out : r;
  }
  // Beside another one, in its group: the group goes into workspace.jsonc and then the place into the list's order. Both
  // are read and written in one go, so what goes wrong with the second is seen at once and the first taken back.
  async place(x, was, to) {
    const below = to && Object.hasOwn(to, "below"), beside = below ? to.below : to?.above;
    if (typeof beside !== "string") return no("gone");
    const first = this.check(x, was);
    if (first.is) return first;
    const file = fileOf(first.d), held = await hold(lockOf(file), { waits: this.waits });
    if (typeof held === "string") return no(held);
    const mine = await hold(this.orderLock, { waits: this.waits });
    if (typeof mine === "string") { held.free(); return no(mine); }
    try {
      for (let i = 0; i < TRIES; i++) {
        const list = await settled(this.orderFile), own = seen(file), c = this.check(x, was);
        if (c.is) return c;
        if (own.text === null || (list.bytes !== null && list.text === null)) return no("unsafe");
        const m = this.moved(list.text, x.ws, beside, below);
        if (!m) return no("gone");
        if (!m.group && same(m.order, m.before)) return { is: "in", now: c.now, same: true };
        const next = this.orderWith(list.text, "order", () => m.order), g = m.group && P.detailsText(own.text, { group: m.group.real });
        if (next === null) return no("unsafe");
        if (g?.error) return no(WHY[g.error] ?? "unsafe");
        const order = sumOf(m.saved.order);
        this.presses.begin(x, { was: { order, group: c.now.group }, to: { order: sumOf(m.order), group: m.group ? m.group.shown : c.now.group }, by: m.group ? { beside, below, order } : undefined, look: { on: "place" } });
        const last = () => { this.may(x); if (!held.still() || !mine.still()) throw stop("busy", "the lock is somebody else's"); };
        if (g) {
          if (m.group.typed) this.spelled.note(x.ws, m.group.typed, m.group.real);
          const r = swap(file, own, g.text, last);
          if (r === "changed") continue;
          if (r !== "in") return no("write");
        }
        let r = "write", gone = null;
        try { r = swap(this.orderFile, list, next, last); } catch (e) { gone = e; }
        if (r !== "in" && g && !this.takeBack(file, own, g.text)) return { is: "unsure" };
        if (gone) throw gone;
        if (r === "changed") continue;
        if (r !== "in") return no("write");
        return { is: "in", now: this.value("place", this.on(x.ws)) };
      }
      return no("busy");
    } finally { mine.free(); held.free(); }
  }

  details(text, change, to) {
    const n = P.detailsText(text, change);
    return n.error ? no(WHY[n.error] ?? "unsafe") : { text: n.text, to };
  }
  // The group's file as it was, while nobody else wrote since.
  takeBack(file, was, text) {
    try { const now = seen(file); return now.text === text && swap(file, now, was.text) === "in"; } catch { return false; }
  }

  // --- groups and the list ---

  // Every workspace there is with its group as its file has it (homes.js leaves out what a phone can't show), on or off.
  defs() {
    return this.homes.all().map((d) => {
      if (d.error || d.scratch || !d.group) return d;
      try { return { ...d, group: P.detailsNow(seen(fileOf(d)).text, d.id)?.group || null }; } catch { return d; }
    });
  }
  // The groups a phone sees: as it sees them -> as the files have them, in the list's order.
  groups(on) {
    const real = new Map(this.defs().map((d) => [d.id, d.group])), names = new Map();
    for (const w of this.homes.listed(on)) if (w.group && !names.has(w.group)) names.set(w.group, real.get(w.id) ?? w.group);
    return names;
  }
  // What a typed name stands for: { real, shown, typed }. One of those a phone sees, by the Mac's own rule. Else one that only
  // workspaces have which are off: then it's written as they write it, and typed says what a phone goes on seeing. look: for the
  // page Phone, none, new, or which one it joined, as the files have it. Of a new one the name isn't told, because it was typed,
  // and of one that only those have which are off nothing is, also not when a second workspace joins it.
  joined(typed, d) {
    if (!typed) return { real: null, shown: null, look: { how: "none" } };
    const on = this.gate.look().on, seenNames = this.groups(on), own = this.homes.listed(on).find((w) => w.id === d.id)?.group ?? "";
    const shown = P.groupHint(typed, [...seenNames.keys()], own).group;
    if (seenNames.has(shown)) { const g = this.named(shown, seenNames.get(shown), on); return { ...g, ...(g.typed === undefined && { look: { how: "to", item: g.real } }) }; }
    let saved = {};
    try { saved = readOrder(seen(this.orderFile).text); } catch {}
    const names = P.groupNames(this.defs(), saved), real = P.groupHint(typed, names).group;
    return names.includes(real) ? { real, shown: typed, typed } : { real: typed, shown: typed, look: { how: "new" } };
  }
  // A group a phone sees by a name of its own: whoever joins it gets the same one.
  named(shown, real, on) { const typed = this.spelled.names(on).get(real); return { real, shown, ...(typed === undefined ? {} : { typed }) }; }

  // The list after the move, made of all there are, so those that are off keep their places. Null when the other one
  // isn't there for a phone. from: the group it's moved out of, where its file says another one by now.
  moved(text, id, beside, below, from) {
    const on = this.gate.look().on, to = on.find((d) => d.id === beside);
    if (!to || to.scratch || beside === id) return null;
    const saved = readOrder(text), tree = arrange(this.defs().map((d) => (d.id === id && from !== undefined ? { ...d, group: from } : d)), saved), r = move(tree, { kind: "ws", id }, { kind: "ws", id: beside }, below);
    if (!r) return null;
    let group = null;
    if (r.group !== undefined) group = r.group === null ? { real: null, shown: null } : this.named(this.homes.listed(on).find((w) => w.id === beside)?.group ?? r.group, r.group, on);
    return { saved, before: flatten(tree), order: r.order, group };
  }
  // .order.json with one key changed and the rest as it was, or null when it isn't what Herdr writes. Not there or empty: a
  // new one, as the window begins it.
  orderWith(text, key, make) {
    if (!text?.trim()) return orderText({ [key]: make(readOrder(null)) });
    let o;
    try { o = JSON.parse(text); } catch { return null; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const v = make(readOrder(text));
    if (key === "hidden" && !v.length) delete o.hidden; else o[key] = v;
    return `${JSON.stringify(o, null, 2)}\n`;
  }
}
