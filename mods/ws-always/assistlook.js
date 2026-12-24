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

// Why nothing is written or looked up by itself for now, until when: its account is signed out or at its plan's limit (tasks.json's
// hold). "" when nothing waits, or when what couldn't be read says it already. account: the one it's on now.
export function holdOf(a, hold, account, now = Date.now()) {
  if (!(hold?.until > now) || (hold.on ?? account) !== account || a?.paused || (a?.sources ?? []).some((s) => s.errorOwn)) return "";
  const why = /plan's usage limit/i.test(hold.why) ? "Its account reached its plan's limit." : /sign/i.test(hold.why) ? "Its account is signed out." : sentence(hold.why);
  return `${why} Replies and research go on ${ahead(hold.until, now)}${/signed out/.test(why) ? " if you signed in again by then" : ""}.`;
}

// What waits because the model for that kind of work isn't there (tasks.json's noModel): [{ work, text }]. Only while it still runs
// on that one. account: as for holdOf.
export function modelsGone(a, noModel, account, now = Date.now()) {
  if (a?.paused) return [];
  const said = (a?.sources ?? []).some((s) => s.errorOwn && s.errorKind === "model");
  return ["writing", "research", "sorting"].filter((w) => !(w === "sorting" && said)).flatMap((work) => {
    const s = noModel?.[work];
    return s?.until > now && s.on === `${account}/${a?.cost?.runs?.[work]?.model || ""}` ? [{ work, text: `${work === "writing" ? "Replies wait" : "Research waits"}. ${inSetup(s.why)}` }] : [];
  });
}
// The reason without where to change it: the press beside it goes there.
const inSetup = (why) => sentence(String(why ?? "").replace(/: change it in Setup\.?$/, ""));

// What a day of research costs, in words, from tasks.json's days ({ research, researchUSD } each): the middle one of the days
// before today that had any, at what one cost on the whole. Before there's one: what one cost when it was tried.
export function researchCost(days, today) {
  const l = Object.entries(days ?? {}).map(([day, d]) => ({ day, n: Number(d?.research) || 0, usd: Number(d?.researchUSD) || 0 })).filter((d) => d.n > 0);
  const n = l.reduce((x, d) => x + d.n, 0), usd = l.reduce((x, d) => x + d.usd, 0), before = l.filter((d) => d.day < today).map((d) => d.n).sort((x, y) => x - y), normal = before[Math.floor(before.length / 2)];
  const money = (x) => (x < 0.01 ? "less than $0.01" : `about $${x.toFixed(2)}`), one = usd > 0 ? usd / n : null, plan = "at list price. It counts toward the Claude plan and isn't billed apart.";
  if (one === null) return `Looking one thing up costs $0.01 to $0.15, and $0.50 at most, ${plan}`;
  return normal ? `A normal day looks up ${normal}, for ${money(one * normal)} ${plan}` : `Looking one thing up cost ${money(one)} so far, ${plan}`;
}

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
  const gone = own.find((s) => s.errorKind === "model");
  if (gone) return say("It can't sort what's new", `${inSetup(gone.lastError)}${missing} Your tasks stay as they are, and no other model is used.`, { act: "model", label: "Change the model" });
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
