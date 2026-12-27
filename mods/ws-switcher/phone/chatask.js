// What a session asks, as a chat shows it: the contract's `ask`. Pure: a reading of the screen and the texts that wait go
// in, a question comes out, with `keys` only where everything the person would say yes to is in it.
//
// A mistake here runs somebody's command. So a dialog that was read whole isn't enough: each form has to bring what it's
// about (ABOUT below), and a form that isn't in that list gets no keys, however well it was read.
//
// What a yes lets happen has to stand on the screen, every row of it. What's saved is only held against it. A plan alone may be
// longer than what's in sight, and is shown as it was saved.
import { createHash } from "node:crypto";
import { knows, visible } from "./asks.js";
import { base, couldBeOne, endsPlan, odd, planOf, same, tall as readTall, wordsOf, wrap } from "./chattall.js";

const DOTS = "••••••••", MOST = 60_000;
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("base64url").slice(0, 16);
const CLOCK = / \(\d+s\)$/;                                    // counts on while it asks: no other question
const bare = (s) => s.replace(/\s+/g, "");

// ---- What waits
// Codex's calls without an output since its last turn began, their program as it stands, and the plan that turn ended with,
// when nothing came after it but its own end.
const ITS_END = new Set(["token_count", "task_complete", "turn_complete"]);
function codexWaits(lines) {
  let calls = new Map(), plan = null;
  for (const o of lines) {
    const p = o?.payload ?? {};
    if (o?.type === "event_msg" && p.type === "item_completed" && p.item?.type === "Plan") { plan = { from: "saved", tool: "plan", name: null, text: p.item.text ?? null, old: null, now: null }; continue; }
    const again = p.type === "message" && p.role === "assistant" && typeof plan?.text === "string" && (p.content ?? []).map((c) => c?.text ?? "").join("").trim() === `<proposed_plan>\n${plan.text.trimEnd()}\n</proposed_plan>`;
    if (!again && o?.type !== "token_usage_record" && !(o?.type === "event_msg" && ITS_END.has(p.type))) plan = null;
    if (o?.type === "turn_context" || (o?.type === "event_msg" && /^(task_started|turn_started|turn_aborted|user_message)$/.test(p.type))) calls = new Map();
    else if (/^(custom_tool_call|function_call|local_shell_call)$/.test(p.type)) calls.set(p.call_id, { from: "saved", tool: p.name ?? "", name: null, text: p.input ?? null, old: null, now: null });
    else if (/_call_output$/.test(p.type ?? "")) calls.delete(p.call_id);
  }
  return [...calls.values(), ...(plan ? [plan] : [])];
}
// Antigravity's: the calls of its last answer, as long as fewer results than calls came behind it. In which order they're
// asked isn't sure, so none of them is left out before.
function agyWaits(lines) {
  let calls = [], open = 0;
  for (const o of lines) {
    if (o?.type === "PLANNER_RESPONSE") { calls = (Array.isArray(o.tool_calls) ? o.tool_calls : []).map((c) => ({ from: "saved", tool: c?.name === "run_command" ? "Bash" : c?.name ?? "", name: null, text: c?.args?.CommandLine ?? null, old: null, now: null })); open = calls.length; }
    else if (o?.type === "USER_INPUT") calls = [];
    else if (o?.source === "MODEL" && --open <= 0) calls = [];
  }
  return calls;
}
// Pi's: the calls of its last answer without a result.
function piWaits(lines) {
  let calls = new Map();
  for (const o of lines) {
    const m = o?.type === "message" ? o.message : null; if (!m) continue;
    if (m.role === "toolResult") calls.delete(m.toolCallId);
    else calls = new Map((m.role === "assistant" && Array.isArray(m.content) ? m.content : []).filter((c) => c?.type === "toolCall").map((c) => [c.id, { from: "saved", tool: c.name === "bash" ? "Bash" : c.name ?? "", name: null, text: c.arguments?.command ?? null, old: null, now: null }]));
  }
  return [...calls.values()];
}
// Claude's aren't here: it often saves a call only with its answer, and its dialogs show what they ask about.
export const waits = (agent, lines) => ({ codex: codexWaits, agy: agyWaits, pi: piWaits })[knows(agent)]?.(lines) ?? [];

// Codex saves a line of program text. It's taken only when it's one exec_command with plain values, or one patch in one plain
// string, and behind it nothing but words for the agent about how it went. Anything else may do more than its command says.
const STRING = String.raw`"(?:[^"\\\n]|\\.)*"`, plainOf = (s) => { try { return JSON.parse(s); } catch { return null; } };
const RUN = /^\s*const (\w+) = await tools\.exec_command\(\{/, PAIR = new RegExp(String.raw`\s*(?:"(\w+)"|(\w+))\s*:\s*(${STRING}|\d+|true|false)\s*(,?)`, "y");
const PATCH = new RegExp(String.raw`^\s*(?:const (\w+) = (${STRING});\s*)?(?:const (\w+) = await tools\.apply_patch\((\w+|${STRING})\)|text\(await tools\.apply_patch\((\w+|${STRING})\)\));?`);
const PARTS = new Set(["cmd", "workdir", "sandbox_permissions", "justification", "yield_time_ms", "max_output_tokens"]);
const told = (rest, name) => { const of = name ?? "-"; return new RegExp(String.raw`^\s*(?:(?:if \(${of}\.\w+\) )?text\((?:${of}(?:\.\w+)?|JSON\.stringify\(${of}\)|\x60[\w =:]*\$\{${of}\.\w+\}\x60|${STRING})\);?\s*)*$`).test(rest); };
export function codexCall(program) {
  const text = program ?? "", p = PATCH.exec(text);
  if (p) {
    const said = p[4] ?? p[5], patch = plainOf(said[0] === '"' ? (p[2] === undefined ? said : "") : said === p[1] ? p[2] : "");
    return typeof patch === "string" && told(text.slice(p[0].length), p[3]) ? { patch } : null;
  }
  const m = RUN.exec(text), parts = new Map(); if (!m) return null;
  PAIR.lastIndex = m[0].length;
  for (let more = true, at = PAIR.lastIndex; ; at = PAIR.lastIndex) {
    const end = /^\s*\}\);?/.exec(text.slice(at));
    if (end) { if (!told(text.slice(at + end[0].length), m[1])) return null; break; }
    const pair = more ? PAIR.exec(text) : null; if (!pair) return null;
    const key = pair[1] ?? pair[2], value = plainOf(pair[3]);
    if (!PARTS.has(key) || parts.has(key) || value === null) return null;
    parts.set(key, value); more = pair[4] === ",";
  }
  const cmd = parts.get("cmd"), why = parts.get("justification") ?? null; if (typeof cmd !== "string" || (why !== null && typeof why !== "string")) return null;
  const here = /^apply_patch <<'(\w+)'\n([\s\S]*)\n(\w+)$/.exec(cmd);
  if (here && here[1] === here[3] && !here[2].split("\n").includes(here[1])) return { patch: here[2] };
  return /\bapply_patch\b/.test(cmd) ? null : { cmd, why };   // a patch in some other form
}
// A patch → [{ path, new, lines }], or null when a part of it isn't known. A file that's deleted or moved doesn't say what's
// lost. Where a part belongs ("@@ …") stays a row of its own, as the patch has it: it's part of what's allowed.
export function patchOf(patch) {
  const rows = patch.replace(/\n$/, "").split("\n"), files = [];
  if (rows.shift() !== "*** Begin Patch" || rows.pop() !== "*** End Patch" || /[^\P{Cc}\n\t]/u.test(patch)) return null;
  for (const r of rows) {
    const head = /^\*\*\* (Add|Update) File: (\S+)$/.exec(r), f = files.at(-1);
    if (head) files.push({ path: head[2], new: head[1] === "Add", lines: [] });
    else if (!f || r.startsWith("***")) return null;
    else if (f.new) { if (r[0] !== "+") return null; f.lines.push(["+", null, f.lines.length + 1, r.slice(1)]); }
    else if (/^@@( .*)?$/.test(r)) { if (r !== "@@" || f.lines.length) f.lines.push([" ", null, null, r]); }
    else if (/^[ +-]/.test(r)) f.lines.push([r[0], null, null, r.slice(1)]);
    else return null;
  }
  return files.length && files.every((f) => f.lines.some((l) => l[0] !== " ")) && new Set(files.map((f) => f.path)).size === files.length ? files : null;
}
// What Codex saved, in the words chattall.js knows. tool null: a program that isn't known, which could be any command.
const codexText = (t) => { if (t.tool === "plan") return t; const c = codexCall(t.text); return c?.cmd !== undefined ? { ...t, tool: "Bash", text: c.cmd, why: c.why } : c ? { ...t, tool: "apply_patch", text: c.patch } : { ...t, tool: null, text: null }; };

// ---- What each form is about, and where it stands. Gives { } when the dialog has it, { whole } or { changes } from a saved
// text, null when it's missing. A form that isn't here isn't known.
const lastOf = (rows, is, from = rows.length - 1) => { for (let i = from; i >= 0; i--) if (is(rows[i])) return i; return -1; };
// Claude's body, between the dialog's last two lines.
function boxOf({ rows, cols }) {
  const is = (r) => r === "╌".repeat(cols), low = lastOf(rows, is), high = lastOf(rows, is, low - 1);
  const body = high < 0 ? [] : rows.slice(high + 1, low);
  return body.some((r) => r.trim()) ? body : null;
}
const CLAUDE = /^(Bash command|Edit file|Create file)(?: · from the \S.*? agent(?: {2,}ctrl\+x r to report unwanted prompt)?)?$/;
const NUMBER = /^ +\d+ /, SIGNED = /^ +\d+ [+-]/, yes = () => ({}), has = (x) => (x ? {} : null);
function changeOf(body, signed) { return has(body && NUMBER.test(body[0]) && (!signed || body.some((r) => SIGNED.test(r))) && !body.some((r) => /^\s*(…|\.\.\.)$/.test(r))); }
const only = (texts) => { const all = new Map(texts.map((t) => [JSON.stringify([t.tool, t.text, t.why ?? null, t.old, t.now]), t])); return all.size === 1 ? [...all.values()][0] : null; };

// Of the calls that wait the one a command on the screen can be, read as loosely as can be: alike without blanks and without
// signs a screen may leave out. Two different ones, or one whose words nobody knows, and there's none. None either when it
// holds a tab or another sign that isn't drawn: nobody can tell a hidden one from one that was taken out before it runs.
const loose = (s) => s.replace(/[\s\p{C}\p{M}\p{Default_Ignorable_Code_Point}]/gu, "");
function meant(texts, seen) {
  if (texts.some((t) => t.tool === null)) return null;
  const t = only(texts.filter((x) => x.tool === "Bash" && typeof x.text === "string" && loose(x.text) === loose(seen)));
  return t && !odd(t.text) ? t : null;
}
// Antigravity and Pi show a command as it is, behind `lead`, or a part of it, and not always say so: what's saved tells. How
// they break a long row wasn't seen for sure, so rows that come near the edge don't count.
function asSaved(seen, { texts, cols }, lead) { const t = meant(texts, seen); return t && seen === lead(t.text) && !couldBeOne(seen.split("\n"), cols - 8) ? t : null; }
// Codex names the files, and shows the change above its question: its files with their numbers of lines, and rows of them,
// cut to a few. Every line of the patch that waits has to stand there, in its order, and nothing else. No line of it may hold
// what isn't drawn, or be so long that it goes on in the next row; and "@@ …", where a part belongs, isn't drawn at all.
const COUNT = /^• (?:Added|Edited) (?:(\S+)|(\d+) files) \(\+(\d+) -(\d+)\)$/, FILE = /^ {2}└ (\S+) \(\+(\d+) -(\d+)\)$/;
function codexChange(q, { rows, cols, texts }) {
  const t = only(texts.filter((x) => x.tool !== "plan")), files = t?.tool === "apply_patch" ? patchOf(t.text) : null;
  if (!files) return null;
  const said = bare(q.text).split("Destination:"), top = lastOf(rows, (r) => r.startsWith("  " + q.title));
  if (said.shift() !== "Description:Applyproposedfileedits" || said.length !== files.length) return null;
  if (files.some((f, i) => /(^|\/)\.\.?(\/|$)/.test(f.path) || !(said[i] === f.path || (!f.path.startsWith("/") && said[i].endsWith("/" + f.path))))) return null;
  const at = lastOf(rows, (r) => COUNT.test(r), top - 1), m = at < 0 ? null : COUNT.exec(rows[at]); if (!m) return null;
  const count = (fs, sign) => String(fs.reduce((n, f) => n + f.lines.filter((l) => l[0] === sign).length, 0)), tells = (name, plus, minus, f) => (f.path === name || f.path.endsWith("/" + name) || name.endsWith("/" + f.path)) && plus === count([f], "+") && minus === count([f], "-");
  if (m[1] === undefined ? Number(m[2]) !== files.length || files.length < 2 || m[3] !== count(files, "+") || m[4] !== count(files, "-") : files.length !== 1 || !tells(m[1], m[3], m[4], files[0])) return null;
  const wanted = files.flatMap((f) => [...(files.length > 1 ? [f] : []), ...f.lines]);
  if (wanted.some((w) => Array.isArray(w) && (odd(w[3]) || w[3] !== w[3].trimEnd() || (w[0] === " " && w[3].startsWith("@@")))) || couldBeOne(rows.slice(at + 1, top).map((r) => r.trimEnd().replace(/^ +(?=\d+ [ +-])/, "    ")), cols - 4)) return null;
  let n = 0;
  for (const r of rows.slice(at + 1, top)) {
    if (!r.trim() || r === "    + Show details") continue;    // that row is there under a whole change too
    const w = wanted[n++], file = FILE.exec(r), line = /^ +\d+ ([ +-])(.*)$/.exec(r);
    if (!w || (Array.isArray(w) ? !line || line[1] !== w[0] || line[2].trimEnd() !== w[3] : !file || !tells(file[1], file[2], file[3], w))) return null;
  }
  return n === wanted.length ? { changes: files.map((f) => ({ path: f.path, new: f.new, whole: f.new, lines: f.lines })) } : null;
}
// The plan stands right above, as the last thing said: whole under its title, or its end alone when it's longer than the
// screen. The person's message stays pinned to the first row then.
function codexPlan(q, { rows, cols, texts }) {
  const t = only(texts.filter((x) => x.tool === "plan")); if (typeof t?.text !== "string" || texts.some((x) => x.tool !== "plan") || /[^\P{Cc}\n]|[^\P{Z} ]|\ufeff/u.test(t.text)) return null;
  const top = lastOf(rows, (r) => r === "  " + q.title); let end = lastOf(rows, (r) => r.trim(), top - 1);
  if (/^ {2}Worked for \S.* • \d\d?:\d\d$/.test(rows[end] ?? "")) end = lastOf(rows, (r) => r.trim(), end - 1);
  const from = lastOf(rows, (r) => /^\S/.test(r), end), body = rows.slice(from + 1, end + 1);
  if (top < 1 || !body.some((r) => r.trim())) return null;
  if (rows[from] === "• Proposed Plan") return same(wordsOf(body.join("\n")), wordsOf(t.text)) ? { whole: t.text } : null;
  return (from < 0 || (from === 0 && rows[0].startsWith("› "))) && endsPlan(body, t.text, cols) ? { whole: t.text } : null;
}
// Codex leaves tabs out on its screen: `rm a<tab>b` stands there as `rm ab`. It saves a call before it asks, so a command has
// keys only when the call that waits is every row of the dialog, a row for each of its lines. A line that takes more than one
// row has none: whether a blank, several or a line's end stood at the break can't be seen. A helper's call is in a file of
// its own.
function codexRuns(q, { rows, cols, texts }) {
  const top = lastOf(rows, (r) => r === "  " + q.title), list = lastOf(rows, (r) => /^[› ] 1\. /.test(r)), end = lastOf(rows, (r) => r.trim(), list - 1);
  if (top < 0 || end <= top || rows.slice(top, end + 1).some((r) => r.trim() && !r.startsWith("  "))) return null;
  const seen = rows.slice(top + 1, end + 1).map((r) => r.slice(2)), take = (is) => (seen[0] === "" && is.test(seen[1] ?? "") ? seen.splice(0, 2)[1] : null);
  const thread = take(/^Thread: \S+$/); take(/^Environment: \S+$/);
  const from = seen.findIndex((r) => r.startsWith("$ ")), t = from < 0 ? null : meant(texts.filter((x) => x.tool !== "plan" && Boolean(x.helper) === (thread !== null)), seen.slice(from).join("").slice(2));
  if (!t || (t.why && odd(t.why))) return null;
  const width = cols - 4, all = [...(t.why?.trim() ? ["", ...wrap("Reason: " + t.why.trim(), width)] : []), "", ...("$ " + t.text).split("\n")];
  return same(all, seen) && !couldBeOne(seen.slice(from), width) && q.text.endsWith("\n$ " + t.text) ? {} : null;
}
const ABOUT = {
  claude(q, s) {
    if (q.kind === "choice" || q.kind === "ticks") return yes();
    if (q.kind === "plan") return q.options.at(-1).picked ? undefined : yes();   // that row is a line for words: a digit is one
    const title = CLAUDE.exec(q.title)?.[1];
    return title === "Bash command" ? has(boxOf(s)) : title ? changeOf(boxOf(s), title === "Edit file") : undefined;
  },
  codex(q, s) {
    if (q.kind === "choice") return yes();
    if (q.kind === "plan") return codexPlan(q, s);
    if (q.title === "Would you like to make the following edits?") return codexChange(q, s);
    return q.title === "Would you like to run the following command?" ? codexRuns(q, s) : undefined;
  },
  // Of a longer command it shows four rows, then "⋯ (68 lines hidden)", or only "..." behind the last one. The words an answer
  // keeps for later are cut the same way. Tab opens a line inside an answer, and then a digit is a letter in it.
  agy(q, s) {
    if (q.kind === "choice" || q.kind === "ticks") return yes();
    if (q.title !== "Command" || q.options.some((o, i, all) => !(i === 0 ? o.label === "Yes, run command" : i === all.length - 1 ? o.label === "No, cancel" : /^Yes, and always allow .*(?:'|\(Persist to settings\.json\))$/.test(o.label)))) return undefined;
    const m = /^Requesting permission for:\n([\s\S]+)\n\nRun this command\?$/.exec(q.text), t = m && asSaved(m[1], s, (text) => text.split("\n").map((l) => (l ? "   " + l : "")).join("\n"));
    return has(t && !q.options.some((o) => /\.\.\.'/.test(o.label) && !o.label.includes(`'${t.text}'`)));
  },
  pi(q, s) {
    if (q.kind === "choice" && q.title === "") return yes();
    if (!/^⚠\ufe0f? Dangerous command:$/u.test(q.title)) return undefined;
    const m = /^([\s\S]+)\n\nAllow\?$/.exec(q.text);
    return has(m && asSaved(m[1], s, (text) => "  " + text));
  },
};

// ---- Names and keys that stay covered
// The files a command names whose name says that they hold secrets. A shell takes a name apart in many ways: in quotes, with
// a backslash, by a pattern. One name too many costs a tap.
const SAMPLES = [".env", ".env.local", ".npmrc", ".netrc", ".git-credentials", ".pgpass", "id_rsa", "id_ed25519", "credentials", "credentials.json", "secrets.json", "secrets.yml", "server.pem", "server.key"];
// cols: how wide the screen is where the text stands as rows. A name that the edge broke over two is looked for in one piece too.
export function secretsIn(text, isSecretName, cols = 0) {
  if (cols) return [...new Set([text, pieced(text, cols)].flatMap((t) => secretsIn(t, isSecretName)))];
  const found = new Set(), closed = text.replace(/\\\n/g, "").replace(/["'\\]/g, "");
  const words = [text, closed].flatMap((t) => t.split(/[\s"'`;|&<>()=,:$@]+/));
  for (const w of words.flatMap((x) => { const m = /^(.*)\{([^{}]*)\}(.*)$/.exec(x); return m ? m[2].split(",").map((p) => m[1] + p + m[3]) : [x]; }).concat(closed.match(/[^\s;|&<>()]*\{[^{}\s]*,[^{}\s]*\}[^\s;|&<>()]*/g)?.flatMap((x) => { const m = /^(.*)\{([^{}]*)\}(.*)$/.exec(x); return m[2].split(",").map((p) => m[1] + p + m[3]); }) ?? [])) {
    const name = base(w.replace(/\/+$/, "")); if (!name) continue;
    if (!/[*?[]/.test(name)) { if (isSecretName(name)) found.add(name); continue; }
    const rest = name.replace(/\[[^\]]*\]|[*?[\]]/g, "");
    if (isSecretName(rest)) { found.add(name); continue; }
    if (rest.length < 2 || /^\*\.\w+$/.test(name)) continue;
    const like = new RegExp("^" + name.replace(/\[[^\]]*\]|[\s\S]/g, (c) => (c === "*" ? ".*" : c === "?" || c.length > 1 ? "." : c.replace(/[^\w]/g, "\\$&"))) + "$");
    if (SAMPLES.some((s) => like.test(s))) found.add(name);
  }
  return [...found];
}
// The names of the files with secrets that a step names: until it's opened, it shows these alone, and an alert (alertseal.js)
// not even them. whole, changes: what's saved of it, where that's known.
export function lockedIn(question, isSecretName, { cols = 0, whole = null, changes = [] } = {}) {
  if (question.kind !== "permission") return [];
  const file = CLAUDE.test(question.title) && !question.title.startsWith("Bash") ? /\b(?:edit to|create) (.+)\?$/.exec(question.text)?.[1] : null;
  const names = changes.length ? changes.map((c) => c.path) : question.title === "Would you like to make the following edits?" ? question.text.split(/Destination:\s*/).slice(1) : file ? [file] : null;
  // A name wider than the screen is broken inside a word: asks.js joins its rows with a blank.
  return names ? names.map((n) => [n, pieced(n, cols), n.replace(/\s+/g, "")].map((x) => x.trim()).find(isSecretName)).filter(Boolean).map((n) => base(n)) : secretsIn([whole ?? "", question.text, question.title, ...question.options.map((o) => o.label)].join("\n"), isSecretName, cols);
}
// Whether a row of that length may have been broken by the edge, not by whoever wrote it.
const isFull = (length, cols) => length >= cols - 12;
// The text with every full row and the one behind it as one.
function pieced(text, cols) { let full = false; return text.split("\n").map((r, i) => { const out = (i === 0 ? "" : full ? "" : "\n") + (full ? r.trimStart() : r); full = isFull(r.length, cols); return out; }).join(""); }
// Where keys stand in a text. One that the screen broke over two rows is looked for in one piece too.
function found(text, mask, cols, more = []) {
  const all = [...mask(text).map(([from, n]) => [from, from + n]), ...more];
  if (cols) {
    const at = []; let one = "";
    for (let i = 0, row = 0; i < text.length; i++) { if (text[i] === "\n") { const full = isFull(i - row, cols); row = i + 1; if (full) continue; } at.push(i); one += text[i]; }
    if (one.length < text.length) for (const [from, n] of mask(one)) all.push([at[from], at[from + n - 1] + 1]);
  }
  all.sort((a, b) => a[0] - b[0]);
  const out = []; for (const r of all) { const last = out.at(-1); if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([...r]); }
  return out;
}
// Antigravity repeats the command in its answers, cut with "...": where a key of the text was cut there, its first signs.
function begun(label, text, mask, cols) {
  const to = label.lastIndexOf("...");
  if (to < 0) return [];
  const over = label.slice(0, to), least = 3;
  return found(text, mask, cols).flatMap(([a, b]) => {
    const key = text.slice(a, b).replace(/\n\s*/g, "");
    for (let n = Math.min(key.length, to); n >= least; n--) if (over.endsWith(key.slice(0, n))) return [[to - n, to]];
    return [];
  });
}
// { text with dots, at: [[from, length]] }.
function covered(text, mask, cols, more) {
  let out = "", from = 0; const at = [];
  for (const [a, b] of found(text, mask, cols, more)) { out += text.slice(from, a); at.push([out.length, DOTS.length]); out += DOTS; from = b; }
  return { text: out + text.slice(from), at };
}

// ---- What was said right before
// The agent's last words above the question: { text, start }, or null. Its steps, the person's message and the program's own
// lines aren't its words; where that isn't sure, null.
const SAYS = { claude: { mark: "⏺ ", me: /^❯/, not: /^⏺ [A-Za-z_]\w*\(/ }, codex: { mark: "• ", me: /^›/, not: /^• (?:(?:Added|Edited|Deleted|Updated) .*\(\+\d+ -\d+\)$|Ran |Started `|Explored|Called |Proposed Plan$|Working \(|Queued follow-up|Model changed to )/ } };
const STEPS = /^ {2}(Read|Ran|Searched|Listed|Found|Creating|Running|Called) .*\d|^ {2}⎿|^ +▸ /;
function unbroken(rows, cols) { let out = ""; rows.forEach((r, i) => { const w = r.trim(), p = rows[i - 1]; out += i === 0 ? w : !w || !p.trim() ? "\n" + w : p.trimEnd().length + 1 + w.split(" ")[0].length > cols - 3 ? " " + w : "\n" + w; }); return out.replace(/\n{3,}/g, "\n\n").trim(); }
function said(who, above, at, cols) {
  const s = SAYS[who]; if (!s || !above?.length) return null;
  const parts = []; above.forEach((r, i) => { if (!r.trim()) return; if (i && above[i - 1].trim() && !/^\S/.test(r) && !/^ +▸ /.test(r)) parts.at(-1).rows.push(r); else parts.push({ from: i, rows: [r] }); });
  const mine = (p) => s.me.test(p.rows[0]), step = (p) => s.not.test(p.rows[0]) || p.rows.some((r) => STEPS.test(r)) || /^[^\s⏺•❯›]/.test(p.rows[0]);
  while (parts.length && step(parts.at(-1)) && !mine(parts.at(-1))) parts.pop();
  let k = parts.length - 1; while (k >= 0 && !mine(parts[k]) && !/^\S/.test(parts[k].rows[0])) k--;
  if (k >= 0 && !mine(parts[k]) && parts[k].rows[0].startsWith(s.mark) && !step(parts[k])) {
    const rest = parts.slice(k), stop = rest.findIndex((p, i) => i && step(p)), use = stop < 0 ? rest : rest.slice(0, stop);
    return { text: unbroken(use.flatMap((p, i) => [...(i ? [""] : []), ...p.rows.map((r) => r.slice(2))]), cols), start: true };
  }
  // The beginning is above the edge. The message pinned to the first row has a ground of its own, the words below it have none.
  let from = k + 1, rows = parts.slice(from);
  if (k === 0 && parts[0].from === 0 && mine(parts[0]) && at && at(0, 1).bg !== null && above[1]?.trim() && at(1, 2).bg === null) rows = [{ rows: parts[0].rows.slice(1) }, ...rows];
  else if (k >= 0) return null;
  rows = rows.filter((p) => p.rows.length && !step(p));
  return rows.length && (k >= 0 || above[0].startsWith("  ")) ? { text: unbroken(rows.flatMap((p, i) => [...(i ? [""] : []), ...p.rows]), cols), start: false } : null;
}
// Where the question begins on the screen, for whoever has no `above`.
function topOf(who, q, rows) {
  if (who === "claude") { const i = lastOf(rows, (r) => CLAUDE.test(r.trim()) || /^ {2}Ask( ·| {2})/.test(r) || r === "   Ready to code?"); return i - 1; }
  return who === "codex" ? lastOf(rows, (r) => r.startsWith("  " + q.title) || (q.title.startsWith("Queued") && r === "• " + q.title)) : -1;
}

// ---- Smaller parts
// Several questions in one: [how many, which]. Claude's tabs say it by their colour alone.
function ofMany(who, q, { rows, at }) {
  const m = /^Question (\d+)\/(\d+)$/.exec(q.title.replace(CLOCK, ""));
  if (m) return Number(m[2]) > 1 ? [Number(m[2]), Number(m[1])] : null;
  if (who !== "claude" || !at || (q.kind !== "choice" && q.kind !== "ticks")) return null;
  const i = lastOf(rows, (r) => /^ {2}Ask {2,}\S/.test(r)); if (i < 0) return null;
  const tabs = [...rows[i].slice(5).matchAll(/\S+(?: \S+)*/g)].map((t) => t.index + 5), now = tabs.findIndex((c) => at(i, c).inverse), n = tabs.length - 1;
  return n > 1 && now >= 0 && now < n ? [n, now + 1] : null;
}
const MISSING = /…\s*$|^\s*(?:[⋯…↑↓]|\.\.\.|\[…) ?\(?\+?\d+ (?:more )?(?:lines|rows)\b/m;
const UNKNOWN = { id: "", kind: "unknown", title: "", text: "", options: [], submit: null, line: null, held: false, cut: false };
// Not in sight: Claude is scrolled up, or Codex has laid its question aside. Then it still takes messages.
export const isFar = (rows) => /Waiting for your answer \(click\) ↓/.test(rows[lastOf(rows, (r) => r.trim())] ?? "");
function isFolded(rows) {
  const line = lastOf(rows, (r) => r.startsWith("›")), end = lastOf(rows, (r) => r.trim(), line - 1);
  return line > 0 && /^ {4}⇧← to answer$/.test(rows[end] ?? "") && /^ {2}\? \d+ questions?$/.test(rows[end - 1] ?? "") && rows[end - 2] === "• Queued follow-up inputs";
}

// agent: the name of its program. reading: { q, rows, cols, at, report }, what asks() said of this very picture. tall: what
// chattall.js said of it (left out: it's asked here). texts: what waits, [{ from, tool, name, text, old, now }]: Codex's
// calls and plan as waits() gives them, and the file of Claude's plan (from "file", tool ExitPlanMode, name: its path). Two
// marks of their own: done (it has its answer: never a source) and helper (a call of an agent it started). from may also be
// "hook" one day; nothing here takes such a text. above: the rows over the question. shown: the ids this phone tapped
// Show for. nameOf(path): a path as the workspace shows it; without it only a file's own name leaves.
// null: nothing is asked.
export function askOf({ agent, reading, tall, texts = [], above, isSecretName, mask, shown = [], nameOf = base }) {
  const who = knows(agent), { rows = [], cols = 0, at = null, report = null } = reading, screen = rows.map((r) => r.trimEnd());
  const wait = texts.filter((t) => !t.done).map((t) => (who === "codex" ? codexText(t) : t));
  let { q } = reading, part = null, why = null, got = {}, stops = true;
  if (q === null) {
    if (who === "codex" && isFolded(screen)) return finish({ ...UNKNOWN }, "far", false);
    if (who !== "agy" || report?.state !== "blocked" || !/^approve plan\b/i.test(report.msg ?? "")) return null;
    // Antigravity's plan has no dialog: a message is its answer.
    const plan = only(wait.filter((t) => t.tool === "plan")); stops = false;
    got = typeof plan?.text === "string" ? { whole: plan.text } : null;
    q = { ...UNKNOWN, id: hash(["plan", plan?.text ?? ""]), kind: "plan", title: "Approve plan" }; why = "message";
  } else if (q.kind === "unknown" || q.kind === "plan" && q.cut) {
    part = tall === undefined ? readTall(agent, { rows: screen, cols }) : tall;
    if (!part) { if (q.kind === "unknown") return finish({ ...UNKNOWN, ...(q.cut && { cut: true, more: q.more }) }, who === "claude" && isFar(screen) ? "far" : "unknown", true); got = null; }
    else {
      q = part.q; const text = part.form === "plan" ? planOf(part, wait) : null;
      got = text === null ? null : { whole: text };
    }
  } else {
    got = ABOUT[who]?.(q, { rows: screen, cols, texts: wait });
    if (got === undefined) why = "unknown";
  }
  // It says itself that words are missing, has a row the program cut at its end, or one that counts what it left out.
  if (q.cut && !part) got = null;
  if (got && !part && [q.title, q.text, ...q.options.flatMap((o) => [o.label, o.about])].some((t) => MISSING.test(t))) got = null;
  const long = (got?.whole?.length ?? 0) + (got?.changes ?? []).reduce((n, c) => n + c.path.length + c.lines.reduce((k, l) => k + l[3].length + 12, 0), 0);
  if (long > MOST) got = null;
  return finish(q, why === "unknown" ? why : q.held ? "held" : got === null ? "cut" : why, stops, got ?? {});

  function finish(question, reason, halts, { whole = null, changes = [] } = {}) {
    const open = [...shown].includes(question.id) && question.id !== "", masked = [];
    const locked = lockedIn(question, isSecretName, { cols, whole, changes });
    const shut = locked.length > 0 && !open;
    const cover = (where, text, width = 0, more = []) => { if (open || !text) return text; const c = covered(text, mask, width, more); for (const [from, n] of c.at) masked.push([where, from, n]); return c.text; };
    let out = { ...question, cut: question.cut || reason === "cut" }, text = null, files = [];
    if (out.cut) out.more = question.more ?? (who === "agy" && question.kind === "permission" ? "ctrl+g" : null);
    if (shut) out = { ...out, text: [...new Set(locked)].join("\n"), options: [] };
    else {
      out.title = cover("title", question.title); out.text = cover("text", question.text, cols);
      out.options = question.options.map((o) => ({ ...o, label: cover(o.n, o.label, 0, begun(o.label, question.text, mask, cols)), about: cover(`about ${o.n}`, o.about) }));
      if (out.line) out.line = cover("line", out.line);
      if (whole !== null) text = cover("whole", visible(whole));
    }
    files = changes.map((c) => {
      const one = { name: base(c.path), path: nameOf(c.path), new: c.new, whole: c.whole, lines: [], more: 0, secret: isSecretName(c.path), masked: [] };
      if (shut) return one;
      // A key may go over several lines: looked for in all of them, line by line covered.
      const all = c.lines.map((l) => visible(l[3])), marks = open ? [] : found(all.join("\n"), mask, 0); let from = 0;
      one.lines = c.lines.map(([sign, old, now], i) => {
        const l = all[i], here = marks.filter(([a, b]) => a < from + l.length && b > from).map(([a, b]) => [Math.max(0, a - from), Math.min(l.length, b - from)]); let done = "", k = 0;
        for (const [a, b] of here) { done += l.slice(k, a); one.masked.push([i, done.length, DOTS.length]); done += DOTS; k = b; }
        from += l.length + 1; return [sign, old, now, done + l.slice(k)];
      });
      return one;
    });
    let before = null;
    const helper = question.helper ?? null;                    // what it said itself isn't on this screen
    if (!helper && !(who === "codex" && question.kind === "plan") && !(part && part.form !== "plan")) {
      const over = above ?? screen.slice(0, Math.max(0, topOf(who, question, screen)));
      before = said(who, over, over.length && over[0] === screen[0] ? at : null, cols);
      if (before) before = { ...before, text: cover("before", visible(before.text)) };
    }
    const of = ofMany(who, question, { rows: screen, at });
    // Nobody says yes to dots: what's covered is opened first. What was said before isn't what's asked.
    const covers = shut || files.some((f) => f.masked.length) || masked.some(([where]) => where !== "before"), end = reason ?? (covers ? "secret" : null), keys = end === null;
    const k = keys ? hash([out.kind, out.title.replace(CLOCK, ""), out.text, out.options.map((o) => [o.n, o.label, o.about, o.ticked, o.lasting, o.own]), out.submit?.label ?? null, text, files, of, helper]) : null;
    return { q: out, whole: text, changes: files, of, helper, before, k, keys, why: end, stops: halts, masked };
  }
}
