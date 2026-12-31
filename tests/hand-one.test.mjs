// Hand to agent in Herdr's window: a Worktrees row and the bell's and Needs you's row keep one record of who has it
// (handbook.js), and one that a phone handed over is refused here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { open } from "../scripts/drive.mjs";

const HOME = "/home/sam", KEY = "pr:github.com/acme/api#12", TREE = `${HOME}/work/acme/api.wt/totals`;
const fileOf = (key) => `~/.herdr/hands/${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`;
const pr = { number: 12, title: "fix: totals", url: "https://github.com/acme/api/pull/12", headRefName: "fix/totals", headRefOid: "", author: { login: "sam" }, state: "OPEN", isDraft: false, mergeable: "CONFLICTING", reviewDecision: "", statusCheckRollup: [], reviews: [], comments: [], baseRefName: "main" };
const github = { user: "sam", repos: { "acme/api": { prs: [pr] }, "acme/web": { prs: [] }, "blog/site": { prs: [] } } };
const starts = { "herdr-app do space.new": '{"terminal":"t9","tab":"tab9"}', "herdr-app do tab.new": '{"terminal":"t9","tab":"tab9"}' };
const record = (s, key = KEY) => { const t = s.host.files.read(fileOf(key).replace("~", HOME)); return t ? JSON.parse(t) : null; };
const begun = (s) => s.asked("exec", /herdr-app do (space|tab)\.new/).length;
const NOW = 1768395600000; // near the demo's clock; a hand on its way counts for a quarter of an hour
const phones = (more) => ({ v: 1, key: KEY, kinds: ["checks"], ws: "acme", at: NOW, by: "phone", state: "starting", agent: "Codex", number: 12, act: "0123456789abcdef", ...more });

test("a Worktrees row starts one agent, and the record says who has the pull request", async () => {
  const s = await open("ws-worktrees", { state: { keep: true, programs: starts, github } });
  await s.press("hp-~/work/acme/api.wt/totals");
  assert.equal(begun(s), 1);
  const r = record(s);
  assert.deepEqual([r.kinds, r.ws, r.by, r.agent, r.terminal, r.number], [["conflicts", "behind"], "acme", "window", "claude", "t9", 12]);
});

test("one that a phone handed over is refused on a Worktrees row, by the pull request or by the checkout", async () => {
  for (const key of [KEY, `git:${TREE}`]) {
    const s = await open("ws-worktrees", { state: { keep: true, programs: starts, github, files: { [fileOf(key)]: JSON.stringify({ ...phones({ key }), at: Date.now() * 2 }) } } });
    await s.press("hp-~/work/acme/api.wt/totals");
    assert.equal(begun(s), 0, key);
    assert.match(s.text, /Already handed from a phone: Codex is starting/);
    assert.equal(record(s, key).by, "phone");
  }
});

test("a start that fails gives the record back", async () => {
  const s = await open("ws-worktrees", { state: { keep: true, programs: { "herdr-app do space.new": { code: 1, stderr: "no" }, "herdr-app do tab.new": { code: 1, stderr: "no" } }, github } });
  await s.press("hp-~/work/acme/api.wt/totals");
  assert.equal(record(s), null);
});

const HANDS = "workspaces.prs.hands";
test("the bell's row: a phone's hand is drawn as its own, and a press of its own takes the record", async () => {
  const theirs = await open("ws-inbox", { state: { keep: true, programs: starts, github, files: { [fileOf(KEY)]: JSON.stringify({ ...phones(), at: Date.now() * 2 }) } } });
  for (let i = 0; i < 4; i++) await theirs.wait(3000);
  const h = Object.values(theirs.shared(HANDS) ?? {})[0];
  assert.deepEqual([h?.agent, h?.state, h?.theirs], ["Codex", "starting", true]);
  assert.match(theirs.text, /Starting Codex in its worktree/);

  const s = await open("ws-inbox", { state: { keep: true, programs: starts, github } });
  for (let i = 0; i < 3; i++) await s.wait(3000);
  await s.press("inbox-prs-prn:~/.herdr/workspaces/acme/tasks/acm-3.md:Conflicts:12-hand");
  for (let i = 0; i < 3; i++) await s.wait(1000);
  assert.equal(begun(s), 1);
  const r = record(s);
  assert.deepEqual([r.kinds, r.by, r.state, r.terminal, r.card], [["conflicts"], "window", "starting", "t9", "ACM-3"]);
});

test("the bell's row: a phone that took it in the same moment keeps it, and nothing starts", async () => {
  const s = await open("ws-inbox", { state: { keep: true, programs: starts, github } });
  for (let i = 0; i < 3; i++) await s.wait(3000);
  s.host.files.write(fileOf(KEY).replace("~", HOME), JSON.stringify({ ...phones(), at: Date.now() * 2 }));
  await s.press("inbox-prs-prn:~/.herdr/workspaces/acme/tasks/acm-3.md:Conflicts:12-hand");
  for (let i = 0; i < 3; i++) await s.wait(1000);
  assert.equal(begun(s), 0);
  assert.equal(record(s).by, "phone");
});

test("what a window from before kept is moved over, once", async () => {
  const card = `${HOME}/.herdr/workspaces/acme/tasks/acm-3.md`;
  const old = { [`${card}@12`]: { key: card, number: 12, ws: "acme", taskId: "ACM-3", state: "waiting", agent: "claude", terminal: "t1", tab: "tab1", at: NOW } };
  const s = await open("ws-inbox", { state: { keep: true, programs: starts, github, shared: { "workspaces.prs": { [card]: { number: 12, url: pr.url, label: "Conflicts", ws: "acme", taskId: "ACM-3" } } }, files: { "~/.herdr/runner/prhands.json": JSON.stringify(old) } } });
  for (let i = 0; i < 3; i++) await s.wait(1000);
  assert.equal(s.host.files.read(`${HOME}/.herdr/runner/prhands.json`), "{}");
  assert.equal(s.shared("workspaces.hands"), 1);
  assert.deepEqual([record(s)?.agent, record(s)?.terminal, record(s)?.win.key], ["claude", "t1", card]);
});

test("a refused Pull in Changes: one agent starts, and whoever has the checkout already keeps it", async () => {
  const { demo } = await import("../scripts/drive/demo.mjs"), key = `git:${HOME}/work/acme/api`;
  const pulled = async (files = {}) => {
    const api = demo().repos["~/work/acme/api"];
    api.commits.push({ id: "x1", after: "a4", subject: "chore: node 20", days: 0.4, files: { ".nvmrc": "20\n" } });
    api.branches.main = "x1";
    const s = await open("ws-changes", { state: { keep: true, programs: starts, files, repos: { "~/work/acme/api": api } } });
    await s.press("ch-repo-~/work/acme/api");
    await s.press("pull");
    await s.press("hand-pull");
    await s.wait(1000);
    return s;
  };
  const mine = await pulled();
  assert.equal(begun(mine), 1);
  assert.deepEqual([record(mine, key)?.kinds, record(mine, key)?.terminal], [["pull"], "t9"]);
  const theirs = await pulled({ [fileOf(key)]: JSON.stringify({ ...phones({ key, kinds: ["pull"] }), at: Date.now() * 2 }) });
  assert.equal(begun(theirs), 0);
  assert.match(theirs.text, /Already handed from a phone: Codex is starting/);
  assert.equal(record(theirs, key).by, "phone");
});
