// A Mac's part that ends in the middle of sending a card's steps: once it waits, once "going" is on the disk, or by the test's hand. "run": it
// starts an agent with the steps that nobody was there for, and ends by the test's hand too.
import { CARD, part } from "./phone-back-world.mjs";
import { until } from "./phone-start-world.mjs";
const [, , h, act, was, point] = process.argv, { m, backs } = part(h), l = m.line(), keep = backs.keep.bind(backs), end = () => process.kill(process.pid, "SIGKILL");
// The test itself can be ended hard: this ends with it.
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent) process.exit(1); }, 500).unref();
backs.keep = () => { keep(); if (backs.list.some((r) => r.state === point)) end(); };
await until(() => m.reads.engine.state === "running");
const r = m.ask(l, "card_back", { card: CARD, was, act });
if (point === "run") await m.starts1(l, "agent claude", { task: (await r).task });
