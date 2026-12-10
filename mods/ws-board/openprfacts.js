// openprfacts.js: Open PR… on a board card, as rules `node` can test (main.js reads git and draws the button).
// Pure: it imports only its pure siblings (ghfacts.js cardPrs, slicetable.js prUnits).
//
// A card on a branch with no pull request yet, in its Review phase (or Doing once its agent ended: cardmenufacts.js
// offersOpenPr), gets a quiet Open PR… once git says the branch has commits its base lacks. It opens ws-changes' shared
// pull request dialog, as a Worktrees row's Open PR… does. A spec card (its rows) gets one per pull request unit
// (slicetable.js prUnits: one per repo and branch) that has none yet, "Open PR… <repo>" when its rows name several repos.
// Uncommitted changes in the branch's checkout grey it, with the reason in its tooltip; so does a branch checked out in
// no worktree (the dialog reads the checkout's HEAD, so it needs the branch's own).
//
// main.js reads per unit, without taking git's locks: the checkout that has the branch (`git worktree list --porcelain` of
// the repo, checkoutOf), the base (origin/HEAD's branch, else origin/main or master, else a local main or master:
// pickBase, the rule ws-worktrees' readBase has), `git rev-list --count <base>..<branch>` and `git status --porcelain`
// there (porcelainCount).

import { cardPrs } from "./ghfacts.js";
import { prUnits } from "./slicetable.js";

// How long a pull request the dialog just opened ("workspaces.pr.opened") hides its button: the switcher finds it by its
// branch within 5 minutes (prs.js SLOW) and the card then has it in "workspaces.prs".
export const OPENED_KEEP = 600e3;
// How often the board reads the git facts again on its own (new commits change no card file), and the least time
// between two reads (agents rewrite their cards often).
export const READ_EVERY = 60e3;
export const READ_GAP = 5e3;

const low = (v) => String(v ?? "").trim().toLowerCase();
// A branch name git and gh take as a name (never an option, no spaces or ref syntax): ws-changes prcreatefacts.js
// okBranch's rule, the dialog's, and no "@{" (a reflog entry to rev-list).
export const okBranch = (b) => typeof b === "string" && /^[^\s~^:?*[\\\x00-\x1f\x7f-][^\s~^:?*[\\\x00-\x1f\x7f]*$/.test(b) && !b.includes("..")
  && !b.endsWith("/") && !b.endsWith(".lock") && !b.endsWith(".") && !b.includes("@{");
// The base's own short name, as the dialog's base box takes it: "origin/main" -> "main" (prcreatefacts baseName's rule).
export const baseName = (ref) => String(ref ?? "").replace(/^refs\/remotes\//, "").replace(/^origin\//, "").trim();

// Whether "workspaces.prs" knows a pull request under this key (an entry the switcher couldn't read has no link).
const known = (prs, file, key) => cardPrs(prs, file).some((e) => e.key === key && e.url);

// The pull request units of a card that could get Open PR…: [{ key, repo, branch, multi, main }], keyed as
// "workspaces.prs" keys them. A plain card: its own, while it has a branch:, no pr: and no pull request known. A card
// with Slices rows: each unit (prUnits, as prs.js reads it, home being its folder: else the workspace root) with a
// branch, no pull request in its rows or pr: and none known. The last column's cards get none (main.js leaves them out).
export function openPrUnits(task, prs, home = "") {
  if (!task?.file) return [];
  const rows = Array.isArray(task.rows) && task.rows.length ? task.rows : null;
  if (!rows) {
    const branch = String(task.branch ?? "").trim();
    if (!okBranch(branch) || String(task.pr ?? "").trim() || cardPrs(prs, task.file).some((e) => e.url)) return [];
    return [{ key: task.file, repo: null, branch, multi: false, main: true }];
  }
  return prUnits({ file: task.file, pr: task.pr, branch: task.branch, folder: home, rows })
    .filter((u) => okBranch(u.branch) && !String(u.pr ?? "").trim() && !known(prs, task.file, u.key))
    .map((u) => ({ key: u.key, repo: u.repo, branch: u.branch, multi: Boolean(u.multi), main: Boolean(u.main) }));
}

// Where a unit's facts are kept: the card, the unit and its branch (a branch changed on the card is a new read).
export const factsKey = (file, unit) => `${file}|${unit?.key ?? ""}|${unit?.branch ?? ""}`;

// The checkout that has the branch, from `git worktree list --porcelain`: its path, or null.
export function checkoutOf(porcelain, branch) {
  if (!branch) return null;
  for (const block of String(porcelain ?? "").split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (path && lines.includes(`branch refs/heads/${branch}`)) return path;
  }
  return null;
}

// The base to count against, ws-worktrees' readBase rule: origin/HEAD's branch (`git symbolic-ref --short
// refs/remotes/origin/HEAD`: "origin/main"), else origin/main, origin/master, else a local main or master. refs: the
// refnames `git for-each-ref` printed of those four. → "origin/main" | "main" | null.
export function pickBase(originHead, refs) {
  const head = String(originHead ?? "").trim();
  if (head) return head;
  const has = new Set(String(refs ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  for (const b of ["main", "master"]) if (has.has(`refs/remotes/origin/${b}`)) return `origin/${b}`;
  for (const b of ["main", "master"]) if (has.has(`refs/heads/${b}`)) return b;
  return null;
}
export const BASE_REFS = ["refs/remotes/origin/main", "refs/remotes/origin/master", "refs/heads/main", "refs/heads/master"];

// `git status --porcelain`'s count: one line a changed or untracked path.
export const porcelainCount = (text) => String(text ?? "").split(/\r?\n/).filter((l) => l.trim()).length;

// The button for a unit with its facts ({ root, branch, baseRef, ahead, dirty }; root null: the branch is checked out in
// no worktree), or null (no commits its base lacks). where: the checkout as the tooltip says it (~/…). row: a list row,
// whose slot is narrow: "Open PR…" alone, the repo said first in the tooltip. → { label, tip, greyed }.
export function openPrButton(unit, facts, where = "", row = false) {
  if (!unit || !facts || !(Number(facts.ahead) > 0)) return null;
  const named = unit.multi && unit.repo;
  const label = named && !row ? `Open PR… ${unit.repo}` : "Open PR…";
  const say = (tip) => (named && row ? `${unit.repo}: ${tip}` : tip);
  if (!facts.root) return { label, greyed: true, tip: say(`${unit.branch} isn't checked out anywhere. Check it out in a worktree first.`) };
  const dirty = Number(facts.dirty) || 0;
  if (dirty > 0) return { label, greyed: true, tip: say(`${dirty} uncommitted change${dirty === 1 ? "" : "s"} in ${where || facts.root}. Commit them first.`) };
  const into = baseName(facts.baseRef) || "its base";
  return { label, greyed: false, tip: say(`Push ${unit.branch} and open a pull request into ${into}`) };
}

// The pull requests the dialog opened lately: "<root>|<branch>" -> when, with the latest "workspaces.pr.opened" added
// and the old ones taken out. A new Map only when it changed (null otherwise).
export function withOpened(seen, opened, now) {
  const out = new Map();
  let changed = false;
  for (const [k, at] of seen ?? []) {
    const d = now - at;
    if (d >= 0 && d < OPENED_KEEP) out.set(k, at); else changed = true;
  }
  if (opened?.at && opened.branch && opened.root && !opened.on) {
    const k = `${opened.root}|${opened.branch}`;
    if (out.get(k) !== opened.at && now - opened.at < OPENED_KEEP) { out.set(k, opened.at); changed = true; }
  }
  return changed ? out : null;
}
export const openedHas = (seen, root, branch) => Boolean(seen?.has(`${root}|${branch}`));

// What a card's facts depend on in its file: a read of the cards re-reads git only for the cards whose these changed.
export const prSig = (t) => JSON.stringify([t?.branch ?? "", t?.worktree ?? "", t?.pr ?? "", t?.status ?? "", t?.rows ? JSON.stringify(t.rows.map((r) => [r.repo, r.branch, r.pr, r.status])) : ""]);
// The files of the cards new or changed (prSig) between two reads of the cards.
export function changedCards(prev, next) {
  const was = new Map((prev ?? []).map((t) => [t.file, prSig(t)]));
  return (next ?? []).filter((t) => was.get(t.file) !== prSig(t)).map((t) => t.file);
}

// What the board reads on its beat: "all" (the screen shown again after being hidden, a pull request opened since,
// READ_EVERY since the last read, a clock set back), "some" (only the cards changed since: `want`), or null. Never while
// a read runs or the screen is hidden, and not within READ_GAP of the last read.
export function readPlan({ reading = false, hidden = false, at = 0, now, opened = null, openedSeen = null, want = false, back = false }) {
  if (reading || hidden) return null;
  const d = now - (at || 0);
  if (d >= 0 && d < READ_GAP) return null;
  if (back || (opened ?? null) !== (openedSeen ?? null) || d < 0 || d >= READ_EVERY) return "all";
  return want ? "some" : null;
}

// Which repo folder a unit is read in: a named repo is the workspace folder of that name (its folders, else its root's
// subfolders, as prs.js repoOf finds it), else the card's folder when its name is that; no repo: the card's folder.
// folders: the workspace's folders as paths; own: the card's folder as a path.
export function unitFolder(unit, folders, own) {
  if (!unit?.repo) return own || null;
  const name = (p) => low(String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop());
  return (folders ?? []).find((f) => name(f) === low(unit.repo)) ?? (own && name(own) === low(unit.repo) ? own : null);
}
