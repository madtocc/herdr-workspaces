// The reader: a process of its own that does all that touches the person's files for a phone, so that a disk that doesn't
// answer never holds up a live session. The worker starts it and sends along what a workspace may see (`ground`, fence.js).
// It decides nothing about that itself, and keeps names in its memory alone: they go when it ends.
//
// In:  { n, fn, ground, args }                a call. "bytes" leaves its file open and answers with a handle `h`
//      { n, fn: "read", h, at, most }, { n, fn: "check", h }, { n, fn: "close", h }
//      { drop: ws }                            switched off: its names are forgotten
//      { ahead: ws, ground }                   a phone opened Files: its names are read before anybody searches, without an answer
//      { leave: ws }                           no phone has it open any more: that reading is ended
//      { watch: [{ key, ws, at, name }] }      the folders to watch from now on, all of them; name: only this file in it
//      { end: true }
// Out: { n, ok, at, ways }                     at: the real paths of what was opened, for the gate's last look. ways: with the
//                                              .git files on the way to each (fence.js noteOf())
//      { n, error, why }                       a word of the contract, and for the log where it failed, without a name
//      { tell: ws }                            more is known than an answer said
//      { saved: key }                          something changed in a watched folder
//      { up: true }                            its first word: from now on it answers
//      { git: pid, runs }                      a git of it, in a group of its own, began or is over
//
// It ends with the worker, and by itself after argv[2] ms without a call.

import fs from "node:fs";
import path from "node:path";
import * as git from "./git.js";
import * as secret from "./secret.js";
import { openIn, isGit, noteOf, read as listsRead, covers, groundAt, realOf, straysAtLast } from "./fence.js";
import { start, folder, forget } from "./filefolder.js";
import { find } from "./filefind.js";
import { LEFT_OUT } from "./gitwords.js";
import { lead } from "./filelead.js";
import { drop, eachOf, leave, namesOf } from "./filenames.js";
import { file, line, words, whole } from "./filetext.js";
import { about } from "./pictures.js";

const KEEP = Number(process.argv[2]) || 600000;
const SOON = 1000;     // ms a status of git may be old, when nothing was saved since
const TOGETHER = 100;  // ms in which changes in one folder are told once
const PICTURE = 500;   // ms for how large a picture is: whether a GIF moves is only known at its second one
const MANY = 50;       // names of these that are looked at: whose they are

const say = (m) => { if (process.connected) process.send(m, () => {}); };
const seen = new Map();  // when something was last there (filefolder.js, filetext.js)
const saved = new Map(); // workspace -> when a watched folder of it last changed
const gits = new Map();  // workspace -> git.js, whose status is never from before that
const open = new Map();  // handle -> what whole() gave
const grounds = new Map(); // workspace -> what it may see, as the last call said it
const hidden = new Map();  // a listed folder -> its folders that are an off one's worktree, as only their own .git says
let handles = 0;

// What's in a folder that no phone hears of: a switched-off one's, made there or gone. What was hidden there once stays so
// while it's gone.
async function hides(ws, at, name) {
  const ground = grounds.get(ws), full = `${at === "/" ? "" : at}/${name}`;
  if (!ground) return false;
  if (ground.off.some((o) => covers(o, full))) return true;
  const theirs = await straysAtLast(ground, full);
  if (theirs === true) hide(at, [name]);
  if (theirs) return true;
  return Boolean(hidden.get(at)?.has(name.normalize("NFC"))) && !(await fs.promises.lstat(full).then(() => true, () => false));
}
function hide(at, names) {
  const had = hidden.get(at) ?? new Set();
  hidden.delete(at);
  hidden.set(at, had);
  for (const n of names) had.add(n.normalize("NFC"));
  if (hidden.size > 1000) hidden.delete(hidden.keys().next().value);
}

const gitFor = (ws) => {
  if (!gits.has(ws)) gits.set(ws, { ...git, status: (repo) => git.status(repo, { after: Math.max(Date.now() - SOON, saved.get(ws) ?? 0) }) });
  return gits.get(ws);
};

// Something was switched off: when things in it were last there is forgotten before anything else is answered. The folders it
// has by the settings and the lists are asked for each time (seenAt()), here it's those that only their own .git tells of.
const forgetting = new Map(); // workspace -> the last time that was done
async function unsee(ground) {
  const full = new Map(), dirs = new Set(ground.places.filter((p) => !p.gone).map((p) => p.at));
  for (const k of seen.keys()) {
    const [ws, place] = k.split(" ", 2), p = ws === ground.ws && ground.places.find((x) => x.key === place), rel = k.slice(ws.length + place.length + 2);
    if (ws !== ground.ws) continue;
    if (!p) { seen.delete(k); continue; }
    const at = rel ? `${p.at === "/" ? "" : p.at}/${rel}` : p.at;
    full.set(k, at);
    for (let d = at; d.length > p.at.length && !dirs.has(d); d = path.dirname(d)) dirs.add(d);
  }
  const list = [...dirs], tied = await eachOf(list, (d) => fs.promises.lstat(`${d}/.git`).then(() => true, () => false), 16);
  const off = new Set((await eachOf(list.filter((d, i) => tied[i] || ground.places.some((p) => p.at === d)), async (d) => (await groundAt(ground, d))?.off.filter((o) => !ground.off.includes(o)) ?? [d])).flat());
  for (const [k, at] of full) for (const o of off) if (covers(o, at)) { seen.delete(k); break; }
}

const CALLS = {
  files: start, files_in: folder, files_find: find, files_lead: lead, file, file_line: line, file_words: words,
  // Whether a path leads to something with a lock. What isn't there has none.
  locked: async (ground, args, tools) => {
    const o = await tools.open(ground, args.place, args.path);
    await o.h?.close();
    return Boolean(o.h) && [args.path, o.path, o.at].some((p) => secret.isSecretName(p));
  },
  // The files for agents of a place's repo, wherever they lie in it, by their full paths: what filesave.js looks into. null: git can't say.
  steering: async (ground, { place }, tools) => {
    const p = ground.places.find((x) => x.key === place), repo = p && (await tools.git.repoOf(ground, p.at));
    if (!repo) return { names: [] };
    // Loaded here and not above: an updater from before copies this file without that one, and tries whether this one starts (install.js CODE).
    const { isName } = await import("../steerfacts.js");
    // Also those git ignores, as a CLAUDE.local.md mostly is. --directory: a folder that's ignored as a whole (node_modules) isn't gone through.
    const all = await Promise.all([["-c", "-o"], ["-o", "-i", "--directory"]].map((how) => tools.git.run(repo, ["ls-files", "-z", ...how, "--exclude-standard", "--full-name", "--", ...["md", "markdown", "txt"].map((x) => `:(top,icase)*.${x}`), ...repo.paths.filter((x) => x.startsWith(LEFT_OUT))])));
    if (all.some((r) => r.code !== 0 || r.cut)) return { names: null };
    return { names: [...new Set(all.flatMap((r) => r.out.toString("utf8").split("\0")))].filter((n) => isName(n.split("/").at(-1))).map((n) => `${repo.top}/${n}`) };
  },
  // The repo a session stands in and its branch, for its record (numbers.js): never a phone's own question.
  branch: async (ground, { at }, tools) => {
    const r = await tools.git.repoOf(ground, await realOf(at));
    return { git: r && !r.why ? r.git : null, branch: r && !r.why ? r.branch : null };
  },
  bytes: async (ground, args, tools) => {
    const w = await whole(ground, args, tools);
    if (!w.read) return { head: w.head };
    open.set(++handles, w);
    return { head: w.head, h: handles };
  },
};
const HELD = {
  read: (w, m) => w.read(m.at, m.most),
  check: (w) => w.check(),
  close: async (w, m) => { open.delete(m.h); await w.close(); },
};

// What's said of a picture beside its name (pictures.js), from a file that stays open.
async function pictureOf(h) {
  let timer;
  const over = new Promise((r) => { timer = setTimeout(r, PICTURE, null); });
  try { return await Promise.race([about(async () => ({ stat: () => h.stat(), read: (...a) => h.read(...a), close: async () => {} })), over]); } finally { clearTimeout(timer); }
}

// Where it failed, for the log: what kind of error and the line of our own code. Its text could hold a name or a path.
const where = (e) => [e?.name, e?.code, /\n\s+at [^\n]*?([\w-]+\.js:\d+)/.exec(String(e?.stack))?.[1]].filter(Boolean).join(" ");

async function answer(m) {
  const at = [], ways = [], late = new Set(); // late: repos that it has to be told of when they've said whose folders are whose
  try {
    if (Object.hasOwn(HELD, m.fn)) {
      const w = open.get(m.h);
      if (!w) throw Object.assign(new Error("no such handle"), { word: "failed" });
      return say({ n: m.n, ok: await HELD[m.fn](w, m), at });
    }
    if (!Object.hasOwn(CALLS, m.fn)) throw Object.assign(new Error("no such call"), { word: "failed" });
    const ws = m.ground.ws, was = grounds.get(ws);
    grounds.set(ws, m.ground);
    if (was && String(was.dark) !== String(m.ground.dark)) hidden.clear();
    if (was && m.ground.dark.some((d) => !was.dark.includes(d))) forgetting.set(ws, unsee(m.ground).catch(() => { for (const k of seen.keys()) if (k.startsWith(`${ws} `)) seen.delete(k); }));
    await forgetting.get(ws);
    const tools = {
      open: async (...a) => {
        const o = await openIn(...a);
        for (const l of o.links ?? []) if (l.late) late.add(l.common);
        if (o.links?.length || o.h) ways.push(noteOf(o));
        if (!o.h) return o;
        at.push(o.at);
        if (o.rows) {
          const { rows, row } = o, noted = (x) => { for (const c of o.late()) late.add(c); return x; };
          o.rows = async () => { const l = noted(await rows()); hide(o.at, o.hidden()); return l; };
          o.row = async (name) => noted(await row(name));
        }
        return o;
      },
      picture: (o) => pictureOf(o.h), git: gitFor(ws), secret, seen, now: Date.now, tell: (id) => say({ tell: id }),
    };
    const ok = await CALLS[m.fn](m.ground, m.args, tools);
    say({ n: m.n, ok, at: [...new Set(at)], ways });
    if (late.size) listsRead([...late]).then(() => say({ tell: ws })); // after the answer, or it would be asked again before it's there
  } catch (e) { say({ n: m.n, error: e?.word ?? "failed", ...(!e?.word || e.word === "failed" ? { why: where(e) } : {}) }); }
}

// --- watching ---

const watched = new Map(); // key -> { ws, at, name, w, later }
function watch(list) {
  const want = new Map(list.map((x) => [x.key, x]));
  for (const [key, x] of watched) {
    const y = want.get(key);
    if (y && y.at === x.at && y.name === x.name) continue;
    clearTimeout(x.later);
    x.w?.close();
    watched.delete(key);
  }
  for (const [key, { ws, at, name }] of want) {
    if (watched.has(key)) continue;
    const x = { ws, at, name, w: null, later: null, names: new Set() };
    watched.set(key, x);
    try {
      x.w = fs.watch(at, (_event, f) => {
        if (f && (isGit(f) || (name && f.normalize("NFC") !== name.normalize("NFC")))) return;
        saved.set(ws, Date.now());
        x.names.add(f || null);
        x.later ??= setTimeout(async () => {
          const names = [...x.names];
          x.later = null;
          x.names.clear();
          if (!name) for (let i = 0; i < names.length; i++) if (names[i] === null || i >= MANY || !(await hides(ws, at, names[i]).catch(() => false))) break; else names[i] = undefined;
          if (names.some((n) => n !== undefined) && watched.get(key) === x) say({ saved: key });
        }, TOGETHER);
      });
      x.w.on("error", () => { x.w?.close(); x.w = null; }); // the folder went: whoever follows it looks by itself too
    } catch { /* the same */ }
  }
}

// --- its life ---

function end() { git.stop(); process.exit(0); }
let idle = setTimeout(end, KEEP);

process.on("message", (m) => {
  if (m.end) return end();
  if (m.watch) return watch(m.watch);
  if (m.ahead) return namesOf(m.ahead).ahead(m.ground, { git: gitFor(m.ahead), now: Date.now, tell: (id) => say({ tell: id }) });
  if (m.leave) return leave(m.leave);
  if (m.drop) {
    drop(m.drop);
    grounds.delete(m.drop);
    forgetting.delete(m.drop);
    forget(m.drop);
    gits.delete(m.drop);
    saved.delete(m.drop);
    for (const k of seen.keys()) if (k.startsWith(`${m.drop} `)) seen.delete(k);
    return;
  }
  clearTimeout(idle);
  idle = setTimeout(end, KEEP);
  answer(m);
});
process.on("disconnect", end);
git.tells((pid, runs) => say({ git: pid, runs }));
if (process.connected === false) end(); // the worker ended while this one began: nothing tells it that any more
say({ up: true });
