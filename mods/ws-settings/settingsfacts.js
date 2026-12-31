// The package's own settings, ~/.herdr/settings.jsonc, as rules with no imports so
// node can test them. Herdr's settings are its own (~/.config/herdr-app/settings.json);
// these are the Workspaces package's: for now its experimental features, each off
// until turned on in the Settings window's Experimental section (ws-settings) or in the file.
// And which of the package's add-ons are on (Settings > Features), each on until turned off,
// and Files' defaults (Settings > Files, the "files" block), each today's behaviour until changed,
// and how automations run (Settings > Automations, the "automations" block: how many agents at once,
// quiet hours for desktop sounds, which agent drafts one from words),
// and Vault's defaults (Settings > Vault, the "vault" block: a new secret's tier and expiry, and
// when a secret's use shows in the bell),
// and which tabs the tab bar shows (Settings > Agents, Tab bar: the top-level "tabs"),
// and which plans and limits the status bar's Plan usage shows (the "usage" block, written by the
// Plan usage limits panel's Customize in ws-status: only what someone turned on or off).
// And the quick answers a Reply shows over its box (Settings > Agents, Quick replies: the top-level "quickReplies").
// And whether Workspaces looks for its own updates by itself (Settings > Updates, the "updates" block).
// And how every workspace that hasn't chosen its own builds a spec's slices (the "specs" block,
// written by herdr-ws-spec set style --every, from Specs' gear).
// Copied in ws-settings (the screen), ws-agents (which reads it into shared "workspaces.settings"
// for the mods that only draw), ws-switcher (its runners, in the sidebar and the background
// runner), ws-status (its timed usage asks, and Customize's "usage" block) and ws-files (Files and its Cmd-click handler read
// the file themselves, so a change reaches them in seconds); change them together.

export const SETTINGS_FILE = ".herdr/settings.jsonc"; // under home

// Each experiment: its key in "experimental", and what Experimental and the file say about it.
export const EXPERIMENTS = [
  {
    key: "antigravity-wipe",
    title: "Wipe Antigravity conversations",
    what: "Adds Wipe session… to an Antigravity agent's right-click menu in the Agents list: it closes the agent, takes the conversation out of Antigravity's own lists and moves its files into ~/.herdr/trash, so History and Antigravity's /resume no longer show it.",
    why: "It edits Antigravity's own index files (conversation_summaries.db, jetbox_summaries_proto.pb, cache/*.json, history.jsonl), whose format isn't documented: an Antigravity update could change them. It refuses what it can't read, keeps a copy in ~/.herdr/trash first, and waits while another Antigravity runs.",
    recipe: "Right-click an agent for its menu",
  },
  {
    key: "specs",
    title: "Specs",
    what: "A workspace's decisions, specs and documents in a Specs view: agents are shown the decisions that cover their work and their card's spec slice, reviews check changes against both, and you accept and check by hand from the view. Turned on per workspace from the view. While it's off, agents are told nothing about it and nothing is scanned or reviewed; decision and spec files and each workspace's decisions block stay as they are.",
    why: "It has been tried on one feature in one workspace with one agent. Keeping decisions in a repo through a pull request, and reviewing a pull request against a spec, haven't run against GitHub yet. Only an agent's own rules stop it accepting or checking in your name. Maps isn't built.",
    recipe: "Two switches",
  },
  {
    key: "phone",
    title: "Phone",
    what: "Adds the page Phone to this window. There you turn on Herdr on your phone. While this is off the page is gone and no phone gets in, and your phones stay on its list.",
    why: "The app isn't public yet and can't be downloaded. Without it the page does nothing for you.",
    recipe: "Settings > Phone",
    only: "macos",
  },
  {
    key: "listen",
    title: "Listen to a spec",
    what: "Adds Listen to a proposed or accepted spec's page in Specs: a few minutes of two voices, one explaining the spec and one asking what a doubtful reviewer would. One agent writes the script, a second checks it against the spec, and Play opens the episode in your Mac's player. Nothing is made until you press Listen.",
    why: "The voices are made on a web page, Google AI Studio, by an agent that drives your Brave with Claude in Chrome. Google can change that page at any time, and then making an episode fails until Workspaces follows.",
    recipe: "Listen to a spec",
    only: "macos",
  },
];

// Whether Specs is on: the "specs" experiment (it was an add-on in Settings > Features before it was
// released; that key is no longer read). Nothing known yet counts as on, as featureOn: whoever acts
// on it reads the file first (the runners) or follows shared state once it's there.
export const specsOn = (settings) => settings == null || settings?.experimental?.specs === true;

// The package's add-ons Settings > Features can turn off: each one's key in "features". All on
// unless the file says false (a missing key, a missing file and a file that isn't JSONC are on).
// Off hides the add-on everywhere and stops its background work; nothing is deleted.
// board: the Board tab and button, pull request follow-through, GitHub board item status.
// notes, worktrees, history: their screens and every way in. automations: none of them run.
// (Specs is an experiment now: EXPERIMENTS' "specs" and specsOn().)
// usage: the status bar's plan usage and its timed asks. numbers: model, context and
// compactions on Agents rows and in History. notifications: the tab bar's bell, its list and its log.
// vault: the sidebar's Vault row, automations that name secrets (secret_env) don't run, and new agents
// aren't told which secrets there are; no secret is deleted and herdr-ws-secret still works from a terminal. browser: herdr-ws-agent stops telling
// new agents about herdr-ws-browser; Lightpanda and saved profiles stay, and the command still works.
export const FEATURE_KEYS = ["board", "notes", "worktrees", "history", "automations", "usage", "numbers", "notifications", "vault", "browser"];

// What Settings > Features shows for each add-on, in FEATURE_KEYS' order: its group, title, what
// it adds, and the line shown only while it's off (Automations' off line and its count while
// on come from automationsLine()). The file's starter uses the titles and what they add too.
export const FEATURES = [
  { key: "board", group: "Screens", title: "Board",
    what: "Cards for each workspace in a Board tab, with Start, pull request follow-through and the GitHub project view.",
    off: "Off: Board is gone from the tab bar and the Views menu, and Notes can't move a note to the board. Cards stay in each workspace's tasks folder." },
  { key: "notes", group: "Screens", title: "Notes",
    what: "Quick notes for each workspace in a Notes tab.",
    off: "Off: Notes is gone from the tab bar and the Views menu. Notes stay in each workspace's notes folder." },
  { key: "worktrees", group: "Screens", title: "Worktrees",
    what: "Every repo's worktrees in a Worktrees tab, with cleanup and setup scripts.",
    off: "Off: Worktrees is gone from the tab bar and the Views menu. Worktrees and setup scripts stay as they are." },
  { key: "history", group: "Screens", title: "History",
    what: "Every agent's past conversations and automation runs, with Resume.",
    off: "Off: History is gone from the tab bar and the Views menu. Agents keep their own history." },
  { key: "automations", group: "Screens", title: "Automations",
    what: "Agents that run on a schedule or when something happens, such as a card moving or a pull request opening.",
    off: null },
  { key: "usage", group: "Status bar and agent rows", title: "Plan usage",
    what: "Claude's, Antigravity's and Codex's plan limits at the right of the status bar, asked from each agent every 10 minutes.",
    off: "Off: nothing is asked." },
  { key: "numbers", group: "Status bar and agent rows", title: "Agent numbers",
    what: "The model, how full the context is and how often it was compacted, on each agent's row and in History.",
    off: "Off: agent rows show the name and status only." },
  { key: "notifications", group: "Notifications", title: "Notifications bell",
    what: "A bell at the right end of the tab bar: what needs you and what finished, in every workspace.",
    off: "Off: the bell is gone and nothing new is kept. What it kept stays in ~/.herdr/notifications.json." },
  { key: "vault", group: "Screens", title: "Secrets",
    what: "Write-only secrets agents use by name for HTTP calls and commands, from the sidebar's Secrets screen, without ever seeing the values.",
    off: "Off: Secrets is gone from the sidebar, automations that name secrets (secret_env) don't run, and new agents aren't told which secrets there are. No secret is deleted, and herdr-ws-secret still works from a terminal." },
  { key: "browser", group: "Tools", title: "Browser",
    what: "Isolated headless browser (herdr-ws-browser) for agents. When on and Lightpanda is installed, new agents are told about it automatically.",
    off: "Off: new agents aren't told about herdr-ws-browser. Lightpanda and saved profiles stay on disk, and herdr-ws-browser still works from a terminal." },
];

// The comment above "features" in the file, so someone who opens it knows what the block is.
const FEATURES_NOTE = [
  "  // The package's add-ons (Settings > Features), each on unless it's false here. Off hides it",
  "  // everywhere and stops its background work; nothing is deleted, so true brings it back.",
];

// Files' defaults, in Settings > Files' order (its two groups: Viewing, the first three; Opening
// from terminals, the rest): each key in "files", its title and what it does on the page, its
// values (choices: each with its label on the page; "app": an app id or null; "switch": true or
// false) and the default, which is how Files behaved before the setting was there ("cmd-click" excepted: its
// default is the floating window since Files could float; it was "beside" before). A missing
// value, or one that isn't one of these, is the default (parseSettings, fileSetting).
// comment: the lines above the key in the file (with the title in front); off: the line the page
// shows while it's "off".
export const FILES_SETTINGS = [
  { key: "markdown", title: "Markdown & SVG open in", type: "choice", default: "preview",
    values: [{ value: "preview", label: "Preview" }, { value: "source", label: "Source" }, { value: "split", label: "Split" }],
    what: "Starting view for Markdown and SVG files. Split falls back to Preview in narrow panes.",
    comment: "what a .md, .mdx, .markdown or .svg file shows when Files opens it, \"preview\", \"source\" or \"split\" (Preview under 640 px wide). Another one picked in Files is kept for that kind of file until this changes." },
  { key: "default-app", title: "Default external app", type: "app", default: null,
    what: "What Open in starts with before you pick an app for a file type.",
    comment: "the app Open in offers for a kind of file before it has remembered one for it. An app id (\"zed\", \"cursor\", \"vscode\", \"app:<bundle id>\"), \"system\" for the system's default app, or null for an installed code editor first (an image viewer for images)." },
  { key: "show-ignored", title: "Show ignored files", type: "switch", default: false,
    what: "Start with gitignored files (or dotfiles outside git) shown in the tree. The eye button still toggles each view.",
    comment: "whether the tree starts with git-ignored files shown (hidden files outside a git repo), true or false. The eye button still shows or hides them in each Files; a change here resets open Files views." },
  { key: "cmd-click", title: "Cmd-click a file path", type: "choice", default: "window",
    values: [{ value: "window", label: "Floating window" }, { value: "full", label: "Full size" }, { value: "beside", label: "Beside" }, { value: "off", label: "Off" }],
    what: "Where a file or folder Cmd-clicked in a terminal or agent opens.",
    off: "Off: Herdr hands Cmd-clicked paths to macOS as before.",
    comment: "where a path Cmd-clicked (Ctrl-clicked on Linux and Windows) in a terminal opens, \"window\" in Files as a floating window over the terminals, \"full\" in Files full size, \"beside\" the terminal (full size for a terminal on another machine), or \"off\" to leave it to Herdr and the system's opener, as without Files." },
  { key: "catch", title: "Files to catch", type: "choice", default: "text-images-folders",
    values: [{ value: "text-images-folders", label: "Text, images & folders" }, { value: "everything", label: "Everything" }],
    what: "Which Cmd-clicked paths open in Files instead of macOS.",
    comment: "which Cmd-clicked (Ctrl-clicked) paths Files takes, \"text-images-folders\" (text, code, Markdown, SVG, images and folders; other files go to the system's opener) or \"everything\" (every file and folder that's there, binaries shown as Binary). A path that isn't there always goes on. Not used while \"cmd-click\" is \"off\"." },
];
export const FILES_KEYS = FILES_SETTINGS.map((f) => f.key);
export const FILES_DEFAULTS = Object.fromEntries(FILES_SETTINGS.map((f) => [f.key, f.default]));

// Editors with a command line, as Files' Open in knows them: a copy of ws-files' filesfacts.js
// EDITOR_CATALOG (keep them the same), so Settings > Files offers the same ids.
export const EDITOR_CATALOG = [
  { id: "zed", label: "Zed", binary: "zed", bundle: "dev.zed.Zed", lineStyle: "colon", desktop: ["dev.zed.Zed.desktop", "zed.desktop"], exe: "zed.exe" },
  { id: "cursor", label: "Cursor", binary: "cursor", bundle: "com.todesktop.230313mzl4w4u92", lineStyle: "goto", desktop: ["cursor.desktop"], exe: "cursor.exe" },
  { id: "vscode", label: "VS Code", binary: "code", bundle: "com.microsoft.VSCode", lineStyle: "goto", desktop: ["code.desktop"], exe: "code.exe" },
  { id: "vscode-insiders", label: "VS Code Insiders", binary: "code-insiders", bundle: "com.microsoft.VSCodeInsiders", lineStyle: "goto", desktop: ["code-insiders.desktop"], exe: "code - insiders.exe" },
  { id: "windsurf", label: "Windsurf", binary: "windsurf", bundle: "com.exafunction.windsurf", lineStyle: "goto", desktop: ["windsurf.desktop"], exe: "windsurf.exe" },
  { id: "sublime", label: "Sublime Text", binary: "subl", bundle: "com.sublimetext.4", lineStyle: "colon", desktop: ["sublime_text.desktop"], exe: "sublime_text.exe" },
  { id: "idea", label: "IntelliJ IDEA", binary: "idea", bundle: "com.jetbrains.intellij", lineStyle: "line", desktop: ["jetbrains-idea.desktop", "jetbrains-idea-ce.desktop"], exe: "idea64.exe" },
  { id: "webstorm", label: "WebStorm", binary: "webstorm", bundle: "com.jetbrains.WebStorm", lineStyle: "line", desktop: ["jetbrains-webstorm.desktop"], exe: "webstorm64.exe" },
  { id: "goland", label: "GoLand", binary: "goland", bundle: "com.jetbrains.goland", lineStyle: "line", desktop: ["jetbrains-goland.desktop"], exe: "goland64.exe" },
  { id: "pycharm", label: "PyCharm", binary: "pycharm", bundle: "com.jetbrains.pycharm", lineStyle: "line", desktop: ["jetbrains-pycharm.desktop", "jetbrains-pycharm-ce.desktop"], exe: "pycharm64.exe" },
  { id: "xcode", label: "Xcode", binary: "xed", bundle: "com.apple.dt.Xcode", lineStyle: "xed" },
  { id: "android-studio", label: "Android Studio", binary: "studio", bundle: "com.google.android.studio", lineStyle: "line", desktop: ["android-studio.desktop", "jetbrains-studio.desktop"], exe: "studio64.exe" },
  { id: "fleet", label: "Fleet", binary: "fleet", bundle: "fleet.app", lineStyle: "colon", exe: "fleet.exe" },
];

// What Settings > Files' Default external app lists, with the ids Files' Open in knows
// (filesfacts.js mergeApps and pickDefaultApp): the installed editors (catalogInstalled: their ids;
// one the system lists for a text file counts too) with Xcode last, the other apps the system offers
// for a text file (macApps: [{ name, path, bundle }], each once, no helper app inside another .app or
// test browser; on Linux the .desktop files of parseLinuxApps, bundle their desktop id) as
// "app:<bundle>", then "system" (the system's own pick for each file). The app the system opens a
// text file with (system: its path) is tagged "system". current: the setting now; one
// that isn't in the list (written by hand, or not installed here) is added at the end, tagged
// "not found", so it's never hidden. Each: { id, label, tag }.
// The catalog's editor for an app the system lists: by macOS bundle id, Linux desktop id or Windows .exe name.
const catalogFor = (bundle) => {
  const b = String(bundle ?? "").toLowerCase();
  return b ? EDITOR_CATALOG.find((e) => e.bundle.toLowerCase() === b || (e.desktop ?? []).some((d) => d.toLowerCase() === b) || e.exe === b) : undefined;
};

export function appChoices({ catalogInstalled = [], macApps = [], system = null, current = null } = {}) {
  const installed = new Set(catalogInstalled ?? []);
  const editors = [], apps = [], seenBundle = new Set(), seenName = new Set();
  const tagOf = (path) => (system && path === system ? "system" : "");
  const add = (list, a, bundle) => {
    const b = bundle ? String(bundle).toLowerCase() : null, n = a.label.toLowerCase();
    if ((b && seenBundle.has(b)) || seenName.has(n)) return null;
    if (b) seenBundle.add(b);
    seenName.add(n);
    list.push(a);
    return a;
  };
  for (const e of EDITOR_CATALOG) if (installed.has(e.id)) add(editors, { id: e.id, label: e.label, tag: "" }, e.bundle);
  for (const a of Array.isArray(macApps) ? macApps : []) {
    const path = String(a?.path ?? "");
    if (!a?.name || !path) continue;
    if (/\.app\/.+\.app/i.test(path) || /\.app\/Contents\//i.test(path)) continue;
    if (/ms-playwright|puppeteer|Google Chrome for Testing|\/Library\/Caches\/|\/\.cache\//i.test(path)) continue;
    const cat = catalogFor(a.bundle);
    if (cat) {
      const had = editors.find((x) => x.id === cat.id);
      if (had) { if (!had.tag) had.tag = tagOf(path); continue; }
      add(editors, { id: cat.id, label: cat.label, tag: tagOf(path) }, cat.bundle);
      continue;
    }
    add(apps, { id: `app:${a.bundle || a.name}`, label: String(a.name).replace(/\.app$/i, ""), tag: tagOf(path) }, a.bundle);
  }
  const out = [...editors.filter((a) => a.id !== "xcode"), ...editors.filter((a) => a.id === "xcode"), ...apps,
    { id: "system", label: "System default", tag: "per file type" }];
  if (typeof current === "string" && current && !out.some((a) => a.id === current)) out.push({ id: current, label: appLabel(out, current), tag: "not found" });
  return out;
}

// The name of a "default-app" value: "Automatic (editor first)" for null, an app's name from the
// list (or the catalog), else the id as written ("app:<bundle>" without its "app:").
export function appLabel(choices, id) {
  if (id == null) return "Automatic (editor first)";
  const a = (choices ?? []).find((x) => x.id === id && x.tag !== "not found") ?? EDITOR_CATALOG.find((x) => x.id === id);
  if (a) return a.label;
  if (id === "system") return "System default";
  return String(id).startsWith("app:") ? String(id).slice(4) : String(id);
}

// How automations run (Settings > Automations), the same way as Files' settings: each key in
// "automations", its title and what it does, its values (choices; "hours": a time range or null)
// and the default. A missing value, or one that isn't one of these, is the default.
export const AUTOMATIONS_SETTINGS = [
  { key: "max-parallel", title: "Max parallel agent runs", type: "choice", default: 2,
    values: [{ value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }, { value: 0, label: "Unlimited" }],
    what: "How many automations with an agent run at once; the others wait their turn. Run now never waits.",
    comment: "how many automation runs with an agent go at once, 1, 2, 3 or 0 for no limit. More wait their turn, in the order they came; Run now doesn't wait. Shell scripts go 4 at a time." },
  { key: "quiet-hours", title: "Quiet hours", type: "hours", default: null,
    what: "Desktop notifications from automations make no sound during these hours. The bell and History still keep everything.",
    comment: "a time range such as \"22:00-08:00\" (over midnight) when the background runner's desktop notifications make no sound, or null for none. The bell and History still keep everything." },
  { key: "drafter", title: "Drafter", type: "choice", default: "auto",
    values: [{ value: "auto", label: "Automatic" }, { value: "claude", label: "Claude" }, { value: "codex", label: "Codex" }, { value: "agy", label: "Antigravity" }, { value: "pi", label: "Pi" }],
    what: "Which agent writes an automation from your words in Automations.",
    comment: "which agent writes an automation from the words in Automations' describe box: \"auto\" (the first installed of claude, codex, agy and pi) or one of those." },
];
export const AUTOMATIONS_KEYS = AUTOMATIONS_SETTINGS.map((a) => a.key);
export const AUTOMATIONS_DEFAULTS = Object.fromEntries(AUTOMATIONS_SETTINGS.map((a) => [a.key, a.default]));

// The comment above "automations" in the file.
const AUTOMATIONS_NOTE = [
  "  // How automations run (Settings > Automations); a missing or unknown value is the default.",
];

// "22:00-08:00" (or "9:00 - 17:30"), written "HH:MM-HH:MM"; undefined when it isn't a time range
// (or its start is its end).
function hoursValue(v) {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(typeof v === "string" ? v : "");
  if (!m) return undefined;
  const a = `${m[1].padStart(2, "0")}:${m[2]}`, b = `${m[3].padStart(2, "0")}:${m[4]}`;
  return a === b ? undefined : `${a}-${b}`;
}

// An "automations" value as the file means it, or undefined when it isn't one of the key's values.
function automationValue(key, v) {
  const a = AUTOMATIONS_SETTINGS.find((x) => x.key === key);
  if (!a) return undefined;
  if (a.type === "choice") return a.values.some((x) => x.value === v) ? v : undefined;
  if (a.type === "hours") return v === null ? null : hoursValue(v);
  return undefined;
}

// Every automations setting from an "automations" object: its value, else the default.
function readAutomations(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.fromEntries(AUTOMATIONS_KEYS.map((k) => {
    const v = automationValue(k, obj[k]);
    return [k, v === undefined ? AUTOMATIONS_DEFAULTS[k] : v];
  }));
}

// One automations setting, for parseSettings()' result or shared "workspaces.settings" (nothing
// known yet, or a value that isn't one of the key's, is the default).
export function automationSetting(settings, key) {
  const v = automationValue(key, settings?.automations?.[key]);
  return v === undefined ? AUTOMATIONS_DEFAULTS[key] ?? null : v;
}

const automationLines = (a, value) => [
  ...wrap(`${a.title}: ${a.comment}`, "    // "),
  `    "${a.key}": ${JSON.stringify(value)}`,
].join("\n");

// Vault's defaults (Settings > Vault), the same way as the automations': each key in "vault", its
// title and what it does, its values and the default. A missing value, or one that isn't one of
// these, is the default. default-tier and default-ttl only prefill a new secret in Vault; notify
// says which uses of a secret show in the bell.
export const VAULT_SETTINGS = [
  { key: "default-tier", title: "Default tier", type: "choice", default: "standard",
    values: [{ value: "standard", label: "Standard" }, { value: "protected", label: "Protected" }],
    what: "Pre-selected when creating a secret. You can still pick Standard or Protected per entry.",
    comment: "the tier Secrets picks for a new secret, \"standard\" (encrypted in ~/.herdr/vault) or \"protected\" (in the Keychain, used only through the macOS broker). Each secret can still pick its own." },
  { key: "default-ttl", title: "Default expiry", type: "choice", default: "24h",
    values: [{ value: "4h", label: "4h" }, { value: "24h", label: "24h" }, { value: "7d", label: "7d" }, { value: "30d", label: "30d" }, { value: "never", label: "Never" }],
    what: "Expired secrets are refused automatically so temporary cookies and rollout tokens don't linger.",
    comment: "how long a new secret lasts before it's refused, \"4h\", \"24h\", \"7d\", \"30d\" or \"never\". Each secret can still pick its own." },
  { key: "notify", title: "Show secret use in the bell", type: "choice", default: "protected",
    values: [{ value: "off", label: "Off" }, { value: "protected", label: "Protected only" }, { value: "always", label: "Always" }],
    what: "Leaves a quiet bell entry when an agent uses a secret or is refused one (which host or command, never the value). Protected only leaves none for Standard secrets.",
    comment: "which uses of a secret, and tries that were refused, leave a quiet entry in the bell (who, and which host or command; never the value): \"off\", \"protected\" (Protected secrets only) or \"always\"." },
];
export const VAULT_KEYS = VAULT_SETTINGS.map((v) => v.key);
export const VAULT_DEFAULTS = Object.fromEntries(VAULT_SETTINGS.map((v) => [v.key, v.default]));

// The comment above "vault" in the file.
const VAULT_NOTE = [
  "  // Secrets' defaults (Settings > Secrets); a missing or unknown value is the default.",
];

// A "vault" value as the file means it, or undefined when it isn't one of the key's values.
function vaultValue(key, v) {
  const s = VAULT_SETTINGS.find((x) => x.key === key);
  return s && s.values.some((x) => x.value === v) ? v : undefined;
}

// Every Vault setting from a "vault" object: its value, else the default.
function readVault(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.fromEntries(VAULT_KEYS.map((k) => {
    const v = vaultValue(k, obj[k]);
    return [k, v === undefined ? VAULT_DEFAULTS[k] : v];
  }));
}

// One Vault setting, for parseSettings()' result or shared "workspaces.settings" (nothing known
// yet, or a value that isn't one of the key's, is the default).
export function vaultSetting(settings, key) {
  const v = vaultValue(key, settings?.vault?.[key]);
  return v === undefined ? VAULT_DEFAULTS[key] ?? null : v;
}

const vaultLines = (v, value) => [
  ...wrap(`${v.title}: ${v.comment}`, "    // "),
  `    "${v.key}": ${JSON.stringify(value)}`,
].join("\n");

// The tab bar's agent tabs (Settings > Agents, Tab bar): the top-level "tabs", "all" (every tab) or
// "no-agents" (a tab with an agent that has a row in the Agents list is left out while the list is in
// sight: ws-tabs/tabfacts.js). A missing value, or one that isn't one of these, is "no-agents".
export const TABS_SETTING = {
  key: "tabs", title: "Tab bar", default: "no-agents",
  values: [{ value: "all", label: "Every tab" }, { value: "no-agents", label: "Hide agent tabs" }],
  what: "The bar keeps shells, servers and agents that haven't reported status yet. With the sidebar hidden it shows every tab.",
  comment: "which tabs the tab bar shows, \"no-agents\" (an agent's tab is left out: its row in the sidebar's Agents list shows it) or \"all\". With the sidebar hidden it shows every tab.",
};

// How long a workspace you left stays in the switcher's Active (Settings > Features, Switcher): the
// top-level "active-recent", in minutes, 0 (off: Active is where you are and workspaces with agents at
// work), 10, 30 or 60. A missing value, or one that isn't one of these, is 10 (ws-switcher/activefacts.js).
export const ACTIVE_RECENT_SETTING = {
  key: "active-recent", title: "Recent in Active", default: 10,
  values: [{ value: 0, label: "Off" }, { value: 10, label: "10 min" }, { value: 30, label: "30 min" }, { value: 60, label: "1 hour" }],
  what: "Workspaces you left stay at the top of the switcher this long, then go back to their group. Agents at work stay there either way.",
  comment: "how many minutes a workspace you left stays in the switcher's Active, 0 (off), 10, 30 or 60. Workspaces with agents at work stay there either way.",
};

// Whether an agent hears of a helper it started that has done nothing for a while (Settings > Agents; ws-switcher's
// herdr-ws-quiet): the top-level "quiet-helpers", true unless the file says false.
export const QUIET_SETTING = {
  key: "quiet-helpers", title: "Quiet helpers",
  what: "Tells the agent that started a helper when it has done nothing for 20 minutes, and you when that didn't help.",
  comment: "tells the agent that started a helper when it has done nothing for 20 minutes, and you when that didn't help. false: helpers aren't looked at.",
};
const quietLines = (on) => [...wrap(`${QUIET_SETTING.title}: ${QUIET_SETTING.comment}`, "  // "), `  "${QUIET_SETTING.key}": ${on}`].join("\n");

const activeRecentValue = (v) => (ACTIVE_RECENT_SETTING.values.some((x) => x.value === v) ? v : undefined);

// The switcher's Active setting in minutes, for parseSettings()' result or shared "workspaces.settings".
export const activeRecentSetting = (settings) => activeRecentValue(settings?.activeRecent) ?? ACTIVE_RECENT_SETTING.default;

const activeRecentLines = (value) => [
  ...wrap(`${ACTIVE_RECENT_SETTING.title}: ${ACTIVE_RECENT_SETTING.comment}`, "  // "),
  `  "active-recent": ${JSON.stringify(value)}`,
].join("\n");

// The quick answers a Reply shows as chips over its box, in the bell's list and in Needs you (Settings > Agents,
// Quick replies): the top-level "quickReplies", a list of lines, at most `max` of `length` characters each. An
// empty list shows none; a missing value, or one that isn't a list, is the default (notif.js QUICK_DEFAULTS is the
// same three, for a Reply opened before shared "workspaces.settings" is there).
export const QUICK_SETTING = {
  key: "quickReplies", title: "Quick replies", max: 4, length: 60,
  default: ["Sounds good", "Follow your recommendations", "Go ahead"],
  comment: "the quick answers over the box when you Reply to an agent from the bell or Needs you: a click sends one. At most four lines of up to 60 characters, [] for none.",
};

// Text as one line: every run of spaces, line ends and control characters one space, none at its ends.
const oneLine = (v) => String(v ?? "").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
// An entry as the line a chip shows and sends, cut to `length` characters ("" when it isn't text).
export const quickLine = (v) => (typeof v !== "string" ? "" : [...oneLine(v)].slice(0, QUICK_SETTING.length).join("").trim());

// Why what's typed can't be added to these lines (Add's tooltip while it's off), or null when it can.
export function quickWhy(lines, typed) {
  const line = oneLine(typed);
  if (lines.length >= QUICK_SETTING.max) return "Four is the most: remove one first";
  if (!line) return "Type a reply first";
  if ([...line].length > QUICK_SETTING.length) return `That's over ${QUICK_SETTING.length} characters`;
  return lines.includes(line) ? "It's already in the list" : null;
}

// The file's "quickReplies" as the lines shown: its first `max` entries that are text.
const readQuickReplies = (raw) => (Array.isArray(raw) ? raw.map(quickLine).filter(Boolean).slice(0, QUICK_SETTING.max) : [...QUICK_SETTING.default]);

// A "tabs" value as the file means it, or undefined when it isn't one of its values.
const tabsValue = (v) => (TABS_SETTING.values.some((x) => x.value === v) ? v : undefined);

// The tab bar's setting, for parseSettings()' result or shared "workspaces.settings" (nothing known
// yet, or a value that isn't one of its values, is the default).
export const tabsSetting = (settings) => tabsValue(settings?.tabs) ?? TABS_SETTING.default;

const tabsLines = (value) => [
  ...wrap(`${TABS_SETTING.title}: ${TABS_SETTING.comment}`, "  // "),
  `  "tabs": ${JSON.stringify(value)}`,
].join("\n");

// Workspaces' update check (Settings > Updates, its Workspaces section): the top-level "updates"
// block's "check", on unless the file says false. Off, the switcher no longer looks by itself and
// lights no Settings dot for a newer release; Check now still looks (ws-switcher/updatefacts.js).
export const UPDATES_SETTING = {
  title: "Check for Workspaces updates automatically",
  what: "Shortly after Herdr starts and every 4 hours, one read-only request to GitHub's releases page. A newer release lights the dot on Settings.",
  comment: "true looks for a newer Workspaces release on GitHub (one read-only request) shortly after Herdr starts and every 4 hours; false only when you press Check now in Settings > Updates.",
};
const UPDATES_NOTE = ["  // Workspaces' update check (Settings > Updates)."];
const updatesLines = (on) => [
  ...wrap(`${UPDATES_SETTING.title}: ${UPDATES_SETTING.comment}`, "    // "),
  `    "check": ${on !== false}`,
].join("\n");
const readUpdates = (raw) => ({ check: raw?.check !== false });

// The comment above "files" in the file.
// What the status bar's Plan usage shows (the "usage" block): "<plan>" (claude, agy, codex) false
// leaves a whole plan out of the bar, "<plan>/<part>" turns one of its limits or pools on or off
// ("claude/weekly-fable", "agy/claude-and-gpt-models", "codex/codex"). Only booleans, only what
// someone changed: a key that isn't there keeps the bar's default (ws-status/usagefacts.js).
export const USAGE_KEY = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)?$/;
const USAGE_NOTE = [
  "  // What the status bar's Plan usage shows (its panel's Customize): \"<plan>\" for a whole plan,",
  "  // \"<plan>/<limit or pool>\" for one part of it, each true or false. Missing ones keep their defaults.",
];
function readUsagePrefs(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (USAGE_KEY.test(k) && typeof v === "boolean") out[k] = v;
  return out;
}
const sameUsage = (a, b) => JSON.stringify(a?.usage ?? {}) === JSON.stringify(b?.usage ?? {});

const FILES_NOTE = [
  "  // Files' defaults (Settings > Files); a missing or unknown value is the default.",
];

// A "files" value as the file means it, or undefined when it isn't one of the key's values.
function fileValue(key, v) {
  const f = FILES_SETTINGS.find((x) => x.key === key);
  if (!f) return undefined;
  if (f.type === "choice") return f.values.some((x) => x.value === v) ? v : undefined;
  if (f.type === "app") return v === null ? null : typeof v === "string" && v.trim() ? v.trim() : undefined;
  return typeof v === "boolean" ? v : undefined;
}

// Every Files setting from a "files" object (anything else counts as none): its value, else the default.
function readFiles(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.fromEntries(FILES_KEYS.map((k) => {
    const v = fileValue(k, obj[k]);
    return [k, v === undefined ? FILES_DEFAULTS[k] : v];
  }));
}

// One Files setting, for parseSettings()' result or shared "workspaces.settings" (nothing known
// yet, or a value that isn't one of the key's, is the default).
export function fileSetting(settings, key) {
  const v = fileValue(key, settings?.files?.[key]);
  return v === undefined ? FILES_DEFAULTS[key] ?? null : v;
}

// The "files" block's keys as the file writes them: each with its comment above it.
const fileLines = (f, value) => [
  ...wrap(`${f.title}: ${f.comment}`, "    // "),
  `    "${f.key}": ${JSON.stringify(value)}`,
].join("\n");

// The file as first written: every setting with what it does above it. values: the
// experiments' (off unless true); features: the add-ons' (on unless false); files: Files'
// defaults (each the default unless given); automations: how automations run (the same);
// vault: Vault's defaults (the same); tabs: the tab bar's (the default unless given); updates:
// the update check's (on unless false).
export function starter(values = {}, features = {}, files = {}, automations = {}, vault = {}, tabs = undefined, updates = {}) {
  const lines = EXPERIMENTS.map((e) => [
    ...wrap(`${e.title}: ${lowerFirst(e.what)}`, "    // "),
    ...wrap(`Experimental because ${lowerFirst(e.why)}`, "    // "),
    `    // RECIPE.md: "${e.recipe}".`,
    `    "${e.key}": ${values[e.key] === true}`,
  ].join("\n"));
  const feats = FEATURES.map((f) => [
    ...wrap(`${f.title}: ${lowerName(f.what)}`, "    // "),
    `    "${f.key}": ${features[f.key] !== false}`,
  ].join("\n"));
  const fv = readFiles(files);
  const fileKeys = FILES_SETTINGS.map((f) => fileLines(f, fv[f.key]));
  const av = readAutomations(automations);
  const autoKeys = AUTOMATIONS_SETTINGS.map((a) => automationLines(a, av[a.key]));
  const vv = readVault(vault);
  const vaultKeys = VAULT_SETTINGS.map((v) => vaultLines(v, vv[v.key]));
  const tv = tabsValue(tabs) ?? TABS_SETTING.default;
  return `// Workspaces settings: the package's own (Herdr's are in ~/.config/herdr-app/settings.json).
// Settings > Features, Settings > Agents, Settings > Files, Settings > Automations,
// Settings > Vault, Settings > Updates and Settings > Experimental (the sidebar footer's
// Settings) change them; you can edit them here too.
{
${tabsLines(tv)},

${FEATURES_NOTE.join("\n")}
  "features": {
${feats.join(",\n")}
  },

${FILES_NOTE.join("\n")}
  "files": {
${fileKeys.join(",\n\n")}
  },

${AUTOMATIONS_NOTE.join("\n")}
  "automations": {
${autoKeys.join(",\n\n")}
  },

${VAULT_NOTE.join("\n")}
  "vault": {
${vaultKeys.join(",\n\n")}
  },

${UPDATES_NOTE.join("\n")}
  "updates": {
${updatesLines(updates?.check)}
  },

  // Off until you turn them on. Each says what it does and why it's experimental.
  "experimental": {
${lines.join(",\n\n")}
  }
}
`;
}

const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
// The same, but a sentence that starts with a name ("Claude's and Antigravity's plan limits") keeps it.
const lowerName = (s) => (/^(Claude|Antigravity|Herdr|GitHub|Codex|Pi)\b/.test(s) ? s : lowerFirst(s));

// Words to lines of at most 88 characters, each starting with `lead`.
function wrap(text, lead) {
  const out = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if (line && (lead + line + " " + w).length > 88) { out.push(lead + line); line = w; }
    else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(lead + line);
  return out;
}

// The text with its comments blanked out (each character a space, line ends kept), so a
// match in it is at the same place in the text and never inside a comment.
function blankComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      // A line comment ends before its line end, a block comment after its */ (or at the end).
      const line = text[i + 1] === "/";
      const at = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const stop = at < 0 ? text.length : line ? at : at + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop - 1;
    } else out += c;
  }
  return out;
}

// The text without comments and trailing commas, strings left as they are (and without the
// byte order mark some editors put first).
function stripJsonc(text) {
  text = String(text).replace(/^\uFEFF/, "");
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/"(?:[^"\\]|\\[\s\S])*"|,(?=\s*[}\]])/g, (m) => (m === "," ? "" : m));
}

// The settings: { experimental: { <key>: true|false }, features: { <key>: true|false },
// files: { <key>: value }, automations: { <key>: value }, vault: { <key>: value },
// usage: { <plan or plan/part>: true|false } (only the keys the file gives), tabs: "all" |
// "no-agents", quietHelpers: true|false (on unless the file says false) } with every
// experiment present (off unless the file says true), every feature present (on unless the file
// says false) and every Files, automations and Vault setting present (its default unless the file
// gives one of its values), updates: { check: true|false } (on unless the file says false),
// quickReplies: [line, …] (a Reply's quick answers, as shown; the default three unless the file has a list),
// and `error` when the file can't be read as JSONC (then the experiments are off, the features
// on and the other settings the defaults).
export function parseSettings(text) {
  const experimental = Object.fromEntries(EXPERIMENTS.map((e) => [e.key, false]));
  const features = Object.fromEntries(FEATURE_KEYS.map((k) => [k, true]));
  if (text == null || !String(text).trim()) return { experimental, features, files: { ...FILES_DEFAULTS }, automations: { ...AUTOMATIONS_DEFAULTS }, vault: { ...VAULT_DEFAULTS }, usage: {}, tabs: TABS_SETTING.default, activeRecent: ACTIVE_RECENT_SETTING.default, quietHelpers: true, updates: readUpdates(null), quickReplies: readQuickReplies(null) };
  try {
    const raw = JSON.parse(stripJsonc(String(text)));
    for (const e of EXPERIMENTS) experimental[e.key] = raw?.experimental?.[e.key] === true;
    for (const k of FEATURE_KEYS) features[k] = raw?.features?.[k] !== false;
    return { experimental, features, files: readFiles(raw?.files), automations: readAutomations(raw?.automations), vault: readVault(raw?.vault), usage: readUsagePrefs(raw?.usage), tabs: tabsValue(raw?.tabs) ?? TABS_SETTING.default, activeRecent: activeRecentValue(raw?.["active-recent"]) ?? ACTIVE_RECENT_SETTING.default, quietHelpers: raw?.["quiet-helpers"] !== false, updates: readUpdates(raw?.updates), quickReplies: readQuickReplies(raw?.quickReplies) };
  } catch (err) {
    return { experimental, features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, true])), files: { ...FILES_DEFAULTS }, automations: { ...AUTOMATIONS_DEFAULTS }, vault: { ...VAULT_DEFAULTS }, usage: {}, tabs: TABS_SETTING.default, activeRecent: ACTIVE_RECENT_SETTING.default, quietHelpers: true, updates: readUpdates(null), quickReplies: readQuickReplies(null), error: String(err?.message ?? err) };
  }
}

export const experimentOn = (settings, key) => settings?.experimental?.[key] === true;

// Whether an add-on is on, for parseSettings()' result or shared "workspaces.settings"
// (nothing known yet counts as on).
// "specs" is answered by specsOn(), so the views' lists that ask every key keep working.
export const featureOn = (settings, key) => key === "specs" ? specsOn(settings) : settings?.features?.[key] !== false;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The file's text with one experiment turned on or off, its comments kept. Only that key of the
// top-level "experimental" block changes (a "specs" elsewhere, such as under "features" from an
// earlier build, is left alone); a file without the key gets it at the top of "experimental", one
// without the block gets the block at its top; no file (or an empty one) gets the starter. Null when
// the text can't be changed safely: not JSONC, not an object, "experimental" or the key's value
// isn't a plain value, or the edit wouldn't read back as asked with everything else as it was.
export function withExperiment(text, key, on) {
  if (!EXPERIMENTS.some((e) => e.key === key)) return null;
  on = on === true;
  if (text == null || !String(text).trim()) return starter({ [key]: on });
  const next = editExperiment(String(text), key, on);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.experimental[key] !== on) return null;
  if (EXPERIMENTS.some((e) => e.key !== key && now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  return next;
}

// withExperiment()'s edit, before it's read back.
function editExperiment(s, key, on) {
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "experimental");
  if (block === "other") return null;
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, key);
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + on + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n    "${key}": ${on}${empty ? "\n  " : ","}${s.slice(open + 1)}`;
  }
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n  "experimental": {\n    "${key}": ${on}\n  }${empty ? "\n" : ","}${s.slice(root + 1)}`;
}

// --- features: writing a switch, and the automations count Features shows ---

// The text's top-level `name` object ("features", "files") as [open, close] (the indexes of its
// { and }) in the comment-blanked text, null when there's none, or "other" when it isn't an object.
function topBlock(b, name) {
  const quoted = JSON.stringify(name);
  let depth = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      if (depth === 1 && b.slice(i, j + 1) === quoted) {
        const m = /^\s*:\s*/.exec(b.slice(j + 1));
        if (m) {
          const open = j + 1 + m[0].length;
          if (b[open] !== "{") return "other";
          let d = 0;
          for (let k = open; k < b.length; k++) {
            if (b[k] === '"') { k++; while (k < b.length && b[k] !== '"') k += b[k] === "\\" ? 2 : 1; }
            else if (b[k] === "{" || b[k] === "[") d++;
            else if ((b[k] === "}" || b[k] === "]") && --d === 0) return [open, k];
          }
          return "other";
        }
      }
      i = j;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return null;
}

// The file's text with one add-on turned on or off, its comments kept. Only that value
// changes (turned back on it's written as true, not taken out). A file without the key gets
// it at the top of "features", one without "features" gets the block (with a comment saying
// what it is) at the top; no file gets the starter. Turning on one the file doesn't mention
// changes nothing (missing is on). Null when the text can't be changed safely: not JSONC, not
// an object, "features" or the key's value isn't a plain value, or the edit wouldn't read back
// as asked with everything else as it was (a key or a "features" block that's there twice).
export function withFeature(text, key, on) {
  if (!FEATURE_KEYS.includes(key)) return null;
  on = on !== false;
  const next = editFeature(text, key, on);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.features[key] !== on) return null;
  if (FEATURE_KEYS.some((k) => k !== key && now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  return next;
}

// withFeature()'s edit, before it's read back.
function editFeature(text, key, on) {
  if (text == null || !String(text).trim()) return starter({}, { [key]: on });
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "features");
  if (block === "other") return null;
  if (block) {
    const [open, close] = block;
    // A direct key of "features", at any value (a value that isn't false counts as on).
    const has = directKey(b, open, close, key);
    if (has) {
      // An object or a list there isn't a switch this can set.
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + on + s.slice(at + has[0].length);
    }
    if (on) return s;
    const rest = s.slice(open + 1);
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n    "${key}": false${empty ? "\n  " : ","}${rest}`;
  }
  if (on) return s;
  const rest = s.slice(root + 1);
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${FEATURES_NOTE.join("\n")}\n  "features": {\n    "${key}": false\n  }${empty ? "\n" : ","}${rest}`;
}

// A direct key of the block b[open..close] (comment-blanked text), at any value: the match in
// the block's inside ([1] the key and colon, [2] the value or its first { or [), or null.
function directKey(b, open, close, key) {
  const re = new RegExp(`("${esc(key)}"\\s*:\\s*)(true|false|null|-?[0-9][0-9.eE+-]*|"(?:[^"\\\\]|\\\\.)*"|\\{|\\[)`, "g");
  const inner = b.slice(open + 1, close);
  for (let m; (m = re.exec(inner));) if (depthAt(inner, m.index) === 0) return m;
  return null;
}

// The file's text with the tab bar's setting changed ("tabs", Settings > Agents), its comments kept, the
// same way as withFileSetting(): only that value changes; a file without the key gets it (with its
// comment) at the top; no file gets the starter. Null when the value isn't one of its values, or the
// text can't be changed safely (not JSONC, not an object, the key's value isn't a plain value, or the
// edit wouldn't read back as asked with everything else as it was: a "tabs" that's there twice).
export function withTabsSetting(text, value) {
  value = tabsValue(value);
  if (value === undefined) return null;
  const next = editTabsSetting(text, value);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.tabs !== value || now.activeRecent !== was.activeRecent) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  return next;
}

// withTabsSetting()'s edit, before it's read back.
function editTabsSetting(text, value) {
  if (text == null || !String(text).trim()) return starter({}, {}, {}, {}, {}, value);
  return editTopKey(text, "tabs", JSON.stringify(value), tabsLines(value));
}

// The file's text with the switcher's Active setting changed ("active-recent", Settings > Features), its
// comments kept, as withTabsSetting(): a file without the key gets it (with its comment) at the top; no
// file gets the starter with it. Null when the value isn't one of its values or the text can't be changed
// safely.
export function withActiveRecentSetting(text, value) {
  value = activeRecentValue(value);
  if (value === undefined) return null;
  const base = text == null || !String(text).trim() ? starter({}, {}, {}, {}, {}) : text;
  const next = editTopKey(base, "active-recent", JSON.stringify(value), activeRecentLines(value));
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.activeRecent !== value || now.tabs !== was.tabs) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  return next;
}

// The file's text with Quiet helpers turned on or off (Settings > Agents), its comments kept, as withActiveRecentSetting().
// Null when the text can't be changed safely.
export function withQuietHelpers(text, on) {
  const base = text == null || !String(text).trim() ? starter() : text;
  const next = editTopKey(base, QUIET_SETTING.key, JSON.stringify(on === true), quietLines(on === true));
  if (next == null) return null;
  const { quietHelpers: _was, ...was } = parseSettings(text), { quietHelpers, ...now } = parseSettings(next);
  return !now.error && quietHelpers === (on === true) && JSON.stringify(now) === JSON.stringify(was) ? next : null;
}

// The file's text with a quick answer added at the end of "quickReplies" ({ add: line }) or taken out of it
// ({ remove: line, at: its place among the lines shown }), its comments kept, those inside the list too: only that
// entry changes, so entries past the four shown, or that aren't text, stay. A file without the key gets it (with
// its comment) at the top, the default three with the change made; no file gets the starter with it. The text as it
// was when the line to take out isn't there any more. Null when it can't be added (quickWhy), or the text can't be
// changed safely: not JSONC, not an object, an object as the key's value, or an edit that wouldn't read back as
// asked with everything else as it was (a "quickReplies" that's there twice).
export function withQuickReply(text, { add = null, remove = null, at = -1 } = {}) {
  const base = text == null || !String(text).trim() ? starter() : String(text);
  const was = parseSettings(base);
  if (was.error) return null;
  const lines = was.quickReplies;
  if (add != null && quickWhy(lines, add)) return null;
  const n = add != null ? -1 : lines[at] === remove ? at : lines.indexOf(remove);
  if (add == null && n < 0) return text;
  const want = add != null ? [...lines, oneLine(add)] : lines.filter((_, i) => i !== n);
  const b = blankComments(base), root = b.search(/\S/), close = b.search(/\}\s*$/);
  if (root < 0 || b[root] !== "{" || close <= root) return null;
  const has = directKey(b, root, close, QUICK_SETTING.key);
  const good = (next) => {
    if (next == null) return false;
    const { quickReplies: now, ...rest } = parseSettings(next), { quickReplies: _old, ...before } = was;
    // Taking one out of a list with more than four lines brings the fifth into sight.
    if (rest.error || JSON.stringify(now.slice(0, want.length)) !== JSON.stringify(want)) return false;
    return JSON.stringify(rest) === JSON.stringify(before);
  };
  if (has?.[2] !== "[") { const next = editTopKey(base, QUICK_SETTING.key, quickJson(want), quickLines(want)); return good(next) ? next : null; }
  // A line of its own can land in a comment, or before a comma on the next line: then right beside the last entry.
  const edit = (beside) => editQuickList(base, b, root + 1 + has.index + has[1].length, add != null ? oneLine(add) : null, n, beside);
  return [edit(false), ...(add != null ? [edit(true)] : [])].find(good) ?? null;
}

const quickJson = (lines) => `[${lines.map((l) => JSON.stringify(l)).join(", ")}]`;
const quickLines = (lines) => [
  ...wrap(`${QUICK_SETTING.title}: ${QUICK_SETTING.comment}`, "  // "),
  `  "${QUICK_SETTING.key}": ${quickJson(lines)}`,
].join("\n");

// withQuickReply()'s edit of the list opened at b[open] (b: s with its comments blanked): add put after its last
// entry (beside: on the same line), or the n-th line shown cut out with one comma beside it.
function editQuickList(s, b, open, add, n, beside = false) {
  const end = closeOf(b, open);
  if (end < 0) return null;
  // Each entry's place, [from, to): the text between the list's own commas, without the spaces around it.
  const found = [], commas = [];
  for (let i = open + 1, from = i, d = 0; i <= end; i++) {
    if (b[i] === '"') { i++; while (i < end && b[i] !== '"') i += b[i] === "\\" ? 2 : 1; continue; }
    if (i === end || (b[i] === "," && d === 0)) {
      const raw = b.slice(from, i), lead = raw.length - raw.trimStart().length;
      if (raw.trim()) found.push([from + lead, from + raw.trimEnd().length]);
      if (i < end) commas.push(i);
      from = i + 1;
    } else if (b[i] === "{" || b[i] === "[") d++;
    else if (b[i] === "}" || b[i] === "]") d--;
  }
  if (add != null) {
    const last = found[found.length - 1];
    if (!last) return `${s.slice(0, open + 1)}${JSON.stringify(add)}${s.slice(open + 1)}`;
    // On a line of its own where the last entry is, after that one's own comment; else beside it.
    const lead = /\r?\n[ \t]*$/.exec(s.slice(0, last[0]))?.[0], nl = b.indexOf("\n", last[1]), eol = s[nl - 1] === "\r" ? nl - 1 : nl;
    if (beside || !lead || nl < 0 || nl > end) return `${s.slice(0, last[1])}, ${JSON.stringify(add)}${s.slice(last[1])}`;
    const comma = commas.some((c) => c >= last[1]);
    return `${s.slice(0, last[1])}${comma ? "" : ","}${s.slice(last[1], eol)}${lead}${JSON.stringify(add)}${comma ? "," : ""}${s.slice(eol)}`;
  }
  const texts = found.filter(([from, to]) => { try { return quickLine(JSON.parse(b.slice(from, to))) !== ""; } catch { return false; } });
  const hit = texts[n];
  if (!hit) return null;
  const comma = commas.find((c) => c >= hit[1]) ?? null, before = commas.filter((c) => c < hit[0]).pop() ?? null;
  // The comma after it goes with it, and the space up to the next entry; the last entry takes the one before it.
  if (comma != null) return s.slice(0, hit[0]) + s.slice(hit[1], comma) + s.slice(comma + 1).replace(/^[ \t]+/, "").replace(/^\r?\n[ \t]*(?=["\]{\[\w-])/, "");
  if (before != null) {
    const gap = s.slice(before + 1, hit[0]).replace(/[ \t]+$/, ""), rest = s.slice(hit[1]);
    return s.slice(0, before) + (/^[ \t]*\r?\n/.test(rest) ? gap.replace(/\r?\n$/, "") : gap) + rest;
  }
  return s.slice(0, hit[0]) + s.slice(hit[1]);
}

// A top-level plain value set in the file's text: key's value replaced by json, or lines (the key with its
// comment) put at the top when it's missing. Null when the text isn't JSONC, isn't an object, or the key's
// value isn't a plain value.
function editTopKey(text, key, json, lines) {
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  const close = b.search(/\}\s*$/);
  if (root < 0 || b[root] !== "{" || close <= root) return null;
  const has = directKey(b, root, close, key);
  if (has) {
    if (has[2] === "{" || has[2] === "[") return null;
    const at = root + 1 + has.index;
    return s.slice(0, at) + has[1] + json + s.slice(at + has[0].length);
  }
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${lines}${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The file's text with one Files setting changed, its comments kept. Only that value changes.
// A file without the key gets it (with its comment) at the top of "files"; one without "files"
// gets the whole block (every key with its comment, the others at their defaults) at the top;
// no file gets the starter. Null when the key or the value isn't one of Files' (default-app's
// is trimmed), or the text can't be changed safely: not JSONC, not an object, "files" or the
// key's value isn't a plain value, or the edit wouldn't read back as asked with everything
// else as it was (a key or a "files" block that's there twice).
export function withFileSetting(text, key, value) {
  if (!FILES_KEYS.includes(key)) return null;
  value = fileValue(key, value);
  if (value === undefined) return null;
  const next = editFileSetting(text, key, value);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.files[key] !== value) return null;
  if (FILES_KEYS.some((k) => k !== key && now.files[k] !== was.files[k])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  return next;
}

// withFileSetting()'s edit, before it's read back.
function editFileSetting(text, key, value) {
  if (text == null || !String(text).trim()) return starter({}, {}, { [key]: value });
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "files");
  if (block === "other") return null;
  const f = FILES_SETTINGS.find((x) => x.key === key);
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, key);
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + JSON.stringify(value) + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n${fileLines(f, value)}${empty ? "\n  " : ",\n"}${s.slice(open + 1)}`;
  }
  const fv = { ...FILES_DEFAULTS, [key]: value };
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${FILES_NOTE.join("\n")}\n  "files": {\n${FILES_SETTINGS.map((x) => fileLines(x, fv[x.key])).join(",\n\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The file's text with one automations setting changed, its comments kept, the same way as
// withFileSetting(): only that value changes; a file without the key gets it (with its comment) at
// the top of "automations"; one without "automations" gets the whole block at the top; no file
// gets the starter. Null when the key or the value isn't one of the settings' (a quiet-hours range
// is written "HH:MM-HH:MM"), or the text can't be changed safely.
export function withAutomationSetting(text, key, value) {
  if (!AUTOMATIONS_KEYS.includes(key)) return null;
  value = automationValue(key, value);
  if (value === undefined) return null;
  const next = editAutomationSetting(text, key, value);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.automations[key] !== value) return null;
  if (AUTOMATIONS_KEYS.some((k) => k !== key && now.automations[k] !== was.automations[k])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  return next;
}

// withAutomationSetting()'s edit, before it's read back.
function editAutomationSetting(text, key, value) {
  if (text == null || !String(text).trim()) return starter({}, {}, {}, { [key]: value });
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "automations");
  if (block === "other") return null;
  const a = AUTOMATIONS_SETTINGS.find((x) => x.key === key);
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, key);
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + JSON.stringify(value) + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n${automationLines(a, value)}${empty ? "\n  " : ",\n"}${s.slice(open + 1)}`;
  }
  const av = { ...AUTOMATIONS_DEFAULTS, [key]: value };
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${AUTOMATIONS_NOTE.join("\n")}\n  "automations": {\n${AUTOMATIONS_SETTINGS.map((x) => automationLines(x, av[x.key])).join(",\n\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The file's text with one Vault setting changed, its comments kept, the same way as
// withAutomationSetting(): only that value changes; a file without the key gets it (with its comment)
// at the top of "vault"; one without "vault" gets the whole block at the top; no file gets the
// starter. Null when the key or the value isn't one of the settings', or the text can't be changed
// safely (not JSONC, not an object, "vault" or the key's value isn't a plain value, or the edit
// wouldn't read back as asked with everything else as it was).
export function withVaultSetting(text, key, value) {
  if (!VAULT_KEYS.includes(key)) return null;
  value = vaultValue(key, value);
  if (value === undefined) return null;
  const next = editVaultSetting(text, key, value);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.vault[key] !== value) return null;
  if (VAULT_KEYS.some((k) => k !== key && now.vault[k] !== was.vault[k])) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  return next;
}

// withVaultSetting()'s edit, before it's read back.
function editVaultSetting(text, key, value) {
  if (text == null || !String(text).trim()) return starter({}, {}, {}, {}, { [key]: value });
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "vault");
  if (block === "other") return null;
  const v = VAULT_SETTINGS.find((x) => x.key === key);
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, key);
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + JSON.stringify(value) + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n${vaultLines(v, value)}${empty ? "\n  " : ",\n"}${s.slice(open + 1)}`;
  }
  const vv = { ...VAULT_DEFAULTS, [key]: value };
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${VAULT_NOTE.join("\n")}\n  "vault": {\n${VAULT_SETTINGS.map((x) => vaultLines(x, vv[x.key])).join(",\n\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The file's text with the update check turned on or off ("updates": { "check" }, Settings > Updates),
// its comments kept, the same way as withVaultSetting(): only that value changes (on is written as
// true, not taken out); a file without the key gets it (with its comment) at the top of "updates";
// one without "updates" gets the block at the top; no file gets the starter. Null when the text
// can't be changed safely (not JSONC, not an object, "updates" or "check" isn't a plain value, or the
// edit wouldn't read back as asked with everything else as it was).
export function withUpdatesCheck(text, on) {
  on = on !== false;
  const next = editUpdatesCheck(text, on);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.updates.check !== on) return null;
  if (!sameUsage(now, was)) return null;
  if (now.tabs !== was.tabs) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  return next;
}

// withUpdatesCheck()'s edit, before it's read back.
function editUpdatesCheck(text, on) {
  if (text == null || !String(text).trim()) return starter({}, {}, {}, {}, {}, undefined, { check: on });
  const s = String(text);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "updates");
  if (block === "other") return null;
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, "check");
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + on + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n${updatesLines(on)}${empty ? "\n  " : ",\n"}${s.slice(open + 1)}`;
  }
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${UPDATES_NOTE.join("\n")}\n  "updates": {\n${updatesLines(on)}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The file's text with one of Plan usage's parts turned on or off for the status bar (the panel's
// Customize), its comments kept, the same way as withFeature(): only that value changes; a file
// without the key gets it at the top of "usage"; one without "usage" gets the block (with a comment
// saying what it is) at the top; no file gets the starter with the block. Unlike a feature, the
// value is always written (a part's default isn't known here). Null when the key isn't one
// (USAGE_KEY) or the text can't be changed safely (not JSONC, not an object, "usage" or the key's
// value isn't a plain value, or the edit wouldn't read back as asked with everything else as it was).
export function withUsageSetting(text, key, on) {
  if (typeof key !== "string" || !USAGE_KEY.test(key)) return null;
  on = on !== false;
  const next = editUsageSetting(text == null || !String(text).trim() ? starter() : text, key, on);
  if (next == null) return null;
  const was = parseSettings(text), now = parseSettings(next);
  if (now.error || now.usage[key] !== on) return null;
  const rest = (u) => JSON.stringify(Object.entries(u).filter(([k]) => k !== key).sort());
  if (rest(now.usage) !== rest(was.usage)) return null;
  if (now.tabs !== was.tabs) return null;
  if (VAULT_KEYS.some((k) => now.vault[k] !== was.vault[k])) return null;
  if (AUTOMATIONS_KEYS.some((k) => now.automations[k] !== was.automations[k])) return null;
  if (FILES_KEYS.some((k) => now.files[k] !== was.files[k])) return null;
  if (FEATURE_KEYS.some((k) => now.features[k] !== was.features[k])) return null;
  if (EXPERIMENTS.some((e) => now.experimental[e.key] !== was.experimental[e.key])) return null;
  return next;
}

// withUsageSetting()'s edit, before it's read back.
function editUsageSetting(s, key, on) {
  s = String(s);
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "usage");
  if (block === "other") return null;
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, key);
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + on + s.slice(at + has[0].length);
    }
    const empty = /^\s*\}/.test(b.slice(open + 1));
    return `${s.slice(0, open + 1)}\n    ${JSON.stringify(key)}: ${on}${empty ? "\n  " : ","}${s.slice(open + 1)}`;
  }
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${USAGE_NOTE.join("\n")}\n  "usage": {\n    ${JSON.stringify(key)}: ${on}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// --- Specs: every workspace's build style ("specs": { "buildStyle" }, herdr-ws-spec set style --every) ---

// How a spec of two slices or more is built in every workspace that hasn't chosen its own (Specs' gear,
// "buildStyle" in its workspace.jsonc's decisions block): "slices", one slice at a time (the default), or "together".
export const SPECS_BUILD_STYLES = ["slices", "together"];
// The block's comment, written with it when the file has none.
const SPECS_NOTE = [
  "  // Specs: how a spec of two slices or more is built, in every workspace that hasn't chosen its own in",
  "  // Specs' gear: \"slices\" (one slice at a time) or \"together\" (on one branch per repo).",
];

// Every workspace's build style as the file says it: { style, set, odd, error }. style is "slices" unless the file
// says "together"; set: the file has a "buildStyle" in "specs" (or a "specs" that isn't an object); odd: that value
// is neither of the two (a number, "weird"), read as "slices"; error: the file doesn't parse, read as "slices" too.
// No file, or an empty one: "slices".
export function specsBuildStyle(text) {
  if (text == null || !String(text).trim()) return { style: "slices", set: false };
  let raw;
  try { raw = JSON.parse(stripJsonc(String(text))); } catch (err) { return { style: "slices", set: false, error: String(err?.message ?? err) }; }
  const specs = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.specs : undefined;
  if (specs === undefined) return { style: "slices", set: false };
  if (!specs || typeof specs !== "object" || Array.isArray(specs)) return { style: "slices", set: true, odd: true };
  const v = specs.buildStyle;
  if (v === undefined) return { style: "slices", set: false };
  return SPECS_BUILD_STYLES.includes(v) ? { style: v, set: true } : { style: "slices", set: true, odd: true };
}

// JSON with every object's keys in order, so two values compare whatever order their keys were written in.
const sortedJson = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

// The file's text with every workspace's build style set, its comments kept: only that value changes (one that
// isn't one of the two, a number or "weird", is written over); a "specs" block without the key gets it first; a
// file without the block gets it, with its comment, at the top; a "specs" that isn't an object (true, null, a list)
// is written over with the block, so Specs' gear can always set it; no file (or an empty one) gets the starter with
// the block. Null when the value isn't one of the two, or the text can't be changed safely: not JSONC, not an object,
// its "buildStyle" is an object or a list, or the edit wouldn't read back as only that change (a "specs" that's
// there twice).
export function withSpecsBuildStyle(text, value) {
  if (!SPECS_BUILD_STYLES.includes(value)) return null;
  const base = text == null || !String(text).trim() ? starter() : String(text);
  const next = editSpecsBuildStyle(base, value);
  if (next == null) return null;
  let was, now;
  try { was = JSON.parse(stripJsonc(base)); now = JSON.parse(stripJsonc(next)); } catch { return null; }
  if (!was || typeof was !== "object" || Array.isArray(was)) return null;
  const specs = was.specs && typeof was.specs === "object" && !Array.isArray(was.specs) ? was.specs : {};
  return sortedJson(now) === sortedJson({ ...was, specs: { ...specs, buildStyle: value } }) ? next : null;
}

// withSpecsBuildStyle()'s edit, before it's read back.
function editSpecsBuildStyle(s, value) {
  if (parseSettings(s).error) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const v = JSON.stringify(value);
  const block = topBlock(b, "specs");
  if (block === "other") {
    // A "specs" that isn't an object: its value (a word, a number, a string or a list) replaced by the block.
    const close = closeOf(b, root);
    const has = close < 0 ? null : directKey(b, root, close, "specs");
    if (!has || has[2] === "{") return null;
    const at = root + 1 + has.index + has[1].length;
    const end = has[2] === "[" ? closeOf(b, at) + 1 : at + has[2].length;
    if (end <= at) return null;
    return `${s.slice(0, at)}{ "buildStyle": ${v} }${s.slice(end)}`;
  }
  if (block) {
    const [open, close] = block;
    const has = directKey(b, open, close, "buildStyle");
    if (has) {
      if (has[2] === "{" || has[2] === "[") return null;
      const at = open + 1 + has.index;
      return s.slice(0, at) + has[1] + v + s.slice(at + has[0].length);
    }
    if (!s.slice(open + 1, close).trim()) return `${s.slice(0, open)}{ "buildStyle": ${v} }${s.slice(close + 1)}`;
    if (!b.slice(open + 1, close).includes("\n")) return `${s.slice(0, open + 1)} "buildStyle": ${v},${s.slice(open + 1)}`;
    return `${s.slice(0, open + 1)}\n    "buildStyle": ${v},${s.slice(open + 1)}`;
  }
  const empty = /^\s*\}/.test(b.slice(root + 1));
  return `${s.slice(0, root + 1)}\n${SPECS_NOTE.join("\n")}\n  "specs": { "buildStyle": ${v} }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
}

// The index of the } or ] closing the object or list opened at b[open] (comment-blanked text), or -1.
function closeOf(b, open) {
  let d = 0;
  for (let k = open; k < b.length; k++) {
    if (b[k] === '"') { k++; while (k < b.length && b[k] !== '"') k += b[k] === "\\" ? 2 : 1; }
    else if (b[k] === "{" || b[k] === "[") d++;
    else if ((b[k] === "}" || b[k] === "]") && --d === 0) return k;
  }
  return -1;
}

// How deep `at` is inside nested objects and arrays of the (comment-blanked) text.
function depthAt(b, at) {
  let d = 0;
  for (let i = 0; i < at; i++) {
    if (b[i] === '"') { i++; while (i < at && b[i] !== '"') i += b[i] === "\\" ? 2 : 1; }
    else if (b[i] === "{" || b[i] === "[") d++;
    else if (b[i] === "}" || b[i] === "]") d--;
  }
  return d;
}

// The automations Features counts, from shared "workspaces.automations" (the switcher's runner
// publishes it: { <workspace>: [automation, …] }, each workspace's own then the global ones it
// doesn't replace): the ones that would run (on, and their file reads), a global one once
// however many workspaces have it. workspaces: how many have at least one.
export function automationCount(all) {
  let count = 0;
  const globals = new Set();
  let workspaces = 0;
  for (const autos of Object.values(all && typeof all === "object" ? all : {})) {
    let here = false;
    for (const a of Array.isArray(autos) ? autos : []) {
      if (!a || !a.enabled || a.error) continue;
      here = true;
      if (a.scope === "global") globals.add(a.name);
      else count++;
    }
    if (here) workspaces++;
  }
  return { count: count + globals.size, workspaces };
}

// Automations' line on Features: the count while on (nothing when there are none), and while
// off that none of them run, they're kept and a run already going finishes.
export function automationsLine({ count = 0, workspaces = 0 } = {}, on = true) {
  const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
  if (on) return count ? `${n(count, "automation")} in ${n(workspaces, "workspace")}` : "";
  if (!count) return "Off: automations don't run, including the ones a card or a pull request starts. They're kept, and a run already going finishes.";
  if (count === 1) return "Off: the 1 automation doesn't run, even when a card or a pull request would start it. It's kept, and a run already going finishes.";
  return `Off: none of the ${count} automations run, including the ones a card or a pull request starts. They're kept, and a run already going finishes.`;
}

// Linux: the apps the desktop offers for a file ($1), as file managers find them: the .desktop
// files (user's first, then the system's, Flatpak's and Snap's) whose MimeType lists the file's
// type (text files: text/plain too), not hidden. Prints "default<TAB><desktop file>" for the one
// xdg-mime opens it with, then "app<TAB><name><TAB><desktop file>" for each. parseLinuxApps reads it.
export const LINUX_APPS_SH = `f=$1
mime=$(xdg-mime query filetype "$f" 2>/dev/null || file --brief --mime-type "$f" 2>/dev/null) || true
[ -n "$mime" ] || exit 0
mimes=$mime; case $mime in text/*) mimes="$mime;text/plain" ;; esac
def=$(xdg-mime query default "$mime" 2>/dev/null || true)
[ -n "$def" ] || def=$(xdg-mime query default text/plain 2>/dev/null || true)
dirs="\${XDG_DATA_HOME:-$HOME/.local/share}:\${XDG_DATA_DIRS:-/usr/local/share:/usr/share}:/var/lib/flatpak/exports/share:$HOME/.local/share/flatpak/exports/share:/var/lib/snapd/desktop"
old=$IFS; IFS=:
for d in $dirs; do
  IFS=$old
  [ -d "$d/applications" ] || continue
  for a in "$d"/applications/*.desktop; do
    [ -f "$a" ] || continue
    [ -n "$def" ] && [ "\${a##*/}" = "$def" ] && printf 'default\\t%s\\n' "$a" && def=
    awk -v mimes="$mimes" -v file="$a" '
      /^\\[/ { sec = ($0 == "[Desktop Entry]"); next }
      !sec { next }
      /^Name=/ && name == "" { name = substr($0, 6) }
      /^MimeType=/ { n = split(substr($0, 10), m, ";"); k = split(mimes, want, ";")
        for (i = 1; i <= n; i++) for (j = 1; j <= k; j++) if (m[i] != "" && m[i] == want[j]) hit = 1 }
      /^NoDisplay=true/ || /^Hidden=true/ { hide = 1 }
      /^Type=/ && $0 != "Type=Application" { hide = 1 }
      END { if (hit && !hide && name != "") printf "app\\t%s\\t%s\\n", name, file }' "$a"
  done
done
true`;

// LINUX_APPS_SH's output (or ws-files' winapps.ps1 list on Windows: an .exe path or a packaged app's
// name where the .desktop file is) as the macOS list's shape: { apps: [{ name, path, bundle }], system } with
// path the .desktop file, bundle its desktop id ("org.gnome.TextEditor.desktop"), each id once
// (the first found wins, as XDG_DATA_HOME comes first), system the default's .desktop file.
export function parseLinuxApps(stdout) {
  const apps = [], seen = new Set();
  let system = null;
  for (const line of String(stdout ?? "").split("\n")) {
    const [kind, a, b] = line.split("\t");
    if (kind === "default" && a && !system) system = a;
    if (kind !== "app" || !a || !b) continue;
    const id = b.split(/[\\/]/).pop();
    if (seen.has(id)) continue;
    seen.add(id);
    apps.push({ name: a, path: b, bundle: id });
  }
  if (system) {
    const id = system.split(/[\\/]/).pop(), hit = apps.find((x) => x.bundle === id);
    if (hit) system = hit.path;
  }
  return { apps, system };
}

// The words of a text for this platform: written for macOS, they're said as they are there. On
// Linux and Windows a Cmd-click is a Ctrl-click, the paths Herdr hands on go to the system's opener,
// and the machine is "the computer".
export function platformWords(text, platform = "macos") {
  const s = String(text ?? "");
  if (platform === "macos") return s;
  return s.replace(/Cmd-click/g, "Ctrl-click").replace(/instead of macOS/g, "instead of the system's opener")
    .replace(/to macOS/g, "to the system's opener").replace(/\bthe Mac\b/g, "the computer");
}
