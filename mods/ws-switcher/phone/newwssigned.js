// What a phone sends, and always signs, when it makes a workspace, byte by byte. startsigned.js has the form of a start,
// changefacts.js of a change; this is the only place that knows this one. The phone makes the same bytes from what it shows.
//
//   herdr-phone workspace 1       what it's for, and the version
//   do make
//   ws acme                       the workspace whose folder it goes beside, as the list named the group
//   place k3v0q8m2xw1a            the folder's key; for a new folder the group's
//   folder <64 hex>               the sum of a new folder's name, sent beside the message; - for one that's there
//   name <64 hex>                 the sum of the workspace's name, sent beside the message
//   color ansi6                   one of the colours a workspace may be marked with
//   seen <64 hex>                 the sum of the folder's name as the list had it; for a new one of that one's, so the same as `folder`
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            new for each one, and used once
//
// A sum is SHA-256 in 64 small hex digits. UTF-8, each line ended by one LF, in this order and nothing else. Whatever isn't
// written exactly so isn't a message. No path and no name is ever in it.

import { PALETTE } from "../notif.js";
import { LONGEST, NUMBER, unbase64 } from "../signfacts.js";

const FIRST = "herdr-phone workspace 1";
const FIELDS = ["do", "ws", "place", "folder", "name", "color", "seen", "mac", "phone", "at", "n"];
const SUM = /^[0-9a-f]{64}$/;
const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };

// The bytes of a message, or null when its parts don't make one: { do, ws, place, folder, name, color, seen, mac, phone, at, n }; `at` a
// number, the others strings as they stand in the message.
export function messageOf(parts) {
  const p = parts ?? {};
  if (p.do !== "make" || FIELDS.some((k) => k !== "at" && typeof p[k] !== "string")) return null;
  // Half a character (one of a pair of UTF-16 units alone) has no bytes of its own: it would come back as another one.
  if (!p.ws || p.ws.length > 200 || /[\p{Cc}\p{Cs}]/u.test(p.ws) || !/^[a-z0-9]{1,40}$/.test(p.place)) return null;
  if (!SUM.test(p.name) || !SUM.test(p.seen) || !(p.folder === "-" || (SUM.test(p.folder) && p.folder === p.seen)) || !PALETTE.includes(p.color)) return null;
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
