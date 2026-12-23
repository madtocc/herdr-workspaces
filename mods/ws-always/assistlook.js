// What the assistant's page says first: how many tasks need you, when it last looked and looks next, or what it couldn't
// read, since when, and the one press that helps. "Nothing needs you" is said only when everything it reads was read.
// Pure, from the agent's row in shared state (alwaysfacts projectAgent), so node can test it.
import { agoWords, headingOf } from "./assistfacts.js";

const upper = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
const list = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const two = (n) => String(n).padStart(2, "0"), hhmm = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const day = (t) => new Date(t).toDateString();
// "08:32" today, else "yesterday at 17:40" or "12 Dec, 17:40".
const since = (t, now) => { const w = agoWords(t, now); return day(t) === day(now) ? hhmm(t) : /^on /.test(w) ? `${w.slice(3)}, ${hhmm(t)}` : `${w} at ${hhmm(t)}`; };
// A moment to come: "at 09:32", "tomorrow at 08:00", "on 27 Dec at 08:00".
const ahead = (t, now) => (day(t) === day(now) ? `at ${hhmm(t)}` : day(t) === day(new Date(now).setDate(new Date(now).getDate() + 1)) ? `tomorrow at ${hhmm(t)}` : `${agoWords(t, now)} at ${hhmm(t)}`);
// An error as the store keeps it, as a sentence, without where the position stands (nobody has to act on that).
const sentence = (s) => { const x = String(s ?? "").replace(/: the last position is kept\.?$/, "").trim(); return !x ? "" : /[.!?…]$/.test(x) ? x : `${x}.`; };

// a: its row. n: how many tasks need you. Returns { head, sub, tone, fix: { act, label, source } | null, covered }: sub is under
// the heading ("" for none); covered: everything was read. act: "accounts" | "connectors" | "setup" | "check" | "resume".
export function lookOf(a, n, now = Date.now()) {
  const srcs = a?.sources ?? [], quiet = n === 0, runs = !a?.paused && a?.row?.watch == null;
  const lasts = srcs.map((s) => s.lastOk ?? 0), last = Math.max(0, ...lasts), next = Math.min(Infinity, ...srcs.map((s) => s.next ?? Infinity));
  const looked = last ? `Last looked ${day(last) === day(now) ? "at " : ""}${since(last, now)}.` : "", nexts = runs && Number.isFinite(next) ? `Next ${next <= now ? "in a moment" : ahead(next, now)}.` : "";
  const say = (head, sub, fix = null, tone = "bad") => ({ head: quiet ? head : headingOf(n), sub: [quiet ? "" : `${head}.`, sub].filter(Boolean).join(" "), tone, fix, covered: false });
  const names = (l) => list(l.map((s) => s.title));
  if (!srcs.length) return say("It has nothing to read", "Add something in Setup.", { act: "setup", label: "Open Setup" }, "wait");
  // Held on purpose: nothing is read, so nothing is claimed either.
  if (!runs) {
    const how = a.paused || a.row.watch === "paused" ? "It's paused" : a.row.watch === "expired" ? "It has ended" : "It's stopped";
    return say(how, `${looked} Nothing new is read ${how === "It has ended" ? "until you change when it ends, in Setup" : "until you press Resume"}.`.trim(), how === "It has ended" ? { act: "setup", label: "Open Setup" } : { act: "resume", label: "Resume" }, "wait");
  }
  const off = srcs.filter((s) => !s.view?.approved), bad = srcs.filter((s) => s.view?.approved && s.lastError), own = bad.filter((s) => s.errorOwn);
  // Its own account stops every source alike: that's one thing to say, not one for each.
  const plan = own.find((s) => s.errorKind === "plan"), out = own.find((s) => s.errorKind === "access"), from = Math.min(Infinity, ...own.map((s) => s.lastOk ?? Infinity));
  const missing = Number.isFinite(from) ? ` Nothing new was read since ${since(from, now)}.` : " Nothing was read yet.";
  if (plan) return say("Its plan's limit is reached", `${plan.errorUntil > now ? `It goes on ${ahead(plan.errorUntil, now)}.` : "It goes on once the limit resets."}${missing} Your tasks stay as they are.`, null, "wait");
  if (out) return say("Its account is signed out", `${missing.trim()} Your tasks stay as they are, and no other account is used.`, { act: "accounts", label: "Sign in again" });
  if (off.length || bad.length) {
    const l = [...bad, ...off], one = l.length === 1 ? l[0] : null, s = l[0], read = srcs.filter((x) => !l.includes(x) && x.lastOk);
    const head = off.length && !bad.length ? `${upper(names(off))} ${one ? "isn't" : "aren't"} approved` : one ? (s.lastOk ? `${upper(s.title)} couldn't be read since ${since(s.lastOk, now)}` : `${upper(s.title)} couldn't be read yet`) : `${upper(names(l))} couldn't be read`;
    const each = one ? [sentence(s.lastError)] : l.map((x) => `${upper(x.title)}${x.lastOk ? ` since ${since(x.lastOk, now)}` : ""}: ${x.view?.approved ? sentence(x.lastError) : "it isn't approved."}`);
    const rest = read.length ? `${upper(names(read))} ${read.length === 1 ? "was" : "were"} read ${day(Math.min(...read.map((x) => x.lastOk))) === day(now) ? "at " : ""}${since(Math.min(...read.map((x) => x.lastOk)), now)}.` : "";
    const fix = !s.view?.approved ? { act: "setup", label: "Approve it" } : s.errorKind === "approval" ? { act: "setup", label: "Open Setup" } : s.errorKind === "access" ? { act: s.meta?.connection ? "connectors" : "setup", label: s.meta?.connection ? "Sign in again" : "Open Setup" } : { act: "check", label: "Check now" };
    return say(head, [...each, `New messages from ${one ? "it" : "them"} are missing here.`, rest].filter(Boolean).join(" "), { ...fix, source: s.id });
  }
  const never = srcs.filter((s) => !s.lastOk && !s.behind), held = srcs.filter((s) => s.waiting && !s.behind);
  if (held.length) return say(`${upper(names(held))} ${held.length === 1 ? "waits" : "wait"} to be read`, [...new Set(held.map((s) => sentence(s.waiting).replace(/^Waiting: (.)/, (_, c) => c.toUpperCase())))].join(" ") + (looked ? ` ${looked}` : ""), null, "wait");
  if (never.length) {
    const busy = never.some((s) => s.checking);
    return say(busy ? `It's reading ${names(never)} for the first time` : `It hasn't read ${names(never)} yet`, busy ? "This can take a few minutes." : nexts, busy || nexts ? null : { act: "check", label: "Check now" }, "wait");
  }
  const parts = [looked, nexts].filter(Boolean).join(" ");
  // Read, but not all of it: what's missing is said below the heading by the page, line by line.
  if (srcs.some((s) => s.behind || (s.missing ?? []).length || (s.skipped ?? []).length)) return { head: quiet ? "Nothing needs you from what could be read" : headingOf(n), sub: quiet ? parts : "", tone: "wait", fix: null, covered: false };
  return { head: headingOf(n), sub: quiet ? parts : "", tone: "ok", fix: null, covered: true };
}
