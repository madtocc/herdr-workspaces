// A workspace's own files from the switcher menu: its instructions (AGENTS.md, or the file its
// "instructions" names), its brief (BRIEF.md) and Add rule…, which puts one line into a workspace's
// instructions or into the Herdr guide every agent gets (~/.herdr/AGENTS.md). The rules, without
// imports, so `node` can test them.

// Where a rule goes: "workspace" is the workspace's instructions file (def.instructions, as
// herdr-ws-agent reads it), "global" the Herdr guide. A workspace whose file doesn't read (error)
// or that's gone has no instructions to write: null.
export function rulePath(target, def, home) {
  if (target === "global") return `${home}/.herdr/AGENTS.md`;
  if (!def || def.error) return null;
  return def.instructions || (def.dir ? `${def.dir}/AGENTS.md` : null);
}

// The workspace's three files the menu opens: the instructions, the brief, the guide.
export function wsFilePath(which, def, home) {
  if (which === "guide") return `${home}/.herdr/AGENTS.md`;
  if (!def || def.error || !def.dir) return null;
  if (which === "instructions") return rulePath("workspace", def, home);
  if (which === "brief") return `${def.dir}/BRIEF.md`;
  return null;
}

// The rule as typed: line ends made "\n", blank lines at either end and trailing spaces gone, no
// more than one blank line in a row, and a list mark it was typed with taken off (Add rule adds its
// own). Blank: null.
export function ruleText(raw) {
  const lines = String(raw ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+$/, ""));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return null;
  const out = [];
  for (const l of lines) if (l.trim() || out[out.length - 1] !== "") out.push(l.trim() ? l : "");
  out[0] = out[0].trim().replace(/^(?:[-*+]|\d+[.)])(?:\s+|$)/, "");
  if (!out[0]) return out.length > 1 ? ruleText(out.slice(1).join("\n")) : null;
  return out.join("\n");
}

// The rule as a Markdown list item: "- " before its first line, its other lines indented two
// spaces under it (a blank line stays blank), so a rule of several lines stays one item.
export function ruleBullet(rule) {
  return rule.split("\n").map((l, i) => (i === 0 ? `- ${l}` : l ? `  ${l}` : "")).join("\n");
}

const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t#]*$/;
// A code fence as CommonMark has it: three or more backticks or tildes after up to three spaces. It's
// closed only by the same character, at least as many, with nothing after them but spaces.
// A fence may also open right after a list item's mark ("- ```sh", as Add rule writes a rule that
// starts with one); its close is then a line of its own, indented under the item.
const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;
const ITEM_FENCE = /^[ \t]{0,3}(?:[-*+]|\d+[.)])[ \t]+(`{3,}|~{3,})(.*)$/;
const ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/;

// A list item's line, or a line inside one (indented under it), counting back from line i.
function inList(lines, i) {
  for (let j = i; j >= 0; j--) {
    const l = lines[j];
    if (!l.trim()) return false;
    if (ITEM.test(l)) return true;
    if (!/^[ \t]/.test(l)) return false;
  }
  return false;
}

// One line's step through code fences: open ({ ch, len }, or null for none) before the line, the
// same after it. An opening fence may follow a list item's mark (no backtick in a backtick fence's
// words); only a line of the same character, at least as long and with nothing after it, closes.
export function fenceStep(open, l) {
  if (!open) {
    const m = FENCE.exec(l) ?? ITEM_FENCE.exec(l);
    return m && (m[1][0] === "~" || !m[2].includes("`")) ? { ch: m[1][0], len: m[1].length } : null;
  }
  const m = FENCE.exec(l);
  return m && m[1][0] === open.ch && m[1].length >= open.len && !m[2].trim() ? null : open;
}

// The fence still open after these lines ({ ch, len }), or null. A list item's lines are indented two
// spaces, which a fence allows.
export function openFence(lines) {
  let open = null;
  for (const l of lines) open = fenceStep(open, l);
  return open;
}

// The text with the rule added. Under a "## Rules" heading (any level from # to ######, any case)
// when there is one outside a code block: at the end of that section, before the next heading of
// its level or above. Else at the end of the file. Joined to a list that ends there, else a blank
// line apart. What was there stays as it was, but for blank lines at the very end; the text keeps
// its line ends (CRLF stays CRLF; a UTF-8 BOM stays first) and ends in one line break. A rule that
// opens a code fence gets it closed, so later rules never land inside it. A blank rule: null.
export function appendRule(text, raw) {
  const rule = ruleText(raw);
  if (!rule) return null;
  let src = String(text ?? "");
  const bom = src.startsWith("\uFEFF") ? "\uFEFF" : "";
  if (bom) src = src.slice(1);
  const eol = /\r\n/.test(src) ? "\r\n" : "\n";
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const item = ruleBullet(rule).split("\n");
  // The rule's own lines, before ruleBullet put "- " in front of the first.
  const left = openFence(rule.split("\n"));
  if (left) item.push(`  ${left.ch.repeat(left.len)}`);
  // The Rules section: its heading's line and level, and where it ends (the next heading at or above it).
  let start = -1, level = 0, end = lines.length, fence = null;
  for (let i = 0; i < lines.length; i++) {
    // A line that opens, closes or is inside a fence is no heading.
    const was = fence;
    fence = fenceStep(fence, lines[i]);
    if (was || fence) continue;
    const h = HEADING.exec(lines[i]);
    if (!h) continue;
    if (start < 0) {
      if (/^rules$/i.test(h[2].trim())) { start = i; level = h[1].length; }
    } else if (h[1].length <= level) { end = i; break; }
  }
  // The last line with something on it, in the section (or the file).
  let last = (start >= 0 ? end : lines.length) - 1;
  const floor = start >= 0 ? start : -1;
  while (last > floor && !lines[last].trim()) last--;
  const joined = last > floor && last !== start && inList(lines, last);
  const before = lines.slice(0, last + 1);
  const gap = last < 0 ? [] : joined ? [] : [""];
  const after = start >= 0 && end < lines.length ? ["", ...lines.slice(end)] : [];
  // After the section: its own lines from the next heading on, as they were.
  const out = [...before, ...gap, ...item, ...after];
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return bom + out.join(eol) + eol;
}

// What a new instructions file starts with: the comment the switcher writes in a new workspace's
// AGENTS.md (herdr-ws-agent leaves comments out, so it costs the agents nothing).
export function instructionsStarter(name) {
  return `<!-- What every agent (Claude, Codex, Antigravity, Pi) started in the ${name} workspace is told,
     on top of each repo's own CLAUDE.md / AGENTS.md. Write below this comment;
     the comment itself is not sent. Applies to agents started after you save. -->
`;
}

// What a new brief starts with: a comment saying what it's for (an empty brief adds nothing).
export function briefStarter(name) {
  return `<!-- Where the work in the ${name} workspace stands right now: what happened lately, what's
     open, what waits on someone. Kept by whatever knows (an automation, a script, you).
     An agent started with no preset gets it whole; a preset's agent is told where it is.
     Write below this comment; the comment itself is not sent. -->
`;
}

// Where Files puts the cursor in a file that says nothing yet (only comments and blank lines, as a
// starter does): its last line, below the comment, so it opens in Source ready to write (a line
// sends Markdown to Source). A file with words of its own: null (Files opens it as it likes).
export function editLine(text) {
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  if (t.replace(/<!--[\s\S]*?(?:-->|$)/g, "").trim()) return null;
  return t.split("\n").length;
}

// The ask for Files (shared "workspaces.files.open"): the file beside the shown terminal, in its
// workspace's folder (root), so the tree shows AGENTS.md, BRIEF.md and workspace.jsonc together.
// A file outside that folder (an "instructions" path elsewhere) opens in its own folder. line: where
// the cursor goes (editLine()), null for none.
export function filesAsk(path, dir, now, id, line = null) {
  const inside = typeof dir === "string" && dir && path.startsWith(`${dir.replace(/\/+$/, "")}/`);
  return { id, path, isDir: false, line: Number.isInteger(line) && line > 0 ? line : null, col: null, on: null, placement: "beside", root: inside ? dir.replace(/\/+$/, "") : null, at: now };
}

// The ask list (shared "workspaces.files.open"): newest last, none older than 15 s, 64 at most,
// as every other mod pushes to it.
export function pushFilesAsk(queue, ask, now) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000);
  return [...list, ask].slice(-64);
}

const baseName = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop() || String(p ?? "");

// The menu's rows for a workspace's files: { label, hint, tip }. tilde: a path as ~/…. brief:
// true when BRIEF.md is there, false when it isn't, null while that's unknown (the hint then
// names the file).
export function fileRows(def, brief, tilde) {
  const instr = rulePath("workspace", def, "");
  if (!instr) return null;
  const briefPath = `${def.dir}/BRIEF.md`;
  return {
    instructions: {
      label: "Instructions",
      hint: baseName(instr),
      tip: `${tilde(instr)}: what every agent started in ${def.name} is told. Opens in Files.`,
    },
    brief: brief === false
      ? { label: "Brief", hint: "none yet", tip: `No brief yet: makes ${tilde(briefPath)} and opens it in Files. Where ${def.name}'s work stands right now; an agent started with no preset gets it whole.` }
      : { label: "Brief", hint: "BRIEF.md", tip: `${tilde(briefPath)}: where ${def.name}'s work stands right now. Opens in Files.` },
    rule: {
      label: "Add rule…",
      hint: "",
      tip: `One line for every agent's instructions: ${def.name}'s ${baseName(instr)}, or the Herdr guide every workspace gets`,
    },
  };
}

// Add rule's target chips: [{ key, label }], This workspace first when there is one (and it's the
// default), then All workspaces.
export function ruleTargets(def) {
  const own = rulePath("workspace", def, "");
  return [
    ...(own ? [{ key: "workspace", label: `${def.name} · ${baseName(own)}` }] : []),
    { key: "global", label: "All workspaces" },
  ];
}

// The line under the chips: which file it goes into and who reads it.
export function ruleWhere(target, def, home, tilde) {
  const path = rulePath(target, def, home);
  if (!path) return "";
  return target === "global"
    ? `Goes into ${tilde(path)}, the Herdr guide: every agent Herdr starts gets it while the guide is on.`
    : `Goes into ${tilde(path)}: every agent started in ${def.name} gets it.`;
}

// The toast once it's saved: which file, first (a toast shows two lines of its body). command: the
// switcher command that opens the file in Files. away: the switcher's sidebar copy isn't running
// (shared "workspaces.switcher.alive"), so Herdr would refuse that command: no click, and no words
// promising one.
export function ruleToast(target, def, path, tilde, away = false) {
  const global = target === "global";
  return {
    title: global ? "Added a rule to the Herdr guide" : `Added a rule to ${def.name}'s ${baseName(path)}`,
    body: `${tilde(path)} · new agents get it.${away ? "" : " Click to open it."}`,
    level: "info",
    command: away ? null : global ? "ws-switcher.guide" : `ws-switcher.instructions/${def.id}`,
  };
}

// A switcher command that opens one of these files: "instructions/<id>", "brief/<id>", "guide".
// { which, id } or null. The id must be a workspace's (ids is the list): it goes into a path.
export function fileCommand(c, ids) {
  if (c === "guide") return { which: "guide", id: null };
  const m = /^(instructions|brief)\/([^/]+)$/.exec(String(c ?? ""));
  if (!m || !(ids ?? []).includes(m[2])) return null;
  return { which: m[1], id: m[2] };
}
