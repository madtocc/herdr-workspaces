// Open a file (ws-open): which folders it searches, and what its rows say. Pure: it imports only
// ./filesfacts.js (a byte copy of ws-files'), so `node` can test it.
import { relFromRoot, normalizePath, LIST_CAP, grouped } from "./filesfacts.js";

// The folder a terminal's cwd stands for, asked on its machine. Prints "git\n<top level>" in a repo,
// "home" for the home folder or / (too big to list; never a root), else "dir\n<the folder>".
export const ROOT_SH = `cd "$1" 2>/dev/null || exit 3
t=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$t" ] && { printf 'git\\n%s' "$t"; exit 0; }
here=$(pwd -P); h=$(cd ~ 2>/dev/null && pwd -P)
# Git's sh on Windows: "C:/x", as git and Herdr write it, not "/c/x".
if command -v cygpath >/dev/null 2>&1; then here=$(cygpath -m "$here"); h=$(cygpath -m "$h"); fi
if [ "$here" = / ] || [ "$here" = "$h" ]; then printf home; else printf 'dir\\n%s' "$here"; fi`;

// ROOT_SH's answer: { kind: "git" | "dir" | "home", path } or null (no answer, or the folder is gone).
export function parseRoot(stdout, code = 0) {
  if (code !== 0) return null;
  const [kind = "", path = ""] = String(stdout ?? "").split("\n");
  if (kind === "home") return { kind: "home", path: null };
  if ((kind === "git" || kind === "dir") && path.trim()) return { kind, path: slashed(path.trim()) };
  return null;
}

// A path with "/" between its parts whatever wrote it (Windows' "C:\\x" too), so paths compare.
export const slashed = (p) => normalizePath(String(p ?? "").replace(/\\/g, "/"));
const inside = (path, root) => path !== root && relFromRoot(root, path) !== null;
// The deepest root a path is under (a repo inside a repo is its own), or null.
function rootOf(path, roots) {
  let best = null;
  for (const r of roots ?? []) {
    const rel = relFromRoot(r.path, path);
    if (rel && (!best || r.path.length > best.path.length)) best = r;
  }
  return best;
}
const tail = (p, n) => p.split("/").filter(Boolean).slice(-n).join("/");

// The folders to search, from what each terminal of the space stands for ({ kind, path, focused }):
// each once; a plain folder inside a plain folder counts once (the outer one lists it). A repo stays
// its own root inside anything: git leaves it out of an outer repo's list, and a plain folder around
// it is listed around it (innerRoots, PLAIN_SH), so its ignored files don't fill the outer list. The focused terminal's comes first,
// then by name. Each: { path, git, name, first }. name: the folder's name, with its parent when two
// share one.
export function pickRoots(found) {
  const seen = new Map();
  for (const f of found ?? []) {
    if (!f || (f.kind !== "git" && f.kind !== "dir") || !f.path) continue;
    const had = seen.get(f.path);
    seen.set(f.path, { path: f.path, git: f.kind === "git", first: Boolean(f.focused || had?.first) });
  }
  const all = [...seen.values()];
  const kept = all.filter((r) => r.git || !all.some((o) => o !== r && !o.git && inside(r.path, o.path)));
  // A folder dropped for an outer one hands it the focus.
  for (const r of all) if (r.first && !kept.includes(r)) { const o = kept.find((k) => inside(r.path, k.path)); if (o) o.first = true; }
  if (kept.filter((r) => r.first).length > 1) { let one = false; for (const r of kept) { if (r.first && one) r.first = false; else if (r.first) one = true; } }
  const base = (p) => tail(p, 1) || p;
  for (const r of kept) {
    const twin = kept.some((o) => o !== r && base(o.path) === base(r.path));
    r.name = twin ? tail(r.path, 2) : base(r.path);
  }
  return kept.sort((a, b) => Number(b.first) - Number(a.first) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// The roots inside a plain folder root, as paths under it ("herdr-core"), for PLAIN_SH to leave out.
export function innerRoots(root, roots) {
  return (roots ?? []).filter((o) => o !== root && inside(o.path, root.path)).map((o) => relFromRoot(root.path, o.path));
}
// A plain folder's names without the repos inside it: find, as LIST_ALL_SH's (no dot folders or
// node_modules), pruning each inner root. $1 the folder, $2 the most lines, then find's arguments.
export const PLAIN_SH = `cd "$1" || exit 1
n=$2; shift 2
find . -mindepth 1 \\( -name '.*' -o -name node_modules "$@" \\) -prune -o ! -type d -print | head -n "$n"; true`;
// find's arguments for PLAIN_SH: one "-o -path ./<rel>" per inner root.
export function findArgs(rels) {
  return (rels ?? []).flatMap((rel) => ["-o", "-path", `./${rel}`]);
}

// Every root's listing failed (a timeout, a machine that didn't list): { title, why } with the first error.
export function listFailed(roots, lists) {
  const ls = (roots ?? []).map((r) => lists?.get?.(r.path));
  if (!ls.length || ls.some((l) => !l || l.paths || l.busy || !l.error)) return null;
  const names = roots.map((r) => r.name).join(", ");
  return { title: `Couldn't list ${names}`, why: String(ls[0].error).split("\n")[0] };
}

// Why there's nothing to search, in words: { title, why }.
export function noFolder({ space = true, terminals = 0, home = 0, failed = 0, machine = null } = {}) {
  const title = "No folder to search here";
  if (!space) return { title, why: "No space is shown. Pick a space, or start one with +." };
  if (!terminals) return { title, why: "This space has no terminal in a folder yet. cd into one, or pick a space that has one." };
  if (failed && !home) return { title, why: machine ? `${machine} didn't list its folders. Open Files there to see why.` : "Its terminals' folders couldn't be read. Open Files to see why." };
  return { title, why: "This space's terminals are in your home folder, which is too big to list. cd into a project, or pick a space that has one." };
}

// The searchable list from each root's listing: [{ path (what's matched and shown: "<root name>/<rel>"
// with more than one root, else rel), rel, root, low, first }].
export function buildItems(roots, lists) {
  const many = (roots ?? []).length > 1, out = [];
  for (const r of roots ?? []) {
    const l = lists?.get?.(r.path);
    if (!l?.paths) continue;
    // A repo inside this one is listed by git as one entry (its folder): it's searched as its own root.
    const nested = new Set(roots.map((o) => (o === r ? null : relFromRoot(r.path, o.path))).filter(Boolean));
    for (const rel of l.paths) {
      if (nested.has(rel) || [...nested].some((n) => rel.startsWith(`${n}/`))) continue;
      const path = many ? `${r.name}/${rel}` : rel;
      out.push({ path, rel, root: r.path, low: path.toLowerCase(), nameAt: path.lastIndexOf("/") + 1, first: r.first });
    }
  }
  return out;
}

// A row's name and folder from its shown path, with the matched letters of each:
// { name, dir, nameHits, dirHits } (hits as indexes into name and dir).
export function splitRow(path, hits = []) {
  const p = String(path ?? ""), at = p.lastIndexOf("/") + 1;
  return {
    name: p.slice(at), dir: p.slice(0, at),
    nameHits: hits.filter((i) => i >= at).map((i) => i - at),
    dirHits: hits.filter((i) => i < at),
  };
}

// A folder cut from the left to `max` characters ("…/ws-files/"), at a slash where it can, keeping a
// root's name in front when there's more than one root ("herdr-core/…/src/"). Returns { text, hits }
// with the folder's matched letters (indexes into dir) moved to where they are in text.
export function cutDir(dir, max, hits = [], keepHead = "") {
  const d = String(dir ?? "");
  if (d.length <= max) return { text: d, hits: [...hits] };
  // The root's name only when there's room for some of the rest after it.
  const h = keepHead && d.startsWith(keepHead) && keepHead.length + 6 <= max ? keepHead.length : 0;
  let cut = d.length - Math.max(4, max - h - 2);
  const slash = d.indexOf("/", cut);
  if (slash >= 0 && slash < d.length - 1) cut = slash + 1;
  cut = Math.max(cut, h);
  const moved = hits.map((i) => (i < h ? i : i >= cut ? i - cut + h + 2 : -1)).filter((i) => i >= 0);
  return { text: `${d.slice(0, h)}…/${d.slice(cut)}`, hits: moved };
}

// git status --porcelain=v1 -z: relative path -> "M" (changed) or "+" (new: untracked or added).
// Deleted files and conflicts aren't files to open or are told by Changes; a rename's old name is gone.
export function parseStatus(stdout) {
  const marks = new Map();
  const parts = String(stdout ?? "").split("\0");
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    const xy = e.slice(0, 2), path = e.slice(3);
    if (xy[0] === "R" || xy[0] === "C") i++; // the old name follows
    if (xy.includes("D") || xy.includes("U") || path.endsWith("/")) continue;
    marks.set(path, xy === "??" || xy.includes("A") ? "+" : "M");
  }
  return marks;
}

// The empty box's rows. Recently opened files under the roots (the deepest root a file is under),
// newest first, each once, at most `max`. Not checked against the listing: Files opens hidden and
// ignored files too, and says itself when a file has gone. recent: shared "workspaces.files.recent".
// on: the space's machine.
export function recentRows(recent, roots, lists, on = null, max = 20) {
  const out = [], seen = new Set(), many = (roots ?? []).length > 1;
  for (const e of Array.isArray(recent) ? recent : []) {
    if (!e || typeof e.path !== "string" || (e.on ?? null) !== (on ?? null)) continue;
    const path = slashed(e.path), r = rootOf(path, roots);
    if (!r) continue;
    const rel = relFromRoot(r.path, path);
    const key = `${r.path}\0${rel}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ path: many ? `${r.name}/${rel}` : rel, rel, root: r.path, first: r.first, hits: [] });
    if (out.length >= max) break;
  }
  return out;
}

// When nothing was opened yet: the changed files (M / new), the focused terminal's root first, then by
// path. marks: root path -> Map(rel -> mark).
export function changedRows(roots, marks, max = 50) {
  const out = [], many = (roots ?? []).length > 1;
  for (const r of roots ?? []) {
    const m = marks?.get?.(r.path);
    if (!m) continue;
    for (const rel of [...m.keys()].sort()) out.push({ path: many ? `${r.name}/${rel}` : rel, rel, root: r.path, first: r.first, hits: [] });
  }
  return out.slice(0, max);
}

// The foot line, only when a listing was cut at the cap.
export function cutLine(roots, lists, cap = LIST_CAP) {
  const cut = (roots ?? []).filter((r) => lists?.get?.(r.path)?.cut);
  if (!cut.length) return null;
  if ((roots ?? []).length === 1) return `Searched the first ${grouped(cap)} files`;
  return `Searched the first ${grouped(cap)} files of ${cut.map((r) => r.name).join(", ")}`;
}

// A pasted path that starts with one of the roots ("/abs/repo/src/a.js", "~/repo/src/a.js"): the part
// under it, so it matches; anything else as typed.
export function underRoot(query, roots, home = "") {
  let q = String(query ?? "").trim();
  if (q.startsWith("~/") && home) q = `${home.replace(/\/+$/, "")}/${q.slice(2)}`;
  if (/^[A-Za-z]:[\\/]/.test(q)) q = slashed(q); // a Windows path
  else if (!q.startsWith("/")) return q;
  const r = rootOf(q, roots);
  if (!r) return query;
  const rel = relFromRoot(r.path, q);
  return roots.length > 1 ? `${r.name}/${rel}` : rel;
}
