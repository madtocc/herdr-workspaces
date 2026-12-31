// prcreatefacts.js: Push & PR (Changes) and Open PR (Worktrees), as plain data: when the button
// shows, what the dialog starts with, the Conventional Commits check, the git and gh calls, their
// answers in words, and the card's pr: line. No imports, so `node --test` can read it. Copied in
// ws-changes (the dialog, Push & PR…) and ws-worktrees (Open PR…); the copies are kept the same.

// --- Conventional Commits (https://www.conventionalcommits.org) ---

export const CC_TYPES = ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"];
// A title may also start with "release" (this package's own "release: 0.39.0") or any type the repo's
// recent subjects use (typesIn). Types are read in any case, as the spec says; a scope may hold commas
// and spaces ("fix(api, ui): …").
const TITLE_TYPES = [...CC_TYPES, "release"];
const CC_SHAPE = /^([A-Za-z]+)(\([A-Za-z0-9._/, -]+\))?!?: \S/;

// "feat(api): add login" yes; "Add login", "feat:add", "feat: " no. extra: more types that count.
export function isConventionalTitle(title, extra = []) {
  const m = CC_SHAPE.exec(String(title ?? "").trim());
  if (!m) return false;
  const t = m[1].toLowerCase();
  return TITLE_TYPES.includes(t) || (extra ?? []).some((x) => String(x).toLowerCase() === t);
}

// The types a repo's subjects use more than once ("deps: bump x" twice makes "deps" one), so its own
// house types count in the title check.
export function typesIn(subjects) {
  const n = new Map();
  for (const s of subjects ?? []) {
    const t = /^([a-z]+)(\([^()]*\))?!?: \S/.exec(String(s ?? "").trim())?.[1];
    if (t) n.set(t, (n.get(t) ?? 0) + 1);
  }
  return [...n].filter(([, c]) => c > 1).map(([t]) => t);
}

// Whether a repo writes Conventional Commits, from its default branch's recent subjects (newest
// first): at least 3 that aren't merges, and 7 in 10 of them follow it. A squash merge's " (#18)"
// at the end changes nothing.
export function looksConventional(subjects) {
  const own = (subjects ?? []).map((s) => String(s ?? "").trim()).filter((s) => s && !/^Merge (pull request|branch|remote-tracking branch) /.test(s));
  if (own.length < 3) return false;
  return own.filter((s) => isConventionalTitle(s)).length / own.length >= 0.7;
}

// A workspace.jsonc's "conventionalCommits": true or false, or null when it doesn't say. Comments
// are taken out first (a // or /* */ outside a string), so a commented-out line doesn't count.
export function conventionalSetting(text) {
  const s = String(text ?? "");
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      out += s.slice(i, j + 1); i = j + 1;
    } else if (s.startsWith("//", i)) { const e = s.indexOf("\n", i); i = e < 0 ? s.length : e; }
    else if (s.startsWith("/*", i)) { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; }
    else { out += c; i++; }
  }
  const m = /"conventionalCommits"\s*:\s*(true|false)\b/.exec(out);
  return m ? m[1] === "true" : null;
}

// The workspace's word first, else what the repo's commits show.
export const conventionalOn = ({ setting = null, subjects = [] } = {}) => (setting === true || setting === false ? setting : looksConventional(subjects));

// --- what the dialog starts with ---

// `git log --format=%x1e%s%x1f%b`: [{ subject, body }], as git lists them (newest first).
export function parseLog(text) {
  return String(text ?? "").split("\x1e").map((rec) => rec.replace(/^\r?\n/, "")).filter((rec) => rec.trim()).map((rec) => {
    const [subject, ...rest] = rec.split("\x1f");
    return { subject: String(subject ?? "").trim(), body: rest.join("\x1f").trim() };
  });
}

// A branch's name in words: "feat/open-pr" -> { type: "feat", words: "open pr" }; the board's
// "task/ACM-3-fix-login" -> { type: null, words: "fix login" } (its card id goes); "main" -> words "main".
export function branchWords(branch) {
  let s = String(branch ?? "").trim();
  let type = null;
  const slash = s.indexOf("/");
  if (slash > 0) {
    const head = s.slice(0, slash).toLowerCase();
    if (CC_TYPES.includes(head)) type = head;
    else if (head === "feature") type = "feat";
    else if (head === "bugfix" || head === "hotfix") type = "fix";
    s = s.slice(s.lastIndexOf("/") + 1);
  }
  s = s.replace(/^[A-Za-z]+-\d+[-_]/, "");
  const words = s.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return { type, words };
}

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// A commit message without its closing git trailers (Signed-off-by:, Co-authored-by:, a session link):
// the last paragraph goes when every line of it is "Key: value".
export function withoutTrailers(body) {
  const text = String(body ?? "").replace(/\s+$/, "");
  const paras = text.split(/\n[ \t]*\n/);
  const last = paras[paras.length - 1].split("\n").filter((l) => l.trim());
  if (!last.length || !last.every((l) => /^[A-Za-z][A-Za-z0-9-]*: \S/.test(l.trim()))) return text;
  return paras.slice(0, -1).join("\n\n").replace(/\s+$/, "");
}

// The title and description a pull request starts with, from the branch's commits (newest first):
// one commit gives its subject and its message; several give the branch's name in words ("feat:
// open pr" where the repo writes Conventional Commits: the branch's own type, else the one every
// commit shares, else feat) and each subject, oldest first, as a list. No commits: the branch's name.
export function prefill({ commits = [], branch = "", conventional = false } = {}) {
  const list = (commits ?? []).filter((c) => c && c.subject);
  if (list.length === 1) return { title: list[0].subject, body: withoutTrailers(list[0].body ?? "") };
  const { type, words } = branchWords(branch);
  const shared = (() => {
    const types = list.map((c) => /^([a-z]+)[(!:]/.exec(c.subject)?.[1]).filter((t) => CC_TYPES.includes(t));
    return types.length === list.length && types.length && types.every((t) => t === types[0]) ? types[0] : null;
  })();
  const title = conventional ? `${type ?? shared ?? "feat"}: ${words || "changes"}` : capital(words) || "Changes";
  const body = list.length ? list.slice().reverse().map((c) => `- ${c.subject}`).join("\n") : "";
  return { title, body };
}

// --- when the button shows ---

// "origin/main" -> "main"; a local "main" stays.
export const baseName = (ref) => String(ref ?? "").replace(/^refs\/remotes\//, "").replace(/^origin\//, "").trim();

// Push & PR… (Changes) and Open PR… (Worktrees): a branch other than the base, with commits the
// base lacks, once GitHub has answered (known) and has no pull request for it: none at all, or one
// merged or closed before the branch moved on (a squash merge leaves the branch "ahead" for good).
export function canOpenPr({ branch, base, ahead, pr = null, head = null, known = false } = {}) {
  if (!branch || branch === "HEAD" || !known) return false;
  if (!(Number(ahead) > 0)) return false;
  if (base && baseName(base) === branch) return false;
  if (!pr) return true;
  if (pr.state === "OPEN") return false;
  return Boolean(pr.head && head && pr.head !== head);
}

// `gh pr list --head <branch> --state all --json number,url,state,headRefOid,isCrossRepository`: the
// newest pull request from this repo with that head (gh lists newest first), or null.
export function newestPr(text) {
  let list;
  try { list = JSON.parse(String(text ?? "")); } catch { return null; }
  const p = (Array.isArray(list) ? list : []).find((x) => x && !x.isCrossRepository && x.number);
  return p ? { state: String(p.state ?? ""), number: Number(p.number), url: String(p.url ?? ""), head: p.headRefOid ?? null } : null;
}

// --- the git and gh calls ---

// A name git would take for a branch, and that can't be read as an option.
export const okBranch = (b) => typeof b === "string" && /^[^\s~^:?*[\\\x00-\x1f\x7f-][^\s~^:?*[\\\x00-\x1f\x7f]*$/.test(b) && !b.includes("..") && !b.endsWith("/") && !b.endsWith(".lock") && !b.endsWith(".");

export function pushArgs(branch) {
  if (!okBranch(branch)) return null;
  // No credential prompt: there's no terminal to answer one, so a push that needs a login fails at once.
  return ["-c", "credential.interactive=never", "push", "--set-upstream", "origin", `refs/heads/${branch}:refs/heads/${branch}`];
}

// Each value rides in its flag (--title=…): a title or description starting with "-" is never read as
// an option, and no shell sees any of it.
export function createArgs({ base, branch, title, body = "", draft = false }) {
  if (!okBranch(base) || !okBranch(branch) || !String(title ?? "").trim()) return null;
  return ["pr", "create", `--base=${base}`, `--head=${branch}`, `--title=${String(title).trim()}`, `--body=${String(body ?? "")}`, ...(draft ? ["--draft"] : [])];
}

// gh prints the new pull request's address last.
export function parsePrUrl(text) {
  const all = String(text ?? "").match(/https?:\/\/\S+\/pull\/\d+/g);
  if (!all) return null;
  const url = all[all.length - 1];
  return { url, number: Number(/\/pull\/(\d+)$/.exec(url)[1]) };
}

// --- answers in words ---

const lines = (s) => String(s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

// What went wrong, in words: { text, exists?, word? }. step: "push" or "create". exists: a pull request
// for the branch is open already (gh names it), which the dialog treats as found, not failed.
// word: a push's refusal for a program (syncfacts.js pushWhy).
export function prError(step, out, { branch = "", base = "" } = {}) {
  const s = String(out ?? "");
  const said = lines(s).filter((l) => !/^(To |remote:\s*$|hint:)/.test(l));
  if (/ENOENT|No such file or directory|not found: gh|couldn't start|could not start|executable file not found|cannot find the file/i.test(s) && step === "create") return { text: "gh isn't installed. Install GitHub's CLI (cli.github.com) and sign in with gh auth login." };
  if (step === "push" && /could not read (Username|Password)|terminal prompts disabled|Authentication failed|authentication required|credential.*(not|never)/i.test(s)) return { text: "git needs your login for origin: push once from a terminal, then try again.", word: "signed_out" };
  if (/gh auth login|not logged in|authentication required|HTTP 401|Bad credentials/i.test(s)) return { text: "gh isn't signed in. Run gh auth login in a terminal, then try again.", word: "signed_out" };
  if (step === "create") {
    const exists = /already exists[^\n]*\n?\s*(https?:\/\/\S+\/pull\/\d+)/i.exec(s) ?? (/already exists/i.test(s) ? /(https?:\/\/\S+\/pull\/\d+)/.exec(s) : null);
    if (exists) return { text: `A pull request for ${branch || "this branch"} is already open.`, exists: exists[1] };
    if (/No commits between/i.test(s)) return { text: `GitHub sees no commits between ${base || "the base"} and ${branch || "this branch"}. Is the base right?` };
    if (/Base ref must be a branch|base.*(not found|invalid)|could not find.*base/i.test(s)) return { text: `GitHub has no branch called ${base || "that"} to merge into.` };
    if (/none of the git remotes|no git remotes|not a git repository|could not determine (the )?(base )?repo/i.test(s)) return { text: "gh found no GitHub repository for this folder's remotes." };
  } else {
    if (/'origin' does not appear to be a git repository|No such remote|does not appear to be a git repository/i.test(s)) return { text: "This repo has no remote called origin to push to.", word: "refused" };
    if (/\[rejected\]|non-fast-forward|fetch first|Updates were rejected/i.test(s)) return { text: `origin has commits on ${branch || "this branch"} that this checkout lacks, so the push was refused. Pull or rebase in a terminal, then try again.`, word: "behind" };
    if (/Permission denied|403|denied to|not allowed to push|protected branch/i.test(s)) return { text: `origin refused the push: ${said.find((l) => /denied|403|protected|not allowed/i.test(l)) ?? said[0] ?? "permission denied"}`, word: "refused" };
    if (/Could not resolve host|unable to access|Connection (timed out|refused)|Network is unreachable/i.test(s)) return { text: "Couldn't reach origin. Check the connection, then try again.", word: "offline" };
    if (/pre-push hook|hook declined/i.test(s)) return { text: `A pre-push hook stopped the push: ${said[said.length - 1] ?? ""}`.trim(), word: "hook" };
  }
  if (/took longer than .* and was stopped/i.test(s)) return { text: step === "push" ? "The push gave up after 5 minutes. Push from a terminal to see what git is doing." : "gh gave no answer in time. Check GitHub before trying again: the pull request may be open.", word: "slow" };
  const keep = said.length > 3 ? [said[0], "…", ...said.slice(-2)] : said;
  return { text: `${step === "push" ? "Push failed" : "gh couldn't open it"}: ${keep.join(" ") || "no answer"}`.replace(/^(.*?):\s*error:\s*/i, "$1: "), word: "refused" };
}

// --- the card ---

// A card's front matter, the fields this needs: { branch, pr, id } (null where it has none).
export function cardFields(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/.exec(String(text ?? ""));
  if (!m) return null;
  const get = (k) => {
    const line = m[1].split(/\r?\n/).find((l) => l.startsWith(`${k}:`));
    if (line === undefined) return null;
    const v = line.slice(k.length + 1).trim();
    if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    if (v.startsWith("'")) return v.slice(1, v.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
    const hash = v.search(/\s#/);
    return (hash >= 0 ? v.slice(0, hash) : v).trim() || null;
  };
  return { branch: get("branch"), pr: get("pr"), id: get("id"), worktree: get("worktree") };
}

// The front matter's closing fence, as cardFields and automations.js split() find it: a line that is
// "---" alone (spaces after it allowed).
const FENCE = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;
const normTree = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
// A card's worktree: line as a path ("~/" from home).
export const expandHome = (p, home) => (String(p ?? "").startsWith("~/") ? `${home}${String(p).slice(1)}` : String(p ?? ""));

// The card's text with `pr: <url>` in its front matter, or null when it isn't this checkout's card:
// its branch: is the branch and its worktree: is the checkout (`trees`: the checkout's paths, its real
// one too; `real`: a card's worktree path -> its real path, for a link). Only then is it surely the card
// of this repo's branch: another repo of the workspace may have a branch of the same name, and prs.js
// finds the rest by their branch in their own repo. A card that names a pull request already is left
// alone; an empty `pr:` line is filled in, not doubled.
export function withPr(text, { branch, url, trees = [], home = "", real = {} } = {}) {
  const f = cardFields(text);
  if (!f || f.pr || !branch || f.branch !== branch || !f.worktree || !/^https:\/\/\S+\/pull\/\d+$/.test(String(url ?? ""))) return null;
  const here = new Set((trees ?? []).map(normTree).filter(Boolean));
  const w = expandHome(f.worktree, home);
  if (!here.has(normTree(w)) && !here.has(normTree(real?.[w]))) return null;
  const s = String(text);
  const m = FENCE.exec(s);
  if (!m) return null;
  const nl = s.includes("\r\n") ? "\r\n" : "\n";
  const lines = m[1] ? m[1].split(/\r?\n/) : [];
  const at = lines.findIndex((l) => l.startsWith("pr:"));
  if (at >= 0) lines[at] = `pr: ${url}`;
  else { while (lines.length && !lines[lines.length - 1].trim()) lines.pop(); lines.push(`pr: ${url}`); }
  return `---${nl}${lines.join(nl)}${nl}---${nl}${s.slice(m[0].length)}`;
}

// The toast's link (ws-toast draws Open on GitHub and Copy link for it): a pull request's address.
export const prToast = ({ url, number, title, existed = false }) => ({
  title: existed ? `Pull request #${number} was already open` : `Pull request #${number} opened`,
  body: String(title ?? "").trim() || url, level: existed ? "info" : "success", link: url,
});
