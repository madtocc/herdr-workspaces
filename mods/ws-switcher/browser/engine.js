// The browser engines herdr-ws-browser can drive. Each is an adapter with the same shape, so a
// rendered engine (WebKit, Firefox) can come later without changing the CLI or the daemon:
//   { name, capabilities, resolveBinary(), install(), status(), uninstall(), spawnServe() }
// v1 has one: Lightpanda (headless, no rendering, CDP), from github.com/lightpanda-io/browser.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { binDir, ensureDir, readJson, writeJson, removeQuiet, pidAlive } from "./base.js";
import { fail, lightpandaAsset, ENGINE_MISSING } from "./browserfacts.js";

const REPO = "lightpanda-io/browser";
const API = `https://api.github.com/repos/${REPO}/releases`;

function onPath(name) {
  for (const dir of String(process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, name);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return p;
    } catch { /* not here */ }
  }
  return null;
}

function versionOf(bin) {
  try {
    return execFileSync(bin, ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000 }).trim().split("\n")[0] || null;
  } catch {
    return null;
  }
}

const managedBin = () => path.join(binDir(), "lightpanda");

// A download's temp file: .lightpanda.<pid>.<hex>.download beside the binary.
const DOWNLOAD = /^\.lightpanda\.(\d+)\.[0-9a-f]+\.download$/;

// Removes the downloads an install left when it was killed (its finally never ran): those whose
// pid is gone. One whose pid still runs may be another install's, and stays.
export function sweepDownloads(dir = binDir()) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const removed = [];
  for (const n of names) {
    const m = DOWNLOAD.exec(n);
    if (m && Number(m[1]) !== process.pid && !pidAlive(Number(m[1])) && removeQuiet(path.join(dir, n))) removed.push(n);
  }
  return removed;
}
const managedInfo = () => path.join(binDir(), "lightpanda.json");

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "herdr-ws-browser" } });
  if (res.status === 404) return null;
  if (!res.ok) throw fail("failed", `GitHub answered ${res.status} for ${url}${res.status === 403 ? " (its rate limit for this address; try again within the hour)" : ""}`);
  return res.json();
}

export const lightpanda = {
  name: "lightpanda",
  capabilities: { headless: true, visual: false, headed: false, cdp: true, screenshots: false },

  // HERDR_BROWSER_BIN, then the one engine install put in ~/.herdr/browser/bin, then PATH.
  resolveBinary() {
    const env = process.env.HERDR_BROWSER_BIN;
    if (env) {
      const p = path.resolve(env);
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return { path: p, source: "env" };
      } catch {
        throw fail("engine_missing", `HERDR_BROWSER_BIN is ${p}, which isn't an executable file`);
      }
    }
    const m = managedBin();
    try {
      fs.accessSync(m, fs.constants.X_OK);
      return { path: m, source: "managed" };
    } catch { /* not installed by us */ }
    const p = onPath("lightpanda");
    return p ? { path: p, source: "path" } : null;
  },

  requireBinary() {
    const b = this.resolveBinary();
    if (!b) {
      if (process.platform === "win32") throw fail("refused", lightpandaAsset("win32").why);
      throw fail("engine_missing", ENGINE_MISSING);
    }
    return b;
  },

  status() {
    const { asset, why } = lightpandaAsset(process.platform, process.arch);
    const b = (() => {
      try {
        return this.resolveBinary();
      } catch (err) {
        return { path: process.env.HERDR_BROWSER_BIN, source: "env", error: err.message };
      }
    })();
    const info = b && b.source === "managed" ? readJson(managedInfo()) : null;
    return {
      engine: this.name,
      installed: !!(b && !b.error),
      path: b ? b.path : null,
      source: b ? b.source : null,
      version: b && !b.error ? versionOf(b.path) : null,
      release: info ? info.tag : null,
      platform: `${process.platform}/${process.arch}`,
      supported: !!asset,
      note: why || (b && b.error) || null,
      capabilities: this.capabilities,
    };
  },

  // Downloads the release's build for this machine into ~/.herdr/browser/bin: a temp file beside
  // it, checked against GitHub's sha256 for the asset and run once (lightpanda version), then
  // renamed into place. tag: a release tag, "latest" (the newest stable one) or "nightly".
  async install({ tag = "latest", log = () => {} } = {}) {
    sweepDownloads();
    const { asset, why } = lightpandaAsset(process.platform, process.arch);
    if (!asset) throw fail("refused", why);
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(tag)) throw fail("usage", `"${tag}" isn't a release tag`);
    const rel = await getJson(tag === "latest" ? `${API}/latest` : `${API}/tags/${encodeURIComponent(tag)}`);
    if (!rel) throw fail("not_found", `Lightpanda has no release ${tag} (github.com/${REPO}/releases)`);
    const a = (rel.assets || []).find((x) => x.name === asset);
    if (!a) throw fail("not_found", `Lightpanda's release ${rel.tag_name} has no ${asset}`);
    const dir = ensureDir(binDir());
    const tmp = path.join(dir, `.lightpanda.${process.pid}.${crypto.randomBytes(4).toString("hex")}.download`);
    // Stopped meanwhile (Settings' time limit, Ctrl-C): the partial file goes before the process does.
    const onSignal = (sig) => {
      removeQuiet(tmp);
      process.exit(128 + (sig === "SIGINT" ? 2 : 15));
    };
    process.once("SIGTERM", onSignal);
    process.once("SIGINT", onSignal);
    log(`Downloading ${asset} (${rel.tag_name}, ${Math.round(a.size / 1048576)} MB)…`);
    try {
      const res = await fetch(a.browser_download_url, { headers: { "user-agent": "herdr-ws-browser" }, redirect: "follow" });
      if (!res.ok || !res.body) throw fail("failed", `the download answered ${res.status}`);
      const hash = crypto.createHash("sha256");
      const fd = fs.openSync(tmp, "wx", 0o700);
      let got = 0;
      let shown = 0;
      try {
        for await (const chunk of res.body) {
          hash.update(chunk);
          fs.writeSync(fd, chunk);
          got += chunk.length;
          const pct = a.size ? Math.floor((got / a.size) * 10) : 0;
          if (pct > shown) {
            shown = pct;
            log(`  ${pct * 10}%`);
          }
        }
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (a.size && got !== a.size) throw fail("failed", `the download stopped short (${got} of ${a.size} bytes)`);
      const sha = hash.digest("hex");
      const want = typeof a.digest === "string" && a.digest.startsWith("sha256:") ? a.digest.slice(7) : null;
      if (want && want !== sha) throw fail("failed", `the download's sha256 doesn't match GitHub's (${sha.slice(0, 12)}… against ${want.slice(0, 12)}…): nothing was installed`);
      fs.chmodSync(tmp, 0o755);
      if (process.platform === "darwin") {
        try { execFileSync("/usr/bin/xattr", ["-d", "com.apple.quarantine", tmp], { stdio: "ignore" }); } catch { /* none set */ }
      }
      const version = versionOf(tmp);
      if (!version) throw fail("failed", "the downloaded Lightpanda doesn't run on this machine (lightpanda version failed): nothing was installed");
      fs.renameSync(tmp, managedBin());
      writeJson(managedInfo(), { tag: rel.tag_name, asset, sha256: sha, verified: !!want, version, installedAt: new Date().toISOString() });
      return { engine: this.name, path: managedBin(), release: rel.tag_name, version, sha256: sha, verified: !!want };
    } finally {
      process.removeListener("SIGTERM", onSignal);
      process.removeListener("SIGINT", onSignal);
      removeQuiet(tmp);
    }
  },

  // Removes the copy engine install made; a lightpanda on PATH or in HERDR_BROWSER_BIN is the
  // person's own and stays.
  uninstall() {
    const had = removeQuiet(managedBin());
    removeQuiet(managedInfo());
    return { engine: this.name, removed: had, path: managedBin() };
  },

  // Starts `lightpanda serve` on a Unix socket (0600, made by Lightpanda), its log to logFile.
  // pipe: its stdout and stderr on pipes for the caller to read (the daemon redacts them into the
  // session's log); else appended to logFile.
  spawnServe({ socket, logFile, pipe = false, userAgentSuffix = "herdr-ws-browser" }) {
    const bin = this.requireBinary();
    const args = ["serve", "--unix-socket", socket, "--log-level", "warn", "--log-format", "logfmt", "--load-resources", "stylesheet", "--cdp-max-connections", "4", "--user-agent-suffix", userAgentSuffix];
    if (pipe) return spawn(bin.path, args, { stdio: ["ignore", "pipe", "pipe"], detached: false, env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" } });
    const fd = fs.openSync(logFile, "a", 0o600);
    try {
      return spawn(bin.path, args, { stdio: ["ignore", fd, fd], detached: false, env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" } });
    } finally {
      fs.closeSync(fd);
    }
  },
};

export const ENGINES = { lightpanda };

// The engine an --engine names; --headed and --visual aren't there yet.
export function getEngine(name = "lightpanda", { headed = false, visual = false } = {}) {
  if (headed || visual) throw fail("refused", "v1 is headless only (Lightpanda, no rendering): --headed and --visual come with a rendered engine (WebKit or Firefox), planned next");
  const e = ENGINES[name];
  if (!e) throw fail("refused", `there's no engine ${name}: v1 has lightpanda (headless); a rendered engine (WebKit or Firefox) is planned next`);
  return e;
}
