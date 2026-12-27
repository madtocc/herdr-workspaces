// Whether an agent asks before it acts, from the words that start it and the settings it would read: "yes", "never" or
// "unknown". A phone shows it before a start, and one that isn't "yes" needs Face ID, so a wrong "yes" is the one mistake
// that counts: "yes" only when everything here that could say otherwise was read and says nothing. That it can't be told is
// "unknown". Agents other than Claude Code, Codex and Antigravity are never "yes", and Pi never asks.
//
// What the makers say (26 December 2026: Claude Code 2.1, Codex 0.180, Antigravity 1.6):
//   Claude Code   with no mode named anywhere it starts in "auto", where a second model decides: not "yes". "manual" (also
//                 written "default") asks, unless an allow rule names a whole tool or a program that runs anything, a hook or a
//                 plugin may answer for the person, or commands in its sandbox go through. A conversation that's gone on with
//                 comes back in the mode it had. "auto" and "bypassPermissions" in a project's own settings are ignored since 2.1.257, and count here.
//   Codex         with nothing set it asks for what its sandbox doesn't allow: "yes", while there is a sandbox and the
//                 person is the one who's asked. With a profile: from [profiles.x] in config.toml, or x.config.toml beside it.
//                 A connector's tools, folders it may write to and rules (rules/*.rules beside each config.toml) can let
//                 through what it would ask about.
//   Antigravity   starts in "auto" too. agentMode "" or "default" asks; toolPermission "strict" asks in every mode, and
//                 "always-proceed" never does. A project (~/.gemini/config/projects) may hold permissions of its own.

import { programAt, skipKnown, skipStart } from "./skipfacts.js";

const base = (p) => String(p ?? "").split(/[\\/]/).pop();
// Variables that change which program runs or which settings it reads.
const MOVES = /^(PATH|HOME|XDG_|CLAUDE|ANTHROPIC|CODEX|AGY|ANTIGRAVITY|GEMINI)/;

// The flags that change nothing here or are looked at below: "=" takes a value, "*" values up to the next flag. With any
// other one it can't be told.
const FLAGS = {
  claude: "--model= --effort= --fallback-model= --append-system-prompt= --system-prompt= --add-dir* --name= -n= --session-id= --remote-control* --verbose --chrome --no-chrome --ide --brief --betas* --mcp-config* --strict-mcp-config -w* --worktree* --allowedTools* --allowed-tools* --disallowedTools* --disallowed-tools* --permission-mode= --settings= --allow-dangerously-skip-permissions -r* --resume* -c --continue --fork-session",
  codex: "--model= -m= -c= --config= --profile= -p= -s= --sandbox= -a= --ask-for-approval= --search --no-alt-screen --no-daemon --add-dir= -i* --image* --oss --local-provider= --last",
  agy: "--model= --effort= --add-dir= -i= --prompt-interactive= --settings= --mode= --log-file= --new-project --sandbox --server --no-server",
};
const TAKES = Object.fromEntries(Object.entries(FLAGS).map(([p, s]) => [p, new Map(s.split(" ").map((f) => (/[=*]$/.test(f) ? [f.slice(0, -1), f.slice(-1)] : [f, ""])))]));

// A program's words: { all(...names) → every value given to them (true for one that takes none), sure }.
function flagsIn(program, args) {
  const takes = TAKES[program], got = [];
  let sure = true, words = false; // words: after a word of Codex's that takes others (its conversation's id)
  for (let i = 0; i < args.length && args[i] !== "--"; i++) {
    const a = args[i], eq = a.startsWith("--") ? a.indexOf("=") : -1, name = eq > 0 ? a.slice(0, eq) : a, how = takes.get(name);
    if (!a.startsWith("-")) {
      if (program === "codex" && (a === "resume" || a === "fork")) words = true;
      else if (!words) sure = false; // a command of its own, like `exec`, or a flag's value that isn't known
    } else if (how === undefined) sure = false;
    else if (eq > 0) got.push([name, a.slice(eq + 1)]);
    else if (how === "=") { if (i + 1 < args.length) got.push([name, args[++i]]); else sure = false; }
    else {
      const from = got.push([name, true]) - 1;
      if (how === "*") while (i + 1 < args.length && !args[i + 1].startsWith("-")) { if (got[from][1] === true) got[from][1] = args[++i]; else got.push([name, args[++i]]); }
    }
  }
  return { sure, all: (...names) => got.filter(([n]) => names.includes(n)).map(([, v]) => v) };
}

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A settings file: an object, {} when it isn't there, null when it can't be told what it says.
function json(text) {
  if (typeof text !== "string") return null;
  if (!text.trim()) return {};
  try { const v = JSON.parse(text); return object(v) ? v : null; } catch { return null; }
}
// Programs whose own work is to run what the command line or a file tells them: shells, languages, and those that start
// another program. A rule that lets one through with whatever follows lets everything through, so nothing is asked any more.
// Two words: only that one of a program's commands does. A tool that can be talked into it by an option (git -c, make) isn't here.
const RUNS = new Set([
  ..."sh bash zsh dash ksh fish csh tcsh pwsh powershell cmd busybox".split(" "),
  ..."node nodejs deno bun tsx ts-node python pypy ruby perl php lua osascript tclsh Rscript awk gawk".split(" "),
  ..."env npx bunx pnpx uvx xargs parallel sudo doas su ssh eval exec command builtin source . find nohup setsid time timeout nice watch script stdbuf caffeinate arch xcrun open".split(" "),
  "npm exec", "npm x", "pnpm exec", "pnpm dlx", "yarn exec", "yarn dlx", "bun run", "bun x", "deno run", "deno eval", "uv run", "pipx run", "docker run", "docker exec", "podman run", "podman exec", "launchctl submit",
]);
const ANYWHERE = new Set(["find", "ssh", "eval"]); // whatever is said first, what follows can still be a command
// words: those a rule fixes. open: anything may follow. cut: the last one may go on (Bash(pyth*)).
function runsAnything(words, open, cut) {
  for (let ws = words, first = true; ; first = false) {
    while (/^([A-Za-z_]\w*=|\d+[smhd]?$)/.test(ws[0] ?? "")) ws = ws.slice(1); // A=1, and how long for `timeout`
    if (!ws.length) return open || !first;
    if (ws[0].startsWith("-")) return open ? !(ws[0] === "-m" && ws.length > (cut ? 2 : 1)) : ws.length === 1 && /^-\w*[ce]$/.test(ws[0]); // python -m pytest
    const name = base(ws[0]), plain = RUNS.has(name) ? name : name.replace(/[\d.]+$/, ""); // python3.12
    if (cut && ws.length === 1) return [...RUNS].some((r) => r.startsWith(name));
    if (RUNS.has(`${plain} ${ws[1]}`)) ws = ws.slice(2);
    else if (!RUNS.has(plain)) return open && ws.length === (cut ? 2 : 1) && [...RUNS].some((r) => r.startsWith(`${plain} ${ws[1] ?? ""}`)); // npm *
    else if (open && ANYWHERE.has(plain)) return true;
    else ws = ws.slice(1);
  }
}
// Whether an allow rule lets a whole tool through (Bash, Bash(*), *, command(*), Edit(/**)), or a program that can run anything:
// Bash(bash), Bash(python3 -c:*), Bash(env *). Antigravity's command(x) lets through whatever begins with x.
function wide(rule) {
  const m = /^([^(]*)\((.*)\)$/s.exec(String(rule).trim());
  if (!m || !/[\p{L}\p{N}]/u.test(m[2])) return true;
  if (!["Bash", "PowerShell", "command"].includes(m[1])) return false;
  const more = /:\*$/.test(m[2]), said = m[2].replace(/:\*$/, ""), star = said.indexOf("*"), fixed = star < 0 ? said : said.slice(0, star);
  return runsAnything(fixed.split(/\s+/).filter(Boolean), more || star >= 0 || m[1] === "command", star >= 0 && /\S$/.test(fixed));
}
const wideAllow = (allow) => allow !== undefined && (!Array.isArray(allow) || allow.some(wide));

const NEVER = ["bypassPermissions", "dontAsk"], MANUAL = ["manual", "default"];
function claudeAsks(flags, texts) {
  const inline = flags.all("--settings"), all = [...texts, ...inline.map((v) => (/^\s*\{/.test(v) ? v : null))].map(json); // a file of its own isn't read
  let sure = flags.sure && !all.includes(null), manual = false;
  const modes = [];
  for (const s of all.filter(Boolean)) {
    const p = s.permissions ?? {};
    if (!object(p)) { sure = false; continue; }
    if (p.defaultMode !== undefined) modes.push(p.defaultMode);
    if (s.disableAutoMode === "disable" || p.disableAutoMode === "disable") manual = true; // then it starts in manual by itself
    const box = s.sandbox, hooks = s.hooks;
    if (wideAllow(p.allow) || hooks?.PreToolUse || hooks?.PermissionRequest) sure = false;
    if (box?.enabled && box.autoAllowBashIfSandboxed !== false) sure = false;
    if (Object.values(s.enabledPlugins ?? {}).some(Boolean)) sure = false;
  }
  // Allowed by a flag: "Bash Edit", "Bash(git log *),Read".
  if (flags.all("--allowedTools", "--allowed-tools").some((v) => String(v).split(/[,\s]+(?![^(]*\))/).filter(Boolean).some(wide))) sure = false;
  const said = flags.all("--permission-mode").slice(-1), mode = said.length ? said : modes;
  const may = flags.all("--allow-dangerously-skip-permissions").length > 0; // one key away from never asking
  if (mode.length && (mode.every((m) => NEVER.includes(m)) || (may && said.length))) return "never";
  if (may || (!said.length && flags.all("-r", "--resume", "-c", "--continue").length)) sure = false;
  return sure && (mode.length ? mode.every((m) => MANUAL.includes(m)) : manual) ? "yes" : "unknown";
}

const bare = (v) => { const m = /^(?:"([^"]*)"|'([^']*)'|([^#]*))/.exec(v.trim()); return (m[1] ?? m[2] ?? m[3]).trim(); };
// What config.toml sets, as [whole key, value], a table as a key too: `own` under [profiles.<profile>], without that in front,
// and `top`. Only as much of TOML as that needs: a value of another form comes out as a word nothing here knows.
const PART = `(?:"[^"]*"|'[^']*'|[\\w-]+)`, KEY = `${PART}(?:\\s*\\.\\s*${PART})*`;
const LONG = new RegExp(`^(\\s*${KEY}\\s*=\\s*)(?:"""[^]*?"""|'''[^]*?''')`, "gm");
const TABLE = new RegExp(`^\\s*\\[+\\s*(${KEY})\\s*\\]`), PAIR = new RegExp(`^\\s*(${KEY})\\s*=\\s*(.*)$`);
function toml(text, profile) {
  const top = [], own = [], name = (k) => k.replace(/["'\s]/g, ""), mine = `profiles.${profile}`;
  let under = "", found = false;
  const add = (key, value) => {
    if (profile !== undefined && (key === mine || key.startsWith(`${mine}.`))) { found = true; own.push([key.slice(mine.length + 1), value]); } else top.push([key, value]);
  };
  // A text of several lines, only where a value begins: the marks may stand in a comment or in another text.
  const lines = text.replace(LONG, '$1""');
  for (const l of lines.split(/\r?\n/)) {
    const table = TABLE.exec(l), pair = PAIR.exec(l);
    if (table) { under = `${name(table[1])}.`; add(under.slice(0, -1), "(a table)"); } else if (pair) add(under + name(pair[1]), bare(pair[2]));
  }
  // What this can't read: a key with a \ in it, and those marks anywhere else.
  const odd = /"""|'''/.test(lines) || /^[^#=\n]*\\[^=\n]*[=\]]/m.test(lines);
  return { top, own, found, odd, hooks: [...top, ...own].some(([k]) => /^hooks(\.(PreToolUse|PermissionRequest)|$)/.test(k)) };
}
// Whether each rule of a .rules file that lets commands through names at least two words of them: one, like bash, is anything.
// A rule without a decision lets through, and one that's written another way isn't known.
function narrowRules(text) {
  if (typeof text !== "string") return false;
  const WORD = `(?:"[^"\\\\]*"|'[^'\\\\]*'|\\[[^\\[\\]]*\\])`, two = new RegExp(`\\bpattern\\s*=\\s*\\[\\s*${WORD}\\s*,\\s*${WORD}`);
  return text.replace(/^\s*#.*$/gm, "").split(/\bprefix_rule\b/).slice(1).every((r) => /\bdecision\s*=\s*["'](prompt|forbidden)["']/.test(r) || two.test(r));
}
function codexAsks(flags, texts) {
  let sure = flags.sure && texts.every((t) => typeof t === "string");
  const given = flags.all("-c", "--config").map((v) => { const i = v.indexOf("="); return [v.slice(0, i).trim(), bare(v.slice(i + 1))]; });
  const read = texts.filter((t) => typeof t === "string"), of = (pairs, key) => pairs.filter(([k]) => k === key).map(([, v]) => v);
  const profile = flags.all("-p", "--profile").pop() ?? of(given, "profile").pop() ?? read.flatMap((t) => of(toml(t).top, "profile")).pop();
  const files = read.map((t) => toml(t, profile)), own = files.flatMap((f) => f.own), pairs = [...given, ...own, ...files.flatMap((f) => f.top)];
  if (files.some((f) => f.hooks || f.odd) || (profile !== undefined && !files.some((f) => f.found))) sure = false;
  // On its command line, what else could change who's asked.
  if (given.some(([k]) => /^(permissions|projects|hooks|apps|features|mcp_servers|profiles|approval_policy\.)/.test(k))) sure = false;
  const boxes = [...flags.all("-s", "--sandbox"), ...of(pairs, "sandbox_mode")];
  if (boxes.some((v) => !["read-only", "workspace-write"].includes(v))) sure = false; // with no sandbox there's little left to ask about
  if (of(pairs, "default_permissions").some((v) => ![":read-only", ":workspace"].includes(v)) || of(pairs, "approvals_reviewer").some((v) => v !== "user")) sure = false;
  // A connector's tools that run unasked, and more folders to write to, also in a table that's written on one line.
  if (pairs.some(([k, v]) => (/approval_mode$/.test(k) && !["prompt", "writes"].includes(v)) || /(^|\.)writable_roots$/.test(k) || /^[[{].*(approval_mode|writable_roots)/.test(v)) || flags.all("--add-dir").length) sure = false;
  const flag = [...flags.all("-a", "--ask-for-approval"), ...of(given, "approval_policy")], mine = of(own, "approval_policy");
  const policies = flag.length ? flag : of(pairs, "approval_policy");
  const never = (list) => list.length > 0 && list.every((v) => v === "never");
  if (never(policies) || (!flag.length && never(mine))) return "never";
  if (pairs.some(([k]) => k.startsWith("approval_policy."))) sure = false;
  return sure && policies.every((v) => v === "on-request" || v === "untrusted") ? "yes" : "unknown";
}

function agyAsks(flags, texts) {
  const inline = flags.all("--settings").map((v) => (/^\s*\{/.test(v) ? v : null)), all = [...texts, ...inline];
  const read = all.map(json), over = inline.map(json).filter(Boolean);
  let sure = flags.sure && !read.includes(null) && !all.some((t) => t?.includes('"PreToolUse"')); // a hook may answer for the person
  // What --settings names counts before the file.
  const said = (key) => { const at = (list) => list.filter((s) => s && s[key] !== undefined).map((s) => s[key]), own = at(over); return own.length ? own : at(read); };
  const tools = said("toolPermission"), modes = said("agentMode");
  if (tools.length && tools.every((v) => v === "always-proceed")) return "never";
  if (tools.length && tools.every((v) => v === "strict")) return sure ? "yes" : "unknown";
  if (tools.some((v) => v !== "request-review") || flags.all("--mode").length) sure = false;
  if (read.some((s) => s?.permissions !== undefined && (!object(s.permissions) || wideAllow(s.permissions.allow)))) sure = false;
  return sure && modes.length && modes.every((v) => v === "" || v === "default") ? "yes" : "unknown";
}

const LOOKS = { claude: claudeAsks, codex: codexAsks, agy: agyAsks };

// argv: the whole command, with env's words and the launcher's. files: { claude, codex, agy }, each a text or a list of them,
// as settingsFor names them: "" for a file that isn't there, null for one that's there and can't be read.
export function asksOf(argv, files = {}) {
  const ws = (argv ?? []).map(String), at = programAt(ws), program = base(ws[at]);
  if (program === "pi" || (skipKnown(ws) && !skipStart(ws))) return "never";
  if (!Object.hasOwn(LOOKS, program)) return "unknown";
  const flags = flagsIn(program, ws.slice(at + 1));
  // By a path it may be anyone's script of that name.
  if (ws[at] !== program || ws.slice(0, at).some((w) => w.includes("=") && MOVES.test(w))) flags.sure = false;
  return LOOKS[program](flags, [files[program] ?? null].flat());
}

// folder and each one above it, up to the home folder and without that one (its settings are the person's own).
function above(folder, home) {
  const out = [];
  for (let d = folder; d && d !== home; d = d.slice(0, d.lastIndexOf("/"))) out.push(d);
  return out.length ? out : [folder];
}
// The files that say whether a program asks, for one started in that folder. config: the folder of the account it starts on
// (Claude's CLAUDE_CONFIG_DIR, Codex's CODEX_HOME, Antigravity's HOME), when it isn't the main one. checkout: a worktree's
// main checkout, where Claude keeps the project's settings.local.json. profile: Codex's -p.
export function settingsFor(program, { home, folder, config, checkout, profile }) {
  const up = folder ? above(folder, home) : [];
  if (program === "claude") {
    const own = config || `${home}/.claude`, managed = "/Library/Application Support/ClaudeCode";
    // managed-settings.d is a folder: when it's there it can't be read like a file, and that's "can't tell".
    return [`${own}/settings.json`, `${own}/remote-settings.json`, ...(folder ? [`${folder}/.claude/settings.json`] : []),
      ...[...up, ...(checkout ? [checkout] : [])].map((d) => `${d}/.claude/settings.local.json`),
      `${managed}/managed-settings.json`, `${managed}/managed-settings.d`, "/Library/Managed Preferences/com.anthropic.claudecode.plist"];
  }
  if (program === "codex") {
    const own = config || `${home}/.codex`;
    return [`${own}/config.toml`, ...(profile ? [`${own}/${profile}.config.toml`] : []), `${own}/managed_config.toml`,
      ...up.map((d) => `${d}/.codex/config.toml`), "/etc/codex/config.toml", "/etc/codex/managed_config.toml",
      // Folders, like managed-settings.d above; asksRead looks into them when it can.
      ...[own, ...up.map((d) => `${d}/.codex`), "/etc/codex"].map((d) => `${d}/rules`)];
  }
  if (program === "agy") {
    const own = `${config || home}/.gemini`;
    // projects is a folder, like managed-settings.d above; asksRead looks into it when it can.
    return [`${own}/antigravity-cli/settings.json`, `${own}/config/hooks.json`, `${own}/config/projects`, ...up.map((d) => `${d}/.agents/hooks.json`)];
  }
  return [];
}

// asksOf with the files read. read(path): the text, null when there's no such file, and it throws when there is one that
// can't be read. list(path), for Antigravity's projects and Codex's rules: the names in a folder, null when there's no such
// folder, and it throws likewise; without it, a folder of them that's there makes it "unknown".
export async function asksRead(argv, { home, folder, config }, read, list) {
  const ws = (argv ?? []).map(String), at = programAt(ws), program = base(ws[at]);
  if (!Object.hasOwn(LOOKS, program)) return asksOf(ws);
  const text = async (path) => { try { return (await read(path)) ?? ""; } catch { return null; } };
  // A project may hold permissions of its own, and which one a start takes isn't told: each has to be no more than a name.
  const plain = async (path) => { const p = json(await text(path)); return p !== null && Object.keys(p).every((k) => k === "id" || k === "name"); };
  const narrow = async (path) => !path.endsWith(".rules") || narrowRules(await text(path));
  const every = (fits) => async (path) => { try { return (await Promise.all(((await list(path)) ?? []).map((n) => fits(`${path}/${n}`)))).every(Boolean) ? "" : null; } catch { return null; } };
  const folderOf = (path) => (!list ? null : program === "agy" && path.endsWith("/.gemini/config/projects") ? every(plain) : program === "codex" && path.endsWith("/rules") ? every(narrow) : null);
  let checkout, profile;
  if (program === "claude" && folder) {
    for (const d of above(folder, home)) {
      const git = await text(`${d}/.git`);
      if (git === "") continue;
      const main = /^gitdir:\s*(.+)\/\.git\/worktrees\/[^/]+\s*$/.exec(git ?? "")?.[1]; // null: a folder, so a checkout of its own
      if (main) checkout = main.startsWith("/") ? main : `${d}/${main}`;
      break;
    }
  }
  if (program === "codex") {
    const named = flagsIn("codex", ws.slice(at + 1)).all("-p", "--profile").pop();
    if (named && !/[\\/]/.test(named)) profile = named;
  }
  const texts = await Promise.all(settingsFor(program, { home, folder, config, checkout, profile }).map((path) => (folderOf(path) ?? text)(path)));
  return asksOf(ws, { [program]: texts });
}
