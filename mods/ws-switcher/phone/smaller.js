// A picture for the phone's screen, made from one that's open already: pictures.js makes it with a file in a folder of ours,
// ~/.herdr/phone/pictures/<this process>. That file is opened and taken away at once, so nothing stays of it, whatever ends this
// process. Only one that's killed while a picture is being made leaves something, and the next one clears that up.

import fs from "node:fs";
import { about, screen } from "./pictures.js";

const MOST = 4096, LEAST = 16, USUAL = 1600; // pixels of the long side
const LIMIT = 8000;                          // ms one may take. Two are made at once and four may be open, so the last one is there after 16 s
const folderIn = (home) => `${home}/.herdr/phone/pictures`;

export const mostOf = (n) => Math.min(MOST, Math.max(LEAST, Math.trunc(n) || USUAL));

// p: { size, read(at, most) } of the open picture. most: pixels of its long side, null for all of it as it is. Answers what's
// said of it ({ size, width, height, … } as pictures.js has them) and, only when another one was made, its own read() and close().
export async function fit(p, most, home) {
  const open = async () => ({ stat: async () => ({ size: p.size }), read: async (b, at, n, from) => { const x = await p.read(from, n); return { bytesRead: x.copy(b, at) }; }, close: async () => {} });
  if (most === null) return { head: { ...(await about(open)), size: p.size } };
  const dir = `${folderIn(home)}/${process.pid}`;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { head, file } = await screen({ open, most, dir, limit: LIMIT });
  if (!file) return { head: head ?? { size: p.size } };
  const fd = fs.openSync(file, "r");
  fs.rmSync(file, { force: true });
  return { head, read: (at, n) => { const b = Buffer.alloc(Math.max(0, Math.min(n, head.size - at))); return b.subarray(0, fs.readSync(fd, b, 0, b.length, at)); }, close: () => fs.closeSync(fd) };
}

// What those that were killed left there. One that still runs keeps its own.
export function tidy(home) {
  let all = [];
  try { all = fs.readdirSync(folderIn(home)); } catch {}
  for (const d of all) if (/^\d+$/.test(d) && !runs(Number(d))) try { fs.rmSync(`${folderIn(home)}/${d}`, { recursive: true, force: true }); } catch {}
}
const runs = (pid) => { if (pid === process.pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
