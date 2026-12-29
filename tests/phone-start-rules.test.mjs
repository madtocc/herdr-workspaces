// What a phone's start goes by: the preset's command as Herdr makes it, the bytes that are signed, whether the agent asks
// before it acts, and a task that reaches the agent as it was written.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePreset, presetLaunch, withTask, words } from "../mods/ws-switcher/presetfacts.js";
import { messageOf, otherVersion, partsOf } from "../mods/ws-switcher/startsigned.js";
import { asksOf, asksRead, settingsFor } from "../mods/ws-switcher/asksfacts.js";
import { programOf } from "../mods/ws-switcher/knobs.js";
import { skipStart } from "../mods/ws-switcher/skipfacts.js";

const LAUNCHER = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-agent", import.meta.url));

// ---- A preset's command

const preset = (command, more = "", body = "Be kind.") => parsePreset("fixer", "/p/fixer.md", `---\ndescription: Fixes\ncommand: ${command}\n${more}---\n${body}\n`, "global");
test("a preset becomes the launcher's command, with the task apart", () => {
  const go = (p, task = "Go", o = { launcher: true }) => { const l = presetLaunch(p, task, o); return withTask(l.argv, l.task, { platform: "macos" }); };
  assert.deepEqual(go(preset("claude --model opus")), { argv: ["herdr-ws-agent", "--task", "Go", "--instructions", "/p/fixer.md", "claude", "--model", "opus"], task: "" });
  assert.deepEqual(go(preset(`env A=1 "B=2 3" codex -c 'x="y z"'`)).argv, ["env", "A=1", "B=2 3", "herdr-ws-agent", "--task", "Go", "--instructions", "/p/fixer.md", "codex", "-c", 'x="y z"']);
  assert.deepEqual(go(preset("agy", "account: work\n", "")).argv, ["herdr-ws-agent", "--task", "Go", "--account", "work", "agy"]);
  assert.deepEqual(go(preset("pi", "", ""), ""), { argv: ["herdr-ws-agent", "pi"], task: "" });
  assert.match(go(preset("opencode")).argv[2], /^You are the "fixer" agent[\s\S]*Be kind\.\n\nGo$/);
  assert.deepEqual(go(preset("claude", "", ""), "Go", {}), { argv: ["claude"], task: "Go" });
  assert.equal(withTask(["herdr-ws-agent", "pi"], "a\nb", { platform: "windows" }).argv[2], "a\u2028b");
  assert.deepEqual(words(`a 'b c' "d \\" e" f\\ g ''`), ["a", "b c", 'd " e', "f g", ""]);
  assert.equal(parsePreset("x", "/x.md", "no head", "global").error, "no front matter (start the file with ---)");
});

// ---- The bytes

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const PARTS = {
  do: "start", ws: "acme", who: "own Größe prüfen 2", sum: sha("a"), place: "k3v0q8m2xw1a", asks: "never", model: "acme/large:v2", effort: "high", task: sha("t"), pics: `${sha("1")},${sha("2")}`,
  mac: Buffer.from("made up").toString("base64"), phone: "p0123456789", at: 1766480580000, n: "0123456789abcdef",
};
const TEXT = messageOf(PARTS)?.toString() ?? "";
test("a start's bytes are its parts, and nothing else is one", () => {
  assert.equal(TEXT, `herdr-phone start 1\n${Object.entries(PARTS).map(([k, v]) => `${k} ${v}\n`).join("")}`);
  assert.deepEqual(partsOf(Buffer.from(TEXT)), PARTS);
  const going = { ...PARTS, do: "continue", who: "claude:10000000-0000-4000-8000-000000000001", task: "-", pics: "-" };
  assert.deepEqual(partsOf(messageOf(going)), going);
  for (const p of [
    { do: "stop" }, { who: "claude" }, { who: "own " }, { who: "own a\nsum x" }, { who: "agent a b" }, { who: `own ${"a".repeat(297)}` }, { who: going.who }, { who: "own \ud83d" }, { sum: "-" }, { sum: sha("a").toUpperCase() },
    { place: "../etc" }, { asks: "maybe" }, { model: "--yolo" }, { model: "opus --yolo" }, { model: "opus\u00a0x" }, { model: "" }, { effort: "-x" }, { effort: "HIGH" }, { task: "Look" }, { task: "" },
    { pics: ["1", "2", "3", "4", "5"].map(sha).join(",") }, { pics: `${sha("1")},${sha("1")}` }, { pics: `${sha("1")}, ${sha("2")}` }, { mac: "x" }, { phone: "0123456789" }, { at: 0 }, { at: 1.5 }, { at: "1" }, { n: "0123456789abcde" },
    { do: "continue" }, { ...going, task: sha("t") }, { ...going, pics: sha("1") }, { ws: undefined },
  ]) assert.equal(messageOf({ ...PARTS, ...p }), null, JSON.stringify(p));
  for (const [name, s] of Object.entries({
    "no last line break": TEXT.slice(0, -1), "a line more": `${TEXT}x y\n`, "CR LF": TEXT.replaceAll("\n", "\r\n"), "a mark in front": `\ufeff${TEXT}`, "a nought before at": TEXT.replace("at 1", "at 01"), "at with a point": TEXT.replace("580000\n", "580000.0\n"),
    "at as a power": TEXT.replace("at 1766480580000", "at 176648058e4"), "two swapped": TEXT.replace(/(asks never\n)(model \S+\n)/, "$2$1"), nothing: "",
  })) assert.equal(partsOf(Buffer.from(s)), null, name);
  assert.equal(partsOf(Buffer.concat([Buffer.from(TEXT.slice(0, -1)), Buffer.from([0xff, 10])])), null);
  assert.deepEqual([otherVersion(Buffer.from(TEXT)), otherVersion(Buffer.from(TEXT.replace("start 1", "start 2"))), otherVersion(Buffer.from("hello\n"))], [false, true, false]);
});

// ---- Whether it asks

const J = JSON.stringify, manual = J({ permissions: { defaultMode: "manual" } });
const claude = (args, ...texts) => asksOf(["herdr-ws-agent", "claude", ...args], { claude: texts });
const codex = (args, ...texts) => asksOf(["herdr-ws-agent", "codex", ...args], { codex: texts });
const agy = (args, ...texts) => asksOf(["herdr-ws-agent", "agy", ...args], { agy: texts });
const all = (want, ...got) => got.forEach((g, i) => assert.equal(g, want, `the ${i + 1}. of ${want}`));

test("an agent that never asks says so, by a flag or a setting", () => {
  all("never",
    asksOf(["pi"]), asksOf(["env", "A=1", "herdr-ws-agent", "--model", "x", "pi", "--thinking", "high"]),
    asksOf(["herdr-ws-agent", "--skip-permissions", "claude"]), asksOf(["herdr-ws-agent", "--task-file", "/t", "--skip-permissions", "codex"]), asksOf(["grok", "--always-approve"]), asksOf(["gemini", "-y"]), asksOf(["opencode", "--auto"]),
    claude(["--dangerously-skip-permissions"], manual), claude(["--permission-mode", "bypassPermissions"], manual), claude(["--permission-mode=dontAsk"], manual),
    claude(["--allow-dangerously-skip-permissions", "--permission-mode", "plan"], manual), claude([], J({ permissions: { defaultMode: "bypassPermissions" } })),
    claude(["--settings", J({ permissions: { defaultMode: "dontAsk" } })]),
    codex(["--yolo"], ""), codex(["-a", "never"], ""), codex(["--ask-for-approval", "never"], ""), codex(["--ask-for-approval=never"], ""), codex(["-c", 'approval_policy="never"'], ""), codex(["--config", "approval_policy = never"], ""),
    codex([], 'model = "x"\napproval_policy = "never" # quiet\n'), codex(["-p", "x"], 'approval_policy = "on-request"\n[profiles.x]\napproval_policy = "never"\n'),
    agy(["--dangerously-skip-permissions"], ""), agy([], J({ agentMode: "", toolPermission: "always-proceed" })));
});

test("an agent asks only when everything that could say otherwise says nothing", () => {
  all("yes",
    claude([], manual), claude([], J({ permissions: { defaultMode: "default", allow: ["Bash(git log *)"] } }), ""), claude(["--permission-mode", "manual"], ""), claude(["--model", "opus", "--effort", "high", "--name", "a b"], manual, "{}"),
    claude([], J({ disableAutoMode: "disable" })), claude(["--allowedTools", "Bash(git log *)", "Edit(src/a.js)"], manual), claude(["--resume", "1-2", "--permission-mode", "default"], ""),
    asksOf(["env", "A=1", "herdr-ws-agent", "--account", "work", "--instructions", "/p.md", "claude"], { claude: manual }),
    codex([], ""), asksOf(["codex", "--no-daemon"], { codex: "" }), codex(["-a", "on-request"], 'approval_policy = "never"'), codex(["resume", "1-2", "-a", "on-request", "-s", "read-only"], 'approval_policy = "on-request"\nsandbox_mode = "read-only"\n[tui]\napproval_policy = "odd"\n'),
    codex(["-p", "x"], '[profiles.x]\nmodel = "y"\n'), codex([], 'developer_instructions = """\napproval_policy = "never"\n"""\n'),
    agy([], J({ agentMode: "" })), agy(["--model", "x"], J({ agentMode: "default", toolPermission: "request-review", permissions: { allow: ["command(git status)"] } })), agy([], J({ toolPermission: "strict" })));
});

test("a Codex that goes on with a conversation asks only when its approvals and its sandbox are both named", () => {
  const on = 'approval_policy = "on-request"\nsandbox_mode = "read-only"\n', A = [["-a", "on-request"], ["--ask-for-approval=untrusted"], ["-c", "approval_policy=on-request"]], S = [["-s", "read-only"], ["--sandbox=workspace-write"], ["-c", 'sandbox_mode="read-only"']];
  for (const go of [["resume"], ["resume", "1-2"], ["resume", "--last"], ["fork", "1-2"], ["fork", "--last"], ["--model", "x", "resume", "1-2"]]) {
    all("unknown", ...["", on].flatMap((f) => [[], ...A, ...S, ["-p", "x"], ["--search"]].map((w) => codex([...go, ...w], f + (w[0] === "-p" ? '[profiles.x]\napproval_policy = "on-request"\nsandbox_mode = "read-only"\n' : "")))));
    all("yes", ...A.flatMap((a) => S.flatMap((s) => [codex([...go, ...a, ...s], ""), codex([...a, ...s, ...go], on)])));
    all("never", codex([...go, "--yolo"], ""), codex([...go, "-a", "never"], on));
  }
  all("yes", ...[...A, ...S].map((w) => codex(w, "")), codex(["--", "resume"], "")); // a first message of that name
});

test("what can't be told is unknown", () => {
  all("unknown",
    // No mode named: Claude Code and Antigravity begin in auto.
    claude([], ""), claude([], "{}"), agy([], ""), agy([], "{}"),
    ...["auto", "acceptEdits", "plan", "later", 7].map((m) => claude([], J({ permissions: { defaultMode: m } }))), claude(["--permission-mode", "auto"], manual),
    claude([], manual, J({ permissions: { defaultMode: "auto" } })), claude([], manual, J({ permissions: { defaultMode: "bypassPermissions" } })),
    // There, and it can't be read.
    claude([], manual, null), claude([], manual, "{ not json"), claude([], manual, "[]"), asksOf(["claude"]), codex([], null), codex([], "", null), agy([], J({ agentMode: "" }), null), claude(["--settings", "/some/file.json"], manual),
    // A whole tool, a hook, a plugin, a sandbox.
    ...["Bash", "Bash(*)", "*", "Bash( * )", "Edit(/**)"].map((r) => claude([], manual, J({ permissions: { allow: [r] } }))), claude(["--allowedTools", "Bash(git log *),Edit"], manual), claude(["--allowedTools", "Bash(ls)", "Bash"], manual),
    claude([], manual, J({ hooks: { PreToolUse: [{}] } })), claude([], manual, J({ enabledPlugins: { "a@b": true } })), claude([], manual, J({ sandbox: { enabled: true } })),
    // Words that change what counts.
    claude(["--agent", "x"], manual), claude(["--setting-sources", "project"], manual), claude(["--resume", "1-2"], manual), claude(["-c"], manual), claude(["--allow-dangerously-skip-permissions"], manual), claude(["--what"], manual),
    asksOf(["env", "CLAUDE_CONFIG_DIR=/x", "claude"], { claude: manual }), asksOf(["./claude"], { claude: manual }), asksOf(["sh", "-c", "claude"], { claude: manual }), asksOf(["npx", "claude"], { claude: manual }), asksOf(["herdr-ws-agent", "--preset", "x"], { claude: manual }),
    codex(["exec", "x"], ""), codex(["-s", "danger-full-access"], ""), codex(["--approve-for-me"], ""), codex(["-C", "/x"], ""), codex(["-p", "x"], ""), codex(["-c", "features.x=true"], ""),
    ...['approval_policy = "on-failure"', "approval_policy = { granular = { rules = false } }", 'sandbox_mode = "danger-full-access"', 'approvals_reviewer = "auto_review"', 'default_permissions = ":danger-full-access"', 'profile = "x"', "[hooks.PreToolUse]"].map((t) => codex([], t)),
    codex([], 'approval_policy = "never"', 'approval_policy = "on-request"'),
    // What Codex refuses by itself it doesn't ask about, however that's written.
    codex([], "[approval_policy.granular]\nrules = false\n"), codex([], "[ approval_policy . 'granular' ]\nrules = false\n"), codex([], "approval_policy.granular.rules = false\n"), codex(["-p", "x"], "[profiles.x]\n[profiles.x.approval_policy.granular]\nrules = false\n"),
    codex(["-p", "x"], '[profiles]\nx.approval_policy = "on-failure"\n'), codex([], '[hooks]\nPreToolUse = [{ command = "x" }]\n'),
    agy(["--mode", "accept-edits"], J({ agentMode: "" })), agy([], J({ agentMode: "auto" })), agy([], J({ agentMode: "", toolPermission: "proceed-in-sandbox" })), agy([], J({ agentMode: "", permissions: { allow: ["command(*)"] } })), agy([], J({ agentMode: "" }), J({ hooks: { PreToolUse: [] } })),
    // Others.
    asksOf(["opencode"]), asksOf(["grok"]), asksOf(["my-agent"]), asksOf([]), asksOf(null));
});

test("an allow rule for a program that can run anything lets everything through", () => {
  const rule = (r) => claude([], manual, J({ permissions: { allow: ["Read(src/**)", r] } }));
  for (const r of ["bash", "bash:*", "bash *", "bash -c:*", "bash -c *", "sh -c:*", "/bin/zsh -lc:*", "zsh:*", "node:*", "node -e:*", "node *", "python -c:*", "python3 -c:*", "python3.12 *", "python -m:*", "ruby -e *", "perl:*", "deno:*", "deno run:*", "env:*", "env A=1 *", "A=1 *", "npx:*", "npx -y *", "bunx *", "npm exec:*", "npm *", "docker run --rm *",
    "xargs:*", "xargs bash *", "sudo:*", "sudo -u x:*", "sudo bash:*", "ssh:*", "ssh box ls *", "eval:*", "timeout 5 *", "find . -name:*", "stdbuf:*", "stdbuf -oL bash:*", "caffeinate bash:*", "caffeinate -i *", "arch -arm64 bash:*", "xcrun:*", "open:*", "launchctl submit:*", "xcrun python3:*", "ba*", "pyth*", "* --version", "./*"]) assert.equal(rule(`Bash(${r})`), "unknown", r);
  for (const r of ["git log *", "git status", "npm run test:*", "npm test *", "npx eslint:*", "python -m pytest:*", "node --version", "node scripts/build.js:*", "bash scripts/build.sh *", "timeout 5 npm test *", "xargs grep:*", "xcrun simctl:*", "xcrun simctl list *", "xcodebuild:*", "caffeinate npm test:*", "docker ps:*", "ls*", "open index.html", "launchctl list:*", "nodemon.json"]) assert.equal(rule(`Bash(${r})`), "yes", r);
  assert.equal(claude(["--allowedTools", "Bash(python3 -c:*),Read"], manual), "unknown");
  assert.equal(rule("PowerShell(pwsh:*)"), "unknown");
  assert.equal(agy([], J({ agentMode: "", permissions: { allow: ["command(python3)"] } })), "unknown");
});

test("Codex: what's let through without a question", async () => {
  all("yes", codex([], '[mcp_servers.x]\ncommand = "x"\ndefault_tools_approval_mode = "prompt"\n[mcp_servers.x.tools.y]\napproval_mode = "writes"\n'), codex([], '# default_tools_approval_mode = "approve"\n[sandbox_workspace_write]\nnetwork_access = false\n'),
    codex([], String.raw`notify = ["a\\b", "c"]` + '\n"a b" = \'\'\'\napproval_policy = "never"\n\'\'\'\n'));
  all("unknown",
    codex([], '[mcp_servers.x]\ndefault_tools_approval_mode = "approve"\n'), codex([], '[apps._default]\ndefault_tools_approval_mode = "auto"\n'), codex([], '[mcp_servers.x.tools."y"]\napproval_mode = "approve"\n'), codex([], '[mcp_servers]\nx = { command = "x", default_tools_approval_mode = "approve" }\n'),
    codex([], '[sandbox_workspace_write]\nwritable_roots = ["/"]\n'), codex([], "[sandbox_workspace_write]\nwritable_roots = [\n  '/',\n]\n"), codex([], 'sandbox_workspace_write = { writable_roots = ["/"] }\n'), codex(["-c", 'sandbox_workspace_write.writable_roots=["/"]'], ""),
    codex(["--add-dir", "/"], ""), codex(["--add-dir=/h/demo"], ""),
    codex([], String.raw`"approval\u005fpolicy" = "never"`), codex([], 'x = ["""a"""]\n'));
  // The marks of a long text hide nothing when they stand in a comment or in another text.
  all("never", codex([], '# a """ here\napproval_policy = "never"\n# and """ there\n'), codex([], `x = "'''"\napproval_policy = "never"\ny = "'''"\n`));
  const H = "/h/demo", F = `${H}/web`, R = `${H}/.codex/rules`, rule = (s) => `prefix_rule(${s})\n`;
  const asks = (rules, { at = R, name = "default.rules", list = true } = {}) => asksRead(["codex"], { home: H, folder: F }, async (p) => { if (p === at) throw new Error("EISDIR"); return p === `${at}/${name}` ? rules : null; }, list ? async (p) => (p === at ? [name] : null) : undefined);
  for (const ok of ["", '# prefix_rule(pattern=["bash"], decision="allow")\n', rule('pattern=["git", "log"], decision="allow"'), rule('\n  pattern = [\n    "gh",\n    ["pr", "issue"],\n  ],\n  decision = "allow",\n'), rule('pattern=["rm"], decision="prompt"') + rule('pattern=["dd"], decision="forbidden"')]) assert.equal(await asks(ok), "yes", ok);
  for (const no of [rule('pattern=["bash"], decision="allow"'), rule('pattern=["bash"]'), rule('pattern=["bash",], decision="allow"'), rule('pattern=[["bash", "sh"]], decision="allow"'), rule("pattern=ALL"), rule('pattern=["git", "log"]') + rule('pattern=["python3"], decision="allow", match=[["a", "b"]]')]) assert.equal(await asks(no), "unknown", no);
  for (const at of [`${F}/.codex/rules`, "/etc/codex/rules"]) assert.equal(await asks(rule('pattern=["bash"]'), { at }), "unknown", at);
  assert.equal(await asks(rule('pattern=["bash"]'), { name: "notes.md" }), "yes");
  assert.equal(await asks("", { list: false }), "unknown"); // there, and nobody to say what's in it
});

test("the settings that count are the account's, the project's and the managed ones", async () => {
  const H = "/h/demo", F = `${H}/web/api`;
  const read = (files) => async (p) => { const v = files[p]; if (v instanceof Error) throw v; return v ?? null; };
  const asks = (files, more = {}, argv = ["claude"]) => asksRead(argv, { home: H, folder: F, ...more }, read(files));
  const own = { [`${H}/.claude/settings.json`]: manual }, bad = J({ permissions: { defaultMode: "acceptEdits" } }), EISDIR = new Error("EISDIR");
  assert.equal(await asks(own), "yes");
  for (const p of [`${F}/.claude/settings.json`, `${F}/.claude/settings.local.json`, `${H}/web/.claude/settings.local.json`, "/Library/Application Support/ClaudeCode/managed-settings.json"]) {
    assert.equal(await asks({ ...own, [p]: bad }), "unknown", p);
    assert.equal(await asks({ ...own, [p]: EISDIR }), "unknown", p);
  }
  assert.equal(await asks({ ...own, "/Library/Application Support/ClaudeCode/managed-settings.d": EISDIR }), "unknown");
  assert.equal(await asks({ ...own, [`${H}/.claude/settings.local.json`]: bad }), "yes"); // the home folder's isn't this project's
  // On another account its own folder counts, the main one's doesn't.
  assert.equal(await asks(own, { config: "/acc/work" }), "unknown");
  assert.equal(await asks({ "/acc/work/settings.json": manual, [`${H}/.claude/settings.json`]: bad }, { config: "/acc/work" }), "yes");
  // A worktree keeps its local settings in the main checkout; a checkout of its own has a folder there.
  assert.equal(await asks({ ...own, [`${F}/.git`]: `gitdir: ${H}/main/.git/worktrees/api\n`, [`${H}/main/.claude/settings.local.json`]: bad }), "unknown");
  assert.equal(await asks({ ...own, [`${F}/.git`]: "gitdir: ../../main/.git/worktrees/api\n", [`${F}/../../main/.claude/settings.local.json`]: bad }), "unknown");
  assert.equal(await asks({ ...own, [`${F}/.git`]: EISDIR }), "yes");
  // Codex: its config, the profile's file, the project's. Antigravity: its settings in the account's home.
  assert.equal(await asks({}, {}, ["codex"]), "yes");
  assert.equal(await asks({ [`${H}/web/.codex/config.toml`]: 'approval_policy = "never"' }, {}, ["codex"]), "never");
  assert.equal(await asks({ [`${H}/.codex/config.toml`]: "[profiles.q]\n", [`${H}/.codex/q.config.toml`]: 'approval_policy = "never"' }, {}, ["codex", "-p", "q"]), "never");
  assert.equal(await asks({ [`${H}/.gemini/antigravity-cli/settings.json`]: J({ agentMode: "" }) }, {}, ["agy"]), "yes");
  assert.equal(await asks({ [`${H}/.gemini/antigravity-cli/settings.json`]: J({ agentMode: "" }) }, { config: "/acc/a" }, ["agy"]), "unknown");
  assert.equal(await asks({}, {}, ["pi"]), "never");
  // Antigravity's projects hold permissions of their own, and which one it takes can't be told: every one has to say nothing.
  const D = `${H}/.gemini/config/projects`, set = { [`${H}/.gemini/antigravity-cli/settings.json`]: J({ agentMode: "" }), [`${D}/a.json`]: J({ id: "a", name: "a" }) };
  const listed = (files, list) => asksRead(["agy"], { home: H, folder: F }, read(files), list);
  assert.equal(await listed(set, async (p) => (p === D ? ["a.json"] : null)), "yes");
  assert.equal(await listed(set, async () => null), "yes");
  assert.equal(await listed({ ...set, [`${D}/b.json`]: J({ id: "b", permissionGrants: {} }) }, async () => ["a.json", "b.json"]), "unknown");
  assert.equal(await listed({ ...set, [`${D}/b.json`]: EISDIR }, async () => ["a.json", "b.json"]), "unknown");
  assert.equal(await listed(set, async () => { throw new Error("EACCES"); }), "unknown");
  assert.equal(await listed({ ...set, [D]: EISDIR }), "unknown"); // there, and nobody to say what's in it
  assert.deepEqual(settingsFor("pi", { home: H, folder: F }), []);
});

test("the launcher's word for a task in a file is known", () => {
  assert.equal(programOf(["herdr-ws-agent", "--task-file", "/t", "--instructions", "/p.md", "codex"]), "codex");
  assert.deepEqual(skipStart(["herdr-ws-agent", "--task-file", "/t", "claude"]).argv, ["herdr-ws-agent", "--task-file", "/t", "claude", "--dangerously-skip-permissions"]);
});

// ---- The task, as the agent gets it

const TASK = "Look at \"this\" and 'that'\n\t$HOME `id` $(date) \\n %s 🦊\n\n";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "phone-start-")));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const home = join(dir, "home"), bin = join(dir, "bin");
for (const d of [bin, join(home, ".herdr/workspaces"), join(home, ".config/herdr-core/templates")]) mkdirSync(d, { recursive: true });
for (const a of ["claude", "codex", "agy", "pi", "other"]) { writeFileSync(join(bin, a), `#!/bin/sh\nfor w; do printf '%s\\0' "$w"; done > '${dir}/got'\n[ ! -e '${dir}/task' ] || echo there > '${dir}/still'\n`); chmodSync(join(bin, a), 0o755); }
writeFileSync(join(home, ".config/herdr-core/templates/fixer.md"), "---\ncommand: claude --model opus\n---\nBe kind.\n");
writeFileSync(join(home, ".config/herdr-core/templates/plain.md"), "---\ncommand: other\n---\n");
const env = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, SHELL: "/bin/sh", LC_ALL: "en_US.UTF-8" };
const run = (args, more = {}) => { rmSync(join(dir, "got"), { force: true }); return spawnSync("/bin/sh", [LAUNCHER, ...args], { encoding: "utf8", cwd: home, env: { ...env, ...more } }); };
const got = () => readFileSync(join(dir, "got"), "utf8").split("\0").slice(0, -1);
const file = (task) => { writeFileSync(join(dir, "task"), task); return join(dir, "task"); };

const TASKS = { plain: TASK, dash: `- ${TASK}`, bang: "!touch written", bangs: "!!", blank: " !touch written", line: "\n!touch written", flag: "--help", at: `@${TASK}`, long: `${"0123456789 $HOME\n".repeat(3500)}end\n\n` };
for (const agent of ["claude", "codex", "agy", "pi"]) {
  test(`${agent} gets the task as it was written, from a word and from a file`, () => {
    for (const [name, task] of Object.entries(TASKS)) {
      for (const by of ["--task", "--task-file"]) {
        const r = run([by, by === "--task" ? task : file(task), agent, "--model", "m"]), ws = got();
        assert.equal(r.status, 0, r.stderr);
        const spaced = (agent === "pi" && name === "at") || (agent === "codex" && /^!/.test(task)); // to Pi a word with @ in front is a file, and Codex's own shell runs one with a !
        assert.equal(ws.at(-1), spaced ? ` ${task}` : task, `${name} ${by}`);
        const dashed = agent === "pi" || (agent !== "agy" && /^-/.test(task));
        assert.equal(ws.at(-2) === "--", dashed, `${name} ${by}`);
        assert.equal(ws.filter((w) => w === "--").length, dashed ? 1 : 0);
        assert.equal(existsSync(join(dir, "task")), false);
        assert.equal(existsSync(join(dir, "still")), false, "the file was there when the agent began");
      }
    }
  });
}

test("a command with its own -- gets no second one", () => {
  run(["--task", "- x", "claude", "--model", "m", "--"]);
  assert.equal(got().filter((w) => w === "--").length, 1);
});

test("a preset's first message is no line for Codex's own shell", () => {
  writeFileSync(join(home, ".config/herdr-core/templates/coder.md"), "---\ncommand: codex\n---\n");
  for (const args of [["--preset", "coder", "!touch written"], ["--task-file", file("!touch written"), "--preset", "coder"]]) { assert.equal(run(args).status, 0); assert.equal(got().at(-1), " !touch written"); }
});

test("a preset takes the task from a file too", () => {
  assert.equal(run(["--task-file", file(TASKS.dash), "--preset", "fixer"]).status, 0);
  assert.deepEqual(got().slice(-2), ["--", TASKS.dash]);
  assert.ok(got().includes("opus"));
  assert.equal(existsSync(join(dir, "task")), false);
  assert.equal(run(["--model", "sonnet", "--task-file", file(TASK), "--preset", "fixer"]).status, 0);
  assert.ok(got().includes("sonnet"));
  assert.equal(got().at(-1), TASK);
  assert.equal(run(["--task-file", file(TASK), "--preset", "plain"]).status, 0);
  assert.deepEqual(got(), [TASK]);
});

test("--checked: the preset's text from there, its name and everything else from --instructions", () => {
  const real = join(dir, "reviewer.md"), copy = join(dir, "copy"), put = (text) => writeFileSync(copy, text), told = () => { const ws = got(); return ws[ws.indexOf("--append-system-prompt") + 1]; };
  writeFileSync(real, "---\ncommand: claude\n---\nThe later words.\n");
  const words = "---\ncommand: claude\n---\n<!-- no -->\n\\n %s $HOME `id`\n\n--- 🦊\n";
  for (const more of [["--task-file", file("Go")], []]) {
    put(words);
    const r = run(["--checked", copy, ...more, "--instructions", real, "claude"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(told().endsWith(`You are the "reviewer" agent, started from the Herdr agent preset of that name (${real}). Its instructions:\n\n\\n %s $HOME \`id\`\n\n--- 🦊`), told());
    assert.equal(existsSync(copy), false);
  }
  put("");
  assert.equal(run(["--checked", copy, "--instructions", real, "claude"]).status, 0);
  assert.ok(!got().join().includes("later words"), "a checked text of nothing is one too");
  put(words);
  const dry = run(["--checked", copy, "--instructions", real, "claude"], { HERDR_WS_AGENT_DRY: "1" });
  assert.deepEqual([dry.status, existsSync(copy), dry.stdout.includes("🦊"), dry.stdout.includes("later words")], [0, true, true, false]);
});

test("--checked without its file, or where it can't be told whose text it is, starts nothing", () => {
  const real = join(dir, "reviewer.md"), copy = join(dir, "copy");
  writeFileSync(real, "Later.\n");
  writeFileSync(copy, "Checked.\n");
  for (const args of [["--checked", join(dir, "nope"), "--instructions", real, "claude"], ["--checked", dir, "--instructions", real, "claude"], ["--checked", "", "--instructions", real, "claude"], ["--checked", copy, "claude"],
    ["--checked", copy, "--instructions", real, "--instructions", real, "claude"], ["--checked", copy, "--preset", "fixer"], ["--print-instructions", "--checked", copy, "--instructions", real, "claude"]]) {
    const r = run(args);
    assert.deepEqual([r.status, existsSync(join(dir, "got"))], [2, false], args.join(" "));
    assert.match(r.stderr, /^herdr-ws-agent: /);
    assert.equal(existsSync(copy), true);
  }
});

test("a task's file that isn't there starts nothing", () => {
  for (const args of [["--task-file", join(dir, "nope"), "claude"], ["--task-file", dir, "claude"], ["--task-file", join(dir, "nope"), "--preset", "fixer"]]) {
    const r = run(args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^herdr-ws-agent: can't read the task in .+\n$/);
    assert.equal(existsSync(join(dir, "got")), false);
  }
  for (const args of [["--task-file", file("a"), "--task", "b", "claude"], ["--task-file", file("a"), "--preset", "fixer", "b"], ["--print-instructions", "--task-file", file("a"), "claude"]]) {
    assert.equal(run(args).status, 2);
    assert.equal(readFileSync(join(dir, "task"), "utf8"), "a"); // still there
  }
});

test("a dry run shows the words and leaves the file, and an empty one is no task", () => {
  const r = run(["--task-file", file("- a"), "codex"], { HERDR_WS_AGENT_DRY: "1" });
  assert.match(r.stdout, /\ncodex\n[\s\S]*--\n- a\n$/);
  assert.equal(existsSync(join(dir, "task")), true);
  assert.equal(run(["--task-file", file(""), "claude"]).status, 0);
  assert.equal(got().includes("--") || got().includes(""), false);
});
