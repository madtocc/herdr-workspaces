// ws-notifications: the list the tab bar's bell opens (a popup of this mod, under the bell, its
// right edge on the bell's). What needs you (pinned until it's resolved) above what happened
// (unread until clicked), across every workspace; notif.js has the rules.
//
// A row is one click to its thing: an agent, a run's tab (or the run in History once its tab
// closed), the card on its board, the automation. A click on a Needs you row goes there and leaves
// it; on an update it also marks it read. Mark all read marks every update read and Clear read (N)
// takes the read ones away. Open full list, at the top,
// shows Needs you (ws-inbox) full size: the same Needs you rows with the cards in Review and the specs and
// decisions waiting for you, which this list leaves out. Every row has a quiet ×
// (Backspace or Delete on the selected row does the same): an update, a gone row or a failure goes; a waiting agent, helper or failing pull request is
// hidden until it's over (notif.js forgetEpisodes) and is a row again the next time. ↑ ↓ move, Enter
// opens, Esc closes. A row's time ("4m", "3d") has the date and hour as its tooltip. A row from a toast
// with an undo (an Antigravity wipe) has a solid Put it back at the right of its place line: it runs the
// undo's mod command (pressUndo; ws-agents away: "Show the sidebar to do this." in the detail's place),
// shows "Putting back…" and ws-agents' why from shared "workspaces.agents.restores", and the row turns
// into "Put back “…”" once it's done (notif.js undoState, buildItems). A run that ended badly (failed, timed
// out, no outcome, its check failed) has a quiet Investigate there, drawn as Reply is: the list closes and the
// switcher's sidebar copy starts the reviewer preset in the run's workspace, told about the run
// (pressInvestigate; switcher away: "Show the sidebar to do this." in the detail's place). A run held because its
// account needs a sign-in has a quiet Open Accounts there, drawn the same way: the list closes and Settings opens
// on Accounts (pressButton, a row's `button`; switcher away: the same note). A card's pull request that needs someone
// has a quiet Hand to agent there, drawn the same way (pressHand, a row's `hand`): the list stays open and the
// switcher's sidebar copy puts an agent on it (ws-switcher/prhands.js), and the row's detail says how that goes
// ("Starting claude in its worktree…", "Handed to claude · t3x9", a failure in the blocked colour with the button
// back: notif.js handNote, from shared "workspaces.prs.hands"). With items in more than one workspace
// (and one shown), All workspaces | <shown> chips filter the list.
//
// Two kinds of Needs you row open in place, one at a time (a second press, Esc, or the row going closes it):
// - "Allow <name>'s check?" (or script): a click on the row, Enter, or its Show button shows the exact text
//   that would run (every line, in a box that scrolls when it's long), the folder it runs in, Open (the
//   automation, as the row's click did before) and Allow. Allow asks the switcher's sidebar copy, with the
//   text drawn: it reads the file again and allows only when the file still says exactly that (main.js
//   bellAllow()). A press doesn't count within 500 ms of the text changing on screen or of rows moving, and
//   the text drawn is compared with a fresh look first (changed: it says so and shows the new one).
// - A waiting agent's Reply (its row's click still goes to it): its whole screen (hc read --lines 0, again
//   every 2 s while open) in a box that scrolls, kept at its end, a box to type in and Send. Enter or Send
//   asks the sidebar copy, with the screen drawn: it reads the screen again and types the reply in (hc send
//   --force: a waiting agent is blocked) only while the whole screen is unchanged and isn't a menu; a changed
//   screen comes back and shows. A menu (a permission question, a choice: isMenuScreen) can't be answered
//   here at all: Send stays off and the row says to open the agent, since hc's Enter would pick its lit option. What's typed is kept per agent while
//   Herdr runs (DRAFTS), so Esc, which only closes the row here, or a click outside loses nothing.
//   Between the screen and the box, a line of quick answers (notif.js quickReplies: "quickReplies" in
//   ~/.herdr/settings.jsonc, Settings > Agents): a click sends that line through the same guards, what's typed
//   stays; ⌥-click puts it in the box instead. No list, no line.
// The popup is as tall as what it draws (ws-tabs opens it at the most), an opened row included.
//
// It only reads and asks: the log (~/.herdr/notifications.json, as the switcher's sidebar copy
// mirrors it in shared "workspaces.notifications.store") and live state, and every change goes to
// that copy as an ask on "workspaces.notifications.act" (a popup's tasks end when it closes). While
// open it says so in "workspaces.notifications.open" ({ overlay, at }), so the bell and its key
// close it instead of opening a second one.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { agents, terminals, spaces, shared, setShared, props, closeOverlay, theme, checking, window, run, hc, home, readTextFile } from "herdr";
import {
  ACT_KEY, STORE_KEY, SIZES, buildItems, hasMultiWs, filterScope, summaryOf, headHeight, rowHeight, ago, stamp, moveSel, pushQueue,
  RESTORES_KEY, AGENTS_ALIVE_KEY, undoState, PRESS_WAIT_MS,
  ANSWERS_KEY, askState, tooSoon, screenLines, sameScreen, hcWhy, codeBoxHeight, peekBoxHeight, CODE_LINE, PEEK_LINE, PEEK_EVERY,
  ALLOW_WAIT_MS, REPLY_WAIT_MS, isMenuScreen, MENU_NOTE, allowPress, replyPress, replyOff,
  quickReplies, quickTip, quickCuts, quickShrink, withQuick, QUICK_H, QUICK_GAP, QUICK_PAD, QUICK_TEXT,
  HANDS_KEY, HAND_WAIT_MS, HAND_NOTE_MS, handPress, handDetail, SIDEBAR_NOTE, QUIET_KEY,
} from "./notif.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { bellDraw, childAt, MORE_H } from "./notiflistfacts.js";
import { LOG_FILE, CHANGED_KEY, BELL_KEY, emptyState, readState, bellShown } from "./putawayfacts.js";
import { exec } from "./posix.js";

export const OPEN_KEY = "workspaces.notifications.open";
const settings = () => shared("workspaces.settings") ?? null;
const featureOn = (key) => settings()?.features?.[key] !== false;
// The switcher writes "workspaces.switcher.alive" { at } every 5 s; missing or older than 15 s, it's away
// (the sidebar hidden since Herdr started) and nobody would take an ask.
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
// ws-agents runs an undo's command (Put it back) and says so the same way, in AGENTS_ALIVE_KEY.
const agentsHere = () => Date.now() - Number(shared(AGENTS_ALIVE_KEY)?.at ?? 0) <= 15000;
// The key that closes a row, as its keyboard names it: the sign on a Mac, the word elsewhere.
const backKey = () => (window()?.platform === "macos" ? "⌫" : "Backspace");

let asked = 0;
// An ask for the switcher's sidebar copy, which keeps the log. Its id (an Allow's or a Reply's answer is filed under it).
const ask = (action, fields = {}) => {
  const now = Date.now();
  const id = `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ACT_KEY, pushQueue(shared(ACT_KEY), { action, ...fields }, now, id));
  return id;
};
// What's typed in a Reply, per agent (its terminal), while Herdr runs: module code outlives the popup, so
// Esc, a click outside or another row loses nothing. Gone once sent, after an hour, or past 20 agents.
const DRAFTS = new Map();
const draftOf = (address) => { const d = DRAFTS.get(address); return d && Date.now() - d.at < 3600e3 ? d.text : ""; };
const setDraft = (address, text) => {
  if (!address) return;
  DRAFTS.delete(address);
  if (String(text ?? "").trim()) DRAFTS.set(address, { text: String(text), at: Date.now() });
  while (DRAFTS.size > 20) DRAFTS.delete(DRAFTS.keys().next().value);
};
const tilde = (p) => { const h = home(); return p === h ? "~" : String(p).startsWith(`${h}/`) ? `~${String(p).slice(h.length)}` : String(p); };

export default class Notifications extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    this.sel = null;      // the row the keyboard is on (an id)
    this.paged = null;    // the section "Show 20 more" / "Show 20 earlier" was last pressed on: { key, end } (longlistfacts.js)
    this.all = [];        // every row of the list now (rows is only the ones drawn: ↑ ↓ walk those)
    this.hover = null;    // the row under the pointer (highlighted)
    this.scope = "all";   // or "current": the shown workspace's
    // What was clicked here, shown at once (the switcher writes the log a moment later).
    this.read = new Set();
    this.dismissed = new Set();
    this.fullAway = false; // Open full list was pressed with the switcher away
    this.undoPress = {}; // undo key -> when Put it back was pressed here
    this.undoAway = null; // the undo key whose press found ws-agents away
    this.invAway = null; // the row whose Investigate (or Open Accounts) found the switcher away
    this.slidAt = 0; // when a row last went (the rows under it slid up), or one opened or closed in place
    this.open = null;     // the row opened in place: { id, kind: "allow" | "reply" }
    this.toggledAt = 0;   // when one last opened or closed (a double-click opens it once)
    this.drawn = {};      // row id -> { text, part, at }: the text its Allow panel shows, since when
    this.asks = {};       // row id -> { id, at, kind, address?, seen }: an Allow or a Send asked of the switcher
    this.notes = {};      // row id -> { text, tone }: a word of the list's own under its panel
    this.peek = null;     // the open Reply's screen: { address, lines, ok, err, busy, readAt, at (changed) }
    this.replyIn = null;  // its box (one at a time; made when a Reply opens, freed when it closes)
    this.peekScroll = ScrollHandle.new(); // the screen's box, kept scrolled to its end
    this.replyFocused = false;
    // What's put away in Needs you (putawayfacts.js): left out here as in the bell's count. The switcher's
    // copy of it first, so no such row shows for a moment; then the file, again every second.
    this.away = shared(BELL_KEY) ?? emptyState();
    this.awayAt = 0;
    this.awaySaid = null;
    if (checking()) return;
    this.readAway(cx);
    setShared(OPEN_KEY, { overlay: props()?.overlay ?? null, at: Date.now() });
    // Answers, rows that went and the open Reply's screen, looked at a few times a second while the list is open.
    cx.timer.every(250, (cx) => this.housekeep(cx));
  }

  async close() {
    if (this.replyIn) { setDraft(this.peek?.address, this.replyIn.value()); this.replyIn.release(); this.replyIn = null; }
    const o = shared(OPEN_KEY);
    if (!o || o.overlay === (props()?.overlay ?? null)) setShared(OPEN_KEY, { overlay: null, closedAt: Date.now() });
  }

  // The list now: live state and the log, with what was clicked here already applied.
  items() {
    const store = shared(STORE_KEY) ?? null;
    const items = buildItems({
      agents: agents(), terminals: terminals(), spaces: spaces(),
      defs: shared("workspaces.defs") ?? [], assigned: shared("workspaces.assigned") ?? {},
      runs: shared("workspaces.automation.runs") ?? [], automations: shared("workspaces.automations") ?? {},
      prs: shared("workspaces.prs") ?? null, hands: shared(HANDS_KEY) ?? null, store, restores: shared(RESTORES_KEY) ?? null, features: { ...(settings()?.features ?? {}), specs: !settings() || settings().experimental?.specs === true },
      always: shared("workspaces.always") ?? null, quiet: shared(QUIET_KEY) ?? [], looked: this.away?.seen ?? null, now: Date.now(),
    });
    return bellShown(items, this.away).filter((x) => !this.dismissed.has(x.id)).map((x) => (this.read.has(x.id) && x.group === "updates" ? { ...x, unread: false } : x));
  }

  shut() { closeOverlay(props()?.overlay); }

  readAway(cx) {
    this.awayAt = Date.now();
    this.awaySaid = shared(CHANGED_KEY)?.at ?? null;
    cx.spawn(async (cx) => {
      const state = await readState({ readTextFile, exec, file: `${home()}/${LOG_FILE}` });
      if (state === this.away) return;
      this.away = state;
      cx.notify();
    });
  }

  // A failed run's Investigate: the switcher's sidebar copy starts the reviewer preset in the run's workspace,
  // told about the run (shared "workspaces.launch" with the run; it writes the message from its own record),
  // and the list closes. Not within 500 ms of rows moving (it may have slid under the pointer); with the
  // switcher away, the row says so and nothing is asked.
  pressInvestigate(it, cx) {
    const inv = it?.investigate;
    if (!inv || tooSoon(this.slidAt, Date.now())) return;
    if (!switcherHere()) { this.invAway = it.id; cx.notify(); return; }
    this.invAway = null;
    setShared("workspaces.launch", { workspace: inv.ws, name: "reviewer", run: { id: inv.runId }, at: Date.now() });
    this.shut();
  }

  // Hand to agent on a card's pull request row: the switcher's sidebar copy starts the workspace's board agent in the
  // card's worktree (made first when it has none), or tells its open agent again; the list stays open, so the row's
  // detail shows how it goes (the hand, in shared "workspaces.prs.hands"). The guards are notif.js handPress, which
  // Needs you presses through too: not while one is on its way, not within 500 ms of rows moving, not with the
  // switcher away (the row says so). A refusal (already handed, from Needs you a moment before) shows for a while.
  pressHand(it, cx) {
    const h = it?.hand;
    if (!h) return;
    const now = Date.now();
    const pend = this.asks[it.id]?.kind === "hand" ? this.asks[it.id] : null;
    const v = handPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, HAND_WAIT_MS) : null, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.id] = v.note; cx.notify(); } return; }
    delete this.notes[it.id];
    const id = ask("hand", { item: it.id, key: h.key, number: h.number, from: "bell" });
    this.asks[it.id] = { id, at: now, kind: "hand", seen: false };
    cx.timer.after(HAND_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }

  // A row's own button (Open Accounts on a run held for a sign-in): its target opened through the switcher,
  // as a row's click is, and the list closes. The same guards as Investigate: not within 500 ms of rows
  // moving, and with the switcher away the row says so and nothing is asked.
  pressButton(it, cx) {
    const b = it?.button;
    if (!b?.target || tooSoon(this.slidAt, Date.now())) return;
    if (!switcherHere()) { this.invAway = it.id; cx.notify(); return; }
    this.invAway = null;
    ask("open", { target: b.target });
    this.shut();
  }

  // The list's child a row will be (the section headers and the "more" lines count), for scroll_to_item; -1 when it isn't
  // drawn. Laid out as the next render will (the row opened, else the keyboard's, is the pin), not as the last one was.
  childIndex(id) {
    return childAt(bellDraw(this.sectionsOf(this.all), { paged: this.paged, pin: this.open?.id ?? this.sel }), id);
  }
  // The list's two sections of these rows.
  sectionsOf(rows) {
    return [{ key: "needs", items: rows.filter((x) => x.group === "needs") }, { key: "updates", items: rows.filter((x) => x.group === "updates") }];
  }

  // Opens a row in place (kind "allow" or "reply"), or closes it when it's the open one. One press opens it
  // once: a second within 400 ms (the rest of a double-click) doesn't count.
  toggle(it, kind, cx) {
    const now = Date.now();
    if (!it || tooSoon(this.toggledAt, now, 400)) return;
    this.toggledAt = now;
    const was = this.open;
    this.collapse(null);
    if (was?.id === it.id && was.kind === kind) { cx.notify(); return; }
    this.open = { id: it.id, kind };
    this.sel = it.id;
    if (kind === "reply") this.openReply(it, cx);
    const at = this.childIndex(it.id);
    if (at >= 0) this.scroll.scroll_to_item(at);
    cx.notify();
  }

  // Closes the open row. A Reply's text stays in DRAFTS; when its box had the keyboard, the list takes it back
  // (nothing drawn would have it otherwise).
  collapse(cx) {
    if (!this.open) return;
    if (this.open.kind === "reply" && this.replyIn) {
      const box = this.replyIn;
      setDraft(this.peek?.address, box.value());
      if (this.replyFocused) { box.blur(); this.replyFocused = false; this.handle.focus(); }
      // Freed: the next Reply makes its own (with this one's text, from DRAFTS).
      this.replyIn = null;
      box.release();
    }
    this.open = null;
    this.peek = null;
    this.slidAt = Date.now(); // the rows under it move up
    cx?.notify();
  }

  // A Reply opens: a box of its own (with what was typed for that agent before), its screen read at once.
  openReply(it, cx) {
    const r = it.reply;
    if (this.replyIn) { setDraft(this.peek?.address, this.replyIn.value()); this.replyIn.release(); this.replyIn = null; }
    const box = InputState.new({ placeholder: `Reply to ${r.name}`, value: draftOf(r.address) });
    this.replyIn = box;
    box.on("change", (_e, cx) => {
      if (this.replyIn !== box) return;
      setDraft(r.address, box.value());
      if (this.open) delete this.notes[this.open.id];
      cx.notify();
    });
    box.on("submit", (_e, cx) => {
      if (this.replyIn !== box) return;
      const cur = this.all.find((x) => x.id === this.open?.id);
      if (cur?.reply) this.sendReply(cur, cx);
    });
    box.on("focus", (_e, cx) => { if (this.replyIn === box) { this.replyFocused = true; cx.notify(); } });
    box.on("blur", (_e, cx) => { if (this.replyIn === box) { this.replyFocused = false; cx.notify(); } });
    this.peek = { address: r.address, lines: [], ok: false, err: null, busy: false, readAt: 0, at: 0 };
    box.focus();
    cx.timer.after(150, () => { if (this.replyIn === box && this.open?.kind === "reply") box.focus(); });
    this.readPeek(cx);
  }

  // The open Reply's screen, read again (hc read): the lines it shows change only when the screen did.
  readPeek(cx) {
    const p = this.peek;
    if (!p || p.busy || checking()) return;
    p.busy = true;
    const address = p.address;
    cx.spawn(async (cx) => {
      const r = await hc(["read", "--lines", "0", "--", address]).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const q = this.peek;
      if (!q || q.address !== address) return;
      q.busy = false;
      q.readAt = Date.now();
      let changed = false;
      if (r.code !== 0) { changed = q.ok || q.err !== hcWhy(r); q.ok = false; q.err = hcWhy(r); }
      else {
        const lines = screenLines(r.stdout);
        if (!q.ok || !sameScreen(lines, q.lines)) { q.lines = lines; q.at = Date.now(); changed = true; if (lines.length) this.peekScroll.scroll_to_item(lines.length - 1); }
        q.ok = true;
        q.err = null;
      }
      if (changed) cx.notify();
    });
  }

  // A few times a second: the open row gone (allowed, answered, its agent working again) closes; an answer
  // that came in is taken (a Reply sent forgets its text and closes; one refused because the screen changed
  // shows the new screen); the open Reply's screen is read again every PEEK_EVERY.
  housekeep(cx) {
    const now = Date.now();
    let changed = false;
    if (now - this.awayAt >= 1000 || (shared(CHANGED_KEY)?.at ?? null) !== this.awaySaid) this.readAway(cx);
    if (this.open && this.rows && !this.all.some((x) => x.id === this.open.id)) { this.collapse(null); changed = true; }
    const answers = shared(ANSWERS_KEY) ?? {};
    for (const [rowId, p] of Object.entries(this.asks)) {
      const a = answers[p.id];
      if (!a || p.seen) continue;
      p.seen = true;
      changed = true;
      // A hand the switcher refused (already handed, it doesn't need anyone now): its why, for a while.
      if (p.kind === "hand") {
        if (a.state === "failed") { this.notes[rowId] = { text: a.why, tone: "blocked", at: now }; cx.timer.after(HAND_NOTE_MS + 100, (cx) => cx.notify()); }
        continue;
      }
      if (p.kind !== "reply") continue;
      if (a.state === "done") {
        // A quick answer sent only its own line: what's typed stays, in the box and for the next Reply.
        if (!p.quick) setDraft(p.address, "");
        if (this.open?.id === rowId) { if (!p.quick) this.replyIn?.set_value(""); this.collapse(null); }
        delete this.asks[rowId];
      } else if (Array.isArray(a.screen) && this.open?.id === rowId && this.peek?.address === p.address && !sameScreen(a.screen, this.peek.lines)) {
        this.peek.lines = a.screen; this.peek.ok = true; this.peek.err = null; this.peek.at = now;
        if (a.screen.length) this.peekScroll.scroll_to_item(a.screen.length - 1);
      }
    }
    if (this.open?.kind === "reply" && this.peek && !this.peek.busy && now - this.peek.readAt >= PEEK_EVERY) this.readPeek(cx);
    if (changed) cx.notify();
  }

  // Allow on an open row: the text drawn, if a fresh look still has it (else the row says it changed), asked of
  // the switcher's sidebar copy, which checks the file on disk. Not while one is on its way or done, not within
  // 500 ms of rows moving or of the text changing on screen, not with the switcher away.
  // The guards are notif.js allowPress, which Needs you (ws-inbox) presses through too.
  pressAllow(it, cx) {
    const now = Date.now();
    const pend = this.asks[it.id];
    const d = this.drawn[it.id];
    const fresh = this.items().find((x) => x.id === it.id)?.allow ?? null;
    const v = allowPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, ALLOW_WAIT_MS) : null, drawn: d, fresh, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.id] = v.note; cx.notify(); } return; }
    delete this.notes[it.id];
    const id = ask("allow", { item: it.id, workspace: fresh.ws, name: fresh.name, part: fresh.part, text: d.text });
    this.asks[it.id] = { id, at: now, kind: "allow", seen: false };
    cx.timer.after(ALLOW_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }

  // Send (or Enter) on an open Reply: what's typed and the screen lines drawn, asked of the switcher's sidebar
  // copy (it reads the screen again and types it in only while it's unchanged). Not while one is on its way,
  // not without text or a screen read, not within 500 ms of the screen changing or rows moving, not with the
  // switcher away.
  // The guards are notif.js replyPress (a menu on the screen is never typed into), shared with Needs you.
  // quick: a quick answer's line, sent in place of what's typed (which stays where it is).
  sendReply(it, cx, quick = null) {
    const now = Date.now();
    const p = this.peek, text = quick ?? String(this.replyIn?.value() ?? "").trim();
    const pend = this.asks[it.id];
    const v = replyPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, REPLY_WAIT_MS) : null, text, peek: p, address: it.reply?.address, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.id] = v.note; cx.notify(); } return; }
    delete this.notes[it.id];
    const id = ask("reply", { item: it.id, address: p.address, text, screen: p.lines });
    this.asks[it.id] = { id, at: now, kind: "reply", address: p.address, seen: false, quick: quick != null };
    cx.timer.after(REPLY_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }

  // ⌥-click on a quick answer: its line at the end of what's typed, and the box has the keyboard, its cursor at
  // the end. Nothing is sent.
  addQuick(line, cx) {
    const box = this.replyIn;
    if (!box || !this.open) return;
    const text = withQuick(box.value(), line);
    box.set_value(text);
    setDraft(this.peek?.address, text);
    delete this.notes[this.open.id];
    box.focus();
    box.set_selected_range({ start: text.length, end: text.length });
    cx.notify();
  }

  // A row's × (or Backspace/Delete on it): gone from the list at once, the switcher writes the log.
  // The keyboard's row moves to the next one (the one before, at the end).
  dismiss(it, cx) {
    if (!it) return;
    const rows = this.rows ?? [];
    if (this.sel === it.id) {
      const at = rows.findIndex((x) => x.id === it.id);
      this.sel = (rows[at + 1] ?? rows[at - 1] ?? null)?.id ?? null;
    }
    if (this.hover === it.id) this.hover = null;
    this.slidAt = Date.now();
    this.dismissed.add(it.id);
    ask("dismiss", { item: it.id });
    cx.notify();
  }

  // A row's click (or Enter): to its thing; an update is read from now on. A row whose thing is gone
  // and has no other way in does nothing (Mark all read, then Clear read, takes it away).
  activate(it, cx) {
    if (!it || (it.gone && !it.fallbackLabel) || !it.target) return;
    if (it.group === "updates") this.read.add(it.id);
    ask("open", { item: it.id, target: it.target, pinned: Boolean(it.pinned), group: it.group });
    this.shut();
  }

  // A row's Put it back: runs the undo's mod command (ws-agents.restore/<folder>), which files its
  // outcome under the key; the row draws it. Not while it's busy, not within 500 ms of a row going (the
  // button may have slid under the pointer), and not with ws-agents away (the row says so).
  pressUndo(it, cx) {
    const u = it?.undo;
    if (!u) return;
    if (undoState((shared(RESTORES_KEY) ?? {})[u.key], this.undoPress[u.key] ?? null, Date.now()).state === "busy") return;
    if (Date.now() - this.slidAt < 500) return;
    if (!agentsHere()) { this.undoAway = u.key; cx.notify(); return; }
    this.undoAway = null;
    this.undoPress[u.key] = Date.now();
    run(u.name, {});
    cx.notify();
    // Nothing back in time: draw the button again (undoState stops calling it busy).
    cx.timer.after(PRESS_WAIT_MS + 100, (cx) => cx.notify());
  }

  // Above a section's drawn rows once its first ones gave way: "Show 20 earlier" (longlistfacts.js).
  earlierRow(id, w, t) {
    const text = earlierLine(w);
    if (!text) return null;
    return h_flex().h(MORE_H).flex_none().px(14).items_center().text_size(12)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { this.page(pressEarlier(w), cx); }).child(text));
  }
  // Under a section's drawn rows when some aren't drawn: "180 more · Show 20 more", the link in accent.
  moreRow(id, w, t) {
    const m = moreLine(w);
    if (!m) return null;
    return h_flex().h(MORE_H).flex_none().px(14).gap(4).items_center().text_size(12).text_color(t.dim)
      .child(`${m.count} ·`)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { this.page(pressMore(w), cx); }).child(m.action));
  }
  // A section's window moved: the rows under the pointer moved with it (no button press for 500 ms).
  page(p, cx) {
    this.paged = p;
    this.slidAt = Date.now();
    cx.notify();
  }

  render() {
    const t = theme();
    const head = (children, h) => v_flex().id("n-head").h(h).flex_none().px(14).pt(12).border_b(1).border_color(t.border).children(children);
    const link = (id, text, go) => div().id(id).flex_none().px(6).py(3).rounded(5).text_size(11.5).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); go(cx); })
      .child(text);
    // Open full list: Needs you (ws-inbox), full size, through the switcher (it has the cards in Review and
    // the specs waiting too, which the list leaves out); the list closes. With the switcher away, "Show the
    // sidebar to do this" stands in its place. Off with Notifications (not drawn then).
    const fullAway = this.fullAway && !switcherHere();
    if (this.fullAway && !fullAway) this.fullAway = false;
    const full = fullAway ? div().id("n-full-away").flex_none().px(6).text_size(11.5).text_color(t.muted).child("Show the sidebar to do this")
      : link("n-full", "Open full list", (cx) => {
        if (!switcherHere()) { this.fullAway = true; cx.notify(); return; }
        ask("open", { target: { kind: "action", name: "ws-switcher.show/inbox" } });
        this.shut();
      }).tooltip("Needs you: everything waiting on you, cards in Review and specs included");
    const titleRow = (right, withFull = true) => h_flex().h(20).flex_none().items_center().gap(8)
      .child(div().flex_1().min_w(0).text_size(13.5).font_semibold().text_color(t.foreground).child("Notifications"))
      .child(h_flex().flex_none().items_center().gap(2).when(withFull, (el) => el.child(full)).when(Boolean(right), (el) => el.child(right)));
    // The root's own height: a popup fits what it draws (ws-tabs opens it at the list's most).
    // While a row is open, Esc (and Cmd/Ctrl+W) closes that row, not the list.
    const onEsc = (_e, cx) => { cx.stop_propagation(); this.collapse(cx); };
    const root = (children, h) => v_flex().id("notifications").track_focus(this.handle).w_full().h(h).min_h(0).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => this.key(e, cx))
      .when(Boolean(this.open), (el) => el.on_action("overlay.close", onEsc).on_action("tab.close", onEsc).on_action("pane.close", onEsc))
      .children(children);

    if (!featureOn("notifications")) {
      return root([head([titleRow(null, false)], SIZES.head),
        div().h(48).flex_none().px(14).py(16).text_size(12).text_color(t.dim).child("Notifications are off in Settings > Features.")], SIZES.head + 48);
    }

    const active = shared("workspaces.active") ?? null;
    const all = this.items();
    const multiWs = hasMultiWs(all, active);
    if (!multiWs) this.scope = "all";
    const shown = filterScope(all, this.scope, active);
    this.all = shown;
    const needs = shown.filter((x) => x.group === "needs");
    const updates = shown.filter((x) => x.group === "updates");
    // What's drawn: at most BELL_CEILING rows across the two sections (notiflistfacts.js), the open row and the one the
    // keyboard is on always among them; ↑ ↓ walk only these. The counts stay the full numbers.
    const drawn = bellDraw([{ key: "needs", items: needs }, { key: "updates", items: updates }], { paged: this.paged, pin: this.open?.id ?? this.sel });
    this.rows = drawn.flatMap((s) => s.rows);
    // The keyboard's row stays among the drawn ones: when rows moved it out (another row is open, or a section slid), it
    // goes to the nearest drawn row in the list's order; null only when the row itself is gone.
    if (this.sel && !this.rows.some((x) => x.id === this.sel)) {
      const order = [...needs, ...updates];
      const at = order.findIndex((x) => x.id === this.sel);
      let best = null, gap = Infinity;
      if (at >= 0) for (const r of this.rows) { const d = Math.abs(order.indexOf(r) - at); if (d < gap) { gap = d; best = r.id; } }
      this.sel = best;
    }
    const unread = updates.filter((x) => x.unread);
    const readRows = updates.filter((x) => !x.unread);
    const summary = summaryOf(shown);
    // Rows that came, went or moved: a button may have slid under the pointer (no press for 500 ms).
    const ids = shown.map((x) => x.id).join("\n");
    if (this.lastIds !== undefined && this.lastIds !== ids) this.slidAt = Date.now();
    this.lastIds = ids;

    // Nothing at all: the title and one quiet note.
    if (!all.length) {
      return root([head([titleRow(null)], SIZES.head),
        v_flex().id("n-empty").h(SIZES.empty).flex_none().items_center().justify_center().gap(6).px(20)
          .child(h_flex().size(34).rounded(9).bg(t.raised).items_center().justify_center().text_color(t.dim)
            .child(svg("mods/ws-notifications/bell.svg").size(15)))
          .child(div().pt(4).text_size(13).font_medium().text_color(t.foreground).child("All caught up"))
          .child(div().max_w(270).text_size(12).text_color(t.dim).text_center()
            .child("Agents waiting on you, finished runs, and pull requests needing action will appear here."))], SIZES.head + SIZES.empty);
    }

    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === active) ?? null;
    const markOf = (name, color, size = 14) => h_flex().size(size).flex_none().rounded(4).bg(color ? (String(color).startsWith("#") ? color : t[color] ?? t.accent) : t.dim)
      .items_center().justify_center().text_size(Math.round(size * 0.62)).font_bold().text_color("#ffffff").child([...String(name || "?")][0].toUpperCase());
    const chip = (id, on, label, go, mark = null) => h_flex().id(id).h(22).px(8).gap(5).rounded(5).flex_none().items_center().text_size(11.5).cursor_pointer()
      .border(1).border_color(on ? t.border : t.popover).bg(on ? t.raised : t.popover).text_color(on ? t.foreground : t.muted)
      .when(on, (el) => el.font_medium()).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { go(); cx.notify(); })
      .when(Boolean(mark), (el) => el.child(mark)).child(label);

    const header = head([
      titleRow(unread.length ? link("n-mark-all", "Mark all read", (cx) => {
        for (const x of unread) this.read.add(x.id);
        ask("markAllRead", { items: unread.map((x) => x.id) });
        cx.notify();
      }) : null),
      summary.length ? h_flex().h(20).pt(4).flex_none().items_center().gap(4).text_size(12)
        .children(summary.flatMap((p, i) => [
          ...(i ? [div().text_color(t.muted).child("·")] : []),
          div().text_color(p.tone === "muted" ? t.muted : t[p.tone]).when(p.tone !== "muted", (el) => el.font_medium()).child(p.text),
        ])) : null,
      multiWs ? h_flex().h(30).pt(6).flex_none().items_center().gap(4)
        .child(chip("n-scope-all", this.scope === "all", "All workspaces", () => { this.scope = "all"; }))
        .child(chip("n-scope-current", this.scope === "current", def?.name ?? "This workspace", () => { this.scope = "current"; }, markOf(def?.name, all.find((x) => x.ws === active)?.wsColor, 13))) : null,
    ].filter(Boolean), headHeight({ summary: summary.length > 0, multiWs }));

    const now = Date.now();
    const filtered = this.scope === "current";
    const answers = shared(ANSWERS_KEY) ?? {};
    const openKind = (it) => (this.open?.id === it.id ? this.open.kind : null);
    // Investigate pressed with the switcher away: its note stands in the detail's place (a line of its own).
    const invNoted = (it) => Boolean(it.investigate || it.button) && this.invAway === it.id && !switcherHere();
    // The open Reply's lines as drawn (one line while it reads or can't), for its box and its height.
    const peekShown = () => {
      const p = this.peek;
      if (!p?.ok) return { lines: [p?.err ? `Couldn't read its screen: ${p.err}` : "Reading its screen…"], dim: true };
      return p.lines.length ? { lines: p.lines, dim: false } : { lines: ["(Its screen is empty.)"], dim: true };
    };
    // A quiet button on a row's place line that opens it in place (Show, Reply); "Hide" while it's open.
    const smallBtn = (id, label, on, go) => h_flex().id(id).h(20).min_w(52).px(8).flex_none().rounded(4).items_center().justify_center()
      .text_size(11.5).border(1).border_color(on ? t.accent : t.input).bg(on ? t.selected : t.popover).text_color(on ? t.foreground : t.muted)
      .cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); go(cx); })
      .child(on ? "Hide" : label);
    // A panel's buttons, as a dialog's footer draws them: the quiet one, then the main one (solid) at the right.
    const panelBtn = (id, label, main, enabled, go, why = null) => h_flex().id(id).h(26).px(12).flex_none().rounded(6).items_center().justify_center()
      .text_size(12).font_medium().border(1).border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)))
      .when(!enabled && Boolean(why), (el) => el.tooltip(why))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (enabled) go(cx); })
      .child(label);
    // The line under a panel (left of its buttons, or under the reply box): the list's own word, the
    // switcher's answer, or a hint.
    const noteLine = (id, note, hint) => div().id(id).flex_1().min_w(0).truncate().text_size(11.5)
      .text_color(note ? (note.tone === "blocked" ? t.blocked : t.muted) : t.dim)
      .when(Boolean(note?.text ?? hint), (el) => el.tooltip(note?.text ?? hint)).child(note?.text ?? hint ?? "");
    // An Allow row opened: the exact text (every line whole, wrapped; the box scrolls when it's long, as the
    // Automations screen's), where it runs, Open and Allow.
    const allowPanel = (it, i) => {
      const a = it.allow;
      if (this.drawn[it.id]?.text !== a.text || this.drawn[it.id]?.part !== a.part) {
        // What it would allow changed on screen (the file changed, or the script was allowed and the check is
        // next): no press for 500 ms, and an answer about the old text no longer counts.
        const was = this.drawn[it.id];
        this.drawn[it.id] = { text: a.text, part: a.part, at: now };
        delete this.asks[it.id];
        delete this.notes[it.id];
        // The same part with other text: the file changed while it showed. Say so, so the new text is read.
        if (was && was.part === a.part) this.notes[it.id] = { text: "It changed on disk: read it again.", tone: "blocked" };
      }
      const pend = this.asks[it.id];
      const st = pend ? askState(answers[pend.id], pend.at, now, ALLOW_WAIT_MS) : null;
      const note = this.notes[it.id] ?? (st?.state === "busy" ? { text: "Allowing…", tone: "muted" } : st?.state === "done" ? { text: "Allowed. It runs from its next start.", tone: "muted" }
        : st?.state === "failed" ? { text: st.why, tone: "blocked" } : null);
      const folder = /^[/~]/.test(a.folder) ? tilde(a.folder) : a.folder.charAt(0).toLowerCase() + a.folder.slice(1);
      const runsIn = folder ? `Runs in ${folder}${a.part === "script" ? `, with ${a.shell}` : ""}` : a.part === "script" ? `Runs with ${a.shell}` : "";
      return v_flex().id(`n-row-${i}-panel`).mt(8).flex_none().min_w(0)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => cx.stop_propagation())
        .child(v_flex().id(`n-row-${i}-code`).h(codeBoxHeight(a.text)).flex_none().overflow_y_scrollbar().px(10).py(8).rounded(6).bg(t.raised)
          .font_family("JetBrains Mono").text_size(11.5).line_height(`${CODE_LINE}px`).text_color(t.foreground)
          .children(a.text.split("\n").map((line) => div().w_full().child(line || " "))))
        .child(div().id(`n-row-${i}-folder`).h(18).mt(6).flex_none().min_w(0).truncate().text_size(11.5).text_color(t.muted)
          .when(Boolean(runsIn), (el) => el.tooltip(runsIn)).child(runsIn))
        .child(h_flex().h(26).mt(8).flex_none().gap(6).items_center()
          .child(noteLine(`n-row-${i}-note`, note, null))
          .child(panelBtn(`n-row-${i}-open`, "Open", false, true, (cx) => this.activate(it, cx)))
          .child(panelBtn(`n-row-${i}-allow`, "Allow", true, !st || st.state === "failed", (cx) => this.pressAllow(it, cx),
            st?.state === "done" ? "Allowed" : "Allowing…")));
    };
    // A Reply's quick answers, a pill each on one line that never wraps: a click sends its line, ⌥ with it puts the
    // line in the box. Off (dimmed, Send's why as the tooltip) exactly while nothing could be sent.
    const quickRow = (id, lines, off, press) => {
      const cuts = quickCuts(lines), mac = window()?.platform === "macos";
      return h_flex().h(QUICK_H).mt(8).flex_none().min_w(0).gap(QUICK_GAP).items_center()
        .children(lines.map((line, n) => h_flex().id(`${id}-quick-${n}`).h(QUICK_H).px(QUICK_PAD).min_w(0).flex_shrink(quickShrink(cuts[n])).items_center().rounded(QUICK_H / 2)
          .border(1).border_color(t.input).bg(t.popover).text_size(QUICK_TEXT).text_color(t.foreground)
          .when(Boolean(off), (el) => el.opacity(0.45))
          .when(!off, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)))
          .tooltip(quickTip(line, off, mac))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((e, cx) => { cx.stop_propagation(); if (!off) press(line, Boolean(e?.modifiers?.alt), cx); })
          .child(div().min_w(0).truncate().child(line))));
    };
    // A Reply opened: the last lines of the agent's screen, the quick answers, a box and Send.
    const replyPanel = (it, i) => {
      const shownPeek = peekShown();
      const pend = this.asks[it.id];
      const st = pend ? askState(answers[pend.id], pend.at, now, REPLY_WAIT_MS) : null;
      const busy = st?.state === "busy";
      const typed = String(this.replyIn?.value() ?? "").trim();
      const menu = Boolean(this.peek?.ok) && isMenuScreen(this.peek.lines);
      const off = replyOff({ busy, peek: this.peek });
      const canSend = !off && Boolean(typed);
      const why = off ?? (!typed ? "Type a reply first" : null);
      const quick = quickReplies(settings());
      const note = (menu ? { text: MENU_NOTE, tone: "muted" } : null) ?? this.notes[it.id]
        ?? (busy ? { text: "Sending…", tone: "muted" } : st?.state === "failed" ? { text: st.why, tone: "blocked" } : null);
      return v_flex().id(`n-row-${i}-panel`).mt(8).flex_none().min_w(0)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => cx.stop_propagation())
        .child(v_flex().id(`n-row-${i}-screen`).h(peekBoxHeight(shownPeek)).flex_none().overflow_y_scrollbar().track_scroll(this.peekScroll)
          .px(10).py(6).rounded(6).bg(t.raised)
          .font_family("JetBrains Mono").text_size(11).line_height(`${PEEK_LINE}px`).text_color(shownPeek.dim ? t.dim : t.muted)
          .children(shownPeek.lines.map((line) => div().w_full().child(line || " "))))
        .when(quick.length > 0, (el) => el.child(quickRow(`n-row-${i}`, quick, off, (line, alt, cx) => (alt ? this.addQuick(line, cx) : this.sendReply(it, cx, line)))))
        .child(h_flex().h(28).mt(8).flex_none().gap(6).items_center()
          .child(h_flex().id(`n-row-${i}-box`).flex_1().min_w(0).h(28).px(8).items_center().rounded(6).border_1()
            .border_color(this.replyFocused ? t.accent : t.input).bg(t.background).cursor_text()
            .child(this.replyIn ? Input.new(this.replyIn).w_full().text_size(12).text_color(t.foreground) : null))
          .child(panelBtn(`n-row-${i}-send`, "Send", true, canSend, (cx) => this.sendReply(it, cx), why)))
        .child(h_flex().h(16).mt(6).flex_none().min_w(0)
          .child(noteLine(`n-row-${i}-note`, note, "Enter sends it · it answers what its screen shows")));
    };
    const section = (id, title, n, urgent) => h_flex().id(id).h(SIZES.section).flex_none().px(14).pt(8).pb(4).items_center().justify_between()
      .text_size(10.5).font_semibold().text_color(urgent ? t.blocked : t.dim)
      .child(title.toUpperCase()).child(String(n));
    const tone = (it) => (it.gone ? t.dim : it.group === "updates" && !it.unread ? null : { blocked: t.blocked, done: t.done, success: t.ansi2, warn: t.working, dim: t.dim }[it.tone] ?? t.done);
    const row = (it, i) => {
      const read = it.group === "updates" && !it.unread;
      const on = this.sel === it.id, hovered = this.hover === it.id;
      const dot = tone(it);
      const where = filtered ? it.place || it.wsName : [it.wsName, it.place].filter(Boolean).join(" · ");
      const clickable = !(it.gone && !it.fallbackLabel) && Boolean(it.target);
      // An undo's row: its state from ws-agents' outcome; a why ("Close Antigravity first.") or the
      // sidebar note stands in the detail's place.
      const ust = it.undo ? undoState((shared(RESTORES_KEY) ?? {})[it.undo.key], this.undoPress[it.undo.key] ?? null, now) : null;
      const unote = it.undo && this.undoAway === it.undo.key && !agentsHere() ? "Show the sidebar to do this."
        : (it.investigate || it.button) && this.invAway === it.id && !switcherHere() ? "Show the sidebar to do this." : ust?.why ?? null;
      // A pull request row's hand: the list's own note, its ask on the way, or the hand itself (notif.js handDetail).
      const hpend = (it.hand || it.handNote) && this.asks[it.id]?.kind === "hand" ? this.asks[it.id] : null;
      const hnote = it.hand || it.handNote ? handDetail({ note: this.notes[it.id] && !(this.notes[it.id].text === SIDEBAR_NOTE && switcherHere()) ? this.notes[it.id] : null, st: hpend ? askState(answers[hpend.id], hpend.at, now, HAND_WAIT_MS) : null, handNote: it.handNote ?? null, now }) : null;
      const ubutton = it.undo && ust.state !== "said"
        ? h_flex().id(`n-row-${i}-undo`).h(20).min_w(90).px(8).flex_none().rounded(4).items_center().justify_center()
          .text_size(11.5).font_medium().bg(t.solid).text_color(t.solid_foreground)
          .when(ust.state === "busy", (el) => el.opacity(0.55))
          .when(ust.state !== "busy", (el) => el.cursor_pointer().hover((x) => x.opacity(0.88)))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.pressUndo(it, cx); })
          .child(ust.state === "busy" ? "Putting back…" : it.undo.label)
        : null;
      const detail = unote ? div().id(`n-row-${i}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().tooltip(unote).text_size(11.8).text_color(t.foreground).child(unote)
        : hnote ? div().id(`n-row-${i}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().tooltip(hnote.text).text_size(11.8)
          .text_color(hnote.tone === "blocked" ? t.blocked : read ? t.dim : t.muted).child(hnote.text)
        : it.goneNote
        ? h_flex().h(17).mt(2).flex_none().min_w(0).gap(4).text_size(11.8)
          .when(Boolean(it.detail) && !it.gone, (el) => el.child(div().id(`n-row-${i}-detail`).min_w(0).truncate().tooltip(it.detail).text_color(read ? t.dim : t.muted).child(`${it.detail} ·`)))
          .child(div().flex_none().italic().text_color(t.dim).child(it.goneNote))
          .when(Boolean(it.fallbackLabel), (el) => el.child(div().flex_none().text_color(t.dim).child("·")).child(div().flex_none().font_medium().text_color(t.accent).child(it.fallbackLabel)))
        : it.detail ? div().id(`n-row-${i}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().tooltip(it.detail).text_size(11.8).text_color(read ? t.dim : t.muted).child(it.detail) : null;
      const open = openKind(it);
      // An Allow row opened shows its command once, in the panel: the detail line says only that it waits.
      const showDetail = open === "allow" && it.allow?.part === "check" ? div().id(`n-row-${i}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().text_size(11.8).text_color(t.muted).child("Waiting for approval") : detail;
      const opener = it.allow ? smallBtn(`n-row-${i}-show`, "Show", open === "allow", (cx) => this.toggle(it, "allow", cx))
        : it.reply ? smallBtn(`n-row-${i}-reply`, "Reply", open === "reply", (cx) => this.toggle(it, "reply", cx))
        // A failed run's Investigate: drawn as Show and Reply are, but it starts something (it never shows "Hide").
        : it.investigate ? smallBtn(`n-row-${i}-investigate`, "Investigate", false, (cx) => this.pressInvestigate(it, cx))
          .tooltip("Start a reviewer that says why it failed, changing nothing")
        // A row's own button (Open Accounts): drawn as Investigate is.
        : it.button ? smallBtn(`n-row-${i}-button`, it.button.label, false, (cx) => this.pressButton(it, cx))
          .when(Boolean(it.button.tip), (el) => el.tooltip(it.button.tip))
        // A pull request row's Hand to agent: drawn as Investigate is; it starts (or tells) an agent.
        : it.hand ? smallBtn(`n-row-${i}-hand`, "Hand to agent", false, (cx) => this.pressHand(it, cx)).tooltip(it.hand.tip) : null;
      return h_flex().id(`n-row-${i}`).h(rowHeight(it, open, open === "reply" ? peekShown() : null, invNoted(it), quickReplies(settings()).length > 0)).flex_none().px(14).pt(9).gap(10).items_start()
        .border_b(1).border_color(t.border)
        .bg(on || hovered ? t.hover : t.popover)
        .when(clickable, (el) => el.cursor_pointer())
        .when(read && !(on || hovered), (el) => el.opacity(0.7))
        .on_hover((h, cx) => { if (h && this.hover !== it.id) { this.hover = it.id; cx.notify(); } else if (!h && this.hover === it.id) { this.hover = null; cx.notify(); } })
        .on_click((_e, cx) => (it.allow ? this.toggle(it, "allow", cx) : this.activate(it, cx)))
        .child(h_flex().w(10).pt(5).flex_none().justify_center()
          .child(dot ? div().size(7).rounded(4).bg(dot) : div().size(7).rounded(4).border(1.5).border_color(t.dim).opacity(0.6)))
        .child(v_flex().flex_1().min_w(0)
          .child(h_flex().h(18).flex_none().gap(8).items_center()
            .child(div().id(`n-row-${i}-title`).flex_1().min_w(0).truncate().tooltip(it.title).text_size(12.8).text_color(read || it.gone ? t.muted : t.foreground).when(!read && !it.gone, (el) => el.font_medium()).child(it.title))
            .child(div().id(`n-row-${i}-time`).flex_none().text_size(11).text_color(t.dim).when(Boolean(it.at), (el) => el.tooltip(stamp(it.at, now))).child(ago(it.at, now)))
            .child(h_flex().id(`n-row-${i}-x`).size(20).flex_none().rounded(5).items_center().justify_center().cursor_pointer()
              .text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.foreground)).tooltip(`Close ${backKey()}`)
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => { cx.stop_propagation(); this.dismiss(it, cx); })
              .child(svg("mods/ws-notifications/x.svg").size(12))))
          .when(Boolean(showDetail), (el) => el.child(showDetail))
          .child(h_flex().h(it.undo || opener ? 20 : 16).mt(3).flex_none().min_w(0).gap(5).items_center().text_size(11).text_color(t.dim)
            .when(!filtered && Boolean(it.wsName), (el) => el.child(markOf(it.wsName, it.wsColor, 12)))
            .child(div().id(`n-row-${i}-where`).flex_1().min_w(0).truncate().when(Boolean(where), (el) => el.tooltip(where)).child(where))
            .when(Boolean(ubutton), (el) => el.child(ubutton))
            .when(Boolean(opener), (el) => el.child(opener)))
          .when(open === "allow", (el) => el.child(allowPanel(it, i)))
          .when(open === "reply", (el) => el.child(replyPanel(it, i))));
    };
    const list = [];
    const put = (s, title, urgent) => {
      if (!s.items.length) return;
      list.push(section(`n-sec-${s.key}`, title, s.items.length, urgent));
      const earlier = this.earlierRow(`n-earlier-${s.key}`, s.w, t);
      if (earlier) list.push(earlier);
      for (const it of s.rows) list.push(row(it, it.id));
      const more = this.moreRow(`n-more-${s.key}`, s.w, t);
      if (more) list.push(more);
    };
    put(drawn[0], "Needs you", true);
    put(drawn[1], "Updates", false);
    if (!shown.length) list.push(div().px(14).py(14).text_size(12).text_color(t.dim).child(`Nothing for ${def?.name ?? "this workspace"}.`));

    const foot = h_flex().id("n-foot").h(SIZES.foot).flex_none().px(14).items_center().justify_between()
      .border_t(1).border_color(t.border).bg(t.chrome).text_size(11).text_color(t.dim)
      .child(div().flex_none().child(this.open ? `↑↓ move · Esc hides the ${this.open.kind === "reply" ? "reply" : "text"}` : `↑↓ move · Enter open · ${backKey()} close · Esc`))
      .when(readRows.length > 0, (el) => el.child(link("n-clear-read", `Clear read (${readRows.length})`, (cx) => {
        for (const x of readRows) this.dismissed.add(x.id);
        ask("clearRead", { items: readRows.map((x) => x.id) });
        cx.notify();
      })));

    // The list's own height: what it holds, at most what the popup has room for (a popup is as tall as
    // its content, so a flex_1 list would have none).
    const headH = headHeight({ summary: summary.length > 0, multiWs });
    // An open row counts with its panel.
    const hOf = (x) => rowHeight(x, openKind(x), openKind(x) === "reply" ? peekShown() : null, invNoted(x), quickReplies(settings()).length > 0);
    const content = SIZES.listPad + drawn.reduce((a, s) => a + (s.items.length ? SIZES.section + s.rows.reduce((b, x) => b + hOf(x), 0)
      + (earlierLine(s.w) ? MORE_H : 0) + (moreLine(s.w) ? MORE_H : 0) : 0), 0) + (shown.length ? 0 : 44);
    const room = Math.max(80, Math.min(SIZES.max, Number(props()?.height) || SIZES.max) - headH - SIZES.foot - SIZES.frame);
    const listH = Math.min(content, room);
    return root([
      header,
      v_flex().id("n-list").h(listH).flex_none().py(6).overflow_y_scrollbar().track_scroll(this.scroll).children(list),
      foot,
    ], headH + listH + SIZES.foot);
  }

  key(e, cx) {
    // Esc (and Cmd/Ctrl+W) never come here: Herdr sends them to a popup as its overlay.close (tab.close,
    // pane.close) action and closes the list itself, which is all Esc does here; close() then says it's shut.
    // A Reply's box has the keyboard: its keys are its own (Enter sends, through the box's submit).
    if (this.replyFocused) return;
    const rows = this.rows ?? [];
    if (e.key === "down" || e.key === "up") {
      this.sel = moveSel(rows, this.sel, e.key === "down" ? 1 : -1);
      const at = this.childIndex(this.sel);
      if (at >= 0) this.scroll.scroll_to_item(at);
      cx.stop_propagation(); cx.notify(); return;
    }
    // Enter: one press, one thing (a held Enter's repeats would open what the first press showed). On an Allow
    // row it opens (or closes) the row; Allow itself is a press of its button.
    if (e.key === "enter") {
      cx.stop_propagation();
      if (e.is_held) return;
      const it = rows.find((x) => x.id === this.sel) ?? null;
      if (it?.allow) this.toggle(it, "allow", cx); else this.activate(it, cx);
      return;
    }
    // One press, one row: a held key's repeats would close the rows after it, one by one.
    if ((e.key === "backspace" || e.key === "delete") && e.is_held) { cx.stop_propagation(); return; }
    if ((e.key === "backspace" || e.key === "delete") && this.sel) { cx.stop_propagation(); this.dismiss(rows.find((x) => x.id === this.sel) ?? null, cx); }
  }
}
