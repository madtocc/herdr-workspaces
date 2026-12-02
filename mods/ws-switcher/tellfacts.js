// Specs' answers to a waiting agent, and its reviews' Goes against: the rules. No imports, so
// `node` can test it. specstell.js (the tick that tells the agent) and notiflog.js (the bell
// and the red dot) use it.
//
// ~/.herdr/workspaces/<id>/decisions/told.jsonl (CONTRACT): herdr-ws-spec appends a pending
// answer when the person answers through it ({ key, id, what, said, to, terminal, tab, card,
// proposed_at, at }); the tick appends one outcome per key: { key, told_at }, { key, noted_at,
// card } or { key, nobody, at }. A key without an outcome is pending.
// ~/.herdr/workspaces/<id>/decisions/reviews.jsonl: { id, verdict, said, pr, branch, card, by,
// terminal, at }. The latest per (id, pr) counts; with no pr, per (id, branch).

// accept, decline, changes (Ask for changes) and reopen answer a proposal; against is Send back: a review
// said the agent's change Goes against a decision (CONTRACT Changes, "Send back").
export const WHATS = ["accept", "decline", "changes", "reopen", "against"];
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
// One line of text, for a message or a note: no line breaks, no control characters.
export const oneLine = (v) => str(v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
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
  for (const o of lines ?? []) {
    if (!obj(o) || typeof o.key !== "string" || isOutcome(o) || seen.has(o.key)) continue;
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
    case "against": {
      const pr = oneLine(e.pr).replace(/^#/, "");
      const where = /^\d+$/.test(pr) ? `PR #${pr}` : oneLine(e.branch) || "Your change";
      return `${where} goes against ${name}: "${oneLine(e.said)}". Change it so it follows the decision, or propose a replacement with herdr-ws-spec new and stop. herdr-ws-spec show ${oneLine(e.id)} has the decision.`;
    }
    default: return "";
  }
}

// Several answers for one agent, in order, as one message (each on a line of its own).
export const messagesOf = (entries, titles = {}) => (entries ?? []).map((e) => messageOf(e, titles[e.id] ?? e.title ?? "")).join("\n");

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
  const ids = [...new Set((entries ?? []).map((e) => oneLine(e.id)))];
  return `Told ${whoOf(entries?.[0])} about ${ids.join(", ")}`;
}
export const notedTitle = (e) => `${whoOf(e)} had ended; your words are on ${oneLine(e.card)}`;
export const nobodyWhy = (e) => `${whoOf(e)} had ended and no card names it`;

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

// The log with the bell's Specs events brought in line with the answers now: a Goes against that's
// new gets its entry (not one already there, dismissed or older than EXPIRE_MS), and an entry whose
// answer is no longer the latest Goes against (a later Follows) leaves. byWs: { [ws]: [review] } for
// the workspaces whose reviews were read; the entries of any other workspace (Specs off there or in
// Settings > Features, its file unread) are left as they are, read or not (notif.js hides them while
// it's off), so switching Specs off and on brings nothing back unread. Returns the store, the same
// one when nothing changed.
export function syncSpecsEvents(store, byWs, now) {
  const want = new Map();
  for (const [ws, list] of Object.entries(byWs ?? {})) for (const r of list ?? []) {
    if (now - r.atMs >= EXPIRE_MS) continue;
    const ev = reviewEvent(ws, r);
    want.set(ev.id, ev);
  }
  const events = store?.events ?? [];
  const dismissed = store?.dismissed ?? {};
  const looked = new Set(Object.keys(byWs ?? {}));
  const kept = events.filter((e) => e?.kind !== "specs" || want.has(e.id) || !looked.has(e.ws));
  const have = new Set(kept.map((e) => e.id));
  const added = [...want.values()].filter((e) => !have.has(e.id) && !Object.hasOwn(dismissed, e.id)).map((e) => ({ ...e, seenAt: now }));
  if (kept.length === events.length && !added.length) return store;
  return { ...store, events: [...added, ...kept].sort((a, b) => b.at - a.at) };
}
