// What a person typed, out of a first message that the Mac wrapped in words of its own (specTask() in pickfacts.js, handoffPrompt() and
// secondOpinionPrompt() in ws-agents' menufacts.js). A chat, a
// conversation's title and an unread message show that alone. No imports: the phone's worker and the process that reads
// conversations use it.
//
// The frame, and only of a whole message, from its very start to its very end:
//   Shape this feature into a spec with the spec skill, for <workspace>. What the person wants, in their words:
//   an empty line, every line of the idea behind "> ", then the Mac's paragraphs, a line each with an empty one between:
//   "Documents:" if there are any, "Where:" and "Start it with", which ends in the last sentence
// A hand-off and a second opinion have frames of their own, further down. Where nothing was typed, the sentence that the Mac put there is shown.
// Anything else stays as it is, also such a task with words of a person's behind it: the agent got those too. Older
// conversations keep the words they got: a sentence of specTask() that changes gets a second frame here, and the old one
// stays.

const HEAD = "Shape this feature into a spec with the spec skill, for ";
const WANTS = ". What the person wants, in their words:";
const DOCUMENTS = "Documents: ", REPO = "Where: the repo ", OUT = "Where: out of the repos, ", START = "Start it with `herdr-ws-spec spec new ";
const DONE = "` and stop: I accept it in Specs."; // how specTask() ends
const OPEN = / \(in [~/](?:(?!\)\. ).)*$/; // the bracket of the documents' folder, which "). " closes
const NAMED = [". You are in a worktree of it made for this, ", ", in the worktree of the spec's own branch "]; // behind a repo's name
const QUOTE = "Quote them word for word where a criterion rests on them."; // how the paragraph of documents ends
const blank = (line) => line === "" || line === "\r";

// Of a whole message: what was typed, or null when the Mac didn't wrap it.
export function typedIn(text) {
  if (typeof text !== "string") return null;
  return ideaIn(text) ?? handedIn(text) ?? secondIn(text);
}
function ideaIn(text) {
  if (!text.startsWith(HEAD) || !text.trimEnd().endsWith(DONE)) return null;
  const lines = text.split("\n");
  if (!lines[0].replace(/\r$/, "").endsWith(WANTS) || lines.length < 5 || !blank(lines[1])) return null;
  let end = 2;
  while (lines[end]?.startsWith(">")) end++;
  if (end === 2 || !blank(lines[end] ?? null)) return null;
  // Nothing but the Mac's own paragraphs behind the idea: a person's words among them are words the agent got.
  const rest = lines.slice(end + 1).join("\n").replace(/\r/g, "").trimEnd().split("\n\n");
  if (rest[0].startsWith(DOCUMENTS)) rest.shift();
  if (rest.length !== 2 || rest.some((p) => p.includes("\n")) || !(rest[0].startsWith(REPO) || rest[0].startsWith(OUT)) || !rest[1].startsWith(START)) return null;
  return lines.slice(2, end).map((l) => l.replace(/^> ?/, "")).join("\n").replace(/\r$/, "");
}

// A hand-off: this line, a line for the first agent, up to three for where to read it, an empty one, then what was typed to the end.
const HANDED = "Context from another agent in Herdr:", AGENT = "- Agent: ";
const READS = ["- Live terminal: run `hc read ", "- Transcript: ", "- Working folder: "];
function handedIn(text) {
  const lines = text.split("\n"), line = (i) => lines[i]?.replace(/\r$/, "");
  if (line(0) !== HANDED || !line(1)?.startsWith(AGENT)) return null;
  let i = 2;
  for (const l of READS) if (line(i)?.startsWith(l)) i++;
  return line(i) === "" && i + 1 < lines.length ? lines.slice(i + 1).join("\n").trimEnd() || null : null;
}
// A second opinion: these words, the same lines about the first agent, what to look at, and from CHALLENGE on the Mac's own again. The last
// of these counts: what was typed may hold a whole such message. Words behind the Mac's last sentence are words the agent got.
const SECOND = "You're giving a second opinion on another agent's work in Herdr.", REVIEW = "The agent to review:", SCREEN = "- Its recent context: run `hc read ";
const CHECK = "What to double-check:", CHALLENGE = "\n\nChallenge its assumptions. ", REPORT = "When you're done, send your opinion straight back to it, once, ", STOP = "Then stop: don't wait for an answer.";
function secondIn(text) {
  if (!text.startsWith(`${SECOND} `)) return null;
  const t = text.replace(/\r\n/g, "\n").trimEnd(), lines = t.split("\n"), end = t.lastIndexOf(CHALLENGE);
  if (end < 0 || lines[1] !== "" || lines[2] !== REVIEW || !lines[3]?.startsWith(AGENT)) return null;
  let i = 4;
  for (const l of [SCREEN, ...READS.slice(1)]) if (lines[i]?.startsWith(l)) i++;
  const from = lines.slice(0, i + 1).join("\n").length + 1, [, report, ...more] = t.slice(end + 2).split("\n\n");
  if (lines[i] !== "" || from > end || more.length || (report !== undefined && !(report.startsWith(REPORT) && report.endsWith(`\n${STOP}`)))) return null;
  const asked = t.slice(from, end); // the Mac's one sentence stands on the line itself, what was typed below it
  return asked.startsWith(`${CHECK}\n`) ? asked.slice(CHECK.length + 1) : asked.startsWith(`${CHECK} `) && !asked.includes("\n") ? asked : null;
}

// Whether the Mac's "Where:" paragraph may begin here, in words that were put on one line. It's taken for the Mac's only
// when it goes on as the Mac's does, as far as the line goes: the idea may say "Where: the repo" itself. "sure": the line
// shows it. "cut": the line ends inside it, so it can't be told from the idea's own words. out: the paragraph of a
// workspace that keeps its specs out of its repos, which names that workspace as the first sentence does.
function whereAt(t, cut, out) {
  if (t.startsWith(out)) return "sure";
  if (cut && t.length > 5 && (out.startsWith(t) || REPO.startsWith(t))) return "cut";
  if (!t.startsWith(REPO)) return null;
  const rest = t.slice(REPO.length); // the repo's name, and what's said behind it
  if (NAMED.some((n) => rest.includes(n))) return "sure";
  return cut && (!rest.includes(" ") || NAMED.some((n) => goesOn(rest, n))) ? "cut" : null; // inside the name, or behind it
}
// Whether a cut line goes on behind a repo's name as the Mac's does: the name, which is one word as a rule, and the Mac's
// words as far as they go. A name of several words counts only with enough of them that nobody would have written it.
function goesOn(rest, named) {
  const at = rest.indexOf(named.slice(0, 2));
  if (at >= 0 && !rest.slice(0, at).includes(" ") && named.startsWith(rest.slice(at))) return true;
  for (let n = named.length; n >= 12; n--) if (rest.endsWith(named.slice(0, n))) return true;
  return false;
}
// The same for "Documents:", when no "Where:" stands behind it. The names of documents, then the Mac's folder of them,
// which no title may show, then a sentence of the Mac's.
function documentsAt(t, cut) {
  if (cut && t.length > 5 && DOCUMENTS.startsWith(t)) return "cut";
  if (!t.startsWith(DOCUMENTS)) return null;
  const rest = t.slice(DOCUMENTS.length);
  if (/ \(in [~/]/.test(rest) || rest.includes(`. ${QUOTE.slice(0, 20)}`)) return "sure";
  return cut && (!rest.includes(" ") || /^[^,]*\.[A-Za-z0-9]{1,8}(?=, | \(|\.|$)/.test(rest)) ? "cut" : null;
}
// The last place where one of the Mac's paragraphs may begin: { at, how }, at -1 when none does. word: its first letters,
// so that one whose first word was cut is found too.
function lastOf(body, word, is) {
  for (let at = body.lastIndexOf(` ${word}`); at >= 0; at = at ? body.lastIndexOf(` ${word}`, at - 1) : -1) {
    const how = is(body.slice(at + 1));
    if (how && !(how === "cut" && OPEN.test(body.slice(0, at)))) return { at, how }; // a guess inside the folder's name is none
  }
  return { at: -1, how: null };
}

// Of the same words put on one line, and maybe cut with "…", as History keeps a first message and a title. The idea ends where
// the Mac's next paragraph begins: that one names the worktree's folder and branch. Null as above.
// Of the other two nothing typed is ever in such a line: the first agent, its conversation's file and its folder stand in front and fill it. A
// line that isn't cut doesn't say where the folder's name ends. So it's the Mac's first words alone, never a path.
export function typedLine(line) {
  if (typeof line !== "string") return null;
  const s = line.replace(/\s+/g, " ").trim();
  if (s.startsWith(`${HANDED} ${AGENT}`)) return `${HANDED.slice(0, -1)}…`;
  if (s.startsWith(`${SECOND} You only read: `)) return `${SECOND.slice(0, -1)}…`;
  const at = s.indexOf(`${WANTS} >`);
  if (!s.startsWith(HEAD) || at < 0) return null;
  const cut = s.endsWith("…"), body = s.slice(at + WANTS.length, cut ? -1 : undefined).trimEnd();
  const out = `${OUT}in ${s.slice(HEAD.length, at)}'s own specs folder`;
  let end = lastOf(body, "Where", (t) => whereAt(t, cut, out));
  if (end.at < 0) end = lastOf(body, "Docum", (t) => documentsAt(t, cut));
  else {
    const docs = body.lastIndexOf(` ${DOCUMENTS}`, end.at); // in front of "Where:", where a task has documents
    if (docs >= 0 && body.slice(0, end.at).endsWith(QUOTE)) end = { at: docs, how: "sure" }; // all of that paragraph stands there
  }
  const idea = (end.at < 0 ? body : body.slice(0, end.at)).replace(/(^| )>(?= |$)/g, "$1").replace(/ +/g, " ").trim();
  // "…" wherever words may be missing: the line was cut in the idea, or nobody can tell whether it was.
  return cut && end.how !== "sure" ? `${idea}…` : idea;
}
