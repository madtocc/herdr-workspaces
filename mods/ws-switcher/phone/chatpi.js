// One line of the file Pi keeps of a conversation, as events. chatrows.js makes the rows of them. The faces are those of
// chatclaude.js: files(id), kindOf(line), newReader(…).eventsOf(kind, line, pos), and for what a tap opens
// opened(callLine, resultLine, i), pictures(line) and textAt(line, i).
//
// Pi describes its file (docs/session-format.md of its package) and numbers the form in the first line. This is number 3,
// seen with 1.6.0. Any other is read as far as it can be, and counted.
// - The lines are a tree: each names the one it hangs on, and who goes back to an earlier message goes on from there in
//   the same file. The way back from the newest line is the conversation (`tree`). So every line gives an event, if only
//   its place, and what depends on the lines before is asked of the line it hangs on, never of the one above it.
// - Each automatic retry is saved as an error of its own. All are passed on: chatrows.js keeps the last, and none when
//   the work went on.
// - Pi has no questions of its own, but the examples it ships do (question.ts, questionnaire.ts, and permission-gate.ts for a
//   yes or no). They're read by their shape: a tool of the same name with another one is a step like any other.
// - Two sessions on one conversation look like somebody who went back. So the other one's words count as taken back.
// - An answer that ended in an error or was broken off may hold calls. They never ran.
// Pure: no files but in files(), no clock.

import fs from "node:fs";
import path from "node:path";
import { base, boxed, cut, hide, lineOf, locksIn, nameIn, picOf, program, prompt, starterOf, stepLine } from "./chatwords.js";

export const tree = true;
const FORM = 3;

// ---------------------------------------------------------------- where it is
// root: ~/.pi/agent/sessions, with a folder for each project and files named "<time>_<id>.jsonl" in it. An id is a UUID, or
// what a program chose. The newest one of that name, because a conversation may have been copied.
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
export function piFiles(root) {
  const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
  return (id) => {
    if (!ID.test(String(id))) return [];
    const found = [];
    for (const dir of names(root)) for (const f of names(path.join(root, dir))) if (f.endsWith(`_${id}.jsonl`) && f.indexOf("_") === f.length - id.length - 7) found.push([f, path.join(root, dir, f)]);
    found.sort(([a], [b]) => (a < b ? 1 : -1));
    return found.length ? [{ path: found[0][1], until: null, packed: false }] : [];
  };
}

// ---------------------------------------------------------------- lines
// Lines that say nothing of the conversation. They still have their place in the tree.
const BOOKS = new Set("model_change thinking_level_change usage context_edit custom label session_info branch_summary".split(" "));
export function kindOf(line) {
  const m = /^\{"type":"([a-z_]+)"/.exec(line.toString("latin1", 0, 80));
  if (m) return m[1];
  try { const o = JSON.parse(line.toString("utf8")); return typeof o?.type === "string" ? o.type : "?"; } catch { return "?"; }
}
const parse = (line) => { try { const o = JSON.parse(line.toString("utf8")); return o && typeof o === "object" ? o : null; } catch { return null; } };
const list = (c) => (Array.isArray(c) ? c.filter((b) => b && typeof b === "object") : typeof c === "string" ? [{ type: "text", text: c }] : []);
const str = (x) => (typeof x === "string" ? x : "");
const wordsOf = (c) => list(c).filter((b) => b.type === "text").map((b) => str(b.text)).join("\n");
const images = (c) => list(c).filter((b) => b.type === "image");
const picturesOf = (c, pos) => images(c).map((b, n) => picOf(pos, n, str(b.mimeType) || null, str(b.data)));

// ---------------------------------------------------------------- changes
// What an edit changed, as Pi saved it: a patch, or before it had one its own form, "+12 text", where a kept line has its
// old number. null when there's neither.
function savedLines(details) {
  const out = [];
  let old = 0, now = 0;
  if (str(details?.patch)) {
    let inside = false;
    for (const l of details.patch.split("\n")) {
      const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      if (at) { old = Number(at[1]); now = Number(at[2]); inside = true; }
      else if (inside && l[0] === "+") out.push(["+", null, now++, l.slice(1)]);
      else if (inside && l[0] === "-") out.push(["-", old++, null, l.slice(1)]);
      else if (inside && l[0] === " ") out.push([" ", old++, now++, l.slice(1)]);
    }
    return out;
  }
  if (!str(details?.diff)) return null;
  let more = 0; // lines added so far, less those taken out
  for (const l of details.diff.split("\n")) {
    const m = /^([+ -]) *(\d+) (.*)$/.exec(l);
    if (!m) continue;
    const n = Number(m[2]);
    if (m[1] === "+") { out.push(["+", null, n, m[3]]); more++; }
    else if (m[1] === "-") { out.push(["-", n, null, m[3]]); more--; }
    else out.push([" ", n, n + more, m[3]]);
  }
  return out;
}
const counted = (lines) => ({ plus: lines.filter(([s]) => s === "+").length, minus: lines.filter(([s]) => s === "-").length });
const linesOf = (s) => { s = str(s); return s ? (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n") : []; };

// ---------------------------------------------------------------- steps
const pathOf = (a) => str(a.path ?? a.file_path ?? a.file);
// Under such a name only the name says that its value is a key, so it stays beside it.
const KEYS = /key|secret|token|password/i;
// What was asked of a tool that isn't one for a single file, as a tap shows it.
function ranOf(a) {
  const { description, ...asked } = a, words = Object.values(asked);
  return typeof a.command === "string" ? a.command : words.length === 1 && typeof words[0] === "string" && !KEYS.test(Object.keys(asked)[0]) ? words[0] : JSON.stringify(asked, null, 2);
}
const FILED = { read: "read", edit: "edit", write: "write" };
const filed = (tool) => (Object.hasOwn(FILED, tool) ? FILED[tool] : null);

// out: what came back, once it's there.
function stepOf(tool, a, folder, isSecret, mask, out = null) {
  const about = str(a.description).trim(), what = filed(tool), named = (p) => base(hide(p, mask)); // a key may have a "/" in it
  const step = (what, text, more) => { const { line, masked } = stepLine(what, text || tool, folder, mask); return { step: { what, line, files: [], filesMore: 0, ...(masked ? { masked } : {}), ...more }, paths: [] }; };
  if (what) {
    const p = pathOf(a), secret = isSecret(p), s = step(what, named(p), secret ? { secret: true } : {});
    if (!p) return s;
    s.paths = [p];
    // What an edit changed is known once its result is there.
    if (!(secret && what === "read")) s.step.files = [{ name: nameIn(p, folder, mask), plus: what === "write" ? linesOf(a.content).length : 0, minus: 0 }];
    return s;
  }
  const kind = tool === "bash" || tool === "powershell" ? "run" : tool === "grep" || tool === "find" || tool === "ls" ? "search" : "tool", p = str(a.path);
  const secrets = [...new Set([...(kind === "search" && isSecret(p) ? [named(p)] : []), ...locksIn(kind, { ran: ranOf(a), about, out }, isSecret, mask).map(base)])];
  if (secrets.length) return step(kind, secrets.join(", "), { secret: true });
  return step(kind, kind === "run" ? about || program(hide(a.command, mask)) : kind === "search" ? str(a.pattern) || named(p) : about);
}

// What a step's row gets once what came back names a locked file: { secret, line }, or null.
function lockedBack(tool, a, out, folder, isSecret, mask) {
  if (filed(tool)) return null;
  const { secret, line, masked } = stepOf(tool, a, folder, isSecret, mask, out).step;
  return secret ? { secret, line, masked: masked === true } : null;
}

// ---------------------------------------------------------------- questions
const optionsOf = (x) => list(x).map((o) => ({ label: str(o.label), about: str(o.description), picked: false }));
const asked = (text, options) => ({ title: "", text, options: optionsOf(options), own: null, note: null });
// What a call asks the person, or null when it's no question in a shape that's known.
function asksOf(tool, a) {
  if (tool === "question" && str(a.question) && Array.isArray(a.options)) return [asked(a.question, a.options)];
  if (tool !== "questionnaire" || !Array.isArray(a.questions) || !a.questions.length || !a.questions.every((q) => str(q?.prompt) && Array.isArray(q.options))) return null;
  return a.questions.map((q) => asked(q.prompt, q.options));
}
// Lays the answers over what was asked. false: there's none.
function answered(asks, details) {
  const one = !Array.isArray(details?.answers), given = one ? [details] : details.cancelled ? [] : details.answers;
  let any = false;
  given.forEach((x) => {
    const q = asks[one ? 0 : list(details.questions).findIndex((y) => y.id === x?.id)], said = str(one ? x?.answer : x?.label), o = x?.wasCustom ? null : q?.options.find((y) => y.label === said);
    if (!q || !said) return;
    if (o) o.picked = true; else q.own = said;
    any = true;
  });
  return any;
}

// ---------------------------------------------------------------- the reader
class Reader {
  // by: who began the conversation, as ties knows it: { who, name }.
  constructor({ by = null, isSecretName = () => false, mask = () => [] } = {}) {
    Object.assign(this, { by, isSecret: isSecretName, mask });
    this.odd = 0; this.unknown = {}; this.threw = {};
    this.calls = new Map();  // open calls: id → { tool, args }
    // Lines after which the work goes on → how many calls had no result by then. A message that hangs on one was taken in
    // on the way, unless a result is missing: then the program was killed there. null: only the first message so far.
    this.works = new Map();
    this.first = true;       // nobody has said anything yet
    this.folder = null; this.last = null;
  }

  eventsOf(kind, line, pos) {
    if (!line.length) return [];
    const o = kind === "?" ? null : parse(line);
    if (!o) { this.odd++; return []; }
    let events;
    // Before form 2 the lines had no names: each hangs on the one before.
    const place = kind === "session" ? {} : { uuid: str(o.id) || `at ${pos}`, parent: o.id ? o.parentId ?? null : this.last };
    try { events = this.read(kind, o, pos, place); } catch { this.threw[kind] = (this.threw[kind] ?? 0) + 1; events = [{ e: "odd", line: lineOf(kind, this.mask, 40).line }]; }
    for (const x of events) if (x.e === "prompt") x.line = lineOf(x.text, this.mask).line;
    if (place.uuid) {
      this.last = place.uuid;
      if (!events.length) events = [{ e: "quiet" }];
    }
    const at = Date.parse(o.timestamp) || (typeof o.message?.timestamp === "number" ? o.message.timestamp : null);
    return events.map(({ e, i = 0, ...rest }, k) => ({ e, at, pos, len: line.length, i, ...(k === 0 ? place : {}), ...rest }));
  }

  count(what) { this.unknown[what] = (this.unknown[what] ?? 0) + 1; }

  read(kind, o, pos, { uuid, parent }) {
    if (kind === "session") {
      const form = o.version ?? 1;
      if (form !== FORM) this.count(`version ${cut(form, 20)}`);
      if (!str(o.cwd) || o.cwd === this.folder) return [];
      this.folder = o.cwd;
      return [{ e: "cwd", folder: o.cwd }];
    }
    const works = this.works.has(parent);
    if (kind === "message") return this.message(o.message ?? {}, pos, uuid, parent);
    if (works) this.works.set(uuid, this.works.get(parent));
    // Pi doesn't say whether it did that by itself.
    if (kind === "compaction") return [{ e: "note", what: "compacted", by: "itself", before: o.tokensBefore ?? null, after: null }];
    if (kind === "custom_message") return this.program(o, pos, works);
    if (BOOKS.has(kind)) return [];
    this.count(cut(kind, 40));
    return [{ e: "odd", line: lineOf(kind, this.mask, 40).line }];
  }

  message(m, pos, uuid, parent) {
    const works = this.works.has(parent), open = this.works.get(parent);
    if (m.role === "user") { const mid = open === 0; this.works.set(uuid, mid ? 0 : null); return this.sent(m, pos, mid); }
    if (m.role === "assistant") { if (m.stopReason === "toolUse") this.works.set(uuid, list(m.content).filter((b) => b.type === "toolCall").length); return this.said(m); }
    if (works) this.works.set(uuid, m.role === "toolResult" && open ? open - 1 : open);
    if (m.role === "toolResult") return this.result(m, pos);
    if (m.role === "bashExecution") return [{ e: "note", what: "command", line: `! ${str(m.command)}`.trim() }];
    if (m.role === "custom" || m.role === "hookMessage") return this.program(m, pos, works);
    if (!["system", "branchSummary", "compactionSummary"].includes(m.role)) { this.count(cut(`a message of ${m.role}`, 40)); return [{ e: "odd", line: lineOf(m.role, this.mask, 40).line }]; }
    return [];
  }

  sent(m, pos, mid) {
    const whose = this.first ? starterOf(this.by) : { by: "me", sure: true }, { by, name, sure } = whose;
    const events = boxed(wordsOf(m.content), { ...whose, mask: this.mask }), pics = picturesOf(m.content, pos);
    if (pics.length) { if (!events.length) events.push(prompt(by, "", { name: name ?? null, sure })); (events.find((x) => x.by === by) ?? events[0]).pics = pics; }
    if (events.length) this.first = false;
    return events.map((x, i) => ({ ...x, i, mid }));
  }
  // What an extension put in. What it doesn't show at the Mac, it doesn't show here.
  program(m, pos, mid) {
    const text = wordsOf(m.content).trim(), pics = picturesOf(m.content, pos);
    return m.display === true && (text || pics.length) ? [prompt("program", text, { name: str(m.customType) || null, pics, mid })] : [];
  }

  said(m) {
    const c = list(m.content), whole = !["error", "aborted"].includes(m.stopReason), ended = m.stopReason === "stop" || m.stopReason === "length", out = [];
    const end = ended ? c.findLastIndex((b) => b.type === "text" && str(b.text).trim()) : -1;
    c.forEach((b, i) => {
      if (b.type === "text") { const text = str(b.text).trim(); if (text) out.push({ e: "words", i, text, last: i === end }); }
      else if (b.type === "toolCall") { if (whole) out.push(this.call(b, i)); }
      else if (b.type !== "thinking") out.push({ e: "odd", i, line: lineOf(b.type, this.mask, 40).line });
    });
    if (whole) return out;
    const all = String(m.errorMessage ?? ""), { line } = lineOf(all, this.mask, 300);
    return [...out, m.stopReason === "aborted" ? { e: "stop", i: c.length, why: "person", line: null } : { e: "stop", i: c.length, why: /usage ?limit|quota|insufficient balance|usage balance|key limit/i.test(line) ? "limit" : "error", line }];
  }
  call(b, i) {
    const tool = str(b.name) || "?", args = b.arguments && typeof b.arguments === "object" ? b.arguments : {}, call = str(b.id);
    this.calls.set(call, { tool, args });
    const asks = asksOf(tool, args);
    if (asks) return { e: "call", i, call, tool, big: "question", row: { asks, state: null } };
    return { e: "call", i, call, tool, ...stepOf(tool, args, this.folder, this.isSecret, this.mask) };
  }

  result(m, pos) {
    const call = str(m.toolCallId), text = wordsOf(m.content), { tool, args } = this.calls.get(call) ?? { tool: str(m.toolName), args: {} }, what = filed(tool);
    this.calls.delete(call);
    // A command that was broken off is saved as one that failed, with these words behind what it had said.
    const state = !m.isError ? "ok" : text.trim() === "Blocked by user" ? "refused" : /(^|\n)(Command aborted|Operation aborted)\s*$/.test(text) ? "stopped" : "failed";
    const event = { e: "result", i: 0, call, state, out: Buffer.byteLength(text), pics: picturesOf(m.content, pos), files: null, filesMore: null, paths: null, row: null }, p = pathOf(args), asks = asksOf(tool, args);
    if (asks) return [{ ...event, row: { asks, state: state === "ok" && answered(asks, m.details) ? "answered" : "refused" } }];
    event.row = lockedBack(tool, args, text, this.folder, this.isSecret, this.mask);
    if (state !== "ok") return [what === "edit" || what === "write" ? { ...event, files: [], filesMore: 0, paths: [] } : event];
    const lines = what === "edit" && p ? savedLines(m.details) : null;
    return [lines ? { ...event, files: [{ name: nameIn(p, this.folder, this.mask), ...counted(lines) }], filesMore: 0, paths: [p] } : event];
  }
}
export const newReader = (options) => new Reader(options);

// ---------------------------------------------------------------- what a tap opens
const NOTHING = { ran: null, about: null, path: null, line: null, out: null, kept: true, changes: [], named: [], pics: [] };
export const pictures = (line) => { const o = parse(line); return images(o?.message?.content ?? o?.content).map((b) => ({ kind: str(b.mimeType) || null, data: Buffer.from(str(b.data), "base64") })); };
// Whole, unmasked, with full paths: chatopen.js masks, locks and cuts. i: the event's, of the call. pic: the number behind
// the place in a picture's name.
export function opened(callLine, resultLine, i) {
  const c = list(parse(callLine)?.message?.content)[i], m = resultLine ? parse(resultLine)?.message : null;
  if (c?.type !== "toolCall") return { ...NOTHING };
  const a = c.arguments && typeof c.arguments === "object" ? c.arguments : {}, what = filed(c.name), p = pathOf(a) || null, out = m ? wordsOf(m.content) : null, bad = m?.isError === true;
  const step = { ...NOTHING, about: str(a.description).trim() || null, out, kept: m?.details?.truncation?.truncated !== true, pics: resultLine ? pictures(resultLine).map((x, n) => ({ pic: n, ...x })) : [] };
  if (what === "read") return { ...step, path: p, line: Number(a.offset) || 1 };
  if (what === "write") return { ...step, path: p, out: bad ? out : null, changes: bad || !p ? [] : [{ path: p, new: false, whole: true, lines: linesOf(a.content).map((t, k) => ["+", null, k + 1, t]) }] };
  if (what === "edit") {
    const lines = bad || !p ? null : savedLines(m?.details);
    return { ...step, path: p, out: bad ? out : null, changes: lines ? [{ path: p, new: false, whole: false, lines }] : [], named: m && !bad && !lines && p ? [p] : [] };
  }
  return { ...step, ran: ranOf(a) };
}

// The whole text of a message or of words.
export function textAt(line, i) {
  const o = parse(line), m = o?.type === "message" ? o.message : o?.type === "custom_message" ? { ...o, role: "custom" } : null;
  if (m?.role === "user") return boxed(wordsOf(m.content), {})[i]?.text ?? null;
  if (m?.role === "custom" || m?.role === "hookMessage") return wordsOf(m.content).trim();
  const b = m?.role === "assistant" ? list(m.content)[i] : null;
  return b?.type === "text" ? str(b.text).trim() : null;
}
