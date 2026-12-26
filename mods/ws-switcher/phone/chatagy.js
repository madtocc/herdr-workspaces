// One line of the file Antigravity keeps of a conversation, as events. chatrows.js makes the rows of them. The faces are
// those of chatclaude.js: files(id), kindOf(line), newReader(…).eventsOf(kind, line, pos), and for what a tap opens
// opened(callLine, resultLine, i) and textAt(line, i).
//
// Antigravity says nowhere what its file holds, and it renamed its tools once already. So all that is known of it stands
// here, seen with 1.6.2 to 1.6.4, and what isn't known is counted and gives an event `odd`, never silence.
// - Beside transcript_full.jsonl lies a transcript.jsonl. It cuts long answers and messages, so it's never read.
// - One line holds the agent's words and all its calls. The results are the GENERIC lines right behind it, in the calls'
//   order, and nothing in them names their call. There may be fewer when the work was stopped.
// - A command left running has a result with the status RUNNING that never changes. That it ended comes later, in a line
//   of the system that names its task.
// - A file written whole is always "Created file.", also when it was there before. So nothing here is ever `new`.
// - Lines are numbered, and are only ever put behind. Who goes back (Esc Esc), or stops a message before anything came of
//   it, goes on with the number of the message that is taken back. So the numbers make a tree, and place() gives each line its
//   uuid and its parent. Two sessions on one conversation look the same: each goes on from what it had read. So the other
//   one's words count as taken back too, until it goes on itself, with the number behind its own last line.
// - An answer whose status is ERROR broke off on its way in. What it wanted to call never ran and is asked for again.
// Pure: no files but in files(), no clock.

import fs from "node:fs";
import path from "node:path";
import { base, boxed, hide, hostOf, lineOf, locksIn, nameIn, program, prompt, starterOf, stepLine } from "./chatwords.js";

// ---------------------------------------------------------------- where it is
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const ID = new RegExp(`^${UUID}$`);
// root: ~/.gemini/antigravity-cli/brain, the same folder for every account. Only the short file there: unreadable.
export function agyFiles(root) {
  return (id) => {
    if (!ID.test(String(id))) return [];
    const logs = path.join(root, id, ".system_generated", "logs"), full = path.join(logs, "transcript_full.jsonl");
    const is = (p) => { try { fs.lstatSync(p); return true; } catch (e) { return e.code !== "ENOENT" && e.code !== "ENOTDIR"; } };
    if (is(full)) return [{ path: full, until: null, packed: false }];
    if (is(path.join(logs, "transcript.jsonl"))) throw Object.assign(new Error("unreadable"), { word: "unreadable" });
    return [];
  };
}

// ---------------------------------------------------------------- lines
export function kindOf(line) {
  const m = /^\{"step_index":\d+,"source":"[A-Z_]*","type":"([A-Z_]+)"/.exec(line.toString("latin1", 0, 160));
  if (m) return m[1];
  try { const o = JSON.parse(line.toString("utf8")); return typeof o?.type === "string" ? o.type : "?"; } catch { return "?"; }
}
const parse = (line) => { try { const o = JSON.parse(line.toString("utf8")); return o && typeof o === "object" ? o : null; } catch { return null; } };
const list = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (typeof x === "string" ? x : "");
const time = (s) => Date.parse(s ?? "") || null;

// A result's text without its times, which stand above it, sometimes twice.
const bodyOf = (s) => str(s).replace(/^(?:(?:Created|Completed) At: [^\n]*(?:\n|$))+/, "");
const doneAt = (s) => time(/^(?:Created At: [^\n]*\n)?Completed At: ([^\n]*)/.exec(str(s))?.[1]);

// What the person sent stands in a tag of its own, with things the program adds behind it.
function sentIn(content) {
  const s = str(content), a = s.indexOf("<USER_REQUEST>"), end = "</USER_REQUEST>";
  if (a < 0) return s.trim();
  const from = a + 14, sure = s.indexOf(`${end}\n<`, from), b = sure >= 0 ? sure : s.lastIndexOf(end);
  const text = s.slice(from, b < from ? undefined : b).trim();
  // In its plan mode the program puts this before each message by itself, and explains it behind.
  return b >= 0 && s.indexOf("\n/plan is a [Slash Command]:", b) >= 0 ? text.replace(/^\/plan\s+/, "") : text;
}
const fileOf = (uri) => { const s = str(uri); if (!s.startsWith("file://")) return s; try { return decodeURIComponent(s.slice(7)); } catch { return s.slice(7); } };
// They lie as files, and only the message or step that names one opens it. Their size only the disk knows. Antigravity writes them
// before the line, but up to a second after the time the line says, so that counts as the same moment.
const LATE = 5000;
const filesAt = (o) => list(o?.media).map((m, n) => ({ pic: n, kind: str(m?.mime_type) || null, path: fileOf(m?.uri), size: null, at: Math.max(time(o.created_at), doneAt(o.content)) + LATE }));
const picturesOf = (o, pos) => filesAt(o).map(({ pic, kind, ...disk }) => ({ pic: `${pos.toString(36)}-${pic}`, kind, w: null, h: null, size: null, disk }));

// A message of the system's: { from, text, task, state }. from: who sent it, a task by its name. null when the line has none.
function noticeOf(content) {
  const m = /^\[Message\] timestamp=\S+ sender=(\S+) priority=\S+ content=([\s\S]*?)(?:\n<\/SYSTEM_MESSAGE>)?(?![\s\S])/m.exec(str(content).trimEnd());
  if (!m) return null;
  const [, from, text] = m, end = /^Task id "([^"]+)" (finished|was canceled) with result:\n*/.exec(text);
  if (!end) return { from, text: text.trim(), task: null, state: null };
  const out = text.slice(end[0].length), code = /^Command exited with code (-?\d+)/m.exec(out.slice(0, 2000))?.[1];
  return { from, text: out, task: end[1], state: end[2] !== "finished" ? "stopped" : code && code !== "0" ? "failed" : "finished" };
}

// ---------------------------------------------------------------- steps
const linesOf = (s) => { s = str(s); return s ? (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n") : []; };
// Under such a name only the name says that its value is a key, so it stays beside it.
const KEYS = /key|secret|token|password/i;
// What was asked of a tool that isn't one for a single file, as a tap shows it: its one word, or all of it by name.
function ranOf(tool, a) {
  const { toolSummary, toolAction, ...asked } = a, words = Object.values(asked);
  return tool === "run_command" ? str(a.CommandLine) : words.length === 1 && typeof words[0] === "string" && !KEYS.test(Object.keys(asked)[0]) ? words[0] : JSON.stringify(asked, null, 2);
}

const pathOf = (a) => str(a.Path ?? a.AbsolutePath ?? a.TargetFile);
const editsOf = (a) => (Array.isArray(a.Edits) ? a.Edits : Array.isArray(a.ReplacementChunks) ? a.ReplacementChunks : [a]).map((e) => [str(e?.Target ?? e?.TargetContent), str(e?.Replacement ?? e?.ReplacementContent)]);
const SEVERAL = /^Made (?!1 )\d+ replacements .*\(\+(\d+)\/-(\d+) lines\)/;
const contentOf = (a) => str(a.Content ?? a.CodeContent);
const said = (a) => str(a.toolSummary).trim();

// Old and new text as lines, each with its sign. No numbers: none are saved. As few changed lines as there can be, unless
// it's so long that working it out would hold others up.
const MOST = 1e6, ALL = 4e6; // for one change, and for all of a call
const hunks = (a) => { const room = { left: ALL }; return editsOf(a).map((e) => hunk(e, room)); };
function hunk([old, now], room) {
  const a = linesOf(old), b = linesOf(now), out = [], put = (sign, t) => out.push([sign, null, null, t]);
  let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) put(" ", a[s++]);
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const n = a.length - e - s, m = b.length - e - s;
  let i = 0, j = 0;
  if (n && m && n * m <= Math.min(MOST, room.left)) {
    room.left -= n * m;
    // left[i * w + j]: how many lines the rest of both still has in common.
    const w = m + 1, left = new Uint32Array((n + 1) * w), ids = new Map(), id = (t) => { if (!ids.has(t)) ids.set(t, ids.size); return ids.get(t); }; // a line's number is compared faster than the line
    const p = Uint32Array.from(a.slice(s, s + n), id), q = Uint32Array.from(b.slice(s, s + m), id);
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) left[x * w + y] = p[x] === q[y] ? left[(x + 1) * w + y + 1] + 1 : Math.max(left[(x + 1) * w + y], left[x * w + y + 1]);
    while (i < n && j < m) {
      if (p[i] === q[j]) { put(" ", a[s + i]); i++; j++; }
      else if (left[(i + 1) * w + j] >= left[i * w + j + 1]) put("-", a[s + i++]);
      else put("+", b[s + j++]);
    }
  }
  while (i < n) put("-", a[s + i++]);
  while (j < m) put("+", b[s + j++]);
  for (let k = a.length - e; k < a.length; k++) put(" ", a[k]);
  return out;
}
const counted = (hunks) => { let plus = 0, minus = 0; for (const h of hunks) for (const [sign] of h) if (sign === "+") plus++; else if (sign === "-") minus++; return { plus, minus }; };

// The tools by name, the older ones beside the newer: what kind of step it is, and its line. What's cut out of something
// has its dots before. Where there's no word of the agent's own it's the tool's name: no sentence is made up here.
const READ = { what: "read", file: true }, EDIT = { what: "edit", file: true }, WRITE = { what: "write", file: true };
const TOOLS = {
  run_command: { what: "run", line: (a, mask) => said(a) || program(hide(a.CommandLine, mask)) },
  read_file: READ, view_file: READ,
  edit_file: EDIT, replace_file_content: EDIT, multi_replace_file_content: EDIT,
  write_file: WRITE, write_to_file: WRITE,
  grep_search: { what: "search", line: (a, mask) => a.Query ?? base(hide(a.SearchPath, mask)) },
  find_by_name: { what: "search", line: (a, mask) => a.Pattern ?? base(hide(a.SearchDirectory, mask)) },
  list_dir: { what: "search", line: (a, mask) => base(hide(a.DirectoryPath ?? a.Path, mask)) },
  search_web: { what: "web", line: (a) => a.query },
  read_url_content: { what: "web", line: (a, mask) => hostOf(a.Url, mask) },
};
const toolOf = (name) => (Object.hasOwn(TOOLS, name) ? TOOLS[name] : null);

// out: what came back, once it's there.
function stepOf(tool, a, folder, isSecret, mask, out = null) {
  const t = toolOf(tool), step = (what, text, more) => { const { line, masked } = stepLine(what, text || said(a) || tool, folder, mask); return { step: { what, line, files: [], filesMore: 0, ...(masked ? { masked } : {}), ...more }, paths: [] }; };
  if (!t?.file) {
    // What's looked for isn't said when it's looked for in a file that holds secrets.
    const what = t?.what ?? "tool", secrets = [...new Set([...[a.SearchPath].filter((p) => typeof p === "string" && isSecret(p)).map((p) => hide(p, mask)), ...locksIn(what, { ran: ranOf(tool, a), about: said(a), out }, isSecret, mask)].map(base))];
    return secrets.length ? step(what, secrets.join(", "), { secret: true }) : step(what, t ? t.line(a, mask) : said(a));
  }
  const p = pathOf(a), secret = isSecret(p), s = step(t.what, base(hide(p, mask)), secret ? { secret: true } : {});
  if (!p) return s;
  s.paths = [p];
  const n = t === EDIT ? counted(hunks(a)) : { plus: t === WRITE ? linesOf(contentOf(a)).length : 0, minus: 0 };
  if (!(secret && t === READ)) s.step.files = [{ name: nameIn(p, folder, mask), ...n }];
  return s;
}

// What a step's row gets once what came back names a locked file: { secret, line }, or null.
function lockedBack(c, out, folder, isSecret, mask) {
  if (toolOf(c.tool)?.file) return null;
  const { secret, line, masked } = stepOf(c.tool, c.args, folder, isSecret, mask, out).step;
  return secret ? { secret, line, masked: masked === true } : null;
}

// Refused by the person, or by a rule of theirs. Only the person's own no ends the turn.
const DENIED = /^permission check failed for /;
const byPerson = (o) => o.status === "CANCELED" || (DENIED.test(str(o.error)) && /: user denied permission to /.test(o.error));
function stateOf(o) {
  if (o.status === "CANCELED") return "stopped";
  if (o.status === "ERROR") return DENIED.test(str(o.error)) && !/timed out waiting for user/.test(o.error) ? "refused" : "failed";
  return o.exit_code != null && o.exit_code !== 0 ? "failed" : "ok";
}

// ---------------------------------------------------------------- questions, plans, agents
const asksOf = (a) => list(a.questions).map((q) => ({ title: "", text: str(q?.question), options: list(q?.options).map((o) => ({ label: str(o?.label ?? o), about: str(o?.description), picked: false })), own: null, note: null }));
// The answers stand below each other, "A1: " and so on, an option by its whole label, several with commas between, and words
// of the person's own behind them. One they passed over says so in the program's words.
function answered(asks, body) {
  let any = false, from = 0;
  const s = `\n${body}`, starts = asks.map((_, k) => { const mark = `\nA${k + 1}: `, at = s.indexOf(mark, from); if (at >= 0) from = at + mark.length; return at < 0 ? null : [at, from]; });
  asks.forEach((q, k) => {
    if (!starts[k]) return;
    const next = starts.slice(k + 1).find(Boolean);
    let left = s.slice(starts[k][1], next?.[0]).trim();
    if (left === "User Skipped") return;
    const longest = [...q.options].sort((x, y) => y.label.length - x.label.length);
    for (let o; left && (o = longest.find((x) => x.label && !x.picked && (left === x.label || left.startsWith(`${x.label}, `)))); left = left.slice(o.label.length + 2)) o.picked = true;
    q.own = left || null;
    any ||= !!left || q.options.some((o) => o.picked);
  });
  return any;
}
// A plan is a file that it writes, or writes anew in part, with a request for an answer. The answer is the next message.
const asksBack = (a) => a.ArtifactMetadata?.RequestFeedback === true;
// Nothing in the file says what became of a plan. These words take it, after any others it counts as changed. What the
// agent does then may show it was the other way round: it writes the plan again, or goes to work on another file.
const YES = /^(approved?|lgtm|looks good|go (ahead|on)|proceed|yes|ok(ay)?|aprovado|pode (ir|seguir)|sim)\b/i;

// A text after its edits, or null when they don't fit it.
function rewritten(text, edits) {
  for (const [old, now] of edits) { const at = old ? text.indexOf(old) : -1; if (at < 0) return null; text = text.slice(0, at) + now + text.slice(at + old.length); }
  return text;
}

const agentsOf = (a, mask) => (list(a.Subagents).length ? a.Subagents : [a]).map((s) => ({ kind: "sub", for: lineOf(s?.Role || s?.Description || s?.Prompt || "", mask).line, name: str(s?.Name) || null, type: str(s?.TypeName) || null, model: null, state: "works", ms: null, steps: null, tokens: null, conv: null }));

// ---------------------------------------------------------------- the reader
class Reader {
  // by: who began the conversation, as ties knows it: { who, name }. folder: where it runs, because the file doesn't say.
  constructor({ by = null, folder = null, isSecretName = () => false, mask = () => [] } = {}) {
    Object.assign(this, { by, folder, isSecret: isSecretName, mask });
    this.odd = 0; this.unknown = {}; this.threw = {};
    this.open = [];          // calls whose results come next
    this.tasks = new Map();  // a task in the background, or an agent's conversation → its call
    this.first = true;       // nobody has said anything yet
    this.works = false;      // the turn goes on: something was asked or called, and no last words came
    this.stopped = false;    // the person stopped it, and that was said already
    this.plan = null;        // the plan that was shown last: { call, path, text, state, sure, n, answer }, the last two are numbers of lines
    this.way = [];           // the lines from the start to the newest: { n, uuid }
    this.ends = [];          // other ways that were left: each one's lines
    this.two = false;        // two sessions write here
    this.compacts = false;   // the person asked for that, and it isn't done yet
  }

  eventsOf(kind, line, pos) {
    if (!line.length) return [];
    const o = kind === "?" ? null : parse(line);
    if (!o) { this.odd++; return []; }
    const place = this.place(o, pos);
    let events;
    try { events = this.read(o, pos); } catch { this.threw[kind] = (this.threw[kind] ?? 0) + 1; events = [{ e: "odd", line: lineOf(kind, this.mask, 40).line }]; }
    for (const x of events) if (x.e === "prompt") x.line = lineOf(x.text, this.mask).line;
    if (this.folder && !this.told) { this.told = true; events.unshift({ e: "cwd", folder: this.folder }); }
    if (!events.length) events = [{ e: "quiet" }];
    const at = time(o.created_at);
    return events.map(({ e, i = 0, at: own, ...rest }, k) => ({ e, at: e === "quiet" ? null : own ?? at, pos, len: line.length, i, ...(k === 0 ? place : {}), ...rest }));
  }

  // Where a line hangs. back: a message that takes the place of an earlier one.
  place(o, pos) {
    const last = this.way.at(-1), n = Number.isInteger(o.step_index) ? o.step_index : (last?.n ?? -1) + 1, uuid = `at ${pos}`;
    this.back = false;
    if (last && n !== last.n + 1) {
      // A number that goes on where another way ended: the other session's. Below the newest one that could be somebody
      // going back as well, unless two are known to write here.
      const k = n > last.n || this.two ? this.ends.findLastIndex((w) => w.at(-1).n === n - 1) : -1;
      if (k >= 0) { const [way] = this.ends.splice(k, 1); this.ends.push(this.way); this.way = way; this.two = true; }
      else if (n <= last.n) {
        this.ends.push(this.way); this.back = o.type === "USER_INPUT";
        this.way = this.way.slice(0, this.way.findIndex((x) => x.n >= n));
        this.plan = !this.plan || this.plan.n >= n ? null : this.plan.answer >= n ? { ...this.plan, state: "waits", sure: false, answer: null } : this.plan;
      }
    }
    const parent = this.way.at(-1)?.uuid ?? null;
    this.way.push({ n, uuid });
    return { uuid, parent };
  }

  read(o, pos) {
    switch (o.type) {
      case "USER_INPUT": return this.sent(o, pos);
      case "PLANNER_RESPONSE": return this.said(o, pos);
      case "GENERIC": return this.result(o, pos);
      case "SYSTEM_MESSAGE": return this.notice(o);
      case "CHECKPOINT": { const by = this.compacts ? "person" : "itself"; this.compacts = false; return [{ e: "note", what: "compacted", by, before: null, after: null }]; }
      case "ERROR_MESSAGE": return [this.error(str(o.error) || str(o.content))];
    }
    this.count(String(o.type).slice(0, 40));
    return [{ e: "odd", line: lineOf(o.type ?? "?", this.mask, 40).line }];
  }
  count(what) { this.unknown[what] = (this.unknown[what] ?? 0) + 1; }
  error(words) {
    this.open = [];
    const all = words.replace(/^Error: /, "").replace(/^API error \(attempt \d+\): /, ""), { line } = lineOf(all, this.mask, 300);
    return { e: "stop", why: /quota|usage limit|RESOURCE_EXHAUSTED/i.test(words) ? "limit" : "error", line };
  }

  sent(o, pos) {
    // Calls without a result, and somebody writes again: the work was broken off.
    const mid = this.works && !this.open.length && !this.back, whose = this.first ? starterOf(this.by) : { by: "me", sure: true }, { by, name, sure } = whose;
    const text = sentIn(o.content), pics = picturesOf(o, pos);
    // The one command of the program's own that it saves, as if it were a message. Nobody answers it.
    if (o.source === "USER_EXPLICIT" && /^\/compact(\s|$)/.test(text)) {
      this.open = []; this.works = false; this.compacts = true;
      return [{ e: "note", what: "command", line: text }, ...(this.back ? [{ e: "explicit", i: 1, leaf: null }] : [])];
    }
    const events = o.source === "USER_EXPLICIT" ? boxed(text, { ...whose, mask: this.mask }) : text ? [prompt("unknown", text)] : [];
    if (pics.length) { if (!events.length) events.push(prompt(by, "", { name: name ?? null, sure })); (events.find((x) => x.by === by) ?? events[0]).pics = pics; }
    this.open = [];
    if (!events.length) return [];
    this.first = false; this.works = true; this.stopped = false;
    events.forEach((x, i) => { x.i = i; x.mid = mid; });
    if (this.back) events.push({ e: "explicit", i: events.length, leaf: null });
    if (this.plan?.state !== "waits") return events;
    this.plan.answer = this.way.at(-1).n;
    return [...events, this.became(YES.test(text) ? "taken" : "changed", events.length)];
  }
  // What came of the plan shown last.
  became(state, i) { this.plan.state = state; return { e: "result", i, call: this.plan.call, state: "ok", out: 0, pics: [], files: null, filesMore: null, paths: null, row: { state } }; }

  said(o, pos) {
    const calls = o.status === "ERROR" ? [] : list(o.tool_calls), text = str(o.content).trim(), out = [];
    this.open = []; this.stopped = false;
    this.works = calls.length > 0;
    if (text) out.push({ e: "words", i: 0, text, last: !calls.length && o.status === "DONE" });
    calls.forEach((c, k) => out.push(...this.call(c, k, calls.length, pos)));
    if (o.status === "ERROR") out.push({ ...this.error(str(o.error)), i: 1 });
    if (o.status === "CANCELED") { this.works = false; out.push({ e: "stop", i: 1 + calls.length, why: "person", line: null }); }
    return out;
  }

  call(c, k, n, pos) {
    const tool = str(c?.name) || "?", a = c?.args && typeof c.args === "object" ? c.args : {}, call = `${pos.toString(36)}.${k}`, event = { e: "call", i: k + 1, call, tool }, open = { call, tool, args: a };
    this.open.push(open);
    if (tool === "ask_question") return [{ ...event, big: "question", row: { asks: asksOf(a), state: null } }];
    const t = toolOf(tool), p = t?.file ? pathOf(a) : "", was = this.plan;
    if (asksBack(a) && p) {
      const text = t === WRITE ? contentOf(a) : t === EDIT && was?.path === p ? rewritten(was.text, editsOf(a)) : null;
      if (text !== null) {
        const before = was?.state === "waits" ? [this.became("none", n + 1 + k)] : was?.state === "taken" && was.path === p && !was.sure ? [this.became("changed", n + 1 + k)] : [];
        open.plan = this.plan = { call, path: p, text, state: "waits", sure: false, n: this.way.at(-1).n, answer: null };
        return [...before, { ...event, big: "plan", row: { text, note: null, state: null } }];
      }
    }
    if (tool === "invoke_subagent") {
      open.agents = agentsOf(a, this.mask);
      return open.agents.map((row, j) => ({ ...event, i: j ? n + 1 + 100 * (k + 1) + j : event.i, call: j ? `${call}#${j}` : call, big: "agent", row }));
    }
    const step = { ...event, ...stepOf(tool, a, this.folder, this.isSecret, this.mask) };
    if (!was || was.state === "waits" || (t !== EDIT && t !== WRITE) || p === was.path) return [step];
    was.sure = true;
    return was.state === "changed" ? [step, this.became("taken", n + 1 + k)] : [step];
  }

  result(o, pos) {
    const c = this.open.shift();
    if (!c) { this.count("a result without a call"); return []; }
    const body = bodyOf(o.content), state = stateOf(o), stop = byPerson(o) && !this.stopped ? [{ e: "stop", i: 1000, why: "person", line: null }] : [];
    const event = { e: "result", i: 0, at: doneAt(o.content), call: c.call, state, out: Buffer.byteLength(body), pics: picturesOf(o, pos), files: null, filesMore: null, paths: null, row: null };
    if (stop.length) { this.stopped = true; this.works = false; }
    if (!c.agents && !c.plan && c.tool !== "ask_question") event.row = lockedBack(c, body, this.folder, this.isSecret, this.mask);
    if (o.status === "RUNNING") {
      const task = /task id: (\S+)/.exec(body)?.[1];
      if (task) this.tasks.set(task, c);
      return [{ ...event, background: true, row: { background: true, ...event.row } }];
    }
    if (c.tool === "ask_question") {
      const asks = asksOf(c.args), any = answered(asks, body);
      event.row = { asks, state: state === "ok" && any ? "answered" : "refused" };
    } else if (c.plan) {
      event.row = { state: state === "ok" ? "waits" : "none" };
      if (state !== "ok" && this.plan === c.plan) this.plan = null;
    } else if (c.agents) return [...this.began(c, body, event, state), ...stop];
    else if (state === "ok") {
      // The same text changed in several places: only its result knows how many lines that were.
      const n = toolOf(c.tool) === EDIT && !c.args.Edits ? SEVERAL.exec(body.split("\n")[0]) : null, p = pathOf(c.args);
      if (n && p) Object.assign(event, { files: [{ name: nameIn(p, this.folder, this.mask), plus: Number(n[1]), minus: Number(n[2]) }], filesMore: 0, paths: [p] });
    } else if (toolOf(c.tool) === EDIT || toolOf(c.tool) === WRITE) Object.assign(event, { files: [], filesMore: 0, paths: [] });
    return [event, ...stop];
  }

  // Agents it started: their conversations' names stand in the result, in order.
  began(c, body, event, state) {
    const ids = [...body.matchAll(new RegExp(`"conversationId":\\s*"(${UUID})"`, "g"))].map((m) => m[1]);
    return c.agents.map((_, j) => {
      const call = j ? `${c.call}#${j}` : c.call;
      if (ids[j]) this.tasks.set(ids[j], { ...c, call, agent: c.agents[j] });
      return { ...event, i: j, call, row: state === "ok" ? { state: "works", conv: ids[j] ? `agy:${ids[j]}` : null } : { state: state === "failed" ? "failed" : "stopped" } };
    });
  }

  notice(o) {
    const m = noticeOf(o.content);
    if (!m) return []; // a reminder for the agent
    const mid = this.works, c = this.tasks.get(m.task ?? m.from), told = { e: "told", i: 1, call: c?.call ?? null, state: null, line: "", text: null, mid, row: null };
    const line = c ? stepOf(c.tool, c.args, this.folder, this.isSecret, this.mask).step.line : "";
    if (m.task) {
      this.tasks.delete(m.task);
      // What the command said in the end takes the place of what it had said when it was left running.
      const end = c ? [{ e: "result", i: 0, call: c.call, state: { finished: "ok" }[m.state] ?? m.state, out: Buffer.byteLength(m.text), pics: [], files: null, filesMore: null, paths: null, background: true, row: { background: true, ...(!c.agent && lockedBack(c, m.text, this.folder, this.isSecret, this.mask)) } }] : [];
      this.works = true;
      return [...end, { ...told, state: m.state, line }];
    }
    if (c?.tool === "schedule") { this.tasks.delete(m.from); this.works = true; return [{ ...told, state: "finished", line }]; }
    if (c?.agent) {
      this.works = true;
      return [{ ...told, state: "finished", line: c.agent.for, row: { state: "finished" } }, ...(m.text ? [{ ...prompt("agent", m.text, { name: c.agent.for || null, conv: ID.test(m.from) ? `agy:${m.from}` : null, mid: true }), i: 2 }] : [])];
    }
    // Still running, or everything has stopped: nothing a person needs to read.
    if (c || m.from === "system") return [];
    if (!ID.test(m.from)) { this.count("a message from an unknown sender"); return []; }
    this.works = true;
    return m.text ? [prompt("agent", m.text, { conv: `agy:${m.from}`, mid })] : [];
  }
}
export const newReader = (options) => new Reader(options);

// ---------------------------------------------------------------- what a tap opens
const NOTHING = { ran: null, about: null, path: null, line: null, out: null, kept: true, changes: [], named: [], pics: [] };
const CUT = /^<truncated \d+ (?:of \d+ )?(?:bytes|lines)[^<>\n]*>$/m;
// Whole, unmasked, with full paths: chatopen.js masks, locks and cuts. i: the event's, of the call. For a message only its
// pictures. pic: the number behind the place in a picture's name.
export function opened(callLine, resultLine, i) {
  const from = parse(callLine), c = list(from?.tool_calls)[i - 1], o = resultLine ? parse(resultLine) : null;
  if (!c) return { ...NOTHING, pics: filesAt(from) };
  const a = c.args && typeof c.args === "object" ? c.args : {}, t = toolOf(c.name), p = t?.file ? pathOf(a) || null : null;
  const out = !o ? null : o.type === "SYSTEM_MESSAGE" ? noticeOf(o.content)?.text ?? null : bodyOf(o.content), bad = o != null && o.type === "GENERIC" && stateOf(o) !== "ok";
  const step = { ...NOTHING, about: said(a) || null, path: p, out, kept: !CUT.test(out ?? ""), pics: filesAt(o) };
  if (t === READ) return { ...step, line: Number(a.StartLine) || 1 };
  if (t === EDIT || t === WRITE) {
    const whole = t === WRITE && a.Append !== true;
    const changes = bad ? [] : t === EDIT ? hunks(a).map((lines) => ({ path: p, new: false, whole: false, lines }))
      : [{ path: p, new: false, whole, lines: linesOf(contentOf(a)).map((text, k) => ["+", null, whole ? k + 1 : null, text]) }];
    // Changed in several places alike, it's one change here: then the result's own words say in how many.
    return { ...step, out: bad || SEVERAL.test(out ?? "") ? out : null, changes };
  }
  return { ...step, ran: ranOf(c.name, a) };
}
export const pictures = (line) => filesAt(parse(line));

// The whole text of a message, words or a plan. null for a plan written anew in part: its line has only that part.
export function textAt(line, i) {
  const o = parse(line);
  if (!o) return null;
  if (o.type === "USER_INPUT") return (o.source === "USER_EXPLICIT" ? boxed(sentIn(o.content), {})[i]?.text : sentIn(o.content)) ?? null;
  if (o.type === "SYSTEM_MESSAGE") return noticeOf(o.content)?.text ?? null;
  if (o.type !== "PLANNER_RESPONSE") return null;
  if (i === 0) return str(o.content).trim();
  const c = list(o.tool_calls)[i - 1];
  return c && toolOf(c.name) === WRITE && asksBack(c.args ?? {}) ? contentOf(c.args) : null;
}
