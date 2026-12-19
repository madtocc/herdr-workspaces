#!/usr/bin/env node
// An always-on agent's source, version 1, for a markdown list of open items (a snapshot, not a stream):
//
//   ## <project>
//   - [ ] <text> (due YYYY-MM-DD) (since YYYY-MM-DD)
//   ## Closed lately
//   - [x] <text> (since YYYY-MM-DD) (closed YYYY-MM-DD, …)
//
// Each item's id is a hash of its text and its (since …) day when it has one, numbered when the same comes again (so
// moving it between projects keeps its id, an old and a new task that read the same stay apart, and no two items share
// an id); an open item is revision 1 and the same item closed (its since kept) is revision 2 of it, so Herdr sees only
// what changed. The cursor is a hash of the file and an offset: an unchanged
// file gives an empty page at no cost. References are the file's path, relative to the source's folder, and line.
// Read-only.
//
//   node read-checklist.mjs <file.md>        (run in the folder the file is in, or above it)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const file = process.argv[2];
if (input.version !== 1 || !file) { process.stderr.write("usage: read-checklist.mjs <file.md>\n"); process.exit(2); }
// The file's real path, inside the source's folder's real path, before anything is read (a link can't lead it out).
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !(target.startsWith(here + path.sep))) { process.stderr.write("the list must be inside the source's folder\n"); process.exit(2); }
const rel = path.relative(here, target);
const text = fs.readFileSync(target, "utf8");
const hash = crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
const [h0, o0] = String(input.cursor ?? "").split(":");
if (h0 === hash && !o0) { process.stdout.write(JSON.stringify({ version: 1, items: [], next: input.cursor, more: false })); process.exit(0); }
const items = [];
let project = null;
const seenText = new Map(); // one count for open and closed items: no two items ever get the same id
text.split("\n").forEach((line, i) => {
  const head = /^##\s+(.+?)\s*$/.exec(line);
  if (head) { project = head[1]; return; }
  const m = /^\s*- \[( |x)\] (.+?)\s*$/.exec(line);
  if (!m || !project) return;
  const closed = m[1] === "x";
  const words = m[2].replace(/\s*\((due|since|closed)[^)]*\)/g, "").trim();
  const since = /\(since (\d{4}-\d\d-\d\d)\)/.exec(m[2])?.[1];
  const due = /\(due (\d{4}-\d\d-\d\d)\)/.exec(m[2])?.[1];
  const closedOn = /\(closed (\d{4}-\d\d-\d\d)/.exec(m[2])?.[1];
  // Its text and, when given, the day it started (kept when it's closed): an old task and a new one that read the
  // same stay apart; the same text again in the file is numbered.
  const norm = `${words.toLowerCase().replace(/\s+/g, " ")}|${since ?? ""}`, nth = (seenText.get(norm) ?? 0) + 1;
  seenText.set(norm, nth);
  const id = `l-${crypto.createHash("sha256").update(norm).digest("hex").slice(0, 12)}${nth > 1 ? `-${nth}` : ""}`;
  const day = closedOn ?? since ?? new Date(input.now).toISOString().slice(0, 10);
  items.push({ id, thread: `list-${closed ? "closed" : project.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`, revision: closed ? 2 : 1,
    at: `${day}T09:00:00${offset()}`, author: "me", text: `${closed ? "Closed" : "Open"}: ${words}${due ? ` (due ${due})` : ""}`, path: rel, line: i + 1 });
});
// Paging through the same file: from its offset; a changed file starts again (what was seen costs nothing).
const start = h0 === hash && o0 ? Number(o0) || 0 : 0;
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));
const page = items.slice(start, start + limit);
const more = start + page.length < items.length;
process.stdout.write(JSON.stringify({ version: 1, items: page, next: more ? `${hash}:${start + page.length}` : hash, more }));

function offset() { const m = -new Date().getTimezoneOffset(), s = m >= 0 ? "+" : "-", a = Math.abs(m); return `${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`; }
