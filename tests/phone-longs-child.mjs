// Two programs for phone-longs.test.mjs. "job": longjob.js with a job of the tests' own. "worker": the part for phones as far as a press of
// it goes, in a program that can be killed.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "../mods/ws-switcher/phone/longjob.js";
import { Longs } from "../mods/ws-switcher/phone/longs.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";

const FILE = fileURLToPath(import.meta.url), lines = (f) => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean); } catch { return []; } };
// The deed: one line in `deeds`, begun with one in `began`, and while there's a file `hold` it isn't through.
const DEED = 'echo x >> "$1/began"; while [ -e "$1/hold" ]; do sleep 0.05; done; echo "$2" >> "$1/deeds"; echo "a word of it"; echo "in $HOME/x" >&2; exit "${3:-0}"';
export const JOB = {
  keys: ({ thing }) => [`git:${thing}`], steps: ["looks", "works"], caps: { works: 20000 },
  async run(work) {
    const { folder: at, thing, code = 0 } = work.job;
    work.step("works");
    const r = await work.run("/bin/sh", ["-c", DEED, "sh", at, thing, String(code)], { one: true, ...(work.job.cap && { cap: work.job.cap }) });
    if (r.late) return { is: "no", why: "late", late: true, stands: { branch: "main" } };
    return r.code === 0 ? { is: "in", said: work.said(r.stdout), owed: undefined } : { is: "no", why: "hook", code: r.code, lines: work.lines(r.stdout) };
  },
  async look(work) {
    if (fs.existsSync(`${work.job.folder}/away`)) return { later: true };
    return lines(`${work.job.folder}/deeds`).includes(work.job.thing) ? { is: "in" } : { is: "unsure", stands: { branch: "main", ahead: 1 } };
  },
};
export const PHONES = [{ id: "p0123456789", name: "One" }, { id: "p1123456789", name: "Two" }];
export function part(h, more = {}) {
  const dir = `${h}/.herdr/phone`, calls = new Map(), notes = [], nudges = [], on = more.on ?? ["acme"];
  fs.mkdirSync(dir, { recursive: true });
  const gate = { add: (n, _k, fn) => calls.set(n, fn), look: () => ({ on: on.map((id) => ({ id })) }), nudge: (...a) => nudges.push(a.join(" ")), looked: { note: (x) => notes.push(x), drop() {} } };
  const presses = new Presses({ file: `${dir}/sets.jsonl`, gate, phones: () => PHONES });
  const does = new Does({ gate, presses, book: { phones: () => PHONES.map((p) => ({ ...p, signKey: "k", confirmed: true })) }, dir, refuses: () => null });
  const longs = new Longs({ gate, does, dir, home: h, program: FILE, keeps: () => {}, times: { tick: 40, again: 100, ...more.times } });
  longs.kind("commit", { ...JOB, ...more.kind });
  const press = (act, thing, { phone = PHONES[0], job = {}, wait = 15000 } = {}) => does.once({ phone, ws: "acme", what: "commit", act, asked: thing, wait },
    async (run) => longs.go(run, { ws: "acme", keys: JOB.keys({ thing }), job: { folder: h, thing, ...job }, look: { what: "commit", on: "Shop · main", how: "1 files" } }));
  const start = () => { for (const x of presses.open()) presses.settle(x); longs.start(); };
  return { h, dir, on, notes, nudges, presses, does, longs, press, start, did: (act, phone = PHONES[0]) => calls.get("act_did")(phone, { ws: "acme", act }), lines: (f) => lines(`${h}/${f}`), folder: (act, phone = PHONES[0]) => `${dir}/longs/${phone.id}-${act}` };
}
if (process.argv[1] === FILE) {
  if (process.argv[2] === "worker") { const p = part(process.env.HOME, { times: { until: Number(process.argv[5]) || 15000 } }); if (process.argv[6]) p.longs.begins = () => process.kill(process.pid, "SIGKILL"); await p.press(process.argv[3], process.argv[4]); }
  else await main({ commit: JOB }, process.argv.slice(2));
}
