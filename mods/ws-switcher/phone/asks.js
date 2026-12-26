// What an agent asks, read from its screen. Pure: rows in, a question out.
//
// A wrong reading types an answer nobody gave. So a screen is known down to its last row, or it's `unknown`; and "nothing
// is asked" is a finding too, made only when the agent's own line for messages is recognised. Three things keep an agent's
// words apart from its question:
// - The bottom decides. A question has its keys under it ("enter to select · esc to cancel"), every one of them known here.
// - Places. Each agent draws its options in columns that its answers don't reach, numbered from 1 without a gap or a double.
// - The top. A question starts at a sign of the program's own, and there's only one of it.
//
// It was made from Claude Code 2.1.354, Codex 0.180.0, Antigravity 1.6.2 and 1.6.3, and Pi 1.6.0.
import { createHash } from "node:crypto";
import { widthOf } from "./picture.js";

// ---- Small things
const wide = (s) => { let n = 0; for (const c of s) n += widthOf(c); return n; };
const indent = (r) => r.length - r.trimStart().length;
const bare = (s) => s.replace(/\s+/g, "");
// What makes an answer hold for more than this once. One too many costs a second tap, one too few costs more.
const LASTS = /\balways\b|\b(session|conversation|(this|the|your) project|future|remember|from now on|permanent(ly)?|trust|bypass)\b|\b(don't|do not|never|not|without) ask(ing)?\b|\bevery time\b|auto[- ]mode|auto-accept|accept edits|settings\.json/i;
const lasts = (label) => LASTS.test(label.replace(/[’‘]/g, "'"));
// The rows of one paragraph as one line. A word longer than a row was cut in two, so it goes back together without a space.
const join = (rows, cols) => rows.filter((r) => r.trim()).reduce((a, r, i, all) => (i === 0 ? r.trim() : a + (!all[i - 1].trim().includes(" ") && wide(all[i - 1].trimEnd()) >= cols - 2 ? "" : " ") + r.trim()), "");
// Would the next row's first word have fitted behind this one? Then the break is the text's own and not the screen's.
const broke = (row, next, cols, spare = 2) => wide(row) + 1 + wide(next.trim().split(" ")[0]) <= cols - spare;
function prose(rows, cols) {
  const out = []; let part = [];
  rows.forEach((r, i) => { part.push(r); const n = rows[i + 1]; if (n === undefined || !r.trim() || !n.trim() || broke(r, n, cols)) { const lead = part[0].match(/^ */)[0]; out.push(part[0].trim() ? lead + join(part, cols) : ""); part = []; } });
  const least = Math.min(...out.filter(Boolean).map(indent), 99);
  return out.map((r) => r.slice(least)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
// A command's rows, or what may be one: as they stand on the screen. Whether a break is the screen's or the text's own can't
// be told for sure, and a command that hangs on a comment looks like a part of it.
function asItStands(rows) {
  const from = rows.findIndex((r) => r.trim()), part = rows.slice(from, lastRow(rows) + 1);
  if (from < 0) return "";
  const least = Math.min(...part.filter((r) => r.trim()).map(indent));
  return part.map((r) => r.slice(least).trimEnd()).join("\n");
}
// Signs nobody would see: without a width, or turning the direction of what's written around them. Each is shown by its
// number, but where it only makes a picture out of the sign before it.
const HIDDEN = /(?<=\p{Extended_Pictographic})[\ufe0e\ufe0f]|(?<=\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d(?=\p{Extended_Pictographic})|([\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\u2028\u2029\ufff9-\ufffb])/gu;
export const visible = (s) => s.replace(HIDDEN, (c, hidden) => (hidden ? `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩` : c));
// Three of them count as spaces in JavaScript and would be trimmed away: another one of their kind stands in for them.
const SPACES = /[\ufeff\u2028\u2029]/g, kept = (rows) => rows.map((r) => (typeof r === "string" ? r.replace(SPACES, "\u2060") : r));
// The full rows that stand together and end at `end`.
const blockUp = (rows, end) => { let i = end; while (i >= 0 && rows[i]?.trim()) i--; return i + 1; };
const lastRow = (rows, i = rows.length - 1) => { while (i >= 0 && !rows[i].trim()) i--; return i; };
// The keys under a question: each must be known. cut: the program cuts this row at the edge instead of wrapping it.
function keysOf(text, between, known, cut = false) {
  const keys = text.split(between).map((k) => k.trim()).filter(Boolean);
  const ok = keys.every((k, i) => known.some((w) => (w instanceof RegExp ? w.test(k) : w === k || (cut && i === keys.length - 1 && w.startsWith(k)))));
  return keys.length && ok ? keys : null;
}
// Numbered options that fill rows[from..to]. The number stands in column `at`, the mark two before it; what belongs to an
// option starts in column `deep` or further. null unless it's 1, 2, 3 and so on with every row in its place.
function numbered(rows, from, to, { at, mark, deep }) {
  const list = [];
  for (let i = from; i <= to; i++) {
    const o = optionAt(rows[i], at, mark);
    if (o) { if (o.n !== list.length + 1) return null; list.push({ ...o, row: i, rows: [rows[i]] }); }
    else if (list.length && indent(rows[i]) >= deep) list.at(-1).rows.push(rows[i]);
    else return null;
  }
  return list.length ? list : null;
}
function optionAt(row, at, mark) {
  const m = /^(\d{1,2})\. ?(.*)$/.exec(row.slice(at)), before = row.slice(0, at);
  if (!m || (before.trim() && before !== " ".repeat(at - 2) + mark + " ")) return null;
  return { n: Number(m[1]), picked: before.trim() !== "", label: m[2], from: at + m[1].length + 2 };
}
// The words of an option's first row, where they stand.
const head = (o) => " ".repeat(o.from) + o.label;
const option = (o, more) => ({ n: o.n, label: "", about: "", picked: o.picked, ticked: null, lasting: false, own: false, ...more });
const single = (o, cols) => { const label = join([head(o), ...o.rows.slice(1)], cols); return option(o, { label, lasting: lasts(label) }); };
// A box before the label: Claude's [✔] and Antigravity's [x].
function boxed(o) { const m = /^\[([ ✔x])\] (.*)$/.exec(o.label); return m && { ...o, label: m[2], ticked: m[1] !== " " }; }

// ---- The answers of this file
const UNKNOWN = Symbol("unknown"), LOOK = Symbol("a picture may tell"), CUT = Symbol("words are missing");
const CLOCK = / \(\d+s\)$/;
// What it says, letter for letter. Only two readings at one width can be compared like that.
export const wordsOf = (q) => (q === null ? "" : JSON.stringify([q.title.replace(CLOCK, ""), q.text, q.options.map((o) => (o.own ? "" : [o.label, o.about]))]));
// The same question has the same name at every width, whatever is picked, ticked or typed.
const nameOf = (q) => createHash("sha256").update(JSON.stringify([q.kind, bare(q.title.replace(CLOCK, "")), bare(q.text), q.options.map((o) => (o.own ? "own" : bare(o.label + o.about))), q.submit?.label ?? ""])).digest("base64url").slice(0, 16);
// program: a list whose words are a program's own and not the agent's. Two more, only where they count: `more` in a question
// that's cut (what shows the rest in the terminal: "arrows", "ctrl+g", or null when it's another key), and `helper`, the name
// of the agent it started that asks here.
function question(kind, title, text, options, { program = false, ...more } = {}) {
  const q = { id: "", kind, title, text, options, submit: null, line: null, held: false, cut: false, ...more };
  if (options.length && options.filter((o) => o.picked).length !== (q.held || q.submit?.picked === true && options.every((o) => !o.picked) ? 0 : 1)) return UNKNOWN;
  if (options.some((o) => !o.label && !o.own)) return UNKNOWN;
  if (kind !== "permission" && kind !== "plan" && !program) for (const o of options) o.lasting = false;   // there "always" is an agent's word
  for (const o of options) { o.label = visible(o.label); o.about = visible(o.about); }
  for (const k of ["title", "text", "line"]) if (q[k] !== null) q[k] = visible(q[k]);
  q.id = nameOf(q);
  return q;
}
const inside = (cursor, from, to) => !cursor || (cursor.shown && cursor.row >= from && cursor.row <= to);

// ---- Claude Code
// A rule over the whole width, which may carry the session's name at its end, is Claude's own: what it writes stands
// further in. The row for messages has one above and one below.
const CLAUDE = ["↑/↓ to navigate", "←/→ to switch", "enter to select", "enter to submit", "enter to confirm", "space to toggle", "esc to cancel", "tab to amend", "ctrl+x r to report unwanted prompt", "ctrl+x ctrl+k twice to stop background agents", /^ctrl\+g to edit in \S.*$/, /^[~/…]\S*\.\w+$/];
const HELD = ["Send or clear your message to answer", "Send or clear your message to answer · ctrl+s to stash"], OWN = "Type something else", CHANGE = "Tell Claude what to change";
function claude({ rows, cols, cursor }) {
  const full = (r) => /^[─▔]{10}/.test(r) && /^[─▔]+( .+ ─+)?$/.test(r) && wide(r) === cols;
  const above = (i) => { while (i >= 0 && !full(rows[i])) i--; return i; };
  let end = lastRow(rows);
  const low = above(end), high = above(low - 1);
  if (low > 0 && high >= 0 && low < end + 1 && rows[high + 1].startsWith("❯") && high + 1 < low) {
    const box = rows.slice(high + 2, low), under = rows.slice(low + 1, end + 1);
    if (box.some((r) => r.trim() && indent(r) < 2) || under.some((r) => r.trim() && indent(r) < 2) || under.some((r) => /\besc to (cancel|close)/.test(r))) return UNKNOWN;
    const say = lastRow(rows, high - 1), from = blockUp(rows, say);
    if (say >= 0 && HELD.includes(join(rows.slice(from, say + 1), cols))) return claudeAsks(rows, cols, above(high - 1), lastRow(rows, from - 1) + 1, ["tab to amend"], true);
    // Nothing to see above it: a long message may hide what asks.
    return say < 0 || above(high - 1) >= 0 || !inside(cursor, high + 1, low - 1) ? UNKNOWN : null;
  }
  if (low === end && / .+ ─+$/.test(rows[end])) end = lastRow(rows, end - 1);   // the rule of the line that comes back
  const foot = blockUp(rows, end), keys = end - foot < 4 ? keysOf(rows.slice(foot, end + 1).map((r) => r.trim()).join(" "), " · ", CLAUDE) : null;
  return keys && foot > 0 ? claudeAsks(rows, cols, above(foot - 1), foot, keys, false) : UNKNOWN;
}
// top: the rule it starts at. foot: the row behind its last one.
function claudeAsks(rows, cols, top, foot, keys, held) {
  if (top < 0) return UNKNOWN;
  const has = (k) => keys.includes(k), last = lastRow(rows, foot - 1), first = lastRow(rows, top + 1) === top + 1 ? top + 1 : -1;
  if (first < 0) return UNKNOWN;
  const permission = has("tab to amend"), plan = rows[first] === "   Ready to code?";
  const place = permission ? { at: 3, deep: 6 } : plan ? { at: 5, deep: 8 } : { at: 4, deep: 7 };
  let to = last, submit = null;
  if (has("space to toggle") || has("enter to confirm")) {
    // Among several questions it says "Next": Tab goes on to the next one. How that row looks when it's picked wasn't seen.
    const m = /^ {2}(?:([ ❯]) {4}Submit| {5}(Next))$/.exec(rows[last]);
    if (!m) return UNKNOWN;
    submit = { label: m[2] ?? "Submit", picked: m[1] === "❯" }; to--;
  }
  let from = to; while (from > first && optionAt(rows[from], place.at, "❯")?.n !== 1) from--;
  const list = numbered(rows, from, to, { ...place, mark: "❯" });
  if (!list) return UNKNOWN;
  if (permission) {
    const ask = blockUp(rows, from - 1), boxes = rows.map((r, i) => (i > first && i < ask && /^╌+$/.test(r) && wide(r) === cols ? i : -1)).filter((i) => i >= 0);
    if (!/^ \S/.test(rows[first]) || ask <= first || !join(rows.slice(ask, from), cols).endsWith("?") || rows.slice(ask, from).some((r) => indent(r) !== 1) || (boxes.length !== 0 && boxes.length !== 2)) return UNKNOWN;
    const part = (a, b) => asItStands(rows.slice(a, b).map((r) => r.replace(/^ │ ?/, "")));
    const body = boxes.length ? [part(first + 1, boxes[0]), part(boxes[0] + 1, boxes[1]), part(boxes[1] + 1, ask)] : [part(first + 1, ask)];
    if (!/^No\b/.test(list.at(-1).label)) return UNKNOWN;
    // One of an agent it started has that agent's name in its title, and a key at the edge that's else among the others.
    const title = rows[first].trim(), its = / · from the (\S.*) agent(?: {2,}ctrl\+x r to report unwanted prompt)?$/.exec(title);
    return question("permission", its ? title.replace(/ {2,}ctrl\+x r to report unwanted prompt$/, "") : title, [...body, prose(rows.slice(ask, from), cols)].filter(Boolean).join("\n\n"), list.map((o) => single(o, cols)), { held, ...(its && { helper: its[1] }) });
  }
  // A description stands under its label, in the same column. Where the break may be the screen's, both are the label.
  const parted = (o) => { let k = 1; while (o.label !== CHANGE && k < o.rows.length && !broke(o.rows[k - 1], o.rows[k], cols, 5)) k++; const label = join([head(o), ...o.rows.slice(1, k)], cols); return option(o, { label, about: join(o.rows.slice(k), cols), ticked: o.ticked ?? null, lasting: lasts(label) }); };
  if (plan) {
    const said = rows.findIndex((r, i) => i > first && r === "   Here is Claude's plan:"), lines = rows.map((r, i) => (i > said && i < from && /^ {2}[╌─]+$/.test(r) && wide(r) >= cols - 4 ? i : -1)).filter((i) => i >= 0);
    const ask = blockUp(rows, from - 1) > lines.at(-1) ? blockUp(rows, from - 1) : lines.at(-1) + 1;
    if (said < 0 || lines.length < 2 || !rows[lines[0]].includes("╌") || rows[from - 1].trim() && ask >= from) return UNKNOWN;
    const asked = rows.slice(lines.at(-1) + 1, from).join(" ").trim();
    if (!asked.endsWith("?")) return UNKNOWN;
    const body = rows.slice(lines[0] + 1, lines[1]), cut = !rows[lines[1]].includes("╌") || body.some((r) => /\s[↑↓]$/.test(r));
    const options = list.map(parted);
    if (options.at(-1).label !== CHANGE) return UNKNOWN;
    options.at(-1).own = true;
    return question("plan", "Ready to code?", `${asItStands(body.map((r) => r.replace(/\s+[↑↓]$/, "")))}\n\n${asked}`, options, { cut, ...(cut && { more: null }) });
  }
  const tabs = /^ {2}Ask(?: · (.+)| {2,}(.+))$/.exec(rows[first]);
  if (!tabs || rows[first + 1]?.trim() || !(has("enter to select") || has("enter to submit") || submit)) return UNKNOWN;
  const names = tabs[2]?.split(/\s{2,}/).map((t) => t.replace(/ ✔$/, "")), title = tabs[1] ?? names.slice(0, -1).join(" · ");
  if (names ? names.at(-1) !== "Submit" : submit?.label === "Next") return UNKNOWN;
  let words = rows.slice(first + 2, from);
  if (!words.some((r) => r.trim()) || words.some((r) => r.trim() && (indent(r) < 2 || optionAt(r, place.at, "❯")))) return UNKNOWN;
  if (words.filter((r) => r.trim()).every((r) => /^ {2}│( |$)/.test(r))) words = words.map((r) => r.replace(/^ {2}│ ?/, ""));
  const text = prose(words, cols), boxes = submit ? list.map(boxed) : list;
  if (boxes.some((o) => !o)) return UNKNOWN;
  const options = boxes.map(parted), end = options.at(-1);
  if (names && !submit && options.length === 2 && options[0].label === "Submit answers" && options[1].label === "Cancel") return question("choice", title, text, options);
  let line = null;
  if (has("enter to submit")) {                                // the last row is open for words of one's own
    if (!end.picked || submit) return UNKNOWN;
    line = [end.label, end.about].filter(Boolean).join(" "); if (line === OWN) line = ""; else end.label = "";
    end.about = "";
  } else if (end.label !== OWN) return UNKNOWN;
  end.own = true;
  return question(submit ? "ticks" : "choice", title, text, options, { submit, line });
}

// ---- Codex
// Its dialogs take the place of the row for messages and start two columns in, so a row that starts at the edge is the
// conversation's, but for the picked option of a permission.
const CODEX = ["tab to add notes", "enter to submit answer", "enter to submit all", "←/→ to navigate questions", "esc to interrupt", "tab or esc to clear notes"];
const NOTHING = "None of the above", PRESS = /^Press enter to confirm or esc to cancel( or o to open thread)?$/;
function codex({ rows, cols, cursor, at }) {
  const end = lastRow(rows);
  if (end < 0) return UNKNOWN;
  let foot = blockUp(rows, end);
  // On a tight screen a permission's keys stand right under its answers.
  if (optionAt(rows[foot], 2, "›")?.n === 1) for (let i = foot + 1; i <= end; i++) if (/^ {2}Press enter to confirm\b/.test(rows[i])) { foot = i; break; }
  const said = rows.slice(foot, end + 1).map((r) => r.trim());
  const keys = end - foot < 4 ? keysOf(said.join(" | "), "|", CODEX) : null, one = said.join(" ");
  if (keys) return codexAsks(rows, cols, at, foot, 4, keys.includes("tab or esc to clear notes"));
  if (PRESS.test(one)) return codexAsks(rows, cols, at, foot, 2, false, /^ {2}Would you like to \S/, PRESS.exec(one)[1] !== undefined);
  if (one === "enter select · esc back") return codexAsks(rows, cols, at, foot, 2, false, /^ {2}Implement this plan\?$/);
  if (/^enter submit\s+⌃\] skip\s+⇧→ main prompt$/.test(one)) return codexAsks(rows, cols, at, foot, 4, false, /^• Queued follow-up inputs$/);
  // The row for messages: its words, an empty row, and up to three rows of its own below.
  let k = end; while (k >= 0 && !rows[k].startsWith("›")) k--;
  if (k < 0 || rows.slice(k + 1, end + 1).some((r) => r.trim() && indent(r) < 2)) return UNKNOWN;
  const below = foot > k ? end - foot + 1 : 0, words = foot > k ? lastRow(rows, foot - 1) : end;
  if (below > 3 || (below && /\besc (close|back|to cancel)/.test(one))) return UNKNOWN;
  // An agent it started was opened: its line takes no words.
  if (bare(rows.slice(k, words + 1).join("")).startsWith("›Viewingsub-agent—directinputisdisabled")) return UNKNOWN;
  // With an empty row in it, it may be an older message with something else below: that's not told apart.
  if (blockUp(rows, words) !== k) return cursor ? UNKNOWN : LOOK;
  if (cursor) return inside(cursor, k, words) ? null : UNKNOWN;
  return words === k && rows[k] === "› Ask Codex to do anything" ? null : LOOK;
}
function codexAsks(rows, cols, at, foot, col, notes, head = /^ {2}(Question \d+\/\d+) \(\d+ unanswered\)$/, thread = false) {
  const place = { at: col, mark: "›", deep: col + 3 };
  let last = lastRow(rows, foot - 1), line = null;
  if (notes) {
    const from = blockUp(rows, last);
    if (!/^ {2}› /.test(rows[from]) || rows.slice(from + 1, last + 1).some((r) => indent(r) < 4)) return UNKNOWN;
    line = join([rows[from].slice(4), ...rows.slice(from + 1, last + 1)], cols); if (line === "Add notes") line = "";
    last = lastRow(rows, from - 1);
  }
  const from = blockUp(rows, last), list = numbered(rows, from, last, place);
  if (!list) return UNKNOWN;
  // Its first row is the first such row under the conversation. A second one may be an agent's own words: then only the
  // dialog's background says where it starts.
  const queued = head.source.startsWith("^•");
  let start = from - 1; while (start >= 0 && !(rows[start].trim() && indent(rows[start]) === 0)) start--;
  let tops = queued ? (head.test(rows[start] ?? "") ? [start] : []) : rows.map((r, i) => (i > start && i < from && head.test(r) ? i : -1)).filter((i) => i >= 0);
  if (!queued && (tops.length !== 1 || start < 0)) {
    // A permission's keys stand below that background, and its picked answer has another one.
    let g = head.source.includes("Would") ? from - 1 : foot;
    const ground = at?.(g, 0).bg;
    if (!tops.length || !at || ground === null) return at ? UNKNOWN : LOOK;
    while (g > 0 && at(g - 1, 0).bg === ground) g--;
    while (g < from && !rows[g].trim()) g++;
    if (!tops.includes(g) || g === 0) return UNKNOWN;
    tops = [g];
  }
  if (!tops.length) return UNKNOWN;
  // Rows like options above the options: a list in the question's own words has the question's colour.
  const twins = rows.map((r, i) => (i > tops[0] && i < from && optionAt(r, col, "›") ? i : -1)).filter((i) => i >= 0);
  if (twins.some((i) => optionAt(rows[i], col, "›").picked)) return UNKNOWN;
  if (twins.length && col === 4) {
    if (!at) return LOOK;
    const tone = (i, k) => { const l = at(i, k); return `${l.fg} ${l.bold}`; }, words = tone(tops[0] + 1, 2);
    if (twins.some((i) => tone(i, col) !== words) || list.some((o) => tone(o.row, col) === words)) return UNKNOWN;
  }
  const first = tops[0], heads = [first]; if (head.source.includes("Would")) while (!rows[heads.at(-1)].endsWith("?") && rows[heads.at(-1) + 1]?.trim()) heads.push(heads.at(-1) + 1);
  const title = join(rows.slice(first, heads.at(-1) + 1), cols), body = rows.slice(heads.at(-1) + 1, from), text = prose(body, cols);
  if (head.source.includes("Would")) {
    // An agent it started: the first words name its thread, and only then a key opens that.
    const its = /^Thread: \S*?([^/\s]+)$/.exec(text.split("\n")[0])?.[1] ?? null, options = list.map((o) => single(o, cols));
    if (thread && its === null) return UNKNOWN;
    return title.endsWith("?") && options[0].label === "Yes, proceed (y)" && options.at(-1).label === "No, and tell Codex what to do differently (esc)" ? question("permission", title, asItStands(body), options, thread ? { helper: its } : {}) : UNKNOWN;
  }
  const options = columns(list, cols);
  if (!options) return UNKNOWN;
  if (head.source.includes("Implement")) return !options.at(-1).label.startsWith("No, stay in Plan mode") ? UNKNOWN : question("plan", title, text, options);
  const own = options.at(-1);
  if (own.label !== (queued ? "Other" : NOTHING) || !text) return UNKNOWN;
  own.own = true;
  return question("choice", queued ? "Queued follow-up inputs" : head.exec(rows[first])[1], text, options, { line });
}
// Labels and descriptions side by side: the one column in which the second starts on every row that has one.
function columns(list, cols) {
  const gap = (r, c) => r.length <= c - 2 || /^ {2}/.test(r.slice(c - 2, c)), found = new Set();
  for (const m of list[0].rows[0].slice(list[0].from).matchAll(/ {2,}(?=\S)/g)) found.add(list[0].from + m.index + m[0].length);
  const good = [...found].filter((c) => list.every((o) => o.rows.every((r) => gap(r, c) && !(r.length > c && r[c] === " "))));
  if (good.length > 1 || (!good.length && list.some((o) => o.rows.some((r) => / {2,}\S/.test(r.trim()))))) return null;
  const c = good[0] ?? Infinity;
  return list.map((o) => { const label = join(o.rows.map((r, i) => r.slice(i ? 0 : o.from, c)), Math.min(cols, c)); return option(o, { label, about: c === Infinity ? "" : join(o.rows.map((r) => r.slice(c)), cols - c), lasting: lasts(label) }); });
}

// ---- Antigravity
// It wraps at the very edge and draws a question's own list like its options. So nothing in the whole question may look
// like an option but the options, unless the colours tell (its question is bold).
const AGY = ["↑/↓ Navigate", "→ Next", "← Back", "enter Select", "enter Submit", "enter Submit All", "space Toggle", "tab Amend", "tab Complete", "ctrl+g edit/expand command", "ctrl+r Review", "esc Skip", "esc Back"];
const ANSWER = "  Your answer:";
function agy({ rows, cols, cursor, at }) {
  const full = (r) => /^─{10,}$/.test(r) && wide(r) === cols, end = lastRow(rows);
  if (end < 1) return UNKNOWN;
  const keys = /^ {2}\S/.test(rows[end - 1]) ? keysOf(rows[end - 1], " · ", AGY, wide(rows[end - 1]) >= cols - 1) : null;
  if (keys && !keys.includes("tab Complete")) return agyAsks(rows, cols, at, end - 1, keys, full);
  let low = end; while (low >= 0 && !full(rows[low])) low--;
  let high = low - 1; while (high >= 0 && !full(rows[high])) high--;
  if (high < 0 || !/^>( |$)/.test(rows[high + 1]) || high + 1 >= low || rows.slice(high + 2, low).some((r) => r.trim() && indent(r) < 2)) return UNKNOWN;
  if (!inside(cursor, high + 1, low - 1)) return UNKNOWN;
  const under = rows.slice(low + 1, end + 1);
  return keys || (under.length <= 2 && under.every((r) => r.trim())) || (cursor && /^\s+\S +Fetching matches/.test(under[0])) ? null : cursor ? UNKNOWN : LOOK;
}
function agyAsks(rows, cols, at, foot, keys, full) {
  const has = (k) => keys.includes(k), tops = rows.map((r, i) => (i < foot && (r === "Question" || r === "Command") && full(rows[i + 1] ?? "") && !rows[i + 2]?.trim() ? i : -1)).filter((i) => i >= 0);
  const top = tops[0], asks = rows[top] === "Question";
  if (tops.length !== 1) return UNKNOWN;
  // With nothing above it, these may be words of a longer command: its title is bold, they aren't.
  if (lastRow(rows, top - 1) < 0) { if (asks) return UNKNOWN; if (!at) return LOOK; }
  const body = top + 3, coloured = at && at(top, 0).fg !== null;
  let last = lastRow(rows, foot - 1), line = null;
  if (has("esc Back")) {
    const open = rows.map((r, i) => (i > body && i < foot && r === ANSWER ? i : -1)).filter((i) => i >= 0);
    if (open.length !== 1 || !asks || rows[open[0] - 1].trim()) return UNKNOWN;
    line = join(rows.slice(open[0] + 1, foot), cols); last = lastRow(rows, open[0] - 1);
  }
  let marks = []; for (let i = body; i <= last; i++) if (optionAt(rows[i], 2, ">")) marks.push(i);
  if (marks.some((i, k) => optionAt(rows[i], 2, ">").n !== k + 1)) {
    if (!at) return LOOK;
    const from = marks.findLast((i) => optionAt(rows[i], 2, ">").n === 1);
    if (!asks || !at(body, 0).bold || marks.some((i) => at(i, 2).bold !== i < from)) return UNKNOWN;
    marks = marks.filter((i) => i >= from);
  }
  const from = marks[0], list = from > body && numbered(rows, from, last, { at: 2, mark: ">", deep: 0 });
  if (!list) return UNKNOWN;
  if (!asks) {
    const ask = from - 1, said = rows[ask] === "Run this command?" && rows[body] === "Requesting permission for:";
    if (!said || list.at(-1).label !== "No, cancel" || (at && !at(top, 0).bold)) return UNKNOWN;
    // Tab opens a line inside an answer: then a digit is a letter in it.
    if (has("enter Submit") || list.some((o) => /^(Yes|No), and tell Antigravity CLI what to do\b/.test(o.label))) return UNKNOWN;
    // Of a longer command it shows four rows and says how many are hidden, or on a small screen only "..." behind the last one.
    const words = rows.slice(body + 1, ask), cut = words.some((r) => /^ *⋯ \(\d+ lines? hidden\)$/.test(r)) || /\.\.\.$/.test(rows[lastRow(rows, ask - 1)]);
    return question("permission", "Command", asItStands(rows.slice(body, ask)) + "\n\n" + rows[ask], list.map((o) => single(o, cols)), cut ? { cut, more: "ctrl+g" } : {});
  }
  const words = lastRow(rows, from - 1), m = /^(Question \d+\/\d+): (.*)$/.exec(rows[body]);
  if (!m || words === from - 1) return UNKNOWN;
  const text = prose([m[2], ...rows.slice(body + 1, words + 1)], cols);
  // The conversation above repeats the question. One that isn't there may be a head inside the agent's own words.
  if (!bare(rows.slice(0, top).join("")).includes("?" + bare(text)) && !(coloured && at(top, 0).fg !== at(body, 0).fg)) return at ? UNKNOWN : LOOK;
  const ticks = has("space Toggle"), end = list.at(-1), boxes = list.map((o) => (ticks && o !== end ? boxed(o) : o));
  if (boxes.some((o) => !o) || end.label !== "Write-in..." || end.rows.length > 1 || (line !== null && !end.picked)) return UNKNOWN;
  const options = boxes.map((o) => ({ ...single(o, cols), ticked: o.ticked ?? null }));
  options.at(-1).own = true;
  return question(ticks ? "ticks" : "choice", m[1], text, options, { line, submit: ticks ? { label: "Submit", picked: true } : null });
}

// ---- Pi
// The row for messages and what stands in its place lie between the last two rules at the edge. A question
// comes from an extension: the two that ship with Pi, and the list any extension may show.
const PI = { list: ["↑↓ navigate • Enter to select • Esc to cancel", "↑↓ navigate • Enter select • Esc cancel", "Tab/←→ navigate • ↑↓ select • Enter confirm • Esc cancel"].map(bare), open: ["Enter to submit • Esc to go back", "Enter to submit • Esc to cancel"].map(bare), select: bare("↑↓ navigate enter select escape/ctrl+c cancel") };
function pi({ rows, cols, at }) {
  // More of them: Pi's own lists have some, and so may a text that's being written; that one has no colour.
  const rules = rows.map((r, i) => (/^──.*──$/.test(r) && (!at || at(i, 0).fg !== null) ? i : -1)).filter((i) => i >= 0), [top, low] = rules.slice(-2), end = lastRow(rows);
  if (!at && rules.length > 2) return LOOK;
  if (rules.length < 2 || low - top < 2 || end === low || end - low > 5 || rows.slice(low + 1, end + 1).some((r) => !r.trim())) return UNKNOWN;
  const inner = rows.slice(top + 1, low);
  if (inner.length === 1 && !inner[0].trim()) return null;
  const last = lastRow(inner), foot = last < 0 ? 0 : blockUp(inner, last), keys = bare(inner.slice(foot, last + 1).join("")), span = wide(rows[low]);
  const plain = /^─+$/.test(rows[top]) && /^─+$/.test(rows[low]) && wide(rows[top]) === span;
  if (PI.select === keys) return plain && last === inner.length - 2 && !inner[0].trim() ? piSelects(inner, foot, cols) : UNKNOWN;
  if (PI.list.includes(keys) || PI.open.includes(keys)) {
    // Made narrower while they stand, these two are cut at the edge and lose words, until the next key. A row that ends
    // there may be one of those.
    if (!plain || last !== inner.length - 1) return UNKNOWN;
    if (span >= cols && inner.some((r) => wide(r) >= cols - 1 && !/^ ─+$/.test(r))) return CUT;
    return piAsks(inner, foot, span, PI.open.includes(keys));
  }
  if (inner.some((r) => /\b(esc|escape|enter|ctrl\+c)\b.*\b(cancel|submit|select|close|back)\b/i.test(r)) || indent(inner[0]) > 0) return UNKNOWN;
  if (!at) return LOOK;
  let cells = 0; for (let i = top + 1; i < low; i++) for (let k = 0; k < cols; k++) if (at(i, k).inverse) cells++;
  return cells === 1 || cells === 2 ? null : UNKNOWN;          // its cursor, which is wide on a wide letter
}
function piSelects(inner, foot, cols) {
  const last = lastRow(inner, foot - 1), from = blockUp(inner, last), list = [];
  for (const r of inner.slice(from, last + 1)) {
    const m = /^ (→| ) (\S.*)$/.exec(r);
    if (m) list.push({ n: list.length + 1, picked: m[1] === "→", label: m[2], rows: [r] });
    else if (list.length && indent(r) === 1) list.at(-1).rows.push(r);
    else return UNKNOWN;                                       // also "(3/12)": there are more than it shows
  }
  const head = lastRow(inner, from - 1), title = inner.slice(1, head + 1);
  if (from < 3 || head < 1 || !title[0].trim()) return UNKNOWN;
  const options = list.map((o) => single(o, cols)), ends = title.findIndex((r) => !r.trim()), some = (w) => options.some((o) => w.test(o.label));
  const top = title.slice(0, ends < 0 ? title.length : ends), rest = ends < 0 ? [] : title.slice(ends);
  // With a yes and a no it lets something happen. Whatever its answers are called, any of its rows may be the command.
  const allows = some(/^(yes|allow)\b/i) && some(/^(no|deny|reject|cancel)\b/i);
  return question(allows ? "permission" : "choice", asItStands(top), asItStands(rest), options, { program: true });
}
function piAsks(inner, foot, cols, open) {
  const tabs = /^ ← .* ✓ Submit {2}→$/.test(inner[0]), first = tabs ? 2 : 0;
  let last = lastRow(inner, foot - 1), line = null;
  if (last < first || (tabs && inner[1].trim()) || indent(inner[first]) !== 1) return UNKNOWN;
  if (tabs && inner[first] === " Ready to submit") return inner[last] === " Press Enter to submit" ? question("choice", "", prose(inner.slice(first, last), cols), [], { submit: { label: "Press Enter to submit", picked: true } }) : UNKNOWN;
  if (open) {
    const said = inner.map((r, i) => (r === " Your answer:" ? i : -1)).filter((i) => i >= 0), rule = (r) => /^ ─+$/.test(r ?? "");
    if (said.length !== 1 || !rule(inner[said[0] + 1]) || !rule(inner[last]) || last - said[0] < 3) return UNKNOWN;
    line = join(inner.slice(said[0] + 2, last), cols); last = lastRow(inner, said[0] - 1);
  }
  const marks = inner.map((r, i) => (i >= first && i <= last && optionAt(r, 2, ">") ? i : -1)).filter((i) => i >= 0), from = marks[0];
  const list = marks.length && marks.every((i, k) => optionAt(inner[i], 2, ">").n === k + 1) && numbered(inner, from, last, { at: 2, mark: ">", deep: 2 }), words = lastRow(inner, from - 1);
  if (!list || words < first || words === from - 1) return UNKNOWN;
  const options = list.map((o) => { let k = 1; while (k < o.rows.length && indent(o.rows[k]) < 5) k++; const label = join([head(o), ...o.rows.slice(1, k)], cols).replace(/ ✎$/, ""), own = o === list.at(-1) && label === "Type something."; return option(o, { label, about: join(o.rows.slice(k), cols), own, lasting: lasts(label) }); });
  if (open && !(options.at(-1).own && options.at(-1).picked)) return UNKNOWN;
  return question("choice", "", prose(inner.slice(first, words + 1), cols), options, { line });
}

// ---- What the worker calls
const READ = new Map(Object.entries({ claude, "claude-code": claude, codex, agy, antigravity: agy, pi }));
const unsure = (look, cut = false) => ({ id: "", kind: "unknown", title: "", text: "", options: [], submit: null, line: null, held: false, cut, ...(cut && { more: "arrows" }), look });
// Whether an agent is known here at all, by the name of its table, or null.
export const knows = (agent) => READ.get(agent)?.name ?? null;
// Whether this question loses words when the window gets narrower (Pi's two tools, which wrap nothing again).
export const cuts = (agent, q) => knows(agent) === "pi" && Boolean(q) && (q.cut || (q.kind === "choice" && q.title === ""));

// agent: the name its program has. screen: { rows, cols } from the terminal's text, or a whole picture (picture.js), which
// tells more. report: what the agent says of itself, { state, msg }.
// null: it asks nothing and its line for messages is open. Otherwise the question; `unknown` when something else is there,
// with look: true when only the text was given and a picture may tell, and cut: true when words are missing at the edge until
// the agent draws again, which any arrow key makes it do.
export function asks(agent, screen, report = null) {
  const read = READ.get(agent);
  let q = read && screen?.rows?.length ? read({ ...screen, rows: kept(screen.rows) }) : UNKNOWN;
  // It says it waits and there's no question to see. Antigravity's plan is the one that's answered with a message.
  if (q === null && report?.state === "blocked" && !(read === agy && /^approve plan\b/i.test(report.msg ?? ""))) q = UNKNOWN;
  return q === LOOK ? unsure(true) : q === CUT ? unsure(false, true) : q === UNKNOWN ? unsure(false) : q;
}

// What stands in the agent's line for messages: { text, empty }. A hint in it is no text. null: that line isn't open, or
// it can't be told (without colours a hint looks like words). text: null when it has more than one row and an empty one
// among them: then it isn't empty, and what else it holds isn't said, but for `raw`, all its words without a space.
export function lineOf(agent, picture) {
  const read = READ.get(agent);
  if (!read || !picture?.at || read(picture) !== null) return null;
  const { rows, cols, cursor, at } = picture, sign = { claude: "❯", codex: "›", agy: ">" }[read.name];
  let from, to, left = 2;
  if (read === pi) { [from, to] = rows.flatMap((r, i) => (/^──.*──$/.test(r) && at(i, 0).fg !== null ? [i] : [])).slice(-2); from++; to--; left = 0; }
  else {
    from = cursor.row; while (from >= 0 && !rows[from].startsWith(sign)) from--;
    // Two of them end at a rule. Codex's doesn't, and with an empty row in it codex() doesn't know it.
    to = cursor.row; while (to + 1 < rows.length && (read === codex ? rows[to + 1].trim() && indent(rows[to + 1]) >= 2 : !/^[─▔]{10}/.test(rows[to + 1]))) to++;
  }
  if (from < 0) return null;
  if (to > from && rows.slice(from, to + 1).some((r) => !r.slice(left).trim())) return { text: null, empty: false, raw: bare(rows.slice(from, to + 1).map((r) => r.slice(left)).join("")) };
  const text = join(rows.slice(from, to + 1).map((r) => r.slice(left)), cols);
  if (!text) return { text: "", empty: true };
  let hint = read !== pi; for (let i = from; hint && i <= to; i++) for (let k = left; k < rows[i].length; k++) if (rows[i][k] !== " " && !at(i, k).inverse && !(read === agy ? at(i, k).fg === 8 : at(i, k).dim)) { hint = false; break; }
  if (hint) return { text: "", empty: true };
  return read !== pi && cursor.row === from && cursor.col <= left ? null : { text, empty: false };
}

// Whether the cursor stands behind the last word in that line, so that more text would go on there and not in the middle.
export function atItsEnd(agent, picture) {
  const read = READ.get(agent);
  if (typeof lineOf(agent, picture)?.text !== "string") return false;
  const { rows, cursor, at } = picture;
  let row = cursor.row, { col } = cursor;
  if (read === pi) {                                           // it draws a cursor of its own, a cell the other way round
    const low = rows.findLastIndex((r, i) => /^──.*──$/.test(r) && at(i, 0).fg !== null), cells = [];
    for (let i = low - 1; i >= 0 && !/^──.*──$/.test(rows[i]); i--) for (let k = 0; k < picture.cols; k++) if (at(i, k).inverse) cells.push([i, k]);
    if (cells.length !== 1) return false;
    [[row, col]] = cells;
    if (row !== low - 1) return false;
  } else if (rows[row + 1]?.trim() && indent(rows[row + 1]) >= 2) return false;
  return wide(rows[row]) <= col;
}
