// A preset pinned to one Claude model version. No imports but knobs.js, so node can test it.
//
// Claude's aliases (opus, sonnet, haiku, fable) follow the newest version Claude Code knows; a full
// name (claude-opus-5-5) stays on that version for good. The list marks a preset whose command
// names one, and the editor says so under Model with the alias to use instead.
// Only Claude has such names: the other agents' models are full names with nothing that follows.
import { KNOBS, words, programOf, flagValue } from "./knobs.js";

// The alias that follows a full Claude model name: "claude-opus-5-5" -> "opus", with a context
// suffix kept ("claude-opus-5-5[1m]" -> "opus[1m]"). Null for an alias or anything else.
export function latestOf(model) {
  const m = /^claude-(?:(opus|sonnet|haiku|fable)-\d[\w.-]*|\d[\d.-]*-(opus|sonnet|haiku)(?:-[\w.-]+)?)(\[[^\]]*\])?$/.exec(String(model ?? "").trim());
  return m ? (m[1] ?? m[2]) + (m[3] ?? "") : null;
}

// What a preset's command is pinned to: { model, latest }, or null when it isn't pinned.
export function pinnedModel(command) {
  const argv = words(String(command ?? ""));
  if (programOf(argv) !== "claude") return null;
  const model = flagValue(argv, KNOBS.claude.model);
  const latest = latestOf(model);
  return latest ? { model, latest } : null;
}
