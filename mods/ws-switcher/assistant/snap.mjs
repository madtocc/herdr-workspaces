// The copy of a project that a look in its files (look.mjs) reads: what git keeps at the last commit, and nothing else.
//
// It's made from git's own objects, never from the folder, so what isn't committed can't be in it. Left out: what git ignores
// (also a file that was committed before it was ignored), links, submodules, a file over 1 MB, and names this disk can't hold.
// Files are written as git keeps them: no filter, hook or helper of the repo's settings is run, and nothing is fetched.
// When git can't say what it ignores there's no copy: the look waits for Start.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const LIMITS = { file: 1 << 20, bytes: 100 << 20, files: 20000, list: 64 << 20 };
export class SnapError extends Error {
  // kind: norepo, nocommit, empty (nothing in it can be read), big (more than a look may copy), partial (git doesn't have every
  // file on this computer), git (it's missing, or refused).
  constructor(kind) { super(kind); this.kind = kind; }
}

// The person's own git settings count, because they can say what's ignored. Of the caller's variables none does.
const ENV = () => ({ ...Object.fromEntries(["PATH", "HOME", "XDG_CONFIG_HOME", "USERPROFILE", "SystemRoot", "TMPDIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
  LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "none", GIT_TERMINAL_PROMPT: "0", GIT_NO_REPLACE_OBJECTS: "1" });
const SAFE = ["--no-pager", "-c", "core.fsmonitor=false", "-c", `core.hooksPath=${os.devNull}`, "-c", "core.untrackedCache=false"];

// { code, out } of one git command. More than `max` bytes of answer: big.
function git(args, { cwd, input = "", max = 1 << 20, signal }) {
  return new Promise((done, fail) => {
    const c = spawn("git", [...SAFE, ...args], { cwd, env: ENV(), stdio: ["pipe", "pipe", "ignore"], signal }), got = [];
    let n = 0;
    c.stdout.on("data", (d) => { n += d.length; if (n > max) { c.kill("SIGKILL"); fail(new SnapError("big")); } else got.push(d); });
    c.on("error", (e) => fail(signal?.aborted ? e : new SnapError("git")));
    c.on("close", (code) => done({ code, out: Buffer.concat(got) }));
    c.stdin.on("error", () => {});
    c.stdin.end(input);
  });
}
const oneLine = (r) => r.out.toString("utf8").replace(/\r?\n$/, "");
// Which of these paths git ignores, by the rules of the folder `where` says. 0: some, 1: none, anything else: it can't say.
async function ignored(where, paths, o) {
  if (!paths.length) return [];
  const r = await git([...where, "check-ignore", "--no-index", "-z", "--stdin"], { ...o, input: `${paths.join("\0")}\0`, max: LIMITS.list });
  if (r.code !== 0 && r.code !== 1) throw new SnapError("git");
  return r.out.toString("utf8").split("\0").filter(Boolean);
}
// A path that stays in the copy and is a plain name everywhere: a tree made by hand can hold others.
const plainPath = (p) => !/[\\\ufffd]/.test(p) && p.split("/").every((x) => x && x !== "." && x !== ".." && !/^\.git[. ]*$/i.test(x));

// Copies the project in `folder` (a repo, or a folder inside one) into `dest`, an empty private folder.
// { files: [paths], left: { ignored, links, big, odd } } (counts); throws a SnapError.
export async function snap(folder, dest, { signal, limits: some = {} } = {}) {
  const limits = { ...LIMITS, ...some }, at = { cwd: folder, signal };
  if (!fs.existsSync(folder)) throw new SnapError("norepo");
  const dir = await git(["rev-parse", "--absolute-git-dir"], at);
  if (dir.code !== 0) throw new SnapError("norepo");
  const gitDir = oneLine(dir), prefix = oneLine(await git(["rev-parse", "--show-prefix"], at)), inside = oneLine(await git(["rev-parse", "--is-inside-work-tree"], at)) === "true";
  if ((await git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], at)).code !== 0) throw new SnapError("nocommit");

  const ls = await git(["ls-tree", "-r", "-z", "-l", "--full-tree", "HEAD"], { ...at, max: limits.list });
  if (ls.code !== 0) throw new SnapError("partial");
  const left = { ignored: 0, links: 0, big: 0, odd: 0 }, rules = [], rows = [];
  for (const l of ls.out.toString("utf8").split("\0")) {
    if (!l) continue;
    const m = /^(\d+) (\w+) ([0-9a-f]+) +(\d+|-|BAD)\t([\s\S]*)$/.exec(l);
    if (!m || m[4] === "BAD") throw new SnapError(m ? "partial" : "git"); // BAD: git names it and doesn't have it
    const r = { file: m[2] === "blob" && m[1].startsWith("100"), oid: m[3], size: Number(m[4]), full: m[5] };
    if (r.file && plainPath(r.full) && /(^|\/)\.gitignore$/.test(r.full)) { if (r.size > 1 << 20) throw new SnapError("git"); rules.push(r); }
    if (!r.full.startsWith(prefix)) continue;
    r.path = r.full.slice(prefix.length);
    if (!r.file) left.links++; else if (!plainPath(r.full)) left.odd++; else if (!(r.size <= limits.file)) left.big++; else rows.push(r);
  }

  // What's ignored, asked twice: by the rules in that commit, and by those in the folder now (a line added since counts).
  const out = new Set(), held = fs.mkdtempSync(path.join(path.dirname(dest), "rules-"));
  try {
    if ((await write(rules, held, "full", at)).length !== rules.length) throw new SnapError("git");
    for (const p of await ignored(["--git-dir", gitDir, "--work-tree", held], rows.map((r) => r.full), { ...at, cwd: held })) out.add(p);
  } finally { fs.rmSync(held, { recursive: true, force: true }); }
  if (inside) for (const p of await ignored([], rows.map((r) => r.path), at)) out.add(prefix + p);
  const keep = rows.filter((r) => !out.has(r.full));
  left.ignored = rows.length - keep.length;
  if (keep.length > limits.files || keep.reduce((n, r) => n + r.size, 0) > limits.bytes) throw new SnapError("big");
  const files = await write(keep, dest, "path", at);
  left.odd += keep.length - files.length;
  if (!files.length) throw new SnapError("empty");
  return { files, left };
}

// Writes these files under `to`, by their `key` path, readable only. Two names that are one on this disk: the first stays.
async function write(rows, to, key, o) {
  const done = [];
  for (let i = 0; i < rows.length;) {
    const some = [];
    for (let n = 0; i < rows.length && some.length < 1000 && n < 16 << 20; i++) { some.push(rows[i]); n += rows[i].size; }
    const r = await git(["cat-file", "--batch"], { ...o, input: `${some.map((x) => x.oid).join("\n")}\n`, max: 32 << 20 });
    let at = 0;
    for (const x of some) {
      const nl = r.out.indexOf(10, at), head = nl < 0 ? "" : r.out.subarray(at, nl).toString("latin1");
      if (head !== `${x.oid} blob ${x.size}` || r.out.length < nl + 2 + x.size) throw new SnapError("partial");
      const file = path.join(to, ...x[key].split("/"));
      try { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, r.out.subarray(nl + 1, nl + 1 + x.size), { mode: 0o400, flag: "wx" }); done.push(x[key]); }
      catch (e) { if (!["EEXIST", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EILSEQ", "EINVAL", "ENOENT"].includes(e?.code)) throw e; }
      at = nl + 2 + x.size;
    }
  }
  return done;
}
