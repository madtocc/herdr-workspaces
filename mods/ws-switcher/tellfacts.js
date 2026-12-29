// Specs' answers to a waiting agent, its reviews' Goes against and differs, and its quotes gone:
// the rules. No imports, so `node` can test it. specstell.js (the tick that tells the agent) and
// notiflog.js (the bell, the red dot and the quote watch) use it.
//
// ~/.herdr/workspaces/<id>/decisions/told.jsonl (CONTRACT): herdr-ws-spec appends a pending
// answer when the person answers through it ({ key, id, what, said, to, terminal, tab, card,
// proposed_at, at }; a spec's answer also has spec, its id being the spec's); the tick appends one
// outcome per key: { key, told_at }, { key, noted_at, card } or { key, nobody, at }. A key without
// an outcome is pending.
// ~/.herdr/workspaces/<id>/decisions/reviews.jsonl: a decision's answer { id, verdict, said, pr,
// branch, card, by, terminal, at } (follows | against), or a spec criterion's { spec, criterion,
// verdict, … } (met | partly | differs | unchecked). The latest per (id, pr) or (spec, criterion,
// pr) counts; with no pr, per branch instead.

// accept, decline, changes (Ask for changes) and reopen answer a proposal; against is Send back: a review
// said the agent's change Goes against a decision (CONTRACT Changes, "Send back"). spec-accept,
// spec-decline and spec-changes are the same three answers on a spec (Build 2 CONTRACT, Told lines).
// criterion-differs: the person's It doesn't, sent to the spec card's agent (round 5). spec-answers: the person's
// answers to a shaping agent's round, picked in Specs and already written under the questions (herdr-ws-spec spec
// answer), with answers: [{ n, letter, note }].
export const WHATS = ["accept", "decline", "changes", "reopen", "against", "spec-accept", "spec-decline", "spec-changes", "criterion-differs", "spec-answers"];
export const RESEND_MS = 15e3;      // a message hc couldn't put in is tried again after this
export const SETTLE_MS = 5e3;       // after a send, the agent's next message waits at least this long
export const LOOK_MS = 2000;        // how often told.jsonl is read (and at once on workspaces.specs.changed)
export const REVIEWS_MS = 3000;     // how often reviews.jsonl is read for the bell and the dot
export const EXPIRE_MS = 7 * 86400e3; // a Goes against older than this makes no bell entry (notif.js EXPIRE_MS)
export const CHANGED_KEY = "workspaces.specs.changed";
export const ALERT_KEY = "workspaces.specs.alert";
export const OPEN_KEY = "workspaces.specs.open";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const time = (v) => { const t = typeof v === "number" ? v : Date.parse(str(v)); return Number.isFinite(t) ? t : null; };
// One line of text, for a message or a note: no line breaks, no control characters (C0, DEL, C1, U+2028/2029).
export const oneLine = (v) => str(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
export const TITLE_MAX = 120; // a decision's title in a message is cut to this (a file's title line is any length)
const cut = (v, n) => { const t = oneLine(v); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// A .jsonl file's text as its objects (a line that isn't one is skipped).
export function parseLines(text) {
  const out = [];
  for (const line of str(text).split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try { const o = obj(JSON.parse(t)); if (o) out.push(o); } catch {}
  }
  return out;
}

const isOutcome = (o) => "told_at" in o || "noted_at" in o || "nobody" in o;

// told.jsonl's lines: the answers still pending, in the file's order, and each key's outcome.
// A pending line needs a key, an id and a known what; one whose key came twice counts once.
export function foldTold(lines) {
  const outcomes = new Map(), seen = new Set(), pending = [];
  for (const o of lines ?? []) if (obj(o) && typeof o.key === "string" && isOutcome(o) && !outcomes.has(o.key)) outcomes.set(o.key, o);
  for (const raw of lines ?? []) {
    if (!obj(raw) || typeof raw.key !== "string" || isOutcome(raw) || seen.has(raw.key)) continue;
    // A spec's answer names the spec in `id` too (CONTRACT); one that gives only `spec` is read the same.
    const o = !str(raw.id) && str(raw.spec) ? { ...raw, id: raw.spec } : raw;
    if (!str(o.id) || !WHATS.includes(o.what)) continue;
    seen.add(o.key);
    if (!outcomes.has(o.key)) pending.push(o);
  }
  return { pending, outcomes };
}

// The pending answers per agent (by terminal, in order). Those with no terminal under "".
export function byAgent(pending) {
  const m = new Map();
  for (const e of pending ?? []) {
    const t = str(e.terminal);
    if (!m.has(t)) m.set(t, []);
    m.get(t).push(e);
  }
  return m;
}

// The words the agent gets for one answer (the brief's, exactly). title: the decision's title,
// else the pending line's own, else the id alone.
export function messageOf(e, title = "") {
  const name = [oneLine(e.id), cut(title || e.title, TITLE_MAX)].filter(Boolean).join(" ");
  switch (e.what) {
    case "accept": return `${name} was accepted in Herdr. It's in force now; carry on.`;
    case "decline": return `${name} was declined in Herdr. Don't build on it; plan without it or ask what to do instead.`;
    case "changes": return `Changes asked for ${name}: "${oneLine(e.said)}". Revise that file; it stays proposed. Stop when it's done.`;
    case "reopen": return `${name} was reopened in Herdr. It's proposed again, not in force; don't build more on it until it's accepted.`;
    // A spec's: the brief's three (Build 2, Statuses and who approves).
    case "spec-accept": return `Spec ${name} was accepted in Herdr. If you're asked to build it, begin each slice with herdr-ws-spec spec start ${oneLine(e.id)} <slice>, have each of its criteria answered with herdr-ws-spec spec review, and end it with herdr-ws-spec spec done ${oneLine(e.id)} <slice>; slices are built in the build style the build message names: one slice at a time, or together, each repo's in order on one branch, reviewed together (spec review --batch) and ended with one spec done naming them all; the spec done that finishes it also waits for an answer to each failure case (herdr-ws-spec spec review ${oneLine(e.id)} F<n>). Otherwise you're done: the person puts it on the board from Specs (Add to board), as one card with a row per slice in its ## Slices table, which those two commands keep.`;
    case "spec-decline": return `Spec ${name} was declined in Herdr. Don't build on it; stop.`;
    case "spec-changes": return `Changes asked for spec ${name}: "${oneLine(e.said)}". Revise that file, run herdr-ws-spec spec propose ${oneLine(e.id)}, and stop.`;
    // The answers are in the spec already; the agent writes them into Clarifications (the spec skill's rule).
    case "spec-answers": return `${PERSON} answered in Specs (they're in the spec under each question): ${answersText(e.answers)}. Write them into Clarifications as the spec skill says, then carry on.`;
    // The person's It doesn't on a criterion, sent to the spec card's agent (herdr-ws-spec sendBack), the slice's row moved back.
    case "criterion-differs": {
      const n = oneLine(e.criterion);
      return `Criterion ${n} of spec ${name} doesn't hold: the person checked it by hand: "${oneLine(e.said)}". ${oneLine(e.card) ? `Your card ${oneLine(e.card)} ${oneLine(e.column) ? `is back in ${oneLine(e.column)}${oneLine(e.slice) ? `, with ${oneLine(e.slice)}'s row` : ""}` : "has it under its Notes"}. ` : ""}Fix it, then ask for a review of criterion ${n}, and once it's answered run herdr-ws-spec spec done ${oneLine(e.id)} ${oneLine(e.slice) || "<slice>"}; herdr-ws-spec spec show ${oneLine(e.id)} has the criterion.`;
    }
    case "against": {
      const pr = oneLine(e.pr).replace(/^#/, "");
      const where = /^\d+$/.test(pr) ? `PR #${pr}` : oneLine(e.branch) || "Your change";
      return `${where} goes against ${name}: "${oneLine(e.said)}". Change it so it follows the decision, or propose a replacement with herdr-ws-spec new and stop. herdr-ws-spec show ${oneLine(e.id)} has the decision.`;
    }
    default: return "";
  }
}

// Several answers for one agent, in order, as one message (each on a line of its own). Answers sent twice for one
// spec before the agent was free go as one line, a later answer to a question taking an earlier one's place.
export const messagesOf = (entries, titles = {}) => mergedAnswers(entries).map((e) => messageOf(e, titles[e.id] ?? e.title ?? "")).join("\n");

// Who answers in Specs, in the agent's message (Herdr has no name of the person).
export const PERSON = "The person";
// The answers given (a pending spec-answers line's answers), one per question, in question order: a later one for
// a question replaces an earlier one. [{ n, letter, note }].
export function answersOf(list) {
  const by = new Map();
  for (const a of Array.isArray(list) ? list : []) {
    const n = Number(a?.n);
    if (!Number.isInteger(n) || n < 0) continue;
    const letter = /^[A-D]$/.test(str(a.letter)) ? str(a.letter) : null;
    const note = oneLine(a.note) || null;
    if (letter || note) by.set(n, { n, letter, note });
  }
  return [...by.values()].sort((x, y) => x.n - y.n);
}
// "5=A, 6=B: only for a gift bought in the last 14 days, 8 (own words): …"
export const answersText = (list) => answersOf(list).map((a) => `${a.n}${a.letter ? `=${a.letter}` : " (own words)"}${a.note ? `: ${a.note}` : ""}`).join(", ");
// The pending lines with each spec's spec-answers run together (in the place of the first of them).
export function mergedAnswers(entries) {
  const out = [], at = new Map();
  for (const e of entries ?? []) {
    if (e?.what !== "spec-answers") { out.push(e); continue; }
    const k = oneLine(e.id);
    if (!at.has(k)) { at.set(k, out.length); out.push({ ...e, answers: answersOf(e.answers) }); continue; }
    const i = at.get(k);
    out[i] = { ...out[i], answers: answersOf([...out[i].answers, ...answersOf(e.answers)]) };
  }
  return out;
}
// "Q5 and Q6", "Q5, Q6 and Q8".
export function questionsWords(list) {
  const qs = answersOf(list).map((a) => `Q${a.n}`);
  return qs.length <= 1 ? qs[0] ?? "" : `${qs.slice(0, -1).join(", ")} and ${qs[qs.length - 1]}`;
}

// When the agent wrote what's being answered: proposed_at (for a reopen, when it accepted), else
// when the answer was given.
export const sinceOf = (e) => time(e?.proposed_at) ?? time(e?.at);

// Is the agent that's waiting still there? agents: Herdr's agents() (address, status, tab).
// created: `hc get <terminal> --json`'s created_ms, or null when not asked yet.
//   "there"  a live agent at the terminal, in the card's tab when there is one, else started
//            before it wrote the proposal (an address can come back for another terminal: its
//            tab, or its start time, then doesn't match)
//   "gone"   none of that
//   "ask"    a live agent with no tab to go by: hc get's created_ms is needed
export function agentThere(e, agents, created = null) {
  const t = str(e?.terminal);
  if (!t) return "gone";
  const a = (agents ?? []).find((x) => x && str(x.address) === t);
  if (!a) return "gone";
  if (str(e.tab)) return str(a.tab) === str(e.tab) ? "there" : "gone";
  if (created == null) return "ask";
  const since = sinceOf(e);
  return since != null && created <= since ? "there" : "gone";
}

// Free: not in a turn and not asking anything (Herdr's status words).
export const isFree = (a) => Boolean(a) && a.status !== "working" && a.status !== "blocked";

// hc get --json's created_ms, or null.
export function createdOf(stdout) {
  try { const v = JSON.parse(str(stdout)).created_ms; return typeof v === "number" && Number.isFinite(v) ? v : null; } catch { return null; }
}

// The program's name for the person's words ("codex"), from the pending line.
export const whoOf = (e) => oneLine(e?.to) || "its agent";

// The words of a told toast: "Told codex about api/ADR-0006" (and more ids: "…, api/ADR-0007").
export function toldTitle(entries) {
  // Answers to a round alone: "Told claude your answers to Q5 and Q6".
  if ((entries ?? []).length && entries.every((e) => e?.what === "spec-answers")) return `Told ${whoOf(entries[0])} your answers to ${questionsWords(entries.flatMap((e) => e.answers ?? []))}`;
  const ids = [...new Set((entries ?? []).map((e) => oneLine(e.id)))];
  return `Told ${whoOf(entries?.[0])} about ${ids.join(", ")}`;
}
export const notedTitle = (e) => `${whoOf(e)} had ended; your words are on ${oneLine(e.card)}`;
export const nobodyWhy = (e) => `${whoOf(e)} had ended and no card names it`;
// A round's answers (spec-answers) whose agent had ended before it was told: they're in the spec already, so nothing
// goes on a card; the toast says so and Specs offers Carry on with an agent… from them.
export const endedTitle = (e) => `${whoOf(e)} had ended; your answers are in the spec`;
export function endedToast(ws, e) {
  const id = oneLine(e?.id);
  const okId = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);
  return {
    title: endedTitle(e), level: "info",
    body: `${questionsWords(e?.answers ?? []) || "Your answers"} on ${oneLine(e?.title) || id}: Carry on with an agent… in Specs starts one from them.`,
    ...(PLAIN.test(String(ws ?? "")) ? { action: { name: `ws-switcher.show/specs/${ws}${okId ? `/${id}` : ""}`, args: {} } } : {}),
  };
}
// Its outcome in told-done.jsonl: a nobody, marked ended (Specs reads it as "the agent had ended; Carry on").
export const endedOutcome = (e, at) => ({ key: e.key, nobody: endedTitle(e), ended: true, at });

// One outcome line for told.jsonl (with its newline).
export const outcomeLine = (o) => `${JSON.stringify(o)}\n`;
// told.jsonl's text with lines added at its end (a missing final newline is put back first).
export const appended = (text, lines) => `${text && !text.endsWith("\n") ? `${text}\n` : text ?? ""}${lines.join("")}`;

// The local date, YYYY-MM-DD.
export function dateOf(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
// The card's note: one dated line.
export const noteLine = (message, now) => `- ${dateOf(now)}: ${oneLine(message)}`;

// A card's text with a line added under its `## Notes` heading: at the end of that section
// (before the next heading of level 1 or 2), or a new section at the end when it has none.
// Line endings are kept as the file has them.
export function withNote(text, line) {
  const crlf = /\r\n/.test(str(text));
  const lines = str(text).replace(/\r\n/g, "\n").split("\n");
  const head = lines.findIndex((l) => /^##\s+Notes\s*$/i.test(l));
  let out;
  if (head < 0) {
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    out = [...lines, ...(lines.length ? [""] : []), "## Notes", "", line, ""];
  } else {
    let end = lines.findIndex((l, i) => i > head && /^#{1,2}\s/.test(l));
    if (end < 0) end = lines.length;
    let at = end;
    while (at > head + 1 && lines[at - 1].trim() === "") at--;
    const blankAfterHead = at === head + 1;
    const rest = lines.slice(end);
    out = [...lines.slice(0, at), ...(blankAfterHead ? [""] : []), line, ...(rest.length ? ["", ...rest] : [""])];
  }
  const t = out.join("\n");
  return crlf ? t.replace(/\n/g, "\r\n") : t;
}

// A card's id from its front matter (id:), else its file name.
export function cardIdOf(text, name) {
  const t = str(text).replace(/\r\n/g, "\n");
  if (t.startsWith("---\n")) {
    const end = t.indexOf("\n---", 3);
    const m = end > 0 ? /^id:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(t.slice(4, end)) : null;
    if (m) return m[1].trim();
  }
  return str(name).replace(/\.md$/, "");
}

// --- reviews: the latest answer per decision and pull request ---

// The key a review counts under: its id and pull request, or with no pr its branch.
export function reviewKey(r) {
  const pr = r?.pr == null || r.pr === "" ? null : String(r.pr);
  return `${oneLine(r?.id)}|${pr ? `pr:${pr}` : `branch:${oneLine(r?.branch)}`}`;
}

// reviews.jsonl's lines: each key's latest answer (by its time; on a tie, the later line).
export function latestReviews(lines) {
  const m = new Map();
  for (const r of lines ?? []) {
    if (!obj(r) || !oneLine(r.id) || (r.verdict !== "follows" && r.verdict !== "against")) continue;
    const at = time(r.at);
    if (at == null) continue;
    const k = reviewKey(r);
    const old = m.get(k);
    if (!old || at >= old.atMs) m.set(k, { ...r, atMs: at, key: k });
  }
  return m;
}

// The Goes against answers still the latest for their key, newest first.
export const againstOf = (lines) => [...latestReviews(lines).values()].filter((r) => r.verdict === "against").sort((a, b) => b.atMs - a.atMs);

// workspaces.specs.alert from each Specs-on workspace's against list: { [ws]: { against, ids,
// items: [{ id, pr, branch, said, by, at }] }, at }. A workspace with none isn't in it.
export function alertOf(byWs, now) {
  const out = {};
  for (const [ws, list] of Object.entries(byWs ?? {})) {
    if (!list?.length) continue;
    out[ws] = {
      against: list.length, ids: [...new Set(list.map((r) => oneLine(r.id)))],
      items: list.map((r) => ({ id: oneLine(r.id), pr: r.pr ?? null, branch: r.branch ?? null, said: oneLine(r.said).slice(0, 300), by: oneLine(r.by) || null, at: r.atMs })),
    };
  }
  return { ...out, at: now };
}
// Two alerts say the same (their time aside).
export const sameAlert = (a, b) => { const x = { ...(a ?? {}) }, y = { ...(b ?? {}) }; delete x.at; delete y.at; return JSON.stringify(x) === JSON.stringify(y); };

const clip = (v, n) => { const t = oneLine(v); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// A Goes against as the bell's event (notif.js' log): an Update in the blocked colour whose click
// shows Specs on that decision (ws-switcher.show/specs/<ws>; notiflog.js sets workspaces.specs.open
// from `specs` first). Its id holds the review's time, so the same answer is one entry, ever.
export function reviewEvent(ws, r) {
  const key = `specs:${ws}:${r.key ?? reviewKey(r)}`;
  const where = r.pr != null && r.pr !== "" ? `Pull request #${oneLine(r.pr)}` : oneLine(r.branch) || "A change";
  return {
    id: `ev:${key}@${r.atMs}`, dedupeKey: key, at: r.atMs, kind: "specs", tone: "blocked",
    title: clip(`${where} goes against ${oneLine(r.id)}`, 200),
    detail: clip([oneLine(r.said), oneLine(r.by) ? `· ${oneLine(r.by)}` : ""].filter(Boolean).join(" "), 300),
    ws, place: "Specs",
    target: PLAIN.test(ws) ? { kind: "action", name: `ws-switcher.show/specs/${ws}`, specs: { workspace: ws, id: oneLine(r.id) } } : null,
  };
}

// The bell's Specs entries that come from reviews.jsonl: a decision's Goes against (no `what`, as
// Build 1 logged them, or "against") and a criterion's differs ("differs"). A quote's ("quote") is
// syncQuoteEvents'.
const isReviewEvent = (e) => e?.kind === "specs" && (e.what == null || e.what === "against" || e.what === "differs");

// The log with the bell's Specs events brought in line with the answers now: a Goes against, or a
// criterion's differs, that's new gets its entry (not one already there, dismissed or older than
// EXPIRE_MS), and an entry whose answer is no longer the latest (a later Follows, or met) leaves.
// byWs: { [ws]: [review] } for the workspaces whose reviews were read (againstOf's, then differsOf's
// with `criterion`); the entries of any other workspace (Specs off there or in Settings > Experimental,
// its file unread) are left as they are, read or not (notif.js hides them while it's off), so
// switching Specs off and on brings nothing back unread. titles: { [ws]: { [spec id]: title } }, for a
// differs entry's words. Returns the store, the same one when nothing changed.
export function syncSpecsEvents(store, byWs, now, titles = {}) {
  const want = new Map();
  for (const [ws, list] of Object.entries(byWs ?? {})) for (const r of list ?? []) {
    if (now - r.atMs >= EXPIRE_MS) continue;
    const ev = r.criterion != null ? differsEvent(ws, r, titles?.[ws]?.[oneLine(r.spec)] ?? "") : reviewEvent(ws, r);
    want.set(ev.id, ev);
  }
  const events = store?.events ?? [];
  const dismissed = store?.dismissed ?? {};
  const looked = new Set(Object.keys(byWs ?? {}));
  // A differs logged before the spec's title was known (its id in the words) takes the title once it is.
  let retitled = false;
  const kept = events.filter((e) => !isReviewEvent(e) || want.has(e.id) || !looked.has(e.ws))
    .map((e) => { const w = e.what === "differs" ? want.get(e.id) : null; if (!w || w.title === e.title) return e; retitled = true; return { ...e, title: w.title }; });
  const have = new Set(kept.map((e) => e.id));
  const added = [...want.values()].filter((e) => !have.has(e.id) && !Object.hasOwn(dismissed, e.id)).map((e) => ({ ...e, seenAt: now }));
  if (kept.length === events.length && !added.length && !retitled) return store;
  return { ...store, events: [...added, ...kept].sort((a, b) => b.at - a.at) };
}

// --- a spec's criteria in reviews (Build 2, Criteria in reviews) ---

export const CRITERION_VERDICTS = ["met", "partly", "differs", "unchecked"];

// The key a criterion's answer counts under: its spec, its number and pull request, or with no pr its branch.
export function criterionKey(r) {
  const pr = r?.pr == null || r.pr === "" ? null : String(r.pr).replace(/^#/, "");
  return `${oneLine(r?.spec)}#${oneLine(r?.criterion)}|${pr ? `pr:${pr}` : `branch:${oneLine(r?.branch)}`}`;
}

// reviews.jsonl's criterion lines: each key's latest answer (by its time; on a tie, the later line).
// A decision's lines (no spec) are left out, as latestReviews leaves these out (they have no id).
export function latestCriteria(lines) {
  const m = new Map();
  let idx = 0;
  for (const r of lines ?? []) {
    idx++;
    if (!obj(r) || !oneLine(r.spec) || !CRITERION_VERDICTS.includes(r.verdict)) continue;
    const n = typeof r.criterion === "number" ? r.criterion : /^\d+$/.test(oneLine(r.criterion)) ? Number(oneLine(r.criterion)) : null;
    if (n == null) continue;
    const at = time(r.at);
    if (at == null) continue;
    const k = criterionKey({ ...r, criterion: n });
    const old = m.get(k);
    if (!old || at >= old.atMs) m.set(k, { ...r, criterion: n, atMs: at, key: k, idx });
  }
  // The person's own answer (me: true, from Specs) is about the criterion, whatever change: it
  // replaces the older answers of every pull request and branch for it, and any later answer
  // replaces it.
  const crit = (r) => `${oneLine(r.spec)}#${r.criterion}`;
  const mine = new Map();
  // Older: an earlier time, or the same second and earlier in the file.
  const before = (a, b) => a.atMs < b.atMs || (a.atMs === b.atMs && a.idx < b.idx);
  for (const r of m.values()) if (r.me === true && (!mine.has(crit(r)) || before(mine.get(crit(r)), r))) mine.set(crit(r), r);
  for (const [k, r] of [...m.entries()]) {
    const me = mine.get(crit(r));
    if (!me || r === me) continue;
    if (before(r, me)) m.delete(k); else m.delete(me.key);
  }
  return m;
}

// The differs answers still the latest for their spec, criterion and pull request, newest first.
// The person's own Differs (It doesn't in Specs, me: true) makes no bell entry: it went to the slice
// card and its agent instead. A reviewer's does.
export const differsOf = (lines) => [...latestCriteria(lines).values()].filter((r) => r.verdict === "differs" && r.me !== true).sort((a, b) => b.atMs - a.atMs);

// A differs as the bell's event: an Update in the warn colour (never the red dot: that stays for a
// decision gone against), whose click shows Specs on that spec (workspaces.specs.open { workspace, spec }).
// "Pull request #38: Gift subscriptions AC3 differs". title: the spec's title when known, else its id.
export function differsEvent(ws, r, title = "") {
  const key = `specc:${ws}:${r.key ?? criterionKey(r)}`;
  const pr = r.pr != null && r.pr !== "" ? String(r.pr).replace(/^#/, "") : "";
  const where = pr ? `Pull request #${oneLine(pr)}` : oneLine(r.branch) || "A change";
  return {
    id: `ev:${key}@${r.atMs}`, dedupeKey: key, at: r.atMs, kind: "specs", what: "differs", tone: "warn",
    title: clip(`${where}: ${oneLine(title) || oneLine(r.spec)} AC${r.criterion} differs`, 200),
    detail: clip([oneLine(r.said), oneLine(r.by) ? `· ${oneLine(r.by)}` : ""].filter(Boolean).join(" "), 300),
    ws, place: "Specs",
    target: PLAIN.test(ws) ? { kind: "action", name: `ws-switcher.show/specs/${ws}`, specs: { workspace: ws, spec: oneLine(r.spec) } } : null,
  };
}

// --- a quote gone (Build 2, A quote, found or gone) ---
// The switcher's sidebar copy (notiflog.js) looks at each Specs-on workspace every QUOTE_LOOK_MS: it reads
// the files the last full read named (the documents its proposed and accepted specs quote, and those
// specs' own files) and compares each with what it was. When one changed, when the Specs view changed
// something (workspaces.specs.changed) or every FULL_MS, it reads the specs again through herdr-ws-spec
// (spec list, then spec show for each proposed or accepted spec that quotes something). A quote newly
// gone is one bell Update; it stays one entry until the quote is found again (or its spec is no longer
// proposed or accepted), when the entry leaves; gone again later, it is news again.

export const QUOTE_LOOK_MS = 30e3;      // the files are looked at this often (so a change shows within a minute)
export const FULL_MS = 10 * 60e3;       // the specs are read again at least this often (a new spec, a status changed)
export const QUOTES_KEY = "workspaces.specs.quotes";
export const QUOTES_KEEP = 300;         // gone quotes the log remembers
export const WATCHED = ["proposed", "accepted"];

// Is a path under home (where a mod's readTextFile reads)? Compared as paths, not prefixes of names.
export const underHome = (f, home) => {
  const h = String(home ?? "").replace(/[\\/]+$/, "");
  const p = String(f ?? "");
  return Boolean(h) && (p === h || p.startsWith(`${h}/`) || p.startsWith(`${h}\\`));
};
// A watched file's mark from `cksum < file` (exec's { code, stdout }): "ck:<crc>:<size>", or null when it
// couldn't be read (no file, no cksum, a failure).
export function cksumMark(r) {
  if (!r || r.code !== 0) return null;
  const m = /^\s*(\d+)\s+(\d+)/.exec(String(r.stdout ?? ""));
  return m ? `ck:${m[1]}:${m[2]}` : null;
}

// A short fingerprint of a text (FNV-1a, 32 bits, hex): what a file held, or a quote's words in a key.
export function fingerprint(text) {
  let h = 0x811c9dc5;
  const t = str(text);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

// Is this quote gone (not found, and not "Can't check": a PDF's quote is neither found nor gone)?
export function quoteGone(q) {
  if (!obj(q) || q.found !== false) return false;
  if (q.unchecked === true || q.checked === false) return false;
  return !/^\s*can'?t check/i.test(str(q.why));
}

// The quotes gone in one spec, from `herdr-ws-spec spec show <id> --json`: [{ spec, title, status,
// n, doc, text, why, missing }]. A spec that isn't proposed or accepted has none (it isn't watched).
export function goneQuotesOf(show) {
  const s = obj(show);
  if (!s || !WATCHED.includes(s.status)) return [];
  const out = [];
  for (const c of Array.isArray(s.criteria) ? s.criteria : []) {
    if (!obj(c)) continue;
    for (const q of Array.isArray(c.quotes) ? c.quotes : []) {
      if (!quoteGone(q)) continue;
      out.push({
        spec: oneLine(s.id), title: oneLine(s.title), status: s.status, n: c.n ?? null, doc: oneLine(q.doc), text: oneLine(q.text),
        why: oneLine(q.why), missing: /isn'?t there|not there|missing/i.test(str(q.why)),
      });
    }
  }
  return out;
}

// The files a spec's watch reads: its own file and each quoted document's, from spec show.
export function watchFilesOf(show) {
  const s = obj(show);
  const out = new Set();
  if (!s) return [];
  if (str(s.file)) out.add(str(s.file));
  for (const c of Array.isArray(s.criteria) ? s.criteria : []) for (const q of Array.isArray(obj(c)?.quotes) ? c.quotes : []) if (str(obj(q)?.file)) out.add(str(q.file));
  return [...out];
}

// The specs spec list gave that the watch reads in full: proposed or accepted, readable, and quoting
// something (a list without quote counts is read in full too).
export const watchedSpecs = (list) => (Array.isArray(obj(list)?.specs) ? list.specs : [])
  .filter((s) => obj(s) && str(s.id) && WATCHED.includes(s.status) && s.group !== "unreadable" && (obj(s.quotes) ? (s.quotes.total ?? 1) > 0 : true));

// The key a gone quote is remembered under: its workspace, spec, criterion, document and words.
export const quoteKey = (ws, q) => `specq:${ws}:${oneLine(q.spec)}:${q.n ?? ""}:${oneLine(q.doc)}:${fingerprint(oneLine(q.text))}`;

// A gone quote as the bell's event: an Update in the warn colour, no red dot. Its click shows Specs on
// that spec. "A line Gift subscriptions quotes is no longer in checkout-prd.md".
export function quoteEvent(ws, q, at) {
  const key = quoteKey(ws, q);
  const name = oneLine(q.title) || oneLine(q.spec);
  const title = q.missing ? `${oneLine(q.doc)} isn't there; ${name} quotes it` : `A line ${name} quotes is no longer in ${oneLine(q.doc)}`;
  return {
    id: `ev:${key}@${at}`, dedupeKey: key, at, kind: "specs", what: "quote", tone: "warn",
    title: clip(title, 200), detail: clip(`${q.n != null ? `AC${q.n}: ` : ""}"${oneLine(q.text)}"`, 300),
    ws, place: "Specs",
    target: PLAIN.test(ws) ? { kind: "action", name: `ws-switcher.show/specs/${ws}`, specs: { workspace: ws, spec: oneLine(q.spec) } } : null,
  };
}

// The log with its quote entries brought in line with what is gone now. goneByWs: { [ws]: [gone quote] }
// for the workspaces whose specs were read (a workspace not in it, Specs off there or its read failed,
// is left as it is). The log remembers each gone quote's first time in `quotes` ({ key: at }), so a
// restart, a read entry or a dismissed one never comes back as news; a quote found again (or whose
// spec left proposed and accepted) is forgotten and its entry leaves. notify: false keeps the
// memory and takes entries out but adds none (the bell's Notifications off). Returns the store, the
// same one when nothing changed.
export function syncQuoteEvents(store, goneByWs, now, notify = true) {
  const quotes = { ...(obj(store?.quotes) ?? {}) };
  let events = store?.events ?? [];
  let dismissed = store?.dismissed ?? {};
  let changed = false;
  const drop = new Set();
  for (const [ws, list] of Object.entries(goneByWs ?? {})) {
    const now_ = new Map((list ?? []).map((q) => [quoteKey(ws, q), q]));
    for (const k of Object.keys(quotes)) if (k.startsWith(`specq:${ws}:`) && !now_.has(k)) { delete quotes[k]; drop.add(k); changed = true; }
    for (const [k, q] of now_) {
      if (Object.hasOwn(quotes, k)) continue;
      quotes[k] = now;
      changed = true;
      if (notify && !events.some((e) => e?.dedupeKey === k)) events = [{ ...quoteEvent(ws, q, now), seenAt: now }, ...events];
    }
  }
  if (drop.size) {
    events = events.filter((e) => !(e?.kind === "specs" && e.what === "quote" && drop.has(e.dedupeKey)));
    if ([...drop].some((k) => Object.hasOwn(dismissed, k))) { dismissed = { ...dismissed }; for (const k of drop) delete dismissed[k]; }
  }
  if (!changed) return store;
  const keys = Object.keys(quotes);
  if (keys.length > QUOTES_KEEP) for (const k of keys.sort((a, b) => quotes[a] - quotes[b]).slice(0, keys.length - QUOTES_KEEP)) delete quotes[k];
  return { ...store, events: events.slice().sort((a, b) => b.at - a.at), dismissed, quotes };
}

// workspaces.specs.quotes: { [ws]: { gone, at } } for each workspace with a quote gone in a proposed or
// accepted spec (informational: the Docs and Specs tabs' dots may use it).
export function quotesShared(goneByWs, now) {
  const out = {};
  for (const [ws, list] of Object.entries(goneByWs ?? {})) if (list?.length) out[ws] = { gone: list.length, at: now };
  return out;
}
