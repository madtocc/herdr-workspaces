// launch.js: starting the decision preset for Record a decision, Replace and the two starting steps
// (Find the decisions already made, Work out what each covers), with the Agent picker's pick, as the
// board's Start with… starts a preset (ws-board presetLaunch()): the preset's text with
// --instructions (an installed preset named "decision", else this mod's decision.md), the picked
// CLI with its model and effort flags (knobs.js), in a new tab of the workspace.
//
// In a repo, the agent works on a branch of its own: Record makes a worktree for decision/<slug>
// from the repo's default branch first (where the board puts a card's, worktreeRoot()), -2 or -3
// added when the name is taken here or on origin, then starts the agent in it. The starting steps,
// where the workspace keeps decisions in its repos, make one worktree per repo (decisions/found or
// decisions/covers, reused when it's there) and start one agent in the workspace's root, told which
// folder each repo's writes go to. Out of the repos: no worktree, no branch; the agent starts in
// the workspace's root. Main's checkout never changes. The rules and the words are in pickfacts.js.

import { shared, setShared, readTextFile, home, appHome, window, knownAgents, spaces } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import * as K from "./knobs.js";
import { parsePrSetting } from "./prdrafter.js";
import { parsePreset, usableRepo, stepBranchPlan, okId, launchPlan, herdrKey, takenBranches, defaultBranch, freeBranch, branchProblem, recordTask, findTask, coversTask, treeSlug } from "./pickfacts.js";

export const PICK_KEY = "decision";
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const tilde = (p) => (p && p.startsWith(home() + "/") ? `~${p.slice(home().length)}` : p);
const message = (e) => String(e?.message ?? e);
export const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;

// herdr-ws-spec <args> --json, its answer parsed; throws with its words when it fails.
export async function spec(args, opts = {}) {
  const r = await exec(specBin(), [...args, "--json"], { timeout: 60000, ...opts }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  let out = null;
  try { out = JSON.parse(String(r.stdout ?? "").trim() || "null"); } catch {}
  if (r.code !== 0 || !out) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-ws-spec ${args[0]} failed`);
  return out;
}

// The workspace as Specs sees it: its name, root, keep, dir and repos (herdr-ws-spec status).
export const specStatus = (workspace) => spec(["status", "--workspace", workspace]);

// The pick kept under "decision" in ~/.herdr/settings.jsonc.
export async function readPick() {
  const text = await readTextFile(`${home()}/.herdr/settings.jsonc`).catch(() => null);
  return { text, pick: parsePrSetting(text, PICK_KEY) };
}

// The decision preset: the workspace's or the global one named "decision", else this mod's copy.
export async function decisionPreset(workspace) {
  const p = shared("workspaces.presets") ?? {};
  const own = (workspace && p.workspaces?.[workspace]) || [];
  const hit = [...own, ...(p.global ?? [])].find((x) => x && x.name === "decision" && !x.error);
  if (hit) return hit;
  const file = `${appHome()}/mods/ws-specs/decision.md`;
  const text = await readTextFile(file).catch(() => null);
  const preset = text == null ? null : parsePreset("decision", file, text);
  if (!preset || preset.error) throw new Error("No decision preset: install examples/presets/decision.md, or copy the ws-specs mod again.");
  return preset;
}

// Runs an app command and returns what it made ({ space, tab, terminal }), as the board does.
async function herdr(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-app do ${command} failed`);
  return out;
}

// Where Herdr's worktree menu puts new worktrees (ws-board worktreeRoot(), copied).
async function worktreeRoot() {
  const userHome = home().replace(/\\/g, "/").replace(/\/$/, "");
  const fallback = `${userHome}/.herdr/worktrees`;
  const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
  let dir = "~/.herdr/worktrees";
  if (raw) { try { dir = JSON.parse(raw)?.worktrees?.directory ?? dir; } catch {} }
  if (typeof dir !== "string" || !dir.trim()) return fallback;
  let p = dir.trim().replace(/\\/g, "/");
  if (p === "~" || p.startsWith("~/")) p = userHome + p.slice(1);
  if (!p.startsWith("/") && !/^[A-Za-z]:\//.test(p)) return fallback;
  return p.replace(/\/+$/, "");
}

const git = (folder, args, timeout = 60000) => exec("git", ["-C", folder, ...args], { timeout }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));

// A repo as a decision's branch needs it: its name (the bare repo's project for <project>/.bare),
// its main folder, the default branch to start from, and the branch names taken here or on origin.
export async function repoInfo(folder) {
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.code !== 0) throw new Error(`${tilde(folder)} isn't a git repository.`);
  const dir = common.stdout.trim().replace(/\/+$/, "");
  const main = dir.endsWith("/.git") ? dir.slice(0, -5) : dir;
  const name = base(main) === ".bare" ? base(main.slice(0, -6)) : base(main);
  const [refs, head, init, cur] = await Promise.all([
    git(folder, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"]),
    git(folder, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]),
    git(folder, ["config", "--get", "init.defaultBranch"]),
    git(folder, ["rev-parse", "--abbrev-ref", "HEAD"]),
  ]);
  const all = new Set(String(refs.stdout ?? "").split("\n").map((l) => l.trim()).filter(Boolean));
  const start = defaultBranch({ originHead: head.code === 0 ? head.stdout : "", refs: all, initDefault: init.stdout, current: cur.stdout });
  return { name, main, start, taken: takenBranches(refs.stdout) };
}

// The worktree already on `branch`, from `git worktree list --porcelain`, else null.
async function treeOn(folder, branch) {
  const r = await git(folder, ["worktree", "list", "--porcelain"]);
  let path = null;
  for (const line of String(r.stdout ?? "").split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice(9).trim();
    else if (line.trim() === `branch refs/heads/${branch}` && path) return path;
  }
  return null;
}

const sha = async (folder, ref) => { const r = await git(folder, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]); return r.code === 0 ? r.stdout.trim() : null; };
const isAncestor = async (folder, a, b) => (await git(folder, ["merge-base", "--is-ancestor", a, b])).code === 0;

// Whether everything `ref` changed is in `base` already: an ancestor of it, or (after a squash
// merge) every file it changed since they parted reads in `base` as it does in `ref`. A ref at
// `base` itself isn't merged: it's simply new.
async function mergedInto(folder, ref, base) {
  const [a, b] = await Promise.all([sha(folder, ref), sha(folder, base)]);
  if (!a || !b || a === b) return false;
  if (await isAncestor(folder, ref, base)) return true;
  const mb = await git(folder, ["merge-base", base, ref]);
  if (mb.code !== 0) return false;
  const files = String((await git(folder, ["diff", "--name-only", "-z", mb.stdout.trim(), ref])).stdout ?? "").split("\0").filter(Boolean);
  if (!files.length) return false;
  return (await git(folder, ["diff", "--quiet", base, ref, "--", ...files.map((f) => `:(literal)${f}`)])).code === 0;
}

// A worktree for `branch` under the worktree root. fresh (Record): a new branch from the default
// branch, named with -2, -3 … when taken (here, on origin, or its folder already there). Else (the
// starting steps' decisions/found and decisions/covers) as pickfacts.js stepBranchPlan() says: go on
// on the branch while it holds work not merged yet, start again from the default branch when it was
// merged (or is behind with no worktree). Never --track: the branch is pushed with its own upstream.
// Returns { path, branch, base, repo, made, newBranch, sha, folder }: made, a worktree this call
// added; newBranch, a branch it created (undoTree() takes back only those).
export async function makeTree(folder, branch, { fresh = true } = {}) {
  const info = await repoInfo(folder);
  if (!info.start) throw new Error(`${info.name} has no branch to start from: make a first commit there.`);
  const root = await worktreeRoot();
  const out = (path, name, made, newBranch, at) => ({ path, branch: name, base: info.start.name, repo: info.name, made, newBranch, sha: at, folder });
  let plan = "new";
  if (!fresh) {
    const there = await treeOn(folder, branch);
    const local = Boolean(await sha(folder, `refs/heads/${branch}`));
    const remote = !local && Boolean(await sha(folder, `refs/remotes/origin/${branch}`));
    const ref = local ? `refs/heads/${branch}` : `refs/remotes/origin/${branch}`;
    const merged = (local || remote) && await mergedInto(folder, ref, info.start.ref);
    const behind = local && !(await isAncestor(folder, info.start.ref, ref));
    plan = stepBranchPlan({ tree: Boolean(there), local, remote, merged, behind });
    if (plan === "tree") return out(there, branch, false, false, null);
  }
  let name = fresh || plan === "next" ? freeBranch(branch, info.taken) : branch;
  for (let i = 0; i < 50; i++) {
    const path = `${root}/${info.name}/${treeSlug(name)}`;
    if (!(await fs.exists(path).catch(() => false))) {
      const args = plan === "local" ? ["worktree", "add", path, name]
        : plan === "reset" ? ["worktree", "add", "--no-track", "-B", name, path, info.start.ref]
        : ["worktree", "add", "--no-track", "-b", name, path, plan === "remote" ? `origin/${name}` : info.start.ref];
      const r = await git(folder, args, 600000);
      if (r.code !== 0) throw new Error(String(r.stderr ?? "").trim() || "git worktree add failed");
      return out(path, name, true, plan !== "local" && plan !== "reset", await sha(folder, `refs/heads/${name}`));
    }
    if (plan === "local" || plan === "reset" || plan === "remote") throw new Error(`${tilde(path)} is already there and isn't ${branch}'s worktree.`);
    info.taken.add(name);
    name = freeBranch(branch, info.taken);
  }
  throw new Error(`No free name for ${branch}.`);
}

// Takes back what makeTree() made when the agent couldn't be started: the worktree at the exact
// path it added (never forced, so anything written there stays), then the branch it created, by
// its exact name, only while the branch is still at the commit it was made at (nothing of its own).
// Quiet: what it can't take back stays, as it was.
export async function undoTree(t) {
  if (!t?.made || !t.folder || !t.path || !t.branch) return;
  const at = await sha(t.folder, `refs/heads/${t.branch}`);
  if (!at || at !== t.sha) return;
  const rm = await git(t.folder, ["worktree", "remove", "--", t.path]);
  if (rm.code !== 0 || !t.newBranch) return;
  if ((await sha(t.folder, `refs/heads/${t.branch}`)) === t.sha) await git(t.folder, ["branch", "-D", "--", t.branch]);
}

// The workspace's space for a folder (the deepest assigned to it holding it), else null.
function spaceAt(workspace, folder) {
  const assigned = shared("workspaces.assigned") ?? {};
  let best = null;
  for (const s of spaces() ?? []) {
    if (assigned[s.id] !== workspace || s.machine || !s.folder) continue;
    if ((folder === s.folder || folder.startsWith(s.folder.replace(/\/+$/, "") + "/")) && (!best || s.folder.length > best.folder.length)) best = s;
  }
  return best;
}

// Starts the decision preset with the pick: { terminal, tab, space }. inTree: a new space in that
// worktree (as the board's Worktree starts a card); else a new tab in the workspace's space for
// `folder`, or a new space there.
async function runPreset({ workspace, folder, name, task, pick, inTree = false }) {
  const preset = await decisionPreset(workspace);
  let run = null;
  if (pick?.agent) {
    const known = await knownAgents().catch(() => []);
    run = (known ?? []).find((a) => a.key === herdrKey(pick.agent))?.run ?? null;
  }
  const plan = launchPlan({ preset, pick, run, launcher: shared("workspaces.launcher") === true, task, windows: window()?.platform === "windows" }, K);
  if (!plan) throw new Error(`The decision preset (${tilde(preset.file)}) has no command.`);
  const extra = plan.task ? { task: plan.task } : {};
  const space = inTree ? null : spaceAt(workspace, folder);
  const made = space
    ? await herdr("tab.new", { space: space.id, name, folder, argv: plan.argv, ...extra })
    : await herdr("space.new", { folder, tab: name, argv: plan.argv, ...extra });
  setShared("workspaces.specs.changed", { workspace, at: Date.now() });
  return made;
}

const wsCheck = (workspace) => { if (!PLAIN.test(String(workspace ?? ""))) throw new Error("No workspace to record in."); };
const repoOf = (status, name) => (status.repos ?? []).find((r) => r.name === name && usableRepo(r) && r.path);

// Record a decision, or Replace one. where: a repo's name, or "out" (the workspace's own folder).
// branch: the name typed (decision/<slug>), for a repo. replaces: { id, title } for Replace.
// status: herdr-ws-spec status's answer, when the dialog has it. Returns { branch, path, terminal }.
export async function startRecord({ workspace, text, where, branch = "", replaces = null, pick = null, status = null }) {
  wsCheck(workspace);
  if (!String(text ?? "").trim()) throw new Error("Say what was decided first.");
  if (replaces && !okId(replaces.id)) throw new Error(`“${String(replaces.id).slice(0, 60)}” isn't an id herdr-ws-spec can take: letters, digits and . _ / - only.`);
  const st = status ?? await specStatus(workspace);
  const wsName = st.name || workspace;
  if (where === "out") {
    const root = st.root;
    if (!root) throw new Error(`${wsName} has no root folder to start the agent in.`);
    const task = recordTask({ workspace, wsName, text, where: { kind: "out", dir: tilde(st.dir), root }, replaces });
    const made = await runPreset({ workspace, folder: root, name: replaces ? "Replace decision" : "Record decision", task, pick });
    return { branch: null, path: root, ...made };
  }
  const repo = repoOf(st, where);
  if (!repo) throw new Error(`${where} isn't one of ${wsName}'s repos Specs can read.`);
  const problem = branchProblem(branch);
  if (problem) throw new Error(problem);
  const wt = await makeTree(repo.path, branch.trim(), { fresh: true });
  try {
    const task = recordTask({ workspace, wsName, text, replaces, inRepoFlag: st.keep === "out",
      where: { kind: "repo", repo: repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base } });
    const made = await runPreset({ workspace, folder: wt.path, name: wt.branch.slice("decision/".length) || "decision", task, pick, inTree: true });
    return { branch: wt.branch, path: wt.path, ...made };
  } catch (e) {
    // Nobody will work there: the worktree and branch go, so the next press gets the same name.
    await undoTree(wt).catch(() => {});
    throw e;
  }
}

// One worktree per repo on `branch` (the starting steps), for a workspace that keeps decisions in
// its repos: every usable repo for Find, only those that hold decisions for Covers (decisions in the
// workspace's own folder take their paths there, with no branch, whatever "keep" says).
// made: what this run added, for undoTree() when a later repo or the agent fails.
async function stepTrees(st, branch, onlyWithDecisions = false, made = []) {
  const trees = [];
  for (const r of (st.repos ?? []).filter((x) => usableRepo(x) && x.path && (!onlyWithDecisions || Number(x.found) > 0))) {
    const wt = await makeTree(r.path, branch, { fresh: false });
    made.push(wt);
    trees.push({ repo: r.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, folder: r.folder || "docs/adr" });
  }
  return trees;
}

async function startStep(step, { workspace, pick = null, status = null }) {
  wsCheck(workspace);
  const st = status ?? await specStatus(workspace);
  const wsName = st.name || workspace;
  if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in.`);
  const out = st.keep === "out";
  const added = [];
  try {
    const trees = out ? [] : await stepTrees(st, step === "found" ? "decisions/found" : "decisions/covers", step === "covers", added);
    const repos = (st.repos ?? []).filter(usableRepo).map((x) => x.name);
    const task = step === "found"
      ? findTask({ workspace, wsName, root: tilde(st.root), repos, trees, out })
      : coversTask({ workspace, wsName, trees, out });
    const made = await runPreset({ workspace, folder: st.root, name: step === "found" ? "Find decisions" : "Decision paths", task, pick });
    return { trees, ...made };
  } catch (e) {
    // What this run added goes again (a worktree it reused stays).
    for (const t of added.reverse()) await undoTree(t).catch(() => {});
    throw e;
  }
}

// Find the decisions already made (state 6) and Work out what each covers (state 19).
export const startFind = (o) => startStep("found", o);
export const startCovers = (o) => startStep("covers", o);
