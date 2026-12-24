// Runs one of the package's readers with Node (History's scan.js; an always-on agent's page asks it what the agents it started
// cost): from the app's own PATH, else through your shell, as agents start (its PATH is where a version manager puts node).
import { exec } from "./posix.js";

let nodeBin = null; // where Node was found last, so the search runs once
export async function node(args) {
  const opts = { timeout: 90000 };
  const missing = (r) => !r || r.code === 127;
  if (nodeBin) {
    const r = await exec(nodeBin, args, opts).catch(() => null);
    if (!missing(r)) return r;
    nodeBin = null;
  }
  const direct = await exec("node", args, opts).catch(() => null);
  if (!missing(direct)) return direct;
  // Not on the app's PATH (an app started from the Dock gets a bare one): where the
  // person's own shell finds it, a login shell first, then an interactive one (nvm's
  // installer sets it up in .zshrc). Only the path is taken from the shell's output,
  // so whatever else an interactive shell prints can't get into what's read.
  for (const flags of ["-lc", "-lic"]) {
    const found = await exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" "$1" "command -v node"', "sh", flags], { timeout: 15000 }).catch(() => null);
    const bin = String(found?.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).pop();
    if (!bin) continue;
    const r = await exec(bin, args, opts).catch(() => null);
    if (!missing(r)) { nodeBin = bin; return r; }
  }
  return { code: 127, stdout: "", stderr: "node not found" };
}
