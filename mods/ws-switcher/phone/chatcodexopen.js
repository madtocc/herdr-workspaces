// What a tap on a step of a Codex conversation opens, from its lines in the file. Whole, with nothing masked and with full
// paths: chatopen.js masks, locks, cuts, and turns the paths into the workspace's.

import { aboutOf, backOf, changesOf, cutOf, diffLines, fileIn, list, outOf, pathOf, picturesIn, pretty, ranBy, ranOf } from "./chatcodex.js";
export { textAt } from "./chatcodex.js";

const read = (line) => { try { return JSON.parse(line.toString("utf8")) ?? {}; } catch { return {}; } };
const itemIn = (o) => (o.payload?.type === "item_completed" ? o.payload.item ?? null : null);
const cutShort = (s) => /…\s?\d+ (?:chars|tokens) truncated…/.test(s);
const picture = ({ kind, data }, n) => ({ pic: n, kind, data: Buffer.from(data, "base64") });

// All pictures of a line, in order: `<place>-<n>` is the n-th.
export const pictures = (line) => picturesIn(read(line)).map(({ kind, data }) => ({ kind, data: Buffer.from(data, "base64") }));

// call, result: the lines at a step's two places, i and ri which part of them. The line of an item has it all, whether it's
// the call's, the result's or both.
export function opened(call, result, i, ri = 0) {
  const a = read(call), b = result ? read(result) : {}, it = itemIn(b) ?? itemIn(a), p = a.payload ?? {};
  let args = null;
  if (p.type === "function_call") try { args = JSON.parse(p.arguments); } catch {}
  const s = { ran: "", about: aboutOf(p), where: null, path: null, line: null, out: "", kept: true, changes: [], named: [], pics: [] };
  // What a picture shows comes back in the script's own result; which of its pictures is said by the part.
  const pics = picturesIn(b).map(picture);
  if (!it) {
    s.by = "command";
    s.ran = ranOf(p);
    s.out = result ? outOf(b.payload ?? {}) : "";
    s.pics = cutOf(pics, ri);
  } else if (it.type === "CommandExecution") {
    s.by = "command";
    const acts = list(it.parsed_cmd);
    s.ran = ranBy(it);
    s.where = pathOf(it.cwd) || null;
    s.out = backOf(it);
    if (acts.length === 1 && acts[0].type === "read") s.path = fileIn(acts[0].path ?? acts[0].name, s.where);
  } else if (it.type === "FileChange") {
    for (const c of changesOf(it)) {
      const whole = (sign) => { const l = c.text.split("\n"); if (l.at(-1) === "") l.pop(); return l.map((t, n) => (sign === "+" ? ["+", null, n + 1, t] : ["-", n + 1, null, t])); };
      const lines = c.how === "add" ? whole("+") : c.how === "delete" ? whole("-") : diffLines(c.diff);
      if (lines.length || c.from || c.how === "add") s.changes.push({ path: c.path, ...(c.from ? { from: c.from } : {}), new: c.how === "add", whole: false, lines }); else s.named.push(c.path);
    }
    if (it.status === "failed" || it.status === "declined") s.out = [it.stdout, it.stderr].filter(Boolean).join("\n");
  } else if (it.type === "McpToolCall") {
    s.ran = ranBy(it);
    s.out = backOf(it);
    s.pics = picturesIn(b.payload ? b : a).map(picture);
  } else if (it.type === "ImageView") {
    s.path = pathOf(it.path) || null;
    s.pics = cutOf(pics, ri);
  } else if (it.type === "WebSearch" || it.kind === "web.search") {
    const w = it.action ?? {};
    s.ran = [...new Set([w.pattern, w.url, it.query, w.query, ...list(w.queries)].filter(Boolean))].join("\n");
    s.out = list(it.results).map((r) => [r?.title, r?.url, r?.snippet].filter(Boolean).join("\n")).join("\n\n");
  } else if (it.kind === "image_gen.generation" || it.type === "ImageGeneration") {
    s.ran = ranBy(it);
    s.out = backOf(it);
    s.pics = picturesIn(itemIn(b) ? b : a).map(picture);
  } else if (it.type === "CollabAgentToolCall" || it.type === "SubAgentActivity") {
    const sent = it.prompt ?? args?.message;
    s.ran = typeof sent === "string" && !/^gAAAA/.test(sent) ? sent : ""; // Else it's locked up, and only Codex can read it.
  } else s.ran = args ? pretty(args) : "";
  s.kept = !cutShort(s.out);
  return s;
}
