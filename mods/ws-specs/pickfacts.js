// pickfacts.js: the rules behind Specs' Record a decision, Replace, Ask for changes, the Agent
// picker and starting the decision preset. No imports, so `node` can test it; what needs knobs.js
// (words, programOf, knobsIn, swapProgram, withKnobs) takes it as an argument `k`.

// --- The Agent picker ("decision" in ~/.herdr/settings.jsonc) ---

// The agents a preset can run on, in the picker's order, and their names. No "auto": a preset
// always has an agent of its own.
export const PICK_ORDER = ["claude", "codex", "agy", "pi"];
export const PICK_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi" };
// Herdr's knownAgents() calls Antigravity "antigravity"; the picker, knobs.js and settings say agy.
export const pickKey = (herdrKey) => (herdrKey === "antigravity" ? "agy" : herdrKey);
export const herdrKey = (key) => (key === "agy" ? "antigravity" : key);

// The preset's own agent, model and effort, from its command's words (k: knobs.js).
export function presetOwn(argv, k) {
  const agent = pickKey(k.programOf(argv));
  const { model, effort } = k.knobsIn(argv);
  return { agent: PICK_ORDER.includes(agent) ? agent : null, model: model || null, effort: effort || null };
}

// What runs: the pick over the preset's own. Another agent than the preset's takes none of the
// preset's model and effort (they're another CLI's).
export function effectivePick(pick, own) {
  const agent = pick?.agent ?? own?.agent ?? null;
  const same = agent === (own?.agent ?? null);
  return {
    agent,
    model: pick?.model ?? (same ? own?.model ?? null : null),
    effort: pick?.effort ?? (same ? own?.effort ?? null : null),
    ownModel: same ? own?.model ?? null : null,
    ownEffort: same ? own?.effort ?? null : null,
  };
}

// The trigger's words: "Claude · opus · high", "Codex", "Pi · high".
export function pickSummary(pick, own) {
  const e = effectivePick(pick, own);
  if (!e.agent) return "Default";
  return [PICK_NAMES[e.agent] ?? e.agent, e.model, e.effort].filter(Boolean).join(" · ");
}

// The Default chips: the preset's own where the agent is the preset's ("Default (opus)").
export const defaultModelLabel = (pick, own) => { const e = effectivePick({ agent: pick?.agent ?? null }, own); return e.ownModel ? `Default (${e.ownModel})` : "Default"; };
export const defaultEffortLabel = (pick, own) => { const e = effectivePick({ agent: pick?.agent ?? null }, own); return e.ownEffort ? `Default (${e.ownEffort})` : "Default"; };

// The line under the picker's chips.
export function pickNote(own, label = "The decision preset") {
  const s = own?.agent ? pickSummary(null, own) : null;
  return `${s ? `${label}'s own is ${s}. ` : ""}A pick here is kept for Record, Replace and the starting steps.`;
}

// The pick after a press: an agent leaves the model and effort to its default; a model or an
// effort keeps the agent shown (the preset's when none was picked).
export function nextPick(pick, own, change) {
  const shown = pick?.agent ?? own?.agent ?? null;
  if ("agent" in change) return { agent: change.agent === own?.agent && !pick?.agent ? null : change.agent, model: null, effort: null };
  if ("model" in change) return { agent: shown, model: change.model, effort: pick?.effort ?? null };
  if ("effort" in change) return { agent: shown, model: pick?.model ?? null, effort: change.effort };
  return { agent: pick?.agent ?? null, model: pick?.model ?? null, effort: pick?.effort ?? null };
}

// --- The decision preset ---

// A preset file as Herdr reads one (ws-switcher defs.js parsePreset, copied).
export function parsePreset(name, file, text) {
  const t = String(text ?? "").replace(/\r\n/g, "\n");
  const end = t.startsWith("---\n") ? t.indexOf("\n---", 3) : -1;
  if (end < 0) return { name, file, description: "", command: "", body: "", error: "no front matter (start the file with ---)" };
  const fields = {};
  for (const line of t.slice(4, end).split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const body = t.slice(end + 4).replace(/^\n/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  return { name, file, description: fields.description ?? "", command: fields.command ?? "", body, error: fields.command ? null : "no command" };
}

// The preset's command, with the pick, as Herdr starts a preset (ws-board presetLaunch(), Hand
// off's provider): { argv, task }. `run`: the picked agent's argv as Herdr starts it (knownAgents()),
// when it isn't the preset's own. With the launcher, Claude, Codex, Antigravity and Pi get the
// instructions with --instructions and the task as --task (line breaks as U+2028 on Windows);
// otherwise both go in the first message. Null when the preset has no command.
export function launchPlan({ preset, pick, run = null, launcher = false, task = "", windows = false }, k) {
  let argv = k.words(String(preset?.command ?? ""));
  if (argv[0] === "env") argv = argv.slice(1);
  const assigns = [];
  while (argv[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) assigns.push(argv.shift());
  const tail = (w) => String(w ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  if (tail(argv[0]) === "herdr-ws-agent") argv = argv.slice(1);
  if (!argv.length) return null;
  const own = presetOwn(argv, k);
  const e = effectivePick(pick, own);
  if (e.agent && e.agent !== own.agent) {
    const words = Array.isArray(run) && run.length ? [...run] : [e.agent];
    if (tail(words[0]) === "herdr-ws-agent") words.shift();
    argv = k.swapProgram(argv, words.length ? words : [e.agent]).argv;
  }
  argv = k.withKnobs(argv, pick?.model ?? null, pick?.effort ?? null);
  const agent = tail(argv[0]);
  const system = Boolean(launcher) && PICK_ORDER.includes(agent) && Boolean(preset.body) && Boolean(preset.file);
  if (launcher) argv = ["herdr-ws-agent", ...(system ? ["--instructions", preset.file] : []), ...argv];
  const told = preset.body ? `You are the "${preset.name}" agent, started from the Herdr agent preset of that name (${preset.file}). Its instructions:\n\n${preset.body}` : "";
  const message = system ? task : [told, task].filter(Boolean).join("\n\n");
  if (launcher && message) {
    const t = windows ? message.replace(/\r\n?|\n/g, "\u2028") : message;
    argv = [argv[0], "--task", t, ...argv.slice(1)];
    return { argv: assigns.length ? ["env", ...assigns, ...argv] : argv, task: "" };
  }
  return { argv: assigns.length ? ["env", ...assigns, ...argv] : argv, task: message };
}

// --- Where and Branch ---

// Words that say little in a branch name.
const STOP = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "and", "or", "is", "are", "be", "it", "its", "we", "our", "by", "with", "at", "as", "that", "this", "from", "into", "after", "before", "never", "not", "no", "only", "use", "uses"]);

// A branch's slug from the person's text: its first words that say something, lowercased, letters
// and digits only, at most `max` characters cut at a word. "" when nothing's left.
export function slugText(text, max = 28) {
  const words = String(text ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((w) => !STOP.has(w));
  let out = "";
  for (const w of (kept.length ? kept : words)) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > max) { if (!out) out = w.slice(0, max); break; }
    out = next;
    if (out.split("-").length >= 5) break;
  }
  return out;
}

// The branch Record starts with: decision/<slug>, decision/new while nothing's typed.
export const decisionBranch = (text) => `decision/${slugText(text) || "new"}`;

// The name to use: the one given, else with -2, -3, … added, the first not in `taken` (local
// branches and origin's, by short name).
export function freeBranch(name, taken) {
  const has = (n) => (taken instanceof Set ? taken.has(n) : (taken ?? []).includes(n));
  if (!has(name)) return name;
  for (let i = 2; i < 1000; i++) if (!has(`${name}-${i}`)) return `${name}-${i}`;
  return `${name}-${Date.now()}`;
}

// What's wrong with a typed branch name, in words, or null. It stays under decision/, where
// herdr-ws-spec commits the agent's file (git check-ref-format's rules otherwise).
export function branchProblem(name) {
  const n = String(name ?? "").trim();
  if (!n) return "Give the branch a name, like decision/gift-code-expiry.";
  if (!n.startsWith("decision/") || n.length <= "decision/".length) return "Keep it under decision/, where herdr-ws-spec commits the decision.";
  if (n.length > 120 || /\s|\.\.|[~^:?*[\\\x00-\x1f\x7f]|@\{|\/\/|\/$|\.$|\.lock$|\/\.|^-/.test(n) || n.split("/").some((p) => p.startsWith(".") || p.endsWith(".lock") || !p))
    return `“${n.slice(0, 60)}” can't be a branch name: letters, digits, - _ . and / only.`;
  return null;
}

// The short names of `git for-each-ref --format=%(refname)` lines under refs/heads and
// refs/remotes/origin.
export function takenBranches(out) {
  const set = new Set();
  for (const line of String(out ?? "").split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (line.startsWith("refs/heads/")) set.add(line.slice(11));
    else if (line.startsWith("refs/remotes/origin/") && line !== "refs/remotes/origin/HEAD") set.add(line.slice(20));
  }
  return set;
}

// The repo's default branch to start from, from what git said: origin's HEAD, else origin/main or
// origin/master, else the local one (init.defaultBranch, main, master), else the checkout's own
// branch. { name, ref } (ref is what git starts the branch from), null when there's nothing.
export function defaultBranch({ originHead = "", refs = new Set(), initDefault = "", current = "" } = {}) {
  const head = String(originHead ?? "").trim().replace(/^refs\/remotes\//, "");
  if (head.startsWith("origin/") && refs.has(`refs/remotes/${head}`)) return { name: head.slice(7), ref: head };
  for (const n of ["main", "master"]) if (refs.has(`refs/remotes/origin/${n}`)) return { name: n, ref: `origin/${n}` };
  for (const n of [String(initDefault ?? "").trim(), "main", "master"].filter(Boolean)) if (refs.has(`refs/heads/${n}`)) return { name: n, ref: n };
  const cur = String(current ?? "").trim();
  return cur && cur !== "HEAD" ? { name: cur, ref: cur } : null;
}

// A repo a decision can be written in: one status says is there and a git repo (ok), its decisions
// folder made or not yet (folderExists: the first decision makes it).
export const usableRepo = (r) => Boolean(r && r.name && r.ok !== false);

// What a starting step does with its branch (decisions/found, decisions/covers) as git finds it:
// - "tree": its worktree is there and it isn't merged into the default branch: go on in it;
// - "local": the branch is here, with no worktree, not merged and not behind the default: a
//   worktree on it;
// - "reset": here, no worktree, merged into the default branch (nothing of its own is lost): made
//   again from the default branch under the same name;
// - "remote": only on origin and not merged: a local branch from origin's;
// - "next": merged with a worktree on it, behind the default with commits of its own and no
//   worktree, or only on origin and merged: a new branch from the default under the next free name;
// - "new": nowhere yet: a new branch from the default.
// merged: everything the branch changed is in the default branch (an ancestor of it, or after a
// squash its files as the default has them); behind: the default has commits the branch hasn't.
export function stepBranchPlan({ tree = false, local = false, remote = false, merged = false, behind = false } = {}) {
  if (tree) return merged ? "next" : "tree";
  if (local) return merged ? "reset" : behind ? "next" : "local";
  if (remote) return merged ? "next" : "remote";
  return "new";
}

// A decision id that may go into a command line the agent is told to run: letters, digits and
// . _ / - only, not starting with "-", at most 120 characters.
export const okId = (id) => typeof id === "string" && id.length > 0 && id.length <= 120 && /^[A-Za-z0-9._/-]+$/.test(id) && !id.startsWith("-");
// A title as the agent is told it: one line, at most `max` characters.
export function cutTitle(title, max = 120) {
  const t = String(title ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// The Where chips: each usable repo, then Out of the repos ("out"). Which starts lit follows
// "keep": Out of the repos where it's "out" (or there's no repo); else the repo used last, else the
// first. `repos`: status's [{ name, ok }].
export function whereChips(repos) {
  return [...(repos ?? []).filter(usableRepo).map((r) => r.name), "out"];
}
export function whereStart({ repos, keep, last }) {
  const names = whereChips(repos).filter((n) => n !== "out");
  if (keep === "out" || !names.length) return "out";
  return names.includes(last) ? last : names[0];
}

// --- Words in the dialogs ---

export const OUT_LABEL = "Out of the repos";

export function recordNote({ where, wsName, replaces = null }) {
  const out = where === "out";
  if (replaces) return out
    ? `An agent reads ${replaces}, what is built on it and the code it covers, then writes the replacement as a Proposed decision in ${wsName}'s own folder. It waits for you, even where agents may accept new decisions.`
    : `An agent reads ${replaces}, what is built on it and the code it covers, then writes the replacement as a Proposed decision on a branch of its own. It waits for you, even where agents may accept new decisions.`;
  return out
    ? `An agent reads the decisions in force and the code this touches, then writes it as a Proposed decision in ${wsName}'s own folder. Nothing is in force until you accept it.`
    : "An agent reads the decisions in force and the code this touches, then writes it as a Proposed decision on a branch of its own. Nothing is in force until you accept it, and main gets it through a pull request.";
}

export const noBranchLine = (wsName) => `None: ${wsName}'s own folder isn't in git, so it applies to every agent once you accept it.`;
export const keepsOutLine = (wsName) => `${wsName} keeps decisions out of its repos`;
export function branchNote({ base, taken = false, used = "", typed = "" }) {
  const from = `new, from ${base || "the default branch"} · reaches ${base || "it"} through a pull request`;
  return taken && used && used !== typed ? `${typed} is taken here or on origin, so it's ${used} · ${from}` : from;
}

// "codex" from "codex t4c" (proposed_by: the program and its terminal).
export function agentName(by) {
  const w = String(by ?? "").trim().split(/\s+/)[0] ?? "";
  return w && w !== "you" ? w : "";
}
export function askDelivery({ to, card }) {
  const who = to || "the agent";
  return card
    ? `Typed into ${who}'s prompt on ${card} once it's free, as Send a message does. If ${who} has ended by then, it goes on the card under Notes.`
    : `Typed into ${who}'s prompt once it's free, as Send a message does. If ${who} has ended by then, nobody is told, and the decision says so.`;
}

// --- What the agent is told ---

const q = (s) => `"${String(s).replace(/["\\$`]/g, "\\$&")}"`;
const list = (xs) => xs.map((x) => `- ${x}`).join("\n");

// Record and Replace. `where`: { kind: "repo", repo, path, branch, base } (a worktree made for it)
// or { kind: "out", dir, root }. `inRepoFlag`: the workspace keeps decisions out, so `new` needs
// --in-repo to write in the repo. replaces: { id, title } or null.
export function recordTask({ workspace, wsName, text, where, replaces = null, inRepoFlag = false }) {
  // An id that isn't plain text never reaches a command line (a decision file's own id: line).
  if (replaces && !okId(replaces.id)) throw new Error(`“${String(replaces.id).slice(0, 60)}” isn't an id herdr-ws-spec can take: letters, digits and . _ / - only.`);
  if (replaces) replaces = { id: replaces.id, title: cutTitle(replaces.title) };
  const ws = `--workspace ${workspace}`;
  const repo = where.kind === "repo";
  const flags = [ws, repo ? (inRepoFlag ? "--in-repo" : "") : "--workspace-level", replaces ? `--replaces ${replaces.id}` : ""].filter(Boolean).join(" ");
  const covers = repo ? "--covers <glob>" : "--covers <repo>:<glob>";
  return [
    replaces
      ? `Propose a decision for ${wsName} that replaces ${replaces.id} ${replaces.title}.`
      : `Record a decision for ${wsName}.`,
    `What the person wants decided, in their words:\n\n${String(text).trim().split("\n").map((l) => `> ${l}`).join("\n")}`,
    repo
      ? `Where: the repo ${where.repo}. You are in a worktree of it made for this decision alone, ${where.path}, on the new branch ${where.branch} from ${where.base}. Main's checkout doesn't change; the person brings the decision in with a pull request after accepting it.`
      : `Where: out of the repos, in ${wsName}'s own decisions folder${where.dir ? ` (${where.dir})` : ""}, which isn't in git. No branch and no commit: it applies to every agent once accepted.`,
    `Steps:\n${list([
      `Run \`herdr-ws-spec list ${ws}\`, then \`herdr-ws-spec show <id> ${ws}\` for every decision in force, waiting or deferred that touches this${replaces ? `, and ${replaces.id} itself with what is built on it` : ""}.`,
      "Read the code this touches, to set what the decision covers.",
      `Write it from this folder with \`herdr-ws-spec new ${q("<title>")} ${flags} ${covers}... --why ${q("<one sentence>")}\`. It lands as Proposed${repo ? ` and is committed on ${where.branch}` : ""}.`,
      replaces ? `Don't edit ${replaces.id}: it stays in force until the person accepts the replacement.` : "",
      "Then stop. The person answers in Specs, and the answer reaches you here.",
    ].filter(Boolean))}`,
  ].join("\n\n");
}

// The two starting steps. `trees`: [{ repo, path, branch, base, folder }] (one worktree per repo
// where the workspace keeps decisions in), empty where it keeps them out.
function stepWhere({ workspace, wsName, trees, out, step }) {
  const ws = `--workspace ${workspace}`;
  // Covers with no repo holding a decision: they're all in the workspace's own folder.
  if (step === "covers" && !trees.length) out = true;
  if (out) return step === "found"
    ? `Where they go: ${wsName}'s own folder, out of the repos and not in git. Run \`herdr-ws-spec new ${q("<title>")} ${ws} --workspace-level --covers <repo>:<glob>... --why ${q("<one sentence>")}\` from here, for a decision about any repo. No branch, no commit.`
    : `Where the paths go: ${wsName}'s own folder's .herdr.json, for every decision, a repo's too. Run \`herdr-ws-spec covers <id> <glob>... --why ${q("<one sentence>")} ${ws}\` from here (a workspace decision's globs name the repo: <repo>:<glob>). No branch, no commit.`;
  const rows = trees.map((t) => `${t.repo}: run it from ${t.path}, a worktree on the branch ${t.branch} (from ${t.base}); ${step === "found" ? "its decisions go" : "the paths of its decisions go in .herdr.json"} in ${t.folder}${step === "found" ? ", committed on that branch" : ""}.`);
  return step === "found"
    ? `Where they go: each repo's own decisions folder, on one branch per repo made for this step. For a repo's decision, \`cd\` into its worktree and run \`herdr-ws-spec new ${q("<title>")} ${ws} --covers <glob>... --why ${q("<one sentence>")}\` there:\n${list(rows)}\nA decision about several repos at once goes in ${wsName}'s own folder: \`--workspace-level\`, with globs that name the repo (<repo>:<glob>).`
    : `Where the paths go: for a repo's decision, \`cd\` into that repo's worktree and run \`herdr-ws-spec covers <id> <glob>... --why ${q("<one sentence>")} ${ws}\` there:\n${list(rows)}\nWhen you're done, commit what changed in each worktree's decisions folder on its branch, in one commit, unless herdr-ws-spec already did; don't push. A decision in ${wsName}'s own folder takes its paths there (globs that name the repo, <repo>:<glob>), from anywhere.`;
}

export function findTask({ workspace, wsName, root, repos, trees = [], out = false }) {
  const ws = `--workspace ${workspace}`;
  return [
    `Find the decisions already made in ${wsName}. It has none written down yet.`,
    `Read ${root ? `${root}/AGENTS.md, ` : ""}the workspace's rules folders and the code of ${repos.join(", ") || "its repos"}, and propose each decision the code already follows, with the files that show it. Propose the few that matter, not every habit; leave out what is how to work here rather than a choice someone would reasonably undo.`,
    `Run \`herdr-ws-spec list ${ws}\` first: anything already there is not proposed again.`,
    stepWhere({ workspace, wsName, trees, out, step: "found" }),
    "Every decision lands as Proposed and waits for the person. Never accept one. Then stop; the answer reaches you here.",
  ].join("\n\n");
}

export function coversTask({ workspace, wsName, trees = [], out = false }) {
  const ws = `--workspace ${workspace}`;
  return [
    `Work out what each decision in ${wsName} covers. They say nothing about paths yet.`,
    `Run \`herdr-ws-spec list ${ws}\`, then for every decision in force, waiting or deferred (skip replaced ones) read it with \`herdr-ws-spec show <id> ${ws}\`, the parts of the code it names, and the code itself, and propose the paths whose changes should be checked against it. When you find no code for one, say so and leave it uncovered rather than wide.`,
    stepWhere({ workspace, wsName, trees, out, step: "covers" }),
    "The decision files stay as they are. The person accepts the paths in Specs, one by one or all. Then stop; the answer reaches you here.",
  ].join("\n\n");
}

// The worktree folder for a branch, as the board names one (ws-board slug()): / and other
// characters as -.
export const treeSlug = (branch) => String(branch).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
