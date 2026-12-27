// A Mac's part that ends in the middle of a start: before it's written down ("before"), right after ("begun"), or by the test's hand.
import { mac } from "./phone-start-world.mjs";
const [, , h, point, who, task] = process.argv, m = mac(h), l = m.line(), begin = m.presses.begin.bind(m.presses), end = () => process.kill(process.pid, "SIGKILL");
const a = await m.asks(l, who, { task });
if (point === "before") m.presses.begin = end;
if (point === "begun") m.presses.begin = (...x) => { begin(...x); end(); };
process.stdout.write(`${JSON.stringify(a)}\n`, async () => { await m.ask(l, "start", { text: a.text, task: a.task }); });
