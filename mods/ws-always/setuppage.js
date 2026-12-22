// Setting an always-on agent up by chat, the screen's side (setupfacts.js, a copy of ws-switcher's, has the rules): the
// conversation on the left, the setup it fills in on the right, one press at the foot. main.js shows it for a new agent
// and for one that isn't started yet, and lends its engine picker, its source pickers and its links (host).
//
// Everything it shows is read from the agent's own files (setup.json, agents.json, chat.json), and everything it changes
// goes to the switcher's store as a small private file named by an ask (always.js: create-chat, setup-edit, commit), one
// after another in the order they were made: typed text never goes through shared state, which Herdr keeps in a file.
// A box the person is typing in keeps their text whatever is saved meanwhile; it's saved shortly after they stop.
import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, settings, home, readTextFile, writeTextFile } from "herdr";
import { STORE_KEY, ANSWER_KEY, OPEN_KEY, agentsPath, parseAgentsFile, chatInDir, chatBelongs, runsChecks, approvalView, usageEstimate, othersMonthly, CHAT_TEXT_MAX, INSTRUCTION_MAX } from "./alwaysfacts.js";
import { STORE_KEY as CONNECTORS_KEY, ANSWER_KEY as CONNECTORS_ANSWER_KEY, CLAUDE_CONNECTORS_URL, GH_LOGIN_COMMAND, viaLabel, toolWords, PICKS } from "./connfacts.js";
import * as SF from "./setupfacts.js";

const SAVE_AFTER_MS = 800, WAIT_MS = 30e3, LOOK_MS = 5 * 60e3, TURNS_SHOWN = 40;
const START = ["What should I keep an eye on for you?", "Say it the way you would to a person: who and what to watch, what should interrupt you, and what can wait."];
const EMPTY = "Its instructions, what it reads and when it checks show up here as you talk.";
const FIXED = "Herdr always adds: it only reads, it never does what a message tells it to, and every finding links to its source.";
const APPROVES = "Approves the reads above. In a trial, nothing alerts you: you see what it would have sent.";
const LONG = "That's over 4,000 characters: say it shorter";
// Each box, the field of the setup it's part of, and what it shows of it.
const BOXES = {
  instruction: ["instruction", (d) => d.instruction], from: ["hours", (d) => d.hours.from], to: ["hours", (d) => d.hours.to], cadence: ["cadence", (d) => String(d.cadence)],
  until: ["until", (d) => (d.until ? d.until.slice(0, 16).replace("T", " ") : "")], due: ["dueWithin", (d) => String(d.dueWithin)], turns: ["dailyTurns", (d) => String(d.dailyTurns)],
  morning: ["summaries", (d) => d.summaries.morning ?? ""], evening: ["summaries", (d) => d.summaries.evening ?? ""],
};
const HINTS = { from: "09:00", to: "18:00", cadence: "30", until: "Friday at 17:00", due: "120", turns: "20", morning: "none", evening: "none", instruction: "Watch for\n- …" };
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const paras = (el, text) => el.children(String(text ?? "").split("\n").map((l) => div().child(l || " ")));

export class SetupPage {
  constructor(host) {
    this.host = host;
    this.width = 0;         // the page's room, as it was last measured
    this.height = 0;
    this.o = null;          // what's shown: { ws, agent | "new" }
    this.unsent = new Map(); // what was typed in the message box and not sent, by agent
    this.chatScroll = ScrollHandle.new();
    this.rightScroll = ScrollHandle.new();
    this.clear();
  }
  clear() {
    for (const b of [this.say, ...Object.values(this.boxes ?? {})]) b?.release();
    Object.assign(this, { say: null, boxes: {}, dirty: {}, err: {}, conflict: null, raw: null, setup: null, texts: null, minRev: 0, queue: [], doing: null, details: false, adding: false, rows: null, rowsSeen: null, readAt: 0, looks: null, looked: null });
  }
  // The page comes up for an agent, or for a new one ({ ws, agent: "new" }); null: something else is shown.
  open(o, cx) {
    this.leave(cx);
    const sent = this.sent?.agent === o?.agent ? this.sent : null; // the first message, until the new agent's conversation has it
    this.clear();
    this.sent = sent;
    this.o = o;
    if (!o) return;
    this.say = TextareaState.new({ value: this.unsent.get(`${o.ws}/${o.agent}`) ?? "", rows: 3, placeholder: o.agent === "new" ? "Watch…" : "Answer, or change anything" });
    this.say.on("submit", (e, cx) => { if (!e?.shift) this.send(cx); });
    this.say.on("change", (_e, cx) => { this.err.say = null; cx.notify(); });
    cx.timer.after(120, () => this.say?.focus());
  }
  // Gone to another screen: what was changed or sent and not handed over yet still is (a press on Approve isn't).
  leave(cx) {
    const o = this.o;
    if (!o) return;
    this.unsent.set(`${o.ws}/${o.agent}`, String(this.say?.value() ?? ""));
    this.flush();
    const jobs = this.queue.filter((j) => j.do !== "commit").map((j) => this.made(j, o)).filter(Boolean);
    if (jobs.length) cx.spawn(async () => { for (const j of jobs) { await writeTextFile(j.file, JSON.stringify(j.body), null).catch(() => {}); if (j.ask) this.host.ask(j.ask); } });
  }
  makeBoxes() {
    for (const [k, [field, text]] of Object.entries(BOXES)) {
      const o = { value: text(this.setup.draft), placeholder: HINTS[k] };
      const b = (this.boxes[k] = k === "instruction" ? TextareaState.new({ ...o, rows: 10 }) : InputState.new(o));
      b.on("change", (_e, cx) => { if (!this.syncing) this.typed(k, field); cx.notify(); });
      b.on("blur", (_e, cx) => { if (this.dirty[field]) this.dirty[field].at = 0; cx.notify(); });
      if (k !== "instruction") b.on("submit", (_e, cx) => { if (this.dirty[field]) this.dirty[field].at = 0; cx.notify(); });
    }
  }
  agent() { return this.host.agentOf(this.o); }
  conns(ws) { return shared(CONNECTORS_KEY)?.ws?.[ws]?.connections ?? []; }
  boxesOf(field) { return Object.keys(BOXES).filter((k) => BOXES[k][0] === field); }
  val0() { return String(this.say?.value() ?? "").trim(); }
  val(k) { return String(this.boxes[k]?.value() ?? ""); }

  // --- typing, and what's saved of it ---

  typed(k, field) {
    if (!this.setup) return;
    this.err[field] = null;
    const d = this.setup.draft;
    if (this.boxesOf(field).every((b) => this.val(b).trimEnd() === BOXES[b][1](d))) { delete this.dirty[field]; if (this.conflict === field) this.conflict = null; return; }
    this.dirty[field] = { ...(this.dirty[field] ?? { was: d[field] }), at: Date.now(), stuck: false };
  }
  valueOf(field) {
    const v = (k) => this.val(k).trim(), d = this.setup.draft, num = (k) => (/^\d+$/.test(v(k)) ? Number(v(k)) : v(k));
    return field === "instruction" ? this.val("instruction") : field === "hours" ? { from: v("from"), to: v("to"), days: d.hours.days } : field === "cadence" ? num("cadence") : field === "dueWithin" ? num("due")
      : field === "dailyTurns" ? num("turns") : field === "until" ? v("until") : { morning: v("morning"), evening: v("evening") };
  }
  // The boxes nobody is typing in follow what's saved.
  sync() {
    this.syncing = true;
    try { for (const [k, [field, text]] of Object.entries(BOXES)) { const t = text(this.setup.draft); if (!this.dirty[field] && this.boxes[k] && this.val(k).trimEnd() !== t) this.boxes[k].set_value(t); } }
    finally { this.syncing = false; }
  }
  flush() { for (const [field, d] of Object.entries(this.dirty)) if (!d.stuck && !this.queue.some((j) => j.field === field)) this.queue.push({ do: "edit", field }); }
  edit(x, cx, then = null) { this.flush(); this.queue.push({ do: "edit", x, then }); this.step(cx); cx.notify(); }
  set(field, value, cx) { this.edit({ op: "field", field, value, was: this.setup.draft[field] }, cx); }

  // --- one thing at a time, in order ---

  step(cx) {
    if (this.doing) {
      const all = shared(ANSWER_KEY) ?? {}, a = this.doing.id ? all[this.doing.id] : null;
      if (a) { const left = { ...all }; delete left[this.doing.id]; setShared(ANSWER_KEY, left); }
      const late = !a && !this.doing.failed && Date.now() - this.doing.at > WAIT_MS;
      if (!a && !late && !this.doing.failed) return;
      const job = this.doing; this.doing = null;
      this.answered(job, a ?? { ok: false, error: job.failed ?? (this.host.switcherHere() ? "No answer from the sidebar: try again" : "Show the sidebar to do this") }, cx);
      cx.notify();
    }
    if (!this.queue.length) for (const [field, d] of Object.entries(this.dirty)) if (!d.stuck && !d.rebase && Date.now() - d.at > SAVE_AFTER_MS) this.queue.push({ do: "edit", field });
    if (!this.queue.length || (this.queue[0].field && this.dirty[this.queue[0].field]?.rebase)) return;
    this.start(this.queue.shift(), cx);
  }
  // A job as its private file and its ask: { file, body, ask } (null: nothing to do any more).
  made(job, o) {
    const id = newId(), a = { ws: o.ws, id: o.agent };
    if (job.do === "edit") {
      if (job.field) { const d = this.dirty[job.field]; if (!d || d.stuck) return null; job.x = { op: "field", field: job.field, value: this.valueOf(job.field), was: this.doing?.field === job.field ? this.doing.x.value : d.was }; }
      return { id, file: SF.setupInPath(home(), a, id), body: job.x, ask: { action: "setup-edit", ws: a.ws, agent: a.id, id } };
    }
    if (job.do === "commit") return { id, file: SF.setupInPath(home(), a, id), body: { shown: job.shown }, ask: { action: "commit", ws: a.ws, agent: a.id, id } };
    if (job.do === "create") return { id, file: SF.newInPath(home(), a.ws, id), body: { text: job.text }, ask: { action: "create-chat", ws: a.ws, id } };
    return { id, file: `${chatInDir(home(), a)}/${id}.json`, body: { id, at: Date.now(), ...job.fields }, ask: null };
  }
  start(job, cx) {
    const m = this.made(job, this.o);
    if (!m) return;
    if (job.do === "say" && job.fields.kind === "setup") this.sent = { agent: this.o.agent, id: m.id, text: job.fields.text, asked: job.fields.asked ?? null };
    const doing = (this.doing = { ...job, at: Date.now() });
    cx.spawn(async (cx) => {
      try { await writeTextFile(m.file, JSON.stringify(m.body), null); } catch (e) { doing.failed = `It couldn't be kept: ${String(e?.message ?? e).slice(0, 120)}`; return; }
      if (this.doing !== doing) return;
      if (m.ask) Object.assign(doing, this.host.ask(m.ask)); else { this.doing = null; this.host.chatAt = 0; }
      cx.notify();
    });
  }
  answered(job, a, cx) {
    this.readAt = 0;
    if (job.do === "create") {
      if (a.ok && a.agent) { this.sent = { agent: a.agent, text: job.text }; setShared(OPEN_KEY, { ws: this.o.ws, agent: a.agent, at: Date.now() }); return; }
      this.sent = null; this.say?.set_value(job.text); this.err.say = a.error;
      return;
    }
    if (job.do === "commit") { if (!a.ok) this.err.foot = a.error; else if (a.started) { this.host.closeForm(); this.host.tab = "activity"; } return; }
    if (job.do === "say") { this.sent = null; if (job.fields.text && !this.val0()) this.say.set_value(job.fields.text); this.err.say = a.error; return; }
    const d = job.field ? this.dirty[job.field] : null;
    if (a.ok) {
      this.minRev = Math.max(this.minRev, a.rev ?? 0);
      if (d) { if (same(this.valueOf(job.field), job.x.value)) delete this.dirty[job.field]; else d.rebase = true; } // typed on since: from what's saved now
      job.then?.(cx);
      return;
    }
    const field = job.x?.field ?? "reads";
    this.err[field] = a.error;
    if (d) d.stuck = true;
    if (a.conflict && d) this.conflict = a.conflict;
  }

  tick(cx) {
    const o = this.o;
    if (!o) return;
    this.step(cx);
    const a = this.agent();
    if (a && runsChecks(a)) return;
    const list = this.turns();
    if (this.sent && list.some((m) => (this.sent.id ? m.id === this.sent.id : m.role === "me"))) { this.sent = null; cx.notify(); } // the conversation has it
    // Its newest line in sight, once it's drawn (what the last render showed last, in that much room).
    if (this.rows && this.rows.key !== this.rowsSeen) { this.rowsSeen = this.rows.key; this.chatScroll.scroll_to_item(this.rows.n - 1); cx.notify(); }
    // Looked at the accounts again: done when every ask has its answer.
    if (this.looks) {
      const all = shared(CONNECTORS_ANSWER_KEY) ?? {};
      if (this.looks.ids.every((id) => all[id]) || Date.now() - this.looks.at > LOOK_MS) { this.looked = { ask: this.looks.ask, at: Date.now() }; this.looks = null; cx.notify(); }
    }
    if (o.agent !== "new" && !this.reading && Date.now() - this.readAt > 1000) this.read(o, cx);
  }
  read(o, cx) {
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        const texts = await Promise.all([agentsPath(home(), o.ws), SF.setupPath(home(), { ws: o.ws, id: o.agent })].map((p) => readTextFile(p).catch(() => null)));
        if (this.o !== o) return;
        const conns = this.conns(o.ws);
        texts.push(JSON.stringify(conns)); // a row stands on the accounts there are
        this.readAt = Date.now();
        if (same(texts, this.texts)) { this.rebase(); return; }
        const raw = parseAgentsFile(texts[0]).agents?.find((x) => x.id === o.agent) ?? null, file = SF.parseSetup(texts[1]);
        if (!raw) return;
        const s = SF.setupOf(raw, file, conns);
        this.damaged = file?.corrupt ?? null;
        if (s.rev < this.minRev) { this.readAt = 0; return; } // from before a change that was saved
        this.texts = texts; this.raw = raw; this.setup = s;
        this.rebase();
        if (!Object.keys(this.boxes).length) this.makeBoxes(); else this.sync();
        cx.notify();
      } finally { this.reading = false; }
    });
  }

  // What was typed on while a save was under way is a change from what's saved now.
  rebase() { for (const [field, d] of Object.entries(this.dirty)) if (d.rebase) { d.was = this.setup.draft[field]; delete d.rebase; } }

  // --- the conversation ---

  turns() { const a = this.agent(), c = this.host.chat; return a && c && !c.corrupt && chatBelongs(a, c) ? c.turns.filter((t) => t.kind === "setup") : []; }
  waiting() { const c = this.host.chat, mine = new Set(this.turns().map((t) => t.id)); return (c?.pending ?? []).filter((id) => mine.has(id)); }
  question(ws) { return this.setup && !this.waiting().length && !this.sent ? SF.openAsk(this.setup, this.conns(ws), shared(CONNECTORS_KEY)?.accounts ?? null) : null; }
  // A button of the open question that opens the place that fixes it, or looks again.
  way(q, x, cx) {
    const h = this.host, o = this.o, r = this.setup.reads.find((y) => y.id === q.read);
    if (x.fix === "again") { if (!this.looks) this.looks = { ask: q.id, at: Date.now(), ids: h.lookConnectors(o.ws, q.check ?? null) }; }
    else if (x.fix === "accounts") h.openAccounts();
    else if (x.fix === "claude-connectors") cx.open_url(CLAUDE_CONNECTORS_URL);
    else if (x.fix === "gh-login") h.copy("setup-ask-fix", GH_LOGIN_COMMAND, cx);
    else if (x.fix === "file") this.change(this.agent(), r, cx);
    else h.openConnectors(o.ws, x.fix === "add" ? r.service : null);
    cx.notify();
  }
  send(cx, text = null, pick = null) {
    const o = this.o, words = (text ?? this.val0()).trim();
    if (!o || !words || this.sent) return;
    if (words.length > CHAT_TEXT_MAX) { this.err.say = LONG; cx.notify(); return; }
    if (!this.host.switcherHere()) { this.err.say = "Show the sidebar first: it answers this"; cx.notify(); return; }
    this.err.say = null;
    if (text == null) this.say.set_value("");
    // "Check again", typed: the button's work, not a message.
    const q0 = text == null && o.agent !== "new" ? this.question(o.ws) : null;
    if (q0 && SF.typedAgain(q0, words)) { this.way(q0, { fix: "again" }, cx); return; }
    if (o.agent === "new") { this.sent = { agent: "new", text: words }; this.queue.push({ do: "create", text: words }); }
    else {
      const q = this.question(o.ws);
      this.flush(); // what they typed on the right comes first, so the reply starts from it
      this.queue.push({ do: "say", fields: { kind: "setup", text: words, ...(q ? { asked: [q.lead, q.text].filter(Boolean).join("\n") } : {}), ...(pick ? { pick } : {}) } });
    }
    this.step(cx);
    cx.notify();
  }
  tell(kind, turn, cx) { this.queue.push({ do: "say", fields: { kind, turn } }); this.step(cx); cx.notify(); }

  chat(t, o, w, q, { link }) {
    const turns = this.turns(), waits = this.waiting(), out = [], fresh = o.agent === "new" && !this.sent;
    const mine = (id, text) => h_flex().id(id).w_full().justify_end().child(paras(v_flex().max_w(Math.round((w - 40) * 0.88)).px(12).py(8).rounded(10).bg(t.raised).text_size(13), text));
    const its = (id, text, tone = t.foreground) => paras(v_flex().id(id).max_w(w - 40).text_size(13).text_color(tone), text);
    const small = (id, text) => div().id(id).text_size(11.5).text_color(t.muted).child(text);
    if (fresh) out.push(v_flex().id("setup-start").gap(6).child(div().text_size(14).font_semibold().child(START[0])).child(div().text_size(12.5).text_color(t.muted).child(START[1])));
    const from = Math.max(0, turns.length - TURNS_SHOWN);
    if (from) out.push(small("setup-earlier", `${from} earlier messages`));
    turns.slice(from).forEach((m, i) => {
      const id = `setup-turn-${i}`, last = i === turns.length - from - 1;
      if (m.role === "me") {
        if (m.asked) out.push(its(`${id}-asked`, m.asked));
        out.push(mine(id, m.text));
        const at = waits.indexOf(m.id);
        if (at >= 0) out.push(h_flex().id(`${id}-wait`).gap(10).items_center().child(small(`${id}-writing`, at === 0 ? "Writing…" : "Next")).child(link(`${id}-cancel`, "Cancel", (cx) => this.tell("cancel", m.id, cx))));
        if (m.cancelled) out.push(h_flex().id(`${id}-off`).gap(10).items_center().justify_end().child(small(`${id}-cancelled`, "Cancelled")).when(last && !waits.length, (el) => el.child(link(`${id}-again`, "Try again", (cx) => this.tell("retry", m.id, cx)))));
        return;
      }
      const note = m.note ?? ((this.setup?.over ?? []).includes(m.id.replace(/-a$/, "")) ? "You were editing the instructions, so its version of them wasn't used." : null);
      out.push(v_flex().id(id).gap(6).child(its(`${id}-text`, m.text, m.error ? t.blocked : t.foreground))
        .when(Boolean(note), (el) => el.child(small(`${id}-note`, note)))
        .when(m.link === "connectors", (el) => el.child(h_flex().child(link(`${id}-connectors`, "Open Connectors", () => this.host.openConnectors(o.ws)))))
        .when(Boolean(m.error) && last && !waits.length, (el) => el.child(h_flex().child(link(`${id}-again`, "Try again", (cx) => this.tell("retry", m.id.replace(/-a$/, ""), cx))))));
    });
    if (this.sent) { if (this.sent.asked) out.push(its("setup-sent-asked", this.sent.asked)); out.push(mine("setup-sent", this.sent.text), small("setup-sent-wait", "Writing…")); }
    if (q) {
      const press = (id, label, go) => h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(14).border_1().border_color(t.input).bg(t.raised).text_size(12.5).cursor_pointer()
        .hover((s) => s.border_color(t.accent)).on_click((_e, cx) => go(cx)).child(label);
      const pill = (id, label, ids, text = label) => press(id, label, (cx) => this.send(cx, text, { ask: q.id, ids }));
      const wayWords = (x) => (x.fix === "again" && this.looks ? "Checking…" : x.fix === "gh-login" && this.host.copied === "setup-ask-fix" ? "Copied" : x.label);
      const ways = (q.ways ?? []).map((x) => press(`setup-ask-${x.id}`, wayWords(x), (cx) => this.way(q, x, cx)));
      const hint = SF.moreWords(q) ?? (this.looked?.ask === q.id && !this.looks ? `Checked at ${new Date(this.looked.at).toTimeString().slice(0, 5)}. It's still like this.` : null);
      const all = q.many && !q.more ? [pill("setup-ask-all", q.options.length === 2 ? "Both" : "All of them", q.options.map((x) => x.id), q.options.map((x) => x.label).join(" and "))] : [];
      out.push(v_flex().id("setup-ask").gap(8).when(Boolean(q.lead), (el) => el.child(its("setup-ask-lead", q.lead))).child(div().id("setup-ask-text").max_w(w - 40).text_size(13).font_medium().child(q.text))
        .when(q.options.length > 0 || ways.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children([...(q.kind === "account" ? [] : ways), ...q.options.map((x, i) => pill(`setup-ask-${i}`, x.label, [x.id])), ...all, ...(q.kind === "account" ? ways : [])])))
        .when(Boolean(hint), (el) => el.child(small("setup-ask-more", hint))));
    }
    this.rows = { n: out.length, key: [out.length, turns.at(-1)?.id, this.sent?.text, waits.length, q?.id, q?.lead, w, this.height].join("|") };
    const text = String(this.say?.value() ?? "");
    return v_flex().id("setup-chat").w(w).h_full().flex_none().border_r(1).border_color(t.border)
      .child(v_flex().id("setup-turns").flex_1().min_h(0).px(20).py(18).gap(12).overflow_y_scrollbar().track_scroll(this.chatScroll).children(out))
      .child(v_flex().id("setup-say").flex_none().px(20).pt(10).pb(18).gap(4)
        .when(Boolean(this.err.say), (el) => el.child(div().id("setup-say-err").text_size(12).text_color(t.blocked).child(this.err.say)))
        .when(!this.err.say && text.length > CHAT_TEXT_MAX, (el) => el.child(div().id("setup-say-long").text_size(12).text_color(t.blocked).child(LONG)))
        .when(Boolean(this.say), (el) => el.child(div().h(64).child(Textarea.new(this.say).size_full().p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)))));
  }

  // --- the setup ---

  // A read's source as the pickers and the approval words take it: what's picked, or the saved one.
  sourceOf(r, a) {
    const saved = (a.sources ?? []).find((s) => s.id === r.sid) ?? null;
    if (r.ready) return { ...r.ready.source, view: approvalView(r.ready.source, r.ready.pin) };
    return !r.pick && saved ? saved : null;
  }
  change(a, r, cx) {
    const h = this.host, p = r.pick, src = this.sourceOf(r, a), whose = p?.connection ? this.conns(a.ws).find((c) => c.id === p.connection)?.identity ?? null : null;
    const meta = p ? { ...(whose ? { team: whose.team, teamName: whose.teamName, origin: whose.origin, me: whose.user } : {}), ...(src?.meta ?? {}), ...p } : src?.meta ?? null;
    const words = (x) => String(x ?? "").split(/\s+/).filter(Boolean);
    const view = src?.view ?? (p && r.service === "custom" ? { command: p.command, folder: p.folder, scope: p.scope, secrets: words(p.secrets), origins: words(p.origins), folders: words(p.folders) } : null);
    const as = { id: r.id, title: p?.title ?? src?.title ?? "", meta, view };
    h.parked = null; this.adding = false; this.err.reads = null;
    if (PICKS[r.service]) h.openKind(a, r.service, as, cx); else if (r.service === "markdown") h.openMarkdownForm(a, as, cx); else h.openSourceForm(a, as, cx);
    h.form.drafted = true;
    cx.notify();
  }
  add(a, kind, cx) {
    const h = this.host;
    h.parked = null; this.adding = false; this.err.reads = null;
    if (PICKS[kind]) h.openKind(a, kind, null, cx); else if (kind === "markdown") h.openMarkdownForm(a, null, cx); else if (kind === "build") h.openForm({ kind: "build" }, { bidea: ["", "Linear issues, say"] }); else h.openSourceForm(a, null, cx);
    h.form.drafted = true;
    cx.notify();
  }
  // What a picker's Save sends, drafted instead of saved: on its row, or a new one.
  drafted(fields, cx) {
    const { id, ...pick } = fields.source;
    this.edit({ op: "pick", read: this.host.form?.edit ?? null, pick }, cx, () => this.host.closeForm(cx));
  }

  row(t, a, r, i, conns, accounts, q, { link }) {
    const id = `setup-read-${i}`, src = this.sourceOf(r, a), w = SF.rowWords(r, { conns, meta: src?.meta ?? (src ? { title: src.title, scope: src.view.scope } : null) }), why = SF.rowWhy(r, conns), d = SF.READS[r.service];
    const wants = r.wants ?? [], failed = wants.filter((x) => x.state === "failed" && !x.held), looks = SF.canLook(r, conns) ? wants.filter((x) => x.state === "look") : [], asks = wants.filter((x) => x.state === "ask");
    const say = (x) => d.as[x.as].say(x.name), need = SF.accountNeed(r, conns, accounts), mine = q?.read === r.id;
    // What it waits for: no account to use, the open question, one that comes after it, or what keeps the button off.
    const said = need ? `${need.short}.${mine ? " Answer in the chat" : ""}`
      : mine ? (q.options.length ? `${q.options.slice(0, 3).map((x) => x.label).join(" or ")}${q.options.length > 3 || q.more ? ", or another" : ""}? Answer in the chat` : "Answer in the chat what it should read")
        : asks.length ? `Asks about ${asks.map(say).join(", ")} next` : looks.length || failed.length ? null : why;
    const waits = SF.canLook(r, conns) ? [] : wants.map(say); // named, and looked up once there's an account
    return v_flex().id(id).py(10).border_b(1).border_color(t.border)
      .child(h_flex().gap(12).items_start()
        .child(v_flex().w(132).flex_none().child(div().id(`${id}-title`).text_size(12.8).font_medium().child(w.title)).when(Boolean(w.who), (el) => el.child(div().id(`${id}-who`).mt(2).text_size(11.5).text_color(t.muted).child(w.who))))
        .child(v_flex().flex_1().min_w(0).gap(2).text_size(12.8)
          .when(Boolean(w.main), (el) => el.child(div().id(`${id}-main`).font_medium().child(w.main)))
          .when(Boolean(w.rest) && (Boolean(w.main) || r.service === "custom"), (el) => el.child(div().id(`${id}-rest`).text_size(12).text_color(t.muted).child(w.rest)))
          .when(waits.length > 0, (el) => el.child(div().id(`${id}-named`).text_size(12).text_color(t.muted).child(`You named ${waits.join(", ")}`)))
          .when(looks.length > 0, (el) => el.child(div().id(`${id}-look`).text_size(12).text_color(t.muted).child(`Looking up ${looks.map(say).join(", ")}…`)))
          .children(failed.map((x, k) => h_flex().id(`${id}-failed-${k}`).gap(8).items_start().child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(`${say(x)} couldn't be looked up. ${x.why}`))
            .child(link(`${id}-again-${k}`, "Look again", (cx) => this.edit({ op: "again", read: r.id, want: x.id }, cx)))))
          .when(Boolean(said), (el) => el.child(div().id(`${id}-why`).text_size(12).text_color(r.bad ? t.blocked : t.working).child(said))))
        .child(v_flex().flex_none().gap(2).items_end().child(link(`${id}-change`, "Change", (cx) => this.change(a, r, cx)))
          .child(link(`${id}-drop`, "Take out", (cx) => { this.host.closeForm(cx); this.edit({ op: "drop", read: r.id }, cx); }))));
  }

  right(t, a, q, ui) {
    const s = this.setup, d = s.draft, conns = this.conns(a.ws), accounts = shared(CONNECTORS_KEY)?.accounts ?? null, { btn, link, noteEl } = ui, f = this.host.form;
    const head = (id, text) => div().id(id).mt(20).mb(8).text_size(12).text_color(t.muted).child(text);
    const bad = (id, text) => div().id(id).mt(6).text_size(12).text_color(t.blocked).child(text);
    const does = SF.doesWords(s), text = this.val("instruction"), wide = Math.max(40, Math.floor((this.rightW() - 72) / 6.6));
    const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0);
    const out = [div().id("setup-does-head").mb(8).text_size(12).text_color(t.muted).child("What it does"),
      div().id("setup-does").text_size(14).font_semibold().child(does.does), div().id("setup-then").mt(3).text_size(12.5).text_color(t.muted).child(does.then),
      head("setup-instr-head", "Instructions"),
      div().id("setup-instr").h(Math.max(120, Math.min(lines * 21 + 26, Math.max(120, this.height - 440)))).child(Textarea.new(this.boxes.instruction).size_full().p(10).rounded(8).border_1().border_color(this.err.instruction ? t.blocked : t.input).bg(t.background).text_size(13).text_color(t.foreground))];
    if (text.length > INSTRUCTION_MAX - 400) out.push(div().id("setup-instr-count").mt(4).text_size(11.5).text_color(text.length > INSTRUCTION_MAX ? t.blocked : t.muted).child(`${text.length} of ${INSTRUCTION_MAX} characters`));
    if (this.err.instruction) out.push(bad("setup-instr-err", this.err.instruction));
    if (this.conflict) out.push(this.conflictPart(t, ui));
    // (the box scrolls rather than push what it reads off the screen)
    out.push(div().id("setup-fixed").mt(8).text_size(12).text_color(t.muted).child(FIXED));
    out.push(head("setup-reads-head", "What it reads"));
    if (!s.reads.length) out.push(div().id("setup-reads-none").text_size(12.5).text_color(t.muted).child("Nothing yet. Say in the chat what to read, or add it here."));
    const form = f && f.drafted ? this.host.drawForm(t, a, ui, (fields, what, cx) => (fields.source ? this.drafted(fields, cx) : this.host.send({ ws: a.ws, agent: a.id, ...fields }, what, cx))) : null;
    s.reads.forEach((r, i) => { out.push(this.row(t, a, r, i, conns, accounts, q, ui)); if (form && f.edit === r.id) out.push(form); });
    if (form && !f.edit) out.push(form);
    if (this.err.reads) out.push(bad("setup-reads-err", this.err.reads));
    if (!form) out.push(this.adding ? h_flex().id("setup-add-kinds").mt(10).gap(8).flex_wrap().items_center().children([["slack", "Slack"], ["github", "GitHub"], ["googlecalendar", "Google Calendar"], ["gmail", "Gmail"], ["markdown", "Markdown file"], ["custom", "Custom command"], ["build", "Build with an agent"]]
      .map(([k, label]) => btn(`setup-add-${k}`, label, false, (cx) => this.add(a, k, cx))))
      : h_flex().mt(10).child(link("setup-add", "Add something to read", (cx) => { this.adding = true; cx.notify(); })));
    out.push(h_flex().id("setup-details").mt(18).gap(8).items_center().cursor_pointer().on_click((_e, cx) => { this.details = !this.details; cx.notify(); })
      .child(div().w(12).text_size(12).text_color(t.muted).child(this.details ? "▾" : "▸")).child(div().text_size(13).font_medium().child("Details"))
      .when(!this.details, (el) => el.child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child("schedule, model and account, daily limit, notices, exactly what runs, plan usage"))));
    if (this.details) out.push(...this.detailsPart(t, a, ui));
    if (noteEl) out.push(noteEl);
    return out;
  }
  // Another window saved the same thing first: what's there now, and which one stays.
  conflictPart(t, { btn }) {
    const field = this.conflict, d = this.setup.draft, mine = this.dirty[field];
    if (!mine) return div();
    const lines = (x) => String(x ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    const show = field === "instruction" ? [...lines(d.instruction).filter((l) => !lines(mine.was).includes(l)).map((l) => `Added: ${l.replace(/^- /, "")}`), ...lines(mine.was).filter((l) => !lines(d.instruction).includes(l)).map((l) => `Taken out: ${l.replace(/^- /, "")}`)].slice(0, 8)
      : [`It's now ${this.boxesOf(field).map((k) => BOXES[k][1](d) || "none").join(" and ")}`];
    return v_flex().id("setup-conflict").mt(8).p(10).gap(4).rounded(8).border_1().border_color(t.blocked).text_size(12)
      .children(show.map((x) => div().child(x)))
      .child(h_flex().mt(6).gap(8).child(btn("setup-keep-mine", "Keep mine", false, (cx) => { Object.assign(mine, { was: d[field], stuck: false, at: 0 }); this.conflict = null; this.err[field] = null; cx.notify(); }))
        .child(btn("setup-keep-theirs", "Use the other", false, (cx) => { delete this.dirty[field]; this.conflict = null; this.err[field] = null; this.sync(); cx.notify(); })));
  }

  detailsPart(t, a, { btn, link }) {
    const s = this.setup, d = s.draft, h = this.host, f = h.form, conns = this.conns(a.ws);
    const head = (id, text) => div().id(id).mt(16).mb(6).text_size(12).text_color(t.muted).child(text);
    const box = (k, w) => h_flex().id(`setup-box-${k}`).w(w).h(28).px(8).flex_none().items_center().rounded(6).border_1().border_color(this.err[BOXES[k][0]] ? t.blocked : t.input).bg(t.background).child(Input.new(this.boxes[k]).w_full().text_size(12.5).text_color(t.foreground));
    const w = (text) => div().flex_none().text_size(12.5).child(text), line = (id, ...kids) => h_flex().id(id).mt(6).gap(8).items_center().flex_wrap().children(kids);
    const errs = (...fields) => fields.filter((x) => this.err[x]).map((x) => div().id(`setup-err-${x}`).mt(4).text_size(12).text_color(t.blocked).child(this.err[x]));
    const chip = (id, label, on, go) => ({ id, label, on, go });
    const out = [head("setup-when-head", "Schedule"),
      line("setup-when", w("From"), box("from", 64), w("to"), box("to", 64), h.chips(t, [chip("setup-weekdays", "Weekdays", d.hours.days !== "every", (cx) => this.set("hours", { ...d.hours, days: "weekdays" }, cx)), chip("setup-everyday", "Every day", d.hours.days === "every", (cx) => this.set("hours", { ...d.hours, days: "every" }, cx))])),
      line("setup-every", w("Check every"), box("cadence", 56), w("minutes"), w("until"), box("until", 150)), ...errs("hours", "cadence", "until"),
      line("setup-recaps", w("Morning recap at"), box("morning", 64), w("Evening recap at"), box("evening", 64)), ...errs("summaries")];
    out.push(head("setup-engine-head", "Model and account"));
    if (f?.kind === "engine") out.push(v_flex().id("setup-engine-edit").p(12).rounded(8).bg(t.raised).children(h.enginePicker(t, a.ws, f.eng, "setup-eng", { link }))
      .child(h_flex().mt(12).gap(8).child(btn("setup-engine-save", "Use this", false, (cx) => this.edit({ op: "field", field: "engine", value: f.eng, was: d.engine }, cx, () => h.closeForm(cx)))).child(btn("setup-engine-close", "Cancel", false, (cx) => h.closeForm(cx)))));
    else out.push(line("setup-engine", div().flex_1().min_w(0).text_size(12.5).child(h.engineLine(a.ws, d.engine)), link("setup-engine-change", "Change", (cx) => { h.closeForm(); h.form = { kind: "engine", eng: { ...d.engine } }; cx.notify(); })));
    out.push(...errs("engine"), head("setup-limit-head", "Daily limit"), line("setup-limit", w("At most"), box("turns", 56), w("reviews a day")), ...errs("dailyTurns"));
    out.push(head("setup-notices-head", "Notices, once it's live"), line("setup-notices", h.chips(t, [chip("setup-desktop", "Desktop notices", d.alerts.desktop, (cx) => this.set("alerts", { ...d.alerts, desktop: !d.alerts.desktop }, cx)),
      ...(d.alerts.desktop ? [chip("setup-preview", "Show what it's about in them", d.alerts.preview, (cx) => this.set("alerts", { ...d.alerts, preview: !d.alerts.preview }, cx))] : [])])),
      line("setup-due", w("Tell me"), box("due", 56), w("minutes before something is due")), ...errs("alerts", "dueWithin"));
    out.push(head("setup-runs-head", "Exactly what runs"));
    const srcs = s.reads.map((r) => ({ r, src: this.sourceOf(r, a) })).filter((x) => x.src), mono = (id, k, v) => h_flex().id(id).mt(4).gap(10).items_start().child(div().w(84).flex_none().text_size(11.5).text_color(t.muted).child(k)).child(div().flex_1().min_w(0).text_size(12).font_family("JetBrains Mono").child(v));
    if (srcs.length < s.reads.length || !srcs.length) out.push(div().id("setup-runs-none").text_size(12).text_color(t.muted).child(srcs.length ? "The rest shows here once it's picked." : "It shows here once what it reads is picked."));
    srcs.forEach(({ r, src }, i) => {
      const v = src.view, m = src.meta ?? {}, id = `setup-run-${i}`;
      out.push(v_flex().id(id).mt(i ? 10 : 0).child(div().text_size(12.5).font_medium().child(src.title))
        .when(Boolean(m.via), (el) => el.child(mono(`${id}-tools`, "Read tools", `${toolWords(m.kind, "watch")}; nothing that writes`)).child(mono(`${id}-via`, "Read by", viaLabel(m.via, shared(CONNECTORS_KEY)?.accounts))))
        .child(mono(`${id}-command`, "Command", v.command)).child(mono(`${id}-folder`, "Folder", v.folder)).child(mono(`${id}-scope`, "Reads", v.scope)).child(mono(`${id}-script`, "Pinned", v.script))
        .when(v.secrets.length > 0, (el) => el.child(mono(`${id}-secrets`, "Secrets", v.secrets.join(", "))))
        .child(mono(`${id}-links`, "Links to", [...v.origins, ...v.folders.map((x) => `${x}/…`)].join(", ") || "Nothing")));
    });
    if (srcs.length) out.push(head("setup-usage-head", "Plan usage, estimated"), h.estimate(t, "setup-usage", usageEstimate({ hours: d.hours, cadence: d.cadence, sources: srcs.map((x) => x.src), dailyTurns: d.dailyTurns, othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) })));
    h.agentPart(out, t, a, { btn, link, busy: Boolean(h.pending) });
    return out;
  }

  foot(t, a, { btn }) {
    const s = this.setup, conns = this.conns(a.ws), stuck = Object.keys(this.dirty).find((k) => this.dirty[k].stuck), saving = Object.keys(this.dirty).length > 0 || this.queue.length > 0 || (this.doing && this.doing.do !== "commit");
    const starting = this.doing?.do === "commit" || this.queue.some((j) => j.do === "commit");
    const why = this.damaged ? `Its setup file is damaged (${this.damaged}). It was left as it is.` : stuck ? `${this.err[stuck] ?? "A change isn't saved"}.`.replace(/\.\.$/, ".") : SF.readyWhy(s, { conns, answering: this.waiting().length > 0 || Boolean(this.sent) }) ?? (saving ? "Saving your change…" : null);
    // What a press approves is what this render shows: the drafted setup, and each read as Herdr built or saved it.
    const shown = SF.shownOf(s, Object.fromEntries(s.reads.filter((r) => !r.pick).map((r) => [r.id, (a.sources ?? []).find((x) => x.id === r.sid)?.view?.identity ?? null])));
    return v_flex().id("setup-foot").flex_none().px(24).py(14).gap(8).border_t(1).border_color(t.border)
      .when(s.changed.length > 0, (el) => el.child(v_flex().id("setup-changed").gap(3).text_size(12.5).child(div().font_medium().child("Something changed since you looked, so nothing was approved.")).children(s.changed.map((x) => div().text_size(12).text_color(t.muted).child(x)))))
      .when(Boolean(this.err.foot), (el) => el.child(div().id("setup-foot-err").text_size(12).text_color(t.blocked).child(this.err.foot)))
      .child(h_flex().gap(14).items_center()
        .child(div().id("setup-why").flex_1().min_w(0).text_size(12).text_color(t.muted).child(why ?? (s.changed.length ? "Press again to approve it as it is now." : APPROVES)))
        .child(btn("setup-approve", starting ? "Starting…" : "Approve and start trial", true, (cx) => { this.err.foot = null; this.queue.push({ do: "commit", shown }); this.step(cx); cx.notify(); }, { off: Boolean(why) || starting })));
  }

  rightW() { return Math.max(320, (this.width || 1100) - this.chatW()); }
  chatW() { return Math.round(Math.max(280, Math.min(432, (this.width || 1100) * 0.42))); }
  render(t, def, a, shell, ui) {
    if (!this.o) return shell; // until the next tick opens it
    const o = this.o, h = this.host, { btn, link } = ui, first = !this.setup || (this.setup.rev === 0 && !this.setup.reads.length && !this.setup.draft.instruction && !this.turns().some((m) => m.role === "agent"));
    const q = this.question(o.ws), demoOn = a?.demo?.step != null && a.demo.step >= 0;
    const title = h_flex().id("setup-title").h(52).px(20).gap(10).flex_none().items_center().border_b(1).border_color(t.border)
      .child(h.renameIn ? h_flex().id("always-rename").w(260).h(30).px(8).items_center().rounded(6).border_1().border_color(t.accent).bg(t.background).child(Input.new(h.renameIn).w_full().text_size(14).text_color(t.foreground))
        : div().id("setup-name").min_w(0).truncate().text_size(15).font_semibold().child(a ? this.setup?.draft.name ?? a.name : "New always-on agent"))
      .when(Boolean(h.renameIn), (el) => el.child(btn("always-rename-save", "Save", false, (cx) => h.rename(a, cx), { off: Boolean(h.pending) })))
      .when(Boolean(a) && !h.renameIn, (el) => el.child(div().id("setup-state").flex_none().text_size(12).text_color(t.muted).child("Not started")).child(link("always-rename-open", "Rename", (cx) => h.openRename({ ...a, name: this.setup?.draft.name ?? a.name }, cx))))
      .child(div().flex_1())
      .when(!a, (el) => el.child(btn("always-demo-agent", "Try built-in demo", false, (cx) => h.send({ action: "demo-agent", ws: def.id }, "demo-agent", cx), { off: Boolean(h.pending) || Boolean(this.sent) })))
      .when(demoOn, (el) => el.child(link("setup-demo", "Open the demo", (cx) => { h.tab = "activity"; h.closeForm(); cx.notify(); })));
    ui = { ...ui, btn: (id, label, _main, go, o) => btn(id, label, false, go, o) }; // one filled button on the page: Approve and start trial
    const body = first || !a || !Object.keys(this.boxes).length
      ? v_flex().id("setup-empty").flex_1().h_full().items_center().justify_center().px(40).child(div().max_w(300).text_size(12.5).text_color(t.muted).child(EMPTY)).when(Boolean(ui.noteEl), (el) => el.child(ui.noteEl))
      : v_flex().id("setup-right").flex_1().min_w(0).h_full()
        .child(v_flex().id("setup-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.rightScroll).child(v_flex().w_full().max_w(728).px(24).pt(18).pb(24).children(this.right(t, a, q, ui))))
        .child(this.foot(t, a, { btn }));
    return shell.child(title).child(h_flex().id("setup-body").flex_1().min_h(0).items_stretch()
      .on_size_change((size, cx) => { const z = Number(settings()?.zoom) || 1, w = Math.round(size.width / z), h = Math.round(size.height / z); if (w !== this.width || h !== this.height) { this.width = w; this.height = h; cx.notify(); } })
      .child(this.chat(t, o, this.chatW(), q, ui)).child(body));
  }
}
