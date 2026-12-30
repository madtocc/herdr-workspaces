// What a script of an automation printed, for a phone: the end of its log, with dots for whatever looks like a key. A script may
// print a token, so nothing of it leaves before all of it was looked at.
//
// Only the run's own file is read, right in ~/.herdr/runner/logs and named after the run, whatever path the run itself has: a
// plain file of this account, never a link. The order matters: control signs and colours go first (one inside a key would hide it),
// then the whole is masked, and only then it's cut.

import fs from "node:fs";
import { hide } from "./chatwords.js";
import { mask } from "./secret.js";

export const MOST = 128 * 1024;    // bytes of the end that's shown
const READ = 8 * 1024 * 1024;      // of a file: a run keeps 256 K signs, at most four bytes each
const ID = /^\d{1,16}-[a-z0-9]{1,12}$/;
const DOTS = /•{4,}/g;
// Colours and everything else a terminal acts on, whole; then what's left of the control signs but line ends and tabs.
// eslint-disable-next-line no-control-regex
const ESCAPES = /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|(?:\x1b[\]PX^_]|[\x9d\x90\x98\x9e\x9f])[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|\x1b[ -/]*[0-~]?/g;
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
const END = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/, BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
const bytes = (s) => Buffer.byteLength(s);
const count = (s, c) => s.split(c).length - 1;

export const cleaned = (text) => String(text).replace(ESCAPES, "").replace(/\r\n?/g, "\n").replace(CONTROLS, "");

// A key whose beginning isn't there any more is found by its end alone: all in front of that is it.
function headless(text) {
  const end = END.exec(text), begin = BEGIN.exec(text);
  return end && !(begin && begin.index < end.index) ? `••••••••${text.slice(end.index + end[0].length)}` : text;
}

// { text, bytes, missing: null or { bytes, lines }, hidden }, or null when nothing's in it. cut: what the runner left out in front of
// it (check.js logCut), or whether something is missing there that nobody counted (true).
export function shown(raw, cut = null, most = MOST) {
  let text = cleaned(raw);
  let gone = { bytes: cut?.chars ?? 0, lines: cut?.lines ?? 0 };
  if (cut) text = text.slice(text.indexOf("\n") + 1 || text.length); // it doesn't begin where the run did
  text = hide(headless(text), mask);
  if (bytes(text) > most) {
    const b = Buffer.from(text), from = b.length - most, line = b.indexOf(10, from - 1), at = line >= 0 && line < b.length - 1 ? line + 1 : from;
    let rest = b.subarray(at);
    while (rest.length && (rest[0] & 0xc0) === 0x80) rest = rest.subarray(1); // never half a sign, where one line is longer than all that fits
    gone = { bytes: gone.bytes + b.length - rest.length, lines: gone.lines + count(b.subarray(0, b.length - rest.length).toString("utf8"), "\n") };
    text = rest.toString("utf8");
  }
  if (!text.trim() && !cut) return null;
  return { text, bytes: bytes(text), missing: gone.bytes ? gone : null, hidden: (text.match(DOTS) ?? []).length };
}

// The same of a run's own log under this home, or null when there's none that may be read.
export function outOf(home, run, uid = process.getuid?.()) {
  if (run?.kind !== "shell" || !run.logFile || !ID.test(String(run.id))) return null;
  const dir = `${home}/.herdr/runner/logs`;
  let h;
  try {
    if (!fs.lstatSync(dir).isDirectory()) return null;
    h = fs.openSync(`${dir}/${run.id}.log`, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const s = fs.fstatSync(h), size = Math.min(s.size, READ), b = Buffer.alloc(size);
    if (!s.isFile() || s.nlink !== 1 || (uid !== undefined && s.uid !== uid)) return null;
    let n = 0;
    for (let k; n < size && (k = fs.readSync(h, b, n, size - n, s.size - size + n)) > 0;) n += k;
    return shown(b.subarray(0, n).toString("utf8"), run.logCut ?? (s.size > size ? { chars: s.size - size, lines: 0 } : null));
  } catch { return null; } finally { if (h !== undefined) fs.closeSync(h); }
}
