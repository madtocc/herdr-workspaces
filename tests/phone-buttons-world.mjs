// The part for phones over a made-up home and an engine of its own, as far as run buttons need it. phone-buttons.test.mjs makes both. As a
// program it's a worker to be killed: node phone-buttons-world.mjs <home> <socket> <env> <press> <before|after>
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Starts } from "../mods/ws-switcher/phone/starts.js";
import { Buttons } from "../mods/ws-switcher/phone/buttons.js";
import { ButtonRun } from "../mods/ws-switcher/phone/buttonrun.js";
import { KeptTexts } from "../mods/ws-switcher/phone/keptexts.js";
import { hold } from "../mods/ws-switcher/cardhold.js";

const SCRIPT = fileURLToPath(new URL("../mods/ws-switcher/runbutton.sh", import.meta.url)), ONCE = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-once", import.meta.url));
export const PHONES = ["p0123456789", "p1111111111"].map((id) => ({ id, name: "Phone" }));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, ms = 6000) => { for (const by = Date.now() + ms; Date.now() < by; await pause(50)) { const v = await f(); if (v) return v; } throw new Error(`waited in vain: ${f}`); };

// A new one of the part for phones over the same home, as after a restart.
export async function part({ h, sock, env, point = "none" }, { off = [], ...more } = {}) {
  const logs = [], log = (...a) => logs.push(a.join(" ")), offs = new Set(off);
  const reads = new Reads({ home: h, appHome: `${h}/.config/herdr-app`, options: () => ({ off: offs, was: {}, loose: false }), socket: () => sock, bin: "/none", node: process.execPath, log }), { gate } = reads, looked = [];
  gate.looked = { note: (x) => looked.push(x), drop() {} };
  const presses = new Presses({ file: `${h}/.herdr/phone/sets.jsonl`, gate, phones: () => PHONES, log });
  const does = new Does({ gate, presses, book: { phones: () => PHONES.map((p) => ({ id: p.id, signKey: point, confirmed: true })) }, dir: `${h}/.herdr/phone`, refuses: () => null, log });
  const buttons = new Buttons({ reads, starts: new Starts({ reads, home: h, appHome: `${h}/.config/herdr-app`, log }), home: h, log });
  const once = (args) => new Promise((ok) => { const p = spawn("/bin/sh", [ONCE, ...args], { env }); let stdout = "", stderr = ""; p.stdout.on("data", (b) => { stdout += b; }); p.stderr.on("data", (b) => { stderr += b; }); p.on("close", (code) => ok({ code, stdout, stderr })); });
  const locks = [], lock = async (ws, card, by = "phone") => { const l = await hold({ once, own: process.pid }, { ws, card, by }); locks.push(l); return l; };
  const run = new ButtonRun({ reads, does, buttons, texts: new KeptTexts({ dir: `${h}/.herdr/phone/allowed` }), lock, script: SCRIPT, home: h, grace: [600, 600, 2000], log, ...more });
  const line = { over: false, onEnd() {} };
  const ask = async (c, args = {}, phone = PHONES[0]) => { const b = await gate.answer(phone, gate.by.get(c), c, 7, { ws: "acme", ...args }, line, Date.now()), o = JSON.parse(b.subarray(5).toString("utf8")); return o.error ? { error: o.error } : o.ok; };
  reads.engine.start();
  await until(() => reads.engine.state === "running" && reads.engine.spaces !== undefined);
  for (const x of presses.open()) presses.settle(x);
  const p = { reads, gate, does, buttons, run, ask, logs, looked, lock, offs, over() { buttons.stop(); reads.engine.stop(); return Promise.all(locks.splice(0).map((l) => l.free())); /* its process would be gone */ } };
  return p;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  setTimeout(() => process.exit(2), 20000); // whoever was to kill it may be gone itself
  const [h, sock, env, press, when] = process.argv.slice(2), p = await part({ h, sock, env: JSON.parse(env) }), dial = p.buttons.dial.bind(p.buttons);
  p.buttons.dial = async () => { const w = await dial(), c = w.call.bind(w); w.call = async (m, a, t) => { if (m !== "terminal.run") return c(m, a, t); if (when === "after") await c(m, a, t); fs.writeSync(1, "now\n"); return new Promise(() => {}); }; return w; };
  fs.writeSync(1, JSON.stringify(await p.ask("button_do", JSON.parse(press)))); // it isn't to get here
  process.exit(1);
}
