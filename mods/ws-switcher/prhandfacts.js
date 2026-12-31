// Hand to agent on a card's pull request row (the bell, Needs you), as plain data. It imports only pure siblings,
// so `node --test` can read it. prhands.js does the work with Herdr; notif.js has the row's side (the button, the
// detail line a hand gives it: handNote) and the shared key the hands live in (HANDS_KEY).
//
// A hand, one per card and pull request (handKeyOf), goes:
//   press ──(no agent left)──────────▶ starting ──(it shows as an agent)──▶ handed ──(it worked, then stopped)──▶ gone
//         │                               ├──(not an agent after a minute, its tab still open: asking, e.g. Claude's
//         │                               │   trust question)──▶ starting, asking (waits for the person)
//         │                               └──(launcher failed, its terminal gone or back at the shell)──▶ failed
//         ├──(its agent idle)──────────▶ waiting ──(told at its prompt)──▶ sent ──(it worked, then stopped)──▶ gone
//         └──(its agent asking, in a turn)▶ waiting (told once it's free; ended meanwhile, or hc refused it
//                                            SEND_TRIES times while it was free: failed)
// A failed one keeps its why on the row, with the button back, until the next press (or FAIL_KEEP). One that failed
// after its agent was started, whose terminal turns out an agent after all, is handed (the card names it then).

import { wakeText } from "./prfacts.js";
import { handOn, agentWord } from "./notif.js";
import { OTHERS, arg, behindWords, nameLines, onRemote, quoted } from "./handfacts.js";
import { treeSlug } from "./pickfacts.js";

// The pull request labels (prfacts.js chip) whose row has Hand to agent.
export const NEEDS = new Set(["Checks failing", "Changes requested", "Conflicts"]);
export const START_WAIT = 60e3;        // a started agent that isn't an agent by then didn't start (F3)
export const LAUNCH_WAIT = 15 * 60e3;  // a worktree and a launch still under way after this: something hung
export const TAKE_WAIT = 120e3;        // handed or told, and never seen working by then: the hand is over
export const FAIL_KEEP = 30 * 60e3;    // a failure's why stays on the row this long
export const RESEND = 15e3;            // a message hc didn't put in (the agent turned out to be asking) is tried again after this
export const SEND_TRIES = 3;           // hc refusing this many times while the agent was free: the hand failed, with hc's why

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The first line of what a command said (git's, the launcher's), at most 160 characters.
export function firstLine(...texts) {
  for (const t of texts) {
    const l = String(t ?? "").split("\n").map((x) => x.trim()).find(Boolean);
    if (l) return l.replace(/^(fatal|error):\s*/i, "").slice(0, 160);
  }
  return "";
}

// What's wrong with the pull request now, as the card's agent is woken with it (prfacts.js step's wakes), from its
// facts: failed checks, conflicts, changes requested (by whom).
export function wakesOf(f) {
  const out = [];
  if (!f || f.state !== "open") return out;
  if (f.checks?.failed?.length) out.push({ kind: "checks" });
  if (f.mergeable === false) out.push({ kind: "conflicts" });
  if (f.decision === "CHANGES_REQUESTED") {
    const asked = (f.reviews ?? []).filter((r) => r.state === "CHANGES_REQUESTED");
    out.push({ kind: "reviews", items: (asked.length ? asked : (f.reviews ?? []).slice(-3)).map((r) => ({ by: r.by, state: r.state })) });
  }
  return out;
}

// `git status --porcelain` as the paths it names (a rename's new name).
export function dirtyFiles(porcelain) {
  return String(porcelain ?? "").split("\n").filter((l) => l.length > 3).map((l) => l.slice(3).replace(/^.* -> /, "").trim()).filter(Boolean);
}

// The message an agent gets: what's wrong in the same lines a woken card agent gets (prfacts.js wakeText), then to
// check the pull request first and stop if nothing is wrong any more (F6), the uncommitted files it must keep (F1),
// and to push to the same branch without asking.
//   id: the card (with its repo for a spec card's other pull request); repo: owner/name; f: the pull request's facts
//   (prfacts.js facts); branch: its head branch; dirty: dirtyFiles() of the worktree; differs: its local branch isn't
//   origin's and couldn't be fast-forwarded to it (ahead, or both moved); behind: { n, base, ref } when it's handed over for that too;
//   remote: the one here that is its repo.
// A pull request from a fork (f.fork) says what may be pushed where instead (prfacts.js forkWords, in the last of the wake lines).
export function handText({ id, repo, f, branch, dirty = [], differs = false, behind = null, remote = "origin" }) {
  const its = quoted(branch), theirs = quoted(`${remote}/${branch}`);
  const lines = wakeText({ id }, repo, f, wakesOf(f)).split("\n");
  const last = lines.pop();
  return [
    ...lines,
    ...(behind ? [`- It ${behindWords(behind.n, quoted(behind.base))}. Run git fetch, then git merge ${arg(behind.ref)}, settle any conflicts keeping what each side meant, and commit the merge.`] : []),
    `Check the pull request first (\`gh pr view ${f.number} --repo ${repo}\`): if none of this is wrong any more (it was fixed meanwhile, or merged), change nothing, push nothing and say so.`,
    ...(differs && !f.fork ? [`The local branch ${its} isn't the same as ${theirs}: settle that first (look at both, then pull or rebase onto ${theirs}) before you change anything.`] : []),
    ...(dirty.length ? [`This worktree has ${plural(dirty.length, "uncommitted file")}, listed below. They aren't yours to throw away: don't reset, check out, stash or delete them; leave them as they are and commit only what you change for this.`, ...nameLines(dirty, { max: 6 })] : []),
    last,
    ...(f.fork ? [] : [`Push to ${branch ? its : "its branch"}${onRemote(remote)} without asking first.`]),
    OTHERS,
  ].join("\n");
}

// What a second press says while a hand is on (F4).
export function alreadyWords(h) {
  const who = String(h?.agent || "an agent");
  if (h?.state === "starting" && h.asking) return `Already handed: ${who} is asking something in its tab.`;
  if (h?.state === "starting") return `Already handed: ${who} is starting.`;
  return `Already handed to ${who}${h?.terminal ? ` · ${h.terminal}` : ""}.`;
}

// What a press does, from the hand already there (null: none), the pull request's entry in workspaces.prs, the
// number the row showed, the card's agent (null: none left; never one whose shell is back in front), and whether the
// hand's own terminal is still open with something other than a shell in front (an agent it started that failed):
//   { refuse: why }   a hand is on (F4), its started agent is still open, it doesn't need anyone now or it changed,
//                     its agent is working on it
//   { wait: true }    its agent is asking something: told once it's free (F5), nothing typed now
//   { send: true }    its agent is open and free: told again (AC4)
//   { start: true }   no agent left: the board agent starts in the card's worktree (AC2, AC5)
export function pressPlan({ hand = null, entry = null, number = null, agent = null, handLive = false } = {}) {
  if (handOn(hand)) return { refuse: alreadyWords(hand) };
  if (hand?.state === "failed" && hand.startedAt && handLive) return { refuse: `${hand.agent || "The agent it started"} is still open in its tab: answer it there, or close that tab first.` };
  if (!entry || !NEEDS.has(entry.label) || entry.number == null) return { refuse: "It doesn't need anyone now." };
  if (number != null && Number(number) !== Number(entry.number)) return { refuse: "Its pull request changed: look at the row again." };
  if (agent?.status === "working") return { refuse: `${agentWord(agent)} is working on it already.` };
  if (agent?.status === "blocked") return { wait: true };
  if (agent) return { send: true };
  return { start: true };
}

// One look at a hand (every 500 ms): { hand: what it is now (null: over), write: the card's terminal: and tab: are to
// name it now, send: tell its agent now, gone: an asking start dropped as nobody needs it now (toast once) }.
//   agent: the agent at the hand's terminal (and tab), null when there's none (or its shell is back in front);
//   live: that terminal is still there; shell: its shell is back in front (what it started ended);
//   needs: the pull request still needs someone (its label, the same number): true, false, or null when that isn't
//   known (needsOf: the watch hasn't published since the start, or has no entry for it), which drops nothing.
export function tickPlan(h, { agent = null, live = false, shell = false, needs = true, now = Date.now() } = {}) {
  if (!h || typeof h !== "object") return { hand: null };
  const fail = (why) => ({ hand: { ...h, state: "failed", why, at: now } });
  const who = String(h.agent || "The agent");
  // The agent a failed start left open showed up after all (its question answered late): it took the pull request.
  if (h.state === "failed" && h.startedAt && h.terminal && agent) {
    const { why, ...rest } = h;
    return { hand: { ...rest, state: "handed", since: now, worked: agent.status === "working" }, write: true };
  }
  if (h.state === "failed") return { hand: now - (h.at ?? 0) >= FAIL_KEEP ? null : h };
  if (h.state === "starting") {
    // Asking, and the pull request no longer needs anyone (fixed or merged meanwhile): the hand goes (gone: say so once);
    // its tab stays, for the person to close.
    if (h.asking && needs === false) return { hand: null, gone: true };
    if (!h.terminal) return now - (h.at ?? 0) >= LAUNCH_WAIT ? fail(`${who} didn't start: it took too long.`) : { hand: h };
    // F3: the card names it only once it is an agent.
    if (agent) { const { asking, ...rest } = h; return { hand: { ...rest, state: "handed", since: now, worked: agent.status === "working" }, write: true }; }
    // Herdr lists a new terminal a moment after it's made: it has ended only once it was seen and is gone.
    if (!live && h.seenLive) return fail(`${who} didn't start: its terminal ended.`);
    if (now - (h.startedAt ?? h.at ?? 0) >= START_WAIT) {
      // Open, and not back at the shell: it's asking something before it starts (Claude's "Do you trust this folder?").
      // Nobody else is started meanwhile; the person answers it in its tab (the row goes there).
      if (live && !shell) return { hand: h.asking && h.seenLive ? h : { ...h, asking: true, seenLive: true } };
      return fail(live ? `${who} didn't start: its tab is back at the shell. Go to its tab.` : `${who} didn't start: its terminal isn't there.`);
    }
    return { hand: live && !h.seenLive ? { ...h, seenLive: true } : h };
  }
  // Nothing to do any more (fixed meanwhile, merged): the hand goes, and so does the row.
  if (needs === false) return { hand: null };
  if (h.state === "waiting") {
    if (!agent) return fail(`${who} ended before it was told.`);
    if (agent.status === "working" || agent.status === "blocked") return { hand: h };
    return { hand: h, send: now - (h.tried ?? 0) >= RESEND };
  }
  if (h.state === "handed" || h.state === "sent") {
    if (!agent) return { hand: null };
    if (agent.status === "working") return { hand: h.worked ? h : { ...h, worked: true } };
    if (h.worked || now - (h.since ?? h.at ?? 0) >= TAKE_WAIT) return { hand: null };
    return { hand: h };
  }
  return { hand: null };
}

// Whether a hand's pull request still needs someone, from workspaces.prs (null: not published yet, as right after a
// restart, before the watch has read the cards): true, false (its entry's label isn't one that needs someone, or it's
// another pull request now), or null (not known: no workspaces.prs, or no entry for it, which the watch also leaves
// out for a card it hasn't read yet). Only false ends a hand.
export function needsOf(prs, key, number) {
  const e = prs && typeof prs === "object" ? prs[key] : null;
  if (!e || typeof e !== "object") return null;
  return NEEDS.has(e.label) && e.number != null && Number(e.number) === Number(number);
}

// What a start does in a worktree it found or the card's own (not one it made), from the agent already there
// (handfacts.js agentHere: a free one first, then one in a turn, then one asking), as Worktrees' Hand to agent does:
// null (none: start one), { refuse } (it's working there, or with none, `pending`: a terminal there running an agent's
// program that isn't an agent yet, handfacts.js pendingAgent: no second agent in the same checkout), { send } (free:
// told), { wait } (asking: told once it's free).
export function herePlan(agent, pending = null) {
  if (!agent && pending) return { refuse: `${pending.name} (${pending.address}) is starting in that worktree, or asking something in its tab. Go to its tab.` };
  if (!agent) return null;
  if (agent.status === "working") return { refuse: `${agentWord(agent)} (${agent.address}) is working in that worktree.` };
  return agent.status === "blocked" ? { wait: true } : { send: true };
}

// A send hc refused while the agent was free (it's counted only then): the hand with one more try, or failed with hc's
// why once it has refused SEND_TRIES times.
export function refusedPlan(h, why, now = Date.now()) {
  const n = (h?.refused ?? 0) + 1;
  if (n >= SEND_TRIES) return { ...h, refused: n, state: "failed", why: `Couldn't tell ${h?.agent || "its agent"}: ${why || "hc refused it"}`, at: now };
  return { ...h, refused: n };
}

// Where a branch is checked out, from `git worktree list --porcelain`: { path, missing } (missing: git lists it, but
// its folder is gone: prunable), or null when no worktree has it.
export function worktreeOf(porcelain, branch) {
  if (!branch) return null;
  for (const block of String(porcelain ?? "").split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || !lines.includes(`branch refs/heads/${branch}`)) continue;
    return { path, missing: lines.some((l) => l === "prunable" || l.startsWith("prunable ")) };
  }
  return null;
}

// A hand read back from its runner file when the switcher starts (a restart): one still making its worktree or launch
// had its work cut off, so it failed; the rest are looked at again as they were.
export function restoredHand(h, now = Date.now()) {
  if (!h || typeof h !== "object" || !h.state) return null;
  if (h.state === "starting" && !h.terminal) return { ...h, state: "failed", why: "Herdr restarted before it started. Press it again.", at: now };
  return h;
}

// The hands to share once the runner file is read: those it kept (restoredHand) under those shared already (a press
// that came first, or a reload of the mod, wins for its key); null when the file adds nothing.
export function keptHands(kept, shared, now = Date.now()) {
  const back = {};
  for (const [k, h] of Object.entries(kept && typeof kept === "object" ? kept : {})) { const r = restoredHand(h, now); if (r) back[k] = r; }
  const cur = shared && typeof shared === "object" ? shared : {};
  return Object.keys(back).some((k) => !(k in cur)) ? { ...back, ...cur } : null;
}

// A branch as git takes it, or null: empty, an option, cut short by prfacts.js clean() ("…"), or with a sign that a shell acts on or nobody sees.
export function plainBranch(b) {
  const s = String(b ?? "").trim();
  if (!s || s.startsWith("-") || s.endsWith("…") || /[\s~^:?*[\\]|\.\.|@\{|\/\/|\/$|\.lock$|^\/|[`'"$;&|<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(s)) return null;
  return s;
}

// Where the board's Start makes a card's worktree (ws-board/main.js makeWorktree): <root>/<repo name>/<branch, slugged>.
export const treePath = (root, name, branch) => `${String(root).replace(/\/+$/, "")}/${name}/${treeSlug(branch ?? "")}`;
