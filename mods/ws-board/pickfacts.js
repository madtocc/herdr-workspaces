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

// The trigger's words: "Claude · opus · high", "Codex", "Pi · high"; "Default" while nothing is picked
// (the preset's own runs; the line under it or the picker's last line says what that is).
export function pickSummary(pick, own) {
  if (!pick?.agent && !pick?.model && !pick?.effort) return "Default";
  return effectiveWords(pick, own);
}
// What runs, in words, the preset's own filled in: "Claude · opus · high"; "the preset's own" when not even
// the preset names an agent.
export function effectiveWords(pick, own) {
  const e = effectivePick(pick, own);
  if (!e.agent) return "the preset's own";
  return [PICK_NAMES[e.agent] ?? e.agent, e.model, e.effort].filter(Boolean).join(" · ");
}

// The Default chips: the preset's own where the agent is the preset's ("Default (opus)").
export const defaultModelLabel = (pick, own) => { const e = effectivePick({ agent: pick?.agent ?? null }, own); return e.ownModel ? `Default (${e.ownModel})` : "Default"; };
export const defaultEffortLabel = (pick, own) => { const e = effectivePick({ agent: pick?.agent ?? null }, own); return e.ownEffort ? `Default (${e.ownEffort})` : "Default"; };

// The line under the picker's chips. keptFor: what else the pick is kept for.
// onlyIn: the workspace's name where the pick is its own (criterion 10: "kept for <name> only").
export function pickNote(own, label = "The decision preset", keptFor = "Record, Replace and the starting steps", onlyIn = null) {
  const s = own?.agent ? effectiveWords(null, own) : null;
  return `${s ? `${label}'s own is ${s}. ` : ""}A pick here is kept for ${keptFor}${onlyIn ? ` in ${onlyIn} only` : ""}.`;
}

// What a workspace starts the spec or decision preset with, and from where (the one rule for the gear's
// Agents rows, the dialogs' pickers and the starts, Recheck and Carry on included). def: the pick for every
// workspace (~/.herdr/settings.jsonc's "spec" / "decision"); own: the workspace's own ("agents" in its
// decisions block) or null; ownBroken: workspace.jsonc has a mistake, so its own can't be read; installed:
// the installed agents' pick keys (null: not known yet). { start, shown, from: "own" | "default", why }:
// start is what starts, shown what the row and the dialog show (a pick no longer installed still shows),
// def the pick for every workspace, why null | "broken" | "missing".
export function pickSource({ def = null, own = null, ownBroken = false, installed = null } = {}) {
  const d = { agent: def?.agent ?? null, model: def?.model ?? null, effort: def?.effort ?? null };
  if (ownBroken) return { start: d, shown: d, def: d, from: "default", why: "broken" };
  if (!own) return { start: d, shown: d, def: d, from: "default", why: null };
  const o = { agent: own.agent ?? null, model: own.model ?? null, effort: own.effort ?? null };
  if (o.agent && Array.isArray(installed) && !installed.includes(o.agent)) return { start: d, shown: o, def: d, from: "own", why: "missing" };
  return { start: o, shown: o, def: d, from: "own", why: null };
}

// pickSource() of what was read: pick, the one for every workspace as prdrafter.js parsePrSetting() has it; status, herdr-ws-spec
// status's answer; installed as there. The view (launch.js) and the phone's start (ws-switcher phone/specstart.js) ask it.
export function pickFrom({ pick, status, installed = null, key = "spec" }) {
  const own = status?.agents?.[key] ?? null;
  // Its own can't be read: a file that doesn't parse (whether it had one isn't known), or a block with a
  // mistake where it has one (readable, or there but the mistake itself: status' agentsUnread).
  const ownBroken = Boolean(status?.parseError || (status?.configError && (own || (status.agentsUnread ?? []).includes(key))));
  return { ...pickSource({ def: pick, own, ownBroken, installed }), own };
}

// The gear's Agents row's lines under its picker: [{ text, tone }]. key: "spec" | "decision"; src:
// pickSource's answer; presetOwn: the preset's own pick; name: the workspace's.
export function agentRowLines(key, src, presetOwn, name) {
  const starts = key === "spec" ? "Start a spec" : "Record";
  const label = key === "spec" ? "The spec preset" : "The decision preset";
  const def = effectiveWords(src?.def ?? src?.start, presetOwn);
  if (src?.why === "broken") return [{ text: `${name}'s own pick can't be read while workspace.jsonc has a mistake; ${starts} starts with the default: ${def}.`, tone: "working" }];
  if (src?.why === "missing") return [{ text: `${PICK_NAMES[src.shown.agent] ?? src.shown.agent} isn't installed here, so ${starts} starts with the default: ${def}.`, tone: "working" }];
  if (src?.from === "own") return [{ text: `For every workspace it's the default: ${def}.` }];
  if (!src?.start?.agent && !src?.start?.model && !src?.start?.effort && presetOwn?.agent) return [{ text: `${label}'s own: ${effectiveWords(null, presetOwn)}.` }];
  return [];
}
// A dialog's amber line beside its trigger: the pick shown isn't what starts (its own names an agent that
// isn't installed, or can't be read). touched: a pick was made in the dialog (that one starts).
export function startNote(key, src, presetOwn, name, touched = false) {
  if (touched || !src || (src.why !== "missing" && src.why !== "broken")) return null;
  return agentRowLines(key, src, presetOwn, name)[0]?.text ?? null;
}
// Start's one read against what the trigger showed: changed when the pick shown, where it's from or why
// differs (then the trigger shows the new read and Start asks again).
export const startChanged = (before, now) => !before || JSON.stringify([before.shown, before.from, before.why ?? null]) !== JSON.stringify([now.shown, now.from, now.why ?? null]);
// A press on a chip while Kept for moves the pick: held and saved where it lands, but not while it moves to
// Every workspace (the pick held would be built on the own pick that is leaving): ignored then.
export const pressWhileScoping = (to) => (to === "every" ? "ignore" : "hold");
// After Kept for: { pick, touched, save }. failed: the command refused, so the pick held goes back to what
// shows (it's in neither file); held: the pick pressed meanwhile, saved where it now lives.
export function scopeOutcome({ failed = false, held = null, shown }) {
  if (failed || !held) return { pick: { ...shown }, touched: false, save: false };
  return { pick: { ...held }, touched: true, save: true };
}

// set agent's arguments for a pick kept for this workspace only (null: taken out, the pick for every workspace).
export function agentArgs(key, pick) {
  if (!["spec", "decision"].includes(key)) return null;
  if (!pick) return ["set", "agent", key, "every", "--me"];
  return ["set", "agent", key, pick.agent ?? "preset", ...(pick.model ? ["--model", pick.model] : []), ...(pick.effort ? ["--effort", pick.effort] : []), "--me"];
}

// The two pickers: the key in ~/.herdr/settings.jsonc, the preset each starts, and its words.
export const PICKERS = {
  decision: { key: "decision", preset: "decision", label: "The decision preset", keptFor: "Record, Replace and the starting steps", runs: "runs the decision preset" },
  spec: { key: "spec", preset: "spec", label: "The spec preset", keptFor: "Start a spec, Recheck and Carry on", runs: "runs the spec preset · kept for Start a spec" },
};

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

// The branch Start a spec starts with: spec/<slug>, spec/new while nothing's typed.
export const specBranch = (text) => `spec/${slugText(text) || "new"}`;
// What the tab of a spec's agent is called: by its branch or its slug, or START_TAB when a new one is kept out of the repos.
export const tabName = (s) => String(s ?? "spec").replace(/^spec\//, "").slice(0, 40) || "spec";
export const START_TAB = "Start spec";
// Recheck's branch for a spec whose slug is `slug` (taken names get -2 … from freeBranch()).
export const recheckBranch = (slug) => `spec/${String(slug ?? "").replace(/^.*\//, "") || "spec"}-recheck`;

// What's wrong with a typed branch name, in words, or null. It stays under decision/ (spec/ for
// Start a spec), where herdr-ws-spec commits the agent's file (git check-ref-format's rules otherwise).
export function branchProblem(name, prefix = "decision/") {
  const n = String(name ?? "").trim();
  const spec = prefix === "spec/";
  if (!n) return spec ? "Give the branch a name, like spec/gift-refunds." : "Give the branch a name, like decision/gift-code-expiry.";
  if (!n.startsWith(prefix) || n.length <= prefix.length) return spec ? "Keep it under spec/, where herdr-ws-spec commits the spec." : "Keep it under decision/, where herdr-ws-spec commits the decision.";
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
    ? `An agent reads ${replaces}, what is built on it and the code it covers, then writes the replacement as a Proposed decision in ${wsName}'s own folder. It waits for you, even where agents accept their own proposals.`
    : `An agent reads ${replaces}, what is built on it and the code it covers, then writes the replacement as a Proposed decision on a branch of its own. It waits for you, even where agents accept their own proposals.`;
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
// It doesn't's line under the box (state 36): where the person's words go, in askDelivery's words.
// card: the criterion's slice card (none: only recorded); status: the card's column now (herdr-ws-spec
// moves it back to Doing from Review or Done, never further back); agent: its agent's name if known.
// backTo: where herdr-ws-spec would move the card (spec show's slices[].cardBackTo, from the board's own
// columns); undefined (an older answer without it): review or done means Doing.
// tells: false when the card names no agent surely (spec show's slices[].cardTells); parent: { card, to }
// when its parent goes back too (slices[].parentBackTo).
export function handDiffersNote({ n, card = null, status = null, backTo = undefined, tells = undefined, parent = null, agent = null, inSlice = true } = {}) {
  if (!card) return `Recorded as yours: criterion ${n ?? ""} turns to Differs with this sentence, here and in spec show. ${inSlice ? "Its slice has no row on a board card" : "It is in no slice"}, so nobody is sent it.`;
  const who = agent || "its agent";
  const to = backTo !== undefined ? backTo : /^(review|done)$/i.test(String(status ?? "").trim()) ? "Doing" : null;
  // A spec is one card (ADR): the slice's row goes back with the card.
  const back = to ? ` and the slice's row and the card back to ${to}${parent?.card ? ` (with ${parent.card} back to ${parent.to})` : ""}` : "";
  if (tells === false) return `Goes to the spec's card ${card}: a dated line under the card's Notes${back}. No agent can be told for sure, so your words wait on the card for its Start.`;
  return `Goes to the spec's card ${card} and its agent: a dated line under the card's Notes${back}, then typed into ${who}'s prompt once it's free, as Send a message does. If ${who} has ended by then, your words wait on the card for its Start.`;
}
export function askDelivery({ to, card, kind = "decision" }) {
  const who = to || "the agent";
  return card
    ? `Typed into ${who}'s prompt on ${card} once it's free, as Send a message does. If ${who} has ended by then, it goes on the card under Notes.`
    : `Typed into ${who}'s prompt once it's free, as Send a message does. If ${who} has ended by then, nobody is told, and the ${kind === "spec" ? "spec" : "decision"} says so.`;
}

// --- Start a spec ---

// The line under Start a spec's box.
export function startSpecNote({ where, wsName }) {
  return where === "out"
    ? `An agent reads the decisions in force, the documents and the code first, asks you what is still open in its own terminal, then writes one spec with its criteria and slices in ${wsName}'s own folder. Nothing is in force until you accept it.`
    : "An agent reads the decisions in force, the documents and the code first, asks you what is still open in its own terminal, then writes one spec with its criteria and slices on a branch of its own. Nothing is in force until you accept it.";
}
export const specNoBranchLine = (wsName) => `None: ${wsName}'s own folder isn't in git, so the spec is written there with no commit.`;

// A name for a document copied into the documents folder: its own, else with -2, -3 … before the
// extension, the first not in `taken` (names already in the folder, any case on a caseless disk).
export function freeDocName(name, taken) {
  const lower = new Set([...(taken ?? [])].map((n) => String(n).toLowerCase()));
  const has = (n) => lower.has(n.toLowerCase());
  const n = String(name ?? "").trim() || "document";
  if (!has(n)) return n;
  const dot = n.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ""];
  for (let i = 2; i < 1000; i++) if (!has(`${stem}-${i}${ext}`)) return `${stem}-${i}${ext}`;
  return `${stem}-${Date.now()}${ext}`;
}

// A document name that may go into --documents: a path relative to the documents folder, no
// commas (the list's separator), no "..", nothing hidden.
export const okDocName = (n) => typeof n === "string" && n.length > 0 && n.length <= 200 && !/[,\n\r\x00]/.test(n)
  && !n.startsWith("/") && !n.split("/").some((p) => !p || p === ".." || p === "." || p.startsWith("."));

// The commands that make the documents folder and copy one file into it, as [program, args]: the
// system's own (a mod's fs may only write under its app folder). POSIX: mkdir -p, then cp -n (never
// over a file that's there; the caller checks the copy landed). Windows: PowerShell's New-Item and
// Copy-Item, each path in single quotes with ' doubled.
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const PS = (script) => ["powershell", ["-NoProfile", "-NonInteractive", "-Command", script]];
export function mkdirCommand(folder, windows = false) {
  return windows ? PS(`New-Item -ItemType Directory -Force -Path ${psq(folder)} | Out-Null`) : ["mkdir", ["-p", "--", folder]];
}
export function copyCommand(src, dest, windows = false) {
  return windows
    ? PS(`if (Test-Path -LiteralPath ${psq(dest)}) { exit 3 }; Copy-Item -LiteralPath ${psq(src)} -Destination ${psq(dest)} -ErrorAction Stop`)
    : ["cp", ["-n", "--", src, dest]];
}

// + Add's rows: the folder's documents not picked yet, in name order.
export const docChoices = (all, picked) => [...new Set(all ?? [])].filter((n) => okDocName(n) && !(picked ?? []).includes(n)).sort((a, b) => a.localeCompare(b));

// Add documents…'s toast: { title, body, level } for what the copy did.
export function addedToast({ wsName, folder, copied = [], same = [], failed = [] }) {
  const names = (xs) => xs.slice(0, 3).join(", ") + (xs.length > 3 ? ` and ${xs.length - 3} more` : "");
  const n = copied.length;
  const parts = [];
  if (n) parts.push(`${names(copied)}, in ${folder}. Copied, so a later edit to the original doesn't change what a spec quotes.`);
  if (same.length) parts.push(`${names(same)} ${same.length === 1 ? "was" : "were"} there already.`);
  if (failed.length) parts.push(`Couldn't copy ${names(failed.map((f) => f.name))}: ${failed[0].why}`);
  const title = n ? `Added ${n === 1 ? "a document" : `${n} documents`} to ${wsName}` : failed.length ? "Couldn't add the documents" : "Nothing new to add";
  return { title, body: parts.join(" "), level: failed.length && !n ? "error" : failed.length ? "warning" : "success" };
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
// characters as -. A name without any other sign ("修复") gets one made of its sum: without a name of its own it would be the folder of all of them.
export function treeSlug(branch) {
  const s = String(branch), plain = s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (plain || !s) return plain;
  let sum = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) sum = Math.imul(sum ^ s.charCodeAt(i), 0x01000193);
  return `branch-${(sum >>> 0).toString(16).padStart(8, "0")}`;
}

// --- What the spec agent is told ---

const quoted = (text) => String(text).trim().split("\n").map((l) => `> ${l}`).join("\n");
// A quote as one line the agent is told, at most `max` characters.
const oneLine = (s, max = 300) => cutTitle(s, max);

// Where a spec agent works. where: { kind: "repo", repo, path, branch, base, fresh, file } (a
// worktree; fresh: a branch made for this) or { kind: "out", dir, root, file }.
function specWhere(where, wsName) {
  if (where.kind === "repo") return where.fresh
    ? `Where: the repo ${where.repo}. You are in a worktree of it made for this, ${where.path}, on the new branch ${where.branch} from ${where.base}. herdr-ws-spec commits the spec on that branch; main's checkout doesn't change, and main gets the spec through a pull request after the person accepts it.`
    : `Where: the repo ${where.repo}, in the worktree of the spec's own branch ${where.branch}, ${where.path}${where.file ? `; the spec is ${where.file} there` : ""}. herdr-ws-spec commits on that branch; main's checkout doesn't change.`;
  return `Where: out of the repos, in ${wsName}'s own specs folder${where.dir ? ` (${where.dir})` : ""}, which isn't in git: no branch and no commit.${where.file ? ` The spec is ${where.file}.` : ""}`;
}

// Start a spec. documents: names in the documents folder (docsDir). where.kind "repo": a fresh
// spec/<slug> worktree (slug: the branch's tail, so the folder and the branch agree); inRepoFlag:
// the workspace keeps specs out, so spec new needs --in-repo there.
export function specTask({ workspace, wsName, text, documents = [], docsDir = "", where, inRepoFlag = false }) {
  const docs = (documents ?? []).filter(okDocName);
  const repo = where.kind === "repo";
  // The branch's tail as --slug, only when it's one herdr-ws-spec takes (lowercase words and hyphens);
  // otherwise the slug comes from the title.
  const tail = repo ? String(where.branch ?? "").replace(/^spec\//, "") : "";
  const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(tail) && tail.length <= 60 ? tail : "";
  const flags = [`--workspace ${workspace}`, repo ? (inRepoFlag ? "--in-repo" : "") : "--workspace-level",
    slug ? `--slug ${q(slug)}` : "", docs.length ? `--documents ${q(docs.join(","))}` : ""].filter(Boolean).join(" ");
  return [
    `Shape this feature into a spec with the spec skill, for ${wsName}. What the person wants, in their words:\n\n${quoted(text)}`,
    docs.length ? `Documents: ${docs.join(", ")}${docsDir ? ` (in ${docsDir})` : ""}. Quote them word for word where a criterion rests on them.` : "",
    specWhere(where, wsName),
    `Start it with \`herdr-ws-spec spec new ${q("<title>")} ${flags}\`${repo ? ` (in ${where.repo}, on ${where.branch})` : ` (in ${wsName}'s own folder)`}. Ask me the real choices here, in this terminal. When it's written, run \`herdr-ws-spec spec propose <id> --workspace ${workspace}\` and stop: I accept it in Specs.`,
  ].filter(Boolean).join("\n\n");
}

// Recheck with an agent (state 8). spec: { id, title }; gone: [{ criterion, text, doc, missing }]
// (missing: the document isn't there at all).
export function recheckTask({ workspace, wsName, spec, gone = [], where }) {
  if (!okId(spec?.id)) throw new Error(`“${String(spec?.id ?? "").slice(0, 60)}” isn't an id herdr-ws-spec can take.`);
  const lines = (gone ?? []).filter((g) => g && g.text).map((g) => {
    const under = g.criterion != null ? `the quote under criterion ${g.criterion}` : "a quote";
    return g.missing
      ? `${under}, "${oneLine(g.text)}", is from ${g.doc}, which isn't there any more.`
      : `${under}, "${oneLine(g.text)}", is no longer in ${g.doc}.`;
  });
  const first = lines.length === 1
    ? `In the spec ${spec.id} ${cutTitle(spec.title)}, ${lines[0]}`
    : `In the spec ${spec.id} ${cutTitle(spec.title)}, these quotes are no longer found:\n${list(lines.length ? lines : ["(Specs named none: run herdr-ws-spec spec check to see them.)"])}`;
  return [
    first,
    "Read what the document says now. Update the quote, or the criterion if what it asks for changed, and say which in Clarifications.",
    specWhere(where, wsName),
    `Run \`herdr-ws-spec spec propose ${spec.id} --workspace ${workspace}\` and stop. The spec waits for the person again; its cards stay.`,
  ].join("\n\n");
}

// Carry on with an agent… (state 32 with its agent ended): read the spec, go on from Open questions. answered: the
// numbers of the open questions with an `Answer (in Specs, …)` line under them (the person's, saved in Specs): the
// agent writes those into Clarifications first and asks only what is still open.
export function carryOnTask({ workspace, wsName, spec, where, answered = [] }) {
  if (!okId(spec?.id)) throw new Error(`“${String(spec?.id ?? "").slice(0, 60)}” isn't an id herdr-ws-spec can take.`);
  const ns = [...new Set((answered ?? []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b).map((n) => `Q${n}`);
  const qs = ns.length <= 1 ? ns[0] ?? "" : `${ns.slice(0, -1).join(", ")} and ${ns[ns.length - 1]}`;
  return [
    `Carry on shaping the spec ${spec.id} ${cutTitle(spec.title)} for ${wsName} with the spec skill. The agent that started it ended in the middle of the interview.`,
    `Read it first: \`herdr-ws-spec spec show ${spec.id} --workspace ${workspace}\`. What is under Clarifications is settled.`,
    ns.length ? `I answered ${qs} in Specs: the \`Answer (in Specs, <date>)\` line under ${ns.length === 1 ? "that question" : "each of them"} in Open questions is my explicit choice. For each, first write it into \`## Clarifications\` as \`- Q<n>: <question> → <answer> (<letter>) (answered in Specs)\` (a note goes with its answer; a note alone is the answer, in my words: \`(own words)\` in place of the letter), edit the sections it changes, and take the question off \`## Open questions\`. Don't ask me those again.` : "",
    `Its Open questions are what was still waiting: ask me ${ns.length ? "only those with no Answer line" : "those that are still open"} here, in this terminal, as the skill says, and never settle one to its recommendation. Write each answer into the spec at once.`,
    specWhere(where, wsName),
    `When it's written, run \`herdr-ws-spec spec propose ${spec.id} --workspace ${workspace}\` and stop: I accept it in Specs.`,
  ].filter(Boolean).join("\n\n");
}
