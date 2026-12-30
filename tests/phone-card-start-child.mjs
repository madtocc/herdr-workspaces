// A Mac's part that ends in the middle of a card's start, right before or right after a step is on the disk, while the script runs, or
// right after the agent's answer. "off in script": it's switched off and ends by itself. node phone-card-start-child.mjs <home> <point> <text>.
import { part } from "./phone-card-start-world.mjs";
import { until } from "./phone-start-world.mjs";
const [, , h, point, text] = process.argv, end = () => process.kill(process.pid, "SIGKILL"), m = part(h), l = m.line();
await until(() => m.reads.engine.state === "running");
const at = (o, k, name, when) => { const was = o[k].bind(o); o[k] = (...a) => { const hit = JSON.stringify(a).includes(name); if (hit && when === "before") end(); const r = was(...a); if (hit && when === "after") end(); return r; }; };
const [when, step] = point.split(" ");
if (["tree", "setup", "run"].includes(step)) at(m.presses, "write", `"step":"${step}"`, when);
if (point === "in script") setTimeout(() => setInterval(async () => { const fs = await import("node:fs"); if (fs.existsSync(`${h}/begun`)) end(); }, 10), 0);
if (point === "off in script") setTimeout(() => setInterval(async () => { const fs = await import("node:fs"); if (fs.existsSync(`${h}/begun`)) { await m.ends(); process.exit(0); } }, 10), 0);
if (point === "before owed") m.owes.add = end; // the card's lock counts without a process by then
if (point === "after answer") m.owes.runs = end;
if (point === "after card") m.owes.ends = end;
await m.ask(l, "start", { text }).catch(() => {}); // switched off, its line ends without an answer
setTimeout(() => { console.error(`${point} never came`, m.logs); process.exit(20); }, 20000); // not 9: endOf() takes that for one that was killed
