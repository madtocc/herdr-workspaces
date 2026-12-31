// Needs you: everything waiting on a person, in seven sections, for herdr-ws-inbox (bin/herdr-ws-inbox)
// and the Needs you screen (ws-inbox). No imports, so `node` can test it. Copied, the same, in
// ws-switcher and ws-inbox; scripts/sync-from-home.sh refuses copies that differ.
//
// The sections, in order:
//   mac      This Mac: a phone that was added (Settings > Phone), until someone dismisses it or takes the phone out
//            (macSection, from ~/.herdr/phone/phones.json). It belongs to no workspace, so every scope shows it, and
//            its heading is only there with a row under it
//   blocked  Blocked agents & failed runs: the bell's own Needs you rows (notif.js buildItems) that are
//            an agent or a helper waiting on you, a helper that has gone quiet, or an automation run that needs you, failed, timed
//            out, needs a sign-in or whose check failed; and, while unread, the red updates of a run
//            that ended badly (failed, no outcome, didn't start, didn't run), which the bell files
//            under Updates (bellSections)
//   agents   From always-on agents: each agent's active findings (alwaysfacts.js needsYouItems: open, not handled or
//            snoozed, an alert or a deadline that crossed its threshold), from its saved report, so an alert stays
//            here after the check that made it ended (alwaysSection)
//   allow    Checks & scripts to allow: the bell's rows that carry an Allow (a check or a script nobody
//            allowed)
//   specs    Specs & decisions waiting for you: a proposed decision or spec (Accept or Decline), a spec
//            being shaped with open questions, a spec with checks by hand waiting, from herdr-ws-spec
//            list and spec list --json (specItems); Specs off or the command missing: none
//   review   Cards in Review to try: a board card in the board's finish column ("review" unless
//            workspace.jsonc's board says another), with its ## To try checklist (reviewItems)
//   prs      Pull requests needing attention: the bell's rows for a card's pull request failing, with
//            changes asked for or conflicting while no agent works on it
// The bell's rules stay the bell's: this file only sorts its rows into sections and adds the three it
// leaves out (agents, specs and review), so the bell and Needs you never disagree about what needs you.

export const SECTIONS = [
  { key: "mac", title: "This Mac", bare: true },
  { key: "blocked", title: "Blocked agents & failed runs" },
  { key: "agents", title: "From always-on agents" },
  { key: "allow", title: "Checks & scripts to allow" },
  { key: "specs", title: "Specs & decisions waiting for you" },
  { key: "review", title: "Cards in Review to try" },
  { key: "prs", title: "Pull requests needing attention" },
];
export const EMPTY_WORDS = "Nothing waiting on you";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const emptySections = () => Object.fromEntries(SECTIONS.map((s) => [s.key, []]));
export const totalOf = (sections) => SECTIONS.reduce((n, s) => n + arr(obj(sections)[s.key]).length, 0);
// A section as it's listed: one marked bare only with something in it.
export const headed = (s, n) => !s.bare || n > 0;
export const countsOf = (sections) => Object.fromEntries(SECTIONS.map((s) => [s.key, arr(obj(sections)[s.key]).length]));

// --- this Mac ---

// phones: ~/.herdr/phone/phones.json's text. A phone is on the list once it came in with its own key (confirmed);
// seen is its Dismiss here. A list that can't be read has no rows (Settings > Phone says so).
export function macSection(text) {
  let list = [];
  try { list = JSON.parse(text ?? "null")?.phones; } catch {}
  return arr(list).filter((p) => p && typeof p.id === "string" && p.confirmed && !p.removed && !p.seen).map((p) => {
    const title = `A phone was added: ${p.name}`, reason = "It can open your sessions, read your conversations and files, and answer specs. If it isn't yours, remove it.";
    return { key: `phone:${p.id}`, workspace: null, global: true, kind: "phone", id: p.id, name: String(p.name ?? ""), at: p.added ?? null, title, reason, place: "Settings · Phone", text: `${title} — ${reason}` };
  });
}

// --- the bell's rows ---

// A run row's words after its name: "needs you", "failed (exit 1)", "its check failed", "needs sign-in".
function afterName(title, name) {
  const t = String(title ?? "");
  const rest = name && t.startsWith(name) ? t.slice(name.length) : t;
  return rest.replace(/^'s\s+/, "its ").replace(/^:\s*/, "").trim();
}

// The run a bell row is (its id is run:<run id>, run:<run id>:needs|asked, or run:*/<name>:<what>:<minute>
// for a global one's).
function runOfRow(id, runs) {
  const m = /^run:([^:]+)/.exec(String(id ?? ""));
  if (!m) return null;
  return arr(runs).find((r) => r && r.id === m[1]) ?? null;
}

// A run's status in one word, for --json: what kept it from going on.
function runStatus(it, r) {
  const id = String(it.id ?? "");
  if (id.endsWith(":needs") || id.endsWith(":asked")) return "needs_you";
  if (!r) return /:auth:/.test(id) ? "needs_auth" : /:missed:/.test(id) ? "missed" : "failed";
  if (r.status === "needs_auth") return "needs_auth";
  if (r.status === "failed" && r.check) return "check_failed";
  if (r.timedOut) return "timed_out";
  // Its tab closed and its agent never said how it went (the bell's "<name>: no outcome").
  if (r.status === "started" && r.closed && !r.outcome && r.kind !== "shell" && r.reports) return "no_outcome";
  return r.status === "started" ? "failed" : String(r.status ?? "failed");
}

// The bell's list (buildItems' items) into blocked, allow and prs: its Needs you rows, and the red updates
// of a run that ended badly while they're unread (failed, no outcome, didn't start, didn't run: the bell
// files an agent run's failure under Updates in the blocked colour and counts it as "failed" until it's
// read; once read it's news like any other update, and a dismissed one isn't in the list at all). Other
// updates are news, not something waiting. runs: the runs buildItems was given; prs: workspaces.prs (keyed
// by the card's file), for a pull request's number, link and title. Each item keeps the row (`bell`) for
// the screen: its target, Reply, Investigate and Allow.
export function bellSections(items, { runs = [], prs = {} } = {}) {
  const out = { blocked: [], allow: [], prs: [] };
  for (const it of arr(items)) {
    if (!it) continue;
    const id = String(it.id ?? "");
    // An always-on agent's row (aoa:…) is Needs you's own agents section (alwaysSection): never twice.
    if (id.startsWith("aoa:")) continue;
    const failedRun = it.group === "updates" && it.tone === "blocked" && it.unread === true && id.startsWith("run:");
    if (it.group !== "needs" && !failedRun) continue;
    const base = { key: id, workspace: it.ws ?? null, wsName: it.wsName ?? "", wsColor: it.wsColor ?? null, at: it.at ?? null, bell: it };
    if (it.allow) {
      out.allow.push({ ...base, name: it.allow.name, part: it.allow.part, global: it.allow.ws === "*", text: `${it.allow.name} — ${it.allow.part} waiting for approval`, detail: it.detail ?? "" });
    } else if (id.startsWith("prn:")) {
      // prn:<card file>:<label>:<number>: the file is everything up to the last two parts.
      const parts = id.slice(4).split(":");
      const file = parts.slice(0, -2).join(":");
      const e = obj(obj(prs)[file]);
      const tip = String(e.tip ?? "").split("\n")[0];
      const title = tip.replace(/^#\d+\s*/, "").trim();
      const reason = String(it.title ?? "").replace(/^[^:]*:\s*/, "");
      out.prs.push({ ...base, card: e.taskId ?? /([^/]+)\.md$/.exec(file)?.[1] ?? null, file, number: e.number ?? null, url: e.url ?? null, title, reason,
        text: `PR #${e.number ?? "?"}${title ? ` ${title}` : ""} — ${reason}` });
    } else if (id.startsWith("run:")) {
      const r = runOfRow(id, runs);
      const name = r?.name ?? /^run:\*\/([^:]+)/.exec(id)?.[1] ?? "";
      const summary = afterName(it.title, name) || "needs a look";
      // run:*/<name>:…: a global automation's row (needs sign-in, didn't run): no workspace, so it's kept in every
      // scope (inScope), as the bell shows it in each.
      const global = id.startsWith("run:*/");
      out.blocked.push({ ...base, kind: "run", name, status: runStatus(it, r), summary, runId: r?.id ?? null, global: global || undefined, detail: it.detail ?? "", text: `${name} — ${summary}` });
    } else {
      // agent:<address>:<tab>:blocked, sub:<address>:blocked|error (a helper without a pane), or quiet:<address>:<since>.
      const m = /^(agent|sub|quiet):([^:]+)/.exec(id), quiet = m?.[1] === "quiet";
      const name = String(it.title ?? "").replace(/\s+(needs you|stopped with an error|has gone quiet)$/, "");
      const summary = quiet ? String(it.detail ?? "").replace(/^Q/, "q").replace(" · A helper", ", a helper") : /stopped with an error$/.test(it.title ?? "") ? "stopped with an error" : "needs you";
      out.blocked.push({ ...base, kind: "agent", name, status: quiet ? "quiet" : summary === "needs you" ? "blocked" : "error", summary, terminal: m?.[2] ?? null,
        place: it.place ?? "", detail: it.detail ?? "", text: `${name}${it.place ? ` (${it.place})` : ""} — ${summary}` });
    }
  }
  return out;
}

// --- what hc knows (herdr-ws-inbox: no Herdr window to ask) ---

// The bell keys an agent's row by its tab (agent:<address>:<tab>:blocked) and so its dismissal; hc ls doesn't
// know a terminal's tab, so herdr-ws-inbox's rows are agent:<address>:null:<status>. A dismissal of an agent
// counts for it whatever its tab was: the dismissed marks with each agent's tab-less twin added.
export function agentDismissals(dismissed) {
  const out = { ...obj(dismissed) };
  for (const [id, at] of Object.entries(obj(dismissed))) {
    const m = /^agent:([^:]+):.*:(blocked|done)$/.exec(id);
    if (m) out[`agent:${m[1]}:null:${m[2]}`] = at;
  }
  return out;
}

// hc ls --json's terminals as buildItems takes them: agents (live, with a status, in a pane; each in its
// folder's workspace through workspaceOf, a run's terminal taking its run's tab through runTabs, address ->
// tab) and terminals (every live one, with its parent), so the helpers without a pane that wait on you or
// stopped with an error (the bell's sub: rows) are built too. hc's `where` (space / tab) is there only for a
// terminal in a pane: a helper (one with a parent) without it has none, and is no agent of buildItems'.
// hc's agent keys as people read them (the bell gets these names from Herdr; herdr-ws-inbox only has hc).
const AGENT_NAMES = { "claude-code": "Claude Code", claude: "Claude Code", codex: "Codex", pi: "Pi", antigravity: "Antigravity", agy: "Antigravity",
  grok: "Grok", opencode: "OpenCode", cursor: "Cursor", gemini: "Gemini" };

export function hcHelpers(list, { workspaceOf = () => null, runTabs = new Map() } = {}) {
  const live = arr(list).filter((t) => t && t.state === "live" && t.address != null);
  const paneless = (t) => !t.where && Boolean(t.parent);
  const name = (t) => t.name || AGENT_NAMES[t.agent] || t.agent || "An agent";
  return {
    agents: live.filter((t) => t.status && !paneless(t)).map((t) => ({
      address: String(t.address), status: t.status, tab: runTabs.get(String(t.address)) ?? null, space: workspaceOf(t.cwd) ?? "", space_name: t.where ?? "",
      program: { name: name(t), key: t.agent }, title: "",
    })),
    terminals: live.map((t) => ({
      address: String(t.address), state: "live", parent: t.parent ? String(t.parent) : null, status: t.status ?? null,
      program: { name: name(t), key: t.agent }, name: t.name ?? null, labels: {},
    })),
  };
}

// --- always-on agents ---

// alwaysfacts.js needsYouItems' items (every agent's, in any workspace) as the section's rows. colorOf: a workspace's
// id -> its mark colour; names: id -> name.
export function alwaysSection(items, { names = {}, colorOf = () => null } = {}) {
  return arr(items).filter((it) => it && it.key && it.ws).map((it) => ({ ...it, for: it.of ?? it.ws })).map((it) => ({
    key: it.key, workspace: it.for, wsName: obj(names)[it.for] ?? "", wsColor: colorOf(it.for), at: it.at ?? null, kind: "always-on",
    agent: it.agent, agentName: it.agentName, findingId: it.findingId, title: it.title, reason: it.reason, next: it.next, due: it.due ?? null,
    ...(it.task ? { task: it.task, home: it.ws, by: it.by || undefined } : {}),
    ref: it.ref ?? null, text: `${it.agentName} — ${it.title}`,
  }));
}

// --- specs and decisions ---

// A workspace's waiting specs and decisions from `herdr-ws-spec list --json` (decisions) and `herdr-ws-spec
// spec list --json` (specs); either null or { on: false }: none. One item per spec or decision, for its first
// reason: proposed (waits for Accept or Decline), keep_or_out (a decision its withdrawn spec left in force), open_questions (being shaped, questions for you), hand_checks
// (criteria met but for a check only a person can make).
export function specItems(ws, decisions, specs, { wsName = "", wsColor = null } = {}) {
  const out = [];
  const base = { workspace: ws, wsName, wsColor };
  if (decisions && decisions.on !== false) {
    for (const d of arr(decisions.decisions)) {
      // Its file, so that what was put away is known to be gone (putawayfacts.js).
      const at = typeof d?.file === "string" ? { file: d.file } : {};
      // In force, but its spec was withdrawn: the person keeps it or takes it out (an agent's answer, or none came).
      if (d && !d.error && d.status === "accepted" && d.settle?.waits) {
        const c = d.settle.check ?? {};
        const words = c.phase === "answered" ? `${c.agent ?? "the agent"} recommends ${c.say === "out" ? "taking it out" : "keeping it"}` : c.phase === "ended" ? "the agent that read the code ended without an answer" : c.phase === "failed" ? "no agent could read the code for it" : "couldn't be changed with its spec";
        out.push({ ...base, ...at, key: `decision:${d.id}`, id: d.id, kind: "decision", title: String(d.title ?? ""), reason: "keep_or_out", count: 0, text: `${d.id}${d.title ? ` ${d.title}` : ""} — ${words}, waits for Keep it or Take out` });
        continue;
      }
      if (!d || d.error || d.status !== "proposed") continue;
      out.push({ ...base, ...at, key: `decision:${d.id}`, id: d.id, kind: "decision", title: String(d.title ?? ""), reason: "proposed", count: 0,
        text: `${d.id}${d.title ? ` ${d.title}` : ""} — proposed, waits for Accept or Decline` });
    }
  }
  if (specs && specs.on !== false) {
    for (const s of arr(specs.specs)) {
      if (!s || s.error) continue;
      const open = Number(s.open) || 0, hand = Number(s.criteria?.handChecks) || 0;
      const reason = s.status === "proposed" ? "proposed" : s.status === "shaping" && open ? "open_questions" : s.status === "accepted" && hand ? "hand_checks" : null;
      if (!reason) continue;
      const count = reason === "open_questions" ? open : reason === "hand_checks" ? hand : 0;
      const words = reason === "proposed" ? "proposed, waits for Accept or Decline" : reason === "open_questions" ? plural(open, "open question") : `${plural(hand, "check")} by hand waiting`;
      // Its open questions' numbers, so what was put away comes back at a new one (putawayfacts.js).
      const questions = reason !== "hand_checks" && Array.isArray(s.questions) ? { questions: s.questions } : {};
      const at = typeof s.file === "string" ? { file: s.file } : {};
      out.push({ ...base, ...at, key: `spec:${s.id}`, id: s.id, kind: "spec", title: String(s.title ?? ""), reason, count, ...questions, text: `${s.id} — ${words}` });
    }
  }
  return out;
}

// --- cards in Review and their ## To try ---

// A card's front matter, as the board reads it (boardplan.js split and field), and leniently when it's
// broken: no closing --- reads key: lines up to the first blank line or heading, so a card in review with
// odd front matter still shows. { head: [lines], body, ok }.
export function cardHead(text) {
  const s = String(text ?? "");
  const m = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/.exec(s);
  if (m) return { head: m[1] ? m[1].split(/\r?\n/) : [], body: s.slice(m[0].length), ok: true };
  if (!/^---\s*\r?\n/.test(s)) return { head: [], body: s, ok: false };
  const lines = s.split(/\r?\n/).slice(1);
  const head = [];
  for (const l of lines) { if (!l.trim() || /^#/.test(l)) break; head.push(l); }
  return { head, body: lines.slice(head.length).join("\n"), ok: false };
}
function unquote(raw) {
  const v = String(raw ?? "").trim();
  if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (v.startsWith("'")) return v.slice(1, v.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
  const hash = v.search(/\s#/);
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}
export function headField(head, key) {
  const line = arr(head).find((l) => String(l).startsWith(`${key}:`));
  return line === undefined ? null : unquote(line.slice(key.length + 1));
}

// The ## To try section's checklist: [{ text, checked, line, failed }] (line: its index in the text's lines), with
// counts. No section, or one without checkboxes: no items. Only "- [ ]" / "- [x]" lines (or * or +) count.
//
// failed: { day, said, pics } or null. A step that didn't work keeps its open box, so everything that counts boxes
// still finds each step at its place, and has a list item of its own under it:
//   - [ ] Pull the list down
//     - Didn't work (2026-12-27): it stays empty until the app is started anew
//     - Picture: ~/.herdr/phone/pictures/…/….jpg        (up to four, straight behind it)
// The step's own block is where it's looked for: the lines right below the step that are deeper than its sign, up to
// an empty line (but one in a code block that's closed in there too) or the next step. A ticked step didn't fail, whatever
// still stands below it.
const TRY_HEAD = /^##\s+to try\s*$/i;
const TRY_ITEM = /^(\s*[-*+]\s+\[)([ xX])(\]\s?)(.*)$/;
const TRY_FAILED = /^\s*[-*+]\s+(\*\*)?didn['\u2019]t work(\*\*)?\s*\((\d{4}-\d\d-\d\d)\)(.*)$/i;
const TRY_PIC = /^\s*[-*+]\s+(?:\*\*)?picture:(?:\*\*)?\s*(\S.*)$/i;
const TRY_PICS = 4;
// Where a code block begins, also right behind a list's sign.
const TRY_FENCE = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(?:(`{3,})[^`]*|(~{3,}).*)$/;
// A line that begins something of its own, so it doesn't carry on the one above it.
const OWN_LINE = /^\s*(?:[-*+](?:\s|$)|\d+[.)]\s|#{1,6}\s|>|```|~~~|\|)/;
// How far in a line begins, a tab reaching to the next fourth column.
function depthOf(l) {
  let n = 0;
  for (const c of l) { if (c === "\t") n += 4 - (n % 4); else if (c === " ") n += 1; else break; }
  return n;
}
// The lines from `from` to the end of a step's own that are nothing but ``` or ~~~, by their sign, the nearest one last: { k: the line, n: how
// many signs, most: the most of any from there on }.
function closers(lines, from, own) {
  const out = { "`": [], "~": [] };
  let to = from;
  while (to < lines.length && (!lines[to].trim() || own(to))) to++;
  for (let k = to - 1; k >= from; k--) {
    const m = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[k]);
    if (m) { const list = out[m[1][0]], n = m[1].length; list.push({ k, n, most: Math.max(n, list.at(-1)?.most ?? 0) }); }
  }
  return out;
}
// lines (without their line ends): where step at's block ends (the index behind its last line), and the notes in it as
// { from, to, day, said, pics }, a note that goes on over deeper lines whole. There is one, unless a person wrote more.
function tryBlock(lines, at) {
  const deep = depthOf(lines[at]), notes = [];
  const own = (i) => i < lines.length && lines[i].trim() && depthOf(lines[i]) > deep && !TRY_ITEM.test(lines[i]);
  // Behind the code block that begins at line i, or null when it isn't closed in this step's lines.
  // The lines that can close one are looked for once, or a step full of blocks that never close would be read again for each.
  let closing = null;
  const behind = (i) => {
    const m = TRY_FENCE.exec(lines[i]), sign = m && (m[1] ?? m[2]);
    if (!sign) return null;
    closing ??= closers(lines, i + 1, own);
    const list = closing[sign[0]];
    while (list.length && list.at(-1).k <= i) list.pop();
    if (!list.length || list.at(-1).most < sign.length) return null;
    while (list.at(-1).n < sign.length) list.pop();
    return list.at(-1).k + 1;
  };
  let end = at + 1;
  while (own(end)) end = behind(end) ?? end + 1;
  for (let i = at + 1; i < end;) {
    const m = TRY_FAILED.exec(lines[i]);
    let rest = m ? m[4].trim() : "", bold = Boolean(m?.[1]) && !m[2];
    if (bold && rest.startsWith("**")) { rest = rest.slice(2).trim(); bold = false; }
    if (!m || (rest && !rest.startsWith(":"))) { i++; continue; }
    rest = rest.slice(1);
    if (bold && rest.startsWith("**")) rest = rest.slice(2);
    const note = { from: i, day: m[3], pics: [] }, said = [rest], own = depthOf(lines[i]);
    for (i++; i < end && depthOf(lines[i]) > own && !OWN_LINE.test(lines[i]); i++) said.push(lines[i]);
    for (let p; i < end && note.pics.length < TRY_PICS && (p = TRY_PIC.exec(lines[i])); i++) note.pics.push(p[1].trim());
    notes.push({ ...note, to: i, said: saidOf(said.join(" ")) });
  }
  return { end, notes };
}
const TRY_END = /^#{1,2}\s/;
export function toTryOf(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.replace(/\r$/, ""));
  const items = [];
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (TRY_END.test(l)) { inside = TRY_HEAD.test(l.trim()); continue; }
    if (!inside) continue;
    const m = TRY_ITEM.exec(l);
    if (!m) continue;
    const checked = m[2] !== " ", note = checked ? null : tryBlock(lines, i).notes.pop();
    items.push({ text: m[4].trim(), checked, line: i, failed: note ? { day: note.day, said: note.said, pics: note.pics } : null });
  }
  const unchecked = items.filter((x) => !x.checked).length;
  return { items, total: items.length, unchecked, failed: items.filter((x) => x.failed).length };
}

// toTryOf's answer with all else that stands in the section, for a screen that draws it in place of the text: each item has
// before (what stands between the step before it, or the heading, and it) and more (its own block without its words and
// without the note that `failed` is), and the answer has after (from the last step to the section's end). null: nothing.
export function wholeTryOf(text) {
  const t = toTryOf(text), lines = String(text ?? "").split("\n").map((l) => l.replace(/\r$/, ""));
  const said = (list) => { const s = [...list]; while (s.length && !s[0].trim()) s.shift(); while (s.length && !s.at(-1).trim()) s.pop(); return s.length ? s.join("\n") : null; };
  // Between two steps that stand in two such sections: the rest of the one and the beginning of the other.
  const inside = (from, to) => { let is = true; return lines.slice(from, to).filter((l) => { if (!TRY_END.test(l)) return is; is = TRY_HEAD.test(l.trim()); return false; }); };
  let from = (t.items[0]?.line ?? 0) - 1;
  while (from > 0 && !TRY_END.test(lines[from])) from--;
  const items = t.items.map((x) => {
    const { end, notes } = tryBlock(lines, x.line), note = x.failed ? notes.at(-1) : null, own = lines.slice(x.line + 1, end).filter((_l, i) => !note || x.line + 1 + i < note.from || x.line + 1 + i >= note.to);
    const blanks = own.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0]).reduce((a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return a.slice(0, n); }, /^\s*/.exec(own[0] ?? "")[0]).length;
    const before = said(inside(from, x.line));
    from = end;
    return { ...x, before, more: said(own.map((l) => l.slice(blanks))) };
  });
  const next = lines.findIndex((l, i) => i >= from && TRY_END.test(l));
  return { ...t, items, after: items.length ? said(lines.slice(from, next < 0 ? lines.length : next)) : null };
}

// What a person wrote about a step, as the one line a card keeps: breaks, tabs and runs of blanks are one blank, control
// signs go. Not cut: whoever takes the words says so when they're longer than SAID_MAX characters.
export const SAID_MAX = 1000;
export const saidOf = (line) => String(line ?? "").replace(/[\s\u0085]/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/ {2,}/g, " ").trim();

// The text with step n (its place in toTryOf's items) changed; null when there's no such step: the caller reads the
// file again. box: "x", " " or null (as it is). clear: its "Didn't work" and those pictures' lines go. add: lines for the
// end of its block, two blanks deeper than its sign. Every other line stays as it is, with its line end.
function withStep(text, n, { box = null, clear = false, add = [] }) {
  const s = String(text ?? "");
  const it = toTryOf(s).items[n];
  if (!it) return null;
  // Each line with its own end; the last one's is what's left ("" or a bare \r).
  const raw = s.split("\n");
  const lines = raw.map((l, i) => { const t = l.replace(/\r$/, ""); return { t, end: l.slice(t.length) + (i < raw.length - 1 ? "\n" : "") }; });
  const at = it.line, m = TRY_ITEM.exec(lines[at].t);
  if (box !== null) lines[at].t = `${m[1]}${box}${m[3]}${m[4]}`;
  let { end, notes } = tryBlock(lines.map((l) => l.t), at);
  if (clear) for (const { from, to } of notes.reverse()) {
    if (to === lines.length) lines[from - 1].end = lines[to - 1].end;
    lines.splice(from, to - from);
    end -= to - from;
  }
  if (add.length) {
    const [, blanks, sign] = /^(\s*)([-*+])/.exec(m[1]);
    const near = lines.slice(0, end).reverse().find((l) => l.end.endsWith("\n"))?.end ?? "\n";
    const put = add.map((t) => ({ t: `${blanks}  ${sign} ${t}`, end: near }));
    if (end === lines.length) { put[put.length - 1].end = lines[end - 1].end; lines[end - 1].end = near; }
    lines.splice(end, 0, ...put);
  }
  return lines.map((l) => l.t + l.end).join("");
}

// The text with To try item n set to checked (true) or not; line ends kept. Ticking takes a "Didn't work" under it away,
// and so does taking a tick off (one an older reader ticked over).
export function withToTry(text, n, checked) {
  return withStep(text, n, { box: checked ? "x" : " ", clear: Boolean(checked) || Boolean(toTryOf(text).items[n]?.checked) });
}

// The text with step n as one that didn't work: its box open, the note at the end of its block, in place of an older one.
// day: "2026-12-27", by this Mac's calendar; said: the person's line, may be empty; pics: paths, four at most.
export function withFailed(text, n, { day, said = "", pics = [] } = {}) {
  const line = saidOf(said);
  return withStep(text, n, { box: " ", clear: true, add: [`Didn't work (${day})${line ? `: ${line}` : ""}`, ...arr(pics).map(saidOf).filter(Boolean).slice(0, TRY_PICS).map((p) => `Picture: ${p}`)] });
}

// The text with that taken back: the note and its pictures' lines gone, the box as it was.
export function withoutFailed(text, n) { return withStep(text, n, { clear: true }); }

// The pictures a card's steps name, and a step without those that aren't there any more (gone: a Set of paths).
export const picsOf = (text) => toTryOf(text).items.flatMap((x) => x.failed?.pics ?? []);
export const picsLeft = (step, gone) => (step.failed ? { ...step, failed: { ...step.failed, pics: step.failed.pics.filter((p) => !gone.has(p)) } } : step);

// How a "Didn't work" reads on a screen: { whole: the person's line, line: as much of it as three lines or so hold,
// small: its day and pictures, "Today · 1 picture" }.
const LINE_MAX = 260;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function failedWords({ day = "", said = "", pics = [] } = {}, now = Date.now()) {
  const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const d = new Date(now), [y, m, n] = day.split("-");
  const today = dayOf(d); d.setDate(d.getDate() - 1);
  const when = day === today ? "Today" : day === dayOf(d) ? "Yesterday" : MONTHS[m - 1] ? `${Number(n)} ${MONTHS[m - 1]}${y === today.slice(0, 4) ? "" : ` ${y}`}` : day;
  const whole = said || "Didn't work", all = [...whole];
  return { whole, line: all.length > LINE_MAX ? `${all.slice(0, LINE_MAX).join("").trimEnd()}…` : whole, small: [when, pics.length ? plural(pics.length, "picture") : ""].filter(Boolean).join(" · ") };
}

// The board's finish column (where a card waits for you) from workspace.jsonc's "board": its "finish" when the
// board has that column, else "review" when it has one, else its last column. The same rule as specfacts.js
// boardColumns' finish and ws-board's boardOf (unchecked copies: change them together).
const BOARD_COLUMNS = ["backlog", "todo", "doing", "review", "done"];
export function finishOf(board) {
  const b = obj(board);
  const columns = (Array.isArray(b.columns) && b.columns.length ? b.columns : BOARD_COLUMNS).map((c) => String(c).toLowerCase());
  const want = String(b.finish ?? "review").toLowerCase();
  return columns.includes(want) ? want : columns[columns.length - 1];
}

// Each card file's name and text, one workspace's tasks/ ($1) at once: a record separator (\036) before each
// name and after it, then the text. cardFiles: that output as path -> text.
export const CARDS_SH = `cd "$1" 2>/dev/null || exit 0
for f in *.md; do [ -f "$f" ] || continue; printf '\\036%s\\036' "$f"; cat "./$f"; done`;
export function cardFiles(dir, stdout) {
  const parts = String(stdout ?? "").split("\u001e"), out = new Map();
  for (let i = 1; i + 1 < parts.length; i += 2) if (parts[i].endsWith(".md")) out.set(`${dir}/${parts[i]}`, parts[i + 1]);
  return out;
}
const idOf = (head, name) => headField(head, "id") || String(name).replace(/\.md$/, "");
// A card's key, as its Review item has it, whichever column it's in.
export const cardKey = (ws, file, text) => `card:${ws}/${idOf(cardHead(text).head, file.slice(file.lastIndexOf("/") + 1))}`;

// One card file as a Review item, or null when it isn't in the finish column. name: the file's name
// (ACM-11.md); finish: the board's finish column (specfacts.js boardColumns' finish).
export function reviewItem(ws, name, file, text, finish = "review", { wsName = "", wsColor = null } = {}) {
  if (typeof text !== "string") return null;
  const { head, body } = cardHead(text);
  const status = String(headField(head, "status") ?? "").toLowerCase();
  if (!status || status !== String(finish || "review").toLowerCase()) return null;
  const firstLine = String(body).split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean);
  const id = idOf(head, name);
  const title = headField(head, "title") || firstLine || id;
  const t = toTryOf(text);
  const words = t.total ? `${t.unchecked} of ${t.total} To try unchecked${t.failed ? `, ${t.failed} didn't work` : ""}` : "no To try steps";
  return { workspace: ws, wsName, wsColor, key: `card:${ws}/${id}`, id, title, file, toTryUnchecked: t.unchecked, toTryTotal: t.total, toTryFailed: t.failed,
    toTryItems: t.items.map(({ text: x, checked, failed }) => ({ text: x, checked, failed })), text: `${id} ${title} — ${words}` };
}

// What a card file's text says about a Not now on the card (key): its Review item; false: it isn't in the
// finish column; undefined: nothing (half written, so no status to read, or another card's id now).
export function cardNow(key, ws, file, text, finish) {
  if (!headField(cardHead(text).head, "status")) return undefined;
  const item = reviewItem(ws, file.slice(file.lastIndexOf("/") + 1), file, text, finish);
  if (!item) return false;
  return item.key === key ? item : undefined;
}

// --- scope, totals, words ---

// Which items a scope keeps: ids (the workspaces asked for); all: every workspace's, and what has none (an
// agent outside any workspace). Every-workspace rows (a global automation's: workspace null, global) stay in each.
export function inScope(item, ids, all = false) {
  if (all) return true;
  if (item?.workspace == null) return Boolean(item?.global);
  return arr(ids).includes(item.workspace);
}
export function scoped(sections, ids, all = false) {
  const out = emptySections();
  for (const s of SECTIONS) out[s.key] = arr(obj(sections)[s.key]).filter((it) => inScope(it, ids, all));
  return out;
}

// The JSON herdr-ws-inbox --json prints: { scope, workspaces, total, counts, sections }, each item its plain
// fields (no bell row, no colours).
const PUBLIC = {
  mac: ["kind", "id", "name", "title", "reason"],
  blocked: ["workspace", "kind", "name", "status", "summary", "terminal", "runId", "global", "place", "detail"],
  agents: ["workspace", "agent", "agentName", "findingId", "task", "home", "title", "by", "reason", "next", "due"],
  allow: ["workspace", "name", "part", "global", "detail"],
  specs: ["workspace", "id", "kind", "title", "reason", "count"],
  review: ["workspace", "id", "title", "file", "toTryUnchecked", "toTryTotal", "toTryFailed", "toTryItems"],
  prs: ["workspace", "card", "number", "url", "title", "reason"],
};
export function inboxJson({ scope, workspaces, sections, notes = [] }) {
  const out = emptySections();
  for (const s of SECTIONS) {
    out[s.key] = arr(obj(sections)[s.key]).map((it) => {
      const o = {};
      for (const k of PUBLIC[s.key]) if (it[k] !== undefined && it[k] !== null && it[k] !== "") o[k] = it[k];
      if (s.key === "blocked" || s.key === "allow") o.workspace = it.workspace ?? null;
      return o;
    });
  }
  return { scope, workspaces: arr(workspaces), total: totalOf(sections), counts: countsOf(sections), sections: out, ...(arr(notes).length ? { notes } : {}) };
}

// The text herdr-ws-inbox prints. scope: "all" or "workspace"; names: id -> name. In "all", each item is
// labelled with its workspace's id ([acme]); an every-workspace row with [every workspace].
export function inboxText({ scope, workspaces, sections, names = {}, notes = [] }) {
  const ids = arr(workspaces);
  const total = totalOf(sections);
  const where = scope === "all" ? `across ${plural(ids.length, "workspace")}` : `in ${obj(names)[ids[0]] || ids[0] || "this workspace"}`;
  const L = [];
  if (!total) L.push(`${EMPTY_WORDS} ${where}.`);
  else {
    L.push(`Needs you ${where} (${plural(total, "item")})`);
    for (const s of SECTIONS) {
      const list = arr(obj(sections)[s.key]);
      if (!headed(s, list.length)) continue;
      L.push("", `${s.title} (${list.length})`);
      for (const it of list) {
        const label = s.key === "mac" ? "" : it.workspace == null ? (it.global ? "[every workspace] " : scope === "all" ? "[no workspace] " : "") : scope === "all" ? `[${it.workspace}] ` : "";
        L.push(`  ${label}${it.text}`);
      }
    }
  }
  for (const n of arr(notes)) L.push("", n);
  return L.join("\n");
}

// The section's title with its count, as the screen heads it: "Cards in Review to try (2)".
export const sectionHead = (key, n) => `${SECTIONS.find((s) => s.key === key)?.title ?? key} (${n})`;
