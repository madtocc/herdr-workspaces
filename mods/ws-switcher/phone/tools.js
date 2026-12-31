// git and gh as the Mac's part for phones runs them: with what, where, and what of a pull request's repo has a name on the line.
//
// Nobody is there to answer a question, so none is asked: no prompt, no askpass, no terminal. gh goes by its own sign-in and git by the person's
// keys; no token and nothing that would point either at another repo goes along from here. gh never runs in a repo: which one is always said.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { programEnv } from "./accounts.js";

const ENDS = 5000;         // ms from the word to end until it's ended: git takes its lock away itself
const OLD = 600000;        // ms after which a lock nobody works under was left behind

// The settings of each git and gh: programEnv's, the ssh agent for a key with a passphrase, and words in English for the rules that read them.
export function toolEnv(home, dir) {
  const env = programEnv(home, dir);
  if (process.env.SSH_AUTH_SOCK) env.SSH_AUTH_SOCK = process.env.SSH_AUTH_SOCK;
  return { ...env, LANGUAGE: "en", TERM: "dumb", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_SPINNER_DISABLED: "1", NO_COLOR: "1", CLICOLOR: "0", GH_PAGER: "cat", PAGER: "cat" };
}

const runs = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };
// Looked for each time: one that was missing may be there by now.
export const programIn = (env, name) => [...String(env.PATH ?? "").split(":").filter((d) => d.startsWith("/")), "/opt/homebrew/bin", "/usr/local/bin"].map((d) => `${d}/${name}`).find(runs) ?? null;
export const ghBin = (env) => programIn(env, "gh");

export const group = (pid, signal) => { try { process.kill(-pid, signal); return true; } catch { return false; } };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function end(pid, ms = ENDS) {
  group(pid, "SIGTERM");
  for (const until = performance.now() + ms; performance.now() < until && group(pid, 0); ) await sleep(50);
  group(pid, "SIGKILL");
}

// One that only reads: { code, stdout, stderr }, in memory alone. It ends with this program. code null: it took too long, and stderr
// says so in the words mergefacts.js ghWhy() knows.
export function read(file, args, { env, cwd, within = 30000, most = 8e6 } = {}) {
  return new Promise((done) => {
    const child = spawn(file, args, { env, cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] }), out = [], err = [];
    let n = 0, m = 0, late = false, over = false;
    const finish = (r) => { if (!over) { over = true; clearTimeout(timer); done(r); } };
    const timer = setTimeout(() => { late = true; end(child.pid, 1000).then(() => finish(slow())); }, within), slow = () => ({ code: null, stdout: "", stderr: `it took longer than ${within} ms` });
    child.stdout.on("data", (b) => { n += b.length; if (n <= most) out.push(b); else { late = true; group(child.pid, "SIGKILL"); } });
    child.stderr.on("data", (b) => { if ((m += b.length) <= 65536) err.push(b); });
    child.on("error", (e) => finish({ code: 127, stdout: "", stderr: `${e.code}: not found` }));
    child.on("close", (code) => finish(late ? slow() : { code: code ?? 1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
  });
}
// gh, reading. dir: ~/.herdr/phone, where it runs.
export async function gh(args, { home, dir, within }) {
  const env = toolEnv(home, dir), bin = ghBin(env);
  return bin ? read(bin, args, { env, cwd: dir, within }) : { code: 127, stdout: "", stderr: "gh not found" };
}

// --- git's own lock ---

// { since, old? } while another git has the index of that git folder, else null. old: it has been there for long and no git is at work in
// these folders, so one that was killed left it behind. Nobody can say whose it was, so nothing here takes it away.
export async function lockOf(git, folders = []) {
  let since;
  try { since = Math.round(fs.statSync(`${git}/index.lock`).mtimeMs); } catch { return null; }
  return { since, ...(Date.now() - since > OLD && (await atWork([git, ...folders])) === false && { old: true }) };
}
// Whether a git runs in one of these folders: true, false, or null when that can't be asked.
const atWork = (folders) => new Promise((done) => {
  execFile(process.platform === "darwin" ? "/usr/sbin/lsof" : "lsof", ["-a", "-c", "git", "-d", "cwd", "-Fn"], { timeout: 5000, encoding: "utf8" }, (e, out) => {
    if (e && e.code !== 1) return done(null); // 1: none runs
    done(out.split("\n").some((l) => l[0] === "n" && folders.some((f) => l.slice(1) === f || l.slice(1).startsWith(`${f}/`))));
  });
});

// --- a repo's name ---

// How a repo on GitHub is called on the line: never by its address.
export const repoKey = ({ host, repo }) => `r${crypto.createHash("sha256").update(`${host}/${repo}`.toLowerCase()).digest("hex").slice(0, 12)}`;
// `git remote -v`: [{ name, host, repo: "owner/name", ssh }] of where each fetches from, whatever it's called.
export function remotesOf(text) {
  const out = [];
  for (const l of String(text ?? "").split(/\r?\n/)) {
    const [, name, url] = /^(\S+)\t(.+?) \(fetch\)/.exec(l) ?? [];
    const m = url && (/^(?:https?|ssh|git):\/\/(?:[^/@\s]*@)?([^/:\s]+)(?::\d+)?\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/*$/i.exec(url) ?? /^(?:[^/@:\s]+@)?([^/:\s]+):\/?([\w.-]+\/[\w.-]+?)(?:\.git)?\/*$/.exec(url));
    if (m) out.push({ name, host: m[1].toLowerCase(), repo: m[2], ssh: !/^https?:/i.test(url) });
  }
  return out;
}
// The hosts gh knows, by their names in its own file; nothing else of that file is looked at.
export function ghHosts(home) {
  let text = "";
  try { text = fs.readFileSync(path.join(home, ".config/gh/hosts.yml"), "utf8"); } catch {}
  return new Set(["github.com", ...text.split("\n").map((l) => /^([a-z0-9][\w.-]*):\s*$/i.exec(l)?.[1]?.toLowerCase()).filter(Boolean)]);
}
