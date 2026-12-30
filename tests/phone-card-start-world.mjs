// What the tests of a card's start from a phone stand on: a home with a repo, a stand-in engine (phone-start-world.mjs), the real lock
// command, real Git, and the Mac's part as worker.js puts it together. Used by phone-card-start.test.mjs and by its child, which is ended in the middle.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ANN, MAC, StandIn, TIMES, home, mac, number, sure, until } from "./phone-start-world.mjs";
import { GoesOn } from "../mods/ws-switcher/phone/goeson.js";
import { CardStarts } from "../mods/ws-switcher/phone/cardstarts.js";
import { CardRuns } from "../mods/ws-switcher/phone/cardrun.js";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { Owes } from "../mods/ws-switcher/phone/owes.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";

export const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" ? t : JSON.stringify(t)); };
const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "maintenance.auto=false", "-c", "gc.auto=0", "-c", "commit.gpgsign=false", ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
export const TOLD = { runs: { tick: 60, slept: 3000, renew: 60000, ends: 400, coming: 500 }, owes: 200 };

// The person's shell: zsh, as on a Mac, where there is one.
const SHELL = ["/bin/zsh", "/bin/bash"].find((f) => fs.existsSync(f));
// The Mac's part on a home that's there. Git, the script and the lock take more than the two seconds of an answer on a busy Mac, and then it's "running": a
// test about that gives an answer less time.
export function part(h, { now, times, runs = {}, shell = SHELL } = {}) {
  const m = mac(h, { ...(now && { now }), times: { ...TIMES, answer: 20000, ...times } }), log = (...a) => m.logs.push(a.join(" "));
  m.reads.papers.bin = `${h}/spec.js`;
  const goesOn = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h }), cards = new CardStarts({ reads: m.reads, starts: m.starts, goesOn, home: h, appHome: `${h}/.config/herdr-app`, log, times: { answer: 20000 } });
  const owes = m.start.owes = new Owes({
    file: `${m.dir}/owes.json`, put: new CardPut({ reads: m.reads, refuses: () => null }), once: (a) => cards.once(a), terminal: (o) => m.start.terminal(o), none: (o) => ["no", "void"].includes(m.presses.of(o)?.state), running: () => m.reads.engine.state === "running",
    live: (id) => Boolean(m.reads.engine.terminals.get(id)?.live), borrow: (fn) => m.reads.borrow(fn), log, each: TOLD.owes, ...(now && { now }),
  });
  const cardRuns = new CardRuns({ reads: m.reads, start: m.start, cards, owes, shell, home: h, log, times: { ...TOLD.runs, ...runs } });
  m.reads.board.startingOf = (ws, name) => cards.starting(ws, name);
  m.reads.board.owed = (ws, name) => owes.on(ws, name);
  const looked = []; m.reads.gate.looked = { note: (o) => { const i = looked.findIndex((x) => x.n === o.n); if (i >= 0) looked.splice(i, 1); looked.push(o); }, drop: (_p, n) => { const i = looked.findIndex((x) => x.n === n); if (i >= 0) looked.splice(i, 1); } };
  const timer = setInterval(() => { owes.look(); m.start.look(); }, 50);
  return Object.assign(m, { goesOn, cards, owes, cardRuns, looked, async ends() { clearInterval(timer); owes.stop(); await m.stop(); } });
}
// The signed text for what a page shows.
export const partsFor = (r, o = {}) => { const way = r.ways.find((x) => x.way === r.way), it = r.who.find((x) => x.who === (r.pick?.who ?? r.who[0].who)); return { do: "card", ws: "acme", who: it.who, sum: it.sum, place: way.place, asks: it.asks, model: it.model ?? "-", effort: it.effort ?? "-", task: r.sum, pics: "-", card: `${r.card} ${r.seen}`, way: `${way.way} ${way.branch ?? "-"}`, script: way.script?.sum ?? "-", slices: "-", mac: MAC, phone: ANN.id, at: Date.now(), n: number(), ...o }; };
export const textOf = (p) => messageOf(p).toString("base64");

export async function world({ engine = true, ...o } = {}) {
  const h = home(), root = `${h}/work/acme`, app = `${root}/app`, ws = `${h}/.herdr/workspaces`, file = `${ws}/acme/tasks/ACM-14.md`;
  console.log("HOME of this test:", h);
  put(`${app}/a.txt`, "a\n"); git(app, "init", "-q", "-b", "main"); git(app, "add", "a.txt"); git(app, "commit", "-q", "-m", "a");
  for (const f of [".zshrc", ".bash_profile", ".config/fish/config.fish"]) put(`${h}/${f}`, "echo SHELL-FILES-SAY-THIS\n");
  put(`${ws}/acme/workspace.jsonc`, { name: "Acme", root, folders: ["app"], board: { agent: "reviewer" } });
  put(`${h}/spec.js`, `const a = process.argv.slice(2).join(" "), gone = require("node:fs").existsSync(process.env.HOME + "/withdrawn"); process.stdout.write(a.includes("status") ? '{"ok":true,"on":true}' : JSON.stringify({ ok: true, id: "acme/x", title: "X", status: gone ? "declined" : "accepted", origin: "herdr", criteria: [], slices: [], withdrawn_at: gone ? "2026-12-20" : null, file: process.env.HOME + "/s.md" }));`);
  put(`${h}/s.md`, "x"); fs.utimesSync(`${h}/s.md`, 1, 1);
  const w = {
    h, root, app, file, tree: `${h}/.herdr/worktrees/app/task-acm-14-sign-in`, log: `${h}/script.log`,
    card: (f = {}, body = "Face ID.\n") => put(file, `---\n${Object.entries({ id: "ACM-14", title: "Sign in", status: "todo", folder: "app", ...f }).map(([k, v]) => `${k}: ${v}\n`).join("")}---\n${body}`),
    text: () => fs.readFileSync(file, "utf8"),
    field: (k) => new RegExp(`^${k}: "?(.*?)"?$`, "m").exec(fs.readFileSync(file, "utf8"))?.[1] ?? null,
    script: (line) => { put(`${ws}/acme/worktrees.json`, { app: { setup: line } }); put(`${ws}/.worktree-scripts.json`, { "acme/app/setup": line }); },
    who: () => { try { return execFileSync("/bin/sh", [w.m.goesOn.once, "card", "who", "acme", "ACM-14"], { env: { HOME: h, PATH: "/usr/bin:/bin" } }).toString().trim(); } catch { return null; } },
    ran: () => { try { return fs.readFileSync(`${h}/script.log`, "utf8").trim().split("\n"); } catch { return []; } },
    owed: () => { try { return JSON.parse(fs.readFileSync(`${h}/.herdr/phone/owes.json`, "utf8")).list; } catch { return []; } },
    async begin(more = {}) { w.m = part(h, { ...o, ...more }); w.l = w.m.line(); if (engine) await until(() => w.m.reads.engine.state === "running"); return w; },
    page: (args = {}) => until(async () => { const r = await w.m.ask(w.m.line(), "card_starts", { card: "ACM-14", ...args }); return r.state !== "reading" && r; }),
    async asks(args, more) { const p = partsFor(await sure(() => w.page(args), (r) => (r.ways ? partsFor(r).asks : null)), more); return { n: p.n, text: textOf(p) }; },
    send: ({ n: _n, ...a }, l = w.l) => w.m.ask(l, "start", a),
    // What's said once it's over: a busy Mac says "running" first.
    ends: async (a) => { const r = await w.send(a); return r.is === "running" ? w.end(a.n) : r; },
    // The same of a start pressed on the page as it is now. "busy" is a file that wasn't read within two seconds, and nothing was begun: the person presses again.
    async pressed(args) { for (let i = 0; ; i++) { const r = await w.ends(await w.asks(args)); if (r.why !== "busy" || i === 5) return r; } },
    did: (n) => w.m.ask(w.m.line(), "start_did", { act: n }),
    end: async (n) => until(async () => { const r = await w.did(n); return r.is !== "running" && r; }, 60000), // a script has its own time (runs.long)
    async stop() { await w.m?.ends(); await w.e?.close(); fs.rmSync(h, { recursive: true, force: true }); },
  };
  w.card();
  if (engine) {
    w.e = await new StandIn(`${h}/e.sock`).open();
    w.e.spaces = [{ id: "s-acme", name: "acme", folder: root, tabs: [{ id: "tab1", name: "", root: {} }] }];
    w.e.plays = (t) => { t.pid = process.pid; t.foreground = { ...t.foreground, argv: ["claude"] }; }; // a process that's there, for the lock
  }
  return w;
}
