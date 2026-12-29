// What a start and its pages ask of the disk (starts.js and those beside it). A file that never answers (it's in iCloud and there's no network, a share
// that's gone, a pipe) holds one of node's threads for files for good. So one that's late holds one, however often it's asked for, and all of them
// together hold STUCK: else soon nothing that waits for the disk was answered any more, for any phone.
//
// Of each path one look is on its way. Whoever asks meanwhile waits for it, and then all of them share a new one: what began before they asked may have
// an older text than the stamp they took. One that's late is `busy` for everybody, at once, until it answers; then the next one who asks looks anew.
// While as many as STUCK are late, everything else is `busy` too: the pages of a start say `reading`, and nothing is taken for gone.

import fs from "node:fs";
import { realOf } from "./fence.js";
import { shutsFor } from "./boxed.js";

const SLOW = 2000;  // ms after which one is late
// `serve` gives this program 16 threads, and its value is there while this file is loaded (main.js). Without it (a test, or a `serve` from before, which an
// update replaces ahead of the restart) node has four, and two are left to the others.
const STUCK = Number(process.env.UV_THREADPOOL_SIZE) >= 16 ? 6 : 2;
const DISK = {
  stat: (p) => fs.promises.stat(p, { bigint: true }), text: (p) => fs.promises.readFile(p, "utf8"), names: (p) => fs.promises.readdir(p), real: realOf,
  shuts: (at, more) => shutsFor({ ...more, at }), // many folders one after another, so it has a way of its own beside the folder's
};
const busy = () => Object.assign(new Error("a file doesn't answer"), { word: "busy" });
const ways = new Map(); // path -> { its: what is asked, n, late, job, over }
let turn = 0;

// what: one of DISK's. Throws what the disk says, or `busy`.
export async function ask(what, path, more) {
  const mine = turn, began = performance.now(), way = more ? `${what} ${path}` : path, its = more ? `${what} ${JSON.stringify(more)}` : what;
  for (;;) {
    const r = ways.get(way), full = ways.size >= STUCK;
    if (r?.its === its && r.n > mine && !r.late) return r.job;
    if (!r && !full) return look(way, its, () => DISK[what](path, more));
    const first = r ? [r] : [...ways.values()].filter((x) => !x.late);
    if (r?.late || !first.length || performance.now() - began > 2 * SLOW) throw busy();
    await Promise.race(first.map((x) => x.over));
  }
}
function look(way, its, read) {
  const r = { its, n: ++turn, late: false };
  ways.set(way, r);
  r.job = new Promise((ok, no) => {
    const t = setTimeout(() => { r.late = true; no(busy()); }, SLOW);
    read().finally(() => { clearTimeout(t); ways.delete(way); }).then(ok, no);
  });
  r.over = r.job.then(() => {}, () => {});
  return r.job;
}

// The same, told by a word: null when it isn't there, undefined when it is and can't be read, or doesn't answer in time.
export async function told(asked, late = () => {}) {
  try { return await asked; } catch (e) { if (e?.word === "busy") late(e); return e?.code === "ENOENT" || e?.code === "ENOTDIR" ? null : undefined; }
}
// For what a list or a start goes by: what doesn't answer in time may be there, so it's never taken for something that isn't. A list says `reading`
// then, and a start `busy`.
export const needed = (asked) => told(asked, (e) => { throw e; });
