// The page before Start on a task of the assistant's (`task_start`), and the same page again for the Start itself, so what's shown
// and what's compared with a signed text can't be two things. Nothing is started or written here: tasks.js hands it to whoever
// runs the checks, and assistwork.js looks at all of it once more there.
//
//   task_start { task, ws?, project?, who?, branch?, with?, without?, follow? }
//     project: a folder's key, or null for the workspace's own. with, without: ids of connectors switched on and off by the person.
//     { state: ready | reading | no | gone, why, n, rev, ws, project, place, spaces, who, pick, branch, uses, text, odd, sum, seen, again, face, runner, limit }
//     place: the key of the folder it starts in, as it's signed. why, with `no`: state, place, closed, folder, missing (the workspace
//     has no agent), limit, nobody. odd: how many signs that nobody sees are in `text`, as auto_page counts them.
//
// The rules are the Mac's own: where a task goes and what its agent is told are assistfacts.js's, its connectors usesfacts.js's, and
// which presets there are and whether they ask is starts.js's. Which account a preset starts on only its taker can tell: it's asked
// (task-look), and reads the list of connectors into the assistant's own folder when that's old.

import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { agentFor, againView, branchOf, connsPath, presetMark, onlySeen, refKey, START_MAX, startText, unseenIn } from "../assistfacts.js";
import { blindNow, blindOf, cleanPicks, connectorsOf, emptyConns, folderMark, listStale, NOTES, parseConns, reading, shownOf, toolsStale, TOOLS_RUN_MS, viewOf, withPick } from "../usesfacts.js";
import { redact } from "../alwaysfacts.js";
import { limitOf, placesOf, spacesOf } from "../alwaysphone.js";
import { usesSum } from "../actsigned.js";
import { ask, told } from "./disk.js";
import { gitPath } from "./git.js";
import { Look } from "./starts.js";
import { no as stop } from "./homes.js";

const LOOKED = 120000;  // how long what its taker said of a preset's account is good for
const AGAIN = 10000;    // and how long it is when nothing came
const MOST = 60000;     // the longest a page is `reading` for its connectors: then they can't be told
const TAKEN = 20000;    // ms for that ask to be taken
const GIT = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 200) : []);
const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";

export class TaskStart {
  // from: alwaysreads.js. asker(a): the asks of this agent's folder. most: MOST, for a test.
  constructor({ reads, from, starts, home, asker, most = MOST, log = () => {} }) { Object.assign(this, { reads, from, starts, home, asker, most, log, looks: new Map(), waits: new Map() }); }

  // { page, its }: its is what the page stands on, for the Start; null when it can't be started so. go: for the Start itself, which
  // takes a list that has got old since, as its taker reads it anew.
  async page(phone, args, { line = null, go = false } = {}) {
    await this.from.settle();
    for (let i = 0; ; i++) {
      const { a } = this.from.who();
      if (!a) throw stop("not_there");
      const row = this.from.row(a, args.task, this.from.world());
      if (!row) return { page: { state: "gone" }, its: null };
      const got = await this.made(phone, a, row, args, { line, go }), now = this.from.row(a, args.task, this.from.world());
      if (!now) return { page: { state: "gone" }, its: null };
      if ((now.rev === row.rev && now.body === row.body) || i >= 2) return got;
    }
  }
  async made(phone, a, row, args, { line, go }) {
    const w = this.from.world(), body = this.from.body(a, row), assistant = this.from.assistant();
    if (!body) throw stop("busy");
    const to = await this.where(row, args, w, assistant), def = to.def, look = new Look();
    const all = to.folder ? (await this.starts.all(def, to.folder, look)).filter((x) => x.preset) : [], picked = args.who == null ? null : all.find((x) => x.row.who === args.who);
    // One that was picked and isn't there any more is none: another one is never put in its place.
    const first = args.who == null ? agentFor(row.kind, all.map((x) => x.preset.name), row.kind === "code" ? def?.board?.agent : null) : null, it = picked ?? all.find((x) => x.preset.name === first) ?? null;
    const board = this.reads.features()?.board !== false, git = to.folder && board ? await this.inGit(to.folder) : false;
    const branch = to.folder ? branchOf({ kind: row.kind, board, git, picked: typeof args.branch === "boolean" ? args.branch : null, name: def.name, place: base(to.folder) }) : { can: false, on: false, why: null };
    const limit = limitOf(a, this.from.state(a), Date.now()), runner = this.from.runner(), free = ["suggested", "needs"].includes(row.state);
    const no = !free ? "state" : to.why ?? (!it ? "missing" : limit.used >= limit.of ? "limit" : runner.by === "nobody" ? "nobody" : null);
    // What the person switched on this task's card before stands only where it was: another folder is another list.
    const picks = to.same ? cleanPicks(body.uses) : {}, accounts = it ? (await look.text(`${this.home}/.herdr/accounts.json`)) ?? "" : "";
    const uses = it && no !== "state" && no !== "nobody" ? await this.uses(phone, a, { to, it, accounts, picks, uses: assistant.uses, on: ids(args.with), off: ids(args.without) }, { line, go }) : { wait: false, known: false, items: null, blind: [], picks };
    const text = redact((row.run ? body.start : null) ?? startText(row, body)), on = uses.items?.filter((c) => c.on).map((c) => c.id) ?? [];
    const g = body.again, was = againView(row, body) && g?.key === refKey(row.refs[0]) ? g.state : null, again = was === "gone" ? { is: "deleted", text: null } : was === "edited" ? { is: "edited", text: redact(onlySeen(g.text)) } : null;
    const seen = it && !uses.wait ? sha(JSON.stringify([a.ws, a.id, a.gen, row.id, row.rev, to.ws, to.place, it.row.who, it.row.sum, it.row.asks, branch.on, uses.known, uses.items?.map((c) => [c.id, c.name, c.on, c.rules]) ?? null, uses.blind])) : null;
    const page = {
      state: no ? "no" : uses.wait ? "reading" : "ready", ...(no && { why: no }), rev: row.rev, ws: to.ws, project: to.project, place: to.place ?? null, spaces: spacesOf(assistant, w),
      who: all.map((x) => ({ who: x.row.who, name: x.row.name, program: x.row.app, sum: x.row.sum, asks: x.row.asks, sign: x.row.sign })), pick: it?.row.who ?? null, branch: { can: branch.can, on: branch.on, why: branch.why },
      uses: { known: uses.known, list: (uses.items ?? []).map((c) => ({ id: c.id, name: redact(c.name), on: c.on, writes: c.read, why: whyOf(c, uses.blind) })) },
      text, odd: unseenIn(text), sum: sha(text), seen, again, face: this.reads.settings.face(phone) !== false, runner, limit,
    };
    const { runner: r, ...rest } = page, its = it && { a, row, to, it, accounts, branch: branch.on, uses, on, look, asks: it.row.asks };
    return { page: { state: page.state, n: sha(JSON.stringify([rest, r.on, r.by])).slice(0, 16), ...page }, its };
  }

  // Where it would start: { ws, project, place, folder, def, same } or { why }. same: where the task is by itself.
  async where(row, args, w, assistant) {
    const ws = args.ws ?? row.ws, none = { ws: null, project: null, folder: null };
    if (!ws || !w.on(ws)) return { ...none, why: "place" };
    if (assistant.spaces?.[ws]?.off) return { ...none, ws, why: "closed" };
    const def = w.look.on.find((d) => d.id === ws), its = w.defs.find((d) => d.id === ws), at = { ws, project: null, folder: null, def };
    if (!its) return { ...at, why: "folder" };
    const projects = placesOf(assistant, w).find((p) => p.ws === ws)?.projects ?? [], shut = (f) => { const of = w.owner(f); return of !== null && !w.on(of); };
    const own = row.ws === ws && row.project ? projects.find((p) => p.folder === row.project || p.name === row.project) ?? its.folders.filter((f) => f === row.project).map((folder) => ({ folder, key: w.key(ws, folder) }))[0] : null;
    const asked = args.project !== undefined ? args.project : args.ws === undefined || args.ws === row.ws ? (row.project ? own?.key ?? "" : null) : null;
    const p = asked === null ? null : asked === own?.key ? own : projects.find((x) => x.key === asked) ?? undefined, folder = p === null ? its.root || its.folders[0] : p?.folder;
    if (!folder || shut(folder)) return { ...at, project: p?.key ?? null, why: "folder" };
    const there = await told(ask("stat", folder));
    if (there === undefined) throw stop("busy");
    const key = w.key(ws, folder);
    return { ...at, project: p?.key ?? null, place: key, ...(there?.isDirectory() ? { folder } : { why: "folder" }), same: ws === row.ws && (p?.key ?? null) === (row.project ? own?.key ?? null : null) };
  }
  async inGit(folder) {
    const git = await gitPath();
    return git ? new Promise((done) => execFile(git, [...GIT, "-C", folder, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { timeout: 15000, killSignal: "SIGKILL", env: { HOME: this.home, LC_ALL: "C", PATH: `${path.dirname(git)}:/usr/bin:/bin` } }, (e) => done(!e))) : false;
  }

  // --- its connectors ---

  // { wait, known, items, blind, picks }: known: false: they can't be told, and its agent starts without any. items: as they're
  // shown, null when it has none or they can't be told. blind: those on that it won't get.
  async uses(phone, a, q, { line, go }) {
    const { to, it, accounts } = q, key = JSON.stringify([a.ws, a.id, a.gen, to.ws, to.folder, it.row.who, it.row.sum, folderMark(accounts)]), asked = { workspace: to.ws, project: to.project ? to.folder : null, preset: it.preset.name };
    let e = this.looks.get(key);
    const old = (x) => !x.job && Date.now() - x.first > (x.said ? LOOKED : AGAIN);
    if (!e || old(e) || (!go && e.fresh && listStale(this.list(a, e)))) { this.looks.delete(key); this.looks.set(key, (e = this.look(phone, a, asked))); if (this.looks.size > 50) this.looks.delete(this.looks.keys().next().value); }
    if (go && e.job) await e.job;
    let v = this.view(a, e, q, go);
    if (v.tools && !e.tools) { e.tools = true; this.send(phone, a, { ...asked, tools: true }).catch(() => {}); }
    if (v.wait && line) this.waits.set(line, () => this.view(a, e, q, false).wait);
    return v;
  }
  look(phone, a, asked) {
    const e = { first: Date.now(), said: null, fresh: false, tools: false };
    e.job = this.send(phone, a, { ...asked, tools: false }).then((said) => { e.said = said; }, (x) => this.log("the connectors of an agent:", String(x?.message ?? x).slice(0, 300))).finally(() => { e.job = null; });
    return e;
  }
  // What the taker says of the account: { claude, account, key }, or null. It's no press: its number is one of the Mac's part's own.
  async send(phone, a, asked) {
    const asker = this.asker(a), id = { phone: phone.id, act: crypto.randomBytes(8).toString("hex") };
    try {
      asker.send(id, { do: "task-look", agent: { ws: a.ws, id: a.id, gen: a.gen }, asked }, TAKEN);
      const s = await asker.end(id);
      return s.is === "in" ? { claude: s.claude === true, account: s.account ?? null, key: typeof s.key === "string" ? s.key : null } : null;
    } finally { asker.clear(id); }
  }
  list(a, e) { const f = this.reads.needs.file(connsPath(this.home, a), parseConns, emptyConns()); return e.said?.key && Object.hasOwn(f.accounts, e.said.key) ? f.accounts[e.said.key] : null; }
  view(a, e, { picks: before, uses, on, off }, go) {
    const now = Date.now(), late = now - e.first > this.most, unknown = { wait: false, known: false, items: null, blind: [], picks: before };
    if (!e.said) return e.job && !late ? { ...unknown, wait: true } : unknown;
    if (!e.said.claude) return { ...unknown, known: true, none: true };
    if (!e.said.key) return unknown;
    const x = this.list(a, e);
    if (!x?.servers || (listStale(x, now) && !go)) return (x?.failed >= e.first && !reading(x, now)) || late ? unknown : { ...unknown, wait: true };
    e.fresh = true;
    const known = connectorsOf(x.servers);
    let picks = before;
    for (const [list, is] of [[on, true], [off, false]]) for (const id of list) if (known.some((c) => c.id === id)) picks = withPick(picks, uses, id, is);
    const items = viewOf(known, uses, picks), reads = items.some((c) => c.read && c.on), its = { wait: false, known: true, items, picks, blind: blindNow(items, x.tools, now) };
    if (!reads || go) return { ...its, ...(reads && !x.tools && { blind: blindOf(items, null) }) };
    // One that can only be read with is on: whether its tools can be read is said before Start.
    if (reading(x.tools, now, TOOLS_RUN_MS) || toolsStale(x, now)) return late ? { ...its, blind: blindOf(items, x.tools?.names) } : { ...its, wait: true, tools: !reading(x.tools, now, TOOLS_RUN_MS) };
    return its;
  }
  // Each second: whoever waits for a page hears that it can be asked for again.
  heard() {
    for (const [line, waits] of this.waits) {
      if (!line.over && waits()) continue;
      this.waits.delete(line);
      if (!line.over) this.reads.gate.nudge("always", null, line);
    }
  }

  // --- the Start itself ---

  // What a signed Start asks for, held against the page as it is at this moment: { asked, row } for whoever does it, or { why }.
  // told: what its agent is told, when the person changed it.
  async asked(phone, p, { rev, told: words, with: on, without }) {
    if (words !== undefined && words !== null) {
      if (typeof words !== "string" || !words.isWellFormed() || words.includes("\0") || !words.trim()) return { why: "text" };
      if (words.length > START_MAX) return { why: "long" };
      if (sha(words) !== p.told) return { why: "text" };
    }
    const { page, its } = await this.page(phone, this.argsOf(p, { with: on, without }), { go: true });
    if (page.state === "gone") return { why: "gone" };
    if (page.rev !== rev) return { why: "changed" };
    if (page.state !== "ready") return { why: page.why && page.why !== "missing" ? page.why : "changed" };
    const uses = !page.uses.known ? "unknown" : usesSum(its.on), text = words ?? page.text;
    const same = page.seen === p.seen && `${page.ws} ${page.place}` === p.place && page.pick === p.who && its.it.row.sum === p.sum && page.branch.on === (p.branch === "own") && its.asks === p.asks && uses === p.uses && sha(text) === p.told;
    const config = same ? await its.it.config() : null;
    if (!same || !its.look.same()) return { why: "changed" };
    return { row: its.row, name: its.it.row.name, asked: {
      workspace: page.ws, project: page.project ? its.to.folder : null, branch: page.branch.on, preset: its.it.preset.name, mark: presetMark(its.it.preset), text,
      uses: its.uses.none ? null : { shown: its.uses.items ? shownOf(its.uses.items) : null, without: its.uses.blind, picks: its.uses.picks },
      asks: its.asks, config: config === undefined ? false : config, accounts: folderMark(its.accounts),
    } };
  }
  // The page a signed Start was made on.
  argsOf(p, more) { const [ws, place] = p.place.split(" "), task = p.item.split(" ")[2]; return { task, ws, project: this.projectOf(ws, place), who: p.who, branch: p.branch === "own", ...more }; }
  projectOf(ws, place) {
    const w = this.from.world(), d = w.defs.find((x) => x.id === ws), own = d?.root || d?.folders[0];
    return own && w.key(ws, own) === place ? null : place;
  }
}
const whyOf = (c, blind) => [blind.includes(c.id) ? "It couldn't be read, so its agent starts without it" : c.read ? (c.on ? "It can only read" : "When on, it can only read") : null, NOTES[c.state]].filter(Boolean).join(" · ") || null;
