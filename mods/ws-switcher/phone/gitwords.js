// What git says about a repo, taken apart. Only text in and data out, except midway(), which reads git's own small files.
// Names may hold a tab, a quote or a line break, so every output here is asked for with -z.
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";

// The two commands these parsers belong to. --no-renames: a moved file is two rows, as in Changes on the Mac.
export const STATUS = ["status", "--porcelain=v2", "--branch", "-z", "--no-renames", "--untracked-files=all"];
export const PLAIN = ["--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "--no-renames"];
export const NUMBERS = ["diff", "--raw", "--numstat", "-z", "--abbrev=40", ...PLAIN];
export const MOVED = ["diff", "--raw", "-z", "--abbrev=40", "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "-M50%", "-l1000", "--diff-filter=R"];

// Names in one accent form. Compare paths by fence.js' holds(), covers(), same().
export const nfc = (p) => p.normalize("NFC");
// How the paths in repo.paths (git.js) begin that leave a switched-off folder out.
export const LEFT_OUT = ":(top,exclude";
// A file by its name, for behind "--": `*` and `:(…)` in it mean nothing. git puts a letter and its accent together in what
// it's asked, so a name that has them apart in the index needs each such sign in a class, once for each byte it has.
export const named = (p) => (nfc(p) === p ? `:(top,literal)${p}` : `:(top,glob)${[...p].map((c) => (c > "\x7f" ? `[${c}]`.repeat(Buffer.byteLength(c)) : /[*?[\\]/.test(c) ? `\\${c}` : c)).join("")}`);

const NONE = "000000";
export const kindOfMode = (mode) => (mode === "120000" ? "link" : mode === "160000" ? "repo" : null);

// Changes' own letter for a file git status names (ws-changes/main.js, loadCheckout).
export const letter = (xy) => (/U/.test(xy) || xy === "AA" || xy === "DD" ? "U" : /D/.test(xy) ? "D" : xy === "??" || /A/.test(xy) ? "A" : "M");

// STATUS -> { oid, branch, files: [{ path, xy, letter, fresh, kind, staged, dirt, moved }] }. oid null: nothing was ever committed here.
// branch null: none (detached). fresh: git doesn't know it yet. kind: "link", "repo" or null.
// staged: what's to be committed differs from the last commit.
// dirt: a repo in the repo in which something isn't committed. moved: it's at another commit, too, or staged.
export function parseStatus(out) {
  const s = { oid: null, branch: null, files: [] }, parts = String(out ?? "").split("\0");
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.startsWith("# branch.oid ")) s.oid = e.slice(13) === "(initial)" ? null : e.slice(13);
    else if (e.startsWith("# branch.head ")) s.branch = e.slice(14) === "(detached)" ? null : e.slice(14);
    else if (e[0] === "?") {
      // A folder at the end of a name is a repo of its own that git doesn't look into.
      const nested = e.endsWith("/");
      s.files.push({ path: nested ? e.slice(2, -1) : e.slice(2), xy: "??", letter: "A", fresh: true, kind: nested ? "repo" : null, staged: false });
    } else if (e[0] === "1" || e[0] === "2" || e[0] === "u") {
      const f = e.split(" "), at = { 1: 8, 2: 9, u: 10 }[e[0]], xy = f[1].replaceAll(".", " ");
      // The mode on the disk, else the one it had.
      const modes = e[0] === "u" ? [f[6], f[5], f[4], f[3]] : [f[5], f[4], f[3]];
      s.files.push({ path: f.slice(at).join(" "), xy, letter: letter(xy), fresh: false, kind: kindOfMode(modes.find((m) => m !== NONE)), staged: e[0] !== "u" && xy[0] !== " ", dirt: f[2][0] === "S" && /[MU]/.test(f[2].slice(2)), moved: f[2][1] === "C" || xy[0] !== " " });
      if (e[0] === "2") i++; // its old name
    }
  }
  return s;
}

// NUMBERS or MOVED -> Map path -> { path, letter, add, del, binary, kind, modes: [old, new], ids: [old, new], was, counted }.
// counted: git gave numbers for it. Without them a file on the disk may only have been touched.
// letter: A, M, D (T, a file that became a link, is an M). was: the old name, with MOVED only.
// A file named twice (one in conflict) is one, with both numbers.
export function parseRaw(out) {
  const p = String(out ?? "").split("\0"), list = new Map();
  for (let i = 0; i < p.length; i++) {
    if (p[i][0] === ":") {
      const [ma, mb, a, b, k] = p[i].slice(1).split(" "), two = k[0] === "R" || k[0] === "C", was = two ? p[++i] : null, name = p[++i];
      if (name === undefined) break;
      if (k[0] === "U" && list.has(name)) continue;
      list.set(name, { path: name, letter: two || k[0] === "T" || k[0] === "U" ? "M" : k[0], add: 0, del: 0, binary: false, kind: kindOfMode(mb !== NONE ? mb : ma), modes: [ma, mb], ids: [a, b], was, counted: false });
    } else if (p[i]) {
      const [a, d, ...n] = p[i].split("\t");
      let name = n.join("\t");
      if (!name && n.length) { i += 2; name = p[i]; } // a moved one: old and new stand behind
      const f = list.get(name);
      if (!f) continue;
      f.counted = true;
      if (a === "-") f.binary = true;
      else { f.add += Number(a) || 0; f.del += Number(d) || 0; }
    }
  }
  return list;
}

// A small file of git's own, never through a link: its first 4 KB, or null.
async function small(file) {
  let h;
  try {
    h = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!(await h.stat()).isFile()) return null;
    const b = Buffer.alloc(4096), { bytesRead } = await h.read(b, 0, 4096, 0);
    return b.toString("utf8", 0, bytesRead);
  } catch { return null; } finally { await h?.close().catch(() => {}); }
}
const OID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
// A branch's name as git writes it down, or null for a commit or "detached HEAD".
const branchIn = (text) => {
  const b = (text ?? "").split("\n")[0].trim().replace(/^refs\/heads\//, "");
  return !b || b === "detached HEAD" || OID.test(b) || /[\0-\x20\x7f~^:?*[\\]/.test(b) ? null : b;
};
const count = (text) => { const n = Number((text ?? "").trim() || NaN); return Number.isInteger(n) && n >= 0 ? n : undefined; };

// Did git stop halfway? gitDir: the checkout's own (a worktree's lies in .git/worktrees/). null, or
// { what: "rebase" | "merge" | "cherry-pick" | "revert" | "bisect", branch, step, of, heads }.
// branch: the branch's own name while git isn't on it (rebase, bisect), else null.
// heads: the commits a stopped merge brings in. `git am` stopped isn't one of the five: null.
export async function midway(gitDir) {
  const at = (f) => path.join(gitDir, f), is = (f, dir) => lstat(at(f)).then((s) => (dir ? s.isDirectory() : s.isFile()), () => false);
  const heads = ((await small(at("MERGE_HEAD"))) ?? "").split("\n").filter((l) => OID.test(l)), out = (o) => ({ branch: null, heads, ...o });
  for (const [dir, step, of] of [["rebase-merge", "msgnum", "end"], ["rebase-apply", "next", "last"]]) {
    if (!(await is(dir, true)) || (await is(`${dir}/applying`))) continue;
    return out({ what: "rebase", branch: branchIn(await small(at(`${dir}/head-name`))), step: count(await small(at(`${dir}/${step}`))), of: count(await small(at(`${dir}/${of}`))) });
  }
  if (heads.length) return out({ what: "merge" });
  if (await is("CHERRY_PICK_HEAD")) return out({ what: "cherry-pick" });
  if (await is("REVERT_HEAD")) return out({ what: "revert" });
  // Several at once, and this one was committed by hand: only the list of what's left says so.
  const todo = /^(pick|p|revert)\b/m.exec((await small(at("sequencer/todo"))) ?? "");
  if (todo) return out({ what: todo[1] === "revert" ? "revert" : "cherry-pick" });
  if (await is("BISECT_LOG")) return out({ what: "bisect", branch: branchIn(await small(at("BISECT_START"))) });
  return null;
}
