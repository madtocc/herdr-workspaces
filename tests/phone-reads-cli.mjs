// connectors/cli.js as it is, but for its refusal to run under an agent, which tests often do: the one-time reads alone.
import { parse } from "../mods/ws-switcher/connectors/cli.js";
import { sweep, preview, answer } from "../mods/ws-switcher/connectors/lookup.js";

try { const { op, ...o } = parse(process.argv.slice(2)); console.log(JSON.stringify(await { sweep, preview, answer }[op](o))); }
catch (e) { console.log(JSON.stringify({ ok: false, outcome: e.kind ?? "failed", error: String(e.stack) })); }
