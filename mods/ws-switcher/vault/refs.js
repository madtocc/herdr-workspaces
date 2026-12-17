// What a rename changes besides the secret: the automations whose secret_env: names it and the
// browser profiles linked to it, where that name resolves to the renamed secret (a workspace's
// secret: that workspace's; an every-workspace one: every workspace without a secret of its own by
// that name). Only the name changes in them, every other byte stays. The automations whose prompt,
// script or check still say the old name are listed, never changed. A file that can't be written is
// named in failed and the rest go on: the secret stays renamed. No value is read here.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { splitFront } from "../autofacts.js";
import { validWorkspace, renameUpdatedWords, failedLine, mentionsTitle, mentionLabel } from "../vaultfacts.js";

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
// (read-only), as an edit in place would be.
export function rewrite(file, text) {
  const st = fs.statSync(file);
  fs.accessSync(file, fs.constants.W_OK);
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.rename.tmp`);
  fs.writeFileSync(tmp, text, { mode: st.mode & 0o777, flag: "w" });
  try {
    fs.chmodSync(tmp, st.mode & 0o777);
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* gone */ }
    throw err;
  }
}

const nameOf = (file, ext) => path.basename(file, ext);

// The rename's other changes. entries: meta.json before the rename (who has a secret of oldName).
// { updated: { automations, profiles }, mentions, failed }.
export function renameRefs({ scope, oldName, newName, entries }) {
  const updated = { automations: [], profiles: [] };
  const mentions = [];
  const failed = [];
  const ownOld = new Set((entries || []).filter((e) => e && e.name === oldName && String(e.scope).startsWith("ws:")).map((e) => e.scope.slice(3)));
  const targets = scope === "global" ? workspaceIds().filter((ws) => !ownOld.has(ws)) : [scope.slice(3)];

  const automation = (file, workspace, update) => {
    const name = nameOf(file, ".md");
    let text;
    // One gone before it's read (a link to nothing) names nothing; one that can't be read may.
    try { text = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code !== "ENOENT") failed.push({ file, workspace, name, kind: "automation", reason: readReason(err) }); return; }
    if (update) {
      const r = renameInSecretEnv(text, oldName, newName);
      if (r.changed) {
        try { rewrite(file, r.text); updated.automations.push({ workspace, name, file }); }
        catch (err) { failed.push({ file, workspace, name, kind: "automation", reason: reasonOf(err) }); }
      }
    } else if (automationNames(text, oldName)) {
      // Names it, but there it may stand for another secret too: left, and listed.
      mentions.push({ workspace, name, file });
      return;
    }
    if (automationSays(text, oldName)) mentions.push({ workspace, name, file });
  };

  for (const ws of targets) {
    for (const file of filesIn(path.join(wsRoot(), ws, "automations"), ".md")) automation(file, ws, true);
    for (const file of filesIn(profileDir(ws), ".json")) {
      let text;
      try { text = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code !== "ENOENT") failed.push({ file, workspace: ws, name: nameOf(file, ".json"), kind: "profile", reason: readReason(err) }); continue; }
      const next = renameInProfile(text, oldName, newName);
      if (next === null) continue;
      try { rewrite(file, next); updated.profiles.push({ workspace: ws, name: nameOf(file, ".json"), file }); }
      catch (err) { failed.push({ file, workspace: ws, name: nameOf(file, ".json"), kind: "profile", reason: reasonOf(err) }); }
    }
  }
  // Every workspace's automations (~/.herdr/automations) run in each workspace as its own: their
  // secret_env: follows an every-workspace secret only when no workspace has its own by that name
  // (else it would stand for another secret there); otherwise they're listed.
  if (targets.length) {
    const everywhere = scope === "global" && ownOld.size === 0;
    for (const file of filesIn(path.join(os.homedir(), ".herdr", "automations"), ".md")) automation(file, null, everywhere);
  }
  return { updated, mentions, failed };
}

// What rename says on stderr after its first line: what else changed, what couldn't be, the mentions.
export function refsText(oldName, r) {
  let out = "";
  const w = renameUpdatedWords(r.updated, r.failed);
  if (w) out += `${w}\n`;
  for (const f of r.failed) out += `${failedLine(f, os.homedir())}\n`;
  if (r.mentions.length) out += `${mentionsTitle(oldName)} ${r.mentions.map(mentionLabel).join(", ")}\n`;
  return out;
}
