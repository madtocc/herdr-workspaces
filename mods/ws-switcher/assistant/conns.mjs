#!/usr/bin/env node
// What a Claude account has for an agent to use, for the assistant's Setup and its Start card. Names only, no model turn, and no
// connector's tool is called.
//
//   node conns.mjs list <account>    -> { "servers": [{ "name", "state" }] }, from `claude mcp list`
//   node conns.mjs tools <account> [rules]
//                                    -> { "servers", "names" }: a run ended at its first line, before any turn. names: the tools of
//                                       Slack, Gmail and Google Calendar, as Claude calls them, and of the servers whose rules are
//                                       given (comma-separated): those of the three known by their address
import { mcpList, probe } from "../connectors/claude.js";
import { parseList, connectorsOf } from "../usesfacts.js";

const [what, account, known = ""] = process.argv.slice(2);
try {
  let out;
  if (what === "list") {
    const text = await mcpList(account), servers = parseList(text);
    // Something was listed that isn't understood: no list, rather than one with a connector missing.
    if (!servers.length && !/no mcp servers/i.test(text)) throw new Error("no list");
    out = { servers };
  } else if (what === "tools") {
    const p = await probe(account, { timeout: 40000 }), rules = [...connectorsOf(p.servers).filter((c) => c.read).flatMap((c) => c.rules), ...known.split(",").filter(Boolean)];
    out = { servers: p.servers.map((s) => ({ name: s.name, state: s.status === "connected" ? "ok" : /auth/i.test(s.status) ? "auth" : "failed" })), names: p.tools.filter((t) => rules.some((r) => t.startsWith(`${r}__`))) };
  } else throw new Error("usage: conns.mjs list|tools <account>");
  process.stdout.write(`${JSON.stringify(out)}\n`);
} catch (e) { process.stderr.write(`conns: ${e?.kind ?? "failed"}\n`); process.exitCode = 1; }
