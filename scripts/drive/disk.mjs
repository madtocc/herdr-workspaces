// The demo workspaces (demo.mjs) written to a folder that's a sandbox's home: the same files, and real git repos with the
// same commits. What a repo calls origin is a bare one beside the home, so nothing here ever reaches GitHub.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { demo } from "./demo.mjs";

const DAY = 86400e3;
export function run(cmd, args, { input, cwd, env } = {}) {
  const r = spawnSync(cmd, args, { input, cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", ...env }, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ").slice(0, 120)}: ${(r.stderr || r.error?.message || "").trim().split("\n")[0]}`);
  return r.stdout;
}
export const put = (path, text, at) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); if (at) utimesSync(path, at / 1000, at / 1000); };
export const bareOf = (remotes, url) => join(remotes, url.replace(/^https:\/\/github\.com\//, ""));

// One repo, from its description: commits by git fast-import, then its branches, origin's, and its worktrees.
function writeRepo(home, remotes, path, r, now) {
  const at = path.replace(/^~/, home), marks = new Map(), when = (c) => `${Math.floor((now - (c.days ?? 1) * DAY) / 1000)} +0000`, out = [];
  r.commits.forEach((c, i) => {
    marks.set(c.id, i + 1);
    const who = `${c.author ?? "Sam"} <sam@hey.dev>`, text = `${c.subject}${c.body ? `\n\n${c.body}` : ""}\n`, [from, ...others] = c.parents ?? (c.after ? [c.after] : []);
    out.push(`commit refs/demo/${c.id}`, `mark :${i + 1}`, `author ${who} ${when(c)}`, `committer ${who} ${when(c)}`, `data ${Buffer.byteLength(text)}`, text, ...(from ? [`from :${marks.get(from)}`] : []), ...others.map((o) => `merge :${marks.get(o)}`));
    for (const [f, t] of Object.entries(c.files ?? {})) out.push(...(t === null ? [`D ${f}`] : [`M 100644 inline ${f}`, `data ${Buffer.byteLength(t)}`, t]));
    out.push("");
  });
  const base = r.base ?? "main", git = (...a) => run("git", ["-C", at, ...a]);
  mkdirSync(at, { recursive: true });
  run("git", ["init", "-q", "-b", base, at]);
  run("git", ["-C", at, "fast-import", "--quiet"], { input: out.join("\n") });
  for (const [b, c] of Object.entries(r.branches ?? {})) git("update-ref", `refs/heads/${b}`, `refs/demo/${c}`);
  if (r.remote) {
    const bare = bareOf(remotes, r.remote);
    if (!existsSync(bare)) { mkdirSync(dirname(bare), { recursive: true }); run("git", ["init", "-q", "--bare", "-b", base, bare]); }
    git("remote", "add", "origin", r.remote);
    for (const [b, c] of Object.entries(r.remotes ?? {})) { git("push", "-q", bare, `refs/demo/${c}:refs/heads/${b}`); git("update-ref", `refs/remotes/origin/${b}`, `refs/demo/${c}`); if (r.branches?.[b]) { git("config", `branch.${b}.remote`, "origin"); git("config", `branch.${b}.merge`, `refs/heads/${b}`); } }
    if (r.remotes?.[base]) git("symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${base}`);
  }
  git("config", "user.name", "Sam"); git("config", "user.email", "sam@hey.dev");
  git("reset", "-q", "--hard", r.head ?? base);
  for (const [p, b] of Object.entries(r.worktrees ?? {})) git("worktree", "add", "-q", p.replace(/^~/, home), b);
  for (const c of r.commits) git("update-ref", "-d", `refs/demo/${c.id}`);
  return git;
}
// The whole demo, where it isn't yet: gives the moment it was written for.
export function writeDemo(home, remotes, now = Date.now()) {
  const d = demo(now);
  for (const [path, r] of Object.entries(d.repos)) writeRepo(home, remotes, path, r, now);
  for (const [path, v] of Object.entries(d.files)) {
    const at = path.replace(/^~/, home);
    if (path.endsWith("/")) mkdirSync(at, { recursive: true });
    else put(at, typeof v === "string" ? v.replaceAll("$HOME", home) : v.text, typeof v === "string" ? now - 3600e3 : v.at);
  }
  // Its pull requests, each at its branch's commit on origin.
  for (const [slug, r] of Object.entries(d.github.repos)) for (const p of r.prs) p.headRefOid = run("git", ["-C", join(remotes, `${slug}.git`), "rev-parse", p.headRefName]).trim();
  return { now, github: d.github };
}
