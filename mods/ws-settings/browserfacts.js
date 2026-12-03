// Settings > Browser as rules with no imports, so node can test them: what the Lightpanda row
// says and which buttons it has for an answer of `herdr-ws-browser engine status --json`
// (CONTRACT: { ok, engine, installed, path, source: managed|path|env|null, version, release,
// platform, supported, note }), the running sessions (`list --all --json`: { ok, sessions:
// [{ id, workspace, profile, agent, url, lastActiveAt, starting? }] }) and the saved workspace
// profiles (`profile list --all --json`: { ok, profiles: [{ workspace, name, cookies, updatedAt,
// lockedBy }] }), how an action's answer reads, and what a press does. extras.js draws it and runs
// the CLI.

// What each button runs (herdr-ws-browser's arguments). The engine's run from anywhere; a close
// or a reset names the workspace, since Herdr's own folder is in none (and a workspace profile's
// session refuses a close from outside its workspace).
export const ENGINE_STATUS_ARGS = ["engine", "status", "--json"];
export const ENGINE_INSTALL_ARGS = ["engine", "install", "--json"];
export const ENGINE_UNINSTALL_ARGS = ["engine", "uninstall", "--json"];
export const SESSIONS_ARGS = ["list", "--all", "--json"];
export const PROFILES_ARGS = ["profile", "list", "--all", "--json"];
export const CLOSE_ARGS = (id, ws) => ["close", String(id), ...(ws ? ["--workspace", String(ws)] : []), "--json"];
export const CLOSE_ALL_ARGS = ["close", "--all", "--everywhere", "--json"];
export const RESET_PROFILE_ARGS = (name, ws) => ["profile", "reset", String(name), "--workspace", String(ws), "--json"];
// A link's Remove: the secret stays in Secrets (herdr-ws-browser profile unlink, by its host).
export const UNLINK_ARGS = (ws, profile, secret, host) => ["profile", "unlink", String(profile), "--secret", String(secret), "--url", `https://${host}/`, "--workspace", String(ws), "--json"];

// What a button says while its run is on.
export const BUSY = { install: "Installing…", uninstall: "Uninstalling…", close: "Closing…", "close-all": "Closing…", reset: "Resetting…", unlink: "Removing…" };

// The words of the page (settings-brief.md, approved).
export const INTRO = "Isolated headless browser for agents (herdr-ws-browser). New agents are told about it automatically while it is on and installed.";
export const ABOUT_INSTALLED = "Fast headless browser (DOM, JavaScript and cookies; no rendering or screenshots). Each session starts empty and separate from your personal browser.";
export const ABOUT_SETUP = "Downloads Lightpanda from GitHub (verified by sha256) into ~/.herdr/browser/bin so agents can inspect pages in isolated headless sessions.";
export const ABOUT_WINDOWS = "Lightpanda has no native Windows build. Run herdr-ws-browser inside WSL2 on this machine.";
export const DOWNLOADING = "Downloading Lightpanda from GitHub and checking its sha256…";
export const UNINSTALL_NOTE = "Removes ~/.herdr/browser/bin/lightpanda and stops telling new agents about it. Saved workspace profiles stay on disk.";
export const NO_SESSIONS = "No browser sessions running.";
export const NO_PROFILES = "No saved workspace profiles yet. Sessions start empty unless opened with --profile workspace.";
export const AGENTS_WINDOWS = "Agents in WSL2 get herdr-ws-browser once Lightpanda is installed there.";
export const AGENTS_OFF = "Agents: off (Browser is disabled in Settings > Features).";
export const AGENTS_ON = "Agents: on (new agents get herdr-ws-browser on start).";
export const AGENTS_ABSENT = "Agents: off until Lightpanda is installed.";
// The launcher adds the browser's section only with the global guide (herdr-ws-agent --guide).
export const AGENTS_NO_GUIDE = "Agents: off (the global guide is off in Settings > Agents).";
// engine uninstall refuses while a session runs: Uninstall waits, and says why.
export const SESSIONS_RUNNING_NOTE = "Close the running browser sessions first: Uninstall needs none running.";
export const CLOSE_ALL_NOTE = "Ends every agent's browser session in every workspace. What an ephemeral session held (its cookies, its page) is gone; workspace profiles keep what they saved.";

// A press that can't be undone (Uninstall, a profile's Reset, Close all) asks first; the confirming
// press counts only 500 ms after the first (AGENTS.md: a double-click only asks), compared as
// d >= 0 && d < 500 so a clock set back can't freeze it. state: { confirm: null | { op, key, at },
// busy, listChangedAt }. op: "confirm-uninstall" | "confirm-reset" (key: the profile's) |
// "confirm-close-all" (ask), "cancel", or the op itself ("install", "uninstall", "reset", "close",
// "close-all"). A session's Close is a row's button: when the list changed (a read moved the rows)
// less than 500 ms before, the press may have landed on a row that just slid under the pointer,
// so it doesn't count. Returns { confirm, run }: the ask now shown (or null), and the op to run
// (or null). A press while something runs does nothing.
export function pressBrowser(state, op, now = Date.now(), key = null) {
  const c = state?.confirm ?? null;
  const tooSoon = (at) => { const d = now - (at ?? 0); return d >= 0 && d < 500; };
  if (state?.busy) return { confirm: c, run: null };
  if (op === "confirm-uninstall") return { confirm: { op: "uninstall", key: null, at: now }, run: null };
  if (op === "confirm-reset") return { confirm: { op: "reset", key, at: now }, run: null };
  if (op === "confirm-close-all") return { confirm: { op: "close-all", key: null, at: now }, run: null };
  if (op === "cancel") return { confirm: null, run: null };
  if (op === "uninstall" || op === "reset" || op === "close-all") {
    // Only the press on the question it asked, and not within 500 ms of asking.
    if (!c || c.op !== op || (op === "reset" && c.key !== key)) return { confirm: c, run: null };
    if (tooSoon(c.at)) return { confirm: c, run: null };
    return { confirm: null, run: op };
  }
  if (op === "close") {
    if (state?.listChangedAt && tooSoon(state.listChangedAt)) return { confirm: c, run: null };
    return { confirm: null, run: op };
  }
  // A link's Remove: the rows below slide up when one goes, so a press within 500 ms of that waits.
  if (op === "unlink") {
    if (state?.linksChangedAt && tooSoon(state.linksChangedAt)) return { confirm: c, run: null };
    return { confirm: null, run: op };
  }
  if (op === "install") return { confirm: null, run: op };
  return { confirm: c, run: null };
}

// The question still means something after a read: a Reset whose profile is gone, a Close all with
// fewer than two sessions, an Uninstall with sessions running (or nothing of ours to remove) is
// taken back, so it can't come back already past its 500 ms when the row returns.
export function keepConfirm(confirm, { status = null, sessions = [], profiles = [] } = {}) {
  if (!confirm) return null;
  if (confirm.op === "reset") return profiles.some((p) => profileKey(p) === confirm.key && !p.lockedBy) ? confirm : null;
  if (confirm.op === "close-all") return sessions.length > 1 ? confirm : null;
  if (confirm.op === "uninstall") return status?.installed && status.source === "managed" && !sessions.length ? confirm : null;
  return null;
}

// Whether a read changed the sessions' rows (their ids, in order): the Close buttons moved.
export function sessionsMoved(before, after) {
  const ids = (l) => (Array.isArray(l) ? l.map((x) => x.id).join("\n") : "");
  return ids(before) !== ids(after);
}

// The first line of a text that says something, trimmed (null when there's none).
export function firstLine(text) {
  const line = String(text ?? "").split("\n").map((l) => l.trim()).find(Boolean);
  return line || null;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The last JSON object stdout holds (herdr-ws-browser prints one), or null.
function answer(r) {
  const text = String(r?.stdout ?? "").trim();
  if (!text) return null;
  for (const t of [text, text.split("\n").pop()]) {
    try {
      const o = JSON.parse(t);
      if (o && typeof o === "object" && !Array.isArray(o)) return o;
    } catch { /* not this one */ }
  }
  return null;
}

// Why a read gave no answer: the JSON's error message, else stderr's first line, else stdout's.
function whyNot(r, o, what) {
  return firstLine(o?.error?.message ?? (typeof o?.error === "string" ? o.error : null))
    ?? firstLine(r?.stderr) ?? (r?.code !== 0 ? firstLine(r?.stdout) : null)
    ?? `herdr-ws-browser ${what} gave no answer (exit ${r?.code ?? "?"})`;
}

// `engine status --json`'s run ({ code, stdout, stderr }, null when it couldn't start) as
// { status, error }: the answer when stdout is one, else the first line of why not.
export function parseEngineStatus(r) {
  if (!r) return { status: null, error: "herdr-ws-browser couldn't be started" };
  const o = answer(r);
  if (o && typeof o.installed === "boolean") return { status: o, error: null };
  return { status: null, error: whyNot(r, o, "engine status") };
}

// `list --all --json`'s run as { sessions, error }: the sessions that have started (newest
// first), null with the reason when there's no answer.
export function parseSessions(r) {
  if (!r) return { sessions: null, error: "herdr-ws-browser couldn't be started" };
  const o = answer(r);
  if (!o || o.ok === false || !Array.isArray(o.sessions)) return { sessions: null, error: whyNot(r, o, "list") };
  const sessions = o.sessions
    .filter((s) => s && typeof s === "object" && typeof s.id === "string" && s.id && !s.starting)
    .map((s) => ({ id: s.id, workspace: typeof s.workspace === "string" ? s.workspace : null, profile: typeof s.profile === "string" ? s.profile : "ephemeral", agent: typeof s.agent === "string" ? s.agent : null, url: typeof s.url === "string" ? s.url : "", lastActiveAt: Number(s.lastActiveAt) || 0 }))
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  return { sessions, error: null };
}

// `profile list --all --json`'s run as { profiles, error }, sorted by workspace then name. An
// older herdr-ws-browser (no --all) says so in its error.
export function parseProfiles(r) {
  if (!r) return { profiles: null, error: "herdr-ws-browser couldn't be started" };
  const o = answer(r);
  if (!o || o.ok === false || !Array.isArray(o.profiles)) return { profiles: null, error: whyNot(r, o, "profile list") };
  const profiles = o.profiles
    .filter((p) => p && typeof p === "object" && typeof p.workspace === "string" && typeof p.name === "string")
    .map((p) => ({ workspace: p.workspace, name: p.name, cookies: Number.isInteger(p.cookies) ? p.cookies : 0, updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : null, lockedBy: typeof p.lockedBy === "string" && p.lockedBy ? p.lockedBy : null, links: profileLinksOf(p.links) }))
    .sort((a, b) => (a.workspace < b.workspace ? -1 : a.workspace > b.workspace ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { profiles, error: null };
}

// An action's run ({ code, stdout, stderr }, null when it couldn't start): null when it worked,
// else the first line of why (the JSON answer's error message first, then stderr, then stdout).
export function browserActionError(r) {
  if (!r) return "herdr-ws-browser couldn't be started";
  const o = answer(r);
  if (r.code === 0 && !(o && o.ok === false)) return null;
  return firstLine(o?.error?.message ?? (typeof o?.error === "string" ? o.error : null)) ?? firstLine(r.stderr) ?? firstLine(r.stdout) ?? `herdr-ws-browser exited ${r.code ?? "?"}`;
}

// How long ago, rounded down: 12s, 5m, 3h, 2d, then 4mo and 2y (the one rule every screen has,
// with seconds, since a session's last command is often seconds old).
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = Math.floor(s / 86400);
  if (d < 60) return `${d}d`;
  return d < 730 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
}

// The spaces list's avatar colors, so a workspace mark matches (the MARK table every mod that
// draws a workspace mark has), and the order a workspace without a color of its own gets one.
export const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

// A workspace as the rows show it: { name, color } from shared "workspaces.defs" (its own name and
// color, else its place in the list's), or its id and no color when it isn't there (a workspace
// removed since, or the switcher not running).
export function workspaceMark(id, defs) {
  const list = Array.isArray(defs) ? defs : [];
  const i = list.findIndex((d) => d && d.id === id);
  if (i < 0) return { name: String(id ?? ""), color: null };
  const d = list[i];
  const c = d.color ?? PALETTE[i % PALETTE.length];
  return { name: typeof d.name === "string" && d.name ? d.name : String(id), color: String(c).startsWith("#") ? c : MARK[c] ?? null };
}

// A URL as a row shows it: scheme, host and path (no user:password@, no query or fragment: a
// token often rides there).
export function shownUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === "about:") return u.href;
    // A data: URL is its payload: only its type.
    if (u.protocol === "data:") return `data:${(/^[^,;]*/.exec(u.pathname)?.[0] || "text/plain").slice(0, 60)}`;
    if (u.protocol !== "http:" && u.protocol !== "https:") return `${u.protocol}…`;
    return `${u.protocol}//${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return raw ? String(raw).split(/[?#,]/)[0] : "";
  }
}

// A running session's row: { key, id, ws: { name, color } | null, workspace, profile (its chip),
// url, facts: [agent, "active 12s ago"] }.
export function sessionRow(s, defs, now = Date.now()) {
  return {
    key: s.id,
    id: s.id,
    workspace: s.workspace,
    ws: s.workspace ? workspaceMark(s.workspace, defs) : null,
    profile: s.profile === "ephemeral" ? "ephemeral" : `profile: ${s.profile}`,
    url: shownUrl(s.url),
    facts: [s.agent, s.lastActiveAt ? `active ${ago(s.lastActiveAt, now)} ago` : null].filter(Boolean),
  };
}

// A session's name as herdr-ws-browser makes them (a lock's holder may also be words: "a session
// that's starting", "another session").
const SESSION_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/i;

// The key a profile's row goes by (its Reset's question names it).
export const profileKey = (p) => `${p.workspace}/${p.name}`;

// A saved profile's row: { key, workspace, name, ws: { name, color }, facts: ["4 cookies",
// "updated 2h ago"], note (only while its Reset asks), lockedBy, buttons }. A profile a live session
// holds can't be reset: its Reset is greyed and the facts say which session has it.
export function profileRow(p, defs, { now = Date.now(), confirm = null, busy = null } = {}) {
  const key = profileKey(p);
  const ws = workspaceMark(p.workspace, defs);
  const t = p.updatedAt ? Date.parse(p.updatedAt) : NaN;
  const facts = [plural(p.cookies, "cookie"), Number.isFinite(t) ? `updated ${ago(t, now)} ago` : null, p.lockedBy ? `in use by ${p.lockedBy}` : null].filter(Boolean);
  const asking = Boolean(confirm && confirm.op === "reset" && confirm.key === key) && !busy;
  const running = busy && busy.op === "reset" && busy.key === key;
  const enabled = !busy && !p.lockedBy;
  const buttons = asking
    ? [{ op: "cancel", label: "Cancel", kind: "plain", enabled: true }, { op: "reset", label: "Reset", kind: "danger", enabled: true }]
    : [{ op: running ? "reset" : "confirm-reset", label: running ? BUSY.reset : "Reset", kind: "danger", enabled, tip: !p.lockedBy ? "" : SESSION_ID.test(p.lockedBy) ? `Close session ${p.lockedBy} first` : "Close the session using it first" }];
  return {
    key, workspace: p.workspace, name: p.name, ws, facts, lockedBy: p.lockedBy,
    note: asking ? `Deletes saved cookies and localStorage for ${ws.name} (${p.name}).` : null,
    buttons,
  };
}

// Whether this is Windows outside WSL2 (Lightpanda has no build there): the window's platform, or
// the status' own ("win32/x64").
const isWindows = (status, platform) => platform === "windows" || String(status?.platform ?? "").startsWith("win32");

// The Lightpanda row for a status answer. opts: featureOn (Browser on in Settings > Features),
// platform (the window's: macos | linux | windows), busy (the op running: "install" |
// "uninstall" | null), error (an action's failure, else the read's), readError, confirm (Uninstall
// was pressed once), home (for ~ in paths), guideOn (the global guide's switch, Settings > Agents:
// the launcher adds the browser's section only with it), sessions (how many run: Uninstall waits
// for none). Returns { state: checking | windows | unsupported |
// absent | installing | installed, chip: { label, tone: ok|warn|dim } | null, about, factParts,
// note, buttons: [{ op, label, kind: primary|plain|danger, enabled }], error, agents }.
export function browserEngineView(status, { featureOn = true, guideOn = true, sessions = 0, platform = "macos", busy = null, error = null, readError = null, confirm = false, home = "" } = {}) {
  const tilde = (p) => (home && String(p).startsWith(`${home}/`) ? `~${String(p).slice(home.length)}` : String(p));
  const btn = (op, label, kind = "plain") => ({ op, label: busy === op ? BUSY[op] ?? label : label, kind, enabled: !busy });
  const err = firstLine(error) ?? firstLine(readError);
  const v = { state: "checking", chip: null, about: "", factParts: [], note: null, buttons: [], error: err && home ? err.split(`${home}/`).join("~/") : err, agents: null };

  if (isWindows(status, platform)) {
    return { ...v, state: "windows", chip: { label: "WSL2 only", tone: "dim" }, about: ABOUT_WINDOWS, factParts: [AGENTS_WINDOWS], agents: AGENTS_WINDOWS };
  }
  if (!status) {
    return { ...v, factParts: readError ? [] : ["Checking Lightpanda…"] };
  }
  const installed = status.installed === true;
  const agents = !featureOn ? AGENTS_OFF : !installed ? AGENTS_ABSENT : !guideOn ? AGENTS_NO_GUIDE : AGENTS_ON;
  v.agents = agents;
  if (busy === "install") {
    return { ...v, state: "installing", chip: { label: "Not installed", tone: "dim" }, about: ABOUT_SETUP, factParts: [DOWNLOADING], buttons: [btn("install", "Install", "primary")], error: null };
  }
  if (!installed) {
    if (status.supported === false) {
      // No build for this machine (an arch Lightpanda doesn't ship): nothing to press.
      return { ...v, state: "unsupported", chip: { label: "No build", tone: "dim" }, about: firstLine(status.note) ?? "Lightpanda has no build for this machine.", factParts: [agents] };
    }
    v.state = "absent";
    v.chip = { label: "Not installed", tone: "dim" };
    v.about = ABOUT_SETUP;
    v.factParts = [agents];
    // HERDR_BROWSER_BIN names a file that isn't a program: it comes first, so say so.
    if (status.source === "env" && status.note) v.note = `${firstLine(status.note)}. It comes before an installed copy.`;
    v.buttons = [btn("install", "Install", "primary")];
    return v;
  }
  v.state = "installed";
  const ver = status.version || status.release;
  v.chip = { label: ver ? `Installed · ${ver}` : "Installed", tone: "ok" };
  v.about = ABOUT_INSTALLED;
  if (status.source === "managed") {
    // Its default place says nothing new while all is well; with an error it helps.
    v.factParts = v.error && status.path ? [tilde(status.path), agents] : [agents];
    const running = sessions > 0 && busy !== "uninstall";
    v.buttons = confirm && !busy && !running
      ? [btn("cancel", "Cancel"), btn("uninstall", "Uninstall", "danger")]
      : [btn(busy === "uninstall" ? "uninstall" : "confirm-uninstall", "Uninstall", "danger")];
    if (running) { v.buttons[0].enabled = false; v.note = SESSIONS_RUNNING_NOTE; }
    else if (confirm && !busy) v.note = UNINSTALL_NOTE;
  } else {
    // The person's own copy (on PATH or HERDR_BROWSER_BIN): its path, and no Uninstall.
    const whose = status.source === "env" ? "HERDR_BROWSER_BIN, yours to manage" : "on your PATH, yours to manage";
    v.factParts = [status.path ? `${tilde(status.path)} (${whose})` : whose, agents];
  }
  return v;
}

// The Running sessions heading: its count when there are some, and Close all from two up, which
// asks first (Cancel and a red "Close N sessions", with what it ends). opts: confirm (the
// question asked), busy ({ op } running). Returns { title, closeAll, buttons, note }.
export function sessionsHeading(sessions, { confirm = null, busy = null } = {}) {
  const n = Array.isArray(sessions) ? sessions.length : 0;
  const closeAll = n > 1;
  const running = busy?.op === "close-all";
  const asking = closeAll && confirm?.op === "close-all" && !busy;
  const buttons = !closeAll && !running ? []
    : asking ? [{ op: "cancel", label: "Cancel", kind: "plain", enabled: true }, { op: "close-all", label: `Close ${n} sessions`, kind: "danger", enabled: true }]
    : [{ op: running ? "close-all" : "confirm-close-all", label: running ? BUSY["close-all"] : "Close all", kind: "plain", enabled: !busy }];
  return { title: n ? `Running sessions (${n})` : "Running sessions", closeAll, buttons, note: asking ? CLOSE_ALL_NOTE : null };
}

// ---- signed-in pages: a profile's links to Secrets (Add cookies…) ----

export const ADD_COOKIES = "Add cookies…";
export const SECRETS_OFF_TIP = "Secrets is off in Settings > Features";
export const AFTER_MS = 8000; // an after-line goes on the next press anywhere on the page, or after this

// profile list --all --json's links of a profile: [{ secret, host, state, expiresAt }].
export function profileLinksOf(links) {
  return (Array.isArray(links) ? links : [])
    .filter((l) => l && typeof l.secret === "string" && typeof l.host === "string")
    .map((l) => ({ secret: l.secret, host: l.host, state: typeof l.state === "string" ? l.state : "ok", expiresAt: typeof l.expiresAt === "number" ? l.expiresAt : null }));
}

// A link that can't be filled: what its red line says (null when it's used).
export function linkProblem(link, now = Date.now()) {
  switch (link && link.state) {
    case "ok": return null;
    case "expired": return `Expired ${link.expiresAt ? `${ago(link.expiresAt, now)} ago` : ""}: pages open signed out. Add cookies again to replace it.`.replace("Expired :", "Expired:");
    case "removed": return "Removed from Secrets: pages open signed out. Add cookies again to replace it.";
    case "protected": return "Protected now: the browser only uses Standard secrets. Pages open signed out.";
    case "refused": return "Its hosts in Secrets don't include this one: pages open signed out. Add cookies again to replace it.";
    default: return "Secrets can't be read: whether it signs in isn't known.";
  }
}

export const linkKey = (p, l) => `${p.workspace}/${p.name}/${l.secret}/${l.host}`;

// A profile's link rows: the secret (mono) and the host, why it can't be filled, and Remove
// (greyed while a session holds the profile, with Reset's tooltip; Removing… while it runs).
export function linkRows(p, { now = Date.now(), busy = null } = {}) {
  return (p.links || []).map((l) => {
    const key = linkKey(p, l);
    const running = busy && busy.op === "unlink" && busy.key === key;
    const tip = !p.lockedBy ? "" : SESSION_ID.test(p.lockedBy) ? `Close session ${p.lockedBy} first` : "Close the session using it first";
    return { key, secret: l.secret, host: l.host, problem: linkProblem(l, now), button: { op: "unlink", label: running ? BUSY.unlink : "Remove", kind: "plain", enabled: !busy && !p.lockedBy, tip } };
  });
}

// Whether a read changed the links' rows (Remove buttons moved under the pointer).
export function linksMoved(before, after) {
  const keys = (l) => (Array.isArray(l) ? l.flatMap((p) => (p.links || []).map((x) => linkKey(p, x))).join("\n") : "");
  return keys(before) !== keys(after);
}

// Add cookies… at the Saved workspace profiles heading: greyed while Secrets is off.
export function addCookiesButton({ secretsOn = true, busy = null } = {}) {
  return { label: ADD_COOKIES, enabled: secretsOn && !busy, tip: secretsOn ? "" : SECRETS_OFF_TIP };
}

// The lines under a profile's facts after an action.
export const addedLine = (wsName, host) => `Added: agents of ${wsName} open ${host} signed in from their next session.`;
export const unlinkedLine = (secret) => `Unlinked ${secret}. It stays in Secrets.`;
