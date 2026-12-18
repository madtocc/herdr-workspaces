// Workspace windows (macOS): a workspace opened in a Herdr window of its own, kept by the switcher's
// sidebar copy (main.js). windowfacts.js has the rules and the files; bin/herdr-ws-window.sh opens and
// raises the windows, one at a time.
//
// - Right-click a workspace in the switcher, Open in New Window: a window opens on it, with its own app
//   home (~/.herdr/windows/<name>) and the same herdr-core session, so its spaces, terminals and agents
//   are the ones this window has. Choosing that workspace again, in any window, brings its window
//   forward (restored if minimized) and leaves the asking window as it was. Bring Window to Front in
//   its right-click does the same.
// - Each window says what it shows in a record (windowfacts.js), renewed every few seconds; a window
//   that quit takes its record away (the helper's release), a crashed one's goes stale. What the others
//   show is published to this window's copies in shared HELD_KEY, for the switcher's window icons and
//   choose(). The helper never trusts a record: a window is the one for a workspace while a Herdr holds
//   its control socket and its saved selection is that workspace.
// - The space assignments (workspaces.assigned) belong to the workspaces, not a window: while other
//   windows are open, each window's changes are merged into ~/.herdr/windows/live/.assigned.json and
//   the others' taken from it (merge3()).
// - One window leads (leaderOf(): the person's own app home while it's open, else the workspace window
//   that started first): it runs the automations, the pull request and GitHub watches and the bell's
//   reads when the background runner doesn't (main.js mine()), shows the runner's notes, and publishes
//   the runner's state for the others (.state.json); the others pass Run now, allows and cancels to it
//   as files in the inbox, as they do to the background runner. A workspace window's settings.json is
//   the person's with Herdr's attention sounds and desktop notifications off unless it leads, so an
//   agent needing you rings once.
//
// Shared state (this window's copies):
//   workspaces.windows      { at, held: { [workspace id]: { key, pending } } }: the workspaces other
//                           windows show (pending: still opening), renewed every BEAT_MS
//   workspaces.window.ask   [{ id, action: "open" | "raise", ws, at }]: the switcher's popup asks this
//                           copy to open a workspace's window or bring it forward, each id once
//   workspaces.window.main  (a workspace window's) the person's own app home, whose settings it follows

import { home, appHome, shared, setShared, readTextFile, writeTextFile, watchFolder, notify, window, checking } from "herdr";
import * as fs from "fs/promises";
import { exec } from "./posix.js";
import { drainAsks } from "./beside.js";
import {
  BEAT_MS, STALE_MS, LEAD_WAIT_MS, ASSIGNED_FILE, STATE_FILE, STATE_KEYS, windowsDir, liveDir, keyOf, isWindowHome, nameFor, validId,
  parseRecord, liveOf, holderOf, heldMap, leaderOf, merge3, sameMap, freshLayout, windowSettings, seedShared,
} from "./windowfacts.js";

export const HELD_KEY = "workspaces.windows";
export const ASK_KEY = "workspaces.window.ask";
export const MAIN_KEY = "workspaces.window.main";

const helper = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-window.sh`;
const said = (e) => String(e?.message ?? e);
const nameOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id)?.name ?? id;
const lastLine = (r) => String(r?.stderr ?? "").trim().split("\n").pop() || `It stopped (${r?.code}).`;

export const windowsOn = () => window()?.platform === "macos";

// Any copy: the other window that shows workspace `id` (as the sidebar copy last published), else null.
export function heldElsewhere(id) {
  const h = shared(HELD_KEY);
  if (!id || !h || !(Date.now() - Number(h.at) < STALE_MS)) return null;
  return h.held?.[id] ?? null;
}

// Any copy: ask the sidebar copy to open workspace `ws`'s window, or bring it forward.
export function askWindow(action, ws) {
  const now = Date.now();
  const q = (Array.isArray(shared(ASK_KEY)) ? shared(ASK_KEY) : []).filter((a) => a && now - (a.at ?? 0) < 15000);
  setShared(ASK_KEY, [...q, { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, action, ws, at: now }].slice(-8));
}

export class Windows {
  // show(id): shows workspace `id` in this window (main.js show(), without asking about other windows).
  constructor({ show }) {
    this.show = show;
    this.home = home();
    this.app = appHome();
    this.key = keyOf(this.app, this.home);
    this.isWindow = isWindowHome(this.app, this.home);
    this.dir = liveDir(this.home);
    this.file = `${this.dir}/${this.key}.json`;
    this.since = Date.now();
    this.records = [];
    this.loaded = false;
    this.myText = undefined;    // my record as last read or written (null: not there)
    this.wrote = { ws: undefined, at: 0 };
    this.writing = false;
    this.leadSince = null;
    this.busy = new Set();      // workspace ids being opened or raised from here
    this.dead = {};             // record key -> its `at` when the helper found its window gone
    this.assignedBase = null;   // the assignments as this window last agreed with the file
    this.assignedBusy = false;
    this.stateText = undefined; // .state.json as last written (leading) or taken (not)
    this.stateBusy = false;
    this.settingsSeen = { main: undefined, lead: null, at: 0 };
    this.settingsBusy = false;
    this.askSeen = drainAsks(shared(ASK_KEY), [], Date.now()).seen;
  }

  start(cx) {
    if (checking()) { this.loaded = true; return; }
    // A workspace window starts from the asking window's assignments: what the file says since wins.
    if (this.isWindow) this.assignedBase = { ...(shared("workspaces.assigned") ?? {}) };
    // The platform isn't known in a window's first moments: until it is, nothing here is decided.
    const go = (cx) => {
      const platform = window()?.platform;
      if (!platform) return cx.timer.after(200, go);
      if (platform !== "macos") { this.loaded = true; return; }
      this.run(cx);
    };
    go(cx);
  }

  run(cx) {
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.dir]).catch(() => {});
      await this.read();
      this.loaded = true;
      await this.beat();
      cx.notify();
      for (;;) {
        try { await watchFolder(this.dir); }
        catch { cx.timer.every(3000, async (cx) => { await this.read(); cx.notify(); }); return; }
        await this.read();
        cx.notify();
      }
    });
    cx.timer.every(BEAT_MS, () => this.beat());
  }

  // The records in the folder (not the dot files, not a crashed window's the helper found gone).
  async read() {
    let names = [];
    try { names = (await fs.readdir(this.dir)).filter((n) => n.endsWith(".json") && !n.startsWith(".")); } catch { names = []; }
    const out = [];
    for (const n of names) {
      const r = parseRecord(await readTextFile(`${this.dir}/${n}`).catch(() => null));
      if (r && r.key !== this.key && this.dead[r.key] !== r.at) out.push(r);
    }
    this.records = out;
  }

  // Mine, as it is now, with the others.
  all(now = Date.now()) {
    const me = { key: this.key, home: this.app, ws: shared("workspaces.active") ?? null, at: now, since: this.since, main: !this.isWindow, pending: false };
    return [...this.records, me];
  }
  others(now = Date.now()) { return liveOf(this.records, now); }
  multi(now = Date.now()) { return this.isWindow || this.others(now).length > 0; }
  elsewhere(id) { return this.loaded ? holderOf(this.all(), id, this.key, Date.now()) : null; }

  // Whether this window runs what one window runs (null until the records are read).
  leads() {
    if (!this.loaded) return null;
    if (!windowsOn()) return true;
    const now = Date.now();
    if (leaderOf(this.all(now), now) !== this.key) { this.leadSince = null; return false; }
    if (!this.others(now).length) { this.leadSince ??= now - LEAD_WAIT_MS; return true; }
    this.leadSince ??= now;
    return now - this.leadSince >= LEAD_WAIT_MS;
  }

  // My record: what this window shows, now.
  async beat() {
    if (!this.loaded || this.writing || checking() || !windowsOn()) return;
    this.writing = true;
    try {
      const ws = shared("workspaces.active") ?? null, at = Date.now();
      const text = JSON.stringify({ key: this.key, home: this.app, ws, at, since: this.since, main: !this.isWindow });
      for (let i = 0; i < 3; i++) {
        try { await writeTextFile(this.file, text, this.myText ?? null); this.myText = text; this.wrote = { ws, at }; break; }
        catch { this.myText = await readTextFile(this.file).catch(() => null); }
      }
    } finally { this.writing = false; }
  }

  // Every 500 ms (the sidebar copy's timer): my record when what I show changed, the held map for this
  // window's copies, the assignments and (a workspace window's) its settings.
  tick(cx) {
    if (!this.loaded || !windowsOn() || checking()) return;
    if ((shared("workspaces.active") ?? null) !== this.wrote.ws) this.beat();
    const now = Date.now();
    const held = heldMap(this.all(now), this.key, now);
    const was = shared(HELD_KEY);
    if (!was || JSON.stringify(was.held ?? {}) !== JSON.stringify(held) || now - Number(was.at) > BEAT_MS) setShared(HELD_KEY, { at: now, held });
    if (this.multi(now)) this.syncAssigned();
    else this.assignedBase = null;
    if (this.isWindow && now - this.settingsSeen.at >= 2000) this.syncSettings();
    this.takeAsks(cx);
  }

  // The popup's asks (askWindow()), each once.
  takeAsks(cx) {
    const r = drainAsks(shared(ASK_KEY), this.askSeen, Date.now());
    this.askSeen = r.seen;
    for (const a of r.run) {
      if (!validId(a.ws)) continue;
      if (a.action === "open") this.open(a.ws, cx);
      else if (a.action === "raise") this.raise(a.ws, cx);
    }
  }

  // The assignments: mine merged into the file, the others' taken from it.
  async syncAssigned() {
    if (this.assignedBusy) return;
    this.assignedBusy = true;
    try {
      const path = `${this.dir}/${ASSIGNED_FILE}`;
      const text = await readTextFile(path).catch(() => null);
      let remote = null;
      try { remote = JSON.parse(text ?? "null")?.map ?? null; } catch { remote = null; }
      const local = shared("workspaces.assigned") ?? {};
      // Joining (or the file's first time): what the file says wins over what this window kept alone.
      const base = this.assignedBase ?? (remote ? { ...local } : null);
      const merged = remote ? merge3(base, local, remote) : { ...local };
      if (!sameMap(merged, local)) setShared("workspaces.assigned", merged);
      if (remote && sameMap(merged, remote)) { this.assignedBase = merged; return; }
      try { await writeTextFile(path, JSON.stringify({ map: merged }), text ?? null); this.assignedBase = merged; }
      catch { /* another window wrote first: merged again next time */ }
    } finally { this.assignedBusy = false; }
  }

  // Before a window opens: the file is this window's assignments, so the new one starts from them.
  async pushAssigned() {
    const path = `${this.dir}/${ASSIGNED_FILE}`;
    for (let i = 0; i < 3; i++) {
      const text = await readTextFile(path).catch(() => null);
      let remote = null;
      try { remote = JSON.parse(text ?? "null")?.map ?? null; } catch { remote = null; }
      const local = shared("workspaces.assigned") ?? {};
      const merged = remote && this.assignedBase ? merge3(this.assignedBase, local, remote) : { ...local };
      if (!sameMap(merged, local)) setShared("workspaces.assigned", merged);
      try { await writeTextFile(path, JSON.stringify({ map: merged }), text ?? null); this.assignedBase = merged; return; } catch { /* again */ }
    }
  }

  // A workspace window's settings.json: the person's own, sounds and desktop notifications only while
  // it leads. Written when the person's file or the lead changed, so a zoom here stays until then.
  async syncSettings() {
    if (this.settingsBusy) return;
    this.settingsBusy = true;
    try {
      this.settingsSeen.at = Date.now();
      const main = shared(MAIN_KEY) ?? this.records.find((r) => r.main)?.home ?? null;
      if (!main) return;
      const lead = this.leads() === true;
      const mainText = await readTextFile(`${main}/settings.json`).catch(() => null);
      if (mainText === this.settingsSeen.main && lead === this.settingsSeen.lead) return;
      const want = windowSettings(mainText, lead);
      const own = `${this.app}/settings.json`;
      if (want != null) {
        const mine = await readTextFile(own).catch(() => null);
        if (mine !== want) await writeTextFile(own, want, mine);
      }
      this.settingsSeen.main = mainText;
      this.settingsSeen.lead = lead;
    } catch (e) {
      console.log(`ws-switcher: couldn't follow the person's settings: ${said(e)}`);
    } finally { this.settingsBusy = false; }
  }

  // The leading window, while others are open and the background runner doesn't run them: the
  // runner's state for the others.
  async publishState() {
    if (this.stateBusy) return;
    const text = JSON.stringify(Object.fromEntries(STATE_KEYS.map(([key, field]) => [field, shared(key) ?? null])));
    if (text === this.stateText) return;
    this.stateBusy = true;
    try {
      const path = `${this.dir}/${STATE_FILE}`;
      const cur = await readTextFile(path).catch(() => null);
      await writeTextFile(path, text, cur);
      this.stateText = text;
    } catch { /* again next time */ } finally { this.stateBusy = false; }
  }

  // Another window leads: its state, into this window's shared state, when it changed.
  async takeState() {
    if (this.stateBusy) return;
    this.stateBusy = true;
    try {
      const text = await readTextFile(`${this.dir}/${STATE_FILE}`).catch(() => null);
      if (text == null || text === this.stateText) return;
      let state = null;
      try { state = JSON.parse(text); } catch { return; }
      this.stateText = text;
      for (const [key, field] of STATE_KEYS) {
        const value = state?.[field] ?? (key === "workspaces.automations.global" ? [] : key === "workspaces.automation.runs" ? [] : {});
        if (JSON.stringify(value) !== JSON.stringify(shared(key) ?? null)) setShared(key, value);
      }
    } finally { this.stateBusy = false; }
  }

  // Open workspace `id` in a window of its own, or bring forward the one it has.
  async open(id, cx) {
    if (!validId(id) || this.busy.has(id) || checking()) return;
    if (!windowsOn()) return notify({ title: "Windows of their own are for macOS", body: `${nameOf(id)} opens here instead.`, level: "info" });
    if (this.elsewhere(id)) return this.raise(id, cx);
    this.busy.add(id);
    cx.notify();
    try {
      const seed = `${windowsDir(this.home)}/seed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mk = await exec("mkdir", ["-p", `${seed}/layouts`]);
      if (mk.code !== 0) throw new Error(lastLine(mk));
      const main = this.isWindow ? shared(MAIN_KEY) ?? null : this.app;
      const settingsText = await readTextFile(`${main ?? this.app}/settings.json`).catch(() => null);
      await writeTextFile(`${seed}/settings.json`, windowSettings(settingsText, false), null);
      const layoutName = shared("layout") ?? "workspaces";
      let tree = null;
      try { tree = JSON.parse((await readTextFile(`${this.app}/layouts/${layoutName}.json`)) ?? "null"); } catch { tree = null; }
      if (tree) await writeTextFile(`${seed}/layouts/${layoutName}.json`, `${JSON.stringify(freshLayout(tree), null, 2)}\n`, null);
      await this.pushAssigned();
      await writeTextFile(`${seed}/shared.json`, seedShared({ layout: layoutName, active: id, assigned: shared("workspaces.assigned") ?? {},
        settings: shared("workspaces.settings") ?? null, main }), null);
      const r = await exec(helper(), ["open", id, this.app, nameFor(id), seed], { timeout: 90000 });
      if (r.code !== 0) this.failed(id, "open", r);
      await this.read();
    } catch (e) {
      this.failed(id, "open", { code: 1, stderr: said(e) });
    } finally {
      this.busy.delete(id);
      cx.notify();
    }
  }

  // Bring forward the window that shows workspace `id`. None any more (it closed, or crashed): it's
  // shown here, as a choice of a free workspace is.
  async raise(id, cx) {
    if (!validId(id) || this.busy.has(id) || checking()) return;
    const rec = this.elsewhere(id);
    if (!rec) return this.show(id);
    if (rec.pending) return notify({ title: `${nameOf(id)}'s window is still opening`, body: "It comes up in a moment.", level: "info" });
    this.busy.add(id);
    try {
      const r = await exec(helper(), ["raise", rec.home], { timeout: 20000 });
      if (r.code === 2) { this.dead[rec.key] = rec.at; this.records = this.records.filter((x) => x.key !== rec.key); this.tick(cx); this.show(id); }
      else if (r.code !== 0) this.failed(id, "raise", r);
    } catch (e) {
      this.failed(id, "raise", { code: 1, stderr: said(e) });
    } finally { this.busy.delete(id); }
  }

  // A toast that names the workspace; its click tries again.
  failed(id, action, r) {
    const name = nameOf(id);
    const why = r.code === 3 ? `${name}'s window didn't answer in time. It may be busy; it wasn't opened twice.`
      : r.code === 75 ? "Another window was still opening." : lastLine(r);
    notify({
      title: action === "open" ? `Couldn't open ${name} in a new window` : `Couldn't bring ${name}'s window forward`,
      body: `${why} Click to try again.`, level: "error",
      action: { name: `ws-switcher.window/${action}/${id}`, args: {} },
    });
    console.log(`ws-switcher: window ${action} ${id}: ${lastLine(r)}`);
  }

  // The sidebar copy closes (the window quits): once it has, its record goes (the helper waits in the
  // background, so a sidebar hidden but still running keeps it).
  async close() {
    if (!this.loaded || checking() || !windowsOn()) return;
    await exec(helper(), ["release", this.app, this.file], { timeout: 2000 }).catch(() => {});
  }
}
