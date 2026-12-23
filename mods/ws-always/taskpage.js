// The assistant's Tasks, in place of an always-on agent's report: its groups, one task open at a time, and Start's card.
// main.js (host) lends it the presses' way to the switcher, the links and the chips. The rules, and every word about a
// task, are assistfacts.js'; how many rows are drawn is alwayslistfacts.js'.
//
// The tasks are read from the assistant's own files when shared state says they changed (tasks.json, and the open task's
// texts), never in render. What a press hands over that's long goes in a private file named by the press's id.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, home, readTextFile, writeTextFile, terminals } from "herdr";
import { tasksPath, parseTasks, bodyPath, parseBody, handPath, rowsOf, stateWords, nextOf, aboutOf, dotOf, agoWords, agentFor, startText, againView, againText, wantsAgain, presetMark, isOpen, CLOSING, START_MAX } from "./assistfacts.js";
import { lookOf } from "./assistlook.js";
import { tasksDraw, tasksShown, listDraw, TASKS_OPEN } from "./alwayslistfacts.js";

const ACT_KEY = "workspaces.notifications.act"; // the switcher's asks from a click (notif.js), shared with Needs you
const WORDS_MS = 20e3;     // how old the words with a time in them get
const START_MS = 90e3;     // a start may look a program up in the person's shell first
const LINES_SHOWN = 150;   // of an answer; the rest is in its agent's tab
const MESSAGE_SHOWN = 700; // characters of each message on a task; its link has the whole
const GROUPS = [["needs", "Needs you"], ["suggested", "Suggested"], ["working", "Working on it"], ["done", "Done"]];
const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";
const upper = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
// Its lines stay one text: an element for each of 150 lines took a third of the whole page's draw.
const lines = (text) => { const l = String(text ?? "").split("\n"); return { shown: l.slice(0, LINES_SHOWN).join("\n"), more: Math.max(0, l.length - LINES_SHOWN) }; };
const linkName = (u) => { const pr = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/.exec(u); const s = pr ? `${pr[1]} #${pr[2]}` : u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""); return s.length > 60 ? `${s.slice(0, 59)}…` : s; };

export class TaskPage {
  constructor(host) { this.host = host; this.start = null; this.clear(); }
  clear() {
    this.start?.box.release();
    Object.assign(this, { key: null, rev: null, file: null, damaged: null, reading: false, groups: null, today: 0, wordsAt: 0, openId: null, body: null, bodyOf: null, start: null, wants: null, kept: new Map(), err: null, pressed: null, opened: null, doneOpen: false });
  }
  row(id) { return id && this.file && Object.hasOwn(this.file.tasks, id) ? this.file.tasks[id] : null; }

  // --- reading (outside render) ---

  tick(cx, a) {
    const s = this.host.asst, key = this.host.isAssistant(a) ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { const wanted = this.wanted; this.clear(); this.key = key; this.wanted = wanted; }
    this.a = a;
    if (!key || this.reading) return;
    if (this.rev !== s.rev || (s.damaged ?? null) !== this.damaged) this.read(cx, a);
    else if (this.openId && this.bodyOf !== this.nameOfBody()) this.read(cx, a);
    else if (this.groups && Date.now() - this.wordsAt > WORDS_MS) { this.lay(); cx.notify(); }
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
          if (!file.corrupt) this.file = file;
        }
        // Opened from Needs you, a notice or a link: that task, by its own id or its finding's.
        if (this.wanted && this.file) { const id = [this.wanted, `f-${this.wanted}`].find((x) => this.row(x)); this.wanted = null; if (id) this.open(id, a); }
        const r = this.row(this.openId);
        if (this.openId && !r) this.close();
        if (r) {
          const name = this.nameOfBody(), text = name === this.bodyOf ? null : await readTextFile(bodyPath(home(), a, r)).catch(() => null);
          if (this.key !== key) return;
          if (name !== this.bodyOf && this.openId === r.id) { this.body = parseBody(text); this.bodyOf = name; this.said = lines(this.body?.result?.text || this.body?.question); }
          if (this.openId === r.id) this.settle(r);
        }
        this.lay();
      } finally { this.reading = false; cx.notify(); }
    });
  }
  // The open task as it is now, against what its card was made for.
  settle(r) {
    const st = this.start, can = r.state === "suggested" || r.state === "needs";
    if (st && (!can || (st.rev !== r.rev && r.why === "failed" && r.run?.n !== st.n))) { this.keep(); this.drop(); }
    else if (st) st.rev = r.rev;
    if (can && !this.start && this.body && (this.wants === r.id || (r.state === "suggested" && r.why !== "which"))) this.makeStart(r);
    if (this.wants === r.id) this.wants = null;
  }
  // The rows to draw and their words, worked out once for many renders.
  lay() {
    if (!this.file) return;
    const now = Date.now(), names = new Map(this.host.defs().map((d) => [d.id, d.name ?? d.id])), all = rowsOf(this.file, { shown: tasksShown(this.opened) }), today = new Date(now).toDateString();
    const words = (r) => ({ r, about: aboutOf(r, { now, nameOf: (id) => names.get(id) ?? id, who: (x) => this.host.who(x) }), dot: dotOf(r), next: nextOf(r) });
    const g = tasksDraw(all, this.opened);
    this.groups = Object.fromEntries(Object.entries(g).map(([k, x]) => [k, { ...x, rows: x.rows.map(words) }]));
    this.names = names;
    this.today = Object.values(this.file.tasks).filter((r) => r.state === "done" && new Date(r.doneAt).toDateString() === today).length;
    // An open task its group doesn't draw (further down, or opened from elsewhere) is drawn on top of it.
    const r = this.row(this.openId);
    this.shown = r ? words(r) : null;
    const said = this.start && r && this.body ? againView(r, this.body, now) : null, cut = (s) => (s?.length > MESSAGE_SHOWN ? `${s.slice(0, MESSAGE_SHOWN)}…` : s)?.replace(/\s*\n\s*/g, " ");
    this.again = said && { ...said, was: cut(said.was), now: cut(said.now), text: said.use ? againText(r, this.body) : null };
    this.wordsAt = now;
  }

  // --- what's open ---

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
  drop() { this.start?.box.release(); this.start = null; }
  close() { this.keep(); this.drop(); this.openId = null; this.body = null; this.bodyOf = null; this.said = null; this.shown = null; this.wants = null; this.allSpaces = false; }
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
    this.start = { id: r.id, rev: r.rev, n: r.run?.n ?? 0, ws: this.spaces().some((d) => d.id === r.ws) ? r.ws : null, project: r.project, maybe: r.maybe ?? [], kind: r.kind, preset: null, mark: null, menu: null, box, first: told ?? first };
    this.pickAgent(null);
    if (!this.start.ws) { this.start.project = null; this.start.menu = "in"; }
    // Whether its message was edited or deleted since: asked beside the card, which is ready as it is. Not host.send, which
    // takes one press at a time and would keep Start waiting.
    const a = this.a, src = (a?.sources ?? []).find((s) => s.id === r.refs[0]?.source);
    if (a && this.host.switcherHere() && wantsAgain(r, this.body, src)) this.host.ask({ action: "task-again", ws: a.ws, agent: a.id, task: r.id });
  }
  // The agent picked, as its setup is now: Start sends this mark, and one changed since is refused.
  pickAgent(name) {
    const s = this.start, l = this.presets(s.ws), p = l.find((x) => x.name === (name ?? s.preset)) ?? l.find((x) => x.name === agentFor(s.kind, l.map((y) => y.name))) ?? null;
    s.preset = p?.name ?? null;
    s.mark = p ? presetMark(p) : null;
  }

  // --- presses ---

  send(a, r, action, cx, extra = {}, wait) {
    if (this.host.pending) return;
    this.err = null;
    this.pressed = r.id;
    this.host.send({ action, ws: a.ws, agent: a.id, task: r.id, rev: r.rev, ...extra }, action, cx, wait);
  }
  go(a, r, cx) {
    const s = this.start, id = `${Date.now()}-ts-${Math.random().toString(36).slice(2, 9)}`, text = s.box.value().trim();
    if (this.host.pending || this.handing) return;
    this.handing = true; // the file is written before the press is sent: a second press meanwhile does nothing
    this.err = null;
    const what = { workspace: s.ws, project: s.project, branch: false, preset: s.preset, mark: s.mark, text }, rev = s.rev;
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify(what), null); this.send(a, { id: r.id, rev }, "task-start", cx, { id }, START_MS); }
      catch (e) { this.err = { id: r.id, text: `It couldn't be handed over: ${String(e?.message ?? e).slice(0, 120)}` }; }
      finally { this.handing = false; cx.notify(); }
    });
  }
  // A press's answer. Refused: said on the task, which is read again as it is now.
  answered(what, x, cx) {
    const id = this.pressed;
    this.rev = null;
    if (!x.ok) { this.err = { id, text: x.error || "That didn't work" }; if (this.start?.id === id) this.pickAgent(this.start.preset); }
    else if (["task-start", "task-done", "task-back", "task-stop"].includes(what)) { if (this.openId === id) this.close(); if (what === "task-start") this.kept.delete(id); }
    this.lay();
    cx.notify();
  }
  // Its agent's tab, as a notice's click opens it (in another window, when that one shows its workspace).
  openTab(r, cx) {
    if (!(terminals() ?? []).some((x) => x.address === r.run.terminal)) { this.err = { id: r.id, text: "Its tab was closed" }; cx.notify(); return; }
    const now = Date.now(), q = (Array.isArray(shared(ACT_KEY)) ? shared(ACT_KEY) : []).filter((x) => x && now - (x.at ?? 0) < 15000);
    setShared(ACT_KEY, [...q, { action: "open", target: { kind: "tab", tab: r.run.tab }, from: "assistant", id: `${now}-as-${Math.random().toString(36).slice(2, 7)}`, at: now }].slice(-32));
  }

  // --- drawing ---

  draw(t, a, ui) {
    const n = this.groups?.needs.count ?? 0, out = [];
    if (this.damaged) return [div().id("tasks-damaged").text_size(12.5).text_color(t.blocked).child(`Its tasks file is damaged (${this.damaged}). Nothing reads it or writes over it, and no message is checked. To go on with it set aside, press Stop being the assistant in Setup, then make it your assistant again.`)];
    const look = lookOf(a, n);
    if (!this.groups) return [div().id("tasks-reading").text_size(12.5).text_color(t.muted).child("Reading its tasks…")];
    out.push(div().id("tasks-head").text_size(17).font_semibold().child(look.head));
    if (look.sub) out.push(div().id("tasks-looked").mt(3).text_size(13).text_color(look.tone === "bad" && n ? t.blocked : t.muted).child(look.sub));
    // One press helps, or none. It's the page's filled button only while no task has that place.
    if (look.fix) out.push(h_flex().id("tasks-fix").mt(12).child(ui.main("tasks-fix-go", look.fix.label, !n && !this.openId, (cx) => this.host.fix(a, look.fix, cx), { off: ui.busy })));
    const partly = this.host.partly(t, a);
    if (partly.length) out.push(v_flex().id("tasks-gaps").mt(8).children(partly));
    const r = this.row(this.openId), drawn = Object.values(this.groups).some((g) => g.rows.some((x) => x.r.id === this.openId)), group = r && !drawn ? GROUPS.find(([k]) => k === (isOpen(r) ? this.groupOf(r) : "done"))?.[0] : null;
    for (const [k, name] of GROUPS) {
      const g = this.groups[k];
      if (!g.count) continue;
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
    if (GROUPS.every(([k]) => !this.groups[k].count)) out.push(div().id("tasks-none").mt(18).text_size(12.5).text_color(t.muted).child("What it finds for you to do shows up here."));
    return out;
  }
  groupOf(r) { return r.state === "needs" ? "needs" : r.state === "suggested" ? "suggested" : "working"; }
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
    const does = { pick: open(false), start: open(true), again: open(true), open: open(false), stop: (cx) => this.send(a, r, "task-stop", cx), back: (cx) => this.send(a, r, "task-back", cx) }[x.next?.act];
    const busy = ui.busy && ["stop", "back"].includes(x.next?.act);
    // One element a line where there's no error to say: sixty of them are drawn at once.
    let row = h_flex().gap(11).items_start().child(h_flex().id(`${id}-open`).flex_1().min_w(0).gap(11).items_start().cursor_pointer().on_click((_e, cx) => open(false)(cx)).child(this.dot(t, x.dot)).child(this.words(t, x)));
    if (does) row = row.child(ui.main(`${id}-go`, x.next.label, first, does, { off: busy }));
    return (err ? v_flex().child(row).child(err) : row).id(id).flex_none().py(11).border_b(1).border_color(t.border);
  }

  // The open task: what it is, then by where it stands: Which workspace, Start's card, or what there is to read.
  card(t, a, x, ui) {
    const r = x.r, st = this.start?.id === r.id ? this.start : null, err = this.error(t, r.id);
    const inner = !this.body ? [div().id("task-reading").text_size(12.5).text_color(t.muted).child(this.bodyOf ? "Its messages couldn't be read." : "Reading…")] : st ? this.startPart(t, a, r, st, ui) : r.why === "which" ? this.wherePart(t, a, r, ui) : this.lookPart(t, a, r, ui);
    return v_flex().id("task-card").flex_none().my(8).px(15).pt(13).pb(15).rounded(9).bg(t.raised)
      .child(h_flex().id("task-card-head").gap(11).items_start().cursor_pointer().on_click((_e, cx) => { this.close(); cx.notify(); }).child(this.dot(t, x.dot)).child(this.words(t, x)))
      .child(v_flex().pl(19).mt(8).children(this.body ? this.refs(t, a, r, ui, !st) : []).children(inner).when(Boolean(err), (el) => el.child(err)));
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
  foot(...kids) { return h_flex().id("task-foot").mt(12).gap(9).items_center().flex_wrap().children(kids.filter(Boolean)); }
  note(t, text) { return div().flex_1().min_w(180).text_size(12.5).text_color(t.muted).child(text); }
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
    const pick = (fn) => (cx) => { fn(cx); this.err = null; cx.notify(); };
    const parts = [
      { id: "in", label: "In", value: def ? [def.name ?? def.id, s.project ? base(s.project) : null].filter(Boolean).join(", ") : "pick a workspace", menu: () => this.inMenu(t, s, def, pick) },
      { id: "on", label: "On", value: "the project's folder" },
      { id: "with", label: "With", value: s.preset ? upper(s.preset) : "pick an agent", menu: () => { const l = listDraw(presets); return [this.host.chips(t, l.rows.map((p) => ({ id: `task-with-${p.name}`, label: upper(p.name), why: p.description || null, on: p.name === s.preset, go: pick(() => { this.pickAgent(p.name); s.menu = null; }) })))]; } },
    ];
    const chip = (p) => h_flex().id(`task-part-${p.id}`).h(28).px(11).gap(6).flex_none().items_center().rounded(14).border_1().border_color(s.menu === p.id ? t.accent : t.input).text_size(13)
      .when(Boolean(p.menu), (el) => el.cursor_pointer().hover((x) => x.bg(t.selected)).on_click((_e, cx) => { s.menu = s.menu === p.id ? null : p.id; cx.notify(); }))
      .child(div().text_color(t.muted).child(p.label)).child(div().child(p.value)).when(Boolean(p.menu), (el) => el.child(div().text_size(10).child("▾")));
    const open = parts.find((p) => p.id === s.menu && p.menu), wide = Math.max(30, Math.floor((Math.min(this.host.page.rightW(), 728) - 120) / 7.2));
    const tall = Math.min(300, Math.max(92, text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0) * 20 + 24)), busy = ui.busy || this.handing;
    const why = !def ? "Pick a workspace first." : !presets.length ? `${def.name ?? def.id} has no agent to start. Add one in Agent presets.` : !text.trim() ? "Say what the agent should do." : text.length > START_MAX ? `That's ${text.length} of ${START_MAX} characters: shorten it.` : null;
    const g = this.again, used = g?.text != null && text === g.text, said = (label, words) => div().id(`task-${label}`).mt(6).text_size(13).child(div().text_size(12).text_color(t.muted).child(label === "was" ? "As it was" : "Now")).child(div().child(words));
    return [...(g ? [v_flex().id("task-again-said").mb(11).child(div().text_size(12.5).text_color(g.was ? t.foreground : t.muted).child(g.line)).when(Boolean(g.was), (el) => el.child(said("was", g.was)).child(said("now", g.now)))
      .when(Boolean(g.use), (el) => el.child(h_flex().mt(7).child(used ? this.note(t, "The text below has it.") : ui.btn("task-use-new", g.use, false, (cx) => { s.box.set_value(g.text); this.err = null; cx.notify(); }))))] : []),
      h_flex().id("task-parts").mb(11).gap(7).flex_wrap().children(parts.map(chip)),
      ...(open ? [v_flex().id("task-menu").mb(11).gap(8).children(open.menu())] : []),
      this.label(t, "task-told", "What it's told. Change anything."),
      div().id("task-text").h(tall).child(Textarea.new(s.box).size_full().p(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)),
      div().id("task-closing").mt(6).text_size(11.5).text_color(t.dim).child(`Herdr adds: ${CLOSING}`),
      this.foot(ui.main("task-start", ui.busy && this.host.pending?.what === "task-start" ? "Starting…" : "Start", true, (cx) => this.go(a, r, cx), { off: busy || Boolean(why) }),
        ui.btn("task-not-now", "Not now", false, (cx) => { this.close(); cx.notify(); }),
        this.note(t, why ?? `In a tab in ${def.name ?? def.id}. You stay here, and its answer comes back on this task.`))];
  }
  inMenu(t, s, def, pick) {
    const l = listDraw(this.spaces(s.maybe)), folders = (def?.folders ?? []).filter((f) => f !== def.root), f = listDraw(folders), names = folders.map(base);
    const label = (p) => (names.filter((n) => n === base(p)).length > 1 ? p.split("/").filter(Boolean).slice(-2).join("/") : base(p));
    const to = (project) => pick(() => { s.project = project; s.menu = null; });
    return [this.host.chips(t, l.rows.map((d) => ({ id: `task-in-${d.id}`, label: d.name ?? d.id, on: d.id === s.ws, go: pick(() => { if (d.id !== s.ws) { s.ws = d.id; s.project = null; this.pickAgent(null); } if (!(d.folders ?? []).some((x) => x !== d.root)) s.menu = null; }) }))),
      ...(def && folders.length ? [this.host.chips(t, [...(def.root ? [{ id: "task-project-none", label: "No project", on: !s.project, go: to(null) }] : []),
        ...f.rows.map((p, i) => ({ id: `task-project-${i}`, label: label(p), on: s.project === p || s.project === base(p), go: to(p) }))])] : []),
      ...(l.more + f.more ? [div().id("task-in-more").text_size(11.5).text_color(t.muted).child(`${l.more + f.more} more not shown`)] : [])];
  }

  // Everything that isn't about to start: what's asked, then its question, its answer or what went wrong, and what's next.
  lookPart(t, a, r, ui) {
    const b = this.body, off = { off: ui.busy }, said = this.said, went = r.state === "needs" && !["reply", "decide"].includes(r.why);
    const done = (first) => ui.main("task-done", "Done", first, (cx) => this.send(a, r, "task-done", cx), off);
    const start = (label, first) => ui.main("task-again", label, first, (cx) => { this.open(r.id, a, { start: true }); cx.notify(); });
    const tab = (first) => (r.run?.terminal && r.why !== "closed" && r.state !== "done" ? ui.main("task-tab", "Open its tab", first, (cx) => this.openTab(r, cx)) : null);
    const out = [];
    if (r.state === "done" && r.doneBy === "check") out.push(this.label(t, "task-settled", b.settled ? `Settled: ${b.settled}` : "Settled by a later message"));
    if (b.ask && !b.result && !b.question) out.push(div().id("task-ask").mb(4).child(b.ask));
    if (went) out.push(this.label(t, "task-went", r.why === "result" ? stateWords(r, b) : { ask: "It asks", failed: "It failed", stopped: "You stopped it", closed: "Its tab was closed before it answered" }[r.why] ?? stateWords(r, b)));
    if ((b.result?.text || b.question) && said) {
      out.push(div().id("task-answer").child(said.shown));
      if (said.more) out.push(div().id("task-answer-more").mt(4).text_size(11.5).text_color(t.muted).child(`${said.more} more lines, in its tab`));
      if (b.result?.links?.length) out.push(h_flex().id("task-links").mt(8).gap(12).flex_wrap().children(b.result.links.map((u, i) => ui.link(`task-link-${i}`, linkName(u), (cx) => cx.open_url(u)))));
    }
    out.push(r.state === "done" ? this.foot(ui.main("task-back", "Put back", true, (cx) => this.send(a, r, "task-back", cx), off))
      : r.state === "working" ? this.foot(tab(true), ui.btn("task-stop", "Stop", false, (cx) => this.send(a, r, "task-stop", cx), off))
        : !["needs", "suggested"].includes(r.state) ? this.foot(this.note(t, stateWords(r)))
          : r.why === "ask" ? this.foot(tab(true), done(false), this.note(t, "Answer it there, and it goes on."))
            : r.why === "result" || r.why === "found" ? this.foot(done(true), start("Start again", false), tab(false))
              : went ? this.foot(start("Start again", true), done(false), tab(false))
                : this.foot(done(true), start("Start an agent on it", false)));
    return out;
  }
}
