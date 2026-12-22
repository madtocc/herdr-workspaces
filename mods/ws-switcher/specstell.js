// Specs: telling the waiting agent what the person answered (Accept decision, Decline, Ask for
// changes, Reopen on a decision an agent proposed or accepted; Accept spec, Decline and Ask for changes
// on a spec an agent shaped, Build 2, with their own three messages). herdr-ws-spec appends each answer
// to the workspace's ~/.herdr/workspaces/<id>/decisions/told.jsonl as pending; this tick delivers
// it the way the pull request watcher does (prs.js deliver()) and appends one outcome per answer to
// told-done.jsonl beside it, a file only this tick writes (the CLI's appends to told.jsonl then never
// race a rewrite; both are read as one, tellfacts.js foldTold):
//
//   - the agent is still there (a live agent at the recorded terminal, in the card's tab when
//     there is a card, or else started before it wrote the proposal: hc get's created_ms): the
//     message waits until the agent is neither working nor asking, goes in with `hc send` (tried
//     again after 15 s when hc couldn't put it in), a toast "Told codex about api/ADR-0006" whose
//     click focuses the agent, and { key, told_at }. Several answers waiting for one agent go in
//     one message, in the order they were given.
//   - the agent is gone and there is a card: one dated line under the card's `## Notes`, a toast
//     "codex had ended; your words are on ACM-12" that opens the card, and { key, noted_at, card }.
//   - gone with no card: a toast saying nobody was told, and { key, nobody, at }.
//   - gone, for a round's answers (spec-answers): they're in the spec already, so never a card note; a toast
//     "claude had ended; your answers are in the spec" that shows Specs on the spec, and { key, nobody, ended, at }.
//
// With herdr-core away (no terminal at all in Herdr's look, as when it's restarting) nothing is
// decided: an answer isn't written off as gone because no agent could be seen.
// told.jsonl is read every couple of seconds, and at once when the Specs view says it changed
// something (shared workspaces.specs.changed). Only for a workspace with a `decisions` block
// (workspaces.defs' `specs`), and only while the "specs" experiment (Settings > Experimental) is on (the caller asks):
// otherwise nothing is told and the pending lines stay. Ticked like prs.js: by the background
// runner when it's on (runner/main.js; only what runner/herdr.js provides), else by the
// switcher's sidebar copy. tellfacts.js has the rules.

import { agents, terminals, shared, readTextFile, writeTextFile, hc, notify, appHome } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { liveLines } from "./withdrawfacts.js";
import {
  LOOK_MS, RESEND_MS, SETTLE_MS, CHANGED_KEY, parseLines, foldTold, byAgent, agentThere, isFree, createdOf, messagesOf,
  toldTitle, notedTitle, nobodyWhy, outcomeLine, appended, noteLine, messageOf, withNote, cardIdOf, oneLine,
  mergedAnswers, endedToast, endedOutcome,
} from "./tellfacts.js";

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CREATED_MS = 30e3; // hc get's answer for a terminal is kept this long
const said = (e) => String(e?.message ?? e);

export const toldFile = (def) => `${def.dir}/decisions/told.jsonl`;
export const doneFile = (def) => `${def.dir}/decisions/told-done.jsonl`;

export class SpecsTell {
  constructor() {
    this.pending = {};        // workspace -> [pending answer], from its told.jsonl
    this.looked = 0;
    this.looking = false;
    this.changedSeen = shared(CHANGED_KEY)?.at ?? null;
    this.busy = new Set();    // "<ws>|<terminal>": a send, a note or a look on its way
    this.tried = {};          // "<ws>|<terminal>" -> when hc send last failed
    this.sentAt = {};         // "<ws>|<terminal>" -> when a message last went in
    this.created = {};        // terminal -> { ms, at }: hc get's created_ms
    this.titles = {};         // "<ws>|<id>" -> its title ("" when the CLI couldn't say)
    this.unwritten = {};      // workspace -> [outcome]: done, not in told-done.jsonl yet (a write failed)
    this.handled = new Set(); // keys told, noted or given up on in this run: never again, whatever a look read
  }

  // The workspaces Specs is on in (a `decisions` block), as the switcher's defs say.
  defs() { return (shared("workspaces.defs") ?? []).filter((d) => d && !d.error && d.specs === true && PLAIN.test(String(d.id))); }

  // Every 500 ms, from the switcher's or the background runner's timer, while Specs is on.
  tick(cx) {
    const now = Date.now();
    const changed = shared(CHANGED_KEY)?.at ?? null;
    const asked = changed !== this.changedSeen;
    if (!this.looking && (asked || now - this.looked >= LOOK_MS)) {
      this.changedSeen = changed;
      this.looked = now;
      this.looking = true;
      cx.spawn(async () => { try { await this.look(); } catch (e) { console.log(`ws-switcher: couldn't read Specs' answers: ${said(e)}`); } finally { this.looking = false; } });
    }
    this.deliver(cx, now);
  }

  // Each workspace's told.jsonl and told-done.jsonl: what's still pending (and the outcomes a failed
  // write left).
  async look() {
    const pending = {};
    for (const d of this.defs()) {
      if (this.unwritten[d.id]?.length) await this.write(d, []);
      const text = await readTextFile(toldFile(d)).catch(() => null);
      if (!text) continue;
      const done = (await readTextFile(doneFile(d)).catch(() => null)) ?? "";
      // Of a deleted spec only its Decline is still told: its answers and its Accept are about a file that's gone.
      const { pending: list } = foldTold([...liveLines(parseLines(text), (l) => l.what === "spec-decline"), ...parseLines(done)]);
      const left = list.filter((e) => !this.handled.has(e.key));
      if (left.length) pending[d.id] = left;
    }
    this.pending = pending;
  }

  deliver(cx, now) {
    // herdr-core away (or not looked at yet): no terminal at all. Wait for a look that sees one.
    if (!(terminals() ?? []).length) return;
    const ag = agents();
    const defs = new Map(this.defs().map((d) => [d.id, d]));
    for (const [ws, all] of Object.entries(this.pending)) {
      const def = defs.get(ws);
      if (!def) continue; // turned off since the look: nothing is told, the lines stay
      const list = all.filter((e) => !this.handled.has(e.key));
      for (const [terminal, entries] of byAgent(list)) {
        const slot = `${ws}|${terminal}`;
        if (this.busy.has(slot)) continue;
        // Whether its agent is still there is asked per answer: an address can come back for another
        // agent, so one terminal may hold answers for the one there now and for one that ended.
        const c = this.created[terminal];
        const states = entries.map((e) => agentThere(e, ag, c && now - c.at < CREATED_MS ? c.ms : null));
        if (states.includes("ask")) {
          this.busy.add(slot);
          cx.spawn(async () => {
            try {
              const r = await hc(["get", "--json", "--", terminal]);
              this.created[terminal] = { ms: r?.code === 0 ? createdOf(r.stdout) : null, at: Date.now() };
            } catch { this.created[terminal] = { ms: null, at: Date.now() }; }
            finally { this.busy.delete(slot); }
          });
          continue;
        }
        const gone = entries.filter((_, i) => states[i] === "gone");
        const there = entries.filter((_, i) => states[i] === "there");
        if (gone.length) { this.busy.add(slot); cx.spawn(async () => { try { await this.gone(def, gone); } finally { this.busy.delete(slot); } }); continue; }
        const a = ag.find((x) => String(x.address) === terminal);
        if (!there.length || !isFree(a)) continue;
        if (now - (this.sentAt[slot] ?? 0) < SETTLE_MS || now - (this.tried[slot] ?? 0) < RESEND_MS) continue;
        this.busy.add(slot);
        cx.spawn(async () => {
          try { await this.tell(def, a, there, slot); }
          catch (e) { this.tried[slot] = Date.now(); console.log(`ws-switcher: couldn't tell ${terminal}: ${said(e)}`); }
          finally { this.busy.delete(slot); }
        });
      }
    }
  }

  // The answers' message into the agent's prompt. hc waits for a draft the person is typing
  // there, and refuses (nothing typed) if the agent turned out to be asking something.
  async tell(def, a, entries, slot) {
    const titles = await this.titlesOf(def, entries);
    const text = messagesOf(entries, titles);
    const r = await hc(["send", "--", String(a.address), text]);
    if (r?.code !== 0) { this.tried[slot] = Date.now(); return; }
    const at = new Date().toISOString();
    this.sentAt[slot] = Date.now();
    await this.write(def, entries.map((e) => ({ key: e.key, told_at: at })));
    notify({
      title: toldTitle(entries), body: text.split("\n")[0], level: "info",
      action: { name: "agent.focus", args: { terminal: String(a.address) } },
    });
  }

  // The agent has ended (or its address is another agent's now): the card gets the words, else
  // nobody does.
  async gone(def, entries) {
    const out = [];
    // A round's answers are in the spec already: no card note, one toast per spec (Specs offers Carry on).
    const rounds = mergedAnswers(entries.filter((e) => e.what === "spec-answers"));
    for (const e of entries) if (e.what === "spec-answers") out.push(endedOutcome(e, new Date().toISOString()));
    for (const e of rounds) notify(endedToast(def.id, e));
    entries = entries.filter((e) => e.what !== "spec-answers");
    if (!entries.length) return this.write(def, out);
    const titles = await this.titlesOf(def, entries);
    const byCard = new Map();
    for (const e of entries) {
      const card = oneLine(e.card);
      if (!card) { out.push({ key: e.key, nobody: nobodyWhy(e), at: new Date().toISOString() }); continue; }
      if (!byCard.has(card)) byCard.set(card, []);
      byCard.get(card).push(e);
    }
    for (const [card, list] of byCard) {
      const file = PLAIN.test(card) ? await this.cardFile(def, card) : null;
      // An answer whose words are on the card already (noted: the person's It doesn't) adds no line.
      const lines = list.filter((e) => e.noted !== true).map((e) => noteLine(messageOf(e, titles[e.id] ?? e.title ?? ""), Date.now()));
      const ok = file ? (lines.length ? await this.addNotes(file, lines) : true) : false;
      const at = new Date().toISOString();
      if (ok) {
        for (const e of list) out.push({ key: e.key, noted_at: at, card });
        notify({
          title: notedTitle(list[0]), body: (lines.length ? lines.map((l) => l.replace(/^- \S+: /, "")) : list.map((e) => messageOf(e, titles[e.id] ?? e.title ?? ""))).join(" "), level: "info",
          action: { name: `ws-switcher.show/board/${def.id}/${card}`, args: {} },
        });
      } else {
        for (const e of list) out.push({ key: e.key, nobody: `${nobodyWhy(e).replace(/ and no card names it$/, "")} and its card ${card} isn't there`, at });
      }
    }
    const nobody = out.filter((o) => "nobody" in o && !o.ended);
    if (nobody.length) {
      const ids = [...new Set(entries.filter((e) => nobody.some((o) => o.key === e.key)).map((e) => oneLine(e.id)))];
      notify({ title: `Nobody was told about ${ids.join(", ")}`, body: `${nobody[0].nobody}.`, level: "warning" });
    }
    await this.write(def, out);
  }

  // The card's file: tasks/<card>.md when its id is that, else the one whose id: says it.
  async cardFile(def, card) {
    const dir = `${def.dir}/tasks`;
    const first = `${dir}/${card}.md`;
    const t = await readTextFile(first).catch(() => null);
    if (t != null && cardIdOf(t, `${card}.md`) === card) return first;
    let names = [];
    try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); } catch { return null; }
    for (const n of names) {
      const text = await readTextFile(`${dir}/${n}`).catch(() => null);
      if (text != null && cardIdOf(text, n) === card) return `${dir}/${n}`;
    }
    return null;
  }

  // Lines under the card's ## Notes, written over the text that was read (tried again when the
  // card changed meanwhile).
  async addNotes(file, lines) {
    for (let i = 0; i < 3; i++) {
      const old = await readTextFile(file).catch(() => null);
      if (old == null) return false;
      let next = old;
      for (const l of lines) next = withNote(next, l);
      try { await writeTextFile(file, next, old); return true; } catch {}
    }
    return false;
  }

  // Outcomes onto told-done.jsonl's end, a file only this tick writes (no appendFile in a mod: read,
  // then write over that text). What can't be written is kept and tried at the next look.
  async write(def, outcomes) {
    for (const o of outcomes) this.handled.add(o.key);
    const all = [...(this.unwritten[def.id] ?? []), ...outcomes];
    if (!all.length) return;
    const file = doneFile(def);
    for (let i = 0; i < 3; i++) {
      const old = await readTextFile(file).catch(() => null);
      try { await writeTextFile(file, appended(old ?? "", all.map(outcomeLine)), old ?? null); this.unwritten[def.id] = []; return; } catch {}
    }
    this.unwritten[def.id] = all;
  }

  // The decisions' titles, for the message: the pending line's own, else herdr-ws-spec titles.
  async titlesOf(def, entries) {
    const out = {};
    const ask = [];
    for (const e of entries) {
      const k = `${def.id}|${e.id}`;
      if (oneLine(e.title)) out[e.id] = oneLine(e.title);
      else if (k in this.titles) out[e.id] = this.titles[k];
      else if (!ask.includes(e.id)) ask.push(e.id);
    }
    if (ask.length) {
      let text = null;
      try {
        const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`, ["titles", "--workspace", def.id, ...ask], { timeout: 20000 });
        if (r.code === 0) text = r.stdout;
      } catch {}
      const answered = text != null;
      text ??= "";
      const got = {};
      for (const line of text.split("\n")) { const i = line.indexOf("\t"); if (i > 0) got[line.slice(0, i).trim()] = oneLine(line.slice(i + 1)); }
      for (const id of ask) {
        // The CLI may print the full id for a local one, or the other way round.
        const t = got[id] ?? Object.entries(got).find(([k]) => k.endsWith(`/${id}`) || id.endsWith(`/${k}`))?.[1] ?? "";
        if (answered) this.titles[`${def.id}|${id}`] = t; // a CLI that failed is asked again next time
        out[id] = t;
      }
    }
    return out;
  }
}
