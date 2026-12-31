// A change as git writes it, taken apart into rows and handed out in parts: of a file on this computer (onechange.js) and of a pull
// request's (prs.js), so a phone draws both the same way.

const ROWS = 400, BYTES = 64 * 1024; // a part of a change
export const WIDE = 2000;            // of a row: what its part has of it

const no = (word) => Object.assign(new Error(word), { word });
export const bytesOf = (s) => Buffer.byteLength(JSON.stringify(s));
export const within = (v, least, most, other) => (Number.isFinite(v) ? Math.min(most, Math.max(least, Math.trunc(v))) : other);

// --- git's rows ---

const PLACE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

// git diff's output for one file: { binary, body, rows, pieces, add, del }. A row is its sign and its text; a piece is
// [old number, new number, how many rows]. body: the bytes the rows were made from.
export function takeApart(out) {
  const at = out.indexOf("\n@@ "), rows = [], pieces = [];
  if (at < 0) return { binary: /^(Binary files |GIT binary patch)/m.test(out.toString("latin1")), body: Buffer.alloc(0), rows, pieces, add: 0, del: 0 };
  const body = out.subarray(at + 1), lines = body.toString("utf8").split("\n");
  if (lines.at(-1) === "") lines.pop(); // git's own last line break
  let add = 0, del = 0;
  for (let i = 0; i < lines.length;) {
    const m = PLACE.exec(lines[i++]);
    if (!m) throw no("failed");
    let old = Number(m[2] ?? 1), now = Number(m[4] ?? 1);
    const first = rows.length;
    while (i < lines.length && (old > 0 || now > 0 || lines[i][0] === "\\")) {
      const row = lines[i++] || " "; // diff.suppressBlankEmpty leaves the sign of an empty line out
      if (row[0] === "+") { now--; add++; } else if (row[0] === "-") { old--; del++; } else if (row[0] === " ") { old--; now--; } else if (row[0] !== "\\") throw no("failed");
      rows.push(row);
    }
    if (old || now) throw no("failed"); // cut off
    pieces.push([Number(m[1]), Number(m[3]), rows.length - first]);
  }
  return { binary: false, body, rows, pieces, add, del };
}

// fn(row, its number, old number, new number) for the rows from up to and without upto: the numbers they have or would have.
export function each({ rows, pieces }, from, upto, fn) {
  let first = 0;
  for (const [o, n, many] of pieces) {
    if (first >= upto) return;
    if (first + many > from) {
      let old = o, now = n;
      for (let i = first; i < first + many && i < upto; i++) {
        const sign = rows[i][0];
        if (i >= from) fn(rows[i], i, old, now);
        if (sign !== "+" && sign !== "\\") old++;
        if (sign !== "-" && sign !== "\\") now++;
      }
    }
    first += many;
  }
}

// --- parts ---

// The first signs of a text, never half of one that's made of two.
export function head(text, most) {
  if (text.length <= most) return text;
  const c = text.charCodeAt(most - 1);
  return text.slice(0, c >= 0xd800 && c <= 0xdbff ? most - 1 : most);
}
const shown = (row) => (row.length > WIDE + 1 ? row[0] + head(row.slice(1, WIDE + 2), WIDE) : row);

// The part of a change that begins at from; or, when it goes backwards, the one that ends at upto.
export function partOf(change, { from = 0, upto = null, most = ROWS }) {
  const all = change.rows.length, back = upto !== null;
  let a = within(from, 0, all, 0), b = back ? within(upto, a, all, all) : a, bytes = 0;
  const text = [], long = [], limit = within(most, 1, ROWS, ROWS), low = a;
  if (back) a = b;
  while (text.length < limit && (back ? a > low : b < all)) {
    const i = back ? a - 1 : b, row = shown(change.rows[i]);
    bytes += bytesOf(row);
    if (bytes > BYTES && text.length) break;
    text.push(row);
    if (change.rows[i].length > WIDE + 1) long.push([i, change.rows[i].length - 1]);
    if (back) a--; else b++;
  }
  if (back) { text.reverse(); long.reverse(); }
  const pieces = [];
  let first = 0;
  for (const [o, n, many] of change.pieces) {
    const x = Math.max(first, a), y = Math.min(first + many, b);
    if (x < y) {
      if (x === first) pieces.push([o, n, y - x]);
      else each(change, x, x + 1, (_row, _i, old, now) => pieces.push([old, now, y - x])); // it goes on: with its next numbers
    }
    first += many;
  }
  return { from: a, upto: b, text: text.join("\n"), pieces, ...(long.length && { long }) };
}
