// A workspace's run buttons on a phone: the ones of the tab bar, by the bar's own rules (../buttonfacts.js), also with no window open.
//
//   buttons { ws, follow? }                                          { n, buttons, places, broken?, skipped?, more? }, or { off: "scratch" }
//   button { ws, button, place?, session?, made?, show?, follow? }   { state: "here", … }, "gone", or "broken" with the line
//
// Both read commands.json and .run-commands.json anew each time. Looking changes nothing on this Mac: a failed run stays red there until it's
// seen there. A label holds a path, so no answer hands labels on. A fixed folder of a workspace that's switched off takes its button along:
// it's neither listed nor counted. What looks like a key has dots until `show`; what a row's `sum` and the page's `seen` stand for is
// what buttonrun.js compares right before it starts anything.

import fs from "node:fs";
import crypto from "node:crypto";
import { RUN_LABEL, RUN_AT, STARTING_MS, commandsFile, allowedFile, runKey, runSpaceOf, parseCommands, badSubfolder, resolveFolder, isRunning, exitFacts, failedExit, allowCheck } from "../buttonfacts.js";
import { unseenIn } from "../assistfacts.js";
import { base, cut, dotted } from "./chatwords.js";
import { mask } from "./secret.js";
import { seams } from "./seams.js";
import { cleaned } from "./runout.js";
import { no as stop, short } from "./homes.js";
import { Wire } from "./wire.js";

const MOST = 200;          // buttons in a list
const LONG = 100 * 1024;   // bytes of a command; a longer one is allowed on the Mac
const LINES = 40, WIDE = 300;
const EVERY = 1000;        // ms between two looks for whoever follows
const sha = (v) => crypto.createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v), "utf8").digest("hex");
const real = (f) => { try { return fs.realpathSync(f); } catch { return null; } };
const isDir = (f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { if (e?.code === "ENOENT") return null; throw e; } };
// A terminal as engine.js keeps it, as the rules of the bar take one.
export const asBar = (t) => ({ address: t.id, state: t.live ? "live" : "", pid: t.pid, foreground: t.front ? { pid: t.front } : null, labels: t.labels, created_ms: t.made });
export const runs = (t) => isRunning(asBar(t));
// Whether the button's own command runs: once its exit file has a code, what's in front is something the person started there.
export const going = (t, exit) => runs(t) && !exitFacts(exit).ended;

export class Buttons {
  // starts: starts.js, for the folders. home: whose ~/.herdr. stops: which terminals a phone is stopping, "<id> <made>".
  constructor({ reads, starts, home, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, starts, home, now, log, gate: reads.gate, stops: new Set(), said: new Map(), n: 0, shown: new Set(), given: new Map(), was: new Map(), clock: null });
    const follows = { what: "buttons", key: (a) => a.ws };
    this.gate.add("buttons", "one", async (_p, a, _l, [d]) => { if (a.follow === true) this.watch(d.id); return this.list(d); }, null, false, follows);
    this.gate.add("button", "one", async (phone, a, _l, [d]) => { if (a.follow === true) this.watch(d.id); return d.id === "scratch" ? { off: "scratch" } : this.page(d, a, { show: a.show === true, phone }); }, null, false, follows);
  }

  // --- what's on the disk ---

  commands(ws) {
    try { return parseCommands(text(commandsFile(this.home, ws))); } catch (e) { return { buttons: [], error: e?.code ?? "unread", line: null, skipped: 0 }; }
  }
  // { data }, or { broken } when it's there and isn't JSON.
  allowed() {
    try { const t = text(allowedFile(this.home)); return { data: t === null ? null : JSON.parse(t) }; } catch { return { data: null, broken: true }; }
  }
  exitFile(id) { return `${this.home}/.herdr/cache/run-buttons/${id}.exit`; }
  // How a terminal's run ended, and when that was written. An older terminal of the same address may have left one: that isn't its.
  exit(t) {
    try { const f = this.exitFile(t.id), at = fs.statSync(f).mtimeMs; return at < (t.made ?? 0) - 1000 ? { text: null, at: null } : { text: fs.readFileSync(f, "utf8"), at: Math.round(at) }; } catch { return { text: null, at: null }; }
  }

  over(t) { return exitFacts(this.exit(t).text).ended; }

  // --- where one runs ---

  async settled() {
    if (this.gate.look().all.unsure) await this.gate.settle();
    const { all } = this.gate.look();
    if (all.unsure) throw stop("busy", "folders are still being read");
    return all;
  }
  // Whether a folder is a switched-off workspace's.
  off(at, all) {
    const { homes } = this.reads, own = homes.own(at, all), o = homes.owner(at, all);
    return Boolean((own && all.some((d) => d.id === own) && all.isOff(own)) || (o && all.isOff(o.id)));
  }
  // As a phone may name it: from the workspace's folder on, else the last name alone.
  named(at, def, all) { const inside = this.reads.homes.shown(at, def, all); return { name: inside ?? (short(base(at), 80) || "/"), inside: inside !== null }; }
  // Of a fixed one: { dir, at (its real folder, or null), off }.
  fixed(def, b, all) {
    const { dir } = resolveFolder(b, { root: def.root ?? null, home: this.home });
    if (!dir) return { dir: null, at: null, off: false };
    const at = real(dir);
    return { dir, at: at && isDir(at) ? at : null, off: this.off(dir, all) || Boolean(at && this.off(at, all)) };
  }
  // Of one that runs in a place that's picked: the same, with the place's own real folder. A subfolder that leads out of the place is none.
  picked(b, place, all) {
    const top = real(place.at);
    if (!top || badSubfolder(b.subfolder)) return { dir: `${place.at}/${b.subfolder ?? ""}`, at: null, off: false, top };
    const { dir } = resolveFolder(b, { spaceFolder: place.at, home: this.home }), at = real(dir), ok = at && isDir(at) && (at === top || at.startsWith(top === "/" ? "/" : `${top}/`));
    return { dir, at: ok && !this.off(at, all) ? at : null, off: false, top };
  }

  // --- the runs ---

  // A button's terminals, newest first, each { t, run }. list: engine.js keep()'s, asked just now, or what the worker knows.
  runsOf(def, b, places, list = null) {
    const { engine, homes, sessions } = this.reads, all = this.gate.look().all, key = runKey(def.id, b.id), now = this.now();
    let spaces = null;
    const spaceAt = (id) => (spaces ??= sessions.spacesOf(def)).find((s) => s.id === id)?.at ?? null;
    return [...(list ?? engine.terminals.values())].filter((t) => t.live && t.id && !t.id.includes("/") && t.labels[RUN_LABEL] === key).filter((t) => {
      // Its label says whose it is, and the fence has the last word. One that was made this moment isn't placed yet.
      const s = this.gate.sessionAt(t.id, t.made);
      return s ? s.ws === def.id : now - (t.made ?? 0) < STARTING_MS;
    }).sort((a, b) => (b.made ?? 0) - (a.made ?? 0)).map((t) => {
      const at = b.folderMode === "fixed" ? null : t.labels[RUN_AT] ?? spaceAt(runSpaceOf(t)), r = at && (real(at) ?? at);
      const p = r ? places.find((x) => !x.gone && (x.at === r || real(x.at) === r)) : null, where = !p && at ? homes.shown(at, def, all)?.split("/").pop() : null;
      return { t, run: { session: t.id, made: t.made, place: p?.key ?? null, ...(where && { where }), ...this.state(t) } };
    });
  }
  state(t) {
    const x = this.exit(t), f = exitFacts(x.text), now = this.now();
    if (going(t, x.text)) return { state: this.stops.has(`${t.id} ${t.made}`) ? "stops" : "runs", since: x.at ?? t.made };
    if (f.ended) return { state: failedExit(x.text) ? "failed" : "ended", since: x.at, code: f.code };
    const from = Math.max(t.made ?? 0, x.at ?? 0);
    return { state: now - from < STARTING_MS ? "starts" : "ended", since: from };
  }

  // --- the answers ---

  numbered(key, r) {
    const text = JSON.stringify(r), had = this.said.get(key), n = had?.text === text ? had.n : ++this.n;
    this.said.set(key, { text, n });
    return n;
  }
  // What a row's sum stands for.
  sumOf(ws, b) { return sha(["row", ws, b.id, b.name, b.command, b.folderMode, b.folder ?? b.subfolder ?? ""]); }
  nameOf(b) { return short(dotted(b.name, mask(b.name)), 120); }
  row(def, b, allowed, folder) {
    const marks = mask(b.command);
    return { button: b.id, name: this.nameOf(b), command: cut200(dotted(b.command, marks)), mode: b.folderMode, ...(folder && { folder }), allowed: allowCheck(allowed, def.id, b).ok, sum: marks.length ? null : this.sumOf(def.id, b) };
  }
  async list(def) {
    if (def.id === "scratch") return { off: "scratch" };
    const { places, reading } = await this.starts.folders(def), all = await this.settled(), c = this.commands(def.id), a = this.allowed().data, buttons = [];
    let more = false;
    for (const b of c.buttons) {
      const fixed = b.folderMode === "fixed" ? this.fixed(def, b, all) : null;
      if (fixed?.off) continue;
      if (buttons.length === MOST) { more = true; break; }
      const folder = fixed ? fixed.dir && this.named(fixed.at ?? fixed.dir, def, all) : b.subfolder ? { name: short(b.subfolder, 300), inside: true } : null;
      const seen = new Set(), its = this.runsOf(def, b, places).map((r) => r.run).filter((r) => { const k = r.place ?? `- ${r.where ?? ""}`; return !seen.has(k) && seen.add(k); });
      buttons.push({ ...this.row(def, b, a, folder), runs: its });
    }
    const r = { buttons, places: this.starts.shape(places, reading), ...(c.error && { broken: c.line ? { line: c.line } : {} }), ...(c.skipped && { skipped: c.skipped }), ...(more && { more: true }) };
    return { n: this.numbered(def.id, r), ...r };
  }

  // One as it is now, for the page and for a start: { state, b, where, place, allow, dots, odd, long, seen, sum, places, all }. `seen` and `sum`
  // are the ones that count, whatever has dots on the page.
  async whole(def, id, placeKey) {
    const { places } = await this.starts.folders(def), all = await this.settled(), c = this.commands(def.id);
    if (c.error) return { state: "broken", line: c.line };
    const b = c.buttons.find((x) => x.id === id), fixed = b?.folderMode === "fixed", at = fixed ? this.fixed(def, b, all) : null;
    if (!b || at?.off) return { state: "gone" };
    const place = fixed ? null : places.find((p) => p.key === placeKey) ?? null, where = at ?? (place && this.picked(b, place, all)), a = this.allowed(), { ok, old = null } = allowCheck(a.data, def.id, b);
    const long = Buffer.byteLength(b.command) > LONG, odd = unseenIn(b.command), is = [def.id, b.id, b.name, b.command, b.folderMode, place?.key ?? null, where?.at ?? null], seen = where?.at && !long ? sha(["page", ...is, old, odd]) : null;
    // Allowed on the Mac meanwhile, the page's `was` is gone, and all else is as it was.
    const bare = sha(is);
    if (seen) { this.given.delete(seen); this.given.set(seen, bare); if (this.given.size > 500) this.given.delete(this.given.keys().next().value); }
    return { state: "here", def, b, places, all, place, where, ok, old, broken: a.broken === true, long, odd, seen, bare, sum: this.sumOf(def.id, b) };
  }
  // Whether what was shown, a row or a page, is what's there now.
  same(w, seen) { return seen === w.sum || (w.seen !== null && (seen === w.seen || (w.ok && this.given.get(seen) === w.bare))); }

  // As a phone gets it. phone: whose Show is written down, once for as long as its page is open.
  async page(def, { button, place, session, made }, { show = false, phone = null, lines = true } = {}) {
    if (typeof button !== "string") return { state: "gone" };
    let w = await this.whole(def, button, place);
    // Asked for by its terminal alone: the page is of the place that runs in.
    if (w.state === "here" && !w.place && session !== undefined && w.b.folderMode !== "fixed") {
      const at = this.runsOf(def, w.b, w.places).find((r) => r.run.session === session && r.run.made === made)?.run.place;
      if (at) w = await this.whole(def, button, at);
    }
    if (w.state !== "here") return { state: w.state, ...(w.line && { line: w.line }) };
    const { b, where } = w, marks = w.long ? [] : mask(b.command), olds = w.old ? mask(w.old) : [], keys = marks.length + olds.length, dots = show ? 0 : keys;
    const its = phone && JSON.stringify([phone.id, def.id, b.id]);
    if (its && !show) this.shown.delete(its);
    if (its && show && keys && !this.shown.has(its)) { this.shown.add(its); this.gate.looked?.note({ phone, what: "show", ws: def.id, on: this.nameOf(b), of: "text" }); }
    const had = this.runsOf(def, b, w.places), one = session !== undefined ? had.find((r) => r.run.session === session && r.run.made === made) : had.find((r) => b.folderMode === "fixed" || (w.place && r.run.place === w.place.key));
    return {
      state: "here", button: b.id, name: this.nameOf(b), command: w.long ? null : show ? b.command : dotted(b.command, marks), ...(w.long && { long: true }), mode: b.folderMode,
      ...(where && { folder: this.named(where.at ?? where.dir, def, w.all) }), allowed: w.ok, ...(w.place ? { place: w.place.key } : b.folderMode === "fixed" ? { place: null } : {}), ...(where && { there: where.at !== null }),
      hidden: dots, odd: w.odd, sign: !w.ok, ...(w.old && { was: show ? w.old : dotted(w.old, olds) }), seen: dots ? null : w.seen,
      ...(one && { run: one.run, ...(lines && (one.run.state === "failed" || one.run.state === "ended") ? await this.lines(one.t) : {}) }),
    };
  }
  // The last lines on a run's screen. Asked for no more than the screen: more would scroll it on the Mac.
  async lines(t) {
    let w = null, raw = "";
    try { w = await this.dial(); raw = await w.read(t.id); } catch { return {}; } finally { w?.close(); }
    return screen(raw);
  }
  async dial() { return new Wire(this.reads.engine.socket() ?? "").connect(); }

  // --- for whoever follows ---

  // A second apart, for as long as somebody listens: what these answers are made of that no engine tells of.
  // What's there now is marked before it's answered, so a change right behind the answer is one.
  watch(ws) {
    if (!this.was.has(ws)) this.was.set(ws, this.mark(ws));
    if (this.clock) return;
    this.clock = setInterval(() => {
      const on = this.gate.look().on.map((d) => d.id).filter((ws) => [...this.gate.watching].some((l) => this.gate.hears(l, "buttons", ws)));
      if (!on.length && ![...this.gate.watching].some((l) => l.words.has("buttons"))) return this.stop();
      for (const ws of this.was.keys()) if (!on.includes(ws)) this.was.delete(ws);
      for (const ws of on) { const is = this.mark(ws), was = this.was.get(ws); this.was.set(ws, is); if (was !== undefined && was !== is) this.gate.nudge("buttons", ws); }
    }, EVERY);
    this.clock.unref?.();
  }
  // Only of the buttons that list() shows, and of what's allowed only theirs: else the time of a nudge would tell of a workspace that's off.
  mark(ws) {
    const { all, on } = this.gate.look(), def = on.find((d) => d.id === ws);
    if (!def || all.unsure) return this.was.get(ws);
    const c = this.commands(ws), a = this.allowed().data, buttons = c.buttons.filter((b) => b.folderMode !== "fixed" || !this.fixed(def, b, all).off), keys = new Set(buttons.map((b) => runKey(ws, b.id)));
    return sha([c.error, c.line, c.skipped, buttons.map((b) => [b, allowCheck(a, ws, b)]), [...this.reads.engine.terminals.values()].filter((t) => t.live && keys.has(t.labels[RUN_LABEL])).map((t) => [t.id, t.made, this.state(t), this.exit(t)])]);
  }
  stop() { clearInterval(this.clock); this.clock = null; this.was.clear(); }
}
const cut200 = (s) => { const at = s.slice(0, 200); return /[\ud800-\udbff]$/.test(at) ? at.slice(0, -1) : at; };

// A screen's text for a phone: { lines, cut? } or { covered: true } when a key is broken there so that nobody can tell its pieces.
export function screen(raw) {
  const all = cleaned(raw), marks = mask(all), { more, lost } = seams(all, marks);
  if (lost) return { covered: true };
  const rows = dotted(all, [...marks, ...more].sort((a, b) => a[0] - b[0])).split("\n").map((l) => l.trimEnd()).filter(Boolean), last = rows.slice(-LINES);
  return { lines: last.map((l) => cut(l, WIDE)), ...(rows.length > last.length || last.some((l) => l.length > WIDE) ? { cut: true } : {}) };
}
