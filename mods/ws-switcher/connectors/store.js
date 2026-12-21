// The connectors' files (connfacts.js has their shapes) and the one place the Composio project key is read.
// Node only. Everything under ~/.herdr/connectors is the person's alone: folders 0700, files 0600, each written whole
// (a 0600 temp file renamed over it) under one lock (a folder only one process can make; stale after 30 s).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DIR, parseProject, serializeProject, parseConnections, serializeConnections, projectState, plainWs, newInstallId } from "../connfacts.js";
import { readMetaSoft, standardValue } from "../vault/store.js";

export class ConnectorError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export const root = () => path.join(os.homedir(), DIR);
const wsDir = (ws) => {
  if (!plainWs(ws)) throw new ConnectorError("usage", "not a workspace id");
  return path.join(root(), ws);
};
export const projectFile = () => path.join(root(), "project.json");
export const connectionsFile = (ws) => path.join(wsDir(ws), "connections.json");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.statSync(dir);
  if ((st.mode & 0o777) !== 0o700) fs.chmodSync(dir, 0o700);
}
const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
function writeAtomic(file, text) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const LOCK_STALE_MS = 30e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// fn runs while this process holds the connectors' lock. Never around a network call.
export async function withLock(fn) {
  ensureDir(root());
  const lock = path.join(root(), ".lock");
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) { fs.rmdirSync(lock); continue; } } catch { /* gone meanwhile */ }
      if (i > 200) throw new ConnectorError("busy", "Connectors are busy: try again in a moment");
      await sleep(50);
    }
  }
  try { return await fn(); } finally { try { fs.rmdirSync(lock); } catch { /* already gone */ } }
}

export function readProject() {
  const r = parseProject(readText(projectFile()));
  if (r.error) throw new ConnectorError("failed", `${r.error}: fix or remove ~/.herdr/connectors/project.json`);
  return r.project;
}
export function writeProject(p) { writeAtomic(projectFile(), serializeProject(p)); }
// The project as it is, made with this installation's own id when there's none yet (under the lock).
export function ensureProject() {
  const p = readProject() ?? { v: 1, install: null, secret: null, authConfigs: {}, verifiedAt: null };
  if (!p.install) { p.install = newInstallId(crypto.randomBytes(16).toString("hex").replace(/[^a-z0-9]/g, "")); writeProject(p); }
  return p;
}

export function readConnections(ws) {
  const r = parseConnections(readText(connectionsFile(ws)));
  if (r.error) throw new ConnectorError("failed", `${r.error}: fix it, or move ~/.herdr/connectors/${ws}/connections.json aside`);
  return r.file;
}
export function writeConnections(ws, file) { writeAtomic(connectionsFile(ws), serializeConnections(file)); }
export const newId = (prefix) => `${prefix}-${crypto.randomBytes(8).toString("hex").replace(/[^a-z0-9]/g, "").slice(0, 12)}`;

// The vault's entries (names and rules, never values).
export function vaultEntries() {
  const m = readMetaSoft();
  if (m.error) throw new ConnectorError("failed", `Secrets can't be read (${m.error})`);
  return m.entries;
}

// Where the project stands now (connfacts projectState), from Secrets and project.json.
export function projectNow(now = Date.now()) {
  return projectState(vaultEntries(), readProject(), now);
}

// The project key's value, for one connector operation: only when the project is ready (or, for verify, changed and
// waiting to be checked). Kept in this process's memory; vault/store.js remembers it so no error can show it.
export function projectKey({ allowUnverified = false } = {}) {
  const st = projectNow();
  if (st.state !== "ready" && !(allowUnverified && ["unverified", "invalid", "other-project"].includes(st.state))) throw new ConnectorError(st.state, st.words);
  return { value: standardValue(st.key), entry: st.key, state: st };
}
