// ws-tabs: Herdr's `tabs` (0.1.14) for the workspaces layout. Changes:
// - no + in the tab bar: agents start from a Projects row's + (or the Agents panel's), a terminal opens in
//   the bottom terminal panel (below), and a workspace with no space has the empty block's buttons;
// - Views: every view that's on and fits where you are has a view tab before the terminals' tabs,
//   always, in a fixed order (views.js barViews()): the shown workspace's Board, Notes, Worktrees (not
//   in Scratch), History and Specs (where it's on for the workspace), then the shown space's Changes and
//   Files. A click shows it full size (it fills the work area, the layout's `screens` stack, the
//   switcher shows it: shared "workspaces.screen"); a click on the one shown goes back to the
//   terminals (the one shown has a × as the shown tab has, which closes it: back to the terminals, and the view
//   forgets what it showed, viewclose.js); ⌥ (Alt) with the click opens it beside the shown tab's terminals as a pane. Its
//   right-click (a popup of this mod, props.pillMenu): Open beside <tab>, only where a view can open
//   beside, and for Files Float as window (Files as a window over the terminals, always). Dragged onto a pane or a tab, it opens beside there; dropped in the bar, nothing (the order
//   is fixed). The bar only asks: the switcher's sidebar copy opens (shared "workspaces.view"). There's
//   no Beside button: a view shown full size moves into a pane by its right-click or a drag. The view tabs not shown are only
//   their icon only when all of them with their names and the tabs drawn wouldn't fit (each measured
//   once drawn: views.js foldViews()). There's no
//   Views button: "ws-tabs.views" (the palette's Views…) opens the Views menu (a popup of this mod,
//   props.viewsMenu) near the bar's right end, its rows as before (views.js menu()). The pins of
//   before (shared "workspaces.screens" and "workspaces.screens.space") are gone: the switcher clears
//   them when it starts;
// - commands for keys (keys.json), handled by any copy of this bar that's shown:
//   "ws-tabs.view/<view>" shows it full size, and goes back to the terminals when it's the one shown;
//   "ws-tabs.beside/<view>" opens it beside (views.js: viewCommand, besideCommand); "ws-tabs.views"
//   opens the Views menu, and closes it when it's open; "ws-tabs.switcher" opens the switcher's menu,
//   "ws-tabs.workspace-menu" its workspace menu (the gear's popup), and closes it when it's open,
//   "ws-tabs.workspace-prev" and "ws-tabs.workspace-next-active" ask the switcher to show the workspace
//   visited before, or the next one with a live agent (shared "workspaces.quick"),
//   "ws-tabs.workspace-cycle" and "ws-tabs.workspace-cycle-back" (Ctrl+Tab, Ctrl+Shift+Tab) open the switcher
//   cycling its Active rows, or step the open one (shared "workspaces.switcher.cycle"),
//   "ws-tabs.assistant" shows the assistant's page (ws-always) over what's shown, and goes back to that when it's shown,
//   "ws-tabs.inbox" shows Needs you (ws-inbox) full size, and goes back to the terminals when it's shown,
//   "ws-tabs.scratch-new" the New scratch space dialog, "ws-tabs.add-rule" the switcher's Add rule dialog for
//   the shown workspace, "ws-tabs.open-pr" the Open a pull request dialog for the focused agent's folder, or a
//   toast saying why it can't (agentpr.js, the Agents menu's Open PR… rule), "ws-tabs.settings/<section>" our Settings on that
//   section (these and the views are the command palette's entries, mod.json). A view whose add-on is
//   off, or anything the switcher does while it isn't running (shared "workspaces.switcher.alive" older
//   than 15 s: a sidebar hidden since Herdr started), answers with a toast instead (views.js askBlocker);
// - Notifications: a bell at the bar's right end (before the window's own buttons where
//   Herdr draws them), opens ws-notifications' list as a popup under it. It shows the switcher's count
//   (shared "workspaces.notifications.badge": red while anything needs you, blue for unread updates,
//   none at 0) and is gone while Notifications is off in Settings > Features; "ws-tabs.notifications"
//   (a key) opens the list, and closes it when it's open (shared "workspaces.notifications.open"); the
//   popup is opened at the list's most height (556) and fits what the list draws;
// - Run buttons (run.js, runfacts.js): before the bell (not in Scratch), the workspace's pinned buttons and
//   a ▶ in one outlined box. A button's click runs its command in a new tab named after it, in the bottom
//   terminal panel on this computer (drawer.js startRun(); a space on another machine: a tab there) (or shows its
//   running tab), its right-click has Stop, Restart, Run another, Edit…; the ▶ opens the Run menu
//   (props.runMenu) and New button…, a dialog of this mod (props.runDialog). Clicks ask the bar's main copy
//   (shared "workspaces.run.ask", takeRuns() on the move timer), which also watches the shown workspace's
//   folder for commands.json (Run.watchButtons(), shared "workspaces.run.buttons") and reads how runs
//   ended when its render sees one start, end or go (queueExitLook(), shared "workspaces.run.exits": a
//   failed one's red dot, cleared when its tab is focused); a command not allowed opens Allow & Run
//   (props.runAllow); no timer of their own. Short of room, the view tabs go icon-only first, then the
//   trailing pinned buttons fold into the ▶ (runfacts.js foldBar(), from widths as drawn), which has a red
//   or green dot for the buttons it holds; the Run menu's Move up / Move down (⌥↑ / ⌥↓) reorder
//   commands.json, which is the bar's order; the palette's Run… ("ws-tabs.run") and Add run button…
//   ("ws-tabs.run-add") open the Run menu and the New button dialog, or say in a toast there are none;
// - a zoomed tab says so with an "Unzoom" chip (Herdr's: " Z"); a click on it unzooms;
// - a view whose add-on is off in Settings > Features (shared "workspaces.settings", ws-agents reads
//   ~/.herdr/settings.jsonc into it) has no view tab and no row; turned on, its tab is back;
// - the side panel and its Expand are gone: an older build's state is undone here once more each
//   couple of seconds (the bar's main copy): the terminals' block (`main`) shown, an older workspaces
//   layout's `panel` and `panel-back` hidden, shared "workspaces.panel" and "workspaces.beside" and the
//   panel's per-space memory dropped.
// - brought over from Herdr 0.1.18's `tabs`: one tab per wheel notch or swipe (`wheel()`), a tab
//   Herdr named follows its agent's live title, else is its program's name (`cleanTitle()`,
//   `tabLabel()`: Herdr's `clean()` and `label()`), and the shown tab is scrolled into view (its index
//   counts the view tabs and the divider before the tabs; not while a view is shown full size);
// - a tab's cut name has a tooltip with the whole name; its name and icon come from its agent, else its
//   first terminal (not a view's pane), else its first pane;
// - the Views menu and a view tab's menu mark themselves open and closed (shared "workspaces.tabs.menu"),
//   as the bell's list and the + menu do: a click on the bell while its own menu is open closes it
//   (and the click that just closed it doesn't open it again), and a tooltip isn't drawn over its own
//   open menu;
// - the New scratch space dialog it opens ("ws-tabs.scratch-new") is modal
//   (`modal: true`): a click beside it doesn't close it.
// - drag and drop (dragfacts.js has the rules): a tab or a view tab pressed and moved 4 px is dragged
//   (shared "workspaces.drag", set once) and this mod's drag overlay opens (props.dragOverlay: a frameless
//   window over the whole app, kind "window"), which a pane's header (ws-pane) and an agent's row
//   (ws-agents) open too. Over the tab bar a 2 px line shows where a tab, a pane (a new tab there) or an
//   agent lands; a view tab over a tab lights that tab (it opens beside it there), and over the view
//   tabs does nothing (their order is fixed). Over the shown tab's panes, the pane's half where it would split lights (the
//   middle half swaps a pane with another of its tab); the panes' boxes come from their headers' (shared
//   "workspaces.pane.bounds"), the bar's own pills and tabs from where they were last drawn (this
//   module's GEO, shared by its copies: no shared state per pointer move). A ghost by the pointer names
//   what's dragged and what the drop does, in red when it can't. The overlay closes on release (and
//   drops), on a move with no button held, and on any press. A tab's single press still selects it,
//   and a double press renames it;
// - the move runner: the main copy of this bar takes a live terminal's move (shared "workspaces.move",
//   queued by the overlay, the pane header's Pop out and the split picker's Move tab here), one at a
//   time: the terminal is taken out of its pane (terminal.park), then given one beside the drop's pane
//   (terminal.keep right or down, then pane.swap for left and top) or a tab (terminal.keep, tab.move),
//   with its pane's or tab's name. A move that would close a space, cross machines or find its pane
//   gone is refused with a toast before anything is parked.
// - Hide agent tabs (Settings > Agents, Tab bar: "tabs" in ~/.herdr/settings.jsonc, through shared
//   "workspaces.settings"; tabfacts.js has the rules): a tab whose panes include an agent with a row in
//   the Agents list isn't drawn (barTabs()), on unless "tabs" is "all". While such a tab is shown no tab
//   is lit (its Agents row is), the shown-tab scroll and the drop lines count only the tabs drawn (a
//   drop on an empty strip makes a tab at the end; a tab dropped beside itself past a hidden one stays),
//   the wheel over the bar steps through the tabs drawn (stepTab()), and the tab keys still go through
//   every tab. An agent past a long Agents list's drawn rows (shared "workspaces.agents.undrawn",
//   ws-agents') keeps its tab; one folded away doesn't. With the sidebar or the Agents list hidden,
//   every tab is drawn.
// - an Antigravity tab nobody named shows its conversation's title (Antigravity sets no terminal title,
//   so the tab read "Antigravity"): ws-agents publishes the titles (shared "workspaces.agents.titles",
//   { address: title }) and tabLabel() takes its lead agent's (tabfacts.js withConversation(): a name the
//   person gave the tab wins, then a live title that says something); the tab's tooltip has it whole.
// - the bottom terminal panel (drawer.js, drawerfacts.js): this bar's main copy is its controller, since the
//   panel's own blocks start hidden and the sidebar can be hidden. "ws-tabs.terminal" (the palette's Toggle
//   bottom terminal, a key) and the status bar's Terminal ask it (shared "workspaces.terminal.ask"); it opens
//   the layout's `drawer` column on the shown workspace's live panel terminal (layout.set binds the
//   `drawer-term` block to it), starting a shell (hc run --keep, labelled ws.drawer=<bucket>, no space or
//   tab) when there's none, and hides it again (its terminals keep running). A render that sees the panel's
//   terminal gone queues a look that shows another of the workspace's, or hides the panel; the state goes in
//   shared "workspaces.terminal.state" for the status bar and the panel's header.
// - Back and Forward (nav.js, navfacts.js): two arrows at the bar's left end, outside the scrolling strip,
//   that retrace the shown workspace's visits (a pane that had the keyboard, a view shown full size), one list
//   per workspace for the window's life; the main copy's render notes the visits (Nav.observe()). An arrow with
//   nowhere to go is dimmed. "ws-tabs.back" and "ws-tabs.forward" do the same for keys, and the mouse's side
//   buttons (back, forward) for the mouse.
// With an older layout (its own bar over the screens, props.screens, and the Back row, props.back),
// that copy draws the same bar over a screen, and the Back row nothing.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, machines, terminals, agents, focused, exec, run, openOverlay, closeOverlay, theme, window, shared, setShared, props, layout, settings, keys, checking, nextCommand, notify } from "herdr";
import { DRAG, MOVE, BOUNDS, GAP, toBox, toPoint, farEnough, workBody, paneRects, paneAt, dropZone, zoneBox, stripSlot, itemAt, verdict, drainMoves, splitOf, swapsAfter, machineOf, lastOfSpace, paneName, ghostAt, ghostWidth } from "./dragfacts.js";
import { tabsMode, agentsListShown, hiddenTabs, isAgyAgent, isGenericAgyTitle, withConversation } from "./tabfacts.js";
import { holderTabIds, holderPlan, holderScreen, takesKeyboard } from "./holderfacts.js";
import * as Run from "./run.js";
import { askClose, closeTaken, CLOSE_WAIT } from "./viewclose.js";
import * as Drawer from "./drawer.js";
import * as Nav from "./nav.js";
import { agentFolder, focusedAgent, lookForPr, prOverlay, whyNot, workspaceFor, WAIT } from "./agentpr.js";
import { foldBar, foldRoom, paletteBlock, runButtonsOff } from "./runfacts.js";
import { askBlocker, VIEWS, isView, viewCommand, parseCommand, pushAsk, backName, canBeside, keyLabel, menu, menuRows, menuHeight, moveSel, barViews, pillTip, itemWidth, bellWidth, BELL_WIDTH, foldViews, stripWidth } from "./views.js";

// The holders (holderfacts.js) the bar copies keep: the spaces asked a holder for ({ spaceId: ms }) until
// it shows up, and when a copy last changed the document for them. Module state: one per source version,
// shared by the bar copy of every window, so two copies never ask a holder for the same space, and the
// document changes run once for them all.
const holderKeep = { asked: {}, at: 0, by: null };
// The holder upkeep runs off changes, not a poll: render (which reads spaces(), panes(), machines(),
// focused() and the screens state) queues one look (keepHolders()) on a timer, at most one every
// HOLDER_GAP ms. A space asked a holder that hasn't shown up is asked again after HOLDER_WAIT ms (one
// timer then). HOLDER_FALLBACK: a slow look while the window is shown and in front, for a change no render saw.
const HOLDER_GAP = 100;
const HOLDER_WAIT = 10000;
const HOLDER_FALLBACK = 15000;
// What a look goes by, as one string: a render with none of it changed (another mod's shared state, such
// as the 5 s alive stamps, re-renders every mod; a hover) queues no look.
const holderInputs = () => {
  const f = focused();
  return JSON.stringify([
    spaces().map((s) => [s.id, s.machine, s.active, (s.tabs ?? []).map((c) => [c.id, c.active, c.settled])]),
    panes().map((p) => [p.pane, p.tab, p.mod]),
    machines().map((m) => [m.name, m.layout]),
    [f?.pane, f?.terminal, f?.space, f?.tab],
    Boolean(shared("workspaces.screen")), find(layout(), "center")?.active ?? null,
  ]);
};

// Whether an add-on is on in Settings > Features (nothing known yet counts as on).
// Specs answers to its experiment (Settings > Experimental, off unless true); nothing known yet is on.
const featureOn = (key) => { const s = shared("workspaces.settings"); return key === "specs" ? !s || s.experimental?.specs === true : s?.features?.[key] !== false; };
const MENU_WIDTH = 300;
// Back and Forward at the bar's left end (nav.js): two 26px buttons, 2px apart, 5px before the view tabs.
const NAV_W = 26 + 2 + 26 + 5;
// Run buttons: a start is looked at again (Run.settleStarting()) at most this often while it starts.
const SETTLE_GAP = 400;
// …and a run started lately whose exit file has no code yet is read again this long after (Run.lookExits()).
const EXIT_AGAIN = 500;
// The bell's list (ws-notifications): its width, and the keys it and the switcher share.
const BELL_LIST_WIDTH = 392;
const BADGE = "workspaces.notifications.badge";
const BELL_OPEN = "workspaces.notifications.open";
// When a Views menu last closed on "ws-tabs.views" (module code is shared by this mod's copies), so the
// command toggles the menu instead of stacking a second one.
let menuClosedAt = 0;
// This mod's popups (the Views menu, a pill's menu): { overlay, which: "views" | "pill:<view>", at }
// while one is open, { overlay: null, which, closedAt } once it closed.
const TABS_MENU = "workspaces.tabs.menu";

// Herdr 0.1.18's `clean()`: drops a status glyph, keeps a leading bracket or quote.
const cleanTitle = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// Herdr 0.1.18's `label()`: a tab Herdr named (unnamed, or after its program) follows its agent's
// live title, as the agents list does; a name the person gave stays. An Antigravity agent's
// conversation title (`convs`, ws-agents' shared "workspaces.agents.titles") stands in for the live
// title it doesn't set.
function tabLabel(tab, lead, convs = shared("workspaces.agents.titles")) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  // Only while it's Antigravity that runs there (another agent may have followed it in the terminal).
  const conv = isAgyAgent(lead) && typeof convs?.[lead.terminal] === "string" ? convs[lead.terminal] : null;
  const live = cleanTitle(lead.title);
  // cleanTitle() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key
    && !(conv && isGenericAgyTitle(live));
  return withConversation((tab.name === prog || !tab.named) && telling ? live : base, { named: tab.named, name: tab.name, prog, telling, conv });
}

// The tabs the bar draws in a space: with Hide agent tabs (Settings > Agents, "tabs") and the Agents
// list in sight, a tab with an agent that has a row there is left out (tabfacts.js; ws-agents says which
// agents a fold leaves without one); else every tab. The tab keys (tab.next, tab.prev) still go through
// every tab; the wheel over the bar only through the ones drawn (wheel()).
// The space's holder (ws-empty-space's hidden tab, holderfacts.js) is never drawn, nor stepped to.
const barTabs = (space, root = layout()) => {
  const hidden = hiddenTabs(agents(), { mode: tabsMode(shared("workspaces.settings")), listShown: agentsListShown(root), undrawn: shared("workspaces.agents.undrawn") });
  const holders = holderTabIds(panes());
  return (space?.tabs ?? []).filter((c) => !hidden.has(c.id) && !holders.has(c.id));
};

// The pane a tab's name and icon come from: its agent's, else its first terminal (a view dragged to the
// tab's first place doesn't name it), else its first.
const leadOf = (c) => panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id && p.terminal) ?? panes().find(p => p.tab === c.id);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Where things stand, for the bar and its popups: the shown workspace (its def), the shown space
// (null while the workspace has none and Herdr shows another's), the shown tab, the view shown.
function here() {
  const ws = shared("workspaces.active") ?? null;
  const def = ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null : null;
  const covered = Boolean(shared("workspaces.covered"));
  const space = covered ? null : spaces().find((p) => p.active) ?? null;
  const tab = (space?.tabs ?? []).find((c) => c.active) ?? null;
  return { ws, def, covered, space, tab, scr: shared("workspaces.screen") ?? null };
}

// Whether the view shown full size is this one (a space's view: in this space; pinned to a project's folder with no
// space, while the workspace has none of its own: space null).
const isShown = (scr, key, ws, space) => Boolean(scr) && scr.screen === key
  && (isView(key) && VIEWS[key].space ? (scr.space ?? null) === (space?.id ?? null) : (scr.ws ?? null) === (ws ?? null));

// Whether Specs is on for a workspace: its workspace.jsonc has a "decisions" block that isn't "on": false (defs.js `specs`).
const specsHere = (ws) => (shared("workspaces.defs") ?? []).find((d) => d.id === ws)?.specs === true;
// Whether a view can never open beside in workspace `ws`: Specs while it's off there (its tab is the
// screen that turns it on, full size; asked beside, ask() would only toggle it closed). So its tab has
// no right-click menu, ⌥-click is a plain click and a drag of it drops nowhere.
const fullOnly = (key, ws) => key === "specs" && !specsHere(ws);
// The red dot on the Specs pill: a review's Goes against that is still the latest for its pull request
// (shared "workspaces.specs.alert", set by the switcher's tick).
const specsAlert = (ws) => Number(shared("workspaces.specs.alert")?.[ws]?.against) > 0;

// The view tabs here (views.js barViews()): the workspace's (All spaces: History), then this space's.
// Specs where it's off for the workspace has one only while it's the one shown (the screen that turns
// it on), and so do Changes and Files where Herdr's panels leave them out. space: null while the
// workspace has no space of its own (covered).
function viewsHere(root, ws, space) {
  const def = ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null : null;
  const scr = shared("workspaces.screen") ?? null;
  return barViews({
    ws: ws ? { scratch: Boolean(def?.scratch), specs: specsHere(ws) } : null, space, covered: Boolean(shared("workspaces.covered")),
    on: featureOn, has: (k) => Boolean(find(root, `screen-${k}`)), panels: shared("workspace.panels"),
    shown: isView(scr?.screen) && isShown(scr, scr.screen, ws, space) ? scr.screen : null,
  });
}

// A toast saying why something asked can't be done (views.js askBlocker), once a second at most: every
// shown copy of the bar gets a key's command.
const toldAt = {};
const tell = (b) => {
  if (!b || Date.now() - (toldAt[b.title] ?? 0) < 1000) return;
  toldAt[b.title] = Date.now();
  notify({ title: b.title, body: b.body, level: "info", ...(b.action ? { action: b.action } : {}) });
};
// A command this bar does itself (the palette's Switch workspace…, New scratch space…, a Settings
// section): done once, though every shown copy of the bar gets it. within: how long the copies' copies of it
// count as the same press (Previous and Next active workspace take 50 ms, so a quick second press still counts).
const doneAt = {};
const once = (text, within = 300) => { if (Date.now() - (doneAt[text] ?? 0) < within) return false; doneAt[text] = Date.now(); return true; };
const ALIVE = "workspaces.switcher.alive";

// Open PR… for the focused agent (agentpr.js): Changes' dialog, or one line saying why not. One look at a time,
// so a second press while GitHub answers opens no second dialog. Gone elsewhere meanwhile (stayed()): no dialog.
let prLooking = 0;
async function openPr(cx) {
  if (Date.now() - prLooking < WAIT) return;
  const a = focusedAgent(focused(), agents(), terminals());
  const folder = agentFolder(a, panes(), terminals());
  if (!folder) return tell({ title: whyNot({ why: !a ? "noagent" : a.address.includes("/") ? "machine" : "norepo" }) });
  prLooking = Date.now();
  const io = { exec, shared, setShared, focused, now: Date.now, pause: (ms) => pause(cx, ms) };
  const look = lookForPr(folder, io, { again: true });
  const r = await look.first.catch(() => ({ ok: false }));
  prLooking = 0;
  if (r.ok) { if (await look.stayed()) openOverlay(prOverlay(r, workspaceFor(a.space, shared))); }
  else tell({ title: whyNot(r) });
  await look.rest.catch(() => null); // a late answer is kept for the next look
}

// An ask for the switcher's sidebar copy, which opens views (a popup's tasks end when it closes).
// beside: as a pane; toggle: full size, or back to the terminals when it's the one shown; move:
// beside, and the view shown full size goes back to the terminals (its tab stays). One whose add-on
// is off, or that the switcher isn't running to do, says so in a toast instead of waiting unseen.
// Asks go on a short list (views.js pushAsk), so two close together are both done.
// A drop's ask also says where (extra: targetPane, edge or direction, targetTab, closePane, popout).
let asked = 0;
const ask = (key, { beside = false, toggle = false, move = false, ...extra } = {}) => {
  const now = Date.now();
  // Specs off for the shown workspace opens full size, on the screen that turns it on (a pane beside
  // a terminal would only say it's off), as its Views row does.
  if (key === "specs" && beside && !specsHere(shared("workspaces.active") ?? null)) { beside = false; move = false; toggle = true; }
  const blocked = askBlocker(key, { on: featureOn, alive: shared(ALIVE), now });
  if (blocked) { tell(blocked); return; }
  setShared("workspaces.view", pushAsk(shared("workspaces.view"), { key, beside, toggle, move, ...extra }, now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
};

// Where the bar's things were last drawn (layout px), for the drag overlay: the bar, its scrolling strip,
// each tab and pill. Module code is shared by this mod's copies, so the bar's copy writes and the
// overlay's reads, with no shared state written per pointer move.
const GEO = { bar: null, strip: null, tabs: new Map(), pills: new Map() };
// The moves this mod's copies have taken (shared "workspaces.move"), so two copies never both run one.
let movesSeen = null;
const LEDGER_KEY = "workspaces.beside.panes";
// A color with this alpha ("2e"), whatever alpha it had.
const alpha = (c, a) => (typeof c === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + a : c);
// A unique id for a drag.
const dragId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
// The overlay that draws a drag and drops it: a frameless window over the whole app.
const openDragOverlay = (id) => openOverlay({ mod: "ws-tabs", kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 }, props: { dragOverlay: id } });
// Waits in a task (a timer of its own).
const pause = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
async function waitFor(cx, test, ms) {
  const end = Date.now() + ms;
  for (;;) { const v = test(); if (v || Date.now() >= end) return v; await pause(cx, 40); }
}
// An app command through herdr-app, which answers (run() answers nothing in a mod).
async function doCommand(name, args) {
  const r = await exec("herdr-app", ["do", name, JSON.stringify(args)]);
  let out = {};
  try { out = JSON.parse(r.stdout || "{}"); } catch { /* not JSON */ }
  if (r.code !== 0 || out?.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `${name} failed`);
  return out;
}

// The panes of the view kind open in this tab (the switcher's ledger, shared "workspaces.beside.panes").
function panesIn(tab, ws) {
  const ledger = shared("workspaces.beside.panes") ?? {};
  return [...new Set(panes().filter((p) => p.tab === tab?.id && ledger[p.pane]
    && ((isView(ledger[p.pane].screen) && VIEWS[ledger[p.pane].screen].space) || (ledger[p.pane].ws ?? null) === (ws ?? null))).map((p) => ledger[p.pane].screen))];
}

// The bottom right of an element a mouse event reports (its bounds), or null.
function corner(bounds) {
  if (!bounds) return null;
  const x = bounds.origin?.x ?? bounds.x ?? bounds.left, y = bounds.origin?.y ?? bounds.y ?? bounds.top;
  const w = bounds.size?.width ?? bounds.width ?? (bounds.right != null ? bounds.right - x : null);
  const h = bounds.size?.height ?? bounds.height ?? (bounds.bottom != null ? bounds.bottom - y : null);
  return [x, y, w, h].every((n) => typeof n === "number" && isFinite(n)) ? { right: x + w, bottom: y + h } : null;
}

export default class Tabs extends View {
  init(_props, cx) {
    const p = props() ?? {};
    // The drag overlay: follows the pointer until the release; closes itself once its drag is over.
    if (p.dragOverlay) {
      // Where the pointer was when the drag started, so the ghost shows on the first frame.
      const d = shared(DRAG);
      this.pos = d?.id === p.dragOverlay ? d.pos ?? null : null;
      this.win = null; this.done = false;
      if (!checking()) cx.timer.every(400, () => { if (shared(DRAG)?.id !== p.dragOverlay) this.finish(); });
      return;
    }
    // Run buttons (run.js): the Run menu and a button's menu (popups, as the Views menu), and the New /
    // Edit button dialog. They take the keyboard.
    if (p.runMenu || p.runItem) {
      this.handle = cx.focus_handle(); this.handle.focus(); this.sel = null; this.drill = null;
      // Which of ⌥↑ / ⌥↓ Herdr leaves free for Move up / Move down: read once here, not in render.
      this.altFree = p.runMenu ? Run.altKeysFree() : null;
      if (!checking()) setShared(TABS_MENU, { overlay: p.overlay ?? null, which: p.runMenu ? "run" : `run:${p.runItem.id}`, at: Date.now() });
      return;
    }
    if (p.runDialog) {
      this.handle = cx.focus_handle(); this.handle.focus();
      Run.initDialog(this, cx);
      return;
    }
    if (p.runAllow) {
      this.handle = cx.focus_handle(); this.handle.focus();
      Run.initAllow(this);
      return;
    }
    // The Views menu and a pill's right-click menu (popups) take the keyboard: arrows, Enter, Esc.
    if (p.viewsMenu || p.pillMenu) {
      this.handle = cx.focus_handle(); this.handle.focus(); this.sel = null;
      if (!checking()) setShared(TABS_MENU, { overlay: p.overlay ?? null, which: p.viewsMenu ? "views" : `pill:${p.pillMenu.key}`, at: Date.now() });
      // "ws-tabs.views" again while the Views menu is open (a key): it closes, and says so, so the bar
      // (which gets the command too) doesn't open another.
      if (p.viewsMenu && !checking()) cx.spawn(async () => {
        for (;;) if (await nextCommand() === "views") { menuClosedAt = Date.now(); closeOverlay(props().overlay); return; }
      });
      return;
    }
    if (p.back) return; // an older layout's Back row: hidden, nothing to do
    this.press = null;
    this.scroll = ScrollHandle.new();
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    // An "open" mark older than this copy is from before a crash or a restart: no list is open.
    this.startedAt = Date.now();
    if (checking()) return;
    // Keys: every copy of the bar takes them (only a shown one is handed them).
    cx.spawn(async (cx) => {
      for (;;) {
        const text = await nextCommand();
        // The menu: opened a moment later, and only if an open one didn't just close on the same command.
        // Again before it opened: the two cancel out (a toggle pressed twice).
        if (text === "views") {
          if (this.menuPending) { this.menuPending = null; continue; }
          const at = Date.now(), mine = { at };
          this.menuPending = mine;
          cx.timer.after(120, () => {
            if (this.menuPending !== mine) return;
            this.menuPending = null;
            if (menuClosedAt < at - 50) this.openMenu();
          });
          continue;
        }
        // The palette's (or a key's) Switch workspace…, Workspace menu… and New scratch space…: the
        // switcher's menus and dialog, opened from here; with the switcher not running, a toast says to
        // show the sidebar.
        if (text === "switcher" || text === "workspace-menu" || text === "scratch-new") {
          if (!once(text)) continue;
          const blocked = askBlocker(text, { alive: shared(ALIVE), now: Date.now() });
          if (blocked) tell(blocked);
          else if (text === "switcher") this.openSwitcher();
          else if (text === "workspace-menu") this.openSwitcher(true);
          else openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: 260,
            props: { dialog: "new-space", id: (shared("workspaces.defs") ?? []).find((d) => d.scratch && !d.error)?.id ?? null, scratch: true } });
          continue;
        }
        // The palette's (or a key's) Previous workspace and Next active workspace: an ask for the switcher's
        // sidebar copy, which knows the visits and picks the workspace (shared "workspaces.quick", its
        // quickSwitch()); with the switcher not running, the same toast as Switch workspace….
        if (text === "workspace-prev" || text === "workspace-next-active") {
          if (!once(text, 50)) continue;
          const now = Date.now(), blocked = askBlocker(text, { alive: shared(ALIVE), now });
          if (blocked) { tell(blocked); continue; }
          setShared("workspaces.quick", pushAsk(shared("workspaces.quick"), { key: text === "workspace-prev" ? "prev" : "next-active" },
            now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
          continue;
        }
        // Ctrl+Tab / Ctrl+Shift+Tab (bound in keys.json): ⌘-Tab over the switcher's Active rows. The first press
        // opens the switcher with the next (or, back, the last) Active row lit; a press while it's open steps the lit
        // row (shared "workspaces.switcher.cycle", which the open menu follows); letting go of Ctrl goes there (the
        // menu's own on_modifiers_changed). With the switcher not running, the same toast as Switch workspace….
        if (text === "workspace-cycle" || text === "workspace-cycle-back") {
          if (!once(text, 40)) continue;
          const now = Date.now(), blocked = askBlocker(text, { alive: shared(ALIVE), now });
          if (blocked) { tell(blocked); continue; }
          const dir = text === "workspace-cycle" ? 1 : -1, m = shared("workspaces.switcher.menu");
          const up = Boolean(m?.overlay) && (m.at ?? 0) >= this.startedAt && (m.which ?? "switcher") === "switcher";
          if (up) setShared("workspaces.switcher.cycle", { dir, at: now, id: `${now}-${++asked}` });
          else this.openSwitcher(false, dir);
          continue;
        }
        // The palette's Add workspace rule…: the switcher's Add rule dialog for the shown workspace (All
        // workspaces only, outside one). The dialog writes the file itself, so it opens with the sidebar hidden too.
        if (text === "add-rule") {
          if (!once(text)) continue;
          openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: 420, props: { dialog: "rule", id: shared("workspaces.active") ?? null } });
          continue;
        }
        // The palette's Open PR…: the Agents menu's row for the agent that has the keyboard.
        if (text === "open-pr") { if (once(text)) cx.spawn(async (cx) => openPr(cx)); continue; }
        // A Settings section ("settings/features"): our Settings window on it, the way the + menu's
        // Choose agents… opens it, so it works with the sidebar hidden too. mod.open toggles: when the
        // window was open it closed it, and the section is still waiting, so it's opened again.
        if (/^settings\/[a-z-]+$/.test(text)) {
          if (!once(text)) continue;
          const at = Date.now();
          setShared("workspaces.settings.section", { id: text.slice("settings/".length), at });
          run("mod.open", { name: "ws-settings" });
          cx.timer.after(400, () => { if (shared("workspaces.settings.section")?.at === at) run("mod.open", { name: "ws-settings" }); });
          continue;
        }
        // The bell's list: closed when it's open, else opened (the same way as the Views menu, so a
        // key pressed twice quickly cancels out). Off in Settings > Features: a toast says so.
        if (text === "notifications" && !featureOn("notifications")) { tell(askBlocker("notifications", { on: featureOn, needsSwitcher: false })); continue; }
        if (text === "notifications") {
          if (this.bellPending) { this.bellPending = null; continue; }
          const at = Date.now(), mine = { at };
          this.bellPending = mine;
          cx.timer.after(120, () => {
            if (this.bellPending !== mine) return;
            this.bellPending = null;
            this.bellBounds = null;
            this.openBell();
          });
          continue;
        }
        // The palette's Show Needs you: the switcher shows it full size (again: back to the terminals); with
        // Notifications off, or the switcher not running, a toast says so (ask()).
        if (text === "inbox") { if (once(text)) ask("inbox", { toggle: true }); continue; }
        // The palette's Show assistant (or its key): the assistant's page over what this window shows, and again back to
        // it. Without an assistant the switcher says how to make one.
        if (text === "assistant") { if (once(text, 50)) ask("assistant", { toggle: true }); continue; }
        // The palette's Toggle bottom terminal (or its key): an ask the main copy does (drawer.js), so it
        // works with the sidebar hidden and before the panel's own header ever showed.
        if (text === "terminal") { if (once(text)) Drawer.ask("toggle"); continue; }
        // Back and Forward (nav.js), for keys: as the arrows at the bar's left end. A quick second press
        // still counts, as Previous workspace's does.
        if (text === "back" || text === "forward") { if (once(text, 50)) Nav.go(text === "back" ? -1 : 1, cx, featureOn); continue; }
        // The palette's Run… (the Run menu, closed when it's open) and Add run button… (the New button
        // dialog), for the shown workspace; where there are no run buttons (Scratch, All spaces), a toast
        // says so (runfacts.js paletteBlock()).
        if (text === "run" || text === "run-add") {
          if (!once(text)) continue;
          const { ws, def } = here();
          const blocked = paletteBlock(text === "run" ? "run" : "add", def, Run.buttonsOf(ws), window()?.platform);
          if (blocked) tell(blocked);
          else if (text === "run") this.openRun(ws, { fromKey: true });
          else Run.openDialog(ws);
          continue;
        }
        const c = parseCommand(text);
        if (c) ask(c.key, { beside: c.beside, toggle: !c.beside });
      }
    });
    if (p.screens) return;
    // Live terminals' moves: taken here, one at a time (runMoves()).
    movesSeen ??= drainMoves(shared(MOVE), [], Date.now()).seen;
    this.moveQueue = [];
    // The bottom terminal panel (drawer.js): its asks are taken on the same timer, one at a time.
    this.drawerQueue = [];
    this.drawerBusy = false;
    this.queueDrawerLook = (cx) => this.queueDrawer(cx);
    cx.timer.after(3100, (cx) => this.queueDrawer(cx));
    cx.timer.every(100, (cx) => this.takeMoves(cx));
    // Run buttons (run.js), this main copy: what a click asked is done by the move timer above
    // (takeMoves() calls takeRuns()), one at a time. No timer of their own: render queues a look when the
    // shown workspace changed (Run.watchButtons(): watchFolder on its folder) and, only while a run is
    // starting, a one-shot settle (queueSettle()).
    // Off on Windows (runButtonsOff()): no queue, so nothing is watched, settled or run there.
    if (!checking() && !runButtonsOff(window()?.platform)) this.runQueue = [];
    if (!checking()) {
      this.holderQueued = false;
      this.holderAt = 0;
      cx.timer.every(HOLDER_FALLBACK, (cx) => {
        const win = window();
        if (win?.visible === false || !win?.active) return;
        this.queueHolders(cx);
      });
    }
    // The side panel and Expand are gone: what they left (the panel's memory per space, and any
    // hidden terminals) is undone now and then, so nothing can hide the terminals again.
    localStorage.removeItem("panels");
    localStorage.removeItem("panelHeld");
    this.undoPanel();
    cx.timer.every(2000, () => this.undoPanel());
  }

  // The holders (holderfacts.js): every space keeps one hidden ws-empty-space tab, so closing its last
  // terminal (×, Cmd+W, the pane ×, Cmd+Shift+W, `exit`) leaves it open on its empty screen. Kept here, by
  // the bar copy every workspaces window has in its work column, not by the switcher's sidebar, which can
  // be hidden since Herdr started. No poll: a look runs after a render (queueHolders()), so only when
  // something it reads changed. Each look, this window: a holder Herdr shows while its space has other
  // tabs gives way (a closed tab can hand it the selection), and an empty screen coming up takes the
  // keyboard when the keyboard was in that space's work area at the look before (or comes back to it
  // from a full-size screen). Then, from one fresh read of holderPlan(): this window's settling, and what
  // changes the document (a holder for each space of this computer once its layout is ready, kept last,
  // extras closed) once across copies and windows.
  // From render: queues one look on a timer (render may not run commands), however many renders, and
  // at most one look every HOLDER_GAP (a terminal retitling itself or a drag re-renders often).
  queueHolders(cx) {
    if (this.holderQueued || !cx?.timer) return;
    this.holderQueued = true;
    cx.timer.after(Math.max(0, HOLDER_GAP - (Date.now() - this.holderAt)), (cx) => { this.holderQueued = false; this.keepHolders(cx); });
  }

  keepHolders(cx) {
    this.holderAt = Date.now();
    const ps = panes(), sp = spaces();
    const scr = holderScreen(sp, ps);
    if (scr.show) run("tab.select", { id: scr.show });
    if (scr.alone) {
      const screens = Boolean(shared("workspaces.screen")) || find(layout(), "center")?.active === "screens";
      const key = `${scr.holder.id}${screens ? ":screens" : ""}`;
      if (this.holderKey !== key) {
        const back = this.holderKey === `${scr.holder.id}:screens`;
        this.holderKey = key;
        if (!screens && (back || takesKeyboard({ was: this.lastFocus, spaceId: scr.space.id, screens }))) run("ws-empty-space.focus");
      }
    } else {
      this.holderKey = null;
      this.lastFocus = focused() ?? null;
    }
    // Settling is per screen: each window's copy at its own looks. What changes Herdr's document (a new
    // holder, an extra closed, one moved last, a split holder pane closed): once across them all. Another
    // window's copy that just did it saw the same document; this one looks again once its gap is over.
    const now = Date.now();
    const plan = holderPlan({ spaces: sp, panes: ps, machines: machines(), asked: holderKeep.asked, now, wait: HOLDER_WAIT });
    for (const id of plan.unsettle) run("tab.unsettle", { id }); // before its holder pane goes
    for (const id of plan.settle) run("tab.settle", { id });
    if (holderKeep.by !== this && now - holderKeep.at < HOLDER_GAP && now >= holderKeep.at) {
      cx.timer.after(HOLDER_GAP - (now - holderKeep.at) + 10, (cx) => this.queueHolders(cx));
      return;
    }
    holderKeep.at = now;
    holderKeep.by = this;
    holderKeep.asked = plan.asked;
    for (const pane of plan.unsplit) run("pane.close", { pane });
    for (const id of plan.close) run("tab.close", { id, confirmed: true });
    for (const space of plan.create) run("tab.new", { space, mod: "ws-empty-space", props: { space }, focus: false });
    for (const m of plan.move) run("tab.move", m);
    // A holder asked for shows up in spaces() and panes(), which re-renders; one that never does is
    // asked again once HOLDER_WAIT is over, so look again then.
    if (plan.create.length) cx.timer.after(HOLDER_WAIT + 20, (cx) => this.queueHolders(cx));
  }

  async close() {
    const p = props() ?? {};
    if (p.dragOverlay) { if (shared(DRAG)?.id === p.dragOverlay) setShared(DRAG, null); return; }
    if (!p.viewsMenu && !p.pillMenu && !p.runMenu && !p.runItem) return;
    const o = shared(TABS_MENU);
    if (!o || o.overlay === (p.overlay ?? null)) setShared(TABS_MENU, { ...(o ?? {}), overlay: null, closedAt: Date.now() });
  }

  // ---- the view tabs

  // A view tab's click: full size, or back to the terminals when it's the one shown; with ⌥ (Alt), beside
  // the shown tab where a view can open beside (elsewhere, full size). The switcher opens it, so with the
  // sidebar hidden since Herdr started a toast says to show it (ask()).
  viewClick(key, alt) {
    const { ws, covered, space } = here();
    const aside = alt && canBeside(space, covered, panes()) && !fullOnly(key, ws);
    ask(key, { beside: aside, toggle: !aside });
  }

  // The shown view tab's ×: the view is asked to close (viewclose.js): its full-size copy forgets what it showed
  // (Files asks first over unsaved edits) and goes back to the terminals. Taken by no copy in CLOSE_WAIT ms, the
  // view is hidden as a click on its tab hides it, while it's still the one shown.
  closeView(key, cx) {
    const a = askClose(key);
    cx?.timer?.after(CLOSE_WAIT, () => { if (!closeTaken(a) && shared("workspaces.screen")?.screen === key) ask(key, { toggle: true }); });
  }

  // A view tab's right-click: its menu (Open beside <tab>) only where a view can open beside, and not for
  // Specs while it's off for the workspace (fullOnly()); else there'd be nothing in it, and nothing opens.
  // Files' always has Float as window (where it has a space: its tab is there only then).
  viewMenu(key) {
    const { ws, covered, space } = here();
    const beside = canBeside(space, covered, panes()) && !fullOnly(key, ws), float = key === "files" && Boolean(space) && !covered;
    const rows = Number(beside) + Number(float);
    if (rows) openOverlay({ mod: "ws-tabs", kind: "popup", width: 230, height: 10 + 24 + 31 * rows, props: { pillMenu: { key } } });
  }

  // ---- run buttons (run.js)

  // Asks from clicks (the bar, the Run menu, a button's menu), done in order.
  takeRuns(cx) {
    // Stop and Restart (seconds of grace) run in a task of their own, so they hold nothing up (Run.offQueue()).
    for (const a of Run.takeAsks()) {
      if (Run.offQueue(a)) cx.spawn(async (cx) => { await Run.doAsk(a, cx, this).catch((e) => notify({ title: String(e?.message ?? e), level: "warning" })); cx.notify(); });
      else this.runQueue.push(a);
    }
    if (this.runBusy || !this.runQueue.length) return;
    this.runBusy = true;
    cx.spawn(async (cx) => {
      while (this.runQueue.length) await Run.doAsk(this.runQueue.shift(), cx, this).catch((e) => notify({ title: String(e?.message ?? e), level: "warning" }));
      this.runBusy = false;
      // A start was made: settle it from here too, so it ends even while the window isn't drawn.
      if (Object.keys(shared(Run.STARTING) ?? {}).length) this.queueSettle(cx);
      cx.notify();
    });
  }

  // From render (the main copy): the shown workspace changed, so its buttons are read and watched (one
  // timer, not render: render may not start work); and while a run is starting, one settle at most
  // every SETTLE_GAP, armed again from its own timer while starts remain (Run.settleStarting()), and
  // also armed by takeRuns() after a start. A run's command starting or ending needs no timer: the
  // core's foreground events change terminals(), which draws the bar again.
  queueRunLook(cx, ws) {
    if (this.runWsQueued === ws || (this.runWatch?.ws ?? null) === ws || !cx?.timer) return;
    this.runWsQueued = ws;
    cx.timer.after(0, (cx) => { this.runWsQueued = undefined; Run.watchButtons(this, ws, cx); });
  }
  // How runs ended (Run.lookExits()): queued when render sees a run start, end or go (Run.exitKey()), one
  // look at a time, coalesced; looked at again once, EXIT_AGAIN later, while a run started lately has no
  // code yet. A failed run's tab that gets the focus is seen (Run.ackExit()), queued the same way.
  queueExitLook(cx, delay = 0) {
    if (this.exitQueued || !cx?.timer) { if (this.exitQueued) this.exitDirty = true; return; }
    this.exitQueued = true;
    cx.timer.after(delay, (cx) => cx.spawn(async (cx) => {
      let again = false;
      try { again = await Run.lookExits(); } catch { /* the next change looks again */ } finally { this.exitQueued = false; }
      const dirty = this.exitDirty; this.exitDirty = false;
      if (dirty || again) this.queueExitLook(cx, dirty ? 0 : EXIT_AGAIN);
    }));
  }
  queueAck(cx, terminal) {
    if (!cx?.timer) return;
    cx.timer.after(0, (cx) => cx.spawn(async () => { await Run.ackExit(terminal).catch(() => null); }));
  }
  queueSettle(cx) {
    if (this.settleQueued || !cx?.timer) return;
    this.settleQueued = true;
    cx.timer.after(SETTLE_GAP, (cx) => cx.spawn(async (cx) => {
      try { await Run.settleStarting(); } catch { /* armed again below while starts remain */ } finally { this.settleQueued = false; }
      if (Object.keys(shared(Run.STARTING) ?? {}).length) this.queueSettle(cx);
    }));
  }

  // The Run menu, under the ▶, its right edge on the ▶'s (as the bell's list). Open already: it closes.
  // fromKey (the palette's Run…): under where the ▶ was last seen (this.playBounds), else under the bar's
  // right end, left of the bell, as the Views menu places itself.
  openRun(ws, { fromKey = false } = {}) {
    const o = shared(TABS_MENU);
    if (o?.overlay && o.which === "run" && (o.at ?? 0) >= (this.startedAt ?? 0)) { closeOverlay(o.overlay); setShared(TABS_MENU, { ...o, overlay: null, closedAt: Date.now() }); return; }
    if (o?.which === "run" && Date.now() - (o?.closedAt ?? 0) < 300) return;
    const c = corner(fromKey ? this.playBounds : this.runBounds);
    let at = c ? { x: Math.max(0, c.right - Run.MENU_W), y: c.bottom + 6 } : "pointer";
    if (!c && fromKey && this.width > 0) {
      const root = layout(), sidebar = find(root, "sidebar"), w = window(), zoom = settings().zoom || 1;
      const left = sidebar && !sidebar.hidden ? sidebar.size?.px ?? 0 : 0;
      const bell = featureOn("notifications") ? 3 + BELL_WIDTH : 0;
      at = { x: Math.max(0, (left + this.width / zoom - 10 - (w?.buttons ? 3 * 29 : 0) - bell - Run.MENU_W) * zoom), y: ((find(root, "tabs")?.size?.px ?? 42) - 4) * zoom };
    }
    openOverlay({ mod: "ws-tabs", kind: "popup", width: Run.MENU_W, height: Run.menuHeight(ws), at, props: { runMenu: { ws } } });
  }

  // ---- the bottom terminal panel (drawer.js; this bar's main copy)

  // From render, when what a look goes by changed (Drawer.lookKey()): one look on a timer, coalesced. The
  // core's terminals count as known once any is listed, or 3 s after this copy started (a look before
  // that could take the panel's own terminal for gone).
  queueDrawer(cx) {
    if (!cx?.timer) return;
    if (this.drawerQueued) { this.drawerDirty = true; return; }
    this.drawerQueued = true;
    cx.timer.after(0, (cx) => cx.spawn(async (cx) => {
      const ready = terminals().length > 0 || Date.now() - this.startedAt > 3000;
      try { await Drawer.look(this, cx, ready); } catch { /* the next change looks again */ } finally { this.drawerQueued = false; }
      if (this.drawerDirty) { this.drawerDirty = false; this.queueDrawer(cx); }
    }));
  }

  // ---- the move runner (this bar's main copy)

  // New moves in shared "workspaces.move": each once, in order, one at a time.
  takeMoves(cx) {
    if (this.runQueue) this.takeRuns(cx);
    if (this.drawerQueue) Drawer.takeAll(this, cx);
    const q = shared(MOVE);
    const last = Array.isArray(q) && q.length ? q[q.length - 1]?.id : null;
    if (last !== this.moveLast) {
      this.moveLast = last;
      const r = drainMoves(q, movesSeen, Date.now());
      movesSeen = r.seen;
      this.moveQueue.push(...r.run);
    }
    if (this.moving || !this.moveQueue.length) return;
    this.moving = true;
    cx.spawn(async (cx) => {
      while (this.moveQueue.length) await this.runMove(this.moveQueue.shift(), cx);
      this.moving = false;
    });
  }

  // A live terminal's move: checked first (it's running, the pane it was dropped on is there, the same
  // machine, no space closes), then out of its pane (terminal.park) and into its new place
  // (terminal.keep), with its old name. A failure after the park says the terminal still runs.
  async runMove(m, cx) {
    const label = paneName(panes().find((p) => p.terminal === m.terminal)) || m.terminal;
    let parked = false;
    try {
      const live = () => terminals().some((x) => x.address === m.terminal);
      if (!live()) throw new Error("It isn't running any more.");
      const world = { panes: panes(), spaces: spaces(), ledger: shared(LEDGER_KEY) ?? {} };
      const src = world.panes.find((p) => p.terminal === m.terminal) ?? null;
      const target = m.place === "beside" ? world.panes.find((p) => p.pane === m.pane) ?? null : null;
      if (m.place === "beside" && !target) throw new Error("The pane it was dropped on is gone.");
      if (target && src?.pane === target.pane) return;
      const dest = target ? world.spaces.find((s) => (s.tabs ?? []).some((c) => c.id === target.tab))
        : world.spaces.find((s) => s.id === m.space) ?? world.spaces.find((s) => s.active);
      if (!dest) throw new Error("Its space is gone.");
      if (machineOf(m.terminal) !== (dest.machine ?? null)) throw new Error("A terminal's pane stays on its own machine.");
      if (src && lastOfSpace(world, src.pane) && !(target && target.tab === src.tab)) throw new Error("It's its space's last pane: moving it would close the space.");
      // Already its own tab in that space: nothing to do. From another space, it moves.
      const srcSpace = src ? world.spaces.find((s) => (s.tabs ?? []).some((c) => c.id === src.tab)) : null;
      if (m.place === "tab" && src && srcSpace?.id === dest.id && world.panes.filter((p) => p.tab === src.tab).length === 1) return;
      // Its name to keep: the pane's, or the tab's it was alone in; never a bare address Herdr named it by.
      const kept = m.name || src?.name || null;
      const name = kept && kept !== m.terminal && kept !== m.terminal.split("/").pop() ? kept : null;
      if (src) {
        await doCommand("terminal.park", { terminal: m.terminal });
        const gone = await waitFor(cx, () => !panes().some((p) => p.terminal === m.terminal), 3000);
        if (!gone) throw new Error("Herdr didn't take it out of its pane.");
        parked = true;
        if (!live()) throw new Error("It stopped when it left its pane.");
      }
      parked = true;
      if (shared("workspaces.screen")) setShared("workspaces.screen", null);
      if (!spaces().find((s) => s.id === dest.id)?.active) {
        run("space.select", { id: dest.id });
        await waitFor(cx, () => spaces().find((s) => s.id === dest.id)?.active, 600);
      }
      if (target) {
        run("tab.select", { id: target.tab });
        const zoomed = panes().find((p) => p.tab === target.tab && p.zoomed);
        if (zoomed) run("pane.zoom", { pane: zoomed.pane }); // on the zoomed pane, it unzooms
        run("pane.focus", { pane: target.pane });
        await waitFor(cx, () => focused()?.pane === target.pane, 600);
        await doCommand("terminal.keep", { terminal: m.terminal, place: splitOf(m.edge) });
        const fresh = await waitFor(cx, () => panes().find((p) => p.terminal === m.terminal), 3000);
        if (!fresh) throw new Error("It didn't get its new pane.");
        if (swapsAfter(m.edge)) run("pane.swap", { pane: fresh.pane, target: target.pane });
        if (name) run("pane.rename", { pane: fresh.pane, name });
      } else {
        await doCommand("terminal.keep", { terminal: m.terminal, place: "tab" });
        const fresh = await waitFor(cx, () => panes().find((p) => p.terminal === m.terminal), 3000);
        if (!fresh) throw new Error("It didn't get its new tab.");
        if (m.index > 0) run("tab.move", { id: fresh.tab, index: m.index });
        // Herdr names the new tab after the terminal's name, else its bare address ("t3"): that one goes
        // back to unnamed, so the bar shows its program.
        const made = spaces().flatMap((s) => s.tabs ?? []).find((c) => c.id === fresh.tab);
        if (name) run("tab.rename", { id: fresh.tab, name });
        else if (made && (made.name === m.terminal || made.name === m.terminal.split("/").pop())) run("tab.rename", { id: fresh.tab, name: "" });
      }
    } catch (e) {
      const still = parked && terminals().some((x) => x.address === m.terminal) && !panes().some((p) => p.terminal === m.terminal);
      notify({ title: `Couldn't move ${label}`, body: `${e?.message ?? e}${still ? " It's still running: find it in the Agents list." : ""}`, level: "error" });
    }
  }

  // ---- drags started in this bar

  // A tab or pill pressed, then moved far enough: a drag (shared "workspaces.drag", set once) and the overlay.
  pressMove(e, zoom) {
    const box = toBox(e.bounds, zoom);
    if (box) GEO.bar = box;
    const press = this.press;
    if (!press) return;
    if (e.pressed_button !== "left") { this.press = null; return; }
    if (press.dragging || !farEnough(press, e.position, zoom, press.kind)) return;
    const id = dragId();
    press.dragging = id;
    setShared(DRAG, { id, ...press.payload, pos: toPoint(e.position, zoom), at: Date.now() });
    openDragOverlay(id);
  }

  // The release after a press here: a drag was dropped by the overlay (which clears it; if it never saw
  // the release, it's cleared here a moment later). A click selects in the tab's own mouse up.
  pressUp(cx) {
    const press = this.press;
    this.press = null;
    if (!press?.dragging) return;
    this.droppedAt = Date.now();
    cx.timer.after(150, () => { if (shared(DRAG)?.id === press.dragging) setShared(DRAG, null); });
  }

  // ---- the drag overlay (props.dragOverlay)

  // Closes the overlay, clearing its drag.
  finish() {
    if (this.done) return;
    this.done = true;
    if (shared(DRAG)?.id === props()?.dragOverlay) setShared(DRAG, null);
    closeOverlay(props().overlay);
  }

  // What's under the pointer now, and what dropping there would do.
  aim(drag) {
    const pos = this.pos;
    const out = { target: null, v: null, rect: null, slotX: null, into: null };
    if (!pos || !drag) return out;
    // Specs' tab while it's off for the workspace opens only full size: dropped anywhere, nothing.
    if (drag.kind === "pill" && fullOnly(drag.key, shared("workspaces.active") ?? null)) return out;
    const root = layout();
    const covered = Boolean(shared("workspaces.covered"));
    const all = spaces(), ps = panes();
    const space = covered ? null : all.find((s) => s.active) ?? null;
    const tab = (space?.tabs ?? []).find((c) => c.active) ?? null;
    const world = { panes: ps, spaces: all, ledger: shared(LEDGER_KEY) ?? {} };
    const ws = shared("workspaces.active") ?? null;
    const agyTitles = shared("workspaces.agents.titles");
    const labels = (space?.tabs ?? []).map((c) => ({ id: c.id, label: tabLabel(c, leadOf(c), agyTitles) }));
    const pills = Object.fromEntries(Object.keys(VIEWS).map((k) => [k, VIEWS[k].name]));
    const bar = GEO.bar;
    // A box is drawn only while it's inside the bar's scrolling strip (scrolled out of view: not).
    const seen = (b) => b && (!GEO.strip || (b.x + b.w > GEO.strip.x + 2 && b.x < GEO.strip.x + GEO.strip.w - 2));
    if (bar && pos.y >= bar.y && pos.y < bar.y + bar.h && pos.x >= bar.x) {
      // Only the tabs drawn now: a tab the bar leaves out keeps the box it had when it was last drawn.
      const tabItems = barTabs(space, root).map((c) => ({ id: c.id, ...GEO.tabs.get(c.id) })).filter((it) => seen(GEO.tabs.get(it.id)));
      // A view tab over a tab: beside it there. Anywhere else in the bar, nothing: the view tabs' order is fixed.
      if (drag.kind === "pill") {
        const over = itemAt(tabItems, pos.x);
        if (over) { out.target = { kind: "into", tab: over.id }; out.into = GEO.tabs.get(over.id); }
      } else if (space && !tabItems.length && (space.tabs ?? []).length && (!GEO.strip || pos.x < GEO.strip.x + GEO.strip.w)) {
        // No tab drawn here (every one an agent's, with Hide agent tabs) or none with a box yet: a drop on
        // the strip makes a tab at the end, its line after the last pill drawn now or at the strip's start.
        const lastPill = viewsHere(root, ws, space).map((k) => GEO.pills.get(k)).filter((b) => seen(b)).sort((a, b) => a.x - b.x).at(-1);
        out.target = { kind: "slot", slot: space.tabs.length, before: null, after: null };
        out.slotX = lastPill ? lastPill.x + lastPill.w + 6 : (GEO.strip?.x ?? bar.x) + 4;
      } else if (space && tabItems.length) {
        const s = stripSlot(tabItems, pos.x);
        // The slot in the space's whole list (tabs scrolled out of view included).
        const order = space.tabs.map((c) => c.id);
        let slot = s.before ? order.indexOf(s.before) : order.indexOf(s.after) + 1;
        // A tab dropped right beside itself among the tabs drawn stays (a hidden tab between doesn't count).
        if (drag.kind === "tab" && (s.before === drag.tabId || s.after === drag.tabId)) slot = order.indexOf(drag.tabId);
        out.target = { kind: "slot", slot, before: s.before, after: s.after };
        out.slotX = s.barX;
      }
    } else if (tab && !shared("workspaces.screen") && find(root, "center")?.active !== "screens") {
      const here = ps.filter((p) => p.tab === tab.id);
      const zoomed = here.find((p) => p.zoomed);
      const shownPanes = zoomed ? [zoomed] : here;
      const boxes = shared(BOUNDS) ?? {};
      const headers = shownPanes.filter((p) => boxes[p.pane]?.tab === tab.id).map((p) => ({ pane: p.pane, ...boxes[p.pane] }));
      const status = find(root, "status");
      const win = this.win ?? { w: bar ? bar.x + bar.w : 1280, h: 800 };
      const body = workBody({ bar, win, status: status && !status.hidden ? status.size?.px ?? 28 : 0 });
      const rects = paneRects(headers, body, GAP, shownPanes.length === 1 ? shownPanes[0].pane : null);
      const r = paneAt(rects, pos.x, pos.y);
      if (r) {
        const src = drag.paneId ? ps.find((p) => p.pane === drag.paneId) : null;
        const allowCenter = drag.kind === "pane" && src?.tab === tab.id;
        out.target = { kind: "zone", pane: r.pane, zone: dropZone(r, pos.x, pos.y, allowCenter) };
        out.rect = zoneBox(r, out.target.zone);
      }
    }
    out.v = verdict(drag, out.target, world, { tabs: labels, pills, canBeside: canBeside(space, covered, panes()) });
    return out;
  }

  // The release: what the drop says, done now (a run, a shared ask), then the overlay closes.
  drop(drag) {
    const { v } = this.aim(drag);
    const act = v?.ok ? v.act : null;
    this.finish();
    if (!act) return;
    if (act.do === "tab.move") run("tab.move", { id: act.id, index: act.index });
    else if (act.do === "pane.swap") run("pane.swap", { pane: act.pane, target: act.target });
    else if (act.do === "pill.into") ask(act.key, { beside: true, move: true, targetTab: act.tab });
    else if (act.do === "pill.at") ask(act.key, { beside: true, move: true, targetPane: act.pane, edge: act.edge });
    else if (act.do === "view.at") ask(act.key, { beside: true, targetPane: act.pane, edge: act.edge, closePane: act.closePane });
    else if (act.do === "view.full") ask(act.key, { popout: true, closePane: act.closePane });
    else if (act.do === "move") {
      const now = Date.now();
      const { do: _do, ...move } = act;
      setShared(MOVE, [...(Array.isArray(shared(MOVE)) ? shared(MOVE) : []).filter((m) => now - (m?.at ?? 0) < 15000), { ...move, id: dragId(), at: now }].slice(-32));
    }
  }

  dragOverlay(t) {
    const id = props().dragOverlay;
    const drag = shared(DRAG);
    const zoom = settings().zoom || 1;
    const live = drag?.id === id;
    const { v, rect, slotX, into } = live ? this.aim(drag) : { v: null };
    const bar = GEO.bar;
    const pos = this.pos;
    const words = v?.words ?? "";
    const refused = Boolean(v?.refused);
    const win = this.win ?? { w: 4000, h: 4000 };
    const g = pos ? ghostAt(pos.x, pos.y, { w: ghostWidth(drag?.label, words), h: 28 }, win) : null;
    const pic = drag?.icon ? (drag.tint ? svg(drag.icon).size(14).flex_none().text_color(t.muted) : image(drag.icon).size(14).flex_none()) : null;
    return div().id("drag-overlay").size_full().relative()
      .on_size_change((size, cx) => { this.win = { w: size.width / zoom, h: size.height / zoom }; cx.notify(); })
      // A move with no button held: the release happened outside the window (or was missed): cancel.
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") { this.finish(); return; }
        this.pos = toPoint(e.position, settings().zoom || 1);
        cx.notify();
      })
      .on_window_mouse_up("left", (e) => {
        this.pos = toPoint(e.position, settings().zoom || 1) ?? this.pos;
        if (shared(DRAG)?.id === id) this.drop(shared(DRAG)); else this.finish();
      })
      // Any press on the overlay itself (none should come while the button is held): cancel.
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.finish(); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.finish(); })
      .when(Boolean(live && v?.ok && rect), (el) => el.child(div().absolute().left(rect.x).top(rect.y).w(rect.w).h(rect.h)
        .bg(alpha(t.accent, "2e")).border(2).border_color(t.accent).rounded(10)))
      .when(Boolean(live && v?.ok && into), (el) => el.child(div().absolute().left(into.x).top(into.y).w(into.w).h(into.h)
        .bg(alpha(t.accent, "2e")).border(1).border_color(t.accent).rounded(7)))
      .when(Boolean(live && v?.ok && slotX != null && bar), (el) => el.child(div().absolute().left(slotX - 1).top(bar.y + (bar.h - 26) / 2).w(2).h(26)
        .rounded(1).bg(t.accent)))
      .when(Boolean(live && g), (el) => el.child(h_flex().absolute().left(g.x).top(g.y).h(28).px(10).gap(7).items_center().rounded(7)
        .bg(t.popover).border(1).border_color(refused ? t.blocked : v?.ok ? t.accent : t.border).shadow_md().text_size(12.5).whitespace_nowrap()
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().flex_none().font_medium().text_color(t.foreground).child(drag.label ?? ""))
        .when(Boolean(words), (el) => el.child(div().flex_none().text_size(11.5).text_color(refused ? t.blocked : t.muted).child(`· ${words}`)))));
  }

  // Herdr 0.1.18's wheel(): one tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about 25 px) switches one tab, a
  // longer swipe keeps going a tab per 60 px, at most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) this.stepTab(e.delta_lines.y > 0 ? -1 : 1);
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    this.stepTab(e.delta.y > 0 ? -1 : 1);
  }

  // One tab back (-1) or on (1) among the tabs the bar draws, wrapping: Herdr's tab.prev / tab.next
  // while it draws every tab. With Hide agent tabs it skips the agents' tabs (their rows reach them),
  // from wherever the shown tab is; none drawn, nothing happens.
  stepTab(dir) {
    const { space } = here();
    const all = space?.tabs ?? [], drawn = new Set(barTabs(space).map((c) => c.id));
    if (drawn.size === all.length) { run(dir < 0 ? "tab.prev" : "tab.next"); return; }
    // Settled tabs (a finished automation run's) are skipped, as Herdr's own stepping does, unless
    // every tab drawn is settled.
    const at = all.findIndex((c) => c.active);
    const order = Array.from({ length: all.length }, (_, k) => all[(((at < 0 ? 0 : at) + dir * (k + 1)) % all.length + all.length) % all.length]);
    const c = order.find((x) => drawn.has(x.id) && !x.settled) ?? order.find((x) => drawn.has(x.id));
    if (c && !c.active) run("tab.select", { id: c.id });
  }

  undoPanel() {
    const root = layout();
    if (find(root, "main")?.hidden) run("layout.show", { id: "main" });
    // The panel's blocks only in an older copy of the workspaces layout (its Back row, or the panel
    // beside a screens stack), never Herdr's own panel in a layout someone made with this bar.
    const old = Boolean(find(root, "panel-back")) || (Boolean(find(root, "panel-body")) && Boolean(find(root, "screens")));
    if (old) for (const id of ["panel", "panel-back"]) if (find(root, id) && !find(root, id).hidden) run("layout.hide", { id });
    // The old Expand's state and this morning's beside ask (both gone): nothing reads them now.
    if (shared("workspaces.panel") != null) setShared("workspaces.panel", null);
    if (shared("workspaces.beside") != null) setShared("workspaces.beside", null);
  }

  // The Views menu ("ws-tabs.views": the palette's Views…, a key), under the bar's right end, its right
  // edge by the window's own buttons where Herdr draws them: from this bar's place (it spans the window
  // right of the sidebar), else at the pointer. Its height from the same rules it draws by.
  openMenu() {
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const zoom = settings().zoom || 1, barWidth = (this.width ?? 0) / zoom;
    const { def, covered, space } = here();
    let at = "pointer";
    if (barWidth > 0) {
      const left = sidebar && !sidebar.hidden ? sidebar.size?.px ?? 0 : 0;
      // A popup's `at` is in the window's points; the layout's px are those over the zoom.
      at = { x: Math.max(0, (left + barWidth - 10 - (w?.buttons ? 3 * 29 : 0) - MENU_WIDTH) * zoom), y: ((find(root, "tabs")?.size?.px ?? 42) - 4) * zoom };
    }
    const m = menu({ ws: def ? { id: def.id, name: def.name, scratch: Boolean(def.scratch), specs: def.specs === true } : null, space, covered,
      on: (k) => featureOn(k) && (Boolean(find(root, `screen-${k}`)) || VIEWS[k].space), panels: shared("workspace.panels"), livePanes: panes() });
    openOverlay({ mod: "ws-tabs", kind: "popup", width: MENU_WIDTH, height: menuHeight(m), at, props: { viewsMenu: true } });
  }

  // The switcher's menu (a ws-switcher popup), where a click on the switcher opens it: under its block,
  // the sidebar's `workspace-switcher` below `brand`. A popup's `at` is in the window's points; the
  // layout's px are those over the zoom. gear: its workspace menu, at the same place, which closes
  // when it's the one open (a toggle). One at a time: the other one open closes first (shared
  // "workspaces.switcher.menu" says which is: which "switcher" or "gear").
  // cycle: opened by Ctrl+Tab (1) or Ctrl+Shift+Tab (-1), the menu's cycling mode (ws-switcher).
  openSwitcher(gear = false, cycle = 0) {
    const m = shared("workspaces.switcher.menu"), which = gear ? "gear" : "switcher";
    const up = Boolean(m?.overlay) && (m.at ?? 0) >= this.startedAt;
    if (up && gear && (m.which ?? "switcher") === which) {
      closeOverlay(m.overlay);
      setShared("workspaces.switcher.menu", { overlay: null, closedAt: Date.now(), which });
      return;
    }
    if (up) closeOverlay(m.overlay);
    const root = layout(), zoom = settings().zoom || 1, sidebar = find(root, "sidebar");
    const top = (find(root, "brand")?.size?.px ?? 46) + (find(root, "workspace-switcher")?.size?.px ?? 44);
    const rail = sidebar && !sidebar.hidden && (sidebar.size?.px ?? Infinity) < 160;
    openOverlay({ mod: "ws-switcher", kind: "popup", width: 288, height: 600, at: { x: (rail ? 4 : 8) * zoom, y: (top - 4) * zoom }, props: { popup: true, ...(gear ? { gear: true } : {}), ...(cycle ? { cycle } : {}) } });
  }

  // The bell's list, under the bell, its right edge on the bell's (as the Views menu); as tall as what
  // it shows: a popup fits what it draws, and `height` is only the most it may grow to, so it gets the
  // list's most (556, notif.js SIZES.max) and a row opened in place (Allow, Reply) can make it taller.
  // Open already: it closes. Just closed by this same click (a press outside a popup closes it first):
  // it stays closed.
  openBell() {
    if (!featureOn("notifications")) return;
    const o = shared(BELL_OPEN) ?? null;
    if (o?.overlay && (o.at ?? 0) >= (this.startedAt ?? 0)) { closeOverlay(o.overlay); setShared(BELL_OPEN, { overlay: null, closedAt: Date.now() }); return; }
    if (Date.now() - (o?.closedAt ?? 0) < 300) return;
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const zoom = settings().zoom || 1, barWidth = (this.width ?? 0) / zoom;
    const c = corner(this.bellBounds);
    let at = "pointer";
    if (c) at = { x: Math.max(0, c.right - BELL_LIST_WIDTH), y: c.bottom + 4 };
    else if (barWidth > 0) {
      const left = sidebar && !sidebar.hidden ? sidebar.size?.px ?? 0 : 0;
      at = { x: Math.max(0, (left + barWidth - 10 - (w?.buttons ? 3 * 29 : 0) - BELL_LIST_WIDTH) * zoom), y: ((find(root, "tabs")?.size?.px ?? 42) - 4) * zoom };
    }
    const height = 556;
    openOverlay({ mod: "ws-notifications", kind: "popup", width: BELL_LIST_WIDTH, height, at, props: { height } });
  }

  // The Views menu: the groups views.js gives, a row each; a click or Enter opens full size, the
  // split icon or ⌥ beside the tab's terminals.
  viewsMenu(t) {
    const { ws, def, covered, space, tab } = here();
    const root = layout();
    const platform = window()?.platform;
    const tabName = backName(tab, panes());
    const m = menu({
      ws: def ? { id: def.id, name: def.name, scratch: Boolean(def.scratch), specs: def.specs === true } : null, space, covered,
      on: (k) => featureOn(k) && (Boolean(find(root, `screen-${k}`)) || VIEWS[k].space),
      panels: shared("workspace.panels"),
      panes: panesIn(tab, ws), livePanes: panes(),
      keyOf: (k) => keyLabel(keys(), viewCommand(k), platform), tabName, platform,
    });
    const rows = menuRows(m);
    const go = (key, beside) => {
      if (!key) return;
      closeOverlay(props().overlay);
      ask(key, { beside: beside && m.split, toggle: !(beside && m.split) });
    };
    const row = (r) => h_flex().id(`view-${r.key}`).h(32).pl(9).pr(6).gap(9).flex_none().items_center().rounded(7)
      .bg(this.sel === r.key ? t.hover : t.popover).hover((s) => s.bg(t.hover)).text_color(t.foreground)
      .on_hover((on, cx) => { if (on && this.sel !== r.key) { this.sel = r.key; cx.notify(); } })
      .on_click((e) => go(r.key, Boolean(e.modifiers?.alt) && !r.off))
      .child(svg(r.icon).size(14).flex_none().text_color(t.muted))
      .child(div().flex_none().when(r.off, (el) => el.text_color(t.muted)).child(r.name))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11).text_color(t.dim).child(r.keys))
      .when(m.split && r.off, (el) => el.child(div().w(26).flex_none()))
      .when(m.split && !r.off, (el) => el.child(h_flex().id(`view-split-${r.key}`).w(26).h(24).flex_none().items_center().justify_center().rounded(6)
        .bg(r.pane ? t.selected : t.popover).text_color(r.pane ? t.foreground : t.muted)
        .hover((s) => s.bg(t.raised).text_color(t.foreground).border(1).border_color(t.accent))
        .tooltip(r.pane ? `Beside ${tabName} already: show it` : `Open beside ${tabName}`)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); go(r.key, true); })
        .child(svg("mods/ws-tabs/beside.svg").size(14))));
    const line = () => div().h(1).mx(4).my(5).flex_none().bg(t.border);
    const items = [];
    m.groups.forEach((g, i) => {
      if (i) items.push(line());
      items.push(h_flex().h(25).px(9).pt(4).gap(6).flex_none().items_center().text_size(11).text_color(t.dim)
        .child(div().flex_none().font_medium().text_color(t.muted).child(g.title)).when(Boolean(g.sub), (el) => el.child(g.sub)));
      for (const r of g.rows) items.push(row(r));
    });
    if (m.note) { if (m.groups.length) items.push(line()); items.push(div().h(26).px(9).pt(5).flex_none().text_size(11).text_color(t.dim).truncate().child(m.note)); }
    if (m.hint) items.push(h_flex().h(28).px(9).pt(4).gap(5).flex_none().items_center().text_size(11).text_color(t.dim)
      .child(svg("mods/ws-tabs/beside.svg").size(12).flex_none()).child(div().min_w(0).truncate().child(m.hint)));
    if (!items.length) items.push(div().px(9).py(8).text_size(12).text_color(t.dim).child("No views: they're off in Settings > Features."));
    return v_flex().id("views-menu").track_focus(this.handle).size_full().min_h(0).p(6).bg(t.popover).text_size(12.8)
      // Herdr's Esc comes as overlay.close, never as a key here, and closes the menu.
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") { this.sel = moveSel(rows, this.sel, e.key === "down" ? 1 : -1); cx.stop_propagation(); cx.notify(); return; }
        if (e.key === "enter") { cx.stop_propagation(); go(this.sel ?? null, Boolean(e.modifiers?.alt) && !rows.find((r) => r.key === this.sel)?.off); }
      })
      .children(items);
  }

  // A view tab's right-click menu: Open beside <tab> (it opens only where a view can open beside; the
  // one shown full size moves there), and Files' Float as window (the one shown full size floats with what
  // it shows). No Close: the view tabs are always there.
  pillMenu(t) {
    const { key } = props().pillMenu;
    const { covered, space, tab } = here();
    const items = canBeside(space, covered, panes())
      ? [{ id: "beside", icon: "mods/ws-tabs/beside.svg", label: `Open beside ${backName(tab, panes())}`, go: () => ask(key, { beside: true }) }]
      : [];
    if (key === "files" && space && !covered) items.push({ id: "float", icon: "mods/ws-tabs/float.svg", label: "Float as window", go: () => ask(key, { float: true }) });
    const go = (it) => { closeOverlay(props().overlay); it?.go(); };
    const sel = items.find((it) => it.id === this.sel) ?? null;
    return v_flex().id("pill-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      // Herdr's Esc comes as overlay.close, never as a key here, and closes the menu.
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") {
          const at = items.indexOf(sel), n = items.length;
          this.sel = items[at < 0 ? (e.key === "down" ? 0 : n - 1) : (at + (e.key === "down" ? 1 : -1) + n) % n].id;
          cx.stop_propagation(); cx.notify(); return;
        }
        if (e.key === "enter") { cx.stop_propagation(); go(sel); }
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(isView(key) ? VIEWS[key].name : ""))
      .children(items.map((it) => h_flex().id(`pill-menu-${it.id}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
        .bg(sel === it ? t.hover : t.popover).hover((el) => el.bg(t.hover))
        .on_click(() => go(it))
        .child(svg(it.icon).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(it.label))));
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    if (p.dragOverlay) return this.dragOverlay(t);
    if (p.viewsMenu) return this.viewsMenu(t);
    if (p.pillMenu) return this.pillMenu(t);
    if (p.runMenu) return Run.runMenu(t, this);
    if (p.runItem) return Run.itemMenu(t, this);
    if (p.runDialog) return Run.dialog(t, this);
    if (p.runAllow) return Run.allowDialog(t, this);
    if (p.back) return div().size_full().bg(t.chrome);
    // The holder upkeep (keepHolders(), the bar copy only): reads all a look goes by, so a change to any
    // of it renders again, and queues one look when something in it changed.
    if (this.holderAt != null) {
      const seen = holderInputs();
      if (seen !== this.holderSeen) { this.holderSeen = seen; this.queueHolders(cx); }
    }
    // Run buttons (the main copy): the shown workspace's buttons watched, a start settled (queued, not done here).
    if (this.runQueue) {
      this.queueRunLook(cx, shared("workspaces.active") ?? null);
      if (Object.keys(shared(Run.STARTING) ?? {}).length) this.queueSettle(cx);
      const exitKey = Run.exitKey();
      if (exitKey !== this.exitSeen) { this.exitSeen = exitKey; this.queueExitLook(cx); }
      // Focus moved to a failed run's tab: its failure is seen (the first render only notes the focus).
      const focusNow = focused()?.terminal ?? null;
      if (this.runFocus !== undefined && focusNow !== this.runFocus) { const hit = Run.focusAck(this.runFocus, focusNow); if (hit) this.queueAck(cx, hit); }
      this.runFocus = focusNow;
    }
    // The bottom terminal panel (the main copy): a look when it or its terminals changed.
    if (this.drawerQueue) {
      Drawer.noteFocus(this);
      const key = Drawer.lookKey();
      if (key !== this.drawerSeen) { this.drawerSeen = key; this.queueDrawer(cx); }
    }
    // Back and Forward (nav.js, the main copy): where you are now, noted as a visit once it stays.
    if (this.moveQueue) Nav.observe(this, cx);
    const root = layout();
    // Over a view shown full size: an older layout's own bar there (props.screens), or this bar,
    // when the layout has one bar over everything and shows the `screens` stack.
    const single = !find(root, "screens-tabs");
    const over = p.screens ? true : single && find(root, "center")?.active === "screens";
    const { ws, def, covered, space, tab, scr } = here();
    // While the workspace has no space of its own, Herdr still shows another's: not its tabs. With Hide
    // agent tabs, an agent's tab isn't drawn: while it's the one shown, no tab is lit (its Agents row is).
    const shown = barTabs(space, root);
    const pinned = viewsHere(root, ws, space);
    const leave = () => { if (shared("workspaces.screen")) setShared("workspaces.screen", null); };
    const stop = (_e, cx) => cx.stop_propagation();
    const zoom = settings().zoom || 1;
    // A drag on now (any mod's): its tab or pill dims, and pills' tooltips stay off.
    const drag = shared(DRAG) ?? null;
    const sidebar = find(root, "sidebar"), w = window();
    const barWidth = (this.width ?? 0) / zoom;
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // Back and Forward (nav.js): at the bar's left end, outside the scrolling tabs, so they stay put while the
    // tabs scroll and over a view shown full size. With nowhere to go that way, dimmed and a click does nothing.
    const nav = Nav.arrows(featureOn);
    const arrow = (id, dir, icon, tip, on) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .when(!drag, el => el.tooltip(tip))
      .on_mouse_down("left", stop)
      .when(!on, el => el.text_color(t.dim).opacity(0.6))
      .when(on, el => el.text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { Nav.go(dir, cx, featureOn); }))
      .child(svg(icon).size(14));
    // The shown tab's place in the strip (the view tabs and the divider come first): scrolled into view
    // when it changes, when it or a tab before it changes width, and when the bar is resized. Not
    // while a view is shown full size (no tab is shown then).
    const activeTab = shown.findIndex(c => c.active);
    const revealAt = over || activeTab < 0 ? -1 : pinned.length + (pinned.length > 0 && shown.length > 0 ? 1 : 0) + activeTab;
    if (revealAt !== this.revealAt || shown[activeTab]?.id !== this.revealId) {
      this.revealAt = revealAt; this.revealId = shown[activeTab]?.id;
      if (revealAt >= 0) this.scroll.scroll_to_item(revealAt);
    }
    const reveal = (_size, cx) => { if (this.revealAt >= 0) { this.scroll.scroll_to_item(this.revealAt); cx.notify(); } };
    // Widths as drawn (layout px: on_size_change reports window px), for folding the view tabs: each
    // tab's, each view tab's with its name (kept while it's folded), and the strip's. A change redraws.
    this.widths ??= new Map();
    const measure = (id, size, cx) => {
      const px = size.width / zoom;
      if (!(px > 0) || Math.abs((this.widths.get(id) ?? 0) - px) <= 0.5) return false;
      this.widths.set(id, px);
      cx.notify();
      return true;
    };
    // The Antigravity conversation titles, read once for every tab (tabLabel()).
    const agyTitles = shared("workspaces.agents.titles");
    const item = (c, i) => {
      const lead = leadOf(c);
      const program = lead?.program;
      const name = tabLabel(c, lead, agyTitles);
      const on = c.active && !over;
      const dragged = drag?.kind === "tab" && drag.tabId === c.id;
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // Its width, for folding; a rename or status dot on this or an earlier tab can push the shown one out.
        .on_size_change((size, cx) => { measure(`tab:${c.id}`, size, cx); if (revealAt >= 0 && i <= activeTab) reveal(size, cx); })
        .border(1).border_color(on ? t.border : t.chrome).bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .when(dragged, el => el.opacity(0.45))
        // Where it's drawn, for the drag overlay (GEO: no shared state per pointer move).
        .on_window_mouse_move((e) => { const b = toBox(e.bounds, zoom); if (b) GEO.tabs.set(c.id, b); })
        // A press: a double press renames; else it may become a drag (pressMove()), and its release
        // here without one selects the tab.
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) { this.press = null; run("tab.rename", { id: c.id }); return; }
          this.press = { kind: "tab", x: e.position.x, y: e.position.y, payload: { kind: "tab", tabId: c.id, spaceId: space?.id ?? null, label: name, icon: program?.icon ?? null, tint: program?.tint ?? true } };
        })
        .on_mouse_up("left", () => {
          if (this.press?.dragging || Date.now() - (this.droppedAt ?? 0) < 300) return;
          this.press = null;
          leave(); run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().id(`tab-name-${c.id}`).max_w(170).truncate().tooltip(name).child(name))
        // Zoomed: a chip that says so, and unzooms (pane.zoom on the zoomed pane unzooms it).
        .when(Boolean(c.zoomed), el => el.child(h_flex().id(`unzoom-${c.id}`).h(20).px(7).gap(4).flex_none().items_center().rounded(10)
          .bg(t.selected).text_color(t.foreground).text_size(11.5).hover(s => s.bg(t.hover))
          .tooltip("Unzoom: show the tab's other panes again")
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            const z = panes().find((x) => x.tab === c.id && x.zoomed);
            leave();
            if (!c.active) run("tab.select", { id: c.id });
            if (z) run("pane.zoom", { pane: z.pane });
          })
          .child(svg("mods/ws-tabs/unzoom.svg").size(11).flex_none()).child("Unzoom")))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(on, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    // The view shown full size, lit in the strip.
    const shownKey = over && scr && pinned.includes(scr.screen) && isShown(scr, scr.screen, ws, space) ? scr.screen : null;
    // The bell: Notifications on, with the switcher's count.
    const bell = featureOn("notifications");
    const badge = bell ? shared(BADGE) ?? null : null;
    const count = badge?.count > 0 ? (badge.count > 99 ? "99+" : String(badge.count)) : "";
    const bellOpen = Boolean(shared(BELL_OPEN)?.overlay) && (shared(BELL_OPEN)?.at ?? 0) >= (this.startedAt ?? 0);
    // One of this mod's menus open now (the tooltip of the button that opened it isn't drawn over it).
    const tabsMenu = shared(TABS_MENU);
    const menuUp = (which) => Boolean(tabsMenu?.overlay) && tabsMenu.which === which && (tabsMenu.at ?? 0) >= (this.startedAt ?? 0);
    // The buttons at the right end (only until the strip has been measured), then whether the view
    // tabs not shown go icon-only: only when they and the tabs at their drawn widths don't fit the strip.
    // Run buttons: their group before the bell, in every workspace but Scratch (and All spaces); none on Windows.
    const runHere = Boolean(ws && def && !def.scratch && !def.error && !runButtonsOff(w?.platform));
    const right = 8 + (runHere ? 9 : 0) + (bell ? 3 + bellWidth(count) : 0) + (w?.buttons ? 3 * 29 : 0);
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const viewWidths = pinned.map((k) => this.widths.get(`view:${k}`) ?? itemWidth(VIEWS[k].name, { close: k === shownKey, mark: k === "specs" && specsAlert(ws) }));
    const tabWidths = shown.map((c) => this.widths.get(`tab:${c.id}`) ?? itemWidth(tabLabel(c, leadOf(c), agyTitles), { close: c.active && !over, mark: Boolean(c.status && c.status !== "idle") }));
    // Run buttons short of room (AC11, runfacts.js foldBar()): the view tabs go icon-only first, then the
    // trailing pinned buttons fold into the ▶. The strip and the group share the room before the
    // bell; their sum as drawn is the same whatever is folded, so a fold can't undo itself.
    let small, runShown = 0;
    if (runHere) {
      const runPinned = Run.pinnedHere(ws, covered ? null : space);
      const btnWidths = runPinned.map((x) => Run.widthOf(this.widths, x));
      // The strip and the group as drawn now; with no group measured (first draw, or back from Scratch,
      // where the strip was measured without one) the bar's width stands in (foldRoom()).
      const avail = foldRoom({ strip: this.widths.get("strip"), group: this.widths.get("run-group"),
        estimate: barWidth - lightsPadding - 10 - right - NAV_W });
      const icons = pinned.map((k, i) => (k === shownKey ? viewWidths[i] : itemWidth(VIEWS[k].name, { label: false, mark: k === "specs" && specsAlert(ws) })));
      ({ small, shown: runShown } = foldBar({ strip: stripWidth, views: viewWidths, icons, tabs: tabWidths, buttons: btnWidths, avail }));
    } else {
      // No group: what it measured last is gone with it.
      this.widths.delete("run-group");
      small = foldViews(viewWidths, tabWidths, this.widths.get("strip") ?? barWidth - lightsPadding - 10 - right - NAV_W);
    }
    const pin = (key) => {
      const v = VIEWS[key], on = key === shownKey, iconOnly = small && !on;
      const owner = v.space ? space?.name : def?.name ?? "All spaces";
      const dragged = drag?.kind === "pill" && drag.key === key;
      return h_flex().id(`screen-${key}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(on ? t.border : t.chrome).bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(el => el.bg(t.hover))
        // Its width with its name, for folding (folded, the last one stays).
        .when(!iconOnly, el => el.on_size_change((size, cx) => measure(`view:${key}`, size, cx)))
        .when(!menuUp(`pill:${key}`) && !drag, el => el.tooltip(pillTip(key, owner)))
        .when(dragged, el => el.opacity(0.45))
        .on_window_mouse_move((e) => { const b = toBox(e.bounds, zoom); if (b) GEO.pills.set(key, b); })
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.press = { kind: "pill", x: e.position.x, y: e.position.y, payload: { kind: "pill", key, spaceId: space?.id ?? null, label: v.name, icon: v.icon, tint: true } };
        })
        .on_click((e) => {
          if (this.press?.dragging || Date.now() - (this.droppedAt ?? 0) < 300 || Date.now() - (this.viewClosedAt ?? 0) < 300) return;
          this.press = null;
          this.viewClick(key, Boolean(e?.modifiers?.alt));
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.viewMenu(key); })
        .child(svg(v.icon).size(14).flex_none().text_color(on ? t.foreground : t.muted))
        .when(!iconOnly, el => el.child(v.name))
        .when(key === "specs" && specsAlert(ws), el => el.child(div().id("screen-specs-dot").size(6).flex_none().rounded(3).bg(t.blocked)))
        // Shown full size: a × as the shown tab has. It closes the view (closeView()): back to the terminals, and the
        // view forgets what it showed.
        .when(on, el => el.child(div().id(`screen-close-${key}`).text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip(`Close ${v.name}`)
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); this.viewClosedAt = Date.now(); this.closeView(key, cx); })
          .child(svg("mods/pane/close.svg").size(12))));
    };
    return h_flex().id("tab-bar").on_size_change((size, cx) => { if (size.width !== this.width) { this.width = size.width; cx.notify(); } })
      .size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_window_mouse_move((e) => this.pressMove(e, zoom))
      .on_window_mouse_up("left", (_e, cx) => this.pressUp(cx))
      // The mouse's side buttons are Back and Forward too, wherever the pointer is (over a terminal as well);
      // every shown copy of the bar hears the one press, so it's done once (once()).
      .on_window_mouse_up("back", (_e, cx) => { if (once("mouse-back", 50)) Nav.go(-1, cx, featureOn); })
      .on_window_mouse_up("forward", (_e, cx) => { if (once("mouse-forward", 50)) Nav.go(1, cx, featureOn); })
      .on_scroll_wheel(e => { if (!covered) this.wheel(e); })
      .child(h_flex().id("nav").flex_none().gap(2).mr(5).items_center()
        .child(arrow("nav-back", -1, "mods/ws-files/arrow-left.svg", "Back", nav.back))
        .child(arrow("nav-forward", 1, "mods/ws-files/arrow-right.svg", "Forward", nav.forward)))
      // The view tabs and tabs scroll when they don't fit; the run buttons and the bell stay at the end.
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((size, cx) => { measure("strip", size, cx); reveal(size, cx); })
        .on_window_mouse_move((e) => { const b = toBox(e.bounds, zoom); if (b) GEO.strip = b; })
        .children(pinned.map(pin))
        .when(pinned.length > 0 && shown.length > 0, el => el.child(div().w(1).h(16).mx(4).flex_none().bg(t.border)))
        .children(shown.map(item)))
      .when(runHere, el => el.child(div().w(3).flex_none()).child(Run.group(t, {
        ws, space: covered ? null : space, drag: Boolean(drag), menuUp, shown: runShown,
        measure: (key, size, cx) => measure(key, size, cx),
        onPlayBounds: (b) => { if (b) this.playBounds = b; },
        onButtonDown: (e) => { this.runBounds = e?.bounds ?? null; },
        at: (e) => { const c = corner(e?.bounds); return c ? { x: Math.max(0, c.right - Run.ITEM_W), y: c.bottom + 6 } : null; },
        onPlay: () => this.openRun(ws),
      })))
      .when(bell, el => el.child(h_flex().id("notifications").h(28).min_w(28).px(count ? 7 : 0).gap(5).flex_none().items_center().justify_center().rounded(7)
        .border(1).border_color(bellOpen ? t.border : t.chrome).bg(bellOpen ? t.raised : t.chrome)
        .text_color(count || bellOpen ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .when(!bellOpen, el => el.tooltip(!count ? "Notifications" : `Notifications: ${[badge.needs && `${badge.needs} need${badge.needs === 1 ? "s" : ""} you`, badge.unread && `${badge.unread} unread`].filter(Boolean).join(", ")}`))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.bellBounds = e.bounds ?? null; })
        .on_click(() => this.openBell())
        .child(svg("mods/ws-notifications/bell.svg").size(14).flex_none())
        .when(Boolean(count), el => el.child(div().id("notifications-badge").h(16).min_w(16).px(5).flex_none().rounded(8)
          .bg(badge.tone === "blocked" ? t.blocked : t.done).text_color(t.background).text_size(10.5).font_semibold()
          .flex().items_center().justify_center().child(count)))))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/ws-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/ws-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/ws-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
