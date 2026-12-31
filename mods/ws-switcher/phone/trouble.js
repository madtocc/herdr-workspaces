// Who has a trouble in hand, for a phone: a pull request's failing checks, or a checkout whose pull was refused. By the one record that Herdr's
// window writes too (handbook.js), and by who is at work there without one.
//
//   await trouble.hand(ws, phone, { pr, at, card })   Hand { who, kinds, session?, state, since, from }, or null: nobody has it
//     pr: "<host>/<owner>/<name>#<n>", or a list of what it's called (prs.js itemsOf). at: the folder of the checkout that its branch lies in, or that's looked at. card: the card's
//     number, when one names it. Each may be missing. Throws when the records can't be read: then nobody can say that nobody has it.
//
//   trouble_look { ws, of: { repo, number } | { place }, what: [kinds] }   what would be handed over, in which words, and who would get it
//     { at, seen, what, how: "tell" | "start" | "tree" | "has" | "none", hand?, to?, place?, branch, text, theirs, dirty, start?, setup?, why? }, { trouble } or { state: "gone" }
//     The words are the window's own (prhandfacts.js, handfacts.js, syncfacts.js). What others wrote on GitHub is never in them: only its number, its
//     branches and the names of its checks. Nothing here writes, and nobody is told.
//
//   trouble_hand { ws, act, of, what, seen }   types those words into the agent that was shown as free, once or not at all (does.js)
//     The record is taken first; then it's looked at once more that all is as it was shown, and only then it's typed, with every check that a message of a
//     phone has. Not typed: the record goes. Typed and not sent, so it stands in the agent's line (tell.js): { is: "no", why: "stands", session }, the record goes too, and a
//     second press types nothing on top. Whether it went in can't be told: the record stays, so nobody else is started for it.
//
//   tree_open { ws, repo, number, act }   a worktree for a pull request's branch that's checked out nowhere here, a long step (treeopen.js): { is: "in", place }
//
// A trouble that a new agent gets is a start's `hand` (start.js): begins() takes it before the engine is asked, runs() notes the session, over() gives it back.
// Whether that agent runs can't be told: it stays taken, and tick() sees to it by the start's own press, also in the next program.
//
// A session is named only when this phone may see it; else it's "an agent". While the engine doesn't answer, a record stands as it was written.

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { tildeOf } from "../buildfacts.js";
import { Handbook, KINDS, gitKey, kindsOf, oldHands, sameHand, sessionOf, standing } from "../handbook.js";
import { agentHere, defaultAgent, handMessage, pendingAgent, prHandMessage, quoted } from "../handfacts.js";
import { facts } from "../prfacts.js";
import { handText, plainBranch } from "../prhandfacts.js";
import { PAGE_QUERY, asView, pullOf } from "../prreadfacts.js";
import { pullHandMessage } from "../syncfacts.js";
import { gitRepo, rootFrom } from "../treemake.js";
import * as treesfacts from "../treesfacts.js";
import { loadScripts } from "../treescripts.js";
import { readBase } from "../treeupdate.js";
import { agentFor } from "./boardrows.js";
import { plain } from "./acts.js";
import { Quiet } from "./back.js";
import { onlyShell, passing } from "./engine.js";
import { same } from "./fence.js";
import * as boxed from "./git.js";
import { no as stop } from "./homes.js";
import { itemsOf } from "./prs.js";
import { Look } from "./starts.js";
import { NAMES } from "./sessions.js";
import { lineNow, message, only } from "./tell.js";
import { OPEN_TREE } from "./treeopen.js";

const LOOK = 12000, FILES = 6000; // ms: GitHub's part of a look, and the files not committed
const OF_PULL = KINDS.slice(0, 4), OF_PLACE = KINDS.slice(4), SEVERAL = 200;
const HEX = /^[0-9a-f]{40,64}$/;
const KEPT = 3600000; // ms a phone's record that's over still lies there
const MINUTE = 60000, EACH = 5000, OTHER = 10000; // ms between two looks at what starts left, and how long a press that isn't known here may be another program's, which is just ending
const no = (why, more) => ({ is: "no", why, ...more });
const appOf = (t) => t.status?.app || t.coder || null;

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
// What handbook.js asks for, in the worker.
const IO = {
  list: (dir) => fs.promises.readdir(dir),
  // Gone between the two looks: nobody's. Anything else is said, so that nobody takes it for free.
  read: (f) => fs.promises.readFile(f, "utf8").catch((e) => { if (e?.code === "ENOENT") return null; throw e; }),
  sh: (script, args) => new Promise((ok) => execFile("/bin/sh", ["-c", script, "sh", ...args], { timeout: 20000, env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" } }, (e, stdout) => ok({ code: e ? (Number.isInteger(e.code) ? e.code : null) : 0, stdout }))),
};
// The top of the checkout a folder lies in: a worktree inside another one counts for itself.
function topOf(folder) {
  for (let d = real(folder); ; d = path.dirname(d)) { if (fs.existsSync(`${d}/.git`)) return d; if (d === path.dirname(d)) return null; }
}

// The files that merging theirs into ours leaves in conflict, from `git merge-tree <base> <ours> <theirs>`, which writes nothing.
export function conflictsIn(out) {
  const files = [];
  let how = null, sums = {}, path = null, marks = false;
  const over = () => { if (path && (marks || (how === "removed in local" && sums.their !== sums.base) || (how === "removed in remote" && sums.our !== sums.base))) files.push(path); };
  for (const l of String(out).split("\n")) {
    if (/^[a-z]/.test(l)) { over(); how = l.trim(); sums = {}; path = null; marks = false; continue; }
    const m = /^  (base|our|their|result) +\d{6} ([0-9a-f]{40,64}) (.+)$/.exec(l);
    if (m && !/^[-+@]/.test(l)) { sums[m[1]] = m[2]; path = m[3]; } else if (/^\+<<<<<<< /.test(l)) marks = true;
  }
  over();
  return files;
}

export class Trouble {
  // pulls, remotes: prs.js and remotes.js. starts: starts.js, whose presets and agents a new one is picked from. picks(who, name): the board's rule for that. does, lives, start, longs, trees: does.js, live.js, start.js, longs.js and trees.js.
  constructor({ reads, home, pulls = null, remotes = null, starts = null, picks = () => ({ pick: null }), does = null, lives = null, start = null, longs = null, trees = null, git = boxed, io = IO, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, home, pulls, remotes, starts, picks, does, lives, start, longs, trees, git, now, log, left: true, looked: 0, book: new Handbook(io, home), reading: null, stood: new Map() });
    if (pulls) reads.gate.add("trouble_look", "one", (phone, args, _line, [def]) => (def.error ? reads.files.broken(def) : this.look(phone, def, args)));
    if (!does) return;
    does.kind("hand-over", { judge: (x) => this.judge(x), tells: (x) => this.tells(x) });
    reads.gate.add("trouble_hand", "one", (phone, args, _line, [def]) => (def.error ? reads.files.broken(def) : this.press(phone, def, args)), null, false, null, true);
    if (!longs) return;
    longs.kind("tree-open", { ...OPEN_TREE, tells: (end, x) => this.placed(end, x), ended: (_end, { ws, entry }) => { this.trees?.anew(ws); return this.made(entry); } });
    reads.gate.add("tree_open", "one", (phone, args, _line, [def]) => (def.error ? reads.files.broken(def) : this.opens(phone, def, args)), null, false, null, true);
  }

  // --- who is there ---

  terminals() { return [...this.reads.engine.terminals.values()].filter((t) => t.live && !t.id.includes("/")); }
  stateOf(t) { return this.reads.engine.how(t) ? "blocked" : t.status?.state && !passing(t) ? t.status.state : null; }
  // As handbook.js asks for them. null: the engine doesn't say.
  sessions() {
    if (this.reads.engine.state !== "running") return null;
    return this.terminals().map((t) => ({ id: t.id, made: t.made, live: true, state: this.stateOf(t), shell: onlyShell(t, t.status?.state) }));
  }
  // The agents in a checkout, by the window's own rules (handfacts.js): { free, busy }, each { t, state } or null. busy: one in a turn, or asking
  // something, or (state null) starting, whoever else is free there.
  agentsAt(at) {
    const top = real(at), its = this.terminals().filter((t) => t.folder && topOf(t.folder) === top), shell = (t) => onlyShell(t, t.status?.state);
    const here = its.map((t) => ({ address: t.id, state: "live", pid: t.pid, argv: [t.starts].filter(Boolean), foreground: { pid: t.front, name: t.program, argv: [t.coder].filter(Boolean) } }));
    const agents = its.filter((t) => this.stateOf(t)).map((t) => ({ address: t.id, status: this.stateOf(t) })), is = (id, state) => ({ t: its.find((t) => t.id === id), state });
    const one = (list) => { const a = agentHere(here, list); return a && is(a.address, a.status); }, turn = (a) => ["working", "blocked"].includes(a.status);
    const p = pendingAgent(here, { agents: agents.map((x) => x.address), shells: its.filter(shell).map((t) => t.id) });
    return { free: one(agents.filter((a) => !turn(a))), busy: one(agents.filter((a) => a.status === "working")) ?? one(agents.filter(turn)) ?? (p && is(p.address, null)) };
  }
  // The agent that a card names, by the board's own rule: { t, state }, or null.
  agentOf(ws, id) {
    const { cards, gate, board } = this.reads, now = gate.look(), def = now.on.find((d) => d.id === ws), card = def && !def.error ? cards.of(def, now).find((x) => x.card.id === id)?.card : null;
    const a = card ? agentFor(card, board.context().who) : null, t = a?.session ? this.reads.engine.terminals.get(a.session) : null;
    return t?.live && t.made === a.made ? { t, state: this.stateOf(t) } : null;
  }

  // --- who has it ---

  // Every record, and those of a window from before them: it writes its own file on, which a newer one empties. One reading for all that ask at once.
  records() {
    return (this.reading ??= (async () => {
      const all = (await this.book.all()).map((x) => x.rec).filter((r) => !this.old(r)), had = new Set(all.map((r) => r.key)), dir = `${this.home}/.herdr/runner`, kept = json(`${dir}/prhands.json`);
      if (!kept || !Object.keys(kept).length) return all;
      const prs = Object.fromEntries(Object.entries(json(`${dir}/prs.json`)?.items ?? {}).map(([k, e]) => [k, { url: e?.f?.url ?? (e?.repo && e.f?.number ? `https://github.com/${e.repo}/pull/${e.f.number}` : null) }]));
      return [...all, ...oldHands(kept, prs).filter((r) => !had.has(r.key))];
    })().finally(() => { this.reading = null; }));
  }
  // A phone's record that has long been over is taken away here: the window leaves it to this part.
  old(rec) {
    const sessions = this.sessions(), is = rec.by === "phone" && sessions !== null && this.now() - (rec.since ?? rec.at) > KEPT && standing(rec, sessions, this.now()) === null;
    if (is) this.book.drop(rec).catch(() => {});
    return is;
  }
  keysOf({ pr, at }) { return [...[pr].flat().filter(Boolean).map((x) => `pr:${String(x).toLowerCase()}`), at && gitKey(real(at))].filter(Boolean); }

  // { rec?, t?, state }: who has it, or null. t: the engine's terminal. but: a record that doesn't count, for whoever has taken it.
  async holder(ws, about, but = null) {
    const keys = this.keysOf(about), all = await this.records(), sessions = this.sessions(), now = this.now();
    for (const key of keys) for (const rec of all) {
      const state = rec.key === key && !sameHand(rec, but) ? standing(rec, sessions, now) : null;
      if (state) return { rec, state, t: sessionOf(rec, sessions) ? this.reads.engine.terminals.get(String(rec.terminal)) : null };
    }
    if (!sessions) return null;
    // Without a record: whoever is in a turn there, or asks something. One that's free has nothing in hand.
    const own = about.card ? this.agentOf(ws, about.card) : null, a = (["working", "blocked"].includes(own?.state) ? own : null) ?? (about.at ? this.agentsAt(about.at).busy : null);
    return a ? { t: a.t, state: { working: "works", blocked: "asks" }[a.state] ?? "starting" } : null;
  }
  // As a phone hears it.
  said(h) {
    const { gate, sessions } = this.reads, { rec, t, state } = h, agent = NAMES[rec?.agent] ?? rec?.agent, may = Boolean(t && gate.may(t.id, t.made)), on = gate.look().on.some((d) => d.id === rec?.ws);
    if (rec && !may && !on) return { who: "an agent", state }; // of a workspace that's off nothing more is said
    // One that has no session yet is known by its workspace alone.
    const who = may ? sessions.named(t.id)?.name ?? agent : !t && on ? agent : null;
    return { who: who || "an agent", kinds: rec?.kinds ?? [], ...(may && { session: t.id }), state, since: rec ? rec.since ?? rec.at : t.at ?? t.made, from: rec?.by === "phone" ? "phone" : "mac" };
  }
  async hand(ws, _phone, about) {
    const h = await this.holder(ws, about);
    return h && this.said(h);
  }
  // --- what would be handed over ---

  asked({ of, what }) {
    const all = of && typeof of === "object" && Array.isArray(what) && what.length && new Set(what).size === what.length ? what : [], pull = of?.place === undefined;
    if (!all.length || !all.every((k) => (pull ? OF_PULL : OF_PLACE).includes(k)) || (!pull && (all.length > 1 || typeof of.place !== "string"))) throw stop("failed", "that's no trouble to hand over");
    return pull;
  }
  async look(phone, def, args) { return (await this.found(phone, def, args)).answer; }
  // One trouble as it stands now, and who would get it: { answer, it, goes }. it, goes: for the press, null with an answer that has nothing to hand over.
  async found(phone, def, args) {
    const it = this.asked(args) ? await this.ofPull(def, args) : await this.ofPlace(phone, def, args);
    if (it.answer) return { answer: it.answer, it: null, goes: null };
    const goes = it.no || !it.what.length ? { how: "none", ...(it.no && { why: it.no }) } : await this.goes(def, it);
    return { answer: this.says(it, goes), it, goes };
  }
  says(it, { how, h, to, setup, why }) {
    const none = how === "none" && !why, text = none ? "" : it.text, shown = [it.what, it.key, it.head, it.branch, text, how, to ?? null];
    return {
      at: this.now(), seen: crypto.createHash("sha256").update(JSON.stringify(shown)).digest("hex"), what: it.what, how, ...(h && { hand: this.said(h) }), ...(to && { to }), ...(it.place && !none && { place: it.place }), branch: it.branch, text,
      theirs: !none && it.theirs, dirty: none ? 0 : it.dirty, ...(how === "start" && { start: { place: it.place } }), ...(setup && { setup }), ...(why && { why }),
    };
  }
  // Who has it, else who would get it, as it is at this moment. but: a record that's the caller's own.
  async goes(def, it, but = null) {
    const { gate, sessions } = this.reads, may = (t) => Boolean(t && gate.may(t.id, t.made)), called = (t) => sessions.named(t.id)?.name ?? "an agent", h = await this.holder(def.id, it.about, but);
    if (h) return { how: "has", h, ...(may(h.t) && { to: { session: h.t.id, name: called(h.t), free: false } }) };
    // Its branch is in a stranger's repo, and one of that name here is another one: before anybody is told, started or given a worktree.
    if (it.fork) return { how: "none", why: "fork" };
    // Who is there isn't known: nobody is told, and nobody is started beside one that may be there.
    if (!this.sessions()) return { how: "none", why: "engine" };
    const own = it.about.card ? this.agentOf(def.id, it.about.card) : null, free = [own?.state ? own : null, it.about.at ? this.agentsAt(it.about.at).free : null].find((a) => a && may(a.t));
    if (free) return { how: "tell", t: free.t, to: { session: free.t.id, name: called(free.t), free: true } };
    const to = { new: await this.newOne(def) };
    return it.place ? { how: "start", to } : { how: "tree", to, ...((await this.setupWaits(def, it)) && { setup: "waits" }) };
  }
  // The board's agent, as a start names it.
  async newOne(def) {
    const look = new Look(), name = defaultAgent(def), [presets, agents] = await Promise.all([this.starts.presets(def, look), this.starts.agents(this.starts.window(), look)]);
    const all = [...presets.map((p) => ({ row: { who: `${p.scope} ${p.name}`, name: p.name } })), ...agents.map((a) => ({ row: { who: `agent ${a.key}`, name: a.name } }))], { pick } = this.picks(all, name);
    return pick ? { who: pick.who, name: all.find((x) => x.row.who === pick.who).row.name } : { name };
  }
  // Whether a new worktree's setup script isn't allowed yet.
  async setupWaits(def, it) {
    const where = await gitRepo({ git: (_at, args) => this.run(it.main, args) }, it.main.top), io = { home: () => this.home, readTextFile: (f) => fs.promises.readFile(f, "utf8").catch(() => null) };
    const { line, allowed } = where ? (await loadScripts(io, def.id)).scriptOf(where.name, "setup") : {};
    return Boolean(line) && !allowed;
  }

  // git in the box (git.js): it only reads.
  async run(repo, args) { const r = await this.git.run(repo, args); return { code: r.code ?? -1, stdout: r.out.toString("utf8"), stderr: String(r.err ?? "") }; }
  async word(repo, args) { const r = await this.run(repo, args); return r.code === 0 ? r.stdout.trim() : null; }
  async names(repo, args) { return ((await this.word(repo, args)) ?? "").split("\0").filter(Boolean); }
  // The files not committed: { n, files }, or null when that can't be read. Where changes are read, for it may be very many.
  async open(ws, place) {
    const r = await this.reads.changes.ask("changes_files", { place, what: "open", most: SEVERAL }, await this.reads.files.fence.ground(ws), { within: FILES, ms: FILES - 500 }).catch(() => null), ok = r?.ok;
    return ok && !ok.state && !ok.late && Number.isFinite(ok.files) ? { n: ok.files, files: (ok.rows ?? []).map((f) => f.path) } : null;
  }

  // Of a pull request, read from GitHub now: { answer } when there's nothing to say of it, else { key, what, about, place?, branch, head, text, theirs, dirty, main, fork?, no?, card? }.
  async ofPull(def, { of, what }) {
    const ws = def.id, number = this.pulls.number(of), repo = await this.remotes.find(ws, of.repo), [r, cards] = await Promise.all([this.pulls.ask(repo, number, PAGE_QUERY, { within: LOOK }), this.pulls.cards(ws)]);
    if (r.trouble) return { answer: { trouble: r.trouble } };
    if (r.gone) return { answer: { state: "gone" } };
    // prfacts.js wants the names of reviews' authors and how they ended; what they wrote goes no further than here.
    const { node } = r, p = pullOf(node), f = facts({ ...JSON.parse(asView(node)), reviews: (node.reviews?.nodes ?? []).map(({ body: _, ...x }, i) => ({ ...x, id: i + 1 })) }), full = r.repo.nameWithOwner, items = itemsOf(repo, number, node.url);
    const { place, card } = await this.pulls.beside(ws, null, cards, repo, { number, branch: p.ref, fork: p.fork, full }), may = place ? await this.remotes.may(ws, place) : null, at = may?.place?.at, head = plainBranch(node.headRefName), base = plainBranch(node.baseRefName), ref = base && `${repo.remote}/${base}`;
    const lacks = at && ref ? Number(await this.word(may.repo, ["rev-list", "--count", `HEAD..refs/remotes/${ref}`])) || 0 : 0;
    const is = { checks: f.checks.failed.length > 0, changes: f.decision === "CHANGES_REQUESTED", conflicts: f.mergeable === false, behind: Boolean(ref) && (lacks > 0 || f.merge === "BEHIND") };
    // What brings the base in for a conflict brings it in for being behind too.
    const left = p.state === "open" ? kindsOf(what).filter((k) => is[k]) : [], kinds = left.includes("conflicts") ? left.filter((k) => k !== "behind") : left, some = (k) => kinds.includes(k);
    const it = { key: `pr:${items[0]}`, what: kinds, about: { pr: items, at, card: card?.id }, place, branch: p.branch, head: p.head, fork: p.fork, number, card: card?.id, on: `${repo.name} #${number} · ${p.branch}`, theirs: some("checks") || some("changes") || node.author?.login !== r.login, dirty: 0, text: "", ...(may?.why && { no: may.why }) };
    if (!kinds.length || it.no) return it;
    const main = repo.places.find((x) => x.kind !== "tree"), open = at ? await this.open(ws, place) : { n: 0, files: [] };
    it.main = may?.repo ?? (main ? (await this.remotes.may(ws, main.key)).repo : null) ?? null;
    // A branch that a shell would act on is in no text.
    if (!p.fork && (!it.main || !head || !base)) { it.no = "mac"; return it; }
    it.dirty = open?.n ?? 0;
    const { remote } = repo, behind = some("behind") ? { ref, base, n: lacks } : null;
    if (kinds.length === 1 && behind && !p.fork) it.text = prHandMessage({ ref, base, branch: head, path: at ? tildeOf(at, this.home) : "", number, url: f.url, behind: lacks, dirty: open && open.files, remote });
    else {
      // Another trouble it has isn't in the text either: what's handed over is what was picked.
      const only = { ...f, checks: some("checks") ? f.checks : { ...f.checks, failed: [] }, mergeable: some("conflicts") ? false : true, decision: some("changes") ? f.decision : "" };
      const differs = Boolean(at && HEX.test(p.head) && (await this.run(may.repo, ["merge-base", "--is-ancestor", p.head, "HEAD"])).code !== 0);
      it.text = handText({ id: card?.id ?? quoted(head ?? p.branch), repo: full, f: only, branch: head, dirty: open?.files ?? [], differs, behind, remote });
    }
    return it;
  }

  // Of a checkout, as its last fetch left it.
  async ofPlace(phone, def, { of, what }) {
    const ws = def.id, may = await this.remotes.may(ws, of.place), [kind] = what, { place, repo } = may, branch = repo?.branch ?? "";
    const it = { key: null, what: [], about: {}, place: of.place, branch, head: "", theirs: false, dirty: 0, text: "" };
    if (may.why || !branch) return { ...it, no: may.why ?? "branch" };
    const pr = await this.prOf(phone, def, of.place, branch), path = tildeOf(repo.top, this.home), open = await this.open(ws, of.place), count = async (range) => Number(await this.word(repo, ["rev-list", "--count", range])) || 0;
    Object.assign(it, { key: gitKey(real(repo.top)), about: { at: repo.top, ...(pr && { pr }) }, head: (await this.word(repo, ["rev-parse", "HEAD"])) ?? "", dirty: open?.n ?? 0, main: repo, on: `${place.name} · ${branch}` });
    if (kind === "update") {
      const git = async (_at, args) => { const r = await this.run(repo, args); return { ok: r.code === 0, out: r.stdout.trim(), err: r.stderr.trim() }; }, b = await readBase({ git, facts: treesfacts }, repo.top), ref = b.behindRef || b.base;
      const from = ref && (await count(`HEAD..${ref}`)) > 0 ? await this.word(repo, ["merge-base", "HEAD", ref]) : null;
      if (from) Object.assign(it, { what: ["update"], text: handMessage({ ref, branch, path, files: conflictsIn((await this.run(repo, ["merge-tree", from, "HEAD", ref])).stdout) }) });
      return it;
    }
    const upstream = await this.word(repo, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]), [ahead, behind] = upstream ? await Promise.all([count("@{upstream}..HEAD"), count("HEAD..@{upstream}")]) : [0, 0];
    if (!behind) return it;
    // Both moved: a merge. Else a pull brings it in, but for files that are here and not committed.
    let files = [], ignored = [];
    if (!ahead) {
      const comes = await this.names(repo, ["diff", "--name-only", "--no-renames", "-z", "HEAD", "@{upstream}"]), some = (list) => comes.slice(0, 1000).length ? this.names(repo, [...list, "--", ...comes.slice(0, 1000).map((f) => `:(top,literal)${f}`)]) : [];
      ignored = await some(["ls-files", "--full-name", "-z", "-o", "-i", "--exclude-standard"]);
      files = [...new Set([...(await some(["diff", "--name-only", "--no-renames", "-z", "HEAD"])), ...(await some(["ls-files", "--full-name", "-z", "-o", "--exclude-standard"])), ...ignored])];
      if (!files.length) return it;
    }
    return Object.assign(it, { what: [kind], text: pullHandMessage({ kind: kind === "push" ? "push-failed" : "pull-failed", why: ahead ? "diverged" : "dirty", branch, upstream, files: files.slice(0, SEVERAL), ignored, ahead, behind }, path) });
  }
  // The open pull request of a checkout's branch, as prs.js itemsOf(), or undefined: whoever has that one is at work here.
  async prOf(phone, def, place, branch) {
    const { repos } = await this.pulls.list(phone, def, {}).catch(() => ({ repos: [] }));
    for (const r of repos) { const row = r.rows.find((x) => x.place === place && x.branch === branch); if (row) return itemsOf(await this.remotes.find(def.id, r.repo), row.number, r.full); }
  }
  // --- to the agent that's there ---

  press(phone, def, { act, of, what, seen }) {
    this.asked({ of, what });
    return this.does.once({ phone, ws: def.id, what: "hand-over", act, asked: [of, what, seen] }, (run) => this.hands(run, phone, def, { of, what, seen }));
  }
  async hands(run, phone, def, { of, what, seen }) {
    const { answer, it, goes } = await this.found(phone, def, { of, what }), x = run.entry;
    if (!it) return answer.trouble ? no(answer.trouble.why, answer.trouble) : no("changed", { now: answer });
    if (goes.how === "has") return no("taken", { hand: answer.hand });
    if (answer.seen !== seen || goes.how !== "tell") return no("changed", { now: answer });
    const { t } = goes, as = { id: t.id, made: t.made, app: appOf(t), turn: t.turn }, rec = { ...this.record(x, def, it), state: "sent", agent: as.app ?? "an agent", terminal: t.id, made: t.made };
    const not = await this.takes(rec, def, it, (g) => g.how === "tell" && this.sameAs(g.t, as));
    if (not) return not;
    let r = null;
    try { r = await this.types(run, phone, def, it, as, rec); } catch (e) {
      if (x.state !== "begun") { await this.book.drop(rec); throw e; }
      this.log("handing a trouble over:", e?.kind ?? e?.word ?? e?.name ?? "?");
    }
    if (r?.is === "no") await this.book.drop(rec);
    return r?.is === "in" ? { is: "in", hand: this.said({ rec, t, state: "told" }) } : r;
  }
  record(x, def, it) { const at = this.now(); return { key: it.key, kinds: it.what, ws: def.id, at, since: at, by: "phone", number: it.number, card: it.card, act: x.act }; }
  sameAs(t, as) { return Boolean(t) && t.id === as.id && t.made === as.made && appOf(t) === as.app; }
  // Takes the record, and looks once more with it in hand: null, or what's said instead, with the record gone again. fits(goes): whether it still goes to
  // whom it was shown to go to.
  async takes(rec, def, it, fits) {
    const got = await this.book.take(rec, (had) => standing(had, this.sessions(), this.now()) === null);
    if (!got.ok) return this.whose(got.rec);
    let now;
    try { now = await this.goes(def, it, rec); } catch (e) { await this.book.drop(rec); throw e; }
    if (fits(now)) return null;
    await this.book.drop(rec);
    return this.other(it, now);
  }
  // The record is somebody else's (null: it couldn't be written).
  whose(rec) {
    const sessions = this.sessions();
    return rec ? no("taken", { hand: this.said({ rec, t: sessionOf(rec, sessions) ? this.reads.engine.terminals.get(String(rec.terminal)) : null, state: standing(rec, sessions, this.now()) ?? "told" }) }) : no("write");
  }
  // It goes to somebody else than was shown.
  other(it, now) { return now.how === "has" ? no("taken", { hand: this.said(now.h) }) : no("changed", { now: this.says(it, now) }); }
  // { is: "in" }, a no while nothing was typed, or null: that can't be told.
  async types(run, phone, def, it, as, rec) {
    const { reads, lives } = this, line = new Quiet(), a = { session: as.id, made: as.made }, busy = no("busy"), stands = no("stands", { session: as.id }), text = plain(it.text), key = `${as.id} ${as.made}`;
    try {
      const said = await reads.borrow(() => lives.place(`${as.id} ${as.made}`, a, async () => {
        let seen;
        try { seen = await lives.askedOf(phone, a, line); } catch { return busy; }
        if (seen.q !== null) return busy;
        return lives.with(phone, a, line, false, async (v) => {
          if (["working", "blocked"].includes((await v.wire.get(as.id)).report?.state)) return busy;
          const now = await this.goes(def, it, rec);
          if (now.how !== "tell" || !this.sameAs(now.t, as)) return this.other(it, now);
          run.begin({ look: { what: "hand-over", on: it.on, how: it.what.join("+") }, by: { key: it.key, session: as.id, made: as.made, turn: as.turn, since: this.now() } });
          const r = await message(v, { mark: seen.mark, text, alone: true }, { done: () => lives.places.get(a)?.() });
          // It may be what an earlier press left there: then that's still so.
          return r.is === "not-in" && r.why === "line-full" && this.stood.has(key) && only(await lineNow(v), this.stood.get(key)) ? stands : r;
        });
      }));
      if (said.is === "in") this.went(run.entry, phone, as, it.text);
      if (said.is === "stands") this.stood.set(key, text); else if (said.is !== "no") this.stood.delete(key);
      return said.is === "in" || said.is === "no" ? said : said.is === "stands" ? stands : said.is === "not-in" ? busy : null;
    } finally { line.close(); }
  }
  // The chat has it as the person's own.
  went(x, phone, { id, made }, text) {
    const { reads, lives } = this, t = reads.engine.terminals.get(id);
    try {
      const h = t?.made === made ? reads.sessions.holding(t, reads.gate.look()) : null;
      lives.chat?.went({ id: phone.id, name: phone.name }, { id, made, conv: h?.is === "sure" ? h.conv : null }, { n: x.act, text: plain(text), at: this.now(), pics: [] });
    } catch (e) { this.log("a trouble that was handed over:", e?.name ?? "?"); }
  }
  // Of one that was cut off: in only when the record is this press's and its agent has been at work since.
  judge(x) {
    const { key, session, made, turn, since } = x.by ?? {}, t = this.reads.engine.terminals.get(session), rec = json(`${this.book.dir}/${crypto.createHash("sha256").update(String(key)).digest("hex").slice(0, 32)}.json`);
    return { is: rec?.act === x.act && t?.live && t.made === made && (t.turn > turn || (t.status?.state === "working" && t.at >= since)) ? "in" : "unsure" };
  }
  async tells(x) {
    const rec = x.by?.key ? (await this.book.of(x.by.key).catch(() => null))?.rec : null, sessions = this.sessions();
    return rec?.act === x.act ? { hand: this.said({ rec, t: sessionOf(rec, sessions) ? this.reads.engine.terminals.get(String(rec.terminal)) : null, state: standing(rec, sessions, this.now()) ?? "told" }) } : {};
  }
  // --- a worktree for one whose branch is checked out nowhere here ---

  // While it's made it's taken, as by an agent that is starting: so the window neither runs the setup script there a second time nor starts one beside it.
  opens(phone, def, { act, repo: key, number }) {
    const ws = def.id;
    return this.does.once({ phone, ws, what: "tree-open", act, asked: [key, number] }, async (run) => {
      const n = this.pulls.number({ number }), repo = await this.remotes.find(ws, key), r = await this.pulls.ask(repo, n, PAGE_QUERY, { within: LOOK });
      if (r.trouble) return no(r.trouble.why, r.trouble);
      const p = r.gone ? null : pullOf(r.node), branch = p && plainBranch(r.node.headRefName);
      if (p?.state !== "open") return no("changed");
      if (p.fork) return no("fork");
      const has = repo.places.find((x) => x.branch === branch), lead = repo.places.find((x) => x.kind !== "tree"), main = lead ? (await this.remotes.may(ws, lead.key)).repo : null;
      if (!main || !branch) return has ? { is: "in", place: has.key } : no("mac");
      const root = rootFrom(await fs.promises.readFile(`${this.starts.appHome}/settings.json`, "utf8").catch(() => null), this.home), job = { main: main.top, git: main.common, remote: repo.remote, branch, root, mine: repo.places.map((x) => x.at) }, keys = OPEN_TREE.keys(job), busy = keys.some((k) => this.longs.busy(k));
      if (has && !busy) return { is: "in", place: has.key }; // while its script runs it isn't ready
      const items = itemsOf(repo, n, r.node.url), rec = { ...this.record(run.entry, def, { key: `pr:${items[0]}`, what: [], number: n }), state: "starting", agent: "an agent" }, not = busy ? null : await this.keeps(rec, ws, repo, { number: n, branch, full: r.repo.nameWithOwner }, items);
      if (not) return not;
      try { return await this.longs.go(run, { ws, keys, job, by: { hand: rec.key }, look: { what: "tree-open", ws, on: `${repo.name} · ${branch}`.slice(0, 120) } }); } finally { if (!busy) await this.notes(() => this.book.drop(rec)); }
    });
  }
  // Takes the record for that: null, or whose it is.
  async keeps(rec, ws, repo, its, items) {
    const { card } = await this.pulls.beside(ws, null, await this.pulls.cards(ws), repo, its), about = { pr: items, card: card?.id }, had = await this.holder(ws, about);
    if (had) return no("taken", { hand: this.said(had) });
    const got = await this.book.take(rec, (old) => standing(old, this.sessions(), this.now()) === null);
    if (!got.ok) return this.whose(got.rec);
    this.left = true;
    const late = await this.holder(ws, about, rec);
    if (late) await this.book.drop(rec);
    return late && no("taken", { hand: this.said(late) });
  }
  // One that was cut off and has its end by now gives it back.
  async made({ act, by }) {
    const rec = by?.hand ? (await this.book.of(by.hand))?.rec : null;
    if (rec?.act === act) await this.book.drop(rec);
  }
  // The place of the one that was made, once the workspace's folders have it.
  async placed({ facts: { at, git } = {} }, { ws }) {
    if (!at) return {};
    const { fence } = this.reads.files, find = async () => (await fence.ground(ws)).places.find((p) => !p.gone && same(real(p.at), real(at)));
    let p = await find();
    if (!p) { fence.oldOf(git); p = await find(); }
    return p ? { place: p.key } : {};
  }

  // --- to a new agent (start.js) ---

  // Takes it for the start that's under way: null, or what's said instead. run.hand gets rec, it and card, the file of the card that has it.
  async begins(run, def) {
    const { hand, p } = run, { answer, it, goes } = await this.found(run.phone, def, hand);
    if (!it) return answer.trouble ? no(answer.trouble.why, answer.trouble) : no("changed", { now: answer });
    if (goes.how === "has") return no("taken", { hand: answer.hand });
    if (answer.seen !== hand.seen || goes.how !== "start" || it.place !== p.place) return no("changed", { now: answer });
    if (!run.task.startsWith(it.text)) return no("text");
    if (it.main && this.longs?.busy(OPEN_TREE.keys({ git: it.main.common, branch: it.branch })[0])) return no("busy"); // its worktree is still being made ready
    const { cards, gate } = this.reads, card = it.about.card ? cards.of(def, gate.look()).find((x) => x.card.id === it.about.card)?.name ?? null : null;
    const rec = { ...this.record(run.x, def, it), state: "starting", agent: p.who.slice(p.who.indexOf(" ") + 1) }, not = await this.takes(rec, def, it, (g) => g.how === "start");
    if (!not) Object.assign(hand, { rec, it, card });
    return not;
  }
  // Right before it runs: still nobody else is there.
  async still({ hand }, def) { const now = await this.goes(def, hand.it, hand.rec); return now.how === "start" ? null : this.other(hand.it, now); }
  // Its session. One that the engine doesn't list yet is still starting.
  runs(rec, { id, made }) { return this.notes(() => this.book.set(rec, { state: this.reads.engine.terminals.has(id) ? "handed" : "starting", terminal: id, made, since: this.now() })); }
  // The start is over. none: nothing runs.
  over(rec, none) { if (none) return this.notes(() => this.book.drop(rec)); this.left = true; }
  async notes(fn) { try { await fn(); } catch (e) { this.left = true; this.log("who has a trouble in hand:", e?.code ?? e?.name); } }

  // Each few seconds, while a start has left a trouble that's taken without its session: one that ended in the middle, or whose agent can't be told of.
  // No such press, or one that was none: it's given back. Its session is there: that has it. Else it stays taken until standing() lets it go.
  tick() {
    if (!this.start || !this.left || this.looking || Math.abs(this.now() - this.looked) < EACH) return;
    this.looked = this.now();
    this.looking = this.mends().catch((e) => this.log("what starts left in hand:", e?.code ?? e?.name)).finally(() => { this.looking = null; });
  }
  async mends() {
    const all = this.start.presses.known();
    if (!all) return;
    this.left = false;
    for (const { rec } of await this.book.all()) {
      if (rec.by !== "phone" || rec.state !== "starting") continue;
      const made = [...all.values()].find((x) => x.what === "tree-open" && x.act === rec.act && x.ws === rec.ws);
      if (made && (made.going || made.state === "begun")) {
        this.left = true;
        if (this.now() - rec.since >= MINUTE) await this.notes(() => this.book.set(rec, { since: this.now() })); // it may take longer than a start may
        continue;
      }
      const x = [...all.values()].find((x) => x.what === "start" && x.act === rec.act && x.ws === rec.ws), t = x && this.start.terminal(x);
      if (x?.going || (!x && Math.abs(this.now() - rec.at) < OTHER)) this.left = true;
      else if (!x || ["no", "void"].includes(x.state)) await this.over(rec, true);
      else if (t?.live) await this.runs(rec, t);
      else if (this.sessions() && x.state === "in") await this.over(rec, true); // it was there, and has ended
      else this.left = standing(rec, this.sessions(), this.now()) !== null || this.left;
    }
  }
}
