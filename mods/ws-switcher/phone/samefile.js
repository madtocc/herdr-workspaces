// What a file says, worked out again only once it's another file, was written, or got other rights (that's in its ctime). For
// the few files the worker's look asks for each second, some of them several times: one stat then, and nothing is read.
// The stamp is from before the file is read, so what's written meanwhile is seen at the next ask.

import fs from "node:fs";

export class SameFile {
  constructor() { this.had = new Map(); }
  // make(): what the file says. When it throws, or the file can't be looked at, nothing is kept.
  of(file, make) {
    let stamp = null;
    try { const s = fs.statSync(file, { bigint: true }); stamp = `${s.dev} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.size}`; } catch {}
    const had = this.had.get(file);
    if (stamp !== null && had?.stamp === stamp) return had.is;
    this.had.delete(file);
    const is = make();
    if (stamp !== null) this.had.set(file, { stamp, is });
    return is;
  }
}
