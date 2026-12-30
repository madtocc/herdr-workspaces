// What an alert says, and the seal around it, so that nobody on its way to the phone can read it: neither its words nor
// what kind of thing waits, in which workspace, or how much of it. It never says "ring" or "take that away": it says all
// that stands now, and the phone compares. No file, no clock, no line: only what it's given.
//
//   an entry  { k, v, kind, what, is, place, name, since, ring, to, count?, ask?, title? }; with `bare` only { k, v, kind, ring, since, to }
//   title: what an always-on agent found, or a task's: apart from name and place, which are all that a locked phone shows
//   its words { q, s, kind, title, text, masked, cut, answers: [{ n, label }], open }

import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { lockedIn } from "./chatask.js";
import { isSecretName, maskShort } from "./secret.js";
import { parts, seams } from "./seams.js";

const PLAIN = 2800, MOST = PLAIN - 2;   // every plain text is this long, two bytes of it say how much is the body
const FEW = 3;                          // as many answers have room in an alert
const DOTS = "•••";                     // for each key, however long it was

export const newKey = () => randomBytes(32).toString("base64url");
export const short = (text, n) => createHash("sha256").update(text).digest("base64url").slice(0, n);

// One body, sealed for one phone. testNonce is for a test that makes a known message again, and for nothing else: two
// messages under one key and one nonce open each other.
export function seal(body, key, phone, { testNonce = null } = {}) {
  const text = Buffer.from(JSON.stringify(body));
  if (text.length > MOST) throw new Error(`an alert of ${text.length} bytes, ${MOST} fit`);
  const plain = Buffer.alloc(PLAIN), nonce = testNonce ?? randomBytes(12);
  plain.writeUInt16BE(text.length, 0); text.copy(plain, 2);
  const c = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), nonce);
  c.setAAD(Buffer.from(`herdr-alert 1 ${phone}`));
  return Buffer.concat([Buffer.from([1]), nonce, c.update(plain), c.final(), c.getAuthTag()]).toString("base64url");
}

// --- the body ---

// Letters are counted as people count them, so a sign that takes two places is never cut in half.
const cutTo = (text, n) => { const all = [...text]; return all.length > n ? `${all.slice(0, n - 1).join("").trimEnd()}…` : text; };
// A name on one line, without what would turn its direction around. An agent's title may hold a key, and may be cut in one.
const nameOf = (text, n) => { const { text: out, lost } = covered(String(text ?? "").replace(/\s+/g, " ").replace(/[\p{Cc}\p{Bidi_Control}]/gu, "").trim()); return lost ? DOTS : cutTo(out, n); };

function entry(x, bare) {
  const { k, v, kind, since, to } = x, ring = x.ring === true;
  if (bare) return { k, v, kind, ring, since, to };
  const words = x.what === "agent" && x.is === "asks" && x.ask;
  return { k, v, ring, since, kind, what: x.what, is: x.is, place: nameOf(x.place, 40), name: nameOf(x.name, 60), ...(x.is === "questions" && { count: x.count }), to, ...(words && { ask: x.ask }), ...(x.kind === "agents" && { title: nameOf(x.title, 120) }) };
}

const size = (x) => Buffer.byteLength(JSON.stringify(x));

// list: all that stands. What's in neither `list` nor `also` is gone for the phone, so to fit, words go first, then
// entries, which leave their key in `also`, each time the last one. The first one, which rings, keeps its words for as long as
// anything else can go: with a dozen things waiting no question would ever have any. Keys go only when even they alone are too many
// (about 190), and then log hears how many. also: keys of what stands though nobody can say more of it now. n: how many stand in all, said also of those.
export function body({ c, at, list, also = [], n = list.length, many = false, bare = false, log = () => {} }) {
  const entries = [...list].sort((a, b) => (b.ring === true) - (a.ring === true) || b.since - a.since).map((x) => entry(x, bare));
  const made = { v: 1, c, at, n, many, bare, list: [], also: [] };
  const sizes = entries.map(size), names = [...entries.map((x) => x.k), ...also], keys = names.map(size), sum = (all) => all.reduce((s, x) => s + x + 1, 0);
  // A comma for each is one too many where there's any at all.
  const fits = () => size(made) + sum(sizes) - (sizes.length > 0) + sum(keys.slice(sizes.length)) - (keys.length > sizes.length) <= MOST;
  const wordless = (i) => { if (entries[i]?.ask || entries[i]?.title) { delete entries[i].ask; delete entries[i].title; sizes[i] = size(entries[i]); } };
  for (let i = entries.length - 1; i > 0 && !fits(); i--) wordless(i);
  while (sizes.length > 1 && !fits()) sizes.pop();
  if (!fits()) wordless(0);
  if (!fits()) sizes.pop();
  while (keys.length && !fits()) keys.pop();
  if (keys.length < names.length) log(`${names.length - keys.length} of ${names.length} things that wait don't fit into an alert`);
  return { ...made, list: entries.slice(0, sizes.length), also: names.slice(sizes.length, keys.length) };
}
export const testBody = (c, at) => ({ v: 1, c, at, test: true });

// --- the words of a question ---

// How wide the screen is isn't known here: about as wide as the longest row.
const widest = (text) => String(text ?? "").split("\n").reduce((n, r) => Math.max(n, r.length), 0);
// Dots for whatever looks like a key. lost: one is broken, or its beginning is missing, in a way that dots can't be trusted to
// hold all of it. short: the program says that words are missing.
function covered(text, short = false) {
  const found = keysIn(text), { more, lost } = seams(text, found);
  let out = "", at = 0;
  for (const [from, length] of joined([...found, ...more])) { out += text.slice(at, from) + DOTS; at = from + length; }
  out += text.slice(at);
  return { text: out, lost: lost || parts(out, short) };
}
// A command stands as its rows on the screen, and a key may go over the edge into the next one: a row about as long as the
// longest counts as full, and it's looked through in one piece, too.
function keysIn(text) {
  const found = maskShort(text), rows = text.split("\n");
  if (rows.length > 1) {
    const full = Math.max(24, widest(text) - 12), at = [];
    let one = "", from = 0;
    rows.forEach((row, i) => {
      const joined = i > 0 && rows[i - 1].length >= full, lead = joined ? row.length - row.trimStart().length : 0;
      if (i > 0 && !joined) { at.push(from - 1); one += "\n"; }
      for (let j = lead; j < row.length; j++) at.push(from + j);
      one += row.slice(lead); from += row.length + 1;
    });
    for (const [a, length] of maskShort(one)) found.push([at[a], at[a + length - 1] + 1 - at[a]]);
  }
  return joined(found);
}
function joined(found) {
  const out = [];
  for (const [a, length] of found.sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[0] + last[1]) last[1] = Math.max(last[1], a + length - last[0]); else out.push([a, length]);
  }
  return out;
}

// Titles that are the program's own words. Another one may hold a part of what's asked (an extension's holds what it likes).
const SAYS = /^(?:Bash command|Edit file|Create file|Command|Would you like to (?:run the following command|make the following edits)\?|⚠\ufe0f? Dangerous command:)$/u;

// Of an agent that asks whether to trust its folder. Nobody answers that from an alert, so nothing is read on its screen.
export const trustWords = (s) => ({ q: "trust", s, kind: "trust", title: "", text: "Do you trust this folder?", masked: false, cut: false, answers: [], open: true });

// q: what asks.js read. s: which asking it is (asking.js). Keys are covered in the whole of each text before it's cut: half a key isn't found any more. The
// answers are those that don't last and aren't one's own words, and none with more than three of them. None at all where something is covered, missing or to be
// ticked: nobody says yes to what they can't read. A step that names a file with secrets, which the app keeps behind Show,
// brings no text at all, and neither does a key that's broken over rows or whose other part isn't on the screen: a piece of it
// could be left.
export function wordsOf(q, s) {
  if (!q || q.kind === "unknown") return null;
  const shut = () => ({ q: q.id, s, kind: q.kind, title: SAYS.test(q.title) ? q.title : "", text: "", masked: true, cut: q.cut === true, answers: [], open: true });
  // The question itself comes last and may be a longer line than the screen has.
  const rows = String(q.text ?? ""), body = rows.slice(0, rows.lastIndexOf("\n\n") + 1 || rows.length);
  if ([rows, body].some((t) => lockedIn(q, isSecretName, { cols: widest(t) }).length)) return shut();
  let masked = false, lost = false, cut = q.cut === true;
  const cover = (text, short) => { const t = String(text ?? ""), is = covered(t, short); if (is.text !== t) masked = true; lost ||= is.lost; return is.text; };
  const fit = (text, n) => { const out = cutTo(text, n); if (out !== text) cut = true; return out; };
  const title = fit(cover(q.title), 120), text = fit(cover(q.text, cut), 900);
  const options = q.options.map((o) => { cover(o.about); return { ...o, label: cover(o.label) }; });
  // One that begins in a label goes on in what stands under it.
  for (const [a, b] of [[q.title, q.text], ...q.options.map((o) => [o.label, o.about])]) if (a && b && !lost) lost = covered(`${a}\n${b}`).text !== `${covered(String(a)).text}\n${covered(String(b)).text}`;
  if (lost) return shut();
  let answers = options.filter((o) => !o.lasting && !o.own).map((o) => ({ n: o.n, label: fit(o.label, 60) }));
  if (answers.length > FEW || masked || cut || q.held || q.submit || options.some((o) => o.ticked !== null)) answers = [];
  // A question without any option takes words of one's own.
  return { q: q.id, s, kind: q.kind, title, text, masked, cut, answers, open: answers.length === 0 || answers.length < options.length };
}
