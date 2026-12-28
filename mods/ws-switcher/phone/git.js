// git for a phone's Files and Changes, in a box: macOS's sandbox-exec lets it read the repo, its git folder and git's own
// settings, nothing of a switched-off workspace in them, and write nothing at all. A folder that's opened doesn't hold git
// by itself: it works its path out again, and shows what a link that was put there meanwhile leads to.
//
// It never takes one of git's locks, asks nothing and fetches nothing. No program that a repo's settings or the person's name
// runs (a filter, a textconv, a hook): it could write what it finds into git's answer. Of the files a repo's own settings
// name, and of the repos it borrows objects from, only those in the workspace's folders are read. Paths go into the box's
// rules as parameters, never as text, so a name can't change a rule.

import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { under, capitals } from "./homes.js";
import { OPEN, covers, holds, inOf, inside, isDark, isGit, isGitFolder, isHollow, gitOf, groundAt, headOf, isBare, leadsTo, plain, realOf, straysAtLast, LONG } from "./fence.js";

const io = fs.promises;
const WITHIN = 5000;        // ms one may take
const MOST = 32e6;          // bytes of an answer
const SETTINGS = 300000;    // ms the names of git's settings files are kept
const SOON = 1000;          // a status that began less than this ago will do
// atOnce: gits that run at once, the others wait. each: of one repo, so that two repos that hang never hold all places. A
// process that counts for itself sets its own. quiet: as atOnce, for those nobody waits for. They have places of their own, so
// that a folder that's asked never stands behind one. sandbox, git: a test puts others here.
export const how = { sandbox: "/usr/bin/sandbox-exec", git: null, atOnce: 4, each: 1, quiet: 2 };

// What the programs themselves need to run. Not all of /usr, /Library or /etc: somebody's files may lie there.
const SYSTEM = ["/usr/lib", "/usr/share", "/usr/bin", "/usr/libexec", "/bin", "/System/Library", "/System/Cryptexes", "/System/Volumes/Preboot", "/dev", "/private/var/db/timezone", "/private/var/select", "/Library/Developer/CommandLineTools"];
const FILES = ["/", "/private/etc/gitconfig", "/opt/homebrew/etc/gitconfig", "/usr/local/etc/gitconfig"];
const FIXED = ["--no-optional-locks", "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "diff.orderFile=/dev/null", "-c", "diff.autoRefreshIndex=false", "-c", "log.showSignature=false"];
export const STATUS_ARGS = ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]; // with FIXED, those of ws-files/gitscan.js

// --- the programs ---

const ask = (file, args) => new Promise((done) => { execFile(file, args, { timeout: 10000, encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME ?? "/" } }, (e, out) => done(e ? null : out)); });
// The real git, never Apple's stand-in in /usr/bin, which can't work in the box (elsewhere that one is real). Null: there's none.
let real = null;
export function gitPath() {
  if (how.git) return Promise.resolve(how.git);
  return (real ??= (async () => {
    const x = (await ask("/usr/bin/xcrun", ["-f", "git"]))?.trim();
    for (const f of [x, "/opt/homebrew/bin/git", "/usr/local/bin/git", process.platform !== "darwin" && "/usr/bin/git"]) if (f) { try { return await io.realpath(f); } catch {} }
    return null;
  })().then((r) => { if (!r) real = null; return r; }));
}
// Whether there is a box here. Not when this runs in one already.
const works = new Map();
function boxed() {
  const s = how.sandbox;
  if (!works.has(s)) works.set(s, ask(s, ["-p", "(version 1)(allow default)", "/usr/bin/true"]).then((r) => r !== null));
  return works.get(s);
}
// The folder a git came with: …/Developer of Xcode, or a Homebrew one's own.
const toolsOf = (git) => path.dirname(path.dirname(path.dirname(git)));

// --- the box ---

// allow, deny: real paths with all that's in them. The deeper one counts, and at the same depth the no. only: single
// files. noGit: nothing of git's own folders either. run: the only programs that may start.
function profile({ allow, deny = [], only = [], noGit = false, run: may = null }) {
  const params = [], p = (at) => { params.push("-D", `P${params.length / 2}=${at}`); return `(param "P${params.length / 2 - 1}")`; };
  const rules = [...allow.map((at) => [at, true]), ...deny.map((at) => [at, false])].sort((a, b) => a[0].length - b[0].length || Number(b[1]) - Number(a[1]));
  const text = ["(version 1)(allow default)", '(deny file-read-data (subpath "/"))', "(deny file-write*)", '(allow file-write-data (literal "/dev/null"))', "(deny network*)", "(deny mach-lookup)", "(deny appleevent-send)", "(deny signal (target others))",
    `(allow file-read-data ${[...SYSTEM.map((at) => `(subpath ${p(at)})`), ...[...FILES, ...only].map((at) => `(literal ${p(at)})`)].join("")})`,
    ...rules.map(([at, yes]) => `(${yes ? "allow" : "deny"} file-read-data (subpath ${p(at)}))`),
    ...(may ? [`(deny process-exec* (subpath "/"))(allow process-exec* ${may.map((at) => `(literal ${p(at)})`).join("")})`] : []),
    ...(noGit ? ['(deny file-read-data (regex #"/\\.[gG][iI][tT](/|$)"))'] : [])].join("");
  return [...params, "-p", text];
}

// --- running ---

const waiting = [], groups = new Set();
const usual = { running: 0, busy: new Map(), most: () => how.atOnce }, quiet = { running: 0, busy: new Map(), most: () => how.quiet }; // busy: a repo -> how many of its run
function next() {
  for (let i = 0; i < waiting.length; ) {
    const { key, job, go } = waiting[i], lane = job?.quiet ? quiet : usual, n = lane.busy.get(key) ?? 0;
    if (lane.running >= lane.most() || (key !== null && n >= how.each)) { i++; continue; }
    waiting.splice(i, 1);
    lane.running++;
    if (key !== null) lane.busy.set(key, n + 1);
    go(lane);
  }
}
// Somebody waits for a job by now (its `quiet` is false): what's left of it goes with the others at once.
export const wake = next;
async function turn(key, job, fn) {
  const lane = await new Promise((go) => { waiting.push({ key, job, go }); next(); });
  try { return await fn(); } finally {
    lane.running--;
    if (key !== null) { const n = lane.busy.get(key) - 1; if (n) lane.busy.set(key, n); else lane.busy.delete(key); }
    next();
  }
}
const end = (pid) => { try { process.kill(-pid, "SIGKILL"); } catch {} };
// tells(fn): fn(pid, true) for each group once it runs, and fn(pid, false) once it's over, for whoever ends them when this
// process can't any more.
let tell = () => {};
export const tells = (fn) => { tell = fn; };
// Ends all that run, for a process that's about to end.
export function stop() { for (const pid of groups) end(pid); }

// One program in a group of its own, which is ended by its number when it takes too long or says too much.
function start(file, args, { cwd, env, within, most, input, signal }) {
  return new Promise((done) => {
    const c = spawn(file, args, { cwd, env, detached: true, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    const out = [], err = [], r = { code: null, cut: false, late: false };
    let size = 0, said = 0, over = false;
    const finish = (code) => { if (over) return; over = true; clearTimeout(t); signal?.removeEventListener("abort", late); if (c.pid) { end(c.pid); groups.delete(c.pid); tell(c.pid, false); } done({ ...r, code: r.late ? null : code, out: Buffer.concat(out), err: Buffer.concat(err).toString("utf8") }); };
    const late = () => { r.late = true; if (c.pid) end(c.pid); setTimeout(finish, 500, null); }, t = setTimeout(late, within);
    signal?.addEventListener("abort", late);
    if (c.pid) { groups.add(c.pid); tell(c.pid, true); }
    c.on("error", () => finish(null));
    c.on("close", (code) => finish(code));
    c.stdout?.on("data", (b) => { if (r.cut) return; if (size + b.length > most) { out.push(b.subarray(0, most - size)); size = most; r.cut = true; end(c.pid); } else { out.push(b); size += b.length; } });
    c.stderr?.on("data", (b) => { if (said < 65536) { err.push(b); said += b.length; } });
    if (input !== undefined) { c.stdin.on("error", () => {}); c.stdin.end(input); }
  });
}
// The opened folder a program starts in: { cwd, close() }, or null when it's not there or a link by now.
async function opened(at) {
  let h;
  try { h = await io.open(at, OPEN); } catch { return null; }
  const s = await h.stat({ bigint: true }), v = `/.vol/${s.dev}/${s.ino}`, known = await io.lstat(v).then(() => true, () => false);
  return { cwd: known ? v : at, close: () => h.close() };
}
// Whether these folders are where they are, in a word that's another one once any part of their paths was taken away or put
// back: that changes the folder it lay in. Only root can do it to the system's own. null: one is a link by now, or gone.
async function markOf(folders) {
  const parts = new Set();
  for (const f of folders) for (let d = path.dirname(f); ; d = path.dirname(d)) { parts.add(d); if (d === "/") break; }
  const one = async (at, whole) => { const h = await io.open(at, OPEN); try { const s = await h.stat({ bigint: true }); return s.uid === 0n && !whole ? "" : `${s.dev} ${s.ino}${whole ? "" : ` ${s.ctimeNs}`}`; } finally { await h.close(); } };
  try { return (await Promise.all([...folders.map((f) => one(f, true)), ...[...parts].map((d) => one(d, false).catch((e) => { if (e.code === "EACCES" || e.code === "EPERM") return ""; throw e; }))])).join(); } catch { return null; }
}
// Two programs, the first one's answer into the second, without coming through here. Their arguments go in as they are.
const PIPE = 'set -o pipefail; n=$1; shift; "${@:1:n}" | "${@:n+1}"';
const none = (more = {}) => ({ code: null, out: Buffer.alloc(0), err: "", cut: false, late: false, ...more });

// file and args at `at`, in the box these rules make. Without a box: only while `at` and what may be read stay where they are,
// and only what two runs both say. job: { quiet, signal }: nobody waits for it as long as quiet is true, and the signal ends it.
async function inBox(rules, at, commands, { env, within = WITHIN, most = MOST, input, job }) {
  return turn(rules.repo ?? null, job, async () => {
    if (job?.signal.aborted) return none({ late: true });
    const boxes = await boxed(), [a, b] = boxes ? commands.map((c) => [how.sandbox, ...profile(rules), ...c]) : commands;
    const [file, ...args] = b ? ["/bin/bash", "-c", PIPE, "pipe", String(a.length), ...a, ...b] : a; // each in a box of its own: a shell in there could be used by others
    const o = await opened(at);
    if (!o) return none({ gone: true });
    const opts = { cwd: o.cwd, env, within, most, input, signal: job?.signal };
    try {
      if (boxes) {
        const r = await start(file, args, opts);
        return r.code !== 0 && r.err.startsWith("sandbox-exec:") ? none({ err: r.err }) : r;
      }
      if (rules.deny.length || (await rules.odd?.())) return none({ err: "no box, and something in there is switched off or leads out" });
      let last = null;
      for (let i = 0; i < 6; i++) {
        const stay = [...new Set([at, ...(rules.stay ?? [])])], mark = await markOf(stay);
        if (!mark) return none({ gone: true });
        const r = await start(file, args, opts);
        if ((await markOf(stay)) !== mark) { last = null; continue; }
        if (r.late || r.cut) return r.cut ? none({ late: true }) : r;
        if (last && last.code === r.code && last.out.equals(r.out)) return r;
        last = r;
      }
      return none({ late: true });
    } finally { await o.close(); }
  });
}

// --- a repo ---

const forms = (p) => [...new Set([p, p.normalize("NFC"), p.normalize("NFD")])];
// The letters beyond ASCII that a disk takes for the same as one, by how many bytes they have. A plain one stands for itself.
const bytes = (s) => Buffer.byteLength(s), plainOf = (c) => capitals(c.toLowerCase()).toLowerCase();
let alike = null;
function sameAs(c) {
  if (!alike) {
    alike = new Map();
    for (let i = 0x80; i < 0x20000; i++) {
      const x = i === 0xd800 ? String.fromCodePoint((i = 0xe000)) : String.fromCodePoint(i);
      if (x.toLowerCase() === x && x.toUpperCase() === x) continue;
      const k = `${bytes(x)} ${plainOf(x)}`;
      alike.set(k, (alike.get(k) ?? "") + x);
    }
  }
  return alike.get(`${bytes(c)} ${plainOf(c)}`);
}
// Plain letters that one sign beyond ASCII can stand for.
const SIGNS = [["ss", "\u00df"], ["ss", "\u1e9e"], ["s", "\u017f"], ["k", "\u212a"]];
// What to put behind "--" so that git leaves a folder out, however its index or a commit writes the name: in the other accent
// form, or in other capitals. git's icase knows only those of ASCII, and it compares bytes. So a letter that has others stands
// there as a class of all their bytes, once for each byte it has ("[\u0411\u0431][\u0411\u0431]"). Such a class can also fit a rare
// other letter made of the same bytes: then a folder of that name is left out too.
function leftOut(rel) {
  const low = plainOf(rel), all = new Map();
  for (const name of [rel, rel.toLowerCase(), capitals(rel), ...SIGNS.map(([a, b]) => low.replaceAll(a, b))]) for (const p of forms(name)) {
    // git puts a letter and its accent together in what it's asked, but not when each stands in a class.
    const apart = p !== p.normalize("NFC");
    let odd = false;
    const glob = [...p].map((c) => { const l = c < "\x80" ? null : sameAs(c) ?? (apart ? c : null); if (l) odd = true; return l ? `[${l}]`.repeat(bytes(c)) : /[*?[\\]/.test(c) ? `\\${c}` : c; }).join("");
    const key = glob.replace(/[A-Z]/g, (c) => c.toLowerCase());
    if (!all.has(key)) all.set(key, odd ? [`:(top,exclude,glob,icase)${glob}`, `:(top,exclude,glob,icase)${glob}/**`] : [`:(top,exclude,literal,icase)${p}`]);
  }
  return [...all.values()].flat();
}

const pathsOf = ({ top, off, only }) => [...(only ?? []).flatMap((p) => forms(p).map((f) => `:(top,literal,icase)${f}`)), ...off.filter((o) => covers(top, o)).flatMap((o) => leftOut(inOf(o, top)))];

// The closest repo of a folder by its real path, plain data: { top, git, common, branch, commit, off, only, paths, dark, lit }. Null: it's
// in none, or in one that's a switched-off workspace's.
// off: folders in it git may not read. only: when the repo reaches out of the workspace, the workspace's folders in it,
// else null. paths: what to put behind "--" of every command that names files or shows what's in them. Its index and its
// commits know the files of `off`, and no box keeps those apart. why: "not_trusted", git refuses it. land: what of the ground tells
// whether a path is in it. A folder whose .git leads to a repo that isn't its own, or to none, is a plain folder: null, and
// nothing tells one from the other. So is the main folder of a bare repo: git refuses there, and would take all its files for
// deleted. Its worktrees are repos like any other. So is one with only a git folder in it whose files are in another folder
// (isHollow()). While a repo on the way hasn't said yet whose it is, this waits for it.
export async function repoOf(ground, at) {
  if (at !== path.normalize(at) || !inside(ground, at)) return null;
  ground = await groundAt(ground, at, LONG); // with what the .git files on the way close: a worktree made a moment ago is in no list
  if (!ground || !inside(ground, at)) return null;
  for (let top = at; ; top = path.dirname(top)) {
    const said = await leadsTo(top).catch(() => null), l = said?.unsaid ? null : said, g = l && (await gitOf(top, { loose: true }));
    if (l && (g || !l.own)) {
      if (!g || (g.loose && !(inside(ground, g.git) && inside(ground, g.common)))) return null;
      if (isDark(ground, top) || (await straysAtLast(ground, top)) || isDark(ground, g.git) || isDark(ground, g.common)) return null;
      if (g.git === g.common && ((await isBare(g.common)) || (!g.loose && (await isHollow(ground, g.common))))) return null;
      const all = !inside(ground, top), rel = (p) => inOf(p, top);
      const only = all ? ground.places.filter((p) => !p.gone && holds(top, p.at)).map((p) => rel(p.at)) : null;
      const off = ground.off.filter((o) => [top, g.git, g.common].some((d) => covers(d, o)));
      const repo = { top, git: g.git, common: g.common, branch: null, commit: null, off, only, paths: pathsOf({ top, off, only }), dark: ground.dark, lit: ground.lit, land: { places: ground.places.map((p) => ({ at: p.at, gone: p.gone })), off: ground.off } };
      if (!(await trusted(repo))) return { ...repo, why: "not_trusted" };
      Object.assign(repo, await headOf(g.git));
      if (!repo.branch && !repo.commit && (await io.lstat(`${g.common}/reftable`).then(() => true, () => false))) {
        const b = await run(repo, ["symbolic-ref", "--short", "-q", "HEAD"]);
        if (b.code === 0) repo.branch = b.out.toString().trim();
        else { const c = await run(repo, ["rev-parse", "-q", "--verify", "HEAD"]); if (c.code === 0) repo.commit = c.out.toString().slice(0, 7); }
      }
      return repo;
    }
    if (top === "/") return null;
  }
}

// git refuses a repo that's another account's, unless its settings name it (safe.directory). It doesn't ask when it's told
// where the repo is, as here, so this does.
async function trusted(repo) {
  const me = process.getuid(), own = await Promise.all([repo.top, repo.git].map((d) => io.stat(d).then((s) => s.uid === me, () => true)));
  if (own.every(Boolean)) return true;
  const { safe = [] } = await settingsOf(repo);
  return safe.some((s) => s === "*" || s === repo.top || (s.endsWith("/*") && under(repo.top, s.slice(0, -2))));
}
const envOf = (repo) => ({ PATH: "/usr/bin:/bin", HOME: process.env.HOME ?? "/", LC_ALL: "C", GIT_DIR: repo.git === `${repo.top}/.git` ? ".git" : repo.git, GIT_WORK_TREE: ".", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat", PAGER: "cat" });

// The files git's settings lie in, and the names of its filters: { read, only: [real paths], own, filters, borrowed, names,
// safe, runs }. only: the person's. own: those the repo's settings name. borrowed: the objects it borrows, names: from how
// many it says so. runs: its settings name a program, or a file that git shows something of. Which these are only git can
// say, and it reads nothing else for that, so this runs without a box.
const known = new Map();
export const forget = () => known.clear(); // for a test
async function settingsOf(repo, since = 0) { // since: only what was read after that
  const had = known.get(repo.git), now = Date.now();
  if (had && had.read > since && now - had.read < SETTINGS && now >= had.read) return had;
  const git = await gitPath(), r = await start(git, ["config", "--show-scope", "--show-origin", "--list", "-z"], { cwd: "/", env: { ...envOf(repo), GIT_DIR: repo.git }, within: WITHIN, most: 4e6 });
  const files = new Set(), named = new Set(), filters = new Set(), safe = [], words = r.out.toString("utf8").split("\0"), home = process.env.HOME ?? "/";
  let runs = false;
  for (let i = 0; i + 2 < words.length; i += 3) {
    const its = ["local", "worktree"].includes(words[i]), [origin, said] = [words[i + 1], words[i + 2]], into = its ? named : files; // what a file includes has its scope
    const from = origin.startsWith("file:") ? path.resolve("/", origin.slice(5)) : null, cut = said.indexOf("\n"), key = cut < 0 ? said : said.slice(0, cut), value = cut < 0 ? "" : said.slice(cut + 1);
    if (from && !under(from, repo.common)) into.add(from);
    const full = value.startsWith("~/") ? `${home}${value.slice(1)}` : value;
    if (key === "core.excludesfile" || key === "core.attributesfile") into.add(path.resolve(repo.top, full));
    if (/^include(if\..*)?\.path$/s.test(key)) into.add(path.resolve(from ? path.dirname(from) : "/", full)); // one that's empty has no line of its own
    if (its && /^(filter\..*\.(clean|process)|diff\..*\.(command|textconv)|diff\.(external|orderfile)|mailmap\.(file|blob)|core\.alternaterefscommand|gpg\..*program)$/s.test(key)) runs = true;
    if (key === "safe.directory" && !its) value ? safe.push(full.replace(/(.)\/$/, "$1")) : safe.splice(0); // an empty one forgets those before it
    const f = /^filter\.([^]+)\.[a-z]+$/.exec(key);
    if (f) filters.add(f[1]);
  }
  const only = new Set([`${home}/.gitconfig`]);
  for (const f of files) { only.add(f); try { only.add(await realOf(f)); } catch {} }
  try { only.add(await realOf(`${home}/.gitconfig`)); } catch {}
  if (!r.out.length && r.code !== 0) return had ?? { read: 0, only: [...only], filters: [] };
  const own = new Set();
  for (const f of named) { try { own.add(await realOf(f)); } catch {} }
  // Objects a repo borrows from another one (git clone --shared): that one's, when it really is git's.
  const borrowed = [];
  let named_ = 0; // how many it names
  const lent = await io.open(`${repo.common}/objects/info/alternates`, OPEN).catch(() => null);
  if (lent) try { for (const l of (await lent.readFile("utf8")).split("\n")) if (l && l[0] !== "#") { named_++; const o = await plain(path.resolve(`${repo.common}/objects`, l)); if (o && path.basename(o) === "objects" && (await isGitFolder(path.dirname(o)))) borrowed.push(o); if (o && (await io.lstat(`${o}/info/alternates`).then(() => true, () => false))) named_++; } } catch {} finally { await lent.close(); }
  const s = { read: now, only: [...only], filters: [...filters], own: [...own], borrowed, names: named_, safe, runs };
  known.set(repo.git, s);
  if (known.size > 500) known.delete(known.keys().next().value);
  return s;
}

// Whether something in a repo's git folder is a link. The box doesn't let git follow one, without a box nothing else would stop it.
async function leaves(repo) {
  const dirs = [...new Set([repo.git, repo.common])].flatMap((d) => [d, `${d}/info`, `${d}/refs`]).concat(`${repo.common}/objects`, `${repo.common}/objects/info`, `${repo.common}/objects/pack`);
  return (await Promise.all(dirs.map((d) => io.readdir(d, { withFileTypes: true }).then((l) => l.some((e) => e.isSymbolicLink() && e.name !== "hooks"), () => false)))).some(Boolean);
}

// git in a repo of repoOf(): args begin with the command. Answers { code, out, err, cut, late }, out as a Buffer; code null: it
// didn't end by itself, or the folder is gone (gone: true). err is for a log at most, and can hold names.
// within: ms. most: bytes, then it's cut. input: for its stdin. into: the arguments of a second git, which gets what the first
// one says and whose answer is `out`. job: as in inBox().
export async function run(repo, args, { within, most, input, into, job } = {}) {
  const git = await gitPath();
  if (!git) return none({ err: "no git" });
  if (repo.why) return none({ code: 128, err: repo.why });
  const once = (s, easy = []) => {
    const here = (l = []) => l.filter((p) => inside(repo.land, p)), places = repo.only ? repo.only.map((p) => path.join(repo.top, p)) : [repo.top], above = new Set();
    for (const p of repo.only ? places : []) for (let d = path.dirname(p); under(d, repo.top); d = path.dirname(d)) for (const n of [".gitignore", ".gitattributes"]) above.add(path.join(d, n));
    const off = repo.off, dark = (p) => off.some((o) => covers(o, p));
    const tools = path.dirname(path.dirname(git)), runs = how.git ? null : [git, `${tools}/libexec/git-core/git`]; // a git of a test's may be a script
    const odd = async () => s.runs || here(s.own).length < (s.own ?? []).length || here(s.borrowed).length < (s.names ?? 0) || (await leaves(repo));
    const rules = { run: runs, odd, repo: repo.common, stay: [repo.top, repo.git, repo.common], allow: [...places, repo.git, repo.common, ...here(s.borrowed), toolsOf(git), `${process.env.HOME ?? ""}/.config/git`], deny: off.flatMap(forms), only: [...s.only, ...here(s.own), ...above, ...(repo.only ? [repo.top] : [])].filter((p) => !dark(p)) };
    const env = { ...envOf(repo), ...(easy.length ? { GIT_CONFIG_COUNT: String(easy.length) } : {}) };
    easy.forEach((f, i) => { env[`GIT_CONFIG_KEY_${i}`] = `filter.${f}.required`; env[`GIT_CONFIG_VALUE_${i}`] = "false"; });
    return inBox(rules, repo.top, [args, ...(into ? [into] : [])].map((a) => [git, ...FIXED, ...a]), { env, within, most, input, job });
  };
  const s = await settingsOf(repo), began = Date.now(), r = await once(s);
  if (r.code !== 128) return r;
  // A filter that has to work and can't write in the box, or settings that were moved since.
  const then = await settingsOf(repo, began);
  return then !== s || then.filters.length ? once(then, then.filters) : r;
}

// Another program over a workspace's folders, in the same box: it may read all of the ground, nothing of what's switched off
// in it and nothing of git's. at: the real folder it starts in.
export async function box(ground, program, args, { at, ...opts } = {}) {
  const from = at ?? ground.places.find((p) => !p.gone)?.at;
  if (!from || !inside(ground, from)) return none({ gone: true });
  return inBox({ allow: ground.places.filter((p) => !p.gone).map((p) => p.at), deny: ground.off.flatMap(forms), noGit: true }, from, [[program, ...args]], { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME ?? "/", LC_ALL: "C" }, ...opts });
}

// Paths of files as git names them, without what's in a worktree of another repo that lies in this one. In the box git can't
// read that repo, so it takes the worktree for a plain folder and names every file in it. One of a switched-off workspace's
// goes, of any other one its folder stays, "theirs/", as git has it when it can read all. For every list of new files. Whose
// one is may take a while. One that still isn't known then goes too, and said.late is set: the list isn't whole.
export async function ours(repo, paths, said = {}) {
  const dirs = new Set(), found = new Map();
  for (const p of paths) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) dirs.add(p.slice(0, i));
  const list = [...dirs];
  for (let i = 0; i < list.length; i += 256) await Promise.all(list.slice(i, i + 256).map(async (d) => {
    const at = path.join(repo.top, d), st = await io.lstat(`${at}/.git`).catch(() => null);
    if (st && !st.isDirectory()) { const s = await straysAtLast(repo, at); if (s.late) said.late = true; found.set(d, s); }
  }));
  if (!found.size) return paths;
  const out = new Set();
  for (const p of paths) {
    let to = p;
    for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) { const f = found.get(p.slice(0, i)); if (f === undefined) continue; to = f ? null : p.slice(0, i + 1); break; }
    if (to) out.add(to);
  }
  return [...out];
}

// Whether a path as git names it is this workspace's to see, in whatever accent form and capitals: for a command that takes no
// `paths` (ls-tree, a diff of two blobs), asked before it runs.
export function mayName(repo, p) {
  const at = path.join(repo.top, p);
  return !p.split("/").some(isGit) && !repo.off.some((o) => covers(o, at)) && (!repo.only || repo.only.some((o) => covers(path.join(repo.top, o), at)));
}

// --- letters ---

export const letterOf = (xy) => (xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy.includes("D") ? "D" : xy === "??" || xy.includes("A") ? "A" : "M"); // as ws-changes
// One status at a time for a repo, for all who ask. One that took over half a second makes the next wait three times as
// long, up to a minute.
const scans = new Map();
export async function status(repo, { after = Date.now() - SOON } = {}) {
  const key = JSON.stringify([repo.top, repo.paths, repo.dark]), one = scans.get(key) ?? scans.set(key, { last: null, now: null }).get(key);
  if (scans.size > 500) for (const [k, s] of scans) if (s !== one && !s.now) { scans.delete(k); break; }
  while (one.now) { const { began, scan } = one.now, r = await scan; if (began >= after) return r; }
  if (one.last && (one.last.began >= after || Date.now() < one.last.until)) return one.last.said;
  const began = Date.now(), scan = letters(repo, one.last?.said).then((said) => {
    const over = Date.now(), took = over - began;
    one.last = { began, until: over + (took < 500 ? 0 : Math.min(60000, 3 * took)), said };
    return said;
  }).finally(() => { one.now = null; });
  one.now = { began, scan };
  return scan;
}
// What git leaves out of a list where a folder of ours lies two or more deep in a bigger repo. Asked with icase it begins at the
// repo's top and opens each folder on the way, which the box denies, and says nothing of it: files it knows are there, new and
// ignored ones aren't. So each such folder is asked for once more by itself, as the
// disk writes it and with a / at its end, without which git begins in the one above.
// r: what a list with `-z` said, args: ls-files for what may be missing, as: how such an entry stands in r, ask: the caller's run(). Answers r with those
// added that it doesn't have, or the run that didn't end well.
export async function withDeep(repo, r, args, how, as = (e) => e, ask = run) {
  const deep = (repo.only ?? []).filter((p) => p.includes("/") && !repo.only.some((o) => o !== p && o.includes("/") && holds(`/${o}`, `/${p}`)));
  if (!deep.length || r?.code !== 0 || r.cut) return r;
  const had = new Set(r.out.toString("utf8").split("\0")), out = [r.out], not = repo.paths.filter((p) => p.startsWith(":(top,exclude"));
  let cut = false;
  for (const p of deep) {
    const x = await ask(repo, [...args, "--", `:(top,literal)${p}/`, ...not], how);
    if (x.code !== 0 && !x.cut) return x;
    const all = x.out.toString("utf8").split("\0");
    all.pop(); // what's behind the last end
    out.push(Buffer.from(all.map(as).filter((e) => !had.has(e)).map((e) => `${e}\0`).join("")));
    if ((cut = Boolean(x.cut))) break;
  }
  return { ...r, out: Buffer.concat(out), ...(cut ? { cut } : {}) };
}
// Changed submodules in which nothing of ours changed. The repo around looks into a submodule without our list of what's left out, so it
// counts what changed in an off one's folder in there. Each is asked by itself, and one that has nothing to say goes, unless its
// commit is another. Null when one didn't say it in time.
async function shy(repo, found, ask) {
  const subs = [], dark = (at) => repo.off.some((o) => covers(at, o));
  if (repo.dark.length) for (const [p, l] of found) {
    const top = path.join(repo.top, p), st = l === "M" ? await io.lstat(top).catch(() => null) : null;
    if (st?.isDirectory()) subs.push([p, top, await gitOf(top)]);
  }
  if (!subs.length) return [];
  const r = await ask("--ignore-submodules=dirty");
  if (r.code !== 0) return null;
  const still = new Set(r.out.toString("utf8").split("\0").map((e) => e.slice(3))), out = [];
  for (const [p, top, g] of subs) {
    if (still.has(p)) continue;
    if (!g) { if (dark(top)) out.push(p); continue; }
    const own = !repo.only || repo.only.some((o) => holds(path.join(repo.top, o), top)) ? null : repo.only.map((o) => path.join(repo.top, o)).filter((o) => holds(top, o)).map((o) => inOf(o, top));
    const its = { ...repo, top, git: g.git, common: g.common, only: own, off: repo.land.off.filter((o) => [top, g.git, g.common].some((d) => covers(d, o))) };
    const said = await letters({ ...its, paths: pathsOf(its) });
    if (said.late) return null;
    if (said.letters ? !said.letters.size : dark(top)) out.push(p);
  }
  return out;
}
// { letters: Map path -> "A" | "M" | "D" | "U", at, late, refused }. Paths from the repo's top in one accent form (NFC): the disk
// may write a name in another one. A repo inside has a "/" at its end. The same Map while nothing differs. letters: null
// when it took too long (late), git refuses (refused), or the folder is gone.
async function letters(repo, had) {
  const at = Date.now(), ask = (...more) => run(repo, [...STATUS_ARGS, ...more, ...(repo.paths.length ? ["--", ...repo.paths] : [])]);
  let r = await ask();
  if (r.code === 128 && !repo.why) r = await ask("--ignore-submodules=dirty"); // a submodule whose .git leads nowhere, or out of here
  r = await withDeep(repo, r, ["ls-files", "--others", "--exclude-standard", "-z"], {}, (e) => `?? ${e}`);
  if (r.code !== 0 && !r.cut) return { letters: null, at, late: r.late, refused: r.code !== null };
  const all = r.out.toString("utf8").split("\0"), found = new Map(), map = new Map();
  all.pop(); // what's behind the last end: nothing, or half a name
  for (const e of all) {
    const p = e.slice(3);
    if (e.length < 4 || !mayName(repo, p)) continue;
    found.set(p, letterOf(e.slice(0, 2)));
  }
  const none = await shy(repo, found, ask);
  if (!none) return { letters: null, at, late: true, refused: false };
  for (const p of none) found.delete(p);
  const said = {}, mine = await ours(repo, [...found.keys()], said);
  if (said.late) return { letters: null, at, late: true, refused: false };
  for (const p of mine) map.set(p.normalize("NFC"), found.get(p) ?? "A");
  const as = had?.letters?.size === map.size && [...map].every(([p, l]) => had.letters.get(p) === l);
  return { letters: as ? had.letters : map, at, late: false, refused: false, ...(r.cut ? { cut: true } : {}) };
}
