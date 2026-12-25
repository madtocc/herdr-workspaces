// The package's own commands (mods/ws-switcher/bin/herdr-ws-*), answered by their own code on the run's files in
// memory: no process is started, and what they import of Node (fs, os, child_process …) is one of these stand-ins.
// Only what works without waiting (herdr-ws-spec, -inbox, -run …); one that can't be answered so says why.
import * as nodePath from "node:path";
import * as nodeCrypto from "node:crypto";
import * as nodeUrl from "node:url";
import { posix } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

class Exit extends Error { constructor(code) { super(`exit ${code}`); this.exit = code; } }
export const TOOL_NAMES = {
  "node:fs": ["readFileSync", "writeFileSync", "appendFileSync", "existsSync", "statSync", "lstatSync", "readdirSync", "mkdirSync", "rmSync", "rmdirSync", "unlinkSync", "renameSync", "copyFileSync", "cpSync", "realpathSync", "openSync", "writeSync", "closeSync", "fsyncSync", "chmodSync", "utimesSync", "constants"],
  "node:os": ["homedir", "tmpdir", "platform", "userInfo", "hostname"],
  "node:child_process": ["spawnSync", "execFileSync", "spawn", "execFile"],
  "node:path": Object.keys(nodePath).filter((k) => k !== "default"),
  "node:crypto": ["randomUUID", "randomBytes", "createHash", "randomInt"],
  "node:url": ["fileURLToPath", "pathToFileURL", "URL"],
  "node:zlib": ["deflateSync", "inflateSync", "gzipSync", "gunzipSync", "inflateRawSync"], "node:net": [], "node:http": [], "node:https": [], "node:events": ["EventEmitter"], "node:readline": [],
};
const code = (c, p, op) => Object.assign(new Error(`${c}: ${op} '${p}'`), { code: c });

export function toolModule(host, name, call) {
  const f = host.files, abs = (p) => (p instanceof URL ? decodeURIComponent(p.pathname) : posix.resolve(call.cwd, String(p)));
  const cant = (what) => () => { throw new Error(`the stand-in can't do ${what} for a command`); };
  const wrote = (p) => { call.wrote = true; return p; };
  const stat = (p) => { const n = f.stat(p); if (!n) throw code("ENOENT", p, "stat"); return { isDirectory: () => Boolean(n.dir), isFile: () => !n.dir, isSymbolicLink: () => false, size: n.dir ? 0 : Buffer.byteLength(n.text), mtimeMs: n.mtime, mtime: new Date(n.mtime), ctimeMs: n.mtime, birthtimeMs: n.mtime, mode: n.mode ?? (n.dir ? 0o40755 : 0o100644), ino: 1, dev: 1, uid: 501, nlink: 1 }; };
  const fds = (host.fds ??= new Map());
  switch (name) {
    case "node:fs": {
      const m = {
        readFileSync: (p, o) => { const t = f.read(abs(p)); if (t === null) throw code(f.isDir(abs(p)) ? "EISDIR" : "ENOENT", p, "open"); return o ? t : Buffer.from(t); },
        writeFileSync: (p, t, o) => { const at = wrote(abs(p)); if (o?.flag === "wx" && f.has(at)) throw code("EEXIST", p, "open"); if (!f.isDir(posix.dirname(at))) throw code("ENOENT", p, "open"); f.write(at, String(t)); },
        appendFileSync: (p, t) => f.write(wrote(abs(p)), (f.read(abs(p)) ?? "") + t),
        existsSync: (p) => f.has(abs(p)),
        statSync: (p, o) => (o?.throwIfNoEntry === false && !f.has(abs(p)) ? undefined : stat(abs(p))), lstatSync: (p, o) => m.statSync(p, o),
        readdirSync: (p, o) => { const l = f.list(abs(p)); if (!l) throw code("ENOENT", p, "scandir"); return o?.withFileTypes ? l.map((n) => ({ name: n, parentPath: abs(p), isDirectory: () => f.isDir(`${abs(p)}/${n}`), isFile: () => !f.isDir(`${abs(p)}/${n}`), isSymbolicLink: () => false })) : l; },
        mkdirSync: (p, o) => { if (f.has(abs(p)) && !o?.recursive) throw code("EEXIST", p, "mkdir"); f.mkdir(wrote(abs(p))); },
        rmSync: (p, o) => { if (!f.remove(wrote(abs(p))) && !o?.force) throw code("ENOENT", p, "rm"); }, unlinkSync: (p) => m.rmSync(p), rmdirSync: (p) => { if (f.list(abs(p))?.length) throw code("ENOTEMPTY", p, "rmdir"); m.rmSync(p); },
        renameSync: (a, b) => { if (!f.has(abs(a))) throw code("ENOENT", a, "rename"); f.move(wrote(abs(a)), abs(b)); }, copyFileSync: (a, b) => f.copy(abs(a), wrote(abs(b))), cpSync: (a, b) => f.copy(abs(a), wrote(abs(b))),
        realpathSync: (p) => { if (!f.has(abs(p))) throw code("ENOENT", p, "realpath"); return f.real(abs(p)); },
        openSync: (p, how) => { const at = abs(p); if (/x/.test(how) && f.has(at)) throw code("EEXIST", p, "open"); if (/w/.test(how)) f.write(wrote(at), ""); const n = 10 + fds.size; fds.set(n, at); return n; },
        writeSync: (fd, t) => f.write(fds.get(fd), (f.read(fds.get(fd)) ?? "") + t), closeSync: () => {}, fsyncSync: () => {}, chmodSync: () => {}, utimesSync: () => {}, constants: {},
      };
      m.realpathSync.native = m.realpathSync;
      return m;
    }
    case "node:os": return { homedir: () => host.home, tmpdir: () => "/tmp", platform: () => "darwin", hostname: () => "demo", userInfo: () => ({ username: "sam", homedir: host.home, shell: "/bin/zsh" }) };
    case "node:child_process": {
      const spawnSync = (cmd, args = [], o = {}) => { const r = call.program(cmd, args, { cwd: o.cwd ? abs(o.cwd) : call.cwd, input: o.input ?? "", env: o.env ?? {} }); if (r.wrote) call.wrote = true; const s = (t) => (o.encoding ? t : Buffer.from(t)); if (r.none) return { status: null, signal: null, stdout: s(""), stderr: s(""), error: code("ENOENT", cmd, "spawnSync") }; return { status: r.code, signal: null, stdout: s(r.stdout), stderr: s(r.stderr), pid: 4242 }; };
      return { spawnSync, execFileSync: (c, a, o) => { const r = spawnSync(c, a, o); if (r.status !== 0) throw Object.assign(r.error ?? new Error(`${c} failed`), r); return r.stdout; }, spawn: cant("spawn"), execFile: cant("execFile") };
    }
    case "node:path": return nodePath;
    case "node:crypto": return nodeCrypto;
    case "node:url": return { ...nodeUrl, URL };
    default: return new Proxy({}, { get: (_t, k) => cant(`${name}'s ${String(k)}`) });
  }
}

// What a command's file sees for Node's globals.
export const toolGlobals = (host, call) => {
  const proc = {
    argv: ["/usr/bin/node", call.path, ...call.args], env: { HOME: host.home, PATH: "/usr/bin:/bin", HERDR_APP_HOME: host.app, USER: "sam", ...call.env }, pid: 4242, ppid: 4241, getuid: () => 501, geteuid: () => 501, getgid: () => 20, getegid: () => 20, platform: "darwin", execPath: "/usr/bin/node", version: process.version, versions: process.versions, exitCode: 0,
    cwd: () => call.cwd, exit: (c) => { call.left ??= { code: c ?? proc.exitCode ?? 0 }; throw new Exit(call.left.code); }, on: () => proc, once: () => proc, off: () => proc, removeAllListeners: () => proc, removeListener: () => proc, listenerCount: () => 0, kill: () => { throw code("ESRCH", "", "kill"); }, uptime: () => 1, hrtime: process.hrtime, emitWarning() {},
    stdout: { write: (s) => { call.out += s; return true; }, isTTY: false, on() {} }, stderr: { write: (s) => { call.err += s; return true; }, isTTY: false, on() {} }, stdin: { isTTY: true, on() {}, setEncoding() {} },
  };
  call.process = proc;
  const line = (k) => (...a) => { call[k] += `${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`; };
  // Its own address: in the run's app folder, not in this checkout.
  const here = (url) => nodeUrl.pathToFileURL(nodeUrl.fileURLToPath(url).replace(host.modsDir, `${host.app}/mods`)).href;
  return { here, process: proc, Date: host.NodeClock, console: { log: line("out"), info: line("out"), error: line("err"), warn: line("err") }, fetch: async () => { throw new Error("no network in the stand-in"); }, Buffer, URL, URLSearchParams, TextEncoder, TextDecoder };
};

// Which of the package's scripts a call runs: { file (in mods/), args }, null: none of them. A short sh file that only
// finds Node and starts a script of the package's (herdr-ws-secret …) is that script.
export function ours(host, words) {
  const bin = words.findIndex((w) => /(^|\/)herdr-ws-[a-z]+$/.test(w)), root = `${host.app}/mods/`, js = words.findIndex((w) => w.startsWith(root) && /\.m?js$/.test(w));
  const at = bin >= 0 && (js < 0 || bin < js) ? bin : js;
  if (at < 0) return null;
  let file = at === bin ? `ws-switcher/bin/${words[at].split("/").pop()}` : words[at].slice(root.length);
  if (!existsSync(join(host.modsDir, file))) return null;
  if (at === bin) { const text = readFileSync(join(host.modsDir, file), "utf8"); if (text.startsWith("#!/bin/sh")) { const to = /^exec node "\$mod\/([^"]+)" "\$@"$/m.exec(text)?.[1]; if (!to) return null; file = `ws-switcher/${to}`; } }
  return { at, file, args: words.slice(at + 1) };
}
// Runs one: { code, stdout, stderr, wrote } or { none, note }.
export async function command(host, { file, args }, { cwd, env = {}, program }) {
  quiet();
  const n = (host.calls ??= new Map()).size + 1, call = { args, cwd, env, program, out: "", err: "", path: `${host.app}/mods/${file}` };
  host.calls.set(String(n), call);
  try {
    await host.bring(`${host.modsUrl()}${file}?drive=${host.id}&tool=${n}`);
    // One that carries on after its first turn (main().then(…)) gets a moment to end.
    for (let i = 0; i < 20 && !call.left; i++) await new Promise((r) => setImmediate(r));
  } catch (e) {
    if (e?.exit === undefined) return { none: true, note: `the stand-in couldn't answer it: ${String(e?.message ?? e).split("\n")[0]}` };
  }
  return { code: Number(call.left?.code ?? call.process?.exitCode ?? 0), stdout: call.out, stderr: call.err, wrote: Boolean(call.wrote) };
}
// process.exit() in a command's promise ends it by throwing: that one isn't an error of anybody's.
let hushed = false;
function quiet() { if (hushed) return; hushed = true; process.on("unhandledRejection", (e) => { if (e?.exit === undefined) throw e; }); }
