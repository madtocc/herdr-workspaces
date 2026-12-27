// The switcher's dialogs, drawn and pressed with scripts/drive.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";

test("New space asks for its folder also with no workspace chosen", async () => {
  const screen = await open("ws-new-menu", { state: "empty" });
  await screen.press("space-in");
  assert.equal(screen.control("folderIn").kind, "text box");
  assert.ok(screen.has("Shows under All spaces."));
});

// Two workspaces with the same repo: by its folder alone a new space there is Acme's.
const start = (space, tab, who, name = "reviewer") => ({ address: `t-${tab}`, state: "live", labels: { "herdr.space": space, "herdr.tab": tab, "ws.phone": who, "ws.phone.name": name } });
const BY = "p0123456789/0123456789abcdef";
const shop = (id, tabs = [{ id: `tb-${id}`, index: 1, name: "1", named: false, active: true, panes: 1 }]) => ({ id, index: 1, name: "shop", named: false, folder: "/srv/shared/shop", machine: null, active: false, tabs });
const both = (more) => ({
  keep: true, panes: [], agents: [],
  files: Object.fromEntries([["acme", "Acme"], ["blog", "Blog"]].map(([id, name]) => [`~/.herdr/workspaces/${id}/workspace.jsonc`, JSON.stringify({ name, root: `~/work/${id}`, folders: ["/srv/shared/shop"] })])),
  ...more,
});

test("A session that a phone started: its space joins the workspace that was chosen, its tab gets its name, the space keeps its own", async () => {
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s-phone"), shop("s-plain"), shop("s-gone")], terminals: [start("s-phone", "tb-s-phone", `blog/${BY}`), start("s-gone", "tb-s-gone", `nowhere/${BY}`), start("s-plain", "tb-s-plain", "blog")] }) });
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  const assigned = screen.shared("workspaces.assigned");
  assert.equal(assigned["s-phone"], "blog");
  assert.equal(assigned["s-plain"], "acme", "a label that isn't exactly so is none");
  assert.equal(assigned["s-gone"], "acme", "a workspace that isn't there");
  assert.equal(screen.asked("run", /tab\.rename.*tb-s-phone.*reviewer/).length, 1);
  assert.equal(screen.asked("run", /space\.rename/).length, 0);
});

test("A phone's session in a space that has a workspace, or is kept out of all, moves nothing, and a tab's own name stays", async () => {
  const named = [{ id: "tb-a", index: 1, name: "mine", named: true, active: true, panes: 1 }];
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s-a", named), shop("s-out"), shop("s-new")], terminals: [start("s-a", "tb-a", `blog/${BY}`), start("s-out", "tb-s-out", `blog/${BY}`)], shared: { "workspaces.assigned": { "s-a": "acme", "s-out": false } } }) });
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  assert.deepEqual({ ...screen.shared("workspaces.assigned") }, { "s-a": "acme", "s-out": false, "s-new": "acme" });
  assert.equal(screen.asked("run", /tab\.rename.*tb-a/).length, 0);
});

test("Pictures from a phone: once a day the command that takes away old ones is asked, also with the phone's part off", async () => {
  const files = { "~/.herdr/phone/switch": "off\n", "~/.herdr/phone/pictures/p0123456789/0123456789abcdef.json": "{}" };
  const tidied = async (more) => { const screen = await open("ws-switcher", { state: { keep: true, ...more } }); for (let i = 0; i < 4; i++) await screen.wait(5000); return screen.asked("exec", /herdr-ws-phone.*--tidy/).length; };
  assert.equal(await tidied({ files }), 1);
  assert.equal(await tidied({ files: { "~/.herdr/phone/switch": "on\n" } }), 0, "no pictures, nothing to ask");
});

// A name a phone gave a session (namefacts.js): the window puts it on the tab or pane that Rename there would name, and says so.
const AT = "0123456789abcdef", IN = `ws.name.in=${AT}`;
const given = (terminal, name = "Login", more = {}) => ({ address: terminal, state: "live", labels: { "ws.name": name, "ws.name.at": AT, ...more } });
const pane = (terminal, name = null, tab = "tb1") => ({ pane: `p-${terminal}`, terminal, tab, name });
const named = async (terminals, panes, { count = panes.length, more = {} } = {}) => {
  const tabs = [{ id: "tb1", index: 1, name: "old", named: true, active: true, panes: count }];
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s1", tabs)], terminals, panes, ...more }) });
  for (let i = 0; i < 6; i++) await screen.wait(5000);
  return { runs: screen.asked("run", /(tab|pane)\.rename/).map((a) => JSON.stringify(a)), acks: screen.asked("exec", /ws\.name\.in=/), execs: screen.asked("exec").map((a) => JSON.stringify(a)) };
};

test("A name from a phone: the only pane of its tab names the tab, once; then the window says it's there, three times at most", async () => {
  const { runs, acks, execs } = await named([given("t1", "$(Login) 'x'")], [pane("t1")]);
  assert.equal(runs.length, 1);
  assert.match(runs[0], /tab\.rename.*tb1.*\$\(Login\) 'x'/);
  assert.equal(acks.length, 3, "nobody changes the label here, so it's tried three times and no more");
  assert.ok(JSON.stringify(acks[0]).includes(IN));
  assert.equal(execs.some((e) => e.includes("Login")), false, "the name never goes to a program");
});

test("A name from a phone: beside another pane it names the pane, and so it does a pane that has a name", async () => {
  const two = await named([given("t1")], [pane("t1"), pane("t2")]);
  assert.equal(two.runs.length, 1);
  assert.match(two.runs[0], /pane\.rename.*p-t1.*Login/);
  const own = await named([given("t1")], [pane("t1", "server")]);
  assert.equal(own.runs.length, 1);
  assert.match(own.runs[0], /pane\.rename.*p-t1.*Login/);
});

test("A name taken away: the pane's name where it has one, else its tab's, however many panes that holds", async () => {
  // Which of the two it is was settled when it was asked (ws.name.off), by what the phone showed.
  const which = async (panes, off) => (await named([given("t1", "", off ? { "ws.name.off": off } : {})], panes)).runs.map((r) => /(tab|pane)\.rename/.exec(r)[0]);
  assert.deepEqual(await which([pane("t1")], "tab"), ["tab.rename"]);
  assert.deepEqual(await which([pane("t1"), pane("t2")], "tab"), ["tab.rename"]);
  assert.deepEqual(await which([pane("t1", "server")], "pane"), ["pane.rename"]);
  assert.deepEqual(await which([pane("t1", "server"), pane("t2")], "pane"), ["pane.rename"]);
  assert.deepEqual(await which([pane("t1", "server"), pane("t2")], "tab"), ["tab.rename"], "the pane's stays");
  assert.deepEqual(await which([pane("t1"), pane("t2")], "pane"), [], "it's gone already");
  assert.deepEqual(await which([pane("t1", "server"), pane("t2")], "both"), ["pane.rename", "tab.rename"]);
  assert.deepEqual(await which([pane("t1", "server")]), [], "nothing says whose: nothing is taken");
  assert.deepEqual(await which([pane("t1", "server")], "all"), []);
});

test("A name that's in isn't put on again, so what the Mac names after it stays", async () => {
  const { runs, acks } = await named([given("t1", "Login", { "ws.name.in": AT })], [pane("t1")]);
  assert.equal(runs.length, 0);
  assert.equal(acks.length, 0);
});

test("A name from a phone with no pane, on another machine, or before this computer's layout is read: nothing runs", async () => {
  for (const x of [await named([given("t1")], []), await named([given("box/t1")], [pane("box/t1")]), await named([given("t1")], [pane("t1")], { more: { machines: [{ name: null, layout: "loading" }] } })]) {
    assert.equal(x.runs.length, 0);
    assert.equal(x.acks.length, 0);
  }
});

test("A phone's start that was named before the window opened keeps the given name", async () => {
  const t = { address: "t1", state: "live", labels: { ...start("s1", "tb1", `blog/${BY}`).labels, "ws.name": "Login", "ws.name.at": AT } };
  const tabs = [{ id: "tb1", index: 1, name: "1", named: false, active: true, panes: 1 }];
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s1", tabs)], terminals: [t], panes: [pane("t1")] }) });
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  assert.equal(screen.asked("run", /tab\.rename.*reviewer/).length, 0);
  assert.equal(screen.asked("run", /tab\.rename.*Login/).length, 1);
});

test("The tab of an automation's run that a phone named keeps that name too", async () => {
  const tabs = [{ id: "tb1", index: 1, name: "Login", named: true, active: true, panes: 1 }];
  const runs = [{ id: "r1", adopt: true, space: "s1", tab: "tb1", name: "Nightly", ws: "acme" }];
  const asks = async (labels) => {
    const screen = await open("ws-switcher", { state: both({ spaces: [shop("s1", tabs)], shared: { "workspaces.automation.runs": runs }, terminals: [{ address: "t1", state: "live", labels: { "herdr.space": "s1", "herdr.tab": "tb1", ...labels } }] }) });
    for (let i = 0; i < 4; i++) await screen.wait(5000);
    return screen.asked("run", /tab\.rename.*Nightly/).length;
  };
  assert.equal(await asks({}), 1, "as ever");
  assert.equal(await asks({ "ws.name": "Login", "ws.name.at": AT, "ws.name.in": AT }), 0);
});
