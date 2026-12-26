// git, answered from the run's own repos (the demo's or --state's): commits, branches and checkouts in memory, their
// files in files.mjs. What it can't answer it says so. A repo is described as demo.mjs does (see `repos` there).
import { createHash } from "node:crypto";
import { posix } from "node:path";

const sha = (s) => createHash("sha1").update(s).digest("hex");
const DAY = 86400e3;
const ok = (stdout = "", more = {}) => ({ code: 0, stdout, stderr: "", ...more });
const no = (stderr = "", code = 1) => ({ code, stdout: "", stderr: stderr && `${stderr}\n` });

// { main, remote, commits: Map(sha -> commit), refs: Map(name -> sha), trees: [{ path, head: branch | sha, gone? }] }
export function makeRepos(spec, host) {
  return Object.entries(spec ?? {}).map(([path, r]) => {
    const repo = { main: host.full(path), remote: r.remote ?? null, commits: new Map(), refs: new Map(), trees: [], base: r.base ?? "main", stash: 0, config: {} };
    const ids = new Map();
    for (const c of r.commits ?? []) {
      const parents = (c.parents ?? (c.after ? [c.after] : [])).map((p) => ids.get(p));
      const files = { ...repo.commits.get(parents[0])?.files };
      for (const [f, t] of Object.entries(c.files ?? {})) if (t === null) delete files[f]; else files[f] = t;
      const id = sha(`${path} ${c.id}`);
      ids.set(c.id, id);
      repo.commits.set(id, { id, parents, subject: c.subject ?? c.id, body: c.body ?? "", author: c.author ?? "Sam", email: "sam@hey.dev", at: host.made - (c.days ?? 1) * DAY, files });
    }
    for (const [b, c] of Object.entries(r.branches ?? {})) repo.refs.set(`refs/heads/${b}`, ids.get(c));
    for (const [b, c] of Object.entries(r.remotes ?? {})) repo.refs.set(`refs/remotes/origin/${b}`, ids.get(c));
    for (const [p, head] of [[path, r.head ?? repo.base], ...Object.entries(r.worktrees ?? {})]) addTree(host, repo, host.full(p), head);
    return repo;
  });
}
function addTree(host, repo, path, head) {
  const t = { path, head, index: { ...repo.commits.get(tip(repo, head))?.files } }, first = !repo.trees.length, name = posix.basename(path);
  repo.trees.push(t);
  for (const [f, text] of Object.entries(t.index)) if (!host.files.has(`${path}/${f}`)) host.files.write(`${path}/${f}`, text, repo.commits.get(tip(repo, head)).at);
  if (first) host.files.write(`${path}/.git/HEAD`, `ref: refs/heads/${head}\n`);
  else { host.files.write(`${path}/.git`, `gitdir: ${repo.main}/.git/worktrees/${name}\n`); host.files.write(`${repo.main}/.git/worktrees/${name}/gitdir`, `${path}/.git\n`); }
  return t;
}
const tip = (repo, head) => repo.refs.get(`refs/heads/${head}`) ?? (repo.commits.has(head) ? head : null);
const treeAt = (host, dir) => {
  const p = host.files.real(dir);
  let best = null;
  for (const r of host.repos) for (const t of r.trees) if ((p === t.path || p.startsWith(`${t.path}/`)) && t.path.length > (best?.tree.path.length ?? 0)) best = { repo: r, tree: t };
  return best;
};
function resolve(repo, tree, name) {
  const m = /^(.*?)((?:\^\{commit\}|\^\{\}|\^|~\d*)*)$/.exec(name);
  let id = null;
  const n = m[1] || "HEAD", up = /^(.*)@\{(u|upstream)\}$/.exec(n);
  if (up) { const u = upstream(repo, up[1] || tree.head); id = u ? repo.refs.get(u) : null; } else if (n === "HEAD" || n === "@") id = tip(repo, tree.head);
  else if (n === "MERGE_HEAD") id = tree.merging ?? null;
  else if (n === "origin/HEAD" || n === "refs/remotes/origin/HEAD") id = repo.refs.get(`refs/remotes/origin/${repo.base}`);
  else id = repo.refs.get(n) ?? repo.refs.get(`refs/heads/${n}`) ?? repo.refs.get(`refs/remotes/${n}`) ?? (/^[0-9a-f]{7,40}$/.test(n) ? [...repo.commits.keys()].find((k) => k.startsWith(n)) : null);
  for (const s of m[2].match(/\^(?!\{)|~\d*/g) ?? []) for (let i = s[0] === "~" ? Number(s.slice(1) || 1) : 1; i > 0 && id; i--) id = repo.commits.get(id)?.parents[0];
  return id ?? null;
}
const upstream = (repo, branch) => { const r = `refs/remotes/origin/${branch}`; return repo.refs.has(r) ? r : null; };
function reach(repo, ids) { const out = new Set(), todo = [...ids].filter(Boolean); while (todo.length) { const i = todo.pop(); if (out.has(i)) continue; out.add(i); todo.push(...repo.commits.get(i).parents); } return out; }
// The commits a rev-list or log names, newest first.
function commits(repo, tree, revs) {
  const yes = [], not = [];
  for (const r of revs) {
    const three = /^(.*)\.\.\.(.*)$/.exec(r), two = /^(.*?)\.\.(.*)$/.exec(r);
    const get = (x) => { const i = resolve(repo, tree, x || "HEAD"); if (!i) throw no(`fatal: bad revision '${r}'`, 128); return i; };
    if (three) { const a = get(three[1]), b = get(three[2]), both = reach(repo, [a]); yes.push(a, b); for (const x of reach(repo, [b])) if (both.has(x)) not.push(x); } else if (two) { not.push(get(two[1])); yes.push(get(two[2])); } else if (r[0] === "^") not.push(get(r.slice(1))); else yes.push(get(r));
  }
  const out = reach(repo, not);
  return [...reach(repo, yes)].filter((i) => !out.has(i)).map((i) => repo.commits.get(i)).sort((a, b) => b.at - a.at);
}
const mergeBase = (repo, a, b) => { const other = reach(repo, [b]); return [...reach(repo, [a])].filter((i) => other.has(i)).map((i) => repo.commits.get(i)).sort((x, y) => y.at - x.at)[0]?.id ?? null; };
const aheadBehind = (repo, a, b) => { const x = reach(repo, [a]), y = reach(repo, [b]); return [[...x].filter((i) => !y.has(i)).length, [...y].filter((i) => !x.has(i)).length]; };

// A checkout's files as they are now: { path: text }.
function working(host, tree) {
  const out = {}, pre = `${tree.path}/`;
  for (const p of host.files.under(tree.path)) if (p !== tree.path && !p.startsWith(`${pre}.git/`) && p !== `${pre}.git` && !host.files.isDir(p)) out[p.slice(pre.length)] = host.files.read(p);
  return out;
}
const ignored = (files, f) => (files[".gitignore"] ?? "").split("\n").filter(Boolean).some((g) => { const n = g.replace(/^\/|\/$/g, ""); return f === n || f.startsWith(`${n}/`) || f.split("/").includes(n) || (n.startsWith("*.") && f.endsWith(n.slice(1))); });
// [{ path, x, y }] as git status --porcelain has them (x: staged, y: not).
function status(host, repo, tree) {
  const head = repo.commits.get(tip(repo, tree.head))?.files ?? {}, idx = tree.index, now = working(host, tree), out = [];
  for (const f of [...new Set([...Object.keys(head), ...Object.keys(idx), ...Object.keys(now)])].sort()) {
    if (tree.unmerged?.includes(f)) { out.push({ path: f, x: "U", y: "U" }); continue; }
    const x = f in idx ? (f in head ? (idx[f] === head[f] ? " " : "M") : "A") : f in head ? "D" : " ";
    const y = f in now ? (f in idx ? (now[f] === idx[f] ? " " : "M") : "?") : f in idx ? "D" : " ";
    if (y === "?" && ignored(now, f)) continue;
    if (y === "?") { if (x === "D") out.push({ path: f, x, y: " " }); out.push({ path: f, x: "?", y: "?" }); } else if (x !== " " || y !== " ") out.push({ path: f, x, y });
  }
  return out.sort((a, b) => (a.x === "?") - (b.x === "?") || (a.path < b.path ? -1 : 1));
}
// The lines of a file's change: [{ s: " " | "+" | "-", t }].
export function changed(a, b) {
  const x = a ? a.replace(/\n$/, "").split("\n") : [], y = b ? b.replace(/\n$/, "").split("\n") : [];
  if (x.length * y.length > 4e6) return [...x.map((t) => ({ s: "-", t })), ...y.map((t) => ({ s: "+", t }))];
  const n = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) n[i][j] = x[i] === y[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { out.push({ s: " ", t: x[i++] }); j++; } else if (j >= y.length || (i < x.length && n[i + 1][j] >= n[i][j + 1])) out.push({ s: "-", t: x[i++] }); else out.push({ s: "+", t: y[j++] }); }
  return out;
}
function patch(f, a, b) {
  const all = changed(a, b), hunks = [];
  let oldAt = 1, newAt = 1, h = null, quiet = 0;
  const lead = [];
  for (const l of all) {
    if (l.s !== " ") { if (!h) { const before = lead.slice(-3); h = { o: oldAt - before.length, n: newAt - before.length, lines: before.map((t) => ` ${t}`) }; hunks.push(h); } h.lines.push(l.s + l.t); quiet = 0; } else if (h) { h.lines.push(` ${l.t}`); if (++quiet >= 6) { h.lines.splice(-3); h = null; lead.length = 0; } }
    if (l.s === " ") lead.push(l.t);
    if (l.s !== "+") oldAt++;
    if (l.s !== "-") newAt++;
  }
  if (h && quiet > 3) h.lines.splice(3 - quiet);
  const id = (t) => (t === undefined ? "0000000" : sha(t).slice(0, 7)), size = (x, no) => x.lines.filter((l) => l[0] !== no).length;
  return `diff --git a/${f} b/${f}\n${a === undefined ? "new file mode 100644\n" : b === undefined ? "deleted file mode 100644\n" : ""}index ${id(a)}..${id(b)}${a !== undefined && b !== undefined ? " 100644" : ""}\n--- ${a === undefined ? "/dev/null" : `a/${f}`}\n+++ ${b === undefined ? "/dev/null" : `b/${f}`}\n${hunks.map((x) => `@@ -${a === undefined ? 0 : x.o},${size(x, "+")} +${b === undefined ? 0 : x.n},${size(x, "-")} @@\n${x.lines.join("\n")}\n`).join("")}`;
}
function fields(format, repo, tree, host) {
  // git log's %-codes for a commit; for-each-ref's %(names) for a ref.
  const esc = (f) => f.replace(/%x([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))).replace(/%n/g, "\n");
  const day = (at) => new Date(at).toISOString().replace(/\.\d+Z$/, "+00:00");
  const rel = (at) => { const h = (host.now - at) / 3600e3; return h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes ago` : h < 36 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`; };
  return {
    log: (c) => esc(format).replace(/%([HhTPps]|[ac][nedItsr]|b|B|D|d|%)/g, (_m, k) => ({ H: c.id, h: c.id.slice(0, 7), T: sha(c.id), P: c.parents.join(" "), p: c.parents.map((x) => x.slice(0, 7)).join(" "), s: c.subject, b: c.body, B: `${c.subject}\n${c.body ? `\n${c.body}\n` : ""}`, D: [...repo.refs].filter(([, i]) => i === c.id).map(([r]) => r.replace(/^refs\/(heads|remotes)\//, "")).join(", "), d: "", "%": "%", an: c.author, cn: c.author, ae: c.email, ce: c.email, at: String(Math.floor(c.at / 1000)), ct: String(Math.floor(c.at / 1000)), aI: day(c.at), cI: day(c.at), ai: day(c.at), ci: day(c.at), ar: rel(c.at), cr: rel(c.at), ad: day(c.at), cd: day(c.at), as: day(c.at).slice(0, 10), cs: day(c.at).slice(0, 10) })[k] ?? _m),
    ref: (name, id) => {
      const c = repo.commits.get(id), local = name.replace("refs/heads/", ""), up = name.startsWith("refs/heads/") ? upstream(repo, local) : null;
      return format.replace(/%([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))).replace(/%\(([^)]+)\)/g, (_m, k) => {
        const ab = /^ahead-behind:(.*)$/.exec(k);
        if (ab) { const o = resolve(repo, tree, ab[1]); if (!o) throw no(`fatal: failed to find '${ab[1]}'`, 128); return aheadBehind(repo, id, o).join(" "); }
        const v = { refname: name, "refname:short": name === HEAD ? "origin" : name.replace(/^refs\/(heads|remotes)\//, ""), symref: name === HEAD ? `refs/remotes/origin/${repo.base}` : "", "upstream:remotename": up ? "origin" : "", "upstream:track,nobracket": up ? track(aheadBehind(repo, id, repo.refs.get(up))).slice(1, -1) : "", objectname: id, "objectname:short": id.slice(0, 7), "committerdate:unix": String(Math.floor(c.at / 1000)), "committerdate:iso-strict": day(c.at), "committerdate:relative": rel(c.at), "contents:subject": c.subject, subject: c.subject, authorname: c.author, upstream: up ?? "", "upstream:short": up?.replace("refs/remotes/", "") ?? "", "upstream:track": up ? track(aheadBehind(repo, id, repo.refs.get(up))) : "", worktreepath: repo.trees.find((t) => t.head === local && name.startsWith("refs/heads/"))?.path ?? "", HEAD: tree.head === local ? "*" : " " }[k];
        if (v === undefined) throw { none: true, note: `git's %(${k}) isn't in the stand-in` };
        return v;
      });
    },
  };
}
const HEAD = "refs/remotes/origin/HEAD";
const track = ([a, b]) => (a || b ? `[${[a && `ahead ${a}`, b && `behind ${b}`].filter(Boolean).join(", ")}]` : "");
export const READS = new Set("rev-parse symbolic-ref show-ref config remote for-each-ref rev-list log merge-base status diff show ls-files ls-tree check-ignore stash branch worktree merge-tree cat-file --version version --exec-path describe blame ls-remote check-ref-format diff-tree diff-index name-rev shortlog grep hash-object".split(" "));

// A git command's own words, without the options that come before them: { dir, verb, rest }.
export function split(args, cwd) {
  let dir = cwd, i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === "-C") dir = posix.resolve(dir, args[++i] ?? "."); else if (a === "-c" || a === "--git-dir" || a === "--work-tree") i++; else if (!a.startsWith("-") || ["--version", "--exec-path"].includes(a)) break;
  }
  return { dir, verb: args[i] ?? "", rest: args.slice(i + 1) };
}
export function writes(args) {
  const { verb, rest } = split(args, "/");
  if (!READS.has(verb)) return true;
  if (verb === "branch") return rest.some((a) => /^-([dDmMcC]|-delete|-move|-copy|-set-upstream.*|f)$/.test(a)) || (rest.length > 0 && !rest[0].startsWith("-"));
  if (verb === "worktree" || verb === "stash") return !["list", "show"].includes(rest[0]);
  if (verb === "remote") return ["add", "remove", "set-url", "set-head", "prune", "update"].includes(rest[0]);
  if (verb === "config") return !rest.some((a) => a.startsWith("--get") || a === "--list" || a === "-l" || a === "get") && rest.filter((a) => !a.startsWith("-")).length > 1;
  return verb === "symbolic-ref" && rest.filter((a) => !a.startsWith("-")).length > 1;
}

export function git(host, args, { cwd }) {
  const { dir, verb, rest } = split(args, cwd);
  if (verb === "--version" || verb === "version") return ok("git version 2.50.1\n");
  if (verb === "--exec-path") return ok("/usr/libexec/git-core\n");
  if (!host.files.isDir(dir)) return no(`fatal: cannot change to '${dir}': No such file or directory`, 128);
  const at = treeAt(host, dir);
  if (verb === "check-ref-format") return /^[^\s~^:?*[\\]+$/.test(rest.at(-1) ?? "") && !/\.\.|\/$|\.lock$|^-/.test(rest.at(-1)) ? ok() : no();
  if (!at) return verb === "config" ? no() : no("fatal: not a git repository (or any of the parent directories): .git", 128);
  const odd = Object.hasOwn(FLAGS, verb) ? before(rest).find((a) => a.startsWith("-") && a !== "-" && !FLAGS[verb].test(a)) : null;
  if (odd) return { none: true, note: `git ${verb} ${odd} isn't in the stand-in` };
  try { const r = Object.hasOwn(VERBS, verb) ? VERBS[verb](host, at.repo, at.tree, rest, dir) : null; return r ?? { none: true }; } catch (e) { if (e && (e.code !== undefined || e.none) && !(e instanceof Error)) return e; throw e; }
}
const before = (rest) => { const i = rest.indexOf("--"); return i < 0 ? rest : rest.slice(0, i); };
// The options each command knows here; another one is said, never passed over.
const FLAGS = {
  "rev-parse": /^(--(show-toplevel|git-common-dir|git-dir|absolute-git-dir|git-path|is-inside-work-tree|is-bare-repository|show-prefix|show-superproject-working-tree|path-format=absolute|verify|quiet|end-of-options|symbolic-full-name|short(=\d+)?|abbrev-ref(=\w+)?)|-q)$/,
  "symbolic-ref": /^(--short|--quiet|-q)$/, "show-ref": /^(--verify|--quiet|-q|--heads|--branches)$/, config: /^(--get|--local|--global|--type=\w+|--bool)$/, "for-each-ref": /^--(format|sort|count)(=.*)?$/s,
  "rev-list": /^--(count|left-right|not|remotes(=\w+)?|all|branches|no-merges|end-of-options)$/, log: /^(-z|-n|-\d+|-n\d+|--(format|pretty|max-count)(=.*)?|--no-merges|--oneline|--no-color|--no-show-signature|--no-decorate|--end-of-options)$/s,
  "merge-base": /^--is-ancestor$/, status: /^(--porcelain(=v[12])?|-s|-sb|-b|--short|--branch|-z|-u(all|no|normal)|--untracked-files=\w+|--no-renames|--ignore-submodules(=\w+)?|--no-ahead-behind)$/,
  diff: /^(-z|--(no-index|cached|staged|numstat|name-only|name-status|shortstat|stat(=.*)?|quiet|exit-code|diff-filter=\w+|no-ext-diff|no-textconv|no-color|no-renames|end-of-options|ignore-submodules(=\w+)?|submodule=\w+|src-prefix=.*|dst-prefix=.*)|-U3|--unified=3|-M)$/,
  "ls-files": /^(-z|-s|-c|-o|-i|--(others|ignored|cached|stage|exclude-standard|directory|error-unmatch|no-empty-directory|full-name)|-[co]+)$/, branch: /^(-d|-D|--delete|--show-current|--list|--no-color|--force|--no-track)$/, "check-ignore": /^(-q|--quiet|--no-index)$/,
};
const lines = (l) => (l.length ? `${l.join("\n")}\n` : "");
const plain = (rest) => rest.filter((a) => !a.startsWith("-"));
const opt = (rest, name) => { const i = rest.findIndex((a) => a === name || a.startsWith(`${name}=`)); return i < 0 ? null : rest[i] === name ? rest[i + 1] : rest[i].slice(name.length + 1); };
const VERBS = {
  "rev-parse": (host, repo, tree, rest, dir) => {
    const out = [], quiet = rest.includes("-q") || rest.includes("--quiet"), first = tree === repo.trees[0], own = first ? `${repo.main}/.git` : `${repo.main}/.git/worktrees/${posix.basename(tree.path)}`;
    let short = false, abbrev = false, full = false;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === "--git-path") { out.push(`${own}/${rest[++i]}`); continue; }
      const v = { "--show-toplevel": tree.path, "--git-common-dir": `${repo.main}/.git`, "--git-dir": own, "--absolute-git-dir": own, "--is-inside-work-tree": "true", "--is-bare-repository": "false", "--show-prefix": dir === tree.path ? "" : `${dir.slice(tree.path.length + 1)}/`, "--show-superproject-working-tree": null }[a];
      if (v !== undefined) { if (v !== null) out.push(v); continue; }
      if (a.startsWith("--short")) { short = true; continue; }
      if (a.startsWith("--abbrev-ref")) { abbrev = true; continue; }
      if (a === "--symbolic-full-name") { full = true; continue; }
      if (a.startsWith("-")) continue;
      if (abbrev) { const u = /^(.*)@\{(u|upstream)\}$/.exec(a); if (u) { const r = upstream(repo, u[1] || tree.head); if (!r) return no("fatal: no upstream configured", 128); out.push(r.replace("refs/remotes/", "")); continue; } if (a === "HEAD") { out.push(tip(repo, tree.head) === tree.head ? "HEAD" : tree.head); continue; } }
      const id = resolve(repo, tree, a);
      if (full && id) { const u = /@\{(u|upstream)\}$/.test(a) ? upstream(repo, a.replace(/@\{.*$/, "") || tree.head) : a === "HEAD" ? `refs/heads/${tree.head}` : [`refs/heads/${a}`, `refs/remotes/${a}`, a].find((r) => repo.refs.has(r)); if (u && repo.refs.has(u)) { out.push(u); continue; } out.push(a === "HEAD" ? "HEAD" : ""); continue; }
      if (!id) return no(quiet ? "" : `fatal: Needed a single revision`, quiet ? 1 : 128);
      out.push(short ? id.slice(0, 7) : id);
    }
    return ok(lines(out));
  },
  "symbolic-ref": (_h, repo, tree, rest) => {
    const name = plain(rest)[0], short = rest.includes("--short");
    if (name === "refs/remotes/origin/HEAD") return repo.refs.has(`refs/remotes/origin/${repo.base}`) ? ok(`${short ? "" : "refs/remotes/"}origin/${repo.base}\n`) : no("", 1);
    if (name !== "HEAD" || !repo.refs.has(`refs/heads/${tree.head}`)) return no("", 1);
    return ok(`${short ? "" : "refs/heads/"}${tree.head}\n`);
  },
  "show-ref": (_h, repo, _t, rest) => { const want = plain(rest); const hit = [...repo.refs].filter(([r]) => !want.length || want.includes(r)); return hit.length ? ok(rest.includes("--quiet") ? "" : lines(hit.map(([r, i]) => `${i} ${r}`))) : no(); },
  config: (_h, repo, _t, rest) => {
    const key = plain(rest)[0] ?? "", b = /^branch\.(.+)\.(remote|merge)$/.exec(key);
    const v = key === "remote.origin.url" ? repo.remote : b ? (upstream(repo, b[1]) ? (b[2] === "remote" ? "origin" : `refs/heads/${b[1]}`) : null) : { "user.name": "Sam", "user.email": "sam@hey.dev", "core.bare": "false" }[key] ?? repo.config[key];
    return v ? ok(`${v}\n`) : no();
  },
  remote: (_h, repo, _t, rest) => (rest[0] === "get-url" ? (repo.remote ? ok(`${repo.remote}\n`) : no("error: No such remote 'origin'", 2)) : !rest.length || rest[0] === "-v" ? ok(repo.remote ? (rest[0] ? `origin\t${repo.remote} (fetch)\norigin\t${repo.remote} (push)\n` : "origin\n") : "") : null),
  "for-each-ref": (host, repo, tree, rest) => {
    const f = fields(opt(rest, "--format") ?? "%(objectname) commit\t%(refname)", repo, tree, host), want = plain(rest).filter((a) => a !== opt(rest, "--format") && a !== opt(rest, "--sort") && a !== opt(rest, "--count"));
    const main = repo.refs.get(`refs/remotes/origin/${repo.base}`);
    let refs = [...repo.refs, ...(main ? [[HEAD, main]] : [])].filter(([r]) => !want.length || want.some((w) => r === w || r.startsWith(`${w.replace(/\/$/, "")}/`) || (w.includes("*") && new RegExp(`^${w.replace(/\*/g, "[^/]*")}$`).test(r)))).sort(([a], [b]) => (a < b ? -1 : 1));
    if (/^-committerdate/.test(opt(rest, "--sort") ?? "")) refs.sort(([, a], [, b]) => repo.commits.get(b).at - repo.commits.get(a).at);
    if (opt(rest, "--count")) refs = refs.slice(0, Number(opt(rest, "--count")));
    return ok(lines(refs.map(([r, i]) => f.ref(r, i))));
  },
  "rev-list": (_h, repo, tree, rest) => {
    let off = false;
    const some = (re) => [...repo.refs.keys()].filter((r) => re.test(r)), revs = [];
    for (const a of rest) {
      if (a === "--not") { off = !off; continue; }
      const l = a.startsWith("--remotes") ? some(/^refs\/remotes\//) : a === "--branches" ? some(/^refs\/heads\//) : a === "--all" ? [...repo.refs.keys()] : a.startsWith("-") ? [] : [a];
      revs.push(...l.map((r) => (off ? `^${r}` : r)));
    }
    if (rest.includes("--left-right")) { const [a, b] = revs[0].split("..."), x = resolve(repo, tree, a), y = resolve(repo, tree, b); if (!x || !y) return no("fatal: bad revision", 128); return ok(`${aheadBehind(repo, x, y).join("\t")}\n`); }
    const all = commits(repo, tree, revs);
    return ok(rest.includes("--count") ? `${all.length}\n` : lines(all.map((c) => c.id)));
  },
  log: (host, repo, tree, rest) => {
    const cut = rest.indexOf("--"), of = cut < 0 ? rest : rest.slice(0, cut), paths = cut < 0 ? [] : rest.slice(cut + 1), z = of.includes("-z");
    const f = opt(of, "--format") ?? opt(of, "--pretty"), max = of.map((a) => /^-(?:n|-max-count=)?(\d+)$/.exec(a)?.[1]).find(Boolean) ?? (of.includes("-n") ? of[of.indexOf("-n") + 1] : null);
    const revs = plain(of).filter((a) => a !== f && !/^\d+$/.test(a));
    if (!resolve(repo, tree, revs[0]?.replace(/\.\..*/, "") || "HEAD")) return no("fatal: your current branch does not have any commits yet", 128);
    let all = commits(repo, tree, revs.length ? revs : ["HEAD"]);
    if (of.includes("--no-merges")) all = all.filter((c) => c.parents.length < 2);
    if (paths.length) all = all.filter((c) => { const was = repo.commits.get(c.parents[0])?.files ?? {}; return paths.some((p) => [...new Set([...Object.keys(was), ...Object.keys(c.files)])].some((k) => (k === p || k.startsWith(`${p}/`)) && was[k] !== c.files[k])); });
    if (max) all = all.slice(0, Number(max));
    const one = fields((f ?? (of.includes("--oneline") ? "%h %s" : "commit %H%nAuthor: %an <%ae>%nDate:   %ad%n%n    %s%n")).replace(/^t?format:/, ""), repo, tree, host).log;
    return ok(z ? all.map(one).join("\0") + (all.length ? "\0" : "") : lines(all.map(one)));
  },
  "merge-base": (_h, repo, tree, rest) => { const [a, b] = plain(rest).map((r) => resolve(repo, tree, r)); if (!a || !b) return no("fatal: Not a valid object name", 128); if (rest.includes("--is-ancestor")) return reach(repo, [b]).has(a) ? ok() : no(); const m = mergeBase(repo, a, b); return m ? ok(`${m}\n`) : no(); },
  status: (host, repo, tree, rest) => {
    const cut = rest.indexOf("--"), only = cut < 0 ? [] : rest.slice(cut + 1);
    let all = status(host, repo, tree);
    if (only.length) all = all.filter((s) => only.some((p) => s.path === p || s.path.startsWith(`${p}/`)));
    if (rest.some((a) => a === "-uno" || a === "--untracked-files=no")) all = all.filter((s) => s.x !== "?");
    // Without -uall, a folder with nothing tracked in it is one line.
    if (!rest.some((a) => a === "-uall" || a === "--untracked-files=all")) { const seen = new Set(); all = all.flatMap((s) => { if (s.x !== "?") return [s]; const parts = s.path.split("/"), n = parts.findIndex((_, i) => i < parts.length - 1 && !Object.keys(tree.index).some((k) => k.startsWith(`${parts.slice(0, i + 1).join("/")}/`))); const p = n < 0 ? s.path : `${parts.slice(0, n + 1).join("/")}/`; if (seen.has(p)) return []; seen.add(p); return [{ ...s, path: p }]; }); }
    const v2 = rest.some((a) => a === "--porcelain=v2"), z = rest.includes("-z"), out = [], branch = rest.some((a) => a === "--branch" || a === "-b" || a === "-sb"), up = upstream(repo, tree.head), id = tip(repo, tree.head);
    const ab = up ? aheadBehind(repo, id, repo.refs.get(up)) : null;
    if (branch && v2) out.push(`# branch.oid ${id ?? "(initial)"}`, `# branch.head ${tree.head}`, ...(up ? [`# branch.upstream ${up.replace("refs/remotes/", "")}`, `# branch.ab +${ab[0]} -${ab[1]}`] : []));
    else if (branch) out.push(`## ${tree.head}${up ? `...${up.replace("refs/remotes/", "")}${track(ab) ? ` ${track(ab)}` : ""}` : ""}`);
    for (const s of all) out.push(!v2 ? `${s.x}${s.y} ${s.path}` : s.x === "?" ? `? ${s.path}` : s.x === "U" ? `u UU N... 100644 100644 100644 100644 ${sha("a")} ${sha("b")} ${sha("c")} ${s.path}` : `1 ${s.x}${s.y} N... 100644 100644 100644 ${sha("a")} ${sha("b")} ${s.path}`.replace(/^1 (.)(.)/, (_m, a, b) => `1 ${a === " " ? "." : a}${b === " " ? "." : b}`));
    if (!rest.some((a) => a.startsWith("--porcelain") || a === "-s" || a === "--short" || a === "-sb")) return ok(`On branch ${tree.head}\n${all.length ? "Changes not staged for commit\n" : "nothing to commit, working tree clean\n"}`);
    return ok(z ? out.map((l) => `${l}\0`).join("") : lines(out));
  },
  diff: (host, repo, tree, rest) => {
    const cut = rest.indexOf("--"), of = cut < 0 ? rest : rest.slice(0, cut), paths = cut < 0 ? [] : rest.slice(cut + 1), revs = plain(of), z = of.includes("-z");
    if (of.includes("--no-index")) { const [a, b] = [...revs, ...paths], t = (p) => (p === "/dev/null" ? undefined : host.files.read(posix.resolve(tree.path, p)) ?? undefined); return { code: t(a) === t(b) ? 0 : 1, stdout: patch(b.replace(/^\//, ""), t(a), t(b)), stderr: "" }; }
    const filesOf = (r) => { const i = resolve(repo, tree, r || "HEAD"); if (!i) throw no(`fatal: bad revision '${r}'`, 128); return repo.commits.get(i).files; };
    let a, b, range = revs[0] ?? "";
    const known = Object.keys(tree.index), now = working(host, tree), tracked = Object.fromEntries(Object.entries(now).filter(([k]) => known.includes(k)));
    if (range.includes("...")) { const [x, y] = range.split("...").map((r) => resolve(repo, tree, r || "HEAD")); if (!x || !y) throw no(`fatal: bad revision '${range}'`, 128); a = repo.commits.get(mergeBase(repo, x, y))?.files ?? {}; b = repo.commits.get(y).files; } else if (range.includes("..")) { const [x, y] = range.split(".."); a = filesOf(x); b = filesOf(y); } else if (revs.length > 1) { a = filesOf(revs[0]); b = filesOf(revs[1]); } else if (of.includes("--cached") || of.includes("--staged")) { a = filesOf(range); b = tree.index; } else { a = range ? filesOf(range) : tree.index; b = tracked; }
    if (opt(of, "--diff-filter") === "U") return ok(lines(tree.unmerged ?? []));
    const all = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((f) => a[f] !== b[f] && (!paths.length || paths.some((p) => p === "." || f === p || f.startsWith(`${p.replace(/\/$/, "")}/`))));
    const count = (f) => { const c = changed(a[f], b[f]); return [c.filter((l) => l.s === "+").length, c.filter((l) => l.s === "-").length]; };
    const end = z ? "\0" : "\n", letter = (f) => (!(f in a) ? "A" : !(f in b) ? "D" : "M");
    if (of.includes("--quiet") || of.includes("--exit-code")) return { code: all.length ? 1 : 0, stdout: "", stderr: "" };
    if (of.includes("--numstat")) return ok(all.map((f) => `${count(f).join("\t")}\t${f}${end}`).join(""));
    if (of.includes("--name-only")) return ok(all.map((f) => f + end).join(""));
    if (of.includes("--name-status")) return ok(all.map((f) => `${letter(f)}${z ? "\0" : "\t"}${f}${end}`).join(""));
    if (of.includes("--shortstat") || of.some((x) => x.startsWith("--stat"))) { const s = all.map(count).reduce((p, c) => [p[0] + c[0], p[1] + c[1]], [0, 0]); return ok(all.length ? `${of.includes("--shortstat") ? "" : all.map((f) => ` ${f} | ${count(f)[0] + count(f)[1]}\n`).join("")} ${all.length} file${all.length > 1 ? "s" : ""} changed${s[0] ? `, ${s[0]} insertion${s[0] > 1 ? "s" : ""}(+)` : ""}${s[1] ? `, ${s[1]} deletion${s[1] > 1 ? "s" : ""}(-)` : ""}\n` : ""); }
    return ok(all.map((f) => patch(f, a[f], b[f])).join(""));
  },
  show: (host, repo, tree, rest) => { const at = plain(rest).find((a) => a.includes(":")); if (at) { const [r, f] = [at.slice(0, at.indexOf(":")), at.slice(at.indexOf(":") + 1)], files = r === "" ? tree.index : repo.commits.get(resolve(repo, tree, r))?.files; return files && f.replace(/^\.\//, "") in files ? ok(files[f.replace(/^\.\//, "")]) : no(`fatal: path '${f}' does not exist in '${r}'`, 128); } return rest.includes("-s") || rest.includes("--no-patch") ? VERBS.log(host, repo, tree, ["-1", ...rest.filter((a) => a !== "-s")]) : null; },
  "cat-file": (_h, repo, tree, rest) => { const id = resolve(repo, tree, plain(rest).at(-1) ?? ""); return rest[0] === "-e" ? (id ? ok() : no()) : null; },
  "ls-files": (host, repo, tree, rest, dir) => {
    const cut = rest.indexOf("--"), of = cut < 0 ? rest : rest.slice(0, cut), paths = cut < 0 ? [] : rest.slice(cut + 1), end = of.includes("-z") ? "\0" : "\n", pre = dir === tree.path ? "" : `${dir.slice(tree.path.length + 1)}/`, now = working(host, tree);
    let all = [];
    const other = Object.keys(now).filter((f) => !(f in tree.index));
    if (of.includes("--ignored") || of.includes("-i")) all = other.filter((f) => ignored(now, f)).map((f) => (of.includes("--directory") && f.includes("/") ? `${f.split("/")[0]}/` : f));
    else { if (!of.some((a) => a === "--others" || a === "-o") || of.some((a) => a === "--cached" || a === "-c")) all.push(...Object.keys(tree.index)); if (of.some((a) => /^(--others|-o|-[a-z]*o[a-z]*)$/.test(a))) all.push(...other.filter((f) => !ignored(now, f))); }
    all = [...new Set(all)].sort().filter((f) => f.startsWith(pre)).map((f) => f.slice(pre.length)).filter((f) => !paths.length || paths.some((p) => f === p || f.startsWith(`${p}/`)));
    if (of.includes("--error-unmatch") && !all.length) return no("error: pathspec did not match any file(s) known to git");
    return ok(all.map((f) => (of.some((a) => a === "-s" || a === "--stage") ? `100644 ${sha(tree.index[pre + f] ?? "")} 0\t${f}` : f) + end).join(""));
  },
  "check-ignore": (host, _r, tree, rest) => { const now = working(host, tree), hit = plain(rest).filter((f) => ignored(now, f)); return hit.length ? ok(lines(hit)) : no(); },
  stash: (_h, repo, _t, rest) => (rest[0] === "list" ? ok(lines(Array.from({ length: repo.stash }, (_, i) => `stash@{${i}}: WIP`))) : null),
  branch: (_h, repo, tree, rest) => {
    if (rest.includes("--show-current")) return ok(repo.refs.has(`refs/heads/${tree.head}`) ? `${tree.head}\n` : "\n");
    const drop = rest.some((a) => ["-d", "-D", "--delete"].includes(a)), names = plain(rest);
    if (drop) { for (const b of names) { if (!repo.refs.has(`refs/heads/${b}`)) return no(`error: branch '${b}' not found`); if (repo.trees.some((t) => t.head === b)) return no(`error: cannot delete branch '${b}' used by worktree`); if (!rest.includes("-D") && !reach(repo, [resolve(repo, tree, "HEAD")]).has(repo.refs.get(`refs/heads/${b}`))) return no(`error: the branch '${b}' is not fully merged`); repo.refs.delete(`refs/heads/${b}`); } return ok(lines(names.map((b) => `Deleted branch ${b}.`))); }
    const heads = [...repo.refs.keys()].filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice(11)).sort();
    if (!rest.length || rest[0] === "--list") return ok(lines(heads.map((b) => `${b === tree.head ? "*" : " "} ${b}`)));
    if (names.length && !rest[0].startsWith("-")) { const id = resolve(repo, tree, names[1] ?? "HEAD"); if (!id) return no("fatal: not a valid object name", 128); repo.refs.set(`refs/heads/${names[0]}`, id); return ok(); }
    return null;
  },
  worktree: (host, repo, _t, rest) => {
    const [what, ...more] = rest, names = plain(more);
    if (what === "list") return ok(repo.trees.map((t) => { const id = tip(repo, t.head); return rest.includes("--porcelain") ? `worktree ${t.path}\nHEAD ${id}\n${repo.refs.has(`refs/heads/${t.head}`) ? `branch refs/heads/${t.head}` : "detached"}\n${t.locked ? `locked ${t.locked}\n` : ""}\n` : `${t.path}  ${id.slice(0, 7)} [${t.head}]\n`; }).join(""));
    if (what === "remove") { const t = repo.trees.find((x) => x.path === posix.resolve(repo.main, names[0])); if (!t || t === repo.trees[0]) return no(`fatal: '${names[0]}' is not a working tree`, 128); if (!more.includes("--force") && !more.includes("-f") && status(host, repo, t).length) return no(`fatal: '${names[0]}' contains modified or untracked files, use --force to delete it`, 128); repo.trees.splice(repo.trees.indexOf(t), 1); host.files.remove(t.path); host.files.remove(`${repo.main}/.git/worktrees/${posix.basename(t.path)}`); return ok(); }
    if (what === "add") { const b = opt(more, "-b") ?? opt(more, "-B"), [path, from] = names.filter((n) => n !== b), start = resolve(repo, repo.trees[0], from ?? (b ? "HEAD" : posix.basename(path))); if (!start) return no(`fatal: invalid reference: ${from}`, 128); const name = b ?? from?.replace(/^origin\//, "") ?? posix.basename(path); if (!repo.refs.has(`refs/heads/${name}`)) repo.refs.set(`refs/heads/${name}`, start); addTree(host, repo, posix.resolve(repo.main, path), name); return ok(); }
    return what === "prune" || what === "unlock" || what === "lock" ? ok() : null;
  },
  // origin's branches, as this repo last saw them; HEAD is its default one.
  "ls-remote": (_h, repo, _t, rest) => {
    if (!repo.remote) return no("fatal: 'origin' does not appear to be a git repository", 128);
    if (rest.some((a) => a.startsWith("-") && !["--symref", "--heads", "-h", "--exit-code", "--refs"].includes(a))) return null;
    const [, ...want] = plain(rest), far = [...repo.refs].filter(([r]) => r.startsWith("refs/remotes/origin/")).map(([r, id]) => [r.replace("remotes/origin", "heads"), id]), head = far.find(([r]) => r === `refs/heads/${repo.base}`);
    const rows = [...(head && !rest.some((a) => ["--heads", "-h", "--refs"].includes(a)) ? [["HEAD", head[1]]] : []), ...far].filter(([r]) => !want.length || want.some((w) => r === w || r.endsWith(`/${w}`)));
    return rows.length || !rest.includes("--exit-code") ? ok(lines(rows.flatMap(([r, id]) => [...(r === "HEAD" && rest.includes("--symref") ? [`ref: refs/heads/${repo.base}\tHEAD`] : []), `${id}\t${r}`]))) : no("", 2);
  },
  fetch: (_h, repo) => (repo.remote ? ok() : no("fatal: 'origin' does not appear to be a git repository", 128)),
  pull: (host, repo, tree, rest) => { const u = upstream(repo, tree.head); return u ? VERBS.merge(host, repo, tree, [u, ...rest.filter((a) => a.startsWith("--ff"))]) : no("There is no tracking information for the current branch."); },
  push: (_h, repo, tree, rest) => { if (!repo.remote) return no("fatal: 'origin' does not appear to be a git repository", 128); const ref = plain(rest).filter((a) => a !== "origin")[0] ?? tree.head, [from, to = from] = ref.replace(/^\+/, "").split(":"); if (rest.includes("--delete")) { repo.refs.delete(`refs/remotes/origin/${from}`); return ok(); } if (!from) { repo.refs.delete(`refs/remotes/origin/${to}`); return ok(); } const id = resolve(repo, tree, from); if (!id) return no(`error: src refspec ${from} does not match any`); repo.refs.set(`refs/remotes/origin/${(to === "HEAD" ? tree.head : to).replace("refs/heads/", "")}`, id); return ok(); },
  merge: (host, repo, tree, rest) => {
    if (rest.includes("--abort")) { tree.merging = null; tree.unmerged = null; return ok(); }
    const from = resolve(repo, tree, plain(rest)[0] ?? "@{upstream}"), id = tip(repo, tree.head);
    if (!from) return no(`merge: ${plain(rest)[0]} - not something we can merge`);
    if (reach(repo, [id]).has(from)) return ok("Already up to date.\n");
    const base = repo.commits.get(mergeBase(repo, id, from))?.files ?? {}, ours = repo.commits.get(id).files, theirs = repo.commits.get(from).files, files = { ...ours }, clash = [];
    for (const f of new Set([...Object.keys(base), ...Object.keys(theirs)])) if (theirs[f] !== base[f]) { if (ours[f] !== base[f] && ours[f] !== theirs[f]) clash.push(f); else if (theirs[f] === undefined) delete files[f]; else files[f] = theirs[f]; }
    const ff = reach(repo, [from]).has(id);
    if (!ff && rest.includes("--ff-only")) return no("fatal: Not possible to fast-forward, aborting.", 128);
    if (clash.length) { tree.merging = from; tree.unmerged = clash.sort(); return { code: 1, stdout: clash.map((f) => `CONFLICT (content): Merge conflict in ${f}\n`).join(""), stderr: "" }; }
    let to = from;
    if (!ff) { to = sha(`${id} ${from}`); repo.commits.set(to, { id: to, parents: [id, from], subject: `Merge ${plain(rest)[0]} into ${tree.head}`, body: "", author: "Sam", email: "sam@hey.dev", at: host.now, files }); }
    move(host, repo, tree, to);
    return ok(ff ? "Fast-forward\n" : "Merge made by the 'ort' strategy.\n");
  },
  add: (host, _r, tree, rest) => { const now = working(host, tree), want = plain(rest), all = rest.includes("-A") || rest.includes("--all") || want.includes("."); for (const f of new Set([...Object.keys(now), ...Object.keys(tree.index)])) if (all || want.some((p) => f === p || f.startsWith(`${p}/`))) { if (f in now) { if (f in tree.index || !ignored(now, f)) tree.index[f] = now[f]; } else delete tree.index[f]; } return ok(); },
  commit: (host, repo, tree, rest) => { const id = tip(repo, tree.head), head = repo.commits.get(id)?.files ?? {}; if (rest.some((a) => a === "-a" || a === "-am" || a === "--all")) { const now = working(host, tree); for (const f of Object.keys(tree.index)) if (f in now) tree.index[f] = now[f]; else delete tree.index[f]; } if (JSON.stringify(head) === JSON.stringify(tree.index)) return no("nothing to commit, working tree clean"); const i = rest.findIndex((a) => /^-a?m$|^--message$/.test(a)), text = i >= 0 ? rest[i + 1] : opt(rest, "--message") ?? "wip", to = sha(`${id} ${text} ${host.now}`); repo.commits.set(to, { id: to, parents: id ? [id] : [], subject: text.split("\n")[0], body: text.split("\n").slice(2).join("\n"), author: "Sam", email: "sam@hey.dev", at: host.now, files: { ...tree.index } }); repo.refs.set(`refs/heads/${tree.head}`, to); return ok(`[${tree.head} ${to.slice(0, 7)}] ${text.split("\n")[0]}\n`); },
  switch: (host, repo, tree, rest) => { const b = plain(rest).at(-1); if (rest.some((a) => a === "-c" || a === "-b")) repo.refs.set(`refs/heads/${plain(rest)[0]}`, tip(repo, tree.head)); const name = rest.some((a) => a === "-c" || a === "-b") ? plain(rest)[0] : b; if (!repo.refs.has(`refs/heads/${name}`)) return no(`fatal: invalid reference: ${name}`, 128); move(host, repo, { ...tree }, tip(repo, name), tree); tree.head = name; return ok(); },
  checkout: (host, repo, tree, rest) => { const cut = rest.indexOf("--"); if (cut < 0) return VERBS.switch(host, repo, tree, rest); const from = cut ? repo.commits.get(resolve(repo, tree, rest[0]))?.files : tree.index; for (const f of rest.slice(cut + 1)) { if (!(f in from)) return no(`error: pathspec '${f}' did not match`); tree.index[f] = from[f]; host.files.write(`${tree.path}/${f}`, from[f]); } return ok(); },
};
// A checkout moved to a commit: its files follow, what isn't committed stays.
function move(host, repo, tree, to, keep = tree) {
  const was = repo.commits.get(tip(repo, tree.head))?.files ?? {}, files = repo.commits.get(to).files;
  for (const f of new Set([...Object.keys(was), ...Object.keys(files)])) if (was[f] !== files[f]) { if (f in files) { host.files.write(`${tree.path}/${f}`, files[f]); keep.index[f] = files[f]; } else { host.files.remove(`${tree.path}/${f}`); delete keep.index[f]; } }
  if (keep === tree) repo.refs.set(`refs/heads/${tree.head}`, to);
}
