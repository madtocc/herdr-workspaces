// Whether the agent in a terminal was started to never ask: true, or false for everything else, because one that asks and
// one of which it can't be told look the same to a phone. So whatever is in doubt is false. What a word or a setting means says asksfacts.js alone.
//
// A command line comes in here and goes no further: nothing here keeps one, and no error has a word of it.

import fs from "node:fs";
import os from "node:os";
import { execFile } from "node:child_process";
import { canForbid, forbidRead, neverRead, neverSaid } from "../asksfacts.js";
import { programAt } from "../skipfacts.js";
import { OPEN, realOf, same } from "./fence.js";
import { scratchRoot } from "./scratchfacts.js";

// The agents a terminal may hold, by the name their program has. One says what it does only once it's up: until then, while
// it asks whether to trust a folder, its program is all that tells. The last two start one.
export const AGENTS = new Set(["claude", "claude-code", "codex", "agy", "antigravity", "pi", "pig", "grok", "opencode", "cursor-agent", "agent", "copilot", "amp", "goose", "gemini", "kimi", "kiro-cli", "qodercli", "hermes", "crush", "omp", "dsh-tui", "herdr-ws-agent", "herdr-ws-resume"]);
const str = (v) => (typeof v === "string" ? v : "");
export const plain = (f) => str(f).split("/").at(-1).replace(/\.(js|mjs|cjs|py)$/, "").toLowerCase();

const RUNS = /^(node|bun|deno|(ba|da|z|k)?sh|python[\d.]*)$/; // an agent that's a script stands behind one of these
const NAMED = { "claude-code": "claude", antigravity: "agy" };

// The words of a command line from the agent's own on, that one as its bare name; or null.
export function agentWords(argv) {
  const ws = (Array.isArray(argv) ? argv : []).map(str);
  let i = plain(ws[0]) === "env" ? 1 : 0;
  while (/^[A-Za-z_]\w*=/.test(ws[i] ?? "")) i++;
  if (RUNS.test(plain(ws[i]).replace(/^-/, "")) && AGENTS.has(plain(ws[i + 1]))) i++;
  const name = plain(ws[i]);
  return AGENTS.has(name) ? [NAMED[name] ?? name, ...ws.slice(i + 1)] : null;
}
// Whether a program has written over its words, as one that sets its own title does: as many as before, and only the first says something.
export const wordsGone = (argv) => Array.isArray(argv) && argv.length > 1 && argv.slice(1).every((w) => w === "");

// The agent whose words say so by themselves, or null.
export function saidBy(argv) { const words = agentWords(argv); return words && neverSaid(words); }
export const byWords = (argv) => saidBy(argv) !== null;
// Whether a file can forbid what that agent's words say (forbidden() looks).
export { canForbid };

// What a start ran, by the line its terminal was started with (agentargv.js), which stays when the agent has written over its own words:
// { who: as saidBy(), words: the agent's, without the launcher; null where its environment is another one }.
export function atStart(line) {
  const ws = (Array.isArray(line) ? line : []).map(str), cmd = ws[2]?.includes("[herdr-exit:") ? ws.slice(4) : [], at = cmd.findIndex((w) => plain(w) === "herdr-ws-agent");
  const words = agentWords(cmd) ?? (at < 0 ? null : ["herdr-ws-agent", ...cmd.slice(at + 1)]); // something may stand in front of all of it
  return { who: words && neverSaid(words), words: words && !cmd.some((w) => /^[A-Za-z_]\w*=/.test(w)) ? agentWords(words.slice(programAt(words))) : null };
}

// These go on with a conversation in the mode that one had, and nobody can tell here which that was. (Antigravity too: its words for that aren't among those asksfacts.js knows.)
const GOES_ON = { claude: /^(--(resume|continue)(=.*)?|-[a-z]*[rc][a-z]*)$/is, codex: /^(resume|fork)$/ };
const MOST = 4 * 1024 * 1024;
// read(path): { text, at }. list(path): { names, at }. Null when there's no such thing, and they throw when it's there and can't be read. at: when it was
// written or put there, whichever is later: one that's moved keeps the time it was written, and a link has times of its own.
const missing = (e) => { if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return null; throw e; };
const when = async (path, s) => { const l = await fs.promises.lstat(path); return Math.max(s.mtimeMs, s.ctimeMs, l.mtimeMs, l.ctimeMs); };
// alone: no part of its path may be a link.
const unlinked = async (path) => { if (!same(await realOf(path), path)) throw Object.assign(new Error("a link leads there"), { code: "ELOOP" }); };
const DISK = {
  async read(path, alone = false) {
    const { O_RDONLY, O_NONBLOCK } = fs.constants;
    let f;
    try { if (alone) await unlinked(path); f = await fs.promises.open(path, alone ? OPEN : O_RDONLY | O_NONBLOCK); } catch (e) { return missing(e); }
    try {
      const s = await f.stat();
      if (!s.isFile() || s.size > MOST) throw Object.assign(new Error("not a file to read"), { code: s.isDirectory() ? "EISDIR" : "EFTYPE" });
      return { text: await f.readFile("utf8"), at: await when(path, s) };
    } finally { await f.close(); }
  },
  async list(path, alone = false) { try { if (alone) await unlinked(path); return { at: await when(path, await fs.promises.stat(path)), names: await fs.promises.readdir(path) }; } catch (e) { return missing(e); } },
  async there(path) { try { await fs.promises.lstat(path); return true; } catch (e) { missing(e); return false; } },
};

// Whose settings may be opened, by the fence (fence.js): true, false, or undefined, which is not to be told yet. A session may stand in a folder of a
// workspace that's off. at: where it stands, or its main checkout, and that has to open for its workspace. above: a folder above it, whose settings
// count too: that one is often nobody's, so it only mustn't be one's that's off.
// "only": a folder of Scratch, for a session of Scratch. The fence opens nothing of ~/.herdr, but whose this one is can be told: of it alone, and without a link.
export async function mayOpen(fence, ws, at, above = false) {
  try {
    const real = await realOf(at);
    if (above) { const d = fence.ownerOf(real); return !d || fence.look().on.some((x) => x.id === d.id); }
    if (same(real, at) && fence.look().on.some((x) => x.id === ws && x.scratch) && real.startsWith(`${scratchRoot(await realOf(fence.homes.home))}/`)) {
      await fence.learn("", real); // it may be a worktree of a repo that's another one's
      const d = fence.ownerOf(real);
      return d && d.id !== ws ? false : fence.shows(real, true) && "only";
    }
    await fence.learn(ws, real);
    return fence.opens(ws, real);
  } catch { return false; }
}
// io, opening nothing in a folder that may() doesn't say yes to; what's asked for there throws. The person's own files and the Mac's lie in none.
const IN = /^(.*)\/\.(?:claude|codex|agents|git)(?:\/.*)?$/s;
// only: of the folder itself alone. What lies above it isn't opened then, and has to be missing, or it might say something.
function fenced(io, { home, folder, may, only }) {
  const get = (how) => async (path) => {
    const at = IN.exec(path)?.[1], above = at !== undefined && folder.startsWith(`${at}/`);
    if (at === undefined || at === home) return io[how](path);
    if (at === folder) return io[how](path, only);
    if (only && above && !(await io.there(path))) return null;
    if ((only && above) || (await may(at, above)) !== true) throw new Error("it isn't this workspace's to open");
    return io[how](path);
  };
  return { read: get("read"), list: get("list") };
}

// Where a company's settings for this Mac lie, and whose of them count.
const MAC = () => ({ prefs: "/Library/Managed Preferences", user: os.userInfo().username });
// Whether something forbids it to never ask, or that can't be told. may(folder, above): as mayOpen(). mac: as MAC(), a test's own. When a file was written counts for nothing here: Claude Code writes its own all day.
export async function forbidden(program, { home, folder, io = DISK, may = async () => false, mac }) {
  if (!canForbid(program)) return false;
  const is = folder && (await may(folder));
  if (!is) return true;
  io = fenced(io, { home, folder, may, only: is === "only" });
  let told = true;
  const read = async (path) => { try { return (await io.read(path))?.text ?? null; } catch (e) { if (!path.endsWith("/.git") || e?.code !== "EISDIR") told = false; throw e; } };
  try {
    const base = `${home}/.herdr/accounts/${program}`, others = (await io.list(base))?.names ?? [];
    return (await forbidRead(program, { home, folder, configs: others.map((n) => `${base}/${n}`), ...MAC(), ...mac }, read, async (path) => (await io.list(path))?.names ?? null)) || !told;
  } catch { return true; }
}

// By its settings, which count only as they were when it started: every file is older than its terminal and can be read, and there's no other
// account it could run on. folder: where it was started. made: when its terminal was, in ms. may: as for forbidden().
export async function bySettings(argv, { home, folder, made, io = DISK, may = async () => false, mac }) {
  const words = agentWords(argv), program = words?.[0];
  if (!["claude", "codex", "agy"].includes(program) || wordsGone(argv) || !folder || !Number.isFinite(made)) return false;
  if (words.slice(1).some((w) => GOES_ON[program]?.test(w))) return false;
  const is = await may(folder);
  if (!is) return false;
  const inside = fenced(io, { home, folder, may, only: is === "only" });
  let sure = true;
  const then = (at) => { if (!(at <= made)) sure = false; };
  const read = async (path) => {
    const git = path.endsWith("/.git"); // that only says whether it's a worktree, and in a checkout it's a folder that changes all day
    try {
      const f = await inside.read(path);
      if (f === null) return null;
      if (!git) then(f.at);
      if (path.endsWith(".json") && f.text.trim()) JSON.parse(f.text);
      return f.text;
    } catch (e) { if (!git || e?.code !== "EISDIR") sure = false; throw e; }
  };
  const list = async (path) => { try { const d = await inside.list(path); if (d) then(d.at); return d?.names ?? null; } catch (e) { sure = false; throw e; } };
  try {
    if ((await io.list(`${home}/.herdr/accounts/${program}`))?.names.length) return false;
    return (await neverRead(words, { home, folder }, read, list)) && sure && !(await forbidden(program, { home, folder, io, may, mac }));
  } catch { return false; }
}

// Whether the program in front is the one its terminal was started with, and not one that somebody started there later by hand: its parent is the
// terminal's own shell, and that one still stands in the line a start gives it (agentargv.js), which it leaves when the agent ends.
const table = (pids) => new Promise((ok, no) => execFile("/bin/ps", ["-ww", "-o", "pid=,ppid=,args=", "-p", pids.join(",")], { timeout: 5000, maxBuffer: 2 * MOST, env: { LC_ALL: "C" } }, (e, out) => (e ? no(new Error("ps")) : ok(String(out)))));
export async function isFirst({ pid, front }, look = table) {
  if (!(pid > 1) || !(front > 1) || pid === front) return false;
  try {
    const rows = (await look([pid, front])).split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(l)).filter(Boolean), of = (n) => rows.find((r) => Number(r[1]) === n);
    return Number(of(front)?.[2]) === pid && (of(pid)?.[3] ?? "").includes("[herdr-exit:");
  } catch { return false; }
}
