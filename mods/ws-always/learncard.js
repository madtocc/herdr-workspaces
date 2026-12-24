// Not for me on a task's card (taskpage.js): it's put away, and one line is offered for the assistant's instructions, to change and
// save; and What it learned, in Setup: the lines saved that are in the instructions still, each with Change and Remove. Only a press
// on Save the line (or Save, Remove) changes the instructions, by what's in the box at that moment (the switcher's assistlearn.js).
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, home, writeTextFile } from "herdr";
import { ANSWER_KEY } from "./alwaysfacts.js";
import { handPath, offerPair, LINE_MAX } from "./assistfacts.js";
import { isIgnored } from "./setupfacts.js";

const WAIT_MS = 20e3, OFFER_MS = 65e3;
const READ_MS = 1200; // a line that just came into the box can't be saved before it could be read
const tooLong = (n) => `That's ${n} of ${LINE_MAX} characters: shorten it.`;
const boxed = (t, state, wrong) => h_flex().flex_1().min_w(0).h(34).px(11).items_center().rounded(8).border_1().border_color(wrong ? t.blocked : t.input).bg(t.background).child(Input.new(state).w_full().text_size(13).text_color(t.foreground));

export class NoCard {
  constructor(page) { this.page = page; this.box = null; }
  clear() { this.box?.state.release(); this.box = null; }
  // The task as it was just read: a better line takes the place of the offered one, with its question, and neither changes once the
  // person typed something.
  settle(r, body, cx) {
    const o = r.state === "away" && !r.learned ? offerPair(r, body) : null, text = o?.line;
    if (!text) return this.clear();
    if (this.box?.id !== r.id) {
      this.clear();
      const state = InputState.new({ value: text, placeholder: "What to ignore from now on" }), b = { id: r.id, state, offered: text, ask: o.ask, at: 0, since: Date.now() };
      state.on("change", (_e, cx) => { this.page.err = null; cx.notify(); });
      this.box = b;
    }
    const b = this.box;
    b.waits = Boolean(body?.offer && !body.offer.made);
    if (text === b.offered) return;
    if (b.state.value() === b.offered) { b.state.set_value(text); b.ask = o.ask; b.at = Date.now(); cx?.timer.after(READ_MS + 50, (cx) => cx.notify()); }
    b.offered = text;
  }
  save(a, r, cx) {
    const text = this.box.state.value().trim();
    if (text && text.length <= LINE_MAX && !this.fresh()) this.page.hand(a, r, "task-learn", { line: text }, undefined, cx);
  }
  fresh() { return Date.now() - this.box.at < READ_MS; }

  draw(t, a, r, ui) {
    const undo = ui.link("task-undo", "Undo", (cx) => { if (!ui.busy) this.page.send(a, r, "task-undo", cx); }), b = this.box, off = ui.busy || this.page.handing;
    if (r.learned) return [div().id("task-learned").child("Saved to its instructions. You can change it in Setup, under What it learned.")];
    if (!b) return [this.page.foot(ui.main("task-once", "OK", true, (cx) => { this.page.close(); cx.notify(); }), undo)];
    const text = b.state.value().trim(), long = text.length > LINE_MAX, waits = b.waits && Date.now() - b.since < OFFER_MS && b.state.value() === b.offered;
    return [div().id("task-no-ask").mb(9).child(b.ask), this.page.label(t, "task-no-label", "It would add this line to its instructions"),
      h_flex().id("task-no-line").child(boxed(t, b.state, long)),
      ...(long ? [div().id("task-no-long").mt(5).text_size(12.5).text_color(t.blocked).child(tooLong(text.length))] : []),
      this.page.foot(ui.main("task-learn", "Save the line", true, (cx) => this.save(a, r, cx), { off: off || !text || long || this.fresh() }), ui.btn("task-once", "Just this once", false, (cx) => { this.page.close(); cx.notify(); }), undo,
        waits ? this.page.note(t, "Finding better words…") : null)];
  }
}

export class LearnedPart {
  constructor(host) { Object.assign(this, { host, key: null, edit: null, jobs: [], err: {} }); }
  clear() { this.edit?.state.release(); Object.assign(this, { edit: null, err: {} }); }
  // The assistant's file is read by Your workspaces (assistsetup.js) for all of Setup.
  tick(cx, a) {
    for (const j of [...this.jobs]) {
      const all = shared(ANSWER_KEY) ?? {}, x = all[j.id];
      if (!x && Date.now() - j.at < WAIT_MS) continue;
      if (x) { const left = { ...all }; delete left[j.id]; setShared(ANSWER_KEY, left); }
      this.jobs = this.jobs.filter((y) => y !== j);
      if (!x?.ok) this.err[j.line] = x?.error ?? "No answer from the sidebar: try again";
      else if (this.edit?.id === j.line) this.stop();
      this.host.spaces.set = null;
      cx.notify();
    }
    const key = a && this.host.isAssistant(a) && this.host.page.view(a) === "setup" ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { this.clear(); this.key = key; }
  }
  stop() { this.edit?.state.release(); this.edit = null; }
  lines(a) { const texts = (a.watches ?? []).map((w) => w.instruction); return (this.host.spaces.file?.learned ?? []).filter((l) => texts.some((x) => isIgnored(x, l.text))); }
  open(l, cx) {
    this.stop();
    delete this.err[l.id];
    const state = InputState.new({ value: l.text });
    state.on("change", (_e, cx) => { delete this.err[l.id]; cx.notify(); });
    this.edit = { id: l.id, was: l.text, state };
    state.focus();
    cx.notify();
  }
  send(a, line, what, cx) {
    if (this.jobs.length) return;
    if (!this.host.switcherHere()) { this.err[line] = "Show the sidebar to do this"; cx.notify(); return; }
    const id = `${Date.now()}-al-${Math.random().toString(36).slice(2, 9)}`, job = { id, line, at: Date.now() };
    delete this.err[line];
    this.jobs.push(job);
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify({ line, ...what }), null); this.host.ask({ action: "assistant-learned", ws: a.ws, agent: a.id, id }); }
      catch { this.jobs = this.jobs.filter((x) => x !== job); this.err[line] = "It couldn't be saved: try again"; cx.notify(); }
    });
    cx.notify();
  }
  draw(t, a, ui) {
    const out = [div().id("learned-head").mt(22).text_size(13.5).font_medium().child("What it learned"), div().mt(3).mb(6).text_size(12.5).text_color(t.muted).child("Lines you saved from Not for me.")];
    if (!this.host.spaces.file) return out;
    const l = this.lines(a), busy = this.jobs.length > 0;
    if (!l.length) return [...out, div().id("learned-none").text_size(12.5).text_color(t.muted).child("Nothing yet.")];
    for (const x of l) {
      const e = this.edit?.id === x.id ? this.edit : null, text = e?.state.value().trim() ?? "", long = text.length > LINE_MAX, id = `learned-${x.id}`;
      out.push(v_flex().id(id).flex_none().py(8).border_b(1).border_color(t.border).child(e
        ? h_flex().gap(9).items_center().child(boxed(t, e.state, long)).child(ui.btn(`${id}-save`, "Save", false, (cx) => { if (text === e.was) { this.stop(); cx.notify(); } else this.send(a, x.id, { was: e.was, text }, cx); }, { off: busy || !text || long })).child(ui.link(`${id}-cancel`, "Cancel", (cx) => { this.stop(); cx.notify(); }))
        : h_flex().gap(14).items_center().child(div().flex_1().min_w(0).text_size(13).child(x.text)).child(ui.link(`${id}-change`, "Change", (cx) => { if (!busy) this.open(x, cx); })).child(ui.link(`${id}-remove`, "Remove", (cx) => this.send(a, x.id, { was: x.text, drop: true }, cx))))
        .when(long || Boolean(this.err[x.id]), (el) => el.child(div().id(`${id}-err`).mt(4).text_size(12).text_color(t.blocked).child(long ? tooLong(text.length) : this.err[x.id] ?? ""))));
    }
    return out;
  }
}
