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
//
// Specs (Build 2) start the spec preset the same way, with the pick under "spec": Start a spec
// (a fresh spec/<slug> worktree in a repo, or a tab at the root out of the repos), Recheck with an
// agent (spec/<slug>-recheck from the default branch, or the spec's own unmerged branch, or the
// root) and Carry on with an agent… (where the spec is). Add documents… copies picked files into
// the workspace's documents folder.
//
// Maps (spec herdr/maps): Make a map… and Update map start the spec preset's command with the "spec" pick, its
// instructions left out (the task says everything: where Archify is, where the map goes). In a repo the agent works
// on a maps/… branch in a worktree of its own (main's checkout never changes); in the workspace's maps folder, in place.

import { shared, setShared, readTextFile, home, appHome, window, knownAgents, spaces, pickFiles, notify } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import * as K from "./knobs.js";
import { parsePrSetting } from "./prdrafter.js";
import { buildSourceFrom } from "./buildfacts.js";
import { presetsOf } from "./startfacts.js";
import { parsePreset, usableRepo, stepBranchPlan, okId, launchPlan, herdrKey, takenBranches, defaultBranch, freeBranch, branchProblem, recordTask, findTask, coversTask, treeSlug,
  specTask, recheckTask, carryOnTask, recheckBranch, freeDocName, okDocName, addedToast, mkdirCommand, copyCommand, pickSource, pickKey } from "./pickfacts.js";
import { checkTask } from "./checkfacts.js";
import { makeMapPlan, updateMapPlan, makeMapTask, updateMapTask, mapBranch, mapTabName, mapStem, visualTask, visualBranch, visualTabName } from "./mapviewfacts.js";

export const PICK_KEY = "decision";
export const SPEC_KEY = "spec";
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const tilde = (p) => (p && p.startsWith(home() + "/") ? `~${p.slice(home().length)}` : p);
const message = (e) => String(e?.message ?? e);
export const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;

// herdr-ws-spec <args> --json, its answer parsed; throws with its words when it fails.
export async function spec(args, opts = {}) {
  // --json before a "--" (after it every argument is a word: a name that starts with --).
  const cut = args.indexOf("--");
  const full = cut < 0 ? [...args, "--json"] : [...args.slice(0, cut), "--json", ...args.slice(cut)];
  const r = await exec(specBin(), full, { timeout: 60000, ...opts }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  let out = null;
  try { out = JSON.parse(String(r.stdout ?? "").trim() || "null"); } catch {}
  if (r.code !== 0 || !out) throw new Error(out?.message || out?.error || String(r.stderr ?? "").trim() || `herdr-ws-spec ${args[0]} failed`);
  return out;
}

// The workspace as Specs sees it: its name, root, keep, dir and repos (herdr-ws-spec status).
export const specStatus = (workspace) => spec(["status", "--workspace", workspace]);

// The pick kept under "decision" (or `key`, "spec") in ~/.herdr/settings.jsonc.
export async function readPick(key = PICK_KEY) {
  const text = await readTextFile(`${home()}/.herdr/settings.jsonc`).catch(() => null);
  return { text, pick: parsePrSetting(text, key) };
}

// What this workspace starts the spec or decision preset with, and from where (pickfacts pickSource: its
// own pick in workspace.jsonc's decisions block, else the pick for every workspace in ~/.herdr/settings.jsonc;
// the default while its own can't be read or names an agent that isn't installed). status: herdr-ws-spec
// status's answer when the caller has it. { start, shown, from, why, def, defError, own, name }.
// fallback: the status the caller holds, used when a fresh one can't be read; with neither, { unread: true }
// (never read as "no pick of its own").
export async function resolvePick(workspace, key = PICK_KEY, { fallback = null } = {}) {
  const [{ pick }, fresh, known] = await Promise.all([
    readPick(key),
    PLAIN.test(String(workspace ?? "")) ? specStatus(workspace).catch(() => null) : null,
    knownAgents().catch(() => null),
  ]);
  const st = fresh ?? fallback;
  const installed = Array.isArray(known) && known.length ? known.filter((a) => a?.installed && Array.isArray(a.run)).map((a) => pickKey(a.key)) : null;
  const def = { agent: pick.agent ?? null, model: pick.model ?? null, effort: pick.effort ?? null };
  if (!st) return { unread: true, start: null, shown: def, def, from: "default", why: null, defError: pick.error ?? null, own: null, name: workspace };
  const own = st?.agents?.[key] ?? null;
  // Its own can't be read: a file that doesn't parse (whether it had one isn't known), or a block with a
  // mistake where it has one (readable, or there but the mistake itself: status' agentsUnread).
  const ownBroken = Boolean(st?.parseError || (st?.configError && (own || (st.agentsUnread ?? []).includes(key))));
  return { ...pickSource({ def, own, ownBroken, installed }), def, defError: pick.error ?? null, own, name: st?.name ?? workspace };
}

// Who builds cards together in this workspace and from where (the gear's third Agents row): the board's own rule
// (buildfacts.js buildSourceFrom, a byte copy) fed what the board's start dialog feeds it: settings.jsonc,
// herdr-ws-spec status (null when it can't be read: never "no pick of its own"), the presets as the board lists
// them and knownAgents(). fallback: the status the caller holds, used when a fresh one can't be read.
export async function resolveBuild(workspace, { fallback = null } = {}) {
  const [settingsText, fresh, known] = await Promise.all([
    readTextFile(`${home()}/.herdr/settings.jsonc`).catch(() => null),
    PLAIN.test(String(workspace ?? "")) ? specStatus(workspace).catch(() => null) : null,
    knownAgents().catch(() => null),
  ]);
  // The presets as the board's dialog reads them (startfacts.js presetsOf, the same copy): null while unpublished.
  const presets = presetsOf(shared("workspaces.presets"), workspace), agents = Array.isArray(known) && known.length ? known : null;
  // presets and agents with it: the gear's picker shows what a pick runs by itself (buildfacts.js buildOwn).
  return { ...buildSourceFrom({ settingsText, status: fresh ?? fallback, presets, agents }), presets, agents };
}

// A preset by name ("decision", "spec"): the workspace's or the global one of that name, else this
// mod's copy (<name>.md beside this file).
export async function presetNamed(name, workspace) {
  const p = shared("workspaces.presets") ?? {};
  const own = (workspace && p.workspaces?.[workspace]) || [];
  const hit = [...own, ...(p.global ?? [])].find((x) => x && x.name === name && !x.error);
  if (hit) return hit;
  const file = `${appHome()}/mods/ws-specs/${name}.md`;
  const text = await readTextFile(file).catch(() => null);
  const preset = text == null ? null : parsePreset(name, file, text);
  if (!preset || preset.error) throw new Error(`No ${name} preset: install examples/presets/${name}.md, or copy the ws-specs mod again.`);
  return preset;
}
export const decisionPreset = (workspace) => presetNamed("decision", workspace);
export const specPreset = (workspace) => presetNamed("spec", workspace);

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
// preset: the preset to start instead of presetName's (Make a map: the spec preset's command without its instructions).
async function runPreset({ workspace, folder, name, task, pick, inTree = false, presetName = "decision", status = null, preset = null, quiet = false }) {
  preset = preset ?? await presetNamed(presetName, workspace);
  // No pick handed over (an untouched picker, Recheck, Carry on): what this workspace starts with, read now
  // (the caller's status when a fresh one can't be read; refused in words with neither).
  if (!pick) pick = await startingPick(workspace, presetName === "spec" ? SPEC_KEY : PICK_KEY, status);
  let run = null;
  if (pick?.agent) {
    const known = await knownAgents().catch(() => []);
    run = (known ?? []).find((a) => a.key === herdrKey(pick.agent))?.run ?? null;
  }
  const plan = launchPlan({ preset, pick, run, launcher: shared("workspaces.launcher") === true, task, windows: window()?.platform === "windows" }, K);
  if (!plan) throw new Error(`The ${presetName} preset (${tilde(preset.file)}) has no command.`);
  // quiet: its tab opens behind what the person looks at.
  const extra = { ...(plan.task ? { task: plan.task } : {}), ...(quiet ? { focus: false } : {}) };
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
    const made = await runPreset({ workspace, status: st, folder: root, name: replaces ? "Replace decision" : "Record decision", task, pick });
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
    const made = await runPreset({ workspace, status: st, folder: wt.path, name: wt.branch.slice("decision/".length) || "decision", task, pick, inTree: true });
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
    const made = await runPreset({ workspace, status: st, folder: st.root, name: step === "found" ? "Find decisions" : "Decision paths", task, pick });
    return { trees, ...made };
  } catch (e) {
    // What this run added goes again (a worktree it reused stays).
    for (const t of added.reverse()) await undoTree(t).catch(() => {});
    throw e;
  }
}

// Where a slice's branch stands, in words, for the agent that reads its code.
async function branchWords(repo, branch, base) {
  if (!branch) return "no branch noted";
  const ref = (await sha(repo.path, `refs/heads/${branch}`)) ? `refs/heads/${branch}` : (await sha(repo.path, `refs/remotes/origin/${branch}`)) ? `refs/remotes/origin/${branch}` : null;
  if (!ref) return `branch ${branch}, which isn't there any more (merged and deleted, or never pushed)`;
  const name = ref.replace(/^refs\/(heads|remotes)\//, "");
  if (base && (await sha(repo.path, ref)) === (await sha(repo.path, base))) return `branch ${name}, the same as ${base}`;
  return `branch ${name}, ${base && await mergedInto(repo.path, ref, base) ? `merged into ${base}` : `not merged${base ? ` into ${base}` : ""}`}`;
}

// A withdrawn spec's decisions whose build was started: one agent reads the code for all of them (Specs' Withdraw…, and
// Check again). The workspace's own agent for decisions, started as Record's is, with nothing of the preset's instructions
// (they are about writing decisions): the task says everything (checkfacts.js checkTask). herdr-ws-spec keeps which
// terminal it runs in; only that one's answers count. One that can't be started is written down as that, and thrown.
export async function startCheck({ workspace, spec: id, status = null }) {
  wsCheck(workspace);
  if (!okId(id)) throw new Error("No spec to check.");
  const ask = (...a) => spec(["spec", "code-check", id, ...a, "--me", "--workspace", workspace]);
  const p = await ask("--begin");
  let made = null;
  try {
    const st = status ?? await specStatus(workspace), wsName = st.name || workspace;
    if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in`);
    const repos = await Promise.all((st.repos ?? []).filter((r) => usableRepo(r) && r.path).map(async (r) => ({ name: r.name, path: r.path, base: (await repoInfo(r.path).catch(() => null))?.start?.name ?? null })));
    const slices = await Promise.all(p.slices.map(async (s) => {
      const repo = repos.find((r) => r.name === s.repo) ?? (repos.length === 1 ? repos[0] : null);
      return { ...s, where: [repo ? await branchWords(repo, s.branch, repo.base) : s.branch ? `branch ${s.branch}` : "", s.pr ? `pull request ${s.pr}` : ""].filter(Boolean).join(", ") };
    }));
    const task = checkTask({ workspace, wsName, p, slices, repos: repos.map((r) => ({ ...r, path: tilde(r.path) })) });
    made = await runPreset({ workspace, status: st, folder: st.root, name: p.decisions.length === 1 ? "Check decision" : "Check decisions", task, preset: { ...(await decisionPreset(workspace)), body: "", name: "check" }, quiet: true });
    if (!made.terminal) throw new Error("Herdr didn't say which terminal the agent is in");
  } catch (e) {
    await ask("--failed", p.run, "--why", message(e)).catch(() => {});
    throw e;
  }
  await ask("--started", p.run, "--terminal", String(made.terminal));
  return { decisions: p.decisions, ...made };
}

// Find the decisions already made (state 6) and Work out what each covers (state 19).
export const startFind = (o) => startStep("found", o);
export const startCovers = (o) => startStep("covers", o);

// --- Specs ---

// The worktree of an existing branch (a spec's own spec/<slug>, not merged yet): the one already
// on it, else one added for the local branch, else a local branch from origin's. Never a new name:
// the spec is on that branch. { path, branch, base, repo, made, newBranch, sha, folder }.
export async function openTree(folder, branch) {
  const info = await repoInfo(folder);
  const there = await treeOn(folder, branch);
  const out = (path, made, newBranch, at) => ({ path, branch, base: info.start?.name ?? "", repo: info.name, made, newBranch, sha: at, folder });
  if (there) return out(there, false, false, null);
  const local = Boolean(await sha(folder, `refs/heads/${branch}`));
  const remote = !local && Boolean(await sha(folder, `refs/remotes/origin/${branch}`));
  if (!local && !remote) throw new Error(`${branch} isn't in ${info.name} any more.`);
  const path = `${await worktreeRoot()}/${info.name}/${treeSlug(branch)}`;
  if (await fs.exists(path).catch(() => false)) throw new Error(`${tilde(path)} is already there and isn't ${branch}'s worktree.`);
  const r = await git(folder, local ? ["worktree", "add", path, branch] : ["worktree", "add", "--no-track", "-b", branch, path, `origin/${branch}`], 600000);
  if (r.code !== 0) throw new Error(String(r.stderr ?? "").trim() || "git worktree add failed");
  return out(path, true, !local, await sha(folder, `refs/heads/${branch}`));
}

// The pick handed over, else what this workspace starts the spec preset with (resolvePick), read now: the
// view's status may be older than a pick made in the gear, another view or the file; it's used only when a
// fresh one can't be read.
const specPick = async (pick, workspace, status = null) => pick ?? await startingPick(workspace, SPEC_KEY, status);
async function startingPick(workspace, key, status) {
  const r = await resolvePick(workspace, key, { fallback: status });
  if (r.unread) throw new Error(`Couldn't read what ${key === SPEC_KEY ? "Start a spec" : "Record"} starts with in ${workspace} (herdr-ws-spec status gave no answer), so nothing was started. Try again.`);
  return r.start;
}
// The documents folder: status's docsDir, else docs beside the decisions folder.
export const docsDirOf = (st) => st.docsDir || (st.dir ? `${String(st.dir).replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "")}/docs` : "");
const tabName = (s) => String(s ?? "spec").replace(/^spec\//, "").slice(0, 40) || "spec";

// Start a spec (state 9). where: a repo's name or "out"; branch: spec/<slug> (a repo); documents:
// names in the documents folder. Returns { branch, path, terminal, tab, space }.
export async function startSpec({ workspace, text, where, branch = "", documents = [], pick = null, status = null }) {
  wsCheck(workspace);
  if (!String(text ?? "").trim()) throw new Error("Say what the feature is first.");
  const st = status ?? await specStatus(workspace);
  const wsName = st.name || workspace;
  const docs = (documents ?? []).filter(okDocName);
  pick = await specPick(pick, workspace, st);
  if (where === "out") {
    if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in.`);
    const task = specTask({ workspace, wsName, text, documents: docs, docsDir: tilde(docsDirOf(st)), where: { kind: "out", dir: tilde(st.specsDir ?? "") } });
    const made = await runPreset({ workspace, status: st, folder: st.root, name: "Start spec", task, pick, presetName: "spec" });
    return { branch: null, path: st.root, ...made };
  }
  const repo = repoOf(st, where);
  if (!repo) throw new Error(`${where} isn't one of ${wsName}'s repos Specs can read.`);
  const problem = branchProblem(branch, "spec/");
  if (problem) throw new Error(problem);
  const wt = await makeTree(repo.path, branch.trim(), { fresh: true });
  try {
    const task = specTask({ workspace, wsName, text, documents: docs, docsDir: tilde(docsDirOf(st)), inRepoFlag: st.keep === "out",
      where: { kind: "repo", repo: repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, fresh: true } });
    const made = await runPreset({ workspace, status: st, folder: wt.path, name: tabName(wt.branch), task, pick, inTree: true, presetName: "spec" });
    return { branch: wt.branch, path: wt.path, ...made };
  } catch (e) {
    await undoTree(wt).catch(() => {});
    throw e;
  }
}

// Where a spec agent works on an existing spec: a repo spec on its own unmerged branch, in that
// branch's worktree; a merged repo spec (Recheck only), a fresh spec/<slug>-recheck from the default
// branch (fresh: another branch's name, Visualize changes' spec/<slug>-visual); one in the workspace's folder, the
// root. { tree, where, folder, inTree }.
async function specPlace(st, spec, { recheck = false, fresh = null } = {}) {
  const wsName = st.name || "";
  const slug = spec.slug || String(spec.id).split("/").pop();
  if (!spec.repo) {
    if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in.`);
    return { tree: null, folder: st.root, inTree: false, where: { kind: "out", dir: tilde(st.specsDir ?? ""), file: tilde(spec.file ?? "") } };
  }
  const repo = repoOf(st, spec.repo);
  if (!repo) throw new Error(`${spec.repo} isn't one of ${wsName}'s repos Specs can read.`);
  const rel = `docs/specs/${slug}/spec.md`;
  if (spec.branch && spec.merged === false) {
    const wt = await openTree(repo.path, spec.branch);
    return { tree: wt, folder: wt.path, inTree: true, where: { kind: "repo", repo: repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, fresh: false, file: rel } };
  }
  // Only in main's checkout, never committed (a hand-written file): no branch has it, so no worktree would.
  if (spec.untracked === true || (spec.merged === false && !spec.branch))
    throw new Error(`${spec.id} isn't committed: commit it on a spec/ branch, then try again.`);
  if (!recheck && !fresh) throw new Error(`${spec.id} is merged; carry on from a branch of its own with Recheck, or ask for changes.`);
  const wt = await makeTree(repo.path, fresh ?? recheckBranch(slug), { fresh: true });
  return { tree: wt, folder: wt.path, inTree: true, where: { kind: "repo", repo: repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, fresh: true, file: rel } };
}

// Recheck with an agent (state 8). quote: the Quote that's gone ({ doc, text, file, why } or its
// text), under `criterion`; gone: several, [{ criterion, text, doc, missing }], instead.
export async function startRecheck({ workspace, spec, criterion = null, quote = null, gone = null, pick = null, status = null }) {
  wsCheck(workspace);
  if (!spec || !okId(spec.id)) throw new Error("No spec to recheck.");
  const st = status ?? await specStatus(workspace);
  const list = Array.isArray(gone) && gone.length ? gone
    : quote ? [{ criterion, text: typeof quote === "string" ? quote : quote.text, doc: (typeof quote === "object" && quote.doc) || "its document",
      missing: typeof quote === "object" && (quote.file === null && /isn't there|not there|missing/i.test(String(quote.why ?? ""))) }] : [];
  pick = await specPick(pick, workspace, st);
  const place = await specPlace(st, spec, { recheck: true });
  try {
    const task = recheckTask({ workspace, wsName: st.name || workspace, spec, gone: list, where: place.where });
    const made = await runPreset({ workspace, status: st, folder: place.folder, name: `Recheck ${tabName(spec.slug || String(spec.id).split("/").pop())}`.slice(0, 40), task, pick, inTree: place.inTree, presetName: "spec" });
    return { branch: place.tree?.branch ?? null, path: place.folder, ...made };
  } catch (e) {
    await undoTree(place.tree).catch(() => {});
    throw e;
  }
}

// Carry on with an agent… (a spec being shaped whose agent ended): a fresh agent from the spec preset. answered: the
// open questions' numbers with an Answer line saved in Specs (carryOnTask tells the agent they're the person's choices).
export async function startCarryOn({ workspace, spec, pick = null, status = null, answered = [] }) {
  wsCheck(workspace);
  if (!spec || !okId(spec.id)) throw new Error("No spec to carry on with.");
  const st = status ?? await specStatus(workspace);
  pick = await specPick(pick, workspace, st);
  const place = await specPlace(st, spec);
  try {
    const task = carryOnTask({ workspace, wsName: st.name || workspace, spec, where: place.where, answered });
    const made = await runPreset({ workspace, status: st, folder: place.folder, name: tabName(spec.slug || String(spec.id).split("/").pop()), task, pick, inTree: place.inTree, presetName: "spec" });
    return { branch: place.tree?.branch ?? null, path: place.folder, ...made };
  } catch (e) {
    await undoTree(place.tree).catch(() => {});
    throw e;
  }
}

// Visualize changes / Refresh visual diff (a spec's Visual changes, herdr/maps S3): an agent from the workspace's spec
// pick draws (or brings up to date) the spec's Archify diagrams beside its spec.md. Where, as specPlace says: the
// workspace's folder in place; a spec on its own unmerged branch in that branch's worktree; a merged repo spec on a
// fresh spec/<slug>-visual branch in a worktree (main's checkout untouched). archify: the engine's folder; maps: the
// baseline maps ([{ id, file }]). Returns { branch, path, terminal, tab, space }.
export async function startVisualize({ workspace, archify, spec, maps = [], refresh = false, pick = null, status = null }) {
  wsCheck(workspace);
  if (!archify) throw new Error("Archify isn't installed: install it in Maps first.");
  if (!spec || !okId(spec.id)) throw new Error("No spec to draw.");
  const st = status ?? await specStatus(workspace);
  pick = await specPick(pick, workspace, st);
  const slug = spec.slug || String(spec.id).split("/").pop();
  // Diagrams still on a spec/<slug>-visual branch of their own (drawn there, not merged): refreshed on that branch.
  const drawnOn = spec.repo ? (spec.diagrams ?? []).find((d) => d.branch)?.branch ?? null : null;
  const repo = drawnOn ? repoOf(st, spec.repo) : null;
  let place;
  if (drawnOn && repo) {
    const wt = await openTree(repo.path, drawnOn);
    place = { tree: wt, folder: wt.path, inTree: true, where: { kind: "repo", repo: repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, fresh: false, file: `docs/specs/${slug}/spec.md` } };
  } else place = await specPlace(st, spec, { fresh: visualBranch(slug) });
  try {
    const task = visualTask({ workspace, wsName: st.name || workspace, archify: tilde(archify), spec: { ...spec, file: tilde(spec.file) },
      where: place.where, maps: (maps ?? []).map((m) => ({ id: m.id, file: tilde(m.file) })), refresh });
    const made = await runPreset({ workspace, status: st, folder: place.folder, name: visualTabName(refresh ? "refresh" : "make", slug), task, pick, inTree: place.inTree, presetName: "spec", preset: await mapPreset(workspace) });
    return { branch: place.tree?.branch ?? null, path: place.folder, ...made };
  } catch (e) {
    await undoTree(place.tree).catch(() => {});
    throw e;
  }
}

// --- Maps ---

// The spec preset's command alone, for a map agent: the workspace's spec pick (agent, model, effort) starts it, and
// the task says everything (the preset's own instructions are for shaping a spec, not for drawing a map).
const mapPreset = async (workspace) => ({ ...(await specPreset(workspace)), body: "", name: "map" });

// Make a map… (Archify installed, no map yet). archify: the engine's folder (map engine status' path); mapsDir: the
// workspace's maps folder (map list's). Keep "in": a fresh maps/architecture worktree per repo Specs can read and one
// agent at the workspace's root, told which folder each map goes to (main's checkouts never change); keep "out" (or
// no repo): no worktree, the agent writes every map in the maps folder. Returns { trees, terminal, tab, space }.
export async function startMakeMap({ workspace, archify, mapsDir, maps = [], pick = null, status = null }) {
  wsCheck(workspace);
  if (!archify) throw new Error("Archify isn't installed: install it first.");
  if (!mapsDir) throw new Error("The maps folder isn't known yet: press Refresh, then try again.");
  const st = status ?? await specStatus(workspace);
  const wsName = st.name || workspace;
  if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in.`);
  pick = await specPick(pick, workspace, st);
  const plan = makeMapPlan(st);
  const added = [];
  try {
    for (const r of plan.out ? [] : plan.repos) added.push(await makeTree(r.path, mapBranch("make"), { fresh: true }));
    const trees = added.map((t) => ({ repo: t.repo, path: tilde(t.path), branch: t.branch, base: t.base }));
    const task = makeMapTask({ workspace, wsName, archify: tilde(archify), mapsDir: tilde(mapsDir), trees, out: plan.out, repos: plan.repos, existing: (maps ?? []).map((m) => ({ id: m.id, file: tilde(m.file) })) });
    const made = await runPreset({ workspace, status: st, folder: st.root, name: mapTabName("make"), task, pick, presetName: "spec", preset: await mapPreset(workspace) });
    return { trees, ...made };
  } catch (e) {
    for (const t of added.reverse()) await undoTree(t).catch(() => {});
    throw e;
  }
}

// Update map (a picked map): a map in a repo's docs/maps on a fresh maps/<stem>-update branch in a worktree, the agent
// started in it; one in the workspace's folder edited in place, the agent at the root. map: the list's map.
export async function startUpdateMap({ workspace, archify, map, pick = null, status = null }) {
  wsCheck(workspace);
  if (!archify) throw new Error("Archify isn't installed: install it first.");
  if (!map?.id || !map.file) throw new Error("No map to update.");
  const st = status ?? await specStatus(workspace);
  const wsName = st.name || workspace;
  pick = await specPick(pick, workspace, st);
  const plan = updateMapPlan(map, st);
  if (plan.kind === "none") throw new Error(plan.why);
  const stem = mapStem(map.file);
  const preset = await mapPreset(workspace);
  if (plan.kind === "repo") {
    const wt = await makeTree(plan.repo.path, mapBranch("update", stem), { fresh: true });
    try {
      // A repo's maps are read from <repo>/docs/maps alone (herdr-ws-spec map list): the same place in the worktree.
      const file = `docs/maps/${base(map.file)}`;
      const task = updateMapTask({ workspace, wsName, archify: tilde(archify), map, where: { kind: "repo", repo: plan.repo.name, path: tilde(wt.path), branch: wt.branch, base: wt.base, file, mainFile: tilde(map.file) } });
      const made = await runPreset({ workspace, status: st, folder: wt.path, name: mapTabName("update", stem), task, pick, inTree: true, presetName: "spec", preset });
      return { branch: wt.branch, path: wt.path, ...made };
    } catch (e) {
      await undoTree(wt).catch(() => {});
      throw e;
    }
  }
  if (!st.root) throw new Error(`${wsName} has no root folder to start the agent in.`);
  const repoPath = map.repo ? (st.repos ?? []).find((r) => r.name === map.repo)?.path ?? null : null;
  const task = updateMapTask({ workspace, wsName, archify: tilde(archify), map: { ...map, file: tilde(map.file) }, where: { kind: "folder", repoPath: repoPath ? tilde(repoPath) : null } });
  const made = await runPreset({ workspace, status: st, folder: st.root, name: mapTabName("update", stem), task, pick, presetName: "spec", preset });
  return { branch: null, path: st.root, ...made };
}

// The documents folder's files, as names relative to it (subfolders three deep, nothing hidden).
export async function listDocs(folder) {
  const out = [];
  const walk = async (dir, rel, depth) => {
    let ents = [];
    try { ents = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (!e?.name || e.name.startsWith(".")) continue;
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory?.()) { if (depth < 3) await walk(`${dir}/${e.name}`, name, depth + 1); }
      else out.push(name);
    }
  };
  if (folder) await walk(folder, "", 1);
  return out.sort((a, b) => a.localeCompare(b));
}

const sameBytes = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);

// Add documents…: the system's file picker (several files), each picked file copied into the
// workspace's documents folder. The folder is made and the files copied by the system's own commands
// (mkdirCommand, copyCommand): a mod's fs only reads under home and writes under its app folder, so
// it is used here for reading alone. A file already there with the same bytes is left as it is; a
// different one of that name gets -2, -3 … Toasts what it did. Null on cancel. `files`: the paths,
// instead of asking the picker (a test driver).
// Returns { folder, copied: [{ name, file }], same: [name], failed: [{ name, why }] }.
export async function addDocuments({ workspace, status = null, quiet = false, files = null }) {
  wsCheck(workspace);
  const st = status ?? await specStatus(workspace);
  const folder = docsDirOf(st);
  if (!folder) throw new Error(`${st.name || workspace} has no documents folder.`);
  const picked = Array.isArray(files) ? files : await pickFiles({ prompt: "Add", multiple: true });
  if (!picked || !picked.length) return null;
  const windows = window()?.platform === "windows";
  const run = async ([cmd, args]) => exec(cmd, args, { timeout: 60000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  const made = await run(mkdirCommand(folder, windows));
  if (made.code !== 0) throw new Error(`Couldn't make ${tilde(folder)}: ${String(made.stderr ?? "").trim() || `exit ${made.code}`}`);
  const res = { folder, copied: [], same: [], failed: [] };
  const taken = (await fs.readdir(folder).catch(() => [])).map(String);
  for (const src of picked) {
    const name = base(src);
    try {
      if (taken.some((n) => n.toLowerCase() === name.toLowerCase())) {
        const [mine, there] = await Promise.all([fs.readFile(src).catch(() => null), fs.readFile(`${folder}/${name}`).catch(() => null)]);
        if (sameBytes(mine, there)) { res.same.push(name); continue; }
      }
      const to = freeDocName(name, taken);
      const dest = `${folder}/${to}`;
      const r = await run(copyCommand(src, dest, windows));
      if (r.code !== 0 || !(await fs.exists(dest).catch(() => false))) throw new Error(String(r.stderr ?? "").trim() || (r.code === 0 ? "the copy isn't there" : `exit ${r.code}`));
      taken.push(to);
      res.copied.push({ name: to, file: dest });
    } catch (e) { res.failed.push({ name, why: message(e) }); }
  }
  if (!quiet) notify(addedToast({ wsName: st.name || workspace, folder: tilde(folder), copied: res.copied.map((c) => c.name), same: res.same, failed: res.failed }));
  setShared("workspaces.specs.changed", { workspace, at: Date.now() });
  return res;
}
