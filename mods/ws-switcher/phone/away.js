// What's put away in Needs you, for a phone: what's hidden is left out by the Mac's rules (../putawayfacts.js), on the very rows
// the Mac's Needs you has (inboxfacts.js specItems and reviewItem, notif.js' bell rows), so a Not now pressed on one side holds
// on the other. Away reads the log, AwayCalls are the calls `needs_hidden`, `needs_put` and `needs_back`. The log is only ever
// added to, by ../putawayfacts.js write(): nothing of a card's, a spec's or a decision's file is written.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import * as P from "../putawayfacts.js";
import * as I from "../inboxfacts.js";
import { no, short } from "./homes.js";

export const hex = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 16);
// What a phone is told instead of the Mac's own key (a card's and a pull request's have a path), and of how a row is now.
export const keyOf = (macKey) => hex(macKey);
export const wasOf = (sign) => hex(JSON.stringify(sign));
export const THING = ["later", "archive"], CLOSE = ["later"]; // what a row can be asked: an agent and a run take the bell's close alone
const MOST = 200;     // things under Hidden in one answer
const RETRY = 60000;  // a line that says a Not now is used up is written once, and tried again this long after
const PR = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

// A command as putawayfacts.js write() runs it.
const exec = (cmd, args, { timeout } = {}) => new Promise((done, fail) => execFile(cmd, args, { timeout, maxBuffer: 9 * 1024 * 1024 }, (e, stdout) => (e && typeof e.code !== "number" ? fail(e) : done({ code: e ? e.code : 0, stdout }))));

export class Away {
  // needs: needs.js, whose file() keeps what's read until it changes.
  constructor({ home, needs, reads }) { Object.assign(this, { home, needs, reads, told: new Map(), asked: new Set() }); }
  file() { return `${this.home}/${P.LOG_FILE}`; }
  // No file: nothing is hidden. One that can't be read: broken, and nothing is hidden either.
  state() {
    try { fs.statSync(this.file()); } catch (e) { return e.code === "ENOENT" ? P.emptyState() : P.brokenState(); }
    return this.needs.file(this.file(), P.parseLog, P.brokenState());
  }
  write(lines, state = this.state()) { return P.write({ exec, file: this.file() }, lines, state); }

  // P.view() of these rows, for the workspaces that are on (nothing of another one, not its name), and what was Not now and has
  // changed is written down, so that it stays shown. anew(ws, key): when that was, for the alerts.
  view(sections, on, listAt = null) {
    const state = this.state(), v = P.view(sections, state, { ids: on.map((w) => w.id), all: false, listAt });
    if (v.over.length) this.used(v.over, state, sections);
    return { ...v, state };
  }
  used(lines, state, sections) {
    const now = Date.now(), write = [];
    for (const line of lines) {
      const { ws, key, of } = JSON.parse(line), id = `${ws}\n${key}\n${of}`, had = this.told.get(id);
      if (had && Math.abs(now - had.tried) < RETRY) continue;
      const mark = state.marks[`${ws}\n${key}`];
      if (!mark || !this.seenSince(mark, sections)) continue;
      this.told.set(id, { at: had?.at ?? JSON.parse(line).at, tried: now });
      write.push(line);
    }
    if (write.length) this.write(write, state).then((r) => { if (!r.ok) this.reads.log("what's hidden:", r.why); }).catch((e) => this.reads.log("what's hidden:", String(e?.message ?? e)));
  }
  // Whether the row that says it changed was read after it was put away: an older read may not have what was put away.
  // A newer one is asked for once for each Not now: one that fails is tried again as every list is (papers.js).
  seenSince(mark, sections) {
    if (mark.section === "specs") {
      if (this.reads.papers.kept.get(mark.ws)?.began > mark.at) return true;
      const id = `${mark.ws}\n${mark.key}\n${mark.at}`;
      if (!this.asked.has(id)) { this.asked.add(id); this.reads.papers.read(mark.ws).catch(() => {}); }
      return false;
    }
    if (mark.section !== "review") return true;
    // A card is looked at once more: what's kept may be of the file before.
    const item = (sections.review ?? []).find((x) => x.workspace === mark.ws && x.key === mark.key), w = this.reads.gate.look().on.find((d) => d.id === mark.ws);
    if (!item || !w) return false;
    let now;
    try { now = I.cardNow(mark.key, mark.ws, item.file, fs.readFileSync(item.file, "utf8"), I.finishOf(w.board)); } catch { return false; }
    return Boolean(now) && P.overCard(mark, now) !== null;
  }
  // When a Not now on this thing ended because it changed: from the log, or as it was just seen.
  anew(ws, key) {
    const state = this.state(), k = `${ws}\n${key}`, mine = [...this.told].filter(([id]) => id.startsWith(`${k}\n`)).map(([, x]) => x.at);
    const at = Math.max(state.anew?.[k] ?? 0, ...mine);
    return at || null;
  }
  forget() { this.told.clear(); this.asked.clear(); }
}

// --- the calls ---

export class AwayCalls {
  // did(x): did.js away(), for the list of what phones did.
  constructor({ reads, did = () => {} }) {
    Object.assign(this, { reads, did });
    reads.gate.add("needs_hidden", "all", async (_p, _a, _l, on) => { await reads.ready(); return this.hidden(on); })
      .add("needs_put", "one", (p, a, _l, [w]) => this.put(p, a, w), null, false, null, true)
      .add("needs_back", "one", (p, a, _l, [w]) => this.back(p, a, w), null, false, null, true);
  }

  hidden(on) { return { at: Date.now(), ...underHidden(this.reads.needs.things(on).view) }; }

  async put(phone, { key, how, was, all }, w) {
    await this.reads.ready();
    if (how !== "later" && how !== "archive") throw no("failed", "needs_put: how");
    const needs = this.reads.needs, t = needs.things([w]), v = t.view;
    if (v.state.broken) return { is: "no", why: "broken" };
    let lines, on = null;
    if (all === true) {
      if (how === "archive") {
        if (Object.hasOwn(v.state.archived, w.id)) return { is: "gone" };
        lines = P.workspaceLines(v.state, {}, w.id, "archive");
      } else {
        const waiting = needs.waitsOf(v, w.id);
        if (!waiting.n) return { is: "gone" };
        if (waiting.was !== was) return { is: "changed" };
        lines = P.workspaceLines(v.state, v.shown, w.id, "later");
      }
    } else {
      const close = t.closers.get(key);
      if (close) {
        if (how !== "later") throw no("failed", "needs_put: an agent or a run is only closed");
        if (close.was !== was) return { is: "changed" };
        lines = close.keys.map((k) => P.closeLine({ ws: w.id, key: k, since: close.since, turn: close.turn }));
        on = close.title;
      } else {
        const found = Object.entries(v.shown).flatMap(([section, list]) => list.map((item) => ({ section, item, thing: P.thingOf(section, item) })))
          .find((x) => x.thing?.ws === w.id && keyOf(x.thing.key) === key);
        if (!found) return { is: "gone" };
        if (how === "later" && wasOf(found.thing.sign) !== was) return { is: "changed" };
        // With the age of the list `was` was just compared with: a newer one says what changed since.
        lines = P.putLines(found.section, found.item, how, Date.now(), t.bell.listAt);
        on = found.thing.title;
      }
    }
    return this.done(await needs.away.write(lines, v.state), phone, { ws: w.id, how, all, on });
  }

  async back(phone, { key, all }, w) {
    await this.reads.ready();
    const needs = this.reads.needs, { view: v } = needs.things([w]);
    if (v.state.broken) return { is: "no", why: "broken" };
    let lines, on = null;
    if (all === true) {
      const has = Object.hasOwn(v.state.archived, w.id) || Object.values(v.state.marks).some((m) => m.ws === w.id && (m.section === "specs" || m.section === "review"));
      if (!has) return { is: "gone" };
      lines = P.workspaceBackLines(w.id);
    } else {
      const x = v.hidden.things.find((h) => h.ws === w.id && keyOf(h.key) === key);
      if (!x) return { is: "gone" };
      lines = P.backLines(x);
      on = x.title;
    }
    return this.done(await needs.away.write(lines, v.state), phone, { ws: w.id, back: true, all, on });
  }

  done(r, phone, x) {
    if (!r.ok) return { is: "no", why: r.why === P.BROKEN_WHY ? "broken" : "write" };
    this.did({ phone, ...x, all: x.all === true });
    return { is: "in" };
  }
}

// What a phone is told is under Hidden, from a view of what's hidden (Away view()). needs.js hashes it into
// `needs`, so that a phone with Hidden open hears of every change to it.
export function underHidden(v) {
  let left = MOST;
  const one = (x) => ({ ws: x.ws, key: keyOf(x.key), ...rowOf(x) });
  const take = (list, make) => { const some = list.slice(0, left); left -= some.length; return some.map(make); };
  const things = take(v.hidden.things, (x) => ({ ...one(x), how: x.how, at: x.at }));
  const workspaces = v.hidden.workspaces.map((w) => ({ ws: w.ws, at: w.at, count: w.count, things: take(w.things, one) }));
  return { n: v.hidden.count, ...(v.state.broken && { broken: true }), workspaces, things };
}

// A thing under Hidden, as a phone lists it: { kind, title, count, open }, from the Mac's row.
function rowOf({ section, title, item }) {
  const one = (kind, count, open) => ({ kind, title: short(title, 200), count, open });
  if (section === "specs") {
    const kind = item.kind === "decision" ? "decision" : item.reason === "open_questions" ? "questions" : item.reason === "hand_checks" ? "checks" : "spec";
    return one(kind, kind === "questions" || kind === "checks" ? item.count : null, { of: item.kind === "decision" ? "decision" : "spec", item: item.id });
  }
  if (section === "review") return one("card", item.toTryUnchecked, { of: "card", card: path.basename(item.file, ".md") });
  if (section === "prs") return one("pr", null, PR.test(item.url ?? "") ? { of: "pr", url: item.url, number: item.number } : null);
  return one("allow", null, null);
}
