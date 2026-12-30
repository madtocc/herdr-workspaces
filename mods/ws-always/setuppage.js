// An always-on agent's page (setupfacts.js, a copy of ws-switcher's, has the setup's rules): the conversation on the left; on
// the right the setup it fills in, with one press at the foot. An agent that runs has two tabs
// there: Report, where it opens, and Setup. What's changed on a running agent is marked in Setup and waits for Save or
// Discard; its checks go on with what's saved. Too narrow for both sides, the conversation is a tab of its own.
// main.js lends it the report, the engine picker, the source pickers and the links (host).
//
// Everything it shows is read from the agent's own files (setup.json, agents.json, chat.json), and everything it changes
// goes to the switcher's store as a small private file named by an ask (always.js: create-chat, setup-edit, commit), one
// after another in the order they were made: typed text never goes through shared state, which Herdr keeps in a file.
// A box the person is typing in keeps their text whatever is saved meanwhile; it's saved shortly after they stop.
import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, settings, home, readTextFile, writeTextFile, openOverlay } from "herdr";
import { STORE_KEY, ANSWER_KEY, OPEN_KEY, agentsPath, parseAgentsFile, chatInDir, chatBelongs, runsChecks, approvalView, usageEstimate, othersMonthly, CHAT_TEXT_MAX, INSTRUCTION_MAX, gapName } from "./alwaysfacts.js";
import { STORE_KEY as CONNECTORS_KEY, ANSWER_KEY as CONNECTORS_ANSWER_KEY, CLAUDE_CONNECTORS_URL, GH_LOGIN_COMMAND, viaLabel, toolWords, PICKS } from "./connfacts.js";
import { turnsDraw } from "./alwayslistfacts.js";
import * as SF from "./setupfacts.js";
import { assistantDialog } from "./assistsetup.js";
import { NEEDS_ME, needsMe, needsList } from "./assistneeds.js";
import { showsCost, costLine, costTable } from "./costpart.js";
import { saysNoModel } from "./costfacts.js";
import { StartedPart } from "./startedpart.js";

const SAVE_AFTER_MS = 800, WAIT_MS = 30e3, LOOK_MS = 5 * 60e3;
// The lines of the instructions drawn (the conversation's messages: alwayslistfacts.js turnsDraw).
const LINES_SHOWN = 120;
// A job that drops the waiting change, or brings it back.
const dropping = (j) => j?.x?.op === "discard" || j?.x?.op === "undo";
const NARROW = 700; // under this much room, both sides don't fit
const SAME_READS = "The approved reads stay the same, so there is nothing to approve again.";
// The reads named in the foot, beside the press that approves them: the rows can be scrolled out of sight.
const named = (l) => { const u = [...new Set(l)]; return `${u.slice(0, 3).join("; ")}${u.length > 3 ? `; and ${u.length - 3} more` : ""}`; };
const newReads = (l) => `What it reads changes (${named(l)}), so it needs your approval. Until you press, it goes on as it was.`;

const START = ["What should I keep an eye on for you?", "Say it the way you would to a person: who and what to watch, what should interrupt you, and what can wait."];
const EMPTY = "Its instructions, what it reads and when it checks show up here as you talk.";
const FIXED = "Herdr always adds: it only reads, it never does what a message tells it to, and every finding links to its source.";
const approves = (l) => `Approves what it reads (${named(l)}). In a trial, nothing alerts you: you see what it would have sent.`;
const LONG = "That's over 4,000 characters: say it shorter";
// Each box, the field of the setup it's part of, and what it shows of it.
const BOXES = {
  instruction: ["instruction", (d) => d.instruction], from: ["hours", (d) => d.hours.from], to: ["hours", (d) => d.hours.to], cadence: ["cadence", (d) => String(d.cadence)],
  until: ["until", (d) => (d.until ? d.until.slice(0, 16).replace("T", " ") : "")], due: ["dueWithin", (d) => String(d.dueWithin)], turns: ["dailyTurns", (d) => String(d.dailyTurns)],
  morning: ["summaries", (d) => d.summaries.morning ?? ""], evening: ["summaries", (d) => d.summaries.evening ?? ""],
};
const HINTS = { from: "09:00", to: "18:00", cadence: "30", until: "Friday at 17:00", due: "120", turns: "20", morning: "none", evening: "none", instruction: "Watch for\n- …" };
// As wide as the longer of two words, so a button doesn't move when it's busy (main.js has the same).
const steady = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const alpha = (c, a) => (typeof c === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + a : c);
const green = (t) => t.ansi2 ?? "#3fae6a"; // what's new, as Changes and Specs have it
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
    this.wantsCost = 0;     // when the top line's press asked for the table, until it's in sight
    this.costAt = null;     // which part of Setup the table is, as it was last drawn
    this.started = new StartedPart(this); // under the table: the agents the assistant started
    this.clear();
  }
  clear() {
    for (const b of [this.say, ...Object.values(this.boxes ?? {})]) b?.release();
    Object.assign(this, { say: null, boxes: {}, dirty: {}, err: {}, conflict: null, raw: null, setup: null, texts: null, minRev: 0, queue: [], doing: null, details: false, adding: false, rows: null, rowsSeen: null, readAt: 0, looks: null, looked: null, editing: false, saved: null });
  }
  // The page comes up for an agent, or for a new one ({ ws, agent: "new" }); null: something else is shown.
  open(o, cx) {
    this.leave(cx);
    const sent = this.sent?.agent === o?.agent ? this.sent : null; // the first message, until the new agent's conversation has it
    this.clear();
    this.sent = sent;
    this.o = o;
    if (!o) return;
    this.makeSay(this.unsent.get(`${o.ws}/${o.agent}`) ?? "");
    cx.timer.after(120, () => this.say?.focus());
  }
  // The message box, made again when what it's for changes (its hint is given once).
  hint() { const a = this.agent(); return this.o.agent === "new" ? "Watch…" : a && this.reports(a) ? (this.host.isAssistant?.(a) ? "Ask something, or add a task" : "Ask about the day, or change how it works") : "Answer, or change anything"; }
  makeSay(value) {
    this.say?.release();
    this.said = this.hint();
    this.say = TextareaState.new({ value, rows: 3, placeholder: this.said });
    this.say.on("submit", (e, cx) => { if (!e?.shift) this.send(cx); });
    this.say.on("change", (_e, cx) => { this.err.say = null; cx.notify(); });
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
      b.on("blur", (_e, cx) => { if (this.dirty[field]) this.dirty[field].at = 0; if (k === "instruction") this.editing = false; cx.notify(); });
      if (k !== "instruction") b.on("submit", (_e, cx) => { if (this.dirty[field]) this.dirty[field].at = 0; cx.notify(); });
    }
  }
  agent() { return this.host.agentOf(this.o); }
  // --- its tabs ---
  // Whether it has a report to show: it runs.
  reports(a) { return runsChecks(a); }
  narrow() { return this.width > 0 && this.width < NARROW; }
  tabsOf(a) { return [...(this.narrow() ? ["chat"] : []), ...(this.reports(a) ? ["report"] : []), "setup"]; }
  // What the right side shows (the whole page, when it's narrow). "chat" picked while it was narrow is the last side tab here.
  view(a) { const tabs = this.tabsOf(a); return tabs.includes(this.host.tab) ? this.host.tab : tabs.includes(this.host.side) ? this.host.side : tabs[0]; }
  // What waits to be saved on an agent that runs (null: it doesn't, or isn't read yet).
  waits(a) { return this.setup && runsChecks(this.raw) ? SF.changesOf(this.setup, this.raw, { approved: (s) => (a.sources ?? []).find((x) => x.id === s?.id)?.view.approved !== false }) : null; }
  conns(ws) { return shared(CONNECTORS_KEY)?.ws?.[ws]?.connections ?? []; }
  boxesOf(field) { return Object.keys(BOXES).filter((k) => BOXES[k][0] === field); }
  val0() { return String(this.say?.value() ?? "").trim(); }
  val(k) { return String(this.boxes[k]?.value() ?? ""); }

  // --- typing, and what's saved of it ---

  typed(k, field) {
    if (!this.setup) return;
    this.err[field] = null;
    this.err.foot = null;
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
      if (dropping(job)) job.x = { op: job.x.op, rev: Math.max(this.setup.rev, this.minRev), ...(job.x.op === "discard" ? { typed: job.typed } : {}) };
      if (job.field) { const d = this.dirty[job.field]; if (!d || d.stuck) return null; job.x = { op: "field", field: job.field, value: this.valueOf(job.field), was: this.doing?.field === job.field ? this.doing.x.value : d.was }; }
      return { id, file: SF.setupInPath(home(), a, id), body: job.x, ask: { action: "setup-edit", ws: a.ws, agent: a.id, id } };
    }
    if (job.do === "commit") return { id, file: SF.setupInPath(home(), a, id), body: { shown: job.shown, running: job.running }, ask: { action: "commit", ws: a.ws, agent: a.id, id } };
    if (job.do === "create") return { id, file: SF.newInPath(home(), a.ws, id), body: { text: job.text }, ask: { action: "create-chat", ws: a.ws, id } };
    return { id, file: `${chatInDir(home(), a)}/${id}.json`, body: { id, at: Date.now(), ...job.fields }, ask: null };
  }
  start(job, cx) {
    const m = this.made(job, this.o);
    if (!m) return;
    if (job.do === "say" && job.fields.text && job.fields.kind !== "edit") this.sent = { agent: this.o.agent, id: m.id, text: job.fields.text, asked: job.fields.asked ?? null, kind: job.fields.kind };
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
    if (job.do === "commit") { if (!a.ok) this.err.foot = a.error; else if (a.started) { this.host.closeForm(); this.host.show("report"); } else if (a.saved) { this.host.closeForm(); this.saved = Date.now(); } return; }
    if (job.do === "say") { this.sent = null; if (job.fields.text && !this.val0()) this.say.set_value(job.fields.text); this.err.say = a.error; return; }
    const d = job.field ? this.dirty[job.field] : null;
    if (a.ok) {
      this.minRev = Math.max(this.minRev, a.rev ?? 0);
      if (d) { if (same(this.valueOf(job.field), job.x.value)) delete this.dirty[job.field]; else d.rebase = true; } // typed on since: from what's saved now
      job.then?.(cx);
      return;
    }
    // A refused Discard or Undo: said where the press was, and what was being typed is in its boxes again.
    if (dropping(job)) { this.err.foot = a.error; this.retype(job.typed, false); return; }
    const field = job.x?.field ?? "reads";
    this.err[field] = a.error;
    if (d) d.stuck = true;
    if (a.conflict && d) this.conflict = a.conflict;
  }

  tick(cx) {
    const o = this.o;
    if (!o) return;
    this.step(cx);
    if (this.say && this.said !== this.hint()) this.makeSay(String(this.say.value() ?? ""));
    const list = this.turns();
    if (this.sent && list.some((m) => (this.sent.id ? m.id === this.sent.id : m.role === "me"))) { this.sent = null; cx.notify(); } // the conversation has it
    // Its newest line in sight, once it's drawn (what the last render showed last, in that much room).
    if (this.rows && this.rows.key !== this.rowsSeen) { this.rowsSeen = this.rows.key; this.chatScroll.scroll_to_item(this.rows.n - 1); cx.notify(); }
    // Looked at the accounts again: done when every ask has its answer.
    if (this.looks) {
      const all = shared(CONNECTORS_ANSWER_KEY) ?? {};
      if (this.looks.ids.every((id) => all[id]) || Date.now() - this.looks.at > LOOK_MS) { this.looked = { ask: this.looks.ask, at: Date.now() }; this.looks = null; cx.notify(); }
    }
    if (this.wantsCost) this.findCost(cx);
    this.started.tick(this.agent(), cx);
    if (o.agent !== "new" && !this.reading && Date.now() - this.readAt > 1000) this.read(o, cx);
  }
  // The top line's press: Setup, at the table. A form that's open in Setup stays. work: with that kind's model open to change; an
  // agent without a table yet has its model under Details.
  toCost(a, cx, work = null) {
    if (this.view(a) !== "setup") { this.host.show("setup"); this.costAt = null; }
    if (work && !showsCost(a)) { this.details = true; cx.notify(); return; }
    if (work) this.host.changeWork(a, work, cx);
    this.wantsCost = Date.now();
    cx.timer.after(60, (cx) => this.findCost(cx));
    cx.notify();
  }
  findCost(cx) {
    if (!this.wantsCost) return;
    // Until its setup is read, and By itself above the table with it: what comes later would push the table down again.
    const ready = this.costAt !== null && (!this.host.isAssistant(this.agent()) || Boolean(this.host.write.file));
    if (!ready && Date.now() - this.wantsCost < 5000) return;
    this.wantsCost = 0;
    if (this.costAt === null) return;
    // Past it first, and once that's drawn back up to it: its heading stops at the top, not at the foot of the page.
    const s = this.rightScroll, was = s.offset().y, there = () => s.offset().y !== was || was + s.viewport_size().height >= s.content_size().height - 1;
    const back = (n) => cx.timer.after(40, (cx) => {
      if (this.costAt === null) return;
      if (n && !there()) { back(n - 1); return; }
      s.scroll_to_item(this.costAt);
      cx.notify();
    });
    s.scroll_to_item(this.costAt + 1);
    back(10);
    cx.notify();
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

  turns() { const a = this.agent(), c = this.host.chat; return a && c && !c.corrupt && chatBelongs(a, c) ? c.turns : []; }
  waiting() { const c = this.host.chat, mine = new Set(this.turns().map((t) => t.id)); return (c?.pending ?? []).filter((id) => mine.has(id)); }
  // A message waits that may still change the setup (one about the report can't).
  changing() { const w = new Set(this.waiting()); return this.sent?.kind === "setup" || this.turns().some((t) => w.has(t.id) && t.kind === "setup"); }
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
      const about = this.host.about; // a finding it's about: answered from the report, never a change
      if (about) { this.host.about = null; this.queue.push({ do: "say", fields: { kind: "discuss", text: words, finding: about } }); }
      else this.queue.push({ do: "say", fields: { kind: "setup", text: words, ...(q ? { asked: [q.lead, q.text].filter(Boolean).join("\n") } : {}), ...(pick ? { pick } : q ? { on: SF.askKey(q) } : {}) } });
    }
    this.step(cx);
    cx.notify();
  }
  // Draft reply, on a finding of the report.
  draft(f, cx) {
    if (this.sent) return;
    if (!this.host.switcherHere()) { this.host.note = { text: "Show the sidebar first: it answers this", tone: "blocked" }; cx.notify(); return; }
    if (this.narrow()) this.host.show("chat");
    this.queue.push({ do: "say", fields: { kind: "draft", finding: f.id, text: `Draft a reply for: ${f.title}` } });
    this.step(cx);
    cx.notify();
  }
  tell(kind, turn, cx) { this.queue.push({ do: "say", fields: { kind, turn } }); this.step(cx); cx.notify(); }

  chat(t, o, a, w, q, { link, btn }) {
    const h = this.host, turns = this.turns(), waits = this.waiting(), out = [], fresh = o.agent === "new" && !this.sent, rep = Boolean(a) && this.reports(a);
    const found = rep ? Object.fromEntries([...a.report.active, ...a.report.tracked, ...a.report.resolved].map((f) => [f.id, f.title])) : {};
    const mine = (id, text) => h_flex().id(id).w_full().justify_end().child(paras(v_flex().max_w(Math.round((w - 40) * 0.88)).px(12).py(8).rounded(10).bg(t.raised).text_size(13), text));
    const its = (id, text, tone = t.foreground) => paras(v_flex().id(id).max_w(w - 40).text_size(13).text_color(tone), text);
    const small = (id, text) => div().id(id).text_size(11.5).text_color(t.muted).child(text);
    if (fresh) out.push(v_flex().id("setup-start").gap(6).child(div().text_size(14).font_semibold().child(START[0])).child(div().text_size(12.5).text_color(t.muted).child(START[1])));
    if (h.chat?.corrupt) out.push(its("setup-chat-bad", `The conversation's file is damaged (${h.chat.corrupt}). It's left as it is.`, t.blocked));
    const drawn = turnsDraw(turns, rep), from = drawn.earlier; // the newest ones, fewer beside a report
    if (from) out.push(small("setup-earlier", `${from} earlier messages`));
    drawn.rows.forEach((m, i) => {
      const id = `setup-turn-${i}`, last = i === turns.length - from - 1, before = turns[from + i - 1];
      if (m.kind === "summary" && m.own) { // the assistant's: morning and evening
        out.push(v_flex().id(id).gap(6).child(small(`${id}-when`, h.when(m.at))).child(its(`${id}-text`, m.text)).when(Boolean(m.inbox), (el) => el.child(needsList(t, id, m.inbox, { small }))));
        return;
      }
      if (m.kind === "summary") { out.push(paras(v_flex().id(id).max_w(w - 40).text_size(12).text_color(t.muted), `${h.when(m.at)} · ${m.text}`)); return; }
      if (m.role === "me") {
        if (rep && m.at - (before?.at ?? 0) > 30 * 60e3) out.push(small(`${id}-when`, h.when(m.at)));
        if (m.kind === "discuss" && found[m.finding]) out.push(h_flex().id(`${id}-about`).justify_end().child(small(`${id}-about-what`, `About: ${found[m.finding]}`)));
        if (m.asked) out.push(its(`${id}-asked`, m.asked));
        out.push(mine(id, m.text));
        const at = waits.indexOf(m.id);
        if (at >= 0) out.push(h_flex().id(`${id}-wait`).gap(10).items_center().child(small(`${id}-writing`, at === 0 ? (m.kind === "setup" ? "Writing…" : "Reading the report…") : "Next")).child(link(`${id}-cancel`, "Cancel", (cx) => this.tell("cancel", m.id, cx))));
        if (m.cancelled) out.push(h_flex().id(`${id}-off`).gap(10).items_center().justify_end().child(small(`${id}-cancelled`, "Cancelled")).when(last && !waits.length, (el) => el.child(link(`${id}-again`, "Try again", (cx) => this.tell("retry", m.id, cx)))));
        return;
      }
      const limit = Boolean(m.error) && m.why === "limit"; // asked from a phone; it can be answered here at any time, also with others after it
      const note = m.note ?? ((this.setup?.over ?? []).includes(m.id.replace(/-a$/, "")) ? "You were editing the instructions, so its version of them wasn't used." : null);
      out.push(v_flex().id(id).gap(6).child(limit ? its(`${id}-limit`, "Not answered: the day's limit was used up, and a message from a phone counts toward it. Tried again here, it doesn't count.", t.muted) : its(`${id}-text`, m.text, m.error ? t.blocked : t.foreground))
        .when(Boolean(m.inbox), (el) => el.child(needsList(t, id, m.inbox, { small })))
        .when(Boolean(note), (el) => el.child(small(`${id}-note`, note)))
        // Where an answer about the day comes from: only references checked against the saved evidence; and what it couldn't see.
        .when(Boolean(m.refs?.length), (el) => el.child(h_flex().gap(10).flex_wrap().children(m.refs.map((r, j) => link(`${id}-ref-${j}`, `${h.who(r.author) ?? "Source"} · ${h.hhmm(r.at)}`, (cx) => h.openRef(a, r.source, r.ref, cx))))))
        .children((m.gaps ?? []).map((g, j) => div().id(`${id}-gap-${j}`).text_size(11.5).text_color(t.blocked).child(`Not covered: ${g.text}`)))
        .when(Boolean(m.draft && h.drafts?.[m.id]), (el) => el.child(this.draftBox(t, a, m, id, found[m.finding], { btn })))
        .when(Boolean(m.error) && Boolean(saysNoModel(m.text)), (el) => el.child(h_flex().child(link(`${id}-model`, "Change the model", (cx) => this.toCost(a, cx, saysNoModel(m.text))))))
        .when(Boolean(m.error) && !saysNoModel(m.text) && h.signInTrouble(m.text), (el) => el.child(h_flex().child(link(`${id}-accounts`, "Open Accounts", () => h.openAccounts()))))
        // Put away in the chat: its card has the line that would keep the like away.
        .when(typeof m.link === "string" && m.link.startsWith("task/") && this.host.tasks.canTeach(m.link.slice(5)), (el) => el.child(h_flex().child(link(`${id}-teach`, "Ignore messages like it from now on…", (cx) => { this.host.show("report"); this.host.tasks.open(m.link.slice(5), a); cx.notify(); }))))
        .when(m.link === "connectors", (el) => el.child(h_flex().child(link(`${id}-connectors`, "Open Connectors", () => this.host.openConnectors(o.ws)))))
        .when(Boolean(m.error) && (last || limit) && !waits.length, (el) => el.child(h_flex().child(link(`${id}-again`, "Try again", (cx) => this.tell("retry", m.id.replace(/-a$/, ""), cx))))));
    });
    if (this.sent) { if (this.sent.asked) out.push(its("setup-sent-asked", this.sent.asked)); out.push(mine("setup-sent", this.sent.text), small("setup-sent-wait", "Writing…")); }
    if (rep && !q && !waits.length && !this.sent && turns.at(-1)?.kind === "setup" && this.view(a) !== "setup" && this.waits(a)?.own) out.push(h_flex().id("setup-see").child(link("setup-see-change", "See the change in Setup", (cx) => { h.show("setup"); cx.notify(); })));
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
    // Narrow, it sits under the tabs and takes the room left.
    return v_flex().id("setup-chat").w(w).when(this.narrow(), (el) => el.flex_1().min_h(0)).when(!this.narrow(), (el) => el.h_full().flex_none().border_r(1).border_color(t.border))
      .child(v_flex().id("setup-turns").flex_1().min_h(0).px(20).py(18).gap(12).overflow_y_scrollbar().track_scroll(this.chatScroll).children(out))
      .child(v_flex().id("setup-say").flex_none().px(20).pt(10).pb(18).gap(4)
        .when(Boolean(this.err.say), (el) => el.child(div().id("setup-say-err").text_size(12).text_color(t.blocked).child(this.err.say)))
        .when(!this.err.say && text.length > CHAT_TEXT_MAX, (el) => el.child(div().id("setup-say-long").text_size(12).text_color(t.blocked).child(LONG)))
        .when(Boolean(h.about && found[h.about]), (el) => el.child(h_flex().id("setup-about").gap(8).items_center().child(div().id("setup-about-what").min_w(0).truncate().text_size(12).text_color(t.muted).child(`About: ${found[h.about]}`)).child(link("setup-about-x", "Not about this", (cx) => { h.about = null; cx.notify(); }))))
        .when(rep && Boolean(h.isAssistant?.(a)), (el) => el.child(needsMe(t, Boolean(this.sent) || waits.length > 0, (cx) => this.send(cx, NEEDS_ME))))
        .when(Boolean(this.say), (el) => el.child(div().h(64).child(Textarea.new(this.say).size_full().p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)))));
  }

  // A drafted reply, to edit and copy: nothing is sent.
  draftBox(t, a, m, id, title, { btn }) {
    const h = this.host, box = h.drafts[m.id].box, typed = String(box.value() ?? "");
    return v_flex().id(`${id}-draft`).gap(6).child(div().text_size(11.5).text_color(t.muted).child(`Draft reply${title ? ` for ${title}` : ""}${m.draft.edited ? ", edited" : ""}. It stays here until you copy it.`))
      .child(div().h(96).child(Textarea.new(box).size_full().p(8).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(h_flex().gap(8).child(btn(`${id}-copy`, h.copied === `${id}-copy` ? "Copied" : "Copy", false, (cx) => h.copy(`${id}-copy`, typed, cx)))
        .when(typed !== m.draft.text, (el) => el.child(btn(`${id}-save`, "Keep my edit", false, (cx) => { this.queue.push({ do: "say", fields: { kind: "edit", draft: m.id, text: typed } }); this.step(cx); cx.notify(); }))));
  }

  // --- the setup ---

  // A read's source as the pickers and the approval words take it: what's picked, or the saved one.
  sourceOf(r, a) {
    const saved = (a.sources ?? []).find((s) => s.id === r.sid) ?? null;
    if (r.ready) return { ...r.ready.source, view: approvalView(r.ready.source, r.ready.pin) };
    return !r.pick && saved ? saved : null;
  }
  change(a, r, cx) {
    const h = this.host, p = r.pick, src = this.sourceOf(r, a), conn = p?.connection ? this.conns(a.ws).find((c) => c.id === p.connection) ?? null : null, whose = conn?.identity;
    const meta = p ? { ...(whose ? { team: whose.team, teamName: whose.teamName, origin: whose.origin, me: whose.user, connectionName: conn.name } : {}), ...(src?.meta ?? {}), ...p } : src?.meta ?? null;
    const words = (x) => String(x ?? "").split(/\s+/).filter(Boolean);
    const view = src?.view ?? (p && r.service === "custom" ? { command: p.command, folder: p.folder, scope: p.scope, secrets: words(p.secrets), origins: words(p.origins), folders: words(p.folders) } : null);
    const as = { id: r.id, title: p?.title ?? src?.title ?? "", meta, view, lastOk: src?.lastOk ?? null };
    h.parked = null; this.adding = false; this.err.reads = null;
    if (PICKS[r.service]) h.openKind(a, r.service, as, cx); else if (r.service === "markdown") h.openMarkdownForm(a, as, cx); else h.openSourceForm(a, as, cx);
    cx.notify();
  }
  add(a, kind, cx) {
    const h = this.host;
    h.parked = null; this.adding = false; this.err.reads = null;
    if (PICKS[kind]) h.openKind(a, kind, null, cx); else if (kind === "markdown") h.openMarkdownForm(a, null, cx); else if (kind === "build") h.openForm({ kind: "build" }, { bidea: ["", "Linear issues, say"] }); else h.openSourceForm(a, null, cx);
    cx.notify();
  }
  // What a picker's Save sends, drafted instead of saved: on its row, or a new one.
  drafted(fields, cx) {
    const { id, ...pick } = fields.source;
    this.edit({ op: "pick", read: this.host.form?.edit ?? null, pick }, cx, () => this.host.closeForm(cx));
  }

  // How a running agent's read stands: { text, tone, fix? }, from its last check.
  stands(s) {
    const h = this.host, last = s.lastOk ? `Last read ${h.when(s.lastOk)}` : "";
    if (!s.view.approved) return null;
    if (s.checking) return { text: "Checking…", tone: "muted" };
    const bad = s.lastError ?? s.waiting, fix = !bad || s.behind ? null : s.errorKind === "model" ? "model" : s.meta?.connection ? (s.lastError && s.errorKind === "failed" ? null : "connectors") : s.errorKind === "access" || h.signInTrouble(bad) ? "accounts" : null;
    if (bad) return { text: [bad.replace(/[.]$/, ""), last].filter(Boolean).join(". ") + ".", tone: s.gap === false ? "muted" : s.lastError ? "blocked" : "working", fix };
    const part = (s.missing ?? []).map((g) => `${gapName(s, g)} can't be read (${g.why.replace(/_/g, " ")})`);
    return { text: [part.length ? `${part.join(", ")}.` : "", last ? `${last}${s.next ? `, next ${h.when(s.next)}` : ""}` : "Not read yet"].filter(Boolean).join(" "), tone: part.length ? "blocked" : "muted" };
  }
  // A saved read that Save takes out, with the way back.
  goneWords(src, conns) { return SF.rowWords({ service: src.meta?.kind ?? "custom", pick: null }, { conns, meta: src.meta ?? { title: src.title, scope: src.view.scope } }); }
  // The names of the reads a press approves or takes out: their rows may be out of sight.
  changedReads(a, ch) {
    const conns = this.conns(a.ws), gone = ch.dropped.map((id) => (a.sources ?? []).find((s) => s.id === id)).filter(Boolean);
    return [...this.setup.reads.filter((r) => ch.reads[r.id]).map((r) => this.readNamed(r, a, conns)), ...gone.map((s) => `${this.goneWords(s, conns).title} taken out`)];
  }
  // A read by its row's name and what's picked in it: "Slack · Acme, #launch".
  readNamed(r, a, conns) {
    const src = this.sourceOf(r, a), w = SF.rowWords(r, { conns, meta: src?.meta ?? (src ? { title: src.title, scope: src.view.scope } : null) });
    return [w.title, w.main].filter(Boolean).join(", ");
  }
  goneRow(t, a, sid, i, conns, { link }) {
    const src = (a.sources ?? []).find((s) => s.id === sid), id = `setup-gone-${i}`;
    if (!src) return div();
    const w = this.goneWords(src, conns);
    return h_flex().id(id).py(10).gap(12).items_start().border_b(1).border_color(t.border).text_size(12.8)
      .child(div().w(132).flex_none().text_color(t.muted).line_through().child(w.title)).child(v_flex().flex_1().min_w(0).gap(2).child(div().text_color(t.muted).line_through().child(w.main || w.rest)).child(div().id(`${id}-tag`).text_size(12).text_color(t.working).child("Taken out when you save")))
      .child(link(`${id}-back`, "Put back", (cx) => this.edit({ op: "keep", source: sid }, cx)));
  }
  row(t, a, r, i, conns, accounts, q, { link }, ch) {
    const doubled = SF.twice(this.setup).includes(r.sid); // a change to one would change the other: only Take out
    const id = `setup-read-${i}`, src = this.sourceOf(r, a), w = SF.rowWords(r, { conns, meta: src?.meta ?? (src ? { title: src.title, scope: src.view.scope } : null) }), why = SF.rowWhy(r, conns);
    const wants = r.wants ?? [], failed = wants.filter((x) => x.state === "failed" && !x.held), looks = SF.canLook(r, conns) ? wants.filter((x) => x.state === "look") : [], asks = wants.filter((x) => x.state === "ask");
    const say = (x) => SF.wantWords(r, x), need = SF.accountNeed(r, conns, accounts), mine = q?.read === r.id;
    // What it waits for: no account to use, the open question, one that comes after it, or what keeps the button off.
    const said = need ? `${need.short}.${mine ? " Answer in the chat" : ""}`
      : mine ? (q.short ? `${q.short}. Answer in the chat` : q.options.length ? `${q.options.slice(0, 3).map((x) => x.label).join(" or ")}${q.options.length > 3 || q.more ? ", or another" : ""}? Answer in the chat` : "Answer in the chat what it should read")
        : asks.length ? `Asks about ${asks.map(say).join(", ")} next` : looks.length || failed.length ? null : why;
    const waits = SF.canLook(r, conns) ? [] : wants.map(say); // named, and looked up once there's an account
    // On an agent that runs: what Save changes here, and how the read stands meanwhile.
    const as = ch?.reads[r.id] ?? null, saved = ch ? (a.sources ?? []).find((s) => s.id === r.sid) ?? null : null, now = saved ? this.stands(saved) : null;
    const was = as === "changed" && saved?.meta ? SF.rowWords({ service: r.service, pick: null }, { conns, meta: saved.meta }) : null;
    const tag = as === "new" ? "New" : as === "approve" ? (src?.view.changed === "reader" ? `Herdr's own ${SF.readName(r.service)} reader has changed since you approved this, so it needs your approval again. It isn't read until then.` : "Not approved, so it isn't read") : was ? `Changed. It was ${[was.title === w.title ? "" : was.title, was.main, was.rest].filter(Boolean).reduce((x, y) => `${x}${/^(In|Starts) /.test(y) ? "." : ","} ${y}`)}` : as ? "Changed" : null;
    return v_flex().id(id).py(10).border_b(1).border_color(t.border)
      .child(h_flex().gap(12).items_start()
        .child(v_flex().w(132).flex_none().child(div().id(`${id}-title`).text_size(12.8).font_medium().child(w.title)).when(Boolean(w.who), (el) => el.child(div().id(`${id}-who`).mt(2).text_size(11.5).text_color(t.muted).child(w.who))))
        .child(v_flex().flex_1().min_w(0).gap(2).text_size(12.8)
          .when(Boolean(w.main), (el) => el.child(div().id(`${id}-main`).font_medium().child(w.main)))
          .when(Boolean(w.rest) && (Boolean(w.main) || r.service === "custom"), (el) => el.child(div().id(`${id}-rest`).text_size(12).text_color(t.muted).child(w.rest)))
          .when(waits.length > 0, (el) => el.child(div().id(`${id}-named`).text_size(12).text_color(t.muted).child(`You named ${waits.join(", ")}`)))
          .when(looks.length > 0, (el) => el.child(div().id(`${id}-look`).text_size(12).text_color(t.muted).child(`Looking up ${looks.map(say).join(", ")}…`)))
          .children(failed.map((x, k) => h_flex().id(`${id}-failed-${k}`).gap(8).items_start().child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(`${SF.capital(say(x))} couldn't be looked up. ${x.why}`))
            .child(link(`${id}-again-${k}`, "Look again", (cx) => this.edit({ op: "again", read: r.id, want: x.id }, cx)))))
          .when(Boolean(tag), (el) => el.child(div().id(`${id}-tag`).text_size(12).text_color(as === "approve" ? t.working : green(t)).child(tag)))
          .when(Boolean(now), (el) => el.child(div().id(`${id}-now`).text_size(12).text_color(t[now.tone]).child(now.text)))
          .when(now?.fix === "model", (el) => el.child(h_flex().child(link(`${id}-fix`, "Change the model", (cx) => this.toCost(a, cx, "sorting")))))
          .when(Boolean(now?.fix) && now.fix !== "model", (el) => el.child(h_flex().child(link(`${id}-fix`, now.fix === "accounts" ? "Open Accounts" : "Open Connectors", () => (now.fix === "accounts" ? this.host.openAccounts() : this.host.openConnectors(a.ws))))))
          .when(Boolean(said), (el) => el.child(div().id(`${id}-why`).text_size(12).text_color(r.bad ? t.blocked : t.working).child(said))))
        .child(v_flex().flex_none().gap(2).items_end().when(!doubled, (el) => el.child(link(`${id}-change`, "Change", (cx) => this.change(a, r, cx))))
          .child(link(`${id}-drop`, "Take out", (cx) => { this.host.closeForm(cx); this.edit({ op: "drop", read: r.id }, cx); }))));
  }

  // The instructions as the box has them, what Save changes in them marked: a press goes back to typing. As tall as they
  // are: a changed line isn't left out of sight inside a box that scrolls.
  marked(t, was, now) {
    const lines = SF.markedLines(was, now), g = green(t);
    return v_flex().id("setup-marked").min_h(120).p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).cursor_text()
      .on_click((_e, cx) => { this.editing = true; cx.timer.after(60, () => this.boxes.instruction?.focus()); cx.notify(); })
      .children(lines.slice(0, LINES_SHOWN).map((l, i) => l.as === "new" ? div().id(`setup-new-${i}`).flex_none().mx(-10).px(10).bg(alpha(g, "26")).text_color(g).child(l.text || " ")
        : l.as === "gone" ? div().id(`setup-out-${i}`).flex_none().text_color(t.muted).line_through().child(l.text) : div().flex_none().child(l.text || " ")))
      .when(lines.length > LINES_SHOWN, (el) => el.child(div().flex_none().text_color(t.muted).child(`${lines.length - LINES_SHOWN} more lines`)));
  }

  // In three parts, so that the page can go to the one in the middle: the table of what it costs (none: one part).
  right(t, a, q, ui) {
    const s = this.setup, d = s.draft, conns = this.conns(a.ws), accounts = shared(CONNECTORS_KEY)?.accounts ?? null, { btn, link } = ui, f = this.host.form;
    const ch = this.waits(a), was = ch ? SF.savedDraft(this.raw) : null, g = green(t);
    const head = (id, text) => div().id(id).mt(20).mb(8).text_size(12).text_color(t.muted).child(text);
    const bad = (id, text) => div().id(id).mt(6).text_size(12).text_color(t.blocked).child(text);
    const asst = this.host.isAssistant(a), does = SF.doesWords(s, asst ? { morning: this.host.spaces.file?.by.morning !== false } : null), text = this.val("instruction"), wide = Math.max(30, Math.floor((Math.min(this.rightW(), 728) - 72) / 7.2));
    const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0);
    const tall = Math.max(120, lines * 21 + 26), marks = Boolean(ch?.fields.includes("instruction")) && !this.editing && !this.dirty.instruction && !this.err.instruction;
    const said = ch ? SF.doesParts(s, was) : [], quiet = ch ? ch.fields.filter((k) => !["instruction", "cadence", "hours", "until"].includes(k)) : [];
    const words = (k, x) => (k === "engine" ? this.host.engineLine(a.ws, x.engine) : SF.fieldWords(k, x));
    const out = [div().id("setup-does-head").mb(8).text_size(12).text_color(t.muted).child("What it does"),
      said.some((p) => p.was) ? h_flex().id("setup-does").flex_wrap().text_size(14).font_semibold().children(said.flatMap((p, i) => {
        // A word at a time, so it wraps as text does; what follows a part (", " or ".") stays on its last word.
        const end = i === said.length - 1 ? "." : said[i + 1].text.startsWith(",") ? "," : "", main = p.text.replace(/^,? /, "");
        const run = (x, el) => x.split(" ").map((word) => el(div().whitespace_nowrap()).child(`${word} `));
        return [...run(main + (p.was ? "" : end), (el) => el.text_color(p.was ? g : t.foreground)), ...(p.was ? run(`(was ${p.was})${end}`, (el) => el.font_normal().text_color(t.muted)) : [])];
      }))
        : div().id("setup-does").text_size(14).font_semibold().child(does.does),
      div().id("setup-then").mt(3).text_size(12.5).text_color(t.muted).child(does.then),
      ...quiet.map((k) => h_flex().id(`setup-now-${k}`).mt(3).flex_wrap().text_size(12.5).child(`${SF.fieldName(k)}: `).child(div().text_color(g).child(words(k, d))).child(div().text_color(t.muted).child(` (was ${words(k, was)})`))),
      ...(a.stranded ?? []).filter(() => !ch?.fields.some((k) => k === "hours" || k === "summaries")).map((x) => div().id(`setup-stranded-${x.kind}`).mt(3).text_size(12.5).text_color(t.working).child(`The ${x.kind} ${!asst ? "recap" : x.kind === "morning" ? "message" : "summary"} at ${x.time} is outside its hours, so it never comes. Change it under Details.`)),
      head("setup-instr-head", "Instructions"),
      marks ? this.marked(t, was.instruction, d.instruction) : div().id("setup-instr").h(tall).child(Textarea.new(this.boxes.instruction).size_full().p(10).rounded(8).border_1().border_color(this.err.instruction ? t.blocked : t.input).bg(t.background).text_size(13).text_color(t.foreground))];
    if (marks) out.push(div().id("setup-marks").mt(4).text_size(11.5).text_color(t.muted).child("Green lines are new, struck ones go when you save. Click to edit."));
    if (text.length > INSTRUCTION_MAX - 400) out.push(div().id("setup-instr-count").mt(4).text_size(11.5).text_color(text.length > INSTRUCTION_MAX ? t.blocked : t.muted).child(`${text.length} of ${INSTRUCTION_MAX} characters`));
    if (this.err.instruction) out.push(bad("setup-instr-err", this.err.instruction));
    if (this.conflict) out.push(this.conflictPart(t, ui));
    out.push(div().id("setup-fixed").mt(8).text_size(12).text_color(t.muted).child(FIXED));
    out.push(head("setup-reads-head", "What it reads"));
    if (!s.reads.length) out.push(div().id("setup-reads-none").text_size(12.5).text_color(t.muted).child("Nothing yet. Say in the chat what to read, or add it here."));
    const twice = SF.twice(s), named = twice.length ? [...new Set((this.raw?.sources ?? []).filter((x) => twice.includes(x.id)).map((x) => x.title))].join(" and ") : "";
    if (twice.length) out.push(div().id("setup-twice").mb(6).text_size(12).text_color(t.blocked).child(named ? `${named}: ${SF.TWICE}` : SF.TWICE));
    const form = f ? this.host.drawForm(t, a, ui, (fields, what, cx) => (fields.source ? this.drafted(fields, cx) : this.host.send({ ws: a.ws, agent: a.id, ...fields }, what, cx))) : null;
    s.reads.forEach((r, i) => { out.push(this.row(t, a, r, i, conns, accounts, q, ui, ch)); if (form && f.edit === r.id) out.push(form); });
    (ch?.dropped ?? []).forEach((sid, i) => out.push(this.goneRow(t, a, sid, i, conns, ui)));
    if (form && !f.edit) out.push(form);
    if (this.err.reads) out.push(bad("setup-reads-err", this.err.reads));
    if (!form) out.push(this.adding ? h_flex().id("setup-add-kinds").mt(10).gap(8).flex_wrap().items_center().children([["slack", "Slack"], ["github", "GitHub"], ["googlecalendar", "Google Calendar"], ["gmail", "Gmail"], ["markdown", "Markdown file"], ["custom", "Custom command"], ["build", "Build with an agent"]]
      .map(([k, label]) => btn(`setup-add-${k}`, label, false, (cx) => this.add(a, k, cx))))
      : h_flex().mt(10).child(link("setup-add", "Add something to read", (cx) => { this.adding = true; cx.notify(); })));
    if (asst) out.push(...this.host.write.draw(t, a, ui));
    const above = out.length, table = showsCost(a) ? costTable(t, a, { assistant: asst, room: Math.min(this.rightW(), 728) - 48, h: this.host, ui, started: this.started.draw(t, a, ui) }) : [];
    if (asst) out.push(...this.host.uses.draw(t, a, ui), ...this.host.spaces.draw(t, a, ui), ...this.host.learned.draw(t, a, ui));
    out.push(h_flex().id("setup-details").mt(18).gap(8).items_center().cursor_pointer().on_click((_e, cx) => { this.details = !this.details; cx.notify(); })
      .child(div().w(12).text_size(12).text_color(t.muted).child(this.details ? "▾" : "▸")).child(div().text_size(13).font_medium().child("Details"))
      .when(!this.details, (el) => el.child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child("schedule, model and account, daily limit, notices, exactly what runs, plan usage"))));
    if (this.details) out.push(...this.detailsPart(t, a, ui));
    // One of the agents that run can be the assistant: made and stopped here, or from its menu in Agents.
    const mine = this.host.isAssistant(a);
    if (mine || runsChecks(a)) out.push(h_flex().id("setup-assistant").mt(18).gap(10).items_center().flex_wrap().child(link("setup-assistant-go", mine ? "Stop being the assistant…" : "Make it your assistant…", () => openOverlay(assistantDialog(a, mine))))
      .child(div().flex_1().min_w(180).text_size(12).text_color(t.muted).child(mine ? "It goes back to its report." : "It keeps your tasks, and starts one of your agents on one when you press Start.")));
    return table.length ? [out.slice(0, above), table, out.slice(above)] : [out];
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
    const s = this.setup, d = s.draft, h = this.host, f = h.form, conns = this.conns(a.ws), asst = h.isAssistant(a);
    const head = (id, text) => div().id(id).mt(16).mb(6).text_size(12).text_color(t.muted).child(text);
    const box = (k, w) => h_flex().id(`setup-box-${k}`).w(w).h(28).px(8).flex_none().items_center().rounded(6).border_1().border_color(this.err[BOXES[k][0]] ? t.blocked : t.input).bg(t.background).child(Input.new(this.boxes[k]).w_full().text_size(12.5).text_color(t.foreground));
    const w = (text) => div().flex_none().text_size(12.5).child(text), line = (id, ...kids) => h_flex().id(id).mt(6).gap(8).items_center().flex_wrap().children(kids);
    const errs = (...fields) => fields.filter((x) => this.err[x]).map((x) => div().id(`setup-err-${x}`).mt(4).text_size(12).text_color(t.blocked).child(this.err[x]));
    const chip = (id, label, on, go) => ({ id, label, on, go });
    const out = [head("setup-when-head", "Schedule"),
      line("setup-when", w("From"), box("from", 64), w("to"), box("to", 64), h.chips(t, [chip("setup-weekdays", "Weekdays", d.hours.days !== "every", (cx) => this.set("hours", { ...d.hours, days: "weekdays" }, cx)), chip("setup-everyday", "Every day", d.hours.days === "every", (cx) => this.set("hours", { ...d.hours, days: "every" }, cx))])),
      line("setup-every", w("Check every"), box("cadence", 56), w("minutes"), w("until"), box("until", 150)), ...errs("hours", "cadence", "until"),
      line("setup-recaps", w(asst ? "Morning message at" : "Morning recap at"), box("morning", 64), w(asst ? "Evening summary at" : "Evening recap at"), box("evening", 64)), ...errs("summaries")];
    if (asst && !d.summaries.morning) out.push(div().id("setup-morning-note").mt(4).text_size(12).text_color(t.muted).child(`With no time, the morning message comes when its hours begin, at ${d.hours.from}.`));
    out.push(head("setup-engine-head", "Model and account"));
    if (f?.kind === "engine") out.push(v_flex().id("setup-engine-edit").p(12).rounded(8).bg(t.raised).children(h.enginePicker(t, a.ws, f.eng, "setup-eng", { link }))
      .child(h_flex().mt(12).gap(8).child(btn("setup-engine-save", "Use this", false, (cx) => this.edit({ op: "field", field: "engine", value: f.eng, was: d.engine }, cx, () => h.closeForm(cx)))).child(btn("setup-engine-close", "Cancel", false, (cx) => h.closeForm(cx)))));
    else out.push(line("setup-engine", div().flex_1().min_w(0).text_size(12.5).child(h.engineLine(a.ws, d.engine)), link("setup-engine-change", "Change", (cx) => { h.closeForm(); h.form = { kind: "engine", eng: { ...d.engine } }; cx.notify(); })));
    if (showsCost(a)) out.push(div().id("setup-engine-kinds").mt(4).text_size(12).text_color(t.muted).child(`For all it does. The table above can set another model for each kind of work.${a.cost.runs.sorting?.provider === "claude" ? " With none named here, it sorts on Sonnet." : ""}`));
    const cannot = h.unsupported(a.ws, d.engine);
    if (cannot) out.push(div().id("setup-engine-cannot").mt(4).text_size(12).text_color(t.blocked).child(cannot));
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
        .child(mono(`${id}-page`, "Each check", `${v.limit} items, 64 KiB at most; stopped after ${m.connection ? "200 seconds" : "one minute"}`))
        .when(m.kind === "slack", (el) => el.child(mono(`${id}-replies`, "Replies", `Followed for 7 days after a message, in the newest ${this.host.slackThreads} threads across these conversations; a later reply in an older one isn't picked up, and the report says so at its foot. To find them, the first read also goes through the 7 days before its start; it hands over nothing written then`)))
        .child(mono(`${id}-command`, "Command", v.command)).child(mono(`${id}-folder`, "Folder", v.folder)).child(mono(`${id}-scope`, "Reads", v.scope)).child(mono(`${id}-script`, "Pinned", v.script))
        .when(v.secrets.length > 0, (el) => el.child(mono(`${id}-secrets`, "Secrets", v.secrets.join(", "))))
        .child(mono(`${id}-links`, "Links to", [...v.origins, ...v.folders.map((x) => `${x}/…`)].join(", ") || "Nothing")));
    });
    if (srcs.length) out.push(head("setup-usage-head", "Plan usage, estimated"), h.estimate(t, "setup-usage", usageEstimate({ hours: d.hours, cadence: d.cadence, sources: srcs.map((x) => x.src), dailyTurns: d.dailyTurns, othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) })));
    if (a.mode === "live") out.push(head("setup-mode-head", "Live"), line("setup-mode", div().flex_1().min_w(0).text_size(12.5).child("It alerts you. Back to trial keeps its report and goes on checking, and nothing alerts you."), link("setup-trial", "Back to trial", (cx) => h.send({ action: "mode", mode: "trial", ws: a.ws, agent: a.id }, "mode", cx))));
    out.push(div().h(14), h.removeLink(a, { link }));
    return out;
  }

  // An agent that runs: nothing at its foot until a change waits. One press saves exactly what this render shows.
  saveFoot(t, a, { btn, link }) {
    const ch = this.waits(a);
    if (!ch) return div(); // it runs since a moment ago: its files are read again on the next tick
    const busy = this.doing?.do === "commit" || this.queue.some((j) => j.do === "commit"), typing = Object.keys(this.dirty).length > 0;
    const box = (...kids) => v_flex().id("setup-foot").flex_none().px(24).py(14).gap(8).border_t(1).border_color(t.border).children(kids.filter(Boolean));
    const bad = this.err.foot ? div().id("setup-foot-err").text_size(12).text_color(t.blocked).child(this.err.foot) : null;
    if (this.damaged) return box(div().id("setup-why").text_size(12).text_color(t.blocked).child(`Its setup file is damaged (${this.damaged}). It was left as it is, and checks go on as they're saved.`));
    const undone = this.setup.undo && !typing && !this.acting() ? h_flex().id("setup-discarded").gap(10).items_center().text_size(12).child(div().text_color(t.muted).child("Discarded.")).child(link("setup-undo", "Undo", (cx) => this.undiscard(cx))) : null;
    if (!ch.any && !typing) return bad || undone ? box(bad, undone) : this.saved ? box(div().id("setup-saved").text_size(12).text_color(t.muted).child(`Saved at ${this.host.hhmm(this.saved)}. Its next check uses this.`)) : div();
    const s = this.setup, saved = (r) => (a.sources ?? []).find((x) => x.id === r.sid), stay = s.reads.filter((r) => !r.pick), fixed = stay.filter((r) => ch.reads[r.id] === "approve" && !saved(r)?.view.pinned);
    const why = this.whyNot(s, a) ?? (!ch.own && fixed.length === Object.keys(ch.reads).length && fixed.length ? `${saved(fixed[0]).title} can't be approved: ${saved(fixed[0]).view.script}. Change it, or take it out.` : null);
    const shown = SF.shownOf(s, Object.fromEntries(stay.map((r) => [r.id, saved(r)?.view.pinned ? saved(r).view.identity : null])));
    const words = ch.approve ? "Approve and save" : "Save";
    return box(this.changedPart(t, "saved"), bad, undone, h_flex().gap(10).items_center()
      .child(div().id("setup-why").flex_1().min_w(0).text_size(12).text_color(t.muted).child(why ?? (s.changed.length ? `Press again to ${ch.approve ? "approve and save" : "save"} it as it is now.` : ch.approve ? newReads(this.changedReads(a, ch)) : SAME_READS)))
      .when(ch.own || typing, (el) => el.child(btn("setup-discard", "Discard", false, (cx) => this.discard(cx), { off: busy })))
      .child(btn("setup-save", busy ? steady("Saving…", words) : steady(words, "Saving…"), true, (cx) => { this.err.foot = null; this.queue.push({ do: "commit", shown, running: true }); this.step(cx); cx.notify(); }, { off: Boolean(why) || busy })));
  }
  // The change dropped, with what was being typed: what's saved is shown again. Undo brings both back, from the setup
  // file, where the store keeps them.
  discard(cx) {
    if (this.acting()) return;
    const typed = Object.fromEntries(Object.entries(this.dirty).map(([f, d]) => [f, { value: this.valueOf(f), boxes: this.boxesOf(f).map((k) => [k, this.val(k)]), was: d.was }]));
    this.queue = this.queue.filter((j) => !j.field); this.dirty = {}; this.err = {}; this.conflict = null; this.editing = false;
    this.host.closeForm(cx);
    this.sync();
    this.queue.push({ do: "edit", x: { op: "discard" }, typed });
    this.step(cx);
    cx.notify();
  }
  undiscard(cx) {
    if (this.acting() || !this.setup.undo) return;
    const typed = this.setup.undo.typed ?? {};
    this.err.foot = null;
    this.queue.push({ do: "edit", x: { op: "undo" }, typed, then: () => this.retype(typed, true) });
    this.step(cx);
    cx.notify();
  }
  // A Discard or an Undo is under way: a second press waits for it.
  acting() { return dropping(this.doing) || this.queue.some(dropping); }
  // Typed text back in its boxes, not saved yet. rebase: what it's a change from is what the restored setup says, read
  // next. A field typed in again meanwhile keeps that.
  retype(typed, rebase) {
    this.syncing = true;
    try {
      for (const [field, x] of Object.entries(typed ?? {})) {
        if (this.dirty[field]) continue;
        for (const [k, v] of x.boxes ?? []) this.boxes[k]?.set_value(v);
        this.dirty[field] = { was: rebase ? this.setup.draft[field] : x.was, at: Date.now(), stuck: false, ...(rebase ? { rebase: true } : {}) };
      }
    } finally { this.syncing = false; }
  }
  changedPart(t, done) {
    const l = this.setup.changed;
    return l.length ? v_flex().id("setup-changed").gap(3).text_size(12.5).child(div().font_medium().child(`Something changed since you looked, so nothing was ${done}.`)).children(l.map((x) => div().text_size(12).text_color(t.muted).child(x))) : null;
  }
  // Why its one press is off now (null: it can be pressed).
  whyNot(s, a) {
    const stuck = Object.keys(this.dirty).find((k) => this.dirty[k].stuck), saving = Object.keys(this.dirty).length > 0 || this.queue.length > 0 || (this.doing && this.doing.do !== "commit");
    return this.damaged ? `Its setup file is damaged (${this.damaged}). It was left as it is.` : stuck ? `${this.err[stuck] ?? "A change isn't saved"}.`.replace(/\.\.$/, ".") : SF.readyWhy(s, { conns: this.conns(a.ws), answering: this.changing(), a: this.raw }) ?? (saving ? "Saving your change…" : null);
  }

  foot(t, a, { btn }) {
    const s = this.setup, starting = this.doing?.do === "commit" || this.queue.some((j) => j.do === "commit"), why = this.whyNot(s, a), changed = this.changedPart(t, "approved");
    // What a press approves is what this render shows: the drafted setup, and each read as Herdr built or saved it.
    const shown = SF.shownOf(s, Object.fromEntries(s.reads.filter((r) => !r.pick).map((r) => [r.id, (a.sources ?? []).find((x) => x.id === r.sid)?.view?.identity ?? null])));
    return v_flex().id("setup-foot").flex_none().px(24).py(14).gap(8).border_t(1).border_color(t.border)
      .when(Boolean(changed), (el) => el.child(changed))
      .when(Boolean(this.err.foot), (el) => el.child(div().id("setup-foot-err").text_size(12).text_color(t.blocked).child(this.err.foot)))
      .child(h_flex().gap(14).items_center()
        .child(div().id("setup-why").flex_1().min_w(0).text_size(12).text_color(t.muted).child(why ?? (s.changed.length ? "Press again to approve it as it is now." : approves(s.reads.map((r) => this.readNamed(r, a, this.conns(a.ws)))))))
        .child(btn("setup-approve", starting ? steady("Starting…", "Approve and start trial") : steady("Approve and start trial", "Starting…"), true, (cx) => { this.err.foot = null; this.queue.push({ do: "commit", shown, running: false }); this.step(cx); cx.notify(); }, { off: Boolean(why) || starting })));
  }

  rightW() { return this.narrow() ? this.width : Math.max(320, (this.width || 1100) - this.chatW()); }
  chatW() { return this.narrow() ? this.width : Math.round(Math.max(280, Math.min(432, (this.width || 1100) * 0.42))); }
  // Its name, where it stands, and on one that runs the presses that are about running it.
  title(t, def, a, { btn, link }) {
    const h = this.host, runs = Boolean(a) && runsChecks(a), busy = Boolean(h.pending), name = runs ? a.name : this.setup?.draft.name ?? a?.name;
    const send = (fields, cx) => h.send({ ws: a.ws, agent: a.id, ...fields }, "run", cx);
    const watch = (a?.watchStates ?? [])[0] ?? null, off = runs && (a.paused || watch?.state === "paused" || watch?.state === "stopped"), srcs = a?.sources ?? [];
    const state = !a ? null : runs ? (a.paused || watch?.state === "paused" ? "Paused" : watch?.state === "stopped" ? "Stopped" : watch?.state === "expired" ? "Ended" : a.mode === "live" ? "Live" : "Trial")
      : "Not started";
    const noCheck = off ? "It's paused. Resume it first." : watch?.state === "expired" ? "It has ended. Change when it ends in Setup, under Details." : !srcs.some((s) => s.view.approved) ? "Nothing it reads is approved." : null;
    // What it costs sits before the buttons. Without the room for that, it has a line of its own: the name comes first.
    const words = !a ? null : h.isAssistant(a) ? [state === "Live" ? null : state, h.lookedWords(a).split(". ")[0].replace(/\.$/, "")].filter(Boolean).join(" · ") || state : state;
    const cost = a ? costLine(t, a, (cx) => this.toCost(a, cx)) : null, taken = 110 + (words ?? "").length * 6.4 + (runs ? 185 + (a.mode === "trial" ? 80 : 0) : 0);
    const beside = Boolean(cost) && (this.width || 1100) - taken - cost.long >= Math.min(200, String(name ?? "").length * 8.5);
    return v_flex().id("setup-top").flex_none().border_b(1).border_color(t.border).child(h_flex().id("setup-title").h(52).px(20).gap(10).flex_none().items_center()
      .child(h.renameIn ? h_flex().id("always-rename").w(this.narrow() ? 160 : 260).h(30).px(8).items_center().rounded(6).border_1().border_color(t.accent).bg(t.background).child(Input.new(h.renameIn).w_full().text_size(14).text_color(t.foreground))
        : div().id("setup-name").min_w(0).truncate().text_size(15).font_semibold().child(a ? name : "New always-on agent"))
      .when(Boolean(h.renameIn), (el) => el.child(btn("always-rename-save", "Save", false, (cx) => h.rename(a, cx), { off: busy })))
      .when(Boolean(a) && !h.renameIn, (el) => el.child(div().id("setup-state").flex_none().text_size(12).text_color(t.muted).child(words)).child(link("always-rename-open", "Rename", (cx) => h.openRename({ ...a, name }, cx))))
      .child(div().flex_1())
      .when(beside, (el) => el.child(div().flex_none().child(cost.el)))
      .when(runs, (el) => el.child(btn("always-check-now", "Check now", false, (cx) => send({ action: "check-now" }, cx), { off: busy || Boolean(noCheck), why: noCheck }))
        // Resume starts whichever is held: the agent, or (paused before setup by chat) its watch.
        .child(off ? btn("always-resume", "Resume", false, (cx) => send({ action: "pause", paused: false, watch: watch?.id }, cx), { off: busy })
          : btn("always-pause", "Pause", false, (cx) => send({ action: "pause", paused: true }, cx), { off: busy }))
        .when(a.mode === "trial", (el2) => el2.child(btn("always-live", "Go live", false, (cx) => send({ action: "mode", mode: "live" }, cx), { off: busy || !srcs.some((s) => s.view.approved), why: "Nothing it reads is approved.", tip: "From then on it alerts you. Its report stays, and nothing in it is sent again." })))))
      .when(Boolean(cost) && !beside, (el) => el.child(h_flex().id("setup-cost").px(11).pb(8).mt(-6).child(cost.el)));
  }
  // The tabs, with a dot on Setup while a change waits there or something it reads needs a look.
  tabs(t, a) {
    const view = this.view(a), look = (this.waits(a)?.any ?? a.setup?.change) || (runsChecks(a) && ((a.sources ?? []).some((s) => !s.view.approved || (s.lastError && s.gap !== false)) || (a.stranded ?? []).length > 0 || (this.setup && SF.twice(this.setup).length > 0)));
    return h_flex().id("always-tabs").h(40).px(24).gap(20).flex_none().items_end().border_b(1).border_color(t.border).children(this.tabsOf(a).map((k) => h_flex().id(`always-tab-${k}`).h(40).gap(6).flex_none().items_center().cursor_pointer()
      .border_b(2).border_color(view === k ? t.foreground : t.canvas).text_size(12.8).font_medium().text_color(view === k ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { if (view !== k) { this.host.show(k); cx.notify(); } }).child({ chat: "Chat", report: this.host.isAssistant(a) ? "Tasks" : "Report", setup: "Setup" }[k])
      .when(k === "setup" && Boolean(look), (el) => el.child(div().id("always-tab-dot").size(6).flex_none().rounded_full().bg(t.working)))));
  }
  render(t, def, a, shell, ui) {
    if (!this.o) return shell; // until the next tick opens it
    const o = this.o, h = this.host, { btn } = ui, runs = Boolean(a) && runsChecks(a), narrow = this.narrow();
    const first = !this.setup || (!runs && this.setup.rev === 0 && !this.setup.reads.length && !this.setup.draft.instruction && !this.turns().some((m) => m.role === "agent"));
    const q = this.question(o.ws), view = a ? this.view(a) : narrow ? "chat" : "setup", tabs = Boolean(a) && this.tabsOf(a).length > 1;
    ui = { ...ui, main: btn, btn: (id, label, _main, go, o) => btn(id, label, false, go, o) }; // one filled button on the page: the setup's press
    const scroll = (id, handle, parts) => v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(handle).children(parts.map((kids, i) => v_flex().flex_none().w_full().max_w(728).px(24).pt(i ? 0 : 18).pb(i === parts.length - 1 ? 24 : 0).children(kids)));
    // Nothing set up yet: an agent can be removed from here all the same.
    const empty = first || !a || !Object.keys(this.boxes).length, removing = Boolean(a) && h.form?.kind === "remove";
    const nothing = v_flex().id("setup-empty").flex_1().items_center().justify_center().px(40).child(v_flex().max_w(300).gap(12).child(div().text_size(12.5).text_color(t.muted).child(runs ? "Reading its setup…" : EMPTY))
      .when(Boolean(a && this.setup) && !removing, (el) => el.child(h.removeLink(a, ui))));
    const right = view === "setup" && !empty ? this.right(t, a, q, ui) : [];
    this.costAt = right.length > 1 ? 1 : null;
    const side = view === "chat" ? [this.chat(t, o, a, this.chatW(), q, ui)]
      : view === "report" ? [scroll("always-scroll", h.scroll, [h.reportSide(t, a, ui)])]
        : [empty ? nothing : scroll("setup-scroll", this.rightScroll, right),
          ...(removing ? [h.removeFoot(t, a, { btn, busy: Boolean(h.pending) })] : empty ? [] : [runs ? this.saveFoot(t, a, { btn, link: ui.link }) : this.foot(t, a, { btn })])];
    return shell.child(this.title(t, def, a, ui)).when(Boolean(ui.noteEl), (el) => el.child(ui.noteEl)).child(h_flex().id("setup-body").flex_1().min_h(0).items_stretch()
      .on_size_change((size, cx) => { const z = Number(settings()?.zoom) || 1, w = Math.round(size.width / z), h = Math.round(size.height / z); if (w !== this.width || h !== this.height) { this.width = w; this.height = h; cx.notify(); } })
      .when(!narrow, (el) => el.child(this.chat(t, o, a, this.chatW(), q, ui)))
      .child(v_flex().id("setup-right").flex_1().min_w(0).h_full().when(tabs, (el) => el.child(this.tabs(t, a))).children(side)));
  }
}
