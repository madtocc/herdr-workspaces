// What a program a mod runs answers (scripts/drive.mjs). None is ever started: --state's own answers come first, then
// the everyday tools on the files in memory (shell.mjs), git on the run's repos (git.mjs), gh and hc from the state,
// and the package's own herdr-ws-* by their own code (commands.mjs). Anything else says nobody gave it an answer.
import { posix } from "node:path";
import { createHash } from "node:crypto";
import { sh } from "./shell.mjs";
import { git, split, writes } from "./git.mjs";
import { command, ours } from "./commands.mjs";

const ok = (stdout = "", more = {}) => ({ code: 0, stdout, stderr: "", ...more });
const no = (stderr = "", code = 1) => ({ code, stdout: "", stderr: stderr && `${stderr}\n` });
const none = (note) => ({ none: true, code: 127, stdout: "", stderr: "drive: nobody gave an answer for this\n", note });
const base = (p) => String(p).split("/").pop();

// --state's `programs`: "git status" answers every call that starts with those words ("/…/" is a pattern, "… in ~/x"
// only there); a git command also goes without its -C, -c and the like. The longest key wins.
function given(host, words, cwd) {
  const all = Object.entries(host.state.programs ?? {});
  if (!all.length) return null;
  const line = words.join(" "), forms = [line, [base(words[0]), ...words.slice(1)].join(" ")];
  let dir = cwd;
  if (base(words[0]) === "git") { const g = split(words.slice(1), cwd); dir = g.dir; forms.push(["git", g.verb, ...g.rest].join(" ")); }
  forms.push(...forms.map((f) => host.short(f))); // "~" in a key is the run's home
  const hit = all.filter(([k]) => {
    const at = / in (~?\/\S*)$/.exec(k), key = at ? k.slice(0, at.index) : k;
    if (at && host.full(at[1]) !== dir) return false;
    return /^\/.*\/$/.test(key) ? forms.some((f) => new RegExp(key.slice(1, -1)).test(f)) : forms.some((f) => f === key || f.startsWith(`${key} `));
  }).sort(([a], [b]) => b.length - a.length)[0];
  if (!hit) return null;
  let v = hit[1];
  if (Array.isArray(v)) { const n = (host.given ??= new Map()).get(hit[0]) ?? 0; host.given.set(hit[0], n + 1); v = v[Math.min(n, v.length - 1)]; }
  const text = (x) => (x === undefined ? "" : typeof x === "string" ? x.replaceAll("$HOME", host.home) : JSON.stringify(x));
  return typeof v === "string" ? ok(text(v)) : { code: v.code ?? 0, stdout: text(v.stdout), stderr: text(v.stderr), after: v.after, never: v.never, wrote: v.wrote };
}

// Without waiting: what a script's commands, and a command of ours, run. null: only the package's own commands know.
function now(host, cmd, args, at) {
  const set = given(host, [cmd, ...args], at.cwd);
  if (set) return set;
  const name = base(cmd);
  if (name === "env") { let i = 0; const env = {}; for (; i < args.length; i++) { const m = /^(\w+)=([\s\S]*)$/.exec(args[i]); if (args[i] === "-u") i++; else if (m) env[m[1]] = m[2]; else if (!args[i].startsWith("-")) break; } return i < args.length ? now(host, args[i], args.slice(i + 1), { ...at, env: { ...at.env, ...env } }) : ok(); }
  if (["sh", "bash", "zsh", "dash"].includes(name)) {
    const i = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
    if (i < 0) return none("only sh -c is acted out");
    return sh(host, args[i + 1] ?? "", args.slice(i + 3), { ...at, program: (c, a, o) => now(host, c, a, { ...at, ...o }) ?? none(`${base(c)} can't be answered inside a script`) });
  }
  if (name === "git") { const r = git(host, args, at); return r.none ? none(r.note ?? "the stand-in's git doesn't have it") : { ...r, wrote: writes(args) }; }
  if (Object.hasOwn(TOOLS, name)) return TOOLS[name](args, { host, f: host.files, abs: (p) => (String(p).startsWith("/") ? posix.normalize(p) : posix.join(at.cwd, String(p))), input: "", env: {}, ...at }) ?? none();
  return name.startsWith("herdr-ws-") ? null : none();
}
export async function answer(host, cmd, args, at) {
  // "sh -c 'exec node "$@"' sh <script> …", "env HOME=… herdr-ws-spec …", "node …/herdr-ws-inbox …": the script itself.
  const words = [cmd, ...args], set = given(host, words, at.cwd);
  if (set) return set;
  if (at.nowhere) return { nowhere: true };
  const own = ours(host, words);
  const before = own ? words.slice(0, own.at) : [], c = before.indexOf("-c");
  if (own && (c < 0 ? before.every((w) => /^[A-Z_]+=/.test(w) || /^(env|node|sh)$/.test(base(w))) : /^(unset [\w ]+; )?exec node "\$@"$/.test(before[c + 1] ?? ""))) {
    const done = await host.als.run({ ...host.here, view: null }, () => command(host, own, { cwd: at.cwd, env: at.env, program: (x, a, o) => now(host, x, a, { ...at, ...o }) ?? none() }));
    return done.none ? none(done.note) : done;
  }
  return now(host, cmd, args, at) ?? none();
}
const HC_READS = ["ls", "get", "read", "status", "machine", "templates"];
// Whether a call only looks (it's counted, not listed, after a press).
export function isRead(cmd, args) {
  const n = base(cmd);
  if (n === "env") { const i = args.findIndex((a) => !a.includes("=") && !a.startsWith("-")); return i < 0 || isRead(args[i], args.slice(i + 1)); }
  if (n === "git") return !writes(args);
  if (n === "gh") return ["list", "view", "status", "checks", "diff"].includes(args[1]) || (args[0] === "api" && !args.some((a, i) => (/^(-X|--method)$/.test(a) && args[i + 1] !== "GET") || /mutation/.test(a))) || args[0] === "auth";
  if (n === "hc") return HC_READS.includes(args[0]);
  if (n === "herdr-app") return args[0] !== "do";
  return n.startsWith("herdr-ws-") || ["sh", "bash", "zsh", "node", "test", "cat", "ls", "find", "head", "tail", "wc", "grep", "rg", "du", "stat", "command", "sleep", "ps", "date", "realpath", "shasum", "sips"].includes(n);
}

const lines = (l) => (l.length ? `${l.join("\n")}\n` : "");
const split1 = (s) => { const l = s.split("\n"); if (l.at(-1) === "") l.pop(); return l; };
const flags = (args, takes = "") => { const o = {}, rest = []; let end = false; for (let i = 0; i < args.length; i++) { const a = args[i]; if (end || a === "-" || !a.startsWith("-")) rest.push(a); else if (a === "--") end = true; else if (a.startsWith("--")) { const [k, v] = a.slice(2).split("="); o[k] = v ?? true; } else for (let j = 1; j < a.length; j++) { if (takes.includes(a[j])) { o[a[j]] = a.slice(j + 1) || args[++i]; break; } o[a[j]] = true; } } return { o, rest }; };
const reads = (c, rest) => { const out = []; for (const p of rest.length ? rest : ["-"]) { const t = p === "-" ? c.input : c.f.read(c.abs(p)); if (t === null) return { bad: `${p}: ${c.f.isDir(c.abs(p)) ? "Is a directory" : "No such file or directory"}`, text: out.join("") }; out.push(t); } return { text: out.join("") }; };
const picked = (rows, fields) => rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null])));
const jq = (v, path) => { for (const k of path.replace(/^\./, "").split(".").filter(Boolean)) v = v?.[k]; return typeof v === "string" ? `${v}\n` : v === undefined ? "null\n" : `${JSON.stringify(v)}\n`; };
const re = (s, extended, ci) => new RegExp(extended ? s.replace(/\[\[:space:\]\]/g, "\\s").replace(/\[:space:\]/g, "\\s").replace(/\[:alnum:\]/g, "A-Za-z0-9") : s.replace(/\[\[:space:\]\]/g, "\\s").replace(/\[:space:\]/g, "\\s").replace(/\[:alnum:\]/g, "A-Za-z0-9").replace(/\\([(){}|+?])|([(){}|+?])/g, (_m, a, b) => a ?? `\\${b}`), ci ? "i" : "");

function test(c, a) {
  const { f, abs } = c;
  const one = { "-e": (p) => f.has(abs(p)), "-f": (p) => f.has(abs(p)) && !f.isDir(abs(p)), "-d": (p) => f.isDir(abs(p)), "-r": (p) => f.has(abs(p)), "-w": (p) => f.has(abs(p)), "-x": (p) => f.has(abs(p)), "-s": (p) => Boolean(f.read(abs(p))), "-L": (p) => Boolean(f.at.get(abs(p))?.link), "-h": (p) => Boolean(f.at.get(abs(p))?.link), "-n": (s) => s !== "", "-z": (s) => s === "", "-t": () => false };
  const two = { "=": (x, y) => x === y, "==": (x, y) => x === y, "!=": (x, y) => x !== y, "-eq": (x, y) => +x === +y, "-ne": (x, y) => +x !== +y, "-gt": (x, y) => +x > +y, "-ge": (x, y) => +x >= +y, "-lt": (x, y) => +x < +y, "-le": (x, y) => +x <= +y, "-ef": (x, y) => f.has(abs(x)) && f.real(abs(x)) === f.real(abs(y)), "-nt": (x, y) => (f.stat(abs(x))?.mtime ?? 0) > (f.stat(abs(y))?.mtime ?? 0), "-ot": (x, y) => (f.stat(abs(x))?.mtime ?? 0) < (f.stat(abs(y))?.mtime ?? 0) };
  let i = 0;
  const prim = () => { if (a[i] === "!") { i++; return !prim(); } if (a[i] === "(") { i++; const v = or(); i++; return v; } if (two[a[i + 1]] && i + 2 < a.length) { const v = two[a[i + 1]](a[i], a[i + 2]); i += 3; return v; } if (one[a[i]] && i + 1 < a.length) { const v = one[a[i]](a[i + 1]); i += 2; return v; } return (a[i++] ?? "") !== ""; };
  const and = () => { let v = prim(); while (a[i] === "-a") { i++; const r = prim(); v = v && r; } return v; };
  const or = () => { let v = and(); while (a[i] === "-o") { i++; const r = and(); v = v || r; } return v; };
  return a.length ? or() : false;
}
function printf(args) {
  const f = args[0] ?? "", esc = (s) => s.replace(/\\([0-7]{1,3}|n|t|r|\\|"|'|a|b|e|x[0-9a-f]{2})/g, (_m, k) => ({ n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'", a: "\x07", b: "\b", e: "\x1b" })[k] ?? String.fromCharCode(k[0] === "x" ? parseInt(k.slice(1), 16) : parseInt(k, 8)));
  let rest = args.slice(1), out = "";
  do { let used = 0; out += esc(f).replace(/%(-?\d*)(?:\.(\d+))?([sdib%])/g, (_m, w, p, k) => { if (k === "%") return "%"; let v = rest[used++] ?? (k === "s" || k === "b" ? "" : "0"); if (k === "b") v = esc(v); if (p !== undefined && k === "s") v = v.slice(0, Number(p)); const n = Number(w || 0); return n < 0 ? v.padEnd(-n) : v.padStart(n, w.startsWith("0") ? "0" : " "); }); if (!used) break; rest = rest.slice(used); } while (rest.length);
  return out;
}
function find(c, args) {
  const roots = []; let i = 0;
  while (args[i] === "-L" || args[i] === "-H") i++;
  while (i < args.length && !/^[-(!]/.test(args[i])) roots.push(args[i++]);
  let deep = 99, shallow = 0, z = false, acts = false;
  const min = (n) => (e) => { const m = (c.host.now - e.mtime) / 60e3; return n[0] === "+" ? m > +n.slice(1) : n[0] === "-" ? m < +n.slice(1) : Math.ceil(m) === +n; };
  const glob = (g, ci) => new RegExp(`^${g.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, ci ? "i" : "");
  const out = [], gone = [];
  let bad = null;
  const expr = () => { let l = term(); while (args[i] === "-o" || args[i] === "-or") { i++; const a = l, b = term(); l = (e) => a(e) || b(e); } return l; };
  const term = () => { let l = null; while (i < args.length && !["-o", "-or", ")", "\\)"].includes(args[i])) { const a = l, b = prim(); if (!b) continue; l = a ? (e) => a(e) && b(e) : b; } return l ?? (() => true); };
  const prim = () => {
    const a = args[i++];
    if (a === "!" || a === "-not") { const p = prim(); return (e) => !p(e); }
    if (a === "(" || a === "\\(") { const p = expr(); i++; return p; }
    if (a === "-a" || a === "-and" || a === "-xdev") return null;
    if (a === "-maxdepth") { deep = +args[i++]; return null; }
    if (a === "-mindepth") { shallow = +args[i++]; return null; }
    if (a === "-name" || a === "-iname") { const g = glob(args[i++], a === "-iname"); return (e) => g.test(e.name); }
    if (a === "-path" || a === "-wholename") { const g = glob(args[i++]); return (e) => g.test(e.path); }
    if (a === "-type") { const t = args[i++]; return (e) => (t === "d") === e.dir; }
    if (a === "-mmin") return min(args[i++]);
    if (a === "-mtime") { const n = args[i++]; return min(n.replace(/\d+/, (d) => String(d * 1440))); }
    if (a === "-prune") return (e) => { e.prune = true; return true; };
    if (a === "-print") { acts = true; return (e) => { out.push(e.path); return true; }; }
    if (a === "-print0") { acts = true; z = true; return (e) => { out.push(e.path); return true; }; }
    if (a === "-delete") { acts = true; return (e) => { gone.push(e.path); return true; }; }
    bad = a;
    return null;
  };
  const hit = i < args.length ? expr() : () => true;
  if (bad) return none(`find ${bad} isn't in the stand-in`);
  let err = "";
  const go = (p, n) => { const s = c.f.stat(c.abs(p)); if (!s) { err += `find: ${p}: No such file or directory\n`; return; } const e = { path: p, name: base(p), dir: Boolean(s.dir), mtime: s.mtime }; if (n >= shallow && hit(e) && !acts) out.push(p); if (e.dir && !e.prune && n < deep) for (const x of c.f.list(c.abs(p))) go(`${p.replace(/\/$/, "")}/${x}`, n + 1); };
  for (const r of roots.length ? roots : ["."]) go(r, 0);
  for (const p of gone) c.f.remove(c.abs(p));
  return { code: err ? 1 : 0, stdout: z ? out.map((p) => `${p}\0`).join("") : lines(out), stderr: err, wrote: gone.length > 0 };
}
function sed(c, args) {
  const { o, rest } = flags(args, "e"), scripts = o.e ? args.flatMap((a, i) => (a === "-e" ? [args[i + 1]] : [])) : [rest.shift()], src = reads(c, rest.filter((r) => !scripts.includes(r)));
  const cmds = [];
  for (const s of scripts.flatMap((x) => x.split(/\n|;(?=\s*(?:s\W|\d|\/|[pdq]))/)).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:(\d+|\$)(?:,(\d+|\$))?|\/((?:\\.|[^/])*)\/(?:,\/((?:\\.|[^/])*)\/)?)?\s*(!)?\s*([\s\S]*)$/.exec(s), t = m[6], sub = t[0] === "s" ? new RegExp(`^s\\${t[1]}((?:\\\\.|[^\\\\${t[1]}])*)\\${t[1]}((?:\\\\.|[^\\\\${t[1]}])*)\\${t[1]}([gpIi]*)$`).exec(t) : null;
    if (!sub && !/^[pdq]$/.test(t)) return none(`sed "${s}" isn't in the stand-in`);
    cmds.push({ from: m[1], to: m[2], re: m[3] !== undefined ? re(m[3], o.E || o.r) : null, end: m[4] !== undefined ? re(m[4], o.E || o.r) : null, not: m[5], t, sub: sub && { re: new RegExp(re(sub[1].replaceAll(`\\${t[1]}`, t[1]), o.E || o.r).source, sub[3].includes("g") ? "g" : ""), to: sub[2].replace(/\$/g, "$$$$").replace(/\\(\d)/g, "$$$1").replace(/(^|[^\\])&/g, "$1$$&").replace(/\\(.)/g, "$1"), p: sub[3].includes("p") }, on: false });
  }
  const all = split1(src.text), out = [];
  for (const [n, l0] of all.entries()) {
    let l = l0, drop = false, quit = false;
    for (const k of cmds) {
      const at = (x) => (x === "$" ? all.length : +x);
      let hit = k.from ? (k.to ? n + 1 >= at(k.from) && n + 1 <= at(k.to) : n + 1 === at(k.from)) : k.re ? (k.end ? (k.on ? ((k.on = !k.end.test(l)), true) : (k.on = k.re.test(l))) : k.re.test(l)) : true;
      if (k.not) hit = !hit;
      if (!hit) continue;
      if (k.sub) { const was = l; l = l.replace(k.sub.re, k.sub.to); if (k.sub.p && l !== was) out.push(l); } else if (k.t === "p") out.push(l); else if (k.t === "d") { drop = true; break; } else { quit = true; break; }
    }
    if (!drop && !o.n) out.push(l);
    if (quit) break;
  }
  return ok(lines(out));
}
export const TOOLS = {
  true: () => ok(), false: () => no(), ":": () => ok(), sleep: (a) => ok("", { after: Math.max(5, Number(a[0]) * 1000 || 0) }),
  test: (a, c) => (test(c, a) ? ok() : no()), "[": (a, c) => (test(c, a.slice(0, -1)) ? ok() : no()),
  echo: (a) => ok(a[0] === "-n" ? a.slice(1).join(" ") : `${a.join(" ")}\n`), printf: (a) => ok(printf(a[0] === "--" ? a.slice(1) : a)),
  cat: (a, c) => { const r = reads(c, flags(a).rest); return r.bad ? { code: 1, stdout: r.text, stderr: `cat: ${r.bad}\n` } : ok(r.text); },
  ls: (a, c) => { const { o, rest } = flags(a), out = []; let err = ""; for (const p of rest.length ? rest : ["."]) { const l = c.f.list(c.abs(p)); if (!l && !c.f.has(c.abs(p))) { err += `ls: ${p}: No such file or directory\n`; continue; } let n = l && !o.d ? l.filter((x) => o.a || o.A || x[0] !== ".") : [p]; if (o.t) n = n.map((x) => [x, c.f.stat(l ? `${c.abs(p)}/${x}` : c.abs(p))?.mtime ?? 0]).sort((x, y) => y[1] - x[1]).map(([x]) => x); if (o.p || o.F) n = n.map((x) => (c.f.isDir(`${c.abs(p)}/${x}`) ? `${x}/` : x)); out.push(...n); } return { code: err ? 1 : 0, stdout: lines(out), stderr: err }; },
  mkdir: (a, c) => { const { o, rest } = flags(a, "m"); for (const p of rest) { if (c.f.has(c.abs(p)) && !o.p) return no(`mkdir: ${p}: File exists`); if (!o.p && !c.f.isDir(posix.dirname(c.abs(p)))) return no(`mkdir: ${p}: No such file or directory`); c.f.mkdir(c.abs(p)); } return ok("", { wrote: true }); },
  rm: (a, c) => { const { o, rest } = flags(a); for (const p of rest) { if (!c.f.has(c.abs(p))) { if (o.f) continue; return no(`rm: ${p}: No such file or directory`); } if (c.f.isDir(c.abs(p)) && !o.r && !o.R) return no(`rm: ${p}: is a directory`); c.f.remove(c.abs(p)); } return ok("", { wrote: true }); },
  rmdir: (a, c) => { for (const p of flags(a).rest) { if (!c.f.isDir(c.abs(p))) return no(`rmdir: ${p}: No such file or directory`); if (c.f.list(c.abs(p)).length) return no(`rmdir: ${p}: Directory not empty`); c.f.remove(c.abs(p)); } return ok("", { wrote: true }); },
  mv: (a, c) => { const { o, rest } = flags(a), to = c.abs(rest.at(-1)); for (const p of rest.slice(0, -1)) { const at = c.f.isDir(to) ? `${to}/${base(p)}` : to; if (!c.f.has(c.abs(p))) return no(`mv: ${p}: No such file or directory`); if (o.n && c.f.has(at)) return ok(); if (c.f.has(at) && !c.f.isDir(at)) c.f.remove(at); c.f.move(c.abs(p), at); } return ok("", { wrote: true }); },
  cp: (a, c) => { const { rest } = flags(a), to = c.abs(rest.at(-1)); for (const p of rest.slice(0, -1)) { if (!c.f.has(c.abs(p))) return no(`cp: ${p}: No such file or directory`); c.f.copy(c.abs(p), c.f.isDir(to) ? `${to}/${base(p)}` : to); } return ok("", { wrote: true }); },
  // Without -s it's the file itself under a second name, and one that's there already isn't written over.
  ln: (a, c) => { const { o, rest } = flags(a); if (!o.s) { const [from, to] = rest.map(c.abs); if (!c.f.has(from) || (c.f.has(to) && !o.f)) return no(`ln: ${rest[1]}: File exists`); c.f.copy(from, to); return ok("", { wrote: true }); } c.f.link(c.abs(rest[0]), c.abs(rest[1])); return ok("", { wrote: true }); },
  touch: (a, c) => { for (const p of flags(a, "rt").rest) c.f.write(c.abs(p), c.f.read(c.abs(p)) ?? ""); return ok("", { wrote: true }); },
  trash: (a, c) => { for (const p of flags(a).rest) if (!c.f.remove(c.abs(p))) return no(`trash: ${p}: no such file`); return ok("", { wrote: true }); },
  chmod: (a, c) => { const [bits, ...of] = flags(a).rest; if (!of.every((p) => c.f.has(c.abs(p)))) return no("chmod: No such file or directory"); if (/^[0-7]+$/.test(bits)) for (const p of of) { const n = c.f.at.get(c.f.real(c.abs(p))); if (n) n.mode = (n.dir ? 0o40000 : 0o100000) | parseInt(bits, 8); } return ok(); },
  head: (a, c) => { const m = /^-(\d+)$/.exec(a[0] ?? ""), { o, rest } = flags(m ? a.slice(1) : a, "nc"), r = reads(c, rest); return r.bad ? no(`head: ${r.bad}`) : ok(o.c ? r.text.slice(0, +o.c) : lines(split1(r.text).slice(0, +(m?.[1] ?? o.n ?? 10)))); },
  tail: (a, c) => { const m = /^-(\d+)$/.exec(a[0] ?? ""), { o, rest } = flags(m ? a.slice(1) : a, "nc"), r = reads(c, rest), n = String(m?.[1] ?? o.n ?? 10); return r.bad ? no(`tail: ${r.bad}`) : ok(o.c ? r.text.slice(o.c[0] === "+" ? +o.c.slice(1) - 1 : -o.c) : lines(split1(r.text).slice(n[0] === "+" ? +n.slice(1) - 1 : -Number(n)))); },
  wc: (a, c) => {
    const { o, rest } = flags(a), all = !(o.l || o.w || o.c || o.m), rows = [];
    for (const p of rest.length ? rest : [null]) { const t = p === null ? c.input : c.f.read(c.abs(p)); if (t === null) return no(`wc: ${p}: open: No such file or directory`); rows.push([[(o.l || all) && t.split("\n").length - 1, (o.w || all) && t.split(/\s+/).filter(Boolean).length, (o.c || o.m || all) && Buffer.byteLength(t)].filter((x) => x !== undefined && x !== false), p]); }
    if (rows.length > 1) rows.push([rows[0][0].map((_, i) => rows.reduce((n, [v]) => n + v[i], 0)), "total"]);
    return ok(lines(rows.map(([v, p]) => `${v.map((x) => ` ${String(x).padStart(7)}`).join("")}${p === null ? "" : ` ${p}`}`)));
  },
  sort: (a, c) => { const { o, rest } = flags(a, "kt"), r = reads(c, rest); let l = o.z ? r.text.split("\0").filter(Boolean) : split1(r.text); const key = (x) => (o.k ? x.split(o.t ?? /\s+/)[parseInt(o.k, 10) - 1] ?? "" : x); l.sort((x, y) => (o.n ? parseFloat(key(x)) - parseFloat(key(y)) : key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0)); if (o.r) l.reverse(); if (o.u) l = [...new Set(l)]; return ok(o.z ? l.map((x) => `${x}\0`).join("") : lines(l)); },
  uniq: (_a, c) => ok(lines(split1(c.input).filter((l, i, all) => l !== all[i - 1]))),
  grep: (a, c) => {
    const { o, rest } = flags(a, "emABC"), many = a.flatMap((x, i) => (/^-[a-zA-Z]*e$/.test(x) ? [a[i + 1]] : [])), pats = many.length ? many : [rest.shift() ?? ""], ci = Boolean(o.i);
    const one = pats.map((pat) => (o.F ? { test: (l) => (o.x ? l === pat : ci ? l.toLowerCase().includes(pat.toLowerCase()) : l.includes(pat)) } : re(o.x ? `^(?:${pat})$` : pat, o.E, ci))), m = { test: (l) => one.some((x) => x.test(l)) };
    const files = rest.length ? rest.flatMap((p) => (o.r && c.f.isDir(c.abs(p)) ? c.f.under(c.abs(p)).filter((x) => !c.f.isDir(x)) : [p])) : ["-"], out = [];
    for (const p of files) { const t = p === "-" ? c.input : c.f.read(c.abs(p)); if (t === null) continue; const hit = split1(t).map((l, i) => [i + 1, l]).filter(([, l]) => m.test(l) !== Boolean(o.v)); if (o.l) { if (hit.length) out.push(p); } else if (o.c) out.push(files.length > 1 ? `${p}:${hit.length}` : String(hit.length)); else for (const [i, l] of o.m ? hit.slice(0, +o.m) : hit) out.push(`${files.length > 1 && !o.h ? `${p}:` : ""}${o.n ? `${i}:` : ""}${o.o && !o.F ? l.match(one.find((x) => x.test(l)))?.[0] ?? "" : l}`); if (!hit.length && o.c) out.miss = true; }
    return { code: out.length && !out.miss ? 0 : 1, stdout: o.q ? "" : lines(out), stderr: "" };
  },
  sed: (a, c) => sed(c, a), find: (a, c) => find(c, a),
  tr: (a, c) => { const { o, rest } = flags(a), set = (s) => s.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\0/g, "\0").replace(/\\r/g, "\r").replace(/(.)-(.)/g, (_m, x, y) => { let r = ""; for (let i = x.charCodeAt(0); i <= y.charCodeAt(0); i++) r += String.fromCharCode(i); return r; }), from = set(rest[0] ?? ""), to = set(rest[1] ?? ""); return ok(o.d ? [...c.input].filter((x) => !from.includes(x)).join("") : [...c.input].map((x) => { const i = from.indexOf(x); return i < 0 ? x : to[Math.min(i, to.length - 1)]; }).join("")); },
  cut: (a, c) => { const { o, rest } = flags(a, "dfc"), r = reads(c, rest), [x, y] = String(o.f ?? o.c).split("-"), n = String(o.f ?? o.c).includes("-") ? [+(x || 1), +(y || 1e6)] : [+x, +x]; return ok(lines(split1(r.text).map((l) => (o.c ? l.slice(n[0] - 1, n[1]) : l.includes(o.d ?? "\t") ? l.split(o.d ?? "\t").slice(n[0] - 1, n[1]).join(o.d ?? "\t") : l)))); },
  dirname: (a) => ok(`${posix.dirname(flags(a).rest[0])}\n`), basename: (a) => { const [p, s] = flags(a).rest; return ok(`${posix.basename(p, s)}\n`); },
  realpath: (a, c) => { const p = flags(a).rest; return p.every((x) => c.f.has(c.abs(x))) ? ok(lines(p.map((x) => c.f.real(c.abs(x))))) : no("realpath: No such file or directory"); }, readlink: (a, c) => { const l = c.f.at.get(c.abs(flags(a).rest[0]))?.link; return l ? ok(`${l}\n`) : no(); },
  date: (a, c) => { const d = new Date(c.host.now), p = (n) => String(n).padStart(2, "0"), f = a.find((x) => x[0] === "+"); return ok(`${f ? f.slice(1).replace(/%([sYmdHMSF])/g, (_m, k) => ({ s: Math.floor(d / 1000), Y: d.getFullYear(), m: p(d.getMonth() + 1), d: p(d.getDate()), H: p(d.getHours()), M: p(d.getMinutes()), S: p(d.getSeconds()), F: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` })[k]) : d.toString()}\n`); },
  stat: (a, c) => { const { o, rest } = flags(a, "fc"), f = o.f ?? o.c; const out = []; for (const p of rest) { const s = c.f.stat(c.abs(p)); if (!s) return no(`stat: ${p}: No such file or directory`); out.push(String(f ?? "%m").replace(/%([mzNaYsnpi])/g, (_m, k) => ({ m: Math.floor(s.mtime / 1000), Y: Math.floor(s.mtime / 1000), z: Buffer.byteLength(s.text ?? ""), s: Buffer.byteLength(s.text ?? ""), N: p, n: p, a: Math.floor(s.mtime / 1000), p: "100644", i: 1 })[k])); } return ok(lines(out)); },
  du: (a, c) => { const p = flags(a).rest[0] ?? "."; if (!c.f.has(c.abs(p))) return no(`du: ${p}: No such file or directory`); const n = c.f.under(c.abs(p)).reduce((s, x) => s + 4 * Math.ceil(Buffer.byteLength(c.f.read(x) ?? "") / 4096), 0); return ok(`${n}\t${p}\n`); },
  cksum: (a, c) => { const t = reads(c, a).text; return ok(`${parseInt(createHash("sha1").update(t).digest("hex").slice(0, 8), 16)} ${Buffer.byteLength(t)}\n`); },
  shasum: (a, c) => { const { o, rest } = flags(a, "a"), t = reads(c, rest); return t.bad ? no(`shasum: ${t.bad}`) : ok(`${createHash(`sha${o.a ?? 1}`).update(t.text).digest("hex")}  ${rest[0] ?? "-"}\n`); },
  tee: (a, c) => { for (const p of flags(a).rest) c.f.write(c.abs(p), c.input); return ok(c.input, { wrote: true }); },
  xargs: (a, c) => { const z = a[0] === "-0", rest = z ? a.slice(1) : a, items = (z ? c.input.split("\0") : c.input.split(/\s+/)).filter(Boolean); return items.length ? now(c.host, rest[0], [...rest.slice(1), ...items], { cwd: c.cwd, env: c.env, input: "" }) ?? none() : ok(); },
  mktemp: (a, c) => { const { o, rest } = flags(a, "t"), p = c.abs((rest[0] ?? "/tmp/tmp.XXXXXX").replace(/X{3,}/, () => `d${++c.host.seq}`)); if (o.d) c.f.mkdir(p); else c.f.write(p, ""); return ok(`${p}\n`, { wrote: true }); },
  seq: (a) => { const [x, y] = a.length > 1 ? a.map(Number) : [1, +a[0]]; return ok(lines(Array.from({ length: Math.max(0, y - x + 1) }, (_, i) => String(x + i)))); },
  node: (a) => (a[0] === "--version" || a[0] === "-v" ? ok("v22.12.0\n") : null),
  uname: () => ok("Darwin\n"), id: () => ok("501\n"), whoami: () => ok("sam\n"), ps: () => no(), pgrep: () => no(), kill: () => ok("", { wrote: true }), launchctl: () => no(),
  pbcopy: (_a, c) => { c.host.clipboard = c.input; return ok("", { wrote: true }); }, pbpaste: (_a, c) => ok(c.host.clipboard ?? ""), open: () => ok("", { wrote: true }), "xdg-open": () => ok("", { wrote: true }), osascript: () => none(),
  command: (a, c) => { const n = a[1], has = Object.hasOwn(TOOLS, n) || ["git", "sh", "node", "herdr-app", ...(c.host.state.installed ?? ["claude", "codex"])].includes(n) || /^herdr-ws-/.test(n); return has ? ok(`/usr/bin/${n}\n`) : no(); },
  which: (a, c) => TOOLS.command(["-v", a[0]], c),
  // gh: the state's `github`: { user, repos: { "acme/api": { prs: [...], issues: [...] } } }.
  gh: (a, c) => {
    const hub = c.host.state.github, { o, rest } = flags(a, "RqHBL"), fields = String(opt(a, "--json") ?? "").split(",").filter(Boolean), q = opt(a, "--jq") ?? opt(a, "-q");
    if (!hub) return no("To get started with GitHub CLI, please run:  gh auth login", 4);
    if (a[0] === "auth") return ok("github.com\n  ✓ Logged in to github.com account sam\n");
    if (a[0] === "api" && rest[1] === "user") return ok(q ? jq({ login: hub.user }, q) : JSON.stringify({ login: hub.user }));
    const at = remoteOf(c), slug = opt(a, "--repo") ?? opt(a, "-R") ?? a.map((x) => /github\.com\/([^/]+\/[^/]+)\/(pull|issues)\//.exec(x)?.[1]).find(Boolean) ?? at, repo = hub.repos?.[String(slug ?? "").replace(/^.*github\.com[/:]/, "")];
    if (a[0] === "repo" && a[1] === "view") { const named = a.slice(2).find((x) => /^[\w.-]+\/[\w.-]+$/.test(x)) ?? slug, r = hub.repos?.[named]; if (!r) return no("GraphQL: Could not resolve to a Repository"); const v = { nameWithOwner: named, defaultBranchRef: { name: "main" }, viewerPermission: "ADMIN", viewerDefaultMergeMethod: "SQUASH", squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: false, deleteBranchOnMerge: false, url: `https://github.com/${named}`, isPrivate: false, ...r.view }; return ok(q ? jq(v, q) : JSON.stringify(picked([v], fields)[0])); }
    if (!["pr", "issue"].includes(a[0]) || !repo) return repo || a[0] === "api" ? null : no("no git remotes found");
    const all = (repo[a[0] === "pr" ? "prs" : "issues"] ?? []).map((x) => ({ state: "OPEN", isDraft: false, isCrossRepository: false, baseRefName: "main", mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "", statusCheckRollup: [], ...x }));
    const bare = (l) => l.filter((x, i) => !(i && /^--(json|jq|repo|state|limit|head|base|title|body|body-file|label|author|search|match-head-commit|subject|reviewer|assignee|template)$/.test(l[i - 1]))), end = a.indexOf("--");
    const word = end < 0 ? flags(bare(a.slice(2)), "RqHBLsltAaSbFr").rest[0] : a[end + 1] ?? flags(bare(a.slice(2, end)), "RqHBLsltAaSbFr").rest[0];
    if (a[1] === "list" && word !== undefined) return no(`unknown argument "${word}"; please quote all values that have spaces`);
    // One of them, as gh finds it: by its number or address, or by its branch ("owner:branch" from a fork), else the
    // folder's own branch. A branch's open one comes first, then the newest; a main branch's closed ones don't count.
    const find = (rows) => {
      const number = /^#?(\d+)$|\/(?:pull|issues)\/(\d+)/.exec(word ?? ""), nr = number?.[1] ?? number?.[2];
      if (nr || a[0] === "issue") return rows.find((p) => String(p.number) === nr) ?? `GraphQL: Could not resolve to a ${a[0] === "pr" ? "PullRequest" : "issue or pull request"} with the number of ${nr}. (repository.pullRequest)`;
      const branch = word ?? opt(a, "--head") ?? branchOf(c), open = (p) => (p.state ?? "OPEN") === "OPEN", label = (p) => (p.isCrossRepository ? `${p.headRepositoryOwner?.login ?? "fork"}:${p.headRefName}` : p.headRefName);
      return rows.filter((p) => (word ? label(p) : p.headRefName) === branch && (open(p) || branch !== (repo.view?.defaultBranchRef?.name ?? "main"))).sort((x, y) => open(y) - open(x) || y.number - x.number)[0] ?? `no pull requests found for branch "${branch}"`;
    };
    if (a[1] === "list") { const head = opt(a, "--head") ?? opt(a, "-H"), st = String(opt(a, "--state") ?? "open").toUpperCase(); return ok(`${JSON.stringify(picked(all.filter((p) => (!head || p.headRefName === head) && (st === "ALL" || p.state === st)), fields))}\n`); }
    if (a[1] === "view" || a[1] === "checks") { const one = find(all); return typeof one !== "string" ? ok(q ? jq(one, q) : JSON.stringify(picked([one], fields)[0])) : no(one); }
    // What changes GitHub is answered as done, on the state's own pull requests.
    if (a[1] === "create") { const p = { number: 100 + (repo.prs ??= []).length, title: opt(a, "--title") ?? "", headRefName: opt(a, "--head") ?? branchOf(c), isDraft: a.includes("--draft") }; p.url = `https://github.com/${String(slug).replace(/^.*github\.com[/:]/, "")}/pull/${p.number}`; repo.prs.push(p); return ok(`${p.url}\n`, { wrote: true }); }
    const one = find((repo.prs ??= []));
    if (typeof one === "string") return no(one);
    if (a[1] === "merge") Object.assign(one, a.includes("--auto") ? { autoMergeRequest: {} } : { state: "MERGED", mergedAt: new Date(c.host.now).toISOString() });
    if (a[1] === "ready") one.isDraft = a.includes("--undo");
    if (a[1] === "close") one.state = "CLOSED";
    return ok("", { wrote: true });
  },
  // hc: the state's terminals, in hc's own shapes and exit codes (herdr-core's cli.rs): JSON when it's piped, as it is here.
  hc: (a, c) => {
    const all = [...(c.host.state.terminals ?? []), ...(c.host.ran ?? [])], json = (v) => ok(`${JSON.stringify(v)}\n`), did = (v) => ({ ...json(v), wrote: true });
    const end = a.indexOf("--"), before = end < 0 ? a.slice(1) : a.slice(1, end), VALUED = /^--(lines|label|if|timeout|cwd|name|on|output|where)$/;
    const words = [...before.filter((x, i) => !/^-/.test(x) && !VALUED.test(before[i - 1] ?? "")), ...(end < 0 ? [] : a.slice(end + 1))];
    const full = (t) => {
      const at = t.created_ms ?? (t.created_at === undefined ? c.host.now : typeof t.created_at === "number" ? t.created_at : Date.parse(t.created_at)), argv = t.argv ?? [], app = t.report?.app ?? t.app ?? null;
      return { address: t.address, argv, cols: 120, created_ms: at, cwd: t.cwd ?? null, die_with_parent: Boolean(t.parent), exit_code: t.exit_code ?? null, finished_ms: t.finished_ms ?? null, foreground: t.foreground ?? { argv, cwd: t.cwd ?? null, name: base(argv[0] ?? "sh"), pid: t.pid ?? null }, identity: `demo-${t.address}`, keep: false, labels: t.labels ?? {}, name: t.name ?? null, notify: true, parent: t.parent ?? null, pid: t.pid ?? null, reason: t.reason ?? null, reported: Boolean(t.status), rm: false, rows: 40, screen: t.screen ?? "", signal: null, state: t.state ?? "live", status: typeof t.status === "string" ? { app, msg: "", state: t.status } : t.status ?? null, status_ms: at, template: t.template ?? null, title: t.title ?? "", turn: t.turn ?? 0 };
    };
    const short = (t) => { const f = full(t), o = {}; for (const k of ["address", "name", "template", "parent", "state", "turn", "exit_code", "signal", "reason", "cwd"]) if (f[k] !== null) o[k] = f[k]; if (f.status) o.status = f.status.state; o.agent = f.status?.app ?? f.foreground.name; if (f.labels.where) o.where = f.labels.where; return o; };
    if (a[0] === "ls") {
      const labels = before.filter((_x, i) => before[i - 1] === "--label").map((l) => l.split("=")), rows = all.filter((t) => labels.every(([k, v]) => t.labels?.[k] === v)), live = rows.filter((t) => (t.state ?? "live") === "live");
      return json({ hidden_finished: before.includes("--all") ? 0 : rows.length - live.length, terminals: (before.includes("--all") ? rows : live).map(short) });
    }
    if (a[0] === "machine") return a[1] === "ls" ? json({ machines: [] }) : null;
    if (a[0] === "run") {
      if (!before.includes("--bg")) return null; // it waits for its program, which nobody runs here
      const t = { address: `t${90 + ++c.host.seq}`, argv: words, cwd: opt(before, "--cwd") ?? c.cwd, name: opt(before, "--name"), created_ms: c.host.now };
      (c.host.ran ??= []).push(t);
      return did(short(t));
    }
    if (!["get", "read", "send", "keys", "interrupt", "kill", "rm", "label", "keep"].includes(a[0])) return null;
    const one = all.find((t) => t.address === words[0] || (t.name && t.name === words[0]));
    if (!one) return no(JSON.stringify({ error: { hint: "see `hc ls --all`", kind: "not_found", message: `no terminal ${JSON.stringify(words[0] ?? "")}` } }), 3);
    if (a[0] === "get") return json(full(one));
    if (a[0] === "read") return before.includes("--json") ? json({ complete: true, how: "screen", text: one.screen ?? "" }) : ok(one.screen ?? "");
    return did(a[0] === "send" ? { started: true, status: full(one).status?.state ?? null, turn: full(one).turn + 1 } : a[0] === "rm" ? { removed: one.address } : ["keys", "interrupt"].includes(a[0]) ? {} : full(one));
  },
  "herdr-app": (a, c) => { if (a[0] !== "do") return a[0] === "status" ? ok("Herdr 0.1.21\n") : null; let args = {}; try { args = JSON.parse(a[2] ?? "{}"); } catch { return no("bad arguments"); } c.host.run(a[1], args, true); return ok("{}\n", { wrote: true }); },
};
const opt = (a, name) => { const i = a.findIndex((x) => x === name || x.startsWith(`${name}=`)); return i < 0 ? null : a[i] === name ? a[i + 1] : a[i].slice(name.length + 1); };
const remoteOf = (c) => { if (c.remote !== undefined) return c.remote; const r = git(c.host, ["remote", "get-url", "origin"], c); return r.code === 0 ? r.stdout.trim().replace(/^.*github\.com[/:]/, "").replace(/\.git$/, "") : null; };
const branchOf = (c) => c.branch ?? git(c.host, ["branch", "--show-current"], c).stdout.trim();
