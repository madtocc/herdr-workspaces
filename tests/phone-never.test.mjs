// The mark "it was started to never ask" (phone/neverfacts.js, phone/engine.js): which agents carry it, for how long, and that nothing else of a
// command line gets out of the worker.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { StandIn, home, number, MAC, ANN, BEN, sha, until, wait } from "./phone-start-world.mjs";
import { agentWords, bySettings, byWords, canForbid, forbidden, isFirst, mayOpen, wordsGone } from "../mods/ws-switcher/phone/neverfacts.js";
import { Engine, keep } from "../mods/ws-switcher/phone/engine.js";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { asksOf, flagsKnown, forbidRead } from "../mods/ws-switcher/asksfacts.js";
import { agentArgv } from "../mods/ws-switcher/agentargv.js";
import { labelsOf } from "../mods/ws-switcher/phonestartfacts.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";

const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const J = JSON.stringify, NEVER = J({ permissions: { defaultMode: "bypassPermissions" } }), SECRET = "sk-zebra-4711-quagga";
const SKIP = "--dangerously-skip-permissions";
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

// ---- the words

test("the agent's words, from its own on", () => {
  for (const [argv, want] of [
    [["claude", "-c"], ["claude", "-c"]], [["/opt/x/claude", "a b"], ["claude", "a b"]], [["claude-code"], ["claude"]], [["antigravity", "x"], ["agy", "x"]],
    [["node", "/x/bin/codex.js", "--yolo"], ["codex", "--yolo"]], [["/usr/bin/node", "/x/codex", "-a", "never"], ["codex", "-a", "never"]], [["/bin/sh", "/x/pi"], ["pi"]],
    [["env", "X=1", "claude", SKIP], ["claude", SKIP]], [["env", "X=1", "node", "/x/codex.js"], ["codex"]],
    [["herdr-ws-agent", "--skip-permissions", "claude"], ["herdr-ws-agent", "--skip-permissions", "claude"]], [["/bin/sh", "/x/herdr-ws-agent", "pi"], ["herdr-ws-agent", "pi"]],
    [["vim", "claude"], null], [["grep", "pi", "x"], null], [["zsh", "-lic", "claude"], null], [["node", "/x/server.js", "claude"], null], [["zsh"], null], [["env"], null], [[], null], [null, null], [undefined, null], [[7, {}], null],
  ]) assert.deepEqual(agentWords(argv), want, J(argv));
});

// asksfacts.js' own cases (phone-start-rules.test.mjs), without its files.
const CASES = [
  ["pi"], ["pi", "--thinking", "high"], ["claude", SKIP], ["claude", "--permission-mode", "bypassPermissions"], ["claude", "--permission-mode=dontAsk"],
  ["codex", "--yolo"], ["codex", "-a", "never"], ["codex", "--ask-for-approval", "never"], ["codex", "--ask-for-approval=never"], ["codex", "-c", 'approval_policy="never"'], ["codex", "--config", "approval_policy = never"], ["agy", SKIP],
];
const OTHERS = [
  ["claude"], ["claude", "--permission-mode", "manual"], ["claude", "--permission-mode", "auto"], ["claude", "--allow-dangerously-skip-permissions"], ["claude", "-c"], ["claude", "--resume", "1-2"], ["claude", "--what"], ["claude", "--settings", "/some/file.json"],
  ["codex"], ["codex", "-a", "on-request"], ["codex", "exec", "x"], ["codex", "-p", "x"], ["agy"], ["agy", "--mode", "accept-edits"], ["opencode"], ["grok"],
];
// asksfacts.js leans to "never" on purpose: before a start a wrong "yes" is the mistake that counts. Here a wrong mark is, so these have none by their words.
const PLAIN = "--allow-dangerously-skip-permissions", LEANS = [
  // Rules that nobody reads here may have these ask all the same.
  ["grok", "--always-approve"], ["opencode", "--auto"], ["herdr-ws-agent", "--skip-permissions", "grok"], ["herdr-ws-agent", "--skip-permissions", "opencode"], ["env", "A=1", "grok", "--always-approve"],
  ...["plan", "manual", "default", "acceptEdits", "auto"].map((m) => ["claude", PLAIN, "--permission-mode", m]), ["claude", "--", SKIP], ["claude", "Look at it", "--", SKIP], ["codex", "--", "--yolo"], ["agy", "--", SKIP], ["grok", "--", "--always-approve"],
  ["claude", "--append-system-prompt", SKIP], ["claude", "--what", SKIP], ["codex", "-m", "--yolo"], ["gemini", "--what", "-y"], ["gemini", "-y"], ["gemini", "--yolo"], ["herdr-ws-agent", "--skip-permissions", "gemini"], /* in a folder it doesn't trust it asks all the same */ ["claude", SKIP, "--permission-mode", "plan"], ["codex", "--yolo", "-a", "on-request"], ["agy", SKIP, "--mode", "plan"],
  ["claude", "--settings", J({ permissions: { defaultMode: "dontAsk" } })], ["claude", "-c", "--settings", NEVER], // the managed settings count before these, and a conversation brings its own mode
  ["claude", SKIP, "--settings", J({ permissions: { disableBypassPermissionsMode: "disable" } })], ["claude", SKIP, "--settings", "/x/other.json"],
  ...["claude", "agy"].flatMap((name) => [[name, SKIP], ["herdr-ws-agent", "--skip-permissions", name]].map((by) => [...by, "--settings", J({ permissions: { ask: ["command(git push)"] } })])), ["agy", SKIP, "--settings", "/x/other.json"],
  ["claude", SKIP, "--settings", J({ permissions: { blockReadsOutsideWorkingDirectories: true } })],
  ["herdr-ws-agent", "--task", "--skip-permissions", "claude"], ["herdr-ws-agent", "--task", "x", "codex", "--", "--yolo"],
];
test("by its words: where asksfacts.js leans to never there's no mark", () => {
  for (const argv of LEANS) { assert.equal(asksOf(argv), "never", J(argv)); assert.equal(byWords(argv), false, J(argv)); }
  for (const more of [[], ["--permission-mode", "bypassPermissions"], ["--permission-mode", "dontAsk"]]) assert.equal(byWords(["claude", PLAIN, ...more]), more.length > 0, J(more));
  for (const argv of [["claude", SKIP, "--", "Fix it"], ["claude", "Fix it", SKIP], ["claude", "--agent", "x", SKIP], ["claude", "--permission-mode", "plan", "--permission-mode", "dontAsk"], ["codex", "resume", "1-2", "--yolo"], ["codex", "--yolo", "-a", "never"]]) assert.equal(byWords(argv), true, J(argv));
});
test("by its words: what asksfacts.js calls never, and nothing else", () => {
  for (const [list, want] of [[CASES, true], [OTHERS, false]]) for (const argv of list) {
    assert.equal(asksOf(argv) === "never", want, J(argv)); // the case itself
    const [name, ...more] = argv;
    for (const at of [argv, ["node", `/x/bin/${name}`, ...more], ["node", `/x/${name}.js`, ...more], ["/bin/sh", `/x/${name}`, ...more], [`/x/${name}`, ...more], ["env", "A=1", ...argv], ["herdr-ws-agent", "--model", "x", ...argv]]) assert.equal(byWords(at), want, J(at));
  }
  assert.ok(byWords(["herdr-ws-agent", "--skip-permissions", "claude"]));
  assert.ok(!byWords(["herdr-ws-agent", "--preset", "x"]));
  assert.ok(!byWords(["vim", "pi"]) && !byWords(null));
});

test("words that were written over say nothing, but for the name", () => {
  assert.deepEqual([["claude", "", "", ""], ["claude"], ["claude", "", "x"], [], null].map(wordsGone), [true, false, false, false, false]);
  assert.deepEqual([["pi", "", ""], ["claude", "", ""], ["codex", "", ""]].map(byWords), [true, false, false]);
});

// ---- the settings

const H = "/h/ann", F = "/h/ann/work/acme", MADE = 1000;
// files: path -> text, or { text, at }, or an error's code. A folder: { names, at }.
const disk = (files, seen = []) => {
  const of = (p) => { seen.push(p); const f = files[p]; if (f === undefined) return null; if (typeof f === "string" && /^E[A-Z]+$/.test(f)) throw Object.assign(new Error(`${p} ${SECRET}`), { code: f }); return typeof f === "string" ? { text: f, at: MADE } : f; };
  return { read: async (p) => { const f = of(p); if (f?.names) throw Object.assign(new Error("dir"), { code: "EISDIR" }); return f; }, list: async (p) => of(p), there: async (p) => files[p] !== undefined };
};
const by = (argv, files, more = {}) => bySettings(argv, { home: H, folder: F, made: MADE, io: disk(files), may: async () => true, ...more });
const TOML = `${H}/.codex/config.toml`, OWN = `${H}/.claude/settings.json`, never = 'approval_policy = "never"\n';
test("by its settings: only as they were when it started, and only when all of it can be told", async () => {
  const yes = async (what, ...a) => assert.equal(await by(...a), true, what), no = async (what, ...a) => assert.equal(await by(...a), false, what);
  await yes("Codex, older", ["codex"], { [TOML]: { text: never, at: 999 } });
  await yes("the very same moment", ["node", "/x/codex.js"], { [TOML]: never });
  await no("newer", ["codex"], { [TOML]: { text: never, at: 1001 } });
  await no("no time at all", ["codex"], { [TOML]: { text: never } });
  await no("another file that counts is newer", ["codex"], { [TOML]: never, [`${F}/.codex/config.toml`]: { text: 'model = "x"\n', at: 1001 } });
  await no("can't be read", ["codex"], { [TOML]: "EACCES" });
  await no("another one can't be read", ["codex"], { [TOML]: never, "/etc/codex/config.toml": "EACCES" });
  await no("its folder of rules can't be read", ["codex"], { [TOML]: never, [`${H}/.codex/rules`]: "EACCES" });
  await no("a rule is newer", ["codex"], { [TOML]: never, [`${H}/.codex/rules`]: { names: ["a.rules"], at: 1 }, [`${H}/.codex/rules/a.rules`]: { text: "", at: 1001 } });
  await no("another account", ["codex"], { [TOML]: never, [`${H}/.herdr/accounts/codex`]: { names: ["work"], at: 1 } });
  await no("whether there's another account can't be told", ["codex"], { [TOML]: never, [`${H}/.herdr/accounts/codex`]: "EACCES" });
  await yes("an empty folder of accounts, and another agent's", ["codex"], { [TOML]: never, [`${H}/.herdr/accounts/codex`]: { names: [], at: 1 }, [`${H}/.herdr/accounts/claude`]: { names: ["work"], at: 1 } });
  await no("a flag says otherwise", ["codex", "-a", "on-request"], { [TOML]: never });
  await no("nothing says so", ["codex"], { [TOML]: "" });
  await yes("Claude Code", ["claude"], { [OWN]: NEVER });
  await no("the project says otherwise", ["claude"], { [OWN]: NEVER, [`${F}/.claude/settings.json`]: J({ permissions: { defaultMode: "default" } }) });
  await no("a file that's half written", ["claude"], { [OWN]: NEVER, [`${F}/.claude/settings.json`]: "{ not json" });
  await no("a folder of managed settings", ["claude"], { [OWN]: NEVER, "/Library/Application Support/ClaudeCode/managed-settings.d": { names: ["a"], at: 1 } });
  await yes("a checkout's own .git is no setting", ["claude"], { [OWN]: NEVER, [`${F}/.git`]: { names: ["HEAD"], at: 5000 } });
  await yes("nor is a worktree's", ["claude"], { [OWN]: NEVER, [`${F}/.git`]: { text: "gitdir: /r/.git/worktrees/x\n", at: 5000 } });
  await no("whether there's a main checkout can't be told", ["claude"], { [OWN]: NEVER, [`${F}/.git`]: "EACCES" });
  await no("the main checkout's settings count too", ["claude"], { [OWN]: NEVER, [`${F}/.git`]: { text: "gitdir: /r/.git/worktrees/x\n", at: 1 }, "/r/.claude/settings.local.json": { text: "{}", at: 1001 } });
  // Who may say it: the person's own file and the managed ones. A project's only takes it away.
  const local = `${F}/.claude/settings.local.json`, its = `${F}/.claude/settings.json`, managed = "/Library/Application Support/ClaudeCode/managed-settings.json", modes = (m, more) => J({ permissions: { defaultMode: m, ...more } }), LOCK = { disableBypassPermissionsMode: "disable" };
  for (const p of [its, local, `${H}/work/.claude/settings.local.json`]) for (const m of ["bypassPermissions", "dontAsk"]) await no(`only ${p} says ${m}`, ["claude"], { [p]: modes(m) });
  await no("the main checkout's", ["claude"], { [`${F}/.git`]: { text: "gitdir: /r/.git/worktrees/x\n", at: 1 }, "/r/.claude/settings.local.json": NEVER });
  await yes("the managed ones", ["claude"], { [managed]: NEVER });
  await yes("its own, and the project's says the same", ["claude"], { [OWN]: NEVER, [its]: NEVER });
  await yes("its own dontAsk", ["claude"], { [OWN]: modes("dontAsk") });
  await yes("on the command line itself", ["claude", "--settings", NEVER], {});
  await no("but the managed ones say otherwise", ["claude", "--settings", NEVER], { [managed]: modes("default") });
  for (const p of [OWN, its, local, managed]) await no(`forbidden in ${p}`, ["claude"], { [OWN]: NEVER, [p]: p === OWN ? modes("bypassPermissions", LOCK) : J({ permissions: LOCK }) });
  await no("forbidden on the command line", ["claude", "--settings", J({ permissions: LOCK })], { [OWN]: NEVER });
  await yes("--allow-… beside its own", ["claude", "--allow-dangerously-skip-permissions"], { [OWN]: NEVER });
  await no("--allow-… alone", ["claude", "--allow-dangerously-skip-permissions"], {});
  await no("a mode on the command line decides", ["claude", "--allow-dangerously-skip-permissions", "--permission-mode", "plan"], { [OWN]: NEVER });
  const repos = `${F}/.codex/config.toml`;
  for (const p of [repos, `${H}/work/.codex/config.toml`]) await no("only a project's, and nobody knows whether Codex trusts it", ["codex"], { [p]: never });
  await no("a project's says otherwise", ["codex"], { [TOML]: never, [repos]: 'approval_policy = "on-request"\n' });
  await yes("a project's says something else", ["codex"], { [TOML]: never, [repos]: 'model = "x"\n' });
  await yes("the Mac's own", ["codex"], { "/etc/codex/config.toml": never });
  await yes("a profile's file", ["codex", "-p", "q"], { [`${H}/.codex/q.config.toml`]: never });
  await no("a profile in the old way", ["codex", "-p", "q"], { [TOML]: `[profiles.q]\n${never}` });
  await no("a profile that says otherwise", ["codex", "-p", "q"], { [TOML]: `${never}[profiles.q]\napproval_policy = "on-request"\n` });
  await no("a profile named by a file", ["codex"], { [TOML]: `${never}profile = "q"\n` });
  await no("it refuses some by itself", ["codex"], { [TOML]: never, "/etc/codex/config.toml": "[approval_policy.granular]\nrules = false\n" });
  const only = (...p) => `allowed_approval_policies = ${J(p)}\n`, rules = "/etc/codex/requirements.toml";
  await no("the Mac's rules don't allow it", ["codex"], { [TOML]: never, [rules]: only("on-request") });
  await yes("they do", ["codex"], { [TOML]: never, [rules]: only("on-request", "never") });
  await no("Antigravity, only a repo's file", ["agy"], { [`${F}/.agents/hooks.json`]: J({ toolPermission: "always-proceed" }) });
  await no("Antigravity, a project with something of its own", ["agy"], { [`${H}/.gemini/antigravity-cli/settings.json`]: J({ toolPermission: "always-proceed" }), [`${H}/.gemini/config/projects`]: { names: ["a.json"], at: 1 }, [`${H}/.gemini/config/projects/a.json`]: J({ name: "a", permissions: {} }) });
  await yes("Antigravity", ["agy"], { [`${H}/.gemini/antigravity-cli/settings.json`]: J({ toolPermission: "always-proceed" }) });
  for (const more of [{ folder: "" }, { made: null }, { made: undefined }]) assert.equal(await by(["claude"], { [OWN]: NEVER }, more), false, J(more));
  const seen = [];
  for (const argv of [["pi"], ["grok"], ["vim", "claude"], ["herdr-ws-agent", "claude"], null]) assert.equal(await by(argv, {}, { io: disk({ [OWN]: NEVER }, seen) }), false);
  assert.deepEqual(seen, []);
});
test("a rule that has it ask all the same takes the mark away, by a flag and by the settings", async () => {
  const asks = (ask, more) => J({ permissions: { ask, ...more } }), AGY = `${H}/.gemini/antigravity-cli/settings.json`;
  const flag = (files) => forbidden("claude", { home: H, folder: F, io: disk(files), may: async () => true });
  for (const p of [OWN, `${F}/.claude/settings.json`, `${F}/.claude/settings.local.json`, `${H}/work/.claude/settings.local.json`, "/Library/Application Support/ClaudeCode/managed-settings.json", `${H}/.claude/remote-settings.json`]) {
    for (const ask of [["Bash"], ["Bash(git push *)"], "Bash", null]) {
      assert.equal(await flag({ [p]: asks(ask) }), true, `${p} ${J(ask)}`);
      assert.equal(await by(["claude"], { [OWN]: NEVER, [p]: asks(ask, { defaultMode: "bypassPermissions" }) }), false, `${p} ${J(ask)}`);
    }
    assert.equal(await flag({ [p]: asks([]) }), false, p);
  }
  assert.equal(await flag({ [`${H}/.herdr/accounts/claude`]: { names: ["work"], at: 1 }, [`${H}/.herdr/accounts/claude/work/settings.json`]: asks(["Bash"]) }), true);
  assert.equal(await by(["claude"], { [OWN]: asks([], { defaultMode: "bypassPermissions" }) }), true);
  assert.deepEqual([byWords(["claude", SKIP, "--settings", asks(["Bash"])]), byWords(["claude", SKIP, "--settings", asks([])])], [false, true]);
  assert.deepEqual(await Promise.all([["command(git push)"], []].map((ask) => by(["agy"], { [AGY]: J({ toolPermission: "always-proceed", permissions: { ask } }) }))), [false, true]);
});
test("Antigravity's flag: what its own settings or a project's have it ask about takes the mark away", async () => {
  const at = (root) => `${root}/.gemini/antigravity-cli/settings.json`, AGY = at(H), PROJECTS = `${H}/.gemini/config/projects`, asks = (ask) => J({ permissions: { ask } }), project = (text, name = "a.json") => ({ [PROJECTS]: { names: [name], at: 1 }, [`${PROJECTS}/${name}`]: text });
  const work = { [`${H}/.herdr/accounts/agy`]: { names: ["work"], at: 1 } }, WORK = at(`${H}/.herdr/accounts/agy/work`), flag = (files) => forbidden("agy", { home: H, folder: F, io: disk(files), may: async () => true });
  assert.equal(canForbid("agy"), true);
  for (const files of [{}, { [AGY]: asks([]) }, { [AGY]: J({ toolPermission: "strict", permissions: { allow: ["command(git)"], deny: ["command(rm)"] } }) }, { [PROJECTS]: { names: [], at: 1 } }, project(J({ id: "1", name: "a", permissions: { allow: ["command(git)"] } })), project("x", ".DS_Store"), { ...work, [WORK]: asks([]) }]) assert.equal(await flag(files), false, J(files));
  for (const bad of [asks(["command(git push)"]), asks("command(rm)"), J({ permissions: "odd" }), "{ not json", "[]", "EACCES"]) for (const files of [{ [AGY]: bad }, project(bad), { ...work, [WORK]: bad }]) assert.equal(await flag(files), true, J(files));
  assert.equal(await flag({ [PROJECTS]: "EACCES" }), true);
  assert.equal(await forbidden("agy", { home: H, folder: F, io: disk({}), may: async () => false }), true);
});
test("Codex under a company's rules: none, by a flag and by its config", async () => {
  const PREFS = "/Library/Managed Preferences", PLIST = "com.openai.codex.plist", CACHE = "cloud-config-bundle-cache.json", bundle = (contents) => J({ signed_payload: { version: 1, bundle: { requirements_toml: [{ contents }] } }, signature: "x" }), user = "ann";
  const both = async (files, mac = { user }) => [!(await forbidden("codex", { home: H, folder: F, io: disk(files), may: async () => true, mac })), await by(["codex"], { [TOML]: never, ...files }, { mac })];
  for (const files of [{}, { [`${PREFS}/ben/${PLIST}`]: "x" }, { [`${PREFS}/com.example.other.plist`]: "x" }, { [`${H}/.codex/${CACHE}`]: bundle('model = "x"') }]) assert.deepEqual(await both(files), [true, true], J(files));
  for (const files of [`${PREFS}/${PLIST}`, `${PREFS}/${user}/${PLIST}`].flatMap((p) => ["bplist00", "", "EACCES"].map((t) => ({ [p]: t })))) assert.deepEqual(await both(files), [false, false], J(files));
  for (const t of [bundle('allowed_approval_policies = ["on-request"]'), "EACCES"]) assert.deepEqual(await both({ [`${H}/.codex/${CACHE}`]: t }), [false, false], t);
  const own = `${H}/.herdr/accounts/codex`;
  assert.equal((await both({ [own]: { names: ["work"], at: 1 }, [`${own}/work/${CACHE}`]: bundle('allowed_approval_policies = ["on-request"]') }))[0], false);
  assert.deepEqual(await both({}, { user: "" }), [false, false]); // whose they'd be can't be told
  for (const shut of [null, `${PREFS}/${PLIST}`, `${PREFS}/${user}/${PLIST}`]) assert.equal(await forbidRead("codex", { home: H, folder: F, prefs: PREFS, user }, async (p) => { if (p === shut) throw new Error("no"); return null; }), shut !== null, shut);
  // On the disk, in a folder that's handed in.
  const h = home(), prefs = `${h}/prefs`, look = async () => !(await forbidden("codex", { home: h, folder: `${h}/work/acme`, may: async () => true, mac: { prefs, user } }));
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  assert.equal(await look(), true);
  put(`${prefs}/ben/${PLIST}`, "x"); assert.equal(await look(), true);
  put(`${prefs}/${user}/${PLIST}`, "x"); assert.equal(await look(), false);
  fs.rmSync(`${prefs}/${user}/${PLIST}`); assert.equal(await look(), true);
  put(`${prefs}/${PLIST}`, "x"); assert.equal(await look(), false);
});
test("Claude Code: asking for reads outside its folder takes the mark away, and an agent that its settings name takes theirs", async () => {
  const flag = async (files) => !(await forbidden("claude", { home: H, folder: F, io: disk(files), may: async () => true })), its = `${F}/.claude/settings.json`;
  const with_ = (o, p = {}) => J({ permissions: { defaultMode: "bypassPermissions", ...p }, ...o });
  for (const p of [OWN, its, `${F}/.claude/settings.local.json`, "/Library/Application Support/ClaudeCode/managed-settings.json"]) {
    for (const [on, want] of [[true, false], ["odd", false], [false, true]]) {
      const files = { [OWN]: NEVER, [p]: with_({}, { blockReadsOutsideWorkingDirectories: on }) };
      assert.deepEqual([await flag(files), await by(["claude"], files)], [want, want], `${p} ${on}`);
    }
    const files = { [OWN]: NEVER, [p]: with_({ agent: "careful" }) };
    assert.deepEqual([await flag(files), await by(["claude"], files)], [true, false], p); // the flag counts for that agent too
  }
  assert.equal(await by(["claude", "--settings", J({ agent: "careful" })], { [OWN]: NEVER }), false);
});
test("a folder of Scratch: its own settings alone are opened, and what lies above it only has to be missing", async () => {
  const S = `${H}/.herdr/scratch/kitchen`, all = { [OWN]: NEVER, [TOML]: never }, seen = [];
  const mark = async (how, files = {}, said = "only") => {
    const where = { home: H, folder: S, io: disk({ ...all, ...files }, seen), may: async (at) => at === S && said };
    return how === "flag" ? !(await forbidden("claude", where)) : bySettings([how], { ...where, made: MADE });
  };
  for (const how of ["flag", "claude", "codex"]) {
    assert.equal(await mark(how), true, how);
    assert.equal(await mark(how, {}, false), false, how);
    const at = how === "codex" ? ".codex/config.toml" : ".claude/settings.local.json", asks = how === "codex" ? 'approval_policy = "on-request"\n' : J({ permissions: { ask: ["Bash"] } });
    assert.equal(await mark(how, { [`${S}/${at}`]: asks }), false, how);
    for (const d of [`${H}/.herdr/scratch`, `${H}/.herdr`]) assert.equal(await mark(how, { [`${d}/${at}`]: "" }), false, `${how} ${d}`);
  }
  assert.deepEqual(seen.filter((p) => p.startsWith(`${H}/.herdr/`) && !p.startsWith(`${S}/`) && !p.startsWith(`${H}/.herdr/accounts/`)), []);
  // Another folder of Scratch is no main checkout of this one's.
  assert.equal(await forbidden("claude", { home: H, folder: S, io: disk({ [`${S}/.git`]: { text: `gitdir: ${H}/.herdr/scratch/other/.git/worktrees/x\n`, at: 1 } }), may: async () => "only" }), true);
});
test("Scratch's way in is for its own sessions, by a folder's real path, also where nobody is known to have that folder", async () => {
  const h = home(), root = `${h}/.herdr/scratch`, asked = [];
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  fs.mkdirSync(`${root}/kitchen`, { recursive: true }); fs.symlinkSync(`${root}/kitchen`, `${root}/again`);
  const fence = (more) => ({ homes: { home: h }, look: () => ({ on: [{ id: "scratch", scratch: true }, { id: "acme", scratch: false }] }), learn: async (...a) => { asked.push(a); }, ownerOf: () => null, shows: () => true, opens: () => false, ...more });
  const may = (ws, at, more) => mayOpen(fence(more), ws, `${root}${at}`);
  assert.equal(await may("scratch", "/kitchen"), "only");
  assert.deepEqual(asked, [["", `${root}/kitchen`]]);
  for (const [ws, at, more] of [["acme", "/kitchen"], ["shop", "/kitchen"], ["scratch", "/again"], ["scratch", ""], ["scratch", "/gone"], ["scratch", "/kitchen", { ownerOf: () => ({ id: "acme" }) }], ["scratch", "/kitchen", { shows: () => false }]]) assert.equal(await may(ws, at, more), false, `${ws} ${at}`);
  assert.equal(await may("scratch", "/kitchen", { shows: () => undefined }), undefined); // not to be told yet
});
test("words that are gone: the settings aren't asked", async () => {
  const seen = [];
  for (const [argv, files] of [[["claude", "", "", ""], { [OWN]: NEVER }], [["codex", "", ""], { [TOML]: never }]]) assert.equal(await by(argv, {}, { io: disk(files, seen) }), false);
  assert.deepEqual(seen, []);
});
test("Claude Code goes on with a conversation: settings give no mark, its own words do", async () => {
  for (const go of [["--resume"], ["--resume", "1-2"], ["--resume=1-2"], ["-r", "1-2"], ["--continue"], ["-c"], ["-c", "--fork-session"], ["--model", "opus", "--fork-session", "-r", "1-2"]]) {
    assert.equal(await by(["claude", ...go], { [OWN]: NEVER }), false, J(go));
    assert.equal(await by(["node", "/x/claude", ...go], { [OWN]: NEVER }), false, J(go));
    assert.ok(byWords(["claude", ...go, SKIP]) && byWords(["claude", ...go, "--permission-mode", "bypassPermissions"]), J(go));
  }
  assert.equal(await by(["claude", "--model", "opus", "--chrome", "--verbose"], { [OWN]: NEVER }), true);
  assert.equal(await by(["codex", "-c", "model=x"], { [TOML]: never }), true); // another agent's flag of that name
});
test("Codex and Antigravity go on with a conversation: the same", async () => {
  const AGY = `${H}/.gemini/antigravity-cli/settings.json`, proceed = J({ toolPermission: "always-proceed" });
  for (const go of [["resume"], ["resume", "1-2"], ["resume", "--last"], ["resume", "1-2", "Go on"], ["fork"], ["fork", "1-2"], ["fork", "--last"], ["--model", "x", "resume", "1-2"], ["resume", "1-2", "-s", "read-only"]]) {
    for (const front of [["codex"], ["node", "/x/codex.js"]]) assert.equal(await by([...front, ...go], { [TOML]: never }), false, J(go));
    assert.equal(await by(["codex", ...go, "-p", "q"], { [`${H}/.codex/q.config.toml`]: never }), false, J(go));
    for (const own of [["--yolo"], ["-a", "never"], ["-c", "approval_policy=never"]]) assert.ok(byWords(["codex", ...go, ...own]), J([go, own]));
  }
  for (const go of [["--conversation", "1-2"], ["--conversation=1-2"], ["-c"], ["--continue"]]) {
    assert.equal(await by(["agy", ...go], { [AGY]: proceed }), false, J(go));
    assert.ok(byWords(["agy", SKIP, ...go]), J(go));
  }
});
test("where the settings lie counts: nothing is opened in a folder that may not be looked into", async () => {
  const R = "/r", tree = { [`${F}/.git`]: { text: `gitdir: ${R}/.git/worktrees/x\n`, at: 1 } }, all = { [OWN]: NEVER, [TOML]: never, [`${H}/.gemini/antigravity-cli/settings.json`]: J({ toolPermission: "always-proceed" }) };
  const look = async (how, shut, files = {}) => {
    const seen = [], asked = [], io = disk({ ...all, ...files }, seen), may = async (at, above) => { asked.push([at, Boolean(above)]); return !shut.includes(at); };
    const mark = how === "flag" ? !(await forbidden("claude", { home: H, folder: F, io, may })) : await by([how], {}, { io, may });
    return { mark, seen, asked };
  };
  for (const how of ["flag", "claude", "codex", "agy"]) {
    assert.equal((await look(how, [])).mark, true, how);
    const shut = await look(how, [F]);
    assert.deepEqual([shut.mark, shut.seen.filter((p) => !p.startsWith(`${H}/.`))], [false, []], how);
    const above = await look(how, [`${H}/work`]);
    assert.deepEqual([above.mark, above.seen.filter((p) => p.startsWith(`${H}/work/.`))], [false, []], how);
  }
  for (const how of ["flag", "claude"]) {
    const open = await look(how, [], tree), shut = await look(how, [R], tree);
    assert.deepEqual([open.mark, open.asked.some(([at, above]) => at === R && !above), open.asked.some(([at, above]) => at === `${H}/work` && above)], [true, true, true], how);
    assert.deepEqual([shut.mark, shut.seen.filter((p) => p.startsWith(R))], [false, []], how);
  }
  assert.equal(await by(["claude"], { [OWN]: NEVER }, { may: undefined }), false); // nobody says that it may
});
test("a flag that nobody knows, or settings in a file of its own: settings give no mark, its own words do", async () => {
  for (const more of [["--settings", "/x/other.json"], ["--settings=/x/other.json"], ["--settings"], ["--what"], ["--what", "x"], ["--setting-sources", "project"], ["--from-pr", "7"], ["--model", "opus", "-z"]]) {
    assert.equal(await by(["claude", ...more], { [OWN]: NEVER }), false, J(more));
    assert.equal(byWords(["claude", SKIP, ...more]), !/other\.json/.test(J(more)), J(more)); // that file may forbid it
  }
  for (const more of [["--what"], ["-C", "/x"]]) assert.equal(await by(["codex", ...more], { [TOML]: never }), false, J(more));
  assert.equal(await by(["agy", "--settings", "/x/other.json"], { [`${H}/.gemini/antigravity-cli/settings.json`]: J({ toolPermission: "always-proceed" }) }), false);
  // What it's asked to do is no flag, whatever stands in it, and settings on the command line itself are read.
  for (const more of [["Fix the login"], ["--model", "opus", "--", "--what"], ["--settings", J({ model: "opus" })], ["--append-system-prompt", "--what"], ["--", SKIP]]) assert.equal(await by(["claude", ...more], { [OWN]: NEVER }), true, J(more));
  assert.equal(await by(["claude", "--settings", J({ permissions: { defaultMode: "default" } })], { [OWN]: NEVER }), false);
  assert.deepEqual([flagsKnown(["claude"]), flagsKnown(["herdr-ws-agent", "codex", "-a", "never"]), flagsKnown(["pi"]), flagsKnown([]), flagsKnown(null)], [true, true, false, false, false]);
});
test("from the disk itself", async () => {
  const h = home(), work = `${h}/work/acme`, file = `${h}/.codex/config.toml`, at = (ms, f = file) => fs.utimesSync(f, ms / 1000, ms / 1000), ask = (made) => bySettings(["codex"], { home: h, folder: work, made, may: async () => true });
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  const later = async () => { await wait(20); const made = Date.now(); await wait(20); return made; };
  fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, never);
  const first = await later();
  assert.deepEqual([await ask(first), await ask(first - 1000)], [true, false]);
  at(first + 60000);
  assert.equal(await ask(first + 1000), false); // written after it
  // One that was written long ago and put there since: moved, and as a link.
  fs.writeFileSync(file, "");
  const old = `${h}/old.toml`;
  fs.writeFileSync(old, never); at(1000, old);
  const then = await later();
  fs.renameSync(old, file);
  assert.deepEqual([fs.statSync(file).mtimeMs, await ask(then), await ask(await later())], [1000, false, true]);
  fs.renameSync(file, old); at(1000, old);
  const before = await later();
  fs.symlinkSync(old, file);
  assert.deepEqual([fs.statSync(file).ctimeMs < before, await ask(before), await ask(await later())], [true, false, true]);
  fs.rmSync(file); fs.writeFileSync(file, never); fs.chmodSync(file, 0);
  if (process.getuid()) assert.equal(await ask(await later()), false);
  fs.rmSync(file); fs.mkdirSync(file);
  assert.equal(await ask(await later()), false);
});

test("the program a terminal was started with, and one that came later", async () => {
  const LINE = `/bin/zsh -lic "$@"; printf "\\n[herdr-exit:%s]\\n" "$?"; exec "$0" -li /bin/zsh claude`, ps = (...rows) => async () => rows.join("\n");
  const is = (look, o = { pid: 100, front: 200 }) => isFirst(o, look);
  assert.equal(await is(ps(`  100     1 ${LINE}`, "  200   100 claude")), true);
  assert.equal(await is(ps("  100     1 /bin/zsh -li", "  200   100 claude")), false); // the shell it leaves behind
  assert.equal(await is(ps(`  100     1 ${LINE}`, "  200   150 claude")), false); // one that the agent started
  assert.equal(await is(ps(`  100     1 ${LINE}`)), false);
  assert.equal(await is(async () => { throw new Error("ps"); }), false);
  for (const o of [{ pid: 100, front: 100 }, { pid: null, front: 200 }, { pid: 100, front: null }]) assert.equal(await is(ps(`100 1 ${LINE}`, "200 100 claude"), o), false);
});

// ---- one terminal, as the engine tells of it

const FROM = { address: "t1", state: "live", created_ms: 5000, pid: 100, cwd: "/w", argv: ["zsh"], labels: {}, turn: 0, status: null };
const START = agentArgv(["herdr-ws-agent", "claude", SKIP], { shell: "/bin/zsh", login: true, exit: true }); // the line of a start
const ZSH = { pid: 100, name: "zsh", argv: ["-zsh"], cwd: "/w" }, front = (pid, ...argv) => ({ pid, name: path.basename(argv[0]), argv, cwd: "/w" });
function one({ foreground = ZSH, status = null, ...o } = {}) {
  const logs = [], looks = [], e = new Engine({ socket: () => null, home: "/nonexistent-home", mayRead: () => true, opens: async () => true, log: (...a) => logs.push(a.join(" ")), ...o }), reads = e.reads.bind(e);
  e.reads = (...a) => { const p = reads(...a); looks.push(p); return p; };
  e.take([{ ...FROM, foreground, status }]);
  const its = () => e.terminals.get("t1"), says = (type, data) => e.note("event", { type, terminal: "t1", data });
  return { e, logs, its, marked: async () => { await Promise.all(looks); const t = its(); assert.ok(!("never" in t) || t.never === true, "nothing but true"); return "never" in t; }, comes: (...a) => says("foreground", front(...a)), shell: () => says("foreground", ZSH), reports: (state, app = "claude-code") => says("status", { status: state && { state, app }, status_ms: 1 }), says };
}
test("a record has the mark or has nothing", async () => {
  const has = (argv, more = {}) => { const w = one(); w.e.take([{ ...FROM, foreground: argv && front(200, ...argv), ...more }]); return w.marked(); };
  for (const argv of [["claude", SKIP], ["codex", "--yolo"], ["pi"], ["agy", SKIP]]) assert.equal(await has(argv), true, J(argv));
  for (const [argv, more] of [[["claude"]], [["claude", "--permission-mode", "manual"]], [["zsh"]], [null], [["grok", "--always-approve"]], [["opencode", "--auto"]], [["claude", SKIP], { state: "finished" }], [["pi"], { state: "finished" }]]) assert.equal(await has(argv, more), false, J(argv));
});
test("a flag that the settings forbid gives no mark, and until they were looked at there's none", async () => {
  const LOCK = J({ permissions: { disableBypassPermissionsMode: "disable" } });
  const put = (h, f, text) => { fs.mkdirSync(path.dirname(`${h}/${f}`), { recursive: true }); fs.writeFileSync(`${h}/${f}`, text); };
  const has = async (argv, files, more = {}) => {
    const h = home(), at = `${h}/work/acme`;
    ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
    for (const [f, text] of Object.entries(files)) put(h, f, text);
    if (process.getuid()) for (const f of Object.keys(files)) if (f.endsWith("/.git")) fs.chmodSync(`${h}/${f}`, 0);
    const w = one({ home: h, ...more });
    w.e.take([{ ...FROM, cwd: at, foreground: { ...front(200, ...argv), cwd: at } }]);
    const before = "never" in w.its();
    return [before, await w.marked()];
  };
  assert.deepEqual(await has(["claude", SKIP], {}), [false, true]);
  assert.deepEqual(await has(["claude", SKIP], { ".claude/settings.json": J({ model: "opus" }) }), [false, true]); // written just now: that counts for a "never" of its own alone
  for (const f of [".claude/settings.json", "work/acme/.claude/settings.json", "work/acme/.claude/settings.local.json", ".herdr/accounts/claude/work/settings.json"]) assert.deepEqual(await has(["claude", SKIP], { [f]: LOCK }), [false, false], f);
  assert.deepEqual(await has(["claude", SKIP], { ".claude/settings.json": "{ not json" }), [false, false]);
  if (process.getuid()) assert.deepEqual(await has(["claude", SKIP], { "work/acme/.git": "gitdir: /r/.git/worktrees/x\n" }), [false, false]); // whose main checkout it has can't be told
  assert.deepEqual(await has(["codex", "--yolo"], { ".codex/config.toml": 'approval_policy = "on-request"\n' }), [false, true]);
  assert.deepEqual(await has(["codex", "--yolo"], { ".codex/managed_config.toml": 'approval_policy = "on-request"\n' }), [false, false]); // that one counts before the command line
  assert.deepEqual(await has(["pi"], {}, { mayRead: () => false }), [true, true]);
  assert.deepEqual(await has(["claude", SKIP], {}, { mayRead: () => false }), [false, false]);
});
test("the flag is remembered until a phone comes, though the words are gone by then", async () => {
  const on = { may: false }, w = one({ mayRead: () => on.may });
  w.comes(200, "node", "/x/claude", SKIP); w.comes(200, "claude", "", "");
  assert.equal(await w.marked(), false);
  on.may = true;
  assert.equal(w.e.due(), true);
  w.e.ask = { call: async () => ({ terminals: [{ ...FROM, foreground: front(200, "claude", "", "") }] }) };
  await w.e.words();
  assert.deepEqual([await w.marked(), w.e.due()], [true, false]);
});
test("started by hand in a shell, ended, and another one after it", async () => {
  const w = one();
  assert.equal(await w.marked(), false);
  w.comes(200, "claude", SKIP); assert.equal(await w.marked(), true);
  w.reports("working"); assert.equal(await w.marked(), true);
  w.reports(null); w.shell(); assert.equal(await w.marked(), false);
  w.comes(201, "claude"); assert.equal(await w.marked(), false);
  w.reports("working"); assert.equal(await w.marked(), false);
  w.reports(null); w.shell();
  w.comes(202, "node", "/x/codex.js", "--yolo"); assert.equal(await w.marked(), true);
  w.says("finished", {}); assert.equal(await w.marked(), false);
  assert.equal(w.e.programs.size, 0);
});
test("a tool in front takes the mark away no more than the agent's name", async () => {
  const w = one();
  w.comes(200, "claude", SKIP); w.reports("working");
  w.comes(300, "less", "a.txt"); assert.deepEqual([w.its().coder, await w.marked()], [null, true]);
  w.comes(200, "claude", SKIP); assert.equal(await w.marked(), true);
  // An agent it starts in front of itself isn't the one the session is said to hold.
  w.comes(301, "codex"); assert.equal(await w.marked(), true);
  w.comes(200, "claude", SKIP); w.reports("idle"); assert.equal(await w.marked(), true);
  // One that has said nothing of itself has no name then, and no mark.
  const q = one(); q.comes(200, "claude", SKIP); q.comes(300, "less"); assert.deepEqual([q.its().coder, await q.marked()], [null, false]); q.comes(200, "claude", SKIP); assert.equal(await q.marked(), true);
  // A plain Claude Code that runs a Codex which never asks is still plain.
  const p = one(); p.comes(200, "claude"); p.reports("working"); p.comes(301, "codex", "--yolo"); assert.equal(await p.marked(), false);
});
test("one that writes over its words keeps the mark while it's in front, and gets none by that", async () => {
  const w = one();
  w.comes(200, "node", "/x/claude", SKIP); assert.equal(await w.marked(), true);
  w.comes(200, "claude", "", ""); assert.equal(await w.marked(), true);
  w.e.take([{ ...FROM, foreground: { ...front(200, "claude", "", ""), name: "node" } }]); assert.equal(await w.marked(), true); // a new connection
  w.comes(201, "claude", "", ""); assert.equal(await w.marked(), false); // another one that looks the same
  w.comes(202, "pi", ""); assert.equal(await w.marked(), true);
  // The same number and other words that say something: another program.
  w.comes(203, "claude", SKIP); w.comes(203, "claude", "--permission-mode", "manual"); assert.equal(await w.marked(), false);
});
test("brought back after a restart, and gone from the list", async () => {
  const w = one({ foreground: front(200, "claude", SKIP) });
  assert.equal(await w.marked(), true);
  w.says("restarted", { ...FROM, pid: 900, created_ms: 5000, foreground: front(901, "claude", "--resume", "1-2") }); assert.equal(await w.marked(), false);
  w.says("restarted", { ...FROM, pid: 910, foreground: front(911, "claude", "--resume", "1-2", SKIP) }); assert.equal(await w.marked(), true);
  w.e.ask = { call: async () => ({ terminals: [] }) };
  await w.e.list(); assert.equal(await w.marked(), false);
  assert.equal(w.e.programs.size, 0);
});
test("the settings: read once for a program, with the list, and only when that may be", async () => {
  const h = home(), file = `${h}/.claude/settings.json`, on = { may: false };
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  fs.writeFileSync(file, NEVER);
  const raw = { ...FROM, created_ms: Date.now() + 1000, cwd: `${h}/work/acme`, foreground: { ...front(200, "claude"), cwd: `${h}/work/acme` } };
  let asked = 0, changes = 0;
  const e = new Engine({ socket: () => null, home: h, mayRead: () => on.may, opens: async () => true, onChange: () => changes++ }), reads = e.reads.bind(e), its = () => e.terminals.get("t1");
  e.wanted = true; e.reads = (...a) => { asked++; return reads(...a); };
  e.take([raw]);
  assert.deepEqual([asked, e.due(), "never" in its()], [0, false, false]);
  on.may = true;
  assert.equal(e.due(), true); // a phone came: the clock asks for the list again
  await wait(200); changes = 0;
  e.ask = { call: async () => ({ terminals: [raw] }) };
  await e.words();
  assert.deepEqual([asked, e.due(), "never" in its()], [1, false, false]); // the list didn't wait for it
  await until(() => its().never === true && changes > 0);
  await e.list(); e.note("event", { type: "foreground", terminal: "t1", data: raw.foreground });
  assert.deepEqual([asked, its().never], [1, true]);
  // Written after it started: nothing of that is true of it, and it's been read. The next one there reads for itself.
  const late = Date.now() / 1000 + 60; fs.utimesSync(file, late, late);
  e.note("event", { type: "foreground", terminal: "t1", data: { ...raw.foreground, pid: 201 } });
  await wait(200);
  assert.deepEqual([asked, "never" in its()], [2, false]);
  // Another machine's files aren't here.
  e.take([{ ...raw, address: "far/t1" }]);
  assert.deepEqual([asked, e.due(), "never" in e.terminals.get("far/t1")], [2, false, false]);
});
test("whether a folder opens isn't known yet: it's asked again, and then no more", async () => {
  const says = [undefined, undefined, true], asked = [], w = one({ foreground: front(200, "claude", SKIP), opens: async (t, at) => { asked.push([t.id, at]); return says.length > 1 ? says.shift() : says[0]; } });
  w.e.ask = { call: async () => ({ terminals: [{ ...FROM, foreground: front(200, "claude", SKIP) }] }) };
  assert.deepEqual([await w.marked(), w.e.due()], [false, true]);
  await w.e.words(); assert.deepEqual([await w.marked(), w.e.due()], [false, true]);
  await w.e.words(); assert.deepEqual([await w.marked(), w.e.due()], [true, false]);
  assert.ok(asked.every(([id, at]) => id === "t1" && at === "/w"));
  for (const no of [async () => false, async () => { throw new Error(SECRET); }]) { // one that says no has said it
    const x = one({ foreground: front(200, "claude", SKIP), opens: no });
    assert.deepEqual([await x.marked(), x.e.due(), x.logs.join().includes(SECRET)], [false, false, false]);
  }
});
test("the look for the words that are missing changes nothing else that was heard", async () => {
  const on = { may: false }, gone = { ...FROM, foreground: front(200, "claude", "", ""), argv: START }, w = one({ foreground: gone.foreground, mayRead: () => on.may, signed: () => true, first: async () => true });
  w.says("labels", { labels: { "ws.phone": `acme/${ANN.id}/${number()}`, "ws.phone.name": "Claude Code" } });
  w.says("title", { title: "Fix the totals" }); w.reports("working"); w.says("turn", { turn: 4 });
  // Its answer comes on another connection than the changes, so it may be older than what was heard.
  const old = { ...gone, title: "Claude Code" }, asked = [], its = w.its();
  w.e.ask = { call: async (m) => { asked.push(m); return { terminals: [old, { ...old, address: "t3" }, { ...old, created_ms: 1 }] }; } };
  on.may = true;
  await w.e.words();
  await until(() => w.its().never);
  assert.equal(w.its(), its);
  assert.deepEqual([asked, its.title, its.status.state, its.turn, [...w.e.terminals.keys()], w.e.due()], [["terminal.list"], "Fix the totals", "working", 4, ["t1"], false]);
});
test("while its settings are read the agent may be another one", async () => {
  let go;
  const w = one({ signed: () => true, first: () => new Promise((r) => { go = r; }) }), labels = { "ws.phone": `acme/${ANN.id}/${number()}`, "ws.phone.name": "Claude Code" };
  w.e.take([{ ...FROM, labels, argv: START, foreground: front(201, "claude", "", "") }]); await until(() => go); const second = go;
  w.shell(); w.comes(202, "claude", "--what");
  second(true); await wait(50);
  assert.ok(!("never" in w.its())); // the first one's look never ends
});

// ---- in the worker, as a phone hears it

async function worker({ settings = null } = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), dir = `${h}/.herdr/phone`, heard = [], logs = [];
  console.log("the HOME of this test:", h);
  fs.writeFileSync(`${dir}/phones.json`, J({ v: 1, phones: [ANN, BEN].map((p) => ({ ...p, kind: "iphone", lineKey: p.id, added: 1, confirmed: 1, last: null, removed: null, how: null, told: null, seen: null })) }));
  fs.writeFileSync(`${dir}/switch`, "on\n");
  if (settings) fs.writeFileSync(`${h}/.claude/settings.json`, settings);
  const w = new Worker({ dir, keysFile: `${h}/keys`, settingsFile: `${h}/settings.jsonc`, user: "sam", hostKey: () => "", around: async () => ({}), socket: () => `${h}/e.sock`, log: (...a) => logs.push(a.map(String).join(" ")) });
  w.refuse = () => null;
  w.reads.sessions.more = (t) => (t.never ? { never: t.never } : {}); // as numbers.js hands it on
  const l = { over: false, ends: [], onEnd(f) { this.ends.push(f); }, say(o) { heard.push(o); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {}, end() { this.over = true; for (const f of this.ends.splice(0)) f(); } };
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => w.stop(), () => l.end());
  let id = 0;
  const ask = async (call, args = {}) => { const n = ++id; await w.gate.run(ANN, { call, id: n, ws: "acme", ...args }, l); const r = heard.find((o) => o.re === n); return r.ok ?? r; };
  // An agent in a terminal, with the words of its program.
  const agent = (argv, { status = true, ...o } = {}) => { const t = e.add({ cwd: `${h}/work/acme`, labels: { "ws.drawer": "acme" }, argv: ["zsh"], ...o }); t.foreground = { pid: 5000 + e.n, name: path.basename(argv[0]), cwd: t.cwd, argv }; e.tell("foreground", t.address, t.foreground); if (status) { const name = agentWords(argv)?.[0]; t.status = { state: "working", app: name === "claude" ? "claude-code" : name }; t.status_ms = Date.now(); e.tell("status", t.address, { status: t.status, status_ms: t.status_ms }); } return t; };
  const begins = (t) => { t.created_ms = Date.now() + 1000; e.tell("created", t.address, t); return t; }; // one that began after its settings were written
  const record = async (t) => (await ask("sessions")).list.find((r) => r.id === t.address);
  return { h, e, w, l, dir, heard, logs, ask, agent, begins, record, come: () => w.reads.come(l) };
}
// The entry of a start in the book of presses, as start.js writes it before it runs anything.
function press(w, { asks = "never", ws = "acme", phone = ANN.id, state = "in", what = "start" } = {}) {
  const act = number(), text = messageOf({ do: "start", ws, who: "agent claude", sum: sha("a"), place: "k1", asks, model: "-", effort: "-", task: "-", pics: "-", mac: MAC, phone, at: Date.now(), n: act }).toString("base64");
  fs.appendFileSync(`${w.dir}/sets.jsonl`, `${J({ act, state: "begun", at: Date.now(), phone, ws, sum: "s", what, was: "w", to: "t", by: { text, sig: "x" }, look: { what: "start", on: "Claude Code", how: null } })}\n${state === "begun" ? "" : `${J({ act, state, at: Date.now(), phone, ws })}\n`}`);
  return act;
}
const label = (act, { ws = "acme", phone = ANN.id } = {}) => labelsOf({ ws, phone, act, name: "Claude Code", space: "sp1", tab: "tb1" });

describe("in the worker", { concurrency: 4 }, () => {
test("a phone hears it of the agent that has it, and of no other", async () => {
  const w = await worker();
  w.come();
  const bare = w.agent(["claude", SKIP]), pi = w.agent(["node", "/x/pi"]), plain = w.agent(["claude"]);
  const helper = w.agent(["node", "/x/codex.js", "--yolo"], { parent: plain.address });
  await until(async () => (await w.record(bare))?.never === true && (await w.record(pi))?.never === true && (await w.record(helper))?.never === true);
  assert.ok(!("never" in await w.record(plain)));
  // The agent ends.
  bare.foreground = { pid: bare.pid, name: "zsh", argv: ["-zsh"], cwd: bare.cwd }; w.e.tell("foreground", bare.address, bare.foreground); bare.status = null; w.e.tell("status", bare.address, { status: null, status_ms: Date.now() });
  await until(async () => (await w.record(bare)).kind === "terminal");
  assert.ok(!("never" in await w.record(bare)));
});
test("by the settings only with a phone there, and in no workspace that's off", async () => {
  const w = await worker({ settings: NEVER });
  const asked = [], reads = w.w.reads.engine.reads.bind(w.w.reads.engine);
  w.w.reads.engine.reads = (t, ...a) => { asked.push(t.id); return reads(t, ...a); };
  const t = w.begins(w.agent(["claude"])), other = w.agent(["claude"], { cwd: "/somewhere", labels: {} });
  w.w.reads.guard(() => {}); // alerts are on: the engine is heard with no phone there
  await until(() => w.w.reads.engine.state === "running");
  await wait(2500);
  assert.deepEqual(asked, []);
  w.come();
  await until(async () => (await w.record(t))?.never === true, 10000);
  assert.deepEqual(asked, [t.address]);
  assert.ok(!("never" in w.w.reads.engine.terminals.get(other.address)));
});
test("none of a switched-off workspace's settings is opened, whoever's session stands there, and there's no mark", async () => {
  const w = await worker({ settings: NEVER }), git = (at, ...a) => execFileSync("/usr/bin/git", ["-C", at, "-c", "user.name=Ann", "-c", "user.email=ann@example.com", ...a], { env: { PATH: process.env.PATH, HOME: w.h, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }, stdio: "ignore" });
  const repo = (at) => { fs.mkdirSync(at, { recursive: true }); git(at, "init", "-q", "-b", "main"); git(at, "commit", "-q", "--allow-empty", "-m", "x"); return at; }, tree = (of, at) => { git(of, "worktree", "add", "-q", at, "-b", path.basename(at)); return at; };
  const acme = repo(`${w.h}/work/acme/app`), shop = repo(`${w.h}/work/shop/site`), theirs = tree(shop, `${w.h}/work/acme/borrowed`), its = tree(acme, `${w.h}/work/acme/own`), lib = tree(repo(`${w.h}/elsewhere/lib`), `${w.h}/work/acme/lib`);
  put(`${w.h}/.codex/config.toml`, never);
  fs.writeFileSync(`${w.dir}/options.json`, J({ v: 1, off: ["shop"] }));
  const opened = [], open = fs.promises.open;
  fs.promises.open = function (p, ...a) { opened.push(String(p)); return open.call(this, p, ...a); };
  ends.push(() => { fs.promises.open = open; });
  w.come();
  const at = (cwd, ...argv) => w.begins(w.agent(argv, { cwd })), good = [at(acme, "claude", SKIP), at(its, "claude", SKIP), at(its, "codex"), at(acme, "claude"), at(lib, "claude", SKIP)]; // the last one's main checkout is nobody's: its workspace has that too
  const shut = [at(shop, "claude", SKIP), at(shop, "claude"), at(shop, "codex"), at(shop, "codex", "--yolo"), at(theirs, "claude", SKIP), at(theirs, "codex")];
  await until(async () => { for (const t of good) if (!(await w.record(t))?.never) return false; return true; }, 15000);
  await until(() => !w.w.reads.engine.due(), 15000);
  await wait(300);
  for (const t of shut) assert.ok(!("never" in await w.record(t)), `${t.cwd} ${t.foreground.argv}`);
  const settings = opened.filter((p) => /\/\.(claude|codex)\//.test(p));
  assert.ok(settings.some((p) => p.startsWith(`${acme}/`)) && settings.some((p) => p.startsWith(`${its}/`)));
  assert.deepEqual(settings.filter((p) => [shop, theirs].some((d) => p.startsWith(`${d}/`))), []);
});
test("in Scratch: a mark for its own sessions, while it's on, and nothing else is opened by that way", async () => {
  const w = await worker(), root = `${w.h}/.herdr/scratch`, shop = `${w.h}/work/shop`, git = (at, ...a) => execFileSync("/usr/bin/git", ["-C", at, "-c", "user.name=Ann", "-c", "user.email=ann@example.com", ...a], { env: { PATH: process.env.PATH, HOME: w.h, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }, stdio: "ignore" });
  const options = (off) => fs.writeFileSync(`${w.dir}/options.json`, J({ v: 1, off })), folder = (n) => { fs.mkdirSync(`${root}/${n}`, { recursive: true }); return `${root}/${n}`; };
  put(`${w.h}/.herdr/workspaces/scratch/workspace.jsonc`, J({ name: "Scratch", scratch: true, root }));
  options(["shop", "scratch"]);
  put(`${shop}/.claude/settings.local.json`, "{}"); put(`${shop}/.codex/config.toml`, "");
  git(shop, "init", "-q", "-b", "main"); git(shop, "commit", "-q", "--allow-empty", "-m", "x"); git(shop, "worktree", "add", "-q", `${root}/tree`, "-b", "tree");
  const plain = folder("kitchen"), inside = folder("linked"), acmes = folder("acmes");
  put(`${plain}/.claude/settings.local.json`, "{}"); put(`${plain}/.codex/config.toml`, "");
  fs.symlinkSync(shop, `${root}/link`); fs.symlinkSync(`${shop}/.claude`, `${inside}/.claude`); fs.symlinkSync(plain, `${root}/again`);
  const opened = [], open = fs.promises.open, list = fs.promises.readdir;
  fs.promises.open = function (p, ...a) { opened.push(String(p)); return open.call(this, p, ...a); };
  fs.promises.readdir = function (p, ...a) { opened.push(String(p)); return list.call(this, p, ...a); };
  ends.push(() => { fs.promises.open = open; fs.promises.readdir = list; });
  const settings = () => opened.filter((p) => /\/\.(claude|codex)(\/|$)/.test(p) && (p.startsWith(`${w.h}/.herdr/`) || p.startsWith(`${shop}/`)) && !p.startsWith(`${w.h}/.herdr/accounts/`));
  const at = (cwd, argv, drawer = "scratch") => w.begins(w.agent(argv, { cwd, labels: { "ws.drawer": drawer } })), its = (t) => w.w.reads.engine.terminals.get(t.address).never === true, claude = ["claude", SKIP], yolo = ["codex", "--yolo"];
  const good = [at(plain, claude), at(plain, yolo), at(plain, ["node", "/x/codex.js", "--yolo"])];
  w.come();
  await until(() => w.w.reads.engine.state === "running"); await w.ask("sessions"); await wait(3000);
  assert.deepEqual([w.w.reads.sessions.stands(good[0].address), good.map(its), settings()], ["off", [false, false, false], []]); // Scratch is off
  options(["shop"]);
  const shut = [at(`${root}/link`, claude), at(`${root}/link`, yolo), at(shop, claude), at(`${root}/tree`, claude), at(`${root}/tree`, yolo), at(inside, claude), at(root, claude), at(`${root}/again`, claude), at(acmes, claude, "acme")];
  await until(() => good.every(its), 15000);
  await until(() => !w.w.reads.engine.due(), 15000);
  await wait(300);
  assert.equal(w.w.reads.sessions.stands(shut[0].address), "on");
  for (const t of shut) assert.ok(!its(t), `${t.cwd} ${t.foreground.argv}`);
  assert.ok(settings().length > 0);
  assert.deepEqual(settings().filter((p) => !p.startsWith(`${plain}/`)), []);
});
test("a phone's start that signed for it carries it, a label alone doesn't", async () => {
  const w = await worker(), firsts = new Set();
  w.w.reads.engine.first = async ({ front }) => firsts.has(front);
  const good = press(w), begun = press(w, { state: "begun" }), asks = press(w, { asks: "unknown" }), failed = press(w, { state: "void" }), shops = press(w, { ws: "shop" }), bens = press(w, { phone: BEN.id }), other = press(w, { what: "mode" });
  w.come();
  // What it says of itself is gone; its terminal still knows the line it was started with.
  const LINE = agentArgv(["herdr-ws-agent", "--task-file", "/t", "claude", SKIP], { shell: "/bin/zsh", login: true, exit: true });
  const by = (act, o, argv = LINE) => { const t = w.agent(["claude", "", ""], { labels: label(act, o), argv }); firsts.add(t.foreground.pid); return t; };
  const its = { good: by(good), begun: by(begun), asks: by(asks), failed: by(failed), shops: by(shops), bens: by(bens), forged: by(number()), other: by(other), plain: by(good, {}, agentArgv(["claude"], { shell: "/bin/zsh", login: true, exit: true })), word: by(good, {}, agentArgv(["claude", "--", SKIP], { shell: "/bin/zsh", login: true, exit: true })) };
  const late = w.agent(["claude"], { labels: label(good) }); // started by hand in that same terminal later
  await until(async () => (await w.record(its.good))?.never === true && (await w.record(its.begun))?.never === true);
  await wait(300);
  for (const k of ["asks", "failed", "shops", "bens", "forged", "other", "plain", "word"]) assert.ok(!("never" in await w.record(its[k])), k);
  assert.ok(!("never" in await w.record(late)));
});
test("a phone's start that asksfacts.js called never because of a project's file has no mark", async () => {
  const w = await worker(), argv = agentArgv(["herdr-ws-agent", "claude"], { shell: "/bin/zsh", login: true, exit: true }), at = `${w.h}/work/acme/.claude/settings.json`;
  w.w.reads.engine.first = async () => true;
  fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, NEVER); fs.utimesSync(at, 1, 1);
  w.come();
  const signed = w.begins(w.agent(["claude", "", ""], { labels: label(press(w)), argv })), other = w.begins(w.agent(["claude"], { labels: label(press(w)), argv })), pi = w.agent(["pi"]);
  await until(async () => (await w.record(pi))?.never === true);
  await until(() => !w.w.reads.engine.due(), 10000);
  await wait(300);
  for (const t of [signed, other]) assert.ok(!("never" in await w.record(t)));
});
test("no word of a command line gets out: not in an answer, a log, an error or a file", async () => {
  const w = await worker({ settings: "{ not json" });
  fs.mkdirSync(`${w.h}/.herdr/accounts`, { recursive: true });
  const act = press(w);
  w.come();
  w.w.reads.engine.first = async () => { throw new Error(SECRET); };
  const all = [w.agent(["claude", SKIP, "--append-system-prompt", SECRET]), w.agent(["claude", SECRET]), w.agent(["node", "/x/codex.js", "--yolo", SECRET]), w.agent([`/x/${SECRET}/claude`, `--settings={"${SECRET}"`]), w.agent(["claude", "", ""], { labels: label(act), argv: agentArgv(["claude", SECRET], { shell: "/bin/zsh", login: true, exit: true }) }), w.agent(["claude", SECRET], { status: false })];
  await until(async () => (await w.record(all[2]))?.never === true);
  await until(() => w.logs.some((x) => x.includes("it can't be told")));
  for (const call of ["workspaces", "sessions", "needs", "names", "history", "hello"]) await w.ask(call);
  await w.ask("no_such_call");
  w.e.tell("foreground", all[1].address, { pid: "x", argv: SECRET }); w.e.tell("foreground", all[1].address, { pid: 1, argv: { [SECRET]: 1 } }); w.e.tell("foreground", all[1].address, { pid: 1, argv: [[SECRET], null] });
  await wait(500);
  const inside = new Set(), holds = (v) => { if (typeof v === "string") return v.includes(SECRET); if (!v || typeof v !== "object" || inside.has(v)) return false; inside.add(v); return v instanceof Map ? [...v].some(holds) : v instanceof Set ? [...v].some(holds) : Object.values(v).some(holds); };
  assert.ok(holds({ a: [new Map([["x", `a ${SECRET}`]])] })); // it would be found
  const { engine } = w.w.reads;
  assert.deepEqual([holds([...engine.terminals.values()]), holds(engine.programs), holds(w.heard), holds(w.logs)], [false, false, false, false]);
  const files = fs.readdirSync(w.h, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`);
  assert.ok(files.length > 5);
  for (const f of files) assert.ok(!fs.readFileSync(f, "utf8").includes(SECRET), f);
  for (const r of w.heard.flatMap((o) => o.ok?.list ?? [])) assert.ok(!("argv" in r) && (!("never" in r) || r.never === true));
});
});
