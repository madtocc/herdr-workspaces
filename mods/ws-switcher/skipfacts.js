// The + menu's "Start and skip permissions" and herdr-ws-agent --skip-permissions, as rules with no
// imports so node can test them (ws-switcher/skipfacts.js is a byte copy, which the launcher runs).
//
// Each agent's own flag for running without asking, by the program its run command starts,
// as that program's --help names it (checked 2026-12-14: Claude Code, Codex, Antigravity,
// Grok 1.0, OpenCode 1.18, Gemini 0.22). An agent that isn't here gets no item: Pi never
// asks, and a guessed flag would stop the others from starting.
//   flag    what's added, right after the program's word
//   same    other spellings of it: a command with one skips already
//   drops   flags that say the opposite, which the agent may refuse beside it: "=" takes a value
//   says    the tooltip's first line
const SKIPS = {
  claude: { flag: "--dangerously-skip-permissions", drops: ["--permission-mode="], says: "Never asks before it acts" },
  codex: {
    flag: "--dangerously-bypass-approvals-and-sandbox", same: ["--yolo"],
    drops: ["-a=", "--ask-for-approval=", "-s=", "--sandbox=", "--approve-for-me"], says: "Never asks, and runs without a sandbox",
  },
  agy: { flag: "--dangerously-skip-permissions", drops: ["--mode="], says: "Never asks before it acts" },
  grok: { flag: "--always-approve", drops: ["--permission-mode="], says: "Never asks before it acts" },
  opencode: { flag: "--auto", says: "Never asks; what you denied stays denied" },
  gemini: { flag: "--yolo", same: ["-y"], drops: ["--approval-mode="], says: "Never asks before it acts" },
};

const base = (p) => String(p ?? "").split(/[\\/]/).pop().replace(/\.(cmd|exe)$/i, "");
// The launcher's own options before the agent, each with a value, and its one without
// (herdr-ws-agent --skip-permissions adds the flag below itself, by skipStart).
const LAUNCHER_TAKES = ["--account", "--remote", "--model", "--effort", "--instructions", "--task", "--task-file"];
const LAUNCHER_SKIP = "--skip-permissions";

// Where a run command's program word is: past `env`, VAR=x, and herdr-ws-agent with its options.
export function programAt(argv) {
  let i = argv[0] === "env" ? 1 : 0;
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i] ?? "")) i++;
  if (base(argv[i]) === "herdr-ws-agent") {
    i++;
    while (LAUNCHER_TAKES.includes(argv[i]) || argv[i] === LAUNCHER_SKIP) i += argv[i] === LAUNCHER_SKIP ? 1 : 2;
  }
  return i;
}

// Whether this has a flag for the run command's program (Pi has none: it never asks).
export function skipKnown(run) {
  const argv = (run ?? []).map(String);
  return Object.hasOwn(SKIPS, base(argv[programAt(argv)]));
}

// How to start an agent so it doesn't ask: { argv, flag, tip }, from its run command. Null when
// it has no such flag here, or its command skips permissions already (a plain click does it).
export function skipStart(run) {
  const argv = (run ?? []).map(String);
  const at = programAt(argv);
  const program = base(argv[at]);
  const s = Object.hasOwn(SKIPS, program) ? SKIPS[program] : null;
  if (!s) return null;
  const args = argv.slice(at + 1);
  if (argv.slice(0, at).includes(LAUNCHER_SKIP)) return null;
  if (args.some((w) => w === s.flag || (s.same ?? []).includes(w))) return null;
  const kept = [];
  for (let i = 0; i < args.length; i++) {
    const d = (s.drops ?? []).find((x) => args[i] === x.replace(/=$/, "") || (x.startsWith("--") && x.endsWith("=") && args[i].startsWith(x)));
    if (!d) kept.push(args[i]);
    else if (d.endsWith("=") && !args[i].includes("=")) i++; // its value is the next word
  }
  return { argv: [...argv.slice(0, at + 1), s.flag, ...kept], flag: s.flag, tip: `${s.says}\n${s.flag}` };
}
