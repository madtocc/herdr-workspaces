// Reads the numbers of the agents that numbers.js asks about, and ends: a program of its own, so that a long conversation never
// holds up a live session.
//
//   node numread.js <its cache>
//
// In, on stdin: [{ key, agent: "claude" | "codex" | "pi" | "agy", file, status, conv, pid }]: the conversation's file and the
// agent's status file (~/.herdr/agents/<core>/<terminal>.json), each a path or null, conv without its agent, pid of the program in front.
// Out, a line of JSON for each, whatever isn't known left out:
//   { key, model, effort, used, size, pct, usd, about, more }      more: its file isn't through yet, so there's no cost
//
// Nothing is opened but what's on that list and the cache: { v, files: { <path>: { ino, off, at, t, scan, said } }, sizes: { <model>:
// [size, at] } }. off: how far a file was read. t: its running totals (totalfacts.js), scan: what it said last (statfacts.js), said: the
// most it reported to have cost. No text of a conversation. What wasn't asked for in a day goes. Whatever is wrong with it, it's started anew.

import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { write } from "./book.js";

const V = 1, DAY = 86400000;
const TAILS = [1 << 20, 8 << 20]; // bytes from a file's end, while its middle isn't read
const CHUNK = 4 << 20;
const BUDGET = 2500;              // ms for all of them: who waits behind a long one gets its numbers soon (5 s is the most there may be)
const from = performance.now();

// The rules, beside this copy of the package's files, else in the package. Without the History mod nothing has a cost.
const at = (dir, name) => [`../${dir}/${name}`, `../../ws-${dir}/${name}`].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((f) => fs.existsSync(f));
const load = async (f) => (f ? import(pathToFileURL(f).href) : null);
const facts = await load(at("agents", "statfacts.js")), totals = await load(at("history", "totalfacts.js"));
if (!facts) process.exit(3);

const HOW = {
  claude: { scan: facts.claudeScan, provider: "claude" },
  codex: { scan: facts.codexScan, provider: "codex" },
  agy: { scan: (text, state) => { const { first, ...s } = facts.agyScan(text, { ...state, first: "-" }); return s; }, provider: "antigravity" }, // what was asked first is nothing for the cache
};
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const now = Date.now(), file = process.argv[2], had = json(file);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v), every = (o, f) => object(o) && Object.values(o).every(f), empty = () => ({ v: V, files: {}, sizes: {} });
const sound = had?.v === V && every(had.files, (c) => object(c) && Number.isSafeInteger(c.off) && c.off >= 0 && object(c.scan) && (c.t === null || object(c.t))) && every(had.sizes, (s) => Array.isArray(s) && s.every(Number.isFinite));
let cache = sound ? had : empty();

function read(fd, pos, len) {
  const b = Buffer.allocUnsafe(len);
  let n = 0;
  for (let k; n < len && (k = fs.readSync(fd, b, n, len - n, pos + n)) > 0;) n += k;
  return b.subarray(0, n);
}
// What a file's end says while the rest of it isn't read yet: from its last megabyte, or the last eight.
function ending(fd, size, how) {
  let s = {};
  for (const len of TAILS) {
    const b = read(fd, Math.max(0, size - len), Math.min(len, size)), a = size > len ? b.indexOf(10) + 1 : 0, z = b.lastIndexOf(10);
    s = z > a ? how.scan(b.toString("utf8", a, z), {}) : {};
    if (len >= size || s.reply || (s.model && s.count)) break;
  }
  return s;
}
// Reads on from where the last time stopped, whole lines only: half a line at the end waits. A file that got shorter, is another
// one, or has no line's end where it stopped, is read from its start.
function goOn(path, how) {
  const fd = fs.openSync(path, "r");
  try {
    const st = fs.fstatSync(fd);
    let c = cache.files[path];
    if (!c || c.ino !== st.ino || c.off > st.size || (c.off && read(fd, c.off - 1, 1)[0] !== 10)) c = cache.files[path] = { ino: st.ino, off: 0, t: totals?.fresh("ids") ?? null, scan: {}, said: c?.said ?? null };
    c.at = now;
    let len = CHUNK, over = false;
    while (c.off < st.size && !(over = performance.now() - from > BUDGET)) {
      const b = read(fd, c.off, Math.min(len, st.size - c.off)), nl = b.lastIndexOf(10);
      if (nl < 0) { if (b.length < len) break; len *= 2; continue; } // a line longer than that
      if (c.t) {
        for (let a = 0; a < nl;) {
          const z = b.indexOf(10, a);
          if (z > a) { try { totals.totalsLine(how.provider, b, a, z, c.t); } catch { /* a line it can't read counts for nothing */ } }
          a = z + 1;
        }
        c.t.turns = []; // when it worked is nothing that's shown
      }
      c.scan = how.scan(b.toString("utf8", 0, nl), c.scan);
      c.off += nl + 1;
      len = CHUNK;
    }
    return { c, scan: over ? ending(fd, st.size, how) : c.scan, more: over };
  } finally { fs.closeSync(fd); }
}

function one({ key, agent, file: path, status, conv, pid }) {
  const raw = status ? json(status) : null, out = { key };
  let f = null, cost = null, about = false;
  if (agent === "pi") {
    if (raw?.agent !== "pi" || raw.pid !== pid || raw.status?.session_id !== conv) return out;
    f = facts.piFacts(raw);
    cost = f?.cost;
  } else if (HOW[agent]) {
    const how = HOW[agent];
    let st = agent === "claude" && !raw?.agent ? facts.claudeStatus(raw) : null, r = null;
    if (st?.session !== conv) st = null;
    if (st?.model && st.size) cache.sizes[st.model] = [st.size, now];
    if (path) try { r = goOn(path, how); } catch (e) { if (!e?.syscall) throw e; /* else it's gone, or closed to this program */ }
    // A status from before the last compaction still has the number from before it.
    if (st && r?.scan.last?.at > (st.at ?? 0)) st = { ...st, used: null, pct: null };
    if (agent === "claude") f = st || r ? facts.claudeFacts(st, r?.scan, Object.fromEntries(Object.entries(cache.sizes).map(([m, [n]]) => [m, n]))) : null;
    else if (r) f = agent === "codex" ? facts.codexFacts(r.scan) : facts.agyFacts(r.scan);
    if (r && st?.cost > 0) r.c.said = Math.max(r.c.said ?? 0, st.cost);
    if (r?.more) out.more = true;
    else if (r?.c.t) { const t = totals.totalsOf(r.c.t, how.provider, { reported: r.c.said }); cost = t.cost; about = t.costKind === "estimated"; }
    else if (!r) cost = st?.cost;
  }
  if (!f) return out;
  const put = (k, v) => { if (v) out[k] = v; };
  put("model", f.name); put("effort", f.effort);
  if (f.used > 0) { out.used = Math.round(f.used); if (f.size > 0) Object.assign(out, { size: Math.round(f.size), pct: f.pct ?? Math.round((f.used / f.size) * 100) }); }
  if (cost > 0) { put("usd", Math.round(cost * 1e4) / 1e4); if (about && out.usd) out.about = true; }
  return out;
}

// The one with the least to read first.
// Once more with nothing kept, where what's kept may be why it can't.
const tried = (x) => { try { return one(x); } catch { cache = empty(); } try { return one(x); } catch { return { key: x.key }; } };
const left = (x) => { try { const st = fs.statSync(x.file); const c = cache.files[x.file]; return c?.ino === st.ino && c.off <= st.size ? st.size - c.off : st.size; } catch { return 0; } };
let asked = "";
for await (const b of process.stdin.setEncoding("utf8")) asked += b;
const list = JSON.parse(asked);
for (const { x } of list.map((x) => ({ x, n: x.file && x.agent !== "pi" ? left(x) : 0 })).sort((a, b) => a.n - b.n)) process.stdout.write(`${JSON.stringify(tried(x))}\n`);
for (const [f, c] of Object.entries(cache.files)) if (!(Math.abs(now - c.at) < DAY)) delete cache.files[f];
for (const [m, [, t]] of Object.entries(cache.sizes)) if (!(Math.abs(now - t) < DAY)) delete cache.sizes[m];
try { write(file, JSON.stringify(cache)); } catch (e) { process.stderr.write(`its cache: ${e?.code ?? e?.name}\n`); process.exitCode = 4; }
