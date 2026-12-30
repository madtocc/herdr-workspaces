// What phone-newws.test.mjs stands on: a made-up home with workspaces, the real switches (phone/book.js) and phones that sign, and
// phone/newws.js in it. Run as a program it's one that ends itself in the middle of making a workspace:
//
//   end <home> <n> <ws_make's args as JSON>   right after the n-th thing it changes on the disk. It says which: "<n> <what> <where>"
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, MAC, home, keys, mac, number, sha, until } from "./phone-start-world.mjs";
import { Book } from "../mods/ws-switcher/phone/book.js";
import { Beside } from "../mods/ws-switcher/phone/beside.js";
import { NewWs } from "../mods/ws-switcher/phone/newws.js";
import { Looked } from "../mods/ws-switcher/phone/looked.js";
import { placeKey } from "../mods/ws-switcher/phone/fence.js";
import { messageOf } from "../mods/ws-switcher/phone/newwssigned.js";

export const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
export const keyAt = (p) => placeKey("/beside", p);
const PHONES = { [ANN.id]: ANN, [BEN.id]: BEN };

// The Mac's part in a home, as worker.js puts it together.
export function part(h, { now = Date.now, again } = {}) {
  const m = mac(h, { now }), dir = `${h}/.herdr/phone`, book = new Book(dir), log = (...a) => m.logs.push(a.join(" "));
  m.reads.gate.options = () => book.options();
  m.reads.homes.keep = (found) => { try { book.keep(found); } catch {} };
  const looked = (m.reads.gate.looked = new Looked({ file: `${dir}/looked.json`, homes: m.reads.homes, now, log }));
  looked.start();
  const beside = new Beside({ reads: m.reads }), made = new NewWs({ reads: m.reads, beside, presses: m.presses, book, dir, refuses: (id) => m.shut.get(id) ?? null, now, log, again });
  const line = m.line(), stop = m.stop;
  return Object.assign(m, {
    book, beside, made, looked, line1: line,
    // As the worker begins: what was half made first, then all presses that were begun.
    async begin() { await made.start(); for (const x of m.presses.open()) m.presses.settle(x); return m; },
    call: (call, args, phone = ANN) => m.ask(line, call, args, phone),
    picks: () => until(async () => { const r = await m.ask(line, "ws_picks"); return r.state !== "reading" && r; }, 15000),
    stop: async () => { made.stop(); looked.stop(); await stop(); },
  });
}

// workspaces: { id: workspace.jsonc }, `~` the home; those of `off` are switched off, as Settings does it. folders: below the home.
export function world({ workspaces, folders = [], off = [], ...more }) {
  const h = home(), root = `${h}/.herdr/workspaces`, secret = { [ANN.id]: keys(), [BEN.id]: keys() };
  console.log("the HOME of this test:", h);
  for (const id of ["acme", "shop"]) { fs.rmSync(`${root}/${id}`, { recursive: true }); fs.rmdirSync(`${h}/work/${id}`); }
  const set = (id, c) => { fs.mkdirSync(`${root}/${id}`, { recursive: true }); fs.writeFileSync(`${root}/${id}/workspace.jsonc`, typeof c === "string" ? c : JSON.stringify(c)); };
  for (const [id, c] of Object.entries(workspaces)) set(id, c);
  for (const f of folders) fs.mkdirSync(`${h}/${f}`, { recursive: true });
  fs.writeFileSync(`${h}/.herdr/phone/phones.json`, JSON.stringify({ v: 1, phones: [ANN, BEN].map((p) => ({ ...p, kind: "iphone", lineKey: "k", confirmed: 1, removed: null, signKey: secret[p.id].signKey })) }));
  const w = part(h, more);
  for (const ws of off) w.book.setOptions({ ws, on: false });
  return Object.assign(w, {
    root, set, secret,
    // ws_make's args, as the phone makes them of what it was shown. at: the folder; or folder: a new one's name, in `in`.
    args({ ws = "acme", at, folder, in: dir = `${h}/work`, name = "Garden", phone = ANN, by = phone, color = "ansi6", n = number(), when = Date.now(), ...parts } = {}) {
      const bytes = messageOf({ do: "make", ws, place: keyAt(folder === undefined ? at : dir), folder: folder === undefined ? "-" : sha(folder), name: sha(name), color, seen: sha(folder ?? path.basename(at)), mac: MAC, phone: phone.id, at: when, n, ...parts });
      return { ws, text: bytes.toString("base64"), sig: crypto.sign("sha256", bytes, w.secret[by.id].privateKey).toString("base64"), name, ...(folder !== undefined && { folder }) };
    },
    make: (o = {}) => w.call("ws_make", w.args(o), o.phone),
    did: (n, phone, ws = "acme") => w.call("ws_did", { ws, act: n }, phone),
    // All in ~/.herdr/workspaces, dots included, and which of them .index knows.
    all: () => fs.readdirSync(root).filter((n) => ![".index", ".order.json"].includes(n)).sort(),
    index: () => (read(`${root}/.index`) ?? "").split("\n").filter((l) => l.startsWith("ws\t")).map((l) => l.split("\t")[1]),
    rows: () => { w.looked.write(); return JSON.parse(read(`${h}/.herdr/phone/looked.json`)).things; },
  });
}

// Whatever changes something on the disk, by the name of its function, tells `told(what, where)` first when it's `before`, else right after.
export function watching(told, before = false) {
  const was = {}, back = () => Object.assign(fs, was), others = new Set(); // what the conversations' list writes by itself, its folder too, comes at any moment
  for (const n of ["mkdirSync", "rmdirSync", "unlinkSync", "rmSync", "renameSync", "linkSync", "writeFileSync", "writeSync", "openSync"]) {
    was[n] = fs[n];
    fs[n] = (at, ...a) => {
      if ((typeof at === "string" && /\/phone\/history(\/|$)/.test(at)) || others.has(at)) { const r = was[n](at, ...a); if (n === "openSync") others.add(r); return r; }
      const makes = n !== "openSync" || a[0] === "wx" || (typeof a[0] === "number" && (a[0] & fs.constants.O_CREAT) !== 0);
      if (makes && before) told(n, at, a[0]);
      const r = was[n](at, ...a);
      if (n === "openSync") others.delete(r);
      if (makes && !before) told(n, at, a[0]);
      return r;
    };
  }
  return back;
}
export const child = (...args) => new Promise((done) => execFile(process.execPath, [fileURLToPath(import.meta.url), ...args.map(String)], { timeout: 60000 }, (e, out, err) => done({ killed: e?.signal === "SIGKILL", code: e?.code ?? 0, out: String(out), err: String(err) })));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , , h, n, args] = process.argv, m = part(h), a = JSON.parse(args);
  await m.begin();
  await m.picks();
  let i = 0;
  watching((what, at) => { if (++i !== Number(n)) return; fs.writeSync(1, `${n} ${what} ${typeof at === "string" ? at.replace(h, "~") : "a file"}\n`); process.kill(process.pid, "SIGKILL"); });
  await m.call("ws_make", a, Object.values(PHONES).find((p) => Buffer.from(a.text, "base64").toString().includes(p.id)));
  process.exit(7); // there was no n-th one
}
