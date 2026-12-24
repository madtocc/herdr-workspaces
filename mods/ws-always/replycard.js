// A reply on its task's card (taskpage.js): a box to change it in, its gaps marked and the first one selected, and one press
// that copies what's in the box and opens the message it answers. Herdr sends nothing.
//
// An open box never changes under the person but to follow another window's change of the same reply while it's untouched
// here: a reply to a later message is offered beside it. What's typed is saved by typed.js.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { REPLY_TEXT_MAX, gapsOf, replyText, answersTo, refKey, showsReply, offersReply, isWriting, agoWords } from "./assistfacts.js";

const NAMES = { slack: "Slack", github: "GitHub", gmail: "Gmail", googlecalendar: "Google Calendar" };
// A text with its gaps as one piece each: drawn as marks, and typed over whole.
const content = (text) => ({ text, tokens: gapsOf(text).map((g, i) => ({ range: { start: g.from, end: g.to }, token: { id: `gap-${i}`, text: text.slice(g.from, g.to), label: g.text || "…" } })) });
const range = (g) => ({ start: g.from, end: g.to });

export class ReplyCard {
  constructor(page) { this.page = page; this.host = page.host; this.box = null; }
  clear() {
    if (!this.box) return;
    this.host.typing.now(this.box.k);
    this.box.state.release();
    this.box = null;
  }
  // The open task as it was just read.
  settle(a, r, body) {
    const rep = showsReply(r, body) ? body.reply : null;
    if (this.box && (!rep || this.box.id !== r.id)) this.clear();
    if (!rep || !a) return;
    const typed = this.host.typing, b = this.box ?? this.make(a, r, rep), cur = replyText(rep);
    if (rep.key !== b.key && rep.key !== b.to) { b.newer = rep; return; }
    // Until a press on one of two replies is saved, the file still has both.
    Object.assign(b, { key: rep.key, to: rep.key === b.to ? null : b.to, newer: rep.newer ?? null, saved: typed.text(b.k, cur), theirs: cur });
    if (!typed.get(b.k) && b.state.value() !== b.saved) this.fill(b, b.saved);
  }
  make(a, r, rep) {
    const k = `${a.ws}/${a.id}/${a.gen}/${r.id}`, cur = replyText(rep), state = TextareaState.new({ rows: 3, placeholder: "Your reply" });
    const b = { id: r.id, k, a, state, key: rep.key, to: null, newer: null, saved: cur, theirs: cur, last: null, armed: false, copied: false };
    this.fill(b, this.host.typing.text(k, cur));
    state.on("change", (_e, cx) => this.typed(b, cx));
    this.box = b;
    this.toGap();
    return b;
  }
  fill(b, text) { b.last = text; b.armed = b.copied = false; b.state.set_value(gapsOf(text).length ? content(text) : text); }
  typed(b, cx) {
    const text = b.state.value();
    if (this.box !== b || text === b.last) return;
    Object.assign(b, { last: text, armed: false, copied: false });
    this.save(b, text);
    cx.notify();
  }
  save(b, text) {
    this.host.typing.put(b.k, { a: b.a, action: "task-reply", fields: { task: b.id }, what: (text, was) => ({ key: b.key, text, was }), max: REPLY_TEXT_MAX, over: (n) => `That's ${n} of ${REPLY_TEXT_MAX} characters: shorten it, or it isn't kept` }, text, b.saved);
  }
  toGap() {
    const g = this.box && gapsOf(this.box.state.value())[0];
    if (g) { this.box.state.focus(); this.box.state.set_selected_range(range(g)); }
  }

  // --- presses ---

  copy(a, r, cx) {
    const b = this.box, text = b.state.value();
    if (!text.trim()) return;
    if (gapsOf(text).length && !b.armed) { b.armed = true; this.toGap(); cx.notify(); return; }
    cx.write_to_clipboard(text);
    Object.assign(b, { armed: false, copied: true });
    this.host.typing.now(b.k);
    const to = answersTo(r, b.key);
    if (to?.url || to?.path) this.page.openAt(a, r, to, cx);
    cx.notify();
  }
  // Of two replies, the later one, in place of what's in the box…
  take(a, r, cx) {
    const b = this.box, n = b.newer, kept = this.page.body?.reply?.newer?.key === n.key;
    this.host.typing.drop(b.k);
    if (kept) { b.to = n.key; b.took = false; this.page.hand(a, r, "task-reply", { take: n.key }, undefined, cx); return; }
    Object.assign(b, { key: n.key, newer: null, saved: n.text, theirs: n.text });
    this.fill(b, n.text);
    this.toGap();
    cx.notify();
  }
  // … or the person's own, as the answer to that message too.
  keep(a, r, cx) {
    const b = this.box, text = b.state.value();
    if (text.length > REPLY_TEXT_MAX) return;
    this.host.typing.drop(b.k);
    b.to = b.newer.key;
    b.took = false;
    this.page.hand(a, r, "task-reply", { keep: b.newer.key, text }, undefined, cx);
  }
  // Picking one of the two was refused, or had no answer: what's in the box is saved as if it was just typed.
  tick() {
    const b = this.box;
    if (!b?.to || b.took || this.host.pending || this.page.handing) return;
    b.to = null;
    b.saved = b.theirs;
    if (b.state.value() !== b.theirs) this.save(b, b.state.value());
  }

  // --- drawing ---

  // "Slack": where the button leads, by what the message's source is.
  nameOf(a, to) { const s = (a.sources ?? []).find((x) => x.id === to?.source); return NAMES[s?.meta?.kind] ?? (/^https:\/\/([^/]+\.)?slack\.com\//.test(to?.url ?? "") ? "Slack" : /^https:\/\/github\.com\//.test(to?.url ?? "") ? "GitHub" : to?.url ? s?.title ?? "its page" : "its file"); }
  // side: what the card's note makes room for while there's nothing to say. used: "with it" or "without it", what was looked up.
  draw(t, a, r, ui, { done, start = null, side = null, used = null }) {
    const b = this.box, rep = this.page.body.reply, text = b.state.value(), gaps = gapsOf(text).length, to = answersTo(r, b.key), goes = Boolean(to?.url || to?.path), name = this.nameOf(a, to), job = this.host.typing.get(b.k), off = ui.busy || this.page.handing;
    const wide = Math.max(30, Math.floor((Math.min(this.host.page.rightW(), 728) - 90) / 7.2)), tall = Math.min(320, Math.max(72, text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0) * 20 + 24));
    const say = (id, words, color = t.muted) => div().id(id).mt(6).text_size(12.5).text_color(color).child(words);
    const mark = (c) => h_flex().h(c.line_height).px(5).items_center().rounded(4).border_1().border_color(t.working).when(c.selected, (el) => el.bg(t.selected)).text_color(t.working).child(c.token.label || "…");
    const whom = used && this.host.who(to?.by);
    const out = [...(used ? [this.page.label(t, "task-mine-used", `A reply${whom ? ` to ${whom}` : ""} ${used}`)] : []), div().id("task-mine").h(tall).child(Textarea.new(b.state).size_full().p(10).rounded(8).border_1().border_color(job?.err ? t.blocked : t.input).bg(t.background).text_size(13).text_color(t.foreground)
      .token(mark).on_token_click((e) => { b.state.focus(); b.state.set_selected_range(e.range); }))];
    if (job?.err) out.push(say("task-mine-err", job.clash ? "It was changed in another window too. What's in this box isn't saved." : job.err, t.blocked));
    if (job?.clash) out.push(h_flex().mt(7).gap(9).child(ui.btn("task-mine-keep", "Keep this one", false, (cx) => { this.host.typing.mine(b.k, b.theirs); cx.notify(); })).child(ui.btn("task-mine-theirs", "Use the other one", false, (cx) => { this.host.typing.drop(b.k); b.saved = b.theirs; this.fill(b, b.theirs); cx.notify(); })));
    const again = gaps > 1 ? `There are ${gaps} gaps left` : "There's a gap left";
    out.push(this.page.foot(ui.main("task-copy", b.armed && gaps ? again : goes ? `Copy and open ${name}` : "Copy", true, (cx) => this.copy(a, r, cx), { off: off || !text.trim() }), done, start,
      side && !(b.armed && gaps) && !b.copied ? side : this.page.note(t, b.armed && gaps ? "Fill it in, or press again to copy it as it is." : b.copied ? `Copied. Paste it ${goes && to.url ? `in ${name}` : "there"} and send it.` : "You send it. Herdr can't.")));
    for (const [i, f] of (rep.left ?? []).entries()) out.push(say(`task-left-${i}`, `${f.name} ${f.wrong}: this was written without it.`));
    if (rep.part) out.push(say("task-part-read", "Herdr had only a part of a message when it wrote this. Open the message to read the whole."));
    if (b.newer) {
      const last = answersTo(r, b.newer.key), chat = b.newer.chat, who = this.host.who(last?.by) ?? "Somebody";
      out.push(v_flex().id("task-newer").mt(14).pt(12).border_t(1).border_color(t.border).child(div().text_size(12.5).text_color(t.muted).child(chat ? "There's a newer one, as you asked in the chat:" : `${who} wrote again ${agoWords(Date.parse(last?.at) || Date.now())}. A reply to that:`))
        .child(div().id("task-newer-text").mt(5).text_size(13).child(b.newer.text.replace(/\[\[([^[\]]*)\]\]/g, "[$1]"))).child(h_flex().mt(9).gap(9).child(ui.btn("task-newer-take", "Use it instead", false, (cx) => this.take(a, r, cx), { off })).child(ui.btn("task-newer-keep", "Keep mine", false, (cx) => this.keep(a, r, cx), { off }))));
    } else if (offersReply(r)) out.push(isWriting(r) ? say("task-writing", "There's a later message. Writing a reply to it…") : h_flex().mt(10).gap(10).items_center().child(ui.btn("task-write", "Write a reply to the later message", false, (cx) => this.page.send(a, r, "task-write", cx), { off })));
    return out;
  }
}
