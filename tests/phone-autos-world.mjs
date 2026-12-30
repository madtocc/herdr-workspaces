// A made-up home with two workspaces, their automations and runs, and the part for phones over it, without an engine. Whoever runs
// automations is a stand-in here: takes() is the real taker with a made-up start behind it.
import fs from "node:fs";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Autos } from "../mods/ws-switcher/phone/autos.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Taker } from "../mods/ws-switcher/phoneasks.js";
import { write } from "../mods/ws-switcher/phone/book.js";

const homes = [];
process.on("exit", () => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
export const PHONE = { id: "p0123456789", name: "Phone" };
export const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
export function put(f, t) { fs.mkdirSync(f.replace(/\/[^/]*$/, ""), { recursive: true }); fs.writeFileSync(f, typeof t === "string" ? t : JSON.stringify(t)); }

// at: one that somebody else made, and takes away again.
export function home({ at } = {}) {
  const h = at ?? fs.realpathSync(fs.mkdtempSync("/tmp/p6-autos."));
  if (!at) homes.push(h);
  for (const ws of ["acme", "blog"]) { fs.mkdirSync(`${h}/work/${ws}/app`, { recursive: true }); put(`${h}/.herdr/workspaces/${ws}/workspace.jsonc`, { name: ws, root: `${h}/work/${ws}` }); }
  put(`${h}/.herdr/phone/hostkey`, "ssh-ed25519 AAAA\n");
  fs.mkdirSync(`${h}/.herdr/workspaces/.inbox`, { recursive: true });
  return h;
}
export const auto = (h, ws, name, front = {}, body = "Look at it") => put(ws === "*" ? `${h}/.herdr/automations/${name}.md` : `${h}/.herdr/workspaces/${ws}/automations/${name}.md`, `---\n${Object.entries(front).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n${body}\n`);

// The runner as its files show it: on or off, and what it published.
export function runner(h, { on = true, at = Date.now(), pid = 4242, runs = [], automations = {} } = {}) {
  put(`${h}/.herdr/runner/switch`, on ? "on\n" : "off\n");
  put(`${h}/.herdr/runner/alive`, { at, pid, rev: 1 });
  write(`${h}/.herdr/runner/state.json`, JSON.stringify({ rev: 1, runs, automations, prs: {}, automationsAt: at }));
}
export const state = (h) => JSON.parse(text(`${h}/.herdr/runner/state.json`) ?? "{}");

// One start of the part for phones over this home. off: the workspaces that are switched off.
export function part(h, { off = [], wait, signKey = "none" } = {}) {
  const logs = [], reads = new Reads({ home: h, appHome: `${h}/.config/herdr-app`, options: () => ({ off: new Set(off), was: {}, loose: false }), socket: () => null, bin: "/none", node: process.execPath, log: (...a) => logs.push(a.join(" ")) });
  const { gate } = reads, looked = [];
  gate.looked = { note: (x) => looked.push(x), drop: (_p, n) => looked.push({ dropped: n }) };
  const presses = new Presses({ file: `${h}/.herdr/phone/sets.jsonl`, gate, phones: () => [PHONE] });
  const does = new Does({ gate, presses, book: { phones: () => [{ id: PHONE.id, signKey, confirmed: true }] }, dir: `${h}/.herdr/phone`, refuses: () => null, log: (...a) => logs.push(a.join(" ")) });
  const autos = new Autos({ reads, does, home: h, wait, log: (...a) => logs.push(a.join(" ")) });
  const line = { over: false, onEnd() {} };
  const ask = async (call, args = {}) => { const b = await gate.answer(PHONE, gate.by.get(call), call, 7, args, line, Date.now()), o = JSON.parse(b.subarray(5).toString("utf8")); return o.error ? { error: o.error } : o.ok; };
  const start = () => { for (const x of presses.open()) presses.settle(x); autos.start(); };
  return { h, reads, gate, does, presses, autos, ask, start, logs, looked, off };
}

// Whoever runs automations: it takes what's asked, and puts a run into what it publishes, unless `start` says something else.
export function takes(h, { start, by = { pid: 4242 } } = {}) {
  const did = [], dir = `${h}/.herdr/workspaces/.inbox`;
  const t = new Taker({ dir: () => dir, list: async (d) => fs.readdirSync(d), read: async (f) => text(f), put: async (f, x) => write(f, x), move: async (a, b) => { try { fs.renameSync(a, b); return true; } catch { return false; } }, by: () => by })
    .on("run", async (ask, say) => {
      did.push(ask);
      if (start) { const r = await start(ask, say); if (r) return r; }
      const s = state(h), id = `${Date.now()}-n0www`;
      runner(h, { ...s, runs: [{ id, ws: ask.workspace, name: ask.name, at: Date.now(), why: "Started by hand on a phone", status: "running", kind: "shell", ask: `${ask.phone}-${ask.act}` }, ...(s.runs ?? [])] });
      return { is: "in", run: id };
    });
  const timer = setInterval(() => t.look(), 20);
  timer.unref();
  return { did, stop: () => clearInterval(timer), look: () => t.look() };
}
