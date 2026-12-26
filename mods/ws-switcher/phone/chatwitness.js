// The second witness for Codex, Antigravity and Pi: which conversation stands on a session's screen. What holds.js says of
// them can be behind until the next message (after /clear a Codex still holds the old one's file), so the last words of a
// conversation have to be seen as well before a message goes into it. It's no proof for a yes, only for which conversation
// this is, so it's loose about signs. Pure, but for planFile().

import fs from "node:fs";
import path from "node:path";

const END = 40;          // letters and digits of a text that have to stand there, its last ones
const SHORT = 16;        // fewer than that could be anybody's words
const SETTLED = 500;     // ms a turn has to go on before a longer file says anything: the turn before may still be written
const PLAN = 2 << 20;    // bytes of a plan

// ---- What stands on the screen

// The rows above the agent's own line that belong to the conversation in front, or null when there's no such line. What
// stands above the head of a new session is another one's. whole: that head is in sight, and so is all that was said since.
const HEAD = { codex: /^\s*>_ OpenAI Codex \(/, agy: /\bAntigravity CLI \d/, pi: /^ ✓ New session started$|^ ▀▀█ {2}v\d/ };
const RULE = /^──.*──$/;
function above(agent, { rows = [] } = {}) {
  const is = agent === "pi" ? (r) => RULE.test(r.trimEnd()) : agent === "codex" ? (r) => r.startsWith("›") : agent === "agy" ? (r) => r.startsWith(">") : null;
  if (!is) return null;
  let line = rows.findLastIndex(is);
  if (agent === "pi" && line >= 0) line = rows.slice(0, line).findLastIndex(is); // its line stands between two rules
  // A message of Codex's looks like its line, but nothing stands at the edge below that one.
  if (line < 0 || (agent === "codex" && rows.slice(line + 1).some((r) => /^\S/.test(r)))) return null;
  const over = rows.slice(0, line), head = over.findLastIndex((r) => HEAD[agent].test(r.trimEnd()));
  return { rows: over.slice(head + 1), whole: head >= 0, under: rows.slice(line + 1) };
}

const letters = (s) => s.normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");
// How a text can stand there: a link with its address, without it, with the line it leads to (Antigravity draws #L4 as :4 and
// #L1-L3 as :1-3), or the address alone; and the language of a block of code
// is left out by some.
const LINE = /#L(\d+)(?:-L?(\d+))?$/;
const LINK = /!?\[([^\]\n]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g;
function ways(text) {
  const bare = text.replace(/^([ \t]*(?:```|~~~)).*$/gm, "$1");
  return [...new Set([text, bare].flatMap((t) => [t, t.replace(LINK, "$1"), t.replace(LINK, (_, words, to) => `${words} ${LINE.exec(to)?.slice(1).filter(Boolean).join("-") ?? ""}`), t.replace(LINK, "$2")]).map(letters))];
}
// "long": its end stands there. "short": it's a short text, and rows of their own say just that. null: neither.
function stands(rows, last) {
  if (!last?.text) return null;
  const lines = rows.map(letters), all = lines.join("");
  for (const w of ways(last.text)) {
    if (w.length >= SHORT || !last.whole) { if (w.length >= SHORT && all.includes([...w].slice(-END).join(""))) return "long"; continue; }
    if (!w) continue;
    for (let i = 0; i < lines.length; i++) {
      let one = "";
      for (let k = i; lines[i] && k < lines.length && one.length < w.length; k++) one += lines[k];
      if (one === w) return "short";
    }
  }
  return null;
}

// Codex keeps the beginning of a message that's scrolled away in its first row.
function pinned(rows, last) {
  const row = letters(/^› (.*)…$/.exec(rows[0]?.trimEnd() ?? "")?.[1] ?? "");
  return row.length >= SHORT && letters(last?.start ?? "").startsWith(row);
}

// Whether these last words stand on this screen, above the agent's line: "both", "me", "said", or null.
// agent: codex, agy or pi. screen: { rows, cols }. last: as chatend.js gives it. seen: the same conversation was witnessed in
// this turn or the one before, so a short answer will do when its message is out of sight. A short message alone never does:
// after /clear the same "ok" may be the first word of the next conversation.
export function holds(agent, screen, last, { seen = false } = {}) {
  const there = above(agent, screen);
  if (!there || !last) return null;
  const { rows } = there, said = stands(rows, last.said);
  const me = stands(rows, last.me) ?? (stands(rows, last.put) === "long" ? "long" : null) ?? (agent === "codex" && pinned(rows, last.me) ? "short" : null);
  if (said && (me || stands(rows, last.older) === "long")) return me ? "both" : "said";
  return me === "long" ? "me" : said === "long" || (said && seen && !there.whole) ? "said" : null;
}

// Whether the screen shows a session that nothing was asked in yet: its own head, and no words of a conversation.
export function none(agent, screen) {
  const { rows, whole, under } = above(agent, screen) ?? {};
  if (!rows) return false;
  if (agent === "codex") return whole && !rows.some((r) => /^[›•■▸] /.test(r));
  if (agent === "agy") return whole && under.some((r) => RULE.test(r.trimEnd())) && !rows.some((r) => /^>|^[●○▸] /.test(r));
  // Nothing marks a message of Pi's, so what stands there has to be its own: a list for each "[Extensions]", and the few lines
  // above the first. Once it answered, its last row counts what it cost.
  const foot = screen.rows.findLast((r) => r.trim()) ?? "", list = rows.findIndex((r) => /^\[\w+\]$/.test(r.trimEnd()));
  return /\d%\/\d/.test(foot) && !/↑\d/.test(foot) && whole && rows.every((r, i) => !r.trim() || (list >= 0 && (i <= list || /^ {2,}\S|^\[\w+\]$/.test(r.trimEnd()))));
}

// Whether Claude is on its way into another conversation: somebody sent /clear or /resume, and nothing but its turning sign
// stands below that yet. Its own note names the old conversation until its hooks for that have run (0.35 s were seen), and only then
// the screen is emptied: an empty one says nothing that the note doesn't say already.
const GOES = /^❯[ \u00a0]\/(?:clear|reset|new|resume|continue)(?: \S.*)?$/, TURNS = /^[^\w\s❯⏺⎿] .*…/;
export function leaving({ rows = [] } = {}) {
  const line = rows.findLastIndex((r, i) => i > 0 && r.startsWith("❯") && /^─{4}/.test(rows[i - 1])), over = rows.slice(0, Math.max(0, line - 1));
  const at = over.findLastIndex((r) => GOES.test(r.trimEnd())), next = at < 0 ? null : over.slice(at + 1).find((r) => r.trim() && !/^ {2}[^\s⎿]/.test(r)); // a long name goes on in the next row
  return Boolean(next && TURNS.test(next));
}

// ---- The same over time

// While an agent works its last words scroll away. A new conversation begins only when a turn is over, so whoever was
// witnessed at work holds it until that turn ends; and a file that grows while the only session that holds it works is being
// written by that session.
// now: { agent, screen, last, size, conv, front, turn, works, alone, at }: last and size as chatend.js gives them, front and
// turn the engine's of that terminal, works: its agent is at work, alone: no other session holds conv, at: ms.
// Gives { ok, … }, ok: witnessed. It's handed in as `was` the next time, also when it isn't ok.
export function witness({ agent, screen, last, size, conv, front, turn, works, alone, at = Date.now() }, was = null) {
  const had = was?.conv === conv && was.front === front ? was : null;
  // The engine counts a turn when it ends. So the same number, at work both times, is one turn without an end in between.
  const same = Boolean(had && works && had.works && had.turn === turn), seen = had?.seen != null && turn - had.seen <= 1;
  const from = same ? had.from : at, settled = same && at - from >= SETTLED;
  const base = settled ? had.base ?? size : null;
  const ok = holds(agent, screen, last, { seen }) !== null || (same && had.ok) || (settled && alone && base !== null && size > base);
  return { ok, conv, front, turn, works: Boolean(works), from, base, seen: ok ? turn : had?.seen ?? null };
}

// ---- Claude's plan

// The plan that a dialog of Claude's names (chattall.js, `file`), read anew each time, as chatask.js takes it: [{ from: "file",
// tool, name, text }], or [] when it isn't exactly one. The name on the screen may have its start or its middle left out; its end is there.
export async function planFile(home, file) {
  const at = await planAt(home, file);
  if (!at) return [];
  let f;
  try {
    f = await fs.promises.open(at, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const s = await f.stat();
    if (!s.isFile() || s.size > PLAN) return [];
    return [{ from: "file", tool: "ExitPlanMode", name: at, text: await f.readFile("utf8") }];
  } catch { return []; } finally { await f?.close(); }
}
// As that file is now, one word for it: another one when somebody writes into it while its question stands.
export async function planStamp(home, file) {
  const at = await planAt(home, file), s = at && await fs.promises.lstat(at).catch(() => null);
  return s ? `${at} ${s.ino} ${s.size} ${s.mtimeMs}` : "";
}
async function planAt(home, file) {
  const dir = `${home}/.claude/plans`, name = path.basename(String(file ?? "")), cut = name.lastIndexOf("…");
  const names = await fs.promises.readdir(dir).catch(() => []);
  const tail = name.slice(cut + 1);
  const all = names.filter((n) => n.endsWith(".md") && (cut < 0 ? n === name : tail.length >= 12 && n.endsWith(tail)));
  return all.length === 1 ? `${dir}/${all[0]}` : null;
}
