// What waits for the person, in the workspaces that are on: agents that ask or stopped, specs and decisions to answer, and
// by name only what's answered on the Mac (runs, checks to allow, pull requests, things to try). The rules are the bell's
// (notif.js) and Needs you's (inboxfacts.js), so the phone and the Mac agree.

import fs from "node:fs";
import { buildItems, parseStore, NOTIF_FILE } from "../notif.js";
import * as I from "../inboxfacts.js";
import { parseJsonc } from "../specfacts.js";
import { short } from "./homes.js";
import { fenceOf } from "./fence.js";
import { inOwn } from "./setfacts.js";

const ALIVE = 30000;  // the background runner's sign of life is older: what it last wrote may be old
const MOST = 100;     // of each kind the phone only names
const AGAIN = 60000;  // the cards are read again this often, whatever the watch said
// Of a spec or a decision: whether waiting() has a use for it. It's asked with each change of an agent.
const MAY_WAIT = ({ r, hand }) => r.status === "proposed" || (r.status === "shaping" && r.unanswered > 0) || (r.status === "accepted" && hand > 0);

export class Needs {
  constructor({ home, appHome, reads }) { Object.assign(this, { home, appHome, reads, files: new Map(), cards: new Map(), asked: new Map(), first: {} }); }
  forget() { this.files.clear(); this.cards.clear(); this.asked.clear(); this.first = {}; }

  // A file through fn, kept until it changes. One that's gone, or doesn't parse: none.
  file(f, fn, none = null) {
    let stamp;
    try { const s = fs.statSync(f, { bigint: true }); stamp = `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { this.files.delete(f); return none; }
    const had = this.files.get(f);
    if (had?.stamp === stamp) return had.value;
    let value = none;
    try { value = fn(fs.readFileSync(f, "utf8")) ?? none; } catch {}
    this.files.set(f, { stamp, value });
    return value;
  }

  // Whether the background runner lives.
  alive() {
    const dir = `${this.home}/.herdr/runner`;
    return this.file(`${dir}/switch`, (t) => t.trim()) === "on" && Math.abs(Date.now() - this.file(`${dir}/alive`, JSON.parse)?.at) < ALIVE;
  }
  // The automations' runs and the cards' pull requests, from whoever wrote them last (as herdr-ws-inbox): the background
  // runner while it lives, else the window, else what the runner remembers.
  runner() {
    const dir = `${this.home}/.herdr/runner`, json = (f, none) => this.file(f, JSON.parse, none), arr = (v) => (Array.isArray(v) ? v : []), obj = (v) => (v && typeof v === "object" ? v : {});
    if (this.alive()) { const s = json(`${dir}/state.json`); if (s) return { runs: arr(s.runs), automations: obj(s.automations), prs: obj(s.prs) }; }
    const w = json(`${this.appHome}/shared.json`);
    if (Array.isArray(w?.["workspaces.automation.runs"])) return { runs: w["workspaces.automation.runs"], automations: obj(w["workspaces.automations"]), prs: obj(w["workspaces.prs"]) };
    return { runs: arr(json(`${dir}/automations.json`)?.runs), automations: {}, prs: obj(json(`${dir}/prs.json`)?.items) };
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
  // How many cards wait in the board's finish column.
  toTry(ws, now) {
    const had = this.cards.get(ws.id);
    if (had && this.reads.watcher && Math.abs(Date.now() - had.at) < AGAIN) return had.n;
    const finish = I.finishOf(ws.board), n = this.reads.cards.read(ws, now).filter((e) => e.waits && e.waits === finish).length;
    this.cards.set(ws.id, { at: Date.now(), n });
    return n;
  }

  // What the bell keeps: what was closed in it, what was read.
  store() { return this.file(`${this.home}/${NOTIF_FILE}`, parseStore, { read: {}, dismissed: {}, events: [] }); }
  // What waits for an answer, and the agents that finished unseen: for a phone's Needs you, and for its alerts (alerts.js).
  // on: the workspaces that are on, and nothing here looks at another one. now: what gate.look() said. byHand: how many specs of
  // each wait to be built by hand, which only Needs you counts.
  waiting(on, now = this.reads.gate.look()) {
    const { sessions, papers } = this.reads, gone = I.agentDismissals(this.store().dismissed);
    // Closed in the bell since it began to wait: it stays away. (The bell forgets its marks itself, but only in a window.)
    const closed = (s, ...keys) => keys.some((k) => gone[k] >= (s.since ?? 0));
    const waits = [], finished = [], byHand = {};
    for (const w of on) {
      for (const s of sessions.by.get(w.id) ?? []) {
        if ((s.state === "asks" || s.state === "error") && !closed(s, `agent:${s.id}:null:blocked`, `sub:${s.id}:blocked`, `sub:${s.id}:error`)) waits.push({ kind: "agent", ws: w.id, id: s.id, made: s.made, title: s.name, ...(s.line ? { line: s.line } : {}), ...(s.ask === "trust" ? { ask: s.ask } : {}), since: s.since });
        else if (s.state === "finished" && !closed(s, `agent:${s.id}:null:done`)) finished.push({ ws: w.id, id: s.id, made: s.made, name: s.name, since: s.since });
      }
      const p = papers.of(w, now, MAY_WAIT), row = (kind, r, more = {}) => waits.push({ kind, ws: w.id, id: r.id, title: r.title, since: r.since, ...more });
      byHand[w.id] = 0;
      for (const { r, hand } of p.specs) {
        if (r.group === "unreadable") continue;
        if (r.status === "proposed") { if (!r.asked) row("spec", r); } else if (r.status === "shaping" && r.unanswered) row("questions", r, { n: r.unanswered }); else if (r.status === "accepted" && hand) byHand[w.id]++;
      }
      for (const { r } of p.decisions) if (r.group !== "unreadable" && r.status === "proposed" && !r.asked) row("decision", r);
    }
    return { waits, finished, byHand };
  }

  features() { return this.file(`${this.home}/.herdr/settings.jsonc`, (t) => parseJsonc(t)?.features, {}); }
  // The bell's own rows of these workspaces: runs that failed or need the person, what waits to be allowed, pull requests. An
  // agent that asks by itself (in waits) stands there already, so its run isn't told a second time. ran: the runs and what waits
  // to be allowed once more, for the alerts (alertitems.js): whose each is, and never its text.
  bell(on, waits) {
    const { sessions } = this.reads, store = this.store(), gone = I.agentDismissals(store.dismissed), features = this.features();
    const ids = new Set(on.map((w) => w.id)), waiting = new Set(waits.map((w) => w.id));
    const { runs, automations, prs } = this.runner(), mine = runs.filter((r) => r && ids.has(r.ws));
    const agents = [...sessions.by].filter(([w]) => ids.has(w)).flatMap(([w, list]) => list.filter((s) => s.state).map((s) => ({ address: s.id, status: { asks: "blocked", works: "working", finished: "done" }[s.state] ?? "idle", tab: null, space: w, program: { name: s.name, key: s.app } })));
    const tabless = mine.map((r) => ({ ...r, tab: null })), ours = Object.fromEntries(Object.entries(prs).filter(([f, e]) => ids.has(e?.ws ?? /\/workspaces\/([^/]+)\/tasks\/[^/]+$/.exec(f)?.[1])));
    const defs = on.map((w) => ({ id: w.id, name: w.name, color: w.color, root: w.root })), items = buildItems({ agents, terminals: [], spaces: [], defs, assigned: Object.fromEntries(on.map((w) => [w.id, w.id])), runs: tabless, automations, prs: ours, store: { ...store, dismissed: gone, live: this.first }, features: { ...features, notifications: true } }), bell = I.bellSections(items, { runs: tabless, prs: ours });
    // A pull request's row has no time of its own: it waits since it was first seen here.
    this.first = Object.fromEntries(items.filter((x) => x.id.startsWith("prn:")).map((x) => [x.id, x.at]));
    const runOf = (x) => mine.find((r) => r.id === (x.runId ?? /^run:([^:]+)/.exec(x.key)?.[1])), here = (list) => list.filter((x) => ids.has(x.workspace));
    const blocked = here(bell.blocked.filter((x) => x.kind === "run" && !waiting.has(runOf(x)?.terminal))), allow = here(bell.allow);
    const ran = [...blocked, ...allow.map((x) => ({ ...x, status: "waiting" }))].map((x) => { const r = runOf(x); return { key: x.key, status: x.status, runId: r?.id ?? null, terminal: r?.terminal ?? null, times: r?.times ?? null, first: r?.first ?? (r?.times > 1 ? null : r?.at ?? null), ws: x.workspace, name: x.name, since: x.at ?? null }; });
    return { blocked, allow, prs: here(bell.prs), ran, runs: mine };
  }

  answer(on) {
    const { papers, engine, gate } = this.reads, now = gate.look(), board = this.features().board !== false, { waits, finished, byHand } = this.waiting(on, now), tries = {};
    for (const w of on) {
      const n = byHand[w.id] + (board ? this.toTry(w, now) : 0);
      if (n) tries[w.id] = n;
    }
    const bell = this.bell(on, waits), late = (a, b) => (b.since ?? 0) - (a.since ?? 0);
    const named = (list, make) => list.map((x) => ({ ws: x.workspace, ...make(x), since: x.at ?? null })).sort(late).slice(0, MOST);
    return {
      herdr: engine.state ?? "not-running", read: on.every((w) => papers.isRead(w.id)), waits: waits.sort(late), finished: finished.sort(late),
      rest: {
        runs: named(bell.blocked, (x) => ({ title: short(x.text, 160) })),
        allow: named(bell.allow, (x) => ({ title: short(x.bell.title, 160) })),
        prs: named(bell.prs, (x) => ({ title: short(x.title || x.card, 160), number: Number.isInteger(x.number) ? x.number : null, url: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(x.url ?? "") ? x.url : null, why: short(x.reason, 80) })),
        try: { n: Object.values(tries).reduce((a, b) => a + b, 0), ws: tries },
      },
    };
  }
}
