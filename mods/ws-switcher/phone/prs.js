// Pull requests for a phone, read from GitHub: a workspace's open ones, one page, one file of it, and how one stands before it's merged.
//
//   prs { ws, follow?, fresh? }                 the open ones of each repo of the workspace that's on GitHub
//   pr { ws, repo, number, follow?, fresh? }    one: its text, checks, reviews, what was said and its files
//   pr_file { ws, repo, number, path, head, from?, upto?, most?, mark? }   what one file changes, in parts as changes_file has them
//   pr_look { ws, repo, number, method? }       how it stands right now, for Merge: never from what was kept
//
// repo is a name of the Mac's own (tools.js repoKey), and counts only while remotes.js finds that repo in the workspace. What GitHub said is kept
// in memory alone, for these are other people's texts. An old answer goes out with its time, and `reading` while a new one is on its way; the nudge
// `code` says that it's there. Nothing here writes, on this computer or on GitHub. What others wrote is only ever text in a field.

import crypto from "node:crypto";
import path from "node:path";
import { prKeys } from "../handbook.js";
import { METHODS, clean, mergeLabel, pickMethod, prRef, unpushedArgs } from "../mergefacts.js";
import { LOOK_QUERY, PAGE_QUERY, lastOf, linkOf, listOf, listQuery, pageOf, pullOf, repoOf, reviewOf, whyNot } from "../prreadfacts.js";
import { prRef as cardRef, prUnits } from "../slicetable.js";
import * as boxed from "./git.js";
import { no } from "./homes.js";
import { partOf, takeApart } from "./patch.js";
import { PrRead } from "./prread.js";

const AGAIN = 10000, FRESH = 5000;           // ms within which a next call gets what's there; when somebody pulled the list down or pressed Check again
const OLD = 60000;                           // ms from which on an answer waits for a new one
const OLD_WAITS = 4000, NEW_WAITS = 4500;    // ms it waits for it, with an old one there and without
const EACH = 60000, RUNS = 15000, SELDOM = 300000; // ms between two readings of what's followed; while checks run or GitHub can't be reached; when little is left of GitHub's limit
const LOOK = 12000, HERE = 6000, BESIDE = 300; // ms: GitHub's part of a look, this computer's part, and what a page waits for its card
const PAGES = 40, FILES = 20, REPOS = 20;    // pages and lists of files that are kept; repos in one question
const PATCHES = 20000;

const low = (s) => String(s ?? "").toLowerCase();
const later = (ms, v = null) => { let t; const p = new Promise((r) => { t = setTimeout(r, Math.max(0, ms), v); }); p.end = () => clearTimeout(t); return p; };
const within = async (job, ms, v = null) => { const t = later(ms, v); try { return await Promise.race([job, t]); } finally { t.end(); } };
export const itemOf = ({ host, repo }, number) => low(`${host}/${repo}#${number}`);
// All it's called by whoever has it in hand (handbook.js prKeys), without their "pr:". now: its address as GitHub gives it, or the repo's name there.
export const itemsOf = ({ host, repo }, number, now) => prKeys(!now || /^https?:/.test(now) ? now : `https://${host}/${now}/pull/${number}`, { host, repo, number }).map((k) => k.slice(3));
const seenOf = (facts) => crypto.createHash("sha256").update(JSON.stringify(facts)).digest("hex");
const away = (e) => ["offline", "slow"].includes(e.trouble?.why);
const LETTERS = { added: "A", removed: "D", renamed: "R", copied: "A" };

export class Pulls {
  // agents(top): who works in a checkout, { agents: [{ session?, name }], unsure? }. hand(ws, phone, { pr, at?, card? }): who has it in hand, or null. read, git, times: for a test.
  constructor({ reads, remotes, longs, home, dir, agents = () => ({ agents: [], unsure: true }), hand = async () => null, read = null, git = boxed, times = {}, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, gate: reads.gate, remotes, longs, agents, hand, git, now, log, lists: new Map(), pages: new Map(), files: new Map(), lines: new Map(), timer: null, opens: null });
    this.times = { again: AGAIN, fresh: FRESH, old: OLD, oldWaits: OLD_WAITS, newWaits: NEW_WAITS, each: EACH, runs: RUNS, seldom: SELDOM, tick: 1000, ...times };
    this.read = read ?? new PrRead({ home, dir, now, log });
    const follows = { what: "code", key: (_args, on) => on[0].id }, after = (call) => (line, ok, _word, args) => this.heard(call, line, ok, args), one = (fn) => (phone, args, _line, [def]) => (def.error ? this.reads.files.broken(def) : fn(phone, def, args));
    this.gate.add("prs", "one", one((phone, def, args) => this.list(phone, def, args)), after("prs"), false, follows)
      .add("pr", "one", one((phone, def, args) => this.page(phone, def, args)), after("pr"), false, follows)
      .add("pr_file", "one", one((_phone, def, args) => this.file(def.id, args)))
      .add("pr_look", "one", one((phone, def, args) => this.look(phone, def.id, args)));
  }
  stop() { clearInterval(this.timer); this.timer = null; this.lines.clear(); }

  // --- what's kept, and when it's read anew ---

  // { value, at, tried, trouble, job, owed: workspaces that were told it's being read }
  kept(map, key, most) {
    let e = map.get(key);
    if (e) map.delete(key); else e = { value: null, at: 0, tried: -Infinity, trouble: null, job: null, again: false, owed: new Set() };
    map.set(key, e);
    for (const [k, x] of map) { if (map.size <= most) break; if (x !== e && !x.job) map.delete(k); }
    return e;
  }
  // One reading of a thing at a time, whoever asks. fn() → { value } or { trouble }, and { value, trouble } when some of it came.
  reads1(e, fn, tell) {
    if (e.job) return e.job;
    return (e.job = Promise.resolve().then(fn).catch((x) => { this.log("a pull request:", String(x?.stack ?? x).slice(0, 1000)); return { trouble: { why: "refused", said: "gh gave no answer" } }; }).then((r) => {
      const was = JSON.stringify([e.value, e.trouble]), first = e.tried === -Infinity && !e.value; // whoever asked first has it as an answer, or is owed it
      if (r.value) { e.value = r.value; e.at = this.now(); }
      e.trouble = r.trouble ?? null;
      e.tried = this.now();
      e.job = null;
      const owed = [...e.owed];
      e.owed.clear();
      tell(owed, !first && was !== JSON.stringify([e.value, e.trouble]));
      if (e.again) { e.again = false; this.reads1(e, fn, tell); } // something was done to it while it was read
    }));
  }
  // What there is of it by the time an answer has to go. began: when the call came. Whether a new one is still on its way.
  async have(e, ws, fn, tell, { began, fresh = false, stale = false }) {
    const { times: t } = this, now = this.now();
    if ((stale && !e.trouble) || now - e.tried >= (fresh ? t.fresh : t.again) || now < e.tried) this.reads1(e, fn, tell);
    if (!e.job || (e.value && !stale && !fresh && now - e.at < t.old)) return false;
    await within(e.job, began + (e.value ? t.oldWaits : t.newWaits) - this.now());
    if (e.job) e.owed.add(ws);
    return Boolean(e.job);
  }

  // --- the list ---

  tellList(ws) { return (owed, other) => { if (other || owed.length) this.gate.nudge("code", ws); }; }
  async readList(ws) {
    const { repos } = await this.remotes.of(ws), value = {}, had = this.lists.get(ws)?.value ?? {}, groups = [];
    for (const host of new Set(repos.map((r) => r.host))) { const its = repos.filter((r) => r.host === host); for (let i = 0; i < its.length; i += REPOS) groups.push(its.slice(i, i + REPOS)); }
    const got = await Promise.all(groups.map((g) => this.read.query(g[0].host, listQuery(g)))), wrong = got.filter((r) => r.trouble);
    if (got.length && wrong.length === got.length) return { trouble: wrong[0].trouble };
    groups.forEach((g, i) => g.forEach((r, k) => {
      const { data, errors, trouble } = got[i], node = data?.[`r${k}`];
      if (trouble) value[r.key] = { rows: [], ...had[r.key], trouble };
      else if (!node) value[r.key] = { rows: [], trouble: { why: "refused", said: this.read.said(errors.find((x) => x?.path?.[0] === `r${k}`)?.message) || "GitHub has no such repo, or your account can't see it" } };
      else value[r.key] = { full: clean(node.nameWithOwner, 140), parent: low(node.parent?.nameWithOwner) || null, ...listOf(node, data.viewer?.login) };
      if (node && !trouble) this.saw(r, value[r.key].rows.map((x) => x.number));
    }));
    return { value };
  }
  async list(phone, def, args) {
    const began = this.now(), ws = def.id, found = await this.remotes.of(ws);
    if (found.none) return { at: began, repos: [], none: found.none };
    const e = this.kept(this.lists, ws, 200), stale = Boolean(e.value) && found.repos.some((r) => !e.value[r.key]);
    const reading = await this.have(e, ws, () => this.readList(ws), this.tellList(ws), { began, fresh: args.fresh === true, stale });
    const now = e.value ?? {}, its = found.repos.filter((r) => now[r.key]);
    // A repo it was forked from counts: then pull requests of the fork's are there. Any other one named upstream doesn't.
    const shown = its.filter((r) => r.remote !== "upstream" || its.some((o) => o.remote === "origin" && o.host === r.host && now[o.key].parent === low(r.repo)));
    const cards = shown.some((r) => now[r.key].rows.length) ? await within(this.cards(ws), BESIDE, []) : [];
    return { at: e.value ? e.at : this.now(), ...(reading && { reading }), ...(e.trouble && { trouble: e.trouble }),
      repos: await Promise.all(shown.map(async (r) => { const { full, trouble, rows, more } = now[r.key]; return { repo: r.key, name: r.name, full: full ?? r.repo, ...linkOf(`https://${r.host}/${full ?? r.repo}/pulls`, r.host), ...(trouble && { trouble }), ...(more && { more }), rows: await Promise.all(rows.map(async (row) => ({ ...row, ...(await this.beside(ws, phone, cards, r, { ...row, full })) }))) }; })) };
  }

  // --- one page ---

  tellPage(item) {
    return (owed, other) => { for (const ws of new Set([...owed, ...(other ? [...this.lines.values()].filter((l) => l.pr?.item === item).map((l) => l.pr.ws) : [])])) this.gate.nudge("code", ws); };
  }
  number(args) { if (!Number.isSafeInteger(args.number) || args.number < 1) throw no("not_there"); return args.number; }
  async ask(repo, number, query, more) {
    const [owner, name] = repo.repo.split("/"), r = await this.read.query(repo.host, { query, vars: { owner, name, number } }, more);
    if (r.trouble) return r;
    const node = r.data.repository?.pullRequest;
    if (node) return { node, repo: r.data.repository, login: r.data.viewer?.login };
    // It's not there, or not for gh's account: GitHub says the same of both.
    return r.errors.length && !r.errors.some((e) => e?.type === "NOT_FOUND") ? { trouble: { why: "refused", said: this.read.said(r.errors[0]?.message) || "GitHub gave no answer" } } : { gone: true };
  }
  async readPage(repo, number) {
    const r = await this.ask(repo, number, PAGE_QUERY);
    if (r.trouble) return r;
    if (r.gone) return { value: { gone: true } };
    if (r.node.state !== "OPEN") this.saw(repo, null, number);
    const p = pullOf(r.node), its = repoOf(r.repo), pr = pageOf(r.node, { key: repo.key, full: clean(r.repo.nameWithOwner, 140), host: repo.host }), open = p.state === "open", merge = whyNot(p, its), ready = !open || !p.draft ? "over" : its?.canWrite || (r.login && r.node.author?.login === r.login) ? null : "write";
    const needs = open ? [p.checks.failed.length && "checks", pr.review === "changes" && "changes", p.conflicts && "conflicts", r.node.mergeStateStatus === "BEHIND" && "behind"].filter(Boolean) : [];
    return { value: { pr, ref: p.ref, runs: p.checks.pending.length > 0, says: { needs, can: { merge: !merge, ready: !ready, hand: needs.length > 0 }, ...((merge || ready) && { why: { ...(merge && { merge }), ...(ready && { ready }) } }) } } };
  }
  async page(phone, def, args) {
    const began = this.now(), ws = def.id, number = this.number(args), repo = await this.remotes.find(ws, args.repo), item = itemOf(repo, number), e = this.kept(this.pages, item, PAGES);
    const reading = await this.have(e, ws, () => this.readPage(repo, number), this.tellPage(item), { began, fresh: args.fresh === true });
    const v = e.value, busy = this.longs.busy(`pr:${item}`, phone.id);
    if (v?.gone && !reading) return { state: "gone" };
    const said = { at: v && !v.gone ? e.at : this.now(), ...(reading && { reading }), ...(e.trouble && { trouble: e.trouble }) };
    if (!v || v.gone) return { ...said, ...(busy && { busy }) };
    return { ...said, pr: v.pr, ...(await this.beside(ws, phone, await within(this.cards(ws), BESIDE, []), repo, { ...v.pr, branch: v.ref })), ...(busy && { busy }), ...v.says };
  }

  // What a reading found, for who waits for one to be merged (prmerge.js): the open ones of a repo, or one that isn't open any more.
  saw(_repo, _open, _over) {}
  // Something was done to it: it's read again at once where it's followed, and else when somebody asks.
  changed(ws, repo, number) {
    const item = itemOf(repo, number), old = (e) => { if (!e) return; e.tried = -Infinity; if (e.job) e.again = true; };
    old(this.pages.get(item)); old(this.lists.get(ws));
    this.tick();
  }

  // --- who follows ---

  heard(call, line, ok, args) {
    const l = this.lines.get(line) ?? {};
    if (args.follow === true && ok) l[call] = { ws: args.ws, repo: args.repo, number: args.number };
    else if (args.follow !== undefined) delete l[call];
    if (line.over || !Object.keys(l).length) { this.lines.delete(line); return; }
    this.lines.set(line, l);
    if (!this.timer) { this.timer = setInterval(() => this.tick(), this.times.tick); this.timer.unref?.(); }
    if (l.pr && l.pr === l[call] && !l.pr.item) this.remotes.find(args.ws, args.repo).then((r) => { l.pr.item = itemOf(r, args.number); }, () => {});
  }
  // Reads anew what's followed and due. Whether a workspace is still on and has the repo is asked each time.
  tick() {
    const t = this.times, due = (e, each) => !e?.job && this.now() - (e?.tried ?? -Infinity) >= (this.read.few() ? t.seldom : each), lists = new Set(), pages = new Map(), on = this.gate.look().on.map((d) => d.id);
    for (const [line, l] of this.lines) {
      for (const call of ["prs", "pr"]) if (l[call] && (line.over || line.follows?.get(call)?.key !== l[call].ws || !on.includes(l[call].ws))) delete l[call];
      if (!l.prs && !l.pr) { this.lines.delete(line); continue; }
      if (l.prs) lists.add(l.prs.ws);
      if (l.pr?.item) pages.set(l.pr.item, l.pr);
    }
    if (!this.lines.size) { clearInterval(this.timer); this.timer = null; return; }
    for (const ws of lists) { const e = this.lists.get(ws); if (e && due(e, away(e) ? t.runs : t.each)) this.reads1(e, () => this.readList(ws), this.tellList(ws)); }
    for (const [item, { ws, repo, number }] of pages) { const e = this.pages.get(item); if (e && due(e, e.value?.runs || away(e) ? t.runs : t.each)) this.reads1(e, async () => this.readPage(await this.remotes.find(ws, repo), number), this.tellPage(item)); }
  }

  // --- what this computer has of it ---

  // The cards of a workspace that a phone may see, with what each says of pull requests.
  async cards(ws) {
    const { reads } = this;
    if (!reads.board.on()) return [];
    const at = () => { const now = reads.gate.look(), def = now.on.find((d) => d.id === ws); return def && !def.error ? { def, list: reads.cards.of(def, now) } : { list: [] }; };
    at();
    await reads.needs.told([ws]); // of one that's a link, whether it may be read
    const { def, list } = at();
    return list.map(({ card }) => { const folder = card.folder || def.root || ""; return { id: card.id, title: clean(card.title, 200), tree: card.worktree || null, folder: path.basename(folder), units: prUnits({ ...card, folder, rows: card.rows?.length ? card.rows : null }) }; });
  }
  // place: the worktree of this workspace that has its branch. card: the first that names it by its link, its number or its branch. hand: who has
  // it in hand, while it's open; left out when that can't be read in time.
  async beside(ws, phone, cards, repo, { number, branch, fork, state, full }) {
    const at = fork ? null : repo.places.find((p) => p.branch === branch), names = repo.places.map((p) => low(path.basename(p.at))), links = [repo.repo, full].map((r) => low(`${r}#${number}`));
    const here = (c, u) => names.includes(low(u.repo ?? c.folder)) || (c.tree && repo.places.some((p) => p.at === c.tree));
    const its = (c) => c.units.some((u) => { const r = cardRef(u.pr); return r.startsWith("#") ? r === `#${number}` && here(c, u) : r ? links.includes(r) && (prRef(u.pr)?.host ?? repo.host) === repo.host : !fork && low(u.branch) === low(branch) && here(c, u); }), card = cards.find(its);
    const hand = state !== "open" ? null : await within(Promise.resolve().then(() => this.hand(ws, phone, { pr: itemsOf(repo, number, full), ...(at && { at: at.at }), ...(card && { card: card.id }) })).catch((e) => { this.log("who has a pull request in hand:", e?.name); return null; }), BESIDE);
    return { ...(at && { place: at.key }), ...(card && { card: { id: card.id, title: card.title } }), ...(hand && { hand }) };
  }
  // What of its branch isn't in it yet, from the worktree here: null when none of this workspace has it. What couldn't be found out is left out, with unsure.
  async here(ws, repo, p) {
    const at = p.fork ? null : repo.places.find((x) => x.branch === p.ref);
    if (!at) return null;
    const may = await this.remotes.may(ws, at.key).catch(() => null);
    if (!may) return null;
    if (may.why) return { place: at.key, agents: [], unsure: true };
    if (may.repo.branch !== p.ref) return null;
    const count = async (head) => { const r = await this.git.run(may.repo, unpushedArgs(head)); return r.code === 0 ? Number(r.out.toString()) : null; };
    // The files are counted where changes are read, for that process may take a repo with very many of them.
    const files = async () => { const r = await this.reads.changes.ask("changes_files", { place: at.key, what: "open", most: 1 }, await this.reads.files.fence.ground(ws), { within: HERE, ms: HERE - 500 }), ok = r?.ok; return ok?.state === "no_repo" || ok?.late || ok?.state || !Number.isFinite(ok?.files) ? null : ok.files; };
    const part = (job) => within(job.catch(() => null), HERE), [unpushed, dirty, who] = await Promise.all([part((async () => (await count(p.head)) ?? count(null))()), part(files()), part(Promise.resolve().then(() => this.agents(may.repo.top)))]);
    return { place: at.key, ...(unpushed !== null && { unpushed }), ...(dirty !== null && { dirty }), agents: who?.agents ?? [], ...((unpushed === null || dirty === null || !who || who.unsure) && { unsure: true }) };
  }

  // --- before a merge ---

  // Also what a press looks at right before it's done. opens: set by who marks a draft ready, { auto(ws) }: an automation there may merge what's ready.
  // Read now, whatever is kept. seen stands for all that would make a merge another one than what was shown.
  async look(phone, ws, args) {
    const number = this.number(args), repo = await this.remotes.find(ws, args.repo), r = await this.ask(repo, number, LOOK_QUERY, { within: LOOK });
    if (r.trouble) return { trouble: r.trouble };
    if (r.gone) return { state: "gone" };
    const at = this.now(), p = pullOf(r.node), its = repoOf(r.repo), item = itemOf(repo, number), why = whyNot(p, its), review = reviewOf(r.node), methods = METHODS.map(([k]) => k).filter((k) => its?.allowed[k]).map(low), method = pickMethod(its, String(args.method ?? "").toUpperCase());
    const here = p.state === "open" ? await this.here(ws, repo, p) : null, busy = this.longs.busy(`pr:${item}`, phone.id), auto = p.state === "open" && p.draft && (await this.opens?.auto(ws));
    return { at, seen: seenOf([item, p.head, p.base, p.state, p.draft, p.conflicts, methods, review, [...p.checks.failed].sort(), !why]), head: p.head, ...lastOf(r.node), into: p.base, branch: p.branch, number, title: p.title, state: p.state, draft: p.draft, can: !why, ...(why && { why }),
      checks: { failed: p.checks.failed, running: p.checks.pending, passed: p.checks.passed }, ...(review && { review }), ...(p.conflicts && { conflicts: true }), ...(p.blocked && { blocked: true }), ...(r.node.isMergeQueueEnabled && { queue: true }), ...(auto && { auto: true }),
      methods, ...(method && { method: low(method) }), ...(its?.deletes && !p.fork && { deletes: true }), anyway: mergeLabel(p) === "Merge anyway", here, ...(busy && { busy }), sign: { item, head: p.head, into: p.base } };
  }

  // --- one file of it ---

  async file(ws, args) {
    const number = this.number(args), repo = await this.remotes.find(ws, args.repo), item = itemOf(repo, number), e = this.kept(this.pages, item, PAGES), read = () => this.reads1(e, () => this.readPage(repo, number), this.tellPage(item));
    if (!e.value) await within(read(), PATCHES);
    const pr = e.value?.pr;
    if (!pr) { if (e.value?.gone) throw no("not_there"); return { at: this.now(), trouble: e.trouble ?? { why: "slow" } }; }
    if (args.head !== pr.head) throw no("changed");
    if (!pr.files.some((f) => f.path === args.path)) throw no("not_there");
    const l = this.kept(this.files, `${item} ${pr.head} ${pr.into}`, FILES);
    if (!l.value) await within(this.reads1(l, async () => { const r = await this.read.files(repo.host, repo.repo, number); return r.trouble ? r : { value: r.data }; }, () => {}), PATCHES);
    if (!l.value) return { at: this.now(), trouble: l.trouble ?? { why: "slow" } };
    const f = l.value.find((x) => x?.filename === args.path), of = /\/blob\/([0-9a-f]{40,64})\//.exec(String(f?.blob_url ?? ""))?.[1];
    // Somebody pushed between the page and its files.
    if (!f || (of && f.status !== "removed" && of !== pr.head)) { this.files.delete(`${item} ${pr.head} ${pr.into}`); e.tried = -Infinity; throw no("changed"); }
    const mark = seenOf([pr.head, pr.into, args.path]).slice(0, 12), said = { mark, at: l.at, letter: LETTERS[f.status] ?? "M", ...(f.status === "renamed" && f.previous_filename && { was: String(f.previous_filename) }) };
    if (args.mark !== undefined && args.mark !== mark) throw no("changed");
    let change = null;
    if (typeof f.patch === "string" && f.patch) try { change = takeApart(Buffer.from(`\n${f.patch}\n`)); } catch { /* GitHub cut it off */ }
    // Without a patch: too large, only its name is another one, or no text.
    if (!change) return { ...said, kind: f.patch || f.additions + f.deletions > 0 ? "large" : f.status === "renamed" ? "moved" : "binary" };
    const { upto: _upto, ...part } = partOf(change, args), lines = said.letter === "A" ? { old: 0, new: change.add } : said.letter === "D" ? { old: change.del, new: 0 } : null;
    return { ...said, kind: said.letter === "D" ? "deleted" : "change", rows: change.rows.length, pieces_all: change.pieces.length, ...part, ...(lines && { lines }), add: change.add, del: change.del };
  }
}
