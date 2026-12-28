// `hc get <terminal> --json` for a program that the Mac's part for phones runs (sliceback.js), and nothing else of hc: the terminal as the
// engine has it, asked over its socket (HC_SOCKET). The real hc starts Herdr's engine when none runs, and one that's begun from there would
// have neither the person's PATH nor their keychain. It ends as hc does: 0 with
// the terminal's JSON, 3 when there's no such terminal, 1 when nobody could be asked.

import { Wire } from "./wire.js";

const [verb, terminal, ...more] = process.argv.slice(2), wire = new Wire(process.env.HC_SOCKET ?? "");
let code = 1;
if (verb === "get" && terminal && more.join() === "--json" && process.env.HC_SOCKET) {
  try {
    const t = await (await wire.connect()).call("terminal.get", { terminal }, (r) => r);
    if (t && typeof t === "object") { process.stdout.write(`${JSON.stringify(t)}\n`); code = 0; }
  } catch (e) { if (e?.kind === "not_found") code = 3; }
  wire.close();
}
process.exitCode = code;
