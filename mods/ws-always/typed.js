// What's typed in a box that saves by itself (a reply, How you write): 0.8 s after the last key, and at once when its box goes
// (its task closed, another screen). It's kept here until the switcher says it's saved, so a box opened again meanwhile has it.
// The words go in a private file named by the ask's id, with what the box was opened on (was): what another window wrote
// since isn't written over, and the page then lets the person pick.
import { shared, setShared, home, writeTextFile } from "herdr";
import { ANSWER_KEY } from "./alwaysfacts.js";
import { handPath } from "./assistfacts.js";

const SAVE_MS = 800, WAIT_MS = 20e3;

export class Typed {
  constructor(host) { this.host = host; this.all = new Map(); this.done = new Map(); }
  // k: whose box. to: { a, action, fields, what(text, was), max, over(length) } says how it's saved, and what's too long.
  put(k, to, text, was) {
    const j = this.all.get(k);
    if (!j && text === was) return;
    const n = j ? Object.assign(j, { text, at: Date.now(), err: null }) : { ...to, text, was, at: Date.now(), sent: null, stuck: null, err: null, clash: false };
    this.all.set(k, n);
    if (text.length > to.max) { n.stuck = text; n.err = to.over(text.length); }
    else if (n.clash) { n.stuck = text; n.err = n.told; } // nothing is saved until one of the two is picked
    else n.stuck = null;
  }
  get(k) { return this.all.get(k) ?? null; }
  // The text a box opens with, the store having cur: what's typed and not saved yet, or was saved a moment ago.
  text(k, cur) {
    const j = this.all.get(k), d = this.done.get(k);
    if (j) return j.text;
    if (d && cur === d.was && Date.now() - d.at < 5000) return d.text;
    this.done.delete(k);
    return cur;
  }
  // Its box goes: saved now. One that couldn't be is tried once more.
  now(k) { const j = this.all.get(k); if (j) { j.at = 0; if (j.err && !j.clash && j.text.length <= j.max) j.stuck = null; } }
  drop(k) { this.all.delete(k); this.done.delete(k); }
  // The person's own over what another window wrote (cur).
  mine(k, cur) { const j = this.all.get(k); if (j) Object.assign(j, { was: cur, at: 0, stuck: null, err: null, clash: false }); }

  tick(cx) {
    for (const [k, j] of [...this.all]) {
      if (j.sent) {
        const all = shared(ANSWER_KEY) ?? {}, x = all[j.sent.id];
        if (!x && Date.now() - j.sent.at < WAIT_MS) continue;
        if (x) { const left = { ...all }; delete left[j.sent.id]; setShared(ANSWER_KEY, left); }
        const { text } = j.sent;
        j.sent = null;
        if (x?.ok) {
          this.done.set(k, { was: j.was, text, at: Date.now() });
          j.was = text;
          if (j.text === text) this.all.delete(k);
        } else Object.assign(j, { stuck: j.text, clash: Boolean(x?.stale), told: x?.error, err: x?.error ?? "No answer from the sidebar: it isn't saved yet" });
        cx.notify();
      } else if (j.text !== j.stuck && Date.now() - j.at >= SAVE_MS) this.send(k, j, cx);
    }
  }
  send(k, j, cx) {
    if (!this.host.switcherHere()) { Object.assign(j, { stuck: j.text, err: "Show the sidebar to save this" }); cx.notify(); return; }
    const id = `${Date.now()}-ty-${Math.random().toString(36).slice(2, 9)}`, sent = { id, text: j.text, at: Date.now() };
    j.sent = sent;
    cx.spawn(async (cx) => {
      try { await writeTextFile(handPath(home(), j.a, id), JSON.stringify(j.what(sent.text, j.was)), null); this.host.ask({ action: j.action, ws: j.a.ws, agent: j.a.id, ...j.fields, id }); }
      catch { if (j.sent === sent) Object.assign(j, { sent: null, stuck: j.text, err: "It couldn't be saved: change it to try again" }); cx.notify(); }
    });
  }
}
