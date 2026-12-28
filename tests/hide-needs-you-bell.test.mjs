// What's put away in Needs you, in the bell and the switcher: a check to allow and a pull request leave the
// bell's list and its number, a card that leaves Review is noted with no Needs you open, and deleting a
// workspace forgets what was hidden in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import * as P from "../mods/ws-switcher/putawayfacts.js";
import { buildItems } from "../mods/ws-switcher/notif.js";

const LOG = "~/.herdr/needs-you.jsonl";
const now = new Date("2026-12-28T10:00:00").getTime();
const PR = "~/.herdr/workspaces/acme/tasks/zz.md";
const published = {
  "workspaces.automation.runs": [{ id: "r1", ws: "acme", name: "weekly", status: "waiting", at: now }],
  "workspaces.automations": { acme: [{ name: "weekly", check: "test -f x", allowed: false }] },
  "workspaces.prs": { [PR]: { ws: "acme", taskId: "ACM-9", number: 7, label: "Checks failing" } },
};
const rows = buildItems({ defs: [{ id: "acme", name: "Acme" }], runs: published["workspaces.automation.runs"], automations: published["workspaces.automations"], prs: published["workspaces.prs"], now });
const logged = (how) => rows.map((it) => P.bellThing(it)).filter(Boolean).map((t) => JSON.stringify({ act: "put", ws: t.ws, key: t.key, how, at: now, section: t.section, title: "x", sign: t.sign, ...(t.file ? { file: t.file } : {}) })).join("\n") + "\n";

test("the bell's list and number leave out a check and a pull request that are put away, and have them back", async () => {
  const bell = await open("ws-notifications", { state: { keep: true, now, shared: published } });
  assert.match(bell.text, /Allow weekly's check\?/);
  assert.match(bell.text, /ACM-9: checks failing/);
  const away = await open("ws-notifications", { state: { keep: true, now, shared: published, files: { [LOG]: logged("later") } } });
  assert.ok(!away.has("Allow weekly's check?") && !away.has("ACM-9: checks failing"), away.text);
  assert.match(away.text, /Codex needs you/);
  const changed = await open("ws-notifications", { state: { keep: true, now, files: { [LOG]: logged("later") }, shared: { ...published, "workspaces.prs": { [PR]: { ws: "acme", taskId: "ACM-9", number: 7, label: "Conflicts" } } } } });
  assert.ok(changed.has("ACM-9: conflicts with its base") && !changed.has("Allow weekly's check?"), changed.text);
});

test("a row put away while the list is open goes within a second or two", async () => {
  const bell = await open("ws-notifications", { state: { keep: true, now, shared: published, files: { [LOG]: "" } } });
  assert.match(bell.text, /Allow weekly's check\?/);
  bell.host.files.write(bell.host.full(LOG), logged("later"));
  await bell.wait(1500);
  assert.ok(!bell.has("Allow weekly's check?"), bell.text);
});

test("the switcher's badge counts without what's put away, a moment after it's written", async () => {
  // A check due at 09:00 that nobody allowed: the runner leaves it waiting, which is a row to allow.
  const due = new Date("2026-12-28T08:59:50").getTime(), auto = { "~/.herdr/workspaces/acme/automations/nightly.md": '---\nwhen: "daily 09:00"\ncheck: test -f x\n---\nDo it.\n' };
  const s = await open("ws-switcher", { state: { keep: true, now: due, files: auto } });
  const needs = () => s.shared("workspaces.notifications.badge").needs;
  for (let i = 0; i < 8; i++) await s.wait(5000);
  const before = needs();
  const [run] = s.shared("workspaces.automation.runs");
  assert.equal(run.status, "waiting");
  const t = await open("ws-switcher", { state: { keep: true, now: due, files: { ...auto, [LOG]: `${JSON.stringify({ act: "put", ws: "acme", key: "allow:nightly:check", how: "later", at: due, section: "allow", sign: { t: P.hashOf("test -f x") } })}\n` } } });
  for (let i = 0; i < 8; i++) await t.wait(5000);
  assert.equal(t.shared("workspaces.automation.runs")[0].status, "waiting");
  assert.equal(t.shared("workspaces.notifications.badge").needs, before - 1);
});

test("the switcher notes a card that left Review while no Needs you is open", async () => {
  const card = "~/.herdr/workspaces/acme/tasks/zz-card.md";
  const put = JSON.stringify({ act: "put", ws: "acme", key: "card:acme/ZZ-1", how: "later", at: now, section: "review", title: "x", sign: { s: [], f: [] }, file: card });
  const s = await open("ws-switcher", { state: { keep: true, now, files: { [LOG]: `${put}\n`, [card]: "---\nid: ZZ-1\nstatus: doing\n---\n" } } });
  for (let i = 0; i < 4; i++) await s.wait(3000);
  const st = P.parseLog(s.file(LOG));
  assert.deepEqual([st.broken, st.marks], [false, {}], s.file(LOG));
  assert.match(s.file(LOG), /"act":"over".*"why":"left"/);
});

test("deleting a workspace forgets what was hidden in it, and nothing else", async () => {
  const lines = [{ act: "archive-ws", ws: "blog", at: now }, { act: "archive-ws", ws: "acme", at: now }].map((l) => JSON.stringify(l)).join("\n");
  const home = (await open("ws-notes")).host.full("~");
  const blog = { id: "blog", name: "Blog", dir: `${home}/.herdr/workspaces/blog`, root: `${home}/work/blog`, folders: [] };
  const s = await open("ws-switcher", { props: { dialog: "delete", id: "blog" }, state: { keep: true, now, shared: { "workspaces.defs": [blog] }, files: { [LOG]: `${lines}\n` } } });
  await s.press("ws-delete-yes");
  await s.wait(2000);
  assert.deepEqual(Object.keys(P.parseLog(s.file(LOG)).archived), ["acme"]);
});

test("a workspace made anew under an old name has nothing of it hidden", async () => {
  const lines = [{ act: "archive-ws", ws: "shop", at: now }, { act: "archive-ws", ws: "acme", at: now }].map((l) => JSON.stringify(l)).join("\n");
  const s = await open("ws-switcher", { state: { keep: true, now, pickFolder: "~/work/shop", files: { [LOG]: `${lines}\n`, "~/work/shop/": null } } });
  s.host.sharedKeys.set("workspaces.create", now);
  for (let i = 0; i < 3; i++) await s.wait(2000);
  assert.ok(s.file("~/.herdr/workspaces/shop/workspace.jsonc"), "the workspace was made");
  assert.deepEqual(Object.keys(P.parseLog(s.file(LOG)).archived), ["acme"]);
});
