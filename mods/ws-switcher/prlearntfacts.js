// prlearntfacts.js: what a card says once its pull request is known: the window's watch of pull requests (prs.js) and a phone that opened
// one (phone/propen.js) write it alike. No Herdr imports, so `node --test` can read it.

import { split, field, withFields } from "./cardfields.js";
import { prUnits, samePr, sliceRows, withPrCells } from "./slicetable.js";
import { withPr } from "./prcreatefacts.js";

const low = (s) => String(s ?? "").trim().toLowerCase();

// A spec card's text with the link in the blank PR cells of that pull request's rows (slicetable.js withPrCells), and in pr: (with branch: when it has none)
// for the card's main one while its rows name one repo. t: { repo, branch, home, main, multi }, a unit of prUnits(). f: { url, state }.
// A merged one's link goes into its rows when the merge closes them (prs.js note()).
export function withLearnt(text, t, f) {
  const next = f.state === "merged" ? text : withPrCells(text, { repo: t.repo, branch: t.branch, pr: f.url, home: t.home }, f.url).text;
  if (!t.main || t.multi) return next;
  const { head } = split(next), set = { ...(!field(head, "pr") && { pr: f.url }), ...(!field(head, "branch") && t.branch && { branch: t.branch }) };
  return Object.keys(set).length ? withFields(next, set) : next;
}

// A card's text once a pull request of this branch was opened from a checkout, or null when it isn't its card. It is with this branch in the checkout as its
// worktree (withPr), with a row of its spec on this branch in this repo, or when it's the one it was opened from (`from`) and names the branch. One that names
// another pull request is left alone, and one that names this one has nothing to get: the same text.
//   url, branch, trees, real, home: withPr's. repo: the project's folder name. root: the workspace's, where a card without a folder is.
export function withOpened(text, { url, branch, trees, real, home, repo, root = "", from = false }) {
  const { head } = split(text), rows = sliceRows(text), own = field(head, "branch"), pr = field(head, "pr");
  if (pr && samePr(pr, url)) return text;
  const its = withPr(text, { branch, url, trees, home, real });
  if (rows?.length) {
    const at = field(head, "folder") || root || "", t = prUnits({ file: "card", pr, branch: own, folder: at, rows }).find((u) => u.slices.length && low(u.branch) === low(branch) && (u.repo ? low(u.repo) === low(repo) : its || low(at.split("/").at(-1)) === low(repo)));
    if (t) return withLearnt(text, { ...t, home: at }, { url, state: "open" });
  }
  return its ?? (from && !pr && own === branch ? withFields(text, { pr: url }) : null);
}
