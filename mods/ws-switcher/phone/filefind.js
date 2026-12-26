// `files_find`: a file of the workspace by some of its letters, in the order Open file has on the Mac, and with none the
// ones last opened, on the phone and in the Mac's windows. Every row was opened a moment before it's sent, so nothing from
// outside, of a switched-off workspace or that's gone is in one.

import fs from "node:fs";
import { rankPaths, parseOpenQuery, resolveTargetPath } from "../filesfacts.js";
import { windowsDir } from "../windowfacts.js";
import { no } from "./homes.js";
import { namesOf, numberOf, pathOf, placeOf, treeOf, titles, letterOf, eachOf, look, relIn } from "./filenames.js";

const ROWS = 60, ROWS_MOST = 200, LONG = 1000; // letters of a question
const GONE = 400;              // rows in vain after which the names are read again first
const TRIED = 1000;            // ms for more of them, when these names are what a new reading brought too
const LAST = 20;               // last opened ones
const LARGE = 32 * 1024 * 1024; // a window's shared.json over this isn't read

const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false));

export async function find(ground, args, tools) {
  const words = String(args.words ?? "");
  if (words.length > LONG) throw no("too_long");
  const names = namesOf(ground.ws), at = tools.now();
  let near = ground.places.some((p) => p.key === args.near && !p.gone) ? args.near : null;
  if (!words.trim()) {
    const [{ rows, late }, reading] = await Promise.all([lastOpened(ground, args.mine, tools), names.fresh(ground, tools, 0, true)]);
    const { items, cut } = names.list(ground, near);
    return given({ n: names.n, at, words, state: reading || late ? "reading" : null, rows, total: rows.length, names: items.length, cut, missing: names.missing && !names.late });
  }
  let reading = await names.fresh(ground, tools);
  const q = parseOpenQuery(words.normalize("NFC"));
  // A whole path pasted in: the part inside its place. One in a worktree means that worktree's copy.
  let query = q.query;
  if (/^(\/|~\/)/.test(query)) {
    const to = placeOf(ground, resolveTargetPath(query, null, false, ground.home));
    if (to?.path) {
      if (treeOf(ground, to.p.key)) near = to.p.key;
      const title = titles(ground).get(to.p.key);
      query = (title ? `${title}/${to.path}` : to.path).normalize("NFC");
    }
  }
  const view = names.list(ground, near), most = Number.isInteger(args.most) && args.most > 0 ? Math.min(args.most, ROWS_MOST) : ROWS;
  const rows = [];
  // Names that don't open though they were read just now (links that lead out, say) aren't read once more.
  const began = performance.now(), tried = names.vain === names.version, enough = () => untold >= GONE || (vain >= GONE && (!tried || performance.now() - began > TRIED));
  let total = 0, seen = 0, vain = 0, untold = 0; // untold: its repo hasn't said yet whose it is
  // Those that aren't there any more make room for the next ones.
  for (let limit = most + 20; ; limit *= 4) {
    const r = rankPaths(view.items, query, limit), more = r.rows.slice(seen);
    if (!seen) total = r.total;
    let i = 0;
    for (; i < more.length && rows.length < most && !enough(); i += most) {
      const part = more.slice(i, i + most), open = await eachOf(part, (it) => look(ground, tools, it.g.p.key, pathOf(it)));
      part.forEach((it, k) => { if (open[k]?.state === "reading") { total--; untold++; reading = true; } else if (!open[k]?.h) { total--; vain++; } else if (rows.length < most) rows.push([it, open[k]]); });
    }
    seen = r.rows.length;
    if (rows.length >= most || (i >= more.length && seen >= r.total)) break;
    // A whole folder went: what's left is told when the names are new.
    if (!enough()) continue;
    if (!tried && vain >= GONE) { names.again(); reading = (await names.fresh(ground, tools, 0)) || untold > 0; }
    break;
  }
  const letter = await letterOf(ground, rows.map(([it]) => it), tools);
  return given({
    n: names.n, at, words, line: numberOf(q.line), col: numberOf(q.col), state: reading ? "reading" : null,
    rows: rows.map(([it, to]) => {
      const { p } = it.g, path = pathOf(it);
      return given({ place: p.key, path, name: base(path), shown: it.path, hits: it.hits, branch: p.kind === "tree" ? p.branch ?? p.name : null, letter: letter(it), secret: locked(tools, path, to) });
    }),
    total, names: view.items.length, cut: view.cut, missing: names.missing && !reading,
  });
}
// By its own name or by the one a link leads to.
export const locked = (tools, path, to) => [path, to?.path, to?.at].some((p) => tools.secret.isSecretName(p));

// What the windows of the Mac opened last. Each window has a shared.json of its own (windows.js open), also after it was
// closed, and the first one's is in the app's folder. They're only read.
const read = new Map(); // file -> { stamp, list }
function opened(ground) {
  const own = ground.app ?? `${ground.home}/.config/herdr-app`, dir = windowsDir(ground.home);
  let more = [];
  try { more = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== "live" && !e.name.startsWith("seed-")).map((e) => `${dir}/${e.name}`); } catch {}
  const files = [own, ...more].map((d) => `${d}/shared.json`);
  for (const f of read.keys()) if (!files.includes(f)) read.delete(f);
  return files.flatMap((f) => {
    try {
      const st = fs.statSync(f, { bigint: true }), stamp = `${st.ino} ${st.mtimeNs} ${st.size}`;
      if (read.get(f)?.stamp !== stamp) {
        if (!st.isFile() || st.size > LARGE) return [];
        const list = JSON.parse(fs.readFileSync(f, "utf8"))?.["workspaces.files.recent"];
        read.set(f, { stamp, list: Array.isArray(list) ? list.filter((e) => e && typeof e.path === "string" && e.path.startsWith("/") && (e.on ?? null) === null && Number.isFinite(e.at)).map((e) => ({ path: e.path, at: e.at })) : [] });
      }
    } catch { /* being written: as it was */ }
    return read.get(f)?.list ?? [];
  });
}
// Those of the phone and of the Mac together, newest first, each once: { rows, late }.
async function lastOpened(ground, mine, tools) {
  const now = tools.now(), title = titles(ground), all = [];
  for (const m of Array.isArray(mine) ? mine.slice(0, LAST) : []) if (m && typeof m.place === "string" && typeof m.path === "string" && Number.isFinite(m.at)) all.push({ place: m.place, path: m.path, at: m.at, on: "phone" });
  for (const e of opened(ground)) { const to = placeOf(ground, e.path) ?? await linked(ground, e.path); if (to?.path) all.push({ place: to.p.key, path: to.path, at: e.at, on: "mac" }); }
  // A file may be opened again and again: only its newest is looked at.
  const once = new Map();
  for (const e of all.sort((a, b) => b.at - a.at)) { const k = `${e.place}\n${e.path}`; if (!once.has(k)) once.set(k, e); }
  const list = [...once.values()].filter((e) => !tools.secret.isSecretName(e.path)), rows = new Map();
  let late = false; // one whose repo hasn't said yet whose it is
  for (let i = 0; i < list.length && rows.size < LAST; i += LAST) {
    const part = list.slice(i, i + LAST), to = await eachOf(part, (e) => look(ground, tools, e.place, e.path));
    part.forEach((e, k) => {
      const r = to[k];
      if (r?.state === "reading") late = true;
      const p = r?.h && ground.places.find((x) => x.key === r.place);
      if (!p || locked(tools, e.path, r) || rows.size >= LAST || rows.has(`${r.place}\n${r.path}`)) return;
      const head = title.get(p.key);
      rows.set(`${r.place}\n${r.path}`, given({ place: r.place, path: r.path, name: base(r.path), shown: head ? `${head}/${r.path}` : r.path, at: Math.min(e.at, now), on: e.on, branch: p.kind === "tree" ? p.branch ?? p.name : null }));
    });
  }
  return { rows: [...rows.values()], late };
}

// A full path that's written through a link (a root that is one, say) and leads into one of the places: where, or null.
// The part that isn't there any more is left as it's written.
export async function linked(ground, at) {
  for (let d = at, rest = ""; d && d !== "/"; rest = `/${base(d)}${rest}`, d = d.slice(0, d.lastIndexOf("/"))) {
    let real;
    try { real = await fs.promises.realpath(d); } catch { continue; }
    return relIn(d, real) === "" ? null : placeOf(ground, `${real}${rest}`);
  }
  return null;
}
