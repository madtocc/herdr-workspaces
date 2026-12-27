// The end of a conversation, for the worker alone, and which of a phone's messages it has by now. Runs in the process that
// reads conversations (chatread.js); what this gives is open and never leaves the Mac as it is.
//
// tailOf() gives { waits, last, size }:
//   waits  what waits for a yes, as chatask.js takes it: the calls without a result, and a plan nobody has answered yet
//   last   { me, put, said, older }, each { text, whole, start } or null: its end, whether that's all of it, and how it begins.
//          me: the last message. put: one that came since and wasn't typed there. said: the agent's last words, older: those before
//   size   how much of its file was read, through all its files

import { waits } from "./chatask.js";
import { wholeOf } from "./chatopen.js";
import { boxed } from "./chatwords.js";

const BACK = 2 << 20;    // bytes of the file in which what waits is looked for: all of one answer's calls stand together
const WORDS = 4000;      // characters of a text that may be on a screen
const START = 400;       // and of its beginning
const EARLY = 5000;      // ms: clocks, and the order of writes

export async function tailOf(c, agent) {
  const { rows, file } = c, size = file.seen;
  rows.commit();
  const saved = agent === "claude" ? [] : waits(agent, await lines(file));
  // Antigravity's plan is a file that it wrote, and only its reader knows what's in it after a change.
  const plan = agent === "agy" && c.reader.plan?.state === "waits" ? c.reader.plan.text : null;
  if (typeof plan === "string") saved.push({ from: "saved", tool: "plan", name: null, text: plan, old: null, now: null });
  const last = { me: null, put: null, said: null, older: null }, { entries } = rows;
  for (let i = entries.length - 1; i >= 0 && !(last.me && last.older); i--) {
    const x = entries[i], words = x.is === "answer" || x.is === "said" || (agent === "codex" && x.big === "plan");
    const as = x.node.gone !== null ? null : words ? (last.said ? "older" : "said") : x.is === "me" || (x.is === "put" && !last.me) ? x.is : null;
    if (as) last[as] ??= x;
  }
  for (const k of Object.keys(last)) last[k] = await endOf(c, last[k]);
  return { waits: saved, last, size };
}
async function endOf(c, x) {
  const all = x ? await wholeOf(c, x) : null;
  return all?.trim() ? { text: all.slice(-WORDS), whole: all.length <= WORDS, start: all.slice(0, START) } : null;
}
// The whole lines at the end of the last file.
async function lines(file) {
  const p = file.last, end = file.pos;
  if (!p || p.packed) return [];
  const from = Math.max(p.start, end - BACK), b = await file.bytes(from, end - from), out = [];
  for (let at = from > p.start ? b.indexOf(10) + 1 : 0, to; at >= 0 && (to = b.indexOf(10, at)) >= 0; at = to + 1) {
    try { out.push(JSON.parse(b.toString("utf8", at, to))); } catch {}
  }
  return out;
}

// Which row each of these messages became: { n: its id }, or the id in `unread` while it only waits there. went, oldest first:
// [{ n, text, more, parts, pics, at, row }], the text as a row has it. pics: the pictures it brought, whose names are
// nobody else's: the row that has them all is that message's, whatever became of its words.
// parts: of a long one, what partsIn() says of all of it. row: what this said of it before, so that no second message with the
// same words gets that row too. A row can hold several messages, or older words above one that was put behind them: each
// stands on lines of its own. What a reader took apart, or gave to somebody else because nothing in the file says that a
// person typed it (it begins with a tag, quotes another agent, or is the first in a session that an agent opened), is held
// against the message taken apart the same way. Its row is the person's from then on.
export function came(rows, went) {
  rows.commit();
  const out = {}, open = [], taken = new Set();
  for (const w of went) {
    const x = typeof w.row === "string" ? rows.byId.get(w.row) : null;
    if (x) { out[w.n] = x.id; taken.add(x.id); rows.owned(x); } else open.push({ ...w, bare: bare(w.text) });
  }
  if (!open.length) return out;
  const first = Math.min(...open.map((w) => w.at)) - EARLY, late = (at, w) => at == null || at >= w.at - EARLY;
  const take = (w, id) => { out[w.n] = id; open.splice(open.indexOf(w), 1); };
  let from = rows.entries.length;
  while (from > 0 && !(rows.entries[from - 1].at < first)) from--;
  const news = rows.entries.slice(from).filter((x) => !taken.has(x.id) && (x.is === "me" || x.is === "command"));
  for (const w of open.filter((w) => w.pics?.length)) {
    // The same pictures twice are two messages, and two messages with others may have become one row.
    const free = (id) => !went.some((o) => out[o.n] === id && String(o.pics) === String(w.pics));
    const has = (x, id, at) => w.pics.every((p) => x.sent?.includes(p)) && late(at, w) && free(id);
    const x = rows.entries.slice(from).find((x) => (x.is === "me" || x.is === "put") && has(x, x.id, x.at)), q = x ? null : rows.queue.find((q) => !q.came && !q.quiet && has(q, q.row.id, q.row.at));
    if (x) { rows.owned(x); taken.add(x.id); take(w, x.id); } else if (q) take(w, q.row.id);
  }
  // The very words first, over all rows. Only then a row that ends with them.
  const left = news.filter((x) => {
    const text = bare(x.is === "me" ? x.row.text : x.row.line), cut = x.is === "command" && text.endsWith("…");
    const w = open.find((w) => w.bare && (cut ? w.bare.startsWith(text.slice(0, -1)) : w.bare === text && (x.is === "command" || (w.more ?? 0) === x.row.more)) && late(x.at, w));
    if (w) take(w, x.id);
    return !w && x.is === "me" && !x.row.more;
  });
  const lines = new Map();
  if (open.length) for (const x of rows.entries.slice(from)) if ((x.is === "me" || x.is === "put") && !taken.has(x.id) && !Object.values(out).includes(x.id)) { if (!lines.has(x.pos)) lines.set(x.pos, []); lines.get(x.pos).push(x); }
  for (const list of lines.values()) {
    const w = open.find((w) => { const parts = w.parts ?? (w.more ? [] : partsIn(w.text)); return parts.length === list.length && late(list[0].at, w) && parts.every((p, i) => wrote(p, list[i]) && alike(p, list[i].row)); });
    if (!w) continue;
    const x = list.find((x) => x.is === "me") ?? list[0];
    rows.owned(x);
    take(w, x.id);
  }
  for (const x of left) {
    if (Object.values(out).includes(x.id)) continue;
    for (let text = x.row.text.trimEnd(), w; text && (w = open.findLast((w) => !w.more && late(x.at, w) && endsWith(text, w.bare) !== null)); ) {
      text = endsWith(text, w.bare);
      take(w, x.id);
    }
  }
  for (const u of rows.unread) { const w = open.find((w) => w.bare && ((u.by === "me" && w.bare === bare(u.text)) || (!w.more && partsIn(w.text).some((p) => p.by !== "agent" && p.by === u.by && bare(p.text) === bare(u.text)))) && late(u.at, w)); if (w) take(w, u.id); }
  return out;
}
// A message as every reader takes it apart (chatwords.js boxed()): [{ text, more, by, from }], the first letters of each part, how many are left out, and whose
// it is by its box.
const PART = 2000;
export const partsIn = (text) => boxed(text).map((p) => ({ text: p.text.slice(0, PART), more: Math.max(0, p.text.length - PART), by: p.by, from: p.from }));
// Whether whoever wrote this row can have written this part. Another agent's message has its address (`from`), and stays that agent's whatever it says: only one
// that the phone quoted is held against it. Words without a box may stand as those of whoever opened the session, but never as a program's.
const wrote = (p, x) => (p.by === "agent" ? x.row.by === "agent" && x.from === p.from : x.is === "me" || (!x.from && x.row.by !== "program"));
function alike(a, b) {
  if (!a.more && !b.more) return bare(a.text) === bare(b.text);
  const n = Math.min(a.text.length, b.text.length) - 1; // a cut never goes through a letter of two
  return a.text.length + a.more === b.text.length + b.more && a.text.slice(0, n) === b.text.slice(0, n);
}
const bare = (s) => String(s ?? "").replace(/\s+/g, "");
// What stands above these words when a text ends with them, on lines of their own. null: it doesn't.
function endsWith(text, words) {
  if (!words) return null;
  let i = text.length, k = words.length;
  while (k > 0 && i > 0) { const c = text[--i]; if (/\s/.test(c)) continue; if (c !== words[--k]) return null; }
  if (k) return null;
  const above = text.slice(0, i), gap = /\s*$/.exec(above)[0];
  return i === 0 || gap.includes("\n") ? above.trimEnd() : null;
}
