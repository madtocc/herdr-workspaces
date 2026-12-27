// Which settings folder an agent really gets on the main account: Claude Code and Codex read the one that CLAUDE_CONFIG_DIR
// and CODEX_HOME name, and a start goes through the person's login shell, whose files may set them. This program knows
// neither those nor what the engine was started with. So the engine is asked to run that shell the way a start does
// (agentargv.js) and to say these three: no terminal of it shows anywhere, and nothing else of it is kept.

import os from "node:os";
import { agentArgv } from "../agentargv.js";
import { Wire } from "./wire.js";

const KEPT = 60000;   // ms that an answer counts: the shell's files may be changed at any time
const LONGEST = 5;    // seconds for a shell's own files
const MARK = "__herdr_ws_env__", NAMES = ["HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME"];
// No ' in it: every shell takes it between two of them. "=" in front of what's set, so set to nothing isn't "not set".
const LINE = `exec /bin/sh -c '${`printf "\\n${MARK}%s\\n" ${NAMES.map((n) => `"\${${n}+=}\${${n}-}"`).join(" ")}`}'`;

export class ShellEnv {
  // socket(): the engine's. shell: the person's, for a test.
  constructor({ socket, shell = null, kept = KEPT }) { Object.assign(this, { socket, shell, kept, had: null, asking: null }); }
  // { HOME, CLAUDE_CONFIG_DIR, CODEX_HOME }, each a text or null when it isn't set. null: it can't be told. That's kept as
  // long as an answer: files that hang would hold up everybody who asks. Only without an engine nobody was asked.
  async said() {
    if (this.had && performance.now() - this.had.at < this.kept) return this.had.said;
    this.asking ??= this.ask().catch(() => null).then((said) => { this.had = said === undefined ? null : { at: performance.now(), said }; return said ?? null; }).finally(() => { this.asking = null; });
    return this.asking;
  }
  async ask() {
    const [sh, flags] = agentArgv([], { shell: this.shell ?? os.userInfo().shell, login: true });
    let wire;
    try { wire = await new Wire(this.socket() ?? "").connect(); } catch { return undefined; }
    try {
      const out = await wire.call("machine.exec", { argv: [sh, flags, LINE], cwd: "/", timeout: LONGEST }, (r) => (r?.timed_out === false && r.code === 0 ? Buffer.from(r.stdout, "base64").toString() : ""));
      const values = out.split("\n").filter((l) => l.startsWith(MARK)).map((l) => l.slice(MARK.length)).slice(-NAMES.length);
      return values.length === NAMES.length ? Object.fromEntries(NAMES.map((n, i) => [n, values[i].startsWith("=") ? values[i].slice(1) : null])) : null;
    } finally { wire.close(); }
  }
}
