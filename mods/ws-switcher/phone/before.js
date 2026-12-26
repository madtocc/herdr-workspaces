// The texts from before, for Put it back: what stood in a file before a phone's save, rule or Put it back, for 30 days, in
// ~/.herdr/phone/before (0700, its files 0600).
//
//   <act>       the old bytes as they were; no such file when there was none before
//   list.json   { v: 1, list: [{ act, at, file, which, ws, by, was, to }] }, the newest last
//
// file: its real path (fs.realpathSync.native), so two workspaces that name the same file share its entries. which:
// instructions, brief, pr or guide. by: save, rule or back. was, to: SHA-256 of the bytes before and after, null when
// there's no file. at: milliseconds.
//
// The bytes come first and the line second, so a line never stands without its bytes. Only the newest entry of a file
// counts, by its place in the list and not by its time (a clock can be put back).

import fs from "node:fs";
import crypto from "node:crypto";
import { locked, read, write } from "./book.js";

export const KEPT = 30 * 24 * 3600000;

const sumOf = (bytes) => (bytes === null ? null : crypto.createHash("sha256").update(bytes).digest("hex"));
const isBytes = (b) => b === null || b instanceof Uint8Array;
const isSum = (s) => s === null || (typeof s === "string" && /^[0-9a-f]{64}$/.test(s));
const isAct = (a) => typeof a === "string" && /^[0-9a-f]{16}$/.test(a);
const isEntry = (e) => Boolean(e) && isAct(e.act) && Number.isFinite(e.at) && typeof e.file === "string" && e.file.startsWith("/")
  && typeof e.which === "string" && typeof e.ws === "string" && typeof e.by === "string" && isSum(e.was) && isSum(e.to);

// Down to the disk itself: what stands after it must not get there first when the power goes.
function settle(file) {
  const fd = fs.openSync(file, "r");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

export class Before {
  constructor({ dir, now = Date.now, log = () => {} }) { Object.assign(this, { dir, now, log, lock: `${dir}/lock`, listFile: `${dir}/list.json` }); }

  // Called right before the text is written, and both are on the disk when it returns. Throws when it can't be kept: then
  // the text isn't written either. The same act again takes the place of its entry: that one was stopped before its text.
  keep({ act, file, which, ws, by, was, to }) {
    const e = { act, at: this.now(), file, which, ws, by, was: isBytes(was) ? sumOf(was) : 0, to: isBytes(to) ? sumOf(to) : 0 };
    if (!isEntry(e)) throw new TypeError("not a change that can be kept");
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    if ((fs.statSync(this.dir).mode & 0o777) !== 0o700) fs.chmodSync(this.dir, 0o700);
    locked(this.lock, () => {
      const list = this.sound();
      try {
        if (was !== null) { write(this.bytesFile(act), was); settle(this.bytesFile(act)); }
        this.put([...list.filter((x) => x.act !== act), e]);
        settle(this.listFile);
        settle(this.dir);
      } catch (err) { try { this.without(act); } catch {} throw err; }
    });
  }

  // The text didn't get written after keep(): its entry goes, and the one before it is the newest again.
  drop(act) { if (isAct(act) && fs.existsSync(this.dir)) locked(this.lock, () => this.without(act)); }

  // What can be put back of a file that has these bytes now (null: there's no file): { act, at, until, by } or null.
  // Never an older entry than the newest: then somebody changed the file in between.
  of(file, bytes) {
    const list = this.look();
    // From before the clock was put back. Written down now, or it would live until that clock is reached again.
    if (list.some((e) => e.at > this.now())) try { this.tidy(0); } catch {}
    const e = list.findLast((x) => x.file === file);
    if (!e || e.to !== sumOf(bytes) || !this.bytesOf(e)) return null;
    const at = Math.min(e.at, this.now());
    return { act: e.act, at, until: at + KEPT, by: e.by };
  }

  // The old bytes of one entry: { bytes }, null in it for "there was no file". Null when it isn't of this file, is too old,
  // or its bytes aren't what the list says. Whether it's still the newest is of()'s to say: ask that first.
  take(act, file) {
    const e = this.look().find((x) => x.act === act);
    return e && e.file === file ? this.bytesOf(e) : null;
  }

  // What's over 30 days old goes, and files without a line. most: as in locked().
  tidy(most) {
    if (!fs.existsSync(this.dir)) return;
    locked(this.lock, () => {
      const now = this.now(), list = this.sound();
      const left = list.filter((e) => this.fresh(e)).map((e) => (e.at > now ? { ...e, at: now } : e));
      if (left.length !== list.length || left.some((e, i) => e !== list[i])) this.put(left);
      const stays = new Set(["list.json", ...left.filter((e) => e.was !== null).map((e) => e.act)]);
      for (const d of fs.readdirSync(this.dir, { withFileTypes: true })) {
        if (stays.has(d.name) || d.name.startsWith("lock") || d.isDirectory()) continue;
        const file = `${this.dir}/${d.name}`;
        if (d.name === "list.json.broken" && now - fs.lstatSync(file).mtimeMs < KEPT) continue;
        fs.rmSync(file, { force: true });
      }
    }, most);
  }

  // --- its files ---

  bytesFile(act) { return `${this.dir}/${act}`; }
  fresh(e) { return this.now() - e.at < KEPT; }
  // Throws when it can't be read, or isn't a list.
  entries() {
    const b = read(this.listFile);
    if (b === null) return [];
    const j = JSON.parse(b.toString("utf8"));
    if (j?.v !== 1 || !Array.isArray(j.list) || !j.list.every(isEntry)) throw new SyntaxError("not a list");
    return j.list;
  }
  // For a look: nothing is offered of a list that can't be read.
  look() { try { return this.entries(); } catch { return []; } }
  // For a change, under the lock: one that isn't a list is put aside and a new one begins. What may be over in a moment
  // (too many open files, say) throws instead.
  sound() {
    try { return this.entries(); } catch (e) {
      if (!(e instanceof SyntaxError) && e.code !== "EACCES") throw e;
      this.log("the texts from before can't be read, so a new list begins:", e.code ?? e.name);
      fs.renameSync(this.listFile, `${this.listFile}.broken`);
      return [];
    }
  }
  put(list) { write(this.listFile, `${JSON.stringify({ v: 1, list })}\n`); }
  // Under the lock. The line first, so that it never stands without its bytes.
  without(act) {
    const list = this.entries();
    if (list.some((e) => e.act === act)) this.put(list.filter((e) => e.act !== act));
    fs.rmSync(this.bytesFile(act), { force: true });
  }
  bytesOf(e) {
    if (!this.fresh(e)) return null;
    if (e.was === null) return { bytes: null };
    try { const bytes = read(this.bytesFile(e.act)); return bytes !== null && sumOf(bytes) === e.was ? { bytes } : null; } catch { return null; }
  }
}
