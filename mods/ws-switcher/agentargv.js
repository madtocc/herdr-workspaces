// An agent with its first message, in the person's shell, which stays when the agent exits: as Herdr starts one. Both
// owners of a start use it: the background runner's automations (runner/main.js) and the assistant's tasks
// (assistwork.js). No imports, so node can test it.
//   shell: the person's ($SHELL). login: a login shell, as a Mac's terminals are.
//   exit: say how the agent ended on a line of its own, "[herdr-exit:N]", since the shell that stays hides it (exitOf).
//   stays: false for a terminal that ends with its agent, with the same code. The last step is a plain /bin/sh, because a login shell that ends
//     by itself reads a file of the home folder's.
const SHELLS = ["sh", "bash", "zsh", "dash", "ksh", "fish"];
export function agentArgv(cmd, { shell, login = false, exit = false, stays = true } = {}) {
  const sh = shell || "/bin/sh", name = sh.split(/[\\/]/).pop(), say = 'printf "\\n[herdr-exit:%s]\\n"', ends = `exec /bin/sh -c '${exit ? `${say} "$1"; ` : ""}exit "$1"' sh`;
  if (!stays) return [...(SHELLS.includes(name) ? [sh, login ? "-lic" : "-ic"] : ["/bin/sh", "-c"]), name === "fish" ? `command $argv[2..]; ${ends} $status` : `"$@"; ${ends} "$?"`, sh, ...cmd];
  if (!SHELLS.includes(name)) return ["/bin/sh", "-c", `"$@"; ${exit ? `${say} "$?"; ` : ""}exec "$0" -i`, sh, ...cmd];
  const stay = login ? "-li" : "-i";
  return [sh, login ? "-lic" : "-ic", name === "fish" ? `command $argv[2..]; ${exit ? `${say} $status; ` : ""}exec $argv[1] ${stay}` : `"$@"; ${exit ? `${say} "$?"; ` : ""}exec "$0" ${stay}`, sh, ...cmd];
}
const EXIT_LINE = /^\[herdr-exit:(\d+)\]\s*$/;
// How the agent of a terminal's screen ended: its exit code, or null while there's no such line. The last one counts.
export function exitOf(screen) {
  for (const l of String(screen ?? "").replace(/\r/g, "").split("\n").reverse()) { const m = EXIT_LINE.exec(l); if (m) return Number(m[1]); }
  return null;
}
// What was on the screen before that line, and before the shell's own prompt under it.
export function beforeExit(screen) {
  const rows = String(screen ?? "").replace(/\r/g, "").split("\n"), at = rows.findLastIndex((l) => EXIT_LINE.test(l));
  return (at < 0 ? rows : rows.slice(0, at)).join("\n").trim();
}
