// Mark ready on a card's draft pull request (`gh pr ready <url>`): the rules the card, its list row and the
// task dialog share. No imports. The marks live in shared "workspaces.board.mark", so every board copy (the
// board, its list, the task dialog) redraws when one changes:
//   { [url]: { state: "ask", at, owner, number } | { state: "marking", at } | { state: "ready", at, seen } | { state: "failed", at } }
// "ask": the task dialog's Mark ready asks the board copy that opened it (`owner`) to run gh, because a dialog's
// tasks end when it closes (as Start with… asks through workspaces.board.start); the card's own button runs it.
// `seen`: the card's `workspaces.prs` entry when gh said yes (sigOf). The "ready" note goes once that entry
// changes (the switcher's next read of it) or after READY_KEEP; a "marking" left behind by a reload after MARK_KEEP;
// an "ask" nobody took after ASK_KEEP (the button comes back). "failed" only stamps the 500 ms wait (pressOk).

export const MARK_KEY = "workspaces.board.mark";
export const READY_KEEP = 180e3;
export const MARK_KEEP = 60e3; // gh is given 30 s
export const ASK_KEEP = 5e3; // the board copy's beat is 400 ms
export const MARK_TIP = "Mark the pull request ready for review on GitHub, so the merge train (pr-merge) takes it";

// An open draft, whatever its label says (prfacts.js chip()'s `draft`; an older switcher's chip has only the label).
export const isDraftPr = (pr) => Boolean(pr) && !pr.unread && (pr.draft ?? pr.label === "Draft") === true;

// What of an entry the "ready" note compares (not `waking`, which changes with the agent, not the pull request).
export const sigOf = (pr) => JSON.stringify(pr ? [pr.label, pr.tone, pr.draft ?? null, pr.tip, pr.number] : null);

// The mark on this pull request now: "marking", "ready" or null.
export function markOf(marks, pr, now) {
  const m = marks && typeof marks === "object" ? marks[pr?.url] : null;
  if (!m || typeof m !== "object") return null;
  const d = now - (Number(m.at) || 0);
  if (m.state === "marking") return d >= 0 && d < MARK_KEEP ? "marking" : null;
  if (m.state === "ask") return d >= 0 && d < ASK_KEEP ? "marking" : null; // shown as Marking… while it waits
  if (m.state === "ready") return d >= 0 && d < READY_KEEP && m.seen === sigOf(pr) ? "ready" : null;
  return null;
}

// Marks with the ones that no longer count taken out (null: nothing to take out). `prs`: url -> entry now.
export function pruned(marks, prs, now) {
  if (!marks || typeof marks !== "object") return null;
  const out = {};
  let gone = false;
  for (const [url, m] of Object.entries(marks)) {
    const pr = prs.get(url);
    if (m?.state === "marking" || m?.state === "ask" ? markOf(marks, { url }, now) : pr && markOf(marks, pr, now)) out[url] = m;
    else gone = true;
  }
  return gone ? out : null;
}

// The pill's words: "Ready" once marked; a draft whose label says something else gets "· draft".
export function pillLabel(pr, mark) {
  if (!pr?.label) return pr?.label ?? "";
  if (mark === "ready") return "Ready";
  return isDraftPr(pr) && pr.label !== "Draft" ? `${pr.label} · draft` : pr.label;
}

// The button's words, and every word it can come to show (laid out unseen, so it never changes width).
export const markText = (busy, many, number) => (busy ? "Marking…" : many ? `Mark #${number} ready` : "Mark ready");
export const markWidths = (many, number) => [markText(false, many, number), markText(true, many, number)];
// A press within 500 ms of a mark starting or ending (a button changed its words, went, or slid into place) doesn't count.
export const pressOk = (movedAt, now) => { const d = now - (movedAt ?? 0); return !(d >= 0 && d < 500); };

// The asks this board copy takes (its own, not yet stale): [{ url, number }].
export function asksFor(marks, owner, now) {
  if (!marks || typeof marks !== "object" || !owner) return [];
  return Object.entries(marks).filter(([url, m]) => m?.state === "ask" && m.owner === owner && markOf(marks, { url }, now) === "marking"
    && /^https:\/\/github\.com\//.test(url)).map(([url, m]) => ({ url, number: Number(m.number) || 0 }));
}
// An ask still waiting at ASK_KEEP: nobody took it (the board that opened the dialog is gone).
export const askLeft = (marks, url, at) => marks?.[url]?.state === "ask" && marks[url].at === at;
// The newest stamp among the marks (pressOk's).
export const lastAt = (marks) => Math.max(0, ...Object.values(marks && typeof marks === "object" ? marks : {}).map((m) => Number(m?.at) || 0));
