// GitHub through gh: every read is `gh api` GET calls as one login gh is signed in to, with no model. Node only.
// Herdr keeps no GitHub credential: gh does (its keyring). Nothing here prints, logs or returns a token or a raw answer.
//
// The login's token: `gh auth token --user <login> --hostname github.com`, read once per process into memory and handed
// only to that process's own `gh api` children, as GH_TOKEN in their environment (never on a command line, in a file or
// in a log, and never into the caller's environment). gh's active account is never changed: no `gh auth switch`, no
// `gh auth login`, so the person's own gh stays as it was, whichever login a read uses.
//
// A call's path must match one of connfacts GH_READS[op] ({owner}, {repo}, {number} filled in, plain query words after
// `?`), and goes out as `gh api --method GET --hostname github.com <path>`: anything else is refused before gh starts.
//
//   ghStatus()                               { installed, logins }: gh's signed-in github.com logins, never a token
//   identity(login)                          { identity: { user: "<numeric id>", userName: login }, calls }
//   repos(login, { page })                   { me, repos: [{ id, name: "owner/name", private, archived }], more, calls }
//   session(login, op)                       { api(path), calls() }: watch's own calls (connector-github-read.mjs)
//
// GhError kinds: missing (no gh), signed-out (no token for that login, or GitHub refused it), rate (GitHub's rate
// limit), not_found, no_permission, unreadable (another refusal of one resource), path (a path outside the read list),
// timeout, failed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { GH_READS, ghLogin } from "../connfacts.js";

export class GhError extends Error {
  constructor(kind, message, extra = {}) { super(message); this.kind = kind; Object.assign(this, extra); }
}

const HOST = "github.com";
const isExec = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };
// gh: on PATH, else where Homebrew puts it.
export function ghBin() {
  for (const d of String(process.env.PATH ?? "").split(path.delimiter)) if (d && isExec(path.join(d, "gh"))) return path.join(d, "gh");
  for (const p of ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) if (isExec(p)) return p;
  return null;
}

// gh's environment: no token or host inherited from the caller (gh would use it instead of the login's own), no prompt,
// no pager, no update check, no colour.
function baseEnv() {
  const e = { ...process.env };
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_HOST", "GH_REPO", "GH_DEBUG", "DEBUG"]) delete e[k];
  return { ...e, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_SPINNER_DISABLED: "1", NO_COLOR: "1", CLICOLOR: "0", GH_PAGER: "cat", PAGER: "cat" };
}

function run(bin, args, { env, timeout }) {
  return new Promise((resolve) => {
    let out = "", err = "", done = false;
    const p = spawn(bin, args, { env, cwd: os.tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch { /* gone */ } finish({ code: null, timedOut: true, stdout: out, stderr: err }); }, timeout);
    p.stdout.on("data", (b) => { if (out.length < 8e6) out += b; });
    p.stderr.on("data", (b) => { if (err.length < 8192) err += b; });
    p.on("error", (e) => finish({ code: 127, stdout: out, stderr: String(e.message) }));
    p.on("close", (code, sig) => finish({ code: code ?? (sig ? 128 : 1), stdout: out, stderr: err }));
  });
}

// gh's signed-in GitHub logins (github.com only), never a token: { installed, logins }.
export async function ghStatus({ bin = ghBin() } = {}) {
  if (!bin) return { installed: false, logins: [] };
  const r = await run(bin, ["auth", "status", "--json", "hosts", "--hostname", HOST], { env: baseEnv(), timeout: 20000 });
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { j = null; }
  const list = Array.isArray(j?.hosts?.[HOST]) ? j.hosts[HOST] : [];
  return { installed: true, logins: [...new Set(list.filter((x) => x?.state === "success" && ghLogin(String(x.login ?? ""))).map((x) => x.login))] };
}

// The path patterns an operation may call, as expressions.
const PART = { "{owner}": "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})", "{repo}": "[A-Za-z0-9._-]{1,100}", "{number}": "[1-9][0-9]{0,9}" };
const QUERY = "(?:\\?[a-z_]{1,20}=[A-Za-z0-9_,.-]{1,60}(?:&[a-z_]{1,20}=[A-Za-z0-9_,.-]{1,60}){0,7})?";
const patterns = (op) => (GH_READS[op] ?? []).map((p) => new RegExp(`^${p.split("/").map((x) => PART[x] ?? x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/")}${QUERY}$`));
export const pathAllowed = (op, p) => typeof p === "string" && !/\.\.|\/\//.test(p) && patterns(op).some((re) => re.test(p));

// What a failed `gh api` means: GitHub's status (gh prints the answer's JSON on stdout and "(HTTP nnn)" on stderr).
function refusal(r) {
  let body = null;
  try { body = JSON.parse(r.stdout); } catch { body = null; }
  const status = Number(body?.status) || Number(/\(HTTP (\d{3})\)/.exec(r.stderr)?.[1]) || null;
  const msg = `${typeof body?.message === "string" ? body.message : ""} ${r.stderr}`;
  if (status === 401) return "signed-out";
  if (status === 429 || /rate limit/i.test(msg)) return "rate";
  if (status === 404 || status === 410 || status === 451) return "not_found";
  if (status === 403) return "no_permission";
  return status ? "unreadable" : "failed";
}

// One login's reads: its token read once (kept in this closure only), then GET calls on allowed paths.
export async function session(login, op = "watch", { bin = ghBin(), timeout = 30000 } = {}) {
  if (!ghLogin(login)) throw new GhError("failed", "Not a GitHub login");
  if (!GH_READS[op]) throw new GhError("failed", "No GitHub reads for this operation");
  if (!bin) throw new GhError("missing", "The gh command isn't installed on this Mac");
  const t = await run(bin, ["auth", "token", "--hostname", HOST, "--user", login], { env: baseEnv(), timeout: 20000 });
  const token = t.code === 0 ? String(t.stdout).trim() : "";
  if (t.timedOut) throw new GhError("timeout", "gh took too long to answer");
  if (!token || /\s/.test(token) || token.length > 512) throw new GhError("signed-out", `gh isn't signed in as ${login}`);
  let calls = 0;
  const env = { ...baseEnv(), GH_TOKEN: token, GH_HOST: HOST };
  return {
    calls: () => calls,
    // The answer's JSON. Throws GhError (path before any call; then signed-out, rate, not_found, no_permission, …).
    async api(p) {
      if (!pathAllowed(op, p)) throw new GhError("path", "A GitHub read outside Herdr's read list was refused");
      calls++;
      const r = await run(bin, ["api", "--method", "GET", "--hostname", HOST, "-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28", p], { env, timeout });
      if (r.timedOut) throw new GhError("timeout", "GitHub took too long to answer");
      if (r.code !== 0) {
        const kind = refusal(r);
        throw new GhError(kind, kind === "signed-out" ? `GitHub refused gh's sign-in for ${login}` : kind === "rate" ? "GitHub is rate limiting this account" : "GitHub refused a read");
      }
      try { return JSON.parse(r.stdout); } catch { throw new GhError("failed", "GitHub's answer wasn't JSON"); }
    },
  };
}

const GH_ID = /^[1-9][0-9]{0,14}$/;
// Who a login is on GitHub: its numeric id (stable through a rename) and login, from GET user.
const whoOf = (u) => (u && GH_ID.test(String(u.id ?? "")) && ghLogin(String(u.login ?? "")) ? { user: String(u.id), userName: u.login } : null);
export async function identity(login, opts = {}) {
  const s = await session(login, "identity", opts);
  const who = whoOf(await s.api("user"));
  if (!who) throw new GhError("failed", "GitHub's answer about the account wasn't in the expected shape");
  return { identity: who, calls: s.calls() };
}

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
export const REPOS_PAGE = 100;
// Setup's list: who the login is, then one page of the repositories it can see (names and ids, never a pull request).
// expect: the user id the account was added as; another one is answered at once, with nothing listed.
export async function repos(login, { page = 1, expect = null } = {}, opts = {}) {
  const s = await session(login, "browse", opts);
  const me = whoOf(await s.api("user"));
  if (!me) throw new GhError("failed", "GitHub's answer about the account wasn't in the expected shape");
  if (expect != null && me.user !== String(expect)) return { me, repos: [], more: false, page: 1, calls: s.calls() };
  const n = Math.max(1, Math.min(50, Number(page) || 1));
  const d = await s.api(`user/repos?per_page=${REPOS_PAGE}&page=${n}&sort=full_name&affiliation=owner,collaborator,organization_member`);
  if (!Array.isArray(d)) throw new GhError("failed", "GitHub's list of repositories wasn't in the expected shape");
  const list = d.filter((r) => r && GH_ID.test(String(r.id ?? "")) && REPO.test(String(r.full_name ?? "")))
    .map((r) => ({ id: String(r.id), name: r.full_name, private: r.private === true, archived: r.archived === true }));
  return { me, repos: list, more: d.length >= REPOS_PAGE && n < 50, page: n, calls: s.calls() };
}
