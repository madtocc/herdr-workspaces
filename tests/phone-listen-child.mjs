// The Mac's part that ends in the middle of a phone's press on Listen (phone-listen.test.mjs):
//   node phone-listen-child.mjs <home> before|after <act>
// before: the press is written down and the command isn't started. after: it was, and its answer doesn't leave.
import { mac, SPEC } from "./phone-listen-world.mjs";
import fs from "node:fs";

const [h, point, act] = process.argv.slice(2);
const m = await mac({ h, dir: `${h}/.herdr/phone`, folder: () => "" }), l = m.line();
const { command } = m.worker.listens;
m.worker.listens.command = async function (ws, words) {
  if (words[0] !== "start") return command.call(this, ws, words);
  if (point === "after") await command.call(this, ws, words);
  process.kill(process.pid, "SIGKILL");
  return new Promise(() => {});
};
if (!fs.existsSync(`${h}/bin/claude`)) throw new Error("no stand-in");
const shown = await m.listen(l);
await m.ask(l, "listen_start", m.signed(shown, { spec: SPEC, act }));
setTimeout(() => process.exit(1), 5000);
