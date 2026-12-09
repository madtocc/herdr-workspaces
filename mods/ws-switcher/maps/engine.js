// Archify for Specs' Maps: finding it, installing it, removing it, running it and opening what it
// renders. herdr-ws-spec's `map` commands use this; the rules (where to look, which zip entries to
// write, what a failure means) are in ../mapfacts.js.
//
// Herdr's own copy is installed the way herdr-ws-browser installs Lightpanda (browser/engine.js):
// the release's archify.zip downloaded beside the install and checked against GitHub's sha256,
// unpacked in pure Node into a staging folder, checked (bin/archify.mjs, SKILL.md), then renamed
// into ~/.herdr/maps/archify with its facts in ~/.herdr/maps/archify.json. No npm, no npx, and
// nothing is written to ~/.agents/skills or ~/.claude/skills. An install holds
// ~/.herdr/maps/.install.lock, so a second one started meanwhile leaves it to the first.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import * as M from "../mapfacts.js";

const API = `https://api.github.com/repos/${M.ARCHIFY_REPO}/releases/latest`;
const UA = "herdr-ws-spec";

export const mapsHome = (home) => path.join(home, ".herdr", "maps");
export const managedDir = (home) => path.join(mapsHome(home), "archify");
const infoFile = (home) => path.join(mapsHome(home), "archify.json");
const lockFile = (home) => path.join(mapsHome(home), ".install.lock");

export class EngineError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => new EngineError(code, message);

const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const isInstall = (dir) => M.ENGINE_FILES.every((f) => { try { return fs.statSync(path.join(dir, f)).isFile(); } catch { return false; } });
function pidAlive(pid) {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
const removeAll = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch { return false; } };
function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------------------------------------
// Which Archify

// { dir, source, ok, error?, version } or null when there's none.
export function resolveEngine({ home, env = process.env }) {
  const pick = M.pickEngine(M.engineCandidates({ env, home }), isInstall);
  if (!pick) return null;
  return { ...pick, dir: path.resolve(pick.dir), version: pick.ok ? M.releaseVersion(readText(path.join(pick.dir, "skill-release.json"))) : null };
}

// What `map engine status` says: { engine, installed, source, sourceWords, version, path, managed,
// release, installedAt, installing, note }.
export function engineStatus({ home, env = process.env }) {
  const e = resolveEngine({ home, env });
  const info = e?.source === "managed" ? readJson(infoFile(home)) : null;
  const busy = lockHolder(home);
  return {
    engine: "archify",
    installed: Boolean(e?.ok),
    source: e?.source ?? null,
    sourceWords: e ? M.SOURCE_WORDS[e.source] : null,
    version: e?.version ?? null,
    path: e?.dir ?? null,
    // Uninstall removes only this copy: true when the one in use is Herdr's own.
    managed: e?.source === "managed" && e.ok,
    managedPath: managedDir(home),
    release: info?.tag ?? null,
    installedAt: info?.installedAt ?? null,
    installing: busy ? { pid: busy } : null,
    note: e?.error ?? null,
  };
}

// The engine a render needs, or an EngineError("engine_missing").
export function requireEngine({ home, env = process.env }) {
  const e = resolveEngine({ home, env });
  if (!e || !e.ok) throw fail("engine_missing", e?.error ? `${e.error}: unset it, or point it at an Archify folder.` : M.ENGINE_MISSING);
  return e;
}

// ---------------------------------------------------------------------------------------------
// The install lock

// The pid of a live install holding the lock, or null.
function lockHolder(home) {
  const pid = Number.parseInt(readText(lockFile(home)) ?? "", 10);
  return pid && pid !== process.pid && pidAlive(pid) ? pid : null;
}
// Takes the lock: true, or the pid of the live install that holds it. A lock whose pid is gone is taken over.
function takeLock(home) {
  fs.mkdirSync(mapsHome(home), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      const fd = fs.openSync(lockFile(home), "wx", 0o600);
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = lockHolder(home);
      if (pid) return pid;
      try { fs.unlinkSync(lockFile(home)); } catch { /* another took it meanwhile: the next try says so */ }
    }
  }
  return lockHolder(home) ?? true;
}
function dropLock(home) {
  if (Number.parseInt(readText(lockFile(home)) ?? "", 10) === process.pid) { try { fs.unlinkSync(lockFile(home)); } catch {} }
}

// A download, staging or old folder an install left when it was killed (its pid gone): removed.
const LEFTOVER = /^\.archify\.(\d+)\.[0-9a-f]+\.(?:zip|staging|old)$/;
export function sweepLeftovers(home) {
  let names = [];
  try { names = fs.readdirSync(mapsHome(home)); } catch { return []; }
  const removed = [];
  for (const n of names) {
    const m = LEFTOVER.exec(n);
    if (m && Number(m[1]) !== process.pid && !pidAlive(Number(m[1])) && removeAll(path.join(mapsHome(home), n))) removed.push(n);
  }
  return removed;
}

// ---------------------------------------------------------------------------------------------
// Unzipping in pure Node: the central directory, then each entry stored or deflated

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  if (typeof zlib.crc32 === "function") return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const MAX_TOTAL = 512 * 1024 * 1024; // what any archify.zip could unpack to, with room; more is refused
// Writes the zip's files under dest, its one top folder cut. Returns the number of files written.
export function unzipTo(buf, dest) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw fail("failed", "the download isn't a zip file (no central directory)");
  const count = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw fail("failed", "the zip is a ZIP64 file, which this installer doesn't read");
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw fail("failed", "the zip's central directory is damaged");
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const attr = buf.readUInt32LE(p + 38), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    entries.push({ name, flags, method, crc, csize, usize, attr, lho });
    p += 46 + nlen + elen + clen;
  }
  const prefix = M.zipPrefix(entries.map((e) => e.name));
  let total = 0, files = 0;
  for (const e of entries) {
    if (e.name === prefix) continue;
    const rel = M.zipEntryPath(e.name, prefix);
    if (!rel) throw fail("failed", `the zip holds an entry that would land outside the install (${JSON.stringify(e.name)}): nothing was installed`);
    const mode = e.attr >>> 16;
    if ((mode & 0o170000) === 0o120000) throw fail("failed", `the zip holds a symbolic link (${e.name}): nothing was installed`);
    const out = path.join(dest, ...rel.replace(/\/$/, "").split("/"));
    if (e.name.endsWith("/")) { fs.mkdirSync(out, { recursive: true }); continue; }
    if (e.flags & 1) throw fail("failed", `the zip's ${e.name} is encrypted`);
    total += e.usize;
    if (total > MAX_TOTAL) throw fail("failed", "the zip unpacks to more than 512 MB: nothing was installed");
    if (buf.readUInt32LE(e.lho) !== 0x04034b50) throw fail("failed", `the zip's ${e.name} is damaged`);
    const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28);
    const raw = buf.subarray(start, start + e.csize);
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(e.usize, 1) });
    else throw fail("failed", `the zip's ${e.name} uses compression method ${e.method}, which this installer doesn't read`);
    if (data.length !== e.usize || crc32(data) !== e.crc) throw fail("failed", `the zip's ${e.name} doesn't match its checksum: nothing was installed`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data, { mode: mode & 0o111 ? 0o755 : 0o644 });
    files++;
  }
  return files;
}

// ---------------------------------------------------------------------------------------------
// Install and uninstall

async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": UA }, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    throw fail("unreachable", `couldn't reach GitHub Releases (${e?.cause?.code ?? e?.cause?.message ?? e?.message ?? e}): nothing was installed`);
  }
  if (res.status === 404) throw fail("not_found", `Archify has no release on GitHub (github.com/${M.ARCHIFY_REPO}/releases): nothing was installed`);
  if (!res.ok) throw fail("failed", `GitHub answered ${res.status} for ${url}${res.status === 403 || res.status === 429 ? " (its rate limit for this address; try again within the hour)" : ""}: nothing was installed`);
  try { return await res.json(); } catch { throw fail("failed", "GitHub's answer about Archify's releases isn't JSON: nothing was installed"); }
}

// Installs the latest release into ~/.herdr/maps/archify. log(line): progress, for a terminal.
// { busy: pid } when another install holds the lock (this one did nothing).
export async function installEngine({ home, log = () => {} }) {
  const got = takeLock(home);
  if (got !== true) return { busy: got };
  const base = path.join(mapsHome(home), `.archify.${process.pid}.${crypto.randomBytes(4).toString("hex")}`);
  const zipFile = `${base}.zip`, staging = `${base}.staging`, old = `${base}.old`;
  const cleanup = () => { removeAll(zipFile); removeAll(staging); dropLock(home); };
  // Stopped meanwhile (a time limit, Ctrl-C): the temp files and the lock go before the process does.
  const onSignal = (sig) => { cleanup(); process.exit(128 + (sig === "SIGINT" ? 2 : 15)); };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  try {
    sweepLeftovers(home);
    const rel = await getJson(API);
    const a = (rel.assets ?? []).find((x) => x.name === M.ARCHIFY_ASSET);
    if (!a) throw fail("not_found", `Archify's release ${rel.tag_name} has no ${M.ARCHIFY_ASSET}: nothing was installed`);
    log(`Downloading ${M.ARCHIFY_ASSET} (${rel.tag_name}, ${(a.size / 1048576).toFixed(1)} MB)…`);
    let res;
    try {
      res = await fetch(a.browser_download_url, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(300000) });
    } catch (e) {
      throw fail("unreachable", `couldn't download ${M.ARCHIFY_ASSET} (${e?.cause?.code ?? e?.cause?.message ?? e?.message ?? e}): nothing was installed`);
    }
    if (!res.ok || !res.body) throw fail("failed", `the download answered ${res.status}: nothing was installed`);
    const hash = crypto.createHash("sha256");
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of res.body) { hash.update(chunk); chunks.push(chunk); size += chunk.length; }
    } catch (e) {
      throw fail("unreachable", `the download stopped (${e?.cause?.code ?? e?.message ?? e}): nothing was installed`);
    }
    if (a.size && size !== a.size) throw fail("failed", `the download stopped short (${size} of ${a.size} bytes): nothing was installed`);
    const sha = hash.digest("hex");
    const want = typeof a.digest === "string" && a.digest.startsWith("sha256:") ? a.digest.slice(7) : null;
    if (want && want !== sha) throw fail("failed", `the download's sha256 doesn't match GitHub's (${sha.slice(0, 12)}… against ${want.slice(0, 12)}…): nothing was installed`);
    const buf = Buffer.concat(chunks);
    fs.writeFileSync(zipFile, buf, { mode: 0o600 });
    log("Unpacking…");
    fs.mkdirSync(staging, { recursive: true });
    unzipTo(buf, staging);
    const missing = M.ENGINE_FILES.filter((f) => !exists(path.join(staging, f)));
    if (missing.length) throw fail("failed", `the release's ${M.ARCHIFY_ASSET} has no ${missing.join(" or ")}: nothing was installed`);
    const version = M.releaseVersion(readText(path.join(staging, "skill-release.json")));
    // Into place: the old copy aside, the new one renamed in, the old one removed (put back on a failure).
    const dest = managedDir(home);
    const had = exists(dest);
    if (had) fs.renameSync(dest, old);
    try { fs.renameSync(staging, dest); }
    catch (e) { if (had) fs.renameSync(old, dest); throw e; }
    if (had) removeAll(old);
    const info = { tag: rel.tag_name ?? null, asset: M.ARCHIFY_ASSET, sha256: sha, verified: Boolean(want), version, installedAt: new Date().toISOString() };
    writeJsonAtomic(infoFile(home), info);
    return { engine: "archify", path: dest, release: info.tag, version, sha256: sha, verified: info.verified, replaced: had };
  } finally {
    process.removeListener("SIGTERM", onSignal);
    process.removeListener("SIGINT", onSignal);
    cleanup();
  }
}

// Removes the copy install made, and only it: HERDR_ARCHIFY_DIR's and a skill folder are the
// person's own. Refused while an install runs.
export function uninstallEngine({ home }) {
  const busy = lockHolder(home);
  if (busy) throw fail("busy", `Archify is being installed (pid ${busy}); uninstall once it's done`);
  const dest = managedDir(home);
  const had = exists(dest);
  if (had) {
    // Renamed aside first, so a half-removed folder never reads as an install.
    const aside = path.join(mapsHome(home), `.archify.${process.pid}.${crypto.randomBytes(4).toString("hex")}.old`);
    fs.renameSync(dest, aside);
    removeAll(aside);
  }
  removeAll(infoFile(home));
  return { engine: "archify", removed: had, path: dest };
}

// ---------------------------------------------------------------------------------------------
// Running Archify and opening its page

// node <archify>/bin/archify.mjs <args> --json: { code, receipt (its JSON answer or null), stderr }.
// Its update check is off (no network: Herdr updates it with engine install).
export function runArchify(engine, args, { cwd, timeout = 120000 } = {}) {
  const r = spawnSync(process.execPath, [path.join(engine.dir, "bin", "archify.mjs"), ...args, "--json"], {
    cwd, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ARCHIFY_UPDATE_CHECK_DISABLED: "1" },
  });
  let receipt = null;
  try { receipt = JSON.parse(r.stdout ?? ""); } catch { /* not JSON: stderr says why */ }
  const err = r.error ? String(r.error.message ?? r.error) : "";
  return { code: r.status ?? 1, receipt, stderr: `${r.stderr ?? ""}${err ? `\n${err}` : ""}` };
}

// Opens a file in the system's browser (open, xdg-open, start). { ok, error }.
export function openInBrowser(file) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [file]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", file]]
    : ["xdg-open", [file]];
  // Each hands the page to the browser and returns at once.
  const r = spawnSync(cmd, args, { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", timeout: 15000, windowsHide: true });
  if (r.error) return { ok: false, error: `couldn't run ${cmd} (${r.error.code ?? r.error.message})` };
  if (r.status !== 0) return { ok: false, error: `${cmd} answered ${r.status}${r.stderr?.trim() ? `: ${r.stderr.trim().split("\n").pop()}` : ""}` };
  return { ok: true };
}
