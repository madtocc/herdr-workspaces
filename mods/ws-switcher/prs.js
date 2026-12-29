// Pull requests on board cards. A task with a `pr:` line (a GitHub URL, or a
// number in its folder's repo) or a `branch:` (what a card's Worktree sets) is
// followed on GitHub with `gh pr view`, your gh login:
//
//   - its card shows one status (Checks failing, Changes requested, Conflicts,
//     Checks running, Ready to merge, Merged, …): shared "workspaces.prs",
//     { <task file>: { number, url, label, tone, tip, draft, state, conflicts, title, branch, base, folder, ws, taskId,
//     terminal, tab, waking } }, drawn by ws-board (and the bell lists a failing one nobody works on: notif.js);
//     folder: a checkout of its repo on this computer, or null, for Merge…'s dialog;
//   - the card's agent is sent a message (`hc send`) when a check fails, when it
//     conflicts with its base, or when reviews arrive, once it's free;
//   - you get a toast when it's ready to merge, was closed, or needs someone and
//     the card has no agent left; a click on it opens the card on its board
//     ("ws-switcher.show/board/<workspace>/<card>"), and the bell keeps it (notif.js);
//   - a card still in a column before the board's start one when its pull request
//     opens moves to the finish column (the start one for a draft), once;
//   - a merged one moves its card to the board's last column. One Merge… just saw end is read at once (soon()).
//
// A spec card (its slices are rows of its ## Slices table) is followed for every pull request its rows name: one per
// unique (repo, branch), and one per PR link a row holds (slicetable.js prUnits). Each one is a status of its own
// ("workspaces.prs" keys the card's main one by its file, the others "<file>#<repo>|<branch>"); a link it finds goes
// into those rows' PR cells, and into the card's pr: while the rows name one repo; what it tells goes to the agent at
// those rows' Terminal while it's live, else to the card's. Its merge closes those rows by herdr-ws-spec spec sync's
// rule (slicetable.js rowsMergedSync, syncRow), rows still in Doing or Backlog included: each moves to the last column
// unless its branch has a newer pull request or commits after the merge, or it was started after it (held back, and
// the toast says which and why).
//
// prfacts.js has the rules. Like the automations runner, this is ticked every 500ms
// by the background runner when it's on, else by the switcher's sidebar copy. What it
// remembers (what each card's agent was already told) is in ~/.herdr/runner/prs.json.

import { agents, terminals, shared, setShared, readTextFile, writeTextFile, hc, notify, home } from "herdr";
import { exec } from "./posix.js";
import { LIST_AT, nextListTime } from "./putawayfacts.js";
import * as fs from "fs/promises";
import { wsDir, tilde, message, exists, expand, boardOf, split, field, withFields, folderPath, Store } from "./automations.js";
import { FIELDS, BRANCH_FIELDS, clean, parsePr, repoOfRemote, facts, chip, staleOf, step, openColumn, mergeWakes, stillTrue, wakeText, wakeLines, rowAgent, branchPr, mergedToast } from "./prfacts.js";
import { parentMoves } from "./parentfacts.js";
import { prRef as pullRef } from "./mergefacts.js";
// The spec a card names (its spec: line): where its file is and its slice ids, read as herdr-ws-spec reads them.
import { parseJsonc, readBlock, masterOn, parseSpec, SAFE_ID, SPEC_FILE, REPO_SPECS } from "./specfacts.js";
// A spec card's Slices table: a merge closes its rows by spec sync's rule, and the card once every row is closed
// (slicetable.js rowsMergedSync); parentMoves leaves a spec card alone (its rows are its slices).
import { sliceRows, rowsMergedSync, prUnits, withPrCells, terminalFits, prRef } from "./slicetable.js";

const OPEN = 60e3;    // how often an open pull request is read
const SLOW = 300e3;   // … a closed one, or a branch that has none yet
const RETRY = 120e3;  // … after gh couldn't read it
const SOON = 10e3;    // … one Merge… just saw end (soon()), while GitHub still says open
const SOON_FOR = 60e3; // … for this long, then as any open one
const RESEND = 15e3;  // a message that didn't go in is tried again after this
const WORK_GAP = 5000;
const STORE = "prs";

const label = (c) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]+/g, " ");
// A toast's click: the card on its board (a workspace or card id a command can't carry: none).
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const cardAt = (t) => (PLAIN.test(String(t.ws ?? "")) && PLAIN.test(String(t.id ?? "")) ? { action: { name: `ws-switcher.show/board/${t.ws}/${t.id}`, args: {} } } : {});

// The card's agent: the one at its terminal, if it's still the one Start made
// (an address can come back for another terminal later; a tab's id can't). Cards
// from before `tab:` was recorded go by the tab's name, which Start sets to the id.
function agentOf(t, ag) {
  if (!t.terminal) return null;
  const a = ag.find((x) => x.address === t.terminal);
  if (!a) return null;
  return (t.tab ? a.tab === t.tab : a.tab_name === t.id) ? a : null;
}

// A base name, for a workspace folder a spec card's row names by its name (as the board's build plan finds it).
const baseOf = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const low = (s) => String(s ?? "").trim().toLowerCase();
// A spec card's unit as itself, whatever key it has now (prUnits keys the card's own by the file): its repo and branch,
// else its PR (a bare number with its repo). What the watch remembers goes with it when the key moves (load()).
const unitOf = (u) => (u.branch ? `${low(u.repo)}|${low(u.branch)}` : prRef(u.pr).startsWith("#") ? `${low(u.repo)}|${prRef(u.pr)}` : prRef(u.pr));

export class PrWatcher {
  constructor() {
    this.tasks = {};          // key -> one pull request a card is followed for (its file, or "<file>#…": slicetable.js prUnits)
    this.work = {};           // key -> { since, until }: when its agent was last working
    this.repos = {};          // folder -> { repo } or { error, at }
    this.ended = new Map();   // pull request (mergefacts.js prRef's key) -> when Merge… saw it merged or closed (soon())
    this.sending = new Set(); // keys with a message on its way
    this.me = null;           // your GitHub login: your own reviews while the agent works are its replies
    this.looked = 0;
    this.busy = false;
    this.loaded = false;
    this.state = { items: {} };
    this.store = new Store(STORE);
    this.restored = false;
  }

  save() { if (this.restored) this.store.write(this.state); }
  def(ws) { return (shared("workspaces.defs") ?? []).find((d) => d.id === ws && !d.error) ?? null; }

  // Every workspace's tasks that name a pull request or a branch, read again
  // (after the switcher's folder watch).
  async load() {
    if (!this.restored) {
      this.state = { items: {}, ...((await this.store.read()) ?? {}) };
      this.restored = true;
    }
    const defs = shared("workspaces.defs") ?? [];
    const tasks = {};
    const parentsWas = this.state.parents ?? {};
    const parents = {};
    const readDirs = new Set(); // the tasks folders read whole this pass
    const pending = [];
    for (const d of defs.filter((x) => !x.error)) {
      const dir = `${wsDir()}/${d.id}/tasks`;
      const columns = boardOf(d).columns;
      let names = [];
      try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); }
      catch { continue; } // what it remembers is kept below
      const all = []; // every card, for slice cards and their parent
      let whole = true; // a card caught half-written (no front matter): no parent moves this pass
      for (const n of names) {
        const file = `${dir}/${n}`;
        const text = await readTextFile(file);
        if (text === null) { whole = false; continue; }
        const { head } = split(text);
        // Half-written: blank, or front matter that doesn't close yet. A file with no front matter,
        // or one without status:, is a card in the first column, as the board draws it.
        if (!text.trim() || (/^---\r?\n/.test(text) && !/^---\r?\n[\s\S]*?\r?\n?---[ \t]*(?:\r?\n|$)/.test(text))) whole = false;
        const rows = sliceRows(text);
        all.push({ id: field(head, "id") || n.slice(0, -3), file, status: (field(head, "status") || "").toLowerCase(), parent: field(head, "parent"), spec: field(head, "spec"), slice: field(head, "slice"), rows, title: field(head, "title"), kind: field(head, "kind") });
        const pr = field(head, "pr"), branch = field(head, "branch");
        // One pull request a card is followed for, or (a spec card) one per (repo, branch) its rows name.
        // home: the folder a blank Repo cell stands for (slicetable.js rowRepo), as read(): its folder:, else the root.
        const home = field(head, "folder") || d.root || "";
        const units = prUnits({ file, pr, branch, folder: home, rows: rows?.length ? rows : null });
        if (!units.length) continue;
        const status = (field(head, "status") || "").toLowerCase();
        const id = field(head, "id") || n.slice(0, -3);
        for (const u of units) {
          const mine = rows?.length ? rows.filter((r) => u.slices.includes(r.slice)) : [];
          tasks[u.key] = {
            key: u.key, ws: d.id, file, id, status, last: status === columns[columns.length - 1], lastColumn: columns[columns.length - 1],
            folder: field(head, "folder"), home, worktree: field(head, "worktree"), terminal: field(head, "terminal"), tab: field(head, "tab"), pr: u.pr, branch: u.branch,
            // A spec card's: the row's repo (a folder's name), its rows, and what's still to write (a blank PR cell; the
            // card's pr: while one repo is named). name: the card's id, with the repo when the rows name several.
            spec: Boolean(rows?.length), specId: field(head, "spec"), repo: u.repo, multi: u.multi, main: u.main, rows: mine,
            fill: Boolean(rows?.length) && (mine.some((r) => !r.pr) || (u.main && !u.multi && !pr)),
            name: u.multi && u.repo ? `${id} (${u.repo})` : id,
            unit: rows?.length ? unitOf(u) : null,
          };
        }
      }
      // Every slice card of a card in the last column: the card moves to the finish column, once.
      // Only worked out here; tick() moves it (so nothing moves with Board off).
      if (!whole) continue;
      readDirs.add(dir);
      const { moves, state } = parentMoves(all, boardOf(d), parentsWas);
      Object.assign(parents, state);
      // A move is remembered only once it's made (moveParents): until then every load queues it again.
      for (const m of moves) {
        if (m.parent.file in parentsWas) parents[m.parent.file] = parentsWas[m.parent.file]; else delete parents[m.parent.file];
        pending.push({ ws: d.id, file: m.parent.file, id: m.parent.id, title: m.parent.title, kind: m.parent.kind, to: m.to, kids: m.kids, group: m.group, sig: state[m.parent.file], last: columns[columns.length - 1], columns });
      }
    }
    // What it remembers for a folder not read whole this pass (a workspace.jsonc that didn't parse,
    // a folder or card that couldn't be read) is kept; only a card that's gone is forgotten.
    for (const [f, v] of Object.entries(parentsWas)) {
      if (f in parents || readDirs.has(f.slice(0, f.lastIndexOf("/")))) continue;
      if (await exists(f)) parents[f] = v;
    }
    this.state.parents = parents;
    this.parentsDue = pending;
    this.tasks = tasks;
    // A spec card's unit whose key moved (its card's own changed: prUnits): what was remembered for it goes to its new
    // key, never read over by the unit that has its old one (which starts afresh).
    const units = {};
    for (const t of Object.values(tasks)) if (t.unit !== null && t.spec) (units[t.file] ??= []).push(t);
    for (const [file, list] of Object.entries(units)) {
      const moved = [];
      for (const [k, e] of Object.entries(this.state.items)) {
        if (k !== file && !k.startsWith(`${file}#`)) continue;
        if (!e?.unit || list.find((t) => t.key === k)?.unit === e.unit) continue;
        moved.push([e, this.work[k]]);
        delete this.state.items[k]; delete this.work[k];
      }
      for (const [e, w] of moved) {
        const to = list.find((t) => t.unit === e.unit);
        if (!to || this.state.items[to.key]) continue;
        this.state.items[to.key] = e;
        if (w) this.work[to.key] = w;
      }
    }
    // A card whose pr: or branch: line was changed is looked at again now.
    for (const t of Object.values(tasks)) {
      const e = this.state.items[t.key];
      if (e && e.want !== undefined && e.want !== `${t.pr ?? ""}|${t.branch ?? ""}`) e.tried = 0;
    }
    // A task that's gone, or whose workspace is, is forgotten. One whose
    // workspace.jsonc is broken for now is kept.
    const there = new Set(defs.map((d) => d.id));
    for (const [file, e] of Object.entries(this.state.items)) {
      if (!tasks[file] && (!there.has(e.ws) || this.def(e.ws))) { delete this.state.items[file]; delete this.work[file]; }
    }
    this.loaded = true;
    this.save();
    this.publish();
  }

  // Who is told about one: a spec card's row agent (rowAgent) while it's live, else the card's.
  agentFor(t, ag, tm) {
    return (t.spec ? rowAgent(t.rows, ag, tm, t.lastColumn, terminalFits) : null) ?? agentOf(t, ag);
  }

  // What ws-board draws: each card's one status (a spec card's: one per pull request, with its repo's name
  // when its rows name several).
  publish() {
    const now = Date.now();
    const out = {};
    const ag = agents(), tm = terminals();
    for (const t of Object.values(this.tasks)) {
      const e = this.state.items[t.key];
      // Whose it is, for the bell: a live row agent's terminal and tab, else the card's.
      const row = t.spec ? rowAgent(t.rows, ag, tm, t.lastColumn, terminalFits) : null;
      const who = { ws: t.ws, taskId: t.id, terminal: row?.address ?? t.terminal ?? null, tab: row ? row.tab ?? null : t.tab ?? null, ...(t.multi && t.repo ? { repo: t.repo } : {}) };
      if (!e?.f) {
        // Never read: the board shows "?" with the reason, for a card that names its pull request.
        if (t.pr && e?.err) out[t.key] = { number: null, url: null, label: "", tone: "dim", tip: e.err, unread: true, ...who, waking: false };
        continue;
      }
      const stale = staleOf(e, now);
      // waking: news is waiting to be sent to the card's agent (deliver()), so the bell holds off.
      out[t.key] = { ...chip(e.f, stale), folder: e.folder ?? null, ...who, waking: Boolean(e.queue?.length) };
    }
    if (JSON.stringify(out) !== JSON.stringify(shared("workspaces.prs") ?? null)) setShared("workspaces.prs", out);
    // When this one wrote the list (putawayfacts.js listTimes), as automations.js publish().
    const wrote = JSON.stringify(out);
    if (this.loaded && wrote !== this.wrote) { this.wrote = wrote; setShared(LIST_AT.prs, nextListTime(shared(LIST_AT.prs))); }
  }

  // Every 500ms, from the switcher's timer.
  tick(cx) {
    if (!this.loaded) return;
    const now = Date.now();
    const ag = agents(), tm = terminals();
    for (const t of Object.values(this.tasks)) {
      if (this.agentFor(t, ag, tm)?.status !== "working") continue;
      const w = (this.work[t.key] ??= { since: now, until: now });
      if (now - w.until > WORK_GAP) w.since = now;
      w.until = now;
    }
    this.deliver(cx, now, ag, tm);
    if (this.parentsDue?.length && !this.movingParents) this.moveParents(cx);
    if (!this.busy && now - this.looked >= 5000) { this.looked = now; this.look(cx, now); }
  }

  // The parent cards load() found with every slice done: each is read again and moved only when it's
  // still before the column it goes to, so two loads, or a card you moved meanwhile, don't move it
  // twice. A move that couldn't be written is forgotten, so the next load tries again.
  moveParents(cx) {
    const due = this.parentsDue;
    this.parentsDue = [];
    this.movingParents = true;
    cx.spawn(async () => {
      try {
        for (const m of due) {
          const text = await readTextFile(m.file);
          if (text === null) { delete this.state.parents?.[m.file]; continue; }
          const st = (field(split(text).head, "status") || "").toLowerCase();
          const at = m.columns.indexOf(st);
          const settle = () => { (this.state.parents ??= {})[m.file] = m.sig; };
          if (at >= 0 && at >= m.columns.indexOf(m.to)) { settle(); continue; }
          if (!(await this.update({ file: m.file }, { status: m.to }))) { delete this.state.parents?.[m.file]; continue; }
          settle();
          // A GROUP card (kind: group, its id a file name) by its title; a numbered parent by its id, as before.
          const name = low(m.kind) === "group" && String(m.title ?? "").trim() ? `“${String(m.title).trim()}”` : m.id;
          notify({ title: `${name}: every ${m.group ? "card" : "slice"} done`, body: `All ${m.kids} ${m.group ? "cards under it" : "slice cards"} are in ${label(m.last)}, so it moved to ${label(m.to)}. Close it when you've looked.`, level: "success", ...cardAt({ ws: m.ws, id: m.id }) });
        }
        this.save();
      } finally { this.movingParents = false; }
    });
  }

  // A pull request the Merge dialog or the switcher just saw merged or closed (mergerun.js; the background runner gets it
  // as a file): its cards are read now, not up to a minute later, and again every 10 s for a minute while gh fails or
  // GitHub still says open. key: mergefacts.js prRef's.
  soon(key) {
    if (typeof key !== "string" || !key) return;
    this.ended.set(key, Date.now());
    this.looked = 0;
  }
  // Whether this one waits for such a read.
  wantsSoon(t, now) {
    const e = this.state.items[t.key];
    if (!this.ended.size || (e?.f && e.f.state !== "open")) return false;
    const at = this.ended.get(pullRef(e?.f?.url ?? t.pr)?.key);
    if (at === undefined || Math.abs(now - at) >= SOON_FOR) return false;
    return (e?.tried ?? 0) < at || Math.abs(now - e.tried) >= SOON;
  }

  due(t, now) {
    const e = this.state.items[t.key];
    if (!e || this.wantsSoon(t, now)) return true;
    // Merged: nothing more, except on a spec card's branch whose rows aren't all closed yet (a row still being built
    // there may get a pull request of its own), looked at again slowly (read()).
    if (e.f?.state === "merged") return Boolean(this.reopens(t)) && !t.last && now - (e.tried ?? 0) >= SLOW;
    // A card in the last column: nothing more to learn once its pull request isn't open.
    if (t.last && e.f?.state !== "open") return false;
    return now - (e.tried ?? 0) >= (e.err ? RETRY : e.f?.state === "open" ? OPEN : SLOW);
  }

  look(cx, now) {
    for (const [key, at] of this.ended) if (Math.abs(now - at) >= SOON_FOR) this.ended.delete(key);
    // The ones Merge… just saw end first: each read can take a while.
    const list = Object.values(this.tasks).filter((t) => this.due(t, now)).sort((a, b) => Number(this.wantsSoon(b, now)) - Number(this.wantsSoon(a, now)));
    if (!list.length) { this.publish(); return; } // a status may have gone stale meanwhile
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        if (this.me === null) {
          const r = await exec("gh", ["api", "user", "--jq", ".login"], { timeout: 30000 }).catch(() => null);
          this.me = r?.code === 0 ? r.stdout.trim() : "";
        }
        for (const t of list) {
          try { await this.read(t); }
          catch (x) { const e = this.state.items[t.key]; if (e) e.err = message(x); }
        }
        this.save();
        this.publish();
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  // The GitHub repo a task's folder (its worktree, when it has one) pushes to; a spec card's row's: the
  // workspace folder of that name (its folders, else its root's subfolders, as the board's build plan finds it).
  async repoOf(t) {
    const def = this.def(t.ws);
    let folder = null;
    if (t.repo) {
      if (!def) return { error: "Its workspace is gone." };
      const folders = def.folders?.length ? def.folders : (def.children ?? []).map((c) => `${def.root}/${c}`);
      folder = folders.find((f) => baseOf(f).toLowerCase() === String(t.repo).toLowerCase())
        // A blank Repo cell is the card's folder:, else the root (slicetable.js rowRepo), wherever that is.
        ?? (low(baseOf(folderPath(def, t.folder))) === low(t.repo) ? folderPath(def, t.folder) : null);
      if (!folder) return { error: `${clean(t.repo)} isn't one of ${def.name ?? t.ws}'s folders.` };
    }
    if (!folder) folder = t.worktree ? expand(t.worktree) : null;
    if (!folder || !(await exists(folder))) folder = def && !t.repo ? folderPath(def, t.folder) : folder;
    if (!folder) return { error: "Its workspace is gone." };
    const hit = this.repos[folder];
    if (hit && (hit.repo || Date.now() - hit.at < SLOW)) return hit;
    const r = await exec("git", ["-C", folder, "remote", "get-url", "origin"]).catch(() => null);
    const repo = repoOfRemote(r?.stdout);
    return (this.repos[folder] = repo ? { repo, folder } : { error: `${tilde(folder)} has no GitHub remote called origin.`, at: Date.now() });
  }

  // What the card's Done rule holds it to: { mode, ids }. "rows": nothing to hold it to beyond its rows (Specs is off for the
  // workspace, by its own block or the master switch, or the card has a Slices table but no spec: line): the card finishes
  // when every row is in the last column, the rule the watch had before spec sync, and no spec sync is offered (it refuses
  // while Specs is off, and a card with no spec has none to sync). "spec": Specs is on and the spec named by the card's
  // spec: line ("<home>/<slug>") was read, from its file in the workspace's specs folder when the home is the workspace, else
  // docs/specs in the workspace folder of that name (its main checkout), by herdr-ws-spec's own rules (specfacts.js
  // readBlock, parseSpec): ids are its slice ids, and every one needs a row in the last column. "unread": Specs is on and the
  // spec can't be read (or workspace.jsonc can't), so the card stays where it is. "badhome": the spec: line names a home
  // that is neither the workspace nor one of its folders (or isn't an id at all); the card stays and no spec sync is offered.
  async specSliceIds(t) {
    const unread = { mode: "unread", ids: null };
    const def = this.def(t.ws);
    const spec = String(t.specId ?? "").trim();
    if (!def) return unread;
    if (!spec) return { mode: "rows", ids: null };
    const wsPath = def.dir ?? `${wsDir()}/${def.id}`;
    const cfg = await readTextFile(`${wsPath}/workspace.jsonc`);
    if (cfg === null) return unread;
    let block;
    try { block = readBlock(parseJsonc(cfg), { id: def.id, wsDir: wsPath, root: def.root, home: home() }); } catch { return unread; }
    const settings = await readTextFile(`${home()}/.herdr/settings.jsonc`);
    if (!block.on || !masterOn(settings)) return { mode: "rows", ids: null };
    const at = spec.indexOf("/");
    const homeId = at > 0 ? spec.slice(0, at) : "", slug = at > 0 ? spec.slice(at + 1) : "";
    // A spec: line naming no home this workspace has (not the workspace, not one of its folders): spec sync can't find it
    // either, so the toast says so instead of offering it; the card stays.
    const badhome = { mode: "badhome", ids: null };
    if (!homeId || !SAFE_ID.test(slug) || !SAFE_ID.test(homeId)) return badhome;
    let dir = null;
    if (low(homeId) === low(def.id)) dir = block.specsDir;
    else {
      const folders = def.folders?.length ? def.folders : (def.children ?? []).map((c) => `${def.root}/${c}`);
      // A workspace that lists no folders is its root's repo to herdr-ws-spec (reposOf), so the root counts here too.
      const repo = folders.find((x) => low(baseOf(x)) === low(homeId))
        ?? (!def.folders?.length && def.root && low(baseOf(def.root)) === low(homeId) ? def.root : null);
      if (!repo) return badhome;
      dir = `${repo}/${REPO_SPECS}`;
    }
    const text = dir ? await readTextFile(`${dir}/${slug}/${SPEC_FILE}`) : null;
    if (text === null) return unread;
    const sp = parseSpec(text);
    return sp.error || !sp.slices.length ? unread : { mode: "spec", ids: sp.slices.map((x) => x.id) };
  }

  // What spec sync's rule needs to judge a merge's rows (slicetable.js syncRow): every pull request on its branch
  // (undefined when gh couldn't say: rows found by the branch are held back then), and, in the row's repo folder, the
  // commits after each merged head (herdr-ws-spec's commitsAfter, the same steps: change both).
  async branchFacts(t, f, merged) {
    const out = { onBranch: undefined, local: {} };
    const r = await this.repoOf(t);
    const repo = parsePr(f.url)?.repo ?? r.repo;
    if (!repo || !f.branch || f.branch.startsWith("-")) return out;
    const res = await exec("gh", ["pr", "list", "--repo", repo, "--head", f.branch, "--state", "all", "--limit", "50", "--json", BRANCH_FIELDS], { timeout: 60000 }).catch(() => null);
    if (res?.code === 0) { try { out.onBranch = JSON.parse(res.stdout).map(branchPr); } catch {} }
    if (out.onBranch && !out.onBranch.some((p) => p.number === merged.number)) out.onBranch.push(merged);
    if (!r.folder) return out;
    for (const p of (out.onBranch ?? [merged]).filter((x) => x.state === "merged" && x.head)) out.local[p.head] = await this.commitsAfter(r.folder, f.branch, p.head);
    return out;
  }

  // Commits after a merged head on its branch, locally and as origin/<branch>: { gone, missing, after }.
  async commitsAfter(folder, branch, head) {
    const ok = async (args) => { const r = await exec("git", ["-C", folder, ...args], { timeout: 15000 }).catch(() => null); return r?.code === 0 ? String(r.stdout ?? "").trim() : null; };
    const refs = [];
    for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) if ((await ok(["rev-parse", "--verify", "-q", `${ref}^{commit}`])) !== null) refs.push(ref);
    if (!refs.length) return { gone: true, missing: false, after: 0 };
    if ((await ok(["cat-file", "-e", `${head}^{commit}`])) === null) return { gone: false, missing: true, after: 0 };
    let after = 0;
    for (const ref of refs) after = Math.max(after, Number(await ok(["rev-list", "--count", `${head}..${ref}`])) || 0);
    return { gone: false, missing: false, after };
  }

  // A spec card's unit on a branch whose rows aren't all in the last column: a merged pull request there may be
  // followed by another on the same branch.
  reopens(t) {
    return t.spec && t.branch && (t.rows ?? []).some((r) => low(r.status) !== t.lastColumn);
  }

  // One look at a task's pull request: by its `pr:`, else the newest one of its branch. A spec card's unit whose pull
  // request merged with rows still open (reopens) looks its branch up again; a newer pull request found there is
  // followed from then on (e.follow: the newest the unit has seen on its branch; never a lower number than that again,
  // though the rows' first PR cell may still name the first one).
  async read(t) {
    const now = Date.now();
    const e = (this.state.items[t.key] ??= { ws: t.ws, queue: [] });
    e.tried = now;
    e.want = `${t.pr ?? ""}|${t.branch ?? ""}`;
    if (t.unit) e.unit = t.unit;
    const was = e.f ?? null;
    const relook = was?.state === "merged" && this.reopens(t);
    const follow = t.spec && t.branch && e.follow && (parsePr(e.follow)?.number ?? 0) > (parsePr(t.pr)?.number ?? 0);
    const want = relook ? null : parsePr(follow ? e.follow : t.pr);
    let repo = want?.repo ?? null;
    // Its folder (a checkout of its repo), kept with the facts for Hand to agent (prhands.js makes a worktree from it).
    const where = await this.repoOf(t).catch((x) => ({ error: message(x) }));
    if (!repo) {
      if (where.error) { e.err = where.error; return; }
      repo = where.repo;
    }
    const folder = where.folder && String(where.repo ?? "").toLowerCase() === String(repo).toLowerCase() ? where.folder : null;
    const what = want ? String(want.number) : t.branch;
    if (!what || what.startsWith("-")) { e.err = t.pr ? `Its pr: line isn't a GitHub pull request: ${clean(t.pr)}` : "It has no branch."; return; }
    let r;
    try { r = await exec("gh", ["pr", "view", "--repo", repo, "--json", FIELDS, "--", what], { timeout: 60000 }); }
    catch (x) { r = { code: 1, stdout: "", stderr: /start|not found|ENOENT/i.test(message(x)) ? "gh isn't installed" : message(x) }; }
    if (r.code !== 0) {
      const why = String(r.stderr || r.stdout || "no answer").trim().split("\n")[0];
      // A branch nobody opened a pull request for yet: not an error, looked at again later. at stays: what's still
      // known of one (e.f) wasn't read now.
      if (!want && /no pull requests found/i.test(why)) { e.err = null; return; }
      e.err = `Couldn't read ${repo} with gh: ${clean(why, 160)}`;
      return;
    }
    let raw = null;
    try { raw = JSON.parse(r.stdout); } catch {}
    if (!raw?.number) { e.err = `gh's answer for ${repo} couldn't be read.`; return; }
    const f = facts(raw);
    // The branch looked up again after a merge: only a newer pull request is news (gh may answer the merged one).
    if (relook) {
      if (!(Number(f.number) > Number(was.number))) { e.err = null; if (f.url === was.url) e.at = now; return; }
      e.follow = f.url;
    }
    const w = this.work[t.key];
    const out = step(e.s ?? null, f, { now, me: this.me, workSince: w?.since, lastWorking: w?.until });
    Object.assign(e, { repo, folder, s: out.s, f, at: now, err: null });
    if (out.wakes.length) e.queue = mergeWakes(e.queue ?? [], out.wakes);
    // Found by its branch: the card keeps the link from now on (a spec card in its rows too, learnt()).
    if (!want || t.fill) { t.pr = f.url; await this.learnt(t, f); }
    for (const n of out.notes) await this.note(n, t, f);
  }

  // A link found: a card's pr:. A spec card's goes into the blank PR cells of that pull request's rows (slicetable.js
  // withPrCells), and into pr: (with branch: when it has none) for the card's main one while its rows name one repo.
  async learnt(t, f) {
    if (!t.spec) return this.update(t, { pr: f.url });
    // A merged one's link goes into its rows when the merge closes them (note(), rowsMergedSync): a row still being built
    // on that branch may get its own pull request, and a row linked to the merge would no longer be held back by it.
    const ok = await this.update(t, {}, (text) => {
      let next = f.state === "merged" ? text : withPrCells(text, { repo: t.repo, branch: t.branch, pr: f.url, home: t.home }, f.url).text;
      if (t.main && !t.multi) {
        const head = split(next).head, set = {};
        if (!field(head, "pr")) set.pr = f.url;
        if (!field(head, "branch") && t.branch) set.branch = t.branch;
        if (Object.keys(set).length) next = withFields(next, set);
      }
      return next;
    });
    if (ok) t.fill = false;
    return ok;
  }

  // For the person: opened (its card moves out of the columns before the start
  // one; a spec card's column is its rows', so it stays), ready to merge, merged (its card moves), closed.
  async note(kind, t, f) {
    if (kind === "opened") {
      const def = this.def(t.ws);
      const to = def && !t.spec ? openColumn(boardOf(def), t.status, f.draft) : null;
      if (!to) return;
      const from = t.status;
      t.status = to;
      await this.update(t, { status: to });
      notify({
        title: `${t.id}: pull request open`, level: "info", ...cardAt(t),
        body: `${f.draft ? "Draft pull request" : "Pull request"} #${f.number} is open, so its card moved from ${label(from)} to ${label(to)}.`,
      });
      return;
    }
    if (kind === "ready") {
      const c = f.checks;
      notify({
        title: `${t.name ?? t.id} is ready to merge`, level: "success", ...cardAt(t),
        body: `Pull request #${f.number}: ${c.total ? `${c.passed} ${c.passed === 1 ? "check" : "checks"} passed` : "no checks"}${f.decision === "APPROVED" ? ", approved" : ""}, no conflicts.`,
      });
      return;
    }
    if (kind === "closed") {
      notify({ title: `${t.name ?? t.id}: pull request closed`, body: `#${f.number} was closed without merging. Its card stays where it is.`, level: "warning", ...cardAt(t) });
      return;
    }
    const def = this.def(t.ws);
    if (!def) return;
    const b = boardOf(def), columns = b.columns, done = columns[columns.length - 1];
    if (t.status === done) {
      // A spec card already in Done: nothing moves, but the merged link still goes into its finished rows' blank PR cells
      // (withPrCells: rows in the finish column or later only), as learnt() did before the merge closed rows itself.
      if (t.spec) await this.update(t, {}, (text) => withPrCells(text, { repo: t.repo, branch: t.branch, pr: f.url, home: t.home }, f.url, b).text);
      return;
    }
    // A spec card (its slices rows of its ## Slices table): the merge closes the pull request's rows (its PR cell, or
    // its head branch in its repo) by spec sync's rule, wherever they are (Review, Doing, Backlog), unless held back;
    // the card moves only once every row is closed (slicetable.js rowsMergedSync, read again at the write). The toast
    // names the slices it moved and the ones it held back (prfacts.js mergedToast).
    const old = await readTextFile(t.file);
    if (old !== null && sliceRows(old)?.length) {
      const merged = branchPr(f);
      const bf = await this.branchFacts(t, f, merged);
      if (!merged.mergedAt) merged.mergedAt = bf.onBranch?.find((p) => p.number === merged.number)?.mergedAt ?? null;
      // With Specs on, the card finishes only when every slice of the spec has a row in the last column (cardAfter's rule),
      // so the spec's slice ids are read from its file, and the card stays where it is when they can't be. With Specs off,
      // or no spec: line, it finishes with every row in the last column (specSliceIds).
      const hold = await this.specSliceIds(t);
      let closes = false, moved = [], held = [];
      const ok = await this.update(t, {}, (text) => {
        const m = rowsMergedSync(text, { branch: f.branch, repo: t.repo, pr: f.url, home: t.home }, merged, bf, b, hold.ids, hold.mode === "rows");
        closes = m.rows && m.allDone; moved = m.moved; held = m.held;
        return closes ? withFields(m.text, { status: done }) : m.text;
      });
      if (!ok) return;
      if (closes) { t.status = done; t.last = true; }
      notify({ ...mergedToast({ name: t.name ?? t.id, number: f.number, moved, held, closes, done: label(done), spec: t.specId, unread: hold.mode === "unread", noSync: hold.mode === "rows", badSpec: hold.mode === "badhome" }), level: "success", ...cardAt(t) });
      return;
    }
    t.status = done;
    t.last = true;
    await this.update(t, { status: done });
    notify({ title: `${t.id} merged`, body: `Pull request #${f.number} merged, so its card moved to ${label(done)}.`, level: "success", ...cardAt(t) });
  }

  // edit: the text once fields are set, changed again (a spec card's rows on a merge), decided over the text just read.
  async update(t, fields, edit = null) {
    for (let i = 0; i < 3; i++) {
      const old = await readTextFile(t.file);
      if (old === null) return false;
      const set = Object.keys(fields).length ? withFields(old, fields) : old;
      const next = edit ? edit(set) : set;
      if (next === old) return true;
      try { await writeTextFile(t.file, next, old); return true; } catch {} // changed under us: read it again
    }
    return false;
  }

  // What waits for a card's agent goes in once the agent is free: never into a
  // turn that's running or a question it's asking. With no agent left, you're told.
  deliver(cx, now, ag, tm) {
    for (const t of Object.values(this.tasks)) {
      const e = this.state.items[t.key];
      if (!e?.queue?.length || !e.f || this.sending.has(t.key)) continue;
      const wakes = stillTrue(e.queue, e.f);
      if (!wakes.length) { e.queue = []; this.save(); continue; }
      const a = this.agentFor(t, ag, tm);
      if (a && (a.status === "working" || a.status === "blocked")) continue;
      const said = wakeLines(wakes, e.f).join(". ");
      if (!a) {
        e.queue = [];
        this.save();
        notify({
          title: `${t.name ?? t.id}: pull request #${e.f.number} needs someone`, level: "warning", ...cardAt(t),
          body: `${said}. ${t.terminal ? "Its agent has ended" : "The card has no agent"}, so nobody was told.`,
        });
        continue;
      }
      if (now - (e.sent ?? 0) < RESEND) continue;
      e.sent = now;
      this.sending.add(t.key);
      const text = wakeText({ ...t, id: t.name ?? t.id }, e.repo, e.f, wakes);
      cx.spawn(async () => {
        try {
          // hc waits for a draft you're typing there, and refuses (nothing typed) if the
          // agent turned out to be asking something; then it's tried again.
          const r = await hc(["send", a.address, text]);
          if (r.code === 0) {
            e.queue = [];
            notify({
              title: `${t.name ?? t.id}: told ${a.program?.name ?? "its agent"} about pull request #${e.f.number}`, body: `${said}.`, level: "info",
              action: { name: "agent.focus", args: { terminal: a.address } },
            });
          }
        } catch {} finally {
          this.sending.delete(t.key);
          this.save();
        }
      });
    }
  }
}
