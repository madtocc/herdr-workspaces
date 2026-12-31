// How one worktree stands, and who is in it: what a phone's list of them says, and what's looked at again right before one is
// brought up to date or taken away. The worker asks through git's box (git.js), a long step without it, so whoever calls gives
// git(args) → { code, out }, out as text. Nothing here writes.
//
// What would be lost is counted by more than git status: a changed file that git was told not to look at isn't in there, and
// git takes it away without a word. So does a commit that only this checkout's own git folder still names. The commits of a repo that
// lies in a worktree are in no list of this one's, so such a worktree is only for the Mac (nested, inside()).

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { unpushedArgs } from "../mergefacts.js";
import { STATUS, midway, parseStatus } from "./gitwords.js";
import { holds, same } from "./fence.js";
import { isSecretName } from "./secret.js";
import { read } from "./tools.js";
import { Wire } from "./wire.js";

const HIDDEN = 2000;   // files git was told not to look at that are compared; with more all count as changed
const PIECE = 200;     // names in one command
const NAMES = 10;      // ignored ones that are named
const HEARS = 5000;    // ms the engine has to answer in
const DISK = 10000;    // ms for a look through all of its folders
const io = fs.promises, words = (text) => String(text ?? "").split("\0").filter(Boolean);
const wrong = (what) => Object.assign(new Error(`git: ${what}`), { word: "failed" });
const sum = (parts) => { const h = crypto.createHash("sha256"); for (const p of parts) h.update(`${p}\0`); return h.digest("hex"); };

// What a look says a press was made over. base: the base's name, not where it stands: a fetch moves that.
export const seenOf = ({ place, branch, head, base }) => sum(["tree", place, branch ?? "-", head ?? "-", base ?? "-"]);

// { head, branch, files: [{ path, letter }], midway, unpushed, loose, nested, ignored }. at, gitDir: its folder and its own git folder. merged: the head its
// pull request was merged with, when that commit is here. own: what inside() said; late: it wasn't through. full: with the commits themselves, and lost: a sum over all
// that has to be signed for, null when nothing has. bare: the same without the names of what's ignored, of which a script may take some away.
// Throws when git can't say one of them: what isn't known is never "nothing". Its questions go side by side, so all of it is of one moment.
export async function stateOf(git, { at, gitDir, merged = null, own = false, full = false }) {
  const ask = async (args) => { const r = await git(args); if (r.code !== 0) throw wrong(args[0]); return r.out; };
  const born = (await git(["rev-parse", "-q", "--verify", "HEAD"])).code === 0, [, , ...range] = unpushedArgs(merged);
  const [text, hidden, mid, modules, ignored, left, log] = await Promise.all([
    ask(STATUS), hiddenOf(ask, at), midwayAt(gitDir), filled(path.join(gitDir, "modules")),
    ask(["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"]).then((t) => words(t).map((p) => p.replace(/\/$/, ""))),
    looseOf(ask, gitDir), !born ? "" : ask(full ? ["log", "-z", "--format=%H %s", ...range] : unpushedArgs(merged)),
  ]);
  const status = parseStatus(text), files = [...status.files.map((f) => ({ path: f.path, letter: f.fresh ? "?" : f.letter })), ...hidden.filter((p) => !status.files.some((f) => f.path === p)).map((p) => ({ path: p, letter: "M" }))];
  const commits = !full ? [] : words(log).map((l) => ({ id: l.slice(0, l.indexOf(" ")), said: l.slice(l.indexOf(" ") + 1) }));
  const loose = born && !status.branch ? [...new Set([...left, ...(await ask(["rev-list", "HEAD", ...NOWHERE])).split("\n").filter(Boolean)])] : left;
  const s = { head: status.oid, branch: status.branch, files, midway: mid, unpushed: full ? commits.length : Number(log) || 0, loose: loose.length, nested: (own && own !== "late") || modules || status.files.some((f) => f.fresh && f.kind === "repo"), late: own === "late", ignored };
  if (!full) return s;
  if (!s.head) return { ...s, commits: [], bare: null, lost: null };
  const stamps = await Promise.all([...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map(async (f) => { const x = await io.lstat(path.join(at, f.path), { bigint: true }).catch(() => null); return `${f.path}\n${f.letter} ${x ? `${x.size} ${x.mtimeNs}` : "-"}`; }));
  // git's own lines too: what's staged may be nowhere on the disk. Those with # say how far the branch is from its remote, which a fetch moves.
  const bare = files.length || commits.length || loose.length ? sum(["lost", s.head, ...words(text).filter((l) => !l.startsWith("# ")), ...stamps, "unpushed", ...commits.map((c) => c.id), "loose", ...loose.sort()]) : null;
  return { ...s, commits, bare, lost: bare && sum([bare, ...[...ignored].sort()]) };
}
const filled = (dir) => io.readdir(dir).then((l) => l.length > 0, (e) => e.code !== "ENOENT");
// A `git am` that stopped counts here too: with its folder the patches that weren't put in yet would go.
const midwayAt = async (gitDir) => (await midway(gitDir))?.what ?? (await io.lstat(path.join(gitDir, "rebase-apply")).then(() => "am", () => null));

// Commits that go for good with this checkout's own git folder: made while no branch was checked out, or named under refs/worktree, and in no
// branch by now. HEAD's own list of where it stood is all that still names the first. When a branch was taken away, that was somebody's wish.
const NOWHERE = ["--not", "--branches", "--remotes"];
async function looseOf(ask, gitDir) {
  const text = await io.readFile(path.join(gitDir, "logs/HEAD"), "utf8").catch((e) => { if (e.code === "ENOENT") return ""; throw e; });
  const ids = [];
  let some = [];
  for (const l of text.split("\n")) {
    const [, id, said] = /^[0-9a-f]+ ([0-9a-f]+) [^\t]*\t(.*)$/.exec(l) ?? [], from = /^checkout: moving from (\S+) to /.exec(said ?? "")?.[1];
    if (from) { if (/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(from)) ids.push(...some); some = []; } // git names the commit it leaves only when there's no branch
    else if (/^commit \(amend\)/.test(said ?? "")) some.splice(-1, 1, id);
    else if (/^(commit|cherry-pick|revert|am|merge|pull)\b/.test(said ?? "")) some.push(id);
  }
  if (some.length && !(await io.readFile(path.join(gitDir, "HEAD"), "utf8")).startsWith("ref:")) ids.push(...some);
  return (await ask(["rev-list", "--ignore-missing", ...new Set(ids), "--glob=refs/worktree/*", ...NOWHERE])).split("\n").filter(Boolean);
}

// --- what lies in it, by the disk ---

// Whether a repo of its own lies anywhere in the folder, or another disk is mounted there: git would empty all of it, and says nothing. Looked for on the
// disk, for git names of what it ignores only the folder at the top. A link isn't gone into, and git doesn't either. Also true when it can't be told,
// as with a folder nobody may read. "late": not through in time, so nobody knows: it stands in the way as well, and may be asked again.
const OWN = [".git", ".hg", ".jj", ".sl"], MOUNTS = process.platform === "darwin" ? ["/sbin/mount", []] : ["/bin/cat", ["/proc/self/mounts"]];
export async function inside(folder, within = DISK) {
  const at = await io.realpath(folder).catch(() => null); // find goes into no link, and git empties what this one leads to
  if (!at) return true;
  if (within <= 0) return "late";
  const from = performance.now(), over = () => performance.now() - from >= within, env = { PATH: "/usr/bin:/bin", LC_ALL: "C" }, all = { env, cwd: "/", within };
  const [r, m] = await Promise.all([read("/usr/bin/find", [at, "-xdev", "-mindepth", "1", "(", ...OWN.flatMap((n) => ["-iname", n, "-o"]), "-name", "HEAD", ")", "-print0"], all), read(...MOUNTS, all)]);
  if ((r.code === null || m.code === null) && over()) return "late";
  // What went while it was read says "No such file".
  if (r.code === null || m.code !== 0 || (r.code !== 0 && !(r.stderr && r.stderr.trim().split("\n").every((l) => l.endsWith("No such file or directory"))))) return true;
  const mounts = m.stdout.split("\n").map((l) => (process.platform === "darwin" ? / on (\/.*) \([^()]*\)$/.exec(l)?.[1] : l.split(" ")[1]?.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))))).filter(Boolean);
  if (mounts.some((p) => same(p, at) || holds(at, p))) return true;
  for (const p of words(r.stdout)) {
    if (path.basename(p) !== "HEAD") { if (path.dirname(p) !== at || path.basename(p).toLowerCase() !== ".git") return true; continue; } // its own .git is a file that leads to its git folder
    const there = await Promise.all(["objects", "refs"].map((n) => io.lstat(path.join(path.dirname(p), n)).then(() => true, () => false)));
    if (there.every(Boolean)) return true; // a git folder by another name, or a bare repo
    if (over()) return "late";
  }
  return false;
}

// Changed files that git status calls clean, because of `update-index --assume-unchanged` or `--skip-worktree`.
async function hiddenOf(ask, at) {
  const flagged = words(await ask(["ls-files", "-v", "-z"])).filter((l) => /^[a-zS] /.test(l)).map((l) => l.slice(2));
  const there = [];
  for (const p of flagged) if (p.includes("\ufffd") || (await io.lstat(path.join(at, p)).then(() => true, () => false))) there.push(p);
  if (there.length > HIDDEN) return there;
  const out = [];
  for (let i = 0; i < there.length; i += PIECE) {
    const some = there.slice(i, i + PIECE), ids = new Map(words(await ask(["ls-files", "-s", "-z", "--", ...some.map((p) => `:(top,literal)${p}`)])).map((l) => [l.slice(l.indexOf("\t") + 1), l.split(" ")[1]]));
    const now = await ask(["hash-object", "--", ...some]).then((t) => t.split("\n"), () => []);
    out.push(...some.filter((p, n) => !now[n] || ids.get(p) !== now[n]));
  }
  return out;
}

// The names of what's ignored, secrets first: the first ten.
export const ignoredNames = (list) => [...list].sort((a, b) => Number(isSecretName(b)) - Number(isSecretName(a))).slice(0, NAMES);

// Whether another checkout lies in this one, seen by the lists of worktrees: with the folder it would go too.
export const carries = (at, others) => others.some((o) => !same(o, at) && holds(at, o));

// --- who is in it ---

const realOf = (p) => io.realpath(p).catch(() => p);
// Every live session of this Mac's engine, on a connection of its own: [{ id, made, folders }]: where it was started and where the program in front stands, by their real paths. []: no engine runs.
// null: one runs and doesn't answer, so nobody can say.
export async function sessionsOf(socket, within = HEARS) {
  if (!socket) return [];
  const there = await new Promise((r) => { const s = net.connect(socket), t = setTimeout(() => { s.destroy(); r(null); }, within); s.once("connect", () => { clearTimeout(t); s.destroy(); r(true); }).once("error", (e) => { clearTimeout(t); r(e.code === "ENOENT" || e.code === "ECONNREFUSED" ? false : null); }); });
  if (there === false) return [];
  if (there === null) return null;
  const wire = new Wire(socket);
  let t;
  try {
    const late = new Promise((_, no) => { t = setTimeout(no, within, new Error("late")); }), list = await Promise.race([(async () => (await (await wire.connect()).call("events.subscribe", {}))?.terminals)(), late]);
    if (!Array.isArray(list)) return null;
    return await Promise.all(list.filter((x) => x?.state === "live" && typeof x.address === "string" && !x.address.includes("/")).map(async (x) => ({ id: x.address, made: x.created_ms ?? null, folders: await Promise.all([...new Set([x.foreground?.cwd, x.cwd])].filter(Boolean).map(realOf)) })));
  } catch { return null; } finally { clearTimeout(t); wire.close(); }
}
// Those in the worktree at `at`, with either of their folders. all: every checkout known: a folder counts for the deepest one it lies in.
export const sessionsIn = (sessions, at, all = []) => sessions.filter((s) => s.folders.some((f) => holds(at, f) && !all.some((o) => !same(o, at) && holds(at, o) && holds(o, f))));
