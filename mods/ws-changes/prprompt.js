// prprompt.js: what a pull request's title and description are made from, read off a checkout: the branch's commits, how
// the repo writes its titles, the person's PR rules, the repo's template, and the prompt for the agent that writes
// both. Changes' dialog (prdialog.js) and the switcher's part for phones read them here, each with its own
// exec(file, args, { cwd, on, timeout }) -> { code, stdout, stderr } and read(path, on) -> text or null.
// Only reads, but for the answer's shape codex takes from a temp file. The rules are in prcreatefacts.js and prdrafter.js. No Herdr imports, so `node --test` can read it.

import { PR_DRAFT_TIMEOUT, PR_SCHEMA, SCHEMA_FILE_SH, schemaFileOk, promptBudget, buildPrPrompt, buildPrDraftCommand, parsePrDraftOutput, decisionsKeptOut, statArgs, diffArgs, TEMPLATE_PATHS, hasRuleText } from "./prdrafter.js";
import { conventionalSetting, conventionalOn, typesIn, parseLog, okBranch } from "./prcreatefacts.js";

export const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // a workspace's id, before it goes into a path
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const message = (e) => String(e?.message ?? e);
const gitIn = (exec, { root, on = null }) => (args, timeout = 30000) => exec("git", [...READ, ...args], { cwd: root, on, timeout }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
const commitsArgs = (...range) => ["log", "-n", "50", "--no-merges", "--format=%x1e%s%x1f%b", ...range];

// The branch's commits (newest first), whether its repo or workspace writes Conventional Commits (`cc`: `by` says which
// one says so, `types` the repo's own), and whether decisions stay out of the text.
export async function readBranch({ exec, read }, { root, on = null, baseRef = null, workspace = null, home }) {
  const git = gitIn(exec, { root, on });
  const [log, recent, ws] = await Promise.all([
    git(commitsArgs(...(baseRef ? [`${baseRef}..HEAD`] : ["-n", "1", "HEAD"]))),
    baseRef ? git(["log", "-n", "20", "--format=%s", baseRef]) : Promise.resolve({ code: 1, stdout: "" }),
    PLAIN.test(String(workspace ?? "")) ? read(`${home}/.herdr/workspaces/${workspace}/workspace.jsonc`, null) : Promise.resolve(null),
  ]);
  const setting = conventionalSetting(ws), subjects = recent.code === 0 ? recent.stdout.split("\n") : [];
  return { commits: log.code === 0 ? parseLog(log.stdout) : [], decisionsOut: decisionsKeptOut(ws),
    // The repo's own types count too ("deps: …" where it writes that).
    cc: { on: conventionalOn({ setting, subjects }), by: setting === null ? "repo" : "workspace", types: typesIn(subjects) } };
}

// ~/.herdr/PR.md, the workspace's PR.md and the repo's pull request template (the first of TEMPLATE_PATHS with something
// in it once its comments are out); the template on the checkout's machine. has: whether it says anything once its
// comments are out, worked out here once, not per draw.
export async function readRules(read, { root = null, on = null, workspace = null, home }) {
  const ws = PLAIN.test(String(workspace ?? "")) ? workspace : null;
  const gPath = `${home}/.herdr/PR.md`, wPath = ws ? `${home}/.herdr/workspaces/${ws}/PR.md` : null;
  const [g, w] = await Promise.all([read(gPath, null), wPath ? read(wPath, null) : Promise.resolve(null)]);
  let template = null;
  if (root) {
    for (const rel of TEMPLATE_PATHS) {
      const t = await read(`${root}/${rel}`, on);
      if (t != null && hasRuleText(t)) { template = { path: rel, text: t, has: true }; break; }
    }
  }
  return { global: { path: gPath, root: `${home}/.herdr`, text: g, has: hasRuleText(g) },
    ws: ws ? { id: ws, path: wPath, root: `${home}/.herdr/workspaces/${ws}`, text: w, has: hasRuleText(w) } : null, template };
}

// What the drafter is told: the commits, git diff --stat and the diff against `base`, and the rules as they are now.
// was: { base, ref, commits }, what readBranch read; with another base picked the commits are read again. Throws the
// sentence for the person when there's nothing to write about (`none`: the branch has nothing of its own).
// Answers { prompt, rules }.
export async function prPrompt({ exec, read }, { root, on = null, branch, base, was = {}, cc = null, decisionsOut = false, workspace = null, home, platform }) {
  const git = gitIn(exec, { root, on });
  let ref = was.ref || null;
  if (base && base !== was.base) {
    if (!okBranch(base)) throw new Error(`“${base}” isn't a branch name.`);
    ref = null;
    for (const r of [`origin/${base}`, base]) {
      const v = await git(["rev-parse", "--verify", "--quiet", `${r}^{commit}`]);
      if (v.code === 0) { ref = r; break; }
    }
    if (!ref) throw new Error(`There's no branch “${base}” to compare with, here or on origin.`);
  }
  if (!ref) throw new Error("There's no base branch to compare with.");
  const [log, stat, diff, rules] = await Promise.all([
    ref === was.ref && was.commits ? Promise.resolve(null) : git(commitsArgs(`${ref}..HEAD`)),
    git(statArgs(ref)),
    git(diffArgs(ref), 60000),
    readRules(read, { root, on, workspace, home }), // as they are now: a PR.md may have been edited meanwhile
  ]);
  const commits = log === null ? was.commits : log.code === 0 ? parseLog(log.stdout) : [];
  if (!commits.length && stat.code === 0 && !stat.stdout.trim()) throw Object.assign(new Error(`This branch has nothing that isn't in ${base || ref} yet.`), { none: true });
  const prompt = buildPrPrompt({ branch, base, conventional: Boolean(cc?.on), types: cc?.types ?? [], commits,
    stat: stat.code === 0 ? stat.stdout : "", diff: diff.code === 0 ? diff.stdout : "", budget: promptBudget(platform),
    globalRules: rules.global.text ?? "", workspaceRules: rules.ws?.text ?? "", workspace: rules.ws?.id ?? "", repoTemplate: rules.template?.text ?? "", templatePath: rules.template?.path ?? "", decisionsOut: Boolean(decisionsOut) });
  return { prompt, rules };
}

// One CLI's { title, body }, run on this computer, in /tmp as Automations' drafter runs; throws why not. bin: where the
// CLI is ("": its name is enough). codex reads the answer's shape from a file of its own in the temp folder, deleted
// after; held: a Set that has it meanwhile, for who is closed before that.
export async function askDrafter(exec, cli, { prompt, bin = "", model = null, effort = null, held = new Set() }) {
  let schemaPath = "";
  try {
    if (cli === "codex") {
      const w = await exec("sh", ["-c", SCHEMA_FILE_SH, "sh", JSON.stringify(PR_SCHEMA)], { timeout: 10000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
      const path = String(w.stdout ?? "").trim();
      if (w.code !== 0 || !schemaFileOk(path)) throw new Error(`couldn't write the answer's shape for codex (${String(w.stderr ?? "").trim()})`);
      schemaPath = path;
      held.add(path);
    }
    const c = buildPrDraftCommand(cli, { prompt, schemaPath, bin, model, effort });
    const r = await exec(c.bin, c.args, { cwd: "/tmp", timeout: PR_DRAFT_TIMEOUT })
      .catch((e) => (/no such file|not found|os error 2/i.test(message(e)) ? { code: 127, stdout: "", stderr: `${cli} isn't installed where Herdr or your shell can find it` } : Promise.reject(e)));
    return parsePrDraftOutput(cli, r);
  } finally {
    if (schemaFileOk(schemaPath)) { held.delete(schemaPath); exec("rm", ["-f", "--", schemaPath], { timeout: 10000 }).catch(() => {}); }
  }
}
