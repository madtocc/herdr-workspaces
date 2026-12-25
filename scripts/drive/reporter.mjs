// What scripts/check.sh prints of the tests in tests/: nothing for one that passes, and for one that fails a line with
// the test, the screen it was on after which step (drive.mjs says so under DRIVE_TRACE) and what was expected.
import { basename } from "node:path";

const one = (s, n = 400) => { const l = String(s).replace(/\s+/g, " ").trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l; };
export default async function* reporter(events) {
  let at = "";
  for await (const { type, data } of events) {
    if (type === "test:stdout" || type === "test:stderr") { for (const l of String(data.message).split("\n")) { if (l.startsWith("drive> ")) at = l.slice(7); else if (type === "test:stderr" && l.trim()) yield `${l}\n`; } continue; }
    if (type !== "test:fail" || data.details?.error?.failureType === "subtestsFailed") continue;
    const e = data.details?.error, c = e?.cause ?? e, file = basename(data.file ?? data.name);
    const want = c?.code === "ERR_ASSERTION" && c.expected !== undefined && !(c.message ?? "").includes("Input:") ? ` (expected ${one(typeof c.expected === "string" ? JSON.stringify(c.expected) : c.expected, 160)}, got ${one(typeof c.actual === "string" ? JSON.stringify(c.actual) : c.actual, 160)})` : "";
    yield `check: tests/${file}, "${data.name}"${at ? `: ${at}` : ""}: ${one(c?.message ?? c)}${want} — run: node --test tests/${file}\n`;
  }
}
