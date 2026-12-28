// A card changed, moved and deleted from a phone. How it's written is cardput.js; what a card may have is picks.js.
//
//   card_set  { ws, card, from, set }    from: the six (boardrows.js sixOf) as the phone had them; set: those the person changed
//   card_drop { ws, card, was, told }    was: the sum of the file the person looked at; told: they were told that an agent works on it
//
// Each look is at the very text that the change then goes into, so what somebody wrote meanwhile is never taken for something
// that was seen: one of the six is another one, and nothing is written. Any other line of the card stays as it is. Its `## Slices`
// are the agents': whatever a phone sends of them, the file's own go back in. That's a spec's card, whose table a phone shows as
// slices (boardrows.js cutsOf). In any other card such a heading is the person's own text and written as it was typed.

import { boardOf, split } from "../boardplan.js";
import { withFields } from "../cardfields.js";
import { closedRows, isSpecCard } from "../slicefacts.js";
import { headingsOf, isSlices, isNotes } from "../slicetable.js";
import { agentFor, sixOf } from "./boardrows.js";
import { entryOf } from "./cards.js";
import { typed } from "./makes.js";
import { bin } from "./trash.js";
import { no } from "./homes.js";

const FIELDS = { title: "title", col: "status", priority: "priority", folder: "folder", runs: "agent" }, SIX = [...Object.keys(FIELDS), "text"];
const NULLS = ["priority", "folder", "runs"]; // those that a card may be without
const AGAIN = 3; // how often it's made anew when another program put an older text over it
const lf = (s) => s.replace(/\r\n/g, "\n");
const own = (o, k) => Object.hasOwn(o, k);

// --- its text ---

// A text (LF, below the front matter) without its `## Slices`: { lines, heads (where its other headings stand), sections: [{ lines,
// before (how many of those headings stand before it) }], open: the line of a fence that nothing closes, outside of them }.
function apart(body) {
  const { lines, at, open } = headingsOf(`---\n---\n${body}`), out = { lines: [], heads: [], sections: [], open: null }; // a line --- in it begins no front matter
  let into = out.lines;
  for (let i = 2; i < lines.length; i++) {
    if (at.includes(i)) {
      if (isSlices(lines[i])) out.sections.push({ lines: into = [], before: out.heads.length });
      else { into = out.lines; out.heads.push(into.length); }
    }
    into.push(lines[i]);
  }
  if (into === out.lines) out.open = open;
  else while (into.length > 1 && !into.at(-1).trim() && !into.at(-2).trim()) into.pop(); // the text's own end
  return out;
}
// What's compared of a text: without its slices, nor what's empty at both ends.
const bare = (body) => apart(body).lines.join("\n").trim();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The text that was typed, with the slices of the card's own text (both LF) and none of its own: each where it stood when no heading
// before it changed, else before the heading that came after it, else before `## Notes` or at the end, as the Mac puts them.
// A card without any keeps the text as it was typed, with such a heading in it too.
export function withOwnSlices(body, text) {
  const mine = apart(body), came = apart(text), head = (x, i) => x.lines[x.heads[i]]?.trimEnd();
  if (!mine.sections.length) return text;
  const heads = (x) => x.heads.map((_, i) => head(x, i)), old = heads(mine), now = heads(came), end = came.lines.length;
  const place = ({ before: n }) => {
    if (same(old.slice(0, n), now.slice(0, n)) && old[n] === now[n]) return came.heads[n] ?? end;
    const i = old[n] === undefined ? -1 : now.indexOf(old[n]);
    return came.heads[i >= 0 ? i : now.findIndex(isNotes)] ?? end;
  };
  const put = (at) => {
    const out = [], blank = () => { if (out.length && out.at(-1).trim()) out.push(""); };
    for (let i = 0; i <= end; i++) {
      for (const [j, s] of mine.sections.entries()) if (at[j] === i) {
        blank();
        if (i === end && came.open !== null) out.push(/^\s*(`+|~+)/.exec(came.open)[1], ""); // what's typed ends in a fence: it ends before them
        out.push(...s.lines);
      }
      if (i < end) { if (at.includes(i)) blank(); out.push(came.lines[i]); }
    }
    return out.join("\n");
  };
  // They have to be read back as they were (one that doesn't close its own fence may only stand at the end).
  const said = (x) => x.sections.map((s) => s.lines.join("\n").trimEnd()), first = put(mine.sections.map(place));
  return same(said(apart(first)), said(mine)) ? first : put(mine.sections.map(() => end));
}

// The card's text with these front matter fields set by the Mac's rule (cardfields.js), and body (LF) in place of what's below when
// it isn't undefined. Each line that stays keeps its line end, and a file with CRLF keeps it for what's new.
export function written(text, fields, body) {
  const crlf = text.includes("\r\n"), ends = (s) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s), was = split(text), made = split(withFields(text, fields, body));
  const below = body === undefined ? was.body : ends(made.body);
  const raw = text.slice(0, text.length - was.body.length).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  if (!Object.keys(fields).length) return raw.join("") + below;
  if (raw.length !== was.head.length + 2) return ends(`---\n${made.head.join("\n")}\n---\n`) + below;
  const key = (l) => l.split(":")[0], end = (l) => /\r?\n?$/.exec(l)[0];
  let i = 0;
  const head = made.head.map((l) => {
    while (i < was.head.length && key(was.head[i]) !== key(l)) i++; // a line that went
    return l + end(raw[i < was.head.length ? ++i : 0]);
  });
  return raw[0] + head.join("") + raw.at(-1) + below;
}

// --- the calls ---

export class CardSet {
  // As writing.js has them. put: cardput.js. away(file): into the Trash.
  constructor({ reads, put, picks, refuses, did, away }) {
    Object.assign(this, { reads, put, picks, refuses, did, away });
    reads.gate.add("card_set", "one", (phone, a, _l, [ws]) => this.set(phone, a, ws.id), null, false, null, true)
      .add("card_drop", "one", (phone, a, _l, [ws]) => this.drop(phone, a, ws.id), null, false, null, true);
  }
  // The card whole as this text has it, in an answer that says `is`. file: the card was written there just now.
  async whole(ws, card, text, is, { file = null, ...more } = {}) {
    const said = await this.reads.board.card(ws, { card }, text);
    if (file !== null && said.state !== "here") return this.put.told({ is: said.state }, file);
    return said.state === "here" ? { is, ...more, card: said } : said.state === "gone" ? { is: "gone" } : said;
  }
  say(phone, ws, what, name, card) { this.did({ phone, ws, what, card: name, on: [card.id, card.title].filter(Boolean).join(" ") }); }

  async set(phone, { card, from, set }, ws) {
    const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v), word = (v) => v === null || typeof v === "string";
    if (typeof card !== "string" || !obj(from) || !obj(set) || !SIX.every((k) => word(from[k]))) throw no("failed", "not a card's change");
    const keys = SIX.filter((k) => own(set, k));
    if (!keys.length || keys.length !== Object.keys(set).length || !keys.every((k) => typeof set[k] === "string" || (set[k] === null && NULLS.includes(k))) || (own(set, "text") && from.text === null)) throw no("failed", "not a card's change");
    const clean = typed(set), want = { ...set, ...clean };
    if (clean.no) return { is: "no", why: clean.no };
    const { home } = this.reads, r = await this.reads.board.one(ws);
    if (r.instead) return r.instead;
    const { columns } = boardOf(r.ws), may = keys.some((k) => k !== "title" && k !== "text") ? await this.picks.of(r.ws) : null;
    const look = (text) => {
      const e = entryOf(`${card}.md`, "", Buffer.from(text)), six = sixOf(e, columns, home), body = lf(split(text).body), spec = isSpecCard(e.card), below = (t) => (spec ? bare(t) : t.trim());
      // A column that isn't the board's is shown as the first one, but the card isn't there yet.
      const words = (t) => (apart(body).sections.length ? below(t) : t.trim()), has = (k) => (k === "text" ? words(body) === words(want.text) : k === "col" ? e.card.status === want.col : six[k] === want[k]);
      return { e, six, body, spec, lacks: keys.filter((k) => !has(k)), differs: SIX.filter((k) => (k === "text" ? from.text !== null && below(body) !== below(lf(from.text)) : from[k] !== six[k])) };
    };
    for (let i = 0; i < AGAIN; i++) {
      let now = null, seen = null, bad = null;
      const said = await this.put.edit(ws, card, (text) => {
        now = look(seen = text);
        if (!now.lacks.length) return text; // the same call came before, say
        if (now.differs.length) return { no: "changed" };
        bad = now.lacks.find((k) => own(FIELDS, k) && k !== "title" && !may.has(k, want[k], now.six[k])) ?? null;
        if (bad) return { no: "value" };
        const fields = Object.fromEntries(now.lacks.filter((k) => own(FIELDS, k)).map((k) => [FIELDS[k], want[k]]));
        const words = now.lacks.includes("text"), next = closedRows(written(text, fields, words ? (now.spec ? withOwnSlices(now.body, want.text) : want.text) : undefined), fields, columns);
        return words && !entryOf(`${card}.md`, "", Buffer.from(next)).whole ? { no: "long" } : next; // with its slices: it couldn't be changed again
      }, phone);
      if (said.instead) return said.instead;
      if (said.is === "gone" && said.put === undefined) return { is: "gone" };
      if (said.why === "changed") return this.whole(ws, card, seen, "changed", { differs: now.differs });
      if (said.is === "no") return { is: "no", why: said.why, ...(bad && { field: bad }) };
      // Another program that compared the card before this wrote may have put its own over it: then nothing of this is there.
      if (said.is === "in" && said.text !== said.put && look(said.text).lacks.length) continue;
      if (said.put !== seen) this.say(phone, ws, same(Object.keys(set), ["col"]) ? "card_move" : "card_set", card, look(said.text ?? said.put).e.card);
      return said.is === "in" ? this.whole(ws, card, said.text, "in", { file: said.file }) : this.put.told(said);
    }
    return { is: "no", why: "busy" };
  }

  async drop(phone, { card, was, told }, ws) {
    if (typeof card !== "string" || typeof was !== "string" || typeof told !== "boolean") throw no("failed", "not a card to delete");
    const { board, cards } = this.reads, find = (r) => cards.named(r.ws, r.now, card);
    cards.touch(ws);
    const r = await board.one(ws), e = r.instead ? null : find(r);
    if (r.instead) return r.instead;
    if (!e) return { is: "gone" };
    // With its lock, so that nobody who writes it now brings it back. From here on nothing is waited for until it goes: whether it's
    // on, which file it is and who works on it are all of this moment.
    const { file } = e.card, said = await this.put.locked(file, async () => {
      if (this.refuses(phone.id) !== null) throw no("not_there");
      cards.touch(ws);
      this.reads.tellSessions();
      const r = board.here(ws), e = r.instead ? null : find(r); // cards.js asks may() of it
      if (r.instead) return r.instead;
      if (!e) return { is: "gone" };
      if (e.sum !== was) return { changed: true };
      const agent = agentFor(e.card, r.ctx.who);
      if (!told && agent && agent.state !== "gone") return { is: "asks", agent };
      const went = await bin(file, (b) => entryOf(`${card}.md`, "", b).sum === was, this.away);
      if (went.no) return { is: "no", why: went.no };
      if (went.changed) return { changed: true };
      this.say(phone, ws, "card_drop", card, e.card);
      return { is: "in", to: went.to };
    });
    cards.touch(ws);
    return said.changed ? this.whole(ws, card, null, "changed") : said;
  }
}
