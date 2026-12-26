// Who began a conversation (a person, another agent, an automation), by what ~/.herdr/resume/origins
// says (herdr-ws-resume writes it, its head has the format). Rules with no imports, so `node` can
// test them.
//
// A conversation is named "<agent>:<its id>" here, agent = claude, codex, agy, pi, grok or opencode.

const AGENT = { claude: "claude", "claude-code": "claude", codex: "codex", agy: "agy", antigravity: "agy", pi: "pi", grok: "grok", opencode: "opencode" };
const agentOf = (word) => AGENT[word] ?? null;

// A line of a start, of whatever kind, is for a conversation of that agent in that folder which
// begins from EARLY before it (clocks, the order of writes) to WINDOW after it (an agent can wait at
// a question of its own first), as History's link() has it.
export const EARLY = 5e3, WINDOW = 15 * 60e3;
// A run's line and the launcher's of the same start: the same terminal, at most this far apart.
const TOGETHER = 60e3;
// The launcher notes the terminal's labels a moment after the start it's asked about.
const PLACED = 10e3;

const KINDS = new Set(["session", "start", "person", "unattended", "run", "holds", "place"]);
const word = (w) => (w && w !== "-" ? w : null);

// The file's lines, oldest first, and by terminal. Kinds that aren't known here are passed over.
//   { at, kind, terminal, agent, conv | folder, name, ws, run, space, drawer, button, from, by }
// from, by: of a helper, its starter's conversation (the id alone) and terminal. had: what this said of others: they stay in it.
export function originsOf(text, had = null) {
  const lines = had ? [...had.lines] : [], seen = new Set();
  for (const l of String(text ?? "").split("\n")) {
    const f = l.split("\t");
    if (f.length !== 9 || !KINDS.has(f[1])) continue;
    // A line that was taken over from `parents` and written here too.
    if (seen.has(l)) continue;
    seen.add(l);
    const at = Number(f[0]), agent = agentOf(f[3]), what = word(f[4]);
    if (!f[0] || !Number.isFinite(at) || !agent || !what) continue;
    const e = { at, kind: f[1], terminal: word(f[2]), agent };
    if (what.startsWith("/")) e.folder = what; else e.conv = `${agent}:${what}`;
    if (e.kind === "run") Object.assign(e, { ws: word(f[5]), run: word(f[6]), name: word(f[7]) });
    if (e.kind === "session" || e.kind === "start") Object.assign(e, { from: word(f[5]), by: word(f[6]) });
    if (e.kind === "place") Object.assign(e, { space: word(f[5]), drawer: word(f[6]), button: word(f[7]) });
    lines.push(e);
  }
  lines.sort((a, b) => a.at - b.at);
  const terminals = new Map();
  for (const e of lines) {
    if (!e.terminal) continue;
    if (!terminals.has(e.terminal)) terminals.set(e.terminal, []);
    terminals.get(e.terminal).push(e);
  }
  return { lines, terminals };
}

const PERSON = { who: "person", name: null, ws: null, run: null };
const AGENTS = { who: "agent", name: null, ws: null, run: null };
const UNKNOWN = { who: "unknown", name: null, ws: null, run: null };
const automation = (e) => ({ who: "automation", name: e.name, ws: e.ws, run: e.run });

// The starts there were, one for each: { at, terminal, agent, folder, conv, line, run }. line: the
// launcher's (session, start, person, unattended), run: the runner's. The two of one start are put
// together, so a run is never taken for a person's start, whatever the launcher said.
function startsOf({ lines, terminals }) {
  const starts = [], byRun = new Map();
  for (const e of lines) {
    if (e.kind !== "run") continue;
    const known = e.run && byRun.get(e.run);
    // Its second line, with the conversation: the same start.
    if (known) { known.conv ??= e.conv; known.folder ??= e.folder; continue; }
    const s = { at: e.at, terminal: e.terminal, agent: e.agent, folder: e.folder, conv: e.conv, line: null, run: e };
    if (e.run) byRun.set(e.run, s);
    starts.push(s);
  }
  // Which of the launcher's lines is a run's: the nearest one each, a line for one run.
  const pairs = [];
  for (const s of starts) {
    for (const e of terminals.get(s.terminal) ?? []) {
      if (e.kind !== "person" && e.kind !== "unattended") continue;
      const same = e.agent === s.agent && (Math.abs(e.at - s.at) <= TOGETHER || (e.conv && e.conv === s.conv));
      if (same) pairs.push({ s, e, gap: Math.abs(e.at - s.at) });
    }
  }
  const of = new Map();
  for (const { s, e } of pairs.sort((a, b) => a.gap - b.gap)) {
    if (s.line || of.has(e)) continue;
    s.line = e;
    s.conv ??= e.conv;
    s.folder ??= e.folder;
    of.set(e, s);
  }
  for (const e of lines) {
    if (of.has(e) || !["session", "start", "person", "unattended"].includes(e.kind)) continue;
    starts.push({ at: e.at, terminal: e.terminal, agent: e.agent, folder: e.folder, conv: e.conv, line: e, run: null });
  }
  return starts.sort((a, b) => a.at - b.at);
}

const answer = (s) => (s.run ? automation(s.run) : s.line.kind === "person" ? PERSON : s.line.kind === "unattended" ? UNKNOWN : helper(s.line));
const helper = (e) => (e.from || e.by ? { ...AGENTS, parent: e.from, terminal: e.by, at: e.at } : AGENTS);

// Who began each of these conversations: a Map, "<agent>:<id>" -> { who, name, ws, run }, in the
// order of the rows.
// who: "person", "agent", "automation" or "unknown". name, ws and run are the automation's, its
// workspace and the run's id, else null. Of one that a line says another agent began also { parent, terminal, at }: the id
// of the starter's conversation (null: not known), the starter's terminal and when. rows: all there are, { agent, id, folders, began, parent,
// outside }, since a line about a folder is for one conversation only, and which one takes them all.
//
// The first that knows wins:
// 1. a run's line with its id;
// 2. it has a parent, or a helper's line with its id: another agent;
// 3. the launcher's line with its id;
// 4. the terminal it opened in (`holds`), when it began there: what's known about the last start in
//    that terminal. After /clear a person's terminal is still a person's; a run's or an agent's
//    second conversation isn't theirs for sure, so nothing is said then;
// 5. a run's, a helper's, then a person's line by agent, folder and time, the smallest gap first,
//    each for one conversation, and only lines whose conversation isn't known already. Not for one
//    that began outside: the launcher started none of those;
// 6. it began outside (an agent's desktop app, an editor): a person.
// Started with --remote and no run is known for it: unknown, never a person.
// The Map also has `starts`: terminal -> its starts, oldest first, for agentIn().
export function whoBegan(rows, origins) {
  const out = new Map(), starts = startsOf(origins);
  const list = rows.map((row) => ({ row, conv: `${agentOf(row.agent) ?? row.agent}:${row.id}`, agent: agentOf(row.agent) ?? row.agent, began: Number(row.began) || 0 }));
  const exact = new Map();
  const rank = (s) => (s.run ? 3 : s.line.kind === "session" ? 2 : 1);
  for (const s of starts) if (s.conv && (!exact.has(s.conv) || rank(s) > rank(exact.get(s.conv)))) exact.set(s.conv, s);

  // The conversations each terminal's starts were followed by, before the terminal's next start.
  const byTerminal = new Map();
  for (const s of starts) {
    if (!s.terminal) continue;
    if (!byTerminal.has(s.terminal)) byTerminal.set(s.terminal, []);
    byTerminal.get(s.terminal).push(s);
  }
  const opened = new Map(); // conversation -> { at, start, first }
  const settled = new Set(starts.filter((s) => s.conv));
  for (const [terminal, own] of byTerminal) {
    // A helper's session line is about its one conversation: it says nothing of the terminal's next.
    const begins = own.filter((s) => s.run || s.line.kind !== "session");
    const had = new Set();
    for (const e of origins.terminals.get(terminal) ?? []) {
      if (e.kind !== "holds" && e.kind !== "session") continue;
      let start = null;
      for (const s of begins) if (s.at <= e.at + EARLY && s.agent === e.agent) start = s;
      if (!start) continue;
      const first = !had.has(start);
      had.add(start);
      settled.add(start);
      if (e.kind === "holds" && !opened.has(e.conv)) opened.set(e.conv, { at: e.at, start, first });
    }
  }

  const left = [];
  for (const x of list) {
    const e = exact.get(x.conv), o = opened.get(x.conv);
    let who = null;
    if (e?.run) who = automation(e.run);
    else if (x.row.parent) who = e?.line.kind === "session" ? answer(e) : AGENTS;
    else if (e) who = answer(e);
    // Only one that began there: one it went back to (/resume) is older than that.
    else if (o && x.began >= o.at - EARLY) {
      if (o.first && (!o.start.conv || o.start.conv === x.conv)) who = answer(o.start);
      else who = answer(o.start) === PERSON ? PERSON : UNKNOWN;
    }
    if (who) out.set(x.conv, who); else left.push(x);
  }

  // By folder and time. The rows of a folder by agent, once.
  const places = new Map();
  for (const x of left) {
    if (x.row.outside || !x.began) continue;
    for (const f of new Set((x.row.folders ?? []).map(plain))) {
      const k = `${x.agent}\t${f}`;
      if (!places.has(k)) places.set(k, []);
      places.get(k).push(x);
    }
  }
  for (const l of places.values()) l.sort((a, b) => a.began - b.began);
  // The first in a folder that began at or after that moment.
  const from = (l, ms) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m].began < ms) a = m + 1; else b = m; } return a; };
  const open = starts.filter((s) => s.folder && !s.conv && !settled.has(s));
  for (const tier of [(s) => s.run, (s) => !s.run && s.line.kind === "start", (s) => !s.run && s.line.kind !== "start"]) {
    const pairs = [];
    for (const s of open.filter(tier)) {
      const there = places.get(`${s.agent}\t${plain(s.folder)}`) ?? [];
      for (let i = from(there, s.at - EARLY); i < there.length && there[i].began <= s.at + WINDOW; i++) {
        if (!out.has(there[i].conv)) pairs.push({ s, x: there[i], gap: Math.abs(there[i].began - s.at) });
      }
    }
    const used = new Set();
    for (const { s, x } of pairs.sort((a, b) => a.gap - b.gap)) {
      if (used.has(s) || out.has(x.conv)) continue;
      used.add(s);
      out.set(x.conv, answer(s));
      s.got = x.conv;
    }
  }
  return Object.assign(new Map(list.map((x) => [x.conv, out.get(x.conv) ?? (x.row.outside ? PERSON : UNKNOWN)])), { starts: byTerminal });
}
// The agent that ran in a terminal at a moment, as the launcher and the runner have it: { convs, starts }. convs: what it
// held then, the newest first. starts: how it began, { at, ws, from, by }: a run's workspace, a helper's starter. More than one
// where the clocks leave it open which it was.
export function agentIn(origins, starts, terminal, ms) {
  const own = starts.get(terminal) ?? [], last = own.findLast((s) => s.at <= ms), mine = own.filter((s) => s === last || (s.at > ms && s.at <= ms + EARLY));
  const seen = [...own.map((s) => ({ at: s.at, conv: s.conv ?? s.got })), ...(origins.terminals.get(terminal) ?? []).filter((e) => e.kind === "holds")].sort((a, b) => a.at - b.at);
  const held = seen.filter((e, i) => e.conv && e.at <= ms + EARLY && !(seen[i + 1]?.at < ms - EARLY)).reverse();
  return { convs: [...new Set(held.map((e) => e.conv))], starts: mine.map((s) => ({ at: s.at, ws: s.run?.ws ?? null, from: s.line?.from ?? null, by: s.line?.by ?? null })) };
}
// An accent has two forms, and macOS takes big and small letters for the same folder.
const plain = (folder) => String(folder).replace(/(.)\/+$/, "$1").normalize("NFC").toLowerCase();

// The terminals each conversation was seen in: a Map, "<agent>:<id>" -> [{ terminal, at }], oldest first.
export function heldBy(origins) {
  const out = new Map();
  for (const e of origins.lines) {
    if (!e.conv || !e.terminal) continue;
    if (!out.has(e.conv)) out.set(e.conv, []);
    out.get(e.conv).push({ terminal: e.terminal, at: e.at });
  }
  return out;
}

// Where a terminal was when the last agent before that moment began in it: { folder, space, drawer,
// run }, null for a label it didn't have. drawer: a workspace's id ("scratch", "_all"), run:
// "<workspace>/<button>". Null when nothing is written about it.
export function placeAt(origins, terminal, ms) {
  let last = null;
  for (const e of origins.terminals.get(terminal) ?? []) if (e.kind === "place" && e.at <= ms + PLACED) last = e;
  return last && { folder: last.folder ?? null, space: last.space, drawer: last.drawer, run: last.button };
}
