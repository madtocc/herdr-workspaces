// Pausing a workspace's automations: Pause and Resume in the Automations screen, the word on the sidebar's button, and
// herdr-ws-run --pause and --resume (run for real, in a home of its own). What the runner makes of a pause is in
// pause-engine.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "../scripts/drive.mjs";
import { pauseText, readPause, endTime } from "../mods/ws-switcher/pausefacts.js";

const FILE = "~/.herdr/workspaces/acme/.paused.json", REPORT = "~/.herdr/workspaces/acme/automations/weekly-report.md";
const front = (when, extra = "") => `---\nwhen: "${when}"\n${extra}---\nDo it.\n`;
// 28 December 2026 is a Monday; 14:40:20.
const now = new Date("2026-12-28T14:40:20").getTime(), day = (s) => new Date(`2026-12-${s}`).getTime();
const state = (more = {}) => ({ keep: true, now, ...more, files: { [REPORT]: front("fridays 16:00"), "~/.herdr/workspaces/acme/automations/soon.md": front("daily 15:00"), "~/.herdr/workspaces/acme/automations/idle.md": front("daily 15:00", "enabled: false\n"), ...more.files } });
const screen = async (more) => { const s = await open("ws-automations", { state: state(more) }); await s.wait(1000); return s; };
const saved = (s) => { const t = s.file(FILE); return t === null || t === undefined ? null : readPause(t); };

test("Pause offers an hour, the morning and until I resume, each with its end", async () => {
  const s = await screen();
  assert.match(s.text, /soon\nEvery day at 15:00\n15:00/);
  await s.press("a-pause");
  assert.match(s.text, /For 1 hour\s+15:40/); assert.match(s.text, /Until tomorrow morning\s+Tue 06:00/); assert.ok(s.has("Until I resume"));
  assert.equal(saved(s), null); // nothing is paused by looking
  await s.press("a-pause");
  assert.ok(!s.has("Until I resume"));
});

for (const [id, until, words, next] of [["hour", day("28T15:40:00"), "Paused until 15:40", "Tue 15:00"], ["morning", day("29T06:00:00"), "Paused until Tue 06:00", "Tue 15:00"], ["resume", null, "Paused until you resume", ""]]) {
  test(`Paused ${id}: it says until when, no row has a time in the pause, and no automation's file changes`, async () => {
    const s = await screen(), was = s.file(REPORT);
    await s.press("a-pause"); await s.press(`a-pause-${id}`);
    assert.equal(saved(s).until, until);
    assert.ok(s.has(words) && s.control("a-resume") && !s.has("Until I resume"));
    await s.wait(3000);
    assert.match(s.text, new RegExp(`soon\\nEvery day at 15:00\\n${next || "Every workspace|soon\\nEvery day at 15:00\\nweekly-report"}`));
    assert.match(s.text, /idle\nEvery day at 15:00\noff/);
    assert.equal(s.file(REPORT), was);
    // Open, its own line has none either.
    await s.press("a-workspace-soon");
    assert.ok(!s.has("next 15:00"));
    assert.equal(s.has("next Tue 15:00"), Boolean(next));
    // A switch flipped now is that automation's own, and the pause goes on.
    await s.press("a-sw-workspace-weekly-report");
    assert.match(s.file(REPORT), /^enabled: false$/m);
    assert.ok(s.has(words));
  });
}

test("Resume ends it, and the rows have their times again", async () => {
  const s = await screen({ files: { [FILE]: pauseText({ from: now - 1000, until: null }) } });
  assert.ok(s.has("Paused until you resume"));
  await s.press("a-resume");
  assert.equal(saved(s).from, now - 1000);
  assert.ok(saved(s).until !== null && s.control("a-pause") && !s.has("Paused until"));
  await s.wait(3000);
  assert.match(s.text, /soon\nEvery day at 15:00\n15:00/);
});

test("One with a time ends on the screen by itself, and an old one is no pause", async () => {
  const s = await screen({ files: { [FILE]: pauseText({ from: now - 1000, until: now + 8000 }) } });
  assert.ok(s.control("a-resume"));
  for (let i = 0; i < 4; i++) await s.wait(5000);
  assert.ok(s.control("a-pause") && !s.has("Paused until"));
});

test("Esc closes the menu, then the screen", async () => {
  const s = await screen();
  await s.press("a-pause");
  await s.key("escape");
  assert.ok(!s.has("Until I resume") && s.control("a-pause"));
  assert.equal(saved(s), null);
});

test("Run now still starts one while it's paused", async () => {
  const s = await screen({ files: { [FILE]: pauseText({ from: now - 1000, until: null }) } });
  await s.press("a-workspace-soon");
  await s.press("a-run");
  assert.equal(s.shared("workspaces.automation.run")?.name, "soon");
});

test("One that can't be changed says so, and shows what still holds", async () => {
  // A folder in the file's place: it can't be read or written, so the workspace is held until it can be.
  const s = await screen({ files: { [`${FILE}/`]: null } });
  assert.ok(s.has("Paused until you resume"));
  await s.press("a-resume");
  assert.ok(s.has("Couldn't resume") && s.has("Paused until you resume") && s.control("a-resume"));
});

test("Nothing to pause, no Pause: with no automation, and with no workspace shown", async () => {
  const none = await open("ws-automations", { state: { now, workspace: "acme", files: { "~/.herdr/workspaces/acme/workspace.jsonc": '{ "name": "Acme", "root": "~/work/acme" }', "~/work/acme/": null } } });
  await none.wait(1000);
  assert.ok(none.has("for Acme") && !none.has("Pause"));
  const nowhere = await open("ws-automations", { state: { files: {} } });
  await nowhere.wait(1000);
  assert.ok(nowhere.has("for every workspace") && !nowhere.has("Pause"));
});

test("The sidebar's button says so for the shown workspace only, with the end in its tooltip", async () => {
  const files = { [FILE]: pauseText({ from: now - 1000, until: day("29T06:00:00") }) };
  const s = await open("ws-chrome", { props: { footer: true }, state: { keep: true, now, files } });
  await s.wait(2000);
  assert.match(s.text, /Automations\s+paused/);
  assert.equal(s.control("automations").tip, "Automations: paused until Tue 06:00");
  const other = await open("ws-chrome", { props: { footer: true }, workspace: "blog", state: { keep: true, now, files } });
  await other.wait(2000);
  assert.ok(!other.has("paused"));
  const over = await open("ws-chrome", { props: { footer: true }, state: { keep: true, now, files: { [FILE]: pauseText({ from: now - 1000, until: now + 6000 }) } } });
  assert.ok(over.has("paused"));
  for (let i = 0; i < 3; i++) await over.wait(5000);
  assert.ok(!over.has("paused"));
});

// --- herdr-ws-run ---

const CLI = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-run", import.meta.url));
const skip = process.platform === "win32" ? "sh" : false;
function home() {
  const h = mkdtempSync(join(tmpdir(), "pause-cli-")), ws = join(h, ".herdr/workspaces");
  for (const id of ["acme", "blog"]) { mkdirSync(join(ws, id, "automations"), { recursive: true }); writeFileSync(join(ws, id, "workspace.jsonc"), "{}"); writeFileSync(join(ws, id, "automations/a.md"), front("daily 09:00")); }
  mkdirSync(join(h, "work/acme/api"), { recursive: true });
  writeFileSync(join(ws, ".index"), `dir\tacme\t${join(h, "work/acme")}\troot\nws\tacme\t${join(h, "work/acme")}\n`);
  writeFileSync(join(ws, "acme/automations/off.md"), front("daily 09:00", "enabled: false\n"));
  const file = join(ws, "acme/.paused.json");
  const { HC_TERMINAL_ID: _t, ...env } = process.env;
  return { h, ws, file, pause: () => (existsSync(file) ? readPause(readFileSync(file, "utf8")) : null), done: () => rmSync(h, { recursive: true, force: true }),
    run: (...a) => { const r = spawnSync("sh", [CLI, ...a], { cwd: join(h, "work/acme/api"), env: { ...env, HOME: h, XDG_CONFIG_HOME: join(h, ".config"), LC_ALL: "C" }, encoding: "utf8" }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }; } };
}
// "until 15:40", or with its day when that isn't today: as herdr-ws-run says it.
const cliEnd = (ms) => { const d = new Date(ms), clock = endTime(ms, ms); return d.toDateString() === new Date().toDateString() ? clock : `${d.toDateString().slice(0, 3)} ${d.getDate()} ${d.toDateString().slice(4, 7)} ${clock}`; };

test("--pause and --resume, for the folder's workspace or the one named", { skip }, () => {
  const c = home();
  try {
    const t = Date.now(), files = () => ["a", "off"].map((n) => readFileSync(join(c.ws, `acme/automations/${n}.md`), "utf8")), was = files();
    const one = c.run("--pause", "--for", "1h");
    const p = c.pause();
    assert.ok(Math.abs(p.until - (t + 3600e3)) <= 61e3 && p.until % 60e3 === 0 && Math.abs(p.from - t) < 10e3, JSON.stringify(p));
    assert.deepEqual([one.code, one.out], [0, `Paused acme's automations until ${cliEnd(p.until)}. herdr-ws-run --resume --workspace acme ends it sooner.`]);
    // Again: one pause, the newer end.
    const two = c.run("--pause", "--until", "tomorrow 6am", "--workspace", "acme"), q = c.pause(), six = new Date(t); six.setDate(six.getDate() + 1); six.setHours(6, 0, 0, 0);
    assert.deepEqual(q, { from: p.from, until: six.getTime() });
    assert.equal(two.out, `Paused acme's automations until ${cliEnd(q.until)}. herdr-ws-run --resume --workspace acme ends it sooner.`);
    assert.equal(c.run("--pause").out, "Paused acme's automations until you resume. herdr-ws-run --resume --workspace acme ends it.");
    assert.deepEqual(c.pause(), { from: p.from, until: null });
    assert.equal(c.run("--resume").out, "acme's automations carry on from now. What came due during the pause doesn't run late.");
    assert.ok(c.pause().from === p.from && c.pause().until <= Date.now());
    assert.equal(c.run("--resume").out, "acme's automations aren't paused.");
    assert.deepEqual(files(), was);
    assert.ok(!existsSync(join(c.ws, "blog/.paused.json")));
  } finally { c.done(); }
});
test("One that's over is kept beside the new one, as the screen writes it", { skip }, () => {
  const c = home();
  try {
    writeFileSync(c.file, pauseText({ from: 1000, until: 2000 }));
    c.run("--pause", "--for", "1h");
    assert.deepEqual(c.pause().past, [1000, 2000]);
    c.run("--resume"); const { from, until } = c.pause();
    c.run("--pause");
    assert.deepEqual([c.pause().past, c.pause().until], [[1000, 2000, from, until], null]);
    writeFileSync(c.file, pauseText({ from: 90, until: 91, past: Array.from({ length: 40 }, (_x, i) => i) }));
    c.run("--pause");
    assert.deepEqual(c.pause().past, [...Array.from({ length: 38 }, (_x, i) => i + 2), 90, 91]);
  } finally { c.done(); }
});
test("--list, --add and --on say what a pause means", { skip }, () => {
  const c = home();
  try {
    assert.doesNotMatch(c.run("--list").out, /paused/);
    c.run("--pause", "--until", "tomorrow 6am");
    const end = cliEnd(c.pause().until), list = c.run("--list").out;
    assert.match(list, /^acme a {2}daily 09:00 {2}\(paused\)$/m); assert.match(list, /^acme off {2}daily 09:00 {2}\(off\)$/m); assert.match(list, /^blog a {2}daily 09:00$/m);
    assert.match(list, new RegExp(`^acme's automations are paused until ${end}\\.$`, "m"));
    const waits = new RegExp(`^acme's automations are paused until ${end}: it waits until the pause ends`, "m");
    assert.match(c.run("--on", "off").err, waits);
    assert.match(c.run("--add", "--when", "daily 09:00", "--name", "new", "Do it").err, waits);
    assert.match(c.run("--add", "--at", "in 2 days", "Do it").err, waits);
    assert.match(c.run("--add", "--at", "in 2 minutes", "Do it").err, /its time falls in that: it won't run then or later/);
    c.run("--resume");
    assert.doesNotMatch(c.run("--on", "off").err + c.run("--list").out, /paused/);
  } finally { c.done(); }
});
test("A time that has passed or can't be read pauses nothing, and a pause that can't be read ends with --resume", { skip }, () => {
  const c = home();
  try {
    for (const [args, why] of [[["--until", "2020-01-01 06:00"], /has already passed, so nothing is paused/], [["--until", "soonish"], /can't read "soonish" as a time/], [["--for", "a bit"], /can't read "a bit" as a length of time/], [["--for", "0m"], /length of time/], [["--for", "99999999999999d"], /^herdr-ws-run: can't read "99999999999999d" as a length of time/], [["--for", "1h", "--until", "6am"], /not both/], [["a"], /takes no name/], [["--global"], /one workspace/], [["--workspace", "nope"], /there's no workspace "nope"/]]) {
      const r = c.run("--pause", ...args);
      assert.equal(r.code, 1); assert.match(r.err, why); assert.equal(c.pause(), null);
    }
    writeFileSync(c.file, "half");
    assert.match(c.run("--list").out, /acme's automations are paused until you resume/);
    assert.match(c.run("--resume").out, /carry on from now/);
    assert.ok(!c.pause().broken);
  } finally { c.done(); }
});
