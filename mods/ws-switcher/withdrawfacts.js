// Withdrawing an accepted spec (herdr-ws-spec spec withdraw, put-back and settle), and deleting a declined one (spec delete): what each decision it brought may do,
// who is building it, and the words said about it. No imports, so `node` can test it: herdr-ws-spec reads the files and hands them over,
// writes what this says, and Specs' dialog draws the plan it prints.
//
// A decision is never deleted. One the spec brought goes with it (set to Declined) only when nothing else rests on it:
// no other spec that isn't declined names it, no card outside the spec names it, it's kept in the workspace's own
// folder, and none of the spec's slices was ever started (after that, code may follow it, which no record says).

const low = (v) => String(v ?? "").trim().toLowerCase();
const arr = (v) => (Array.isArray(v) ? v : []);
export const wordList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const quoted = (s) => `“${s}”`;

// Whether any of the spec's slices was ever started, from what its card and the reviews keep. A row put back keeps its
// branch, so a row's column alone doesn't say. card: { branch, pr, rows } or null; notStarted: the slices whose row
// (or missing row) sits before the start column (specfacts.js specBuildOf); unknown: those whose column the board
// hasn't, counted as started; answers: how many criteria or failure cases have a review's answer.
export function everStarted({ card = null, total = 0, notStarted = [], unknown = [], answers = 0 } = {}) {
  if (answers > 0) return true;
  if (arr(unknown).length || (total && arr(notStarted).length < total)) return true;
  if (!card) return false;
  if (low(card.branch) || low(card.pr)) return true;
  return arr(card.rows).some((r) => [r.branch, r.pr, r.terminal, r.started].some((x) => low(x)));
}

// Who rests on a decision: { specs: [{ id, title, status }], cards: [{ id, title }] }. specs: every spec, each
// { id, title, status, decisions: [{ id, own }] }; except: the spec that asks (left out, with its cards: ownCard(card)).
// A declined spec doesn't count. built: only specs that build on it, not the ones that proposed it (the decision's page).
export function restsOn(id, { specs = [], cards = [], except = null, ownCard = () => false, built = false } = {}) {
  const want = low(id);
  return {
    specs: arr(specs).filter((s) => s && s.status !== "declined" && (!except || low(s.id) !== low(except)) && arr(s.decisions).some((d) => low(d.id) === want && !(built && d.own)))
      .map((s) => ({ id: s.id, title: s.title || s.id, status: s.status ?? null })).sort((a, b) => (a.title < b.title ? -1 : 1)),
    cards: arr(cards).filter((k) => k && !ownCard(k) && arr(k.adrs).some((a) => low(a) === want)).map((k) => ({ id: k.id, title: k.title ?? "" })),
  };
}

// "Checkout, Refunds and Orders build on it", "Checkout builds on it, and ACM-31 Order emails names it". Past three of a
// kind the rest are counted (short), or all named (the row's tooltip).
export function restsWords({ specs = [], cards = [] }, { short = false } = {}) {
  const names = (xs, more) => (short && xs.length > 4 ? wordList([...xs.slice(0, 3), `${xs.length - 3} more ${more}`]) : wordList(xs));
  const a = specs.length ? `${names(specs.map((s) => s.title), "specs")} ${specs.length === 1 ? "builds" : "build"} on it` : "";
  const b = cards.length ? `${names(cards.map((k) => [k.id, k.title].filter(Boolean).join(" ")), "cards")} ${cards.length === 1 ? "names" : "name"} it` : "";
  return a && b ? `${a}, and ${b}` : a || b;
}

// One row of the plan: a decision the spec proposed that's in force. d: { id, title, repo }; rests: restsOn's answer;
// started: everStarted's; older: { id, title } of the decision it replaced that would be in force again, or null.
// can: "free" (Take out or Keep, the person's choice, starting on Take out), "held" (someone else rests on it),
// "repo" (kept in a repo: changed there, by a branch and a pull request), "dark" (something that may rest on it can't be
// read: dark, their names), "check" (its build started, so the records can't say). Only "free" may go now. why: one line;
// whyAll: the same with everything named; again: said only while it's on Take out; older: for a later Take out.
export function planRow(d, { rests, dark = [], started = false, older = null }) {
  const row = { id: d.id, title: d.title, specs: rests.specs, cards: rests.cards, choice: "stays", again: null, older: null };
  if (rests.specs.length || rests.cards.length) return { ...row, can: "held", why: restsWords(rests, { short: true }), whyAll: restsWords(rests) };
  if (d.repo) { const why = `It's kept in ${d.repo}, so it's changed there`; return { ...row, can: "repo", why, whyAll: why }; }
  if (dark.length) return { ...row, can: "dark", why: darkWords(dark, { short: true }), whyAll: darkWords(dark) };
  if (started) { const why = "Only this spec uses it, but its build has started, so code may follow it"; return { ...row, can: "check", why, whyAll: why, older: older ? { id: older.id, title: older.title } : null }; }
  return { ...row, can: "free", choice: "out", why: "Only this spec uses it", whyAll: "Only this spec uses it", again: againOf(older) };
}
// The older decision that's in force again once the one that replaced it goes: { id, title, words }, or null.
export const againOf = (older) => (older ? { id: older.id, title: older.title, words: `${quoted(older.title)} is in force again` } : null);
// "api and acme/checkout can't be read, so Herdr can't tell who builds on it": what can't be read may rest on it, so it stays.
export const darkWords = (names, { short = false } = {}) => `${wordList(short && names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)} can't be read, so Herdr can't tell who builds on it`;
// A decision the spec brought whose own file can't be read: nothing is known of it, so it stays, and is shown.
export function unreadRow(id, title, error = null) {
  const why = "Its file can't be read";
  return { id, title: title || id, specs: [], cards: [], choice: "stays", again: null, older: null, can: "unread", why, whyAll: error ? `${why}: ${String(error).replace(/[.\s]+$/, "")}` : why };
}

// What a dialog showed, as --decision <id>=out|keep|stays (each once): { ok, picks: Map(id -> choice) } or a refusal.
export const CHOICES = ["out", "keep", "stays"];
export function readPicks(given) {
  const picks = new Map();
  for (const g of arr(given)) {
    const m = /^(\S+)=([a-z]+)$/.exec(String(g).trim());
    if (!m || !CHOICES.includes(m[2])) return { ok: false, error: "decision", message: `--decision takes <id>=out|keep|stays, not ${JSON.stringify(String(g))}` };
    picks.set(low(m[1]), m[2]);
  }
  return { ok: true, picks };
}

// What a withdrawal does with each decision, from the plan as it reads now and what the person saw. asShown: picks is
// everything the dialog showed, so a decision that came in force since is named and nothing is done. Otherwise a
// decision without a pick goes as the plan has it.
// { ok, rows: [{ ...row, pick, state, changed }] }: state "ask" is one to take out (written down as waiting for the
// person until it's done), "kept" the person's Keep, "stays" held or in a repo, "check" started. changed: it was on Take
// out and stays after all.
export function decideRows(rows, picks, { asShown = false } = {}) {
  const fresh = asShown ? rows.filter((r) => !picks.has(low(r.id))) : [];
  if (fresh.length) {
    const names = wordList(fresh.map((r) => quoted(r.title)));
    return { ok: false, error: "changed", ids: fresh.map((r) => r.id), message: `${names} ${fresh.length === 1 ? "is" : "are"} in force now and ${fresh.length === 1 ? "wasn't" : "weren't"} when this opened. Nothing was changed: look again.` };
  }
  return { ok: true, rows: rows.map((r) => {
    const pick = picks.get(low(r.id)) ?? r.choice;
    const state = r.can === "free" ? (pick === "out" ? "ask" : "kept") : r.can === "check" ? "check" : "stays";
    return { ...r, pick, state, changed: pick === "out" && state !== "ask" };
  }) };
}

// "“Gift codes are single use” stays in force: Checkout builds on it."
export const staysWords = (r) => `${quoted(r.title)} stays in force: ${lowerFirst(r.whyAll ?? r.why)}.`;
// Only a word of ours starts small: a spec's title or a card's id keeps its capital.
const upFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s) => String(s ?? "").replace(/^(It's|Its|Only) /, (m) => m.toLowerCase());
export const failedWords = (r, why) => `${quoted(r.title)} couldn't be changed (${why}). It stays in force until you answer.`;

// Whether a decision that went may be put back in force: only as the withdrawal left it. d: it now ({ status } or null);
// mark: the spec id its record keeps from the withdrawal (gone once it's accepted, reopened or declined by itself);
// older: the one it had replaced, now ({ title, status, by (what replaced it) } or null). null when it may, else why not.
export function leftAlone(d, { spec, mark, older = null }) {
  if (!d) return "its file isn't there";
  if (d.status === "accepted") return "it was accepted again since";
  if (d.status === "replaced") return "it was replaced since";
  if (d.status === "proposed") return "it was reopened since";
  if (d.status !== "declined") return `it's ${d.status} now`;
  if (low(mark) !== low(spec)) return "it was reopened and declined again since";
  if (older?.status === "replaced") return `${quoted(older.title)}, which it had replaced, was replaced by another since`;
  return null;
}
export const leftWords = (x) => `${quoted(x.title)} was left as it is: ${x.why}.`;

// What Put it back leaves to look at. off: the decisions the spec builds on that aren't in force; retired: the older ones out
// of force again because theirs came back, each { title, specs: [{ title }] } with the specs that build on it.
export function backNotes(title, { off = [], retired = [] }) {
  return [
    ...(off.length ? [`${title} builds on ${wordList(off.map((d) => quoted(d.title)))}, which ${off.length === 1 ? "isn't" : "aren't"} in force.`] : []),
    ...retired.filter((r) => r.specs.length).map((r) => `${quoted(r.title)} is out of force again, but ${restsWords({ specs: r.specs })}.`),
  ];
}
// What proposing a withdrawn spec again drops: its withdrawal's record. decisions: [{ title, state }].
export function droppedWords(decisions) {
  const of = (states) => arr(decisions).filter((d) => states.includes(d.state)).map((d) => quoted(d.title)), gone = of(["out"]), waits = of(["ask", "check"]);
  return ["Its withdrawal is dropped, so Put it back can't undo it any more.",
    ...(gone.length ? [`${wordList(gone)} ${gone.length === 1 ? "stays" : "stay"} out of force.`] : []),
    ...(waits.length ? [`${wordList(waits)} ${waits.length === 1 ? "stays" : "stay"} in force, and nobody is asked about ${waits.length === 1 ? "it" : "them"} again.`] : [])];
}

// The branches and pull requests the spec's card names, which nothing here touches: "branch feat/gifts and pull request
// #41", "" for none.
export function keptWords(card) {
  const uniq = (xs) => [...new Set(xs.map((x) => String(x ?? "").trim()).filter(Boolean))];
  const rows = arr(card?.rows);
  const branches = uniq([card?.branch, ...rows.map((r) => r.branch)]);
  const prs = uniq([card?.pr, ...rows.map((r) => r.pr)].map((v) => /(?:\/pull\/|^#?)(\d+)\s*$/.exec(String(v ?? "").trim())?.[1]));
  return wordList([
    ...(branches.length ? [`${branches.length === 1 ? "branch" : "branches"} ${wordList(branches)}`] : []),
    ...(prs.length ? [`pull request${prs.length === 1 ? "" : "s"} ${wordList(prs.map((n) => `#${n}`))}`] : []),
  ]);
}

// --- The agents building it ---

const isLive = (x) => (x?.state ?? "live") === "live";
// The live terminals started under t (hc's parent), and under those, from `hc ls --all`'s terminals: an ended one in
// between still counts as the way down.
export function helpersOf(list, t) {
  const under = new Set([String(t)]), out = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const x of arr(list)) {
      const a = String(x?.address ?? "");
      if (!a || under.has(a) || !under.has(String(x.parent ?? ""))) continue;
      under.add(a); grew = true;
      if (isLive(x)) out.push(a);
    }
  }
  return out;
}

// Withdrawing waits while nobody can say who builds it: hc not answering is never "nobody". agents: [{ terminal, unknown }].
export function cantTell(agents) {
  const dark = arr(agents).filter((a) => a.unknown);
  if (!dark.length) return null;
  return { ok: false, error: "unknown", message: `Herdr can't tell whether an agent in ${wordList(dark.map((a) => a.terminal))} is building this. Nothing was changed; try again.` };
}
// The same for a card that can't be read and may be the spec's own: it may name an agent.
export const cantReadCards = (names) => ({ ok: false, error: "unknown", message: `${upFirst(wordList(names))} can't be read, so Herdr can't tell whether an agent is building this. Nothing was changed; try again once ${names.length > 1 ? "they" : "it"} can be read.` });
const nameOf = (b) => `${b.name} ${b.terminal}`;
const helperWords = (n) => (n === 1 ? "its helper" : `its ${n} helpers`);
export const cardWords = (k) => `${[k.id, k.title].filter(Boolean).join(" ")}${k.workspace ? ` in ${k.workspace}` : ""}`;
// The agents running on it that nobody agreed to close: named: the terminals the person saw. null when all were seen.
export function unseen(builders, named) {
  const fresh = arr(builders).filter((b) => !named.has(low(b.terminal)));
  if (!fresh.length) return null;
  const one = fresh.length === 1;
  return { ok: false, error: "building", builders: fresh,
    message: `${wordList(fresh.map(nameOf))} ${one ? "is" : "are"} building this now. Nothing was changed: withdrawing closes ${one ? "it" : "them"} first, so look again.` };
}
// "claude t12 and its 2 helpers. It's also working on ACM-31 Order emails", for the plan as text.
export const closeWords = (b) => `${nameOf(b)}${b.helpers ? ` and ${helperWords(b.helpers)}` : ""}${b.cards.length ? `. It's also working on ${wordList(b.cards.map(cardWords))}` : ""}`;

// One that didn't close. closed: the terminals that did, before it; r: { itself: true (it's still there) | null (hc can't
// say), helpers: [its helpers still there] }.
export function notClosed(terminal, r, closed = []) {
  const did = [...closed, ...(r.itself === false ? [terminal] : [])];
  const left = r.itself === false ? r.helpers : [terminal];
  const what = r.itself === null ? `Herdr can't tell whether ${terminal} closed`
    : r.itself === false ? `${left.length === 1 ? `${terminal}'s helper` : `${terminal}'s helpers`} ${wordList(left)} didn't close` : `${terminal} didn't close`;
  return { ok: false, error: "open", closed: did, open: left,
    message: `${did.length ? `${wordList(did)} closed, but ` : ""}${what}, so ${did.length ? "the spec is unchanged" : "nothing was changed"}. ${r.itself === null ? "Try again" : `Close ${left.length === 1 ? (did.length ? left[0] : "it") : "them"} yourself, or try again`}.` };
}
// A refusal after agents were closed says so first: "nothing was changed" is about the spec by then.
export const afterClosing = (message, closed) => (closed.length ? `${wordList(closed)} closed. ${message.replace(/Nothing was changed/g, "The spec is unchanged").replace(/nothing was changed/g, "the spec is unchanged")}` : message);

// --- Its card ---

export const goneLine = (title) => `The spec ${quoted(title)} was withdrawn, so this card can't be built. Put it back in Specs to build it.`;
export const backLine = (title) => `The spec ${quoted(title)} was put back: this card can be built again.`;
// Where the card's file went: "Trash" (the system's own; bin: its name here), or the folder used where that didn't take it
// (there's no command for it, or it failed).
export const trashedWords = (id, where, bin = "Trash") => (where === "Trash" ? `${id} is in the ${bin}.` : `It couldn't go to the ${bin}, so ${id} went to ${where}.`);

// --- An agent reads the code ---
// A decision nothing else rests on, of a spec whose build was started, stays in force until an agent has read the code and
// the person has answered. One agent reads for all of them. What it says is a recommendation, kept beside the decision in the
// withdrawal's record; only the person's Keep or Take out changes anything.

// The start may take this long before it counts as failed; an agent that has stopped working for this long, without an
// answer, counts as ended (its first moments, and a turn that goes on by itself, don't).
export const CHECK_START_MS = 120000, CHECK_QUIET_MS = 60000;

// How far one decision's check is. check: { at, run, terminal, say, failed } as the record keeps it; agent: what hc says of its
// terminal now, { unknown, live, shell, status, statusMs }, or null when it wasn't asked.
// "starting", "checking", "answered", "ended" (gone, or quiet, without an answer), "failed" (it couldn't be started).
export function checkPhase(check, agent, now = Date.now()) {
  if (check?.say) return "answered";
  if (!check || check.failed) return "failed";
  const at = Date.parse(check.at ?? "") || 0;
  if (!check.terminal) return now - at < CHECK_START_MS ? "starting" : "failed";
  if (!agent || agent.unknown) return "checking"; // hc not answering is never "ended"
  if (agent.shell && now - at < CHECK_QUIET_MS) return "checking"; // the launcher's shell, before the agent runs
  if (!agent.live) return "ended";
  const quiet = ["done", "idle"].includes(low(agent.status)) && now - Math.max(at, Number(agent.statusMs) || 0) >= CHECK_QUIET_MS;
  return quiet ? "ended" : "checking";
}
// Whether a decision left by a withdrawal waits for the person: one that couldn't be changed, or one whose check is over.
export const waitsFor = (state, phase) => state === "ask" || (state === "check" && ["answered", "ended", "failed"].includes(phase));

// Text an agent wrote, as one line of plain text: no line breaks or control characters, at most n characters.
export function plainLine(s, n) {
  const x = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
  return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x;
}
const STOP = "Nothing was recorded. Stop here: there is nothing more to do.";
// The agent's answer to one decision, taken or refused. row: the record's { id, title, state, check }; status: the decision's
// now; from: { terminal, created } it was run in. { ok, answer: { say, why, files, none } } or { ok: false, error, message }.
export function takeAnswer({ id, row, status, run, from, say, why, files, none }) {
  const no = (error, message) => ({ ok: false, error, message });
  if (!row) return no("decision", `${id} isn't a decision anyone checks for this spec. ${STOP}`);
  const c = row.check, title = quoted(row.title);
  if (row.state !== "check" || status !== "accepted") return no("over", `${title} has its answer already. ${STOP}`);
  if (!c?.run || c.run !== run) return no("stale", `This check of ${title} was stopped or started again since. ${STOP}`);
  if (!from.terminal) return no("terminal", `Only the agent Herdr started for this check records its answer, from its own Herdr terminal. ${STOP}`);
  if (!c.terminal) return no("early", `Herdr is still writing down which terminal this check runs in. Run this again in a few seconds.`);
  if (low(c.terminal) !== low(from.terminal) || (c.created != null && from.created != null && c.created !== from.created)) return no("terminal", `This check runs in ${c.terminal}, not here. ${STOP}`);
  if (c.say) return no("answered", `You recorded an answer for ${title} already; it waits for the person. ${STOP}`);
  if (!["keep", "out"].includes(say)) return no("say", "Say keep or out.");
  const sentence = plainLine(why, 400);
  if (!sentence) return no("why", 'Say why in one sentence: --why "…".');
  const seen = [...new Set(arr(files).map((f) => plainLine(f, 300)).filter(Boolean))].slice(0, 20), looked = plainLine(none, 400);
  if (!seen.length && !looked) return no("files", `Name each file that shows it (--file <path>, more than once), or say you found none and where you looked (--none "…").`);
  return { ok: true, answer: { say, why: sentence, files: seen, ...(seen.length ? {} : { none: looked }) } };
}

// --- Deleting it ---
// A deleted spec's folder is in the Trash. Its answers and what was told about it share their files with every other spec's
// and decision's, so nothing is taken out of those: one line at the end, { spec, deleted: true, at }, and every line of
// that spec before it no longer counts. The same line keeps its id: herdr-ws-spec spec new never gives it out again, so a
// card that still names it (one taken back out of the Trash) is never another spec's.

const isGone = (l) => Boolean(l && l.deleted === true && low(l.spec));
// The lines that still count. keep(line): one of a deleted spec's that does all the same.
export function liveLines(lines, keep = () => false) {
  const gone = new Set(), out = [];
  for (const l of [...arr(lines)].reverse()) {
    if (isGone(l)) { gone.add(low(l.spec)); continue; }
    // A decision's line has its own id (a spec's told line has the spec's there).
    const its = l && low(l.spec) && (!low(l.id) || low(l.id) === low(l.spec)) && gone.has(low(l.spec));
    if (!its || keep(l)) out.push(l);
  }
  return out.reverse();
}
// The deleted specs' ids (lower case) and when: Map(id -> at).
export const deletedSpecs = (lines) => new Map(arr(lines).filter(isGone).map((l) => [low(l.spec), String(l.at ?? "")]));

// Why a spec can't be deleted, or null. sp: { id, status, repo, error }.
export function deleteRefusal(sp) {
  const no = (error, message, more = {}) => ({ ok: false, error, message, ...more });
  if (sp.repo) return no("repo", `${sp.id} is kept in ${sp.repo}: remove it there, on a branch with a pull request.`, { repo: sp.repo });
  if (sp.error) return no("unreadable", `${sp.id} can't be read: ${sp.error}`);
  if (sp.status === "accepted") return no("status", `${sp.id} is accepted: withdraw it first (Withdraw… in Specs).`, { status: sp.status });
  if (sp.status !== "declined") return no("status", `${sp.id} is ${sp.status === "shaping" ? "being shaped" : sp.status}: decline it first.`, { status: sp.status });
  return null;
}
export const deletedCardLine = (title) => `The spec ${quoted(title)} was deleted, so this card can't be built.`;
