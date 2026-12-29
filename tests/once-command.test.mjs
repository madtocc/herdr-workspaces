// herdr-ws-run --add --once: what it writes and says, what it refuses, and "once" in --list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-run", import.meta.url));
const OFF = "It turns itself off after its first run.";
const home = (t) => {
  const HOME = mkdtempSync(join(tmpdir(), "once-command-"));
  t.after(() => rmSync(HOME, { recursive: true, force: true, maxRetries: 5 }));
  for (const ws of ["acme", "blog"]) { mkdirSync(join(HOME, ".herdr/workspaces", ws), { recursive: true }); writeFileSync(join(HOME, ".herdr/workspaces", ws, "workspace.jsonc"), JSON.stringify({ name: ws, root: join(HOME, ws) })); mkdirSync(join(HOME, ws)); }
  const file = (name, ws = "acme") => join(HOME, ws === "*" ? ".herdr/automations" : `.herdr/workspaces/${ws}/automations`, `${name}.md`);
  const run = (...args) => {
    const { HC_TERMINAL_ID: _t, XDG_CONFIG_HOME: _x, ...env } = process.env;
    const r = spawnSync("sh", [BIN, ...args], { cwd: join(HOME, "acme"), env: { ...env, HOME }, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  return { run, file, read: (...x) => readFileSync(file(...x), "utf8"), add: (...x) => run("--add", "--workspace", "acme", ...x), put: (name, text, ws) => { mkdirSync(join(file(name, ws), ".."), { recursive: true }); writeFileSync(file(name, ws), text); } };
};

test("--add --once writes the line and says so, for an agent and for a script", (t) => {
  const h = home(t);
  const a = h.add("--once", "--when", "every 30m", "--name", "approved", "--check", "echo yes", "Start the next card.");
  assert.equal(a.code, 0, a.err);
  assert.ok(a.out.startsWith(`Added "approved" in acme: "every 30m". ${OFF}`), a.out);
  assert.match(h.read("approved"), /^when: "every 30m"\nonce: true$/m);
  assert.equal(h.add("--when", "task enters done", "--once", "--name", "script", "--shell", "echo hi").code, 0);
  assert.match(h.read("script"), /^once: true$/m);
  const g = h.run("--add", "--global", "--once", "--when", "startup", "--name", "all", "Look.");
  assert.match(g.out, /It turns itself off after its first run, in the workspace where it ran\./);
  assert.match(h.read("all", "*"), /^once: true$/m);
});

test("without it nothing is written or said; with --at it changes nothing", (t) => {
  const h = home(t);
  const plain = h.add("--when", "every 30m", "--name", "plain", "Look.");
  assert.doesNotMatch(plain.out + h.read("plain"), /once: true|turns itself off/);
  const one = h.add("--at", "2099-01-02 06:00", "--name", "one", "Look."), two = h.add("--once", "--at", "2099-01-02 06:00", "--name", "two", "Look.");
  assert.equal(two.code, 0, two.err);
  assert.equal(h.read("two"), h.read("one"));
  assert.equal(two.out, one.out.replaceAll("one", "two").replaceAll("runs twoe", "runs once").replaceAll("runs two", "runs once"));
});

test("--when link refuses it with the reason, and writes nothing", (t) => {
  const h = home(t);
  for (const when of ["link", " Link "]) {
    const r = h.add("--once", "--when", when, "--name", "hand", "Look.");
    assert.deepEqual([r.code, r.err.trim(), existsSync(h.file("hand"))], [1, "herdr-ws-run: a link automation only starts when it's asked to, so --once has nothing to turn off", false]);
  }
  assert.match(h.run("--on", "x", "--once", "--workspace", "acme").err, /--once goes with --add/);
});

test("--list says once, with off, paused and off in", (t) => {
  const h = home(t);
  h.add("--once", "--when", "every 30m", "--name", "a", "Look."); h.add("--once", "--when", "task enters done", "--name", "b", "Look."); h.add("--when", "every 1h", "--name", "c", "Look.");
  h.run("--off", "b", "--workspace", "acme");
  h.put("d", "---\nwhen: startup\nonce: \"Yes\" # one thing\noff: acme\n---\nx\n", "*"); h.put("e", "---\nwhen: link\nonce: true\n---\nx\n", "blog"); h.put("f", "---\nwhen: once 2099-01-01 06:00\nonce: true\n---\nx\n", "blog");
  assert.equal(h.run("--list").out, "acme a  every 30m  (once)\nacme b  task enters done  (once, off)\nacme c  every 1h\nblog e  link\nblog f  once 2099-01-01 06:00\n* d  startup  (once, off in acme)\n");
  h.run("--pause", "--workspace", "acme");
  assert.match(h.run("--list").out, /^acme a  every 30m  \(once, paused\)$/m);
});

test("--on says it, keeps the line, and says where one for every workspace is still off", (t) => {
  const h = home(t);
  h.put("next-card", "---\nwhen: task enters done\nonce: true\nenabled: false\n---\nx\n");
  assert.equal(h.run("--on", "next-card", "--workspace", "acme").out, `Turned on "next-card" in acme (task enters done). ${OFF}\n`);
  assert.equal(h.read("next-card"), "---\nwhen: task enters done\nonce: true\n---\nx\n");
  h.put("all", "---\nwhen: startup\nonce: true\noff: acme, blog\n---\nx\n", "*");
  assert.equal(h.run("--on", "all", "--workspace", "acme").out, `Turned on "all" in acme (startup). ${OFF}\n`);
  assert.match(h.run("--on", "all", "--global").out, /It's still off in blog: herdr-ws-run --on all --workspace ID turns it on there\./);
  h.put("plain", "---\nwhen: startup\nenabled: false\n---\nx\n");
  assert.equal(h.run("--on", "plain", "--workspace", "acme").out, 'Turned on "plain" in acme (startup).\n');
});

test("the help and the agents' guide say when to use it", (t) => {
  const h = home(t);
  assert.match(h.run("--help").out, /--once {10}with --when: it waits for one thing/);
  assert.match(readFileSync(fileURLToPath(new URL("../mods/ws-switcher/guide.md", import.meta.url)), "utf8"), /waits for one thing[^.]*add `--once`/);
});
