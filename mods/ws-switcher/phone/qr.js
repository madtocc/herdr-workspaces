// Text to a QR code, for the one code Settings > Phone shows. Written from ISO/IEC 18004: bytes only, error
// correction M, versions 1 to 10 (up to 213 bytes). No imports. qr("…") -> rows of true (dark) and false.
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];                       // check bytes in each block, by version
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];             // all bytes, data and check
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function check(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = [...gen, 0];
    for (let j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], EXP[i]);
    gen = next;
  }
  const rest = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) for (let j = 0; j <= n; j++) rest[i + j] ^= mul(gen[j], f); }
  return rest.slice(data.length);
}

const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (_r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2,
  (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];

function bch(value, poly, bits) {
  let v = value << bits;
  const top = poly.toString(2).length;
  while (v.toString(2).length >= top && v) v ^= poly << (v.toString(2).length - top);
  return (value << bits) | v;
}

function penalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  for (const grid of [m, m[0].map((_, c) => m.map((row) => row[c]))]) {
    for (const row of grid) {
      let run = 1;
      for (let c = 1; c <= n; c++) { if (c < n && row[c] === row[c - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } }
      const s = row.map((x) => (x ? 1 : 0)).join("");
      for (const w of ["10111010000", "00001011101"]) for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) p += 40;
    }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++;
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

export function qr(text) {
  const bytes = [...unescape(encodeURIComponent(text))].map((ch) => ch.charCodeAt(0));
  const room = (v) => TOTAL[v] - EC[v] * BLOCKS[v];
  const v = TOTAL.findIndex((_, i) => i > 0 && bytes.length + (i < 10 ? 2 : 3) <= room(i));
  if (v < 0) throw new Error("too long for this code");
  // The bits: mode 4 (bytes), how many, the bytes, then padding.
  let bits = "0100" + bytes.length.toString(2).padStart(v < 10 ? 8 : 16, "0") + bytes.map((b) => b.toString(2).padStart(8, "0")).join("");
  bits += "0".repeat(Math.min(4, room(v) * 8 - bits.length));
  bits += "0".repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < room(v); i++) data.push(i % 2 ? 17 : 236);
  // In blocks, the longer ones last, then one byte of each in turn.
  const short = Math.floor(room(v) / BLOCKS[v]), longs = room(v) % BLOCKS[v], blocks = [];
  for (let i = 0, at = 0; i < BLOCKS[v]; i++) { const n = short + (i >= BLOCKS[v] - longs ? 1 : 0); blocks.push(data.slice(at, at + n)); at += n; }
  const checks = blocks.map((b) => check(b, EC[v])), out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < EC[v]; i++) for (const c of checks) out.push(c[i]);
  // The fixed parts. null: free for data.
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => Array(n).fill(null));
  const square = (r0, c0, size, dark) => { for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (m[r0 + r]?.[c0 + c] !== undefined) m[r0 + r][c0 + c] = dark(Math.max(Math.abs(r - (size - 1) / 2), Math.abs(c - (size - 1) / 2))); };
  for (const [r, c] of [[-1, -1], [-1, n - 8], [n - 8, -1]]) square(r, c, 9, (d) => d < 2 || d === 3);
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (m[r][c] === null) square(r - 2, c - 2, 5, (d) => d !== 1);
  for (let i = 8; i < n - 8; i++) { m[6][i] ??= i % 2 === 0; m[i][6] ??= i % 2 === 0; }
  const format = (mask, set) => { // level M is 00
    const f = bch(mask, 0x537, 10) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = Boolean((f >> i) & 1);
      set(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, on);
      set(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, on);
    }
    set(n - 8, 8, true);
  };
  format(0, (r, c) => { m[r][c] = false; });
  if (v >= 7) { const f = bch(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const on = Boolean((f >> i) & 1), a = Math.floor(i / 3), b = n - 11 + (i % 3); m[a][b] = on; m[b][a] = on; } }
  const stream = out.map((b) => b.toString(2).padStart(8, "0")).join("");
  const free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) { const r = up ? n - 1 - i : i; if (m[r][c] === null) free.push([r, c]); }
  }
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const g = m.map((row) => [...row]);
    free.forEach(([r, c], i) => { g[r][c] = (stream[i] === "1") !== (MASKS[mask](r, c) === 0); });
    format(mask, (r, c, on) => { g[r][c] = on; });
    const p = penalty(g);
    if (!best || p < best.p) best = { p, g };
  }
  return best.g;
}
