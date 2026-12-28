// herdr-ws-inbox leaves out what's put away in Needs you, says how many, and --hidden lists them. Run for
// real, in a home of its own: no hc there, Specs on in one workspace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-inbox", import.meta.url));
const home = () => {
  const HOME = mkdtempSync(join(tmpdir(), "needs-cli-"));
  const file = (path, text) => { const f = join(HOME, path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
  file(".herdr/settings.jsonc", '{ "experimental": { "specs": true } }\n');
  file(".herdr/workspaces/acme/workspace.jsonc", '{ "name": "Acme", "root": "~/work", "decisions": { "enabled": true } }\n');
  file(".herdr/workspaces/acme/specs/gifts/spec.md", '---\ntitle: "Gift subscriptions"\nstatus: shaping\nproposed_by: claude t1\ndecisions: []\ndocuments: []\n---\n\n# Gift subscriptions\n\n## Problem\n\nx\n\n## Open questions\n\n- Q1: Which? (recommended: A)\n  - A) one\n  - B) two\n');
  file(".herdr/workspaces/acme/tasks/ACM-1.md", "---\nid: ACM-1\ntitle: Send a receipt\nstatus: review\n---\n\n## To try\n\n- [ ] Pay once\n");
  const run = (...args) => spawnSync(process.execPath, [CLI, "--all", ...args], { encoding: "utf8", cwd: HOME, env: { HOME, PATH: "/usr/bin:/bin", HERDR_APP_HOME: join(HOME, "app") } });
  return { HOME, file, run, log: join(HOME, ".herdr/needs-you.jsonl") };
};
const at = new Date("2026-12-28T10:00:00").getTime();
const put = (o) => JSON.stringify({ act: "put", ws: "acme", how: "later", at, ...o });
const SPEC = put({ key: "spec:acme/gifts", section: "specs", title: "Gift subscriptions", sign: { r: "open_questions", q: [1] } });
const CARD = put({ key: "card:acme/ACM-1", section: "review", how: "archive", title: "Send a receipt", sign: { s: [], f: [] } });

test("what's put away is left out and counted on the last line; --hidden lists it; nothing is written", { skip: process.platform === "win32" }, () => {
  const h = home();
  assert.match(h.run().stdout, /2 items[\s\S]*acme\/gifts[\s\S]*ACM-1/);
  assert.equal(JSON.parse(h.run("--json").stdout).hidden, 0);
  h.file(".herdr/needs-you.jsonl", `${SPEC}\n${CARD}\n`);
  const text = h.run().stdout.trim();
  assert.doesNotMatch(text, /gifts|ACM-1/);
  assert.match(text, /^Nothing waiting on you/);
  assert.equal(text.split("\n").at(-1), "2 hidden (herdr-ws-inbox --all --hidden lists them).");
  const json = JSON.parse(h.run("--json").stdout);
  assert.deepEqual([json.total, json.hidden, json.sections.specs, json.sections.review], [0, 2, [], []]);
  const listed = h.run("--hidden").stdout;
  assert.match(listed, /^Hidden \(2\)\n {2}\[acme\] acme\/gifts — 1 open question \(Not now, 2026-12-28\)\n {2}\[acme\] ACM-1 Send a receipt — 1 of 1 To try unchecked \(Archive, 2026-12-28\)/);
  const both = JSON.parse(h.run("--hidden", "--json").stdout);
  assert.deepEqual([both.hidden, both.items.map((x) => [x.section, x.how, x.title])], [2, [["specs", "later", "Gift subscriptions"], ["review", "archive", "Send a receipt"]]]);
  assert.equal(readFileSync(h.log, "utf8"), `${SPEC}\n${CARD}\n`);
  // A Not now whose card got a step shows again here too, and still nothing is written.
  h.file(".herdr/workspaces/acme/tasks/ACM-1.md", "---\nid: ACM-1\ntitle: Send a receipt\nstatus: review\n---\n\n## To try\n\n- [ ] Pay once\n- [ ] Refund\n");
  h.file(".herdr/needs-you.jsonl", `${put({ key: "card:acme/ACM-1", section: "review", sign: { s: [], f: [] } })}\n`);
  const before = readFileSync(h.log, "utf8");
  assert.match(h.run().stdout, /ACM-1/);
  assert.equal(readFileSync(h.log, "utf8"), before);
});

test("an archived workspace is one line with what waits in it", { skip: process.platform === "win32" }, () => {
  const h = home();
  h.file(".herdr/needs-you.jsonl", `${JSON.stringify({ act: "archive-ws", ws: "acme", at })}\n`);
  assert.match(h.run("--hidden").stdout, /Hidden \(2\)\n {2}Acme: the whole workspace, 2 waiting \(Archive, 2026-12-28\)\n {4}acme\/gifts/);
  assert.equal(JSON.parse(h.run("--hidden", "--json").stdout).archived[0].count, 2);
  assert.equal(JSON.parse(h.run("--json").stdout).hidden, 2);
});

test("a log that can't be read hides nothing and says so; no option writes", { skip: process.platform === "win32" }, () => {
  const h = home();
  h.file(".herdr/needs-you.jsonl", "garbage\n");
  const text = h.run().stdout;
  assert.match(text, /acme\/gifts/);
  assert.match(text, /What's hidden can't be read .* Everything is listed\./);
  for (const bad of ["--hide", "--back", "--archive"]) assert.equal(h.run(bad).status, 2);
  assert.equal(readFileSync(h.log, "utf8"), "garbage\n");
});
