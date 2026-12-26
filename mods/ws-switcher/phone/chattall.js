// A question that's higher than its screen: what of it can be seen, so that a chat can show that part and say that the
// terminal has the rest. And how Claude and Codex lay a text out, to tell whether a saved one is what stands there. Pure.
//
// What isn't on the screen is never filled in for a command or a change: something in between may have rewritten it, and no
// reader of a screen could tell. Only a plan has its rest from what's saved: it's the agent's own message.
//
// Made from Claude Code 2.1.354 and Codex 0.180.0. Antigravity and Pi: none known, so null.
import { createHash } from "node:crypto";
import { asks, knows, visible } from "./asks.js";
import { widthOf } from "./picture.js";

export const wide = (s) => { let n = 0; for (const c of s) n += widthOf(c); return n; };
const lastRow = (rows, i = rows.length - 1) => { while (i >= 0 && !rows[i].trim()) i--; return i; };
const least = (rows) => Math.min(99, ...rows.filter((r) => r.trim()).map((r) => r.length - r.trimStart().length));
const block = (rows) => { const n = least(rows); return rows.map((r) => r.slice(n).trimEnd()).join("\n"); };
export const base = (path) => String(path ?? "").split("/").pop();
// Signs whose place on a screen isn't sure, or that nobody would see: control signs, tabs, other spaces, marks, fillers.
const ODD = /[^\P{C}\n]|[^\P{Z} ]|[\p{M}\p{Default_Ignorable_Code_Point}]/u;
export const odd = (s) => ODD.test(s);
// Fewer rows of a plan than this say too little about which one it is.
const LEAST = 5;
export const same = (a, b) => a.length === b.length && a.every((r, i) => r === b[i]);

// ---- Reading
const named = (q, more) => { const all = { ...q, ...more }; return { ...all, id: createHash("sha256").update(JSON.stringify([all.kind, all.title, all.text, all.options.map((o) => (o.own ? "own" : o.label + o.about)), "a part"])).digest("base64url").slice(0, 16) }; };

// Claude, a permission: its end stands there, "↑ 51 more lines" below the answers. The question and the answers are read by
// asks(), in a dialog of their own with a body that can't be taken for anything: the agent's words never get there.
const MORE = /^ ↑ ([1-9]\d{0,5}) more lines$/, KEYS = new Set(["tab to amend", "ctrl+x r to report unwanted prompt", "ctrl+x ctrl+k twice to stop background agents", "esc to cancel"]);
const FORMS = [[/^Do you want to proceed\?$/, "run", "Bash command"], [/^Do you want to make this edit to (.+)\?$/, "edit", "Edit file"], [/^Do you want to create (.+)\?$/, "create", "Create file"]];
function claudeEnd({ rows, cols }) {
  const end = lastRow(rows), at = [end - 3, end - 2, end - 1].filter((i) => MORE.test(rows[i] ?? ""));
  if (at.length !== 1) return null;
  const foot = rows.slice(at[0] + 1, end + 1), keys = foot.map((r) => r.trim()).join(" ").split(" · ");
  if (foot.some((r) => !/^ \S/.test(r)) || !keys.every((k) => KEYS.has(k)) || !keys.includes("tab to amend") || !keys.includes("esc to cancel")) return null;
  const dashes = "╌".repeat(cols); let line = at[0]; while (line >= 0 && rows[line] !== dashes) line--;
  const seen = rows.slice(0, line);
  if (line < 1 || seen.some((r) => r.trim() && !r.startsWith(" ")) || seen.includes(dashes)) return null;
  const compact = Boolean(rows[line + 1].trim()), rest = rows.slice(line + (compact ? 1 : 2), at[0]);
  if (!rest[0]?.trim() || rest.some((r) => !r.trim())) return null;
  // Where the question ends and its answers begin is told by asks(): an empty row in between or none, both are known.
  const q = asks("claude", { rows: ["─".repeat(cols), " Bash command", "", dashes, " x", dashes, "", ...rest, "", ...foot], cols });
  if (q?.kind !== "permission" || q.held || !q.text.startsWith("x\n\n")) return null;
  const ask = q.text.slice(3);
  for (const [is, form, title] of FORMS) {
    const m = is.exec(ask);
    if (m) return { q: named(q, { title, text: visible(block(form === "run" ? seen.map((r) => r.replace(/^ │ ?/, "")) : seen)) + "\n\n" + ask, cut: true, more: null }), side: "end", rows: seen, hidden: Number(MORE.exec(rows[at[0]])[1]), form, file: m[1] ?? null };
  }
  return null;
}

// A session with a name has it in a rule under the dialog, which belongs to neither (asks.js claude()).
function unnamed({ rows, cols, ...s }) { const end = lastRow(rows); return { ...s, cols, rows: /^─{10,} .+ ─+$/.test(rows[end] ?? "") && wide(rows[end]) === cols ? rows.slice(0, end) : rows }; }

// Claude, a plan: its start stands there, and a "↓" at the edge of the last row says that it goes on.
const READY = "   Ready to code?", HERE = "   Here is Claude's plan:";
function claudePlan({ rows, cols }) {
  const top = rows.findLastIndex((r) => /^▔+$/.test(r) && wide(r) === cols);
  if (top < 0 || rows[top + 1] !== READY) return null;
  const from = rows.findIndex((r, i) => i > top && /^ {2}╌+$/.test(r) && wide(r) >= cols - 4), to = rows.findLastIndex((r, i) => i > from && /^ {2}─+$/.test(r) && wide(r) >= cols - 4), one = rows.findIndex((r, i) => i > to && /^ {3}[❯ ] 1\. /.test(r));
  if (from < 0 || to < 0 || one < 0 || rows.slice(top + 2, from).some((r) => r.trim() && r !== HERE)) return null;
  const body = rows.slice(from + 1, to), last = body.length - 1;
  if (last < 0 || !/\S\s+↓$/.test(body[last]) || body.slice(0, last).some((r) => /\s[↑↓]$/.test(r))) return null;
  const q = asks("claude", { rows: [rows[top], READY, HERE, "", ...rows.slice(from, one), "", ...rows.slice(one)], cols });
  if (q?.kind !== "plan" || !q.cut) return null;
  const foot = rows.slice(one).map((r) => r.trim()).join(" "), file = / · ([~/…]\S*\.md) · esc to cancel$/.exec(foot);
  return file && { q, side: "start", rows: body.map((r, i) => (i === last ? r.replace(/\s+↓$/, "") : r)), hidden: null, form: "plan", file: file[1] };
}

// Codex, a command: its start stands there, and "[… 78 lines] ⌃a view all" counts every row from the title to its end.
const RUN = "  Would you like to run the following command?", ALL = /^ {2}\[… ([1-9]\d{0,5}) lines\] ⌃a view all$/;
function codexStart({ rows, cols }) {
  const m = rows.findLastIndex((r) => ALL.test(r)), titles = rows.flatMap((r, i) => (i < m && r === RUN ? [i] : [])), end = lastRow(rows);
  if (titles.length !== 1 || !/^› 1\. |^ {2}1\. /.test(rows[m + 1] ?? "")) return null;
  const press = rows.findIndex((r, i) => i > m && /^ {2}Press enter to confirm\b/.test(r)), top = titles[0], from = rows.findIndex((r, i) => i > top && r.startsWith("  $ ")), over = rows.slice(top + 1, from).join("\n");
  const its = /^\n(?:( {2}Thread: \S+)\n\n)? {2}Environment: \S.*\n\n {2}Reason: \S.*(?:\n {2}\S.*)*\n$/.exec(over);
  if (from < 0 || from >= m || press < 0 || !its) return null;
  const q = asks("codex", { rows: ["• x", "", RUN, "", ...(its[1] ? [its[1], ""] : []), "  $ x", "", ...rows.slice(m + 1, press), "", ...rows.slice(press, end + 1)], cols });
  if (q?.kind !== "permission" || !q.text.endsWith("$ x") || Boolean(its[1]) !== Boolean(q.helper)) return null;
  return { q: named(q, { text: visible(block(rows.slice(top + 2, m))), cut: true, more: null }), side: "start", rows: rows.slice(from, m), hidden: Number(ALL.exec(rows[m])[1]), form: "run", file: null };
}

// agent and picture as asks() takes them. null: no question of this kind, or one that isn't known row by row. Otherwise
// q: the question in asks()' form with cut: true and more: null (another key shows the rest), and its visible part as its
// text; side: which end of it is on the screen; rows: that part as it stands; hidden: the number the dialog tells, or null;
// form: run, edit, create or plan; file: the one it names, or null.
export function tall(agent, picture) {
  const who = knows(agent);
  if (!picture?.rows?.length) return null;
  const s = { rows: picture.rows.map((r) => r.trimEnd()), cols: picture.cols };
  return who === "claude" ? claudeEnd(unnamed(s)) ?? claudePlan(unnamed(s)) : who === "codex" ? codexStart(s) : null;
}

// ---- Laying out, as Codex does
// The rows one line takes: words whole, a longer one begins a row of its own and is cut, wide signs count two. Of the blanks
// at a break one goes, the rest begins the next row. Tabs are left out, without a sign.
export function wrap(line, width) {
  const rows = []; let row = "";
  for (let word of line.replaceAll("\t", "").match(/ +|[^ ]+/g) ?? []) {
    if (word[0] === " ") {
      const room = width - wide(row);
      if (word.length > room) { rows.push(row + word.slice(0, room)); row = word.slice(room + 1); } else row += word;
      continue;
    }
    if (row && wide(row) + wide(word) > width) { rows.push(row); row = ""; }
    while (wide(word) > width) {
      let n = 0, k = 0; for (const c of word) { n += widthOf(c); if (n > width) break; k += c.length; }
      if (!k) return [...rows, line];                         // a sign that's wider than the row
      rows.push(word.slice(0, k)); word = word.slice(k);
    }
    row += word;
  }
  return [...rows, row].map((r) => r.trimEnd());
}
// Whether two of these rows could just as well be one line that didn't fit: then nobody sees whether a blank or a line's end
// stands between them, and `echo a` with `rm b` under it is another command than `echo a rm b`.
export const couldBeOne = (rows, width) => rows.some((r, i) => i > 0 && r.trim() && rows[i - 1].trim() && wide(rows[i - 1]) + 1 + wide(/^\s*\S*/.exec(r)[0]) > width);
// A plan's rows, for the few forms that were seen: headings with their signs, an empty row on either side of them, "•" for
// "-", numbers as they are, and no ` or **. Anything else comes out other than it stands there, and so it doesn't fit.
export function codexPlanRows(text, width) {
  const out = [], gap = () => { if (out.length && out.at(-1) !== "") out.push(""); };
  let after = false;                                          // the row before was a heading
  for (const line of text.replace(/\s+$/, "").split("\n")) {
    if (!line.trim()) { gap(); after = false; continue; }
    const heading = /^#{1,6} /.test(line), plain = line.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").trimEnd(), item = /^(?:[-*] |(\d+\. ))(.*)$/.exec(plain);
    if (heading || after) gap();
    after = heading;
    if (!item) { out.push(...wrap(plain, width)); continue; }
    const mark = item[1] ?? "• ";
    wrap(item[2], width - mark.length).forEach((r, i) => out.push((i ? " ".repeat(mark.length) : mark) + r));
  }
  return out;
}

// ---- A plan
// Its signs for headings, lists and weight are drawn, not written. What's left are its words, one by one and in order.
export const wordsOf = (s) => s.split(/\s+/).map((w) => w.replace(/[`*]/g, "")).filter((w) => w && !/^(#{1,6}|[-+•])$/.test(w));
// The name at the end of the keys has its middle, or its start, left out.
function fileIs(shown, path) {
  const cut = shown.lastIndexOf("…"), tail = base(shown.slice(cut + 1)), name = base(path);
  return cut < 0 || shown.slice(cut).includes("/") ? tail === name : tail.length >= 12 && name.endsWith(tail);
}
// The text of a plan whose start is on the screen (t: what tall() read), from the very file the dialog names, or null.
export function planOf(t, texts) {
  const files = texts.filter((x) => x.from === "file" && x.tool === "ExitPlanMode" && typeof x.text === "string" && fileIs(t.file, x.name));
  if (files.length !== 1 || /[^\P{Cc}\n\t]/u.test(files[0].text)) return null;
  const seen = wordsOf(t.rows.join("\n")), all = wordsOf(files[0].text);
  return t.rows.filter((r) => r.trim()).length >= LEAST && all.length > seen.length && same(all.slice(0, seen.length), seen) ? files[0].text : null;
}
// Whether these rows, two columns in, are the end of this plan and only that: some of it is above them. Where exactly Codex
// breaks a plan's long line wasn't seen, so any one width will do that gives every row in sight.
export function endsPlan(rows, text, cols) {
  if (rows.filter((r) => r.trim()).length < LEAST || rows.some((r) => r.trim() && !r.startsWith("  "))) return false;
  const seen = rows.map((r) => r.slice(2));
  return [4, 3, 2, 1, 0].some((less) => { const all = codexPlanRows(text, cols - less); return all.length > seen.length && same(all.slice(-seen.length), seen); });
}
