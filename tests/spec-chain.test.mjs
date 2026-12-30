// A slice that waits for one still being built in another repo starts only with --chain (mods/ws-switcher/specfacts.js
// chainProblem), and a spec over two repos is ended repo by repo. The real herdr-ws-spec, on a made-up home, workspace
// and engine; nothing of the person's is read or written.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BUILD_RULE } from "../mods/ws-switcher/specfacts.js";

const CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
const ID = "acme/gift";
const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "spec-chain-")));
after(() => fs.rmSync(top, { recursive: true, force: true }));
const windows = process.platform === "win32" && "herdr-ws-spec and its stand-ins are shell-started programs";

const SPEC = `---
title: "Gift"
status: accepted
proposed_by: claude t2a
accepted_by: you
accepted_at: 2026-12-04
decisions: []
documents: []
---

# Gift

## Problem

Buyers want to give a subscription.

## Acceptance criteria

1. Buying charges the card once. (P0)
2. The recipient redeems once. (P0)
3. An unclaimed gift is refunded. (P0)

## Failure cases to check

- The payment fails.
- The gift was redeemed already.

## Slices

| Slice | What it delivers | Repo | Depends on | Criteria |
|---|---|---|---|---|
| S1 | Gift schema | api | | 1 |
| S2 | Redeem screen | web | S1 | 2 |
| S3 | Refund | api | S1 | 3 |

## Open questions

None.
`;

const write = (p, t, mode) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, mode ? { mode } : {}); };
let n = 0;
function acme() {
  const T = path.join(top, `c${++n}`), home = `${T}/home`, root = `${T}/acme`, ws = `${home}/.herdr/workspaces/acme`;
  write(`${ws}/workspace.jsonc`, JSON.stringify({ name: "Acme", root, folders: ["api", "web"], decisions: {} }));
  write(`${ws}/AGENTS.md`, "Acme.\n");
  write(`${home}/.herdr/settings.jsonc`, '{ "experimental": { "specs": true } }\n');
  write(`${ws}/specs/gift/spec.md`, SPEC);
  write(`${ws}/decisions/.specs.json`, `${JSON.stringify({ [ID]: { status: "accepted", origin: "herdr", accepted_ts: "2026-12-04T09:00:00.000Z", kept: true } })}\n`);
  for (const f of ["api", "web"]) fs.mkdirSync(`${root}/${f}`, { recursive: true });
  // The engine: t2a and t2b are live agents.
  write(`${T}/bin/hc`, `#!/bin/sh\n[ "$1" = get ] || exit 1\ncase $2 in t2a|t2b) echo "{\\"address\\":\\"$2\\",\\"state\\":\\"live\\",\\"status\\":{\\"app\\":\\"claude-code\\"},\\"created_ms\\":1,\\"labels\\":{}}" ;; *) exit 3 ;; esac\n`, 0o755);
  write(`${T}/bin/gh`, "#!/bin/sh\nexit 1\n", 0o755);
  const c = { T, home, root, ws };
  assert.equal(run(c, ["cards", ID]).code, 0);
  return c;
}
function run(c, args, terminal = "t2a") {
  const env = { PATH: `${c.T}/bin:${path.dirname(process.execPath)}:${process.env.PATH}`, HOME: c.home, HC_TERMINAL_ID: terminal };
  const r = spawnSync(process.execPath, [CLI, "spec", ...args], { cwd: c.root, encoding: "utf8", env, timeout: 60000 });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim(), json: args.includes("--json") ? JSON.parse(r.stdout) : null };
}
const ok = (r) => { assert.equal(r.code, 0, r.err || r.out); return r; };
const card = (c) => { const d = `${c.ws}/tasks`; return fs.readFileSync(path.join(d, fs.readdirSync(d).find((f) => f.endsWith(".md"))), "utf8"); };
const line = (c, s) => card(c).split("\n").find((l) => l.startsWith(`| ${s} |`));
const cells = (c, s) => { const x = line(c, s).split("|").map((v) => v.trim()); return { status: x[4], branch: x[5], terminal: x[7] }; };
const top_ = (c) => /^branch: (.*)$/m.exec(card(c))?.[1] ?? null;
const answers = (c, list) => { const f = path.join(c.T, "answers.json"); write(f, JSON.stringify(list)); ok(run(c, ["review", ID, "--batch", f])); };
const met = (key, v, verdict = "met") => ({ [key]: v, verdict, said: "looked" });

test("Without --chain a slice whose dependency is being built in another repo is refused, saying both ways on", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  const was = card(c);
  const r = run(c, ["start", ID, "S2", "--branch", "feat/gift-web"], "t2b");
  assert.equal(r.code, 2);
  assert.equal(r.err, "herdr-ws-spec: S2 waits for S1, in Doing in api: S2 is in web, so it can't be built on S1's branch. Finish and review S1 first, or pass --chain once the shared contract is settled. Nothing was written.");
  const j = run(c, ["start", ID, "S2", "--branch", "feat/gift-web", "--json"], "t2b");
  assert.equal(j.code, 2);
  assert.deepEqual([j.json.error, j.json.why, j.json.waiting[0].slice, j.json.waiting[0].repo], ["waits", "repo", "S1", "api"]);
  assert.equal(card(c), was);
});

test("--chain never starts a slice before one that hasn't started", { skip: windows }, () => {
  const c = acme(), was = card(c);
  const r = run(c, ["start", ID, "S2", "--branch", "feat/gift-web", "--chain"], "t2b");
  assert.equal(r.code, 2);
  assert.equal(r.err, "herdr-ws-spec: S2 waits for S1 (in Backlog): build and review that first.");
  assert.equal(card(c), was);
});

test("With --chain only the slice's own row is written, on its own branch, beside a live agent on the other", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  const s1 = line(c, "S1");
  assert.equal(top_(c), "feat/gift");
  const r = ok(run(c, ["start", ID, "S2", "--branch", "feat/gift-web", "--chain", "--json"], "t2b"));
  assert.deepEqual([r.json.slice, r.json.status, r.json.branch, r.json.chained], ["S2", "doing", "feat/gift-web", ["S1"]]);
  assert.deepEqual(cells(c, "S2"), { status: "doing", branch: "feat/gift-web", terminal: "t2b" });
  assert.equal(line(c, "S1"), s1);
  assert.equal(top_(c), "feat/gift", "the card's own branch: stays the first repo's");
});

test("The words name what it's chained on in another repo, and only then", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  assert.match(ok(run(c, ["start", ID, "S2", "--branch", "feat/gift-web", "--chain"], "t2b")).out, /\(S2\) is in Doing, on feat\/gift-web, with claude in t2b \(chained on S1\)\.$/);
  // The same repo and branch chains by itself, as before.
  assert.match(ok(run(c, ["start", ID, "S3", "--branch", "feat/gift"])).out, /\(S3\) is in Doing, on feat\/gift, with claude in t2a\.$/);
});

test("In the same repo --chain takes over a branch, never another one", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  const was = card(c);
  const r = run(c, ["start", ID, "S3", "--branch", "feat/other", "--chain"], "t2b");
  assert.equal(r.code, 2);
  assert.match(r.err, /S3 waits for S1, in Doing on feat\/gift: S3 would be on feat\/other/);
  assert.match(run(c, ["start", ID, "S3", "--branch", "feat/gift"], "t2b").err, /which claude in t2a is building on feat\/gift/);
  assert.equal(card(c), was);
  assert.match(ok(run(c, ["start", ID, "S3", "--branch", "feat/gift", "--chain"], "t2b")).out, /It builds on S1, which claude in t2a is still on: two agents are on that branch now\./);
});

test("One start is one branch: a slice and the one it waits for in another repo aren't started together", { skip: windows }, () => {
  const c = acme(), was = card(c);
  const r = run(c, ["start", ID, "S1", "S2", "--branch", "feat/gift", "--chain"]);
  assert.equal(r.code, 2);
  assert.equal(r.err, "herdr-ws-spec: S2 and S1 are in different repos, and one start writes one branch. Start each repo's slices on their own, from that repo's worktree. Nothing was written.");
  assert.equal(card(c), was);
});

test("A chained slice's own agent runs its start again without --chain; another agent doesn't", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  ok(run(c, ["start", ID, "S2", "--chain"], "t2b"));
  assert.equal(cells(c, "S2").branch, "");
  assert.equal(run(c, ["start", ID, "S2", "--branch", "feat/x"]).code, 2);
  ok(run(c, ["start", ID, "S2", "--branch", "feat/gift-web"], "t2b"));
  assert.equal(cells(c, "S2").branch, "feat/gift-web");
});

test("A row that names no repo beside one that does is refused, --chain or not", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "--branch", "feat/gift"]));
  for (const f of [`${c.ws}/specs/gift/spec.md`, path.join(c.ws, "tasks", fs.readdirSync(`${c.ws}/tasks`).find((x) => x.endsWith(".md")))]) write(f, fs.readFileSync(f, "utf8").replace(/^(\| S2 \|[^|]*\|) web \|/m, "$1 |"));
  const was = card(c);
  for (const more of [[], ["--chain"]]) {
    const r = run(c, ["start", ID, "S2", "--branch", "feat/x", ...more], "t2b");
    assert.equal(r.code, 2);
    assert.match(r.err, /S2's row names no repo.*Set its Repo/);
  }
  assert.equal(card(c), was);
});

test("One repo's done doesn't wait for the failure cases; the one that finishes the spec does", { skip: windows }, () => {
  const c = acme();
  ok(run(c, ["start", ID, "S1", "S3", "--branch", "feat/gift"]));
  ok(run(c, ["start", ID, "S2", "--branch", "feat/gift-web", "--chain"], "t2b"));
  answers(c, [met("criterion", 1), met("criterion", 3)]);
  ok(run(c, ["done", ID, "S1", "S3"]));
  assert.deepEqual(["S1", "S2", "S3"].map((s) => cells(c, s).status), ["review", "doing", "review"]);
  answers(c, [met("criterion", 2), met("failure", 1), met("failure", 2, "differs")]);
  const was = card(c);
  assert.equal(run(c, ["done", ID, "S2"], "t2b").code, 2);
  assert.equal(card(c), was);
  answers(c, [met("failure", 2)]);
  ok(run(c, ["done", ID, "S2"], "t2b"));
  assert.equal(cells(c, "S2").status, "review");
  assert.match(card(c), /^status: review$/m);
});

test("What agents are told and --help say both styles, the batch per repo and --chain", { skip: windows }, () => {
  for (const re of [/one slice at a time, each reviewed before the ones that wait for it/, /each repo's slices in order on one branch and reviewed once/, /spec start <id> <slice> --chain/, /same branch in the same repo/, /spec review <id> F<n>/]) assert.match(BUILD_RULE, re);
  const help = spawnSync(process.execPath, [CLI, "--help"], { encoding: "utf8", env: { ...process.env, HOME: top } });
  const text = `${help.stdout}${help.stderr}`.replace(/\s+/g, " ");
  assert.match(text, /In another repo it may wait for one in those columns only with --chain/);
  assert.match(text, /ends each repo's slices with one done/);
});
