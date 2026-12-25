// Asks the person at the Mac for Touch ID or the Mac's password, in macOS's own window. Only the reason is ours.
// The worker asks, never the page: a page that asked and then told the worker could be played by any program.
//
// macOS's osascript shows it, so nothing has to be built on the person's Mac, and the window names it.
// Seen on a Mac: the window comes, also when launchd started the asker, it calls the asker osascript, and it closes when
// the asker is stopped. All of the asking is in this file so that it can change alone.

import { spawn } from "node:child_process";

export const WAIT = 120000;

// Policy 2: Touch ID, or the password. canEvaluatePolicy shows nothing; -5 is an account without a password.
const SCRIPT = `
ObjC.import("LocalAuthentication");
function run(argv) {
  const c = $.LAContext.alloc.init, e = Ref();
  if (!c.canEvaluatePolicyError(2, e)) return JSON.stringify({ can: false, code: Number(e[0].code) });
  const until = Date.now() + Number(argv[1]);
  let said = null;
  c.evaluatePolicyLocalizedReasonReply(2, $(argv[0]), (ok, e) => {
    said = { can: true, ok: Boolean(ok), code: !ok && e && e.code !== undefined ? Number(e.code) : null };
  });
  while (said === null && Date.now() < until) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05));
  if (said === null) { c.invalidate; said = { can: true, ok: false, code: "late" }; }
  return JSON.stringify(said);
}`;

const NO_PASSWORD = -5;

// What its answer means: { ok: true }, or why not: "refused" (cancelled, wrong, too late), "password" (the account has
// none) or "cant" (macOS can't ask for another reason).
export function verdict(text) {
  let o = null;
  try { o = JSON.parse(text); } catch {}
  if (o?.can === true && o.ok === true) return { ok: true };
  if (o?.code === NO_PASSWORD) return { ok: false, why: "password" };
  return { ok: false, why: o?.can === true ? "refused" : "cant" };
}

// signal: stops the asking (Cancel on the page). Then it's refused, whatever the window does.
export function ask({ reason = "add a phone", wait = WAIT, signal } = {}) {
  return new Promise((done) => {
    let out = "";
    const p = spawn("/usr/bin/osascript", ["-l", "JavaScript", "-e", SCRIPT, reason, String(wait)], { stdio: ["ignore", "pipe", "ignore"] });
    const end = (v) => { clearTimeout(late); signal?.removeEventListener("abort", stop); done(v); };
    const stop = () => { p.kill(); end({ ok: false, why: "refused" }); };
    const late = setTimeout(stop, wait + 5000);
    signal?.addEventListener("abort", stop);
    if (signal?.aborted) return stop();
    p.stdout.on("data", (b) => { out += b; });
    p.on("error", () => end({ ok: false, why: "cant" }));
    p.on("close", () => end(verdict(out)));
  });
}
