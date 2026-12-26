// What a tap on a step of Claude Code opens, from its two lines in the file. Whole, with nothing masked and with full
// paths: chatopen.js masks, locks, cuts, and turns the paths into the workspace's. Pure: no files, no clock.

import { fileIn, isNew, kindOf, newReader, outOf, ranOf, RUNS, split, swapped, textIn } from "./chatclaude.js";

const read = (line) => { try { return JSON.parse(line.toString("utf8")) ?? {}; } catch { return {}; } };
const list = (c) => (Array.isArray(c) ? c : typeof c === "string" ? [{ type: "text", text: c }] : []);
const rows = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const wordsOf = (c) => list(c).filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
const images = (c) => list(c).filter((b) => b?.type === "image");
const picture = (b) => ({ kind: b.source?.media_type ?? null, data: Buffer.from(str(b.source?.data), "base64") });

// All pictures of a line, in order: `<place>-<n>` is the n-th.
export const pictures = (line) => list(read(line).message?.content ?? read(line).attachment?.prompt).flatMap((b) => (b?.type === "tool_result" ? images(b.content) : images([b]))).map(picture);

// The whole text of a prompt, of words, of a plan or of what a program said.
export function textAt(line, i) {
  // Without a word of whose file it is: the texts are the same.
  const e = newReader({ side: true }).eventsOf(kindOf(line), line, 0).find((x) => x.i === i && (typeof x.text === "string" || typeof x.row?.text === "string" || x.e === "told"));
  if (e) return e.text ?? e.row?.text ?? e.line;
  const plan = read(line).toolUseResult?.plan; // It was changed before it was taken.
  return typeof plan === "string" ? plan : null;
}

// The lines of a change: [[sign, old, now, text], …].
function linesOf(hunks) {
  const out = [];
  for (const h of rows(hunks)) {
    let old = Number(h?.oldStart) || 1, now = Number(h?.newStart) || 1;
    for (const l of rows(h?.lines)) {
      const text = String(l).slice(1).replace(/\r$/, "");
      if (l[0] === "-") out.push(["-", old++, null, text]);
      else if (l[0] === "+") out.push(["+", null, now++, text]);
      else if (l[0] === " ") out.push([" ", old++, now++, text]); // else a word about the file's end
    }
  }
  return out;
}
const added = (text) => split(text).map((t, n) => ["+", null, n + 1, t.replace(/\r$/, "")]);

// What a file tool changed, or null when nothing says that it did.
function changeOf(tool, input, res, text, ok) {
  const path = str(res.filePath ?? res.notebook_path) || fileIn(input), said = typeof res.filePath === "string";
  if (!path || (!said && !ok)) return null;
  const lines = linesOf(res.structuredPatch);
  if (lines.length) return { path, new: false, whole: false, lines };
  if (tool === "Write") { const c = res.content ?? textIn(input); return typeof c === "string" ? { path, new: isNew(res, text), whole: true, lines: added(c) } : null; }
  // Some results say nothing of their change: then it's what was asked for, without its place in the file.
  const edits = tool === "MultiEdit" ? rows(input.edits) : [input];
  return { path, new: false, whole: false, lines: edits.flatMap((e) => swapped(e?.old_string, e?.new_string)).map(([sign, t]) => [sign, null, null, t.replace(/\r$/, "")]) };
}
const wanted = (tool, input) => (tool === "Write" ? textIn(input) ?? "" : str(input.new_source) || (tool === "MultiEdit" ? rows(input.edits) : [input]).flatMap((e) => swapped(e?.old_string, e?.new_string)).map(([sign, t]) => sign + t).join("\n"));

// A text without the reminder at its end, and without the empty lines before that one.
function unreminded(text) {
  let to = text.trimEnd().endsWith("</system-reminder>") ? text.lastIndexOf("<system-reminder>") : -1;
  if (to < 0) return text;
  while (to && text[to - 1] === "\n") to--;
  return text.slice(0, to);
}
// A file that was read, without the numbers before its lines.
function fileOf(res, text) {
  // Nothing in the part that was asked for: the program's words say why.
  if (res.file?.content === "" && text.trim()) return { out: text, line: 1 };
  if (typeof res.file?.content === "string") return { out: res.file.content, line: Number(res.file.startLine) || 1 };
  const l = unreminded(text).split("\n");
  if (!l.every((x) => /^\s*\d+[→\t]/.test(x))) return { out: text, line: 1 };
  return { out: l.map((x) => x.replace(/^\s*\d+[→\t]/, "")).join("\n"), line: Number(/\d+/.exec(l[0])[0]) || 1 };
}

// call, result: the two lines, i and ri which part of each. result is null while it runs.
export function opened(call, result, i, ri = 0) {
  const a = list(read(call).message?.content), b = result ? read(result) : {}, c = list(b.message?.content);
  // One call can hand over several files: their parts stand behind the line's own.
  const it = a[i]?.type === "tool_use" ? a[i] : a.find((x) => x?.type === "tool_use" && x.name === "SendUserFile") ?? {}, k = a[i] === it ? 0 : i - a.length;
  const back = c[ri]?.type === "tool_result" ? c[ri] : c.find((x) => x?.type === "tool_result" && x.tool_use_id === it.id) ?? {};
  const tool = str(it.name), input = it.input && typeof it.input === "object" ? it.input : {}, res = b.toolUseResult && typeof b.toolUseResult === "object" ? b.toolUseResult : {};
  const text = wordsOf(back.content), ok = !!result && !back.is_error;
  const s = { ran: "", about: "", where: null, path: null, line: null, out: "", kept: true, changes: [], named: [], pics: [] };
  const before = c.slice(0, c.indexOf(back)).reduce((n, x) => n + (x?.type === "tool_result" ? images(x.content).length : 0), 0);
  s.pics = images(back.content).map((x, n) => ({ pic: before + n, ...picture(x) }));

  if (tool === "Read" || tool === "NotebookRead") {
    s.path = fileIn(input) || null;
    Object.assign(s, ok && !s.pics.length ? fileOf(res, text) : { out: ok ? "" : text, line: 1 });
  } else if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(tool)) {
    s.path = fileIn(input) || null;
    const change = tool === "NotebookEdit" ? null : changeOf(tool, input, res, text, ok);
    if (change?.lines.length || change?.whole) s.changes = [change];
    else { s.ran = wanted(tool, input); if (ok && s.path) s.named = [s.path]; }
    if (!ok) s.out = text;
  } else if (RUNS.test(tool)) {
    s.ran = ranOf(tool, input); s.about = str(input.description);
    Object.assign(s, outOf(tool, res, text));
  } else if (tool === "SendUserFile") {
    const f = list(typeof input.files === "string" ? [input.files] : input.files)[k], sent = rows(res.attachments)[k];
    s.path = str(sent?.path) || str(f?.path ?? f) || null;
    s.about = str(input.caption);
    if (sent?.isImage && s.path) s.pics = [{ pic: `f${k}`, kind: sent.media_type ?? null, path: s.path, size: Number(sent.size) || 0, at: Date.parse(b.timestamp) || 0, w: sent.image_width ?? null, h: sent.image_height ?? null }];
  } else {
    s.about = str(input.description);
    s.ran = ranOf(tool, input);
    if (tool === "Grep" || tool === "Glob" || tool === "LS") s.path = str(input.path) || null;
    Object.assign(s, outOf(tool, res, text));
  }
  if (res.bashEditDiff && typeof res.bashEditDiff === "object") {
    const d = res.bashEditDiff, names = new Set();
    for (const f of rows(d.files)) {
      const lines = typeof f?.filePath === "string" ? linesOf(f.hunks) : [], fresh = f?.created === true || rows(d.createdFiles).includes(f?.filePath);
      if (lines.length) { s.changes.push({ path: f.filePath, new: fresh, whole: fresh, lines }); names.add(f.filePath); }
      else if (typeof f?.filePath === "string") s.named.push(f.filePath);
    }
    for (const p of [...rows(d.changedFiles), ...rows(d.createdFiles), ...rows(d.deletedFiles)]) if (typeof p === "string" && !names.has(p) && !s.named.includes(p)) s.named.push(p);
  }
  return s;
}
