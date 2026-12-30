// Which conversations a phone may see: the one rule, asked by every list, search, number and call. A conversation is held
// back when one of these is of a workspace that's off:
//
// 1. a folder it began or went on in (all with the deepest claim on it, and a workspace's own folder in ~/.herdr/workspaces);
// 2. the automation that began it;
// 3. a session that holds it, by where that is now, or held it, by where that was last;
// 4. anything of the conversation above it, up to the top (where two started each other, each is above the other). That's the
//    one the reader or the ledger names, also when it was removed since. Where only the terminal it was started from is known:
//    what that held then, the workspace it was in, and the same of whatever started its agent.
//
// A folder in a worktree of an off one's repo is that one's too, wherever it lies (strays.js). That goes by what's off now, so it's
// asked beside whose() and changes nothing of what lists a conversation while all are on.
// A folder counts by where it really is too, so whose it is, is only known once that was looked up.
// A workspace that's deleted or can't be read stays off (book.js). While it isn't known what's off, all are held back.
// What isn't sure is held back too (unsure()). What will be known soon, whether or not any is off, or the difference would tell:
// - a Codex one that's packed and not read yet ("later");
// - one that may have gone on since it was read (`doubts`, histread.js), until it's read again or a session that holds it says
//   where, one whose folder can't be looked up now, or one that began since the ledger can't be read and has no line in what it
//   said last ("doubt").
// And only while any is off a Codex one whose folders can never be known here ("node": not with this Node, "file": its file is
// gone or damaged, and it wasn't read before, or went on since: `known` in its row says that it was). With nothing off it's given, and says why it has no numbers.
// One that 1 to 3 tie to no workspace that's on is given only while the switch for those is on (`loose`). What's held back
// can't be told from what isn't there, so who started another one is named only when that one is given out itself.
//
// A Claude conversation and its own sub-agents ("claude:<id>/agent-<id>") are one family, seen or held back as one, by the
// folders of all of them: they run in its folder, and its costs are theirs too.

import { fold } from "./book.js";
import { hide } from "./chatwords.js";
import { maskShort } from "./secret.js";

const SPELL = 8;    // ms of work until others run
const MANY = 300;   // folders whose real place is known: more of them aren't asked in one go
const MINUTE = 60000;
const EARLY = 5000; // clocks, as in holds.js
const breath = () => new Promise((r) => setImmediate(r));
const STEPS = 50; // up from one to the top; one with more above it is held back
const NEVER = ["node", "file"], UNTOLD = new Set(["later", ...NEVER]); // of a Codex one: any other's folders are known without its file
const SUB = /^claude:[0-9A-Za-z-]+\/agent-[0-9A-Za-z_-]+$/;
const familyOf = (conv) => conv.split("/")[0];
const idOf = (conv) => conv.slice(conv.indexOf(":") + 1);
const agentOf = (conv) => conv.slice(0, conv.indexOf(":"));
// A row's words with dots for what looks like a key. The reader, or the agent before it, cut them already.
const WORDS = ["title", "first", "last", "said"];
const covered = (r) => { for (const k of WORDS) if (r[k]) r[k] = k === "said" && unsaid(r) ? hide(`${r[k]}…`, maskShort).slice(0, -1) : hide(r[k], maskShort); return r; };
// Antigravity's last words as an earlier reader told them may have been cut without a "…", until they're read again.
const unsaid = ({ conv, said }) => conv.startsWith("agy:") && said.length >= 200 && !said.endsWith("…");

// The conversation of a run of the runner's, as a phone names it, or null.
const AGENT = { "claude-code": "claude", antigravity: "agy" };
export const convOf = (r) => (r?.conv?.id ? `${AGENT[r.conv.provider] ?? r.conv.provider}:${r.conv.id}` : null);

export class Ties {
  // holds: holds.js, which session holds or held what, and who began it. stand(now): sessions.js, { where(terminal, made): the id
  // of the workspace it's in now, or null, space(id): the same of a space }. runs(): the runner's. onAsked(): whose the folders
  // are is known now.
  constructor({ gate, homes, holds, stand, runs = () => [] }) {
    Object.assign(this, { gate, homes, holds, stand, runs, clean: new WeakSet(), by: new Map(), subs: new Map(), wentTo: new Map(), whole: false, n: 0, kept: null, doubts: new Set(), looking: false, unread: () => {}, onAsked: () => {}, folders: null, real: new Map(), asking: null, freshening: null, rowsN: 0 });
  }

  // The reader's rows as they come: new or different ones, and the ids of those that are gone. whole: true once everything
  // was read, or since when (ms) everything was. Until then the starter of an older one may not be read yet, so neither
  // that one nor what's under it is given to anybody.
  // Everything a phone is told of a conversation comes from here: a list, a search, who started it, a chat's title.
  rows(list, gone = [], whole = this.whole) {
    for (const r of list) {
      if (!this.clean.has(r)) covered(r); // one that know() didn't have
      this.by.set(r.conv, r);
      const f = familyOf(r.conv);
      if (f !== r.conv) { if (!this.subs.has(f)) this.subs.set(f, new Set()); this.subs.get(f).add(r.conv); }
      const went = this.wentTo.get(f);
      if (went) { for (const at of r.folders ?? []) went.delete(at); if (!went.size) this.wentTo.delete(f); }
    }
    for (const c of gone) {
      const f = familyOf(c);
      this.by.delete(c);
      if (f === c) this.wentTo.delete(c);
      else { this.subs.get(f)?.delete(c); if (!this.subs.get(f)?.size) this.subs.delete(f); }
    }
    this.whole = whole;
    this.n++;
    this.rowsN++;
  }
  // The three pieces of work that take long over thousands of rows, each on its own so that others run in between: whose the
  // folders are (a few at a time), who began each, and the rule itself (state()).
  // Of rows that are about to come, and their words:
  async know(list) {
    let from = performance.now();
    for (const r of list) { this.clean.add(covered(r)); if (performance.now() - from > SPELL) { await breath(); from = performance.now(); } }
    await breath(); // what counts them comes right behind this
    const now = this.gate.look();
    if (!this.homes.known(now.all) || now.all.unsure) return;
    this.sameFolders(this.defsText(now));
    await this.ask(this.unasked(this.foldersOf(list)), now);
  }
  warm() { const o = this.holds.origins(); if (o) this.began(o, this.holds.held()); }
  // Until the folders that have to be asked about are known.
  async asked() { for (let i = 0; i < 20 && this.busy(); i++) await this.asking; }
  busy() { if (!this.asking) this.state(this.gate.look()); return Boolean(this.asking); }
  // A worktree may be another repo's later on, and a link lead somewhere else, so while a phone is there that's looked up again
  // each minute.
  freshen() {
    const f = this.folders;
    if (!f || Math.abs(Date.now() - f.at) < MINUTE) return this.freshening;
    f.at = Date.now();
    return (this.freshening = (async () => {
      const now = this.gate.look(), is = new Map();
      if (now.all.unsure || this.defsText(now) !== f.defs) return;
      for (const at of [...f.of.keys()]) await this.place(at);
      await this.homes.strays?.see([...f.of.keys()], { age: 0, real: this.real });
      await this.spread([...f.of.keys()], (at) => is.set(at, this.whose(at, now.all)));
      let other = false;
      for (const [at, l] of is) if (String(l) !== String(f.of.get(at))) { f.of.set(at, l); other = true; }
      if (other) this.n++;
    })().catch(() => {}).finally(() => { this.freshening = null; }));
  }
  async spread(list, each) {
    let from = performance.now();
    for (const x of list) { each(x); if (performance.now() - from > SPELL) { await breath(); from = performance.now(); } }
  }
  // real: where they were when they were read, if that's somewhere else than they're written (scan.js).
  *foldersOf(rows) { for (const r of rows) { yield* r.folders ?? []; yield* r.real ?? []; } }
  // Every folder the rule asks about.
  *allFolders(held, last, began) {
    yield* this.foldersOf(this.by.values());
    for (const at of this.wentTo.values()) yield* at;
    for (const h of held) { yield* h.at ?? []; yield* h.folders ?? []; }
    for (const x of last) if (x.place?.folder) yield x.place.folder;
    for (const b of began.values()) for (const p of b.sat?.places ?? []) if (p.folder) yield p.folder;
  }
  unasked(folders) { const out = new Set(); for (const at of folders) if (!this.folders.of.has(at)) out.add(at); return out; }
  async ask(list, now) {
    const { of } = this.folders;
    for (const at of list) if (!this.real.has(at)) await this.place(at);
    await this.homes.strays?.see(list, { real: this.real });
    await this.spread(list, (at) => { if (!of.has(at)) of.set(at, this.whose(at, now.all)); });
  }
  // Where a folder really is. What was known of one stays when it can't be looked up now (a share that doesn't answer).
  async place(at) { const is = await this.homes.real(at); if (is !== null || !this.real.has(at)) this.real.set(at, is); }
  // null: that can't be told now.
  whose(at, defs) {
    const real = this.real.get(at) ?? null;
    return real === null || this.homes.strays?.sure(at) === false ? null : [...new Set([at, real].flatMap((p) => { const own = this.homes.own(p, defs); return [...this.homes.owners(p, defs).map((d) => d.id), ...(own ? [own] : [])]; }))];
  }
  // Of a folder: the workspaces it ties to, on or off. It's kept while the workspaces' folders are the same.
  sameFolders(defs) { if (this.folders?.defs !== defs) this.folders = { defs, at: Date.now(), of: new Map() }; }
  defsText(now) { return JSON.stringify(now.all.map((d) => [this.homes.key(d), this.about(d)])); }
  // Those whose files aren't as they were when they were read. null: that's being looked at, and until then nothing is given
  // while any workspace is off.
  doubt(convs) {
    this.looking = convs === null;
    if (convs) this.doubts = convs;
    this.n++;
  }
  // It went on in that folder, by its own file (chatread.js) or one of its family. The reader finds out later. One that's known
  // already changes nothing.
  went(conv, folder) {
    const f = familyOf(conv);
    if (this.wentTo.get(f)?.has(folder) || [f, ...(this.subs.get(f) ?? [])].some((c) => this.by.get(c)?.folders?.includes(folder))) return;
    if (!this.wentTo.has(f)) this.wentTo.set(f, new Set());
    this.wentTo.get(f).add(folder);
    this.n++;
  }

  isRead(conv) { return this.by.has(conv) && !this.by.get(conv).stub && !this.doubts.has(conv); }
  // Of one in doubt, how far its file was read: what stands there since is all that's new.
  // All files of it and its sub-agents as they were read: Map file -> [size, time].
  seen(conv) { const out = new Map(); for (const c of [conv, ...(this.subs.get(conv) ?? [])]) for (const [size, time, file] of this.by.get(c)?.seen ?? []) out.set(file, [size, time]); return out; }
  readTo(conv, file) { return this.by.get(conv)?.seen?.find((s) => s[2] === file)?.[0] ?? 0; }

  // One that may be seen: { conv, agent, id, file, folders, ws, by, row }, or null. undefined: whose a folder is, is being
  // read again.
  may(conv, now = this.gate.look()) {
    if (typeof conv !== "string") return null;
    const all = this.all(now), one = all?.get(conv);
    if (!all || one) return one;
    const top = SUB.test(conv) ? all.get(familyOf(conv)) : null; // a sub-agent that isn't read yet
    return top ? { ...top, conv, id: idOf(conv), file: null, row: null, by: { who: "agent", name: top.row?.title ?? null, conv: top.conv } } : null;
  }
  // All of them: Map conv -> as may() says. The same Map until something it depends on changes.
  all(now = this.gate.look()) { return this.state(now)?.all; }
  // How many belong to no workspace, whatever the switch says; null while that isn't known. An agent's own sub-agents stand
  // under their starter in every list, so they aren't conversations of their own here either.
  loose(now = this.gate.look()) { return this.state(now)?.loose ?? null; }
  // Those held back only because it isn't sure: Map conv -> "doubt", "later", "node" or "file" (above), a starter's reason for
  // what's under it too. Of a conversation, not of its own sub-agents. undefined: as all().
  unsure(now = this.gate.look()) { return this.state(now)?.unsure; }
  // Whether some wait until they're read again. They're in the number above, which is for the Mac: a phone gets none meanwhile.
  waits(now = this.gate.look()) { return Boolean(this.state(now)?.waits); }
  anyOff(now) { return now.all.lost.length > 0 || now.all.some((d) => now.isOff(d.id)); }
  doubtful() { return this.doubts.size > 0; }

  state(now) {
    if (!this.homes.known(now.all)) return undefined;
    if (this.looking) return undefined;
    if (now.all.unsure || !now.on.length && !now.loose) return (this.kept = this.kept?.key === "" ? this.kept : { key: "", all: new Map(), loose: null, unsure: new Map(), waits: false });
    const { where, space } = this.stand(now), held = this.holds.held(), origins = this.holds.origins(), last = this.holds.last();
    if (!origins || !last) return undefined; // who began what can't be told now
    const runs = this.ran(), began = this.began(origins, held);
    // What the launcher wrote says the space a session began in, and that's of the workspace it's given to now.
    if (this.spacesOf !== last || this.spacesBy !== began) { this.spacesOf = last; this.spacesBy = began; this.spaces = [...new Set([...last.map((x) => x.place?.space), ...[...began.values()].flatMap((b) => (b.sat?.places ?? []).map((p) => p.space))].filter(Boolean))]; }
    const defs = this.defsText(now), offs = now.all.map((d) => Number(now.isOff(d.id)) + (d.gone ? 2 : 0)).join("");
    const key = JSON.stringify([
      this.n, this.homes.strays?.n, this.whole, now.loose, this.holds.n, origins.n, origins.since, runs.text, defs, offs, now.all.lost,
      held.map((h) => [h.conv, h.id, h.made, where(h.id, h.made), h.parent && where(h.parent, h.parentMade)]), this.spaces.map(space),
    ]);
    if (this.kept?.key === key) return this.kept;
    this.sameFolders(defs);
    if (this.asking) return undefined;
    const more = this.unasked(this.allFolders(held, last, began));
    if (more.size > MANY || [...more].some((at) => !this.real.has(at) || this.homes.strays?.has(at) === false)) { this.asking = this.ask(more, now).catch(() => {}).finally(() => { this.asking = null; this.onAsked(); }); return undefined; }
    this.kept = { key, ...this.work(now, { where, space, held, last, origins, runs, began }) };
    for (const c of this.kept.unread) this.unread(c);
    return this.kept;
  }
  // What's known of a workspace's folders, as a word that's another one when that changes.
  about(d) {
    const a = this.homes.about(d);
    this.words ??= new WeakMap();
    if (!this.words.has(a)) this.words.set(a, JSON.stringify([a.children, a.own, a.apart, a.real]));
    return this.words.get(a);
  }
  // The runner's own runs whose conversation is known: [conversation, workspace].
  ran() {
    const list = this.runs();
    if (this.ranOf?.list === list) return this.ranOf;
    const pairs = list.filter((r) => r?.ws && r.conv?.id).map((r) => [convOf(r), r.ws]);
    return (this.ranOf = { list, pairs, text: JSON.stringify(pairs) });
  }

  work(now, { where, space, held, last, origins, runs, began }) {
    const on = new Map(now.on.map((d) => [fold(d.id), d.id]));
    const folders = this.folders.of, folder = (at) => { if (!folders.has(at)) folders.set(at, this.whose(at, now.all)); return folders.get(at) ?? []; };
    const tied = new Map(), tie = (conv, ws) => { if (!ws) return; if (!tied.has(conv)) tied.set(conv, []); tied.get(conv).push(ws); };
    // Its sessions: where each one that held it was last, or is now.
    const open = new Map(), sat = new Map(), stood = new Map(), scratch = now.all.filter((d) => d.scratch).map((d) => d.id);
    const placed = (p) => [p.run?.split("/")[0], ...(p.drawer === "scratch" ? scratch : [p.drawer]), p.space && space(p.space)];
    for (const h of held) { if (!open.has(h.conv)) open.set(h.conv, []); open.get(h.conv).push(h); }
    for (const x of last) {
      const p = x.place, ws = p ? placed(p) : [x.ws];
      for (const id of ws) if (id) sat.set(`${x.conv}\n${x.terminal}\n${x.made ?? `${x.at} ${id}`}`, { conv: x.conv, ws: id });
      if (p?.folder) { if (!stood.has(x.conv)) stood.set(x.conv, []); stood.get(x.conv).push(p.folder); }
    }
    for (const h of held) { const k = `${h.conv}\n${h.id}\n${h.made}`; sat.set(k, { conv: h.conv, ws: where(h.id, h.made) ?? sat.get(k)?.ws ?? null }); }
    const session = new Map();
    for (const x of sat.values()) if (x.ws) { if (!session.has(x.conv)) session.set(x.conv, []); session.get(x.conv).push(x.ws); }
    for (const [conv, ws] of runs.pairs) tie(conv, ws);
    for (const [conv, b] of began) tie(conv, b.ws);
    // One that a session holds and that isn't read yet, or was when nothing was asked in it (a stub), is judged by what its
    // session and its file say, and by the stub.
    const fresh = new Map(), unread = [];
    for (const [conv, list] of open) if (!this.isRead(conv)) {
      unread.push(conv);
      const h = list.find((x) => x.folders && !x.more && (this.whole === true || x.began >= x.made)); // an older one: its starter isn't read yet
      const stub = this.by.get(conv);
      if (h) fresh.set(conv, { conv, file: h.file, folders: [...new Set([...(stub?.folders ?? []), ...h.folders])], parent: stub?.parent ?? null, h });
    }
    // By its id alone, also one that was removed: what the ledger and the runs have of it still counts.
    const ids = new Map();
    for (const conv of [...this.by.keys(), ...fresh.keys(), ...began.keys(), ...session.keys(), ...stood.keys(), ...tied.keys()]) if (!ids.has(idOf(conv))) ids.set(idOf(conv), conv);
    const named = (parent) => (parent?.startsWith("?:") ? ids.get(parent.slice(2)) ?? parent : parent) || null, isThere = (conv) => this.by.has(conv) || fresh.has(conv);
    // What started one: { parent, more: other conversations it may have been, and those above it that only terminals lead to, ws,
    // folders: where those terminals were then }. Of one that a session holds and that began in it, the engine says who started that
    // one too: the ledger may have no line of it, or not yet.
    const under = (conv, f) => {
      const list = (open.get(conv) ?? []).filter((h) => h.parent && (fresh.has(conv) || f?.began >= h.made - EARLY));
      return { convs: held.filter((x) => x.conv !== conv && list.some((h) => h.parent === x.id)).map((x) => x.conv), ws: list.map((h) => where(h.parent, h.parentMade)) };
    };
    const starter = (conv, f) => {
      const b = began.get(conv), parent = named(f?.parent ?? (b?.parent ? `?:${b.parent}` : this.above(conv, origins)));
      if (b?.parent && isThere(parent)) return { parent };
      const sat = (!isThere(parent) && b?.sat) || { convs: [], above: [], ws: [], places: [] }, now = under(conv, f), convs = [...new Set([...sat.convs, ...now.convs])], [first, ...rest] = convs;
      return { parent: parent ?? first ?? null, more: [...(parent ? convs : rest), ...sat.above].map(named), ws: [...sat.ws, ...now.ws, ...sat.places.flatMap(placed)].filter(Boolean), folders: sat.places.map((p) => p.folder).filter(Boolean) };
    };

    // Whether one is held back by itself (1 to 3), and what lists it.
    const nodes = new Map(), anyOff = this.anyOff(now), { strays } = this.homes, theirs = (at) => (!strays || !anyOff ? null : strays.sure(at) ? strays.of(at, now.all) : undefined); // undefined: not known, so it's in doubt and not off
    const node = (conv) => {
      if (nodes.has(conv)) return nodes.get(conv);
      const known = this.by.get(conv) ?? null, row = fresh.has(conv) && !(known && !known.stub) ? null : known, f = row ?? fresh.get(conv) ?? null, sub = this.subs.get(conv);
      const its = f ? f.folders?.length ? f.folders : [f.folder].filter(Boolean) : stood.get(conv) ?? [];
      const more = [...(known?.real ?? []), ...(this.wentTo.get(conv) ?? []), ...(open.get(conv) ?? []).flatMap((h) => [...(h.at ?? []), ...(h.folders ?? [])]), ...[...(sub ?? [])].flatMap((c) => [...this.foldersOf([this.by.get(c) ?? {}])])];
      const all = [...new Set([...its, ...more])], autos = tied.get(conv) ?? [], sessions = session.get(conv) ?? [];
      const { parent, more: others = [], ws: from = [], folders: stands = [] } = starter(conv, f);
      const off = [all.flatMap(folder), autos, sessions, from, stands.flatMap(folder)].some((l) => l.some((id) => now.isOff(id))) || [...all, ...stands].some(theirs);
      const lists = (l) => [...new Set(l.map((id) => on.get(fold(id))).filter(Boolean))];
      // Where it began says it, else its automation, else its session, else the first folder that is somebody's.
      const ws = off ? [] : [() => (its[0] ? folder(its[0]) : []), () => autos, () => sessions, ...all.slice(1).map((at) => () => folder(at))].reduce((had, next) => (had.length ? had : lists(next())), []);
      const early = this.whole !== true && (row ? !(this.whole !== false && row.began >= this.whole) || Boolean(parent && !isThere(parent)) : !f);
      const untold = agentOf(conv) === "codex" && !known?.known ? known?.why : null, why = UNTOLD.has(untold) && (anyOff || !NEVER.includes(untold)) ? untold : null;
      const doubt = (this.doubts.has(conv) && !fresh.has(conv)) || [...(sub ?? [])].some((c) => this.doubts.has(c)) || [...all, ...stands].some((at) => folders.get(at) === null || theirs(at) === undefined);
      const dark = Boolean(f) && origins.since != null && !(f.began < origins.since - EARLY) && !origins.names(conv);
      const n = { conv, row, f, its, off, ws, parent: parent === conv ? null : parent, others, early, why: why ?? (doubt || dark ? "doubt" : null) };
      nodes.set(conv, n);
      return n;
    };
    // And by all that's above it, whichever of them started it: { bad, early, why, steps }.
    const worse = (...why) => why.find((w) => w && w !== "doubt") ?? why.find(Boolean) ?? null;
    const over = new Map(), met = new Map();
    const up = (conv) => {
      // From one to those above it. Where it goes round, one started another and that one went on with the first: each is above
      // all the others, so they're judged as one (Tarjan's way to find them), after what's above them.
      const path = [], open = [];
      const meet = (c) => {
        const n = node(c), x = { n, next: [...new Set([n.parent, ...n.others].filter(Boolean).map(familyOf))].filter((p) => p !== c), i: 0, no: met.size, low: met.size };
        met.set(c, x);
        path.push(x);
        open.push(x);
      };
      if (!over.has(conv)) meet(conv);
      while (path.length) {
        const x = path.at(-1), p = x.next[x.i++];
        if (p !== undefined) {
          if (!met.has(p)) meet(p); else if (!over.has(p)) x.low = Math.min(x.low, met.get(p).no);
          continue;
        }
        path.pop();
        if (path.length) path.at(-1).low = Math.min(path.at(-1).low, x.low);
        if (x.low !== x.no) continue;
        const round = open.splice(open.lastIndexOf(x)), ns = round.map((y) => y.n), tops = round.flatMap((y) => y.next).map((c) => over.get(c)).filter(Boolean);
        const steps = tops.length ? Math.max(...tops.map((o) => o.steps)) + 1 : 0;
        const all = { bad: ns.some((n) => n.off) || tops.some((o) => o.bad) || round.length > STEPS || steps > STEPS, early: ns.some((n) => n.early) || tops.some((o) => o.early), why: worse(...ns.map((n) => n.why), ...tops.map((o) => o.why)), steps };
        for (const n of ns) over.set(n.conv, all);
      }
    };
    const out = new Map(), unsure = new Map(), above = new Map();
    let loose = 0, waits = false;
    const give = (conv, row, f, n, parent) => {
      const b = began.get(conv);
      if (parent && (row?.parent || f.parent || b?.who === "agent" || !row)) above.set(conv, familyOf(parent));
      const by = above.has(conv) || b?.who === "agent" ? { who: "agent", name: null, conv: null } : { who: b?.who ?? "unknown", name: b?.who === "automation" ? b.name ?? null : null, conv: null };
      out.set(conv, { conv, agent: agentOf(conv), id: idOf(conv), file: f.file ?? null, folders: f.folders ?? [], ws: n.ws, by, row });
    };
    for (const conv of new Set([...this.by.keys(), ...fresh.keys()])) {
      if (familyOf(conv) !== conv) continue;
      up(conv);
      const n = node(conv), o = over.get(conv);
      if (o.bad || o.early || n.row?.stub) continue;
      if (!n.ws.length && !n.row?.sub && (!o.why || o.why === "doubt")) loose++;
      if (o.why) { unsure.set(conv, o.why); waits ||= o.why === "doubt"; continue; }
      if (!n.ws.length && !now.loose) continue;
      give(conv, n.row, n.f, n, n.parent);
      for (const c of this.subs.get(conv) ?? []) { const r = this.by.get(c); if (r && !r.stub) give(c, r, r, n, named(r.parent)); }
    }
    // Only now it's known which of the starters are given out.
    for (const [conv, p] of above) { const starts = out.get(p); if (starts?.row) Object.assign(out.get(conv).by, { name: starts.row.title, conv: p }); }
    return { all: out, loose: this.whole === true ? loose : null, waits, unsure, unread };
  }
  // Who began each, also those that only a session knows yet, asked again only when the rows, the ledger or those are others.
  began(origins, held) {
    const news = held.filter((h) => !this.by.has(h.conv)).map((h) => ({ conv: h.conv, folders: h.folders ?? [], began: h.began ?? 0, parent: null }));
    const key = `${this.rowsN} ${origins.n} ${JSON.stringify(news)}`;
    if (this.who?.key !== key) this.who = { key, by: origins.began([...this.by.values(), ...news].filter((r) => familyOf(r.conv) === r.conv).map((r) => (r.agent ? r : { ...r, agent: agentOf(r.conv), id: idOf(r.conv) }))) };
    return this.who.by;
  }
  // What's above one that isn't read (any more), as the ledger has it.
  above(conv, origins) { const p = origins.parent(idOf(conv)); return p ? `?:${p}` : null; }
  // The conversation it belongs to, when it's a sub-agent's that the reader knows.
  root(conv) { for (let i = 0, r; i < STEPS && (r = this.by.get(conv))?.sub && r.parent && !r.parent.startsWith("?:"); i++) conv = r.parent; return conv; }
}
