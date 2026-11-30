// Agent Skills on this Mac, as plain data and rules: which folders each agent reads, which
// skills reach which agent, what's wrong (old copies loaded as skills, two copies, broken
// links), and the steps a share / claude-only / fix / remove takes, with the step that undoes each.
// No imports, so `node --test` can test it. cli.js does the disk.
//
// The agent table is RESEARCH.md section 3 (2026-11-30: Claude 2.1.328, Codex 0.160.0,
// Pi 1.6.0, Antigravity 1.5.20, OpenCode 1.18.30, Grok 1.0.40). Folders are relative to the
// home folder (mac) or the repo (repo), in each agent's own reading order. A folder belongs
// to a group: "claude" (.claude/skills), "shared" (.agents/skills) or "own" (the agent's own).

export const AGENTS = [
  { id: "claude", name: "Claude", bin: "claude",
    mac: [["claude", ".claude/skills"]],
    repo: [["claude", ".claude/skills"]],
    plugins: "claude", builtin: null, nested: false },
  // Codex lists every copy it finds (no dedupe by name), so a skill may have one entry
  // among its folders. ~/.codex/skills is its deprecated user folder, still loaded.
  { id: "codex", name: "Codex", bin: "codex", listsTwice: true,
    mac: [["shared", ".agents/skills"], ["own", ".codex/skills"]],
    repo: [["shared", ".agents/skills"], ["own", ".codex/skills"]],
    plugins: "codex", builtin: ".codex/skills/.system", nested: false },
  // Pi: first found wins; the same folder through two links counts once.
  { id: "pi", name: "Pi", bin: "pi",
    mac: [["own", ".pi/agent/skills"], ["shared", ".agents/skills"]],
    repo: [["own", ".pi/skills"], ["shared", ".agents/skills"]],
    plugins: null, builtin: null, nested: false },
  // Antigravity reads ~/.agents/skills since 1.5.16 (its embedded changelog; ~/.gemini wins).
  { id: "agy", name: "Antigravity", bin: "agy",
    mac: [["own", ".gemini/antigravity-cli/skills"], ["own", ".gemini/skills"], ["own", ".gemini/config/skills"], ["own", ".gemini/antigravity/skills"], ["shared", ".agents/skills"]],
    repo: [["shared", ".agents/skills"]],
    plugins: null, builtin: ".gemini/antigravity-cli/builtin/skills", nested: false },
  // OpenCode and Grok walk into a skill folder: every SKILL.md below it loads as a skill.
  { id: "opencode", name: "OpenCode", bin: "opencode",
    mac: [["claude", ".claude/skills"], ["shared", ".agents/skills"], ["own", ".config/opencode/skills"], ["own", ".config/opencode/skill"]],
    repo: [["claude", ".claude/skills"], ["shared", ".agents/skills"], ["own", ".opencode/skills"]],
    plugins: null, builtin: null, nested: true },
  { id: "grok", name: "Grok", bin: "grok",
    mac: [["own", ".grok/skills"], ["shared", ".agents/skills"], ["claude", ".claude/skills"]],
    repo: [["own", ".grok/skills"], ["shared", ".agents/skills"], ["claude", ".claude/skills"]],
    plugins: "claude", builtin: ".grok/bundled/skills", nested: true },
];
export const IDS = AGENTS.map((a) => a.id);
export const byId = Object.fromEntries(AGENTS.map((a) => [a.id, a]));
export const SHARED = ".agents/skills";
export const CLAUDE = ".claude/skills";
// The group an agent reads that a skill it can't see is missing from.
export const primaryGroup = (id) => (id === "claude" ? "claude" : "shared");
// Every folder of a scope, once, with its group: [{ rel, group, agents: [ids] }].
export function folders(scope) {
  const out = new Map();
  for (const a of AGENTS) for (const [group, rel] of a[scope]) {
    if (!out.has(rel)) out.set(rel, { rel, group, agents: [] });
    out.get(rel).agents.push(a.id);
  }
  return [...out.values()];
}
// Folders where a real skill folder moves out to .agents/skills instead of getting a second
// entry: the agent there lists both.
export const movesOut = (scope) => AGENTS.filter((a) => a.listsTwice).flatMap((a) => a[scope].filter(([g]) => g === "own").map(([, rel]) => rel));

// Where the usual installs put a binary, besides PATH (the mod's PATH may be short).
export const USUAL_BINS = [".local/bin", ".bun/bin", ".opencode/bin", "/opt/homebrew/bin", "/usr/local/bin"];
// Gemini CLI loads skills from 0.23 on.
export const GEMINI_SKILLS = [0, 23, 0];
export function versionBelow(v, min) {
  const p = String(v ?? "").split(/[.-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((p[i] ?? 0) !== min[i]) return (p[i] ?? 0) < min[i]; }
  return false;
}
export function notes({ gemini, hidden }) {
  if (!gemini || gemini === "none" || (hidden ?? []).includes("gemini")) return [];
  return versionBelow(gemini, GEMINI_SKILLS) ? [`Gemini CLI ${gemini} can't load skills. Update it to 0.23 or later to use them.`] : [];
}
// Shown agents: installed and not hidden in Settings > Agents, in the table's order.
export const shown = (installed, hidden) => IDS.filter((id) => (installed ?? []).includes(id) && !(hidden ?? []).includes(id));
export function hiddenOf(text) {
  try { const o = JSON.parse(text); return Array.isArray(o?.hidden) ? o.hidden.filter((x) => typeof x === "string") : []; } catch { return []; }
}

// --- Paths without node:path ------------------------------------------------------------

const sepOf = (p) => (/^[A-Za-z]:\\/.test(p) || (p.includes("\\") && !p.includes("/")) ? "\\" : "/");
export function join(a, ...rest) {
  const s = sepOf(a);
  let out = a.replace(/[\\/]+$/, "");
  for (const r of rest) out += s + String(r).replace(/^[\\/]+|[\\/]+$/g, "").replace(/[\\/]/g, s);
  return out;
}
export const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
export const dirname = (p) => { const t = p.replace(/[\\/]+$/, ""); const i = Math.max(t.lastIndexOf("/"), t.lastIndexOf("\\")); return i <= 0 ? t.slice(0, i + 1) || t : t.slice(0, i); };
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const inside = (p, dir) => { const a = norm(p), d = norm(dir); return a === d || a.startsWith(d + "/"); };
// `to` as seen from folder `from` (both absolute, posix): ../../x.
export function relative(from, to) {
  const f = norm(from).split("/").filter(Boolean), t = norm(to).split("/").filter(Boolean);
  let i = 0;
  while (i < f.length && i < t.length && f[i] === t[i]) i++;
  return [...Array(f.length - i).fill(".."), ...t.slice(i)].join("/") || ".";
}

// --- SKILL.md and agent settings ---------------------------------------------------------

// The frontmatter description, cut to its first sentence or line, at most 160 characters.
export function description(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(String(text ?? ""));
  if (!m) return "";
  const lines = m[1].split(/\r?\n/);
  let d = "";
  for (let i = 0; i < lines.length; i++) {
    const k = /^description:\s*(.*)$/.exec(lines[i]);
    if (!k) continue;
    let v = k[1].trim();
    if (/^[>|][-+]?$/.test(v) || v === "") {
      const block = [];
      for (let j = i + 1; j < lines.length && (/^\s/.test(lines[j]) || lines[j] === ""); j++) block.push(lines[j].trim());
      v = block.join(" ").trim();
    } else if (/^["']/.test(v)) {
      const q = v[0];
      let s = v.slice(1);
      for (let j = i + 1; !s.includes(q) && j < lines.length; j++) s += " " + lines[j].trim();
      v = s.slice(0, s.lastIndexOf(q) >= 0 ? s.lastIndexOf(q) : s.length);
      if (q === '"') v = v.replace(/\\"/g, '"'); else v = v.replace(/''/g, "'");
    }
    d = v;
    break;
  }
  d = d.replace(/\s+/g, " ").trim();
  const sentence = /^(.+?[.!?])(\s|$)/.exec(d);
  if (sentence && sentence[1].length >= 20) d = sentence[1];
  return d.length > 160 ? d.slice(0, 159).replace(/\s+\S*$/, "") + "…" : d;
}

// Codex's [[skills.config]] entries in config.toml: [{ path?, name?, enabled }].
export function codexSkillConfig(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (/^\[/.test(line)) { cur = line === "[[skills.config]]" ? {} : null; if (cur) out.push(cur); continue; }
    if (!cur) continue;
    const m = /^(path|name|enabled)\s*=\s*(.+)$/.exec(line);
    if (!m) continue;
    const v = m[2].trim();
    if (m[1] === "enabled") cur.enabled = v !== "false";
    else cur[m[1]] = tomlString(v);
  }
  return out.map((e) => ({ enabled: e.enabled !== false, ...(e.path ? { path: e.path } : {}), ...(e.name ? { name: e.name } : {}) }));
}
function tomlString(v) {
  if (v.startsWith('"')) return v.slice(1, v.lastIndexOf('"') > 0 ? v.lastIndexOf('"') : undefined).replace(/\\\\/g, "\\").replace(/\\"/g, '"');
  if (v.startsWith("'")) return v.slice(1, v.lastIndexOf("'") > 0 ? v.lastIndexOf("'") : undefined);
  return v;
}
// Grok's [skills] disabled = ["a", "b"] in ~/.grok/config.toml.
export function grokDisabled(text) {
  let inSkills = false;
  const t = String(text ?? "");
  const lines = t.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^\[/.test(line)) { inSkills = line === "[skills]"; continue; }
    if (!inSkills || !/^disabled\s*=/.test(line)) continue;
    let s = line.replace(/^disabled\s*=\s*/, "");
    for (let j = i + 1; !s.includes("]") && j < lines.length; j++) s += lines[j];
    return [...s.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
  }
  return [];
}
// A Codex config.toml with every path under oldDir (a skill folder that moved) put under newDir.
// null when nothing names it.
export function codexMovePaths(text, oldDir, newDir) {
  const t = String(text ?? "");
  const esc = oldDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^(\\s*path\\s*=\\s*["'])${esc}(/[^"']*)?(["'])`, "gm");
  if (!re.test(t)) return null;
  return t.replace(re, (_m, a, rest, q) => `${a}${newDir}${rest ?? ""}${q}`);
}

// Off: per agent, names and paths (folders or SKILL.md files) turned off in its settings.
// off = { codex: { names, paths, on? }, claude: { names }, pi: { paths }, agy: { names }, grok: { names }, opencode: { names } }
export function isOff(off, agent, name, paths) {
  const o = off?.[agent];
  if (!o) return false;
  const ps = new Set((paths ?? []).flatMap((p) => [norm(p), norm(p) + "/SKILL.md"]));
  if (agent === "codex" && Array.isArray(o.entries)) {
    // The last matching entry wins.
    let res = false;
    for (const e of o.entries) {
      if ((e.name && e.name === name) || (e.path && ps.has(norm(e.path)))) res = !e.enabled;
    }
    return res;
  }
  if ((o.names ?? []).includes(name)) return true;
  return (o.paths ?? []).some((p) => ps.has(norm(p)));
}

// --- The model --------------------------------------------------------------------------
//
// A scan (cli.js) is
//   { scope: "mac"|"repo", root, entries: [{ name, path, rel, group, link, target, real }],
//     broken: [{ name, path, rel, target }], info: { <real>: { description, hash, backups: n,
//     backupsDir, nested: n } }, readOnly: [{ name, folder, source, agents, description }],
//     lock: [names], claudeOnly: [names], off, shown: [ids], home,
//     other: [{ name, path }] (anything else in an agent folder: a file, a folder without SKILL.md),
//     dirReal: { <agent folder>: <its real path> } }
// `rel` is the agent folder an entry sits in (relative, as in AGENTS); `real` the realpath.

// The folders inside `root` that agents read (for "own copy").
const agentFolderAbs = (scan) => folders(scan.scope).map((f) => join(scan.root, f.rel));

export function reachOf(scan, name, entries, readOnlyRow) {
  const reach = {}, via = {}, off = [];
  for (const a of AGENTS) {
    let found = null;
    if (readOnlyRow) {
      if (readOnlyRow.agents.includes(a.id)) found = { group: readOnlyRow.source };
    } else {
      for (const [group, rel] of a[scan.scope]) {
        if (entries.some((e) => e.rel === rel && e.real)) { found = { group }; break; }
      }
    }
    if (!found) { reach[a.id] = "no"; via[a.id] = primaryGroup(a.id); continue; }
    const paths = readOnlyRow ? [readOnlyRow.folder] : entries.flatMap((e) => [e.path, e.real]);
    if (isOff(scan.off, a.id, name, paths)) { reach[a.id] = "off"; off.push(a.id); } else reach[a.id] = "yes";
    via[a.id] = found.group;
  }
  return { reach, via, off };
}

// The real folder to show for a name with several: outside the agent folders first (a skills
// repo), then .agents/skills, .claude/skills, the rest.
export function preferred(scan, reals) {
  const abs = agentFolderAbs(scan);
  const rank = (r) => {
    if (!abs.some((d) => inside(r, d))) return 0;
    if (inside(r, join(scan.root, SHARED))) return 1;
    if (inside(r, join(scan.root, CLAUDE))) return 2;
    if (movesOut(scan.scope).some((rel) => inside(r, join(scan.root, rel)))) return 4;
    return 3;
  };
  return [...reals].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))[0];
}

// npx skills keys its lock file by the SKILL.md name but installs into sanitizeName(name) (npx
// skills 1.5.18, dist/cli.mjs), so "PDF Tools" sits in pdf-tools. The lock key for a folder name:
// the same name first, else one that npx would install there. null when none.
export const sanitizeName = (n) => String(n).toLowerCase().replace(/[^a-z0-9._]+/g, "-").replace(/^[.\-]+|[.\-]+$/g, "").substring(0, 255) || "unnamed-skill";
export function lockKeyOf(keys, name) {
  const ks = keys ?? [];
  return ks.includes(name) ? name : ks.find((k) => sanitizeName(k) === name) ?? null;
}

function sourceOf(scan, name, real) {
  if (scan.scope === "repo") return { source: "project", sourceDir: null };
  if (lockKeyOf(scan.lock, name) != null) return { source: "npx", sourceDir: null };
  const own = agentFolderAbs(scan).some((d) => inside(real, d));
  return own ? { source: "own", sourceDir: null } : { source: "repo", sourceDir: dirname(real) };
}

export function build(scan) {
  const shownIds = scan.shown ?? IDS;
  const names = [...new Set(scan.entries.filter((e) => e.real).map((e) => e.name))].sort();
  const skills = [], problems = [];
  const claudeOnly = new Set(scan.claudeOnly ?? []);
  const sees = (r, id) => r[id] === "yes" || r[id] === "off";
  const tag = scan.scope === "repo" ? `@${scan.root}` : "";
  for (const name of names) {
    const entries = scan.entries.filter((e) => e.name === name && e.real);
    const reals = [...new Set(entries.map((e) => e.real))];
    const folder = preferred(scan, reals);
    const info = scan.info?.[folder] ?? {};
    const { reach, via, off } = reachOf(scan, name, entries, null);
    const co = scan.scope === "mac" && claudeOnly.has(name);
    const gap = !co && shownIds.some((id) => reach[id] === "no");
    skills.push({
      name, description: info.description ?? "", folder, ...sourceOf(scan, name, folder),
      entries: entries.map((e) => ({ path: e.path, link: e.link, target: e.link ? e.target : null })),
      reach, via, off, claudeOnly: co, readOnly: false, gap,
    });
    const affected = (pred) => shownIds.filter((id) => sees(reach, id) && pred(byId[id]));
    // Copies: several real folders under one name.
    if (reals.length > 1) {
      const hashes = new Set(reals.map((r) => scan.info?.[r]?.hash ?? r));
      const same = hashes.size === 1 && !hashes.has(undefined);
      const kind = same ? "same-copies" : "differing-copies";
      // One copy inside another (a link to a subfolder of a skill): nothing automatic.
      const fix = nestedCopies(reals) ? null : same ? "fix" : "keep";
      problems.push({ id: `${kind}:${name}${tag}`, kind, skill: name, agents: affected(() => true), count: reals.length, paths: reals, fix, ...(tag ? { repo: scan.root } : {}) });
    }
    for (const r of reals) {
      const ri = scan.info?.[r] ?? {};
      const n = reals.length > 1 ? `:${reals.indexOf(r) + 1}` : "";
      if (ri.backups > 0) problems.push({ id: `backups:${name}${n}${tag}`, kind: "backups", skill: name, agents: affected((a) => a.nested), count: ri.backups, paths: [ri.backupsDir ?? join(r, "backups")], fix: "fix", ...(tag ? { repo: scan.root } : {}) });
      if (ri.nested > 0) problems.push({ id: `nested:${name}${n}${tag}`, kind: "nested", skill: name, agents: affected((a) => a.nested), count: ri.nested, paths: [r], fix: null, ...(tag ? { repo: scan.root } : {}) });
    }
  }
  // Broken links, numbered when one name has several.
  const seen = {};
  for (const b of scan.broken ?? []) {
    seen[b.name] = (seen[b.name] ?? 0) + 1;
    const total = scan.broken.filter((x) => x.name === b.name).length;
    const readers = AGENTS.filter((a) => a[scan.scope].some(([, rel]) => rel === b.rel)).map((a) => a.id);
    problems.push({ id: `broken-link:${b.name}${total > 1 ? `:${seen[b.name]}` : ""}${tag}`, kind: "broken-link", skill: b.name, agents: shownIds.filter((id) => readers.includes(id)), count: 1, paths: [b.path], fix: "fix", target: b.target, ...(tag ? { repo: scan.root } : {}) });
  }
  // Plugins and built-ins: read-only rows (a name may be both a Claude and a Codex plugin).
  for (const r of scan.scope === "mac" ? scan.readOnly ?? [] : []) {
    const { reach, via, off } = reachOf(scan, r.name, [], r);
    skills.push({ name: r.name, description: r.description ?? "", folder: r.folder, source: r.source, sourceDir: null,
      entries: [{ path: r.folder, link: false, target: null }], reach, via, off, claudeOnly: false, readOnly: true, gap: false });
  }
  return { skills, problems };
}

export function summary(skills) {
  return { total: skills.length, gaps: skills.filter((s) => s.gap).length, readOnly: skills.filter((s) => s.readOnly).length };
}

// --- Plans ------------------------------------------------------------------------------
//
// A step is { op, path, target? } plus what must be on disk right before it:
//   link    path → target         expect: nothing at path
//   unlink  path (was → target)   expect: a link at path reading target
//   move    path → target         expect: a real folder at path, nothing at target
//   trash   path                  expect: a real folder at path. It goes to ~/.herdr/trash (cli.js
//                                 adds `to`), so undo can always bring it back
//   config  path, from → to       Codex's config.toml: `path = "<from>…"` lines become <to>, done
//                                 on the file as it is then (nothing when no line names it)
//   lock    path, name, from → to  npx skills' lock file: the entry `name` of `skills` ({ value } or
//                                 null) becomes `to` (null: taken out; { value }: put back at the
//                                 end), done on the file as it is then, the rest of it kept
//   mark / unmark  target (a skill name) in the Claude-only list
// Plans throw PlanError with one plain sentence (and `why`, the short reason share --all gives
// when it leaves a skill out).

export class PlanError extends Error { constructor(msg, why) { super(msg); this.why = why ?? msg; } }

// Where a scope's shared and Claude folders are, which folders a real folder moves out of, and
// each agent folder's real path (a link from one to the other makes them one folder).
export function scopeDirs(scan) {
  const shared = join(scan.root, SHARED), claude = join(scan.root, CLAUDE);
  const realOf = (d) => scan.dirReal?.[d] ?? d;
  return {
    shared, claude, rel: scan.scope === "repo", realOf,
    out: movesOut(scan.scope).map((rel) => join(scan.root, rel)),
    alias: norm(realOf(shared)) === norm(realOf(claude)),
  };
}
// A link's target as written: relative inside a repo (so the repo can move), worked out from the
// folder's real path; absolute otherwise.
export const linkTarget = (scope, at, to) => (scope.rel ? relative(scope.realOf(dirname(at)), to) : to);

// Two copies where one sits inside the other.
export const nestedCopies = (reals) => reals.some((a) => reals.some((b) => a !== b && inside(a, b)));

function entriesFor(scan, name) {
  const all = scan.entries.filter((e) => e.name === name);
  if (!all.some((e) => e.real)) throw new PlanError(`There's no skill named ${name}.`);
  return all.filter((e) => e.real);
}
function oneCopy(entries, name) {
  const reals = [...new Set(entries.map((e) => e.real))];
  if (nestedCopies(reals)) throw new PlanError(`One copy of ${name} sits inside another; sort that out by hand.`, `${name} has one copy inside another`);
  if (reals.length > 1) throw new PlanError(`${name} has ${reals.length} copies; keep one first.`, `${name} has two copies to sort out first`);
  return reals[0];
}
const isIn = (e, dir) => norm(dirname(e.path)) === norm(dir);
// Anything at `at` the plan didn't count on (a file, an empty folder, a broken link, a name that
// differs only in case), apart from the paths in `except` (taken away earlier in the plan).
function blocked(scan, scope, at, except = new Set()) {
  const dir = norm(scope.realOf(dirname(at))), n = base(at).toLowerCase();
  const all = [...scan.entries, ...(scan.broken ?? []), ...(scan.other ?? [])];
  return all.some((x) => !except.has(x.path) && base(x.path).toLowerCase() === n && norm(scope.realOf(dirname(x.path))) === dir);
}
function free(scan, scope, at, name, except) {
  if (blocked(scan, scope, at, except)) throw new PlanError(`There's already something else at ${at}, so ${name} wasn't shared.`, `${name} has something else in the way where its link goes`);
}

// Re-point every link (of any name) that reads something inside `from`, a folder that moves to `to`.
function relinkMoved(steps, scan, scope, from, to, skip) {
  for (const e of scan.entries) {
    if (!e.link || skip.has(e.path) || !e.real || !inside(e.real, from)) continue;
    const dest = to + e.real.slice(norm(from).length);
    steps.push({ op: "unlink", path: e.path, target: e.target });
    steps.push({ op: "link", path: e.path, target: linkTarget(scope, e.path, dest) });
    skip.add(e.path);
  }
}
function configStep(codexConfig, from, to) {
  if (codexConfig?.text == null || codexMovePaths(codexConfig.text, from, to) == null) return [];
  return [{ op: "config", path: codexConfig.path, from, to }];
}

// After share, each shown agent can use the skill: its folder in (or linked from) .agents/skills
// and linked from .claude/skills. A real folder in Codex's own folder moves to .agents/skills
// (Codex would list a second entry); a link there goes once .agents/skills has the skill.
// `codexConfig` is { path, text } of Codex's config.toml (mac), so an "off" by path follows a move.
export function sharePlan(scan, name, codexConfig) {
  const entries = entriesFor(scan, name);
  let real = oneCopy(entries, name);
  const scope = scopeDirs(scan);
  const steps = [];
  const inShared = entries.find((e) => isIn(e, scope.shared));
  const inClaude = entries.find((e) => isIn(e, scope.claude));
  const outReal = entries.find((e) => !e.link && scope.out.some((d) => isIn(e, d)));
  const touched = new Set();
  let shared = inShared;
  if (outReal) {
    // Codex's own folder holds the real one: it moves to .agents/skills (a link there first goes).
    if (inShared) { steps.push({ op: "unlink", path: inShared.path, target: inShared.target }); touched.add(inShared.path); }
    const to = join(scope.shared, name);
    free(scan, scope, to, name, touched);
    steps.push({ op: "move", path: outReal.path, target: to });
    steps.push(...configStep(codexConfig, outReal.path, to));
    relinkMoved(steps, scan, scope, outReal.real, to, touched);
    real = to;
    shared = { path: to };
  } else if (!inShared) {
    const at = join(scope.shared, name);
    free(scan, scope, at, name);
    steps.push({ op: "link", path: at, target: linkTarget(scope, at, real) });
    shared = { path: at };
  }
  // .claude/skills and .agents/skills as one folder (a link between them): one entry serves both.
  if (!inClaude && !scope.alias) {
    const at = join(scope.claude, name);
    free(scan, scope, at, name);
    steps.push({ op: "link", path: at, target: linkTarget(scope, at, real) });
  }
  // Links in Codex's own folder: .agents/skills has it now, so they'd be a second entry.
  for (const e of entries) {
    if (e.link && scope.out.some((d) => isIn(e, d)) && shared && !touched.has(e.path)) {
      steps.push({ op: "unlink", path: e.path, target: e.target });
    }
  }
  if ((scan.claudeOnly ?? []).includes(name) && scan.scope === "mac") steps.push({ op: "unmark", target: name });
  return steps;
}

// Claude only: the mark, and the .agents/skills entry goes. A real folder there moves to
// .claude/skills (its link there goes first); links that pointed into it follow it.
// Not for a skill npx skills installed (its next update would put it back for everyone).
export function claudeOnlyPlan(scan, name) {
  const entries = entriesFor(scan, name);
  const real = oneCopy(entries, name);
  if (lockKeyOf(scan.lock, name) != null) throw new PlanError(`${name} came from npx skills, which would give it to every agent again on its next update; remove it with npx skills instead.`);
  const scope = scopeDirs(scan);
  if (scope.alias) throw new PlanError(`Here ~/.agents/skills and ~/.claude/skills are one folder, so ${name} can't be kept for Claude alone.`);
  const steps = [];
  const inShared = entries.find((e) => isIn(e, scope.shared));
  const inClaude = entries.find((e) => isIn(e, scope.claude));
  if (inShared && inShared.link) {
    steps.push({ op: "unlink", path: inShared.path, target: inShared.target });
    if (!inClaude) {
      const at = join(scope.claude, name);
      free(scan, scope, at, name);
      steps.push({ op: "link", path: at, target: linkTarget(scope, at, real) });
    }
  } else if (inShared) {
    const to = join(scope.claude, name);
    const touched = new Set();
    if (inClaude) { steps.push({ op: "unlink", path: inClaude.path, target: inClaude.target }); touched.add(inClaude.path); }
    free(scan, scope, to, name, touched);
    steps.push({ op: "move", path: inShared.path, target: to });
    relinkMoved(steps, scan, scope, inShared.real, to, touched);
  } else if (!inClaude) {
    const at = join(scope.claude, name);
    free(scan, scope, at, name);
    steps.push({ op: "link", path: at, target: linkTarget(scope, at, real) });
  }
  if (!(scan.claudeOnly ?? []).includes(name)) steps.push({ op: "mark", target: name });
  return steps;
}
export function claudeOnlyClearPlan(scan, name) {
  return (scan.claudeOnly ?? []).includes(name) ? [{ op: "unmark", target: name }] : [];
}

// A folder outside the agent folders, for every agent: a link in .agents/skills and one in
// .claude/skills. A skill already there by that name and folder: share; another folder: refused.
export function addPlan(scan, name, dir, codexConfig) {
  const same = scan.entries.filter((e) => e.name === name && e.real);
  if (same.length && !same.every((e) => norm(e.real) === norm(dir))) throw new PlanError(`There's already a skill named ${name} (${same[0].real}).`);
  if (same.length) return sharePlan(scan, name, codexConfig);
  const scope = scopeDirs(scan);
  const steps = [];
  for (const d of scope.alias ? [scope.shared] : [scope.shared, scope.claude]) {
    const at = join(d, name);
    free(scan, scope, at, name);
    steps.push({ op: "link", path: at, target: linkTarget(scope, at, dir) });
  }
  return steps;
}

// Several real copies of one name down to one: `keep` (a copy's real folder; the preferred
// one when null). Copies inside agent folders go to the trash and a link to the kept one takes
// their place (none in Codex's own folder, where .agents/skills covers it); copies outside
// (a skills repo) stay where they are, only the links to them change. A kept copy in Codex's
// own folder moves to .agents/skills. Copies inside one another: refused.
export function copiesPlan(scan, name, keep, codexConfig) {
  const entries = entriesFor(scan, name);
  const reals = [...new Set(entries.map((e) => e.real))];
  if (reals.length < 2) throw new PlanError(`${name} has one copy now.`);
  if (nestedCopies(reals)) throw new PlanError(`One copy of ${name} sits inside another; sort that out by hand.`);
  const k = keep ?? preferred(scan, reals);
  if (!reals.some((r) => norm(r) === norm(k))) throw new PlanError(`${k} isn't one of ${name}'s copies.`);
  const scope = scopeDirs(scan);
  const abs = agentFolderAbs(scan);
  const steps = [];
  const freed = [];
  for (const r of reals) {
    if (norm(r) === norm(k)) continue;
    const owner = entries.find((e) => !e.link && norm(e.real) === norm(r));
    if (owner && abs.some((d) => isIn(owner, d))) { steps.push({ op: "trash", path: owner.path }); freed.push(owner.path); }
  }
  let keepPath = k;
  const keepEntry = entries.find((e) => !e.link && norm(e.real) === norm(k));
  const sharedFree = !entries.some((e) => isIn(e, scope.shared)) || freed.some((p) => norm(dirname(p)) === norm(scope.shared))
    || entries.some((e) => isIn(e, scope.shared) && e.link);
  if (keepEntry && scope.out.some((d) => isIn(keepEntry, d)) && sharedFree) {
    const sharedLink = entries.find((e) => isIn(e, scope.shared) && e.link);
    if (sharedLink) steps.push({ op: "unlink", path: sharedLink.path, target: sharedLink.target });
    const to = join(scope.shared, name);
    free(scan, scope, to, name, new Set([...freed, ...(sharedLink ? [sharedLink.path] : [])]));
    steps.push({ op: "move", path: keepEntry.path, target: to });
    steps.push(...configStep(codexConfig, keepEntry.path, to));
    keepPath = to;
  }
  const done = new Set(steps.filter((s) => s.op === "unlink").map((s) => s.path));
  // Links: each one that doesn't read the kept folder (or read the moved one) now does.
  for (const e of entries) {
    if (!e.link || done.has(e.path)) continue;
    const toKept = norm(e.real) === norm(k) && norm(keepPath) === norm(k);
    if (toKept) continue;
    steps.push({ op: "unlink", path: e.path, target: e.target });
    if (!scope.out.some((d) => isIn(e, d))) steps.push({ op: "link", path: e.path, target: linkTarget(scope, e.path, keepPath) });
  }
  for (const p of freed) {
    if (scope.out.some((d) => norm(dirname(p)) === norm(d))) continue;
    if (norm(p) === norm(keepPath)) continue;
    steps.push({ op: "link", path: p, target: linkTarget(scope, p, keepPath) });
  }
  return steps;
}

// Remove: every agent loses the skill. Every link of that name in the scope's agent folders goes;
// a real folder in an agent folder (the skill's own copy, also when the agent folder itself links
// into a dotfiles repo) goes to the trash, and links of other names that read something inside it go
// too (they'd be left broken). A folder only links reach (a skills repo, another skill's folder) is
// never touched, only the links to it go. An npx skill also leaves the npx lock file (`lock` step,
// that one entry), and a Claude-only mark is cleared. Codex's [[skills.config]] lines naming the
// folder stay (harmless; undo brings the folder back to them).
// `lock` is { path, real, text } of npx skills' lock file (mac). Refused: a name with no folder of
// yours, anything outside the home folder (an entry, its folder, the lock file).
// { steps, removes: { trash: [paths], keeps: [real folders], also: [other skills that go too],
//   npx: bool }, where } (`where`: the kept folders that are another skill's, not a skills repo).
export function removeFate(scan, name, ctx = {}) {
  const entries = entriesFor(scan, name);
  const scope = scopeDirs(scan);
  const home = scan.home ?? scan.root;
  const at = (e) => `${norm(scope.realOf(dirname(e.path)))}/${base(e.path)}`; // one place on disk
  for (const e of entries) {
    const out = !inside(scope.realOf(dirname(e.path)), home) ? dirname(e.path) : !inside(e.real, home) ? e.real : null;
    if (out) throw new PlanError(`${name} is outside your home folder (${out}), so it was left alone.`, `${name} is outside your home folder`);
  }
  const unlinks = [], trash = [], seen = new Set();
  const unlink = (e) => { if (!seen.has(at(e))) { seen.add(at(e)); unlinks.push({ op: "unlink", path: e.path, target: e.target }); } };
  for (const e of entries) if (e.link) unlink(e);
  const reals = new Set();
  for (const e of entries) {
    if (e.link || reals.has(norm(e.real)) || seen.has(at(e))) continue;
    reals.add(norm(e.real)); seen.add(at(e));
    trash.push({ op: "trash", path: e.path });
  }
  // Links under another name reading into a folder that goes to the trash. A skill all of whose
  // places go that way is named (`also`).
  const otherNames = new Set();
  for (const e of scan.entries) {
    if (e.link && e.name !== name && e.real && [...reals].some((r) => inside(e.real, r))) { unlink(e); otherNames.add(e.name); }
  }
  const also = [...otherNames].filter((n) => scan.entries.filter((e) => e.name === n && e.real).every((e) => seen.has(at(e)))).sort();
  const keeps = [...new Set(entries.filter((e) => e.link && ![...reals].some((r) => inside(e.real, r))).map((e) => e.real))];
  const agentDirs = agentFolderAbs(scan).map((d) => scope.realOf(d));
  const where = keeps.filter((k) => agentDirs.some((d) => inside(k, d)));
  const steps = [...unlinks, ...trash];
  let npx = false;
  const key = scan.scope === "mac" ? lockKeyOf(scan.lock, name) : null;
  if (key != null && ctx.lock?.text != null) {
    if (!inside(ctx.lock.real ?? ctx.lock.path, home)) throw new PlanError(`${name}'s npx skills list (${ctx.lock.real ?? ctx.lock.path}) is outside your home folder, so it was left alone.`, `${name}'s npx skills list is outside your home folder`);
    let skills;
    try { skills = JSON.parse(ctx.lock.text)?.skills; } catch { throw new PlanError(`The npx skills list (${ctx.lock.path}) can't be read, so ${name} was left alone.`); }
    // `from` as { value }, so an entry whose value is null can come back too.
    if (skills && typeof skills === "object" && Object.prototype.hasOwnProperty.call(skills, key)) {
      steps.push({ op: "lock", path: ctx.lock.path, name: key, from: { value: skills[key] }, to: null });
      npx = true;
    }
  }
  if (scan.scope === "mac" && (scan.claudeOnly ?? []).includes(name)) steps.push({ op: "unmark", target: name });
  return { steps, removes: { trash: trash.map((t) => t.path), keeps, also, npx }, where };
}
export const removePlan = (scan, name, ctx) => removeFate(scan, name, ctx).steps;
// `removes` (and `removeWhy` when it would be refused) on each row of a list, from removeFate.
// Read-only rows: removes null, no reason.
export function withRemoves(scan, skills, ctx) {
  for (const k of skills) {
    if (k.readOnly) { k.removes = null; continue; }
    try { k.removes = removeFate(scan, k.name, ctx).removes; }
    catch (e) {
      if (!(e instanceof PlanError)) throw e;
      // The write's refusal is past tense ("…, so it was left alone."); the opened skill says it ahead.
      k.removes = null; k.removeWhy = e.message.replace(/, so (it|\S+) was left alone\.$/, ", so it can't be removed from here.");
    }
  }
  return skills;
}
// Several names' plans as one: links first, then the trash, the lock file, the marks; a place two
// plans share once. { steps, owner: [the name each step is for] }.
export function removeSteps(plans) {
  const rank = { unlink: 0, trash: 1, lock: 2, unmark: 3 };
  const out = [], seen = new Set();
  for (const { name, steps } of plans) for (const s of steps) {
    const key = `${s.op}\0${s.path ?? ""}\0${s.name ?? s.target ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ s, name });
  }
  out.sort((a, b) => rank[a.s.op] - rank[b.s.op]); // stable: each plan's order kept
  return { steps: out.map((x) => x.s), owner: out.map((x) => x.name) };
}
// npx skills' lock file with one entry of `skills` taken out (put null) or put back at the end (put
// { value }), keeping the other entries, the indentation and the line ends. null: nothing to change
// (already gone, or already there). Throws on a file that isn't JSON.
export function lockEdit(text, name, put) {
  const t = String(text ?? "");
  const obj = JSON.parse(t);
  if (!obj || typeof obj !== "object") throw new Error("not an object");
  const has = obj.skills && typeof obj.skills === "object" && Object.prototype.hasOwnProperty.call(obj.skills, name);
  if (put == null) { if (!has) return null; delete obj.skills[name]; }
  else { if (has) return null; if (!obj.skills || typeof obj.skills !== "object") obj.skills = {}; obj.skills[name] = put.value; }
  const indent = /\n([ \t]+)\S/.exec(t)?.[1];
  let out = JSON.stringify(obj, null, indent || undefined) + (/\n$/.test(t) ? "\n" : "");
  if (t.includes("\r\n")) out = out.replace(/\n/g, "\r\n");
  return out;
}
// "a", "a and b", "a, b and c".
const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
// What a remove did, in words. trashed: names with a folder in the trash; kept: names whose folder
// stays (only links went); both: trashed names whose skills-repo copy stays too; where: kept names
// whose folder is another skill's, not a skills repo; also: { name: [other skills that went with
// it] }; npx: names that left the npx list; repo: the repo's name, in a repo.
export function removeMessage({ removed, trashed = [], kept = [], npx = [], repo = null, both = [], where = [], also = {} }) {
  const n = removed.length;
  if (!n) return "Nothing was removed.";
  const what = n === 1 ? removed[0] : plural(n, "skill", "skills");
  const T = removed.filter((x) => trashed.includes(x)), K = removed.filter((x) => kept.includes(x) && !trashed.includes(x));
  const isWhere = (x) => repo || where.includes(x);
  const stays = (xs, one) => (xs.every(isWhere) ? (one ? "stays where it is" : "stay where they are") : (one ? "is still in your skills repo" : "are still in your skills repo"));
  let head, tail = "";
  if (!T.length) {
    head = repo ? `Removed ${what} from every agent in ${repo}.` : `Removed ${what} from every agent.`;
    if (!repo) tail = n === 1 ? ` Its folder ${stays(K, true)}.` : ` Their folders ${stays(K, false)}.`;
  } else if (!K.length) {
    head = `Removed ${what}.`;
    if (n === 1 && both.includes(T[0])) tail = ` Its own copy is in the Trash; ${where.includes(T[0]) ? "the other stays where it is" : "the skills repo's stays"}.`;
    else tail = n === 1 ? " Its folder is in the Trash." : " Their folders are in the Trash.";
  } else {
    head = `Removed ${what}.`;
    const t = T.length === 1 ? `${T[0]}'s ${both.includes(T[0]) ? "own copy" : "folder"} is in the Trash` : `${T.length} folders are in the Trash`;
    const k = K.length === 1 ? `${K[0]}'s ${stays(K, true)}` : `${K.length} ${T.length === 1 ? "others " : ""}${stays(K, false)}`;
    tail = ` ${t}; ${k}.`;
  }
  for (const x of removed) {
    const a = (also[x] ?? []).filter((y) => !removed.includes(y));
    if (a.length) tail += ` ${andList(a)} went too: ${a.length === 1 ? "it" : "they"} lived inside ${x}'s folder.`;
  }
  const N = removed.filter((x) => npx.includes(x));
  if (N.length) tail += n === 1 ? " It's off the npx skills list too." : ` ${andList(N)} ${N.length === 1 ? "is" : "are"} off the npx skills list too.`;
  return head + tail;
}

// A problem id: <kind>:<name>[:<n>][@<repo dir>].
export function parseId(id) {
  const s = String(id ?? "");
  const at = s.indexOf("@");
  const head = at >= 0 ? s.slice(0, at) : s;
  const repo = at >= 0 ? s.slice(at + 1) : null;
  const m = /^(backups|nested|broken-link|same-copies|differing-copies):([^:]+)(?::(\d+))?$/.exec(head);
  return m ? { kind: m[1], skill: m[2], n: m[3] ? Number(m[3]) : null, repo } : null;
}

// --- Undo -------------------------------------------------------------------------------

// The step that takes back a step that was done. null: it can't be.
export function inverse(s) {
  switch (s.op) {
    case "link": return { op: "unlink", path: s.path, target: s.target };
    case "unlink": return { op: "link", path: s.path, target: s.target };
    case "move": return { op: "move", path: s.target, target: s.path };
    case "trash": return s.to ? { op: "move", path: s.to, target: s.path } : null;
    case "config": return { op: "config", path: s.path, from: s.to, to: s.from };
    case "lock": return { op: "lock", path: s.path, name: s.name, from: s.to, to: s.from };
    case "mark": return { op: "unmark", target: s.target };
    case "unmark": return { op: "mark", target: s.target };
    default: return null;
  }
}
// The steps undo takes, last first ({ step, at }: `at` is the done step's place in the log), and
// any it can't take back.
export function undoPlan(log) {
  const all = log?.steps ?? [];
  const steps = [], lost = [];
  for (let at = all.length - 1; at >= 0; at--) {
    const inv = inverse(all[at]);
    if (inv) steps.push({ step: inv, at }); else lost.push(all[at]);
  }
  return { steps, lost };
}
// Folders a log put in ~/.herdr/trash: they go on to the system Trash once the next write
// replaces the log (undo can no longer want them).
export const trashedIn = (log) => (log?.steps ?? []).filter((s) => s.op === "trash" && s.to).map((s) => s.to);

// --- Words ------------------------------------------------------------------------------

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// skipped: [{ name, why }] (share --all's leftovers, each `why` a short clause).
export function shareMessage(names, skipped) {
  const main = names.length === 0 ? (skipped?.length ? "Nothing was shared" : "Nothing to share: every skill already reaches every agent.")
    : names.length === 1 ? `Every agent can use ${names[0]} now.` : `${plural(names.length, "skill", "skills")} reach every agent now.`;
  if (!skipped?.length) return main;
  return `${main.replace(/\.$/, "")}; left out: ${skipped.map((s) => s.why).join(", ")}.`;
}
// A sentence for copies a write put in ~/.herdr/trash.
export function trashNote(steps) {
  const n = steps.filter((s) => s.op === "trash").length;
  if (!n) return "";
  return ` ${n === 1 ? "The other copy waits" : `The other ${n} copies wait`} in ~/.herdr/trash, so Undo can put ${n === 1 ? "it" : "them"} back, and ${n === 1 ? "goes" : "go"} on to the Trash with your next change.`;
}

// A step the disk refused, in plain words: `folder` is the one that refused (already shortened
// to ~/…), `other` the second folder of a move. No system codes.
export function diskWords(code, folder, other) {
  switch (code) {
    case "EACCES": case "EPERM": case "EROFS": return `${folder} isn't writable.`;
    case "ENOSPC": case "EDQUOT": return "The disk is full.";
    case "ENOENT": return `${folder} isn't there any more.`;
    case "EEXIST": case "ENOTEMPTY": case "ENOTDIR": case "EISDIR": return `There's something else in ${folder} where it was going.`;
    case "EXDEV": return `${folder} and ${other ?? "the folder it goes to"} are on different disks, so it couldn't be moved.`;
    case "EBUSY": return `Something is using ${folder} right now.`;
    default: return `${folder} couldn't be changed.`;
  }
}
// A disk refusal's sentence, finished with what didn't happen: "~/.agents/skills isn't writable,
// so beta wasn't shared." (Whether anything changed is the page's to say, from `changed`.)
const NOT_DONE = { share: "wasn't shared", "claude-only": "wasn't kept for Claude only", fix: "wasn't mended", add: "wasn't added", remove: "wasn't removed" };
export function refusalSentence(words, cmd, name) {
  const w = String(words).replace(/\.$/, "");
  if (cmd === "undo") return `${w}, so the last change couldn't be put back.`;
  return name && NOT_DONE[cmd] ? `${w}, so ${name} ${NOT_DONE[cmd]}.` : `${w}.`;
}
