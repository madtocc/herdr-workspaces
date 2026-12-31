// Where the Mac's part for phones lives, and how it gets there. What runs for a phone is a copy of the package's files in
// ~/.herdr/phone, never the package itself: a half-saved file or a repo on another branch never answers a phone. A new
// copy is tried (--selftest) before it's used, and the one before it stays when that fails.
//
//   ~/.herdr/phone/line, serve     the two fixed scripts: what sshd and launchd start
//   ~/.herdr/phone/app/<hash>/     a copy; app/current is a link to the one in use
//   ~/.herdr/phone/source          where the package's ws-switcher folder is
//   ~/Library/LaunchAgents/dev.herdr.ws-phone.plist   starts it at login

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { write, read } from "./book.js";

export const LABEL = "dev.herdr.ws-phone";
// What a phone starts, and its pictures. An updater from before knows of none of these: main.js then brings them by itself.
export const START = ["presetfacts.js", "startsigned.js", "asksfacts.js", "skipfacts.js", "agentargv.js", "phonestartfacts.js", "bin/herdr-ws-once", "picfacts.js"];
// The board's and Notes' own rules, which came later: an updater that knows of a start's files may not know of these. The same is done then.
export const BOARD = ["boardplan.js", "cardfields.js", "buildfacts.js", "idfacts.js", "nobuildfacts.js", "parentfacts.js", "pickfacts.js", "startfacts.js", "slicefacts.js", "handfacts.js", "prfacts.js", "notesfacts.js", "shapefacts.js", "startcard.js", "treescripts.js", "cardhold.js"];
// The rules of what's put away in Needs you, which came after those.
export const AWAY = ["putawayfacts.js"];
// The words the Mac puts around what was typed when it starts an agent, taken off again. Came later still.
export const HANDING = ["startwords.js"];
// What the agents' own records say, from the Agents mod: agents/<name>. Came later still.
export const AGENTS = ["statfacts.js"];
// Automations, always-on agents and the assistant on a phone: all of them came with one version, so it's one list. Later still.
export const AUTOS = ["actsigned.js", "phoneasks.js", "autoread.js", "when.js", "pinfacts.js", "runfacts.js", "pausefacts.js",
  "assistfacts.js", "assistfiles.js", "alwaysacts.js", "alwaysphone.js", "usesfacts.js",
  "accounts/cli.js"]; // the plans' numbers
// A spec's episode: what makes one (herdr-ws-listen) and what speaks it. Came later still.
export const LISTEN = ["bin/herdr-ws-listen", "listen/", "listen/brave/", "listen/voices/brave", "playfacts.js"];
// Pull requests, git's own steps, worktrees and run buttons, by the rules the windows go by. Came later still.
export const CODE = ["handbook.js", "prhandfacts.js", "treemake.js", "sync.js", "prprompt.js", "prlearntfacts.js", "prmergedfacts.js", "mergefacts.js", "syncfacts.js", "prcreatefacts.js", "prreadfacts.js", "mergeloop.js", "treesfacts.js", "treeupdate.js",
  "buttonfacts.js", "drawerfacts.js", "runbutton.sh",
  "steerfacts.js"]; // a file that's changed from a phone
// What the worker needs beside this folder's own files. A name with / at its end is a folder: every .js in it.
const BESIDE = [
  "package.json", "settingsfacts.js", "bin/herdr-ws-notify",
  "arrange.js", "hiddenwsfacts.js", "windowfacts.js", "notif.js", "inboxfacts.js", "filesfacts.js", // what a phone reads
  "bin/herdr-ws-spec", "signfacts.js", "specfacts.js", "runonfacts.js", "autofacts.js", "knobs.js", "tellfacts.js", "withdrawfacts.js", "slicetable.js", "mapfacts.js", "maps/engine.js",
  "projfacts.js", "viewfacts.js", "checkfacts.js", "prdrafter.js", // a workspace's settings
  "changefacts.js", "rulesfacts.js", "guide.md", // what a phone changes in them with its signature
  "connfacts.js", "alwaysfacts.js", "accounts/facts.js", "vault/caller.js", "connectors/", // Check again of a connected account
  ...START, ...BOARD, ...AWAY, ...HANDING, ...AUTOS, ...LISTEN, ...CODE,
  "vaultfacts.js", "vault/cli.js", "vault/base.js", "vault/run.js", "vault/use.js", "vault/store.js", "vault/broker.js", // the alerts' key out of Secrets
];
// These too, when they're there: a copy that needs one it didn't get fails its --selftest.
const MAYBE = ["filesfacts.js"];
// What reads the agents' conversations, from the package's other mod beside this one: history/<name> in the copy.
const HISTORY = ["scan.js", "forget.js", "histfacts.js", "treefacts.js", "totalfacts.js", "numfacts.js", "menufacts.js"];
// The + menu's rules for what a phone may start, from the New menu mod: menu/<name>.
const MENU = ["hidefacts.js", "modelfacts.js", "knobs.js"];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600000;

// A file or folder by what it is and not by its name: macOS takes a path in small letters, and one
// through /System/Volumes/Data, for the same folder. null: it isn't there.
const what = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.dev} ${s.ino}`; } catch { return null; } };
// Whether f is one of these, or in one of them. What isn't there yet counts as what it would be made in.
function within(f, these) {
  let at = path.resolve(f);
  try { at = fs.realpathSync(at); } catch {}
  for (;;) {
    const w = what(at), up = path.dirname(at);
    if (w && these.has(w)) return true;
    if (up === at) return false;
    at = up;
  }
}

// Whose home this is, and the paths in it. In a home that isn't the account's own (a sandbox, a test) nothing real is
// reached: no launchd, and what would be asked of macOS comes from ~/.herdr/phone/standin.json. In the account's own
// home that file is never read, or it would be a way around Touch ID.
export function place(env = process.env, me = os.userInfo()) {
  const mine = me.homedir, own = !env.HOME || path.resolve(env.HOME) === path.resolve(mine) || (what(env.HOME) !== null && what(env.HOME) === what(mine));
  const home = own ? mine : env.HOME;
  const p = { home, own, user: me.username, uid: me.uid, dir: `${home}/.herdr/phone`, keysFile: `${home}/.ssh/authorized_keys`, settingsFile: `${home}/.herdr/settings.jsonc`, agents: `${home}/Library/LaunchAgents` };
  if (own) return p;
  // Another HOME whose folders lead into the real one isn't another home.
  const theirs = new Set([".ssh", ".ssh/authorized_keys", ".herdr", "Library"].map((n) => what(`${mine}/${n}`)).filter(Boolean));
  for (const f of [`${home}/.ssh`, p.keysFile, `${home}/.herdr`, p.dir, `${home}/Library`, p.agents]) {
    if (within(f, theirs)) throw new Error(`${f} leads into your own home, and HOME says another one`);
  }
  let standin = {};
  try { standin = JSON.parse(fs.readFileSync(`${p.dir}/standin.json`, "utf8")) ?? {}; } catch {}
  return { ...p, standin };
}

// --- the copy ---

// The package runs as this account once it's copied, so nobody else may be able to change it: each file and folder of it,
// and every folder above, is this account's (or the system's) and only its owner may write there. In a folder like /tmp,
// where everyone may write but only change their own, that's enough.
function onlyOurs(f, me = process.getuid()) {
  const s = fs.statSync(f);
  if ((s.uid !== me && s.uid !== 0) || (s.mode & 0o022 && !(s.isDirectory() && s.mode & 0o1000))) throw Object.assign(new Error(`others on this Mac can change ${f}`), { code: "OTHERS" });
}
function trusted(mod, names) {
  const seen = new Set(); // each folder once
  // Where each one really is, and every folder above that: a link may lead into a folder that others can write in.
  for (const n of names) {
    for (let at = fs.realpathSync(`${mod}/${n}`); !seen.has(at); at = path.dirname(at)) { onlyOurs(at); seen.add(at); }
  }
}

// Which files a copy is made of: `all`, the names in the mod's folder, and `others`, what comes from the package's other mods that are there.
function parts(mod) {
  const own = fs.readdirSync(`${mod}/phone`).filter((n) => n.endsWith(".js") || n === "line" || n === "serve").sort().map((n) => `phone/${n}`);
  const beside = [...BESIDE, ...MAYBE.filter((n) => fs.existsSync(`${mod}/${n}`))];
  const all = [...new Set([...beside.flatMap((n) => (n.endsWith("/") ? fs.readdirSync(`${mod}/${n}`).filter((f) => f.endsWith(".js")).sort().map((f) => n + f) : n)), ...own])];
  // Without the History, the New menu or the Agents mod a copy is made too: a phone then gets no history, can't start anything, or no numbers.
  const others = [["ws-history", "history", HISTORY], ["ws-new-menu", "menu", MENU], ["ws-agents", "agents", AGENTS]].map(([name, dir, names]) => ({ from: path.join(path.dirname(path.resolve(mod)), name), dir, names }));
  return { all, others: others.filter((o) => fs.existsSync(o.from)) };
}
// The files a copy is made of: [name in the copy, its text].
function files(mod) {
  const { all, others } = parts(mod);
  trusted(mod, [...new Set([...all, ...all.map((n) => path.dirname(n))])]);
  const list = all.map((n) => [n, fs.readFileSync(`${mod}/${n}`)]);
  for (const { from, dir, names } of others) {
    trusted(from, [...names, "."]);
    list.push(...names.map((n) => [`${dir}/${n}`, fs.readFileSync(`${from}/${n}`)]));
  }
  return list;
}
const hashOf = (list) => { const h = crypto.createHash("sha256"); for (const [n, b] of list) h.update(`${n} ${b.length}\n`).update(b); return h.digest("hex").slice(0, 16); };
// The package's files as one word, or null while they can't be read (gone, or being replaced).
export function packageHash(mod) { try { return hashOf(files(mod)); } catch { return null; } }
// How the files of a copy are without reading them: another word once one is written, replaced, added, gone or given other
// rights. null while that can't be told.
function packageStat(mod) {
  try {
    const { all, others } = parts(mod);
    const list = [...all.map((n) => `${mod}/${n}`), ...others.flatMap((o) => o.names.map((n) => `${o.from}/${n}`))];
    return list.map((f) => { const s = fs.statSync(f, { bigint: true }); return `${f} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.size}`; }).join("\n");
  } catch { return null; }
}
// Why the package can't be used although it's there: null when it can.
export function packageBad(mod) { try { files(mod); return null; } catch (e) { return e.code === "OTHERS" ? e.message : null; } }
// Where updates come from from now on. A package moved, or --on was once run from another copy.
export function setSource(mod, dir) { if (packageHash(mod) && read(`${dir}/source`)?.toString() !== `${mod}\n`) write(`${dir}/source`, `${mod}\n`); }
export function installedHash(dir) { try { const h = path.basename(fs.readlinkSync(`${dir}/app/current`)); return /^[0-9a-f]{16}$/.test(h) ? h : null; } catch { return null; } }

const program = (node, args, timeout = 20000, env = process.env) => new Promise((done) => execFile(node, args, { timeout, env }, (e, out, err) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: String(out), err: String(err) })));

// Copies the package, tries the copy, and makes it the one in use. Answers { hash, changed }, or throws and leaves the
// one before it in place.
export async function install(mod, dir, node = process.execPath) {
  fs.mkdirSync(`${dir}/app`, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const list = files(mod), hash = hashOf(list), to = `${dir}/app/${hash}`, was = installedHash(dir);
  const whole = () => { try { return hashOf(list.map(([n]) => [n, fs.readFileSync(`${to}/${n}`)])) === hash; } catch { return false; } };
  if (!whole()) {
    const tmp = `${dir}/app/new-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
    try {
      for (const [n, b] of list) {
        fs.mkdirSync(path.dirname(`${tmp}/${n}`), { recursive: true, mode: 0o700 });
        // Programs: what is linked for typing, and the voice makers, which are started by their path.
        fs.writeFileSync(`${tmp}/${n}`, b, { mode: n.startsWith("bin/") || n.startsWith("listen/voices/") ? 0o700 : 0o600 });
      }
      fs.rmSync(to, { recursive: true, force: true });
      fs.renameSync(tmp, to);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  const t = await program(node, [`${to}/phone/main.js`, "--selftest"]);
  if (t.code !== 0 || t.out.trim() !== "ok") {
    if (hash !== was) fs.rmSync(to, { recursive: true, force: true });
    throw new Error(`the new files don't run: ${(t.err || t.out).trim().split("\n").find((l) => /Error|error/.test(l)) ?? "no answer"}`.slice(0, 300));
  }
  for (const n of ["line", "serve"]) {
    const text = fs.readFileSync(`${to}/phone/${n}`);
    if (!read(`${dir}/${n}`)?.equals(text)) write(`${dir}/${n}`, text, 0o700);
  }
  const link = `${dir}/app/link-${process.pid}`;
  fs.rmSync(link, { force: true });
  fs.symlinkSync(hash, link);
  fs.renameSync(link, `${dir}/app/current`);
  setSource(mod, dir);
  // The one before it stays: a worker that's still running may read from it.
  for (const n of fs.readdirSync(`${dir}/app`)) if (/^[0-9a-f]{16}$/.test(n) && n !== hash && n !== was) fs.rmSync(`${dir}/app/${n}`, { recursive: true, force: true });
  return { hash, changed: hash !== was };
}

// Looks at the package each minute. Different in the same way twice: a save is over, so it's copied and tried.
// The Node it runs on is looked at as well: once an update of Node took that one away, no program can be started with it any
// more, the reader of files neither. When `serve` finds another one, the worker changes over to that.
export class Updates {
  constructor({ dir, node, now = Date.now, log = () => {} }) { Object.assign(this, { dir, node, now, log, seen: null, bad: null, alone: false, ready: false, since: 0, why: null, was: null }); }
  // The package's hash. Its files are read again only once one isn't as it was, and anyway after an hour. One that gave no
  // hash is read at each look.
  hash(mod) {
    const stat = packageStat(mod), was = this.was;
    if (was && stat === was.stat && Math.abs(this.now() - was.at) < HOUR) return was.hash;
    const hash = packageHash(mod);
    this.was = hash && stat ? { stat, hash, at: this.now() } : null; // the stat from before it was read
    return hash;
  }
  // True once a new copy is in place, or its Node is gone: the worker then ends and the new one starts.
  async look() {
    if (this.ready) return true;
    if (!fs.existsSync(this.node)) {
      const other = (await program("/bin/sh", [`${this.dir}/serve`, "--which"])).out.trim();
      if (!other) { // what still runs goes on
        if (!this.alone) this.log("the Node this runs on is gone, and there's no other one: until there is, no files can be read");
        this.alone = true;
        return false;
      }
      Object.assign(this, { ready: true, since: this.now(), why: null });
      this.log("the Node this runs on is gone: it changes over to another one");
      return true;
    }
    const mod = read(`${this.dir}/source`)?.toString().trim(), hash = mod ? this.hash(mod) : null;
    if (!hash) { this.seen = null; this.why = (mod && packageBad(mod)) || null; return false; }
    if (hash === installedHash(this.dir)) { this.seen = null; this.why = null; return false; }
    if (hash === this.bad) return false; // tried already
    if (hash !== this.seen) { this.seen = hash; return false; }
    try { await install(mod, this.dir, this.node); this.why = null; this.ready = true; this.since = this.now(); this.log(`an update is in place (${hash})`); }
    catch (e) { this.bad = hash; this.why = String(e.message ?? e); this.log("the update isn't used:", this.why); }
    return this.ready;
  }
  // Whether to change over now: when nobody is connected, or after 10 minutes of waiting for that.
  due(idle) { return this.ready && (idle || this.now() - this.since > 600000); }
}

// --- launchd ---

const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export function plist(dir) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>${xml(dir)}/serve</string>
  </array>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${xml(dir)}/worker.log</string>
  <key>StandardErrorPath</key>
  <string>${xml(dir)}/worker.log</string>
</dict>
</plist>
`;
}

// The job that keeps the worker running. launchctl: (args) => { code }, macOS's own or a stand-in.
export class Job {
  constructor({ dir, agents, uid, launchctl = (args) => program("/bin/launchctl", args) }) { Object.assign(this, { dir, launchctl, file: `${agents}/${LABEL}.plist`, domain: `gui/${uid}`, name: `gui/${uid}/${LABEL}` }); }
  async loaded() { return (await this.launchctl(["print", this.name])).code === 0; }
  async start() {
    const text = plist(this.dir), same = read(this.file)?.toString() === text;
    if (!same) { fs.mkdirSync(path.dirname(this.file), { recursive: true }); write(this.file, text, 0o644); }
    if (same && await this.loaded()) { await this.launchctl(["kickstart", this.name]); return; } // running already: nothing happens
    await this.unload();
    let r = null;
    for (let i = 0; i < 5; i++) { r = await this.launchctl(["bootstrap", this.domain, this.file]); if (r.code === 0) return; await wait(400); }
    throw new Error(`macOS didn't start it (launchctl ${r.code}): ${(r.err ?? "").trim().split("\n")[0]}`);
  }
  // Out of launchd, and gone before this answers: a new one can't be loaded while the old one ends.
  async unload() {
    await this.launchctl(["bootout", this.name]);
    for (let i = 0; i < 50 && await this.loaded(); i++) await wait(100);
  }
  async stop() { await this.unload(); fs.rmSync(this.file, { force: true }); }
}
