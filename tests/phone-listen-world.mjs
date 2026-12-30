// What the tests of a spec's episode on a phone stand on: a made-up home with two workspaces and their specs, a stand-in
// for Claude and one for the voice maker (a tone, never played), and the Mac's part as worker.js makes it, with no window.
import fs from "node:fs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StandIn, home, keys, number, sha, until, wait, MAC, ANN, BEN } from "./phone-start-world.mjs";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { messageOf } from "../mods/ws-switcher/actsigned.js";
export { number, sha, until, wait, ANN, BEN };

export const SPEC = "acme/order-emails", OTHER = "acme/refunds", THEIRS = "shop/parcels";
const NODE = process.execPath, CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-listen", import.meta.url));
export const turns = (n) => Array.from({ length: n }, (_, i) => ({ voice: i % 2 ? "reviewer" : "author", text: `${i + 1}. Each email goes once per order, also when a parcel is packed twice by mistake.` }));
const put = (f, v, mode) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v), mode ? { mode } : {}); };
const J = JSON.stringify;

// Claude: a script, and a comparison that finds nothing. A file `hold` in the home: it doesn't answer until that's gone.
const claude = (h) => `#!${NODE}
const fs = require("fs");
fs.appendFileSync(${J(`${h}/calls`)}, "x\\n");
const writes = fs.readFileSync(0, "utf8").startsWith("Write the script");
const answer = writes ? ${J({ turns: turns(8) })} : { wrong: [], unnamed: [] };
const end = () => { if (fs.existsSync(${J(`${h}/hold`)})) return setTimeout(end, 50); console.log(JSON.stringify([{ type: "result", subtype: "success", is_error: false, structured_output: answer }])); };
end();
`;
// The voice maker: a tone of 40 s, made with the Mac's own converter. speak.json: what it says instead.
const voice = (h) => `#!${NODE}
const fs = require("fs"), cp = require("child_process"), arg = (k) => process.argv[process.argv.indexOf(k) + 1];
if (process.argv.includes("--about")) { console.log(fs.readFileSync(${J(`${h}/about`)}, "utf8")); process.exit(0); }
let o = {}; try { o = JSON.parse(fs.readFileSync(${J(`${h}/speak.json`)}, "utf8")); } catch {}
fs.appendFileSync(${J(`${h}/spoken`)}, "x\\n");
if (o.why) { console.log(JSON.stringify({ ok: false, why: o.why, todo: o.todo })); process.exit(1); }
const rate = 8000, n = rate * 40, b = Buffer.alloc(44 + n * 2), step = o.step || 4;
b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / step) * 8000), 44 + i * 2);
fs.writeFileSync(arg("--script") + ".wav", b);
cp.execFileSync("afconvert", ["-f", "m4af", "-d", "aac", arg("--script") + ".wav", arg("--out")]);
console.log(JSON.stringify({ ok: true }));
`;

export const specText = (title, more = "") => `---\ntitle: "${title}"\nstatus: proposed\ndecisions: []\ndocuments: []\n---\n\n# ${title}\n\n## Problem\n\nA shop sends one email.\n${more}`;

const homes = [], workers = [];
process.on("exit", () => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

export function world() {
  const h = home(), ws = `${h}/.herdr/workspaces`, dir = `${h}/.herdr/phone`;
  homes.push(h);
  for (const id of ["acme", "shop"]) put(`${ws}/${id}/workspace.jsonc`, { name: id === "acme" ? "Acme" : "Shop", root: `${h}/work/${id}`, folders: [], decisions: { keep: "out" } });
  const spec = (id, title, more) => { const [of, slug] = id.split("/"); put(`${ws}/${of}/specs/${slug}/spec.md`, specText(title, more)); };
  spec(SPEC, "Order emails"); spec(OTHER, "Refunds"); spec(THEIRS, "Parcels");
  put(`${h}/.herdr/settings.jsonc`, { experimental: { specs: true, listen: true }, listen: { voice: "stand-in" } });
  put(`${h}/about`, "The script stays on this computer.");
  put(`${h}/bin/claude`, claude(h), 0o755);
  put(`${h}/.herdr/voices/stand-in`, voice(h), 0o755);
  put(`${dir}/path`, `${h}/bin`);
  put(`${dir}/switch`, "on\n");
  fs.mkdirSync(`${h}/tmp`);
  const phones = [ANN, BEN].map((p) => { const k = keys(); put(`${h}/${p.id}.pem`, k.privateKey.export({ type: "pkcs8", format: "pem" })); return { ...p, signKey: k.signKey }; });
  put(`${dir}/phones.json`, { v: 1, phones: phones.map((p) => ({ ...p, kind: "iphone", lineKey: p.id, added: 1, last: null, removed: null, how: null, told: null, seen: null })) });
  const lines = (f) => { try { return fs.readFileSync(`${h}/${f}`, "utf8").split("\n").filter(Boolean).length; } catch { return 0; } };
  const w = {
    h, dir, put: (f, v) => put(`${h}/${f}`, v), spec,
    calls: () => lines("calls"), spoken: () => lines("spoken"),
    settings: (experimental) => put(`${h}/.herdr/settings.jsonc`, { experimental: { specs: true, ...experimental }, listen: { voice: "stand-in" } }),
    off: (...ids) => put(`${dir}/options.json`, { v: 1, off: ids }),
    folder: (id = SPEC) => { const [of, slug] = id.split("/"); return `${h}/.herdr/listen/${of}/${of}__${slug}`; },
    // As the window's press does it. node: words for node itself. One that says nothing: the signal that ended it.
    window: (verb, id = SPEC, node = []) => {
      const r = spawnSync(NODE, [...node, CLI, verb, id, "--workspace", id.split("/")[0]], { encoding: "utf8", env: { HOME: h, TMPDIR: `${h}/tmp`, PATH: `${h}/bin:/usr/bin:/bin:${NODE.slice(0, NODE.lastIndexOf("/"))}` } });
      return r.stdout ? JSON.parse(r.stdout) : r.signal;
    },
  };
  return w;
}

// One start of the Mac's part over that home. o: what its Listens takes (listens.js).
export async function mac(w, o = {}) {
  const { h, dir } = w, keeps = [], logs = [];
  const e = await new StandIn(`${h}/e-${number()}.sock`).open();
  const worker = new Worker({ dir, keysFile: `${h}/keys`, settingsFile: `${h}/.herdr/settings.jsonc`, user: "ann", hostKey: () => "", around: async () => ({}), socket: () => e.file, log: (...a) => logs.push(a.map(String).join(" ")),
    listen: { env: { TMPDIR: `${h}/tmp` }, keeps: (pid) => keeps.push(pid), every: 40, ...o } });
  worker.refuse = () => null;
  await worker.settings.start(); // the books every press looks at, as worker.start() loads them
  const all = [];
  const line = (more = {}) => {
    const l = { over: false, ends: [], said: [], sent: [], waiting: 0, onEnd(f) { this.ends.push(f); }, say(x) { this.said.push(x); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {},
      send(kind, b) { if (!this.over) { this.sent.push(Buffer.from(b)); this.after?.(this.sent.length); } return true; }, end() { this.over = true; for (const f of this.ends.splice(0)) f(); }, ...more };
    worker.reads.come(l);
    all.push(l);
    return l;
  };
  let id = 0;
  const phone = (p) => ({ ...p, key: crypto.createPrivateKey(fs.readFileSync(`${h}/${p.id}.pem`)) });
  const m = {
    worker, line, keeps, logs, said: () => all.flatMap((l) => l.said),
    // An answer's ok, or { error }.
    async ask(l, call, args = {}, who = ANN) { const n = ++id; await worker.gate.run(who, { call, id: n, ws: "acme", ...args }, l); const r = l.said.find((x) => x.re === n); return r && (r.error ? { error: r.error } : r.ok); },
    listen: (l, spec = SPEC, more = {}, who = ANN) => m.ask(l, "listen", { ws: spec.split("/")[0], spec, ...more }, who),
    // What a phone sends for a press: what it was shown, signed.
    signed(shown, { spec = SPEC, who = ANN, act = number(), at = Date.now(), about = shown.about, seen = shown.seen } = {}) {
      const p = phone(who), b = messageOf({ do: "listen", ws: spec.split("/")[0], item: spec, seen, about: sha(about), mac: MAC, phone: who.id, at, n: act });
      return { ws: spec.split("/")[0], spec, act, text: b.toString("base64"), sig: crypto.sign("sha256", b, p.key).toString("base64") };
    },
    async start(l, { spec = SPEC, who = ANN, ...more } = {}) {
      const shown = await m.listen(l, spec, {}, who), args = m.signed(shown, { spec, who, ...more });
      return { args, answer: await m.ask(l, "listen_start", args, who) };
    },
    did: (l, act, who = ANN, ws = "acme") => m.ask(l, "act_did", { ws, act }, who),
    ready: (l, spec = SPEC) => until(async () => { const s = await m.listen(l, spec); return s.state === "ready" && s; }, 60000),
    // The sound over a line of its own: { head, bytes, whole (it ended with the empty frame), error }.
    async sound(args, { after, l = line() } = {}) {
      l.after = after && ((n) => after(n, l));
      const head = await m.ask(l, "bytes", { what: "sound", spec: SPEC, ...args });
      if (typeof head?.size !== "number") return { head, l, bytes: Buffer.alloc(0), whole: false, error: head?.error };
      await until(() => l.over || l.sent.some((b) => !b.length) || l.said.filter((x) => x.error).length, 20000);
      return { head, l, bytes: Buffer.concat(l.sent), whole: l.sent.some((b) => !b.length), error: l.said.find((x) => x.error)?.error };
    },
    async end() { for (const l of all) l.end(); await worker.stop(); await e.close(); },
  };
  workers.push(m);
  return m;
}
export const endAll = async () => { for (const m of workers.splice(0)) await m.end(); };

// Nothing of a job goes on in this home.
export const quiet = (w) => until(() => !fs.existsSync(`${w.h}/.herdr/listen/.turn`) && [SPEC, OTHER, THEIRS].every((id) => !fs.existsSync(`${w.folder(id)}/.making`) && !fs.existsSync(`${w.folder(id)}/.begun.json`)), 30000);
