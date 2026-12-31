// The sessions of the workspaces that are on, as small records made field by field: never a command line, a full path or an
// account. Each workspace counts its own changes (`n`), so a phone asks for what's new since its last answer, and one
// workspace's number says nothing about another's.

import fs from "node:fs";
import { short } from "./homes.js";
import { places } from "./places.js";
import { fold } from "./book.js";
import { Spaces } from "./spaces.js";
import { howOf, passing } from "./engine.js";
import { trusts } from "./startlook.js";
import { startOf } from "../phonestartfacts.js";
import { asked, givenOf, goesOf, phoneNamed } from "./namefacts.js";
import { isShell, spaceAsked } from "./spacefacts.js";
import { takes } from "../picfacts.js";
import { liveDir, ASSIGNED_FILE, parseRecord, liveOf } from "../windowfacts.js";

const MOST = 900 * 1024; // of one workspace's records in one answer
const GONE = 500;        // how many that went are remembered; a phone that missed more gets the whole list
export const NAMES = { "claude-code": "Claude Code", claude: "Claude Code", codex: "Codex", pi: "Pi", antigravity: "Antigravity", agy: "Antigravity", grok: "Grok", opencode: "OpenCode", cursor: "Cursor", gemini: "Gemini" };
const ASKS = ["permission", "question", "auth"];
const PLACES = ["ws.drawer", "herdr.space", "ws.run", "ws.phone", "ws.phone.name"]; // the labels that place a session (places.js)
const STEPS = 20;        // up from a helper to those that started it
const STARTS = 15000;    // how long the person's shell may take before the agent that a phone started is in front
// A look at the screens of agents that say nothing: some only show there that they ask whether to trust their folder.
const LOOKED = new Set(["claude", "claude-code", "codex", "agy", "antigravity", "pi", "herdr-ws-agent", "herdr-ws-resume"]), AGAIN = 3000, AT_ONCE = 5, LONGEST = 600000;
const WATCHED = 12000;   // one that a phone started is looked at by start.js for its first 10 seconds
export const isLauncher = (coder) => /^herdr-ws-/.test(coder ?? "");

// A file's JSON, kept until the file changes: the window's own is long, and it's asked for before each answer. Null when
// it can't be read.
const read = new Map();
function json(f) {
  let stamp;
  try { const s = fs.statSync(f, { bigint: true }); stamp = `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { read.delete(f); return null; }
  if (read.get(f)?.stamp !== stamp) { let value = null; try { value = JSON.parse(fs.readFileSync(f, "utf8")); } catch {} read.set(f, { stamp, value }); }
  return read.get(f).value;
}
// What an agent's title says when it's more than its name: not a path, a prompt, or a shell's.
function telling(title, app) {
  const s = title.replace(/[⠀-⣿✳✶✻✽✢·*⠂⠐]\s*/gu, "").trim();
  return !s || /^[~/]|^[A-Za-z]:\\/.test(s) || s.includes("@") || [app, NAMES[app]].some((n) => n && n.toLowerCase() === s.toLowerCase()) ? "" : s;
}

// One terminal's record. where: { space, tab }: the names a person gave them. turn above herdr.seen: finished, and nobody has looked yet. folder:
// where it stands, from its workspace's folder on. holds: { conv, is } as a phone may know it: the conversation it holds; null for a plain terminal.
// how: what it asks before it begins (engine.js). An agent that a phone started is one from its first moment, and `begins` until it reports
// something. It isn't any more once its agent is gone. A shell that a phone started is a plain terminal like any other. seat: its pane as the window
// has it (seatOf()), for a name a phone gave it (namefacts.js). With one, `own` is what it'd be called without.
// more: what else is known of an agent (numbers.js); a plain terminal gets none of it.
export function record(t, { space = null, tab = null, project = null, parent = null, folder = null, holds = null, how = howOf(t), now = Date.now(), seat = {}, more = {} } = {}) {
  const s = t.status?.state && !passing(t, now) ? t.status : null, phone = isShell(t.labels) ? null : startOf(t.labels);
  const begins = how !== null && (!s || how === "trust") || Boolean(phone && !s && (t.at === null || t.status?.state) && (t.coder || now - t.made < STARTS));
  const agent = Boolean(s) || begins || Boolean(t.status?.state), app = s ? s.app : agent ? t.status?.app || (isLauncher(t.coder) ? null : t.coder) || t.starts || null : null;
  const label = t.labels["herdr.seen"], seen = /^\d+$/.test(label ?? "") ? Number(label) : null;
  const state = how ? "asks" : !s ? (agent ? "idle" : null) : s.state === "blocked" ? "asks" : s.state === "error" ? "error" : s.state === "working" ? "works" : seen !== null && t.turn > seen ? "finished" : "idle";
  // A tab's name that a phone is taking away, or one left beside a pane's that it takes, isn't what the session is called
  // by itself; where it counts, seat has it (namefacts.js givenOf()).
  const panel = Boolean(t.labels["ws.drawer"]), held = panel ? t.labels["ws.drawer.name"] : asked(t.labels)?.name === "" ? null : tab, named = held || phone?.name;
  // Without a project the folder is another workspace's or nobody's, so a title that only says its name says too much.
  let title = s ? telling(t.title, s.app) : "";
  if (project === null && String(t.folder ?? "").toLowerCase().split("/").includes(title.toLowerCase())) title = "";
  // A plain terminal's title may be the command that runs in it, so only its program's name is used.
  // own: what taking the name away would leave: the tab's name where only the pane's goes.
  const given = givenOf(t.labels, seat), called = (by) => short(title || by || t.name || (app && (NAMES[app] ?? app)) || t.program || "Terminal", 120);
  const left = !panel && goesOf(t.labels, "given", seat) === "pane" ? seat.tab : null;
  // Where the name comes from, for rename.js alone: it's no field of the record a phone gets.
  const namedBy = given ? "given" : title ? "title" : held ? (panel ? "panel" : "tab") : "";
  return Object.defineProperty({
    id: t.id, made: t.made, kind: agent ? "agent" : "terminal", app: app ? short(app, 40) || null : null,
    ...(given ? { name: short(given, 120), given: true, own: left ? short(left, 120) : called(phone?.name) } : { name: called(named) }),
    project, state, ask: how === "trust" ? how : state === "asks" && ASKS.includes(s?.kind) ? s.kind : null, line: s?.msg && how !== "trust" ? short(s.msg, 300) || null : null,
    since: (s && t.at) || t.made, parent, space: space ? short(space, 80) : null, tab: tab ? short(tab, 80) : null,
    panel, pinned: Boolean(t.labels["herdr.pinned"]), turn: t.turn, seen,
    folder, program: short(String(t.program ?? "").split("/").at(-1), 40) || null, conv: agent ? holds?.conv ?? null : null, convIs: agent ? holds?.is ?? "unknown" : null,
    ...(begins && { begins }), ...(agent && takes(app) && { pics: true }), ...(agent && more),
  }, "namedBy", { value: namedBy });
}

// The pane that holds a session, as { tab, pane, panes } (tabs: its names, pane by terminal, and how many it holds): in
// the tab its label names, else in whichever of these spaces' tabs it was dragged to. {}: it has none. Only what a phone
// named, or takes a name from, needs it.
function seatOf(t, spaces, mine) {
  const tabs = spaces.filter(mine).flatMap((s) => s.tabs), has = (x) => x.names?.has(t.id);
  const at = tabs.find((x) => x.id === t.labels["herdr.tab"] && has(x)) ?? tabs.find(has);
  return at ? { tab: at.name, pane: at.names.get(t.id), panes: at.panes } : {};
}

export class Sessions {
  // engine, homes, gate; runs(): the runner's open runs; appHome: where the window keeps shared.json. holds, ties: holds.js
  // and ties.js, which conversation a session holds and whether a phone may see it. autos: autoruns.js, which session is a run's.
  // more(t): what else an agent's record has, put there by numbers.js. It only looks up what's known, so nothing waits here.
  constructor({ engine, homes, gate, home, appHome, runs = () => [], holds = null, ties = null, autos = null, log = () => {} }) {
    Object.assign(this, { engine, homes, gate, home, appHome, runs, holds, ties, autos, log, looked: new Map(), placed: new WeakMap(), born: new Map(), kept: new Map(), assigned: null, across: null, by: new Map(), held: false, isNew: () => false, more: () => ({}), whose: new Spaces(`${home}/.herdr/phone/spaces.json`, log), stood: { spaces: new Map(), sessions: new Map() } });
  }
  forget() { this.kept.clear(); this.looked.clear(); this.stood.spaces.clear(); this.stood.sessions.clear(); this.born.clear(); this.by = new Map(); this.place = null; }
  // Where a terminal stands: in a workspace that's "on" (as the switches are at `now`), "off", or in "none".
  stands(id, now = this.gate.look()) {
    const ws = this.place?.(id) ?? null;
    return ws === null ? "none" : now.on.some((d) => d.id === ws) ? "on" : "off";
  }

  // A session's workspace and name, as the last list had it, or null.
  named(id) {
    for (const [ws, list] of this.by) { const r = list.find((x) => x.id === id); if (r) return { ws, name: r.name }; }
    return null;
  }

  // The windows of Herdr that are open.
  windows(now = Date.now()) {
    try { return liveOf(fs.readdirSync(liveDir(this.home)).filter((n) => n.endsWith(".json") && n[0] !== ".").map((n) => { try { return parseRecord(fs.readFileSync(`${liveDir(this.home)}/${n}`, "utf8")); } catch { return null; } }), now); } catch { return []; }
  }

  // The assignments, for places(). The window's own shared.json, and .assigned.json, which the windows share
  // (windows.js): a workspace window writes only there, so that one counts while such a window is open, while two or more
  // are, and after that for as long as it's the newer file. A file that doesn't read keeps what it said last; one that was
  // never read and is needed leaves nothing known.
  maps(now, isOff) {
    const own = `${this.appHome}/shared.json`, shared = `${liveDir(this.home)}/${ASSIGNED_FILE}`;
    const j = json(own), said = j?.["workspaces.assigned"];
    if (said && typeof said === "object") this.assigned = said;
    else if (j && typeof j === "object") this.assigned ??= {}; // nothing was ever assigned
    const live = this.windows(now);
    const map = json(shared)?.map;
    if (map && typeof map === "object") this.across = map;
    const at = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return null; } };
    const open = live.length > 0, windows = live.length > 1 || live.some((r) => !r.main);
    const newer = at(shared) !== null && at(own) !== null && at(shared) >= at(own);
    const mine = this.assigned ?? {}, byFolder = this.assigned !== null;
    if (windows) return { open, byFolder, maps: this.across ? [this.across, mine] : null };
    if (newer && this.across) return { open, byFolder, maps: [this.across, mine] };
    // An older one only ever takes away: what it gave to a workspace that's off, for a space the window says nothing of.
    const off = Object.fromEntries(Object.entries(this.across ?? {}).filter(([id, w]) => w && !(id in mine) && isOff(w)));
    return { open, byFolder, maps: [mine, off] };
  }

  // The folders that say where a session is. One may be a worktree of a switched-off workspace's repo, and that has to be looked up
  // (strays.js): see() does, and seen() says whether it's known of all of them. Nothing is said of a session before.
  folders() { const { terminals, spaces } = this.engine; return new Set([...[...terminals.values()].filter((t) => !t.id.includes("/")), ...(spaces ?? [])].map((x) => x.folder).filter(Boolean)); }
  seen() { const { strays } = this.homes; return !strays || [...this.folders()].every((f) => strays.has(f)); }
  async see() { await this.homes.strays?.see(this.folders(), { files: true }); await this.autos?.see(); }

  // Who is where, by the rules in places.js, asked for one session or for all of them. unseen(): whether that went by a folder
  // that wasn't looked at yet, so it isn't known. more: sessions that are over, as seat() noted them.
  placing(now, more = []) {
    const at = Date.now(), { terminals, spaces } = this.engine, on = new Set(now.on.map((d) => d.id)), { strays } = this.homes;
    let unseen = false;
    const owners = new Map(), ownerOf = (f) => { if (f && strays?.has(f) === false) unseen = true; if (!owners.has(f)) owners.set(f, this.homes.owner(f, now.all)); return owners.get(f); };
    const free = new Map(), clear = (f) => { if (!free.has(f)) free.set(f, now.all.unsure ? false : this.autos.clear(f, now)); if (free.get(f) === undefined) unseen = true; return free.get(f); };
    // A window that didn't find an off workspace's file gives its spaces to another one by folder, and writes that.
    const gone = (d) => Boolean(d && (d.gone || d.error) && now.isOff(d.id)), sure = Object.assign([...now.all], { isOff: now.isOff });
    const barred = now.all.some(gone) ? (f) => { const d = f ? this.homes.owner(f, sure) : null; return gone(d) ? d.id : null; } : () => null;
    // Another machine's terminals ("name/t7") aren't this Mac's sessions. Until the spaces are known, nobody's is.
    const mine = new Map(spaces ? [...terminals].filter(([id]) => !id.includes("/")) : []);
    for (const t of more) if (mine.get(t.id)?.made !== t.made) mine.set(t.id, { live: false, folder: "", ...t });
    const lost = new Set((now.all.lost ?? []).map(fold)), ifLost = (ws) => (ws && lost.has(fold(ws)) ? ws : null), told = (ws) => (ws === undefined ? undefined : ifLost(ws));
    const last = (id, made) => (lost.size && this.holds ? told(this.holds.stoodIn(id, made)) : null), lastIn = (id) => (lost.size ? told(this.whose.get(id)) : null);
    const p = places({ terminals: mine, spaces, ...this.maps(at, now.isOff), defs: now.all, isOff: now.isOff, runs: this.runs(), tabs: this.autos?.tabs(), clear, born: this.born, now: at, ownerOf: (f) => ownerOf(f)?.id ?? null, barred, broken: new Set(now.all.filter(gone).map((d) => d.id)), stood: this.stood, last, lastIn });
    return { mine, on, p, unseen: () => unseen };
  }
  // The same as ties.js and holds.js ask it: where a session is, or for a moment longer was when it ended, and whose a space
  // is, or null. Worked out once for each look. While it can't be read which workspaces are off, nobody can say: a space that
  // a window gave away meanwhile would be noted as the other one's for good. at() is where(), but says undefined for what isn't known, and seat() and late() are for then.
  stand(now) {
    if (!now.sure) { let g; return { where: () => null, space: () => null, at: () => undefined, seat: (id, made) => this.seat(id, made, (g ??= this.placing(now))), late: () => undefined }; }
    if (!this.placed.has(now)) { this.placed.set(now, this.placing(now)); this.noteSpaces(this.placed.get(now)); }
    const placed = this.placed.get(now), { mine, p, unseen } = placed, told = (ws, none) => (none() || (!ws && !this.homes.known(now.all)) ? undefined : ws);
    const at = (id, made) => (mine.get(id)?.made === made ? told(p.of(id), unseen) : null);
    return { where: (id, made) => at(id, made) ?? null, space: (id) => (unseen() ? null : p.space(id)), at, seat: (id, made) => this.seat(id, made, placed), late: (w) => (mine.get(w.id)?.made === w.made ? at(w.id, w.made) : this.late(w, now, told)) };
  }
  // Of a session whose workspace can't be told now, what will say it later, also once it's over and after a restart: its labels that
  // place it, and of those that started it; guess: where it is by all that can be read; was: whose its space was when that was
  // known. Null: it isn't there any more.
  seat(id, made, { mine, p }) {
    if (mine.get(id)?.made !== made) return null;
    const chain = [];
    for (let t = mine.get(id); t && chain.length < STEPS; t = mine.get(t.parent)) chain.push({ id: t.id, made: t.made, parent: t.parent, labels: Object.fromEntries(PLACES.filter((l) => t.labels[l]).map((l) => [l, t.labels[l]])) });
    const space = chain.map((t) => t.labels["herdr.space"]).find(Boolean);
    return { chain, guess: p.of(id), was: (space && this.whose.get(space)) || null };
  }
  // Where that session was, now that it can be told. One that's off and has no file now keeps its own, as in placing(). Its space may
  // have been given to another one since it ended, so where the two don't agree and one is off, it's that one.
  late({ id, chain, guess = null, was = null }, now, told) {
    if (was && (now.all.lost ?? []).some((ws) => fold(ws) === fold(was))) return was;
    const { p, unseen } = this.placing(now, chain), ws = told(chain.length ? p.of(id) : null, unseen);
    return ws === undefined ? undefined : [guess, ws].find((x) => x && now.isOff(x)) ?? guess ?? ws;
  }
  // What a phone may know of the conversation a session holds. One that's held back can't be told from one nobody knows. isNew(t): one
  // that a phone started a moment ago holds none from before (chatlive.js, put there by reads.js).
  holding(t, now) {
    const h = this.holds?.at(t.id), is = !h || h.made !== t.made ? null : h.is === "sure" && !this.ties?.may(h.conv, now) ? { conv: null, is: "unknown" } : h;
    return is?.is !== "sure" && this.isNew(t) ? { conv: null, is: "none" } : is;
  }
  // Whose each space is, noted with no phone there too (a look each minute): once a workspace's file is gone, a window gives its
  // spaces away by their folder. On or off, because it may be switched off and gone within that minute. It's asked only for one
  // that's off and has no file (lastIn()), so it only ever holds something back, and it outlives the last phone, and a restart (spaces.js).
  noteSpaces({ p, unseen }) {
    if (!this.engine.spaces) return;
    const there = this.engine.spaces.map((s) => s.id);
    if (!there.length) return; // for one look the engine may name none: that's no reason to forget whose they were
    this.whose.note(there, (id) => { const ws = p.space(id); return unseen() ? undefined : ws ?? (p.none(id) ? null : undefined); });
  }
  // Notes where each stands, for when a file breaks: a place stays noted as it was before, until that file is whole again.
  // Only while somebody looks, so nothing is known of what was before.
  note({ mine, p }, now) {
    if (!this.engine.spaces) return;
    const off = now.all.filter((d) => (d.gone || d.error) && now.isOff(d.id)), broken = new Set(now.all.filter((d) => d.gone || d.error).map((d) => d.id));
    const keep = (stood, all, one) => {
      for (const id of stood.keys()) if (!all.has(id)) stood.delete(id);
      for (const [id, x] of all) { const had = stood.get(id); if (!had || had.made !== x.made || off.every((d) => had.broken.has(d.id))) stood.set(id, { ...one(id), made: x.made, broken }); }
    };
    keep(this.stood.spaces, new Map(this.engine.spaces.map((s) => [s.id, { made: null }])), (id) => ({ ws: p.space(id) }));
    keep(this.stood.sessions, mine, (id) => ({ ws: p.of(id), by: p.by(id) }));
    // A space that's moved to one that's off is that one's from then on, also while a file is broken: a window that doesn't find
    // that one gives it away again by its folder. A session isn't: by hand it may come back.
    for (const [id, s] of this.stood.spaces) s.ws = p.given(id) ?? s.ws;
  }
  // Whether the assignments may say something else than when the sessions were last worked out. A window writes them and tells
  // nobody, and what it moved has to be noted before the file of the one it moved it to breaks.
  news() { return this.asOf !== this.said(); }
  said() {
    const at = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return "none"; } };
    return JSON.stringify([at(`${this.appHome}/shared.json`), at(`${liveDir(this.home)}/${ASSIGNED_FILE}`), this.windows().map((r) => [r.key, r.main])]);
  }

  // Every session again: this.by: workspace id -> its records, only of those that are on. Answers the ids of the
  // workspaces where something changed.
  make(now = this.gate.look()) {
    if (!this.seen()) return [];
    this.asOf = this.said(); // before they're read: what's written meanwhile is news
    const def = new Map(now.on.map((d) => [d.id, d])), placed = this.placing(now), { mine, on, p } = placed, { spaces } = this.engine;
    this.placed.set(now, placed);
    if (now.sure) { this.noteSpaces(placed); this.note(placed, now); }
    const names = new Map((spaces ?? []).map((s) => [s.id, s])), projects = new Map();
    const by = new Map([...on].map((id) => [id, []])), where = new Map(), named = new Map(); // named: what a phone called a space that has no name in the window yet
    for (const t of mine.values()) {
      const ws = t.live ? p.of(t.id) : null, ask = spaceAsked(t.labels);
      if (!ws || !on.has(ws)) continue;
      where.set(t.id, ws);
      if (ask && !named.has(`${ws} ${ask.space}`)) named.set(`${ws} ${ask.space}`, ask.name);
    }
    for (const [id, ws] of where) {
      const t = mine.get(id), label = t.labels["herdr.space"], key = `${ws}\n${t.folder}`;
      // A bottom panel terminal can carry a space of another workspace: that one's name and tab stay here.
      const s = label && p.space(label) === ws ? names.get(label) : null;
      if (!projects.has(key)) projects.set(key, [this.homes.project(t.folder, def.get(ws), now.all), this.homes.shown(t.folder, def.get(ws), now.all)]);
      by.get(ws).push(record(t, { space: s?.name || named.get(`${ws} ${label}`) || null, tab: s?.tabs.find((x) => x.id === t.labels["herdr.tab"])?.name || null, project: projects.get(key)[0], folder: projects.get(key)[1], holds: this.holding(t, now), how: this.engine.how(t), parent: where.has(t.parent) ? t.parent : null, seat: phoneNamed(t.labels) ? seatOf(t, spaces ?? [], (x) => p.space(x.id) === ws) : {}, more: this.more(t, now) }));
    }
    this.by = by;
    this.where = where;
    this.place = p.of;
    this.held = p.held;
    const changed = [];
    for (const id of this.kept.keys()) if (!on.has(id)) this.kept.delete(id); // switched on again it starts anew
    for (const [ws, list] of by) if (this.count(ws, list)) changed.push(ws);
    return changed;
  }

  // The spaces of this workspace that a phone may start something in: [{ id, name: the window's, asked: the one a phone gave it, at: the
  // folder it stands in, newest: when its newest session was made, or 0, own }]. own: the window gave it to this workspace. Else only a session's label
  // names it, because the window is closed or hasn't come to it, and all that a phone started in there stands in this workspace. The one of the
  // automations' runs is theirs alone, and another machine's is never one.
  spacesOf(def, now = this.gate.look()) {
    const { p, mine } = this.placing(now), maps = this.maps(Date.now(), now.isOff).maps ?? [], known = new Map((this.engine.spaces ?? []).map((s) => [s.id, s])), inside = new Map();
    for (const t of mine.values()) { const id = t.labels["herdr.space"]; if (id && t.live && !t.labels["ws.drawer"]) inside.set(id, [...(inside.get(id) ?? []), t]); }
    const isOwn = (id) => known.has(id) && maps.some((m) => m?.[id] === def.id) && p.space(id) === def.id;
    const isIts = (id) => { const its = (inside.get(id) ?? []).filter((t) => startOf(t.labels)); return its.length > 0 && its.every((t) => p.of(t.id) === def.id); };
    return [...new Set([...known.keys(), ...inside.keys()])].filter((id) => !id.includes("/")).flatMap((id) => {
      const own = isOwn(id), its = inside.get(id) ?? [], name = known.get(id)?.name ?? "", said = own || isIts(id) ? its.map((t) => spaceAsked(t.labels)?.name).find(Boolean) ?? "" : null;
      return said === null || (name || said) === "Automations" ? [] : [{ id, name, asked: said, at: p.folder(id), newest: Math.max(0, ...its.map((t) => t.made ?? 0)), own }];
    });
  }
  // Where a session that a phone starts for this workspace goes: the space of it that sits in that folder (by real paths), as Resume
  // in History picks it, or null: it gets a new one.
  spaceFor(def, at, now = this.gate.look()) {
    const real = (f) => { try { return fs.realpathSync(f); } catch { return f; } }, want = real(at);
    return this.spacesOf(def, now).find((s) => s.own && real(s.at) === want)?.id ?? null;
  }

  // The pane of one of this workspace's sessions, as the window has it, for rename.js. Nothing waits in here.
  paneOf(id, ws) {
    const t = this.engine.terminals.get(id), { p } = this.placing(this.gate.look());
    return t ? seatOf(t, this.engine.spaces ?? [], (x) => p.space(x.id) === ws) : {};
  }

  // Looks at the screens of agents that have reported nothing, only in workspaces that are on, while a phone is there or alerts are on (reads.js, each second).
  looks(now = Date.now()) {
    const there = new Map();
    for (const id of this.where?.keys() ?? []) {
      const t = this.engine.terminals.get(id);
      if (t?.live && t.front && !t.status?.state && !t.trust && LOOKED.has(t.coder) && now - t.made >= (startOf(t.labels) ? WATCHED : AGAIN)) there.set(`${id} ${t.made} ${t.front}`, t);
    }
    for (const k of this.looked.keys()) if (!there.has(k)) this.looked.delete(k);
    const list = [...there].filter(([k]) => !(now - this.looked.get(k)?.since > LONGEST)).sort(([, a], [, b]) => b.made - a.made).slice(0, AT_ONCE);
    return Promise.all(list.map(async ([k, t]) => {
      const had = this.looked.get(k);
      if (had && now - had.at < AGAIN) return;
      this.looked.set(k, { since: had?.since ?? now, at: now });
      const text = await this.engine.screen(t.id), then = this.engine.terminals.get(t.id);
      if (text === null || then?.made !== t.made || then.front !== t.front || then.status?.state) return;
      const asks = trusts(text), was = this.engine.how(then);
      if (asks || was === "trust") this.engine.begins(t.id, asks ? "trust" : null);
    }));
  }

  // What's new in one workspace's list, each change with its number. The numbers start at the time the list was begun, so
  // one from before a restart or from before it was switched off is never taken for a later one.
  count(ws, list) {
    let k = this.kept.get(ws), changed = false;
    if (!k) { k = { n: Date.now(), at: new Map(), gone: [], left: 0 }; k.from = k.n; this.kept.set(ws, k); changed = true; }
    const { list: fits, left } = fit(list), now = new Set(fits.map((r) => r.id)), next = k.n + 1;
    for (const r of fits) {
      const text = JSON.stringify(r), had = k.at.get(r.id);
      if (had?.text === text) continue;
      k.at.set(r.id, { r, text, n: next });
      changed = true;
    }
    for (const id of [...k.at.keys()]) if (!now.has(id)) { k.at.delete(id); k.gone.push({ id, n: next }); changed = true; }
    if (k.gone.length > GONE) k.from = k.gone.splice(0, k.gone.length - GONE).at(-1).n;
    if (left !== k.left) { k.left = left; changed = true; }
    if (changed) k.n = next;
    return changed;
  }
  // What a phone asks: everything, or only what changed since its number.
  answer(ws, since) {
    const k = this.kept.get(ws);
    const all = !(Number.isSafeInteger(since) && since >= k.from && since <= k.n), rows = [...k.at.values()];
    return { herdr: this.engine.state ?? "not-running", n: k.n, all, list: (all ? rows : rows.filter((x) => x.n > since)).map((x) => x.r), gone: all ? [] : [...new Set(k.gone.filter((g) => g.n > since && !k.at.has(g.id)).map((g) => g.id))], left: k.left };
  }
  // A session that's in a workspace that's on at this moment, for the worker alone: { ws, by, agent, turn, seen }, or null.
  // undefined: which folders are whose is being read again, so it can't be told yet. It makes no list and counts no
  // change, because it's asked before each piece of a live picture.
  // was: what this said of it last, for what's still to be sent of one that may have ended since: the end of its picture and
  // the news that it's over come on two connections, in either order. One that's known to be over then counts as there while
  // the workspace it's in by the labels it ended with is on (engine.js keeps a removed one for longer than its end takes).
  // Where its space went with it, or its run is over, that's the one it was in, but only if it wasn't moved since. With the
  // engine's list not known, or without this session, nobody knows, and that's null.
  at(id, made, was = null) {
    const now = this.gate.look();
    if (!this.homes.known(now.all)) return undefined;
    const { mine, on, p, unseen } = this.placing(now), t = mine.get(id), ws = t?.live ? p.of(id) : null;
    if (unseen()) return undefined;
    if (was !== null && !(t?.live && t.made === made) && this.engine.state === "running" && this.engine.spaces) {
      const last = t ? p.of(id) ?? (p.lost(id) && p.by(id) === was.by ? was.ws : null) : null;
      if (unseen()) return undefined;
      return on.has(last) ? { ws: last, by: p.by(id) } : null;
    }
    if (!ws || !on.has(ws) || t.made !== made) return null;
    const seen = t.labels["herdr.seen"];
    return { ws, by: p.by(id), agent: t.status?.state ? t.status.app || "agent" : t.coder, front: t.front, program: t.program, turn: t.turn, seen: /^\d+$/.test(seen ?? "") ? Number(seen) : null };
  }
}

// Too many for one answer: the plain terminals that did nothing for the longest are left out first.
function fit(list) {
  let size = 0;
  const sizes = new Map(list.map((r) => [r, Buffer.byteLength(JSON.stringify(r)) + 1]));
  for (const n of sizes.values()) size += n;
  if (size <= MOST) return { list, left: 0 };
  const weight = (r) => (r.kind === "terminal" ? 0 : r.state === "idle" ? 1 : r.state === "finished" ? 2 : r.state === "works" ? 3 : 4);
  const out = new Set();
  for (const r of [...list].sort((a, b) => weight(a) - weight(b) || (a.since ?? 0) - (b.since ?? 0))) { if (size <= MOST) break; out.add(r); size -= sizes.get(r); }
  return { list: list.filter((r) => !out.has(r)), left: out.size };
}
