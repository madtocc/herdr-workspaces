// Codex's conversations: which files one is kept in, and a line of them as events. chatrows.js makes the rows of them,
// chatcodexopen.js what a tap on a step opens.
//
//   const files = codexFiles(`${home}/.codex`);  files(id) → [{ path, until, back, packed }], oldest first
//   const reader = newReader({ by, isSecretName, mask });   one for each conversation, through all of its files
//   reader.eventsOf(kindOf(line), line, pos)          a list, [] for nothing. It never throws
//   reader.odd, reader.unknown, reader.threw          lines that can't be read, kinds nobody knows, lines we failed on
//
// Codex documents its server and not its file. What's known of it stands here, seen with 0.180.0 and with what it made of
// its older files; anything else is counted or gives an event `odd`, never silence.
// - What happened stands in lines `item_completed`: a message, a command with what came back, a change, a plan. The lines
//   `response_item` are what went to the model, so most is there a second time, among much that Codex adds by itself. Only
//   two things are taken from them: a call, because a step that still runs has no other line, and pictures.
// - A call is mostly a script (`exec`) that runs any number of tools. It becomes a step at once, and the first item that
//   comes out of it takes that step over. An item can come long after its script ended: the command went on, and Codex
//   looked after it (`write_stdin`, `wait`), which is no step.
// - A question that waits for its answer is only in such a script; the answer has a line of its own. One that doesn't wait
//   is a message with `questions`, and its answer the person's next message.
// - When the person goes back to an earlier message, Codex goes on in a new file and says up to which byte the older one
//   counts (`history_base`), or nothing when they went back to the very first. The new one has the same id in its name and
//   one of its own behind it. A fork has another id and says where it goes on from in the same way.
// - Words it was saying when it was stopped, and what a call would have brought when it was killed, are saved nowhere.
// - A sub-agent's file begins with a copy of the conversation above it, up to `subagent_history_start_ordinal`.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { no } from "./chatfile.js";
import { base, boxed, hide, hider, hostOf, lineOf, locksIn, nameIn, picOf, prompt, secretsIn, starterOf, stepLine, within } from "./chatwords.js";

const FILES = 20;        // changed files that a step names
const HEAD = 420;        // bytes in which a line says what it is
const FIRST = 4 << 20;   // a first line is never longer
export const NEEDS = "22.15"; // the first Node that opens a packed one

// ---------------------------------------------------------------- the files of a conversation
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const NAME = /^rollout-([\dT-]{19})-([0-9a-f-]{36})(?:_([0-9a-f-]{36}))?\.jsonl(\.zst)?$/;
const gone = (e) => e.code === "ENOENT" || e.code === "ENOTDIR";

export function codexFiles(root, unpack = zlib.zstdDecompressSync) {
  const bases = new Map(); // a file's `history_base`, which never changes: path and inode → it, or null
  // Every file there is: { path, when, id, own, packed }. id: its conversation. own: what another file calls it by.
  const all = () => {
    const out = [];
    const walk = (dir, deep) => {
      let list;
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (gone(e)) return; throw no("unreadable"); }
      for (const f of list) {
        if (f.isDirectory() && deep < 3) { walk(path.join(dir, f.name), deep + 1); continue; }
        const m = NAME.exec(f.name);
        if (m) out.push({ path: path.join(dir, f.name), when: m[1], id: m[2], own: m[3] ?? m[2], packed: !!m[4] });
      }
    };
    walk(path.join(root, "sessions"), 0);
    walk(path.join(root, "archived_sessions"), 0);
    return out;
  };
  // The newest name wins. While Codex packs one it's there twice: then the plain one, which is whole until it's gone.
  const newest = (list) => list.reduce((a, b) => (!a || b.when > a.when || (b.when === a.when && a.packed && !b.packed) ? b : a), null);

  const baseOf = (f) => {
    let fd;
    try { fd = fs.openSync(f.path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) { if (gone(e)) throw e; throw no("unreadable"); }
    try {
      const s = fs.fstatSync(fd), key = `${f.path} ${s.ino}`;
      if (!s.isFile()) throw no("unreadable");
      if (bases.has(key)) return bases.get(key);
      const line = f.packed ? firstOf(unpacked(fd)) : firstLine(fd);
      if (!line) return null; // Nothing whole in it yet.
      const found = JSON.parse(line.toString("utf8"))?.payload?.history_base;
      const of = found && ID.test(found.thread_id) && Number.isSafeInteger(found.end_byte_offset) && found.end_byte_offset >= 0 ? { own: found.thread_id, until: found.end_byte_offset } : null;
      if (bases.size > 200) bases.clear();
      bases.set(key, of);
      return of;
    } catch (e) { if (e.word) throw e; throw no("unreadable"); } finally { fs.closeSync(fd); }
  };
  const unpacked = (fd) => {
    if (!unpack) throw Object.assign(no("node"), { needs: NEEDS });
    return unpack(fs.readFileSync(fd));
  };

  const chain = (id) => {
    const there = all(), same = there.filter((x) => x.id === id);
    const mine = [...new Set(same.map((x) => x.own))].map((own) => newest(same.filter((x) => x.own === own))).sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
    const last = newest(mine), counts = new Map(), others = []; // of each file it goes on from: up to where
    for (let f = last, seen = new Set(); f && !seen.has(f.own);) {
      seen.add(f.own);
      const from = baseOf(f);
      f = from && newest(there.filter((x) => x.own === from.own));
      if (!f || seen.has(f.own)) break;
      counts.set(f.own, from.until);
      if (f.id !== id) others.unshift({ path: f.path, until: from.until, back: false, packed: f.packed });
    }
    // What was taken back stays: every older file of it, also those that nothing goes on from.
    const list = [...others, ...mine.filter((f) => f !== last).map((f) => ({ path: f.path, until: counts.get(f.own) ?? 0, back: true, packed: f.packed })), ...(last ? [{ path: last.path, until: null, back: false, packed: last.packed }] : [])];
    if (!unpack && list.some((f) => f.packed)) throw Object.assign(no("node"), { needs: NEEDS });
    return list;
  };

  return (id) => {
    if (!ID.test(String(id))) return []; // Before any file is touched.
    // Packed or unpacked between looking and opening: the other form is there now.
    try { return chain(id); } catch (e) { if (e.word) throw e; }
    try { return chain(id); } catch (e) { throw e.word ? e : no("unreadable"); }
  };
}
const firstOf = (b) => { const end = b.indexOf(10); return end < 0 ? null : b.subarray(0, end); };
function firstLine(fd) {
  for (let size = 64 << 10; ; size *= 4) {
    const b = Buffer.allocUnsafe(size), n = fs.readSync(fd, b, 0, size, 0), line = firstOf(b.subarray(0, n));
    if (line || n < size || size >= FIRST) return line;
  }
}

// ---------------------------------------------------------------- what kind of line it is
// "item/CommandExecution", "event_msg/task_complete", "response_item/function_call", "turn_context".
export function kindOf(line) {
  const h = line.toString("latin1", 0, Math.min(line.length, HEAD));
  const m = /^\{"timestamp":"[^"]*",(?:"ordinal":\d+,)?"type":"(\w+)","payload":\{(?:"type":"(\w+)")?/.exec(h);
  if (m && m[2] !== "item_completed") return m[2] ? `${m[1]}/${m[2]}` : m[1];
  const item = m && /"item":\{"type":"(\w+)"/.exec(h);
  if (item) return `item/${item[1]}`;
  // Written in another order than all we know: slower, but right.
  try {
    const o = JSON.parse(line.toString("utf8")), p = o?.payload;
    if (typeof o?.type !== "string") return "?";
    if (p?.type === "item_completed") return `item/${p.item?.type ?? "?"}`;
    return typeof p?.type === "string" ? `${o.type}/${p.type}` : o.type;
  } catch { return "?"; }
}
const ordinalOf = (line) => { const m = /^\{"timestamp":"[^"]*","ordinal":(\d+)/.exec(line.toString("latin1", 0, 80)); return m ? Number(m[1]) : null; };

// Kinds that are known and say nothing of the conversation. Any other is counted, because one day it may.
const BOOKS = new Set(("item/Reasoning event_msg/thread_settings_applied event_msg/thread_goal_updated response_item/additional_tools response_item/compaction response_item/configuration_update "
  + "response_item/reasoning response_item/web_search_call compacted inter_agent_communication_metadata token_usage_record world_state").split(" "));

// ---------------------------------------------------------------- small readings, also for chatcodexopen.js
export const list = (x) => (Array.isArray(x) ? x : []);
export const wordsOf = (content) => (typeof content === "string" ? content : list(content).filter((p) => typeof p?.text === "string").map((p) => p.text).join("\n"));
export const pathOf = (p) => { p = String(p ?? ""); if (!p.startsWith("file://")) return p; try { return decodeURIComponent(p.slice(7)); } catch { return p.slice(7); } };
export const shell = (c) => (Array.isArray(c) ? (c.length === 3 && /^-l?i?c$/.test(c[1]) ? String(c[2]) : c.join(" ")) : String(c ?? ""));
// A whole path stays as it is: made shorter, "://" would be ":/" and the password in it no key any more.
// So does one that's longer than any path can be.
export const fileIn = (p, folder) => (!p ? "" : p.length > 4096 || /^\/(?!.*\/\.\.?(?:\/|$))/s.test(p) ? String(p) : path.resolve(folder || "/", String(p)));
const plain = (s) => String(s ?? "").replace(/^mcp__/, "").replace(/[_-]+/g, " ").trim();
const parsed = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s) ?? {}; } catch { return {}; } };
const lengthOf = (d) => (d && Number.isFinite(d.secs) ? Math.round(d.secs * 1000 + (d.nanos ?? 0) / 1e6) : null);
const linesIn = (s) => { s = String(s ?? ""); return s ? s.split("\n").length - (s.endsWith("\n") ? 1 : 0) : 0; };
// What came back from a call, without the lines that Codex puts before it.
export function outOf(p) {
  const s = typeof p.output === "string" ? p.output : list(p.output).filter((x) => typeof x?.text === "string").map((x) => x.text).join("");
  return s.replace(/^Script \w[^\n]*\n(?:Wall time [^\n]*\n)?(?:Output:\n)?/, "");
}
const headOf = (p) => (typeof p.output === "string" ? p.output : String(list(p.output)[0]?.text ?? "")).slice(0, 400);

// The pictures in a line, in order: { kind, data }, data in base64. `<place>-<n>` is the n-th of them.
export function picturesIn(o) {
  const p = o?.payload ?? {}, it = p.item ?? {};
  const url = (u) => { const m = /^data:([\w/+.-]+);base64,/.exec(String(u ?? "")); return m ? { kind: m[1], data: String(u).slice(m[0].length) } : null; };
  const from = p.type === "item_completed"
    ? (it.type === "McpToolCall" ? list((it.result?.Ok ?? it.result)?.content).map((x) => (x?.type === "image" && x.data ? { kind: x.mimeType ?? x.mime_type ?? null, data: String(x.data) } : null))
      : it.kind === "image_gen.generation" || it.type === "ImageGeneration" ? [typeof it.result === "string" && it.result ? url(it.result) ?? { kind: "image/png", data: it.result } : null]
      : list(it.content).map((x) => (x?.type === "image" ? url(x.image_url ?? x.url) : null)))
    : [...list(p.content), ...list(p.output)].map((x) => (x?.type === "input_image" ? url(x.image_url) : null));
  return from.filter(Boolean);
}
// Which pictures of a script's result a step has: part 0 all of them, any other its own one.
export const cutOf = (pics, part) => (part > 0 ? pics.slice(part - 1, part) : pics);
const picsOf = (o, pos) => picturesIn(o).map(({ kind, data }, n) => picOf(pos, n, kind, data));

// ---------------------------------------------------------------- the scripts that call tools
// A value as JavaScript has it at `at`: { value, end }, or null when it isn't plain enough. Nothing is ever run.
export function literal(s, at) {
  const space = () => { for (let m; (m = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(s.slice(at, at + 2000))); at += m[0].length); };
  const text = () => {
    const q = s[at++];
    let out = "";
    for (; at < s.length; at++) {
      const c = s[at];
      if (c === q) { at++; return out; }
      if (c === "\n" && q !== "`") return null;
      if (c === "$" && q === "`" && s[at + 1] === "{") return null;
      if (c !== "\\") { out += c; continue; }
      const e = s[++at], hex = e === "x" ? /^[0-9a-f]{2}/i.exec(s.slice(at + 1, at + 3)) : e === "u" ? /^(?:[0-9a-f]{4}|\{[0-9a-f]{1,6}\})/i.exec(s.slice(at + 1, at + 9)) : null;
      if (hex) { const n = parseInt(hex[0].replace(/[{}]/g, ""), 16); out += n <= 0x10ffff ? String.fromCodePoint(n) : ""; at += hex[0].length; } else out += { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "" }[e] ?? e ?? "";
    }
    return null;
  };
  const value = (deep) => {
    space();
    const c = s[at];
    if (c === '"' || c === "'" || c === "`") { const t = text(); return t === null ? undefined : t; }
    if (c === "[" || c === "{") {
      if (deep > 12) return undefined;
      const out = c === "[" ? [] : {}, end = c === "[" ? "]" : "}";
      for (at++; ;) {
        space();
        if (s[at] === end) { at++; return out; }
        if (c === "[") { const v = value(deep + 1); if (v === undefined) return undefined; out.push(v); } else {
          const key = /["']/.test(s[at] ?? "") ? text() : (/^[\w$]+/.exec(s.slice(at, at + 100)) ?? [null])[0];
          if (key === null) return undefined;
          if (!/["']/.test(s[at - 1])) at += key.length;
          space();
          if (s[at++] !== ":") return undefined;
          const v = value(deep + 1);
          if (v === undefined) return undefined;
          Object.defineProperty(out, key, { value: v, enumerable: true, configurable: true, writable: true });
        }
        space();
        if (s[at] === ",") at++; else if (s[at] !== end) return undefined;
      }
    }
    const w = /^(?:-?\d+(?:\.\d+)?|true|false|null)\b/.exec(s.slice(at, at + 40));
    if (!w) return undefined;
    at += w[0].length;
    return JSON.parse(w[0]);
  };
  const v = value(0);
  return v === undefined ? null : { value: v, end: at };
}
// Every value a script gives to `key`, as far as it stands there whole: `"ls " + folder` doesn't.
export function argsIn(code, key) {
  const out = [];
  for (const m of String(code).matchAll(new RegExp(`(?:^|[^\\w$])["']?${key}["']?\\s*[:=]\\s*(?=["'\`\\[{\\d-])`, "g"))) {
    const v = literal(code, m.index + m[0].length);
    if (v && /^\s*(?:[,;})\]]|$)|^[ \t]*\n/.test(code.slice(v.end, v.end + 200))) out.push(v.value);
  }
  return out;
}
export const argIn = (code, key) => argsIn(code, key)[0] ?? null;
const toolsIn = (code) => [...new Set([...String(code).matchAll(/\btools(?:\.([A-Za-z_]\w*)|\[["']([\w-]+)["']\])/g)].map((m) => m[1] ?? m[2]))];
// The files a patch names.
const patchFiles = (text) => [...String(text ?? "").matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)].map((m) => ({ how: m[1].toLowerCase(), path: m[2].trim() }));

// ---------------------------------------------------------------- steps
// The first line of a command that does something.
export function startOf(command) {
  const all = String(command ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const l = all.find((x) => !/^(#|set [-+]|export \w+=\S*$|cd \S+$)/.test(x)) ?? all[0] ?? "";
  return l.replace(/^(?:cd (?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;)\s*)+(?=\S)/, "");
}
// What was asked of a step, whole, as a tap shows it (chatcodexopen.js): of a call, and of an item, which says it better.
export const pretty = (x) => { if (typeof x === "string") try { x = JSON.parse(x); } catch { return x; } return x == null ? "" : JSON.stringify(x, null, 2); };
export function ranOf(p) {
  if (p.type === "custom_tool_call") return String(p.input ?? "");
  const args = p.type === "function_call" ? parsed(p.arguments) : {}, cmd = args.cmd ?? args.command;
  return cmd ? shell(cmd) : pretty(p.arguments ?? "");
}
// null: it doesn't say, and what its call has stands.
export function ranBy(it) {
  if (it.type === "CommandExecution") return shell(it.command);
  if (it.type === "McpToolCall") return pretty(it.arguments);
  if (it.kind === "image_gen.generation" || it.type === "ImageGeneration") return String(it.revisedPrompt ?? it.revised_prompt ?? "");
  return null;
}
// What a call is said to be for, and what an item says came back.
export function aboutOf(p) {
  const a = p.type === "custom_tool_call" ? argIn(String(p.input ?? ""), "justification") : p.type === "function_call" ? parsed(p.arguments).justification : null;
  return typeof a === "string" ? a : "";
}
export function backOf(it) {
  if (it.type === "CommandExecution") return String(it.aggregated_output ?? [it.stdout, it.stderr].filter(Boolean).join("\n"));
  if (it.type === "McpToolCall") return wordsOf((it.result?.Ok ?? it.result)?.content) || (it.error ? pretty(it.error) : "");
  return it.failure ? pretty(it.failure) : "";
}
// The step, locked when what a tap shows of it names a locked file. said: as locksIn() takes it.
function lockedBy(x, said, is, mask) {
  const names = x.step ? locksIn(x.step.what, said, is, mask).map(base) : [], had = x.step?.secret ? x.step.line.split(", ") : [];
  return names.length ? { ...x, step: { ...x.step, secret: true, line: [...new Set([...had, ...names])].join(", ") } } : x;
}
// Its line is whole here: lined() makes the short one of it. What's cut out of something has its dots before.
const step = (what, line, more) => ({ step: { what, line, files: [], filesMore: 0, ...more }, paths: [] });
const lined = (step, folder, mask) => { const { line, masked } = stepLine(step.what, step.line, folder, mask); return { ...step, line, ...(masked ? { masked } : {}) }; };

function commandStep(command, acts, folder, isSecret, mask) {
  const secrets = secretsIn(command, isSecret, mask), shown = hider(command, mask), known = acts.length > 0 && acts.every((a) => ["read", "search", "list_files"].includes(a?.type));
  const what = !known ? "run" : acts.every((a) => a.type === "read") ? "read" : "search";
  const paths = what === "read" ? [...new Set(acts.map((a) => fileIn(a.path ?? a.name, folder)))] : [];
  if (!secrets.length) secrets.push(...paths.filter(isSecret).map((p) => hide(p, mask)));
  if (secrets.length) return { ...step(what, [...new Set(secrets.map(base))].join(", "), { secret: true }), paths };
  const names = [...new Set(acts.map((a) => (a.type === "read" ? base(shown(a.name ?? a.path)) : a.type === "search" ? shown(a.query) || base(shown(a.path)) : base(shown(a.path)))).filter(Boolean))];
  return { ...step(what, known && names.length ? names.join(", ") : startOf(hide(command, mask))), paths };
}
function changeStep(files, folder, isSecret, mask) {
  const secrets = files.flatMap((f) => [f.path, f.from]).filter((p) => p && isSecret(p));
  const s = step(files.length && files.every((f) => f.how === "add") ? "write" : "edit", (secrets.length ? secrets : files.map((f) => f.path)).map((p) => base(hide(p, mask))).join(", "), secrets.length ? { secret: true } : {});
  s.step.files = files.slice(0, FILES).map((f) => ({ name: nameIn(f.path, folder, mask), plus: f.plus ?? 0, minus: f.minus ?? 0, ...(f.how === "add" ? { new: true } : {}) }));
  s.step.filesMore = Math.max(0, files.length - FILES);
  s.paths = files.map((f) => f.path);
  return s;
}
export function changesOf(it) {
  const all = Array.isArray(it.changes) ? it.changes.map((c) => [c?.path, c]) : Object.entries(it.changes ?? {});
  return all.map(([p, c]) => {
    const how = c?.type ?? c?.kind?.type ?? "update", diff = String(c?.unified_diff ?? c?.diff ?? ""), text = String(c?.content ?? c?.diff ?? "");
    const f = { path: pathOf(c?.move_path || p), from: c?.move_path ? pathOf(p) : null, how, diff, text, plus: 0, minus: 0 };
    if (how === "add") f.plus = linesIn(text); else if (how === "delete") f.minus = linesIn(text);
    // Signs count only inside a part: a line that begins with "--" is a line like any other there.
    else for (const [sign] of diffLines(diff)) { if (sign === "+") f.plus++; else if (sign === "-") f.minus++; }
    return f;
  });
}
// The lines of a unified diff: [[sign, old, now, text]].
export function diffLines(diff) {
  const out = [];
  let old = 0, now = 0, inside = false;
  for (const l of String(diff ?? "").split("\n")) {
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h) { [old, now, inside] = [Number(h[1]), Number(h[3]), true]; continue; }
    if (!inside || !l) continue;
    if (l[0] === "+") out.push(["+", null, now++, l.slice(1)]);
    else if (l[0] === "-") out.push(["-", old++, null, l.slice(1)]);
    else if (l[0] === " ") out.push([" ", old++, now++, l.slice(1)]);
  }
  return out;
}

// "/root/garden/tap" is "tap". The one all began with is only called "root", which says nothing to anybody.
const agentName = (p, mask) => (hide(p, mask).split("/").filter(Boolean).pop() ?? "").replace(/^root$/, "");
const mcpStep = (server, tool, mask) => step("tool", `${plain(hide(server, mask))}: ${plain(hide(tool, mask))}`);
// What only looks after something else, or whose words stand in a line of their own. It's no step.
const ASIDE = new Set("wait wait_agent multi_agent_v1__wait_agent collaboration__wait_agent clock__curr_time curr_time list_agents collaboration__list_agents request_user_input_async send_message_to_user_async".split(" "));

// A call, before anything is known of what it did: { ask } a question, { hide: true } no step, else { step, paths }.
function callStep(name, space, args, code, folder, isSecret, mask) {
  const own = name.replace(/^(?:collaboration|multi_agent_v\d+|message_user|clock)__/, "");
  const get = (key) => (args ? args[key] : argIn(code, key));
  if (/^mcp/.test(space ?? "")) return mcpStep(space, name, mask);
  if (name.startsWith("mcp__")) { const [, server, ...tool] = hide(name, mask).split("__"); return mcpStep(server, tool.join(" "), mask); }
  if (own === "request_user_input") return { ask: list(get("questions")) };
  if (own === "write_stdin") return get("chars") ? step("tool", get("chars")) : { hide: true };
  if (ASIDE.has(name) || ASIDE.has(own)) return { hide: true };
  if (own === "exec_command" || own === "shell" || own === "shell_command") {
    const command = shell(get(own === "exec_command" ? "cmd" : "command") ?? ""), files = patchFiles(/\bapply_patch\b/.test(command) ? command : "");
    if (files.length) return changeStep(files.map((f) => ({ ...f, path: fileIn(f.path, folder) })), folder, isSecret, mask);
    return { ...commandStep(command || startOf(hide(code, mask)), [], fileIn(get("workdir") || folder, folder), isSecret, mask), command };
  }
  if (own === "apply_patch") {
    const files = patchFiles(code ?? args?.input).concat(code ? patchFiles(argIn(code, "input") ?? argIn(code, "patch") ?? code.replace(/\\n/g, "\n")) : []);
    return changeStep([...new Map(files.map((f) => [f.path, { ...f, path: fileIn(f.path, folder) }])).values()], folder, isSecret, mask);
  }
  if (/^(?:spawn|close|resume|interrupt)_agent$|^(?:send_input|send_message|followup_task)$/.test(own)) {
    const sent = get("message"), to = get("task_name") ?? get("target");
    return step("agent", own === "spawn_agent" ? get("task_name") || (sent && !/^gAAAA/.test(sent) ? sent : own) : ID.test(to) ? own : agentName(to, mask) || own);
  }
  if (own === "view_image") { const p = get("path"); return { ...step("read", base(hide(p, mask)) || own, p && isSecret(p) ? { secret: true } : {}), paths: p ? [fileIn(p, folder)] : [] }; }
  if (name === "web__run" || space === "web") return step("web", get("q") || get("query") || hostOf(get("url"), mask) || "web");
  if (own === "sleep") return step("tool", `sleep ${Math.round((Number(get("duration_ms")) || 0) / 1000)} s`);
  if (own === "update_plan") { const now = list(get("plan")).find((x) => x?.status === "in_progress"); return step("tool", get("explanation") || now?.step || own); }
  return step("tool", (args && (args.title || args.query)) || own);
}
// A script with several tools shows the first that's a step. One without any still ran.
const TOOLS = 20; // different ones of a script that are looked at
function scriptStep(code, folder, isSecret, mask) {
  const names = toolsIn(code).slice(0, TOOLS), all = names.map((n) => callStep(n, null, null, code, folder, isSecret, mask));
  if (!names.length) return step("run", startOf(hide(code, mask)));
  return all.find((x) => x.ask) ?? all.find((x) => x.step) ?? { hide: true };
}

// Whether the commands of a script had ended when it did. Codex doesn't give each a line of its own, so its time says it: a
// command that goes on lets its script go only after as long as it may wait.
function finished(x, head) {
  const wall = /^Wall time ([\d.]+) seconds/m.exec(head)?.[1], waits = x.code === null ? [] : argsIn(x.code, "yield_time_ms").filter(Number.isFinite);
  return x.code !== null && wall !== undefined && Number(wall) * 1000 < 0.95 * (waits.length ? Math.min(...waits) : 10000);
}
const exitOf = (text) => [...text.slice(-4000).matchAll(/"exit_code":\s*(-?\d+)|exited with code (-?\d+)/g)].some((m) => Number(m[1] ?? m[2]) !== 0);

const STATE = { completed: "ok", failed: "failed", declined: "refused", interrupted: "stopped", cancelled: "stopped" };
// An item that's a step: { step, paths, state, out, ms, tool }, or null for what's none.
function itemStep(it, folder, isSecret, mask) {
  const state = STATE[it.status] ?? "ok", size = (s) => Buffer.byteLength(typeof s === "string" ? s : s == null ? "" : JSON.stringify(s));
  switch (it.type) {
    case "CommandExecution": {
      const at = pathOf(it.cwd) || folder;
      return { tool: "exec_command", ...commandStep(shell(it.command), list(it.parsed_cmd), at, isSecret, mask), state, out: size(it.aggregated_output ?? [it.stdout, it.stderr].filter(Boolean).join("\n")), ms: lengthOf(it.duration) };
    }
    case "FileChange": {
      const s = changeStep(changesOf(it), folder, isSecret, mask);
      if (state === "failed" || state === "refused") { s.step.files = []; s.step.filesMore = 0; s.paths = []; }
      return { tool: "apply_patch", ...s, state, out: size(it.stdout) + size(it.stderr), ms: null };
    }
    case "McpToolCall": { const r = it.result?.Ok ?? it.result; return { tool: it.tool, ...mcpStep(it.server, it.tool, mask), state: r?.isError ? "failed" : state, out: size(wordsOf(r?.content)) + size(it.error), ms: lengthOf(it.duration) }; }
    case "ImageView": { const p = pathOf(it.path); return { tool: "view_image", ...step("read", base(hide(p, mask)), isSecret(p) ? { secret: true } : {}), paths: p ? [fileIn(p, folder)] : [], state: "ok", out: 0, ms: null }; }
    case "WebSearch": break;
    case "Extension":
      if (it.kind === "web.search") break;
      if (it.kind === "clock.sleep") return { tool: it.kind, ...step("tool", `sleep ${Math.round((it.durationMs ?? 0) / 1000)} s`), state: "ok", out: 0, ms: it.durationMs ?? null };
      if (it.kind === "image_gen.generation") return { tool: it.kind, ...step("tool", it.revisedPrompt || "image"), state: it.failure ? "failed" : state, out: 0, ms: null };
      return { tool: String(it.kind ?? "?"), ...step("tool", it.kind ?? "?"), state, out: 0, ms: null };
    case "ImageGeneration": return { tool: "image_gen", ...step("tool", it.revised_prompt || "image"), state, out: 0, ms: null };
    case "SubAgentActivity": return it.kind === "completed" ? null : { tool: it.kind, ...step("agent", agentName(it.agent_path, mask) || it.kind), state: "ok", out: 0, ms: null };
    case "CollabAgentToolCall": {
      if (it.tool === "wait") return null;
      const name = list(it.receiver_agents).map((a) => a?.agent_nickname).filter(Boolean).join(", ");
      return { tool: it.tool, ...step("agent", (it.tool === "spawn_agent" && it.prompt) || name || it.tool), state, out: 0, ms: null };
    }
    default: return undefined;
  }
  const a = it.action ?? {}, what = a.pattern || hostOf(a.url, mask) || it.query || a.query || list(a.queries)[0] || "web";
  return { tool: "web", ...step("web", what), state, out: size(it.results), ms: null };
}

// ---------------------------------------------------------------- questions
const asksOf = (questions) => list(questions).map((q) => ({
  title: String(q?.header ?? ""), text: String(q?.question ?? q?.title ?? ""),
  options: list(q?.options).map((o) => ({ label: String(typeof o === "string" ? o : o?.label ?? ""), about: String(o?.description ?? ""), picked: false })), own: null, note: null,
}));
const NONE = "None of the above"; // Codex adds this one itself.
// Puts the answers to a question in: what's one of its choices is picked, a note stands beside it, the rest is own words.
function answer(ask, answers) {
  const own = [];
  let note = null;
  for (const a of answers.map(String)) {
    const n = /^user_note: ([\s\S]*)$/.exec(a), o = ask.options.find((x) => x.label === a);
    if (n) note = n[1].trim() || null; else if (o) o.picked = true; else if (a !== NONE && a.trim()) own.push(a.trim());
  }
  if (ask.options.some((o) => o.picked) || own.length) ask.note = note; else own.push(...(note ? [note] : [NONE]));
  ask.own = own.join(", ") || null;
}

const answeredWith = ({ questions, answers }) => { const asks = asksOf(questions); for (const a of answers) answer(asks[a.n], [a.answer]); return asks; };

// The answers to questions that didn't wait stand in the person's next message, in a tag of Codex's own.
const REPLY = ["<send_user_message_question_reply>", "</send_user_message_question_reply>"];
const inReplies = (text) => { const all = []; within(text, ...REPLY, (p) => { all.push(p.slice(REPLY[0].length, -REPLY[1].length).trim()); return ""; }); return all; };
const repliesIn = (text) => inReplies(text).flatMap((t) => list(parsed(t))).filter((r) => r && typeof r === "object").map((r) => { const at = parsed(r.questionItemId); return { answer: String(r.answer ?? ""), item: Array.isArray(at) ? at[1] : null, n: Array.isArray(at) ? Number(at[2]) || 0 : 0 }; });

// ---------------------------------------------------------------- texts
// What a line has the reader show whole, each with its part of the line. The reader and textAt() go the same way.
const KNOWN = new Set(["text", "input_text", "image", "local_image", "skill", "mention"]);
// Answers to a question belong to its row, and only words beside them are a message. kept: that question isn't there, so the
// answers are all there is.
function promptsOf(it, how, kept = false) {
  return boxed(within(wordsOf(it.content), ...REPLY, (whole) => { const all = repliesIn(whole); return !all.length ? whole : kept ? all.map((r) => r.answer).join("\n") : ""; }), how);
}
const KEPT = 60; // the first part of a line whose answers were kept
function reviewOf(r) {
  if (typeof r === "string") return r.trim();
  return [r?.overall_explanation, ...list(r?.findings).map((f) => [f?.title, f?.body].filter(Boolean).join("\n"))].filter(Boolean).join("\n\n").trim();
}
// An asked question may stand in its message as text, too.
const ASKED = 200; // titles and options that are looked for there
function saidWith(it) {
  const text = wordsOf(it.content).trim();
  let rest = text;
  for (const s of list(it.questions).flatMap((q) => [q?.title, ...list(q?.options)]).slice(0, ASKED)) if (typeof s === "string" && s) rest = rest.split(s).join("");
  return list(it.questions).length && !/[\p{L}\p{N}]{2}/u.test(rest) ? "" : text;
}
// What sub-agents answered, in the call that waited for them or ended them: [{ thread, name, text }].
const reportsOf = (it) => Object.entries(it.agents_states ?? {}).filter(([, s]) => typeof s?.completed === "string" && s.completed.trim())
  .map(([thread, s]) => ({ thread, name: list(it.receiver_agents).find((a) => a?.thread_id === thread)?.agent_nickname ?? null, text: s.completed.trim() }));
function messageOf(p) {
  const s = wordsOf(p.content), at = s.indexOf("\nPayload:\n");
  return { type: /^Message Type: (\w+)/.exec(s)?.[1] ?? "", text: (at < 0 ? (/^Message Type: /.test(s) ? "" : s) : s.slice(at + 10)).trim() };
}
export function textAt(line, i) {
  let o;
  try { o = JSON.parse(line.toString("utf8")); } catch { return ""; }
  const p = o?.payload ?? {}, it = p.item ?? {};
  if (p.type === "agent_message") return messageOf(p).text;
  if (it.type === "UserMessage") return promptsOf(it, {}, i >= KEPT)[i % KEPT]?.text ?? "";
  if (it.type === "AgentMessage") return saidWith(it);
  if (it.type === "Plan") return String(it.text ?? "").trim();
  if (it.type === "HookPrompt") return list(it.fragments).map((f) => f?.text ?? "").join("\n").trim();
  if (it.type === "ExitedReviewMode") return reviewOf(it.review_output ?? it.review);
  if (it.type === "CollabAgentToolCall") return reportsOf(it)[i - 2]?.text ?? "";
  return "";
}

// ---------------------------------------------------------------- the reader
const LIMIT = /limit|quota/i;
const KEEP = 200;        // commands that go on behind their scripts, or may

class Reader {
  // by: who began the conversation, as ties knows it: { who, name }. What isn't known is said with the first message.
  constructor({ by = null, isSecretName = () => false, mask = () => [] } = {}) {
    this.by = by; this.isSecret = isSecretName; this.mask = mask;
    this.odd = 0; this.unknown = {}; this.threw = {};
    this.folder = null; this.metas = 0; this.first = true;
    this.copied = -1;           // lines before this one are the conversation above
    this.above = null;          // a sub-agent's: whose words its messages are
    this.calls = new Map();     // calls that nothing came of yet: id → { id, code, command, taken, drew, hide, asks, shows }
    this.over = [];             // commands whose script is over, the last ones
    this.cells = new Map();     // a script that went on → its call
    this.asked = new Map();     // questions that didn't wait: their message's id → { questions, answers: [{ n, answer, pos }] }
    this.told = new Set();      // what sub-agents answered, once each
    this.plan = null;           // the last one, until the next message says what became of it: { id, pos: that message's }
    this.start = 0;             // where the file began that's read now
    this.ids = new Set();       // whose files were read
    this.pics = null;           // a message's pictures: they stand in the line before it, which is at `picsAt`: { pos, len }
    this.picsAt = null;
    this.open = false;          // a turn runs
    this.begun = false;         // and somebody spoke in it
    this.failed = false;        // nothing came since the last error
    this.tokens = null; this.held = null;
  }

  eventsOf(kind, line, pos) {
    if (!line.length || BOOKS.has(kind)) return [];
    if (kind === "?") { this.odd++; return []; }
    if (this.copied >= 0 && kind !== "session_meta") { const n = ordinalOf(line); if (n !== null && n < this.copied) return []; this.copied = -1; }
    if (kind === "event_msg/token_count") { const m = /"last_token_usage":\{[^{}]*"total_tokens":(\d+)/.exec(line.toString("latin1")); if (m) this.tokens = Number(m[1]); return []; }
    const len = line.length;
    let events, at = null;
    if (kind === "turn_context") events = this.moved(line);
    else if (kind === "response_item/message" && !line.includes('"input_image"')) return [];
    else {
      let o;
      try { o = JSON.parse(line.toString("utf8")); } catch { this.odd++; return []; }
      const p = o?.payload;
      if (!p || typeof p !== "object") { this.odd++; return []; }
      at = p.completed_at_ms ?? (Date.parse(o.timestamp) || null);
      try { events = this.read(kind, o, p, pos, at, len); } catch { this.threw[kind] = (this.threw[kind] ?? 0) + 1; events = [{ e: "odd", line: kind.replace(/^item\//, "") }]; }
      if (!events) { this.unknown[kind] = (this.unknown[kind] ?? 0) + 1; events = kind.startsWith("item/") ? [{ e: "odd", line: lineOf(kind.slice(5), this.mask, 40).line }] : []; }
    }
    for (const x of events) if (x.e !== "stop" && x.e !== "cwd" && x.e !== "end") this.failed = false;
    for (const x of events) if (x.e === "prompt") x.line = lineOf(x.text, this.mask).line;
    let out = events.map(({ e, i = 0, at: own, ...rest }) => ({ e, at: own ?? at, pos, len, i, ...rest }));
    // A compaction that began its turn: the person asked for it when the turn then ends with nothing else.
    if (this.held && (out.length || kind === "event_msg/task_complete")) { out = [{ ...this.held, by: out[0]?.e === "end" ? "person" : "itself" }, ...out]; this.held = null; }
    if (kind === "item/ContextCompaction" && !this.begun) { this.held = out.pop(); }
    return out;
  }

  // null: a kind nobody knows.
  read(kind, o, p, pos, at, len) {
    switch (kind) {
      case "session_meta": return this.meta(p, pos);
      case "event_msg/task_started": this.open = true; this.begun = false; return [];
      case "event_msg/task_complete": {
        const late = this.finish();
        this.open = false;
        return p.error ? [...late, ...this.failure(p.error.message, p.error.codex_error_info)] : [...late, { e: "end" }];
      }
      case "event_msg/turn_aborted": {
        const late = this.finish("stopped");
        this.open = false;
        return [...late, ...(/^(interrupted|replaced)$/.test(p.reason ?? "interrupted") ? [{ e: "stop", why: "person", line: null }] : this.failure(p.reason, p.reason))];
      }
      case "event_msg/error": return this.failure(p.message, p.codex_error_info);
      case "response_item/message": if (p.role === "user") this.pics = picsOf(o, pos); if (p.role === "user") this.picsAt = { pos, len }; return [];
      case "response_item/agent_message": return this.fromAgent(p);
      case "response_item/function_call": case "response_item/custom_tool_call": case "response_item/tool_search_call": return this.call(p, pos);
      case "response_item/function_call_output": case "response_item/custom_tool_call_output": case "response_item/tool_search_output": return this.output(o, p, pos, at);
      case "retained_context/verified_answer": return this.verified(p);
      default: return kind.startsWith("item/") ? this.item(o, p, p.item ?? {}, pos, at) : null;
    }
  }

  cwd(folder) { folder = pathOf(folder); if (!folder || folder === this.folder) return []; this.folder = folder; return [{ e: "cwd", folder }]; }
  // Only the folder is wanted of a long line. Inside a text the quotes would have a \ before them.
  moved(line) {
    const from = line.indexOf('"cwd":"'), end = from < 0 ? -1 : line.indexOf(34, from + 7);
    if (end < 0) return [];
    try { return this.cwd(JSON.parse(line.toString("utf8", from + 6, end + 1))); } catch { return []; } // A " in a folder's name.
  }

  meta(p, pos) {
    const older = this.metas++ > 0, sub = p.source && typeof p.source === "object" ? p.source.subagent ?? {} : null;
    if (this.copied >= 0) return []; // The copied one of the conversation above.
    if (!older && sub) {
      this.above = sub.thread_spawn ? { by: "agent", name: agentName(path.dirname(hide(sub.thread_spawn.agent_path ?? "/", this.mask)), this.mask) || null, conv: ID.test(sub.thread_spawn.parent_thread_id) ? `codex:${sub.thread_spawn.parent_thread_id}` : null } : { by: "program" };
    }
    if (!older && Number.isInteger(p.subagent_history_start_ordinal)) this.copied = p.subagent_history_start_ordinal;
    const out = this.cwd(p.cwd), known = this.ids.has(p.id);
    this.ids.add(p.id);
    if (older) { // What ran in the older file ended there, and what was said after the place it goes on from doesn't count.
      this.calls.clear(); this.cells.clear(); this.over = []; this.open = this.begun = this.failed = false; this.pics = null;
      out.push(...this.undo(this.start + (p.history_base?.end_byte_offset ?? 0)));
    }
    this.start = pos;
    const n = out.length;
    if (p.forked_from_id && !sub && !known) out.push({ e: "note", i: n, what: "from", conv: `codex:${p.forked_from_id}`, how: "fork" });
    else if (p.history_base && !older) out.push({ e: "stop", i: n, why: "broke", line: null }); // What it goes on from isn't there any more.
    return out;
  }

  // Plans and questions before `cut` that a message behind it spoke of.
  undo(cut) {
    const out = [];
    if (this.plan?.pos >= cut) this.plan.pos = null;
    for (const [id, q] of this.asked) {
      const left = q.answers.filter((a) => a.pos < cut);
      if (left.length === q.answers.length) continue;
      q.answers = left;
      out.push(this.result(id, "ok", { i: 101 + out.length, row: { asks: answeredWith(q), state: left.length ? "answered" : null } }));
    }
    return out;
  }

  failure(message, info) {
    if (this.failed) return []; // One after the other, with nothing between: one line.
    this.failed = true;
    const code = typeof info === "string" ? info : Object.keys(info ?? {})[0] ?? "";
    return [{ e: "stop", why: LIMIT.test(code) || (!code && /hit your [\w ]{0,200}limit/i.test(message ?? "")) ? "limit" : "error", line: String(message ?? "").trim() || code || null }];
  }

  // ---- calls
  call(p, pos) {
    const id = String(p.call_id ?? p.id ?? `at ${pos}`), name = String(p.name ?? (p.type === "tool_search_call" ? "tool_search" : "?")), code = p.type === "custom_tool_call" ? String(p.input ?? "") : null, args = code === null ? parsed(p.arguments) : null;
    const found = name === "exec" && code !== null ? scriptStep(code, this.folder, this.isSecret, this.mask) : callStep(name, p.namespace, args, code, this.folder, this.isSecret, this.mask);
    const ran = ranOf(p), about = aboutOf(p), s = lockedBy(found, { ran, about, by: "command" }, this.isSecret, this.mask);
    const x = { id, code: name === "exec" ? code : null, command: s.command ?? null, commands: name === "exec" && code !== null ? argsIn(code, "cmd") : [], cell: name === "wait" ? String(args?.cell_id ?? "") : null, taken: false, drew: false, hide: !!s.hide, lock: s.step?.secret ? s.step.line : null, what: s.step?.what ?? null, ran, about, asks: null, shows: [] };
    this.calls.set(id, x);
    if (s.hide) return [];
    this.begun = true;
    if (s.ask) { x.asks = asksOf(s.ask); return [{ e: "call", call: id, tool: "request_user_input", big: "question", row: { asks: asksOf(s.ask), state: null } }]; }
    return [{ e: "call", call: id, tool: name, step: lined(s.step, this.folder, this.mask), paths: s.paths }];
  }
  // The end of a call, whose row is locked when what came back says so.
  ended(x, state, text, pics = []) {
    const { step } = lockedBy({ step: { what: x.what, line: x.lock, secret: x.lock !== null } }, { ran: x.ran, out: text, by: "command" }, this.isSecret, this.mask), { what, ...row } = lined(step, this.folder, this.mask);
    return this.result(x.id, state, { out: Buffer.byteLength(text), pics, row: step.secret ? row : null });
  }
  result(call, state, more) { return { e: "result", call, state, out: 0, pics: [], files: null, filesMore: null, paths: null, row: null, ...more }; }

  output(o, p, pos, at) {
    let x = this.calls.get(String(p.call_id ?? ""));
    if (!x) return [];
    const head = headOf(p), how = /^Script (\w+)/.exec(head)?.[1] ?? null, stopped = /^aborted by user/.test(head), out = [];
    if (x.cell !== null) { // It only waited for a script that went on.
      this.calls.delete(x.id);
      const cell = this.cells.get(x.cell);
      if (!cell) return [];
      x = cell;
    }
    // Of several that it looked at each has its own, and says with the part which: `opened` cuts the same way (`cutOf`).
    const pics = picsOf(o, pos);
    x.shows.forEach((s, k) => { const i = x.shows.length === 1 ? 0 : 1 + k; out.push(this.result(s.call, "ok", { i, pics: cutOf(pics, i), row: s.row })); });
    // Those of a script whose step has its result from another line, or gets it later. An item that has them itself said so (`drew`).
    const cell = how === "running" ? /cell(?: ID)? (\S+)/i.exec(head)?.[1] : null;
    if ((cell || x.taken) && !x.shows.length && !x.drew && !x.hide && pics.some(Boolean)) out.push({ e: "also", call: x.id, pics });
    x.shows = [];
    if (cell) { this.cells.set(cell, x); return out; }
    for (const [c, y] of this.cells) if (y === x) this.cells.delete(c);
    const text = outOf(p);
    if (x.asks) { this.calls.delete(x.id); return [...out, this.answered(x, text, stopped, how === "failed")]; }
    if (x.taken || x.hide) { this.calls.delete(x.id); return out; }
    if (stopped) { this.calls.delete(x.id); return [...out, this.ended(x, "stopped", text)]; }
    if (how === "failed") { this.calls.delete(x.id); return [...out, this.ended(x, "failed", text, pics)]; }
    // The command goes on without its script: its own line comes when it ends.
    if (x.command !== null && !finished(x, head) && (x.code !== null || /session ID \d|"session_id"/.test(head))) { this.keep(x, at); return out; }
    if (x.command === null) this.calls.delete(x.id); else this.keep(x, at); // Its own line may still come, right behind.
    return [...out, this.ended(x, exitOf(text) ? "failed" : "ok", text, pics)];
  }

  // A command whose script is over: a line of its own that comes later is its, when it began before `at`.
  keep(x, at) {
    Object.assign(x, { went: true, to: at ?? Infinity });
    this.over.push(x);
    if (this.over.length > KEEP) { const old = this.over.shift(); if (!old.taken) this.calls.delete(old.id); }
  }

  answered(x, text, stopped, failed) {
    const from = text.indexOf('{"answers":'), all = from < 0 ? [] : Object.values(parsed(text.slice(from, text.lastIndexOf("}") + 1)).answers ?? {});
    all.forEach((a, n) => { if (x.asks[n]) answer(x.asks[n], list(a?.answers)); });
    return this.result(x.id, stopped ? "refused" : failed ? "failed" : "ok", { row: { ...(x.asks.length ? { asks: x.asks } : {}), state: all.length ? "answered" : stopped ? "refused" : "none" } });
  }
  // The answers in a line of their own, before the script goes on.
  verified(p) {
    const said = list(p.questions), x = [...this.calls.values()].findLast((c) => c.asks);
    if (!x || !said.length) return [];
    said.forEach((s, n) => {
      const ask = x.asks.find((a) => a.text && String(s?.question ?? "").startsWith(a.text)) ?? x.asks[n] ?? (x.asks[n] = asksOf([{ question: s?.question }])[0]);
      answer(ask, String(s?.answer ?? "").split(/\n(?=user_note: )/));
    });
    const { asks } = x;
    Object.assign(x, { asks: null, taken: true });
    return [this.result(x.id, "ok", { row: { asks, state: "answered" } })];
  }

  // What's still open when the turn ends: pictures that never came, and what was stopped.
  finish(state = null) {
    const out = [];
    for (const x of [...this.calls.values()]) {
      x.shows.forEach((s) => out.push(this.result(s.call, "ok", { row: s.row })));
      x.shows = [];
      if (x.went || x.taken || x.hide) { if (!x.went) this.calls.delete(x.id); continue; }
      if (state) { this.calls.delete(x.id); out.push(this.result(x.id, x.asks ? "refused" : state, x.asks ? { row: { state: "refused" } } : {})); }
    }
    return out.map((e, k) => ({ ...e, i: 1 + k }));
  }

  // ---- items
  item(o, p, it, pos, at) {
    switch (it.type) {
      case "UserMessage": return this.prompts(it, o, pos);
      case "AgentMessage": return this.words(it);
      case "Plan": { const id = String(it.id ?? pos); this.plan = { id, pos: null }; this.begun = true; return [{ e: "call", call: id, tool: "plan", big: "plan", row: { text: String(it.text ?? "").trim(), note: null, state: null } }]; }
      case "ContextCompaction": return [{ e: "note", what: "compacted", by: "itself", before: this.tokens, after: null }];
      case "HookPrompt": { const text = textAt(Buffer.from(JSON.stringify(o)), 0); this.begun = true; return text ? [prompt("program", text, { mid: this.open })] : []; }
      case "EnteredReviewMode": return [{ e: "note", what: "command", line: `/review ${it.user_facing_hint ?? ""}`.trim() }];
      case "ExitedReviewMode": { const text = reviewOf(it.review_output ?? it.review); return text ? [{ e: "words", text, last: false }] : []; }
      case "CommandExecution": if (it.source === "user_shell") return [{ e: "note", what: "command", line: `! ${shell(it.command)}` }];
    }
    const s = itemStep(it, this.folder, this.isSecret, this.mask);
    if (s === undefined) return null;
    const reports = it.type === "CollabAgentToolCall" ? reportsOf(it).map((r, k) => ({ r, k })).filter(({ r }) => { const key = `${r.thread} ${r.text}`; return !this.told.has(key) && this.told.add(key); }).map(({ r, k }) => ({ ...prompt("agent", r.text, { name: r.name, conv: ID.test(r.thread) ? `codex:${r.thread}` : null, mid: true }), i: 2 + k })) : [];
    if (!s) return reports;
    this.begun = true;
    const x = this.callOf(it, p.started_at_ms ?? 0), pics = picsOf(o, pos), ran = ranBy(it), kept = ran === null && x?.lock && !x.taken && s.step.what === "tool" ? { ...s.step, secret: true, line: x.lock } : s.step;
    if (x && pics.length) x.drew = true;
    const mine = x && !x.taken && !x.hide && !x.asks, said = { ran, about: mine ? x.about : "", out: backOf(it), by: it.type === "CommandExecution" ? "command" : null };
    const own = lined(lockedBy({ step: kept }, said, this.isSecret, this.mask).step, this.folder, this.mask), { what, line, secret, masked } = own, shows = it.type === "ImageView";
    // Its script may name a locked file that another of its commands read.
    const row = { what, line, masked: masked === true, secret: secret === true, ...(s.ms == null ? {} : { ms: s.ms }) };
    const done = { out: s.out, pics, files: s.step.files, filesMore: s.step.filesMore, paths: s.paths, row };
    if (mine) {
      x.taken = true;
      if (x.went) this.calls.delete(x.id);
      if (shows) { x.shows.push({ call: x.id, row }); return reports; }
      return [this.result(x.id, s.state, done), ...reports];
    }
    const id = String(it.id ?? pos), call = { e: "call", at: p.started_at_ms ?? at, call: id, tool: s.tool, step: own, paths: s.paths };
    // The picture that was looked at comes back with the script it was in.
    if (shows && x) { x.shows.push({ call: id, row }); return [call, ...reports]; }
    return [call, this.result(id, s.state, { ...done, row: s.ms == null ? null : { ms: s.ms }, i: 1 }), ...reports];
  }

  // The call an item came out of: its own by name, for a command the one that has it, else the script that runs.
  callOf(it, began) {
    const own = this.calls.get(String(it.id ?? ""));
    if (own) return own;
    const open = [...this.calls.values()].filter((x) => x.code !== null);
    if (it.type === "CommandExecution") {
      const c = shell(it.command), free = open.filter((x) => !x.taken && !x.asks && (!x.went || began <= x.to));
      // By its words; a script may also work its command out, then the call doesn't say which one it is.
      return free.find((x) => x.commands.includes(c)) ?? free.findLast((x) => !x.went && !x.command) ?? free.find((x) => x.went && !x.command) ?? free.findLast((x) => !x.went) ?? null;
    }
    return open.findLast((x) => !x.went) ?? null;
  }

  // ---- words
  words(it) {
    const text = saidWith(it), out = [];
    this.begun = true;
    if (text) out.push({ e: "words", text, last: it.phase === "final_answer" && !it.questions?.length });
    if (it.questions?.length) {
      const id = String(it.id ?? "");
      this.asked.set(id, { questions: it.questions, answers: [] });
      out.push({ e: "call", i: 1, call: id, tool: "request_user_input_async", big: "question", row: { asks: asksOf(it.questions), state: null } });
    }
    return out;
  }

  prompts(it, o, pos) {
    const mid = this.open && this.begun, how = this.above ? { ...this.above, typed: this.first } : this.first ? starterOf(this.by) : { by: "me", sure: true };
    const raw = wordsOf(it.content), replies = repliesIn(raw), kept = replies.some((r) => !this.asked.get(r.item)?.questions[r.n]);
    const all = promptsOf(it, { ...how, mask: this.mask }, kept), out = [], pics = this.pics?.length ? this.pics : picsOf(o, pos);
    const picsAt = this.pics?.length ? this.picsAt : null;
    this.pics = null;
    if (!all.length && list(it.content).some((c) => /image/.test(c?.type ?? ""))) all.push(prompt(how.by, "", { name: how.name ?? null, sure: how.sure ?? true, line: "" }));
    if (pics.length && all.length) Object.assign(all.find((x) => x.by === "me") ?? all[0], { pics, ...(picsAt && { picsAt }) });
    // What became of a plan is only said by what the person wrote next.
    if (this.plan?.pos === null && all.length) { this.plan.pos = pos; out.push(this.result(this.plan.id, "ok", { i: 100, row: { state: /^Implement the plan\b/.test(raw.trim()) ? "taken" : "changed" } })); }
    const done = new Set();
    for (const r of replies) { const q = this.asked.get(r.item); if (q?.questions[r.n]) { q.answers.push({ n: r.n, answer: r.answer, pos }); done.add(r.item); } }
    [...done].forEach((id, k) => out.push(this.result(id, "ok", { i: 101 + k, row: { asks: answeredWith(this.asked.get(id)), state: "answered" } })));
    all.forEach((x, i) => out.push({ ...x, ...(how.conv && x.by === "agent" && !x.from ? { conv: how.conv } : {}), i: kept ? KEPT + i : i, mid }));
    for (const c of list(it.content)) if (c?.type && !KNOWN.has(c.type)) out.push({ e: "odd", i: 50, line: lineOf(c.type, this.mask, 40).line });
    if (all.length || replies.length) { this.first = false; this.begun = true; }
    return out;
  }

  // Another agent of the same conversation wrote. What it wrote can be locked up by Codex: then only its name is known.
  fromAgent(p) {
    const { type, text } = messageOf(p), name = agentName(p.author, this.mask) || null;
    if (type === "FINAL_ANSWER" && !this.open) return [{ e: "told", call: null, state: "finished", line: name ?? "", text: text || null, mid: false, row: null }];
    const mid = this.open && this.begun;
    this.first = false; this.begun = true;
    return [prompt("agent", text, { name, mid })];
  }
}
export const newReader = (options) => new Reader(options);
