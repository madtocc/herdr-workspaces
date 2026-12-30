// The Listen line on a spec's page: its words (listenfacts.js), and Specs drawn and pressed with scripts/drive.mjs,
// herdr-ws-listen's answers given here. No voice maker runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { listenLine, listenShows, listenOn, listenRead } from "../mods/ws-specs/listenfacts.js";

const ID = "acme/filter-search-by-date"; // the demo's proposed spec
const OTHER = "acme/order-emails";
const ABOUT = "The script goes to Google AI Studio, on your account.";
const SCRIPT = [{ who: "Explains", text: "Today a search can't be narrowed by date." }, { who: "Asks", text: "And with only one date?" }];
const says = (o) => ({ stdout: { ok: true, about: ABOUT, ...o } });
const NONE = says({ state: "none" });
const WRITING = says({ state: "writing" });
const READY = says({ state: "ready", seconds: 278, made_at: "2026-01-12T14:20:00.000Z", file: "/tmp/episode.m4a", script: SCRIPT });

const settings = (experimental) => ({ "~/.herdr/settings.jsonc": JSON.stringify({ experimental }) });
const spec = (title, status) => `---\ntitle: "${title}"\nstatus: ${status}\nproposed_by: claude t2\ndecisions: []\ndocuments: []\n---\n\n# ${title}\n\n## Outcome\n\nA buyer is told where the order is.\n`;
// Specs on its Specs tab, Listen on. programs: what herdr-ws-listen answers; files and state: laid over the demo.
async function specs(programs, { experimental = { specs: true, listen: true }, files = {}, props, ...state } = {}) {
  const screen = await open("ws-specs", { props, state: { keep: true, files: { ...settings(experimental), ...files }, programs, ...state } });
  await screen.press("specs-tab-specs");
  await screen.wait(600); // a button that has just arrived takes no press
  return screen;
}
const asked = (screen, verb) => screen.asked("exec", `herdr-ws-listen ${verb} `).length;
const button = (screen, name, id = ID) => `specs-listen-${name}-${id}`;
const buttons = (screen) => screen.controls.filter((c) => c.id.startsWith("specs-listen-")).map((c) => c.words);

test("each answer's words and buttons", () => {
  const now = new Date(2026, 0, 12, 18, 0).getTime();
  const line = (o) => listenLine(o, { now });
  assert.deepEqual(line({ state: "none", about: ABOUT }), { listen: true, text: `Two voices, 6 minutes at most. ${ABOUT}` });
  assert.deepEqual(line({ state: "waiting", waitsFor: "Order emails" }), { text: "Waits for Order emails to be done" });
  assert.deepEqual(["writing", "checking", "voices"].map((state) => line({ state })), [
    { step: 1, text: "Writing the script", of: "· 1 of 3" },
    { step: 2, text: "A second agent checks it against the spec", of: "· 2 of 3" },
    { step: 3, text: "Making the voices", of: "· 3 of 3" },
  ]);
  const made = new Date(2026, 0, 12, 14, 20).toISOString();
  assert.deepEqual(line({ state: "ready", seconds: 278, made_at: made, script: SCRIPT }), { play: true, length: "4:38", made: "made today 14:20", script: true });
  assert.equal(line({ state: "ready", seconds: 278, made_at: made, note: "A tab may still be open." }).note, "A tab may still be open.");
  assert.equal(line({ state: "ready", made_at: new Date(2025, 11, 27).toISOString() }).made, "made 27 Dec 2025");

  const wrong = line({ state: "wrong", wrong: ["Slice 2 sends them.", "Criterion 3 is missing.", "No such screen."], script: SCRIPT });
  assert.equal(wrong.title, "Not spoken: the script still has something wrong");
  assert.equal(wrong.under, "Slice 2 sends them. · and 2 more");
  assert.equal(wrong.tip, "Slice 2 sends them.\nCriterion 3 is missing.\nNo such screen.");
  assert.equal(wrong.again, "Write it again");
  assert.equal(line({ state: "wrong", wrong: ["Slice 2 sends them."] }).under, "Slice 2 sends them.");

  const failed = line({ state: "failed", why: "Brave isn't signed in to Google", todo: "Sign in, then try again.", kept: true, script: SCRIPT });
  assert.deepEqual(failed, { title: "Brave isn't signed in to Google", under: "Sign in, then try again. The script is kept.", tip: "", script: true, again: "Try again" });
  const bare = line({ state: "failed", why: "No answer" });
  assert.equal(bare.under, "");
  assert.equal(bare.script, false);
});

test("the line is for proposed and accepted specs, with the experiment on, on a Mac", () => {
  for (const group of ["waiting", "branch", "notStarted", "building", "review", "done"]) assert.ok(listenShows({ id: ID, group }), group);
  for (const group of ["shaping", "unreadable", "declined"]) assert.ok(!listenShows({ id: ID, group }), group);
  const on = { experimental: { listen: true } };
  assert.ok(listenOn(on, "macos"));
  assert.ok(!listenOn(on, "linux"));
  assert.ok(!listenOn(on, "windows"));
  assert.ok(!listenOn(null, "macos"));
  assert.ok(!listenOn({ experimental: {} }, "macos"));
});

test("an answer that isn't one says why", () => {
  assert.equal(listenRead({ code: 1, stdout: JSON.stringify({ ok: false, error: "No such spec." }) }).error, "No such spec.");
  assert.equal(listenRead({ code: 127, stdout: "", stderr: "not found\n" }).error, "not found");
  assert.ok(listenRead({ code: 0, stdout: JSON.stringify({ ok: true, state: "dreaming" }) }).error);
});

test("off, or not on a Mac: no line and no command", async () => {
  for (const given of [{ experimental: { specs: true } }, { platform: "linux" }]) {
    const screen = await specs({ "herdr-ws-listen": READY }, given);
    await screen.wait(5000);
    assert.equal(screen.asked("exec", "herdr-ws-listen").length, 0);
    assert.deepEqual(buttons(screen), []);
    assert.ok(!screen.has("Two voices"));
  }
});

test("a spec being shaped or declined has no line and asks nothing", async () => {
  for (const status of ["shaping", "declined"]) {
    const screen = await specs({ "herdr-ws-listen": NONE }, { files: { "~/.herdr/workspaces/acme/specs/filter-search-by-date/spec.md": spec("Filter search by date", status) } });
    await screen.wait(3000);
    assert.equal(screen.asked("exec", "herdr-ws-listen").length, 0, status);
    assert.deepEqual(buttons(screen), [], status);
  }
});

test("Listen starts one episode for two presses", async () => {
  const screen = await specs({ "herdr-ws-listen show": NONE, "herdr-ws-listen start": { never: true } });
  assert.ok(screen.has(`Two voices, 6 minutes at most. ${ABOUT}`));
  assert.deepEqual(buttons(screen), ["Listen"]);
  await screen.press(button(screen, "start"));
  await screen.wait(600);
  await screen.press(button(screen, "start"));
  assert.equal(asked(screen, "start"), 1);
  assert.equal(screen.asked("exec", `herdr-ws-listen start ${ID} --workspace acme --json`).length, 1);
});

test("Listen pressed while the line is being read runs after it", async () => {
  // A tab's copy has Refresh, which reads the line again.
  const screen = await specs({ "herdr-ws-listen show": [NONE, { ...NONE, after: 8000 }], "herdr-ws-listen start": WRITING }, { props: { workspace: "acme" } });
  await screen.press("specs-refresh");
  await screen.wait(600);
  await screen.press(button(screen, "start"));
  assert.equal(asked(screen, "start"), 0);
  assert.deepEqual(buttons(screen), ["Listen…"]);
  await screen.wait(5000);
  await screen.wait(5000);
  assert.equal(asked(screen, "start"), 1);
  assert.ok(screen.has("Writing the script · 1 of 3"));
});

test("the line is asked again every 2 s while it's made, and not once it's ready", async () => {
  const screen = await specs({ "herdr-ws-listen show": [WRITING, says({ state: "checking" }), says({ state: "voices" }), READY] });
  await screen.wait(5000);
  await screen.wait(5000);
  assert.ok(screen.has("Play"));
  assert.ok(screen.has("4:38 · made 12 Jan"));
  assert.equal(asked(screen, "show"), 4);
  await screen.wait(5000);
  assert.equal(asked(screen, "show"), 4);
});

test("a read that fails keeps the last answer, and with none there's no line", async () => {
  const lost = { code: 1, stderr: "node: not found" };
  const kept = await specs({ "herdr-ws-listen show": [WRITING, lost] });
  await kept.wait(5000);
  assert.ok(asked(kept, "show") > 1);
  assert.ok(kept.has("Writing the script"));
  const none = await specs({ "herdr-ws-listen show": lost });
  assert.deepEqual(buttons(none), []);
  assert.ok(!none.has("Two voices") && !none.has("node: not found"));
});

test("a refused start says why", async () => {
  const screen = await specs({ "herdr-ws-listen show": NONE, "herdr-ws-listen start": { code: 1, stdout: { ok: false, error: "That spec can't be read." } } });
  await screen.press(button(screen, "start"));
  assert.ok(screen.has("That spec can't be read."));
  assert.deepEqual(buttons(screen), ["Listen"]);
});

test("an answer for a spec that's no longer shown is dropped", async () => {
  // 8 s: longer than a press waits for its answers.
  const screen = await specs({ [`herdr-ws-listen show ${ID}`]: { ...READY, after: 8000 }, [`herdr-ws-listen show ${OTHER}`]: NONE },
    { files: { "~/.herdr/workspaces/acme/specs/order-emails/spec.md": spec("Order emails", "proposed") } });
  await screen.press(`specs-srow-${OTHER}`);
  assert.equal(screen.asked("exec", `herdr-ws-listen show ${OTHER}`).length, 0, "one command at a time");
  await screen.wait(5000);
  await screen.wait(5000);
  assert.equal(screen.asked("exec", `herdr-ws-listen show ${OTHER}`).length, 1);
  assert.deepEqual(buttons(screen), ["Listen"]);
  assert.ok(!screen.has("4:38"));
  await screen.press(`specs-srow-${ID}`);
  assert.deepEqual(buttons(screen), [], "the dropped answer wasn't kept");
});

test("another voice maker's line shows, and nothing else changes", async () => {
  const theirs = "The script is spoken on this Mac and goes nowhere.";
  const one = await specs({ "herdr-ws-listen show": NONE });
  const two = await specs({ "herdr-ws-listen show": says({ state: "none", about: theirs }) });
  assert.ok(two.has(theirs));
  assert.ok(!two.has("Google"));
  assert.equal(two.text.replace(theirs, ABOUT), one.text);
});

test("Read script opens it under the line, and Play opens the file", async () => {
  const screen = await specs({ "herdr-ws-listen show": READY });
  assert.deepEqual(buttons(screen), ["Play", "Read script"]);
  assert.ok(!screen.has(SCRIPT[0].text));
  await screen.press(button(screen, "script"));
  assert.ok(screen.has(SCRIPT[0].text) && screen.has(SCRIPT[1].text));
  assert.deepEqual(buttons(screen), ["Play", "Hide script"]);
  await screen.wait(600);
  await screen.press(button(screen, "play"));
  assert.equal(screen.asked("exec", "open /tmp/episode.m4a").length, 1);
  await screen.wait(600);
  await screen.press(button(screen, "script"));
  assert.ok(!screen.has(SCRIPT[0].text));
  assert.equal(screen.shared("workspaces.specs.changed"), null);
});

test("Play that fails says so", async () => {
  const screen = await specs({ "herdr-ws-listen show": READY, open: { code: 1, stderr: "The file /tmp/episode.m4a does not exist." } });
  await screen.press(button(screen, "play"));
  assert.ok(screen.has("Couldn't play the episode: The file /tmp/episode.m4a does not exist."));
});

test("a script that's still wrong, and a failure: their words and buttons", async () => {
  const wrong = await specs({ "herdr-ws-listen show": says({ state: "wrong", wrong: ["Slice 2 sends them.", "No such screen."], script: SCRIPT }), "herdr-ws-listen start": WRITING });
  assert.ok(wrong.has("Not spoken: the script still has something wrong"));
  assert.ok(wrong.has("Slice 2 sends them. · and 1 more"));
  assert.deepEqual(buttons(wrong), ["Read script", "Write it again"]);
  await wrong.press(button(wrong, "again"));
  assert.equal(asked(wrong, "start"), 1);
  assert.ok(wrong.has("Writing the script · 1 of 3"));

  const failed = await specs({ "herdr-ws-listen show": says({ state: "failed", why: "Brave isn't signed in to Google", todo: "Sign in, then try again.", kept: true }), "herdr-ws-listen start": WRITING });
  assert.ok(failed.has("Brave isn't signed in to Google"));
  assert.ok(failed.has("Sign in, then try again. The script is kept."));
  assert.deepEqual(buttons(failed), ["Try again"]);
  await failed.press(button(failed, "again"));
  assert.equal(asked(failed, "start"), 1);
});
