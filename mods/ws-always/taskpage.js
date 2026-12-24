// The assistant's Tasks, in place of an always-on agent's report: its groups, one task open at a time, and Start's card.
// main.js (host) lends it the presses' way to the switcher, the links and the chips. The rules, and every word about a
// task, are assistfacts.js'; how many rows are drawn is alwayslistfacts.js'.
//
// The tasks are read from the assistant's own files when shared state says they changed (tasks.json, and the open task's
// texts), never in render. What a press hands over that's long goes in a private file named by the press's id.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, home, readTextFile, writeTextFile, terminals, exec, window } from "herdr";
import { tasksPath, parseTasks, bodyPath, parseBody, handPath, rowsOf, stateWords, nextOf, aboutOf, dotOf, agoWords, agentFor, startText, againView, againText, wantsAgain, presetMark, isOpen, branchOf, CLOSING, CARD_CLOSING, START_MAX, REPLY_TEXT_MAX, canAnswer, offersReply, isWriting, pressedElsewhere } from "./assistfacts.js";
import { cleanPicks } from "./usesfacts.js";
import { ReplyCard } from "./replycard.js";
import { NoCard } from "./learncard.js";
import { FoundCard, foundView } from "./foundcard.js";
import { lookOf, holdOf, modelsGone } from "./assistlook.js";
import { tasksDraw, tasksShown, listDraw, TASKS_OPEN } from "./alwayslistfacts.js";

const ACT_KEY = "workspaces.notifications.act"; // the switcher's asks from a click (notif.js), shared with Needs you
const WORDS_MS = 20e3;     // how old the words with a time in them get
const START_MS = 90e3;     // a start may look a program up in the person's shell first
const ANSWER_MS = 100e3;   // an answer waits up to a minute for a draft in its agent's box
const PRS_MS = 2000;       // how often a card's pull request is looked at (the switcher reads them)
const LINES_SHOWN = 150;   // of an answer; the rest is in its agent's tab
const MESSAGE_SHOWN = 700; // characters of each message on a task; its link has the whole
const GROUPS = [["needs", "Needs you"], ["suggested", "Suggested"], ["working", "Working on it"], ["done", "Done"]];
// Both words of a button that changes them, so it keeps its width.
const steady = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";
const whose = (n) => `${n}${/s$/i.test(n) ? "'" : "'s"}`;
const upper = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
// Its lines stay one text: an element for each of 150 lines took a third of the whole page's draw.
const lines = (text) => { const l = String(text ?? "").split("\n"); return { shown: l.slice(0, LINES_SHOWN).join("\n"), more: Math.max(0, l.length - LINES_SHOWN) }; };
const linkName = (u) => { const pr = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/.exec(u); const s = pr ? `${pr[1]} #${pr[2]}` : u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""); return s.length > 60 ? `${s.slice(0, 59)}…` : s; };

export class TaskPage {
  constructor(host) { this.host = host; this.mine = new ReplyCard(this); this.found = new FoundCard(this); this.no = new NoCard(this); this.start = null; this.reply = null; this.gits = new Map(); this.prsAt = 0; this.away = null; this.notes = new WeakSet(); this.clear(); }
  // Another page is shown: what was typed on this one's tasks is there again when it's back, as after ⌘⇧A twice.
  leave() {
    if (!this.key) return this.clear();
    const { key, kept } = this;
    this.close();
    this.clear();
    this.left = { key, kept };
  }
  clear() {
    this.mine.clear();
    this.no.clear();
    this.start?.box.release();
    this.reply?.box.release();
    Object.assign(this, { reply: null, key: null, rev: null, file: null, damaged: null, reading: false, groups: null, today: 0, wordsAt: 0, openId: null, body: null, bodyOf: null, start: null, wants: null, kept: new Map(), err: null, pressed: this.host.pending ? this.pressed : null, opened: null, doneOpen: false, prs: {}, ticked: null, moved: null, did: null });
  }
  row(id) { return id && this.file && Object.hasOwn(this.file.tasks, id) ? this.file.tasks[id] : null; }

  // --- reading (outside render) ---

  tick(cx, a) {
    const s = this.host.asst, key = this.host.isAssistant(a) ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { const wanted = this.wanted; this.clear(); this.key = key; this.wanted = wanted; if (key && this.left?.key === key) this.kept = this.left.kept; }
    this.a = a;
    this.mine.tick();
    if (key) this.lookGit(cx);
    if (!key || this.reading) return;
    if (this.rev !== s.rev || (s.damaged ?? null) !== this.damaged) this.read(cx, a);
    else if (this.openId && this.bodyOf !== this.nameOfBody()) this.read(cx, a);
    else if (this.groups && (this.prsMoved() || Date.now() - this.wordsAt > WORDS_MS)) { this.lay(); cx.notify(); }
  }
  // The pull requests of the tasks' cards as the switcher last read them (shared "workspaces.prs", by the card's file): the same
  // the board shows. True when one changed.
  prsMoved() {
    if (Date.now() - this.prsAt < PRS_MS) return false;
    this.prsAt = Date.now();
    const cards = Object.values(this.file?.tasks ?? {}).filter((r) => r.run?.card?.pr && isOpen(r)).map((r) => r.run.card), all = cards.length ? shared("workspaces.prs") ?? {} : {};
    const now = Object.fromEntries(cards.map((c) => [c.file, all[c.file]?.url === c.pr || !all[c.file]?.url ? all[c.file] ?? null : null])), moved = JSON.stringify(now) !== JSON.stringify(this.prs);
    this.prs = now;
    return moved;
  }
  // --- Start's branch ---
  folderOf(s) { return s?.ws ? (String(s.project ?? "").startsWith("/") ? s.project : (this.def(s.ws)?.folders ?? []).find((f) => s.project && base(f) === s.project)) || this.def(s.ws)?.root || this.def(s.ws)?.folders?.[0] || null : null; }
  def(ws) { return this.host.defs().find((d) => d.id === ws) ?? null; }
  // Whether the folder shown is in git, asked once for each while a Start card is open.
  lookGit(cx) {
    const f = this.folderOf(this.start);
    if (!f || this.gits.has(f)) return;
    this.gits.set(f, null);
    cx.spawn(async (cx) => {
      const r = await exec("git", ["-C", f, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { timeout: 15000 }).catch(() => null);
      this.gits.set(f, r?.code === 0);
      cx.notify();
    });
  }
  // What the card says about a branch now: { on, can, why, wait }.
  branch(s) {
    const def = this.def(s.ws), f = this.folderOf(s), git = this.gits.get(f) ?? null, board = shared("workspaces.settings")?.features?.board !== false;
    return { ...branchOf({ kind: s.kind, board, git, picked: s.branch, name: def?.name ?? def?.id, place: base(f) }), wait: Boolean(def && board && git === null && s.kind === "code") };
  }
  nameOfBody() { const r = this.row(this.openId); return r ? `${r.id}.${r.body}` : null; }
  read(cx, a) {
    this.reading = true;
    const key = this.key, rev = this.host.asst.rev, damaged = this.host.asst.damaged ?? null;
    cx.spawn(async (cx) => {
      try {
        if (this.rev !== rev || damaged !== this.damaged || !this.file) {
          const text = await readTextFile(tasksPath(home(), a)).catch(() => null);
          if (this.key !== key) return;
          const file = parseTasks(text);
          this.damaged = damaged;
          this.rev = rev;
          const was = this.row(this.openId);
          if (!file.corrupt) this.file = file;
          this.lookMoved(was, this.row(this.openId));
        }
        // Opened from Needs you, a notice or a link: that task, by its own id or its finding's.
        if (this.wanted && this.file) { const id = [this.wanted, `f-${this.wanted}`].find((x) => this.row(x)); this.wanted = null; if (id) this.open(id, a); }
        const r = this.row(this.openId);
        if (this.openId && !r) this.close();
        if (r) {
          const name = this.nameOfBody(), text = name === this.bodyOf ? null : await readTextFile(bodyPath(home(), a, r)).catch(() => null);
          if (this.key !== key) return;
          if (name !== this.bodyOf && this.openId === r.id) { this.body = parseBody(text); this.bodyOf = name; this.said = lines(this.body?.result?.text || this.body?.question?.text); }
          if (this.openId === r.id) this.settle(r, cx);
        }
        this.lay();
      } finally { this.reading = false; cx.notify(); }
    });
  }
  // The open task changed, and not by a press here: said on it, when that was a press in another window or something is being
  // typed. A Start card still on the workspace the task had goes along to the new one.
  lookMoved(was, r) {
    if (!was || !r || was.id !== r.id || was.rev === r.rev || (this.did?.id === r.id && this.did.rev === r.rev) || (this.host.pending && this.pressed === r.id)) return;
    const st = this.start?.id === r.id ? this.start : null, typed = (st && st.box.value() !== st.first) || (this.reply?.id === r.id && this.reply.box.value().trim());
    const there = pressedElsewhere(was, r);
    if (there || typed) this.moved = { id: r.id, text: there ? "This changed in another window" : "This changed while you were writing" };
    if (st && r.ws && (st.ws ?? null) === (was.ws ?? null) && (st.project ?? null) === (was.project ?? null) && (r.ws !== was.ws || r.project !== was.project)) { Object.assign(st, { ws: r.ws, project: r.project, menu: null }); this.pickAgent(null); }
  }
  // The open task as it is now, against what its card was made for.
  settle(r, cx = null) {
    this.no.settle(r, this.body, cx);
    this.settleReply(r);
    this.mine.settle(this.a, r, this.body);
    const st = this.start, can = r.state === "suggested" || r.state === "needs";
    if (st && (!can || (st.rev !== r.rev && r.why === "failed" && r.run?.n !== st.n))) { this.keep(); this.drop(); }
    else if (st) st.rev = r.rev;
    if (can && !this.start && this.body && (this.wants === r.id || (r.state === "suggested" && r.why !== "which" && !offersReply(r) && !this.mine.box))) this.makeStart(r);
    if (this.wants === r.id) this.wants = null;
  }
  // The box an answer is written in: there while its agent waits. On a question at once; on an answer that doesn't say how it
  // went when Answer is pressed, or when one couldn't be delivered. What was typed stays while the box is gone.
  settleReply(r) {
    const q = this.body?.question, can = canAnswer(r, this.body) && !q?.menu;
    if (this.reply && (!can || this.reply.id !== r.id)) this.dropReply();
    if (!can || this.reply || !(r.why === "ask" || q?.draft)) return;
    this.makeReply(r);
  }
  makeReply(r) {
    const key = `reply/${r.id}`, box = TextareaState.new({ value: this.kept.get(key) ?? this.body?.question?.draft ?? "", rows: 2, placeholder: "Your answer" });
    box.on("change", (_e, cx) => { this.err = null; cx.notify(); });
    box.on("submit", (e, cx) => { if (!e?.shift) this.sendAnswer(null, cx); });
    this.reply = { id: r.id, box };
  }
  dropReply() {
    if (!this.reply) return;
    const key = `reply/${this.reply.id}`, v = this.reply.box.value();
    if (v.trim()) this.kept.set(key, v); else this.kept.delete(key);
    this.reply.box.release();
    this.reply = null;
  }
  // The rows to draw and their words, worked out once for many renders.
  lay() {
    if (!this.file) return;
    this.prsMoved();
    const now = Date.now(), names = new Map(this.host.defs().map((d) => [d.id, d.name ?? d.id])), all = rowsOf(this.file, { shown: tasksShown(this.opened) }), today = new Date(now).toDateString();
    const words = (r) => ({ r, about: aboutOf(r, { now, nameOf: (id) => names.get(id) ?? id, who: (x) => this.host.who(x), prOf: (c) => this.prs[c.file] ?? null }), dot: dotOf(r), next: nextOf(r) });
    const g = tasksDraw(all, this.opened);
    this.groups = Object.fromEntries(Object.entries(g).map(([k, x]) => [k, { ...x, rows: x.rows.map(words) }]));
    this.names = names;
    this.today = Object.values(this.file.tasks).filter((r) => r.state === "done" && new Date(r.doneAt).toDateString() === today).length;
    // An open task its group doesn't draw (further down, or opened from elsewhere) is drawn on top of it.
    const r = this.row(this.openId);
    this.shown = r ? words(r) : null;
    if (r?.state === "away") this.shown.about = "Put away. It won't come back.";
    const said = this.start && r && this.body ? againView(r, this.body, now) : null, cut = (s) => (s?.length > MESSAGE_SHOWN ? `${s.slice(0, MESSAGE_SHOWN)}…` : s)?.replace(/\s*\n\s*/g, " ");
    this.again = said && { ...said, was: cut(said.was), now: cut(said.now), text: said.use ? againText(r, this.body) : null };
    this.wordsAt = now;
  }

  // --- what's open ---

  canTeach(id) { const r = this.row(id); return r?.state === "away" && !r.learned; }
  open(id, a, { start = false } = {}) {
    if (this.openId !== id) this.close();
    this.openId = id;
    this.err = null;
    if (start) this.wants = id;
    const r = this.row(id);
    if (r && this.bodyOf === this.nameOfBody()) this.settle(r); // its texts are there already
    if (r && !(r.seenAt >= r.updated) && this.host.switcherHere()) this.host.ask({ action: "task-seen", ws: a.ws, agent: a.id, task: id });
    this.lay();
  }
  // What was typed stays for the next time the card opens here.
  keep() { if (this.start && this.start.box.value() !== this.start.first) this.kept.set(this.start.id, this.start.box.value()); }
  drop() { this.start?.box.release(); this.start = null; this.gits.clear(); }
  close() { this.mine.clear(); this.no.clear(); this.found.clear(); this.ticked = null; this.keep(); this.drop(); this.dropReply(); this.moved = null; this.openId = null; this.body = null; this.bodyOf = null; this.said = null; this.shown = null; this.wants = null; this.allSpaces = false; }
  // Escape: the picker in the card first, then the card.
  escape() { if (this.start?.menu) this.start.menu = null; else this.close(); }

  // The workspaces a task can go to: all but those switched off for the assistant, and first those a check found likely.
  spaces(maybe = []) {
    const off = new Set(this.host.asst?.off ?? []), l = this.host.defs().filter((d) => !off.has(d.id)), first = maybe.map((id) => l.find((d) => d.id === id)).filter(Boolean);
    return [...first, ...l.filter((d) => !first.includes(d))];
  }
  presets(ws) { return ws ? this.host.presetsFor(ws) : []; }
  makeStart(r) {
    const first = startText(r, this.body), told = r.run ? this.body.start : null, box = TextareaState.new({ value: this.kept.get(r.id) ?? told ?? first, rows: 6 });
    box.on("change", (_e, cx) => { this.err = null; cx.notify(); });
    this.start = { id: r.id, rev: r.rev, n: r.run?.n ?? 0, ws: this.spaces().some((d) => d.id === r.ws) ? r.ws : null, project: r.project, maybe: r.maybe ?? [], kind: r.kind, branch: null, preset: null, mark: null, menu: null, picks: cleanPicks(this.body.uses), box, first: told ?? first };
    this.pickAgent(null);
    if (!this.start.ws) { this.start.project = null; this.start.menu = "in"; }
    // Whether its message was edited or deleted since: asked beside the card, which is ready as it is. Not host.send, which
    // takes one press at a time and would keep Start waiting.
    const a = this.a, src = (a?.sources ?? []).find((s) => s.id === r.refs[0]?.source);
    if (a && this.host.switcherHere() && wantsAgain(r, this.body, src)) this.host.ask({ action: "task-again", ws: a.ws, agent: a.id, task: r.id });
  }
  // The agent picked, as its setup is now: Start sends this mark, and one changed since is refused.
  pickAgent(name) {
    const s = this.start, l = this.presets(s.ws), board = s.kind === "code" ? this.def(s.ws)?.board?.agent : null;
    const p = l.find((x) => x.name === (name ?? s.preset)) ?? l.find((x) => x.name === agentFor(s.kind, l.map((y) => y.name), board)) ?? null;
    s.preset = p?.name ?? null;
    s.mark = p ? presetMark(p) : null;
  }

  // --- presses ---

  starting(ui, id) { return ui.busy && this.host.pending?.what === "task-start" && this.pressed === id; }
  send(a, r, action, cx, extra = {}, wait) {
    if (this.host.pending) return;
    this.err = null;
    this.pressed = r.id;
    this.host.send({ action, ws: a.ws, agent: a.id, task: r.id, rev: r.rev, ...extra }, action, cx, wait);
  }
  go(a, r, cx) {
    const s = this.start, text = s.box.value().trim();
    const what = { workspace: s.ws, project: s.project, branch: this.branch(s).on, preset: s.preset, mark: s.mark, text, uses: this.host.uses.handed(s) };
    this.hand(a, { id: r.id, rev: s.rev }, "task-start", what, START_MS, cx);
  }
  // The answer typed, or one of the quick ones.
  sendAnswer(quick, cx) {
    const r = this.row(this.openId), text = String(quick ?? this.reply?.box.value() ?? "").trim();
    if (!r || !this.a || !text || text.length > REPLY_TEXT_MAX || !canAnswer(r, this.body)) return;
    this.sent = { id: r.id, text };
    this.hand(this.a, r, "task-answer", { text, question: this.body?.question?.text ?? null }, ANSWER_MS, cx);
  }
  // The message a copied reply goes to.
  openAt(a, r, ref, cx) {
    if (this.host.pending) return;
    this.err = null;
    this.pressed = r.id;
    this.host.send({ action: "open-ref", ws: a.ws, agent: a.id, ...(ref.url ? { url: ref.url } : { source: ref.source, path: ref.path, line: ref.line }) }, "task-copy", cx);
  }
  // A press whose words go in a private file named by its id.
  hand(a, r, action, what, wait, cx) {
    if (this.host.pending || this.handing) return;
    const id = `${Date.now()}-ts-${Math.random().toString(36).slice(2, 9)}`;
    this.handing = true; // the file is written before the press is sent: a second press meanwhile does nothing
    this.err = null;
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify(what), null); this.send(a, r, action, cx, { id }, wait); }
      catch (e) { this.err = { id: r.id, text: `It couldn't be handed over: ${String(e?.message ?? e).slice(0, 120)}` }; }
      finally { this.handing = false; cx.notify(); }
    });
  }
  // A press's answer. Refused: said on the task, which is read again as it is now.
  answered(what, x, cx) {
    const id = this.pressed;
    this.rev = null;
    if (x.ok) { this.did = { id, rev: x.rev }; if (what !== "task-reply") this.moved = null; }
    if (what === "task-answer") this.answerSent(id, x.ok);
    if (what === "task-reply" && x.ok && this.mine.box?.id === id) this.mine.box.took = true;
    if (!x.ok) { this.ticked = null; this.err = { id, text: what === "task-copy" ? `It's copied, but its message didn't open. ${x.error || ""}`.trim() : x.error || "That didn't work" }; if (this.start?.id === id) this.pickAgent(this.start.preset); }
    else if (["task-start", "task-done", "task-back", "task-stop"].includes(what)) { if (this.openId === id) this.close(); if (what === "task-start") this.kept.delete(id); }
    this.lay();
    cx.notify();
  }
  // Delivered: its words go. Not delivered: they stay in the box, also a quick one's, unless something else is typed there.
  answerSent(id, ok) {
    const key = `reply/${id}`, text = this.sent?.id === id ? this.sent.text : "", box = this.reply?.id === id ? this.reply.box : null;
    this.sent = null;
    if (ok) { this.kept.delete(key); if (box?.value().trim() === text) box.set_value(""); if (this.openId === id) { this.dropReply(); this.close(); } return; }
    if (box) { if (!box.value().trim()) box.set_value(text); } else if (!this.kept.get(key)) this.kept.set(key, text);
  }
  // Its agent's tab, as a notice's click opens it (in another window, when that one shows its workspace).
  openTab(r, cx) {
    if (!(terminals() ?? []).some((x) => x.address === r.run.terminal)) { this.err = { id: r.id, text: "Its tab was closed" }; cx.notify(); return; }
    const now = Date.now(), q = (Array.isArray(shared(ACT_KEY)) ? shared(ACT_KEY) : []).filter((x) => x && now - (x.at ?? 0) < 15000);
    setShared(ACT_KEY, [...q, { action: "open", target: { kind: "tab", tab: r.run.tab }, from: "assistant", id: `${now}-as-${Math.random().toString(36).slice(2, 7)}`, at: now }].slice(-32));
  }

  // Its card on the workspace's board, as a link to a card anywhere opens it.
  openCard(r) {
    const now = Date.now(), q = (Array.isArray(shared(ACT_KEY)) ? shared(ACT_KEY) : []).filter((x) => x && now - (x.at ?? 0) < 15000), c = r.run.card;
    setShared(ACT_KEY, [...q, { action: "open", target: { kind: "action", name: `ws-switcher.show/board/${c.ws}/${c.id}` }, from: "assistant", id: `${now}-ac-${Math.random().toString(36).slice(2, 7)}`, at: now }].slice(-32));
  }

  // --- drawing ---

  draw(t, a, ui) {
    const n = this.groups?.needs.count ?? 0, out = [];
    if (this.damaged) return [div().id("tasks-damaged").text_size(12.5).text_color(t.blocked).child(`Its tasks file is damaged (${this.damaged}). Nothing reads it or writes over it, and no message is checked. To go on with it set aside, press Stop being the assistant in Setup, then make it your assistant again.`)];
    const look = lookOf(a, n);
    if (!this.groups) return [div().id("tasks-reading").text_size(12.5).text_color(t.muted).child("Reading its tasks…")];
    out.push(div().id("tasks-head").text_size(17).font_semibold().child(look.head));
    if (look.sub) out.push(div().id("tasks-looked").mt(3).text_size(13).text_color(look.tone === "bad" && n ? t.blocked : t.muted).child(look.sub));
    // What it does by itself waits for its account, which a check may not have met yet.
    const held = holdOf(a, this.file?.hold, this.host.accountOf(a));
    if (held) out.push(div().id("tasks-hold").mt(3).text_size(13).text_color(t.muted).child(held));
    for (const x of modelsGone(a, this.file?.noModel, this.host.accountOf(a))) out.push(h_flex().id(`tasks-model-${x.work}`).mt(3).gap(8).flex_wrap().items_center().text_size(13).text_color(t.muted).child(div().min_w(0).child(x.text)).child(ui.link(`tasks-model-${x.work}-go`, "Change the model", (cx) => this.host.page.toCost(a, cx, x.work))));
    // One press helps, or none. It's the page's filled button only while no task has that place.
    if (look.fix) out.push(h_flex().id("tasks-fix").mt(12).child(ui.main("tasks-fix-go", look.fix.label, !n && !this.openId, (cx) => this.host.fix(a, look.fix, cx), { off: ui.busy })));
    const partly = this.host.partly(t, a);
    if (partly.length) out.push(v_flex().id("tasks-gaps").mt(8).children(partly));
    const r = this.row(this.openId), drawn = Object.values(this.groups).some((g) => g.rows.some((x) => x.r.id === this.openId)), group = r && !drawn ? GROUPS.find(([k]) => k === (isOpen(r) || r.state === "away" ? this.groupOf(r) : "done"))?.[0] : null;
    for (const [k, name] of GROUPS) {
      const g = this.groups[k];
      if (!g.count && group !== k) continue;
      const fold = k === "done", shut = fold && !this.doneOpen && group !== k && !g.rows.some((x) => x.r.id === this.openId);
      const label = fold ? (this.today ? `Done today · ${this.today}` : `Done · ${g.count}`) : g.more || g.earlier ? `${name} · ${g.count}` : name;
      out.push(h_flex().id(`tasks-${k}-head`).mt(20).pb(4).gap(6).items_center().text_size(12).text_color(t.muted).child(label)
        .when(!shut, (el) => el.border_b(1).border_color(t.border))
        .when(fold, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.doneOpen = shut; if (!shut && this.openId && !isOpen(this.row(this.openId) ?? {})) this.close(); cx.notify(); }).child(shut ? "▸" : "▾")));
      if (shut) continue;
      if (g.earlier) out.push(this.moreLine(t, k, `Show ${Math.min(TASKS_OPEN, g.earlier)} earlier`, "earlier", ui));
      if (group === k) out.push(this.card(t, a, this.shown, ui));
      let day = null;
      g.rows.forEach((x, i) => {
        if (fold) { const d = new Date(x.r.doneAt).toDateString(); if (d !== day) { day = d; const w = agoWords(x.r.doneAt); out.push(div().id(`tasks-day-${i}`).mt(10).text_size(12).text_color(t.muted).child(/^at /.test(w) ? "Today" : upper(w.replace(/^on /, "")))); } }
        out.push(x.r.id === this.openId ? this.card(t, a, x, ui) : this.line(t, a, x, ui, k === "needs" && i === 0 && !this.openId));
      });
      if (g.more) out.push(this.moreLine(t, k, `${g.more} more`, "more", ui));
    }
    if (!group && GROUPS.every(([k]) => !this.groups[k].count)) out.push(div().id("tasks-none").mt(18).text_size(12.5).text_color(t.muted).child("What it finds for you to do shows up here."));
    return out;
  }
  // One that's just put away stays where it was, until its card closes.
  groupOf(r) { if (r.state === "away") return String(r.from ?? "").startsWith("needs") ? "needs" : "suggested"; return r.state === "needs" ? "needs" : r.state === "suggested" ? "suggested" : "working"; }
  moreLine(t, k, label, way, { link }) {
    return h_flex().id(`tasks-${k}-${way}`).py(9).child(link(`tasks-${k}-${way}-go`, label, (cx) => {
      const g = this.groups[k], end = way === "more" ? Math.min(g.count, (this.opened?.key === k ? g.count - g.more : 0) + TASKS_OPEN) : Math.max(TASKS_OPEN, g.earlier);
      this.opened = { key: k, end };
      this.lay();
      cx.notify();
    }));
  }
  dot(t, how) {
    const c = { ok: t.ansi2 ?? "#3fae6a", ask: t.working, bad: t.blocked, run: t.working, no: t.input }[how], ring = how === "run" || how === "no";
    const d = div().size(8).mt(6).flex_none().rounded_full();
    return ring ? d.border(1.5).border_color(c) : d.bg(c);
  }
  words(t, x) { return v_flex().flex_1().min_w(0).child(div().text_size(13.5).font_medium().child(x.r.title)).child(div().text_size(12.5).text_color(t.muted).child(x.about)); }
  error(t, id) { return this.err?.id === id ? div().id("task-err").mt(8).text_size(12.5).text_color(t.blocked).child(this.err.text) : null; }

  line(t, a, x, ui, first) {
    const r = x.r, id = `task-${r.id}`, err = this.error(t, r.id), open = (start) => (cx) => { this.open(r.id, a, { start }); cx.notify(); };
    const does = { pick: open(false), start: open(true), again: open(true), open: open(false), write: (cx) => this.send(a, r, "task-write", cx), stop: (cx) => this.send(a, r, "task-stop", cx), back: (cx) => this.send(a, r, "task-back", cx) }[x.next?.act];
    const starting = this.starting(ui, r.id), busy = starting || (ui.busy && ["stop", "back", "write"].includes(x.next?.act));
    // One element a line where there's no error to say: sixty of them are drawn at once.
    let row = h_flex().gap(11).items_start().child(h_flex().id(`${id}-open`).flex_1().min_w(0).gap(11).items_start().cursor_pointer().on_click((_e, cx) => open(false)(cx)).child(this.dot(t, x.dot)).child(this.words(t, x)));
    if (does) row = row.child(ui.main(`${id}-go`, starting ? steady("Starting…", x.next.label) : x.next.label, first, does, { off: busy }));
    return (err ? v_flex().child(row).child(err) : row).id(id).flex_none().py(11).border_b(1).border_color(t.border);
  }

  // The open task: what it is, then by where it stands: Which workspace, Start's card, or what there is to read.
  card(t, a, x, ui) {
    const r = x.r, st = this.start?.id === r.id ? this.start : null, err = this.error(t, r.id), f = this.body ? foundView(r, this.body) : null;
    if (r.state === "away") return this.cardOf(t, r, x, this.body ? this.no.draw(t, a, r, ui) : [div().id("task-reading").text_size(12.5).text_color(t.muted).child("Reading…")], err);
    // On every task that needs the person or is suggested: after the card's own buttons (foot).
    this.away = ["needs", "suggested"].includes(r.state) ? ui.link("task-away", "Not for me", (cx) => { if (!ui.busy) this.send(a, r, "task-away", cx); }) : null;
    // Something found: the pages it read are named beside the buttons, else in the part itself.
    const foot = Boolean(f?.claims.length) && !st && !r.run && r.state === "needs";
    const inner = !this.body ? [div().id("task-reading").text_size(12.5).text_color(t.muted).child(this.bodyOf ? "Its messages couldn't be read." : "Reading…")] : st ? this.startPart(t, a, r, st, ui) : r.why === "which" ? this.wherePart(t, a, r, ui) : this.lookPart(t, a, r, ui, f, foot ? this.found.link(ui, f) : null);
    if (this.away) inner.push(this.foot());
    return this.cardOf(t, r, x, [...(this.body ? [...this.refs(t, a, r, ui, !st), ...this.found.draw(t, ui, f, foot)] : []), ...inner, ...(foot ? this.found.list(t, ui, f) : [])], err);
  }
  cardOf(t, r, x, parts, err) {
    return v_flex().id("task-card").flex_none().my(8).px(15).pt(13).pb(15).rounded(9).bg(t.raised)
      .child(h_flex().id("task-card-head").gap(11).items_start().cursor_pointer().on_click((_e, cx) => { this.close(); cx.notify(); }).child(this.dot(t, x.dot)).child(this.words(t, x)))
      .when(this.moved?.id === r.id, (el) => el.child(div().id("task-moved").pl(19).mt(6).text_size(12.5).text_color(t.working).child(this.moved?.text ?? "")))
      .child(v_flex().pl(19).mt(8).children(parts).when(Boolean(err), (el) => el.child(err)));
  }
  // The messages it comes from: a link to each, and their words unless Start's box holds them.
  refs(t, a, r, { link }, quoted) {
    const texts = this.body?.texts ?? {}, name = (e) => this.host.who(e.by) ?? this.host.who(r.by);
    const to = (e, i) => { const words = `${e.where || "The message"} · ${this.host.when(Date.parse(e.at))}`; return e.url || e.path ? link(`task-ref-${i}`, words, (cx) => this.host.openRef(a, e.source, e, cx)) : div().id(`task-ref-${i}`).text_size(12.5).text_color(t.muted).child(words); };
    if (!quoted) return [h_flex().id("task-refs").mb(10).gap(12).flex_wrap().children(r.refs.map(to))];
    return r.refs.map((e, i) => {
      const said = String(texts[`${e.source}/${e.id}`] ?? "").trim(), cut = said.length > MESSAGE_SHOWN ? `${said.slice(0, MESSAGE_SHOWN)}…` : said;
      return v_flex().id(`task-said-${i}`).mb(12).pl(11).border_l(2).border_color(t.input).text_size(13).text_color(t.muted)
        .when(Boolean(cut), (el) => el.child(div().child(`${name(e) ? `${name(e)}: ` : ""}${cut.replace(/\s*\n\s*/g, " ")}`))).child(h_flex().child(to(e, i)));
    });
  }
  foot(...kids) {
    const all = kids.filter(Boolean), at = all.findIndex((k) => this.notes.has(k)), no = this.away;
    if (no) { all.splice(at < 0 ? all.length : at, 0, no); this.away = null; }
    return h_flex().id("task-foot").mt(12).gap(9).items_center().flex_wrap().children(all);
  }
  note(t, text) { const el = div().flex_1().min_w(180).text_size(12.5).text_color(t.muted).child(text); this.notes.add(el); return el; }
  label(t, id, text) { return div().id(id).mb(5).text_size(12).text_color(t.muted).child(text); }

  wherePart(t, a, r, ui) {
    const defs = this.spaces(r.maybe), likely = defs.filter((d) => (r.maybe ?? []).includes(d.id)), maybe = this.allSpaces ? [] : likely, list = listDraw(maybe.length ? maybe : defs);
    if (!defs.length) return [div().id("task-where").child("Every workspace is switched off for your assistant. Switch one on in Setup.")];
    return [div().id("task-where").mb(11).child(likely.length > 1 ? `It could be for ${likely.slice(0, -1).map((d) => d.name ?? d.id).join(", ")} or ${likely.at(-1).name ?? likely.at(-1).id}. Which one is it?` : "Which workspace is this for?"),
      h_flex().gap(7).flex_wrap().children(list.rows.map((d) => ui.btn(`task-in-${d.id}`, d.name ?? d.id, false, (cx) => this.send(a, r, "task-place", cx, { workspace: d.id, project: null }), { off: ui.busy })))
        .when(maybe.length > 0, (el) => el.child(ui.link("task-in-other", "Another…", (cx) => { this.allSpaces = true; cx.notify(); }))),
      ...(list.more ? [div().id("task-in-more").mt(6).text_size(11.5).text_color(t.muted).child(`${list.more} more not shown`)] : [])];
  }

  // What Start does: each part shown and changeable, the whole of what the agent is told, and Herdr's own line under it.
  startPart(t, a, r, s, ui) {
    const def = this.host.defs().find((d) => d.id === s.ws) ?? null, presets = this.presets(s.ws), text = s.box.value();
    const pick = (fn) => (cx) => { fn(cx); this.err = null; cx.notify(); }, how = this.branch(s);
    const parts = [
      { id: "in", label: "In", value: def ? [def.name ?? def.id, s.project ? base(s.project) : null].filter(Boolean).join(", ") : "pick a workspace", menu: () => this.inMenu(t, s, def, pick) },
      { id: "on", label: "On", value: how.on ? "a new branch" : "the project's folder", menu: how.can ? () => [this.host.chips(t, [[true, "a new branch", "A card on the board, with a branch and a worktree of its own"], [false, "the project's folder", "A tab in the project's folder, without a card"]].map(([on, label, why]) => ({ id: `task-on-${on ? "branch" : "folder"}`, label, why, on: how.on === on, go: pick(() => { s.branch = on; s.menu = null; }) })))] : null },
      { id: "with", label: "With", value: s.preset ? upper(s.preset) : "pick an agent", menu: () => { const l = listDraw(presets); return [this.host.chips(t, l.rows.map((p) => ({ id: `task-with-${p.name}`, label: upper(p.name), why: p.description || null, on: p.name === s.preset, go: pick(() => { this.pickAgent(p.name); s.menu = null; }) })))]; } },
    ];
    const use = def && s.preset ? this.host.uses.chip(s) : null;
    if (use) parts.push({ id: "uses", label: "Uses", value: use.value, menu: use.wait ? null : () => this.host.uses.menu(t, s, pick) });
    const chip = (p) => h_flex().id(`task-part-${p.id}`).h(28).px(11).gap(6).flex_none().items_center().rounded(14).border_1().border_color(s.menu === p.id ? t.accent : t.input).text_size(13)
      .when(Boolean(p.menu), (el) => el.cursor_pointer().hover((x) => x.bg(t.selected)).on_click((_e, cx) => { s.menu = s.menu === p.id ? null : p.id; cx.notify(); }))
      .child(div().text_color(t.muted).child(p.label)).child(div().child(p.value)).when(Boolean(p.menu), (el) => el.child(div().text_size(10).child("▾")));
    const open = parts.find((p) => p.id === s.menu && p.menu), wide = Math.max(30, Math.floor((Math.min(this.host.page.rightW(), 728) - 120) / 7.2));
    const tall = Math.min(300, Math.max(92, text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0) * 20 + 24)), busy = ui.busy || this.handing;
    const why = !def ? "Pick a workspace first." : !presets.length ? `${def.name ?? def.id} has no agent to start. Add one in Agent presets.` : !text.trim() ? "Say what the agent should do." : how.wait ? "Looking whether the project is in git…" : use?.wait ? "Looking at what its agent can use…" : text.length > START_MAX ? `That's ${text.length} of ${START_MAX} characters: shorten it.` : null;
    const g = this.again, used = g?.text != null && text === g.text, said = (label, words) => div().id(`task-${label}`).mt(6).text_size(13).child(div().text_size(12).text_color(t.muted).child(label === "was" ? "As it was" : "Now")).child(div().child(words));
    return [...(g ? [v_flex().id("task-again-said").mb(11).child(div().text_size(12.5).text_color(g.was ? t.foreground : t.muted).child(g.line)).when(Boolean(g.was), (el) => el.child(said("was", g.was)).child(said("now", g.now)))
      .when(Boolean(g.use), (el) => el.child(h_flex().mt(7).child(used ? this.note(t, "The text below has it.") : ui.btn("task-use-new", g.use, false, (cx) => { s.box.set_value(g.text); this.err = null; cx.notify(); }))))] : []),
      h_flex().id("task-parts").mb(11).gap(7).flex_wrap().children(parts.map(chip)),
      ...(open ? [v_flex().id("task-menu").mb(11).gap(8).children(open.menu())] : []),
      ...(use?.note ? [h_flex().mb(11).gap(10).items_center().flex_wrap().child(div().id("task-uses-note").text_size(12.5).text_color(t.foreground).child(use.note))
        .when(Boolean(use.again), (el) => el.child(ui.link("task-uses-again", "Look again", (cx) => { this.host.uses.look(); this.err = null; cx.notify(); })))] : []),
      this.label(t, "task-told", "What it's told. Change anything."),
      div().id("task-text").h(tall).child(Textarea.new(s.box).size_full().p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)),
      div().id("task-closing").mt(6).text_size(11.5).text_color(t.dim).child(`Herdr adds: ${how.on ? CARD_CLOSING : CLOSING}`),
      this.foot(ui.main("task-start", this.starting(ui, r.id) ? "Starting…" : "Start", true, (cx) => this.go(a, r, cx), { off: busy || Boolean(why) }),
        ui.btn("task-not-now", "Not now", false, (cx) => { this.close(); cx.notify(); }, { off: this.handing || this.starting(ui, r.id) }), // it can't take a Start back
        this.note(t, why ?? (how.on ? `A card on ${whose(def.name ?? def.id)} board, ending in a draft pull request.` : how.why && s.kind === "code" ? how.why : `In a tab in ${def.name ?? def.id}. You stay here, and its answer comes back on this task.`)))];
  }
  inMenu(t, s, def, pick) {
    const l = listDraw(this.spaces(s.maybe)), folders = (def?.folders ?? []).filter((f) => f !== def.root), f = listDraw(folders), names = folders.map(base);
    const label = (p) => (names.filter((n) => n === base(p)).length > 1 ? p.split("/").filter(Boolean).slice(-2).join("/") : base(p));
    // Another folder is another list of connectors: what was switched for the one before doesn't count there.
    const to = (project) => pick(() => { if (project !== s.project && !(project && base(project) === s.project)) s.picks = {}; s.project = project; s.menu = null; });
    return [this.host.chips(t, l.rows.map((d) => ({ id: `task-in-${d.id}`, label: d.name ?? d.id, on: d.id === s.ws, go: pick(() => { if (d.id !== s.ws) { s.ws = d.id; s.project = null; s.picks = {}; this.pickAgent(null); } if (!(d.folders ?? []).some((x) => x !== d.root)) s.menu = null; }) }))),
      ...(def && folders.length ? [this.host.chips(t, [...(def.root ? [{ id: "task-project-none", label: "No project", on: !s.project, go: to(null) }] : []),
        ...f.rows.map((p, i) => ({ id: `task-project-${i}`, label: label(p), on: s.project === p || s.project === base(p), go: to(p) }))])] : []),
      ...(l.more + f.more ? [div().id("task-in-more").text_size(11.5).text_color(t.muted).child(`${l.more + f.more} more not shown`)] : [])];
  }

  // What only the person can check, from the card: a tick goes in the card's own file.
  tryPart(t, a, r, ui) {
    const items = this.body.card?.items ?? [], all = r.run.card.try?.[1] ?? 0, key = `${r.id}.${this.bodyOf}`;
    if (!items.length || r.state !== "needs") return [];
    if (this.ticked?.key !== key) this.ticked = { key, on: new Map() };
    const row = (x, i) => {
      const on = this.ticked.on.get(i) ?? x.checked;
      return h_flex().id(`task-try-${i}`).py(4).gap(9).items_start().cursor_pointer().on_click((_e, cx) => {
        if (ui.busy) return;
        this.ticked.on.set(i, !on); this.pressed = r.id; this.err = null;
        this.host.send({ action: "task-try", ws: a.ws, agent: a.id, task: r.id, n: i, mark: presetMark({ name: x.text }), checked: !on }, "task-try", cx);
        cx.notify();
      }).child(h_flex().size(15).mt(2).flex_none().items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.input).text_size(11).child(on ? "✓" : ""))
        .child(div().flex_1().min_w(0).when(on, (el) => el.text_color(t.muted)).child(x.text));
    };
    return [this.label(t, "task-try-head", "To try").mt(12), v_flex().id("task-try").children(items.map(row)), ...(all > items.length ? [div().id("task-try-more").mt(4).text_size(11.5).text_color(t.muted).child(`${all - items.length} more on the card`)] : [])];
  }

  // The box, Send, and the quick answers a Reply has (Settings > Agents): a click sends one, with ⌥ it goes in the box first.
  replyPart(t, a, r, ui, tab, more = []) {
    const text = this.reply.box.value(), long = text.trim().length > REPLY_TEXT_MAX, off = ui.busy || this.handing, sending = off && this.sent?.id === r.id, mac = window()?.platform === "macos";
    const quick = Array.isArray(shared("workspaces.settings")?.quickReplies) ? shared("workspaces.settings").quickReplies : [];
    const put = (line) => { const was = this.reply.box.value(); this.reply.box.set_value(was.trim() ? `${was.replace(/\s+$/, "")} ${line}` : line); };
    const chip = (line, i) => ui.btn(`task-quick-${i}`, line.length > 40 ? `${line.slice(0, 39)}…` : line, false, (cx, e) => { if (e?.modifiers?.alt) { put(line); cx.notify(); } else this.sendAnswer(line, cx); }, { off, tip: `${line} · ${mac ? "⌥-click" : "Alt+click"} to add to it first` });
    return [div().id("task-reply").mt(10).h(62).child(Textarea.new(this.reply.box).size_full().p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)),
      this.foot(ui.main("task-send", sending ? "Sending…" : "Send", true, (cx) => this.sendAnswer(null, cx), { off: off || !text.trim() || long }), ...quick.map(chip), tab, ...more),
      ...(long ? [div().id("task-reply-long").mt(6).text_size(12.5).text_color(t.muted).child(`That's ${text.trim().length} of ${REPLY_TEXT_MAX} characters: shorten it.`)] : [])];
  }

  // No reply yet: one is being written, or a press writes it.
  writePart(t, a, r, ui, ...more) {
    const why = this.body.unwritten && !isWriting(r) ? `No reply was written. ${this.body.unwritten}.`.replace(/\.\.$/, ".") : null;
    return v_flex().when(Boolean(why), (el) => el.child(div().id("task-unwritten").text_size(12.5).text_color(t.blocked).child(why)))
      .child(isWriting(r) ? this.foot(this.note(t, "Writing a reply. It'll be here in a moment."), ...more) : this.foot(ui.main("task-write", "Write a reply", true, (cx) => this.send(a, r, "task-write", cx), { off: ui.busy }), ...more));
  }

  // Everything that isn't about to start: what's asked, then its question, its answer or what went wrong, and what's next.
  // f: what was looked up for it (foundcard.js), which is drawn above this. side: the link to what it read.
  lookPart(t, a, r, ui, f, side) {
    const b = this.body, c = r.run?.card && r.why !== "gone" ? r.run.card : null, off = { off: ui.busy }, said = this.said, went = r.state === "needs" && !["reply", "decide", "found"].includes(r.why);
    const done = (first) => ui.main("task-done", "Done", first, (cx) => this.send(a, r, "task-done", cx), off);
    const start = (label, first) => ui.main("task-again", label, first, (cx) => { this.open(r.id, a, { start: true }); cx.notify(); });
    const tab = (first) => (r.run?.terminal && r.why !== "closed" && r.state !== "done" ? ui.main("task-tab", "Open its tab", first, (cx) => this.openTab(r, cx)) : null);
    const out = [];
    if (r.state === "done" && r.doneBy === "check") out.push(this.label(t, "task-settled", b.settled ? `Settled: ${b.settled}` : "Settled by a later message"));
    if (this.mine.box?.id === r.id) {
      const waits = Boolean(f?.why) && r.state === "suggested";
      out.push(...this.mine.draw(t, a, r, ui, { done: done(false), start: waits ? start("Start an agent on it", false) : null, side, used: b.look?.claims?.length ? "with it" : f?.why ? "without it" : null }));
      return out;
    }
    if (r.state === "looking") { out.push(this.foot(ui.main("task-stop", "Stop", true, (cx) => this.send(a, r, "task-stop", cx), off), this.note(t, "Looking it up. It takes a few minutes at most."))); return out; }
    if (b.ask && !b.result && !b.question && !f?.question) out.push(div().id("task-ask").mb(4).child(b.ask));
    if (went && !["review", "ask"].includes(r.why)) out.push(this.label(t, "task-went", r.why === "result" ? stateWords(r, b) : { failed: "It failed", stopped: "You stopped it", closed: "Its tab was closed before it answered", gone: "Start again makes a new card" }[r.why] ?? stateWords(r, b)));
    if ((b.result?.text || b.question?.text) && said) {
      out.push(div().id("task-answer").child(said.shown));
      if (said.more) out.push(div().id("task-answer-more").mt(4).text_size(11.5).text_color(t.muted).child(`${said.more} more lines, in its tab`));
      if (b.result?.links?.length) out.push(h_flex().id("task-links").mt(8).gap(12).flex_wrap().children(b.result.links.map((u, i) => ui.link(`task-link-${i}`, linkName(u), (cx) => cx.open_url(u)))));
    }
    if (c && r.state !== "done") out.push(...this.tryPart(t, a, r, ui));
    // An answer of the person's that didn't get there, and why (said by the press itself just after it).
    if (b.question?.why && r.state === "needs" && this.err?.id !== r.id) out.push(div().id("task-reply-why").mt(8).text_size(12.5).text_color(t.blocked).child(b.question.why));
    const quiet = [ui.link("task-tab", "Open its terminal", (cx) => this.openTab(r, cx)), ui.link("task-done", "Done", (cx) => { if (!ui.busy) this.send(a, r, "task-done", cx); })];
    if (this.reply?.id === r.id && canAnswer(r, b)) { out.push(...this.replyPart(t, a, r, ui, ...quiet.slice(0, 1), quiet.slice(1))); return out; }
    const answer = r.why === "result" && canAnswer(r, b) && !b.question?.menu && (terminals() ?? []).some((x) => x.address === r.run.terminal) ? ui.btn("task-answer-it", "Answer", false, (cx) => { this.makeReply(r); cx.notify(); }, off) : null;
    const card = (first) => ui.main("task-open-card", "Open the card", first, (cx) => { this.openCard(r); cx.notify(); }), hub = c?.pr && /^https:\/\/github\.com\//.test(c.pr) ? ui.btn("task-open-pr", "Open on GitHub", false, (cx) => cx.open_url(c.pr)) : null;
    if (c && (r.state === "working" || r.why === "review")) { out.push(r.state === "working" ? this.foot(tab(true), card(false), hub, ui.btn("task-stop", "Stop", false, (cx) => this.send(a, r, "task-stop", cx), off)) : this.foot(card(true), hub, done(false))); return out; }
    out.push(r.state === "done" ? this.foot(ui.main("task-back", "Put back", true, (cx) => this.send(a, r, "task-back", cx), off))
      : r.state === "working" ? this.foot(tab(true), ui.btn("task-stop", "Stop", false, (cx) => this.send(a, r, "task-stop", cx), off))
        : !["needs", "suggested"].includes(r.state) ? this.foot(this.note(t, stateWords(r)))
          : r.why === "ask" ? this.foot(ui.main("task-tab", "Open its terminal", true, (cx) => this.openTab(r, cx)), done(false), this.note(t, "It shows choices: pick one there, and it goes on."))
            : r.why === "result" ? this.foot(done(true), answer, start("Start again", false), c ? card(false) : tab(false))
              : went ? this.foot(start("Start again", true), done(false), c ? card(false) : tab(false))
                : offersReply(r) ? this.writePart(t, a, r, ui, start("Start an agent on it", false), done(false), side)
                  : this.foot(done(true), start("Start an agent on it", false), side));
    return out;
  }
}
