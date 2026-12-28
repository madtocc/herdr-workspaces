// Putting things away on the Needs you screen: Put away and its menu, Hidden, Bring back, and what shows when
// the log can't be read or written. The rules themselves are in hide-needs-you.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import * as P from "../mods/ws-inbox/putawayfacts.js";

const LOG = "~/.herdr/needs-you.jsonl";
const NOW = new Date("2026-12-28T10:00:00").getTime();
const CARD = "~/.herdr/workspaces/acme/tasks/acm-3.md";
const SPEC_FILE = "~/.herdr/workspaces/acme/specs/filter-search-by-date/spec.md";

// Acme and Blog, with a row of each kind that can be put away (and a run whose check failed), no switcher
// beside the screen: what it asks of the switcher stays in the queue.
const shared = (more = {}) => ({
  "workspaces.screen": { screen: "inbox" }, "workspaces.switcher.alive": { at: NOW },
  "workspaces.settings": { experimental: { specs: true }, features: {} },
  "workspaces.defs": [{ id: "acme", name: "Acme", color: "ansi4", specs: true }, { id: "blog", name: "Blog", color: "ansi5" }],
  "workspaces.automation.runs": [
    { id: "r1", ws: "acme", name: "weekly-report", status: "waiting", at: NOW - 3600e3 },
    { id: "r2", ws: "blog", name: "nightly", status: "failed", check: "test -f y", what: "exit 1", at: NOW - 3600e3 },
  ],
  "workspaces.automations": { acme: [{ name: "weekly-report", check: "test -f x", allowed: false }], blog: [{ name: "nightly", check: "test -f y", allowed: true }] },
  "workspaces.prs": { [CARD]: { ws: "acme", taskId: "ACM-3", number: 12, label: "Checks failing", url: "https://github.com/acme/api/pull/12", tip: "#12 Round totals" } },
  ...more,
});
const logged = (...lines) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
const putLine = (ws, key, section, more = {}) => ({ act: "put", ws, key, how: "later", at: NOW, section, title: "x", sign: { s: [], f: [] }, ...more });
// What a Not now on ACM-3 keeps: its one step, as it is now.
const CARD_SIGN = { s: [P.hashOf("Open an invoice of 3 × 0.10 and read its total")], f: [] };
const SPEC = "spec:acme/filter-search-by-date", SPEC_ROW = `inbox-specs-${SPEC}`;
const CARD_ROW = "inbox-review-card:acme/ACM-3", BLOG_ROW = "inbox-review-card:blog/BLO-4";
const AGENT_ROW = "inbox-blocked-agent:t3:tab3:blocked", RUN_ROW = "inbox-blocked-run:r2";
const ALLOW_ROW = "inbox-allow-run:r1", PR_ROW = `inbox-prs-prn:${CARD}:Checks failing:12`;
const HIDDEN_SPEC = `inbox-hidden:specs:${SPEC}`, HIDDEN_CARD = "inbox-hidden:review:card:acme/ACM-3";

// The screen, Everywhere, after what it reads and the 500 ms a row that moved can't be pressed for.
async function inbox({ files = {}, more = {}, programs = {}, scope = "all" } = {}) {
  const s = await open("ws-inbox", { alone: true, props: { screen: true }, state: { keep: true, now: NOW, shared: shared(more), files, programs } });
  await s.wait(1000);
  await s.press(`inbox-scope-${scope}`);
  await s.wait(600);
  return s;
}
const ids = (s) => s.controls.map((c) => c.id);
const log = (s) => P.parseLog(s.file(LOG));
const total = (s) => Number(/(\d+) waiting/.exec(s.text)?.[1] ?? 0);
const count = (s, heading) => Number(new RegExp(`${heading}\\s+(\\d+)`).exec(s.text)?.[1]);
// The menu of a row, opened as a right-click opens it, and one of its choices.
async function choose(s, row, choice) {
  await s.right(row);
  await s.press(`inbox-away-${choice}`);
  await s.wait(600);
}
// What a mod's element does with the pointer over it, which drive can't do with a step.
async function hover(s, id, on = true) {
  const all = s.views().flatMap((v) => s.host.controls(v));
  const el = all.find((c) => c.id === id)?.el;
  assert.ok(el, `no ${id}`);
  await s.step("hover", () => s.host.brief(s.views()[0], "event", "on_hover", (cx) => el.on_.on_hover(on, cx)));
}
// Herdr's Esc on a screen: the overlay.close action, from the screen's own element.
async function esc(s) {
  const view = s.views()[0];
  await s.step("esc", () => s.host.action(view, view.tree, "overlay.close"));
}

test("Put away shows on the row under the pointer, and on a row whose menu is open; no row has it at rest", async () => {
  const s = await inbox();
  assert.deepEqual(ids(s).filter((i) => i.endsWith("-away")), []);
  await hover(s, SPEC_ROW);
  assert.deepEqual(ids(s).filter((i) => i.endsWith("-away")), [`${SPEC_ROW}-away`]);
  await s.press(`${SPEC_ROW}-away`);
  assert.ok(ids(s).includes("inbox-away-later"));
  await hover(s, SPEC_ROW, false);
  assert.ok(ids(s).includes(`${SPEC_ROW}-away`), "it stays while its menu is open");
  await s.press(`${SPEC_ROW}-away`);
  assert.ok(!ids(s).includes("inbox-away-later"), "a second press closes the menu");
});

test("the menu's words are the drawing's, with the row's workspace and how much waits there", async () => {
  const s = await inbox();
  await s.right(SPEC_ROW);
  for (const words of ["Shows again when something about it changes", "Stays away until you bring it back", "Specs, decisions and cards of Acme", "Not now, all 2", "What's new there still shows", "Archive Acme", "Hides what comes later too"]) assert.ok(s.has(words), words);
});

test("a spec, a card, a check and a pull request can each be put away with Not now and Archive; the row goes and its count drops", async () => {
  const s = await inbox();
  const rows = [[SPEC_ROW, "later", "SPECS & DECISIONS WAITING FOR YOU"], [CARD_ROW, "archive", "CARDS IN REVIEW TO TRY"], [ALLOW_ROW, "later", "CHECKS & SCRIPTS TO ALLOW"], [PR_ROW, "archive", "PULL REQUESTS NEEDING ATTENTION"]];
  let waiting = total(s);
  for (const [row, how, heading] of rows) {
    const before = count(s, heading);
    await choose(s, row, how);
    assert.ok(!ids(s).includes(row), `${row} is gone`);
    assert.equal(count(s, heading), before - 1, heading);
    assert.equal(total(s), --waiting);
  }
  assert.ok(s.has("Hidden 4"), s.text);
  assert.deepEqual(Object.values(log(s).marks).map((m) => [m.section, m.how]).sort(), [["allow", "later"], ["prs", "archive"], ["review", "archive"], ["specs", "later"]]);
  assert.equal(s.asked("write").length, 0, "no card, spec or decision is written");
});

test("an agent's question and a run have Not now alone: the bell's own dismiss, gone at once", async () => {
  const s = await inbox();
  await s.right(AGENT_ROW);
  assert.ok(s.has("Shows again when it asks something new") && !ids(s).includes("inbox-away-archive"), s.text);
  await s.press("inbox-away-later");
  assert.ok(!ids(s).includes(AGENT_ROW), s.text);
  await s.wait(600);
  await s.right(RUN_ROW);
  assert.ok(s.has("Shows again when another run fails"), s.text);
  await s.press("inbox-away-later");
  assert.ok(!ids(s).includes(RUN_ROW));
  assert.deepEqual(s.shared("workspaces.notifications.act").map((a) => [a.action, a.item]).slice(-2), [["dismiss", "agent:t3:tab3:blocked"], ["dismiss", "run:r2"]]);
  assert.equal(s.file(LOG), null, "neither is written into the log");
});

test("with the switcher away, an agent's Not now says what a row says then, and nothing is asked", async () => {
  const s = await inbox({ more: { "workspaces.switcher.alive": { at: NOW - 60e3 } } });
  await choose(s, AGENT_ROW, "later");
  assert.ok(ids(s).includes(AGENT_ROW) && s.has("Show the sidebar to do this"), s.text);
  assert.equal(s.shared("workspaces.notifications.act"), null);
});

test("an always-on agent's finding has no Put away and no menu", async () => {
  const finding = { key: "f1", ws: "acme", agent: "watch", agentName: "Watch", findingId: "F1", title: "A finding", reason: "r", next: "n", at: NOW };
  const s = await inbox({ more: { "workspaces.always": { ws: { acme: { agents: [{ items: [finding] }] } }, at: NOW } } });
  const row = ids(s).find((i) => i.startsWith("inbox-agents-"));
  assert.ok(row, s.text);
  await hover(s, row);
  assert.ok(!ids(s).includes(`${row}-away`), s.text);
  await s.right(row).catch(() => {});
  assert.ok(!ids(s).includes("inbox-away-later"));
});

test("Not now on a workspace hides what waits there; its check and pull request stay", async () => {
  const s = await inbox();
  await choose(s, CARD_ROW, "ws-later");
  assert.ok(!ids(s).includes(SPEC_ROW) && !ids(s).includes(CARD_ROW));
  assert.ok(ids(s).includes(ALLOW_ROW) && ids(s).includes(PR_ROW) && ids(s).includes(BLOG_ROW));
  assert.ok(s.has("Hidden 2"), s.text);
  assert.deepEqual(log(s).archived, {});
});

test("Archive on a workspace hides what comes later too; its other rows stay and offer no more for the workspace", async () => {
  const s = await inbox();
  await choose(s, SPEC_ROW, "ws-archive");
  assert.ok(!ids(s).includes(SPEC_ROW) && !ids(s).includes(CARD_ROW) && ids(s).includes(ALLOW_ROW));
  assert.deepEqual(Object.keys(log(s).archived), ["acme"]);
  await s.right(ALLOW_ROW);
  assert.ok(ids(s).includes("inbox-away-archive"));
  assert.ok(!ids(s).includes("inbox-away-ws-later") && !ids(s).includes("inbox-away-ws-archive") && !s.has("Specs, decisions and cards of"), s.text);
});

test("Hidden is folded with its count; opened it lists archived workspaces first, then things with how and when", async () => {
  const s = await inbox({ files: { [LOG]: logged(
    { act: "archive-ws", ws: "blog", at: NOW - 86400e3 },
    putLine("acme", SPEC, "specs", { sign: { r: "proposed" }, at: NOW - 16 * 86400e3 }),
    putLine("acme", "card:acme/ACM-3", "review", { how: "archive", sign: { s: [], f: [] } }),
  ) } });
  assert.ok(s.has("Hidden 3") && !ids(s).some((i) => i.startsWith("inbox-hidden:") || i.startsWith("inbox-hidden-ws")), s.text);
  await s.press("inbox-hidden");
  assert.match(s.text, /Hidden\s+3\n.*All of Blog\n1 waiting · Archived · yesterday\s+Bring back/s);
  assert.match(s.text, /Acme · Board · Review · Archived · today/);
  assert.match(s.text, /Acme · Specs · Not now · 12 Dec/);
  assert.ok(ids(s).indexOf("inbox-hidden-ws:blog") < ids(s).indexOf(HIDDEN_CARD));
  assert.ok(!s.has("A faster front page"), "folded");
  await s.press("inbox-hidden-ws:blog");
  assert.ok(s.has("A faster front page"), s.text);
  assert.ok(!ids(s).some((i) => i.startsWith("inbox-hidden-in:") && i.endsWith("-back")), "no Bring back inside it");
  await s.wait(600);
  await s.press(HIDDEN_SPEC);
  assert.deepEqual(s.shared("workspaces.notifications.act").at(-1).target.specs, { workspace: "acme", spec: "acme/filter-search-by-date" }, "a click goes where its row would");
});

test("This workspace's Hidden lists only its own, and Bring back puts a thing and a workspace under their headings at once", async () => {
  const s = await inbox({ scope: "here", more: { "workspaces.active": "acme" }, files: { [LOG]: logged(
    { act: "archive-ws", ws: "blog", at: NOW },
    putLine("acme", "card:acme/ACM-3", "review", { sign: CARD_SIGN }),
  ) } });
  assert.ok(s.has("Hidden 1"), s.text);
  await s.press("inbox-hidden");
  assert.ok(!ids(s).includes("inbox-hidden-ws:blog"));
  await s.wait(600);
  await s.press(`${HIDDEN_CARD}-back`);
  assert.ok(ids(s).includes(CARD_ROW) && !s.has("Hidden"), s.text);
  await s.wait(600);
  await s.press("inbox-scope-all");
  await s.press("inbox-hidden");
  await s.wait(600);
  await s.press("inbox-hidden-ws:blog-back");
  assert.ok(ids(s).includes(BLOG_ROW), s.text);
  assert.deepEqual(log(s).archived, {});
});

test("an archived workspace with nothing waiting still shows, so it can be brought back", async () => {
  const s = await inbox({ files: { [LOG]: logged({ act: "archive-ws", ws: "gone", at: NOW }) } });
  assert.ok(s.has("Hidden 0"), s.text);
  await s.press("inbox-hidden");
  assert.ok(s.has("Nothing waiting · Archived · today") && ids(s).includes("inbox-hidden-ws:gone-back"), s.text);
});

test("a press within 500 ms of rows moving doesn't count, on Put away, its menu and Bring back", async () => {
  const s = await inbox({ files: { [LOG]: logged(putLine("acme", "card:acme/ACM-3", "review", { sign: CARD_SIGN })) } });
  // Drive spaces its presses a second apart: each "soon" one is made 100 ms after the one before it.
  const soon = async (first, then) => { const at = s.host.now; await first(); s.host.now = at + 100; await then(); };

  await soon(() => s.press("inbox-hidden"), () => s.press(`${HIDDEN_CARD}-back`)); // Hidden's rows just came
  assert.ok(ids(s).includes(`${HIDDEN_CARD}-back`), "nothing was brought back");

  await s.wait(600);
  await s.right(AGENT_ROW);
  await soon(() => s.press("inbox-away-later"), () => s.right(SPEC_ROW)); // the agent's row just went
  assert.ok(!ids(s).includes("inbox-away-later"), "no menu on a row that just slid");
  await s.wait(600);

  // The panel closes as the menu opens, and the menu's row slides up with what's under it.
  await s.press(`${ALLOW_ROW}-show`);
  await s.wait(600);
  await soon(() => s.right(BLOG_ROW), () => s.press("inbox-away-later"));
  assert.ok(ids(s).includes(BLOG_ROW) && ids(s).includes("inbox-away-later"), "not counted");
  await s.wait(600);
  await s.press("inbox-away-later");
  assert.ok(!ids(s).includes(BLOG_ROW), s.text);
});

test("Put away itself doesn't count just after its row slid", async () => {
  const s = await inbox();
  await s.press(`${ALLOW_ROW}-show`);
  await s.wait(600);
  await hover(s, BLOG_ROW);
  const at = s.host.now;
  await s.press(`${ALLOW_ROW}-show`); // closes: the rows under it move up
  s.host.now = at + 100;
  await s.press(`${BLOG_ROW}-away`);
  assert.ok(!ids(s).includes("inbox-away-later"), s.text);
  await s.wait(600);
  await s.press(`${BLOG_ROW}-away`);
  assert.ok(ids(s).includes("inbox-away-later"));
});

test("the second half of a double-click picks nothing from a menu that opened under the pointer", async () => {
  const s = await inbox();
  await s.right(SPEC_ROW);
  const view = s.views()[0];
  const el = s.host.controls(view).find((c) => c.id === "inbox-away-archive").el;
  await s.step("second click", () => s.host.brief(view, "event", "on_click", (cx) => el.on_.on_click({ click_count: 2, modifiers: {} }, { ...cx, stop_propagation() {} })));
  assert.ok(ids(s).includes(SPEC_ROW) && ids(s).includes("inbox-away-archive"), s.text);
  assert.equal(s.file(LOG), null);
});

test("one menu or one opened row at a time; Esc and a press beside it close the menu, without going to a row", async () => {
  const s = await inbox();
  await s.press(`${ALLOW_ROW}-show`);
  await s.wait(600);
  await s.right(SPEC_ROW);
  assert.ok(!ids(s).includes(`${ALLOW_ROW}-allow`), "the opened row closed");
  await esc(s);
  assert.ok(!ids(s).includes("inbox-away-later"));
  await s.wait(600);
  await s.right(SPEC_ROW);
  await s.right(CARD_ROW);
  assert.equal(ids(s).filter((i) => i === "inbox-away-later").length, 1);
  await s.press(BLOG_ROW);
  assert.ok(!ids(s).includes("inbox-away-later"), "closed");
  assert.equal(s.shared("workspaces.notifications.act"), null, "and the row's thing wasn't opened");
  await s.press(BLOG_ROW);
  assert.equal(s.shared("workspaces.notifications.act").length, 1);
  await s.right(SPEC_ROW);
  await s.press(`${ALLOW_ROW}-show`);
  assert.ok(!ids(s).includes("inbox-away-later") && ids(s).includes(`${ALLOW_ROW}-allow`));
});

test("a thing that changed between being drawn and Not now being pressed shows again with its change", async () => {
  const s = await inbox();
  await s.right(CARD_ROW);
  s.host.files.write(s.host.full(CARD), s.file(CARD).replace("## To try\n", "## To try\n\n- [ ] A step added just now"));
  s.host.sharedKeys.set("workspaces.switcher.alive", { at: s.host.now });
  await s.press("inbox-away-later");
  await s.wait(5000);
  await s.wait(5000);
  await s.wait(5000);
  await s.wait(5000);
  await s.wait(1000);
  assert.ok(ids(s).includes(CARD_ROW) && s.has("A step added just now"), s.text);
  assert.match(s.file(LOG), /"act":"over".*"why":"changed"/);
});

test("Not now that's used up by rows older than it isn't written down: they're read again first", async () => {
  // Another window put it away with two steps; this screen still holds the card with one.
  const s = await inbox();
  const two = s.file(CARD).replace("## To try\n", "## To try\n\n- [ ] A second step");
  const step = (t) => P.hashOf(t);
  s.host.files.write(s.host.full(CARD), two);
  s.host.files.write(s.host.full(LOG), logged(putLine("acme", "card:acme/ACM-3", "review", { at: s.host.now, sign: { s: [step("A second step"), step("Open an invoice of 3 × 0.10 and read its total")], f: [] } })));
  await s.wait(3000);
  await s.wait(3000);
  assert.ok(!ids(s).includes(CARD_ROW), s.text);
  assert.doesNotMatch(s.file(LOG), /"act":"over"/);
});

test("Everything hidden: nothing is waiting, with Hidden under it; the header's count and headings leave hidden things out", async () => {
  const s = await inbox({ more: { "workspaces.automation.runs": [], "workspaces.prs": {} }, scope: "here", files: { [LOG]: logged({ act: "archive-ws", ws: "acme", at: NOW }) } });
  assert.ok(s.has("Nothing waiting on you") && s.has("What you put away is under Hidden.") && s.has("Hidden 2"), s.text);
  assert.ok(!s.has("SPECS & DECISIONS") && !/\d+ waiting in/.test(s.text), s.text);
  await s.press("inbox-hidden");
  assert.ok(ids(s).includes("inbox-hidden-ws:acme-back"));
});

test("F1: a log that can't be read shows everything, says so, and isn't written over", async () => {
  const s = await inbox({ files: { [LOG]: "not a line\n" } });
  assert.ok(s.has("Everything shows. What's hidden can't be read (~/.herdr/needs-you.jsonl)."), s.text);
  assert.ok(ids(s).includes(SPEC_ROW));
  await choose(s, SPEC_ROW, "later");
  assert.ok(ids(s).includes(SPEC_ROW));
  assert.equal(s.file(LOG), "not a line\n");
  assert.equal(s.asked("exec", /needs-you/).filter((a) => a.text.includes("printf")).length, 0);
});

test("a write that fails brings the row back with why in its own line", async () => {
  const s = await inbox({ programs: { "sh -c f=$1; shift;": { code: 5, stderr: "disk full" } } });
  await choose(s, SPEC_ROW, "later");
  assert.ok(ids(s).includes(SPEC_ROW), s.text);
  assert.ok(s.has("That couldn't be saved (~/.herdr/needs-you.jsonl)."), s.text);
  assert.ok(!s.has("Hidden"));
});

test("rows wait for what's hidden to be read, so none shows and then goes", async () => {
  const s = await open("ws-inbox", { alone: true, props: { screen: true }, state: { keep: true, now: NOW, shared: shared(), files: { [LOG]: logged(putLine("acme", SPEC, "specs", { sign: { r: "proposed" } })) } } });
  const seen = [];
  s.host.onDraw = () => seen.push(s.text);
  for (let i = 0; i < 4; i++) await s.wait(250);
  assert.ok(!ids(s).includes(SPEC_ROW));
  assert.ok(seen.every((t) => !t.includes("Filter search by date\nproposed")), seen.find((t) => t.includes("Filter search by date\nproposed")));
});

test("a spec that was answered leaves Hidden, and an archived one that waits again is under Hidden again", async () => {
  const s = await inbox({ files: { [LOG]: logged(putLine("acme", SPEC, "specs", { how: "archive", sign: { r: "proposed" } })) } });
  assert.ok(s.has("Hidden 1"), s.text);
  const text = s.file(SPEC_FILE);
  s.host.files.write(s.host.full(SPEC_FILE), text.replace("status: proposed", "status: accepted"));
  s.host.sharedKeys.set("workspaces.specs.changed", { at: s.host.now });
  await s.wait(2000);
  assert.ok(!s.has("Hidden"), s.text);
  s.host.files.write(s.host.full(SPEC_FILE), text);
  s.host.sharedKeys.set("workspaces.specs.changed", { at: s.host.now });
  await s.wait(2000);
  assert.ok(s.has("Hidden 1") && !ids(s).includes(SPEC_ROW), s.text);
});

test("Hidden's rows count within the screen's ceiling, with the same N more line", async () => {
  const cards = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`~/.herdr/workspaces/acme/tasks/h-${i}.md`, `---\nid: H-${i}\ntitle: Hidden card ${i}\nstatus: review\n---\n`]));
  const s = await inbox({ files: { ...cards, [LOG]: logged(...Array.from({ length: 200 }, (_, i) => putLine("acme", `card:acme/H-${i}`, "review", { title: `Hidden card ${i}` }))) } });
  await s.press("inbox-hidden");
  const rows = ids(s).filter((i) => i.startsWith("inbox-hidden:") && !i.endsWith("-back"));
  assert.ok(rows.length > 0 && rows.length <= 100, String(rows.length));
  assert.ok(ids(s).includes("inbox-more-hidden") && s.has(`${200 - rows.length} more`), s.text.slice(-400));
});

// The screen notes by itself what left, with no switcher beside it: its own reads, 20 s for cards.
const reads = async (s, n = 1) => { for (let i = 0; i < n * 5; i++) await s.wait(5000); };
const overs = (s) => (s.file(LOG) ?? "").split("\n").filter((l) => l.includes('"act":"over"'));

test("a card that leaves Review and comes back shows, with Needs you open and no switcher", async () => {
  const s = await inbox();
  await choose(s, CARD_ROW, "later");
  const text = s.file(CARD);
  s.host.files.write(s.host.full(CARD), text.replace("status: review", "status: doing"));
  await reads(s);
  assert.match(overs(s).join(), /"why":"left"/);
  s.host.files.write(s.host.full(CARD), text);
  await reads(s);
  assert.ok(ids(s).includes(CARD_ROW) && !s.has("Hidden"), s.text);
});

test("the screen takes a card as gone only at its second read without it", async () => {
  const s = await inbox();
  await choose(s, CARD_ROW, "later");
  s.host.files.remove(s.host.full(CARD));
  await s.wait(21000);
  assert.deepEqual(overs(s), [], "once");
  await reads(s, 2);
  assert.match(overs(s).join(), /"why":"left"/);
});

test("two reads close together count as one: a card deleted and written again keeps its Not now", async () => {
  const s = await inbox();
  await choose(s, CARD_ROW, "later");
  const text = s.file(CARD);
  s.host.files.remove(s.host.full(CARD)); // the watched folder says so, and the card is read for at once
  await s.wait(1500);
  s.host.files.write(s.host.full("~/.herdr/workspaces/acme/tasks/acm-90.md"), "another card, half written");
  await s.wait(1500);
  assert.deepEqual(overs(s), [], "not after two reads within 5 s");
  s.host.files.write(s.host.full(CARD), text);
  await s.wait(21000);
  await s.wait(21000);
  assert.deepEqual(overs(s), []);
  assert.ok(!ids(s).includes(CARD_ROW) && s.has("Hidden 1"), s.text);
});

test("a spec that stops waiting, or is deleted, ends its Not now from the screen's own reads", async () => {
  const changed = async (s) => { s.host.sharedKeys.set("workspaces.specs.changed", { at: s.host.now }); await s.wait(6000); };
  const answered = await inbox();
  await choose(answered, SPEC_ROW, "later");
  const text = answered.file(SPEC_FILE);
  answered.host.files.write(answered.host.full(SPEC_FILE), text.replace("status: proposed", "status: accepted"));
  await changed(answered);
  assert.match(overs(answered).join(), /"why":"left"/);
  answered.host.files.write(answered.host.full(SPEC_FILE), text);
  await changed(answered);
  assert.ok(ids(answered).includes(SPEC_ROW), answered.text);

  const deleted = await inbox();
  await choose(deleted, SPEC_ROW, "later");
  deleted.host.files.remove(deleted.host.full(SPEC_FILE.replace(/\/spec\.md$/, "")));
  await changed(deleted);
  assert.deepEqual(overs(deleted), [], "one read without it");
  await changed(deleted);
  assert.match(overs(deleted).join(), /"why":"left"/);
});

test("a card whose file got another name, still in Review, stays put away", async () => {
  const s = await inbox();
  await choose(s, CARD_ROW, "later");
  const text = s.file(CARD);
  s.host.files.remove(s.host.full(CARD));
  s.host.files.write(s.host.full(CARD.replace("acm-3.md", "acm-3-round-totals.md")), text);
  await reads(s, 3);
  assert.deepEqual(overs(s), []);
  assert.ok(!ids(s).includes(CARD_ROW) && s.has("Hidden 1"), s.text);
});

// The lists with the checks and pull requests are as old as whoever runs the automations says (a window starts with the ones
// it kept): one written before a Not now, or that doesn't say, can't say the thing changed since.
test("a check and a pull request put away stay hidden by a list written before, until one written since says they changed", async () => {
  const lines = [putLine("acme", "allow:weekly-report:check", "allow", { sign: { t: P.hashOf("test -f now") } }), putLine("acme", `pr:${CARD}#12`, "prs", { file: CARD, sign: { l: "Changes requested" } })];
  for (const wrote of [NOW - 3600e3, null]) {
    const s = await inbox({ files: { [LOG]: logged(...lines) }, more: wrote ? { "workspaces.automations.at": wrote, "workspaces.prs.at": wrote } : {} });
    await s.wait(3000);
    assert.deepEqual([ids(s).includes(ALLOW_ROW), ids(s).includes(PR_ROW), overs(s)], [false, false, []], `written ${wrote}`);
    // Written since, and saying what did change.
    s.host.sharedKeys.set("workspaces.automations.at", s.host.now);
    s.host.sharedKeys.set("workspaces.prs.at", s.host.now);
    await s.wait(3000);
    assert.deepEqual([ids(s).includes(ALLOW_ROW), ids(s).includes(PR_ROW), overs(s).length], [true, true, 2], `written ${wrote}`);
  }
});

// What counts isn't when Not now was pressed, but which list the row was drawn from: one written after that one says the
// thing changed, also written before the press, whether this window has it by then or gets it afterwards.
const NEW_PR_ROW = `inbox-prs-prn:${CARD}:Conflicts:12`;
for (const [what, row, after, key, value] of [
  ["a check", ALLOW_ROW, ALLOW_ROW, "workspaces.automations", { ...shared()["workspaces.automations"], acme: [{ name: "weekly-report", check: "test -f z", allowed: false }] }],
  ["a pull request", PR_ROW, NEW_PR_ROW, "workspaces.prs", { [CARD]: { ...shared()["workspaces.prs"][CARD], label: "Conflicts" } }],
]) {
  for (const late of [false, true]) {
    test(`${what} that changed while its menu was open shows again with its change${late ? ", also when the window gets the change only after the press" : ""}`, async () => {
      const s = await inbox({ more: { "workspaces.automations.at": NOW - 3600e3, "workspaces.prs.at": NOW - 3600e3 } });
      await s.right(row);
      const wrote = s.host.now; // by the runner, before the press
      const comesIn = () => { s.host.sharedKeys.set(key, value); s.host.sharedKeys.set(`${key === "workspaces.prs" ? key : "workspaces.automations"}.at`, wrote); };
      if (!late) comesIn();
      s.host.now += 100;
      await s.press("inbox-away-later");
      if (late) {
        assert.ok(!ids(s).includes(row), "put away");
        comesIn();
      }
      await s.wait(3000);
      assert.ok(ids(s).includes(after), s.text);
      assert.match(overs(s).join(), /"why":"changed"/);
    });
  }
}
