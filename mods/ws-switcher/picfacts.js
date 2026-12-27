// Pictures from a phone as an agent gets them: what stands behind the text of the message they came with, and the way back
// from an agent's own file to what was written. No imports: the phone's worker and the process that reads conversations use it.
//
// Each is `@<path>` on a line of its own. All four agents read it. Claude Code attaches it by itself and asks nothing, where a
// bare path asks first with its stock settings; the others open it with a tool. On a small model Codex and Pi often leave such a
// line alone and say that they can't see any picture (seen with Codex 0.180.0, 3 of 19 opened it, and Pi 1.6.0, 2 of 8 behind a
// turn without tools), so these two are told which tool to call: then nearly all do.
//
// Only a whole line with a name that Herdr gave, in Herdr's own folder, is ever taken for one. Any other path stays text.

const CUE = { codex: "Call view_image on each of these files first:", pi: "Call read on each of these files first:" }; // one that changes: the old one stays in WAS, older conversations have it
const WAS = [];
const CUES = [...Object.values(CUE), ...WAS];
const NAME = { claude: "claude", "claude-code": "claude", codex: "codex", agy: "agy", antigravity: "agy", pi: "pi" };
const FILE = "(p[0-9a-f]{10})/([0-9a-f]{16})\\.(png|jpg)";

const nameOf = (app) => (Object.hasOwn(NAME, app ?? "") ? NAME[app] : null);
const quoted = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

// Whether this agent takes pictures, by the name of its program.
export const takes = (app) => nameOf(app) !== null;

// The text that goes in. files: their whole paths, in their order. A text of only blanks is none.
export function withPictures(app, text, files) {
  if (!files.length) return text;
  const cue = CUE[nameOf(app)];
  return [...(text.trim() ? [text] : []), ...(cue ? [cue] : []), ...files.map((f) => `@${f}`)].join("\n");
}

// Its way back: { text, files: [{ path, phone, pic, kind }] }. folder: where Herdr keeps them. Several messages that an agent
// read as one have such lines in the middle, too.
export function picturesIn(text, folder) {
  if (!folder || !text.includes(folder)) return { text, files: [] };
  const line = new RegExp(`^\\s*@(${quoted(folder)}/${FILE})\\s*$`), files = [], out = [];
  for (const l of text.split("\n")) {
    const [, path, phone, pic, kind] = line.exec(l) ?? [];
    if (!path) { out.push(l); continue; }
    files.push({ path, phone, pic, kind });
    if (CUES.includes(out.at(-1)?.trim())) out.pop();
  }
  return { text: files.length ? out.join("\n") : text, files };
}

// Without a tail that's only the beginning of what stands before a picture's own name: `<cue> @<folder>/` or `@<folder>/`, broken
// off anywhere by the "…". Compared without blanks, since a folder's name may have some.
function uncut(text, folder) {
  if (!text.endsWith("…")) return text;
  const bare = (s) => s.replace(/\s+/g, ""), body = text.slice(0, -1), wholes = ["", ...CUES].map((c) => bare(`${c}@${folder}/`)), far = body.length - 2 * Math.max(...wholes.map((w) => w.length));
  for (const m of body.matchAll(/(?<!\S)\S/g)) if (m.index >= far && wholes.some((w) => w.startsWith(bare(body.slice(m.index))))) return body.slice(0, m.index);
  return text;
}

// The same for words that were put on one line, wrapped on a screen or cut with "…": without the pictures' paths.
export function unpictured(text, folder) {
  if (!folder || !(text?.includes("@") || text?.endsWith("…"))) return text;
  const loose = (s) => [...s.replace(/\s+/g, "")].map(quoted).join("\\s*"), cue = `(?:${CUES.map(loose).join("|")})`;
  const some = (one, n) => `(?:\\s*${one}){0,${n}}`;
  const out = uncut(text, folder).replace(new RegExp(`(?:${cue}\\s*)?@${loose(folder)}(?:\\s*/\\s*p${some("[0-9a-f]", 10)}(?:\\s*/${some("[0-9a-f]", 16)}(?:\\s*\\.${some("[a-z]", 3)})?)?)?(?:…$)?`, "g"), "");
  return out === text ? text : out.replace(new RegExp(`\\s*${cue}\\s*$`), "").replace(/[ \t]{2,}/g, " ").trim();
}
