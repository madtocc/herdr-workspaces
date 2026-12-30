// Settings > Phone: Herdr on your phone. The page is there on a Mac with its experiment on (phoneListed(), which
// settingsbuild.js asks for the list at the left). What it says is phonefacts.js'; this draws it and runs
// ws-switcher's herdr-ws-phone.
//
// While it's shown it reads ~/.herdr/phone each second: switch, phones.json, options.json, state.json and what both lists are
// made of (did.json, looked.json), which that folder's own program writes. The code itself comes only as the command's answer
// and stays in this window's memory (view.wsx.ph.shape): never in shared state, which Herdr writes to disk. Leaving the page or
// closing Settings ends a code nobody scanned (phoneLeft()).
//
// The menu, the rename field and the question before Remove use the window's `picking` ("wsx-ph-…"), as Accounts does,
// so Escape and a section change close them.

import { div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Popup, InputState, Input } from "gpui-base";
import { theme, shared, home, appHome, notify, readTextFile, settings, window as win } from "herdr";
import { exec } from "./posix.js";
import { phoneView, workspacesView, offOf, looseOf, WORKSPACES, WORKSPACES_ABOUT, codeStep, listed, takenOut, leftWords, FRESH, ADMIN_URL, GET_TAILSCALE_URL } from "./phonefacts.js";
import { ALLOWED, allowedText, kept, didView, lookedView, readingView, onlineNow, pager, DID, DID_ABOUT, DID_STEP, LOOKED, LOOKED_ABOUT } from "./phonelists.js";
import { group, page, card, row, cell, box, textLink } from "./look.js";
import { alertsView } from "./alertview.js";
import { alertPage, askedOf } from "./alertpage.js";
import { withAlpha } from "./alphafacts.js";
import { workspaceMark } from "./browserfacts.js";

const RENAME = "wsx-ph-rename", ASK = "wsx-ph-ask", MENU = "wsx-ph-menu", INNER = "wsx-ph-ws", DIDS = "wsx-ph-did", LOOKS = "wsx-ph-looked"; // INNER, DIDS, LOOKS: the pages behind "Workspaces on the phone", "What phones did" and "What phones looked at"
// A window narrower than this has no room for a line of both lists beside its workspace and phone: the dialog is 880 wide
// at most, and its menu, edges and those two take the rest.
const ALERTS = "wsx-ph-alerts"; // the page behind "Alerts"
const NARROW = 820;
const EACH = 30000;       // ms between two asks for a fresh look at Tailscale and Remote Login, within the worker's minute (worker.js ASKED)
const AGAIN = 10000;      // ms until looked.json is tried again when its text took too long, or was too long to be read the usual way
const PX = 4, EDGE = 4;   // of the code: 4 px a module, 4 modules of white around it
const dir = () => `${home()}/.herdr/phone`;

// Whether the page is in the list: a Mac, with its experiment on (the shared settings, so the list follows at once).
export const phoneListed = () => (win()?.platform ?? "macos") === "macos" && shared("workspaces.settings")?.experimental?.phone === true;

// herdr-ws-phone under Herdr's own home (the sandbox's in the sandbox): { ok, … } or { ok: false, why, said }.
async function call(args, timeout = 60000) {
  const r = await exec("env", [`HOME=${home()}`, `${appHome()}/mods/ws-switcher/bin/herdr-ws-phone`, ...args, "--json"], { timeout })
    .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  try { return JSON.parse(r.stdout); } catch { return { ok: false, why: "failed", said: String(r.stderr ?? "").trim().split("\n").pop() || "herdr-ws-phone gave no reason." }; }
}
const openIt = (args) => exec("/usr/bin/open", args, { timeout: 15000 }).then((r) => { if (r.code) throw new Error(String(r.stderr).trim()); })
  .catch((e) => notify({ title: "Couldn't open it", body: String(e?.message ?? e), level: "error" }));

// From packageInit.
export function phoneInit(view, cx) {
  const ph = {
    read: null,      // { on, used, state, phones, awake, noNode } as last read
    text: "",        // what that was read from, so nothing is drawn again for nothing
    busy: null, error: null, onAt: 0,
    code: null,      // { tag, phase, why, id, end, at }: the code this page asked for
    shape: null,     // the code as one path, built when it came (a render has 50 ms)
    plate: 236,      // its size, kept for the grey plate after it, so the page keeps its height
    just: null,      // the phone that was just added, until it has its name
    named: null,     // the phone whose name is in the field: one field for the new phone and for Rename
    who: null,       // the phone whose menu, rename field or question is open (with picking)
    gone: null, taken: [], kept: [], missing: [], lost: [], awakeAsk: null, wsAsk: {}, looseAsk: null, faceAsk: {}, homeAsk: null, homeBad: null, shown: false, hid: false, did: null, didText: undefined, didBad: false, most: DID_STEP, from: 0, blank: null, askedAt: 0, closedAt: 0, drawnAt: 0,
    seen: undefined, seenText: undefined, triedAt: 0, // looked.json as kept() has it (null: it can't be read), the text that was, and when a try began
    name: InputState.new({ value: "", placeholder: "A name for it" }), nameFocused: false,
  };
  view.wsx.ph = ph;
  ph.name.on("focus", (_e, cx) => { ph.nameFocused = true; cx.notify(); });
  ph.name.on("blur", (_e, cx) => { ph.nameFocused = false; cx.notify(); });
  ph.name.on("submit", (_e, cx) => saveName(view, cx));
  cx.timer.every(500, (cx) => { if (view.section === "phone") look(view, cx); });
}

// A file of ~/.herdr/phone: its text, null when it isn't there, and `bad` when it can't be opened.
const one = (n) => readTextFile(`${dir()}/${n}`).then((t) => ({ t: t ?? null }), () => ({ t: null, bad: true }));
// What the switches of Workspaces on the phone say: { off, loose }.
function switchesIn(opts, switched) {
  const said = [opts.bad ? undefined : opts.t, switched.bad ? "" : switched.t];
  return { off: offOf(...said), loose: looseOf(...said) };
}

// The page came up.
export function phoneShown(view, cx) { Object.assign(view.wsx.ph, { shown: true, askedAt: 0 }); look(view, cx, true); }

// The page was left, or Settings closed: a code nobody scanned ends (a phone that already scanned it is still added),
// and what the page said about the last visit goes.
export function phoneLeft(view) {
  const ph = view.wsx?.ph;
  if (!ph) return;
  const c = ph.code;
  Object.assign(ph, { code: null, shape: null, just: null, who: null, gone: null, taken: [], kept: [], missing: [], lost: [], error: null, homeBad: null, shown: false, hid: false, most: DID_STEP, from: 0, blank: null });
  if (c && (c.phase === "ask" || c.phase === "show")) call(["code", "--stop", c.tag], 10000);
}

// Reads the folder: each second, twice as often while a code is on its way.
function look(view, cx, now = false) {
  const ph = view.wsx.ph;
  if (ph.reading || (!now && !ph.code && Date.now() - (ph.readAt ?? 0) < 900)) return;
  ph.reading = true;
  cx.spawn(async (cx) => {
    const [sw, list, state, opts, why, desk, kept, switched, did, house, looked] = await Promise.all(["switch", "phones.json", "state.json", "options.json", "run/why", "../notify/switch", "keys-kept.json", "switched.json", "did.json", "home.json", "looked.json"].map(one));
    ph.reading = false;
    ph.readAt = Date.now();
    const json = (t) => { try { return JSON.parse(t); } catch { return undefined; } };
    const st = state.t ? json(state.t) ?? ph.read?.state ?? null : null;
    const book = list.t === null ? [] : json(list.t)?.phones;
    const opt = opts.t ? json(opts.t) ?? {} : {};
    const was = ph.read, more = did.t !== ph.didText || Boolean(did.bad) !== ph.didBad; // up to 100 lines, so parsed only when it changed
    if (more) { const l = did.t === null ? [] : json(did.t)?.list; Object.assign(ph, { didText: did.t, didBad: Boolean(did.bad), did: Array.isArray(l) && !did.bad ? l : null }); }
    ph.read = { on: (sw.t ?? "").trim() === "on", used: sw.t !== null, state: st, phones: Array.isArray(book) ? book : null, awake: opt?.awake === true, ...(st?.trouble?.switches && Date.now() - st.at < FRESH ? { off: null, loose: false } : switchesIn(opts, switched)), homeOn: Boolean(house.t && json(house.t)?.on === true), noNode: (why.t ?? "").trim() === "no-node", notices: (desk.t ?? "").split("\n")[0] !== "off", kept: (kept.t && json(kept.t)?.names) || [], missing: (kept.t && json(kept.t)?.missing) || [], lost: (kept.t && json(kept.t)?.lost) || [] };
    if (view.section === "phone") follow(view, cx);
    askNow(view);
    takeLooked(view, cx, looked);
    const alive = Boolean(st && Date.now() - st.at < FRESH), code = codeStep(ph.code, st);
    const text = JSON.stringify([ph.read.on, ph.read.used, ph.read.homeOn, { ...st, at: 0 }, ph.read.phones, opt, why.t, ph.read.notices, ph.kept, ph.missing, ph.lost, alive, code?.k === "show" ? leftWords(code.end - Date.now()) : code, shared("workspaces.runner")?.on]);
    if (!was || more || text !== ph.text || Date.now() - ph.drawnAt > 30000) { ph.text = text; ph.drawnAt = Date.now(); cx.notify(); }
  });
}

// While the page is shown its folder's program looks at Tailscale and Remote Login as often as the page needs; with nobody there
// only once a minute. So it's asked at once, and again every EACH; what it finds is in state.json at the next read.
function askNow(view) {
  const ph = view.wsx.ph;
  if (!ph.shown || view.section !== "phone" || !ph.read.on || win()?.visible === false || Math.abs(Date.now() - ph.askedAt) < EACH) return;
  ph.askedAt = Date.now();
  call(["look"], 15000);
}

// looked.json, for both lists: taken apart only when its text changed. A full one can take longer than the 500 ms a timer has
// while the Mac is busy, and a call that's cut off never ends: none of its lines runs any more. So that has a timer of its own
// and nothing waits for it: what was there stays on the page, and the next look tries again once AGAIN is over. Herdr's
// readTextFile refuses more than 1 MiB; then cat reads it, as seldom, and only while the page shows.
function takeLooked(view, cx, { t, bad }) {
  const ph = view.wsx.ph;
  if ((bad ? !ph.shown : ph.seen !== undefined && t === ph.seenText) || Math.abs(Date.now() - ph.triedAt) < AGAIN) return;
  ph.triedAt = Date.now();
  if (!bad) return apart(view, cx, t);
  cx.spawn(async (cx) => {
    const r = await exec("/bin/cat", [`${dir()}/looked.json`], { timeout: 8000 }).catch(() => null);
    if (r?.code === 0) return apart(view, cx, r.stdout, true);
    Object.assign(ph, { seen: null, seenText: undefined });
    cx.notify();
  });
}
function apart(view, cx, text, long = false) {
  cx.timer.after(1, (cx) => {
    const ph = view.wsx.ph;
    if (ph.seen === undefined || text !== ph.seenText) {
      const seen = kept(text);
      Object.assign(ph, { seen, seenText: text });
      cx.notify();
    }
    if (!long) ph.triedAt = 0;
  });
}

// What a read changes on the page itself.
function follow(view, cx) {
  const ph = view.wsx.ph, { phones, state } = ph.read;
  if (ph.homeBad && JSON.stringify(state?.home) !== ph.homeBad.was) ph.homeBad = null; // the row says how it is now
  // A line taken out by hand is said once, here, until the page is left.
  for (const p of takenOut(phones)) if (!ph.taken.some((x) => x.id === p.id)) { ph.taken.push({ id: p.id, name: p.name }); call(["told", p.id], 15000); }
  // So are keys that stayed in authorized_keys although they were taken out while Herdr wrote it, those that may be missing
  // ({ name, at }), and when another program's whole file was lost (lost: times).
  const { kept, missing, lost } = ph.read, had = (m) => ph.missing.some((x) => x.name === m.name && x.at === m.at);
  if (kept.some((n) => !ph.kept.includes(n)) || missing.some((m) => !had(m)) || lost.some((at) => !ph.lost.includes(at))) {
    Object.assign(ph, { kept: [...new Set([...ph.kept, ...kept])], missing: [...ph.missing.filter((x) => !missing.some((m) => m.name === x.name)), ...missing], lost: [...new Set([...ph.lost, ...lost])] });
    call(["told", "keys", JSON.stringify({ names: kept, missing, lost })], 15000);
  }
  if (ph.just && !listed(phones).some((p) => p.id === ph.just)) ph.just = null;
  nameNew(view);
  const c = ph.code;
  if (c?.phase !== "show") return;
  const step = codeStep(c, state);
  if (!step) { ph.code = null; ph.shape = null; return; }
  if (step.k !== "show") ph.shape = null;
  const p = step.k === "added" ? listed(phones).find((x) => x.id === step.phone) : null;
  if (!p) return;
  ph.code = null;
  ph.just = p.id;
  ph.taken = [];
  nameNew(view);
  cx.timer.after(120, () => { if (ph.just === p.id && !view.picking) ph.name.focus(); });
}

// The new phone's own name into the field. While another phone is being renamed the field is that one's: the new phone
// is a plain row then, and gets it once that's over (however it was closed).
function nameNew(view) {
  const ph = view.wsx.ph, p = ph.just && ph.named !== ph.just && view.picking !== RENAME ? listed(ph.read?.phones).find((x) => x.id === ph.just) : null;
  if (p) edit(ph, p, !view.picking);
}

// The name field with that name in it, selected.
function edit(ph, { id, name }, focus = true) {
  ph.named = id;
  ph.name.set_value(name);
  ph.name.set_selected_range({ start: 0, end: encodeURIComponent(name).replace(/%[0-9A-F]{2}/g, "_").length });
  if (!focus) return;
  ph.nameFocused = true;
  ph.name.focus();
}
function closePicking(view, cx) {
  const ph = view.wsx.ph;
  view.picking = null;
  ph.who = null;
  view.handle?.focus();
  nameNew(view);
  cx.notify();
}

// --- what a press does ---

// One path for the whole code: a rectangle for each run of dark modules in a row ("1" is dark).
function shapeOf(rows) {
  let b = PathBuilder.fill();
  rows.forEach((line, r) => {
    for (const m of line.matchAll(/1+/g)) {
      const x = (m.index + EDGE) * PX, y = (r + EDGE) * PX, X = x + m[0].length * PX, Y = y + PX;
      b = b.move_to(x, y).line_to(X, y).line_to(X, Y).line_to(x, Y).close();
    }
  });
  return { path: b.build(), size: (rows.length + 2 * EDGE) * PX };
}

function askCode(view, cx) {
  const ph = view.wsx.ph;
  if (ph.code?.phase === "ask") return;
  const c = { tag: `page${Date.now()}${Math.random().toString(36).slice(2, 8)}`, phase: "ask" };
  Object.assign(ph, { code: c, shape: null, gone: null, just: null });
  closePicking(view, cx);
  cx.spawn(async (cx) => {
    const r = await call(["code", "--as", c.tag], 150000);
    if (ph.code !== c) { if (r.ok) call(["code", "--stop", c.tag], 10000); return; } // cancelled, or the page was left meanwhile
    if (r.ok) { ph.shape = shapeOf(r.rows); ph.plate = ph.shape.size; Object.assign(c, { phase: "show", id: r.id, end: r.end, at: Date.now() }); }
    else {
      Object.assign(c, { phase: r.why === "refused" ? "refused" : r.why === "password" || r.why === "cant" ? "cant" : "no", why: r.why });
      if (c.phase === "no" && !["busy", "failed"].includes(c.why)) ph.code = null; // something is off, and the page says what
    }
    look(view, cx, true);
    cx.notify();
  });
}
function stopCode(view, cx) {
  const ph = view.wsx.ph, c = ph.code;
  Object.assign(ph, { code: null, shape: null });
  cx.notify();
  if (c) call(["code", "--stop", c.tag], 10000);
}

// The switch, and Start it: one at a time.
function turn(view, what, cx) {
  const ph = view.wsx.ph;
  if (ph.busy) return;
  Object.assign(ph, { busy: what, error: null, gone: null });
  if (what === "off") Object.assign(ph, { code: null, shape: null, just: null });
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call([`--${what}`], 90000);
    ph.busy = null;
    if (!r.ok) ph.error = { what, text: r.said ?? "It didn't work." };
    else if (what === "on" && r.keepRunning) ph.onAt = Date.now(); // the switcher says so in a few seconds
    look(view, cx, true);
    cx.notify();
  });
}
function flipAwake(view, cx) {
  const ph = view.wsx.ph;
  if (ph.awakeAsk !== null) return;
  ph.awakeAsk = !ph.read?.awake;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call(["awake", ph.awakeAsk ? "on" : "off"], 20000);
    if (r.ok) ph.read.awake = ph.awakeAsk;
    else notify({ title: "Couldn't change it", body: r.said ?? "", level: "error" });
    ph.awakeAsk = null;
    look(view, cx, true);
    cx.notify();
  });
}

// The home network's switch, and Use this network instead: "on", "off" or "here".
function turnHome(view, to, cx) {
  const ph = view.wsx.ph, was = JSON.stringify(ph.read?.state?.home); // the refusal goes once this has changed, also while the command runs
  if (ph.homeAsk) return;
  Object.assign(ph, { homeAsk: to, homeBad: null });
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call(["home", to], 20000);
    ph.homeAsk = null;
    if (!r.ok) ph.homeBad = ph.shown ? { to, why: r.why, was } : null;
    else { ph.read.homeOn = r.home.on; if (ph.read.state) ph.read.state.home = r.home; } // or the switch would jump back until the next look
    look(view, cx, true);
    cx.notify();
  });
}

// A workspace's switch moves at once, and goes back when it couldn't be written. Each one goes by itself.
function flipWorkspace(view, id, on, cx) {
  const ph = view.wsx.ph;
  if (id in ph.wsAsk) return;
  ph.wsAsk[id] = on;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call(["workspace", id, on ? "on" : "off"], 20000);
    if (!r.ok) notify({ title: "Couldn't change it", body: r.said ?? "", level: "error" });
    // What the file says now, or the switch would jump back until the next look.
    else Object.assign(ph.read, switchesIn(...(await Promise.all(["options.json", "switched.json"].map(one)))));
    delete ph.wsAsk[id];
    cx.notify();
  });
}
// The switch for conversations without a workspace: as a workspace's.
function flipLoose(view, on, cx) {
  const ph = view.wsx.ph;
  if (ph.looseAsk !== null) return;
  ph.looseAsk = on;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call(["loose", on ? "on" : "off"], 20000);
    if (!r.ok) notify({ title: "Couldn't change it", body: r.said ?? "", level: "error" });
    else Object.assign(ph.read, switchesIn(...(await Promise.all(["options.json", "switched.json"].map(one)))));
    ph.looseAsk = null;
    cx.notify();
  });
}
// A phone's switch for Face ID: as a workspace's.
function flipFace(view, id, on, cx) {
  const ph = view.wsx.ph;
  if (id in ph.faceAsk) return;
  ph.faceAsk[id] = on;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await call(["face", id, on ? "on" : "off"], 20000);
    if (!r.ok) notify({ title: "Couldn't change it", body: r.said ?? "", level: "error" });
    else { const p = listed(ph.read.phones).find((x) => x.id === id); if (p) p.face = r.face; } // or the switch would jump back until the next look
    delete ph.faceAsk[id];
    look(view, cx, true);
    cx.notify();
  });
}
function openInner(view, which, cx) {
  Object.assign(view.wsx.ph, { who: null, hid: false, most: DID_STEP, from: 0, blank: null });
  view.picking = which;
  view.handle?.focus();
  if (which !== INNER) fromTop(view, cx);
  cx.notify();
}
// The window stays scrolled as far as it was, so a list that takes the place of another one, or of the page, would show its
// end first. Drawn once without its lines there's nothing to scroll, and it begins at the top.
function fromTop(view, cx) {
  const ph = view.wsx.ph, blank = ph.blank = { drawn: false };
  let left = 25; // while the window isn't drawn at all
  const fill = (cx) => {
    if (ph.blank !== blank) return;
    if (!blank.drawn && left-- > 0) return cx.timer.after(40, fill);
    ph.blank = null;
    cx.notify();
  };
  cx.timer.after(40, fill);
}

function saveName(view, cx) {
  const ph = view.wsx.ph, id = view.picking === RENAME ? ph.who : ph.just;
  const p = listed(ph.read?.phones).find((x) => x.id === id), name = String(ph.name.value() ?? "").trim();
  if (!p || !name || ph.named !== id) return;
  if (ph.just === id) ph.just = null;
  closePicking(view, cx);
  if (name === p.name) return;
  const was = p.name;
  p.name = name;
  cx.spawn(async (cx) => {
    const r = await call(["rename", id, name], 20000);
    if (!r.ok) { p.name = was; notify({ title: "Couldn't rename it", body: r.said ?? "", level: "error" }); }
    look(view, cx, true);
    cx.notify();
  });
}
function openPick(view, pick, id, cx) {
  const ph = view.wsx.ph;
  if (pick === MENU && Date.now() - ph.closedAt < 250) return; // the press that closed the menu was on its own button
  const p = listed(ph.read?.phones).find((x) => x.id === id);
  if (!p) return;
  view.picking = pick;
  ph.who = id;
  if (pick === RENAME) { ph.just = null; edit(ph, p); } else view.handle?.focus();
  cx.notify();
}
function remove(view, cx) {
  const ph = view.wsx.ph, p = listed(ph.read?.phones).find((x) => x.id === ph.who);
  if (!p || view.picking !== ASK) return;
  closePicking(view, cx);
  cx.spawn(async (cx) => {
    const r = await call(["remove", p.id], 20000);
    if (r.ok) { p.removed = Date.now(); p.how = "page"; ph.gone = p.name; if (ph.just === p.id) ph.just = null; }
    else notify({ title: `Couldn't remove ${p.name}`, body: r.said ?? "", level: "error" });
    look(view, cx, true);
    cx.notify();
  });
}

// --- drawn with the Settings window's own pieces (kit: extras.js' toggle, askRunner and runnerPending) ---

function button(t, id, b, onClick) {
  const primary = b.kind === "primary", danger = b.kind === "danger";
  return h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(7).border_1()
    .border_color(primary ? t.solid : danger ? t.blocked : t.border).bg(primary ? t.solid : danger ? t.blocked : t.raised)
    .text_size(13).font_medium().text_color(primary ? t.solid_foreground : danger ? t.background : t.foreground)
    .when(Boolean(b.off), (el) => el.opacity(0.45))
    .when(!b.off, (el) => el.cursor_pointer().hover((s) => (primary || danger ? s.opacity(0.88) : s.bg(t.hover))).on_click(onClick))
    .child(b.label);
}
const quiet = (t, id, label, onClick) => div().id(id).flex_none().text_size(12.5).text_color(t.muted).cursor_pointer()
  .hover((s) => s.text_color(t.foreground)).on_click(onClick).child(label);
const title = (t, text) => div().text_size(13.5).text_color(t.foreground).child(text);
const small = (t, text) => div().text_size(12).line_height("17px").text_color(t.muted).child(text);
const waiting = (t, text, about) => h_flex().flex_1().min_w(0).gap(8).items_center()
  .child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900))
  .child(v_flex().flex_1().min_w(0).text_size(12).line_height("17px").text_color(t.muted).child(text).when(Boolean(about), (el) => el.child(div().child(about))));

function press(view, kit, act, cx) {
  const acts = {
    code: () => askCode(view, cx), "code-stop": () => stopCode(view, cx), start: () => turn(view, "start", cx),
    "home-here": () => turnHome(view, "here", cx),
    "keep-running": () => kit.askRunner(view.wsx, "on", true, cx),
    "open-tailscale": () => openIt(["-a", "Tailscale"]), "get-tailscale": () => openIt([GET_TAILSCALE_URL]), "open-admin": () => openIt([ADMIN_URL]),
    "open-sharing": () => openIt(["x-apple.systempreferences:com.apple.Sharing-Settings.extension"]),
    "open-updates": () => { view.section = "updates"; view.picking = null; cx.notify(); },
    "open-features": () => { view.section = "features"; view.picking = null; cx.notify(); },
    "open-users": () => { view.wsx.ph.code = null; openIt(["x-apple.systempreferences:com.apple.Users-Groups-Settings.extension"]); cx.notify(); },
  };
  acts[act]?.();
}

// The question before Remove, in the row it's about.
function question(t, view, r, inner) {
  if (!r.ask) return inner;
  return v_flex().w_full().child(inner)
    .child(h_flex().id(`wsx-ph-ask-${r.id}`).mx(16).mb(12).px(12).py(10).gap(12).items_center().rounded(8).bg(withAlpha(t.blocked, "1a"))
      .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").text_color(t.foreground).child(r.ask))
      .child(quiet(t, `wsx-ph-ask-no-${r.id}`, "Cancel", (_e, cx) => closePicking(view, cx)))
      .child(button(t, `wsx-ph-ask-yes-${r.id}`, { label: "Remove", kind: "danger" }, (_e, cx) => remove(view, cx))));
}

function menu(t, view, r) {
  const ph = view.wsx.ph;
  const item = (id, label, red, onClick) => h_flex().id(`wsx-ph-${id}-${r.id}`).h(30).px(9).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
    .text_size(13).text_color(red ? t.blocked : t.foreground).on_click(onClick).child(label);
  const trigger = div().id(`wsx-ph-more-${r.id}`).w(26).h(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
    .bg(r.menu ? t.hover : "#00000000").hover((s) => s.bg(t.hover)).tooltip(`More for ${r.name}`)
    .on_click((_e, cx) => (r.menu ? closePicking(view, cx) : openPick(view, MENU, r.id, cx)))
    .child(svg("mods/ws-settings/more.svg").size(15).text_color(r.menu ? t.foreground : t.muted));
  return Popup.new(`wsx-ph-menu-${r.id}`, trigger).anchor("top_right").when(r.menu, (el) => el.content(
    v_flex().id(`wsx-ph-pop-${r.id}`).w(160).p(5).rounded(9).border_1().border_color(t.border).bg(t.popover)
      .on_mouse_down_out((_e, cx) => { ph.closedAt = Date.now(); closePicking(view, cx); })
      .child(item("rename", "Rename…", false, (_e, cx) => openPick(view, RENAME, r.id, cx)))
      .child(item("remove", "Remove…", true, (_e, cx) => openPick(view, ASK, r.id, cx)))));
}

function drawRow(t, view, kit, r, saveKind) {
  const ph = view.wsx.ph;
  const act = (b, id) => (b ? (b.kind === "link" ? quiet(t, id, b.label, (_e, cx) => press(view, kit, b.act, cx)) : button(t, id, b, (_e, cx) => press(view, kit, b.act, cx))) : null);
  const field = () => Input.new(ph.name).w_full().max_w(320).h(28).px(9).rounded(6).border_1().border_color(ph.nameFocused ? t.accent : t.input).bg(t.background).text_size(13).text_color(t.foreground);
  const save = () => button(t, "wsx-ph-save", { label: "Save", kind: saveKind }, (_e, cx) => saveName(view, cx));
  switch (r.k) {
    case "phone": return question(t, view, r, v_flex().w_full().child(row(t, `wsx-ph-${r.id}`, r.name, r.about, "", menu(t, view, r), false, r.quiet).pb(9)).child(faceRow(t, view, kit, r)));
    case "name": return question(t, view, r, cell(`wsx-ph-${r.id}`)
      .child(v_flex().flex_1().min_w(0).gap(7).child(title(t, r.title)).child(field())
        .child(h_flex().flex_wrap().gap_x(4).child(small(t, r.about)).child(textLink(t, "wsx-ph-notmine", r.link, (_e, cx) => openPick(view, ASK, r.id, cx)))))
      .child(save()));
    case "rename": return cell(`wsx-ph-${r.id}`).child(div().flex_1().min_w(0).child(field()))
      .child(quiet(t, "wsx-ph-rename-no", "Cancel", (_e, cx) => closePicking(view, cx))).child(save());
    case "wait": return cell("wsx-ph-add").child(waiting(t, r.text, r.about)).child(act(r.button, "wsx-ph-add-act"));
    case "say": return cell("wsx-ph-add").child(div().flex_1().min_w(0).text_size(12).line_height("17px").text_color(t.muted).child(r.text)).when(Boolean(r.button), (el) => el.child(act(r.button, "wsx-ph-add-act")));
    case "code": case "gone": return cell("wsx-ph-add").gap(20).items_center()
      .child(r.k === "code" && ph.shape
        ? div().id("wsx-ph-code").flex_none().w(ph.shape.size).h(ph.shape.size).rounded(8).bg("#ffffff").child(window.paint_path(ph.shape.path, "#000000").size_full())
        : div().flex_none().w(ph.plate).h(ph.plate).flex().items_center().justify_center().rounded(8).bg(t.raised).text_size(13).text_color(t.muted).child(r.plate ?? ""))
      .child(v_flex().flex_1().min_w(0).gap(7).items_start()
        .when(Boolean(r.wait), (el) => el.child(waiting(t, r.wait)))
        .when(Boolean(r.title), (el) => el.child(title(t, r.title)))
        .when(Boolean(r.about), (el) => el.child(small(t, r.about)))
        .when(Boolean(r.left), (el) => el.child(small(t, r.left)))
        .when(Boolean(r.button), (el) => el.child(div().pt(5).child(act(r.button, "wsx-ph-add-act")))));
    default: return row(t, `wsx-ph-${r.id ?? "add"}`, r.title, r.about, "", act(r.button, `wsx-ph-${r.id ?? "add"}-act`));
  }
}

// Under a phone, in its row: whether it asks for Face ID.
const faceRow = (t, view, kit, { id, face }) => h_flex().id(`wsx-ph-face-${id}`).w_full().px(16).pb(12).gap(12).items_center()
  .child(v_flex().flex_1().min_w(0).gap(3).child(div().text_size(13).line_height("18px").text_color(t.foreground).child(face.title)).child(small(t, face.about)))
  .child(kit.toggle(t, `wsx-ph-face-switch-${id}`, face.on, (_e, cx) => flipFace(view, id, !face.on, cx), face.off));

// "Also on my home network". Its lines are the row's extra text: how it stands, with a link after it, which phones don't know
// of it yet, and whose entry was changed by hand.
function homeRow(t, view, kit, h) {
  const words = (text, color) => div().max_w_full().text_color(color).child(text), lines = v_flex().w_full().gap(3)
    .when(Boolean(h.line), (el) => el.child(h_flex().w_full().flex_wrap().gap_x(5).child(words(h.line, h.tone === "amber" ? t.working : h.tone ? t.blocked : t.muted))
      .when(Boolean(h.link), (el) => el.child(textLink(t, "wsx-ph-home-here", h.link.label, (_e, cx) => press(view, kit, h.link.act, cx))))))
    .when(Boolean(h.far), (el) => el.child(words(h.far, t.working))).when(Boolean(h.hand), (el) => el.child(words(h.hand, t.muted)));
  return row(t, "wsx-ph-home", h.title, h.about, h.line || h.hand || h.far ? lines : "", kit.toggle(t, "wsx-ph-home-switch", h.on, (_e, cx) => turnHome(view, h.on ? "off" : "on", cx), h.off));
}

// A row that opens an inner page.
const opens = (t, id, name, v, onClick) => row(t, id, name, v.line, v.bad, svg("mods/workspace-chrome/chevron-right.svg").size(14).text_color(t.dim), "amber").cursor_pointer().hover((s) => s.bg(t.hover)).on_click(onClick);

// What an inner page starts with: the way back.
const wayBack = (t, view) => h_flex().id("wsx-ph-back").gap(4).items_center().self_start().text_size(13).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => closePicking(view, cx))
  .child(svg("mods/workspace-chrome/chevron-left.svg").size(13).flex_none().text_color(t.muted)).child("Phone");

// The texts that one line allowed, read when they're asked for. One line's at a time.
const keyOf = (r) => `${r.time} ${r.phone} ${r.allowed.map((x) => x.sum).join(" ")}`;
function showAllowed(view, r, cx) {
  const ph = view.wsx.ph, key = keyOf(r);
  if (ph.allowed?.key === key) { ph.allowed = null; return cx.notify(); }
  cx.spawn(async (cx) => {
    const texts = await Promise.all(r.allowed.map(async ({ title, sum }) => { const raw = await readTextFile(`${dir()}/allowed/${sum}.txt`).catch(() => null); return { title, ...(raw === null ? { text: null } : allowedText(raw, sum)) }; }));
    ph.allowed = { key, texts };
    cx.notify();
  });
}

// The page of one list. l: its heading, the lines under it, `id` for its elements, and how wide the time is.
function listPage(t, view, v, l) {
  const ph = view.wsx.ph, defs = shared("workspaces.defs") ?? [], blank = ph.blank;
  const head = (d, i) => div().id(`wsx-ph-${l.id}-head-${i}`).w_full().px(16).pt(9).pb(6).text_size(11.5).text_color(t.muted).child(d.title);
  // In a narrow window the workspace and the phone go under what it did, and a long line goes on in the next one.
  const narrow = globalThis.window.viewport_size().width / settings().zoom < NARROW;
  const marks = new Map(); // a hundred lines and a few workspaces: each one's mark is made once
  const markOf = (ws) => { if (!marks.has(ws)) marks.set(ws, defs.some((d) => d?.id === ws) ? workspaceMark(ws, defs) : null); return marks.get(ws); };
  const what = (r) => {
    const whole = r.whole ?? r.what, words = div().min_w(0).when(!narrow, (el) => el.truncate().tooltip(whole)).text_color(t.foreground).child(narrow ? whole : r.what);
    if (!r.without) return words.flex_grow(1).flex_basis(260);
    return h_flex().flex_grow(1).flex_basis(260).min_w(0).gap_x(5).when(narrow, (el) => el.flex_wrap()).child(words).child(div().flex_none().text_color(t.muted).child(r.without));
  };
  const line = (r) => {
    const m = r.ws ? markOf(r.ws) : null, open = r.allowed && ph.allowed?.key === keyOf(r) ? ph.allowed.texts : null;
    const it = h_flex().id(`wsx-ph-${l.id}-${r.id}`).w_full().min_h(32).px(16).py(5).gap(12).items_start().text_size(12.5).line_height("20px")
      .child(div().w(l.time).flex_none().text_color(t.muted).child(r.time))
      .child(h_flex().flex_1().min_w(0).flex_wrap().gap_x(12).items_center()
        .child(what(r))
        .child(h_flex().flex_none().gap(12).items_center().text_color(t.muted)
          .child(h_flex().w(104).flex_none().gap(6).items_center()
            .when(Boolean(m), (el) => el.child(h_flex().size(14).flex_none().rounded(4).bg(m.color ?? t.muted).items_center().justify_center().text_size(8.5).font_bold().text_color("#ffffff").child([...r.place][0]?.toUpperCase() ?? "?")))
            .child(div().flex_1().min_w(0).truncate().child(r.place)))
          .child(div().w(100).flex_none().truncate().child(r.phone))));
    // Behind a yes for a check or a script: the very text it was for.
    return !r.allowed ? it : v_flex().w_full().child(it).child(v_flex().w_full().pl(16 + l.time + 12).pr(16).pb(7).gap(6).items_start()
      .child(textLink(t, `wsx-ph-${l.id}-${r.id}-allowed`, open ? ALLOWED.hide : ALLOWED.show, (_e, cx) => showAllowed(view, r, cx)))
      .children((open ?? []).map((x, i) => v_flex().w_full().gap(4).child(small(t, x.title)).child(x.text === null ? small(t, ALLOWED.gone)
        : div().id(`wsx-ph-${l.id}-${r.id}-text-${i}`).w_full().max_h(260).overflow_y_scroll().px(10).py(8).rounded(7).border_1().border_color(t.border).bg(t.background).font_family("JetBrains Mono").text_size(12).line_height("17px").text_color(t.foreground).child(x.text))
        .when(Boolean(x.more), (el) => el.child(small(t, x.more))))));
  };
  const p = pager(v, ph.most), turn = (k) => (_e, cx) => { Object.assign(ph, { most: k.most, from: k.from }); if (k.act !== "show") fromTop(view, cx); cx.notify(); };
  const more = p && h_flex().id(`wsx-ph-${l.id}-more`).w_full().px(16).py(9).gap(4).items_center().text_size(12).text_color(t.muted).when(Boolean(p.text), (el) => el.child(p.text))
    .children(p.links.flatMap((k, i) => [i > 0 && div().child("·"), textLink(t, `wsx-ph-${l.id}-${k.act}`, k.label, turn(k))]).filter(Boolean));
  const none = v.empty && cell(`wsx-ph-${l.id}-none`).child(small(t, v.empty));
  if (blank) blank.drawn = true;
  return v_flex().w_full().gap(16).child(wayBack(t, view))
    .child(group(t, l.title, blank ? [] : [none, ...v.days.flatMap((d, i) => [head(d, i), ...d.rows.map(line)]), more], null, { above: v_flex().px(2).pb(10).gap(4).child(small(t, l.about)).when(Boolean(v.half), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.working).child(v.half))) }));
}
const DID_PAGE = { id: "did", title: DID, about: DID_ABOUT, time: 36 }, LOOKED_PAGE = { id: "looked", title: LOOKED, about: LOOKED_ABOUT, time: 92 };

function innerPage(t, view, kit, v) {
  const ph = view.wsx.ph, defs = shared("workspaces.defs") ?? [];
  const head = (s, i) => h_flex().id(`wsx-ph-ws-head-${i}`).w_full().px(16).pt(9).pb(6).items_center().text_size(11.5).text_color(t.muted).child(div().flex_1().min_w(0).child(s.title))
    .when(Boolean(s.link), (el) => el.child(textLink(t, "wsx-ph-ws-hidden", s.link, (_e, cx) => { ph.hid = !ph.hid; cx.notify(); })));
  const one = (r) => {
    const m = workspaceMark(r.id, defs);
    return h_flex().id(`wsx-ph-ws-${r.id}`).w_full().min_h(40).px(16).py(6).gap(10).items_center()
      .child(h_flex().size(18).flex_none().rounded(5).bg(m.color ?? t.muted).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").when(!r.on, (el) => el.opacity(0.4)).child([...r.name][0]?.toUpperCase() ?? "?"))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(r.on ? t.foreground : t.muted).child(r.name))
      .child(kit.toggle(t, `wsx-ph-ws-switch-${r.id}`, r.on, (_e, cx) => flipWorkspace(view, r.id, !r.on, cx), r.id in ph.wsAsk));
  };
  const about = (text, color) => div().text_size(12).line_height("17px").text_color(color).child(text), l = v.loose;
  return v_flex().w_full().gap(16)
    .child(wayBack(t, view))
    .child(group(t, WORKSPACES, v.sections.flatMap((s, i) => [s.title && head(s, i), ...s.rows.map(one)]), null,
      { count: v.count, above: v_flex().w_full().pb(12).gap(10)
        .child(v_flex().px(2).gap(4).children(WORKSPACES_ABOUT.map((x) => about(x, t.muted))).when(Boolean(v.bad), (el) => el.child(about(v.bad, t.working))))
        .child(card(t, [row(t, "wsx-ph-loose", l.title, l.about, l.line, kit.toggle(t, "wsx-ph-loose-switch", l.on, (_e, cx) => flipLoose(view, !l.on, cx), l.off))])) }));
}

export function phonePage(t, view, kit) {
  const ph = view.wsx.ph, x = view.wsx;
  if (!ph?.read) return page(group(t, "Phone", [cell("wsx-ph-reading").child(waiting(t, "Reading…"))]));
  const now = Date.now(), runner = shared("workspaces.runner") ?? null, asked = runner && kit.runnerPending(x, runner);
  const kr = runner ? Boolean(runner.on) || now - ph.onAt < 20000 : null;
  const pick = (p) => (view.picking === p ? ph.who : null);
  const lines = (page) => (view.picking === page ? { most: ph.most, from: ph.from } : { most: 1 }); // the row alone needs the newest only
  const v = phoneView({
    now, home: home(), on: ph.read.on, used: ph.read.used, alive: Boolean(ph.read.state && now - ph.read.state.at < FRESH), noNode: ph.read.noNode, homeOn: ph.read.homeOn, homeAsk: ph.homeAsk, homeBad: ph.homeBad, busy: ph.busy, error: ph.error,
    kr, krAsk: asked?.key === "on" && asked.want ? "turning" : kit.away(x) ? "away" : null, notices: ph.read.notices, state: ph.read.state, phones: ph.read.phones, awake: ph.awakeAsk ?? ph.read.awake,
    workspaces: shared("workspaces.defs") ? workspacesView({ defs: shared("workspaces.defs"), order: shared("workspaces.order"), off: ph.read.off, asked: ph.wsAsk, open: ph.hid,
      loose: { on: ph.read.loose, asked: ph.looseAsk, count: ph.read.state && now - ph.read.state.at < FRESH ? ph.read.state.history?.loose ?? null : null, history: shared("workspaces.settings")?.features?.history } }) : null,
    did: didView(ph.did, { things: ph.seen?.things, phones: ph.read.phones, now, bad: ph.did === null, half: ph.seen === null, ...lines(DIDS) }),
    looked: ph.seen === undefined ? readingView() : lookedView(ph.seen?.visits, { online: onlineNow({ on: ph.read.on, state: ph.read.state, now }), now, ...lines(LOOKS) }),
    faceAsk: ph.faceAsk,
    ui: { code: ph.code, just: ph.named === ph.just ? ph.just : null, gone: ph.gone, taken: ph.taken, kept: ph.kept, missing: ph.missing, lost: ph.lost, menu: pick(MENU), ren: pick(RENAME), rem: pick(ASK) },
  });
  const al = alertsView({ now, alerts: v.awake ? ph.read.state?.alerts : null, phones: ph.read.phones, alive: Boolean(ph.read.state && now - ph.read.state.at < FRESH), asked: askedOf(view) });
  if (view.picking === ALERTS && al.page) return alertPage(t, view, al.page, { kit, button, wayBack, call, openIt, look });
  if (view.picking === INNER && v.workspaces) return innerPage(t, view, kit, v.workspaces);
  if (view.picking === DIDS && v.did) return listPage(t, view, v.did, DID_PAGE);
  if (view.picking === LOOKS && v.looked) return listPage(t, view, v.looked, LOOKED_PAGE);
  const act = (b, id) => (b ? button(t, id, b, (_e, cx) => press(view, kit, b.act, cx)) : null);
  const captionOf = (c, id) => ({ text: c.text, link: { id, label: c.link.label, onClick: (_e, cx) => press(view, kit, c.link.act, cx) } });
  return page(
    ...v.boxes.map((b) => box(t, `wsx-ph-box-${b.id}`, "amber", b.title, b.body, act(b.button, `wsx-ph-box-${b.id}-act`))),
    al.top && box(t, "wsx-al-top", "amber", al.top.title, al.top.body, button(t, "wsx-al-open", { label: "Open Alerts", kind: "plain" }, (_e, cx) => openInner(view, ALERTS, cx))),
    group(t, "Phone", [row(t, "wsx-ph-main", v.main.title, v.main.about, v.main.line, kit.toggle(t, "wsx-ph-switch", v.main.on, (_e, cx) => turn(view, v.main.on ? "off" : "on", cx), v.main.off), v.main.bad), v.home && homeRow(t, view, kit, v.home)],
      [v.home?.caption, v.main.caption && captionOf(v.main.caption, "wsx-ph-features")]),
    v.needs && group(t, "What it needs", v.needs.map((r, i) => row(t, `wsx-ph-need-${i}`, r.title, r.about))),
    v.off && group(t, v.off.title, v.off.rows.map((r) => row(t, `wsx-ph-off-${r.id}`, r.title, r.about, "", act(r.button, `wsx-ph-off-${r.id}-act`)))),
    v.gone && box(t, "wsx-ph-gone", "green", v.gone.title, v.gone.body),
    v.phones && group(t, "Phones", v.phones.rows.map((r) => drawRow(t, view, kit, r, v.saveKind)),
      v.phones.captions.map((c) => (c.link ? captionOf(c, "wsx-ph-admin") : c.text)),
      { count: v.phones.count, right: act(v.phones.add, "wsx-ph-add-one") }),
    (v.awake || v.did) && group(t, null, [v.awake && row(t, "wsx-ph-awake", v.awake.title, v.awake.about, v.awake.line, kit.toggle(t, "wsx-ph-awake-switch", v.awake.on, (_e, cx) => flipAwake(view, cx), ph.awakeAsk !== null), v.awake.amber ? "amber" : false),
      al.row && opens(t, "wsx-ph-alerts", "Alerts", al.row, (_e, cx) => openInner(view, ALERTS, cx)),
      v.workspaces && opens(t, "wsx-ph-workspaces", WORKSPACES, v.workspaces, (_e, cx) => openInner(view, INNER, cx)),
      v.did && opens(t, "wsx-ph-did", DID, v.did, (_e, cx) => openInner(view, DIDS, cx)),
      v.looked && opens(t, "wsx-ph-looked", LOOKED, v.looked, (_e, cx) => openInner(view, LOOKS, cx))]));
}
