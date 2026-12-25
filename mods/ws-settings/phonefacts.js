// Settings > Phone: what the page says, from what ~/.herdr/phone and the page itself know. It imports only pure files, so
// node can test it: phoneView(s) answers the page as plain data, and phone.js draws it. Every sentence of the page is here.
//
// s: { now, home, on, used, alive, noNode, busy, kr, krAsk, notices, state, phones, awake, error, ui }
//   on         the switch; used: it was turned on before
//   alive      the worker wrote state.json less than 30 s ago
//   kr         Keep running: true, false, or null while it isn't known; krAsk: "turning" | "away" | null
//   notices    false: desktop notifications are off (Settings > Features)
//   state      state.json (worker.js state()), or null
//   phones     phones.json's list, or null when it can't be read
//   busy       "on" | "off" | "start" while that runs; error: { what, text } of the last one that failed
//   homeOn     home.json says that phones may come in from the home network too
//   homeAsk    "on" | "off" | "here" while that runs; homeBad: { to, why } of the last one that was refused
//   did        what didView() makes of did.json, or null while it isn't read
//   workspaces what workspacesView() makes of the switches, or null while the switcher's list isn't there
//   ui         { code, just, ren, rem, menu, gone, taken, kept, missing, lost }: what's open on the page

import { arrange } from "./arrange.js";
import { cleanHidden } from "./hiddenwsfacts.js";

export const FRESH = 30000; // state.json older than this: the worker isn't there
export const ADMIN_URL = "https://login.tailscale.com/admin/machines";
export const GET_TAILSCALE_URL = "https://tailscale.com/download";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const clock = (at) => { const d = new Date(at); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const dayOf = (at) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
// How many days ago, by the calendar (a day may have 23 or 25 hours).
const daysAgo = (at, now) => Math.round((dayOf(now) - dayOf(at)) / 86400000);
export function dateWords(at, now) {
  const d = new Date(at), far = d.getFullYear() !== new Date(now).getFullYear() && Math.abs(at - now) > 300 * 86400000;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${far ? ` ${d.getFullYear()}` : ""}`;
}
export function whenWords(at, now) {
  const n = daysAgo(at, now);
  return n <= 0 ? `today at ${clock(at)}` : n === 1 ? `yesterday at ${clock(at)}` : dateWords(at, now);
}
export function lastWords(at, now) {
  if (!at) return "Not connected yet";
  const n = daysAgo(at, now);
  return `Last connected ${n <= 0 ? `at ${clock(at)}` : n === 1 ? `yesterday at ${clock(at)}` : `on ${dateWords(at, now)}`}`;
}
export const leftWords = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `Ends in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const joined = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]);
// When it happened, once or more often: "today at 10:32", "on 2 December and today at 10:32", "between … and …".
function timesWords(ats, now) {
  const all = [...new Set([...ats].sort((a, b) => a - b).map((at) => (daysAgo(at, now) > 1 ? `on ${dateWords(at, now)}` : whenWords(at, now))))];
  return all.length > 2 ? `between ${all[0].replace(/^on /, "")} and ${all.at(-1).replace(/^on /, "")}` : joined(all);
}
export const listed = (phones) => (Array.isArray(phones) ? phones : []).filter((p) => p && p.confirmed && !p.removed);
// Phones whose line was taken out of Remote Login's list by hand, and the page hasn't said so yet.
export const takenOut = (phones) => (Array.isArray(phones) ? phones : []).filter((p) => p && p.confirmed && p.removed && p.how === "line" && !p.told);

const SHARING = "Anyone on your Wi-Fi can then try this Mac's password too, unless you set it to accept keys only.";

// --- the home network ---

// The switch "Also on my home network", as state.json has it. When home.json says off, that counts: the command may have
// switched it off after the worker's last word. While the worker isn't there, home.json also says that it's on. null: a
// part from before this switch.
function homeOf(s) {
  const h = s.state?.home;
  if (h?.on && s.homeOn === false) return { ...h, on: false, here: false, open: false };
  return h ? (s.alive ? h : { ...h, on: s.homeOn ?? h.on }) : null;
}
const loginFine = (st) => Boolean(st.remoteLogin?.on) && st.remoteLogin.allowed !== false;

const NETS = { none: "this Mac is in no network", public: "this network gives out public addresses", ipv6: "this network has only IPv6 addresses", router: "this network has no router to know it by" };
const UNKNOWN = "macOS doesn't say which network this is";
const cantHome = (why) => `Can't be turned on ${why === "none" || why === "unknown" ? "now" : "here"}: ${why === "unknown" ? UNKNOWN : NETS[why] ?? "this network can't be used"}.`;
const HOME_FAILS = { ...NETS, unknown: `${UNKNOWN}. Try again in a moment`, keys: "this Mac's list for Remote Login can't be changed", "not-running": "Herdr's part for phones didn't answer. Try again in a moment" };
// Why a press was refused.
const homeFail = ({ to, why }) => (to === "on" && NETS[why] ? cantHome(why) : `${{ on: "Not turned on", off: "Not turned off" }[to] ?? "Not changed"}: ${HOME_FAILS[why] ?? "something went wrong on this Mac"}.`);

const LOOKING = "Looking which network this is…";
const HOME_ABOUT = "At home, your phones get in without Tailscale.";
const HOME_ADDING = "Adding a phone still needs Tailscale once, on this Mac and on the phone.";
const HOME_CAPTION = HOME_ADDING + " Phones you've added already hear of this switch the next time they connect over Tailscale, so open the app there once with Tailscale on.";

// The row: { title, about, line, tone, hand, far, link, on, off, caption }, or null when it isn't there. tone: "amber", "red"
// or null, for the line. off: it can't be pressed. far: phones that weren't told of this network yet. With Tailscale off
// their app can only say that it's off.
export function homeView(s) {
  const h = homeOf(s);
  if (!h || !s.on || s.busy === "on" || s.busy === "off") return null;
  const row = { title: "Also on my home network", about: HOME_ABOUT, line: "", tone: null, hand: "", far: "", link: null, on: h.on, off: false, caption: HOME_CAPTION };
  const say = (line, tone = null, more = {}) => Object.assign(row, { line, tone }, more);
  if (s.homeAsk) return say({ on: "Turning it on…", off: "Turning it off…" }[s.homeAsk] ?? "Taking this network…", null, { on: s.homeAsk !== "off", off: true });
  const { now } = h, link = { label: "Use this network instead", act: "home-here" };
  if (!s.alive) row.off = !h.on; // the box at the top says why; off works without the worker
  else if (h.on) {
    if (h.looking) say(LOOKING);
    else if (now?.why === "unknown") say(`Off for now: ${UNKNOWN}.`, "amber");
    else if (h.here && h.open) say(`On in this network, with the router ${h.router}.`);
    else if (h.here) say("Not open yet: this Mac's list for Remote Login can't be changed.", "amber");
    else if (!now) say("This Mac is in no network now.");
    else if (now.why) say(`Off here: this Mac isn't in your home network, with the router ${h.router}.`, "amber");
    else if (now.router === h.router) say(`Off here: the router has the same address as yours, ${h.router}, but it's another one. Do you have a new router?`, "amber", { link });
    else say(`Off here: this Mac isn't in your home network. Yours has the router ${h.router}, this one ${now.router}.`, "amber", { link });
    const hand = listed(s.phones).filter((p) => h.hand?.includes(p.id)).map((p) => p.name);
    if (hand.length) row.hand = hand.length > 1 ? `${joined(hand)} have entries in ~/.ssh/authorized_keys that were changed by hand. This switch leaves them as they are.` : `${hand[0]} has an entry in ~/.ssh/authorized_keys that was changed by hand. This switch leaves it as it is.`;
    const far = listed(s.phones).filter((p) => h.far?.includes(p.id) && !h.hand?.includes(p.id)).map((p) => p.name), both = s.state.tailscale && s.state.tailscale.state !== "on";
    if (far.length) Object.assign(row, { far: `${joined(far)} ${far.length > 1 ? "haven't" : "hasn't"} heard of this yet. Open Herdr there once with Tailscale on${both ? ", on this Mac too" : ""}.`, caption: HOME_ADDING });
  } else {
    if (h.looking) say(LOOKING, null, { off: true });
    else if (!now || now.why) say(cantHome(now ? now.why : "none"), null, { off: true });
    else say(`Takes the network this Mac is in now, with the router ${now.router}.`);
    if (h.open) say("Off, but this Mac's list for Remote Login can't be changed yet.", "amber");
  }
  if (s.homeBad) say(homeFail(s.homeBad), s.homeBad.to === "on" && NETS[s.homeBad.why] ? null : "red");
  return row;
}

// What's off, first Tailscale, then Remote Login. home: phones get in from the home network meanwhile (its `here`:
// this Mac is in it now, unless it's still `looking`), or null.
function offRows(st, home) {
  const ts = st.tailscale?.state, rl = st.remoteLogin ?? {}, rows = [];
  const AT_HOME = "In your home network they get in without it. Everywhere else they need it, so";
  if (ts === "missing") rows.push({ id: "tailscale", title: "Tailscale isn't on this Mac", about: home ? `${AT_HOME} get it, and sign in with the account your phone uses.` : "Your phone reaches this Mac through Tailscale. Get it, and sign in with the account your phone uses.", button: { label: "Get Tailscale", act: "get-tailscale" } });
  else if (ts !== "on") rows.push({ id: "tailscale", title: "Tailscale is off on this Mac", about: !home ? "Your phone reaches this Mac through Tailscale. Open it and switch it on." : home.here || home.looking ? `${AT_HOME} open it and switch it on.` : "This Mac isn't in your home network now, so nobody gets in until Tailscale is on. Open it and switch it on.", button: { label: "Open Tailscale", act: "open-tailscale" } });
  if (!rl.on) rows.push({ id: "login", title: "Remote Login is off", about: `In System Settings, under General and Sharing, switch on Remote Login. ${SHARING}`, button: { label: "Open Sharing", act: "open-sharing" } });
  else if (rl.allowed === false) rows.push({ id: "account", title: "Remote Login doesn't let this account in", about: "Add it in System Settings, under General and Sharing.", button: { label: "Open Sharing", act: "open-sharing" } });
  rows.forEach((r, i) => { r.button.kind = i ? "plain" : "primary"; });
  return rows;
}
const onceWords = (rows) => {
  const ts = rows.some((r) => r.id === "tailscale"), rl = rows.some((r) => r.id === "login");
  return `The code for your phone comes once ${ts && rl ? "both are on" : ts ? "Tailscale is on" : rl ? "Remote Login is on" : "Remote Login lets this account in"}.`;
};

// Where adding a phone stands: what the page asked for (ui.code: { phase, why, id, end, at }), and what the worker says
// of that code. null: nothing is being added.
export function codeStep(code, state) {
  if (!code) return null;
  if (code.phase !== "show") return { ask: { k: "ask" }, refused: { k: "refused" }, cant: { k: "cant", why: code.why } }[code.phase] ?? (code.why === "busy" || code.why === "failed" ? { k: "no", why: code.why } : null);
  const c = state?.code;
  if (c?.id === code.id) return { k: c.state, why: c.why, kind: c.kind, end: code.end, phone: c.phone };
  // The worker's word from before the code doesn't count yet; one from after it, without the code: it's gone.
  return (state?.at ?? 0) > code.at + 1500 ? null : { k: "show", end: code.end };
}

const FAILS = {
  known: "It's on the list already, or was removed from it before. Take this Mac out of its app, then scan a new code.",
  keys: "The app on it sent something this Mac can't use. Update the app, then scan a new code.",
  failed: "This Mac couldn't write it down. Scan a new code to try again.",
};
const LOST = "It lost its connection on the way. Check that Tailscale is on on the phone, then scan a new code.";

function addRow(step, now) {
  const again = { label: "New code", act: "code", kind: "primary" };
  switch (step.k) {
    case "ask": return { k: "wait", text: "Waiting for Touch ID or your password…", about: "macOS calls it osascript in its window. It's Herdr that asks.", button: { label: "Cancel", act: "code-stop", kind: "link" } };
    case "refused": return { k: "say", text: "No code was made, because it wasn't confirmed that it's you.", button: { label: "Try again", act: "code", kind: "primary" } };
    case "no": return { k: "say", text: step.why === "busy" ? "This Mac is asking for Touch ID or your password already. Answer that first." : "No code was made. Something went wrong on this Mac.", button: { label: "Try again", act: "code", kind: "primary" } };
    case "cant": return step.why === "password"
      ? { k: "row", title: "No phone can be added yet", about: "Before a phone is added, this Mac asks for Touch ID or your password. Your account on it has no password. Set one in System Settings, then come back.", button: { label: "Open Users & Groups", act: "open-users", kind: "primary" } }
      : { k: "row", title: "No phone can be added yet", about: "Before a phone is added, this Mac asks for Touch ID or your password, and macOS can't ask right now.", button: { label: "Try again", act: "code", kind: "primary" } };
    case "show": return { k: "code", title: "Scan this with the Herdr app on your phone", about: "It works once, for one phone.", left: leftWords(step.end - now), button: { label: "Cancel", act: "code-stop", kind: "plain" } };
    case "used": return { k: "gone", plate: "The code is gone", wait: `${step.kind === "android" ? "An Android phone" : step.kind === "iphone" ? "An iPhone" : "A phone"} scanned it and is being added…` };
    case "fail": return { k: "gone", plate: "The code is used up", title: "A phone scanned it, but it wasn't added", about: FAILS[step.why] ?? LOST, button: again };
    case "ended": return { k: "gone", plate: "The code ended", title: "Nobody scanned it within 5 minutes", button: again };
    default: return null;
  }
}

// Why an update was refused, in the person's words. install.js names the folder or file that others can change.
function updateWhy(said, home) {
  const at = /^others on this Mac can change (.+)$/.exec(said)?.[1];
  if (!at) return "The new version didn't start. Its reason is in ~/.herdr/phone/worker.log.";
  const short = home && `${at}/`.includes(`${home}/`) ? `~${at.slice(at.indexOf(home) + home.length)}` : at;
  return `Other accounts on this Mac can change the folder it comes from: ${short}. Allow only yourself to write there.`;
}

// Amber boxes, at the top, only when something is wrong.
function boxes(s) {
  const keyNames = (l) => (l.length > 20 ? `${l.slice(0, 20).join(", ")} and ${l.length - 20} more` : l.join(", "));
  const out = [], err = (what) => (s.error?.what === what ? s.error.text : null);
  if (s.on && !s.alive && !s.busy) out.push({ id: "dead", title: "Herdr's part for phones isn't running", body: err("start") ?? (s.noNode ? "It needs Node 20.6 or newer, and there's none on this Mac. No phone gets in until it runs." : "No phone gets in until it runs."), button: { label: "Start it", act: "start", kind: "primary" } });
  else if (s.on && s.busy === "start") out.push({ id: "dead", title: "Herdr's part for phones isn't running", body: "Starting it…" });
  else if (s.on && s.kr === false && !s.busy) out.push({ id: "kr", title: "Keep running is off", body: s.krAsk === "away" ? "Show the sidebar to do this" : "With Herdr closed, an agent hears what you answered on the phone only when Herdr is open again.", button: { label: s.krAsk === "turning" ? "Turning on…" : "Turn it on", act: "keep-running", kind: "primary", off: s.krAsk === "turning" } });
  const trouble = s.alive ? s.state?.trouble : null;
  if (s.phones === null || trouble?.list) out.push({ id: "list", title: "The list of your phones can't be read", body: "No phone gets in until it can. It's the file ~/.herdr/phone/phones.json." });
  if (trouble?.keys) out.push({ id: "keys", title: "This Mac's list for Remote Login can't be changed", body: "Until it can, no phone can be added. It's the file ~/.ssh/authorized_keys." });
  if (s.alive && s.state?.emptied) out.push({ id: "emptied", title: "No phone can get in", body: "~/.ssh/authorized_keys, the file that lets them in, is empty or gone. Put it back and they get in again. Adding a phone instead takes the ones listed here off the list." });
  if (s.ui.kept?.length) out.push({ id: "kept", title: "A key may still be in ~/.ssh/authorized_keys", body: `It changed while Herdr was writing it, so a key you took out or changed just then may still be in it: ${keyNames(s.ui.kept)}. Remove that line if you meant to.` });
  if (s.ui.missing?.length) out.push({ id: "missing", title: "A key may be missing from ~/.ssh/authorized_keys", body: `It changed ${timesWords(s.ui.missing.map((m) => m.at), s.now)} while Herdr was writing it, so a key you added then may not be in it: ${keyNames(s.ui.missing.map((m) => m.name))}. Look in the file first, and add it if it isn't there.` });
  if (s.ui.lost?.length) out.push({ id: "lost", title: "A change to ~/.ssh/authorized_keys was lost", body: `Another program saved this file in the same moment as Herdr, ${timesWords(s.ui.lost, s.now)}, and that was lost. Check that a key you added is there, and that one you took out is gone.` });
  if (s.alive && s.state?.typing?.ok === false && s.state.typing.why === "engine") out.push({ id: "typing", title: "Phones can't type right now", body: "An update of Herdr changed its live sessions. You can still look at them, and answer specs and decisions. An update of Workspaces brings typing back.", button: { label: "Open Updates", act: "open-updates" } });
  if (trouble?.update) out.push({ id: "update", title: "Herdr's part for phones wasn't updated", body: `Your phones get in as before. ${updateWhy(trouble.update, s.home)}` });
  for (const p of s.ui.taken ?? []) out.push({ id: `taken-${p.id}`, title: `${p.name}'s line was taken out`, body: `It's gone from this Mac's list for Remote Login, so this phone can't get in any more${homeOf(s)?.on ? ", not even in your home network, where Tailscale's admin page wouldn't have cut it off" : ""}. You can add it again.` });
  return out;
}

// --- Workspaces on the phone ---

export const UNREAD = "Which workspaces are on can't be read, so phones get none. Switch on the ones you want.";

// options.json's `off` as the worker reads it (phone/book.js options()): the ids that are off, or null when that can't be
// read, and then none is on. text: the file's, null when it isn't there, undefined when it can't be opened. written:
// switched.json's text ("" when it's there and can't be opened), or null when it isn't there. While it's there, a missing
// options.json can't be read either, nor one that lost its list, unless switched.json says that none was off.
export function offOf(text, written = null) {
  if (text === undefined) return null;
  if (text === null) return written === null ? [] : null;
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  if (j.off === undefined && written !== null && !noneOff(written)) return null;
  const off = j.off === undefined ? [] : j.off;
  return Array.isArray(off) && off.every((x) => typeof x === "string") ? off : null;
}
const noneOff = (written) => { try { const { off } = JSON.parse(written); return Array.isArray(off) && off.length === 0; } catch { return false; } };
// Whether phones get the conversations that belong to no workspace, by the same files: only when options.json says so and
// says which workspaces are off.
export function looseOf(text, written = null) { return Boolean(text) && offOf(text, written) !== null && JSON.parse(text).loose === true; }
const fold = (id) => String(id).normalize("NFC").toLowerCase(); // as phone/book.js compares ids
const names = (list) => `${joined(list)} ${list.length > 1 ? "are" : "is"}`;

// defs, order: the switcher's list and order. off: offOf(); asked: { id: on } while a switch is on its way. open: Hidden is
// unfolded. loose: { on: looseOf(), asked: on while its switch is on its way, count: how many belong to no workspace or null
// while that isn't known, history: false while History is off in Features }. The row's words, and the inner page:
// { line, bad, count, loose: { title, about, line, on, off }, sections: [{ title, link, rows: [{ id, name, on }] }] }.
export function workspacesView({ defs, order, off, asked = {}, open = false, loose: free = {} }) {
  const list = (defs ?? []).filter((d) => d && d.id), n = list.length, dark = new Set((off ?? list.map((d) => d.id)).map(fold));
  const row = (d) => ({ id: d.id, name: d.name || d.id, on: asked[d.id] ?? !dark.has(fold(d.id)) });
  const away = new Set(cleanHidden(order?.hidden, list.map((d) => d.id), list.find((d) => d.scratch)?.id ?? null));
  const groups = [], loose = [], hidden = [];
  for (const it of arrange(list, order)) for (const d of it.group ? it.members : [it.ws]) {
    if (away.has(d.id)) hidden.push(row(d));
    else if (!it.group) loose.push(row(d));
    else { if (groups.at(-1)?.title !== it.group) groups.push({ title: it.group, rows: [] }); groups.at(-1).rows.push(row(d)); }
  }
  const all = [...groups.flatMap((g) => g.rows), ...loose, ...hidden], out = all.filter((r) => !r.on), on = n - out.length, gone = hidden.filter((r) => !r.on).length;
  const few = out.length > 0 && out.length < 4, conv = looseView(free, off !== null), rest = free.history === false ? "History is off in Features, so phones see no conversations." : `${LOOSE} are ${conv.on ? "on" : `off${few ? " too" : ""}`}.`;
  return {
    line: off ? `${out.length ? `${on} of ${n}` : `All ${n}`}. ${few ? `${names(out.map((r) => r.name))} off. ` : ""}${rest}` : `${on} of ${n}`, loose: conv, bad: off ? null : UNREAD, count: out.length ? `${on} of ${n}` : `${n}`,
    sections: [
      ...groups,
      loose.length && { title: groups.length ? "No group" : null, rows: loose },
      hidden.length && { title: `Hidden in the switcher, ${hidden.length}${!open && gone ? `, ${gone} off` : ""}`, link: open ? "Hide" : "Show", rows: open ? hidden : [] },
    ].filter(Boolean),
  };
}
export const WORKSPACES = "Workspaces on the phone";
export const WORKSPACES_ABOUT = ["Of one that's off, a phone gets nothing: not its name, sessions, conversations, files, changes, specs or decisions.",
  "What other conversations say about it, or did in its folders, still shows. A terminal in another workspace can still open its files."];
const LOOSE = "Conversations without a workspace";
// Their own switch, off at first. known: the switches can be read; until then these are off too. In the answer, off: it
// can't be pressed. The mods' JavaScript has no grouping in toLocaleString.
function looseView({ on = false, asked = null, count = null, history = true }, known) {
  const is = asked ?? (known && on === true), many = Number.isFinite(count) ? (count > 0 ? String(count).replace(/\B(?=(\d{3})+$)/g, ",") : "None") : "Ones";
  return { title: LOOSE, about: `${many} from folders outside all your workspaces.`, line: history === false ? "No phone sees any now: History is off in Features." : is ? "" : "Off: no phone sees them.", on: is, off: asked !== null || history === false };
}

// --- What phones did ---

export const DID = "What phones did";
export const DID_ABOUT = "The last 100 things. What was typed or written is never in it.";
const DID_NONE = "Nothing yet. What a phone opens, types in and answers shows here.";
const DID_UNREAD = "This list can't be read right now.";
export const DID_STEP = 20; // lines at first, and with each "Show 20 more"

// What one line says, or null for a kind this version doesn't know.
function didWords(e) {
  const on = String(e.on ?? ""), named = `“${on}”`, thing = e.of === "decision" ? "decision" : "spec", n = Number(e.count) || 1;
  switch (e.what) {
    case "connected": return "Connected";
    case "opened": return `Opened ${on}`;
    case "typed": return `Typed in ${on}${e.until && clock(e.until) !== clock(e.at) ? ` until ${clock(e.until)}` : ""}`;
    case "message": return `Sent a message to ${on}`;
    case "interrupted": return `Interrupted ${on}`;
    case "question": return `Answered a question in ${on}`;
    case "accept": return `Accepted the ${thing} ${named}`;
    case "decline": return `Declined the ${thing} ${named}`;
    case "changes": return `Asked for changes to ${named}`;
    case "answers": return `Answered ${n} question${n === 1 ? "" : "s"} of ${named}`;
    default: return null;
  }
}
// list: did.json's, newest first, or null when it can't be read. most: how many lines are drawn. The row's words and the
// inner page: { line, days: [{ title, rows: [{ id, time, what, ws, place, phone }] }], more, empty }.
// bad: did.json is there and can't be read.
export function didView(list, { now, most = DID_STEP, bad = false }) {
  if (bad) return { line: DID_UNREAD, days: [], more: 0, empty: DID_UNREAD };
  const all = (Array.isArray(list) ? list : []).map((e) => (e && Number.isFinite(e.at) ? { e, what: didWords(e) } : null)).filter((x) => x?.what).slice(0, 100), days = [];
  for (const [i, { e, what }] of all.slice(0, most).entries()) {
    const n = daysAgo(e.at, now), title = n <= 0 ? "Today" : n === 1 ? "Yesterday" : dateWords(e.at, now);
    if (days.at(-1)?.title !== title) days.push({ title, rows: [] });
    days.at(-1).rows.push({ id: i, time: clock(e.at), what, ws: e.what === "connected" ? null : e.ws ?? null, place: e.what === "connected" ? "This Mac" : String(e.place ?? ""), phone: String(e.name ?? "") });
  }
  return { line: lastDid(all[0], now), days, more: Math.max(0, all.length - most), empty: all.length ? null : DID_NONE };
}
// "Last: Alex's iPhone, 9:43, accepted the spec “Invite people”", "Last: Alex's iPhone connected at 9:41".
function lastDid(x, now) {
  if (!x) return "Nothing yet";
  const { e, what } = x, n = daysAgo(e.at, now), today = n <= 0, on = today || n === 1 ? whenWords(e.at, now) : `on ${dateWords(e.at, now)}`;
  if (e.what === "connected") return `Last: ${e.name} connected ${today ? `at ${clock(e.at)}` : on}`;
  return `Last: ${e.name}, ${today ? clock(e.at) : on}, ${what[0].toLowerCase()}${what.slice(1)}`;
}

// home: the switch for the home network is on.
export const REMOVE_WORDS = (name, home = false) => `Remove ${name}? It's cut off within seconds${home ? ", in your home network too, where Tailscale's admin page doesn't cut it off. What" : ", and what"} it kept is wiped the next time it reaches this Mac. What it typed into a terminal stays. Other apps on that phone keep their own access.`;

export function phoneView(s) {
  const { now, ui } = s, list = listed(s.phones), n = list.length, st = s.state ?? {};
  const live = s.on && s.alive && s.busy !== "on" && s.busy !== "off";
  const home = homeOf(s), homeOn = Boolean(home?.on);
  // Whether phones on the list get in from the home network, whatever becomes of Tailscale: null when nobody does. An entry
  // changed by hand may not let its phone in there. The worker's notification goes by the same (worker.js atHome()).
  const at = live && homeOn && loginFine(st) && !st.emptied && home.now?.why !== "unknown" && (home.open || !home.here || home.looking) && list.some((p) => !home.hand?.includes(p.id) && !home.far?.includes(p.id)) ? home : null;
  const off = live ? offRows(st, at) : [], ready = live && !off.length;
  const kr = s.kr;
  const line = s.busy === "on" ? "Turning it on…" : s.busy === "off" ? "Turning it off…"
    : s.on ? (kr === true ? "Keep running is on too, so automations run with Herdr closed." : "")
    : !s.used ? "Turning it on also turns on Keep running, so automations run with Herdr closed too."
    : kr === true ? "Off: no phone gets in. Keep running stays on, and you can turn it off in Automations."
    : kr === false ? "Off: no phone gets in. Turning it on also turns on Keep running." : "Off: no phone gets in.";
  const failed = !s.busy && (s.error?.what === "on" || s.error?.what === "off") ? s.error.text : null;
  const view = {
    boxes: boxes(s),
    main: { title: "Herdr on your phone", about: n ? "" : "See what waits, open your sessions and answer, from an iPhone or an Android phone.", line: failed ?? line, bad: Boolean(failed), on: s.busy === "on" || (s.on && s.busy !== "off"), off: Boolean(s.busy),
      caption: s.on && s.notices === false ? { text: "Desktop notifications are off, so none comes when a phone is added, or when Tailscale or Remote Login goes off.", link: { label: "Turn them on in Features", act: "open-features" } } : null },
    home: homeView(s), needs: null, off: null, gone: null, phones: null, awake: null, workspaces: null, did: null,
  };
  if (!s.used && !s.on && !n) {
    if (!s.busy) view.needs = [
      { title: "The Herdr app on your phone", about: "It isn't public yet and can't be downloaded. Without it this page does nothing for you." },
      { title: "Tailscale, on this Mac and on the phone", about: "A phone runs one VPN at a time, so a work VPN on it cuts Herdr off." },
      { title: "Remote Login on this Mac", about: "It also lets anyone on your Wi-Fi try this Mac's password, unless it accepts keys only." },
      { title: "This Mac awake and logged in", about: "After a restart, log in and open Herdr once." },
    ];
    return view;
  }
  if (off.length) view.off = { title: at ? "Your phones get in only at home" : n ? "Your phones can't connect" : "Before a phone can connect", rows: off };
  if (ui.gone) view.gone = { title: `${ui.gone} is removed`, body: homeOn ? "It can't get in any more, not even in your home network, where Tailscale's admin page wouldn't have cut it off. If it's lost, remove it on that page too." : "It can't get in any more. If it's lost, remove it on Tailscale's admin page too." };

  const step = live ? codeStep(ui.code, st) : null, just = list.some((p) => p.id === ui.just) ? ui.just : null;
  const rows = list.map((p) => {
    const ask = ui.rem === p.id ? REMOVE_WORDS(p.name, homeOn) : null;
    if (just === p.id) return { k: "name", id: p.id, name: p.name, title: "What should this phone be called?", about: `Added ${whenWords(p.added, now)}. Not yours?`, link: "Remove it", ask };
    if (ui.ren === p.id) return { k: "rename", id: p.id, name: p.name };
    const here = (ready || at?.here || at?.looking) && st.online?.includes(p.id);
    return { k: "phone", id: p.id, name: p.name, about: `Added ${whenWords(p.added, now)} · ${here ? "Connected now" : lastWords(p.last, now)}`, quiet: !s.on, menu: ui.menu === p.id, ask };
  });
  const ends = ready && st.tailscale?.ends > now ? dateWords(st.tailscale.ends, now) : null;
  if (just) {
    rows.push({ k: "note", id: "lost", title: "If it's lost while you're out", about: homeOn ? "First remove it on Tailscale's admin page, from any browser. That cuts it off at once, but not in your home network: only removing it here does that. So do it as soon as you're back." : "First remove it on Tailscale's admin page, from any browser. That cuts it off at once. Then remove it here too as soon as you're back, because whoever has its code could sign it in again." });
    if (ends) rows.push({ k: "note", id: "ends", title: `This Mac's sign-in at Tailscale ends on ${ends}`, about: `After that your phone ${homeOn ? "gets in only at home" : "can't reach it"}. On the same page, switch off “key expiry” for this Mac.`, button: { label: "Open the admin page", act: "open-admin", kind: "plain" } });
  }
  const adding = step && step.k !== "added" ? addRow(step, now) : null;
  if (adding) rows.push({ ...adding, add: true });
  else if (!n && s.on && s.phones !== null) {
    if (live && !ready) rows.push({ k: "say", add: true, text: onceWords(off) });
    else if (live) rows.push({ k: "say", add: true, text: "No phone yet. This Mac asks for Touch ID or your password, then shows a code for the phone to scan.", button: { label: "Add a phone", act: "code", kind: "primary" } });
    else rows.push({ k: "say", add: true, text: "No phone yet." });
  }
  const open = Boolean(ui.rem || ui.ren);
  if (rows.length) view.phones = {
    count: n > 1 ? n : null, rows,
    add: n && s.on && s.busy !== "off" && !adding && !just && !open ? { label: "Add a phone", act: "code", kind: "plain", off: !ready } : null,
    captions: n && s.on && !adding && !just ? [
      { text: homeOn ? "Lost one while you're out? Remove it on Tailscale's admin page first, from any browser. That doesn't cut it off in your home network: only removing it here does." : "Lost one while you're out? Remove it on Tailscale's admin page first, from any browser, then here." },
      ends && { text: `This Mac's sign-in at Tailscale ends on ${ends}, unless you switch off “key expiry” for it there.`, link: { label: "Open the admin page", act: "open-admin" } },
    ].filter(Boolean) : [],
  };
  if (s.on && s.busy !== "on" && s.busy !== "off") view.awake = { title: "Keep this Mac awake", about: "While it's plugged in and its lid is open. The screen still goes off and locks.", on: s.awake === true,
    line: !s.awake ? "Off: when this Mac sleeps, it doesn't answer your phone." : live && st.plugged === false ? "On battery now, so it can fall asleep and stop answering." : "", amber: Boolean(s.awake) };
  if (view.awake && s.workspaces) view.workspaces = s.workspaces;
  view.did = s.did ?? null; // it stays while phones are switched off: what they did is still worth reading then

  // One filled button: what the person is in the middle of comes first, then the topmost. A red Remove stands alone.
  const mine = rows.some((r) => r.button?.kind === "primary" || r.k === "name" || r.k === "rename");
  const asked = rows.some((r) => r.ask);
  let taken = mine || asked;
  for (const b of [...view.boxes, ...off]) if (b.button) { if (taken) b.button.kind = "plain"; else if (b.button.kind === "primary") taken = true; }
  if (asked) for (const r of rows) if (r.button?.kind === "primary") r.button.kind = "plain";
  view.saveKind = asked ? "plain" : "primary";
  return view;
}
