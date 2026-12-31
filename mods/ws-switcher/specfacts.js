// Specs: Decisions. The rules herdr-ws-spec (bin/herdr-ws-spec) reads and writes decisions by,
// with no imports but runonfacts.js (what a build runs on), so `node` can test them. Nothing here touches the disk or runs git: the CLI
// hands it file text and git's answers.
//
// A decision is a Markdown file in a decisions folder: a repo's (docs/adr by default, per repo in
// workspace.jsonc's "decisions"."folders") or the workspace's own ("dir"). It's read as it was
// written, with front matter or without (a status line, bold bullets). Its id comes from its file
// name and its title line, kept as written (ADR-004 stays three digits), and carries its home:
// api/ADR-004 for the repo api, acme/ADR-004 for the workspace acme. What Herdr keeps beside the
// files (covers proposed and accepted, who proposed and accepted a file with no front matter) is
// .herdr.json in the same folder; a file's own front matter wins over it.

import { RUN_KEYS, NO_RUN, hasRun, agentKey, readRun } from "./runonfacts.js";
import * as K from "./knobs.js";

// ---------------------------------------------------------------------------------------------
// JSONC (workspace.jsonc, settings.jsonc)

// The text with // and /* */ comments blanked to spaces (line breaks kept), strings untouched, so
// indexes into it are indexes into the text.
export function blankComments(text) {
  const s = String(text ?? "");
  let out = "";
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else if (s.startsWith("//", i)) {
      let e = s.indexOf("\n", i);
      if (e < 0) e = s.length;
      out += " ".repeat(e - i);
      i = e;
    } else if (s.startsWith("/*", i)) {
      let e = s.indexOf("*/", i + 2);
      e = e < 0 ? s.length : e + 2;
      out += s.slice(i, e).replace(/[^\n]/g, " ");
      i = e;
    } else { out += c; i++; }
  }
  return out;
}

// JSON with comments and trailing commas. Throws as JSON.parse does.
export function parseJsonc(text) {
  const b = blankComments(text);
  let out = "";
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      out += b.slice(i, j + 1);
      i = j;
    } else if (c === ",") {
      let j = i + 1;
      while (j < b.length && /\s/.test(b[j])) j++;
      if (b[j] !== "}" && b[j] !== "]") out += c;
    } else out += c;
  }
  return JSON.parse(out);
}

// The master switch: the "specs" experiment in ~/.herdr/settings.jsonc (Settings > Experimental).
// Off unless it's true; no file, or one that can't be read, leaves it off, as every experiment.
// ("features": { "specs" } is no longer read: Specs moved to Experimental before it was released.)
export function masterOn(settingsText) {
  if (settingsText == null || !String(settingsText).trim()) return false;
  try { return parseJsonc(settingsText)?.experimental?.specs === true; } catch { return false; }
}

// The settings file is there but isn't JSONC: Specs counts as off, and says why.
export function masterBroken(settingsText) {
  if (settingsText == null || !String(settingsText).trim()) return false;
  try { parseJsonc(settingsText); return false; } catch { return true; }
}
export const MASTER_BROKEN = "Specs counts as off: ~/.herdr/settings.jsonc isn't valid JSONC. Fix the file (Settings > Experimental shows it), with \"experimental\": { \"specs\": true } in it.";

// What the CLI and the view say while the master switch is off.
export const MASTER_OFF = "Specs is off: it's experimental. Turn it on in Settings > Experimental, or set \"experimental\": { \"specs\": true } in ~/.herdr/settings.jsonc.";

// ---------------------------------------------------------------------------------------------
// The workspace's "decisions" block

export const DEFAULT_FOLDER = "docs/adr";
export const ACCEPT_MODES = ["you", "agent"];
export const KEEP_MODES = ["in", "out"];
// How a spec of two slices or more is built (the gear's Build style row, "buildStyle" in the block):
// one slice at a time, each reviewed before the ones that wait for it (the default), or together on one branch.
export const BUILD_STYLES = ["slices", "together"];

// What workspace.jsonc says about Specs. cfg: the parsed file. at: { id, wsDir, root, home }.
// No block: off. A block that isn't an object, or an accept/keep Herdr doesn't know: on with the
// defaults, and configError says what's wrong.
export function readBlock(cfg, at = {}) {
  const raw = cfg && typeof cfg === "object" ? cfg.decisions : undefined;
  if (raw === undefined) return { on: false };
  const errors = [];
  const ok = raw !== null && typeof raw === "object" && !Array.isArray(raw);
  if (!ok) errors.push('"decisions" isn\'t an object');
  const b = ok ? raw : {};
  let accept = "you", keep = "in";
  if (b.accept !== undefined) {
    if (ACCEPT_MODES.includes(b.accept)) accept = b.accept;
    else errors.push(`"accept" is ${JSON.stringify(b.accept)}, not "you" or "agent"`);
  }
  if (b.keep !== undefined) {
    if (KEEP_MODES.includes(b.keep)) keep = b.keep;
    else errors.push(`"keep" is ${JSON.stringify(b.keep)}, not "in" or "out"`);
  }
  const folders = {};
  if (b.folders !== undefined) {
    if (b.folders && typeof b.folders === "object" && !Array.isArray(b.folders)) {
      for (const [k, v] of Object.entries(b.folders)) {
        if (typeof v === "string" && v.trim()) folders[k] = v.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
        else errors.push(`"folders"."${k}" isn't a folder`);
      }
    } else errors.push('"folders" isn\'t an object');
  }
  let dir = `${at.wsDir ?? ""}/decisions`, dirRaw = null;
  if (b.dir !== undefined) {
    if (typeof b.dir === "string" && b.dir.trim()) {
      dirRaw = b.dir.trim();
      dir = resolveDir(dirRaw, at);
    } else errors.push('"dir" isn\'t a folder');
  }
  // Build 2: the workspace's specs and documents folders, "specs" and "docs" beside the decisions
  // folder unless the block names them (relative to the root, or any path).
  const beside = dir.replace(/\/+[^/]*$/, "") || "/";
  const extra = {};
  for (const k of ["specs", "docs"]) {
    extra[`${k}Dir`] = `${beside === "/" ? "" : beside}/${k}`;
    if (b[k] === undefined) continue;
    if (typeof b[k] === "string" && b[k].trim()) extra[`${k}Dir`] = resolveDir(b[k].trim(), at);
    else errors.push(`"${k}" isn't a folder`);
  }
  // Maps: the workspace's own architecture maps, in its folder's maps/ unless the block names another
  // ("maps", relative to the root, or any path). Rendered copies stay in the workspace folder's maps/.rendered.
  extra.mapsDir = `${at.wsDir ?? ""}/maps`;
  if (b.maps !== undefined) {
    if (typeof b.maps === "string" && b.maps.trim()) extra.mapsDir = resolveDir(b.maps.trim(), at);
    else errors.push('"maps" isn\'t a folder');
  }
  // "agents": this workspace's own picks for the spec and decision presets (the gear's Only in <name>):
  // { agent, model, effort }, agent one of the four (null: the preset's own), model and effort a word or null;
  // and for who builds cards together ("build", the board's start dialog): { preset, agent }, one of them named,
  // with its { on, model, effort }, as ~/.herdr/settings.jsonc's "build" holds it (BUILD_PICK). One of those three that
  // can't be used isn't a mistake of the block: the pick says why (bad) and a new pick writes over it.
  // agentsUnread: the picks that are there but can't be read (said on their rows; the default starts).
  const agents = { spec: null, decision: null, build: null }, unread = [];
  if (b.agents !== undefined) {
    if (!b.agents || typeof b.agents !== "object" || Array.isArray(b.agents)) { errors.push('"agents" isn\'t an object'); unread.push("spec", "decision", "build"); }
    else for (const [k, v] of Object.entries(b.agents)) {
      const p = k === "build" ? BUILD_PICK(v) : AGENT_PICK(v, at.efforts);
      if (!(k in agents)) errors.push(`"agents"."${k}" isn't one Herdr knows ("spec", "decision" or "build")`);
      else if (p.error) { errors.push(`"agents"."${k}" ${p.error}`); unread.push(k); }
      else agents[k] = p.pick;
    }
  }
  extra.agents = agents;
  if (unread.length) extra.agentsUnread = unread;
  // "on": false turns Specs off for the workspace with the block kept (Turn on brings the same choices back).
  let on = true;
  if (b.on !== undefined) {
    if (typeof b.on === "boolean") on = b.on;
    else if (/^(true|false)$/i.test(String(b.on).trim())) errors.push(`"on" is ${JSON.stringify(b.on)} in quotes: write "on": ${String(b.on).trim().toLowerCase()} without them${String(b.on).trim().toLowerCase() === "false" ? " to turn Specs off" : ""}`);
    else errors.push(`"on" is ${JSON.stringify(b.on)}, not true or false`);
  }
  // "buildStyle": any other value, or none, reads as "slices" (never a mistake: the gear can always set it again).
  const buildStyle = b.buildStyle === "together" ? "together" : "slices";
  return { on, ...(on ? {} : { kept: true }), accept, keep, buildStyle, folders, dir, dirRaw, ...extra, ...(errors.length ? { configError: errors.join("; ") } : {}) };
}

// A workspace's own pick as the block holds it: { pick } or { error } (words after its key).
export const PICK_AGENTS = ["claude", "codex", "agy", "pi"];
// A model's name, as okModel (ws-specs/prdrafter.js) has it for the pick for every workspace: a letter or
// digit first (never read as a flag), at most 120 characters.
const PICK_WORD = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,119}$/;
// efforts: { agent: [levels] } (knobs.js' KNOBS, which the command hands in); an effort is then checked
// against the named agent's levels, or against all of them for the preset's own agent. Without it, a word.
export function AGENT_PICK(v, efforts = null) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "isn't an object with agent, model and effort" };
  const agent = v.agent ?? null, model = v.model ?? null, effort = v.effort ?? null;
  if (agent !== null && !PICK_AGENTS.includes(agent)) return { error: `names the agent ${JSON.stringify(agent)}, not one of ${PICK_AGENTS.join(", ")}` };
  if (model !== null && !(typeof model === "string" && PICK_WORD.test(model))) return { error: `has a model ${JSON.stringify(model)} that isn't a model's name` };
  if (effort !== null && !(typeof effort === "string" && /^[a-z]{1,20}$/.test(effort))) return { error: `has an effort ${JSON.stringify(effort)} that isn't a level` };
  if (effort !== null && efforts) {
    const levels = agent ? efforts[agent] ?? [] : [...new Set(Object.values(efforts).flat())];
    if (!levels.includes(effort)) return { error: `has the effort ${JSON.stringify(effort)}, not one of ${agent ? `${agent}'s` : "the agents'"} levels (${levels.join(", ")})` };
  }
  return { pick: { agent, model, effort } };
}

// Who builds cards together, as a workspace's block holds it ("agents": { "build": … }): the shape of
// ~/.herdr/settings.jsonc's "build" (ws-board/buildfacts.js parseBuildPick): { preset: <name> } or
// { agent: <key> }, the other null or left out, and what it runs on ("on", "model", "effort": runonfacts.js, null or left
// out for Default). A name: any text without control characters, at most 120 (a preset is named after its file).
// { pick: { preset, agent, on, model, effort } }, with bad in the pick (why) and Default as its run when one of those
// three can't be used; or { error }. own: the agent the preset's command runs, when it's known (presetAgent).
const BUILD_NAME = /^(?=.*\S)[^\u0000-\u001f\u007f]{1,120}$/;
export function BUILD_PICK(v, own = null) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "isn't an object with a preset or an agent" };
  const extra = Object.keys(v).filter((k) => k !== "preset" && k !== "agent" && !RUN_KEYS.includes(k));
  if (extra.length) return { error: `has ${extra.map((k) => JSON.stringify(k)).join(", ")}, which a pick of who builds doesn't take (a preset or an agent)` };
  const preset = v.preset ?? null, agent = v.agent ?? null;
  for (const [k, x] of [["preset", preset], ["agent", agent]]) if (x !== null && !(typeof x === "string" && BUILD_NAME.test(x))) return { error: `has ${k} ${JSON.stringify(x)}, which isn't a name` };
  if ((preset === null) === (agent === null)) return { error: "names neither a preset nor an agent, or both" };
  const { run, bad } = readRun(v, { kind: preset !== null ? "preset" : "agent", name: preset ?? agent, own });
  return { pick: { preset, agent, ...run, ...(bad ? { bad } : {}) } };
}
// The agent a preset file's command runs, whichever it is (readRun refuses an effort for one that takes none), null for
// a file without a command: past env, VAR=x,
// the launcher and the launcher's own options, as the board reads it (ws-board/buildfacts.js buildOwn).
export function presetAgent(text) {
  const line = splitFront(text)?.head.split(/\r?\n/).find((l) => /^\s*command\s*:/.test(l));
  const w = K.words(line ? line.slice(line.indexOf(":") + 1).trim() : "");
  let i = w[0] === "env" ? 1 : 0;
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i] ?? "")) i++;
  if (/(^|[\\/])herdr-ws-agent$/.test(w[i] ?? "")) i++;
  while (/^--(account|remote|model|effort|instructions|task)$/.test(w[i] ?? "")) i += 2;
  return agentKey(K.programOf(w.slice(i))) || null;
}
// The block's value for a pick of who builds, "preset:<name>" or "agent:<key>" (the dialog's id): null when it isn't one.
export function buildBlockValue(id) {
  const m = /^(preset|agent):(.+)$/s.exec(String(id ?? ""));
  if (!m || !BUILD_NAME.test(m[2])) return null;
  return { preset: m[1] === "preset" ? m[2] : null, agent: m[1] === "agent" ? m[2] : null };
}

// Is Specs on for a workspace, by its parsed workspace.jsonc: the one rule for the command, the switcher's
// defs (the view, the tab bar, the bell, the telling) and so the launcher. A block that is there and not
// "on": false; a mistaken block counts as on (with the defaults), as readBlock says.
export const blockOn = (cfg) => readBlock(cfg).on === true;


// "dir": ~ or absolute as written, else under the workspace's root.
export function resolveDir(d, at = {}) {
  const home = at.home ?? "";
  let p = d === "~" ? home : d.startsWith("~/") ? home + d.slice(1) : d;
  if (!p.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(p)) p = `${(at.root ?? "").replace(/\/+$/, "")}/${p.replace(/^\.\/+/, "")}`;
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

// A repo's name: the basename of its path as workspace.jsonc lists it.
export const repoName = (path) => String(path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// A repo's decisions folder, relative to its checkout.
export const repoFolder = (block, name) => block?.folders?.[name] ?? DEFAULT_FOLDER;

// workspace.jsonc's text with the decisions block added (keep: "out" adds that line), the rest of
// the file as it was: comments, trailing commas and the other keys' text. Returns { text } with
// the new text, { text: same, already: true } when there's a block already, or { error } when the
// file can't be changed safely (it doesn't parse, isn't an object, or the edit doesn't read back).
export function withDecisionsBlock(text, { keep = "in" } = {}) {
  const s = String(text ?? "");
  let was;
  try { was = parseJsonc(s); } catch (e) { return { error: `doesn't parse: ${e.message}` }; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return { error: "isn't an object" };
  if (Object.prototype.hasOwnProperty.call(was, "decisions")) return { text: s, already: true };
  const b = blankComments(s);
  const open = b.search(/\S/), close = b.search(/\}\s*$/);
  if (open < 0 || b[open] !== "{" || close < 0) return { error: "isn't an object" };
  // The last thing in the object before its }: a value, a trailing comma, or the { itself.
  let last = close - 1;
  while (last > open && /\s/.test(b[last])) last--;
  const comma = b[last] === "{" || b[last] === "," ? "" : ",";
  // Indent as the file's first key is.
  const m = /\n([ \t]+)"/.exec(s.slice(open, close));
  const ind = m ? m[1] : "  ";
  const value = keep === "out" ? `{ "keep": "out" }` : "{}";
  const between = s.slice(last + 1, close).replace(/[ \t\r\n]+$/, "");
  const next = `${s.slice(0, last + 1)}${comma}${between}\n${ind}"decisions": ${value}\n${s.slice(close)}`;
  let now;
  try { now = parseJsonc(next); } catch { return { error: "the edit wouldn't read back" }; }
  const { decisions, ...rest } = now;
  if (JSON.stringify(rest) !== JSON.stringify(was)) return { error: "the edit wouldn't read back" };
  if (JSON.stringify(decisions) !== (keep === "out" ? '{"keep":"out"}' : "{}")) return { error: "the edit wouldn't read back" };
  return { text: next };
}

// The members of the object whose { is at b[open] (b: blankComments' text): [{ key, keyAt, at, end }]
// (at/end: the value's first index and one past its last), and close, the index of its }. null when
// it isn't an object that reads to its end.
export function objectMembers(b, open) {
  if (b[open] !== "{") return null;
  const skipWs = (i) => { while (i < b.length && /\s/.test(b[i])) i++; return i; };
  const strEnd = (i) => { let j = i + 1; while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1; return j < b.length ? j + 1 : -1; };
  const valueEnd = (i) => {
    if (b[i] === '"') return strEnd(i);
    if (b[i] === "{" || b[i] === "[") {
      let depth = 0;
      for (let j = i; j < b.length; j++) {
        if (b[j] === '"') { j = strEnd(j) - 1; if (j < 0) return -1; continue; }
        if (b[j] === "{" || b[j] === "[") depth++;
        else if (b[j] === "}" || b[j] === "]") { depth--; if (depth === 0) return j + 1; }
      }
      return -1;
    }
    let j = i;
    while (j < b.length && !/[\s,}\]]/.test(b[j])) j++;
    return j > i ? j : -1;
  };
  const out = [];
  let i = skipWs(open + 1);
  for (;;) {
    if (b[i] === "}") return { members: out, close: i, open };
    if (b[i] !== '"') return null;
    const ke = strEnd(i);
    if (ke < 0) return null;
    let key;
    try { key = JSON.parse(b.slice(i, ke)); } catch { return null; }
    let j = skipWs(ke);
    if (b[j] !== ":") return null;
    j = skipWs(j + 1);
    const end = valueEnd(j);
    if (end < 0) return null;
    out.push({ key, keyAt: i, at: j, end });
    i = skipWs(end);
    if (b[i] === ",") i = skipWs(i + 1);
  }
}

// workspace.jsonc's text with one key of its "decisions" block set (the gear in Specs: "keep",
// "accept"), the rest of the file as it was: comments, trailing commas, the other keys and the
// block's other keys. A key that's there gets its value replaced where it stands; one that isn't is
// added as the block's last. { text } (same text and already: true when it holds that value), or
// { error } when it can't be done safely: the file doesn't parse, has no decisions block, the block
// isn't an object, or the edit doesn't read back as exactly that one change.
export function withBlockValue(text, key, value, fmt = JSON.stringify) {
  const s = String(text ?? "");
  let was;
  try { was = parseJsonc(s); } catch (e) { return { error: `doesn't parse: ${e.message}` }; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return { error: "isn't an object" };
  const blk = was.decisions;
  if (blk === undefined) return { error: "has no decisions block", off: true };
  if (!blk || typeof blk !== "object" || Array.isArray(blk)) return { error: "has a decisions block that isn't an object" };
  if (blk[key] === value) return { text: s, already: true };
  const b = blankComments(s);
  const root = objectMembers(b, b.search(/\S/));
  if (!root) return { error: "its structure couldn't be followed", unsafe: true };
  const dm = root.members.filter((m) => m.key === "decisions").pop();
  const block = dm ? objectMembers(b, dm.at) : null;
  if (!block) return { error: "its decisions block couldn't be followed", unsafe: true };
  // The file's own line ends (CRLF stays CRLF).
  const eol = s.includes("\r\n") ? "\r\n" : "\n";
  const v = fmt(value);
  const hit = block.members.filter((m) => m.key === key).pop();
  let next;
  if (hit) next = s.slice(0, hit.at) + v + s.slice(hit.end);
  else {
    const open = dm.at, close = block.close;
    const kv = `${JSON.stringify(key)}: ${v}`;
    const oneLine = !s.slice(open, close).includes("\n");
    // The last thing before the block's }: a value, a trailing comma, or the { itself.
    let last = close - 1;
    while (last > open && /\s/.test(b[last])) last--;
    if (oneLine) {
      if (b[last] === "{") next = s.slice(open + 1, close).trim() ? `${s.slice(0, open + 1)} ${kv},${s.slice(open + 1)}` : `${s.slice(0, open)}{ ${kv} }${s.slice(close + 1)}`;
      else next = `${s.slice(0, last + 1)}${b[last] === "," ? "" : ","} ${kv}${b[last] === "," ? "," : ""}${s.slice(last + 1)}`;
    } else {
      // Indent as the block's first key is; else two more than the line its } is on.
      const first = block.members[0];
      const lineStart = (i) => s.lastIndexOf("\n", i - 1) + 1;
      const ind = first ? s.slice(lineStart(first.keyAt), first.keyAt).replace(/\S.*$/, "") : `${s.slice(lineStart(close), close).replace(/\S.*$/, "")}  `;
      if (b[last] === "{") next = `${s.slice(0, open + 1)}${eol}${ind}${kv}${s.slice(open + 1)}`;
      else {
        // After the rest of the last value's line when that rest is blank or a // comment, so the comment
        // stays with its value; else (a /* comment */ that runs on) right after the value.
        let nl = s.indexOf("\n", last);
        if (nl > 0 && s[nl - 1] === "\r") nl--;
        const rest = nl >= 0 && nl < close ? s.slice(last + 1, nl) : null;
        const at = rest !== null && /^[\s,]*(\/\/.*)?$/.test(rest) ? nl : last + 1;
        next = `${s.slice(0, last + 1)}${b[last] === "," ? "" : ","}${s.slice(last + 1, at)}${eol}${ind}${kv}${b[last] === "," ? "," : ""}${s.slice(at)}`;
      }
    }
  }
  let now;
  try { now = parseJsonc(next); } catch { return { error: "the edit wouldn't read back", unsafe: true }; }
  const { decisions: nd, ...rest } = now;
  const { decisions: od, ...wasRest } = was;
  const { [key]: got, ...ndRest } = nd ?? {};
  const { [key]: _old, ...odRest } = od;
  if (JSON.stringify(got) !== JSON.stringify(value) || JSON.stringify(rest) !== JSON.stringify(wasRest) || JSON.stringify(ndRest) !== JSON.stringify(odRest)) return { error: "the edit wouldn't read back", unsafe: true };
  return { text: next };
}

// workspace.jsonc's text with one key of its "decisions" block taken out (set style same: "buildStyle"), with its line
// and the comment lines just above it only when they name the key (its own comment; a heading over the keys after it
// stays), every other line as it was. { text } (same text and already: true when the
// key isn't there), or { error } as withBlockValue's (unsafe: true when the edit wouldn't read back as that one change).
export function withoutBlockValue(text, key) {
  const s = String(text ?? "");
  let was;
  try { was = parseJsonc(s); } catch (e) { return { error: `doesn't parse: ${e.message}` }; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return { error: "isn't an object" };
  const blk = was.decisions;
  if (blk === undefined) return { error: "has no decisions block", off: true };
  if (!blk || typeof blk !== "object" || Array.isArray(blk)) return { error: "has a decisions block that isn't an object" };
  if (blk[key] === undefined) return { text: s, already: true };
  const b = blankComments(s);
  const root = objectMembers(b, b.search(/\S/));
  const dm = root ? root.members.filter((m) => m.key === "decisions").pop() : null;
  const block = dm ? objectMembers(b, dm.at) : null;
  if (!block) return { error: "its decisions block couldn't be followed", unsafe: true };
  const want = JSON.parse(JSON.stringify(was));
  delete want.decisions[key];
  const next = removeMember(s, b, block, key, (text) => text.includes(key));
  let got;
  try { got = parseJsonc(next); } catch { return { error: "the edit wouldn't read back", unsafe: true }; }
  if (JSON.stringify(got) !== JSON.stringify(want)) return { error: "the edit wouldn't read back", unsafe: true };
  return { text: next };
}

// A value written into workspace.jsonc on one line, as a person would: { "agent": "codex", "model": null }.
export function jsonInline(v) {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const parts = Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${jsonInline(x)}`);
    return parts.length ? `{ ${parts.join(", ")} }` : "{}";
  }
  return JSON.stringify(v);
}

// This workspace's own agent pick in the decisions block ("agents": { "spec": {…}, "decision": {…} }, the
// gear's Only in <name>): set (value { agent, model, effort }) or taken out (value undefined), the rest of
// the file as it was. The "agents" object is added as the block's last key when there's none; a pick is
// replaced where it stands, added as the object's last, or its line taken out. { text } (already: true
// when nothing changes), or { error } (unsafe: true when the edit wouldn't read back as that one change).
// "build" (value { preset, agent, on, model, effort }): a pick that's there gets its values one by one, so its comments
// stay; "on", "model" and "effort" aren't added to one without them while all three are null (Default).
export function withBlockAgent(text, which, value) {
  const s = String(text ?? "");
  let was;
  try { was = parseJsonc(s); } catch (e) { return { error: `doesn't parse: ${e.message}` }; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return { error: "isn't an object" };
  const blk = was.decisions;
  if (blk === undefined) return { error: "has no decisions block", off: true };
  if (!blk || typeof blk !== "object" || Array.isArray(blk)) return { error: "has a decisions block that isn't an object" };
  const agents = blk.agents;
  if (agents !== undefined && (!agents || typeof agents !== "object" || Array.isArray(agents))) return { error: "has an \"agents\" in its decisions block that isn't an object" };
  const now = agents?.[which];
  const there = which === "build" && value !== undefined && now && typeof now === "object" && !Array.isArray(now);
  if (which === "build" && value !== undefined) {
    const kept = { ...NO_RUN, ...value }, out = there ? { ...now } : {};
    for (const k of ["preset", "agent", ...RUN_KEYS]) if (!RUN_KEYS.includes(k) || hasRun(kept) || k in out) out[k] = kept[k] ?? null;
    value = out;
  }
  if (value === undefined ? now === undefined : JSON.stringify(now) === JSON.stringify(value)) return { text: s, already: true };
  // What the file must read as afterwards: only that one pick changed.
  const want = JSON.parse(JSON.stringify(was));
  if (value === undefined) delete want.decisions.agents[which];
  else { want.decisions.agents ??= {}; want.decisions.agents[which] = value; }
  let next;
  const emptied = value === undefined && Object.keys(agents ?? {}).length === 1;
  if (emptied) delete want.decisions.agents;
  if (agents === undefined) {
    const r = withBlockValue(s, "agents", { [which]: value }, jsonInline);
    if (r.error) return r;
    next = r.text;
  } else {
    const b = blankComments(s);
    const root = objectMembers(b, b.search(/\S/));
    const dm = root ? root.members.filter((m) => m.key === "decisions").pop() : null;
    const block = dm ? objectMembers(b, dm.at) : null;
    const am = block ? block.members.filter((m) => m.key === "agents").pop() : null;
    const obj = am ? objectMembers(b, am.at) : null;
    if (!obj) return { error: "its agents couldn't be followed", unsafe: true };
    // The last pick out: "agents" goes with it.
    if (there) {
      next = s;
      for (const [k, v] of Object.entries(value)) {
        if (JSON.stringify(now[k]) === JSON.stringify(v)) continue;
        const pick = memberAt(next, ["decisions", "agents", which]);
        if (!pick) return { error: "its agents couldn't be followed", unsafe: true };
        next = setMember(next, pick.b, pick.open, pick.obj, k, jsonInline(v));
      }
    } else next = emptied ? removeMember(s, b, block, "agents") : value === undefined ? removeMember(s, b, obj, which) : setMember(s, b, am.at, obj, which, jsonInline(value));
  }
  let got;
  try { got = parseJsonc(next); } catch { return { error: "the edit wouldn't read back", unsafe: true }; }
  if (JSON.stringify(got) !== JSON.stringify(want)) return { error: "the edit wouldn't read back", unsafe: true };
  return { text: next };
}

// The object at a path of keys in a JSONC text: { b: its text with comments blanked, open: its {, obj: objectMembers'
// answer }, null when it can't be followed.
function memberAt(text, keys) {
  const b = blankComments(text);
  let open = b.search(/\S/), obj = objectMembers(b, open);
  for (const k of keys) {
    const m = obj?.members.filter((x) => x.key === k).pop();
    if (!m) return null;
    open = m.at;
    obj = objectMembers(b, open);
  }
  return obj ? { b, open, obj } : null;
}

// An object's member set to v (its text): replaced where it stands, else added as the last, in the
// object's own layout (one line or one per line). open: the object's {; obj: objectMembers' answer.
function setMember(s, b, open, obj, key, v) {
  const hit = obj.members.filter((m) => m.key === key).pop();
  if (hit) return s.slice(0, hit.at) + v + s.slice(hit.end);
  const close = obj.close, eol = s.includes("\r\n") ? "\r\n" : "\n";
  const kv = `${JSON.stringify(key)}: ${v}`;
  let last = close - 1;
  while (last > open && /\s/.test(b[last])) last--;
  if (!s.slice(open, close).includes("\n")) {
    // Only comments inside: the pick after them, before the }.
    if (b[last] === "{") return s.slice(open + 1, close).trim() ? `${s.slice(0, close).replace(/\s*$/, "")} ${kv} ${s.slice(close)}` : `${s.slice(0, open)}{ ${kv} }${s.slice(close + 1)}`;
    return `${s.slice(0, last + 1)}${b[last] === "," ? "" : ","} ${kv}${b[last] === "," ? "," : ""}${s.slice(last + 1)}`;
  }
  const lineStart = (i) => s.lastIndexOf("\n", i - 1) + 1;
  const first = obj.members[0];
  const ind = first ? s.slice(lineStart(first.keyAt), first.keyAt).replace(/\S.*$/, "") : `${s.slice(lineStart(close), close).replace(/\S.*$/, "")}  `;
  // Only comments (or nothing) inside: the pick on a line of its own after them, before the }'s line.
  if (b[last] === "{") { let at = s.lastIndexOf("\n", close - 1); if (at > 0 && s[at - 1] === "\r") at--; return `${s.slice(0, at)}${eol}${ind}${kv}${s.slice(at)}`; }
  let nl = s.indexOf("\n", last);
  if (nl > 0 && s[nl - 1] === "\r") nl--;
  const rest = nl >= 0 && nl < close ? s.slice(last + 1, nl) : null;
  const at = rest !== null && /^[\s,]*(\/\/.*)?$/.test(rest) ? nl : last + 1;
  return `${s.slice(0, last + 1)}${b[last] === "," ? "" : ","}${s.slice(last + 1, at)}${eol}${ind}${kv}${b[last] === "," ? "," : ""}${s.slice(at)}`;
}

// An object's member taken out (the last of that key), its comma with it: the one after it, or, for the
// object's last member, the one before it. Standing alone on its line(s), the whole line goes, with a comment
// at its end and the comment lines just above it (that pick's own). obj: objectMembers' answer. ownComment: when
// given, those comment lines go only when they are the key's own (ownComment(their text) is true); else they stay.
function removeMember(s, b, obj, key, ownComment = null) {
  const i = obj.members.map((m) => m.key).lastIndexOf(key);
  if (i < 0) return s;
  const hit = obj.members[i], prev = obj.members[i - 1] ?? null, last = i === obj.members.length - 1;
  const lineStart = (k) => s.lastIndexOf("\n", k - 1) + 1;
  let end = hit.end, j = end;
  while (j < obj.close && /\s/.test(b[j])) j++;
  const commaAfter = b[j] === "," ? j : -1;
  if (commaAfter >= 0) end = commaAfter + 1;
  // The comma before it, when it is the last (the one after the member before it).
  let commaBefore = -1;
  if (last && prev) { let k = prev.end; while (k < hit.keyAt && /\s/.test(b[k])) k++; if (b[k] === ",") commaBefore = k; }
  let from = hit.keyAt, to = end;
  let le = s.indexOf("\n", end);
  if (le < 0 || le > obj.close) le = -1;
  const before = s.slice(lineStart(hit.keyAt), hit.keyAt), after = le >= 0 ? s.slice(end, le).replace(/\r$/, "") : null;
  if (!before.trim() && after !== null && /^\s*(\/\/.*)?$/.test(after)) {
    from = lineStart(hit.keyAt);
    to = le + 1;
    // Comment lines just above it, down to the member before it or the object's {.
    const floor = prev ? prev.end : obj.open ?? 0;
    while (from > 0) {
      const up = lineStart(from - 1);
      if (up <= floor) break; // the line with the member before it, or with the {
      if (!/^\s*\/\/.*$/.test(s.slice(up, from - 1).replace(/\r$/, ""))) break;
      from = up;
    }
    // Not the key's own (a heading over the keys after it too): the comment lines stay.
    if (ownComment && from < lineStart(hit.keyAt) && !ownComment(s.slice(from, lineStart(hit.keyAt)))) from = lineStart(hit.keyAt);
  } else {
    while (to < s.length && s[to] === " ") to++;
  }
  let next = s.slice(0, from) + s.slice(to);
  if (commaBefore >= 0 && commaAfter < 0) next = next.slice(0, commaBefore) + next.slice(commaBefore + 1);
  return next;
}

// The first bare word standing where a value goes (after : , or [) that isn't true, false, null or a
// number, in comments-blanked text: { word, line, at }, or null. A bare word before a : is a key (its
// own message), not counted.
function badValue(b) {
  const t = b.replace(/"(?:[^"\\]|\\.)*"/g, (m) => `"${" ".repeat(m.length - 2)}"`);
  const re = /([:,[]\s*)([^\s"{}[\],:]+)/g;
  for (let m; (m = re.exec(t));) {
    const word = m[2], at = m.index + m[1].length;
    if (/^(true|false|null|-?\d+(\.\d+)?([eE][+-]?\d+)?)$/.test(word)) continue;
    if (/^\s*:/.test(t.slice(at + word.length))) continue;
    return { word: word.length > 30 ? `${word.slice(0, 29)}…` : word, line: t.slice(0, at).split("\n").length, at };
  }
  return null;
}

// Why a workspace.jsonc doesn't parse, in words: { line, what } (line: 1-based, or null), or null when
// it parses. From JSON.parse's message on the text with its comments blanked (so positions are the
// file's own), with the common mistakes said plainly: a missing comma names what it should follow.
export function jsoncProblem(text) {
  const s = String(text ?? "");
  try { parseJsonc(s); return null; } catch (e) {
    const msg = String(e?.message ?? e);
    const b = blankComments(s);
    let pos = null;
    const p = /position (\d+)/.exec(msg);
    if (p) pos = Number(p[1]);
    else { const lc = /line (\d+) column (\d+)/.exec(msg); if (lc) { const lines = s.split("\n"); pos = lines.slice(0, Number(lc[1]) - 1).reduce((a, l) => a + l.length + 1, 0) + Number(lc[2]) - 1; } }
    // parseJsonc drops trailing commas before parsing, so its positions can run short of the file's:
    // map them back the same way it drops them.
    if (pos !== null) {
      const map = [];
      for (let i = 0; i < b.length; i++) {
        if (b[i] === '"') { let j = i + 1; while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1; for (let k = i; k <= j && k < b.length; k++) map.push(k); i = j; continue; }
        if (b[i] === ",") { let j = i + 1; while (j < b.length && /\s/.test(b[j])) j++; if (b[j] === "}" || b[j] === "]") continue; }
        map.push(i);
      }
      pos = pos < map.length ? map[pos] : b.length;
    }
    const line = pos === null ? null : s.slice(0, pos).split("\n").length;
    // What came last before the mistake: the last line with something on it, trimmed.
    const before = pos === null ? "" : (b.slice(0, pos).split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "").replace(/,$/, "");
    const cut = (x) => (x.length > 40 ? `${x.slice(0, 39)}…` : x);
    let what;
    let at = line;
    // The last character with something before pos, and the one before it (commas too many).
    const prevAt = (i) => { let j = i - 1; while (j >= 0 && /\s/.test(b[j])) j--; return j; };
    const p1 = pos === null ? -1 : prevAt(pos);
    const lineOf = (i) => b.slice(0, i).split("\n").length;
    // A value that isn't one (tru, a word without quotes): Node names no position, so look for it.
    const bad = /Unexpected token|is not valid JSON/.test(msg) && !/property name/.test(msg) ? badValue(b) : null;
    // A comma too many: ",," (parseJsonc drops the second as a trailing one, so Node then sees "," before } or a key).
    const extra = /,\s*,/.exec(b.replace(/"(?:[^"\\]|\\.)*"/g, (m) => " ".repeat(m.length)));
    if (/non-whitespace character after JSON/.test(msg)) what = "there's more after its last }: a } too many, or text after the end";
    else if (extra && (pos === null || Math.abs(pos - extra.index) < 40 || /property name|Unexpected token ','/.test(msg))) {
      what = "a comma too many";
      at = lineOf(extra.index + extra[0].length - 1);
      pos ??= extra.index;
    } else if (bad) { what = `${bad.word} isn't a value: put text in "double quotes", or write true, false, null or a number`; at = bad.line; pos ??= bad.at; }
    else if (pos !== null && pos >= b.trimEnd().length) what = "it ends too soon: a } or ] is missing";
    else if (/Expected ',' or '[}\]]' after/.test(msg) && before) {
      what = `a comma is missing after ${cut(before)}`;
      // The comma goes on the line that thing ends on.
      at = b.slice(0, pos).trimEnd().split("\n").length;
    }
    else if (/Unexpected end of JSON input|Unexpected end/.test(msg)) what = "it ends too soon: a } or ] is missing";
    else if (/Unterminated string|Bad control character/.test(msg)) what = "a string isn't closed with its \"";
    else if (/Expected double-quoted property name|property name/.test(msg)) what = "a key needs \"double quotes\"";
    else what = msg.replace(/\s*(in JSON )?at position \d+.*$/, "").replace(/\s*\(line \d+ column \d+\)$/, "").replace(/^JSON\.parse: /, "") || "it can't be read";
    return { line: pos === null ? null : at, what };
  }
}

// ---------------------------------------------------------------------------------------------
// Which files, and their ids

// Not decisions: _*.md, README.md, index.md, and anything that isn't .md.
export function isDecisionFile(name) {
  const n = String(name);
  return /\.md$/i.test(n) && !n.startsWith("_") && !n.startsWith(".") && !/^(readme|index)\.md$/i.test(n);
}
// The folder's template: an underscore file with "template" in its name (_TEMPLATE.md).
export const isTemplateFile = (name) => /^_.*template.*\.md$/i.test(String(name));

// The id a file name gives: ADR-004-queue.md is ADR-004, 0004-queue.md is 0004 (a number alone).
export function idFromName(name) {
  const n = String(name).replace(/\.md$/i, "");
  const m = /^([A-Za-z]+-\d+)(?=$|[-_. ])/.exec(n) || /^(\d+)(?=$|[-_. ])/.exec(n);
  return m ? m[1] : null;
}

// A title line: "# ADR-004 — Title", "# ADR-004: Title", "# ADR-004 - Title", "# 4. Title",
// or "# Title". { id, title } (id null when the line names none).
export function parseTitleLine(line) {
  const t = String(line ?? "").replace(/^#+\s*/, "").trim();
  let m = /^([A-Za-z]+-\d+)\s*(?:[—–:]|\s-\s|-\s|\s-)\s*(.*)$/.exec(t);
  if (m) return { id: m[1], title: m[2].trim() };
  m = /^([A-Za-z]+-\d+)$/.exec(t);
  if (m) return { id: m[1], title: "" };
  m = /^(\d+)\s*(?:[.:—–]|\s-\s)\s*(.*)$/.exec(t);
  if (m) return { id: m[1], title: m[2].trim() };
  return { id: null, title: t };
}

// An id Herdr puts in instructions and command lines: letters, digits, . _ -, starting with a letter or digit.
export const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// A title as agents are shown it: one line, at most 120 characters.
export function shortTitle(t, max = 120) {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

// A bare number is ADR-<number> as written: 0004 is ADR-0004.
export const fullLocal = (id) => (/^\d+$/.test(String(id)) ? `ADR-${id}` : String(id));

// Do a file name's id and a title line's id name the same decision? Same text (case aside), or a
// bare number on one side that's the other's number (adr-tools' "# 4. Title" in 0004-title.md).
export function sameId(a, b) {
  if (!a || !b) return true;
  if (String(a).toLowerCase() === String(b).toLowerCase()) return true;
  const num = (x) => /^\d+$/.test(x) ? x : null;
  const tail = (x) => (/-(\d+)$/.exec(x) || [])[1] ?? null;
  const na = num(a), nb = num(b);
  if (na && nb) return Number(na) === Number(nb);
  if (na) return tail(b) !== null && (tail(b) === na || Number(tail(b)) === Number(na) && !/^0/.test(na));
  if (nb) return tail(a) !== null && (tail(a) === nb || Number(tail(a)) === Number(nb) && !/^0/.test(nb));
  return false;
}

// ---------------------------------------------------------------------------------------------
// Statuses

// The first word Herdr reads, and what it means.
export const STATUS_WORDS = {
  proposed: "proposed", accepted: "accepted", deferred: "deferred",
  declined: "declined", rejected: "declined",
  replaced: "replaced", superseded: "replaced", deprecated: "replaced",
};
export const STATUSES = ["proposed", "accepted", "deferred", "declined", "replaced"];

// A status value's first word, its status, and the prose after it.
export function readStatus(value) {
  const v = String(value ?? "").trim();
  const m = /^\**\s*([A-Za-z][A-Za-z-]*)/.exec(v);
  const word = m ? m[1].toLowerCase() : "";
  return { word, status: STATUS_WORDS[word] ?? null, text: v };
}

// "superseded by [ADR-011](ADR-011-outbox.md)": the link's text and target, or a bare id after "by".
export function readReplacedBy(value) {
  const v = String(value ?? "");
  let m = /\bby\s+\[([^\]]+)\]\(([^)\s]+)\)/i.exec(v);
  if (m) return { text: m[1].trim(), file: m[2].trim() };
  m = /\bby\s+`?([A-Za-z0-9/_-]+-\d+)`?/i.exec(v);
  if (m) return { text: m[1], file: null };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Front matter (simple YAML: key: value, lists as "- item" lines or [a, b])

export function splitFront(text) {
  const s = String(text ?? "");
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(s);
  if (!m) return null;
  return { head: m[1], body: s.slice(m[0].length), end: m[0].length };
}

function yamlScalar(raw) {
  let v = String(raw ?? "").trim();
  if (v.startsWith('"')) { try { return JSON.parse(v.replace(/\s+#.*$/, "")); } catch { return v.slice(1, v.lastIndexOf('"') > 0 ? v.lastIndexOf('"') : undefined); } }
  if (v.startsWith("'")) { const e = v.indexOf("'", 1); return (e > 0 ? v.slice(1, e) : v.slice(1)).replace(/''/g, "'"); }
  const hash = v.search(/(^|\s)#/);
  if (hash >= 0) v = v.slice(0, hash).trim();
  if (v === "" || v === "null" || v === "~") return null;
  return v;
}

// A card's text with its front matter's status set: every "status:" line there (the board reads
// the first, parseFront the last), inside the front matter only. null when there's none to set.
export function withCardStatus(text, status) {
  const s = String(text ?? "");
  const open = /^---[ \t]*\r?\n/.exec(s);
  const fm = splitFront(s);
  if (!open || !fm) return null;
  const lines = fm.head.split(/\n/);
  // Every status line: the board reads the first, parseFront the last.
  let n = 0;
  for (let i = 0; i < lines.length; i++) if (/^status\s*:/.test(lines[i])) { lines[i] = `status: ${status}${lines[i].endsWith("\r") ? "\r" : ""}`; n++; }
  if (!n) return null;
  return s.slice(0, open[0].length) + lines.join("\n") + s.slice(open[0].length + fm.head.length);
}

export function parseFront(head) {
  const out = {};
  const lines = String(head ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = m[1], rest = m[2];
    const inline = /^\[(.*)\]\s*(#.*)?$/.exec(rest.trim());
    if (inline) { out[key] = inline[1].split(",").map(yamlScalar).filter((x) => x != null && x !== ""); continue; }
    if (yamlScalar(rest) === null && i + 1 < lines.length && /^\s*-\s/.test(lines[i + 1])) {
      const list = [];
      while (i + 1 < lines.length && /^\s*-\s/.test(lines[i + 1])) list.push(yamlScalar(lines[++i].replace(/^\s*-\s/, "")));
      out[key] = list.filter((x) => x != null && x !== "");
      continue;
    }
    out[key] = yamlScalar(rest);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// One decision file

// A body's status line: the `status:` value of a "- **Status:** x", "- Status: x", "**Status:** x"
// or "Status: x" line, or the first line under a "## Status" heading. { index, line, label, value }
// where label is the line up to the value, so a rewrite keeps it byte for byte.
export function findStatusLine(body) {
  const lines = String(body ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = /^(\s*(?:[-*]\s+)?(?:\*\*|__)?status(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*)(.*?)(\r?)$/i.exec(l);
    if (m) return { index: i, line: l, label: m[1], value: m[2], cr: m[3] };
    if (/^#{1,6}\s+status\s*$/i.test(l.trim())) {
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].trim()) continue;
        if (/^#/.test(lines[j])) break;
        const n = /^(\s*(?:[-*]\s+)?)(.*?)(\r?)$/.exec(lines[j]);
        return { index: j, line: lines[j], label: n[1], value: n[2], cr: n[3] };
      }
    }
  }
  return null;
}

// A bullet or line "Label: value" in the body (Replaces, Date…), value as written.
function bodyField(body, label) {
  const re = new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*|__)?${label}(?:\\*\\*|__)?\\s*:\\s*(?:\\*\\*|__)?\\s*(.*?)\\s*$`, "i");
  for (const l of String(body ?? "").split(/\r?\n/)) { const m = re.exec(l); if (m) return m[1]; }
  return null;
}

// The first heading line (# …) of a body.
function titleLineOf(body) {
  for (const l of String(body ?? "").split(/\r?\n/)) {
    if (/^#\s/.test(l)) return l;
    if (/^#{2,}\s/.test(l)) return null;
  }
  return null;
}

// A decision file, read: { localId, title, status, statusWord, statusText, front (or null),
// covers, replaces, replacedBy {text, file} | null, proposed_by, …, error }. error says why it
// can't be read (then the rest is whatever was found). name: the file's name; text: its text.
export function parseDecision(name, text) {
  const s = String(text ?? "");
  const fm = splitFront(s);
  const front = fm ? parseFront(fm.head) : null;
  const body = fm ? fm.body : s;
  const fromName = idFromName(name);
  const tl = titleLineOf(body);
  const fromTitle = tl ? parseTitleLine(tl) : { id: null, title: "" };
  // Front matter that opens on the first line and never closes: the file can't be read as meant.
  const unclosed = !fm && /^---[ \t]*\r?\n/.test(s);
  const out = {
    name, front: front ? true : false, localId: null, title: "", status: null, statusWord: "", statusText: "",
    covers: [], replaces: null, replacedBy: null,
    proposed_by: null, proposed_at: null, accepted_by: null, accepted_at: null, card: null, error: null,
  };
  // The id: front matter's, else the title line's, else the file name's; written as a full id
  // (api/ADR-0003) it's the part after the slash.
  let fmId = front?.id ? String(front.id) : null;
  if (fmId && fmId.includes("/")) fmId = fmId.slice(fmId.lastIndexOf("/") + 1);
  const ids = [fmId, fromTitle.id, fromName].filter(Boolean);
  out.localId = ids.length ? fullLocal(fmId ?? (fromTitle.id && !/^\d+$/.test(fromTitle.id) ? fromTitle.id : fromName ?? fromTitle.id)) : null;
  out.title = (front?.title ? String(front.title) : "") || fromTitle.title || String(name).replace(/\.md$/i, "").replace(/^([A-Za-z]+-)?\d+[-_ ]*/, "").replace(/[-_]+/g, " ").trim();
  if (unclosed) {
    out.error = "The front matter that opens on line 1 never closes (no second --- line)";
  } else if (fromName && fromTitle.id && !sameId(fromName, fromTitle.id)) {
    out.error = `The file name says ${fullLocal(fromName)} and its title line says ${fullLocal(fromTitle.id)}`;
  } else if (fmId && fromName && !sameId(fromName, fmId)) {
    out.error = `The file name says ${fullLocal(fromName)} and its front matter says ${fmId}`;
  } else if (!out.localId) {
    out.error = "Neither its file name nor its title line has an id (ADR-0001 or 0001)";
  } else if (!SAFE_ID.test(out.localId)) {
    out.error = `Its id ${JSON.stringify(out.localId.slice(0, 40))} isn't one Herdr can use (letters, digits, . _ -)`;
  }
  // The status.
  let value = null;
  if (front && front.status != null) value = String(front.status);
  else { const line = findStatusLine(body); if (line) value = line.value; }
  if (value == null || !String(value).trim()) {
    out.error ??= "It has no status line";
  } else {
    const st = readStatus(value);
    out.statusWord = st.word;
    out.statusText = st.text;
    out.status = st.status;
    if (!st.status) out.error ??= `Its status word "${st.word || st.text}" isn't one Herdr knows (proposed, accepted, deferred, declined, replaced)`;
  }
  if (out.status === "replaced") out.replacedBy = readReplacedBy(value);
  if (front) {
    out.covers = Array.isArray(front.covers) ? front.covers.map(String) : front.covers ? [String(front.covers)] : [];
    out.replaces = front.replaces ? String(front.replaces) : null;
    if (front.replaced_by) out.replacedBy = { text: String(front.replaced_by), file: null };
    for (const k of ["proposed_by", "proposed_at", "accepted_by", "accepted_at", "card"]) out[k] = front[k] != null ? String(front[k]) : null;
  } else {
    const r = bodyField(body, "replaces");
    if (r) out.replaces = (/\[([^\]]+)\]/.exec(r) || [null, r])[1].replace(/`/g, "").trim();
  }
  return out;
}

// The body a detail shows: front matter and the title line out, trimmed.
export function bodyText(text) {
  const fm = splitFront(text);
  const body = fm ? fm.body : String(text ?? "");
  const lines = body.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim());
  if (i >= 0 && /^#\s/.test(lines[i])) lines.splice(i, 1);
  return lines.join("\n").trim();
}

// ---------------------------------------------------------------------------------------------
// .herdr.json

export function parseHerdrJson(text) {
  if (text == null) return { decisions: {} };
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== "object" || Array.isArray(j)) return { decisions: {}, error: "it isn't a JSON object" };
    const d = j.decisions && typeof j.decisions === "object" && !Array.isArray(j.decisions) ? j.decisions : {};
    return { decisions: d };
  } catch (e) { return { decisions: {}, error: String(e.message ?? e) }; }
}

export function herdrJsonText(decisions) {
  return JSON.stringify({ version: 1, decisions }, null, 2) + "\n";
}

// One entry's covers split into accepted (in force for check) and proposed (waiting for the person).
export function coversOf(entry) {
  const list = Array.isArray(entry?.covers) ? entry.covers.filter((c) => c && typeof c.glob === "string") : [];
  return {
    accepted: list.filter((c) => c.state === "accepted").map((c) => c.glob),
    proposed: list.filter((c) => c.state !== "accepted").map((c) => ({ glob: c.glob, why: c.why ?? null, by: c.by ?? null, at: c.at ?? null })),
  };
}

// A decision's covers: its file's covers: and the paths accepted in Herdr (.herdr.json entry), once each,
// the file's first. The paths proposed in Herdr and not covered already wait for the person, whether or not
// the file names covers. repo: a repo decision's repo, whose name before a glob (api:src/**) is the same
// path as without it. coversFrom: "file", "herdr", "both" or null.
export function decisionCovers(fileCovers, entry, repo = null) {
  const file = Array.isArray(fileCovers) ? fileCovers.filter((g) => typeof g === "string" && g) : [];
  const hc = coversOf(entry);
  const keys = new Set(file.map((g) => ownGlob(g, repo)));
  const herdr = [];
  for (const g of hc.accepted) { const k = ownGlob(g, repo); if (!keys.has(k)) { keys.add(k); herdr.push(g); } }
  const covers = [...file, ...herdr];
  return {
    covers,
    coversFrom: file.length && herdr.length ? "both" : file.length ? "file" : herdr.length ? "herdr" : null,
    proposedCovers: hc.proposed.filter((p, i, a) => !keys.has(ownGlob(p.glob, repo)) && a.findIndex((x) => ownGlob(x.glob, repo) === ownGlob(p.glob, repo)) === i),
  };
}
// A glob as its repo decision reads it: without its own repo's name in front (api:src/** in api is src/**).
export function ownGlob(g, repo = null) {
  if (!repo) return String(g);
  const s = splitGlob(g);
  return s.repo === repo ? s.glob : String(g);
}

// Entries for one decision from more than one .herdr.json (its folder's, and the workspace folder's
// by full id): covers joined (accepted wins over proposed for one glob), other fields first found.
export function mergeEntries(...entries) {
  const got = entries.filter((e) => e && typeof e === "object");
  if (!got.length) return null;
  const out = {};
  const covers = new Map();
  for (const e of got) {
    for (const [k, v] of Object.entries(e)) if (k !== "covers" && out[k] == null && v != null) out[k] = v;
    for (const c of Array.isArray(e.covers) ? e.covers : []) {
      if (!c || typeof c.glob !== "string") continue;
      const had = covers.get(c.glob);
      if (!had || (had.state !== "accepted" && c.state === "accepted")) covers.set(c.glob, c);
    }
  }
  out.covers = [...covers.values()];
  return out;
}

// The entry with these globs proposed (once each; one already there keeps its state).
export function proposeCovers(entry, globs, { why, by, at }) {
  const e = { ...(entry ?? {}) };
  const list = Array.isArray(e.covers) ? [...e.covers] : [];
  for (const g of globs) if (!list.some((c) => c.glob === g)) list.push({ glob: g, state: "proposed", why: why ?? null, by: by ?? null, at });
  e.covers = list;
  return e;
}
export function acceptCovers(entry, { by, at, globs = null }) {
  const e = { ...(entry ?? {}) };
  e.covers = (Array.isArray(e.covers) ? e.covers : []).map((c) =>
    c.state !== "accepted" && (!globs || globs.includes(c.glob)) ? { ...c, state: "accepted", accepted_by: by, accepted_at: at } : c);
  return e;
}
export function dropCover(entry, glob) {
  const e = { ...(entry ?? {}) };
  const before = Array.isArray(e.covers) ? e.covers : [];
  e.covers = before.filter((c) => c.glob !== glob);
  return { entry: e, dropped: before.length - e.covers.length };
}

// ---------------------------------------------------------------------------------------------
// Globs: ** any folders, * within one name, ? one character. A glob with none of them names a file
// or a folder (and everything under it). A workspace decision's glob names its repo: api:src/**.

// Each glob's pattern is made once (a map's components try every decision's globs on each file under them).
const GLOB_CACHE = new Map();
export function globRegex(glob) {
  const key = String(glob);
  let re = GLOB_CACHE.get(key);
  if (!re) { re = globPattern(key); if (GLOB_CACHE.size < 5000) GLOB_CACHE.set(key, re); }
  return re;
}
function globPattern(glob) {
  const g = String(glob).replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
  if (!/[*?]/.test(g)) {
    const p = g.replace(/\/+$/, "").replace(/[.+^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${p}(?:/.*)?$`);
  }
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      i++;
      if (g[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

// A glob's repo and its glob inside it: "api:src/**" is { repo: "api", glob: "src/**" }.
export function splitGlob(g) {
  const m = /^([A-Za-z0-9._-]+):(?!\/\/)(.+)$/.exec(String(g));
  return m && !/^[A-Za-z]$/.test(m[1]) ? { repo: m[1], glob: m[2] } : { repo: null, glob: String(g) };
}

// Does a decision cover this file? repo: the file's repo name; rel: its path in the repo (/ apart).
// A repo decision covers its own repo's files; a workspace decision the repo each glob names.
export function covers(decision, repo, rel) {
  const path = String(rel).replace(/\\/g, "/").replace(/^\.\/+/, "");
  for (const raw of decision.covers ?? []) {
    const { repo: named, glob } = splitGlob(raw);
    const home = decision.repo ? decision.repo : named;
    if (decision.repo && named && named !== decision.repo) continue;
    if (!home || home !== repo) continue;
    if (globRegex(glob).test(path)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Numbering a new decision

// The next id in a folder: the prefix and width its ids use (ADR-004 → ADR-005; 0007 → ADR-0008
// in a folder of numbered files), ADR-0001 in an empty folder. ids: the local ids there; names: the
// file names (to name the new file as they are).
export function nextId(ids, names = []) {
  let prefix = "ADR-", width = 4, max = 0, bareNames = false;
  const nums = [];
  for (const id of ids) {
    const m = /^([A-Za-z]+-)?(\d+)$/.exec(String(id));
    if (!m) continue;
    nums.push({ prefix: m[1] ?? "ADR-", digits: m[2] });
  }
  if (nums.length) {
    const count = (f) => nums.reduce((m, n) => m.set(f(n), (m.get(f(n)) ?? 0) + 1), new Map());
    const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
    prefix = top(count((n) => n.prefix));
    width = top(count((n) => n.digits.length));
    max = Math.max(...nums.map((n) => Number(n.digits)));
  }
  const named = names.filter(isDecisionFile);
  if (named.length) bareNames = named.filter((n) => /^\d/.test(n)).length > named.length / 2;
  const digits = String(max + 1).padStart(width, "0");
  return { id: `${prefix}${digits}`, fileId: bareNames ? digits : `${prefix}${digits}` };
}

export function slugOf(title, max = 48) {
  const s = String(title ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cutAtWord(s, max) || "decision";
}
// A hyphenated slug cut to at most max characters at a word's end, never mid-word (one word longer
// than max is cut where it must be).
export function cutAtWord(slug, max) {
  const s = String(slug ?? "");
  if (s.length <= max) return s;
  const end = s.lastIndexOf("-", max);
  return (end > 0 ? s.slice(0, end) : s.slice(0, max)).replace(/-+$/, "");
}

// ---------------------------------------------------------------------------------------------
// Writing a new decision

const today = (at) => String(at).slice(0, 10);

// A new decision's file with front matter (no template in the folder).
export function newFileText({ id, title, by, at, covers = [], replaces = null, card = null, why = null }) {
  const lines = ["---", `id: ${id}`, `title: ${yamlQuote(title)}`, "status: proposed", `proposed_by: ${yamlQuote(by)}`, `proposed_at: ${at}`];
  if (card) lines.push(`card: ${card}`);
  if (covers.length) { lines.push("covers:"); for (const c of covers) lines.push(`  - ${yamlQuote(c)}`); }
  if (replaces) lines.push(`replaces: ${replaces}`);
  // The parts the decision skill names: the decision itself (the paragraph under the front matter,
  // which the view and the pull request read as the decision), Why (--why), What was weighed and What
  // it covers. The paths themselves are covers: above, the list check reads; that part says it in words.
  lines.push("---", "", "The decision: what is chosen, in one or two plain sentences.", "",
    "## Why", "", why ? String(why).trim() : "The facts that made it the right choice here.", "",
    "## What was weighed", "", "- Each alternative a reasonable person could have picked, and in one sentence why it lost.", "",
    "## What it covers", "",
    covers.length ? "Changes to the paths under `covers:` above are checked against it. In a sentence: which part of the code that is."
      : "No paths yet. Add them under `covers:` above (globs inside the repo; `<repo>:<glob>` for a decision kept outside the repos), or leave it uncovered while no code exists for it.", "");
  return lines.join("\n");
}

function yamlQuote(v) {
  const s = String(v ?? "");
  return /^[A-Za-z0-9_./~@(][^:#"'{}\[\]\n]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|-?[0-9.]+)$/i.test(s) ? s : JSON.stringify(s);
}

// A new decision from the folder's template: its title line with the id and title (the template's
// separator kept), its status line set to proposed, its date lines to today, <title> filled in.
export function fromTemplate(template, { id, title, at, replaces = null }) {
  const lines = String(template).replace(/\r\n/g, "\n").split("\n");
  let titled = false, statused = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!titled && /^#\s/.test(l)) {
      const m = /^#\s+\S+?\s*([—–:]|\s-\s)\s*.*$/.exec(l);
      const sep = m ? m[1].trim() : "—";
      lines[i] = `# ${id} ${sep === ":" ? ":" : sep} ${title}`.replace(" : ", ": ");
      titled = true;
      continue;
    }
    if (!statused) {
      const m = /^(\s*(?:[-*]\s+)?(?:\*\*|__)?status(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*)(.*)$/i.exec(l);
      if (m) { lines[i] = `${m[1]}proposed`; statused = true; continue; }
    }
    if (/^(\s*(?:[-*]\s+)?(?:\*\*|__)?date(?:\*\*|__)?\s*:)/i.test(l)) lines[i] = l.replace(/YYYY-MM-DD|\d{4}-\d{2}-\d{2}/, today(at));
    if (replaces && /^(\s*(?:[-*]\s+)?(?:\*\*|__)?(?:related|replaces)(?:\*\*|__)?\s*:)/i.test(l) && /replaces/i.test(l)) lines[i] = l.replace(/:\s*.*$/, `: ${replaces}`);
    lines[i] = lines[i].replace(/<title>/gi, title);
  }
  let text = lines.join("\n");
  if (!titled) text = `# ${id} — ${title}\n\n${text}`;
  if (!statused) text = text.replace(/^(# .*\n)/, `$1\n- **Status:** proposed\n`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// Rewriting a status: the person's own act (accept, decline, reopen, and replaced on the old one
// when its replacement is accepted). Front matter: status, accepted_by and accepted_at (and
// replaced_by) set, the rest as it was. No front matter: only the status line's first word, with
// the date after it ("accepted (2026-12-02)"); the rest of the file byte for byte.
export function rewriteStatus(text, status, { by = null, at, replacedBy = null } = {}) {
  const s = String(text);
  const fm = splitFront(s);
  const date = today(at);
  if (fm) {
    const nl = /\r\n/.test(fm.head) ? "\r\n" : "\n";
    let lines = fm.head.split(/\r?\n/);
    const set = (key, value, after) => {
      const i = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
      if (value == null) { if (i >= 0) lines.splice(i, 1); return; }
      if (i >= 0) {
        const comment = /(\s+#.*)$/.exec(lines[i].slice(lines[i].indexOf(":") + 1));
        lines[i] = `${key}: ${value}${comment && key === "status" ? comment[1] : ""}`;
        return;
      }
      const j = after ? lines.findIndex((l) => new RegExp(`^${after}\\s*:`).test(l)) : -1;
      lines.splice(j >= 0 ? j + 1 : lines.length, 0, `${key}: ${value}`);
    };
    set("status", status);
    if (status === "accepted") { set("accepted_by", yamlQuote(by ?? "you"), "status"); set("accepted_at", date, "accepted_by"); }
    if (status === "proposed") { set("accepted_by", null); set("accepted_at", null); }
    if (status === "replaced" && replacedBy) set("replaced_by", replacedBy.id, "status");
    const closeAt = s.lastIndexOf("---", fm.end - 1);
    return `---${nl}${lines.join(nl)}${nl}${s.slice(closeAt)}`;
  }
  const line = findStatusLine(s);
  if (!line) return null;
  const all = s.split("\n");
  const value = line.value;
  const m = /^(\**\s*)([A-Za-z][A-Za-z-]*)(\s*\(\d{4}-\d{2}-\d{2}\))?(.*)$/.exec(value);
  if (!m) return null;
  const was = m[2];
  let word = status;
  if (/^[A-Z][a-z]/.test(was)) word = word[0].toUpperCase() + word.slice(1);
  else if (/^[A-Z]+$/.test(was) && was.length > 1) word = word.toUpperCase();
  let rest = m[4];
  // An earlier "by [ADR-011](…)" goes when the word changes from replaced.
  if (STATUS_WORDS[was.toLowerCase()] === "replaced") rest = rest.replace(/^\s*by\s+(\[[^\]]*\]\([^)]*\)|`?[A-Za-z0-9/_-]+-\d+`?)/i, "");
  const link = status === "replaced" && replacedBy ? ` by [${replacedBy.id}](${replacedBy.file})` : "";
  all[line.index] = `${line.label}${m[1]}${word}${link} (${date})${rest}${line.cr}`;
  return all.join("\n");
}

// The status line as a file has it (for putting it back later), or null.
export function statusLineOf(text) {
  if (splitFront(text)) return null;
  const line = findStatusLine(text);
  return line ? line.line : null;
}

// An old decision put back in force when the one that replaced it is reopened or declined: only when
// it says it was replaced by byId (a local id). Front matter: status accepted, replaced_by out, the
// rest as it is. A status line: the line as it was before (prior), else its word back to accepted
// with the link and the date the replace wrote taken out. Null when it wasn't replaced by byId.
export function restoreReplaced(text, byId, prior = null) {
  const s = String(text);
  const same = (x) => String(x ?? "").replace(/^.*\//, "").toLowerCase() === String(byId).replace(/^.*\//, "").toLowerCase();
  const fm = splitFront(s);
  if (fm) {
    const front = parseFront(fm.head);
    if (STATUS_WORDS[readStatus(front.status).word] !== "replaced" || !same(front.replaced_by ?? readReplacedBy(front.status)?.text)) return null;
    const nl = /\r\n/.test(fm.head) ? "\r\n" : "\n";
    const lines = fm.head.split(/\r?\n/).filter((l) => !/^replaced_by\s*:/.test(l)).map((l) => {
      if (!/^status\s*:/.test(l)) return l;
      const comment = /(\s+#.*)$/.exec(l.slice(l.indexOf(":") + 1));
      return `status: accepted${comment ? comment[1] : ""}`;
    });
    const closeAt = s.lastIndexOf("---", fm.end - 1);
    return `---${nl}${lines.join(nl)}${nl}${s.slice(closeAt)}`;
  }
  const line = findStatusLine(s);
  if (!line) return null;
  const st = readStatus(line.value);
  if (st.status !== "replaced" || !same(readReplacedBy(line.value)?.text)) return null;
  const all = s.split("\n");
  if (prior != null) { all[line.index] = `${String(prior).replace(/\r$/, "")}${line.cr}`; return all.join("\n"); }
  const m = /^(\**\s*)([A-Za-z][A-Za-z-]*)\s*by\s+(?:\[[^\]]*\]\([^)]*\)|`?[A-Za-z0-9/_-]+-\d+`?)(\s*\(\d{4}-\d{2}-\d{2}\))?(.*)$/i.exec(line.value);
  if (!m) return null;
  let word = "accepted";
  if (/^[A-Z][a-z]/.test(m[2])) word = "Accepted"; else if (/^[A-Z]+$/.test(m[2]) && m[2].length > 1) word = "ACCEPTED";
  all[line.index] = `${line.label}${m[1]}${word}${m[4]}${line.cr}`;
  return all.join("\n");
}

// A declined decision accepted again as it was before a withdrawal took it out (spec put-back): was: { accepted_by,
// accepted_at } as its front matter had them (a key it hadn't stays out), or { line }, its whole status line. Null when
// there's no status to set.
export function acceptedAgain(text, was = {}) {
  const s = String(text);
  const fm = splitFront(s);
  if (!fm) {
    const line = findStatusLine(s);
    if (!line || was.line == null) return null;
    const all = s.split("\n");
    all[line.index] = `${String(was.line).replace(/\r$/, "")}${line.cr}`;
    return all.join("\n");
  }
  const t = rewriteStatus(s, "accepted", { by: was.accepted_by, at: was.accepted_at ?? "" });
  const drop = ["accepted_by", "accepted_at"].filter((k) => was[k] == null);
  if (!drop.length) return t;
  const f2 = splitFront(t), nl = /\r\n/.test(f2.head) ? "\r\n" : "\n";
  const lines = f2.head.split(/\r?\n/).filter((l) => !drop.some((k) => new RegExp(`^${k}\\s*:`).test(l)));
  return `---${nl}${lines.join(nl)}${nl}${t.slice(t.lastIndexOf("---", f2.end - 1))}`;
}

// ---------------------------------------------------------------------------------------------
// Who: an agent and its terminal ("claude t2a"), or "you".

export function programOf(app) {
  const a = String(app ?? "").toLowerCase();
  if (!a) return null;
  if (/claude/.test(a)) return "claude";
  if (/codex/.test(a)) return "codex";
  if (/antigravity|^agy\b|gemini/.test(a)) return "agy";
  if (/^pi\b|pi-coding|\bpi$/.test(a)) return "pi";
  return a.split(/[\s/]/).pop();
}
export const isAgent = (by) => Boolean(by) && String(by).trim() !== "you";

// Whether hc's answer for a terminal (`hc get <t> --json`) is a shell left behind: no agent's report in it (status.app)
// and a shell in front. A shell can't build, so a slice's row naming that terminal has nobody on it (spec list's
// stalled slices, spec start's and spec unstart's look at a row's agent). Anything else in front, a program hc
// doesn't know included, isn't: it may be building.
const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "mksh", "tcsh", "csh", "nu", "elvish", "xonsh", "pwsh", "powershell", "cmd", "login"]);
export function shellOnly(g) {
  if (!g || typeof g !== "object") return false;
  if (g.status && typeof g.status === "object" && g.status.app) return false;
  const fg = g.foreground && typeof g.foreground === "object" ? g.foreground : null;
  const raw = String((Array.isArray(fg?.argv) && fg.argv[0]) || fg?.name || "").trim();
  if (!raw) return false;
  const name = raw.split(/[\\/]/).pop().replace(/^-/, "").replace(/\.exe$/i, "").toLowerCase();
  return SHELLS.has(name);
}

// --me is the person's (Specs passes it, or the person typing in a shell). Refused only when the caller is surely an
// agent: its Herdr terminal's foreground program is one (hcInfo: `hc get <HC_TERMINAL_ID> --json`), Claude Code's
// own CLAUDECODE is set, or, outside a Herdr terminal, the program that ran it is one (parentProg: its command
// name). A shell, node or Herdr itself (Specs: no HC_TERMINAL_ID, no CLAUDECODE, run by the app) is never refused.
// The refusal's sentence, or null.
const AGENT_PROGRAMS = ["claude", "codex", "agy", "pi"];
export function meRefusal({ env = {}, hcInfo = null, parentProg = null } = {}) {
  const t = env?.HC_TERMINAL_ID || null;
  let who = null;
  if (t) {
    const argv0 = String(hcInfo?.foreground?.argv?.[0] ?? "").split("/").pop();
    const prog = programOf(hcInfo?.status?.app) ?? programOf(argv0);
    if (AGENT_PROGRAMS.includes(prog)) who = `${prog} ${t}`;
  }
  if (!who && ["1", "true"].includes(String(env?.CLAUDECODE ?? "").toLowerCase())) who = t ? `claude ${t}` : "claude";
  if (!who && !t) {
    const p = programOf(String(parentProg ?? "").split("/").pop());
    if (AGENT_PROGRAMS.includes(p)) who = p;
  }
  return who ? `--me is for the person, never an agent (running inside ${who}).` : null;
}
// "claude t2a": { program: "claude", terminal: "t2a" }.
export function splitBy(by) {
  const m = /^(\S+)(?:\s+(\S+))?$/.exec(String(by ?? "").trim());
  return m ? { program: m[1], terminal: m[2] ?? null } : { program: null, terminal: null };
}

// ---------------------------------------------------------------------------------------------
// Reviews: the latest answer per (id, pr), or per (id, branch) for a review with no pr.

export function parseJsonl(text) {
  const out = [];
  for (const l of String(text ?? "").split("\n")) {
    if (!l.trim()) continue;
    try { const j = JSON.parse(l); if (j && typeof j === "object") out.push(j); } catch {}
  }
  return out;
}
export const reviewKey = (r) => `${r.id}|${r.pr != null ? `pr:${r.pr}` : `branch:${r.branch ?? ""}`}`;
// The reviews that count: the last line for each key (lines are appended in order).
export function latestReviews(reviews) {
  const m = new Map();
  for (const r of reviews) if (r && r.id) m.set(reviewKey(r), r);
  return [...m.values()];
}
// Goes against that still count, per decision: { id: n }.
export function againstCounts(reviews) {
  const out = {};
  for (const r of latestReviews(reviews)) if (r.verdict === "against") out[r.id] = (out[r.id] ?? 0) + 1;
  return out;
}

// ---------------------------------------------------------------------------------------------
// told.jsonl: pending answers and their outcomes, folded per key.

// lines: told.jsonl's (pending answers, which herdr-ws-spec appends) then told-done.jsonl's
// (outcomes, which only the tell tick appends); an outcome may also sit in told.jsonl, as older files have it.
export function foldTold(lines, done = []) {
  const byKey = new Map();
  for (const l of [...lines.filter((x) => x?.what), ...lines.filter((x) => !x?.what), ...done]) {
    if (!l || !l.key) continue;
    if (l.what) byKey.set(l.key, { ...(byKey.get(l.key) ?? {}), ...l });
    else {
      const had = byKey.get(l.key);
      if (!had) continue;
      if (l.told_at) had.told_at = l.told_at;
      if (l.noted_at) { had.noted_at = l.noted_at; if (l.card) had.card = l.card; }
      if (l.nobody) { had.nobody = l.nobody; had.nobody_at = l.at ?? null; if (l.ended === true) had.ended = true; }
    }
  }
  return [...byKey.values()];
}
// The request for changes that's with an agent: the last of these told of a spec or decision (whats, the request first),
// when that's a request and its agent heard it or still will. Null too when nobody hears it, or it only went on a card
// because the agent had ended: then it waits for the person as if it hadn't been asked.
const askedLast = (told, id, whats) => {
  const at = (t) => Date.parse(t.at ?? "") || 0, want = String(id).toLowerCase();
  const last = told.filter((t) => whats.includes(t.what) && String(t.spec ?? t.id ?? "").toLowerCase() === want).reduce((a, b) => (a && at(a) > at(b) ? a : b), null);
  return last?.what === whats[0] && (last.told_at || !(last.noted_at || last.nobody)) ? last : null;
};
// Of a proposed spec: since it was last proposed.
export const specChangesAsked = (told, s) => {
  const last = s.status === "proposed" ? askedLast(told, s.id, ["spec-changes"]) : null;
  return Boolean(last) && (Date.parse(last.at ?? "") || 0) >= (Date.parse(s.proposed_at ?? "") || 0);
};
// Whether changes were asked of a proposed decision that didn't come yet, so it's with its agent and not with the person.
// That's the last thing told of it, since it was proposed or proposed again, and its file still has the text it had then
// (sum, of the listed file; a request without one is from before it was kept, and goes by the file's own time). By the
// text, because a pull, another checkout or a touch gives a file a new time without changing it. seen: Herdr's own record.
export function changesAsked(told, d, { seen = null, sum = () => null, mtime = () => null } = {}) {
  if (d.status !== "proposed" || (d.merged && seen?.status && seen.status !== "proposed")) return false;
  const at = (t) => Date.parse(t ?? "") || 0, last = askedLast(told, d.id, ["changes", "accept", "decline", "reopen"]);
  if (!last || at(last.at) < Math.max(at(d.proposed_at), at(seen?.reopened_ts))) return false;
  return last.sum ? last.sum === sum() : at(last.at) >= (mtime() ?? 0);
}
export const toldPending = (t) => !t.told_at && !t.noted_at && !t.nobody;

// The message the waiting agent gets (specstell.js sends it). d: { id, title }.
export function toldMessage(what, d, said) {
  const name = `${d.id} ${shortTitle(d.title)}`.trim();
  if (what === "accept") return `${name} was accepted in Herdr. It's in force now; carry on.`;
  if (what === "decline") return `${name} was declined in Herdr. Don't build on it; plan without it or ask what to do instead.`;
  if (what === "changes") return `Changes asked for ${name}: "${said ?? ""}". Revise that file; it stays proposed. Stop when it's done.`;
  if (what === "reopen") return `${name} was reopened in Herdr. It's proposed again, not in force; don't build more on it until it's accepted.`;
  return "";
}

// ---------------------------------------------------------------------------------------------
// The list: where each decision is drawn.

// origin: "herdr" when Herdr recorded who accepted it, "outside" when it was seen as something else
// before and is accepted now with nobody recorded, "before" when Herdr first saw it accepted.
// A file Herdr recorded a proposer for (front matter or .herdr.json) that turns accepted with nobody
// recorded was accepted outside Herdr too, even when nobody listed it in between.
export function originOf(d, seenEntry) {
  if (d.status !== "accepted") return d.accepted_by ? "herdr" : (seenEntry?.origin === "outside" ? "outside" : "before");
  if (d.accepted_by) return "herdr";
  if (seenEntry?.origin) return seenEntry.origin;
  if (seenEntry && seenEntry.status && seenEntry.status !== "accepted") return "outside";
  if (d.proposed_by) return "outside";
  return "before";
}

// The .seen.json entry after this look (null: no change). Keeps origin "outside" until Keep it.
// at: to the second; exact: to the millisecond, for what a time of the same second is held against.
export function nextSeen(d, entry, at, exact = at) {
  const origin = originOf(d, entry);
  const want = { ...(entry ?? {}), status: d.status };
  if (d.status === "accepted" && origin === "outside") want.origin = "outside";
  if (!entry) want.first_at = at;
  if (d.status === "proposed" && entry?.status && entry.status !== "proposed") want.reopened_ts = exact; // set back by hand
  if (entry && entry.status === want.status && (entry.origin ?? null) === (want.origin ?? null)) return null;
  return want;
}

// Groups in the brief's order.
export const GROUPS = ["unreadable", "paths", "agent", "waiting", "branch", "inForce", "nothing", "deferred", "declined", "replaced"];

// d: a decision with status, merged, accepted_by, origin, kept, covers, proposedCovers.
// anyHerdrCovers: a starting step proposed paths for some decision in the workspace. against: a Goes
// against still counts for it. Paths proposed come after what's more urgent (not merged, accepted by an
// agent, waiting, a Goes against): that group's detail shows them too.
export function groupOf(d, { anyHerdrCovers = false, against = false } = {}) {
  if (d.error) return "unreadable";
  const live = ["accepted", "proposed", "deferred"].includes(d.status);
  if (d.status === "accepted" && !d.merged) return "branch";
  if (d.status === "accepted" && !d.kept && (d.origin === "outside" || (d.origin === "herdr" && isAgent(d.accepted_by)))) return "agent";
  if (d.status === "proposed") return "waiting";
  if (live && d.proposedCovers?.length && !against) return "paths";
  if (d.status === "accepted") return against || d.covers?.length || !anyHerdrCovers ? "inForce" : "nothing";
  if (d.status === "deferred") return "deferred";
  if (d.status === "declined") return "declined";
  if (d.status === "replaced") return "replaced";
  return "unreadable";
}

// Two files with one full id in one checkout: both can't be read, and neither reaches agents.
export function markDuplicates(decisions) {
  const by = new Map();
  for (const d of decisions) {
    if (d.error || !d.id) continue;
    const k = `${d.checkoutKey ?? ""}|${d.id.toLowerCase()}`;
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    for (const d of list) d.error = `Two files say ${d.id}`;
  }
  return decisions;
}

// ---------------------------------------------------------------------------------------------
// What a launched agent is told (herdr-ws-agent puts it with the workspace's instructions).

export const BLOCK_MAX = 40;
export const PROPOSE_RULE = "Propose a new decision only when the choice rules out an alternative someone would reasonably pick later.";
export const CHECK_LINE = `Before planning a change, run \`herdr-ws-spec check <the files>\`. A decision in force wins. To change one, propose a replacement with \`herdr-ws-spec new\` and stop; don't edit an accepted decision. ${PROPOSE_RULE} Never pass \`--me\`.`;

// The skills the package ships (examples/skills), as the launcher finds them installed: a SKILL.md
// whose front matter names it and that speaks of herdr-ws-spec, so a person's own skill of the same
// name is never named in its place. text: the file's text, or null.
export function skillOk(name, text) {
  const fm = splitFront(text);
  if (!fm) return false;
  return parseFront(fm.head).name === name && /herdr-ws-spec/.test(fm.body);
}

// With the decision skill there, the sentence on when to propose points at it (by name, and by
// file for an agent that doesn't list skills); without it, the rule itself stays.
export function decisionSkillLine(file) {
  return `Before proposing a new decision, read the \`decision\` skill (${file}): when a choice deserves one, and how to propose it.`;
}
export function checkLine(skills = {}) {
  return skills.decision ? CHECK_LINE.replace(PROPOSE_RULE, decisionSkillLine(skills.decision)) : CHECK_LINE;
}

// The spec line, one paragraph: with the spec skill there, new features are shaped first and fixes aren't (file: the
// installed SKILL.md's path, for agents that don't list skills; null: no skill, no shaping sentence); a card says
// which; and how a spec is built (BUILD_RULE), which every agent where Specs is on is told.
export function specLine(file) {
  const shape = file ? `To shape a new feature, use the \`spec\` skill (\`${file}\`) before planning: it asks the person the real choices, writes one spec and stops for approval. A fix, a refactor or a routine change needs no spec. ` : "";
  return `${shape}A card with \`spec:\` is a spec's one card, already shaped: build its slices. A card whose spec was withdrawn, declined or deleted (\`deleted_spec:\`), or isn't there, isn't built: stop and say so. A card with \`shape: skip\` is built as written. ${BUILD_RULE} When you make a worktree for a card yourself, add its branch to the card's front matter (\`branch: <name>\`), so the reviews and the pull request watch find the card; a spec's card gets it from \`spec start\`.`;
}
// How a spec is built, the one rule every agent is told (agent-block, the agent guide, the spec skill, Build slices…'
// first message and the message after Accept say it in these words or point to the commands).
export const BUILD_RULE = "A spec is built only once it is accepted: if it isn't, stop and say it waits for the person's Accept in Specs. A spec is one board card: its slices are rows of that card's `## Slices` table, never cards of their own. Whoever asked for the build (a card's Start, Build slices…, the person in chat), each slice begins with `herdr-ws-spec spec start <id> <slice>`, has each of its criteria answered with `herdr-ws-spec spec review`, and ends with `herdr-ws-spec spec done <id> <slice>`; those two keep the slice's row and the card's `status:`, so don't edit either by hand. Slices are built in the build style the build message's How names (`Build style: …`): one slice at a time, each reviewed before the ones that wait for it, or together, each repo's slices in order on one branch and reviewed once before `spec done`; together, answer all of a repo's criteria with `herdr-ws-spec spec review <id> --batch <file>`, then end its slices with one `herdr-ws-spec spec done <id> <slice>...`. A slice that waits for one still being built starts on the same branch in the same repo; in another repo only with `herdr-ws-spec spec start <id> <slice> --chain`, once the contract the two share is settled. The `spec done` that finishes the spec also waits for an answer to each of its failure cases: `herdr-ws-spec spec review <id> F<n>`.";

// The workspace's Specify project (a top-level "specify" key beside "decisions" in workspace.jsonc):
// { project, name, secret } or null. project is required; name shows it (the id when missing);
// secret names a Herdr secret holding the token (never the token itself).
export function readSpecify(cfg) {
  const s = cfg && typeof cfg === "object" ? cfg.specify : null;
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const project = str(s.project);
  if (!project) return null;
  return { project, name: str(s.name) ?? project, secret: str(s.secret) };
}

// Whether the secret a "specify" block names can be used here: Secrets not off in Settings >
// Features ("features": { "vault": false }) and an entry of that name in the vault's meta.json,
// this workspace's or every workspace's, not expired. Only the metadata file is read, never a value.
export function secretThere({ settingsText = null, metaText = null, name, ws = null, now = Date.now() } = {}) {
  if (!name) return false;
  if (settingsText != null && String(settingsText).trim()) {
    try { if (parseJsonc(settingsText)?.features?.vault === false) return false; } catch {}
  }
  let meta;
  try { meta = JSON.parse(String(metaText ?? "")); } catch { return false; }
  if (!meta || meta.v !== 1 || !Array.isArray(meta.entries)) return false;
  return meta.entries.some((e) => e && e.name === name && (e.scope === "global" || (ws && e.scope === `ws:${ws}`))
    && !(typeof e.expiresAt === "number" && e.expiresAt <= now));
}

// What an agent is told of the linked Specify project: both ways to read it, the secret by name
// (secretOk: it is in Secrets), else that a token is missing. Read only; Herdr keeps no copy.
export function specifyLine(sp, { secretOk = false } = {}) {
  if (!sp?.project) return "";
  const head = `This workspace's spec lives in Specify, project ${sp.name ?? sp.project} (${sp.project}). Read the parts your work touches with the Specify MCP server's \`get_spec_text\` if you have it; otherwise with Specify's CLI, if installed: `;
  const cli = sp.secret && secretOk
    ? `\`herdr-ws-secret run --env SPECIFY_TOKEN=${sp.secret} -- ba pull ${sp.project} -o graph.json\`, then \`ba spec graph.json\`.`
    : `\`ba pull ${sp.project} -o graph.json\`, then \`ba spec graph.json\`; it needs a token in SPECIFY_TOKEN; ask the person to add one in Herdr's Secrets.`;
  return `${head}${cli} Read only: don't push, upload or comment unless the person asks. Herdr keeps no copy.`;
}

// decisions: as this checkout sees them. In force first, then deferred, then waiting; no paths.
// opts.skills: { decision, spec }, each the installed SKILL.md's path or null; opts.specify:
// readSpecify's answer, opts.secretOk whether its secret is there. In order: the decisions and the
// check line (only when there are decisions: nothing to check otherwise), the spec line (always: its build rule
// holds with or without the spec skill), the Specify line. A workspace with no decisions yet still gets the last
// two: it is where features get shaped and built. opts.accept: the block's "accept"; with "agent" the accept line comes after the decisions
// (ACCEPT_LINE), with "you" nothing is said, as before. opts.keep: the block's "keep"; with "out" new decisions go
// in the workspace's folder (ids <ws>/ADR-…), which a reader of a repo can't look up, so keepOutLine(opts.ws) follows
// (always, decisions or not: the first one an agent proposes would otherwise get cited). Only those: "keep" governs
// new decisions, and one already in a repo (or written there with --in-repo) can still be cited in that repo.
export const keepOutLine = (ws) => `Decisions whose id starts with \`${ws || "<workspace>"}/\` are kept in this workspace's folder, outside the repos, so a reader of a repo can't look one up: in commit messages, pull requests and code comments, say what such a decision decides in words ("only admins appoint staff"), never its id. A decision kept in a repo may be cited in that repo.`;
export const ACCEPT_LINE = "In this workspace you may accept a decision you proposed yourself, from this terminal, with `herdr-ws-spec accept <id>`, when it replaces nothing and isn't deferred. Everything else waits for the person: someone else's proposal, proposed paths, a replacement, a spec, declining and reopening.";
export function agentBlock(decisions, { skills = {}, specify = null, secretOk = false, accept = "you", keep = "in", ws = "" } = {}) {
  const rank = { accepted: 0, deferred: 1, proposed: 2 };
  const list = (decisions ?? []).filter((d) => !d.error && d.id && d.status in rank)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const parts = [];
  if (list.length) {
    const lines = list.slice(0, BLOCK_MAX).map((d) => `- ${d.id} ${shortTitle(d.title)}${d.status === "deferred" ? " (deferred)" : d.status === "proposed" ? " (proposed)" : ""}`);
    if (list.length > BLOCK_MAX) lines.push(`- and ${list.length - BLOCK_MAX} more: herdr-ws-spec list`);
    parts.push([`This workspace's architectural decisions (\`herdr-ws-spec show <id>\` reads one):`, ...lines, "", checkLine(skills)].join("\n"));
  }
  if (accept === "agent") parts.push(ACCEPT_LINE);
  if (keep === "out") parts.push(keepOutLine(ws));
  // The build rule reaches every agent where Specs is on; shaping is offered only with the spec skill installed.
  parts.push(specLine(skills.spec ?? null));
  const sl = specifyLine(specify, { secretOk });
  if (sl) parts.push(sl);
  return parts.join("\n\n");
}

// ---------------------------------------------------------------------------------------------
// Commits on a decision's own branch

export const decisionBranch = (b) => /^decisions?\//.test(String(b ?? ""));
// A spec's own branch: spec/<slug> (Start a spec), spec/<slug>-recheck (Recheck).
export const specBranch = (b) => /^spec\/./.test(String(b ?? ""));
// A worktree's folder name for a branch (pickfacts.js treeSlug, the same rule: an older updater brings this file without that one).
export function treeSlug(branch) {
  const s = String(branch), plain = s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (plain || !s) return plain;
  let sum = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) sum = Math.imul(sum ^ s.charCodeAt(i), 0x01000193);
  return `branch-${(sum >>> 0).toString(16).padStart(8, "0")}`;
}

export function isConventional(subject) {
  return /^[a-z]+(\([^)]*\))?!?: \S/.test(String(subject ?? ""));
}
export function looksConventional(subjects) {
  const own = (subjects ?? []).map((s) => String(s ?? "").trim()).filter((s) => s && !/^Merge (pull request|branch|remote-tracking branch) /.test(s));
  if (own.length < 3) return false;
  return own.filter(isConventional).length / own.length >= 0.7;
}
// "Accept api/ADR-0008: Title", with "docs: " in front where the repo's subjects are Conventional.
export function commitMessage(verb, d, conventional) {
  const text = `${verb} ${d.id}${d.title ? `: ${d.title}` : ""}`;
  return conventional ? `docs: ${text[0].toLowerCase()}${text.slice(1)}` : text;
}

// ---------------------------------------------------------------------------------------------
// The review automation turning Specs on adds (the brief's, word for word).

export const REVIEW_AUTOMATION = `---
description: "Review each new pull request against the decisions it touches"
when: "github * pr opened"
agent: "reviewer"
check: "herdr-ws-spec check --pr \\"$HERDR_NUMBER\\""
notify: results
---
A pull request opened in this workspace changes files that decisions cover:
{{pr}}

The decisions it touches:
{{check}}

Read each decision with \`herdr-ws-spec show <id>\` and the change with \`gh pr diff {{number}}\`. For each decision, record one answer: \`herdr-ws-spec review <id> follows|against --said "<one sentence>" --pr {{number}}\`. Don't change any file, don't comment on the pull request and don't merge it. End with one line per decision: its id, Follows or Goes against, and your sentence.
`;

// Does an automation (or its preset's text) already review against the decisions?
export const runsSpecCheck = (text) => /herdr-ws-spec\s+check\b/.test(String(text ?? ""));

// An automation file's agent: (its preset's name), from its front matter.
export function automationAgent(text) {
  const fm = splitFront(text);
  if (!fm) return null;
  const a = parseFront(fm.head).agent;
  return a ? String(a) : null;
}

// ---------------------------------------------------------------------------------------------
// Cards

// A card's adrs: [api/ADR-0005, …] (an inline list, one id, or a list under the key).
export function cardAdrs(text) {
  const fm = splitFront(text);
  if (!fm) return [];
  const v = parseFront(fm.head).adrs;
  return (Array.isArray(v) ? v : v ? String(v).split(/[\s,]+/) : []).map((x) => String(x).trim()).filter(Boolean);
}
export function cardField(text, key) {
  const fm = splitFront(text);
  if (!fm) return null;
  const v = parseFront(fm.head)[key];
  return v == null ? null : Array.isArray(v) ? v : String(v);
}

// =============================================================================================
// Specs (Build 2): a spec file, its quotes, its slices and their cards. herdr-ws-spec's `spec` and
// `docs` commands read and write by these; the CLI hands them file text and its own lookups.
//
// A spec is one file, <slug>/spec.md: in a repo's docs/specs (on a spec/<slug> branch until it
// merges), or in the workspace's specs folder. Its id is its home and its slug, as a decision's:
// acme/gift-subscriptions, api/gift-refunds. Herdr reads its front matter, its criteria with their
// quotes, the Slices table, Open questions and Clarifications; the rest is shown as written.

export const SPEC_STATUSES = ["shaping", "proposed", "accepted", "declined"];
export const SPEC_FILE = "spec.md";
export const REPO_SPECS = "docs/specs";
export const SLICE_COLUMNS = ["Slice", "What it delivers", "Repo", "Depends on", "Criteria"];
// A spec's Slices table may still have a Card column (a card per slice, written before a spec was one card): read
// when it's there, never needed, never written. The slices' progress is on the spec's card (slicetable.js).
// The list's groups, in its order: an accepted, merged spec's in the board's (BUILD_STATES, specBuildOf).
export const SPEC_GROUPS = ["unreadable", "waiting", "shaping", "branch", "not-started", "building", "in-review", "done", "declined"];
// The headings a new spec gets, in order (the spec skill's references/spec-template.md).
// A text's section (from its "## <name>" heading to the next "## ") replaced with one line, so a
// listing that shows the section's parts above it doesn't print them twice. No such section: as is.
export function replaceSection(text, name, line) {
  const lines = String(text ?? "").split("\n");
  const want = String(name).toLowerCase();
  const i = lines.findIndex((l) => /^##\s/.test(l) && l.replace(/^##\s+/, "").trim().toLowerCase() === want);
  if (i < 0) return String(text ?? "");
  let j = i + 1;
  while (j < lines.length && !/^##?\s/.test(lines[j])) j++;
  return [...lines.slice(0, i + 1), "", line, ...(j < lines.length ? [""] : []), ...lines.slice(j)].join("\n");
}

// A text whose "## Slices" table keeps only the rows of these slices (ids, any case); its header, its separator and the
// rest of the text as they are. A table with no Slice column, or no Slices section: as is.
export function slicesTableOnly(text, ids) {
  const want = new Set((ids ?? []).map((x) => String(x).trim().toUpperCase()));
  const lines = String(text ?? "").split("\n");
  let inSlices = false, col = -1, fence = false;
  const out = [];
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && /^##?\s/.test(l)) { inSlices = /^##\s+slices\s*#*\s*$/i.test(l.trim()); col = -1; out.push(l); continue; }
    if (!inSlices || fence || !/^\s*\|/.test(l)) { out.push(l); continue; }
    const cells = tableCells(l);
    if (col < 0) { col = cells.map((c) => plainCell(c).toLowerCase()).indexOf("slice"); if (col < 0) inSlices = false; out.push(l); continue; }
    if (cells.every((c) => /^\s*:?-*:?\s*$/.test(c))) { out.push(l); continue; }
    if (want.has(plainCell(cells[col]).toUpperCase())) out.push(l);
  }
  return out.join("\n");
}

// A text with its section ("## <name>" up to the next "# " or "## " heading) left out. No such section: as is.
export function withoutSection(text, name) {
  const lines = String(text ?? "").split("\n");
  const want = String(name).toLowerCase();
  const i = lines.findIndex((l) => /^##\s/.test(l) && l.replace(/^##\s+/, "").trim().toLowerCase() === want);
  if (i < 0) return String(text ?? "");
  let j = i + 1;
  while (j < lines.length && !/^##?\s/.test(lines[j])) j++;
  return [...lines.slice(0, i), ...lines.slice(j)].join("\n");
}

export const SPEC_HEADINGS = ["Problem", "Outcome", "Scope", "Decisions", "Acceptance criteria", "Failure cases to check", "Slices", "Clarifications", "Open questions"];

// ---------------------------------------------------------------------------------------------
// The quote rule: Specify's (core's normalizeText and quoteInText). Both texts in Unicode NFC, CRLF
// (and a lone CR) to LF, every run of whitespace to one space, trimmed; found when the document's
// text holds the quote. Case counts. An empty quote is never found (Specify would say yes).

export function normalizeText(text) {
  return String(text ?? "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}
export function quoteFound(doc, quote) {
  const q = normalizeText(quote);
  return q !== "" && normalizeText(doc).includes(q);
}

// Can a document's quotes be checked? Not a PDF, a Word or other office file, an image; nor any
// file whose text holds a NUL byte (the CLI also refuses bytes that aren't UTF-8).
export const BINARY_EXT = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|pages|key|numbers|png|jpe?g|gif|webp|zip)$/i;
export function readsAsText(name, text) {
  if (BINARY_EXT.test(String(name ?? ""))) return false;
  return text != null && !String(text).includes("\u0000");
}

// ---------------------------------------------------------------------------------------------
// Slugs

// From a title: lowercase, hyphens, at most five words.
export function specSlug(title) {
  const words = String(title ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).slice(0, 5);
  return cutAtWord(words.join("-"), 60) || "spec";
}
export const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
// The slug, or slug-2, slug-3… when taken. taken: a Set of slugs.
export function freeSlug(slug, taken) {
  if (!taken.has(slug)) return slug;
  for (let i = 2; ; i++) if (!taken.has(`${slug}-${i}`)) return `${slug}-${i}`;
}

// ---------------------------------------------------------------------------------------------
// Reading a spec file

// The body's ## sections (outside code fences): [{ name, start, lines }], start the heading's index.
export function specSections(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  const out = [];
  let cur = null, fence = false;
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const m = !fence && /^##\s+(.+?)\s*#*\s*$/.exec(l);
    if (m) { cur = { name: m[1].trim(), start: i, lines: [] }; out.push(cur); return; }
    if (cur) cur.lines.push(l);
  });
  return out;
}
const sectionOf = (secs, name) => secs.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? null;

// A quote line: > [doc:<name>] "<text>" (straight or curly quotes around the text).
export const QUOTE_LINE = /^\s*>\s*\[doc:\s*([^\]]+?)\s*\]\s*["“](.*)["”]\s*$/;

// "1. Text (P0)" lines, each with the quote lines under it; an indented line goes on with the text.
export function parseCriteria(lines) {
  const out = [];
  let cur = null;
  for (const l of lines ?? []) {
    const m = /^\s{0,3}(\d+)[.)]\s+(.*)$/.exec(l);
    if (m) { cur = { n: Number(m[1]), text: m[2].trim(), priority: null, quotes: [] }; out.push(cur); continue; }
    if (!cur || !l.trim()) continue;
    const q = QUOTE_LINE.exec(l);
    if (q) { cur.quotes.push({ doc: q[1].trim(), text: q[2] }); continue; }
    if (/^\s+\S/.test(l) && !/^\s*>/.test(l)) cur.text += ` ${l.trim()}`;
  }
  for (const c of out) {
    const p = /\s*\((P\d)\)\s*$/i.exec(c.text);
    if (p) { c.priority = p[1].toUpperCase(); c.text = c.text.slice(0, p.index).trim(); }
  }
  return out;
}

// Failure cases to check: "- <text>" bullets at the line's start (one space at most), numbered F1, F2… in order; a line
// indented under one goes on with it, an indented sub-bullet too (its marker dropped), so details never shift the numbers.
// "None." (or no bullet) is none. [{ n, text }].
export function parseFailures(lines) {
  const out = [];
  let cur = null;
  for (const l of lines ?? []) {
    const m = /^\s?[-*+]\s+(.*)$/.exec(l);
    if (m) { cur = { n: out.length + 1, text: m[1].trim() }; out.push(cur); continue; }
    if (!l.trim()) continue;
    if (cur && /^\s+\S/.test(l)) cur.text += ` ${l.trim().replace(/^[-*+]\s+/, "")}`;
  }
  return out.filter((x) => x.text && !/^none\.?$/i.test(x.text)).map((x, i) => ({ n: i + 1, text: x.text }));
}

// A table row's cells, without the outer pipes.
export function tableCells(row) {
  let r = String(row ?? "").trim();
  if (r.startsWith("|")) r = r.slice(1);
  if (r.endsWith("|") && !r.endsWith("\\|")) r = r.slice(0, -1);
  return r.split(/(?<!\\)\|/).map((c) => c.trim());
}
const NONE_CELL = /^(none\.?|-|—|–|n\/a)$/i;
const plainCell = (c) => String(c ?? "").replace(/`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
// "1, 3", "AC1 AC3", "1-3" (a range): the numbers.
export function cellNumbers(cell) {
  const s = plainCell(cell);
  if (NONE_CELL.test(s)) return [];
  const out = [];
  for (const part of s.replace(/\s*[-–]\s*/g, "-").split(/[,;\s]+/)) {
    const r = /^(?:AC)?(\d+)\s*[-–]\s*(?:AC)?(\d+)$/i.exec(part.trim());
    if (r && Number(r[2]) >= Number(r[1]) && Number(r[2]) - Number(r[1]) < 100) { for (let n = Number(r[1]); n <= Number(r[2]); n++) out.push(n); continue; }
    const m = /^(?:AC)?(\d+)$/i.exec(part.trim());
    if (m) out.push(Number(m[1]));
  }
  return [...new Set(out)];
}
const cellWords = (cell) => plainCell(cell).split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x && !NONE_CELL.test(x));

// The Slices section's table: { slices, error }. No table: no slices (a spec being shaped may have none).
export function parseSlices(lines) {
  const ls = lines ?? [];
  const at = ls.findIndex((l) => /^\s*\|/.test(l));
  if (at < 0) return { slices: [], error: null };
  const head = tableCells(ls[at]).map((c) => plainCell(c).toLowerCase());
  const col = {};
  for (const c of SLICE_COLUMNS) {
    const i = head.indexOf(c.toLowerCase());
    if (i < 0) return { slices: [], error: `The Slices table has no "${c}" column` };
    col[c] = i;
  }
  const cardAt = head.indexOf("card");
  const slices = [];
  for (let i = at + 1; i < ls.length && /^\s*\|/.test(ls[i]); i++) {
    const cells = tableCells(ls[i]);
    if (cells.every((c) => /^:?-*:?$/.test(c))) continue;
    const id = plainCell(cells[col.Slice]).toUpperCase();
    if (!id) return { slices, error: "A row of the Slices table has no slice id" };
    slices.push({
      id, what: plainCell(cells[col["What it delivers"]]), repo: plainCell(cells[col.Repo]) || null,
      after: cellWords(cells[col["Depends on"]]).map((x) => x.toUpperCase()),
      criteria: cellNumbers(cells[col.Criteria]), card: cardAt >= 0 ? cellWords(cells[cardAt])[0] ?? null : null,
    });
  }
  const seen = new Set();
  for (const s of slices) {
    if (seen.has(s.id)) return { slices, error: `Slice ${s.id} is in the Slices table twice` };
    seen.add(s.id);
  }
  for (const s of slices) for (const a of s.after) {
    if (!seen.has(a)) return { slices, error: `${s.id} depends on ${a}, which isn't a slice` };
  }
  return { slices, error: null };
}

// Open questions, in the spec skill's shape (references/questions.md):
//   - Q5: <question> (Recommended: A, <one line why>)
//     Why it matters: <one line>
//     - A) <option>. Effect: … Cost: …        (A to D, capitals)
// A line indented deeper than the why or an option above it (4 spaces or more) goes on with that line, even when it
// starts like an option ("a) …").
//     Answer (in Specs, 2026-12-05): B. Note: <one line>   (the person's, written by `spec answer`)
// Returns [{ n, text, recommended, recommendedLetter, why, options: [{ letter, text }], answer }]. An old entry (one
// line, free text, or an indented "Recommended: …" line) still reads: its headline and recommendation, options it
// can't read left out; an indented line it doesn't know (free text) is left out and ends the line above.
// recommendedLetter: the capital A to D that opens the recommendation ("A, because…"), or null. answer: the
// question's Answer line from Specs ({ letter (null for an answer in the person's own words), note, date }; the
// last one when there are several), or null.
export const parseOpen = (lines) => readOpen(lines).open;

// parseOpen's reading, with the indexes of the lines it took (questions, why, options, their wraps, an indented
// Recommended line): { open, used: Set }. openLeft keeps the rest.
function readOpen(lines) {
  const out = [], used = new Set();
  let cur = null, last = null; // last: { into: an option or the question, key: "text" | "why", ind }
  const letterOf = (rec) => { const m = /^\(?([A-D])\)?(?=[\s,.;:)]|$)/.exec(String(rec ?? "").trim()); return m ? m[1] : null; };
  for (const [idx, l] of (lines ?? []).entries()) {
    const m = /^\s{0,3}[-*]\s+(?:\*\*)?Q(\d+)(?:\*\*)?\s*[:.)]\s*(.*)$/i.exec(l);
    if (m) {
      let text = m[2].trim(), recommended = null;
      const at = text.search(/\(\s*Recommended:/i);
      const bare = at < 0 ? /\s*Recommended:\s*(.*)$/i.exec(text) : null;
      if (at >= 0) {
        // The recommendation ends at the parenthesis that closes "(Recommended:"; what follows it is left out.
        let depth = 0, close = -1;
        for (let i = at; i < text.length; i++) {
          if (text[i] === "(") depth++;
          else if (text[i] === ")" && --depth === 0) { close = i; break; }
        }
        const inner = text.slice(at + 1, close < 0 ? text.length : close).replace(/^\s*Recommended:\s*/i, "");
        recommended = (close < 0 ? inner.replace(/\)\s*$/, "") : inner).trim() || null;
        text = text.slice(0, at).trim();
      } else if (bare) { recommended = bare[1].trim() || null; text = text.slice(0, bare.index).trim(); }
      cur = { n: Number(m[1]), text, recommended, recommendedLetter: letterOf(recommended), why: null, options: [], answer: null };
      last = null;
      out.push(cur);
      used.add(idx);
      continue;
    }
    if (!cur) continue;
    if (!l.trim()) { last = null; continue; }
    const ind = /^\s*/.exec(l)[0].replace(/\t/g, "    ").length;
    if (ind < 2) { cur = null; last = null; continue; }
    // The person's answer from Specs: never a wrap of the line above, however deep it sits.
    const ans = answerOfLine(l);
    if (ans) { cur.answer = ans; last = null; used.add(idx); continue; }
    // A bulleted capital option ("- A) …") is an option however deep it sits, never a wrap.
    if (last && ind >= 4 && ind > last.ind && !/^[-*]\s+\(?[A-D]\)/.test(l.trim())) { last.into[last.key] = `${last.into[last.key] ?? ""} ${l.trim()}`.trim(); used.add(idx); continue; }
    const o = l.trim().replace(/^[-*]\s+/, "");
    const opt = /^\(?([A-D])\)\s*(.*)$/.exec(o);
    const rec = /^(?:\*\*)?Recommended:(?:\*\*)?\s*(.*)$/i.exec(o);
    const why = /^(?:\*\*)?Why it matters:(?:\*\*)?\s*(.*)$/i.exec(o);
    if (opt) { const op = { letter: opt[1], text: opt[2].trim() }; cur.options.push(op); last = { into: op, key: "text", ind }; used.add(idx); }
    else if (rec && !cur.recommended) { cur.recommended = rec[1].trim() || null; cur.recommendedLetter = letterOf(cur.recommended); last = null; used.add(idx); }
    else if (why && cur.why == null) { cur.why = why[1].trim() || null; last = { into: cur, key: "why", ind }; used.add(idx); }
    else last = null;
  }
  return { open: out, used };
}

// ---------------------------------------------------------------------------------------------
// Answers given in Specs (`herdr-ws-spec spec answer`, the person's): one line under the question,
//   "  Answer (in Specs, 2026-12-05): B. Note: only for a gift bought in the last 14 days"
// "own words" in place of the letter when the note alone is the answer; ". Note: …" only with a note.

const ANSWER_LINE = /^\s+(?:[-*]\s+)?Answer\s*\(in Specs(?:,\s*([^)]*?))?\s*\)\s*:\s*(.*)$/i;
// An Answer line read: { letter, note, date }, or null for any other line.
export function answerOfLine(line) {
  const m = ANSWER_LINE.exec(String(line ?? ""));
  if (!m) return null;
  const rest = m[2].trim();
  const r = /^(?:\(?([A-D])\)?|own words)\s*(?:\.\s*(?:Note:\s*([\s\S]*))?)?$/i.exec(rest);
  if (r) return { letter: r[1] ? r[1].toUpperCase() : null, note: r[2] != null && r[2].trim() ? r[2].trim() : null, date: m[1] ? m[1].trim() : null };
  // Words it can't read as a letter: kept as the note, so nothing the person wrote is lost.
  return { letter: null, note: rest || null, date: m[1] ? m[1].trim() : null };
}
// A note as one line: no line breaks, no control characters, spaces run together.
// C0, DEL and C1 (U+0080 to U+009F: NEL, the 8-bit CSI) as well as the Unicode line and paragraph separators.
export const noteLine = (v) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
// The line written under a question (two spaces in, as its why and options).
export function answerLine({ letter = null, note = null, date }) {
  const n = noteLine(note);
  return `  Answer (in Specs, ${date}): ${letter ? String(letter).toUpperCase() : "own words"}${n ? `. Note: ${n}` : ""}`;
}

// spec answer's arguments checked against the spec as it is now: { ok: true, answers: [{ n, letter, note }] } in the
// order given, or { ok: false, why, message } (nothing is written). In criterion 7's order: a spec not being shaped,
// an answer that isn't <n>=<letter>, a question twice, a question not under Open questions, a letter that isn't one of
// its options, a question given neither a letter nor a note. picks: ["5=A", …]; notes: ['6=only …', …].
export function answerPlan({ id, status, open, picks = [], notes = [] }) {
  const no = (why, message) => ({ ok: false, error: "answer", why, message });
  if (status !== "shaping") return no("status", `${id} is ${status ?? "not read"}, not being shaped; nothing written. Answers go in while a spec is being shaped.`);
  const by = new Map();
  const order = [];
  const take = (n) => { if (!by.has(n)) { by.set(n, { n, letter: null, note: null, given: { letter: false, note: false } }); order.push(n); } return by.get(n); };
  for (const raw of picks) {
    const m = /^\s*Q?(\d+)\s*=\s*([A-Za-z])\s*$/i.exec(String(raw));
    if (!m) return no("argument", `"${String(raw).slice(0, 40)}" isn't an answer: give <question>=<letter>, as 5=A; nothing written.`);
    const a = take(Number(m[1]));
    if (a.given.letter) return no("twice", `Q${a.n} is given two letters; give it one; nothing written.`);
    a.letter = m[2].toUpperCase(); a.given.letter = true;
  }
  for (const raw of notes) {
    const m = /^\s*Q?(\d+)\s*=([\s\S]*)$/i.exec(String(raw));
    if (!m) return no("argument", `--note takes <question>="…", as --note 6="only for gifts"; nothing written.`);
    const a = take(Number(m[1]));
    if (a.given.note) return no("twice", `Q${a.n} is given two notes; give it one; nothing written.`);
    a.note = noteLine(m[2]) || null; a.given.note = true;
  }
  if (!order.length) return no("none", `spec answer needs an answer: <question>=<letter> (5=A), or --note <question>="…"; nothing written.`);
  const qs = new Map((open ?? []).map((q) => [Number(q.n), q]));
  for (const n of order) if (!qs.has(n)) return no("not-open", `Q${n} isn't under the spec's Open questions; nothing written.`);
  for (const n of order) {
    const a = by.get(n), q = qs.get(n);
    const letters = (q.options ?? []).map((o) => o.letter);
    if (a.letter && !letters.length) return no("no-options", `Q${n} has no options to pick; answer it in your own words with --note ${n}="…"; nothing written.`);
    if (a.letter && !letters.includes(a.letter)) return no("letter", `Q${n} has no option ${a.letter} (its options are ${letters.join(", ")}); nothing written.`);
    if (!a.letter && !a.note) return no("empty", `Q${n} is given neither a letter nor a note; nothing written.`);
  }
  return { ok: true, answers: order.map((n) => ({ n, letter: by.get(n).letter, note: by.get(n).note })) };
}

// The spec's text with each answer's line under its question in ## Open questions (an earlier Answer line there
// taken out), nothing else changed: other lines, their line ends and a missing last newline kept. The line goes after
// the question's last line (its why, options and their wraps). answers: [{ n, letter, note }]; null when a question
// isn't there (spec answer checked it first, against the same text).
export function withAnswers(text, answers, date) {
  const s = String(text ?? "");
  const parts = s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const L = parts.map((p) => ({ text: p.replace(/\r?\n$/, ""), eol: /\r\n$/.test(p) ? "\r\n" : p.endsWith("\n") ? "\n" : "" }));
  const eolOf = s.includes("\r\n") ? "\r\n" : "\n";
  // The section: after its heading, to the next ## heading (code fences skipped, as specSections does).
  let fence = false, start = -1, end = L.length;
  for (let i = 0; i < L.length; i++) {
    if (/^\s*(```|~~~)/.test(L[i].text)) fence = !fence;
    const h = !fence && /^##\s+(.+?)\s*#*\s*$/.exec(L[i].text);
    if (!h) continue;
    if (start >= 0) { end = i; break; }
    if (h[1].trim().toLowerCase() === "open questions") start = i + 1;
  }
  if (start < 0) return null;
  const HEAD = /^\s{0,3}[-*]\s+(?:\*\*)?Q(\d+)(?:\*\*)?\s*[:.)]/i;
  const indent = (t) => /^\s*/.exec(t)[0].replace(/\t/g, "    ").length;
  let out = L.slice();
  for (const a of answers ?? []) {
    // Never a line inside a code fence (an example), as the section's heading isn't read there either.
    let at = -1, inFence = false;
    for (let i = start; i < end; i++) {
      if (/^\s*(```|~~~)/.test(out[i].text)) { inFence = !inFence; continue; }
      const m = !inFence && HEAD.exec(out[i].text);
      if (m && Number(m[1]) === Number(a.n)) { at = i; break; }
    }
    if (at < 0) return null;
    // The question's own lines: indented, up to the next question or a line at the left (blank lines between kept in).
    let lastLine = at;
    const old = [];
    for (let i = at + 1; i < end; i++) {
      const t = out[i].text;
      if (!t.trim()) continue;
      if (HEAD.test(t) || indent(t) < 2) break;
      if (ANSWER_LINE.test(t)) old.push(i); else lastLine = i;
    }
    // One level under its question, which may itself be indented (up to 3, as readOpen takes it).
    const line = { text: /^\s*/.exec(out[at].text)[0] + answerLine({ ...a, date }), eol: "" };
    const next = out.slice();
    // A last line with no newline gets one, and the new line ends the text as it did.
    if (!next[lastLine].eol) { next[lastLine] = { ...next[lastLine], eol: eolOf }; line.eol = ""; }
    else line.eol = next[lastLine].eol;
    next.splice(lastLine + 1, 0, line);
    const shift = (i) => (i > lastLine ? i + 1 : i);
    for (const i of old.map(shift).sort((x, y) => y - x)) next.splice(i, 1);
    end += 1 - old.length;
    out = next;
  }
  return out.map((x) => x.text + x.eol).join("");
}

// What spec answer says it did: "acme/gift: 2 answers written under Open questions (Q5 A, Q6 B with a note); claude
// t2a is told when its turn ends." tell: { to: "claude t2a" } when the shaping agent is told, else { nobody: why }.
export function answerWords(id, answers, tell) {
  const one = (a) => `Q${a.n} ${a.letter ? `${a.letter}${a.note ? " with a note" : ""}` : "in your own words"}`;
  const n = (answers ?? []).length;
  const tail = tell?.to ? `${tell.to} is told when its turn ends.` : `nobody is told: ${tell?.nobody ?? "no agent is shaping it"}.`;
  return `${id}: ${n} answer${n === 1 ? "" : "s"} written under Open questions (${(answers ?? []).map(one).join(", ")}); ${tail}`;
}

// The line before a round's questions: "Round 2, sent 2026-12-05." → { round: 2, sent: "2026-12-05" }, or null. A
// new round replaces the line; when an old one was left above it, the last one counts.
export function openRound(lines) {
  const r = roundAt(lines);
  return r ? { round: r.round, sent: r.sent } : null;
}
function roundAt(lines) {
  let found = null;
  for (const [at, l] of (lines ?? []).entries()) {
    const m = /^\s{0,3}(?:\*\*|_)?Round\s+(\d+)(?:,\s*sent\s+([^.]+?))?\s*\.?(?:\*\*|_)?\s*$/i.exec(l);
    if (m) found = { round: Number(m[1]), sent: m[2] ? m[2].trim() : null, at };
  }
  return found;
}

// What a spec's Open questions hold besides what parseOpen and openRound read (a Round line in another form, free
// notes, a pointer to a file, options it couldn't read): its lines in order, runs of blank lines made one, none at
// either end. spec show keeps them under "(Listed above as Open Q…)". body: the spec's text after its front matter.
export function openLeft(body) {
  const sec = sectionOf(specSections(body), "Open questions");
  if (!sec) return [];
  const { used } = readOpen(sec.lines);
  const r = roundAt(sec.lines);
  const kept = sec.lines.filter((l, i) => !used.has(i) && i !== r?.at).map((l) => l.replace(/\s+$/, ""));
  const out = [];
  for (const l of kept) if (l || (out.length && out[out.length - 1])) out.push(l);
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

// Open questions that don't hold to their own shape, for spec check and propose to mention (never a problem
// that stops a propose: an old spec's free text is still read). [{ where: "Q5", why }].
// The round's own rules (references/questions.md) are checked on its questions with options (an old one-line entry or
// a free-text question is left alone): at most 4 of them, each with a Why it matters line, numbered on from the
// questions Clarifications settled and rising through the round. clarifications: parseClarifications's.
export function openNotes(open, { clarifications = [] } = {}) {
  const out = [];
  const round = (open ?? []).filter((q) => q.options?.length);
  if (round.length > 4) out.push({ where: "Open questions", why: `round has ${round.length} questions (keep a round to 4 or fewer)` });
  for (const q of round) if (q.why == null) out.push({ where: `Q${q.n}`, why: `Q${q.n} has no 'Why it matters:' line` });
  const settled = new Set();
  for (const c of clarifications ?? []) for (const l of c.lines ?? []) {
    const m = /^(?:\*\*)?Q(\d+)(?:\*\*)?\s*[:.)]/i.exec(l);
    if (m) settled.add(Number(m[1]));
  }
  let next = settled.size ? Math.max(...settled) + 1 : 1, prev = null;
  for (const q of round) {
    if (settled.has(q.n)) out.push({ where: `Q${q.n}`, why: `Q${q.n} restarts numbering: Q${q.n} is settled under Clarifications (continue from Q${next})` });
    else if (prev != null && q.n === prev) out.push({ where: `Q${q.n}`, why: `Q${q.n} is in the round twice (continue from Q${next})` });
    else if (prev != null && q.n < prev) out.push({ where: `Q${q.n}`, why: `Q${q.n} restarts numbering after Q${prev} (continue from Q${next})` });
    prev = prev == null ? q.n : Math.max(prev, q.n);
    next = Math.max(next, q.n + 1);
  }
  for (const q of open ?? []) {
    if (!q.options?.length) continue;
    const letters = q.options.map((o) => o.letter);
    if (!q.recommendedLetter) out.push({ where: `Q${q.n}`, why: `Q${q.n} has options (${letters.join(", ")}) but its Recommended: doesn't start with one's letter` });
    else if (!letters.includes(q.recommendedLetter)) out.push({ where: `Q${q.n}`, why: `Q${q.n} recommends ${q.recommendedLetter}, which isn't one of its options (${letters.join(", ")})` });
    if (q.options.length === 1) out.push({ where: `Q${q.n}`, why: `Q${q.n} has one option; a question offers 2 to 4` });
    const twice = letters.filter((x, i) => letters.indexOf(x) !== i);
    if (twice.length) out.push({ where: `Q${q.n}`, why: `Q${q.n} has option ${[...new Set(twice)].join(", ")} twice` });
    else if (letters.join("") !== "ABCD".slice(0, letters.length)) out.push({ where: `Q${q.n}`, why: `Q${q.n}'s options are ${letters.join(", ")}, not A, B, … in order` });
  }
  return out;
}

// Clarifications: "### <date>" headings, each with its answer lines.
export function parseClarifications(lines) {
  const out = [];
  let cur = null;
  for (const l of lines ?? []) {
    const h = /^###\s+(.+?)\s*$/.exec(l);
    if (h) { cur = { date: h[1], lines: [] }; out.push(cur); continue; }
    if (!cur) continue;
    const b = /^\s{0,3}[-*]\s+(.*)$/.exec(l);
    if (b) cur.lines.push(b[1].trim());
    else if (/^\s{2,}\S/.test(l) && cur.lines.length) cur.lines[cur.lines.length - 1] += ` ${l.trim()}`;
  }
  return out;
}

// Full ids in a line ("api/ADR-0003 Keep rate limiting…, acme/ADR-0009 …"): a home, then a local
// id as decisions have them (ADR-0003, or a bare number), never part of a path (docs/v2, src/2024/x).
export const idsIn = (text) => [...String(text ?? "").matchAll(/(?<![\w./-])([A-Za-z0-9][A-Za-z0-9._-]*\/(?:[A-Za-z]+-\d+|\d+))(?![\w/-]|\.\w)/g)].map((m) => m[1]);

function frontList(v) {
  return (Array.isArray(v) ? v : v ? String(v).split(/[\s,]+/) : []).map((x) => String(x).trim()).filter(Boolean);
}

// A spec file, read. { title, status, statusText, proposed_by, …, decisions, documents, criteria,
// slices, open, clarifications, buildsOnIds, proposesIds (null: no "Proposes:" line), error, errorKind }.
export function parseSpec(text) {
  const s = String(text ?? "");
  const fm = splitFront(s);
  const front = fm ? parseFront(fm.head) : {};
  const body = fm ? fm.body : s;
  const out = {
    title: "", status: null, statusText: "", proposed_by: null, proposed_at: null, accepted_by: null, accepted_at: null, withdrawn_at: null,
    decisions: [], documents: [], criteria: [], failures: [], slices: [], open: [], openRound: null, clarifications: [], headings: [],
    buildsOnIds: [], proposesIds: null, error: null, errorKind: null,
  };
  const tl = titleLineOf(body);
  out.title = (front.title ? String(front.title) : "") || (tl ? tl.replace(/^#\s*/, "").trim() : "");
  if (!fm) {
    out.error = /^---[ \t]*\r?\n/.test(s) ? "The front matter that opens on line 1 never closes (no second --- line)" : "It has no front matter (title and status between --- lines)";
    out.errorKind = "front";
  }
  const raw = front.status != null ? String(front.status).trim() : "";
  out.statusText = raw;
  const word = (/^[A-Za-z]+/.exec(raw) || [""])[0].toLowerCase();
  if (SPEC_STATUSES.includes(word)) out.status = word;
  else if (fm) { out.error = raw ? `Its status "${raw}" isn't one Herdr knows (shaping, proposed, accepted, declined)` : "It has no status"; out.errorKind = "status"; }
  for (const k of ["proposed_by", "proposed_at", "accepted_by", "accepted_at", "withdrawn_at"]) out[k] = front[k] != null && front[k] !== "" ? String(front[k]) : null;
  out.decisions = frontList(front.decisions);
  out.documents = frontList(front.documents);
  const secs = specSections(body);
  out.headings = secs.map((x) => x.name);
  out.criteria = parseCriteria(sectionOf(secs, "Acceptance criteria")?.lines);
  out.failures = parseFailures(sectionOf(secs, "Failure cases to check")?.lines);
  const sl = parseSlices(sectionOf(secs, "Slices")?.lines);
  out.slices = sl.slices;
  if (sl.error && !out.error) { out.error = sl.error; out.errorKind = "slice"; }
  out.open = parseOpen(sectionOf(secs, "Open questions")?.lines);
  out.openRound = out.open.length ? openRound(sectionOf(secs, "Open questions")?.lines) : null;
  out.clarifications = parseClarifications(sectionOf(secs, "Clarifications")?.lines);
  for (const l of sectionOf(secs, "Decisions")?.lines ?? []) {
    const m = /^\s*(?:[-*]\s+)?(?:\*\*|__)?(builds on|proposes)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.*)$/i.exec(l);
    if (!m) continue;
    if (/^builds/i.test(m[1])) out.buildsOnIds.push(...idsIn(m[2]));
    else out.proposesIds = [...(out.proposesIds ?? []), ...idsIn(m[2])];
  }
  return out;
}

// Which of a spec's decisions it builds on and which it proposes itself: those on its "Proposes:"
// line; with no such line, those of its decisions still proposed. Ids as written, once each.
export function specRoles(spec, statusOf = () => null) {
  const seen = new Map();
  for (const id of [...spec.decisions, ...spec.buildsOnIds, ...(spec.proposesIds ?? [])]) if (!seen.has(id.toLowerCase())) seen.set(id.toLowerCase(), id);
  const all = [...seen.values()];
  const own = spec.proposesIds
    ? new Set(spec.proposesIds.map((x) => x.toLowerCase()))
    : new Set(all.filter((id) => statusOf(id)?.status === "proposed").map((x) => x.toLowerCase()));
  return { all, proposes: all.filter((id) => own.has(id.toLowerCase())), buildsOn: all.filter((id) => !own.has(id.toLowerCase())) };
}

// ---------------------------------------------------------------------------------------------
// What `spec check` and `spec propose` find

export const PLACEHOLDER = /<TBD>|\bTODO\b|\?\?\?/;

// Placeholders left in the body: [{ where, text }], where the section's name. Quote lines (a
// document's words, copied) and code fences are left alone: a feature about a "TODO list" can be proposed.
export function placeholders(body) {
  const out = [];
  let where = "the title", fence = false;
  for (const l of String(body ?? "").split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence || /^\s*>/.test(l)) continue;
    const h = /^##\s+(.+?)\s*$/.exec(l);
    if (h) where = h[1];
    const m = PLACEHOLDER.exec(l);
    if (m) out.push({ where, text: m[0] });
  }
  return out;
}

// A cycle in Depends on: the ids round it (S2 → S3 → S2), or null.
export function sliceCycle(slices) {
  const by = new Map(slices.map((s) => [s.id, s]));
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    state.set(id, 1); stack.push(id);
    for (const a of by.get(id)?.after ?? []) {
      if (!by.has(a)) continue;
      if (state.get(a) === 1) return [...stack.slice(stack.indexOf(a)), a];
      if (!state.get(a)) { const c = visit(a); if (c) return c; }
    }
    state.set(id, 2); stack.pop();
    return null;
  };
  for (const s of slices) if (!state.get(s.id)) { const c = visit(s.id); if (c) return c; }
  return null;
}

const shortQuote = (t, max = 60) => { const s = normalizeText(t); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

// What a spec can't be proposed or accepted without: each of these sections, at least one numbered criterion and at
// least one slice row. A spec cut short (a section dropped by an edit) would otherwise pass, be accepted, and leave
// nothing to put on the board or build. Read on every spec (spec list's missing), refused only by spec check, propose
// and accept: an accepted spec missing one still reads.
export const SPEC_NEEDS = ["Problem", "Outcome", "Scope", "Decisions", "Acceptance criteria", "Failure cases to check", "Slices"];
// spec: parseSpec's. [{ section, short, why }], slices first, then criteria, then the rest in the file's order: short
// is Specs' words ("No slices"), why the CLI's line ("No Slices: the spec has no `## Slices` section."). A spec that
// can't be read: [] (its error says why).
export function specMissing(spec) {
  if (!spec || spec.error) return [];
  const have = new Set((spec.headings ?? []).map((h) => String(h).toLowerCase()));
  const has = (name) => have.has(name.toLowerCase());
  const out = [];
  const gone = (name) => `No ${name}: the spec has no \`## ${name}\` section.`;
  if (!has("Slices")) out.push({ section: "Slices", short: "No slices", why: gone("Slices") });
  else if (!(spec.slices ?? []).length) out.push({ section: "Slices", short: "No slices", why: "No Slices: `## Slices` has no table row." });
  if (!has("Acceptance criteria")) out.push({ section: "Acceptance criteria", short: "No acceptance criteria", why: gone("Acceptance criteria") });
  else if (!(spec.criteria ?? []).length) out.push({ section: "Acceptance criteria", short: "No acceptance criteria", why: "No Acceptance criteria: `## Acceptance criteria` has no numbered criterion." });
  for (const name of SPEC_NEEDS) {
    if (name === "Slices" || name === "Acceptance criteria" || has(name)) continue;
    out.push({ section: name, short: `No ${name} section`, why: gone(name) });
  }
  return out;
}

// The problems that keep a spec from being proposed: [{ kind, where, why }]. spec: parseSpec's, its
// quotes resolved by the CLI ({ found: true|false|null, why }, null: can't be checked); body: its
// body; ctx: { repos: names the workspace's folders have, repoWhy(name) → why its slice can't be
// built there or null, decision(id) → { id, title, status, error } | null }.
export function specProblems(spec, body, ctx = {}) {
  const P = [];
  const add = (kind, where, why) => P.push({ kind, where, why });
  if (spec.error) { add(spec.errorKind === "slice" ? "slice" : "unreadable", "the file", spec.error); return P; }
  for (const m of specMissing(spec)) add("section", "the spec", m.why);
  for (const c of spec.criteria) for (const q of c.quotes) {
    // A document that isn't there says so; one that is, the quote it no longer holds.
    if (q.found === false) add("quote", `AC${c.n}`, q.why && !/^No longer in /.test(q.why) ? `"${shortQuote(q.text)}": ${q.why}` : `"${shortQuote(q.text)}" is no longer in ${q.doc}`);
  }
  const inSlices = new Map();
  for (const s of spec.slices) for (const n of s.criteria) inSlices.set(n, [...(inSlices.get(n) ?? []), s.id]);
  const numbers = new Set(spec.criteria.map((c) => c.n));
  for (const c of spec.criteria) {
    const in_ = inSlices.get(c.n) ?? [];
    // No slices at all is one problem (specMissing's), not one a criterion.
    if (!in_.length && spec.slices.length) add("unsliced", `AC${c.n}`, `Criterion ${c.n} is in no slice`);
    else if (in_.length > 1) add("twice", `AC${c.n}`, `Criterion ${c.n} is in ${in_.length} slices (${in_.join(", ")}); give it to one`);
  }
  const repos = new Set(ctx.repos ?? []);
  for (const s of spec.slices) {
    for (const n of s.criteria) if (!numbers.has(n)) add("slice", s.id, `${s.id} lists criterion ${n}, which isn't one of the spec's`);
    if (!s.repo) add("slice", s.id, `${s.id} names no repo`);
    else if (!repos.has(s.repo)) add("slice", s.id, `${s.id}'s repo ${s.repo} isn't one of the workspace's folders`);
  }
  const cyc = sliceCycle(spec.slices);
  if (cyc) add("cycle", cyc[0], `Depends on goes round: ${cyc.join(" → ")}`);
  for (const p of placeholders(body)) add("placeholder", p.where, `"${p.text}" is left in ${p.where}`);
  const roles = specRoles(spec, ctx.decision ?? (() => null));
  for (const id of roles.all) {
    const d = ctx.decision?.(id) ?? null;
    const mine = roles.proposes.some((x) => x.toLowerCase() === id.toLowerCase());
    if (!d) add("decision", id, `${id} isn't a decision in this workspace`);
    else if (d.error) add("decision", id, `${id} can't be read: ${d.error}`);
    else if (mine && ["proposed", "accepted"].includes(d.status)) continue;
    else if (d.status !== "accepted") add("decision", id, `It ${mine ? "proposes" : "builds on"} ${id}, which is ${d.status}, not in force`);
  }
  return P;
}

// Acceptance criteria that lean on a word nobody can check ("fast", "simple", "easy", "as needed", "etc."): notes for
// spec check and propose, never a problem (a word can be fine in context). Code spans and quoted words ("Fast mode")
// are left out, and so is a word joined to another (fast-forward, simple-git, fast.js). criteria: parseCriteria's.
// [{ where: "AC3", why }].
const VAGUE = /(?<![\w./-])(fast|simple|easy|as needed|etc)(?![\w-]|\.\w)/gi;
export function vagueCriteriaNotes(criteria) {
  const out = [];
  for (const c of criteria ?? []) {
    const plain = String(c.text ?? "").replace(/`[^`]*`/g, " ").replace(/"[^"]*"|“[^”]*”/g, " ");
    const words = [...new Set([...plain.matchAll(VAGUE)].map((m) => m[1].toLowerCase()))];
    if (words.length) out.push({ where: `AC${c.n}`, why: `AC${c.n} says ${words.map((x) => `"${x === "etc" ? "etc." : x}"`).join(", ")}: say what it means as something a check can show (a number, a list, a step)` });
  }
  return out;
}

// The list's group. sp: { error, status, merged, slices: { total, done }, build }: an accepted, merged spec's is its
// build state (specBuildOf); without one, done once every slice's row is in the board's last column, else building.
export function specGroupOf(sp) {
  if (sp.error) return "unreadable";
  if (sp.status === "declined") return "declined";
  if (sp.status === "shaping") return "shaping";
  if (sp.status === "proposed") return "waiting";
  if (!sp.merged) return "branch";
  if (BUILD_STATES.includes(sp.build?.state)) return sp.build.state;
  if (sp.slices?.total && (sp.slices.done ?? sp.slices.merged) >= sp.slices.total) return "done";
  return "building";
}

// An accepted, merged spec's build state, in the board's order (Specs' groups, spec list's group).
export const BUILD_STATES = ["not-started", "building", "in-review", "done"];

// Where an accepted, merged spec's build stands, read from its one card's Slices rows (ADR-0004: the card holds the
// build state) and the board's columns (boardColumns: start and finish as the board names them, Doing and Review on
// a board as it comes; a column is worded as the board heads it, columnLabel).
//   slices: the spec's [{ id }]; card: its card { id, status, terminal, started, rows } or null (none, or deleted);
//   board: boardColumns(); live(terminal, started): whether an agent runs in that terminal (hc says it's live), asked
//   only when it is the one thing that makes the spec Building: nothing started and a row before the finish column;
//   gone(terminal, started): true only when hc says nobody is there to build (ended, made after Started, a shell
//   left), asked for each row from the start column up to the finish column that names a terminal (stalled).
// A slice counts as not started with no row, with a status the board hasn't (a typo, a column removed), or before the
// start column. The state:
//   done: every row in the last column; in-review: every row in the finish column or after it, not all done (an agent
//   still running doesn't change it); building: a row before the finish column and one at or past the start column
//   (stopped partway, nobody on it, is building too), or an agent on the card; not-started: the rest, and a spec with
//   no slices or no slice rows (not on the board yet, card or no card) unless the card's agent runs. No board: a
//   board as it comes (boardColumns({})).
// Returns { state, total, started, inReview, done, notStarted: [slice ids], unknown: [slice ids whose row's status
// the board hasn't], stalled: [slice ids whose row is from the start column up to the finish column with nobody on it:
// its Terminal empty, or gone() says so; hc not answering leaves a row out], columns: [{ column, words, count, stage }] (rows per board column, the board's order; stage: what
// a row there counts as, not-started, building, in-review or done), start, finish, startWords, finishWords, card: { id, column, words } | null,
// onBoard, agent: { terminal } | null, why: not-started's reason ("no slices", "not on the board yet", "card in Todo") }.
export function specBuildOf({ slices = [], card = null, board = null, live = () => false, gone = () => false } = {}) {
  // No board given: a board as it comes (Doing and Review), never every row counted as started.
  if (!board || !Array.isArray(board.columns) || !board.columns.length) board = boardColumns({});
  const cols = (board?.columns ?? BOARD_COLUMNS).map((c) => String(c).toLowerCase());
  const last = cols.length - 1, iStart = cols.indexOf(board?.start), iFin = cols.indexOf(board?.finish);
  const rows = Array.isArray(card?.rows) ? card.rows : [];
  const stageOf = (i) => (i === last ? "done" : iFin >= 0 && i >= iFin && i >= iStart ? "in-review" : i >= iStart && iStart >= 0 ? "building" : "not-started");
  const counts = {}, notStarted = [], unknown = [], mine = [], stalled = [];
  let started = 0, inReview = 0, done = 0;
  // In flight: from the start column up to the finish column (no finish column: the last).
  const flightEnd = iFin >= 0 ? iFin : last;
  for (const s of Array.isArray(slices) ? slices : []) {
    const row = rows.find((r) => lowId(r?.slice) === lowId(s?.id)) ?? null;
    if (row) mine.push(row);
    const st = String(row?.status ?? "").trim().toLowerCase();
    const i = row ? cols.indexOf(st) : -1;
    if (i >= 0) counts[st] = (counts[st] ?? 0) + 1;
    else if (row) unknown.push(s.id);
    if (i < 0 || i < iStart) { notStarted.push(s.id); continue; }
    started++;
    if (i === last) done++;
    else if (iFin >= 0 && i >= iFin) inReview++;
    if (i >= iStart && i < flightEnd) {
      const t = String(row.terminal ?? "").trim();
      let off = !t;
      if (t) { try { off = gone(t, String(row.started ?? "").trim() || null) === true; } catch { off = false; } }
      if (off) stalled.push(s.id);
    }
  }
  const total = Array.isArray(slices) ? slices.length : 0;
  const cardCol = card ? (cols.includes(String(card.status ?? "").trim().toLowerCase()) ? String(card.status).trim().toLowerCase() : cols[0] ?? "") : null;
  const out = {
    state: null, total, started, inReview, done, notStarted, unknown, stalled,
    columns: cols.filter((c) => counts[c]).map((c) => ({ column: c, words: columnLabel(c), count: counts[c], stage: stageOf(cols.indexOf(c)) })),
    start: board?.start ?? null, finish: board?.finish ?? null, startWords: columnLabel(board?.start), finishWords: columnLabel(board?.finish),
    card: card ? { id: card.id ?? null, column: cardCol, words: columnLabel(cardCol) } : null,
    onBoard: mine.length > 0, agent: null, why: null,
  };
  // The first live agent on the card (its terminal:, then a row's Terminal), asked in that order, or null.
  const agentOn = () => {
    const seen = new Set();
    for (const [t, at] of [[card?.terminal, card?.started], ...mine.map((r) => [r.terminal, r.started])]) {
      const k = String(t ?? "").trim();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      let on = false;
      try { on = live(k, at || null) === true; } catch { on = false; }
      if (on) return { terminal: k };
    }
    return null;
  };
  if (!total) return { ...out, state: "not-started", why: "no slices" };
  if (done === total) return { ...out, state: "done" };
  if (!mine.length) {
    // No slice rows ("not on the board yet": Add to board writes them), but a card whose agent runs (between its
    // Start and the builder's spec start) is building.
    const a = card ? agentOn() : null;
    return a ? { ...out, state: "building", agent: a } : { ...out, state: "not-started", why: "not on the board yet" };
  }
  if (inReview + done === total) return { ...out, state: "in-review" };
  if (started) return { ...out, state: "building" };
  // Nothing started: an agent on the card makes it building.
  const a = agentOn();
  if (a) return { ...out, state: "building", agent: a };
  return { ...out, state: "not-started", why: `card in ${out.card.words}` };
}

// The build state first in spec list's note: "not started: card in Todo", "building: 1 of 3 slices in Doing, S3 not
// started", "in review: 3 of 3 slices"; null for done (its "2 of 2 slices done" already says it) or no state.
export function buildNote(b) {
  if (!b?.state || b.state === "done") return null;
  if (b.state === "not-started") return `not started: ${b.why ?? "nothing begun"}`;
  const of = `of ${b.total} slice${b.total === 1 ? "" : "s"}`;
  if (b.state === "in-review") return `in review: ${b.inReview} ${of}`;
  const parts = [];
  // Rows at or past the start column, short of the last (the note's "slices done" counts those).
  for (const c of Array.isArray(b.columns) ? b.columns : []) {
    if (c.stage !== "building" && c.stage !== "in-review") continue;
    parts.push(parts.length ? `${c.count} in ${c.words}` : `${c.count} ${of} in ${c.words}`);
  }
  // Rows whose builder closed (specBuildOf stalled): "S1's builder closed", "S1 and S2's builders closed".
  if (b.stalled?.length) parts.push(`${andWords(b.stalled)}'s builder${b.stalled.length > 1 ? "s" : ""} closed`);
  if (b.agent && !b.started) parts.push(`agent in ${b.agent.terminal}`);
  if (b.notStarted?.length) parts.push(`${andWords(b.notStarted)} not started`);
  return `building: ${parts.join(", ")}`;
}

// ---------------------------------------------------------------------------------------------
// Writing a spec

// A new spec: the template's front matter and every heading, status shaping.
export function specSkeleton({ title, by, documents = [], repo = null }) {
  const t = String(title ?? "").trim();
  return [
    "---",
    `title: ${JSON.stringify(t)}`,
    "status: shaping              # shaping | proposed | accepted | declined. Only Herdr sets accepted and declined.",
    `proposed_by: ${yamlQuote(by ?? "agent")}`,
    "accepted_by:                 # written by Herdr when the person accepts",
    "accepted_at:                 # written by Herdr: the date",
    "decisions: []                # full ids it builds on and the ones it proposes",
    `documents: [${documents.join(", ")}]`,
    "---",
    "",
    `# ${t}`,
    "",
    "## Problem", "", "<TBD>", "",
    "## Outcome", "", "<TBD>", "",
    "## Scope", "", "- In: <TBD>", "- Out: None.", "- Later: None.", "",
    "## Decisions", "", "- Builds on: None.", "- Proposes: None.", "- Settled here: None.", "",
    "## Acceptance criteria", "", "1. <TBD> (P0)", "",
    "## Failure cases to check", "", "None.", "",
    "## Slices", "",
    "| Slice | What it delivers | Repo | Depends on | Criteria |",
    "|---|---|---|---|---|",
    `| S1 | <TBD> | ${repo ?? "<TBD>"} | | 1 |`, "",
    "## Clarifications", "", "None.", "",
    "## Open questions", "", "None.", "",
  ].join("\n");
}

// The value part of a front matter line, and its comment (" # …" outside quotes), apart.
function valueAndComment(rest) {
  let q = null;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === "#" && (i === 0 || /\s/.test(rest[i - 1]))) {
      let j = i;
      while (j > 0 && /\s/.test(rest[j - 1])) j--;
      return { value: rest.slice(0, j), comment: rest.slice(j) };
    }
  }
  return { value: rest, comment: "" };
}

// The text with these front matter keys set (null empties a key's value, undefined takes its line out), each line's comment kept,
// a missing key added after `status`; the body byte for byte. Null without front matter.
export function withSpecFront(text, fields) {
  const s = String(text ?? "");
  const fm = splitFront(s);
  if (!fm) return null;
  const nl = /\r\n/.test(fm.head) ? "\r\n" : "\n";
  const lines = fm.head.split(/\r?\n/);
  for (const [k, v] of Object.entries(fields)) {
    const val = v == null || v === "" ? "" : yamlQuote(v);
    const i = lines.findIndex((l) => new RegExp(`^${k}\\s*:`).test(l));
    if (v === undefined) { if (i >= 0) lines.splice(i, 1); continue; }
    if (i >= 0) {
      const { comment } = valueAndComment(lines[i].slice(lines[i].indexOf(":") + 1));
      lines[i] = `${k}:${val ? ` ${val}` : ""}${comment}`;
    } else if (val) {
      const j = lines.findIndex((l) => /^status\s*:/.test(l));
      lines.splice(j >= 0 ? j + 1 : lines.length, 0, `${k}: ${val}`);
    }
  }
  const closeAt = s.lastIndexOf("---", fm.end - 1);
  return `---${nl}${lines.join(nl)}${nl}${s.slice(closeAt)}`;
}


// ---------------------------------------------------------------------------------------------
// A spec's card on the board

export const BOARD_COLUMNS = ["backlog", "todo", "doing", "review", "done"];
// The board's settings as ws-board reads them (boardOf): its columns and its id prefix.
export function boardFacts(cfg, wsId) {
  const b = cfg?.board && typeof cfg.board === "object" ? cfg.board : {};
  const columns = (Array.isArray(b.columns) && b.columns.length ? b.columns : BOARD_COLUMNS).map((c) => String(c).toLowerCase());
  const prefix = String(b.prefix || String(wsId ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 3) || "T").toUpperCase();
  return { columns, prefix };
}
// The same with the board's start and finish columns (boardplan.js boardOf, the same lines: a name the board doesn't
// have falls back as the board's does): what spec start, spec done and Specs' It doesn't move cards by.
export function boardColumns(cfg, wsId) {
  const f = boardFacts(cfg, wsId);
  const b = cfg?.board && typeof cfg.board === "object" ? cfg.board : {};
  const pick = (want, fallback) => (f.columns.includes(String(want ?? "").toLowerCase()) ? String(want).toLowerCase() : fallback);
  return { ...f, start: pick(b.start ?? "doing", f.columns[Math.min(2, f.columns.length - 1)]), finish: pick(b.finish ?? "review", f.columns[f.columns.length - 1]) };
}
// The next free card id, ws-board's nextId (the same lines as idfacts.js nextIdFrom, which this file can't
// import): one more than the highest PREFIX-n.md in tasks/, stepped over while a card names that id in
// parent: (`taken`, compared as text), so a slice card never becomes a deleted parent's stand-in.
export function nextCardId(names, prefix, taken = []) {
  const re = new RegExp(`^${String(prefix).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)\\.md$`, "i");
  let n = 0;
  for (const name of Array.isArray(names) ? names : []) { const m = re.exec(String(name)); if (m) n = Math.max(n, Number(m[1])); }
  const named = new Set((Array.isArray(taken) ? taken : []).map((t) => (typeof t === "string" ? t.trim().toLowerCase() : "")).filter(Boolean));
  let next = n + 1;
  while (named.has(`${prefix}-${next}`.toLowerCase())) next++;
  return `${prefix}-${next}`;
}

// The spec's one card (ADR: a spec is one board card, its slices are rows inside it), before its Slices table is
// written (herdr-ws-spec adds it, slicetable.js withSliceRows, before ## Notes): its title is the spec's, it names
// the spec with spec: and no slice:, it starts in the board's first column, and its text points to the spec's file.
export function specCardText({ id, specId, specTitle, specFile = null, status }) {
  const head = ["---", `id: ${id}`, `title: ${JSON.stringify(String(specTitle || specId))}`, `status: ${status}`, `spec: ${specId}`, "---"];
  const body = [];
  if (specFile) body.push(`Spec: ${specFile}`, "");
  body.push("## Notes", "");
  return `${head.join("\n")}\n${body.join("\n")}`;
}

// A card's front matter line as the board reads it (ws-board/boardplan.js split, unquote and field, the same lines):
// the first line that starts with `key:`, unquoted, a ` #` comment cut. herdr-ws-spec reads `parent:` with it, so the
// command and the board never disagree on which card a card is under.
export function boardField(text, key) {
  const m = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/.exec(String(text ?? ""));
  if (!m) return null;
  const head = m[1] ? m[1].split(/\r?\n/) : [];
  const line = head.find((l) => l.startsWith(`${key}:`));
  if (line === undefined) return null;
  const v = line.slice(key.length + 1).trim();
  if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (v.startsWith("'")) return v.slice(1, v.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
  const hash = v.search(/\s#/);
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}

// A slice's short title: its id (rowTitle passes none) and the first clause of what it delivers, at most about 70
// characters, cut at a word.
export function sliceCardTitle(slice, max = 70) {
  const what = String(slice?.what ?? "").trim();
  const first = what.split(/;\s+|\.\s+|\s+[—–]\s+/)[0].replace(/[.;:,]+$/, "").trim();
  const base = `${slice?.id ?? ""} ${first}`.trim();
  if (base.length <= max) return base;
  const cut = base.slice(0, max - 1);
  const end = cut.lastIndexOf(" ");
  return `${(end > (slice?.id ?? "").length ? cut.slice(0, end) : cut).replace(/[\s,;:(]+$/, "")}…`;
}

// A card's pull request in the words a slice row shows, from the switcher's PR watch
// (~/.herdr/runner/prs.json, items[<card file>].f, prfacts.js' facts), or null.
export function prWords(f) {
  if (!f || typeof f !== "object") return null;
  if (f.state === "merged") return "Merged";
  if (f.state === "closed") return "Closed, not merged";
  if (f.checks?.failed?.length) return "Checks failing";
  if (f.checks?.pending?.length) return "Checks running";
  if (f.draft) return "Draft";
  return "In review";
}

// ---------------------------------------------------------------------------------------------
// Criteria in reviews: reviews.jsonl's lines with a spec and a criterion (they have no id, so the
// decision readers skip them). The latest per (spec, criterion, pull request, else branch) counts.

export const isCriterionReview = (r) => Boolean(r && r.spec && r.criterion != null && !r.id);
// A failure case's answer: { spec, failure: n, verdict, said, … }, in the same file, never with a criterion (so a
// criterion n and a failure case n don't meet, and every reader of criteria passes it by).
export const isFailureReview = (r) => Boolean(r && r.spec && r.failure != null && r.criterion == null && !r.id);
export const SPEC_VERDICTS = ["met", "partly", "differs", "unchecked"];
export const specReviewKey = (r) => `${r.spec}|${r.criterion}|${r.pr != null ? `pr:${r.pr}` : `branch:${r.branch ?? ""}`}`;
// A spec's answers that count, latest first: [{ criterion, verdict, said, pr, card, by, at }].
export function specAnswers(reviews, specId) {
  const m = new Map();
  (reviews ?? []).forEach((r, i) => { if (isCriterionReview(r) && String(r.spec).toLowerCase() === String(specId).toLowerCase()) m.set(specReviewKey(r), { r, i }); });
  return [...m.values()].sort((a, b) => (Date.parse(b.r.at) || 0) - (Date.parse(a.r.at) || 0) || b.i - a.i).map((x) => x.r);
}
// Every answer a spec's criteria got, oldest first (the history specAnswers' latest-per-change hides).
export function specHistory(reviews, specId) {
  return (reviews ?? []).filter((r) => isCriterionReview(r) && String(r.spec).toLowerCase() === String(specId).toLowerCase())
    .map((r, i) => ({ r, i })).sort((a, b) => (Date.parse(a.r.at) || 0) - (Date.parse(b.r.at) || 0) || a.i - b.i).map((x) => x.r);
}

// Every answer a spec's failure cases got, oldest first (criterionTrail(history, n, "failure") reads one).
export function failureHistory(reviews, specId) {
  return (reviews ?? []).filter((r) => isFailureReview(r) && String(r.spec).toLowerCase() === String(specId).toLowerCase())
    .map((r, i) => ({ r, i })).sort((a, b) => (Date.parse(a.r.at) || 0) - (Date.parse(b.r.at) || 0) || a.i - b.i).map((x) => x.r);
}
// The failure case numbers answered that the spec no longer has (its section shortened since): shown, never counted.
export function goneFailures(history, failures) {
  const have = new Set((failures ?? []).map((f) => Number(f.n)));
  return [...new Set((history ?? []).map((r) => Number(r.failure)).filter((n) => Number.isInteger(n) && !have.has(n)))].sort((a, b) => a - b);
}

// How a reviewer knew: run (ran it and saw it work), report (a report says it ran), code (read it).
export const SEEN_WORDS = ["run", "report", "code"];
// An answer's clauses left to check by hand (met --except), as a list: older answers kept one string.
// Each clause on one line (white space runs as one space), each once.
export const exceptOf = (r) => [...new Set((Array.isArray(r?.except) ? r.except : typeof r?.except === "string" ? [r.except] : []).map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean))];
// An answer that settles a check by hand: a met that is the person's own (me: true, from Specs),
// or one that ran it. Any other answer, a partly or differs by the person included, leaves the
// clauses waiting for the next met.
export const settlesHand = (r) => r?.verdict === "met" && (r?.me === true || r?.seen === "run");

// One criterion's answers from specHistory: { answers (newest first), latest, trail, checkByHand }.
// trail: the verdicts in order, a repeat of the one before left out ("partly", "met"). checkByHand:
// the clauses still to check by hand while the latest verdict is met, else null. A met --except
// adds its clauses; they stay through later answers until one settles them (settlesHand): the
// person's, or one that ran it (its own --except clauses then are what's left). Another agent's
// code read doesn't clear them.
// key "failure": a failure case's, from failureHistory.
export function criterionTrail(history, n, key = "criterion") {
  const mine = (history ?? []).filter((r) => Number(r[key]) === Number(n));
  const trail = [];
  for (const r of mine) if (trail[trail.length - 1] !== r.verdict) trail.push(r.verdict);
  let hand = [];
  for (const r of mine) {
    if (settlesHand(r)) hand = exceptOf(r);
    else for (const c of exceptOf(r)) if (!hand.includes(c)) hand.push(c);
  }
  const latest = mine[mine.length - 1] ?? null;
  return { answers: [...mine].reverse(), latest, trail, checkByHand: latest?.verdict === "met" && hand.length ? hand : null };
}

// An answer's verdict in words: "Met; check by hand: <clause>; <clause>" for met --except.
export function verdictWords(r, hand = null) {
  if (!r) return "";
  const w = { met: "Met", partly: "Partly", differs: "Differs", unchecked: "Not checked" }[r.verdict] ?? String(r.verdict ?? "");
  const ex = hand ?? exceptOf(r);
  return r.verdict === "met" && ex.length ? `${w}; check by hand: ${ex.join("; ")}` : w;
}

// Who answered and how, in words: "reviewer fe-review, saw it run"; the person's: "you".
export function answerWho(r) {
  if (!r) return "";
  if (r.me === true) return `you${r.seen === "code" ? ", read the code" : ""}${r.from ? `, from ${r.from}` : ""}`;
  const who = [r.preset, r.by].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" ");
  const how = { run: "saw it run", report: "a report says it ran", code: "read the code" }[r.seen] ?? null;
  return [who, how].filter(Boolean).join(", ");
}

// Per criterion number, its newest answer's verdict: { "3": "differs" }.
export function answerVerdicts(answers, criteria = null) {
  const out = {};
  for (const r of answers) {
    const n = String(Number(r.criterion));
    if (criteria && !criteria.includes(Number(n))) continue;
    if (!(n in out)) out[n] = r.verdict;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// A slice's start and done (herdr-ws-spec spec start, spec done): what to write on the slice's card and on the card
// its slices sit under, or why it's refused. The command reads (the spec, the cards, the board, the answers, who runs
// it, the folder's branch), asks these, and writes only what they answer, over the text it read.

// A card's text with these front matter lines set, as the board writes them (ws-board withFields: plain where YAML
// reads it back the same, else double-quoted): every line of a key is set (the board reads the first, parseFront the
// last), a comment after its value kept; a key it hasn't is added as the front matter's last line; null takes a key's
// lines out. Every other line, and each line's ending, stays as it was. null: no front matter.
export function withCardFields(text, fields) {
  const s = String(text ?? "");
  const open = /^---[ \t]*\r?\n/.exec(s);
  const fm = splitFront(s);
  if (!open || !fm) return null;
  const nl = /\r\n/.test(fm.head) || /^---[ \t]*\r\n/.test(s) ? "\r\n" : "\n";
  // Each line with its own ending; the last one's is the one before the closing ---.
  const tail = s.slice(open[0].length + fm.head.length);
  const lastEnd = /^\r?\n/.exec(tail)?.[0] ?? nl;
  let lines = fm.head === "" ? [] : fm.head.split("\n").map((l, i, a) => (i < a.length - 1 ? (l.endsWith("\r") ? { t: l.slice(0, -1), end: "\r\n" } : { t: l, end: "\n" }) : { t: l, end: lastEnd }));
  for (const [k, v] of Object.entries(fields ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(k)) continue;
    const re = new RegExp(`^${k}\\s*:`);
    if (v === null || v === undefined || v === "") { lines = lines.filter((l) => !re.test(l.t)); continue; }
    let n = 0;
    lines = lines.map((l) => (re.test(l.t) ? (n++, { ...l, t: `${k}: ${yamlQuote(v)}${valueComment(l.t.replace(re, ""))}` }) : l));
    if (!n) lines.push({ t: `${k}: ${yamlQuote(v)}`, end: nl });
  }
  // The closing --- follows the last line's ending, which the tail no longer carries.
  const head = lines.map((l) => l.t + l.end).join("");
  return s.slice(0, open[0].length) + head + tail.replace(/^\r?\n/, "");
}
// The " # comment" after a front matter value, as the board and parseFront cut it, or "".
function valueComment(rest) {
  const r = String(rest ?? "");
  const q = /^\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')(\s+#.*?)?\s*$/.exec(r);
  if (q) return q[1] ?? "";
  if (/^\s*["']/.test(r)) return "";
  const at = r.search(/\s+#/);
  return at >= 0 ? r.slice(at).replace(/\s+$/, "") : "";
}

// A column's place on the board; a status the board hasn't (or none) is its first column, as the board draws it.
const columnAt = (columns, status) => Math.max(0, (columns ?? []).indexOf(String(status ?? "").trim().toLowerCase()));
// A column as the board writes it: "Doing", "In progress".
export const columnLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };
// The tab a card names and the one a terminal is labelled with (herdr.tab) are the same tab: a remote tab's id has
// its machine before a slash on the card (as herdr-ws-spec's cardOfTerminal compares them).
export const sameTab = (cardTab, tab) => Boolean(cardTab) && Boolean(tab) && (String(cardTab) === String(tab) || String(cardTab).endsWith(`/${tab}`));
// A branch name --branch takes (git's rules, the ones a typo breaks): no spaces, no "..", no ~^:?*[\, not starting
// with - or /, not ending with /, . or .lock.
export const okBranchName = (b) => {
  const s = String(b ?? "");
  return /^[^\s~^:?*[\\\x00-\x1f\x7f]+$/.test(s) && !/^[-/]|\/$|\.$|\.lock$|\.\.|\/\/|@\{/.test(s) && s !== "@";
};
const andWords = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const lowId = (v) => String(v ?? "").trim().toLowerCase();

// Whether an agent may build a spec or make its cards (spec cards, spec start and spec done ask this one rule): it
// is accepted, and Herdr recorded the person's Accept. A file that says accepted with no Accept recorded (origin
// "outside": an agent edited it, it was moved, Herdr's state was lost) waits for the person as one not accepted.
// One the person declined, or withdrew after accepting it, isn't waiting for anything: nobody builds it, from its card either.
// sp: { id, status, origin, withdrawn_at }. null when it may, else { ok: false, error, message, … }.
export function buildRefusal(sp) {
  const id = sp?.id ?? "";
  if (sp?.status === "declined") return { ok: false, error: "not accepted", status: "declined", ...(sp.withdrawn_at ? { withdrawn_at: sp.withdrawn_at } : {}),
    message: `${id} was ${sp.withdrawn_at ? `withdrawn on ${sp.withdrawn_at}` : "declined"}: the person doesn't want it built. Stop here; don't build it from its card either.` };
  if (sp?.status !== "accepted") return { ok: false, error: "not accepted", status: sp?.status ?? null, message: `${id} isn't accepted yet: it waits for the person's Accept in Specs. Don't build it until then.` };
  if (sp.origin === "outside") return { ok: false, error: "outside", status: "accepted", origin: "outside", message: `${id} was accepted outside Herdr: it waits for the person's Accept in Specs. Don't build it or make its cards until then.` };
  return null;
}

// ---------------------------------------------------------------------------------------------
// A spec's one card (ADR: a spec is one board card with its slices inside): which card it is, and spec start and
// spec done on its Slices table's rows. The table itself is read and written by slicetable.js (herdr-ws-spec and
// the board import it; this file has no imports): these rules take its rows as read, { slice, title, repo, status,
// branch, pr, terminal, started }, and say which cells to set.

// The spec's card as the commands and Specs find it: a card whose spec: names the spec and that has no slice:, one
// holding a Slices table first, then the lowest id. cards: the board's [{ id, spec, slice, rows }] (rows: null with no
// table). null when there is none.
export function specCardOf(cards, specId) {
  const want = lowId(specId);
  if (!want) return null;
  const byId = (a, b) => String(a.id ?? "").localeCompare(String(b.id ?? ""), undefined, { numeric: true, sensitivity: "base" });
  const mine = (Array.isArray(cards) ? cards : []).filter((c) => c && lowId(c.spec) === want && !lowId(c.slice)).sort(byId);
  return mine.find((c) => Array.isArray(c.rows)) ?? mine[0] ?? null;
}

// Why a card can't be a spec's card, or null: it was a deleted spec's (deleted_spec:), it is another spec's card (its
// spec: names another spec), or a slice card (slice:, the old way of a card per slice).
export function specCardProblem(card, specId) {
  if (!card) return null;
  if (lowId(card.deletedSpec)) return `${card.id} was the card of ${String(card.deletedSpec).trim()}, which was deleted: it isn't another spec's.`;
  if (lowId(card.slice)) return `${card.id} is a slice card (slice: ${String(card.slice).trim()}), so it can't hold the spec's slices.`;
  if (lowId(card.spec) && lowId(card.spec) !== lowId(specId)) return `${card.id} is the card of ${String(card.spec).trim()}: a card holds one spec.`;
  return null;
}

// Which card spec cards writes the spec's Slices table into (criterion 1's order, with the card that holds the
// table already right after --card, so a run again never moves it): given (--card or --parent), else the spec's card
// that holds its table, else shaped (the card the spec was shaped from), else the spec's card (spec:, no table yet),
// else a new card. { card, why: "given" | "table" | "shaped" | "spec", note } or { card: null, make: true, note }, or
// a refusal { ok: false, error: "card", message } for a given card that can't be it. cards: as specCardOf's.
export function specCardPlan({ specId, cards = [], given = null, shaped = null } = {}) {
  const list = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  const byId = (id) => list.find((c) => lowId(c.id) === lowId(id)) ?? null;
  const own = specCardOf(list, specId);
  const notes = [];
  if (given) {
    const k = byId(given);
    if (!k) return { ok: false, error: "card", message: `${given} isn't on the board.` };
    const why = specCardProblem(k, specId);
    if (why) return { ok: false, error: "card", card: k.id, message: why };
    // Another card holds the spec's table already: a spec is one card, so --card can't start a second one.
    if (own && Array.isArray(own.rows) && lowId(own.id) !== lowId(k.id)) return { ok: false, error: "card", card: k.id, holder: String(own.id),
      message: `${own.id} holds ${specId}'s slices already; give --card ${own.id}, or fold it into ${k.id} by hand first.` };
    return { card: String(k.id), why: "given", note: null };
  }
  if (own && Array.isArray(own.rows)) return { card: String(own.id), why: "table", note: null };
  if (shaped) {
    const k = byId(shaped);
    const why = k ? specCardProblem(k, specId) : null;
    if (k && !why) return { card: String(k.id), why: "shaped", note: null };
    if (why) notes.push(`${k.id}, the card the spec was shaped from, is passed over: ${why}`);
  }
  if (own) return { card: String(own.id), why: "spec", note: notes.join(" ") || null };
  return { card: null, make: true, note: notes.join(" ") || null };
}

// The rows spec cards appends: one per slice of the spec the table hasn't, in the spec's order, in the board's first
// column. slices: the spec's [{ id, what, repo }]; rows: the table's (null or [] for none).
export function missingRows(slices, rows, first) {
  const have = new Set((rows ?? []).map((r) => String(r.slice).toUpperCase()));
  return (slices ?? []).filter((s) => !have.has(String(s.id).toUpperCase())).map((s) => ({ slice: String(s.id).toUpperCase(), title: rowTitle(s), repo: s.repo ?? "", status: first }));
}
// A slice's title in its row: the first clause of what it delivers, cut at about 70 characters (sliceCardTitle,
// without the slice's id in front: the row has its own Slice cell).
export const rowTitle = (slice) => sliceCardTitle({ ...slice, id: "" });

// spec cards' answer words (the spec's Surface): "ACM-24: card of acme/gift in Backlog (2 slices: S1, S2)." for a card
// made or given its table, "ACM-24: card of acme/gift, S3 added (3 slices: S1, S2, S3)." for rows added, else "ACM-24 already holds all
// 2 slices of acme/gift.". r: { card, specId, status, made, tableMade, added, slices (every row's id) }.
export function cardsWords(r) {
  const n = r.slices.length;
  const list = `${n} ${n === 1 ? "slice" : "slices"}${n ? `: ${r.slices.join(", ")}` : ""}`;
  const would = r.plan ? " (would be made)" : "";
  if (r.made || r.tableMade) return `${r.card}: card of ${r.specId} in ${columnLabel(r.status)} (${list}).${r.plan && r.made ? would : ""}`;
  if (r.added.length) return `${r.card}: card of ${r.specId}, ${andWords(r.added)} ${r.plan ? "would be " : ""}added (${list}).`;
  return `${r.card} already holds all ${n} ${n === 1 ? "slice" : "slices"} of ${r.specId}.`;
}

// What spec start and spec done check first, in this order: an agent may build the spec (buildRefusal), it has the
// slice, a slice in the last column is done (start), and (start only) the slices it waits for have rows in the board's
// finish column or later, as Build slices… leaves a slice out, or are started on this slice's branch in its repo, or in
// another repo with --chain (chainProblem).
// A refusal { ok: false, error, message, … } or { ok: true, slice, row } (row: the slice's, or null with none yet).
function sliceFirst(ctx, start) {
  const { spec, slice: sliceId, slices = [], card = null, rows = null, board } = ctx;
  const id = spec?.id ?? "";
  const no = buildRefusal(spec);
  if (no) return no;
  const want = String(sliceId ?? "").trim().toUpperCase();
  const sl = slices.find((x) => String(x.id).toUpperCase() === want);
  if (!sl) return { ok: false, error: "slice", slices: slices.map((x) => x.id), message: slices.length ? `${id} has no slice ${sliceId}; its slices are ${andWords(slices.map((x) => x.id))}.` : `${id} has no slices: its Slices table is empty.` };
  const rowOf = (sid) => (card && Array.isArray(rows) ? rows.find((r) => String(r.slice).toUpperCase() === String(sid).toUpperCase()) ?? null : null);
  const row = rowOf(sl.id);
  const cols = board.columns;
  const at = row ? columnAt(cols, row.status) : -1;
  if (start && row && at === cols.length - 1 && cols.indexOf(board.start) !== at) return { ok: false, error: "done", card: card.id, slice: sl.id, status: cols[at], message: `${card.id} (${sl.id}) is in ${columnLabel(cols[at])}: the slice is done. Nothing was written.` };
  if (start) {
    const fin = cols.indexOf(board.finish), st = cols.indexOf(board.start);
    const waiting = [], chained = [], across = [], over = []; // across: the chained ones in another repo; over: the ones a live agent still builds
    for (const a of sl.after ?? []) {
      const r = rowOf(a);
      const ra = r ? columnAt(cols, r.status) : -1;
      if (r && ra >= fin) continue;
      // Started and not finished: built on in the same repo and on the same branch, or in another repo with --chain
      // (chainProblem), else it waits.
      if (r && st >= 0 && ra >= st) {
        const dep = slices.find((x) => String(x.id).toUpperCase() === String(a).toUpperCase()) ?? { id: a };
        const why = chainProblem(ctx, sl, row, dep, r);
        if (!why) {
          chained.push(String(a).toUpperCase());
          const key = String(a).toUpperCase(), term = String(r.terminal ?? "").trim(), on = ctx.agents?.[key];
          if (repoKey(row, sl) !== repoKey(r, dep)) across.push(key);
          // The same --chain takes a branch in this repo over from a live agent: said, since it may have been given for the other repo.
          else if (on?.live && term && term !== ctx.who?.terminal) over.push({ slice: key, name: on.name, terminal: term });
          continue;
        }
        waiting.push({ slice: String(a), card: card.id, status: cols[ra], ...why });
        continue;
      }
      waiting.push({ slice: String(a), card: r ? card.id : null, status: r ? cols[ra] : null });
    }
    if (waiting.length) {
      const plain = waiting.filter((x) => !x.why), told = waiting.filter((x) => x.why);
      const words = plain.map((x) => `${x.slice} (${x.card ? `in ${columnLabel(x.status)}` : "not on a card yet"})`);
      const L = plain.length ? [`${sl.id} waits for ${andWords(words)}: build and review ${plain.length > 1 ? "those" : "that"} first.`] : [];
      for (const x of told) L.push(x.words);
      if (told.length) L.push("Nothing was written.");
      return { ok: false, error: "waits", slice: sl.id, waiting: waiting.map(({ words: _x, ...w }) => w), ...(told.length && !plain.length ? { why: told[0].why } : {}), message: L.join(" ") };
    }
    return { ok: true, slice: sl, row, chained, across, over };
  }
  return { ok: true, slice: sl, row };
}

// A row's repo: its own Repo cell, else its slice's in the spec ("" for a spec in one repo).
const repoKey = (row, slice) => String(row?.repo || slice?.repo || "").trim().toLowerCase();

// Whether spec start may build a slice on a dependency that is started but not finished (its row from the start column
// up to the finish column). In another repo: only with --chain (ctx.chain: the caller says the contract the two repos
// share is settled), whatever its branch and agent, which stay as they are. In the same repo, one builder chains slices
// on one branch, one commit each. It may when the
// two are in the same repo, the dependency's row has a branch and this slice's would be the same one (--branch, else
// this folder's branch, else the row's own), and the dependency's Terminal is this terminal, empty, or an agent that
// isn't live any more; another live agent's only with --chain (a fresh helper taking over its branch).
// ctx.agents: { [slice]: rowAgent's { live, name, unknown, why } } for the dependencies' terminals. null when it may,
// else { why: "repo" | "branch" | "agent" | "unknown", words, … }.
function chainProblem(ctx, sl, row, dep, depRow) {
  const { board, who = {}, branch = {}, agents = {}, chain = false } = ctx;
  const id = String(dep.id).toUpperCase();
  const at = columnLabel(board.columns[columnAt(board.columns, depRow.status)]);
  const mine = repoKey(row, sl), theirs = repoKey(depRow, dep);
  // A row that names no repo beside one that does: nobody can say whether they share a branch, --chain or not.
  if (mine !== theirs && (!mine || !theirs)) return { why: "repo", repo: theirs || null, words: `${sl.id} waits for ${id}, in ${at}, and ${mine ? id : sl.id}'s row names no repo, so it can't tell whether the two share a branch. Set its Repo, or finish and review ${id} first.` };
  // Started from this terminal already: run again (for its branch, say), there's nothing new to affirm.
  const mineAlready = Boolean(who.terminal) && String(row?.terminal ?? "").trim() === who.terminal && columnAt(board.columns, row.status) >= board.columns.indexOf(board.start);
  if (mine !== theirs && (chain || mineAlready)) return null;
  if (mine !== theirs) return { why: "repo", repo: theirs || null, words: `${sl.id} waits for ${id}, in ${at} in ${theirs}: ${sl.id} is in ${mine}, so it can't be built on ${id}'s branch. Finish and review ${id} first, or pass --chain once the shared contract is settled.` };
  const depBranch = String(depRow.branch ?? "").trim() || null;
  const myBranch = branch.name ?? (String(row?.branch ?? "").trim() || null);
  if (!depBranch) return { why: "branch", branch: null, words: `${sl.id} waits for ${id}, in ${at} with no branch on its row, so it can't tell it's building on the same branch. Finish and review ${id} first, or run spec start ${id} again from its branch.` };
  if (myBranch !== depBranch) return { why: "branch", branch: depBranch, mine: myBranch, words: myBranch
    ? `${sl.id} waits for ${id}, in ${at} on ${depBranch}: ${sl.id} would be on ${myBranch}. Build it on ${depBranch} (run this from that branch, or --branch ${depBranch}), or finish and review ${id} first.`
    : `${sl.id} waits for ${id}, in ${at} on ${depBranch}: this folder has no branch of its own for ${sl.id}. Run this from ${depBranch}, or pass --branch ${depBranch}.` };
  const term = String(depRow.terminal ?? "").trim();
  if (!term || (who.terminal && term === who.terminal) || chain) return null;
  const a = agents[id] ?? { unknown: true };
  if (a.unknown) return { why: "unknown", terminal: term, words: `${sl.id} waits for ${id}, in ${at} on ${depBranch} with an agent in ${term}, and hc couldn't say whether it's still there. Try again from a Herdr terminal, or pass --chain to build on it anyway.` };
  if (a.live) return { why: "agent", terminal: term, agent: { name: a.name, terminal: term }, words: `${sl.id} waits for ${id}, which ${a.name} in ${term} is building on ${depBranch} (in ${at}). Leave ${sl.id} to it, or pass --chain to take over from it on ${depBranch}.` };
  return null;
}

// The rows as they are once `set` ({ S1: { status, … } }) is written.
const rowsAfter = (rows, set) => (rows ?? []).map((r) => ({ ...r, ...Object.fromEntries(Object.entries(set[String(r.slice).toUpperCase()] ?? {}).filter(([, v]) => v != null)) }));

// The card's own lines after a start or a done, given its rows as they will be: { status?, branch? }.
// - start: to the start column when it sits before it, or in the last column (a spec closed, a slice opened again).
//   Never back from the finish column (Review): the person's review moves it back (It doesn't).
// - done: to the finish column once every slice of the spec has a row in the finish column or later and it sits
//   before it (also where the finish column is the board's last). Never backwards.
// - branch: (start) the slice's branch when every started row (one with a Started date) is in one repo; with rows in
//   several repos it stays as it is (each row holds its own).
// slices: the spec's [{ id, repo }].
export function cardFieldsAfter(kind, { card, rows = [], slices = [], board, branch = null }) {
  const cols = board.columns;
  const at = columnAt(cols, card?.status), st = cols.indexOf(board.start), fin = cols.indexOf(board.finish);
  const out = {};
  if (kind === "start") {
    if (st >= 0 && (at < st || (at === cols.length - 1 && at !== st))) out.status = board.start;
    if (branch) {
      const repoOf = (r) => String(r.repo || slices.find((s) => String(s.id).toUpperCase() === String(r.slice).toUpperCase())?.repo || "").trim().toLowerCase();
      const repos = new Set(rows.filter((r) => String(r.started ?? "").trim()).map(repoOf));
      if (repos.size <= 1 && branch !== (card?.branch ?? null)) out.branch = branch;
    }
    return out;
  }
  if (fin < 0 || at >= fin) return out;
  const every = slices.every((sl) => { const r = rows.find((x) => String(x.slice).toUpperCase() === String(sl.id).toUpperCase()); return r && columnAt(cols, r.status) >= fin; });
  if (slices.length && every) out.status = board.finish;
  return out;
}

// spec start <id> <slice>. ctx: { spec: { id, status, origin }, slice (its id as typed), slices: [{ id, after,
// criteria, repo }], card: the spec's card as read ({ id, status, branch }, null with none), rows: its table's rows
// (null with no table), board: { columns, start, finish }, who: { terminal, program } (no terminal: not run in a
// Herdr terminal), agent: { live, name, unknown, why } for the terminal the row names (null when it names none),
// branch: { name } or { name: null, why: "default" | "detached" | "outside", base }, today: "2026-12-04" }.
// Answers a refusal; { ok: true, make: true } when the spec has no card or the card no row for the slice (spec cards
// writes them, then this is asked again); or { ok: true, card, slice, from, status, set (the row's cells to write,
// {} for none), fields (the card's lines to write), already, back, branch, branchWritten, branchWas, branchWhy,
// terminal, program, cardMoved }.
export function sliceStart(ctx) {
  const first = sliceFirst(ctx, true);
  if (!first.ok) return first;
  const { slice: sl, row } = first;
  if (!row) return { ok: true, make: true, slice: sl.id };
  const { card, board, who = {}, branch = {}, today } = ctx;
  const agent = ctx.agent ?? ctx.agents?.[sl.id] ?? null;
  const cols = board.columns;
  const at = columnAt(cols, row.status), st = cols.indexOf(board.start), fin = cols.indexOf(board.finish);
  const rowTerm = String(row.terminal ?? "").trim();
  const same = Boolean(who.terminal) && rowTerm === who.terminal;
  if (rowTerm && !same && agent?.unknown) return { ok: false, error: "unknown", card: card.id, slice: sl.id, agent: { terminal: rowTerm }, ...(agent.why ? { why: agent.why } : {}),
    message: agent.why === "missing"
      ? `${card.id} (${sl.id}) names an agent in ${rowTerm}, and hc isn't on PATH here to say whether it's still there. Nothing was written; run this from a Herdr terminal.`
      : `${card.id} (${sl.id}) names an agent in ${rowTerm}, and hc couldn't say whether it's still there. Nothing was written; try again.` };
  if (rowTerm && !same && agent?.live) return { ok: false, error: "agent", card: card.id, slice: sl.id, agent: { name: agent.name, terminal: rowTerm }, message: `${card.id} (${sl.id}) has ${agent.name} on it, in ${rowTerm}. Leave this slice to it.` };
  const already = same && at >= st && at < fin;
  const set = {};
  const was = String(row.branch ?? "").trim() || null;
  if (branch.name && branch.name !== was) set.branch = branch.name;
  if (!already) {
    set.status = board.start;
    set.terminal = who.terminal ?? "";
    set.started = today;
  }
  // Only what changes: a cell set to what it says already isn't written.
  for (const f of Object.keys(set)) if (String(set[f] ?? "") === String(row[f] ?? "")) delete set[f];
  const rowBranch = branch.name ?? was;
  const after = rowsAfter(ctx.rows, { [sl.id]: { ...set, ...(rowBranch ? { branch: rowBranch } : {}) } });
  const fields = cardFieldsAfter("start", { card, rows: after, slices: ctx.slices, board, branch: rowBranch });
  return {
    ok: true, card: card.id, slice: sl.id, chained: first.chained ?? [], across: first.across ?? [], over: first.over ?? [], from: row.status || null, status: already ? cols[at] : board.start, set: Object.keys(set).length ? { [sl.id]: set } : {}, fields, already,
    back: !already && at >= fin, branch: rowBranch, branchWritten: "branch" in set, branchWas: "branch" in set && was ? was : null,
    branchWhy: rowBranch ? null : branch.why ?? null, branchBase: branch.base ?? null,
    terminal: who.terminal ?? null, program: who.terminal ? who.program ?? "agent" : null, cardMoved: fields.status ?? null,
  };
}

// spec done <id> <slice>. ctx: sliceStart's spec, slice, slices (with criteria), card, rows and board; trails: { [n]:
// criterionTrail(history, n) } for the slice's criteria; branch: as sliceStart's.
// Answers a refusal (criteria with no answer or whose newest answer differs: missing, differs) or { ok: true, card,
// slice, from, status, set, fields, already, neverStarted, answers: [{ criterion, verdict, hand }], branch,
// branchWritten, branchWhy, cardMoved }. The answers are checked first, whatever column the row is in; a row in the
// finish column or later with its answers in is done already (the card still follows, when every row is there).
export function sliceDone(ctx) {
  const first = sliceFirst(ctx, false);
  if (!first.ok) return first;
  const { slice: sl, row } = first;
  const id = ctx.spec?.id ?? "";
  if (!row) return { ok: false, error: "nocard", slice: sl.id, message: `${sl.id} isn't on a card yet: herdr-ws-spec spec start ${id} ${sl.id} puts it on the spec's card when the slice's work begins.` };
  const { card, board, trails = {}, branch = {} } = ctx;
  const cols = board.columns;
  const at = columnAt(cols, row.status), st = cols.indexOf(board.start), fin = cols.indexOf(board.finish);
  const answers = (sl.criteria ?? []).map((n) => {
    const t = trails[n] ?? trails[String(n)] ?? null;
    return { criterion: Number(n), verdict: t?.latest?.verdict ?? null, hand: t?.checkByHand ?? null };
  });
  const missing = answers.filter((a) => !a.verdict).map((a) => a.criterion);
  const differs = answers.filter((a) => a.verdict === "differs").map((a) => a.criterion);
  if (missing.length || differs.length) {
    const bits = [];
    if (missing.length) bits.push(`${missing.length > 1 ? "criteria" : "criterion"} ${andWords(missing.map(String))} ${missing.length > 1 ? "have" : "has"} no answer`);
    if (differs.length) bits.push(`${differs.length > 1 ? "criteria" : "criterion"} ${andWords(differs.map(String))} ${differs.length > 1 ? "differ" : "differs"}`);
    const there = at >= fin ? ` Its row on ${card.id} is in ${columnLabel(cols[at])} already; it stays there.` : "";
    return { ok: false, error: "answers", card: card.id, slice: sl.id, status: cols[at], missing, differs, answers, ...(at >= fin ? { already: true } : {}), message: `${sl.id} isn't done: ${bits.join(", ")}.${there} Record ${missing.length + differs.length > 1 ? "them" : "it"} with herdr-ws-spec spec review, then run this again.` };
  }
  const was = String(row.branch ?? "").trim() || null;
  const already = at >= fin;
  const set = already ? {} : { status: board.finish };
  // The branch by start's rule, on a row that has none yet (one never started, or started outside a branch), and only
  // when the row is in this folder's repo (branch.repo), or in the repo of a row already on that branch: a branch of
  // api never lands on a web row (spec done --all from api).
  const rowRepo = repoKey(row, sl);
  const sliceOf = (r) => (ctx.slices ?? []).find((x) => String(x.id).toUpperCase() === String(r.slice).toUpperCase());
  const branchFits = !rowRepo || (branch.repo ? String(branch.repo).toLowerCase() === rowRepo
    : (ctx.rows ?? []).some((r) => String(r.branch ?? "").trim() === branch.name && repoKey(r, sliceOf(r)) === rowRepo));
  const otherRepo = !already && !was && branch.name && !branchFits;
  if (!already && !was && branch.name && branchFits) set.branch = branch.name;
  const after = rowsAfter(ctx.rows, { [sl.id]: set });
  const fields = cardFieldsAfter("done", { card, rows: after, slices: ctx.slices, board });
  return {
    ok: true, card: card.id, slice: sl.id, from: row.status || null, status: already ? cols[at] : board.finish, set: Object.keys(set).length ? { [sl.id]: set } : {}, fields, already,
    neverStarted: !already && at < st && !String(row.started ?? "").trim(), answers,
    branch: was ?? (otherRepo ? null : branch.name ?? null), branchWritten: "branch" in set,
    branchWhy: was ? null : otherRepo ? "repo" : branch.name ? null : branch.why ?? null, branchBase: branch.base ?? null,
    ...(otherRepo ? { branchRepo: rowRepo, hereRepo: branch.repo ? String(branch.repo) : null } : {}),
    cardMoved: fields.status ?? null,
  };
}

// spec start and spec done for several slices at once (ctx.slice: their ids, in the order given; one id is the
// one-slice case): each is decided on the rows and card as the ones before it leave them, so S2 after S1 sees S1
// started on this branch by this terminal. The first refusal is the answer (nothing is written for any of them), as is
// a slice with no row yet ({ ok: true, make: true }: spec cards writes the rows, then this is asked again). Else
// { ok: true, card, set (every slice's cells), fields (the card's lines, the last step's over the first's), cardMoved,
// results: [each slice's own answer, as sliceStart or sliceDone gives it] }.
function slicesFold(ctx, one) {
  const ids = [...new Set((Array.isArray(ctx.slice) ? ctx.slice : [ctx.slice]).map((x) => String(x ?? "").trim().toUpperCase()).filter(Boolean))];
  let rows = ctx.rows, card = ctx.card;
  const set = {}, fields = {}, results = [];
  for (const id of ids) {
    const r = one({ ...ctx, slice: id, rows, card });
    if (!r.ok || r.make) return ids.length > 1 ? { ...r, slices: ids } : r;
    for (const [k, v] of Object.entries(r.set ?? {})) set[k] = { ...(set[k] ?? {}), ...v };
    Object.assign(fields, r.fields ?? {});
    rows = rowsAfter(rows, r.set ?? {});
    card = { ...card, ...(r.fields ?? {}) };
    results.push(r);
  }
  return { ok: true, card: ctx.card?.id ?? null, set, fields, cardMoved: fields.status ?? null, results };
}
// One start has one branch (this folder's, or --branch), so a slice and one it waits for in another repo aren't started
// by the same call: the second repo's row would name the first one's branch.
export function slicesStart(ctx) {
  const r = slicesFold(ctx, sliceStart);
  if (!r.ok || r.make) return r;
  const ids = r.results.map((x) => x.slice);
  const x = r.results.find((y) => (y.across ?? []).some((a) => ids.includes(a)));
  if (!x) return r;
  const on = x.across.filter((a) => ids.includes(a));
  return { ok: false, error: "repos", card: r.card ?? ctx.card?.id ?? null, slice: x.slice, across: on,
    message: `${x.slice} and ${andWords(on)} are in different repos, and one start writes one branch. Start each repo's slices on their own, from that repo's worktree. Nothing was written.` };
}
// spec done for slices: as each one's, and the done that finishes the spec, decided as the card's move is
// (cardFieldsAfter: every one of the spec's slices has a row in the finish column or later after it, a row of a slice
// the spec no longer has not counting), with a row moved now or the card moving now, also waits for the spec's failure cases (ctx.failures: [{ n, text }],
// ctx.failureTrails: { [n]: criterionTrail(failureHistory, n, "failure") }): refused while one has no answer or its
// newest answer differs, nothing written. Earlier slices' done never waits for them. A finishing answer has
// failures: [{ n, verdict, hand }] (partly and not checked let it through, named as a criterion's are).
export function slicesDone(ctx) {
  const r = slicesFold(ctx, sliceDone);
  if (!r.ok || r.make) return r;
  const board = ctx.board;
  const fin = board.columns.indexOf(board.finish);
  const rows = rowsAfter(ctx.rows, r.set ?? {}) ?? [];
  const slices = ctx.slices ?? [];
  const every = slices.length > 0 && slices.every((sl) => { const x = rows.find((y) => String(y.slice).toUpperCase() === String(sl.id).toUpperCase()); return x && columnAt(board.columns, x.status) >= fin; });
  const finishing = every && (r.results.some((x) => !x.already) || Boolean(r.cardMoved));
  if (!finishing || !(ctx.failures ?? []).length) return r;
  const trails = ctx.failureTrails ?? {};
  const failures = ctx.failures.map((f) => {
    const t = trails[f.n] ?? trails[String(f.n)] ?? null;
    return { n: Number(f.n), verdict: t?.latest?.verdict ?? null, hand: t?.checkByHand ?? null };
  });
  const missing = failures.filter((a) => !a.verdict).map((a) => `F${a.n}`);
  const differs = failures.filter((a) => a.verdict === "differs").map((a) => `F${a.n}`);
  if (missing.length || differs.length) {
    const id = ctx.spec?.id ?? "";
    const which = andWords(r.results.map((x) => x.slice));
    const bits = [];
    if (missing.length) bits.push(`failure ${missing.length > 1 ? "cases" : "case"} ${andWords(missing)} ${missing.length > 1 ? "have" : "has"} no answer`);
    if (differs.length) bits.push(`${missing.length ? "" : `failure ${differs.length > 1 ? "cases" : "case"} `}${andWords(differs)} ${differs.length > 1 ? "differ" : "differs"}`);
    const n = missing.length + differs.length;
    return { ok: false, error: "failures", card: r.card, slices: r.results.map((x) => x.slice), missingFailures: missing, differsFailures: differs, failures,
      message: `${which} would finish ${id}: ${bits.join(", and ")}. Record ${n > 1 ? "them" : "it"} with herdr-ws-spec spec review ${id} F<n>, then run this again.` };
  }
  return { ...r, failures };
}
// The failure cases' line after a done that finished the spec: "Failure cases: F1 met; F2 partly; F3 not checked."
export function doneFailuresLine(failures) {
  if (!failures?.length) return null;
  const v = (a) => ({ met: "met", partly: "partly", unchecked: "not checked" }[a.verdict] ?? String(a.verdict)) + (a.verdict === "met" && a.hand?.length ? `, with ${a.hand.length > 1 ? `${a.hand.length} checks` : "a check"} by hand waiting` : "");
  return `Failure cases: ${failures.map((a) => `F${a.n} ${v(a)}`).join("; ")}.`;
}

// The branch line's words when a row has no branch: after a start or a done.
function noBranchWords(r) {
  if (r.branch || !r.branchWhy) return "";
  if (r.branchWhy === "repo") return ` No branch on its row: it is in ${r.branchRepo}${r.hereRepo ? `, and this folder is in ${r.hereRepo}` : ", not this branch's repo"}. Run spec start for it from its own worktree when its work begins.`;
  const why = r.branchWhy === "default" ? `this folder is on ${r.branchBase ?? "the default branch"}${r.branchBase ? ", the default branch" : ""}`
    : r.branchWhy === "detached" ? "this folder has no branch checked out" : "this folder isn't in a git repository";
  return ` No branch on its row: ${why}. Run this again from the slice's worktree, or with --branch <name>.`;
}
// spec start's answer, after any spec cards line: the row, then the card when it moved.
export function startWords(r) {
  const on = r.branch ? `, on ${r.branch}` : "";
  // Built on a slice still being built in another repo (--chain): said, since that one's contract can still move.
  const agent = `${r.terminal ? `, with ${r.program} in ${r.terminal}` : ", with no agent on it"}${r.across?.length ? ` (chained on ${andWords(r.across)})` : ""}`;
  let line = r.already
    ? `${r.card} (${r.slice}) is started already: in ${columnLabel(r.status)}${on}${agent}.${r.branchWritten ? ` Its branch is ${r.branch} now${r.branchWas ? ` (it was ${r.branchWas})` : ""}.` : ""}`
    : `${r.card} (${r.slice}) is ${r.back ? "back " : ""}in ${columnLabel(r.status)}${on}${agent}.`;
  if (r.branchWas && !r.already) line += ` Its branch was ${r.branchWas}.`;
  for (const o of r.over ?? []) line += ` It builds on ${o.slice}, which ${o.name} in ${o.terminal} is still on: two agents are on that branch now.`;
  if (!r.terminal) line += " This wasn't run in a Herdr terminal, so the board shows no agent on its row.";
  line += noBranchWords(r);
  const L = [line];
  if (r.cardMoved) L.push(`${r.card} moved to ${columnLabel(r.cardMoved)}.`);
  return L.join("\n");
}
// The card's line after a done that moved it: "every slice is in Review", or "… in Review or later" when some are past
// it. null when it didn't move.
export function doneCardLine(card, moved, { board = null, rows = null } = {}) {
  if (!moved) return null;
  const fin = board ? board.columns.indexOf(board.finish) : -1;
  const past = board && rows ? rows.some((x) => columnAt(board.columns, x.status) > fin) : false;
  return `${card} moved to ${columnLabel(moved)}: every slice is in ${columnLabel(moved)}${past ? " or later" : ""}.`;
}
// spec done's answer: the row and each criterion's newest answer, then the card when it moved.
export function doneWords(r, { board = null, rows = null } = {}) {
  const said = (a) => {
    const v = { met: "met", partly: "partly", unchecked: "not checked" }[a.verdict] ?? String(a.verdict);
    const hand = a.verdict === "met" && a.hand?.length ? `, with ${a.hand.length > 1 ? `${a.hand.length} checks` : "a check"} by hand waiting` : "";
    return `${v}${hand}`;
  };
  const cardLine = doneCardLine(r.card, r.cardMoved, { board, rows });
  const crit = r.answers.map((a, i) => `${i ? "criterion" : "Criterion"} ${a.criterion}: ${said(a)}`).join("; ");
  if (r.already) return [`${r.card} (${r.slice}) is in ${columnLabel(r.status)} already${cardLine ? "" : "; nothing was written"}.${crit ? ` ${crit}.` : ""}`, cardLine].filter(Boolean).join("\n");
  let line = `${r.card} (${r.slice}) is in ${columnLabel(r.status)}${r.branchWritten ? `, on ${r.branch}` : ""}.${crit ? ` ${crit}.` : ""}`;
  if (r.neverStarted) line += ` It was never started: spec start didn't run for ${r.slice}, so its row has no agent or started date.${noBranchWords(r)}`;
  return [line, cardLine].filter(Boolean).join("\n");
}

// spec unstart <id> <slice>...: each named row back to the board's first column, its Terminal and Started cleared,
// and its Branch cleared unless that branch holds work (ctx.branches[slice].kept: commits not on the repo's default
// branch, or a pull request); the card back to the column before the start column once no row is at or past it (only
// from the start column itself), and its branch: line out once no row has a Branch. Only the card is written, never
// git. Refused, nothing written, for a slice the spec hasn't, a row before the start column (not started), one in the
// finish column or later, or one another live agent is on (ctx.agents[slice]: rowAgent's answer, asked for each named
// row whose terminal isn't the caller's; hc not answering refuses too). Several slices: one refusal writes none.
// ctx: sliceStart's spec, slices, card, rows, board and who; slice: the ids; branches: { [slice]: { kept, why,
// commits, unknown } } for rows with a Branch. Answers a refusal or { ok: true, card, results: [{ slice, from, to,
// branch, kept, why, commits, unknown }], set, fields, cardMoved, cardWas, branchRemoved }.
export function slicesUnstart(ctx) {
  const { card = null, board, who = {} } = ctx;
  const ids = Array.isArray(ctx.slice) ? ctx.slice : [ctx.slice];
  const cols = board.columns, st = cols.indexOf(board.start), fin = cols.indexOf(board.finish);
  const first = cols[0];
  const set = {}, results = [];
  for (const id of ids) {
    const f = sliceFirst({ ...ctx, slice: id }, false);
    if (!f.ok) return f;
    const { slice: sl, row } = f;
    const at = row ? columnAt(cols, row.status) : -1;
    if (!row || st < 0 || at < st) {
      return { ok: false, error: "not-started", slice: sl.id, status: row ? cols[at] : null,
        message: row ? `${sl.id} isn't started (it's in ${columnLabel(cols[at])}), so there is nothing to put back. Nothing written.`
          : `${sl.id} isn't started (it has no row${card ? ` on ${card.id}` : ""} yet), so there is nothing to put back. Nothing written.` };
    }
    if (fin >= 0 && at >= fin) {
      return { ok: false, error: "finished", slice: sl.id, status: cols[at],
        message: `${sl.id} is in ${columnLabel(cols[at])}: Put back takes only a slice before ${columnLabel(cols[fin])}. Nothing written.` };
    }
    const term = String(row.terminal ?? "").trim();
    const branch = String(row.branch ?? "").trim() || null;
    const mine = Boolean(who.terminal) && term === who.terminal;
    const a = term && !mine ? ctx.agents?.[sl.id] ?? { unknown: true } : null;
    if (a?.unknown) {
      return { ok: false, error: "unknown", slice: sl.id, agent: { terminal: term }, ...(a.why ? { why: a.why } : {}),
        message: a.why === "missing"
          ? `${sl.id} names an agent in ${term}, and hc isn't on PATH here to say whether it's still there. Nothing written; run this from a Herdr terminal.`
          : `${sl.id} names an agent in ${term}, and hc couldn't say whether it's still there. Nothing written; try again.` };
    }
    if (a?.live) {
      return { ok: false, error: "agent", slice: sl.id, agent: { name: a.name, terminal: term },
        message: `${a.name} in ${term} is building ${sl.id}${branch ? ` on ${branch}` : ""}. Go to it, or close it first. Nothing written.` };
    }
    const b = branch ? ctx.branches?.[sl.id] ?? null : null;
    // A branch nobody could look at stays: clearing it could lose the way back to the work.
    const kept = Boolean(branch) && (!b || b.kept !== false);
    const cells = { status: first, terminal: "", started: "" };
    if (branch && !kept) cells.branch = "";
    // Only what changes.
    for (const k of Object.keys(cells)) if (String(cells[k]) === String(row[k] ?? "").trim()) delete cells[k];
    if (Object.keys(cells).length) set[sl.id] = cells;
    results.push({ slice: sl.id, from: cols[at], to: first, branch, kept, why: b?.why ?? (branch ? "nobody could look at it" : null), commits: b?.commits ?? null, unknown: Boolean(branch && (!b || b.unknown)) });
  }
  const after = rowsAfter(ctx.rows, set);
  const cardAt = columnAt(cols, card?.status);
  const fields = {};
  // The card follows its rows: none left at or past the start column, a card in the start column goes to the one before.
  const started = after.some((r) => columnAt(cols, r.status) >= st);
  if (!started && st > 0 && cardAt === st) fields.status = cols[st - 1];
  if (String(card?.branch ?? "").trim() && !after.some((r) => String(r.branch ?? "").trim())) fields.branch = null;
  return { ok: true, card: card.id, results, set, fields, cardMoved: fields.status ?? null, cardWas: cols[cardAt], branchRemoved: "branch" in fields };
}

// spec unstart's line for a slice (the spec's Surface): "S1 back to Backlog: feat/x kept on its row (2 commits not on
// main).", "S1 back to Backlog: branch cleared (feat/x has nothing that isn't on main).", "S1 back to Backlog (no
// branch on its row)."
export function unstartWords(x) {
  const to = columnLabel(x.to);
  if (!x.branch) return `${x.slice} back to ${to} (no branch on its row).`;
  if (x.kept) return `${x.slice} back to ${to}: ${x.branch} kept on its row (${x.why}).`;
  return `${x.slice} back to ${to}: branch cleared (${x.why}).`;
}
// And the card's: "HER-77 back to Todo; its branch: line removed.", "HER-77 stays in Todo."
export function unstartCardLine(r) {
  const tail = r.branchRemoved ? "; its branch: line removed" : "";
  return r.cardMoved ? `${r.card} back to ${columnLabel(r.cardMoved)}${tail}.` : `${r.card} stays in ${columnLabel(r.cardWas)}${tail}.`;
}

// ---------------------------------------------------------------------------------------------
// What the person accepted, and who accepted it

// The front matter keys Herdr itself writes (status changes, accept, propose).
const HERDR_FRONT_KEYS = /^(status|proposed_by|proposed_at|accepted_by|accepted_at|withdrawn_at)\s*:/;

// A spec's text as it was accepted: the front matter without Herdr's keys, the body with the
// Slices table's Card cells emptied (spec cards wrote them before a spec was one card), line ends and trailing spaces evened.
// So Herdr's own writes, a squash merge or a rebase leave it the same; an edit to what it says doesn't.
export function acceptedText(text) {
  const s = String(text ?? "").replace(/\r\n?/g, "\n");
  const fm = splitFront(s);
  const head = fm ? fm.head.split("\n").filter((l) => !HERDR_FRONT_KEYS.test(l)).join("\n") : "";
  const body = fm ? fm.body : s;
  const lines = body.split("\n");
  let inSlices = false, header = null, fence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && /^##\s+/.test(l)) { inSlices = /^##\s+slices\s*#*\s*$/i.test(l.trim()); header = null; continue; }
    if (!inSlices || !/^\s*\|/.test(l)) { if (header && l.trim()) inSlices = false; continue; }
    const cells = tableCells(l);
    if (!header) { header = cells.map((c) => plainCell(c).toLowerCase()); continue; }
    const ci = header.indexOf("card");
    if (ci < 0 || cells.every((c) => /^:?-*:?$/.test(c))) continue;
    lines[i] = cells.map((c, j) => (j === ci ? "" : c.trim())).join("|");
  }
  const tidy = (t) => t.split("\n").map((l) => l.replace(/[ \t]+$/, "")).join("\n").trim();
  return `${tidy(head)}\n---\n${tidy(lines.join("\n"))}`;
}

// A short fingerprint of acceptedText (53-bit, as hex): what .specs.json keeps at Accept.
export function specFingerprint(text) {
  const str = acceptedText(text);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// Changed since the person accepted it: the fingerprint kept at Accept differs from the file's now.
// No fingerprint kept (nothing to compare with): false.
export const changedAfterAccept = (status, entry, text) =>
  status === "accepted" && Boolean(entry?.accepted_sum) && specFingerprint(text) !== entry.accepted_sum;

// Who accepted a spec. For specs Herdr's own record decides, never the file: accepted with Herdr's
// accept recorded in .specs.json (accepted_ts, cleared by a later propose) is "herdr"; accepted any
// other way, accepted_by filled in or not, is "outside". Not accepted: as for decisions.
// An accepted spec is Herdr's when this machine recorded the Accept (.specs.json's accepted_ts). Without
// that record, git vouches where it can: a text committed in main's checkout with no uncommitted change
// (accepted on another machine, or before .specs.json was lost, then merged) takes the file's word, as a
// decision does (originOf). An uncommitted copy, a worktree's copy and a spec in the workspace's folder
// need Herdr's own record: without it they are accepted outside Herdr.
// where: { committed } (the copy is main's, tracked and unchanged).
export function specOriginOf(sp, entry, where = {}) {
  if (sp.status === "accepted") {
    if (entry?.accepted_ts) return "herdr";
    if (where?.committed === true) return originOf(sp, entry?.origin === "outside" ? {} : entry);
    return "outside";
  }
  return originOf(sp, entry);
}
// The paths `git status --porcelain` names (a rename's both sides, quotes taken off). The status letters
// are read by pattern: an output trimmed by the caller has lost the first line's leading space.
export function porcelainPaths(text) {
  const out = new Set();
  const unq = (p) => (/^".*"$/.test(p) ? p.slice(1, -1).replace(/\\(["\\])/g, "$1") : p);
  for (const line of String(text ?? "").split("\n")) {
    const m = /^[ MADRCUT?!]{1,2} (.+)$/.exec(line);
    if (m) for (const p of m[1].split(" -> ")) out.add(unq(p.trim()));
  }
  return out;
}

// The .specs.json entry after this look (null: no change): its status, and origin "outside" for a
// spec accepted outside Herdr.
export function nextSpecSeen(sp, entry, at) {
  const want = { ...(entry ?? {}), status: sp.status };
  if (sp.status === "accepted" && sp.origin === "outside") want.origin = "outside";
  if (!entry) want.first_at = at;
  if (entry && entry.status === want.status && (entry.origin ?? null) === (want.origin ?? null)) return null;
  return want;
}

// Several worktrees hold one new spec (a branch made from an unmerged spec/ branch carries it too):
// the copy listed is the one on spec/<slug>, else on another spec/ branch, else the one changed last.
// copies: [{ branch, at (ms) }]. The index picked.
export function pickSpecCopy(slug, copies) {
  const rank = (c) => (c.branch === `spec/${slug}` ? 0 : specBranch(c.branch) ? 1 : 2);
  let best = 0;
  copies.forEach((c, i) => {
    const b = copies[best];
    if (rank(c) < rank(b) || (rank(c) === rank(b) && (Number(c.at) || 0) > (Number(b.at) || 0))) best = i;
  });
  return best;
}

