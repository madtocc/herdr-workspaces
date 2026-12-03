// Notes linked secrets' uses in Secrets, for the session's daemon: a short-lived child, so the
// daemon never waits on Secrets' lock (it waits by blocking its whole process; a command may, a
// daemon filling paused requests can't). Reads one batch on stdin, as JSON:
//   { found: [{ name, entry: { name, scope, tier } }], target, who: { ws, agent, terminal } }
// (names and hosts only, never a value) and writes lastUsed* on each entry and a usage.jsonl line
// for each, under the lock. Exit 0 once written, 1 when it couldn't be.
import fs from "node:fs";
import { withLock } from "../vault/base.js";
import { readMeta, writeMeta, appendUsage } from "../vault/store.js";

let job;
try {
  job = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {
  process.exit(2);
}
const at = Date.now();
const found = Array.isArray(job.found) ? job.found.filter((f) => f && f.entry && f.entry.scope && f.entry.name) : [];
const who = job.who || {};
try {
  await withLock(() => {
    const entries = readMeta();
    for (const { entry } of found) {
      const e = entries.find((x) => x.scope === entry.scope && x.name === entry.name);
      if (!e) continue;
      e.lastUsedAt = at;
      e.lastUsedBy = who.agent || who.terminal || null;
      e.lastUsedFor = job.target || null;
    }
    writeMeta(entries);
    for (const { entry } of found) {
      if (entry.tier !== "standard") continue;
      appendUsage({ at, name: entry.name, scope: entry.scope, tier: "standard", via: "browser", target: job.target || null, ws: who.ws || null, agent: who.agent || null, terminal: who.terminal || null, ok: true });
    }
  });
  process.exit(0);
} catch {
  process.exit(1);
}
