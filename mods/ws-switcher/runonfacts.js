// runonfacts.js: what a build's agent runs on, beside who builds ("build" in ~/.herdr/settings.jsonc, and
// "agents": { "build": … } in a workspace's decisions block): { on, model, effort }, each null for Default.
// - on: the agent a preset runs on in place of its own (one of RUN_AGENTS). A raw agent has none: it is the agent.
// - model, effort: in place of the preset's own, or of a raw agent's own.
// herdr-ws-spec (specfacts.js), the board's start dialog and Specs' gear (buildfacts.js) read a saved one by this one
// rule. The same file is in mods/ws-switcher, mods/ws-board and mods/ws-specs, because mods can't import across
// folders: change all three (scripts/copies.txt). It imports knobs.js only, so `node` can test it.

import { KNOBS } from "./knobs.js";

// The agents that take a preset's instructions as system instructions (herdr-ws-agent --instructions), and their names.
export const RUN_AGENTS = ["claude", "codex", "agy", "pi"];
export const RUN_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi" };
export const RUN_KEYS = ["on", "model", "effort"];
export const NO_RUN = { on: null, model: null, effort: null };
// Whether anything is picked over Default.
export const hasRun = (run) => Boolean(run && (run.on || run.model || run.effort));
// Herdr's key for Antigravity is "antigravity"; knobs.js and the picks say agy.
export const agentKey = (key) => (key === "antigravity" ? "agy" : key);

// A model's name: a letter or digit first (never read as a flag), at most 120 characters, as the other pickers take it.
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,119}$/;
export const okRunModel = (m) => typeof m === "string" && MODEL.test(m);

// A saved { on, model, effort } (an entry without them is Default). kind, name: who builds ("preset" or "agent");
// own: the agent the preset's command runs, when it's known. { run }, with bad (words after "the pick") and Default as
// the run when one of the three can't be used.
export function readRun(v, { kind, name, own = null } = {}) {
  const on = v?.on ?? null, model = v?.model ?? null, effort = v?.effort ?? null;
  const bad = (words) => ({ run: { ...NO_RUN }, bad: words });
  if (on !== null && kind === "agent") return bad(`names an agent to run on (${JSON.stringify(on)}) beside the agent ${name}: only a preset can run on another agent`);
  if (on !== null && !RUN_AGENTS.includes(on)) return bad(`names the agent ${JSON.stringify(on)} to run on, not one of ${RUN_AGENTS.join(", ")}`);
  if (model !== null && !okRunModel(model)) return bad(`has a model ${JSON.stringify(model)} that isn't a model's name`);
  const cli = kind === "agent" ? agentKey(name) : on ?? own;
  // A raw agent knobs.js has no flags for (Cursor): nothing could be handed to it.
  if (kind === "agent" && !KNOBS[cli] && (model !== null || effort !== null)) return bad(`has ${model !== null ? "a model" : "an effort"} for ${name}, which takes none from here`);
  if (effort !== null) {
    // The preset's own agent isn't always known (herdr-ws-spec): any agent's level then.
    const levels = cli ? KNOBS[cli]?.effort?.levels ?? [] : [...new Set(RUN_AGENTS.flatMap((a) => KNOBS[a]?.effort?.levels ?? []))];
    const whose = cli ? `${RUN_NAMES[cli] ?? cli}'s` : "the agents'";
    if (!levels.length) return bad(`has the effort ${JSON.stringify(effort)}, but ${RUN_NAMES[cli] ?? cli} takes no effort`);
    if (!levels.includes(effort)) return bad(`has the effort ${JSON.stringify(effort)}, not one of ${whose} levels (${levels.join(", ")})`);
  }
  return { run: { on, model, effort } };
}

// A run in words: "Antigravity · gemini-4-neon · high", "" for Default.
export const runWords = (run) => (run ? [run.on ? RUN_NAMES[run.on] ?? run.on : null, run.model, run.effort].filter(Boolean).join(" · ") : "");
