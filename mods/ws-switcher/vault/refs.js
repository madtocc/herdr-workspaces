// What a rename changes besides the secret: the automations whose secret_env: names it and the
// browser profiles linked to it, where that name resolves to the renamed secret (a workspace's
// secret: that workspace's; an every-workspace one: every workspace without a secret of its own by
// that name; a workspace with its own secret of the new name keeps its files, since there the new
// name would mean that secret). Only the name changes in them, every other byte stays. The automations
// whose prompt, script or check still say the old name are listed (mentions), as are the secret_env:
// and profile links left as they were (unchanged), never changed. A file that can't be written (or a
// profile a running browser session has open) is named in failed and the rest go on: the secret stays
// renamed. No value is read here.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { splitFront } from "../autofacts.js";
import { lockFileFor, lockHolder } from "../browser/base.js";
import { validWorkspace, renameUpdatedWords, failedLine, mentionsTitle, mentionLabel, unchangedGroups } from "../vaultfacts.js";
import { spawnSync } from "node:child_process";
import { parseAgentsFile, serializeAgentsFile, renameSecretInAgents, LOCK_SH } from "../alwaysfacts.js";
import { parseSetup, serializeSetup, renameSecretInSetup } from "../setupfacts.js";

// Always-on agents' sources (~/.herdr/always-on/<ws>/agents.json) follow a rename as automations do, under the agents'
// own lock, and an approval made for the old name stays (alwaysfacts renameSecretInAgents). So does a setup or a change
// that waits to be approved (<agent>/setup.json): a press would save the old name back. A damaged file is left alone.
function renameInAgents(ws, oldName, newName, updated, failed) {
  const dir = path.join(os.homedir(), ".herdr", "always-on", ws), file = path.join(dir, "agents.json");
  if (!fs.existsSync(file)) return;
  const fail = (f, reason) => failed.push({ file: f, workspace: ws, name: "always-on agents", kind: "automation", reason });
  const lock = path.join(dir, ".lock");
  if (spawnSync("sh", ["-c", LOCK_SH, "sh", lock, "100"]).status !== 0) { fail(file, "its agents' files were busy"); return; }
  const named = new Set();
  const note = (name, f) => { if (!named.has(name)) updated.sources.push({ workspace: ws, name, file: f }); named.add(name); };
  try {
    try {
      const parsed = parseAgentsFile(fs.readFileSync(file, "utf8"));
      if (parsed.corrupt) fail(file, `the file is damaged (${parsed.corrupt})`);
      else {
        const r = renameSecretInAgents(parsed, oldName, newName);
        if (r.changed.length) { rewrite(file, serializeAgentsFile(r.file)); for (const c of r.changed) note(c, file); }
      }
    } catch (err) { fail(file, reasonOf(err)); }
    for (const agent of fs.readdirSync(dir)) {
      const setup = path.join(dir, agent, "setup.json");
      let text;
      try { text = fs.readFileSync(setup, "utf8"); } catch (err) { if (!["ENOENT", "ENOTDIR"].includes(err.code)) fail(setup, readReason(err)); continue; }
      if (!text.includes(oldName)) continue;
      try {
        const s = parseSetup(text);
        if (s.corrupt) { fail(setup, `the file is damaged (${s.corrupt})`); continue; }
        const next = renameSecretInSetup(s, oldName, newName);
        if (next === s) continue;
        rewrite(setup, serializeSetup({ ...next, rev: s.rev + 1 }));
        for (const r of next.reads.filter((x) => !s.reads.includes(x))) note(`${agent}/${r.sid ?? r.id}`, setup);
      } catch (err) { fail(setup, reasonOf(err)); }
    }
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The text with VAR=oldName made VAR=newName in its secret_env: (one line, or a `|` block), and
// whether it changed. Only those names move: the variables, spacing, comments, line ends and every
// other line stay as they are.
export function renameInSecretEnv(text, oldName, newName) {
  const src = String(text ?? "");
  const parts = splitFront(src);
  const e = parts.entries.find((x) => x.key === "secret_env");
  if (!e) return { text: src, changed: false };
  // The original's lines (a \r kept at an end): head line i is line i + 1, after the opening ---.
  const lines = src.split("\n");
  const pair = new RegExp(`(^|[\\s,"':])([A-Za-z_][A-Za-z0-9_]*[ \\t]*=[ \\t]*)${esc(oldName)}(?=[\\s,"'#]|$)`, "g");
  let changed = false;
  for (let i = e.start; i < e.end; i++) {
    const at = i + 1;
    const line = lines[at];
    if (line === undefined) continue;
    // The key's own line: only what follows "secret_env:".
    const from = i === e.start ? line.indexOf(":") + 1 : 0;
    const head = line.slice(0, from);
    const rest = line.slice(from);
    const next = rest.replace(pair, (_m, pre, lhs) => { changed = true; return `${pre}${lhs}${newName}`; });
    lines[at] = head + next;
  }
  return { text: changed ? lines.join("\n") : src, changed };
}

// Whether text says name as a whole word: not part of a longer name (a-z 0-9 . _ -); a "." right
// after it ends a sentence, so it still counts.
export function saysName(text, name) {
  const re = new RegExp(`(^|[^A-Za-z0-9._-])${esc(name)}(?![A-Za-z0-9_-])(?!\\.[A-Za-z0-9_-])`);
  return re.test(String(text ?? ""));
}

// Whether an automation's prompt or script (its body) or its check says name.
export function automationSays(text, name) {
  const parts = splitFront(text);
  const check = (parts.entries.find((x) => x.key === "check") || {}).value || "";
  return saysName(parts.body, name) || saysName(check, name);
}

// Whether an automation's secret_env: names name.
export function automationNames(text, name) {
  return renameInSecretEnv(text, name, name + "-x").changed;
}

// A browser profile's JSON with its links to oldName made newName (null: none, or it doesn't read).
// Written as herdr-ws-browser writes a profile (two-space JSON and a newline).
export function renameInProfile(text, oldName, newName) {
  let p;
  try { p = JSON.parse(String(text ?? "")); } catch { return null; }
  if (!p || typeof p !== "object" || !Array.isArray(p.secrets)) return null;
  if (!p.secrets.some((l) => l && l.name === oldName)) return null;
  p.secrets = p.secrets.map((l) => (l && l.name === oldName ? { ...l, name: newName } : l));
  return JSON.stringify(p, null, 2) + "\n";
}

// ---- the files ----

const wsRoot = () => path.join(os.homedir(), ".herdr", "workspaces");

// The workspaces there are: the folders in ~/.herdr/workspaces named as a workspace id.
function workspaceIds() {
  let names = [];
  try { names = fs.readdirSync(wsRoot()); } catch { return []; }
  return names.filter((n) => validWorkspace(n) && !n.startsWith(".")).filter((n) => {
    try { return fs.statSync(path.join(wsRoot(), n)).isDirectory(); } catch { return false; }
  }).sort();
}

// A workspace's browser profiles, where herdr-ws-browser keeps them (HERDR_BROWSER_DIR/profiles/<ws> when set).
function profileDir(ws) {
  const b = process.env.HERDR_BROWSER_DIR;
  return b ? path.join(path.resolve(b), "profiles", ws) : path.join(wsRoot(), ws, "browser");
}

function filesIn(dir, ext) {
  try {
    return fs.readdirSync(dir).filter((n) => n.endsWith(ext) && !n.startsWith(".")).sort().map((n) => path.join(dir, n));
  } catch { return []; }
}

export const reasonOf = (err) => (err && (err.code === "EACCES" || err.code === "EPERM" || err.code === "EROFS") ? "it's read-only"
  : err && err.code === "ENOENT" ? "it isn't there any more"
  : `it couldn't be written (${(err && (err.code || err.message)) || "error"})`);

const readReason = (err) => (err && (err.code === "EACCES" || err.code === "EPERM") ? "it can't be read" : reasonOf(err));

// Writes a file whole in place of the old one, keeping its mode; refused when it can't be written to
// (read-only), as an edit in place would be. A symlink stays a symlink: the file it points to is the
// one written (the temp file beside it, renamed over it).
export function rewrite(file, text) {
  const real = fs.realpathSync(file);
  const st = fs.statSync(real);
  fs.accessSync(real, fs.constants.W_OK);
  const tmp = path.join(path.dirname(real), `.${path.basename(real)}.${process.pid}.rename.tmp`);
  fs.writeFileSync(tmp, text, { mode: st.mode & 0o777, flag: "w" });
  try {
    fs.chmodSync(tmp, st.mode & 0o777);
    fs.renameSync(tmp, real);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* gone */ }
    throw err;
  }
}

const nameOf = (file, ext) => path.basename(file, ext);

// Why a browser profile isn't written while a browser session holds its lock: the session's daemon
// keeps the links it loaded and writes the profile again from memory, so the old name would come
// back (and until then its cookie wouldn't be sent). null: no live session has it. The lock is only
// looked at (readOnly), never removed here.
const OPEN_PROFILE = "a browser session has it open: close it (herdr-ws-browser close) and update the link";
function profileOpen(file) {
  try { return lockHolder(lockFileFor(file), { readOnly: true }) ? OPEN_PROFILE : null; }
  catch { return "its browser lock couldn't be read: close any browser session (herdr-ws-browser close) and update the link"; }
}

// The rename's other changes. entries: meta.json before the rename (who has a secret of oldName or
// of newName). { updated: { automations, profiles }, mentions, unchanged, failed }.
//
// Where a name stands for this secret: a workspace's own secret is that workspace's; an every-workspace
// one is every workspace's that has no secret of its own by that name. So an every-workspace rename
// reaches a workspace's files only when that workspace has no own secret of the old name (there the
// old name means its own, which stays) and none of the new name (there the new name would mean its
// own secret, not the renamed one: its files keep the old name and are listed in unchanged).
export function renameRefs({ scope, oldName, newName, entries }) {
  const updated = { automations: [], profiles: [], sources: [] };
  const mentions = [];
  const unchanged = [];
  const failed = [];
  const owners = (name) => new Set((entries || []).filter((e) => e && e.name === name && String(e.scope).startsWith("ws:")).map((e) => e.scope.slice(3)));
  const ownOld = owners(oldName);
  const ownNew = scope === "global" ? owners(newName) : new Set();
  const all = scope === "global" ? workspaceIds() : [scope.slice(3)];

  // how: "update" (rewrite what names it), "own" (a workspace's own secret of the new name: left, listed)
  // or "other" (it may mean another secret there: left, listed). What says the old name in its prompt,
  // script or check is listed (mentions) in every case, and never changed.
  const automation = (file, workspace, how) => {
    const name = nameOf(file, ".md");
    let text;
    // One gone before it's read (a link to nothing) names nothing; one that can't be read may.
    try { text = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code !== "ENOENT") failed.push({ file, workspace, name, kind: "automation", reason: readReason(err) }); return; }
    if (how === "update") {
      const r = renameInSecretEnv(text, oldName, newName);
      if (r.changed) {
        try { rewrite(file, r.text); updated.automations.push({ workspace, name, file }); }
        catch (err) { failed.push({ file, workspace, name, kind: "automation", reason: reasonOf(err) }); }
      }
    } else if (automationNames(text, oldName)) {
      unchanged.push({ workspace, name, file, kind: "automation", why: how });
    }
    if (automationSays(text, oldName)) mentions.push({ workspace, name, file });
  };

  const profile = (file, workspace, how) => {
    const name = nameOf(file, ".json");
    let text;
    try { text = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code !== "ENOENT") failed.push({ file, workspace, name, kind: "profile", reason: readReason(err) }); return; }
    const next = renameInProfile(text, oldName, newName);
    if (next === null) return;
    if (how !== "update") { unchanged.push({ workspace, name, file, kind: "profile", why: how }); return; }
    const open = profileOpen(file);
    if (open) { failed.push({ file, workspace, name, kind: "profile", reason: open }); return; }
    try { rewrite(file, next); updated.profiles.push({ workspace, name, file }); }
    catch (err) { failed.push({ file, workspace, name, kind: "profile", reason: reasonOf(err) }); }
  };

  for (const ws of all) {
    // An every-workspace rename: a workspace's own secret of the old name is what the old name means
    // there, so there's nothing to follow or list.
    if (scope === "global" && ownOld.has(ws)) continue;
    const how = ownNew.has(ws) ? "own" : "update";
    for (const file of filesIn(path.join(wsRoot(), ws, "automations"), ".md")) automation(file, ws, how);
    for (const file of filesIn(profileDir(ws), ".json")) profile(file, ws, how);
    if (how === "update") renameInAgents(ws, oldName, newName, updated, failed);
  }
  // Every workspace's automations (~/.herdr/automations) run in each workspace as its own: their
  // secret_env: follows an every-workspace secret only when no workspace has its own secret by the old
  // name (else it would stand for another one there) or by the new name (else the new name would);
  // otherwise they're listed.
  if (all.length) {
    const how = scope !== "global" || ownOld.size ? "other" : ownNew.size ? "own" : "update";
    for (const file of filesIn(path.join(os.homedir(), ".herdr", "automations"), ".md")) automation(file, null, how);
  }
  return { updated, mentions, unchanged, failed };
}

// What rename says on stderr after its first line: what else changed, what couldn't be, what it left
// as it was (a workspace's own secret of the new name, a name that may mean another secret there) and
// the mentions.
export function refsText(oldName, r) {
  let out = "";
  const w = renameUpdatedWords(r.updated, r.failed);
  if (w) out += `${w}\n`;
  if (r.updated.sources?.length) out += `Always-on sources renamed too: ${r.updated.sources.map((x) => `${x.workspace}/${x.name}`).join(", ")}\n`;
  for (const f of r.failed) out += `${failedLine(f, os.homedir())}\n`;
  for (const g of unchangedGroups(r.unchanged, oldName, r.entry && r.entry.name)) out += `${g.title} ${g.items.join(", ")}\n`;
  if (r.mentions.length) out += `${mentionsTitle(oldName)} ${r.mentions.map((m) => mentionLabel(m)).join(", ")}\n`;
  return out;
}
