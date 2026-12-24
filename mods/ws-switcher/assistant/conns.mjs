#!/usr/bin/env node
// What a Claude account has for an agent to use, for the assistant's Setup, its Start card and a start. Names only, no model turn,
// and no connector's tool is called.
//
//   node conns.mjs list <account> [folder]    -> { "servers": [{ "name", "state", "kind"?, "project"? }] }, from `claude mcp list`:
//                                       the account's own, or what an agent started in the folder has. project: the folder's
//                                       mark, on the servers that are that project's own
//   node conns.mjs tools <account> [folder]   -> { "servers", "names" }: the same list, then a run ended at its first line, before
//                                       any turn. names: the tools of every Slack, Gmail and Google Calendar in it, as Claude
//                                       calls them; null when that run didn't start
//   both: { "servers": null, "why": "trust" } for a folder that Claude doesn't trust yet. Nothing is started there, and nothing is
//                                       trusted or approved from here: Claude asks the person itself, in the agent's tab
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mcpList, probe, envFor } from "../connectors/claude.js";
import { parseList, connectorsOf, folderMark, rulesOf, kindIn, kindByName } from "../usesfacts.js";

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const names = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o) : []);
// The folders Claude goes by for one (measured with 2.1.354): it and those above it, up to the top of its repo; for a worktree the
// main checkout too. Without a repo, all of those above.
function placesOf(folder) {
  const out = [];
  for (let d = fs.realpathSync(folder); ; d = path.dirname(d)) {
    out.push(d);
    const git = fs.statSync(path.join(d, ".git"), { throwIfNoEntry: false });
    if (git) {
      const main = git.isFile() ? /^gitdir: (.+)\/\.git\/worktrees\/[^/]+\s*$/.exec(fs.readFileSync(path.join(d, ".git"), "utf8"))?.[1] : null;
      return main ? [...out, path.resolve(d, main)] : out;
    }
    if (path.dirname(d) === d) return out;
  }
}
// Whether Claude trusts a folder, and the names of the servers that are that project's own. asked: those of its .mcp.json files, which
// Claude asks the person about; yours: those the person added themselves, for everywhere or for this project. Both { name: [server] }.
function projectOf(account, folder) {
  const dir = envFor(account).CLAUDE_CONFIG_DIR, set = json(path.join(dir || os.homedir(), ".claude.json")), all = set?.projects ?? {}, places = placesOf(folder);
  const asked = new Map(), yours = new Map(), add = (to, l) => { for (const n of names(l)) to.set(n, [...(to.get(n) ?? []), l[n]]); };
  for (let d = places[0]; ; d = path.dirname(d)) { add(asked, json(path.join(d, ".mcp.json"))?.mcpServers); if (path.dirname(d) === d) break; }
  add(yours, set?.mcpServers);
  for (const d of places) add(yours, all[d]?.mcpServers);
  return { trusted: places.some((d) => all[d]?.hasTrustDialogAccepted === true), own: new Set([...places.flatMap((d) => names(all[d]?.mcpServers)), ...asked.keys()]), asked, yours };
}
const endOf = (s) => String(s?.url ?? [s?.command ?? "", ...(Array.isArray(s?.args) ? s.args : [])].join(" ")).replace(/\s+/g, " ").trim();
// One server, written twice: also alike in what isn't listed, since a tool is often switched on there.
const same = (a, b) => JSON.stringify([endOf(a), a?.env ?? {}, a?.headers ?? {}]) === JSON.stringify([endOf(b), b?.env ?? {}, b?.headers ?? {}]);
// Whether Claude's list shows this name with the command or address of one of these servers. A ${VAR} in one stands for anything.
function shows(text, name, servers = []) {
  const flat = (s) => s.replace(/\s+/g, " ").trim();
  const like = (l, parts) => {
    const last = parts.length - 1;
    if (!last) return l === parts[0];
    let at = parts[0].length;
    if (!l.startsWith(parts[0])) return false;
    for (const x of parts.slice(1, last)) { const i = l.indexOf(x, at); if (i < 0) return false; at = i + x.length; }
    return l.length - parts[last].length >= at && l.endsWith(parts[last]);
  };
  const lines = text.split("\n").filter((l) => l.startsWith(`${name}: `)).map((l) => flat(l.slice(name.length + 2).replace(/ - [^-]*$/, "").replace(/ \((HTTP|SSE|WS)\)$/i, "")));
  return servers.some((s) => { const end = endOf(s); return Boolean(end) && lines.some((l) => like(l, end.split(/\$\{[^}]*\}/))); });
}
const UNTRUSTED = { servers: null, why: "trust" };

// { servers, text, project }: the list, what Claude printed and what the folder has.
async function look(account, folder) {
  const project = folder ? projectOf(account, folder) : null;
  if (project && !project.trusted) return UNTRUSTED;
  const text = await mcpList(account, { cwd: folder }), servers = parseList(text);
  if (folder && /folder not trusted/i.test(text)) return UNTRUSTED;
  // Something was listed that isn't understood: no list, rather than one with a connector missing.
  if (!servers.length && !/no mcp servers/i.test(text)) throw new Error("no list");
  return { servers: servers.map((s) => (project?.own.has(s.name) ? { ...s, project: folderMark(folder) } : s)), text, project };
}
async function list(account, folder) {
  const { servers, why } = await look(account, folder);
  return servers ? { servers } : { servers, why };
}
async function tools(account, folder) {
  const got = await look(account, folder);
  if (!got.servers) return got;
  // This run would start a .mcp.json server that nobody approved. Left out: every one that the list doesn't show as looked at, under
  // exactly its name and with its own command. A name can be written so that its line reads as another's, and one that the person has
  // a server of their own by is theirs in the list and the project's in this run, also when the two only differ in what isn't listed.
  const is = (n, l) => got.servers.some((s) => s.name === n && l.includes(s.state)), pending = got.servers.filter((s) => s.state === "pending").map((s) => s.name);
  const { asked = new Map(), yours = new Map() } = got.project ?? {}, theirs = (n) => shows(got.text, n, yours.get(n));
  const out = [...asked.keys()].filter((n) => is(n, ["pending"]) || !is(n, ["ok", "auth", "failed"]) || n.startsWith("claude.ai ") || theirs(n) || !shows(got.text, n, asked.get(n)));
  const off = [...new Set([...pending, ...out])];
  const p = await probe(account, { timeout: 40000, cwd: folder, off }).catch(() => null);
  if (!p) return { servers: got.servers, names: null };
  // This run had the person's of that name, and an agent gets the project's, now or as soon as it's approved in its tab: these aren't
  // its tools, so they can't be read.
  const unsure = out.filter((n) => yours.has(n) && !(theirs(n) && asked.get(n).every((s) => yours.get(n).some((y) => same(s, y))))).flatMap(rulesOf), seen = p.tools.filter((t) => !unsure.some((r) => t.startsWith(`${r}__`)));
  const more = p.servers.filter((s) => !got.servers.some((x) => x.name === s.name)).map((s) => ({ name: s.name, state: s.status === "connected" ? "ok" : /auth/i.test(s.status) ? "auth" : "failed" }));
  // One with a tool that says Slack, Gmail or Google Calendar is one of the three, whatever it's called.
  const byTools = (s) => rulesOf(s.name).flatMap((r) => p.tools.filter((t) => t.startsWith(`${r}__`)).map((t) => kindIn(t.slice(r.length + 2)))).find(Boolean);
  const servers = [...got.servers, ...more].map((s) => { const kind = s.kind ?? (kindByName(s.name) ? null : byTools(s)); return kind ? { ...s, kind } : s; }), rules = connectorsOf(servers).filter((c) => c.read).flatMap((c) => c.rules);
  return { servers, names: seen.filter((t) => rules.some((r) => t.startsWith(`${r}__`))) };
}

const [what, account, folder = ""] = process.argv.slice(2);
try {
  if (!["list", "tools"].includes(what) || !account) throw new Error("usage: conns.mjs list|tools <account> [folder]");
  process.stdout.write(`${JSON.stringify(await (what === "list" ? list : tools)(account, folder || null))}\n`);
} catch (e) { process.stderr.write(`conns: ${e?.kind ?? "failed"}\n`); process.exitCode = 1; }
