// Add cookies: the dialog Settings > Browser opens (props { cookies: { ws, owner } }), stacked over
// Settings and modal (a click beside it doesn't close it: it holds a paste). It's this mod's
// second face because the Secrets screen's own Value box and handoff are here: the pasted cookies
// go to Secrets exactly as a value typed there does (a 0600 file ~/.herdr/vault/.inbox-<random>,
// then `herdr-ws-secret ingest <file>`, which unlinks it first thing; removed here too whatever
// happens), never as an argument, never in shared state, a log or a profile. Then
// `herdr-ws-browser profile link workspace --secret NAME --url URL --workspace WS` links the
// workspace's profile to it by name. The rules and words are cookiefacts.js.
//
// Two boxes, Site address and Cookies (masked, with Secrets' eye), and one sentence that says what
// Add cookies will do; Change opens Workspace, Name and Expires under it. The box is emptied on
// every way out (Cancel, ×, Esc, a save that went, Herdr closing the dialog).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay, home, appHome, readTextFile, writeTextFile, checking, window } from "herdr";
import { exec } from "./posix.js";
import { parseMeta } from "./vaultfacts.js";
import { vaultSetting } from "./settingsfacts.js";
import { answerOf, valueEye, UNFINISHED } from "./vaultview.js";
import { readCookiePaste, cookiesSub, readAddress, proposeFreeName, shadowsGlobal, lostHosts, askW, unlinkedRecord, takenState, sentence, refusals, saveRequest, LINK_ARGS, profileHolder, inUseLine, busyLine, linkFailWords, workspaceChoices, TTLS, TTL_LABEL, BEFORE_WORDS, HINT, PASTE_TIP, EXPIRES_HINT, FOOT_HINT, SAVED_NOTE, PASTE_SH, ASK_ESC, ASK_X, ADDED_KEY } from "./cookiefacts.js";
import { withAlpha } from "./alphafacts.js";

const vaultDir = () => `${home()}/.herdr/vault`;
const bin = (name) => `${appHome()}/mods/ws-switcher/bin/${name}`;
const ICON = (name) => `mods/ws-vault/${name}.svg`;
// An error's words, without Herdr's "`herdr.writeTextFile`: " in front.
const errText = (e) => String(e?.message ?? e).replace(/^`[^`]*`:\s*/, "");
const STOP = (_e, cx) => cx.stop_propagation();
const first = (s) => String(s || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
const inboxName = () => `.inbox-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;

// herdr-ws-browser's answer: null when it worked, else the first line of why.
function browserError(r) {
  if (!r) return "herdr-ws-browser couldn't be started";
  let o = null;
  try { o = JSON.parse(String(r.stdout || "").trim().split("\n").pop()); } catch { /* not an answer */ }
  if (r.code === 0 && !(o && o.ok === false)) return null;
  return first(o?.error?.message) || first(r.stderr) || first(r.stdout) || `herdr-ws-browser exited ${r.code ?? "?"}`;
}

// From the mod's init when props carry `cookies`: the dialog's state lives on the view as `ck`.
export function cookiesInit(view, cx) {
  const p = props()?.cookies ?? {};
  const choices = workspaceChoices(shared("workspaces.defs"));
  const ws = choices.some((c) => c.id === p.ws) ? p.ws : (choices.find((c) => c.id === shared("workspaces.active"))?.id ?? choices[0]?.id ?? null);
  const ck = view.ck = {
    ws, owner: p.owner ?? null,
    ttl: vaultSetting(shared("workspaces.settings"), "default-ttl") || "24h",
    addressIn: InputState.new({ value: "", placeholder: "https://admin.acme.test/" }),
    cookiesIn: InputState.new({ value: "", placeholder: "Paste the cookies" }),
    nameIn: InputState.new({ value: "", placeholder: "acme-admin-cookie" }),
    nameTouched: false, // the name was typed: it stops following the address
    proposing: false, // the name being set from the address (its change isn't a typed one)
    shown: false, // Add cookies was pressed: what's wrong shows
    eye: false, // the Cookies box shown (only until anything moves away from it)
    change: false, // Change pressed: Workspace, Name and Expires show
    entries: [], // meta.json's (names and rules only), for a name that's taken
    profiles: [], // profile list --all --json's, for a profile in use
    busy: false,
    said: null, // { kind: "error", title, message } after a save that didn't go through
    asked: null, // "esc" | "x": a first press with something typed asked
    focusedIn: null,
    inbox: null, // the handoff file while it may hold the value (close() removes it)
    gone: false,
    added: null, // what was added, for Settings (said in close())
    unlinked: null, // { name, url, ws }: saved in Secrets, the link failed: the button tries the link alone again
    linking: null, // { name, ws, startedAt }: saved, its link not made yet (a close then leaves Secrets' unfinished record)
  };
  view.handle = cx.focus_handle();
  const calm = () => { ck.asked = null; if (ck.said) ck.said = null; };
  for (const input of [ck.addressIn, ck.cookiesIn, ck.nameIn]) {
    input.on("focus", (_e, cx) => { ck.focusedIn = input; cx.notify(); });
    input.on("blur", (_e, cx) => {
      if (ck.focusedIn === input) ck.focusedIn = null;
      // The eye: only until anything moves away from the box.
      if (input === ck.cookiesIn) hideValue(ck);
      cx.notify();
    });
    input.on("submit", (_e, cx) => press(ck, cx));
  }
  ck.addressIn.on("change", (_e, cx) => {
    calm();
    proposeName(ck);
    cx.notify();
  });
  ck.cookiesIn.on("change", (_e, cx) => { calm(); cx.notify(); });
  ck.nameIn.on("change", (_e, cx) => {
    if (!ck.proposing) ck.nameTouched = true;
    calm();
    cx.notify();
  });
  ck.cookiesIn.set_masked(true);
  ck.addressIn.focus();
  if (checking()) return;
  // Its own timer: what it reads belongs to the dialog, not to the press that opened it.
  cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
    await readState(ck);
    cx.notify();
  }));
}

// meta.json (names and rules only) and the profiles (which one a session holds).
async function readState(ck) {
  const text = await readTextFile(`${vaultDir()}/meta.json`).catch(() => null);
  ck.entries = parseMeta(text).entries;
  const r = await exec(bin("herdr-ws-browser"), ["profile", "list", "--all", "--json"], { timeout: 20000 }).catch(() => null);
  try {
    const o = JSON.parse(String(r?.stdout || "").trim().split("\n").pop());
    if (o && Array.isArray(o.profiles)) ck.profiles = o.profiles;
  } catch { /* keep the last */ }
}

function hideValue(ck) {
  ck.eye = false;
  ck.cookiesIn.set_masked(true);
}

// The value box emptied and masked again: every way out of the dialog, and once it's sent.
function clearValue(ck) {
  ck.cookiesIn.set_value("");
  hideValue(ck);
}

// The name: as typed once it was, else the one proposed from the address (kept in its box too).
// The name refusals look at: none while nothing was typed and there's no host to propose one from.
const nameToCheck = (ck) => (ck.nameTouched || readAddress(ck.addressIn.value()).host ? nameOf(ck) : null);
// The proposed one is free in the workspace, or its own already held to this host (Replace).
const nameOf = (ck) => {
  if (ck.nameTouched) return ck.nameIn.value().trim();
  const host = readAddress(ck.addressIn.value()).host;
  return host ? proposeFreeName(host, ck.entries, ck.ws) : "";
};
// What the sentence says beside the name: the linked hosts a Replace stops signing in, and an
// every-workspace secret of that name this one would stand in front of.
const sentenceOf = (ck, name, host, taken) => sentence({ name, wsName: wsName(ck), host, ttl: ck.ttl, taken,
  lost: taken && taken.tier === "standard" ? lostHosts(ck.profiles, ck.ws, name, host) : [],
  shadows: !taken && shadowsGlobal(ck.entries, name) });
function proposeName(ck) {
  if (ck.nameTouched) return;
  const want = nameOf(ck);
  if (ck.nameIn.value() === want) return;
  ck.proposing = true;
  ck.nameIn.set_value(want);
  ck.proposing = false;
}
const wsName = (ck) => workspaceChoices(shared("workspaces.defs")).find((c) => c.id === ck.ws)?.name ?? ck.ws ?? "";
const typedAny = (ck) => Boolean(ck.addressIn.value().trim() || ck.cookiesIn.value() || ck.nameTouched);

// Add cookies (or Replace), from the button or Enter in a box. After a save whose link failed,
// Link again: the link alone, with nothing to paste again.
function press(ck, cx) {
  if (ck.busy || !ck.ws) return;
  if (ck.unlinked && !ck.cookiesIn.value()) { linkAgain(ck, cx); return; }
  ck.unlinked = null;
  ck.asked = null;
  ck.shown = true;
  ck.said = null;
  const name = nameOf(ck);
  const taken = takenState(ck.entries, ck.ws, name);
  const r = refusals({ address: ck.addressIn.value(), paste: ck.cookiesIn.value(), name: nameToCheck(ck), taken });
  // A name to fix can only be fixed under Change.
  if (r.name) { proposeName(ck); ck.change = true; }
  if (!r.ok || profileHolder(ck.profiles, ck.ws)) { cx.notify(); return; }
  const a = readAddress(ck.addressIn.value());
  let value = readCookiePaste(ck.cookiesIn.value()).value;
  const paste = ck.cookiesIn.value();
  // While it saves the box is empty (sent), so what it says is kept as it was at the press.
  ck.sent = { sub: cookiesSub(paste, false), parts: sentenceOf(ck, name, a.host, taken) };
  clearValue(ck); // sent: the box keeps nothing while it saves
  ck.busy = true;
  cx.notify();
  const startedAt = Date.now();
  cx.spawn(async (cx) => {
    try {
      // Looked at again just before: a session may have taken the profile, a name been made meanwhile.
      await readState(ck);
      const holder = profileHolder(ck.profiles, ck.ws);
      const now = takenState(ck.entries, ck.ws, name);
      const again = refusals({ address: ck.addressIn.value(), paste: value, name, taken: now });
      if (holder || !again.ok) {
        if (!ck.gone && !ck.cookiesIn.value()) ck.cookiesIn.set_value(paste);
        return;
      }
      const saved = answerOf(await ingest(ck, { ...saveRequest({ name, ws: ck.ws, host: a.host, ttl: ck.ttl, replacing: Boolean(now) }), value }));
      if (!saved.ok) {
        // Not stored: the paste goes back into the box, masked, if nothing was typed there since.
        if (!ck.gone && !ck.cookiesIn.value()) ck.cookiesIn.set_value(paste);
        ck.said = { kind: "error", title: "Couldn't save", message: `${saved.error.message}. ${SAVED_NOTE}` };
        return;
      }
      ck.linking = { name, ws: ck.ws, wsName: wsName(ck), startedAt };
      ck.entries = parseMeta(await readTextFile(`${vaultDir()}/meta.json`).catch(() => null)).entries;
      await link(ck, { name, url: a.url, ws: ck.ws, host: a.host, replaced: Boolean(now) });
    } finally {
      value = null;
      ck.busy = false;
      ck.sent = null;
      cx.notify();
    }
  });
}

// The workspace's profile linked to the saved secret. Failed: the secret stays (it may have
// replaced one in use), the person is told, and the button tries the link alone again.
async function link(ck, job) {
  const lr = await exec(bin("herdr-ws-browser"), LINK_ARGS({ ws: job.ws, name: job.name, url: job.url }), { timeout: 30000 }).catch((e) => ({ code: 1, stdout: "", stderr: errText(e) }));
  const why = browserError(lr);
  if (why) {
    ck.unlinked = job;
    ck.shown = false;
    ck.said = { kind: "error", title: "Saved, not linked", message: linkFailWords(job.name, wsName(ck), why.replace(/\.$/, "")) };
    return;
  }
  ck.unlinked = null;
  ck.linking = null;
  ck.added = { ws: job.ws, name: job.name, host: job.host, replaced: job.replaced };
  closeOverlay(props()?.overlay);
}

function linkAgain(ck, cx) {
  ck.busy = true;
  ck.said = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try { await link(ck, ck.unlinked); } finally { ck.busy = false; cx.notify(); }
  });
}

// One step through Secrets' handoff, as the Secrets screen's ingest(): the file made 0600 before
// the CLI is asked, and gone whatever happened.
async function ingest(ck, request) {
  const path = `${vaultDir()}/${inboxName()}`;
  ck.inbox = path;
  try {
    await exec("mkdir", ["-p", "-m", "700", vaultDir()]).catch(() => null);
    await writeTextFile(path, JSON.stringify(request), null);
    const c = await exec("chmod", ["600", path]).catch((e) => ({ code: 1, stderr: errText(e) }));
    if (c.code !== 0) return { code: 1, stdout: "", stderr: `Couldn't protect the handoff file: ${String(c.stderr || "").trim()}` };
    return await exec(bin("herdr-ws-secret"), ["ingest", path], { timeout: 300000 }).catch((e) => ({ code: 1, stdout: "", stderr: errText(e) }));
  } catch (e) {
    return { code: 1, stdout: "", stderr: errText(e) };
  } finally {
    await exec("rm", ["-f", path]).catch(() => null);
    if (ck.inbox === path) ck.inbox = null;
  }
}

// Paste from clipboard: the clipboard's text with its line breaks (the box drops them), read into
// the box as name=value; name2=value2. Nothing else sees it.
function pasteClipboard(ck, cx) {
  if (ck.busy) return;
  cx.spawn(async (cx) => {
    const r = await exec("sh", ["-c", PASTE_SH], { timeout: 10000 }).catch((e) => ({ code: 1, stdout: "", stderr: errText(e) }));
    if (r.code !== 0 || !String(r.stdout || "").trim()) {
      ck.said = { kind: "error", title: "Couldn't read the clipboard", message: r.code !== 0 ? first(r.stderr) || "The clipboard command failed." : "The clipboard holds no text. Copy the cookies, then press Paste from clipboard again." };
    } else {
      const got = readCookiePaste(r.stdout);
      ck.cookiesIn.set_value(got.pairs.length ? got.value : String(r.stdout || "").replace(/[\r\n]+/g, " ").trim());
      ck.asked = null;
      ck.said = null;
    }
    ck.cookiesIn.focus();
    cx.notify();
  });
}

// Esc's, Cmd/Ctrl+W's and the ×'s close: nothing while it saves; with something typed, a first
// press asks (in its own words) and any second one closes, as the Secrets screen does.
function tryClose(ck, how, cx) {
  if (ck.busy) return;
  if (typedAny(ck) && !ck.asked) {
    ck.asked = how;
    cx.notify();
    return;
  }
  clearValue(ck);
  closeOverlay(props()?.overlay);
}

// Herdr's last call when the dialog goes, however it goes: nothing typed outlives it; a handoff
// file still there goes; Settings is told (to read again, to say what was added, to take the keyboard back).
export async function cookiesClose(view) {
  const ck = view.ck;
  ck.gone = true;
  clearValue(ck);
  const inbox = ck.inbox;
  ck.inbox = null;
  if (inbox) await exec("rm", ["-f", inbox]).catch(() => null);
  // Saved and not linked (closed while it linked, or after the link failed): the Secrets screen's
  // own record of a save closed part way says so on that secret next time Secrets opens.
  if (ck.linking) {
    const path = `${vaultDir()}/${UNFINISHED}`;
    const cur = await readTextFile(path).catch(() => null);
    await writeTextFile(path, JSON.stringify(unlinkedRecord(ck.linking)), cur).catch(() => null);
  }
  setShared(ADDED_KEY, { at: Date.now(), owner: ck.owner, added: ck.added });
}

export function cookiesRender(view) {
  const ck = view.ck;
  const t = theme();
  const choices = workspaceChoices(shared("workspaces.defs"));
  const wsN = wsName(ck);
  const name = nameOf(ck);
  const addr = readAddress(ck.addressIn.value());
  const paste = ck.cookiesIn.value();
  const taken = takenState(ck.entries, ck.ws, name);
  const ref = refusals({ address: ck.addressIn.value(), paste, name: nameToCheck(ck), taken });
  const show = (msg) => (ck.shown && !ck.busy ? msg : null);
  const holder = profileHolder(ck.profiles, ck.ws);
  const both = Boolean(ck.addressIn.value().trim()) && Boolean(paste.trim());
  const replacing = Boolean(taken && taken.tier === "standard");

  // Rows inside the scroll area keep their height (flex_none), or the boxes shrink instead of it scrolling.
  const label = (text, sub) => h_flex().flex_none().pt(14).pb(6).gap(8).items_center().justify_between()
    .child(div().text_size(11.5).text_color(t.dim).child(text))
    .when(Boolean(sub), (el) => el.child(div().text_size(11).text_color(t.dim).truncate().child(sub)));
  const errLine = (m) => (m ? div().flex_none().pt(5).text_size(11.5).line_height("16px").text_color(t.blocked).child(m) : div());
  const box = (state_, bad, idx) => Input.new(state_).flex_none().w_full().h(34).px(10).rounded(8).border_1()
    .border_color(ck.focusedIn === state_ ? t.accent : bad ? t.blocked : t.input).bg(t.background)
    .text_size(12).text_color(t.foreground).tab_index(idx).font_family("JetBrains Mono");
  const chip = (id, child, isOn, action) => h_flex().id(id).h(26).px(10).gap(6).items_center().rounded(13).border_1()
    .border_color(isOn ? t.accent : t.input).bg(isOn ? t.selected : t.background).text_size(12)
    .text_color(isOn ? t.foreground : t.muted)
    .when(ck.busy, (el) => el.opacity(0.42))
    .when(!ck.busy, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { action(); ck.asked = null; cx.notify(); }))
    .child(child);
  const button = (id, child, kind, action, enabled) => h_flex().id(id).h(32).px(13).flex_none().items_center().justify_center().rounded(8).border_1()
    .border_color(kind === "primary" ? t.solid : t.input).bg(kind === "primary" ? t.solid : t.raised)
    .text_color(kind === "primary" ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
    .when(!enabled, (el) => el.opacity(0.42))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
    .child(child);

  const head = h_flex().h(50).flex_none().px(18).gap(8).items_center().border_b(1).border_color(t.border)
    .child(div().text_size(15).font_semibold().child("Add cookies"))
    .child(div().flex_1())
    .child(div().id("ck-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
      .when(!ck.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .when(ck.busy, (el) => el.opacity(0.42))
      .tooltip("Close").on_mouse_down("left", STOP).on_click((_e, cx) => tryClose(ck, "x", cx))
      .child(svg(ICON("x")).size(14)));

  // The Cookies box: masked, its eye inside at the right (the Secrets screen's Value box).
  const eye = valueEye(ck.eye);
  const valueBox = h_flex().flex_none().w_full().h(34).pl(10).pr(4).gap(4).items_center().rounded(8).border_1()
    .border_color(ck.focusedIn === ck.cookiesIn ? t.accent : show(ref.cookies) ? t.blocked : t.input).bg(t.background)
    .child(div().flex_1().min_w(0).child(Input.new(ck.cookiesIn).w_full().h(32).text_size(12).text_color(t.foreground).font_family("JetBrains Mono").tab_index(2)))
    .child(div().id("ck-eye").size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
      .when(!ck.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(eye.tip)
        .on_mouse_down("left", STOP)
        .on_click((_e, cx) => { ck.eye = !ck.eye; ck.cookiesIn.set_masked(valueEye(ck.eye).masked); ck.cookiesIn.focus(); cx.notify(); }))
      .when(ck.busy, (el) => el.opacity(0.42))
      .child(svg(ICON(eye.icon)).size(14)));

  // The sentence: what Add cookies will do, each word its own piece so the line wraps between words.
  const parts = ck.busy && ck.sent ? ck.sent.parts : both && addr.host && name ? sentenceOf(ck, name, addr.host, taken) : null;
  const words = [];
  let open = false;
  for (const p of parts || []) {
    const pieces = p.text.split(" ");
    pieces.forEach((piece, j) => {
      if (j > 0) open = false;
      if (!piece) return;
      const seg = { text: piece, bold: p.bold, mono: p.mono };
      if (open && j === 0) words[words.length - 1].push(seg);
      else words.push([seg]);
      open = true;
    });
  }
  const segDiv = (s) => div().child(s.text).when(Boolean(s.bold), (el) => el.font_semibold().text_color(t.foreground)).when(Boolean(s.mono), (el) => el.font_family("JetBrains Mono").text_size(11.5));
  const sentenceBox = h_flex().id("ck-sentence").flex_none().mt(12).px(12).py(10).gap(9).items_start().rounded(8).border_1().border_color(t.border).bg(t.surface)
    .child(div().flex_none().text_size(12).text_color(parts ? t.done : t.dim).child("✓"))
    .child(parts
      ? h_flex().flex_1().min_w(0).flex_wrap().gap_x(4).text_size(12).line_height("18px").text_color(t.muted)
        .children(words.map((w) => h_flex().children(w.map(segDiv))))
        .when(!ck.change, (el) => el.child(div().id("ck-change").text_color(t.accent).cursor_pointer().hover((s) => s.opacity(0.8))
          .on_click((_e, cx) => { proposeName(ck); ck.change = true; ck.asked = null; cx.notify(); }).child("Change")))
      : div().flex_1().min_w(0).text_size(12).line_height("18px").text_color(t.dim).child(BEFORE_WORDS));

  const fields = v_flex().flex_none()
    .child(label("Workspace", "Its agents get it with --profile workspace"))
    .child(h_flex().flex_none().gap(6).flex_wrap().items_center()
      .children(choices.map((c) => chip(`ck-ws-${c.id}`, h_flex().gap(6).items_center().child(div().w(8).h(8).rounded(4).bg(c.color)).child(c.name), c.id === ck.ws, () => { ck.ws = c.id; proposeName(ck); }))))
    .child(label("Name", "Proposed from the address · a-z 0-9 . _ -"))
    .child(box(ck.nameIn, Boolean(show(ref.name)), 3))
    .child(errLine(show(ref.name)))
    .child(label("Expires", "Default from Settings > Secrets"))
    .child(h_flex().flex_none().gap(6).flex_wrap().items_center()
      .children(TTLS.map((c) => chip(`ck-ttl-${c}`, TTL_LABEL[c], ck.ttl === c, () => { ck.ttl = c; }))))
    .child(div().pt(6).text_size(11.5).line_height("16px").text_color(t.dim).child(EXPIRES_HINT));

  const form = v_flex().id("ck-form").flex_1().min_h(0).px(20).pb(14).overflow_y_scrollbar()
    .child(label("Site address", "https:// is added when left out"))
    .child(box(ck.addressIn, Boolean(show(ref.address)), 1))
    .child(errLine(show(ref.address)))
    .child(label("Cookies", ck.busy && ck.sent ? ck.sent.sub : cookiesSub(paste, ck.eye)))
    .child(valueBox)
    .child(errLine(show(ref.cookies)))
    .child(h_flex().flex_none().pt(6).gap(8).items_start()
      .child(div().flex_1().min_w(0).text_size(11.5).line_height("16px").text_color(t.dim).child(HINT))
      .child(h_flex().id("ck-paste").flex_none().h(22).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.raised)
        .text_size(11.5).text_color(t.muted).tooltip(PASTE_TIP)
        .when(ck.busy, (el) => el.opacity(0.42))
        .when(!ck.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", STOP).on_click((_e, cx) => pasteClipboard(ck, cx)))
        .child("Paste from clipboard")))
    .child(sentenceBox)
    .when(ck.change, (el) => el.child(fields));

  const notice = ck.said ? h_flex().mx(20).mb(10).px(12).py(9).gap(9).items_start().rounded(8).border_1()
    .border_color(withAlpha(t.blocked, "73")).bg(withAlpha(t.blocked, "17"))
    .child(svg(ICON("warn")).size(14).mt(1).flex_none().text_color(t.blocked))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child(ck.said.title))
      .child(div().text_size(12).line_height("17px").text_color(t.muted).child(ck.said.message))) : null;

  const line = ck.busy ? { text: busyLine(wsN), color: t.dim }
    : ck.asked ? { text: ck.asked === "x" ? ASK_X : ck.asked === "w" ? askW(window()?.platform ?? "macos") : ASK_ESC, color: t.working }
    : holder ? { text: inUseLine(holder), color: t.blocked }
    : ck.shown && !ref.ok && !ck.unlinked ? { text: ref.footer, color: t.blocked }
    : { text: FOOT_HINT, color: t.dim };
  const relink = Boolean(ck.unlinked) && !paste;
  const mainLabel = ck.busy ? (relink ? "Linking…" : "Saving…") : relink ? "Link again" : replacing ? "Replace" : "Add cookies";
  // The widest label holds the width from the start, so Cancel never moves.
  const mainChild = div().relative().child(div().opacity(0).child("Add cookies"))
    .child(h_flex().absolute().inset_0().items_center().justify_center().child(mainLabel));
  const foot = h_flex().flex_none().px(20).pt(10).pb(14).gap(8).items_center().border_t(1).border_color(t.border)
    .child(div().id("ck-foot").flex_1().min_w(0).text_size(11.5).line_height("15px").text_color(line.color).child(line.text))
    .child(button("ck-cancel", "Cancel", "plain", (_e, cx) => { if (!ck.busy) { clearValue(ck); closeOverlay(props()?.overlay); } }, !ck.busy).on_mouse_down("left", STOP))
    .child(button("ck-add", mainChild, "primary", (_e, cx) => press(ck, cx), (both || relink) && !ck.busy && !holder).on_mouse_down("left", STOP));

  // Esc and Cmd/Ctrl+W reach a dialog as Herdr's actions: claimed here, always (it's only ever a dialog).
  const onEsc = (_e, cx) => { cx.stop_propagation(); tryClose(ck, "esc", cx); };
  const onW = (_e, cx) => { cx.stop_propagation(); tryClose(ck, "w", cx); };
  return v_flex().id("cookies").track_focus(view.handle).size_full().min_h(0).bg(t.popover).text_size(13).text_color(t.foreground)
    .on_action("overlay.close", onEsc)
    .on_action("tab.close", onW)
    .on_action("pane.close", onW)
    // Any other press or key takes the question back.
    .on_mouse_down("left", (_e, cx) => { if (ck.asked) { ck.asked = null; cx.notify(); } })
    .on_key_down((_e, cx) => { if (ck.asked) { ck.asked = null; cx.notify(); } })
    .child(head)
    .child(form)
    .when(Boolean(notice), (el) => el.child(notice))
    .child(foot);
}
