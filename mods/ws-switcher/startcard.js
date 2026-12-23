// Starting an agent on a card, the board's way: what the agent is told (brief), the preset's command, the card's branch and
// worktree with the repo's setup script, and what the card says from then on. The board (main.js start()) has made its
// cards' starts through this since the assistant's code tasks became cards too (ws-switcher's assistwork.js, which has a byte
// copy, scripts/copies.txt): the two differ only in `launch`, where the agent's terminal is made. No imports of Herdr: the host
// hands over what's its own, so node can test it.
//
//   cardStarter(io) -> { brief, presetLaunch, withTask, worktreeRoot, repoOf, makeWorktree, adrTitles, specsGate, startCard }
//   io: { home, appHome, exec, readTextFile, writeTextFile, isThere(path), platform(): "windows" or another, launcher(): whether
//         herdr-ws-agent is there, knownAgents, presetsFor(ws), specInfo(ws, id) }
import { setUp } from "./treescripts.js";
import { withKnobs } from "./knobs.js";
import { whoStarts, firstMessage } from "./startfacts.js";
import { specGate, skillOk, specLines, cardEndLine } from "./shapefacts.js";
import { boardOf, expandPath, folderPath } from "./boardplan.js";
import { overrideArgv, hasRun, taskBranch } from "./buildfacts.js";
import { agentKey } from "./runonfacts.js";
import { cantBuild } from "./nobuildfacts.js";

const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const slug = (s) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
const label = (c) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]+/g, " ");
// Today's date where you are (toISOString would give UTC's).
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// A shell line as words: quotes and backslashes as sh reads them.
export function words(line) {
  const out = [];
  let cur = null, q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "\\" && i + 1 < line.length && '"\\$`'.includes(line[i + 1])) cur += line[++i];
      else cur += c;
      continue;
    }
    if (/\s/.test(c)) { if (cur !== null) { out.push(cur); cur = null; } continue; }
    cur ??= "";
    if (c === "'" || c === '"') q = c;
    else if (c === "\\" && i + 1 < line.length) cur += line[++i];
    else cur += c;
  }
  if (cur !== null) out.push(cur);
  return out;
}

export function cardStarter({ home, appHome, exec, readTextFile, writeTextFile, isThere, platform, launcher, knownAgents, presetsFor, specInfo }) {
  const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
  const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;

  // How Herdr starts a preset: { argv, task }. With the launcher, Claude, Codex,
  // Antigravity (agy) and Pi get the instructions as system instructions (--instructions)
  // and the task as the first message; other agents get both in the first message,
  // as hc does.
  // The first message, for the launcher: as --task, not last on the command line where
  // Herdr would put it, so a restart brings the agent back without sending it again
  // (bin/herdr-ws-resume). Other commands keep Herdr's task.
  // Windows: herdr-core starts herdr-ws-agent through its .cmd, and cmd can't take a line break in an
  // argument, so the task's line breaks go as U+2028 (LINE SEPARATOR), which herdr-ws-agent turns back.
  function withTask(argv, task) {
    let i = argv[0] === "env" ? 1 : 0;
    while (argv[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
    if (!task || base(argv[i] ?? "") !== "herdr-ws-agent") return { argv, task };
    const t = platform() === "windows" ? String(task).replace(/\r\n?|\n/g, "\u2028") : task;
    return { argv: [...argv.slice(0, i + 1), "--task", t, ...argv.slice(i + 1)], task: "" };
  }

  // run, words (a build's Run on, buildfacts.js overrideArgv): the agent, model and effort in place of the preset's own,
  // and that agent's argv as Herdr starts it.
  function presetLaunch(preset, task, run = null, runWords = null) {
    let argv = words(preset.command);
    // `VAR=x cmd` (or `env VAR=x cmd`): the assignments go first, before the launcher.
    if (argv[0] === "env") argv = argv.slice(1);
    const assigns = [];
    while (argv[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) assigns.push(argv.shift());
    if (base(argv[0] ?? "") === "herdr-ws-agent") argv = argv.slice(1);
    const on = overrideArgv(argv, run, runWords);
    argv = on.argv;
    const agent = base(argv[on.lead] ?? "");
    const through = launcher();
    // Without the launcher, the options it would read aren't words the agent takes.
    if (!through) argv = argv.slice(on.lead);
    const system = through && (agent === "claude" || agent === "codex" || agent === "agy" || agent === "pi") && Boolean(preset.body);
    // The launcher reads a preset's account: from the file --instructions hands it; a preset with no instructions of
    // its own isn't handed one, so its account goes as --account (an automation's own account still replaces it). On
    // another agent than its own (on.same false) the account is another CLI's: it isn't passed, and the launcher leaves
    // the file's account out by the same rule.
    const pin = through && !system && on.same && preset.account && (agent === "claude" || agent === "codex" || agent === "agy") ? ["--account", preset.account] : [];
    if (through) argv = ["herdr-ws-agent", ...pin, ...(system ? ["--instructions", preset.file] : []), ...argv];
    if (assigns.length) argv = ["env", ...assigns, ...argv];
    const told = preset.body && `You are the "${preset.name}" agent, started from the Herdr agent preset of that name (${preset.file}). Its instructions:\n\n${preset.body}`;
    return { argv, task: system ? task : [told, task].filter(Boolean).join("\n\n") };
  }

  // Where Herdr's worktree menu puts new worktrees: `worktrees.directory` in settings.json,
  // else ~/.herdr/worktrees (Herdr 0.1.16).
  async function worktreeRoot() {
    const userHome = home().replace(/\\/g, "/").replace(/\/$/, "");
    const fallback = `${userHome}/.herdr/worktrees`;
    const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
    let dir = "~/.herdr/worktrees";
    if (raw) { try { dir = JSON.parse(raw)?.worktrees?.directory ?? dir; } catch {} }
    if (typeof dir !== "string" || !dir.trim()) return fallback;
    let p = dir.trim().replace(/\\/g, "/");
    if (p === "~" || p.startsWith("~/")) p = userHome + p.slice(1);
    if (!p.startsWith("/") && !/^[A-Za-z]:\//.test(p)) return fallback;
    return p.replace(/\/+$/, "");
  }

  // A repo by its git folder: its main checkout, and the name its worktrees and scripts go by.
  function repoOf(common) {
    const dir = String(common).trim().replace(/\/+$/, "");
    const repo = dir.endsWith("/.git") ? dir.slice(0, -5) : dir;
    // A bare repo hidden beside its worktrees (<project>/.bare) is named after its project (Herdr 0.1.17).
    return { repo, name: base(repo) === ".bare" ? base(repo.slice(0, -6)) : base(repo) };
  }

  // A branch and worktree for the task, where Herdr's worktree menu puts them.
  async function makeWorktree(folder, task) {
    const git = (args) => exec("git", ["-C", folder, ...args], { timeout: 600000 });
    const common = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(() => null);
    if (!common || common.code !== 0) throw new Error(`${tilde(folder)} isn't a git repository. Pick the task's repo first.`);
    const { repo, name } = repoOf(common.stdout);
    const branch = taskBranch(task); // buildfacts.js: the group's first message names the same branch
    const path = `${await worktreeRoot()}/${name}/${slug(branch)}`;
    if (await isThere(path)) return { path, branch, repo, name };
    const exists = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).code === 0;
    const r = await git(exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "git worktree add failed");
    return { path, branch, repo, name };
  }

  // Each decision's title, through herdr-ws-spec (Specs: Decisions): { "api/ADR-0005": "Title" }.
  // Empty when Specs is off, the command isn't there or it fails; brief() then names the ids alone.
  async function adrTitles(workspace, ids) {
    if (!ids?.length) return {};
    const r = await exec(specBin(), ["titles", ...ids, "--workspace", workspace], { timeout: 10000 }).catch(() => null);
    const out = {};
    if (r?.code === 0) for (const l of String(r.stdout).split("\n")) { const [id, title] = l.split("\t"); if (id && title) out[id] = title; }
    return out;
  }

  // Whether Specs is on for a workspace and the package's spec skill is installed (shapefacts.js
  // specGate), from herdr-ws-spec status; the skill's files are read when status doesn't name it.
  // Kept 20 seconds per workspace; `fresh` asks again.
  const gates = {};
  async function specsGate(workspace, fresh = false) {
    const kept = gates[workspace];
    const d = Date.now() - (kept?.at ?? 0);
    if (!fresh && kept && d >= 0 && d < 20000) return kept.gate;
    const r = await exec(specBin(), ["status", "--workspace", workspace, "--json"], { timeout: 10000 }).catch(() => null);
    let st = null;
    try { st = r?.code === 0 ? JSON.parse(String(r.stdout)) : null; } catch {}
    let files = false;
    if (st?.on && !(st.skills && typeof st.skills === "object")) {
      for (const f of [`${home()}/.agents/skills/spec/SKILL.md`, `${home()}/.claude/skills/spec/SKILL.md`]) {
        if (skillOk(await readTextFile(f).catch(() => null))) { files = true; break; }
      }
    }
    const gate = specGate(st, files);
    gates[workspace] = { gate, at: Date.now() };
    return gate;
  }

  // The agent's first message: the task, then what Specs adds (its slice and criteria, or its
  // shape:), then the decisions it builds on, then how to report back.
  function brief(task, b) {
    const adrs = task.adrs ?? [];
    return [
      `${task.id}: ${task.title}`,
      task.body,
      ...specLines({ on: task.specsOn === true, spec: task.spec, slice: task.slice, shape: task.shape, info: task.specInfo, home: home(), rows: task.rows, columns: b.columns, finish: b.finish }),
      adrs.length ? [
        `This task builds on these decisions. Read each with \`herdr-ws-spec show <id>\` before you plan, and follow them:`,
        ...adrs.map((id) => `- ${id}${task.adrTitles?.[id] ? ` ${task.adrTitles[id]}` : ""}`),
      ].join("\n") : "",
      "---",
      // A slice card with Specs on: the two commands keep its card (shapefacts.js cardEndLine), else its own status line.
      cardEndLine({ on: task.specsOn === true, spec: task.spec, slice: task.slice, info: task.specInfo, file: tilde(task.file), start: b.start, finish: b.finish, finishLabel: label(b.finish) }),
      `If you open a pull request for it, add a line "pr: <its URL>" between the --- markers. Herdr then follows it and tells you here when a check fails, a review arrives or it conflicts, so end your turn instead of waiting on its checks.`,
    ].filter(Boolean).join("\n\n");
  }

  // The start of a card: refused, or its agent runs and the card says so. Everything that can be wrong with the card's spec, its
  // agent and its folder comes before the worktree, and that before launch({ folder, tree, argv, first, task }) -> { terminal, tab },
  // which makes the terminal (first: a first message still to be typed there, "" when argv has it; tree: the worktree just
  // made, or null). over: Start with…'s and Build slices…'s picks (startfacts.js). specId: the spec it's of, "" for none.
  // update(task, fields) writes the card's front matter. onStep("tree" | "setup" | "launch" | "card", what): each step, before it.
  async function startCard({ def, task, worktree = false, over = null, specId = "", launch, update, onStep = async () => {} }) {
    const b = boardOf(def);
    // Never on the card of a spec that was withdrawn, declined or deleted, or isn't there, read now: every start comes through here (the card's
    // buttons, Start with…, Build slices…, Specs' own Start, Build and Start again…). A group's plan leaves such a card out.
    const info = specId ? await specInfo(def.id, specId) : null;
    const never = cantBuild(info, task);
    if (never) throw new Error(never.why);
    // A card with its own worktree runs there, unless it's made a new one or Start with… says where.
    const tree = !worktree && !over && task.worktree ? expandPath(task.worktree, home()) : null;
    const own = tree && await isThere(tree).catch(() => false) ? tree : folderPath(def, task.folder, home());
    const who = whoStarts(over, task.agent || b.agent, own);
    const folder = who.folder, name = who.name;
    // The titles of its decisions as they are now (a card loaded earlier may predate a rename).
    if (!over && task.adrs?.length) task.adrTitles = { ...task.adrTitles, ...await adrTitles(def.id, task.adrs) };
    // Specs' lines as they are now: on or off here, and the slice card's spec read again.
    if (!over) {
      task.specsOn = (await specsGate(def.id, true)).on;
      if (task.specsOn && task.spec) task.specInfo = info;
    }
    const text = over ? firstMessage(over.text, task) : brief(task, b);
    const preset = who.preset ? presetsFor(def.id).find((x) => x.name === name) : null;
    let argv, first;
    // A build's Run on (over.run): another agent, model or effort than the pick's own.
    const run = hasRun(over?.run) ? over.run : null;
    if (preset) {
      const known = run?.on ? await knownAgents().catch(() => []) : [];
      ({ argv, task: first } = presetLaunch(preset, text, run, known.find((a) => agentKey(a.key) === run?.on)?.run));
    } else {
      const known = await knownAgents().catch(() => []);
      argv = known.find((a) => a.key === name)?.run ?? [name];
      if (run) argv = withKnobs(argv, run.model, run.effort);
      first = text;
    }
    ({ argv, task: first } = withTask(argv, first));
    let wt = null, extra = {};
    if (worktree) {
      await onStep("tree");
      wt = await makeWorktree(folder, task);
      extra = { worktree: tilde(wt.path), branch: wt.branch };
      await onStep("setup", extra);
      // The repo's setup script (the Worktrees screen's Scripts), once per worktree.
      // If it fails the agent doesn't start; Worktree again tries it again.
      await setUp({ home, readTextFile, writeTextFile, exec }, { ws: def.id, repo: wt.name, path: wt.path, main: wt.repo, branch: wt.branch });
    }
    await onStep("launch", extra);
    const made = await launch({ folder: wt?.path ?? folder, tree: wt, argv, first, task });
    await onStep("card", made);
    await update(task, { status: b.start, terminal: made.terminal ?? null, tab: made.tab ?? null, started: today(), ...extra });
    return made;
  }

  return { brief, presetLaunch, withTask, worktreeRoot, repoOf, makeWorktree, adrTitles, specsGate, startCard };
}
