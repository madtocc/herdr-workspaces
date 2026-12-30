// What the Mac's part hears of Herdr's engine (phone/engine.js) in the moment in which it begins to listen.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Engine } from "../mods/ws-switcher/phone/engine.js";
import { until } from "./phone-start-world.mjs";

test("what changes right behind the engine's list, in one piece with it, isn't lost under that list", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "engine-"))), sock = `${dir}/e.sock`, line = (o) => `${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`;
  const terminal = (address, name) => ({ address, state: "live", created_ms: 1766480000000, pid: 101, cwd: dir, argv: ["claude"], labels: {}, foreground: { pid: 5001, name, cwd: dir }, turn: 0, status: null });
  const event = (type, terminal, data) => line({ method: "event", params: { type, terminal, data } });
  const server = net.createServer((s) => {
    let held = "";
    s.on("error", () => {});
    s.on("data", (b) => {
      const all = (held + b).split("\n");
      held = all.pop();
      for (const { id, method } of all.map((l) => JSON.parse(l))) {
        if (method === "hello") s.write(line({ id, result: { generation: 1 } }));
        else if (method === "doc.get") s.write(line({ id, result: { value: { spaces: [] } } }));
        // One begins, one asks something and one is gone, all before anybody had a turn since the list.
        else if (method === "events.subscribe") s.write(line({ id, result: { terminals: [terminal("t1", "claude"), terminal("t2", "claude")] } }) + event("created", "t3", terminal("t3", "codex")) + event("status", "t1", { status: { state: "blocked", app: "claude-code" }, status_ms: 1 }) + event("finished", "t2"));
      }
    });
  });
  await new Promise((r) => server.listen(sock, r));
  const engine = new Engine({ socket: () => sock });
  try {
    engine.start();
    await until(() => engine.state === "running");
    assert.deepEqual([...engine.terminals.values()].map((t) => [t.id, t.live, t.program, t.status?.state ?? null]), [["t1", true, "claude", "blocked"], ["t2", false, "claude", null], ["t3", true, "codex", null]]);
  } finally { engine.stop(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
