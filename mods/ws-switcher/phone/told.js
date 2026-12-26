// What agents get of a workspace's instructions, its brief, its PR rules and the Herdr guide: the answer of settings_try,
// before anything is saved. Text in, words out; the app writes the sentence.
//
// The texts here are the file's own, as it would be written: with its byte order mark, because behind one a line "---"
// begins no front matter, and with its line ends. `size` is that file's bytes: herdr-ws-agent counts those, so CRLF count.

import { stripComments, RULES_MAX } from "../prdrafter.js";

export const PATH_OVER = 16384; // bytes of a brief or the guide; of a longer one agents only hear where it is

const FENCE = /^---[ \t\r]*$/;

// As told() in bin/herdr-ws-agent does it: without front matter (one that never closes goes to the end), without comments
// (the same), without blanks at either end. It has one thing more: what stands between <!-- fallback:NAME --> marks goes
// when that skill is installed. Those are for presets; in a text of a workspace they're left aside here.
export const told = (text) => read(text).text;

// open: where agents stop getting anything, null or { why: "front" | "comment", line }, line from 1. In time that grows with
// the text and no faster, also for one that's nothing but comments or blank lines.
function read(text) {
  let pos = 0;
  if (FENCE.test(text.split("\n", 1)[0])) {
    const lines = text.split("\n"), to = lines.findIndex((l, i) => i > 0 && FENCE.test(l));
    if (to < 0) return { text: "", open: { why: "front", line: 1 } };
    for (let i = 0; i <= to; i++) pos += lines[i].length + 1;
  }
  const kept = []; // [from, to) in the text
  let open = null, i = pos - 1;
  for (;;) {
    // What comments leave on both sides can be the start of another one: "<!<!-- a -->-- b".
    const tail = lastOf(kept, 3), q = (tail.map((x) => text[x]).join("") + text.slice(pos, pos + 3)).indexOf("<!--");
    if (q < 0 && i < pos && i !== -2) { i = text.indexOf("<!--", pos); if (i < 0) i = -2; } // -2: no more
    const start = q >= 0 ? tail[q] : i;
    if (start === -2) { if (pos < text.length) kept.push([pos, text.length]); break; }
    if (q >= 0) { while (kept.length && kept.at(-1)[0] >= start) kept.pop(); if (kept.length && kept.at(-1)[1] > start) kept.at(-1)[1] = start; }
    else if (start > pos) kept.push([pos, start]);
    const inside = q >= 0 ? pos + 4 - (tail.length - q) : start + 4, end = text.indexOf("-->", inside);
    if (end < 0) {
      // With nothing behind it nothing is lost.
      if (/[^ \t\r\n]/.test(text.slice(inside))) open = { why: "comment", line: text.slice(0, start).split("\n").length };
      break;
    }
    pos = end + 3;
  }
  return { text: bare(kept.map(([a, b]) => text.slice(a, b)).join("")), open };
}
// Where the last `most` characters of these stand.
function lastOf(kept, most) {
  const at = [];
  for (let n = kept.length - 1; n >= 0; n--) for (let x = kept[n][1] - 1; x >= kept[n][0]; x--) { if (at.length === most) return at; at.unshift(x); }
  return at;
}
function bare(s) {
  const blank = (c) => c === " " || c === "\t" || c === "\r" || c === "\n";
  let a = 0, b = s.length;
  while (a < b && blank(s[a])) a++;
  while (b > a && blank(s[b - 1])) b--;
  return s.slice(a, b);
}

// The same for PR rules, which Open a pull request reads in its own way (prdrafter.js): there front matter counts only
// when it's closed and holds nothing else.
function readPr(raw) {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), s = text.replace(/\r/g, "\n");
  const front = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(s)?.[0] ?? "";
  let i = front && stripComments(`${front}\nx`) === "x" ? front.length : 0, open = null;
  while ((i = s.indexOf("<!--", i)) >= 0) {
    const j = s.indexOf("-->", i + 4);
    if (j < 0) { if (s.slice(i + 4).trim()) open = { why: "comment", line: text.slice(0, i).split("\n").length }; break; }
    i = j + 3;
  }
  return { text: stripComments(raw), open };
}

const answer = (from, gets, why = null, line = null, most = null) => ({ from, gets, why, most, line });

// what: instructions, brief, pr.
export function gets(what, text, { size }) {
  const pr = what === "pr", from = pr ? "next_pr" : "new_agents", r = pr ? readPr(text) : read(text);
  if (!r.text) return answer(from, "none", r.open?.why, r.open?.line);
  if (what === "brief" && size > PATH_OVER) return answer(from, "path", "long", null, PATH_OVER);
  if (r.open) return answer(from, "part", r.open.why, r.open.line);
  return pr && r.text.length > RULES_MAX ? answer(from, "part", "long", null, RULES_MAX) : answer(from, "whole");
}

// A rule, once it's in the text. where: ws (the instructions) or all (the guide). old, now: the file without and with it,
// old "" for none. size: of the file with it. on: whether agents are given the guide. Nothing of the guide's text goes
// out, so there's no line for it.
export function getsRule(where, old, now, rule, { size, on }) {
  const from = "new_agents", all = where === "all";
  if (all && !on) return answer(from, "none", "guide_off");
  // The same sentence may be there already, so it has to be in there once more than before.
  const times = (text) => told(text).split(`- ${rule}`).length;
  if (times(now) <= times(old)) {
    const open = read(old).open ?? read(now).open; // of the text as it is: a sentence with a --> closes that comment
    return answer(from, "none", open?.why ?? "comment", all ? null : open?.line);
  }
  return all && size > PATH_OVER ? answer(from, "path", "long", null, PATH_OVER) : answer(from, "whole");
}
