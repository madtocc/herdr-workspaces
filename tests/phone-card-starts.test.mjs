// What Start would do with a card, for a phone (phone/cardstarts.js): the call `card_starts` against the contract's kinds of value, the
// message against the one the board hands its agent, where it runs, which script runs before, and find(), which the start goes by.
// Demo workspaces in a home of their own, a real Git, and a stand-in for herdr-ws-spec; once the real one.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, MAC, PRESET, StandIn, home, mac, number, sha, until, wait } from "./phone-start-world.mjs";
import { GoesOn } from "../mods/ws-switcher/phone/goeson.js";
import { CardStarts } from "../mods/ws-switcher/phone/cardstarts.js";
import { placeKey } from "../mods/ws-switcher/phone/fence.js";
import { messageOf, partsOf } from "../mods/ws-switcher/startsigned.js";
import { cardStarter } from "../mods/ws-board/startcard.js";
import { cardFromText } from "../mods/ws-board/boardplan.js";
import { readSpecShow } from "../mods/ws-board/shapefacts.js";

const REAL = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url)), ONCE = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-once", import.meta.url));
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" || Buffer.isBuffer(t) ? t : JSON.stringify(t)); };
const card = (fields, body = "People open the app with Face ID.\n") => `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}\n`).join("")}---\n${body}`;
const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "maintenance.auto=false", "-c", "gc.auto=0", "-c", "commit.gpgsign=false", ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const repo = (at, commit = true) => { fs.mkdirSync(at, { recursive: true }); git(at, "init", "-q", "-b", "main"); if (commit) { put(`${at}/a.txt`, "a\n"); git(at, "add", "a.txt"); git(at, "commit", "-q", "-m", "a"); } return at; };
// herdr-ws-spec as these tests need it: spec.json says what it answers to `spec show`, `status` and `titles`, and calls.txt who asked.
const STANDIN = `const fs = require("node:fs"), a = process.argv.slice(2), h = process.env.HOME, d = JSON.parse(fs.readFileSync(h + "/spec.json", "utf8"));
const w = a.filter((x, i) => x !== "--workspace" && a[i - 1] !== "--workspace"), k = w[0] === "spec" ? "show" : w[0], say = d[k];
fs.appendFileSync(h + "/calls.txt", w.join(" ") + "\\n"); if (process.env.PATH.split(":").some((p) => fs.existsSync(p + "/hc"))) process.exit(9);
if (d.hangs === k) setInterval(() => {}, 1000); else { process.stdout.write(typeof say === "string" ? say : JSON.stringify(say)); process.exitCode = d.code?.[k] ?? (say && say.ok === false ? 2 : 0); }`;
const FOUND = { ok: true, id: "acme/passkey", title: "Passkeys", status: "accepted", origin: "herdr", criteria: [{ n: 1, text: "Opens with Face ID." }], slices: [{ id: "S1", what: "The page", criteria: [1], repo: "app", after: [] }] };

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
async function world({ shape = () => {}, times, engine = true, real = false } = {}) {
  const h = home(), root = `${h}/work/acme`, app = repo(`${root}/app`), ws = `${h}/.herdr/workspaces`;
  const w = {
    h, root, app, tree: `${h}/.herdr/worktrees/app/task-acm-14-sign-in-with-a-passkey`,
    settings: (o = {}, id = "acme") => put(`${ws}/${id}/workspace.jsonc`, { name: id, root: `${h}/work/${id}`, folders: ["app"], board: { agent: "reviewer" }, ...o }),
    card: (fields = {}, body, name = "ACM-14") => put(`${ws}/acme/tasks/${name}.md`, card({ id: name, title: "Sign in with a passkey", status: "todo", folder: "app", ...fields }, body)),
    spec: (o = {}) => put(`${h}/spec.json`, { show: { ...FOUND, file: `${h}/spec.md` }, status: { ok: true, on: true, skills: { spec: true } }, titles: "", ...o }),
    script: (line, allowed = line) => { put(`${ws}/acme/worktrees.json`, { app: { setup: line } }); put(`${ws}/.worktree-scripts.json`, allowed === null ? {} : { "acme/app/setup": allowed }); },
    calls: () => { try { return fs.readFileSync(`${h}/calls.txt`, "utf8").trim().split("\n"); } catch { return []; } },
  };
  w.settings(); w.card(); w.spec(); put(`${h}/spec.md`, "a spec\n"); put(`${h}/spec.js`, STANDIN);
  fs.utimesSync(`${h}/spec.md`, 1, 1);
  await shape(w);
  if (engine) {
    w.e = await new StandIn(`${h}/e.sock`).open();
    w.e.spaces = ["acme", "shop"].map((id) => ({ id: `s-${id}`, name: id, folder: `${h}/work/${id}`, tabs: [{ id: `${id}-tab1`, name: "Tab 1", root: {} }] }));
    const shared = `${h}/.config/herdr-app/shared.json`;
    put(shared, { ...JSON.parse(fs.readFileSync(shared, "utf8")), "workspaces.assigned": { "s-acme": "acme", "s-shop": "shop" } });
    w.agent = (id = "acme") => { const t = w.e.add({ cwd: `${h}/work/${id}`, argv: ["claude"], labels: { "herdr.space": `s-${id}`, "herdr.tab": `${id}-tab1` } }); w.e.says(t, "working"); return t; };
  }
  const m = w.m = mac(h);
  m.reads.papers.bin = real ? REAL : `${h}/spec.js`;
  w.l = m.line();
  w.goes = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h });
  w.starts = new CardStarts({ reads: m.reads, starts: m.starts, goesOn: w.goes, home: h, appHome: `${h}/.config/herdr-app`, log: (...a) => m.logs.push(a.join(" ")), times: { answer: 20000, ...times } }); // a busy Mac isn't what's tested here
  w.ask = (args = {}) => m.ask(w.l, "card_starts", { card: "ACM-14", ...args });
  w.def = () => m.reads.gate.look().on.find((d) => d.id === "acme");
  // The signed text for what a page shows, and what the start finds by it.
  w.parts = (r, o = {}) => { const way = r.ways.find((x) => x.way === r.way), it = r.who.find((x) => x.who === (r.pick?.who ?? r.who[0].who)); return { do: "card", ws: "acme", who: it.who, sum: it.sum, place: way.place, asks: it.asks, model: it.model ?? "-", effort: it.effort ?? "-", task: r.sum, pics: "-", card: `${r.card} ${r.sum}`, way: `${way.way} ${way.branch ?? "-"}`, script: way.script?.sum ?? "-", slices: "-", mac: MAC, phone: ANN.id, at: Date.now(), n: number(), ...o }; };
  w.find = (r, o, more) => { const p = partsOf(messageOf(w.parts(r, o))); assert.ok(p, "it's a message"); return w.starts.find(w.def(), p, ANN, more); };
  ends.push(async () => { await m.stop(); await w.e?.close(); fs.rmSync(h, { recursive: true, force: true }); });
  if (engine) await until(() => m.reads.engine.state === "running");
  return w;
}
// An \`hc\` on this program's own PATH: nothing that's run here may find it, because it would start an engine. The stand-in says so.
const bin = fs.mkdtempSync(path.join(os.tmpdir(), "hc-"));
fs.writeFileSync(`${bin}/hc`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;
ends.push(() => fs.rmSync(bin, { recursive: true, force: true }));
console.log(`HOME: ${os.tmpdir()}/start-*`);

const N = "number", S = "string", Z = "null", B = "boolean", SN = `${S}|${Z}`;
const WHO = { who: S, name: S, kind: S, app: SN, text: S, sum: S, asks: S, sign: B, model: SN, effort: SN, models: [S], efforts: [S], task: S, pics: B };
const HELD = { open: [null, { session: S, made: N, ws: S, name: SN }], starting: [null, { step: S, since: N, by: S }] };
const PAGE = { state: S, n: N, card: S, kind: S, held: [null, HELD], ways: [{ way: S, place: SN, name: SN, branch: SN, there: B, script: [null, { line: S, sum: S }], no: SN }], way: S, who: [WHO], pick: [null, { who: S, model: SN, effort: SN }], named: SN, text: S, sum: S, slices: Z, build: Z, style: Z, face: B };
function fits(v, k, at = "") {
  if (typeof k === "string") return assert.ok(k.split("|").includes(v === null ? "null" : typeof v), `${at}: ${JSON.stringify(v)} isn't ${k}`);
  if (Array.isArray(k) && k[0] === null) return v === null ? undefined : fits(v, k[1], at);
  if (Array.isArray(k)) { assert.ok(Array.isArray(v), `${at} is a list`); return v.forEach((x, i) => fits(x, k[0], `${at}[${i}]`)); }
  assert.deepEqual(Object.keys(v), Object.keys(k), `${at}: its keys, in the contract's order`);
  for (const [key, kind] of Object.entries(k)) fits(v[key], kind, `${at}.${key}`);
}
const nos = (r) => r.ways.map((x) => [x.way, x.no]);

describe("what Start would do with a card", { concurrency: 4 }, () => {
test("a card in a repo: a worktree of its own with its script, and the folder", async () => {
  const w = await world({ shape: (w) => w.script("  npm ci && cp ../.env .\n", "npm ci && cp ../.env .") }), r = await w.ask(), key = placeKey("acme", w.app), line = "npm ci && cp ../.env .";
  fits(r, PAGE);
  assert.deepEqual([r.state, r.card, r.kind, r.held, r.way, r.named], ["ready", "ACM-14", "card", null, "new", null]);
  assert.deepEqual(r.ways, [{ way: "new", place: key, name: "app", branch: "task/acm-14-sign-in-with-a-passkey", there: false, script: { line, sum: sha(line) }, no: null }, { way: "folder", place: key, name: "app", branch: "main", there: false, script: null, no: null }]);
  assert.deepEqual([r.who.map((x) => x.who), r.pick], [["agent claude", "agent pi", "own other", "own reviewer"], { who: "own reviewer", model: "opus", effort: null }], "without the one that takes no message at its start");
  assert.equal(r.sum, sha(r.text));
  const f = await w.ask({ way: "folder" });
  assert.deepEqual([f.way, f.ways, f.n !== r.n, (await w.ask()).n], ["folder", r.ways, true, r.n]);
  assert.ok(!JSON.stringify({ ...r, text: "" }).includes(w.h), "no path");
  const x = await w.find(r);
  assert.deepEqual([x.row, x.text, x.way, x.branch, x.name, x.place], [r.who[3], r.text, "new", r.ways[0].branch, "ACM-14", { key, at: w.app, name: "app" }]);
  assert.deepEqual([x.script, sha(x.script.line)], [{ line, sum: r.ways[0].script.sum, repo: "app", main: w.app }, r.ways[0].script.sum], "what runs is what was summed");
  assert.deepEqual([x.tree.path, x.tree.there, x.tree.folder, x.still()], [w.tree, false, w.app, true]);
  assert.deepEqual([x.task.file, x.task.status], [`${w.h}/.herdr/workspaces/acme/tasks/ACM-14.md`, "todo"]);
  const l = x.launch(r.text);
  assert.ok(l.argv.includes("herdr-ws-agent") && l.argv.includes("opus") && l.task === r.text && l.checked === PRESET);
});

test("the message is the very one the board hands its agent", async () => {
  const long = `${"A line of a longer card.\n".repeat(600)}`;
  const cards = [
    ["plain", {}, undefined], ["of a spec's slice", { spec: "acme/passkey", slice: "S1" }], ["of a spec without a table", { spec: "acme/passkey" }], ["to be shaped first", { shape: "first" }], ["just built", { shape: "skip" }],
    ["with decisions", { adrs: "[app/ADR-0005, acme/ADR-0001]" }], ["without a text", {}, ""], ["with other line ends", { title: '"Größe: 漢字"' }, "One.\r\n\r\n- two\r\n"], ["of 15 KB", {}, long], ["with a home path", {}, "See ~/work and HOME/work.\n"], ["without a title", { title: "" }, "# Its first line\n\nMore."],
  ];
  const w = await world({ shape: (w) => { w.spec({ titles: "app/ADR-0005\tPasskeys are kept on the device\n" }); cards.forEach(([, f, b], i) => w.card(f, b?.replace("HOME", w.h), `ACM-${i + 20}`)); } });
  const told = async (f) => fs.promises.readFile(f, "utf8").catch(() => null), run = (cmd, args) => new Promise((done) => execFile(cmd.endsWith("herdr-ws-spec") ? process.execPath : cmd, cmd.endsWith("herdr-ws-spec") ? [`${w.h}/spec.js`, ...args] : args, { env: { HOME: w.h, PATH: "/usr/bin:/bin" } }, (e, stdout, stderr) => done({ code: e ? e.code : 0, stdout, stderr })));
  const board = cardStarter({
    home: () => w.h, appHome: () => `${w.h}/.config/herdr-app`, exec: run, readTextFile: told, writeTextFile: async () => {}, isThere: async (p) => fs.existsSync(p), platform: () => "darwin", launcher: () => true, knownAgents: async () => [],
    presetsFor: () => [{ name: "reviewer", command: "claude --model opus", body: "Read it.", file: "/reviewer.md" }], specInfo: async (id, spec) => readSpecShow(await run("herdr-ws-spec", ["--workspace", id, "spec", "show", spec, "--json"])),
  });
  for (const [i, [what]] of cards.entries()) {
    const name = `ACM-${i + 20}`, file = `${w.h}/.herdr/workspaces/acme/tasks/${name}.md`, r = await w.ask({ card: name }), task = cardFromText(fs.readFileSync(file, "utf8"), `${name}.md`, file);
    let got = null;
    await board.startCard({ def: w.def(), task, specId: task.spec ?? "", launch: async ({ argv }) => { got = argv[argv.indexOf("--task") + 1]; return {}; }, update: async () => {} });
    assert.equal(r.text, got, what);
  }
  const text = async (i) => (await w.ask({ card: `ACM-${i + 20}` })).text;
  assert.match(await text(1), /slice S1 of the spec acme\/passkey Passkeys.*It must meet criterion 1: Opens with Face ID/);
  assert.match(await text(3), /Shape this into a spec/);
  assert.match(await text(5), /- app\/ADR-0005 Passkeys are kept on the device\n- acme\/ADR-0001\n/);
  assert.ok((await text(9)).includes(`${w.h}/work.`), "the person's own card, as it is");
});

test("its own worktree: carried on, and what's asked of it is asked in that folder", async () => {
  const w = await world({ shape: (w) => { git(w.app, "worktree", "add", "-q", "-b", "task/acm-14-x", w.tree); w.card({ worktree: w.tree.replace(w.h, "~"), branch: "task/acm-14-x" }); w.script("npm ci"); } });
  let r = await w.ask();
  const own = { way: "own", place: placeKey("acme", w.tree), name: path.basename(w.tree), branch: "task/acm-14-x", there: false, script: null, no: null };
  assert.deepEqual([r.way, r.ways[0], nos(r)], ["own", own, [["own", null], ["folder", null]]]);
  assert.deepEqual([r.ways[1].name, r.ways[1].branch], ["app", "main"], "the card's folder isn't its worktree");
  assert.deepEqual(r.who.map((x) => x.asks), ["yes", "never", "unknown", "yes"]);
  // Settings of that worktree alone say that it doesn't ask.
  put(`${w.tree}/.claude/settings.local.json`, { permissions: { defaultMode: "bypassPermissions" } });
  r = await w.ask();
  const asks = (p) => p.who.find((x) => x.who === "own reviewer"), f = await w.ask({ way: "folder" });
  assert.deepEqual([asks(r).asks, asks(r).sign, asks(f).asks], ["unknown", true, "yes"]);
  const x = await w.find(r);
  assert.deepEqual([x.place.at, x.row.asks, x.tree, x.script], [w.tree, "unknown", null, null]);
  git(w.tree, "checkout", "-q", "--detach");
  assert.deepEqual([(await w.ask()).ways[0].branch, (await w.find(r)).why, (await w.find(await w.ask())).branch], [null, "changed", null]);
  fs.rmSync(w.tree, { recursive: true });
  r = await w.ask();
  assert.deepEqual([r.way, nos(r), (await w.ask({ way: "own" })).way], ["new", [["new", null], ["folder", null]], "new"], "gone: a new one again");
});

test("a worktree that leads elsewhere, or is another workspace's: never opened, and nothing of it is told", async () => {
  for (const where of ["code/x", "work/shop"]) {
    const w = await world({ shape: (w) => { repo(`${w.h}/${where}`); fs.mkdirSync(path.dirname(w.tree), { recursive: true }); fs.symlinkSync(`${w.h}/${where}`, w.tree); w.card({ worktree: w.tree }); } }), r = await w.ask();
    assert.deepEqual([r.ways[0], r.way, r.ways[1].name], [{ way: "own", place: null, name: null, branch: null, there: false, script: null, no: "outside" }, "folder", "app"], where);
    const it = await w.ask({ way: "own" });
    assert.deepEqual([it.way, it.who, it.pick, it.named], ["own", [], null, "reviewer"]);
    // The same folder by the name a new one would get.
    w.card();
    assert.deepEqual([(await w.ask()).ways[0].no, (await w.ask()).way], ["outside", "folder"], where);
  }
});

test("where its folder is: in a project, outside, gone, a file, no Git, no commit", async () => {
  const w = await world({ shape: (w) => { repo(`${w.h}/code/x`); fs.mkdirSync(`${w.app}/src/web`, { recursive: true }); put(`${w.app}/src/web/a`, "a"); repo(`${w.root}/bare`, false); fs.mkdirSync(`${w.root}/plain`); w.settings({ folders: ["app", "bare", "plain"] }); w.script("rm -rf /", null); } });
  const as = async (folder) => { w.card({ folder }); const r = await w.ask(); return [nos(r).map((x) => x[1]), r.way, r.ways[1].name, r.ways[1].branch, r.who.length > 0]; };
  assert.deepEqual(await as("app/src/web"), [["script", null], "folder", "web", "main", true]);
  assert.equal((await w.ask()).ways[1].place, placeKey("acme", `${w.app}/src/web`));
  const out = [["outside", "outside"], "new", null, null, false], gone = [["gone", "gone"], "new", null, null, false], none = (name, branch) => [["repo", null], "folder", name, branch, true];
  assert.deepEqual([await as("~/code/x"), await as("../../code/x"), await as("~/code/none"), await as(`${w.h}/work/shop`)], [out, out, out, out]);
  assert.deepEqual([await as("app/none"), await as("app/a.txt")], [gone, gone]);
  assert.deepEqual([await as("plain"), await as("bare")], [none("plain", null), none("bare", "main")]);
  assert.deepEqual(await as('""'), none("acme", null), "without one it's the workspace's own");
  w.card({ folder: "~/code/x" });
  const r = await w.ask();
  assert.deepEqual([r.named, r.pick, r.text.length > 0], ["reviewer", null, true]);
});

test("a repo around the workspace, or deeper in a project: no phone could open its worktree", async () => {
  const w = await world({ shape: (w) => { repo(`${w.h}/work`); fs.mkdirSync(`${w.root}/docs`); repo(`${w.app}/vendor/lib`); w.settings({ folders: ["app", "docs"] }); } });
  for (const folder of ["docs", "app/vendor/lib"]) { w.card({ folder }); assert.deepEqual(nos(await w.ask()), [["new", "outside"], ["folder", null]], folder); }
});

test("its script: allowed, changed, taken away, and one that ran there already", async () => {
  const w = await world({ shape: (w) => w.script("npm ci") }), r = await w.ask(), of = (x) => [x.ways[0].script?.line ?? null, x.ways[0].no, x.way], file = `${w.h}/.herdr/workspaces/acme/worktrees.json`;
  assert.deepEqual(of(r), ["npm ci", null, "new"]);
  put(file, { app: { setup: "npm ci --force" } });
  assert.deepEqual([of(await w.ask()), await w.find(r)], [[null, "script", "folder"], { why: "not-allowed" }]);
  w.script("npm ci --force");
  assert.deepEqual([of(await w.ask()), await w.find(r)], [["npm ci --force", null, "new"], { why: "changed" }], "allowed by now, and not what was signed");
  put(file, "{ no json");
  assert.deepEqual(of(await w.ask()), [null, "script", "folder"]);
  put(file, {});
  assert.deepEqual([of(await w.ask()), await w.find(r)], [[null, null, "new"], { why: "changed" }]);
  // From a start that went wrong: the worktree is there. Its script runs until it once ended well.
  w.script("npm ci");
  git(w.app, "worktree", "add", "-q", "-b", r.ways[0].branch, w.tree);
  const there = await w.ask(), x = await w.find(there);
  assert.deepEqual([there.ways[0].there, of(there), there.ways[0].place, x.tree.there, x.place.at], [true, ["npm ci", null, "new"], placeKey("acme", w.app), true, w.tree]);
  put(`${git(w.tree, "rev-parse", "--absolute-git-dir")}/herdr-setup`, "today\n");
  const ran = await w.ask();
  assert.deepEqual([of(ran), (await w.find(there)).why, (await w.find(ran)).script], [[null, null, "new"], "changed", null]);
  // Once it was made for a start and its script ran, that start still finds itself.
  const made = await w.find(there, {}, { made: w.tree });
  assert.deepEqual([made.place, made.row.sum, made.way, made.branch], [{ key: placeKey("acme", w.tree), at: w.tree, name: path.basename(w.tree) }, there.who[3].sum, "new", r.ways[0].branch]);
  put(`${w.tree}/.claude/settings.local.json`, { permissions: { defaultMode: "bypassPermissions" } });
  assert.equal((await w.find(there, {}, { made: w.tree })).row.asks, "unknown", "whether it asks, in the folder it will run in");
});

test("a card whose branch Git wouldn't take has no way to a worktree of its own", async () => {
  const w = await world({ shape: (w) => w.card({ id: "My card" }, "x\n", "My card – für später") }), r = await w.ask({ card: "My card – für später" });
  assert.deepEqual([nos(r), r.card], [[["folder", null]], "My card – für später"]);
  assert.equal((await w.find(r)).name, "My card – für später");
});

test("its spec: withdrawn, declined, deleted, gone, not accepted, and one that can't be read", async () => {
  const w = await world({ shape: (w) => w.card({ spec: "acme/passkey", slice: "S1" }), times: { kept: 0, failed: 0, runs: 700 } }), at = await w.ask();
  assert.equal(at.state, "ready");
  const as = async (show, o = {}) => { w.spec({ show, ...o }); const r = await w.ask(), f = await w.find(at).then((x) => x.why ?? "goes", (e) => e.word); return [r.why === "spec" ? r.status : r.why ?? r.state, f, r]; };
  const spec = (o) => ({ ...FOUND, file: `${w.h}/spec.md`, ...o }), is = async (...a) => (await as(...a)).slice(0, 2);
  const [status, why, r] = await as(spec({ status: "declined", withdrawn_at: "2026-12-20" }));
  assert.deepEqual([status, why, r], ["withdrawn", "spec", { state: "no", why: "spec", status: "withdrawn", said: "Its spec was withdrawn on 2026-12-20, so it can't be built. Put it back in Specs to build it." }]);
  assert.deepEqual(await is(spec({ status: "declined" })), ["declined", "spec"]);
  assert.deepEqual(await is({ ok: false, error: "gone", deleted_at: "2026-12-20" }), ["deleted", "spec"]);
  assert.deepEqual(await is({ ok: false, error: "gone" }), ["gone", "spec"]);
  for (const o of [{ status: "proposed" }, { status: "shaping" }, { status: "deferred" }, { status: null }, { origin: "outside" }]) assert.deepEqual(await is(spec(o)), ["waits", "spec"], JSON.stringify(o));
  for (const [show, o] of [[{ ok: false, error: "unread" }], ['{"ok":true,"id":"acme/pass'], [""], [spec(), { code: { show: 1 } }], [{ ok: true }], ["null"], [spec(), { hangs: "show" }], [spec(), { status: "{" }], [spec(), { hangs: "status" }]]) {
    const [page, start] = await is(show, o);
    assert.ok(["unread", "reading"].includes(page), `${JSON.stringify(show).slice(0, 40)}: ${page}`);
    assert.equal(start, "busy", "nothing starts on a guess");
  }
  assert.deepEqual(await is({ ok: true, on: false }, { status: { ok: true, on: false } }), ["ready", "changed"], "Specs is off: a card like any other");
  w.card({ deleted_spec: "acme/passkey" });
  assert.deepEqual(await is(spec()), ["deleted", "spec"]);
});

test("cards that aren't started from here: a spec's with its slices, a group's, a long one, one that's gone", async () => {
  const table = "x\n\n## Slices\n\n| Slice | Title | Status |\n|---|---|---|\n| S1 | A page | todo |\n";
  const w = await world({ shape: (w) => { w.card({ spec: "acme/passkey" }, table, "ACM-1"); w.card({ kind: "group" }, "x", "group-small"); w.card({}, "a".repeat(61000), "ACM-2"); w.card({}, "a".repeat(60000), "ACM-3"); }, times: { kept: 0 } }), of = async (card) => { const r = await w.ask({ card }); return [r.state, r.why]; };
  assert.deepEqual([await of("ACM-1"), await of("group-small"), await of("ACM-2"), await of("ACM-3")], [["no", "slices"], ["no", "group"], ["no", "long"], ["ready", undefined]]);
  for (const c of ["ACM-99", "../ACM-14", "", null, 7, ".ACM-14"]) assert.deepEqual(await w.ask({ card: c }), { state: "gone" }, String(c));
  w.spec({ show: { ...FOUND, status: "declined", withdrawn_at: "2026-12-20" } });
  assert.deepEqual(await of("ACM-1"), ["no", "spec"], "a withdrawn one says so also with slices");
});

test("who: the card's agent hidden, renamed, no messages at its start, and a preset with a twin", async () => {
  const w = await world({ shape: (w) => put(`${w.h}/.config/herdr-core/templates/reviewer.md`, PRESET.replace("opus", "haiku")) }), of = async (agent) => { w.card(agent === null ? {} : { agent }); const r = await w.ask(); return [r.pick?.who ?? null, r.named]; };
  assert.deepEqual([await of(null), await of("reviewer"), await of("claude"), await of("nobody"), await of("opencode"), await of("other")], [["own reviewer", null], ["own reviewer", null], ["agent claude", null], [null, "nobody"], [null, "opencode"], ["own other", null]]);
  put(`${w.h}/.herdr/workspaces/acme/agents/claude.md`, PRESET);
  assert.deepEqual(await of("claude"), ["own claude", null], "a preset goes before an agent of that name");
  fs.rmSync(`${w.h}/.herdr/workspaces/acme/agents/claude.md`);
  put(`${w.h}/.herdr/agent-menu.json`, { hidden: ["claude"] });
  const r = await w.ask({ card: "ACM-14" });
  assert.deepEqual([await of("claude"), r.who.some((x) => x.who === "agent claude")], [[null, "claude"], false]);
  w.card({ agent: "reviewer" });
  const page = await w.ask(), own = `${w.h}/.herdr/workspaces/acme/agents/reviewer.md`;
  fs.renameSync(own, own.replace("reviewer", "reader"));
  const now = await w.ask();
  assert.deepEqual([now.pick, (await w.find(page)).why], [{ who: "every reviewer", model: "haiku", effort: null }, "who"], "its twin is another one, and isn't what was signed");
});

test("somebody has it: an agent at work, one on its way, one the card doesn't name yet", async () => {
  const w = await world(), t = w.agent(), once = (...a) => new Promise((r) => execFile("/bin/sh", [ONCE, "card", ...a], { env: { HOME: w.h, PATH: "/usr/bin:/bin" } }, (e) => r(e ? e.code : 0)));
  await until(async () => (await w.m.ask(w.l, "sessions")).list?.length);
  w.card({ terminal: t.address, tab: "acme-tab1" });
  const r = await w.ask(), open = { session: t.address, made: t.created_ms, ws: "acme", name: r.held.open?.name };
  fits(r, PAGE);
  assert.deepEqual(r.held, { open, starting: null });
  assert.equal(typeof open.name, "string");
  const x = await w.find(r);
  assert.deepEqual([x.why, x.held], [undefined, r.held], "whether it lives is asked of the engine by whoever starts it");
  w.card({ terminal: "t99", tab: "acme-tab1" });
  assert.equal((await w.ask()).held, null, "it ended");
  w.card();
  for (const [by, step, mine, says] of [["window", "preparing", "mac", "begins"], ["assistant", "tree", "mac", "tree"], ["phone", "setup", "phone", "setup"], ["phone", "run", "phone", "begins"]]) {
    assert.equal(await once("take", "acme", "ACM-14", "k", String(process.pid), "60", `${by} ${step} 1798372758000 -`), 0);
    const h = await w.ask();
    fits(h, PAGE);
    assert.deepEqual(h.held, { open: null, starting: { step: says, since: 1798372758000, by: mine } });
    assert.equal((await w.find(h)).why, undefined, "the lock is its own");
  }
  await once("keep", "acme", "ACM-14", "k", String(process.pid), "0", `phone agent 1798372758000 ${t.address}`);
  assert.deepEqual((await w.ask()).held, { open, starting: null });
  await once("free", "acme", "ACM-14", "k");
  // One in a workspace that's off: it's held, and nobody says where.
  const other = w.agent("shop");
  put(`${w.h}/off.json`, ["shop"]);
  w.card({ terminal: other.address, tab: "shop-tab1" });
  assert.deepEqual((await until(async () => { const p = await w.ask(); return p.held && p; })).held, { open: null, starting: null });
});

test("the start finds what was shown, or says why not", async () => {
  const w = await world({ shape: (w) => w.script("npm ci") }), r = await w.ask(), why = async (o, page = r) => (await w.find(page, o)).why;
  assert.deepEqual([await why({ way: "own task/x" }), await why({ way: "new task/other" }), await why({ script: "-" }), await why({ place: "zzzzzzzzzzzz" }), await why({ card: `ACM-14 ${sha("x")}` }), await why({ who: "own nobody" }), await why({ card: `ACM-15 ${r.sum}` })], ["changed", "changed", "changed", "changed", "changed", "who", "gone"]);
  assert.equal(await why({ task: sha("Only the page, please.") }), undefined, "the message may be changed for this start");
  // Its terminal, pull request and column change nothing; its words, also a note under them, do.
  w.card({ terminal: "t9", tab: "x", pr: "https://github.com/acme/app/pull/3", status: "review", priority: "high" });
  assert.equal(await why(), undefined);
  w.card({}, "People open the app with Face ID.\n\n## Notes\n\n- one more\n");
  assert.equal(await why(), "changed");
  w.card();
  // Anything it goes by that's saved while it's found is noticed.
  for (const f of ["tasks/ACM-14.md", "worktrees.json", "../.worktree-scripts.json", "agents/reviewer.md"]) {
    const x = await w.find(r), file = `${w.h}/.herdr/workspaces/acme/${f}`;
    assert.equal(x.still(), true, f);
    fs.appendFileSync(file, " ");
    assert.equal(x.still(), false, f);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").slice(0, -1));
  }
  w.card({ spec: "acme/passkey", slice: "S1" });
  const x = await w.find(await w.ask());
  assert.equal(x.still(), true);
  fs.appendFileSync(`${w.h}/spec.md`, "withdrawn\n");
  assert.equal(x.still(), false, "its spec");
});

test("the workspace off, or its board, between two reads; settings with a mistake; no engine", async () => {
  const w = await world(), all = w.m.starts.all.bind(w.m.starts), r = await w.ask(), off = (...ids) => put(`${w.h}/off.json`, ids);
  w.m.starts.all = async (...a) => { const x = await all(...a); off("acme"); return x; };
  assert.deepEqual(await w.ask(), { error: "not_there" });
  off();
  const p = partsOf(messageOf(w.parts(r)));
  await assert.rejects(w.starts.find(w.def(), p, ANN), (e) => e.word === "not_there");
  w.m.starts.all = all;
  off();
  const file = `${w.h}/.herdr/workspaces/acme/workspace.jsonc`, was = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, "{\n  \"name\": \n}");
  const broken = await until(async () => { const x = await w.ask(); return x.state === "broken" && x; });
  assert.deepEqual([Object.keys(broken), broken.state], [["state", "line"], "broken"]);
  fs.writeFileSync(file, was);
  const away = await world({ engine: false }), a = await away.ask();
  fits(a, PAGE);
  assert.deepEqual([a.state, a.held], ["not-running", null]);
});

test("a command that hangs: reading within its second, then what it said", async () => {
  const w = await world({ shape: (w) => { w.card({ spec: "acme/passkey", slice: "S1" }); w.spec({ hangs: "show" }); }, times: { answer: 900, runs: 3000 } });
  const began = performance.now(), r = await w.ask(), took = performance.now() - began;
  assert.deepEqual(r, { state: "reading", n: 0 });
  assert.ok(took >= 850, `${took}`);
  const later = await until(async () => { const x = await w.ask(); return x.state !== "reading" && x; }, 15000);
  assert.deepEqual([later, w.calls().filter((c) => c.startsWith("spec show")).length], [{ state: "no", why: "unread" }, 1], "one command for all who ask");
  w.spec();
  assert.equal((await until(async () => { const x = await w.ask(); return x.state === "ready" && x; }, 15000)).kind, "card");
});

test("an engine that's busy: an answer within the second, and the page once it answers", async () => {
  const w = await world({ times: { answer: 900 } }), { call } = w.e, held = [];
  w.e.call = function (c, m) { if (["terminal.list", "machine.exec"].includes(m.method)) held.push(() => call.call(this, c, m)); else call.call(this, c, m); };
  const began = performance.now(), r = await w.ask();
  assert.deepEqual([r, performance.now() - began < 1500], [{ state: "reading", n: 0 }, true]);
  w.e.call = call;
  for (const go of held) go();
  fits(await until(async () => { const x = await w.ask(); return x.state === "ready" && x; }), PAGE);
});

test("what a spec says is kept for the page until its file changes, and asked anew for the start", async () => {
  const w = await world({ shape: (w) => w.card({ spec: "acme/passkey", slice: "S1" }) }), shows = () => w.calls().filter((c) => c.startsWith("spec show")).length, r = await w.ask();
  await w.ask({ way: "folder" });
  assert.equal(shows(), 1);
  await w.find(r);
  assert.equal(shows(), 2);
  fs.appendFileSync(`${w.h}/spec.md`, "more\n");
  fs.utimesSync(`${w.h}/spec.md`, 2, 2);
  await w.ask();
  assert.equal(shows(), 3);
  // A page never goes on showing what the start knows is over.
  w.spec({ show: { ...FOUND, file: `${w.h}/spec.md`, title: "Other" } });
  assert.deepEqual([(await w.find(r)).why, (await w.ask()).text.includes("Other")], ["changed", true]);
});

test("the real herdr-ws-spec: Specs off, a spec that isn't there, and one nobody accepted", async () => {
  const w = await world({ real: true, shape: (w) => w.card({ shape: "first" }) }), r = await w.ask();
  assert.equal(r.state, "ready");
  assert.ok(!r.text.includes("Shape this into a spec"), "Specs is off here");
  put(`${w.h}/.herdr/settings.jsonc`, { experimental: { specs: true } });
  w.settings({ decisions: { in: "acme" } });
  const status = JSON.parse(execFileSync(process.execPath, [REAL, "--workspace", "acme", "status", "--json"], { cwd: w.h, env: { HOME: w.h, PATH: "/usr/bin:/bin" } }));
  const again = await w.starts.plan(w.def(), "ACM-14", { fresh: true });
  assert.equal(again.text.includes("Shape this into a spec"), status.on, JSON.stringify(status).slice(0, 200));
  assert.equal(status.on, true);
  w.card({ spec: "acme/none", slice: "S1" });
  const gone = await w.ask();
  assert.deepEqual([gone.state, gone.why, gone.status], ["no", "spec", "gone"]);
  // One that's proposed, and one whose file says it's accepted while Herdr knows of no Accept.
  const made = JSON.parse(execFileSync(process.execPath, [REAL, "--workspace", "acme", "spec", "new", "Passkey sign-in", "--workspace-level", "--json"], { cwd: w.h, env: { HOME: w.h, PATH: "/usr/bin:/bin" } }));
  w.card({ spec: made.id, slice: "S1" });
  for (const status of [null, "accepted"]) {
    if (status) fs.writeFileSync(made.file, fs.readFileSync(made.file, "utf8").replace(/^status: .*$/m, `status: ${status}`));
    const x = await w.starts.plan(w.def(), "ACM-14", { fresh: true });
    assert.deepEqual([x.why, x.status], ["spec", "waits"], String(status));
  }
});

test("fast: 200 cards, a real worktree and a spec", async () => {
  const w = await world({ shape: (w) => { for (let i = 100; i < 300; i++) w.card({ title: `Card ${i}` }, "x\n".repeat(200), `ACM-${i}`); w.card({ spec: "acme/passkey", slice: "S1", adrs: "acme/ADR-0001" }); w.script("npm ci"); }, times: { answer: 20000 } }), took = [];
  for (const way of [undefined, "folder", "new", "folder"]) { const t = performance.now(); assert.equal((await w.ask({ way })).state, "ready"); took.push(Math.round(performance.now() - t)); }
  console.log(`card_starts with 200 cards, ms: ${took.join(", ")}`);
  assert.ok(Math.min(...took) < 1000, took.join(", "));
});
});
