// ws-always: one always-on agent, full size (the layout's block `screen-agent`, props { screen: true }), shown by the
// switcher (shared "workspaces.screen" { screen: "agent" }) for the agent in shared "workspaces.always.open"
// { ws, agent | "new" }: its Agents row, a Needs you row and "ws-switcher.show/agent/<ws>/<agent>" open it.
//
// One column, as picked (scratch design "inline"): the agent's name and where it stands, then its report (what needs
// you, with its reason, its link and its next step; what's tracked; what was resolved), then its conversation.
// Setup ("new") is its own page with one next step: Preview sample (the bundled sample only, in memory: nothing is
// scheduled, sent or saved), then Create agent. A new agent starts in Trial with no live source; Start sample demo
// replays the bundled thread into the agent's demo.json (never its live progress), one step per Advance.
//
// Everything saved goes through the switcher's sidebar copy (always.js): shared "workspaces.always.ask", answered in
// "workspaces.always.answer". What it shows comes from "workspaces.always" (alwaysfacts.js has the rules; this is
// a copy of ws-switcher's, scripts/copies.txt).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, theme, checking, home, readTextFile, writeTextFile, exec } from "herdr";
import {
  SAMPLE, STORE_KEY, ASK_KEY, ANSWER_KEY, OPEN_KEY, pushAsk, newAgent, newWatch, previewSample, resolveUntil, watchGaps,
  chatPath, chatInDir, parseChat, chatBelongs, localIso, awayRecap, statePath, parseState,
} from "./alwaysfacts.js";

// Puts $1 on the clipboard (ws-agents' COPY, macOS and Linux and Windows).
const COPY = `
if command -v pbcopy >/dev/null 2>&1; then printf %s "$1" | pbcopy
elif command -v wl-copy >/dev/null 2>&1; then printf %s "$1" | wl-copy >/dev/null 2>&1
elif command -v xclip >/dev/null 2>&1; then printf %s "$1" | xclip -selection clipboard >/dev/null 2>&1
elif command -v powershell >/dev/null 2>&1; then HERDR_CLIP=$1 powershell -NoProfile -NonInteractive -Command 'Set-Clipboard -Value $env:HERDR_CLIP'
else exit 1; fi`;

const defsNow = () => (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
const defOf = (id) => defsNow().find((d) => d.id === id) ?? null;
// The presets a workspace offers: its own, then the global ones it doesn't override (ws-agents' rule).
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => x && !x.error && x.name);
}
const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { return null; } };
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
const ASK_WAIT_MS = 15000;
// A time as the person reads it: an ISO time with its own offset shows its own clock (the sample's), a number the Mac's.
const hhmm = (v) => {
  if (typeof v === "string" && /T\d\d:\d\d/.test(v)) return v.slice(11, 16);
  const d = new Date(Number(v));
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
// A time today as 09:10; another day's as "Mon 09:10".
const when = (t) => { const d = new Date(Number(t)), n = new Date(); return d.toDateString() === n.toDateString() ? hhmm(t) : `${DAYS[d.getDay()].slice(0, 3)} ${hhmm(t)}`; };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayAt = (iso) => { const d = new Date(Date.parse(iso)); return Number.isNaN(d.getTime()) ? "" : `${DAYS[new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)} at ${iso.slice(11, 16)}`; };

let asked = 0;
const ask = (fields) => {
  const now = Date.now(), id = `${now}-aw-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ASK_KEY, pushAsk(shared(ASK_KEY), fields, now, id));
  return { id, at: now };
};

export default class Agent extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.nameIn = null;     // setup's boxes, made when setup shows
    this.instrIn = null;
    this.renameIn = null;   // the header's Rename box, while it's open
    this.preset = null;     // setup's preset (its name)
    this.preview = null;    // setup's preview (alwaysfacts previewSample), for what was typed then
    this.previewFor = null;
    this.pending = null;    // { id, at, what }: an ask waiting for its answer
    this.note = null;       // { text, tone }: the last ask's failure, or a word
    this.shownKey = null;
    if (checking()) return;
    cx.timer.every(250, (cx) => this.tick(cx));
  }

  open() { const o = shared(OPEN_KEY); return o && typeof o === "object" ? o : null; }
  showing() { return shared("workspaces.screen")?.screen === "agent"; }

  tick(cx) {
    const o = this.open();
    this.readChat(cx, o);
    // A new agent shown: its boxes and recap reset first, so the visit below is asked once per opening.
    const key = o && this.showing() ? `${o.ws}/${o.agent}/${o.at}` : null;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.note = null;
      this.preview = null;
      if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
      if (o?.agent === "new") this.setupBoxes(o.ws, cx);
      this.about = o?.finding ?? null;   // Discuss from a report or Needs you: the conversation is about that finding
      this.chat = null; this.chatText = null;
      if (this.chatIn) { this.chatIn.release(); this.chatIn = null; }
      for (const d of Object.values(this.drafts ?? {})) d.box.release();
      this.drafts = {}; this.snoozing = null;
      if (o && o.agent !== "new") this.makeChatIn(shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent));
      // While you were away: kept as it was when the screen came up, and the visit moves on (nothing is handled).
      this.away = null; this.awayPage = 0; this.awayFor = null;
      if (key) this.handle.focus();
      cx.notify();
    }
    if (o && o.agent !== "new" && this.showing() && this.awayFor !== `${o.ws}/${o.agent}/${o.at}`) {
      const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
      if (a && switcherHere()) {
        this.awayFor = `${o.ws}/${o.agent}/${o.at}`;
        this.away = a.away && (a.away.news || a.away.counts.open) ? a.away : null;
        ask({ action: "visit", ws: o.ws, agent: o.agent });
      }
    }
    // Opening the report marks what it shows seen (once each; seen is neither handled nor resolved).
    if (o && o.agent !== "new" && this.showing() && !this.pending && switcherHere()) {
      const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
      const unseen = (a?.report?.active ?? []).filter((f) => !f.looked).map((f) => f.id).filter((id) => !(this.seenAsked ??= new Set()).has(`${o.ws}/${o.agent}/${id}`));
      if (unseen.length) { for (const id of unseen) this.seenAsked.add(`${o.ws}/${o.agent}/${id}`); ask({ action: "seen", ws: o.ws, agent: o.agent, findings: unseen }); }
    }
    if (this.pending) {
      const a = (shared(ANSWER_KEY) ?? {})[this.pending.id];
      if (a) {
        const what = this.pending.what, asked = this.pending.for;
        // Read once: taken out of the answers as they are now (others' answers stay).
        const left = { ...(shared(ANSWER_KEY) ?? {}) }; delete left[this.pending.id]; setShared(ANSWER_KEY, left);
        this.pending = null;
        // Its answer belongs to the agent it was asked for: shown elsewhere now, only a create still moves on.
        if (asked !== `${o?.ws}/${o?.agent}` && what !== "create") { cx.notify(); return; }
        if (!a.ok) this.note = { text: a.error || "That didn't work", tone: "blocked" };
        else if (what === "create" && a.agent) setShared(OPEN_KEY, { ws: o?.ws, agent: a.agent, at: Date.now() });
        else if (what === "rename" && this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (what === "removal" && this.form?.kind === "remove") this.form = { ...this.form, files: a.files ?? [] };
        else if (what === "remove") { this.closeForm(); setShared(OPEN_KEY, { ws: o?.ws, agent: "new", at: Date.now() }); }
        else if (what === "form" || what === "approve" || what === "source") this.closeForm();
        if (a.ok && this.queued) { const q = this.queued; this.queued = null; this.pending = { ...ask(q), what: "limit" }; }
        cx.notify();
      } else if (Date.now() - this.pending.at > ASK_WAIT_MS) {
        this.pending = null;
        this.note = { text: switcherHere() ? "No answer from the sidebar: try again" : "Show the sidebar to do this", tone: "blocked" };
        cx.notify();
      }
    }
  }

  setupBoxes(ws, cx) {
    if (this.nameIn) this.nameIn.release();
    if (this.instrIn) this.instrIn.release();
    this.nameIn = InputState.new({ value: "", placeholder: "Release watch" });
    this.instrIn = TextareaState.new({ value: SAMPLE.instruction, rows: 3, placeholder: "What to watch, until when, and when to tell you" });
    // A change after a preview makes it stale: Preview sample again before Create.
    const stale = (_e, cx) => { if (this.preview) { this.preview = null; cx.notify(); } };
    this.nameIn.on("change", stale);
    this.instrIn.on("change", stale);
    this.nameIn.on("submit", (_e, cx) => this.primary(cx));
    this.preset = presetsFor(ws)[0]?.name ?? "claude";
    cx.timer.after(120, () => this.nameIn?.focus());
  }

  send(fields, what, cx) {
    if (this.pending) return;
    if (!switcherHere()) { this.note = { text: "Show the sidebar to do this", tone: "blocked" }; cx.notify(); return; }
    this.note = null;
    this.pending = { ...ask(fields), what, for: `${this.open()?.ws}/${this.open()?.agent}` };
    cx.notify();
  }

  // Setup's one next step: Preview sample, then Create agent once the preview is for what's typed.
  primary(cx) {
    const o = this.open();
    if (!o || o.agent !== "new") return;
    const name = String(this.nameIn?.value() ?? "").trim();
    const instruction = String(this.instrIn?.value() ?? "").trim();
    if (!name) { this.note = { text: "Give it a name first", tone: "blocked" }; this.nameIn?.focus(); cx.notify(); return; }
    const sig = `${name}\n${instruction}\n${this.preset}`;
    if (!this.preview || this.previewFor !== sig) {
      const a = newAgent({ ws: o.ws, name, preset: this.preset, id: "preview", now: Date.now() });
      // Its end from its own words, shown with the Mac's time zone; the sample replays on its own clock.
      const w = newWatch({ instruction, sources: [SAMPLE.id], until: resolveUntil(instruction) });
      let tz = null;
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { /* the engine has no Intl */ }
      this.preview = previewSample(a, w, SAMPLE, { tz });
      this.previewFor = sig;
      this.note = null;
      cx.notify();
      return;
    }
    if (/\buntil\b/i.test(instruction) && !resolveUntil(instruction)) { this.note = { text: "Until when? Say a day and time, such as “until Friday at 17:00”.", tone: "blocked" }; cx.notify(); return; }
    this.send({ action: "create", ws: o.ws, name, preset: this.preset, instruction }, "create", cx);
  }

  render(cx) {
    const t = theme();
    const o = this.open();
    const shell = v_flex().id("always").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      // Escape closes what's open inline: Rename, then a snooze's choices, then a form (Add source, Edit watch, Account,
      // Summaries, the approval panel, a removal's confirmation).
      .when(Boolean(this.renameIn || this.snoozing || this.form), (el) => el.on_action("overlay.close", (_e, cx) => {
        cx.stop_propagation();
        if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (this.snoozing) this.snoozing = null;
        else this.closeForm();
        cx.notify();
      }));
    const def = o ? defOf(o.ws) : null;
    if (!o || !def) return shell.items_center().justify_center().text_color(t.dim).child("Choose an agent in Agents.");
    const page = (...kids) => shell.child(v_flex().id("always-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
      .child(v_flex().w_full().max_w(720).px(32).pt(28).pb(32).children(kids.filter(Boolean))));
    const rule = (id) => div().id(id).h(1).my(18).flex_none().bg(t.border);
    const stop = (_e, cx) => cx.stop_propagation();
    const btn = (id, label, main, go, { off = false, why = null } = {}) => h_flex().id(id).h(30).px(12).flex_none().rounded(6).items_center().justify_center()
      .text_size(12.5).font_medium().border(1).border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
      .when(off, (el) => el.opacity(0.45))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .when(off && Boolean(why), (el) => el.tooltip(why))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); if (!off) go(cx); })
      .child(label);
    const link = (id, label, go) => div().id(id).flex_none().text_size(12.5).text_color(t.accent).underline().cursor_pointer()
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => go(cx)).child(label);
    const noteEl = this.note ? div().id("always-note").mt(10).text_size(12).text_color(this.note.tone === "blocked" ? t.blocked : t.muted).child(this.note.text) : null;
    const busy = Boolean(this.pending);

    if (o.agent === "new") return page(...this.setup(t, def, { rule, btn, busy, noteEl }));

    const store = shared(STORE_KEY);
    const entry = store?.ws?.[o.ws];
    const a = entry?.agents?.find((x) => x.id === o.agent) ?? null;
    if (!a) {
      return page(div().text_size(18).font_semibold().child("That agent isn't here"),
        div().mt(6).text_size(12.5).text_color(t.muted).child(store ? `No always-on agent ${o.agent} in ${def.name}. It may have been removed.` : "Reading…"),
        entry?.corrupt ? div().mt(10).text_size(12.5).text_color(t.blocked).child(`${def.name}'s agents file is damaged (${entry.corrupt}). It's left as it is: nothing reads or writes it.`) : null);
    }
    // a: the store's projection (alwaysfacts projectAgent): its row, its report, where its demo is.
    const demo = a.demo;
    const row = a.row ?? { count: 0, status: "waiting" };
    const stepAt = demo?.at ?? null;
    const nextStep = demo && demo.step != null ? SAMPLE.steps[demo.step + 1] : null;
    const status = row.status === "paused" || row.watch === "paused" ? "Paused" : row.watch === "stopped" ? "Stopped" : row.watch === "expired" ? "Expired" : row.status === "checking" ? "Checking…" : row.status === "attention" ? `${row.count} needs you` : "Waiting";
    // Started (trial or live): its own report, kept even with no source left; in setup, its sample demo.
    const live = a.mode === "trial" || a.mode === "live";
    const next = Math.min(...(a.sources ?? []).map((s) => s.next ?? Infinity));
    const sub = [def.name, a.mode === "live" ? "Live" : a.mode === "trial" ? "Trial" : "Setup",
      live ? (Number.isFinite(next) ? `Next check ${when(next)}` : "No check scheduled") : stepAt ? `Sample demo at ${hhmm(stepAt)}` : "No live source yet",
      live ? `${a.turnsUsed ?? 0} of ${a.dailyTurns} turns today` : null, status].filter(Boolean).join(" · ");

    const header = [
      h_flex().gap(10).items_center()
        .child(this.renameIn
          ? h_flex().id("always-rename").flex_1().h(32).px(8).items_center().rounded(6).border_1().border_color(t.accent).bg(t.background)
            .child(Input.new(this.renameIn).w_full().text_size(16).text_color(t.foreground))
          : div().id("always-name").flex_1().min_w(0).truncate().text_size(20).font_semibold().child(a.name))
        .child(this.renameIn
          ? btn("always-rename-save", "Save", true, (cx) => this.rename(a, cx), { off: busy })
          : link("always-rename-open", "Rename", (cx) => this.openRename(a, cx))),
      div().id("always-sub").mt(4).text_size(12).text_color(t.muted).child(sub),
    ];
    const body = [];
    if (demo?.damaged) {
      body.push(div().id("always-damaged").text_size(12.5).text_color(t.blocked)
        .child(`The demo's saved report is damaged (${demo.damaged}). Nothing reads it or writes over it.`));
      body.push(h_flex().mt(12).child(btn("always-demo-again", "Keep it aside and start the demo again", true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy })));
    } else if (live) {
      body.push(...this.report(t, a, { link, btn }));
    } else if (!demo || demo.step == null || demo.step < 0) {
      body.push(div().text_size(14).font_semibold().child("Try it with the bundled sample"));
      body.push(div().mt(6).text_size(12.5).text_color(t.muted).child("Replays a fictional thread at 09:00, 09:10, 10:00 and 10:30, one check at a time. Nothing is read from your accounts and nothing is sent."));
      body.push(h_flex().mt(14).child(btn("always-demo-start", "Start sample demo", true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy })));
    } else {
      body.push(...this.report(t, a, { link, btn }));
      body.push(h_flex().mt(18).gap(8).items_center()
        .child(nextStep
          ? btn("always-demo-next", `Advance the demo to ${hhmm(nextStep.at)}`, true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "next" }, "demo", cx), { off: busy })
          : btn("always-demo-restart", "Replay the demo from 09:00", false, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy }))
        .child(div().text_size(11.5).text_color(t.dim).child(busy ? "Checking…" : `Demo check ${demo.step + 1} of ${demo.steps} · its own saved report`)));
    }
    const talk = live || (demo && demo.step != null) ? [rule("always-rule-chat"), ...this.conversation(t, a, { btn, link })] : [];
    const awayEls = this.awaySection(t, a, { btn, link });
    if (awayEls.length) body.unshift(...awayEls, rule("always-rule-away"));
    return page(...header, rule("always-rule-1"), ...body, ...talk, rule("always-rule-2"), ...this.controls(t, a, { btn, link, busy }), noteEl);
  }

  // The conversation, read from its private file (never through shared state) every second while it's shown.
  readChat(cx, o) {
    if (!o || o.agent === "new" || !this.showing() || this.chatReading || Date.now() - (this.chatAt ?? 0) < 1000) return;
    const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
    if (!a) return;
    this.chatReading = true;
    const want = `${a.ws}/${a.id}/${a.gen}`;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(chatPath(home(), a)).catch(() => null);
        // Another agent shown meanwhile (a fast switch): this read is dropped, never shown there.
        const now = this.open(), b = now && shared(STORE_KEY)?.ws?.[now.ws]?.agents?.find((x) => x.id === now.agent);
        if (!b || `${b.ws}/${b.id}/${b.gen}` !== want) return;
        this.chatAt = Date.now();
        if (text !== this.chatText) { this.chatText = text; const c = text == null ? null : parseChat(text); this.chat = c && (c.corrupt || chatBelongs(a, c)) ? c : null; this.syncDrafts(); cx.notify(); }
      } finally { this.chatReading = false; }
    });
  }
  // Each draft's box, made when the conversation is read (Herdr makes text states outside render only): a new or
  // changed draft gets a fresh box; one the person is editing keeps its text until they keep or copy it.
  syncDrafts() {
    this.drafts ??= {};
    for (const m of this.chat?.turns ?? []) {
      if (!m.draft) continue;
      const key = `${m.id}@${m.draft.at}`;
      if (this.drafts[m.id]?.key === key) continue;
      this.drafts[m.id]?.box.release();
      this.drafts[m.id] = { key, box: TextareaState.new({ value: m.draft.text, rows: 4 }) };
    }
  }
  // The conversation's box, made when an agent's screen comes up.
  makeChatIn(a) {
    if (this.chatIn) this.chatIn.release();
    this.chatIn = InputState.new({ value: "", placeholder: `Ask ${a?.name ?? "it"}…` });
    this.chatIn.on("submit", (_e, cx) => this.sendChat(cx));
  }
  // A form's boxes, made as it opens (a press): { key: [value, placeholder, rows] }.
  openForm(form, boxes = {}) {
    this.closeForm();
    for (const [k, [value, placeholder, rows]] of Object.entries(boxes)) this.boxes[k] = rows ? TextareaState.new({ value, rows, placeholder }) : InputState.new({ value, placeholder });
    this.form = form;
  }

  // A request for the conversation: a small private file the switcher's store takes in (alwaysrun.js chatTake).
  request(a, fields, cx) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const body = JSON.stringify({ id, at: Date.now(), ...fields });
    cx.spawn(async (cx) => {
      let note = null;
      try { await writeTextFile(`${chatInDir(home(), a)}/${id}.json`, body, null); note = switcherHere() ? null : { text: "Kept: it's answered once the sidebar is back", tone: "muted" }; }
      catch (e) { note = { text: `Couldn't keep that: ${String(e?.message ?? e).slice(0, 120)}`, tone: "blocked" }; }
      // Said only where it was asked: another agent shown meanwhile doesn't get this one's word.
      if (this.open()?.ws === a.ws && this.open()?.agent === a.id) { this.chatAt = 0; this.note = note; }
      cx.notify();
    });
  }
  copy(text, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", COPY, "sh", String(text ?? "")]).catch(() => ({ code: 1 }));
      this.note = r.code === 0 ? { text: "Copied. It stays open until you mark it handled.", tone: "muted" } : { text: "Couldn't copy it", tone: "blocked" };
      cx.notify();
    });
  }

  // The conversation: the turns (the last 30), each draft editable beside its source, and the box.
  conversation(t, a, { btn, link }) {
    const out = [div().id("always-chat").text_size(14).font_semibold().child("Conversation"),
      div().mt(4).mb(8).text_size(12).text_color(t.muted).child("Your assistant sees the report. Drafts stay here until you copy them.")];
    const c = this.chat;
    const findings = Object.fromEntries([...(a.report?.active ?? []), ...(a.report?.tracked ?? []), ...(a.report?.resolved ?? [])].map((f) => [f.id, f]));
    if (c?.corrupt) out.push(div().id("always-chat-bad").text_size(12.5).text_color(t.blocked).child(`The conversation's file is damaged (${c.corrupt}). It's left as it is.`));
    const turns = c?.turns ?? [];
    if (turns.length > 30) out.push(div().id("always-chat-earlier").text_size(11.5).text_color(t.dim).child(`${turns.length - 30} earlier messages are kept and used`));
    turns.slice(-30).forEach((m, i) => {
      const id = `always-turn-${i}`;
      const f = m.finding ? findings[m.finding] : null;
      const el = v_flex().id(id).mt(8).pl(10).border_l(2).border_color(m.role === "me" ? t.accent : m.error ? t.blocked : t.border)
        .child(div().text_size(11).text_color(t.dim).child(`${m.role === "me" ? "You" : a.name} · ${hhmm(m.at)}${f ? ` · about ${f.title}` : ""}`))
        .child(div().mt(2).text_size(12.5).text_color(m.error ? t.blocked : t.foreground).child(m.text))
        // Its sources: only references checked against the saved evidence, each opening where it came from.
        .when(Boolean(m.refs?.length), (x) => x.child(h_flex().mt(4).gap(10).flex_wrap().children(m.refs.map((r, j) => {
          const label = `${r.author} · ${hhmm(r.at)}`;
          const go = r.ref?.url ? (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, url: r.ref.url }, "ref", cx)
            : r.source === SAMPLE.id ? (cx) => this.send({ action: "sample", ws: a.ws, agent: a.id, path: r.ref?.path, line: r.ref?.line }, "sample", cx)
            : (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, source: r.source, path: r.ref?.path, line: r.ref?.line }, "ref", cx);
          return link(`${id}-ref-${j}`, label, go);
        }))))
        // What it couldn't see, dated, from the checks themselves.
        .when(Boolean(m.gaps?.length), (x) => x.children(m.gaps.map((g, j) => div().id(`${id}-gap-${j}`).mt(2).text_size(11.5).text_color(t.blocked).child(`Not covered: ${g.text}`))));
      if (m.draft) {
        const box = this.drafts?.[m.id]?.box;
        if (!box) { out.push(el); return; }
        const typed = String(box.value() ?? "");
        el.child(v_flex().mt(6).p(8).rounded(6).bg(t.raised)
          .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim).child(`Draft reply${m.draft.edited ? " · edited" : ""}${f ? ` · for ${f.title}` : ""}`))
          .child(div().mt(4).h(96).child(Textarea.new(box).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
          .child(h_flex().mt(6).gap(8)
            .child(btn(`${id}-copy`, "Copy", false, (cx) => this.copy(box.value(), cx)))
            .when(typed !== m.draft.text, (x) => x.child(btn(`${id}-save`, "Keep my edit", false, (cx) => this.request(a, { kind: "edit", draft: m.id, text: typed }, cx))))));
      }
      out.push(el);
    });
    const waiting = (c?.pending ?? []).length;
    if (waiting) out.push(div().id("always-chat-wait").mt(8).text_size(12).text_color(t.dim).child(c.running ? `Answering…${waiting > 1 ? ` ${waiting - 1} more kept for after` : ""}` : `${waiting} waiting for an answer`));
    // (made in tick when the screen came up)
    const about = this.about ? findings[this.about] : null;
    out.push(h_flex().id("always-chat-about").mt(10).gap(8).items_center()
      .when(Boolean(about), (x) => x.child(div().text_size(11.5).text_color(t.muted).child(`About: ${about.title}`)).child(link("always-chat-about-x", "×", (cx) => { this.about = null; cx.notify(); }))));
    if (this.chatIn) out.push(h_flex().id("always-chat-box").mt(6).h(34).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .child(Input.new(this.chatIn).w_full().text_size(13).text_color(t.foreground)));
    return out;
  }
  sendChat(cx) {
    const o = this.open();
    const a = shared(STORE_KEY)?.ws?.[o?.ws]?.agents?.find((x) => x.id === o?.agent);
    const text = String(this.chatIn?.value() ?? "").trim();
    if (!a || !text) return;
    this.request(a, { kind: this.about ? "discuss" : "ask", text, finding: this.about ?? undefined }, cx);
    this.chatIn.set_value("");
    cx.notify();
  }

  // Another page of the recap, read from the agent's own file (not shared state) with the same since.
  awayTurn(a, page, cx) {
    const since = this.away?.since ?? null, key = this.awayFor;
    cx.spawn(async (cx) => {
      const text = await readTextFile(statePath(home(), a, { demo: Boolean(a.demoOn) })).catch(() => null);
      if (this.awayFor !== key) return;
      const r = text == null ? null : awayRecap(a, parseState(text), since, { page });
      if (r) { this.away = { ...r, since }; this.awayPage = r.page; cx.notify(); }
    });
  }
  awaySection(t, a, { btn, link }) {
    const r = this.away;
    if (!r) return [];
    const out = [div().id("always-away").text_size(14).font_semibold().child("While you were away"),
      div().mt(4).mb(6).text_size(12).text_color(t.muted).child(`${r.since ? `Since ${when(r.since)}` : "Since you last looked"} · ${r.counts.open} open · ${r.counts.changed} other ${r.counts.changed === 1 ? "change" : "changes"} · ${r.counts.resolved} resolved${r.counts.gaps ? ` · ${r.counts.gaps} not covered` : ""}`)];
    for (const g of r.gaps ?? []) out.push(div().id(`always-away-gap-${g.id}`).mt(2).text_size(12.2).text_color(t.blocked).child(`Not covered: ${g.title}${g.lastOk ? ` since ${when(g.lastOk)}` : ""}. Nothing is known about it for that time.`));
    const words = { open: "Open", changed: "Changed", resolved: "Resolved" };
    r.rows.forEach((x, i) => out.push(h_flex().id(`always-away-${i}`).mt(3).gap(8).items_center().text_size(12.2)
      .child(div().w(70).flex_none().text_size(11).text_color(x.group === "open" ? t.blocked : t.dim).child(words[x.group]))
      .child(div().flex_1().min_w(0).truncate().tooltip(x.reason ?? "").child(x.title))));
    if (r.pages > 1) out.push(h_flex().id("always-away-pages").mt(8).gap(10).items_center()
      .child(div().text_size(11.5).text_color(t.dim).child(`${r.page * 20 + 1}–${Math.min(r.total, r.page * 20 + 20)} of ${r.total}`))
      .when(r.page > 0, (el) => el.child(link("always-away-prev", "Earlier page", (cx) => this.awayTurn(a, r.page - 1, cx))))
      .when(r.page < r.pages - 1, (el) => el.child(link("always-away-next", "Next 20", (cx) => this.awayTurn(a, r.page + 1, cx)))));
    return out;
  }

  // A text box for a form, kept by key while the form is open.
  box(key) { return this.boxes?.[key] ?? null; }
  closeForm(cx) { for (const b of Object.values(this.boxes ?? {})) b.release(); this.boxes = {}; this.form = null; cx?.notify(); }
  val(key) { return String(this.boxes?.[key]?.value() ?? "").trim(); }

  // Sources, the watch, the mode and the agent itself. One next step is the solid button: a source to add, then to
  // approve, then Go live.
  controls(t, a, { btn, link, busy }) {
    const out = [];
    const sec = (id, title) => div().id(id).mt(4).mb(6).text_size(14).font_semibold().child(title);
    const line = (id, text, tone = "muted") => div().id(id).mt(3).text_size(12.2).text_color(t[tone] ?? t.muted).child(text);
    const field = (key, label, _value, _placeholder, rows = 0) => !this.box(key) ? div() : v_flex().id(`always-f-${key}`).mt(8)
      .child(div().mb(4).text_size(11.5).text_color(t.dim).child(label))
      .child(rows ? div().h(20 * rows + 16).child(Textarea.new(this.box(key)).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        : h_flex().h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground)));
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, ...fields }, what, cx);
    const sources = a.sources ?? [];
    const unapproved = sources.find((s) => !s.view.approved);
    const watch = (a.watches ?? [])[0] ?? null;
    const ws0 = (a.watchStates ?? [])[0] ?? null;
    const f = this.form;

    // Sources
    out.push(sec("always-sources", "Sources"));
    if (!sources.length) out.push(line("always-no-source", "None yet. A source is a read-only command you approve: Herdr runs exactly what you approve, in its folder, and nothing before."));
    sources.forEach((s, i) => {
      const id = `always-src-${i}`;
      const state = !s.view.approved ? "Needs your approval" : s.checking ? "Checking…" : s.lastError ? "Warning" : s.waiting ? "Waiting" : s.lastOk ? `Last good check ${when(s.lastOk)}` : "Not checked yet";
      out.push(v_flex().id(id).mt(6).pl(10).border_l(2).border_color(!s.view.approved || (s.lastError && s.gap !== false) ? t.blocked : t.border)
        .child(h_flex().gap(8).items_center().child(div().text_size(12.8).font_medium().child(s.title)).child(div().text_size(11.5).text_color(t.dim).child(state)))
        .when(Boolean(s.lastError), (el) => el.child(line(`${id}-err`, `${s.lastError}${s.lastOk ? ` · Last good check ${when(s.lastOk)}` : ""}`, "blocked")))
        .when(Boolean(s.waiting), (el) => el.child(line(`${id}-wait`, s.waiting)))
        .when(Boolean(s.view.approved && s.next), (el) => el.child(line(`${id}-next`, `Next check ${when(s.next)}`)))
        .child(h_flex().mt(6).gap(10)
          .child(s.view.approved
            ? link(`${id}-show`, "What it runs", (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); })
            : btn(`${id}-show`, "Review and approve", true, (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); }))
          .child(link(`${id}-remove`, "Remove", (cx) => { this.closeForm(); this.form = { kind: "remove-source", source: s.id }; cx.notify(); }))));
      if (f?.kind === "remove-source" && f.source === s.id) {
        out.push(v_flex().id(`${id}-remove-ask`).mt(6).p(10).rounded(8).bg(t.raised)
          .child(line(`${id}-remove-what`, `Remove ${s.title}? Its approval goes, and it leaves its watch; what it found stays in the report.`))
          .child(h_flex().mt(8).gap(8)
            .child(btn(`${id}-remove-go`, "Remove source", true, (cx) => send({ action: "remove-source", source: s.id }, "source", cx), { off: busy }))
            .child(btn(`${id}-remove-close`, "Cancel", false, (cx) => this.closeForm(cx)))));
      }
      if (f?.kind === "approve" && f.source === s.id) {
        const v = s.view;
        const row = (k, val) => h_flex().mt(4).gap(10).items_start().child(div().w(96).flex_none().text_size(11.5).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).text_size(12).font_family("JetBrains Mono").child(val));
        out.push(v_flex().id(`${id}-approve`).mt(8).p(12).rounded(8).bg(t.raised)
          .child(div().text_size(12.5).font_medium().child(v.approved ? "Approved exactly as below" : "Herdr will run exactly this, read-only, only after you approve it"))
          .child(row("Command", v.command)).child(row("Folder", v.folder)).child(row("Scope", v.scope)).child(row("Script", v.script))
          .child(row("Secrets", v.secrets.length ? v.secrets.join(", ") : "None")).child(row("Links to", [...v.origins, ...v.folders.map((x) => `${x}/…`)].join(", ") || "Nothing: its items can't link"))
          .child(row("Page", `${v.limit} items, 64 KiB at most, one minute`))
          .child(div().mt(8).text_size(11.5).text_color(t.dim).child("A change to the command, folder, scope, script or secrets needs a fresh approval. A secret renamed in Secrets is followed."))
          .child(h_flex().mt(10).gap(8)
            .when(!v.approved, (el) => el.child(btn(`${id}-approve-go`, "Approve exactly this", true, (cx) => { send({ action: "approve", source: s.id, identity: this.identityOf(s) }, "approve", cx); }, { off: busy })))
            .child(btn(`${id}-approve-close`, "Close", false, (cx) => this.closeForm(cx)))));
      }
    });
    if (f?.kind === "source") {
      out.push(v_flex().id("always-add").mt(8).p(12).rounded(8).bg(t.raised)
        .child(div().text_size(12.5).font_medium().child("New source (read-only, approved before it runs)"))
        .child(field("sid", "Id", "", ""))
        .child(field("stitle", "Name", "", ""))
        .child(field("scmd", "Command (sh -c, its JSON page on stdout)", "", ""))
        .child(field("sfolder", "Folder", "", "~/work/acme/watch"))
        .child(field("sscope", "Scope (what it reads, handed to it as $HERDR_ALWAYS_SCOPE)", "", ""))
        .child(field("ssecrets", "Secrets (VAR=secret-name, by name only)", "", ""))
        .child(field("sorigins", "Link origins (https://host)", "", ""))
        .child(field("sfolders", "Link folders (relative to its folder)", "", "notes"))
        .child(h_flex().mt(10).gap(8)
          .child(btn("always-add-go", "Add source", true, (cx) => send({ action: "add-source", source: { id: this.val("sid"), title: this.val("stitle"), command: this.val("scmd"), folder: this.val("sfolder"), scope: this.val("sscope"), secrets: this.val("ssecrets"), origins: this.val("sorigins"), folders: this.val("sfolders") } }, "form", cx), { off: busy }))
          .child(btn("always-add-close", "Cancel", false, (cx) => this.closeForm(cx)))));
    } else {
      out.push(h_flex().mt(10).gap(8).items_center()
        .child(btn("always-add-open", "Add source", !sources.length, (cx) => { this.openForm({ kind: "source" }, { sid: ["", "demo-thread"], stitle: ["", "Demo thread"], scmd: ["", "node read-thread.mjs"], sfolder: ["", "~/work/acme/watch"], sscope: ["", "thread demo-7"], ssecrets: ["", "DEMO_TOKEN=demo-read"], sorigins: ["", "https://example.org"], sfolders: ["", "."] }); cx.notify(); }))
        .when(sources.length > 0, (el) => el.child(btn("always-check-now", "Check now", false, (cx) => send({ action: "check-now" }, "check", cx), { off: busy || a.paused || !(a.watchStates ?? []).some((w) => w.state === "active") || !sources.some((s) => s.view.approved) || (a.mode !== "trial" && a.mode !== "live"), why: a.paused ? "It's paused: resume it first" : !(a.watchStates ?? []).some((w) => w.state === "active") ? "Its watch is paused, stopped or expired: nothing is checked" : a.mode !== "trial" && a.mode !== "live" ? "Start its trial first: nothing is checked in setup" : "Approve a source first" }))));
    }

    // The watch
    if (watch) {
      out.push(div().h(14));
      out.push(sec("always-watch", "Watch"));
      const stateWords = { active: "Active", paused: "Paused", stopped: "Stopped", expired: "Expired: it starts nothing more" }[ws0?.state] ?? "Active";
      out.push(line("always-watch-text", watch.instruction, "foreground"));
      out.push(line("always-watch-when", `${stateWords} · ${watch.hours?.days === "weekdays" ? "Weekdays" : "Every day"} ${watch.hours?.from}–${watch.hours?.to}, every ${watch.cadence} minutes · Ends ${watch.until ? dayAt(watch.until) : "when you stop it"} · Alerts ${ws0?.dueWithin ?? 120} minutes before a promise is due`));
      if (f?.kind === "watch") {
        const until = this.val("winstr") ? resolveUntil(this.val("winstr")) : null;
        const gaps = watchGaps({ instruction: this.val("winstr"), sources: (watch.sources ?? []).filter((x) => x !== SAMPLE.id).length ? watch.sources : sources.map((s) => s.id), until });
        const rulePreview = this.rulePreview;
        out.push(v_flex().id("always-watch-edit").mt(8).p(12).rounded(8).bg(t.raised)
          .child(field("winstr", "Watch instructions", watch.instruction, "", 3))
          .child(line("always-watch-ends", until ? `Ends ${dayAt(until)} (${until.slice(19)})` : gaps.includes("cutoff") ? "Until when? Say a day and time, such as “until Friday at 17:00”." : `Ends ${watch.until ? dayAt(watch.until) : "when you stop it"}`, gaps.includes("cutoff") ? "blocked" : "muted"))
          .when(gaps.includes("source"), (el) => el.child(line("always-watch-nosource", "Which source? Add one above first.", "blocked")))
          .child(field("whfrom", "Active from (HH:MM)", "", ""))
          .child(field("whto", "Active until (HH:MM)", "", ""))
          .child(field("whdays", "Days (weekdays or every)", "", ""))
          .child(line("always-watch-tz", `Hours and the end are this Mac's local time${tzName() ? ` (${tzName()})` : ""}.`))
          .child(field("wcad", "Every how many minutes", String(watch.cadence), "10"))
          .child(field("wdue", "Alert how many minutes before a promise is due", String(ws0?.dueWithin ?? 120), "120"))
          .child(field("wturns", "Automatic turns a day, at most", String(a.dailyTurns), "20"))
          .when(Boolean(rulePreview), (el) => el.child(line("always-watch-pv", rulePreview.alerts.length ? `On the sample: ${rulePreview.alerts.map((x) => `${hhmm(x.at)} ${x.title}`).join(" · ")}` : "On the sample: no alert")))
          .child(h_flex().mt(10).gap(8)
            .child(btn("always-watch-pvgo", "Preview on the sample", false, (cx) => { this.rulePreview = previewSample(a, { ...watch, alert: { dueWithin: Number(this.val("wdue")) || 120 } }, SAMPLE); cx.notify(); }))
            .child(btn("always-watch-save", "Save", true, (cx) => {
              send({ action: "edit-watch", watch: watch.id, instruction: this.val("winstr"), ...(until ? { until } : {}), cadence: Number(this.val("wcad")), dueWithin: Number(this.val("wdue")),
                hours: { from: this.val("whfrom"), to: this.val("whto"), days: this.val("whdays") === "every" ? "every" : "weekdays" } }, "form", cx);
              if (Number(this.val("wturns")) !== a.dailyTurns) this.queued = { action: "limit", ws: a.ws, agent: a.id, dailyTurns: Number(this.val("wturns")) };
            }, { off: busy || gaps.includes("cutoff"), why: "Say until when first" }))
            .child(btn("always-watch-close", "Cancel", false, (cx) => this.closeForm(cx)))));
      } else {
        out.push(h_flex().mt(10).gap(8)
          .child(btn("always-watch-editgo", "Edit", false, (cx) => { this.rulePreview = null; this.openForm({ kind: "watch" }, { winstr: [watch.instruction, "", 3], whfrom: [watch.hours?.from ?? "09:00", "09:00"], whto: [watch.hours?.to ?? "18:00", "18:00"], whdays: [watch.hours?.days ?? "weekdays", "weekdays"], wcad: [String(watch.cadence), "10"], wdue: [String(ws0?.dueWithin ?? 120), "120"], wturns: [String(a.dailyTurns), "20"] }); cx.notify(); }))
          .child(ws0?.state === "paused"
            ? btn("always-watch-resume", "Resume", false, (cx) => send({ action: "watch", watch: watch.id, state: "active" }, "watch", cx), { off: busy })
            : btn("always-watch-pause", "Pause", false, (cx) => send({ action: "watch", watch: watch.id, state: "paused" }, "watch", cx), { off: busy || ws0?.state !== "active" }))
          .child(btn("always-watch-stop", "Stop", false, (cx) => send({ action: "watch", watch: watch.id, state: "stopped" }, "watch", cx), { off: busy || ws0?.state === "stopped", why: "Stopped: its reports stay" })));
      }
    }

    // Its account: shown, and what the reviews and answers run on (never another one in its place).
    out.push(div().h(14));
    out.push(sec("always-account", "Account"));
    const presetAcct = (presetsFor(a.ws).find((p) => p.name === a.preset) ?? {}).account ?? null;
    out.push(line("always-account-text", `${a.preset} reviews the evidence and answers you on ${a.account ? `account ${a.account}` : presetAcct ? `account ${presetAcct} (its preset's)` : "the default account in Settings > Accounts"}. If that account is missing or signed out, nothing runs on another.`));
    if (f?.kind === "account") {
      out.push(v_flex().id("always-account-edit").mt(8).p(12).rounded(8).bg(t.raised)
        .child(field("acct", "Account id (main, 2, …; empty for the preset's)", "", ""))
        .child(h_flex().mt(10).gap(8)
          .child(btn("always-account-save", "Use this account", true, (cx) => send({ action: "account", account: this.val("acct") }, "form", cx), { off: busy }))
          .child(btn("always-account-close", "Cancel", false, (cx) => this.closeForm(cx)))));
    } else {
      out.push(h_flex().mt(8).child(link("always-account-change", "Change account", (cx) => { this.openForm({ kind: "account" }, { acct: [a.account ?? "", "main"] }); cx.notify(); })));
    }

    // Notices and summaries
    out.push(div().h(14));
    out.push(sec("always-notices", "Notices"));
    const al = a.alerts ?? { desktop: true, preview: false }, sm = a.summaries ?? {};
    out.push(line("always-notices-text", `${al.desktop ? "A desktop notice for each change, during its hours" : "No desktop notices: the report and Needs you still show everything"} · ${al.preview ? "Its preview shows the item's title" : "Its preview hides message text"} · Summaries: ${[sm.morning ? `morning ${sm.morning}` : null, sm.evening ? `evening ${sm.evening}` : null].filter(Boolean).join(", ") || "none"}`));
    if (f?.kind === "summaries") {
      out.push(v_flex().id("always-summaries-edit").mt(8).p(12).rounded(8).bg(t.raised)
        .child(field("smorning", "Morning summary at (HH:MM, empty for none)", "", ""))
        .child(field("sevening", "Evening summary at (HH:MM, empty for none)", "", ""))
        .child(h_flex().mt(10).gap(8)
          .child(btn("always-summaries-save", "Save", true, (cx) => send({ action: "summaries", morning: this.val("smorning"), evening: this.val("sevening") }, "form", cx), { off: busy }))
          .child(btn("always-summaries-close", "Cancel", false, (cx) => this.closeForm(cx)))));
    } else {
      out.push(h_flex().mt(8).gap(14)
        .child(link("always-desktop", al.desktop ? "Turn desktop notices off" : "Turn desktop notices on", (cx) => send({ action: "alerts", desktop: !al.desktop, preview: al.preview }, "alerts", cx)))
        .child(link("always-preview", al.preview ? "Hide titles in previews" : "Show titles in previews", (cx) => send({ action: "alerts", desktop: al.desktop, preview: !al.preview }, "alerts", cx)))
        .child(link("always-summaries", "Summaries…", (cx) => { this.openForm({ kind: "summaries" }, { smorning: [sm.morning ?? "", "09:00"], sevening: [sm.evening ?? "", "17:30"] }); cx.notify(); })));
    }

    // Trial and Live
    out.push(div().h(14));
    const setup = a.mode !== "trial" && a.mode !== "live";
    out.push(sec("always-mode", a.mode === "live" ? "Live" : a.mode === "trial" ? "Trial" : "Setup"));
    const prog = (() => { const p = presetsFor(a.ws).find((x) => x.name === a.preset); const w = String(p?.command ?? a.preset).split(/\s+/); const i = w.indexOf("--model"); return { model: i >= 0 ? w[i + 1] : null }; })();
    const who = `${a.preset}${prog.model ? ` (${prog.model})` : ""} on ${a.account ? `account ${a.account}` : "its preset's account, else the default"}`;
    const approvedN = sources.filter((s) => s.view.approved).length;
    const needsEnd = (a.watches ?? []).some((w) => !w.until && /\buntil\b/i.test(String(w.instruction ?? "")) && !resolveUntil(w.instruction));
    const startWhy = !approvedN ? "Approve a source first" : needsEnd ? "Say until when first (Edit the watch)" : null;
    out.push(line("always-mode-text", a.mode === "live"
      ? "Alerts go to Needs you and the bell. Back to Trial keeps every report."
      : a.mode === "trial"
        ? "Checks run and the report shows what would alert, go to the recap or stay quiet. Nothing reaches Needs you or a notice. Going live keeps this report and replays none of it."
        : `Nothing is checked yet. Start trial checks ${approvedN ? `${approvedN} approved source${approvedN === 1 ? "" : "s"}` : "its approved sources"} on schedule, reviewed by ${who}; what it finds stays in its report.`));
    out.push(h_flex().mt(10).gap(8)
      .child(a.mode === "live"
        ? btn("always-trial", "Back to Trial", false, (cx) => send({ action: "mode", mode: "trial" }, "mode", cx), { off: busy })
        : setup
          ? btn("always-start", "Start trial", !startWhy, (cx) => send({ action: "mode", mode: "trial" }, "mode", cx), { off: busy || Boolean(startWhy), why: startWhy })
          : btn("always-live", "Go live", !unapproved, (cx) => send({ action: "mode", mode: "live" }, "mode", cx), { off: busy || !approvedN, why: "Approve a source first" })));

    // The agent
    out.push(div().h(14));
    if (f?.kind === "remove") {
      const files = f.files ?? null;
      out.push(v_flex().id("always-remove").p(12).rounded(8).bg(t.raised)
        .child(div().text_size(12.5).font_medium().child(`Remove ${a.name}?`))
        .child(line("always-remove-what", files == null ? "Reading what it would delete…" : files.length ? `It deletes its local history: ${files.length} file${files.length === 1 ? "" : "s"} (${files.slice(0, 6).join(", ")}${files.length > 6 ? ", …" : ""}). Its name can be used again; nothing of this one comes back.` : "It has no local history yet. Its name can be used again."))
        .child(h_flex().mt(10).gap(8)
          .child(btn("always-remove-go", "Remove agent", true, (cx) => send({ action: "remove", files }, "remove", cx), { off: busy || files == null }))
          .child(btn("always-remove-close", "Cancel", false, (cx) => this.closeForm(cx)))));
    } else {
      out.push(h_flex().gap(14)
        .child(link("always-pause-agent", a.paused ? "Resume this agent" : "Pause this agent", (cx) => send({ action: "pause", paused: !a.paused }, "pause", cx)))
        .child(link("always-remove-open", "Remove agent…", (cx) => { this.closeForm(); this.form = { kind: "remove", files: null }; send({ action: "removal" }, "removal", cx); cx.notify(); })));
    }
    return out;
  }

  // The identity Approve is for: what's shown (approvalView's words, the script's hash) as the store will compute it.
  identityOf(s) { return s.view.identity; }

  setup(t, def, { rule, btn, busy, noteEl }) {
    const presets = presetsFor(def.id);
    const names = presets.length ? presets.map((p) => p.name) : ["claude"];
    if (!names.includes(this.preset)) this.preset = names[0];
    const label = (id, text) => div().id(id).mt(14).mb(6).text_size(12).text_color(t.muted).child(text);
    const chip = (name) => h_flex().id(`always-preset-${name}`).h(26).px(10).flex_none().items_center().rounded(13).border_1()
      .border_color(this.preset === name ? t.accent : t.input).bg(this.preset === name ? t.selected : t.background)
      .text_size(12).text_color(this.preset === name ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.preset = name; this.preview = null; cx.notify(); }).child(name);
    const p = this.preview;
    const out = [
      div().text_size(20).font_semibold().child("New always-on agent"),
      div().mt(4).text_size(12).text_color(t.muted).child(`${def.name} · Preview with sample data only`),
      rule("always-rule-setup"),
      label("always-name-label", "Name"),
      h_flex().id("always-name-box").h(32).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
        .child(this.nameIn ? Input.new(this.nameIn).w_full().text_size(13).text_color(t.foreground) : null),
      label("always-instr-label", "Watch instructions"),
      div().h(72).child(this.instrIn ? Textarea.new(this.instrIn).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground) : null),
      label("always-preset-label", "Preset"),
      h_flex().gap(6).flex_wrap().children(names.slice(0, 12).map(chip)),
      div().mt(12).text_size(12.5).text_color(t.foreground).child(`${this.preset} · ${(presets.find((x) => x.name === this.preset) ?? {}).account ? `Account ${(presets.find((x) => x.name === this.preset) ?? {}).account}` : "Default account"} · Bundled sample`),
    ];
    if (p) {
      const line = (id, k, v) => h_flex().id(id).mt(6).gap(10).items_start().child(div().w(84).flex_none().text_size(12).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).text_size(12.5).child(v));
      const h = p.timing.hours;
      out.push(rule("always-rule-preview"),
        div().text_size(14).font_semibold().child("Preview"),
        line("always-pv-scope", "Scope", p.scope),
        line("always-pv-timing", "Timing", `${h.days === "weekdays" ? "Weekdays" : "Every day"} ${h.from}–${h.to}, every ${p.timing.cadence} minutes${p.timing.tz ? ` · ${p.timing.tz}` : ""}`),
        line("always-pv-expiry", "Ends", p.expiry ? `${dayAt(p.expiry)} (${p.timing.tz ?? "this Mac's time"}, ${p.expiry.slice(19)})` : /\buntil\b/i.test(String(this.instrIn?.value() ?? "")) ? "Until when? Its words name no day and time it can resolve" : "When you stop it"),
        line("always-pv-clock", "Sample", "The sample replays its own Monday, 09:00 to 10:30: its times aren't your watch's."),
        line("always-pv-sends", "Sends", "Nothing. The preview schedules no check and saves nothing."),
        div().mt(12).text_size(12).text_color(t.dim).child("Example alerts"),
        ...p.alerts.map((al, i) => v_flex().id(`always-pv-alert-${i}`).mt(6).pl(10).border_l(2).border_color(t.blocked)
          .child(div().text_size(12.5).font_medium().child(`${hhmm(al.at)} · ${al.title}`))
          .child(div().text_size(12).text_color(t.muted).child(`${al.reason} Next: ${al.next}`))),
        div().mt(10).text_size(12).text_color(t.dim).child(`For the recap: ${p.recap.map((r) => r.title).join(", ") || "nothing"} · Quiet: ${p.quiet.length}`));
    }
    const ready = p && this.previewFor === `${String(this.nameIn?.value() ?? "").trim()}\n${String(this.instrIn?.value() ?? "").trim()}\n${this.preset}`;
    out.push(h_flex().mt(18).child(btn("always-primary", ready ? (busy ? "Creating…" : "Create agent") : "Preview sample", true, (cx) => this.primary(cx), { off: busy })));
    out.push(noteEl);
    return out;
  }

  // The report, one column: what needs you (reason, link, next step), what's tracked, what was resolved.
  report(t, a, { link, btn = null }) {
    const rep = a.report ?? { active: [], tracked: [], resolved: [] };
    const out = [];
    const refLink = (id, ref, at, src = null) => {
      const label = `${SAMPLE.title} · ${hhmm(at)}`;
      if (ref?.url) return link(id, `${ref.url.replace(/^https:\/\//, "").slice(0, 48)} · ${hhmm(at)}`, (cx) => this.send({ action: "open-ref", url: ref.url, ws: a.ws, agent: a.id }, "ref", cx));
      if (!ref?.path) return div().id(id).text_size(12.5).text_color(t.dim).child(label);
      if (src && src !== SAMPLE.id) return link(id, `${ref.path}${ref.line ? `:${ref.line}` : ""} · ${hhmm(at)}`, (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, source: src, path: ref.path, line: ref.line }, "ref", cx));
      return link(id, label, (cx) => this.send({ action: "sample", ws: a.ws, agent: a.id, path: ref.path, line: ref.line }, "sample", cx));
    };
    // Coverage first: a source never checked, or failing, is a gap, and "nothing needs you" is said only when every
    // source has a good check behind it (a missing answer isn't an unavailable source).
    const srcs = a.sources ?? [];
    const unchecked = srcs.filter((s) => !s.lastOk && !s.lastError);
    // A failure while the agent is paused or no watch on the source is active isn't a gap (nothing is being read),
    // but it isn't coverage either: said plainly, in muted.
    const failing = srcs.filter((s) => (s.lastError && s.gap !== false) || !s.view?.approved);
    const idle = srcs.filter((s) => s.lastError && s.gap === false && s.view?.approved);
    failing.forEach((s, i) => out.push(div().id(`always-gap-${i}`).mb(4).text_size(12.5).text_color(t.blocked)
      .child(!s.view?.approved ? `${s.title} isn't approved: nothing from it is known` : `Coverage gap: ${s.title} ${s.lastOk ? `since its last good check, ${when(s.lastOk)}` : "has never been read"}. ${s.lastError}`)));
    idle.forEach((s, i) => out.push(div().id(`always-idle-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: its last read failed, and nothing is read ${a.paused ? "while the agent is paused" : "until a watch on it is active"}`)));
    unchecked.filter((s) => s.view?.approved).forEach((s, i) => out.push(div().id(`always-unchecked-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: not checked yet`)));
    const covered = srcs.length === 0 || (!failing.length && !unchecked.length && !idle.length);
    if (!rep.active.length && covered) out.push(div().id("always-none").text_size(12.5).text_color(t.muted).child("Nothing needs you right now."));
    if (!rep.active.length && !covered && srcs.length) out.push(div().id("always-none-partial").mt(4).text_size(12.5).text_color(t.muted).child("Nothing needs you from what could be read."));
    rep.active.forEach((f, i) => {
      out.push(v_flex().id(`always-active-${i}`).mb(16)
        .when(Boolean(f.trial), (el) => el.child(div().mb(2).text_size(11).text_color(t.dim).child("WOULD ALERT · TRIAL")))
        .child(div().text_size(14).font_semibold().child(f.title))
        .child(div().mt(6).text_size(12.5).child(f.reason))
        .child(div().mt(2).text_size(12.5).text_color(t.muted).child(`Next: ${f.next}`))
        .child(h_flex().mt(6).child(refLink(`always-active-${i}-ref`, f.ref, f.refAt, f.source)))
        .when(Boolean(btn), (el) => el.child(this.actions(t, a, f, `always-active-${i}`, { btn }))));
    });
    rep.tracked.forEach((f, i) => out.push(h_flex().id(`always-tracked-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Tracked: ${f.title}${f.due ? ` · due ${hhmm(f.due)}` : ""}${f.handled ? " · handled" : f.snoozed && Date.parse(f.snoozed.until) > Date.now() ? ` · snoozed until ${when(Date.parse(f.snoozed.until))}` : ""} ·`))
      .child(refLink(`always-tracked-${i}-ref`, f.firstRef, f.firstAt, f.source))));
    rep.resolved.forEach((f, i) => out.push(h_flex().id(`always-resolved-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Resolved at ${hhmm(f.refAt)}: ${f.title} ·`))
      .child(refLink(`always-resolved-${i}-ref`, f.ref, f.refAt, f.source))));
    const more = ["active", "tracked", "resolved"].map((k) => (rep.counts?.[k] ?? 0) - rep[k].length).reduce((x, y) => x + y, 0);
    if (more > 0) out.push(div().id("always-more").mt(6).text_size(11.5).text_color(t.dim).child(`${more} more not shown`));
    return out;
  }

  // Discuss, Draft reply, Snooze, Handled: nothing is sent, no source or ledger changes.
  actions(t, a, f, id, { btn }) {
    const busy = Boolean(this.pending);
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, finding: f.id, ...fields }, what, cx);
    const at = (h) => Date.now() + h * 3600e3; // a full hour or three from now, never rounded down
    const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); };
    const row = h_flex().mt(10).gap(6).items_center()
      .child(btn(`${id}-discuss`, "Discuss", true, (cx) => { this.about = f.id; this.chatIn?.focus(); cx.notify(); }))
      .child(btn(`${id}-draft`, "Draft reply", false, (cx) => this.request(a, { kind: "draft", finding: f.id, text: `Draft a reply for: ${f.title}` }, cx)))
      .child(btn(`${id}-snooze`, this.snoozing === f.id ? "Snooze until…" : "Snooze", false, (cx) => { this.snoozing = this.snoozing === f.id ? null : f.id; cx.notify(); }))
      .child(btn(`${id}-handled`, "Handled", false, (cx) => send({ action: "handled" }, "handled", cx), { off: busy }));
    if (this.snoozing !== f.id) return row;
    const choice = (k, label, t2) => btn(`${id}-snooze-${k}`, label, false, (cx) => { this.snoozing = null; send({ action: "snooze", until: localIso(t2), rev: f.updated }, "snooze", cx); }, { off: busy });
    return v_flex().child(row).child(h_flex().mt(6).gap(6).child(choice("1h", "1 hour", at(1))).child(choice("3h", "3 hours", at(3))).child(choice("tm", "Tomorrow 09:00", tomorrow())));
  }

  openRename(a, cx) {
    if (this.renameIn) this.renameIn.release();
    this.renameIn = InputState.new({ value: a.name, placeholder: "Name" });
    this.renameIn.on("submit", (_e, cx) => this.rename(a, cx));
    this.renameIn.focus();
    cx.notify();
  }
  rename(a, cx) {
    const name = String(this.renameIn?.value() ?? "").trim();
    if (!name) { this.note = { text: "A name can't be empty", tone: "blocked" }; cx.notify(); return; }
    if (name === a.name) { this.renameIn.release(); this.renameIn = null; cx.notify(); return; }
    this.send({ action: "rename", ws: a.ws, agent: a.id, name }, "rename", cx);
  }
}
