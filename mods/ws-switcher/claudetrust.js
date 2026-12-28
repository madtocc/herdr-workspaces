// Claude Code asks "Trust this repository?" in a folder it wasn't told to trust, and waits: a helper started by another agent then
// stands still where nobody looks. In the folders of the person's own workspaces the launcher (bin/herdr-ws-agent) answers it
// beforehand, for helpers only:
//
//   hc get <terminal> --json | node claudetrust.js <index> <claude's settings file> <folder> [claude's arguments...]
//
// A helper's terminal has a parent. Without one, nothing is done.
//
// Only what lies in a workspace's folder counts, by its real path: the folder it starts in and each --add-dir of its arguments. A
// worktree goes by its repo's main folder, as Claude does it, and that one has to lie in a workspace too; so has the git folder of a
// repo that keeps it elsewhere. Never the home folder, and nothing above a workspace's own folder. Trust lets a project's own hooks
// and settings run, so nothing else is ever answered, and where git can't say whose a folder is, neither.
//
// The answer is the entry that Claude itself writes: projects[<folder>].hasTrustDialogAccepted in ~/.claude.json. Every running Claude
// writes that file too, so it's done as they do it: under the same lock (the folder <file>.lock, beside a link and not beside what it
// leads to), read anew, only this one entry changed, and a new file in place of the old one. Whatever is odd (no lock within a second, a file that can't be read), nothing is
// written, and Claude asks as before. Says nothing, and never fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WAITS = 1000; // ms for the lock

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const holds = (dir, p) => p === dir || p.startsWith(dir === "/" ? dir : `${dir}/`);

// The folders of the workspaces, out of the index that the ws-switcher mod keeps: lines of `dir <id> <path> [root]`.
export function foldersIn(index, home = os.homedir()) {
  const own = real(home);
  return index.split("\n").map((l) => l.split("\t")).filter(([kind, , p]) => kind === "dir" && p?.startsWith("/")).map(([, , p]) => real(p)).filter((p) => p && p !== "/" && p !== own);
}
// The folders that Claude's --add-dir names: it takes as many as come before the next option.
export function addDirs(args) {
  const out = [];
  let on = false;
  for (const a of args) {
    if (a === "--") break;
    if (a.startsWith("--add-dir=")) { out.push(a.slice(10)); on = false; } else if (a.startsWith("-")) on = a === "--add-dir";
    else if (on) out.push(a);
  }
  return out;
}
// Whether something called .git is in this folder or one above it.
const inRepo = (at) => { for (let d = at; ; d = path.dirname(d)) { try { fs.lstatSync(path.join(d, ".git")); return true; } catch (e) { if (e.code !== "ENOENT") return true; } if (d === path.dirname(d)) return false; } };
// No GIT_DIR or the like of whoever started this: only the folder says whose it is.
const plainEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
// What Claude goes by for this folder: { place: its repo's main folder, also from a worktree, else the folder itself, needs: the other
// folders that have to be the person's for it }. Null: nobody can tell.
export function placeOf(folder) {
  const at = real(folder);
  if (!at) return null;
  let said;
  try { said = execFileSync("git", ["-C", at, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"], env: plainEnv() }); } catch {
    // No repo, or one that git won't or can't read: another user's, a newer kind, no git here. That one isn't answered for.
    return inRepo(at) ? null : { place: at, needs: [] };
  }
  const [common, top] = said.split("\n").map(real);
  if (!common || !top) return null;
  // A git folder by another name: a bare repo with worktrees, or a submodule's in its parent's .git. Claude goes by the folder that's checked out.
  return path.basename(common) === ".git" ? { place: path.dirname(common), needs: [] } : { place: top, needs: [common] };
}
const trusts = (d, p) => d?.projects?.[p]?.hasTrustDialogAccepted === true;
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const plainObject = (d) => d !== null && typeof d === "object" && !Array.isArray(d);

// Trusts these places in Claude's file. True when all of them are.
export function trust(file, places, { waits = WAITS } = {}) {
  const lock = `${file}.lock`; // beside the path as Claude has it
  file = real(file);
  if (!file) return false; // Claude was never set up here
  const read = () => { const d = JSON.parse(fs.readFileSync(file, "utf8")); if (!plainObject(d) || (d.projects !== undefined && !plainObject(d.projects))) throw new Error("not Claude's"); return d; };
  if (places.every((p) => trusts(read(), p))) return true;
  const until = Date.now() + waits;
  for (;;) {
    // One that a crash left is Claude's to take away.
    try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== "EEXIST" || Date.now() > until) return false; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  const mine = `${path.basename(file)}.tmp.herdr.`, next = path.join(path.dirname(file), `${mine}${process.pid}`);
  try {
    // One that was ended while it wrote left its copy.
    for (const n of fs.readdirSync(path.dirname(file))) if (n.startsWith(mine) && !lives(Number(n.slice(mine.length)))) fs.unlinkSync(path.join(path.dirname(file), n));
    const d = read(), { mode } = fs.statSync(file);
    d.projects ??= {};
    for (const p of places) d.projects[p] = { ...d.projects[p], hasTrustDialogAccepted: true };
    fs.writeFileSync(next, JSON.stringify(d, null, 2), { mode: mode & 0o777, flag: "wx" });
    fs.renameSync(next, file);
    return true;
  } catch (e) { try { fs.unlinkSync(next); } catch {} throw e; } finally { try { fs.rmdirSync(lock); } catch {} }
}

// Those of these folders that lie in a workspace, as Claude goes by them.
export function own(folders, all, home = os.homedir()) {
  const never = real(home), inside = (p) => p !== never && all.some((dir) => holds(dir, p));
  return [...new Set(folders.map(placeOf).filter((it) => it && [it.place, ...it.needs].every(inside)).map((it) => it.place))];
}
// Whether another agent started this terminal, by `hc get --json`.
export const isHelper = (said) => { try { const { parent } = JSON.parse(said); return typeof parent === "string" && parent !== ""; } catch { return false; } };

if (process.argv[1] && import.meta.url === pathToFileURL(real(process.argv[1]) ?? process.argv[1]).href) {
  try {
    const [index, file, folder, ...args] = process.argv.slice(2), helper = isHelper(fs.readFileSync(0, "utf8")), places = !helper ? [] : own([folder, ...addDirs(args).map((d) => path.resolve(folder, d))], foldersIn(fs.readFileSync(index, "utf8")));
    if (places.length) trust(file, places);
  } catch {}
}
