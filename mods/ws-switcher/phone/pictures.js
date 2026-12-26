// Pictures for a phone: what one is, by its first bytes and never by its name, and a smaller one for the screen.
//
// Four kinds are pictures: PNG, JPEG, GIF, WebP. An SVG is a "drawing" and goes as it is: the Mac's tools would take in
// other files for it. The smaller one is made by macOS's own `sips`, which takes only names. So the bytes are copied from
// the file that was opened (by its name another could stand there by now) into a folder of ours, and the copy goes away
// however it ends. sips is never started for anything whose size wasn't read here first.
//
// open: () => an opened file (node:fs/promises; it's closed here) or a Buffer, or a promise of one.

import fs from "node:fs/promises";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const MB = 1024 * 1024;
const MOST_PIXELS = 100e6, MOST_MOVING = 64 * MB, MOST_DRAWING = 2 * MB;
const MOST_STILL = 1024 * MB;  // 100 megapixels are 800 MB at most as bare numbers: what's more is something else
const AS_IT_IS = MB;           // up to here one that's small enough on the screen isn't made again
const HEAVY = 2e6;             // bytes: a see-through one stays a PNG, and at 10 Mbit/s more than this takes two seconds
const LIMIT = 10_000, AT_ONCE = 2;
const BLOCK = 64 * 1024, PARTS = 4096; // bytes read at once; parts of a file looked at before its size has to be known

// --- reading ---

// The bytes of an opened file or a Buffer, a block at a time: at(from, n) gives them, fewer at the end of the file.
async function reader(open) {
  const from = await open(), whole = Buffer.isBuffer(from);
  try {
    const size = whole ? from.length : (await from.stat()).size;
    let block = whole ? from : Buffer.alloc(0), start = 0;
    const read = async (at, n) => { const b = Buffer.allocUnsafe(n); let got = 0; while (got < n) { const { bytesRead } = await from.read(b, got, n - got, at + got); if (!bytesRead) break; got += bytesRead; } return b.subarray(0, got); };
    return {
      size,
      holds: (at, n) => at >= start && at + n <= start + block.length,
      now: (at, n) => block.subarray(at - start, at - start + n), // only what it holds
      async at(at, n) {
        if (!whole && !this.holds(at, n)) { block = await read(at, Math.max(n, BLOCK)); start = at; }
        return this.now(at, n);
      },
      async close() { if (!whole) await from.close().catch(() => {}); },
    };
  } catch (e) { if (!whole) await from.close().catch(() => {}); throw e; }
}

// --- what it is ---

const PNG = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
const BROKEN = { broken: true };

async function png(r) {
  const out = {};
  let at = 8;
  for (let i = 0; i < PARTS; i++) {
    const b = await r.at(at, 25), kind = b.toString("latin1", 4, 8);
    if (b.length < 12 || kind === "IDAT" || kind === "IEND") break;
    if (kind === "IHDR" && b.length === 25) Object.assign(out, { width: b.readUInt32BE(8), height: b.readUInt32BE(12), clear: b[17] === 4 || b[17] === 6 });
    if (kind === "tRNS") out.clear = true;
    if (kind === "acTL") out.moves = b.readUInt32BE(8) > 1;
    at += 12 + b.readUInt32BE(0);
  }
  return out;
}

// How a photo is turned, 1 to 8, from the EXIF part of a JPEG.
function turn(b) {
  if (b.toString("latin1", 0, 6) !== "Exif\0\0") return 1;
  const t = b.subarray(6), big = t.toString("latin1", 0, 2) === "MM";
  const u16 = (at) => (at + 2 <= t.length ? (big ? t.readUInt16BE(at) : t.readUInt16LE(at)) : 0), u32 = (at) => (at + 4 <= t.length ? (big ? t.readUInt32BE(at) : t.readUInt32LE(at)) : 0);
  const first = u32(4), n = u16(first);
  for (let i = 0; i < n; i++) if (u16(first + 2 + i * 12) === 0x0112) return u16(first + 2 + i * 12 + 8);
  return 1;
}

async function jpeg(r) {
  let at = 2, turned = null;
  for (let i = 0; i < PARTS; i++) {
    const b = await r.at(at, 9);
    if (b.length < 9 || b[0] !== 0xff) return BROKEN;
    const mark = b[1];
    if (mark === 0xff) { at++; continue; }                                               // filled up
    if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8)) { at += 2; continue; }          // stands alone
    if (mark === 0xd9 || mark === 0xda) return BROKEN;                                   // the picture itself, and no size yet
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const height = b.readUInt16BE(5), width = b.readUInt16BE(7);
      return turned >= 5 && turned <= 8 ? { width: height, height: width } : { width, height };
    }
    const n = b.readUInt16BE(2);
    if (n < 2) return BROKEN;
    if (mark === 0xe1 && !turned) { const part = await r.at(at + 4, n - 2); if (part.toString("latin1", 0, 4) === "Exif") turned = turn(part); }
    at += 2 + n;
  }
  return BROKEN;
}

// Moving is more than one picture, so it's read until a second one begins: through all of a still one.
async function gif(r) {
  const h = await r.at(0, 13);
  if (h.length < 13) return BROKEN;
  const out = { width: h.readUInt16LE(6), height: h.readUInt16LE(8) }, table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let at = 13 + table(h[10]), pictures = 0;
  const byte = async () => { if (!r.holds(at, 1)) await r.at(at, 1); return r.now(at++, 1)[0]; };
  const skip = async () => { for (let n = await byte(); n; n = await byte()) at += n; };  // its parts, up to an empty one or the file's end
  for (;;) {
    const what = await byte();
    if (what === 0x21) {
      const label = await byte(), b = await r.at(at, 2);
      if (label === 0xf9 && !pictures && b.length === 2 && b[1] & 1) out.clear = true;
      await skip();
    } else if (what === 0x2c) {
      if (++pictures > 1) return { ...out, moves: true };
      const b = await r.at(at, 9);
      if (b.length < 9) return out;
      at += 9 + table(b[8]) + 1;
      await skip();
    } else return out;
  }
}

async function webp(r) {
  const b = await r.at(12, 18), kind = b.toString("latin1", 0, 4);
  if (b.length < 18) return BROKEN;
  if (kind === "VP8X") return { width: 1 + b.readUIntLE(12, 3), height: 1 + b.readUIntLE(15, 3), clear: Boolean(b[8] & 0x10), moves: Boolean(b[8] & 0x02) };
  if (kind === "VP8L" && b[8] === 0x2f) { const n = b.readUInt32LE(9); return { width: 1 + (n & 0x3fff), height: 1 + ((n >>> 14) & 0x3fff), clear: Boolean((n >>> 28) & 1) }; }
  if (kind === "VP8 " && b.readUIntBE(11, 3) === 0x9d012a) return { width: b.readUInt16LE(14) & 0x3fff, height: b.readUInt16LE(16) & 0x3fff };
  return BROKEN;
}

// Whether a text's first thing is an <svg>, behind what may stand before it.
function isSvg(text) {
  let s = text.replace(/^\ufeff/, "").trimStart();
  for (;;) {
    const end = s.startsWith("<?") ? s.indexOf("?>") + 2 : s.startsWith("<!--") ? s.indexOf("-->") + 3 : /^<!doctype/i.test(s) ? doctypeEnd(s) : 0;
    if (!end) return /^<([a-z][\w.-]*:)?svg[\s/>]/i.test(s);
    if (end < 4) return false; // not in the bytes that were read
    s = s.slice(end).trimStart();
  }
}
function doctypeEnd(s) {
  const close = s.indexOf(">"), inner = s.indexOf("[");
  if (inner < 0 || inner > close) return close + 1 || 1;
  const m = /\]\s*>/.exec(s);
  return m ? m.index + m[0].length : 1;
}

const ENDING = { png: "png", jpeg: "jpg", gif: "gif", webp: "webp" };

// { type, size, width, height, clear, moves, too_large, broken }, or null when it's no picture and no drawing.
async function look(r) {
  const b = await r.at(0, 16), word = b.toString("latin1"), size = r.size;
  const [type, facts] = b.subarray(0, 8).equals(PNG) ? ["png", await png(r)]
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ["jpeg", await jpeg(r)]
      : /^GIF8[79]a/.test(word) ? ["gif", await gif(r)]
        : /^RIFF[^]{4}WEBP/.test(word) ? ["webp", await webp(r)]
          : isSvg((await r.at(0, Math.min(size, BLOCK))).toString("utf8")) ? ["svg", {}] : [null];
  if (!type) return null;
  if (type === "svg") return { type, size, ...(size > MOST_DRAWING && { too_large: true }) };
  const { width, height, clear, moves } = facts;
  if (!width || !height) return { type, size, broken: true };
  const large = width * height > MOST_PIXELS || size > (moves ? MOST_MOVING : MOST_STILL);
  return { type, size, width, height, ...(clear && { clear }), ...(moves && { moves }), ...(large && { too_large: true }) };
}
const headOf = ({ type, ...facts }) => ({ kind: type === "svg" ? "drawing" : "picture", ...facts });

// What's there: { kind: "picture" | "drawing", size, width, height, clear?, moves?, too_large?, broken? }, as a person sees
// it (a photo taken upright is upright). A drawing has no width and height. Null: neither of them.
export async function about(open) {
  const r = await reader(open);
  try { const seen = await look(r); return seen && headOf(seen); } finally { await r.close(); }
}

// --- the smaller one ---

let busy = 0;
const waiting = [];
async function inTurn(fn) {
  if (busy >= AT_ONCE) await new Promise((ok) => waiting.push(ok)); // whoever ends hands its place on
  else busy++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
}

async function copy(r, to, end) {
  const f = await fs.open(to, "wx", 0o600);
  try {
    for (let at = 0; at < r.size;) {
      if (Date.now() > end) return false;
      const b = await r.at(at, Math.min(MB, r.size - at));
      if (!b.length) break; // it was cut off meanwhile
      await f.writeFile(b);
      at += b.length;
    }
    return true;
  } finally { await f.close(); }
}

const run = (program, args, timeout) => new Promise((ok) => execFile(program, args, { timeout, killSignal: "SIGKILL" }, (e) => ok(!e ? "done" : e.killed ? "late" : "failed")));

// What a phone gets for its screen, `most` pixels on its long side: { head, file }. head: as about() gives it, with `size`
// the bytes that come and `screen: { width, height }` when they're a smaller one. file: that one, in dir; who asked takes it
// away. file null: the picture comes as it is, or with size 0 not at all (too_large, broken). Neither picture nor drawing:
// both null.
export async function screen({ open, most, dir, sips = "/usr/bin/sips", limit = LIMIT }) {
  const r = await reader(open);
  try {
    const seen = await look(r);
    if (!seen) return { head: null, file: null };
    const head = headOf(seen), long = Math.max(seen.width, seen.height), short = Math.min(seen.width, seen.height), nothing = (why) => ({ head: { ...head, size: 0, ...why }, file: null });
    if (seen.too_large || seen.broken) return nothing();
    const fits = long <= most || short * most < long; // one so thin that nothing of it would be left can't be made smaller
    if (seen.type === "svg" || seen.moves || (fits && seen.size <= AS_IT_IS)) return { head, file: null };
    return await inTurn(async () => {
      const name = `${dir}/${crypto.randomBytes(8).toString("hex")}`, from = `${name}-whole.${ENDING[seen.type]}`, to = `${name}.${seen.clear ? "png" : "jpg"}`, less = `${name}-less.png`, end = Date.now() + limit;
      let made = null;
      try {
        if (!await copy(r, from, end)) return nothing({ too_large: true });
        // The file may have been written over since its size was read: only what the copy says goes to sips.
        const copied = await about(() => fs.open(from));
        if (copied?.width !== seen.width || copied.height !== seen.height || copied.size !== seen.size) return nothing({ broken: true });
        // Never more than its own long side: sips would make it larger.
        const make = (side, a, b) => run(sips, ["-Z", String(side), "-s", "format", ...(seen.clear ? ["png"] : ["jpeg", "-s", "formatOptions", "75"]), a, "--out", b], Math.max(1, end - Date.now()));
        const how = await make(Math.min(most, long), from, to);
        if (how === "late") return nothing({ too_large: true }); // it's a picture, only not for here
        let small = how === "done" ? await about(() => fs.open(to)).catch(() => null) : null;
        if (!small?.width) return nothing({ broken: true });
        // Once more, with as many dots fewer as it's too heavy. When that doesn't come, the first one goes.
        if (seen.clear && small.size > HEAVY && (await make(Math.round(Math.max(small.width, small.height) * Math.sqrt(HEAVY / small.size)), to, less)) === "done") {
          const lighter = await about(() => fs.open(less)).catch(() => null);
          if (lighter?.width && lighter.size < small.size) { await fs.rename(less, to); small = lighter; }
        }
        await fs.chmod(to, 0o600);
        made = to;
        return { head: { ...head, size: small.size, screen: { width: small.width, height: small.height } }, file: made };
      } finally {
        await fs.rm(from, { force: true });
        await fs.rm(less, { force: true });
        if (!made) await fs.rm(to, { force: true });
      }
    });
  } finally { await r.close(); }
}
