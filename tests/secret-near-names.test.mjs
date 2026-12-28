// A secret asked for in capitals or with other separators fails and says which one was meant (mods/ws-switcher/vaultfacts.js
// nearNames, vault/use.js lookup). The real herdr-ws-secret, on a made-up home and vault.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { secretProblem, toolFailure } from "../mods/ws-switcher/check.js";
import { askedName, findPlaceholders, nearNames } from "../mods/ws-switcher/vaultfacts.js";

const CLI = fileURLToPath(new URL("../mods/ws-switcher/vault/cli.js", import.meta.url)), BROWSER = fileURLToPath(new URL("../mods/ws-switcher/browser/cli.js", import.meta.url));
const VALUE = "sk-demo-0123456789";
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "near-names-")));
const env = { ...process.env, HOME: home, USERPROFILE: home, HERDR_VAULT_DIR: path.join(home, "vault"), HERDR_BROWSER_DIR: path.join(home, "browser"), HERDR_VAULT_KEY: "file" };
const asked = [];
const server = http.createServer((req, res) => { asked.push(req.url); res.end("ok"); });
let base;

const run = (args, input = "", tool = CLI) => new Promise((done, no) => {
  const p = spawn(process.execPath, [tool, ...args], { cwd: home, env });
  const got = { out: "", err: "" };
  p.stdout.on("data", (d) => { got.out += d; });
  p.stderr.on("data", (d) => { got.err += d; });
  p.on("error", no);
  p.on("close", (code) => done({ code, ...got }));
  p.stdin.on("error", () => {});
  p.stdin.end(input);
});
const put = async (name, ...where) => assert.equal((await run(["put", name, ...where, "--mode", "http+cli", "--value-stdin"], VALUE)).code, 0, name);
const print = ["--", process.execPath, "-e", "console.log('it ran')"];

before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await put("some-api-key", "--workspace", "acme");
  await put("team.token", "--global");
  await put("globex-key", "--workspace", "globex");
  await put("deploy_key", "--workspace", "globex");
  await put("deploy-key", "--workspace", "acme");
});
after(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); });

test("near is another case or another of - _ and ., among what the caller can list", () => {
  const all = [["ws:acme", "some-api-key"], ["global", "some_api_key"], ["global", "some-api-key"], ["ws:globex", "globex-key"], ["global", "someapikey"]].map(([scope, name]) => ({ scope, name }));
  assert.deepEqual(nearNames(all, "acme", "SOME_API_KEY"), ["some-api-key", "some_api_key"]);
  assert.deepEqual(nearNames(all, "acme", "some.api.key"), ["some-api-key", "some_api_key"]);
  assert.deepEqual(nearNames(all, "acme", "some_api_key"), ["some-api-key"], "never the name itself");
  assert.deepEqual(nearNames(all, "acme", "GLOBEX_KEY"), []);
  assert.deepEqual(nearNames(all, null, "GLOBEX_KEY"), []);
  assert.deepEqual(nearNames(all, "acme", "some-api-keys"), []);
  assert.deepEqual([askedName("SOME_API_KEY"), askedName("a b"), askedName("_A"), askedName("A".repeat(65)), askedName("")], [true, false, false, false, false]);
  assert.deepEqual(findPlaceholders("{{secret:SOME_API_KEY}} {{secret:a-b}} {{secret:a b}} {{secret:A-B}}"), ["SOME_API_KEY", "a-b", "A-B"]);
});

test("run: says the one meant and doesn't start the command", async () => {
  for (const flag of ["--env", "--file"]) {
    const r = await run(["run", "--workspace", "acme", flag, "KEY=SOME_API_KEY", ...print]);
    assert.deepEqual(r, { code: 125, out: "", err: "herdr-ws-secret: not_found: no secret named SOME_API_KEY in acme or every workspace. Did you mean some-api-key?\n" });
  }
  const every = await run(["run", "--global", "--env", "T=TEAM_TOKEN", ...print]);
  assert.deepEqual([every.code, every.err], [125, "herdr-ws-secret: not_found: no secret named TEAM_TOKEN in every workspace. Did you mean team.token?\n"]);
  const right = await run(["run", "--workspace", "acme", "--env", "KEY=some-api-key", ...print]);
  assert.deepEqual([right.code, right.out], [0, "it ran\n"]);
});

test("http: a name in capitals fails before anything is sent, wherever it stands", async () => {
  const PH = "{{secret:SOME_API_KEY}}";
  for (const at of [[`${base}/?k=${PH}`], [base, "-H", `Authorization: Bearer ${PH}`], [base, "-b", `k=${PH}`], [base, "-d", PH]]) {
    const r = await run(["http", ...at, "--workspace", "acme"]);
    assert.deepEqual(r, { code: 3, out: "", err: "herdr-ws-secret: no secret named SOME_API_KEY in acme or every workspace. Did you mean some-api-key?\n" }, at.join(" "));
  }
  assert.deepEqual(asked, []);
  assert.equal((await run(["http", `${base}/?k={{secret:some-api-key}}`, "--workspace", "acme"])).code, 0);
  assert.deepEqual(asked, [`/?k=${VALUE}`]);
});

test("a secret of another workspace is never the one meant", async () => {
  const other = await run(["run", "--workspace", "acme", "--env", "K=GLOBEX_KEY", ...print]);
  assert.deepEqual([other.code, other.err], [125, "herdr-ws-secret: not_found: no secret named GLOBEX_KEY in acme or every workspace (herdr-ws-secret list shows them)\n"]);
  // The exact name elsewhere is still said, with the near one here.
  const both = await run(["run", "--workspace", "acme", "--env", "K=deploy_key", ...print]);
  assert.equal(both.err, "herdr-ws-secret: not_found: no secret named deploy_key in acme or every workspace. Workspace globex has one: add --workspace globex. Did you mean deploy-key?\n");
});

test("run: a name in capitals in the command's own words is refused, as one in lowercase is", async () => {
  for (const name of ["SOME_API_KEY", "some-api-key"]) {
    const r = await run(["run", "--workspace", "acme", "--env", "K=some-api-key", ...print, `{{secret:${name}}}`]);
    assert.deepEqual([r.code, r.out], [125, ""], name);
    assert.match(r.err, /refused: a secret can't stand in the command's own words/);
  }
});

test("an automation that names both is told of the one that's missing, not of the near one", async () => {
  const names = ["some-api-key", "some_api_key"];
  const r = await run(["run", "--workspace", "acme", "--env", `A=${names[0]}`, "--env", `B=${names[1]}`, ...print]);
  assert.match(r.err, /Did you mean some-api-key\?/);
  assert.match(secretProblem(toolFailure(r.code, r.err), { names }), /^There's no secret some_api_key in Secrets/);
});

test("what no secret could be called is still a usage error", async () => {
  const r = await run(["run", "--workspace", "acme", "--env", "K=some key", ...print]);
  assert.match(r.err, /failed: --env takes VAR=secret-name, not "K…"/);
});

test("the browser's -H fails before a page is asked for", async () => {
  const before = asked.length;
  const r = await run(["open", base, "--workspace", "acme", "-H", "Cookie: {{secret:SOME_API_KEY}}"], "", BROWSER);
  assert.equal(r.code, 3);
  assert.match(r.err, /no secret named SOME_API_KEY in acme or every workspace\. Did you mean some-api-key\?/);
  assert.equal(asked.length, before);
});

test("the browser's --secret looks a name in capitals up too", async () => {
  const was = process.env.HERDR_VAULT_DIR;
  process.env.HERDR_VAULT_DIR = env.HERDR_VAULT_DIR;
  try {
    const { checkLink } = await import("../mods/ws-switcher/browser/secrets.js");
    assert.throws(() => checkLink("SOME_API_KEY", "https://example.com/", { ws: "acme" }), { kind: "not_found", message: /Did you mean some-api-key\?$/ });
  } finally {
    if (was === undefined) delete process.env.HERDR_VAULT_DIR; else process.env.HERDR_VAULT_DIR = was;
  }
});

test("agents are told how Secrets names one", () => {
  const guide = fs.readFileSync(new URL("../mods/ws-switcher/guide.md", import.meta.url), "utf8");
  assert.match(guide.split("## Secrets")[1].split("\n## ")[0], /lowercase with dashes/);
});
