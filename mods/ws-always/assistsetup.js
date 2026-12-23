// The assistant's parts of Setup: what it's told of your workspaces (SpacesPart, below), and the dialog that makes one.
//
// Make it your assistant…, and Stop being the assistant…: one small dialog, opened from an always-on agent's menu
// (ws-agents) and from its Setup, as props { assistant: { ws, agent, name, stop } } of this mod, as tall as what it says. Only a press here makes or
// stops one (the switcher's assistant.js does it), and it says first what changes.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, theme, home, readTextFile, writeTextFile, closeOverlay, props, run } from "herdr";
import { STORE_KEY, ANSWER_KEY, statePath, parseState, belongsTo } from "./alwaysfacts.js";
import { MAKE_TURNS, openFindings, becomeWords, morningAt, assistantPath, parseAssistant, handPath, LINE_MAX, PER_DAY_MAX } from "./assistfacts.js";

const WAIT_MS = 20e3;
export const RESEARCH_WORDS = "On the web with only its question, or in one project's files. Never both.";
// A whole number from 0 to max as it's typed, or null; and the small box it's typed in.
export const numberIn = (text, max) => { const v = String(text ?? "").trim(), n = Number(v); return /^\d{1,3}$/.test(v) && n <= max ? n : null; };
export const numberBox = (t, state, wrong, w = 56) => h_flex().w(w).h(30).px(10).flex_none().items_center().rounded(7).border_1().border_color(wrong ? t.blocked : t.input).bg(t.background).child(Input.new(state).w_full().text_size(13).text_color(t.foreground));
export const assistantDialog = (a, stop) => ({ mod: "ws-always", kind: "dialog", modal: true, width: 520, props: { assistant: { ws: a.ws, agent: a.id, name: a.name, stop } } });

export class AssistantDialog {
  constructor(p, host, cx) {
    Object.assign(this, { p, host, pending: null, error: null, open: null });
    this.handle = cx.focus_handle();
    this.by = { replies: true, research: true, morning: true }; // what it does by itself: as it was set last, until it's switched here
    this.switched = {};
    this.turns = InputState.new({ value: String(MAKE_TURNS), placeholder: String(MAKE_TURNS) });
    this.turns.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.turns.on("submit", (_e, cx) => this.go(cx));
    this.perDay = InputState.new({ value: "5", placeholder: "5" });
    this.perDay.on("change", (_e, cx) => { this.error = null; this.switched.perDay = this.perDay.value() !== this.first; cx.notify(); });
    this.perDay.on("submit", (_e, cx) => this.go(cx));
    this.look();
    // Its morning message's time: the one it has, else when its hours begin.
    this.morning = InputState.new({ value: morningAt(this.a) ?? "", placeholder: "09:00" });
    this.morning.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.morning.on("submit", (_e, cx) => this.go(cx));
    // Who the assistant was as this was drawn: another window's press since then refuses this one.
    this.set = this.asst?.set ?? null;
    if (!p.stop) cx.spawn(async (cx) => {
      const text = await readTextFile(statePath(home(), { ws: p.ws, id: p.agent })).catch(() => null), st = text == null ? null : parseState(text);
      this.open = st && !st.corrupt && this.a && belongsTo(this.a, st) ? openFindings(st) : 0;
      const who = parseAssistant(await readTextFile(assistantPath(home())).catch(() => null));
      for (const k of ["replies", "research", "morning"]) if (!this.switched[k]) this.by[k] = who.by[k];
      if (!this.switched.perDay) { this.first = String(who.by.perDay); this.perDay.set_value(this.first); }
      cx.notify();
    });
    cx.timer.every(200, (cx) => this.tick(cx));
  }
  look() { const s = shared(STORE_KEY); this.asst = s?.assistant ?? null; this.a = s?.ws?.[this.p.ws]?.agents?.find((x) => x.id === this.p.agent) ?? null; }
  // The one that is the assistant now, in words, when it's another one.
  other() {
    const s = this.asst;
    if (!s?.agent || (s.ws === this.p.ws && s.agent === this.p.agent)) return null;
    return `${s.name || s.agent}${s.ws === this.p.ws ? "" : `, in ${this.host.defs().find((d) => d.id === s.ws)?.name ?? s.ws},`}`;
  }
  go(cx) {
    if (this.pending) return;
    const { ws, agent, stop } = this.p, dailyTurns = numberIn(this.turns.value(), 500), perDay = numberIn(this.perDay.value(), PER_DAY_MAX), at = this.morning.value().trim();
    this.error = !stop && dailyTurns === null ? "Checks a day is a number from 0 to 500" : !stop && perDay === null ? `Research a day is a number from 0 to ${PER_DAY_MAX}` : !stop && this.by.morning && at && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? "The morning message is a time, such as 09:00" : !this.host.switcherHere() ? "Show the sidebar to do this" : null;
    if (!this.error) this.pending = this.host.ask(stop ? { action: "assistant-stop", ws, agent, rev: this.set } : { action: "assistant-make", ws, agent, dailyTurns, ...this.by, perDay, ...(this.by.morning && at ? { morningAt: at } : {}), rev: this.set });
    cx.notify();
  }
  tick(cx) {
    if (!this.pending) return;
    const all = shared(ANSWER_KEY) ?? {}, x = all[this.pending.id];
    if (!x && Date.now() - this.pending.at < WAIT_MS) return;
    if (x) { const left = { ...all }; delete left[this.pending.id]; setShared(ANSWER_KEY, left); }
    this.pending = null;
    if (x?.ok) {
      closeOverlay(props().overlay);
      if (!this.p.stop) run(`ws-switcher.show/agent/${this.p.ws}/${this.p.agent}`, {});
      return;
    }
    this.error = x?.error ?? "No answer from the sidebar: try again";
    // It's as it is now that the next press is about.
    this.look();
    this.set = this.asst?.set ?? null;
    cx.notify();
  }
  render() {
    const t = theme(), { stop, name } = this.p, other = stop ? null : this.other(), busy = Boolean(this.pending), was = this.a?.dailyTurns;
    const btn = (id, label, main, go) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(busy, (el) => el.opacity(0.5)).when(!busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => go(cx))).child(label);
    const row = (k, name, words, more = null) => h_flex().id(`assistant-${k}`).py(11).gap(14).items_center().border_t(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).child(div().text_size(13.5).font_medium().child(name)).child(div().text_size(12.5).text_color(t.muted).child(words))).when(Boolean(more), (el) => el.child(more))
      .child(switchOf(t, `assistant-${k}-on`, this.by[k], busy, this.by[k] ? "Switch it off" : "Switch it on", (cx) => { this.switched[k] = true; this.by[k] = !this.by[k]; cx.notify(); }));
    const say = (id, text) => div().id(id).mt(4).text_size(13).text_color(t.muted).child(text);
    return v_flex().id("assistant-dialog").track_focus(this.handle).w_full().px(22).py(20).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(div().text_size(17).font_semibold().child(stop ? `Stop ${name} being your assistant?` : `Make ${name} your assistant?`))
      .child(say("assistant-what", stop ? "It goes back to its report, with its open tasks in it, and to the checks a day it had before. Nothing it kept is lost, and agents it started go on where they are."
        : `It keeps its sources, approvals, hours and chat. ${becomeWords(this.open ?? 0)}`.trim()))
      .when(Boolean(other), (el) => el.child(say("assistant-other", `${other} is your assistant now. It goes back to its report.`)))
      .when(!stop, (el) => el.child(h_flex().id("assistant-turns").mt(14).py(11).gap(14).items_center()
        .child(v_flex().flex_1().min_w(0).child(div().text_size(13.5).font_medium().child("Checks a day")).child(div().text_size(12.5).text_color(t.muted).child(`${Number.isInteger(was) ? `It was ${was}. ` : ""}A busy day needs about 40.`)))
        .child(numberBox(t, this.turns, /^Checks/.test(this.error ?? "")))))
      .when(!stop, (el) => el.child(row("replies", "Write replies by itself", "To messages that wait for your answer. You copy and send them."))
        .child(row("research", "Do research by itself", RESEARCH_WORDS, h_flex().flex_none().gap(9).items_center().child(numberBox(t, this.perDay, /^Research/.test(this.error ?? ""))).child(div().text_size(12.5).text_color(t.muted).child("a day"))))
        .child(row("morning", "Morning message", "In its chat: what needs you, and what it did by itself.", numberBox(t, this.morning, /^The morning/.test(this.error ?? ""), 68))))
      .when(Boolean(this.error), (el) => el.child(div().id("assistant-error").mt(6).text_size(12.5).text_color(t.blocked).child(this.error)))
      .child(h_flex().mt(18).gap(9).justify_end().child(btn("assistant-cancel", "Cancel", false, () => closeOverlay(props().overlay))).child(btn("assistant-go", stop ? "Stop being the assistant" : "Make it my assistant", true, (cx) => this.go(cx))));
  }
}

// A switch, 28 by 16 in a box that's easier to press. busy: its change is on its way.
export const switchOf = (t, id, on, busy, tip, go) => h_flex().id(id).w(36).h(30).flex_none().items_center().justify_center().tooltip(tip)
  .when(busy, (el) => el.opacity(0.6)).when(!busy, (el) => el.cursor_pointer().on_click((_e, cx) => go(cx)))
  .child(h_flex().w(28).h(16).px(2).items_center().rounded_full().bg(on ? t.ansi2 ?? "#3fae6a" : t.input).when(on, (el) => el.justify_end()).child(div().size(12).rounded_full().bg(on ? t.background : t.muted)));

const SPACES_ROWS = 20; // a page of workspaces; the rest are a press away

// Your workspaces: each one's name, a line the person writes about it, and its switch. That, and its projects' names, is all
// the assistant is told of it. A line is saved with Enter or when its box is left, a switch at once: each is an ask of its
// own, with what was shown, so another window's change isn't written over. The lines are read from the assistant's own
// file, never through shared state.
export class SpacesPart {
  constructor(host) { Object.assign(this, { host, key: null, set: null, file: null, reading: false, boxes: {}, asked: [], err: {} }); }
  clear() { for (const b of Object.values(this.boxes)) b.box.release(); Object.assign(this, { key: null, set: null, file: null, boxes: {}, asked: [], err: {} }); }
  told(id) { return this.file?.spaces[id] ?? { line: "", off: false }; }

  tick(cx, a) {
    const s = this.host.asst, key = this.host.isAssistant(a) && this.host.page.view(a) === "setup" ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { if (this.key) this.leave(cx); this.clear(); this.key = key; }
    if (!key) return;
    this.answers(cx);
    if (!this.reading && (this.set !== s.set || this.host.defs().some((d) => !this.boxes[d.id]))) this.read(cx, a);
  }
  read(cx, a) {
    this.reading = true;
    const key = this.key, set = this.host.asst.set;
    cx.spawn(async (cx) => {
      try {
        const file = parseAssistant(await readTextFile(assistantPath(home())).catch(() => null));
        if (this.key !== key || file.corrupt) return;
        const was = this.file;
        this.file = file;
        this.set = set;
        for (const d of this.host.defs()) {
          const now = this.told(d.id).line, b = this.boxes[d.id];
          // What's being typed stays; a box nobody changed takes the line as it is now.
          if (b) { if (was && b.box.value().trim() === (was.spaces[d.id]?.line ?? "") && b.box.value() !== now) b.box.set_value(now); continue; }
          const box = InputState.new({ value: now, placeholder: "Write a line about it" });
          box.on("change", (_e, cx) => { delete this.err[d.id]; cx.notify(); });
          for (const e of ["submit", "blur"]) box.on(e, (_e, cx) => this.saveLine(a, d.id, cx));
          this.boxes[d.id] = { box, a };
        }
      } finally { this.reading = false; cx.notify(); }
    });
  }
  // Setup left with a line still in its box: saved, as leaving the box does.
  leave(cx) { for (const [id, b] of Object.entries(this.boxes)) this.saveLine(b.a, id, cx); }
  saveLine(a, id, cx) {
    const line = this.boxes[id]?.box.value().trim() ?? "", was = this.told(id).line;
    if (line === was || this.asked.some((x) => x.space === id && x.line === line)) return;
    if (line.length > LINE_MAX) { this.err[id] = `That's ${line.length} of ${LINE_MAX} characters: shorten it`; cx.notify(); return; }
    this.save(a, id, { line, was }, cx);
  }
  save(a, space, what, cx) {
    if (!this.host.switcherHere()) { this.err[space] = "Show the sidebar to do this"; cx.notify(); return; }
    const id = `${Date.now()}-as-${Math.random().toString(36).slice(2, 9)}`, at = Date.now(), job = { id, space, at, ...what };
    delete this.err[space];
    this.asked.push(job);
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify(what), null); this.host.ask({ action: "assistant-space", ws: a.ws, agent: a.id, space, id }); }
      catch { this.asked = this.asked.filter((x) => x !== job); this.err[space] = "It couldn't be saved: try again"; cx.notify(); }
    });
    cx.notify();
  }
  answers(cx) {
    for (const job of [...this.asked]) {
      const all = shared(ANSWER_KEY) ?? {}, x = all[job.id];
      if (!x && Date.now() - job.at < WAIT_MS) continue;
      if (x) { const left = { ...all }; delete left[job.id]; setShared(ANSWER_KEY, left); }
      if (x?.ok) this.file = { ...this.file, spaces: { ...this.file?.spaces, [job.space]: { ...this.told(job.space), ...(job.off === undefined ? { line: job.line } : { off: job.off }) } } };
      else { this.err[job.space] = x?.error ?? "No answer from the sidebar: try again"; this.set = null; }
      this.asked = this.asked.filter((y) => y !== job);
      cx.notify();
    }
  }

  draw(t, a, ui) {
    const head = [div().id("spaces-head").mt(22).text_size(13.5).font_medium().child("Your workspaces"),
      div().mt(3).mb(6).text_size(12.5).text_color(t.muted).child("It knows these names, their projects' names and your line, and nothing else about them. One you switch off is never named to it and gets no task.")];
    if (!this.file) return [...head, div().id("spaces-reading").text_size(12.5).text_color(t.muted).child("Reading…")];
    const { rows, nav } = this.host.part(t, "spaces", this.host.defs(), SPACES_ROWS, ui);
    return [...head, ...rows.map((d) => {
      const asked = this.asked.find((x) => x.space === d.id && x.off !== undefined), on = !(asked ? asked.off : this.told(d.id).off), b = this.boxes[d.id], err = this.err[d.id], name = d.name ?? d.id;
      return v_flex().id(`space-${d.id}`).flex_none().py(5).child(h_flex().gap(12).items_center()
        .child(div().w(112).flex_none().truncate().text_size(13).font_medium().when(!on, (el) => el.text_color(t.muted)).child(name))
        .child(h_flex().flex_1().min_w(0).h(30).px(10).items_center().rounded(7).border_1().border_color(err ? t.blocked : t.input).bg(t.background).when(Boolean(b), (el) => el.child(Input.new(b.box).w_full().text_size(13).text_color(on ? t.foreground : t.muted))))
        .child(switchOf(t, `space-${d.id}-on`, on, Boolean(asked), on ? `Switch ${name} off for your assistant` : `Switch ${name} on for your assistant`, (cx) => this.save(a, d.id, { off: on, was: !on }, cx))))
        .when(Boolean(err), (el) => el.child(div().id(`space-${d.id}-err`).mt(3).pl(124).text_size(12).text_color(t.blocked).child(err)));
    }), ...nav];
  }
}
