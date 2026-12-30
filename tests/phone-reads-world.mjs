// A made-up Mac on which an agent asks for a one-time read, with the real herdr-ws-connector request. gh is a stand-in first on the
// PATH, so no account is ever read; what it was asked for is in gh.log.
import fs from "node:fs";
import { spawn } from "node:child_process";
import crypto, { createDecipheriv } from "node:crypto";
import { fileURLToPath } from "node:url";
import { demo, phone, put, until, wait } from "./phone-away-world.mjs";
import { ANN, BEN, MAC, keys } from "./phone-start-world.mjs";
import { Alerts } from "../mods/ws-switcher/phone/alerts.js";
import { Accounts } from "../mods/ws-switcher/phone/accounts.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Reads1 } from "../mods/ws-switcher/phone/reads1.js";
import { messageOf } from "../mods/ws-switcher/actsigned.js";
import { parseConnections } from "../mods/ws-switcher/connfacts.js";
import { startOf } from "../mods/ws-switcher/connectors/lookup.js";

export { until, wait, put, ANN, BEN };
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const CLI = at("./phone-reads-cli.mjs"), ACCOUNT = "c-4k2m9x7q";
export const GH = `#!/bin/sh
case "$1" in auth) echo made-up-token; exit 0;; esac
for last; do :; done
echo "$last" >> "$HOME/gh.log"
case "$last" in
  user) echo '{"id":101,"login":"ann"}';;
  */pulls*) sleep "$(cat "$HOME/gh.slow" 2>/dev/null || echo 0)"; echo '[{"number":7,"state":"open","title":"Gift cards","created_at":"2026-12-01T10:00:00Z","user":{"login":"ben"},"requested_reviewers":[{"id":101}],"base":{"repo":{"id":55}}}]';;
  *none*) echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1;;
  *) echo '{"id":55,"full_name":"acme/store"}';;
esac
`;
export const connection = (more = {}) => ({ id: ACCOUNT, service: "github", name: "Acme", via: { kind: "gh", login: "ann" }, identity: { user: "101", userName: "ann" }, status: "connected", connectedAt: 1, verifiedAt: 1, ...more });
export const file = (h, ws, name = "requests.json") => `${h}/.herdr/connectors/${ws}/${name}`;
export const requests = (h, ws = "acme") => { try { return JSON.parse(fs.readFileSync(file(h, ws), "utf8")).requests; } catch { return []; } };
// The connectors' own lock (store.js withLock), taken without waiting in between: a read that still ends in a process of its own writes the same file,
// and without it one of the two would be lost.
const locked = (h, fn) => {
  const lock = `${h}/.herdr/connectors/.lock`, until = Date.now() + 10000;
  fs.mkdirSync(`${h}/.herdr/connectors`, { recursive: true, mode: 0o700 });
  for (;;) try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== "EEXIST" || Date.now() > until) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
  try { return fn(); } finally { fs.rmdirSync(lock); }
};
export const change = (h, id, fn, ws = "acme") => locked(h, () => put(file(h, ws), { v: 1, requests: requests(h, ws).map((r) => (r.id === id ? { ...r, ...fn(r) } : r)) }));
export const reads = (h) => { try { return fs.readFileSync(`${h}/gh.log`, "utf8").split("\n").filter((l) => l.includes("/pulls")).length; } catch { return 0; } };

export async function world({ alerts = false } = {}) {
  const d = demo(), { h } = d, kids = [], made = [];
  put(`${h}/bin/gh`, GH); fs.chmodSync(`${h}/bin/gh`, 0o755);
  put(`${h}/bin/claude`, "#!/bin/sh\nexit 1\n"); fs.chmodSync(`${h}/bin/claude`, 0o755);
  put(`${h}/.herdr/phone/path`, `${h}/bin`);
  put(`${h}/.herdr/workspaces/.index`, ["acme", "blog", "globex"].map((w) => `dir\t${w}\t${h}/work/${w}\troot\n`).join(""));
  for (const w of ["acme", "blog"]) put(file(h, w, "connections.json"), { v: 2, connections: [connection()], pending: [] });
  const p = await phone(d, { engine: true }), { m, e } = p;
  e.spaces.push({ id: "s-blog", name: "blog", folder: `${h}/work/blog`, tabs: [{ id: "blog-tab1", name: "Tab 1", root: {} }] });
  put(`${h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { "s-acme": "acme", "s-blog": "blog" } });
  m.reads.shows.cli = CLI;
  const w = {
    d, h, p, m, e, kids,
    // An agent in a terminal asks. in: the workspace its terminal stands in; from: the one whose folder it asks from.
    asks: async ({ in: ws = "acme", from = ws, what = "acme/store", limit = "5", bound = true, read = ["github", "reviews"], more = [] } = {}) => {
      const before = new Set(requests(h, from).map((r) => r.id));
      const t = e.add({ cwd: `${h}/work/${ws}`, argv: ["claude"], labels: { "herdr.space": `s-${ws}`, "herdr.tab": `${ws}-tab1` } });
      e.says(t, "working");
      const kid = spawn(process.execPath, [at("../mods/ws-switcher/connectors/request.js"), "request", ...read, "--in", what, "--limit", limit, ...more], { cwd: `${h}/work/${from}`, env: { HOME: h, PATH: "/usr/bin:/bin", HC_TERMINAL_ID: t.address }, stdio: ["ignore", "pipe", "ignore"] });
      let out = "";
      kid.stdout.on("data", (b) => { out += b; });
      kids.push(kid);
      if (bound) t.pid = kid.pid; // the terminal's own process
      e.tell("created", t.address, t);
      const r = await until(() => requests(h, from).find((x) => !before.has(x.id)), 15000);
      return { t, kid, id: r.id, at: r.at, request: () => requests(h, from).find((x) => x.id === r.id), said: () => (out.trim() ? JSON.parse(out) : null) };
    },
    window: (on, pid = process.pid) => { const f = `${h}/.herdr/windows/w1.json`; if (on) put(f, { key: "w1", main: true, at: Date.now(), pid }); else fs.rmSync(f, { force: true }); },
    leaves: async () => { p.line.end(); await until(() => !m.reads.on); },
    end: async () => { for (const k of kids) k.kill("SIGKILL"); for (const f of made) await f(); await p.close(); },
  };
  if (alerts) await ring(w, made);
  return w;
}
function open({ s }, key) {
  const b = Buffer.from(s, "base64url"), c = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), b.subarray(1, 13));
  c.setAAD(Buffer.from(`herdr-alert 1 ${BEN.id}`)); c.setAuthTag(b.subarray(-16));
  const t = Buffer.concat([c.update(b.subarray(13, -16)), c.final()]);
  return JSON.parse(t.subarray(2, 2 + t.readUInt16BE(0)));
}
// Alerts are on for a phone, and what's sent is kept instead.
async function ring(w, made) {
  const { p, h } = w, sent = [], sender = { to: {}, worked: true, ready: () => null, project: async () => ({ project: "made", app: "a", key: "k", sender: "s" }), send: async (_f, make) => { const it = await make(); if (it) sent.push({ ...it, at: Date.now() }); return it ? { ok: true } : { none: true }; }, stop() {}, calls: 0 };
  const a = new Alerts({ file: `${p.m.dir}/alerts.json`, home: h, reads: p.m.reads, lives: {}, phones: () => [ANN, BEN], refuses: () => null, sender, log: (...x) => p.m.logs.push(x.join(" ")) });
  a.start(); a.set(true);
  let key;
  await until(async () => { const r = await p.m.ask(p.line, "alerts_here", { fid: "made-up", fresh: true, kinds: { asks: true, specs: true, runs: true, done: true }, off: [], quiet: false, bare: false, may: true, held: false, slowed: null }, BEN); key = r?.key ?? key; return key; }, 30000);
  const beat = setInterval(() => a.look(), 1000);
  w.bodies = () => sent.map((x) => ({ kind: x.kind, at: x.at, ...open(x, key) }));
  w.rang = (name) => w.bodies().filter((b) => (b.list ?? []).some((x) => x.to?.read === name && x.ring));
  w.stands = (name) => (w.bodies().at(-1)?.list ?? []).some((x) => x.to?.read === name);
  made.push(async () => { clearInterval(beat); await a.stop(); });
}
// Slack and Google Calendar through a Claude account, with a stand-in for claude first on the PATH: what it finds is `there`.
const CLAUDE = at("./phone-reads-claude.mjs");
export const SLACK = "c-7h3n5p2d", CALENDAR = "c-9w4r8t6y";
export function claude(w, there) {
  const c = (id, service, name, identity) => ({ id, service, name, via: { kind: "claude", account: "main" }, identity, status: "connected", connectedAt: 1, verifiedAt: 1 });
  put(file(w.h, "acme", "connections.json"), { v: 2, connections: [c(SLACK, "slack", "Acme Slack", { team: "acme", teamName: "Acme", user: "U0ANN00001", userName: "ann" }), c(CALENDAR, "googlecalendar", "Acme Calendar", { user: "ann@example.com" })], pending: [] });
  put(`${w.h}/claude.json`, { slack: { channels: [], said: {} }, calendar: { calendars: [], events: {} }, ...there });
  put(`${w.h}/bin/claude`, `#!/bin/sh\nexec "${process.execPath}" "${CLAUDE}" "$@"\n`);
}
// The tools that the stand-in called, in order.
export const called = (h) => { try { return fs.readFileSync(`${h}/claude.log`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
// As lookup.js has it of an account when something was found on it.
const printOf = (v) => { const c = parseConnections(JSON.stringify({ v: 2, connections: [v] })).file.connections[0]; return crypto.createHash("sha256").update(JSON.stringify([c.id, c.via, c.identity.team, c.identity.user, c.status])).digest("hex").slice(0, 24); };

// The calls as worker.js puts them together, with a phone's own key, and an agent's request put there by hand: a terminal and a process that lives.
export async function pressing(opts) {
  const w = await world(opts), { m, h, e } = w, K = { [ANN.id]: keys(), [BEN.id]: keys() }, shut = new Map(), whys = [];
  const accounts = new Accounts({ home: h, dir: m.dir }), book = { phones: () => [ANN, BEN].map((p) => ({ ...p, signKey: K[p.id].signKey })) };
  const start = () => {
    for (const c of ["act_did", "read_one", "read_pick", "read_allow", "read_deny"]) m.reads.gate.by.delete(c);
    const presses = new Presses({ file: `${m.dir}/sets.jsonl`, gate: m.reads.gate, phones: () => [ANN, BEN] }), does = new Does({ gate: m.reads.gate, presses, book, dir: m.dir, refuses: (id) => shut.get(id) ?? null, log: (...x) => whys.push(x.join(" ")) });
    w.calls = new Reads1({ gate: m.reads.gate, reads: m.reads, does, rows: (ws) => accounts.rows(ws), log: (...x) => whys.push(x.join(" ")) });
    w.presses = presses;
  };
  start();
  const kid = spawn("/bin/sleep", ["600"], { stdio: "ignore" }), t = e.add({ cwd: `${h}/work/acme`, argv: ["claude"], labels: { "herdr.space": "s-acme", "herdr.tab": "acme-tab1" } });
  w.kids.push(kid); t.pid = kid.pid; e.tell("created", t.address, t); e.says(t, "working");
  let n = 0;
  Object.assign(w, {
    start, K, shut, whys, t, kid,
    // One that was looked at, with one repository found on the account.
    waits: (more = {}) => { const now = Date.now(), r = { id: `rq-made${String(++n).padStart(6, "0")}`, ws: "acme", agent: "claude", terminal: t.address, pid: kid.pid, pidStart: startOf(kid.pid), service: "github", op: "reviews", in: "acme/store", limit: 5, at: now, expiresAt: now + 600000, state: "pending", shownBy: `${process.pid}@${startOf(process.pid)}`, connection: ACCOUNT, account: "Acme", resource: { id: "55", name: "acme/store" }, print: printOf(connection()), ...more }; locked(h, () => put(file(h, "acme"), { v: 1, requests: [...requests(h), r] })); return r.id; },
    page: (id, phone = ANN) => m.ask(w.p.line, "read_one", { read: id }, phone),
    signs: (page, id, { phone = ANN, by = phone, limit = page.limit, n: act = crypto.randomBytes(8).toString("hex"), at = Date.now(), ...more } = {}) => {
      const b = messageOf({ do: "read", ws: "acme", item: id, seen: page.seen ?? "0".repeat(64), account: page.pick?.account ?? ACCOUNT, limit, mac: MAC, phone: phone.id, at, n: act, ...more });
      return { act, text: b.toString("base64"), sig: crypto.sign("sha256", b, K[by.id].privateKey).toString("base64") };
    },
    // On a line of its own: the calls of one name wait for each other on one line.
    allow: ({ text, sig }, phone = ANN) => m.ask(m.line(), "read_allow", { text, sig }, phone),
    deny: (id, phone = ANN, act = crypto.randomBytes(8).toString("hex")) => m.ask(m.line(), "read_deny", { read: id, act }, phone),
    did: (act, phone = ANN) => m.ask(m.line(), "act_did", { act }, phone),
    one: (id) => requests(h).find((r) => r.id === id),
  });
  await until(async () => { const id = w.waits(), p = await w.page(id); change(h, id, () => ({ state: "expired", endedAt: 1 })); return p.seen; }, 20000);
  return w;
}
