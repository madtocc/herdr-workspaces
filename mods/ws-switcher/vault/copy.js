// herdr-ws-secret copy <name>: a Standard value onto the clipboard for the person (Secrets' Copy
// value), emptied again after COPY_CLEAR_S when nothing replaced it. Nothing is printed but the
// name and where it went. Only a secret copyRefusal lets through: one any agent could already take
// out by its own rules (run with any command, or HTTP to any host), so this widens nothing.
// It's the person's: run by an agent (knownAgent: its environment or a parent process), it's refused.
// That stops an agent that follows its guide or tries the easy way; one set on the value still has
// `run`, as with any Standard secret (Protected is what keeps a value from agents).
import { fail, withLock } from "./base.js";
import { caller, knownAgent } from "./caller.js";
import { readMeta, standardValue } from "./store.js";
import { noteUse, noteAttempt } from "./use.js";
import { copyText, clearLater } from "./clip.js";
import { validName, isExpired, copyRefusal, COPY_CLEAR_S } from "../vaultfacts.js";
import { parseArgs } from "./ops.js";

// copy's own flags: <name> [--workspace ID | --global] [--json] [--clear-after SECONDS].
export function parseCopyArgs(argv) {
  const rest = [];
  let clearAfter = COPY_CLEAR_S;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--clear-after") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 600) throw fail("usage", "--clear-after is 1 to 600 seconds");
      clearAfter = n;
      continue;
    }
    if (a.startsWith("-") && !["--workspace", "--global", "--json"].includes(a)) throw fail("usage", `copy doesn't know ${a} (herdr-ws-secret --help)`);
    rest.push(a);
    if (a === "--workspace" && i + 1 < argv.length) rest.push(argv[++i]);
  }
  const o = parseArgs(rest);
  o.clearAfter = clearAfter;
  return o;
}

// { entry: { name, scope, tier }, clearAfter, cleared: whether the clearer started }. The rules are
// checked and the value opened and put on the clipboard under the vault's lock, against meta.json as
// it is then: a save in between (a new value held to hosts, Protected) can't slip past the check.
// The usage lines are written after it (noteUse takes the lock itself).
export async function copyEntry({ name, scope, clearAfter = COPY_CLEAR_S, workspace = null, global = false }) {
  if (!validName(name)) throw fail("usage", "a name is 1 to 64 of a-z 0-9 . _ - and starts with a letter or digit");
  const where = scope === "global" ? "every workspace" : scope.slice(3);
  const who = caller({ workspace, global });
  const use = { via: "copy", target: "clipboard", who };
  const agent = knownAgent().agent;
  const r = await withLock(async () => {
    const entry = readMeta().find((x) => x.scope === scope && x.name === name);
    if (!entry) return { error: fail("not_found", `no secret named ${name} in ${where}`) };
    if (agent) return { entry, why: "refused", error: fail("refused", `copy is for the person, not agents (this runs under ${agent}): they use Copy value in Herdr's Secrets. Use the secret with herdr-ws-secret http or run`) };
    const now = Date.now();
    const refusal = copyRefusal(entry, now);
    if (refusal) {
      const kind = entry.tier !== "protected" && isExpired(entry, now) ? "expired" : "refused";
      return { entry, why: kind, error: fail(kind, `${name}: ${refusal}`) };
    }
    try {
      return { entry, copied: copyText(standardValue(entry)) };
    } catch (err) {
      return { entry, why: "failed", error: err };
    }
  });
  if (r.error) {
    if (r.entry) noteAttempt([{ name, entry: r.entry }], { ...use, why: r.why });
    throw r.error;
  }
  const cleared = await clearLater(r.copied, clearAfter);
  await noteUse([{ name, entry: r.entry }], use);
  return { entry: { name: r.entry.name, scope: r.entry.scope, tier: r.entry.tier }, clearAfter, cleared };
}

export function copiedText(name, r) {
  const where = r.entry.scope === "global" ? "every workspace" : r.entry.scope.slice(3);
  return r.cleared
    ? `${name} (${where}): copied to the clipboard, emptied in ${r.clearAfter}s unless something replaces it\n`
    : `${name} (${where}): copied to the clipboard. It couldn't be set to empty itself: clear it when you're done\n`;
}
