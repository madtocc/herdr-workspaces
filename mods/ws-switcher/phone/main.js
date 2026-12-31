// Runs the Mac's part for phones (worker.js) in the desktop login. launchd starts it through `serve`, from the copy in
// ~/.herdr/phone/app, and starts it again after any end but a clean one: exit 0 means it was turned off, 3 that an
// update is in place.
//
//   main.js              run
//   main.js --selftest   whether these files load and work, touching nothing but a folder of its own: "ok"

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { place, Updates, installedHash, install, START, BOARD, AWAY, HANDING, AUTOS, LISTEN, CODE, AGENTS } from "./install.js";
import { parseList, read, Book } from "./book.js";
import { edit, lineFor, settling } from "./keysfile.js";
import { codeText, oneTimeKey, newId } from "./code.js";
import { qr } from "./qr.js";
import { Frames, message } from "./line.js";
import { lookAround, network, Awake, EVERY } from "./around.js";
import { readNetworks, isNet } from "./homenet.js";
import { ask, verdict } from "./ask.js";
import { command, KEY, whole } from "./alertsend.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// The updater of a version from before copied these files by its own shorter list, so the worker can't be loaded. Then this only
// brings the rest, with the list of its own install.js. When just some of a list are missing it's a broken copy, which mustn't pass, nor
// may one whose rest can't be brought: that updater then keeps the copy it has, and says why.
const lacks = (list, dir = "") => list.every((n) => !fs.existsSync(path.join(here, "..", dir, n)));
// The Agents mod's come only where the package has that mod, or they'd be waited for without end.
const mods = () => { try { return path.dirname(read(path.join(here, "../../../source"))?.toString().trim() || "/none/none"); } catch { return "/none"; } };
const part = [START, BOARD, AWAY, HANDING, AUTOS, LISTEN, CODE].some((list) => lacks(list)) || (lacks(AGENTS, "agents") && fs.existsSync(path.join(mods(), "ws-agents")));
const { Worker } = part ? {} : await import("./worker.js"), { socketOf } = part ? {} : await import("./engine.js");
// Node's threads are there with the first look at the disk, and disk.js has read how many: what's started from here doesn't get that number (serve).
await fs.promises.stat(here);
delete process.env.UV_THREADPOOL_SIZE;

// The alerts' key: sealed into a vault of this test's own, taken out again and signed with, as the worker has it done. The
// vault's own key is a file there, so macOS's Keychain isn't asked.
async function signs(is) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-ws-phone-"));
  const env = { HOME: dir, TMPDIR: dir, PATH: "/usr/bin:/bin", HERDR_VAULT_DIR: path.join(dir, "vault"), HERDR_VAULT_KEY: "file" };
  try {
    Object.assign(process.env, { HERDR_VAULT_DIR: env.HERDR_VAULT_DIR, HERDR_VAULT_KEY: "file" });
    const { masterKey, seal, writeEnc, writeMeta } = await import("../vault/store.js");
    const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const id = `global/${KEY}`;
    writeEnc({ v: 1, entries: { [id]: seal(masterKey(), id, JSON.stringify({ type: "service_account", client_email: "selftest@example.com", project_id: "selftest", private_key: pair.privateKey })) } });
    writeMeta([{ name: KEY, scope: "global", tier: "standard", mode: "http+cli" }]);
    const r = spawnSync(process.execPath, command([]), { env, cwd: dir, encoding: "utf8", timeout: 15000 });
    let jwt = [];
    try { jwt = JSON.parse(r.stdout).jwts[0].split("."); } catch {}
    is(jwt.length === 3 && crypto.verify("RSA-SHA256", Buffer.from(`${jwt[0]}.${jwt[1]}`), pair.publicKey, Buffer.from(jwt[2], "base64url")), "the alerts' key");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Brings the rest into a folder of this test's own, from where an updater takes the package. In a first install that isn't known yet.
async function restComes() {
  const mod = read(path.join(here, "../../../source"))?.toString().trim();
  if (!mod) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-ws-phone-rest-"));
  try { await install(mod, dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The same for what reads the agents' numbers. Without the Agents mod there are none.
function numbersRun(is) {
  if (!AGENTS.every((n) => fs.existsSync(path.join(here, "../agents", n)))) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-ws-phone-"));
  try {
    const r = spawnSync(process.execPath, [path.join(here, "numread.js"), path.join(dir, "numbers.json")], { cwd: dir, env: { HOME: dir, PATH: "/usr/bin:/bin" }, input: '[{"key":"a","agent":"claude","conv":"b","file":null,"status":null}]', encoding: "utf8", timeout: 15000 });
    is(r.status === 0 && r.stdout === '{"key":"a"}\n', "what reads the agents' numbers");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function selftest() {
  const is = (x, what) => { if (!x) throw new Error(`selftest: ${what}`); };
  const id = newId("p"), { key, seed } = oneTimeKey();
  const line = lineFor({ id, key, kind: "live", dir: "/tmp/x" });
  is(edit("a\n", new Map([[id, line]]), true) === `a\n${line}\n` && edit(`a\n${line}\n`, new Map([[id, null]])) === "a\n", "authorized_keys");
  is(qr(codeText({ end: 1e12, port: 22, address: "100.64.0.1", seed, hostKey: key, user: "sam" })).length >= 41, "the code");
  is(new Frames().feed(message({ call: "hello" })).length === 1, "frames");
  is(parseList('{"v":1,"phones":[]}').length === 0 && verdict('{"can":true,"ok":true}').ok && !verdict("").ok, "the list");
  is(isNet("192.168.1.0/24") && !isNet("0.0.0.0/0") && readNetworks("<dictionary> {\n}\n").rows.length === 0, "the home network");
  is(part || typeof Worker === "function", "the worker");
  // The reader is a process of its own, so only starting it says whether its files are there. It ends after a millisecond.
  execFileSync(process.execPath, [fileURLToPath(new URL("./filereader.js", import.meta.url)), "1"], { timeout: 15000, stdio: ["ignore", "ignore", "pipe"] });
  const spec = fileURLToPath(new URL("../bin/herdr-ws-spec", import.meta.url));
  is(/herdr-ws-spec/.test(execFileSync(process.execPath, [spec, "help"], { encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] })), "herdr-ws-spec");
  // Asked for something it doesn't know, it does nothing and says so.
  const cli = fileURLToPath(new URL("../connectors/cli.js", import.meta.url));
  is(/^\{"ok":false,/.test(spawnSync(process.execPath, [cli, "selftest"], { encoding: "utf8", timeout: 15000 }).stdout), "the connected accounts");
  // What makes a spec's episode, and its voice maker: both load, and neither is asked to do anything.
  const listen = fileURLToPath(new URL("../bin/herdr-ws-listen", import.meta.url));
  if (!part) {
    is(/^\{"ok":false,/.test(spawnSync(process.execPath, [listen, "selftest"], { encoding: "utf8", timeout: 15000 }).stdout), "herdr-ws-listen");
    is(spawnSync(process.execPath, [fileURLToPath(new URL("../listen/voices/brave", import.meta.url)), "--about"], { encoding: "utf8", timeout: 15000 }).status === 0, "the voice maker");
  }
  if (part) await restComes();
  if (whole) await signs(is); // else the rest of this copy is still to come (alertsend.js)
  // What reads the conversations is a program of its own, so nothing above has loaded it. Not there without the History mod.
  const reader = fileURLToPath(new URL("../history/scan.js", import.meta.url));
  numbersRun(is);
  if (!fs.existsSync(reader)) return;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-ws-phone-"));
  try {
    const out = execFileSync(process.execPath, [reader, "--phone", path.join(home, "history")], { cwd: home, env: { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] });
    is(JSON.parse(out.trim().split("\n").at(-1)).done?.notes.length === 0, "what reads the conversations");
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

const two = (n) => String(n).padStart(2, "0");
const log = (...a) => { const d = new Date(); console.log(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, ...a); };

// launchd holds the log open, so it's cut in place: its last 200 KB once it's over 1 MB.
function trimLog(file) {
  try { if (fs.statSync(file).size > 1e6) { const b = fs.readFileSync(file).subarray(-200000); fs.writeFileSync(file, b.subarray(b.indexOf(10) + 1)); } } catch {}
}

// This Mac's own key, which the code carries so the phone knows it's this Mac. macOS makes it when someone first comes in
// over Remote Login, so on a new Mac this asks its own Remote Login for it once.
async function hostKey(port) {
  try { return fs.readFileSync("/etc/ssh/ssh_host_ed25519_key.pub", "utf8"); } catch {}
  const out = await new Promise((done) => execFile("/usr/bin/ssh-keyscan", ["-T", "5", "-t", "ed25519", "-p", String(port), "127.0.0.1"], { timeout: 8000 }, (_e, o) => done(String(o ?? ""))));
  return out.split("\n").find((l) => l && !l.startsWith("#"))?.split(" ").slice(1).join(" ") ?? "";
}

// The package's own notification, from this copy. launchd's PATH is bare: terminal-notifier and herdr-app are looked for
// where they're usually put, so a press on it opens the page.
function notifier(home, env = {}) {
  const PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", `${home}/.local/bin`].filter(Boolean).join(":");
  return (title, body, group) => execFile(path.join(here, "..", "bin", "herdr-ws-notify"), ["--group", group, "--do", "ws-switcher.settings/phone", "{}", title, body], { timeout: 15000, env: { ...process.env, PATH, HOME: home, ...env } }, () => {});
}

// One worker at a time, two would take each other's codes away. macOS holds this lock as long as the program lives, also
// for one that was started in the same moment. Node has no name for these flags: O_EXLOCK, and O_NONBLOCK to not wait.
let only = null;
function alone(file) {
  try { only = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_NONBLOCK | 0x20, 0o600); return true; }
  catch (e) { if (e.code === "EAGAIN") return false; throw e; }
}

// The rest of an update, right at the start. While the package can't be read (it's being replaced) it's tried again.
async function bringRest({ dir, standin }) {
  log("the rest of this update is brought now");
  for (let said = null; new Book(dir).on(); await new Promise((r) => setTimeout(r, standin?.updates ?? 10000))) {
    try { const { hash } = await install(read(`${dir}/source`)?.toString().trim() ?? "", dir); log(`an update is in place (${hash})`); return 3; }
    catch (e) { const why = String(e?.message ?? e); if (why !== said) log("the rest of the update can't be brought:", said = why); }
  }
  log("it's off");
  return 0;
}

// The end, once all is said and written. exit() waits for node's threads, so with a file that never answers it never came, nor an update or a restart: then
// this ends itself hard. launchd starts it again after that, also when it was turned off, and that one sees it's off and ends well.
async function leave(code) {
  const reads = () => process.getActiveResourcesInfo().some((r) => r.startsWith("FSReq"));
  for (let i = 0; i < 20 && reads(); i++) await new Promise((r) => setTimeout(r, 50)); // most are through in a moment
  // SIGKILL asks nobody, so those that wait for the end are told before it: the last look at authorized_keys (keysfile.js), the programs that read files.
  if (reads()) try { process.emit("exit", code); } finally { process.kill(process.pid, "SIGKILL"); }
  process.exit(code);
}

async function main() {
  process.umask(0o077);
  const p = place(), s = p.standin ?? null; // s: only in a home that isn't the account's own
  trimLog(`${p.dir}/worker.log`);
  for (let i = 0; !alone(`${p.dir}/one`); i++) { // the one before this may still be ending
    if (i >= 20) { log("another one is running"); process.exit(3); }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (part) return leave(await bringRest(p));
  // The stand-in is read again at each look, so a test can switch Tailscale off in it.
  const now = () => place().standin ?? {};
  const w = new Worker({
    own: p.own, google: s?.google ?? null, // where alerts go: Google, or a test's stand-in for it
    dir: p.dir, keysFile: p.keysFile, settingsFile: p.settingsFile, user: p.user, build: installedHash(p.dir), log,
    home: p.home, appHome: `${p.home}/.config/herdr-app`, socket: () => socketOf({ ...p, standin: p.own ? null : now() }),
    ...(s ? {
      port: s.port ?? 22, ...(s.every ? { every: s.every } : {}), ...(s.from ? { from: s.from } : {}), ...(s.ranges ? { ranges: s.ranges } : {}),
      // network: { text (as scutil prints it), name }, or null for no answer. Without it there's no home network.
      ...("network" in s ? { network: { key: () => JSON.stringify(now().network ?? null), look: async () => now().network ?? null } } : {}), hostKey: async () => now().hostKey ?? "", tellText: true,
      ask: async ({ signal }) => { const a = now().ask ?? { ok: false, why: "refused" }; for (let t = 0; t < (a.after ?? 0) && !signal.aborted; t += 50) await new Promise((r) => setTimeout(r, 50)); return signal.aborted ? { ok: false, why: "refused" } : a; },
      around: async () => ({ tailscale: null, remoteLogin: null, plugged: null, ...now().around }),
      notify: (title, body) => fs.appendFileSync(`${p.dir}/notified`, `${JSON.stringify({ at: Date.now(), title, body })}\n`),
      awake: { set: (on) => { if (on !== w.wasAwake) { w.wasAwake = on; fs.writeFileSync(`${p.dir}/awake`, String(on)); } } },
      listen: { keeps: (pid) => fs.appendFileSync(`${p.dir}/keeps`, `${pid}\n`) },
    } : { ask, hostKey: () => hostKey(22), around: (all) => lookAround(p.user, all), network, notify: notifier(p.home), awake: new Awake() }),
  });
  const updates = new Updates({ dir: p.dir, node: process.execPath, log });
  // Every fitted size is given back first, for which the engine gets 2 seconds. Then the last words go out.
  const end = (code) => {
    const late = new Promise((r) => setTimeout(r, 2000));
    Promise.race([w.stop(code === 0 ? "off" : null), late]).catch(() => {}).then(() => setTimeout(() => leave(code), Math.max(150, settling())));
  };
  const ended = () => { if (w.quit !== null) { const c = w.quit; w.quit = null; end(c); } };
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => end(w.book.on() ? 3 : 0));
  process.on("unhandledRejection", (e) => log("unhandled:", String(e?.stack ?? e)));
  if (!w.book.on()) { log("it's off"); w.stop("off"); return leave(0); }
  await w.start();
  log(`running (pid ${process.pid}, ${w.d.build ?? "no copy"})`);
  if (!whole) log("alerts can't go yet: the rest of this update comes in a few minutes");
  const busy = (fn) => { let on = false; return async () => { if (w.stopped) return ended(); if (on) return; on = true; try { await fn(); } catch (e) { log("a look failed:", String(e?.message ?? e)); } on = false; ended(); }; };
  setInterval(busy(() => { w.look(); if (updates.due(w.idle())) end(3); }), 1000);
  setInterval(busy(() => w.see()), s?.every ?? EVERY);
  setInterval(busy(async () => { await updates.look(); w.trouble.update = updates.why; }), s?.updates ?? 60000);
  ended();
}

if (process.argv[2] === "--selftest") {
  try { await selftest(); console.log("ok"); } catch (e) { console.error(String(e?.stack ?? e)); process.exit(1); }
} else main().catch((e) => { log("couldn't start:", String(e?.stack ?? e)); leave(1); });
