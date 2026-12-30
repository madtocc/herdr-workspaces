// The Mac's page of an always-on agent: a message from a phone that met the day's limit says so in a line of its own, with Try again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import * as F from "../mods/ws-switcher/alwaysfacts.js";

const NOW = Date.parse("2026-03-04T10:00:00Z"), FOLDER = "~/.herdr/always-on/acme/watcher";
const agent = { ...F.newAgent({ ws: "acme", name: "Watcher", preset: "watcher", id: "watcher", gen: "g1" }), mode: "live", sources: [], watches: [F.newWatch({ id: "w", instruction: "what fails", sources: [] })] };
function page(turns) {
  const st = F.stateFor(agent), chat = { ...F.emptyChat(agent), turns };
  return open("ws-always", { state: { keep: true, now: NOW, files: { "~/.herdr/always-on/acme/agents.json": F.serializeAgentsFile({ ...F.emptyAgentsFile(), agents: [agent] }), [`${FOLDER}/state.json`]: F.serializeState(st), [`${FOLDER}/chat.json`]: F.serializeChat(chat) },
    shared: { "workspaces.screen": { screen: "agent" }, "workspaces.switcher.alive": { at: NOW }, [F.OPEN_KEY]: { ws: "acme", agent: "watcher", at: NOW }, [F.STORE_KEY]: { at: NOW, ws: { acme: { agents: [F.projectAgent(agent, { live: st }, { now: NOW, hashes: {} })] } } } } } });
}
const me = (id, text) => ({ id, role: "me", kind: "ask", text, at: NOW - 60000 }), it = (id, more) => ({ id: `${id}-a`, role: "agent", kind: "ask", at: NOW - 50000, ...more });

test("a message that met the limit has its own line, and Try again also with others after it", async () => {
  const s = await page([me("p-1", "Is it red?"), it("p-1", { text: "The sentence for a phone", error: true, why: "limit" }), me("w-1", "Hello"), it("w-1", { text: "Good morning." })]);
  for (let i = 0; i < 6 && !s.has("Good morning."); i++) await s.wait(500);
  assert.ok(s.has("Not answered: the day's limit was used up"), s.text);
  assert.ok(!s.has("The sentence for a phone"));
  await s.press("setup-turn-1-again");
  const sent = s.asked("write", "/.chat-in/").map((x) => JSON.parse(x.content));
  assert.deepEqual(sent.map((x) => [x.kind, x.turn, x.from]), [["retry", "p-1", undefined]]);
});
test("what went wrong otherwise is said as before, with Try again on the last one alone", async () => {
  const s = await page([me("w-1", "One"), it("w-1", { text: "No answer came back", error: true }), me("w-2", "Two"), it("w-2", { text: "It ended", error: true })]);
  for (let i = 0; i < 6 && !s.has("It ended"); i++) await s.wait(500);
  assert.ok(s.has("No answer came back") && !s.has("Not answered:"), s.text);
  assert.deepEqual(s.controls.map((c) => c.id).filter((id) => /-again$/.test(id)), ["setup-turn-3-again"]);
});
