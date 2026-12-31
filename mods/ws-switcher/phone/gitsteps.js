// A commit, a push and a pull that a phone asked for: the steps of each as longjob.js does them, how one that was cut off is read, and the rules
// they share with what the phone was shown (gitlook.js). How a push and a pull run and what their refusals mean is sync.js's, as in the window.
//
// job: { top, git, common, branch, head, seen, … }: the checkout, its own git folder and the shared one, and what was shown. Everything is looked at
// once more right before the deed, after all that's waited for (another git's lock, origin): another branch, another commit, or for a commit another
// file or letter, and nothing is done. A commit is told as the phone's only when git says it made that one.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { runPush, runPull } from "../sync.js";
import { letterOf, STATUS_ARGS } from "./git.js";
import { midway as midwayOf } from "./gitwords.js";
import { lockOf } from "./tools.js";

const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const MIN = 60000, AWAY = 10 * MIN; // ms after which nobody waits for an origin that doesn't answer
const FILES = 20;                   // names said of what's in a pull's way, or in a commit unseen
export const MESSAGE = 10000;       // characters of a commit's message

// --- what's shown and what's looked at again, by one rule ---

export const sum = (what, lines) => crypto.createHash("sha256").update(JSON.stringify([what, ...lines])).digest("hex");
export const seenPush = ({ branch, head }) => sum("push", [branch, head]);
// Over every path with its letter, never over what's in the files: an agent at work saves all the time.
export const seenCommit = ({ branch, head, files }) => sum("commit", [branch, head, ...files.map((f) => `${f.letter} ${f.path}`).sort()]);

// `git status` with STATUS_ARGS: [{ path, letter, raw, there }]. path in one accent form, raw as git writes it. there: false for one that's gone from the
// disk and from the index already, so that no `add` finds it: it's staged as it is. A repo in this one that git doesn't know ("side/") is left out: a
// commit would take no file of it, only a link to its last commit.
export function filesOf(out) {
  const files = new Map();
  for (const e of String(out ?? "").split("\0")) if (e.length > 3 && !e.endsWith("/")) files.set(e.slice(3).normalize("NFC"), { path: e.slice(3).normalize("NFC"), letter: letterOf(e.slice(0, 2)), raw: e.slice(3), there: e.slice(0, 2) !== "D " });
  return [...files.values()];
}
// At what git stopped halfway, in a phone's words: "merge", "rebase", "pick" (a revert too), "bisect" or "am" (patches being put in). Else null.
export const midway = async (git) => { const m = (await midwayOf(git))?.what; return m === "cherry-pick" || m === "revert" ? "pick" : m ?? (fs.existsSync(path.join(git, "rebase-apply")) ? "am" : null); };
export const midwayStops = (m) => Boolean(m) && m !== "merge"; // a merge without conflicts is ended by a commit
// A message's first paragraph on one line, as git makes a commit's subject of it.
export const subjectOf = (message) => String(message).trim().split(/\n[ \t]*\n/)[0].split("\n").map((l) => l.trim()).join(" ");
const LOCK = /index\.lock'?: File exists|Another git process seems to be running/i;

// --- in the job ---

const git = (w, ...args) => w.gitRead(w.job.top, [...READ, ...args]);
const word = async (w, ...args) => { const r = await git(w, ...args); return r.code === 0 ? r.stdout.trim() : null; };
// { branch, head, files } as they are now; branch null: none is checked out. null: git doesn't say. files only when they're asked for.
async function now(w, files = false) {
  const sym = await git(w, "symbolic-ref", "-q", "HEAD"), head = await word(w, "rev-parse", "-q", "--verify", "HEAD");
  if (sym.code !== 0 && sym.code !== 1) return null;
  const s = { branch: sym.code === 0 ? sym.stdout.trim().replace(/^refs\/heads\//, "") : null, head };
  if (!files) return s;
  const r = await git(w, ...STATUS_ARGS);
  return r.code === 0 ? { ...s, files: filesOf(r.stdout) } : null;
}
// How it stands, for `unsure` and `late`: only what git says at once.
export async function stands(w) {
  const s = await now(w, true), lock = await lockOf(w.job.git, [w.job.top]), n = await word(w, "rev-list", "--left-right", "--count", "HEAD...@{upstream}"), [ahead, behind] = (n ?? "").split(/\s+/).map(Number);
  return { ...(s?.branch && { branch: s.branch }), ...(s?.head && { head: s.head }), ...(s && { dirty: s.files.length }), ...(n && { ahead, behind }), ...(lock && { lock }) };
}
export const no = (why, more = {}) => ({ is: "no", why, ...more });
export const late = async (w) => no("late", { stands: await stands(w) });
export const unsure = async (w) => ({ is: "unsure", stands: await stands(w) });
// git itself refused because of a lock. It may be gone by now: then it was there a moment ago.
const held = async (w) => no("locked", { lock: (await lockOf(w.job.git, [w.job.top])) ?? { since: Date.now() } });
export const isIn = async (w, a, b) => (await git(w, "merge-base", "--is-ancestor", a, b)).code === 0;

const names = (out) => out.split("\0").filter(Boolean).map((p) => p.normalize("NFC"));
// git's own last line about a commit it made: "[feat/cart 1a2b3c4] Add a". A hook's words come before it.
const MADE = /^\[(\S+)(?: \(root-commit\))? ([0-9a-f]{4,64})\] /gm;
const putIn = (w) => { try { return JSON.parse(fs.readFileSync(path.join(w.dir, "put"), "utf8")); } catch { return null; } };
// The commit that this press made on top of `head`: { commit, paths, put }, else null. said: what a git that ended well said, and it names the commit and the
// branch it's on. Without that name it's the one with this message's subject that has in it all that was put in (the file `put`).
async function made(w, said = "") {
  const { head, branch, message } = w.job, [, on, its] = [...said.matchAll(MADE)].at(-1) ?? [], put = putIn(w);
  if (!put || (its && on !== branch)) return null;
  const r = await git(w, "log", "-n", its ? "1" : "50", "--format=%H%x1f%h%x1f%P%x1f%s", its ?? `${head}..HEAD`);
  for (const l of r.code === 0 ? r.stdout.split("\n") : []) {
    const [id, short, parents, says] = l.split("\x1f");
    if (parents?.split(" ")[0] !== head || (!its && says !== subjectOf(message))) continue;
    const d = await git(w, "diff-tree", "-r", "--name-only", "--no-renames", "-z", head, id), paths = d.code === 0 ? names(d.stdout) : null;
    if (paths && (its || put.every((p) => paths.includes(p)))) return { commit: { id, short, subject: w.said(says) }, paths, put };
  }
  return null;
}
// files: what's really in it. unseen: what's in it besides what was put in, for git takes along what's staged while the repo's check runs.
async function went(w, { commit, paths, put }, more = {}) {
  const others = paths.filter((p) => !put.includes(p));
  return { is: "in", commit, files: paths.length, ...(others.length && { unseen: { count: others.length, files: others.slice(0, FILES).map((p) => w.said(p)) } }), left: (await now(w, true))?.files.length ?? 0, ...more };
}

const commit = {
  steps: ["looks", "adds", "commits"],
  caps: { adds: 2 * MIN, commits: 10 * MIN },
  async run(w) {
    const { top, git: dir, head, branch, seen, message } = w.job, folders = [top];
    w.step("looks");
    const lock = await w.locked(dir, folders);
    if (lock) return lock;
    const mid = await midway(dir);
    if (midwayStops(mid)) return no("midway");
    const s = await now(w, true);
    if (!s) return no("busy");
    if (!s.branch) return no("branch");
    if (seenCommit(s) !== seen) {
      // The page's git runs no filter (git lfs), so it takes a file that was only touched for a changed one until the index has its new time.
      await w.git(top, ["update-index", "-q", "--refresh"]);
      return no("changed");
    }
    if (!s.files.length) return no("none");
    if (s.files.some((f) => f.letter === "U")) return no("conflicts");
    // Exactly the paths that were shown, so what comes in between stays out.
    const paths = s.files.filter((f) => f.there).map((f) => f.raw), list = path.join(w.dir, "paths");
    if (paths.length) {
      w.step("adds");
      fs.writeFileSync(list, paths.map((p) => `${p}\0`).join(""), { mode: 0o600 });
      const r = await w.git(top, ["--literal-pathspecs", "add", "-A", `--pathspec-from-file=${list}`, "--pathspec-file-nul"]);
      fs.rmSync(list, { force: true });
      if (r.late) return late(w);
      if (r.code !== 0) return LOCK.test(r.stdout) ? held(w) : /did not match any file/i.test(r.stdout) ? no("changed") : no("refused", { said: w.said(lastOf(r.stdout)) });
    }
    const wait = await w.locked(dir, folders);
    if (wait) return wait;
    w.step("commits");
    // The last look, behind all that's waited for: whoever had the lock may have staged something or gone to another branch.
    const [again, staged, still] = await Promise.all([now(w), git(w, "diff", "--cached", "--name-only", "--no-renames", "--ignore-submodules=none", "-z"), midway(dir)]), shown = new Set(s.files.map((f) => f.path));
    if (!again || staged.code !== 0) return no("busy");
    const put = names(staged.stdout), text = path.join(w.dir, "message"); // in a file: a list of what runs shows a program's arguments to everybody
    if (again.branch !== branch || again.head !== head || still !== mid || put.some((p) => !shown.has(p))) return no("changed");
    fs.writeFileSync(path.join(w.dir, "put"), JSON.stringify(put), { mode: 0o600 });
    fs.writeFileSync(text, message, { mode: 0o600 });
    const r = await w.git(top, ["commit", "-F", text]), it = await now(w);
    fs.rmSync(text, { force: true });
    if (r.code === 0) { const c = await made(w, r.stdout); return c ? went(w, c) : unsure(w); }
    if (!it) return unsure(w);
    if (it.head !== head) {
      const c = await made(w);
      // git said no, so what's there now is somebody else's. If it looks like this one all the same, nobody can say.
      return !c ? (r.late ? unsure(w) : no("changed")) : r.late ? went(w, c, { late: true }) : unsure(w);
    }
    if (r.late) return late(w);
    if (LOCK.test(r.stdout)) return held(w);
    if (/^(nothing to commit|nothing added to commit|no changes added to commit)/m.test(r.stdout)) return no("changed");
    // git says why itself and ends with 128; a hook that says no ends it with 1.
    return r.code === 1 && !/^Aborting commit/m.test(r.stdout) ? no("hook", { code: r.code, lines: w.lines(r.stdout) }) : no("refused", { said: w.said(lastOf(r.stdout)) });
  },
  async look(w) {
    fs.rmSync(path.join(w.dir, "message"), { force: true });
    const s = await now(w);
    if (!s) return w.looked < AWAY ? { later: true } : unsure(w);
    if (s.head === w.job.head) return late(w);
    const c = await made(w);
    return c ? went(w, c) : unsure(w);
  },
};
// git's own reason out of what it said: its first line of that kind, else the last one.
const HELPS = /Please tell me who you are|gpg failed to sign|unable to auto-detect email/i;
function lastOf(out) {
  const all = String(out).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return (all.find((l) => HELPS.test(l)) ?? all.find((l) => /^(fatal|error):/.test(l)) ?? all.at(-1) ?? "").replace(/^(fatal|error|\*\*\*):?\s*/, "").replace(/\s*\*\*\*$/, "");
}

// What sync.js runs its gits with. What reaches origin and changes something is a run of its own, which the job's folder names; the rest only reads.
export function execOf(w) {
  const exec = async (file, args, { cwd, timeout }) => {
    if (file !== "sh" || args.includes("ls-remote")) {
      const r = await w.read(file === "sh" ? "/bin/sh" : file, args, { cwd, within: timeout });
      return { ...r, code: r.code ?? -1, stderr: r.code === null ? stopped(timeout) : r.stderr };
    }
    const r = await w.run("/bin/sh", args, { cwd, cap: timeout });
    if (!args.includes("fetch")) exec.last = r;
    return { ...r, code: r.code ?? -1, stderr: r.late ? `${r.stderr}\n${stopped(timeout)}` : r.stderr };
  };
  return exec;
}
const stopped = (ms) => `git took longer than ${ms / 1000} seconds and was stopped`;
// Origin's branch of that name: its commit, "" when there's none, null when origin doesn't answer.
export async function theirs(w) {
  const { top, branch } = w.job, r = await w.gitRead(top, ["ls-remote", "origin", `refs/heads/${branch}`], { within: MIN });
  return r.code === 0 ? r.stdout.split(/\s/)[0] ?? "" : null;
}
// A refusal in a phone's words: sync.js's word, its sentence, a hook's own lines, and whether an agent can help.
export function refusal(w, note, last) {
  const its = no(note.word ?? "refused", { said: w.said(note.text) });
  if (note.word === "signed_out") its.at = "git";
  if (note.word === "hook") Object.assign(its, { lines: w.lines(`${last?.stdout ?? ""}\n${last?.stderr ?? ""}`).filter((l) => !/^error: failed to push some refs/.test(l)), code: last?.code ?? 1 });
  if (note.hand) its.hand = true;
  if (note.why === "dirty") its.files = note.files.slice(0, FILES).map((f) => w.said(f));
  return its;
}
// The same branch and commit as shown: null, else why not.
export async function moved(w) {
  const s = await now(w);
  return !s ? no("busy") : !s.branch ? no("branch") : s.branch !== w.job.branch || s.head !== w.job.head ? no("changed") : null;
}

// The push itself, for a pull request that's opened too: { is: "in", branch, head, n } or a refusal. It's the commit that was shown that goes up, whatever the
// branch has by then. sure: the person said yes to the main branch.
export async function pushes(w, sure) {
  const { top, branch, head } = w.job, exec = execOf(w), note = await runPush(exec, { root: top }, branch, sure, head);
  if (note.word === "changed") return no("changed");
  if (note.kind === "pushed") return { is: "in", branch, head: (await theirs(w)) || note.head || head, n: note.n };
  if (note.kind === "push-ask") return no("asks", { into: branch, known: note.known });
  // The line may have broken after origin had it.
  if (["offline", "slow"].includes(note.word) && exec.last && (await theirs(w)) === head) return { is: "in", branch, head, n: 0, ...(exec.last.late && { late: true }) };
  return exec.last?.late ? late(w) : refusal(w, note, exec.last);
}
// After a stop: whether origin has that commit.
export async function pushed(w) {
  const { head } = w.job, its = await theirs(w);
  if (its === null) return null;
  if (its === head) return true;
  if (!its) return false;
  // Another one that isn't here yet may well have it in it, and nothing here can say so.
  return (await git(w, "cat-file", "-e", `${its}^{commit}`)).code !== 0 ? undefined : isIn(w, head, its);
}
const push = {
  steps: ["looks", "pushes"],
  caps: {},
  async run(w) {
    w.step("looks");
    const other = await moved(w);
    if (other) return other;
    w.step("pushes");
    return pushes(w, w.job.sure === true);
  },
  async look(w) {
    const p = await pushed(w), { branch, head } = w.job;
    if (p === null) return w.looked < AWAY ? { later: true } : unsure(w);
    return p ? { is: "in", branch, head, n: w.job.n ?? 0 } : p === false ? late(w) : unsure(w);
  },
};

const pull = {
  steps: ["looks", "pulls"],
  caps: {},
  async run(w) {
    const { top, git: dir, branch, head } = w.job;
    w.step("looks");
    const lock = await w.locked(dir, [top]);
    if (lock) return lock;
    if (await midway(dir)) return no("midway");
    const other = await moved(w);
    if (other) return other;
    w.step("pulls");
    const exec = execOf(w), note = await runPull(exec, { root: top }, branch);
    if (note.kind === "pulled") return { is: "in", branch, head: note.head ?? head, n: note.n };
    // Refused, and nothing is another one: looked at each time, never taken for granted.
    const s = await now(w);
    if (s?.branch !== branch || s.head !== head || (await midway(dir))) return exec.last?.late && s?.branch === branch ? pull.look(w) : unsure(w);
    if (exec.last?.late) return late(w);
    return LOCK.test(exec.last?.stderr ?? "") ? held(w) : refusal(w, note, exec.last);
  },
  async look(w) {
    const { branch, head, git: dir } = w.job, s = await now(w);
    if (!s) return w.looked < AWAY ? { later: true } : unsure(w);
    if (s.head === head) return late(w);
    if (s.branch !== branch || (await midway(dir)) || !(await isIn(w, "@{upstream}", "HEAD")) || !(await isIn(w, head, "HEAD"))) return unsure(w);
    return { is: "in", branch, head: s.head, n: Number(await word(w, "rev-list", "--count", `${head}..HEAD`)) || 0 };
  },
};

export const GIT = { commit, push, pull };
