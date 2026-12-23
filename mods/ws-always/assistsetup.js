// Make it your assistant…, and Stop being the assistant…: one small dialog, opened from an always-on agent's menu
// (ws-agents) and from its Setup, as props { assistant: { ws, agent, name, stop } } of this mod, as tall as what it says. Only a press here makes or
// stops one (the switcher's assistant.js does it), and it says first what changes.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, theme, home, readTextFile, closeOverlay, props, run } from "herdr";
import { STORE_KEY, ANSWER_KEY, statePath, parseState, belongsTo } from "./alwaysfacts.js";
import { MAKE_TURNS, openFindings, becomeWords } from "./assistfacts.js";

const WAIT_MS = 20e3;
export const assistantDialog = (a, stop) => ({ mod: "ws-always", kind: "dialog", modal: true, width: 520, props: { assistant: { ws: a.ws, agent: a.id, name: a.name, stop } } });

export class AssistantDialog {
  constructor(p, host, cx) {
    Object.assign(this, { p, host, pending: null, error: null, open: null });
    this.handle = cx.focus_handle();
    this.turns = InputState.new({ value: String(MAKE_TURNS), placeholder: String(MAKE_TURNS) });
    this.turns.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.turns.on("submit", (_e, cx) => this.go(cx));
    this.look();
    // Who the assistant was as this was drawn: another window's press since then refuses this one.
    this.set = this.asst?.set ?? null;
    if (!p.stop) cx.spawn(async (cx) => {
      const text = await readTextFile(statePath(home(), { ws: p.ws, id: p.agent })).catch(() => null), st = text == null ? null : parseState(text);
      this.open = st && !st.corrupt && this.a && belongsTo(this.a, st) ? openFindings(st) : 0;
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
  number() { const v = this.turns.value().trim(), n = Number(v); return /^\d+$/.test(v) && n <= 500 ? n : null; }
  go(cx) {
    if (this.pending) return;
    const { ws, agent, stop } = this.p, dailyTurns = this.number();
    this.error = !stop && dailyTurns === null ? "Checks a day is a number from 0 to 500" : !this.host.switcherHere() ? "Show the sidebar to do this" : null;
    if (!this.error) this.pending = this.host.ask(stop ? { action: "assistant-stop", ws, agent, rev: this.set } : { action: "assistant-make", ws, agent, dailyTurns, rev: this.set });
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
    const say = (id, text) => div().id(id).mt(4).text_size(13).text_color(t.muted).child(text);
    return v_flex().id("assistant-dialog").track_focus(this.handle).w_full().px(22).py(20).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(div().text_size(17).font_semibold().child(stop ? `Stop ${name} being your assistant?` : `Make ${name} your assistant?`))
      .child(say("assistant-what", stop ? "It goes back to its report, with its open tasks in it, and to the checks a day it had before. Nothing it kept is lost, and agents it started go on where they are."
        : `It keeps its sources, approvals, hours and chat. ${becomeWords(this.open ?? 0)}`.trim()))
      .when(Boolean(other), (el) => el.child(say("assistant-other", `${other} is your assistant now. It goes back to its report.`)))
      .when(!stop, (el) => el.child(h_flex().id("assistant-turns").mt(14).py(11).gap(14).items_center()
        .child(v_flex().flex_1().min_w(0).child(div().text_size(13.5).font_medium().child("Checks a day")).child(div().text_size(12.5).text_color(t.muted).child(`${Number.isInteger(was) ? `It was ${was}. ` : ""}A busy day needs about 40.`)))
        .child(h_flex().w(56).h(30).px(10).flex_none().items_center().rounded(7).border_1().border_color(this.error ? t.blocked : t.input).bg(t.background).child(Input.new(this.turns).w_full().text_size(13).text_color(t.foreground)))))
      .when(Boolean(this.error), (el) => el.child(div().id("assistant-error").mt(6).text_size(12.5).text_color(t.blocked).child(this.error)))
      .child(h_flex().mt(18).gap(9).justify_end().child(btn("assistant-cancel", "Cancel", false, () => closeOverlay(props().overlay))).child(btn("assistant-go", stop ? "Stop being the assistant" : "Make it my assistant", true, (cx) => this.go(cx))));
  }
}
