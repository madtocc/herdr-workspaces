// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.
//
// ws-spaces: Herdr's `spaces` (0.1.14) showing only the workspace chosen in
// `ws-switcher` (shared "workspaces.active", membership in "workspaces.assigned").
// The changes are the workspace helpers, the filter in grouped(), the empty
// workspace's folders, and new spaces starting in the workspace's root (in the
// Scratch workspace, the + asks for the new scratch space's name and the empty list
// shows ws-switcher's scratch folders),
// holding or right-clicking the + opens ws-switcher's New space dialog, and a click
// on a space goes back to the tabs from one of the workspace's screens (showTabs()).
// Since then: the dialogs it opens are modal (`modal: true`); the + forgets a press let go off it (no
// dialog 0.45 s later, and the next click makes a space again); a space's cut name has a tooltip with
// its folder and branch; and, from Herdr 0.1.18's `spaces`, the shown space is scrolled into view
// (`activeAt`, counted after the workspace filter, never for the empty workspace's folder rows).
// Also from Herdr's spaces (0.1.15 to 0.1.18, names.js): a damaged saved value is replaced, not
// fatal; only git's own "not a git repository" forgets a place's repo; a repo kept as project/.bare
// is named after the project; a leading emoji is the whole avatar. The rail's cells have the space's
// name as a tooltip, the + and the + menu's New space say where they start, and the empty
// workspace's list says how many folders it leaves to the workspace menu (the gear).
// The New space dialog's size counts the root's folders when the workspace has no "folders" list.
// From Herdr 0.1.18's spaces: a red ⚠ on the header of a machine that stops its agents when you
// disconnect (keeps_running_after_logout false), opening Herdr's machine-add dialog with the fix.
// Also from there: a space's name and its git tail take Herdr's widths (SIDE_MIN), so a long name
// shows whole in a wide sidebar and both give way when the row is full.
// And: a machine that needs a login shows the command under its header with a Copy (in the
// rail, its tooltip says it and a click opens the package's Settings on Machines, ws-switcher.settings/machines).
// And its lighter git check: ref-only reads (rev-parse, symbolic-ref, rev-list) in place of a full
// `git status`, six places at a time (AT_ONCE, both()), and a place or repo no space shows any more is
// forgotten and its folder watch cancelled.
// And for the footer's fold (ws-chrome): its own height in layout px (on_size_change divided by the
// zoom), shared as "sidebar.spaces.px", so a fold can keep the line under Spaces where it is.
// And no 250 ms poll (upstream herdr-app#1813): a render (Herdr's live data changed) queues one
// look at the places from a timer, outside render, at most one every 200 ms (CHECK_GAP); one-shot
// timers only for a new space's wait (born, 1.5 s) and a reorder's retry (1 s); and a 15 s fallback,
// skipped while the window is hidden or behind. One Map of tab -> folder per pass (spacefacts.js' cwdByTab) in place of a scan of
// panes() per space, and "\0"-joined place keys (placeKey) in place of JSON.stringify/parse.
// Projects (projfacts.js): in a normal workspace (not Scratch, not All spaces) the list is the workspace's
// folders, not its spaces: a flat row per project ("folders" in workspace.jsonc, else the root when it's the
// project, else the root's non-hidden folders), each there whether a space is open in it or not. A click
// opens Files full size pinned to that folder (Changes, when it's the one shown full size), through the
// switcher's sidebar copy (shared "workspaces.files.open" with pin, "workspaces.changes.open"); ⌥-click
// beside the shown tab's terminals. Never space.select: the shown space, its tabs and its agents stay as
// they are, and it works in a workspace with no space at all. The block is sized in layout px to its rows
// (fitBlock(): at most 6 before it scrolls, a taller height dragged by hand kept, Agents left 90 px of the
// lists from shared "sidebar.agents.px"), so the footer's fold leaves it put. Remote machines keep their
// header and space rows under the projects, only where one has spaces in the workspace or wants attention
// (a login, a reconnect, the logout warning). A folder that isn't there any more is dimmed, "Missing".
// Scratch and All spaces keep the Spaces list as it was.
// Hidden projects ("hiddenProjects" in workspace.jsonc, projfacts.js): only this list leaves them out; the
// workspace menu, Agents (shared "workspaces.projects" keeps every project) and Specs keep them. Every one hidden:
// Show folders, which opens Workspace settings (wssettings.js, this mod as a dialog). The +'s picker ticks rows in
// and out of Projects at once and adds the root's other folders; a row's menu has Hide from Projects and Remove
// from workspace…, which asks first (RemoveDialog).
// Long lists (2026-12-22): Projects draws at most PROJECTS_CEILING rows and Spaces SPACES_CEILING across its machines
// (spacelistfacts.js, on longlistfacts.js copied from ws-board), the shown one always; then "N more · Show 20 more"
// (cutRows()), and the block's height and the scroll to the shown row count the drawn rows. A press leaves the list
// scrolled where it is, also when the block grows for it (pressSized()).
// Fold (2026-12-22): a chevron at the Projects header's right end folds the list to that header (the count beside the
// word) and back; Agents takes the room. Kept in localStorage ("projects.folded"), for every workspace; not in the
// rail, nor for Spaces. The rows fade out, then the block is resized (a block's height can't be animated), as the
// footer's fold (ws-chrome). Letting the line under it go below BLOCK_MIN folds it too, and past it unfolds it
// (projFolded(); the layout's `min` for the block is the header, 31). Folded, a red ⚠ stands for a hidden row that
// waits for you (projfacts.js foldedNeeds()). The palette's "Fold or unfold Projects" is `ws-spaces.fold` (mod.json).
// The root's + left this header for the Agents header's (ws-agents), so it isn't beside the chevron.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, hc, theme, shared, setShared, watchFolder, window, layout, home, settings, notify, props, closeOverlay, pickFolder, readTextFile, writeTextFile, terminals, agents, knownAgents, checking, nextCommand } from "herdr";
import { exec } from "./posix.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { projectsDraw, spacesDraw, linesPx, linesAbove, pressSized, LINE } from "./spacelistfacts.js";
import { repoName, spaceAvatar, sameAsName } from "./names.js";
import { placeKey, parsePlaceKey, cwdByTab, placeFromMap, whereFromMap, orderingKey, dueKeys } from "./spacefacts.js";
import { projectsMode, projectPaths, projectRows, blockPx, foldedAt, foldedNeeds, projectAsk, pushAsk, litPath, ROW as PROJECT_ROW, withFolders, projectMenuItems, menuHeight,
  hiddenSet, visibleRows, hiddenNow, settingsText, removeWords, STATUS_SH, parseStatus, FETCH_SH, dueRepos, tailOf, pullOffered, fetchWord, statusWords, pulledTitle, pullWhy, pullHandMessage } from "./projfacts.js";
import { agentHere, atShell, handPlan, presetsOf, startPlan } from "./handfacts.js";
import { openFloating } from "./floatfile.js";
import { SettingsDialog, RemoveDialog, SETTINGS_SIZE } from "./wssettings.js";
import { RequestDialog } from "./connrequest.js";
// Workspace windows (ws-switcher's windows.js): windowask.js is a copy of ws-switcher's (scripts/copies.txt).
import { sendElsewhere } from "./windowask.js";

// What the Projects popups (the +'s menu, a row's right-click menu) ask the list's own copy to do: a short list,
// newest last, each id done once (takeAsks()): { id, action: "add" | "choose" | "remove" | "hide" | "show" | "pull" | "refresh", ws, path?, at }.
// A popup's tasks end when it closes, so the file edits, the folder picker and git run in the list's copy.
const ASKS = "workspaces.projects.ask";
const askProjects = (ask) => {
  const now = Date.now();
  setShared(ASKS, pushAsk(shared(ASKS), { ...ask, id: `${now}-${Math.random().toString(36).slice(2, 8)}`, at: now }, now));
};
// A label that keeps the wider of its two words' width (Pull / Pulling…), so what's beside it doesn't move.
const steady = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
// Pushes an ask onto a shared ask list (Files, Changes, the bottom terminal panel's).
const pushShared = (key, ask) => { const now = Date.now(); setShared(key, pushAsk(shared(key), { ...ask, id: `${now}-project-${Math.random().toString(36).slice(2, 8)}`, at: now }, now)); };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// A click here means "show me this": one of the workspace's screens (its board, its
// worktrees: ws-switcher's shared "workspaces.screen") gives way to the tabs.
const showTabs = () => { if (shared("workspaces.screen")) setShared("workspaces.screen", null); };

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch (Herdr 0.1.18's).
const SIDE_MIN = 48;
const HOLD = 450; // ms the Spaces + is held before it asks for a name and folder
const FADE = 120; // ms, Projects' rows fading out before a fold and in after it (ws-chrome's footer has the same)
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
// A path with the home folder as ~, for tooltips (either separator: a Windows path has backslashes).
const tildePath = (path) => { const h = home(); return path && h && (path === h || path.startsWith(h + "/") || path.startsWith(h + "\\")) ? `~${path.slice(h.length)}` : path ?? ""; };
// The name in a scratch folder's name ("2026-11-20-1020-bot-idea" -> "bot-idea"), null
// for one made unnamed. The same rule as ws-switcher's scratchLabel() (scratch.js): change both.
const scratchName = (folder) => base(folder).match(/^\d{4}-\d\d-\d\d-\d{4}-(?!\d$)(.+)$/)?.[1] ?? null;
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// How often the fallback is looked for: a place is due once FALLBACK has passed since its last look.
const FALLBACK_TICK = 15000;
// A new space waits this long for its git before it's shown anyway.
const BORN_WAIT = 1500;
// A reorder that didn't take is sent again after this.
const ORDER_RETRY = 1000;
// Looks after renders are at least this far apart.
const CHECK_GAP = 200;
// Places looked at together (two git runs each), from Herdr 0.1.18's spaces. All at once, a few hundred
// spaces run out of the app's open files (256 when started from the Dock on macOS) or past a machine
// core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

// The workspace ws-switcher shows, null for every space.
const workspace = () => (shared("workspaces.defs") ?? []).find((d) => d.id === shared("workspaces.active")) ?? null;
// In it: the switcher placed the space there. The shown space waits there while
// the switcher decides where a new one goes.
function inWorkspace(w, ws, assigned = shared("workspaces.assigned") ?? {}) {
  if (!ws) return true;
  return assigned[w.id] === ws.id || (!(w.id in assigned) && w.active);
}

export default class Spaces extends View {
  init(_props, cx) {
    // A popup copy (the Projects +'s menu, a project's right-click menu): only the menu.
    if (props()?.projectMenu) { this.at = -1; this.handle = cx.focus_handle(); this.handle.focus(); return; }
    // A dialog copy: Workspace settings (wssettings.js), or the ask before a folder leaves the workspace.
    if (props()?.settings) { this.dlg = new SettingsDialog(cx, { MARK }); return; }
    // An agent's one-time connector lookup, waiting for the person's answer (connrequest.js).
    if (props()?.connectorRequest) { this.dlg = new RequestDialog(cx); return; }
    if (props()?.removeAsk) { this.dlg = new RemoveDialog(cx, { askProjects }); return; }
    // The popups' asks already there at start were for an earlier run: none is done again.
    this.asksDone = new Set((Array.isArray(shared(ASKS)) ? shared(ASKS) : []).map((a) => a?.id));
    // Projects' git (S3): path -> its refs (parseStatus), common dir -> its last fetch ({ at, ok, failed }; only `at`
    // is kept across restarts, so a ✓ always stands for a fetch of this session), what runs per project, a refused
    // Pull's reason per project, the agent a Hand to agent started per project, the .git watches.
    this.status = {};
    try { this.fetches = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem("projects.fetches") ?? "{}")).map(([k, v]) => [k, { at: Number(v?.at) || 0 }])); } catch { this.fetches = {}; }
    this.fetching = new Map();
    this.running = {}; // path -> "pull" | "fetch" while one runs for it
    this.pullFail = {};
    this.handed = {};
    this.projWatch = new Map();
    this.watchRefused = new Set();
    this.statusPending = new Set();
    // Projects folded to its header, and its rows' opacity: 0 while a fold fades them out.
    this.projFold = localStorage.getItem("projects.folded") === "1";
    this.rowsAlpha = 1;
    // The palette's "Fold or unfold Projects" (mod.json) sends `ws-spaces.fold`.
    if (!checking()) cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "fold" && !narrow() && projectsMode(workspace())) this.toggleProjects(cx);
      }
    });
    // The 5-minute fetch, looked at twice a minute while the window is shown (each repository at most once a FETCH_GAP).
    cx.timer.every(30000, (cx) => this.fetchTick(cx));
    this.git = {}; // placeKey() -> { name, branch, ahead, behind, repo (a placeKey), linked }, null: not a repo
    this.checked = {}; // placeKey() -> when it was last looked at
    this.unsure = new Set(); // placeKey()s git couldn't answer for (a machine away)
    this.pending = new Set(); // placeKey()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its placeKey() at the last look
    this.watching = new Map(); // local repos' git folders -> the pending watch (cancelled when no space shows the repo)
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.waking = new Set(); // new spaces with a timer to show them once BORN_WAIT has passed
    this.queued = false; // a look (checkNew) is waiting for its timer
    this.retrying = false; // the reorder's retry timer is set
    this.lastCheck = 0; // when checkNew last ran
    this.pressed = null;
    this.over = null;
    this.holding = null; // when the Spaces + was pressed, while it's held
    this.held = false; // the hold opened the dialog, so the release is no click
    this.scroll = ScrollHandle.new();
    this.activeAt = -1; // the shown space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Changes made outside Herdr that no folder watch saw, and machines that couldn't answer: only
    // while the window is shown and in front. Everything else is looked at after a render (queueCheck).
    cx.timer.every(FALLBACK_TICK, (cx) => {
      const win = window();
      if (win?.visible === false || !win?.active) return;
      this.checkNew(cx);
    });
  }

  // From render: Herdr's live data changed (spaces, panes, machines), so look at the places once,
  // from a timer: render may not notify or start work. However many renders, one look is queued.
  // At most one look every CHECK_GAP: a terminal retitling itself or a drag re-renders often.
  queueCheck(cx) {
    if (this.queued || !cx?.timer) return;
    this.queued = true;
    cx.timer.after(Math.max(0, CHECK_GAP - (Date.now() - this.lastCheck)), (cx) => { this.queued = false; this.checkNew(cx); });
  }

  // A reorder that hasn't taken is sent again by the next render once its retry is due. A render
  // that sent a new batch meanwhile moved `ordering.at`: the timer then waits for that one. Not due
  // only because a machine isn't ready: its layout changing re-renders, and that check sets it again.
  scheduleRetry(cx) {
    if (!this.ordering || this.retrying) return;
    this.retrying = true;
    cx.timer.after(Math.max(0, ORDER_RETRY - (Date.now() - this.ordering.at)) + 20, (cx) => {
      this.retrying = false;
      if (!this.ordering) return;
      if (this.orderingDue(Date.now())) cx.notify();
      else if (Date.now() - this.ordering.at < ORDER_RETRY) this.scheduleRetry(cx);
    });
  }

  // Refresh only when the refs could have changed (see `dueKeys`).
  checkNew(cx) {
    const now = this.lastCheck = Date.now();
    const sp = spaces();
    for (const s of sp) {
      if (this.shown.has(s.id)) continue;
      const born = this.born[s.id] ??= now;
      // Shown once its git answers (refreshGit's notify), or when its wait is over.
      if (!this.waking.has(s.id)) {
        this.waking.add(s.id);
        cx.timer.after(Math.max(0, BORN_WAIT - (now - born)) + 20, (cx) => { this.waking.delete(s.id); cx.notify(); });
      }
    }
    if (this.projDue || now - (this.projAt ?? 0) > FALLBACK) this.checkProjects(cx);
    this.fetchTick(cx);
    this.publishProjects();
    this.takeAsks(cx);
    // Projects: no local space row is drawn, so only other machines' spaces are read and watched (the projects' own git is S3's).
    const look = projectsMode(workspace()) ? sp.filter((s) => s.machine) : sp;
    const due = dueKeys(this, { now, sp: look, ps: panes(), ms: machines(), win: window(), fallback: FALLBACK });
    if (due.size) this.refreshGit(due, cx);
    this.scheduleRetry(cx);
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = parsePlaceKey(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: placeKey(on, repo), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = placeKey(null, repo);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  // `map`: cwdByTab(panes()), read once for the whole render.
  ordered(map) {
    const sp = spaces();
    const ready = (w, k) => this.shown.has(w.id) || k in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > BORN_WAIT;
    const list = sp.map((w, i) => {
      const k = whereFromMap(w, map);
      if (!this.shown.has(w.id) && ready(w, k)) this.shown.add(w.id);
      return { w, i, g: this.git[k] ?? null };
    });
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = orderingKey(order, target, machines());
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer. remoteOnly (Projects): only the
  // other machines' headers and spaces, each only where it has spaces in the workspace or wants attention
  // (a login, a reconnect, the logout warning); this.remotePx is about how tall they are.
  grouped(t, collapsed, map, remoteOnly = false) {
    const ws = workspace();
    this.remotePx = 0;
    const assigned = shared("workspaces.assigned") ?? {}; // read once: each read copies the whole map
    const rows = this.ordered(map).filter((r) => inWorkspace(r.w, ws, assigned));
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t, map));
    // Where the shown space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (remoteOnly && !remote.length) return [];
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      if (!rows.length && ws) return this.emptyWorkspace(ws, t, collapsed);
    }
    // At most SPACES_CEILING rows across the machines (spacelistfacts.js), the shown space's always.
    const machineNames = !remote.length || !remoteOnly ? [null, ...remote] : remote;
    const pageKey = `spaces ${ws?.id ?? ""}`;
    const laid = spacesDraw(machineNames.map((m) => ({ key: m ?? "", rows: rows.filter((r) => (r.w.machine ?? null) === m), shut: remote.length > 0 && this.folded.has(m) })),
      { paged: this.pagedFor(pageKey), pin: rows.find((r) => r.w.active)?.w.id ?? null });
    if (!remote.length) {
      const at = laid[0].rows.findIndex((r) => r.w.active);
      this.activeAt = at < 0 ? -1 : at + linesAbove(laid[0]);
      return this.cutRows(laid[0], laid[0].rows.map(draw), pageKey, t, collapsed);
    }
    return machineNames.flatMap((m, k) => {
      const d = laid[k], mine = d.items;
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      // From Herdr 0.1.18's spaces: a machine that needs a login says what to run.
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          // The package's Settings window (ws-settings, through the switcher), on Machines; Herdr's own has none of its sections.
          if (collapsed && login) { run("ws-switcher.settings/machines", {}); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        // From Herdr 0.1.18's spaces: a machine that stops its agents when you disconnect says so (modal here).
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", modal: true, width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; this.remotePx += 26; return [head]; }
      // Another machine with nothing in the shown workspace stays out of it (under Projects, unless it wants attention).
      const asks = remoteOnly && (Boolean(login) || machine?.keeps_running_after_logout === false);
      if (ws && m && !mine.length && !asks) return [];
      const cell = collapsed ? railCell : (el) => el;
      // Herdr's rows under the header: the login command and a Copy, which keeps "Copied"'s width from the start.
      const copyLabel = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? copyLabel("Copied", "Copy") : copyLabel("Copy", "Copied"))))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? this.cutRows(d, d.rows.map(draw), pageKey, t, collapsed) : [loading(m) ? loadingRow(m) : cell(empty)])];
      this.remotePx += (collapsed ? 30 : 26) + guidance.length * 48 + (folded ? 0 : mine.length ? d.rows.reduce((n, r) => n + rowHeight(r), linesPx(d)) : 28);
      const first = folded ? -1 : d.rows.findIndex((r) => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + linesAbove(d) + first;
      before += items.length;
      return items;
    });
  }

  // Long lists (spacelistfacts.js): the list "Show 20 more" or "Show 20 earlier" was last pressed on, while its workspace shows.
  pagedFor(key) { return this.paged?.for === key ? this.paged : null; }
  // A drawn list's rows between its lines: "Show 20 earlier" above, "180 more \u00b7 Show 20 more" below; in the rail
  // "\u219120" and "+180", the words on hover. A press keeps the scroll where it is (paging: no jump to the shown row).
  cutRows(d, els, key, t, collapsed) {
    const earlier = earlierLine(d.w), more = moreLine(d.w);
    const line = () => h_flex().h(LINE).flex_none().px(collapsed ? 0 : 8).gap(4).items_center().when(collapsed, (el) => el.justify_center()).text_size(collapsed ? 11 : 12).text_color(t.dim);
    const link = (id, text, p, tip = null) => div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { this.paged = { ...p, for: key }; this.paging = true; this.pressedAt = Date.now(); cx.notify(); }).child(text);
    const id = `${key.split(" ")[0]}-${d.key}`;
    return [...(earlier ? [line().child(link(`earlier-${id}`, collapsed ? `\u2191${d.w.back}` : earlier, pressEarlier(d.w), collapsed ? earlier : null))] : []), ...els,
      ...(more ? [collapsed ? line().child(link(`more-${id}`, `+${d.w.more}`, pressMore(d.w), `${more.count} \u00b7 ${more.action}`))
        : line().child(`${more.count} \u00b7`).child(link(`more-${id}`, more.action, pressMore(d.w)))] : [])];
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const same = sameAsName(name);
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree }, t, map) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id && !sendElsewhere((shared("workspaces.assigned") ?? {})[w.id], { kind: "space", space: w.id })) { showTabs(); run("space.select", { id: w.id }); }
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))
          .child(div().id(`space-name-${w.id}`).flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground)
            .tooltip([w.name, [tildePath(placeFromMap(w, map)), g?.branch].filter(Boolean).join(" · ")].filter(Boolean).join("\n")).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(w.name)
      .on_click(() => { if (sendElsewhere((shared("workspaces.assigned") ?? {})[w.id], { kind: "space", space: w.id })) return; showTabs(); run("space.select", { id: w.id }); })
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  // --- Projects (projfacts.js) ---

  // The shown workspace's projects, { path, name, label } each; worked out again only when its folders change.
  projects(ws) {
    const paths = projectPaths(ws);
    const key = `${ws?.id ?? ""}\n${paths.join("\n")}`;
    if (this.projKey !== key) { this.projKey = key; this.projList = projectRows(paths); this.projDue = true; }
    return this.projList;
  }

  // The rows Projects draws: the projects less those hidden from it ("hiddenProjects", projfacts.js visibleRows), in
  // the workspace's order. Agents, the git reads, the 5-minute fetch and Refresh keep every project.
  shownProjects(ws) {
    const rows = this.projects(ws);
    const key = `${this.projKey}\n${ws?.root ?? ""}\n${(ws?.hidden ?? []).join("\n")}`;
    if (this.shownKey !== key) { this.shownKey = key; this.shownList = visibleRows(rows, hiddenSet(ws?.hidden, ws?.root, home()), ws?.real); }
    return this.shownList;
  }

  // Workspace settings (wssettings.js) for a workspace, on Projects: from the +'s picker and the empty list's Show folders.
  openSettings(ws) {
    if (ws?.id) openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, ...SETTINGS_SIZE, props: { settings: { ws: ws.id, tab: "projects" } } });
  }

  // Which projects' folders are there: one that was moved or deleted is drawn Missing, and nothing runs
  // in it. From checkNew() (a timer), when the list changed and every FALLBACK.
  checkProjects(cx) {
    const ws = workspace();
    if (!projectsMode(ws) || this.projBusy) return;
    const paths = this.projects(ws).map((r) => r.path);
    this.projDue = false;
    this.projAt = Date.now();
    if (!paths.length) return;
    this.projBusy = true;
    cx.spawn(async (cx) => {
      try {
        // n: not there; g: in a git repository; y: a plain folder.
        const r = await exec("sh", ["-c", 'for p; do if [ ! -d "$p" ]; then echo n; elif git -C "$p" rev-parse --git-dir >/dev/null 2>&1; then echo g; else echo y; fi; done', "sh", ...paths]);
        const out = r.stdout.split("\n");
        const missing = new Set(paths.filter((_p, i) => out[i] === "n"));
        const git = new Set(paths.filter((_p, i) => out[i] === "g"));
        if (git.size !== (this.isGit?.size ?? 0) || [...git].some((p) => !this.isGit.has(p))) { this.isGit = git; cx.notify(); }
        for (const p of paths) if (!git.has(p)) delete this.status[p];
        this.readStatus([...git], cx);
        const before = this.missing ?? new Set();
        if (missing.size !== before.size || [...missing].some((p) => !before.has(p))) { this.missing = missing; cx.notify(); }
      } catch {}
      this.projBusy = false;
    });
  }

  // A click on a project: Files full size pinned to its folder, or Changes when that's the one shown full size;
  // ⌥ beside the shown tab's terminals. The switcher's sidebar copy opens it; no space is selected.
  openProject(r, alt) {
    if (this.missing?.has(r.path)) {
      notify({ title: `${r.label} is missing`, body: `${tildePath(r.path)} isn't there any more.`, level: "warning" });
      return;
    }
    const now = Date.now();
    const { key, ask } = projectAsk(r.path, { screen: shared("workspaces.screen") ?? null, alt, now, id: `${now}-project-${Math.random().toString(36).slice(2, 8)}` });
    setShared(key, pushAsk(shared(key), ask, now));
  }

  // The header's Open root: Files full size pinned to the workspace's root (Changes when that's the one shown full
  // size), ⌥ beside the shown tab's terminals, as a project's click.
  openRoot(ws, alt) {
    if (!ws?.root) return;
    const now = Date.now();
    const { key, ask } = projectAsk(ws.root, { screen: shared("workspaces.screen") ?? null, alt, now, id: `${now}-root-${Math.random().toString(36).slice(2, 8)}` });
    setShared(key, pushAsk(shared(key), ask, now));
  }

  // The shown workspace's projects for the Agents list (shared "workspaces.projects": { ws, rows: [{ path, label,
  // common }] }, common: the git common dir, so an agent in a linked worktree elsewhere finds its project), written
  // only when it changed, never from render. Scratch and All spaces: no rows.
  publishProjects() {
    const ws = workspace();
    const rows = projectsMode(ws) ? this.projects(ws).map((r) => ({ path: r.path, label: r.label, common: this.status?.[r.path]?.common ?? null })) : [];
    const next = { ws: ws?.id ?? null, rows };
    if (JSON.stringify(next) !== JSON.stringify(shared("workspaces.projects") ?? null)) setShared("workspaces.projects", next);
  }

  // --- Projects: git status, fetch, Pull (S3) ---

  // The shown workspace's projects that are git repositories and there.
  gitProjects() {
    const ws = workspace();
    if (!projectsMode(ws)) return [];
    return this.projects(ws).filter((r) => this.isGit?.has(r.path) && !this.missing?.has(r.path));
  }

  // Each project's refs (projfacts.js STATUS_SH: one ref-only sh run each), AT_ONCE at a time; asked again
  // meanwhile, a project is read once more after the pass.
  readStatus(paths, cx) {
    for (const p of paths) this.statusPending.add(p);
    if (this.statusBusy || !this.statusPending.size) return;
    this.statusBusy = true;
    cx.spawn(async (cx) => {
      while (this.statusPending.size) {
        const keys = [...this.statusPending];
        this.statusPending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) {
            const path = keys[next++];
            try {
              const r = await exec("sh", ["-c", STATUS_SH, "sh", path], { timeout: 15000 });
              const st = r.code === 0 ? parseStatus(r.stdout) : null;
              if (st) this.status[path] = st; else if (r.code !== 0) delete this.status[path];
            } catch {}
          }
        }));
      }
      this.statusBusy = false;
      this.syncWatches(cx);
      this.publishProjects();
      cx.notify();
    });
  }

  // A watch on each shown repository's git folder (its common dir): a commit, a checkout or a fetch there reads its
  // projects' refs again, with no polling. One no project shows any more is cancelled; a refused watch (Herdr's 64
  // folders) isn't asked again: that repository is read on the fallback, the 5-minute fetch and Refresh.
  syncWatches(cx) {
    const commons = new Set(this.gitProjects().map((r) => this.status[r.path]?.common).filter(Boolean));
    for (const [c, pending] of this.projWatch) if (!commons.has(c)) { this.projWatch.delete(c); pending?.cancel?.(); }
    for (const c of commons) {
      if (this.projWatch.has(c) || this.watchRefused.has(c)) continue;
      let current = watchFolder(c);
      this.projWatch.set(c, current);
      cx.spawn(async (cx) => {
        try {
          for (;;) {
            await current;
            if (this.projWatch.get(c) !== current) return;
            const paths = this.gitProjects().map((r) => r.path).filter((p) => this.status[p]?.common === c);
            if (!paths.length) break;
            this.readStatus(paths, cx);
            current = watchFolder(c);
            this.projWatch.set(c, current);
          }
        } catch { this.watchRefused.add(c); }
        if (this.projWatch.get(c) === current) this.projWatch.delete(c);
      });
    }
  }

  saveFetches() {
    localStorage.setItem("projects.fetches", JSON.stringify(Object.fromEntries(Object.entries(this.fetches).map(([k, v]) => [k, { at: v.at }]))));
  }

  // One git fetch of a repository (FETCH_SH: no prompt, a minute at most), once at a time per repository: a second
  // ask while one runs gets the same run. Stamped when it starts, so a failure isn't tried again before FETCH_GAP;
  // a failure says nothing (the tooltip says "Couldn't fetch"). Its projects' refs are read again after.
  fetchRepo(common, cwd, cx) {
    if (this.fetching.has(common)) return this.fetching.get(common);
    const at = Date.now();
    this.fetches[common] = { ...(this.fetches[common] ?? {}), at };
    this.saveFetches();
    const run = (async () => {
      const r = await exec("sh", ["-c", FETCH_SH, "sh", cwd], { timeout: 60000 }).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      const why = String(r.stderr || r.stdout || "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
      this.fetches[common] = r.code === 0 ? { at, ok: Date.now(), failed: null } : { ...this.fetches[common], at, failed: why.replace(/^(error|fatal):\s*/i, "") || "git fetch failed" };
      this.fetching.delete(common);
      this.readStatus(this.gitProjects().map((x) => x.path).filter((p) => this.status[p]?.common === common).concat([cwd]), cx);
      return r;
    })();
    this.fetching.set(common, run);
    return run;
  }

  // The 5-minute fetch: while a normal workspace is shown and the window is visible, each of its repositories whose
  // last try is FETCH_GAP old, one after another.
  fetchTick(cx) {
    if (window()?.visible === false || this.fetchQueue) return;
    const due = dueRepos(this.gitProjects().map((r) => ({ path: r.path, status: this.status[r.path] })), this.fetches, Date.now());
    if (!due.length) return;
    this.fetchQueue = true;
    cx.spawn(async (cx) => {
      for (const d of due) await this.fetchRepo(d.common, d.cwd, cx);
      this.fetchQueue = false;
      cx.notify();
    });
  }

  // Refresh (the header's button: every repository; a project's Refresh status: its own): fetched now, whatever the
  // 5-minute wait says. A worked fetch clears a refused Pull's note on its projects.
  refreshNow(paths, cx) {
    const rows = this.gitProjects().filter((r) => paths.includes(r.path));
    const repos = new Map();
    for (const r of rows) { const c = this.status[r.path]?.common; if (c && !repos.has(c)) repos.set(c, r.path); }
    if (!repos.size) { this.checkProjects(cx); return; }
    for (const r of rows) this.running[r.path] ??= "fetch";
    if (paths.length > 1) this.refreshingAll = true;
    cx.notify();
    cx.spawn(async (cx) => {
      for (const [c, cwd] of repos) {
        const r = await this.fetchRepo(c, cwd, cx);
        if (r.code === 0) for (const x of rows) if (this.status[x.path]?.common === c) delete this.pullFail[x.path];
      }
      for (const r of rows) if (this.running[r.path] === "fetch") delete this.running[r.path];
      this.refreshingAll = false;
      cx.notify();
    });
  }

  // Pull: a fetch, then a fast-forward to the upstream (git merge --ff-only: never a rebase, a merge commit or a
  // push), once at a time per project (a second press waits for nothing: it's ignored). Its toast and its refusal
  // name the project it ran in, whatever workspace is shown by then; a refusal leaves HEAD, the index and the files
  // as they were (git's own rule for --ff-only) and is shown under that project's row only (pullFail), no toast.
  pull(path, cx) {
    if (this.running[path] === "pull") return;
    const ws = workspace(), r = this.projects(ws).find((x) => x.path === path);
    const s = this.status[path];
    if (!r || !s?.common) return;
    const label = r.label, branch = s.branch, upstream = s.upstream;
    this.running[path] = "pull";
    delete this.pullFail[path];
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const f = await this.fetchRepo(s.common, path, cx);
        if (f.code !== 0) {
          const why = this.fetches[s.common]?.failed ?? "git fetch failed";
          this.pullFail[path] = { why: `Couldn't fetch: ${why}`, ws: ws.id, label, branch, upstream, at: Date.now() };
          return;
        }
        const c = await exec("git", ["rev-list", "--count", "HEAD..@{upstream}"], { cwd: path, timeout: 15000 });
        const n = c.code === 0 ? Number(c.stdout.trim()) || 0 : 0;
        if (n > 0) {
          const m = await exec("sh", ["-c", 'cd "$1" && GIT_MERGE_AUTOEDIT=no git merge --ff-only "@{upstream}"', "sh", path], { timeout: 120000 });
          if (m.code !== 0) {
            const why = pullWhy(`${m.stderr}\n${m.stdout}`, { branch, upstream });
            this.pullFail[path] = { why, ws: ws.id, label, branch, upstream, at: Date.now() };
            return;
          }
        }
        notify({ title: pulledTitle(label, n), level: "info" });
      } catch (e) {
        this.pullFail[path] = { why: String(e?.message ?? e).split("\n")[0], ws: ws.id, label, branch, upstream, at: Date.now() };
      } finally {
        delete this.running[path];
        this.readStatus([path], cx);
        cx.notify();
      }
    });
  }

  // Hand to agent, after a refused Pull: Worktrees' rule (handfacts.js): the agent already in the project is told
  // (hc send), else the one an earlier press started once it's an agent, else the workspace's default agent starts
  // there with the message (a tab in the shown space when it's the workspace's own on this computer, else a new space).
  handPull(path, cx) {
    const fail = this.pullFail[path];
    if (!fail || this.running[path]) return;
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === fail.ws) ?? null;
    this.running[path] = "hand";
    cx.notify();
    cx.spawn(async (cx) => {
      const text = pullHandMessage({ name: fail.label, path, branch: fail.branch ?? "this branch", upstream: fail.upstream ?? "its upstream", why: fail.why });
      const inside = (cwd) => cwd === path || String(cwd).startsWith(path + "/");
      try {
        const all = terminals(), ag = agents();
        const here = all.filter((x) => x.cwd && !String(x.address ?? "").includes("/") && inside(x.cwd));
        const a = agentHere(here, ag);
        const ended = new Set(all.filter(atShell).map((x) => String(x.address)));
        const plan = handPlan({ agent: a, handed: this.handed[path] ?? null, agents: ag.map((x) => String(x.address)).filter((t) => !ended.has(t)),
          live: all.filter((x) => x.state === "live").map((x) => String(x.address)), now: Date.now() });
        if (plan.wait) notify({ title: "The agent it started isn't ready yet", body: "Go to its tab.", level: "info" });
        else if (plan.send) {
          const r = await hc(["send", "--", plan.send, text]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
          if (r.code !== 0) notify({ title: `Couldn't hand ${fail.label} over`, body: String(r.stderr || r.stdout || "hc send failed").split("\n")[0], level: "error" });
          else notify({ title: `Asked ${a?.app || "the agent"} to pull ${fail.label}`, level: "info", action: { name: "agent.focus", args: { terminal: plan.send } } });
        } else {
          const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def?.id) ?? [], known: await knownAgents().catch(() => []),
            text, launcher: shared("workspaces.launcher") === true, platform: window()?.platform });
          const task = launch.task ? { task: launch.task } : {};
          const local = shared("workspaces.covered") ? null : spaces().find((x) => x.active && !x.machine);
          const tab = `Pull ${fail.label}`;
          const made = await this.herdrDo(local ? "tab.new" : "space.new", local ? { space: local.id, name: tab, folder: path, argv: launch.argv, ...task } : { folder: path, tab, argv: launch.argv, ...task });
          this.handed[path] = made?.terminal ? { terminal: String(made.terminal), at: Date.now(), seen: false } : null;
          notify({ title: `Started ${launch.name} to pull ${fail.label}`, level: "info", ...(made?.terminal ? { action: { name: "agent.focus", args: { terminal: String(made.terminal) } } } : {}) });
        }
      } catch (e) { notify({ title: `Couldn't start an agent for ${fail.label}`, body: String(e?.message ?? e).split("\n")[0], level: "error" }); }
      delete this.running[path];
      cx.notify();
    });
  }

  // herdr-app do, for what run() doesn't answer (the new terminal's address).
  async herdrDo(command, args) {
    const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch {}
    if (!out || out.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-app do ${command} failed`);
    return out;
  }

  // --- Projects: adding, removing, the menus (S2) ---

  // The popups' asks (shared ASKS), each once, while fresh (15 s).
  takeAsks(cx) {
    const q = shared(ASKS);
    if (!Array.isArray(q) || !q.length) return;
    const now = Date.now();
    for (const a of q) {
      if (!a?.id || this.asksDone.has(a.id) || !(now - (a.at ?? 0) >= 0 && now - (a.at ?? 0) < 15000)) continue;
      this.asksDone.add(a.id);
      const def = (shared("workspaces.defs") ?? []).find((d) => d.id === a.ws);
      if (!def) continue;
      if (a.action === "add" && typeof a.path === "string") this.editFolders(def, { add: a.path }, cx);
      else if (a.action === "remove" && typeof a.path === "string") this.editFolders(def, { remove: a.path }, cx);
      else if ((a.action === "hide" || a.action === "show") && typeof a.path === "string") this.editFolders(def, { [a.action]: a.path }, cx);
      else if (a.action === "pull" && typeof a.path === "string") this.pull(a.path, cx);
      else if (a.action === "refresh" && typeof a.path === "string") this.refreshNow([a.path], cx);
      else if (a.action === "choose") {
        if (def.error) { this.brokenFile(def); continue; }
        cx.spawn(async (cx) => {
          const path = await pickFolder({ prompt: "Add to Projects" }).catch(() => null);
          if (path) this.editFolders(def, { add: path.length > 1 ? path.replace(/\/+$/, "") : path }, cx);
        });
      }
    }
  }

  // workspace.jsonc that doesn't read: nothing is written; it opens floating in Files' one-file editor to be fixed.
  brokenFile(def) {
    notify({ title: "workspace.jsonc has an error", body: `Fix it first: ${def.name}'s projects weren't changed.`, level: "warning" });
    openFloating(`${def.dir}/workspace.jsonc`).catch(() => {});
  }

  // Adds a folder to the workspace's "folders" (or takes one out), in workspace.jsonc, its comments and layout kept
  // (projfacts.js withFolders). While "folders" is empty, the projects listed now are written out first. A folder
  // already listed, by another way to it too (a symlink, ~), is refused with a note. The switcher reads the file
  // again when it changes, and the list follows. hide / show: a project's row out of Projects or back, in
  // "hiddenProjects" only (settingsText); a folder taken out loses its hidden entry too.
  editFolders(def, { add = null, remove = null, hide = null, show = null }, cx) {
    if (def.error) { this.brokenFile(def); return; }
    const file = `${def.dir}/workspace.jsonc`, current = projectPaths(def);
    cx.spawn(async (cx) => {
      // One edit at a time (the picker sends them back to back): each reads the text the one before wrote.
      const before = this.folderEdit;
      let finished;
      this.folderEdit = new Promise((r) => { finished = r; });
      await before;
      try {
        if (add) {
          // Where each one really is (pwd -P): the same folder by another path counts as listed.
          const r = await exec("sh", ["-c", 'for p; do (cd "$p" 2>/dev/null && pwd -P) || printf "%s\\n" "$p"; done', "sh", add, ...current]);
          const reals = r.stdout.split("\n");
          const i = current.findIndex((_p, k) => reals[k + 1] && reals[k + 1] === reals[0]);
          if (i >= 0) { notify({ title: `${base(add)} is in Projects already`, body: tildePath(current[i]), level: "info" }); return; }
        }
        const text = await readTextFile(file);
        if (text === null) throw new Error(`${tildePath(file)} isn't there`);
        let out;
        if (add) out = withFolders(text, { add, remove, auto: current, root: def.root, home: home() });
        else {
          const now = hiddenNow(text, current, home());
          if (!now) { this.brokenFile(def); return; }
          const hid = new Set(now.hidden);
          if (hide) hid.add(hide);
          if (show) hid.delete(show);
          if (remove && !current.includes(remove)) return; // gone already (another remove, a hand edit)
          out = settingsText(text, { members: current, hide: hid, remove: remove ? [remove] : [], home: home() });
          if (!out.error && !out.changed) return;
        }
        if (out.error === "invalid") { this.brokenFile(def); return; }
        if (out.error === "listed") { notify({ title: `${base(add)} is in Projects already`, body: tildePath(add), level: "info" }); return; }
        if (out.error === "absent") return; // gone already (another remove, a hand edit)
        if (out.error === "last") { notify({ title: `${base(remove)} is ${def.name}'s only folder`, body: "It stays: an empty list would find the root's folders again. Hide it from Projects instead.", level: "info" }); return; }
        if (out.error) throw new Error("its folders list couldn't be changed safely; edit it by hand");
        // Replaced only when it's still the text read (another edit meanwhile: refused, not overwritten).
        await writeTextFile(file, out.text, text);
      } catch (e) {
        const what = add ? `add ${base(add)}` : remove ? `remove ${base(remove)}` : `${hide ? "hide" : "show"} ${base(hide ?? show)}`;
        notify({ title: `Couldn't ${what}`, body: String(e?.message ?? e), level: "error" });
      } finally {
        finished();
      }
      cx.notify();
    });
  }

  // A project's +, and Start agent… on its right-click menu: the + menu's agents and presets, starting in its folder.
  startAgentMenu(path, wsId) {
    openOverlay({ mod: "ws-new-menu", kind: "popup", width: 250, height: 0.85, props: { agentsOnly: true, folder: path, workspace: wsId } });
  }

  // A project's right-click menu (projfacts.js projectMenuItems()).
  menuFacts(ws, r) {
    const st = this.status?.[r.path];
    return { ws: ws.id, wsName: ws.name, path: r.path, label: r.label, git: Boolean(this.isGit?.has(r.path)), missing: Boolean(this.missing?.has(r.path)), broken: Boolean(ws.error),
      last: this.projects(ws).length === 1,
      status: Boolean(st), pull: pullOffered(st), busy: this.running?.[r.path] ?? null };
  }
  openProjectMenu(ws, r) {
    const f = this.menuFacts(ws, r);
    openOverlay({ mod: "ws-spaces", kind: "popup", width: 220, height: menuHeight(projectMenuItems(f)), props: { projectMenu: f } });
  }

  // Open terminal: in the bottom terminal panel when the layout has it (shared "workspaces.terminal.ask"), else a
  // tab in the shown space when it's the workspace's own on this computer, else a new space in the folder.
  openTerminal(f) {
    if (find(layout(), "drawer")) { pushShared("workspaces.terminal.ask", { action: "start", ws: f.ws, folder: f.path, name: f.label }); return; }
    const local = shared("workspaces.covered") ? null : spaces().find((s) => s.active && !s.machine);
    if (local) run("tab.new", { space: local.id, folder: f.path });
    else run("space.new", { folder: f.path });
  }

  // A popup's row picked. Quick ones run here and the popup closes; the rest are asks for the list's copy.
  pickItem(it) {
    const p = props() ?? {};
    if (!it || it.disabled) return;
    const done = () => closeOverlay(p.overlay);
    const f = p.projectMenu;
    const now = Date.now();
    switch (it.id) {
      case "files":
      case "changes": {
        const { key, ask } = projectAsk(f.path, { screen: it.id === "changes" ? { screen: "changes" } : null, now, id: `${now}-project-${Math.random().toString(36).slice(2, 8)}` });
        setShared(key, pushAsk(shared(key), ask, now));
        return done();
      }
      case "agent":
        done();
        return this.startAgentMenu(f.path, f.ws);
      case "terminal":
        done();
        return this.openTerminal(f);
      case "worktree":
        done();
        return openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { folder: f.path, action: "new" } });
      case "remove":
        // Remove from workspace asks first (RemoveDialog): what leaving the workspace means, or, for its only folder,
        // Hide from Projects instead.
        done();
        return openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 440, height: 230,
          props: { removeAsk: { ws: f.ws, wsName: f.wsName, path: f.path, label: f.label, last: Boolean(f.last) } } });
      default:
        askProjects({ action: it.id, ws: f.ws, path: f.path });
        return done();
    }
  }

  // The project's right-click menu: a title, then the rows; ↑ ↓ Enter where it has the keyboard, the pointer lights its row.
  popupMenu() {
    const t = theme(), p = props() ?? {};
    const items = projectMenuItems(p.projectMenu), title = p.projectMenu.label;
    const live = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
    const step = (d) => {
      if (!live.length) return;
      const k = live.indexOf(this.at);
      this.at = live[k < 0 ? (d > 0 ? 0 : live.length - 1) : (k + d + live.length) % live.length];
    };
    return v_flex().id("project-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") step(1);
        else if (e.key === "up") step(-1);
        else if (e.key === "enter") return this.pickItem(items[this.at]);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(title))
      .child(v_flex().id("pm-rows").flex_1().min_h(0).overflow_y_scrollbar()
      .children(items.map((it, i) => v_flex()
        .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`pm-${i}`).h(31).px(8).gap(9).rounded(7).items_center()
          .text_color(it.disabled ? t.dim : it.danger ? t.blocked : t.foreground)
          .when(i === this.at && !it.disabled, (el) => el.bg(t.selected))
          .when(Boolean(it.tip), (el) => el.tooltip(it.tip))
          .on_hover((on, cx) => { if (on && !it.disabled && this.at !== i) { this.at = i; cx.notify(); } })
          .on_click(() => this.pickItem(it))
          .child(svg(it.icon).size(14).flex_none().text_color(it.disabled ? t.dim : it.danger ? t.blocked : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(it.label))))));
  }

  // A project's tooltip: its name, its folder as ~/…, its branch and counts, and how its fetch stands (or Missing).
  projectTip(r) {
    if (this.missing?.has(r.path)) return [r.label, `${tildePath(r.path)} \u00b7 Folder missing`].join("\n");
    const st = this.status?.[r.path], git = Boolean(this.isGit?.has(r.path));
    const fetch = st ? this.fetches?.[st.common] : null;
    return [r.label, tildePath(r.path), statusWords(st), this.isGit ? fetchWord(st, fetch, Date.now(), { git }) : ""].filter(Boolean).join("\n");
  }

  // After the name: the branch, then ↑N ↓N or a quiet ✓; the name and the branch give way before the counts.
  // Hovered and behind: Pull in the counts' place (Pulling… while it runs).
  projectTail(r, t) {
    const st = this.status?.[r.path];
    const tail = tailOf(st, st ? this.fetches?.[st.common] : null);
    if (!tail) return div().flex_1();
    const running = this.running?.[r.path];
    const showPull = (this.hoverProj === r.path || running === "pull") && pullOffered(st);
    return h_flex().flex_auto().min_w(0).gap(5).justify_end().items_center().text_size(11.5).text_color(t.dim)
      .child(div().min_w(0).truncate().child(tail.branch))
      .when(showPull, (el) => el.child(div().id(`project-pull-${r.path}`).flex_none().px(6).py(1).rounded(5).border_1().border_color(t.border)
        .text_color(running === "pull" ? t.dim : t.foreground).when(running !== "pull", (b) => b.cursor_pointer().hover((h) => h.bg(t.hover)))
        .tooltip(`Fast-forward to ${st.upstream} (${st.behind} commit${st.behind === 1 ? "" : "s"})`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.pull(r.path, cx); })
        .child(steady(running === "pull" ? "Pulling\u2026" : "Pull", running === "pull" ? "Pull" : "Pulling\u2026"))))
      .when(!showPull && tail.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${tail.ahead}`)))
      .when(!showPull && tail.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${tail.behind}`)))
      .when(!showPull && tail.check, (el) => el.child(div().flex_none().child("\u2713")));
  }

  // A refused Pull's line under its row: git's reason, Open in Changes (pinned to the project) and Hand to agent.
  pullFailLine(r, t) {
    const f = this.pullFail?.[r.path];
    if (!f) return null;
    const link = (id, label, action) => div().id(`${id}-${r.path}`).flex_none().text_color(t.muted).cursor_pointer().hover((h) => h.text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(label);
    return v_flex().px(8).pl(30).pb(6).gap(2).flex_none().text_size(11.5)
      .child(div().id(`project-fail-${r.path}`).text_color(t.blocked).truncate().tooltip(f.why).child(f.why))
      .child(h_flex().gap(10)
        .child(link("project-fail-changes", "Open in Changes", () => { const now = Date.now(); const { key, ask } = projectAsk(r.path, { screen: { screen: "changes" }, now, id: `${now}-project-${Math.random().toString(36).slice(2, 8)}` }); setShared(key, pushAsk(shared(key), ask, now)); }))
        .child(link("project-fail-hand", steady(this.running?.[r.path] === "hand" ? "Handing\u2026" : "Hand to agent", this.running?.[r.path] === "hand" ? "Hand to agent" : "Handing\u2026"), (cx) => this.handPull(r.path, cx))));
  }

  projectRow(r, t, lit) {
    const missing = Boolean(this.missing?.has(r.path));
    const row = h_flex()
      .id(`project-${r.path}`)
      .px(8)
      .h(PROJECT_ROW)
      .flex_none()
      .gap(9)
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .when(lit, (el) => el.bg(t.selected))
      .when(!lit, (el) => el.hover((s) => s.bg(t.hover)))
      // The whole row's tooltip (Pull has its own): name, folder, branch and counts, the fetch.
      .tooltip(this.projectTip(r))
      .on_hover((on, cx) => { const next = on ? r.path : this.hoverProj === r.path ? null : this.hoverProj; if (next !== this.hoverProj) { this.hoverProj = next; cx.notify(); } })
      .on_click((e) => this.openProject(r, Boolean(e?.modifiers?.alt)))
      .on_mouse_down("right", () => this.openProjectMenu(workspace(), r))
      .child(svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(missing ? t.dim : t.muted))
      .child(div().id(`project-name-${r.path}`).flex_initial().min_w(SIDE_MIN).truncate().text_color(missing ? t.dim : t.foreground).child(r.label))
      .child(missing
        ? div().flex_auto().min_w(0).flex().justify_end().text_size(11.5).text_color(t.dim).child("Missing")
        : this.projectTail(r, t))
      // Its + on hover: the + menu's agents and presets, starting in this folder (not one that's gone).
      .when(!missing && this.hoverProj === r.path, (el) => el.child(div().id(`project-agent-${r.path}`).size(22).flex_none().flex().items_center().justify_center()
        .rounded(5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(`Start an agent in ${r.label}`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.startAgentMenu(r.path, workspace()?.id ?? null); })
        .child(svg("mods/workspace-chrome/plus.svg").size(14))));
    const fail = missing ? null : this.pullFailLine(r, t);
    return fail ? v_flex().flex_none().child(row).child(fail) : row;
  }

  // The rail's cell: the project's first letter, its name and folder on hover.
  projectCell(r, t, lit) {
    const missing = Boolean(this.missing?.has(r.path));
    return railCell(h_flex()
      .id(`project-${r.path}`)
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .cursor_pointer()
      .when(lit, (el) => el.bg(t.selected))
      .when(!lit, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(this.projectTip(r))
      .on_click((e) => this.openProject(r, Boolean(e?.modifiers?.alt)))
      .on_mouse_down("right", () => this.openProjectMenu(workspace(), r))
      .child(div().text_color(lit ? t.foreground : missing ? t.dim : t.muted).child(spaceAvatar(r.name))));
  }

  // The Projects list: a row per project it shows, then the other machines that have spaces here or want attention.
  projectList(ws, t, collapsed, map) {
    const all = this.projects(ws), rows = this.shownProjects(ws);
    const lit = litPath(shared("workspaces.screen") ?? null, rows.map((r) => r.path));
    // At most PROJECTS_CEILING rows (spacelistfacts.js), the lit one always.
    const pageKey = `projects ${ws?.id ?? ""}`, [d] = projectsDraw(rows, { paged: this.pagedFor(pageKey), pin: lit ?? null });
    const drawn = this.cutRows(d, d.rows.map((r) => (collapsed ? this.projectCell(r, t, lit === r.path) : this.projectRow(r, t, lit === r.path))), pageKey, t, collapsed);
    // workspace.jsonc doesn't read: say so, with the file a click away (floating, Files' one-file editor); the
    // Hide and Remove from workspace refuse until it's fixed, so the broken file is never written over.
    const file = ws.error ? `${ws.dir}/workspace.jsonc` : null;
    const broken = file ? [collapsed
      ? railCell(h_flex().id("projects-broken").w(RAIL_CELL).h(26).rounded(6).justify_center().items_center().cursor_pointer().text_color(t.blocked)
        .hover((s) => s.bg(t.hover)).tooltip(`workspace.jsonc has an error: ${ws.error}. Click to open it.`).on_click(() => openFloating(file).catch(() => {})).child("\u26a0"))
      : v_flex().id("projects-broken").px(8).pt(4).pb(6).gap(5).flex_none()
        .child(div().id("projects-broken-why").text_size(12).text_color(t.blocked).truncate().tooltip(`${tildePath(file)}: ${ws.error}`).child("workspace.jsonc has an error"))
        .child(h_flex().child(div().id("projects-broken-open").px(8).py(3).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground)
          .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => openFloating(file).catch(() => {})).child("Open workspace.jsonc")))] : [];
    // Every project hidden: Show folders, which opens Workspace settings on Projects (the root's button stays).
    const showAll = () => this.openSettings(ws);
    const none = rows.length || file ? [] : all.length
      ? [collapsed
        ? railCell(h_flex().id("projects-show").w(RAIL_CELL).h(26).rounded(6).justify_center().items_center().cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Every folder is hidden from Projects. Click to choose which to show").on_click(showAll)
          .child(svg("mods/ws-switcher/eye.svg").size(13)))
        : h_flex().px(8).h(PROJECT_ROW).flex_none().items_center().child(div().id("projects-show").text_size(12).text_color(t.muted).cursor_pointer()
          .hover((s) => s.text_color(t.foreground)).tooltip(`Every folder of ${ws.name} is hidden from Projects; the workspace menu, Agents and Specs still have them`)
          .on_click(showAll).child("Show folders"))]
      : collapsed ? [] : [div().px(8).h(PROJECT_ROW).flex_none().flex().items_center().text_size(12).text_color(t.dim).child("No projects yet")];
    const remote = this.grouped(t, collapsed, map, true);
    const at = lit ? d.rows.findIndex((r) => r.path === lit) : -1;
    this.activeAt = at < 0 ? -1 : at + linesAbove(d);
    const fails = collapsed ? 0 : d.rows.filter((r) => this.pullFail?.[r.path] && !this.missing?.has(r.path)).length;
    this.fitBlock(d.rows.length, this.remotePx + (remote.length ? 8 : 0) + (file && !collapsed ? 34 : 0) + fails * 48);
    return [...broken, ...drawn, ...none, ...(remote.length ? [div().h(8).flex_none()] : []), ...remote];
  }

  // Whether Projects is folded to its header now (never in the rail). A drag of the line under it decides that too: a
  // height that isn't what was asked, a second after, is where it was let go (mods see a drag's size only then).
  projFolded(collapsed) {
    if (collapsed) return false;
    const now = find(layout(), "spaces")?.size?.px ?? null;
    if (this.asked && now && Math.abs(now - this.asked.px) > 1 && Date.now() - this.asked.at > 1000) this.setFolded(foldedAt(now));
    return this.projFold;
  }
  setFolded(on) {
    if (this.projFold === on) return;
    this.projFold = on;
    localStorage.setItem("projects.folded", on ? "1" : "0");
  }
  // Fold: the rows fade out, then the next render resizes the block. Unfold: resized, then they fade in, a beat later
  // so they don't show cut.
  toggleProjects(cx) {
    if (this.folding) return;
    this.folding = true;
    this.rowsAlpha = 0;
    const flip = (cx) => {
      this.setFolded(!this.projFold);
      cx.notify();
      cx.timer.after(40, (cx) => { this.rowsAlpha = 1; this.folding = false; cx.notify(); });
    };
    if (this.projFold) { flip(cx); return; }
    cx.notify();
    cx.timer.after(FADE, flip);
  }
  // Folded: the header alone, however many rows it has. A drag that didn't open it goes back.
  foldBlock() {
    const node = find(layout(), "spaces");
    if (!node) return;
    const now = node.size?.px ?? null, want = blockPx({ folded: true }), at = Date.now();
    this.sizeHeld = null;
    this.activeAt = -1;
    if (now === want || (this.asked?.px === want && at - this.asked.at <= 1000)) { if (this.asked?.px !== want) this.asked = { px: want, at }; return; }
    this.asked = { px: want, at };
    run("layout.resize", { id: "spaces", px: want });
  }
  // What the folded header's ⚠ stands for: workspace.jsonc's error, and the machines Projects would show for a login
  // or a reconnect.
  foldNeeds(ws) {
    return foldedNeeds({ error: ws?.error ?? null, logins: this.machines.filter((m) => m.state === "needs_login").map((m) => m.name),
      rebuilt: [...new Set([...this.machines.filter((m) => this.rebuilt(m)).map((m) => m.name), ...Object.keys(this.reconnecting)])] });
  }

  // The block's height in layout px (projfacts.js blockPx): its rows, at most MAX_ROWS before it scrolls,
  // a taller height dragged by hand kept (localStorage "projects.dragged"), Agents left 90 px of the lists.
  // From render, as ws-chrome sizes the footer: each height is asked for once, so a clamp doesn't loop.
  fitBlock(rows, extra) {
    const node = find(layout(), "spaces");
    if (!node) return;
    const now = node.size?.px ?? null, at = Date.now();
    const own = Number(shared("sidebar.spaces.px")), agents = Number(shared("sidebar.agents.px"));
    const room = own > 0 && agents > 0 ? own + agents : null;
    if (this.dragged === undefined) { const d = Number(localStorage.getItem("projects.dragged")); this.dragged = d > 0 ? d : null; }
    // Not what was asked, a second after: dragged by hand, or clamped (the layout's min, a short window). Taller than
    // the rows need is kept as dragged; anything else stays as it is until the rows change (sizeHeld: not asked again,
    // so a clamp never loops).
    if (this.asked && now && Math.abs(now - this.asked.px) > 1 && at - this.asked.at > 1000) {
      const fit = blockPx({ rows, extra, room });
      this.dragged = now > fit ? now : null;
      if (this.dragged) localStorage.setItem("projects.dragged", String(this.dragged)); else localStorage.removeItem("projects.dragged");
      this.sizeHeld = blockPx({ rows, extra, dragged: this.dragged, room });
      this.asked = { px: now, at };
    }
    const want = blockPx({ rows, extra, dragged: this.dragged, room });
    if (this.sizeHeld != null && this.sizeHeld !== want) this.sizeHeld = null;
    if ((this.asked?.px === want || this.sizeHeld === want) && now) return;
    this.asked = { px: want, at };
    if (now !== want) run("layout.resize", { id: "spaces", px: want });
  }

  // Back to sharing the lists by weight (Scratch, All spaces): as tall as Agents' weight, as the layout has it.
  unfitBlock() {
    this.asked = null;
    const node = find(layout(), "spaces");
    if (!node?.size?.px || this.unfitAt && Date.now() - this.unfitAt < 1000) return;
    this.unfitAt = Date.now();
    run("layout.resize", { id: "spaces", weight: find(layout(), "agents")?.size?.weight ?? 1 });
  }

  // The New space dialog (ws-switcher's), for the shown workspace. In Scratch it has
  // only the name, and is what a plain click on the + opens too (ws-switcher's askScratch()).
  // Tall enough for its error line, and for its folder chips (the root and up to five folders, then
  // Choose…) where they wrap: about 7px a letter at 11.5px, 16px padding and a 6px gap each, in 424px.
  askNewSpace() {
    const ws = workspace();
    const picks = ws && !ws.scratch ? [ws.root, ...(ws.folders.length ? ws.folders : (ws.children ?? []).map((c) => `${ws.root}/${c}`))].filter(Boolean).slice(0, 6) : [];
    const labels = [...picks.map((f) => (f === ws.root ? `${base(f)} (root)` : base(f))), "Choose…"];
    let lines = 1, x = 0;
    for (const l of labels) { const w = 16 + 7 * l.length; if (x && x + w > 424) { lines++; x = 0; } x += w + 6; }
    openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: ws?.scratch ? 260 : 356 + 30 * (lines - 1),
      props: { dialog: "new-space", id: ws?.id ?? null, ...(ws?.scratch ? { scratch: true } : {}) } });
  }

  // A workspace with no spaces yet: its folders, each a click from a space.
  emptyWorkspace(ws, t, collapsed) {
    const folders = ws.scratch ? (shared("workspaces.scratch.folders") ?? []) : ws.folders.length ? ws.folders : ws.children.map((c) => `${ws.root}/${c}`);
    // name: a named scratch folder's, shown in place of the folder's and given to its space.
    const open = (id, label, folder, tip, name = null) => h_flex().id(id).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
      .text_size(12).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_click(() => run("space.new", { folder, ...(name ? { name } : {}) }))
      .when(collapsed, (el) => el.w(RAIL_CELL).justify_center().tooltip(tip).child(svg("mods/workspace-chrome/plus.svg").size(12)))
      .when(!collapsed, (el) => el.tooltip(tip).child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(label)));
    // The rail's one cell. In Scratch it names a new scratch space, as the + does.
    if (collapsed && ws.scratch) {
      return [railCell(h_flex().id("ws-open-root").h(28).w(RAIL_CELL).flex_none().justify_center().items_center().rounded(7)
        .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .tooltip("New scratch space").on_click(() => this.askNewSpace())
        .child(svg("mods/workspace-chrome/plus.svg").size(12)))];
    }
    if (collapsed) return [railCell(open("ws-open-root", "", ws.root || "~", `New space in ${ws.name}`))];
    return [
      div().px(8).pt(4).pb(6).text_size(12).text_color(t.dim).child(`No spaces in ${ws.name} yet.`),
      ...folders.slice(0, 12).map((f) => { const name = ws.scratch ? scratchName(f) : null; return open(`ws-open-${f}`, name ?? base(f), f, tildePath(f), name); }),
      ...(folders.length > 12 ? [div().px(8).pt(4).text_size(12).text_color(t.dim).child(`${folders.length - 12} more in the workspace menu`)] : []),
    ];
  }

  render(cx) {
    if (props()?.projectMenu) return this.popupMenu();
    if (this.dlg) return this.dlg.render(cx);
    this.queueCheck(cx);
    // A popup's ask (setShared re-renders every mod): taken from a timer, outside render.
    const asks = shared(ASKS), lastAsk = Array.isArray(asks) && asks.length ? asks[asks.length - 1]?.id : null;
    if (lastAsk && !this.asksDone.has(lastAsk) && !this.asksQueued && cx?.timer) {
      this.asksQueued = true;
      cx.timer.after(0, (cx) => { this.asksQueued = false; this.takeAsks(cx); });
    }
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const ws = workspace(), proj = projectsMode(ws);
    if (!proj) this.unfitBlock();
    const shut = proj && this.projFolded(collapsed);
    if (shut) this.foldBlock();
    const needs = shut ? this.foldNeeds(ws) : [], count = shut ? this.shownProjects(ws).length : 0;
    const list = shut ? [] : proj ? this.projectList(ws, t, collapsed, cwdByTab(panes())) : this.grouped(t, collapsed, cwdByTab(panes()));
    // Bring the shown space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find((p) => p.active)?.id;
    if (this.paging) { this.paging = false; this.revealed = active; this.revealedAt = this.activeAt; } // "Show 20 more": the list stays where it is
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      // Its own height, for the footer's fold (ws-chrome) to keep the line under Spaces put. In
      // the layout's px: on_size_change gives window px, so it's divided by the zoom.
      .on_size_change((size) => {
        const px = size.height / (Number(settings()?.zoom) || 1);
        if (Math.abs((shared("sidebar.spaces.px") ?? 0) - px) >= 0.5) setShared("sidebar.spaces.px", px);
      })
      .child(h_flex().h(31).flex_none().pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child(proj ? "Projects" : "Spaces"))
        // Folded: how many projects it holds, and a ⚠ when a hidden row waits for you (a click shows them).
        .when(count > 0, el => el.child(div().pl(6).child(String(count))))
        .when(needs.length > 0, el => el.child(div().id("project-needs").pl(6).text_color(t.blocked).cursor_pointer().tooltip(needs.join("\n"))
          .on_click((_e, cx) => this.toggleProjects(cx)).child("\u26a0")))
        .when(proj && !collapsed, el => el.child(h_flex().flex_1()))
        // Projects' Refresh: every repository fetched now (the 5-minute wait aside), turning while it runs.
        .when(proj && !collapsed && Boolean(this.isGit?.size), el => el.child(div().id("project-refresh").size(26).flex_none().flex().items_center().justify_center().rounded(6)
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(this.refreshingAll ? "Fetching\u2026" : "Fetch every project now")
          .on_click((_e, cx) => { if (!this.refreshingAll) this.refreshNow(this.projects(ws).map((r) => r.path), cx); })
          .child(this.refreshingAll ? svg("mods/ws-files/refresh.svg").size(13).spin(900) : svg("mods/ws-files/refresh.svg").size(13))))
        // Projects' Open root: the workspace's root in Files, when the root isn't a project row already (a hidden one
        // isn't). An agent in the root starts from the Agents header's + (ws-agents).
        .when(proj && !collapsed && Boolean(ws?.root) && !this.shownProjects(ws).some((r) => r.path === ws.root.replace(/\/+$/, "")), el => el
          .child(div().id("project-root").size(26).flex_none().flex().items_center().justify_center().rounded(6)
            .hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip(`Open ${tildePath(ws.root)} in Files. \u2325-click: beside the terminal`)
            .on_click((e) => this.openRoot(ws, Boolean(e?.modifiers?.alt)))
            .child(svg("mods/ws-files/folder.svg").size(13))))
        // The fold, always at the right end, as the footer's.
        .when(proj && !collapsed, el => el.child(div().id("project-fold").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(shut ? "Unfold Projects" : "Fold Projects")
          .on_click((_e, cx) => this.toggleProjects(cx))
          .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(12))))
        .when(!proj, el => el.child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .when(this.holding !== null, el => el.bg(t.selected))
          .tooltip(workspace()?.scratch ? "New scratch space" : `New space${workspace()?.root ? ` in ${tildePath(workspace().root)}` : ""}. Hold or right-click to name it and choose its folder`)
          // A click: a space in the workspace's root. Held for HOLD ms, or right-clicked:
          // ws-switcher's New space dialog. In Scratch a click opens it too: a scratch space
          // is named when it's made.
          // A press let go off the + sends it no mouse up: leaving it forgets the press, so no dialog
          // opens later and the next click is a click again.
          .on_hover((on, cx) => { if (!on && this.holding !== null) { this.holding = null; cx.notify(); } })
          .on_mouse_down("left", (_e, cx) => {
            this.held = false;
            const at = this.holding = Date.now();
            cx.notify();
            cx.timer.after(HOLD, (cx) => { if (this.holding === at) { this.holding = null; this.held = true; this.askNewSpace(); cx.notify(); } });
          })
          .on_mouse_up("left", (_e, cx) => {
            if (this.held) { this.held = false; this.holding = null; return; }
            if (this.holding === null) return;
            this.holding = null;
            cx.notify();
            if (workspace()?.scratch) this.askNewSpace();
            else run("space.new", workspace()?.root ? { folder: workspace().root } : {});
          })
          .on_mouse_down("right", () => { this.holding = null; this.askNewSpace(); })
          .child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      .when(!shut, el => el.child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(proj ? 8 : 14).opacity(this.rowsAlpha).transition("opacity", { duration: FADE, easing: "ease-out" }).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the shown space out.
        // Not the block's own new height after "Show 20 more" (pressSized): the list stays where it is.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0 && !pressSized(this.pressedAt)) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list)));
  }
}
