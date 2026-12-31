// How one worktree stands, and who is in it: what a phone's list of them says, and what's looked at again right before one is
// brought up to date or taken away. The worker asks through git's box (git.js), a long step without it, so whoever calls gives
// git(args) → { code, out }, out as text. Nothing here writes.
//
// What would be lost is counted by more than git status: a changed file that git was told not to look at isn't in there, and
// git takes it away without a word. The commits of a repo that lies in a worktree are in no list of this one's, so such a
// worktree is only for the Mac (nested).

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { unpushedArgs } from "../mergefacts.js";
import { STATUS, midway, parseStatus } from "./gitwords.js";
import { holds, same } from "./fence.js";
import { isSecretName } from "./secret.js";
import { Wire } from "./wire.js";

const HIDDEN = 2000;   // files git was told not to look at that are compared; with more all count as changed
const PIECE = 200;     // names in one command
const NAMES = 10;      // ignored ones that are named
const HEARS = 5000;    // ms the engine has to answer in
const io = fs.promises, words = (text) => String(text ?? "").split("\0").filter(Boolean);
const wrong = (what) => Object.assign(new Error(`git: ${what}`), { word: "failed" });
const sum = (parts) => { const h = crypto.createHash("sha256"); for (const p of parts) h.update(`${p}\0`); return h.digest("hex"); };

// What a look says a press was made over. base: the base's name, not where it stands: a fetch moves that.
export const seenOf = ({ place, branch, head, base }) => sum(["tree", place, branch ?? "-", head ?? "-", base ?? "-"]);

// { head, branch, files: [{ path, letter }], midway, unpushed, loose, nested }. at, gitDir: its folder and its own git folder. merged: the head its
// pull request was merged with, when that commit is here. full: with the commits themselves, what's ignored, and lost.
// Throws when git can't say one of them: what isn't known is never "nothing".
export async function stateOf(git, { at, gitDir, merged = null, full = false }) {
  const ask = async (args) => { const r = await git(args); if (r.code !== 0) throw wrong(args[0]); return r.out; };
  const [status, hidden, mid] = [parseStatus(await ask(STATUS)), await hiddenOf(ask, at), await midway(gitDir)];
  const files = [...status.files.map((f) => ({ path: f.path, letter: f.fresh ? "?" : f.letter })), ...hidden.filter((p) => !status.files.some((f) => f.path === p)).map((p) => ({ path: p, letter: "M" }))];
  const s = { head: status.oid, branch: status.branch, files, midway: mid?.what ?? null, unpushed: 0, loose: 0, nested: status.files.some((f) => f.fresh && f.kind === "repo") || (await filled(path.join(gitDir, "modules"))) };
  if (!s.head) return full ? { ...s, commits: [], ignored: [], lost: null } : s;
  const [, , ...range] = unpushedArgs(merged), free = ["HEAD", "--not", "--branches", "--remotes"];
  if (!full) return { ...s, unpushed: Number(await ask(unpushedArgs(merged))) || 0, loose: s.branch ? 0 : Number(await ask(["rev-list", "--count", ...free])) || 0 };
  const commits = words(await ask(["log", "-z", "--format=%H %s", ...range])).map((l) => ({ id: l.slice(0, l.indexOf(" ")), said: l.slice(l.indexOf(" ") + 1) }));
  const loose = s.branch ? [] : (await ask(["rev-list", ...free])).split("\n").filter(Boolean);
  const ignored = words(await ask(["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"])).map((p) => p.replace(/\/$/, ""));
  const nested = s.nested || (await Promise.all(ignored.map((p) => io.lstat(path.join(at, p, ".git")).then(() => true, () => false)))).some(Boolean);
  const stamps = await Promise.all([...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map(async (f) => { const x = await io.lstat(path.join(at, f.path), { bigint: true }).catch(() => null); return `${f.path}\n${f.letter} ${x ? `${x.size} ${x.mtimeNs}` : "-"}`; }));
  const lost = files.length || commits.length || loose.length ? sum(["lost", s.head, ...stamps, "unpushed", ...commits.map((c) => c.id), "loose", ...loose]) : null;
  return { ...s, nested, unpushed: commits.length, commits, loose: loose.length, ignored, lost };
}
const filled = (dir) => io.readdir(dir).then((l) => l.length > 0, (e) => e.code !== "ENOENT");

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
// Every live session of this Mac's engine, on a connection of its own: [{ id, made, folder }], folder by its real path. []: no engine runs.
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
    const folderOf = (x) => x.foreground?.cwd || x.cwd;
    return await Promise.all(list.filter((x) => x?.state === "live" && typeof x.address === "string" && !x.address.includes("/")).map(async (x) => ({ id: x.address, made: x.created_ms ?? null, folder: folderOf(x) ? await realOf(folderOf(x)) : null })));
  } catch { return null; } finally { clearTimeout(t); wire.close(); }
}
// Those in the worktree at `at`. all: every checkout known: a session counts for the deepest one it stands in.
export const sessionsIn = (sessions, at, all = []) => sessions.filter((s) => s.folder && holds(at, s.folder) && !all.some((o) => !same(o, at) && holds(at, o) && holds(o, s.folder)));
