// What waits for the person, in the workspaces that are on: agents that ask or stopped, specs and decisions to answer, and
// by name only what's answered on the Mac (runs, checks to allow, pull requests, things to try). The rules are the bell's
// (notif.js) and Needs you's (inboxfacts.js), so the phone and the Mac agree. What's put away there (away.js) is in none of it.

import fs from "node:fs";
import { buildItems, parseStore, takeCloses, NOTIF_FILE } from "../notif.js";
import * as I from "../inboxfacts.js";
import * as P from "../putawayfacts.js";
import { Away, underHidden, hex, keyOf, wasOf, THING, CLOSE } from "./away.js";
import { parseJsonc } from "../specfacts.js";
import { leftBehind } from "../autofacts.js";
import { short } from "./homes.js";
import { fenceOf } from "./fence.js";
import { inOwn } from "./setfacts.js";

const ALIVE = 30000;  // the background runner's sign of life is older: what it last wrote may be old
const MOST = 100;     // of each kind the phone only names
const AGAIN = 60000;  // the cards are read again this often, whatever the watch said
// Of a spec or a decision: whether waiting() has a use for it. It's asked with each change of an agent.
const MAY_WAIT = ({ r, hand }) => r.status === "proposed" || (r.status === "shaping" && r.unanswered > 0) || (r.status === "accepted" && hand > 0);

export class Needs {
  constructor({ home, appHome, reads }) {
    Object.assign(this, { home, appHome, reads, files: new Map(), cards: new Map(), asked: new Map(), first: {}, rows: new WeakMap() });
    this.away = new Away({ home, needs: this, reads });
  }
  forget() { this.files.clear(); this.cards.clear(); this.asked.clear(); this.away.forget(); this.first = {}; }

  // A file through fn, kept until it changes. One that's gone, or doesn't parse: none. One that couldn't be read
  // is read again at the next look: what kept it from being read changes nothing that's in its stamp.
  file(f, fn, none = null) {
    let stamp;
    try { const s = fs.statSync(f, { bigint: true }); stamp = `${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.size}`; } catch { this.files.delete(f); return none; }
    const had = this.files.get(f);
    if (had?.stamp === stamp) return had.value;
    let text, value = none;
    try { text = fs.readFileSync(f, "utf8"); } catch { this.files.delete(f); return none; }
    try { value = fn(text) ?? none; } catch {}
    this.files.set(f, { stamp, value });
    return value;
  }

  // Whether the background runner lives.
  alive() {
    const dir = `${this.home}/.herdr/runner`;
    return this.file(`${dir}/switch`, (t) => t.trim()) === "on" && Math.abs(Date.now() - this.file(`${dir}/alive`, JSON.parse)?.at) < ALIVE;
  }
  // Whether the runner that ran is gone for good: quiet for a while, and turned off or its process isn't there. One that beat a
  // moment ago is still there, also switched off, and so is one whose process only slept with the Mac.
  over() {
    const dir = `${this.home}/.herdr/runner`, last = this.file(`${dir}/alive`, JSON.parse);
    if (Math.abs(Date.now() - last?.at) < ALIVE) return false;
    if (this.file(`${dir}/switch`, (t) => t.trim()) !== "on") return true;
    try { process.kill(last?.pid, 0); return false; } catch (e) { return e.code !== "EPERM"; }
  }
  // The automations' runs and lists and the cards' pull requests. While the background runner lives, what it published.
  // Else the runs are what it remembers, which whoever runs automations writes and both published lists are copies of; the
  // rest is what the window wrote last, else what the runner remembers. With no window open nobody runs them, so what was
  // going when the runner ended is over, as the Mac's screen says once it's open. listAt: when the lists were written by
  // whoever ran the automations (putawayfacts.js listTimes): the window's can be as old as the last time Herdr was
  // open, in a file saved just now.
  runner() {
    const dir = `${this.home}/.herdr/runner`, json = (f, none) => this.file(f, JSON.parse, none), arr = (v) => (Array.isArray(v) ? v : []), obj = (v) => (v && typeof v === "object" ? v : {});
    const state = `${dir}/state.json`, window = `${this.appHome}/shared.json`;
    if (this.alive()) { const s = json(state); if (s) return { listAt: { allow: s.automationsAt ?? null, prs: s.prsAt ?? null }, runs: arr(s.runs), automations: obj(s.automations), prs: obj(s.prs) }; }
    const w = json(window), seen = Array.isArray(w?.["workspaces.automation.runs"]) ? w["workspaces.automation.runs"] : null;
    let runs = json(`${dir}/automations.json`)?.runs;
    runs = Array.isArray(runs) ? runs : seen ?? [];
    if (runs.some((r) => r?.status === "queued" || r?.status === "running") && !this.reads.sessions.windows().length && this.over()) {
      // When it was over: the runner's last sign of life, which stays as it is, so the time does too.
      const beat = json(`${dir}/alive`)?.at;
      runs = runs.map((r) => leftBehind(r, Math.max(r?.began ?? r?.at ?? 0, beat ?? 0)));
    }
    if (seen) return { listAt: P.listTimes((k) => w[k]), runs, automations: obj(w["workspaces.automations"]), prs: obj(w["workspaces.prs"]) };
    return { listAt: P.listTimes(() => null), runs, automations: {}, prs: obj(json(`${dir}/prs.json`)?.items) };
  }
  // Whether a card's file may be read. One that's a link out of the workspace's own folder goes by the rule of Files, which has to
  // look first: until then it doesn't count. One it said no to is looked at again after a minute.
  may(at, ws, now) {
    const { homes, gate } = this.reads;
    if (inOwn(ws, at, homes)) return homes.mayRead(at, ws, now.all, now.isOff);
    const fence = fenceOf(homes, gate), is = fence.opens(ws.id, at) === true, key = `${ws.id}\n${at}`, had = this.asked.get(key);
    if (!is && !(had && (had.job || Math.abs(Date.now() - had.at) < AGAIN))) {
      const mine = { ws: ws.id, at: Date.now(), job: null };
      mine.job = fence.learn(ws.id, at).then(() => { if (fence.opens(ws.id, at) === true) this.cards.delete(ws.id); }).catch(() => {}).finally(() => { mine.job = null; });
      this.asked.set(key, mine);
    }
    return is;
  }
  // Until it's known of every file that may() was asked about whether it may be read.
  told(ids) { return Promise.all([...this.asked.values()].filter((x) => ids.includes(x.ws)).map((x) => x.job)); }
  // The cards that wait in the board's finish column, as the Mac's Needs you has their rows. A row lives as long as its file.
  cardRows(ws, now) {
    const had = this.cards.get(ws.id);
    if (had && this.reads.watcher && Math.abs(Date.now() - had.at) < AGAIN) return had.rows;
    const finish = I.finishOf(ws.board), rows = this.reads.cards.read(ws, now).filter((e) => e.waits && e.waits === finish).map((e) => this.cardRow(ws, e)).filter(Boolean);
    this.cards.set(ws.id, { at: Date.now(), rows });
    return rows;
  }
  cardRow(ws, e) {
    let row = this.rows.get(e);
    if (row === undefined) this.rows.set(e, row = e.row ? { ...e.row, workspace: ws.id, key: `card:${ws.id}/${e.row.id}` } : null);
    return row;
  }
  // The Mac's row of a spec or decision (x: papers.js'), or null when it doesn't wait there. Kept with what was read, so its sign is too.
  itemOf(ws, x) {
    let item = this.rows.get(x.raw);
    if (item === undefined) this.rows.set(x.raw, item = (x.raw.of === "spec" ? I.specItems(ws.id, null, { specs: [x.raw] }) : I.specItems(ws.id, { decisions: [x.raw] }, null))[0] ?? null);
    return item;
  }
  // What a phone is told of a row that it can put away.
  mark(section, item) {
    const t = item && P.thingOf(section, item);
    return t ? { key: keyOf(t.key), was: wasOf(t.sign), how: THING } : {};
  }
  // The specs, decisions and cards of one workspace that wait and aren't hidden: { n, was (of all of them together) }.
  waitsOf(v, ws) {
    const things = [["specs", v.shown.specs], ["review", v.shown.review]].flatMap(([section, list]) => (list ?? []).filter((x) => x.workspace === ws).map((x) => P.thingOf(section, x)));
    return { n: things.length, was: hex(JSON.stringify(things.map((t) => [t.key, t.sign]).sort((a, b) => (a[0] < b[0] ? -1 : 1)))) };
  }
  // The bell's log as it counts now: what it keeps, with what a phone closed that's still asked (notif.js takeCloses).
  counted(runs = this.runner().runs) {
    const terminal = (id) => { const t = this.reads.engine.terminals.get(id); return t ? { since: t.at, turn: t.turn } : null; };
    return takeCloses(this.store(), P.closes(this.away.state()), { terminal, runs });
  }
  // The bell's own key of an agent's row (notif.js buildItems), which is how a close of it is written.
  bellKey(s) {
    const { engine } = this.reads, t = engine.terminals.get(s.id), has = (x) => x.names?.has(s.id), tabs = (engine.spaces ?? []).flatMap((x) => x.tabs);
    const label = t?.labels["herdr.tab"] ?? null, tab = (tabs.find((x) => x.id === label && has(x)) ?? tabs.find(has))?.id ?? label;
    return tab ? `agent:${s.id}:${tab}:blocked` : s.parent ? `sub:${s.id}:${s.state === "error" ? "error" : "blocked"}` : `agent:${s.id}:null:blocked`;
  }

  // What the bell keeps: what was closed in it, what was read.
  store() { return this.file(`${this.home}/${NOTIF_FILE}`, parseStore, { read: {}, dismissed: {}, events: [] }); }
  // What waits for an answer, and the agents that finished unseen: for a phone's Needs you, and for its alerts (alerts.js).
  // on: the workspaces that are on, and nothing here looks at another one. now: what gate.look() said. byHand: how many specs of
  // each wait to be built by hand, which only Needs you counts. What's put away is in neither: off has its rows (the alerts keep
  // what rang for them, and specs has the Mac's rows of all that wait, hidden or not).
  waiting(on, now = this.reads.gate.look()) {
    const { sessions, papers } = this.reads, gone = I.agentDismissals(this.counted().dismissed);
    // Closed in the bell since it began to wait: it stays away. (The bell forgets its marks itself, but only in a window.)
    const closed = (s, ...keys) => keys.some((k) => gone[k] >= (s.since ?? 0));
    const waits = [], off = [], finished = [], byHand = {};
    const read = on.map((w) => ({ w, p: papers.of(w, now, (x) => MAY_WAIT(x) || Boolean(this.itemOf(w, x))) }));
    const specs = read.flatMap(({ w, p }) => [...p.specs, ...p.decisions].filter((x) => x.r.group !== "unreadable").map((x) => this.itemOf(w, x)).filter(Boolean));
    const shown = new Set(this.away.view({ specs }, on).shown.specs);
    for (const { w, p } of read) {
      for (const s of sessions.by.get(w.id) ?? []) {
        if ((s.state === "asks" || s.state === "error") && !closed(s, `agent:${s.id}:null:blocked`, `sub:${s.id}:blocked`, `sub:${s.id}:error`)) {
          waits.push({ kind: "agent", ws: w.id, id: s.id, made: s.made, title: s.name, ...(s.line ? { line: s.line } : {}), ...(s.ask === "trust" ? { ask: s.ask } : {}), since: s.since, key: keyOf(this.bellKey(s)), was: wasOf(s.since ?? 0), how: CLOSE });
        } else if (s.state === "finished" && !closed(s, `agent:${s.id}:null:done`)) finished.push({ ws: w.id, id: s.id, made: s.made, name: s.name, since: s.since });
      }
      const row = (kind, x, more = {}) => { const item = this.itemOf(w, x); (item && !shown.has(item) ? off : waits).push({ kind, ws: w.id, id: x.r.id, title: x.r.title, since: x.r.since, ...more, ...this.mark("specs", item) }); };
      byHand[w.id] = 0;
      for (const x of p.specs) {
        const { r, hand } = x;
        if (r.group === "unreadable") continue;
        if (r.status === "proposed") { if (!r.asked) row("spec", x); } else if (r.status === "shaping" && r.unanswered) row("questions", x, { n: r.unanswered }); else if (r.status === "accepted" && hand && (!this.itemOf(w, x) || shown.has(this.itemOf(w, x)))) byHand[w.id]++;
      }
      for (const x of p.decisions) if (x.r.group !== "unreadable" && x.r.status === "proposed" && !x.r.asked) row("decision", x);
    }
    return { waits, off, finished, byHand, specs };
  }

  features() { return this.file(`${this.home}/.herdr/settings.jsonc`, (t) => parseJsonc(t)?.features, {}); }
  // The bell's own rows of these workspaces: runs that failed or need the person, what waits to be allowed, pull requests. An
  // agent that asks by itself (in waits) stands there already, so its run isn't told a second time. ran: the runs and what waits
  // to be allowed once more, for the alerts (alertitems.js): whose each is, and never its text. What's put away is in none of them:
  // all has the checks and pull requests with it, off the hidden checks as ran has them.
  bell(on, waits) {
    const { sessions } = this.reads, features = this.features();
    const ids = new Set(on.map((w) => w.id)), waiting = new Set(waits.map((w) => w.id));
    const { listAt, prs, ...said } = this.runner(), { runs: mine, automations } = this.reads.autoruns.mine(said, on), { runs } = said;
    const store = this.counted(runs), gone = I.agentDismissals(store.dismissed);
    const agents = [...sessions.by].filter(([w]) => ids.has(w)).flatMap(([w, list]) => list.filter((s) => s.state).map((s) => ({ address: s.id, status: { asks: "blocked", works: "working", finished: "done" }[s.state] ?? "idle", tab: null, space: w, program: { name: s.name, key: s.app } })));
    const tabless = mine.map((r) => ({ ...r, tab: null })), ours = Object.fromEntries(Object.entries(prs).filter(([f, e]) => ids.has(e?.ws ?? /\/workspaces\/([^/]+)\/tasks\/[^/]+$/.exec(f)?.[1])));
    const defs = on.map((w) => ({ id: w.id, name: w.name, color: w.color, root: w.root })), items = buildItems({ agents, terminals: [], spaces: [], defs, assigned: Object.fromEntries(on.map((w) => [w.id, w.id])), runs: tabless, automations, prs: ours, store: { ...store, dismissed: gone, live: this.first }, features: { ...features, notifications: true } }), bell = I.bellSections(items, { runs: tabless, prs: ours });
    // A pull request's row has no time of its own: it waits since it was first seen here.
    this.first = Object.fromEntries(items.filter((x) => x.id.startsWith("prn:")).map((x) => [x.id, x.at]));
    const runOf = (x) => mine.find((r) => r.id === (x.runId ?? /^run:([^:]+)/.exec(x.key)?.[1])), here = (list) => list.filter((x) => ids.has(x.workspace));
    // Since when a run waits: its own time, or since its agent asks.
    const began = (x) => Math.max(x.at ?? 0, [...sessions.by.values()].flat().find((s) => s.id === runOf(x)?.terminal)?.since ?? 0);
    const blocked = here(bell.blocked.filter((x) => x.kind === "run" && !waiting.has(runOf(x)?.terminal)));
    const all = { allow: here(bell.allow), prs: here(bell.prs) }, v = this.away.view(all, on, listAt), allow = v.shown.allow, hidden = all.allow.filter((x) => !allow.includes(x));
    const ranOf = (list) => list.map((x) => { const r = runOf(x), a = x.bell?.allow, asked = x.bell?.asked ?? null; return { key: x.key, status: x.status, runId: r?.id ?? null, terminal: r?.terminal ?? null, times: r?.times ?? (asked === null ? null : 1), first: asked ?? r?.first ?? (r?.times > 1 ? null : r?.at ?? null), ws: x.workspace, name: x.name, since: x.at ?? null, ...(a && { thing: `allow:${a.name}:${a.part}` }) }; });
    const waitingFor = (list) => ranOf(list.map((x) => ({ ...x, status: "waiting" })));
    return { blocked, allow, prs: v.shown.prs, ran: [...ranOf(blocked), ...waitingFor(allow)], runs: mine, all, off: { ran: waitingFor(hidden) }, began, runOf, listAt };
  }

  // Everything of these workspaces as it is now: what waits, and the view of what's hidden (putawayfacts.js view(): specs and
  // decisions, cards, checks to allow and pull requests). closers: by the key a phone has, the agents and runs it can close.
  things(on, now = this.reads.gate.look()) {
    const board = this.features().board !== false, { waits, finished, byHand, specs } = this.waiting(on, now);
    const review = board ? on.flatMap((w) => this.cardRows(w, now)) : [], bell = this.bell(on, waits);
    const view = this.away.view({ specs, review, allow: bell.all.allow, prs: bell.all.prs }, on, bell.listAt), closers = new Map();
    // Which question a close is of, as the core says it now (notif.js stillAsked).
    const asked = (id) => { const t = this.reads.engine.terminals.get(id); return { since: t?.at, turn: t?.turn }; };
    for (const x of waits.filter((w) => w.kind === "agent")) {
      const s = (this.reads.sessions.by.get(x.ws) ?? []).find((y) => y.id === x.id);
      // A run's agent: the window shows the run's row, so that's closed with it.
      const run = bell.runs.find((r) => r.terminal === x.id && r.status === "started" && !r.closed);
      closers.set(x.key, { keys: [this.bellKey(s), ...(run ? [`run:${run.id}:needs`] : [])], was: x.was, title: x.title, ...asked(x.id) });
    }
    for (const x of bell.blocked) closers.set(keyOf(x.key), { keys: [x.key], was: wasOf(bell.began(x)), title: x.text, ...asked(bell.runs.find((r) => r.id === x.runId)?.terminal) });
    return { waits, finished, byHand, review, bell, view, closers };
  }

  answer(on) {
    const { engine, gate, papers } = this.reads, now = gate.look(), { waits, finished, byHand, review, bell, view: v } = this.things(on, now), tries = {};
    for (const w of on) {
      const n = byHand[w.id] + (review.length ? v.shown.review.filter((x) => x.workspace === w.id).length : 0);
      if (n) tries[w.id] = n;
    }
    const late = (a, b) => (b.since ?? 0) - (a.since ?? 0);
    const named = (list, make) => list.map((x) => ({ ws: x.workspace, ...make(x), since: x.at ?? null })).sort(late).slice(0, MOST);
    const awayWs = Object.fromEntries(on.map((w) => [w.id, this.waitsOf(v, w.id)]).filter(([, x]) => x.n));
    return {
      herdr: engine.state ?? "not-running", read: on.every((w) => papers.isRead(w.id)), waits: waits.sort(late), finished: finished.sort(late),
      rest: {
        runs: named(bell.blocked, (x) => ({ title: short(x.text, 160), run: bell.runOf(x)?.id ?? null, key: keyOf(x.key), was: wasOf(bell.began(x)), how: CLOSE })),
        allow: named(bell.allow, (x) => ({ title: short(x.bell.title, 160), name: x.name ?? null, ...this.mark("allow", x) })),
        prs: named(bell.prs, (x) => ({ title: short(x.title || x.card, 160), number: Number.isInteger(x.number) ? x.number : null, url: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(x.url ?? "") ? x.url : null, why: short(x.reason, 80), ...this.mark("prs", x) })),
        try: { n: Object.values(tries).reduce((a, b) => a + b, 0), ws: tries },
      },
      reads: this.reads.shows?.rows(on) ?? [],
      away: { n: v.hidden.count, ...(v.state.broken && { broken: true }), ...((v.hidden.things.length || v.hidden.workspaces.length) && { some: true }), sum: hex(JSON.stringify(underHidden(v))), ws: awayWs },
    };
  }
}
