// The tab bar's run buttons beside a phone's: one start at a time, and a run from a phone counts in the space at its folder.
import test from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { exitsUnsure } from "../mods/ws-tabs/runfacts.js";

const files = {
  "~/.herdr/workspaces/acme/commands.json": '{ "commands": [ { "id": "web", "name": "Web", "command": "npm run dev", "folderMode": "space" } ] }',
  "~/.herdr/workspaces/.run-commands.json": '{ "acme/web": "npm run dev" }',
};
const bar = (more = {}) => open("ws-tabs", { state: { keep: true, files, ...more }, workspace: "acme" });
const said = async (state) => { const s = await bar(state); await s.press("run-web"); await s.wait(5000); return { s, said: s.asked().map((a) => `${a.kind} ${a.text} ${a.full ?? ""}`).join("\n") }; };

test("a click takes the button's lock, starts it and gives the lock back", async () => {
  const { said: all } = await said({ programs: { "herdr-ws-once card": "", "hc run": { stdout: '{"address":"t90"}' } } });
  const at = [/once card take acme run-web/, /ws\.run=acme\/web/, /once card free acme run-web/].map((x) => all.search(x));
  assert.ok(at.every((n) => n >= 0) && at[0] < at[1] && at[1] < at[2], `${at} ${all.slice(0, 3000)}`);
});
test("it starts nothing while a phone starts the same button, and says so", async () => {
  const { said: all } = await said({ programs: { "herdr-ws-once card take": { code: 75, stdout: `phone preparing ${Date.now()} -\n` } } });
  assert.match(all, /Web is being started from a phone/);
  assert.doesNotMatch(all, /ws\.run=acme/);
});
test("a run from a phone, in a folder that has a space by now, is the button's there", async () => {
  const probe = await bar(), sp = probe.host.state?.spaces?.find((x) => x.active) ?? null;
  assert.ok(sp?.folder, "the shown space");
  const real = "/real/of/it", t = (at) => ({ address: "t90", id: "t90", state: "live", argv: ["sh"], labels: { "ws.drawer": "acme", "ws.run": "acme/web", "ws.run.at": at }, cwd: real, pid: 10, foreground: { pid: 11, name: "node", argv: ["node"] }, created_ms: 1 });
  const look = async (at) => { const s = await bar({ terminals: [t(at)], programs: { 'sh -c cd "$1" && pwd -P': { stdout: `${real}\n` } } }); await s.wait(3000); await s.press("run-web"); await s.wait(2000); return s.asked("exec", /ws\.run=acme\/web/).length; };
  assert.equal(await look(real), 0, "a click shows it");
  assert.equal(await look("/real/of/another"), 1, "a click starts one here");
});
test("a Restart has the button's lock from before the stop, and stops nothing while a phone has it", async () => {
  const runs = { address: "t90", id: "t90", state: "live", argv: ["sh"], cwd: "/x", pid: 10, foreground: { pid: 11, name: "node", argv: ["node"] }, created_ms: 1 };
  const restart = async (take) => {
    const probe = await bar(), sp = probe.host.state.spaces.find((x) => x.active), labels = { "ws.drawer": "acme", "ws.run": "acme/web", "ws.run.space": sp.id };
    const s = await bar({ terminals: [{ ...runs, labels }], programs: { "herdr-ws-once card take": take, "herdr-ws-once card free": "", "hc keys": "" } });
    await s.wait(1000);
    await s.right("run-web");
    await s.press(s.controls.find((c) => /Restart/.test(`${c.words} ${c.tip}`)).id);
    for (let i = 0; i < 5; i++) await s.wait(5000);
    return s.asked().map((a) => `${a.kind} ${a.text} ${a.full ?? ""}`).join("\n");
  };
  const all = await restart(""), at = [/once card take acme run-web/, /keys.*t90.*ctrl\+c/, /once card free acme run-web/].map((x) => all.search(x));
  assert.ok(at.every((n) => n >= 0) && at[0] < at[1] && at[1] < at[2], `${at} ${all.slice(-3000)}`);
  const none = await restart({ code: 75, stdout: `phone preparing ${Date.now()} -\n` });
  assert.match(none, /Web is being started from a phone/);
  assert.doesNotMatch(none, /ctrl\+c/);
});
test("a start that a window holds in another space is said, too", async () => {
  const { said: all } = await said({ programs: { "herdr-ws-once card take": { code: 75, stdout: `window preparing ${Date.now()} -\n` } } });
  assert.match(all, /Web is still starting/);
  assert.doesNotMatch(all, /ws\.run=acme/);
});

// The Run menu: every entry of it, and of each button's own menu as it is idle, running and failed.
const two = { ...files, "~/.herdr/workspaces/acme/commands.json": '{ "commands": [ { "id": "web", "name": "Web", "command": "npm run dev", "folderMode": "space" }, { "id": "db", "name": "DB", "command": "make db", "folderMode": "space" } ] }', "~/.herdr/workspaces/.run-commands.json": '{ "acme/web": "npm run dev", "acme/db": "make db" }' };
async function menu(how) {
  const probe = await bar(), sp = probe.host.state.spaces.find((x) => x.active), front = how === "running" ? { pid: 11, name: "node", argv: ["node"] } : { pid: 10, name: "sh", argv: ["sh"] };
  const t = { address: "t90", id: "t90", state: "live", argv: ["sh"], labels: { "ws.drawer": "acme", "ws.run": "acme/web", "ws.run.space": sp.id }, cwd: "/x", pid: 10, foreground: front, created_ms: 1 };
  const s = await bar({ files: { ...two, ...(how === "failed" && { "~/.herdr/cache/run-buttons/t90.exit": "1 5\n" }) }, ...(how !== "idle" && { terminals: [t] }), programs: { "herdr-ws-once card": "", "hc keys": "", "hc run": { stdout: '{"address":"t91"}' } } });
  await s.wait(1000);
  await s.press("run-menu-button");
  return s;
}
const wrong = (s) => s.asked().map((a) => `${a.kind} ${a.text} ${a.full ?? ""}`).filter((l) => /is not (defined|a function)|didn't move|Cannot read|ReferenceError|TypeError/.test(l));
const order = (s) => JSON.parse(s.file("~/.herdr/workspaces/acme/commands.json")).commands.map((c) => c.id);
const ids = (s, re) => s.controls.filter((c) => re.test(c.id) && !c.off).map((c) => c.id);
test("each entry of the Run menu can be pressed, and moving a button moves it", { timeout: 60000 }, async () => {
  const seen = new Set();
  for (const how of ["idle", "running", "failed"]) {
    const top = ids(await menu(how), /^run-(row|more|stop|restart|new|edit-file)/);
    assert.ok(top.includes("run-row-web") && top.includes("run-more-db") && top.includes("run-new") && top.includes("run-edit-file"), `${how}: ${top}`);
    for (const id of top) { const s = await menu(how); await s.press(id); await s.wait(1500); assert.deepEqual(wrong(s), [], `${how} ${id}`); }
    const drill = async (b) => { const s = await menu(how); await s.press(`run-more-${b}`); return s; };
    for (const b of ["web", "db"]) for (const id of ids(await drill(b), /^run-(drill|menu-back)/)) {
      const s = await drill(b); await s.press(id); await s.wait(1500); seen.add(id.replace("run-drill-", ""));
      assert.deepEqual(wrong(s), [], `${how} ${b} ${id}`);
    }
    const down = await drill("web"); await down.press("run-drill-down"); await down.wait(1500); assert.deepEqual(order(down), ["db", "web"], how);
    const up = await drill("db"); await up.press("run-drill-up"); await up.wait(1500); assert.deepEqual(order(up), ["db", "web"], how);
  }
  for (const id of ["run", "edit", "up", "down", "stop", "restart", "another", "show", "again", "run-menu-back"]) assert.ok(seen.has(id), `${id} wasn't there: ${[...seen]}`);
});
test("a run that ended before anybody saw it run is looked at once more", () => {
  const t = { address: "t1", state: "live", pid: 1, foreground: { pid: 1 }, labels: { "ws.run": "acme/web" } }, now = 100000;
  assert.equal(exitsUnsure([t], { t1: "running 5\n" }, { t1: now - 1000 }, now), true);
  assert.equal(exitsUnsure([t], { t1: "1 5\n" }, { t1: now - 1000 }, now), false);
  assert.equal(exitsUnsure([t], {}, { t1: now - 60000 }, now), false);
});
