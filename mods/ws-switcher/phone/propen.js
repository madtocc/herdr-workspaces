// Opening a pull request from a phone, having its title and text written, and marking a draft ready:
//
//   pr_before { ws, place | session, made | card }     what one would begin with, and whether the branch has one already
//   pr_text { ws, place, act, seen, into }              title and text by an agent. It only fills the boxes
//   pr_open { ws, place, act, seen, into, title, body, draft, text?, sig? }   draft: false is signed (actsigned.js do open), for an automation may merge what's ready
//   pr_ready { ws, repo, number, act, text, sig }       always signed (do ready), over what pr_look showed
//
// The deeds are opensteps.js', each a long step (longs.js). Opening has the key of Commit and Push in that checkout, writing one of its own, marking ready
// that of a merge. What git says is read in its box (gitlook.js prBefore), GitHub is asked here with a time limit, and without its answer what's
// here is said all the same. The cards of that checkout get their pr: line by this program (cardowed.js).

import fs from "node:fs";
import { cardFromText } from "../boardplan.js";
import { okBranch, expandHome, cardFields } from "../prcreatefacts.js";
import { ghWhy } from "../mergefacts.js";
import { PR_DRAFTER_NAMES, PR_DRAFTER_ORDER, allFailed, drafterSetting, parsePrSetting, pickPrDrafters, prGenerator } from "../prdrafter.js";
import { withOpened } from "../prlearntfacts.js";
import { BODY, TITLE, OPEN, repoItem, listArgs, listed, seenOpen, textSum } from "./opensteps.js";
import { gitKey } from "./gitdo.js";
import { canOf } from "./gitlook.js";
import { inside } from "./fence.js";
import { itemOf, itemsOf } from "./prs.js";
import { no as stop } from "./homes.js";
import { gh, programIn, repoKey, toolEnv } from "./tools.js";

const ASKED = 8000;               // ms the page waits for GitHub
const YOUNG = 10000, OLD = 60000, FRESH = 5000; // ms an answer of GitHub's stands for the page, for what Commit's page knows of it, and for "Check again" there
const KEPT = 500;
const no = (why, more) => ({ is: "no", why, ...more });
const real = (f) => { try { return fs.realpathSync.native(f); } catch { return null; } };
const word = (s) => String(s ?? "").trim().toLowerCase();

export class PrOpen {
  // git: gitdo.js. owed: cardowed.js. runs: autoruns.js. pulls: prs.js, whose look() is pr_look's answer, read anew.
  constructor({ reads, does, longs, git, owed, pulls, runs, dir, home, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, gate: reads.gate, does, longs, git, owed, pulls, runs, dir, home, now, log, known: new Map(), asking: new Map() });
    pulls.opens = this;
    const place = this.gate.kinds.get("place"), of = (ws, on) => ({ ws, place: on.place });
    this.gate.kind("checkout", {
      find: async (args, _now, line) => {
        await this.reads.ready();
        const now = this.gate.look();
        const at = await this.placeOf(args, now);
        if (!at.place) return at;
        const on = await place.find(of(args.ws, at), now, line);
        return on && { ...on, ...at };
      },
      may: (args, now, on) => (args.session !== undefined && !this.gate.may(args.session, args.made) ? this.gate.may(args.session, args.made) : on?.place ? place.may(of(args.ws, on), now, on) : now.on.some((d) => d.id === args.ws)),
    });
    this.gate.add("pr_before", "checkout", (phone, _a, _l, on) => (on.place ? this.before(phone, on.ws, on) : { state: "no_repo" }), null, false, { what: "code", key: (_a, on) => on.ws })
      .add("pr_text", "place", (phone, a, _l, on) => this.writes(phone, on.ws, a), null, false, null, true)
      .add("pr_open", "place", (phone, a, _l, on) => this.opens(phone, on.ws, a), null, false, null, true)
      .add("pr_ready", "one", (phone, a, _l, [d]) => this.ready(phone, d.id, a), null, false, null, true);
    git.pullOf = (...a) => this.pullOf(...a);
    const how = { change: (text, def, name, end) => this.onCard(text, def, name, end), says: (text, name) => { const { id, title } = cardFromText(text, `${name}.md`); return { id, title }; } };
    longs.kind("pr-text", { ...OPEN["pr-text"], keys: ({ git: g }) => [`text:${g}`] })
      .kind("pr-open", { ...OPEN["pr-open"], keys: ({ git: g }) => [gitKey(g)], ended: (e, x) => { if (e.existed && !e.pushed) this.nothing(x.entry); this.changed(e, x.ws); return owed.settle(e, x, how); },
        tells: async (e, x) => ({ cards: (await owed.settle(e, { ws: x.ws, dir: longs.at(x) }, how))?.cards ?? [] }), stands: (e) => (e.pushed === undefined ? {} : { pushed: e.pushed }), nows: async (e, x) => ((e.why ?? x.why) === "changed" ? { now: await this.again(x) } : {}) })
      .kind("pr-ready", { ...OPEN["pr-ready"], keys: ({ item }) => [`pr:${item}`], ended: (e, { ws, entry }) => { if (e.already) this.nothing(entry); this.changed({ ...e, ...entry.pull }, ws); }, nows: async (e, x) => ((e.why ?? x.why) === "changed" ? { now: await this.seenNow(x) } : {}) });
  }

  // --- which checkout ---

  // { ws, place, card? } of the one thing a phone named, place null: that's in no checkout. Whatever isn't this workspace's: not_there.
  async placeOf(args, now) {
    const { ws } = args, def = this.gate.ws(ws, now), named = ["place", "session", "card"].filter((k) => args[k] !== undefined);
    if (named.length !== 1) throw stop("not_there");
    if (args.place !== undefined) return { ws, place: args.place };
    const { fence } = this.reads.files, ground = await fence.ground(ws);
    if (args.session !== undefined) {
      if (this.gate.session(args.session, args.made).ws !== ws) throw stop("not_there");
      const at = real(this.reads.engine.terminals.get(args.session)?.folder || "/");
      return { ws, place: (at && inside(ground, at)?.key) || null };
    }
    const r = await this.reads.board.one(ws), e = r.instead ? null : this.reads.cards.named(r.ws, r.now, args.card);
    if (!e) throw stop("not_there");
    const { worktree, branch, folder } = e.card, tree = worktree && real(expandHome(worktree, this.home));
    const at = (tree && ground.places.find((p) => !p.gone && p.at === tree)) || (branch && this.onBranch(ground, def, branch, folder)) || null;
    return { ws, place: at?.key ?? null, card: e.name };
  }
  // The checkout with that branch: of the card's own project, else the only one there is.
  onBranch(ground, def, branch, folder) {
    const all = ground.places.filter((p) => !p.gone && p.branch === branch), at = folder && real(expandHome(folder.startsWith("/") || folder.startsWith("~/") ? folder : `${def.root}/${folder}`, this.home));
    const own = at && all.find((p) => p.at === at || ground.places.find((x) => x.key === p.of)?.at === at);
    return own || (all.length === 1 ? all[0] : null);
  }

  // --- GitHub ---

  // Where origin is on GitHub: { host, repo }, or null.
  async github(ws, place) {
    const m = await this.longs.may(ws, place);
    return m.why ? null : (await this.longs.remotes.remotes(m.repo)).find((r) => r.name === "origin") ?? null;
  }
  // The branch's pull requests: { at, open, newest } or { at, trouble }. One call at a time for a branch.
  asks(at, branch) {
    const key = `${repoItem(at)} ${branch}`;
    if (!this.asking.has(key)) this.asking.set(key, gh(listArgs(at, branch), { home: this.home, dir: this.dir, within: ASKED }).then((r) => {
      const l = r.code === 0 ? listed(r.stdout) : null, had = this.known.get(key), said = l ? { at: this.now(), ...l } : { ...had, at: this.now(), trouble: { why: ghWhy(r) ?? "refused" } };
      this.known.delete(key);
      this.known.set(key, said);
      if (this.known.size > KEPT) this.known.delete(this.known.keys().next().value);
      return said;
    }).finally(() => this.asking.delete(key)));
    return this.asking.get(key);
  }
  // It was so already and nothing was done, so Settings doesn't say that this phone did it.
  nothing(x) {
    const { what } = x.look ?? {};
    x.look = null; // its end isn't written there yet, or is: both
    if (what) this.gate.looked?.drop(x.phone, x.act, what);
  }
  // What's known of it is old: the pages that are followed read it again.
  changed({ is, repo, number }, ws) {
    if (is === "no" || !repo) return;
    this.longs.remotes.find(ws, repo).then((at) => { for (const k of this.known.keys()) if (k.startsWith(`${repoItem(at)} `)) this.known.delete(k); this.pulls.changed(ws, at, number); }).catch(() => {});
  }
  // For Commit's page, which doesn't wait: gitdo.js pullOf.
  async pullOf(ws, place, branch, ask, fresh = false) {
    const at = await this.github(ws, place);
    if (!at) return { none: true };
    const had = this.known.get(`${repoItem(at)} ${branch}`);
    if (ask && !(had && this.now() - had.at < (fresh ? FRESH : OLD))) this.asks(at, branch).then(() => this.gate.nudge("code", ws)).catch((e) => this.log("asking GitHub:", e?.name));
    if (had?.newest === undefined) return null;
    const pr = had.open ?? had.newest;
    return { pr, repo: repoKey(at), ...(pr && { item: itemOf(at, pr.number), items: itemsOf(at, pr.number, pr.url) }) };
  }

  // --- the page ---

  // What's read of a checkout, and what's agreed to with it.
  async facts(ws, place) {
    const r = await this.git.raw(ws, place, "pr_before", { home: this.home }), at = r.state || r.mac || !r.s.branch ? null : await this.github(ws, place), item = at && repoItem(at);
    return { r, at, item, seen: item && seenOpen({ item, branch: r.s.branch, head: r.s.head }) };
  }
  async before(phone, ws, { place, card = null }) {
    const { r, at, item, seen } = await this.facts(ws, place);
    if (r.state) return { state: r.state };
    const { s } = r, had = at && this.known.get(`${item} ${s.branch}`), its = at ? (had && !had.trouble && this.now() - had.at < YOUNG ? had : await this.asks(at, s.branch)) : null;
    const pr = its?.open ?? its?.newest ?? null, { can, why } = canOf(r, pr, Boolean(at) || !r.origin), busy = r.git && this.longs.busy(gitKey(r.git), phone.id), on = s.branch && !r.mac ? await this.cardOn(ws, r, card, its?.open?.url) : null;
    return { at: this.now(), ...(seen && { seen }), place, repo: { ...(at && { repo: repoKey(at) }), name: r.name, ...(at && { full: at.repo }) }, ...(s.branch && { branch: s.branch }), ...(s.head && { head: s.head }), ...(s.base && { into: s.base }),
      bases: r.bases ?? [], commits: r.commits ?? [], ...(r.more && { commits_more: true }), unpushed: s.unpushed ?? 0, ...(r.behind > 0 && { behind: r.behind }), open: r.count, ...(r.mac ? { agents: [] } : this.git.agents(r.top)),
      title: r.title ?? "", text: r.text ?? "", ...(r.cc?.on && { conventional: true, types: r.cc.types }), writer: this.writer(), ...(on && { card: on }), ...(its?.open && { pr: { repo: repoKey(at), number: its.open.number, state: "open" } }),
      ...(busy && { busy }), ...(its?.trouble && { trouble: its.trouble }), can: can.open, ...(why?.open && { why: why.open }), ...(at && { sign: { item, place, branch: s.branch, head: s.head } }) };
  }
  // The card that's of this checkout: the one it was asked from, else the first that a pull request of it goes to.
  async cardOn(ws, r, name, url = "https://github.com/a/b/pull/1") {
    const b = await this.reads.board.one(ws);
    if (b.instead) return null;
    const end = { facts: { url, branch: r.s.branch, top: r.top, repo: r.name, from: null } }, all = this.reads.cards.of(b.ws, b.now);
    const text = (e) => { try { return fs.readFileSync(e.card.file, "utf8"); } catch { return ""; } };
    const e = all.find((x) => x.name === name) ?? all.find((x) => word(x.card.branch) === word(r.s.branch) && this.onCard(text(x), b.ws, x.name, end) !== null) ?? all.find((x) => x.card.spec && this.onCard(text(x), b.ws, x.name, end) !== null);
    return e ? { id: e.card.id, title: e.card.title } : null;
  }
  // A card's text once that pull request is open, or null: not its card.
  onCard(text, def, name, { facts: f }) {
    const tree = cardFields(text)?.worktree, at = tree && expandHome(tree, this.home), is = at && real(at);
    return withOpened(text, { url: f.url, branch: f.branch, trees: [f.top], real: is ? { [at]: is } : {}, home: this.home, repo: f.repo, root: def.root, from: f.from === name });
  }

  // Who writes title and text, by the window's own setting: { drafters: [those that are here], model, effort }.
  drafters() {
    let text = null;
    try { text = fs.readFileSync(`${this.home}/.herdr/settings.jsonc`, "utf8"); } catch {}
    const env = toolEnv(this.home, this.dir), here = PR_DRAFTER_ORDER.filter((cli) => programIn(env, cli)), g = prGenerator(parsePrSetting(text), drafterSetting(null, text));
    return { drafters: pickPrDrafters(g.agent, here).filter((cli) => here.includes(cli)), model: g.model, effort: g.effort };
  }
  writer() { const [cli] = this.drafters().drafters; return cli ? { name: PR_DRAFTER_NAMES[cli] } : null; }
  // Whether an automation of this workspace that's on may merge what's ready: one of its own words says so.
  async auto(ws) {
    const def = this.gate.look().on.find((d) => d.id === ws);
    if (!def || this.runs.off()) return false;
    return ((await this.runs.fromFiles([def]))[ws] ?? []).some((a) => a.enabled && !(a.off ?? []).includes(ws) && /\bpr-merger?\b/i.test([a.name, a.preset, a.agent, a.title, a.body, a.check].filter((x) => typeof x === "string").join("\n")));
  }

  // --- the presses ---

  // What a press in a checkout begins with: { facts } or the refusal. key: what only one may work on.
  async ground(phone, ws, { place, seen, into }, key) {
    if (!okBranch(into) || into.length > 250) return { no: no("into") };
    const m = await this.longs.may(ws, place);
    if (m.why) return { no: no(m.why) };
    const f = await this.facts(ws, place), { r, at } = f;
    if (r.state) return { no: no("folder") };
    const busy = this.longs.busy(key(r.git), phone.id);
    if (busy) return { no: no("running", { now: busy }) };
    if (r.mac) return { no: no("mac") };
    if (!r.s.branch) return { no: no("branch") };
    if (!at) return { no: no("origin") };
    if (f.seen !== seen) return { no: no("changed") };
    return into === r.s.branch ? { no: no("into") } : f;
  }
  on(r) { return `${r.name} · ${r.s.branch}`.slice(0, 120); }

  writes(phone, ws, a) {
    return this.does.once({ phone, ws, what: "pr-text", act: a.act, asked: [a.place, a.seen ?? null, a.into ?? null] }, async (run) => {
      const key = (g) => `text:${g}`, f = await this.ground(phone, ws, a, key);
      if (f.no) return f.no;
      const { r } = f, who = this.drafters();
      if (!who.drafters.length) return no("agent", { said: allFailed([]) });
      return this.longs.go(run, { ws, keys: [key(r.git)], look: { what: "pr-text", on: this.on(r) },
        job: { top: r.top, git: r.git, common: r.common, branch: r.s.branch, head: r.s.head, base: r.s.base ?? null, into: a.into, ...who } });
    });
  }

  opens(phone, ws, a) {
    const { place, seen, into, title, body = "", draft: as, text, sig } = a, draft = as !== false;
    return this.does.once({ phone, ws, what: "pr-open", act: a.act, asked: [place, seen ?? null, into ?? null, title ?? null, body, draft, text ?? null] }, async (run) => {
      Object.assign(run.entry, { place, of: phone }); // for again(), never on the disk
      if (typeof title !== "string" || typeof body !== "string" || !title.trim() || /[\0\r\n]/.test(title.trim()) || body.includes("\0") || !title.isWellFormed() || !body.isWellFormed()) return no("text");
      if (title.trim().length > TITLE || Buffer.byteLength(body) > BODY) return no("long");
      if (!draft) {
        const { p, why } = this.does.signed(run, { text, sig }, "open");
        if (why) return no(why);
        if (p.seen !== seen) return no("changed");
        if (p.place !== place || p.into !== into || p.title !== textSum(title) || p.body !== textSum(body)) return no("text");
        run.entry.signed = p;
      }
      const f = await this.ground(phone, ws, a, gitKey), p = run.entry.signed;
      if (f.no) return f.no;
      const { r, at, item } = f, { s } = r;
      if (p && (p.item !== item || p.branch !== s.branch || p.head !== s.head)) return no("text");
      // Whether there's one already is asked in the job, and then it's no refusal.
      const { why } = canOf(r, null, true);
      if (why?.open) return no(why.open);
      return this.longs.go(run, { ws, keys: [gitKey(r.git)], look: { what: "pr-open", on: this.on(r), how: draft ? "draft" : "ready" },
        job: { top: r.top, git: r.git, common: r.common, branch: s.branch, head: s.head, seen, into, title: title.trim(), body, draft, repo: { host: at.host, repo: at.repo }, key: repoKey(at),
          facts: { branch: s.branch, top: r.top, repo: r.name, from: typeof a.card === "string" ? a.card : null } } });
    });
  }
  // The page as it is by now, beside `changed`.
  async again(x) {
    if (!x.place || !x.of) return null;
    try { return await this.before(x.of, x.ws, { place: x.place }); } catch { return null; }
  }

  ready(phone, ws, { repo, number, act, text, sig }) {
    return this.does.once({ phone, ws, what: "pr-ready", act, asked: [repo ?? null, number ?? null, text ?? null] }, async (run) => {
      Object.assign(run.entry, { pull: { repo, number }, of: phone });
      const { p, why } = this.does.signed(run, { text, sig }, "ready");
      if (why) return no(why);
      const at = await this.longs.remotes.find(ws, repo), item = itemOf(at, number), key = `pr:${item}`;
      if (p.item !== item) return no("text");
      const busy = this.longs.busy(key, phone.id);
      if (busy) return no("running", { now: busy });
      const l = await this.pulls.look(phone, ws, { repo, number });
      if (l.trouble) return no(l.trouble.why, l.trouble.said ? { said: l.trouble.said } : {});
      if (l.state === "gone") return no("gone");
      if (l.state !== "open") return no("over", { state: l.state });
      // Ready by somebody else meanwhile, at the commit that was shown: the job finds that and does nothing.
      if (l.head !== p.head || (l.draft && l.seen !== p.seen)) return no("changed");
      return this.longs.go(run, { ws, keys: [key], look: { what: "pr-ready", on: `${at.name} #${number} · ${l.branch}`.slice(0, 120) }, job: { item, ref: { host: at.host, repo: at.repo, number }, head: p.head } });
    });
  }
  async seenNow(x) {
    if (!x.pull || !x.of) return null;
    try { return await this.pulls.look(x.of, x.ws, x.pull); } catch { return null; }
  }
}
