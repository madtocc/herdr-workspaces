// "After it runs" in the Automations screen: the choice, its words in the list and on the page, and what the page does
// when the automation turns itself off. Drawn and pressed with scripts/drive.mjs, whose switcher runs them for real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { SCHEMA } from "../mods/ws-automations/drafter.js";

const FILE = (n, ws = "acme") => (ws === "*" ? `~/.herdr/automations/${n}.md` : `~/.herdr/workspaces/${ws}/automations/${n}.md`);
const REPORT = FILE("weekly-report"), ROW = "a-workspace-weekly-report";
const SAYS = "Turns itself off after its first run.";
const md = (front, body = "Look.") => `---\n${front.join("\n")}\n---\n\n${body}\n`;
const at = async (files = {}, name = "weekly-report", scope = "workspace", more = {}) => {
  const screen = await open("ws-automations", { state: { keep: true, files, ...more } });
  await screen.wait(1000); await screen.press(`a-${scope}-${name}`);
  return screen;
};
const minutes = async (screen, n) => { for (let i = 0; i < n * 12; i++) await screen.wait(5000); };

test("Turns itself off: picked, saved, said in the list and on the page, and taken back", async () => {
  const screen = await at(), before = screen.file(REPORT);
  assert.ok(!screen.has(SAYS) && !screen.has("· once"));
  await screen.press("a-details");
  await screen.press("a-once-yes");
  assert.ok(screen.has(SAYS) && screen.has("unsaved"));
  assert.equal(screen.file(REPORT), before); // counts from Save on
  await screen.press("a-save");
  assert.equal(screen.file(REPORT), before.replace("enabled: true", "once: true"));
  assert.match(screen.text, /weekly-report\nFridays at 16:00 · once\nFri 16:00/);
  await screen.wait(3000);
  assert.match(screen.text, /weekly-report\nFridays at 16:00 · once\nFri 16:00/);
  await screen.press("a-once-no"); await screen.press("a-save");
  assert.equal(screen.file(REPORT), before.replace("enabled: true\n", ""));
  assert.ok(!screen.has(SAYS) && !screen.has("· once"));
});

test("Saving one without it adds no line", async () => {
  const screen = await at();
  await screen.press("a-details"); await screen.type("descIn", "Another line"); await screen.press("a-save");
  assert.match(screen.file(REPORT), /Another line/);
  assert.doesNotMatch(screen.file(REPORT), /once/);
});

test("The row isn't there for By hand and a one-time date, which drop the line; it is for every other kind", async () => {
  const screen = await at({ [REPORT]: md(["when: fridays 16:00", "once: true"]) });
  await screen.press("a-details");
  for (const k of ["github", "board", "agent", "files", "chain", "lifecycle", "schedule"]) { await screen.press(`a-k-${k}`); assert.ok(screen.has("After it runs") && screen.has(SAYS), k); }
  for (const k of ["a-q-once", "a-k-link"]) { await screen.press(k); assert.ok(!screen.has("After it runs") && !screen.has(SAYS), k); }
  await screen.press("a-save");
  assert.match(screen.file(REPORT), /when: link/);
  assert.doesNotMatch(screen.file(REPORT), /once/);
});

test("Same output as last time isn't shown with it, nor said", async () => {
  const screen = await at({ [REPORT]: md(["when: every 30m", "check: git log"]) });
  await screen.press("a-details");
  assert.ok(screen.has("Same output as last time") && screen.has("unless it prints something new:") && screen.has("or the same as at the last check"));
  await screen.press("a-once-yes");
  assert.ok(!screen.has("Same output as last time") && screen.has("unless it prints something:") && !screen.has("the same as at the last check"));
  await screen.press("a-once-no");
  assert.ok(screen.has("Same output as last time"));
});

test("Once it has run, its page follows: off, when it ran, and On makes it wait again", async () => {
  const screen = await at({ [FILE("wait")]: md(["when: every 1m", "agent: claude", "once: true"]) }, "wait");
  await minutes(screen, 1.5);
  assert.match(screen.file(FILE("wait")), /^enabled: false$/m);
  assert.match(screen.text, /It ran today at \d\d:\d\d and turned itself off\. Turn it on to wait again\./);
  assert.match(screen.text, /wait\nEvery minute · once\noff/);
  assert.ok(!screen.has("unsaved"));
  await screen.press("a-on"); // the page has the file as it is now: no "changed on disk"
  assert.ok(!screen.has("The file changed on disk") && !screen.has("turned itself off"), screen.text);
  assert.doesNotMatch(screen.file(FILE("wait")), /enabled/);
  assert.match(screen.file(FILE("wait")), /^once: true$/m);
  await screen.wait(2000);
  await screen.press("a-off"); await screen.wait(2000);
  assert.ok(!screen.has("turned itself off")); // by hand
});

test("The list's switch turns it on again, and off by hand it doesn't say it ran", async () => {
  const screen = await at({ [FILE("wait")]: md(["when: every 1m", "agent: claude", "once: true"]) }, "wait");
  await minutes(screen, 1.5);
  await screen.press("a-sw-workspace-wait"); await screen.wait(1000);
  assert.doesNotMatch(screen.file(FILE("wait")), /enabled/);
  await screen.press("a-sw-workspace-wait");
  assert.ok(!screen.has("turned itself off"));
  await screen.wait(2000);
  assert.ok(!screen.has("turned itself off"));
});

test("Unsaved edits stay when it turns itself off, and Save says the file changed", async () => {
  const screen = await at({ [FILE("wait")]: md(["when: every 1m", "agent: claude", "once: true"]) }, "wait");
  await screen.type("bodyIn", "Look twice.");
  await minutes(screen, 1.5);
  assert.ok(screen.has("Look twice.") && screen.has("unsaved") && screen.has("turned itself off"));
  await screen.press("a-save");
  assert.ok(screen.has("The file changed on disk while you were editing."));
  assert.match(screen.file(FILE("wait")), /^enabled: false$/m);
  await screen.press("a-overwrite"); await screen.wait(1000); await screen.press("a-overwrite-yes");
  assert.match(screen.file(FILE("wait")), /Look twice\./);
  assert.match(screen.file(FILE("wait")), /^enabled: false$/m); // never on again by itself
});

// The list and the file changed by somebody else, as the runner does it.
const elsewhere = async (screen, front, more, { file = true } = {}) => {
  // Its clock moves only with the screen's, so the write is let go of first and waited for with it.
  if (file) { const done = screen.host.module("herdr", "ws-switcher").writeTextFile(FILE("wait").replace("~", screen.host.home), md(front), screen.file(FILE("wait"))); await screen.wait(200); await done; }
  const all = screen.shared("workspaces.automations");
  all.acme = all.acme.map((a) => { const { ranOnce: _r, ...rest } = a; return a.name === "wait" ? { ...rest, ...more } : a; });
  screen.host.module("herdr", "ws-switcher").setShared("workspaces.automations", all);
  await screen.wait(1500);
};
const DAY = ["when: daily 03:00", "agent: claude", "once: true"];

test("On again because its start failed: the page follows, and Save has no quarrel with the file", async () => {
  const screen = await at({ [FILE("wait")]: md([...DAY, "enabled: false"]) }, "wait");
  await elsewhere(screen, DAY, { enabled: true });
  await screen.press("a-details"); await screen.type("descIn", "x"); await screen.press("a-save");
  assert.ok(!screen.has("The file changed on disk") && screen.has("Saved. It's on."), screen.text);
  assert.doesNotMatch(screen.file(FILE("wait")), /enabled/);
});

test("An old list doesn't switch it off here", async () => {
  const screen = await at({ [FILE("wait")]: md(DAY) }, "wait");
  await screen.press("a-details"); await screen.type("descIn", "x");
  await elsewhere(screen, DAY, { enabled: false, ranOnce: 1 }, { file: false });
  await screen.press("a-save");
  assert.doesNotMatch(screen.file(FILE("wait")), /enabled/);
});

test("Overwrite before the list says it ran keeps it off, and says so", async () => {
  const screen = await at({ [FILE("wait")]: md(DAY) }, "wait");
  await screen.press("a-details"); await screen.type("descIn", "x");
  await elsewhere(screen, [...DAY, "enabled: false"], {});
  await screen.press("a-save"); assert.ok(screen.has("The file changed on disk"));
  await screen.press("a-overwrite"); await screen.wait(1000); await screen.press("a-overwrite-yes");
  assert.match(screen.file(FILE("wait")), /description: x/); assert.match(screen.file(FILE("wait")), /^enabled: false$/m);
  assert.ok(screen.has("Saved. It's off"));
});

test("One for every workspace: off where it ran, and its page says so", async () => {
  const screen = await at({ [FILE("wait", "*")]: md(["when: every 1m", "agent: claude", "once: true"]) }, "wait", "global");
  await minutes(screen, 1.5);
  assert.match(screen.file(FILE("wait", "*")), /^off: (acme, blog|blog, acme)$/m);
  assert.ok(screen.has("turned itself off"));
  await screen.press("a-on");
  assert.match(screen.file(FILE("wait", "*")), /^off: blog$/m);
});

test("A value that isn't yes or no is said, and Save makes it a run once", async () => {
  const screen = await at({ [REPORT]: md(["when: fridays 16:00", "once: maybe"]) });
  assert.ok(screen.has('It won\'t run: once: is true or false, not "maybe".'));
  await screen.press("a-details"); await screen.type("descIn", "x"); await screen.press("a-save");
  assert.match(screen.file(REPORT), /^once: true$/m);
});

test("Described in words, it's drafted with it picked; Duplicate keeps it", async () => {
  const draft = { scope: "workspace", name: "pr-approved", description: "Tells you", when: "every 30m", run: "agent", shell: "bash", terminal: false, agent: "", model: "", effort: "", folder: "", check: "", dedupe: "", timeout: "", notify: "", missed: "", once: true, card: false, keep: false, prompt: "Say it.", note: "" };
  assert.deepEqual(Object.keys(draft).sort(), [...SCHEMA.required].sort());
  assert.deepEqual(Object.keys(SCHEMA.properties).sort(), [...SCHEMA.required].sort());
  const answer = { stdout: { type: "result", structured_output: draft } };
  const screen = await open("ws-automations", { state: { keep: true, programs: { claude: answer, "/claude -p/": answer } } });
  await screen.press("a-new"); await screen.type("askIn", "when the pull request is approved, tell me, then stop"); await screen.press("a-draft"); await screen.wait(1000);
  assert.ok(screen.has("pr-approved") && screen.has(SAYS), screen.text);
  await screen.press("a-save");
  assert.match(screen.file(FILE("pr-approved")), /^once: true$/m);
  await screen.wait(1000); await screen.press("a-duplicate"); await screen.press("a-save");
  assert.match(screen.file(FILE("pr-approved-copy")), /^once: true$/m);
});
