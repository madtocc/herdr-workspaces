// Merge… on a card's pull requests: the rules the card, its list row and the task dialog share. Its one import
// (mergefacts.js, a byte copy of ws-switcher's) has none, so `node` can test it. The dialog is ws-changes' Merge pull
// request dialog, the same a Worktrees row opens, and the switcher merges (mergerun.js): the board only offers the
// button and reads how a merge stands in shared "workspaces.pr.merge" (`merges` here).
//   pr: an entry of "workspaces.prs" (prfacts.js chip()'s): { url, number, state, draft, conflicts, title, branch, base, folder }

import { canOfferMerge, prRef, mergeOf, isMerging, withMerged, tooSoon } from "./mergefacts.js";

// The entry as a card shows it: Merged as soon as GitHub said so to the switcher or to a Merge dialog, before the pull
// request watch reads it again (which then also moves the card). Its tooltip keeps the rest.
export function shownPr(pr, merges) {
  if (!pr?.url || pr.unread || pr.state === "merged" || pr.state === "closed") return pr;
  return withMerged({ state: "OPEN", url: pr.url }, merges).state === "MERGED"
    ? { ...pr, state: "merged", label: "Merged", tone: "done", draft: false, conflicts: false } : pr;
}

// The button's words, and every word it can come to show (laid out unseen, so it never changes width).
export const mergeText = (busy, many, number) => (busy ? "Merging…" : many ? `Merge #${number}…` : "Merge…");

// A card's Merge… buttons, one per pull request that's open, not a draft (or was just marked ready: `readied(pr)`) and
// not said by GitHub to conflict, and one for each being merged now, from here or another screen (`busy`: off).
// prs: the card's entries (shownPr). With several on the card, each is named by its number.
export function mergeButtons(prs, merges, now, readied = () => false) {
  const many = prs.length > 1, seen = new Set(), out = [];
  for (const pr of prs) {
    const ref = prRef(pr?.url);
    // Two units of a spec card can name one pull request: one button.
    if (!ref || pr.unread || seen.has(ref.key) || pr.state === "merged" || pr.state === "closed") continue;
    const busy = isMerging(mergeOf(merges, ref.key, now));
    if (!busy && !canOfferMerge({ ...pr, draft: pr.draft && !readied(pr) })) continue;
    seen.add(ref.key);
    const name = many ? `${ref.repo}#${ref.number}` : `#${ref.number}`; // two repos' pull requests can have one number
    out.push({ key: ref.key, pr, busy, text: mergeText(busy, many, ref.number), widths: [mergeText(false, many, ref.number), mergeText(true, many, ref.number)],
      tip: busy ? `GitHub is merging ${name}` : `Merge ${name} on GitHub: shows its checks first` });
  }
  return out;
}

// Whether a press counts: not within 500 ms of a merge being asked for or ending (a button changed its words, went, or
// slid into its place), nor of `at` (Mark ready's last stamp: Merge… comes where it was). A "merging" entry's time is
// renewed while GitHub is asked and changes nothing on screen, so it doesn't count.
export const mergePressOk = (merges, now, at = 0) =>
  ![at, ...Object.values(merges && typeof merges === "object" ? merges : {}).filter((m) => m && m.state !== "merging").map((m) => Number(m.at) || 0)].some((x) => tooSoon(x, now));

// Whether a wide list row (one line of fixed columns) is too narrow to hold its chip and `count` Merge… buttons beside
// the title: they take a second line then, so the columns and the buttons at its right are never pushed out. width: the
// board's (0: not known yet); hub: it has a GitHub chip too. The one line needs about 765px with one button and no title.
export const mergeBelow = (width, count, hub = false) => count > 0 && width > 0 && width < 860 + (hub ? 120 : 0) + 96 * (count - 1);

// A checkout of the pull request's repo on this computer, for the dialog's lines about the branch's worktree: the one
// the pull request watch found for the card (its worktree, its folder, or its slice row's repo; checked against the
// repo's remote), else the workspace folder with the repo's name (the dialog checks
// its remote before it says anything from it: mergefacts.js isCheckoutOf); null: none.
export function mergeRoot(pr, folders = []) {
  if (pr?.folder) return pr.folder;
  const name = prRef(pr?.url)?.repo.split("/")[1]?.toLowerCase();
  return (name && folders.find((f) => String(f ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop().toLowerCase() === name)) || null;
}
