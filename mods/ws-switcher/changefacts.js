// What a phone signs when it changes a setting, byte by byte. signfacts.js has the form of an answer to a spec or a
// decision; this is the only place that knows the form of a change. The phone makes the same bytes from what it shows, so
// what was shown and what was signed are one thing.
//
//   herdr-phone change 1          what it's for, and the version
//   do rule                       what's changed, see below
//   for ws                        ws: this workspace, all: every one
//   ws acme                       the workspace whose page it was changed on, also with "for all"
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            new for each press, and used once
//   was <what stood there>        as the phone had it, so that nothing newer is written over
//   to <what comes instead>
//
//   do                            for       was                               to
//   instructions, brief, pr       ws        a sum, or - when there was none   the sum of the new text, sent beside the message
//   rule                          ws, all   a sum, or -                       the sentence, in base64
//   project                       ws        the sum of the projects           add <place>, remove <place>
//   specs                         ws        on, off                           off; on; the first time "on in" or "on out"
//   keep                          ws        in, out                           in, out
//   accept                        ws        you, agent                        you, agent
//   style                         ws        own <style>, every <style>        slices, together, or same: as every workspace has it
//   style                         all       every <style>, and with one of    slices, together
//                                           its own "every <style> own <style>"
//   back                          ws, all   a sum, or - when it's gone        the number of the change that's taken back
//   face                          all       on                                off
//
// A sum is SHA-256 in 64 small hex digits, a style "slices" or "together". UTF-8, each line ended by one LF, in this order
// and nothing else. Whatever isn't written exactly so isn't a message.

import { LONGEST, NUMBER, unbase64 } from "./signfacts.js";

export const RULE_LONGEST = 4000; // of a sentence, as a string counts them (UTF-16 units)
const FIRST = "herdr-phone change 1";
const FIELDS = ["do", "for", "ws", "mac", "phone", "at", "n", "was", "to"];

const SUM = /^[0-9a-f]{64}$/, OLD = /^([0-9a-f]{64}|-)$/;
const sum = (s) => SUM.test(s), old = (s) => OLD.test(s), like = (re) => (s) => re.test(s);
// By "do for": what `was` may be, and `to` (with `was` beside it).
const DOES = new Map(Object.entries({
  "instructions ws": [old, sum],
  "brief ws": [old, sum],
  "pr ws": [old, sum],
  "rule ws": [old, (s) => sentenceOk(s) === null],
  "rule all": [old, (s) => sentenceOk(s) === null],
  "project ws": [sum, like(/^(add|remove) [a-z0-9]{1,40}$/)],
  "specs ws": [like(/^(on|off)$/), (s, was) => (was === "on" ? /^off$/ : /^on( in| out)?$/).test(s)], // on stays on isn't a change
  "keep ws": [like(/^(in|out)$/), like(/^(in|out)$/)],
  "accept ws": [like(/^(you|agent)$/), like(/^(you|agent)$/)],
  "style ws": [like(/^(own|every) (slices|together)$/), like(/^(slices|together|same)$/)],
  "style all": [like(/^every (slices|together)( own (slices|together))?$/), like(/^(slices|together)$/)],
  "back ws": [old, like(NUMBER)],
  "back all": [old, like(NUMBER)],
  "face all": [like(/^on$/), like(/^off$/)],
}));

const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };
// Half a character (one of a pair of UTF-16 units alone) has no bytes of its own: it would come back as another one.
const line = (v, most) => v.length > 0 && v.length <= most && !/[\p{Cc}\p{Cs}]/u.test(v);

// Whether a sentence can be a rule: null when it can, "long", or "text" for whatever else is wrong with it. One line,
// nothing blank around it (what a string's trim() takes off: also U+00A0, U+3000, U+FEFF and the like), and nothing that
// opens a comment, because what stands in one reaches no agent.
export function sentenceOk(s) {
  if (typeof s !== "string" || !s || s !== s.trim() || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(s) || s.includes("<!--")) return "text";
  return s.length > RULE_LONGEST ? "long" : null;
}

// The bytes of a message, or null when its parts don't make one: { do, for, ws, mac, phone, at, n, was, to }, `at` a
// number, the others strings. `to` of a rule is the sentence itself.
export function messageOf(parts) {
  const p = parts ?? {};
  if (FIELDS.some((k) => k !== "at" && typeof p[k] !== "string")) return null;
  const may = DOES.get(`${p.do} ${p.for}`);
  if (!may || !may[0](p.was) || !may[1](p.to, p.was)) return null;
  if (!line(p.ws, 200) || p.mac.length > 400 || unbase64(p.mac) === null) return null;
  if (!/^p[0-9a-f]{10}$/.test(p.phone) || !Number.isSafeInteger(p.at) || p.at <= 0 || !NUMBER.test(p.n)) return null;
  const to = p.do === "rule" ? Buffer.from(p.to, "utf8").toString("base64") : p.to;
  const b = Buffer.from(`${[FIRST, ...FIELDS.map((k) => `${k} ${k === "to" ? to : p[k]}`)].join("\n")}\n`, "utf8");
  return b.length <= LONGEST ? b : null; // 4,000 long characters don't fit beside every workspace's id
}

// A message's parts, or null: only of bytes that its parts make again, each one.
export function partsOf(bytes) {
  const b = Buffer.from(bytes ?? ""), s = b.length <= LONGEST ? decode(b) : null;
  if (!s?.endsWith("\n")) return null;
  const lines = s.slice(0, -1).split("\n"), p = {};
  if (lines.shift() !== FIRST || lines.length !== FIELDS.length) return null;
  for (const [i, k] of FIELDS.entries()) {
    if (!lines[i].startsWith(`${k} `)) return null;
    p[k] = lines[i].slice(k.length + 1);
  }
  p.at = Number(p.at);
  if (p.do === "rule") { const said = unbase64(p.to); p.to = said && decode(said); }
  return messageOf(p)?.equals(b) ? p : null;
}

// Whether it's a message of a kind or version this one doesn't know: then one of the two has to be updated.
export function otherVersion(bytes) {
  const first = Buffer.from(bytes ?? "").subarray(0, 80).toString("latin1").split("\n")[0];
  return first !== FIRST && /^herdr-phone [a-z]+ \d+$/.test(first);
}
