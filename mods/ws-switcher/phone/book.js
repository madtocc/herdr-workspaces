// The phones that may come in, and the few files beside them in ~/.herdr/phone. The worker (main.js) and the command
// (bin/herdr-ws-phone) both write them, so every change is made under one lock, on what the file says at that moment.
//
//   phones.json   { v: 1, phones: [{ id, name, kind, lineKey, signKey, added, confirmed, last, removed, how, told, seen }] }
//   options.json  { v: 1, awake }
//   switch        on | off
//
// Times are milliseconds. confirmed: when it first came in with its own key; only then it's on the list. removed: it stays
// here with both its keys. how: "page" (Remove), "line" (its line was taken out of authorized_keys by hand) or
// "uninstall" (with all lines). told: when the page showed that its line was gone. seen: Needs you's Dismiss.

import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const read = (file) => { try { return fs.readFileSync(file); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

// A whole new file, renamed into place: nobody ever reads half of one. Only for this account.
export function write(file, text, mode = 0o600) {
  const tmp = `${file}.${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, text, { mode, flag: "wx" });
    fs.renameSync(tmp, file);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

// Whether the process that wrote this lock is gone: no such process, or one that started after the lock was made (its
// number was given out again), which is only asked of a lock older than any change takes.
function dead(pid, madeAt) {
  try { process.kill(pid, 0); } catch (e) { return e.code === "ESRCH"; }
  if (Date.now() - madeAt < 5000) return false;
  try {
    const began = Date.parse(execFileSync("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { LC_ALL: "C" }, timeout: 3000 }).trim());
    return Number.isFinite(began) && began > madeAt + 1000;
  } catch { return false; }
}

// A dead writer's lock is moved away by one of those waiting: whoever makes the file named after that very lock. Two who
// both saw it dead can't both move it, or the second would move the first one's new lock.
function takeOver(lock, word) {
  const over = `${lock}.over-${word.replace(/[^a-z0-9-]/g, "")}`;
  try { fs.writeFileSync(over, "", { flag: "wx", mode: 0o600 }); }
  catch (e) {
    if (e.code !== "EEXIST") throw e;
    try { if (Date.now() - fs.statSync(over).mtimeMs > 10000) fs.rmSync(over, { force: true }); } catch {} // its maker died just here
    return;
  }
  try { if (read(lock)?.toString() === word) fs.renameSync(lock, `${over}.gone`); }
  finally { fs.rmSync(`${over}.gone`, { force: true }); fs.rmSync(over, { force: true }); }
}

// Runs fn while holding the lock. fn doesn't wait for anything, so a lock is held for milliseconds.
export function locked(lock, fn) {
  const mine = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(lock, mine, { flag: "wx", mode: 0o600 }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      if (i > 400) throw new Error("another program holds the list of phones");
      let word = "", at = Date.now();
      try { word = read(lock)?.toString() ?? ""; at = fs.statSync(lock).mtimeMs; } catch {}
      const pid = Number(word.split("-")[0]);
      // Empty: being written right now, unless it stays so.
      if (pid ? dead(pid, at) : word === "" && Date.now() - at > 5000) takeOver(lock, word);
      else pause(25);
    }
  }
  try { return fn(); } finally { if (read(lock)?.toString() === mine) fs.rmSync(lock, { force: true }); }
}

const isPhone = (p) => p && typeof p === "object" && /^p[0-9a-f]{10}$/.test(p.id) && typeof p.name === "string" && typeof p.lineKey === "string" && typeof p.signKey === "string";

// The text of phones.json as a list. Anything else than a list of phones throws: a list that can't be read is never
// taken for an empty one.
export function parseList(text) {
  const j = JSON.parse(text);
  if (j?.v !== 1 || !Array.isArray(j.phones) || !j.phones.every(isPhone)) throw new Error("not a list of phones");
  return j.phones;
}

export class Book {
  constructor(dir) { this.dir = dir; this.lock = `${dir}/lock`; this.seen = null; this.list = []; }
  file(name) { return `${this.dir}/${name}`; }

  // The list as the file has it now (read again only when the file changed). No file: no phones yet. Throws when it
  // can't be read.
  phones() {
    let st = null;
    try { st = fs.statSync(this.file("phones.json"), { bigint: true }); } catch (e) { if (e.code !== "ENOENT") { this.seen = null; throw e; } }
    const stamp = st ? `${st.ino} ${st.mtimeNs} ${st.size}` : "none";
    if (stamp === this.seen) return this.list;
    this.seen = null;
    const text = read(this.file("phones.json"));
    this.list = text === null ? [] : parseList(text.toString());
    this.seen = stamp;
    return this.list;
  }

  // fn gets the list (its own copy) and changes it, or returns another one; false: nothing to write. Answers the list.
  change(fn) {
    return locked(this.lock, () => {
      const list = structuredClone(this.phones()), said = fn(list);
      if (said === false) return this.phones();
      write(this.file("phones.json"), `${JSON.stringify({ v: 1, phones: Array.isArray(said) ? said : list }, null, 1)}\n`);
      return this.phones();
    });
  }
  // One phone changed by its id. Answers it, or null when it isn't there.
  edit(id, fn) {
    const one = (l) => l.find((p) => p.id === id);
    return one(this.change((l) => { const p = one(l); return p ? fn(p) : false; })) ?? null;
  }

  on() { return (read(this.file("switch"))?.toString() ?? "").trim() === "on"; }
  options() { try { const j = JSON.parse(read(this.file("options.json"))?.toString() ?? "{}"); return { awake: j?.awake === true }; } catch { return { awake: false }; } }
  setOptions(next) {
    locked(this.lock, () => {
      let was = {};
      try { was = JSON.parse(read(this.file("options.json"))?.toString() ?? "{}") ?? {}; } catch {}
      write(this.file("options.json"), `${JSON.stringify({ ...was, v: 1, ...next })}\n`);
    });
  }
}

// On the page: came in with its own key, and not removed.
export const onList = (p) => Boolean(p.confirmed && !p.removed);

// A phone's name as it's kept: one line, no control or invisible characters, 40 characters at most. Empty when nothing in
// it can be seen (U+2800 is a braille sign without dots, U+3164 a letter without ink).
export function cleanName(name) {
  const s = String(name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}\s\u2800\u115f\u1160\u3164\uffa0\u034f]+/gu, " ").trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) ? [...s].slice(0, 40).join("").trim() : "";
}
// A second phone that also calls itself "iPhone" becomes "iPhone 2".
export function freeName(name, list) {
  const taken = new Set(list.filter((p) => !p.removed).map((p) => p.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) { const next = `${[...name].slice(0, 36).join("")} ${n}`; if (!taken.has(next)) return next; }
}
