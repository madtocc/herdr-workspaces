// agentpr.js: Open PR… for an agent: which folder it's in, whether that folder can take a pull request, and
// what the dialog opens with. The Agents menu's row (ws-agents) and the command palette's Open PR… (ws-tabs)
// use it, so they never disagree; the copies are kept the same (scripts/copies.txt). Whether it can is
// prcreatefacts.js canOpenPr(), the rule of Changes and Worktrees.
//
// Nothing here calls Herdr: the caller hands in `io` ({ exec, shared, setShared, pause(ms), now }), so
// `node --test` can run it on a real repo. Git is asked each time (a `git switch` counts at once); GitHub
// only for a branch with commits ahead of its base, and its answer is kept five minutes per branch and
// HEAD, shared by both mods and every window (shared "workspaces.agents.prs"). A second ask joins one on its way
// within a mod; the menu and the palette pressed at the same moment each ask.
import { canOpenPr, baseName, newestPr, okBranch } from "./prcreatefacts.js";

// { "<repo's git dir>\n<branch>\n<HEAD>": { at, known, pr } }; at: when GitHub was asked.
export const ANSWERS_KEY = "workspaces.agents.prs";
// The dialog just opened one: { at, root, on, branch, url } (ws-changes prdialog.js).
export const OPENED_KEY = "workspaces.pr.opened";
export const KEEP = 300000;
// How long a press waits: the menu then opens without the row, the palette says GitHub can't be reached.
export const WAIT = 2000;
// The end of WAIT kept for stayed()'s look at what's open: GitHub gets the rest, so a press never waits longer than WAIT.
const LOOK = 200;
// An answer slower than this opens nothing once the person has moved on (stayed()).
const QUICK = 300;
const GH_TIMEOUT = 30000, GIT_TIMEOUT = 10000, MOST = 40;
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

// --- the agent and its folder ---

// The folder an agent's row takes its branch from: its pane's live folder, else its terminal's. null: none
// known, or it's on another machine ("vps/t7").
export function agentFolder(a, panes, terminals) {
  if (!a?.address || a.address.includes("/")) return null;
  const pane = a.pane ? (panes ?? []).find((p) => p.pane === a.pane) : null;
  return pane?.cwd || (terminals ?? []).find((t) => t.address === a.address)?.cwd || null;
}

// The agent that has the keyboard: the one in the terminal focused() names (`shown`: a terminal shown in the pane's
// place), a pane's or the bottom panel's. A plain shell or a view's pane there: null, as focused().agent still names
// the agent shown last. That one counts only with no pane and no terminal focused (a layout's agent block).
export function focusedAgent(focused, agents, terminals) {
  const at = focused?.shown ?? focused?.terminal ?? (focused?.pane ? null : focused?.agent) ?? null;
  if (!at) return null;
  return (agents ?? []).find((a) => a.address === at) ?? (terminals ?? []).find((t) => t.address === at && t.status) ?? null;
}

// --- what git says ---

const lines = (r) => String(r?.stdout ?? "").split(/\r?\n/).filter(Boolean);
const tail = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? "";

// A repo's name from its git common dir: "<name>/.git", or a hidden bare "<name>/.bare" (Worktrees' repoName()).
export const repoOf = (common) => tail(String(common ?? "").replace(/\\/g, "/").replace(/\/+$/, "").replace(/\/\.(git|bare)$/, ""));

// A folder's checkout: { root, common, repo, branch, head, base, baseRef, ahead }, with `why` set where that already
// rules a pull request out: "norepo" (or the folder is gone), "detached", "noorigin", "nobase", "base", "nothing".
export async function readCheckout(folder, io) {
  const git = (args) => io.exec("git", [...READ, ...args], { cwd: folder, timeout: GIT_TIMEOUT }).catch(() => ({ code: 1, stdout: "" }));
  const [where, headRef, sha, origin, sym] = await Promise.all([
    git(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]),
    git(["symbolic-ref", "-q", "HEAD"]),
    git(["rev-parse", "--verify", "-q", "HEAD"]),
    git(["remote", "get-url", "origin"]),
    git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]),
  ]);
  const [root, common] = where.code === 0 ? lines(where) : [];
  if (!root || !common) return { folder, why: "norepo" };
  const g = { folder, root, common, repo: repoOf(common), branch: null, head: null, base: null, baseRef: null, ahead: 0, why: null };
  g.head = sha.code === 0 ? lines(sha)[0] ?? null : null;
  g.branch = headRef.code === 0 ? (lines(headRef)[0] ?? "").replace(/^refs\/heads\//, "") || null : null;
  if (!g.branch) return { ...g, why: "detached" };
  if (origin.code !== 0) return { ...g, why: "noorigin" };
  g.baseRef = sym.code === 0 ? lines(sym)[0] ?? null : null;
  if (!g.baseRef) for (const n of ["main", "master"]) if ((await git(["rev-parse", "--verify", "-q", `refs/remotes/origin/${n}`])).code === 0) { g.baseRef = `origin/${n}`; break; }
  if (!g.baseRef) return { ...g, why: "nobase" };
  g.base = baseName(g.baseRef);
  if (g.branch === g.base) return { ...g, why: "base" };
  if (!g.head || !okBranch(g.branch)) return { ...g, why: "nothing" };
  const count = await git(["rev-list", "--count", `${g.baseRef}..HEAD`]);
  g.ahead = count.code === 0 ? Number(count.stdout.trim()) || 0 : 0;
  return g.ahead > 0 ? g : { ...g, why: "nothing" };
}

// --- what GitHub says ---

export const answerKey = (g) => [g.common, g.branch, g.head].join("\n");

// The answer still good for this branch and HEAD, or null: KEEP old at most, and asked after the last pull
// request opened from the dialog (any of its answers may be about to change).
export function keptAnswer(all, key, opened, now) {
  const a = all?.[key];
  if (!a || !(now - a.at >= 0 && now - a.at < KEEP)) return null;
  return opened?.at && a.at <= opened.at ? null : a;
}

// The answers with this one in: the old ones go, the newest MOST stay.
export function withAnswer(all, key, answer, now) {
  const rest = Object.entries(all ?? {}).filter(([k, a]) => k !== key && a && now - a.at >= 0 && now - a.at < KEEP);
  return Object.fromEntries([[key, answer], ...rest].sort((x, y) => y[1].at - x[1].at).slice(0, MOST));
}

// GitHub's word with the dialog's: a pull request it opened on this branch in the last KEEP that GitHub's list
// doesn't have yet counts as open.
export function withOpened(answer, g, opened, now) {
  if (!opened || opened.on || opened.root !== g.root || opened.branch !== g.branch || !(now - opened.at < KEEP)) return answer;
  const number = Number(/\/pull\/(\d+)/.exec(opened.url ?? "")?.[1] ?? 0);
  if (!number || (answer.pr && answer.pr.number >= number)) return answer;
  return { ...answer, known: true, pr: { state: "OPEN", number, url: opened.url, head: g.head } };
}

// Reads on their way, so a second ask joins the first: key -> { at, p }. One older than its command's own limit
// is taken for lost (its view went away under it).
const reading = new Map(), asking = new Map();
function joined(map, key, limit, now, fresh, start) {
  const was = map.get(key);
  if (was && now - was.at < limit && fresh(was)) return was.p;
  const mine = { at: now, p: null };
  mine.p = start(now).finally(() => { if (map.get(key) === mine) map.delete(key); });
  map.set(key, mine);
  return mine.p;
}

// `again`: a failed answer is asked for again at once (the palette, pressed to try again); a menu takes it as it is.
async function askGitHub(g, io, again) {
  const key = answerKey(g), opened = io.shared(OPENED_KEY);
  const kept = keptAnswer(io.shared(ANSWERS_KEY), key, opened, io.now());
  if (kept && (kept.known || !again)) return kept;
  return joined(asking, key, GH_TIMEOUT + 5000, io.now(), (was) => !(opened?.at && was.at <= opened.at), async (at) => {
    const r = await io.exec("gh", ["pr", "list", `--head=${g.branch}`, "--state", "all", "--limit", "5", "--json", "number,url,state,headRefOid,isCrossRepository"],
      { cwd: g.root, timeout: GH_TIMEOUT }).catch(() => null);
    const answer = { at, known: r?.code === 0, pr: r?.code === 0 ? newestPr(r.stdout) : null };
    io.setShared(ANSWERS_KEY, withAnswer(io.shared(ANSWERS_KEY), key, answer, io.now()));
    return answer;
  });
}

// --- where the person is ---

// The focused pane or terminal, the view shown full size and the workspace, as one string.
export function placeOf(io) {
  const f = io.focused();
  return JSON.stringify([f?.space, f?.tab, f?.pane, f?.terminal, f?.shown, io.shared("workspaces.screen")?.screen, io.shared("workspaces.active")].map((x) => x ?? null));
}
// The names of what's open over the layout (dialogs, popups, the command palette), toasts left out; null: not known.
// No mod call lists them, herdr-app does.
async function overlaysOpen(io) {
  const r = await io.exec("herdr-app", ["status"], { timeout: 1000 }).catch(() => null);
  try { return JSON.parse(r.stdout).overlays.map(String).filter((n) => !/toast/.test(n)); } catch { return null; }
}
// Whether `now` has something open that `before` hadn't.
export const openedMore = (before, now) => Boolean(before && now) && now.some((n) => now.filter((x) => x === n).length > before.filter((x) => x === n).length);

// --- the whole look ---

// Whether the agent's folder can take a pull request: { ok: true, …the checkout, dirty } or { ok: false, why, … }.
// Returns { first, rest, stayed }: `first` settles LOOK short of `wait` ms ("github" when GitHub hasn't answered by then); `rest`
// once everything asked has ended, its answer kept for the next look. Await `rest` too, in the same task. `stayed()`, asked
// once `first` settled: false when that took a moment and the person has gone to another pane, view or workspace, or
// opened something over the layout, so what the press asked for would come up over it and take the keyboard. It answers
// within LOOK ms: true when herdr-app hasn't said what's open by then.
export function lookForPr(folder, io, { wait = WAIT, again = false } = {}) {
  const began = io.now(), place = placeOf(io), before = overlaysOpen(io);
  let g = null, ready = null;
  const late = io.pause(wait - LOOK);
  const look = (async () => {
    g = await joined(reading, folder, GIT_TIMEOUT, io.now(), () => true, () => readCheckout(folder, io));
    if (g.why) return { ok: false, ...g };
    // How many files stay behind, for the dialog's note. A slow one (a huge repo) holds nothing up: null, no note.
    const files = io.exec("git", [...READ, "status", "--porcelain"], { cwd: g.root, timeout: GIT_TIMEOUT }).then((r) => (r.code === 0 ? lines(r).length : null), () => null);
    const answer = withOpened(await askGitHub(g, io, again), g, io.shared(OPENED_KEY), io.now());
    if (!canOpenPr({ ...g, pr: answer.pr, known: answer.known }))
      return { ok: false, ...g, pr: answer.pr, why: !answer.known ? "github" : answer.pr?.state === "OPEN" ? "open" : "closed" };
    ready = { ok: true, ...g, dirty: null };
    return { ...ready, dirty: await Promise.race([files, io.pause(300).then(() => null)]) };
  })();
  return { first: Promise.race([look, late.then(() => ready ?? { ok: false, ...(g ?? { folder }), why: g?.why ?? "github" })]), rest: look,
    stayed: async () => placeOf(io) === place && (io.now() - began < QUICK || !(await Promise.race([Promise.all([before, overlaysOpen(io)]).then(([a, b]) => openedMore(a, b)), io.pause(LOOK).then(() => false)]))) };
}

// A long branch in a sentence, cut in its middle so what follows it still shows.
const short = (b) => { const c = [...String(b ?? "")]; return c.length > 36 ? `${c.slice(0, 20).join("")}…${c.slice(-15).join("")}` : c.join(""); };

// Why there's nothing to open, in one line, for the palette's toast (the menu just has no row).
export function whyNot(r) {
  const repo = r?.repo || "this repo", n = r?.pr?.number, branch = short(r?.branch), base = short(r?.base);
  const said = {
    noagent: "focus an agent first",
    machine: "the agent is on another machine",
    norepo: "the agent's folder isn't in a git repo",
    detached: `${repo} isn't on a branch (detached HEAD)`,
    noorigin: `${repo} has no origin remote`,
    nobase: `can't tell ${repo}'s base branch`,
    base: `${branch} is the base branch`,
    nothing: `nothing on ${branch} ahead of ${base}`,
    open: `#${n} is already open for ${branch}`,
    closed: `nothing new on ${branch} since #${n} was ${r?.pr?.state === "MERGED" ? "merged" : "closed"}`,
  }[r?.why];
  return `Open PR: ${said ?? (branch ? `can't reach GitHub to check ${branch}` : "git didn't answer in the agent's folder")}`;
}

// The workspace an agent's space is in (shared "workspaces.assigned": space id -> workspace id, false: in none), else
// the one shown (a bottom panel's agent has no space).
export function workspaceFor(space, shared) {
  const at = (shared("workspaces.assigned") ?? {})[space];
  return (at === undefined ? shared("workspaces.active") : at) || null;
}

// Changes' Open a pull request dialog for a look that's ok, as Worktrees' Open PR… opens it. `workspace`: the agent's.
export function prOverlay(r, workspace) {
  return {
    mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true,
    props: { dialog: "pr", root: r.root, on: null, branch: r.branch, base: r.base, baseRef: r.baseRef, ahead: r.ahead, dirty: r.dirty ?? 0, workspace: workspace ?? null, repo: r.repo },
  };
}
