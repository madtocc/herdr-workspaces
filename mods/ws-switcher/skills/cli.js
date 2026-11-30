// herdr-ws-skills: which agents can use which Agent Skills on this Mac, and the writes that
// give a skill to every agent or take it from all of them (Settings > Skills calls it; facts.js
// has the rules).
//
//   herdr-ws-skills list [--repos <dir>...]       every skill, who can use it, what's wrong (JSON)
//   herdr-ws-skills share <name>... | --all [--repo <dir>]   every shown agent can use it after
//   herdr-ws-skills claude-only [--clear] <name>  kept for Claude on purpose (not a gap)
//   herdr-ws-skills fix <problem-id> [--keep <path>]   mend one problem `list` named
//   herdr-ws-skills add <folder>                  a skill folder (it holds SKILL.md) for every agent
//   herdr-ws-skills remove <name>... [--repo <dir>]   no agent has it after (its folder to the Trash)
//   herdr-ws-skills undo                          puts back what the last write changed
//
// Every command prints one JSON object. Writes never delete a real skill folder: it goes to
// ~/.herdr/trash (so undo can bring it back), and on to the system Trash with the next write;
// only links are removed outright. Nothing is
// written through a folder that leads outside your home folder, and each step first checks
// that what's there is what was looked at. The last write's steps are kept in
// ~/.herdr/skills-undo.json for undo; the Claude-only marks in ~/.herdr/skills.json.
// No agent's program is ever run. HERDR_WS_SKILLS_AGENTS=claude,codex,… stands in for the
// installed agents, HERDR_WS_SKILLS_GEMINI=<version>|none for Gemini CLI's, and
// HERDR_WS_SKILLS_TRASH=home keeps trashed folders in ~/.herdr/trash (tests), and
// HERDR_WS_SKILLS_FAIL=<n>,… makes those steps fail (tests of what a failure leaves).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import * as F from "./facts.js";

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const HOME = real(process.env.HOME || os.homedir()) ?? (process.env.HOME || os.homedir());
const HERDR = path.join(HOME, ".herdr");
const UNDO = path.join(HERDR, "skills-undo.json");
const MARKS = path.join(HERDR, "skills.json");
const LOCK = path.join(HERDR, "skills.lock");
const WIN = process.platform === "win32";
const MAX_WALK = 20000;

class Fail extends Error { constructor(msg, extra = {}) { super(msg); this.extra = extra; } }

// --- Reading ----------------------------------------------------------------------------

const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const lstat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
function writeAtomic(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

// Installed: the binary is on PATH or in the usual places. Never run.
function installed() {
  const env = process.env.HERDR_WS_SKILLS_AGENTS;
  if (env != null) return env.split(",").map((s) => s.trim()).filter(Boolean);
  return F.AGENTS.filter((a) => findBin(a.bin)).map((a) => a.id);
}
function findBin(name) {
  const dirs = [...String(process.env.PATH ?? "").split(path.delimiter).filter(Boolean),
    ...F.USUAL_BINS.map((d) => (path.isAbsolute(d) ? d : path.join(HOME, d)))];
  const names = WIN ? [`${name}.exe`, `${name}.cmd`, name] : [name];
  for (const d of dirs) for (const n of names) { const p = path.join(d, n); if (isFile(p)) return p; }
  return null;
}
// Gemini CLI's version from its package.json beside the resolved binary.
function geminiVersion() {
  const env = process.env.HERDR_WS_SKILLS_GEMINI;
  if (env != null) return env;
  const bin = findBin("gemini");
  if (!bin) return "none";
  let d = path.dirname(real(bin) ?? bin);
  for (let i = 0; i < 8 && d !== path.dirname(d); i++, d = path.dirname(d)) {
    const pj = readJson(path.join(d, "package.json"));
    if (pj?.name === "@google/gemini-cli") return String(pj.version ?? "");
    const nm = readJson(path.join(d, "node_modules", "@google", "gemini-cli", "package.json"));
    if (nm?.version) return String(nm.version);
  }
  return null;
}
const hidden = () => F.hiddenOf(readText(path.join(HERDR, "agent-menu.json")) ?? "");
const marks = () => { const m = readJson(MARKS); return Array.isArray(m?.claudeOnly) ? m.claudeOnly.filter((x) => typeof x === "string") : []; };
// npx skills' lock file: $XDG_STATE_HOME/skills/.skill-lock.json, else ~/.agents/.skill-lock.json.
function lockPath() {
  const xdg = process.env.XDG_STATE_HOME;
  return xdg ? path.join(path.resolve(xdg), "skills", ".skill-lock.json") : path.join(HOME, ".agents", ".skill-lock.json");
}
function lockNames() {
  const j = readJson(lockPath());
  return j?.skills && typeof j.skills === "object" ? Object.keys(j.skills) : [];
}
const lockFile = () => { const p = lockPath(); const text = readText(p); return text == null ? null : { path: p, real: real(p) ?? p, text }; };
function offSettings() {
  const off = {};
  off.codex = { entries: F.codexSkillConfig(readText(path.join(HOME, ".codex", "config.toml")) ?? "") };
  const cs = readJson(path.join(HOME, ".claude", "settings.json"));
  off.claude = { names: Object.entries(cs?.skillOverrides ?? {}).filter(([, v]) => v === "off").map(([k]) => k) };
  const ps = readJson(path.join(HOME, ".pi", "agent", "settings.json"));
  off.pi = { paths: (Array.isArray(ps?.skills) ? ps.skills : []).filter((s) => typeof s === "string" && s.startsWith("-"))
    .map((s) => s.slice(1).replace(/^~(?=\/|$)/, HOME)).map((s) => path.resolve(HOME, s)) };
  const ag = readJson(path.join(HOME, ".gemini", "config", "skills.json"));
  off.agy = { names: Array.isArray(ag?.exclude) ? ag.exclude : [] };
  off.grok = { names: F.grokDisabled(readText(path.join(HOME, ".grok", "config.toml")) ?? "") };
  const oc = readJson(path.join(HOME, ".config", "opencode", "opencode.json"));
  const perm = oc?.permission?.skill;
  off.opencode = { names: perm && typeof perm === "object" ? Object.entries(perm).filter(([, v]) => v === "deny").map(([k]) => k) : [] };
  return off;
}

// A skill folder's facts: its description, and SKILL.md files deeper inside (under backups/ apart).
function folderInfo(dir) {
  const info = { description: F.description(readText(path.join(dir, "SKILL.md")) ?? ""), backups: 0, nested: 0, backupsDir: path.join(dir, "backups") };
  let seen = 0;
  const walk = (d, depth, inBackups) => {
    if (depth > 8 || seen > MAX_WALK) return;
    let items; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      seen++;
      if (it.name === ".git" || it.name === "node_modules") continue;
      const p = path.join(d, it.name);
      if (it.isDirectory()) walk(p, depth + 1, inBackups || (depth === 0 && it.name === "backups"));
      else if (it.name === "SKILL.md" && depth > 0) { if (inBackups) info.backups++; else info.nested++; }
    }
  };
  walk(dir, 0, false);
  return info;
}
// The content of a folder as one hash (names and bytes; a link by the real path it reads). A
// copy with its own .git history, or one that can't be read whole, never counts as equal.
function folderHash(dir) {
  const h = crypto.createHash("sha1");
  const files = [];
  let seen = 0, odd = null;
  const walk = (d, rel) => {
    if (seen > MAX_WALK || odd) return;
    let items; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { odd = "unreadable"; return; }
    for (const it of items) {
      seen++;
      if (it.name === ".DS_Store") continue;
      if (it.name === ".git") { odd = "git"; return; }
      const p = path.join(d, it.name), r = rel ? `${rel}/${it.name}` : it.name;
      if (it.isSymbolicLink()) files.push([r, `link:${real(p) ?? fs.readlinkSync(p)}`]);
      else if (it.isDirectory()) walk(p, r);
      else files.push([r, p]);
    }
  };
  walk(dir, "");
  if (odd || seen > MAX_WALK) return `${odd ?? "big"}:${dir}`; // can't tell: not "equal"
  files.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  try {
    for (const [r, p] of files) {
      h.update(r + "\0");
      h.update(p.startsWith("link:") ? p : fs.readFileSync(p));
      h.update("\0");
    }
  } catch { return `unreadable:${dir}`; }
  return h.digest("hex");
}

// Every entry of a scope's agent folders (mac: HOME, repo: a repo folder).
function scan(scope, root, opts = {}) {
  const entries = [], broken = [], other = [], dirReal = {};
  for (const f of F.folders(scope)) {
    const dir = path.join(root, f.rel);
    const dr = real(dir);
    if (dr) dirReal[dir] = dr;
    for (const name of list(dir).sort()) {
      if (name.startsWith(".")) continue;
      const p = path.join(dir, name);
      const st = lstat(p);
      if (!st) continue;
      if (st.isSymbolicLink()) {
        const target = fs.readlinkSync(p);
        const abs = path.resolve(dir, target);
        const r = real(p);
        if (!r) { broken.push({ name, path: p, rel: f.rel, group: f.group, target }); continue; }
        if (isDir(r) && isFile(path.join(r, "SKILL.md"))) entries.push({ name, path: p, rel: f.rel, group: f.group, link: true, target, abs, real: r });
        else other.push({ name, path: p });
      } else if (st.isDirectory() && isFile(path.join(p, "SKILL.md"))) {
        entries.push({ name, path: p, rel: f.rel, group: f.group, link: false, target: null, abs: null, real: real(p) ?? p });
      } else other.push({ name, path: p });
    }
  }
  const info = {};
  for (const e of entries) if (!info[e.real]) info[e.real] = folderInfo(e.real);
  // Hashes only where one name has several real folders.
  const byName = {};
  for (const e of entries) (byName[e.name] ??= new Set()).add(e.real);
  for (const set of Object.values(byName)) if (set.size > 1) for (const r of set) info[r].hash = folderHash(r);
  return {
    scope, root, home: HOME, entries, broken, other, dirReal, info,
    readOnly: scope === "mac" ? readOnlyRows() : [],
    lock: scope === "mac" ? lockNames() : [],
    claudeOnly: scope === "mac" ? marks() : [],
    off: scope === "mac" ? offSettings() : {},
    shown: opts.shown ?? F.shown(installed(), hidden()),
  };
}

// Plugins and built-ins, read-only.
function readOnlyRows() {
  const rows = new Map();
  const add = (key, row) => {
    const had = rows.get(key);
    if (had) { for (const a of row.agents) if (!had.agents.includes(a)) had.agents.push(a); return; }
    rows.set(key, row);
  };
  const skillsIn = (dir) => list(dir).filter((n) => !n.startsWith(".") && isFile(path.join(dir, n, "SKILL.md"))).sort();
  const desc = (d) => F.description(readText(path.join(d, "SKILL.md")) ?? "");
  // Claude plugins (Grok loads them too, from the same list).
  const ip = readJson(path.join(HOME, ".claude", "plugins", "installed_plugins.json"));
  const seen = new Set();
  for (const [key, installs] of Object.entries(ip?.plugins ?? {})) {
    const plugin = key.split("@")[0];
    for (const i of Array.isArray(installs) ? installs : []) {
      const at = typeof i?.installPath === "string" ? i.installPath : null;
      if (!at || seen.has(at)) continue;
      seen.add(at);
      for (const n of skillsIn(path.join(at, "skills"))) {
        const folder = path.join(at, "skills", n);
        add(`plugin:${plugin}:${n}`, { name: `${plugin}:${n}`, folder, source: "plugin", agents: ["claude", "grok"], description: desc(folder) });
      }
    }
  }
  // Codex plugins: the newest version folder of each.
  const cc = path.join(HOME, ".codex", "plugins", "cache");
  for (const mkt of list(cc)) for (const plugin of list(path.join(cc, mkt))) {
    const vers = list(path.join(cc, mkt, plugin)).filter((v) => !v.startsWith(".")).sort(byVersion);
    const at = vers.length ? path.join(cc, mkt, plugin, vers[vers.length - 1], "skills") : null;
    if (!at) continue;
    for (const n of skillsIn(at)) add(`plugin:${plugin}:${n}`, { name: `${plugin}:${n}`, folder: path.join(at, n), source: "plugin", agents: ["codex"], description: desc(path.join(at, n)) });
  }
  for (const a of F.AGENTS) {
    if (!a.builtin) continue;
    const dir = path.join(HOME, a.builtin);
    for (const n of skillsIn(dir)) add(`builtin:${a.id}:${n}`, { name: n, folder: path.join(dir, n), source: "builtin", agents: [a.id], description: desc(path.join(dir, n)) });
  }
  return [...rows.values()];
}
function byVersion(a, b) {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10)), pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) return a < b ? -1 : a > b ? 1 : 0;
    if (x !== y) return x - y;
  }
  return 0;
}

function undoState() {
  const log = readJson(UNDO);
  return log && Array.isArray(log.steps) && log.steps.length ? { what: log.what, count: log.count, at: log.at } : null;
}

function cmdList(args) {
  const shownIds = F.shown(installed(), hidden());
  const s = scan("mac", HOME, { shown: shownIds });
  const { skills, problems } = F.build(s);
  const lock = lockFile();
  F.withRemoves(s, skills, { lock });
  const out = {
    ok: true,
    agents: shownIds.map((id) => ({ id, name: F.byId[id].name })),
    notes: F.notes({ gemini: geminiVersion(), hidden: hidden() }),
    skills, problems: [...problems],
  };
  const repos = flagList(args, "--repos");
  if (args.includes("--repos")) {
    out.repos = [];
    for (const d of repos) {
      const dir = real(path.resolve(d));
      // The home folder isn't a repo: its folders are the Mac's, listed above.
      if (!dir || !isDir(dir) || dir === HOME) continue;
      const rs = scan("repo", dir, { shown: shownIds });
      const r = F.build(rs);
      F.withRemoves(rs, r.skills, {});
      if (!r.skills.length && !r.problems.length) continue;
      out.repos.push({ dir, skills: r.skills });
      out.problems.push(...r.problems);
    }
  }
  out.undo = undoState();
  out.summary = F.summary(skills);
  return out;
}

// --- Writing ----------------------------------------------------------------------------

// The home folder as macOS knows it (not $HOME): a test's HOME never reaches the real Trash.
function realHome() { try { return real(os.userInfo().homedir); } catch { return null; } }

// Nothing is written where the folder it lands in leads outside the home folder.
function guardDir(p, what) {
  let d = path.dirname(p);
  while (!lstat(d) && d !== path.dirname(d)) d = path.dirname(d);
  const r = real(d);
  if (!r || !F.inside(r, HOME)) throw new Fail(`${what} leads outside your home folder (${r ?? d}), so it was left alone.`);
}
function guardReal(p, what) {
  const r = real(p);
  if (!r || !F.inside(r, HOME)) throw new Fail(`${what} is outside your home folder (${r ?? p}), so it was left alone.`);
}

// What must be on disk right before a step; throws when it isn't.
function check(s) {
  const changed = (p) => new Fail(`${tilde(p)} changed since it was looked at.`);
  const st = s.path ? lstat(s.path) : null;
  switch (s.op) {
    case "link": if (st) throw changed(s.path); guardDir(s.path, s.path); return;
    case "unlink":
      if (!st || !st.isSymbolicLink() || fs.readlinkSync(s.path) !== s.target) throw changed(s.path);
      guardDir(s.path, s.path); return;
    case "move":
      if (!st || st.isSymbolicLink() || !st.isDirectory() || lstat(s.target)) throw changed(st ? s.target : s.path);
      guardReal(s.path, s.path); guardDir(s.target, s.target); return;
    case "trash":
      if (!st || st.isSymbolicLink() || !st.isDirectory()) throw changed(s.path);
      guardReal(s.path, s.path); return;
    case "config": case "lock":
      // Done on the file as it is now: nothing to check but where it really is.
      if (lstat(s.path)) guardReal(s.path, s.path);
      return;
    case "mark": case "unmark": return;
    default: throw new Fail(`Unknown step ${s.op}.`);
  }
}
// A trashed copy goes to ~/.herdr/trash first, so undo can always bring it back; sendOn() moves
// it on to the system Trash once the next write replaces the undo log.
function trashFolder(p) {
  const dir = path.join(HERDR, "trash");
  fs.mkdirSync(dir, { recursive: true });
  const to = freeName(path.join(dir, `${path.basename(p)}-${Date.now()}`));
  fs.renameSync(p, to);
  return { to };
}
// The system Trash (macOS trash, gio, the Windows script); where there's none it stays in
// ~/.herdr/trash. Under test (HERDR_WS_SKILLS_TRASH=home, or a HOME that isn't the account's own)
// ~/.herdr/trash/sent stands in for it, so a test never reaches the real one.
function sendOn(p) {
  if (!lstat(p) || !F.inside(p, path.join(HERDR, "trash"))) return;
  if (process.env.HERDR_WS_SKILLS_TRASH === "home" || HOME !== realHome()) {
    const sent = path.join(HERDR, "trash", "sent");
    try { fs.mkdirSync(sent, { recursive: true }); fs.renameSync(p, freeName(path.join(sent, path.basename(p)))); } catch { /* stays */ }
    return;
  }
  const tries = WIN
    ? [["powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "bin", "herdr-ws-trash.ps1"), p]]]
    : [["trash", [p]], ["gio", ["trash", p]]];
  for (const [cmd, a] of tries) {
    try { execFileSync(cmd, a, { stdio: "ignore", timeout: 60000 }); } catch { continue; }
    if (!lstat(p)) return;
  }
}
function setMark(name, on) {
  const m = readJson(MARKS) ?? {};
  const now = Array.isArray(m.claudeOnly) ? m.claudeOnly.filter((x) => typeof x === "string") : [];
  const next = on ? [...new Set([...now, name])].sort() : now.filter((x) => x !== name);
  writeAtomic(MARKS, `${JSON.stringify({ ...m, claudeOnly: next }, null, 2)}\n`);
}
// One step, checked first. The step as done (a trashed folder's place added).
// HERDR_WS_SKILLS_FAIL=2,3 (tests): the 2nd and 3rd step this run fail before doing anything.
const FAILS = new Set(String(process.env.HERDR_WS_SKILLS_FAIL ?? "").split(",").map(Number).filter((n) => n > 0));
let runs = 0;
function run(s) {
  touchLock();
  if (FAILS.has(++runs)) throw new Fail(`Step ${runs} was stopped on purpose (HERDR_WS_SKILLS_FAIL).`);
  check(s);
  switch (s.op) {
    case "link": {
      fs.mkdirSync(path.dirname(s.path), { recursive: true });
      if (WIN) fs.symlinkSync(path.resolve(path.dirname(s.path), s.target), s.path, "junction");
      else fs.symlinkSync(s.target, s.path);
      return s;
    }
    case "unlink": fs.unlinkSync(s.path); return s;
    case "move": fs.mkdirSync(path.dirname(s.target), { recursive: true }); fs.renameSync(s.path, s.target); return s;
    case "trash": return { ...s, ...trashFolder(s.path) };
    case "config": {
      // The real file (a config.toml linked from dotfiles stays a link); only the lines naming
      // the folder change, so whatever Codex wrote meanwhile is kept.
      const file = real(s.path);
      const text = file ? readText(file) : null;
      const after = text == null ? null : F.codexMovePaths(text, s.from, s.to);
      if (after != null) writeAtomic(file, after, fs.statSync(file).mode & 0o777);
      return s;
    }
    case "lock": {
      // The real file; only that one entry changes, so whatever npx skills wrote meanwhile is kept.
      const file = real(s.path);
      const text = file ? readText(file) : null;
      if (text == null) return s;
      let after;
      try { after = F.lockEdit(text, s.name, s.to); } catch { throw new Fail(`${tilde(s.path)} can't be read as a list of npx skills any more, so it was left alone.`); }
      if (after != null) writeAtomic(file, after, fs.statSync(file).mode & 0o777);
      return s;
    }
    case "mark": setMark(s.target, true); return s;
    case "unmark": setMark(s.target, false); return s;
  }
  return s;
}
// ~/… for a sentence (paths in the JSON stay whole).
const tilde = (p) => (p && F.inside(p, HOME) ? `~${p.slice(HOME.length)}` : p);
// The nearest folder that's there, from p up.
function nearest(p) { let d = p; while (d && !lstat(d) && d !== path.dirname(d)) d = path.dirname(d); return d; }
const writable = (d) => { try { fs.accessSync(d, fs.constants.W_OK); return true; } catch { return false; } };
// What the disk said about a step, in words, naming the folder that refused (not the link's target,
// which Node's error names for a symlink).
function refused(e, s) {
  const dirs = !s ? [] : s.op === "move" ? [path.dirname(s.path), path.dirname(s.target)]
    : s.op === "config" || s.op === "lock" ? [path.dirname(real(s.path) ?? s.path)]
    : s.op === "mark" || s.op === "unmark" ? [HERDR] : [path.dirname(s.path)];
  const there = dirs.map(nearest);
  const folder = there.find((d) => !writable(d)) ?? there[0] ?? e?.path ?? "a skill folder";
  return F.diskWords(e?.code, tilde(folder), tilde(there[1]));
}
// Steps in order; on a failure the ones done are taken back (best effort) and it throws.
function runAll(steps) {
  const done = [];
  try { for (const s of steps) done.push(run(s)); }
  catch (e) {
    const left = [], leftAt = [];
    for (let i = done.length - 1; i >= 0; i--) {
      const inv = F.inverse(done[i]);
      let ok = false;
      try { if (inv) { run(inv); ok = true; } } catch { /* left */ }
      if (!ok) { left.push(done[i]); leftAt.push(i); }
    }
    throw new Fail(e instanceof Fail ? e.message : refused(e, steps[done.length]), { changed: left.length > 0, left, leftAt, disk: !(e instanceof Fail), at: done.length });
  }
  return done;
}
// Exclusive for the length of a write: the lock holds our pid and is touched before each step.
// A second write waits up to 10 s. A lock is stale when its writer is gone or it went untouched
// for a minute.
let haveLock = false;
function touchLock() { if (haveLock) { const t = new Date(); try { fs.utimesSync(LOCK, t, t); } catch { /* gone */ } } }
function stale() {
  const st = lstat(LOCK);
  if (!st) return false;
  const pid = Number.parseInt(readText(LOCK) ?? "", 10);
  // A writer that's still there (even a slow one, sending folders on to the Trash) never is.
  if (pid > 0) { try { process.kill(pid, 0); return false; } catch (e) { return e.code === "ESRCH"; } }
  return Date.now() - st.mtimeMs > 60000;
}
function locked(fn) {
  fs.mkdirSync(HERDR, { recursive: true });
  const until = Date.now() + 10000;
  for (;;) {
    try { const fd = fs.openSync(LOCK, "wx"); fs.writeSync(fd, String(process.pid)); fs.closeSync(fd); break; }
    catch {
      if (stale()) { try { fs.unlinkSync(LOCK); continue; } catch { /* not a file, or raced: wait like any other */ } }
      if (Date.now() > until) throw new Fail("Another change to skills is still running; try again in a moment.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  haveLock = true;
  try { return fn(); } finally {
    haveLock = false;
    // Only our own lock (a stale-taken one belongs to the next writer now).
    if (readText(LOCK) === String(process.pid)) { try { fs.unlinkSync(LOCK); } catch { /* gone */ } }
  }
}
const shown = (s) => ({ op: s.op, path: s.op === "mark" || s.op === "unmark" ? MARKS : s.path, ...(s.target != null && s.op !== "config" ? { target: s.target } : {}), ...(s.op === "trash" ? { to: s.to } : {}), ...(s.op === "lock" ? { name: s.name } : {}) });
// The new undo log. The copies the old one had put in ~/.herdr/trash go on to the system Trash:
// undo can't reach them any more.
function saveLog(what, count, steps, message, extra = {}) {
  if (!steps.length) return;
  const old = readJson(UNDO);
  writeAtomic(UNDO, `${JSON.stringify({ what, count, at: Date.now(), message, ...extra, steps }, null, 2)}\n`, 0o600);
  for (const p of F.trashedIn(old)) { if (!steps.some((s) => s.to === p)) { touchLock(); sendOn(p); } }
}
const codexConfig = (scope) => {
  if (scope !== "mac") return null;
  const p = path.join(HOME, ".codex", "config.toml");
  const text = readText(p);
  return text == null ? null : { path: p, text };
};
const plan = (fn) => { try { return fn(); } catch (e) { if (e instanceof F.PlanError) throw new Fail(e.message); throw e; } };

function scopeOf(args) {
  const repo = flag(args, "--repo");
  // --repo with nothing after it (or "") never falls back to the whole Mac.
  if (args.includes("--repo") && !repo) throw new Fail("Say which repo folder.");
  if (!repo) return { scope: "mac", root: HOME };
  const dir = real(path.resolve(repo));
  if (!dir || !isDir(dir)) throw new Fail(`There's no folder ${repo}.`);
  // The home folder's agent folders are the Mac's (with the npx list and the marks): no --repo.
  if (dir === HOME) throw new Fail("That's your home folder, not a repo; leave out --repo to change the Mac's skills.");
  return { scope: "repo", root: dir };
}

function cmdShare(args, names) {
  const { scope, root } = scopeOf(args);
  return locked(() => {
    let s = scan(scope, root);
    let todo = names;
    const skipped = [];
    const all = args.includes("--all");
    if (all) {
      const { skills } = F.build(s);
      todo = skills.filter((k) => k.gap && !k.readOnly).map((k) => k.name);
    } else {
      if (!todo.length) throw new Fail("Name a skill to share, or --all.");
      // Every name first, before anything changes.
      for (const name of todo) {
        if (s.entries.some((e) => e.name === name && e.real)) continue;
        if (s.readOnly.some((r) => r.name === name)) throw new Fail(`${name} comes with a plugin or an agent, so it can't be shared from here.`, { skill: name });
        throw new Fail(`There's no skill named ${name}.`, { skill: name });
      }
    }
    const done = [], shared = [];
    const stop = (name, msg, left = [], disk = false) => {
      done.push(...left);
      if (done.length) saveLog("share", shared.length, done, F.shareMessage(shared));
      throw new Fail(msg, { skill: name, changed: done.length > 0, left, disk });
    };
    for (const name of todo) {
      let steps;
      try { steps = F.sharePlan(s, name, codexConfig(scope)); }
      catch (e) {
        if (!(e instanceof F.PlanError)) throw e;
        // --all leaves out what needs a look first and goes on; a named skill stops here.
        if (all) { skipped.push({ name, why: e.why }); continue; }
        stop(name, e.message);
      }
      try { done.push(...runAll(steps)); }
      catch (e) { stop(name, e.message, e.extra?.left ?? [], !!e.extra?.disk); }
      if (steps.length) shared.push(name);
      s = scan(scope, root); // the next skill's plan sees what this one changed
    }
    const message = F.shareMessage(shared, skipped);
    saveLog("share", shared.length, done, message);
    return { ok: true, changed: done.map(shown), message,
      ...(skipped.length ? { skipped: skipped.map((k) => k.name), skippedWhy: Object.fromEntries(skipped.map((k) => [k.name, k.why])) } : {}) };
  });
}

function cmdClaudeOnly(args, name) {
  if (!name) throw new Fail("Name a skill.");
  return locked(() => {
    const s = scan("mac", HOME);
    const clear = args.includes("--clear");
    const steps = plan(() => (clear ? F.claudeOnlyClearPlan(s, name) : F.claudeOnlyPlan(s, name)));
    const done = runSkill("claude-only", name, steps);
    const message = !done.length ? (clear ? `${name} wasn't kept for Claude only.` : `${name} is already kept for Claude only.`)
      : clear ? `${name} isn't kept for Claude only any more.` : `${name} is kept for Claude only now; the other agents' shared folder no longer lists it.`;
    saveLog("claude-only", 1, done, message);
    return { ok: true, changed: done.map(shown), message };
  });
}
// One skill's steps; what a failure couldn't take back is logged for undo and named in the answer.
function runSkill(what, name, steps) {
  try { return runAll(steps); }
  catch (e) {
    const left = e.extra?.left ?? [];
    if (left.length) saveLog(what, 1, left, `What was left of a ${what} that failed.`);
    throw new Fail(e.message, { skill: name, changed: left.length > 0, left, disk: !!e.extra?.disk });
  }
}

function cmdFix(args, id) {
  const p = F.parseId(id);
  if (!p) throw new Fail(`There's no problem ${id ?? ""}.`);
  return locked(() => {
    const where = p.repo ? { scope: "repo", root: real(p.repo) } : { scope: "mac", root: HOME };
    if (!where.root) throw new Fail(`There's no folder ${p.repo}.`);
    const s = scan(where.scope, where.root);
    const { problems } = F.build(s);
    const prob = problems.find((x) => x.id === id);
    if (!prob) throw new Fail(`That problem isn't there any more (${id}).`);
    if (prob.fix == null) throw new Fail("This one needs a look by hand; nothing here can mend it.");
    let steps, message;
    if (p.kind === "broken-link") {
      const b = s.broken.find((x) => x.path === prob.paths[0]);
      steps = [{ op: "unlink", path: b.path, target: b.target }];
      message = `The broken link for ${p.skill} is gone.`;
    } else if (p.kind === "backups") {
      const dest = freeName(path.join(HERDR, "skill-backups", p.skill));
      steps = [{ op: "move", path: prob.paths[0], target: dest }];
      message = `${p.skill}'s old copies moved to ${dest}, where no agent loads them.`;
    } else {
      const keep = flag(args, "--keep");
      if (p.kind === "differing-copies" && !keep) throw new Fail(`${p.skill}'s copies differ: say which to keep with --keep <path>.`, { skill: p.skill });
      const k = keep ? real(path.resolve(keep)) : null;
      if (keep && !k) throw new Fail(`There's no folder ${keep}.`, { skill: p.skill });
      steps = plan(() => F.copiesPlan(s, p.skill, k, codexConfig(where.scope)));
      message = `${p.skill} has one copy now; the other places link to it.`;
    }
    const done = runSkill("fix", p.skill, steps);
    message += F.trashNote(done);
    saveLog("fix", 1, done, message);
    return { ok: true, changed: done.map(shown), message };
  });
}
function freeName(p) {
  if (!lstat(p)) return p;
  for (let i = 2; ; i++) if (!lstat(`${p}-${i}`)) return `${p}-${i}`;
}

function cmdAdd(folder) {
  if (!folder) throw new Fail("Name a skill folder.");
  const dir = real(path.resolve(folder));
  if (!dir || !isDir(dir)) throw new Fail(`There's no folder ${folder}.`);
  if (!isFile(path.join(dir, "SKILL.md"))) throw new Fail(`${folder} has no SKILL.md, so it isn't a skill folder.`);
  const name = path.basename(dir);
  return locked(() => {
    const s = scan("mac", HOME);
    let steps;
    try { steps = plan(() => F.addPlan(s, name, dir, codexConfig("mac"))); } catch (e) { e.extra = { skill: name }; throw e; }
    const done = runSkill("add", name, steps);
    const message = done.length ? `Every agent can use ${name} now.` : `Every agent can already use ${name}.`;
    saveLog("add", 1, done, message);
    return { ok: true, changed: done.map(shown), message };
  });
}

// Every agent loses each named skill (facts.js removePlan). All names are planned first; one that
// can't be removed refuses the whole command, so nothing half-happens. One undo for all of them.
function cmdRemove(args, names) {
  const { scope, root } = scopeOf(args);
  const todo = [...new Set(names)];
  if (!todo.length) throw new Fail("Name a skill to remove.");
  return locked(() => {
    const s = scan(scope, root);
    const lock = scope === "mac" ? lockFile() : null;
    const plans = [], refusals = [];
    for (const name of todo) {
      if (!s.entries.some((e) => e.name === name && e.real)) {
        refusals.push({ name, msg: s.readOnly.some((r) => r.name === name)
          ? `${name} comes with a plugin or an agent, so it can't be removed from here.` : `There's no skill named ${name}.` });
        continue;
      }
      try { const f = F.removeFate(s, name, { lock }); plans.push({ name, steps: f.steps, removes: f.removes, where: f.where }); }
      catch (e) { if (!(e instanceof F.PlanError)) throw e; refusals.push({ name, msg: e.message }); }
    }
    if (refusals.length) throw new Fail(refusals.map((r) => r.msg).join(" "), { skill: refusals[0].name });
    const { steps, owner } = F.removeSteps(plans);
    let done;
    try { done = runAll(steps); }
    catch (e) {
      const left = e.extra?.left ?? [];
      // The log names only the skills whose steps were left, so undo's words fit.
      const leftNames = [...new Set((e.extra?.leftAt ?? []).map((i) => owner[i]))];
      if (left.length) saveLog("remove", leftNames.length, left, "What was left of a remove that failed.", { names: leftNames });
      throw new Fail(e.message, { skill: owner[e.extra?.at] ?? todo[0], changed: left.length > 0, left, disk: !!e.extra?.disk });
    }
    // The words come from the same fates `list` gives as `removes`.
    const fate = Object.fromEntries(plans.map((p) => [p.name, p]));
    const trashed = todo.filter((n) => fate[n].removes.trash.length);
    const kept = todo.filter((n) => !fate[n].removes.trash.length);
    const both = trashed.filter((n) => fate[n].removes.keeps.length);
    const where = todo.filter((n) => fate[n].removes.keeps.length && fate[n].where.length === fate[n].removes.keeps.length);
    const npx = todo.filter((n) => fate[n].removes.npx);
    const also = Object.fromEntries(todo.map((n) => [n, fate[n].removes.also.filter((x) => !todo.includes(x))]));
    const alsoRemoved = [...new Set(Object.values(also).flat())].sort();
    const message = F.removeMessage({ removed: todo, trashed, kept, npx, both, where, also, repo: scope === "repo" ? path.basename(root) : null });
    saveLog("remove", todo.length, done, message, { names: todo });
    return { ok: true, changed: done.map(shown), message, removed: todo, trashed, kept, npx, alsoRemoved };
  });
}

function cmdUndo() {
  return locked(() => {
    const log = readJson(UNDO);
    if (!log || !Array.isArray(log.steps) || !log.steps.length) return { ok: true, changed: [], message: "There's nothing to undo." };
    // Last step first. A folder in the system Trash can't come back: said, and skipped.
    const { steps, lost } = F.undoPlan(log);
    const done = [];
    for (let i = 0; i < steps.length; i++) {
      try { done.push(run(steps[i].step)); }
      catch (e) {
        // What's left stays in the log, so undo can try again once that's sorted.
        const left = log.steps.filter((_s, at) => steps.slice(i).some((x) => x.at === at));
        writeAtomic(UNDO, `${JSON.stringify({ ...log, steps: left }, null, 2)}\n`, 0o600);
        const why = e instanceof Fail ? e.message : refused(e, steps[i].step);
        throw new Fail(why, { changed: done.length > 0, changedSteps: done.map(shown), disk: !(e instanceof Fail) });
      }
    }
    writeAtomic(UNDO, "{}\n", 0o600);
    let message = log.what === "remove" ? (log.count === 1 && log.names?.length === 1 ? `Put back ${log.names[0]}.` : `Put back ${log.count} skills.`)
      : `Put back what the last ${log.what === "claude-only" ? "Claude-only change" : log.what} changed.`;
    if (lost.length) message += ` ${lost.length} step${lost.length === 1 ? "" : "s"} couldn't be taken back.`;
    return { ok: true, changed: done.map(shown), message, ...(lost.length ? { lost: lost.map((s) => s.path) } : {}) };
  });
}

// --- Main -------------------------------------------------------------------------------

function flag(args, name) { const i = args.indexOf(name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : null; }
function flagList(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return [];
  const out = [];
  for (let j = i + 1; j < args.length && !args[j].startsWith("--"); j++) out.push(args[j]);
  return out;
}
const VALUED = new Set(["--repo", "--keep"]);
const positional = (args) => args.filter((a, i) => !a.startsWith("--") && !(i > 0 && VALUED.has(args[i - 1])));
const HELP = (() => { const out = []; for (const l of fs.readFileSync(new URL(import.meta.url), "utf8").split("\n")) { if (!l.startsWith("//")) break; out.push(l.replace(/^\/\/ ?/, "")); } return out.join("\n"); })();

function main(argv) {
  const [cmd, ...args] = argv;
  const pos = positional(args);
  switch (cmd) {
    case "list": return cmdList(args);
    case "share": return cmdShare(args, pos);
    case "claude-only": return cmdClaudeOnly(args, pos[0]);
    case "fix": return cmdFix(args, pos[0]);
    case "add": return cmdAdd(pos[0]);
    case "remove": return cmdRemove(args, pos);
    case "undo": return cmdUndo();
    case undefined: case "-h": case "--help": case "help": process.stdout.write(HELP + "\n"); return null;
    default: throw new Fail(`There's no command ${cmd}; herdr-ws-skills --help lists them.`);
  }
}

try {
  const out = main(process.argv.slice(2));
  if (out) process.stdout.write(JSON.stringify(out) + "\n");
} catch (e) {
  const extra = e instanceof Fail ? e.extra : {};
  // Plain words: a step the disk refused names the folder and what didn't happen. Whether anything
  // changed is the page's to say (from `changed`).
  const cmd = process.argv[2];
  const write = ["share", "claude-only", "fix", "add", "remove", "undo"].includes(cmd);
  let said = e instanceof Fail ? e.message : write ? "Something went wrong while changing the skill folders." : `Something went wrong: ${e?.message ?? e}`;
  if (extra.disk) said = F.refusalSentence(said, cmd, extra.skill);
  const out = { ok: false, error: said, changed: !!extra.changed };
  if (extra.skill) out.skill = extra.skill;
  if (extra.changedSteps) out.put = extra.changedSteps;
  if (extra.left?.length) out.left = extra.left.map(shown);
  if (!(e instanceof Fail)) process.stderr.write(`${e?.stack ?? e}\n`);
  process.stdout.write(JSON.stringify(out) + "\n");
  process.exitCode = 1;
}
