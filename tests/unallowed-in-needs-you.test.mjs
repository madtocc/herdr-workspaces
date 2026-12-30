// A check or a script nobody allowed is a row in the bell and in Needs you as soon as Herdr has asked about it, not only
// once a start was missed for it; coming due makes no second row, and doesn't ring a phone again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { buildItems } from "../mods/ws-switcher/notif.js";
import { bellSections } from "../mods/ws-switcher/inboxfacts.js";

const now = new Date("2026-12-28T10:00:00").getTime(), MIN = 60e3;
const defs = [{ id: "acme", name: "Acme", root: "/w/acme" }, { id: "blog", name: "Blog", root: "/w/blog" }];
const nightly = { name: "nightly", check: "test -f x", checkAllowed: false, scriptAllowed: true, allowed: false, enabled: true, askedAt: now - 5 * MIN };
const wait = (more) => ({ id: "r1", ws: "acme", name: "nightly", status: "waiting", at: now - MIN, cmd: "test -f x", ...more });
const rows = ({ list = { acme: [nightly] }, runs = [], dismissed = {} } = {}) => bellSections(buildItems({ defs, runs, automations: list, store: { dismissed }, now }), { runs }).allow;

test("it's a row before it has ever been due, since it was asked about, and says what it would allow", () => {
  const [row, ...rest] = rows();
  assert.equal(rest.length, 0);
  assert.deepEqual([row.workspace, row.name, row.part, row.at, row.detail], ["acme", "nightly", "check", now - 5 * MIN, "test -f x · waiting for approval"]);
  assert.equal(row.bell.title, "Allow nightly's check?");
  assert.deepEqual(row.bell.allow, { ws: "acme", name: "nightly", part: "check", text: "test -f x", shell: null, folder: "/w/acme" });
  assert.deepEqual(row.bell.target, { kind: "automation", ws: "acme", name: "nightly" });
  const [script] = rows({ list: { acme: [{ name: "tidy", run: "shell", body: "echo hi", scriptAllowed: false, checkAllowed: true, allowed: false, enabled: true, askedAt: now }] } });
  assert.deepEqual([script.part, script.bell.allow.text, script.bell.allow.shell], ["script", "echo hi", "bash"]);
});

test("one row, whether it came due or not, and also when a start was skipped after that", () => {
  assert.deepEqual(rows({ runs: [wait()] }).map((x) => x.key), ["run:r1"]);
  assert.equal(rows({ runs: [wait(), { id: "r2", ws: "acme", name: "nightly", status: "skipped", at: now }] }).length, 1);
  assert.equal(rows({ runs: [{ id: "r0", ws: "acme", name: "nightly", status: "quiet", at: now - MIN }] }).length, 1, "a line that was changed since it last ran");
});

test("no row while it's allowed, off, or was first seen a moment ago", () => {
  for (const more of [{ allowed: true }, { enabled: false }, { askedAt: null }, { askedAt: undefined }]) assert.equal(rows({ list: { acme: [{ ...nightly, ...more }] } }).length, 0, JSON.stringify(more));
});

test("closed in the bell it stays away until it comes due, and closed then it stays away too", () => {
  const [{ key }] = rows();
  assert.equal(rows({ dismissed: { [key]: now } }).length, 0);
  assert.equal(rows({ dismissed: { [key]: now }, runs: [wait()] }).length, 1);
  assert.equal(rows({ dismissed: { [key]: now, "run:r1": now }, runs: [wait()] }).length, 0);
  assert.equal(rows({ dismissed: { "run:r1": now }, runs: [wait()] }).length, 0, "its earlier row doesn't take its place");
});

test("one of every workspace is one row, for every workspace, also once it came due in one of them", () => {
  const all = { ...nightly, scope: "global" }, list = { acme: [all], blog: [all] };
  const [row, ...rest] = rows({ list });
  assert.deepEqual([rest.length, row.workspace, row.global, row.bell.place, row.bell.allow.ws], [0, null, true, "Every workspace · Automations", "*"]);
  assert.equal(rows({ list, runs: [wait({ ws: "blog" })] }).length, 1);
  // One of the same name in a workspace is another automation.
  assert.equal(rows({ list: { acme: [nightly], blog: [all] } }).length, 2);
});

// The switcher reads the file, asks after its 5 seconds, and the lists have the row. Its first start is on the 1st of a month.
const FILE = "~/.herdr/workspaces/acme/automations/monthly.md";
const state = (check = "test -f x") => ({ keep: true, now, files: { [FILE]: `---\nwhen: "0 9 1 * *"\ncheck: ${check}\n---\nDo it.\n` } });
const go = async (s, n = 6) => { for (let i = 0; i < n; i++) await s.wait(3000); };
const it = (s) => s.shared("workspaces.automations")?.acme?.find((a) => a.name === "monthly");

test("the switcher counts one that's added, once it has asked about it, until it's allowed", async () => {
  const s = await open("ws-switcher", { state: state() }), needs = () => s.shared("workspaces.notifications.badge")?.needs ?? 0;
  await go(s);
  assert.ok(it(s).askedAt > now, `asked at ${it(s).askedAt}`);
  assert.equal((s.shared("workspaces.automation.runs") ?? []).filter((r) => r.name === "monthly").length, 0, "it was never due");
  const before = needs();
  s.host.sharedKeys.set("workspaces.automation.allow", { workspace: "acme", name: "monthly", check: "test -f x", at: it(s).askedAt + 13000 });
  await go(s, 3);
  assert.deepEqual([it(s).allowed, it(s).askedAt, needs()], [true, null, before - 1]);
});

for (const [mod, title, show] of [["ws-notifications", "Allow monthly's check?", /^n-row-allow:acme\/monthly:\d+-show$/], ["ws-inbox", "monthly", /^inbox-allow-allow:acme\/monthly:\d+-show$/]]) {
  test(`in ${mod === "ws-inbox" ? "Needs you" : "the bell"} its row opens, and Allow asks for exactly that line`, async () => {
    const s = await open(mod, { state: state() });
    await go(s);
    assert.ok(s.has(title), s.text);
    const id = s.controls.map((c) => c.id).find((x) => show.test(x));
    assert.ok(id, s.controls.map((c) => c.id).join(" "));
    await s.press(id);
    await s.wait(1000);
    assert.ok(s.has("test -f x") && s.has("Runs in"), s.text);
    await s.press(id.replace(/-show$/, "-allow"));
    await go(s, 2);
    assert.equal(it(s).allowed, true, JSON.stringify(it(s)));
    assert.ok(!s.has(title), s.text);
  });
}
