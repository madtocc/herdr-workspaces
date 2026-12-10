#!/usr/bin/env node
// What an agent said last, whole, for the Agents menu's Copy last reply (main.js runs it):
//
//   node reply.js <claude|pi|agy> <transcript>
//
// prints { text, cut, gaveUp }: its last reply as written (replyfacts.js lastReply()), null
// when it has none; cut when it was longer than replyfacts.js REPLY_MAX; gaveUp when there
// was none in the part read but the file goes on before it. Exits 1 when the file can't be
// read. It only reads, and only the file's end: 1 MB, then 8 MB when that held no reply (a
// long run of tool calls since).

import fs from "node:fs";
import { lastReply, replyKinds } from "./replyfacts.js";

const [kind, file] = process.argv.slice(2);
if (!replyKinds.has(kind) || !file) {
  process.stderr.write("usage: node reply.js <claude|pi|agy> <transcript>\n");
  process.exit(2);
}

let fd;
try { fd = fs.openSync(file, "r"); } catch (e) {
  process.stderr.write(`can't read the conversation: ${e.code ?? e.message}\n`);
  process.exit(1);
}
let text = null, cut = false, gaveUp = false;
try {
  const size = fs.fstatSync(fd).size;
  for (const want of [1 << 20, 8 << 20]) {
    const len = Math.min(want, size);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, size - len);
    const said = lastReply(kind, buf.subarray(0, n).toString("utf8"));
    if (said) { ({ text, cut } = said); break; }
    if (len === size) break;
    gaveUp = want === 8 << 20;
  }
} finally { fs.closeSync(fd); }
process.stdout.write(JSON.stringify({ text, cut, gaveUp }));
