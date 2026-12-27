// What a phone sends, and signs where it has to, when it starts an agent or goes on with a conversation, byte by byte.
// signfacts.js has the form of an answer to a spec or a decision, changefacts.js of a change; this is the only place that
// knows the form of a start. The phone makes the same bytes from what it shows, with and without a signature.
//
//   herdr-phone start 1           what it's for, and the version
//   do start                      start, or continue: go on with a conversation
//   ws acme                       the workspace
//   who own reviewer              start: agent <key>, own <preset>, every <preset>; continue: the conversation, claude:1000…
//   sum <64 hex>                  of what would be started, as the phone was told it
//   place k3v0q8m2xw1a            the folder's key
//   asks never                    yes, never, unknown: whether it asks before it acts, as the phone showed it
//   model opus                    the word as it's shown, or - when none was
//   effort high                   the same
//   task <64 hex>                 the sum of the task, sent beside the message; - when it's empty, and for continue
//   pics <64 hex>,<64 hex>        the sums of up to four pictures in their order, or -; - for continue
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            new for each start, and used once
//
// A sum is SHA-256 in 64 small hex digits. UTF-8, each line ended by one LF, in this order and nothing else. Whatever isn't
// written exactly so isn't a message.

import { LONGEST, NUMBER, unbase64 } from "./signfacts.js";

export const TASK_LONGEST = 60 * 1024; // of a task, in bytes
const FIRST = "herdr-phone start 1";
const FIELDS = ["do", "ws", "who", "sum", "place", "asks", "model", "effort", "task", "pics", "mac", "phone", "at", "n"];

const SUM = /^[0-9a-f]{64}$/;
const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };
// Half a character (one of a pair of UTF-16 units alone) has no bytes of its own: it would come back as another one.
const line = (v, most) => v.length > 0 && v.length <= most && !/[\p{Cc}\p{Cs}]/u.test(v);

const WHO = { start: /^(agent \S+|(own|every) .+)$/u, continue: /^[a-z][a-z0-9-]*:\S+$/u };
// A word for the model or the effort ends up on a command line: never one that's a flag there, never two.
const word = (v) => v === "-" || (line(v, 200) && !/^-|\s/u.test(v));
const effort = (v) => v === "-" || /^[a-z][a-z0-9_-]{0,39}$/.test(v);
function pics(v) {
  const all = v.split(",");
  return v === "-" || (all.length <= 4 && all.every((s) => SUM.test(s)) && new Set(all).size === all.length);
}

// The bytes of a message, or null when its parts don't make one: { do, ws, who, sum, place, asks, model, effort, task, pics,
// mac, phone, at, n }, `at` a number, the others strings as they stand in the message.
export function messageOf(parts) {
  const p = parts ?? {};
  if (FIELDS.some((k) => k !== "at" && typeof p[k] !== "string")) return null;
  if (!Object.hasOwn(WHO, p.do) || !line(p.who, 300) || !WHO[p.do].test(p.who)) return null;
  if (!line(p.ws, 200) || !SUM.test(p.sum) || !/^[a-z0-9]{1,40}$/.test(p.place) || !/^(yes|never|unknown)$/.test(p.asks)) return null;
  if (!word(p.model) || !effort(p.effort) || !(p.task === "-" || SUM.test(p.task)) || !pics(p.pics)) return null;
  if (p.do === "continue" && (p.task !== "-" || p.pics !== "-")) return null;
  if (p.mac.length > 400 || unbase64(p.mac) === null) return null;
  if (!/^p[0-9a-f]{10}$/.test(p.phone) || !Number.isSafeInteger(p.at) || p.at <= 0 || !NUMBER.test(p.n)) return null;
  const b = Buffer.from(`${[FIRST, ...FIELDS.map((k) => `${k} ${p[k]}`)].join("\n")}\n`, "utf8");
  return b.length <= LONGEST ? b : null;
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
  return messageOf(p)?.equals(b) ? p : null;
}

// Whether it's a message of a kind or version this one doesn't know: then one of the two has to be updated.
export function otherVersion(bytes) {
  const first = Buffer.from(bytes ?? "").subarray(0, 80).toString("latin1").split("\n")[0];
  return first !== FIRST && /^herdr-phone [a-z]+ \d+$/.test(first);
}
