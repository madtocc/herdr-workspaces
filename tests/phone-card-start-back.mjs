// A card's steps that nobody was there for (phone/back.js), sent to a new agent (phone/start.js), with what the Mac owes that card
// (phone/owes.js) as worker.js puts them together. Used by phone-card-start-more.test.mjs, and run by it as the program that is ended:
//   node phone-card-start-back.mjs <home> <act> <the steps' sum> <point>: right "before run" is on the disk, right "after run", or "after answer".
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { CARD, part as backPart, world as backWorld } from "./phone-back-world.mjs";
import { until } from "./phone-start-world.mjs";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { Owes } from "../mods/ws-switcher/phone/owes.js";

export function owing(p) {
  const { m, cards } = p;
  m.start.locks.take = (ws, name, token) => cards.lock(ws, name, token);
  const owes = m.start.owes = new Owes({
    file: `${m.dir}/owes.json`, put: new CardPut({ reads: m.reads, refuses: () => null }), once: (a) => cards.once(a), terminal: (o) => m.start.terminal(o), none: (o) => ["no", "void"].includes(m.presses.of(o)?.state), running: () => m.reads.engine.state === "running",
    live: (id) => Boolean(m.reads.engine.terminals.get(id)?.live), log: (...a) => m.logs.push(a.join(" ")), each: 200,
  });
  const timer = setInterval(() => { owes.look(); m.start.look(); p.backs.look(); }, 50);
  return { owes, ends() { clearInterval(timer); owes.stop(); } };
}
export async function world() {
  const w = await backWorld({ part: false }), { begin, stop } = w;
  w.begin = async () => { await begin(); w.o?.ends(); w.o = owing(w); };
  w.stop = async () => { w.o?.ends(); await stop(); };
  w.owed = () => { try { return JSON.parse(fs.readFileSync(`${w.h}/.herdr/phone/owes.json`, "utf8")).list; } catch { return []; } };
  w.field = (k) => new RegExp(`^${k}: "?(.*?)"?$`, "m").exec(w.text())?.[1] ?? null;
  w.lock = () => w.cards.starting("acme", CARD);
  w.e.plays = (t) => { t.pid = process.pid; }; // one that's there, for the lock
  return w;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , h, act, was, point] = process.argv, p = backPart(h), { m } = p, l = m.line(), { owes } = owing(p), end = () => process.kill(process.pid, "SIGKILL"), write = m.presses.write.bind(m.presses);
  m.presses.write = (...a) => { const hit = JSON.stringify(a).includes('"begun"'); if (hit && point === "before run") end(); const r = write(...a); if (hit && point === "after run") end(); return r; };
  if (point === "after answer") owes.runs = end;
  await until(() => m.reads.engine.state === "running");
  const { task } = await m.ask(l, "card_back", { card: CARD, was, act });
  await m.starts1(l, "agent claude", { task });
  setTimeout(() => { console.error(`${point} never came`, m.logs); process.exit(20); }, 20000); // not 9: endOf() takes that for one that was killed
}
