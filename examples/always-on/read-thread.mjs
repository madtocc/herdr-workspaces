#!/usr/bin/env node
// An always-on agent's source, version 1: one thread kept as JSON lines (thread.jsonl beside this file, or the file
// given), each line { id, thread, at, author, text, url? | path? }. Herdr hands it { version, source, cursor, now,
// limit, preview } on stdin; it prints one page { version: 1, items, next, more } and exits 0. The cursor is the id of
// the last line handed over; null starts from the first line. Read-only: it never writes anything.
//
//   node read-thread.mjs [thread.jsonl]
import fs from "node:fs";

const input = JSON.parse(fs.readFileSync(0, "utf8"));
if (input.version !== 1) { process.stderr.write("only version 1\n"); process.exit(2); }
const file = process.argv[2] ?? new URL("./thread.jsonl", import.meta.url).pathname;
const lines = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
const from = input.cursor == null ? 0 : lines.findIndex((l) => l.id === input.cursor) + 1;
if (from === 0 && input.cursor != null) { process.stderr.write("cursor not found\n"); process.exit(3); }
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));
const page = lines.slice(from, from + limit);
const items = page.map((l) => ({ id: l.id, thread: l.thread, revision: l.revision ?? 1, at: l.at, author: l.author, text: String(l.text).slice(0, 1000),
  ...(l.url ? { url: l.url } : { path: l.path, ...(l.line ? { line: l.line } : {}) }) }));
const next = page.length ? page[page.length - 1].id : input.cursor ?? null;
process.stdout.write(JSON.stringify({ version: 1, items, next, more: from + page.length < lines.length }));
