// A preset (agents/NAME.md, templates/NAME.md) as a start needs it: what its file says, and the command and first message it
// becomes. defs.js hands them on with what Herdr's window says; the phone's worker (plain Node) calls them itself, so
// nothing here imports from "herdr".

import { words } from "./knobs.js";
export { words }; // a shell line as words: quotes and backslashes as sh reads them

const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();

export function parsePreset(name, file, text, scope) {
  const t = text.replace(/\r\n/g, "\n");
  const end = t.startsWith("---\n") ? t.indexOf("\n---", 3) : -1;
  if (end < 0) return { name, file, scope, description: "", command: "", body: "", error: "no front matter (start the file with ---)" };
  const fields = {};
  for (const line of t.slice(4, end).split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const body = t.slice(end + 4).replace(/^\n/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  // account: the account its Claude, Codex or Antigravity starts on (Settings > Accounts' id); the launcher
  // reads it from the file it's handed with --instructions, and an automation's own account: wins over it.
  const account = fields.account && fields.account !== "default" ? fields.account : "";
  return { name, file, scope, description: fields.description ?? "", command: fields.command ?? "", account, body, error: fields.command ? null : "no command" };
}

// How Herdr starts a preset: { argv, task }. With the launcher, Claude, Codex,
// Antigravity (agy) and Pi get the instructions as system instructions (--instructions)
// and the task as the first message; other agents get both in the first message,
// as hc does. launcher: whether herdr-ws-agent is there.
export function presetLaunch(preset, task, { launcher = false } = {}) {
  let argv = words(preset.command);
  // `VAR=x cmd` (or `env VAR=x cmd`): the assignments go first, before the launcher.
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

// The first message, for the launcher: as --task, not last on the command line where
// Herdr would put it, so a restart brings the agent back without sending it again
// (bin/herdr-ws-resume). Other commands keep Herdr's task.
// Windows: herdr-core starts herdr-ws-agent through its .cmd, and cmd can't take a line break in an
// argument, so the task's line breaks go as U+2028 (LINE SEPARATOR), which herdr-ws-agent turns back.
export function withTask(argv, task, { platform } = {}) {
  let i = argv[0] === "env" ? 1 : 0;
  while (argv[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
  if (!task || base(argv[i] ?? "") !== "herdr-ws-agent") return { argv, task };
  const t = platform === "windows" ? String(task).replace(/\r\n?|\n/g, "\u2028") : task;
  return { argv: [...argv.slice(0, i + 1), "--task", t, ...argv.slice(i + 1)], task: "" };
}
