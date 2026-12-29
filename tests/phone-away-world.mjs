// What the tests of putting things away from a phone stand on: a made-up HOME with demo workspaces (Acme, Blog, Globex) in which
// one thing of every kind waits, the phone's part over it, and the same rows as the Mac's Needs you makes them. Printed, and
// `trash` and `gio` stand-ins stand first on PATH.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StandIn, home, mac, until, wait, ANN as PHONE } from "./phone-start-world.mjs";
import { AwayCalls } from "../mods/ws-switcher/phone/away.js";
import * as I from "../mods/ws-switcher/inboxfacts.js";
import * as P from "../mods/ws-switcher/putawayfacts.js";
import { buildItems, emptyStore } from "../mods/ws-switcher/notif.js";

export { until, wait, I, P, PHONE };
export const SPEC_CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
export const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" || Buffer.isBuffer(t) ? t : JSON.stringify(t)); };

const bin = fs.mkdtempSync(path.join(os.tmpdir(), "away-bin-"));
for (const n of ["trash", "gio"]) put(`${bin}/${n}`, "#!/bin/sh\nexit 0\n");
for (const n of ["trash", "gio"]) fs.chmodSync(`${bin}/${n}`, 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
// What a test made goes with it.
const made = [bin];
process.on("exit", () => { for (const at of made) fs.rmSync(at, { recursive: true, force: true }); });

export const card = (fields, steps = []) => `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}\n`).join("")}---\n\nWork.\n\n## To try\n\n${steps.join("\n")}\n`;
export const STEPS = ["- [x] Open the page", "- [ ] Pay once", "  - Didn't work (2026-12-27): it stays empty", "- [ ] Turn it over"];
export const spec = (title, status, { open = [], criteria = false, more = "" } = {}) => `---\ntitle: "${title}"\nstatus: ${status}\n${more}proposed_by: claude t1\nproposed_at: 2026-12-27T10:00:00Z\ndecisions: []\ndocuments: []\n---\n\n# ${title}\n\n## Problem\n\nx\n\n## Outcome\n\ny\n${criteria ? "\n## Acceptance criteria\n\n1. It pays.\n2. It shows.\n" : ""}${open.length ? `\n## Open questions\n\n${open.map((n) => `- Q${n}: Which ${n}? (recommended: A)\n  - A) one\n  - B) two\n`).join("")}` : ""}`;
export const decision = (title, status) => `---\ntitle: "${title}"\nstatus: ${status}\nproposed_by: claude t1\nproposed_at: 2026-12-27T10:00:00Z\n---\n\n# ${title}\n\n## Context\n\nx\n\n## Decision\n\ny\n`;

// The made-up home. ws(id): a workspace's folder.
export function demo() {
  const h = home(), ws = (id) => `${h}/.herdr/workspaces/${id}`;
  for (const [id, name] of [["acme", "Acme"], ["blog", "Blog"], ["globex", "Globex"]]) { put(`${ws(id)}/workspace.jsonc`, { name, root: `${h}/work/${id}`, decisions: { enabled: true } }); fs.mkdirSync(`${h}/work/${id}`, { recursive: true }); }
  fs.rmSync(ws("shop"), { recursive: true, force: true });
  put(`${h}/.herdr/settings.jsonc`, { experimental: { specs: true } });
  made.push(h);
  console.log(`a made-up HOME: ${h}`);
  return { h, ws };
}

// One thing of every kind, in acme (and a card in blog and globex, so there is more than one workspace).
export function fill({ h, ws }) {
  const specs = `${ws("acme")}/specs`, dec = `${ws("acme")}/decisions`;
  put(`${specs}/gifts/spec.md`, spec("Gift subscriptions", "proposed"));
  put(`${specs}/bills/spec.md`, spec("Bills by month", "shaping", { open: [1, 2] }));
  put(`${specs}/pay/spec.md`, spec("Pay twice", "accepted", { criteria: true }));
  put(`${specs}/old/spec.md`, spec("The old checkout", "declined", { more: "withdrawn_at: 2026-12-26T10:00:00Z\n" }));
  put(`${dec}/ADR-0001-receipts.md`, decision("Receipts go by mail", "proposed"));
  put(`${dec}/ADR-0002-cash.md`, decision("Cash is counted twice", "accepted"));
  put(`${dec}/reviews.jsonl`, `${JSON.stringify({ spec: "acme/pay", criterion: 1, verdict: "met", except: ["click Pay"], by: "claude t1", at: "2026-12-27T11:00:00Z" })}\n${JSON.stringify({ spec: "acme/pay", criterion: 2, verdict: "met", by: "claude t1", at: "2026-12-27T11:00:00Z" })}\n`);
  put(`${dec}/.specs.json`, { "acme/old": { withdrawn: { decisions: [{ id: "acme/ADR-0002", state: "ask" }] } } });
  put(`${ws("acme")}/tasks/ACM-1.md`, card({ id: "ACM-1", title: "Send a receipt", status: "review" }, STEPS));
  put(`${ws("blog")}/tasks/BLG-1.md`, card({ id: "BLG-1", title: "Draft the post", status: "review" }, ["- [ ] Read it"]));
  put(`${ws("globex")}/tasks/GLX-1.md`, card({ id: "GLX-1", title: "Count the stock", status: "review" }, ["- [ ] Count"]));
  runner(h, { acme: {} });
}

// What the background runner has: a check and a script to allow and a pull request that needs you. wrote: when it wrote
// each list (putawayfacts.js listTimes).
export function runner(h, { check = "test -f ready", body = "#!/bin/sh\necho tidy\n", label = "Checks failing", wrote = Date.now() } = {}) {
  const at = Date.now() - 60000, dir = `${h}/.herdr/runner`, file = `${h}/.herdr/workspaces/acme/tasks/ACM-1.md`;
  put(`${dir}/switch`, "on\n");
  put(`${dir}/alive`, { at: Date.now() });
  put(`${dir}/state.json`, {
    automationsAt: wrote, prsAt: wrote,
    runs: [{ id: "r1", ws: "acme", name: "nightly", status: "waiting", at, cmd: check }, { id: "r2", ws: "acme", name: "tidy", status: "waiting", at, kind: "shell" }],
    automations: { acme: [{ name: "nightly", check, allowed: false, enabled: true }, { name: "tidy", kind: "shell", body, check: "", scriptAllowed: false, allowed: false, enabled: true }] },
    prs: { [file]: { label, number: 41, ws: "acme", taskId: "ACM-1", url: "https://github.com/acme/app/pull/41", tip: "#41 Send a receipt" } },
  });
}

// The Mac's part for phones over it, with its calls. did: what "What phones did" heard.
export async function phone(d, { engine = false } = {}) {
  const m = mac(d.h), did = [], over = [];
  m.reads.papers.bin = SPEC_CLI;
  new AwayCalls({ reads: m.reads, did: (x) => did.push(x) });
  const e = engine ? await new StandIn(`${d.h}/e.sock`).open() : null;
  if (e) {
    e.spaces = [{ id: "s-acme", name: "acme", folder: `${d.h}/work/acme`, tabs: [{ id: "acme-tab1", name: "Tab 1", root: {} }] }];
    put(`${d.h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { "s-acme": "acme" } });
  }
  const line = m.line();
  // What's saved is told by this too: macOS tells it seconds later on a busy Mac, or never, and then it's only found within a minute.
  const root = `${d.h}/.herdr/workspaces`, files = () => new Map(fs.readdirSync(root, { recursive: true }).flatMap((n) => { try { const s = fs.statSync(`${root}/${n}`); return s.isFile() ? [[n, `${s.ino} ${s.mtimeMs} ${s.size}`]] : []; } catch { return []; } }));
  let were = files();
  const tells = () => { const now = files(); for (const n of new Set([...were.keys(), ...now.keys()])) if (were.get(n) !== now.get(n)) m.reads.touch(n); were = now; };
  const beat = setInterval(() => { tells(); put(`${d.h}/.herdr/runner/alive`, { at: Date.now() }); m.reads.look(); }, 200);
  const ask = (call, args = {}) => m.ask(line, call, args);
  const needs = async () => { const r = await ask("needs"); return r; };
  // Until every list is read: then what's there is what the Mac has.
  const ready = async () => until(async () => { const r = await needs(); return r.read && r.waits.length >= 1 && r; }, 30000);
  return {
    m, e, line, ask, needs, ready, did,
    close: async () => { clearInterval(beat); await m.stop(); if (e) await e.close(); fs.rmSync(d.h, { recursive: true, force: true }); },
  };
}

// The same things as the Mac's Needs you makes them: specs and decisions out of herdr-ws-spec, cards out of their files, the
// bell's own rows out of what the background runner has.
export function macRows(d, ids = ["acme", "blog", "globex"]) {
  const sections = { specs: [], review: [], allow: [], prs: [] };
  const json = (ws, args) => JSON.parse(execFileSync(process.execPath, [SPEC_CLI, "--workspace", ws, ...args, "--json"], { env: { HOME: d.h, PATH: "/usr/bin:/bin" }, encoding: "utf8" }));
  for (const id of ids) {
    sections.specs.push(...I.specItems(id, json(id, ["list"]), json(id, ["spec", "list"])));
    const dir = `${d.ws(id)}/tasks`;
    for (const n of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith(".md")) : []) { const item = I.reviewItem(id, n, `${dir}/${n}`, fs.readFileSync(`${dir}/${n}`, "utf8")); if (item) sections.review.push(item); }
  }
  const state = JSON.parse(fs.readFileSync(`${d.h}/.herdr/runner/state.json`, "utf8"));
  const defs = ids.map((id) => ({ id, name: id }));
  const items = buildItems({ agents: [], terminals: [], spaces: [], defs, assigned: Object.fromEntries(ids.map((x) => [x, x])), runs: state.runs, automations: state.automations, prs: state.prs, store: emptyStore(), features: {} });
  const bell = I.bellSections(items, { runs: state.runs, prs: state.prs });
  sections.allow = bell.allow; sections.prs = bell.prs;
  return sections;
}
// What the Mac's screen shows of them now, by the file.
export function macView(d, ids) {
  const file = `${d.h}/${P.LOG_FILE}`;
  return P.view(macRows(d, ids), P.parseLog(fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null), { all: true });
}
// The Mac puts it away: the screen's own write.
export function macPut(d, lines) {
  fs.mkdirSync(path.dirname(`${d.h}/${P.LOG_FILE}`), { recursive: true });
  fs.appendFileSync(`${d.h}/${P.LOG_FILE}`, lines.map((l) => `\n${l}\n`).join(""));
}
export const logLines = (d) => { try { return fs.readFileSync(`${d.h}/${P.LOG_FILE}`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
