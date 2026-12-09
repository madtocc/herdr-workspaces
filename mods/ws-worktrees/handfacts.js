// Hand to agent on a Worktrees row whose Update conflicted, as plain data. No imports, so
// `node --test` can read it.
//
// The agent there is told by `hc send` (as the Agents list's Send a message does). With none,
// the workspace's default agent (its board's `agent`) starts the way the board's Start starts
// it: `presetsOf`, `words`, `presetLaunch` and `withTask` below are copies of ws-board's
// (startfacts.js presetsOf; main.js words, presetLaunch, withTask), with what they read from
// Herdr (the launcher setting, the platform) passed in. Change both.

const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// The one message: merge the base in, the files that conflicted, resolve them, commit, don't push.
export function handMessage({ ref, branch, path, files }) {
  const list = (files ?? []).map((f) => `- ${f}`);
  return [
    `Merge ${ref} into ${branch} in this worktree (${path}). Update in Worktrees tried it, found conflicts and took the merge back, so nothing is changed yet.`,
    "The files that conflicted:",
    ...list,
    `Run git merge ${ref}, resolve the conflicts, keeping what each side meant, and commit the merge. Don't push.`,
  ].join("\n");
}

// A terminal whose own shell is back in front with nothing running in it: its agent has ended.
// herdr-core's rule (foreground.rs shell_root): the root process in front, a bare shell with no
// script or command. On macOS and Linux the core then drops the agent's status within half a second
// (so Herdr's agents() drops it too); this catches the moment before, and wherever the core doesn't
// (Windows), as far as the terminal's record says.
const SHELLS = new Set(["sh", "bash", "zsh", "fish", "nu", "dash", "ksh", "tcsh", "pwsh", "powershell", "cmd"]);
export function atShell(t) {
  const fg = t?.foreground;
  if (!fg || fg.pid == null || t.pid == null || Number(fg.pid) !== Number(t.pid)) return false;
  const argv = Array.isArray(fg.argv) ? fg.argv.map(String) : [];
  if (argv.slice(1).some((a) => (!a.startsWith("-") && !a.startsWith("+")) || /^--commands?(=|$)/.test(a) || (a.startsWith("-") && !a.startsWith("--") && a.slice(1).includes("c")))) return false;
  const program = String(fg.name || argv[0] || "");
  return SHELLS.has(program.split(/[\\/]/).pop().replace(/^-/, "").replace(/\.exe$/i, "").toLowerCase()); // "-zsh": a login shell
}

// The agent to tell, among the terminals in the worktree (`here`, terminal records) and Herdr's
// agents: never one whose shell is back in front (atShell); a free one first (not in a turn, not
// asking), then one in a turn (hc send waits for its prompt), then one asking something (hc refuses
// it, and says so). null: none.
export function agentHere(here, agents) {
  const by = new Map((agents ?? []).filter((a) => a?.address != null).map((a) => [String(a.address), a]));
  const rank = (a) => (a.status === "blocked" ? 2 : a.status === "working" ? 1 : 0);
  return (here ?? []).filter((t) => !atShell(t)).map((t) => by.get(String(t?.address))).filter(Boolean).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

// Who a press of Hand to agent goes to. Text is only ever typed into a terminal Herdr lists as an
// agent now (`agents`: their addresses, the ended ones left out), never into a shell, where a line
// of the message could run (zsh's "- scripts/setup.sh" runs that script):
//   { send: address }  the agent in the worktree, else the one an earlier press started (`handed`:
//                      { terminal, at, seen }) once it's an agent
//   { wait: true }     that one is still starting: live, never seen as an agent, started under
//                      HAND_WAIT ago. Nothing is typed; the row says to go to its tab.
//   { start: true }    anything else (seen and gone, older, ended): a new agent, the old one forgotten
export const HAND_WAIT = 60e3;
export function handPlan({ agent = null, handed = null, agents = [], live = [], now = Date.now() }) {
  const listed = new Set((agents ?? []).map(String));
  if (agent?.address != null && listed.has(String(agent.address))) return { send: String(agent.address) };
  if (handed?.terminal != null) {
    const t = String(handed.terminal);
    if (listed.has(t)) return { send: t };
    const d = now - (Number(handed.at) || 0);
    if (!handed.seen && (live ?? []).map(String).includes(t) && d >= 0 && d < HAND_WAIT) return { wait: true };
  }
  return { start: true };
}

// The workspace's default agent: its board's `agent` (boardplan.js boardOf), else claude.
export const defaultAgent = (def) => String((def?.board && typeof def.board === "object" && def.board.agent) || "claude");

// A workspace's presets: its own, then the global ones it doesn't override (startfacts.js).
export function presetsOf(published, id) {
  if (published == null || typeof published !== "object") return null;
  const own = (id && Array.isArray(published.workspaces?.[id]) && published.workspaces[id]) || [];
  const global = Array.isArray(published.global) ? published.global : [];
  return [...own, ...global.filter((g) => !own.some((o) => o?.name === g?.name))].filter((x) => x && !x.error);
}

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

// The first message, for the launcher: as --task (a restart doesn't send it again). Windows: its
// line breaks as U+2028, which herdr-ws-agent turns back. Other commands keep Herdr's task.
export function withTask(argv, task, platform) {
  let i = argv[0] === "env" ? 1 : 0;
  while (argv[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
  if (!task || base(argv[i] ?? "") !== "herdr-ws-agent") return { argv, task };
  const t = platform === "windows" ? String(task).replace(/\r\n?|\n/g, "\u2028") : task;
  return { argv: [...argv.slice(0, i + 1), "--task", t, ...argv.slice(i + 1)], task: "" };
}

// How Herdr starts a preset: { argv, task }. With the launcher, Claude, Codex, Antigravity (agy)
// and Pi get the instructions as system instructions (--instructions) and the task as the first
// message; other agents get both in the first message.
export function presetLaunch(preset, task, launcher) {
  let argv = words(preset.command);
  if (argv[0] === "env") argv = argv.slice(1);
  const assigns = [];
  while (argv[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) assigns.push(argv.shift());
  if (base(argv[0] ?? "") === "herdr-ws-agent") argv = argv.slice(1);
  const agent = base(argv[0] ?? "");
  const system = launcher && (agent === "claude" || agent === "codex" || agent === "agy" || agent === "pi") && Boolean(preset.body);
  // The launcher reads a preset's account: from the file --instructions hands it; a preset with no instructions of
  // its own isn't handed one, so its account goes as --account (an automation's own account still replaces it).
  const pin = launcher && !system && preset.account && (agent === "claude" || agent === "codex" || agent === "agy") ? ["--account", preset.account] : [];
  if (launcher) argv = ["herdr-ws-agent", ...pin, ...(system ? ["--instructions", preset.file] : []), ...argv];
  if (assigns.length) argv = ["env", ...assigns, ...argv];
  const told = preset.body && `You are the "${preset.name}" agent, started from the Herdr agent preset of that name (${preset.file}). Its instructions:\n\n${preset.body}`;
  return { argv, task: system ? task : [told, task].filter(Boolean).join("\n\n") };
}

// What starts the default agent with `text` as its first message: { name, argv, task }.
// `known`: knownAgents() (an agent's own command line when it isn't a preset).
export function startPlan({ def, presets, known, text, launcher, platform }) {
  const name = defaultAgent(def);
  const preset = (presets ?? []).find((p) => p.name === name) ?? null;
  let argv, task;
  if (preset) ({ argv, task } = presetLaunch(preset, text, launcher));
  else { argv = (known ?? []).find((a) => a.key === name)?.run ?? [name]; task = text; }
  return { name, ...withTask(argv, task, platform) };
}
