// A full picture of a terminal, as herdr-core sends it to someone who has just begun to watch, read into rows with their
// colours and the cursor. Pure: bytes in, a picture out, or null when it isn't whole or holds a sign this file doesn't
// know. A picture that was only nearly read would put words where they don't stand.
//
// What's before the picture (another one that broke off) and behind it (the program's reports, live output) doesn't count.

const BEGIN = Buffer.from("\x18\x1b[!p", "latin1"), END = Buffer.from("\x1b[?9001", "latin1");
const PLAIN = Object.freeze({ dim: false, bold: false, inverse: false, fg: null, bg: null });

// How many columns a sign takes: 0, 1 or 2, as a terminal counts them.
const NONE = /^[\p{Mn}\p{Me}\p{Cf}]$/u, WIDE = /^[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]$/u;
export const widthOf = (c) => (c < "\u0300" ? 1 : NONE.test(c) ? 0 : c >= "\u1100" && WIDE.test(c) ? 2 : 1);

// The colour behind 38 and 48: "5;12" is a number, "2;r;g;b" a colour of its own. Gives [colour, how many were used].
const colour = (p, i) => (p[i] === 5 ? [p[i + 1] ?? 0, 2] : p[i] === 2 ? [`#${[1, 2, 3].map((k) => (p[i + k] ?? 0).toString(16).padStart(2, "0")).join("")}`, 4] : [null, 0]);
function styled(was, args) {
  const s = { ...was }, p = args.replaceAll(":", ";").split(";").map(Number);
  for (let i = 0; i < p.length; i++) {
    const n = p[i];
    if (n === 0) Object.assign(s, PLAIN);
    else if (n === 1) s.bold = true;
    else if (n === 2) s.dim = true;
    else if (n === 22) s.bold = s.dim = false;
    else if (n === 7) s.inverse = true;
    else if (n === 27) s.inverse = false;
    else if (n >= 30 && n <= 37) s.fg = n - 30;
    else if (n >= 90 && n <= 97) s.fg = n - 82;
    else if (n >= 40 && n <= 47) s.bg = n - 40;
    else if (n >= 100 && n <= 107) s.bg = n - 92;
    else if (n === 39) s.fg = null;
    else if (n === 49) s.bg = null;
    else if (n === 38 || n === 48 || n === 58) { const [c, used] = colour(p, i + 1); if (n === 38) s.fg = c; if (n === 48) s.bg = c; i += used; }
  }
  return s;
}

// bytes: from the stream. size: [columns, rows] of the terminal.
// { cols, rows: [text without the blanks at its end], cursor: { row, col, shown } or null, at(row, col): how that cell looks,
// drawn(row): how many columns of it were written, blanks too }
export function readPicture(bytes, [cols, height]) {
  const from = bytes.lastIndexOf(BEGIN), to = from < 0 ? -1 : bytes.indexOf(END, from);
  if (to < 0) return null;
  const s = bytes.toString("utf8", from + 1, to);
  let cells, looks, row, col, look = PLAIN, shown = true, lastly = false, drawing = false, atHome = true;
  const blank = () => { cells = Array.from({ length: height }, () => []); looks = Array.from({ length: height }, () => []); };
  const down = () => { if (row < height - 1) row++; else { cells.push([]); looks.push([]); cells.shift(); looks.shift(); } };
  blank(); row = col = 0;
  // What an escape sequence is: CSI, a title or another string, or one letter behind ESC.
  const SIGN = /\x1b\[([<=>?]?)([\d;:]*)([ !"$']?)([@-~])|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b([()*+])(.)|\x1b([ -/]?[0-~])/uy;
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === "\x1b") {
      SIGN.lastIndex = i;
      const m = SIGN.exec(s);
      if (!m) return null;
      i = SIGN.lastIndex;
      const [, mark, args, between, kind, set, which, one] = m;
      if (set) { if (set === "(") drawing = which !== "B"; continue; }
      if (one) { if (!"H78=>".includes(one) && one !== "\\" && !/^[no|}~]$/.test(one)) return null; continue; }
      if (!kind) continue;                                    // a title, a link, a folder
      if (between) { if (between === "!" && kind === "p") { look = PLAIN; shown = true; drawing = false; atHome = true; } continue; }
      const [a = 0, b = 0] = args.split(";").map(Number);
      if (mark === "?") {
        if (kind === "h" || kind === "l") for (const n of args.split(";")) {
          if (n === "25") shown = kind === "h";
          if (n === "6") atHome = kind === "l";               // rows counted from the scrolling part: the cursor's place isn't known
          if (n === "47" || n === "1047" || n === "1049") { blank(); row = col = 0; lastly = false; }
        }
        continue;
      }
      if (mark) continue;                                     // the keyboard's formats
      if (kind === "m") look = styled(look, args);
      else if (kind === "H" || kind === "f") { row = Math.min(height, a || 1) - 1; col = Math.min(cols, b || 1) - 1; lastly = false; }
      else if (kind === "G") { col = Math.min(cols, a || 1) - 1; lastly = false; }
      else if (kind === "J" && a === 2) blank();
      else if (!"ghlrsuqt".includes(kind)) return null;       // tabs, modes, margins and the cursor's shape draw nothing
      continue;
    }
    if (c === "\r") { col = 0; lastly = false; i++; continue; }
    if (c === "\n") { down(); lastly = false; i++; continue; }
    if (c < " " || c === "\x7f") { if (c === "\x18" || c === "\x00") { i++; continue; } return null; }
    if (drawing) return null;                                 // letters that stand for lines
    const ch = c >= "\ud800" && c <= "\udbff" ? s.slice(i, i + 2) : c, w = widthOf(ch);
    i += ch.length;
    if (w === 0) { const k = lastly ? col : col - 1; if (k >= 0 && cells[row][k] !== undefined) cells[row][k] += ch; continue; }
    if (lastly || col + w > cols) { down(); col = 0; lastly = false; }
    cells[row][col] = ch; looks[row][col] = look;
    if (w === 2) { cells[row][col + 1] = ""; looks[row][col + 1] = look; }
    if (col + w >= cols) { col = cols - 1; lastly = true; } else col += w;
  }
  return {
    cols,
    rows: cells.map((r) => { let t = ""; for (let k = 0; k < r.length; k++) t += r[k] ?? " "; return t.trimEnd(); }),
    cursor: atHome ? { row, col, shown } : null,
    at: (r, k) => looks[r]?.[k] ?? PLAIN,
    drawn: (r) => cells[r]?.length ?? 0,
  };
}
