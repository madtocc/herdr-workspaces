// What a phone signs when it answers a spec or a decision, byte by byte, and how a signature is checked. The phone makes
// the same bytes from the text it shows, so what was shown and what was signed are one thing.
//
//   herdr-phone answer 1          what it's for, and the version
//   do accept                     accept, decline, changes, answers (the last one only for a spec)
//   of spec                       spec, decision
//   ws acme                       the workspace
//   item acme/invite-links        the spec or decision
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            new for each press, and used once
//   text <64 hex>                 SHA-256 of the whole file as it was shown (not for answers)
//   said <base64>                 only for changes: the sentence
//   q 3 <64 hex> A <base64>       only for answers, one a question by rising number: its number, the sum of the question as
//                                 it was shown, the letter picked or -, the words written or -
//
// UTF-8, each line ended by one LF, in this order and nothing else. Whatever isn't written exactly so isn't a message.

import crypto from "node:crypto";
import { p256 } from "./phone/code.js";

export const LONGEST = 16384;      // bytes of one message
export const SAID_LONGEST = 4000;  // of a sentence, as a string counts them (UTF-16 units)
export const NUMBER = /^[0-9a-f]{16}$/;
const FIRST = "herdr-phone answer 1";
const SUM = /^[0-9a-f]{64}$/;
const DOES = { spec: ["accept", "decline", "changes", "answers"], decision: ["accept", "decline", "changes"] };
const FIELDS = ["do", "of", "ws", "item", "mac", "phone", "at", "n"];

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };
const encode = (s) => Buffer.from(s, "utf8").toString("base64");

// Base64 as it's written here, or null: another way of writing the same bytes isn't taken.
export function unbase64(s) {
  if (typeof s !== "string" || !s) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

// The sum of a whole file, from its bytes.
export const textSum = (bytes) => sha(bytes);
// The sum of one question, from what a phone gets of it: { text, why, recommended (a letter), options: [{ letter, text }] }.
// Each part is its length in bytes, a colon, the bytes and an LF. Only the question, so that its agent may go on writing
// elsewhere in the spec.
export function questionSum(q) {
  const parts = [q?.text, q?.why, q?.recommended, ...(q?.options ?? []).flatMap((o) => [o?.letter, o?.text])];
  return sha(Buffer.concat(parts.flatMap((p) => { const b = Buffer.from(String(p ?? ""), "utf8"); return [Buffer.from(`${b.length}:`), b, Buffer.from("\n")]; })));
}

const line = (v, most) => typeof v === "string" && v.length > 0 && v.length <= most && !/\p{Cc}/u.test(v);
// Whether a sentence is one that may be asked with.
const sentence = (s) => typeof s === "string" && s.length > 0 && s.length <= SAID_LONGEST && s === s.trim() && !/(?!\n)\p{Cc}/u.test(s);
const whole = (n) => Number.isSafeInteger(n) && n > 0;

// The bytes of a message: parts { do, of, ws, item, mac, phone, at, n } and text (a sum), said, or answers:
// [{ n, sum, letter, note }]. Null when they don't make one.
export function messageOf(parts) {
  const p = parts ?? {};
  if (!DOES[p.of]?.includes(p.do) || !line(p.ws, 200) || !line(p.item, 400) || unbase64(p.mac) === null || p.mac.length > 400) return null;
  if (!/^p[0-9a-f]{10}$/.test(p.phone) || !whole(p.at) || !NUMBER.test(p.n)) return null;
  const out = [FIRST, ...FIELDS.map((k) => `${k} ${p[k]}`)];
  if (p.do === "answers") {
    if (!Array.isArray(p.answers) || !p.answers.length) return null;
    let last = 0;
    for (const a of p.answers) {
      if (!whole(a?.n) || a.n <= last || !SUM.test(a.sum)) return null;
      const letter = a.letter ?? null, note = a.note ?? null;
      if ((letter === null && note === null) || (letter !== null && !/^[A-Z]$/.test(letter)) || (note !== null && !line(note, LONGEST))) return null;
      out.push(`q ${a.n} ${a.sum} ${letter ?? "-"} ${note === null ? "-" : encode(note)}`);
      last = a.n;
    }
  } else {
    if (!SUM.test(p.text)) return null;
    out.push(`text ${p.text}`);
    if (p.do === "changes") { if (!sentence(p.said)) return null; out.push(`said ${encode(p.said)}`); }
  }
  const b = Buffer.from(`${out.join("\n")}\n`, "utf8");
  return b.length <= LONGEST ? b : null;
}

// A message's parts, or null: only of bytes that its parts make again, each one.
export function partsOf(bytes) {
  const b = Buffer.from(bytes ?? ""), s = b.length <= LONGEST ? decode(b) : null;
  if (!s?.endsWith("\n")) return null;
  const lines = s.slice(0, -1).split("\n"), p = {};
  if (lines.shift() !== FIRST) return null;
  const take = (k) => { const l = lines.shift(); return l?.startsWith(`${k} `) ? l.slice(k.length + 1) : null; };
  for (const k of FIELDS) p[k] = take(k);
  p.at = Number(p.at);
  if (p.do === "answers") {
    p.answers = lines.splice(0).map((l) => {
      const [q, n, sum, letter, note, more] = l.split(" "), words = note === "-" ? null : decode(unbase64(note) ?? Buffer.from([0xff]));
      return q === "q" && more === undefined ? { n: Number(n), sum, letter: letter === "-" ? null : letter, note: words } : null;
    });
  } else {
    p.text = take("text");
    if (p.do === "changes") p.said = decode(unbase64(take("said")) ?? Buffer.from([0xff]));
  }
  return !lines.length && messageOf(p)?.equals(b) ? p : null;
}
// Whether it's a message of a kind or version this one doesn't know: then one of the two has to be updated.
export function otherVersion(bytes) {
  const first = Buffer.from(bytes ?? "").subarray(0, 80).toString("latin1").split("\n")[0];
  return first !== FIRST && /^herdr-phone [a-z]+ \d+$/.test(first);
}

// Whether these bytes were signed with this phone's key (signKey: "ecdsa-sha2-nistp256 AAAA…", as phones.json has it).
// sig: DER. Of one signature there's always a second one that fits too, so nothing may go by the signature itself: what's
// used once is the number.
export function verified(bytes, sig, signKey) {
  const key = p256(signKey);
  if (!key || !Buffer.isBuffer(sig) || !sig.length || sig.length > 200) return false;
  const b = Buffer.from(key.split(" ")[1], "base64"), x = b.subarray(-64, -32).toString("base64url"), y = b.subarray(-32).toString("base64url");
  try { return crypto.verify("sha256", bytes, crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" }), sig); } catch { return false; }
}
