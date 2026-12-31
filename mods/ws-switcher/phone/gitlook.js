// How a checkout stands for Commit, Push, Pull and Open a pull request on a phone: read in the process that reads changes (changesread.js), with git in
// its box, so nothing is written or fetched here. Which counts there are and when a button counts is said by the window's own rules
// (syncfacts.js, prcreatefacts.js); what the person agrees to by gitsteps.js, which looks at the same once more before it does it.

import fs from "node:fs";
import { readSync, hasOrigin } from "../sync.js";
import { unpushedBy, pullOffered } from "../syncfacts.js";
import { clean } from "../mergefacts.js";
import { canOpenPr, okBranch, prefill } from "../prcreatefacts.js";
import { readBranch } from "../prprompt.js";
import { STATUS_ARGS } from "./git.js";
import { filesOf, midway, midwayStops, seenCommit, seenPush } from "./gitsteps.js";
import { inside, isDark, holds, same } from "./fence.js";
import { isSecretName } from "./secret.js";

const FILES = 1000, BASES = 50, COMMITS = 50;
const no = (word) => Object.assign(new Error(word), { word });

// git.js as sync.js and prprompt.js run a git. It only ever reads: the box lets it do nothing else.
const execIn = (git, repo) => async (_file, args, { timeout } = {}) => {
  const r = await git.run(repo, args, { within: timeout });
  return { code: r.code ?? -1, stdout: r.out.toString("utf8"), stderr: r.err };
};
// Whether all of a repo's folder is this workspace's (as remotes.js whole()). Only the Mac does something in any other one.
const whole = (ground, repo) => !repo.why && !repo.only && !repo.off.length && [repo.top, repo.git, repo.common].every((d) => inside(ground, d) && !isDark(ground, d)) && !ground.dark.some((d) => holds(repo.top, d));
// When origin was last heard, by git's own note of a fetch: ms, or null.
function fetchedAt(repo) {
  const all = [repo.git, repo.common].map((d) => { try { return fs.statSync(`${d}/FETCH_HEAD`).mtimeMs; } catch { return 0; } });
  return Math.round(Math.max(...all)) || null;
}

// { state: "gone" | "no_repo" }, or what git says of the checkout. mac: only the Mac may do something here, and then its name and branch are all that's said:
// what git counts there may be another workspace's. s: sync.js readSync(). count: of all that isn't
// committed, files: the first thousand of it, those that look like secrets before all others. over: commits its base lacks.
async function read(git, ground, key, { files: named = true } = {}) {
  const place = ground.places.find((p) => p.key === key);
  if (!place) throw no("not_there");
  if (place.gone) return { state: "gone" };
  const repo = await git.repoOf(ground, place.at);
  if (!repo) return { state: "no_repo" };
  const name = (ground.places.find((p) => p.key === place.of) ?? place).name;
  if (!(whole(ground, repo) && same(repo.top, place.at))) return { name, mac: true, s: { branch: repo.branch ?? null }, files: [], count: 0 };
  const exec = execIn(git, repo), at = { root: repo.top }, origin = await hasOrigin(exec, at), s = await readSync(exec, at, origin);
  if (!s) throw no("failed");
  const r = await git.run(repo, STATUS_ARGS);
  if (r.code !== 0 || r.cut) throw no("failed");
  const found = filesOf(r.out), said = {}, mine = new Set(await git.ours(repo, found.map((f) => f.path), said));
  if (said.late) throw no("failed");
  const all = found.filter((f) => mine.has(f.path)); // a worktree of another repo in this one goes, as filesOf() leaves out a repo
  const over = s.branch && s.base ? await exec("git", ["rev-list", "--count", `refs/remotes/origin/${s.base}..HEAD`]) : null;
  const rows = named ? all.map(({ path, letter }) => ({ path, letter, ...(isSecretName(path) && { secret: true }) })).sort((a, b) => Boolean(b.secret) - Boolean(a.secret) || (a.path < b.path ? -1 : 1)) : [];
  return { name, top: repo.top, git: repo.git, common: repo.common, s, origin, over: over?.code === 0 ? Number(over.stdout) || 0 : 0, midway: await midway(repo.git), fetched: fetchedAt(repo),
    files: rows.slice(0, FILES), count: all.length, conflicts: all.some((f) => f.letter === "U"), seen: { commit: seenCommit({ ...s, files: all }), push: seenPush(s) }, exec };
}
export async function gitLook(git, ground, { place }) {
  const { exec: _, ...r } = await read(git, ground, place);
  return r;
}

// What can be done there, and if not, why in a word. pr: the branch's newest pull request (prcreatefacts.js newestPr), null: none is known. An unknown one is no
// reason to hold Open back: it's asked for again before the page and before the deed. github: whether origin is there.
export function canOf(r, pr = null, github = true) {
  const { s } = r, why = {}, say = (what, word) => { if (word) why[what] = word; };
  const all = r.mac ? "mac" : s.branch ? null : "branch";
  say("commit", r.mac ? "mac" : midwayStops(r.midway) ? "midway" : all ?? (r.conflicts ? "conflicts" : r.count || r.midway === "merge" ? null : "none"));
  say("push", all ?? (unpushedBy(s, r.origin) ? (s.unpushed > 0 ? null : "none") : "origin"));
  say("pull", all ?? (pullOffered(s) ? null : "none"));
  say("open", all ?? (s.isDefault ? "main" : pr?.state === "OPEN" ? "open" : !r.origin || !github ? "origin" : canOpenPr({ branch: s.branch, base: s.base, ahead: r.over, pr, head: s.head, known: true }) ? null : "none"));
  return { can: Object.fromEntries(["commit", "push", "pull", "open"].map((k) => [k, !why[k]])), ...(Object.keys(why).length && { why }) };
}

// What a pull request of the branch would begin with. home: for how the workspace writes its titles.
export async function prBefore(git, ground, { place, home }) {
  const { exec, ...r } = await read(git, ground, place, { files: false });
  if (r.state || r.mac || !r.s.branch) return r;
  const { s, top } = r, baseRef = s.base ? `refs/remotes/origin/${s.base}` : null, file = async (f) => { try { return await fs.promises.readFile(f, "utf8"); } catch { return null; } };
  const [b, refs, more] = await Promise.all([
    readBranch({ exec, read: file }, { root: top, baseRef, workspace: ground.ws, home }),
    exec("git", ["for-each-ref", "--sort=-committerdate", `--count=${BASES + 2}`, "--format=%(refname:strip=3)", "refs/remotes/origin"]),
    s.onOrigin ? exec("git", ["rev-list", "--count", `HEAD..refs/remotes/origin/${s.branch}`]) : null,
  ]);
  const bases = (refs.code === 0 ? refs.stdout.split("\n") : []).filter((x) => x !== "HEAD" && x !== s.branch && okBranch(x)), fill = prefill({ commits: b.commits, branch: s.branch, conventional: b.cc.on });
  // The main one is there even when fifty others are newer.
  return { ...r, behind: more?.code === 0 ? Number(more.stdout) || 0 : 0, bases: [...new Set([...bases.slice(0, BASES), ...(s.base && s.base !== s.branch ? [s.base] : [])])], commits: b.commits.map((c) => clean(c.subject, 300)), more: b.commits.length >= COMMITS, title: clean(fill.title, 256), text: fill.body, cc: b.cc };
}
