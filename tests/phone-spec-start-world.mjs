// What the tests of a spec's start from a phone stand on: a home with repos, real Git, the real herdr-ws-spec, a stand-in engine
// (phone-start-world.mjs), the Mac's part as worker.js puts it together, and Specs' own Start a spec from Herdr's window beside it.
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { ANN, MAC, StandIn, home, mac, number, sha, sure, until } from "./phone-start-world.mjs";
import { GoesOn } from "../mods/ws-switcher/phone/goeson.js";
import { CardStarts } from "../mods/ws-switcher/phone/cardstarts.js";
import { SpecStarts } from "../mods/ws-switcher/phone/specstart.js";
import { parsePreset } from "../mods/ws-switcher/presetfacts.js";
import { messageOf, partsOf } from "../mods/ws-switcher/startsigned.js";

const MODS = fileURLToPath(new URL("../mods", import.meta.url)), SHELL = ["/bin/zsh", "/bin/bash"].find((f) => fs.existsSync(f));
export const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" ? t : JSON.stringify(t)); };
export const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "maintenance.auto=false", "-c", "gc.auto=0", "-c", "commit.gpgsign=false", ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
export const PRESET = "---\ndescription: Shapes a feature.\ncommand: claude --model opus\n---\nAsk the real choices.\n";

// The Mac's part on a home that's there.
export function part(h, { now, times, runs = {}, chat } = {}) {
  const m = mac(h, { ...(now && { now }), ...(chat && { chat }), times: { answer: 20000, early: 200, looks: 700, each: 50, ...times } }), log = (...a) => m.logs.push(a.join(" ")), appHome = `${h}/.config/herdr-app`;
  m.reads.papers.bin = `${MODS}/ws-switcher/bin/herdr-ws-spec`;
  m.start.verify = (_p, _b, sig) => (sig === "good" ? null : "signature");
  const goesOn = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h }), cards = new CardStarts({ reads: m.reads, starts: m.starts, goesOn, home: h, appHome, log, times: { runs: 60000 } }); // herdr-ws-spec and Git take more than their ten seconds on a busy Mac, and nothing here is about that
  const specs = new SpecStarts({ reads: m.reads, starts: m.starts, start: m.start, goesOn, cards, shell: SHELL, home: h, appHome, log, times: { answer: 20000, tick: 60, ends: 400, ...runs } });
  const timer = setInterval(() => m.start.look(), 50);
  return Object.assign(m, { goesOn, cards, specs, async ends() { clearInterval(timer); await m.stop(); } });
}
// The signed text for what a page shows.
export const partsFor = (r, idea, o = {}) => ({ do: "spec", ws: "acme", who: r.who.who, sum: r.who.sum, place: r.place, asks: r.who.asks, model: r.who.model ?? "-", effort: r.who.effort ?? "-", task: sha(idea), pics: "-", from: "-", seen: r.seen, in: "-", name: "-", mac: MAC, phone: ANN.id, at: Date.now(), n: number(), ...o });

// before(w): changes the home before anything reads it.
export async function world({ before = () => {}, ...o } = {}) {
  const h = home(), root = `${h}/work/acme`, ws = `${h}/.herdr/workspaces/acme/workspace.jsonc`, appHome = `${h}/.config/herdr-app`;
  console.log("HOME of this test:", h);
  const w = {
    h, root, ws, app: `${root}/app`, trees: `${h}/.herdr/worktrees`, shared: `${appHome}/shared.json`, preset: `${h}/.config/herdr-core/templates/spec.md`,
    repo(name) { const at = `${root}/${name}`; put(`${at}/a.txt`, "a\n"); git(at, "init", "-q", "-b", "main"); git(at, "add", "a.txt"); git(at, "commit", "-q", "-m", "a"); return at; },
    config: (c) => put(ws, { name: "Acme", root, folders: ["app", "web"], decisions: {}, ...c }),
    settings: (c = {}) => put(`${h}/.herdr/settings.jsonc`, { experimental: { specs: true }, ...c }),
    window: (c) => put(w.shared, { ...JSON.parse(fs.readFileSync(w.shared, "utf8")), ...c }),
    hook: (text, at = w.app) => { put(`${at}/.git/hooks/post-checkout`, `#!/bin/sh\n${text}\n`); fs.chmodSync(`${at}/.git/hooks/post-checkout`, 0o755); },
    // All that a start could leave in a repo: its branches with their commits, its worktrees, and what stands in their folder.
    left: (at = w.app) => ({ branches: git(at, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads").split("\n"), trees: git(at, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9)).slice(1), entries: ls(`${at}/.git/worktrees`), folders: ls(`${w.trees}/${path.basename(at)}`) }),
    async begin(more = {}) { w.m = part(h, { ...o, ...more }); w.l = w.m.line(); await until(() => w.m.reads.engine.state === "running"); return w; },
    page: (args = {}, line = w.l, phone = ANN) => until(async () => { const r = await w.m.ask(line, "spec_starts", args, phone); return r.state !== "reading" && r; }, 60000),
    // is(page): what it has to say before it's gone by, where a busy Mac may say less for a moment.
    async asks(idea, { place, sig, phone = ANN, is = () => true, ...more } = {}) { const p = partsFor(await until(async () => { const r = await sure(() => w.page(place ? { place } : {}, w.l, phone), (r) => r.who?.asks); return is(r) && r; }, 60000), idea, { phone: phone.id, ...more }); return { n: p.n, text: messageOf(p).toString("base64"), task: idea, ...(sig && { sig }) }; },
    send: ({ n: _n, ...a }, line = w.l, phone = ANN) => w.m.ask(line, "start", a, phone),
    // "busy" is a file that wasn't read within two seconds, as when this program stood still, and nothing was begun: the person presses again on the same page.
    async presses(a, line = w.l, phone = ANN) {
      for (let i = 0; ; i++) {
        const r = await w.send(a, line, phone);
        if (r.why !== "busy" || i === 5) return { n: a.n, r };
        const n = number();
        a = { ...a, n, text: messageOf({ ...partsOf(Buffer.from(a.text, "base64")), n, at: Date.now() }).toString("base64") };
      }
    },
    starts: async (idea, more) => w.presses(await w.asks(idea, more), w.l, more?.phone),
    // What's said once it's over: a busy Mac says "running" first.
    async ends(idea, more) { const { n, r } = await w.starts(idea, more); return r.is === "running" ? w.end(n) : r; },
    did: (n) => w.m.ask(w.m.line(), "start_did", { act: n }),
    end: (n, on = ["running"]) => until(async () => { const r = await w.did(n); return !on.includes(r.is) && r; }, 20000),
    // What the agent of a start got: its command as the window would have it, the launcher's own flags for the task and the preset's text taken out.
    got(run) {
      const argv = run.argv.slice(4), file = argv.indexOf("--task-file"), task = file >= 0 ? fs.readFileSync(argv.splice(file, 2)[1], "utf8") : null, at = argv.indexOf("--checked"), checked = at >= 0 ? fs.readFileSync(argv.splice(at, 2)[1], "utf8") : null;
      return { argv: task === null ? argv.slice(0, -1) : argv, task: task ?? argv.at(-1), checked, cwd: run.cwd };
    },
    async stop() { await w.m?.ends(); await w.e?.close(); fs.rmSync(h, { recursive: true, force: true }); },
  };
  for (const f of [".zshrc", ".bash_profile"]) put(`${h}/${f}`, "echo SHELL-FILES-SAY-THIS\n");
  fs.symlinkSync(MODS, `${appHome}/mods`);
  w.repo("app"); w.repo("web");
  w.config(); w.settings();
  await before(w);
  w.e = await new StandIn(`${h}/e.sock`).open();
  w.e.spaces = [{ id: "s-acme", name: "acme", folder: root, tabs: [{ id: "tab1", name: "", root: {} }] }];
  w.window({ "workspaces.assigned": { "s-acme": "acme" } });
  return w;
}
const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };

// --- Specs in Herdr's window ---

// launch.js itself, with what it takes from Herdr played: { made, argv, task, cwd } of what it had Herdr start.
const host = new AsyncLocalStorage();
// Herdr's own fs/promises has exists().
registerHooks({ resolve: (name, ctx, next) => (name === "herdr" || (name === "fs/promises" && ctx.parentURL?.endsWith("/ws-specs/launch.js")) ? { url: `stand-in:${name}`, shortCircuit: true } : next(name, ctx)), load: (url, ctx, next) => (url === "stand-in:fs/promises" ? { format: "module", shortCircuit: true, source: 'import { existsSync } from "node:fs"; export * from "node:fs/promises"; export const exists = async (p) => existsSync(p);' } : url === "stand-in:herdr" ? { format: "module", shortCircuit: true, source: ["shared", "setShared", "readTextFile", "home", "appHome", "window", "knownAgents", "spaces", "pickFiles", "notify", "exec"].map((n) => `export const ${n} = (...a) => globalThis.standInHerdr().${n}(...a);`).join("\n") } : next(url, ctx)) });
globalThis.standInHerdr = () => host.getStore();
export async function inWindow(w, { text, where, agents }) {
  const { startSpec, specStatus } = await import("../mods/ws-specs/launch.js"), { specBranch } = await import("../mods/ws-specs/pickfacts.js"), shared = JSON.parse(fs.readFileSync(w.shared, "utf8")), runs = [];
  const presets = (dir, scope) => ls(dir).filter((n) => n.endsWith(".md")).map((n) => parsePreset(n.slice(0, -3), `${dir}/${n}`, fs.readFileSync(`${dir}/${n}`, "utf8"), scope)); // as defs.js publishes them
  shared["workspaces.presets"] = { global: presets(`${w.h}/.config/herdr-core/templates`), workspaces: { acme: presets(`${w.h}/.herdr/workspaces/acme/agents`) } };
  const its = {
    shared: (k) => shared[k], setShared() {}, readTextFile: (f) => fs.promises.readFile(f, "utf8"), home: () => w.h, appHome: () => `${w.h}/.config/herdr-app`, window: () => ({ platform: "macos" }), knownAgents: async () => agents ?? shared["new-menu.agents"][""], spaces: () => [], pickFiles() {}, notify() {},
    exec: (file, args, { timeout } = {}) => new Promise((done) => {
      if (file === "herdr-app") { const o = JSON.parse(args[2]); runs.push(o); return done({ code: 0, stdout: JSON.stringify({ space: "s1", tab: "t1", terminal: "x1" }), stderr: "" }); }
      execFile(file, args, { timeout, env: { ...process.env, HOME: w.h }, maxBuffer: 64e6 }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, stdout, stderr }));
    }),
  };
  return host.run(its, async () => {
    const made = await startSpec({ workspace: "acme", text, where, branch: specBranch(text), status: await specStatus("acme") }), [o] = runs, argv = [...o.argv], at = argv.indexOf("--task");
    return { made, argv, name: o.tab ?? o.name, task: at >= 0 ? argv.splice(at, 2)[1] : o.task, cwd: o.folder };
  });
}
