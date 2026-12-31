// What a push or a pull that was refused is in a word, and what a pull request's text is written from: the rules the
// window and a phone share. Origin is a bare repo in /tmp; no network, no real key, no real config.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { runPush, runPull } from "../mods/ws-switcher/sync.js";
import { pushWhy, pullWhy } from "../mods/ws-switcher/syncfacts.js";
import { readBranch, prPrompt, askDrafter } from "../mods/ws-switcher/prprompt.js";

const top = fs.realpathSync(fs.mkdtempSync("/tmp/code-words."));
after(() => fs.rmSync(top, { recursive: true, force: true }));
fs.mkdirSync(`${top}/home`);
fs.writeFileSync(`${top}/gitconfig`, "[user]\n\tname = Demo\n\temail = demo@example.com\n[init]\n\tdefaultBranch = main\n");
const env = { PATH: process.env.PATH, HOME: `${top}/home`, GIT_CONFIG_GLOBAL: `${top}/gitconfig`, GIT_CONFIG_NOSYSTEM: "1", TMPDIR: top };
const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const exec = (file, args, { cwd, timeout } = {}) => new Promise((done, no) => execFile(file, args, { cwd, timeout, env }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? no(e) : done({ code: e?.code ?? 0, stdout, stderr }))));
const read = async (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const put = (dir, name, text, say) => { fs.writeFileSync(`${dir}/${name}`, text); git(dir, "add", "-A"); git(dir, "commit", "-qm", say); };
let n = 0;
function pair() {
  const at = `${top}/r${++n}`;
  fs.mkdirSync(at);
  git(at, "init", "-q", "--bare", "origin.git");
  git(at, "clone", "-q", "origin.git", "a");
  put(`${at}/a`, "one.txt", "one\n", "feat: one");
  git(`${at}/a`, "push", "-q", "-u", "origin", "main");
  git(at, "clone", "-q", "origin.git", "b");
  return { a: { root: `${at}/a` }, b: { root: `${at}/b` }, origin: `${at}/origin.git` };
}

test("a push says in a word why it was refused", async () => {
  const { a, b, origin } = pair();
  put(a.root, "two.txt", "2\n", "feat: two");
  const asks = await runPush(exec, a, "main");
  assert.deepEqual([asks.kind, asks.known], ["push-ask", true]);
  assert.equal((await runPush(exec, a, "main", true)).kind, "pushed");
  put(b.root, "three.txt", "3\n", "feat: three");
  const was = git(origin, "rev-parse", "main");
  assert.equal((await runPush(exec, b, "main", true)).word, "behind");
  assert.equal(git(origin, "rev-parse", "main"), was);
  assert.equal((await runPush(exec, b, "other", true)).word, "branch");
  fs.writeFileSync(`${a.root}/.git/hooks/pre-push`, "#!/bin/sh\necho 'tests failed' >&2\nexit 1\n", { mode: 0o755 });
  put(a.root, "four.txt", "4\n", "feat: four");
  assert.equal((await runPush(exec, a, "main", true)).word, "hook");
  assert.equal(pushWhy("fatal: could not read Username for 'https://github.com': terminal prompts disabled", { branch: "x" }).word, "signed_out");
  assert.equal(pushWhy("ssh: Could not resolve hostname github.com: nodename nor servname provided\nfatal: Could not read from remote repository.", { branch: "x" }).word, "offline");
  assert.equal(pushWhy("git took longer than 300 s and was stopped", { branch: "x" }).word, "slow");
  assert.equal(pushWhy(" ! [remote rejected] x -> x (protected branch hook declined)\nerror: failed to push some refs to 'o'", { branch: "x" }).word, "refused");
});

test("a pull says in a word why it was refused, and changes nothing", async () => {
  const { a, b } = pair();
  put(a.root, "one.txt", "other\n", "fix: one");
  git(a.root, "push", "-q");
  fs.writeFileSync(`${b.root}/one.txt`, "mine\n");
  const dirty = await runPull(exec, b, "main");
  assert.deepEqual([dirty.word, dirty.files, dirty.hand], ["dirty", ["one.txt"], true]);
  assert.equal(fs.readFileSync(`${b.root}/one.txt`, "utf8"), "mine\n");
  git(b.root, "checkout", "-q", "one.txt");
  put(b.root, "b.txt", "b\n", "feat: b");
  assert.equal((await runPull(exec, b, "main")).word, "diverged");
  assert.equal(pullWhy("fatal: unable to access 'https://x/': Could not resolve host: x", {}).word, "offline");
});

test("the prompt has the branch's commits, its changes and the workspace's rules; a drafter's answer comes back", async () => {
  const { a } = pair(), home = `${top}/home`;
  fs.mkdirSync(`${home}/.herdr/workspaces/acme`, { recursive: true });
  fs.writeFileSync(`${home}/.herdr/workspaces/acme/PR.md`, "Say which screen changed.\n");
  git(a.root, "checkout", "-qb", "feat/cart");
  const where = { root: a.root, workspace: "acme", home };
  const empty = await readBranch({ exec, read }, { ...where, baseRef: "origin/main" });
  await assert.rejects(prPrompt({ exec, read }, { ...where, branch: "feat/cart", base: "main", was: { base: "main", ref: "origin/main", commits: empty.commits } }), (e) => e.none === true);
  put(a.root, "cart.txt", "a cart\n", "feat: add the cart");
  const it = await readBranch({ exec, read }, { ...where, baseRef: "origin/main" });
  assert.deepEqual(it.commits.map((c) => c.subject), ["feat: add the cart"]);
  const { prompt } = await prPrompt({ exec, read }, { ...where, branch: "feat/cart", base: "main", was: { base: "main", ref: "origin/main", commits: it.commits }, cc: it.cc });
  for (const w of ["feat: add the cart", "+a cart", "Say which screen changed."]) assert.ok(prompt.includes(w), w);
  const again = await prPrompt({ exec, read }, { ...where, branch: "feat/cart", base: "main", was: {} });
  assert.ok(again.prompt.includes("+a cart"));
  await assert.rejects(prPrompt({ exec, read }, { ...where, branch: "feat/cart", base: "nowhere", was: {} }), /no branch/);
  fs.writeFileSync(`${top}/claude`, `#!/bin/sh\necho '{"structured_output":{"title":"feat: a cart","body":"It holds things."},"result":""}'\n`, { mode: 0o755 });
  assert.deepEqual(await askDrafter(exec, "claude", { prompt, bin: `${top}/claude` }), { title: "feat: a cart", body: "It holds things." });
});
