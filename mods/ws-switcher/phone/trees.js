// The worktrees of a workspace, for a phone: the list with what each holds and who is in it, one looked at before it's taken away, and the
// two presses, which are long steps (longs.js, treejobs.js).
//
//   trees { ws, follow? }     by repo, newest commit first. The nudge `code` when a new reading says something else
//   tree_look { ws, place }   one, with what would be lost
//   tree_update { ws, place, act, seen }          trees_remove { ws, act, trees: [{ place, seen }], text?, sig? }
//
// When a branch is behind, when one is finished and when Update is offered are the Worktrees screen's own rules (treesfacts.js). Who is in one
// comes from the engine, never from the window. What isn't known stands in the way of a removal: it's never taken for "nothing".
// A big folder and a slow disk take longer than a phone waits: then it gets what was read last, with `reading`, and hears of the rest.

import fs from "node:fs";
import { execFile } from "node:child_process";
import * as facts from "../treesfacts.js";
import { readBase, readCounts } from "../treeupdate.js";
import { clean, ghWhy } from "../mergefacts.js";
import { GIT_SH, reachWord, refsBusy } from "../syncfacts.js";
import * as boxed from "./git.js";
import { carries, ignoredNames, inside, seenOf, sessionsIn, sessionsOf, stateOf } from "./treeread.js";
import { itemsOf } from "./prs.js";
import { REMOVE, UPDATE, ended, scriptIo, scriptOf, whyKept } from "./treejobs.js";
import { masked } from "./does.js";
import { holds, same } from "./fence.js";
import { treeOf } from "./boardrows.js";
import { gh, read, toolEnv } from "./tools.js";

const TIMES = { wait: 1800, every: 30000, tick: 1000, sizes: 2000, github: 60000, disk: 10000, late: 30000, nudged: 5000 }; // ms: an answer waits; a followed list is read again; how often that's looked; between two nudges of sizes; a reading of GitHub counts; a look through a whole folder; when one that wasn't through is asked again; whoever asks this soon after a nudge asks because of it
const ROWS = 200, FILES = 200, SAID = 50, MOST = 20; // MOST: of one press
const HOUR = 3600000, DU = 30000;
const DISKS = 4, OLD = 300000; // disks: looks through a whole folder at once, and ms that one counts for the list. A press looks anew
const PR = "headRefName,state,number,url,headRefOid,isCrossRepository,title,isDraft,mergeable,baseRefName";
const no = (why, more) => ({ is: "no", why, ...more });
const said = (text, most = 300) => clean(masked(text), most);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref(); });

export class Trees {
  // reads: reads.js. remotes, longs, does: of the same names. socket(): the engine's. hand(ws, phone, { pr?, at, card? }): who has it in hand, as this phone may know it (trouble.js), or null.
  // git, github, times: for a test.
  constructor({ reads, remotes, longs, does, socket, dir, home, hand = () => null, git = boxed, github = gh, now = Date.now, log = () => {}, times = {} }) {
    Object.assign(this, { gate: reads.gate, reads, fence: remotes.files.fence, remotes, longs, does, socket, dir, home, hand, git, github, now, log, times: { ...TIMES, ...times }, last: new Map(), nudged: new Map(), going: new Map(), prs: new Map(), fetched: new Map(), fetching: new Set(), sizes: new Map(), queue: new Map(), sizing: null, disks: new Map(), looking: [], told: new Map(), timer: null });
    const { gate } = this;
    gate.add("trees", "one", (phone, args, _line, [def]) => this.list(def, args, phone), null, false, { what: "code", key: (_a, on) => on[0].id })
      .add("tree_look", "one", (phone, { place }, _line, [def]) => this.look(def, place, phone.id))
      .add("tree_update", "one", (phone, a, _line, [def]) => this.update(phone, def, a), null, false, null, true)
      .add("trees_remove", "one", (phone, a, _line, [def]) => this.remove(phone, def, a), null, false, null, true);
    longs.kind("tree-update", { ...UPDATE, ended: (_end, { ws }) => this.anew(ws) }).kind("tree-remove", { ...REMOVE, stands: ({ done }) => ({ ...(done && { done }) }), ended: (_end, { ws }) => this.anew(ws) });
    gate.onOff(() => { for (const ws of [...this.last.keys(), ...this.going.keys()]) this.forget(ws); this.told.clear(); }); // what was read may name what's off by now
  }
  stop() { clearInterval(this.timer); this.timer = null; this.queue.clear(); }

  // --- the list ---

  follows(ws) { return [...(this.gate.watching ?? [])].some((l) => !l.over && l.follows?.get("trees")?.key === ws); }
  async list(def, args, phone) {
    if (def.error) return { at: this.now(), repos: [], finished: 0 };
    const ws = def.id;
    if (args.follow === true) this.timer ??= setInterval(() => this.tick(), this.times.tick).unref();
    // Who asks because of the nudge gets what was read for it. A new reading would take as long again, end in the next nudge, and so on for ever.
    const kept = this.last.get(ws)?.answer;
    if (kept && !this.going.has(ws) && performance.now() - (this.nudged.get(ws) ?? -Infinity) < this.times.nudged) { if (args.follow === true) this.told.set(ws, this.word(kept)); return this.answer(ws, kept, true, phone); }
    const job = this.read(ws), one = this.going.get(ws), fresh = await Promise.race([job, wait(this.times.wait)]), whole = Boolean(fresh) && !one.over;
    if (one.over) this.read(ws).catch(() => {});
    const r = whole ? fresh : this.last.get(ws)?.answer ?? this.going.get(ws)?.part() ?? { at: this.now(), repos: [], finished: 0 };
    if (!whole) this.told.delete(ws); // it hears of the end, also when that says what was said before
    else if (args.follow === true) this.told.set(ws, this.word(r));
    return this.answer(ws, r, whole, phone);
  }
  // What only counts for one phone, or by now: the steps under way, who has it in hand, and the sizes known.
  async answer(ws, r, whole, phone) {
    const repos = await Promise.all(r.repos.map(async (g) => ({ ...g, rows: await Promise.all(g.rows.map(async ({ keys, ...x }) => { const size = this.sizes.get(keys.at)?.bytes, busy = this.longs.busy(`git:${keys.git}`, phone.id), hand = await this.handOf(ws, phone, keys); return { ...x, ...(size != null && { size }), ...(hand && { hand }), ...(busy && { busy, can: { update: false, remove: false }, why: { ...x.why, update: "running", remove: "running" } }) }; })) })));
    return { ...r, ...(!whole && { reading: true }), repos };
  }
  // One whose records can't be read is said without it: whoever hands it over looks again.
  async handOf(ws, phone, { at, pr, card }) { try { return await this.hand(ws, phone, { at, ...(pr && { pr }), ...(card && { card }) }); } catch (e) { this.log("who has a worktree in hand:", String(e?.message ?? e).slice(0, 200)); return null; } }
  word({ at: _at, ...r }) { return JSON.stringify(r); }
  read(ws) {
    const had = this.going.get(ws);
    if (had) return had.job;
    const one = { repos: [], part: () => this.whole(one.repos) };
    one.job = this.make(ws, one).then((answer) => { if (!one.over) this.last.set(ws, { answer, at: performance.now() }); return answer; }).finally(() => {
      if (one.over) return; // from before something was switched or done: nobody gets it any more
      this.going.delete(ws);
      const answer = this.last.get(ws)?.answer;
      if (answer && this.follows(ws) && this.told.get(ws) !== this.word(answer)) { this.told.set(ws, this.word(answer)); this.nudged.set(ws, performance.now()); this.gate.nudge("code", ws); }
    });
    one.job.catch((e) => { if (e?.word !== "not_there") this.log("worktrees:", String(e?.message ?? e).slice(0, 300)); });
    this.going.set(ws, one);
    return one.job;
  }
  // What was read, and what's being read, is from before: it's in no answer that isn't on its way yet.
  forget(ws) { this.last.delete(ws); this.again(ws); }
  again(ws) { this.nudged.delete(ws); const one = this.going.get(ws); if (one) one.over = true; this.going.delete(ws); }
  // Something changed them: they're read anew. What was read stands until that's in, and then only with `reading`.
  anew(ws) { this.fence.old(this.gate.look().on.filter((d) => d.id === ws).flatMap((d) => this.fence.tops(d))); this.again(ws); if (this.follows(ws)) this.read(ws).catch(() => {}); }
  whole(repos, more = {}) {
    let left = ROWS, n = 0;
    const out = repos.map(({ rows, ...g }) => { const some = rows.slice(0, left); left -= some.length; n += rows.length - some.length; return { ...g, rows: some }; });
    return { at: this.now(), ...more, repos: out, finished: out.flatMap((g) => g.rows).filter((x) => x.finished).length, ...(n > 0 && { more: n }) };
  }

  // Whether another repo lies in the folder (inside), as the list says it: looked for a few at a time, and kept for a while.
  own(at) {
    const had = this.disks.get(at);
    if (had && performance.now() - had.from < had.old) return had.job;
    const free = this.looking.length < DISKS ? null : this.looking.shift(), job = (async () => { await free; return inside(at, this.times.disk); })();
    this.looking.push(job.catch(() => {}));
    this.keeps(at, job);
    return job;
  }
  // One that wasn't through says nothing of the folder, so it's asked again soon after it ended.
  keeps(at, job) {
    const one = { from: performance.now(), old: OLD, job };
    this.disks.set(at, one);
    job.then((is) => { if (is === "late") Object.assign(one, { from: performance.now(), old: this.times.late }); }, () => {});
  }

  // The repos behind the places: [{ common, main, name, runs, trees: [{ place, repo, whole }] }]. runs: the repo git is asked in.
  async groups(ws) {
    const ground = await this.fence.ground(ws), by = new Map(), all = await Promise.all(ground.places.filter((p) => !p.gone && p.git).map(async (place) => { const repo = await this.git.repoOf(ground, place.at); return repo && !repo.why ? { place, repo, whole: this.remotes.whole(ground, repo) && same(repo.top, place.at) } : null; }));
    for (const it of all) if (it) by.set(it.repo.common, [...(by.get(it.repo.common) ?? []), it]);
    // What a repo that isn't this workspace's alone says of itself could name what isn't, so it's in no list.
    return [...by].map(([common, its]) => ({ common, its: its.filter((x) => x.whole) })).filter((g) => g.its.length).map((g) => ({ ...g, runs: g.its.find((x) => x.place.kind !== "tree")?.repo ?? g.its[0].repo }));
  }
  ask(repo) { return async (args) => { const r = await this.git.run(repo, args, { within: 20000 }); return { code: r.code, out: r.out.toString("utf8") }; }; }
  io(repo) { const ask = this.ask(repo); return { facts, git: async (_folder, args) => { const r = await ask(args); return { ok: r.code === 0, out: r.out.trim(), err: "" }; } }; }
  // A repo's worktrees that are places here, with what's the same for all: { main, name, base, …, trees: [{ place, repo, x, locked, others }] }.
  async repoOf(g) {
    const io = this.io(g.runs), r = await this.git.run(g.runs, ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"]);
    if (r.code !== 0) return null;
    const text = r.out.toString("utf8"), list = facts.parseList(text), main = text.split("\n")[0].slice(9), others = list.map((x) => x.path);
    const trees = g.its.map(({ place, repo }) => { const x = list.find((o) => same(o.path, place.at)); return x && !x.main ? { place, repo, x, others, locked: facts.lockedReason(text, x.path) } : null; }).filter(Boolean);
    return { main, name: facts.repoName(main), io, trees, ...(await readBase(io, main)) };
  }

  async make(ws, one) {
    const sessions = sessionsOf(this.socket()), groups = await this.groups(ws), names = await this.remotes.of(ws), cards = this.cards(ws), archive = scriptIo(this.home);
    let trouble = null;
    await Promise.all(groups.map(async (g) => {
      const r = await this.repoOf(g);
      if (!r) return;
      const its = names.repos.filter((n) => n.places.some((p) => g.its.some((x) => x.place.key === p.key))), on = its.find((n) => n.remote === "origin") ?? its[0] ?? null;
      const [counts, prs, script] = await Promise.all([readCounts(r.io, r.main, r.base, r.behindRef), r.trees.length && on ? this.pulls(on) : { map: new Map() }, scriptOf(archive, ws, r.name)]);
      trouble ??= prs.trouble ?? null;
      const known = await this.here(g.runs, r.trees.map((t) => prs.map?.get(t.x.branch)?.head));
      const out = { ...(on && { repo: on.key }), name: r.name, base: facts.baseShort(r.base), ...(this.fetched.get(g.common)?.at && { fetched: this.fetched.get(g.common).at }), ...(this.fetched.get(g.common)?.trouble && { trouble: this.fetched.get(g.common).trouble }), rows: [] };
      one.repos.push(out);
      const rows = await Promise.all(r.trees.map(async (t) => {
        try { return await this.row({ ws, t, r, counts, pr: prs.map ? prs.map.get(t.x.branch) ?? null : undefined, on, known, sessions: await sessions, cards, script }); } catch (e) { this.log("a worktree:", String(e?.message ?? e).slice(0, 200)); return null; }
      }).map((p) => p.then((row) => { if (row) { out.rows.push(row); out.rows.sort((a, b) => b.touched - a.touched); } })));
      if (this.follows(ws)) this.fetch(ws, g.common, g.runs, r.fetch);
      return rows;
    }));
    one.repos.sort((a, b) => (a.name < b.name ? -1 : 1));
    this.measure(ws, one.repos.flatMap((g) => g.rows).slice(0, ROWS).map((x) => x.keys.at));
    return this.whole(one.repos, trouble ? { trouble } : {});
  }
  // Which of these commits are in the repo: a pull request's last head may never have been fetched.
  async here(repo, heads) {
    const out = new Set();
    for (const h of new Set(heads.filter((x) => /^[0-9a-f]{40,64}$/.test(x ?? "")))) if ((await this.git.run(repo, ["cat-file", "-e", `${h}^{commit}`])).code === 0) out.add(h);
    return out;
  }
  // pr: undefined when GitHub couldn't be asked, null when there's none.
  async row({ ws, t, r, counts, pr, on, known, sessions, cards, script }) {
    const { place, repo, x, others, locked } = t, ask = this.ask(repo), s = await stateOf(ask, { at: place.at, gitDir: repo.git, merged: known.has(pr?.head) ? pr.head : null, own: await this.own(place.at) }), c = counts.get(s.branch) ?? {};
    let { ahead = null, behind = null, at = 0 } = c;
    if (s.branch && pr?.state === "OPEN" && !facts.prBase(pr, r.base).own) { const n = await ask(["rev-list", "--count", `HEAD..${facts.prBaseRef(pr, r.base, r.behindRef, r.fetch?.remote)}`]); behind = n.code === 0 ? Number(n.out) : null; }
    if (!s.branch) at = Number((await ask(["log", "-1", "--format=%ct"])).out) || 0;
    const mine = sessions && sessionsIn(sessions, place.at, others), tree = { branch: s.branch, head: s.head, dirty: s.files.length, ahead, behind, pr: pr ?? null };
    const remove = whyKept({ carried: carries(place.at, others), locked, sessions: mine, s }) ?? (script.line && !script.allowed ? "script" : null), update = this.updateWhy({ tree, r, s, mine });
    const finished = Boolean(pr?.head) && facts.finished(tree, Boolean(mine?.length)) && !s.unpushed && !s.loose && remove === null, card = cards.find((x) => same(x.at, place.at)), who = this.who(ws, mine ?? []);
    return {
      keys: { at: place.at, git: repo.git, pr: pr && on ? itemsOf(on, pr.number, pr.url) : null, card: card?.card.id ?? null },
      place: place.key, seen: seenOf({ place: place.key, branch: s.branch, head: s.head, base: r.base }), ...(s.branch && { branch: said(s.branch, 250) }), head: s.head, folder: said(place.name, 120), ...(behind !== null && { behind }), ...(ahead !== null && { ahead }),
      open: s.files.length, unpushed: s.unpushed, ...(s.ignored.length > 0 && { ignored: s.ignored.length }), ...(pr && { pr: this.prOf(pr, on) }), sessions: who, ...(mine === null && { unsure: true }), ...(locked !== null && { locked: { ...(locked && { said: said(locked) }) } }), ...(card && { card: card.card }), ...(s.midway && { midway: true }), ...(finished && { finished }),
      touched: at * 1000, can: { update: update === null, remove: remove === null }, ...((update || remove) && { why: { ...(update && { update }), ...(remove && { remove }) } }),
    };
  }
  prOf(pr, on) { return { ...(on && { repo: on.key }), number: pr.number, state: pr.state.toLowerCase(), ...(pr.draft && pr.state === "OPEN" && { draft: true }), ...(pr.conflicts && pr.state === "OPEN" && { conflicts: true }) }; }
  // Why Update isn't offered, or null. The screen's rule, and besides nobody at work there: a merge under an agent's hands changes files it has read.
  updateWhy({ tree, r, s, mine }) {
    if (s.midway) return "midway";
    if (!s.branch) return "branch";
    if (facts.kindOf(tree) === "open") return "pr";
    const b = facts.updateButton(tree, r.base);
    if (!b) return "none";
    return b.off ? "dirty" : mine === null ? "engine" : this.works(mine) ? "session" : null;
  }
  works(mine) { return mine.some((x) => { const t = this.reads.engine.terminals.get(x.id); return !t || t.made !== x.made || t.status?.state === "working" || t.status?.state === "blocked"; }); }
  // Those this phone may see by their names, as the list of sessions has them, and of the others only that there's one.
  who(ws, mine) { const its = this.reads.sessions.by.get(ws) ?? []; return mine.map((x) => { const s = its.find((y) => y.id === x.id && y.made === x.made); return s ? { session: s.id, name: s.name, state: s.state } : { name: "a session", state: null }; }); }
  cards(ws) {
    const now = this.gate.look(), def = now.on.find((d) => d.id === ws);
    try { return this.reads.cards.of(def, now).filter((e) => e.card?.worktree).map((e) => { const at = treeOf(e.card, def, this.home); let real = at; try { real = fs.realpathSync(at); } catch {} return { at: real, card: { id: said(e.card.id, 40), title: said(e.card.title, 200) } }; }); } catch { return []; }
  }

  // --- GitHub, and what's fetched ---

  // The newest pull request of each branch of a repo, kept for a minute: { map } or { trouble }.
  async pulls({ key, host, repo }) {
    const had = this.prs.get(key);
    if (had && performance.now() - had.at < this.times.github) return had.job;
    const job = this.github(["pr", "list", "--repo", host === "github.com" ? repo : `${host}/${repo}`, "--state", "all", "--limit", "300", "--json", PR], { home: this.home, dir: this.dir, within: 30000 }).then((r) => { if (r.code === 0) return { map: facts.parsePrs(r.stdout) }; this.prs.delete(key); const why = ghWhy(r); return { trouble: { why: why ?? "refused", ...(!why && { said: said(facts.firstLine(r.stderr)) }) } }; });
    this.prs.set(key, { at: performance.now(), job });
    return job;
  }
  // The base, each five minutes while the page is open. Nothing waits for it.
  fetch(ws, common, repo, spec) {
    const had = this.fetched.get(common);
    if (!spec || this.fetching.has(common) || !facts.fetchDue({ seen: true, last: had?.tried, now: this.now() })) return;
    this.fetching.add(common);
    const go = () => read("/bin/sh", ["-c", GIT_SH, "git", "fetch", "--quiet", "--no-tags", spec.remote, spec.branch], { env: toolEnv(this.home, this.dir), cwd: repo.top, within: 60000 });
    go().then((r) => (r.code !== 0 && refsBusy(r.stderr) ? go() : r)).then((r) => {
      const tried = this.now(), why = r.code === 0 ? null : r.code === null ? "slow" : reachWord(r.stderr) ?? "refused";
      this.fetched.set(common, { tried, at: why ? had?.at : tried, ...(why && { trouble: { why, ...(why === "signed_out" && { at: "git" }) } }) });
    }).catch(() => {}).finally(() => { this.fetching.delete(common); if (this.follows(ws)) this.read(ws).then(() => {}, () => {}); });
  }
  tick() {
    const list = [...new Set([...(this.gate.watching ?? [])].filter((l) => !l.over).map((l) => l.follows?.get("trees")?.key).filter(Boolean))];
    if (!list.length) return this.stop();
    for (const ws of list) if (!this.going.has(ws) && performance.now() - (this.last.get(ws)?.at ?? -Infinity) >= this.times.every) this.read(ws).catch(() => {});
  }

  // --- sizes: one folder at a time, after the answer ---

  measure(ws, list) {
    for (const at of list) {
      const had = this.sizes.get(at), stamp = stampOf(at);
      if (stamp && !(had && had.stamp === stamp && this.now() - had.read < HOUR)) this.queue.set(at, { ws, stamp });
    }
    this.sizing ??= this.weigh().finally(() => { this.sizing = null; });
  }
  async weigh() {
    let last = performance.now();
    const news = new Set(), tell = () => { for (const ws of news) this.gate.nudge("code", ws); news.clear(); last = performance.now(); };
    while (this.queue.size) {
      const [at, { ws, stamp }] = this.queue.entries().next().value;
      this.queue.delete(at);
      const bytes = facts.duBytes(await new Promise((r) => { execFile("/usr/bin/du", ["-sk", at], { timeout: DU, encoding: "utf8" }, (_e, stdout) => r({ stdout })); }));
      this.sizes.set(at, { bytes, stamp, read: this.now() });
      if (bytes !== null) news.add(ws);
      if (performance.now() - last >= this.times.sizes) tell();
    }
    tell();
  }

  // --- one of them ---

  // All that's to be known of one before anything is done to it: { place, repo, main, r, t, s, mine, seen, … }, or { why: "mac" }.
  async one(ws, key, full = true) {
    const may = await this.longs.may(ws, key);
    if (may.why) return may;
    const { place, repo } = may, r = await this.repoOf({ its: [{ place, repo }], runs: repo }), t = r?.trees[0];
    if (!t) return { why: "mac", place, repo }; // the main checkout, or git doesn't know it
    const sessions = await sessionsOf(this.socket()), ground = await this.fence.ground(ws), others = [...t.others, ...ground.places.map((p) => p.at)];
    const on = (await this.remotes.of(ws)).repos.find((n) => n.places.some((p) => p.key === key)) ?? null, prs = on ? await this.pulls(on) : { map: new Map() }, pr = prs.map?.get(t.x.branch) ?? null, known = await this.here(repo, [pr?.head]);
    const merged = known.has(pr?.head) ? pr.head : null, own = full && await inside(place.at, this.times.disk), s = await stateOf(this.ask(repo), { at: place.at, gitDir: repo.git, merged, own, full }), mine = sessions && sessionsIn(sessions, place.at, others), script = await scriptOf(scriptIo(this.home), ws, r.name);
    if (full) this.keeps(place.at, Promise.resolve(own));
    const why = whyKept({ carried: carries(place.at, others), locked: t.locked, sessions: mine, s }) ?? (script.line && !script.allowed ? "script" : null);
    return { place, repo, r, t, s, mine, on, pr, merged, script, kept: why, seen: seenOf({ place: key, branch: s.branch, head: s.head, base: r.base }) };
  }
  async look(def, key, phone) {
    const o = await this.one(def.id, typeof key === "string" ? key : "");
    if (o.why) return { at: this.now(), place: key, open: { count: 0, files: [] }, unpushed: { count: 0, commits: [] }, sessions: [], can: false, why: o.why };
    const { place, repo, s, mine, pr, on, t, script } = o, busy = this.longs.busy(`git:${repo.git}`, phone), why = busy ? "running" : o.kept, size = this.sizes.get(place.at)?.bytes;
    if (size == null) this.measure(def.id, [place.at]);
    const branch = s.branch && said(s.branch, 250);
    return {
      at: this.now(), seen: o.seen, place: place.key, ...(branch && { branch }), head: s.head, ...(size != null && { size }),
      open: { count: s.files.length, files: s.files.slice(0, FILES).map((f) => ({ path: said(f.path, 1000), letter: f.letter })) }, unpushed: { count: s.unpushed, commits: s.commits.slice(0, SAID).map((c) => said(c.said)) },
      ...(s.loose > 0 && { loose: s.loose }), ...(s.ignored.length > 0 && { ignored: { count: s.ignored.length, names: ignoredNames(s.ignored).map((n) => said(n)) } }), sessions: this.who(def.id, mine ?? []), ...(t.locked !== null && { locked: { ...(t.locked && { said: said(t.locked) }) } }),
      ...(pr && { pr: this.prOf(pr, on) }), ...(script.line && { script: script.allowed ? "runs" : "waits" }), ...(busy && { busy }), can: why === null, ...(why && { why }), ...((why === null || why === "busy") && s.lost && { sign: { item: place.key, branch: s.branch ?? "-", head: s.head, lost: s.lost } }),
    };
  }

  // Whether this folder lies in a worktree that a step is taking away, also one that began before this program did: nothing starts there. Without
  // waiting, for it's asked right before an agent is started. Who starts first is seen by the step, which asks the engine at its very last.
  leaves(at) {
    for (const o of new Set(this.longs.held.values())) if (o.what === "tree-remove") {
      let job;
      try { job = JSON.parse(fs.readFileSync(`${o.dir}/job.json`, "utf8")); } catch { continue; } // it's over
      if (job.trees.some((t) => !t.kept && holds(t.at, at))) return true;
    }
    return false;
  }

  // --- the presses ---

  nameOf(o) { return `${o.r.name} · ${said(o.s.branch ?? o.place.name, 100)}`; }
  update(phone, def, { place, act, seen }) {
    const ws = def.id;
    return this.does.once({ phone, ws, what: "tree-update", act, asked: [place, seen] }, async (run) => {
      const o = await this.one(ws, typeof place === "string" ? place : "", false);
      if (o.why) return no(o.why);
      if (o.seen !== seen) return no("changed", { now: await this.look(def, place, phone.id) });
      if (o.s.midway || !o.s.branch) return no(o.s.midway ? "midway" : "branch");
      if (o.s.files.length) return no("dirty", { open: o.s.files.length });
      if (o.mine === null || this.works(o.mine)) return no(o.mine === null ? "engine" : "session");
      const job = { place, seen, tree: o.place.at, git: o.repo.git, main: o.r.main, branch: o.s.branch, head: o.s.head };
      return this.longs.go(run, { ws, keys: UPDATE.keys(job), job, look: { what: "tree-update", ws, on: this.nameOf(o).slice(0, 120) }, by: { was: o.s.head } });
    });
  }
  remove(phone, def, { act, trees, text, sig }) {
    const ws = def.id, list = Array.isArray(trees) ? trees.map((t) => ({ place: String(t?.place ?? ""), seen: String(t?.seen ?? "") })) : [], signs = text !== undefined || sig !== undefined;
    return this.does.once({ phone, ws, what: "tree-remove", act, asked: [list, text ?? null, sig ?? null] }, async (run) => {
      if (!list.length || list.length > MOST || new Set(list.map((t) => t.place)).size !== list.length || (signs && list.length !== 1)) return no("text");
      const p = signs ? this.does.signed(run, { text, sig }, "remove") : null;
      if (p?.why) return no(p.why);
      const all = [];
      for (const t of list) {
        const o = await this.one(ws, t.place), s = o.s, kept = o.why ?? (this.longs.busy(`git:${o.repo.git}`) ? "running" : o.kept);
        const signed = p && p.p.item === t.place && p.p.seen === t.seen && p.p.branch === (s?.branch ?? "-") && p.p.head === s?.head && p.p.lost === s?.lost;
        // Only not looked through in time (busy): the job does that itself, with more of it, before anything goes.
        const goes = (!kept || kept === "busy") && o.seen === t.seen && (p ? signed : !s.lost);
        all.push({ o, t: { place: t.place, seen: t.seen, at: o.place?.at, git: o.repo?.git, main: o.r?.main, repo: o.r?.name, branch: s?.branch ?? null, head: s?.head, bare: s?.bare ?? null, ignored: s?.ignored ?? [], merged: o.merged ?? null, size: this.sizes.get(o.place?.at)?.bytes ?? null, ...(!goes && { kept: kept && kept !== "busy" ? kept : "changed" }) } });
      }
      const goes = all.filter((x) => !x.t.kept), job = { socket: this.socket(), trees: all.map((x) => x.t) };
      // Nothing of it can go, so nothing is begun.
      if (!goes.length) { const { is: _is, why, ...more } = ended(job.trees, job.trees.map((t) => ({ is: "kept", why: t.kept }))); return no(why, more); }
      const on = goes.map((x, i) => (i ? said(x.o.s.branch ?? x.o.place.name, 100) : this.nameOf(x.o))).join(", ");
      return this.longs.go(run, { ws, keys: REMOVE.keys(job), job, look: { what: "tree-remove", ws, on: clean(on, 120), ...(goes.some((x) => x.t.bare) && { how: "lost" }) }, by: { places: goes.map((x) => x.t.place) } });
    });
  }
}
const stampOf = (at) => { try { return String(fs.statSync(at).mtimeMs); } catch { return null; } };
