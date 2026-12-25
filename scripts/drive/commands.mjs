// The package's own commands (mods/ws-switcher/bin/herdr-ws-*), answered by their own code on the run's files in
// memory: no process is started, and what they import of Node (fs, os, child_process …) is one of these stand-ins.
// Only what works without waiting (herdr-ws-spec, -inbox, -run …); one that can't be answered so says why.
import * as nodePath from "node:path";
import * as nodeCrypto from "node:crypto";
import * as nodeUrl from "node:url";
import { posix } from "node:path";
import { constants, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

class Exit extends Error { constructor(code) { super(`exit ${code}`); this.exit = code; } }
export const TOOL_NAMES = {
  "node:fs": ["readFileSync", "writeFileSync", "appendFileSync", "existsSync", "accessSync", "statSync", "lstatSync", "readdirSync", "mkdirSync", "rmSync", "rmdirSync", "unlinkSync", "renameSync", "linkSync", "copyFileSync", "cpSync", "realpathSync", "openSync", "writeSync", "readSync", "fstatSync", "closeSync", "fsyncSync", "chmodSync", "utimesSync", "constants"],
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
  // What isn't here is named in the command's answer too: its own catch often takes the error.
  const cant = (what) => () => { call.lacks ??= what; throw new Error(`the stand-in can't do ${what} for a command`); };
  // After process.exit() nothing more happens, also in the command's own catch and finally.
  const led = (m, of) => new Proxy(m, { get: (t, k) => { const v = t[k]; if (v === undefined && typeof k === "string" && !["then", "default"].includes(k)) return cant(`${of}.${k}`); return typeof v !== "function" || k === "realpathSync" ? v : (...a) => { if (call.left) throw new Exit(call.left.code); return v(...a); }; } });
  const wrote = (p) => { call.wrote = true; return p; };
  const stat = (p) => { const n = f.stat(p); if (!n) throw code("ENOENT", p, "stat"); return { isDirectory: () => Boolean(n.dir), isFile: () => !n.dir, isSymbolicLink: () => false, isFIFO: () => false, isSocket: () => false, isCharacterDevice: () => false, isBlockDevice: () => false, size: n.dir ? 0 : Buffer.byteLength(n.text), mtimeMs: n.mtime, mtime: new Date(n.mtime), ctimeMs: n.mtime, birthtimeMs: n.mtime, mode: n.mode ?? (n.dir ? 0o40755 : 0o100644), ino: 1, dev: 1, uid: 501, nlink: 1 }; };
  const mode = (at, bits) => { const n = f.at.get(at); if (n && bits !== undefined) n.mode = (n.dir ? 0o40000 : 0o100000) | bits; };
  const fds = (host.fds ??= new Map());
  switch (name) {
    case "node:fs": {
      const m = {
        readFileSync: (p, o) => { if (p === 0) return o ? "" : Buffer.alloc(0); if (typeof p === "number") p = fds.get(p)?.at; const t = f.read(abs(p)); if (t === null) throw code(f.isDir(abs(p)) ? "EISDIR" : "ENOENT", p, "open"); return o ? t : Buffer.from(t); },
        writeFileSync: (p, t, o) => { const at = wrote(abs(p)); if (o?.flag === "wx" && f.has(at)) throw code("EEXIST", p, "open"); if (!f.isDir(posix.dirname(at))) throw code("ENOENT", p, "open"); const made = !f.has(at); f.write(at, String(t)); if (made) mode(at, o?.mode); },
        appendFileSync: (p, t) => f.write(wrote(abs(p)), (f.read(abs(p)) ?? "") + t),
        accessSync: (p) => { if (!f.has(abs(p))) throw code("ENOENT", p, "access"); },
        existsSync: (p) => f.has(abs(p)),
        statSync: (p, o) => (o?.throwIfNoEntry === false && !f.has(abs(p)) ? undefined : stat(abs(p))), lstatSync: (p, o) => m.statSync(p, o),
        readdirSync: (p, o) => { const l = f.list(abs(p)); if (!l) throw code("ENOENT", p, "scandir"); return o?.withFileTypes ? l.map((n) => ({ name: n, parentPath: abs(p), isDirectory: () => f.isDir(`${abs(p)}/${n}`), isFile: () => !f.isDir(`${abs(p)}/${n}`), isSymbolicLink: () => false })) : l; },
        mkdirSync: (p, o) => { if (f.has(abs(p)) && !o?.recursive) throw code("EEXIST", p, "mkdir"); f.mkdir(wrote(abs(p))); },
        rmSync: (p, o) => { if (!f.remove(wrote(abs(p))) && !o?.force) throw code("ENOENT", p, "rm"); }, unlinkSync: (p) => m.rmSync(p), rmdirSync: (p) => { if (f.list(abs(p))?.length) throw code("ENOTEMPTY", p, "rmdir"); m.rmSync(p); },
        renameSync: (a, b) => { if (!f.has(abs(a))) throw code("ENOENT", a, "rename"); f.move(wrote(abs(a)), abs(b)); }, linkSync: (a, b) => { if (!f.has(abs(a))) throw code("ENOENT", a, "link"); if (f.has(abs(b))) throw code("EEXIST", b, "link"); f.copy(abs(a), wrote(abs(b))); }, copyFileSync: (a, b) => f.copy(abs(a), wrote(abs(b))), cpSync: (a, b) => f.copy(abs(a), wrote(abs(b))),
        realpathSync: (p) => { if (!f.has(abs(p))) throw code("ENOENT", p, "realpath"); return f.real(abs(p)); },
openSync: (p, how = "r", bits) => {
          const at = abs(p), n = typeof how === "number" ? how : null, is = (l, bit) => (n === null ? l.test(how) : Boolean(n & bit));
          if (is(/x/, constants.O_EXCL) && f.has(at)) throw code("EEXIST", p, "open");
          if (!f.has(at) && !is(/[wa]/, constants.O_CREAT)) throw code("ENOENT", p, "open");
          if (is(/w/, constants.O_TRUNC) || !f.has(at)) { const made = !f.has(at); f.write(wrote(at), ""); if (made) mode(at, bits); }
          const fd = 10 + fds.size; fds.set(fd, { at, pos: 0 }); return fd;
        },
        // (0 is what a mod's exec gives a program to read: nothing, and no terminal.)
        fstatSync: (fd) => (fd === 0 ? { ...stat("/"), isDirectory: () => false, isCharacterDevice: () => true, size: 0 } : stat(fds.get(fd)?.at)),
        readSync: (fd, buf, off = 0, len = buf.length - off, pos = null) => { if (fd === 0) return 0; const o = fds.get(fd), from = pos ?? o.pos, n = Buffer.from(f.read(o.at) ?? "").copy(buf, off, from, from + len); if (pos === null) o.pos += n; return n; },
        writeSync: (fd, t) => { const { at } = fds.get(fd); f.write(at, (f.read(at) ?? "") + t); return Buffer.byteLength(String(t)); }, closeSync: () => {}, fsyncSync: () => {}, chmodSync: (p, bits) => mode(wrote(abs(p)), bits), utimesSync: () => {}, constants,
      };
      m.realpathSync.native = m.realpathSync;
      return led(m, "fs");
    }
    case "node:os": return led({ homedir: () => host.home, tmpdir: () => "/tmp", platform: () => "darwin", hostname: () => "demo", userInfo: () => ({ username: "sam", homedir: host.home, shell: "/bin/zsh" }) }, "os");
    case "node:child_process": {
      const spawnSync = (cmd, args = [], o = {}) => { const r = call.program(cmd, args, { cwd: o.cwd ? abs(o.cwd) : call.cwd, input: o.input ?? "", env: o.env ?? {} }); if (r.wrote) call.wrote = true; const s = (t) => (o.encoding ? t : Buffer.from(t)); if (r.none) return { status: null, signal: null, stdout: s(""), stderr: s(""), error: code("ENOENT", cmd, "spawnSync") }; return { status: r.code, signal: null, stdout: s(r.stdout), stderr: s(r.stderr), pid: 4242 }; };
      return led({ spawnSync, execFileSync: (c, a, o) => { const r = spawnSync(c, a, o); if (r.status !== 0) throw Object.assign(r.error ?? new Error(`${c} failed`), r); return r.stdout; }, spawn: cant("spawn"), execFile: cant("execFile") }, "child_process");
    }
    case "node:path": return nodePath;
    case "node:crypto": return nodeCrypto;
    case "node:url": return { ...nodeUrl, URL };
    default: return new Proxy({}, { get: (_t, k) => cant(`${name}'s ${String(k)}`) });
  }
}

// What a command's file sees for Node's globals.
export const toolGlobals = (host, call) => {
  const over = () => { if (call.left) throw new Exit(call.left.code); };
  const proc = {
    argv: ["/usr/bin/node", call.path, ...call.args], env: { HOME: host.home, PATH: "/usr/bin:/bin", HERDR_APP_HOME: host.app, USER: "sam", ...call.env }, pid: 4242, ppid: 4241, getuid: () => 501, geteuid: () => 501, getgid: () => 20, getegid: () => 20, platform: "darwin", execPath: "/usr/bin/node", version: process.version, versions: process.versions, exitCode: 0,
    cwd: () => call.cwd, exit: (c) => { call.left ??= { code: c ?? proc.exitCode ?? 0 }; throw new Exit(call.left.code); }, on: () => proc, once: () => proc, off: () => proc, removeAllListeners: () => proc, removeListener: () => proc, listenerCount: () => 0, kill: () => { throw code("ESRCH", "", "kill"); }, uptime: () => 1, hrtime: process.hrtime, emitWarning() {},
    stdout: { write: (s, f) => { over(); call.out += s; if (typeof f === "function") queueMicrotask(f); return true; }, isTTY: false, on() {} }, stderr: { write: (s, f) => { over(); call.err += s; if (typeof f === "function") queueMicrotask(f); return true; }, isTTY: false, on() {} }, stdin: { isTTY: false, on(e, f) { if (e === "end") setImmediate(f); return this; }, setEncoding() {} },
  };
  call.process = proc;
  const line = (k) => (...a) => { over(); call[k] += `${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`; };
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
    if (e?.exit === undefined && !call.left) return { none: true, note: `the stand-in couldn't answer it: ${String(e?.message ?? e).split("\n")[0]}` };
  }
  return { code: Number(call.left?.code ?? call.process?.exitCode ?? 0), stdout: call.out, stderr: call.err, wrote: Boolean(call.wrote), ...(call.lacks ? { note: `the stand-in can't do ${call.lacks} for a command, so this may not be what it really says` } : {}) };
}
// process.exit() in a command's promise ends it by throwing: that one isn't an error of anybody's.
let hushed = false;
function quiet() { if (hushed) return; hushed = true; process.on("unhandledRejection", (e) => { if (e?.exit === undefined) throw e; }); }
