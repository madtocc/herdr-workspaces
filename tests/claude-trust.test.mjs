// A helper's Claude isn't asked about trust in a workspace's own folders (mods/ws-switcher/claudetrust.js, called by bin/herdr-ws-agent), and
// is everywhere else. A made-up home, real Git, stand-ins for hc and claude.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { addDirs, foldersIn, isHelper, own, placeOf, trust } from "../mods/ws-switcher/claudetrust.js";

const skip = process.platform === "win32" && "the launcher is a shell script";
const TOOL = fileURLToPath(new URL("../mods/ws-switcher/claudetrust.js", import.meta.url)), LAUNCHER = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-agent", import.meta.url));
const homes = [];
after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

// h/work/acme is a workspace with a repo app in it; h/worktrees/app has a worktree of that; h/else is a repo and h/loose a folder of nobody's.
function world() {
  const h = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "claude-trust-"))), file = `${h}/.claude.json`, index = `${h}/.herdr/workspaces/.index`;
  homes.push(h);
  const git = (at, ...a) => execFileSync("git", ["-C", at, "-c", "user.name=Sam", "-c", "user.email=sam@hey.dev", "-c", "core.hooksPath=/dev/null", ...a], { stdio: "ignore", env: { PATH: process.env.PATH, HOME: h } });
  for (const d of ["work/acme/app/src", "work/acme/notes/old", "work/acme-other", "worktrees/app", "else", "loose", ".herdr/workspaces"]) fs.mkdirSync(`${h}/${d}`, { recursive: true });
  for (const r of ["work/acme/app", "else"]) { git(`${h}/${r}`, "init", "-q"); git(`${h}/${r}`, "commit", "-q", "--allow-empty", "-m", "x"); }
  git(`${h}/work/acme/app`, "worktree", "add", "-q", `${h}/worktrees/app/task`, "-b", "task");
  git(`${h}/else`, "worktree", "add", "-q", `${h}/work/acme/borrowed`, "-b", "borrowed");
  fs.symlinkSync(`${h}/else`, `${h}/work/acme/link`);
  fs.writeFileSync(index, `# Written by a mod.\nws\tacme\t${h}/work/acme\t${h}/.herdr/workspaces/acme/AGENTS.md\ndir\tacme\t${h}/work/acme\troot\ndir\tacme\t${h}/work/acme/app\n`);
  fs.writeFileSync(file, JSON.stringify({ numStartups: 3, projects: { [`${h}/else/x`]: { allowedTools: [] } } }, null, 2), { mode: 0o600 });
  return { h, file, index, git, trusted: () => Object.entries(JSON.parse(fs.readFileSync(file, "utf8")).projects).filter(([, v]) => v.hasTrustDialogAccepted).map(([k]) => k.replace(`${h}/`, "")).sort() };
}

test("only what lies in a workspace counts, and a worktree goes by its repo", { skip }, () => {
  const { h, index } = world(), all = foldersIn(fs.readFileSync(index, "utf8"), h), of = (...f) => own(f.map((x) => `${h}/${x}`), all, h).map((p) => p.replace(`${h}/`, ""));
  for (const [from, want] of [
    ["work/acme", ["work/acme"]], ["work/acme/notes/old", ["work/acme/notes/old"]], ["work/acme/app/src", ["work/acme/app"]], ["worktrees/app/task", ["work/acme/app"]],
    ["else", []], ["loose", []], ["work/acme-other", []], ["work", []], ["gone", []],
    ["work/acme/borrowed", []], // a worktree in it, of a repo that isn't
    ["work/acme/link", []],
  ]) assert.deepEqual(of(from), want, from);
  assert.deepEqual(of("work/acme", "work/acme/app", "worktrees/app/task", "loose"), ["work/acme", "work/acme/app"]);
});

test("never the home folder or /, also when a workspace is there, nor a repo that lies above the workspace", { skip }, () => {
  const { h } = world();
  assert.deepEqual(foldersIn(`dir\tx\t${h}\troot\ndir\tx\t/\ndir\tx\trelative\ndir\tx\ndir\tx\t${h}/gone\n`, h), []);
  assert.deepEqual(placeOf(`${h}/work/acme/app/src`), { place: `${h}/work/acme/app`, needs: [] });
  assert.deepEqual(own([`${h}/work/acme/app/src`], [`${h}/work/acme/app/src`], h), []);
  assert.deepEqual(own([h, `${h}/loose`], [path.dirname(h)], h), [`${h}/loose`], "a workspace that lies above home");
});

test("a repo that git can't read is nobody's: Claude asks", { skip }, () => {
  const { h, git } = world(), all = [`${h}/work/acme`], odd = `${h}/work/acme/borrowed`, was = { ...process.env };
  try {
    // A kind of repo that this git doesn't know, around a workspace and behind a worktree in one.
    git(`${h}/else`, "config", "core.repositoryformatversion", "99");
    assert.deepEqual([placeOf(odd), own([odd], all, h)], [null, []]);
    fs.mkdirSync(`${h}/else/team`);
    assert.deepEqual(own([`${h}/else/team`], [`${h}/else/team`], h), []);
    // No git at all: only what has no .git in it or above it is itself.
    process.env.PATH = `${h}/nothing`;
    assert.deepEqual(own([`${h}/work/acme/app`, odd, `${h}/work/acme/notes`], all, h), [`${h}/work/acme/notes`]);
    process.env.PATH = was.PATH;
    // What another program left in the environment says nothing about this folder.
    for (const [k, v] of [["GIT_DIR", `${h}/gone`], ["GIT_DIR", `${h}/work/acme/app/.git`], ["GIT_COMMON_DIR", `${h}/work/acme/app/.git`], ["GIT_WORK_TREE", `${h}/work/acme/app`]]) {
      process.env[k] = v;
      assert.deepEqual([own([odd], all, h), own([`${h}/work/acme/app`], all, h)], [[], [`${h}/work/acme/app`]], k);
      delete process.env[k];
    }
  } finally { for (const k of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE"]) delete process.env[k]; process.env.PATH = was.PATH; }
});

test("a git folder by another name has to lie in a workspace as well", { skip }, () => {
  const { h, git } = world(), all = [`${h}/work/acme`];
  git(h, "clone", "-q", "--bare", `${h}/else`, `${h}/out.git`); git(`${h}/out.git`, "worktree", "add", "-q", `${h}/work/acme/fromout`, "-b", "one");
  git(h, "clone", "-q", "--bare", `${h}/else`, `${h}/work/acme/in.git`); git(`${h}/work/acme/in.git`, "worktree", "add", "-q", `${h}/work/acme/fromin`, "-b", "one");
  git(`${h}/work/acme/app`, "-c", "protocol.file.allow=always", "submodule", "add", "-q", `${h}/else`, "part");
  assert.deepEqual(["fromout", "fromin", "app/part"].map((n) => own([`${h}/work/acme/${n}`], all, h)), [[], [`${h}/work/acme/fromin`], [`${h}/work/acme/app/part`]]);
});

test("a helper's terminal has a parent of its own, whatever its labels say", () => {
  for (const [said, want] of [['{"address":"t2","parent":"t1"}', true], ['{"labels":{"a":"}","parent":"t1"}}', false], ['{"parent":null}', false], ['{"parent":""}', false], ["", false], ["no", false], ["null", false]]) assert.equal(isHelper(said), want, said);
});

test("the folders behind --add-dir", () => {
  assert.deepEqual(addDirs(["--model", "opus", "--add-dir", "/a", "/b", "--verbose", "words", "--add-dir=/c", "more", "--", "--add-dir", "/d"]), ["/a", "/b", "/c"]);
});

test("only that one entry changes, and the file keeps its mode", { skip }, () => {
  const w = world(), before = JSON.parse(fs.readFileSync(w.file, "utf8"));
  before.projects[`${w.h}/work/acme`] = { lastCost: 2, hasTrustDialogAccepted: false };
  fs.writeFileSync(w.file, JSON.stringify(before));
  assert.equal(trust(w.file, [`${w.h}/work/acme`]), true);
  before.projects[`${w.h}/work/acme`].hasTrustDialogAccepted = true;
  assert.deepEqual(JSON.parse(fs.readFileSync(w.file, "utf8")), before);
  assert.equal(fs.statSync(w.file).mode & 0o777, 0o600);
  const { ino } = fs.statSync(w.file);
  assert.equal(trust(w.file, [`${w.h}/work/acme`]), true);
  assert.equal(fs.statSync(w.file).ino, ino, "nothing to change, nothing written");
  assert.deepEqual(fs.readdirSync(w.h).filter((n) => n.startsWith(".claude.json")), [".claude.json"]);
});

test("whatever is odd, nothing is written", { skip }, () => {
  const w = world(), place = [`${w.h}/work/acme`], was = fs.readFileSync(w.file, "utf8");
  fs.mkdirSync(`${w.file}.lock`);
  assert.equal(trust(w.file, place, { waits: 80 }), false, "somebody else has the lock");
  assert.ok(fs.existsSync(`${w.file}.lock`), "and keeps it");
  fs.rmdirSync(`${w.file}.lock`);
  assert.equal(fs.readFileSync(w.file, "utf8"), was);
  for (const odd of ["", "{ half", "[]", "null", '{"projects":[]}']) {
    fs.writeFileSync(w.file, odd);
    assert.throws(() => trust(w.file, place));
    assert.equal(fs.readFileSync(w.file, "utf8"), odd);
    assert.deepEqual(fs.readdirSync(w.h).filter((n) => n.startsWith(".claude.json")), [".claude.json"]);
  }
  assert.equal(trust(`${w.h}/none.json`, place), false);
  assert.equal(fs.existsSync(`${w.h}/none.json`), false);
});

test("a linked file has its lock beside the link, as Claude has it, and stays a link", { skip }, () => {
  const w = world(), link = `${w.h}/config/.claude.json`, place = [`${w.h}/work/acme`];
  fs.mkdirSync(`${w.h}/config`); fs.symlinkSync(w.file, link);
  fs.mkdirSync(`${link}.lock`);
  assert.equal(trust(link, place, { waits: 60 }), false);
  fs.rmdirSync(`${link}.lock`);
  assert.equal(trust(link, place), true);
  assert.deepEqual([w.trusted(), fs.lstatSync(link).isSymbolicLink(), fs.readdirSync(`${w.h}/config`)], [["work/acme"], true, [".claude.json"]]);
});

test("the copy of one that was ended while it wrote is taken away by the next, one that's still at it isn't", { skip }, () => {
  const w = world(), gone = spawnSync(process.execPath, ["-e", ""]).pid;
  for (const pid of [gone, process.ppid]) fs.writeFileSync(`${w.file}.tmp.herdr.${pid}`, "{");
  assert.equal(trust(w.file, [`${w.h}/work/acme`]), true);
  assert.deepEqual(fs.readdirSync(w.h).filter((n) => n.startsWith(".claude.json")).sort(), [".claude.json", `.claude.json.tmp.herdr.${process.ppid}`]);
});

test("twelve at once, beside one that writes as Claude does: nobody's change is lost", { skip }, async () => {
  const w = world(), names = Array.from({ length: 12 }, (_, i) => `work/acme/p${i}`);
  for (const n of names) fs.mkdirSync(`${w.h}/${n}`);
  let on = true, counted = 0;
  const other = (async () => {
    while (on) {
      try { fs.mkdirSync(`${w.file}.lock`); } catch { await new Promise((r) => setTimeout(r, 3)); continue; }
      const d = JSON.parse(fs.readFileSync(w.file, "utf8"));
      await new Promise((r) => setTimeout(r, 4));
      d.numStartups = 100 + ++counted;
      fs.writeFileSync(`${w.file}.tmp.other`, JSON.stringify(d)); fs.renameSync(`${w.file}.tmp.other`, w.file); fs.rmdirSync(`${w.file}.lock`);
      await new Promise((r) => setTimeout(r, 12));
    }
  })();
  await Promise.all(names.map((n) => new Promise((r) => spawn(process.execPath, [TOOL, w.index, w.file, `${w.h}/${n}`], { stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, HOME: w.h } }).on("exit", r).stdin.end('{"parent":"t1"}'))));
  on = false;
  await other;
  assert.deepEqual(w.trusted(), [...names].sort());
  assert.equal(JSON.parse(fs.readFileSync(w.file, "utf8")).numStartups, 100 + counted);
});

test("the launcher does it for a helper's Claude, and for nobody else", { skip }, () => {
  const w = world(), bin = `${w.h}/bin`, put = (n, text) => fs.writeFileSync(`${bin}/${n}`, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  fs.mkdirSync(bin);
  for (const n of ["claude", "codex"]) put(n, `echo "$@" > "$HOME/ran.${n}"`);
  put("hc", 'echo "{\\"address\\":\\"t2\\",\\"labels\\":{\\"parent\\":\\"no\\"}$PARENT}"');
  const run = (at, { helper = true, env = {}, args = ["claude"] } = {}) => {
    fs.rmSync(`${w.h}/ran.${args[0]}`, { force: true });
    fs.writeFileSync(w.file, JSON.stringify({ projects: {} }));
    const r = spawnSync(LAUNCHER, args, { cwd: `${w.h}/${at}`, encoding: "utf8", timeout: 20000, input: "", env: { HOME: w.h, PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, SHELL: "/bin/sh", HC_TERMINAL_ID: "t2", HC_TERMINAL_SOCKET: `${w.h}/none.sock`, PARENT: helper ? ',"parent":"t1"' : "", ...env } });
    assert.equal(fs.existsSync(`${w.h}/ran.${args[0]}`), !env.HERDR_WS_AGENT_DRY, `${at}: ${r.stderr}`);
    return w.trusted();
  };
  assert.deepEqual(run("work/acme/app/src"), ["work/acme", "work/acme/app"], "in a repo of it, it gets the workspace's folder with --add-dir");
  assert.deepEqual(run("worktrees/app/task"), ["work/acme/app"]);
  assert.deepEqual(run("work/acme/app", { args: ["claude", "--add-dir", `${w.h}/work/acme/notes`, `${w.h}/loose`] }), ["work/acme", "work/acme/app", "work/acme/notes"]);
  assert.deepEqual(run("else"), []);
  assert.deepEqual(run("loose"), []);
  assert.deepEqual(run("work/acme/app", { helper: false }), [], "one that a person started");
  assert.deepEqual(run("work/acme/app", { env: { HC_TERMINAL_ID: "" } }), [], "outside Herdr");
  assert.deepEqual(run("work/acme/app", { env: { HERDR_WS_AGENT_DRY: "1" } }), []);
  assert.deepEqual(run("work/acme/app", { args: ["claude", "-p", "hi"] }), [], "nobody is asked there");
  assert.deepEqual(run("work/acme/app", { args: ["codex"] }), []);
  // An account of its own has a file of its own.
  fs.mkdirSync(`${w.h}/second`); fs.writeFileSync(`${w.h}/second/.claude.json`, "{}");
  assert.deepEqual(run("work/acme/app", { env: { CLAUDE_CONFIG_DIR: `${w.h}/second` } }), []);
  assert.equal(JSON.parse(fs.readFileSync(`${w.h}/second/.claude.json`, "utf8")).projects[`${w.h}/work/acme/app`].hasTrustDialogAccepted, true);
});
