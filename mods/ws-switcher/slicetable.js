// slicetable.js: a spec card's `## Slices` table, read and written (ADR: a spec is one board card, its slices are
// rows inside it). herdr-ws-spec writes it (spec cards, spec start, spec done); the board (ws-board) and Specs
// (ws-specs) read it. No imports, so `node` can test it, and so each mod holds a byte copy: ws-switcher's is the
// first, ws-board and ws-specs hold copies the sync script checks. Change every copy together.
//
// The table, in the card's body (after its front matter), under `## Slices`:
//
//   | Slice | Title | Repo | Status | Branch | PR | Terminal | Started |
//   |---|---|---|---|---|---|---|---|
//   | S1 | Gift schema | api | doing | feat/gift-subscriptions | | t2a | 2026-12-04 |
//
// - Read by each column's header name (any case), so columns put in another order, columns added by hand and
//   blank cells are read the same. A row with no Slice cell is skipped. A status the board doesn't have reads as
//   its first column (rowColumn), as the board draws a card with one.
// - Written cell by cell: a row's other cells, its pipes' spacing and the table's extra columns stay. A column
//   the table lacks is added at its right end when a value is written into it. A cell's `|` is written `\|`.
// - The section is the first `## Slices` heading (words may follow it after a space: `## Slices (from the spec)`, not
//   `## Slices-old`), and its table the
//   first one in the section, past any lines of text above it (never one in a code fence).

export const SLICE_ROW_COLUMNS = ["Slice", "Title", "Repo", "Status", "Branch", "PR", "Terminal", "Started"];
// A row's keys, in the columns' order: { slice, title, repo, status, branch, pr, terminal, started }.
export const ROW_KEYS = SLICE_ROW_COLUMNS.map((c) => c.toLowerCase());

const low = (s) => String(s ?? "").trim().toLowerCase();

// A row's cells, without the outer pipes (an escaped `\|` stays in its cell).
export function rowCells(line) {
  let r = String(line ?? "").trim();
  if (r.startsWith("|")) r = r.slice(1);
  if (r.endsWith("|") && !r.endsWith("\\|")) r = r.slice(0, -1);
  return r.split(/(?<!\\)\|/).map((c) => c.trim());
}
// A cell's text as written and as read: `\|` is a pipe, line breaks are spaces; backticks and a link's target go
// when read.
const cellOut = (v) => String(v ?? "").replace(/\r?\n/g, " ").replace(/(?<!\\)\|/g, "\\|").trim();
const cellIn = (c) => String(c ?? "").replace(/\\\|/g, "|").replace(/`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
const isRule = (cells) => cells.length > 0 && cells.every((c) => /^:?-*:?$/.test(c)) && cells.some((c) => c.includes("-"));

// A card's text by lines (each with its \r, when it has one), and where its `## ` headings stand (at: their indexes): below the front matter,
// and none in a code fence. open: the line that opened a fence nothing closes, or null.
export function headingsOf(text) {
  const lines = String(text ?? "").split("\n"), at = [];
  // The body starts after the front matter, when there is one.
  let from = 0, open = null;
  if (/^---[ \t]*\r?$/.test(lines[0] ?? "")) {
    const close = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
    if (close > 0) from = close + 1;
  }
  for (let i = from; i < lines.length; i++) {
    const l = lines[i].replace(/\r$/, "");
    if (/^\s*(```|~~~)/.test(l)) open = open === null ? l : null;
    else if (open === null && /^##\s+/.test(l)) at.push(i);
  }
  return { lines, at, open };
}

// The heading of a card's slices, and the one its slices go before when nothing else says where.
export const isSlices = (line) => /^##\s+slices(\s|$)/i.test(line.trim());
export const isNotes = (line) => /^##\s+notes\s*#*\s*$/i.test(line.replace(/\r$/, "").trim());

// Where the table is in a card's text: { lines, header (lowercased names), col ({ key: index }), head (the header
// line's index), rule (the separator's, or -1), rows: [index of each row line], end (the line after the table),
// section (the heading's index), next (the next heading's index, or the text's end) }, or null with no
// `## Slices` heading. A heading with no table under it gives head -1.
function locate(text) {
  const { lines, at } = headingsOf(text), n = at.findIndex((i) => isSlices(lines[i]));
  const section = at[n] ?? -1, next = at[n + 1] ?? lines.length;
  if (section < 0) return null;
  // The section's first table, past lines of text and code fences.
  let head = -1, inFence = false;
  for (let i = section + 1; i < next; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; continue; }
    if (!inFence && /^\s*\|/.test(lines[i])) { head = i; break; }
  }
  if (head < 0) return { lines, header: [], col: {}, head: -1, rule: -1, rows: [], end: section + 1, section, next };
  const header = rowCells(lines[head].replace(/\r$/, "")).map((c) => low(cellIn(c)));
  const col = {};
  header.forEach((h, i) => { if (ROW_KEYS.includes(h) && col[h] === undefined) col[h] = i; });
  let rule = -1;
  const rows = [];
  let i = head + 1;
  for (; i < next && /^\s*\|/.test(lines[i]); i++) {
    if (rule < 0 && !rows.length && isRule(rowCells(lines[i].replace(/\r$/, "")))) { rule = i; continue; }
    rows.push(i);
  }
  return { lines, header, col, head, rule, rows, end: i, section, next };
}

// The table's rows: [{ slice, title, repo, status, branch, pr, terminal, started }] (every value a string, ""
// for a blank or missing cell; slice upper-cased, status lower-cased), or null when the card has no `## Slices`
// table. A table with no Slice column reads as no rows.
export function sliceRows(text) {
  const t = locate(text);
  if (!t || t.head < 0) return null;
  if (t.col.slice === undefined) return [];
  const out = [];
  const seen = new Set();
  for (const i of t.rows) {
    const cells = rowCells(t.lines[i].replace(/\r$/, ""));
    const row = {};
    for (const k of ROW_KEYS) row[k] = t.col[k] === undefined ? "" : cellIn(cells[t.col[k]]);
    row.slice = row.slice.toUpperCase();
    row.status = row.status.toLowerCase();
    // A row with no slice id, or a slice's second row: not read (the first one counts).
    if (!row.slice || seen.has(row.slice)) continue;
    seen.add(row.slice);
    out.push(row);
  }
  return out;
}

// The column a row is in: its status when the board has that column, else the board's first column.
export function rowColumn(row, columns) {
  const cols = (columns ?? []).map(low);
  const s = low(row?.status);
  return cols.includes(s) ? s : cols[0] ?? "";
}

// The card's text with its Slices table written: `set` { S1: { status: "doing", branch: "feat/x", … } } changes
// those rows' cells (a key whose value is null or undefined is left alone; "" empties the cell), and `add` [{ slice,
// title, … }] appends rows for slices the table hasn't (one it has already is left as it is). With no table, a
// `## Slices` section is made with the columns above, before `## Notes` when the card has one, else at its end.
// Every other line, and each line's ending, stays as it was. { text, wrote: [slice ids set], added: [slice ids] }.
export function withSliceRows(text, { set = {}, add = [] } = {}) {
  const s = String(text ?? "");
  const nl = /\r\n/.test(s) ? "\r\n" : "\n";
  let t = locate(s);
  const wrote = [], added = [];
  const want = Object.fromEntries(Object.entries(set ?? {}).map(([k, v]) => [String(k).trim().toUpperCase(), v ?? {}]));
  const toAdd = (Array.isArray(add) ? add : []).filter((r) => r && String(r.slice ?? "").trim());
  if (!t || t.head < 0) {
    if (!toAdd.length) return { text: s, wrote, added };
    // A new section (or a table under an empty heading): the columns above, then the rows.
    const rule = `|${SLICE_ROW_COLUMNS.map(() => "---").join("|")}|`;
    const table = [`| ${SLICE_ROW_COLUMNS.join(" | ")} |`, rule];
    const ids = new Set();
    for (const r of toAdd) {
      const id = String(r.slice).trim().toUpperCase();
      if (ids.has(id)) continue;
      ids.add(id);
      const v = { ...r, ...(want[id] ?? {}), slice: id };
      table.push(`| ${ROW_KEYS.map((k) => cellOut(v[k])).join(" | ")} |`.replace(/ {2}\|/g, " |"));
      added.push(id);
    }
    const lines = s.split("\n");
    if (t) {
      // Under the heading that's there: right after it, with a blank line on each side.
      lines.splice(t.section + 1, 0, "", ...table, ...(lines[t.section + 1]?.trim() ? [""] : []));
      return { text: lines.join("\n").replace(/\r?\n/g, nl), wrote, added };
    }
    const block = ["## Slices", "", ...table, ""];
    const notes = lines.findIndex(isNotes);
    if (notes >= 0) {
      lines.splice(notes, 0, ...block);
      return { text: lines.map((l) => l.replace(/\r$/, "")).join(nl), wrote, added };
    }
    const body = s.replace(/(\r?\n)*$/, "");
    return { text: `${body}${nl}${nl}${block.join(nl)}`, wrote, added };
  }
  const lines = t.lines;
  // A column the table lacks, added at its right end, when a value is about to be written into it.
  const need = new Set();
  for (const v of Object.values(want)) for (const [k, x] of Object.entries(v)) if (x != null && ROW_KEYS.includes(k) && t.col[k] === undefined) need.add(k);
  for (const r of toAdd) for (const k of ROW_KEYS) if (r[k] != null && String(r[k]).trim() && t.col[k] === undefined) need.add(k);
  if (need.has("slice")) return { text: s, wrote, added }; // no Slice column: no row can be told apart
  if (need.size) {
    const names = SLICE_ROW_COLUMNS.filter((c) => need.has(c.toLowerCase()));
    const grow = (i, cells) => {
      const raw = lines[i];
      const cr = raw.endsWith("\r") ? "\r" : "";
      const l = (cr ? raw.slice(0, -1) : raw).replace(/\s+$/, "");
      const closed = /(?<!\\)\|$/.test(l);
      lines[i] = `${closed ? l : `${l} |`} ${cells.join(" | ")} |${cr}`;
    };
    grow(t.head, names);
    if (t.rule >= 0) {
      const raw = lines[t.rule];
      const cr = raw.endsWith("\r") ? "\r" : "";
      const l = (cr ? raw.slice(0, -1) : raw).replace(/\s+$/, "");
      lines[t.rule] = `${/\|$/.test(l) ? l : `${l}|`}${names.map(() => "---|").join("")}${cr}`;
    }
    for (const i of t.rows) grow(i, names.map(() => ""));
    t = locate(lines.join("\n"));
  }
  const L = t.lines;
  const seen = new Set();
  for (const i of t.rows) {
    const raw = L[i];
    const cr = raw.endsWith("\r") ? "\r" : "";
    const l = cr ? raw.slice(0, -1) : raw;
    const cells = rowCells(l);
    const id = cellIn(cells[t.col.slice]).toUpperCase();
    if (!id) continue;
    const first = !seen.has(id);
    seen.add(id);
    const v = want[id];
    if (!v || !first) continue;
    // The row's own pipes kept: only the cells written change.
    const parts = l.split(/(?<!\\)\|/);
    const lead = /^\s*\|/.test(l) ? 1 : 0;
    // What follows the closing pipe (usually nothing), kept apart while short rows get their missing cells.
    const closed = /(?<!\\)\|\s*$/.test(l);
    const tail = closed ? parts.pop() : null;
    let changed = false;
    for (const [k, x] of Object.entries(v)) {
      if (x == null || !ROW_KEYS.includes(k) || k === "slice") continue;
      const at = lead + t.col[k];
      while (parts.length <= at) parts.push(" ");
      const next = ` ${cellOut(x)} `.replace(/^ {2}$/, " ");
      if (parts[at].trim() === cellOut(x)) continue;
      parts[at] = next;
      changed = true;
    }
    if (closed) parts.push(tail);
    if (changed) { L[i] = parts.join("|") + cr; wrote.push(id); }
  }
  // New rows after the last one, each cell in the table's own order (its extra columns blank).
  const rowsNew = [];
  for (const r of toAdd) {
    const id = String(r.slice).trim().toUpperCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const v = { ...r, ...(want[id] ?? {}), slice: id };
    const cells = t.header.map((h, i) => (t.col[h] === i ? cellOut(v[h]) : ""));
    rowsNew.push(`| ${cells.join(" | ")} |`.replace(/ {2}\|/g, " |") + (nl === "\r\n" ? "\r" : ""));
    added.push(id);
  }
  if (rowsNew.length) {
    // The table ends the text with no line ending after it: its last line gets one, and the last new row goes without.
    if (t.end === L.length) {
      if (nl === "\r\n" && !L[t.end - 1].endsWith("\r")) L[t.end - 1] += "\r";
      rowsNew[rowsNew.length - 1] = rowsNew[rowsNew.length - 1].replace(/\r$/, "");
    }
    L.splice(t.end, 0, ...rowsNew);
  }
  return { text: L.join("\n"), wrote, added };
}

// Every row before the board's last column set to it: the card was moved to the last column (Done), which closes
// the spec and its slices (the board, the pull request watch's merge). The rows already there, or past it, stay.
// { text, wrote }.
export function rowsDone(text, columns) {
  const cols = (columns ?? []).map(low);
  const last = cols[cols.length - 1];
  const rows = sliceRows(text);
  if (!last || !rows?.length) return { text: String(text ?? ""), wrote: [] };
  const set = {};
  for (const r of rows) if (rowColumn(r, cols) !== last) set[r.slice] = { status: last };
  const w = withSliceRows(text, { set });
  return { text: w.text, wrote: w.wrote };
}

// Why the table can't hold rows: "slice" when the card has a `## Slices` table with no Slice column (no row can be told
// apart, so nothing is written to it), else null.
export function sliceTableProblem(text) {
  const t = locate(text);
  return t && t.head >= 0 && t.col.slice === undefined ? "slice" : null;
}

// The `## Slices` section as written (its heading to the line before the next heading, line ends as \n, blank lines
// at its end left off), or null with none.
export function slicesSection(text) {
  const t = locate(text);
  if (!t) return null;
  return t.lines.slice(t.section, t.next).map((l) => l.replace(/\r$/, "")).join("\n").replace(/\s+$/, "");
}

// The text with its `## Slices` section put back as `section` (slicesSection's), or taken out with null; a text with
// no section gets it before `## Notes`, else at its end. The rest stays as it was.
export function withSlicesSection(text, section) {
  const s = String(text ?? "");
  const nl = /\r\n/.test(s) ? "\r\n" : "\n";
  const t = locate(s);
  const block = section == null ? [] : [...String(section).split("\n"), ""];
  if (t) {
    const lines = t.lines;
    // A section that ran to the end of the text: its block's last, empty line ends the text, with no \r after it.
    const toEnd = t.next === lines.length;
    lines.splice(t.section, t.next - t.section, ...block.map((l, i) => l + (nl === "\r\n" && !(toEnd && i === block.length - 1) ? "\r" : "")));
    return lines.join("\n");
  }
  if (section == null) return s;
  const lines = s.split("\n");
  const notes = lines.findIndex(isNotes);
  if (notes >= 0) { lines.splice(notes, 0, ...block.map((l) => l + (nl === "\r\n" ? "\r" : ""))); return lines.join("\n"); }
  return `${s.replace(/(\r?\n)*$/, "")}${nl}${nl}${block.join(nl)}`;
}

// A pull request merged (the pull request watch, prs.js): its rows to the board's last column. Only the pull request's
// rows (rowOfPr: its PR cell names it, or its branch in its repo) that sit in the finish column or later: a row of it
// still before it, or a slice never built (no Branch), stays. board: { columns, finish }. home: the card's folder:
// (a blank Repo cell's repo in a table naming several: rowRepo).
// { rows (the card has a table), text, wrote: [slice ids], allDone (every row in the last column now) }.
export function rowsMerged(text, { branch, repo = null, pr = null, home = "" } = {}, board = {}) {
  const cols = (board.columns ?? []).map(low);
  const last = cols[cols.length - 1];
  const fin = cols.includes(low(board.finish)) ? cols.indexOf(low(board.finish)) : cols.length - 1;
  const rows = sliceRows(text);
  if (!rows?.length || !last) return { rows: false, text: String(text ?? ""), wrote: [], allDone: false };
  const ours = (r) => rowOfPr(r, rows, { repo, branch, pr, home });
  const set = {};
  for (const r of rows) if (ours(r) && cols.indexOf(rowColumn(r, cols)) >= fin && rowColumn(r, cols) !== last) set[r.slice] = { status: last };
  const w = withSliceRows(text, { set });
  const after = sliceRows(w.text) ?? [];
  return { rows: true, text: w.text, wrote: w.wrote, allDone: after.every((r) => rowColumn(r, cols) === last) };
}

// The person's It doesn't on a slice: its row back to the board's start column when it is in the finish column or
// later (never further back), as the card goes. board: { columns, start, finish }. { text, to (the column, or null) }.
export function rowBack(text, slice, board = {}) {
  const cols = (board.columns ?? []).map(low);
  const r = (sliceRows(text) ?? []).find((x) => x.slice === String(slice ?? "").trim().toUpperCase());
  if (!r) return { text: String(text ?? ""), to: null };
  const at = cols.indexOf(rowColumn(r, cols)), st = cols.indexOf(low(board.start)), fin = cols.indexOf(low(board.finish));
  if (st < 0 || fin < 0 || !(at > st && at >= fin)) return { text: String(text ?? ""), to: null };
  return { text: withSliceRows(text, { set: { [r.slice]: { status: cols[st] } } }).text, to: cols[st] };
}

// Whether a row's terminal can be the agent that started it: made on or before the row's Started day (local), so an
// address handed to another terminal on a later day isn't taken for it. Unknown (no Started date, or no created time
// for the terminal) counts as yes.
export function terminalFits(started, createdMs) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(started ?? "").trim());
  const c = Number(createdMs);
  if (!m || !Number.isFinite(c) || c <= 0) return true;
  return c < new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime();
}

// --- A spec card's pull requests (the pull request watch, prs.js; herdr-ws-spec reads what it learnt) ---
//
// One rule for which rows a pull request is (rowOfPr): the rows whose PR cell names it, and the rows on its branch in
// its repo. The watch follows one pull request per unique (repo, branch) the rows name (prUnits), writes the link it
// finds into those rows' blank PR cells (withPrCells), and a merge closes only those rows (rowsMerged).

// A PR cell or a pr: line in one form to compare: "owner/repo#12" (lower case) for a GitHub link, "#12" for a number
// (or "" for neither).
export function prRef(v) {
  const s = String(v ?? "").trim();
  const m = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/i.exec(s);
  if (m) return `${m[1].toLowerCase()}#${Number(m[2])}`;
  const n = /^#?(\d+)$/.exec(s);
  return n ? `#${Number(n[1])}` : "";
}
// Two PR cells name one pull request: the same link, or a bare number and the link's number (rowOfPr also asks for the
// same repo then).
export function samePr(a, b) {
  const x = prRef(a), y = prRef(b);
  if (!x || !y) return false;
  return x === y || ((x.startsWith("#") || y.startsWith("#")) && x.slice(x.lastIndexOf("#")) === y.slice(y.lastIndexOf("#")));
}

// The card's folder as a folder's name (its folder: line's last part), or "".
const homeName = (folder) => String(folder ?? "").trim().replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
// The repos the rows name, one each (any case).
const namedRepos = (rows) => [...new Map((rows ?? []).map((r) => String(r?.repo ?? "").trim()).filter(Boolean).map((r) => [low(r), r])).values()];

// The repo a row is in: its Repo cell, else the rows' one repo when they name only one, else (a blank cell in a table
// naming several) the card's folder (home: its folder: line), else "" (nothing names it).
export function rowRepo(row, rows, home = "") {
  const own = String(row?.repo ?? "").trim();
  if (own) return own;
  const named = namedRepos(rows);
  if (named.length === 1) return named[0];
  return named.length > 1 ? homeName(home) : "";
}

// Whether a row is a pull request's: { repo (a folder's name; null or "" for any), branch, pr (its link or number),
// home (the folder a blank Repo cell stands for: rowRepo) }. Its PR cell names that pull request (a bare number on
// either side: in the same repo too, when both are known), or its Branch is the branch and its repo is that repo, a
// repo neither side names matching any. The watch and herdr-ws-spec give home as the card's folder:, else the
// workspace's root (where the watch reads such a row's branch), so in a table naming several repos every row has one.
export function rowOfPr(row, rows, { repo = null, branch = null, pr = null, home = "" } = {}) {
  const r = low(rowRepo(row, rows, home)), want = low(repo);
  const sameRepo = !r || !want || r === want;
  if (pr && row?.pr && samePr(row.pr, pr) && (sameRepo || !(prRef(row.pr).startsWith("#") || prRef(pr).startsWith("#")))) return true;
  if (!low(branch) || low(row?.branch) !== low(branch)) return false;
  return sameRepo;
}

// What the pull request watch follows for a card: [{ key, repo, branch, pr, slices, main, multi }].
//   card: { file, pr, branch, folder, rows } (rows: sliceRows's, or null; folder: its folder: line, a blank Repo
//   cell's repo in a table naming several, rowRepo).
// - A card with no rows: its pr: and branch:, keyed by its file (nothing when it has neither), as before.
// - A spec card: one per unique (repo, branch) its rows name, and one per PR a row names with no Branch; a unit's PR is
//   the first PR cell of its rows. The card's own pr: and branch: are the unit whose PR is its pr:, else the first on
//   its branch: (in its folder's repo first), and give that unit their PR when its rows name none; matching none, they
//   are one more unit, in the card's folder (repo null).
// - main: the unit keyed by the card's file (the card's own, else the first), so a card with one pull request is
//   followed and remembered as before, and the one that keeps the card's pr: and branch: while one repo is named. The
//   others are keyed "<file>#<repo>|<branch>" (or "<file>#<owner/repo#N>" for a link, "<file>#<repo>|#N" for a bare
//   number: two repos' #7 are two pull requests).
// - repo: a folder's name in the workspace, or null (the card's folder). multi: the rows name more than one repo.
export function prUnits(card) {
  const file = String(card?.file ?? "");
  const pr = String(card?.pr ?? "").trim(), branch = String(card?.branch ?? "").trim();
  const rows = Array.isArray(card?.rows) ? card.rows : [];
  const multi = namedRepos(rows).length > 1;
  const home = low(homeName(card?.folder));
  const units = [];
  for (const r of rows) {
    const b = String(r?.branch ?? "").trim(), p = String(r?.pr ?? "").trim();
    if (!b && !prRef(p)) continue;
    const repo = rowRepo(r, rows, card?.folder) || null;
    const id = b ? `${low(repo)}|${low(b)}` : prRef(p).startsWith("#") ? `${low(repo)}|${prRef(p)}` : prRef(p);
    let u = units.find((x) => x.id === id);
    if (!u) units.push((u = { id, repo, branch: b || null, pr: null, slices: [], own: false }));
    if (!u.pr && prRef(p)) u.pr = p;
    u.slices.push(r.slice);
  }
  if (pr || branch) {
    const onBranch = (u) => Boolean(branch) && low(u.branch) === low(branch);
    const byPr = prRef(pr) ? units.filter((u) => u.pr && samePr(u.pr, pr)) : [];
    const own = (byPr.find((u) => home && low(u.repo) === home) ?? byPr[0] ?? null)
      ?? units.find((u) => onBranch(u) && home && low(u.repo) === home) ?? units.find(onBranch) ?? null;
    if (own) { own.own = true; if (!own.pr && pr) own.pr = pr; }
    else units.unshift({ id: "", repo: null, branch: branch || null, pr: pr || null, slices: [], own: true });
  }
  const main = units.find((u) => u.own) ?? units[0];
  return units.map((u) => ({ key: u === main ? file : `${file}#${u.id}`, repo: u.repo, branch: u.branch, pr: u.pr, slices: u.slices, main: u === main, multi }));
}

// The card's text with a pull request's link written into its rows' blank PR cells (rowOfPr's rows; a cell that names
// another pull request is left). unit: { repo, branch, pr, home }. board: { columns, finish } for a merged pull
// request's link: only rows in the finish column or later get it (a row still being built on that branch may get a
// pull request of its own). { text, wrote: [slice ids] }.
export function withPrCells(text, unit, url, board = null) {
  const rows = sliceRows(text);
  if (!rows?.length || !prRef(url)) return { text: String(text ?? ""), wrote: [] };
  const cols = (board?.columns ?? []).map(low);
  const fin = cols.includes(low(board?.finish)) ? cols.indexOf(low(board.finish)) : cols.length - 1;
  const done = (r) => !board || cols.indexOf(rowColumn(r, cols)) >= fin;
  const set = {};
  for (const r of rows) if (!r.pr && done(r) && rowOfPr(r, rows, unit ?? {})) set[r.slice] = { pr: url };
  const w = withSliceRows(text, { set });
  return { text: w.text, wrote: w.wrote };
}

// --- A row against GitHub (herdr-ws-spec spec sync, and the pull request watch when it sees a merge) ---
//
// One rule for where a row stands once its pull request is known (syncRow), so sync and the watch can't disagree.
// GitHub's pull request state is the only sign a slice merged (the repo squash-merges, so git can't tell); local git
// only says whether work came after a merge. A pull request as read: { number, url, state ("open" | "merged" |
// "closed"), mergedAt (ISO), head (its head commit), at (its head commit's time, ISO, when read) }.

const prNo = (p) => Number(p?.number) || 0;
// A time's local day, "2026-12-04" ("" when it isn't one).
export function dayOf(iso) {
  const d = new Date(String(iso ?? ""));
  if (!iso || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The other rows of the spec on a row's branch, in its repo: the ones that may account for work after a merge on it
// (syncRow's facts.siblings). home: the card's folder (rowRepo).
export function siblingRows(row, rows, home = "") {
  const branch = low(row?.branch), repo = low(rowRepo(row, rows, home));
  if (!branch) return [];
  return (rows ?? []).filter((s) => s.slice !== row.slice && low(s.branch) === branch && low(rowRepo(s, rows, home)) === repo);
}

// What GitHub says of one row: { pr (the pull request it is judged by, or null), to (the board's last column when the
// row moves there, else null), link (a URL for its blank PR cell, or null), held (why it is left, in words, or null),
// why (that reason's code), merged (the merged pull request a hold-back is about) }. Never a move back.
//   row: sliceRows' row. facts: { named (the pull request its PR cell names, as GitHub has it; null: GitHub hasn't it;
//   undefined: not read), onBranch (its branch's pull requests, any order; undefined: not read), local ({ [head]: {
//   gone (the branch is neither local nor origin/<branch>), missing (that head isn't in the local repo), after (commits
//   on the branch after it) } }), reviewedAt (when its slice's criteria were last answered, ISO), siblings (the spec's
//   other rows on its branch in its repo: siblingRows) }. board: { columns, finish }.
// - No Branch and no PR cell: left, can't tell (why "none"); nothing to say of one in the last column already.
// - The PR cell names a pull request: it is the row's. Else the newest on its branch that wasn't closed without
//   merging (one that was is nobody's), linked into the blank cell when it is open, or merged and the row closes (a merge
//   that doesn't close the row isn't tied to it). A row already in the last column gets the newest merged one linked, never
//   an open one (that is another slice's).
// - Merged, and the row before the last column: to the last column (Done), from Review, Doing or Backlog, unless held
//   back: its Started day is after the merge's day; or its work may not be in the merge: the branch has a newer pull
//   request that wasn't closed, has commits after the merged head (locally or as origin/<branch>), or the head isn't in
//   the local repo to check. A branch that's gone (deleted after the merge) holds nothing back. Those two checks are
//   made for a row found by its branch (blank PR cell) and for a row before the finish column whose cell names the
//   merge; a row in the finish column or later whose cell names it is trusted (its criteria were answered for it), and so
//   is a row whose cell names a merged pull request of another branch. They aren't made when another row of the spec on
//   that branch names a newer pull request of it, or was started after the merge's day (on it too, when this row was
//   started before it): that row accounts for the later work. A newer open pull request that holds a row back is linked
//   into its blank cell only when the row was started on or after the merge's day (the slice that opened it), never into
//   one started before it or with no Started.
// - Closed without merging: left (why "closed"). Open, with the row in the finish column or later and commits after its
//   criteria were answered: left (why "reopened"). Neither moves a row back.
export function syncRow(row, facts = {}, board = {}) {
  const cols = (board.columns ?? []).map(low);
  const lastAt = cols.length - 1;
  const fin = cols.includes(low(board.finish)) ? cols.indexOf(low(board.finish)) : lastAt;
  const at = cols.indexOf(rowColumn(row, cols));
  const cell = prRef(row?.pr), branch = String(row?.branch ?? "").trim();
  const res = (o = {}) => ({ pr: null, to: null, link: null, held: null, why: null, merged: null, ...o });
  if (!cell && !branch) return at === lastAt ? res() : res({ held: "no branch or pull request recorded; can't tell", why: "none" });
  const list = Array.isArray(facts.onBranch) ? [...facts.onBranch].sort((a, b) => prNo(b) - prNo(a)) : null;
  const blank = !cell;
  let pr;
  if (cell) {
    if (facts.named === undefined) return res({ held: `${String(row.pr).trim()} wasn't read`, why: "unread" });
    if (facts.named === null) return res({ held: `${cell.slice(cell.lastIndexOf("#"))} isn't on GitHub`, why: "gone" });
    pr = facts.named;
  } else {
    if (!list) return res({ held: `${branch}'s pull requests weren't read`, why: "unread" });
    pr = list.find((p) => p.state !== "closed") ?? list[0] ?? null;
  }
  if (!pr) return res();
  if (pr.state === "closed") return res({ pr, held: `#${prNo(pr)} was closed without merging`, why: "closed" });
  // Another row of the spec on this branch accounts for what came after a merge: its PR cell names a newer pull request
  // of the branch, or it was started after the merge's day; when this row was started before that day (so its work is in
  // the merge), one started ON the day counts too (a slice begun the day its predecessor merged).
  const sib = Array.isArray(facts.siblings) ? facts.siblings : [];
  const startOf = (x) => { const s = String(x?.started ?? "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
  const accounted = (m) => {
    const day = dayOf(m.mergedAt), mine = startOf(row), early = Boolean(day) && Boolean(mine) && mine < day;
    return sib.some((s) => {
      const st = startOf(s);
      return (Boolean(day) && Boolean(st) && (early ? st >= day : st > day))
        || (list ?? []).some((p) => prNo(p) > prNo(m) && p.state !== "closed" && samePr(s?.pr, p.url));
    });
  };
  let m = pr.state === "merged" ? pr : null, link = null;
  if (!m) {
    // The newest on its branch isn't merged. An older one is: a slice after that merge, or this row's work isn't in it,
    // unless a row that accounts for the newer one is there.
    const older = blank ? list.find((p) => p.state === "merged") : null;
    link = blank && pr.state === "open" && at < lastAt ? pr.url : null;
    if (!older) {
      if (pr.state === "open" && at >= fin && facts.reviewedAt && pr.at && Date.parse(pr.at) > Date.parse(facts.reviewedAt))
        return res({ pr, link, held: `open pull request #${prNo(pr)} has commits after its criteria were answered`, why: "reopened" });
      return res({ pr, link });
    }
    if (at < lastAt && !accounted(older)) {
      // Held by a newer pull request: it is linked only into a row started on or after the merge's day (F2's S3, the one
      // that opened it). A row started before it (S1, S2), or with no Started, has its work in the merge, not in #37.
      const day = dayOf(older.mergedAt), mine = startOf(row);
      const own = Boolean(day) && Boolean(mine) && mine >= day;
      return res({ pr, link: own ? link : null, merged: older, held: `#${prNo(pr)} on ${branch} is newer than #${prNo(older)}`, why: "newer" });
    }
    m = older;
  }
  const no = `#${prNo(m)}`;
  if (at === lastAt) return res({ pr: m, link: blank ? m.url : null });
  const day = dayOf(m.mergedAt);
  const held = (why, words) => res({ pr: m, merged: m, held: words, why });
  const started = String(row?.started ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(started) && day && started > day) return held("started", `started ${started}, after ${no} merged ${day}`);
  // Later work on its branch: for a row found by its branch, and a row before the finish column named by the merge.
  if (blank || (branch && at < fin)) {
    if (!blank && !list) return held("unread", `${branch}'s pull requests weren't read`);
    // A cell naming a pull request that isn't on the row's branch has nothing to check there.
    if (blank || list.some((p) => prNo(p) === prNo(m))) {
      const newer = list.find((p) => prNo(p) > prNo(m) && p.state !== "closed");
      const free = accounted(m);
      if (newer && !free) return held("newer", `#${prNo(newer)} on ${branch} is newer than ${no}`);
      if (!free) {
        const l = facts.local?.[m.head] ?? null;
        if (!l) return held("unchecked", `later commits on ${branch} weren't checked`);
        if (!l.gone && l.missing) return held("missing", `${no}'s head isn't in the local repo, so later commits on ${branch} can't be checked (git fetch)`);
        if (!l.gone && Number(l.after) > 0) return held("after", `${branch} has ${l.after} ${Number(l.after) === 1 ? "commit" : "commits"} after ${no}'s head`);
      }
    }
  }
  return res({ pr: m, to: cols[lastAt], link: blank ? m.url : null });
}

// Every row is in the last column, and every one of these slices (any case) has a row there: the card's Done rule (cardAfter,
// rowsMergedSync), so a slice with no row never lets a card finish.
function inLastColumn(rows, cols, sliceIds) {
  const last = cols.length - 1;
  const colOf = (r) => cols.indexOf(rowColumn(r, cols));
  const ids = (sliceIds ?? []).map((x) => String(x).trim().toUpperCase());
  return rows.every((r) => colOf(r) === last) && ids.every((id) => rows.some((r) => r.slice === id && colOf(r) === last));
}

// A pull request merged, as the pull request watch sees it: its rows (rowOfPr: its PR cell names it, or its branch in
// its repo; a row whose cell names another pull request is that one's) judged by syncRow, rows in Doing or Backlog
// too, so a merge train's or a hand squash's rows close without spec done. Each moves to the last column with the link
// in a blank PR cell; one held back (criterion 4's rules) stays as it is. unit: { repo, branch, pr (its URL), home }.
// merged: the pull request (syncRow's shape). facts: { onBranch, local } read for its branch. board: { columns,
// finish }. sliceIds: the spec's slice ids (herdr-ws-spec reads them from the spec file; null when they can't be read).
// rowsOnly: there is no spec to hold the card to (Specs is off for the workspace, or the card names no spec), so allDone is
// the rows-only rule the watch had before spec sync: every row in the last column, sliceIds ignored.
// { rows (the card has a table), text, moved: [slice ids], held: [{ slice, held, why }], allDone (every slice of the spec has
// a row in the last column, as cardAfter asks; never when sliceIds isn't an array, unless rowsOnly) }.
export function rowsMergedSync(text, unit = {}, merged = null, facts = {}, board = {}, sliceIds = null, rowsOnly = false) {
  const cols = (board.columns ?? []).map(low);
  const rows = sliceRows(text);
  if (!rows?.length || !cols.length || !merged) return { rows: false, text: String(text ?? ""), moved: [], held: [], allDone: false };
  const set = {}, moved = [], held = [];
  for (const r of rows) {
    if (!rowOfPr(r, rows, unit)) continue;
    const named = prRef(r.pr) ? samePr(r.pr, unit.pr ?? merged.url) : false;
    if (prRef(r.pr) && !named) continue;
    // A row whose cell names the merge but sits on another branch isn't judged by this branch's pull requests.
    const onBranch = !named || !low(r.branch) || low(r.branch) === low(unit.branch) ? facts.onBranch : [];
    const v = syncRow(r, { named: named ? merged : undefined, onBranch, local: facts.local, siblings: siblingRows(r, rows, unit.home) }, board);
    if (v.to) { set[r.slice] = { status: v.to, ...(v.link ? { pr: v.link } : {}) }; moved.push(r.slice); }
    else if (v.held && v.why !== "none") held.push({ slice: r.slice, held: v.held, why: v.why });
    else if (v.link && !v.held && rowColumn(r, cols) === cols[cols.length - 1]) set[r.slice] = { pr: v.link }; // closed already: its link
  }
  const w = withSliceRows(text, { set });
  const after = sliceRows(w.text) ?? [];
  const allDone = rowsOnly ? inLastColumn(after, cols, []) : Array.isArray(sliceIds) && sliceIds.length > 0 && inLastColumn(after, cols, sliceIds);
  return { rows: true, text: w.text, moved, held, allDone };
}

// The card's column after its rows changed (spec sync): the last column when every row is there, else the finish
// column when every slice (sliceIds; none given: every row) has a row in it or later and the card sits before it;
// never back. null: it stays.
export function cardAfter(status, rows, board = {}, sliceIds = null) {
  const cols = (board.columns ?? []).map(low);
  const lastAt = cols.length - 1;
  if (!cols.length || !rows?.length) return null;
  const fin = cols.includes(low(board.finish)) ? cols.indexOf(low(board.finish)) : lastAt;
  const at = cols.includes(low(status)) ? cols.indexOf(low(status)) : 0;
  const colOf = (r) => cols.indexOf(rowColumn(r, cols));
  const ids = sliceIds?.length ? sliceIds.map((x) => String(x).toUpperCase()) : rows.map((r) => r.slice);
  const has = (id, from, to) => { const r = rows.find((x) => x.slice === id); return Boolean(r) && colOf(r) >= from && colOf(r) <= to; };
  if (inLastColumn(rows, cols, ids)) return at < lastAt ? cols[lastAt] : null;
  return ids.every((id) => has(id, fin, lastAt)) && at < fin ? cols[fin] : null;
}
