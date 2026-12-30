// What Build slices… would do with a spec's card, for a phone: which slices can be built, which come along, in which order, who builds them
// and the message that one agent gets. The rules are the board's own, all of them: the plan (boardplan.js planOf), the ticks (buildfacts.js
// checksToggle, checkedPlan), the words (buildMessage), who builds (buildSourceFrom). Here is only what they're fed, and what of it a phone
// is told. cardstarts.js asks for it, for the page and for the start alike.
//
// Where the board's dialog goes by the cards alone when the spec can't be read, nothing is planned here.
//
// The signed text names the slices that are built, but not which of them the person ticked, and the message says of the others why they
// came along. So a start looks for the ticks that make exactly these slices and exactly the message that was signed.

import { agentFor } from "./boardrows.js";
import { short } from "./homes.js";
import { sameAgent } from "./engine.js";
import { Wire } from "./wire.js";
import { boardOf, planOf, offersBuild, markGoneBranches } from "../boardplan.js";
import { buildKindOf, mainSpecOf, buildMessage, buildSourceFrom, buildOwn, checksStart, checksToggle, checkedPlan, rowTitle, styleOf, styleApplies, colLabel, andList } from "../buildfacts.js";
import { terminalFits } from "../slicetable.js";
import { specGate } from "../shapefacts.js";
import { programAt } from "../skipfacts.js";

const MOST = 50;   // slices a signed text can name
const NAME = /^[A-Z0-9][A-Z0-9._-]{0,19}$/; // and how each has to look there (startsigned.js)
const FREE = 10;   // of so many that others wait for each may be ticked or have come along: the ways are gone through
const low = (v) => String(v ?? "").trim().toLowerCase();
const named = (v) => String(v ?? "").trim().toUpperCase();
const keysOf = (plan) => plan.build.map((x) => x.key);

// Whether Start on this card builds slices: its table's rows, or the slice cards under it.
export const buildsSlices = (card, cards) => buildKindOf(card, cards) === "slices";
// The card as its spec is looked up: with slice cards under it, the spec most of them name.
export const withSpec = (card, cards) => (card.rows?.length && String(card.spec ?? "").trim() ? card : { ...card, spec: mainSpecOf(card, cards) || card.spec });

// The slices that others of these wait for: they may be ticked, or only have come along.
function waited(plan, keys) {
  const its = plan.build.filter((x) => keys.includes(x.key)), waits = new Set(its.flatMap((x) => (x.after ?? []).map(low).filter((a) => a !== low(x.slice))));
  return its.filter((x) => waits.has(low(x.slice))).map((x) => x.key);
}
// Every set of ticks that builds exactly these, all of them ticked first.
function* ticksFor(plan, keys) {
  const free = waited(plan, keys), want = [...keys].sort().join("\n"), ways = free.length > FREE ? 1 : 2 ** free.length;
  for (let left = 0; left < ways; left++) {
    const on = keys.filter((k) => { const i = free.indexOf(k); return i < 0 || !(left & (1 << i)); });
    if (keysOf(checkedPlan(plan, { on, dropped: {} })).sort().join("\n") === want) yield { on, dropped: {} };
  }
}

export class CardBuilds {
  // cards: cardstarts.js.
  constructor(cards) { this.cards = cards; }

  // As cardstarts.js plan() answers. card: with its spec, info: as startcard.js takes it (null: none, or Specs is off here). on, tap: what's ticked and what was tapped, by the
  // slices' names. build: those of a signed text, in their order, fits(text, seen): whether that's its message, by what was seen with it; then the ticks are looked for.
  async plan({ ws: its, s, ctx }, name, card, info, { on, tap, build = null, fits = () => true, seen, fresh, look }) {
    const way = await this.folder(its), ws = this.def(its); // first: from then on what's in its folders is known
    const { cards } = this, { reads, starts, home } = cards, exec = (cmd, args) => cards.exec(cmd, args), b = boardOf(ws), tasks = s.cards;
    for (const t of tasks) if (t === card || low(t.parent) === low(card.id)) await look.mark(t.file);
    const status = await cards.status(ws.id, fresh), specsOn = specGate(status).on, spec = specsOn && info?.state === "found" ? info : null;
    const who = await this.agents(ctx.who, card), raw = planOf(ws, card, tasks, spec, who.live, who.all, {}, home);
    if (raw.build.length > MOST || raw.build.some((x) => !NAME.test(named(x.slice)))) return { state: "no", why: "slices" }; // no signed text could name them
    const plan = await markGoneBranches(ws, raw, exec), offers = offersBuild(plan), at = { card: name, kind: "build" };
    const rows = async (ticks) => this.rows(card, plan, ticks, build ? null : who.all);
    // The card's own agent: that one has all of its slices. Those of single slices are in the plan.
    let held = await cards.held(ws, name, { ...card, rows: null }, ctx.who);
    if (!held && !offers) {
      const busy = plan.busy.some((x) => x.agent) ? agentFor({ ...card, terminal: null }, ctx.who) : null;
      if (busy) held = { open: busy.session ? cards.open(busy.session, busy.made) : null, starting: null };
      else if (!plan.busy.length) return { state: "no", why: "none", ...at, slices: await rows(null) };
      else if (reads.gate.running()) return { state: "no", why: "flight", said: inFlight(plan.busy, b), ...at, slices: await rows(null) };
    }
    if (build && !offers) return { state: "no", why: "none" };

    const style = styleOf(status.buildStyle), trees = await cards.starter.worktreeRoot();
    const words = (p) => buildMessage(p, { finish: colLabel(b.finish), workspace: ws.name, home, specsOn: Boolean(spec), worktrees: trees, style });
    let ticks = this.ticks(plan, on, tap), shown = checkedPlan(plan, offers ? ticks : { on: [] }), text = null;
    if (build) {
      const keys = build.map((x) => plan.build.find((r) => named(r.slice) === x)?.key);
      let found = null;
      if (keys.every(Boolean)) for (const t of ticksFor(plan, keys)) { const p = checkedPlan(plan, t); if (fits(text = words(p), seen(text))) { found = p; break; } }
      // Another order, one more, one less, or other words: not what was signed.
      if (!found || found.build.map((x) => named(x.slice)).join() !== build.join()) return { state: "no", why: "changed" };
      shown = found;
    } else if (shown.count) {
      if (waited(plan, keysOf(shown)).length > FREE) shown = checkedPlan(plan, ticks = { on: keysOf(shown), dropped: {} }); // too many ways to look for: said as if all were ticked
      text = words(shown);
    }
    if (text !== null && Buffer.byteLength(text) > cards.longest) return { state: "no", why: "long" };

    const all = way.at ? (await starts.all(ws, way.at.at, look)).filter((x) => x.row.task !== "after") : [];
    if (!reads.gate.look().on.some((d) => d.id === ws.id)) throw cards.off();
    return {
      ...at, held, ways: [way], way, who: all, ...await this.picks(ws, all, status, look), text, seen, task: card,
      slices: await rows(offers ? shown : null), build: shown.build.map((x) => named(x.slice)), style: shown.count && styleApplies(shown) ? style : null,
    };
  }
  // The dialog's state for what a phone sends: all of them when it says nothing.
  ticks(plan, on, tap) {
    const key = (v) => plan.build.find((x) => low(x.slice) === low(v))?.key, given = Array.isArray(on);
    const was = given ? { on: keysOf(plan).filter((k) => on.some((v) => key(v) === k)), dropped: {} } : checksStart(plan), at = tap === undefined ? null : key(tap);
    return at ? checksToggle(was, plan, at) : was;
  }

  // --- what a phone is told of each ---

  // Every slice in the spec's order. shown: the plan as it's ticked, or null when nothing can be. terminals: null leaves out when one ended.
  async rows(card, plan, shown, terminals) {
    const out = new Set(plan.out), can = new Map(plan.build.map((x) => [x.key, x])), ticked = new Map((shown?.checkRows ?? []).map((x) => [x.key, x])), seen = new Set(), of = new Map();
    const all = [...plan.build, ...plan.out].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || out.has(a) - out.has(b)).filter((x) => !seen.has(low(x.slice)) && seen.add(low(x.slice)));
    for (const x of all) of.set(low(x.slice), named(x.slice));
    // Nothing can be built beside these, so none may be ticked: said as the Mac says it of a slice beside a stalled one.
    const busy = plan.busy.map((x) => named(x.slice)), flies = shown || !busy.length ? null : `${andList(busy)} ${busy.length === 1 ? "is" : "are"} still in flight, so it isn't this build's`;
    const stands = (x) => (card.rows ?? []).find((r) => low(r.slice) === low(x.slice)), text = (v, n) => short(v, n) || null;
    return Promise.all(all.map(async (x) => {
      const free = can.has(x.key) && !out.has(x), buildable = free && Boolean(shown), row = ticked.get(x.key), on = buildable && Boolean(row?.checked);
      const off = shown && buildable && !on ? (x.after ?? []).find((a) => { const w = shown.checkRows.find((r) => low(r.slice) === low(a)); return w && w.key !== x.key && !w.checked; }) : null;
      return {
        slice: named(x.slice), title: short(rowTitle(x).slice(String(x.slice).length), 200), repo: text(x.repo, 80), can: buildable, on, after: (x.after ?? []).map((a) => of.get(low(a)) ?? named(a)),
        with: on ? (row.addedFor ?? []).map(named) : [], without: off ? of.get(low(off)) ?? named(off) : null, said: buildable ? null : text(free ? flies : x.why, 300),
        stalled: Boolean(x.stalled), ended: x.stalled && terminals ? await this.ended(stands(x)) : null, branch: text(stands(x)?.branch, 200),
      };
    }));
  }
  // When the agent of a row ended, while the engine still knows that terminal and it's the row's own.
  async ended(row) {
    const id = String(row?.terminal ?? "").trim();
    if (!id || !this.cards.reads.gate.running()) return null;
    const wire = new Wire(this.cards.reads.engine.socket() ?? "");
    try {
      const t = await (await wire.connect()).call("terminal.get", { terminal: id }, (r) => r);
      return Number.isFinite(t?.finished_ms) && terminalFits(row.started, t.created_ms) ? t.finished_ms : null;
    } catch { return null; } finally { wire.close(); }
  }

  // --- what the plan is fed ---

  // The terminals as planOf() takes them, with the agents' names as the window has them. One that stands in a workspace that's off counts as
  // at work, without its name: a phone isn't told that it ended.
  async agents(who, card) {
    const { engine } = this.cards.reads, list = this.cards.starts.window()["new-menu.agents"]?.[""], known = (Array.isArray(list) ? list : []).filter((a) => Array.isArray(a?.run) && a.name);
    const program = (run) => String(run[programAt(run)] ?? "").split("/").pop();
    const nameOf = (t) => { const app = t?.coder ?? t?.status?.app ?? ""; return known.find((a) => sameAgent(program(a.run), app) || a.key === app)?.name ?? NAMES[app] ?? (app || t?.program || "An agent"); };
    const all = new Map(who.terminals.map((t) => [t.address, { ...t, program: { name: nameOf(engine.terminals.get(t.address)) } }]));
    for (const id of [card.terminal, ...(card.rows ?? []).map((r) => r.terminal)]) { const t = id && who.away?.(String(id).trim()); if (t) all.set(t.address, { ...t, program: { name: "An agent" } }); }
    // To planOf() an empty list is a window that wasn't told yet. The engine's own is empty when nothing runs.
    if (!all.size && who.known) all.set("", { address: "", state: "finished" });
    return { all: [...all.values()], live: [...all.values()].filter((t) => t.state === "live") };
  }
  // A workspace as the board's rules take it: a phone's has its folders by other names (homes.js).
  def(ws) { const { children, real, own } = this.cards.reads.homes.about(ws); return { ...ws, folders: own && !ws.listed.length ? [ws.root] : ws.listed, children, real }; }
  // The workspace's own folder: the one that builds makes its worktrees itself.
  async folder(ws) {
    const { places, reading } = await this.cards.starts.folders(ws);
    if (reading) throw this.cards.busy();
    const p = await this.cards.place(ws, ws.root, places);
    return { way: "folder", at: p.no ? null : p, place: p.key ?? null, name: p.name ?? null, branch: p.no ? null : await this.cards.branch(p.at), there: false, script: null, no: p.no ?? null, tree: null };
  }
  // Who builds here by the Mac's setting: { pick, named }. One that isn't here, or that's set to run on another program than its own, is
  // only named. Nothing that's picked on a phone is kept as that setting.
  async picks(ws, who, status, look) {
    const { starts, home } = this.cards, file = `${home}/.herdr/settings.jsonc`, settingsText = (await look.needs(file)) ?? null;
    const presets = await starts.presets(ws, look), agents = (await starts.agents(starts.window(), look)).map((a) => ({ ...a, installed: true }));
    const src = buildSourceFrom({ settingsText, status, presets, agents });
    if (src.unread) throw this.cards.busy();
    // The one that's set, when it can't be the one that starts.
    const set = src.why && src.why !== "broken" ? src.shown : src.def && src.from === "default" && (src.def !== src.shown || src.defWhy) ? src.def : null;
    const id = set ?? src.start, run = src.startRun, [kind, word] = [id?.slice(0, id.indexOf(":")), id?.slice(id.indexOf(":") + 1)];
    const said = { pick: null, named: id ? short(word, 296) : null };
    if (!id || set || (run.on && run.on !== buildOwn(id, presets, agents).agent)) return said;
    const row = (kind === "agent" ? ["agent"] : ["own", "every"]).map((of) => who.find((x) => x.row.who === `${of} ${word}`)).find(Boolean)?.row;
    if (!row) return said;
    const as = (v, now, list) => (v && (v === now || list.includes(v)) ? v : now);
    return { pick: { who: row.who, model: as(run.model, row.model, row.models), effort: as(run.effort, row.effort, row.efforts) }, named: null };
  }
}
const NAMES = { claude: "Claude Code", "claude-code": "Claude Code", codex: "Codex", agy: "Antigravity", antigravity: "Antigravity", pi: "Pi" };

// "S2 is in Review: it's merged first." busy: the plan's.
export function inFlight(busy, { columns, finish }) {
  const by = new Map();
  for (const x of busy) by.set(x.column, [...by.get(x.column) ?? [], named(x.slice)]);
  const last = busy.every((x) => columns.indexOf(x.column) >= columns.indexOf(finish)), one = busy.length === 1;
  return `${andList([...by].map(([col, all]) => `${andList(all)} ${all.length === 1 ? "is" : "are"} in ${colLabel(col ?? "")}`))}: ${one ? "it's" : "they're"} ${last ? "merged" : "finished"} first.`;
}
