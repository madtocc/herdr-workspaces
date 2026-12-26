// What the one box on a phone searches: the sessions, specs and decisions of all workspaces that are on, by name. The phone
// keeps the list and searches in it itself. It's put together only when it's asked for: sessions.js and papers.js have
// both already, and read every workspace that's on while a phone is there.

const GONE = 2000;          // how many that went are remembered
const LONGEST = 900 * 1024; // of one answer

export class Names {
  constructor({ sessions, papers }) { Object.assign(this, { sessions, papers, kept: null, last: 0 }); }
  forget() { this.kept = null; }

  // Every one with a key of its own: [key, what goes when it's gone, record].
  all(now) {
    const sessions = [], papers = [];
    for (const w of now.on) {
      for (const s of this.sessions.by.get(w.id) ?? []) sessions.push([`s ${w.id} ${s.id} ${s.made}`, { ws: w.id, id: s.id, made: s.made }, { ws: w.id, id: s.id, made: s.made, name: s.name, app: s.app, tab: s.tab, folder: s.folder ?? null, program: s.program ?? null, state: s.state }]);
      const p = this.papers.of(w, now);
      for (const [of, rows] of [["decision", p.decisions], ["spec", p.specs]]) for (const { r } of rows) papers.push([`p ${w.id} ${of} ${r.id}`, { ws: w.id, item: r.id, of }, { ws: w.id, item: r.id, of, title: r.title, status: r.status }]);
    }
    return { sessions, papers };
  }
  // Everything, or what changed since the number a phone has. Numbers as in sessions.js: from the time on.
  answer(now, since) {
    const { sessions, papers } = this.all(now), fresh = !this.kept, k = (this.kept ??= { n: Math.max(Date.now(), this.last + 1), at: new Map(), gone: new Map() });
    if (fresh) k.from = k.n;
    const next = fresh ? k.n : k.n + 1, here = new Set();
    let changed = false;
    for (const [key, id, r] of [...sessions, ...papers]) {
      const text = JSON.stringify(r);
      here.add(key);
      if (k.at.get(key)?.text === text) continue;
      k.at.set(key, { text, id, n: next });
      k.gone.delete(key);
      changed = true;
    }
    for (const [key, x] of k.at) if (!here.has(key)) { k.at.delete(key); k.gone.set(key, { id: x.id, n: next }); changed = true; }
    for (const [key, x] of k.gone) { if (k.gone.size <= GONE) break; k.gone.delete(key); k.from = x.n; }
    if (changed) k.n = this.last = next;
    const all = !(Number.isSafeInteger(since) && since >= k.from && since <= k.n);
    let size = 0;
    const some = (list) => list.filter(([key]) => (all || k.at.get(key).n > since) && (size += Buffer.byteLength(k.at.get(key).text) + 1) <= LONGEST).map((x) => x[2]);
    return { n: k.n, all, state: now.on.every((w) => this.papers.isRead(w.id)) ? null : "reading", gone: all ? [] : [...k.gone.values()].filter((x) => x.n > since).map((x) => x.id), sessions: some(sessions), papers: some(papers) };
  }
}
