// The Listen line on a spec's page: its words (listenfacts.js), and Specs drawn and pressed with scripts/drive.mjs,
// herdr-ws-listen's answers and the player's files given here. No voice maker or player runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { NOW } from "../scripts/drive/demo.mjs";
import { listenLine, listenShows, listenRead, soundOf, hasPlayer } from "../mods/ws-specs/listenfacts.js";
import { listenOn, stateFrom, nowAt, placeAt, jumpTo, nextRate, stamp } from "../mods/ws-switcher/playfacts.js";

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
  assert.deepEqual(line({ state: "waiting", waitsFor: "Order emails" }), { text: "Waits for Order emails to be done", stop: true });
  assert.deepEqual(line({ state: "stopping" }), { text: "Stopping…" });
  assert.deepEqual(["writing", "checking", "voices"].map((state) => line({ state })), [
    { step: 1, text: "Writing the script", of: "· 1 of 3", stop: true },
    { step: 2, text: "A second agent checks it against the spec", of: "· 2 of 3", stop: true },
    { step: 3, text: "Making the voices", of: "· 3 of 3", stop: true },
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

test("Read script opens it under the line", async () => {
  const screen = await specs({ "herdr-ws-listen show": READY });
  assert.deepEqual(buttons(screen), ["Play", "Read script"]);
  assert.ok(screen.has("4:38 · made 12 Jan"));
  assert.ok(!screen.has(SCRIPT[0].text));
  await screen.press(button(screen, "script"));
  assert.ok(screen.has(SCRIPT[0].text) && screen.has(SCRIPT[1].text));
  assert.deepEqual(buttons(screen), ["Play", "Hide script"]);
  await screen.wait(600);
  await screen.press(button(screen, "script"));
  assert.ok(!screen.has(SCRIPT[0].text));
  assert.equal(screen.shared("workspaces.specs.changed"), null);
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

// --- the player in the line ---

const MADE_AT = READY.stdout.made_at;
const PLAYER = "~/.herdr/listen/.player.json", SPEED = "~/.herdr/listen/.speed.json";
const PLACE = "~/.herdr/listen/acme/acme__filter-search-by-date/place.json";
const state = (more = {}) => JSON.stringify({ ws: "acme", id: ID, title: "Filter search by date", seconds: 278, at: 72, wrote: NOW, playing: false, rate: 1, pid: 4242, started: "x", made_at: MADE_AT, ...more });
const answered = (player, rate = 1) => ({ stdout: { ok: true, player: player && JSON.parse(player), rate } });
const PLAYED = ["play", "back", "forward", "bar", "speed", "script"];
const parts = (screen) => screen.controls.filter((c) => c.id.startsWith("specs-listen-")).map((c) => c.id.slice("specs-listen-".length, -ID.length - 1));
const word = (screen, name) => screen.control(button(screen, name)).words;
const ran = (screen) => screen.asked("exec", "herdr-ws-listen").map((c) => c.text.replace(/^.*herdr-ws-listen /, "")).filter((c) => !c.startsWith("show "));
const player = (files, programs = {}, more = {}) => specs({ "herdr-ws-listen show": READY, ...programs }, { files, ...more });

test("the player's rules: where it is, and what counts as its own", () => {
  const s = stateFrom(JSON.parse(state({ playing: true, rate: 1.5 })));
  assert.equal(nowAt(s, NOW + 2000), 75);
  assert.equal(nowAt(s, NOW + 3000), 72, "quiet for 3 s: its player is gone, and it's where it last wrote");
  assert.equal(nowAt({ ...s, at: 277 }, NOW + 2000), 278);
  assert.equal(stateFrom({ ...s, id: "../x" }), null);
  assert.equal(stateFrom({ ...s, ws: "../x" }), null);
  assert.equal(stateFrom(null), null);
  assert.equal(placeAt({ at: 50, made_at: "a" }, "b"), 0, "an episode made again starts at 0");
  assert.equal(placeAt({ at: 50, made_at: "a" }, "a"), 50);
  assert.deepEqual([jumpTo(-4, 278), jumpTo(400, 278)], [0, 277]);
  assert.deepEqual([1, 1.25, 1.5, 2].map(nextRate), [1.25, 1.5, 2, 1]);
  assert.equal(stamp(72.9), "1:12");
  const a = { seconds: 278, made_at: MADE_AT }, of = (sound, place = 0) => soundOf({ sound: sound && stateFrom(JSON.parse(sound)), ws: "acme", id: ID, a, place, rate: 2 }, NOW);
  assert.deepEqual(of(null, 30), { current: false, playing: false, at: 30, rate: 2 });
  assert.equal(of(state({ made_at: "older" }), 0).current, false);
  assert.equal(of(state({ id: OTHER }), 30).at, 30);
  assert.ok(!hasPlayer(of(null, 0.4)) && hasPlayer(of(null, 1)) && hasPlayer(of(state({ at: 0 }))));
});

test("left past its start: the line is a player; the person's speed, and the episode's note on the time", async () => {
  const noted = says({ ...READY.stdout, note: "A tab may still be open." });
  const screen = await specs({ "herdr-ws-listen show": noted }, { files: { [PLACE]: JSON.stringify({ at: 72, made_at: MADE_AT }), [SPEED]: '{"rate":1.5}' } });
  assert.deepEqual(parts(screen), PLAYED);
  assert.equal(word(screen, "play"), "Play");
  assert.equal(word(screen, "speed"), "1.5×");
  assert.ok(screen.has("1:12 of 4:38"));
  assert.ok(!screen.has("made 12 Jan"));
  assert.equal(screen.control(button(screen, "back")).tip, "15 seconds back");
  assert.equal(screen.control(button(screen, "forward")).tip, "15 seconds forward");
  assert.equal(screen.control(button(screen, "speed")).tip, "Speed");
});

test("a place of the episode before counts for nothing", async () => {
  const screen = await player({ [PLACE]: JSON.stringify({ at: 72, made_at: "2025-12-01T00:00:00.000Z" }) });
  assert.deepEqual(parts(screen), ["play", "script"]);
});

test("playing: Pause, the time goes on, and a player gone quiet reads as paused", async () => {
  const screen = await player({ [PLAYER]: state({ playing: true, wrote: NOW + 600000 }) });
  // (a wrote ahead of the run's clock: still sounding, and not yet moved)
  assert.equal(word(screen, "play"), "Pause");
  assert.ok(screen.has("1:12 of 4:38"));
  const gone = await player({ [PLAYER]: state({ playing: true, wrote: NOW - 60000 }) });
  assert.equal(word(gone, "play"), "Play");
  assert.ok(gone.has("1:12 of 4:38"));
});

test("Play starts it where it was left, drawn as playing before the command answers", async () => {
  const screen = await player({ [PLACE]: JSON.stringify({ at: 72, made_at: MADE_AT }) }, { "herdr-ws-listen play": { never: true } });
  await screen.press(button(screen, "play"));
  assert.equal(word(screen, "play"), "Pause");
  assert.deepEqual(ran(screen), [`play ${ID} --workspace acme --json`]);
  // Its file says nothing yet: the line stays as it will be.
  await screen.wait(2000);
  assert.equal(word(screen, "play"), "Pause");
  assert.equal(screen.asked("exec", "open ").length, 0);
});

test("from the start it's the simple line, and Play makes it a player at once", async () => {
  const screen = await player({}, { "herdr-ws-listen play": { never: true } });
  await screen.press(button(screen, "play"));
  assert.deepEqual(parts(screen), PLAYED);
  assert.equal(word(screen, "play"), "Pause");
});

test("Pause, 15 back and forward, a press on the bar, and the speed", async () => {
  const ahead = state({ playing: true, wrote: NOW + 600000 });
  const paused = await player({ [PLAYER]: ahead }, { "herdr-ws-listen pause": { never: true } });
  await paused.press(button(paused, "play"));
  assert.deepEqual(ran(paused), ["pause --json"]);
  assert.equal(word(paused, "play"), "Play");

  for (const [name, at, shown] of [["back", 57, "0:57"], ["forward", 87, "1:27"], ["bar", 23.2, "0:23"]]) {
    const screen = await player({ [PLAYER]: state() }, { "herdr-ws-listen seek": { never: true } });
    await screen.press(button(screen, name));
    assert.deepEqual(ran(screen), [`seek ${ID} ${at} --workspace acme --json`], name);
    assert.ok(screen.has(`${shown} of 4:38`), name);
  }

  const fast = await player({ [PLAYER]: state() }, { "herdr-ws-listen speed": { never: true } });
  await fast.press(button(fast, "speed"));
  assert.deepEqual(ran(fast), ["speed 1.25 --json"]);
  assert.equal(word(fast, "speed"), "1.25×");
});

test("presses run one at a time, in their order, each from where the one before leaves it", async () => {
  const screen = await player({ [PLAYER]: state() }, { "herdr-ws-listen seek": { ...answered(state({ at: 102 })), after: 8000 } });
  await screen.press(button(screen, "forward"));
  await screen.press(button(screen, "forward"));
  assert.equal(ran(screen).length, 1);
  assert.ok(screen.has("1:42 of 4:38"));
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  assert.deepEqual(ran(screen), [`seek ${ID} 87 --workspace acme --json`, `seek ${ID} 102 --workspace acme --json`]);
});

test("a player that couldn't play the file: said like a file that's gone, with Try again", async () => {
  const screen = await player({ [PLAYER]: state({ error: "The episode can't be played" }) }, { "herdr-ws-listen start": WRITING });
  assert.ok(screen.has("The episode can't be played"));
  assert.ok(screen.has("Try again to make a new one.")); // a new script too, so not "kept"
  assert.deepEqual(buttons(screen), ["Read script", "Try again"]);
  await screen.press(button(screen, "again"));
  assert.equal(asked(screen, "start"), 1);
});

test("a refused play says why, and the line is asked again", async () => {
  const gone = says({ state: "failed", why: "The episode's file is gone", todo: "Try again to make a new one.", kept: true });
  const screen = await specs({ "herdr-ws-listen show": [READY, gone], "herdr-ws-listen play": { code: 2, stdout: { ok: false, error: "The episode's file is gone" } } });
  await screen.press(button(screen, "play"));
  assert.ok(screen.has("Couldn't play the episode: The episode's file is gone"));
  assert.deepEqual(buttons(screen), ["Try again"]);
});

test("another spec playing leaves this one's line as it was left", async () => {
  const screen = await player({ [PLAYER]: state({ id: OTHER, playing: true, wrote: NOW + 600000 }), [PLACE]: JSON.stringify({ at: 30, made_at: MADE_AT }) });
  assert.equal(word(screen, "play"), "Play");
  assert.ok(screen.has("0:30 of 4:38"));
});

// --- the bottom bar ---

const LISTENS = { "workspaces.settings": { experimental: { listen: true } } };
const STATE_FILE = ".herdr/listen/.player.json";
async function bar(player, { programs = {}, shared = LISTENS, ...more } = {}) {
  const screen = await open("ws-status", { state: { keep: true, files: player ? { [PLAYER]: player } : {}, programs, shared, ...more } });
  await screen.wait(1500);
  return screen;
}
const inBar = (screen) => screen.controls.filter((c) => c.id.startsWith("listen-"));
const shownRoutes = (screen) => screen.asked("run", "ws-switcher.show/specs/");

test("the bottom bar: pause or play, the spec's name and the time, while it plays or is paused", async () => {
  const playing = await bar(state({ playing: true, wrote: NOW + 600000 }));
  assert.deepEqual(inBar(playing).map((c) => [c.id, c.words, c.tip]), [["listen-toggle", "", "Pause"], ["listen-name", "Filter search by date", "Back to the spec"]]);
  assert.ok(playing.has("Filter search by date 1:12"));
  const paused = await bar(state());
  assert.equal(paused.control("listen-toggle").tip, "Play");
  const gone = await bar(state({ playing: true, wrote: NOW - 60000 }));
  assert.equal(gone.control("listen-toggle").tip, "Play");
  for (const none of [null, state({ error: "The episode can't be played" })]) assert.deepEqual(inBar(await bar(none)), []);
});

test("the bottom bar goes at the end, and follows a new second", async () => {
  const screen = await bar(state());
  screen.host.files.write(screen.host.full(`~/${STATE_FILE}`), state({ at: 90 }));
  await screen.wait(1500);
  assert.ok(screen.has("Filter search by date 1:30"));
  screen.host.files.remove(screen.host.full(`~/${STATE_FILE}`));
  await screen.wait(1500);
  assert.deepEqual(inBar(screen), []);
});

test("the bottom bar's pause and play", async () => {
  const playing = await bar(state({ playing: true, wrote: NOW + 600000 }), { programs: { "herdr-ws-listen pause": { never: true } } });
  await playing.press("listen-toggle");
  assert.equal(playing.control("listen-toggle").tip, "Play");
  assert.deepEqual(ran(playing), ["pause --json"]);
  const paused = await bar(state(), { programs: { "herdr-ws-listen play": { never: true } } });
  await paused.press("listen-toggle");
  await paused.wait(2000);
  assert.equal(paused.control("listen-toggle").tip, "Pause");
  assert.deepEqual(ran(paused), [`play ${ID} --workspace acme --json`]);
  const refused = await bar(state(), { programs: { "herdr-ws-listen play": { code: 2, stdout: { ok: false, error: "The episode's file is gone" } } } });
  await refused.press("listen-toggle");
  assert.equal(refused.asked("toast", "Couldn't play the episode").length, 1);
});

test("the bottom bar's name goes back to the spec, also in another window", async () => {
  const here = await bar(state());
  await here.press("listen-name");
  assert.equal(shownRoutes(here).length, 1);
  assert.ok(shownRoutes(here)[0].text.includes(`ws-switcher.show/specs/acme/${ID}`));
  const there = await bar(state({ ws: "blog" }), { shared: { ...LISTENS, "workspaces.active": "acme" } });
  // Set as the press comes: the switcher that publishes it runs in the drive too.
  there.host.sharedKeys.set("workspaces.windows", { at: NOW + 60000, held: { blog: { key: "k", pending: false } } });
  await there.press("listen-name");
  assert.equal(shownRoutes(there).length, 0);
  const [ask] = there.shared("workspaces.window.ask");
  assert.deepEqual([ask.action, ask.ws, ask.go], ["raise", "blog", { kind: "action", name: `ws-switcher.show/specs/blog/${ID}` }]);
});

test("the bottom bar: nothing read with the experiment off, and turning it off pauses", async () => {
  const off = await bar(state({ playing: true }), { shared: { "workspaces.settings": { experimental: {} } } });
  await off.wait(5000);
  assert.deepEqual(inBar(off), []);
  assert.equal(off.asked(null, ".player.json").length, 0);
  assert.deepEqual(ran(off), []);
  const linux = await bar(state({ playing: true }), { platform: "linux" });
  assert.deepEqual(inBar(linux), []);

  const on = await bar(state({ playing: true, wrote: NOW + 600000 }), { programs: { "herdr-ws-listen pause": answered(state()) } });
  assert.equal(inBar(on).length, 2);
  on.host.sharedKeys.set("workspaces.settings", { experimental: {} });
  await on.wait(1500);
  await on.wait(3000);
  assert.deepEqual(inBar(on), []);
  assert.deepEqual(ran(on), ["pause --json"]);
});

test("a double click on Play is one press, in the line and in the bar", async () => {
  const line = await player({ [PLAYER]: state() }, { "herdr-ws-listen": { never: true }, "herdr-ws-listen show": READY });
  await line.double(button(line, "play"));
  assert.equal(word(line, "play"), "Pause");
  const screen = await bar(state(), { programs: { "herdr-ws-listen play": { never: true } } });
  await screen.double("listen-toggle");
  assert.equal(screen.control("listen-toggle").tip, "Pause");
  assert.deepEqual(ran(screen), [`play ${ID} --workspace acme --json`]);
});

test("a Try again that has just arrived takes no press", async () => {
  const screen = await player({ [PLAYER]: state() }, { "herdr-ws-listen start": WRITING });
  screen.host.files.write(screen.host.full(PLAYER), state({ error: "The episode can't be played" }));
  await screen.wait(100);
  assert.deepEqual(buttons(screen), ["Read script", "Try again"]);
  // A step of the run is a second, and the button comes at its first half-second look: the clock is set back to 0.2 s after.
  screen.host.now -= 800;
  await screen.press(button(screen, "again"));
  assert.equal(asked(screen, "start"), 0);
  // Half a second on, it takes it.
  await screen.press(button(screen, "again"));
  assert.equal(asked(screen, "start"), 1);
});

// --- stopping, a spec that changed, and the switch ---

const OLD = says({ ...READY.stdout, old: true });
const CHANGED = "The spec changed after this was made";

test("Stop, while it waits or is made: said at once, and pressed once", async () => {
  for (const state of [{ state: "waiting", waitsFor: "Order emails" }, { state: "writing" }, { state: "voices" }]) {
    const screen = await specs({ "herdr-ws-listen show": says(state), "herdr-ws-listen stop": { never: true } });
    assert.deepEqual(buttons(screen), ["Stop"]);
    await screen.press(button(screen, "stop"));
    assert.ok(screen.has("Stopping…"), state.state);
    assert.deepEqual(buttons(screen), [], "nothing left to press");
    assert.deepEqual(ran(screen), [`stop ${ID} --workspace acme --json`]);
  }
});

test("Stopping… until it's over, then what was there before", async () => {
  const stopping = says({ state: "stopping" });
  const screen = await specs({ "herdr-ws-listen show": [WRITING, stopping, stopping, NONE], "herdr-ws-listen stop": stopping });
  await screen.press(button(screen, "stop"));
  assert.ok(screen.has("Stopping…"));
  assert.deepEqual(buttons(screen), []);
  await screen.wait(5000);
  await screen.wait(5000);
  assert.deepEqual(buttons(screen), ["Listen"]);
});

test("a tab that stayed open after a stop is said under what came back", async () => {
  const note = "A tab may still be open in Brave.";
  for (const [answer, want] of [[{ state: "none", stopped: note }, ["Listen"]], [{ ...READY.stdout, stopped: note }, ["Play", "Read script"]]]) {
    const screen = await specs({ "herdr-ws-listen show": says(answer) });
    assert.ok(screen.has(note));
    assert.deepEqual(buttons(screen), want);
  }
});

test("an episode of a spec that changed says so, and offers a new one with where its script goes", async () => {
  const screen = await specs({ "herdr-ws-listen show": OLD, "herdr-ws-listen start": WRITING });
  assert.ok(screen.has(CHANGED));
  assert.ok(screen.has(ABOUT));
  assert.deepEqual(buttons(screen), ["Play", "Read script", "Make a new one"]);
  await screen.press(button(screen, "again"));
  assert.deepEqual(ran(screen), [`start ${ID} --workspace acme --json`]);
  assert.ok(screen.has("Writing the script · 1 of 3"));
  assert.deepEqual(buttons(screen), ["Stop"]);
  // Another voice maker's words, and nothing here names one.
  const theirs = await specs({ "herdr-ws-listen show": says({ ...OLD.stdout, about: "The script stays on this Mac." }) });
  assert.ok(theirs.has("The script stays on this Mac.") && !theirs.has("Google"));
});

test("played past its start, the player stays and the warning has a line of its own under it", async () => {
  const screen = await specs({ "herdr-ws-listen show": OLD }, { files: { [PLACE]: JSON.stringify({ at: 72, made_at: MADE_AT }) } });
  assert.deepEqual(parts(screen), [...PLAYED, "again"]);
  assert.ok(screen.has("1:12 of 4:38"));
  assert.ok(screen.has(CHANGED));
  assert.ok(screen.has(ABOUT));
  assert.equal(word(screen, "again"), "Make a new one");
});

test("a new one that didn't work out: the old one can still be played, and why is said", async () => {
  const failed = says({ ...OLD.stdout, remake: { state: "failed", why: "Brave isn't signed in to Google", todo: "Sign in, then try again.", kept: true } });
  const screen = await specs({ "herdr-ws-listen show": failed, "herdr-ws-listen start": WRITING });
  assert.ok(screen.has(CHANGED));
  assert.ok(screen.has("Brave isn't signed in to Google") && screen.has("Sign in, then try again. The script is kept."));
  assert.deepEqual(buttons(screen), ["Play", "Read script", "Try again"]);
  await screen.press(button(screen, "again"));
  assert.equal(asked(screen, "start"), 1);
  const left = await specs({ "herdr-ws-listen show": failed }, { files: { [PLACE]: JSON.stringify({ at: 72, made_at: MADE_AT }) } });
  assert.ok(left.has(CHANGED) && left.has("Brave isn't signed in to Google"), "a player says both too");
  const wrong = await specs({ "herdr-ws-listen show": says({ ...READY.stdout, remake: { state: "wrong", wrong: ["Slice 2 sends them."] } }) }, { files: { [PLACE]: JSON.stringify({ at: 72, made_at: MADE_AT }) } });
  assert.deepEqual(parts(wrong), [...PLAYED, "again"]);
  assert.ok(wrong.has("Not spoken: the script still has something wrong") && wrong.has("Slice 2 sends them."));
  assert.equal(word(wrong, "again"), "Write it again");
});

test("the spec changes while its page is open: the line is asked again and shows the mark", async () => {
  const screen = await specs({ "herdr-ws-listen show": [READY, OLD] });
  await screen.wait(5000);
  assert.equal(asked(screen, "show"), 1, "not asked again while nothing changed");
  const file = screen.host.full("~/.herdr/workspaces/acme/specs/filter-search-by-date/spec.md");
  screen.host.files.write(file, spec("Filter search by date", "proposed").replace("where the order is.", "where the order is, and when."));
  for (let i = 0; i < 4 && !screen.has(CHANGED); i++) await screen.wait(5000);
  assert.ok(screen.has(CHANGED));
  assert.equal(asked(screen, "show"), 2);
});

test("switched off while the page is open: the line goes, and nothing more is run", async () => {
  const screen = await specs({ "herdr-ws-listen show": WRITING }, { shared: { "workspaces.settings": { experimental: { specs: true, listen: true } } } });
  assert.deepEqual(buttons(screen), ["Stop"]);
  screen.host.sharedKeys.set("workspaces.settings", { experimental: { specs: true } });
  await screen.wait(1500);
  assert.deepEqual(buttons(screen), []);
  const count = screen.asked("exec", "herdr-ws-listen").length;
  await screen.wait(5000);
  assert.equal(screen.asked("exec", "herdr-ws-listen").length, count);
});
