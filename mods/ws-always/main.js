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
import { shared, setShared, theme, checking } from "herdr";
import {
  SAMPLE, STORE_KEY, ASK_KEY, ANSWER_KEY, OPEN_KEY, pushAsk, newAgent, newWatch, previewSample, resolveUntil, watchGaps,
} from "./alwaysfacts.js";

const defsNow = () => (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
const defOf = (id) => defsNow().find((d) => d.id === id) ?? null;
// The presets a workspace offers: its own, then the global ones it doesn't override (ws-agents' rule).
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => x && !x.error && x.name);
}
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
    const key = o && this.showing() ? `${o.ws}/${o.agent}/${o.at}` : null;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.note = null;
      this.preview = null;
      if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
      if (o?.agent === "new") this.setupBoxes(o.ws, cx);
      if (key) this.handle.focus();
      cx.notify();
    }
    if (this.pending) {
      const a = (shared(ANSWER_KEY) ?? {})[this.pending.id];
      if (a) {
        const what = this.pending.what;
        this.pending = null;
        if (!a.ok) this.note = { text: a.error || "That didn't work", tone: "blocked" };
        else if (what === "create" && a.agent) setShared(OPEN_KEY, { ws: o?.ws, agent: a.agent, at: Date.now() });
        else if (what === "rename" && this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (what === "removal" && this.form?.kind === "remove") this.form = { ...this.form, files: a.files ?? [] };
        else if (what === "remove") { this.closeForm(); setShared(OPEN_KEY, { ws: o?.ws, agent: "new", at: Date.now() }); }
        else if (what === "form" || what === "approve") this.closeForm();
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
    this.pending = { ...ask(fields), what };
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
      const w = newWatch({ instruction, sources: [SAMPLE.id], until: SAMPLE.until });
      let tz = null;
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { /* the engine has no Intl */ }
      this.preview = previewSample(a, w, SAMPLE, { tz });
      this.previewFor = sig;
      this.note = null;
      cx.notify();
      return;
    }
    this.send({ action: "create", ws: o.ws, name, preset: this.preset, instruction, until: SAMPLE.until }, "create", cx);
  }

  render(cx) {
    const t = theme();
    const o = this.open();
    const shell = v_flex().id("always").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      .when(Boolean(this.renameIn), (el) => el.on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); this.renameIn?.release(); this.renameIn = null; cx.notify(); }));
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
    const live = (a.sources ?? []).length > 0;
    const next = Math.min(...(a.sources ?? []).map((s) => s.next ?? Infinity));
    const sub = [def.name, a.mode === "live" ? "Live" : "Trial",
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
      body.push(...this.report(t, a, { link }));
    } else if (!demo || demo.step == null) {
      body.push(div().text_size(14).font_semibold().child("Try it with the bundled sample"));
      body.push(div().mt(6).text_size(12.5).text_color(t.muted).child("Replays a fictional thread at 09:00, 09:10, 10:00 and 10:30, one check at a time. Nothing is read from your accounts and nothing is sent."));
      body.push(h_flex().mt(14).child(btn("always-demo-start", "Start sample demo", true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy })));
    } else {
      body.push(...this.report(t, a, { link }));
      body.push(h_flex().mt(18).gap(8).items_center()
        .child(nextStep
          ? btn("always-demo-next", `Advance the demo to ${hhmm(nextStep.at)}`, true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "next" }, "demo", cx), { off: busy })
          : btn("always-demo-restart", "Replay the demo from 09:00", false, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy }))
        .child(div().text_size(11.5).text_color(t.dim).child(busy ? "Checking…" : `Demo check ${demo.step + 1} of ${demo.steps} · its own saved report`)));
    }
    return page(...header, rule("always-rule-1"), ...body, rule("always-rule-2"), ...this.controls(t, a, { btn, link, busy }), noteEl);
  }

  // A text box for a form, kept by key while the form is open.
  box(key, value = "", placeholder = "", rows = 0) {
    this.boxes ??= {};
    if (!this.boxes[key]) this.boxes[key] = rows ? TextareaState.new({ value, rows, placeholder }) : InputState.new({ value, placeholder });
    return this.boxes[key];
  }
  closeForm(cx) { for (const b of Object.values(this.boxes ?? {})) b.release(); this.boxes = {}; this.form = null; cx?.notify(); }
  val(key) { return String(this.boxes?.[key]?.value() ?? "").trim(); }

  // Sources, the watch, the mode and the agent itself. One next step is the solid button: a source to add, then to
  // approve, then Go live.
  controls(t, a, { btn, link, busy }) {
    const out = [];
    const sec = (id, title) => div().id(id).mt(4).mb(6).text_size(14).font_semibold().child(title);
    const line = (id, text, tone = "muted") => div().id(id).mt(3).text_size(12.2).text_color(t[tone] ?? t.muted).child(text);
    const field = (key, label, value, placeholder, rows = 0) => v_flex().id(`always-f-${key}`).mt(8)
      .child(div().mb(4).text_size(11.5).text_color(t.dim).child(label))
      .child(rows ? div().h(20 * rows + 16).child(Textarea.new(this.box(key, value, placeholder, rows)).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        : h_flex().h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box(key, value, placeholder)).w_full().text_size(12.5).text_color(t.foreground)));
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
      out.push(v_flex().id(id).mt(6).pl(10).border_l(2).border_color(!s.view.approved || s.lastError ? t.blocked : t.border)
        .child(h_flex().gap(8).items_center().child(div().text_size(12.8).font_medium().child(s.title)).child(div().text_size(11.5).text_color(t.dim).child(state)))
        .when(Boolean(s.lastError), (el) => el.child(line(`${id}-err`, `${s.lastError}${s.lastOk ? ` · Last good check ${when(s.lastOk)}` : ""}`, "blocked")))
        .when(Boolean(s.waiting), (el) => el.child(line(`${id}-wait`, s.waiting)))
        .when(Boolean(s.view.approved && s.next), (el) => el.child(line(`${id}-next`, `Next check ${when(s.next)}`)))
        .child(h_flex().mt(6).gap(10)
          .child(s.view.approved
            ? link(`${id}-show`, "What it runs", (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); })
            : btn(`${id}-show`, "Review and approve", true, (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); }))
          .child(link(`${id}-remove`, "Remove", (cx) => send({ action: "remove-source", source: s.id }, "source", cx)))));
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
        .child(field("sid", "Id", "", "slack-roy"))
        .child(field("stitle", "Name", "", "Roy's thread"))
        .child(field("scmd", "Command (sh -c, its JSON page on stdout)", "", "./read-slack.mjs"))
        .child(field("sfolder", "Folder", "", "~/work/acme/watch"))
        .child(field("sscope", "Scope (what it reads, handed to it as $HERDR_ALWAYS_SCOPE)", "", "channel C0123ABC"))
        .child(field("ssecrets", "Secrets (VAR=secret-name, by name only)", "", "SLACK_TOKEN=slack-read"))
        .child(field("sorigins", "Link origins (https://host)", "", "https://example.slack.com"))
        .child(field("sfolders", "Link folders (relative to its folder)", "", "notes"))
        .child(h_flex().mt(10).gap(8)
          .child(btn("always-add-go", "Add source", true, (cx) => send({ action: "add-source", source: { id: this.val("sid"), title: this.val("stitle"), command: this.val("scmd"), folder: this.val("sfolder"), scope: this.val("sscope"), secrets: this.val("ssecrets"), origins: this.val("sorigins"), folders: this.val("sfolders") } }, "form", cx), { off: busy }))
          .child(btn("always-add-close", "Cancel", false, (cx) => this.closeForm(cx)))));
    } else {
      out.push(h_flex().mt(10).gap(8).items_center()
        .child(btn("always-add-open", "Add source", !sources.length, (cx) => { this.closeForm(); this.form = { kind: "source" }; cx.notify(); }))
        .when(sources.length > 0, (el) => el.child(btn("always-check-now", "Check now", false, (cx) => send({ action: "check-now" }, "check", cx), { off: busy || !sources.some((s) => s.view.approved), why: "Approve a source first" }))));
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
          .child(field("wcad", "Every how many minutes", String(watch.cadence), "10"))
          .child(field("wdue", "Alert how many minutes before a promise is due", String(ws0?.dueWithin ?? 120), "120"))
          .child(field("wturns", "Automatic turns a day, at most", String(a.dailyTurns), "20"))
          .when(Boolean(rulePreview), (el) => el.child(line("always-watch-pv", rulePreview.alerts.length ? `On the sample: ${rulePreview.alerts.map((x) => `${hhmm(x.at)} ${x.title}`).join(" · ")}` : "On the sample: no alert")))
          .child(h_flex().mt(10).gap(8)
            .child(btn("always-watch-pvgo", "Preview on the sample", false, (cx) => { this.rulePreview = previewSample(a, { ...watch, alert: { dueWithin: Number(this.val("wdue")) || 120 } }, SAMPLE); cx.notify(); }))
            .child(btn("always-watch-save", "Save", true, (cx) => {
              send({ action: "edit-watch", watch: watch.id, instruction: this.val("winstr"), ...(until ? { until } : {}), cadence: Number(this.val("wcad")), dueWithin: Number(this.val("wdue")) }, "form", cx);
              if (Number(this.val("wturns")) !== a.dailyTurns) this.queued = { action: "limit", ws: a.ws, agent: a.id, dailyTurns: Number(this.val("wturns")) };
            }, { off: busy || gaps.includes("cutoff"), why: "Say until when first" }))
            .child(btn("always-watch-close", "Cancel", false, (cx) => this.closeForm(cx)))));
      } else {
        out.push(h_flex().mt(10).gap(8)
          .child(btn("always-watch-editgo", "Edit", false, (cx) => { this.closeForm(); this.rulePreview = null; this.form = { kind: "watch" }; cx.notify(); }))
          .child(ws0?.state === "paused"
            ? btn("always-watch-resume", "Resume", false, (cx) => send({ action: "watch", watch: watch.id, state: "active" }, "watch", cx), { off: busy })
            : btn("always-watch-pause", "Pause", false, (cx) => send({ action: "watch", watch: watch.id, state: "paused" }, "watch", cx), { off: busy || ws0?.state !== "active" }))
          .child(btn("always-watch-stop", "Stop", false, (cx) => send({ action: "watch", watch: watch.id, state: "stopped" }, "watch", cx), { off: busy || ws0?.state === "stopped", why: "Stopped: its reports stay" })));
      }
    }

    // Trial and Live
    out.push(div().h(14));
    out.push(sec("always-mode", a.mode === "live" ? "Live" : "Trial"));
    out.push(line("always-mode-text", a.mode === "live"
      ? "Alerts go to Needs you and the bell. Back to Trial keeps every report."
      : "Checks run and the report shows what would alert, go to the recap or stay quiet. Nothing reaches Needs you or a notice. Going live keeps this report and replays none of it."));
    out.push(h_flex().mt(10).gap(8)
      .child(a.mode === "live"
        ? btn("always-trial", "Back to Trial", false, (cx) => send({ action: "mode", mode: "trial" }, "mode", cx), { off: busy })
        : btn("always-live", "Go live", Boolean(sources.length) && !unapproved, (cx) => send({ action: "mode", mode: "live" }, "mode", cx), { off: busy || !sources.some((s) => s.view.approved), why: "Approve a source first" })));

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
      div().mt(12).text_size(12.5).text_color(t.foreground).child(`${this.preset} · Default account · Bundled sample`),
    ];
    if (p) {
      const line = (id, k, v) => h_flex().id(id).mt(6).gap(10).items_start().child(div().w(84).flex_none().text_size(12).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).text_size(12.5).child(v));
      const h = p.timing.hours;
      out.push(rule("always-rule-preview"),
        div().text_size(14).font_semibold().child("Preview"),
        line("always-pv-scope", "Scope", p.scope),
        line("always-pv-timing", "Timing", `${h.days === "weekdays" ? "Weekdays" : "Every day"} ${h.from}–${h.to}, every ${p.timing.cadence} minutes${p.timing.tz ? ` · ${p.timing.tz}` : ""}`),
        line("always-pv-expiry", "Ends", p.expiry ? dayAt(p.expiry) : "When you stop it"),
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
  report(t, a, { link }) {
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
    const failing = srcs.filter((s) => s.lastError || !s.view?.approved);
    failing.forEach((s, i) => out.push(div().id(`always-gap-${i}`).mb(4).text_size(12.5).text_color(t.blocked)
      .child(!s.view?.approved ? `${s.title} isn't approved: nothing from it is known` : `Coverage gap: ${s.title} ${s.lastOk ? `since its last good check, ${when(s.lastOk)}` : "has never been read"}. ${s.lastError}`)));
    unchecked.filter((s) => s.view?.approved).forEach((s, i) => out.push(div().id(`always-unchecked-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: not checked yet`)));
    const covered = srcs.length === 0 || (!failing.length && !unchecked.length);
    if (!rep.active.length && covered) out.push(div().id("always-none").text_size(12.5).text_color(t.muted).child("Nothing needs you right now."));
    if (!rep.active.length && !covered && srcs.length) out.push(div().id("always-none-partial").mt(4).text_size(12.5).text_color(t.muted).child("Nothing needs you from what could be read."));
    rep.active.forEach((f, i) => {
      out.push(v_flex().id(`always-active-${i}`).mb(16)
        .when(Boolean(f.trial), (el) => el.child(div().mb(2).text_size(11).text_color(t.dim).child("WOULD ALERT · TRIAL")))
        .child(div().text_size(14).font_semibold().child(f.title))
        .child(div().mt(6).text_size(12.5).child(f.reason))
        .child(div().mt(2).text_size(12.5).text_color(t.muted).child(`Next: ${f.next}`))
        .child(h_flex().mt(6).child(refLink(`always-active-${i}-ref`, f.ref, f.refAt, f.source))));
    });
    rep.tracked.forEach((f, i) => out.push(h_flex().id(`always-tracked-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Tracked: ${f.title}${f.due ? ` · due ${hhmm(f.due)}` : ""} ·`))
      .child(refLink(`always-tracked-${i}-ref`, f.firstRef, f.firstAt, f.source))));
    rep.resolved.forEach((f, i) => out.push(h_flex().id(`always-resolved-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Resolved at ${hhmm(f.refAt)}: ${f.title} ·`))
      .child(refLink(`always-resolved-${i}-ref`, f.ref, f.refAt, f.source))));
    const more = ["active", "tracked", "resolved"].map((k) => (rep.counts?.[k] ?? 0) - rep[k].length).reduce((x, y) => x + y, 0);
    if (more > 0) out.push(div().id("always-more").mt(6).text_size(11.5).text_color(t.dim).child(`${more} more not shown`));
    return out;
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
