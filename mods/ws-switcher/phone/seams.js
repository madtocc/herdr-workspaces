// Keys that a screen broke. A terminal wraps where its edge is, some programs also behind a "-" or a "/", and whoever read the
// screen may have put a blank where a row ended. So a key can stand in a text in pieces, and mask() in secret.js, which looks
// for whole ones, passes some of them by. Here neighbours are looked at as one, without the white space between them.
//
// Any two words of an ordinary text become one like that, too. What tells them apart: a piece between two breaks fills a row,
// so it's no word, and a key's last piece is one only when it's short. No file, no clock: a text in, places out.
import { mask, maskShort, plain } from "./secret.js";

const MOST = 600;    // signs looked at as one: every form of a key is known long before
const NAMES = 4;     // so many pieces may make up what stands before a key ("Bearer", "sk-ant-"), words or not
const LONG = 8;      // a word of so many small letters is no end of a key

// Whether anything that mask() knows could begin here. It only saves time.
const MAY = /sk-|gh[pousr]_|github_|glpat|npm_|A[KS]IA|AIza|_live|whsec|xox|xapp|slack|:\/\/|bearer|key|token|secret|password|eyJ|-----BEGIN/i;
// A beginning that no word has.
const OWN = /^(?:sk-(?:ant|proj|svcacct|admin|or-v1)-|gh[pousr]_|github_pat_|glpat-|npm_|A[KS]IA|AIza|[sr]k_live_|whsec_|xox[a-z]-|xapp-|eyJ|-----BEGIN)/;

const UNIT = /^(?:[A-Z]?[a-z]+(?:[A-Z][a-z]+)*\d{0,3}|[A-Z]+\d{0,3}|\d{1,4}|--?[A-Za-z][A-Za-z-]*(?:=.*)?|[A-Za-z_]\w*=[^=].*)$/;
const bare = (t) => t.replace(/^[^\p{L}\p{N}$/~.-]+|[^\p{L}\p{N}/=+_-]+$/gu, "");
// An ordinary word, name, path, number, option or assignment. Keys have no letters but the plain ones.
export function ordinary(piece) {
  const t = bare(piece).replace(/(?<=\p{L})['’](?=\p{L})/gu, "");
  return !/[\p{L}\p{N}]/u.test(t) || /[^\x00-\x7f]/.test(t) || UNIT.test(t) || plain(t) || /^https?:\/\//.test(t);
}

// The words of a text: { from, to, text, sign, para }. sign: a row of a change may begin with one of its own. para: an empty
// row stands before it, and no edge makes one.
function wordsIn(text) {
  const all = [];
  let end = 0;
  for (const m of text.matchAll(/\S+/g)) {
    const gap = text.slice(end, m.index), row = gap.includes("\n");
    if (row && /^[│┃|]$/.test(m[0])) continue; // a frame's edge
    all.push({ from: m.index, to: m.index + m[0].length, text: m[0], sign: row && /^[+-]/.test(m[0]) ? 1 : 0, para: /\n[^\S\n]*\n/.test(gap) });
    end = m.index + m[0].length;
  }
  return all;
}

// The pieces of `words` that a match [a, b) of their one text lies in.
function piecesOf(words, skip, a, b) {
  const out = [];
  let at = 0;
  for (const w of words) {
    const lead = skip ? w.sign : 0, n = w.text.length - lead, from = Math.max(a, at), to = Math.min(b, at + n);
    if (from < to) out.push({ text: w.text.slice(lead + from - at, lead + to - at), from: w.from + lead + from - at, to: w.from + lead + to - at });
    at += n;
  }
  return out;
}

// Whether these pieces, one behind the other, are a key and not words that only look like one without their blanks.
function isKey(pieces, before) {
  const last = pieces.at(-1).text, first = pieces[0].text;
  if (pieces.slice(1, -1).some((p) => ordinary(p.text) && !/[-/+._=]$/.test(p.text))) return false;
  if (ordinary(last) && /[a-z]{8}/.test(last) && last.length >= LONG) return false;
  const login = /:\/\/([^/:@]*):$/.exec(before);
  if (login) return !/^\d{1,5}$/.test(first) || pieces.slice(1).some((p) => !ordinary(p.text)); // that's a port, and an address behind it
  return (OWN.test(first) && pieces.length === 2) || pieces.some((p) => !ordinary(p.text.replace(/[-/+._=]+$/, "")));
}

// { more, lost }. plain: what's found and covered already, [[from, length], …]. more: single words behind a key that may be its
// end, to be covered too. lost: a key is broken here in a way that its pieces can't be told for sure, so nothing of this text
// may be shown.
export function seams(text, covered) {
  const words = wordsIn(text), more = [];
  const isCovered = (p) => covered.some(([from, n]) => p.from >= from && p.to <= from + n);
  for (let i = 0; i < words.length; i++) {
    let near = "";
    for (let j = i; j < words.length && j < i + NAMES && !(j > i && words[j].para); j++) near += words[j].text;
    if (!MAY.test(near)) continue;
    for (let j = i, long = 0; j < words.length && !(j > i && words[j].para); j++) {
      // Behind the first few, only what no word is can stand between two pieces.
      if (j > i + NAMES && ordinary(words[j - 1].text) && !/[-/+._=]$/.test(words[j - 1].text)) break;
      if ((long += words[j].text.length) > MOST && j > i + 1) break;
      const some = words.slice(i, j + 1);
      for (const skip of some.some((w, k) => k && w.sign) ? [false, true] : [false]) {
        const one = some.map((w) => w.text.slice(skip ? w.sign : 0)).join("");
        for (const [a, n] of mask(one, true)) {
          const pieces = piecesOf(some, skip, a, a + n);
          // A name broken in two before a whole key counts as well: then the key alone isn't known for one.
          if (pieces.every(isCovered) || (pieces.length === 1 ? pieces[0].to < words[j].from && !(one[a + n] === "@" && words[j].text[0] === "@") : !isKey(pieces, one.slice(0, a)))) continue;
          if (pieces.length === 1 && ordinary(pieces[0].text)) continue;
          const open = pieces.filter((p) => !isCovered(p));
          if (pieces.length > 1 && open.length === 1 && open[0] === pieces.at(-1) && ordinary(open[0].text)) more.push([open[0].from, open[0].to - open[0].from]);
          else return { more, lost: true };
        }
      }
    }
  }
  return { more, lost: false };
}

// --- a part of a key, where words are missing ---

const COUNTS = /^[^\S\n]*(?:[⋯…↑↓]|\.\.\.|\[…)? ?\(?\+?\d+ (?:more )?(?:lines?|rows?)\b.*$/gm;
const HEX = /^[0-9a-f]{7,40}$|^[0-9a-f]{64}$|^[0-9a-f]{96}$|^[0-9a-f]{128}$/i;
const PIECE = /^[A-Za-z0-9_+/=.~-]+/;
// What every key of a kind begins with says nothing yet.
const KIND = /^(?:sk-(?:ant-(?:api\d*-?)?|proj-|svcacct-|admin-|or-v1-)?|gh[pousr]_|github_pat_|glpat-|npm_|xox[a-z]-|xapp-|[sr]k_live_|whsec_|A[KS]IA|AIza)?/;

// Whether a run of letters and digits is one that nobody would make up as a name.
function random(run) {
  if (/^[0-9a-f]+$/i.test(run)) return run.length > 40 && !HEX.test(run) && /\d/.test(run) && /[a-f]/i.test(run);
  return run.length >= 20 && /[a-z]/.test(run) && /[A-Z]/.test(run) && (run.match(/\d+/g) ?? []).length >= 3;
}

// Whether a part of a key stands in this text without its beginning or its end. short: words are missing at the text's own
// start, or at the end of its last paragraph but one.
export function parts(text, short = false) {
  if (/-----END [A-Z0-9 ]{0,40}PRIVATE KEY/.test(text) && !/-----BEGIN/.test(text)) return true;
  for (const m of text.matchAll(/\S+/g)) {
    if (/:\/\/|^\W*sha\d+-/.test(m[0])) continue;
    for (const run of m[0].matchAll(/[A-Za-z0-9]+/g)) {
      if (!random(run[0])) continue;
      // A checksum may be broken, too: with what's before or behind it, it has the length of one.
      const at = m.index + run.index, a = /[0-9a-f]*$/i.exec(text.slice(Math.max(0, at - 200), at).trimEnd())[0], b = /^\s*([0-9a-f]*)/i.exec(text.slice(at + run[0].length, at + run[0].length + 200))[1];
      if (![a + run[0], run[0] + b, a + run[0] + b].some((x) => HEX.test(x))) return true;
    }
  }
  const spots = [];  // [where what's before ends, where what's behind begins, how short that may be]
  for (const m of text.matchAll(COUNTS)) spots.push([m.index, m.index + m[0].length, 1]);
  for (const m of text.matchAll(/…|(?<!\.)\.{3}(?!\.)/g)) spots.push([m.index, m.index + m[0].length, 5]);
  if (short) { const end = text.lastIndexOf("\n\n"); spots.push([0, 0, 1], [text.length, text.length, 1]); if (end > 0) spots.push([end, end, 1]); }
  return spots.some(([to, from, least]) => {
    const near = text.slice(from), behind = PIECE.exec(least === 1 ? near.trimStart() : near)?.[0] ?? "";
    const left = text.slice(Math.max(0, to - 2 * MOST), to), before = wordsIn(left).slice(-NAMES).map((w) => w.text);
    const other = /[0-9a-f]+$/i.exec(left)?.[0] ?? "";
    if (behind.length >= least && (!ordinary(behind) || (least === 1 && /[a-z][A-Z]/.test(behind))) && !(HEX.test(behind) && HEX.test(other))) return true;
    for (let i = 0; i < before.length; i++) {
      for (const between of ["", " "]) {
        const one = before.slice(i).join(between), last = maskShort(`${one}…`).at(-1);
        if (!last || last[0] + last[1] < one.length) continue;
        const found = one.slice(last[0]), rest = found.replace(KIND, "");
        if (rest && (rest.length < found.length ? !/^[a-z]+(?:-[a-z]+)*$/.test(rest) : !/^(?:[A-Z]?[a-z]+|[A-Z]+)(?:[-_/.]+[A-Za-z]?[a-z]+)*$/.test(rest) && !plain(rest))) return true;
      }
    }
    return false;
  });
}
