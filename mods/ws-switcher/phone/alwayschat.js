// The conversation with the assistant or another always-on agent, on a phone.
//
//   always_chat { ws, agent, before?, follow? }          its newest turns, who answers now, and what a message waits for
//   always_say { ws, agent, gen, act, text, finding? }   { is: "in", turn }: it lies in the agent's .chat-in and stays there until somebody
//                                                        answers, also when nobody can now. The one press after which something happens later
//   always_unsay { ws, agent, act, turn, again? }        Cancel, or Try again
//
// Nobody is answered here: an open window does it, else the background runner (alwaysrun.js), within the agent's limit for the day. A
// message takes along which workspaces are off for phones, so its answer is made without them; an answer that was made from one of
// those stays on the Mac (alwaysphone.js withheld). What's written on a phone is always a question: it never changes how an agent is set up.

import fs from "node:fs";
import { chatInDir, chatPath, chatLockPath, chatRequest, takeRequest, parseChat, emptyChat, plainId, runsChecks, CHAT_KEEP, CHAT_TEXT_MAX } from "../alwaysfacts.js";
import { chatOf, litFinding } from "../alwaysphone.js";
import { sumOf } from "./presses.js";
import { write } from "./book.js";
import { no as stop } from "./homes.js";

const no = (why, more) => ({ is: "no", why, ...more }), str = (v) => (typeof v === "string" ? v : "");
const ACTIONS = ["chat-say", "chat-cancel", "chat-again"];

export class AlwaysChat {
  // tasks: tasks.js, for who an agent is and for what is read.
  constructor({ reads, does, tasks, home }) {
    Object.assign(this, { reads, does, tasks, home, gate: reads.gate, from: tasks.from });
    this.from.chats = (now) => this.short(now);
    this.gate.add("always_chat", "one", (_p, a) => this.chat(a), null, false, { what: "always" })
      .add("always_say", "one", (p, a) => this.say(p, a), null, false, null, true)
      .add("always_unsay", "one", (p, a) => this.unsay(p, a), null, false, null, true);
    for (const what of ACTIONS) does.kind(what, { judge: (x) => this.judge(x), tells: (x) => (what === "chat-say" ? { turn: x.by?.turn } : {}) });
  }

  // --- what's read ---

  // The conversation as it will be once what lies in .chat-in is taken in, in the order it was written.
  read(a) {
    const chat = this.reads.needs.file(chatPath(this.home, a), parseChat, null) ?? emptyChat(a), dir = chatInDir(this.home, a);
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /^[A-Za-z0-9._-]+\.json$/.test(n)); } catch {}
    if (chat.corrupt || (chat.gen && chat.gen !== a.gen)) return chat;
    const asks = names.sort().map((n) => { try { return chatRequest(JSON.parse(fs.readFileSync(`${dir}/${n}`, "utf8"))); } catch { return { ok: false }; } }).filter((r) => r.ok).map((r) => r.req).sort((x, y) => x.at - y.at);
    return asks.reduce((c, r) => takeRequest(c, r), chat);
  }
  // Who would answer now. An open window does, also while the runner is on.
  who() { return this.reads.sessions.windows().length > 0 ? "window" : this.reads.needs.alive() ? "runner" : "nobody"; }
  sent(a, before = null, look = this.gate.look()) {
    const world = this.from.world(look), w = { ...world, loose: look.loose, finds: (ws, id, finding) => { const x = this.from.agents(ws).agents.find((y) => y.id === id); return x ? litFinding({ ...x, ws }, this.from.state({ ...x, ws }), finding, world) : null; }, whose: this.whose(look) }, its = this.from.assistant();
    let held = null;
    try { held = fs.statSync(chatLockPath(this.home, a)).mtimeMs; } catch {}
    const file = its.agent === a.id && its.ws === a.ws && its.gen === a.gen ? this.from.tasks(a) : null, o = chatOf({ a, st: this.from.state(a), chat: this.read(a), file, before, who: this.who(), held }, w);
    return { state: o.state, n: sumOf(o), ...o };
  }
  // Whose a row of Needs you is, by the rules of what a phone sees elsewhere: where the session stands (sessions.js; one that came since `at` with
  // the same address is another), the automations and runs a phone has (autoruns.js), and the specs and cards it can open. Null for all else.
  whose(look) {
    const { papers, sessions, autoruns, needs, cards } = this.reads, on = (ws) => look.on.find((d) => d.id === ws);
    let mine;
    const autos = () => (mine ??= autoruns.mine(needs.runner(), look.on, look)), paper = (d, id) => { const p = papers.of(d, look, (x) => x.r.id === id); return p.specs.length + p.decisions.length > 0; };
    return (group, o, at) => {
      if (group === "blocked" && o.terminal) { const { t, stands } = papers.stands(o.terminal, at, look); return stands === "on" ? sessions.place(t.id) : null; }
      if (group === "blocked") return autos().runs.find((r) => r.id === o.run)?.ws ?? null;
      const d = on(o.ws);
      if (!d) return null;
      const is = group === "allow" ? autos().automations[d.id].some((a) => a.name === o.automation) : group === "specs" ? paper(d, o.paper) : cards.of(d, look).some((e) => e.card?.id === o.card);
      return is ? d.id : null;
    };
  }
  // Every conversation a phone may have, for the nudge.
  short(look) { return look.on.flatMap((d) => this.from.agents(d.id).agents.map((a) => [d.id, a.id, this.sent({ ...a, ws: d.id }, null, look).n])); }

  async chat({ ws, agent, before, follow }) {
    await this.from.settle(ws);
    await this.reads.autoruns.known(this.gate.look().on);
    if (follow === true) this.from.begin();
    const a = this.agent(ws, agent);
    if (!a) throw stop("not_there");
    return this.sent(a, typeof before === "string" ? before : null);
  }
  agent(ws, id) { this.gate.ws(ws); const a = this.from.agents(ws).agents.find((x) => x.id === id); return a ? { ...a, ws } : null; }

  // --- presses ---

  // The ids that are off now, for whoever answers.
  without() { const now = this.gate.look(); return now.all.filter((d) => now.isOff(d.id)).map((d) => d.id); }
  put(a, id, what) {
    const dir = chatInDir(this.home, a);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    write(`${dir}/${id}.json`, JSON.stringify({ id, at: Date.now(), from: "phone", without: this.without(), ...what }));
  }
  // begin() looks once more whether its workspace is still on.
  press(run, a, what, turn, ask) {
    run.begin({ look: { what, on: a.name }, by: { agent: a.id, gen: a.gen, turn } });
    try { this.put(a, `${run.entry.phone}-${run.entry.act}`, ask); } catch { return no("write"); }
    return { is: "in", ...(what === "chat-say" && { turn }) };
  }
  say(phone, { ws, agent, gen, act, text, finding }) {
    const id = str(agent).slice(0, 200);
    return this.does.once({ phone, ws, what: "chat-say", act, asked: { agent: id, gen, text, finding } }, (run) => {
      const a = this.agent(ws, id);
      if (!a || a.gen !== gen) return no("gone");
      if (!runsChecks(a)) return no("setup");
      if (!str(text).replace(/\u0000/g, "").trim()) return no("text");
      if (text.length > CHAT_TEXT_MAX) return no("long");
      const c = this.read(a);
      if (c.corrupt || (c.gen && c.gen !== a.gen)) return no("damaged");
      return this.press(run, a, "chat-say", `${run.entry.phone}-${run.entry.act}`, { kind: "ask", text, ...(plainId(finding) && { finding }) });
    });
  }
  unsay(phone, { ws, agent, act, turn, again }) {
    const id = str(agent).slice(0, 200), what = again === true ? "chat-again" : "chat-cancel";
    return this.does.once({ phone, ws, what, act, asked: { agent: id, turn, again: again === true } }, (run) => {
      const a = this.agent(ws, id), c = a && this.read(a), t = c?.turns.find((x) => x.id === turn && x.role === "me");
      if (!t || c.corrupt) return no("gone");
      if (this.same(c, t, what)) return no("state");
      return this.press(run, a, what, t.id, { kind: again === true ? "retry" : "cancel", turn: t.id });
    });
  }
  // Whether it is as this press would leave it: nothing is left to cancel, or it waits (again) or was answered.
  same(c, t, what) { return what === "chat-cancel" ? !c.pending.includes(t.id) : c.pending.includes(t.id) || !(t.cancelled || c.turns.some((x) => x.id === `${t.id}-a` && x.error)); }

  // One that has no end: the file it would have written says it, or what came of that.
  judge(x) {
    const b = x.by, a = b && this.from.agents(x.ws).agents.find((y) => y.id === b.agent && y.gen === b.gen);
    if (!b) return { is: "never" };
    if (!a) return { is: "unsure" };
    const c = this.read({ ...a, ws: x.ws }), t = c.turns.find((y) => y.id === b.turn);
    if (c.corrupt) return { is: "unsure" };
    if (x.what === "chat-say") return { is: t ? "in" : c.turns.length < CHAT_KEEP ? "never" : "unsure" }; // older ones go
    return { is: !t ? "unsure" : t.took?.includes(`${x.phone}-${x.act}`) || this.same(c, t, x.what) ? "in" : "never" };
  }
}
