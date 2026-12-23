// What the assistant's agents can use, as the person switches it: in Setup for every task, on a Start card for that one. The
// rules are usesfacts.js's; the list is read by the switcher (assistconns.js) when one of the two opens, the Claude account's own
// for Setup and that of the folder the agent would start in for a card, and kept in the assistant's own folder. Here it's only read from there, and never while drawing.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, home, readTextFile, writeTextFile } from "herdr";
import { ANSWER_KEY } from "./alwaysfacts.js";
import { assistantPath, parseAssistant, handPath, connsPath, agoWords } from "./assistfacts.js";
import { LIST_RUN_MS, TOOLS_RUN_MS, parseConns, connectorsOf, isOn, withPick, shownOf, blindOf, toolsStale, reading, usesWords, listed, nameOf } from "./usesfacts.js";
import { switchOf } from "./assistsetup.js";

const WAIT_MS = 20e3;       // for the switcher's answer
const ROWS = 24;            // connectors drawn at once in Setup
const TWO_COLUMNS = 480;    // Setup's width from which there are two
// Whose list a Start card needs: another agent, workspace or project picked is another one.
const keyOf = (s) => `${s.id}/${s.ws}/${s.project ?? ""}/${s.preset}/${s.mark}`;
const NOTES = { auth: "Needs signing in", failed: "Doesn't answer now", pending: "Claude asks you about it in the agent's tab" };

export class UsesPart {
  constructor(host) { this.host = host; this.clear(); }
  clear() { Object.assign(this, { key: null, for: null, at: 0, asked: null, on: null, seen: null, reading: false, conns: null, uses: null, items: null, jobs: [], err: {}, tools: null }); }

  // Whose list is wanted now: Setup's (the assistant's own account), or that of the agent picked on the Start card.
  wants(a) {
    const s = this.host.tasks.start;
    if (this.host.page.view(a) === "setup") return { key: "setup" };
    return s?.ws && s.preset ? { key: keyOf(s), workspace: s.ws, project: s.project ?? null, preset: s.preset } : null;
  }
  tick(cx, a) {
    const key = this.host.isAssistant(a) ? `${a.ws}/${a.id}/${a.gen}` : null;
    if (key !== this.key) { this.clear(); this.key = key; }
    const want = key ? this.wants(a) : null;
    if ((want?.key ?? null) !== this.for) { Object.assign(this, { for: want?.key ?? null, on: null, items: null, tools: null, err: {} }); if (want) this.ask(a, want); cx.notify(); }
    if (!want) return;
    this.answers(cx);
    const s = this.host.asst, seen = `${s.set}/${s.conns}`;
    if (this.seen !== seen && !this.reading) this.read(cx, a, seen);
    // One of the three is on for this task: whether its tools can be read is said before Start.
    if (want.preset && this.items && this.tools !== want.key && this.view(this.host.tasks.start).some((c) => c.read && c.on)) { this.tools = want.key; if (toolsStale(this.account())) this.ask(a, want, true); }
  }
  ask(a, want, tools = false) {
    this.at = Date.now();
    this.asked = this.host.switcherHere() ? this.host.ask({ action: "assistant-connectors", ws: a.ws, agent: a.id, workspace: want.workspace ?? null, project: want.project ?? null, preset: want.preset ?? null, tools }).id : null;
  }
  read(cx, a, seen) {
    this.reading = true;
    const key = this.key;
    cx.spawn(async (cx) => {
      try {
        const [conns, who] = [parseConns(await readTextFile(connsPath(home(), a)).catch(() => null)), parseAssistant(await readTextFile(assistantPath(home())).catch(() => null))];
        if (this.key !== key) return;
        Object.assign(this, { conns, seen, uses: who.corrupt ? this.uses ?? {} : who.uses });
        this.lay();
      } finally { this.reading = false; cx.notify(); }
    });
  }
  account() { const id = this.on?.key; return id && this.conns && Object.hasOwn(this.conns.accounts, id) ? this.conns.accounts[id] : null; }
  lay() { const x = this.account(); this.items = x?.servers ? connectorsOf(x.servers) : null; }
  take(id) {
    const all = shared(ANSWER_KEY) ?? {}, x = all[id];
    if (x) { const left = { ...all }; delete left[id]; setShared(ANSWER_KEY, left); }
    return x ?? null;
  }
  answers(cx) {
    const x = this.asked ? this.take(this.asked) : null, late = Date.now() - this.at > WAIT_MS;
    if (x || (!this.on && (late || !this.asked))) {
      // No answer, or a refusal: nothing is known of its account, which is what the card then says.
      if (x || !this.on) this.on = x?.ok ? { claude: x.claude, account: x.account, key: x.key } : this.on ?? { claude: true, account: null, key: null };
      this.asked = null;
      this.lay();
      cx.notify();
    }
    for (const job of [...this.jobs]) {
      const y = this.take(job.id);
      if (!y && Date.now() - job.at < WAIT_MS) continue;
      if (y?.ok) { this.seen = null; this.uses = { ...this.uses, [job.use]: { on: job.on, rules: [] } }; } else { this.err[job.use] = y?.error ?? "No answer from the sidebar: try again"; this.seen = null; }
      this.jobs = this.jobs.filter((z) => z !== job);
      cx.notify();
    }
  }

  // "wait": still being read. "none": its program has no connectors of Claude's. "blank": they can't be told. "list".
  state(s = null) {
    if ((s && this.for !== keyOf(s)) || !this.on || !this.uses) return "wait";
    if (!this.on.claude) return "none";
    if (this.items) return "list";
    const x = this.account();
    return !this.on.account || (x?.failed && !reading(x)) || Date.now() - this.at > LIST_RUN_MS + WAIT_MS ? "blank" : "wait";
  }
  // Why the list isn't there, as a sentence.
  blank() { return this.account()?.why === "trust" ? "Claude doesn't trust this folder yet." : this.on?.account ? "Its connectors couldn't be read." : "Herdr can't tell which Claude account it runs on."; }
  // What a start does while there's no list to go by.
  without() { return this.blank().replace(/\.$/, ", so it starts without any."); }
  look() { this.for = null; }
  view(s = null) { return (this.items ?? []).map((c) => ({ ...c, on: isOn(c.id, this.uses, s?.picks) })); }
  // Those on that the agent wouldn't get, since their tools couldn't be read.
  blind(items) { const x = this.account()?.tools; return x && !reading(x, Date.now(), TOOLS_RUN_MS) && (x.names || x.failed) ? blindOf(items, x.names) : []; }

  // --- the Start card ---

  chip(s) {
    const st = this.state(s);
    if (st === "none") return null;
    if (st === "wait") return { value: "reading…", wait: true, note: null };
    if (st === "blank") return { value: "no connectors", wait: false, note: this.without(), again: true };
    const l = this.view(s), off = this.blind(l), names = listed(off.map((id) => l.find((c) => c.id === id)?.name ?? nameOf(id)));
    return { value: usesWords(l.filter((c) => c.on && !off.includes(c.id)).length), wait: false, note: off.length ? `${names} couldn't be read, so this agent starts without ${off.length === 1 ? "it" : "them"}.` : null };
  }
  // What goes with Start: the connectors as the card shows them, null when it can't name them.
  handed(s) {
    const st = this.state(s), l = this.view(s);
    return st === "none" ? null : { shown: st === "list" ? shownOf(l) : null, without: st === "list" ? this.blind(l) : [], picks: s.picks };
  }
  menu(t, s, pick) {
    const say = (text) => div().id("task-uses-say").text_size(12.5).text_color(t.muted).child(text), l = this.view(s);
    if (this.state(s) !== "list") return [say(this.without())];
    if (!l.length) return [say("It has no connectors.")];
    const off = this.blind(l), old = this.account()?.failed ? ` This list is from ${agoWords(this.account().at).replace(/^(at|on) /, "")}: it couldn't be read again.` : "";
    return [h_flex().id("task-uses").gap(7).flex_wrap().children(l.map((c) => h_flex().id(`task-uses-${c.id}`).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1().border_color(c.on ? t.accent : t.input).bg(c.on ? t.selected : t.background)
      .text_size(13).text_color(c.on ? t.foreground : t.muted).when(Boolean(NOTES[c.state]), (el) => el.tooltip(NOTES[c.state])).cursor_pointer().hover((x) => x.text_color(t.foreground))
      .on_click((_e, cx) => { pick(() => { s.picks = withPick(s.picks, this.uses, c.id, !c.on); if (c.read && !c.on) this.tools = null; })(cx); })
      .when(c.on, (el) => el.child(div().text_size(11).text_color(t.accent).child("✓"))).child(c.name)
      .when(c.on && c.read, (el) => el.child(div().text_size(12).text_color(t.muted).child(off.includes(c.id) ? "can't be read" : "read only"))))),
    say(`For this task only.${old}`)];
  }

  // --- Setup ---

  switch(a, c, cx) {
    if (!this.host.switcherHere()) { this.err[c.id] = "Show the sidebar to do this"; cx.notify(); return; }
    const id = `${Date.now()}-au-${Math.random().toString(36).slice(2, 9)}`, job = { id, use: c.id, on: !c.on, at: Date.now() };
    delete this.err[c.id];
    this.jobs.push(job);
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), a, id), JSON.stringify({ use: c.id, on: job.on, was: c.on }), null); this.host.ask({ action: "assistant-uses", ws: a.ws, agent: a.id, id }); }
      catch { this.jobs = this.jobs.filter((x) => x !== job); this.err[c.id] = "It couldn't be saved: try again"; cx.notify(); }
    });
    cx.notify();
  }
  draw(t, a, ui) {
    const st = this.for === "setup" ? this.state() : "wait", x = this.account(), say = (id, text) => div().id(id).text_size(12.5).text_color(t.muted).child(text);
    const again = ui.link("uses-again", "Try again", (cx) => { this.for = null; cx.notify(); });
    const out = [div().id("uses-head").mt(22).text_size(13.5).font_medium().child("What its agents can use"),
      div().mt(3).mb(6).text_size(12.5).text_color(t.muted).child("For the agents that Start puts on a task. You can change it there for one task. A project's own connectors show there.")];
    if (st === "wait") return [...out, say("uses-reading", "Reading…")];
    if (st !== "list") return [...out, h_flex().gap(10).items_center().flex_wrap().child(say("uses-blank", `${this.blank()} Its agents start without any until they can be.`)).child(again)];
    const l = this.view();
    if (!l.length) return [...out, say("uses-none", "Its Claude account has no connectors.")];
    const { rows, nav } = this.host.part(t, "uses", l, ROWS, ui), wide = Math.min(this.host.page.rightW(), 728) >= TWO_COLUMNS;
    const at = wide ? Math.max(1, Math.floor(rows.length / 2), rows.filter((c) => c.read).length) : rows.length;
    const col = (id, part) => v_flex().id(id).flex_1().min_w(0).children(part.map((c) => this.row(t, a, c)));
    return [...out, h_flex().id("uses").gap(28).items_start().child(col("uses-1", rows.slice(0, at))).when(rows.length > at, (el) => el.child(col("uses-2", rows.slice(at)))), ...nav,
      ...(x.failed ? [h_flex().mt(6).gap(10).items_center().flex_wrap().child(say("uses-old", `This list is from ${agoWords(x.at).replace(/^(at|on) /, "")}: it couldn't be read again.`)).child(again)] : [])];
  }
  row(t, a, c) {
    const job = this.jobs.find((x) => x.use === c.id), on = job ? job.on : c.on, note = [c.read ? "When on, it can only read" : null, NOTES[c.state]].filter(Boolean).join(" · "), err = this.err[c.id];
    return v_flex().id(`uses-${c.id}`).flex_none().py(6).border_b(1).border_color(t.border).child(h_flex().gap(12).items_center()
      .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).font_medium().child(c.name)).when(Boolean(note), (el) => el.child(div().text_size(12).text_color(t.muted).child(note))))
      .child(switchOf(t, `uses-${c.id}-on`, on, Boolean(job), on ? `Switch ${c.name} off for its agents` : `Switch ${c.name} on for its agents`, (cx) => this.switch(a, c, cx))))
      .when(Boolean(err), (el) => el.child(div().id(`uses-${c.id}-err`).mt(3).text_size(12).text_color(t.blocked).child(err)));
  }
}
