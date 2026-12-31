// What a commit, a push and a pull asked for from a phone do in a checkout, and what they say when git, a hook or somebody
// else is in the way. Each is run as longjob.js runs it. Origin is a bare repo in /tmp: no network, no real key, no real config.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync, execFile } from "node:child_process";

const top = fs.realpathSync(fs.mkdtempSync("/tmp/p7-steps."));
after(() => fs.rmSync(top, { recursive: true, force: true }));
fs.mkdirSync(`${top}/home/.herdr/phone/longs`, { recursive: true });
fs.writeFileSync(`${top}/gitconfig`, "[user]\n\tname = Demo\n\temail = demo@example.com\n[init]\n\tdefaultBranch = main\n");
process.env.HOME = `${top}/home`;
const { Work } = await import("../mods/ws-switcher/phone/longjob.js");
const { GIT, seenCommit, seenPush, filesOf, subjectOf } = await import("../mods/ws-switcher/phone/gitsteps.js");
const { STATUS_ARGS } = await import("../mods/ws-switcher/phone/git.js");

const own = { GIT_CONFIG_GLOBAL: `${top}/gitconfig`, GIT_CONFIG_NOSYSTEM: "1" };
const env = { PATH: process.env.PATH, HOME: `${top}/home`, ...own };
const raw = (dir, ...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const git = (...a) => raw(...a).trim();
const put = (dir, name, text, say) => { fs.writeFileSync(`${dir}/${name}`, text); git(dir, "add", "-A"); git(dir, "commit", "-qm", say); };
const hook = (dir, name, text) => fs.writeFileSync(`${dir}/.git/hooks/${name}`, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
let n = 0;
function pair() {
  const at = `${top}/r${++n}`;
  fs.mkdirSync(at);
  git(at, "init", "-q", "--bare", "origin.git");
  git(at, "clone", "-q", "origin.git", "a");
  put(`${at}/a`, "one.txt", "one\n", "feat: one");
  git(`${at}/a`, "push", "-q", "-u", "origin", "main");
  git(at, "clone", "-q", "origin.git", "b");
  return { a: `${at}/a`, b: `${at}/b`, origin: `${at}/origin.git` };
}
// The checkout as the phone was shown it, and then the job.
function shown(dir, more = {}) {
  const s = { branch: git(dir, "symbolic-ref", "--short", "HEAD"), head: git(dir, "rev-parse", "HEAD"), files: filesOf(raw(dir, ...STATUS_ARGS)) };
  return { top: dir, git: `${dir}/.git`, common: `${dir}/.git`, branch: s.branch, head: s.head, n: s.files.length, seen: more.message ? seenCommit(s) : seenPush(s), ...more };
}
function work(job, looked = null) {
  const dir = `${top}/home/.herdr/phone/longs/w${++n}`;
  fs.mkdirSync(dir);
  const w = new Work(dir, job, looked), step = w.step.bind(w);
  Object.assign(w.env, own);
  w.step = (s) => { step(s); w.on?.[s]?.(); };
  return w;
}
const log = (dir, ref = "HEAD") => git(dir, "log", "--format=%s", ref).split("\n");
// A repo to the byte: its files, its index and every ref.
const bytes = (dir) => [git(dir, "rev-parse", "HEAD"), git(dir, "ls-files", "-s"), raw(dir, ...STATUS_ARGS), ...fs.readdirSync(dir).filter((f) => f !== ".git").map((f) => fs.readFileSync(`${dir}/${f}`, "utf8"))].join("\0");

test("a commit takes exactly what was shown: new, changed, removed, and odd names", async () => {
  const { a } = pair();
  put(a, "gone.txt", "x\n", "feat: gone");
  put(a, "off.txt", "x\n", "feat: off");
  fs.writeFileSync(`${a}/one.txt`, "two\n");
  fs.writeFileSync(`${a}/:(top)*.txt`, "odd\n");
  fs.writeFileSync(`${a}/ü [a].txt`, "odd\n");
  fs.rmSync(`${a}/gone.txt`);
  git(a, "rm", "-q", "off.txt"); // gone from the index too: no add finds it
  const w = work(shown(a, { message: "Keep the cart\n\nIts items stay." }));
  w.on = { adds: () => fs.writeFileSync(`${a}/later.txt`, "an agent's\n") };
  const r = await GIT.commit.run(w);
  assert.deepEqual([r.is, r.files, r.left, r.commit.subject], ["in", 5, 1, "Keep the cart"]);
  assert.equal(git(a, "status", "--porcelain"), "?? later.txt");
  assert.equal(git(a, "rev-parse", "HEAD"), r.commit.id);
});

test("another file, letter, commit or branch than shown: nothing is committed", async () => {
  const { a } = pair();
  fs.writeFileSync(`${a}/two.txt`, "2\n");
  const job = shown(a, { message: "Two" });
  fs.writeFileSync(`${a}/three.txt`, "3\n");
  assert.deepEqual(await GIT.commit.run(work(job)), { is: "no", why: "changed" });
  assert.equal(git(a, "diff", "--cached", "--name-only"), "");
  fs.rmSync(`${a}/three.txt`);
  const gone = work(job);
  gone.on = { adds: () => fs.rmSync(`${a}/two.txt`) };
  assert.deepEqual(await GIT.commit.run(gone), { is: "no", why: "changed" }); // gone between the look and the add
  git(a, "checkout", "-q", "--detach");
  assert.equal((await GIT.commit.run(work(job))).why, "branch");
  assert.deepEqual(log(a), ["feat: one"]);
});

test("a hook that refuses: no commit, its last lines and its code; the next one goes in", async () => {
  const { a } = pair();
  fs.writeFileSync(`${a}/two.txt`, "2\n");
  hook(a, "pre-commit", `echo "lint: $HOME/two.txt unused name"; echo "1 problem" >&2; exit 1`);
  assert.deepEqual(await GIT.commit.run(work(shown(a, { message: "Two" }))), { is: "no", why: "hook", code: 1, lines: ["lint: ~/two.txt unused name", "1 problem"] });
  assert.deepEqual(log(a), ["feat: one"]);
  hook(a, "pre-commit", "exit 0");
  assert.equal((await GIT.commit.run(work(shown(a, { message: "Two" })))).is, "in");
  fs.writeFileSync(`${a}/two.txt`, "3\n");
  const w = work(shown(a, { message: "Three" }));
  fs.writeFileSync(w.env.GIT_CONFIG_GLOBAL = `${top}/nobody`, "[user]\n\tuseConfigOnly = true\n");
  const who = await GIT.commit.run(w);
  assert.equal(who.why, "refused");
  assert.match(who.said, /tell me who you are/);
});

test("a hook that takes too long is ended: no commit, no lock left, and how it stands", async () => {
  const { a } = pair();
  fs.writeFileSync(`${a}/two.txt`, "2\n");
  hook(a, "pre-commit", "sleep 20");
  const job = shown(a, { message: "Two", caps: { adds: 60000, commits: 600 } }), r = await GIT.commit.run(work(job));
  assert.deepEqual([r.is, r.why, r.stands.branch, r.stands.dirty], ["no", "late", "main", 1]);
  assert.ok(!fs.existsSync(`${a}/.git/index.lock`));
  assert.deepEqual((await GIT.commit.look(work(job, 0))).why, "late");
});

test("another git has the index: it says so, and the folder can be committed in after it", async () => {
  const { a } = pair();
  fs.writeFileSync(`${a}/two.txt`, "2\n");
  fs.writeFileSync(`${a}/.git/index.lock`, "");
  const r = await GIT.commit.run(work(shown(a, { message: "Two" })));
  assert.equal(r.why, "locked");
  assert.ok(Math.abs(r.lock.since - Date.now()) < 60000);
  assert.ok(fs.existsSync(`${a}/.git/index.lock`), "it's never taken away");
  fs.rmSync(`${a}/.git/index.lock`);
  // The window commits all at the same moment.
  const w = work(shown(a, { message: "From the phone" })), sh = new Promise((done) => execFile("/bin/sh", ["-c", "git add -A && git commit -qm 'From the Mac'"], { cwd: a, env }, (e) => done(!e)));
  const [phone, mac] = await Promise.all([GIT.commit.run(w), sh]);
  assert.equal([phone.is === "in", mac].filter(Boolean).length, 1, JSON.stringify([phone, mac]));
  if (phone.is !== "in") assert.ok(["locked", "changed"].includes(phone.why), JSON.stringify(phone));
  assert.equal(log(a).length, 2);
  assert.ok(!fs.existsSync(`${a}/.git/index.lock`));
  fs.writeFileSync(`${a}/three.txt`, "3\n");
  assert.equal((await GIT.commit.run(work(shown(a, { message: "Three" })))).is, "in");
});

test("a commit that was cut off is found by its message on top of what was shown", async () => {
  const { a } = pair();
  fs.writeFileSync(`${a}/two.txt`, "2\n");
  const job = shown(a, { message: "Two\nlines" });
  git(a, "add", "-A");
  git(a, "commit", "-qm", job.message);
  put(a, "more.txt", "m\n", "feat: more");
  const r = await GIT.commit.look(work(job, 0));
  assert.deepEqual([r.is, r.commit.subject, r.files], ["in", subjectOf("Two\nlines"), 1]);
  assert.equal((await GIT.commit.look(work({ ...job, message: "Something else" }, 0))).is, "unsure");
});

test("a push goes to origin's branch, the main one only once it's agreed to, and one that's behind changes nothing", async () => {
  const { a, b, origin } = pair();
  put(a, "two.txt", "2\n", "feat: two");
  const was = git(origin, "rev-parse", "main");
  assert.deepEqual(await GIT.push.run(work(shown(a))), { is: "no", why: "asks", into: "main", known: true });
  assert.equal(git(origin, "rev-parse", "main"), was);
  assert.deepEqual(await GIT.push.run(work(shown(a, { sure: true }))), { is: "in", branch: "main", head: git(a, "rev-parse", "HEAD"), n: 1 });
  put(b, "three.txt", "3\n", "feat: three");
  const before = [bytes(b), git(origin, "for-each-ref")], r = await GIT.push.run(work(shown(b, { sure: true })));
  assert.deepEqual([r.is, r.why], ["no", "behind"]);
  assert.match(r.said, /Pull first/);
  assert.deepEqual([bytes(b), git(origin, "for-each-ref")], before);
  assert.equal((await GIT.push.look(work(shown(b), 0))).is, "no");
  assert.equal((await GIT.push.look(work(shown(a), 0))).is, "in");
  git(a, "checkout", "-qb", "feat/cart");
  put(a, "four.txt", "4\n", "feat: four");
  assert.equal((await GIT.push.run(work(shown(a)))).is, "in"); // another branch asks nothing
  hook(a, "pre-push", "echo 'tests failed'; exit 1");
  put(a, "five.txt", "5\n", "feat: five");
  const no = await GIT.push.run(work(shown(a)));
  assert.deepEqual([no.why, no.lines, no.code], ["hook", ["tests failed"], 1]);
});

test("a pull only moves forward: diverged or in the way, everything is as it was, byte by byte", async () => {
  const { a, b } = pair();
  put(a, "one.txt", "other\n", "fix: one");
  git(a, "push", "-q");
  fs.writeFileSync(`${b}/one.txt`, "mine\n");
  let was = bytes(b), r = await GIT.pull.run(work(shown(b)));
  assert.deepEqual([r.why, r.files, r.hand], ["dirty", ["one.txt"], true]);
  assert.equal(bytes(b), was);
  git(b, "checkout", "-q", "one.txt");
  const job = shown(b);
  r = await GIT.pull.run(work(job));
  assert.deepEqual(r, { is: "in", branch: "main", head: git(a, "rev-parse", "HEAD"), n: 1 });
  assert.deepEqual(await GIT.pull.look(work(job, 0)), r);
  put(b, "b.txt", "b\n", "feat: b");
  put(a, "a.txt", "a\n", "feat: a");
  git(a, "push", "-q");
  was = bytes(b);
  r = await GIT.pull.run(work(shown(b)));
  assert.deepEqual([r.why, r.hand], ["diverged", true]);
  assert.equal(bytes(b), was);
});
