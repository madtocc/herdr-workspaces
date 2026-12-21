#!/usr/bin/env node
// An always-on agent's built-in Markdown source, version 1: the checklist items of one file, read as a snapshot.
// Read-only. Any markdown with task items works:
//
//   ## <project or section>             (## or ###; items before any heading are under "Tasks")
//   - [ ] <text> (due YYYY-MM-DD) (since YYYY-MM-DD)
//   * [x] <text> (closed YYYY-MM-DD, …)
//
// Each item's id is a hash of its text and its (since …) day when it has one, numbered when the same comes again (so
// moving it between sections keeps its id, an old and a new task that read the same stay apart, and no two items share
// an id); an open item is revision 1 and the same item closed (its since kept) is revision 2 of it, so Herdr sees only
// what changed. The cursor is a hash of the file and an offset: an unchanged file gives an empty page at no cost.
// References are the file's path, relative to the source's folder, and its line (a report's link opens it there).
//
//   node markdown-read.mjs <file.md>        (run in the folder the file is in, or above it)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) { process.stderr.write("usage: markdown-read.mjs <file.md> (version 1 input on stdin)\n"); process.exit(2); }
// The file's real path, inside the source's folder's real path, before anything is read (a link can't lead it out).
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !target.startsWith(here + path.sep)) { process.stderr.write("markdown-read: the file must be inside the source's folder\n"); process.exit(2); }
let text;
try { text = fs.readFileSync(target, "utf8"); } catch { process.stderr.write("markdown-read: the file can't be read\n"); process.exit(3); }
const rel = path.relative(here, target).split(path.sep).join("/");
const hash = crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
const [h0, o0] = String(input.cursor ?? "").split(":");
if (h0 === hash && !o0) { process.stdout.write(JSON.stringify({ version: 1, items: [], next: input.cursor, more: false })); process.exit(0); }

const items = [];
let section = "Tasks";
let fenced = false;
const seenText = new Map(); // one count for open and closed items: no two items ever get the same id
text.split(/\r?\n/).forEach((line, i) => {
  if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
  if (fenced) return;
  const head = /^#{2,3}\s+(.+?)\s*#*\s*$/.exec(line);
  if (head) { section = head[1].slice(0, 80); return; }
  const m = /^\s*[-*+] \[( |x|X)\] (.+?)\s*$/.exec(line);
  if (!m) return;
  const closed = m[1] !== " ";
  const words = m[2].replace(/\s*\((due|since|closed)\b[^)]*\)/gi, "").trim();
  if (!words) return;
  const since = /\(since (\d{4}-\d\d-\d\d)\)/i.exec(m[2])?.[1];
  const due = /\(due (\d{4}-\d\d-\d\d)\)/i.exec(m[2])?.[1];
  const closedOn = /\(closed (\d{4}-\d\d-\d\d)/i.exec(m[2])?.[1];
  // Its text and, when given, the day it started (kept when it's closed): an old task and a new one that read the
  // same stay apart; the same text again in the file is numbered.
  const norm = `${words.toLowerCase().replace(/\s+/g, " ")}|${since ?? ""}`, nth = (seenText.get(norm) ?? 0) + 1;
  seenText.set(norm, nth);
  const id = `md-${crypto.createHash("sha256").update(norm).digest("hex").slice(0, 12)}${nth > 1 ? `-${nth}` : ""}`;
  const day = closedOn ?? since ?? localDay(input.now);
  const slug = section.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "tasks";
  items.push({ id, thread: `md-${closed ? "closed" : slug}`, revision: closed ? 2 : 1, at: `${day}T09:00:00${offset()}`, author: "me",
    text: `${closed ? "Closed" : "Open"} (${section}): ${words.slice(0, 400)}${due ? ` (due ${due})` : ""}`, path: rel, line: i + 1 });
});
// Paging through the same file: from its offset; a changed file starts again (what was seen costs nothing).
const start = h0 === hash && o0 ? Number(o0) || 0 : 0;
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));
const page = items.slice(start, start + limit);
const more = start + page.length < items.length;
process.stdout.write(JSON.stringify({ version: 1, items: page, next: more ? `${hash}:${start + page.length}` : hash, more }));

function localDay(now) { const d = Number.isNaN(Date.parse(now)) ? new Date() : new Date(Date.parse(now)); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
function offset() { const m = -new Date().getTimezoneOffset(), s = m >= 0 ? "+" : "-", a = Math.abs(m); return `${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`; }
