// A phone starts a spec from an idea: who would shape it and where (`spec_starts`), and what start.js does besides for that kind (`do spec`).
//
// What starts, where, on which branch and with which words is what Specs' Start a spec does in Herdr's window (ws-specs launch.js), by the same
// rules (pickfacts.js, prdrafter.js, startcard.js). No document goes along, and in a workspace that keeps specs out of its repos it's always out.
// plan() makes the page's answer and what a signed text is compared with, so those can't be two things.
//
// In a repo it gets a worktree on a branch of its own, made once and taken back whole when no agent came of it. MAKE is one program
// (steprun.js), whose process stands in the start's note before it does anything:
//   - Git makes the branch only when nobody has that name, and writes this start's number into its reflog as the first line. So two
//     starts at once never have one branch, and whose it is stands in the repo alone: its name comes from the idea, and stands in no note, log or list.
//   - Then the worktree, in a folder that isn't there yet.
// undo() finds both by that number. The worktree gets a name of the start's own first, beside where it was, and is looked at then: nobody's path leads
// there any more, and the same idea started again can't get that folder. As it was made it goes by Git, also when Git left it half made. With anything
// else in it, also what Git ignores, or when Git can't say, it goes whole into the Trash (trash.js), so nothing of anybody's is lost. A commit
// on the branch, a lock of somebody's, another branch in it, or a folder that somebody moved keeps both. The start's note says which folder it was, and
// that it goes, each before it's done: only then is one that isn't there one that this start took. What can't be taken back within three looks stays: the
// log says so, and the phone hears `left`. A repo that isn't there now uses up no look: until it's back nobody can tell.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import * as K from "../knobs.js";
import { startOf } from "../phonestartfacts.js";
import { PICK_NAMES, PICK_ORDER, START_TAB, defaultBranch, freeBranch, launchPlan, pickFrom, specBranch, specTask, tabName, takenBranches, treeSlug, usableRepo, whereChips, whereStart } from "../pickfacts.js";
import { parsePrSetting } from "../prdrafter.js";
import { parsePreset } from "../presetfacts.js";
import { programAt } from "../skipfacts.js";
import { tildeOf } from "../buildfacts.js";
import { REPO_SPECS } from "../specfacts.js";
import { no as stop, short } from "./homes.js";
import { placeKey, same } from "./fence.js";
import { gitPath } from "./git.js";
import { Look } from "./starts.js";
import { ask, needed, told } from "./disk.js";
import { commonOf } from "./cardstarts.js";
import { saidOf } from "./startlook.js";
import { mask } from "./secret.js";
import { StepRun, lives, nameOf } from "./steprun.js";
import { away, goes, inoOf } from "./trash.js";

const ANSWER = 2000;    // ms a page waits; then it's `reading`
const NAMES = 50;       // how many names are tried for a branch
const LOOKS = 3;        // how often it's tried to take one back
const AGAIN = 5;        // how often the folders are asked again right after a worktree was made: they're being read then
const SHELL = 10000;    // ms for the person's shell to say its PATH
const EACH = 1000;      // how often it's looked whether the engine is there, after this program began
const MOMENT = 1000;    // after which a worktree without a branch is one whose Git was ended
const NONE = "0".repeat(40);

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = (p) => String(p ?? "").split("/").pop();
const no = (why, more) => ({ is: "no", why, ...more });
const busy = () => stop("busy", "it isn't read yet");
const gone = () => Object.assign(new Error("its repo isn't there now"), { away: true }); // start.js: it's no look, and nobody can tell
const devOf = (f) => { try { return fs.statSync(f).dev; } catch { return null; } };
const isThere = (f) => { try { fs.lstatSync(f); return true; } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; } };
const markOf = (act) => `herdr-phone ${act}`;
const tailOf = (act) => `-not-started-${act}`; // behind a worktree's first name while it's taken back. It's called that in the Trash too

// In the repo: $1 git, $2 the commit, $3 what the reflog says, then a branch and its folder each. What Git says of a name that's taken is only said
// when none was free.
const MAKE = `git=$1 at=$2 mark=$3 said=; shift 3
while [ $# -gt 1 ]; do
  if ! [ -e "$2" ] && ! [ -L "$2" ]; then
    said=$("$git" update-ref --create-reflog -m "$mark" "refs/heads/$1" "$at" ${NONE} 2>&1) && exec "$git" worktree add "$2" "$1"
  fi
  shift 2
done
printf '%s\\n' "\${said:-No name is free for its branch.}"
exit 1`;

export class SpecStarts {
  // cards: cardstarts.js, which knows herdr-ws-spec, Git and the board's rules for worktrees. shell: the person's. times: for a test.
  constructor({ reads, starts, start, goesOn, cards, shell, home, appHome, log = () => {}, times = {} }) {
    Object.assign(this, { reads, starts, start, goesOn, cards, home, appHome, log, times: { answer: ANSWER, ...times }, repos: new Map(), dirs: new Map(), tried: new Map(), paths: new Map(), stamps: new Map(), sought: new Set(), seeking: false });
    this.steps = new StepRun({ dir: path.join(start.dir, "specruns"), start, shell, home, log, times });
    this.asks = new StepRun({ dir: this.steps.dir, start, shell, home, log, times: { ...times, long: Math.min(SHELL, this.steps.times.long) } });
    this.bin = goes;
    if (!reads.gate.names().includes("starts")) return;
    reads.gate.add("spec_starts", "one", (phone, a, line, [ws]) => this.answer(phone, ws, a, line));
    start.more.set("spec", this);
    this.clock = setInterval(() => { if (start.stopped) clearInterval(this.clock); else if (reads.engine.state === "running") { clearInterval(this.clock); this.seeks(); } }, EACH).unref();
  }

  // --- the two ways in ---

  async answer(phone, def, { place }, line) {
    const face = this.reads.settings.face(phone) !== false, bare = { place: null, places: [], who: null, named: null, seen: null, face };
    let t;
    const late = new Promise((r) => { t = setTimeout(r, this.times.answer, { state: "reading" }); });
    const made = this.plan(def, { want: place ?? null, phone }).catch((e) => { if (e?.word === "busy") return { state: "reading" }; throw e; });
    const r = await Promise.race([made, late]).finally(() => clearTimeout(t));
    if (r.state === "reading") { this.reads.files.hears(line, "spec_starts", def.id); return { state: "reading", n: 0, ...bare }; }
    this.reads.gate.unfollow(line, "spec_starts");
    if (r.state === "off") return { off: "specs" };
    const state = r.state !== "ready" || this.reads.gate.running() ? r.state : "not-running", { key = null } = r.spot ?? {};
    const a = { ...bare, place: key, places: (r.spots ?? []).map((s) => ({ place: s.key, name: s.name, branch: s.start?.name ?? null })), who: r.who?.row ?? null, named: r.who?.named ?? null, seen: r.seen ?? null };
    return { state, n: parseInt(sha(JSON.stringify([state, a])).slice(0, 12), 16), ...a };
  }

  // For the start, all of it read anew. made: the worktree that was made for it, by its real path.
  async find(def, p, phone, { made = null, run } = {}) {
    const look = new Look();
    let r;
    for (let i = 1; !r; i++) try { r = await this.plan(def, { want: p.place, phone, fresh: true, at: made, look }); } catch (e) { if (e?.word !== "busy" || !made || i === AGAIN) throw e; await sleep(200); }
    if (r.state === "off") return { why: "off", off: "specs" };
    if (["no-folder", "no-branch"].includes(r.state)) return { why: r.there ? "changed" : "place" };
    if (r.state !== "ready") return { why: r.state === "broken" ? "changed" : "who" };
    const { spot, who, st } = r, tree = made ? run.tree : null;
    if (who.row.who !== p.who || r.seen !== p.seen) return { why: "changed" };
    if (made || !spot.start) this.dirs.set(`${p.phone}-${p.n}`, made ? `${made}/${REPO_SPECS}` : st.specsDir);
    return {
      row: who.row, launch: who.launch, still: () => look.same(), // Specs' switch and the workspace's file are among what it looked at
      place: { key: spot.key, at: made ?? spot.at, name: spot.name, ...(spot.own && !made && { own: true }) }, repo: spot.start ? spot : null,
      text: (typed) => this.words(def, st, spot, typed, tree ?? this.treeFor(r.root, spot, specBranch(typed))),
    };
  }
  // Its tab is called as Specs in the window calls it. A branch's name comes from the idea, so it's in that label and nowhere else.
  goes(_f, run) { return { name: run.tree ? tabName(run.tree.branch) : START_TAB }; }
  // The specs of that worktree or workspace are looked at from here on.
  after(p, it) {
    const key = `${p.phone}-${p.n}`, dir = this.dirs.get(key);
    this.dirs.delete(key);
    this.sought.add(`${it.id} ${it.made}`);
    if (dir) this.reads.papers.expects?.(p.ws, dir, { id: it.id, made: it.made });
  }
  // The same for those of an earlier program, which live on: by the label and what's noted of that start. Its folder is where the engine began it. What
  // can't be told yet is asked again at the next look.
  async seeks() {
    const { engine, gate, papers } = this.reads;
    if (this.seeking || engine.state !== "running") return;
    this.seeking = true;
    try {
      for (const t of [...engine.terminals.values()]) {
        const key = `${t.id} ${t.made}`, s = t.live && !t.id.includes("/") && !this.sought.has(key) ? startOf(t.labels) : null, x = s && this.start.presses.of(s);
        const p = x?.what === "start" && x.state === "in" && x.ws === s.ws ? this.start.parts(x) : null, def = p?.do === "spec" && gate.look().on.find((d) => d.id === x.ws);
        if (!def) continue;
        try {
          const dir = await this.specsAt(def, p, t.began);
          this.sought.add(key);
          if (dir) papers.expects?.(def.id, dir, { id: t.id, made: t.made });
        } catch (e) { if (e?.word !== "busy") this.log("a spec's folder:", e?.code ?? e?.name); }
      }
    } finally { this.seeking = false; }
  }
  // Where an agent that was begun in that folder makes its spec, or null: a phone may not look there.
  async specsAt(def, p, began) {
    const at = began ? await told(ask("real", began)) : null, its = at && await this.place(def, at);
    if (at === undefined) throw busy();
    if (!its) return null;
    return its.key === p.place ? (await this.status(def, false, new Look())).specsDir ?? null : `${at}/${REPO_SPECS}`;
  }

  // --- what Start a spec would do ---

  // { state: "ready", st: what herdr-ws-spec says, spots, spot, who, seen, root }, or as far as it came: broken, off, no-folder (there: the folder is
  // there and no spec goes in it), no-branch (the repos are there, and none has one to start from), no-agent. at: the folder the agent gets, when that's another one than the spot's.
  async plan(def, { want = null, phone, fresh = false, at = null, look = new Look() }) {
    if (def.error) return { state: "broken" };
    const st = await this.status(def, fresh, look);
    if (!st.on) return { state: "off" };
    await look.mark(`${this.appHome}/settings.json`);
    const [repos, root] = await Promise.all([this.spots(def, st), this.cards.starter.worktreeRoot()]), spots = repos.filter((s) => s.start !== null);
    if (!spots.length || (want !== null && !spots.some((s) => s.key === want))) return { state: !spots.length && repos.length ? "no-branch" : "no-folder", spots, there: want !== null && await this.isOne(def, want) };
    // Specs' first is that of the repo used last, and here that's this phone's last.
    const last = want ?? this.last(phone, def.id), first = spots.find((s) => s.key === last) ?? spots.find((s) => s.name === whereStart({ repos: spots, keep: st.keep })) ?? spots[0];
    const who = await this.who(def, st, at ?? first.at, look), all = { st, spots, spot: first, who, root };
    if (!who.row) return { state: "no-agent", ...all };
    // All that the Mac puts around an idea, for one that stands for all of them.
    const seen = sha(JSON.stringify([first.key, first.start, this.words(def, st, first, "idea", this.treeFor(root, first, specBranch("idea")))]));
    return { state: "ready", ...all, seen };
  }
  // herdr-ws-spec status. For a page what it said a moment ago is good while the two files that switch Specs are the same.
  async status(def, fresh, look) {
    const files = [`${def.dir}/workspace.jsonc`, `${this.home}/.herdr/settings.jsonc`];
    for (const f of files) await look.mark(f);
    const stamp = files.map((f) => look.was.get(f)).join("\n"), old = this.stamps.get(def.id) !== stamp;
    this.stamps.set(def.id, stamp);
    return this.cards.status(def.id, fresh || old);
  }
  // Where a spec can be kept: [{ key, at, name, own, … }], a repo with ok, repo (as its worktrees' folder is called), start (null: none) and taken besides.
  async spots(def, st) {
    if (whereStart({ repos: st.repos, keep: st.keep }) === "out") {
      const at = st.root ? await told(ask("real", st.root)) : null, p = at && await this.place(def, at);
      if (at === undefined) throw busy();
      return p ? [p] : [];
    }
    const { places, reading } = await this.starts.folders(def);
    if (reading) throw busy();
    const all = await Promise.all(whereChips(st.repos).slice(0, -1).map(async (name) => {
      const at = await told(ask("real", st.repos.find((r) => r.name === name && usableRepo(r)).path));
      if (at === undefined) throw busy();
      const p = at && await this.place(def, at), its = p && await this.repo(at, places);
      return its && { ...p, ...its, name, ok: true };
    }));
    return all.filter(Boolean);
  }
  // A folder as goeson.js place() has it, or null: it isn't one of this workspace's, or isn't there.
  async place(def, at) {
    const is = await told(ask("stat", at)), p = await this.goesOn.place([def.id], at);
    if (is === undefined || p.why === "reading") throw busy();
    return p.key && is?.isDirectory() ? p : null;
  }
  // What a branch in that repo needs, as ws-specs launch.js repoInfo() asks for it; start is null when there's nothing to start from. Or null: its
  // worktrees would be where no phone may look (cardstarts.js newTree()).
  async repo(at, places) {
    const git = (...args) => this.cards.git(at, args);
    const [dir, refs, head, init, cur] = await Promise.all([
      git("rev-parse", "--path-format=absolute", "--git-common-dir"), git("for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"), git("symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"),
      git("config", "--get", "init.defaultBranch"), git("rev-parse", "--abbrev-ref", "HEAD"),
    ]);
    const real = dir.code === 0 ? await needed(ask("real", dir.stdout.replace(/\n$/, ""))) : null, names = refs.stdout.split("\n").filter(Boolean);
    if (!real || !places.some((p) => p.git && same(commonOf(p.git), real))) return null;
    const start = defaultBranch({ originHead: head.code === 0 ? head.stdout : "", refs: new Set(names), initDefault: init.stdout, current: cur.stdout });
    return { repo: this.cards.starter.repoOf(dir.stdout).name, start: names.length ? start : null, taken: takenBranches(refs.stdout) };
  }
  // Whether a key is that of a folder of the workspace's that's there.
  async isOne(def, key) {
    const at = await this.folderOf(def, key);
    return Boolean(at && (await needed(ask("stat", at)))?.isDirectory());
  }
  async folderOf(def, key) {
    let late = null;
    for (const p of [def.root, ...def.listed]) { const at = p ? await needed(ask("real", p)).catch((e) => { late = e; }) : null; if (at && placeKey(def.id, at) === key) return at; }
    if (late) throw late; // it may be that one
    return null;
  }
  // The place of a phone's last spec in a workspace, or null.
  last(phone, ws) {
    let last = null;
    for (const x of this.reads.gate.look().on.some((d) => d.id === ws) ? this.start.presses.known()?.values() ?? [] : []) {
      const p = x.what === "start" && ["in", "begun"].includes(x.state) && x.phone === phone?.id && x.ws === ws && !(last?.at > x.at) ? this.start.parts(x) : null;
      if (p?.do === "spec") last = { at: x.at, place: p.place };
    }
    return last?.place ?? null;
  }

  // Who shapes it: { row, launch } as starts.js begins() has them, or { named }: the one that isn't here, or takes no first message.
  async who(def, st, folder, look) {
    await look.mark(`${this.appHome}/shared.json`);
    const window = this.starts.window(), launcher = window["workspaces.launcher"] === true, file = `${this.appHome}/mods/ws-specs/spec.md`;
    let preset = (await this.starts.presets(def, look)).find((p) => p.name === "spec");
    if (!preset) { const text = await look.needs(file); if (typeof text === "string") preset = { ...parsePreset("spec", file, text, "every"), text }; }
    if (!preset || preset.error) return { named: "spec" };
    const here = new Map();
    for (const k of PICK_ORDER) { const e = await this.goesOn.entry(k, look); if (e) here.set(k, e); }
    const { start: pick } = pickFrom({ pick: parsePrSetting(await look.needs(`${this.home}/.herdr/settings.jsonc`), "spec"), status: st, installed: [...here.keys()] });
    const plan = (task) => split(launchPlan({ preset, pick, run: here.get(pick.agent)?.run ?? null, launcher, task }, K), launcher), bare = plan("");
    if (!bare) return { named: "spec" };
    const { argv, system } = bare, its = argv.slice(programAt(argv)), app = base(its[0]);
    if (!here.has(app)) return { named: short(PICK_NAMES[app] ?? app, 296) };
    const files = new Map(), read = async (f) => { if (!files.has(f)) files.set(f, look.text(f)); const t = await files.get(f); if (t === undefined) throw new Error("it can't be read"); return t; };
    // The launcher reads the preset's account out of the file it's handed, and only for the preset's own agent.
    const mine = K.words(preset.command), account = system && base(mine[programAt(mine)]) === app ? preset.account : undefined;
    const asks = await this.starts.asks(argv, folder, account, read, () => this.starts.env.said(), look), { model, effort } = this.starts.knobs(its, await this.starts.lists(window, look));
    return {
      row: { who: `${preset.scope} spec`, name: here.get(app).name, kind: "preset", app, text: this.starts.plain(preset.description), sum: sha(`${JSON.stringify(argv)}\n${sha(preset.text)}`), asks, sign: asks !== "yes", model, effort, models: [], efforts: [], task: "first", pics: false },
      launch: (task = "") => { const l = plan(task); return { argv: l.argv, task: launcher ? l.task : this.starts.lastWord(l), ...(system && { checked: preset.text }) }; },
    };
  }

  // The message, as launch.js startSpec() makes it.
  words(def, st, spot, text, tree) {
    const where = spot.start ? { kind: "repo", repo: spot.name, path: tildeOf(tree.path, this.home), branch: tree.branch, base: spot.start.name, fresh: true } : { kind: "out", dir: tildeOf(st.specsDir ?? "", this.home) };
    return specTask({ workspace: def.id, wsName: st.name || def.id, text, where, inRepoFlag: st.keep === "out" });
  }
  treeFor(root, spot, branch) { return { path: `${root}/${spot.repo}/${treeSlug(branch)}`, branch }; }

  // --- its worktree ---

  async prepare(run, f) {
    if (!f.repo || run.made) return null;
    const { x } = run, { at, start, taken, repo } = f.repo, commit = (await this.cards.git(at, ["rev-parse", "--quiet", "--verify", `${start.ref}^{commit}`])).stdout.trim();
    if (!commit) return no("changed");
    const root = await this.cards.starter.worktreeRoot(), want = specBranch(run.task), names = [];
    for (const has = new Set(taken); names.length < NAMES; ) { const b = freeBranch(want, has); has.add(b); names.push(this.treeFor(root, { repo }, b)); }
    this.start.step(run, f, "tree");
    this.repos.set(nameOf(x), at);
    const r = await this.steps.runs(run, "tree", ["/bin/sh", "-c", MAKE, "sh", (await gitPath()) ?? "git", commit, markOf(x.act), ...names.flatMap((n) => [n.branch, n.path])], at, (_step, pids) => {
      const its = pids.filter((p) => p !== process.pid);
      if (String(x.note?.pids) !== String(its)) this.start.step(run, f, "tree", { pids: its });
    });
    const failed = () => no("tree", { said: saidOf(r.text, { home: this.home, mask }) });
    if (r.code !== 0) return failed();
    const own = await this.ours(at, x.act), tree = names.find((n) => n.branch === own?.branch);
    if (!tree || await this.cards.starter.halfOf(tree.path, repo)) return failed();
    run.tree = tree;
    this.notes(x, { made: inoOf(tree.path) });
    try { return { made: (run.made = fs.realpathSync.native(tree.path)) }; } catch { return failed(); }
  }
  // The branch a start made, by the first line of its reflog: { branch, commit: where it was made }, or null.
  async ours(repo, act, among = "spec/*") {
    const r = await this.cards.git(repo, ["log", "-g", `--branches=${among}`, "--format=%gD%x09%H%x09%gs"]), first = new Map();
    if (r.code !== 0) throw new Error("Git doesn't say whose the branches are");
    for (const l of r.stdout.split("\n")) { const [name, commit, ...said] = l.split("\t"); if (commit) first.set(name.slice(0, name.lastIndexOf("@{")).replace(/^refs\/heads\//, ""), { commit, said: said.join("\t") }); } // the newest comes first
    const its = [...first].filter(([, f]) => f.said === markOf(act));
    if (its.length > 1) throw new Error("its branch was copied");
    return its.length ? { branch: its[0][0], commit: its[0][1].commit } : null;
  }
  // The worktrees of a repo: [{ path, HEAD, branch, locked }].
  async trees(repo) {
    const r = await this.cards.git(repo, ["worktree", "list", "--porcelain", "-z"]);
    if (r.code !== 0) throw new Error("Git doesn't say its worktrees");
    return r.stdout.split("\0\0").filter(Boolean).map((t) => Object.fromEntries(t.split("\0").filter(Boolean).map((l) => { const i = l.indexOf(" "); return i < 0 ? [l, ""] : [l.slice(0, i), l.slice(i + 1)]; })));
  }

  // --- what outlives this program, and what's taken back ---

  // Whether what a start began still runs, though the program that began it ended: its process by its number, and by what it runs, which has the start's.
  runsOn(x) {
    return (x.note?.pids ?? []).some((pid) => {
      if (!Number.isInteger(pid) || pid < 2 || pid === process.pid || !lives(pid)) return false;
      try { return execFileSync("/bin/ps", ["-ww", "-o", "args=", "-p", String(pid)], { timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).toString().includes(`${nameOf(x)}.tree`); } catch (e) { return e?.status !== 1; }
    });
  }
  // Answers { left: true } when something of it stays. Throws: it's asked again.
  async undo(x) {
    const key = nameOf(x);
    if (!x.note && !this.repos.has(key)) return; // it never came to its worktree
    while (this.runsOn(x)) { if (this.start.stopped) throw new Error("the Mac's part ends"); await sleep(100); }
    let left = false;
    try { await this.takesBack(x); } catch (e) {
      const n = (this.tried.get(key) ?? 0) + 1;
      if (e?.away || this.start.stopped) throw e;
      this.tried.set(key, n);
      if (n < LOOKS) throw e;
      this.log("a spec's worktree or its branch stays:", e?.word ?? e?.message);
      left = true;
    }
    this.tried.delete(key);
    this.repos.delete(key);
    this.paths.delete(key);
    this.dirs.delete(key);
    return left ? { left } : null;
  }
  // The repo of a start: as this program knows it, by the workspace's list, or by the worktrees that are there. Throws gone().
  async repoOf(x) {
    const def = this.reads.gate.look().all.find((d) => d.id === x.ws);
    for (const at of [this.repos.get(nameOf(x)), def && await this.folderOf(def, this.start.parts(x)?.place)]) if (at && await this.isRepo(at)) return at;
    const root = await this.cards.starter.worktreeRoot(), ls = async (d) => (await needed(ask("names", d))) ?? [], seen = new Set();
    for (const r of await ls(root)) for (const t of await ls(`${root}/${r}`)) {
      const common = t.startsWith("spec-") ? commonAt(entryOf(`${root}/${r}/${t}`)) : null;
      if (!common || seen.has(common)) continue;
      seen.add(common);
      if (await this.ours(common, x.act).catch(() => null)) return common;
    }
    throw gone();
  }
  // Whether a folder has a repo of its own: without one Git takes that of a folder around it.
  async isRepo(at) {
    const r = await this.cards.git(at, ["rev-parse", "--path-format=absolute", "--git-dir"]), dir = r.code === 0 && realAt(r.stdout.replace(/\n$/, ""));
    return Boolean(dir) && [realAt(`${at}/.git`), entryOf(at), realAt(at)].includes(dir);
  }
  // The PATH that a terminal of the person's has, which Git had when it made the worktree: null when their shell doesn't say it.
  async path(x) {
    const file = `${this.steps.dir}/${nameOf(x)}.said`;
    try { await this.asks.runs({ x }, "path", ["/bin/sh", "-c", 'printf %s "$PATH" > "$1"', "sh", file], "/", () => {}); return fs.readFileSync(file, "utf8") || null; } catch (e) { if (this.start.stopped) throw e; return null; } finally { this.steps.gone(file); }
  }
  // Where trash.js may put a worktree when there's no command for the Trash: beside the workspaces, while that's on its disk, so it's only renamed.
  beside(at) {
    const root = `${this.home}/.herdr/workspaces`, dev = devOf(`${root}/.trash`) ?? devOf(root);
    return dev !== null && dev === devOf(at) ? root : null;
  }
  // What it takes to go on when this program ends, on the disk before it's done. A full disk keeps nothing from being taken back.
  notes(x, more) {
    const note = { ...x.note, ...more };
    try { this.start.presses.step(x, x.step, note); } catch (e) { x.note = note; this.log("a start that's undone:", e?.code ?? e?.name); }
  }
  // The rule: every command that removes, moves or forgets acts on a path that this start made or gave (its first one, its new name), compared
  // whole, never on one found by an ending, a branch or a part of a name.
  // Throws in its own words, none of Git's: a branch's name stands in those.
  async takesBack(x) {
    const repo = await this.repoOf(x), own = await this.ours(repo, x.act), tail = tailOf(x.act);
    if (!own) {
      if (await this.ours(repo, x.act, "*") || (await this.trees(repo)).some((t) => t.worktree.endsWith(tail) || (t.detached === "" && x.note?.made && inoOf(t.worktree) === x.note.made))) throw new Error("its branch has another name, or none");
      return;
    }
    // Before the first look, for a shell may take seconds, and once: with the disk away it's looked again and again.
    const key = nameOf(x), PATH = this.paths.get(key) ?? await this.path(x);
    this.paths.set(key, PATH ?? "");
    const { branch, commit } = own, ref = `refs/heads/${branch}`, git = (...args) => this.cards.git(repo, args, this.steps.times.long), common = await this.cards.common(repo);
    // Its first path as Git has it, without a link in it, and its name while it goes. dir: null while the disk of the worktrees is away.
    const root = await this.cards.starter.worktreeRoot(), its = `${root}/${this.cards.starter.repoOf((await git("rev-parse", "--path-format=absolute", "--git-common-dir")).stdout).name}`;
    const dir = linkless(its) ?? (linkless(root) && !isThere(its) ? `${linkless(root)}/${base(its)}` : null), first = `${dir ?? its}/${treeSlug(branch)}`, mine = first + tail;
    const half = (t) => t.locked === "initializing", unnamed = (t) => !t.branch && half(t) && /^0+$/.test(t.HEAD), isAt = (t, p) => Boolean(t.worktree) && same(t.worktree, p), inIts = (t) => isAt(t, first) || isAt(t, mine);
    const find = async () => { const all = await this.trees(repo); return all.find((t) => t.branch === ref) ?? all.find(inIts); };
    // Whether that folder, and no link to it, is this branch's worktree.
    const isIts = (at) => { try { return leadsTo(at, common) && [`ref: ${ref}`, NONE].includes(fs.readFileSync(`${entryOf(at)}/HEAD`, "utf8").trim()); } catch { return false; } };
    // It as it is now: { worktree: where Git has it, at: where it is, or null, ino }, or undefined. Throws when somebody has a hand in it.
    const look = async () => {
      if ((await git("rev-parse", "--quiet", "--verify", ref)).stdout.trim() !== commit) throw new Error("something was committed on it");
      let tree = await find();
      // Git writes the branch into a new worktree a moment after it's there. One that still has none then is one whose Git was ended.
      if (tree && unnamed(tree)) { await sleep(MOMENT); tree = await find(); }
      if (!dir && (await this.trees(repo)).some((t) => (t.branch === ref || unnamed(t)) && !isThere(t.worktree))) throw gone();
      if (tree && !inIts(tree)) throw new Error("it's checked out elsewhere");
      if (tree && tree.branch !== ref && !unnamed(tree)) throw new Error("something else is checked out in it");
      if (tree && tree.locked !== undefined && !half(tree)) throw new Error("somebody locked it");
      const ino = inoOf(mine);
      if (isThere(mine)) {
        if (ino !== x.note?.took && !isIts(mine)) throw new Error("another folder has its name");
        return { ...tree, at: mine, ino };
      }
      if (!tree) { if (leadsTo(first, common)) throw new Error("Git doesn't know its folder any more"); return; }
      if (isThere(tree.worktree)) return { ...tree, at: tree.worktree, ino: inoOf(tree.worktree) };
      if (!linkless(root)) throw gone(); // the whole disk of the worktrees is away
      if (!x.note?.goes) throw new Error("somebody moved it");
      return { ...tree, at: null };
    };
    let tree = await look();
    if (tree) {
      const removes = async (t) => (await this.cards.git(repo, ["worktree", "remove", ...(half(t) ? ["-f", "-f"] : []), "--", t.worktree], this.steps.times.long, PATH)).code === 0;
      if (tree.at && tree.at !== mine) {
        if (!isIts(tree.at)) throw new Error("another folder is in its place");
        this.notes(x, { took: tree.ino });
        await git("worktree", "move", ...(half(tree) ? ["-f", "-f"] : []), "--", tree.at, mine);
        tree = await look();
        // One with submodules Git doesn't move. By its number: what's there now may be another one.
        if (tree?.at && tree.at !== mine) {
          try { if (tree.ino === x.note.took) fs.renameSync(tree.at, mine); } catch {}
          tree = await look();
        }
        if (tree?.at && tree.at !== mine) throw new Error("it can't be moved");
      }
      if (tree?.at) {
        this.notes(x, { goes: true });
        try {
          // Where Git doesn't know that it was moved it can't remove it.
          const clean = isAt(tree, mine) && await this.asMade(mine, PATH, half(tree) ? commit : null);
          if (!clean && inoOf(mine) !== tree.ino) throw new Error("somebody moved it");
          if (!(clean && await removes(tree)) && (tree = await look())?.at) await this.bins(mine, tree.ino);
        } catch (e) {
          // It didn't go, and somebody may move it from here on. (A Git that was ended may have removed it.) Where Git has it by its first name, it's called that again.
          if (isThere(mine) || e?.word !== "busy") this.notes(x, { goes: false });
          try { if (isAt(tree, first) && inoOf(mine) === tree.ino && !isThere(first)) fs.renameSync(mine, first); } catch {}
          throw e;
        }
      }
      const rest = await find();
      if (rest && (!inIts(rest) || isThere(rest.worktree) || !await removes(rest))) throw new Error("Git doesn't remove it");
    }
    if ((await git("update-ref", "-d", ref, commit)).code !== 0) throw new Error("Git doesn't take its branch away");
  }
  // Whether nothing is in a worktree but what Git put there, whatever the person has Git leave out. False also when Git can't say. half: the commit of
  // one that Git left half made. It has no index yet, and files may be missing.
  async asMade(at, PATH, half) {
    const entry = entryOf(at), git = (...args) => this.cards.git(at, args, this.steps.times.long, PATH);
    if (!entry) return false; // Git would speak of a repo around it
    try {
      if (half) {
        if (String(fs.readdirSync(at)) === ".git") return true;
        fs.rmSync(`${entry}/index.lock`, { force: true });
        if ((await git("read-tree", half)).code !== 0) return false;
      }
      // Git calls a file clean that it was told not to look at: a small letter, or S, which is right for one that isn't there.
      const files = await git("ls-files", "-v", "-z");
      if (files.code !== 0 || files.stdout.split("\0").some((f) => /^[a-z]/.test(f) || (f[0] === "S" && isThere(`${at}/${f.slice(2)}`)))) return false;
      const r = await git("status", "--porcelain", "--untracked-files=normal", "--ignored=traditional", "--ignore-submodules=none");
      return r.code === 0 && r.stdout.split("\n").every((l) => !l || (half && l.startsWith(" D ")));
    } catch { return false; }
  }
  // The folder of a worktree into the Trash, whole: only while it's the one that was looked at.
  async bins(at, ino) {
    const r = await this.bin(at, ino, (f) => away(f, this.beside(f)));
    if (!r.to) throw new Error(r.no ? "it doesn't go into the Trash" : "another folder is in its place");
  }
  // Folders of what's over go. A Git that another program began has the same ten minutes.
  tidy() {
    this.seeks();
    const { dir, times } = this.steps, { presses, runs } = this.start;
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) {
      const [, phone, act, what] = /^(.+)-([0-9a-f]{16})\.(tree|path|said)$/.exec(n) ?? [], x = act && presses.of({ phone, act });
      if (!act || runs.has(`${phone} ${act}`)) continue;
      if (x?.state !== "begun" || (what === "tree" && !this.runsOn(x))) this.steps.gone(path.join(dir, n));
      else if (what === "tree" && this.start.now() - x.at > times.long) for (const pid of x.note.pids) try { process.kill(-pid, "SIGKILL"); } catch {}
    }
  }
}
// A command as launchPlan() has it, without the message: { argv, task, system: the launcher gets the preset's file }.
function split(plan, launcher) {
  if (!plan) return null;
  const argv = [...plan.argv], at = launcher ? argv.findIndex((w) => base(w) === "herdr-ws-agent") : -1;
  const task = at >= 0 && argv[at + 1] === "--task" ? argv.splice(at + 1, 2)[1] : plan.task;
  return { argv, task, system: at >= 0 && argv[at + 1] === "--instructions" };
}
// Git's own folder for the worktree at a path, by its real path, and the one that all worktrees of its repo share. Null: there's none.
function entryOf(at) {
  try { const [, to] = /^gitdir: (.+)\n?$/.exec(fs.readFileSync(`${at}/.git`, "utf8")) ?? []; return to ? fs.realpathSync.native(path.resolve(at, to)) : null; } catch { return null; }
}
// Whether a folder, not a link to one, says of itself that it's a worktree of the repo with that common folder, also when that repo doesn't know it any more.
function leadsTo(at, common) {
  try {
    const [, to] = fs.lstatSync(at).isDirectory() ? /^gitdir: (.+)\n?$/.exec(fs.readFileSync(`${at}/.git`, "utf8")) ?? [] : [], up = to && path.dirname(path.resolve(at, to));
    return Boolean(up) && path.basename(up) === "worktrees" && same(fs.realpathSync.native(path.dirname(up)), common);
  } catch { return false; }
}
// A path without a link in it, in the letters it's asked with, as Git writes a worktree's. Null: it isn't there.
const linkless = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const realAt = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const commonAt = (entry) => (entry && commonOf(entry) !== entry ? commonOf(entry) : null);
