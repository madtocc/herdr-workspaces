#!/usr/bin/env node
// Claude asks this before and after each call of the agent in the browser (maker.js starts it so). The agent only says
// "the next one": here is decided what runs. A call is let through with Herdr's own input in place of the agent's, in the
// tab this run opened, and any other call is refused before it reaches the browser. So whatever a page or a script says,
// the agent can do these steps and nothing else.
//
//   hook.js <run folder>     the event as JSON on stdin; plan.json is maker.js's, run.json is kept here
//
// A file called "stop" in the run folder (the time it was asked, voices/brave writes it): nothing is let through any
// more but closing the tab this run opened.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { arrived, names, settled } from "./downloads.js";
import { PAGE, STEPS, answerIn, codeOf, newTabIn, tabsIn, textIn } from "./steps.js";

const B = "mcp__claude-in-chrome__";
export const fresh = () => ({ next: "tabs", had: null, tab: null, stop: null, before: null, pressed: null, saved: false, closed: false, calls: 0, stops: 0, closing: 0, times: [] });
const CALLS_MAX = 80;
const SAVE_MS = 10e3;   // a speech that's done just as time runs out is still saved
const BUSY_MS = 90e3;   // a call that never ended doesn't hold up the ones after it for longer
const STOPS_MAX = 5;   // in a row, without a call in between
const HOW = { tabs: () => "call tabs_context_mcp", create: () => "call tabs_create_mcp", open: (s) => `call navigate with url "${PAGE}" and tabId ${s.tab}`,
  close: (s) => `call tabs_close_mcp with tabId ${s.tab}, the tab this job opened`, done: () => "everything is done, answer \"done\"" };
// What each step in the page is for, so the agent knows what it's asked to run.
const DOES = { look: "opens an empty speech dialog", blocks: "fills in the script's turns", styles: "sets how each turn is spoken", run: "makes the speech", wait: "waits for the speech, which takes a minute or two, so it's asked for again and again: that's how it's meant to go", save: "saves the speech as a file" };
const howTo = (s) => (HOW[s.next] ? HOW[s.next](s) : `call javascript_tool with action "javascript_exec", tabId ${s.tab} and text "herdr: ${s.next}" (it ${DOES[s.next]})`);

// Asked to stop: the only step left is closing the tab, when this run has one that's still its own.
function halt(s) {
  if (["close", "done"].includes(s.next)) return;
  s.stop ??= "stopped";
  s.next = s.tab == null || s.closed ? "done" : "close";
}

// Before a call: { allow: input } or { deny: words }. Changes s.
export function before(s, plan, tool, now) {
  s.calls++; s.stops = 0;
  if (plan.stopped) halt(s);
  // Time's up, or it goes in circles: what was opened is closed, nothing else.
  if ((now > plan.deadline + (s.next === "save" ? SAVE_MS : 0) || s.calls > CALLS_MAX) && !["close", "done"].includes(s.next)) { s.stop ??= "slow"; s.next = s.tab == null ? "done" : "close"; }
  // A try-out that stops before a step (HERDR_LISTEN_UNTIL=run: the page is filled in and nothing is sent).
  if (plan.until && s.next === plan.until) s.next = "close";
  const no = { deny: `Not this one. Next: ${howTo(s)}.` };
  if (tool === `${B}tabs_context_mcp`) return s.next === "tabs" ? { allow: { createIfEmpty: s.had !== null } } : no;
  if (tool === `${B}tabs_create_mcp`) return s.next === "create" ? { allow: {} } : no;
  if (tool === `${B}navigate`) return s.next === "open" ? { allow: { url: PAGE, tabId: s.tab } } : no;
  if (tool === `${B}tabs_close_mcp`) return s.next === "close" ? { allow: { tabId: s.tab } } : no;
  if (tool === `${B}javascript_tool`) return STEPS.includes(s.next) ? { allow: { action: "javascript_exec", tabId: s.tab, text: codeOf(s.next, plan) } } : no;
  return no;
}
// After a call: what it gave decides the next one. Changes s and answers with the words the agent gets.
export function after(s, tool, response, failed = false, stopped = false) {
  const over = (code) => { s.stop ??= code; s.next = s.tab == null ? "done" : "close"; };
  if (tool === `${B}tabs_context_mcp`) {
    const tabs = tabsIn(response);
    if (tabs === null) over("extension");
    else if (s.had === null) { s.had = tabs; s.next = tabs.length ? "create" : "tabs"; }
    // None were there before, so the one there now is the one this run's call opened.
    else { s.tab = tabs.find((t) => !s.had.includes(t)) ?? null; s.next = s.tab == null ? "create" : "open"; }
  } else if (tool === `${B}tabs_create_mcp`) {
    s.tab = newTabIn(response);
    s.tab == null ? over("extension") : s.next = "open";
  } else if (tool === `${B}navigate`) {
    if (/accounts\.google\./.test(textIn(response))) over("signin");
    else if (failed || /net::ERR_/.test(textIn(response))) over("offline");
    else s.next = "look";
  } else if (tool === `${B}javascript_tool`) {
    const a = answerIn(response);
    if (a?.saw) (s.saw ??= []).push(String(a.saw).slice(0, 400));
    // The press on Download may have gone through all the same: the file is looked for (pressed stays).
    if (!a) {
      const words = textIn(response);
      if (/no tab with id|tab\b.{0,40}(not found|no longer|doesn't exist|does not exist|was closed)/i.test(words)) { over("tab"); s.closed = true; s.next = "done"; }
      else over(/\b(Type|Reference|Syntax)Error\b/.test(words) ? "changed" : s.next === "look" ? "offline" : "lost");
    }
    // The person uses that tab for something else now, so it's left to them.
    else if (!a.ok && a.stop === "moved") { s.pressed = null; over("moved"); s.next = "done"; }
    else if (!a.ok) { if (s.next === "save") s.pressed = null; over(a.stop); }
    else { if (s.next === "save") { if (a.next === "close") s.saved = true; else s.pressed = null; } s.next = STEPS.includes(a.next) ? a.next : "close"; }
  } else if (tool === `${B}tabs_close_mcp`) {
    // Closed only when the browser says that it is ("Closed tab 7. …"). A second try, then the tab is left and maker's answer says so.
    if (!failed && /\bclosed tab\b/i.test(textIn(response))) { s.closed = true; s.next = "done"; }
    else if (++s.closing >= 2) s.next = "done";
  }
  // A call that was under way has ended: what it gave is noted (a tab it opened), and nothing comes after it.
  if (stopped) halt(s);
  return `Next: ${howTo(s)}.`;
}

async function main() {
  const dir = process.argv[2], file = path.join(dir, "run.json");
  const event = JSON.parse(fs.readFileSync(0, "utf8"));
  const asked = () => { try { return Number(fs.readFileSync(path.join(dir, "stop"), "utf8")) || 1; } catch { return 0; } };
  const plan = { ...JSON.parse(fs.readFileSync(path.join(dir, "plan.json"), "utf8")), stopped: asked() };
  const load = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fresh(); } };
  let s = load();
  const keep = () => { fs.writeFileSync(`${file}.new`, JSON.stringify(s), { mode: 0o600 }); fs.renameSync(`${file}.new`, file); };
  const name = event.hook_event_name;
  const say = (o) => console.log(JSON.stringify(o));
  // One call at a time: two at once would run a step twice. The one that's under way is noted in a file of its own, since
  // two of these can run side by side.
  const busy = path.join(dir, "busy"), id = String(event.tool_use_id ?? "");
  const take = () => { try { if (Date.now() - fs.statSync(busy).mtimeMs > BUSY_MS) fs.rmSync(busy, { force: true }); } catch { /* none */ }
    try { fs.writeFileSync(busy, id, { flag: "wx", mode: 0o600 }); return true; } catch { return false; } };
  if (name === "PreToolUse") {
    let r = before(s, plan, event.tool_name, Date.now());
    // Closing the tab doesn't wait for a call whose end was never told.
    if (r.allow && event.tool_name === `${B}tabs_close_mcp`) fs.rmSync(busy, { force: true });
    if (r.allow && !take()) { say({ hookSpecificOutput: { hookEventName: name, permissionDecision: "deny", permissionDecisionReason: "One call at a time. Wait for the answer of the one before, it says what's next." } }); return; }
    // Looked at again now that no other call can change it. A refused one leaves what the one under way has noted.
    if (r.allow) { s = load(); r = before(s, plan, event.tool_name, Date.now()); if (!r.allow) fs.rmSync(busy, { force: true }); }
    const mayKeep = r.allow || !fs.existsSync(busy);
    // What's in Downloads just before the page's Download is pressed: what comes after it can be this run's.
    if (r.allow && s.next === "save") { s.pressed = Date.now(); try { s.before = names(plan.downloads); } catch { s.before = null; } }
    s.times.push([r.allow ? s.next : "refused", Date.now()]);
    // The tab stays until the sound is on the Mac: closing it would cut a download that is still coming.
    if (r.allow && event.tool_name === `${B}tabs_close_mcp` && s.pressed) for (let i = 0; i < 80 && Date.now() < plan.deadline + 45e3 && !(asked() && Date.now() > asked() + plan.stopWait) && !(settled({ ...plan, since: s.pressed }) && arrived({ ...plan, before: s.before, since: s.pressed }).some((f) => f.fits)); i++) await new Promise((r) => setTimeout(r, 500));
    if (mayKeep) keep();
    say({ hookSpecificOutput: { hookEventName: name, permissionDecision: r.allow ? "allow" : "deny", ...(r.allow ? { updatedInput: r.allow } : { permissionDecisionReason: r.deny }) } });
  } else if (name === "PostToolUse" || name === "PostToolUseFailure") {
    let mine = true; try { mine = fs.readFileSync(busy, "utf8") === id; } catch { /* none noted */ }
    if (!mine) return;
    fs.rmSync(busy, { force: true });
    const words = after(s, event.tool_name, event.tool_response ?? event.error ?? "", name === "PostToolUseFailure", Boolean(asked()));
    keep();
    say({ hookSpecificOutput: { hookEventName: name, additionalContext: words } });
  } else if (name === "Stop" && (plan.stopped && halt(s), s.next !== "done") && s.stops < STOPS_MAX) {
    s.stops++; keep();
    say({ decision: "block", reason: `Not done yet. Next: ${howTo(s)}.` });
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await main();
