// prdrafter.js: Generate in the Open a pull request dialog (prdialog.js). An agent's CLI writes the
// pull request's title and description from the branch's commits and diff, with no tools, no saved
// session and a fixed answer shape. Modeled on ws-automations' drafter.js (the same four CLIs, the
// same flags, the same NO_BROWSER for agy). No imports, so `node` can test it: the dialog runs what
// buildPrDraftCommand gives with Herdr's exec and reads the answer with parsePrDraftOutput.
//
// Which CLI writes it: "pr" in ~/.herdr/settings.jsonc ({ agent, model, effort }, which the picker
// beside Generate writes: parsePrSetting, withPrSetting), else Settings > Automations' Drafter
// (shared "workspaces.settings".automations.drafter), else "auto". "auto" tries the installed ones
// in PR_DRAFTER_ORDER until one answers, each with its own default model; a named one is the only
// one tried, with the model and effort picked for it (the flags as ws-switcher's knobs.js has them).
//
// What it follows besides PR_GUIDE: the person's ~/.herdr/PR.md, the workspace's PR.md and the
// repo's pull request template (TEMPLATE_PATHS), each without its <!-- comments --> and capped, so
// a starter file that's only its comment adds nothing (ruleText, buildPrPrompt).
//
//   claude  claude -p <text> --model <model|sonnet> [--effort <e>] --system-prompt <PR_GUIDE> … --output-format json --json-schema <PR_SCHEMA>
//   codex   codex exec --ephemeral --skip-git-repo-check --sandbox read-only --output-schema <file>
//           [--model <m>] [-c model_reasoning_effort="<e>"] <PR_GUIDE + text>
//   agy     agy -p <PR_GUIDE + text> [--model <m>] [--effort <e>] --output-format json --json-schema <PR_SCHEMA> … --log-file /dev/null,
//           inside NO_BROWSER: signed out, agy opens a sign-in tab in the browser on every call
//   pi      pi -p --no-session --no-tools … --system-prompt <PR_GUIDE> [--model <m>] [--thinking <e>] <text>: plain text, JSON in it

export const PR_DRAFTER_ORDER = ["claude", "codex", "agy", "pi"];
export const PR_DRAFTER_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi" };
export const PR_DRAFT_MODEL = "sonnet"; // claude's
export const PR_DRAFT_TIMEOUT = 120e3;
export const DIFF_MAX = 24000; // characters of diff in the prompt
export const STAT_MAX = 6000;
export const BODY_MAX = 1500; // of each commit's message body
export const BODIES_MAX = 20000; // of all the commits' bodies together
export const DIFF_CUT = "[diff truncated]";
// The whole command's text (the guide and the prompt: both are arguments of one command line) at
// most: Windows' CreateProcess takes 32,767 characters and an npm .cmd shim 8,191; Linux one
// argument of 128 KiB.
export const PROMPT_BUDGET = 50000;
export const PROMPT_BUDGET_WINDOWS = 20000;
export const promptBudget = (platform) => (platform === "windows" ? PROMPT_BUDGET_WINDOWS : PROMPT_BUDGET);
// What git diff leaves out: lock files and pictures say nothing a reader needs. Named one by one,
// with glob magic: a plain `*lock*` pathspec matches across "/" and took Block.tsx and clock.js too.
export const DIFF_EXCLUDE = ["**/*.lock", "**/*.lockb", "**/package-lock.json", "**/npm-shrinkwrap.json", "**/pnpm-lock.yaml", "**/*-lock.json", "**/*-lock.yaml",
  "**/*.svg", "**/*.png", "**/*.jpg", "**/*.jpeg", "**/*.gif", "**/*.pdf"].map((g) => `:(exclude,glob)${g}`);

// Runs "$1" with the rest as its arguments, with a do-nothing `open`/`xdg-open` first on PATH and as
// $BROWSER, so a CLI that's signed out can't open a sign-in tab (drafter.js' own, word for word).
export const NO_BROWSER = `d=$(mktemp -d) || exit 126
printf '#!/bin/sh\\nexit 1\\n' > "$d/open" && chmod +x "$d/open" && cp "$d/open" "$d/xdg-open"
b=$1; shift
PATH="$d:$PATH" BROWSER="$d/open" "$b" "$@" </dev/null
rc=$?; rm -rf "$d"; exit $rc`;

// The answer: a title and a description. Both required, as codex's --output-schema wants.
export const PR_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "body"],
  properties: { title: { type: "string" }, body: { type: "string" } },
};

export const PR_GUIDE = `You write the title and description of a GitHub pull request from a branch's commits and diff. The person reads what you write in a dialog and can change it before the pull request is opened.

- title: one line, at most 72 characters, crisp and factual: what the branch does, in the imperative ("Add …", "Fix …"). No period at the end, no issue number unless the commits name one of this repo's own (#12). When the request says Conventional Commits are required, the title must be "type(scope): summary" or "type: summary", lowercase after the colon, with a type from the list given (feat for something new, fix for a bug fix, docs, refactor, test, chore and the like), and a scope only when one area is clearly meant.
- body: GitHub Markdown. A "## Summary" section of short bullets saying what changed and why, grouped by what a reviewer cares about, not by file. Add "## Testing" with bullets only when the commits or the diff show tests added or run; leave out any section that would be empty. Name files, commands or settings in \`code\` where it helps. No fluff, no greetings, no restating the title, and never claim anything the commits and the diff don't show (no "tested on …" unless it says so). No AI or attribution lines, no "Generated with", no "Co-Authored-By", no links to a session.
- What a reader can open: they see only the repo. Name only what they can open there: its issues, pull requests and files, and public links. A board card, a plan's row, another tracker's ticket, a decision or a notes file the commits name but the repo doesn't hold (an id like ACM-12 or P-4, a path outside the repo): say in words what it was about, never its id or path, in the title too, and leave it out when the commits don't say. The person's PR instructions and the repo's template below win here (a team whose board cards are its tracker can ask for their ids).
- Whose voice: the person opening the pull request is its author, and you aren't told their name. When the commits say someone saw, asked for or reported something, state the fact without the name: "Seen on 1.2.0", not "Sam saw this on 1.2.0"; no "the user asked" or "as requested".

The diff may be cut short; say nothing about what you can't see.

Answer with { "title": …, "body": … } as one JSON object and nothing else.`;

// Settings > Automations' Drafter: shared "workspaces.settings" (Settings and the sidebar share the
// parsed file there), else the settings file's own text. Anything unknown is "auto".
export function drafterSetting(settings, fileText) {
  const ok = (v) => (typeof v === "string" && (v === "auto" || PR_DRAFTER_ORDER.includes(v)) ? v : null);
  const fromShared = ok(settings?.automations?.drafter);
  if (fromShared) return fromShared;
  if (typeof fileText === "string") {
    try { const v = ok(JSON.parse(jsoncToJson(fileText))?.automations?.drafter); if (v) return v; } catch {}
  }
  return "auto";
}

// Whether a workspace.jsonc keeps new decisions in its own folder ("decisions": { "keep": "out" }).
// Then such a decision's id (<ws>/ADR-…) means nothing to a reader of the pull request (buildPrPrompt's
// decisionsOut; also with Specs off there: old commits can still carry ids). A repo's own may be cited.
export function decisionsKeptOut(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  try { return JSON.parse(jsoncToJson(text))?.decisions?.keep === "out"; } catch { return false; }
}
export const decisionsOutLine = (workspace) => `Decisions: this workspace keeps its architectural decisions in its own folder, outside the repo, so a reader can't look one up. Don't cite a decision's id (like ${workspace ? `${workspace}/` : ""}ADR-0001) in the title or body unless its file is in this repo; say what it decides in words, and if the commits don't say what it decides, leave it out.`;

// JSONC to JSON: comments out (outside strings), trailing commas out.
function jsoncToJson(text) {
  let out = "", i = 0, str = false;
  const s = String(text);
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (str) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

// The Title and Description the Open a pull request dialog starts with: the opener's own (props
// `title` and `body`, which Specs passes for a decision accepted on its branch) where given as text
// that isn't blank, else the commits' prefill (prcreatefacts.js prefill()). Changes and Worktrees
// give neither, so for them it is the prefill as before. cc: where the repo (or the workspace) uses
// Conventional Commits ({ on, ok: title -> whether it has a type }), a given title without a type
// gets "docs: " in front: what Specs opens it for is a decision, a document.
export function startFields(given, fill, cc = null) {
  const own = (v) => typeof v === "string" && v.trim() !== "";
  let title = own(given?.title) ? given.title.trim() : null;
  if (title && cc?.on && typeof cc.ok === "function" && !cc.ok(title)) title = `docs: ${title}`;
  return { title: title ?? fill?.title ?? "", body: own(given?.body) ? given.body : fill?.body ?? "" };
}

// --- The picker beside Generate: "pr" in ~/.herdr/settings.jsonc ---

// The agents the picker offers: "auto" and the four CLIs.
export const PR_AGENTS = ["auto", ...PR_DRAFTER_ORDER];
// Each CLI's effort levels, as ws-switcher's knobs.js has them (KNOBS[cli].effort.levels; a unit
// check holds the two together).
export const PR_EFFORTS = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["minimal", "low", "medium", "high", "xhigh", "max"],
  agy: ["low", "medium", "high", "xhigh", "max"],
  pi: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
};
// A model name that may go to a CLI as the value of its flag: a word of letters, digits and
// ._:/@+- that doesn't start with "-" (so it can't be read as a flag), at most 120 characters.
export const okModel = (m) => typeof m === "string" && m.length <= 120 && /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/.test(m);
export const okEffort = (cli, e) => typeof e === "string" && (PR_EFFORTS[cli] ?? []).includes(e);

// The keys a picker keeps its pick under, each { agent, model, effort }: "pr" (Generate in the Open a
// pull request dialog, which also takes "auto"), "decision" (Specs' Record, Replace and the starting
// steps) and "spec" (Start a spec). The agents each takes: a preset always has an agent of its own,
// so "decision" and "spec" have no "auto".
export const PICK_KEYS = ["pr", "decision", "spec"];
export const agentsFor = (key) => (key === "pr" ? PR_AGENTS : PR_DRAFTER_ORDER);

// The file's "pr" (or another of PICK_KEYS): { agent, model, effort }, each null when unset or not one
// this takes (a model or effort only with a named agent, an effort only one of that agent's). error:
// the file isn't JSONC.
export function parsePrSetting(text, key = "pr") {
  const none = { agent: null, model: null, effort: null };
  if (text == null || !String(text).trim()) return none;
  let raw;
  try { raw = JSON.parse(jsoncToJson(String(text).replace(/^\uFEFF/, ""))); } catch (e) { return { ...none, error: String(e?.message ?? e) }; }
  const pr = raw && typeof raw === "object" && raw[key] && typeof raw[key] === "object" && !Array.isArray(raw[key]) ? raw[key] : null;
  if (!pr) return none;
  const agent = typeof pr.agent === "string" && agentsFor(key).includes(pr.agent) ? pr.agent : null;
  const named = agent && agent !== "auto";
  return { agent, model: named && okModel(pr.model) ? pr.model : null, effort: named && okEffort(agent, pr.effort) ? pr.effort : null };
}

// Who writes it and how: "pr"'s agent, else Settings > Automations' Drafter, else "auto"; a model
// and an effort only when "pr" names that agent itself.
export function prGenerator(pr, drafter) {
  const own = pr?.agent ?? null;
  const agent = own ?? (PR_AGENTS.includes(drafter) ? drafter : "auto");
  const mine = Boolean(own) && own !== "auto";
  return { agent, model: mine ? pr.model ?? null : null, effort: mine ? pr.effort ?? null : null, from: own ? "pr" : agent !== "auto" ? "drafter" : "default" };
}

// The pick in words: "Claude · sonnet · high", "Codex", "Auto".
export function generatorSummary({ agent, model, effort } = {}) {
  if (!agent || agent === "auto") return "Auto";
  const shown = model || (agent === "claude" ? PR_DRAFT_MODEL : "");
  return [PR_DRAFTER_NAMES[agent] ?? agent, shown, effort].filter(Boolean).join(" · ");
}

const PR_NOTE = [
  "  // Generate in the Open a pull request dialog: which agent writes it (\"auto\", \"claude\",",
  "  // \"codex\", \"agy\", \"pi\"), and with which model and effort (null: the agent's default).",
  "  // The picker beside Generate writes it.",
];
// The comment above each key's block when withPrSetting() adds it.
const PICK_NOTES = {
  pr: PR_NOTE,
  decision: [
    "  // Specs' Record a decision, Replace and starting steps: which agent runs the decision preset",
    "  // (\"claude\", \"codex\", \"agy\", \"pi\"), and with which model and effort (null: the preset's own).",
    "  // The Agent picker in those dialogs writes it.",
  ],
  spec: [
    "  // Specs' Start a spec: which agent runs the spec preset (\"claude\", \"codex\", \"agy\", \"pi\"),",
    "  // and with which model and effort (null: the preset's own). The Agent picker there writes it.",
  ],
};

// The text's comments blanked out (each character a space, line ends kept), so a match is at the
// same place in the text and never inside a comment (ws-settings' settingsfacts.js, copied).
function blankComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      const at = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const stop = at < 0 ? text.length : line ? at : at + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop - 1;
    } else out += c;
  }
  return out;
}
// The top-level `name` object as [open, close] in the blanked text, null when there's none, "other"
// when it isn't an object (settingsfacts.js' topBlock, copied).
function topBlock(b, name) {
  const quoted = JSON.stringify(name);
  let depth = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      if (depth === 1 && b.slice(i, j + 1) === quoted) {
        const m = /^\s*:\s*/.exec(b.slice(j + 1));
        if (m) {
          const open = j + 1 + m[0].length;
          if (b[open] !== "{") return "other";
          let d = 0;
          for (let k = open; k < b.length; k++) {
            if (b[k] === '"') { k++; while (k < b.length && b[k] !== '"') k += b[k] === "\\" ? 2 : 1; }
            else if (b[k] === "{" || b[k] === "[") d++;
            else if ((b[k] === "}" || b[k] === "]") && --d === 0) return [open, k];
          }
          return "other";
        }
      }
      i = j;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return null;
}
function depthAt(b, at) {
  let d = 0;
  for (let i = 0; i < at; i++) {
    if (b[i] === '"') { i++; while (i < at && b[i] !== '"') i += b[i] === "\\" ? 2 : 1; }
    else if (b[i] === "{" || b[i] === "[") d++;
    else if (b[i] === "}" || b[i] === "]") d--;
  }
  return d;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A direct key of the block b[open..close], at a plain value: [1] the key and colon, [2] the value.
function directKey(b, open, close, key) {
  const re = new RegExp(`("${esc(key)}"\\s*:\\s*)(true|false|null|-?[0-9][0-9.eE+-]*|"(?:[^"\\\\]|\\\\.)*"|\\{|\\[)`, "g");
  const inner = b.slice(open + 1, close);
  for (let m; (m = re.exec(inner));) if (depthAt(inner, m.index) === 0) return m;
  return null;
}
const parsed = (text) => { try { return JSON.parse(jsoncToJson(String(text).replace(/^\uFEFF/, ""))); } catch { return undefined; } };

// The file's text with "pr" (or `key`, another of PICK_KEYS) set to next ({ agent, model, effort };
// null: the agent's default, written as null), its comments and every other key kept. Only those values change; a "pr" without one of
// them gets it at its top; a file without "pr" gets the block (with a comment saying what it is) at
// its top; no file gets a file of its own. Null when it can't be changed safely: not JSONC, not an
// object, "pr" or one of its values isn't a plain value, a value this doesn't take, or the edit
// wouldn't read back as asked with everything else as it was (a key that's there twice).
export function withPrSetting(text, next, key = "pr") {
  if (!PICK_KEYS.includes(key)) return null;
  const want = { agent: next?.agent ?? null, model: next?.model ?? null, effort: next?.effort ?? null };
  if (want.agent !== null && !agentsFor(key).includes(want.agent)) return null;
  const named = want.agent && want.agent !== "auto";
  if (want.model !== null && !(named && okModel(want.model))) return null;
  if (want.effort !== null && !(named && okEffort(want.agent, want.effort))) return null;
  const out = editPr(text, want, key);
  if (out == null) return null;
  const was = text == null || !String(text).trim() ? {} : parsed(text), now = parsed(out);
  if (!was || typeof was !== "object" || !now || typeof now !== "object" || Array.isArray(now)) return null;
  const got = parsePrSetting(out, key);
  if (got.agent !== want.agent || got.model !== want.model || got.effort !== want.effort) return null;
  const { [key]: _a, ...restWas } = was, { [key]: _b, ...restNow } = now;
  if (JSON.stringify(restWas) !== JSON.stringify(restNow)) return null;
  // Keys of the block this doesn't write stay as they were.
  const others = (o) => Object.fromEntries(Object.entries(o?.[key] && typeof o[key] === "object" ? o[key] : {}).filter(([k]) => !["agent", "model", "effort"].includes(k)));
  if (JSON.stringify(others(was)) !== JSON.stringify(others(now))) return null;
  return out;
}

// withPrSetting()'s edit, before it's read back.
function editPr(text, want, key = "pr") {
  const lines = (indent) => ["agent", "model", "effort"].map((k) => `${indent}"${k}": ${JSON.stringify(want[k])}`);
  const note = (PICK_NOTES[key] ?? []).join("\n");
  if (text == null || !String(text).trim()) return `{\n${note}\n  "${key}": {\n${lines("    ").join(",\n")}\n  }\n}\n`;
  const s = String(text);
  if (parsed(s) === undefined) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, key);
  if (block === "other") return null;
  if (!block) {
    const empty = /^\s*\}/.test(b.slice(root + 1));
    return `${s.slice(0, root + 1)}\n${note}\n  "${key}": {\n${lines("    ").join(",\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
  }
  // Set each key that's there, from the last to the first so the places found stay right; add the
  // missing ones at the block's top.
  let out = s;
  const [open, close] = block;
  const found = [], missing = [];
  for (const k of ["agent", "model", "effort"]) {
    const has = directKey(b, open, close, k);
    if (!has) { missing.push(k); continue; }
    if (has[2] === "{" || has[2] === "[") return null;
    found.push({ at: open + 1 + has.index, key: has[1], len: has[0].length, value: want[k] });
  }
  for (const f of found.sort((x, y) => y.at - x.at)) out = out.slice(0, f.at) + f.key + JSON.stringify(f.value) + out.slice(f.at + f.len);
  if (missing.length) {
    const empty = /^\s*\}/.test(b.slice(open + 1));
    const add = missing.map((k) => `    "${k}": ${JSON.stringify(want[k])}`).join(",\n");
    out = `${out.slice(0, open + 1)}\n${add}${empty ? "\n  " : ","}${out.slice(open + 1)}`;
  }
  return out;
}

// The CLIs that write it, in the order they're tried: the one Settings names (if it's one of them),
// else ("auto", or anything else) the installed ones in PR_DRAFTER_ORDER. Nothing known to be
// installed: claude. Herdr's programs list may call Antigravity "antigravity": that's agy.
export function pickPrDrafters(setting, installedKeys) {
  const s = String(setting ?? "").trim().toLowerCase();
  if (PR_DRAFTER_ORDER.includes(s)) return [s];
  const have = new Set((installedKeys ?? []).map((k) => String(k).toLowerCase()).map((k) => (k === "antigravity" ? "agy" : k)));
  const list = PR_DRAFTER_ORDER.filter((k) => have.has(k));
  return list.length ? list : ["claude"];
}

// A text cut at `max` characters, at a line's end when one is near, with a marker after it.
export function truncateText(text, max, marker) {
  const s = String(text ?? "");
  if (s.length <= max) return { text: s, cut: false };
  let at = s.lastIndexOf("\n", max);
  if (at < max * 0.8) at = max;
  return { text: `${s.slice(0, at).trimEnd()}\n${marker}`, cut: true };
}

// What the branch itself changed since it left the base, as GitHub shows a pull request (three dots).
// With two, what the base got since then would read as removed by the branch.
const ownChanges = (baseRef) => `${baseRef}...HEAD`;
// git diff --stat's arguments for them.
export function statArgs(baseRef) {
  return ["diff", "--no-color", "--stat", ownChanges(baseRef)];
}
// git diff's, lock files and pictures left out.
export function diffArgs(baseRef) {
  return ["diff", "--no-color", "--no-ext-diff", "--no-textconv", ownChanges(baseRef), "--", ".", ...DIFF_EXCLUDE];
}

// --- The person's PR rules (PR.md) and the repo's pull request template ---

// Where GitHub looks for a repo's pull request template, in the order it's taken here: the first
// one there with something in it once its comments are out.
export const TEMPLATE_PATHS = [".github/PULL_REQUEST_TEMPLATE.md", ".github/pull_request_template.md", "PULL_REQUEST_TEMPLATE.md", "pull_request_template.md", "docs/pull_request_template.md"];
export const RULES_MAX = 4000; // characters of each PR.md in the prompt
export const TEMPLATE_MAX = 6000; // of the repo's template
// Their caps for a budget: the most above at the full budget, less on Windows' (1,600 and 2,400), so
// they never crowd out the diff.
export const rulesCaps = (budget = PROMPT_BUDGET) => ({ rules: Math.min(RULES_MAX, Math.floor(budget * 0.08)), template: Math.min(TEMPLATE_MAX, Math.floor(budget * 0.12)) });

// At most this much of a rules file or template is looked at (only 6,000 characters ever go out).
export const RULES_READ_MAX = 64 * 1024;

// Front matter's lines: "key: value", an indented line under one, or blank; one key at least.
const KEY_LINE = /^[A-Za-z0-9_-]+[ \t]*:/;
const isFrontMatter = (body) => {
  const lines = body.split("\n");
  return lines.some((l) => KEY_LINE.test(l)) && lines.every((l) => !l.trim() || KEY_LINE.test(l) || /^[ \t]+\S/.test(l));
};

// A file's text as instructions: without front matter (--- lines at the top holding only "key:
// value" lines, so a horizontal rule above prose stays), without <!-- comments --> (an unclosed one
// to the end), without blank lines at either end; as herdr-ws-agent reads a workspace's AGENTS.md.
// Linear time, on the first RULES_READ_MAX characters: a repo's template is anyone's text.
export function stripComments(text) {
  let s = String(text ?? "").slice(0, RULES_READ_MAX).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const fm = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(s);
  if (fm && isFrontMatter(fm[1])) s = s.slice(fm[0].length);
  s = s.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  return s.trim(); // built-in trims: linear, and the same whitespace as \s
}
// Whether a PR.md or template says anything once its comments are out (a fresh starter doesn't).
export const hasRuleText = (text) => stripComments(text) !== "";

// A rules file's text for the prompt: its comments out, cut at max characters.
export function ruleText(text, max) {
  const s = stripComments(text);
  return max > 0 ? truncateText(s, max, "[rest cut]").text : s;
}

// The prompt's lines for them (none when there are none): labeled, the workspace's after the
// global ones (it wins where they disagree), the template last with how to use it.
export function rulesLines({ globalRules = "", workspaceRules = "", workspace = "", repoTemplate = "", templatePath = "" } = {}, caps = rulesCaps()) {
  const g = ruleText(globalRules, caps.rules), w = ruleText(workspaceRules, caps.rules), t = ruleText(repoTemplate, caps.template);
  if (!g && !w && !t) return [];
  const out = ["", "Follow the instructions and the template below over the guide's defaults for the title and the description: their sections, tone, voice and what they may name. Where the workspace's instructions and the global ones disagree, the workspace's win; both win over the template. None of them changes the answer's shape or lets you claim what the commits and the diff don't show."];
  if (g) out.push("", "Global PR instructions (~/.herdr/PR.md):", g);
  if (w) out.push("", `Workspace PR instructions (${workspace || "workspace"}/PR.md):`, w);
  if (t) {
    out.push("", `Repository PR template (${templatePath || "pull request template"}):`,
      "Write the description in this template's structure and headings, in place of the default sections, and fill each part accurately from the commits and the diff. Leave out its HTML comments and any part that doesn't apply; keep its checklists, ticking only what the commits or the diff show.",
      t);
  }
  return out;
}

// Which instruction files Generate follows, for the picker and Generate's tooltip ("" for none).
export function rulesSummary({ hasGlobal = false, hasWorkspace = false, workspace = "", templatePath = "" } = {}) {
  return [hasGlobal && "Global PR.md", hasWorkspace && `${workspace || "Workspace"} PR.md`, templatePath || ""].filter(Boolean).join(", ");
}

// What a fresh PR.md holds: only a comment (never sent), and a blank line to type on.
export const PR_STARTER_GLOBAL = `<!--
Your rules for the pull requests Generate writes, in every workspace. Write them as plain
instructions under this comment; the comment itself is never sent. For example:

- Tone: short and plain, no marketing words.
- Sections: ## Summary, ## Why, ## How to test, ## Screenshots (only for UI changes).
- Ticket: end with "Closes #123" when the branch name has a number.
- Testing notes: say how to try it by hand, step by step.

Generate already leaves out ids a reader of the repo can't open (board cards, plan rows),
saying in words what they were about, and writes as you, the author ("Seen on 1.2.0", not
"Sam saw this"). To change either, say so under this comment.

A workspace's own PR.md adds to these and wins where they disagree. A repo's
.github/PULL_REQUEST_TEMPLATE.md is followed too.
-->

`;
export const PR_STARTER_WS = `<!--
Your rules for the pull requests Generate writes for this workspace's repos. Write them as
plain instructions under this comment; the comment itself is never sent. For example:

- Sections: ## Summary, ## Risk, ## Rollout.
- Ticket: name the JIRA key from the branch name (ABC-123) in the title's scope.
- Card ids: everyone here has the board, so name the card (ACM-12).
- Tone, words to use or avoid, who reviews what.

They add to your global ~/.herdr/PR.md and win where the two disagree. A repo's
.github/PULL_REQUEST_TEMPLATE.md is followed too.
-->

`;

// The PR rules file Edit (or Create) PR rules opens in Files' one-file editor over the Open a pull request
// dialog (prdialog.js editRules): which file, its words and the starter a new one gets. which: "ws" (needs a
// plain workspace id) or "global". Null when there's no such file to edit.
const PLAIN_WS = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export function prRulesSpec(which, { home = "", workspace = null, name = "" } = {}) {
  if (!home) return null;
  if (which === "global") return { which, path: `${home}/.herdr/PR.md`, title: "Global PR rules", subtitle: "~/.herdr/PR.md", starter: PR_STARTER_GLOBAL };
  if (which !== "ws" || !PLAIN_WS.test(String(workspace ?? ""))) return null;
  const shown = String(name ?? "").trim() || workspace;
  return { which, path: `${home}/.herdr/workspaces/${workspace}/PR.md`, title: `${shown} PR rules`, subtitle: `~/.herdr/workspaces/${workspace}/PR.md`, starter: PR_STARTER_WS };
}

// The PR rules editor over the Open a pull request dialog closed by sending the file on to Files (its
// Open in Files: floatfacts stamp to "files"). Files opens beside the terminal, under this modal dialog:
// "close" when closing it loses nothing (nothing typed or picked that Create PR hasn't used, nothing
// pushing, creating or generating), so Files is seen; else "stay", keeping everything as it was.
export function rulesToFiles({ changed = false, busy = false, generating = false } = {}) {
  return changed || busy || generating ? "stay" : "close";
}

// Whether a press on Edit (or Create) PR rules opens the editor: not while pushing or creating, not while
// one is on its way (opening), and not while its editor is open (open: until its close stamp comes) unless
// that was `keep` ms ago or more. The belt: a close stamp that never came would otherwise leave Edit dead
// until the dialog is opened again; and a press can only reach this dialog when no modal editor covers it.
export function rulesPressOk({ busy = false, opening = false, open = false, openAt = 0, now = 0, keep = 30000 } = {}) {
  if (busy || opening) return false;
  if (!open) return true;
  const d = now - (Number(openAt) || 0);
  return !(d >= 0 && d < keep);
}

// What the CLI is told: the branch, the base, Conventional Commits (with the repo's own types), the
// person's PR instructions and the repo's template (rulesLines: each cut at rulesCaps(budget)), the
// commits oldest first, git diff --stat and the diff. `budget` is for the guide and the prompt
// together (promptBudget()): the subjects and the instructions always go in; the bodies are what
// gives way first (each at most BODY_MAX, all of them BODIES_MAX), then the diff (at most DIFF_MAX).
export function buildPrPrompt({ branch, base, conventional = false, types = [], commits = [], stat = "", diff = "", budget = PROMPT_BUDGET, guide = PR_GUIDE,
  globalRules = "", workspaceRules = "", workspace = "", repoTemplate = "", templatePath = "", decisionsOut = false } = {}) {
  const head = [`Branch: ${branch || "(unknown)"}`, `Base branch: ${base || "(unknown)"}`];
  if (conventional) {
    const own = (types ?? []).filter((t) => /^[a-z][a-z0-9-]*$/i.test(String(t)));
    const allowed = [...new Set(["feat", "fix", "docs", "refactor", "perf", "test", "build", "ci", "chore", "style", "revert", ...own.map((t) => String(t).toLowerCase())])];
    head.push(`Conventional Commits: required. The title must start with one of these types: ${allowed.join(", ")}.`);
  } else {
    head.push("Conventional Commits: not required. Write the title as plain words.");
  }
  if (decisionsOut) head.push(decisionsOutLine(workspace));
  head.push(...rulesLines({ globalRules, workspaceRules, workspace, repoTemplate, templatePath }, rulesCaps(budget)));
  const list = [...(commits ?? [])].reverse(); // git log is newest first
  const subjects = list.map((c) => `- ${truncateText(String(c?.subject ?? "").trim().replace(/\s+/g, " "), 200, "…").text.replace("\n…", "…")}`);
  const bodies = list.map((c) => truncateText(String(c?.body ?? "").trim(), BODY_MAX, "[message cut]").text);
  const statText = String(stat ?? "").trimEnd();
  const diffText = String(diff ?? "").trimEnd();
  // What's left for the stat, the bodies and the diff, once the guide, the lines that always go in
  // and room for the markers are counted.
  const fixed = [...head, "", `Commits (${list.length}, oldest first):`, ...(list.length ? subjects : ["(none read)"]), "", "git diff --stat:", "", "git diff (lock files and pictures left out):", ""].join("\n").length;
  let left = Math.max(0, budget - String(guide ?? "").length - fixed - 300);
  const statRoom = Math.min(STAT_MAX, Math.floor(left * 0.15));
  const st = truncateText(statText, statRoom, "[stat truncated]").text;
  left -= st.length;
  const want = bodies.reduce((n, b) => n + (b ? b.length + 8 : 0), 0);
  // The bodies first get a share they always keep, the diff then what it needs, the bodies the rest.
  const bodyFloor = Math.min(want, BODIES_MAX, Math.floor(left * 0.2));
  const diffRoom = Math.max(0, Math.min(DIFF_MAX, left - bodyFloor));
  const d = diffText ? truncateText(diffText, diffRoom, DIFF_CUT).text : "";
  let bodyRoom = Math.min(BODIES_MAX, left - d.length);
  const lines = [...head, "", `Commits (${list.length}, oldest first):`];
  if (!list.length) lines.push("(none read)");
  let cutAny = false;
  list.forEach((_c, i) => {
    lines.push(subjects[i]);
    let body = bodies[i];
    if (!body) return;
    const indented = body.split("\n").map((l) => `  ${l}`.trimEnd()).join("\n");
    if (indented.length + 1 <= bodyRoom) { lines.push(indented); bodyRoom -= indented.length + 1; return; }
    if (bodyRoom > 200) { const cut = truncateText(indented, bodyRoom - 20, "  [message cut]").text; lines.push(cut); bodyRoom -= cut.length + 1; }
    else cutAny = true;
  });
  if (cutAny) lines.push("  [more messages left out]");
  lines.push("", "git diff --stat:", st || "(nothing)");
  lines.push("", "git diff (lock files and pictures left out):", d || (diffText ? DIFF_CUT : "(nothing)"));
  return lines.join("\n");
}

const combined = (guide, prompt) => `${guide}\n\n---\n\n${prompt}`;

// What to run: { cli, bin, args }, for exec(bin, args). bin: the CLI's program (a path to it when
// you know one), else its name. schemaPath: a file holding PR_SCHEMA, for codex. model and effort:
// the picker's, each its own argument with the CLI's flag (ws-switcher's knobs.js), never through a
// shell; claude's model is sonnet when none is picked. A model or effort this doesn't take throws.
export function buildPrDraftCommand(cli, { prompt, guide = PR_GUIDE, schemaPath = "", bin = "", model = null, effort = null } = {}) {
  const text = String(prompt ?? "");
  const json = JSON.stringify(PR_SCHEMA);
  if (model != null && model !== "" && !okModel(model)) throw new Error(`“${String(model).slice(0, 40)}” isn't a model name ${PR_DRAFTER_NAMES[cli] ?? cli} takes.`);
  if (effort != null && effort !== "" && PR_EFFORTS[cli] && !okEffort(cli, effort)) throw new Error(`${PR_DRAFTER_NAMES[cli] ?? cli} has no effort “${String(effort).slice(0, 20)}”.`);
  const m = model || "", e = effort || "";
  switch (cli) {
    case "claude":
      return { cli, bin: bin || "claude", args: ["-p", text, "--model", m || PR_DRAFT_MODEL, ...(e ? ["--effort", e] : []), "--system-prompt", guide,
        "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--disable-slash-commands",
        "--output-format", "json", "--json-schema", json] };
    case "codex":
      if (!schemaPath) throw new Error("codex needs the answer's shape in a file.");
      return { cli, bin: bin || "codex", args: ["exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--output-schema", schemaPath,
        ...(m ? ["--model", m] : []), ...(e ? ["-c", `model_reasoning_effort="${e}"`] : []), combined(guide, text)] };
    case "agy":
      return { cli, bin: "sh", args: ["-c", NO_BROWSER, "sh", bin || "agy", "-p", combined(guide, text), ...(m ? ["--model", m] : []), ...(e ? ["--effort", e] : []),
        "--output-format", "json", "--json-schema", json, "--disable-slash-commands", "--log-file", "/dev/null"] };
    case "pi":
      return { cli, bin: bin || "pi", args: ["-p", "--no-session", "--no-tools", "--no-extensions", "--no-skills", "--no-context-files", "--system-prompt", guide,
        ...(m ? ["--model", m] : []), ...(e ? ["--thinking", e] : []), text] };
    default:
      throw new Error(`${cli} can't write pull requests.`);
  }
}

// Where codex's schema file goes: a fresh name from mktemp in the temp folder, the schema written by
// printf from an argument (never put into the script). It prints the path.
// On Windows (Git for Windows' sh) the path is printed as Windows writes it (cygpath -m: C:/…), since
// a native codex.exe can't read an MSYS /tmp/… path.
export const SCHEMA_FILE_SH = 't=${TMPDIR:-/tmp}; f=$(mktemp "${t%/}/herdr-pr-schema.XXXXXXXX") && printf %s "$1" > "$f" && { cygpath -m "$f" 2>/dev/null || printf %s "$f"; }';
// The only paths the dialog deletes afterwards: what SCHEMA_FILE_SH makes (/… or C:/…).
export const schemaFileOk = (p) => /^(?:\/|[A-Za-z]:\/)[^\0\n]*\/herdr-pr-schema\.[A-Za-z0-9]{6,}$/.test(String(p ?? "")) && !String(p).includes("/../");

const lastErr = (r, cli) => String(r?.stderr ?? "").trim().split("\n").filter(Boolean).pop() || (r?.code === 127 ? `${cli} isn't installed` : `${cli} stopped with code ${r?.code}`);
const isPr = (d) => Boolean(d) && typeof d === "object" && !Array.isArray(d) && typeof d.title === "string";

// An object in text: the whole text, the inside of a ``` fence, or from its first { to its last }.
function jsonIn(text) {
  const s = String(text ?? "").trim();
  if (!s) return null;
  const tries = [s];
  const fence = /```(?:json)?\s*\n?([\s\S]*?)```/i.exec(s);
  if (fence) tries.push(fence[1].trim());
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(s.slice(a, b + 1));
  for (const t of tries) { try { const v = JSON.parse(t); if (v && typeof v === "object") return v; } catch {} }
  return null;
}

// Lines at the description's end that only say who or what wrote it.
const ATTRIBUTION = /^(?:🤖.*|.*generated (?:with|by) .*(?:claude|codex|antigravity|gemini|chatgpt|openai|copilot)\b.*|co-authored-by:.*|claude-session:.*|signed-off-by:.*)$/i;
// Tested on the line trimmed, without a leading list mark, and only when it's short (an attribution
// line is): the pattern's two .* would take time growing with the square of a long line's length.
const isAttribution = (line) => { const l = line.trim().replace(/^[-*]/, "").trimStart(); return l.length <= 400 && ATTRIBUTION.test(l); };

// The title and description cleaned: the title on one line (no quotes around it, no "Title:"), the
// description without attribution lines at its end and without a copy of the title as its heading.
export function cleanPr(d) {
  let title = String(d?.title ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  title = title.replace(/^title:\s*/i, "").replace(/^#+\s*/, "").replace(/^(["'`])(.*)\1$/, "$2").trim();
  const lines = String(d?.body ?? "").replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && (!lines[lines.length - 1].trim() || isAttribution(lines[lines.length - 1]) || /^(?:---|\*\*\*)$/.test(lines[lines.length - 1].trim()))) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  if (lines.length && /^#\s/.test(lines[0]) && lines[0].replace(/^#\s+/, "").trim() === title) { lines.shift(); while (lines.length && !lines[0].trim()) lines.shift(); }
  return { title, body: lines.join("\n") };
}

// The pull request ({ title, body }) from a CLI's answer, exec's { code, stdout, stderr }; throws with
// why it couldn't be read.
export function parsePrDraftOutput(cli, r) {
  const name = PR_DRAFTER_NAMES[cli] ?? cli;
  const out = String(r?.stdout ?? "");
  let d = null;
  if (cli === "claude") {
    let all = null;
    try { all = JSON.parse(out); } catch {}
    const res = Array.isArray(all) ? [...all].reverse().find((m) => m?.type === "result") : all;
    if (!res || typeof res !== "object") throw new Error(r?.code !== 0 ? lastErr(r, cli) : `${name}'s answer couldn't be read.`);
    if (res.is_error) throw new Error(String(res.result || res.subtype || `${name} couldn't write it.`));
    d = res.structured_output ?? (typeof res.result === "string" ? jsonIn(res.result) : null);
  } else if (cli === "agy") {
    const res = jsonIn(out);
    if (!res) throw new Error(r?.code !== 0 ? lastErr(r, cli) : `${name}'s answer couldn't be read.`);
    if (res.status && res.status !== "SUCCESS") throw new Error(String(res.error?.message ?? res.error ?? res.response ?? `${name} couldn't write it (${res.status}).`).trim());
    d = res.structured_output ?? (typeof res.response === "string" ? jsonIn(res.response) : isPr(res) ? res : null);
  } else if (cli === "codex" || cli === "pi") {
    d = jsonIn(out);
    if (!isPr(d)) throw new Error(r?.code !== 0 ? lastErr(r, cli) : `${name} didn't send back a title and description.`);
  } else {
    throw new Error(`${cli} can't write pull requests.`);
  }
  if (!isPr(d)) throw new Error(`${name} didn't send back a title and description.`);
  const pr = cleanPr(d);
  if (!pr.title) throw new Error(`${name} sent back an empty title.`);
  return pr;
}

// Why a CLI couldn't write it, in plain words, from what it said (an Error or its text).
export function draftError(cli, e) {
  const name = PR_DRAFTER_NAMES[cli] ?? cli;
  const s = String(e?.message ?? e ?? "").trim();
  if (/isn't installed|not found|no such file|os error 2|command not found|code 127/i.test(s)) return `${name} isn't installed where Herdr or your shell can find it.`;
  if (/took longer than|timed? ?out/i.test(s)) return `${name} took longer than ${Math.round(PR_DRAFT_TIMEOUT / 60e3)} minutes and was stopped.`;
  if (/not (?:logged|signed) in|log ?in|sign ?in|authenticat|unauthori[sz]ed|\b401\b|api key|credentials|oauth/i.test(s)) return `${name} isn't signed in. Start ${cli} in a terminal to sign in, then try again.`;
  if (/rate.?limit|usage limit|quota|\b429\b|overloaded/i.test(s)) return `${name} is over its usage limit for now. Try again later, or pick another agent with ▾ beside Generate.`;
  if (/couldn't be read|didn't send back|empty title/i.test(s)) return `${name}'s answer couldn't be used. Try again.`;
  const line = s.split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
  return line ? `${name}: ${line.length > 160 ? `${line.slice(0, 157)}…` : line}` : `${name} couldn't write it.`;
}

// The line when every CLI tried failed: the first one's reason, and who else was tried.
export function allFailed(errors) {
  const list = (errors ?? []).filter((x) => x && x.cli);
  if (!list.length) return "No agent CLI to write it with. Install Claude, Codex, Antigravity or Pi.";
  const first = draftError(list[0].cli, list[0].error);
  const others = list.slice(1).map((x) => PR_DRAFTER_NAMES[x.cli] ?? x.cli);
  return others.length ? `${first} (${others.join(", ")} couldn't either.)` : first;
}

// A link clicked in the preview: only https opens (in the browser); anything else is refused, with
// its scheme for the notice.
export function previewLink(url) {
  const s = String(url ?? "").trim();
  if (/^https:\/\/[^\s"'`<>\\]+$/i.test(s) && s.length <= 2048) return { open: s };
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  return { blocked: m ? `${m[1].slice(0, 24).toLowerCase()}:` : s.startsWith("#") ? "#" : "other" };
}

// What a Markdown preview shows for blank text (mdpreview.js).
export const PREVIEW_EMPTY = "Nothing to preview yet.";
