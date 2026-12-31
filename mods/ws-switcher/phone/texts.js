// A text of a workspace (its instructions, its brief, its PR rules) as a phone shows and edits it, and back into the
// file's own bytes. A phone never sees a byte order mark at the start or a CRLF: it gets LF, and only the lines that were
// typed change in the file. Bytes and text in, bytes and text out; no file is touched here.

import crypto from "node:crypto";
import { hasRuleText } from "../prdrafter.js";

export const EDIT_MOST = 60 * 1024; // bytes of the text that can still be edited on a phone
export const WHOLE_MOST = 1 << 20;  // bytes of a file that's still summed up, and still takes a rule
const MARK = Buffer.from("\uFEFF");

export const sumOf = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

// bytes: the whole file, or null when there's none.
// state: none, empty (nothing in it but comments), some, unreadable (not UTF-8, or with a NUL in it).
// text: without one mark at its start, LF for each CRLF; a lone CR stays. sum: SHA-256 of exactly this text, null over
// 1 MB. bytes: the file's size. edit: true, "long" or "not_text".
export function opened(bytes) {
  if (bytes === null) return { state: "none", text: null, sum: null, bytes: 0, edit: true };
  let text = null;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replaceAll("\r\n", "\n"); } catch {} // it takes one mark off
  if (text === null || text.includes("\0")) return { state: "unreadable", text: null, sum: null, bytes: bytes.length, edit: "not_text" };
  const huge = bytes.length > WHOLE_MOST;
  return {
    state: hasRuleText(text) ? "some" : "empty", text, sum: huge ? null : sumOf(text), bytes: bytes.length,
    edit: huge || Buffer.byteLength(text) > EDIT_MOST ? "long" : true,
  };
}

// The start of a text in at most `most` bytes of UTF-8, no character cut in half.
export function part(text, most) {
  const b = Buffer.from(text.slice(0, most)); // a UTF-16 unit is never less than a byte
  if (text.length <= most && b.length <= most) return text;
  let i = Math.min(most, b.length);
  while (i > 0 && (b[i] & 0xc0) === 0x80) i--;
  return b.toString("utf8", 0, i);
}

// The bytes to write so that the file says `text`: its mark stays, and each line that was there keeps its own line end. A
// new line takes that of the line before it, else the file's first one, else LF. Whether the last line has an end is what
// was typed. old: the file's bytes as they are, null for none. null: it can't be written so that a phone would read the
// same text again, or the old one is no text a phone has whole (its rest would be lost).
export function dress(old, text) {
  const was = opened(old);
  if (was.edit !== true) return null;
  if (text === was.text) return Buffer.from(old);
  // A mark or a CRLF that was typed. In a file that has them itself they'd read back the same, so they're looked for here.
  if ([/^\uFEFF/, /\r\n/].some((odd) => odd.test(text) && !odd.test(was.text ?? ""))) return null;
  const marked = old !== null && MARK.equals(old.subarray(0, 3));
  const raw = old === null ? "" : Buffer.from(old).toString("utf8", marked ? 3 : 0);
  const ends = raw.match(/\r?\n/g) ?? [], kinds = new Set(ends);
  const body = kinds.size < 2 ? text.replaceAll("\n", ends[0] ?? "\n") : mixed(was.text, ends, text);
  const out = Buffer.from(marked ? `\uFEFF${body}` : body);
  return opened(out).text === text ? out : null;
}

// A text's lines, each with its LF; the last one may have none.
export const linesOf = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

function mixed(was, ends, text) {
  const a = linesOf(was), b = linesOf(text), from = sameLines(a, b);
  // A line that was changed is there still: between two lines that stayed, as many new ones as old ones are the same lines
  // with other words. With more or fewer of them only the last one is.
  for (let j = 0, i = 0; j < b.length; ) {
    if (from[j] >= 0) { i = from[j++] + 1; continue; }
    let to = j;
    while (to < b.length && from[to] < 0) to++;
    const news = to - j, olds = (to < b.length ? from[to] : a.length) - i;
    if (news === olds) for (let k = 0; k < news; k++) from[j + k] = i + k;
    else if (olds) from[to - 1] = i + olds - 1;
    j = to;
  }
  let end = ends[0];
  return b.map((l, j) => {
    if (!l.endsWith("\n")) return l;
    end = ends[from[j]] ?? end; // the old last line may have had none
    return l.slice(0, -1) + end;
  }).join("");
}

// --- Which lines are the same ones ---

const EXACT = 400;     // that many lines added and removed are compared exactly
const STEP = 100;      // beyond that so many at a time
const WORK = 2e6;      // and never more comparisons than this at once: thousands of blank lines are all alike

// For each line of b the line of a that it is, or -1. Rising. First what's the same at the start and at the end; then what
// is left is compared as a diff does it. When that takes too long, lines that are there only once on both sides hold the
// rest together, and what's between them is compared in steps.
export function sameLines(a, b) {
  const ids = new Map(), num = (l) => ids.get(l) ?? (ids.set(l, ids.size), ids.size - 1);
  const A = Int32Array.from(a, num), B = Int32Array.from(b, num), from = new Int32Array(b.length).fill(-1);
  const trim = (r) => {
    while (r.a < r.aTo && r.b < r.bTo && A[r.a] === B[r.b]) from[r.b++] = r.a++;
    while (r.a < r.aTo && r.b < r.bTo && A[r.aTo - 1] === B[r.bTo - 1]) from[--r.bTo] = --r.aTo;
    return r;
  };
  const all = trim({ a: 0, aTo: A.length, b: 0, bTo: B.length });
  if (walk(A, B, all, EXACT, from, true)) return from;
  let at = all.a, bt = all.b;
  for (const [i, j] of [...onlyOnce(A, B, all, ids.size), [all.aTo, all.bTo]]) {
    const r = trim({ a: at, aTo: i, b: bt, bTo: j });
    while (r.a < r.aTo && r.b < r.bTo) walk(A, B, r, STEP, from, false);
    if (j < all.bTo) from[j] = i;
    at = i + 1; bt = j + 1;
  }
  return from;
}

// Myers' comparison from the start of r, up to `most` lines added and removed. It notes the pairs in `from` and says true
// when it came to the end. When it didn't: with `whole` it notes nothing, else the way that came furthest, and r starts
// behind it.
function walk(A, B, r, most, from, whole) {
  const n = r.aTo - r.a, m = r.bTo - r.b;
  if (!n || !m) return true;
  const mid = most + 1, v = new Int32Array(2 * most + 3).fill(-1), ways = []; // -1: no way leads there
  v[mid + 1] = 0;
  let work = 0, d = 0, k = 0, done = false;
  for (; d <= most && !done; d++) {
    if (work > WORK) break;
    ways.push(v.slice(mid - d - 1, mid + d + 2));
    for (k = -d; k <= d; k += 2) {
      if (k > n || k < -m) continue; // beside the two texts
      let x = k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? v[mid + k + 1] : v[mid + k - 1] + 1;
      const x0 = x;
      while (x < n && x - k < m && A[r.a + x] === B[r.b + x - k]) x++;
      work += x - x0 + 1;
      v[mid + k] = x;
      if (k === n - m && x >= n) { done = true; break; }
    }
  }
  d--;
  if (!done && whole) return false;
  if (!done) {
    let best = -1;
    for (let q = -d; q <= d; q += 2) {
      const x = v[mid + q];
      if (q <= n && q >= -m && x <= n && x - q <= m && 2 * x - q > best) { best = 2 * x - q; k = q; }
    }
  }
  let x = v[mid + k], y = x - k;
  const next = { a: r.a + x, b: r.b + y };
  for (; d >= 0; d--) {
    const w = ways[d], at = (q) => w[q + d + 1];
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1)), px = d ? (down ? at(k + 1) : at(k - 1)) : 0, begin = d ? (down ? px : px + 1) : 0;
    while (x > begin) { x--; y--; from[r.b + y] = r.a + x; }
    k += down ? 1 : -1; x = px; y = x - k;
  }
  Object.assign(r, next);
  return done;
}

// The lines that are there exactly once on both sides, as pairs, and of those the most that stand in the same order.
function onlyOnce(A, B, r, count) {
  const inA = new Int32Array(count).fill(-1), inB = new Int32Array(count).fill(-1); // -1: none, -2: more than one
  for (let i = r.a; i < r.aTo; i++) inA[A[i]] = inA[A[i]] === -1 ? i : -2;
  for (let j = r.b; j < r.bTo; j++) inB[B[j]] = inB[B[j]] === -1 ? j : -2;
  const heads = [];
  for (let j = r.b; j < r.bTo; j++) {
    if (inB[B[j]] !== j || inA[B[j]] < 0) continue;
    const i = inA[B[j]];
    let lo = 0, hi = heads.length;
    while (lo < hi) { const h = (lo + hi) >> 1; if (heads[h].i < i) lo = h + 1; else hi = h; }
    heads[lo] = { i, j, before: heads[lo - 1] };
  }
  const out = [];
  for (let p = heads.at(-1); p; p = p.before) out.push([p.i, p.j]);
  return out.reverse();
}
