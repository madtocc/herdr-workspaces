// Settings > Skills' rules (ws-settings), with no imports so node can test them: reading
// herdr-ws-skills' answer, the page's sections and its one solid button, and every word it says.
// The words follow the brief: a skill is one an agent "can use" or "can't see"; agent folders and
// links never show as words in a row, and a path shows only in an opened skill ("Lives in …").

// The agents' names when the answer doesn't carry them (CONTRACT.md's ids).
export const AGENT_NAMES = { claude: "Claude", codex: "Codex", pi: "Pi", agy: "Antigravity", opencode: "OpenCode", grok: "Grok" };

export const INTRO = "Which agents can use each skill. A shared skill lives in one folder, and every agent reads it from there.";
export const RUNNING = "Agents already running pick them up when they start again.";
export const RUNNING_ONE = "Agents already running pick it up when they start again.";
// Gap rows shown before "Show N more".
export const FIRST_GAPS = 7;
// Undo and the buttons that slide under the pointer after a press ignore presses this long (AGENTS.md).
export const SETTLE = 500;

// herdr-ws-skills' answer: one JSON object on stdout, exit 0 (ok) or 1 (ok: false, error). Anything
// else (no JSON, not installed) is an error in one sentence.
export function parseSkillsAnswer(r) {
  if (!r) return { error: "herdr-ws-skills didn't answer." };
  if (r.code === 127) return { error: "herdr-ws-skills isn't installed: copy the package's ws-switcher folder again.", code: 127 };
  const line = String(r.stdout ?? "").trim().split("\n").filter(Boolean).pop();
  let v = null;
  try { v = line ? JSON.parse(line) : null; } catch { v = null; }
  if (v && typeof v === "object") {
    if (v.ok === false) return { error: String(v.error || "herdr-ws-skills failed."), value: v, code: r.code };
    if (r.code === 0) return { value: v };
  }
  const words = String(r.stderr || r.stdout || "").trim().split("\n")[0].replace(/^herdr-ws-skills:\s*/, "");
  if (r.code === 0) return { error: "herdr-ws-skills' answer wasn't JSON." };
  return { error: words || `herdr-ws-skills failed (exit ${r.code}).`, code: r.code };
}

// "Claude", "Claude and Codex", "Claude, Codex and Grok".
export function namesList(names) {
  const n = names.filter(Boolean);
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

// macOS's /tmp and /var are links into /private: the CLI prints real paths (/private/tmp/…) while
// home() can say /tmp/… (a test home, the sandbox's). Both read as the same place here.
export const norm = (p) => String(p ?? "").replace(/^\/private(?=\/(tmp|var)\/)/, "");

// home: home() as a string, or a list of the forms it can take (home() and its real path: the CLI
// prints paths under the real path of HOME).
const homesOf = (home) => [...new Set((Array.isArray(home) ? home : [home]).filter(Boolean).map(norm))];

export function tilde(path, home) {
  const p = norm(path);
  for (const h of homesOf(home)) if (p === h || p.startsWith(`${h}/`)) return `~${p.slice(h.length)}`;
  return p;
}

// A sentence from the CLI (a message, an error) with home's paths said as ~/… (it may name a
// path; the page never shows the long form).
export function tildeAll(text, home) {
  let out = String(text ?? "");
  // Longest first, so a home inside another form isn't cut halfway.
  for (const h of homesOf(home).sort((a, b) => b.length - a.length)) {
    const esc = h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(/private)?${esc}(?=/|\\b|$)`, "g"), "~");
  }
  return out;
}

const lastPart = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop();

// The shown agents, in the answer's order: [{ id, name }].
export function agentsOf(list) {
  return (Array.isArray(list?.agents) ? list.agents : []).filter((a) => a && a.id).map((a) => ({ id: a.id, name: a.name || AGENT_NAMES[a.id] || a.id }));
}
const nameOf = (list, id) => agentsOf(list).find((a) => a.id === id)?.name ?? AGENT_NAMES[id] ?? id;

// A grid column's width (px) for an agent's name in the 11.5px header: wide enough for the name.
export function colWidth(name) {
  return Math.max(26, Math.round(String(name ?? "").length * 6.6 + 6));
}

// A grid cell: "yes" (a green dot), "no" (an amber dash), "off" (the word). Anything else is "no".
export function cellOf(skill, id) {
  const v = skill?.reach?.[id];
  return v === "yes" || v === "off" ? v : "no";
}
export function cellTip(name, cell) {
  return cell === "yes" ? `${name} can use it` : cell === "off" ? `${name} has it turned off` : `${name} can't see it`;
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const matches = (s, q) => !q || String(s.name).toLowerCase().includes(q) || String(s.description ?? "").toLowerCase().includes(q);

// The This Mac scope's sections: gaps first, then (drawn by the page) the problems, every agent,
// kept for Claude only, and the plugin and built-in ones (read-only). Each sorted by name.
export function sectionsOf(list) {
  const skills = Array.isArray(list?.skills) ? list.skills : [];
  const out = { gaps: [], every: [], claudeOnly: [], readOnly: [] };
  for (const s of skills) {
    if (!s || !s.name) continue;
    if (s.readOnly) out.readOnly.push(s);
    else if (s.claudeOnly) out.claudeOnly.push(s);
    else if (s.gap) out.gaps.push(s);
    else out.every.push(s);
  }
  for (const k of Object.keys(out)) out[k].sort(byName);
  return out;
}

// Search: every section at once, by name or description, in the sections' order. { rows, of }.
export function searched(list, query) {
  const q = String(query ?? "").trim().toLowerCase();
  const s = sectionsOf(list);
  const all = [...s.gaps, ...s.every, ...s.claudeOnly, ...s.readOnly];
  return { rows: all.filter((x) => matches(x, q)), of: all.length, q: String(query ?? "").trim() };
}
export function searchFoot(found, of, q) {
  return `${found} of ${of} skill${of === 1 ? "" : "s"} match “${q}”.`;
}

// The gap rows shown: the first FIRST_GAPS unless shown all, and always the opened one.
export function shownGaps(gaps, { all = false, open = null } = {}) {
  if (all || gaps.length <= FIRST_GAPS) return { rows: gaps, more: 0 };
  const rows = gaps.slice(0, FIRST_GAPS);
  const extra = open ? gaps.find((g) => g.name === open && !rows.includes(g)) : null;
  if (extra) rows.push(extra);
  return { rows, more: gaps.length - rows.length };
}

// How a gap reads in the line under the headline: "only Claude can use" when fewer agents have
// it than lack it, else "<those who lack it> can't see".
function gapKind(list, s) {
  const ids = agentsOf(list).map((a) => a.id);
  const yes = ids.filter((id) => cellOf(s, id) !== "no"), no = ids.filter((id) => cellOf(s, id) === "no");
  const names = (xs) => namesList(xs.map((id) => nameOf(list, id)));
  return yes.length > 0 && yes.length < no.length ? `only ${names(yes)} can use` : `${names(no)} can't see`;
}

// The headline: how many skills don't reach every agent, and what kind of gap (the three most
// common, then "N others").
export function headline(list) {
  const { gaps } = sectionsOf(list);
  const n = agentsOf(list).length;
  if (!gaps.length) return { text: everyLine(n), sub: "", ok: true };
  const counts = new Map();
  for (const s of gaps) { const k = gapKind(list, s); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const kinds = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const parts = kinds.slice(0, 3).map(([k, c]) => `${c} ${k}`);
  const rest = kinds.slice(3).reduce((a, [, c]) => a + c, 0);
  if (rest) parts.push(`${rest} other${rest === 1 ? "" : "s"}`);
  return {
    text: gaps.length === 1 ? "1 skill doesn't reach every agent" : `${gaps.length} skills don't reach every agent`,
    sub: `${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()),
    ok: false,
  };
}

// "Every skill reaches all 6 agents" (both, or the one agent by name).
export function everyLine(n, only = "") {
  return n === 1 && only ? `Every skill reaches ${only}` : n === 2 ? "Every skill reaches both agents" : n <= 1 ? "Every skill reaches the agent shown" : `Every skill reaches all ${n} agents`;
}

export function scanningLine(n) {
  return n > 1 ? `Looking through ${n} agents' skill folders…` : "Looking through the agents' skill folders…";
}

export const shareAllLabel = (n) => `Share ${n} with every agent`;

// The folder group an agent reads a skill through, in words ("they read …").
function groupWords(via, count) {
  const own = count === 1 ? "its own skills folder" : "their own skills folders";
  return via === "claude" ? "Claude's skills folder" : via === "shared" ? "the shared folder" : via === "own" ? own
    : via === "plugin" ? "a plugin" : via === "builtin" ? "what's built in" : "a skills folder";
}

// An opened skill's reasons, per agent, grouped as the mock does: [{ bold, rest }].
// "Claude, OpenCode and Grok can use it:" "they read Claude's skills folder."
// "Codex, Pi and Antigravity can't see it:" "they read the shared folder, and it isn't there."
// "Codex has it turned off." (Share leaves that as it is.)
export function reasons(list, s) {
  const ids = agentsOf(list).map((a) => a.id);
  const groups = [];
  const add = (kind, via, id) => {
    let g = groups.find((x) => x.kind === kind && x.via === via);
    if (!g) groups.push((g = { kind, via, ids: [] }));
    g.ids.push(id);
  };
  for (const id of ids) {
    const cell = cellOf(s, id);
    add(cell, cell === "off" ? "" : s?.via?.[id] ?? "", id);
  }
  const order = { yes: 0, no: 1, off: 2 };
  groups.sort((a, b) => order[a.kind] - order[b.kind]);
  return groups.map((g) => {
    const names = namesList(g.ids.map((id) => nameOf(list, id)));
    const one = g.ids.length === 1;
    const reads = one ? "it reads" : "they read";
    if (g.kind === "off") return { bold: `${names} ${one ? "has" : "have"} it turned off.`, rest: "Sharing leaves that as it is." };
    if (g.kind === "yes") {
      if (g.via === "plugin") return { bold: `${names} can use it:`, rest: "it comes with a plugin." };
      if (g.via === "builtin") return { bold: `${names} can use it:`, rest: "it's built in." };
      return { bold: `${names} can use it:`, rest: `${reads} ${groupWords(g.via, g.ids.length)}.` };
    }
    if (!g.via) return { bold: `${names} can't see it.`, rest: "" };
    return { bold: `${names} can't see it:`, rest: `${reads} ${groupWords(g.via, g.ids.length)}, and it isn't there.` };
  });
}

// "Lives in ~/.claude/skills/my-voice, a folder of its own." The one place a path shows.
export function livesIn(s, home) {
  const where = tilde(s?.folder, home);
  const how = {
    own: "a folder of its own",
    repo: s?.sourceDir ? `from the skills repo ${tilde(s.sourceDir, home)}` : "from a skills repo",
    npx: "installed with npx skills",
    plugin: "part of a plugin, which its agent keeps up to date",
    builtin: "built into its agent",
    project: "kept in this repo",
  }[s?.source] ?? "";
  return { path: where, rest: how ? `, ${how}.` : "." };
}

// Where a copy sits, in words, for problem rows and the Keep one choice: Claude's folder, the
// shared folder, an agent's own folder, or (in a repo) the repo's folder by its name.
export function placeOf(path, home) {
  const p = norm(path);
  const homes = homesOf(home);
  const own = [[".claude/skills/", "Claude's folder"], [".agents/skills/", "the shared folder"], [".codex/skills/", "Codex's own folder"],
    [".pi/agent/skills/", "Pi's own folder"], [".pi/skills/", "Pi's own folder"], [".gemini/config/skills/", "Antigravity's own folder"],
    [".grok/skills/", "Grok's own folder"], [".config/opencode/skills/", "OpenCode's own folder"]];
  for (const [part, words] of own) {
    if (homes.some((h) => p.startsWith(`${h}/${part}`))) return words;
  }
  for (const [part] of own) {
    const i = p.indexOf(`/${part}`);
    if (i > 0) return part.replace(/\/$/, "");
  }
  return tilde(p, home);
}

// A problem row: { title, sub, button, act } where act is "fix", "keep" or "open".
export function problemView(list, p, home) {
  const agents = namesList((p?.agents ?? []).map((id) => nameOf(list, id)));
  const one = (p?.agents ?? []).length === 1;
  const n = Number(p?.count) || 0;
  const act = p?.fix === "fix" ? "fix" : p?.fix === "keep" ? "keep" : "open";
  const inAgents = agents ? ` in ${agents}` : "";
  const name = p?.skill ?? "";
  let title, sub, button;
  if (p?.kind === "backups") {
    title = n === 1 ? `1 old copy loads as a skill${inAgents}` : `${n} old copies load as skills${inAgents}`;
    sub = `They sit in ${name}/backups, so ${agents || "an agent"} can pick one instead of the real skill.`;
    button = "Move backups out";
  } else if (p?.kind === "nested") {
    title = n === 1 ? `1 example skill inside it loads${inAgents}` : `${n} example skills inside it load${inAgents}`;
    sub = `Its folder holds sample skills that ${agents ? (one ? `${agents} picks` : `${agents} pick`) : "some agents pick"} up as skills of their own.`;
    button = "Open in Files";
  } else if (p?.kind === "broken-link") {
    title = agents ? `${agents} ${one ? "points" : "point"} to a skill that's gone` : "A link points to a skill that's gone";
    sub = `Its folder was moved or removed; ${agents || "the agent"} ${one || !agents ? "skips" : "skip"} it.`;
    button = agents && one ? `Remove from ${agents}` : "Remove the link";
  } else if (p?.kind === "same-copies") {
    title = copiesTitle(p, home, "");
    sub = "Same today. An edit to one won't reach the other.";
    button = "Keep one";
  } else if (p?.kind === "differing-copies") {
    title = copiesTitle(p, home, " that differ");
    sub = "Not every agent gets the same version.";
    button = "Keep one…";
  } else {
    title = `Something looks wrong${inAgents}`;
    sub = "";
    button = "Open in Files";
  }
  // The CLI decides what a press can do: null opens it ("Open": a Markdown file, in the editor stacked
  // over Settings; "Open in Files": a folder or anything else), "keep" asks which copy first.
  if (act === "open") button = /\.md$/i.test(String(p?.paths?.[0] ?? "")) ? "Open" : "Open in Files";
  else if (act === "keep") button = "Keep one…";
  return { title, sub, button, act };
}

function copiesTitle(p, home, differ) {
  const places = (p?.paths ?? []).map((x) => placeOf(x, home));
  const n = places.length || Number(p?.count) || 2;
  const count = n === 2 ? "Two copies" : `${n} copies`;
  if (n === 2 && places.length === 2) {
    const short = (w) => (w === "the shared folder" ? "one shared" : `one in ${w}`);
    return `${count}${differ}, ${short(places[0])} and ${short(places[1])}`;
  }
  return `${count}${differ}`;
}

// The Keep one choice: a row per copy, its place in words and the path (this is a choice of
// files, so the path is said).
export function keepChoices(p, home) {
  return (p?.paths ?? []).map((path) => ({ path, place: placeOf(path, home), shown: tilde(path, home) }));
}

// Problems split by scope: a repo's carry `repo` (its dir; the id ends @<dir>), else every path is
// inside one of the answer's repos. repo: true for the Repos scope. Old copies and example skills
// that no shown agent loads (agents: []) are left out: nothing shown is affected.
export function problemsFor(list, repo = false) {
  const all = Array.isArray(list?.problems) ? list.problems : [];
  const inside = (p, d) => norm(p) === norm(d) || norm(p).startsWith(`${norm(d)}/`);
  const inRepo = (pr) => Boolean(pr.repo) || ((pr.paths ?? []).length > 0 && (pr.paths ?? []).every((x) => (list?.repos ?? []).some((r) => inside(x, r.dir))));
  const matters = (pr) => !((pr.kind === "backups" || pr.kind === "nested") && Array.isArray(pr.agents) && pr.agents.length === 0);
  return all.filter((pr) => matters(pr) && (repo ? inRepo(pr) : !inRepo(pr)));
}

// The one solid button the page has (CONTRACT: one per state):
// "retry" Try again on a failed skill; "share-one" an opened gap's Share with every agent;
// "share-all" Share N with every agent; "keep" Make one copy… (repo scope); null when nothing's to do.
// failed: the opened row's share failed; openGap: the opened row can be shared.
export function primaryOf({ scanning = false, scope = "mac", list = null, repoProblems = [], openGap = false, failed = false } = {}) {
  if (scanning || !list) return null;
  if (failed) return "retry";
  if (openGap) return "share-one";
  if (scope === "repo") return repoProblems.some((p) => p.fix === "keep") ? "keep" : null;
  return sectionsOf(list).gaps.length ? "share-all" : null;
}

// The green line after a write, from the lists before and after it. what: "share-all", "share",
// "undo", or another write whose own message is said (fix, claude-only, add).
export function doneText(what, { before = null, after = null, name = "", message = "", skipped = [], skippedWhy = {}, where = "" } = {}) {
  if (what === "share-all" || what === "share") {
    const was = new Set(sectionsOf(before).gaps.map((s) => s.name));
    const still = new Set(sectionsOf(after).gaps.map((s) => s.name));
    const shared = [...was].filter((n) => !still.has(n));
    const n = what === "share" ? 1 : shared.length;
    if (what === "share") return `Shared ${name} with every agent${where ? ` in ${where}` : ""}. ${RUNNING_ONE}`;
    const all = sectionsOf(after).gaps.length === 0 ? ` ${everyLine(agentsOf(after).length).replace("Every skill reaches", "Every skill now reaches")}.` : "";
    const left = skipped.length ? ` ${skippedLine(skipped, skippedWhy)}` : "";
    return `Shared ${n} skill${n === 1 ? "" : "s"}.${all}${left} ${n === 1 ? RUNNING_ONE : RUNNING}`;
  }
  return message ? String(message) : what === "undo" ? "Put back what the last change did." : "Done.";
}

// share --all leaves out a skill it can't share as asked (two copies to sort out, something else
// where its link goes, …) and goes on: each one's reason is the CLI's short clause (skippedWhy,
// "beta has two copies to sort out first"); without one, its name.
export function skippedLine(names, why = {}) {
  const parts = names.map((n) => String(why?.[n] || `${n} was left out`).replace(/\.$/, ""));
  return `Not shared: ${parts.join("; ")}.`;
}

// A failed write said at the row: the CLI's sentence, and whether anything changed.
// The CLI's sentence gives the reason ("~/.agents/skills isn't writable"); the page adds what it
// means: a lead-in unless the sentence already says it wasn't done, then whether anything changed
// (changed: true also covers `left`, what a failed write couldn't take back, which Undo can).
export function failText(error, changed) {
  const e = String(error ?? "").trim().replace(/\.?$/, ".");
  const saysIt = /^couldn['’]?t\b/i.test(e) || /\b(wasn['’]t|weren['’]t) (shared|changed)\b/i.test(e);
  const said = saysIt ? e : changed ? `Couldn't finish: ${e}` : `Couldn't share it: ${e}`;
  return `${said} ${changed ? "Part of it changed; Undo puts it back." : "Nothing changed."}`;
}

// A press on a button that just slid under the pointer (Undo after Share all) doesn't count.
export function tooSoon(at, now) {
  const d = now - (at ?? 0);
  return d >= 0 && d < SETTLE;
}

// Repo scope: its sections (one per repo that holds skills), the headline and its words.
export function repoSections(list, home) {
  return (Array.isArray(list?.repos) ? list.repos : []).filter((r) => r && Array.isArray(r.skills) && r.skills.length)
    .map((r) => ({ dir: r.dir, title: lastPart(r.dir), path: tilde(r.dir, home), skills: [...r.skills].sort(byName) }));
}
export function repoIntro(ws) {
  return `Skills kept inside the ${ws} workspace's repos. Agents started there use them on top of the ones on this Mac.`;
}
export function repoHeadline(problems, sections, ws) {
  const differ = problems.filter((p) => p.kind === "differing-copies");
  if (differ.length === 1) return { text: `${differ[0].skill} has two copies that differ`, sub: "Not every agent gets the same version." };
  if (differ.length > 1) return { text: `${differ.length} skills have copies that differ`, sub: "Not every agent gets the same version." };
  const n = sections.reduce((a, s) => a + s.skills.length, 0);
  if (!n) return { text: `No skills in ${ws}'s repos`, sub: "Agents started there use the ones on this Mac." };
  return { text: n === 1 ? `1 skill in ${ws}'s repos` : `${n} skills in ${ws}'s repos`, sub: "" };
}
export const REPO_FOOT = "Make one copy keeps the version you pick and makes the other folder point to it, so the repo holds one.";
export const NO_WORKSPACE = "Pick a workspace in the sidebar to see its repos' skills.";

// The repo dirs of a workspace (shared "workspaces.defs" entry): its root and folders, each once.
export function repoDirs(def) {
  if (!def) return [];
  const dirs = [def.root, ...(Array.isArray(def.folders) ? def.folders : [])].filter((d) => typeof d === "string" && d);
  return [...new Set(dirs)];
}

// The read-only section's foot: what it holds, then the answer's notes (Gemini's).
export function readOnlyFoot(list) {
  const notes = (Array.isArray(list?.notes) ? list.notes : []).filter(Boolean).map(String);
  return ["Plugins and the agents' own built-in skills. Each agent manages its own; they're listed here read-only.", ...notes];
}

// A row's key: a read-only row (a built-in) can share a name with a skill of yours, so the name
// alone isn't enough. dir: the repo's dir in the Repos scope.
export function rowKey(scope, dir, s) {
  return `${scope}:${dir ?? ""}:${s?.readOnly ? "ro" : "own"}:${s?.name ?? ""}`;
}

// An opened skill's quiet third button: Keep for Claude only, or take that back.
export function claudeOnlyLabel(s) {
  return s?.claudeOnly ? "Stop keeping it for Claude only" : "Keep for Claude only";
}

// --- Remove (A + C): one skill from its opened row, several with Choose… (CONTRACT-remove.md) ---

// A skill the page offers Remove for (a Remove… button, a tick box): not a plugin's or a built-in,
// and, when the row says what remove would do (`removes`, CONTRACT-remove.md "After the review"),
// not one it would refuse (`removes: null`, the reason in `removeWhy`). Older answers without the
// field fall back to readOnly alone.
export const canRemove = (s) => Boolean(s && s.name && !s.readOnly && (!("removes" in s) || s.removes !== null));

// Why a skill has no Remove (the CLI's sentence), when it isn't simply read-only.
export const removeWhyOf = (s) => (s && !s.readOnly && s.removes === null && s.removeWhy ? String(s.removeWhy) : "");

// What remove would do to one skill: { kind, npx, also, here }.
// kind: "trash" (its folders go to the Trash), "keep" (only links go; the folder stays), "mixed"
// (an own copy goes, a skills repo's stays), "none" (nothing real goes: only links).
// also: other skills that go too (linked into a trashed folder). here: a repo row (Repos scope),
// where a kept folder "stays where it is" rather than "in your skills repo".
// From `removes` (the CLI's own plan); without it, guessed from `source` as before the review.
export function removeOf(s) {
  const here = s?.source === "project";
  const r = s?.removes;
  if (r && typeof r === "object") {
    const trash = Array.isArray(r.trash) ? r.trash.length : 0, keeps = Array.isArray(r.keeps) ? r.keeps.length : 0;
    const kind = trash && keeps ? "mixed" : trash ? "trash" : keeps ? "keep" : "none";
    return { kind, npx: Boolean(r.npx), also: (Array.isArray(r.also) ? r.also : []).map(String).filter(Boolean), here };
  }
  if (s?.source === "npx") return { kind: "trash", npx: true, also: [], here };
  if (s?.source === "repo") return { kind: "keep", npx: false, also: [], here };
  const entries = Array.isArray(s?.entries) ? s.entries : [];
  if (here && entries.length && entries.every((e) => e && e.link)) return { kind: "keep", npx: false, also: [], here };
  return { kind: "trash", npx: false, also: [], here };
}

// The same in one word, for tests and the cli-words run: "trash", "npx", "keep", "here", "mixed", "none".
export function removeFate(s) {
  const o = removeOf(s);
  if (o.kind === "trash") return o.npx ? "npx" : "trash";
  if (o.kind === "keep") return o.here ? "here" : "keep";
  return o.kind;
}
const trashes = (o) => o.kind === "trash" || o.kind === "mixed";

// Names in a confirm line: all of them up to REMOVE_NAMED, else the first ones and "N others".
export const REMOVE_NAMED = 6;
function namedList(names) {
  if (names.length <= REMOVE_NAMED) return namesList(names);
  const rest = names.length - (REMOVE_NAMED - 1);
  return `${names.slice(0, REMOVE_NAMED - 1).join(", ")} and ${rest} others`;
}
const poss = (n) => `${n}'s`;

// The confirm line's question. where: the repo's name in the Repos scope.
// One skill whose folder stays: "Remove herdr from every agent?"; else "for".
export function removeQuestion(skills, where = "") {
  const xs = skills.filter(Boolean);
  const inWhere = where ? ` in ${where}` : "";
  if (xs.length === 1) {
    const s = xs[0];
    return `Remove ${s.name} ${trashes(removeOf(s)) ? "for" : "from"} every agent${inWhere}?`;
  }
  return `Remove ${xs.length} skills for every agent${inWhere}?`;
}

// "sub goes too: it lives inside pack's folder." for each skill that takes others with it, leaving
// out those already named in the remove.
function alsoLines(xs) {
  const named = new Set(xs.map((s) => s.name));
  return xs.map((s) => {
    const also = removeOf(s).also.filter((n) => !named.has(n));
    if (!also.length) return "";
    return also.length === 1 ? `${also[0]} goes too: it lives inside ${poss(s.name)} folder.`
      : `${namedList(also)} go too: they live inside ${poss(s.name)} folder.`;
  }).filter(Boolean);
}

// The confirm line's second line: what happens to the folder (or folders), from removes.
export function removeSub(skills) {
  const xs = skills.filter(Boolean);
  const all = xs.map((s) => ({ s, o: removeOf(s) }));
  const also = alsoLines(xs);
  const anyTrash = all.some((x) => trashes(x.o)) || also.length > 0;
  const many = xs.length > 1 || also.length > 0;
  const undo = anyTrash ? ` Undo puts ${many ? "them" : "it"} back.` : "";
  const alsoText = also.length ? ` ${also.join(" ")}` : "";
  if (xs.length === 1) {
    const o = all[0].o;
    const npx = o.npx ? (o.kind === "trash" ? " and it leaves the npx skills list" : "") : "";
    const npxAfter = o.npx && o.kind !== "trash" ? " It leaves the npx skills list." : "";
    const first = o.kind === "trash" ? `Its folder goes to the Trash${npx}.`
      : o.kind === "mixed" ? (o.here ? "Its own copy goes to the Trash; the other copy stays where it is." : "Its own copy goes to the Trash; the skills repo's stays.")
      : o.kind === "keep" ? (o.here ? "Its folder stays where it is; only the agents' links go." : "Its folder stays in your skills repo; only the agents' links go.")
      : "Only the agents' links go.";
    return `${first}${npxAfter}${alsoText}${undo}`;
  }
  const names = (ys) => namedList(ys.map((x) => x.s.name));
  const trash = all.filter((x) => x.o.kind === "trash"), mixed = all.filter((x) => x.o.kind === "mixed");
  const keep = all.filter((x) => x.o.kind === "keep"), none = all.filter((x) => x.o.kind === "none");
  const npx = all.filter((x) => x.o.npx);
  const npxLine = npx.length ? ` ${names(npx)} also ${npx.length === 1 ? "leaves" : "leave"} the npx skills list.` : "";
  // Where a kept folder stays: a skills repo (this Mac), or wherever it is (a repo's link).
  const here = keep.length > 0 && keep.every((x) => x.o.here);
  const where1 = here ? "where it is" : "in your skills repo", whereN = here ? "where they are" : "in your skills repo";
  // Every one goes to the Trash (the mock's line), or every one only loses links.
  if (trash.length === xs.length) return `${names(trash)}. Their folders go to the Trash.${npxLine}${alsoText}${undo}`;
  if (keep.length === xs.length) return `${names(keep)}. Their folders stay ${whereN}; only the agents' links go.${npxLine}`;
  const parts = [];
  if (trash.length) parts.push(`${names(trash)} ${trash.length === 1 ? "goes" : "go"} to the Trash.`);
  if (mixed.length) {
    const other = mixed.every((x) => x.o.here) ? "the other copy stays where it is" : "the skills repo's stays";
    parts.push(mixed.length === 1 ? `${poss(mixed[0].s.name)} own copy goes to the Trash; ${other}.`
      : `The own copies of ${names(mixed)} go to the Trash; ${other.replace("copy stays", "copies stay").replace("repo's stays", "repo's copies stay")}.`);
  }
  if (npxLine) parts.push(npxLine.trim());
  if (keep.length) {
    parts.push(keep.length === 1 ? `${poss(keep[0].s.name)} folder stays ${where1}; only the agents' links go.`
      : `${namedList(keep.map((x) => poss(x.s.name)))} folders stay ${whereN}; only the agents' links go.`);
  }
  if (none.length) parts.push(`${names(none)}: only the agents' links go.`);
  // A mixed choice ends without the Undo sentence, as the mock's #c:repo line does.
  return `${parts.join(" ")}${alsoText}`;
}

// The confirm line's red button: "Remove", or "Remove 3" for several; "Removing…" while it runs.
export const removeGo = (n, busy = false) => (busy ? "Removing…" : n > 1 ? `Remove ${n}` : "Remove");

// Choose mode's head: what's ticked, and its buttons' words.
export function chooseHead(n) {
  if (!n) return { text: "Tick the skills to remove or share", sub: "Click a row to tick it, or Cancel to go back." };
  return { text: n === 1 ? "1 skill chosen" : `${n} skills chosen`, sub: "Tick more, or Cancel to go back." };
}
export const removeChosenLabel = (n) => `Remove ${n}…`;
export const shareChosenLabel = (n) => `Share ${n}`;
// Share N counts only the chosen skills that don't reach every agent yet.
export const shareable = (s) => Boolean(s && s.gap && !s.readOnly && !s.claudeOnly);

// The green line after a remove: the CLI's own message; without one, said from its answer.
export function removeDoneText(v) {
  if (v && typeof v.message === "string" && v.message.trim()) return v.message.trim();
  const removed = Array.isArray(v?.removed) ? v.removed : [];
  if (removed.length === 1) return `Removed ${removed[0]}.`;
  return removed.length ? `Removed ${removed.length} skills.` : "Removed.";
}

// A remove that failed, said at the row (one skill) or the head line (several): the CLI's sentence,
// then whether anything changed. It names the skill(s) it refused, so the lead-in is plain.
export function removeFailText(error, changed, n = 1) {
  const e = String(error ?? "").trim().replace(/\.?$/, ".");
  const saysIt = /^couldn['’]?t\b/i.test(e) || /\b(wasn['’]t|weren['’]t) removed\b/i.test(e) || /\b(can['’]?t|cannot) be removed\b/i.test(e);
  // After the colon a plain sentence goes on in lower case ("…: there's no skill named x.").
  const rest = e.replace(/^(There|The|It|This|That|No|A|An)\b/, (w) => w.toLowerCase());
  const said = saysIt ? e : `Couldn't remove ${n > 1 ? "them" : "it"}: ${rest}`;
  return `${said} ${changed ? "Part of it changed; Undo puts it back." : "Nothing changed."}`;
}

// In choose mode a press on a row ticks it or takes the tick off. In the Repos scope one remove
// runs inside one repo (one --repo, one Undo): a tick in another repo starts the choice over there.
// chosen: [{ key, dir }]; returns the new list.
export function toggleChosen(chosen, key, dir = null) {
  const xs = Array.isArray(chosen) ? chosen : [];
  if (xs.some((c) => c.key === key)) return xs.filter((c) => c.key !== key);
  const same = xs.filter((c) => (c.dir ?? null) === (dir ?? null));
  return [...same, { key, dir: dir ?? null }];
}

// The one solid button while removing: "remove" (the red Remove of a confirm line), "remove-n"
// (Remove N… with something ticked), null (choosing with nothing ticked). undefined: not removing,
// the page's other rules apply (primaryOf).
export function removePrimary({ confirming = false, choosing = false, chosen = 0 } = {}) {
  if (confirming) return "remove";
  if (choosing) return chosen > 0 ? "remove-n" : null;
  return undefined;
}

// The arguments of a remove or share of several names: on this Mac, or with --repo <dir> in the
// Repos scope. null when the scope is repo and the dir came out empty: without --repo the CLI
// would act on the Mac's skills of the same names (REVIEW-remove L1), so the page refuses.
export function writeArgs(verb, scope, dir, names) {
  if (scope === "repo" && !(typeof dir === "string" && dir.trim())) return null;
  return [verb, ...(scope === "repo" ? ["--repo", dir] : []), ...names];
}
