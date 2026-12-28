// The ready-made automation merge-ready-prs: how it opens and is saved in Automations, and what its check lists. The
// check runs for real, with sh, against a stand-in gh that answers from files (its --jq by jq, so those are skipped
// where there's no jq).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open } from "../scripts/drive.mjs";
import { splitFront, fieldValue, normCheck } from "../mods/ws-automations/autofacts.js";

const FILE = "~/.herdr/workspaces/acme/automations/merge-ready-prs.md";
const starter = readFileSync(new URL("../mods/ws-automations/starters/merge-ready-prs.md", import.meta.url), "utf8");
const { entries, body } = splitFront(starter);
const check = normCheck(fieldValue(entries, "check"));

// --- the screen ---

test("It opens filled in with Off picked, and says that it starts off and why", async () => {
  const screen = await open("ws-automations");
  assert.match(screen.text, /merge-ready-prs\nEvery 30 minutes\nadd/);
  await screen.press("a-ready-merge-ready-prs");
  assert.ok(screen.has("starts off, because what it does can't be taken back"));
  assert.ok(screen.has("Every 30 minutes") && screen.has("2 h timeout") && screen.has("Merge them one after the other"));
  await screen.press("a-save");
  assert.match(screen.file(FILE), /^enabled: false$/m);
  assert.match(screen.file(FILE), /^timeout: 2h$/m);
  assert.equal(normCheck(fieldValue(splitFront(screen.file(FILE)).entries, "check")), check);
  assert.match(screen.text, /merge-ready-prs\nEvery 30 minutes\noff/);
  assert.ok(screen.has("It's off: only Run now and herdr-ws-run start it."));
  // Its check is allowed, so Run now works while it's off; nothing has started.
  assert.equal(screen.shared("workspaces.automation.allow").check, check);
  assert.equal(screen.shared("workspaces.automation.run") ?? null, null);
});

test("Run now starts it while it's off", async () => {
  const screen = await open("ws-automations");
  await screen.press("a-ready-merge-ready-prs");
  await screen.press("a-save");
  await screen.wait(1000);
  await screen.press("a-run");
  assert.equal(screen.shared("workspaces.automation.run")?.name, "merge-ready-prs");
  assert.match(screen.file(FILE), /^enabled: false$/m);
});

test("On is one press away, and the other ready-made ones still open with it", async () => {
  const screen = await open("ws-automations");
  await screen.press("a-ready-merge-ready-prs");
  await screen.press("a-on");
  assert.ok(!screen.has("starts off") && screen.has("can't be taken back. With On picked it starts by itself"));
  await screen.press("a-save");
  assert.doesNotMatch(screen.file(FILE), /^enabled:/m);

  const other = await open("ws-automations");
  await other.press("a-ready-morning-review");
  assert.ok(!other.has("starts off") && other.has("Nothing runs until you create it"));
  await other.press("a-off"); // its line is about the automation, not the chip
  assert.ok(!other.has("taken back"));
  await other.press("a-on");
  await other.press("a-save");
  assert.doesNotMatch(other.file(FILE.replace("merge-ready-prs", "morning-review")), /^enabled:/m);
});

test("For every workspace it's saved off everywhere", async () => {
  const screen = await open("ws-automations");
  await screen.press("a-ready-merge-ready-prs");
  await screen.press("a-scope-global");
  assert.ok(screen.has("starts off"));
  await screen.press("a-save");
  assert.match(screen.file("~/.herdr/automations/merge-ready-prs.md"), /^enabled: false$/m);
});

// --- the check ---

const jq = spawnSync("jq", ["--version"]).status === 0;
const needsJq = { skip: jq ? false : "no jq here for the stand-in gh" };
const AT = "2026-01-14T09:00:00Z";
const ran = (name, conclusion, startedAt = AT, status = "COMPLETED") => ({ __typename: "CheckRun", workflowName: "ci", name, status, conclusion, startedAt });
const pr = (number, more = {}) => ({
  number, title: `Change ${number}`, url: `https://github.com/acme/${more.repo ?? "api"}/pull/${number}`, headRefName: `feat/${number}`, headRefOid: `c${number}`.padEnd(40, "0"),
  baseRefName: "main", updatedAt: AT, isDraft: false, labels: [], mergeable: "MERGEABLE", reviewDecision: "", reviewRequests: [], reviews: [], statusCheckRollup: [ran("test", "SUCCESS")], ...more,
});
const line = (folder, n, title = `Change ${n}`) => `${folder} #${n} feat/${n} ${`c${n}`.padEnd(40, "0")} ${AT} ${title}`;

// A workspace of its own: repos { folder: what `gh pr list` answers there, or { fail: gh's words } }, "." for the root.
// checks: the buckets `gh pr checks` answers with, once it has left out the older runs.
function workspace(repos, { view = {}, cards = {}, checks = ["fail"] } = {}) {
  const home = mkdtempSync(join(tmpdir(), "merge-ready-")), root = join(home, "work"), bin = join(home, "bin"), gh = join(home, "gh");
  for (const d of [root, bin, gh, join(home, ".herdr/workspaces/acme/tasks")]) mkdirSync(d, { recursive: true });
  for (const [folder, answer] of Object.entries(repos)) {
    mkdirSync(join(root, folder, ".git"), { recursive: true });
    const key = folder === "." ? "work" : folder;
    if (answer.fail) writeFileSync(join(gh, `${key}.fail`), `${answer.fail}\n`);
    else (Array.isArray(answer[0]) ? answer : [answer]).forEach((list, i) => writeFileSync(join(gh, `${key}.${i + 1}.json`), JSON.stringify(list)));
  }
  writeFileSync(join(gh, "view.json"), JSON.stringify({ defaultBranchRef: { name: "main" }, viewerPermission: "WRITE", isArchived: false, ...view }));
  writeFileSync(join(gh, "checks.json"), JSON.stringify(checks.map((bucket) => ({ bucket }))));
  for (const [name, text] of Object.entries(cards)) writeFileSync(join(home, ".herdr/workspaces/acme/tasks", name), text);
  // gh pr list, in a repo's folder: its first answer, then the next one if there is one. gh repo view: view.json.
  writeFileSync(join(bin, "gh"), `#!/bin/sh
echo "$*" | head -n 1 >> "$GH_ANSWERS/calls"
key=$(basename "$PWD") filter= what="$1 $2"
while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter=$2; shift; done
if [ "$what" = "repo view" ]; then exec jq -r "$filter" "$GH_ANSWERS/view.json"; fi
if [ "$what" = "pr checks" ]; then exec jq -r "$filter" "$GH_ANSWERS/checks.json"; fi
[ -f "$GH_ANSWERS/$key.fail" ] && { cat "$GH_ANSWERS/$key.fail" >&2; exit 1; }
n=$(($(cat "$GH_ANSWERS/$key.n" 2>/dev/null || echo 0) + 1))
[ -f "$GH_ANSWERS/$key.$n.json" ] || n=$((n - 1))
echo "$n" > "$GH_ANSWERS/$key.n"
exec jq -r "$filter" "$GH_ANSWERS/$key.$n.json"
`);
  writeFileSync(join(bin, "sleep"), `#!/bin/sh\necho "sleep $1" >> "$GH_ANSWERS/calls"\n`);
  for (const f of ["gh", "sleep"]) chmodSync(join(bin, f), 0o755);
  return {
    look(path = `${bin}:${process.env.PATH}`) {
      const r = spawnSync("sh", ["-c", check], { cwd: root, encoding: "utf8", env: { HOME: home, PATH: path, HERDR_WORKSPACE_ID: "acme", GH_ANSWERS: gh } });
      return { code: r.status, err: r.stderr.trim(), lines: r.stdout.trim() ? r.stdout.trim().split("\n") : [] };
    },
    calls: () => (existsSync(join(gh, "calls")) ? readFileSync(join(gh, "calls"), "utf8") : ""),
  };
}

test("One line for each ready one: folder, number, branch, head, when it changed, title; the root and each repo in it", needsJq, () => {
  const w = workspace({ ".": [pr(4, { repo: "site" })], api: [pr(12), pr(9)], "my web": [pr(3, { repo: "web", title: "Tabs\tand\u202e turns" })] });
  const r = w.look();
  assert.deepEqual(r, { code: 0, err: "", lines: [line(".", 4), line("api", 9), line("api", 12), line("my web", 3, "Tabs and  turns")] });
  assert.match(w.calls(), /^pr list --author @me --state open /);
});

test("Nothing when none is ready: draft, held, conflicting, another branch, reviews and checks", needsJq, () => {
  const review = (login, state, submittedAt) => ({ author: { login }, state, submittedAt });
  const not = {
    draft: { isDraft: true }, held: { labels: [{ name: "Hold" }] }, conflicting: { mergeable: "CONFLICTING" }, "another branch": { baseRefName: "next" },
    "review required": { reviewDecision: "REVIEW_REQUIRED" }, "review asked for": { reviewRequests: [{ login: "dana" }] }, "changes requested": { reviewDecision: "CHANGES_REQUESTED" },
    "changes requested where no review is required": { reviews: [review("dana", "CHANGES_REQUESTED", "2026-01-13T09:00:00Z"), review("dana", "COMMENTED", AT)] },
    "failed check": { statusCheckRollup: [ran("test", "FAILURE")] }, "cancelled check": { statusCheckRollup: [ran("test", "CANCELLED")] },
    "running check": { statusCheckRollup: [ran("test", "SUCCESS"), ran("lint", "", "0001-01-01T00:00:00Z", "QUEUED")] },
    "running status": { statusCheckRollup: [{ __typename: "StatusContext", context: "deploy", state: "PENDING", startedAt: AT }] },
    "failed on a push, passed on the pull request": { statusCheckRollup: [ran("test", "FAILURE", "2026-01-13T09:00:00Z"), ran("test", "SUCCESS")] },
  };
  for (const [why, more] of Object.entries(not)) assert.deepEqual(workspace({ api: [pr(1, more)] }).look(), { code: 0, err: "", lines: [] }, why);
});

test("A settled review, a rerun that passed, skipped, neutral or no checks don't keep one out", needsJq, () => {
  const r = workspace({ api: [
    pr(1, { reviews: [{ author: { login: "dana" }, state: "CHANGES_REQUESTED", submittedAt: "2026-01-13T09:00:00Z" }, { author: { login: "dana" }, state: "APPROVED", submittedAt: AT }], reviewDecision: "APPROVED" }),
    pr(2, { statusCheckRollup: [ran("test", "FAILURE", "2026-01-13T09:00:00Z"), ran("test", "SUCCESS"), ran("docs", "SKIPPED"), ran("size", "NEUTRAL"), { __typename: "StatusContext", context: "deploy", state: "SUCCESS", startedAt: AT }] }), // gh pr checks: only the newest counts
    pr(3, { statusCheckRollup: [], labels: [{ name: "on-hold-not" }] }),
  ] }, { checks: ["pass", "skipping"] }).look();
  assert.deepEqual(r.lines, [line("api", 1), line("api", 2), line("api", 3)]);
});

test("Nothing in a repo you can't write to or that's archived; its own default branch counts", needsJq, () => {
  assert.deepEqual(workspace({ api: [pr(1)] }, { view: { viewerPermission: "READ" } }).look().lines, []);
  assert.deepEqual(workspace({ api: [pr(1)] }, { view: { isArchived: true } }).look().lines, []);
  const trunk = { view: { defaultBranchRef: { name: "trunk" } } };
  assert.deepEqual(workspace({ api: [pr(1), pr(2, { baseRefName: "trunk" })] }, trunk).look().lines, [line("api", 2)]);
});

test("One left with a card comes back only when it changed on GitHub", needsJq, () => {
  const card = (at, n = 1) => ({ "merge-api-1.md": `---\nid: merge-api-1\nstatus: review\n---\n\n## Merge\n\nLeft: https://github.com/acme/api/pull/${n} at ${at}\n` });
  assert.deepEqual(workspace({ api: [pr(1), pr(12)] }, { cards: card(AT) }).look().lines, [line("api", 12)]);
  assert.deepEqual(workspace({ api: [pr(1)] }, { cards: card("2026-01-14T08:59:59Z") }).look().lines, [line("api", 1)]);
  assert.deepEqual(workspace({ api: [pr(1)] }, { cards: card(AT, 12) }).look().lines, [line("api", 1)]);
});

test("Two folders of one repo list it once, and a conflict GitHub is still working out is asked for again", needsJq, () => {
  assert.deepEqual(workspace({ api: [pr(1)], copy: [pr(1)] }).look().lines, [line("api", 1)]);
  const later = workspace({ api: [[pr(1, { mergeable: "UNKNOWN" })], [pr(1)]] });
  assert.deepEqual(later.look().lines, [line("api", 1)]);
  assert.match(later.calls(), /sleep 3/);
  assert.deepEqual(workspace({ api: [pr(1, { mergeable: "UNKNOWN" })] }).look().lines, []);
});

test("A gh that's missing, signed out or offline is a failed check, not nothing ready", needsJq, () => {
  const out = workspace({ api: { fail: "To get started with GitHub CLI, please run:  gh auth login" } }).look();
  assert.deepEqual(out, { code: 1, err: "api: To get started with GitHub CLI, please run:  gh auth login", lines: [] });
  assert.equal(workspace({ api: { fail: "error connecting to api.github.com" } }).look().err, "api: error connecting to api.github.com");
  // No gh on the PATH: only what the check itself needs.
  const w = workspace({ api: [pr(1)] }), bare = mkdtempSync(join(tmpdir(), "no-gh-"));
  const sh = spawnSync("sh", ["-c", "command -v sh"], { encoding: "utf8" }).stdout.trim();
  const r = spawnSync(sh, ["-c", check], { cwd: bare, encoding: "utf8", env: { HOME: bare, PATH: bare } });
  assert.ok(w && r.status === 1);
  assert.match(r.stderr, /gh, GitHub's command line, isn't installed/);
});

test("A repo that isn't on GitHub is passed over, and one that can't be read doesn't hide the others", needsJq, () => {
  const none = { fail: "none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`" };
  assert.deepEqual(workspace({ notes: none }).look(), { code: 0, err: "", lines: [] });
  assert.deepEqual(workspace({ api: { fail: "HTTP 502" }, web: [pr(3, { repo: "web" })] }).look().lines, [line("web", 3)]);
});

// --- the prompt ---

test("The prompt names what it never does", () => {
  for (const words of ["Resolve a conflict", "`--admin`", "force-push", "rebase", "Merge a draft", "`hold` label", "someone else's", "another branch than the default one", "Mark one ready", "close one",
    "Comment, review or react on GitHub", "Tag, release, publish or deploy", "Remove the branch or the worktree", "Change another automation", "start no helpers"]) assert.ok(body.includes(words), words);
});

// Each of these keeps something from being merged that shouldn't be: a step that loses its command loses the guard.
test("Each step of the prompt has the command it goes by", () => {
  const step = (n) => body.split(`\n${n}. **`)[1]?.split(/\n(?:\d\. \*\*|###? )/)[0] ?? "";
  const holds = { 1: ["isDraft", "isInMergeQueue", "autoMergeRequest", "isResolved"], 2: ["title,body,comments,reviews", "reviewThreads"], 3: ["commits", "rev-list --count HEAD --not"],
    4: ["behind_by", "gh pr update-branch", ".parents[].sha"], 5: ["gh pr checks", "30 minutes"], 6: ["Steps 1, 2 and 3 once more", "behind_by", "BLOCKED", "--squash --match-head-commit", "viewerDefaultMergeMethod"], 7: ["queued"] };
  for (const [n, all] of Object.entries(holds)) for (const words of all) assert.ok(step(n).includes(words), `step ${n}: ${words}`);
  assert.match(body, /`Left: <the pull request's link> at <updatedAt>`/); // the form the check looks for
});
