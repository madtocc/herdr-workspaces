// What an automation's file says, and which automations a workspace has: one parser and one rule for whoever runs them
// (automations.js) and for the part for phones, which reads the files itself while nobody runs them. How a file is read is handed
// in, and there's no import of Herdr, so Node loads it.

import { parseWhen, describe } from "./when.js";
import { accountValue, accountError } from "./pinfacts.js";
import { splitFront, fieldValue, normCheck, normScript, optionError, onceOf, effectiveTimeout, effectiveNotify, findChainCycle } from "./autofacts.js";
import { addedByOf } from "./runfacts.js";
import { parseSecretEnv } from "./vaultfacts.js";

export const AGENT_NO_CHECK = "secret_env reaches a check or a script, never the agent itself, and this has no check. The agent can use a secret by name instead (herdr-ws-secret http or run: say which in its prompt), or make this a shell automation.";

const yes = (v) => /^(true|yes|on|1)$/i.test(String(v ?? "").trim());
const no = (v) => /^(false|no|off|0)$/i.test(String(v ?? "").trim());

export function parseAutomation(name, file, text, scope = "workspace") {
  const { entries, body } = splitFront(text);
  const get = (k) => fieldValue(entries, k);
  const low = (k) => (get(k) ?? "").trim().toLowerCase() || null;
  const when = get("when") ?? "";
  const trigger = parseWhen(when);
  const mode = low("run") ?? "agent";
  const a = {
    name, file, scope, description: get("description") ?? "", when, trigger, summary: describe(trigger),
    agent: get("agent") || null, model: get("model") || null, effort: get("effort") || null, account: accountValue(get("account")) || null,
    folder: get("folder") || null, check: normCheck(get("check")) || null,
    card: yes(get("card")), keep: yes(get("keep")), remote: yes(get("remote_control")), enabled: !no(get("enabled")), once: onceOf(get("once"), trigger.kind),
    ...(scope === "global" ? { off: (get("off") ?? "").split(",").map((w) => w.trim()).filter(Boolean) } : {}),
    run: mode, shell: mode === "shell" ? low("shell") ?? "bash" : null, terminal: mode === "shell" && yes(get("terminal")),
    timeout: get("timeout")?.trim() || null, notify: low("notify"), missed: low("missed") ?? "run", dedupe: low("dedupe") ?? "changed",
    body: normScript(body),
    // The agent that added it with herdr-ws-run --add (its terminal and when): told when you allow it.
    addedBy: addedByOf(get("added_by"), get("added_at")),
    error: trigger.kind === "error" ? trigger.error : null,
  };
  // A value the runner can't follow is the automation's error, as a `when:` it can't read is.
  a.error ??= ["run", "shell", "timeout", "notify", "missed", "dedupe", "once"].map((k) => optionError(k, get(k))).find(Boolean) ?? accountError(get("account")) ?? null;
  // secret_env: VAR=name pairs (vaultfacts.js); whether Vault has each name is the Runner's to say (vaultIssue).
  const secrets = parseSecretEnv(get("secret_env") ?? "");
  a.secretEnv = secrets.pairs;
  a.error ??= secrets.errors.length ? `secret_env: ${secrets.errors[0]}.` : null;
  // An agent is never handed secrets: on an agent automation they're for its check, so it needs one.
  if (!a.error && mode !== "shell" && a.secretEnv.length && !a.check) a.error = AGENT_NO_CHECK;
  if (!a.error && mode === "shell" && !a.body) a.error = "A shell automation runs its script: put it under the front matter.";
  if (!a.error && mode === "shell" && a.card) a.error = "A shell automation has no agent to give a card to: take out card: true.";
  a.timeoutMs = effectiveTimeout(a);
  a.notifyLevel = effectiveNotify(a);
  return a;
}

// What would run, as one text: another one once anything of that is another. A phone signs the sum of it (phone/autoruns.js seenSum).
const RUNS = ["scope", "name", "run", "shell", "terminal", "agent", "model", "effort", "account", "folder", "check", "body", "timeout", "card", "keep", "remote"];
export const runsAs = (a) => JSON.stringify([...RUNS.map((k) => a[k] ?? null), (a.secretEnv ?? []).map((p) => [p.env, p.name])]);

// Automations that wait on each other in a loop (`when: automation done <name>`) get it as their error.
export function chainErrors(autos) {
  for (const a of autos) {
    if (a.error || a.trigger.kind !== "chain") continue;
    const loop = findChainCycle(autos, a.name);
    if (loop) a.error = `A loop: ${loop.join(" → ")}. Each would start the next for ever, so none of them runs.`;
  }
  return autos;
}

// The automations in a folder, by name. from: { readdir(folder), read(file) }: read gives null for one that isn't there.
export async function loadAutomations({ readdir, read }, at, scope) {
  let names = [];
  try { names = (await readdir(at)).filter((n) => n.endsWith(".md") && !n.startsWith(".")).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    const text = await read(`${at}/${n}`);
    if (text !== null) out.push(parseAutomation(n.slice(0, -3), `${at}/${n}`, text, scope));
  }
  return out;
}

// What one workspace has: its own, then those for every workspace that it has none of the same name for. A copy each: on here
// unless its file is off, or names this workspace in `off:`.
export const withGlobals = (own, globals, ws) => [...own, ...globals.filter((g) => !own.some((o) => o.name === g.name))
  .map((g) => ({ ...g, everywhere: g.enabled, enabled: g.enabled && !g.off.includes(ws) }))];

// A folder as an automation names it: from the workspace's root, from ~ or from /; none is the root.
export function expandIn(home, p) {
  const s = String(p ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home : s.startsWith("~/") ? home + s.slice(1) : s;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}
export function folderIn(home, def, folder) {
  if (!folder) return def.root;
  const e = expandIn(home, folder);
  return e.startsWith("/") ? e : `${def.root}/${e}`;
}
