// What every part of herdr-ws-browser shares: where its files are, writing them whole and 0600,
// whether a process is still there, and who is asking (workspace, agent, terminal).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { workspaceFor, agentName } from "../vault/caller.js";
import { fail, workspaceProblem, checkName, agentFromArgs, daemonNeedle } from "./browserfacts.js";

// ~/.herdr/browser, or HERDR_BROWSER_DIR (tests, and anyone who wants it elsewhere).
export function browserDir() {
  const env = process.env.HERDR_BROWSER_DIR;
  return env ? path.resolve(env) : path.join(os.homedir(), ".herdr", "browser");
}

export const sandboxed = () => !!process.env.HERDR_BROWSER_DIR;

// A folder made 0700 when missing (and put back to 0700 when it isn't).
export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.statSync(dir);
  if ((st.mode & 0o777) !== 0o700) fs.chmodSync(dir, 0o700);
  return dir;
}

export const sessionsDir = () => path.join(browserDir(), "sessions");
export const binDir = () => path.join(browserDir(), "bin");
export const sessionFile = (id, ext) => path.join(sessionsDir(), `${id}.${ext}`);

// A Unix socket's path can't be longer than about 104 bytes (macOS); say so plainly.
export function socketPath(id, ext = "sock") {
  const p = sessionFile(id, ext);
  if (Buffer.byteLength(p) > 100) throw fail("refused", `the session folder's path is too long for a socket (${p.length} characters): set HERDR_BROWSER_DIR to a shorter folder`);
  return p;
}

// Where a workspace's profile lives: ~/.herdr/workspaces/<ws>/browser/<name>.json, or under
// HERDR_BROWSER_DIR/profiles/<ws>/ when that's set, so a test never touches ~/.herdr.
export function profileDir(ws) {
  const p = workspaceProblem(ws);
  if (p) throw fail("refused", p);
  if (sandboxed()) return path.join(browserDir(), "profiles", ws);
  const wsDir = path.join(os.homedir(), ".herdr", "workspaces", ws);
  if (!fs.existsSync(wsDir)) throw fail("not_found", `there's no workspace ${ws} (~/.herdr/workspaces/${ws})`);
  return path.join(wsDir, "browser");
}

// Every workspace's profile folder that exists, as [{ ws, dir }] sorted by workspace: the
// folders under HERDR_BROWSER_DIR/profiles when that's set, else ~/.herdr/workspaces/*/browser.
// A folder whose name isn't a workspace id (.index, a stray file) is left out.
export function allProfileDirs() {
  const root = sandboxed() ? path.join(browserDir(), "profiles") : path.join(os.homedir(), ".herdr", "workspaces");
  let names = [];
  try { names = fs.readdirSync(root); } catch { return []; }
  const out = [];
  for (const ws of names.sort()) {
    if (workspaceProblem(ws)) continue;
    const dir = sandboxed() ? path.join(root, ws) : path.join(root, ws, "browser");
    try { if (fs.statSync(dir).isDirectory()) out.push({ ws, dir }); } catch { /* none */ }
  }
  return out;
}

export function profileFile(ws, name) {
  checkName(name, "profile");
  return path.join(profileDir(ws), `${name}.json`);
}

// Writes a file whole: a 0600 temp file beside it, then a rename over it.
export function writeAtomic(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  const fd = fs.openSync(tmp, "wx", 0o600);
  try {
    fs.writeSync(fd, typeof data === "string" ? Buffer.from(data) : data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function writeJson(file, obj) {
  ensureDir(path.dirname(file));
  writeAtomic(file, JSON.stringify(obj, null, 2) + "\n");
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}

export function removeQuiet(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

export function pidAlive(pid) {
  if (!(pid > 0)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

// The ps to ask: HERDR_BROWSER_PS (tests), else /bin/ps, else the first ps on PATH (NixOS and
// some images have none in /bin).
function psCandidates() {
  if (process.env.HERDR_BROWSER_PS) return [process.env.HERDR_BROWSER_PS];
  return fs.existsSync("/bin/ps") ? ["/bin/ps", "ps"] : ["ps"];
}

// Runs ps with `args` for one pid: its output, "" when ps says there's no such process (exit 1,
// nothing printed), or undefined when no ps could answer (missing, failed, timed out).
function ps(args, pid) {
  for (const bin of psCandidates()) {
    try {
      return execFileSync(bin, [...args, "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();
    } catch (err) {
      if (err.status === 1 && !String(err.stdout || "").trim() && !err.signal) return "";
      // Not found, killed by the timeout, or another failure: try the next one.
    }
  }
  return undefined;
}

// A process's command line and start time, null when it's gone, or { unknown: true } when ps
// couldn't say. The start time tells a reused pid from the process that had it.
export function processInfo(pid) {
  if (!(pid > 0) || process.platform === "win32") return null;
  const out = ps(["-o", "lstart=,command="], pid);
  if (out === undefined) return { unknown: true };
  if (!out) return null;
  // lstart is "Fri Nov 27 10:00:00 2026": five fields.
  const parts = out.split(/\s+/);
  return { started: parts.slice(0, 5).join(" "), command: parts.slice(5).join(" ") };
}

// Whether a live pid runs a command holding `needle`: true, false, or null when ps couldn't say.
export function pidRuns(pid, needle) {
  if (!pidAlive(pid)) return false;
  const info = processInfo(pid);
  if (!info) return false;
  if (info.unknown) return null;
  return info.command.includes(needle);
}

// A workspace profile is one session's at a time (two would overwrite each other's cookies):
// <profile>.lock beside it, made only when there's none (O_EXCL), names the session holding it.
export const lockFileFor = (file) => file.replace(/\.json$/, ".lock");

// The session holding a profile's lock, or null (a lock left by a session that's gone is removed,
// unless readOnly: a look that only lists, such as Settings' every 10 s, never deletes, so it can't
// race an open that just took the lock over). When ps can't say whether its daemon still runs, it
// counts as held.
export function lockHolder(lock, { readOnly = false } = {}) {
  const l = readJson(lock);
  if (!l) {
    let age = Infinity;
    try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { return null; }
    if (age < 5000) return "a session that's starting";
    if (!readOnly) removeQuiet(lock);
    return null;
  }
  let held;
  if (l.pid) held = pidRuns(l.pid, daemonNeedle(l.session)) !== false;
  else held = !!(l.cliPid && pidAlive(l.cliPid) && Date.now() - (l.at || 0) < 60000);
  if (held) return l.session || "another session";
  if (!readOnly) removeQuiet(lock);
  return null;
}

// The process a session belongs to: the nearest agent above this command (a shell an agent runs
// a command in is gone a moment later), told by its program's name or, for one Node or another
// interpreter runs (Pi, an npm Codex), its script's; else the shell that ran it when that's an
// interactive one. null when neither is found: the session then lives by its idle time alone.
export function ownerProcess() {
  if (process.platform === "win32") return null;
  let pid = process.ppid;
  let shell = null;
  for (let i = 0; i < 8 && pid > 1; i++) {
    const line = ps(["-o", "ppid=,lstart=,args="], pid);
    if (!line) break;
    const m = /^(\d+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/.exec(line);
    if (!m) break;
    const name = agentFromArgs(m[3]);
    if (name) return { pid, started: m[2], name };
    const first = path.basename(m[3].split(/\s+/)[0] || "");
    if (!shell && i === 0 && first.startsWith("-")) shell = { pid, started: m[2], name: first.slice(1) };
    pid = Number(m[1]);
  }
  return shell;
}

// Whether the owner a session recorded is still the process with that pid.
export function ownerAlive(owner) {
  if (!owner || !(owner.pid > 0)) return true;
  if (!pidAlive(owner.pid)) return false;
  if (!owner.started) return true;
  const info = processInfo(owner.pid);
  // ps pads a day under 10 with a second space ("Dec  3"): compare with single spaces, as
  // processInfo gives it, or every owner looks gone on the 1st to the 9th of a month.
  return !info || !!info.unknown || info.started === String(owner.started).replace(/\s+/g, " ");
}

let cached = null;

// { ws, agent, terminal }. opts.workspace: --workspace ID.
export function caller(opts = {}) {
  if (cached && !opts.workspace) return cached;
  const ws = opts.workspace || workspaceFor(process.cwd());
  if (ws) {
    const p = workspaceProblem(ws);
    if (p) throw fail("usage", p);
  }
  const c = { ws: ws || null, agent: agentName() || null, terminal: process.env.HC_TERMINAL_ID || null };
  if (!opts.workspace) cached = c;
  return c;
}
