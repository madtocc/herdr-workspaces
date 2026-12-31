// Settings > Phone: "What phones did" and "What phones looked at" as data, from the two files in ~/.herdr/phone to finished
// lines. It imports only pure files, so node can test it; phone.js reads the files and draws. Every sentence of both is here.
//
// did.json has the last 100 things, looked.json 30 days of what was opened after Show, shared and changed, and from when to
// when a phone looked at files, changes or conversations (up to 5,000 of each). A render has 50 ms, so kept() does what goes
// over all of them, once for each text of the file, outside of a render, and the two views only put what's drawn into words.

import { FRESH, clock, dateWords, daysAgo, whenWords } from "./phonefacts.js";

export const DID = "What phones did";
export const DID_ABOUT = "The last 100 things, and for 30 days also every agent started or continued, every changed setting, every commit, merge, run button and changed file, every file opened after Show and everything shared. Of what was read or written, only a card's or a task's title, a note's first line or what a one-time read asked for is ever in it. A workspace stands there by its name.";
export const DID_STEP = 20; // lines at first, and with each "Show 20 more"
export const DID_MOST = 100; // lines at once; after that "Older" puts the next ones in their place, because a render has 50 ms
export const LOOKED = "What phones looked at";
export const LOOKED_ABOUT = "The last 30 days: which phone looked at files, changes or conversations, in which workspace, from when to when. What was read is never in it.";
const DID_NONE = "Nothing yet. What a phone starts, opens, types in, answers, changes and shares shows here.";
const LOOKED_NONE = "Nothing yet. From when to when a phone looks at files, changes or conversations shows here.";
const UNREAD = "This list can't be read right now.";
const HALF = "The 30 days can't be read right now, only the last 100 things."; // the last 100 stand right below it
const NOTHING = "Nothing yet"; // the row on the page
const READING = "Reading…";
const EVERY = "Every workspace", NONE = "No workspace", ALL = "All on the phone";

const SAME = 5 * 60000; // less than this between two looks: one visit

const text = (v) => (typeof v === "string" ? v : "");
const lower = (s) => `${s[0].toLowerCase()}${s.slice(1)}`;
// What a table says of a word out of a file, or null. "constructor" isn't in any.
const of = (table, word) => (typeof word === "string" && Object.prototype.hasOwnProperty.call(table, word) ? table[word] : null);

// --- looked.json ---

// Its text as { things, visits }, both newest first, or null when it isn't such a list. No text: nothing yet. An odd entry
// costs only itself, and a thing this version has no words for isn't among them, so that whoever counts them counts lines.
export function kept(raw) {
  if (raw === null || raw === undefined) return { things: [], visits: [] };
  let o;
  try { o = JSON.parse(raw); } catch { return null; }
  if (o?.v !== 1 || !Array.isArray(o.things) || !Array.isArray(o.stretches)) return null;
  return { things: sorted(o.things.filter((e) => e && Number.isFinite(e.at) && thingWords(e, "")), "at"), visits: visitsOf(o.stretches) };
}
// Newest first. The file nearly always has them so already, and sorting thousands takes Herdr's engine a while.
function sorted(list, key) {
  for (let i = 1; i < list.length; i++) if (list[i][key] > list[i - 1][key]) return list.sort((a, b) => b[key] - a[key]);
  return list;
}

const AREAS = { files: 1, changes: 2, chats: 4 };
const AREA_WORDS = [null, "Files", "Changes", "Files and changes", "Conversations", "Conversations and files", "Conversations and changes", "Files, changes and conversations"];
// Stretches of one phone in one workspace with less than 5 minutes between them are one visit, with all it looked at:
// { phone, name, ws, place, all, what, from, to }, sorted by when it began. The conversations without a workspace and the
// list of every workspace are places of their own. what: the areas added up.
function visitsOf(stretches) {
  const list = sorted(stretches.filter((s) => s && of(AREAS, s.what) && Number.isFinite(s.from) && Number.isFinite(s.to)), "from"), open = new Map(), out = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i], all = s.all === true, ws = all ? null : s.ws ?? null, key = `${s.phone} ${all ? "all" : ws === null ? "none" : `in ${ws}`}`, v = open.get(key);
    if (v && s.from - v.to < SAME) { v.to = Math.max(v.to, s.to); v.what |= AREAS[s.what]; continue; }
    const one = { phone: s.phone, name: text(s.name), ws, place: text(s.place), all, what: AREAS[s.what], from: s.from, to: Math.max(s.from, s.to) };
    open.set(key, one);
    out.push(one);
  }
  return out.reverse();
}

// --- what a line says ---

const named = (e) => text(e.name) || "A phone";
// How a phone of that kind asks. phones.json has the kind, also of one that was removed.
export const faceWord = (kind) => (kind === "android" ? "a fingerprint" : "Face ID");
const faces = (phones) => { const m = new Map((Array.isArray(phones) ? phones : []).map((p) => [p?.id, p?.kind])); return (id) => faceWord(m.get(id)); };

// A line is cut off where the row ends, after some 50 letters. So a card stands right behind the verb, with its number and title cut at 40
// signs, and what may be missed comes last. `whole`: nothing is cut, for the line on hover.
const TITLE = 40;
const quote = (on, whole) => { const all = [...on]; return `“${whole || all.length <= TITLE ? on : `${all.slice(0, TITLE - 1).join("").trimEnd()}…`}”`; };
// Slices by name, more than four by their number, with the names behind all else: { some, names }. Of a record that lost them, without.
const MANY = 4;
const sliceWords = (list) => {
  const all = (Array.isArray(list) ? list : []).filter((x) => text(x));
  return all.length > MANY ? { some: `${all.length} slices`, names: all.join(", ") } : { some: all.length ? `slice${all.length === 1 ? "" : "s"} ${all.join(", ")}` : "slices", names: null };
};
const criterionWords = (n) => (/^[1-9]\d*$/.test(String(n)) ? `Criterion ${n}` : "A criterion");
// A note by its first line; one without words has none.
const noteWords = (on) => (on ? `the note “${on}”` : "a note");
// What one line of did.json says, or null for a kind this version doesn't know.
function didWords(e, whole = false) {
  const on = String(e.on ?? ""), quoted = `“${on}”`, card = quote(on, whole), thing = e.of === "decision" ? "decision" : "spec", n = Number(e.count) || 1;
  switch (e.what) {
    case "connected": return "Connected";
    case "opened": return `Opened ${on}`;
    case "typed": return `Typed in ${on}${e.until && clock(e.until) !== clock(e.at) ? ` until ${clock(e.until)}` : ""}`;
    case "message": return `Sent a message to ${on}`;
    case "interrupted": return `Interrupted ${on}`;
    case "compacted": return `Compacted ${on}`;
    case "closed": return `Closed ${on}`;
    case "step": {
      const some = n === 1 ? "a step" : `${n} steps`;
      switch (e.how) {
        case "tick": return `Ticked ${some} of ${card}`;
        case "untick": return `Unticked ${some} of ${card}`;
        case "failed": return `Marked ${some} of ${card} as not working`;
        case "back": return `Took back that ${some} of ${card} didn't work`;
        default: return null;
      }
    }
    case "put_away": case "brought_back": {
      const some = e.all ? "a workspace's items" : quote(on, whole);
      return e.what === "brought_back" ? `Brought back ${some}` : e.how === "archive" ? `Archived ${some}` : `Put away ${some} for now`;
    }
    case "card_new": return `Added the card ${card}`;
    case "card_set": return `Changed the card ${card}`;
    case "card_move": return `Moved the card ${card}`;
    case "card_drop": return `Deleted the card ${card}`;
    case "note_new": return `Wrote ${noteWords(on)}`;
    case "note_set": return `Changed ${noteWords(on)}`;
    case "note_drop": return `Deleted ${noteWords(on)}`;
    case "note_card": return `Made the card ${card} of a note`;
    case "back": return `Sent what didn't work in ${card} to its agent`;
    case "put-back": { const { some, names } = sliceWords(e.slices); return `Put back ${some} of ${card}${names ? `: ${names}` : ""}`; }
    case "holds": return `${criterionWords(e.criterion)} holds, in ${card}`;
    case "fails": return `${criterionWords(e.criterion)} doesn't hold, in ${card}`;
    case "question": return `Answered a question in ${on}${e.by === "alert" ? ", from an alert" : ""}`;
    case "accept": return `Accepted the ${thing} ${quoted}`;
    case "decline": return `Declined the ${thing} ${quoted}`;
    case "changes": return `Asked for changes to ${quoted}`;
    case "answers": return `Answered ${n} question${n === 1 ? "" : "s"} of ${quoted}`;
    default: return null;
  }
}

const TEXTS = { instructions: "Instructions", brief: "Brief", pr: "PR rules", guide: "Instructions" };
const COLORS = { ansi1: "pink", ansi2: "green", ansi3: "orange", ansi4: "blue", ansi5: "purple", ansi6: "teal" };
const CHOICES = {
  keep: ["Keep new decisions", { in: "In the repos", out: "Out" }],
  accept: ["Who accepts", { you: "You", agent: "The agent" }],
  style: ["Build style", { slices: "One slice at a time", together: "Together on one branch", same: "the same as every workspace" }],
};
const SWITCHED = { on: "on", off: "off", "on in": "on", "on out": "on" }; // the last two: turned on for the first time

const choice = (title, value) => (value ? `Set ${title} to ${value}` : `Changed ${title}`);
const turned = (title, how) => { const to = of(SWITCHED, how); return to ? `Turned ${title} ${to}` : `Changed ${title}`; };

// A changed setting. A value this version doesn't know is left out, never shown as the file has it; so is a setting (null).
function settingWords({ on, how, item }, face) {
  const it = text(item);
  switch (on) {
    case "name": return "Changed Name";
    case "place": return "Changed Place in the list";
    case "instructions": case "brief": case "pr": return `Changed ${TEXTS[on]}`;
    case "rule": return "Added a rule";
    case "back": return `Put back ${of(TEXTS, how) ?? "a text"}`;
    case "color": return choice("Mark color", of(COLORS, how) ?? (/^#[0-9a-f]{6}$/i.test(text(how)) ? how : null));
    case "group": return choice("Group", how === "none" ? "none" : how === "new" ? "a new one" : how === "to" ? it : null);
    case "keep": case "accept": case "style": return choice(CHOICES[on][0], of(CHOICES[on][1], how));
    case "specs": return turned("Specs", how);
    case "face": return turned(`Ask for ${face}`, how);
    case "hidden": return how === "on" ? "Hid it in the switcher" : how === "off" ? "Showed it in the switcher again" : "Changed it in the switcher";
    case "project_shown": { const p = it || "a project"; return how === "on" ? `Showed ${p} in the sidebar again` : how === "off" ? `Hid ${p} in the sidebar` : `Changed ${p} in the sidebar`; }
    case "project_add": return `Added ${it || "a project"} to Projects`;
    case "project_remove": return `Removed ${it || "a project"} from Projects`;
    default: return null;
  }
}
function showWords({ on, of: part }) {
  if (text(on)) return `Opened ${on} after Show`;
  if (part === "file" || part === "change") return "Opened a file after Show";
  return ["step", "text", "lines"].includes(part) ? "Opened a hidden part of a chat after Show" : null;
}
// from: "chat" when it was asked out of a conversation; item is then the session that holds it, else the one whose text it was,
// or a spec's or a decision's title, or "brief": of those the whole text goes, never a part.
function shareWords({ on, item, of: part, from }) {
  const some = part === "text" || part === "lines", it = item === "brief" ? TEXTS.brief : text(item);
  if (text(on)) return `Shared ${some ? "part of " : ""}${on}`;
  if (part === "file") return "Shared a file from a chat";
  if (!it) return "Shared part of a chat";
  return from === "chat" ? `Shared part of a chat in ${it}` : `Shared ${part === "text" ? "the text" : "part"} of ${it}`;
}
// A start or a continued conversation. on: the agent's or preset's name. how: the folder's name, none for the workspace's own.
const startWords = (verb, { on, how }) => (text(on) ? `${verb} ${on} in ${text(how) || "the workspace's folder"}` : null);
// The other starts, one sentence each. on and how as above. A name that somebody gave to a space or Scratch isn't in them.
const folder = (how) => text(how) || "the workspace's folder";
const STARTED = {
  spec: (on, how) => `Started ${on} to shape a spec, in ${folder(how)}`,
  hand: (on, how) => `Handed work to ${on}, in ${folder(how)}`,
  second: (on, how) => `Asked ${on} for a second opinion, in ${folder(how)}`,
  fork: (on, how) => `Forked a ${on} conversation, in ${folder(how)}`,
  terminal: (_on, how) => `Opened a terminal, in ${folder(how)}`,
  space: (on, how) => `Made a space with ${on}, in ${folder(how)}`,
  scratch: (on) => `Started ${on} in Scratch`,
};
// A workspace that was made. how: its folder's name; the workspace's own isn't there.
const madeWords = ({ how }) => (text(how) ? `Made a workspace, in ${how}` : null);
// An agent's one-time read that was allowed or refused. on: the read in words, with the limit it was allowed with; item: the account's name.
const readWords = ({ on, item, how }) => (text(on) ? `${how === "deny" ? "Said no to reading" : "Allowed reading"} ${on}${how !== "deny" && text(item) ? `, with ${item}` : ""}` : null);
// A press on one of the assistant's tasks (on: its title), and on an always-on agent or on what it found (on: the agent's name).
const ALWAYS = {
  "task-done": (on) => `Marked a task done: ${on}`,
  "task-away": (on) => `Put a task away: ${on}`,
  "task-back": (on) => `Put a done task back: ${on}`,
  "task-undo": (on) => `Brought a task back: ${on}`,
  "task-place": (on, how) => `Put a task in ${text(how) || "another workspace"}: ${on}`,
  "task-reply": (on) => `Changed a draft: ${on}`,
  "task-start": (on, how) => `Started ${text(how) || "an agent"} on a task: ${on}`,
  "task-answer": (on) => `Answered the agent on a task: ${on}`,
  "task-stop": (on) => `Stopped the agent on a task: ${on}`,
  "found-handled": (on) => `Marked something ${on} found as handled`,
  "found-snooze": (on) => `Snoozed something ${on} found`,
  "agent-check": (on) => `Asked ${on} to check now`,
  "chat-say": (on) => `Wrote to ${on}`,
  "chat-cancel": (on) => `Cancelled a message to ${on}`,
  "chat-again": (on) => `Asked ${on} again`,
  "agent-pause": (on) => `Paused ${on}`,
  "agent-resume": (on) => `Resumed ${on}`,
  // A spec's episode, by the spec's title.
  listen: (on, how) => `${how === "stopped" ? "Stopped the episode of" : "Made an episode of"} “${on}”`,
};
// Pull requests, git's own steps, worktrees and changed files. on: "Shop · feat/cart", or with the pull request's number; of a file with its path
// behind it, "Shop · feat/cart: docs/plan.md", or the path alone and its project in item.
const HANDED = { checks: "failing checks", changes: "requested changes", conflicts: "conflicts", behind: "a branch that's behind", pull: "a pull", push: "a push", update: "an update" };
const CODE = {
  "pr-merge": (on, how) => (how === "queue" ? `Put ${on} into the merge queue` : `Merged ${on}${text(how) ? ` (${how})` : ""}`),
  "pr-ready": (on) => `Marked ${on} ready`,
  "pr-open": (on, how) => `Opened a ${how === "draft" ? "draft " : ""}pull request: ${on}`,
  "pr-text": (on) => `Had a pull request's text written: ${on}`,
  commit: (on, how) => `Committed ${/^\d+ files$/.test(how) ? (how === "1 files" ? "1 file" : how) : "changes"} in ${on}`,
  push: (on) => `Pushed ${on}`,
  pull: (on) => `Pulled ${on}`,
  "tree-open": (on) => `Made a worktree: ${on}`,
  "tree-update": (on) => `Updated the worktree ${on}`,
  "tree-remove": (on, how) => `Removed the worktree ${on}${how === "lost" ? ", with what was unsaved" : ""}`,
  file: (on, how, item) => {
    const [, where, file] = (text(item) ? null : /^(.+? · [^:]+): (.+)$/su.exec(on)) ?? [null, text(item), on], of = where ? ` in ${where}` : "", back = /^back/.test(how);
    return `${back ? "Put" : "Changed"} ${file}${of}${back ? " back" : ""}${/-steers$/.test(how) ? ", which agents follow" : ""}`;
  },
  "hand-over": (on, how) => { const all = String(how ?? "").split("+").map((k) => of(HANDED, k)).filter(Boolean); return `Handed ${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0] ?? "something"} of ${on} to an agent`; },
};
// A workspace's run buttons: started in the folder or worktree that was picked (item), also after its command was allowed.
const BUTTON = { start: "Started", stop: "Stopped", again: "Started again:", allow: "Allowed and started" };
const buttonWords = ({ on, how, item }) => (text(on) && of(BUTTON, how) ? `${of(BUTTON, how)} ${on}${text(item) ? ` in ${item}` : ""}` : null);
const otherWords = ({ what, on, how, item }) => (what === "workspace" ? madeWords({ how }) : what === "read" ? readWords({ on, item, how }) : what === "button" ? buttonWords({ on, item, how }) : text(on) ? (of(STARTED, what) ?? of(ALWAYS, what) ?? of(CODE, what))?.(on, how, item) ?? null : null);
// An agent on a card. on: who; item: the card's number and title; how: new (in a worktree made for it), own (carried on in its worktree) or folder.
const cardNamed = (item, whole) => (text(item) ? quote(item, whole) : "a card");
const WHERE = { new: ", in a new worktree", own: ", to carry on in its worktree" };
const cardWords = ({ on, item, how }, whole) => (text(on) ? `Started on ${cardNamed(item, whole)}: ${on}${of(WHERE, how) ?? ""}` : null);
// An agent that builds slices of a spec's card. slices: their names.
function buildWords({ on, item, slices }, whole) {
  if (!text(on)) return null;
  const { some, names } = sliceWords(slices);
  return `Started ${some} of ${cardNamed(item, whole)}: ${on}${names ? `, ${names}` : ""}`;
}
// An automation: what was done with it.
const AUTO = {
  run: (n) => `Ran ${n}`, "run-text": (n) => `Ran ${n} with words of their own`, on: (n) => `Turned ${n} on`, off: (n) => `Turned ${n} off`,
  cancel: (n) => `Cancelled a run of ${n}`, stop: (n) => `Stopped a run of ${n}`,
  "allow-check": (n) => `Allowed ${n}'s check`, "allow-script": (n) => `Allowed ${n}'s script`, "allow-both": (n) => `Allowed ${n}'s check and script`,
};
const autoWords = ({ on, how }) => (text(on) ? of(AUTO, how)?.(on) ?? null : null);
// The texts that such a line allowed: [{ title, sum }], or null. Each lies whole in ~/.herdr/phone/allowed/<sum>.txt.
export const ALLOWED = { show: "Show what was allowed", hide: "Hide what was allowed", gone: "This text isn't there any more." };
const PARTS = { "allow-check": ["Check"], "allow-script": ["Script"], "allow-both": ["Check", "Script"] };
function allowedOf({ what, how, kept: sums }) {
  const titles = what === "auto" ? of(PARTS, how) : what === "button" && how === "allow" ? ["Command"] : null;
  return titles && Array.isArray(sums) && sums.length === titles.length && sums.every((s) => /^[0-9a-f]{64}$/.test(s)) ? sums.map((sum, i) => ({ title: titles[i], sum })) : null;
}
// Such a text as it's drawn: a sign that can't be seen, or that turns the direction of writing, stands there as its number, and a very long one is cut.
const DRAWN = 12000;
const ODD = /(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
export function allowedText(raw, sum) {
  const all = String(raw), some = all.length > DRAWN ? all.slice(0, DRAWN).replace(/[\ud800-\udbff]$/, "") : all;
  return { text: some.replace(ODD, (c) => `⟨${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`), more: some.length < all.length ? `It goes on: the whole text is in ~/.herdr/phone/allowed/${sum}.txt` : null };
}
// What one thing of looked.json says, or null for a kind this version doesn't know. face: how its phone asks. unsure: nobody
// can tell any more whether it was written, so it only "may have" been.
export function thingWords(e, face, whole = false) {
  const s = e.what === "setting" ? settingWords(e, face) : e.what === "show" ? showWords(e) : e.what === "share" ? shareWords(e)
    : e.what === "start" ? startWords("Started", e) : e.what === "continue" ? startWords("Went on with", e) : e.what === "card" ? cardWords(e, whole) : e.what === "build" ? buildWords(e, whole) : e.what === "auto" ? autoWords(e) : otherWords(e);
  return s && e.unsure === true ? `May have ${lower(s).replace(/^(hid|showed|went|ran|wrote)\b/, (w) => ({ hid: "hidden", showed: "shown", went: "gone", ran: "run", wrote: "written" })[w])}` : s;
}
// It counts for every workspace: the switch for asking and the text that all are told always do.
const forAll = (e) => (e.what === "auto" && e.for === "all") || e.what === "setting" && (e.for === "all" || e.on === "face" || (e.on === "back" && e.how === "guide"));

// --- the lines ---

const dayTitle = (at, now) => { const n = daysAgo(at, now); return n <= 0 ? "Today" : n === 1 ? "Yesterday" : dateWords(at, now); };
// Of total lines the `most` that begin at `from`, under their days. more: how many are below them, newer: how many above.
// rowAt(i): { at, … } of one line.
function drawn(total, most, from, now, rowAt) {
  const first = Math.max(0, Math.min(from, total - 1)), end = Math.min(total, first + most), days = [];
  for (let i = first; i < end; i++) {
    const { at, ...row } = rowAt(i), title = dayTitle(at, now);
    if (days.at(-1)?.title !== title) days.push({ title, rows: [] });
    days.at(-1).rows.push({ id: i, ...row });
  }
  return { days, more: total - end, newer: first };
}
const without = (words) => ({ line: words, days: [], more: 0, newer: 0, empty: words });
const unread = () => without(UNREAD);
// A list whose file hasn't been read yet.
export const readingView = () => without(READING);

const grouped = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ","); // the mods' JavaScript has no grouping in toLocaleString
// What stands below the lines of a list: { text, links: [{ act, label, most, from }] }, or null. most, from: what the press
// draws then. v: the list as it's drawn, with this many lines at most.
export function pager(v, most) {
  const links = [];
  if (v.more > 0 && most < DID_MOST) links.push({ act: "show", label: `Show ${Math.min(DID_STEP, v.more, DID_MOST - most)} more`, most: Math.min(DID_MOST, most + DID_STEP), from: v.newer });
  else if (v.more > 0) links.push({ act: "older", label: "Older", most: DID_MOST, from: v.newer + DID_MOST });
  if (v.newer > 0) links.push({ act: "newer", label: "Newer", most: DID_MOST, from: Math.max(0, v.newer - DID_MOST) });
  return links.length ? { text: v.more > 0 ? `${grouped(v.more)} more ·` : "", links } : null;
}

// The first list: did.json's hundred and looked.json's things, newest first. list: did.json's; things: kept()'s; phones:
// phones.json's, for how each asks. bad: did.json is there and can't be read. half: looked.json can't, so only the hundred are
// here, and `half` says so above them. The row's words and the page behind it:
// { line, half?, days: [{ title, rows: [{ id, time, what, whole, without, ws, place, phone }] }], more, newer, empty }. whole: what, with nothing cut. without: said muted
// after what, or null. ws: whose mark stands there, or null.
export function didView(list, { things = [], phones = null, now, most = DID_STEP, from = 0, bad = false, half = false }) {
  if (bad) return unread();
  const face = faces(phones), more = Array.isArray(things) ? things : [];
  const did = (Array.isArray(list) ? list : []).map((e) => (e && Number.isFinite(e.at) ? { e, what: didWords(e) } : null)).filter((x) => x?.what).slice(0, 100);
  // Which line each of the hundred is in. They stay in their file's order, which is right also when the clock was put back:
  // so one counts as new as the newest behind it.
  const at = [];
  for (let i = did.length - 1, t = -Infinity; i >= 0; i--) { t = Math.max(t, did[i].e.at); at[i] = i + newerThan(more, t); }
  const one = (i) => { const k = newerOrAt(at, i); return at[k] === i ? did[k] : { e: more[i - k], what: thingWords(more[i - k], face(more[i - k].phone)), thing: true }; };
  const total = did.length + more.length;
  if (half && !total) return unread();
  return {
    ...(half ? { half: HALF } : {}),
    line: total ? lastDid(one(0), now) : NOTHING,
    ...drawn(total, most, from, now, (i) => { const { e, what, thing } = one(i); return { at: e.at, time: clock(e.at), what, whole: thing ? thingWords(e, face(e.phone), true) : didWords(e, true), ...(thing ? thingRow(e, face) : didRow(e)) }; }),
    empty: total ? null : DID_NONE,
  };
}
const didRow = (e) => (e.what === "connected" ? { without: null, ws: null, place: "This Mac", phone: String(e.name ?? "") } : { without: null, ws: e.ws ?? null, place: String(e.place ?? ""), phone: String(e.name ?? "") });
const thingRow = (e, face) => ({ without: e.face === false ? `· without ${face(e.phone)}` : null, ...(forAll(e) ? { ws: null, place: EVERY } : placeOf(e)), phone: named(e), ...(allowedOf(e) && { allowed: allowedOf(e) }) });
const placeOf = (e) => (text(e.ws) ? { ws: e.ws, place: text(e.place) || e.ws } : { ws: null, place: NONE });
// How many of these, newest first, are newer than t; how many of these, smallest first, are smaller than i.
const newerThan = (list, t) => half(list.length, (m) => list[m].at > t);
const newerOrAt = (list, i) => half(list.length, (m) => list[m] < i);
function half(n, before) {
  let a = 0, b = n;
  while (a < b) { const m = (a + b) >> 1; if (before(m)) a = m + 1; else b = m; }
  return a;
}
// "Last: Alex's iPhone, 9:43, changed Instructions", "Last: Alex's iPhone connected at 9:41".
function lastDid({ e, what, thing }, now) {
  const n = daysAgo(e.at, now), today = n <= 0, on = today || n === 1 ? whenWords(e.at, now) : `on ${dateWords(e.at, now)}`, name = thing ? named(e) : e.name;
  if (!thing && e.what === "connected") return `Last: ${name} connected ${today ? `at ${clock(e.at)}` : on}`;
  return `Last: ${name}, ${today ? clock(e.at) : on}, ${lower(what)}`;
}

// Which phones are connected now, by state.json: none when phones are switched off, or when it's old.
export const onlineNow = ({ on, state, now }) => (on && state && now - state.at < FRESH && Array.isArray(state.online) ? state.online : []);

// The second list: kept()'s visits, under the day each began. online: onlineNow()'s, for "Since". Its form is didView()'s; time
// is longer. bad: looked.json is there and can't be read.
export function lookedView(visits, { online = [], now, most = DID_STEP, from = 0, bad = false }) {
  if (bad || !Array.isArray(visits)) return unread();
  const time = (v) => timeWords(v, now, online);
  let last = visits[0]; // the one that ended last: a long one may have begun before others
  for (const v of visits) if (v.to > last.to) last = v;
  return {
    line: last ? lastLooked(last, now, time(last)) : NOTHING,
    ...drawn(visits.length, most, from, now, (i) => { const v = visits[i]; return { at: v.from, time: time(v), what: AREA_WORDS[v.what], without: null, ...(v.all ? { ws: null, place: ALL } : placeOf(v)), phone: named(v) }; }),
    empty: visits.length ? null : LOOKED_NONE,
  };
}
// "Since 9:38" while it goes on, else "9:12 to 9:24", within a minute the time alone. So it is when the clock says no later
// at the end than at the start: at the end of summer time an hour comes twice.
function timeWords({ phone, from, to }, now, online) {
  if (online?.includes(phone) && Math.abs(now - to) < SAME) return `Since ${clock(from)}`;
  const min = (at) => { const d = new Date(at); return d.getHours() * 60 + d.getMinutes(); };
  return daysAgo(from, to) <= 0 && min(to) <= min(from) ? clock(from) : `${clock(from)} to ${clock(to)}`;
}
function lastLooked(v, now, time) {
  const n = daysAgo(v.from, now), since = time.startsWith("Since"), where = v.all ? "of all workspaces" : text(v.ws) ? `in ${placeOf(v).place}` : "without a workspace";
  const when = n <= 0 || since ? lower(time) : n === 1 ? `yesterday ${time}` : `on ${dateWords(v.from, now)}`;
  return `Last: ${named(v)}, ${when}, ${lower(AREA_WORDS[v.what])} ${where}`;
}
