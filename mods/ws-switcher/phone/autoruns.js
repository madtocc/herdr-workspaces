// The automations of the workspaces that are on, and their runs: which of them a phone may have, what each of its rows says, and
// which are new. For the calls (autos.js), Needs you (needs.js) and what rings (alertitems.js), which all ask mine().
//
// Whoever runs automations publishes them (needs.js runner()): the background runner, else a window. While nobody runs them that list may
// be old, so then the files are read here, by the same parser (../autoread.js).
//
// An automation or a run of a workspace that's on, but in a folder of one that's off, or whose file is a link into one, isn't there: in no list, no count, no nudge. While it
// isn't known whose a folder is, it isn't there either, and whoever can wait waits for learn().

import fs from "node:fs";
import crypto from "node:crypto";
import { chainErrors, folderIn, loadAutomations, parseAutomation, runsAs, withGlobals } from "../autoread.js";
import { runWord, scriptStops } from "../autofacts.js";
import { terminalOf } from "../runfacts.js";
import { PAUSE_FILE, pausedNow, readPause } from "../pausefacts.js";
import { endedAt, seenOf } from "../putawayfacts.js";
import { hide } from "./chatwords.js";
import { maskShort } from "./secret.js";
import { convOf } from "./ties.js";

export const EACH = 25, ALL = 500;    // how many runs the Mac keeps (../autofacts.js pruneRuns)
const ROWS = 500;                     // automations in one answer
const YOUNG = 30000;                  // a terminal that isn't listed this soon after the start is still being made
const AGAIN = 60000;                  // where a folder really is, is looked up again
const NEW = ["done", "nothing", "failed", "timeout", "check", "unsaid", "closed", "waiting", "signin", "missed"]; // those that can be new
const NONE = ["queued", "check", "quiet", "skipped", "waiting", "signin", "missed", "closed"];                     // nothing ran, or nobody knows how long
export const OFF = { off: "automations" };
export const no = (why, more) => ({ is: "no", why, ...more });
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
// Words of the Mac's or an agent's, with dots for what looks like a key: all of it is masked before it's cut. line: in one.
export function told(text, most, line = true) {
  if (text === null || text === undefined) return null;
  const s = hide(String(text), maskShort).replace(line ? /[\p{Cc}\p{Zl}\p{Zp}\s]+/gu : /[^\P{Cc}\n\t]+/gu, " ").trim();
  return s ? (s.length > most ? `${s.slice(0, most - 1).replace(/[\ud800-\udbff]$/, "")}…` : s) : null;
}
// Newest first, by the time in its name: also of one that's gone by now that says where it stood.
const timeOf = (id) => Number(/^\d+/.exec(String(id))?.[0] ?? 0);
const newest = (a, b) => timeOf(b.id) - timeOf(a.id) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
// What would run, as one word: another one once anything of that is another. As the file or the published list has it.
export const seenSum = (a) => sha(runsAs(a));

export class AutoRuns {
  constructor({ reads, home, now = Date.now }) { Object.assign(this, { reads, home, now, real: new Map(), learning: new Set() }); }
  off() { return this.reads.needs.features().automations === false; }

  // --- whose they are ---

  // Whether a folder is none of a workspace that's off, by its name and by where it really is. undefined: that isn't known now. It's
  // looked up then, and whoever goes by it is told once it's known.
  clear(at, now) {
    const { homes } = this.reads;
    if (now.all.unsure || !homes.known(now.all)) return undefined;
    if (!at) return true;
    const had = this.real.get(at), of = now.all.find((d) => d.root === at); // where a root leads is known to homes.js already
    if (!of && !(had && Math.abs(this.now() - had.on) < AGAIN)) this.ask(at);
    if (homes.strays?.has(at) === false) this.ask(at);
    if ((!had && !of) || homes.strays?.has(at) === false) return undefined;
    return [at, had?.at ?? homes.about(of).real[at]].every((p) => {
      const o = p && homes.owner(p, now.all), own = p && homes.own(p, now.all); // own: in the folder of its settings
      return (!o || !now.isOff(o.id)) && (!own || now.on.some((d) => d.id === own));
    });
  }
  ask(at) {
    this.learning.add(at);
    this.soon ??= setTimeout(() => { this.soon = null; if (this.learning.size) this.learn().then(() => this.reads.moved()).catch(() => {}); }, 20);
    this.soon.unref?.();
  }
  // The runs that have a tab of their own, by their terminal and that tab: "<terminal> <tab>" -> the run, as whoever ran it wrote it down.
  // Also when nobody runs automations any more: a tab's id never comes back.
  tabs() {
    const list = this.memory().runs;
    if (Array.isArray(list) && list !== this.kept?.list) this.kept = { list, by: new Map(list.filter((r) => r?.terminal && r.tab && r.space).map((r) => [`${r.terminal} ${r.tab}`, r])) };
    return this.kept?.by ?? new Map();
  }
  // Until it's known whose the folders of their sessions are, for places.js.
  async see() {
    const tabs = this.tabs(), now = this.reads.gate.look();
    for (const t of this.reads.engine.terminals.values()) { const r = t.live && tabs.get(`${t.id} ${t.labels["herdr.tab"]}`); if (r) { this.clear(r.folder, now); this.clear(t.folder, now); } }
    if (this.learning.size) await this.learn();
  }
  async learn() {
    const { homes } = this.reads, all = [...this.learning];
    this.learning.clear();
    if (this.real.size > 2000) this.real.clear();
    for (const p of all) this.real.set(p, { at: (await homes.real(p)) ?? p, on: this.now() });
    if (all.length) await homes.strays?.see([...new Set(all.flatMap((p) => [p, this.real.get(p)?.at ?? p]))]);
  }
  // Of what somebody published: { automations: { ws: list }, runs }, only what a phone may have. on: the workspaces that are on.
  mine({ automations, runs }, on, now = this.reads.gate.look()) {
    const by = {}, folder = new Map(), hidden = new Set();
    for (const d of on) {
      by[d.id] = [];
      for (const a of automations?.[d.id] ?? []) {
        const at = folderIn(this.home, d, a.folder);
        folder.set(`${d.id}/${a.name}`, at);
        if (this.clear(at, now) && this.clear(a.file, now)) by[d.id].push(a); else hidden.add(`${d.id}/${a.name}`);
      }
    }
    const ids = new Set(on.map((d) => d.id)), root = new Map(on.map((d) => [d.id, d.root]));
    return { automations: by, hidden, runs: (runs ?? []).filter((r) => r && ids.has(r.ws) && typeof r.id === "string" && this.clear(r.folder || (folder.get(`${r.ws}/${r.name}`) ?? root.get(r.ws)), now)) };
  }

  // --- what there is ---

  runner() {
    const { needs, sessions } = this.reads, dir = `${this.home}/.herdr/runner`;
    return { on: needs.file(`${dir}/switch`, (t) => t.trim()) === "on", at: needs.file(`${dir}/alive`, JSON.parse)?.at ?? null, by: needs.alive() ? "runner" : sessions.windows().length ? "window" : "nobody" };
  }
  // The files of these workspaces as they are now, with what's allowed as the runner remembers it.
  async fromFiles(on) {
    const from = { readdir: async (at) => fs.readdirSync(at), read: async (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } } };
    const globals = await loadAutomations(from, `${this.home}/.herdr/automations`, "global"), out = {};
    for (const d of on) out[d.id] = chainErrors(withGlobals(await loadAutomations(from, `${d.dir}/automations`, "workspace"), globals, d.id)).map((a) => ({ ...a, ...this.allowed(d.id, a), next: null, warning: null }));
    return out;
  }
  // What the runner remembers, as it's on the disk: the background runner's or the window's, which keep it in one file.
  memory() { return this.reads.needs.file(`${this.home}/.herdr/runner/automations.json`, JSON.parse) ?? {}; }
  fileOf(ws, name, every) { return every ? `${this.home}/.herdr/automations/${name}.md` : `${this.reads.homes.root}/${ws}/automations/${name}.md`; }
  allowed(ws, a) {
    const m = this.memory(), k = `${a.scope === "global" ? "*" : ws}/${a.name}`;
    return { checkAllowed: !a.check || m.allowed?.[k] === a.check, scriptAllowed: a.run !== "shell" || m.allowedScripts?.[k] === a.body };
  }
  // One as its file has it at this moment, or null. At once, for what's compared right before a press.
  fromFile(d, name) {
    if (typeof name !== "string" || !name || name.length > 250 || name.includes("/") || name.startsWith(".")) return null;
    for (const [dir, scope] of [[`${d.dir}/automations`, "workspace"], [`${this.home}/.herdr/automations`, "global"]]) {
      let text;
      try { text = fs.readFileSync(`${dir}/${name}.md`, "utf8"); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") continue; throw e; }
      const a = parseAutomation(name, `${dir}/${name}.md`, text, scope);
      return { ...a, ...this.allowed(d.id, a), enabled: a.enabled && !(a.off ?? []).includes(d.id) };
    }
    return null;
  }
  // All that's there for these workspaces: { runner, automations, runs, of }. of(r): a run's automation, or null.
  async all(on) {
    const runner = this.runner(), { gate, homes, needs } = this.reads;
    for (let i = 0; ; i++) {
      const now = gate.look(), said = needs.runner(), have = { runs: said.runs, automations: runner.by === "nobody" ? await this.fromFiles(on) : said.automations }, mine = this.mine(have, on, now);
      if (i < 3 && (this.learning.size || !homes.known(now.all))) { await homes.settle(() => gate.look().all); await this.learn(); continue; }
      const by = new Map(on.flatMap((d) => mine.automations[d.id].map((a) => [`${d.id}/${a.name}`, a])));
      return { runner, automations: mine.automations, runs: mine.runs.sort(newest), of: (r) => by.get(`${r.ws}/${r.name}`) ?? null };
    }
  }

  // Until it's known whose the folders are of all that a runner published for these, for whoever asks mine() at once.
  async known(on) { for (let i = 0; i < 3; i++) { this.mine(this.reads.needs.runner(), on); if (!this.learning.size) return; await this.learn(); } }

  // --- hearing of a change ---

  // Each second, and only while a line follows: what the runner and the window write last, and what the engine says of the runs that
  // are open. Only when one of these moved the lists are made again, as a phone would get them, and only when they're others it's
  // told. That somebody looked, and the runner's sign of life, are no news.
  look() {
    const { gate, engine, needs } = this.reads;
    if (![...gate.watching].some((line) => gate.hears(line, "autos", null))) { this.was = null; return null; }
    const runner = this.runner(), at = (f) => { try { const s = fs.statSync(f); return `${s.ino} ${s.mtimeMs} ${s.size}`; } catch { return ""; } }, dir = `${this.home}/.herdr/runner`;
    const open = needs.runner().runs.filter((r) => r?.terminal && !r.closed).map((r) => { const t = engine.terminals.get(r.terminal); return [r.id, t?.live, t?.status?.state]; });
    const stamp = JSON.stringify([at(`${dir}/state.json`), at(`${dir}/automations.json`), at(`${needs.appHome}/shared.json`), runner.on, runner.by, open, runner.by === "nobody" && Math.floor(this.now() / 5000), gate.look().on.map((d) => [d.id, at(`${d.dir}/${PAUSE_FILE}`)])]);
    if (this.was?.stamp === stamp || this.telling) return this.telling;
    return (this.telling = (async () => {
      const { on } = gate.look(), all = await this.all(on), text = JSON.stringify([{ ...this.autos(on, all), runner: { on: runner.on, by: runner.by } }, all.runs.map((r) => [this.run(r, all.of(r), { state: null, read: {}, dismissed: [] }), r.logFile ?? null])]);
      if (this.was && this.was.text !== text) gate.nudge("autos");
      this.was = { stamp, text };
    })().catch((e) => this.reads.log("the automations:", String(e?.stack ?? e))).finally(() => { this.telling = null; }));
  }
  // Before the first answer to a line that follows: what comes from then on is news, not only what comes after the next look.
  async follows() { if (!this.was) await this.look(); }

  // --- what a row says ---

  own(r) {
    const t = r.terminal ? this.reads.engine.terminals.get(r.terminal) : null;
    return t?.live && terminalOf(r, [{ address: t.id, labels: t.labels }]) ? t : null;
  }
  word(r) {
    const t = this.own(r);
    return runWord(r, { agent: t?.status?.state || null, live: Boolean(t), young: this.now() - r.at < YOUNG && !r.closed, notifications: this.reads.needs.features().notifications !== false });
  }
  // marks: marks(), once for an answer.
  run(r, a, marks, most = 400) {
    const { state, also } = this.word(r), script = r.kind ? r.kind === "shell" : !r.terminal && a?.run === "shell", times = r.times > 1 ? r.times : 1;
    const goes = state === "running" || state === "asks" || NONE.includes(state) || (state === "failed" && r.status !== "started"), end = r.finishedAt ?? r.closed ?? r.turnDone;
    return {
      run: r.id, ws: r.ws, name: r.name, every: a?.scope === "global", kind: script ? "script" : "agent", state, also, at: r.at,
      took: goes ? null : r.durationMs ?? (end ? Math.max(0, end - r.at) : null), why: told(r.why, 400) ?? "", said: told(r.summary, most, most === 400), note: told(r.note, most, most === 400),
      times, first: times > 1 ? r.first ?? null : null, code: script && Number.isInteger(r.exitCode) ? r.exitCode : null, fresh: this.fresh(r, state, marks), ...this.over(r, a),
    };
  }
  // How one can be ended: stop: its session, which is closed like any other; cancel: it waits its turn; ends: when a script that runs in the
  // background is stopped by itself at the latest, because the Mac can't stop that one sooner.
  over(r, a) {
    const t = this.own(r);
    return { stop: t && this.reads.gate.may(t.id, t.made) ? { session: t.id, made: t.made } : null, cancel: r.status === "queued", ends: r.status === "running" && !t ? (r.began ?? r.at) + scriptStops(a?.timeoutMs) : null };
  }
  // What the person has looked at: in the bell, and by the mark that the Automations screen and phones share.
  marks(runs) { const { needs } = this.reads, { read, dismissed } = needs.counted(runs); return { state: needs.away.state(), read, dismissed: Object.keys(dismissed) }; }
  fresh(r, state, { state: seen, read, dismissed }) {
    const at = seenOf(seen, r.ws), key = `run:${r.id}`, t = this.own(r);
    if (at === null || !NEW.includes(state) || endedAt(r) <= at) return false;
    if (Object.hasOwn(read, key) || dismissed.some((k) => k === key || k.startsWith(`${key}:`))) return false;
    const looked = Number(t?.labels["herdr.seen"] ?? NaN);
    return !(t && looked >= t.turn && t.turn > 0); // its session was looked at since
  }

  whoOf(d, a) { return { name: String(a.agent || (d.board && typeof d.board === "object" && d.board.agent) || "claude"), model: a.model ?? null }; }
  auto(d, a, { runner, runs }) {
    const script = a.run === "shell", last = runs.find((r) => r.ws === d.id && r.name === a.name), waits = [...(a.check && a.checkAllowed === false ? ["check"] : []), ...(script && a.scriptAllowed === false ? ["script"] : [])];
    const first = script ? null : String(a.body ?? "").split("\n").find((l) => l.trim());
    return {
      ws: d.id, name: a.name, every: a.scope === "global", what: told(a.description || first, 300) ?? "", when: told(a.summary, 300) ?? "", next: runner.by === "nobody" || !a.enabled ? null : a.next ?? null, on: a.enabled !== false, waits,
      kind: script ? "script" : "agent", who: script ? null : this.whoOf(d, a), trouble: told(a.error ?? a.warning, 300),
      last: last ? { run: last.id, state: this.word(last).state, at: last.at } : null, takes: a.trigger?.kind === "link" || /\{\{\s*text\s*\}\}/.test(a.body ?? "") ? "asks" : "may", sign: !script, seen: seenSum(a),
    };
  }
  autos(on, all) {
    const list = this.reads.homes.listed(on).map((w) => on.find((d) => d.id === w.id)).filter(Boolean).flatMap((d) => [...all.automations[d.id]].sort((a, b) => (a.name < b.name ? -1 : 1)).map((a) => [d, a]));
    return { runner: all.runner, workspaces: this.reads.homes.listed(on).map((w) => ({ ws: w.id, paused: this.paused(on.find((d) => d.id === w.id)) })), list: list.slice(0, ROWS).map(([d, a]) => this.auto(d, a, all)), more: Math.max(0, list.length - ROWS) };
  }
  paused(d) {
    const p = this.reads.needs.file(`${d.dir}/${PAUSE_FILE}`, readPause);
    return pausedNow(p, this.now()) ? { until: p.until ?? null } : null;
  }
  // name: of one automation. before: the last row's `run`, which may be gone by now: the time in its name says where it stood.
  page(all, { name, before, most }) {
    const marks = this.marks(all.runs), n = Number.isInteger(most) && most > 0 ? Math.min(most, 100) : 50, runs = typeof name === "string" ? all.runs.filter((r) => r.name === name) : all.runs;
    const rows = typeof before === "string" ? runs.filter((r) => newest({ id: before }, r) < 0) : runs;
    return { count: runs.length, fresh: runs.filter((r) => this.fresh(r, this.word(r).state, marks)).length, list: rows.slice(0, n).map((r) => this.run(r, all.of(r), marks)), more: rows.length > n, kept: { each: EACH, all: ALL } };
  }

  // Its session while that's there, else its conversation, when this phone may have it. A script's: only its tab.
  async opens(r) {
    const { gate, ties, ready } = this.reads, t = this.own(r);
    if (t && gate.may(t.id, t.made)) return { session: t.id, made: t.made };
    if (r.kind === "shell") return null;
    for (let i = 0; i < 5; i++) {
      const all = ties.all(), conv = convOf(r) ?? [...(ties.who?.by ?? [])].find(([, b]) => b?.run === r.id && b.ws === r.ws)?.[0] ?? null, may = conv ? ties.may(conv) : all && null;
      if (may !== undefined) return may ? { conv } : null;
      await ready.call(this.reads);
    }
    return null;
  }
}
