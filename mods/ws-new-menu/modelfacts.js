// The + menu's start on a model and effort (an agent's right-click menu, and its Other model…
// dialog), as rules node can test: they import only knobs.js (a byte copy of ws-switcher's).
//
// The models an agent's right-click menu lists: all of a short list (SHORT_LIST, 12, the
// table's aliases, Codex's config and what the agent lists itself), or of a longer one (Pi and
// OpenCode list a hundred or more) the ones started from this menu before, newest first.
// Those are kept in shared "new-menu.models" ({ "pi": ["a/b", …] }), which Herdr keeps across
// restarts: set before the menu closes, so a start that closes it can't lose it.
import { KNOBS, SHORT_LIST, programOf, withKnobs } from "./knobs.js";

export const MODELS = "new-menu.models"; // shared: the models started from the menu, per program
export const RECENT_MAX = 8;

// What a run command's program offers: null when knobs.js has no model flag for it (the menu
// then has no model rows). { program, models, all, long, levels, word }: models is what the
// menu lists, all every model known, long whether the list was cut to the recent ones,
// levels the effort levels ([] for none) and word what the agent calls them.
export function modelChoices(run, { listed = {}, codexModels = [], recent = {} } = {}) {
  const argv = (run ?? []).map(String);
  const program = programOf(argv);
  const k = Object.hasOwn(KNOBS, program) ? KNOBS[program] : null;
  if (!k) return null;
  const all = [...new Set([...k.models, ...(program === "codex" ? codexModels : []), ...(listed[program] ?? [])])];
  const long = all.length > SHORT_LIST;
  const models = long ? (Array.isArray(recent?.[program]) ? recent[program] : []).slice(0, RECENT_MAX) : all;
  return { program, models, all, long, levels: k.effort?.levels ?? [], word: program === "pi" ? "thinking" : "effort" };
}

// The command that starts it on that model and effort ("" or null: the agent's default), each
// agent's way, with what its run command set for either taken out first (knobs.js withKnobs).
export const startArgv = (run, model, effort) => withKnobs((run ?? []).map(String), model || "", effort || "");

// The recent lists with `model` first in `program`'s ({ program: [models] }, newest first, RECENT_MAX each).
export function withRecent(recent, program, model) {
  const all = recent && typeof recent === "object" && !Array.isArray(recent) ? recent : {};
  const list = Array.isArray(all[program]) ? all[program].filter((m) => typeof m === "string" && m && m !== model) : [];
  return { ...all, [program]: [model, ...list].slice(0, RECENT_MAX) };
}
