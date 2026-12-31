// Which files tell agents what to do: a save from a phone takes Face ID or a fingerprint for these, each time. When it isn't
// sure, it's one of them: the price is one Face ID too many. No imports.

const low = (s) => String(s ?? "").normalize("NFC").toLowerCase();
const parts = (path) => low(path).split("/").filter((n) => n && n !== ".");

// A file by its own name, .markdown and .txt as .md.
const NAME = /^(?:agents|agent|claude|gemini|codex|copilot-instructions|skill|memory|pr|brief|llms|llms-full|(?:agents|claude)\..+|.+\.(?:instructions|prompt))\.md$/;
export const isName = (name) => NAME.test(low(name).replace(/\.(?:markdown|txt)$/, ".md"));
// A folder whose files agents read by themselves. One that begins with a dot is a tool's.
const FOLDERS = new Set(["rules", "skills", "skill", "agents", "commands", "prompts", "presets", "instructions", "automations", "workflows", "memory", "hooks"]);
const isFolder = (name) => name.startsWith(".") || FOLDERS.has(name);

// asked: the path the phone named; path: the one it leads to, both in their place. up: that place's own folders, from the workspace's
// root on. real: the file's real path. texts: the real paths of what the workspaces' settings name; named: of what an AGENTS.md or
// CLAUDE.md on the way leads to or takes in. sure: false while one of these isn't known. The first that fits, or null.
export function steers({ asked, path, up = "", real, texts = [], named = [], sure = true }) {
  const all = [asked, path, real].map(parts);
  if (all.some((p) => isName(p.at(-1) ?? ""))) return "name";
  if ([...parts(up), ...all[0].slice(0, -1), ...all[1].slice(0, -1)].some(isFolder)) return "folder";
  const at = low(real);
  if ([...texts, ...named].some((p) => low(p) === at)) return "named";
  return sure ? null : "unsure";
}

// What a text for agents may take in with @path (Claude's form), as it's written there: more than it does rather than less, so also in
// a code block, and each with and without what may be only the sentence's end behind it.
export function takesIn(text) {
  const out = new Set();
  for (const [, word] of String(text).matchAll(/@((?:\\.|[^\s\\])+)/gu)) {
    const p = word.replace(/\\(.)/gu, "$1");
    for (const w of [p, p.replace(/#.*$/u, ""), p.split(/[`"'<>()[\]{}|,;*]/u, 1)[0]]) for (const x of [w, w.replace(/[.:!?_]+$/u, "")]) if (x) out.add(x);
  }
  return [...out];
}
