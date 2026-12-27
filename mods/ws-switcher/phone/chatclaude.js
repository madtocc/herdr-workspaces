// One line of the file Claude Code keeps of a conversation, as events. chatrows.js makes the rows of them.
//
//   const reader = newReader({ side, by, isSecretName, mask }); one for each file; side: a sub-agent's own, by: who began it
//   reader.eventsOf(kindOf(line), line, pos)                a list, [] for nothing. It never throws
//   reader.odd, reader.unknown, reader.threw                lines that can't be read, kinds nobody knows, lines we failed on
//
// Claude Code says nowhere what its file holds, and changes it often. So all that is known of it stands here, seen with
// 2.1.293 to 2.1.354, and what isn't known is counted or gives an event `odd`, never silence.
// - The order of the file is the order of the conversation. A line's parent is only passed on.
// - A message that a working agent took in is no user line: it stands as an attachment of the kind queued_command.
// - "human" only means that it came in through the box. Other agents' messages are pasted into it as well, and what a
//   program was started with (`claude "…"`) is "human" and "typed" too. So of the first message only who started it says whose.
// - An event has whole texts and never a word of what the agent thought. A step's line never holds an output.
// - What's cut out of a path, a command or a tool's name has its dots before (hide). What's whole gets them on its way out.
// Pure: no files, no clock.

import { base, boxed, cut, hide, hostOf, lineOf, locksIn, modelName, nameIn, picOf, program, prompt, sizeOf, starterOf, stepLine } from "./chatwords.js";

const FILES = 20;      // changed files that a step names
const HEAD = 700;      // bytes in which a line says what it is

// ---------------------------------------------------------------- what kind of line it is
const upTo = (h, from) => h.slice(from, h.indexOf('"', from));
export function kindOf(line) {
  const h = line.toString("latin1", 0, Math.min(line.length, HEAD));
  if (h.startsWith('{"type":"')) return upTo(h, 9);
  if (h.startsWith('{"parentUuid"')) {
    if (h.includes('"message":{"model":"')) return "assistant";
    const a = h.indexOf('"attachment":{"type":"');
    if (a >= 0) return "attachment/" + upTo(h, a + 22);
    if (h.includes('"type":"user"')) return "user";
    const s = h.indexOf('"type":"system","subtype":"');
    if (s >= 0) return "system/" + upTo(h, s + 27);
    if (h.includes('"type":"assistant"')) return "assistant";
  }
  // Written in another order than all we know: slower, but right.
  try {
    const o = JSON.parse(line.toString("utf8"));
    if (typeof o?.type !== "string") return "?";
    const more = o.type === "system" ? o.subtype : o.type === "attachment" ? o.attachment?.type : null;
    return more ? `${o.type}/${more}` : o.type;
  } catch { return "?"; }
}

// Kinds that are known and say nothing of the conversation. Any other is counted, and one with a place in the tree is a row.
const BOOKS = new Set(("agent-name agent-setting ai-title api-request api-request-blob api-request-route api-request-shape atis-latch attribution-snapshot bridge-session call-started content-replacement cost-state custom-title "
  + "data-flow-incomplete data-flow-records declined-call file-history-delta file-history-snapshot fork-context-ref last-prompt mode permission-mode pr-link relocated session-owner summary tag tools-used worktree-state").split(" "));
const ASIDE = new Set(("system/api_error system/away_summary system/bridge_status system/informational system/model_refusal_fallback system/scheduled_task_fire system/stop_hook_summary system/turn_duration "
  + "agent_listing_delta already_read_file at_mention_reference auto_mode auto_mode_exit auto_mode_rules batching_reminder_sent command_permissions compact_file_reference credential_org critical_system_reminder date date_change "
  + "deferred_tools_delta deferred_tools_record diagnostics directory dynamic_skill edited_text_file environment file hook_additional_context hook_blocking_error hook_cancelled hook_non_blocking_error hook_permission_decision hook_success hook_system_message inlined_image_paths instructions invoked_skills max_turns_reached "
  + "mcp_instructions_delta model nested_memory output_style output_style_instructions plan_mode plan_mode_exit prompt_snapshot read_truncation_notice remote_session_change session_context session_cron_carry silent_turn_reminder structured_output "
  + "skill_listing skill_mention task_reminder task_status thinking_drop total_tokens_reminder ultra_effort_enter ultra_effort_exit").split(" ").map((k) => (k.startsWith("system/") ? k : "attachment/" + k)));
// The kind in the file's own word.
const bare = (kind) => kind.replace(/^(system|attachment)\//, "");

// Where a line stands in the tree, without reading the rest of it. Inside a text the quotes would have a \ before them.
function placed(line) {
  const u = line.indexOf('"uuid":"'), p = /^\{"parentUuid":"([^"]+)"/.exec(line.toString("latin1", 0, 80));
  return u < 0 ? null : { uuid: line.toString("latin1", u + 8, line.indexOf(34, u + 8)), parent: p?.[1] ?? null };
}

// ---------------------------------------------------------------- texts and pictures of a message
const list = (c) => (Array.isArray(c) ? c : typeof c === "string" ? [{ type: "text", text: c }] : []);
const wordsOf = (c) => list(c).filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
// n: how many pictures the line has before these.
function picturesOf(c, pos, n = 0, size = null) {
  const pics = list(c).filter((b) => b?.type === "image");
  return pics.map((b, i) => {
    const data = typeof b.source?.data === "string" ? b.source.data : "";
    return picOf(pos, n + i, b.source?.media_type ?? null, data, pics.length === 1 && size ? size : sizeOf(data));
  });
}

// ---------------------------------------------------------------- whose words
// What stands in the first <tag …>, or null when it isn't there or never ends.
function tagged(s, tag) {
  const open = new RegExp(`<${tag}(?=[\\s>])`).exec(s), from = open ? s.indexOf(">", open.index) + 1 : 0, to = from ? s.indexOf(`</${tag}>`, from) : -1;
  return to < 0 ? null : s.slice(from, to).trim();
}
const attr = (s, name) => new RegExp(`^[^>]*?\\s${name}="([^"]*)"`).exec(s)?.[1] ?? null;
const STATE = { completed: "finished", failed: "failed", killed: "stopped", stopped: "stopped", cancelled: "stopped" };

// What ended in the background, `Background command "Dev server" completed (exit code 0)`, on one line. A command without a
// name of its own stands there whole, with every line of its script, and with its signs written as HTML does.
const NAMED = 80; // characters of it at most
const SIGNS = { lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", amp: "&" };
function summaryOf(text, mask) {
  const s = hide(text.replace(/&(lt|gt|quot|#39|apos|amp);/g, (_, k) => SIGNS[k]), mask), [, before, name, after] = /^([^"\n]*")([\s\S]*)("[^"]*)$/.exec(s) ?? [null, "", s, ""];
  const lines = name.split("\n").filter((l) => l.trim()), first = cut(lines[0] ?? "", NAMED);
  return before + first + (lines.length > 1 && !first.endsWith("…") ? " …" : "") + (before && `"${after.slice(1).replace(/\s+/g, " ").slice(0, NAMED)}`);
}
// Something in the background ended, or a watcher has news of it.
function noticeOf(s, mask) {
  const at = s.search(/<(?:result|event)>/), head = at < 0 ? s : s.slice(0, at), n = (tag) => { const m = new RegExp(`<${tag}>(\\d+)</${tag}>`).exec(s.slice(s.lastIndexOf("<usage>") >>> 0)); return m ? Number(m[1]) : null; };
  return { e: "told", call: tagged(head, "tool-use-id"), task: tagged(head, "task-id"), state: STATE[tagged(head, "status")] ?? null, line: summaryOf(tagged(head, "summary") ?? "", mask), text: tagged(s, "event"), mid: false, row: null, uses: { ms: n("duration_ms"), steps: n("tool_uses"), tokens: n("subagent_tokens") } };
}

// Tags that Claude Code and its desktop app put around their own prompts.
const PROGRAMS = new Set(["ci-monitor-event", "create-pr-command", "fork-boilerplate", "side-sessions-event", "wake"]);

const NAME = /^[\w-]{1,100}$/;
// A message that isn't a step's result: events, [] when it's nothing for a reader. first: of the conversation's first one,
// whose it is (starterOf). typed: Claude Code says that it came from the keyboard.
function told(content, { origin = null, meta = false, side = false, first = null, typed = false, session = null, mask = () => [] }) {
  const raw = wordsOf(content), kind = origin?.kind ?? null, s = raw.replace(/^(\s*<system-reminder>[\s\S]*?<\/system-reminder>)+/, "").trimStart(), tag = /^<([a-z][\w-]*)[\s>]/.exec(s)?.[1] ?? null;
  if (kind === "peer" || tag === "agent-message" || tag === "cross-session-message") {
    const box = /<(agent-message|cross-session-message)[\s>]/.exec(s), sub = !!origin?.senderTaskId || box?.[1] === "agent-message";
    const name = origin?.name ?? (box ? attr(s.slice(box.index), "from-name") ?? attr(s.slice(box.index), "from") : null);
    return [prompt(sub ? "agent" : "session", ((box && tagged(s.slice(box.index), box[1])) || origin?.body || raw).trim(), { name: name || null, conv: session && NAME.test(origin?.senderTaskId ?? "") ? `claude:${session}/agent-${origin.senderTaskId}` : null })];
  }
  if (meta && (!kind || ["human", "plugin", "task-notification"].includes(kind))) return [];
  if (/^\[Request interrupted by user/.test(s)) return [{ e: "stop", why: "person", line: null }];
  if (tag === "task-notification") return [noticeOf(s, mask)];
  if (tag === "scheduled-task") return [prompt("automation", tagged(s, tag) ?? raw.trim(), { name: attr(s, "name") })];
  if (tag === "command-name" || tag === "command-message") {
    const line = `${tagged(s, "command-name") ?? ""} ${tagged(s, "command-args") ?? ""}`.trim();
    // Claude Code did it itself, or it's a skill that goes to the agent, with the words behind it.
    return kind === null ? [{ e: "note", what: "command", line }] : [kind !== "human" ? prompt("program", line) : first ? prompt(first.by, line, { name: first.name, sure: first.sure }) : prompt("me", line)];
  }
  if (tag === "bash-input") return [{ e: "note", what: "command", line: `! ${tagged(s, tag) ?? ""}`.trim() }];
  if (/^<(local-command-(stdout|stderr|caveat)|bash-(stdout|stderr))>/.test(s)) return [];
  if (kind === "coordinator") return boxed(raw, { by: "agent", mask }); // To a sub-agent, from the one above it.
  if (PROGRAMS.has(tag)) {
    // What stands behind it isn't the program's: a forked helper's task comes from the agent that sent it.
    const inner = tagged(s, tag), rest = inner === null ? "" : s.slice(s.indexOf(`</${tag}>`) + tag.length + 3).trim();
    return [prompt("program", inner ?? s.trim()), ...(rest ? boxed(rest, { by: side ? "agent" : "unknown", mask }) : [])];
  }
  if (kind && kind !== "human") return s.trim() ? [prompt(["task-notification", "plugin", "auto-continuation"].includes(kind) ? "program" : "unknown", s.trim())] : [];
  // In a sub-agent's file what nobody marked comes from the agent above it.
  if (side && !first && kind !== "human") return boxed(raw, { by: "agent", mask });
  return boxed(raw, first ? { ...first, typed: first.typed || typed, mask } : { by: "me", sure: kind === "human", typed, mask });
}

// ---------------------------------------------------------------- steps
const rows = (v) => (Array.isArray(v) ? v : []);
const patched = (hunks) => { let plus = 0, minus = 0; for (const h of rows(hunks)) for (const l of rows(h?.lines)) { if (l[0] === "+") plus++; else if (l[0] === "-") minus++; } return { plus, minus }; };
const linesIn = (s) => { s = String(s ?? ""); return s ? s.split("\n").length - (s.endsWith("\n") ? 1 : 0) : 0; };
const plain = (s) => String(s ?? "").replace(/^(claude_ai_|plugin_)/, "").replace(/[_-]+/g, " ").trim();

const BIG = { AskUserQuestion: "question", ExitPlanMode: "plan", Agent: "agent", Task: "agent", Workflow: "agent", SendUserFile: "file" };
const FILED = { Read: "read", NotebookRead: "read", Edit: "edit", MultiEdit: "edit", NotebookEdit: "edit", Write: "write" };

const str = (v) => (typeof v === "string" ? v : "");
// The file a file tool was given, and what to write there. Claude sometimes names them otherwise, and the tool takes it.
export const fileIn = (input) => str(input.file_path) || str(input.notebook_path) || str(input.path);
export const textIn = (input) => [input.content, input.file_content, input.file_text].find((v) => typeof v === "string") ?? null;
const pretty = (x) => (Object.keys(x).length ? JSON.stringify(x, null, 2) : "");
export const RUNS = /^(bash|powershell|monitor)$/i;
// What was asked of a tool that isn't one for a single file, whole, as a tap shows it (chatclaudeopen.js).
export function ranOf(tool, input) {
  if (RUNS.test(tool)) return str(input.command);
  const { description, prompt, query, url, message, path, ...rest } = input;
  if (tool === "Grep" || tool === "Glob" || tool === "LS") return Object.keys(rest).length === 1 ? str(rest.pattern) || pretty(rest) : pretty(rest);
  if (tool === "Agent" || tool === "Task") return str(prompt);
  if (tool === "WebSearch") return str(query);
  if (tool === "WebFetch") return [url, prompt].filter(Boolean).map(String).join("\n");
  if (tool === "SendMessage") return str(message) || pretty(input);
  if (tool === "Skill") return [input.skill, input.args].filter(Boolean).map(String).join(" ");
  return pretty(input);
}

// Where Claude Code itself left something out.
const LEFT_OUT = /\.\.\. ?\[?\d[\d,]* (?:lines|characters|chars|bytes) (?:truncated|omitted)/;
const KEPT_AWAY = /^<persisted-output>\n?[\s\S]*?\n\nPreview \([^)\n]*\):\n([\s\S]*?)(?:\n?\.\.\.)?\n?(?:<\/persisted-output>[\s\S]*)?$/;

// What came back, and whether that's all of it. A command's own two outputs are often longer than what Claude got to read.
export function outOf(tool, res, text) {
  if (!RUNS.test(tool)) res = { persistedOutputPath: res.persistedOutputPath, persistedOutputSize: res.persistedOutputSize };
  const own = [res.stdout, res.stderr].filter((s) => typeof s === "string" && s).join("\n"), away = KEPT_AWAY.exec(text), told = away ? away[1] : text;
  const out = own.trim().length > told.trim().length ? own : told;
  return { out, kept: res.persistedOutputPath || away ? Buffer.byteLength(out) >= (Number(res.persistedOutputSize) || Infinity) : !LEFT_OUT.test(out) };
}

function stepOf(tool, input, folder, isSecret, mask) {
  const about = typeof input.description === "string" ? input.description : "";
  const step = (what, text, more) => { const { line, masked } = stepLine(what, text, folder, mask); return { step: { what, line, files: [], filesMore: 0, ...(masked ? { masked } : {}), ...more }, paths: [] }; };
  const shown = (s) => hide(s, mask);
  // names: of locked files it was given beside what `ran` shows.
  const locked = (what, text, names = [], more = {}) => { const all = [...new Set([...names.map((v) => base(shown(v))), ...locksIn(what, { ran: ranOf(tool, input), about }, isSecret, mask).map(base)])]; return { ...step(what, all.length ? all.join(", ") : text, { ...(all.length ? { secret: true } : {}), ...more }), locks: all }; };
  if (FILED[tool]) {
    const path = fileIn(input), what = FILED[tool], secret = isSecret(path);
    const s = step(what, base(shown(path)), secret ? { secret: true } : {});
    s.paths = path ? [path] : [];
    if (path && !(secret && what === "read")) s.step.files = [{ name: nameIn(path, folder, mask), plus: 0, minus: 0 }];
    if (path && what !== "read") s.guess = { path, ...asked(tool, input) };
    return s;
  }
  if (RUNS.test(tool)) {
    const background = input.run_in_background === true || input.run_in_background === "true" || tool === "Monitor";
    return locked("run", about || program(shown(input.command)) || tool, [], background ? { background: true } : {});
  }
  if (tool === "Grep" || tool === "Glob" || tool === "LS") return locked("search", input.pattern ?? base(shown(input.path)), [input.path].filter((p) => typeof p === "string" && isSecret(p)));
  if (tool === "WebSearch") return step("web", input.query);
  if (tool === "WebFetch") return step("web", hostOf(input.url, mask) || tool);
  if (tool === "SendMessage") return step("agent", input.to ?? input.recipient ?? tool);
  if (tool === "Skill") return locked("tool", input.skill ?? tool);
  // Of a tool nobody knows here, whatever it was given that is one name of a file.
  const names = Object.values(input).filter((v) => typeof v === "string" && v.length < 1000 && isSecret(v));
  if (tool.startsWith("mcp__")) { const [, server, ...name] = shown(tool).split("__"); return locked("tool", `${plain(server)}: ${plain(name.join(" "))}`, names); }
  return locked("tool", about || (typeof input.subject === "string" && input.subject) || tool, names);
}

// How many lines a call wants to put in and take out. Some results say nothing of what they changed.
function asked(tool, input) {
  if (FILED[tool] === "write") return { plus: linesIn(textIn(input)), minus: 0 };
  let plus = 0, minus = 0;
  for (const e of tool === "MultiEdit" ? rows(input.edits) : [input]) for (const [sign] of swapped(e?.old_string, e?.new_string)) { if (sign === "+") plus++; else if (sign === "-") minus++; }
  return { plus, minus };
}
// Two texts as a change, [[sign, text], …], without the lines both begin or end with.
export function swapped(old, now) {
  const a = split(old), b = split(now);
  let from = 0, end = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  while (end < a.length - from && end < b.length - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [...a.slice(0, from).map((t) => [" ", t]), ...a.slice(from, a.length - end).map((t) => ["-", t]), ...b.slice(from, b.length - end).map((t) => ["+", t]), ...a.slice(a.length - end).map((t) => [" ", t])];
}
export const split = (s) => { const l = String(s ?? "").split("\n"); if (l.at(-1) === "") l.pop(); return l; };

// Whether a file wasn't there before. Only a file that was written whole says so.
export const isNew = (res, text) => (res?.type ? res.type === "create" : /^File created successfully/.test(text ?? ""));

// The files that a result says were changed, or null when it says nothing of files. guess: what the call asked for.
function changesOf(tool, res, folder, guess, text, mask) {
  let found = null, more = 0;
  if (FILED[tool] === "edit" || FILED[tool] === "write") {
    const path = res.filePath ?? res.notebook_path;
    if (!path) return guess ? { files: [{ name: nameIn(guess.path, folder, mask), plus: guess.plus, minus: guess.minus, ...(isNew(res, text) ? { new: true } : {}) }], filesMore: 0, paths: [guess.path] } : null;
    found = [{ path, new: isNew(res, text), ...(res.structuredPatch?.length || res.type === "update" ? patched(res.structuredPatch) : { plus: linesIn(res.type === "create" ? res.content : ""), minus: 0 }) }];
  } else if (res.bashEditDiff) {
    const d = res.bashEditDiff, by = new Map();
    for (const f of rows(d.files)) if (f?.filePath) by.set(f.filePath, { ...patched(f.hunks), new: f.created === true });
    for (const p of [...rows(d.changedFiles), ...rows(d.createdFiles), ...rows(d.deletedFiles)]) if (typeof p === "string" && !by.has(p)) by.set(p, { plus: 0, minus: 0 });
    for (const p of rows(d.createdFiles)) if (by.has(p)) by.get(p).new = true;
    if (!by.size) return null;
    found = [...by].map(([path, n]) => ({ path, ...n }));
    more = Number(d.moreFiles) || 0;
  }
  return found && { files: found.slice(0, FILES).map((f) => ({ name: nameIn(f.path, folder, mask), plus: f.plus, minus: f.minus, ...(f.new ? { new: true } : {}) })), filesMore: Math.max(0, found.length - FILES) + more, paths: found.map((f) => f.path) };
}

// What became of a call.
// big: a question or a plan, which never runs, so Esc refuses it.
function stateOf(o, block, res, said, big) {
  if (o.toolCallEnded === "end_unknown") return "none";                       // the program ended first, nobody knows
  if (/^stopped/.test(o.toolCallEnded ?? "") || o.toolDenialKind === "interrupted" || o.toolDenialKind === "cancelled") return "stopped";
  // Esc in a running step is saved as a refusal too. A real one says that a person gave it, holds their words, or that
  // the step never ran.
  if (o.toolDenialKind === "user-rejected") return o.toolDenialByPerson || o.toolDenialBeforeRun || said || big ? "refused" : "stopped";
  if (o.toolDenialKind) return "refused";
  if (res?.interrupted === true) return "stopped";
  return block.is_error ? "failed" : "ok";
}
// The words typed with a refusal. Before they had a field of their own they stood behind the program's.
const typedWith = (o, out) => (typeof o.userFeedback === "string" ? o.userFeedback : o.toolDenialKind === "user-rejected" ? /the user said:\n([\s\S]+)$/.exec(out)?.[1] ?? "" : "").trim() || null;

// ---------------------------------------------------------------- questions, plans, agents, files
const asksOf = (questions) => list(questions).map((q) => ({ title: String(q?.header ?? ""), text: String(q?.question ?? ""), options: list(q?.options).map((o) => ({ label: String(o?.label ?? ""), about: String(o?.description ?? ""), picked: false })), own: null, note: null }));
function answered(asks, res) {
  let any = false;
  for (const q of asks) {
    const a = res?.answers?.[q.text], note = res?.annotations?.[q.text]?.notes;
    if (typeof note === "string" && note.trim()) q.note = note.trim();
    if (a == null) continue;
    any = true;
    let left = Array.isArray(a) ? a.map(String) : [String(a)];
    for (const o of q.options) if (left.includes(o.label)) { o.picked = true; left = left.filter((x) => x !== o.label); }
    // Several picks stand in one text, with commas between. The longest names first, for one may hold another.
    if (left.length === 1 && !q.options.some((o) => o.picked)) {
      let s = `, ${left[0]}, `;
      for (const o of [...q.options].sort((x, y) => y.label.length - x.label.length)) if (o.label && s.includes(`, ${o.label}, `)) { o.picked = true; s = s.replace(`, ${o.label}, `, () => ", "); }
      left = [s.replace(/^[,\s]+|(?<![,\s])[,\s]+$/g, "")];
    }
    q.own = left.filter(Boolean).join(", ") || null;
  }
  return any;
}

const agentRow = (tool, input, mask) => (tool === "Workflow"
  ? { kind: "workflow", for: lineOf(input.description, mask).line, name: typeof input.name === "string" ? input.name : null, type: null, model: null, state: "works", ms: null, steps: null, tokens: null, conv: null, in: true }
  : { kind: "sub", for: lineOf(input.description, mask).line, name: typeof input.name === "string" ? input.name : null, type: input.subagent_type ?? null, model: input.model ? modelName(hide(input.model, mask)) : null, state: "works", ms: null, steps: null, tokens: null, conv: null });

function agentResult(o, res, state, mask) {
  if (state !== "ok") return { state: state === "refused" ? "stopped" : state };
  const has = (row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v != null && v !== ""));
  if (res.runId) return has({ state: STATE[res.status] ?? "works", for: lineOf(res.summary, mask).line, name: res.workflowName });
  return has({ state: res.status === "completed" || (!res.status && !res.isAsync) ? "finished" : STATE[res.status] ?? "works", type: res.agentType, model: res.resolvedModel ? modelName(hide(res.resolvedModel, mask)) : null,
    ms: res.totalDurationMs, steps: res.totalToolUseCount, tokens: res.totalTokens, conv: res.agentId && o.sessionId ? `claude:${o.sessionId}/agent-${res.agentId}` : null });
}

// ---------------------------------------------------------------- the reader
const ENDS = new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"]);

class Reader {
  constructor({ side = false, by = null, isSecretName = () => false, mask = () => [] } = {}) {
    this.side = side; this.by = by; this.first = true; this.isSecret = isSecretName; this.mask = mask;
    this.odd = 0; this.unknown = {}; this.threw = {};
    this.calls = new Map();   // open calls: id → { tool, asks, plan, files }
    this.agents = new Set();  // calls that began an agent
    this.tasks = new Map();   // a task in the background → its call
    this.folder = null; this.branch = null; this.began = false; this.cleared = false; this.cutOff = false; this.held = null;
  }

  eventsOf(kind, line, pos) {
    if (!line.length) return [];
    if (kind === "last-prompt" && line.includes('"explicit":true')) { // The person went back to an earlier place: nothing else says so before they write.
      const leaf = /"leafUuid":"([^"]+)"/.exec(line.toString("latin1"))?.[1] ?? null;
      return [{ e: "explicit", at: null, pos, len: line.length, i: 0, leaf }];
    }
    if (BOOKS.has(kind)) return [];
    if (kind === "?") { this.odd++; return []; }
    const chat = kind === "user" || kind === "assistant" || kind === "queue-operation" || kind === "derived-from" || kind === "attachment/queued_command" || kind === "system/compact_boundary" || kind === "system/local_command";
    if (!chat) {
      if (!ASIDE.has(kind)) return this.strange(kind, line, pos);
      const at = placed(line);
      if (!at) return [];
      this.began = true;
      return [{ e: "quiet", at: null, pos, len: line.length, i: 0, ...at }];
    }
    let o;
    try { o = JSON.parse(line.toString("utf8")); } catch { this.odd++; return []; }
    if (o === null || typeof o !== "object") { this.odd++; return []; }
    if (typeof o.sessionId === "string") this.session = o.sessionId;
    if (o.isSidechain && !this.side) return []; // Older versions kept their sub-agents' lines in the same file.
    let events;
    try { events = this.read(kind, o, pos); } catch { this.threw[kind] = (this.threw[kind] ?? 0) + 1; events = [{ e: "odd", line: kind }]; }
    const at = Date.parse(o.timestamp) || null, len = line.length, out = [];
    // "HEAD" is what stands there when there's no branch.
    const branch = o.cwd && typeof o.gitBranch === "string" && o.gitBranch !== "HEAD" ? o.gitBranch || null : null;
    if (o.cwd && (o.cwd !== this.folder || branch !== this.branch)) { Object.assign(this, { folder: o.cwd, branch }); events.unshift({ e: "cwd", folder: o.cwd, ...(branch ? { branch } : {}) }); }
    if (!events.length && o.uuid) events.push({ e: "quiet" });
    events.forEach(({ e, i = 0, ...rest }, k) => out.push({ e, at, pos, len, i, ...(k === 0 && o.uuid ? { uuid: o.uuid, parent: o.parentUuid ?? null } : {}), ...rest }));
    if (o.uuid) this.began = true;
    // Where a conversation comes from has no time of its own: it gets the next line's.
    if (this.held && at) { out.unshift({ ...this.held, at }); this.held = null; }
    if (kind === "derived-from" && out.length) { this.held = out[0]; return []; }
    return out;
  }

  // A line of a kind nobody knows: a row that says so, when it has a place in the tree.
  strange(kind, line, pos) {
    this.unknown[kind] = (this.unknown[kind] ?? 0) + 1;
    if (!placed(line)) return [];
    let o;
    try { o = JSON.parse(line.toString("utf8")); } catch { this.odd++; return []; }
    if (typeof o?.uuid !== "string" || o.isSidechain && !this.side) return [];
    this.began = true;
    return [{ e: "odd", at: Date.parse(o.timestamp) || null, pos, len: line.length, i: 0, uuid: o.uuid, parent: o.parentUuid ?? null, line: lineOf(bare(kind), this.mask, 40).line }];
  }

  read(kind, o, pos) {
    if (kind === "assistant") return this.said(o, pos);
    if (kind === "user") return this.user(o, pos);
    if (kind === "attachment/queued_command") {
      const a = o.attachment ?? {};
      return this.put(told(a.prompt, { origin: a.origin ?? (a.commandMode === "task-notification" ? { kind: a.commandMode } : null), meta: !!a.isMeta, typed: a.promptSource === "typed", ...this.whose() }), picturesOf(a.prompt, pos), true);
    }
    if (kind === "queue-operation") return this.queue(o);
    if (kind === "derived-from") return this.derived(o);
    if (kind === "system/compact_boundary") { const m = o.compactMetadata ?? {}; return [{ e: "note", what: "compacted", by: m.trigger === "manual" ? "person" : "itself", before: m.preTokens ?? null, after: m.postTokens ?? null }]; }
    return this.put(told(o.content, this.whose()).filter((x) => x.e === "note"), [], false); // system/local_command
  }

  whose() { return { side: this.side, first: this.first ? starterOf(this.side ? { who: "agent", name: this.by?.name } : this.by) : null, session: this.session ?? null, mask: this.mask }; }

  // Events of a message, with its pictures. from: the first free part of the line.
  put(events, pics, mid, from = 0) {
    if (pics.length && !events.some((x) => x.e === "prompt")) { const { by, name, sure } = this.whose().first ?? { by: "me", name: null, sure: true }; events.push(prompt(by, "", { name, sure, line: "" })); }
    if (pics.length) (events.find((x) => x.by === "me") ?? events.find((x) => x.e === "prompt")).pics = pics;
    if (this.cleared && events.length === 1 && events[0].what === "command" && /^\/(clear|new|reset)\b/.test(events[0].line)) { this.cleared = false; return []; } // The note before says it.
    if (events.some((x) => x.e === "prompt")) this.first = false;
    return events.map((x, i) => {
      const y = { ...x, i: from + i };
      if (y.e === "prompt" || y.e === "told") y.mid = mid;
      if (y.e === "prompt") y.line = lineOf(y.text, this.mask).line;
      if (y.e === "told") {
        const { task, uses, ...rest } = y;
        rest.call ??= this.tasks.get(task) ?? null;
        if (rest.state && this.agents.has(rest.call)) rest.row = { state: rest.state, ...Object.fromEntries(Object.entries(uses).filter(([, v]) => v !== null)) };
        return rest;
      }
      return y;
    });
  }

  said(o, pos) {
    const c = list(o.message?.content), out = [];
    if (o.isApiErrorMessage || o.message?.model === "<synthetic>") {
      const line = wordsOf(c).trim();
      if (!o.isApiErrorMessage && /^No response requested/.test(line)) { const broke = this.cutOff; this.cutOff = false; return broke ? [{ e: "stop", why: "broke", line: null }] : []; }
      return [{ e: "stop", why: o.error === "rate_limit" || o.apiErrorStatus === 429 || /hit your [\w ]{0,200}limit/i.test(line) ? "limit" : "error", line }];
    }
    c.forEach((b, i) => {
      if (b?.type === "text") { const text = String(b.text ?? "").trim(); if (text) out.push({ e: "words", i, text, last: ENDS.has(o.message.stop_reason) && !o.isAbortedMidStream }); }
      else if (b?.type === "tool_use") out.push(...this.call(b, i, c.length, o.cwd));
      else if (b?.type !== "thinking" && b?.type !== "redacted_thinking") out.push({ e: "odd", i, line: lineOf(b?.type ?? "?", this.mask, 40).line });
    });
    return out;
  }

  call(b, i, n, folder) {
    const tool = String(b.name ?? ""), input = b.input && typeof b.input === "object" ? b.input : {}, big = BIG[tool], call = String(b.id ?? "");
    const event = { e: "call", i, call, tool }, open = { tool };
    this.calls.set(call, open);
    if (big === "question") { open.asks = input.questions; return [{ ...event, big, row: { asks: asksOf(input.questions), state: null } }]; }
    if (big === "plan") return [{ ...event, big, row: { text: String(input.plan ?? ""), note: null, state: null } }];
    if (big === "agent") { this.agents.add(call); return [{ ...event, big, row: agentRow(tool, input, this.mask) }]; }
    if (big === "file") {
      const files = list(typeof input.files === "string" ? [input.files] : input.files).map((f) => String(f?.path ?? f));
      open.files = files.length || 1;
      return (files.length ? files : [""]).map((path, k) => ({ ...event, i: k ? n + k : i, call: k ? `${call}#${k}` : call, big, row: { name: base(hide(path, this.mask)), caption: String(input.caption ?? ""), size: null, path, pics: [] } }));
    }
    const { guess, locks = [], ...step } = stepOf(tool, input, folder ?? this.folder, this.isSecret, this.mask);
    Object.assign(open, { guess, locks, what: step.step.what, ran: ranOf(tool, input) });
    return [{ ...event, ...step }];
  }

  user(o, pos) {
    const c = list(o.message?.content), out = [], results = c.filter((b) => b?.type === "tool_result");
    if (!results.length) {
      if (o.isCompactSummary) return [];
      const more = c.filter((b) => b && !["text", "image"].includes(b.type)).map((b) => ({ e: "odd", line: lineOf(b.type ?? "?", this.mask, 40).line }));
      const events = told(c, { origin: o.origin ?? null, meta: !!o.isMeta, typed: o.promptSource === "typed", ...this.whose() });
      // Another agent's message is marked as the program's own, too.
      return this.put([...events, ...(o.isMeta ? [] : more)], o.isMeta && !events.some((x) => x.e === "prompt") ? [] : picturesOf(c, pos), false);
    }
    let pics = 0;
    c.forEach((b, i) => { if (b?.type === "tool_result") { out.push(...this.result(o, b, i, c.length, pos, pics)); pics += list(b.content).filter((x) => x?.type === "image").length; } });
    const rest = c.filter((b) => b?.type === "text");
    if (rest.length) out.push(...this.put(told(rest, { origin: o.origin ?? null, meta: !!o.isMeta, typed: o.promptSource === "typed", ...this.whose() }), [], true, 2 * c.length + 1));
    return out;
  }

  result(o, b, i, n, pos, before) {
    const call = String(b.tool_use_id ?? ""), res = o.toolUseResult && typeof o.toolUseResult === "object" ? o.toolUseResult : {}, text = wordsOf(b.content), said = typedWith(o, text);
    const open = this.calls.get(call) ?? { tool: "" }, big = BIG[open.tool], state = stateOf(o, b, res, said, big === "question" || big === "plan");
    this.calls.delete(call);
    if (state === "none") this.cutOff = true;
    for (const task of [res.agentId, res.backgroundTaskId, res.taskId]) if (typeof task === "string") this.tasks.set(task, call);
    const d = res.file?.dimensions, pics = picturesOf(b.content, pos, before, d ? { w: d.originalWidth ?? null, h: d.originalHeight ?? null } : null);
    const event = { e: "result", i, call, state, out: Math.max(Buffer.byteLength(text), Number(res.persistedOutputSize) || 0), pics, files: null, filesMore: null, paths: null, row: null };
    const none = state === "none" || state === "stopped" ? "none" : "refused";
    let mine = said; // Words typed with a refusal are the person's, and no other line has them.
    if (big === "question") {
      const asks = asksOf(res.questions?.length ? res.questions : open.asks), any = answered(asks, res);
      event.row = { ...(asks.length ? { asks } : {}), state: state === "ok" ? (any ? "answered" : "none") : none };
    } else if (big === "plan") {
      mine = null;
      event.row = { ...(typeof res.plan === "string" && res.plan ? { text: res.plan } : {}), note: said, state: state === "ok" ? "taken" : said ? "changed" : none };
    } else if (big === "agent") {
      event.row = agentResult(o, res, state, this.mask);
      if (res.runId) event.run = { id: res.runId, dir: res.transcriptDir ?? null };
    } else if (big === "file") {
      const files = list(res.attachments), row = (f, k) => (f ? { name: base(hide(f.path, this.mask)), path: String(f.path ?? ""), size: f.size ?? null, caption: String(res.caption ?? ""), pics: f.isImage ? [{ pic: `${pos.toString(36)}-f${k}`, kind: f.media_type ?? null, w: f.image_width ?? null, h: f.image_height ?? null, size: f.size ?? null, disk: { path: String(f.path ?? ""), size: Number(f.size) || 0, at: Date.parse(o.timestamp) || 0 } }] : [] } : null);
      return [...Array.from({ length: Math.max(open.files ?? 1, files.length) }, (_, k) => ({ ...event, i: k ? n + k : i, call: k ? `${call}#${k}` : call, row: row(files[k], k) })), ...this.feedback(mine, 2 * n + 64)];
    } else {
      const changed = state === "ok" || state === "stopped" ? changesOf(open.tool, res, o.cwd ?? this.folder, state === "ok" ? open.guess : null, text, this.mask) : /^(edit|write)$/.test(FILED[open.tool]) ? { files: [], filesMore: 0, paths: [] } : null;
      if (changed) Object.assign(event, changed);
      // Also of a command that failed: a tap shows what it changed until then.
      const secrets = open.tool in FILED ? [] : this.lockedBack(open, (changed ?? changesOf(open.tool, res, o.cwd ?? this.folder, null, text, this.mask))?.paths ?? [], outOf(open.tool, res, text).out), { line, masked } = lineOf(secrets.join(", "), this.mask);
      const row = { ...(secrets.length ? { secret: true, line, ...(masked ? { masked } : {}) } : {}), ...(res.backgroundTaskId ? { background: true } : {}) };
      if (Object.keys(row).length) event.row = row;
    }
    return [event, ...this.feedback(mine, 2 * n + 64)];
  }
  // The locked files of a step that only its result names, by what it changed and what came back, with those its call named. In
  // the order in which a tap says them. None: the row stays as the call made it.
  lockedBack({ what, ran, locks = [] }, paths, out) {
    const changed = paths.filter((p) => this.isSecret(p)).map((p) => base(hide(p, this.mask))), back = locksIn(what, { ran, out }, this.isSecret, this.mask).map(base);
    return changed.length || back.length ? [...new Set([...changed, ...locks, ...back])] : [];
  }
  feedback(words, i) { return words ? [{ ...prompt("me", words, { mid: true, line: lineOf(words, this.mask).line }), i }] : []; }

  queue(o) {
    const op = String(o.operation ?? ""), event = { e: "queue", op, by: null, name: null, text: null, pics: 0 };
    // Without words it may be a picture, or words that only the next line has: nothing here says which.
    if (o.content == null) return [op === "enqueue" ? { ...event, by: "me" } : event];
    const all = told(o.content, { ...this.whose(), typed: o.promptSource === "typed", origin: { kind: "human" } }), it = all.find((x) => x.by === "me") ?? all[0];
    if (it?.e === "prompt") Object.assign(event, { by: it.by, name: it.name, text: it.text });
    else Object.assign(event, it?.what === "command" ? { by: "me", text: it.line } : { by: "program", text: it?.line ?? wordsOf(o.content).trim(), quiet: true });
    // Handed over inside a step's result: no other line says so.
    if (op === "remove" && o.reason === "delivered_as_tool_result") return [event, ...this.put(all, [], true, 1)];
    return [event];
  }

  derived(o) {
    const from = list(o.sessions).find((s) => s?.type === "claude_code_session" && ["clear", "resume", "fork"].includes(s.via));
    if (!from) return []; // A compaction names the conversation itself, a program that started it isn't one.
    if (from.via === "resume" && this.began) return [{ e: "note", what: "resumed" }];
    if (from.via === "clear") this.cleared = true;
    return [{ e: "note", what: "from", conv: `claude:${from.id}`, how: from.via }];
  }
}
export const newReader = (options) => new Reader(options);
