// What the screen of a session that was only just started says: whether its agent works, asks something before it begins, or
// is over already. For start.js, which looks four times a second for the first ten seconds. The sentences are the agents' own,
// as each of them writes them today: one that's worded anew isn't known here, and then nothing is claimed.
//
// `signin` ends a session, so it takes the agent's own first screen, for two seconds, from one that never worked. The words
// alone are in many a task: whoever has a sign-in form built writes "Please sign in".

import { exitOf, beforeExit } from "../agentargv.js";

const SURE = 2000;             // ms that a screen of someone who isn't signed in has to stand
const LINES = 20, MOST = 2000; // of what a program said last
const RUN = 16;                // letters in a row that a line has in common with the task: then it's the task's
const DOTS = "••••••••";

// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\^_])|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
const rowsOf = (text) => String(text ?? "").replace(/\r\n?/g, "\n").replace(ESCAPES, "").split("\n").map((r) => r.trimEnd());
const RULE = /^[─━═╌-]+$/;

// --- a task's own words ---

const letters = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""); // an agent takes marks away and breaks lines anew
const LETTER = /[\p{L}\p{N}]/u;
const spaced = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
const quoted = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Every row that has words of the task is left out, whole.
function without(rows, task) {
  const text = String(task ?? "");
  if (!text.trim()) return rows;
  const all = letters(text), runs = new Set(), lines = [...new Set(text.split(/[\r\n]+/).map(spaced).filter(Boolean))];
  for (let i = 0; i + RUN <= all.length; i++) runs.add(all.slice(i, i + RUN));
  // A line too short for that counts where it stands as a word of its own. A task may be a list of thousands of them.
  const short = lines.filter((l) => letters(l).length < RUN), whole = new Set(short), words = new Set(short.filter((l) => letters(l).length > 2)), sizes = [...new Set([...words].map((l) => l.length))];
  const holds = (s) => {
    const inWord = [...s].flatMap((c) => Array(c.length).fill(LETTER.test(c)));
    for (let i = 0; i < s.length; i++) if (!inWord[i - 1] && sizes.some((n) => i + n <= s.length && !inWord[i + n] && words.has(s.slice(i, i + n)))) return true;
    return false;
  };
  let was = false; // the row above was the task's: the rest of a line that was broken there is, too
  return rows.filter((r) => {
    const l = letters(r), s = spaced(r), bare = s.replace(/^[^\p{L}\p{N}]+/u, "");
    if (!l) return whole.has(s) ? false : true;
    let is = whole.has(s) || whole.has(bare) || holds(s) || (was && all.includes(l));
    for (let i = 0; !is && i + RUN <= l.length; i++) is = runs.has(l.slice(i, i + RUN));
    was = is;
    return !is;
  });
}

// --- what it asks ---

const QUESTION = /^(?:Trust this folder\?|Do you trust the contents of this project\?|Trust project folder\?)/;
const YES = /^(?:[❯›>→]\s*)?(?:\d\.\s*)?(?:Yes, I trust this folder|Trust and continue|Trust)$/;
const KEYS = /^(?:enter|↑\/?↓)\s.*\b(?:confirm|continue|select)\b/i;
// Whether a screen asks to trust its folder: the box is the last thing on it, so words that scrolled by are none.
export function trusts(screen) {
  const rows = rowsOf(screen).map((r) => r.trim()).filter((r) => r && !RULE.test(r)).slice(-16);
  const at = rows.findLastIndex((r) => QUESTION.test(r));
  if (at < 0) return false;
  const yes = rows.findIndex((r, i) => i > at && YES.test(r)), keys = rows.findLastIndex((r) => KEYS.test(r));
  return yes > 0 && keys > yes && keys >= rows.length - 2; // Antigravity has a line of its own below
}

// Each agent's first screen when nobody is signed in: all of the lines, each whole.
const OUT = [
  [/^Let's get started\.$/, /^Choose the text style that looks best with your terminal$/],
  [/^Welcome to Codex\b/, /^(?:[>›]\s*)?1\. Sign in with ChatGPT$/],
  [/^Welcome to the Antigravity CLI\. You are currently not signed in\.$/],
  [/^Error: No API key found for the selected model\.$/],
  [/^Warning: No models available\. Use \/login\b/],
];
const signedOut = (rows) => OUT.some((all) => all.every((line) => rows.some((r) => line.test(r.trim()))));

// { how } while it runs, or { why, code } when it has to go: missing (no such program), signin, ended.
//   screen, task: as text. live: the terminal runs. shellInFront: its shell is the program in front, not the agent.
//   report: what the agent said of itself, { state, msg } or null. worked: it said "working" at some time.
//   before: `seen` of the look before this one. now: ms.
export function lookOf({ screen, task = "", live = true, shellInFront = false, report = null, worked = false, before = null, now = Date.now() }) {
  const code = exitOf(screen), end = code !== null && shellInFront && !String(task).split(/[\r\n]/).some((l) => exitOf(l) === code);
  // The line alone may be a task's, and some shells are in front all along. One in front without it hasn't begun the agent yet.
  if (!live || end) return code === 127 ? { why: "missing" } : { why: "ended", code };
  const rows = rowsOf(screen), sign = !worked && signedOut(rows) && signedOut(without(rows, task)); // nearly never both, and the second takes longer
  if (sign) {
    const seen = { sign, at: before?.sign ? before.at : now };
    return now - seen.at >= SURE ? { why: "signin" } : { how: "asks", seen };
  }
  const seen = { sign, at: now }, is = (how) => ({ how, seen });
  if (trusts(screen)) return is("trust");
  if (!report) return is("begins");
  if (report.state !== "blocked") return is("up"); // also "error": it's there, and its own state says what's wrong
  if (/trust this folder/i.test(report.msg)) return is("trust");
  return is(/^sign in required/i.test(report.msg) ? "begins" : "asks"); // Antigravity says so for a moment at every start
}

const LOOKED = /(isn't installed: not found on PATH|nor on your login shell's) \([^]*?\)(?=\n|$)/g;
// What the program wrote last, as a phone may have it: nothing of the shell's prompt, the task or the person's home, and dots
// over what looks like a key. Of a program the launcher didn't find, not where it looked: that's every folder on the PATH,
// other projects' too. mask(text): secret.js.
export function saidOf(screen, { task = "", home = "", mask = () => [] } = {}) {
  let text = without(rowsOf(beforeExit(screen)), task).join("\n").replace(LOOKED, "$1").replace(/\n{3,}/g, "\n\n").trim(), out = "", at = 0;
  for (const [from, length] of mask(text)) { out += text.slice(at, from) + DOTS; at = from + length; } // before it's cut: half a key isn't known as one
  text = out + text.slice(at);
  if (home.length > 1) text = text.replace(new RegExp(`${quoted(home)}(?![\\w-]|\\.\\w)`, "g"), "~");
  text = text.split("\n").slice(-LINES).join("\n");
  return [...text].slice(-MOST).join("").trim();
}
