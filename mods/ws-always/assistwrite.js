// The assistant's By itself and How you write, in Setup. The switches and the files are saved at once, the lines and the number as
// they're typed (typed.js), each with what was shown, so another window's change isn't written over. They're read from the assistant's
// own file, which Your workspaces (assistsetup.js) reads for both. What's wrong with a file is looked at here as it is
// before a reply (assisthow.js), never while drawing.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState } from "gpui-base";
import { shared, setShared, home, exec, readTextFile, writeTextFile, pickFiles } from "herdr";
import { ANSWER_KEY, PROVIDER_NAMES, dayKey } from "./alwaysfacts.js";
import { handPath, HOW_MAX, HOW_FILES, PER_DAY_MAX, morningAt } from "./assistfacts.js";
import { researchCost } from "./assistlook.js";
import { readHowFile } from "./assisthow.js";
import { switchOf, RESEARCH_WORDS, numberIn, numberBox } from "./assistsetup.js";

const WAIT_MS = 20e3, LOOK_MS = 20e3;

export class WritePart {
  constructor(host) { Object.assign(this, { host, key: null, file: null, box: null, num: null, looked: [], lookedAt: 0, looking: false, jobs: [], picking: false, err: {} }); }
  clear() {
    for (const b of [this.box, this.num]) if (b) { this.host.typing.now(b.k); b.state.release(); }
    Object.assign(this, { file: null, box: null, num: null, looked: [], lookedAt: 0, err: {} });
  }
  tick(cx, a) {
    this.answers(cx);
    const key = a && this.host.isAssistant(a) && this.host.page.view(a) === "setup" ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { this.clear(); this.key = key; }
    const file = key && this.host.spaces.key === key ? this.host.spaces.file : null;
    if (!file) return;
    const moved = file !== this.file;
    if (moved) { this.file = file; this.settle(a, file.how.text); cx.notify(); }
    this.settleNumber(a, file.by.perDay, cx);
    if (!this.looking && (moved || Date.now() - this.lookedAt > LOOK_MS)) this.look(cx, file.how.files);
  }
  settle(a, cur) {
    const typed = this.host.typing;
    if (!this.box) {
      const k = `how/${this.key}`, state = TextareaState.new({ value: typed.text(k, cur), rows: 3, placeholder: "Short and friendly, no exclamation marks…" }), b = { k, state, last: state.value(), saved: cur, theirs: cur };
      state.on("change", (_e, cx) => {
        const text = state.value();
        if (this.box !== b || text === b.last) return;
        b.last = text;
        typed.put(k, { a, action: "assistant-how", fields: {}, what: (text, was) => ({ text, was }), max: HOW_MAX, over: (n) => `That's ${n} of ${HOW_MAX} characters: shorten it, or it isn't kept` }, text, b.saved);
        cx.notify();
      });
      this.box = b;
    }
    const b = this.box;
    b.theirs = cur;
    b.saved = typed.text(b.k, cur);
    // Spaces and line breaks at its ends aren't kept: no reason to take them out of the box.
    if (!typed.get(b.k) && b.state.value().trim() !== b.saved.trim()) this.fill(b.saved);
  }
  // The number of pieces of research a day. Only one that can be is saved; one that another window changed meanwhile is shown.
  settleNumber(a, cur, cx) {
    const typed = this.host.typing;
    if (!this.num) {
      const k = `perday/${this.key}`, state = InputState.new({ value: typed.text(k, String(cur)), placeholder: "5" }), b = { k, state, last: state.value(), cur };
      state.on("change", (_e, cx) => {
        const text = state.value().trim(), n = numberIn(text, PER_DAY_MAX);
        if (this.num !== b || text === b.last) return;
        b.last = text;
        delete this.err.perDay;
        if (n === null) { typed.drop(k); this.err.perDay = `A number from 0 to ${PER_DAY_MAX}. It's still ${b.cur}.`; }
        else typed.put(k, { a, action: "assistant-by", fields: {}, what: (text, was) => ({ perDay: Number(text), was: Number(was) }), max: 2, over: () => "That's too long" }, String(n), String(b.cur));
        cx.notify();
      });
      this.num = b;
    }
    const b = this.num, job = typed.get(b.k);
    b.cur = cur;
    if (job?.clash) { typed.drop(b.k); this.err.perDay = "It was changed in another window: here it is as it is now."; this.host.spaces.set = null; }
    else if (job) return;
    const now = Number(typed.text(b.k, String(cur))), n = numberIn(b.state.value(), PER_DAY_MAX);
    if ((job?.clash || n !== null) && n !== now) { b.last = String(now); b.state.set_value(b.last); cx.notify(); }
  }
  fill(text) { this.box.last = text; this.box.state.set_value(text); }
  look(cx, files) {
    this.looking = true;
    const key = this.key;
    cx.spawn(async (cx) => {
      try { const l = await Promise.all(files.map((f) => readHowFile({ exec, readTextFile }, f, home()))); if (this.key === key) this.looked = l.map(({ path, name, wrong, real }) => ({ path, name, wrong, real })); }
      finally { this.looking = false; this.lookedAt = Date.now(); cx.notify(); }
    });
  }

  // --- presses ---

  press(a, slot, action, what, cx) {
    if (!this.host.switcherHere()) { this.err[slot] = "Show the sidebar to do this"; cx.notify(); return; }
    const id = `${Date.now()}-aw-${Math.random().toString(36).slice(2, 9)}`, job = { id, slot, what, at: Date.now() };
    delete this.err[slot];
    this.jobs.push(job);
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify(what), null); this.host.ask({ action, ws: a.ws, agent: a.id, id }); }
      catch { this.jobs = this.jobs.filter((x) => x !== job); this.err[slot] = "It couldn't be saved: try again"; cx.notify(); }
    });
    cx.notify();
  }
  answers(cx) {
    for (const job of [...this.jobs]) {
      const all = shared(ANSWER_KEY) ?? {}, x = all[job.id];
      if (!x && Date.now() - job.at < WAIT_MS) continue;
      if (x) { const left = { ...all }; delete left[job.id]; setShared(ANSWER_KEY, left); }
      if (!x?.ok) this.err[job.slot] = x?.error ?? "No answer from the sidebar: try again";
      this.host.spaces.set = null; // read again: what's shown is what the file has
      this.jobs = this.jobs.filter((y) => y !== job);
      cx.notify();
    }
  }
  // The picker can stay open while the page goes: what's picked is added all the same.
  add(a, cx) {
    if (this.picking) return;
    this.picking = true;
    delete this.err.files;
    cx.spawn(async (cx) => {
      try { const l = await pickFiles({ prompt: "Add", multiple: true }); if (l?.length) this.press(a, "files", "assistant-how", { add: l }, cx); }
      catch { this.err.files = "That file can't be added"; }
      finally { this.picking = false; cx.notify(); }
    });
  }

  // --- drawing ---

  draw(t, a, ui) {
    const head = (id, title, words) => [div().id(id).mt(22).text_size(13.5).font_medium().child(title), div().mt(3).mb(6).text_size(12.5).text_color(t.muted).child(words)];
    const bad = (id, words) => div().id(id).mt(5).text_size(12).text_color(t.blocked).child(words), out = head("by-head", "By itself", "Before you press anything. What changes something always waits for Start.");
    const b = this.box, f = this.file;
    if (!f || !b) return [...out, div().id("by-reading").text_size(12.5).text_color(t.muted).child("Reading…")];
    const days = this.host.tasks.file?.days ?? {}, day = dayKey(Date.now()), today = (k) => Number(days[day]?.[k]) || 0;
    const row = (k, name, words, more = null) => {
      const flip = this.jobs.find((j) => j.slot === k), on = flip ? flip.what[k] : f.by[k];
      out.push(h_flex().id(`by-${k}`).py(8).gap(12).items_center().border_b(1).border_color(t.border)
        .child(v_flex().flex_1().min_w(0).child(div().text_size(13).font_medium().child(name)).child(div().text_size(12.5).text_color(t.muted).child(words))).when(Boolean(more), (el) => el.child(more))
        .child(switchOf(t, `by-${k}-on`, on, Boolean(flip), `Switch ${name} ${on ? "off" : "on"}`, (cx) => this.press(a, k, "assistant-by", { [k]: !on, was: on }, cx))));
      if (this.err[k]) out.push(bad(`by-${k}-err`, this.err[k]));
    };
    row("replies", "Write replies", "To messages that wait for your answer. You copy and send them.");
    const typing = this.host.typing.get(this.num?.k), wrong = this.err.perDay ?? typing?.err ?? null;
    row("research", "Do research", RESEARCH_WORDS, h_flex().id("by-perday").flex_none().gap(9).items_center().children(this.num ? [numberBox(t, this.num.state, Boolean(wrong))] : []).child(div().text_size(12.5).text_color(t.muted).child(`a day, ${today("research")} used`)));
    if (wrong) out.push(bad("by-perday-err", wrong));
    const at = morningAt(a);
    row("morning", "Morning message", at ? `In this chat at ${at}: what needs you, and what it did by itself. Its time is under Details.` : "In this chat, once it has hours.");
    const runs = this.host.programOf(a);
    out.push(div().id("by-cost").mt(8).text_size(12.5).text_color(t.muted).child(`${runs === "claude" ? "" : `It runs on ${PROVIDER_NAMES[runs] ?? runs}, so Claude looks things up for it, on your default Claude account. `}${researchCost(days, day)}`));
    const wrote = today("replies"), used = a.turnsUsed ?? 0;
    out.push(div().id("by-used").mt(8).text_size(12.5).text_color(t.muted).child(`Today it used ${used} of its ${a.dailyTurns} checks${wrote ? `, ${wrote} of them to write replies` : ""}. ${a.turnsNormal ? `A normal day uses about ${a.turnsNormal}` : "A busy day uses about 40"}. A check that finds nothing new uses none. A reply and a question to look up use one each.`));
    out.push(...head("how-head", "How you write", "Used for every reply."));
    const text = b.state.value(), job = this.host.typing.get(b.k), wide = Math.max(30, Math.floor((Math.min(this.host.page.rightW(), 728) - 40) / 7.2)), tall = Math.min(260, Math.max(64, text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0) * 20 + 24));
    out.push(div().id("how-text").h(tall).child(Textarea.new(b.state).size_full().p(10).rounded(8).border_1().border_color(job?.err ? t.blocked : t.input).bg(t.background).text_size(13).text_color(t.foreground)));
    if (job?.err) out.push(bad("how-err", job.clash ? "It was changed in another window too. What's in this box isn't saved." : job.err));
    if (job?.clash) out.push(h_flex().mt(7).gap(9).child(ui.btn("how-keep", "Keep this one", false, (cx) => { this.host.typing.mine(b.k, b.theirs); cx.notify(); })).child(ui.btn("how-theirs", "Use the other one", false, (cx) => { this.host.typing.drop(b.k); b.saved = b.theirs; this.fill(b.theirs); cx.notify(); })));
    const files = f.how.files, busy = this.jobs.some((j) => j.slot === "files"), nameOf = (p) => p.split("/").filter(Boolean).pop() ?? p;
    out.push(h_flex().id("how-files").mt(9).gap(9).items_center().flex_wrap().children(files.map((p, i) => {
      const x = this.looked.find((y) => y.path === p);
      return h_flex().id(`how-file-${i}`).h(26).pl(11).pr(5).gap(4).flex_none().items_center().rounded(13).border_1().border_color(x?.wrong ? t.blocked : t.input).text_size(12.5).tooltip(p).child(nameOf(p))
        .child(h_flex().id(`how-drop-${i}`).size(18).items_center().justify_center().rounded_full().text_color(t.muted).tooltip(`Take ${nameOf(p)} out`).when(!busy, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.press(a, "files", "assistant-how", { drop: p }, cx))).child("×"));
    })).child(files.length < HOW_FILES ? ui.link("how-add", busy ? "Adding…" : "Add a file…", (cx) => { if (!busy) this.add(a, cx); }) : div().text_size(12.5).text_color(t.muted).child(`${HOW_FILES} files at most`)));
    if (this.err.files) out.push(bad("how-files-err", this.err.files));
    this.looked.filter((x) => files.includes(x.path)).forEach((x, i) => {
      if (x.wrong) out.push(bad(`how-wrong-${i}`, `${x.name} ${x.wrong}. Replies are written without it.`));
      else if (x.real) out.push(div().id(`how-real-${i}`).mt(5).text_size(12).text_color(t.muted).child(`${x.name} is read from ${x.real}, outside your home folder.`));
    });
    return out;
  }
}
