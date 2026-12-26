// `files_lead`: where what stands in a page, a chat or a session as a path leads. It's looked for in the folder it was
// written in, then from the top of that folder's project, then by name among the workspace's names. What leads out of the
// workspace is only told as such: not where to, and not whether something is there.

import fs from "node:fs";
import { parseRawLink, pathOrder, resolveTargetPath, normalizePath } from "../filesfacts.js";
import { idFromName, fullLocal, SAFE_ID, SPEC_FILE } from "../specfacts.js";
import { no } from "./homes.js";
import { namesOf, numberOf, pathOf, placeOf, fold, eachOf, look, relIn } from "./filenames.js";
import { linked, locked } from "./filefind.js";
import { isDark, same, holds, covers, inOf } from "./fence.js";

const MOST = 40, ROWS = 20, LOOKED = 60; // rows of one name, and how many of its files are opened to fill them
const LONG = 4096;
const OUT = { to: "outside" }, NOWHERE = { to: "nowhere" };
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false));

export async function lead(ground, args, tools) {
  const text = Array.isArray(args.text) ? args.text : [];
  if (text.length > MOST) throw no("too_long");
  const from = await starts(ground, args, tools), names = byName(ground, from.near, tools);
  return { ws: ground.ws, leads: await eachOf(text, (t) => one(ground, String(t ?? ""), from, names, tools)) };
}

// --- where it was written ---

// The folders to look from, in order, as full paths. gone: the one it was written in isn't there any more, as a lead says
// it, or null. moved: how a path in it reads in its project. near: the place it was written in.
async function starts(ground, args, tools) {
  let folders;
  if (args.folders) folders = [args.folders.now, args.folders.began].filter((f) => typeof f === "string" && f.startsWith("/")).map(normalizePath);
  else {
    const p = ground.places.find((x) => x.key === args.place), dir = String(args.path ?? "").split("/").slice(0, -1).join("/");
    if (!p) throw no("not_there");
    folders = [normalizePath(`${p.at}/${dir}`)];
  }
  const out = { bases: [], gone: null, moved: null, near: null };
  for (const [i, f] of folders.entries()) {
    const it = await folder(ground, f, tools);
    if (i === 0) { Object.assign(out, { gone: it.gone, moved: it.moved }); const b = args.folders?.now && args.folders.branch; if (it.gone?.was && !it.gone.was.branch && typeof b === "string" && b) it.gone.was.branch = b; }
    out.near ??= it.near;
    for (const b of it.bases) if (!out.bases.includes(b)) out.bases.push(b);
  }
  return out;
}
async function folder(ground, f, tools) {
  const none = { bases: [], gone: null, moved: null, near: null };
  if (keptOf(ground, f) !== null) return { ...none, bases: [f] };
  const to = placeOf(ground, f, true) ?? await linked(ground, f);
  if (to && !to.p.gone) {
    const r = await look(ground, tools, to.p.key, to.path, true), at = `${to.p.at}${to.path && `/${to.path}`}`;
    if (r?.h) return { ...none, bases: [at, to.p.at], near: to.p.key };
    if (r?.state !== "gone") return { ...none, bases: [to.p.at], near: to.p.key };
    if (ground.off.some((d) => covers(d, at)) || await there(at)) return none; // switched off, and no word of it: as outside
  } else if (!to && ((ground.dark && isDark(ground, f)) || await there(f))) return none; // outside: nothing in it is looked at
  const moved = movedFrom(ground, f, to);
  if (moved) return { bases: [...moved.to(f), moved.p.at], gone: goneOf(moved), moved, near: moved.p.key };
  if (!to || to.p.gone) return { ...none, gone: to ? goneOf({ sure: true, was: wasOf(to.p) }) : { folder_gone: true } };
  const project = to.p.kind === "tree" ? ground.places.find((p) => p.key === to.p.of) : to.p;
  return { ...none, bases: [to.p.at], near: to.p.key, gone: goneOf({ sure: true, p: project, was: given({ name: base(f), branch: to.p.kind === "tree" ? to.p.branch : null }) }) };
}
// What a lead says of a folder that's gone. Its name, its branch and its project only when it surely was this workspace's.
const goneOf = ({ sure, was, p }) => ({ folder_gone: true, ...(sure ? given({ was, project: p?.name }) : {}) });
const wasOf = (p) => given({ name: p.name, branch: p.branch });
const there = (f) => fs.promises.lstat(f).then(() => true, (e) => !["ENOENT", "ENOTDIR"].includes(e.code));

// The project whose worktree a folder was that's gone, and how a path in the worktree reads in the project: { p, top,
// to(at) → full paths, was, sure }, or null. git may have forgotten the worktree with its folder. Then the ways they're usually laid
// out say it: …/worktrees/<project>/<name>, <project>.wt/<name>, <project>/.worktrees/<name>.
function movedFrom(ground, f, to) {
  const projects = ground.places.filter((p) => p.kind !== "tree" && !p.gone);
  const make = (p, top, forgotten, sure) => ({
    p, top, sure, was: to?.p.gone ? wasOf(to.p) : { name: base(top) },
    to(at) {
      const rest = relIn(top, at);
      if (rest === null) return [];
      const parts = rest.split("/"), own = parts.findIndex((n) => same(n, base(p.at))), ways = [parts];
      if (own >= 0) ways.push(parts.slice(own + 1));             // the project is a folder of its repo
      if (forgotten && parts.length > 1) ways.push(parts.slice(1)); // a branch with a slash made two folders
      return ways.map((w) => [p.at, ...w].filter(Boolean).join("/"));
    },
  });
  if (to?.p.gone) { const p = projects.find((x) => x.key === to.p.of); return p ? make(p, to.p.at, false, true) : null; }
  const parts = f.split("/");
  for (let i = parts.length - 2; i > 0; i--) {
    const name = parts[i].replace(/(?:\.|[-_])(?:wt|worktrees?|trees?)$/i, ""), p = projects.find((x) => same(base(x.at), name) || same(x.name, name));
    if (p && (name !== parts[i] || /^\.?(?:worktrees|trees|wt)$/i.test(parts[i - 1]))) return make(p, parts.slice(0, i + 2).join("/"), true, same(parts.slice(0, i).join("/"), p.at.slice(0, p.at.lastIndexOf("/")))); // only a folder beside the project is surely its
  }
  if (to) { const m = /^(?:.*\/)?\.?(?:worktrees|trees|wt)\/[^/]+/.exec(to.path); return m && to.p.kind !== "tree" ? make(to.p, `${to.p.at}/${m[0]}`, true, true) : null; }
  return null;
}

// --- what's written ---

// The ways to read it, the likeliest first: { path, line, upto, heading }.
export function forms(raw) {
  const out = [], add = (path, more = {}) => { if (path && !out.some((o) => o.path === path)) out.push({ path, ...more }); };
  const file = /^file:\/\//i.test(raw), p = parseRawLink(raw), range = /(?::\d+-|#L\d+-L?)(\d+)\.?$/i.exec(raw);
  const at = p.line ? { line: numberOf(p.line), upto: range && Number(range[1]) > p.line ? numberOf(Number(range[1])) : null } : {};
  if (!file && /[#%?]/.test(raw)) add(raw); // a name may have these signs
  const hash = p.path.indexOf("#"), path = hash > 0 ? p.path.slice(0, hash) : hash === 0 ? "" : p.path;
  const part = p.line ? "" : file ? /#(.*)$/.exec(raw)?.[1] ?? "" : hash > 0 ? p.path.slice(hash + 1) : "";
  const more = { ...at, heading: decoded(part) || null };
  add(path, more);
  add(decoded(path), more);
  if (path.includes("?")) add(decoded(path.replace(/\?.*$/, "")), more);
  add(path.replace(/[.,;:!?)\]}'"»]+$/, ""), more); // the end of a sentence
  return out;
}
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

async function one(ground, raw, from, names, tools) {
  const text = raw.trim();
  if (!text || text.length > LONG || text.includes("\0")) return NOWHERE;
  const note = /^\[\[([^\]|#]*)(?:#([^\]|]*))?(?:\|[^\]]*)?\]\]$/.exec(text);
  if (note && !note[1].trim()) return NOWHERE;
  const heading = note?.[2]?.trim() || null, called = note?.[1].trim();
  const ways = !note ? forms(text) : [...(/\.[a-z0-9]{1,8}$/i.test(called) ? [{ path: called, heading }] : []), { path: `${called}.md`, heading }];
  let out = false, own = false; // own: it's told from the folder it was written in
  for (const w of ways) {
    const full = resolveTargetPath(w.path, null, false, ground.home);
    let tries;
    if (full) {
      // A path in the folder that's gone reads as one that was written there.
      const mine = from.moved && holds(from.moved.top, full) && !holds(from.moved.top, placeOf(ground, full)?.p.at ?? "");
      own ||= Boolean(mine);
      tries = mine ? from.moved.to(full) : [full];
    } else { own = true; tries = from.bases.map((b) => normalizePath(`${b}/${w.path}`)); }
    for (const at of new Set(tries)) {
      const r = await leadsTo(ground, at, w, tools);
      if (r === OUT) out = true;
      else if (r) return own && from.gone ? { ...r, ...from.gone } : r;
    }
  }
  const gone = own ? from.gone : null;
  for (const w of ways) {
    const written = normalizePath(w.path);
    if (/^[~/]/.test(w.path) || !written || written.startsWith("..")) continue;
    const r = await names(written, w);
    if (r) return { ...r, ...gone };
  }
  return { ...(out ? OUT : NOWHERE), ...gone };
}

// A full path: its lead, OUT, or null when nothing is there.
async function leadsTo(ground, at, w, tools) {
  const kept = keptOf(ground, at);
  if (kept !== null) return paper(ground, kept);
  const to = placeOf(ground, at, true) ?? await linked(ground, at);
  if (!to) return OUT;
  if (to.p.gone) {
    const moved = movedFrom(ground, at, to);
    for (const t of moved?.to(at) ?? []) { const r = await leadsTo(ground, t, w, tools); if (r && r !== OUT) return { ...r, ...goneOf(moved) }; }
    return null;
  }
  const r = await look(ground, tools, to.p.key, to.path);
  if (!r || r.state === "gone" || r.state === "nowhere") return null;
  if (r.state === "outside") return OUT;
  if (r.state === "reading") return { to: "reading" }; // whose it is isn't known yet
  const place = r.place ?? to.p.key, path = r.path ?? to.path, p = ground.places.find((x) => x.key === place) ?? to.p;
  if (r.state !== "folder") return fileLead(p, path, w, locked(tools, to.path, r));
  const top = `${p.at}${path && `/${path}`}`, below = ground.places.filter((x) => x.kind === "project" && !x.gone && !same(x.at, top) && holds(top, x.at));
  return given({ to: "dir", place, path, name: path ? base(path) : p.name, above: below.length > 1 });
}
const fileLead = (p, path, w, secret) => given({ to: "file", place: p.key, path, name: base(path), line: w.line, upto: w.upto, heading: w.heading, secret, branch: p.kind === "tree" ? p.branch ?? p.name : null });

// --- by name ---

function byName(ground, near, tools) {
  const names = namesOf(ground.ws);
  let begun = null, waited = null;
  return async (written, w) => {
    const search = async () => {
      const all = names.ending(names.list(ground, near), written).sort((a, b) => pathOrder(a, b)), some = all.slice(0, LOOKED);
      const to = await eachOf(some, (it) => look(ground, tools, it.g.p.key, pathOf(it)));
      if (to.some((r) => r?.state === "reading")) return { to: "reading" };
      const hits = some.map((it, i) => [it, to[i]]).filter(([, r]) => r?.h);
      if (hits.length === 1 && all.length <= LOOKED) return fileLead(hits[0][0].g.p, pathOf(hits[0][0]), w, locked(tools, pathOf(hits[0][0]), hits[0][1]));
      if (!hits.length) return null;
      return given({ to: "several", rows: hits.slice(0, ROWS).map(([it]) => given({ place: it.g.p.key, path: pathOf(it), name: base(it.path), shown: it.path, branch: it.g.p.kind === "tree" ? it.g.p.branch ?? it.g.p.name : null })), total: all.length - some.length + hits.length, line: w.line });
    };
    // Names that were read once answer at once, old ones too. What isn't among them may be new.
    const first = !names.whole, reading = await (begun ??= names.fresh(ground, tools, first ? undefined : 0));
    if (reading && !names.whole) return { to: "reading" };
    const r = await search();
    if (r || !reading) return r;
    return await (waited ??= names.fresh(ground, tools)) ? { to: "reading" } : search();
  };
}

// --- the folder Herdr keeps for the workspace ---

// A path in it, as it's written from there on, or null. One of another workspace's: "..".
function keptOf(ground, at) {
  const all = `${ground.home}/.herdr/workspaces`;
  for (const d of [ground.kept?.dir, `${all}/${ground.ws}`]) if (d && covers(d, at)) return inOf(at, d);
  return covers(all, at) || (ground.kept?.dir && covers(ground.kept.dir.replace(/\/[^/]*$/, ""), at)) ? ".." : null;
}
// What the phone opens by calls of their own. Everything else in there stays unsaid.
function paper(ground, path) {
  const what = { "agents.md": "instructions", "brief.md": "brief", "pr.md": "rules" }[path.toLowerCase()];
  if (what) return { to: "paper", what };
  const [dir, name, file, ...rest] = path.split("/"), id = (n) => ({ item: `${ground.ws}/${n}` });
  if (dir.toLowerCase() === "specs" && file?.toLowerCase() === SPEC_FILE && !rest.length && SAFE_ID.test(name)) return { to: "paper", what: "spec", ...id(name) };
  const local = dir.toLowerCase() === "decisions" && name && file === undefined && /\.md$/i.test(name) ? idFromName(name) : null;
  return local ? { to: "paper", what: "decision", ...id(fullLocal(local)) } : OUT;
}
