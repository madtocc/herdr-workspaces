// What a phone reads of a conversation: a line of Claude Code's file as the phone's rows have it.
import test from "node:test";
import assert from "node:assert/strict";
import { kindOf, newReader } from "../mods/ws-switcher/phone/chatclaude.js";
import { isSecretName, mask } from "../mods/ws-switcher/phone/secret.js";

// The line under which a phone says that something in the background ended.
function ended(summary) {
  const content = `<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>${summary}</summary>\n</task-notification>`;
  const line = Buffer.from(JSON.stringify({ type: "user", uuid: "u1", parentUuid: null, sessionId: "s1", timestamp: "2026-01-01T10:00:00.000Z", origin: { kind: "task-notification" }, message: { role: "user", content } }));
  return newReader({ by: { who: "person" }, isSecretName, mask }).eventsOf(kindOf(line), line, 0).find((e) => e.e === "told")?.line;
}

test("a command with a name of its own keeps it", () => {
  assert.equal(ended('Background command "Dev server" completed (exit code 0)'), 'Background command "Dev server" completed (exit code 0)');
  assert.equal(ended('Background command "Look for "cart"" failed with exit code 1'), 'Background command "Look for "cart"" failed with exit code 1');
  assert.equal(ended("Tests"), "Tests");
});
test("a script stands there with its first line, and with its signs as they were typed", () => {
  assert.equal(ended(`Background command "python3 - &lt;&lt;'E'\nimport os\ns = open("a").read() &amp;&amp; 1\nE\ntail -14 a.md" completed (exit code 0)`), `Background command "python3 - <<'E' …" completed (exit code 0)`);
  assert.equal(ended('Background command "echo &amp;lt;" completed'), 'Background command "echo &lt;" completed');
  const long = ended(`Background command "${"cd /work/acme && npm test; ".repeat(20)}" completed (exit code 0)`);
  assert.ok(long.length < 140 && /…" completed \(exit code 0\)$/.test(long), long);
});
test("a key in it is dots, also where the line is cut", () => {
  const key = `ghp_${"a1B2".repeat(9)}`;
  for (const before of ["", "x ".repeat(20), "x ".repeat(35)]) {
    const line = ended(`Background command "${before}curl -H ${key} example.com\nls" completed (exit code 0)`);
    assert.ok(!line.includes("a1B2") && !line.includes("ghp_"), line);
  }
});
