// Who has a pull request's or a checkout's trouble in hand (handbook.js): one record, whoever takes it, and when it's over.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { Handbook, standing, prKey, gitKey, sameHand, recordOf, handFrom, prsKeyOf, oldHands, TAKE_WAIT, START_WAIT, LAUNCH_WAIT, prKeys } from "../mods/ws-switcher/handbook.js";

const io = {
  list: (d) => fs.promises.readdir(d), read: (f) => fs.promises.readFile(f, "utf8").catch(() => null),
  sh: (script, args) => new Promise((r) => execFile("sh", ["-c", script, "sh", ...args], { encoding: "utf8" }, (e, stdout) => r({ code: e ? e.code ?? 1 : 0, stdout }))),
};
const book = (t) => { const home = fs.mkdtempSync(path.join(os.tmpdir(), "handbook-")); t.after(() => fs.rmSync(home, { recursive: true, force: true })); return new Handbook(io, home); };
const KEY = "pr:github.com/acme/shop#12", NOW = 1_700_000_000_000;
const rec = (more) => ({ v: 1, key: KEY, kinds: ["checks"], ws: "acme", at: NOW, by: "window", state: "sent", agent: "codex", terminal: "t1", made: 5, since: NOW, ...more });
const s = (more) => [{ id: "t1", made: 5, live: true, state: "idle", shell: false, ...more }];

test("a key is the pull request, however its address is spelled, or the checkout", () => {
  assert.equal(prKey("https://GitHub.com/Acme/Shop/pull/12/files"), KEY);
  assert.equal(prKey("https://github.com/acme/shop/issues/12"), null);
  assert.equal(gitKey("/x/shop/"), "git:/x/shop");
});

test("a repo that was renamed: GitHub's name of it now first, then the remote's", () => {
  const was = { host: "github.com", repo: "Acme/Shop", number: 12 };
  assert.deepEqual([prKeys("https://github.com/acme/store/pull/12", was), prKeys("https://github.com/acme/shop/pull/12", was), prKeys(null, was)], [["pr:github.com/acme/store#12", KEY], [KEY], [KEY]]);
});
test("a record that a later version wrote is somebody's", async (t) => {
  const b = book(t);
  assert.ok((await b.take(rec(), () => false)).ok);
  const file = path.join(b.dir, fs.readdirSync(b.dir)[0]);
  fs.writeFileSync(file, `${JSON.stringify({ ...rec(), v: 2, more: "x" })}\n`);
  const r = await b.take(rec({ by: "phone" }), () => false);
  assert.deepEqual([r.ok, r.rec?.more], [false, "x"]);
});
test("a start that goes on for long is said to go on, and else ends", () => {
  const at = NOW - 20 * 60e3, one = rec({ state: "starting", terminal: undefined, made: undefined, at });
  assert.deepEqual([standing({ ...one, since: undefined }, [], NOW), standing({ ...one, since: at }, [], NOW), standing({ ...one, since: NOW - 60e3 }, [], NOW)], [null, null, "starting"]);
});

test("a record is a file by its key's sum, only for this account", async (t) => {
  const b = book(t);
  assert.deepEqual(await b.all(), []);
  assert.equal((await b.take(rec(), () => false)).ok, true);
  const file = path.join(b.dir, `${crypto.createHash("sha256").update(KEY).digest("hex").slice(0, 32)}.json`);
  assert.deepEqual(fs.readdirSync(b.dir), [path.basename(file)]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(b.dir).mode & 0o777, 0o700);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), rec());
});

test("of many at once one has it, also in place of one that's over, and the others hear whose it is", async (t) => {
  const b = book(t);
  for (let round = 0; round < 6; round++) {
    const mine = Array.from({ length: 10 }, (_, i) => rec({ at: NOW + round * 100 + i, by: i % 2 ? "phone" : "window", ...(i % 2 && { act: String(i) }) }));
    const over = (r) => r.at < NOW + round * 100, all = await Promise.all(mine.map((r) => b.take(r, over)));
    const won = all.filter((r) => r.ok), there = (await b.of(KEY)).rec;
    assert.equal(won.length, 1, `round ${round}`);
    assert.ok(sameHand(won[0].rec, there));
    assert.ok(all.filter((r) => !r.ok).every((r) => sameHand(r.rec, there)));
  }
  assert.equal(fs.readdirSync(b.dir).length, 1, "nothing is left of the others");
});

test("only the one who has it notes something on it or gives it back", async (t) => {
  const b = book(t), old = rec({ at: 1 }), now = rec();
  await b.take(now, () => false);
  assert.equal(await b.set(old, { worked: true }), null);
  assert.equal(await b.drop(old), true);
  assert.ok(await b.of(KEY));
  assert.equal((await b.set(now, { worked: true })).worked, true);
  await b.drop(now);
  assert.equal(await b.of(KEY), null);
});

test("a lock and a file that a program left behind keep nobody out for good", async (t) => {
  const b = book(t), sum = crypto.createHash("sha256").update(KEY).digest("hex").slice(0, 32), lock = path.join(b.dir, `${sum}.lock`);
  fs.mkdirSync(lock, { recursive: true });
  fs.utimesSync(lock, new Date(Date.now() - 180e3), new Date(Date.now() - 180e3));
  fs.writeFileSync(path.join(b.dir, `${sum}.json`), "{ half");
  assert.equal((await b.take(rec(), () => false)).ok, true);
});

test("a folder that can't be read is no word that nobody has it", async () => {
  const b = new Handbook({ ...io, list: async () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); } }, "/nowhere");
  await assert.rejects(b.take(rec(), () => true));
});

test("when it's over", () => {
  const at = (r, list, ms = 0) => standing(r, list, NOW + ms);
  assert.equal(at(rec(), s()), "told");
  assert.equal(at(rec(), s({ state: "working" }), TAKE_WAIT * 9), "works");
  assert.equal(at(rec(), s({ state: "blocked" }), TAKE_WAIT * 9), "asks");
  assert.equal(at(rec(), s(), TAKE_WAIT), null, "never at work in two minutes");
  assert.equal(at(rec({ worked: true }), s()), null, "it worked, and stopped");
  assert.equal(at(rec(), s({ live: false })), null);
  assert.equal(at(rec(), s({ shell: true })), null);
  assert.equal(at(rec(), []), null);
  assert.equal(at(rec(), s({ made: 6, state: "working" })), null, "another session with its number");
  assert.equal(at(rec({ made: undefined }), s({ made: NOW + 61e3, state: "working" })), null);
  assert.equal(at(rec(), null, TAKE_WAIT), "told", "the engine says nothing: as it's written");
  assert.equal(at(rec({ state: "failed" }), s({ state: "working" })), null);
  assert.equal(at(rec({ state: "waiting" }), s({ state: "working" }), TAKE_WAIT), "works");
  assert.equal(at(rec({ state: "waiting" }), s()), "waits");
  assert.equal(at(rec({ state: "waiting" }), s(), TAKE_WAIT), null, "nobody is there to tell it");
  const going = rec({ state: "starting", terminal: undefined, made: undefined, since: undefined });
  assert.equal(at(going, s(), LAUNCH_WAIT - 1), "starting");
  assert.equal(at(going, s(), LAUNCH_WAIT), null);
  const began = rec({ state: "handed", by: "phone" });
  assert.equal(at(began, s({ state: null })), "starting");
  assert.equal(at(began, s({ state: null }), START_WAIT), "asks");
  assert.equal(at(rec({ state: "handed" }), s({ state: null })), null);
});

test("the window's hands there and back, and those of a window from before", () => {
  const url = "https://github.com/acme/shop/pull/12", prs = { "/w/a.md": { url, number: 12 } };
  const h = { key: "/w/a.md", number: 12, ws: "acme", taskId: "A-1", state: "sent", agent: "codex", terminal: "t1", tab: "tb1", at: NOW, since: NOW };
  const r = recordOf(h, url, ["conflicts", "checks"]);
  assert.deepEqual(r.kinds, ["checks", "conflicts"]);
  const { by, ...back } = handFrom(r, prsKeyOf(r, prs));
  assert.deepEqual(back, h);
  const theirs = rec({ by: "phone", number: 12, card: "A-1", win: undefined });
  assert.equal(prsKeyOf(theirs, prs), "/w/a.md");
  assert.equal(handFrom(theirs, "/w/a.md").taskId, "A-1");
  assert.deepEqual(oldHands({ "/w/a.md@12": h, "/w/b.md@3": { ...h, key: "/w/b.md" } }, prs).map((x) => x.key), [KEY]);
});
