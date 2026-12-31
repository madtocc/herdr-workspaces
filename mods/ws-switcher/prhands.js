// Hand to agent on a card's pull request row: the bell's list and Needs you ask this sidebar copy (shared
// "workspaces.notifications.act", { action: "hand", key, number }; main.js bellAct), and it puts an agent on the pull
// request, keeping each hand in shared "workspaces.prs.hands" for both views to draw (notif.js HANDS_KEY, handNote).
// prhandfacts.js has the rules; this does the work with Herdr, git and hc. It runs here whether or not the background
// runner follows the pull requests (prs.js), from what that publishes (workspaces.prs) and remembers
// (~/.herdr/runner/prs.json: the facts of each pull request's last read).
//
//   - The card's agent is open and free (AC4): it's told again, typed in with hc send as the watch's deliver() does,
//     never into a turn or a question: asking something, it's told once it's free (F5).
//   - No agent left (AC2): the workspace's board agent (`board.agent`, else claude) starts the way the board's Start
//     starts it (handfacts.js startPlan, a copy of ws-worktrees' own), in a tab of the workspace's space in the card's
//     worktree, else a new space there, without taking the view. Once it shows as an agent the card's terminal: and
//     tab: name it (AC3); it's never named before (F3).
//   - No worktree here (AC5): the one git already has the pull request's head branch checked out in, else one made where
//     the board's Start puts them (ws-board/main.js makeWorktree), fetched from origin when it isn't local (a local
//     branch is fast-forwarded to origin's when it can be), and written on the card as worktree:. The repo's setup
//     script runs in a worktree under Herdr's worktree folder, as the board's Start runs it (treescripts.js, a copy of
//     ws-worktrees'). A failure there starts nothing and says git's first line (F2).
//     A stranger's fork gets none: its branch isn't ours, whatever it's called, so it's told where the person or the card has one already.
//   - An agent it started that's asking something before it starts (Claude's trust question) is left to the person:
//     the row says so and goes to its tab, and nothing else is started meanwhile.
// The message (prhandfacts.js handText) is the wake lines the card's agent gets, plus checking first (F6) and the
// worktree's uncommitted files to keep (F1). One hand per card and pull request at a time (F4): a press is taken or
// refused before anything waits, so a second one, from either view, is told it's already handed. Who has it is written in one
// record for the whole Mac (handbook.js, ~/.herdr/hands), taken before anyone is told or started, so a Worktrees row, Changes and a
// phone see it, and theirs stand here as `theirs`, drawn like the switcher's own. A restart doesn't forget one that's starting
// (prhandfacts.js restoredHand). ~/.herdr/runner/prhands.json is from before that: it's read once and moved over.

import { agents, terminals, spaces, panes, shared, setShared, readTextFile, writeTextFile, hc, notify, home, appHome, knownAgents, window } from "herdr";
import { exec } from "./posix.js";
import { runnerDir, exists, split, field, withFields, folderPath, expand, tilde, message, Store } from "./automations.js";
import { HANDS_KEY, handKeyOf, handOn, agentWord } from "./notif.js";
import { atShell, agentHere, presetsOf, startPlan, defaultAgent, pendingAgent, sendGuard } from "./handfacts.js";
import { setUp } from "./treescripts.js";
import { prKey, prKeys, gitKey, standing, recordOf, handFrom, prsKeyOf, sameHand } from "./handbook.js";
import { book, sessionsNow, madeOf, takeHand, dropHand } from "./handtake.js";
import { pressPlan, tickPlan, refusedPlan, needsOf, keptHands, herePlan, handText, wakesOf, dirtyFiles, firstLine, plainBranch } from "./prhandfacts.js";
import { rootFrom, gitRepo, makeTree, remoteFor, differs as differsFrom } from "./treemake.js";

const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d === "/" ? d : `${d}/`));
// A card's file, from its pull request's key in workspaces.prs (the file, or "<file>#<repo>|<branch>").
const fileOf = (key) => { const at = key.indexOf(".md#"); return at >= 0 ? key.slice(0, at + 3) : key; };
const LOOKS = 1000; // between two looks at the records
const KIND = { checks: "checks", reviews: "changes", conflicts: "conflicts" }; // prhandfacts.js wakesOf's words as handbook.js'
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Where new worktrees go (treemake.js rootFrom), from Herdr's settings.json.
const worktreeRoot = async () => rootFrom(await readTextFile(`${appHome()}/settings.json`).catch(() => null), home());
// Git and a look at a folder, as treemake.js asks for them.
const TREES = { git: (cwd, args, timeout) => exec("git", ["-C", cwd, ...args], { timeout }), exists, named: tilde };

// Folders as their real paths (symlinks resolved: a terminal says /tmp/x where git says /private/tmp/x), in one call;
// a folder that can't be resolved stays as it was.
async function realPaths(dirs) {
  if (!dirs.length) return [];
  const r = await exec("sh", ["-c", 'for d; do (cd "$d" 2>/dev/null && pwd -P) || printf "%s\\n" "$d"; done', "sh", ...dirs], { timeout: 15000 }).catch(() => null);
  const out = r?.code === 0 ? String(r.stdout).split("\n").slice(0, dirs.length) : [];
  return dirs.map((d, i) => (out[i] || d).replace(/\/+$/, "") || "/");
}

// run() answers nothing in a mod: a tab or space is made through herdr-app, which prints the new terminal and tab.
async function herdrDo(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || firstLine(r.stderr) || `herdr-app do ${command} failed`);
  return out;
}

// The workspace's space that best holds a folder: the deepest one inside it (ws-board's spaceFor).
export function spaceFor(ws, folder) {
  const assigned = shared("workspaces.assigned") ?? {};
  const ps = panes();
  let best = null, length = -1;
  for (const s of spaces()) {
    if (assigned[s.id] !== ws || s.machine) continue;
    const tabs = new Set((s.tabs ?? []).map((c) => c.id));
    const at = ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
    if (under(at, folder) && at.length > length) { best = s; length = at.length; }
  }
  return best;
}

export class PrHands {
  constructor() {
    this.taking = new Set();  // hands whose record is being taken
    this.sending = new Set(); // hands whose message is being typed in
    this.store = new Store("prhands");
    this.loaded = false;
    this.recs = new Map(); // hand -> its record (handbook.js), once it's taken
    this.turns = new Map(); // hand -> the last write to its record, so they go in order
  }

  all() { return shared(HANDS_KEY) ?? {}; }
  // The hands, shared for both views; each of its own that changed is written into its record.
  set(next) {
    const was = this.all();
    setShared(HANDS_KEY, next);
    for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) if (next[k] !== was[k] && !next[k]?.theirs && !was[k]?.theirs) this.write(k, next[k] ?? null);
  }
  write(k, h) {
    const rec = this.recs.get(k);
    if (!rec) return;
    const cleared = { terminal: null, made: null, asking: null, worked: null, since: null };
    if (!h) this.recs.delete(k);
    this.turns.set(k, (this.turns.get(k) ?? Promise.resolve()).then(async () => {
      if (!h) return dropHand(rec);
      const { at, key, kinds, ...more } = recordOf(h, `https://${rec.key.slice(3).replace("#", "/pull/")}`) ?? {};
      // Somebody else has it by now (it had failed here, or was over): the next look shows theirs.
      if (!(await book().set(rec, { ...cleared, ...more })) && this.recs.get(k) === rec) { this.recs.delete(k); this.put(k, null); }
    }).catch((e) => console.log(`ws-switcher: who has a pull request couldn't be written: ${message(e)}`)));
  }
  // At start: the hands the runner file kept (Herdr restarted), under those already shared (a reload of this mod keeps
  // them; a press can come before the file is read).
  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async () => {
      const prs = shared("workspaces.prs"), kept = {}, old = (await this.store.read().catch(() => null)) ?? {};
      try {
        for (const [k, h] of Object.entries({ ...old, ...this.all() })) {
          const rec = h?.key && !h.theirs && !this.recs.has(k) && handOn(h) ? recordOf(h, prs?.[h.key]?.url) : null;
          if (rec && !(await book().of(rec.key))) await book().take(rec, () => false);
        }
        for (const { rec } of await book().all()) {
          if (rec.by !== "window" || !rec.win?.key) continue;
          const k = handKeyOf(rec.win.key, rec.number);
          if (this.recs.has(k)) continue; // a press that came first
          this.recs.set(k, rec);
          kept[k] = handFrom(rec, rec.win.key);
        }
      } catch (e) { console.log(`ws-switcher: who has the pull requests can't be read: ${message(e)}`); }
      const next = keptHands({ ...old, ...kept }, this.all());
      this.loaded = true;
      if (next) this.set(next);
      this.store.write({});
      setShared("workspaces.hands", 1); // from here on only the records count (phone/trouble.js)
    });
  }
  // What a phone, a Worktrees row or another window has in hand on a card's pull request: shared as a hand of theirs until it's over.
  look(cx) {
    const now = Date.now();
    if (this.looking || now - (this.lookedAt ?? 0) < LOOKS) return;
    this.looking = true; this.lookedAt = now;
    cx.spawn(async () => {
      try {
        const all = await book().all(), prs = shared("workspaces.prs"), sessions = sessionsNow(), theirs = {};
        for (const { rec } of all) {
          const key = rec.key.startsWith("pr:") ? prsKeyOf(rec, prs) : null, k = key && handKeyOf(key, prs?.[key]?.number ?? rec.number);
          if (!k || sameHand(this.recs.get(k), rec)) continue;
          const state = standing(rec, sessions, Date.now());
          if (state) theirs[k] = { ...handFrom(rec, key), theirs: true, ...(state === "asks" && rec.state === "starting" ? { asking: true } : {}) };
          // One of the window's that nobody looks after any more goes; a phone's is the phone's part to take away.
          else if (rec.by === "window" && rec.state !== "failed") await dropHand(rec);
        }
        const cur = this.all(), next = Object.fromEntries(Object.entries(cur).filter(([k, h]) => !h?.theirs || theirs[k]));
        for (const [k, h] of Object.entries(theirs)) if (!handOn(cur[k]) || cur[k].theirs) next[k] = h;
        if (JSON.stringify(next) !== JSON.stringify(cur)) setShared(HANDS_KEY, next);
      } catch (e) { console.log(`ws-switcher: who has the pull requests can't be read: ${message(e)}`); }
      finally { this.looking = false; }
    });
  }
  // The record, before anyone is told or started: true, or it's somebody else's and the row says whose. Asked for the pull request and for
  // the checkout its branch lies in.
  async takes(k, entry, cx) {
    const h = this.all()[k];
    if (!h) return false;
    const facts = await this.facts(h.key), url = prKey(entry.url) ? entry.url : facts ? `https://github.com/${facts.repo}/pull/${h.number}` : null;
    if (!url) { this.fail(k, "Its pull request hasn't been read yet. Try again in a minute."); return false; }
    const head = split((await readTextFile(fileOf(h.key)).catch(() => null)) ?? "").head, tree = await this.ownTree(head, entry);
    const rec = recordOf(h, url, wakesOf(facts?.f).map((w) => KIND[w.kind])), no = await takeHand(rec, [...prKeys(url, facts && { repo: facts.repo, number: h.number }), ...(tree ? [gitKey((await realPaths([tree]))[0])] : [])]);
    if (!no) { this.recs.set(k, rec); return true; }
    this.lookedAt = 0;
    this.fail(k, no);
    return false;
  }
  // One hand set (null: gone), over what's there now.
  put(k, h) {
    const next = { ...this.all() };
    if (h) next[k] = h; else delete next[k];
    this.set(next);
  }
  // The hand as it is now, changed (when it's still there).
  patch(k, fields) {
    const h = this.all()[k];
    if (h) this.put(k, { ...h, ...fields });
  }
  fail(k, why, toast = true) {
    const h = this.all()[k];
    if (!h) return;
    this.put(k, { ...h, state: "failed", why, at: Date.now() });
    if (toast) notify({ title: `${h.taskId}: pull request #${h.number} wasn't handed to an agent`, body: why, level: "warning" });
  }

  // The card's agent, as the watch and the bell find it (its terminal: and tab:, a spec card's row agent first: the
  // entry says which), never one whose shell is back in front.
  cardAgent(entry) {
    if (!entry?.terminal) return null;
    const rec = terminals().find((x) => String(x.address) === String(entry.terminal));
    if (rec && atShell(rec)) return null;
    return agents().find((x) => String(x.address) === String(entry.terminal) && (!entry.tab || x.tab === entry.tab)) ?? null;
  }

  // A press from a row (main.js bellAct): { state: "done" | "failed", why }. Taken or refused before anything
  // waits, so two presses in the same moment make one hand (F4).
  press(ask, cx) {
    const key = String(ask?.key ?? ""), number = Number(ask?.number);
    if (!key || !Number.isFinite(number)) return { state: "failed", why: "That can't be handed from here." };
    const entry = (shared("workspaces.prs") ?? {})[key] ?? null;
    const k = handKeyOf(key, number);
    const agent = entry ? this.cardAgent(entry) : null;
    if (this.taking.has(k)) return { state: "failed", why: "Already handing it over." };
    const hand0 = this.all()[k] ?? null;
    const rec = hand0?.terminal ? terminals().find((x) => String(x.address) === String(hand0.terminal)) : null;
    const plan = pressPlan({ hand: hand0, entry, number, agent, handLive: Boolean(rec && rec.state === "live" && !atShell(rec)) });
    if (plan.refuse) return { state: "failed", why: plan.refuse };
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === entry.ws && !d.error) ?? null;
    if (!def) return { state: "failed", why: "Its workspace isn't there any more." };
    const now = Date.now();
    const hand = { key, number, ws: entry.ws, taskId: entry.taskId ?? base(fileOf(key)).replace(/\.md$/, ""), at: now };
    this.recs.delete(k); // one that failed is over
    if (plan.start) this.put(k, { ...hand, state: "starting", agent: defaultAgent(def) });
    else this.put(k, { ...hand, state: "waiting", agent: agentWord(agent), terminal: String(agent.address), made: madeOf(agent.address), tab: agent.tab ?? null });
    this.taking.add(k);
    cx.spawn(async () => {
      let mine = false;
      try { mine = await this.takes(k, entry, cx); } catch (e) { this.fail(k, firstLine(message(e))); } finally { this.taking.delete(k); }
      if (!mine) return;
      if (plan.start) this.start(k, key, entry, def, cx); else if (plan.send) this.tell(k, cx);
    });
    return { state: "done", why: null };
  }

  // Every 500 ms (main.js): each hand looked at again (prhandfacts.js tickPlan).
  tick(cx) {
    if (!this.loaded) return this.load(cx);
    this.look(cx);
    const all = this.all();
    const keys = Object.keys(all);
    if (!keys.length) return;
    const now = Date.now();
    const ag = agents(), tm = terminals(), prs = shared("workspaces.prs") ?? null;
    const ended = new Set(tm.filter(atShell).map((x) => String(x.address)));
    const live = new Set(tm.filter((x) => x.state === "live").map((x) => String(x.address)));
    const next = { ...all };
    let changed = false;
    for (const k of keys) {
      const h = all[k];
      if (h?.theirs || this.taking.has(k)) continue;
      const t = h?.terminal != null ? String(h.terminal) : null;
      const agent = t && !ended.has(t) ? ag.find((x) => String(x.address) === t && (!h.tab || x.tab === h.tab) && (h.made == null || (madeOf(t) ?? h.made) === h.made)) ?? null : null;
      // Not known yet (the watch hasn't published since the start, no entry for it) leaves the hand as it is.
      const needs = needsOf(prs, h?.key, h?.number);
      const out = tickPlan(h, { agent, live: Boolean(t && live.has(t)), shell: Boolean(t && ended.has(t)), needs, now });
      if (out.hand !== h) { changed = true; if (out.hand) next[k] = out.hand; else delete next[k]; }
      if (out.write) this.named(k, out.hand, agent, cx);
      if (out.gone) notify({ title: `${h.taskId}: pull request #${h.number} doesn't need anyone now`, body: `${h.agent || "The agent"} is still asking something in its tab; close it if you don't need it.`, level: "info" });
      // Marked tried here (this pass writes the hands last); tell() then doesn't mark it again.
      if (out.send && !this.sending.has(k)) { next[k] = { ...next[k], tried: now }; changed = true; this.tell(k, cx, false); }
    }
    if (changed) this.set(next);
  }

  // The facts of the pull request's last read (the watch's ~/.herdr/runner/prs.json: prs.js keeps them there, run here
  // or by the background runner), its repo and the folder the watch found it in (prs.js repoOf: a spec card's rows'
  // repo folder), or null when it hasn't been read yet.
  async facts(key) {
    const text = await readTextFile(`${runnerDir()}/prs.json`).catch(() => null);
    let st = null;
    try { st = JSON.parse(text ?? "null"); } catch {}
    const e = st?.items?.[key];
    // One that was read before it was asked whether it comes from a fork is read again within a minute.
    return e?.f?.number && e.repo && e.f.fork !== undefined ? { f: e.f, repo: e.repo, folder: e.folder ?? null } : null;
  }

  // The card's worktree when it's there: its worktree: line (not for a spec card's pull request in another repo,
  // which the card's one line can't be).
  async ownTree(head, entry) {
    const wt = entry.repo ? "" : field(head, "worktree");
    const path = wt ? expand(wt) : "";
    return path && (await exists(path)) ? path : null;
  }

  // The folder of the card's repo: the one the watch read its pull request from (prs.js repoOf, which knows a spec card's
  // rows' repo), else a spec card's other repo by its name among the workspace's folders, else the card's folder:, else
  // the workspace's root.
  async repoFolder(def, head, entry, folder) {
    if (folder && (await exists(folder))) return folder;
    if (entry.repo) {
      const folders = def.folders?.length ? def.folders : (def.children ?? []).map((c) => `${def.root}/${c}`);
      const hit = folders.find((f) => base(f).toLowerCase() === String(entry.repo).toLowerCase());
      if (hit) return hit;
    }
    return folderPath(def, field(head, "folder"));
  }

  // The uncommitted files in a folder (F1); none when git can't say.
  async dirty(path) {
    if (!path) return [];
    const r = await exec("git", ["-C", path, "status", "--porcelain"], { timeout: 30000 }).catch(() => null);
    return r?.code === 0 ? dirtyFiles(r.stdout) : [];
  }

  // The pull request's head branch: its last read's, else the card's branch:, else GitHub's (a long name is cut short in
  // what the watch keeps).
  async branchOf(f, repo, head, entry) {
    const b = plainBranch(f.branch) ?? (entry.repo ? null : plainBranch(field(head, "branch")));
    if (b) return b;
    const r = await exec("gh", ["pr", "view", "--repo", repo, "--json", "headRefName", "--jq", ".headRefName", "--", String(f.number)], { timeout: 60000 }).catch(() => null);
    return r?.code === 0 ? plainBranch(r.stdout.trim()) : null;
  }

  // AC2, AC5: the worktree (made when the card has none here), then the board agent in it.
  start(k, key, entry, def, cx) {
    cx.spawn(async () => {
      const name = this.all()[k]?.agent ?? defaultAgent(def);
      let stage = "worktree";
      const root = await worktreeRoot();
      try {
        const file = fileOf(key);
        const card = await readTextFile(file);
        if (card === null) throw new Error("its card isn't there any more");
        const head = split(card).head;
        const facts = await this.facts(key);
        if (!facts) { this.fail(k, "Its pull request hasn't been read yet. Try again in a minute."); return; }
        const { f, repo } = facts;
        const branch = await this.branchOf(f, repo, head, entry);
        let path = await this.ownTree(head, entry), differs = false, found = Boolean(path);
        const folder = path ?? (await this.repoFolder(def, head, entry, facts.folder)), { remote, why } = await remoteFor(TREES, folder, { repo, fork: f.fork, from: f.from });
        if (!path) {
          if (why) throw new Error(why);
          if (!branch) throw new Error(`couldn't tell pull request #${f.number}'s branch`);
          const t = await makeTree(TREES, { folder, branch, root, remote });
          path = t.path;
          found = !t.made;
          differs = await differsFrom(TREES, path, branch, { fetched: t.fetched, ff: t.made && t.local, remote });
          // AC5: the card says where its worktree is from now on (not for a spec card's other repo, nor the repo's own
          // folder, which the card's Remove worktree mustn't take for one).
          if (!entry.repo && path !== t.repo) await this.update(file, { worktree: tilde(path) });
        } else if (branch && remote) differs = await differsFrom(TREES, path, branch, { remote });
        // A worktree it didn't make, or the card's own, may have an agent in it already (an orchestrator's implementer, a
        // helper, one Worktrees' Hand to agent started): working, or still starting (an agent's program that isn't an
        // agent yet), nothing starts; free or asking, it's told instead, as Worktrees' Hand to agent does.
        if (found) {
          const some = terminals().filter((x) => x.cwd && !String(x.address ?? "").includes("/"));
          const [real, ...cwds] = await realPaths([path, ...some.map((x) => String(x.cwd))]);
          const here = some.filter((x, i) => under(cwds[i], real));
          const ag = agents();
          const a = agentHere(here, ag);
          const pending = a ? null : pendingAgent(here, { agents: ag.map((x) => String(x.address)), shells: here.filter(atShell).map((x) => String(x.address)), names: [defaultAgent(def)] });
          const plan = herePlan(a, pending);
          if (plan?.refuse) { this.fail(k, plan.refuse); return; }
          if (plan) {
            const cur = this.all()[k];
            if (cur?.state !== "starting") return;
            this.put(k, { ...cur, state: "waiting", agent: agentWord(a), terminal: String(a.address), made: madeOf(a.address), tab: a.tab ?? null });
            if (plan.send) this.tell(k, cx);
            return;
          }
        }
        // The repo's setup script, once per worktree, in one Herdr made (never the repo's own folder), as the board's
        // Start runs it: a failure starts nothing, and the next press tries it again.
        // Compared as real paths: git names a found worktree by its real path, the settings may name the folder by a link.
        const [realPath, realRoot] = await realPaths([path, root]);
        if (under(realPath, realRoot)) {
          stage = "setup";
          const where = await gitRepo(TREES, path);
          if (where) await setUp({ home, readTextFile, writeTextFile, exec }, { ws: def.id, repo: where.name, path, main: where.repo, branch: branch ?? f.branch });
        }
        stage = "start";
        const id = entry.repo ? `${entry.taskId} (${entry.repo})` : entry.taskId;
        const text = handText({ id, repo, f, branch: branch ?? f.branch, dirty: await this.dirty(path), differs, remote });
        const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def.id) ?? [], known: await knownAgents().catch(() => []),
          text, launcher: shared("workspaces.launcher") === true, platform: window()?.platform });
        const task = launch.task ? { task: launch.task } : {};
        const tab = PLAIN.test(String(entry.taskId ?? "")) ? entry.taskId : "Pull request";
        const space = spaceFor(def.id, path);
        const made = space
          ? await herdrDo("tab.new", { space: space.id, name: tab, folder: path, argv: launch.argv, ...task, focus: false })
          : await herdrDo("space.new", { folder: path, tab, argv: launch.argv, ...task, focus: false });
        if (!made?.terminal) throw new Error("Herdr didn't say which terminal it made");
        this.patch(k, { agent: launch.name, terminal: String(made.terminal), tab: made.tab ?? null, made: madeOf(made.terminal), startedAt: Date.now() });
      } catch (e) {
        const why = firstLine(message(e)) || "it stopped";
        this.fail(k, stage === "worktree" ? `Couldn't make its worktree: ${why}` : stage === "setup" ? `Its worktree's setup didn't finish: ${why}` : `${name} didn't start: ${why}`);
      }
    });
  }

  // AC3: the agent it started is one now, so the card names it (terminal:, tab:): the watch tells it about the next
  // failure, and the row leaves the list while it works.
  named(k, h, agent, cx) {
    if (!h) return;
    cx.spawn(async () => {
      const ok = await this.update(fileOf(h.key), { terminal: h.terminal, tab: h.tab ?? null });
      if (!ok) notify({ title: `${h.taskId}: the card doesn't name its new agent`, body: `${h.agent} (${h.terminal}) took pull request #${h.number}, but the card couldn't be written.`, level: "warning" });
      else notify({ title: `${h.taskId}: handed pull request #${h.number} to ${h.agent}`, body: "It fixes it and pushes to the same branch.", level: "info",
        action: { name: "agent.focus", args: { terminal: String(agent?.address ?? h.terminal) } } });
    });
  }

  // AC4, F5: the card's open agent told, once it's free (the hand is "waiting" until hc has typed it in).
  tell(k, cx, mark = true) {
    if (this.sending.has(k)) return;
    this.sending.add(k);
    if (mark) this.patch(k, { tried: Date.now() });
    cx.spawn(async () => {
      try {
        const h = this.all()[k];
        if (!h || h.state !== "waiting") return;
        const entry = (shared("workspaces.prs") ?? {})[h.key] ?? {};
        const facts = await this.facts(h.key);
        if (!facts) { this.fail(k, "Its pull request hasn't been read yet. Try again in a minute."); return; }
        const text = await readTextFile(fileOf(h.key));
        const head = split(text ?? "").head;
        const rec = terminals().find((x) => String(x.address) === String(h.terminal));
        const tree = (await this.ownTree(head, entry)) ?? rec?.cwd ?? null;
        const branch = (await this.branchOf(facts.f, facts.repo, head, entry)) ?? facts.f.branch;
        const id = entry.repo ? `${h.taskId} (${entry.repo})` : h.taskId;
        const { remote } = tree ? await remoteFor(TREES, tree, { repo: facts.repo, fork: facts.f.fork, from: facts.f.from }) : {};
        const words = handText({ id, repo: facts.repo, f: facts.f, branch, dirty: await this.dirty(tree), remote });
        // Looked at again now the text is ready (that took a while): an agent that went into a turn or a question
        // meanwhile isn't typed into, and this isn't counted as a try (F5); an ended one is tickPlan's to fail.
        const ag = agents().find((x) => String(x.address) === String(h.terminal) && (!h.tab || x.tab === h.tab));
        const tr = terminals().find((x) => String(x.address) === String(h.terminal));
        if (!ag || (tr && atShell(tr))) return;
        if (ag.status === "working" || ag.status === "blocked") { this.patch(k, { tried: 0 }); return; }
        // hc waits for a draft being typed there, and refuses (nothing typed) when the agent turned out to be asking
        // something: then it stays "waiting" and is tried again once it's free (tickPlan), SEND_TRIES times at most.
        // hc doesn't wait for a turn: typed only if the core still says "idle" (handfacts.js sendGuard, from its own
        // record: Herdr's "idle" may be the core's "done", which --if can't say; then the look just above is the guard).
        const only = sendGuard(tr);
        const r = await hc(["send", ...only, "--", String(h.terminal), words]).catch((e) => ({ code: 1, stderr: message(e) }));
        const cur = this.all()[k];
        if (r.code !== 0 && cur?.state === "waiting") {
          const next = refusedPlan(cur, firstLine(r.stderr, r.stdout));
          if (next.state === "failed") { this.put(k, { ...cur, refused: next.refused }); this.fail(k, next.why); } else this.put(k, next);
        }
        if (r.code === 0 && cur?.state === "waiting") {
          this.put(k, { ...cur, state: "sent", since: Date.now(), worked: false });
          notify({ title: `${h.taskId}: told ${h.agent} about pull request #${h.number}`, body: "It fixes it and pushes to the same branch.", level: "info",
            action: { name: "agent.focus", args: { terminal: String(h.terminal) } } });
        }
      } catch (e) {
        console.log(`ws-switcher: couldn't hand a pull request over: ${message(e)}`);
      } finally {
        this.sending.delete(k);
      }
    });
  }

  // Fields set on a card, over the text just read (written only when it's still that text; read again up to 3 times).
  async update(file, fields) {
    for (let i = 0; i < 3; i++) {
      const old = await readTextFile(file);
      if (old === null) return false;
      const next = withFields(old, fields);
      if (next === old) return true;
      try { await writeTextFile(file, next, old); return true; } catch {} // changed under us: read it again
    }
    return false;
  }
}
