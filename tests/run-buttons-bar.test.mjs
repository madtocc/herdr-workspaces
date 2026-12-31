// The tab bar's run buttons beside a phone's: one start at a time, and a run from a phone counts in the space at its folder.
import test from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";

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
