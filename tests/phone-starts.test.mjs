// What a phone may start (phone/starts.js, the call `starts`), with a made-up home, window file and repo.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { Reads } from "../mods/ws-switcher/phone/reads.js";
import { Starts } from "../mods/ws-switcher/phone/starts.js";
import { ShellEnv } from "../mods/ws-switcher/phone/shellenv.js";
import { StandIn } from "./phone-start-world.mjs";

const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text)); };
const preset = (command, description = "", body = "Do it.") => `---\ndescription: ${description}\ncommand: ${command}\n---\n${body}\n`;
const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "maintenance.auto=false", "-c", "gc.auto=0", ...args], { stdio: ["ignore", "pipe", "pipe"] });

const PHONE = { id: "p0123456789" };
const AGENTS = [
  { key: "claude", name: "Claude Code", installed: true, run: ["herdr-ws-agent", "claude"] },
  { key: "gemini", name: "Gemini", installed: true, run: ["gemini"] },
  { key: "codex", name: "Codex", installed: true, run: ["codex", "--no-daemon"] },
  { key: "amp", name: "Amp", installed: false, run: ["amp"] },
  { key: "pi", name: "Pi", installed: true, run: ["pi"] },
  { key: "zsh", name: "Zsh", installed: true, shell: true, run: ["zsh"] },
  { key: "opencode", name: "OpenCode", installed: true, run: ["opencode"] },
  { key: "agy", name: "Antigravity", installed: true, run: ["agy"] },
];

// A home with two workspaces: acme (a root, a project with a worktree, presets) and shop (switched off).
function world({ window = true, off = ["shop"], launcher = true } = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "starts-")));
  made.push(home);
  const root = `${home}/work/acme`, web = `${root}/web`, tree = `${home}/.herdr/worktrees/web/sign-in`, ws = `${home}/.herdr/workspaces`;
  fs.mkdirSync(web, { recursive: true });
  git(web, "init", "-q", "-b", "main");
  put(`${web}/a.txt`, "a\n");
  git(web, "add", "a.txt");
  git(web, "commit", "-q", "-m", "a");
  git(web, "worktree", "add", "-q", "-b", "feat/sign-in", tree);
  put(`${ws}/acme/workspace.jsonc`, { name: "Acme", root, folders: ["web"] });
  put(`${ws}/shop/workspace.jsonc`, { name: "Shop", root: `${home}/work/shop` });
  fs.mkdirSync(`${home}/work/shop`, { recursive: true });
  put(`${ws}/shop/agents/secret-seller.md`, preset("claude", "sells"));
  put(`${ws}/acme/agents/reviewer.md`, preset("claude --model opus --effort high", `Reads a change in ${home}/work and says what's wrong.`));
  put(`${ws}/acme/agents/fixer.md`, preset("claude --model sonnet --dangerously-skip-permissions"));
  put(`${ws}/acme/agents/broken.md`, "no front matter\n");
  put(`${ws}/acme/agents/.hidden.md`, preset("claude"));
  put(`${home}/.config/herdr-core/templates/fixer.md`, preset("codex", "the other fixer"));
  put(`${home}/.config/herdr-core/templates/broken.md`, preset("claude"));
  put(`${home}/.config/herdr-core/templates/tidy up.md`, preset("opencode", "", "Tidy."));
  put(`${home}/.config/herdr-core/templates/gem.md`, preset("agy --model gemini-9-nope"));
  put(`${home}/.herdr/agent-menu.json`, { hidden: ["gemini"] });
  const appHome = `${home}/.config/herdr-app`;
  if (window) put(`${appHome}/shared.json`, { "new-menu.agents": { "": AGENTS }, "workspaces.launcher": launcher, "new-menu.models": { pi: ["p/41", "p/7"] } });
  put(`${home}/.herdr/cache/models-pi.json`, { at: 1, models: Array.from({ length: 50 }, (_, i) => `p/${i}`) });
  put(`${home}/.herdr/cache/models-agy.json`, { at: 1, models: ["gemini-4-neon", "-x", "two words", `${home}/model`] });
  put(`${home}/.codex/config.toml`, 'model = "gpt-6-codex"\n');
  put(`${home}/.claude/settings.json`, { permissions: { defaultMode: "manual" } });
  const reads = new Reads({ home, appHome, options: () => ({ off: new Set(off), was: {}, loose: false }), socket: () => null, node: process.execPath, bin: "/nonexistent", log: () => {} });
  reads.gate.running = () => true;
  let last = null;
  const shell = { HOME: home, CLAUDE_CONFIG_DIR: null, CODEX_HOME: null }; // what the person's shell says; cannot: nobody answers
  const starts = new Starts({ reads, home, appHome, last: () => last, env: { said: async () => (shell.cannot ? null : shell) } });
  const def = (id = "acme") => reads.gate.ws(id);
  const list = (place, id) => starts.list(def(id), place, PHONE);
  return { home, root, web, tree, ws, appHome, reads, starts, shell, def, list, last: (who) => { last = who; } };
}
const names = (a) => a.who.map((w) => w.who);
const row = (a, who) => a.who.find((w) => w.who === who);

test("the menu's agents in its order, then own presets and every workspace's, without the hidden and the broken", async () => {
  const w = world(), a = await w.list();
  assert.equal(a.state, "ready");
  assert.equal(a.face, true);
  assert.deepEqual(names(a), ["agent claude", "agent codex", "agent pi", "agent opencode", "agent agy", "own fixer", "own reviewer", "every gem", "every tidy up"]);
  assert.equal(row(a, "own fixer").text, "");
  assert.equal(row(a, "own reviewer").text, "Reads a change in ~/work and says what's wrong.");
  assert.deepEqual(Object.keys(a), ["state", "n", "place", "who", "places", "last", "face"]);
  for (const r of a.who) assert.deepEqual(Object.keys(r).filter((k) => k !== "more"), ["who", "name", "kind", "app", "text", "sum", "asks", "sign", "model", "effort", "models", "efforts", "task", "pics"], r.who);
  for (const r of a.who) assert.equal(r.sign, r.asks !== "yes", r.who);
  assert.deepEqual(a.who.map((r) => r.task), ["first", "first", "first", "after", "first", "first", "first", "first", "first"]);
  assert.deepEqual(a.who.map((r) => r.app), ["claude", "codex", "pi", "opencode", "agy", "claude", "claude", "agy", "opencode"]);
});

test("model and effort: what the command names, what may be picked, at most 40", async () => {
  const w = world(), a = await w.list();
  const reviewer = row(a, "own reviewer");
  assert.equal(reviewer.model, "opus");
  assert.equal(reviewer.effort, "high");
  assert.deepEqual(reviewer.models, ["fable", "opus", "sonnet", "haiku"]);
  assert.deepEqual(reviewer.efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(row(a, "agent claude").model, null);
  assert.deepEqual(row(a, "agent codex").models, ["gpt-6-codex"]);
  const pi = row(a, "agent pi");
  assert.equal(pi.models.length, 40);
  assert.deepEqual(pi.models.slice(0, 3), ["p/41", "p/7", "p/0"]);
  assert.equal(pi.more, true);
  assert.deepEqual(row(a, "agent opencode").models, []);
  assert.deepEqual(row(a, "agent opencode").efforts, []);
  assert.deepEqual(row(a, "agent agy").models, ["gemini-4-neon"]);
  // agy starts on its default, without a word, when it doesn't know the model its command names.
  assert.equal(row(a, "every gem").model, null);
});

test("folders as files names them, and whether it asks goes by the folder asked about", async () => {
  const w = world();
  put(`${w.web}/.claude/settings.local.json`, { permissions: { defaultMode: "bypassPermissions" } });
  const a = await w.list();
  assert.equal(a.places.root.name, "acme");
  assert.equal(a.place, a.places.root.place);
  const [project] = a.places.projects;
  assert.equal(project.name, "web");
  assert.equal(project.branch, "main");
  assert.deepEqual(project.trees.map((t) => [t.name, t.branch]), [["sign-in", "feat/sign-in"]]);
  assert.equal(row(a, "own reviewer").asks, "yes");
  const inWeb = await w.list(project.place);
  assert.equal(inWeb.place, project.place);
  assert.equal(row(inWeb, "own reviewer").asks, "unknown"); // two settings files name two modes
  assert.equal(row(inWeb, "own reviewer").sign, true);
  assert.notEqual(inWeb.n, a.n);
  assert.equal((await w.list()).n, a.n);
  assert.equal(row(a, "own fixer").asks, "never");
  assert.equal(row(a, "agent pi").asks, "never");
});

test("asks goes by the settings of the account it would start on", async () => {
  const w = world(), account = (id, mode) => put(`${w.home}/.herdr/accounts/claude/${id}/settings.json`, { permissions: { defaultMode: mode } });
  account("work", "bypassPermissions");
  account("calm", "manual");
  put(`${w.ws}/acme/agents/pinned.md`, "---\ncommand: claude\naccount: calm\n---\nDo it.\n");
  put(`${w.home}/.herdr/accounts.json`, { claude: { default: "work", accounts: [{ id: "work" }, { id: "calm" }] } });
  const a = await w.list();
  assert.equal(row(a, "agent claude").asks, "never");
  assert.equal(row(a, "own reviewer").asks, "never");
  assert.equal(row(a, "own pinned").asks, "yes");
  // A list of accounts that can't be read: it can't be told which one, so never "yes".
  put(`${w.home}/.herdr/accounts.json`, "{ nope");
  assert.equal(row(await w.list(), "agent claude").asks, "unknown");
});

test("on the main account, asks goes by the folder that the person's shell names", async () => {
  const w = world(), both = async () => { const a = await w.list(); return [row(a, "agent claude").asks, row(a, "agent codex").asks]; }, mode = (at, m) => put(`${w.home}/${at}/settings.json`, { permissions: { defaultMode: m } });
  assert.deepEqual(await both(), ["yes", "yes"]);
  mode(".claude-work", "bypassPermissions");
  put(`${w.home}/.codex-work/config.toml`, 'approval_policy = "never"\n');
  Object.assign(w.shell, { CLAUDE_CONFIG_DIR: `${w.home}/.claude-work`, CODEX_HOME: `${w.home}/.codex-work` });
  assert.deepEqual(await both(), ["never", "never"]);
  // An account of its own has its own folder, whatever the shell says.
  mode(".herdr/accounts/claude/calm", "manual");
  put(`${w.home}/.herdr/accounts.json`, { claude: { default: "calm", accounts: [{ id: "calm" }] } });
  assert.deepEqual(await both(), ["yes", "never"]);
  put(`${w.home}/.herdr/accounts.json`, {});
  assert.deepEqual(await both(), ["never", "never"]);
  mode(".claude", "bypassPermissions");
  mode(".claude-work", "manual");
  assert.deepEqual(await both(), ["yes", "never"]);
  // Where it can't be told which folder it is: never "yes".
  mode(".claude", "manual");
  for (const odd of [{ CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" }, { CLAUDE_CONFIG_DIR: "here", CODEX_HOME: "~/x" }, { CLAUDE_CONFIG_DIR: null, CODEX_HOME: null, HOME: `${w.home}/work` }, { HOME: w.home, cannot: true }]) {
    Object.assign(w.shell, odd);
    assert.deepEqual(await both(), ["unknown", "unknown"], JSON.stringify(odd));
  }
});

test("what the shell says of the settings folders is asked of the engine, in the shell a start goes through", { skip: fs.existsSync("/bin/zsh") ? false : "no zsh here" }, async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "starts-"))), asked = [];
  made.push(home);
  const engine = await new StandIn(`${home}/e.sock`).open(), of = (shell, more = {}) => new ShellEnv({ socket: () => `${home}/e.sock`, shell, ...more });
  engine.shell = ({ argv, cwd }) => { asked.push(argv[0]); return execFileSync(argv[0], argv.slice(1), { cwd, encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: home, CODEX_HOME: "/of the engine" }, stdio: ["ignore", "pipe", "ignore"] }); };
  try {
    put(`${home}/.zshrc`, 'echo hello\nexport CLAUDE_CONFIG_DIR="$HOME/of zsh"\nprintf "no line end"\n');
    put(`${home}/.bash_profile`, "export CLAUDE_CONFIG_DIR=\nunset CODEX_HOME\n");
    assert.deepEqual(await of("/bin/zsh").said(), { HOME: home, CLAUDE_CONFIG_DIR: `${home}/of zsh`, CODEX_HOME: "/of the engine" });
    assert.deepEqual(await of("/bin/bash").said(), { HOME: home, CLAUDE_CONFIG_DIR: "", CODEX_HOME: null });
    // A start doesn't go through this one either (agentargv.js).
    assert.deepEqual(await of("/bin/tcsh").said(), { HOME: home, CLAUDE_CONFIG_DIR: null, CODEX_HOME: "/of the engine" });
    assert.deepEqual(asked, ["/bin/zsh", "/bin/bash", "/bin/sh"]);
    // Kept for a while, and one question for all who ask at once.
    const kept = of("/bin/bash", { kept: 300 });
    await Promise.all([kept.said(), kept.said()]);
    await kept.said();
    assert.equal(asked.length, 4);
    put(`${home}/.bash_profile`, "export CLAUDE_CONFIG_DIR=/new\n");
    await new Promise((r) => setTimeout(r, 350));
    assert.equal((await kept.said()).CLAUDE_CONFIG_DIR, "/new");
    // No answer is kept as long: one list asks once, however many there are in it.
    const none = of("/bin/zsh", { kept: 300 }), w = world(), n = asked.length;
    engine.shell = ({ argv }) => { asked.push(argv[0]); return null; };
    w.starts.env = none;
    for (const again of [1, 2]) { const { who } = await w.list(); assert.deepEqual([who.filter((r) => r.asks === "yes").length, who.length > 5, asked.length - n], [0, true, 1], again); }
    await new Promise((r) => setTimeout(r, 350));
    await w.list();
    assert.equal(asked.length - n, 2);
    // An engine that can't, half an answer, no engine.
    engine.shell = () => null;
    assert.equal(await of("/bin/zsh").said(), null);
    engine.shell = () => "__herdr_ws_env__=/h\n__herdr_ws_env__";
    assert.equal(await of("/bin/zsh").said(), null);
  } finally { await engine.close(); }
  // Without an engine nobody was asked, so the next one is.
  const late = of("/bin/zsh");
  assert.equal(await late.said(), null);
  fs.rmSync(`${home}/e.sock`, { force: true });
  const next = await new StandIn(`${home}/e.sock`).open();
  try { assert.equal((await late.said()).HOME, home); } finally { await next.close(); }
});
test("a shell that gives no answer in time holds a list up once, not for every row", async () => {
  const w = world();
  let n = 0;
  w.starts.env = { said: async () => { n++; await new Promise((r) => setTimeout(r, 100)); return null; } };
  await w.list();
  assert.equal(n, 1);
});

test("Antigravity asks only while none of its projects holds more than a name", async () => {
  const w = world(), projects = `${w.home}/.gemini/config/projects`, asks = async () => { const r = row(await w.list(), "agent agy"); return [r.asks, r.sign]; };
  put(`${w.home}/.gemini/antigravity-cli/settings.json`, { agentMode: "default" });
  assert.deepEqual(await asks(), ["yes", false]); // no projects at all
  put(`${projects}/one.json`, { id: "one", name: "One" });
  assert.deepEqual(await asks(), ["yes", false]);
  put(`${projects}/two.json`, { id: "two", name: "Two", permissions: { allow: ["command(*)"] } });
  assert.deepEqual(await asks(), ["unknown", true]);
  fs.rmSync(`${projects}/two.json`);
  assert.deepEqual(await asks(), ["yes", false]);
  fs.chmodSync(projects, 0o000);
  try { assert.deepEqual(await asks(), ["unknown", true]); } finally { fs.chmodSync(projects, 0o700); }
});

test("a folder is a key of the list, never a path, and one that isn't there any more is no-folder", async () => {
  const w = world();
  for (const place of [w.web, "web", "zzzzzzzzzzzz", ""]) {
    const a = await w.list(place);
    assert.equal(a.state, "no-folder", place);
    assert.equal(a.place, null);
    assert.deepEqual(a.who, []);
    assert.equal(a.places.projects[0].name, "web");
    assert.equal(a.last, null);
    assert.deepEqual(await w.starts.one(w.def(), "agent claude", place), { why: "place" });
  }
});

test("no answer holds a full path", async () => {
  const w = world(), a = await w.list();
  const places = [undefined, a.places.projects[0].place, a.places.projects[0].trees[0].place, "nope"];
  for (const p of places) {
    const all = JSON.stringify(await w.list(p));
    assert.ok(!all.includes(w.home), all.slice(all.indexOf(w.home) - 80, all.indexOf(w.home) + 80));
  }
});

test("a switched-off workspace isn't there, and its presets are nowhere", async () => {
  const w = world();
  assert.throws(() => w.def("shop"), /not_there/);
  assert.ok(!JSON.stringify(await w.list()).includes("secret-seller"));
});

test("a mistake in the settings: broken, nobody", async () => {
  const w = world({ off: [] });
  put(`${w.ws}/acme/workspace.jsonc`, "{ nope");
  const a = await w.list();
  assert.equal(a.state, "broken");
  assert.deepEqual(a.who, []);
  assert.deepEqual(a.places, { root: null, projects: [] });
});

test("Herdr's engine isn't running: everything is there all the same", async () => {
  const w = world();
  w.reads.gate.running = () => false;
  const a = await w.list();
  assert.equal(a.state, "not-running");
  assert.ok(a.who.length && a.place && a.places.root);
});

test("folders still being read: reading, no place to start in, nothing that says yes", async () => {
  const w = world();
  await w.list(); // now the folders are known
  w.reads.files.ground = async () => null;
  const a = await w.list();
  assert.equal(a.state, "reading");
  assert.equal(a.place, null);
  assert.equal(a.places.projects[0].state, "reading");
  assert.ok(a.who.length && a.who.every((r) => r.asks !== "yes" && r.sign));
  for (const p of [a.places.root, ...a.places.projects, ...a.places.projects[0].trees]) for (const k of Object.keys(p)) assert.ok(["place", "name", "branch", "commit", "state", "trees"].includes(k), k);
});

test("a start while the folders are being read again goes by those that were known", async () => {
  const w = world(), place = (await w.list()).places.projects[0].place;
  w.reads.files.ground = async () => null; // git or the disk takes too long
  assert.deepEqual((await w.starts.one(w.def(), "agent claude", place)).place, { key: place, at: w.web, name: "web" });
  assert.deepEqual(await w.starts.one(w.def(), "agent claude", "f00000000000"), { why: "place" });
});

test("last is the last start's who, only while that one is there", async () => {
  const w = world();
  w.last("own reviewer");
  assert.deepEqual((await w.list()).last, { who: "own reviewer" });
  w.last("agent gemini"); // hidden
  assert.equal((await w.list()).last, null);
});

test("without the window's file: programs.json's agents and codex, and no launcher", async () => {
  const w = world({ window: false });
  put(`${w.appHome}/programs.json`, { programs: { claude: { run: ["claude"] }, sh: { run: ["sh"], shell: true }, git: { name: "Git" } } });
  const a = await w.list();
  assert.deepEqual(names(a).filter((n) => n.startsWith("agent ")), ["agent claude", "agent codex"]);
  assert.equal(row(a, "agent claude").name, "Claude Code");
});

test("one(): the row read afresh, the folder's path, and how to start it", async () => {
  const w = world(), a = await w.list(), place = a.places.projects[0].place;
  const one = await w.starts.one(w.def(), "own reviewer", place, { model: "sonnet", effort: "low" });
  assert.deepEqual(one.place, { key: place, at: w.web, name: "web" });
  assert.equal((await w.starts.one(w.def(), "own reviewer", a.place)).place.own, true);
  assert.equal(one.row.sum, row(a, "own reviewer").sum);
  const l = one.launch("Fix it");
  assert.deepEqual(l, { argv: ["herdr-ws-agent", "--instructions", `${w.ws}/acme/agents/reviewer.md`, "claude", "--model", "sonnet", "--effort", "low"], task: "Fix it", checked: fs.readFileSync(`${w.ws}/acme/agents/reviewer.md`, "utf8") });
  assert.equal(crypto.createHash("sha256").update(l.checked).digest("hex"), one.row.sum);
  // A word that wasn't listed goes nowhere.
  const odd = await w.starts.one(w.def(), "agent claude", place, { model: "--dangerously-skip-permissions", effort: "lots" });
  assert.deepEqual(odd.launch(""), { argv: ["herdr-ws-agent", "claude"], task: "" });
  const tidy = await w.starts.one(w.def(), "every tidy up", place);
  assert.equal(tidy.launch("Now").argv[0], "herdr-ws-agent");
  assert.match(tidy.launch("Now").task, /Tidy\.\n\nNow$/);
  // Without the launcher the two that need something in front of a first message get it.
  assert.deepEqual((await w.starts.one(w.def(), "agent pi", place)).launch("@notes"), { argv: ["pi", "--"], task: " @notes" });
  assert.deepEqual((await w.starts.one(w.def(), "agent agy", place)).launch("Hi"), { argv: ["agy", "-i"], task: "Hi" });
  assert.deepEqual((await w.starts.one(w.def(), "agent agy", place)).launch(""), { argv: ["agy"], task: "" });
  assert.deepEqual(await w.starts.one(w.def(), "agent gemini", place), { why: "who" });
  // What the page showed is no pick: the command stays as it's written. A real one goes before the first message.
  put(`${w.ws}/acme/agents/told.md`, '---\ncommand: claude --model=opus -- "Read the notes first."\n---\n');
  assert.deepEqual((await w.starts.one(w.def(), "own told", place, { model: "opus" })).launch("").argv, ["herdr-ws-agent", "claude", "--model=opus", "--", "Read the notes first."]);
  assert.deepEqual((await w.starts.one(w.def(), "own told", place, { model: "sonnet" })).launch("").argv, ["herdr-ws-agent", "claude", "--model", "sonnet", "--", "Read the notes first."]);
  fs.rmSync(`${w.ws}/acme/agents/reviewer.md`);
  assert.deepEqual(await w.starts.one(w.def(), "own reviewer", place), { why: "who" });
});

test("starts is a call of the gate", async () => {
  const w = world();
  assert.ok(w.reads.gate.names().includes("starts"));
});
