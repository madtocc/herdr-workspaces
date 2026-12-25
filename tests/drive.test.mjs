// What scripts/drive.mjs promises: what it refuses, waits for and names, tried on small mods made here and on the real ones.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import childProcess from "node:child_process";
import { open } from "../scripts/drive.mjs";

const HEAD = 'import { View, div } from "gpui-kit";\nimport { h_flex, v_flex, Input, InputState } from "gpui-base";\nimport { exec, run, notify, openOverlay, closeOverlay, props, writeTextFile, home } from "herdr";\n';
// A mod named "try" whose class has this body, in a folder of its own.
async function tried(body, { head = HEAD, more = {}, ...opts } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "drive-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ "mods/try/main.js": `${head}export default class Try extends View {\n${body}\n}\n`, ...more })) { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); }
  return open("try", { mods: join(dir, "mods"), state: "empty", ...opts });
}
const button = (id, doing) => `render(cx) { return div().child(div().id("${id}").on_click((_e, cx) => { ${doing} }).child("Go")).child(String(this.n ?? 0)); }`;

test("a name the stand-in doesn't have is named, with the mod's file and line", async () => {
  await assert.rejects(tried("render() { return div(); }", { head: `${HEAD}import { teleport } from "herdr";\n` }), /mods\/try\/main\.js:4 imports teleport from "herdr", a name the stand-in doesn't have/);
  await assert.rejects(tried("render() {\n return div().glow(3); }"), /no "glow".*main\.js:6/s);
  await assert.rejects(tried("init(_p, cx) { cx.explode(); }\nrender() { return div(); }"), /cx has no "explode".*main\.js:5/s);
});
test("what Herdr refuses is refused", async () => {
  await assert.rejects(tried("render() { return div().child(null); }"), /child\(value\) expects an element, a string, or an entity from cx\.new\(Class, props\), not null/);
  await assert.rejects(tried("render() { return div().when(true, () => {}); }"), /when\(\.\.\.\) must return the element/);
  await assert.rejects(tried("render() { const a = div(); return div().child(a).child(a); }"), /already added to a parent/);
  await assert.rejects(tried("render() { return div().bg(undefined); }"), /bg\(color\) expects a color/);
  await assert.rejects(tried("render() { this.i = InputState.new({}); return div(); }"), /cannot run during render/);
  assert.equal((await tried("render() { return div().when(undefined, (el) => el.child(null)).child('ok'); }")).text, "ok");
});
test("something to press needs an id", async () => {
  await assert.rejects(tried('render() { return div().child(div().on_click(() => { run("app.help"); }).child("Go")); }'), /can be pressed has no id \("Go"\).*mods\/try\/main\.js:5/s);
});
test("a handler or a draw that throws says where", async () => {
  await assert.rejects((await tried(button("go", 'throw new Error("no such card");'))).press("go"), /press go: on_click on "go" threw: no such card \(.*main\.js:5\)/);
  await assert.rejects((await tried(button("go", 'cx.spawn(async () => { await exec("true"); throw new Error("later"); });'))).press("go"), /later/);
  await assert.rejects((await tried(button("go", "this.n = {}.x.y; "))).press("go"), /main\.js:5/);
});
test("an id that isn't there, or can't be pressed, names the ones that can", async () => {
  const s = await tried('render() { return div().child(div().id("a").on_click(() => {}).on_mouse_down("left", () => { run("app.help"); })).child(div().id("b").disabled(true).on_click(() => { run("app.help"); })); }');
  await assert.rejects(s.press("zz"), /nothing to press at "zz" in try\. On the screen: a$/);
  await assert.rejects(s.press("b"), /"b" is switched off/);
  await assert.rejects(s.type("a", "x"), /"a" is a button, not a text box/);
});
test("a press waits for a program and for time, 5 seconds at most, and says what it still waits for", async () => {
  const slow = (ms) => button("go", `cx.spawn(async (cx) => { await cx.sleep(${ms}); this.n = 1; cx.notify(); });`);
  const quick = await tried(slow(4000));
  await quick.press("go");
  assert.equal(quick.text, "Go\n1");
  assert.deepEqual(quick.waiting, []);
  const long = await tried(slow(9000));
  await long.press("go");
  assert.equal(long.text, "Go\n0");
  assert.match(long.waiting.join(), /cx\.sleep\(9000\) \(9\.0 s\), mods\/try\/main\.js:5/);
  const never = await tried(button("go", 'cx.spawn(async () => { await exec("make", ["it"]); });'), { state: { programs: { "make it": { never: true } } } });
  await never.press("go");
  assert.match(never.waiting.join(), /make it/);
});
test("a program nobody gave an answer says so, and --state's answers are given", async () => {
  const s = await tried(button("go", 'cx.spawn(async (cx) => { const r = await exec("npm", ["test"]); this.n = r.stdout || r.code; cx.notify(); });'));
  await s.press("go");
  assert.equal(s.asked("exec", "npm test")[0].answered, null);
  const t = await tried(button("go", 'cx.spawn(async (cx) => { const r = await exec("npm", ["test"]); this.n = r.stdout || r.code; cx.notify(); });'), { state: { programs: { "npm test": ["first", { code: 3 }] } } });
  await t.press("go");
  assert.equal(t.text, "Go\nfirst");
  await t.press("go");
  assert.equal(t.text, "Go\n3");
});
test("a dialog a press opens can be pressed in turn", async () => {
  const body = `render() { if (props()?.ask) return v_flex().child("Sure?").child(div().id("yes").on_click(() => { notify({ title: "Done" }); closeOverlay(props().overlay); }).child("Yes"));
    return div().id("go").on_click(() => openOverlay({ mod: "try", kind: "dialog", props: { ask: true } })).child("Delete"); }`;
  const s = await tried(body);
  await s.press("go");
  assert.deepEqual(s.controls.map((c) => c.id), ["yes"]);
  await assert.rejects(s.press("go"), /a dialog covers "go"/);
  await s.press("yes");
  assert.equal(s.asked("toast", "Done").length, 1);
  assert.equal(s.text, "Delete");
});
test("typing and keys reach the box that has the keyboard", async () => {
  const s = await tried(`init(_p, cx) { this.name = InputState.new({ placeholder: "Name" }); this.name.on("change", (_e, cx) => { this.n = this.name.value().length; cx.notify(); }); this.name.on("submit", () => { run("space.new", { name: this.name.value() }); }); this.h = cx.focus_handle(); }
  render() { return v_flex().id("root").track_focus(this.h).on_key_down((e) => { if (e.key === "down") run("app.help"); if (e.key === "escape") run("never"); }).child(Input.new(this.name)).child(String(this.n ?? 0)); }`);
  assert.deepEqual(s.controls.map((c) => [c.id, c.kind, c.words]), [["name", "text box", "Name"]]);
  await s.type("name", "Acme");
  assert.ok(s.has("4"));
  await s.key("enter");
  assert.deepEqual(s.asked("run", "space.new")[0].args, { name: "Acme" });
  await s.key("down");
  assert.equal(s.asked("run", "app.help").length, 1);
  await s.key("escape"); // a dialog's Esc is Herdr's action, no key
  assert.deepEqual([s.asked("run", "never").length, s.host.shown().length], [0, 0]);
});
// A screen with a dialog over it, whose own root (and a step inside it) may claim what closes it.
const over = (kind, el, own = "") => tried(`init(_p, cx) { this.h = cx.focus_handle(); this.box = InputState.new({}); ${own} }
  render() { if (!props()?.ask) return div().id("go").on_click(() => openOverlay({ mod: "try", kind: "${kind}", props: { ask: true } })).child("Open");
    return v_flex().id("root").track_focus(this.h).on_key_down((e) => { run("heard", { key: e.key }); })${el}.child(div().id("in").child(Input.new(this.box))).child(this.back ? "Back" : "Inside"); }`);
test("Esc and the keys that close a tab ask what has the keyboard first, then close the dialog on top", async () => {
  const left = (s) => s.host.shown().length;
  for (const key of ["escape", "cmd-w", "cmd-shift-w"]) {
    const action = { escape: "overlay.close", "cmd-w": "tab.close", "cmd-shift-w": "pane.close" }[key];
    // Claimed, without stop_propagation(), and from the text box inside: the dialog stays.
    let s = await over("dialog", `.on_action("${action}", (_e, cx) => { this.back = true; cx.notify(); })`, "if (props()?.ask) this.h.focus();");
    await s.press("go"); await s.type("in", "x"); await s.key(key);
    assert.ok(s.has("Back") && left(s) === 2, key);
    // Passed on, or never claimed: Herdr closes it, and no on_key_down hears of it.
    for (const el of [`.on_action("${action}", (_e, cx) => cx.propagate())`, ""]) { s = await over("popup", el, "if (props()?.ask) this.h.focus();"); await s.press("go"); await s.key(key); assert.deepEqual([left(s), s.asked("run").length], [1, 0], key); }
    // Nothing in the dialog took the keyboard: Herdr's own frame has it, and the mod isn't asked.
    s = await over("dialog", `.on_action("${action}", (_e, cx) => { this.back = true; cx.notify(); })`);
    await s.press("go"); await s.key(key);
    assert.equal(left(s), 1, key);
  }
  // In a window Esc is a key, and doesn't close it. In a view, the other closes the tab.
  const s = await over("window", "", "if (props()?.ask) this.h.focus();");
  await s.press("go"); await s.key("escape");
  assert.deepEqual([left(s), s.asked("run").map((a) => a.name)], [2, ["heard"]]);
  const view = await open("ws-notes");
  await view.key("cmd-w");
  assert.equal(view.asked("run", "tab.close").length, 1);
});
test("Esc goes back a level in the switcher's menu, and closes it from the first", async () => {
  const s = await open("ws-switcher");
  await s.press("ws-gear"); await s.press("ws-move");
  await s.key("escape");
  assert.ok(s.controls.some((c) => c.id === "ws-move"));
  await s.key("escape");
  assert.equal(s.asked("close", "ws-switcher (popup)").length, 1);
});
test("Enter in one line reaches the elements around it first, then the box says submit, also when they stopped it", async () => {
  const body = (stop) => `init() { this.name = InputState.new({}); this.name.on("submit", (e) => { run("submit", e); }); }
  render() { return v_flex().id("root").on_key_down((e, cx) => { run("key", { keystroke: e.keystroke }); ${stop} }).child(Input.new(this.name)); }`;
  for (const stop of ["", "cx.stop_propagation();"]) {
    const s = await tried(body(stop));
    await s.type("name", "Acme");
    await s.key("cmd-enter");
    assert.deepEqual(s.asked("run").map((a) => [a.name, a.args]), [["key", { keystroke: "cmd-enter" }], ["submit", { secondary: true, shift: false }]], `with "${stop}"`);
  }
});
test("Enter in several lines is a new line, kept from the elements around it, and then submit", async () => {
  const s = await tried(`init() { this.text = TextareaState.new({}); this.text.on("change", () => { run("change", { value: this.text.value() }); }); this.text.on("submit", (e) => { run("submit", e); }); }
  render() { return v_flex().id("root").on_key_down(() => { run("key"); }).child(Textarea.new(this.text)); }`, { head: `${HEAD}import { Textarea, TextareaState } from "gpui-base";\n` });
  await s.type("text", "One");
  await s.key("enter");
  assert.deepEqual(s.asked("run").slice(1).map((a) => [a.name, a.args]), [["change", { value: "One\n" }], ["submit", { secondary: false, shift: false }]]);
});
test("a wrong command line ends with 2 and does nothing", () => {
  for (const args of [["ws-notes", "wait", "abc"], ["ws-notes", "wait", "9000"], ["ws-notes", "pres", "x"], ["ws-notes", "press"]]) {
    const r = childProcess.spawnSync(process.execPath, [new URL("../scripts/drive.mjs", import.meta.url).pathname, ...args], { encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout], [2, ""], args.join(" "));
  }
});
test("New secret looks for the broker without an error of the stand-in's own", async () => {
  const s = await open("ws-vault");
  await s.press("v-middle");
  assert.ok(s.has("Protected broker off") && !s.has("Couldn't check"), s.text);
});
test("a double click clicks twice, the second time saying so", async () => {
  const s = await tried('render() { return div().id("card").on_mouse_down("left", (e) => { run("down", { n: e.click_count }); }).on_click((e) => { run("click", { n: e.click_count }); }).child("Card"); }');
  await s.double("card");
  assert.deepEqual(s.asked("run").map((a) => `${a.name} ${a.args.n}`), ["down 1", "click 1", "down 2", "click 2"]);
});
test("--state's programs can name the home with ~", async () => {
  const s = await tried(button("go", 'cx.spawn(async (cx) => { this.n = (await exec("du", ["-sk", `${home()}/work`])).stdout; cx.notify(); });'), { state: { programs: { "du -sk ~/work": "77" } } });
  await s.press("go");
  assert.equal(s.text, "Go\n77");
});
test("text a mod sets leaves the cursor where Herdr does: at the end of an Input, at the start of a Textarea", async () => {
  const s = await tried(`init() { this.one = InputState.new({ value: "abc" }); this.many = TextareaState.new({ value: "abc" }); }
  render() { const at = (x) => x.selected_range().start; return v_flex().child(at(this.one)).child(at(this.many)).child(div().id("set").on_click((_e, cx) => { this.one.set_value("abcdef"); this.many.set_value("abcdef"); cx.notify(); }).child("Set")).child(div().id("end").on_click((_e, cx) => { this.many.set_selected_range({ start: 6, end: 6 }); this.many.replace("!"); cx.notify(); }).child(this.many.value())); }`, { head: `${HEAD}import { TextareaState } from "gpui-base";\n` });
  assert.equal(s.text, "3\n0\nSet\nabc");
  await s.press("set");
  assert.equal(s.text, "6\n0\nSet\nabcdef");
  await s.press("end");
  assert.equal(s.text, "6\n7\nSet\nabcdef!");
});
test("a press moves the keyboard after on_mouse_down, unless that stops it", async () => {
  const s = await tried(`init(_p, cx) { this.name = InputState.new({}); this.h = cx.focus_handle(); this.name.on("blur", () => { run("blurred"); }); this.name.focus(); }
  render() { return v_flex().id("root").track_focus(this.h).child(Input.new(this.name))
    .child(div().id("keeps").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => { run("keeps", { focused: this.h.is_focused() }); }).child("Keeps"))
    .child(div().id("moves").on_mouse_down("left", () => { run("down", { focused: this.h.is_focused() }); }).on_click(() => { run("moves", { focused: this.h.is_focused() }); }).child("Moves")); }`);
  await s.press("keeps");
  assert.deepEqual(s.asked("run").map((a) => [a.name, a.args]), [["keeps", { focused: false }]]);
  await s.press("moves");
  assert.deepEqual(s.asked("run").slice(1).map((a) => a.name), ["down", "blurred", "moves"]);
  assert.deepEqual([s.asked("run", "down")[0].args, s.asked("run", "moves")[0].args], [{ focused: false }, { focused: true }]);
});
test("a left press where nothing takes the keyboard takes it from the text box; a right one, or a stopped one, doesn't", async () => {
  const s = await tried(`init() { this.name = InputState.new({}); this.name.on("blur", () => { run("blurred"); }); this.name.focus(); }
  render() { return v_flex().child(Input.new(this.name)).child(div().id("plain").on_click(() => { this.n = 1; }).on_mouse_down("right", () => {}).child("Plain")).child(div().id("stops").on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); }).on_click(() => { run("app.help"); }).child("Stops")); }`);
  await s.press("stops");
  await s.right("plain");
  assert.equal(s.asked("run", "blurred").length, 0);
  await s.press("plain");
  assert.equal(s.asked("run", "blurred").length, 1);
});
test("a mod gets at nothing of this computer's", async () => {
  for (const name of ["node:child_process", "child_process", "node:fs", "fs", "net"]) await assert.rejects(tried("render() { return div(); }", { head: `${HEAD}import * as x from "${name}";\n` }), new RegExp(`imports "${name}", which the stand-in doesn't have`));
  const s = await tried('render() { return div().child([typeof process, typeof globalThis.process, typeof Buffer].join()); }');
  assert.equal(s.text, "undefined,undefined,undefined");
  await assert.rejects(tried('init() { setTimeout(() => {}, 1); }\nrender() { return div(); }'), /`setTimeout` is not available in Herdr: use cx\.timer\.after/);
});
test("nothing is started or written for real: a push, a merge and a delete are only listed", async () => {
  const was = {}, called = [];
  for (const k of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) { was[k] = childProcess[k]; childProcess[k] = (...a) => { called.push([k, a[0]]); throw new Error(`${k} was called`); }; }
  try {
    const s = await tried(button("go", 'cx.spawn(async () => { await writeTextFile(`${home()}/a.txt`, "x", null); await exec("git", ["push", "--force"]); await exec("gh", ["pr", "merge", "1"]); await exec("rm", ["-rf", home()]); });'));
    await s.press("go");
    assert.deepEqual(s.asked("exec").map((a) => a.text), ["git push --force", "gh pr merge 1", "rm -rf ~"]);
    const w = await open("ws-worktrees");
    await w.press("rm-~/work/acme/api.wt/totals");
    await w.press("wt-remove-go");
    assert.deepEqual(called, []);
  } finally { Object.assign(childProcess, was); }
});
test("Node itself, told to allow reading this checkout and nothing else, lets a whole run through", () => {
  const root = realpathSync(new URL("..", import.meta.url)), flag = process.allowedNodeEnvironmentFlags.has("--permission") ? "--permission" : "--experimental-permission";
  const r = childProcess.spawnSync(process.execPath, [flag, `--allow-fs-read=${root}/*`, "--allow-worker", "--no-warnings", join(root, "scripts/drive.mjs"), "ws-worktrees", "press", "rm-~/work/acme/api.wt/totals", "press", "wt-remove-go"], { encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /exec +git -C ~\/work\/acme\/api worktree remove/);
});
test("two runs share nothing", async () => {
  const [a, b] = await Promise.all([open("ws-notes"), open("ws-notes", { workspace: "blog" })]);
  await a.press("note-new");
  await a.type("editor", "Only here");
  assert.ok(a.has("Only here") && a.has("3 notes"));
  assert.ok(b.has("Blog notes") && b.has("1 note") && !b.has("Only here"));
});
test("the demo has a card in every column, a spec that waits, a worktree behind main and an agent that waits", async () => {
  const board = await open("ws-board");
  for (const col of ["Backlog 1", "Todo 1", "Doing 1", "Review 1", "Done 1"]) assert.ok(board.has(col), col);
  const blog = await open("ws-board", { workspace: "blog" });
  for (const col of ["Backlog 1", "Todo 1", "Doing 1", "Review 1", "Done 1"]) assert.ok(blog.has(col), col);
  const bell = await open("ws-notifications");
  assert.ok(bell.has("1 needs you"));
  const specs = await open("ws-specs");
  await specs.press("specs-tab-specs");
  assert.ok(specs.has("Waiting for you 1"));
});
test("--state replaces the demo, or adds to it with keep", async () => {
  const mine = { files: { "~/.herdr/workspaces/shop/workspace.jsonc": '{ "name": "Shop", "root": "~/work/shop", "folders": ["till"] }', "~/.herdr/workspaces/shop/tasks/a.md": "---\nid: A-1\ntitle: Count the till\nstatus: todo\n---\n" }, workspace: "shop" };
  const s = await open("ws-board", { state: mine });
  assert.ok(s.has("Count the till") && !s.has("Send a receipt"));
  const more = await open("ws-board", { state: { keep: true, files: { "~/.herdr/workspaces/acme/tasks/x.md": "---\nid: X-1\ntitle: One more\nstatus: todo\n---\n" } } });
  assert.ok(more.has("One more") && more.has("Send a receipt"));
});
