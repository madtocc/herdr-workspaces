// The checks and scripts that phones allowed, each whole, so that Settings can show what a yes was for: ~/.herdr/phone/allowed/<sum>.txt,
// 0600, named by the SHA-256 of its text. One goes with the last line of looked.json that names it (30 days).

import fs from "node:fs";
import crypto from "node:crypto";
import { write } from "./book.js";

const NAME = /^([0-9a-f]{64})\.txt$/;
export const sumOfText = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

export class KeptTexts {
  constructor({ dir, log = () => {} }) { Object.assign(this, { dir, log }); }
  // Answers its sum. Throws when it can't be kept.
  put(text) {
    const sum = sumOfText(text);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    write(`${this.dir}/${sum}.txt`, text);
    return sum;
  }
  // things: looked.json's. Those that no line names go.
  tidy(things) {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    const named = new Set(things.flatMap((x) => (Array.isArray(x.kept) ? x.kept : [])));
    for (const n of names) { const sum = NAME.exec(n)?.[1]; if (sum && !named.has(sum)) try { fs.rmSync(`${this.dir}/${n}`, { force: true }); } catch (e) { this.log("a text that was allowed:", e?.code ?? e?.name); } }
  }
}
