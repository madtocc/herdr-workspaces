// Worktrees: every git worktree of one workspace's repos. It's the workspace's own
// screen: the layout holds one copy (props { screen: true }) that shows the worktrees
// of the workspace shown in the switcher and follows it, and the switcher menu's
// "Open … worktrees" shows it in place of the tabs, from any space. In a tab or pane
// of its own (props { workspace }) it keeps to that workspace. A pane beside the
// terminals (props { beside: true, workspace }) has no title row (Herdr's pane header
// names it), its controls in one slim row.
//
// Which ones: git's own list (`git worktree list`) for each repo under the
// workspace's root or among its folders, so a worktree shows wherever it was
// made and whoever made it (Herdr's New worktree, the board, an agent, you).
// Each row says where its work stands (merged, a pull request open, commits
// with no pull request, nothing to merge), whether it has uncommitted changes,
// and whether a space or a terminal is in it. Pull requests are read with `gh`
// when it's signed in; without it the rest still shows.
//
// Remove takes one away (`git worktree remove`; the branch stays), after the
// repo's archive script. "Remove finished" does it for every merged, clean,
// unused one, and the rows' checkboxes pick any others to remove together.
// Scripts: a repo's setup and archive lines (treescripts.js).
//
// Behind main: a row whose branch lacks commits its base has says how many ("4 behind main"),
// counted against the base as fetched. Each read fetches each repo's base (Refresh, a tab or pane
// as it opens, the layout's screen while seen at most every 5 minutes per repo; quiet when it
// fails). Update on such a row with no open pull request fetches and merges the base in (never a
// rebase, nothing pushed); a merge that stops is taken back, and a conflict offers Hand to agent
// (handfacts.js), which tells the agent in the worktree or starts the board's agent there.
//
// The same mod is its dialog: props { dialog: "remove", workspace, trees, picked }
// (picked: chosen by hand, so it may close spaces and lose uncommitted changes,
// which the dialog says first).
// Open PR… on a row with commits and no pull request opens Changes' Open a pull request dialog
// (ws-changes with props { dialog: "pr", … }; prcreatefacts.js canOpenPr, copied from there).
// Merge… on a row whose pull request is open, ready and without conflicts opens Changes' Merge pull request
// dialog (ws-changes with props { dialog: "merge", … }; mergefacts.js, copied from ws-switcher). The switcher
// merges it; the row says Merged once GitHub has said so there, dialog open or closed.
// Sizes: each row's folder on disk (`du -sk`), one worktree at a time after the git reads, never on a timer of
// its own: all of them when the screen opens or is shown again, on Refresh and after a removal; any other read
// measures only the worktrees not measured yet. A measure that fails or takes over SIZE_LIMIT leaves the size out.
// Not on Windows. The header adds them up; "Remove N finished…" says what it frees once all of those are measured.
// Shared state: workspaces.worktrees.changed, a time, set after a removal so
// the tab reads again; workspaces.pr.opened ({ at, … }, set by that dialog), the same after a pull
// request was opened; workspaces.pr.merge (read only), the merges under way and how they ended.
// Close (viewclose.js): the tab bar's × on Worktrees shown full size asks this copy (on its 400ms timer) to close: back
// to the terminals, and the filter, the ticks and an open Scripts panel go (closeAsked()); a panel with lines typed and
// not saved stays open, so nothing typed is lost.

import { View, div, svg } from "gpui-kit";
import { closeAskFor, takeClose, leaveView } from "./viewclose.js";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { spaces, panes, terminals, agents, knownAgents, hc, run, theme, settings, shared, setShared, props, openOverlay, closeOverlay, home, readTextFile, writeTextFile, notify, checking, window } from "herdr";
import { exec, onWindows } from "./posix.js";
import * as fs from "fs/promises";
import { parseList, parseRefs, parsePrs, kindOf, labelOf, canMarkReady, readyArgs, markLabel, MARK_TIP, markBarTip, markReserve, keepReadied, markFailed, finished, ago, inside, unsaved, dotTip, removeLabel, removeReserve, readAgo, readAgain, opensLink, repoInfo, repoName, lockedReason,
  baseOf, fetchDue, behindChip, baseShort, updateButton, DIRTY_WHY, firstLine, mergeOutcome, unmergedOf, conflictTip, failLine, conflictStale,
  prConflictChip, prHandButton, prHandState, prHandRefusal, realCwd, prBase as prBaseOf, prBaseRef, prHandBlock, sharedPrHand, sharedLine, mergeButton, MERGE_TEXT,
  duBytes, sizeText, sizeSum, SIZE_TIP, totalText, removeFinishedLabel } from "./facts.js";
import { MERGE_KEY, mergeOverlay, withMerged, closedId } from "./mergefacts.js";
import { loadScripts, saveScripts, allowScripts, runScript, markSetUp } from "./treescripts.js";
import { canOpenPr, baseName as prBase } from "./prcreatefacts.js";
import { handMessage, prHandMessage, porcelainFiles, agentHere, atShell, handPlan, presetsOf, startPlan, defaultAgent, pendingAgent, sendGuard } from "./handfacts.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { treesDraw } from "./treelistfacts.js";

const io = { home, readTextFile, writeTextFile, exec };
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const FILTERS = [["all", "All"], ["finished", "Finished"], ["changes", "Uncommitted"], ["used", "In use"], ["empty", "Nothing to merge"]];
const SLOW = 6; // worktrees whose changes are read at once

const defOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;
const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const message = (e) => String(e?.message ?? e);
// A pull request's page, in the system's browser (only a GitHub link), by the platform's opener: on
// Debian and Ubuntu `open` is openvt, so "is there an open" picked the wrong program there.
const openLink = (url) => {
  const p = window()?.platform;
  if (opensLink(url)) exec(p === "macos" ? "open" : p === "windows" ? "explorer.exe" : "xdg-open", [url]).catch(() => {});
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

async function git(cwd, args, timeout) {
  const r = await exec("git", ["-C", cwd, ...args], timeout ? { timeout } : {}).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

// The repos of a workspace: the main checkout of its root, of each folder in the
// root and of each of its `folders`. A folder that only sits inside some repo
// above the workspace doesn't count.
async function reposOf(def) {
  const kids = def.children.map((c) => `${def.root}/${c}`);
  const places = [...new Set([def.root, ...kids, ...def.folders].filter(Boolean))];
  if (!places.length) return [];
  const r = await exec("sh", ["-c", 'for p; do git -C "$p" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo; done', "sh", ...places])
    .catch(() => ({ stdout: "" }));
  const lines = (r.stdout ?? "").split("\n");
  const roots = [def.root, def.real?.[def.root]].filter(Boolean);
  const mains = [];
  places.forEach((place, i) => {
    const info = repoInfo((lines[i] ?? "").trim());
    if (!info) return; // not in git, or a bare repo outside <project>/.bare
    const mine = roots.some((root) => inside(info.projectDir, root)) || def.folders.includes(place);
    if (mine && !mains.includes(info.main)) mains.push(info.main);
  });
  return mains;
}

// A repo's base branch (origin/HEAD's, else origin/main or origin/master, as Push & PR… takes it,
// else a local main or master), what its rows count "behind" against and what a fetch brings in
// for it (facts.js baseOf).
async function readBase(main) {
  const head = await git(main, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  let baseRef = head.ok ? head.out : null;
  if (!baseRef) for (const b of ["main", "master"]) {
    if ((await git(main, ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${b}`])).ok) return { base: `origin/${b}`, ...baseOf({ base: `origin/${b}`, originHead: true }) };
  }
  if (!baseRef) for (const b of ["main", "master"]) if ((await git(main, ["show-ref", "--verify", "--quiet", `refs/heads/${b}`])).ok) { baseRef = b; break; }
  if (!baseRef || head.ok) return { base: baseRef, ...baseOf({ base: baseRef, originHead: head.ok }) };
  // A local base: the remote branch it follows, if any.
  const remote = (await git(main, ["config", "--get", `branch.${baseRef}.remote`])).out;
  const merge = (await git(main, ["config", "--get", `branch.${baseRef}.merge`])).out;
  const there = remote && remote !== "." && merge
    ? (await git(main, ["show-ref", "--verify", "--quiet", `refs/remotes/${remote}/${merge.replace(/^refs\/heads\//, "")}`])).ok : false;
  return { base: baseRef, ...baseOf({ base: baseRef, remote, merge, upstreamThere: there }) };
}

// Each branch's last commit time, commits ahead of the base and behind it (facts.js parseRefs).
async function readCounts(main, baseRef, behindRef) {
  const ab = baseRef ? `%09%(ahead-behind:${baseRef})${behindRef && behindRef !== baseRef ? `%09%(ahead-behind:${behindRef})` : ""}` : "";
  let refs = await git(main, ["for-each-ref", `--format=%(refname:short)%09%(committerdate:unix)${ab}`, "refs/heads"]);
  // An older git has no ahead-behind: the dates alone (no counts, so no chips and no Update).
  if (!refs.ok) refs = await git(main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"]);
  return parseRefs(refs.out);
}

// The commit the base counted against stands at now (a conflict remembers it: facts.js conflictStale).
async function shaOf(main, ref) {
  if (!ref) return null;
  const r = await git(main, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
  return r.ok ? r.out : null;
}

// When each repo's base was fetched last (its main checkout -> ms), for every copy of the screen:
// a fetch reaches the network, so the layout's screen does it at most once every 5 minutes per repo.
const FETCHED = new Map();

// `git fetch` of a repo's base branch alone, never asking for a password (no terminal to ask in).
// The remote-tracking branch moves with it (git's own update of a configured fetch).
async function fetchBase(main, spec, timeout = 60000) {
  const r = await exec("env", ["GIT_TERMINAL_PROMPT=0", "git", "-C", main, "fetch", "--quiet", "--no-tags", spec.remote, spec.branch], { timeout })
    .catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

// Runs an app command and returns what it made ({ space, tab, terminal }), as the board's Start does.
async function herdrDo(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-app do ${command} failed`);
  return out;
}

// The worktrees an Update is running in, for every copy of the screen: two presses, in one copy or
// two, make one merge.
const UPDATING = new Set();

// Hand to agent on rows with an open pull request, for every copy of the screen: worktree path -> its hand (facts.js
// prHandState). Two presses, in one copy or two, hand it once; the second says it's already handed (F4).
const PR_HANDS = new Map();
// Each worktree's folder on disk, kept between reads (and workspaces): path -> { bytes (null: the measure failed), main, at }.
const SIZES = new Map();
// One queue and one measure for every copy of the screen (the layout's, tabs, panes, other windows), so two `du`
// never run at once: path -> { main, owners } (the copies that asked). SIZED moves on after each size: each copy's
// timer sees it and redraws.
const SIZE_QUEUE = new Map();
// The measure under way: { owner, at } (the copy whose task runs it, when its last `du` started). A closed copy's
// task is cancelled without its finally, so close() frees it, and one silent for longer than a `du` may take is free too.
let SIZING = null;
let SIZED = 0;
const sizingFree = () => { const d = SIZING ? Date.now() - SIZING.at : Infinity; return !(d >= 0 && d < SIZE_LIMIT + 5e3); };
// A copy can use a size now: any but the layout's screen while it's hidden.
const usable = (q) => [...q.owners].some((o) => !(o.follow && !o.showing));
const SIZE_LIMIT = 30e3; // ms one `du` may take; a 14 GB checkout took 3.6 s
const PR_HANDING = new Set(); // the paths whose press is under way
const PR_PRESSED_AGAIN = new Set(); // the paths pressed again while their press was under way

// Update on a row: the base fetched, then merged into the worktree's branch with `git merge --no-edit`,
// never a rebase, and nothing pushed. Refused when the worktree has uncommitted files now (they may have
// come since the row was drawn), a merge is already under way there, or another branch is checked out.
// A merge that stops (files in conflict, a hook) is taken back with `git merge --abort`, so HEAD is where
// it was before the press and no merge is left under way.
// { kind: "merged" | "current" (nothing to merge) | "conflict", files | "failed", line, dirty? }
async function updateTree(tree, repo) {
  const p = tree.path;
  const fail = (line, extra = {}) => ({ kind: "failed", line, ...extra });
  // Nothing uncommitted (untracked included), no merge under way that isn't this one's to take back,
  // and the row's branch checked out. Asked at the press and again right before the merge: a fetch
  // can take a while, and an agent or a person can save a file meanwhile.
  const guard = async () => {
    const st = await git(p, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], 60000);
    if (!st.ok) return fail(firstLine(st.err) || "git status failed");
    const dirty = st.out.split("\n").filter(Boolean).length;
    if (dirty) return fail(DIRTY_WHY, { dirty });
    if ((await git(p, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok) return fail("a merge is already under way in it");
    const on = await git(p, ["symbolic-ref", "--short", "-q", "HEAD"]);
    if (!on.ok || on.out !== tree.branch) return fail(on.ok && on.out ? `it has ${on.out} checked out now, not ${tree.branch}` : "it has no branch checked out now");
    return null;
  };
  const first = await guard();
  if (first) return first;
  const before = await git(p, ["rev-parse", "HEAD"]);
  if (!before.ok) return fail(firstLine(before.err) || "git rev-parse failed");
  if (repo.fetch) {
    const f = await fetchBase(repo.main, repo.fetch, 120000);
    if (!f.ok) return fail(firstLine(f.err, f.out) || "git fetch failed");
    FETCHED.set(repo.main, Date.now());
  }
  // Read again: a repo's first fetch makes the remote branch a local base follows.
  const ref = (await readBase(repo.main)).behindRef;
  if (!ref) return fail("its repo has no base branch");
  const n = await git(p, ["rev-list", "--count", `HEAD..${ref}`]);
  if (!n.ok) return fail(firstLine(n.err) || "git rev-list failed");
  if (Number(n.out) === 0) return { kind: "current" };
  const again = await guard();
  if (again) return again;
  // HEAD moved meanwhile (a commit during the fetch): the merge would be onto something not looked at.
  const still = await git(p, ["rev-parse", "HEAD"]);
  if (still.out !== before.out) return fail(`its branch moved while ${baseShort(repo.base) || "the base"} was fetched: press Update again`);
  const baseSha = await shaOf(repo.main, ref);
  const m = await git(p, ["merge", "--no-edit", ref], 600000);
  if (m.ok) return { kind: "merged" };
  const u = await git(p, ["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"]);
  const out = mergeOutcome({ code: 1, unmerged: unmergedOf(u.out), out: m.out, err: m.err });
  if ((await git(p, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok) {
    const a = await git(p, ["merge", "--abort"]);
    if (!a.ok) return fail(`the merge stopped and couldn't be taken back (${firstLine(a.err) || "git merge --abort failed"}): run git merge --abort in ${tilde(p)}`);
  }
  const after = await git(p, ["rev-parse", "HEAD"]);
  if (after.out !== before.out) return fail(`its branch moved during the merge: check ${tilde(p)}`);
  return out.kind === "conflict" ? { ...out, head: before.out, base: baseSha } : out;
}

// One repo: its base branch and its linked worktrees, most recently committed first.
async function readRepo(main) {
  const list = await git(main, ["worktree", "list", "--porcelain"]);
  const { base: baseRef, behindRef, fetch } = await readBase(main);
  const facts = await readCounts(main, baseRef, behindRef);
  const baseSha = await shaOf(main, behindRef);
  // Where setup has run: the worktrees whose own git folder holds the mark.
  const gitDir = main.endsWith("/.bare") ? main : `${main}/.git`;
  const done = await exec("sh", ["-c", 'for d in "$1"/worktrees/*/; do [ -e "$d/herdr-setup" ] && cat "$d/gitdir"; done; true', "sh", gitDir]).catch(() => ({ stdout: "" }));
  const setUp = new Set((done.stdout ?? "").split("\n").map((l) => l.trim().replace(/\/\.git$/, "")).filter(Boolean));
  const trees = parseList(list.out).filter((x) => !x.main).map((x) => ({
    ...x, repo: main, at: facts.get(x.branch)?.at ?? 0, ahead: facts.get(x.branch)?.ahead ?? null, behind: facts.get(x.branch)?.behind ?? null,
    pr: null, dirty: null, setUp: setUp.has(x.path),
  })).sort((a, b) => b.at - a.at);
  return { main, name: repoName(main), base: baseRef, behindRef, baseSha, fetch, trees, prs: undefined };
}

// The workspace's board cards that have a worktree: path -> card id.
async function cardsOf(ws) {
  const dir = `${home()}/.herdr/workspaces/${ws}/tasks`;
  const map = new Map();
  let names = [];
  try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); } catch { return map; }
  for (const name of names) {
    const text = await readTextFile(`${dir}/${name}`);
    const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text ?? "")?.[1] ?? "";
    const wt = /^worktree:\s*(.+)$/m.exec(head)?.[1].trim().replace(/^["']|["']$/g, "");
    if (!wt) continue;
    const id = /^id:\s*(.+)$/m.exec(head)?.[1].trim() ?? name.replace(/\.md$/, "");
    map.set(wt.startsWith("~/") ? home() + wt.slice(1) : wt, id);
  }
  // Git names a worktree by its real path: a card's, when a symlink leads there.
  const paths = [...map.keys()];
  if (paths.length) {
    const r = await exec("sh", ["-c", 'for p; do (cd "$p" 2>/dev/null && pwd -P) || echo; done', "sh", ...paths]).catch(() => ({ stdout: "" }));
    (r.stdout ?? "").split("\n").forEach((real, i) => { if (real && paths[i] && real !== paths[i]) map.set(real, map.get(paths[i])); });
  }
  return map;
}

// Where a space is now: its first terminal's live folder, else where it was made.
function placeOf(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}

function mark(def, t, size) {
  const defs = shared("workspaces.defs") ?? [];
  const c = def.color ?? PALETTE[Math.max(0, defs.findIndex((d) => d.id === def.id)) % PALETTE.length];
  const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
  return h_flex().size(size).flex_none().rounded(5).bg(fill).items_center().justify_center()
    .text_size(Math.round(size * 0.55)).font_bold().text_color("#ffffff").child([...def.name][0]?.toUpperCase() ?? "?");
}

const STALE = 60e3; // ms after which the screen, shown again, reads the worktrees again (shown all along: facts.js SHOWN_STALE)
const ROW_MIN = 560; // a worktree row's least width in a narrow tab or pane: it scrolls sideways (60 more for the size)
// Full size, a window narrower than this gets the narrow tab's layout (wrapping header, rows that scroll).
const WIDE_MIN = 760;

// A row's size, right-aligned in a 52px column, so the ages after it line up; empty until measured.
const sizeCell = (path, t) => {
  const b = SIZES.get(path)?.bytes;
  return h_flex().id(`wt-size-${path}`).w(52).flex_none().justify_end().text_size(11.5).text_color(t.dim)
    .when(typeof b === "number", (el) => el.tooltip(SIZE_TIP).child(sizeText(b)));
};

export default class Worktrees extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (props()?.dialog) return this.initDialog(cx);
    // The layout's screen follows the shown workspace; a tab keeps the one it was made with.
    this.follow = Boolean(props()?.screen);
    // A pane beside the terminals: Herdr's pane header names it, so no title row of its own.
    this.beside = !this.follow && Boolean(props()?.beside);
    this.workspace = (this.follow ? null : props()?.workspace) ?? shared("workspaces.active") ?? null;
    this.turn = 0;
    this.readAt = Date.now();
    this.showing = !this.follow;
    // Sizes to measure after the next read: true every worktree (the screen opened), "stale" those measured over a
    // minute ago (shown again), false only those never measured.
    this.sizesDue = true;
    this.sizedSeen = SIZED;
    this.reset();
    this.changed = shared("workspaces.worktrees.changed") ?? null;
    this.opened = shared("workspaces.pr.opened")?.at ?? null;
    if (checking()) return;
    // A tab or pane copy fetches each repo's base as it opens; the layout's screen when it's seen.
    this.load(cx, { fetch: !this.follow });
    // The dialog says when it removed something, and the screen's workspace may have
    // changed. Looked at on a timer, not in render: a task started while rendering
    // never gets to run.
    cx.timer.every(this.follow ? 400 : 1000, (cx) => {
      // The screen stays in the layout once shown. Reading every worktree is slow, so
      // it reads nothing while it isn't the one shown, and catches up when it is again.
      const scr = this.follow ? shared("workspaces.screen") ?? null : null;
      const showing = !this.follow || scr?.screen === "worktrees";
      // Before anything that waits for the screen: the agent Hand to agent started is seen as one
      // while another space is in front, too (handfacts.js handPlan).
      this.markHanded();
      const back = showing && !this.showing;
      this.showing = showing;
      if (!showing) return;
      if (this.closeAsked(cx)) return;
      // In place of the terminals, it takes the keyboard from them: keys typed here
      // mustn't land in a terminal nobody sees.
      if (back) this.handle.focus();
      const ws = this.follow ? shared("workspaces.active") ?? null : this.workspace;
      const changed = shared("workspaces.worktrees.changed") ?? null;
      // A pull request opened from here or from Changes: read again, so its row says so.
      const opened = shared("workspaces.pr.opened")?.at ?? null;
      const prDone = opened !== this.opened || this.takeMerged(cx);
      this.opened = opened;
      const sameWs = ws === this.workspace;
      if (ws !== this.workspace) {
        // Another workspace is shown: its worktrees from here. A read under way is dropped (turn).
        this.workspace = ws; this.changed = changed; this.turn++;
        this.reset();
        this.sizesDue = true; // its screen opened: every size measured again
        this.load(cx);
        cx.notify();
      } else if (prDone || changed !== this.changed || readAgain({ back, reading: this.reading, readAt: this.readAt, now: Date.now(), away: STALE, seen: this.seen() })
        // Seen, with a repo's base due a fetch (5 minutes since its last, whoever fetched): read now, so what
        // merged on GitHub shows within 5 minutes. Not within 10 s of the last read, should a read fail early.
        || (!this.reading && this.seen() && Date.now() - this.readAt > 10e3 && this.repos.some((r) => r.trees.length && r.fetch && fetchDue({ seen: true, last: FETCHED.get(r.main), now: Date.now() })))) {
        // After a removal, every size again: what's left may have changed with it (a shared folder).
        if (changed !== this.changed) this.sizesDue = true;
        this.changed = changed; this.load(cx);
      }
      // Shown again on the same workspace: the sizes measured over a minute ago, again (the read's end does it while
      // a read is under way; another workspace's read measures all of its own).
      if (back && sameWs) {
        if (this.sizesDue !== true) this.sizesDue = "stale";
        if (this.loaded && !this.reading && this.queueSizes()) cx.spawn(async (cx) => this.measure(cx));
      }
      // A size measured (by this copy or another): drawn.
      if (SIZED !== this.sizedSeen) { this.sizedSeen = SIZED; cx.notify(); }
      // Sizes this copy asked for and nobody is measuring (the copy that was closed, or hidden): carried on here.
      // Only work already asked for: nothing is queued on a timer.
      else if (SIZE_QUEUE.size && sizingFree() && [...SIZE_QUEUE.values()].some((q) => q.owners.has(this))) cx.spawn(async (cx) => this.measure(cx));
      // "Read 4m ago" moves on by itself, and so does a pull request row's hand ("Starting claude…", then "Handed to claude · t8").
      const said = readAgo(this.readAt, Date.now());
      const hands = (PR_HANDS.size ? JSON.stringify([...PR_HANDS.keys()].map((p) => this.prHand(p).state)) : "") + JSON.stringify(shared("workspaces.prs.hands") ?? null);
      if (said !== this.said || hands !== this.handsSaid) { this.said = said; this.handsSaid = hands; cx.notify(); }
    });
  }

  // Someone can see it: the layout's screen, shown, in a visible window. Only then does a read
  // fetch by itself (a tab or pane copy can't tell whether it's in front).
  seen() {
    return this.follow && this.showing && window()?.visible !== false;
  }

  // The tab bar's × (viewclose.js), full size only: the filter, the ticks and the Scripts panel go (one with lines typed
  // and not saved stays), back to the terminals. True: it closed.
  closeAsked(cx) {
    if (!this.follow) return false;
    const a = closeAskFor("worktrees", this.closeSeen);
    if (!a) return false;
    this.closeSeen = a.id; takeClose(a);
    this.filter = "all"; this.paged = null; this.selected = new Set(); this.anchor = null;
    const e = this.editing;
    if (e && !unsaved({ setup: e.setup.value(), archive: e.archive.value() },
      { setup: this.scripts?.scriptOf(e.name, "setup").line, archive: this.scripts?.scriptOf(e.name, "archive").line })) this.editing = null;
    leaveView("worktrees");
    cx.notify();
    return true;
  }

  // The list's own state, as it opens.
  reset() {
    this.repos = [];
    this.cards = new Map();
    this.scripts = null;
    this.loaded = false;
    this.reading = false;
    this.filter = "all"; this.paged = null;
    this.editing = null; // the repo (its main checkout) whose scripts are open
    this.busy = {}; // worktree path -> "setup" | "update" | "hand"
    // What the last Update (or Hand to agent) left on a row, until the next press or a read clears it:
    // worktree path -> { kind: "conflict", files, at } | { kind: "failed", line, at }.
    this.upd = {};
    this.movedAt = {}; // worktree path -> when its buttons last changed under the pointer (act() waits 500 ms)
    this.marking = new Set(); // worktree paths whose Mark ready (gh pr ready) is running
    this.readied = new Map(); // worktree path -> { number, at }: the pull request Mark ready took out of draft (facts.js keepReadied)
    this.closedSeen = new Set(); // the Merge dialog's finds of a closed pull request already read for (takeMerged)
    this.markedAt = 0; // when a Mark ready last started or ended (the bar's button changes its words or goes, Remove N selected… slides)
    this.selected = new Set(); // the paths ticked for Remove selected
    this.anchor = null; // the row ticked or unticked last, and which of the two: a shift-click runs from it
    this.tipGone = null; // the id of a clicked button whose tooltip is held back (tip())
    this.dropSizes(); // another workspace: the last one's sizes still to measure aren't
  }

  // Reads everything again, in a task of its own. Call it from a click, a timer
  // or init, never from render.
  // `fetch`: fetch every repo's base first (Refresh, a tab or pane copy opening); otherwise the
  // layout's screen fetches a repo while it's seen and its last fetch is 5 minutes old.
  load(cx, { fetch = false, sizes = false } = {}) {
    if (sizes) this.sizesDue = true;
    cx.spawn(async (cx) => this.read(cx, fetch));
  }

  // Git first (fast), then each repo's pull requests and each worktree's changes.
  async read(cx, force = false) {
    const turn = ++this.turn;
    const started = Date.now();
    const def = defOf(this.workspace);
    if (!def) { this.loaded = true; return cx.notify(); }
    this.reading = true;
    cx.notify();
    {
      try {
        const repos = [];
        for (const main of await reposOf(def)) repos.push(await readRepo(main));
        const cards = await cardsOf(def.id);
        const scripts = await loadScripts(io, def.id);
        if (turn !== this.turn) return;
        // What was read last time stays on screen until it's read again.
        const old = new Map(this.repos.flatMap((r) => r.trees.map((x) => [x.path, x])));
        for (const r of repos) {
          r.prs = this.repos.find((o) => o.main === r.main)?.prs;
          for (const x of r.trees) { x.dirty = old.get(x.path)?.dirty ?? null; x.pr = r.prs?.get?.(x.branch) ?? null; }
        }
        Object.assign(this, { repos, cards, scripts, loaded: true });
        this.settle(started);
        const there = new Set(repos.flatMap((r) => r.trees.map((x) => x.path)));
        for (const path of [...this.selected]) if (!there.has(path)) this.selected.delete(path);
        // A size of a worktree that's gone goes with it (one made again at the same path is measured anew).
        const mains = new Set(repos.map((r) => r.main));
        for (const [path, s] of SIZES) if (mains.has(s.main) && !there.has(path)) SIZES.delete(path);
        cx.notify();
        // Each repo's base fetched (when due), then its counts read again: the chips count against
        // the base as fetched. A failed fetch is quiet: the counts stay against the last one.
        // Not while an Update runs in one of its worktrees: two fetches of one ref at once can refuse
        // ("cannot lock ref"), and Update's fetches it anyway.
        const fetches = repos.filter((r) => r.trees.length && r.fetch && !r.trees.some((x) => UPDATING.has(x.path))
          && fetchDue({ force, seen: this.seen(), last: FETCHED.get(r.main), now: Date.now() })).map(async (r) => {
          FETCHED.set(r.main, Date.now());
          if (!(await fetchBase(r.main, r.fetch)).ok || turn !== this.turn) return;
          const b = await readBase(r.main);
          const facts = await readCounts(r.main, b.base, b.behindRef);
          const baseSha = await shaOf(r.main, b.behindRef);
          if (turn !== this.turn) return;
          Object.assign(r, { base: b.base, behindRef: b.behindRef, baseSha, fetch: b.fetch });
          for (const x of r.trees) { const f = facts.get(x.branch); if (f) Object.assign(x, { ahead: f.ahead, behind: f.behind }); }
          this.settle(started);
          cx.notify();
        });
        await Promise.all([...fetches, ...repos.filter((r) => r.trees.length).map(async (r) => {
          const out = await exec("gh", ["pr", "list", "--state", "all", "--limit", "300", "--json", "headRefName,state,number,url,headRefOid,isCrossRepository,title,isDraft,mergeable,baseRefName"], { cwd: r.main, timeout: 30000 })
            .catch(() => ({ code: 1 }));
          if (turn !== this.turn) return;
          r.prs = out.code === 0 ? parsePrs(out.stdout) : null; // null: gh couldn't say
          for (const x of r.trees) x.pr = withMerged(r.prs?.get(x.branch) ?? null, shared(MERGE_KEY));
          // A row Mark ready said "ready" for keeps it until a read begun after the mark (facts.js keepReadied).
          for (const x of r.trees) if (this.readied.has(x.path) && !keepReadied(this.readied.get(x.path), x.pr, started)) this.readied.delete(x.path);
          cx.notify();
        })]);
        const all = repos.flatMap((r) => r.trees);
        let next = 0;
        await Promise.all(Array.from({ length: SLOW }, async () => {
          while (next < all.length && turn === this.turn) {
            const x = all[next++];
            const s = await git(x.path, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], 60000);
            x.dirty = s.ok ? s.out.split("\n").filter(Boolean).length : null;
            cx.notify();
          }
        }));
      } catch (e) {
        notify({ title: "Couldn't read the worktrees", body: message(e), level: "error" });
      }
      if (turn === this.turn) {
        this.reading = false; this.readAt = Date.now(); cx.notify();
        // Sizes last, in this read's own task: a slow `du` never holds up what git and GitHub said.
        if (this.queueSizes()) await this.measure(cx);
      }
    }
  }

  // Sizes, after the git reads: every worktree when they're due (the screen opened or was shown again, Refresh,
  // a removal), else only those not measured yet. The layout's screen measures nothing while it isn't shown.
  // One `du` at a time, in a task of its own, never from render; a failed or slow one leaves that size out.
  // queueSizes() puts what's due in the queue and says whether a measure should start (none is under way);
  // measure(cx) works through the queue.
  queueSizes() {
    if (onWindows() || (this.follow && !this.showing)) return false;
    const due = this.sizesDue, now = Date.now();
    this.sizesDue = false;
    for (const r of this.repos) for (const x of r.trees) {
      const had = SIZES.get(x.path);
      if (!(due === true || !had || (due === "stale" && !(now - had.at >= 0 && now - had.at < STALE)))) continue;
      const q = SIZE_QUEUE.get(x.path) ?? { main: r.main, owners: new Set() };
      q.owners.add(this);
      SIZE_QUEUE.set(x.path, q);
    }
    return sizingFree() && SIZE_QUEUE.size > 0;
  }

  // The queue's next path whose copy can still use it: one the layout's screen asked for waits while that screen
  // is hidden (shown again, it asks anew). Whichever copy's task runs the queue, it measures for all of them.
  async measure(cx) {
    if (!sizingFree()) return;
    const me = { owner: this, at: Date.now() };
    SIZING = me;
    try {
      // Another task took over (this one was silent too long): it carries on, this one stops.
      while (SIZING === me) {
        const next = [...SIZE_QUEUE].find(([, q]) => usable(q));
        if (!next) break;
        const [path, q] = next;
        SIZE_QUEUE.delete(path);
        me.at = Date.now();
        const r = await exec("du", ["-sk", path], { timeout: SIZE_LIMIT }).catch(() => null);
        SIZES.set(path, { bytes: duBytes(r), main: q.main, at: Date.now() });
        SIZED++;
        cx.notify();
      }
    } finally { if (SIZING === me) SIZING = null; }
  }

  // This copy's sizes still to measure, out of the queue (another workspace shown, or the copy closed).
  dropSizes() {
    for (const [path, q] of SIZE_QUEUE) { q.owners.delete(this); if (!q.owners.size) SIZE_QUEUE.delete(path); }
  }

  // Rows whose pull request GitHub just said is merged (a Merge… of ours, its dialog open or not): Merged at once, and
  // true is returned so everything is read again. The same read when the dialog found one closed.
  takeMerged(cx) {
    let any = false;
    for (const r of this.repos) for (const x of r.trees) {
      const closed = closedId(x.pr, shared(MERGE_KEY), Date.now());
      if (closed && !this.closedSeen.has(closed)) { this.closedSeen.add(closed); any = true; }
      const pr = withMerged(x.pr, shared(MERGE_KEY));
      if (pr === x.pr) continue;
      x.pr = pr;
      r.prs?.set?.(x.branch, pr);
      this.movedAt[x.path] = Date.now();
      any = true;
    }
    if (any) cx.notify();
    return any;
  }

  // A read begun after an Update said something clears it: a failure at once, a conflict once the
  // branch is no longer behind (merged by hand or by an agent) or once its branch or the base has
  // moved since (facts.js conflictStale: Update comes back to try again). A worktree that's gone
  // takes both.
  settle(started) {
    const trees = new Map(this.repos.flatMap((r) => r.trees.map((x) => [x.path, [x, r]])));
    for (const [path, u] of Object.entries(this.upd)) {
      if (u.at > started) continue;
      const [x, r] = trees.get(path) ?? [];
      if (!x || u.kind === "failed" || (u.kind === "conflict" && (x.behind === 0 || conflictStale(u, { head: x.head, base: r.baseSha })))) delete this.upd[path];
      else if (u.fail && !(u.failAt > started)) delete u.fail; // a failed hand-over, as a failed Update

    }
    // A pull request row's hand goes once a read finds the row no longer wants one (merged in, no conflict any more,
    // the pull request not open) or its worktree gone; its failure or note line at the next read, as a failed
    // Update's. Only rows of repos this copy read (another copy may show another workspace), their pull requests known.
    for (const [path, h] of PR_HANDS) {
      if (h.at > started || (h.failAt ?? 0) > started || PR_HANDING.has(path)) continue;
      const [x, r] = trees.get(path) ?? [];
      if (!x) { if (this.repos.some((q) => q.main === h.repo && typeof q.prs?.get === "function")) PR_HANDS.delete(path); continue; }
      if (typeof r.prs?.get !== "function") continue;
      if (!prHandButton(x, r.base, true) || h.fail || !h.terminal) PR_HANDS.delete(path);
    }
  }

  // Update on a row (updateTree). One at a time per worktree; the row says "Updating…" meanwhile.
  update(tree, repo, cx) {
    if (this.busy[tree.path] || UPDATING.has(tree.path)) return;
    const busy = this.busy, upd = this.upd, path = tree.path, branch = tree.branch;
    const name = baseShort(repo.base) || "the base";
    busy[path] = "update";
    UPDATING.add(path);
    delete upd[path];
    cx.notify();
    cx.spawn(async (cx) => {
      let res;
      try { res = await updateTree(tree, repo); } catch (e) { res = { kind: "failed", line: message(e) }; }
      UPDATING.delete(path);
      delete busy[path];
      this.movedAt[path] = Date.now();
      // The row as it is now (a read meanwhile made new ones).
      const now = this.repos.flatMap((r) => r.trees).find((x) => x.path === path);
      if (res.kind === "merged" || res.kind === "current") {
        if (now) now.behind = 0;
        if (res.kind === "merged") notify({ title: `Merged ${name} into ${branch}`, level: "success" });
        this.load(cx);
      } else if (res.kind === "conflict") upd[path] = { kind: "conflict", files: res.files, head: res.head ?? null, base: res.base ?? null, at: Date.now() };
      else {
        upd[path] = { kind: "failed", line: res.line, at: Date.now() };
        if (now && res.dirty != null) now.dirty = res.dirty;
      }
      cx.notify();
    });
  }

  // Notes, on each conflict whose Hand to agent started an agent, when that terminal first shows
  // among Herdr's agents: once seen and then gone, it's a shell again and never typed into.
  markHanded() {
    const waiting = Object.values(this.upd ?? {}).filter((u) => u.handed && !u.handed.seen);
    const hands = [...PR_HANDS.values()].filter((h) => h.terminal && !h.fail);
    if (!waiting.length && !hands.length) return;
    const ag = agents();
    const listed = new Set(ag.map((a) => String(a.address)));
    for (const u of waiting) if (listed.has(u.handed.terminal)) u.handed.seen = true;
    // A pull request row's hand: its started agent seen as one, and its agent seen working (then, stopped, the hand is off).
    for (const h of hands) {
      if (h.handed && !h.handed.seen && listed.has(h.handed.terminal)) h.handed.seen = true;
      if (!h.worked && ag.some((a) => String(a.address) === h.terminal && a.status === "working")) h.worked = true;
    }
  }

  // What a pull request row's Hand to agent finds in its worktree now: the agent it would tell (handfacts.js agentHere,
  // never one back at its shell), the board's agent it would start, the bell's hand on the same pull request, and why
  // a press would hand nothing (facts.js prHandBlock: that hand, an agent working or asking there, one starting).
  prLook(tree) {
    const all = terminals(), shells = all.filter(atShell).map((x) => String(x.address));
    const here = this.termsIn(all, tree.path);
    const ag = agents().filter((x) => !shells.includes(String(x.address)));
    const agent = agentHere(here, ag);
    const start = defaultAgent(defOf(this.workspace));
    const bell = sharedPrHand(shared("workspaces.prs.hands"), shared("workspaces.prs"), { ws: this.workspace, number: tree.pr?.number, url: tree.pr?.url });
    const pending = agent ? null : pendingAgent(here, { agents: ag.map((x) => String(x.address)), shells, names: [start] });
    return { all, ag, shells, agent, start, bell, blocked: prHandBlock({ shared: bell, agent, pending }) };
  }

  // The terminals of this computer in a worktree, by their folder as git names it (facts.js realCwd).
  termsIn(all, path) {
    const real = defOf(this.workspace)?.real;
    return all.filter((x) => x.cwd && !String(x.address ?? "").includes("/") && inside(realCwd(x.cwd, real), path));
  }

  // A pull request row's hand as it stands now (facts.js prHandState).
  prHand(path) {
    const h = PR_HANDS.get(path) ?? null;
    if (!h) return { hand: null, state: prHandState(null) };
    const all = terminals();
    const shells = all.filter(atShell).map((x) => String(x.address));
    return { hand: h, state: prHandState(h, { agents: agents().filter((a) => !shells.includes(String(a.address))), live: all.filter((x) => x.state === "live").map((x) => String(x.address)), shells, now: Date.now() }) };
  }

  // Hand to agent on a row with an open pull request that is behind its base or conflicts with it (facts.js
  // prHandButton): one message (handfacts.js prHandMessage: check first, merge the pull request's base in, settle the
  // conflicts, keep the uncommitted files, push to its branch without asking) to the free agent in the worktree, typed
  // with hc send; with none there, the board's agent starts there the way the conflict's Hand to agent starts it.
  // Nothing is typed into a turn, a question or a shell, and nothing starts beside an agent that's starting there or
  // the bell's hand on the same pull request (prLook): the press says why instead (F4, F5). The row then says who
  // took it until its agent has worked and stopped or ended.
  handPr(tree, repo, on, cx) {
    const path = tree.path, branch = tree.branch, pr = tree.pr;
    if (this.busy[path] || !pr) return;
    const { hand, state } = this.prHand(path);
    const no = PR_HANDING.has(path) ? "Already handing it over." : prHandRefusal(hand, state) ?? this.prLook(tree).blocked;
    if (no) {
      // Pressed again while the first press is under way: said once that one lands (it knows who took it).
      if (PR_HANDING.has(path)) PR_PRESSED_AGAIN.add(path);
      else if (hand && state.on) Object.assign(hand, { note: no, noteAt: Date.now() });
      else PR_HANDS.set(path, { note: no, noteAt: Date.now(), at: Date.now(), repo: repo.main });
      return cx.notify();
    }
    // Taken before anything waits: a second press, in this copy or another, is refused above.
    PR_HANDING.add(path);
    const def = defOf(this.workspace);
    const name = prBaseOf(pr, repo.base).name;
    const ref = prBaseRef(pr, repo.base, repo.behindRef, repo.fetch?.remote);
    this.busy[path] = "hand";
    cx.notify();
    cx.spawn(async (cx) => {
      let next = null;
      const now = () => Date.now();
      try {
        // The uncommitted files now, which the message names (F1); null: couldn't be read, so it says there may be some.
        const st = await git(path, ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "status", "--porcelain"], 60000);
        const text = prHandMessage({ ref, base: name, branch, path, number: pr.number, url: pr.url, conflicts: Boolean(pr.conflicts), behind: tree.behind ?? 0, dirty: st.ok ? porcelainFiles(st.out) : null });
        // Looked at again right before sending (F5): typed only into a free agent, never a shell, a turn or a question.
        const look = this.prLook(tree);
        const shells = new Set(look.shells);
        const plan = look.blocked ? null : handPlan({ agent: look.agent, handed: hand?.handed ?? null, agents: look.ag.map((x) => String(x.address)),
          live: look.all.filter((x) => x.state === "live" && !shells.has(String(x.address))).map((x) => String(x.address)), now: now() });
        const sendTo = plan?.send ? look.ag.find((x) => String(x.address) === plan.send) ?? null : null;
        const busyNow = sendTo ? prHandBlock({ agent: sendTo }) : null;
        if (!plan || busyNow) next = { note: look.blocked ?? busyNow, noteAt: now(), at: now() };
        else if (plan.wait) next = { ...hand, note: `Already handed: ${hand?.agent || "an agent"} is starting.`, noteAt: now() };
        else if (plan.send) {
          const who = sendTo?.app || (hand?.agent ?? "its agent");
          // hc's own guard from the core's word for it (handfacts.js sendGuard: --if idle only when that is "idle"; Herdr's
          // "idle" may be the core's "done"), else the look just above.
          const only = sendGuard(look.all.find((x) => String(x.address) === plan.send));
          const r = await hc(["send", ...only, "--", plan.send, text]).catch((e) => ({ code: 1, stderr: message(e) }));
          if (r.code !== 0) next = { fail: `Couldn't hand it over: ${firstLine(r.stderr, r.stdout) || "hc send failed"}`, failAt: now(), at: now() };
          else {
            next = { agent: who, terminal: plan.send, how: "sent", at: now(), worked: false };
            notify({ title: `Asked ${who} to bring ${name} into #${pr.number}`, body: `${branch}${pr.title ? ` · ${pr.title}` : ""}`, level: "info",
              action: { name: "agent.focus", args: { terminal: plan.send } } });
          }
        } else {
          const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def?.id) ?? [], known: await knownAgents().catch(() => []),
            text, launcher: shared("workspaces.launcher") === true, platform: window()?.platform });
          const task = launch.task ? { task: launch.task } : {};
          const space = on?.spaces?.[0] ?? null;
          const tab = `Merge ${name}`;
          // focus false: the list stays in front, its row saying who took it (the toast's click shows the agent).
          const made = space
            ? await herdrDo("tab.new", { space: space.id, name: tab, folder: path, argv: launch.argv, focus: false, ...task })
            : await herdrDo("space.new", { folder: path, tab, argv: launch.argv, focus: false, ...task });
          const t = made?.terminal ? String(made.terminal) : null;
          // No terminal back: nothing to follow, so it failed and the button is back (as the bell's start, F3).
          if (!t) next = { fail: `${launch.name} didn't start: Herdr didn't say which terminal it made.`, failAt: now(), at: now() };
          else {
            next = { agent: launch.name, terminal: t, how: "started", at: now(), worked: false, handed: { terminal: t, at: now(), seen: false } };
            notify({ title: `Started ${launch.name} to bring ${name} into #${pr.number}`, body: `${branch}${pr.title ? ` · ${pr.title}` : ""}`, level: "info",
              action: { name: "agent.focus", args: { terminal: t } } });
          }
        }
      } catch (e) { next = { fail: `Couldn't start an agent: ${firstLine(message(e))}`, failAt: now(), at: now() }; }
      if (next && PR_PRESSED_AGAIN.has(path)) {
        const again = next.terminal ? prHandRefusal(next, { on: true, starting: next.how === "started" }) : null;
        if (again) Object.assign(next, { note: again, noteAt: now() });
      }
      if (next) PR_HANDS.set(path, { ...next, repo: repo.main });
      PR_PRESSED_AGAIN.delete(path);
      PR_HANDING.delete(path);
      delete this.busy[path];
      this.movedAt[path] = now();
      cx.notify();
    });
  }

  // Hand to agent, on a row whose Update conflicted: one message (handfacts.js handMessage) to the agent
  // running in the worktree, typed into its prompt with hc send as the Agents list's Send a message does.
  // With none there, the workspace's default agent starts the way the board's Start starts it, in a new
  // tab of the worktree's space (else a new space there), with the message as its first. The red chip
  // stays until a read finds the branch no longer behind; a hand-over that fails says so under the row.
  hand(tree, repo, on, cx) {
    const u = this.upd[tree.path];
    if (this.busy[tree.path] || u?.kind !== "conflict") return;
    const def = defOf(this.workspace);
    const busy = this.busy, path = tree.path, branch = tree.branch;
    const name = baseShort(repo.base) || "the base";
    busy[path] = "hand";
    delete u.fail;
    cx.notify();
    cx.spawn(async (cx) => {
      const text = handMessage({ ref: repo.behindRef || repo.base, branch, path, files: u.files });
      try {
        const all = terminals(), ag = agents();
        const here = all.filter((x) => x.cwd && !String(x.address ?? "").includes("/") && inside(x.cwd, path));
        const a = agentHere(here, ag);
        // Typed only into a terminal that is an agent now: Herdr's agents, less any whose shell is back
        // in front. The agent an earlier press started is told once it shows as one; while it's still
        // starting nothing is typed, and once it has ended a new one starts (handfacts.js handPlan).
        const ended = new Set(all.filter(atShell).map((x) => String(x.address)));
        const plan = handPlan({ agent: a, handed: u.handed, agents: ag.map((x) => String(x.address)).filter((t) => !ended.has(t)),
          live: all.filter((x) => x.state === "live").map((x) => String(x.address)), now: Date.now() });
        if (plan.wait) Object.assign(u, { fail: "The agent it started isn't ready yet. Go to its tab.", failAt: Date.now() });
        else if (plan.send) {
          const who = a && String(a.address) === plan.send ? a.app || "its agent" : "the agent it started";
          const r = await hc(["send", "--", plan.send, text]).catch((e) => ({ code: 1, stderr: message(e) }));
          if (r.code !== 0) Object.assign(u, { fail: `Couldn't hand it over: ${firstLine(r.stderr, r.stdout) || "hc send failed"}`, failAt: Date.now() });
          else notify({ title: `Asked ${who} to merge ${name} into ${branch}`, body: `${u.files.length} file${u.files.length === 1 ? "" : "s"} to resolve`, level: "info",
            action: { name: "agent.focus", args: { terminal: plan.send } } });
        } else {
          const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def?.id) ?? [], known: await knownAgents().catch(() => []),
            text, launcher: shared("workspaces.launcher") === true, platform: window()?.platform });
          const task = launch.task ? { task: launch.task } : {};
          const space = on?.spaces?.[0] ?? null;
          const tab = `Merge ${name}`;
          const made = space
            ? await herdrDo("tab.new", { space: space.id, name: tab, folder: path, argv: launch.argv, ...task })
            : await herdrDo("space.new", { folder: path, tab, argv: launch.argv, ...task });
          u.handed = made?.terminal ? { terminal: String(made.terminal), at: Date.now(), seen: false } : null;
          notify({ title: `Started ${launch.name} to merge ${name} into ${branch}`, body: `${u.files.length} file${u.files.length === 1 ? "" : "s"} to resolve`, level: "info",
            ...(made?.terminal ? { action: { name: "agent.focus", args: { terminal: String(made.terminal) } } } : {}) });
        }
      } catch (e) { Object.assign(u, { fail: `Couldn't start an agent: ${firstLine(message(e))}`, failAt: Date.now() }); }
      delete busy[path];
      this.movedAt[path] = Date.now();
      cx.notify();
    });
  }

  // What's in each worktree right now: path -> { spaces, terminals, status }.
  live() {
    const sp = spaces().filter((s) => !s.machine), ps = panes();
    const places = sp.map((s) => [s, placeOf(s, ps)]);
    const terms = terminals().filter((x) => x.cwd && !String(x.address ?? "").includes("/"));
    const rank = { blocked: 3, done: 2, working: 1 };
    const map = new Map();
    for (const x of this.repos.flatMap((r) => r.trees)) {
      const here = terms.filter((y) => inside(y.cwd, x.path));
      const status = here.map((y) => y.status).filter(Boolean).sort((a, b) => (rank[b] ?? 0) - (rank[a] ?? 0))[0] ?? null;
      map.set(x.path, { spaces: places.filter(([, at]) => inside(at, x.path)).map(([s]) => s), terminals: here.length, status });
    }
    return map;
  }

  // The folder a worktree sits in, from the workspace's root when it's inside it.
  where(path) {
    const dir = path.slice(0, path.lastIndexOf("/"));
    const def = defOf(this.workspace);
    for (const root of [def?.root, def?.real?.[def?.root]]) if (root && inside(dir, root)) return dir === root ? "." : dir.slice(root.length + 1);
    return tilde(dir);
  }

  // What each filter keeps, given what's in each worktree now.
  tests(live) {
    const used = (x) => { const on = live.get(x.path); return Boolean(on && (on.spaces.length || on.terminals)); };
    return {
      all: () => true,
      finished: (x) => finished(x, used(x)),
      changes: (x) => x.dirty > 0,
      used,
      empty: (x) => kindOf(x) === "empty" && x.dirty === 0 && !used(x),
    };
  }

  // A click ticks or unticks one row. A shift-click gives every row from the one
  // clicked last to this one that row's state.
  pick(path, shift, cx) {
    // The rows as shown, top to bottom, under the filter that's on.
    const order = this.repos.flatMap((r) => r.trees).filter(this.tests(this.live())[this.filter]).map((x) => x.path);
    const from = this.anchor ? order.indexOf(this.anchor.path) : -1, to = order.indexOf(path);
    if (shift && from >= 0 && to >= 0) {
      for (const p of order.slice(Math.min(from, to), Math.max(from, to) + 1)) {
        if (this.anchor.on) this.selected.add(p); else this.selected.delete(p);
      }
    } else {
      const on = !this.selected.has(path);
      if (on) this.selected.add(path); else this.selected.delete(path);
      this.anchor = { path, on };
    }
    cx.notify();
  }

  open(tree, on) {
    if (on.spaces[0]) run("space.select", { id: on.spaces[0].id });
    else run("space.new", { folder: tree.path });
  }

  // Open PR…: Changes' Open a pull request dialog for this worktree's branch (prdialog.js there).
  openPr(tree, repo) {
    openOverlay({
      mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true,
      props: { dialog: "pr", root: tree.path, on: null, branch: tree.branch, base: prBase(repo.base), baseRef: repo.base, ahead: tree.ahead,
        dirty: tree.dirty ?? 0, workspace: this.workspace, repo: repo.name },
    });
  }

  // Merge…: Changes' Merge pull request dialog for this row's pull request (mergedialog.js there).
  openMerge(tree) {
    openOverlay(mergeOverlay({ ...tree.pr, branch: tree.branch, base: tree.pr.base ?? "" }, tree.path));
  }

  // Mark ready: `gh pr ready <number>` in each one's repo, one after another, then one read. Only on a
  // click (it changes the pull request on GitHub). Each row says "Marking…" meanwhile, then "#n ready" until
  // the read says it's open; a failure is a toast with gh's words.
  markReady(trees, cx) {
    const todo = trees.filter((x) => canMarkReady(x, this.readiedNo(x)) && !this.marking.has(x.path))
      .map((x) => ({ path: x.path, number: x.pr.number, main: this.repos.find((r) => r.trees.some((y) => y.path === x.path))?.main }))
      .filter((x) => x.main);
    if (!todo.length) return;
    // A button's words change now (and the row's buttons may move): presses wait 500 ms, as when it ends.
    for (const x of todo) { this.marking.add(x.path); this.movedAt[x.path] = Date.now(); }
    this.markedAt = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      const fails = [];
      for (const x of todo) {
        const out = await exec("gh", readyArgs(x.number), { cwd: x.main, timeout: 30000 })
          .catch((e) => ({ code: 1, stderr: /ENOENT|not found/i.test(message(e)) ? "gh (GitHub's command line) isn't installed" : message(e) }));
        this.marking.delete(x.path);
        this.movedAt[x.path] = Date.now();
        if (out.code === 0) this.readied.set(x.path, { number: x.number, at: Date.now() });
        else fails.push({ number: x.number, err: out.stderr || out.stdout });
        cx.notify();
      }
      this.markedAt = Date.now();
      if (fails.length) notify({ ...markFailed(fails), level: "error" });
      this.load(cx);
    });
  }

  // The number of the pull request Mark ready just took out of draft on this row (labelOf, canMarkReady), or null.
  readiedNo(x) { return this.readied.get(x.path)?.number ?? null; }

  // `picked`: the ticked rows, whatever state they're in (else: the finished ones).
  remove(trees, live, picked = false) {
    const def = defOf(this.workspace);
    openOverlay({
      mod: "ws-worktrees", kind: "dialog", width: 480, height: trees.length === 1 ? 310 : picked ? 400 : 340, modal: true,
      props: {
        dialog: "remove", workspace: this.workspace, name: def?.name ?? "", picked,
        trees: trees.map((x) => ({
          path: x.path, branch: x.branch, repo: x.repo, label: labelOf(x, this.readiedNo(x)), dirty: x.dirty ?? 0, merged: ["merged", "empty"].includes(kindOf(x)),
          spaces: (live.get(x.path)?.spaces ?? []).map((s) => s.id), terminals: live.get(x.path)?.terminals ?? 0,
        })),
      },
    });
  }

  setUp(tree, repo, cx) {
    const line = this.scripts?.scriptOf(repo.name, "setup");
    if (!line?.line || !line.allowed || this.busy[tree.path]) return;
    this.busy[tree.path] = "setup";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await runScript(io, line.line, { path: tree.path, main: repo.main, branch: tree.branch, ws: this.workspace });
      if (r.ok) { await markSetUp(io, tree.path); tree.setUp = true; }
      notify({ title: r.ok ? `Set up ${tree.branch ?? base(tree.path)}` : `Setup failed in ${tree.branch ?? base(tree.path)}`, body: r.tail, level: r.ok ? "success" : "error" });
      delete this.busy[tree.path];
      cx.notify();
    });
  }

  // Opens a repo's scripts (again: closes them), read from the file as it is now. With
  // lines typed and not saved, the first close (or another repo's Scripts) asks on the
  // panel's own line; a click from 500 ms after that drops them.
  edit(repo, cx) {
    const e = this.editing;
    if (e && unsaved({ setup: e.setup.value(), archive: e.archive.value() },
      { setup: this.scripts?.scriptOf(e.name, "setup").line, archive: this.scripts?.scriptOf(e.name, "archive").line })) {
      const d = Date.now() - (e.askedAt ?? 0);
      if (!e.askedAt || d < 0) { e.askedAt = Date.now(); e.error = null; return cx.notify(); }
      if (d < 500) return;
    }
    if (this.editing?.main === repo.main) { this.editing = null; return cx.notify(); }
    cx.spawn(async (cx) => {
      this.scripts = await loadScripts(io, this.workspace);
      const state = (kind, placeholder) => {
        const s = InputState.new({ value: this.scripts.scriptOf(repo.name, kind).line, placeholder });
        s.on("change", (_e, cx) => { if (this.editing) { this.editing.saved = false; this.editing.error = null; this.editing.askedAt = 0; } cx.notify(); });
        s.on("submit", (_e, cx) => this.save(repo, cx));
        return s;
      };
      this.editing = {
        main: repo.main, name: repo.name, saved: false, error: null, askedAt: 0,
        setup: state("setup", 'e.g. pnpm install && cp "$HERDR_REPO/.env" .'),
        archive: state("archive", "e.g. docker compose down"),
      };
      this.editing.setup.focus();
      cx.notify();
    });
  }

  save(repo, cx) {
    const e = this.editing;
    if (!e || e.main !== repo.main) return;
    e.askedAt = 0; // a Save answers the ask, and a failed one shows its error
    cx.spawn(async (cx) => {
      try {
        await saveScripts(io, this.workspace, repo.name, { setup: e.setup.value(), archive: e.archive.value() });
        this.scripts = await loadScripts(io, this.workspace);
        e.saved = true;
      } catch (err) { e.error = message(err); }
      cx.notify();
    });
  }

  allow(repo, cx) {
    cx.spawn(async (cx) => {
      try { await allowScripts(io, this.workspace, repo.name); this.scripts = await loadScripts(io, this.workspace); }
      catch (e) { notify({ title: "Couldn't allow the scripts", body: message(e), level: "error" }); }
      cx.notify();
    });
  }

  // Closed: its sizes still to measure leave the queue.
  // The measure it ran stops with it (its task is cancelled): free, so another copy's carries on.
  async close(_cx) { this.dropSizes?.(); if (SIZING?.owner === this) SIZING = null; }

  render(cx) {
    const t = theme();
    if (props()?.dialog) return this.dialog(t);
    const def = defOf(this.workspace);
    const shell = v_flex().id("worktrees").size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      // Sizes come in window px; WIDE_MIN is in the mod's units.
      .on_size_change((size, cx) => { const w = size.width / (Number(settings().zoom) > 0 ? Number(settings().zoom) : 1); if (w !== this.width) { this.width = w; cx.notify(); } })
      .when(this.follow, (el) => el.track_focus(this.handle));
    // A tab or pane may be narrow; the full-size screen is when its window is.
    const tight = !this.follow || (this.width > 0 && this.width < WIDE_MIN);
    // Between two workspaces (the timer is a moment behind): nothing of the last one.
    if (this.follow && (shared("workspaces.active") ?? null) !== this.workspace) return shell;
    if (!def) {
      return shell.items_center().justify_center().text_color(t.dim)
        .child(this.workspace ? "This workspace is gone." : this.follow ? "Choose a workspace in the switcher to see its worktrees." : "Open the worktrees from Views, in the tab bar.");
    }
    const live = this.live();
    const all = this.repos.flatMap((r) => r.trees);
    const tests = this.tests(live);
    const done = all.filter(tests.finished);
    const show = tests[this.filter] ?? tests.all;
    const shown = all.filter(show);
    const picked = all.filter((x) => this.selected.has(x.path));
    // The ticked open drafts; Mark N ready counts those not being marked, and is off only while all of them are.
    const drafts = picked.filter((x) => canMarkReady(x, this.readiedNo(x)));
    const toMark = drafts.filter((x) => !this.marking.has(x.path));
    const allPicked = shown.length > 0 && shown.every((x) => this.selected.has(x.path));
    // Sizes: the header's total of every worktree, and what Remove N finished frees.
    this.win = onWindows(); // no sizes there
    const total = totalText(sizeSum(all.map((x) => x.path), SIZES));
    const frees = sizeSum(done.map((x) => x.path), SIZES);
    // "Remove N finished…" grows when its size lands, and Refresh slides beside it: a press on either within
    // 500 ms of its words changing doesn't count.
    const cleanLabel = removeFinishedLabel(done.length, frees);
    if (cleanLabel !== this.cleanLabel) { this.cleanLabel = cleanLabel; this.cleanAt = Date.now(); }
    const slid = () => { const d = Date.now() - (this.cleanAt ?? 0); return d >= 0 && d < 500; };

    const button = (id, text, action, { solid = false, tip = null, danger = false, off = false, widths = [] } = {}) => h_flex().id(id).h(26).px(10).flex_none().items_center().justify_center().rounded(7)
      .text_size(12).when(!off, (el) => el.cursor_pointer()).when(off, (el) => el.opacity(0.45))
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium().when(!off, (x) => x.hover((s) => s.opacity(0.88))))
      .when(!solid, (el) => el.border_1().border_color(t.input).text_color(danger ? t.blocked : t.muted).when(!off, (x) => x.hover((s) => s.bg(t.hover).text_color(danger ? t.blocked : t.foreground))))
      .when(Boolean(tip), (el) => this.tip(el, id, tip))
      .on_click((_e, cx) => { if (off) return; this.tipGone = id; action(cx); cx.notify(); })
      .child(!widths.length ? div().child(text) : v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    const chip = ([key, text]) => {
      const n = all.filter(tests[key]).length, on = this.filter === key;
      return h_flex().id(`f-${key}`).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1().cursor_pointer().text_size(12)
        .border_color(on ? t.accent : t.input).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected))
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { if (this.filter !== key) this.paged = null; this.filter = key; cx.notify(); })
        .child(text).child(div().text_color(t.dim).child(String(n)));
    };

    // A tab or a pane beside the terminals can be narrow: the header and the filters wrap rather
    // than lose their buttons, and the rows keep their width and scroll sideways.
    const narrow = (least) => (el) => el.h_auto().min_h(least).py(9).flex_wrap();
    // A pane beside the terminals: one slim row (the pane's header names it), wrapping rather than
    // losing a button.
    const header = h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(tight, narrow(48))
      .when(this.beside, (el) => el.min_h(36).px(10).py(4).gap(8))
      .when(!this.beside, (el) => el.child(mark(def, t, 20)).child(div().font_semibold().child(`${def.name} worktrees`)))
      .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.loaded ? `${all.length} in ${plural(this.repos.length, "repo")}` : "Reading…"))
      .when(Boolean(this.loaded && total), (el) => el.child(div().id("wt-total").flex_none().text_size(12).text_color(t.dim).tooltip(total.tip).child(`· ${total.text}`)))
      .when(this.reading && this.loaded, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.dim).spin(900)))
      .child(div().flex_1())
      .when(this.loaded && !this.reading, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(readAgo(this.readAt, Date.now()))))
      .child(button("wt-refresh", "Refresh", (cx) => { if (!slid()) this.load(cx, { fetch: true, sizes: true }); }, { tip: "Fetch each repo's base, read git and GitHub again, and measure each folder on disk" }))
      .when(picked.length > 0, (el) => el
        .child(button("wt-unpick", "Clear", (cx) => { this.selected.clear(); cx.notify(); }, { tip: "Untick every row" }))
        // A press within 500 ms of a mark starting or ending doesn't count (its words changed, or it went).
        .when(drafts.length > 0, (el) => el.child(button("wt-mark", markLabel(toMark.length || drafts.length, !toMark.length),
          (cx) => { const d = Date.now() - this.markedAt; if (!(d >= 0 && d < 500)) this.markReady(toMark, cx); },
          { tip: markBarTip(toMark.length || drafts.length), off: !toMark.length, widths: markReserve(drafts.length) })))
        // Mark N ready just went and this slid into its place: a press within 500 ms doesn't count.
        .child(button("wt-picked", `Remove ${picked.length} selected…`, () => { const d = Date.now() - this.markedAt; if (!(d >= 0 && d < 500)) this.remove(picked, live, true); },
          { solid: true, tip: "The ticked rows, after a confirmation that says what would be lost" })))
      .when(!picked.length && done.length > 0, (el) => el.child(button("wt-clean", cleanLabel, () => { if (!slid()) this.remove(done, live); },
        { solid: true, tip: `Merged, nothing uncommitted, and nothing open or running in them${frees.known === frees.total ? `. Up to ${sizeText(frees.bytes)} on disk: files cloned from the main checkout free less` : ""}` })));

    const filters = h_flex().h(44).flex_none().px(16).gap(6).items_center().when(tight, narrow(44)).when(this.beside, (el) => el.px(10).py(6)).children(FILTERS.map(chip))
      .child(div().flex_1())
      .when(shown.length > 0, (el) => el.child(div().id("wt-pick-all").h(26).px(8).flex().flex_none().items_center().rounded(7).text_size(12)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(allPicked ? "Untick the rows shown" : "Tick every row shown, to remove them together")
        .on_click((_e, cx) => { for (const x of shown) { if (allPicked) this.selected.delete(x.path); else this.selected.add(x.path); } cx.notify(); })
        .child(allPicked ? "Deselect these" : this.filter === "all" ? `Select all ${shown.length}` : `Select these ${shown.length}`)));

    // Every repo shows under All, so one without worktrees can still get scripts.
    const kids = [];
    if (this.scripts?.error) kids.push(div().px(6).py(6).text_size(12).text_color(t.blocked).child(this.scripts.error));
    // At most TREES_CEILING worktree rows across the repos (treelistfacts.js): "N more · Show 20 more" under a cut repo,
    // "Show 20 earlier" above a slid one.
    const page = (p, cx) => { this.paged = p; cx.notify(); };
    for (const d of treesDraw(this.repos.map((r) => ({ main: r.main, repo: r, rows: r.trees.filter(show) })), { paged: this.paged ?? null })) {
      const r = d.repo, rows = d.items;
      const editing = this.editing?.main === r.main;
      if (this.filter !== "all" && !rows.length && !editing) continue;
      kids.push(this.repoHead(r, rows.length, t, button));
      if (editing) kids.push(this.scriptsPanel(r, t, button));
      const earlier = earlierLine(d.w), more = moreLine(d.w);
      if (earlier) kids.push(h_flex().flex_none().px(6).py(4).items_center().text_size(12)
        .child(div().id(`wt-earlier-${r.main}`).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressEarlier(d.w), cx)).child(earlier)));
      for (const x of d.rows) kids.push(this.row(x, r, live.get(x.path), t));
      if (more) kids.push(h_flex().flex_none().px(6).py(4).gap(4).items_center().text_size(12).text_color(t.dim).child(`${more.count} ·`)
        .child(div().id(`wt-more-${r.main}`).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressMore(d.w), cx)).child(more.action)));
      if (!r.trees.length) kids.push(div().h(30).px(6).flex().flex_none().items_center().text_size(12).text_color(t.dim).child("No worktrees."));
    }
    if (this.loaded && !this.repos.length) kids.push(div().p(16).text_color(t.dim).child(`No git repository in ${tilde(def.root)} or its folders.`));
    else if (this.loaded && this.filter !== "all" && !shown.length) kids.push(div().p(16).text_color(t.dim).child("None like that."));
    const body = v_flex().id("wt-list").flex_1().min_h(0).when(!tight, (el) => el.overflow_y_scrollbar()).when(tight, (el) => el.overflow_scrollbar()).px(10).pb(16).children(kids);
    const noGh = this.repos.some((r) => r.trees.length && r.prs === null);
    return shell.child(header).child(filters).child(body)
      .when(noGh, (el) => el.child(div().h(28).flex_none().px(16).flex().items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim)
        .when(tight, (el) => el.h_auto().min_h(28).py(6))
        .child(div().flex_1().min_w(0).child("Pull requests couldn't be read for some repos (gh missing, signed out, or no GitHub remote), so nothing there counts as finished."))));
  }

  repoHead(r, count, t, button) {
    const setup = this.scripts?.scriptOf(r.name, "setup"), archive = this.scripts?.scriptOf(r.name, "archive");
    const waiting = (setup && !setup.allowed) || (archive && !archive.allowed);
    const has = Boolean(setup?.line || archive?.line);
    return h_flex().h(40).mt(6).px(6).gap(8).items_center().flex_none()
      .child(svg("mods/workspace-chrome/git-branch.svg").size(14).flex_none().text_color(t.muted))
      .child(div().font_semibold().child(r.name))
      .child(div().text_size(12).text_color(t.dim).child(`${count === r.trees.length ? r.trees.length : `${count} of ${r.trees.length}`}${r.base ? ` · against ${r.base}` : ""}`))
      .child(div().flex_1())
      .when(waiting, (el) => el.child(div().text_size(12).text_color(t.blocked).child("A script is waiting to be allowed")))
      .child(button(`sc-${r.main}`, this.editing?.main === r.main ? "Close scripts" : has ? "Scripts" : "Add scripts", (cx) => this.edit(r, cx),
        // None while its panel is open, under it: typing ends hover, so tip() alone would let it back.
        { tip: this.editing?.main === r.main ? null : "What runs in a new worktree, and before one is removed" }));
  }

  scriptsPanel(r, t, button) {
    const e = this.editing;
    const field = (label, state, hint) => v_flex().gap(4)
      .child(div().text_size(12).text_color(t.muted).child(label))
      .child(Input.new(state).h(30).px(10).items_center().rounded(6).border(1).border_color(t.input).bg(t.background).text_color(t.foreground))
      .child(div().text_size(11.5).text_color(t.dim).child(hint));
    const waiting = ["setup", "archive"].some((k) => !this.scripts?.scriptOf(r.name, k).allowed);
    return v_flex().mx(6).mb(8).p(12).gap(10).rounded(8).border_1().border_color(t.border).bg(t.surface)
      .child(field("After a worktree is made", e.setup, "One line of sh, run in the new worktree when the board makes one, or from a row's Set up. $HERDR_REPO is the main checkout."))
      .child(field("Before a worktree is removed", e.archive, "Run in the worktree first. If it fails, the worktree stays."))
      .when(waiting, (el) => el.child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(12).text_color(t.blocked).child("These lines were changed outside this screen and won't run until you allow them. Read them first."))
        .child(button(`allow-${r.main}`, "Allow as written", (cx) => this.allow(r, cx)))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(12).text_color(e.askedAt ? t.working : e.error ? t.blocked : t.dim)
          .child(e.askedAt ? "Not saved. Click again to close and drop what you typed, or Save." : e.error ?? (e.saved ? "Saved." : "")))
        .child(button(`save-${r.main}`, "Save", (cx) => this.save(r, cx), { solid: true })));
  }

  row(x, r, on, t) {
    const kind = kindOf(x);
    // An open draft is `dim`, as the board's "Draft" chip (prfacts.js chip()); marked ready, `working` as open.
    const color = kind === "open" && x.pr?.draft && !this.readiedNo(x) ? t.dim
      : { merged: t.done, open: t.working, closed: t.muted, empty: t.dim, work: t.foreground, detached: t.muted }[kind];
    const inUse = Boolean(on && (on.spaces.length || on.terminals));
    const card = this.cards.get(x.path);
    const setup = this.scripts?.scriptOf(r.name, "setup");
    const busy = this.busy[x.path];
    const known = r.prs !== undefined;
    const behind = behindChip(x, r.base, known);
    const upd = this.upd[x.path] ?? null;
    const conflict = upd?.kind === "conflict" ? upd : null;
    const failed = upd?.kind === "failed" ? upd : null;
    const updBtn = updateButton(x, r.base, known);
    // An open pull request behind its base or conflicting: Hand to agent in Update's place, gone while its hand stands.
    const prChip = conflict ? null : prConflictChip(x, r.base);
    const prWants = !conflict && Boolean(prHandButton(x, r.base, known));
    const prh = prWants || PR_HANDS.has(x.path) ? this.prHand(x.path) : null;
    // The bell's hand on the same pull request hides it too, and says who took it; an agent working, asking or starting
    // in the worktree greys it, its tooltip saying why (facts.js prHandBlock).
    const look = prWants && !prh.state.on ? this.prLook(x) : null;
    const mergeBtn = mergeButton(x, this.readiedNo(x), shared(MERGE_KEY), Date.now());
    const prBtn = look && !look.bell ? prHandButton(x, r.base, known, { agent: look.agent ? { app: look.agent.app, address: String(look.agent.address) } : null, start: look.start, blocked: look.blocked }) : null;
    const tag = (text, c, tip) => div().flex_none().h(20).px(6).flex().items_center().rounded(5).bg(t.raised).text_size(11.5).text_color(c)
      .when(Boolean(tip), (el) => el.tooltip(tip)).child(text);
    // A tag that opens what it names: the pull request on GitHub, the card on the board.
    const link = (id, text, c, tip, open) => div().id(id).flex_none().h(20).px(6).flex().items_center().rounded(5).bg(t.raised).text_size(11.5).text_color(c)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); open(); }).child(text);
    // The card opens through the switcher, which isn't there while the sidebar is hidden.
    const switcherHere = Date.now() - (shared("workspaces.switcher.alive")?.at ?? 0) < 15000;
    // A press within 500 ms of the row's buttons changing (an Update just ended, and Hand to agent, Update
    // or the button beside it slid under the pointer) doesn't count. `off`: greyed, its tooltip says why.
    // `widths`: every word it can come to show, laid out unseen inside it, so it never changes width.
    const act = (id, text, action, tip, danger, off = false, widths = []) => h_flex().id(id).h(24).px(8).flex_none().items_center().justify_center().rounded(6).border_1().border_color(t.input)
      .text_size(11.5).text_color(danger ? t.blocked : t.muted)
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(danger ? t.blocked : t.foreground)))
      .when(off, (el) => el.opacity(0.45))
      .when(true, (el) => this.tip(el, id, tip)).on_click((_e, cx) => {
        const d = Date.now() - (this.movedAt[x.path] ?? 0);
        if (off || (d >= 0 && d < 500)) return;
        this.tipGone = id; action(cx); cx.notify();
      }).child(!widths.length ? div().child(text) : v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    const ticked = this.selected.has(x.path);
    const line = h_flex().id(`wt-${x.path}`).h(38).px(6).gap(8).items_center().flex_none().rounded(7).hover((s) => s.bg(t.hover))
      .when(!this.follow || (this.width > 0 && this.width < WIDE_MIN), (el) => el.min_w(ROW_MIN + (this.win ? 0 : 60)))
      .when(ticked, (el) => el.bg(t.selected))
      .child(h_flex().id(`pick-${x.path}`).w(26).h(38).flex_none().items_center().justify_center().cursor_pointer()
        .tooltip("Tick it to remove several together. Shift-click ticks every row from the last one you ticked.")
        .on_click((e, cx) => this.pick(x.path, Boolean(e?.modifiers?.shift), cx))
        .child(h_flex().size(15).rounded(4).border_1().items_center().justify_center()
          .border_color(ticked ? t.accent : t.input).when(ticked, (el) => el.bg(t.accent).text_color(t.accent_foreground)
            .child(svg("mods/workspace-chrome/check.svg").size(11)))))
      .child(div().id(`wt-dot-${x.path}`).size(7).flex_none().rounded_full().bg(on?.status ? (t[on.status] ?? t.unknown) : inUse ? t.idle : "#00000000")
        .when(Boolean(dotTip(on?.status, inUse)), (el) => el.tooltip(dotTip(on?.status, inUse))))
      .child(div().id(`wt-name-${x.path}`).flex_none().max_w(420).truncate().tooltip(x.branch ?? base(x.path)).child(x.branch ?? base(x.path)))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).tooltip(tilde(x.path)).child(this.where(x.path)))
      .when(Boolean(card), (el) => el.child(switcherHere
        ? link(`wt-card-${x.path}`, card, t.muted, `${card} runs here · click opens its card`, () => run(`ws-switcher.show/board/${this.workspace}/${card}`))
        : tag(card, t.muted, `${card} runs here. Show the sidebar to open its card.`)))
      .when(inUse, (el) => el.child(tag(on.spaces.length ? "in a space" : plural(on.terminals, "terminal"), t.accent,
        on.spaces.length ? `Shown as the space “${on.spaces[0].name}”` : "A terminal is in it, outside any space")))
      .when(x.dirty > 0, (el) => el.child(tag(`${x.dirty} uncommitted`, t.blocked, "Files changed or added and not committed")))
      // How many commits of its base it lacks (once GitHub has said whether it's merged), or that
      // the last Update's merge conflicted and was taken back.
      .when(Boolean(conflict), (el) => el.child(tag(`Conflicts with ${baseShort(r.base) || "the base"}`, t.blocked, conflict ? conflictTip(r.base, conflict.files) : null)))
      .when(Boolean(prChip), (el) => el.child(tag(prChip.text, t.blocked, prChip.tip)))
      .when(!conflict && !prChip && Boolean(behind), (el) => el.child(tag(behind.text, t.muted, behind.tip)))
      // Until GitHub has answered the first time (r.prs undefined), "…": not "no PR", which may be untrue.
      .child(r.prs === undefined ? tag("…", t.dim, "Asking GitHub about its pull request")
        : opensLink(x.pr?.url) ? link(`wt-pr-${x.path}`, labelOf(x, this.readiedNo(x)), color, `#${x.pr.number}${x.pr.title ? ` ${x.pr.title}` : ""} · click opens it`, () => openLink(x.pr.url))
        : tag(labelOf(x, this.readiedNo(x)), color, r.prs === null ? "Pull requests couldn't be read for this repo" : null))
      // Its folder on disk, once measured (none on Windows, nor where the measure failed).
      .when(!this.win, (el) => el.child(sizeCell(x.path, t)))
      .child(div().w(34).flex_none().text_size(11.5).text_color(t.dim).child(ago(x.at)))
      .when(Boolean(setup?.line && setup.allowed && !x.setUp), (el) => el.child(busy === "setup"
        ? div().w(52).flex_none().text_size(11.5).text_color(t.dim).child("Setting up…")
        : act(`su-${x.path}`, "Set up", (cx) => this.setUp(x, r, cx), `Run: ${setup.line}`)))
      // Update (or, while it runs, "Updating…"), on a row behind its base with no open pull request.
      .when(busy === "update", (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child("Updating…")))
      // A conflict taken back: Hand to agent in Update's place.
      .when(busy === "hand", (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child("Handing over…")))
      .when(!busy && Boolean(conflict), (el) => el.child(act(`ha-${x.path}`, "Hand to agent", (cx) => this.hand(x, r, on, cx),
        `Ask an agent in this worktree to merge ${baseShort(r.base) || "the base"} and resolve the conflicts`)))
      .when(!busy && Boolean(prBtn), (el) => el.child(act(`hp-${x.path}`, "Hand to agent", (cx) => this.handPr(x, r, on, cx), prBtn.tip, false, prBtn.off)))
      .when(!busy && !conflict && Boolean(updBtn), (el) => el.child(act(`up-${x.path}`, "Update", (cx) => this.update(x, r, cx), updBtn.tip, false, updBtn.off)))
      // Commits with no pull request, once GitHub has answered for the repo (r.prs a Map).
      .when(kind === "work" && canOpenPr({ branch: x.branch, base: r.base, ahead: x.ahead, pr: x.pr, head: x.head, known: typeof r.prs?.get === "function" }),
        (el) => el.child(act(`pr-${x.path}`, "Open PR…", () => this.openPr(x, r), `Push ${x.branch} and open a pull request into ${prBase(r.base) || "its base"}`)))
      // An open draft: Mark ready ("Marking…" and off while gh runs; gone once marked).
      .when(canMarkReady(x, this.readiedNo(x)), (el) => el.child(act(`mr-${x.path}`, markLabel(1, this.marking.has(x.path)),
        (cx) => this.markReady([x], cx), MARK_TIP, false, this.marking.has(x.path), markReserve(1))))
      // An open one that's ready and doesn't conflict: Merge… ("Merging…" and off while the switcher merges it).
      .when(Boolean(mergeBtn), (el) => el.child(act(`mg-${x.path}`, MERGE_TEXT[Number(mergeBtn.busy)], () => this.openMerge(x),
        mergeBtn.busy ? `GitHub is merging #${x.pr.number}` : `Merge #${x.pr.number} on GitHub: shows its checks first`, false, mergeBtn.busy, MERGE_TEXT)))
      .child(act(`op-${x.path}`, on?.spaces.length ? "Go to" : "Open", () => this.open(x, on ?? { spaces: [] }), on?.spaces.length ? "Show its space" : "Open it as a space"))
      .child(act(`rm-${x.path}`, "Remove…", () => this.remove([x], new Map([[x.path, on]])), "Delete the folder; the branch stays", true));
    // A failed Update (or Hand to agent): its first line under the row, in red, until the next press or read. A pull
    // request row's hand: who took it ("Handed to claude · t8"), in dim, or what went wrong, in red.
    const failSaid = failed ? failLine(failed.line) : conflict?.fail ?? null;
    const under = failSaid ? { text: failSaid, tone: "blocked" } : prh?.state.line ?? sharedLine(look?.bell ?? null);
    if (!under) return line;
    return v_flex().flex_none().child(line)
      .child(div().flex_none().pl(55).pr(6).pb(6).min_w(0).truncate().text_size(11.5).text_color(under.tone === "blocked" ? t.blocked : t.dim).tooltip(under.text).child(under.text));
  }

  // A button's tooltip goes once it's clicked (it would stay up over the dialog it opened),
  // and is back once the pointer has left it or is on another button (the clicked one may be
  // gone). While the dialog is up, its backdrop keeps the screen from being hovered at all.
  tip(el, id, text) {
    return el.on_hover((on, cx) => {
      if (on ? this.tipGone && this.tipGone !== id : this.tipGone === id) { this.tipGone = null; cx.notify(); }
    }).when(this.tipGone !== id, (x) => x.tooltip(text));
  }

  // --- the remove dialog ---

  initDialog(cx) {
    const p = props();
    this.trees = p.trees ?? [];
    this.working = false;
    this.error = "";
    this.force = false;
    this.armed = false; // Remove pressed once where uncommitted changes would be lost
    this.armedAt = 0;
    this.ready = false;
    this.archive = {}; // repo name -> { line, allowed }
    this.progress = null; // while removing: { at, name, step: "script" | "remove", failed }
    this.stop = false; // Esc while removing: finish this one, leave the rest
    this.handle.focus();
    if (checking()) return;
    cx.spawn(async (cx) => {
      const scripts = await loadScripts(io, p.workspace);
      for (const x of this.trees) this.archive[repoName(x.repo)] ??= scripts.scriptOf(repoName(x.repo), "archive");
      // One worktree, or ones picked by hand: look again, they may have changed
      // since the list was read, and what's uncommitted there is about to go.
      if (this.trees.length === 1 || p.picked) {
        let next = 0;
        await Promise.all(Array.from({ length: SLOW }, async () => {
          while (next < this.trees.length) {
            const x = this.trees[next++];
            const s = await git(x.path, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], 60000);
            if (s.ok) x.dirty = s.out.split("\n").filter(Boolean).length;
          }
        }));
      }
      this.ready = true;
      cx.notify();
    });
  }

  // Esc: closes the dialog, or, while it's removing, stops after the one in hand.
  // Closing mid-way would end the task with the list never told what went, so the
  // dialog is modal (a click beside it doesn't close it) and its × does nothing then.
  cancel(cx) {
    if (!this.working) return closeOverlay(props().overlay);
    this.stop = true;
    cx.notify();
  }

  // Picked by hand (one, or ticked) and holding uncommitted changes: what Remove would lose.
  // The finished ones never do (they're never forced).
  loses() {
    return this.trees.length === 1 || props().picked ? this.trees.filter((x) => x.dirty > 0) : [];
  }

  blocked() {
    return Object.entries(this.archive).filter(([, a]) => a.line && !a.allowed).map(([repo]) => repo);
  }

  go(cx) {
    if (this.working || !this.ready || this.blocked().length) return;
    // Uncommitted changes would be lost: the first press (Remove or Enter) asks, naming the
    // loss on the button; the second removes. Its second half of a double-click isn't a yes.
    if (this.loses().length && !this.armed) { this.armed = true; this.armedAt = Date.now(); cx.notify(); return; }
    // The second half of a double-click (or the press right after "Remove anyway" appeared) isn't a yes.
    if ((this.armed || this.force) && Date.now() - this.armedAt < 500) return;
    this.working = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      const p = props();
      const one = this.trees.length === 1;
      const byHand = one || Boolean(p.picked);
      const failed = [];
      let lockedFailed = false;
      let removed = 0;
      let at = 0;
      // Whatever happens in the loop, the dialog stops saying it's working (it's modal, and its
      // × and Esc wait while it is), so it can always be closed afterwards.
      try {
        for (const x of this.trees) {
          if (this.stop) break;
          const name = x.branch ?? base(x.path);
          const a = this.archive[repoName(x.repo)];
          // Said before each one, and each step of it: deleting a big checkout takes a while.
          const say = (step) => { this.progress = { at, name, step, failed: failed.length }; cx.notify(); };
          at++;
          // Refuse a locked worktree before running scripts or closing any spaces (Herdr 0.1.17).
          const listed = await git(x.repo, ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"]);
          const lock = listed.ok ? lockedReason(listed.out, x.path) : null;
          if (lock !== null) {
            failed.push(`${name}: ${lock ? `this worktree is locked: ${lock}` : "this worktree is locked."}`);
            lockedFailed = true;
            continue;
          }
          say(a?.line && !this.force ? "script" : "remove");
          if (a?.line && !this.force) {
            const r = await runScript(io, a.line, { path: x.path, main: x.repo, branch: x.branch, ws: p.workspace });
            if (!r.ok) { failed.push(`${name}: its before-removal script failed. ${r.tail}`); continue; }
            say("remove");
          }
          // Spaces first, and wait for their programs to exit so running dev servers can't
          // leave a half-deleted checkout behind or keep files locked (Herdr 0.1.18).
          const closeIds = byHand ? x.spaces : [];
          if (closeIds.length) {
            const allSpaces = spaces();
            const tabs = new Set(closeIds.flatMap((id) => (allSpaces.find((s) => s.id === id)?.tabs ?? []).map((t) => t.id)));
            const closing = new Set(panes().filter((pn) => pn.terminal && tabs.has(pn.tab)).map((pn) => pn.terminal));
            for (const id of closeIds) run("space.close", { id, confirmed: true });
            const deadline = Date.now() + 10_000;
            while (closing.size && terminals().some((t) => t.state === "live" && closing.has(t.address))) {
              if (Date.now() >= deadline) break;
              await cx.sleep(50);
            }
            if (closing.size && terminals().some((t) => t.state === "live" && closing.has(t.address))) {
              failed.push(`${name}: the space's terminals haven't stopped yet.`);
              continue;
            }
          }
          // The finished ones are never forced: only what git itself calls clean goes.
          // One picked by hand is, when the dialog said its changes would be lost.
          const force = (byHand && x.dirty > 0) || (one && this.force);
          const r = await git(x.repo, ["worktree", "remove", ...(force ? ["--force"] : []), x.path], 600000);
          if (r.ok) removed++;
          else failed.push(`${name}: ${r.err.split("\n").pop() || "git worktree remove failed"}`);
        }
      } catch (e) {
        const x = this.trees[Math.max(0, at - 1)];
        failed.push(`${x ? x.branch ?? base(x.path) : "?"}: ${message(e)}`);
      } finally {
        this.working = false;
        this.progress = null;
      }
      const left = this.trees.length - removed - failed.length; // Esc stopped it before these
      if (removed) setShared("workspaces.worktrees.changed", Date.now());
      if (one && failed.length) {
        this.error = failed[0];
        this.force = !lockedFailed;
        this.armedAt = Date.now(); // "Remove anyway" takes the button's place: stamped as it appears
        return cx.notify();
      }
      if (!one) {
        notify({
          title: `Removed ${plural(removed, "worktree")}${failed.length ? `, ${failed.length} couldn't be` : ""}${left ? `, stopped with ${left} to go` : ""}`,
          body: failed.slice(0, 3).join("\n"), level: failed.length || left ? "warning" : "success",
        });
      }
      closeOverlay(p.overlay);
    });
  }

  dialog(t) {
    const p = props();
    const one = this.trees.length === 1 ? this.trees[0] : null;
    const blocked = this.blocked();
    const scripts = Object.entries(this.archive).filter(([, a]) => a.line && a.allowed);
    const names = this.trees.slice(0, 4).map((x) => x.branch ?? base(x.path)).join(", ") + (this.trees.length > 4 ? ` and ${this.trees.length - 4} more` : "");
    const warn = (text) => div().text_color(t.blocked).child(text);
    // Picked by hand, several: what each kind of loss covers, by name.
    const many = !one && p.picked ? this.trees : null;
    const some = (list) => list.slice(0, 3).map((x) => x.branch ?? base(x.path)).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
    const dirty = (many ?? []).filter((x) => x.dirty > 0), open = (many ?? []).filter((x) => x.spaces.length);
    const loose = (many ?? []).filter((x) => !x.spaces.length && x.terminals), unmerged = (many ?? []).filter((x) => !x.merged);
    const g = this.progress, total = this.trees.length;
    // Cancel and Remove at the bottom right. Cancel closes, or while several are being removed,
    // stops after the one in hand; Remove names the loss once asked.
    const loses = this.loses(), lost = loses.reduce((n, x) => n + x.dirty, 0);
    const canGo = !this.working && this.ready && !blocked.length;
    const canStop = this.working && !this.stop && total > 1 && g && g.at < total;
    const removeText = removeLabel({ working: this.working, force: this.force, armed: this.armed, one: Boolean(one), lost });
    // Every label Remove can come to show here, laid out unseen inside it: it keeps the widest
    // one's width, so Cancel never moves and the red never reaches where Cancel was.
    const reserve = removeReserve({ one: Boolean(one), lost });
    const cancelText = this.working ? (this.stop ? "Stopping after this one…" : canStop ? "Stop after this one" : "Cancel") : "Cancel";
    const button = (id, text, danger, on, tip, action, widths = []) => h_flex().id(id).h(32).px(danger ? 13 : 14).flex_none().items_center().justify_center().rounded(8).border_1()
      .border_color(danger ? t.blocked : t.input).bg(danger ? t.blocked : t.raised).text_color(danger ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.45)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (on) action(cx); })
      .child(v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here, so
    // while it removes they stop after the one in hand (cancel) instead of closing half way.
    const onClose = (_e, cx) => { cx.stop_propagation(); this.cancel(cx); };
    return v_flex().id("wt-remove").track_focus(this.handle)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_key_down((e, cx) => {
        // (Esc never arrives here: Herdr sends it as overlay.close, claimed above.)
        // A held key repeats: only a fresh press counts, or holding Enter would answer the question.
        if (e.key === "enter" && !e.is_held) this.go(cx);
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13).text_color(t.muted)
      .child(div().font_semibold().text_color(t.foreground).child(one ? `Remove the worktree ${one.branch ?? base(one.path)}?`
        : many ? `Remove ${this.trees.length} worktrees of ${p.name}?` : `Remove ${this.trees.length} finished worktrees of ${p.name}?`))
      .child(div().child(one
        ? `Deletes ${tilde(one.path)}. The branch stays, so nothing committed is lost.`
        : many ? `${names}. Their folders are deleted; the branches stay, so nothing committed is lost.`
          : `${names}. Each is merged with nothing uncommitted. Their folders are deleted; the branches stay.`))
      .when(Boolean(many && this.ready && dirty.length), (el) => el.child(warn(this.armed && !this.working // asked, not yet answered
        ? `${dirty.length === 1 ? "1 worktree has" : `${dirty.length} worktrees have`} uncommitted changes that can't be brought back: ${some(dirty)}. Remove them anyway?`
        : `${dirty.length === 1 ? "1 has" : `${dirty.length} have`} uncommitted changes that will be lost: ${some(dirty)}.`)))
      .when(Boolean(many && open.length), (el) => el.child(warn(`${open.length === 1 ? "1 is open as a space, which" : `${open.length} are open as spaces, which`} will be closed, and what runs there ends: ${some(open)}.`)))
      .when(Boolean(many && loose.length), (el) => el.child(warn(`${loose.length === 1 ? "1 has" : `${loose.length} have`} a terminal in it outside any space: ${some(loose)}.`)))
      .when(Boolean(many && unmerged.length), (el) => el.child(div().child(`${unmerged.length === 1 ? "1 has commits that aren't merged: they stay on its branch" : `${unmerged.length} have commits that aren't merged: they stay on their branches`}.`)))
      .when(Boolean(one && one.label), (el) => el.child(div().child(`It stands at: ${one.label}.`)))
      .when(Boolean(one && one.dirty > 0), (el) => el.child(warn(this.armed && !this.working
        ? `Its ${plural(one.dirty, "uncommitted change")} can't be brought back. Remove it anyway?`
        : one.dirty === 1 ? "It has 1 uncommitted change: it will be lost." : `It has ${one.dirty} uncommitted changes: they will be lost.`)))
      .when(Boolean(one && one.spaces.length), (el) => el.child(warn("Its space will be closed, and what runs in it ends.")))
      .when(Boolean(one && !one.spaces.length && one.terminals), (el) => el.child(warn(`${plural(one.terminals, "terminal")} outside a space ${one.terminals === 1 ? "is" : "are"} in it and will lose the folder.`)))
      .children(scripts.map(([repo, a]) => div().child(`Runs first${one ? "" : ` in ${repo}`}: ${a.line}`)))
      .when(blocked.length > 0, (el) => el.child(warn(`The before-removal script of ${blocked.join(", ")} was changed outside the Worktrees screen. Allow it under Scripts first.`)))
      .when(Boolean(this.error), (el) => el.child(warn(this.error)))
      .when(Boolean(this.error && this.force), (el) => el.child(div().child(`Remove anyway ${scripts.length ? "skips the script and " : ""}forces it (git worktree remove --force).`)))
      .child(div().flex_1())
      .when(Boolean(this.working && g), (el) => el.child(v_flex().gap(6)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(g.name)
            .child(`${g.step === "script" ? "Running its script" : "Deleting"}${total > 1 ? ` ${g.at} of ${total}` : ""}: ${g.name}`))
          .when(g.failed > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.blocked).child(`${g.failed} couldn't be removed`))))
        .when(total > 1, (el) => el.child(div().h(4).w_full().rounded(2).bg(t.raised)
          .child(div().h(4).rounded(2).bg(t.accent).w(Math.round(448 * (g.at - 1) / total)))))))
      .child(h_flex().justify_end().gap(8)
        .child(button("wt-remove-cancel", cancelText, false, !this.working || canStop, null, (cx) => this.cancel(cx)))
        .child(button("wt-remove-go", removeText, true, canGo,
          !this.ready ? "Looking at it again first" : blocked.length ? "Allow its before-removal script under Scripts first" : null, (cx) => this.go(cx), reserve)));
  }
}
