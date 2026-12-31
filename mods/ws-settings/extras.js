// The Workspaces package's own sections of ws-settings (Features, Agents, Skills, Accounts, Automations, Phone, Files, Vault, Browser and Experimental), drawn inside
// the Settings window that ws-switcher/settingsbuild.js builds from Herdr's (main.js here).
// These are plain functions on that window's view, so they don't depend on Herdr's own methods;
// their state lives on the view as `view.wsx`.
//
// - Features: the switcher's Recent in Active (settingsfacts.js ACTIVE_RECENT_SETTING, "active-recent"
//   in ~/.herdr/settings.jsonc) in a Switcher group after the add-ons, and which of the package's add-ons are on (settingsfacts.js FEATURES: Board, Notes,
//   Worktrees, History, Automations, Plan usage, Agent numbers), each on unless "features" in
//   ~/.herdr/settings.jsonc says false. Off hides it everywhere and stops its background work
//   (the mods follow shared "workspaces.settings"); nothing is deleted. Automations shows how
//   many there are, from shared "workspaces.automations" (the switcher's runner publishes it).
// - Agents: every switch the package has for agents, in one place:
//   - Tab bar, first: Every tab / Hide agent tabs, "tabs" in ~/.herdr/settings.jsonc
//     (settingsfacts.js TABS_SETTING; ws-tabs follows shared "workspaces.settings").
//   - STARTING AGENTS: Herdr guide for every agent (herdr-ws-agent --guide on/off, Edit / Write
//     one for ~/.herdr/AGENTS.md, which opens it in Files' one-file editor stacked over this window,
//     floatfile.js; the window stays on Agents) and Bring agents back after a restart (herdr-ws-resume --on/--off),
//     then Quiet helpers (settingsfacts.js QUIET_SETTING, "quiet-helpers"; ws-switcher's herdr-ws-quiet reads it).
//   - QUICK REPLIES: the lines a Reply in the bell or Needs you shows as chips over its box, "quickReplies"
//     in ~/.herdr/settings.jsonc (settingsfacts.js QUICK_SETTING, withQuickReply): a cell each with a ×,
//     and a last one with a box (view.wsx.quickAdd) and Add.
//   - IN THE + MENU: one row per installed agent (hidefacts.js: ~/.herdr/agent-menu.json,
//     mirrored in shared "new-menu.hidden", knownAgents()).
// - Skills: which agents can use each skill, and sharing one with those that can't (skills.js;
//   its rules and words in skillsfacts.js; everything through ws-switcher's herdr-ws-skills).
// - Accounts: the accounts each agent can start on (accounts.js; its rules in accountfacts.js).
// - Automations: how automations run, all in one place:
//   - WHILE HERDR IS CLOSED: Keep running and Start at login (shared "workspaces.runner", set
//     through "workspaces.runner.set" { on } / { login }: the switcher runs herdr-ws-runner).
//   - LIMITS & QUIET HOURS and AUTHORING: "automations" in ~/.herdr/settings.jsonc
//     (settingsfacts.js AUTOMATIONS_SETTINGS: max-parallel, quiet-hours, drafter). Custom quiet
//     hours are two HH:MM boxes (view.wsx.quietFrom / quietTo, made in packageInit) and Save.
// - Phone (macOS, while its experiment is on): Herdr on your phone (phone.js; its words in phonefacts.js; everything
//   through ws-switcher's herdr-ws-phone).
// - Files: Files' defaults, "files" in ~/.herdr/settings.jsonc (settingsfacts.js FILES_SETTINGS):
//   VIEWING (Markdown & SVG open in, Default external app, Show ignored files) and OPENING FROM
//   TERMINALS (Cmd-click a file path, Files to catch). Default external app's list (appChoices)
//   is the editors installed and the apps macOS offers for a text file, found once a window
//   while Files is shown; its popup is the window's `picking` ("wsx-files-app"), so a section
//   change closes it as it closes the font lists.
// - Vault: PROTECTED BROKER (MACOS), the Protected broker's row (brokerfacts.js: its state from
//   `herdr-ws-secret broker status --json`, read every 10 s while the page is shown, and its
//   buttons, which run `herdr-ws-secret broker install|restart|uninstall --json`; Uninstall asks
//   in the row first), then DEFAULTS FOR NEW SECRETS and VISIBILITY: "vault" in
//   ~/.herdr/settings.jsonc (settingsfacts.js VAULT_SETTINGS: default-tier, default-ttl, notify).
// - Browser: HEADLESS ENGINE, Lightpanda's row (browserfacts.js: its state from
//   `herdr-ws-browser engine status --json`, and Install / Uninstall, which run `engine install|
//   uninstall --json`; Uninstall asks in the row first), then RUNNING SESSIONS (`list --all
//   --json`, Close, Close all) and SAVED WORKSPACE PROFILES (`profile list --all --json`, Reset,
//   which asks first). All three are read every 10 s while the page is shown and the window is
//   visible. Native Windows has no Lightpanda: the row says WSL2 and nothing is read. A profile's
//   links to Secrets show under it, each with Remove (`profile unlink`); Add cookies… at the
//   profiles' heading opens ws-vault's Add cookies dialog stacked over this window (ws-vault
//   cookies.js), which saves the paste in Secrets and links the workspace's profile; it says what
//   it added through shared "workspaces.browser.cookies" when it closes.
// - Experimental: the experiments in ~/.herdr/settings.jsonc (settingsfacts.js), each off until
//   turned on, with what it does and why it's experimental.
// - Updates (Herdr's own section): a Workspaces group under herdr-core (updatesBlock(), which
//   settingsbuild.js adds to Herdr's updates(t); where it can't, and in the fallback window, the
//   group is a section of its own, UPDATES_SECTION): the installed version and what the switcher's look
//   found (shared "workspaces.updates", updatefacts.js rowOf()), What's new (the release's page),
//   Copy update command with the installer's line under the row while a newer release is there,
//   Check now (shared "workspaces.updates.check" { at }: the switcher's sidebar copy looks), and the
//   switch for automatic looks ("updates": { "check" } in ~/.herdr/settings.jsonc). updatesDot() is
//   the Updates row's dot in the list for a newer release (with automatic looks on).
// A switch or choice on Features, Files, Automations, Vault or Experimental rewrites only its value in the file
// (comments kept) and sets shared "workspaces.settings" so the mods that read it follow at once.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Popup, InputState, Input } from "gpui-base";
import { theme, shared, setShared, home, appHome, readTextFile, writeTextFile, notify, checking, knownAgents, props, closeOverlay, openOverlay, window } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { SETTINGS_FILE, EXPERIMENTS, FEATURES, FILES_SETTINGS, EDITOR_CATALOG, LINUX_APPS_SH, parseLinuxApps, AUTOMATIONS_SETTINGS, VAULT_SETTINGS, TABS_SETTING, ACTIVE_RECENT_SETTING, UPDATES_SETTING, withUpdatesCheck, parseSettings, withExperiment, withTabsSetting, tabsSetting, withActiveRecentSetting, activeRecentSetting, QUICK_SETTING, quickWhy, withQuickReply, QUIET_SETTING, withQuietHelpers, withFeature, withFileSetting, withAutomationSetting, withVaultSetting, experimentOn, featureOn, fileSetting, automationSetting, vaultSetting, appChoices, appLabel, automationCount, automationsLine, platformWords } from "./settingsfacts.js";
import { BROKER_OPS, STATUS_ARGS, parseBrokerStatus, actionError, brokerView, pressBroker } from "./brokerfacts.js";
import { ENGINE_STATUS_ARGS, ENGINE_INSTALL_ARGS, ENGINE_UNINSTALL_ARGS, SESSIONS_ARGS, PROFILES_ARGS, CLOSE_ARGS, CLOSE_ALL_ARGS, RESET_PROFILE_ARGS, INTRO as BROWSER_INTRO, NO_SESSIONS, NO_PROFILES, BUSY as BROWSER_BUSY, parseEngineStatus, parseSessions, parseProfiles, browserActionError, browserEngineView, pressBrowser, keepConfirm, sessionsMoved, sessionRow, profileRow, sessionsHeading, profileKey, UNLINK_ARGS, linkRows, linksMoved, addCookiesButton, addedLine, unlinkedLine, AFTER_MS } from "./browserfacts.js";
import { HIDDEN, hiddenFile, parseHidden, saveHidden, shownAgents, countLine, notInstalledLine } from "./hidefacts.js";
import { DESK_TITLE, DESK_ABOUT, parseDeskStatus, deskLine } from "./deskfacts.js";
import { resumeLine, COPY } from "./resumefacts.js";
import { STATE_KEY as UPDATES_KEY, ASK_KEY as UPDATES_ASK, rowOf, checkNow, updateCommand, updateDot } from "./updatefacts.js";
import { accountsInit, accountsShown, accountsPage } from "./accounts.js";
import { skillsInit, skillsShown, skillsPage } from "./skills.js";
import { tooSoon } from "./skillsfacts.js";
import { openFloating, guideStarter } from "./floatfile.js";
import { FLOAT_STAMPS, stampsSeen, stampsStart } from "./floatfacts.js";
import { appIconInit, appIconShown, appIconPage } from "./appicon.js";
import { phoneInit, phoneShown, phoneLeft, phoneListed, phonePage } from "./phone.js";
import { USAGE_AGE } from "./accountfacts.js";
import { row, group, page, cell, stateRow } from "./look.js";
import { withAlpha } from "./alphafacts.js";

// Our sections in the window's list, after Herdr's.
export const PACKAGE_SECTIONS = [
  { id: "features", title: "Features", icon: "mods/ws-settings/features.svg" },
  { id: "agents", title: "Agents", icon: "mods/ws-settings/extras.svg" },
  { id: "appicon", title: "App icon", icon: "mods/ws-settings/appicon.svg" },
  { id: "skills", title: "Skills", icon: "mods/ws-settings/skills.svg" },
  { id: "accounts", title: "Accounts", icon: "mods/ws-settings/accounts.svg" },
  { id: "automations", title: "Automations", icon: "mods/ws-settings/automations.svg" },
  { id: "phone", title: "Phone", icon: "mods/ws-settings/phone.svg" },
  { id: "files", title: "Files", icon: "mods/ws-settings/files.svg" },
  { id: "vault", title: "Secrets", icon: "mods/ws-settings/vault.svg" },
  { id: "browser", title: "Browser", icon: "mods/ws-settings/browser.svg" },
  { id: "experimental", title: "Experimental", icon: "mods/ws-settings/experimental.svg" },
];

// Whether a section is in the list now: Phone comes and goes with its experiment (phone.js phoneListed()).
export const sectionShown = (s) => s.id !== "phone" || phoneListed();

// Workspaces' updates as a section of their own, "Workspaces" (its refresh icon says what it is): in the
// fallback window (titled "Updates" there), and
// after Herdr's own sections when Herdr's Updates page is one settingsbuild.js can't add them to.
export const UPDATES_SECTION = { id: "wsupdates", title: "Workspaces", icon: "mods/ws-settings/updates.svg" };

// A section asked for by whoever opened the window (ws-switcher.settings/<section>): mod.open
// passes no props, so it comes through shared state, for a moment. Taking it clears it, which
// tells the asker the window opened (else its mod.open closed an open one: it opens it again).
// "extras" stays an alias for "agents" so existing key bindings keep working.
export function askedSection() {
  const a = shared("workspaces.settings.section");
  if (!a || typeof a.id !== "string" || Date.now() - (a.at ?? 0) >= 5000) return undefined;
  setShared("workspaces.settings.section", null);
  return a.id === "extras" ? "agents" : sectionShown(a) ? a.id : undefined;
}

const file = () => `${home()}/${SETTINGS_FILE}`;
const bin = (name) => `${appHome()}/mods/ws-switcher/bin/${name}`;
const guideFile = () => `${home()}/.herdr/AGENTS.md`;
const tilde = (p) => (p.startsWith(`${home()}/`) ? `~${p.slice(home().length)}` : p);
const errMsg = (e) => String(e?.message ?? e);

// The switcher's sidebar copy does what this window asks through shared keys (the runner's switches,
// opening a file in Files); with the sidebar hidden Herdr unloads it. It says it's there in shared
// "workspaces.switcher.alive" { at }, every 5 s: missing or older than 15 s, it's away.
function switcherHere() {
  const a = shared("workspaces.switcher.alive");
  return Boolean(a && typeof a.at === "number" && Date.now() - a.at < 15000);
}
// The away line: COMMON's words, the same in every screen, in the row's quiet colour.
const AWAY = "Show the sidebar to do this";

// While an away line shows, redraw every 2 s so it goes as soon as the sidebar is back (the
// switcher's heartbeat doesn't redraw this window by itself); then the asks are forgotten.
function watchAway(x, cx) {
  if (x.awayWatch) return;
  x.awayWatch = true;
  const tick = (cx) => {
    if ((x.runnerAway || x.openAway || x.updAway) && !switcherHere()) cx.timer.after(2000, tick);
    else { x.awayWatch = false; x.runnerAway = null; x.openAway = null; x.updAway = false; }
    cx.notify();
  };
  cx.timer.after(2000, tick);
}

// Opens a file in Herdr's Files view: the switcher's sidebar copy takes the ask (shared
// "workspaces.files.open", a short list: the newest last, each id once, none older than 15s) and
// opens it beside the shown terminal, or in a dialog when there's no space.
function openInFiles(path) {
  const now = Date.now(), queue = shared("workspaces.files.open");
  const ask = { path, isDir: false, line: null, on: null, placement: "beside", id: `${now}-settings-${Math.random().toString(36).slice(2, 8)}`, at: now };
  setShared("workspaces.files.open", [...(Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-64));
}

// A log opened in Files from a page (the broker's log: a log wants Files' search and tree, so it isn't
// one of the files that float): Files opens beside the terminal and this window closes. With the
// switcher away nothing would open it: the line under the button says so and the window stays.
// which: the button's own key, so only its line shows.
function openFile(x, which, path, cx) {
  if (!switcherHere()) { x.openAway = which; watchAway(x, cx); cx.notify(); return; }
  x.openAway = null;
  openInFiles(path);
  if (props()?.overlay) closeOverlay(props().overlay);
}
// The away line under a button that opens a file, while the switcher is away.
const openAway = (x, which) => x.openAway === which && !switcherHere();

// A file of ours to edit (the guide, settings.jsonc from its red box, a skill's SKILL.md): Files'
// one-file editor as a dialog stacked over this window (floatfile.js, ADR "Files opened from outside
// Files float in Files' one-file editor"), which stays on its page. It's opened from here, so it
// needs no switcher. starter: what a missing file is made from (null: a notice says it isn't there).
// The editor says when it saved and when it closed (shared "workspaces.files.stamps", packageInit's
// watch): what was saved is read again, and on its close the keyboard comes back to this window. Resolves when it's open (or refused).
// One at a time: the opener awaits the disk before the dialog is up, so a second press meanwhile (a
// double-click) would stack a second editor on the same file: refused while one is opening (null).
async function editStacked(x, path, cx, starter = null) {
  if (x.floatOpening) return null;
  x.floatOpening = true;
  try { return await openFloating(path, { kind: "dialog", starter, owner: x.floatOwner }); }
  finally { x.floatOpening = false; }
}

// From the window's init: read the settings file, switches and installed agents once,
// then re-read the files every 3 seconds so CLI flips and external edits show while open.
export function packageInit(view, cx) {
  view.wsx = {
    text: null, // ~/.herdr/settings.jsonc as last read (null: there's none)
    settings: parseSettings(null),
    resume: null, // { on, count, ready }
    guide: null, // { on, bytes }
    known: shared("new-menu.agents")?.[""] ?? [],
    hidden: shared(HIDDEN) ?? [],
    busy: false, // a Features or Experimental write is in flight
    gen: 0, // counts those writes (at their start and end), so a read from before one is dropped
    hiding: 0, // count of in-flight flipAgent saves
    loading: null, // active load() promise, to prevent overlapping polls
    apps: null, // Default external app's makings: { catalogInstalled, macApps, system } (findApps)
    appsLoading: false,
    // Quiet hours' Custom: its two times, and whether Custom is picked while the file has none of its own.
    quietFrom: InputState.new({ value: "", placeholder: "22:00" }),
    quietTo: InputState.new({ value: "", placeholder: "08:00" }),
    quietCustom: false,
    quickAdd: InputState.new({ value: "", placeholder: "Add a reply" }), // Quick replies' box
    quickFocused: false,
    unread: null, // why settings.jsonc is there but couldn't be read
    broker: newBroker(),
    browser: newBrowser(),
    desk: null, // Desktop notifications: herdr-ws-notify --status's answer (deskfacts parseDeskStatus)
    deskBusy: true, // until that answer comes (and while --on / --off run): the switch is greyed
    deskAt: 0,
    // The stacked editor (editStacked()): this window's own id for its close stamp, and the last stamp seen.
    floatOwner: `settings-${Math.random().toString(36).slice(2, 10)}`,
    floatOpening: false, // an editor is on its way (editStacked()): a second press waits
    floatSeen: stampsStart(shared(FLOAT_STAMPS)),
  };
  for (const input of [view.wsx.quietFrom, view.wsx.quietTo]) {
    input.on("change", (_e, cx) => cx.notify());
    input.on("submit", (_e, cx) => saveQuiet(view.wsx, cx));
  }
  view.wsx.quickAdd.on("change", (_e, cx) => cx.notify());
  view.wsx.quickAdd.on("submit", (_e, cx) => addQuick(view.wsx, cx));
  view.wsx.quickAdd.on("focus", (_e, cx) => { view.wsx.quickFocused = true; cx.notify(); });
  view.wsx.quickAdd.on("blur", (_e, cx) => { view.wsx.quickFocused = false; cx.notify(); });
  accountsInit(view, cx);
  skillsInit(view, cx);
  appIconInit(view);
  phoneInit(view, cx);
  if (checking()) return;
  if (view.section === "phone") phoneShown(view, cx);
  // App icon (appicon.js): what's picked and the tiles' pictures, read each time it's shown.
  if (view.section === "appicon") appIconShown(view, cx);
  // Skills (skills.js): its list read each time it's shown (in the background; it's quick).
  if (view.section === "skills") skillsShown(view, cx);
  // Accounts (accounts.js): read when shown, and its usage again every USAGE_AGE while it stays shown.
  if (view.section === "accounts") accountsShown(view, cx);
  if (view.section === "browser") sweepHandoffs();
  cx.timer.every(USAGE_AGE, (cx) => { if (view.section === "accounts") accountsShown(view, cx); });
  const refresh = (cx) => cx.spawn(async (cx) => {
    if (await load(view.wsx)) {
      // A file that can't be read closes Default external app's list (its choices are greyed).
      if (view.picking === APP_PICK && view.wsx.settings.error) view.picking = null;
      cx.notify();
    }
    if (view.section === "files" && (await findApps(view.wsx))) cx.notify();
    if (view.section === "vault" && (await readBroker(view.wsx))) cx.notify();
    if (view.section === "browser" && (await readBrowser(view.wsx))) cx.notify();
    if (view.section === "features" && (await readDesk(view.wsx))) cx.notify();
  });
  refresh(cx);
  cx.timer.every(3000, refresh);
  // The editors' stamps (shared "workspaces.files.stamps", floatfacts stampsSeen): this window's own, and
  // any about the guide or settings.jsonc (a window from the switcher's guide command saves the same file).
  // Its own editor closed and sent the file on to Files (to: "files", its Open in Files): this window closes too, so Files beside the
  // terminal is seen, as Open log does. Else the keyboard back to this window, once (Herdr gives it to
  // the frame, where Esc closes Settings all the same; a second, later focus could pull the keyboard from
  // an editor opened again meanwhile) and not while another editor is on its way; when it saved, the
  // files read again at once (the guide's row, the red box, Skills' list) instead of at the next 3 s
  // read. A read of shared state every 100 ms, so an Esc right after the editor closed finds the window.
  cx.timer.every(100, (cx) => {
    const x = view.wsx, { seen, hits } = stampsSeen(shared(FLOAT_STAMPS), x.floatSeen, { owner: x.floatOwner, wants: (p) => p === guideFile() || p === file() });
    x.floatSeen = seen;
    if (!hits.length) return;
    const closed = hits.filter((h) => h.mine && h.event === "close").pop();
    if (closed?.to === "files") { if (props()?.overlay) closeOverlay(props().overlay); return; }
    if (closed && !x.floatOpening) view.handle?.focus();
    if (hits.some((h) => h.saved)) {
      refresh(cx);
      if (view.section === "skills") skillsShown(view, cx);
    }
    cx.notify();
  });
  // Features opened: Desktop notifications' state read at once, not at the next 3 s read (the switch
  // is greyed until it answers). Only a comparison every 250 ms; nothing redraws unless it reads.
  // The Add cookies dialog closed (its own stamp, shared COOKIES_KEY): the keyboard back here, the
  // profiles read again, and what it added said under its profile.
  view.wsx.cookiesSeen = shared(COOKIES_KEY)?.at ?? 0;
  cx.timer.every(200, (cx) => {
    const x = view.wsx, c = shared(COOKIES_KEY);
    if (!c || !(c.at > x.cookiesSeen)) return;
    x.cookiesSeen = c.at;
    if (c.owner !== x.floatOwner) return;
    view.handle?.focus();
    const b = x.browser ?? (x.browser = newBrowser());
    if (c.added && typeof c.added.ws === "string") {
      const def = (shared("workspaces.defs") ?? []).find((d) => d.id === c.added.ws);
      b.after = { key: profileKey({ workspace: c.added.ws, name: "workspace" }), kind: "added", text: addedLine(def?.name ?? c.added.ws, c.added.host), at: Date.now() };
      cx.timer.after(AFTER_MS + 50, (cx) => cx.notify());
    }
    cx.spawn(async (cx) => { await readBrowser(x, true); cx.notify(); });
  });
  // Updates' Workspaces group: redrawn while Check now waits for the switcher, a look runs, or Copied shows.
  cx.timer.every(300, (cx) => {
    const x = view.wsx;
    if (!x.updAsked && !x.updCopiedAt && !shared(UPDATES_KEY)?.checking) return;
    if (x.updAsked && checkNow(x.updAsked, shared(UPDATES_KEY), Date.now()) === "button") x.updAsked = null;
    if (x.updCopiedAt && Date.now() - x.updCopiedAt >= 1500) x.updCopiedAt = null;
    cx.notify();
  });
  let shownSection = view.section;
  cx.timer.every(250, (cx) => {
    // Phone's experiment went off while its page is shown: to the switch that brings it back.
    if (view.section === "phone" && !phoneListed()) { view.section = "experimental"; view.picking = null; cx.notify(); }
    if (view.section === shownSection) return;
    // Leaving Browser takes back a question it asked (Uninstall, a profile's Reset).
    if (shownSection === "browser" && view.wsx.browser) view.wsx.browser.confirm = null;
    if (shownSection === "phone") phoneLeft(view);
    shownSection = view.section;
    if (view.section === "phone") phoneShown(view, cx);
    if (view.section === "features") cx.spawn(async (cx) => { if (await readDesk(view.wsx)) cx.notify(); });
    if (view.section === "accounts") accountsShown(view, cx);
    if (view.section === "skills") skillsShown(view, cx);
    if (view.section === "appicon") appIconShown(view, cx);
    if (view.section === "browser") {
      sweepHandoffs();
      cx.spawn(async (cx) => { if (await readBrowser(view.wsx, false, true)) cx.notify(); });
    }
  });
  cx.spawn(async (cx) => {
    view.wsx.known = await knownAgents().catch(() => view.wsx.known);
    cx.notify();
  });
}

// Reads the package files on disk. Guards against overlapping polls (when wait is false),
// in-flight Features or Experimental writes (x.busy), and in-flight + menu saves (x.hiding).
async function load(x, wait = false) {
  if (x.loading) {
    if (!wait) return false;
    await x.loading;
  }
  const p = (async () => {
    if (!x.busy) {
      // A write that started and finished during this read changed gen: the text read is from
      // before it, so it mustn't go back into the page or shared state.
      const gen = x.gen;
      let unread = null;
      const text = await readTextFile(file()).catch((e) => { unread = errMsg(e).replace(/^`[^`]*`: /, ""); return null; });
      if (!x.busy && x.gen === gen) {
        x.text = text;
        x.unread = unread;
        x.settings = parseSettings(text);
        // A hand edit of the file reaches the mods that follow it while this window is open
        // (ws-agents reads the file into shared state too, but only every minute).
        if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
        fillQuiet(x);
      }
    }
    const sw = async (path) => ((await readTextFile(path).catch(() => null)) ?? "").trim() !== "off";
    const resumeDir = `${home()}/.herdr/resume`;
    let count = 0;
    for (const core of await fs.readdir(resumeDir).catch(() => [])) {
      count += (await fs.readdir(`${resumeDir}/${core}`).catch(() => [])).filter((f) => f.endsWith(".cmd")).length;
    }
    const config = await readTextFile(`${home()}/${window()?.platform === "windows" ? "AppData/Roaming" : ".config"}/herdr-core/config.toml`).catch(() => null);
    x.resume = { on: await sw(`${resumeDir}/switch`), count, ready: (config ?? "").includes("herdr-ws-resume") };
    const guideText = await readTextFile(guideFile()).catch(() => null);
    x.guide = { on: await sw(`${home()}/.herdr/guide/switch`), bytes: guideText ? guideText.length : 0 };
    if (!x.hiding) {
      const hidden = parseHidden(await readTextFile(hiddenFile(home())).catch(() => null));
      if (!x.hiding) {
        x.hidden = hidden;
        if (JSON.stringify(hidden) !== JSON.stringify(shared(HIDDEN))) setShared(HIDDEN, hidden);
      }
    }
  })();
  x.loading = p;
  try {
    await p;
    return true;
  } finally {
    if (x.loading === p) x.loading = null;
  }
}

// One experiment or add-on flipped: only its value changes in the file. edit is withExperiment
// or withFeature, isOn experimentOn or featureOn. The new value is the opposite of what the file
// says now (not the page's last read, up to 3 seconds old). What's set in shared state is the
// whole parse (experiments and features both), so neither page's change hides the other's.
function setSetting(x, edit, isOn, key, cx) {
  if (x.busy) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const next = edit(old, key, !isOn(was, key));
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : `${tilde(file())} isn't in a shape this switch can change safely (a setting that isn't true or false, or written twice); change it in the file`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      setShared("workspaces.settings", x.settings);
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// The tab bar's setting chosen (Settings > Agents): only its value changes in the file
// (withTabsSetting, comments kept), and shared "workspaces.settings" gets the whole parse, so the
// tab bar follows at once.
const setTabsSetting = (x, value, cx) => setTopSetting(x, value, tabsSetting, withTabsSetting, "tabs", cx);
// The switcher's Recent in Active chosen (Settings > Features, Switcher), the same way.
const setActiveRecent = (x, value, cx) => setTopSetting(x, value, activeRecentSetting, withActiveRecentSetting, "active-recent", cx);

// Quiet helpers on or off (Settings > Agents), the same way: herdr-ws-quiet reads the file at each look.
const setQuietHelpers = (x, on, cx) => setTopSetting(x, on, (s) => s.quietHelpers !== false, withQuietHelpers, QUIET_SETTING.key, cx);

function setTopSetting(x, value, get, withIt, key, cx) {
  if (x.busy || x.settings.error) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const next = was.error || get(was) !== value ? withIt(old, value) : old;
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : `${tilde(file())} isn't in a shape this can change safely (a "${key}" value that isn't a plain value, or written twice); change it in the file`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// One Files setting chosen: only its value changes in the file (withFileSetting, comments kept),
// and shared "workspaces.settings" gets the whole parse, so open Files views and the Cmd-click
// handler follow at once. The value the file already has isn't written again (the page's own
// read can be 3s old, so that's checked on the file, not on the page).
function setFileSetting(x, key, value, cx) {
  if (x.busy || x.settings.error) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const next = was.error || fileSetting(was, key) !== value ? withFileSetting(old, key, value) : old;
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : `${tilde(file())} isn't in a shape this can change safely (a "files" value that isn't a plain value, or written twice); change it in the file`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// One Automations setting chosen: only its value changes in the file (withAutomationSetting,
// comments kept), and shared "workspaces.settings" gets the whole parse, so the runner, the
// Automations screen's drafter and the background runner follow it.
function setAutomationSetting(x, key, value, cx) {
  if (x.busy || x.settings.error) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const next = was.error || automationSetting(was, key) !== value ? withAutomationSetting(old, key, value) : old;
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : `${tilde(file())} isn't in a shape this can change safely (an "automations" value that isn't a plain value, or written twice); change it in the file`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// A quick answer added (Quick replies' Add, or Enter in its box) or taken out (a line's ×): one entry of
// "quickReplies" changes in the file (withQuickReply, comments kept), and shared "workspaces.settings" gets the
// whole parse, so the next Reply opened shows it. A file that can't be read is left alone. The box empties once
// its line is in the file, unless something else was typed meanwhile.
function addQuick(x, cx) {
  const typed = x.quickAdd?.value() ?? "";
  if (quickWhy(x.settings.quickReplies, typed)) return;
  changeQuick(x, { add: typed }, cx, () => { if (x.quickAdd.value() === typed) x.quickAdd.set_value(""); });
}
function changeQuick(x, change, cx, done) {
  if (x.busy || x.settings.error || x.unread) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file());
      const was = parseSettings(old);
      const next = withQuickReply(old, change); // null: refused
      if (next == null) {
        throw new Error(was.error ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : (change.add != null && quickWhy(was.quickReplies, change.add))
          || `"${QUICK_SETTING.key}" can't be changed safely from here; edit ${tilde(file())}`);
      }
      if (next !== old) await writeTextFile(file(), next, old);
      x.text = next;
      x.settings = parseSettings(next);
      if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
      done?.();
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// One Vault default chosen: only its value changes in the file (withVaultSetting, comments kept),
// and shared "workspaces.settings" gets the whole parse, so an open Vault and the bell follow it.
function setVaultSetting(x, key, value, cx) {
  if (x.busy || x.settings.error) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const next = was.error || vaultSetting(was, key) !== value ? withVaultSetting(old, key, value) : old;
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC; fix it in the file first`
          : `${tilde(file())} isn't in a shape this can change safely (a "vault" value that isn't a plain value, or written twice); change it in the file`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      if (JSON.stringify(x.settings) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", x.settings);
    } catch (e) {
      notify({ title: "Couldn't change it", body: errMsg(e), level: "error" });
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// The broker row's state on the view: the last status answer, why it couldn't be read, the op
// running, the last op's failure, whether Uninstall is asking, and when the status was read.
const newBroker = () => ({ status: null, readError: null, busy: null, error: null, confirm: false, at: 0, reading: false });
const isMac = () => (window()?.platform ?? "macos") === "macos";

// herdr-ws-secret broker status --json, when the last read is 10 s old (or force), never during
// an action (its own read follows it). Not on macOS there's nothing to ask. True when it read.
// Desktop notifications' state: herdr-ws-notify --status, when Features is shown and the last answer
// is 30 s old, or force (after a flip: a read already on its way is waited for, since it may have
// started before the flip, and then it reads again). The switch stays greyed until it answers.
async function readDesk(x, force = false) {
  if (x.deskReading) {
    if (!force) return false;
    await x.deskReading.catch(() => null);
  }
  if (!force && x.desk && Date.now() - x.deskAt < 30000) return false;
  const reading = (async () => {
    const r = await exec(bin("herdr-ws-notify"), ["--status"], { timeout: 10000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    x.desk = parseDeskStatus(r);
    x.deskAt = Date.now();
    x.deskBusy = false;
  })();
  x.deskReading = reading;
  try { await reading; return true; } finally { if (x.deskReading === reading) x.deskReading = null; }
}

// The switch: herdr-ws-notify --on / --off (it writes ~/.herdr/notify/switch), then --status again.
function flipDesk(x, cx) {
  if (x.deskBusy || !x.desk || x.desk.on === null) return;
  const on = !x.desk.on;
  x.deskBusy = true;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(bin("herdr-ws-notify"), [on ? "--on" : "--off"], { timeout: 10000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    if (r.code !== 0) notify({ title: "Couldn't change it", body: String(r.stderr || r.stdout).trim() || "herdr-ws-notify failed.", level: "error" });
    await readDesk(x, true);
    cx.notify();
  });
}

async function readBroker(x, force = false) {
  const b = x.broker ?? (x.broker = newBroker());
  if (!isMac() || b.reading || (b.busy && !force) || (!force && Date.now() - b.at < 10000)) return false;
  b.reading = true;
  try {
    const r = await exec(bin("herdr-ws-secret"), STATUS_ARGS, { timeout: 20000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    const { status, error } = parseBrokerStatus(r);
    if (status) b.status = status;
    b.readError = error;
    b.at = Date.now();
    return true;
  } finally {
    b.reading = false;
  }
}

// One of the row's buttons. "confirm-uninstall" and "cancel" only ask or stop asking; the others
// run herdr-ws-secret (an install builds the broker, so it may take a minute), then read the
// status again. A failure's first line stays under the row until the next action.
function brokerAct(x, op, cx) {
  const b = x.broker ?? (x.broker = newBroker());
  if (b.busy) return;
  const press = pressBroker(b, op);
  b.confirm = press.confirm;
  // Asking (or not) shows at once, not at the next status read.
  cx.notify();
  if (!press.run) return;
  const what = BROKER_OPS[press.run];
  b.busy = press.run;
  b.error = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const r = await exec(bin("herdr-ws-secret"), what.args, { timeout: 300000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
      b.error = actionError(r);
      await readBroker(x, true);
    } finally {
      b.busy = null;
      cx.notify();
    }
  });
}

// Settings > Browser's state on the view: Lightpanda's last status answer and why it couldn't be
// read, the sessions and profiles (and why they couldn't be read), the op running ({ op, key }),
// the last op's failure ({ op, key, text }), the question asked ({ op, key, at }: pressBrowser),
// when it was read, the read on its way (a promise), and when a read last moved the sessions' rows.
// after: the line under a profile after an action ({ key, kind: "added" | "unlinked", text, at });
// linksChangedAt: when a read last moved the links' rows (a Remove within 500 ms waits).
const newBrowser = () => ({ status: null, readError: null, sessions: [], profiles: [], sessionsError: null, profilesError: null, busy: null, failed: null, confirm: null, at: 0, reading: null, listChangedAt: 0, linksChangedAt: 0, after: null });
// What the Add cookies dialog says when it closes (ws-vault cookiefacts.js ADDED_KEY).
const COOKIES_KEY = "workspaces.browser.cookies";
const browserWindows = () => window()?.platform === "windows";

// engine status, list --all and profile list --all, at once, when the last read is 10 s old (or
// force; soon: the page was just opened, so a read 1 s old is enough), never during an action (its
// own read follows it) nor while the window can't be seen. On native Windows there's nothing to ask.
// A forced read (after an action) waits for one already on its way, which may have started before
// the action, and then reads again, as readDesk does. A read that moves the sessions' rows notes
// when (pressBrowser ignores a Close within 500 ms), and a question whose target is gone goes.
async function readBrowser(x, force = false, soon = false) {
  const b = x.browser ?? (x.browser = newBrowser());
  if (browserWindows()) return false;
  if (b.reading) {
    if (!force) return false;
    await b.reading.catch(() => null);
  }
  if (!force && (b.busy || window()?.visible === false || Date.now() - b.at < (soon ? 1000 : 10000))) return false;
  const reading = (async () => {
    const run = (args) => exec(bin("herdr-ws-browser"), args, { timeout: 20000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    const [st, ss, ps] = await Promise.all([run(ENGINE_STATUS_ARGS), run(SESSIONS_ARGS), run(PROFILES_ARGS)]);
    const { status, error } = parseEngineStatus(st);
    if (status) b.status = status;
    b.readError = error;
    const sessions = parseSessions(ss), profiles = parseProfiles(ps);
    if (sessions.sessions) {
      if (sessionsMoved(b.sessions, sessions.sessions)) b.listChangedAt = Date.now();
      b.sessions = sessions.sessions;
    }
    b.sessionsError = sessions.error;
    if (profiles.profiles) {
      if (linksMoved(b.profiles, profiles.profiles)) b.linksChangedAt = Date.now();
      b.profiles = profiles.profiles;
    }
    b.profilesError = profiles.error;
    b.confirm = keepConfirm(b.confirm, { status: b.status, sessions: b.sessions, profiles: b.profiles });
    b.at = Date.now();
  })();
  b.reading = reading;
  try {
    await reading;
    return true;
  } finally {
    if (b.reading === reading) b.reading = null;
  }
}

// One of the page's buttons. target: { key, id?, ws?, name? } (the session or profile pressed).
// "confirm-uninstall", "confirm-reset" and "cancel" only ask or stop asking; Uninstall and Reset
// run only on the question's own second press, 500 ms or more after it (pressBrowser). The others
// run herdr-ws-browser (an install downloads about 90 MB, so it may take minutes), then read
// everything again. A failure's first line stays under its row until the next action.
function browserAct(x, op, target, cx) {
  const b = x.browser ?? (x.browser = newBrowser());
  if (b.busy) return;
  const key = target?.key ?? null;
  const press = pressBrowser(b, op, Date.now(), key);
  b.confirm = press.confirm;
  cx.notify();
  if (!press.run) return;
  const args = press.run === "install" ? ENGINE_INSTALL_ARGS
    : press.run === "uninstall" ? ENGINE_UNINSTALL_ARGS
    : press.run === "close" ? CLOSE_ARGS(target.id, target.ws)
    : press.run === "close-all" ? CLOSE_ALL_ARGS
    : press.run === "unlink" ? UNLINK_ARGS(target.ws, target.name, target.secret, target.host)
    : RESET_PROFILE_ARGS(target.name, target.ws);
  b.busy = { op: press.run, key };
  b.failed = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const r = await exec(bin("herdr-ws-browser"), args, { timeout: press.run === "install" ? 300000 : 30000 }).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
      const text = browserActionError(r);
      b.failed = text ? { op: press.run, key, text } : null;
      b.after = !text && press.run === "unlink" ? { key: target.pkey, kind: "unlinked", text: unlinkedLine(target.secret), at: Date.now() } : null;
      if (b.after) cx.timer.after(AFTER_MS + 50, (cx) => cx.notify());
      await readBrowser(x, true);
    } finally {
      b.busy = null;
      b.confirm = null;
      cx.notify();
    }
  });
}

// A handoff file a save left (Herdr killed between writing it and ingest) holds a pasted value
// until a herdr-ws-secret run removes it (each run removes those over a minute old): one run, the
// cheapest, each time Browser is shown.
function sweepHandoffs() {
  exec(bin("herdr-ws-secret"), ["help"], { timeout: 10000 }).catch(() => null);
}

// Add cookies…: ws-vault's dialog, stacked over this window and modal (it holds a paste), on the
// workspace shown behind Settings. It saves and links by itself and says so when it closes.
function openAddCookies(x, cx) {
  const b = x.browser ?? (x.browser = newBrowser());
  if (b.busy || x.cookiesOpening) return;
  x.cookiesOpening = true;
  b.after = null;
  b.failed = null;
  cx.notify();
  try {
    openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 520, props: { cookies: { ws: shared("workspaces.active") ?? null, owner: x.floatOwner } } });
  } finally {
    // A double-click opens one: the second press comes before this lets go.
    cx.timer.after(600, () => { x.cookiesOpening = false; });
  }
}

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
// Saved custom quiet hours into Custom's two boxes, once per saved value, when both are empty and
// Custom isn't being changed: otherwise they'd show their 22:00 / 08:00 placeholders under
// "Now: 23:00 – 07:00". Once: boxes emptied to type new times aren't refilled by the next read.
export function fillQuiet(x) {
  const quiet = automationSetting(x.settings, "quiet-hours");
  if (!quiet || quiet === "22:00-08:00" || x.quietCustom || !x.quietFrom || !x.quietTo) return;
  if (x.quietFilled === quiet) return;
  x.quietFilled = quiet;
  if (x.quietFrom.value() || x.quietTo.value()) return;
  const [a, b] = String(quiet).split("-");
  x.quietFrom.set_value(a ?? ""); x.quietTo.set_value(b ?? "");
}
const twoDigits = (v) => { const m = HHMM.exec(String(v ?? "").trim()); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null; };
// Custom quiet hours, from the two boxes: saved when both are times and they differ.
function saveQuiet(x, cx) {
  const from = twoDigits(x.quietFrom?.value()), to = twoDigits(x.quietTo?.value());
  if (!from || !to || from === to) {
    notify({ title: "Quiet hours need two different times", body: "Write them as HH:MM, like 22:00 and 08:00.", level: "warning" });
    return;
  }
  x.quietCustom = false;
  setAutomationSetting(x, "quiet-hours", `${from}-${to}`, cx);
}

// Default external app's makings, once a window (true when found now): the editors installed
// (their commands on PATH, as Files' Open in finds them) and, on macOS and Linux, the apps the system
// offers for a text file and the one it opens text with (a sample file under appHome()/data/ws-settings).
async function findApps(x) {
  if (x.apps || x.appsLoading) return false;
  x.appsLoading = true;
  try {
    const platform = window()?.platform ?? "macos";
    let catalogInstalled = [], macApps = [], system = null;
    {
      const bins = EDITOR_CATALOG.map((e) => e.binary).join(" ");
      const r = await exec("sh", ["-c", `for b in ${bins}; do { command -v "$b" || command -v "$b.cmd"; } >/dev/null 2>&1 && printf '%s\\n' "$b"; done; true`]).catch(() => null);
      const found = new Set(String(r?.stdout ?? "").split("\n").filter(Boolean));
      catalogInstalled = EDITOR_CATALOG.filter((e) => found.has(e.binary)).map((e) => e.id);
    }
    if (platform === "macos") {
      const dir = `${appHome()}/data/ws-settings`;
      await exec("sh", ["-c", 'mkdir -p "$1" && { [ -f "$1/sample.txt" ] || printf "text\\n" >"$1/sample.txt"; }', "sample", dir]).catch(() => null);
      const jxa = 'function run(argv) { ObjC.import("AppKit"); const ws = $.NSWorkspace.sharedWorkspace, fm = $.NSFileManager.defaultManager, url = $.NSURL.fileURLWithPath(argv[0]); const urls = ws.URLsForApplicationsToOpenURL(url), def = ws.URLForApplicationToOpenURL(url); const out = []; for (let i = 0; i < urls.count && i < 60; i++) { const u = urls.objectAtIndex(i), p = u.path.js; let b = null; try { const bb = $.NSBundle.bundleWithURL(u); b = bb && bb.bundleIdentifier ? bb.bundleIdentifier.js : null; } catch (e) {} out.push({ name: fm.displayNameAtPath(p).js, path: p, bundle: b || null }); } return JSON.stringify({ apps: out, system: def && def.path ? def.path.js : null }); }';
      const r = await exec("osascript", ["-l", "JavaScript", "-e", jxa, `${dir}/sample.txt`], { timeout: 5000 }).catch(() => null);
      try { const o = JSON.parse(r?.stdout || "{}"); macApps = o.apps ?? []; system = o.system ?? null; } catch { /* the editors alone */ }
    }
    if (platform === "linux") {
      // The desktop's apps for a text file (their .desktop files), as macOS's list above.
      const dir = `${appHome()}/data/ws-settings`;
      await exec("sh", ["-c", 'mkdir -p "$1" && { [ -f "$1/sample.txt" ] || printf "text\\n" >"$1/sample.txt"; }', "sample", dir]).catch(() => null);
      const r = await exec("sh", ["-c", LINUX_APPS_SH, "apps", `${dir}/sample.txt`], { timeout: 5000 }).catch(() => null);
      ({ apps: macApps, system } = parseLinuxApps(r?.stdout));
    }
    if (platform === "windows") {
      // The apps Windows' Open with lists for a text file (ws-files' winapps.ps1).
      const dir = `${appHome()}/data/ws-settings`, w = (p) => p.replace(/\//g, "\\");
      await exec("sh", ["-c", 'mkdir -p "$1" && { [ -f "$1/sample.txt" ] || printf "text\\n" >"$1/sample.txt"; }', "sample", dir]).catch(() => null);
      const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", w(`${appHome()}/mods/ws-files/winapps.ps1`), "list", w(`${dir}/sample.txt`)], { timeout: 8000 }).catch(() => null);
      ({ apps: macApps, system } = parseLinuxApps(r?.stdout));
    }
    x.apps = { catalogInstalled, macApps, system };
    return true;
  } finally {
    x.appsLoading = false;
  }
}

// Give every agent the guide, or none: herdr-ws-agent --guide on / off.
function flipGuide(x, cx) {
  const on = !(x.guide?.on ?? true);
  x.guide = { ...(x.guide ?? { bytes: 0 }), on };
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(bin("herdr-ws-agent"), ["--guide", on ? "on" : "off"]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
    if (r.code !== 0) notify({ title: "Couldn't change it", body: String(r.stderr || r.stdout).trim() || "herdr-ws-agent failed.", level: "error" });
    await load(x, true);
    cx.notify();
  });
}

// Edit opens ~/.herdr/AGENTS.md stacked over this window (editStacked()), which stays on Agents; with
// none yet, it's first written from the starter (create-only, floatfile.js) and the row reads it.
function editGuide(x, cx) {
  cx.spawn(async (cx) => {
    if (await editStacked(x, guideFile(), cx, guideStarter)) { await load(x, true); cx.notify(); }
  });
}

// Copy the shell line: the config.toml line for this platform on the clipboard; "Copied" on the
// button for 1.5 s, or the clipboard command's error as a toast.
function copyResume(x, cx) {
  cx.spawn(async (cx) => {
    const r = await exec("sh", ["-c", COPY, "sh", resumeLine(window()?.platform ?? "macos")]).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    if (r.code === 0) { x.resumeCopiedAt = Date.now(); cx.timer.after(1600, (cx) => cx.notify()); }
    else notify({ title: "Couldn't copy it", body: String(r.stderr || r.stdout || "").trim() || "The clipboard command failed.", level: "error" });
    cx.notify();
  });
}

// Bring agents back after a restart, or not: herdr-ws-resume --on / --off.
function flipResume(x, cx) {
  const on = !(x.resume?.on ?? true);
  x.resume = { ...(x.resume ?? { count: 0, ready: true }), on };
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(bin("herdr-ws-resume"), [on ? "--on" : "--off"]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
    if (r.code !== 0) notify({ title: "Couldn't change it", body: String(r.stderr || r.stdout).trim() || "herdr-ws-resume failed.", level: "error" });
    await load(x, true);
    cx.notify();
  });
}

// One agent's switch: shown in the + menu or not. The switch moves at once, the file follows;
// a file that can't be written puts it back as the file has it.
function flipAgent(x, key, cx) {
  const cur = shared(HIDDEN) ?? x.hidden ?? [];
  const hide = !cur.includes(key);
  x.hidden = hide ? [...cur, key] : cur.filter((k) => k !== key);
  x.hiding = (x.hiding ?? 0) + 1;
  setShared(HIDDEN, x.hidden);
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      try { x.hidden = await saveHidden({ home, readTextFile, writeTextFile }, key, hide); }
      catch (e) {
        notify({ title: "Couldn't change the + menu", body: `${tilde(hiddenFile(home()))}: ${errMsg(e)}`, level: "error" });
        x.hidden = parseHidden(await readTextFile(hiddenFile(home())).catch(() => null));
      }
      setShared(HIDDEN, x.hidden);
    } finally {
      x.hiding = Math.max(0, (x.hiding ?? 1) - 1);
    }
    cx.notify();
  });
}

// --- Updates: Workspaces' group (updatefacts.js) ---

// Whether the Updates row in the list gets its dot for Workspaces (Herdr's own ready update lights it too).
export const updatesDot = () => updateDot(shared(UPDATES_KEY), shared("workspaces.settings"));
const UPDATE_AWAY = "Show the sidebar to check for updates";

// Check now: the switcher's sidebar copy looks (shared ASK); with it away nothing would, so the row says so.
function askUpdateCheck(x, cx) {
  if (!switcherHere()) { x.updAway = true; watchAway(x, cx); cx.notify(); return; }
  x.updAway = false;
  x.updAsked = Date.now();
  setShared(UPDATES_ASK, { at: x.updAsked });
  cx.notify();
}

// Copy update command: the installer's line for this platform on the clipboard (COPY, as Copy the shell
// line); "Copied" on the button for 1.5 s, or the clipboard command's error as a toast.
function copyUpdate(x, cx) {
  cx.spawn(async (cx) => {
    const r = await exec("sh", ["-c", COPY, "sh", updateCommand(window()?.platform ?? "macos")]).catch((e) => ({ code: 1, stdout: "", stderr: errMsg(e) }));
    if (r.code === 0) x.updCopiedAt = Date.now();
    else notify({ title: "Couldn't copy it", body: String(r.stderr || r.stdout || "").trim() || "The clipboard command failed.", level: "error" });
    cx.notify();
  });
}

// The automatic looks' switch: only "check" in "updates" changes (withUpdatesCheck, comments kept), and
// shared "workspaces.settings" gets the whole parse (the switcher and the dots follow at once). A file
// that isn't valid JSONC is left as it is and the row says why. Turned on, the switcher looks at once
// (with the sidebar away, nothing would: the row says "Show the sidebar to check for updates").
function setUpdatesCheck(x, cx) {
  if (x.busy) return;
  x.busy = true;
  x.gen = (x.gen ?? 0) + 1;
  x.updError = null;
  cx.spawn(async (cx) => {
    try {
      const old = await readTextFile(file()).catch(() => null);
      const was = parseSettings(old);
      const on = was.error ? !x.settings.updates?.check : !was.updates.check;
      const next = withUpdatesCheck(old, on);
      if (next == null) {
        throw new Error(was.error
          ? `${tilde(file())} isn't valid JSONC (${was.error}), so nothing was written: fix it in the file first.`
          : `${tilde(file())} isn't in a shape this switch can change safely ("updates" or its "check" isn't true or false, or is written twice); change it in the file.`);
      }
      if (next !== old) await writeTextFile(file(), next, old ?? undefined);
      x.text = next;
      x.settings = parseSettings(next);
      setShared("workspaces.settings", x.settings);
      if (on) {
        if (switcherHere()) { x.updAway = false; x.updAsked = Date.now(); setShared(UPDATES_ASK, { at: x.updAsked }); }
        else { x.updAway = true; watchAway(x, cx); } // nothing would look: the row says so, as Check now does
      }
    } catch (e) {
      x.updError = errMsg(e);
    }
    x.gen += 1;
    x.busy = false;
    cx.notify();
  });
}

// Settings > Updates' Workspaces group, under Herdr's and herdr-core's: drawn as their rows (title, what
// the look found, What's new and the button beside it), then the switch for automatic looks.
export function updatesBlock(view) {
  const t = theme();
  const x = view.wsx;
  if (!x) return div();
  const u = shared(UPDATES_KEY) ?? null;
  const r = rowOf(u);
  const away = x.updAway && !switcherHere();
  const state = checkNow(x.updAsked, u, Date.now());
  const quiet = (text, color) => div().px(12).py(5).text_size(13).text_color(color).child(text);
  const check = state === "checking" ? quiet("Checking\u2026", t.dim)
    : state === "done" ? quiet("\u2713 Up to date", t.ansi2)
    : button(t, "wsx-u-check", "Check now", (_e, cx) => askUpdateCheck(x, cx));
  // "Copy update command" always holds the width; "Copied" sits over it while it shows, so nothing moves.
  const copied = Boolean(x.updCopiedAt) && Date.now() - x.updCopiedAt < 1500;
  const copy = button(t, "wsx-u-copy", div().when(copied, (el) => el.text_color("#00000000")).child("Copy update command"), (_e, cx) => copyUpdate(x, cx))
    .relative().when(copied, (el) => el.child(div().absolute().inset_0().flex().items_center().justify_center().child("Copied")));
  const lines = [
    r.kind !== "error" && { text: r.line, color: t.muted },
    r.kind === "error" && { text: r.line, color: t.blocked },
    away && { text: UPDATE_AWAY, color: t.muted },
  ].filter(Boolean);
  const head = h_flex().w_full().min_h(52).px(16).py(12).gap(12).items_center().flex_wrap()
    .child(v_flex().flex_grow(1).flex_basis(130).min_w(0).gap(3)
      .child(div().text_size(13.5).text_color(t.foreground).child(r.title))
      .children(lines.map((l) => div().text_size(12).line_height("17px").text_color(l.color).child(l.text))))
    .child(div().flex_none().max_w_full().child(h_flex().max_w_full().flex_wrap().gap(8)
      .child(button(t, "wsx-u-whats-new", "What's new", (_e, cx) => cx.open_url(r.url)))
      .when(Boolean(r.ready), (el) => el.child(copy))
      .child(check)));
  const command = updateCommand(window()?.platform ?? "macos");
  const ws = v_flex().id("wsx-u-ws").w_full().child(head)
    .when(Boolean(r.ready), (el) => el.child(div().w_full().px(16).pb(12).child(div().id("wsx-u-command").w_full().p(10).rounded(8)
      .border_1().border_color(t.border).bg(t.background).font_family("JetBrains Mono").text_size(12).line_height("17px").text_color(t.foreground).child(command))));
  const broken = x.settings.error;
  const auto = x.settings.updates?.check !== false;
  const autoLine = x.updError ?? (broken ? `${tilde(file())} isn't valid JSONC (${broken}): this stays on until it's fixed.` : auto ? "" : "Off: Workspaces looks only when you press Check now.");
  const autoRow = row(t, "wsx-u-auto", UPDATES_SETTING.title, UPDATES_SETTING.what, autoLine,
    toggle(t, "wsx-u-auto-switch", auto, (_e, cx) => setUpdatesCheck(x, cx), Boolean(broken) || x.busy),
    Boolean(x.updError || broken));
  return group(t, "Workspaces", [ws, autoRow],
    "Run the update command in a terminal: it installs the latest release, replacing what changed and adding what's new. Your workspaces, tasks, presets and automations aren't touched.");
}

// --- drawn as Herdr's Settings window draws them (our own copies, so a change to Herdr's
// methods can't break these pages). The containers (heading, card, row, caption, a state's row)
// are look.js', in Herdr 0.1.19's style; the controls are here. ---
function toggle(t, id, on, onClick, off = false) {
  return div().id(id).w(36).h(20).rounded(10).p(2).flex()
    .bg(on ? t.accent : t.hover).when(on, (el) => el.justify_end())
    .when(off, (el) => el.opacity(0.4))
    .when(!off, (el) => el.cursor_pointer().on_click(onClick))
    .child(div().w(16).h(16).rounded(8).bg(on ? t.accent_foreground : t.muted));
}

// A choice of values, drawn as Herdr's Appearance picker (an unchosen one keeps a clear border, so
// nothing moves when the choice does). off: greyed, no clicks. The chosen one isn't clickable.
function segmented(t, id, values, now, onPick, off = false) {
  return h_flex().p(2).gap(2).rounded(8).border_1().border_color(t.border).bg(t.background)
    .when(off, (el) => el.opacity(0.4))
    .children(values.map((v) => div().id(`${id}-${v.value}`).px(12).py(4).rounded(6).border_1().text_size(13)
      .when(now === v.value, (el) => el.bg(t.raised).text_color(t.foreground).border_color(t.border))
      .when(now !== v.value, (el) => el.border_color("#00000000").text_color(t.muted)
        .when(!off, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onPick(v.value, cx))))
      .child(v.label)));
}

// A page whose add-on is off in Features (Secrets, Automations): one line under its sentence, with
// the way to Features (the window's own section switch).
function offLine(t, view, title) {
  return h_flex().id("wsx-off").flex_wrap().gap_x(4).px(2).text_size(12.5).line_height("18px")
    .child(div().text_color(t.working).child(`${title} is off in Settings > Features.`))
    .child(div().id("wsx-off-features").text_color(t.accent).cursor_pointer().hover((s) => s.opacity(0.8))
      .on_click((_e, cx) => { view.section = "features"; view.picking = null; cx.notify(); }).child("Open Features"));
}

// The red box of a settings file that isn't valid JSONC, with Open the file at its right.
function badFile(t, x, words, top, bottom) {
  return h_flex().id("wsx-bad-file").mt(top).mb(bottom).p(10).gap(10).items_start().rounded(8).bg(withAlpha(t.blocked, "1f"))
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(div().text_size(12.5).line_height("18px").text_color(t.blocked).child(words)))
    .child(button(t, "wsx-bad-file-open", "Open the file", (_e, cx) => { editStacked(x, file(), cx); }, `Edit ${tilde(file())} over Settings`));
}

function button(t, id, label, onClick, tip = "") {
  return div().id(id).px(12).py(5).rounded(7).border_1().border_color(t.border).bg(t.raised).cursor_pointer()
    .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click(onClick).child(label);
}

// Quick replies: a cell per line with a quiet ×, then the box and Add. A settings file that can't be used gets the
// pages' red box over the card, the default three greyed under it.
function quickGroup(t, x) {
  const lines = x.settings.quickReplies;
  // When the lines last moved: a × pressed within 500 ms of it does nothing (a double-click would take the next one too).
  const seen = JSON.stringify(lines);
  if (x.quickSeen !== seen) { if (x.quickSeen != null) x.quickAt = Date.now(); x.quickSeen = seen; }
  const bad = x.settings.error ? `isn't valid JSONC (${x.settings.error})` : x.unread ? `can't be read (${x.unread})` : null;
  const typed = x.quickAdd?.value() ?? "";
  const why = bad ? `${tilde(file())} can't be changed until it's fixed` : quickWhy(lines, typed);
  const cells = lines.map((line, i) => cell(`wsx-q-${i}`)
    .child(div().id(`wsx-q-${i}-line`).flex_1().min_w(0).truncate().text_size(13.5).text_color(bad ? t.muted : t.foreground).child(line))
    .child(h_flex().id(`wsx-q-${i}-x`).size(24).flex_none().rounded(6).items_center().justify_center().text_color(t.dim)
      .when(Boolean(bad), (el) => el.opacity(0.4))
      .when(!bad, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Remove")
        .on_click((_e, cx) => { if (!tooSoon(x.quickAt, Date.now())) changeQuick(x, { remove: line, at: i }, cx); }))
      .child(svg("mods/workspace-chrome/x.svg").size(13))));
  const add = cell("wsx-q-add").gap(8)
    .when(Boolean(x.quickAdd), (el) => el.child(Input.new(x.quickAdd).flex_1().min_w(0).h(28).px(9).rounded(6).border_1()
      .border_color(x.quickFocused ? t.accent : t.input).bg(t.background).text_size(13).text_color(t.foreground)))
    .child(h_flex().id("wsx-q-add-go").h(28).px(12).flex_none().items_center().rounded(7).border_1().border_color(t.border).bg(t.raised)
      .text_size(13).text_color(t.foreground)
      .when(Boolean(why), (el) => el.opacity(0.45).tooltip(why))
      .when(!why, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => addQuick(x, cx)))
      .child("Add"));
  return group(t, QUICK_SETTING.title, [...(lines.length ? cells : [stateRow(t, "wsx-q-none", "empty", "No quick replies: a Reply shows only its box.")]), add],
    `Shown as chips over the box when you Reply to an agent from the bell or Needs you. A click sends it; ${window()?.platform === "macos" ? "⌥-click" : "Alt+click"} puts it in the box.`,
    { above: bad ? badFile(t, x, `${tilde(file())} ${bad}. Defaults stay in effect until it's fixed.`, 0, 8) : null });
}

function agentsPage(t, x) {
  const g = x.guide ?? { on: true, bytes: 0 };
  const guideSize = g.bytes < 1024 ? `${g.bytes} bytes` : `${(g.bytes / 1024).toFixed(1)} KB`;
  const guideNote = !x.guide ? "" : !g.bytes ? "No guide yet" : g.on ? `On: ${guideSize}` : "Off: agents go without it";
  const guideBtn = !x.guide || g.bytes ? "Edit" : "Write one";
  const guideTip = g.bytes ? `Edit ${tilde(guideFile())} over Settings` : `Write ${tilde(guideFile())} from the starter and edit it over Settings`;

  const r = x.resume ?? { on: true, count: 0, ready: true };
  const resumeNote = !x.resume ? ""
    : !r.ready ? "Not set up in herdr-core's config.toml: run the installer again, or add the shell line from the README's Install."
    : !r.on ? "Off: tabs come back as shells"
    : r.count === 1 ? "On: 1 agent would come back" : `On: ${r.count} agents would come back`;

  // Not set up: Copy the shell line under the note. "Copy the shell line" always holds the width;
  // "Copied" sits over it while it shows, so the button never changes size.
  const copied = Date.now() - (x.resumeCopiedAt ?? 0) < 1500;
  const resumeCopy = h_flex().id("wsx-s-resume-copy").relative().h(24).px(9).gap(5).items_center().rounded(6).border_1().border_color(t.input)
    .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => copyResume(x, cx))
    .child(svg("mods/ws-settings/copy.svg").size(12).flex_none())
    .child(div().when(copied, (el) => el.text_color("#00000000")).child("Copy the shell line"))
    .when(copied, (el) => el.child(div().absolute().left(26).child("Copied")));
  const hidden = shared(HIDDEN) ?? x.hidden ?? [];
  const installed = x.known.filter((a) => a.installed);
  const shown = new Set(shownAgents(installed, hidden).map((a) => a.key));
  // By the names the rows above use (hidefacts' line takes keys; its copies stay as they are).
  const missing = notInstalledLine(x.known.map((a) => ({ ...a, key: a.name || a.key })));
  const iconOf = (a) => !a.icon
    ? svg("mods/workspace-chrome/terminal.svg").size(16).flex_none().text_color(t.muted)
    : (a.tint ? svg(a.icon).text_color(t.foreground) : image(a.icon)).size(16).flex_none().rounded(3);

  // The page's title heads its first card (the tab bar's one choice, first, as the picked design
  // has it); its sentence is that card's caption.
  return page(
    group(t, "Agents", [row(t, "wsx-s-tabs", TABS_SETTING.title, TABS_SETTING.what, null,
      segmented(t, "wsx-s-tabs-seg", TABS_SETTING.values, tabsSetting(x.settings), (v, cx) => setTabsSetting(x, v, cx), Boolean(x.settings?.error)))],
      "What agents started through the launcher get, which agents the + menu lists, and where their tabs show."),
    group(t, "Starting agents", [row(t, "wsx-s-guide", "Herdr guide for every agent",
      "Agents started through the launcher get ~/.herdr/AGENTS.md, how to use automations, helpers and the board, before the workspace's own instructions.",
      guideNote,
      h_flex().gap(10).items_center()
        .child(button(t, "wsx-s-guide-edit", guideBtn, (_e, cx) => editGuide(x, cx), guideTip))
        .child(toggle(t, "wsx-s-guide-switch", g.on, (_e, cx) => flipGuide(x, cx)))),
    row(t, "wsx-s-resume", "Bring agents back after a restart",
      "Claude and Antigravity agents started through the launcher continue their conversation after a reboot or a logout.",
      x.resume && !r.ready ? v_flex().items_start().gap(8).child(div().child(resumeNote)).child(resumeCopy) : resumeNote,
      toggle(t, "wsx-s-resume-switch", r.on, (_e, cx) => flipResume(x, cx)),
      Boolean(x.resume && !r.ready && r.on)),
    row(t, "wsx-s-quiet", QUIET_SETTING.title, QUIET_SETTING.what, null,
      toggle(t, "wsx-s-quiet-switch", x.settings?.quietHelpers !== false, (_e, cx) => setQuietHelpers(x, x.settings?.quietHelpers === false, cx), Boolean(x.settings?.error)))]),
    quickGroup(t, x),
    // Each installed agent a row of the card; checking and none are a row too. The sentence over
    // the list, the not-installed line and the closing sentence are its caption.
    group(t, "In the + menu", installed.length ? installed.map((a) => {
      const on = shown.has(a.key);
      return cell(`wsx-a-${a.key}`)
        .child(iconOf(a))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(on ? t.foreground : t.muted).child(a.name))
        .when(!on, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child("hidden")))
        .child(toggle(t, `wsx-a-${a.key}-switch`, on, (_e, cx) => flipAgent(x, a.key, cx)));
    }) : [stateRow(t, "wsx-a-none", x.known.length ? "empty" : "reading", x.known.length ? "No agents are installed here." : "Checking installed agents…")],
    ["The tab bar's + lists the agents installed here. Turn off the ones you don't use; a right-click on an agent in the + menu hides it too.",
      missing, "Hidden agents are only left out of the + menu. Presets and automations can still start them."],
    { count: installed.length > 0 ? countLine(x.known, hidden) : undefined }));
}

// Keep running and Start at login (key "on" | "login"): the switch moves at once and its line says
// "Turning on…" until the switcher's answer (shared "workspaces.runner") agrees, or 20 s pass (a
// failure is the switcher's own toast). With the switcher away nothing would take the ask: the line
// says so instead.
const RUNNER_WAIT = 20000;
// The ask still on its way (the switcher hasn't answered it yet), or null.
function runnerPending(x, runner) {
  const a = x.runnerAsk;
  return a && Date.now() - a.at < RUNNER_WAIT && Boolean(runner[a.key]) !== a.want ? a : null;
}
function askRunner(x, key, want, cx) {
  // One at a time: a click while one is on its way does nothing (its line says what's happening).
  if (runnerPending(x, shared("workspaces.runner") ?? {})) return;
  if (!switcherHere()) { x.runnerAway = key; watchAway(x, cx); cx.notify(); return; }
  x.runnerAway = null;
  x.runnerAsk = { key, want, at: Date.now() };
  setShared("workspaces.runner.set", { [key]: want, at: Date.now() });
  cx.notify();
  cx.timer.after(RUNNER_WAIT + 100, (cx) => cx.notify());
}

// Automations: the background runner (Keep running, Start at login), then the limits and quiet
// hours and the drafter from "automations" in the settings file. A broken file: one note, those
// three greyed at their defaults (what the runner uses until it's fixed); the runner's switches
// still work, since they don't live in the file.
function automationsPage(t, x, view) {
  const broken = x.settings.error;
  const off_ = !featureOn(x.settings, "automations");
  const off = Boolean(broken) || x.busy;
  const runner = shared("workspaces.runner") ?? { on: false, running: false };
  // An ask still on its way: the switch shows what was asked.
  const ask = runnerPending(x, runner);
  const away = x.runnerAway && !switcherHere() ? x.runnerAway : null;
  const onShown = ask?.key === "on" ? ask.want : Boolean(runner.on);
  const loginShown = ask?.key === "login" ? ask.want : Boolean(runner.login);
  const turning = (key) => (ask?.key === key ? (ask.want ? "Turning on…" : "Turning off…") : away === key ? AWAY : null);
  const runnerNote = turning("on") ?? (!runner.on ? "Off: they run while Herdr is open"
    : !runner.running ? "On, but not running yet"
    : runner.via === "launchd" || runner.via === "systemd" || runner.via === "task" ? `On: running via ${runner.via === "task" ? "Task Scheduler" : runner.via}${runner.pid ? ` (pid ${runner.pid})` : ""}`
    : `On: running in herdr-core${runner.pid ? ` (pid ${runner.pid})` : ""}`);
  const platform = window()?.platform ?? "macos";
  const mac = platform === "macos";
  const canLogin = mac || platform === "linux" || platform === "windows";
  const loginNote = turning("login") ?? (!canLogin ? "macOS, Linux and Windows only."
    : runner.login ? `On: ${tilde(runner.plist || (mac ? `${home()}/Library/LaunchAgents/dev.herdr.ws-runner.plist` : `${home()}/.config/systemd/user/herdr-ws-runner.service`))}` : "");
  const s = (key) => AUTOMATIONS_SETTINGS.find((a) => a.key === key);
  const val = (key) => automationSetting(x.settings, key);
  const quiet = val("quiet-hours");
  const quietNow = x.quietCustom ? "custom" : quiet == null ? "off" : quiet === "22:00-08:00" ? "22:00-08:00" : "custom";
  const pickQuiet = (v, cx) => {
    if (v === "custom") {
      // Custom: the boxes, filled with what's there (or the usual night), and Save.
      const [a, b] = String(quiet ?? "22:00-08:00").split("-");
      x.quietFrom?.set_value(a ?? ""); x.quietTo?.set_value(b ?? "");
      x.quietCustom = true;
      cx.notify();
      return;
    }
    x.quietCustom = false;
    setAutomationSetting(x, "quiet-hours", v === "off" ? null : v, cx);
  };
  const time = (state) => div().w(64).child(Input.new(state).h(28).px(8).rounded(7).border_1().border_color(t.border).bg(t.background)
    .text_size(13).text_color(t.foreground).font_family("JetBrains Mono"));
  const quietRow = row(t, "wsx-au-quiet", "Quiet hours for desktop sound",
    "Mute background desktop notification sounds overnight while Herdr is closed. Everything still shows in the bell and History.",
    quietNow === "custom" && !x.quietCustom && quiet ? `Now: ${quiet.replace("-", " – ")}` : "",
    v_flex().gap(8).items_end()
      .child(segmented(t, "wsx-au-quiet-seg", [{ value: "off", label: "Off" }, { value: "22:00-08:00", label: "22:00 – 08:00" }, { value: "custom", label: "Custom" }], quietNow, pickQuiet, off))
      .when(quietNow === "custom" && !off && Boolean(x.quietFrom), (el) => el.child(h_flex().gap(6).items_center()
        .child(time(x.quietFrom)).child(div().text_size(13).text_color(t.dim).child("–")).child(time(x.quietTo))
        .child(button(t, "wsx-au-quiet-save", "Save", (_e, cx) => saveQuiet(x, cx), "Save these quiet hours")))),
    false, Boolean(broken));
  const drafters = [{ value: "auto", label: "Auto" }, { value: "claude", label: "Claude" }, { value: "codex", label: "Codex" }, { value: "agy", label: "Antigravity" }, { value: "pi", label: "Pi" }];
  return page(
    off_ && offLine(t, view, "Automations"),
    broken && badFile(t, x, `${tilde(file())} isn't valid JSONC (${broken}). Defaults stay in effect until it's fixed.`, 0, 0),
    group(t, "While Herdr is closed", [
      row(t, "wsx-s-runner", "Keep running",
        "Automations and board cards' pull requests keep running in a background process after you close Herdr. Turning it off turns off Start at login too.",
        runnerNote,
        toggle(t, "wsx-s-runner-switch", onShown, (_e, cx) => askRunner(x, "on", !onShown, cx)),
        Boolean(!ask && away !== "on" && runner.on && !runner.running)),
      row(t, "wsx-au-login", "Start at login",
        canLogin ? `Install a ${mac ? "macOS LaunchAgent" : platform === "windows" ? "scheduled task (Task Scheduler)" : "systemd user unit"} so automations run after a reboot without opening Herdr. Shell scripts run without starting herdr-core.`
          : "Start the background runner when you sign in, so automations run after a reboot without opening Herdr.",
        loginNote,
        toggle(t, "wsx-au-login-switch", loginShown, (_e, cx) => askRunner(x, "login", !loginShown, cx), !canLogin),
        false, !canLogin),
    ], `Background runner, limits, quiet hours and drafter defaults. Saves to ${tilde(file())}.`),
    group(t, "Limits & quiet hours", [
      row(t, "wsx-au-parallel", s("max-parallel").title,
        "When a global schedule fires in several workspaces at once, extra runs queue instead of starting all at once.", "",
        segmented(t, "wsx-au-parallel-seg", s("max-parallel").values, val("max-parallel"), (v, cx) => setAutomationSetting(x, "max-parallel", v, cx), off),
        false, Boolean(broken)),
      quietRow,
    ]),
    group(t, "Authoring", [
      row(t, "wsx-au-drafter", "Drafter",
        "Which installed CLI turns your words into an automation when you click Draft it or Change it. Auto tries Claude, Codex, Antigravity, then Pi.", "",
        segmented(t, "wsx-au-drafter-seg", drafters, val("drafter"), (v, cx) => setAutomationSetting(x, "drafter", v, cx), off),
        false, Boolean(broken)),
    ]));
}

function experimentalPage(t, x) {
  const broken = x.settings.error;
  // The page's title heads the one card; its sentence is the card's caption.
  const intro =
    "Features that are new, or lean on things other programs don't promise to keep the same. Each is off until you turn it on, and says why it's experimental.";
  return page(
    broken && badFile(t, x, `${tilde(file())} isn't valid JSONC (${broken}). These stay off until it's fixed.`, 0, 0),
    group(t, "Experimental", EXPERIMENTS.filter((e) => !e.only || e.only === (window()?.platform ?? "macos")).map((e) => {
      const on = experimentOn(x.settings, e.key);
      return row(t, `wsx-x-${e.key}`, e.title, e.what, `Why it's experimental: ${e.why.charAt(0).toLowerCase()}${e.why.slice(1)}`,
        toggle(t, `wsx-x-${e.key}-switch`, on, (_e, cx) => setSetting(x, withExperiment, experimentOn, e.key, cx), Boolean(broken) || x.busy));
    }), intro));
}

// Features: the add-ons in their groups, a switch each. A row that's off says what's gone and
// what stays; Automations says how many there are while on. A broken file: one note, every
// switch greyed and drawn on (everything acts as on until it's fixed).
function featuresPage(t, x) {
  const broken = x.settings.error;
  const autos = automationCount(shared("workspaces.automations"));
  const groups = [];
  for (const f of FEATURES) {
    const g = groups.find((y) => y.name === f.group);
    if (g) g.list.push(f);
    else groups.push({ name: f.group, list: [f] });
  }
  // Desktop notifications go under the bell's row, in its group (Notifications).
  const desk = x.desk;
  const deskOn = desk?.on === true;
  const line = deskLine(desk, window()?.platform ?? "macos");
  const deskRow = row(t, "wsx-f-desktop", DESK_TITLE, DESK_ABOUT, line.text,
    toggle(t, "wsx-f-desktop-switch", deskOn, (_e, cx) => flipDesk(x, cx), Boolean(x.deskBusy) || !desk || desk.on === null),
    line.warn, !deskOn);
  // The page's sentence is the first card's caption.
  return page(
    broken && badFile(t, x, `${tilde(file())} isn't valid JSONC (${broken}). Everything stays on until it's fixed.`, 0, 0),
    groups.map((g, i) => group(t, g.name, g.list.flatMap((f) => {
      const on = featureOn(x.settings, f.key);
      const extra = broken ? "" : f.key === "automations" ? automationsLine(autos, on) : on ? (f.key === "browser" ? "Manage engine, sessions and profiles in Settings > Browser." : "") : f.off;
      const r = row(t, `wsx-f-${f.key}`, f.title, f.what, extra,
        toggle(t, `wsx-f-${f.key}-switch`, on, (_e, cx) => setSetting(x, withFeature, featureOn, f.key, cx), Boolean(broken) || x.busy),
        false, !on);
      return f.key === "notifications" ? [r, deskRow] : [r];
    }), i === 0 ? "Turn off what you don't use. Off hides it everywhere and stops its background work; nothing is deleted, so on brings it back as it was." : null)),
    // The switcher's one choice, after the add-ons.
    group(t, "Switcher", [row(t, "wsx-f-active-recent", ACTIVE_RECENT_SETTING.title, ACTIVE_RECENT_SETTING.what, null,
      segmented(t, "wsx-f-active-recent-seg", ACTIVE_RECENT_SETTING.values, activeRecentSetting(x.settings), (v, cx) => setActiveRecent(x, v, cx), Boolean(broken) || x.busy))]));
}

const APP_PICK = "wsx-files-app"; // the window's `picking` while Default external app's list is open

// Default external app: the app chosen (a trigger drawn as Herdr's font button) and, open, its
// list under it: Automatic, then the apps (appChoices), the chosen one checked. Closes on a pick,
// a press outside it, Escape (the window's), a section change and a file that can't be read.
function appPicker(t, x, view, now, off) {
  const open = view.picking === APP_PICK && !off;
  const choices = appChoices({ ...(x.apps ?? {}), current: now });
  const close = (cx) => { view.picking = null; view.handle?.focus(); cx.notify(); };
  const trigger = h_flex().id("wsx-files-app").w(220).px(12).py(6).gap(8).items_center().rounded(7).border_1()
    .border_color(open ? t.accent : t.border).bg(t.raised)
    .when(off, (el) => el.opacity(0.4))
    .when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
      if (open) return close(cx);
      view.picking = APP_PICK;
      view.handle?.focus();
      cx.notify();
      cx.spawn(async (cx) => { if (await findApps(x)) cx.notify(); });
    }))
    .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(now == null ? t.muted : t.foreground).child(appLabel(choices, now)))
    .child(svg("mods/ws-settings/chevron-down.svg").size(12).flex_none().text_color(t.dim));
  const item = (id, label, tag) => {
    const on = id === now;
    return h_flex().id(`wsx-files-app-${id ?? "auto"}`).flex_none().h(30).px(9).gap(8).items_center().rounded(6).cursor_pointer()
      .when(on, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { close(cx); setFileSetting(x, "default-app", id, cx); })
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground).child(label))
      .when(Boolean(tag), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(tag)))
      .child(div().w(12).flex_none().when(on, (el) => el.child(svg("frame/settings/check.svg").size(12).text_color(t.accent))));
  };
  // Rows and the line keep their height (flex_none), so a long list scrolls instead of squeezing.
  const list = v_flex().id("wsx-files-app-list").w(260).max_h(280).overflow_y_scroll().p(5).rounded(9).border_1().border_color(t.border).bg(t.background)
    .on_mouse_down_out((_e, cx) => close(cx))
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .child(item(null, "Automatic", "editor first"))
    .child(div().flex_none().my(4).h(1).bg(t.border))
    .children(choices.map((a) => item(a.id, a.label, a.tag)))
    .when(!x.apps, (el) => el.child(div().px(9).py(6).text_size(12).text_color(t.dim).child("Looking for installed apps…")));
  return Popup.new("wsx-files-app-pop", trigger).anchor("top_right").when(open, (el) => el.content(list));
}

// Files: Files' defaults in two groups, each row its control. Cmd-click Off says what happens and
// greys Files to catch. A broken file: one note, every row and control greyed and drawn at the
// defaults (what Files and the Cmd-click handler use until it's fixed).
function filesPage(t, x, view) {
  const broken = x.settings.error;
  const val = (key) => fileSetting(x.settings, key);
  const off = Boolean(broken) || x.busy;
  const words = (s) => platformWords(s, window()?.platform ?? "macos");
  const f = (key) => FILES_SETTINGS.find((s) => s.key === key);
  const choiceRow = (key, greyed = false) => {
    const s = f(key), now = val(key);
    return row(t, `wsx-files-${key}`, words(s.title), words(s.what), key === "cmd-click" && now === "off" && !broken ? words(s.off) : "",
      segmented(t, `wsx-files-${key}-seg`, s.values, now, (v, cx) => setFileSetting(x, key, v, cx), off || greyed),
      false, Boolean(broken) || greyed);
  };
  const ign = f("show-ignored"), app = f("default-app");
  const clickOff = val("cmd-click") === "off";
  // The page's two sentences are the first card's caption (two lines, so the path never breaks at
  // one of its slashes).
  return page(
    broken && badFile(t, x, `${tilde(file())} isn't valid JSONC (${broken}). Defaults stay in effect until it's fixed.`, 0, 0),
    group(t, "Viewing", [
      choiceRow("markdown"),
      row(t, "wsx-files-default-app", app.title, app.what, "", appPicker(t, x, view, val("default-app"), off), false, Boolean(broken)),
      row(t, "wsx-files-show-ignored", ign.title, ign.what, "",
        toggle(t, "wsx-files-show-ignored-switch", val("show-ignored"), (_e, cx) => setFileSetting(x, "show-ignored", !val("show-ignored"), cx), off),
        false, Boolean(broken)),
    ], [words("Defaults for the Files view and Cmd-clicked paths."), `Changes apply immediately and save to ${tilde(file())}.`]),
    group(t, "Opening from terminals", [choiceRow("cmd-click"), choiceRow("catch", clickOff)]));
}

// A button of the broker row, drawn as the Automations screen's: primary (solid), plain, or
// danger (red words). Greyed and not clickable while an action runs.
function actButton(t, id, label, kind, enabled, onClick) {
  return h_flex().id(id).h(30).px(12).flex_none().items_center().rounded(7).border_1()
    .border_color(kind === "primary" ? t.solid : t.border).bg(kind === "primary" ? t.solid : t.raised)
    .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? t.blocked : t.foreground)
    .text_size(13).font_medium().when(!enabled, (el) => el.opacity(0.45))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
    .child(label);
}

// Vault: the broker's row (brokerfacts.js brokerView), then the defaults for new secrets and the
// bell, from "vault" in the settings file. A broken file: one note, those three greyed at their
// defaults; the broker's row still works, since it doesn't live in the file.
function vaultPage(t, x, view) {
  const broken = x.settings.error;
  const off_ = !featureOn(x.settings, "vault");
  const off = Boolean(broken) || x.busy;
  const b = x.broker ?? (x.broker = newBroker());
  const v = brokerView(b.status, { mac: isMac(), busy: b.busy, error: b.error, readError: b.readError, confirm: b.confirm, home: home() });
  const tone = (c) => (c.tone === "ok" ? t.done : c.tone === "warn" ? t.working : t.muted);
  const chip = (c) => div().flex_none().h(20).px(7).rounded(10).flex().items_center().text_size(11.5)
    .bg(c.tone === "dim" ? t.raised : withAlpha(tone(c), "24")).text_color(tone(c)).child(c.label);
  // A row of its card, as look.js' row(): the chip beside the title, its facts, note and error under it.
  const brokerRow = h_flex().id("wsx-v-broker").w_full().min_h(52).px(16).py(12).gap(12).items_center()
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(13.5).text_color(t.foreground).child("Protected broker"))
        .when(Boolean(v.chip), (el) => el.child(chip(v.chip))))
      .when(Boolean(v.about), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(v.about)))
      // Each fact unbroken; the line wraps between them (a path never breaks in its middle).
      .when(v.factParts.length > 0, (el) => el.child(h_flex().flex_wrap().gap_x(5).text_size(12).line_height("17px").text_color(t.muted)
        .children(v.factParts.map((part, i) => div().whitespace_nowrap().child(i < v.factParts.length - 1 ? `${part} ·` : part)))))
      .when(Boolean(v.note), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.working).child(v.note)))
      .when(Boolean(v.error), (el) => el.child(h_flex().flex_wrap().gap_x(8).gap_y(4).items_center()
        .child(div().text_size(12).line_height("17px").text_color(t.blocked).child(v.error))
        // The log it names opens in Files, as Open the file does.
        .when(Boolean(v.log), (el) => el.child(div().id("wsx-v-broker-log").h(24).px(9).flex().items_center().rounded(6).border_1().border_color(t.input)
          .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => openFile(x, "log", v.log, cx)).child("Open log")))))
      .when(openAway(x, "log"), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(AWAY))))
    .when(v.buttons.length > 0, (el) => el.child(h_flex().flex_none().gap(8).items_center()
      .children(v.buttons.map((btn) => actButton(t, `wsx-v-broker-${btn.op}`, btn.label, btn.kind, btn.enabled, (_e, cx) => brokerAct(x, btn.op, cx))))));
  const s = (key) => VAULT_SETTINGS.find((a) => a.key === key);
  // Protected needs macOS: elsewhere new secrets are Standard, whatever default-tier says.
  const tierOff = (key) => key === "default-tier" && !isMac();
  const choiceRow = (key) => row(t, `wsx-v-${key}`, s(key).title, s(key).what,
    tierOff(key) ? "New secrets are Standard here: Protected needs macOS." : "",
    segmented(t, `wsx-v-${key}-seg`, s(key).values, tierOff(key) ? "standard" : vaultSetting(x.settings, key), (val, cx) => setVaultSetting(x, key, val, cx), off || tierOff(key)),
    false, Boolean(broken) || tierOff(key));
  // The page's sentence is the first card's caption.
  return page(
    off_ && offLine(t, view, "Secrets"),
    broken && badFile(t, x, `${tilde(file())} isn't valid JSONC (${broken}). Defaults stay in effect until it's fixed.`, 0, 0),
    group(t, "Protected broker (macOS)", [brokerRow],
      `Defaults and the Protected broker for write-only secrets. These settings are kept in ${tilde(file())}.`),
    group(t, "Defaults for new secrets", [choiceRow("default-tier"), choiceRow("default-ttl")]),
    group(t, "Visibility", [choiceRow("notify")]));
}

// A small button of a list row (Close, Close all, Reset, Cancel), drawn as Copy the shell line:
// plain (muted words) or danger (red words). Greyed and not clickable when it can't be pressed.
function smallButton(t, id, label, kind, enabled, onClick, tip = "") {
  return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(6).border_1()
    .border_color(kind === "danger" ? t.border : t.input).bg(t.raised)
    .text_size(11.5).text_color(kind === "danger" ? t.blocked : t.muted)
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .when(!enabled, (el) => el.opacity(0.45))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(onClick))
    .child(label);
}

// A quiet chip beside a row's title (a session's profile, a profile's name).
function pill(t, child) {
  return h_flex().flex_none().h(20).px(7).gap(5).items_center().rounded(10).bg(t.raised).text_size(11.5).text_color(t.muted).child(child);
}

// A workspace's dot in its mark color (none when it isn't known).
const wsDot = (t, color) => div().flex_none().w(8).h(8).rounded(4).bg(color ?? t.dim);

// Browser: Lightpanda's row (browserfacts.js browserEngineView), then the running sessions and the
// saved workspace profiles across every workspace. Nothing here lives in the settings file, so a
// broken file changes nothing on this page; Browser off in Features only stops telling agents.
function browserPage(t, x, view) {
  const off_ = !featureOn(x.settings, "browser");
  const b = x.browser ?? (x.browser = newBrowser());
  const win = browserWindows();
  const engineOp = b.busy && (b.busy.op === "install" || b.busy.op === "uninstall") ? b.busy.op : b.busy ? "other" : null;
  const engineFail = b.failed && (b.failed.op === "install" || b.failed.op === "uninstall") ? b.failed.text : null;
  const v = browserEngineView(b.status, { featureOn: !off_, guideOn: x.guide?.on !== false, sessions: b.sessions.length, platform: window()?.platform ?? "macos", busy: engineOp, error: engineFail, readError: b.readError, confirm: b.confirm?.op === "uninstall", home: home() });
  const tone = (c) => (c.tone === "ok" ? t.done : c.tone === "warn" ? t.working : t.muted);
  const chip = (c) => div().flex_none().h(20).px(7).rounded(10).flex().items_center().text_size(11.5)
    .bg(c.tone === "dim" ? t.raised : withAlpha(tone(c), "24")).text_color(tone(c)).child(c.label);
  const errLine = (text) => div().text_size(12).line_height("17px").text_color(t.blocked).child(text);
  const asking = Boolean(b.confirm) && !b.busy;
  const engineRow = h_flex().id("wsx-b-engine").w_full().min_h(52).px(16).py(12).gap(12).items_center()
    .when(asking && b.confirm.op === "uninstall", (el) => el.on_mouse_down_out((_e, cx) => browserAct(x, "cancel", null, cx)))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(13.5).text_color(t.foreground).child("Lightpanda"))
        .when(Boolean(v.chip), (el) => el.child(chip(v.chip))))
      .when(Boolean(v.about), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(v.about)))
      // Each fact unbroken; the line wraps between them (a path never breaks in its middle).
      .when(v.factParts.length > 0, (el) => el.child(h_flex().flex_wrap().gap_x(5).text_size(12).line_height("17px").text_color(t.muted)
        .children(v.factParts.map((part, i) => div().whitespace_nowrap().child(i < v.factParts.length - 1 ? `${part} ·` : part)))))
      .when(Boolean(v.note), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.working).child(v.note)))
      .when(Boolean(v.error), (el) => el.child(errLine(v.error))))
    .when(v.buttons.length > 0, (el) => el.child(h_flex().flex_none().gap(8).items_center()
      .children(v.buttons.map((btn) => actButton(t, `wsx-b-engine-${btn.op}`, btn.label, btn.kind, btn.enabled, (_e, cx) => browserAct(x, btn.op, null, cx))))));

  // The page's sentence is the engine card's caption; sessions and profiles are cards of their own.
  const top = [off_ && offLine(t, view, "Browser"), group(t, "Headless engine", [engineRow], BROWSER_INTRO)];
  if (win) return page(top);

  const defs = shared("workspaces.defs") ?? [];
  const now = Date.now();
  const failedHere = (op, key) => (b.failed && b.failed.op === op && b.failed.key === key ? b.failed.text : null);
  const head = sessionsHeading(b.sessions, { confirm: b.confirm, busy: b.busy });
  const sessionRows = b.sessions.map((s) => {
    const r = sessionRow(s, defs, now);
    const closing = b.busy?.op === "close" && b.busy.key === r.key;
    const fail = failedHere("close", r.key);
    return cell(`wsx-b-s-${r.key}`)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().flex_wrap().gap(8).items_center()
          .child(div().text_size(13).font_family("JetBrains Mono").text_color(t.foreground).child(r.id))
          .when(Boolean(r.ws), (el) => el.child(pill(t, h_flex().gap(5).items_center().child(wsDot(t, r.ws.color)).child(div().text_size(11).child(r.ws.name)))))
          .child(pill(t, r.profile)))
        .when(Boolean(r.url), (el) => el.child(div().truncate().text_size(12).line_height("17px").text_color(t.muted).child(r.url)))
        .when(r.facts.length > 0, (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(r.facts.join(" · "))))
        .when(Boolean(fail), (el) => el.child(errLine(fail))))
      .child(smallButton(t, `wsx-b-s-${r.key}-close`, closing ? BROWSER_BUSY.close : "Close", "plain", !b.busy,
        (_e, cx) => browserAct(x, "close", { key: r.key, id: r.id, ws: r.workspace }, cx)));
  });
  const closeAllFail = failedHere("close-all", null);
  const after = b.after && now - b.after.at < AFTER_MS ? b.after : null;
  if (b.after && !after) b.after = null;
  const profileRows = b.profiles.flatMap((p) => {
    const r = profileRow(p, defs, { now, confirm: b.confirm, busy: b.busy });
    const fail = failedHere("reset", r.key);
    const target = { key: r.key, ws: r.workspace, name: r.name };
    const line = after && after.key === r.key ? after : null;
    // Its links to Secrets, each a row under it: the secret and the host, why it can't sign in, Remove.
    const links = linkRows(p, { now, busy: b.busy }).map((l) => {
      const lfail = failedHere("unlink", l.key);
      return cell(`wsx-b-l-${l.key}`).pl(34)
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().flex_wrap().gap(6).items_center().text_size(12)
            .child(div().font_family("JetBrains Mono").text_color(t.foreground).child(l.secret))
            .child(div().text_color(t.muted).child(`· ${l.host}`)))
          .when(Boolean(l.problem), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.blocked).child(l.problem)))
          .when(Boolean(lfail), (el) => el.child(errLine(lfail))))
        .child(smallButton(t, `wsx-b-l-${l.key}-unlink`, l.button.label, l.button.kind, l.button.enabled,
          (_e, cx) => browserAct(x, "unlink", { key: l.key, pkey: r.key, ws: r.workspace, name: r.name, secret: l.secret, host: l.host }, cx), l.button.tip));
    });
    return [cell(`wsx-b-p-${r.key}`)
      .when(Boolean(r.note), (el) => el.on_mouse_down_out((_e, cx) => browserAct(x, "cancel", null, cx)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().gap(8).items_center()
          .child(wsDot(t, r.ws.color))
          .child(div().text_size(13.5).text_color(t.foreground).child(r.ws.name))
          .child(pill(t, r.name)))
        .child(div().text_size(12).line_height("17px").text_color(t.muted).child(r.facts.join(" · ")))
        .when(Boolean(r.note), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.working).child(r.note)))
        .when(Boolean(line), (el) => el.child(div().text_size(12).line_height("17px").text_color(line.kind === "added" ? t.done : t.muted).child(line.text)))
        .when(Boolean(fail), (el) => el.child(errLine(fail))))
      .child(h_flex().flex_none().gap(8).items_center()
        .children(r.buttons.map((btn) => smallButton(t, `wsx-b-p-${r.key}-${btn.op}`, btn.label, btn.kind, btn.enabled,
          (_e, cx) => browserAct(x, btn.op, target, cx), btn.tip ?? "")))), ...links];
  });
  // Close all sits at the sessions heading's right; its question, under the heading. An error or
  // nothing yet is a row of the card.
  const closeAll = head.buttons.length > 0 && h_flex().gap(8).items_center()
    .children(head.buttons.map((btn) => smallButton(t, `wsx-b-close-all-${btn.op}`, btn.label, btn.kind, btn.enabled,
      (_e, cx) => browserAct(x, btn.op, null, cx))));
  const sessions = [
    b.sessionsError && stateRow(t, "wsx-b-sessions-error", "error", b.sessionsError),
    closeAllFail && stateRow(t, "wsx-b-close-all-error", "error", closeAllFail),
    !sessionRows.length && !b.sessionsError && stateRow(t, "wsx-b-sessions-none", "empty", NO_SESSIONS),
    ...sessionRows,
  ];
  const ac = addCookiesButton({ secretsOn: featureOn(x.settings, "vault"), busy: b.busy });
  const addCookies = smallButton(t, "wsx-b-add-cookies", ac.label, "plain", ac.enabled && !x.cookiesOpening, (_e, cx) => openAddCookies(x, cx), ac.tip);
  const profiles = [
    b.profilesError && stateRow(t, "wsx-b-profiles-error", "error", b.profilesError),
    !profileRows.length && !b.profilesError && stateRow(t, "wsx-b-profiles-none", "empty", NO_PROFILES),
    ...profileRows,
  ];
  return page(top,
    v_flex().id("wsx-b-sessions-head").w_full()
      // Close all asks first: Cancel and a red "Close N sessions" at its place, what it ends below.
      .when(Boolean(head.note), (el) => el.on_mouse_down_out((_e, cx) => browserAct(x, "cancel", null, cx)))
      .child(group(t, head.title, sessions, null, {
        right: closeAll,
        above: head.note ? div().px(2).pb(8).text_size(12).line_height("17px").text_color(t.working).child(head.note) : null,
      })),
    // Add cookies… at the profiles' heading (as Close all at the sessions'); an after-line goes on
    // the next press anywhere on the page.
    v_flex().id("wsx-b-profiles").w_full()
      .when(Boolean(after), (el) => el.on_mouse_down("left", (_e, cx) => { b.after = null; cx.notify(); }))
      .child(group(t, "Saved workspace profiles", profiles, null, { right: addCookies })));
}

// Settings closes, however (settingsbuild.js adds it to the window's close()).
export const packageClose = (view) => { if (view.section === "phone") phoneLeft(view); };

// The page: the window's body shows it for our section ids ("features", "agents", "appicon", "skills", "accounts", "automations", "phone", "files", "vault", "browser" and "experimental").
export function packagePage(view) {
  const t = theme();
  const x = view.wsx ?? (view.wsx = { text: null, settings: parseSettings(null), resume: null, guide: null, known: [], hidden: [], busy: false, gen: 0, hiding: 0, loading: null, apps: null, appsLoading: false, quietFrom: null, quietTo: null, quickAdd: null, broker: newBroker(), browser: newBrowser() });
  return view.section === UPDATES_SECTION.id ? page(updatesBlock(view)) : view.section === "features" ? featuresPage(t, x) : view.section === "automations" ? automationsPage(t, x, view) : view.section === "files" ? filesPage(t, x, view) : view.section === "vault" ? vaultPage(t, x, view) : view.section === "browser" ? browserPage(t, x, view) : view.section === "experimental" ? experimentalPage(t, x) : view.section === "accounts" ? accountsPage(t, view) : view.section === "skills" ? skillsPage(t, view) : view.section === "appicon" ? appIconPage(t, view) : view.section === "phone" ? phonePage(t, view, { toggle, askRunner, runnerPending, away: (x) => x.runnerAway === "on" && !switcherHere() }) : agentsPage(t, x);
}
