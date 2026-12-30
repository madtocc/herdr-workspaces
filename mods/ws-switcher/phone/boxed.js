// The box round an agent that looks at another one's work from a phone (handing.js, `do second`): macOS's own sandbox-exec round its whole
// command, launcher and all. In it nothing can write to the workspace's folders, their repos and git folders, nor to the home folder but for what
// begins with a dot and Library. It reads everything, has /tmp and the network, and `hc send` reaches the first agent.
//
// Paths are real ones, because that's what macOS compares, and go in as parameters, never as text of the rules. Each folder above a shut one is
// shut by its own name alone: else it could be moved away with all that's in it, and written to there. The last rule that fits counts.
//
// What it can't hold: a program that runs already and does something when it's asked, outside the box. The engine does, by `hc`: it runs programs
// (`hc run`, `hc exec`), writes files (`hc file`) and types into any terminal. So does a tmux server, and macOS's `open`.
//
// Nothing may bring it back without its box: the engine isn't told to keep it (handing.js under()), and the words here end in one that takes the
// secret out by which a program tells the engine how to go on with it (OSC 7577).

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { programAt } from "../skipfacts.js";
import { settingsFor } from "../asksfacts.js";
import { covers } from "./homes.js";
import { gitOf, isGit, leadsTo, wouldBe } from "./fence.js";

const MOST = 100;    // folders that are shut one by one
const KEPT = 60000;  // ms that a try counts
const TRIES = 5000;  // ms one may take
export const how = { sandbox: "/usr/bin/sandbox-exec" }; // a test puts another one here

const HERS = ["Library/Mobile Documents", "Library/CloudStorage", ".herdr/workspaces", ".herdr/worktrees", ".herdr/scratch"]; // shut in the home folder, beside all without a dot
const inHome = (rel) => `(string-append (param "HOME") "/${rel}")`;
// The launcher's note of how to bring an agent back after a restart is shut too, or this one came back without the box.
export const PROFILE = `(version 1)
(allow default)
(deny file-write* (regex (string-append "^" (regex-quote (param "HOME")) "/[^.]")))
(allow file-write* (subpath ${inHome("Library")}))
(deny file-write* ${HERS.map((d) => `(subpath ${inHome(d)})`).join(" ")})
(deny file-write* (regex (string-append "^" (regex-quote (param "HOME")) "/\\\\.herdr/resume/[^/]+/[^/]+\\\\.cmd$")))
(deny file-write* (literal (param "HOME")) (literal ${inHome(".herdr")}) (literal ${inHome("Library")}))
(allow process-exec (literal "/bin/ps") (with no-sandbox))`;

// --- which folders ---

const io = fs.promises;
const above = (at) => { const out = []; for (let d = path.dirname(at); d !== "/"; d = path.dirname(d)) out.push(d); return out; };
// Whether the fixed part shuts it already.
function fixed(home, at) {
  if (!at.startsWith(`${home}/`)) return false;
  const rel = at.slice(home.length + 1), first = rel.split("/")[0];
  return (!first.startsWith(".") && first !== "Library") || HERS.some((d) => rel === d || rel.startsWith(`${d}/`));
}
// The folder of each repo that a folder lies in (a submodule lies in two), its git folder, the one that its worktrees share, and the main checkout
// that this one lies in. A home folder that's a repo itself counts only for what has none of its own: it can't be shut, and nearly all in it is anyway.
// Throws when it can't be told where a git folder is.
async function repoOf(at, home) {
  const out = [];
  for (let d = at; ; d = path.dirname(d)) {
    if (!(out.length && covers(d, home)) && await io.lstat(path.join(d, ".git")).then(() => true, (e) => { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; })) {
      out.push(d);
      const g = await gitOf(d, { loose: true });
      if (g) out.push(g.git, g.common, ...(isGit(path.basename(g.common)) ? [path.dirname(g.common)] : []));
      const l = g ? null : await leadsTo(d);
      if (l && (l.unsaid || (!l.own && (await io.lstat(l.to).then(() => true, () => false))))) throw new Error("its git folder can't be told");
    }
    if (d === "/") return out;
  }
}
// What has to be shut, by real paths: { home, shut: [paths] }, without what the fixed part has. Null: there's no box for that. Too many, or it would
// shut the home folder or one that an agent itself writes to. Throws when one of them can't be told.
//   places: every folder of the workspace. at: the first agent's. own: the folders the agents themselves write to
export async function shutsFor({ home, places, at, own = [] }) {
  const h = await wouldBe(home), all = new Set();
  for (const p of new Set([...places, at])) {
    const real = await wouldBe(p);
    for (const x of [real, ...(await repoOf(real, h))]) all.add(x);
  }
  if ([...all].some((x) => covers(x, h))) return null;
  const left = [...all].filter((x) => !fixed(h, x)), shut = left.filter((x) => !left.some((y) => y !== x && x.startsWith(`${y}/`)));
  for (const p of own) { // one after another, so that a disk that doesn't answer holds one thread
    const o = await wouldBe(p);
    if (fixed(h, o) || [...all].some((x) => covers(x, o))) return null;
  }
  return shut.length > MOST ? null : { home: h, shut };
}

// --- the box ---

const FREE_OF = ["/usr/bin/env", "-u", "OSC7577_TOKEN"];
// The words that stand in front of a command.
export function boxFor({ home, shut }) {
  const up = [...new Set([home, ...shut].flatMap(above))], rules = [...shut.map((_, i) => `(subpath (param "W${i}"))`), ...up.map((_, i) => `(literal (param "U${i}"))`)];
  return [how.sandbox, "-p", [PROFILE, ...rules.map((r) => `(deny file-write* ${r})`)].join("\n"), "-D", `HOME=${home}`, ...shut.flatMap((x, i) => ["-D", `W${i}=${x}`]), ...up.flatMap((x, i) => ["-D", `U${i}=${x}`]), ...FREE_OF];
}
const tried = new Map(); // a box -> { at, is }
// Whether it can be put up here. anew: tried now, whatever was found out before.
export function works(box, anew = false) {
  const key = box.join("\0"), now = performance.now();
  for (const [k, x] of tried) if (now - x.at >= KEPT) tried.delete(k);
  if (anew || !tried.has(key)) tried.set(key, { at: now, is: new Promise((done) => { execFile(box[0], [...box.slice(1), "/usr/bin/true"], { timeout: TRIES, env: { PATH: "/usr/bin:/bin" } }, (e) => done(!e)); }) });
  return tried.get(key).is;
}

// --- the command in it ---

// Words by which an agent has its work done by a program that's outside the box, or opens something else than a chat.
const OUTSIDE = { claude: ["--bg", "--background", "--cloud", "--remote", "--environment", "--tmux", "--desktop", "attach", "agents"], codex: ["--remote", "--cloud", "cloud", "app-server"], pi: [] };
const FREE = ["--dangerously-bypass-approvals-and-sandbox", "--yolo"];
const SET = /^\s*(?:sandbox_mode|sandbox_workspace_write|default_permissions)\s*(?:[.=]|$)/;
const base = (w) => String(w ?? "").split("/").at(-1);

// A command as it runs in the box, or null: that agent isn't started in one. Codex can't put up its own box in this one, so its own is off.
export function inBox(argv) {
  const at = programAt(argv), program = base(argv[at]), args = argv.slice(at + 1), end = args.indexOf("--"), mine = end < 0 ? args : args.slice(0, end), rest = end < 0 ? [] : args.slice(end);
  if (!Object.hasOwn(OUTSIDE, program) || mine.some((w) => OUTSIDE[program].includes(w.split("=")[0]))) return null;
  if (program !== "codex") return argv;
  const kept = [];
  for (let i = 0; i < mine.length; i++) {
    const w = mine[i], next = w === "-c" || w === "--config", set = next ? mine[i + 1] ?? "" : /^(?:--config=|-c=?)(.+)$/.exec(w)?.[1];
    if (w === "-s" || w === "--sandbox") i++; // its value is the next word
    else if (/^-s|^--sandbox=/.test(w) || w === "--approve-for-me" || w === "--full-auto") continue;
    else if (set !== undefined) { if (!SET.test(set)) kept.push(...mine.slice(i, i + (next ? 2 : 1))); if (next) i++; }
    else kept.push(w);
  }
  const free = kept.some((w) => FREE.includes(w)) || argv.slice(0, at).includes("--skip-permissions");
  return [...argv.slice(0, at + 1), ...(free ? [] : ["-s", "danger-full-access"]), ...(kept.includes("--no-daemon") ? [] : ["--no-daemon"]), ...kept, ...rest];
}

// Whether Claude Code would put up a box of its own in this one, which macOS refuses: then it runs no command at all. By its settings, those that the
// command names and all that count in that folder. True also when that can't be told.
//   config: the folder of its account, null: its own in the home folder, undefined: it can't be told. read(file): its text, null when there's none
export async function boxesItself(argv, { home, folder, config }, read) {
  const at = programAt(argv), args = argv.slice(at + 1), end = args.indexOf("--"), mine = end < 0 ? args : args.slice(0, end), named = [];
  if (base(argv[at]) !== "claude") return false;
  if (config === undefined || argv.slice(0, at).some((w) => /^(?:HOME|CLAUDE_CONFIG_DIR)=/.test(w))) return true;
  mine.forEach((w, i) => { if (w === "--settings") named.push(mine[i + 1] ?? ""); else if (w.startsWith("--settings=")) named.push(w.slice("--settings=".length)); });
  const git = await near(folder), checkout = git && isGit(path.basename(git)) ? path.dirname(git) : undefined;
  const files = [...settingsFor("claude", { home, folder, config, checkout }).map((f) => read(f)), ...named.map(async (v) => (/^\s*\{/.test(v) ? v : (await read(path.resolve(folder, v))) ?? "?"))];
  return (await Promise.all(files.map(async (text) => {
    try { const t = await text, s = t?.trim() ? JSON.parse(t) : {}; return Boolean(s.sandbox?.enabled); } catch { return true; }
  }))).includes(true);
}
// The git folder that the closest repo's worktrees share, or null.
async function near(at) {
  for (let d = at; ; d = path.dirname(d)) {
    if (await io.lstat(path.join(d, ".git")).then(() => true, () => false)) return (await gitOf(d, { loose: true }))?.common ?? null;
    if (d === "/") return null;
  }
}
