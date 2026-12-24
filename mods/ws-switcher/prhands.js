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
//   - An agent it started that's asking something before it starts (Claude's trust question) is left to the person:
//     the row says so and goes to its tab, and nothing else is started meanwhile.
// The message (prhandfacts.js handText) is the wake lines the card's agent gets, plus checking first (F6) and the
// worktree's uncommitted files to keep (F1). One hand per card and pull request at a time (F4): a press is taken or
// refused before anything waits, so a second one, from either view, is told it's already handed. The hands are kept in
// ~/.herdr/runner/prhands.json too, so a restart doesn't forget one that's starting (prhandfacts.js restoredHand).

import { agents, terminals, spaces, panes, shared, setShared, readTextFile, writeTextFile, hc, notify, home, appHome, knownAgents, window } from "herdr";
import { exec } from "./posix.js";
import { runnerDir, exists, split, field, withFields, folderPath, expand, tilde, message, Store } from "./automations.js";
import { HANDS_KEY, handKeyOf, agentWord } from "./notif.js";
import { atShell, agentHere, presetsOf, startPlan, defaultAgent, pendingAgent, sendGuard } from "./handfacts.js";
import { setUp } from "./treescripts.js";
import { pressPlan, tickPlan, refusedPlan, needsOf, keptHands, herePlan, handText, dirtyFiles, firstLine, plainBranch, treePath, worktreeOf } from "./prhandfacts.js";

const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d === "/" ? d : `${d}/`));
// A card's file, from its pull request's key in workspaces.prs (the file, or "<file>#<repo>|<branch>").
const fileOf = (key) => { const at = key.indexOf(".md#"); return at >= 0 ? key.slice(0, at + 3) : key; };
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Where Herdr's worktree menu puts new worktrees: `worktrees.directory` in settings.json, else ~/.herdr/worktrees
// (a copy of ws-board/main.js worktreeRoot: change both).
async function worktreeRoot() {
  const userHome = home().replace(/\\/g, "/").replace(/\/$/, "");
  const fallback = `${userHome}/.herdr/worktrees`;
  const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
  let d = "~/.herdr/worktrees";
  if (raw) { try { d = JSON.parse(raw)?.worktrees?.directory ?? d; } catch {} }
  if (typeof d !== "string" || !d.trim()) return fallback;
  let p = d.trim().replace(/\\/g, "/");
  if (p === "~" || p.startsWith("~/")) p = userHome + p.slice(1);
  if (!p.startsWith("/") && !/^[A-Za-z]:\//.test(p)) return fallback;
  return p.replace(/\/+$/, "");
}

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

// The repo a folder is a checkout of: { repo: its main folder, name } (a bare repo hidden beside its worktrees,
// <project>/.bare, is named after its project), or null when it isn't one.
async function gitRepo(folder) {
  const r = await exec("git", ["-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir"], { timeout: 15000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  const commonDir = r.stdout.trim().replace(/\/+$/, "");
  const repo = commonDir.endsWith("/.git") ? commonDir.slice(0, -5) : commonDir;
  return { repo, name: base(repo) === ".bare" ? base(repo.slice(0, -6)) : base(repo) };
}

export class PrHands {
  constructor() {
    this.sending = new Set(); // hands whose message is being typed in
    this.store = new Store("prhands");
    this.loaded = false;
  }

  all() { return shared(HANDS_KEY) ?? {}; }
  // The hands, shared for both views and kept in the runner file (once it's been read).
  set(next) {
    setShared(HANDS_KEY, next);
    if (this.loaded) this.store.write(next);
  }
  // At start: the hands the runner file kept (Herdr restarted), under those already shared (a reload of this mod keeps
  // them; a press can come before the file is read).
  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async () => {
      const kept = (await this.store.read().catch(() => null)) ?? {};
      const next = keptHands(kept, this.all());
      if (next) setShared(HANDS_KEY, next);
      this.loaded = true;
      this.store.write(this.all());
    });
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
    const hand0 = this.all()[k] ?? null;
    const rec = hand0?.terminal ? terminals().find((x) => String(x.address) === String(hand0.terminal)) : null;
    const plan = pressPlan({ hand: hand0, entry, number, agent, handLive: Boolean(rec && rec.state === "live" && !atShell(rec)) });
    if (plan.refuse) return { state: "failed", why: plan.refuse };
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === entry.ws && !d.error) ?? null;
    if (!def) return { state: "failed", why: "Its workspace isn't there any more." };
    const now = Date.now();
    const hand = { key, number, ws: entry.ws, taskId: entry.taskId ?? base(fileOf(key)).replace(/\.md$/, ""), at: now };
    if (plan.start) {
      this.put(k, { ...hand, state: "starting", agent: defaultAgent(def) });
      this.start(k, key, entry, def, cx);
    } else {
      this.put(k, { ...hand, state: "waiting", agent: agentWord(agent), terminal: String(agent.address), tab: agent.tab ?? null });
      if (plan.send) this.tell(k, cx);
    }
    return { state: "done", why: null };
  }

  // Every 500 ms (main.js): each hand looked at again (prhandfacts.js tickPlan).
  tick(cx) {
    if (!this.loaded) return this.load(cx);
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
      const t = h?.terminal != null ? String(h.terminal) : null;
      const agent = t && !ended.has(t) ? ag.find((x) => String(x.address) === t && (!h.tab || x.tab === h.tab)) ?? null : null;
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
    return e?.f?.number && e.repo ? { f: e.f, repo: e.repo, folder: e.folder ?? null } : null;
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

  // A worktree for the pull request's branch: the one git already has it checked out in (another card's, the
  // orchestrator's, the repo folder itself) when its folder is there; else one where the board's Start makes them
  // (ws-board/main.js makeWorktree), taken as it is when that folder is there, else made: the branch fetched from
  // origin and checked out from there (tracking it) when it isn't local. A worktree git lists at a folder that's gone is
  // cleared first (git worktree prune). Throws with git's first line (F2).
  //   { path, made, fetched (origin's branch was just fetched), local (a local branch was checked out), repo, name }
  async makeTree(folder, branch) {
    const git = (args, timeout = 600000) => exec("git", ["-C", folder, ...args], { timeout });
    const where = await gitRepo(folder);
    if (!where) throw new Error(`${tilde(folder)} isn't a git repository`);
    const { repo, name } = where;
    const got = await git(["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]).catch((e) => ({ code: 1, stderr: message(e) }));
    const fetched = got.code === 0;
    const list = await git(["worktree", "list", "--porcelain"], 15000).catch(() => null);
    const there = list?.code === 0 ? worktreeOf(list.stdout, branch) : null;
    if (there && !there.missing && (await exists(there.path))) return { path: there.path, made: false, fetched, local: false, repo, name };
    if (there) await git(["worktree", "prune"], 30000).catch(() => null);
    const path = treePath(await worktreeRoot(), name, branch);
    if (await exists(path)) return { path, made: false, fetched, local: false, repo, name };
    const local = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], 15000).catch(() => ({ code: 1 }))).code === 0;
    if (!local && !fetched) throw new Error(firstLine(got.stderr, got.stdout) || `couldn't fetch ${branch} from origin`);
    const args = local ? ["worktree", "add", path, branch] : ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`];
    let r = await git(args).catch((e) => ({ code: 1, stderr: message(e) }));
    // Listed at this same folder, gone, and not marked prunable yet: cleared, then once more.
    if (r.code !== 0 && /missing but already registered worktree/i.test(String(r.stderr))) {
      await git(["worktree", "prune"], 30000).catch(() => null);
      r = await git(args).catch((e) => ({ code: 1, stderr: message(e) }));
    }
    if (r.code !== 0) throw new Error(firstLine(r.stderr, r.stdout) || "git worktree add failed");
    return { path, made: true, fetched, local, repo, name };
  }

  // Whether the worktree's branch lacks what origin's has (behind it, or both moved), so a push would be refused: its
  // handText line. A local branch just checked out into a new worktree is fast-forwarded to origin's first (ff).
  // fetched: origin's branch was fetched already, else it's fetched here. False whenever git can't say.
  async differs(path, branch, { fetched = false, ff = false } = {}) {
    const git = (args, timeout = 60000) => exec("git", ["-C", path, ...args], { timeout }).catch(() => null);
    if ((await git(["rev-parse", "--abbrev-ref", "HEAD"], 15000))?.stdout?.trim() !== branch) return false;
    if (!fetched && (await git(["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], 600000))?.code !== 0) return false;
    if (ff) await git(["merge", "--ff-only", `origin/${branch}`]);
    return (await git(["merge-base", "--is-ancestor", `origin/${branch}`, "HEAD"], 15000))?.code === 1;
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
        if (!path) {
          if (!branch) throw new Error(`couldn't tell pull request #${f.number}'s branch`);
          const t = await this.makeTree(await this.repoFolder(def, head, entry, facts.folder), branch);
          path = t.path;
          found = !t.made;
          differs = await this.differs(path, branch, { fetched: t.fetched, ff: t.made && t.local });
          // AC5: the card says where its worktree is from now on (not for a spec card's other repo, nor the repo's own
          // folder, which the card's Remove worktree mustn't take for one).
          if (!entry.repo && path !== t.repo) await this.update(file, { worktree: tilde(path) });
        } else if (branch) differs = await this.differs(path, branch);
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
            this.put(k, { ...cur, state: "waiting", agent: agentWord(a), terminal: String(a.address), tab: a.tab ?? null });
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
          const where = await gitRepo(path);
          if (where) await setUp({ home, readTextFile, writeTextFile, exec }, { ws: def.id, repo: where.name, path, main: where.repo, branch: branch ?? f.branch });
        }
        stage = "start";
        const id = entry.repo ? `${entry.taskId} (${entry.repo})` : entry.taskId;
        const text = handText({ id, repo, f, branch: branch ?? f.branch, dirty: await this.dirty(path), differs });
        const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def.id) ?? [], known: await knownAgents().catch(() => []),
          text, launcher: shared("workspaces.launcher") === true, platform: window()?.platform });
        const task = launch.task ? { task: launch.task } : {};
        const tab = PLAIN.test(String(entry.taskId ?? "")) ? entry.taskId : "Pull request";
        const space = spaceFor(def.id, path);
        const made = space
          ? await herdrDo("tab.new", { space: space.id, name: tab, folder: path, argv: launch.argv, ...task, focus: false })
          : await herdrDo("space.new", { folder: path, tab, argv: launch.argv, ...task, focus: false });
        if (!made?.terminal) throw new Error("Herdr didn't say which terminal it made");
        this.patch(k, { agent: launch.name, terminal: String(made.terminal), tab: made.tab ?? null, startedAt: Date.now() });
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
        const words = handText({ id, repo: facts.repo, f: facts.f, branch, dirty: await this.dirty(tree) });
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
