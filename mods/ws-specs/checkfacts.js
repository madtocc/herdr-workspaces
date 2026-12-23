// A withdrawn spec's decisions that stay in force until the person answers, in Specs' words: the strip on the spec's page and
// on the decision's (one record, so the two can't disagree), the lists' words, and the task of the agent that reads the
// code. What each waits for comes from herdr-ws-spec (spec list's withdrawn.decisions, list's settle: withdrawfacts.js
// checkPhase). No imports, so `node` can test it.

const arr = (v) => (Array.isArray(v) ? v : []);
const quoted = (s) => `“${s}”`;
const words = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const ended = (s) => String(s ?? "").trim().replace(/[.\s]+$/, "");
// A sentence that follows "keeping it: " starts small, unless its first word is a name or an acronym.
const lowerFirst = (s) => (/^(The|A|An|It|Its|Nothing|No|Only|Two|Three|Several|Every|There|This|One|All|Both|I)\b/.test(s) && !/^I\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

// What the agent said, cut to fit (short) and whole (full, the tooltip; null when nothing was cut).
const WHY = 180, FILES = 3;
export function saidWords(c) {
  const who = c.agent ?? "The agent", lead = `${who} recommends ${c.say === "out" ? "taking it out" : "keeping it"}`;
  const why = lowerFirst(ended(c.why)), files = arr(c.files), none = ended(c.none);
  const seen = (xs, more) => (xs.length ? ` Seen in ${words([...xs, ...(more ? [`${more} more`] : [])])}.` : none ? ` It found no file that shows it. Where it looked: ${none}.` : "");
  const full = `${lead}: ${why}.${seen(files, 0)}`;
  const few = files.length > FILES + 1 ? files.slice(0, FILES) : files;
  const short = `${lead}: ${ended(cut(why, WHY))}${why.length > WHY ? "" : "."}${files.length ? seen(few.map((f) => cut(f, 60)), files.length - few.length) : none ? ` It found no file that shows it. Where it looked: ${cut(none, 90)}${none.length > 90 ? "" : "."}` : ""}`;
  return { short, full: short === full ? null : full };
}

// The strip of one decision: { key, tone, title, body, full, buttons: [{ act, id, text, arg, solid, tip }] }, or null when
// nothing is asked. d: { id, title, state, waits, check }. The buttons keep their places: only which is filled follows
// what the agent recommends.
export function settleStrip(d) {
  if (!d || (d.state !== "ask" && d.state !== "check")) return null;
  const title = quoted(d.title ?? d.id), c = d.check ?? {};
  const b = (act, id, text, o = {}) => ({ act, id: `${id}-${d.id}`, text, arg: { decision: d.id, ...(c.terminal ? { terminal: c.terminal } : {}), ...(o.answer ? { answer: o.answer } : {}) }, solid: Boolean(o.solid), ...(o.tip ? { tip: o.tip } : {}) });
  const keep = (solid, text = "Keep it") => b("settle", "keep", text, { answer: "keep", solid });
  // Taking it out puts the one it had replaced in force again: said before the press, in the strip and on the button.
  const older = d.older ? quoted(d.older.title ?? d.older.id) : null, back = older ? ` Taking it out puts ${older} in force again.` : "";
  const out = (solid) => b("settle", "out", "Take out", { answer: "out", solid, tip: `Declined: no agent follows it any more${older ? `, and ${older} is in force again` : ""}. It stays if another spec or card rests on it by now` });
  const go = () => b("go-check", "go-check", `Go to ${c.agent ?? "the agent"}`);
  const again = b("check-again", "check-again", "Check again", { solid: true, tip: "Starts an agent that reads the code again" });
  const strip = (key, body, buttons, o = {}) => ({ key: `ask-${d.id}`, phase: key, tone: "accent", title: o.title, body, full: o.full ?? null, buttons });
  if (d.state === "ask") return strip("ask", `It couldn't be changed when the spec was withdrawn, so it's still in force.${back}`, [keep(true), out(false)], { title: `Keep ${title}?` });
  if (c.phase === "answered") {
    const w = saidWords(c), takes = c.say === "out";
    return strip("answered", `${w.short}${back}`, [keep(!takes), out(takes)], { title: takes ? `Take out ${title}?` : `Keep ${title}?`, full: w.full ? `${w.full}${back}` : null });
  }
  if (c.phase === "ended") return strip("ended", `${title} stays in force. Check again, or keep it.`, [...(c.open ? [go()] : []), again, keep(false)], { title: "The agent ended without an answer" });
  if (c.phase === "failed") return strip("failed", `${title} stays in force.${c.failed ? ` ${ended(c.failed)}.` : ""}`, [again, keep(false)], { title: "No agent could be started to read the code" });
  return strip("checking", "It reads the code the decision covers. The decision stays in force until you answer.", [...(c.terminal ? [go()] : []), keep(false, "Keep it, stop checking")], { title: `An agent is checking whether ${title} can go` });
}

// A decision's line in the lists, short enough for the narrow column: "claude says keep it". null when nothing is asked.
export function settleMeta(d) {
  if (!d || (d.state !== "ask" && d.state !== "check")) return null;
  const c = d.check ?? {};
  if (d.state === "ask") return "Keep it or take it out";
  if (c.phase === "answered") return `${c.agent ?? "Agent"} says ${c.say === "out" ? "take it out" : "keep it"}`;
  return c.phase === "ended" ? "Agent gave no answer" : c.phase === "failed" ? "No agent started" : "An agent checks it";
}
// In the withdrawn spec's own list.
export const broughtWords = (d) => (d.waits ? "In force, waiting for you" : d.state === "check" ? "In force, being checked" : "In force");

// What these depend on, for the guard after a late change.
export const settleSig = (d) => (d ? [d.id, d.state, d.waits, d.check?.phase ?? null, d.check?.say ?? null, Boolean(d.check?.terminal), Boolean(d.check?.open), d.older?.id ?? null].join(":") : "");

// The task of the agent that reads the code. p: spec code-check --begin's answer; slices: its slices, each with where (its
// branch, in words); repos: [{ name, path, base }]; ws: the workspace's id.
export function checkTask({ workspace, wsName, p, slices = [], repos = [] }) {
  const n = p.decisions.length, one = n === 1, ws = `--workspace ${workspace}`;
  const L = [
    `The person withdrew the spec ${p.id} (“${p.title}”) of ${wsName}: it won't be built further. ${one ? "One decision it brought is" : `${n} decisions it brought are`} still in force, because its build had started, so code may follow ${one ? "it" : "them"}. Read the code and say, for ${one ? "it" : "each"}, whether it should stay or can be taken out. The person decides; you recommend.`,
    "",
    "You only read. Change no file, decision, spec, card, status, branch or pull request, check out nothing, and start no other agent.",
    "",
    one ? "The decision:" : "The decisions:",
    ...p.decisions.map((d) => `- ${d.id} ${d.title}${d.file ? ` (${d.file})` : ""}. ${arr(d.covers).length ? `It covers: ${d.covers.join(", ")}` : "It says no paths it covers: look for what it is about"}.`),
    "",
    `The spec: ${p.file}. Its slices, and where their code is:`,
    ...slices.map((s) => `- ${s.id} ${s.what ?? ""}${s.repo ? ` (${s.repo})` : ""}: ${[s.status ? `in ${s.status} on the board` : "not on the board", s.where].filter(Boolean).join("; ")}.`),
    ...(p.branch || p.pr ? [`- The whole spec: ${[p.branch ? `branch ${p.branch}` : "", p.pr ? `pull request ${p.pr}` : ""].filter(Boolean).join(", ")}.`] : []),
    "",
    "Where to look:",
    ...repos.map((r) => `- ${r.name}: ${r.path}${r.base ? `. Its default branch is ${r.base}: read it there (git show ${r.base}:<path>, git grep <word> ${r.base}), whatever the folder has checked out` : ""}.`),
    "- The branches above, the same way (git diff <default branch>...<branch>). Code on a branch that never merged counts only if it may still merge: say which it is.",
    "",
    "Keep: code that stays follows the decision, or would go wrong if agents stopped following it. Take out: nothing follows it, or only this spec's unfinished work does.",
    "",
    `Answer with one command${one ? "" : " per decision"}, from this terminal, then stop:`,
    ...p.decisions.map((d) => `  herdr-ws-spec spec found ${p.id} ${d.id} keep|out --run ${p.run} --why "<one sentence>" --file <path> --file <path> ${ws}`),
    "Name every file that shows it, by its path in its repo. If no file does, give --none \"<where you looked>\" instead of --file. The person reads your sentence as it is: plain words, no markup.",
    "If the command says the check was stopped, or is answered already, stop.",
  ];
  return L.join("\n");
}
