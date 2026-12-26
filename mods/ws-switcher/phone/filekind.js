// What a file is, for a phone: from its first 8 KB, and only where these don't say it from its name. A text called .png is
// no picture, and a picture without an ending is one. It reads from the opened file alone.

import { isUtf8 } from "node:buffer";

export const HEAD = 8192;
const TAIL = 64 * 1024; // of a PDF: its trailer stands at the end

const MARKDOWN = new Set(["md", "markdown", "mdx"]);
// An <svg> at the start of these is a piece of a page, not a drawing.
const PAGES = new Set(["html", "htm", "vue", "svelte", "astro", "jsx", "tsx", "js", "ts", "erb", "hbs", "ejs", "php", ...MARKDOWN]);
const TYPES = {
  archive: "zip tar gz tgz bz2 tbz xz txz 7z rar zst lz4 br cab dmg iso img jar war pkg deb rpm xip apk ipa aab crx whl svgz",
  video: "mp4 m4v mov mkv webm avi mpg mpeg wmv flv 3gp ts mts m2ts",
  sound: "mp3 wav flac ogg oga m4a aac aif aiff opus mid midi caf wma",
  font: "ttf otf ttc woff woff2 eot",
  doc: "doc docx odt rtf pages",
  sheet: "xls xlsx xlsm ods numbers",
  slides: "ppt pptx odp key",
  program: "exe dll so dylib a o obj lib wasm class pyc node bin com msi",
  database: "db sqlite sqlite3 db3 mdb accdb realm",
};
const TYPE = new Map(Object.entries(TYPES).flatMap(([type, ends]) => ends.split(" ").map((e) => [e, type])));
// Empty files that are texts all the same, by their ending.
const TEXTS = new Set("txt text log csv tsv json jsonc json5 yaml yml toml ini cfg conf env xml svg css scss less html htm js mjs cjs jsx ts mts cts tsx vue svelte astro py rb go rs java kt kts swift c h cc cpp hpp m mm cs php pl lua zig dart ex exs sh bash zsh fish ps1 sql graphql proto gradle tf lock diff patch".split(" "));

const nameOf = (path) => String(path ?? "").split("/").pop();
export function endingOf(path) {
  const name = nameOf(path), i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

const begins = (b, ...bytes) => bytes.every((x, i) => b[i] === x);
const word = (b, s, at = 0) => b.length >= at + s.length && b.latin1Slice(at, at + s.length) === s;

function picture(b) {
  return begins(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) || begins(b, 0xff, 0xd8, 0xff) || word(b, "GIF87a") || word(b, "GIF89a") || (word(b, "RIFF") && word(b, "WEBP", 8));
}
// A video or a sound, by its first bytes alone: whatever has only the name of one is none. Null: neither.
const STILL = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "avif", "avis", "crx ", "jp2 ", "jpx ", "jpm "]); // pictures in the same box
const BOXES = new Set(["moov", "mdat", "wide", "free", "skip", "pnot"]); // how a MOV begins that's older than "ftyp"
export function playsOf(b) {
  const box = b.length >= 12 ? b.latin1Slice(4, 8) : "";
  if (box === "ftyp") { const brand = b.latin1Slice(8, 12); return STILL.has(brand) ? null : /^M4[AB] $/.test(brand) ? "sound" : "video"; }
  if (BOXES.has(box) && (b.readUInt32BE(0) >= 8 || b.readUInt32BE(0) === 1)) return "video";
  if (begins(b, 0x1a, 0x45, 0xdf, 0xa3)) return b.includes("webm") || b.includes("matroska") ? "video" : null;
  if (word(b, "RIFF")) return word(b, "AVI ", 8) ? "video" : word(b, "WAVE", 8) ? "sound" : null;
  if (word(b, "FORM")) return word(b, "AIFF", 8) || word(b, "AIFC", 8) ? "sound" : null;
  if (begins(b, 0, 0, 1, 0xba) || begins(b, 0, 0, 1, 0xb3) || word(b, "FLV\x01") || begins(b, 0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11)) return "video";
  for (const [first, step] of [[0, 188], [4, 192]]) if (b.length > first + 3 * step && [0, 1, 2, 3].every((n) => b[first + n * step] === 0x47)) return "video"; // a transport stream
  if (word(b, "fLaC") || word(b, "caff") || word(b, "#!AMR") || word(b, "MThd") || word(b, "ID3")) return "sound";
  if (word(b, "OggS")) return b.includes("theora") ? "video" : "sound";
  // A frame of MPEG sound says how long it is, and the next one stands right behind it.
  const n = frame(b, 0);
  return n && frame(b, n) ? "sound" : null;
}
const RATES = [[0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
function frame(b, at) { // how long the frame of MP3 or AAC is that begins there, or 0
  if (b.length < at + 7 || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return 0;
  if ((b[at + 1] & 0xf6) === 0xf0) { const n = ((b[at + 3] & 3) << 11) | (b[at + 4] << 3) | (b[at + 5] >> 5); return n >= 7 ? n : 0; }
  const old = (b[at + 1] >> 3) & 3, layer = 4 - ((b[at + 1] >> 1) & 3), rate = b[at + 2] >> 4, hz = (b[at + 2] >> 2) & 3, more = (b[at + 2] >> 1) & 1;
  if (old === 1 || layer === 4 || !rate || rate === 15 || hz === 3) return 0;
  const first = old === 3, bits = RATES[first ? layer - 1 : layer === 1 ? 3 : 4][rate] * 1000, per = [44100, 48000, 32000][hz] / (first ? 1 : old === 2 ? 2 : 4);
  return layer === 1 ? (Math.floor((12 * bits) / per) + more) * 4 : Math.floor(((layer === 3 && !first ? 72 : 144) * bits) / per) + more;
}
// A program often has no ending at all, and a database any.
function typeOf(b, name) {
  if (word(b, "SQLite format 3\0")) return "database";
  const type = TYPE.get(endingOf(name));
  if (type) return type;
  return begins(b, 0x7f, 0x45, 0x4c, 0x46) || begins(b, 0xcf, 0xfa, 0xed, 0xfe) || begins(b, 0xce, 0xfa, 0xed, 0xfe) || begins(b, 0xca, 0xfe, 0xba, 0xbe) ? "program" : null;
}

// Where the last whole character of UTF-8 ends, at or before `end`. What's broken there stays as it is.
export function wholeUtf8(b, end) {
  for (let i = end - 1; i >= 0 && i >= end - 3; i--) {
    const c = b[i];
    if ((c & 0xc0) === 0x80) continue;
    return i + (c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1) > end ? i : end;
  }
  return end;
}

// Zeros at every second place only: UTF-16 without its mark, which could be either of the two.
function unmarked16(b) {
  const n = [0, 0];
  for (let i = 0; i < b.length; i++) if (!b[i]) n[i & 1]++;
  return Math.min(...n) * 20 < Math.max(...n) && Math.max(...n) * 4 > b.length;
}
const SIGNS = 10; // one in so many may be a control sign: a log with colours has some
function controls(b) {
  let n = 0;
  for (const c of b) if (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 27) n++;
  return n * SIGNS > b.length;
}

// Which text it is: { enc: "utf8" | "utf16le" | "utf16be", start } with start behind its mark, or null. whole: b is all of it.
export function textOf(b, whole = false) {
  if (begins(b, 0xef, 0xbb, 0xbf)) return { enc: "utf8", start: 3 };
  if (begins(b, 0xff, 0xfe) && !(b.length >= 4 && !b[2] && !b[3])) return { enc: "utf16le", start: 2 }; // with two zeros it's UTF-32
  if (begins(b, 0xfe, 0xff)) return { enc: "utf16be", start: 2 };
  if (b.includes(0) || controls(b) || !isUtf8(b.subarray(0, whole ? b.length : wholeUtf8(b, b.length)))) return null;
  return { enc: "utf8", start: 0 };
}

export const decode = (b, enc) => (enc === "utf8" ? b.utf8Slice(0, b.length) : enc === "utf16le" ? b.ucs2Slice(0, b.length) : Buffer.from(b.subarray(0, b.length & ~1)).swap16().ucs2Slice(0, b.length & ~1));

// The first thing in it is <svg>, behind what XML allows before it. One that's all beginning counts by its ending.
function drawing(text, name) {
  const end = endingOf(name);
  if (PAGES.has(end)) return false;
  let s = text.trimStart();
  for (;;) {
    const close = s.startsWith("<?") ? "?>" : s.startsWith("<!--") ? "-->" : /^<!doctype/i.test(s) ? (/^[^>[]*\[/.test(s) ? /\]\s*>/ : ">") : null;
    if (!close) break;
    const at = typeof close === "string" ? s.indexOf(close) : s.search(close);
    if (at < 0) return end === "svg";
    s = s.slice(typeof close === "string" ? at + close.length : s.indexOf(">", at) + 1).trimStart();
  }
  return /^<(?:svg:)?svg[\s>/]/.test(s) || (s === "" && end === "svg" && text.length > HEAD / 2);
}

export async function readAt(h, at, most) {
  const b = Buffer.allocUnsafe(Math.max(0, most));
  let n = 0;
  while (n < b.length) {
    const { bytesRead } = await h.read(b, n, b.length - n, at + n);
    if (!bytesRead) break;
    n += bytesRead;
  }
  return b.subarray(0, n);
}

// Whether a PDF is encrypted: /Encrypt in its trailer, or in the table that `startxref` points to. A page may have the word
// in its text, so nothing else is looked at.
const ENCRYPT = /\/Encrypt(?![A-Za-z])/;
async function locked(h, size) {
  const from = Math.max(0, size - TAIL), tail = (await readAt(h, from, size - from)).latin1Slice();
  const trailer = tail.lastIndexOf("trailer"), start = tail.lastIndexOf("startxref");
  if (trailer >= 0 && ENCRYPT.test(tail.slice(trailer, start > trailer ? start : undefined))) return true;
  const at = Number(/^startxref\s+(\d{1,15})/.exec(tail.slice(start))?.[1] ?? NaN);
  if (start < 0 || !(at < size)) return false;
  const table = (await readAt(h, at, Math.min(TAIL, size - at))).latin1Slice(), old = /^\s*xref/.test(table);
  const dict = old ? /trailer([\s\S]*?)startxref/.exec(table)?.[1] : table.slice(0, Math.max(0, table.search(/\bstream\b/)));
  return ENCRYPT.test(dict ?? "");
}

// { kind: "text" | "markdown" | "picture" | "drawing" | "pdf" | "binary" }, with `type` of what's binary, `plays` of a video or a
// sound (false: only its name says that it is one), `locked` of a PDF, and { enc, start } of what's text.
export async function kindOf(h, size, name) {
  if (!size) return TEXTS.has(endingOf(name)) || MARKDOWN.has(endingOf(name)) ? { kind: MARKDOWN.has(endingOf(name)) ? "markdown" : "text", enc: "utf8", start: 0 } : { kind: "binary", type: "empty" };
  const b = await readAt(h, 0, Math.min(HEAD, size));
  if (picture(b)) return { kind: "picture" };
  const text = textOf(b, b.length >= size);
  if (word(b, "%PDF-") || (!text && b.subarray(0, 1024).includes("%PDF-"))) return (await locked(h, size)) ? { kind: "pdf", locked: true } : { kind: "pdf" };
  if (text) return { kind: MARKDOWN.has(endingOf(name)) ? "markdown" : drawing(decode(b.subarray(text.start), text.enc), name) ? "drawing" : "text", ...text };
  const plays = playsOf(b), named = TYPE.get(endingOf(name)), heard = named === "video" || named === "sound"; // of the two the name knows better: a WMA begins as a WMV does
  const type = (heard ? null : plays) ?? typeOf(b, name) ?? ((b.includes(0) ? unmarked16(b) || begins(b, 0xff, 0xfe, 0, 0) || begins(b, 0, 0, 0xfe, 0xff) : !controls(b)) ? "encoding" : "unknown");
  return { kind: "binary", type, ...((plays || heard) && { plays: !!plays }) };
}
