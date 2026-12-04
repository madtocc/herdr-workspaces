// Pull requests on board cards. A task with a `pr:` line (a GitHub URL, or a
// number in its folder's repo) or a `branch:` (what a card's Worktree sets) is
// followed on GitHub with `gh pr view`, your gh login:
//
//   - its card shows one status (Checks failing, Changes requested, Conflicts,
//     Checks running, Ready to merge, Merged, …): shared "workspaces.prs",
//     { <task file>: { number, url, label, tone, tip, ws, taskId, terminal, tab, waking } }, drawn by
//     ws-board (and the bell lists a failing one nobody works on: notif.js);
//   - the card's agent is sent a message (`hc send`) when a check fails, when it
//     conflicts with its base, or when reviews arrive, once it's free;
//   - you get a toast when it's ready to merge, was closed, or needs someone and
//     the card has no agent left; a click on it opens the card on its board
//     ("ws-switcher.show/board/<workspace>/<card>"), and the bell keeps it (notif.js);
//   - a card still in a column before the board's start one when its pull request
//     opens moves to the finish column (the start one for a draft), once;
//   - a merged one moves its card to the board's last column.
//
// prfacts.js has the rules. Like the automations runner, this is ticked every 500ms
// by the background runner when it's on, else by the switcher's sidebar copy. What it
// remembers (what each card's agent was already told) is in ~/.herdr/runner/prs.json.

import { agents, shared, setShared, readTextFile, writeTextFile, hc, notify } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { wsDir, tilde, message, exists, expand, boardOf, split, field, withFields, folderPath, Store } from "./automations.js";
import { FIELDS, clean, parsePr, repoOfRemote, facts, chip, step, openColumn, mergeWakes, stillTrue, wakeText, wakeLines } from "./prfacts.js";
import { parentMoves } from "./parentfacts.js";
// A spec card's Slices table: a merge closes the rows on its branch, and the card once every row is closed
// (slicetable.js rowsMerged); parentMoves leaves a spec card alone (its rows are its slices).
import { sliceRows, rowsMerged } from "./slicetable.js";

const OPEN = 60e3;    // how often an open pull request is read
const SLOW = 300e3;   // … a closed one, or a branch that has none yet
const RETRY = 120e3;  // … after gh couldn't read it
const STALE = 600e3;  // a status this old isn't shown: it may no longer be true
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

export class PrWatcher {
  constructor() {
    this.tasks = {};          // task file -> the task, for those with pr: or branch:
    this.work = {};           // task file -> { since, until }: when its agent was last working
    this.repos = {};          // folder -> { repo } or { error, at }
    this.sending = new Set(); // task files with a message on its way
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
        all.push({ id: field(head, "id") || n.slice(0, -3), file, status: (field(head, "status") || "").toLowerCase(), parent: field(head, "parent"), spec: field(head, "spec"), slice: field(head, "slice"), rows: sliceRows(text) });
        const pr = field(head, "pr"), branch = field(head, "branch");
        if (!pr && !branch) continue;
        const status = (field(head, "status") || "").toLowerCase();
        tasks[file] = {
          ws: d.id, file, id: field(head, "id") || n.slice(0, -3), status, last: status === columns[columns.length - 1],
          folder: field(head, "folder"), worktree: field(head, "worktree"), terminal: field(head, "terminal"), tab: field(head, "tab"), pr, branch,
        };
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
        pending.push({ ws: d.id, file: m.parent.file, id: m.parent.id, to: m.to, kids: m.kids, group: m.group, sig: state[m.parent.file], last: columns[columns.length - 1], columns });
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
    // A card whose pr: or branch: line was changed is looked at again now.
    for (const t of Object.values(tasks)) {
      const e = this.state.items[t.file];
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

  // What ws-board draws: each card's one status.
  publish() {
    const now = Date.now();
    const out = {};
    for (const t of Object.values(this.tasks)) {
      const e = this.state.items[t.file];
      if (!e?.f) {
        // Never read: the board shows "?" with the reason, for a card that names its pull request.
        if (t.pr && e?.err) out[t.file] = { number: null, url: null, label: "", tone: "dim", tip: e.err, unread: true, ws: t.ws, taskId: t.id, terminal: t.terminal ?? null, tab: t.tab ?? null, waking: false };
        continue;
      }
      const stale = e.err && now - (e.at ?? 0) > STALE ? e.err : null;
      // waking: news is waiting to be sent to the card's agent (deliver()), so the bell holds off.
      out[t.file] = { ...chip(e.f, stale), ws: t.ws, taskId: t.id, terminal: t.terminal ?? null, tab: t.tab ?? null, waking: Boolean(e.queue?.length) };
    }
    if (JSON.stringify(out) !== JSON.stringify(shared("workspaces.prs") ?? null)) setShared("workspaces.prs", out);
  }

  // Every 500ms, from the switcher's timer.
  tick(cx) {
    if (!this.loaded) return;
    const now = Date.now();
    const ag = agents();
    for (const t of Object.values(this.tasks)) {
      if (agentOf(t, ag)?.status !== "working") continue;
      const w = (this.work[t.file] ??= { since: now, until: now });
      if (now - w.until > WORK_GAP) w.since = now;
      w.until = now;
    }
    this.deliver(cx, now, ag);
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
          notify({ title: `${m.id}: every ${m.group ? "card" : "slice"} done`, body: `All ${m.kids} ${m.group ? "cards under it" : "slice cards"} are in ${label(m.last)}, so it moved to ${label(m.to)}. Close it when you've looked.`, level: "success", ...cardAt({ ws: m.ws, id: m.id }) });
        }
        this.save();
      } finally { this.movingParents = false; }
    });
  }

  due(t, now) {
    const e = this.state.items[t.file];
    if (!e) return true;
    if (e.f?.state === "merged") return false;
    // A card in the last column: nothing more to learn once its pull request isn't open.
    if (t.last && e.f?.state !== "open") return false;
    return now - (e.tried ?? 0) >= (e.err ? RETRY : e.f?.state === "open" ? OPEN : SLOW);
  }

  look(cx, now) {
    const list = Object.values(this.tasks).filter((t) => this.due(t, now));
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
          catch (x) { const e = this.state.items[t.file]; if (e) e.err = message(x); }
        }
        this.save();
        this.publish();
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  // The GitHub repo a task's folder (its worktree, when it has one) pushes to.
  async repoOf(t) {
    const def = this.def(t.ws);
    let folder = t.worktree ? expand(t.worktree) : null;
    if (!folder || !(await exists(folder))) folder = def ? folderPath(def, t.folder) : null;
    if (!folder) return { error: "Its workspace is gone." };
    const hit = this.repos[folder];
    if (hit && (hit.repo || Date.now() - hit.at < SLOW)) return hit;
    const r = await exec("git", ["-C", folder, "remote", "get-url", "origin"]).catch(() => null);
    const repo = repoOfRemote(r?.stdout);
    return (this.repos[folder] = repo ? { repo } : { error: `${tilde(folder)} has no GitHub remote called origin.`, at: Date.now() });
  }

  // One look at a task's pull request: by its `pr:`, else the newest one of its branch.
  async read(t) {
    const now = Date.now();
    const e = (this.state.items[t.file] ??= { ws: t.ws, queue: [] });
    e.tried = now;
    e.want = `${t.pr ?? ""}|${t.branch ?? ""}`;
    const want = parsePr(t.pr);
    let repo = want?.repo ?? null;
    if (!repo) {
      const r = await this.repoOf(t);
      if (r.error) { e.err = r.error; return; }
      repo = r.repo;
    }
    const what = want ? String(want.number) : t.branch;
    if (!what || what.startsWith("-")) { e.err = t.pr ? `Its pr: line isn't a GitHub pull request: ${clean(t.pr)}` : "It has no branch."; return; }
    let r;
    try { r = await exec("gh", ["pr", "view", "--repo", repo, "--json", FIELDS, "--", what], { timeout: 60000 }); }
    catch (x) { r = { code: 1, stdout: "", stderr: /start|not found|ENOENT/i.test(message(x)) ? "gh isn't installed" : message(x) }; }
    if (r.code !== 0) {
      const why = String(r.stderr || r.stdout || "no answer").trim().split("\n")[0];
      // A branch nobody opened a pull request for yet: not an error, looked at again later.
      if (!want && /no pull requests found/i.test(why)) { e.err = null; e.at = now; return; }
      e.err = `Couldn't read ${repo} with gh: ${clean(why, 160)}`;
      return;
    }
    let raw = null;
    try { raw = JSON.parse(r.stdout); } catch {}
    if (!raw?.number) { e.err = `gh's answer for ${repo} couldn't be read.`; return; }
    const f = facts(raw);
    const w = this.work[t.file];
    const out = step(e.s ?? null, f, { now, me: this.me, workSince: w?.since, lastWorking: w?.until });
    Object.assign(e, { repo, s: out.s, f, at: now, err: null });
    if (out.wakes.length) e.queue = mergeWakes(e.queue ?? [], out.wakes);
    // Found by its branch: the card keeps the link from now on.
    if (!want) { t.pr = f.url; await this.update(t, { pr: f.url }); }
    for (const n of out.notes) await this.note(n, t, f);
  }

  // For the person: opened (its card moves out of the columns before the start
  // one), ready to merge, merged (its card moves), closed.
  async note(kind, t, f) {
    if (kind === "opened") {
      const def = this.def(t.ws);
      const to = def ? openColumn(boardOf(def), t.status, f.draft) : null;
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
        title: `${t.id} is ready to merge`, level: "success", ...cardAt(t),
        body: `Pull request #${f.number}: ${c.total ? `${c.passed} ${c.passed === 1 ? "check" : "checks"} passed` : "no checks"}${f.decision === "APPROVED" ? ", approved" : ""}, no conflicts.`,
      });
      return;
    }
    if (kind === "closed") {
      notify({ title: `${t.id}: pull request closed`, body: `#${f.number} was closed without merging. Its card stays where it is.`, level: "warning", ...cardAt(t) });
      return;
    }
    const def = this.def(t.ws);
    if (!def) return;
    const b = boardOf(def), columns = b.columns, done = columns[columns.length - 1];
    if (t.status === done) return;
    // A spec card (its slices rows of its ## Slices table): the merge closes the rows on its head branch that are in
    // the finish column or later, and the card only once every row is closed; a slice still being built, or never
    // started, keeps the card where it is (slicetable.js rowsMerged, read again at the write).
    const old = await readTextFile(t.file);
    if (old !== null && sliceRows(old)?.length) {
      let closes = false, wrote = [];
      const ok = await this.update(t, {}, (text) => {
        const m = rowsMerged(text, { branch: f.branch }, b);
        closes = m.rows && m.allDone; wrote = m.wrote;
        return closes ? withFields(m.text, { status: done }) : m.text;
      });
      if (!ok) return;
      if (closes) { t.status = done; t.last = true; }
      notify({ title: `${t.id}: pull request merged`, level: "success", ...cardAt(t),
        body: closes ? `Pull request #${f.number} merged and every slice is done, so its card moved to ${label(done)}.`
          : `Pull request #${f.number} merged${wrote.length ? `: ${wrote.join(", ")} moved to ${label(done)}` : ""}. Its card stays: some slices aren't done yet.` });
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
  deliver(cx, now, ag) {
    for (const t of Object.values(this.tasks)) {
      const e = this.state.items[t.file];
      if (!e?.queue?.length || !e.f || this.sending.has(t.file)) continue;
      const wakes = stillTrue(e.queue, e.f);
      if (!wakes.length) { e.queue = []; this.save(); continue; }
      const a = agentOf(t, ag);
      if (a && (a.status === "working" || a.status === "blocked")) continue;
      const said = wakeLines(wakes, e.f).join(". ");
      if (!a) {
        e.queue = [];
        this.save();
        notify({
          title: `${t.id}: pull request #${e.f.number} needs someone`, level: "warning", ...cardAt(t),
          body: `${said}. ${t.terminal ? "Its agent has ended" : "The card has no agent"}, so nobody was told.`,
        });
        continue;
      }
      if (now - (e.sent ?? 0) < RESEND) continue;
      e.sent = now;
      this.sending.add(t.file);
      const text = wakeText(t, e.repo, e.f, wakes);
      cx.spawn(async () => {
        try {
          // hc waits for a draft you're typing there, and refuses (nothing typed) if the
          // agent turned out to be asking something; then it's tried again.
          const r = await hc(["send", a.address, text]);
          if (r.code === 0) {
            e.queue = [];
            notify({
              title: `${t.id}: told ${a.program?.name ?? "its agent"} about pull request #${e.f.number}`, body: `${said}.`, level: "info",
              action: { name: "agent.focus", args: { terminal: a.address } },
            });
          }
        } catch {} finally {
          this.sending.delete(t.file);
          this.save();
        }
      });
    }
  }
}
