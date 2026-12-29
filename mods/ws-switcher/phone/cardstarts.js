// What Start would do with a card, for a phone (`card_starts`): who, in which folder or worktree, which setup script runs
// before, and the message its agent gets. The call that starts it (`do card`) goes by the same: plan() makes both, so what's shown and
// what's compared with a signed text can't be two things. Nothing is started, made or written here.
//
// The rules are the board's own (startcard.js, shapefacts.js, nobuildfacts.js, treescripts.js), and who may be started is starts.js's.
// A folder is a workspace's by the fence (fence.js), before git or anything else looks into it. No path goes to a phone but what the
// card itself says in its message.
//
// Of a spec's card its slices are built: cardbuild.js.
//
// herdr-ws-spec runs without `hc` on its PATH, which would start the engine. What it says is kept for a moment for the page, and
// asked anew for the start. An answer that nobody understands is `unread` and never "no spec": else a withdrawn one could be built.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { no, short, under } from "./homes.js";
import { realOf, same } from "./fence.js";
import { gitPath } from "./git.js";
import { agentFor } from "./boardrows.js";
import { Look } from "./starts.js";
import { told } from "./goeson.js";
import { cardStarter } from "../startcard.js";
import { loadScripts, isSetUp, scriptsFile, allowedFile } from "../treescripts.js";
import { boardOf } from "../boardplan.js";
import { slicesSection, withSlicesSection } from "../slicetable.js";
import { isGroupCard, isSpecCard } from "../slicefacts.js";
import { readSpecShow, specGate, normShape } from "../shapefacts.js";
import { cantBuild } from "../nobuildfacts.js";
import { buildRefusal, okBranchName } from "../specfacts.js";
import { hold, saysOf, aliveOn, agentGone, wasMade } from "../cardhold.js";
import { Wire } from "./wire.js";
import { CardBuilds, buildsSlices, withSpec } from "./cardbuild.js";
import { TASK_LONGEST, cardOf, wayOf, isBranch } from "../startsigned.js";

const ANSWER = 900;   // ms a page waits; then it's `reading`, and what was asked is there for the next one who asks
const RUNS = 10000;   // the longest herdr-ws-spec may take, as on the board
const KEPT = 20000;   // how long what it said is good for a page, while the spec's file is the same
const FAILED = 2000;  // and that it said nothing
const GIT = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];
const SHOWN = ["place", "name", "branch", "there"];

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const busy = () => no("busy", "it isn't read yet");
// What the person had before them, as one sum for each message: that, the card's title and words without the table of its slices, which
// its agents write into, and the text of the spec that's built.
const seenOf = (card, spec) => {
  const words = [withSlicesSection(card.body, null), slicesSection(card.body)?.replace(/(?:^[ \t]*\|.*(?:\n|$))+/m, "") ?? null]; // a note right under the table is in its section
  return (text) => sha(JSON.stringify([text, card.id, card.title, words, spec]));
};
const STEPS = { tree: "tree", setup: "setup" }; // of a lock; to a phone all else is `begins`

export class CardStarts {
  // reads: reads.js. starts: starts.js. goesOn: goeson.js, which knows a folder's key and the lock's program. times: for a test.
  constructor({ reads, starts, goesOn, home, appHome, log = () => {}, times = {} }) {
    Object.assign(this, { reads, starts, goesOn, home, appHome, log, times: { answer: ANSWER, runs: RUNS, kept: KEPT, failed: FAILED, ...times }, kept: new Map() });
    const text = async (file) => { const t = await told(fs.promises.readFile(file, "utf8")); if (t === undefined) throw new Error("it can't be read"); return t; };
    this.io = { home: () => home, readTextFile: text, exec: (cmd, args) => this.exec(cmd, args) };
    this.spec = `${appHome}/mods/ws-switcher/bin/herdr-ws-spec`; // what startcard.js calls it
    const starter = (fresh) => cardStarter({
      ...this.io, exec: (cmd, args) => this.exec(cmd, args, fresh), appHome: () => appHome, writeTextFile: async () => { throw new Error("nothing is written here"); }, platform: () => "darwin",
      isThere: async (p) => Boolean(await told(fs.promises.stat(p))), launcher: () => true, knownAgents: async () => [], presetsFor: () => [], specInfo: async () => null,
    });
    Object.assign(this, { starter: starter(false), anew: starter(true) });
    Object.assign(this, { builds: new CardBuilds(this), longest: TASK_LONGEST, busy, off: () => no("not_there") });
    if (reads.gate.names().includes("starts")) reads.gate.add("card_starts", "one", (phone, a, _line, [ws]) => this.answer(phone, ws, a));
  }

  // --- the two ways in ---

  async answer(phone, def, { card, way, on, tap }) {
    let t;
    const late = new Promise((r) => { t = setTimeout(r, this.times.answer, { state: "reading", n: 0 }); });
    const made = this.plan(def, card, { way, on, tap }).then((r) => (r.ways ? this.shown(r, phone) : r)).catch((e) => { if (e?.word === "busy") return { state: "reading", n: 0 }; throw e; });
    try { return await Promise.race([made, late]); } finally { clearTimeout(t); }
  }
  shown({ card, kind, held, ways, way, who, pick, named, text, seen, slices, build, style }, phone) {
    const state = this.reads.gate.running() ? "ready" : "not-running";
    const a = {
      card, kind, held,
      ways: ways.map((w) => ({ way: w.way, ...Object.fromEntries(SHOWN.map((k) => [k, w[k]])), script: w.script && { line: w.script.line, sum: w.script.sum }, no: w.no })), way: way.way,
      who: who.map((x) => x.row), pick, named, text, sum: text === null ? null : sha(text), seen: text === null ? null : seen(text), slices, build, style, face: this.reads.settings.face(phone) !== false,
    };
    return { state, n: parseInt(sha(JSON.stringify([state, a])).slice(0, 12), 16), ...a };
  }

  // For the start, all of it read anew: { row, place, still(), launch(task) } as starts.one() has them, and text, way, tree (what
  // makes the worktree), script: { line, sum, repo, main } or null, name and task: the card, held: its agent by the engine's list. Or { why },
  // when it isn't what the signed text says. The lock isn't looked at: whoever starts it holds that. made: the worktree that was made for
  // this start, by its real path, once its script is over: then what's compared is who starts there and the card's words.
  async find(def, p, _phone, { made = null } = {}) {
    const c = cardOf(p.card), w = wayOf(p.way), look = new Look(), r = await this.plan(def, c.name, { way: w.way, fresh: true, made, look, ...(p.do === "build" && { build: p.slices.split(","), fits: (_text, seen) => seen === c.sum }) });
    if (!r.ways) {
      if (r.state === "gone") return { why: "gone" };
      if (r.why === "spec") return { why: "spec", status: r.status, said: r.said };
      if (r.why === "unread") throw busy();
      return { why: r.why === "long" ? "long" : r.state === "broken" ? "who" : "changed" };
    }
    if (r.kind !== p.do) return { why: "changed" };
    const { way } = r, it = r.who.find((x) => x.row.who === p.who);
    if (way.way !== w.way) return { why: "changed" };
    if (way.no) return { why: { script: "not-allowed", repo: "changed" }[way.no] ?? "place" };
    if (!it) return { why: "who" };
    if (r.text === null || r.seen(r.text) !== c.sum) return { why: "changed" };
    if (!made && (p.place !== way.place || w.branch !== way.branch || p.script !== (way.script?.sum ?? "-"))) return { why: "changed" };
    const { key, at, name, own } = way.at;
    return { ...this.starts.begins(it, { model: p.model, effort: p.effort }, look), place: { key, at, name, ...(own && { own }) }, text: r.text, way: way.way, branch: way.branch, tree: way.tree, script: way.script, name: c.name, task: r.task, held: r.held };
  }

  // The card as its file is now, or null.
  async card(def, name) {
    this.reads.cards.touch(def.id);
    const b = await this.reads.board.one(def.id);
    return b.instead ? null : b.s.cards.find((x) => b.s.entry(x).name === name) ?? null;
  }
  // Where the builders of these slices stood last, as the card's rows say it now, or the slice cards under it: [{ terminal, tab, started }].
  async builders(def, name, slices) {
    const card = await this.card(def, name), b = this.reads.board.here(def.id), low = (v) => String(v ?? "").trim().toLowerCase();
    if (!card || b.instead) return [];
    const its = card.rows?.length ? card.rows : b.s.cards.filter((c) => c !== card && low(c.parent) === low(card.id));
    return its.filter((r) => r.terminal && slices.some((s) => low(s) === low(r.slice))).map(({ terminal, tab, started }) => ({ terminal, tab, started }));
  }
  // Whether that line is still its repo's setup script and allowed on the Mac: what's said if not, or null.
  async barred(ws, repo, line) {
    const s = await loadScripts(this.io, ws).catch(() => null);
    return !s || s.error || !s.allows(repo, "setup", line) ? { is: "no", why: "not-allowed" } : s.scriptOf(repo, "setup").line !== line ? { is: "no", why: "changed" } : null;
  }

  // --- what Start would do ---

  // { card, kind, held, ways, way: the one it's about, who: of starts.all(), pick, named, text, seen(text), … }, or what's said instead: { state, … },
  // { off }. on, tap, build, fits: for the slices of a spec's card (cardbuild.js).
  async plan(def, name, { way: want, on, tap, build = null, fits, fresh = false, made = null, look = new Look() }) {
    const { board, cards } = this.reads;
    if (fresh) cards.touch(def.id);
    let b = await board.one(def.id);
    const find = () => (b.instead ? null : b.s.cards.find((x) => b.s.entry(x).name === name) ?? null), first = find();
    if (first) { await look.mark(first.file); b = board.here(def.id); } // as it is behind the mark
    if (b.instead) return b.instead;
    const { ws } = b, card = find();
    if (!card) return { state: "gone" };
    const not = (why, more) => ({ state: "no", why, ...more });
    if (isGroupCard(card)) return not("group");
    const slices = buildsSlices(card, b.s.cards), its = slices ? withSpec(card, b.s.cards) : card, spec = await this.specOf(ws, its, fresh, look);
    if (spec.why) return not(spec.why, spec.more);
    const seen = seenOf(card, slices ? await this.specText(spec) : null);
    if (slices) return this.builds.plan(b, name, its, spec.info, { on, tap, build, fits, seen, fresh, look });
    if (isSpecCard(card)) return not("slices");
    const [text, ways, held] = await Promise.all([this.words(ws, card, spec, fresh), made ? [await this.madeWay(ws, made)] : this.ways(ws, card, look), this.held(ws, name, card, b.ctx.who)]);
    if (Buffer.byteLength(text) > TASK_LONGEST) return not("long");
    const way = ways.find((w) => w.way === want) ?? ways.find((w) => !w.no) ?? ways[0];
    const who = way.at ? (await this.starts.all(ws, way.at.at, look)).filter((x) => x.row.task !== "after") : [];
    // It may have been switched off while all that was read.
    if (!this.reads.gate.look().on.some((d) => d.id === ws.id)) throw no("not_there");
    return { card: name, kind: "card", held, ways, way, who, ...this.picks(who, card.agent || boardOf(ws).agent), text, seen, task: card, slices: null, build: null, style: null };
  }
  // Who it begins with, as the board looks a name up: a preset first, the workspace's own before those of all, then an agent.
  picks(who, name) {
    const is = ["own", "every", "agent"].map((of) => who.find((x) => x.row.who === `${of} ${name}`)).find(Boolean);
    return is ? { pick: { who: is.row.who, model: is.row.model, effort: is.row.effort }, named: null } : { pick: null, named: short(name, 296) };
  }

  // --- its spec, and the message ---

  // { info: as startcard.js takes it, or null }, or { why, more } when nothing may be started on it.
  async specOf(ws, card, fresh, look) {
    const id = String(card.spec ?? "").trim(), is = (status, said) => ({ why: "spec", more: { status, said } }), taken = cantBuild(null, card);
    if (taken) return is("deleted", taken.why);
    if (!id) return { info: null };
    const said = await this.says(ws.id, ["spec", "show", id, "--json"], fresh), info = readSpecShow(said.out), x = json(said.out.stdout);
    for (const [f, stamp] of said.look.was) look.was.set(f, stamp);
    if (info.state === "unknown") return { why: "unread" };
    const never = cantBuild(info, card);
    if (never) return is(info.state === "gone" ? (info.deleted_at ? "deleted" : "gone") : info.withdrawn_at ? "withdrawn" : "declined", never.why);
    return info.state === "found" && buildRefusal(x) ? is("waits", "Its spec waits for your Accept in Specs.") : { info, look: said.look };
  }
  // The whole text of a spec that's found, as it was when herdr-ws-spec read it, or null.
  async specText({ info, look }) {
    if (info?.state !== "found" || !info.file) return null;
    const text = await told(fs.promises.readFile(info.file, "utf8"));
    if (typeof text !== "string" || !look.same()) throw busy();
    return text;
  }
  // Whether Specs is on here, and what's set for its builds.
  async status(ws, fresh) {
    const { out } = await this.says(ws, ["status", "--json"], fresh), st = out.code === 0 ? json(out.stdout) : null;
    if (typeof st?.on !== "boolean") throw busy();
    return st;
  }
  // The first message, as startCard() makes it.
  async words(ws, card, { info }, fresh) {
    let on = false;
    if (info || normShape(card.shape)) { // else nothing in it goes by that
      ({ on } = specGate(await this.status(ws.id, fresh)));
    }
    const adrTitles = await (fresh ? this.anew : this.starter).adrTitles(ws.id, card.adrs);
    return this.starter.brief({ ...card, specsOn: on, adrTitles, ...(on && info && { specInfo: info }) }, boardOf(ws));
  }

  // --- where ---

  // own, or new, then folder: [{ way, at: the folder it's about as goeson.js place() has it or null, place, name, branch, there, script, no, tree }].
  async ways(ws, card, look) {
    const { places, reading } = await this.starts.folders(ws);
    if (reading) throw busy();
    const [{ tree }, { folder }] = await Promise.all([this.starter.placeOf(ws, card), this.starter.placeOf(ws, card, { worktree: true })]); // the second: the card's folder, whatever worktree it has
    const [f, own] = await Promise.all([this.place(ws, folder, places), tree && this.place(ws, tree, places, true)]);
    const one = async (way, p) => ({ way, at: p.no ? null : p, place: p.key ?? null, name: p.name ?? null, branch: p.no ? null : await this.branch(p.at), there: false, script: null, no: p.no ?? null, tree: null });
    const all = await Promise.all([own ? one("own", own) : this.newTree(ws, card, f, places, look), one("folder", f)]);
    return all.filter(Boolean);
  }
  async madeWay(ws, at) {
    const p = await this.place(ws, at, (await this.starts.folders(ws)).places, true);
    return { way: "new", at: p.no ? null : p, place: p.key ?? null, name: p.name ?? null, branch: p.no ? null : await this.branch(p.at), there: true, script: null, no: p.no ?? null, tree: null };
  }
  // A folder by its path: { key, at, name, own? }, or { no }. Of one that isn't the workspace's nothing is said but that. tree: a
  // worktree, which may have been made a moment ago: then the lists of them, up to 10 seconds old, are read again.
  async place(ws, p, places, tree = false) {
    const at = await told(realOf(p)), is = at && await told(fs.promises.stat(at));
    if (at === undefined || is === undefined) throw busy();
    if (!at) return { no: [ws.root, ...places.map((x) => x.at)].some((d) => d && under(path.resolve(p), d)) ? "gone" : "outside" };
    let its = await this.goesOn.place([ws.id], at);
    if (tree && its.why === "place") { this.reads.files.fence.old(places.filter((x) => x.git).map((x) => x.at)); its = await this.goesOn.place([ws.id], at); }
    if (its.why === "reading") throw busy();
    return !its.key ? { no: "outside" } : is.isDirectory() ? its : { no: "gone" };
  }
  // A worktree of its own, made or to be made from that folder. null: its branch would have a name that Git doesn't take.
  async newTree(ws, card, f, places, look) {
    const w = { way: "new", at: f.no ? null : f, place: f.key ?? null, name: f.name ?? null, branch: null, there: false, script: null, no: f.no ?? null, tree: null };
    if (w.no) return w;
    const head = await this.git(f.at, ["rev-parse", "--quiet", "--verify", "HEAD^{commit}"]);
    if (head.code !== 0) return { ...w, no: "repo" };
    const t = await this.starter.whichWorktree(f.at, card).catch(() => { throw busy(); }), common = await this.common(f.at);
    if (!okBranchName(t.branch) || !isBranch(t.branch)) return null;
    Object.assign(w, { branch: t.branch, there: t.there, tree: { ...t, folder: f.at } });
    // Only the worktrees of its folders' own repos are the workspace's: one of a repo around it, or of one deeper in it, no phone could open.
    if (!places.some((p) => p.git && same(commonOf(p.git), common))) return { ...w, no: "outside", branch: null, tree: null };
    if (t.half) return w; // the start says it: what it goes in isn't whole, or no worktree
    if (t.there) {
      const p = await this.place(ws, t.path, places, true);
      if (p.no || !same(await this.common(p.at), common)) return { ...w, no: "outside", branch: null, tree: null };
      Object.assign(w, { at: p, branch: (await this.branch(p.at)) ?? t.branch });
    }
    return Object.assign(w, await this.script(ws, t, look));
  }
  // { script, no }: the line that would run in it, exactly as it's allowed on the Mac.
  async script(ws, { name: repo, repo: main, path: at, there }, look) {
    for (const f of [scriptsFile(this.io, ws.id), allowedFile(this.io)]) await look.mark(f);
    const s = await loadScripts(this.io, ws.id).catch(() => null);
    if (!s || s.error) return { script: null, no: "script" };
    const { line, allowed } = s.scriptOf(repo, "setup");
    if (!line || (there && await isSetUp(this.io, at))) return { script: null, no: null };
    return allowed ? { script: { line, sum: sha(line), repo, main }, no: null } : { script: null, no: "script" };
  }

  // --- who has it ---

  // { open, starting }, or null: nobody.
  async held(ws, name, card, who) {
    const a = who.known ? agentFor(card, who) : null, has = await this.starting(ws.id, name), lock = await agentGone(has, (at) => this.there(at)) ? null : has;
    if (a && a.state !== "gone") return { open: this.open(a.session, a.made), starting: null };
    return lock && this.saidOf(lock);
  }
  // A session as a phone may open it, or null.
  open(id, made) { const { sessions } = this.reads, s = id ? sessions.at(id, made) : null; return s ? { session: id, made, ws: s.ws, name: sessions.named(id)?.name ?? null } : null; }
  // What a card's lock says to a phone: { open, starting }. One whose agent runs already isn't named by the card yet.
  saidOf({ by, step, since, address }) {
    if (step === "agent") { const t = this.reads.engine.terminals.get(address); return { open: this.open(t?.id, t?.made), starting: null }; }
    return { open: null, starting: { step: STEPS[step] ?? "begins", since: since ?? Date.now(), by: by === "phone" ? "phone" : "mac" } };
  }
  // The card's lock: { by, step, since, address }, or null.
  async starting(ws, name) {
    const { code, stdout } = await this.once(["card", "who", ws, name]);
    if (code !== 0 && code !== 1) this.log("who starts an agent on a card can't be told:", String(code));
    return code === 0 ? saysOf(stdout) : null;
  }
  // What runs in a terminal by the engine's own word, as aliveOn() has it, or null. Throws when it doesn't say. wire: one that's open.
  async there(terminal, tab = null, wire = null) {
    const w = wire ?? await new Wire(this.reads.engine.socket() ?? "").connect();
    try { return aliveOn({ code: 0, stdout: JSON.stringify(await w.call("terminal.get", { terminal }, (t) => t)) }, tab); }
    catch (e) { if (e?.kind === "not_found") return null; throw e; }
    finally { if (!wire) w.close(); }
  }
  // The terminal that a start made which never said so, by what its lock says, or null. Throws when nobody can tell (yet).
  async made(says) {
    if (await this.reads.engine.known() !== "running") throw new Error("the engine isn't running");
    let unsure = false;
    for (const t of this.reads.engine.terminals.values()) {
      const is = t.id.includes("/") ? false : wasMade({ state: t.live ? "live" : "", created_ms: t.made, labels: t.labels }, says);
      if (is) return t.id;
      unsure ||= is === null;
    }
    if (unsure) throw new Error("a terminal that may be its has no name yet");
    return null;
  }
  // Takes it for a start from a phone: cardhold.js hold(), which throws Held when somebody else has it: one whose agent ended counts for nothing. token: whose it is, for one
  // that's given back later, maybe by the next program (owes.js).
  lock(ws, name, token) { return hold({ once: (args) => this.once(args), own: process.pid, there: (at) => this.there(at), find: (says) => this.made(says) }, { ws, card: name, by: "phone", ...(token && { token }) }); }
  async once(args) { const { code, out } = await this.goesOn.ask("/bin/sh", [this.goesOn.once, ...args], { ...process.env, HOME: this.home }); return { code, stdout: out }; }

  // --- the programs ---

  // What herdr-ws-spec says: { out: { code, stdout }, look: the files it goes by }.
  says(ws, args, fresh) {
    const key = JSON.stringify([ws, args]), had = this.kept.get(key), age = had ? Date.now() - had.at : 0;
    if (had && !fresh && (had.over === false || (age >= 0 && age < (had.good ? this.times.kept : this.times.failed) && had.look.same()))) return had.job;
    const k = { at: Date.now(), over: false, good: false, look: new Look(), job: null };
    k.job = (async () => {
      for (let i = 0; ; i++) {
        const began = Date.now(), out = await this.runs(ws, args), file = json(out.stdout)?.file;
        if (typeof file === "string") await k.look.mark(file);
        // One that was saved while it was read is read again.
        if (i < 3 && typeof file === "string" && (await told(fs.promises.stat(file)))?.mtimeMs >= began - 50) { k.look = new Look(); continue; }
        Object.assign(k, { at: Date.now(), over: true, good: out.code === 0 });
        return { out, look: k.look };
      }
    })();
    this.kept.delete(key);
    this.kept.set(key, k);
    if (this.kept.size > 200) this.kept.delete(this.kept.keys().next().value);
    return k.job;
  }
  async runs(ws, args) {
    const { papers } = this.reads;
    return run(papers.node, [papers.bin, "--workspace", ws, ...args], { cwd: this.home, env: { HOME: this.home, PATH: await papers.path() }, timeout: this.times.runs });
  }
  // What startcard.js and treescripts.js run here, and nothing else. PATH: the person's, for a Git that needs their programs.
  async exec(cmd, args, fresh = false, timeout = this.times.runs, PATH = null) {
    if (cmd === this.spec) { const i = args.indexOf("--workspace"); return (await this.says(args[i + 1], args.toSpliced(i, 2), fresh)).out; }
    const git = await gitPath(), env = { HOME: this.home, LC_ALL: "C", PATH: [git && path.dirname(git), PATH, await this.reads.papers.path()].filter(Boolean).join(":") };
    if (cmd === "git" && git) return run(git, [...GIT, ...args], { cwd: "/", env, timeout });
    if (cmd === "sh") return run("/bin/sh", args, { cwd: "/", env, timeout: this.times.runs });
    return { code: 127, stdout: "", stderr: "" };
  }
  async git(at, args, timeout, PATH) { const r = await this.exec("git", ["-C", at, ...args], false, timeout, PATH); if (r.code === null) throw busy(); return r; }
  // What's checked out there, or null.
  async branch(at) { const r = await this.git(at, ["symbolic-ref", "--quiet", "--short", "HEAD"]), b = r.stdout.replace(/\n$/, ""); return r.code === 0 && isBranch(b) ? b : null; }
  // The git folder that all worktrees of its repo share, by its real path.
  async common(at) { const r = await this.git(at, ["rev-parse", "--path-format=absolute", "--git-common-dir"]); return r.code === 0 ? (await told(realOf(r.stdout.replace(/\n$/, "")))) ?? "" : ""; }
}
// The same of a folder's git folder, as the fence has it: a worktree's is an entry of its repo's worktrees.
export const commonOf = (git) => (path.basename(path.dirname(git)) === "worktrees" ? path.dirname(path.dirname(git)) : git);
// code: null when it didn't end by itself.
const run = (file, args, { timeout, ...o }) => new Promise((done) => execFile(file, args, { ...o, timeout, killSignal: "SIGKILL", maxBuffer: 64e6 }, (e, stdout, stderr) => done({ code: e ? (typeof e.code === "number" ? e.code : null) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") })));
