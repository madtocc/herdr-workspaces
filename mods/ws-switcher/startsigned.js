// What a phone sends, and signs where it has to, when it starts an agent or goes on with a conversation, byte by byte.
// signfacts.js has the form of an answer to a spec or a decision, changefacts.js of a change; this is the only place that
// knows the form of a start. The phone makes the same bytes from what it shows, with and without a signature.
//
//   herdr-phone start 1           what it's for, and the version
//   do start                      start; continue: go on with a conversation; card: start one on a card; build: on a spec's slices
//   ws acme                       the workspace
//   who own reviewer              agent <key>, own <preset>, every <preset>; for continue the conversation, claude:1000…
//   sum <64 hex>                  of what would be started, as the phone was told it
//   place k3v0q8m2xw1a            the folder's key
//   asks never                    yes, never, unknown: whether it asks before it acts, as the phone showed it
//   model opus                    the word as it's shown, or - when none was
//   effort high                   the same
//   task <64 hex>                 the sum of the task, sent beside the message; - when it's empty, and for continue.
//                                 card and build: of what the agent gets, never -
//   pics <64 hex>,<64 hex>        the sums of up to four pictures in their order, or -; - for all but start
//   card ACM-14 <64 hex>          these four for card and build alone: the card's name (its file's, without .md), and the sum
//                                 of what a start goes by, as the phone was told it (cardstarts.js seenOf), also when the
//                                 message was changed for this start
//   way new task/acm-14-sign-in   folder <branch>, own <branch> (its worktree), new <branch> (a worktree made for it). - for a
//                                 branch that isn't known; never with new
//   script <64 hex>               the sum of the setup script that runs before, or -; - for build
//   slices S1,S3                  those that are built, in their order; - for card
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            new for each start, and used once
//
// A sum is SHA-256 in 64 small hex digits. UTF-8, each line ended by one LF, in this order and nothing else. Whatever isn't
// written exactly so isn't a message.
// No path is ever in it.

import { LONGEST, NUMBER, unbase64 } from "./signfacts.js";

export const TASK_LONGEST = 60 * 1024; // of a task, in bytes
const FIRST = "herdr-phone start 1";
const FRONT = ["do", "ws", "who", "sum", "place", "asks", "model", "effort", "task", "pics"], END = ["mac", "phone", "at", "n"];
const FIELDS = [...FRONT, ...END], ON_CARD = [...FRONT, "card", "way", "script", "slices", ...END];
const OF = { start: FIELDS, continue: FIELDS, card: ON_CARD, build: ON_CARD };

const SUM = /^[0-9a-f]{64}$/;
const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };
// Half a character (one of a pair of UTF-16 units alone) has no bytes of its own: it would come back as another one.
const line = (v, most) => v.length > 0 && v.length <= most && !/[\p{Cc}\p{Cs}]/u.test(v);

const STARTED = /^(agent \S+|(own|every) .+)$/u, WHO = { start: STARTED, continue: /^[a-z][a-z0-9-]*:\S+$/u, card: STARTED, build: STARTED };
// A word for the model or the effort ends up on a command line: never one that's a flag there, never two.
const word = (v) => v === "-" || (line(v, 200) && !/^-|\s/u.test(v));
const effort = (v) => v === "-" || /^[a-z][a-z0-9_-]{0,39}$/.test(v);
function pics(v) {
  const all = v.split(",");
  return v === "-" || (all.length <= 4 && all.every((s) => SUM.test(s)) && new Set(all).size === all.length);
}
// The name of a card and the sum behind it: { name, sum }, or null. The name may have blanks, so the sum is what stands last.
export function cardOf(v) {
  const at = v.length - 65, name = v.slice(0, Math.max(at, 0));
  return line(name, 250) && v[at] === " " && SUM.test(v.slice(at + 1)) && !name.includes("/") && !name.startsWith(".") ? { name, sum: v.slice(at + 1) } : null;
}
// Whether a branch can stand in a message: none of the signs Git keeps for itself, and never a flag or a path from the root.
export const isBranch = (v) => typeof v === "string" && line(v, 250) && !/^[-/]|[ ~^:?*[\\]/.test(v);
// { way, branch }, the branch null when it isn't known; or null.
export function wayOf(v) {
  const at = v.indexOf(" "), way = v.slice(0, Math.max(at, 0)), branch = v.slice(at + 1);
  return ["folder", "own", "new"].includes(way) && (isBranch(branch) || (branch === "-" && way !== "new")) ? { way, branch: branch === "-" ? null : branch } : null;
}
function slices(v) {
  const all = v.split(",");
  return all.length <= 50 && all.every((s) => /^[A-Z0-9][A-Z0-9._-]{0,19}$/.test(s)) && new Set(all).size === all.length;
}
// What stands in the four lines of a start on a card.
function onCard(p) {
  const way = wayOf(p.way);
  if (!cardOf(p.card) || !way || !(p.script === "-" || SUM.test(p.script)) || p.task === "-" || p.pics !== "-") return false;
  return p.do === "card" ? p.slices === "-" : slices(p.slices) && way.way === "folder" && p.script === "-";
}

// The bytes of a message, or null when its parts don't make one: { do, ws, who, sum, place, asks, model, effort, task, pics,
// mac, phone, at, n }, with card, way, script and slices for a start on a card; `at` a number, the others strings as they stand
// in the message.
export function messageOf(parts) {
  const p = parts ?? {}, fields = Object.hasOwn(OF, p.do) ? OF[p.do] : null;
  if (!fields || fields.some((k) => k !== "at" && typeof p[k] !== "string")) return null;
  if (!line(p.who, 300) || !WHO[p.do].test(p.who)) return null;
  if (!line(p.ws, 200) || !SUM.test(p.sum) || !/^[a-z0-9]{1,40}$/.test(p.place) || !/^(yes|never|unknown)$/.test(p.asks)) return null;
  if (!word(p.model) || !effort(p.effort) || !(p.task === "-" || SUM.test(p.task)) || !pics(p.pics)) return null;
  if (p.do === "continue" && (p.task !== "-" || p.pics !== "-")) return null;
  if (fields === ON_CARD && !onCard(p)) return null;
  if (p.mac.length > 400 || unbase64(p.mac) === null) return null;
  if (!/^p[0-9a-f]{10}$/.test(p.phone) || !Number.isSafeInteger(p.at) || p.at <= 0 || !NUMBER.test(p.n)) return null;
  const b = Buffer.from(`${[FIRST, ...fields.map((k) => `${k} ${p[k]}`)].join("\n")}\n`, "utf8");
  return b.length <= LONGEST ? b : null;
}

// A message's parts, or null: only of bytes that its parts make again, each one.
export function partsOf(bytes) {
  const b = Buffer.from(bytes ?? ""), s = b.length <= LONGEST ? decode(b) : null;
  if (!s?.endsWith("\n")) return null;
  const lines = s.slice(0, -1).split("\n"), p = {};
  if (lines.shift() !== FIRST || !lines[0]?.startsWith("do ")) return null;
  const its = lines[0].slice(3), fields = Object.hasOwn(OF, its) ? OF[its] : null;
  if (!fields || lines.length !== fields.length) return null;
  for (const [i, k] of fields.entries()) {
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
