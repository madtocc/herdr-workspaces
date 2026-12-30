// ws-status: Herdr's `workspace-status` (0.1.16) with the plans' usage on the right,
// before the commands hint: each plan's icon, twin micro-bars (overall ceiling on top,
// hottest sub-limit/pool underneath), its governing overall percent, and an inline callout
// ("· Fable 97%") whenever a sub-limit or secondary pool warms up (>= 70%); a click opens
// the panel with every limit and when it resets (panel(): this mod opened as an overlay).
// PLANS lists the plans: Claude's from Claude Code's own /usage (else its newest status
// line, readStatusLines()), Antigravity's from its own /usage and Codex's from its app-server,
// each asked every 10 minutes (readUsage()), not one that a phone's page asked for since, and what was read is
// kept in the accounts cache as well (herdr-ws-account note). Another agent's plan is a new entry there with a parser in
// usagefacts.js.
// While Plan usage is off in Settings > Features nothing is asked or read (no /usage, no
// status lines, the panel's Refresh ignored) and the bar shows no usage: the bar's copy
// reads ~/.herdr/settings.jsonc itself before its first ask (settingsfacts.js), then
// follows shared "workspaces.settings" (followUsage()); turned on again, it asks at once.
// What was read stays in workspaces.usage.
// Also (UX fixes, 2026-11-26): "1 agent" and "2 need you", as Herdr 0.1.17's workspace-status
// says them; numbers the last ask couldn't refresh dim in the bar and say their age
// (staleOf() in usagefacts.js).
// Also (small round, 2026-11-27): no space (so no branch) while the workspace has none
// (shared "workspaces.covered"); the agent count's hover says it counts every workspace and
// where the ones waiting on you are (countTip()); the usage's tooltip goes once it's clicked.
// Also (options round, 2026-11-27): "· 1 needs you" goes to the first agent waiting, in any
// workspace (usagefacts.js firstWaiting()); the panel's Refresh is a 22 px box.
// Also (usage multi-limit UX, 2026-11-27): barSummary() keeps Claude's governing overall
// ceiling (max(5h, weekly_all)) separate from model sub-limits (Fable), and focuses
// Antigravity on its primary Gemini pool's 5-hour and weekly limits (ignoring secondary
// model pools in the bar). The bar draws 14px twin hairlines + the governing percent, plus
// "· Fable 97%" or "· week 73%" once a secondary limit crosses 70%. The panel nests Claude's
// scoped sub-limits under their parent window, highlights Antigravity's governing Gemini
// window, and labels untouched 0% buckets "Unused".
// Also (customizable usage + Codex, 2026-11-27): Codex is a third plan (CODEX_ASK: its
// app-server's account/rateLimits/read; until it answers, the newest session log's rate limits,
// readCodexRollout()), drawn as pools like Antigravity's. The panel's Customize (Done to go back)
// has an on/off switch for each plan and each of its limits or pools; they're written into
// ~/.herdr/settings.jsonc's "usage" block (settingsfacts.js withUsageSetting(), comments kept)
// and shared "workspaces.settings", and the bar shows only what's on (usagefacts.js barPlans()).
// Defaults: every Claude limit; the first pool of Antigravity and of Codex. The bar's last shown
// part can't be turned off; with everything hidden by hand, a quiet "Plan usage" stays in the bar.
// Also (accounts, 2026-11-30): each plan is asked on its agent's default account (~/.herdr/
// accounts.json, Settings > Accounts): another account's ask runs with the variables
// herdr-ws-account env gives (which also unlocks an Antigravity account's keychain), and an
// Antigravity account the accounts cache says is signed out isn't asked. The file is watched
// (followAccounts()): when a default changes, that plan's old numbers go and it's asked again
// at once; an ask still running for the old account is thrown away. The status-line and
// session-log stand-ins are only read while the default is your own sign-in (main).
// Also (usage while reading, 2026-11-30, option A picked): between accounts a plan keeps its
// place: in the bar its icon with grey micro-bars and a grey percent that pulse (natively, .loop),
// in the panel grey rows in the old layout and "Reading Test's usage…"; when the new account can't
// be read, a dimmed icon and a dash, and the panel says why with a way to Settings > Accounts.
// Its shared entry is then { rows: null, account, label, reading, ghost } or { …, failed }
// (usagefacts.js pendingText()).
//
// Also (bottom terminal panel, 2026-12-17): Terminal, after the agent count (since 2026-12-18; it was
// before the commands hint), toggles the bottom
// terminal panel (terminalButton(): an ask for ws-tabs' main copy) and is lit while it's open; while it's
// hidden it has a red dot when a run button's run in it failed, else a green one while one runs.
//
// Also (Listen, the "listen" experiment, macOS): while an episode of a spec plays or is paused, before the usage:
// pause or play, the spec's name (a press goes back to the spec, in its workspace's window) and the time, on every
// screen. .player.json is read once a second (playfacts.js; no program), nothing with the experiment off; turned off
// while one plays, it's paused.
//
// Shared: workspaces.usage   { <plan>: { rows, at, from, tried, account } }: what the bar's copy
//                            read, for the panel (rows: usagefacts.js)
//         workspaces.usage.ask { at }: the panel's Refresh asks the bar's copy to read again
// Numbers the last ask couldn't refresh (staleOf(): tried more than a minute after at; away:
// its agent said it isn't signed in) say how old they are: dimmed in the bar, their age on
// hover and in the panel's last line.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, home, appHome, shared, setShared, props, openOverlay, closeOverlay, checking, readTextFile, writeTextFile, notify, settings } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { leavesAlone, noteArgs, claudeReportRows, agyReportRows, codexReportRows, codexRolloutRows, claudeStatusRows, barPlans, canTurnOff, customizeRows, planOn, unitOn, usageUnits, panelBlocks, barText, subBarText, hoverLines, resetsText, agoText, staleOf, followFeature, firstWaiting, isWarm, defaultAccounts, envArgs, accountLabel, pendingText } from "./usagefacts.js";
import { SETTINGS_FILE, parseSettings, featureOn, withUsageSetting } from "./settingsfacts.js";
import { askQueue } from "./drawerfacts.js";
// Workspace windows (ws-switcher's windows.js): windowask.js is a copy of ws-switcher's (scripts/copies.txt).
import { sendElsewhere } from "./windowask.js";
import { PLAYER_FILE, listenOn, parsed, stateFrom, nowAt, sounding, stamp } from "./playfacts.js";

const listenBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-listen`;

// The bottom terminal panel (ws-tabs' drawer.js does it): Terminal asks the tab bar's main copy to toggle it
// (shared "workspaces.terminal.ask") and is lit while it's open (shared "workspaces.terminal.state").
const TERMINAL_ASK = "workspaces.terminal.ask";
let termAsked = 0;
const askTerminal = (action) => {
  const now = Date.now();
  setShared(TERMINAL_ASK, askQueue(shared(TERMINAL_ASK), { action }, now, `${now}-${++termAsked}-${Math.random().toString(36).slice(2, 7)}`));
};

// The plans the bar shows, in its order: how to ask each agent for its usage without
// a model turn, and what its sources are called. Claude's runs with no hooks, no MCP
// servers and no session kept; Antigravity's with its log in /dev/null, so neither
// leaves anything behind; Codex's asks its app-server for the account's rate limits over
// JSON-RPC (initialize, then account/rateLimits/read) and stops once it has the answer
// (CODEX_ASK), no turn and no session.
const PLANS = [
  {
    key: "claude", name: "Claude", icon: "icons/claude.svg", bin: "claude",
    args: ["-p", "/usage", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--settings", '{"disableAllHooks":true}'],
    parse: claudeReportRows,
    from: { usage: "Claude Code's /usage", status: "a Claude session's status line" },
  },
  {
    key: "agy", name: "Antigravity", icon: "icons/antigravity.svg", bin: "agy",
    args: ["-p", "/usage", "--output-format", "json", "--log-file", "/dev/null"],
    parse: agyReportRows,
    from: { usage: "Antigravity's /usage" },
  },
  {
    key: "codex", name: "Codex", icon: "icons/codex.svg", bin: "codex",
    args: ['{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"herdr","version":"0.1"}}}', '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read","params":{}}'],
    script: "codex",
    parse: codexReportRows,
    from: { usage: "Codex's app server", rollout: "a Codex session's log" },
  },
];
const USAGE_EVERY = 600000;
// Signed out, `agy -p` opens a Google sign-in page in the browser (through `open`), so every
// ask would open another tab. Each ask runs with a do-nothing `open` (and xdg-open, BROWSER)
// first on its PATH, and a plan whose agent says it isn't signed in is left alone this long
// (the panel's Refresh asks at once).
const SIGNED_OUT_WAIT = 6 * 3600e3;
const signedOut = (r) => /Authentication required|authentication failed|Please sign in/i.test(`${r?.stdout ?? ""}\n${r?.stderr ?? ""}`);
const NO_BROWSER = `d=$(mktemp -d) || exit 126
printf '#!/bin/sh\\nexit 1\\n' > "$d/open" && chmod +x "$d/open" && cp "$d/open" "$d/xdg-open"
b=$1; shift
PATH="$d:$PATH" BROWSER="$d/open" "$b" "$@" </dev/null
rc=$?; rm -rf "$d"; exit $rc`;
// Codex's ask, with NO_BROWSER's do-nothing opener: its app-server reads JSON-RPC requests
// (the arguments, one per line) on stdin and stays up while stdin is open, so the requests are
// followed by a wait (15 s at most) until the answer with "id": 2 is in its output, and then
// stdin closes and it quits. Prints that answer (an error one when signed out); 127 when
// there's no such program, 1 when no answer came.
const CODEX_ASK = [
  "d=$(mktemp -d) || exit 126",
  "printf '#!/bin/sh\\nexit 1\\n' > \"$d/open\" && chmod +x \"$d/open\" && cp \"$d/open\" \"$d/xdg-open\"",
  "b=$1; shift",
  "command -v \"$b\" >/dev/null 2>&1 || { rm -rf \"$d\"; exit 127; }",
  ": > \"$d/out\"",
  "{ printf '%s\\n' \"$@\"; i=0; while [ \"$i\" -lt 150 ] && ! grep -q '\"id\":2[,}]' \"$d/out\"; do sleep 0.1; i=$((i+1)); done; } | PATH=\"$d:$PATH\" BROWSER=\"$d/open\" \"$b\" app-server >\"$d/out\" 2>/dev/null",
  "grep '\"id\":2[,}]' \"$d/out\"; rc=$?",
  "rm -rf \"$d\"; exit $rc",
].join("\n");
const SCRIPTS = { codex: CODEX_ASK };
// `env` (env(1)'s arguments: an account's variables) goes before it, when there are any.
const run1 = (bin, args, opts, script, env = []) => {
  const sh = ["sh", "-c", SCRIPTS[script] ?? NO_BROWSER, "sh", bin, ...args];
  return (env.length ? exec("env", [...env, ...sh], opts) : exec(sh[0], sh.slice(1), opts)).catch(() => null);
};

// The accounts: which one each agent starts on, its variables (herdr-ws-account, in ws-switcher),
// and the cache where Settings > Accounts keeps who each one is.
const ACCOUNTS_FILE = () => `${home()}/.herdr/accounts.json`;
const ACCOUNTS_CACHE = () => `${home()}/.herdr/cache/accounts.json`;
const ACCOUNT_BIN = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-account`;
// The variables an agent's CLI runs with on an account: none for main, env(1)'s arguments
// otherwise, null when herdr-ws-account couldn't give them (then the plan isn't asked: asking
// on your own sign-in would show the wrong account's numbers).
async function accountEnv(agent, id) {
  if (id === "main") return [];
  const r = await exec(ACCOUNT_BIN(), ["env", agent, id], { timeout: 30000, cwd: home() }).catch(() => null);
  return r?.code === 0 ? envArgs(r.stdout) : null;
}
// What the accounts cache has of an account: signedIn (an Antigravity run on one that's signed out would only make folders and
// open nothing), and usageAt, when somebody last asked for its usage.
async function cachedAccount(agent, id) {
  try { return JSON.parse(await fs.readFile(ACCOUNTS_CACHE(), "utf8"))?.[`${agent}:${id}`] ?? null; } catch { return null; }
}
const cachedSignedOut = async (agent, id) => (await cachedAccount(agent, id))?.signedIn === false;
// What the bar read is kept there, too, by the CLI's own hand: a phone's page of the plans shows it.
const noteUsage = (agent, id, r) => { const args = noteArgs(agent, r, signedOut(r)); if (args) exec(ACCOUNT_BIN(), ["note", agent, id, ...args], { timeout: 30000, cwd: home() }).catch(() => {}); };

// Runs an agent's program: on the app's PATH, else where your shell finds it (taking
// only the path from the shell's output, so whatever else it prints can't get in).
const bins = new Map();
async function ask(name, args, script, env = []) {
  const opts = { timeout: 60000, cwd: home() };
  const missing = (r) => !r || r.code === 127;
  const known = bins.get(name);
  if (known) {
    const r = await run1(known, args, opts, script, env);
    if (!missing(r)) return r;
    bins.delete(name);
  }
  const direct = await run1(name, args, opts, script, env);
  if (!missing(direct)) return direct;
  for (const flags of ["-lc", "-lic"]) {
    const found = await exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" "$1" "command -v $2"', "sh", flags, name], { timeout: 15000 }).catch(() => null);
    const bin = String(found?.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).pop();
    if (!bin) continue;
    const r = await run1(bin, args, opts, script, env);
    if (!missing(r)) { bins.set(name, bin); return r; }
  }
  return { code: 127, stdout: "", stderr: `${name} not found` };
}

// The status lines herdr-ws-statusline saves, one folder per herdr-core.
const STATUS_EVERY = 60000;
const statusDir = () => `${home()}/.herdr/agents`;
// Until Codex's app-server answers: the last rate limits logged in the newest Codex session
// (under $CODEX_HOME, else ~/.codex: sessions/YYYY/MM/DD/rollout-*.jsonl), looking only at the
// last two days that have sessions and the end of the newest file.
const CODEX_ROLLOUT = [
  "r=$CODEX_HOME; [ -n \"$r\" ] || r=$HOME/.codex; r=$r/sessions",
  "[ -d \"$r\" ] || exit 0",
  "cd \"$r\" || exit 0",
  "f=$(ls -t $(ls -d */*/*/ 2>/dev/null | sort | tail -n 2 | sed 's|$|rollout-*.jsonl|') 2>/dev/null | head -n 1)",
  "[ -n \"$f\" ] || exit 0",
  "tail -c 4000000 \"$f\" | grep '\"rate_limits\":{' | tail -n 1",
].join("\n");

// A limit's color: plain, a warning past 70% (or when the plan says so), blocked past 85%.
const tone = (t, w) => (w.severity === "critical" || w.pct >= 85 ? t.blocked : w.severity === "warning" || w.pct >= 70 ? t.ansi3 : t.muted);
const meter = (t, w, width, height) => div().w(width).h(height).flex_none().rounded(height / 2).bg(t.border)
  .when(w.pct > 0, (el) => el.child(div().h(height).rounded(height / 2).bg(tone(t, w)).w(`${Math.max(2, Math.min(100, w.pct))}%`)));
// Compact 14x3px hairline meter for the status bar: empty track at 0%, at least 14% (~2px)
// when > 0% so small usage is still visible; dimmed when stale.
const microMeter = (t, w, stale) => div().w(14).h(3).flex_none().rounded(1.5).bg(t.border)
  .when(w.pct > 0, (el) => el.child(div().h(3).rounded(1.5).bg(stale ? t.dim : tone(t, w)).w(`${Math.max(14, Math.min(100, w.pct))}%`)));
const pctText = (w) => `${Math.round(w.pct)}%`;
// This copy is the panel: opened as an overlay (the bar's click, or mod.open).
const isPanel = () => Boolean(props()?.panel || props()?.overlay);
// Plan usage's switch in shared "workspaces.settings" (undefined while nothing is there).
const usageShared = () => shared("workspaces.settings")?.features?.usage;
// What the bar shows of each plan (the "usage" block, Customize's): shared "workspaces.settings"
// once something has put it there, else what this copy read from the file itself.
const usagePrefs = (own) => shared("workspaces.settings")?.usage ?? own ?? {};
// A plan's or one part's switch in Customize: 26x14, on in the accent color; `locked` (the bar's
// last one) greyed.
const miniSwitch = (t, on, locked) => div().w(26).h(14).flex_none().rounded(7).p(2).flex()
  .bg(on ? t.accent : t.border).when(on, (el) => el.justify_end()).when(locked, (el) => el.opacity(0.45))
  .child(div().w(10).h(10).rounded(5).bg(on ? t.accent_foreground : t.muted));

// The agent count's hover: "7 agents across every workspace", then where the ones waiting on you are.
function countTip(list) {
  const waiting = [...new Set(list.filter((a) => a.status === "blocked").map((a) => a.space_name || "a terminal with no space"))];
  return `${list.length} ${list.length === 1 ? "agent" : "agents"} across every workspace${waiting.length ? `\nNeeds you: ${waiting.join(", ")}` : ""}`;
}

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    if (isPanel() || checking()) return;
    this.data = { ...(shared("workspaces.usage") ?? {}) };
    this.asked = shared("workspaces.usage.ask")?.at ?? 0;
    this.away = {}; // plan -> when its agent last said it isn't signed in
    this.accounts = null; // plan -> the account it's asked on (null until accounts.json is read)
    this.accountsSeen = undefined; // accounts.json's text when last read
    // Plan usage on or off (null until the settings file is read), and the shared switch last seen.
    this.usageOn = null;
    this.heard = undefined;
    // Listen: whether the experiment was on at the last look, and what plays or is paused.
    this.listen = false;
    this.sound = null;
    this.soundSeen = "";
    cx.spawn(async (cx) => {
      const text = await fs.readFile(`${home()}/${SETTINGS_FILE}`, "utf8").catch(() => null);
      this.heard = usageShared();
      const parsed = parseSettings(text);
      this.usageOn = featureOn(parsed, "usage");
      this.ownPrefs = parsed.usage;
      cx.notify();
      await this.followAccounts();
      await this.readStatusLines();
      await this.readCodexRollout();
      await this.readUsage();
    });
    cx.timer.every(USAGE_EVERY, (cx) => cx.spawn(async () => this.readUsage()));
    cx.timer.every(STATUS_EVERY, (cx) => cx.spawn(async () => { await this.readStatusLines(); await this.readCodexRollout(); }));
    // The panel's Refresh, and a default account changed in Settings > Accounts.
    cx.timer.every(1000, (cx) => {
      this.followUsage(cx);
      this.followListen(cx);
      if (this.accounts) cx.spawn(async () => this.followAccounts());
      const at = shared("workspaces.usage.ask")?.at ?? 0;
      if (at > this.asked) { this.asked = at; cx.spawn(async () => this.readUsage(true)); }
    });
  }

  followListen(cx) {
    const prefs = shared("workspaces.settings");
    if (listenOn(prefs, window()?.platform)) {
      this.listen = true;
      cx.spawn(async (cx) => this.readSound(cx));
      return;
    }
    // Turned off while something plays: it's paused (the command does nothing when nothing does).
    if (this.listen && prefs) cx.spawn(async () => { await exec(listenBin(), ["pause", "--json"], { timeout: 60000 }).catch(() => {}); });
    this.listen = false;
    this.sound = null;
    this.showSound(cx);
  }

  async readSound(cx, after = false) {
    if (this.pressing && !after) return;
    const text = await fs.readFile(`${home()}/${PLAYER_FILE}`, "utf8").catch(() => null);
    if (!this.listen || (this.pressing && !after)) return;
    this.sound = stateFrom(parsed(text));
    this.showSound(cx);
  }

  // Drawn again when the name, a shown second or playing changed.
  showSound(cx) {
    const s = this.sound, now = Date.now();
    const seen = s && !s.error ? `${s.ws}|${s.id}|${s.title}|${sounding(s, now)}|${Math.floor(nowAt(s, now))}` : "";
    if (seen === this.soundSeen) return;
    this.soundSeen = seen;
    cx.notify();
  }

  // Drawn as it will be at once, then the command.
  listenToggle(cx) {
    const s = this.sound;
    if (!s || this.pressing) return;
    const now = Date.now(), playing = sounding(s, now);
    this.pressing = true;
    this.sound = { ...s, at: nowAt(s, now), wrote: now, playing: !playing };
    this.showSound(cx);
    cx.spawn(async (cx) => {
      const args = playing ? ["pause", "--json"] : ["play", s.id, "--workspace", s.ws, "--json"];
      const r = await exec(listenBin(), args, { timeout: 60000 }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const j = parsed(r.stdout);
      if (j?.ok !== true) notify({ title: "Couldn't play the episode", body: String(j?.error || r.stderr || `herdr-ws-listen gave no answer (exit ${r.code ?? 1}).`), level: "error" });
      await this.readSound(cx, true);
      this.pressing = false;
    });
  }

  // The name: that spec in its workspace; another window that shows it does it there and comes forward.
  listenShow() {
    const s = this.sound;
    if (!s) return;
    const name = `ws-switcher.show/specs/${s.ws}/${s.id}`;
    if (!sendElsewhere(s.ws, { kind: "action", name })) run(name, {});
  }

  listenPart(t, s) {
    const now = Date.now(), playing = sounding(s, now);
    return h_flex().flex_none().gap(8).items_center()
      .child(h_flex().id("listen-toggle").w(24).h(22).flex_none().items_center().justify_center().rounded(5).cursor_pointer()
        .hover((x) => x.bg(t.hover)).tooltip(playing ? "Pause" : "Play").on_click((_e, cx) => this.listenToggle(cx))
        .child(svg(`mods/ws-specs/${playing ? "pause" : "play"}.svg`).size(13).text_color(t.muted)))
      .child(div().id("listen-name").max_w(220).truncate().rounded(4).text_color(t.foreground).cursor_pointer()
        .hover((x) => x.bg(t.hover)).tooltip("Back to the spec").on_click(() => this.listenShow()).child(s.title))
      .child(div().flex_none().child(stamp(nowAt(s, now))));
  }

  // Plan usage turned on or off since (shared "workspaces.settings"): on again, it asks at once.
  followUsage(cx) {
    if (this.usageOn === null) return;
    const now = usageShared();
    const next = followFeature(this.usageOn, this.heard, now);
    this.heard = now;
    if (next === this.usageOn) return;
    this.usageOn = next;
    cx.notify();
    if (next) cx.spawn(async () => { await this.readStatusLines(); await this.readCodexRollout(); await this.readUsage(); });
  }

  // ~/.herdr/accounts.json read again when it changed: a plan whose default account isn't the one
  // its numbers are from loses them and is asked again at once (on the first read: numbers another
  // copy published for a different account).
  async followAccounts() {
    if (this.accountsBusy) return;
    this.accountsBusy = true;
    try {
      // Herdr's fs has no stat: the file (a few hundred bytes) is read and compared as text.
      const text = await fs.readFile(ACCOUNTS_FILE(), "utf8").catch(() => null);
      if (this.accounts && text === this.accountsSeen) return;
      this.accountsSeen = text;
      const now = defaultAccounts(text, PLANS.map((p) => p.key));
      const first = !this.accounts;
      const moved = PLANS.map((p) => p.key).filter((k) => (first ? (this.data[k]?.account ?? "main") : this.accounts[k]) !== now[k]);
      this.accounts = now;
      if (!moved.length) return;
      const cache = await fs.readFile(ACCOUNTS_CACHE(), "utf8").catch(() => null);
      for (const k of moved) {
        delete this.away[k];
        // The old layout's labels, for the panel's grey rows.
        const ghost = (this.data[k]?.rows ?? this.data[k]?.ghost ?? []).map((r) => ({ label: r.label }));
        this.publish(k, this.usageOn === true ? { rows: null, account: now[k], label: accountLabel(text, cache, k, now[k]), reading: Date.now(), ghost } : null);
      }
      if (!first) await this.readUsage(true, moved);
    } finally {
      this.accountsBusy = false;
    }
  }

  // A plan between accounts whose new account couldn't be read: "signedout" or "error".
  failed(key, why) {
    const { reading, ...was } = this.data[key] ?? {};
    this.publish(key, { ...was, rows: null, failed: why, tried: Date.now() });
  }

  publish(key, value) {
    if (JSON.stringify(value) === JSON.stringify(this.data[key] ?? null)) return;
    this.data[key] = value;
    setShared("workspaces.usage", { ...(shared("workspaces.usage") ?? {}), [key]: value });
  }

  // Every plan's rows from its agent's /usage, all at once. A failed ask keeps the last
  // rows; no such agent, or no plan (an API key), shows nothing for it.
  // Each on its agent's default account (followAccounts()); `only` limits it to those plans. Asked
  // while another read is running, it runs once that one is done. An answer for an account that
  // is no longer the default is dropped.
  async readUsage(refresh = false, only = null) {
    if (this.usageOn !== true) return;
    if (this.usageBusy) {
      const keys = only ?? PLANS.map((p) => p.key);
      this.queued = { refresh: refresh || Boolean(this.queued?.refresh), only: [...new Set([...(this.queued?.only ?? []), ...keys])] };
      return;
    }
    this.usageBusy = true;
    try {
      await Promise.all(PLANS.map(async (p) => {
        if (only && !only.includes(p.key)) return;
        if (!refresh && Date.now() - (this.away[p.key] ?? 0) < SIGNED_OUT_WAIT) return;
        const account = this.accounts?.[p.key] ?? "main";
        const current = () => (this.accounts?.[p.key] ?? "main") === account;
        if (!refresh && leavesAlone(this.data[p.key], await cachedAccount(p.key, account), account, USAGE_EVERY)) return;
        if (p.key === "agy" && account !== "main" && await cachedSignedOut(p.key, account)) {
          this.away[p.key] = Date.now();
          if (current()) this.failed(p.key, "signedout");
          return;
        }
        // Asked again after it couldn't be read: back to reading.
        if (this.data[p.key]?.failed && !this.data[p.key]?.rows?.length) {
          const { failed, ...was } = this.data[p.key];
          this.publish(p.key, { ...was, reading: Date.now() });
        }
        const env = await accountEnv(p.key, account);
        if (!current()) return;
        if (!env) { this.failed(p.key, "error"); return; }
        const r = await ask(p.bin, p.args, p.script, env);
        noteUsage(p.key, account, r);
        if (!current()) return;
        if (signedOut(r)) this.away[p.key] = Date.now();
        else delete this.away[p.key];
        const rows = r.code === 0 ? p.parse(r.stdout) : null;
        const now = Date.now();
        if (rows?.length) this.publish(p.key, { rows, at: now, from: "usage", tried: now, account });
        else if (this.data[p.key]?.rows?.length) this.publish(p.key, { ...this.data[p.key], tried: now, away: signedOut(r) });
        else if (this.data[p.key]) this.failed(p.key, signedOut(r) ? "signedout" : "error");
      }));
    } finally {
      this.usageBusy = false;
    }
    const next = this.queued;
    this.queued = null;
    if (next) await this.readUsage(next.refresh, next.only);
  }

  // Until Claude's /usage has answered (or when it can't): the 5-hour window and the
  // week from the newest Claude status line.
  async readStatusLines() {
    if (this.usageOn !== true || this.data.claude?.from === "usage" || (this.accounts?.claude ?? "main") !== "main") return;
    const saved = [];
    for (const core of await fs.readdir(statusDir()).catch(() => [])) {
      const dir = `${statusDir()}/${core}`;
      for (const name of await fs.readdir(dir).catch(() => [])) {
        if (!name.endsWith(".json") || name.startsWith(".")) continue;
        try { saved.push(JSON.parse(await fs.readFile(`${dir}/${name}`, "utf8"))); } catch { /* being written */ }
      }
    }
    const got = claudeStatusRows(saved);
    if (got && this.data.claude?.from !== "usage" && (this.accounts?.claude ?? "main") === "main") this.publish("claude", { rows: got.rows, at: got.at, from: "status", tried: this.data.claude?.tried ?? 0, account: "main" });
  }

  // Until Codex's app-server has answered (or when it can't): the newest Codex session's
  // logged rate limits.
  async readCodexRollout() {
    if (this.usageOn !== true || this.data.codex?.from === "usage" || (this.accounts?.codex ?? "main") !== "main") return;
    const r = await exec("sh", ["-c", CODEX_ROLLOUT], { timeout: 15000, cwd: home() }).catch(() => null);
    const got = r?.code === 0 ? codexRolloutRows(r.stdout) : null;
    if (got && this.data.codex?.from !== "usage" && (this.accounts?.codex ?? "main") === "main") this.publish("codex", { rows: got.rows, at: got.at, from: "rollout", tried: this.data.codex?.tried ?? 0, account: "main" });
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const key = this.keyOf("app.palette");
    return key ? `${key}  commands` : "commands";
  }

  // The global key bound to an action, as the person reads it (⌘K, Ctrl+Shift+J), or null.
  keyOf(action) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === action);
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    return parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
  }

  // Terminal: toggles the bottom terminal panel; lit while it's open.
  terminalButton(t) {
    const state = shared("workspaces.terminal.state") ?? null;
    const open = Boolean(state?.open);
    const key = this.keyOf("ws-tabs.terminal");
    // While it's hidden: a red dot when a run in it failed, else a green one while a run in it runs.
    const dot = !open && state?.failed ? t.blocked : !open && state?.running ? t.ansi2 ?? t.done : null;
    return h_flex().id("terminal-toggle").h(20).px(6).ml(-6).gap(6).items_center().rounded(4).cursor_pointer()
      .when(open, (el) => el.bg(t.hover).text_color(t.foreground))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`${open ? "Hide" : "Show"} the bottom terminal${key ? ` (${key})` : ""}`)
      .on_click(() => askTerminal("toggle"))
      .child(svg("mods/ws-chrome/terminal.svg").size(13))
      .child("Terminal")
      .when(Boolean(dot), (el) => el.child(div().size(6).flex_none().rounded(3).bg(dot)));
  }

  // The plans that have rows, with them.
  plans() {
    const u = shared("workspaces.usage") ?? {};
    return PLANS.filter((p) => u[p.key]?.rows?.length).map((p) => ({ ...p, data: u[p.key] }));
  }

  // The plans between accounts (being read, or couldn't be), that Customize leaves on.
  pending(prefs) {
    const u = shared("workspaces.usage") ?? {};
    return PLANS.filter((p) => !u[p.key]?.rows?.length && (u[p.key]?.reading || u[p.key]?.failed) && planOn(prefs, p.key))
      .map((p) => ({ ...p, data: u[p.key], pending: true }));
  }

  // In the bar: each shown plan's icon (barPlans(): what Customize leaves on), 14px twin
  // micro-bars (overall on top, hottest shown sub-limit/pool underneath), its governing percent,
  // and an inline "· Fable 97%" callout whenever a shown sub-limit/secondary pool is warm
  // (>= 70%). Hover lists every limit of the shown plans; click opens the panel. With every plan
  // hidden (the file says so; Customize won't), a quiet "Plan usage" stays as the way in.
  usage(t, shown, pending = []) {
    const order = (p) => PLANS.findIndex((x) => x.key === p.key);
    const plans = [...shown, ...pending].sort((a, b) => order(a) - order(b));
    const detail = plans.length ? plans.flatMap((p) => {
      if (p.pending) return [pendingText(p.name, p.data).tip];
      const old = staleOf(p.data);
      return [...hoverLines(p.name, p.data.rows), ...(old ? [`${p.name}: from ${old.ago}, ${old.why}`] : [])];
    }).join("\n") : "Every plan is hidden from the status bar: click to choose what it shows";
    return h_flex().id("usage").h(20).px(6).gap(12).items_center().rounded(5).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      // Its tooltip goes once it's clicked, so it doesn't sit over the panel, until the pointer leaves.
      .when(!this.tipOff, (el) => el.tooltip(detail))
      .on_hover((over, cx) => { if (!over && this.tipOff) { this.tipOff = false; cx.notify(); } })
      // The room above the bar (the click's height in the window, in the panel's units at this zoom), so a
      // panel taller than that (three plans, Antigravity's pools) scrolls instead of running off the window.
      .on_click((e, cx) => {
        this.tipOff = true;
        const y = Number(e?.position?.y);
        const room = Number.isFinite(y) && y > 0 ? Math.floor(y / (settings()?.zoom || 1)) : null;
        openOverlay({ mod: "ws-status", kind: "popup", width: 360, props: { panel: true, room } });
        cx.notify();
      })
      .when(!plans.length, (el) => el.child(div().text_color(t.dim).child("Plan usage")))
      .children(plans.map((p) => {
        if (p.pending) return this.pendingBar(t, p);
        const { main, bars, hotSubs, hotNames } = p.summary;
        const old = staleOf(p.data);
        const hot = hotSubs[0] ?? null;
        const extra = hotSubs.length > 1 ? hotSubs.length - 1 : 0;
        return h_flex().gap(5).items_center()
          .child(image(p.icon).w(12).h(12).flex_none().when(Boolean(old), (el) => el.opacity(0.5)))
          .child(v_flex().gap(2).justify_center()
            .children(bars.map((b) => microMeter(t, b, Boolean(old)))))
          .child(div().text_color(old ? t.dim : isWarm(main) ? tone(t, main) : t.muted).child(barText(main)))
          .when(Boolean(hot), (el) => el
            .child(div().text_color(t.dim).child("·"))
            .child(div().text_color(old ? t.dim : tone(t, hot)).child(subBarText(hot, Date.now(), hotNames[0])))
            .when(extra > 0, (d) => d.child(div().text_size(10.5).text_color(t.dim).child(`+${extra}`))));
      }));
  }

  // A plan between accounts in the bar: its icon, then (reading) two grey micro-bars and a grey
  // percent that pulse, or (couldn't read) the icon dimmed, empty micro-bars and a dash.
  pendingBar(t, p) {
    const failed = Boolean(p.data.failed);
    const pulse = (el) => (failed ? el : el.loop("opacity", { from: 0.4, to: 1, period: 1200 }));
    const track = () => div().w(14).h(3).flex_none().rounded(1.5).bg(failed ? t.border : t.raised);
    return h_flex().gap(5).items_center()
      .child(image(p.icon).w(12).h(12).flex_none().when(failed, (el) => el.opacity(0.5)))
      .child(pulse(v_flex().gap(2).justify_center().child(track()).child(track())))
      .child(failed
        ? div().text_color(t.dim).child("–")
        : pulse(div().w(22).h(8).flex_none().rounded(4).bg(t.raised)));
  }

  // The panel: per plan, each limit with when it resets and a meter, and where the
  // numbers came from; Refresh at the top asks every plan again, and Customize (Done to go
  // back) turns the list into switches for what the status bar shows.
  panel() {
    const t = theme();
    // Turned off while it's open: nothing to show or ask.
    if (!featureOn(shared("workspaces.settings"), "usage")) {
      return v_flex().w_full().px(14).py(12).text_size(12).text_color(t.dim).child("Plan usage is off in Settings > Features.");
    }
    const plans = this.plans();
    const prefs = usagePrefs(this.ownPrefs);
    const pending = this.pending({});
    const order = (p) => PLANS.findIndex((x) => x.key === p.key);
    const all = [...plans, ...pending].sort((a, b) => order(a) - order(b));
    const asked = shared("workspaces.usage.ask")?.at ?? 0;
    const reading = (plans.some((p) => asked > (p.data.tried ?? 0)) && Date.now() - asked < 90000) || pending.some((p) => p.data.reading);
    const customizing = Boolean(this.customizing) && plans.length > 0;
    // A quiet 22 px box, so it's more than its letters to hit.
    const headButton = (id, text, onClick) => div().id(id).h(22).px(6).flex().items_center().rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(onClick)
      .child(text);
    return v_flex().w_full().px(14).py(12).gap(12).text_size(12).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_color(t.muted).child("Plan usage limits"))
        // -6 keeps the last word where it was.
        .when(all.length > 0, (el) => el.child(h_flex().items_center().gap(2).mr(-6)
          .when(plans.length > 0, (b) => b.child(headButton("usage-customize", customizing ? "Done" : "Customize", (_e, cx) => { this.customizing = !customizing; cx.notify(); })))
          .child(headButton("usage-refresh", reading ? "Reading…" : "Refresh", () => setShared("workspaces.usage.ask", { at: Date.now() }))))))
      .when(!all.length, (el) => el.child(div().text_color(t.dim).child("No plan usage yet")))
      // Below the header, at most the room above the bar less the header and the popup's edges, scrolling.
      .when(all.length > 0, (el) => el.child(v_flex().id("usage-list").gap(12)
        .when(this.room() > 0, (l) => l.max_h(this.room()).overflow_y_scrollbar())
        .when(customizing, (l) => l.child(this.customize(t, plans, prefs)))
        .when(!customizing, (l) => l.children(all.map((p, i) => (p.pending ? this.pendingBlock(t, p, i) : this.planBlock(t, p, i, prefs, plans)))))));
  }

  // The list's most height in the panel: the room above the bar (props' room, from the click), less
  // the header, the padding and a margin. 0 (no cap) when it wasn't given (mod.open).
  room() {
    const room = Number(props()?.room);
    return Number.isFinite(room) && room > 0 ? Math.max(160, room - 96) : 0;
  }

  // One plan in the panel: its name (and, while the bar leaves it out, a dim "Not in the status
  // bar"), its limits, and where the numbers came from. A plan whose only pool has its own name
  // (Codex) doesn't repeat it as the pool's title; the pool's note (Codex's plan) goes by the name.
  // A plan between accounts in the panel: reading, grey rows in the old layout's labels (two to a
  // line) and "Reading Test's usage…"; couldn't read, why, and a way to Settings > Accounts.
  pendingBlock(t, p, i) {
    const failed = Boolean(p.data.failed);
    const pulse = (el) => el.loop("opacity", { from: 0.4, to: 1, period: 1200 });
    const labels = (p.data.ghost?.length ? p.data.ghost.map((g) => String(g.label ?? "").split(" · ")[0]) : ["5-hour", "Week"])
      .filter((l, j, a) => a.indexOf(l) === j).slice(0, 2);
    const cell = (label) => v_flex().flex_1().gap(5)
      .child(h_flex().items_center().child(div().flex_1().text_size(11.5).text_color(t.muted).child(label)).child(pulse(div().w(22).h(9).rounded(4).bg(t.raised))))
      .child(pulse(div().h(4).rounded(2).bg(t.raised)))
      .child(pulse(div().w(84).h(7).rounded(3.5).bg(t.raised)));
    return v_flex().gap(10)
      .when(i > 0, (el) => el.pt(12).border_t(1).border_color(t.border))
      .child(h_flex().items_center().gap(8)
        .child(image(p.icon).w(13).h(13).flex_none().when(failed, (el) => el.opacity(0.5)))
        .child(div().font_medium().child(p.name)))
      .when(!failed, (el) => el.child(h_flex().gap(16).children(labels.map(cell))))
      .child(div().text_size(failed ? 12 : 10.5).text_color(failed ? t.muted : t.dim).child(pendingText(p.name, p.data).line))
      .when(failed, (el) => el.child(h_flex().child(div().id(`usage-fix-${p.key}`).h(22).px(8).flex().items_center().rounded(5)
        .bg(t.hover).text_size(11.5).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.openAccounts(cx))
        .child("Open Settings > Accounts"))));
  }

  // Settings on Accounts (ws-settings): the section through shared state, as ws-switcher's openSettings() does,
  // and this panel closed.
  openAccounts(cx) {
    const at = Date.now();
    setShared("workspaces.settings.section", { id: "accounts", at });
    if (props()?.overlay) closeOverlay(props().overlay);
    run("mod.open", { name: "ws-settings" });
    cx?.timer?.after(400, () => { if (shared("workspaces.settings.section")?.at === at) run("mod.open", { name: "ws-settings" }); });
  }

  planBlock(t, p, i, prefs, plans) {
    const blocks = panelBlocks(p.data.rows, p.key, prefs);
    const lone = blocks.length === 1 && blocks[0].kind === "pool" && blocks[0].group === p.name;
    const out = !barPlans([p], prefs).shown.length;
    return v_flex().gap(10)
      .when(i > 0, (el) => el.pt(12).border_t(1).border_color(t.border))
      .child(h_flex().items_center().gap(8)
        .child(image(p.icon).w(13).h(13).flex_none())
        .child(div().font_medium().child(p.name))
        .when(lone && Boolean(blocks[0].note), (el) => el.child(div().text_size(11).text_color(t.dim).child(blocks[0].note)))
        .child(div().flex_1())
        .when(out, (el) => el.child(div().text_size(10.5).text_color(t.dim).child("Not in the status bar"))))
      .children(blocks.map((b, j) => b.kind === "pool"
        ? this.poolBlock(t, b, `usage-${p.key}-${j}`, lone)
        : this.limitBlock(t, b, `usage-${p.key}-${j}`)))
      .child(div().text_size(10.5).text_color(t.dim).child(`From ${p.from[p.data.from] ?? p.data.from}, ${agoText(p.data.at)}${staleOf(p.data) ? ` · ${staleOf(p.data).why}` : ""}`));
  }

  // Customize: what the status bar shows, as switches. Each plan with its switch, then its
  // parts (Claude's limits, a model's under its window; a pooled plan's pools with their
  // windows). A part of a plan that's off is greyed. The bar's last shown part can't be turned
  // off (it's the way back here): its switch is greyed and the line under the list says why.
  customize(t, plans, prefs) {
    let locked = false;
    const line = (id, key, on, label, opts = {}) => {
      const lock = on && !canTurnOff(plans, prefs, key);
      if (lock) locked = true;
      const off = Boolean(opts.inert);
      return h_flex().id(id).h(24).px(6).mx(-6).gap(8).items_center().rounded(5)
        .when(Boolean(opts.depth), (el) => el.pl(6 + 14 * opts.depth))
        .when(!off && !lock, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.flipUsage(key, on, cx)))
        .when(lock, (el) => el.tooltip("The status bar needs one limit, to open this panel"))
        .when(Boolean(opts.icon), (el) => el.child(image(opts.icon).w(13).h(13).flex_none()))
        .child(div().flex_1().min_w(0).truncate()
          .text_color(off ? t.dim : opts.head ? t.foreground : t.muted)
          .when(Boolean(opts.head), (el) => el.font_medium())
          .when(Boolean(opts.depth), (el) => el.text_size(11.5))
          .child(label))
        .when(Boolean(opts.spans), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(opts.spans)))
        .child(miniSwitch(t, on, lock || off));
    };
    const list = plans.map((p, i) => {
      const pOn = planOn(prefs, p.key);
      return v_flex().gap(2)
        .when(i > 0, (el) => el.pt(8).border_t(1).border_color(t.border))
        .child(line(`usage-c-${p.key}`, p.key, pOn, p.name, { head: true, icon: p.icon }))
        .children(customizeRows(p.data.rows, p.key, prefs).map(({ unit, on, depth }) =>
          line(`usage-c-${p.key}-${unit.id}`, `${p.key}/${unit.id}`, on, unit.label, {
            depth: depth + 1, inert: !pOn, spans: unit.pool ? unit.spans.join(" · ") : null,
          })));
    });
    return v_flex().gap(10)
      .child(div().text_size(11).text_color(t.dim).child("Choose what the status bar shows. Everything stays listed here."))
      .children(list)
      .when(locked, (el) => el.child(div().text_size(10.5).text_color(t.dim).child("One limit stays on: the status bar is the way back here.")))
      .when(Boolean(this.saving), (el) => el.opacity(0.7));
  }

  // One of Customize's switches: the opposite of what the file says now for `key` (not what
  // this panel drew, which may be a moment old), written into the "usage" block with its
  // comments kept (withUsageSetting()), then the whole parse into shared "workspaces.settings"
  // so the bar follows at once. Refused when it would hide the bar's last part.
  flipUsage(key, drawn, cx) {
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      const file = `${home()}/${SETTINGS_FILE}`;
      try {
        const old = await readTextFile(file).catch(() => null);
        const was = parseSettings(old);
        if (was.error) throw new Error(`~/${SETTINGS_FILE} isn't valid JSONC; fix it in the file first`);
        // What it is now: the file's word, else the default the panel drew.
        const [plan, part] = key.split("/");
        const p = this.plans().find((x) => x.key === plan);
        const unit = part && p ? usageUnits(p.data.rows).find((u) => u.id === part) : null;
        const now = part ? (unit ? unitOn(was.usage, plan, unit) : drawn) : planOn(was.usage, plan);
        if (now && !canTurnOff(this.plans(), was.usage, key)) return;
        const next = withUsageSetting(old, key, !now);
        if (next == null) throw new Error(`~/${SETTINGS_FILE} isn't in a shape this switch can change safely (a "usage" setting that isn't true or false, or written twice); change it in the file`);
        if (next !== old) await writeTextFile(file, next, old);
        const parsed = parseSettings(next);
        this.ownPrefs = parsed.usage;
        setShared("workspaces.settings", parsed);
      } catch (e) {
        notify({ title: "Couldn't change it", body: String(e?.message ?? e), level: "error" });
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  // An un-grouped limit (Claude) with any scoped sub-limits nested under a subtle rail
  // so it's clear e.g. Fable sits inside Weekly · all models.
  limitBlock(t, b, id) {
    return v_flex().gap(8)
      .child(this.limitRow(t, b.row, id, false))
      .when(b.children.length > 0, (el) => el.child(
        v_flex().ml(6).pl(10).gap(8).border_l(1.5).border_color(t.border)
          .children(b.children.map((c, k) => this.limitRow(t, c, `${id}-sub-${k}`, true)))));
  }

  // A limit on its own line: its name, when it resets and the percent, over a meter.
  limitRow(t, w, id, nested = false) {
    return v_flex().id(id).gap(nested ? 5 : 6)
      .when(Boolean(w.note), (el) => el.tooltip(w.note))
      .child(h_flex().items_center().gap(10)
        .child(div().flex_1().min_w(0).truncate()
          .when(nested, (el) => el.text_size(11.5).text_color(t.muted))
          .child(nested ? w.short : w.label))
        .child(div().flex_none().text_size(11).text_color(w.pct >= 100 ? tone(t, w) : t.dim).child(resetsText(w.resets)))
        .child(div().w(34).flex_none().text_right().text_color(isWarm(w) ? tone(t, w) : t.muted).child(pctText(w))))
      .child(meter(t, w, "100%", nested ? 3 : 4));
  }

  // One pool of a plan (Antigravity's Gemini models): its name, hovered for its models,
  // then its limits two to a line, each its window and percent over a meter and when it
  // resets. The bar's governing window gets slightly brighter weight; untouched 0% buckets
  // show "Unused" so every block keeps an even baseline.
  poolBlock(t, b, id, lone = false) {
    const cell = (w) => {
      const gov = b.governing === w && w.pct > 0;
      const reset = resetsText(w.resets) || (w.pct === 0 ? "Unused" : "");
      return v_flex().flex_1().min_w(0).gap(4)
        .child(h_flex().items_center().gap(6)
          .child(div().flex_1().min_w(0).truncate().text_size(11)
            .text_color(gov ? t.foreground : t.muted)
            .when(gov, (el) => el.font_medium())
            .child(w.span ?? w.short))
          .child(div().flex_none()
            .text_color(isWarm(w) ? tone(t, w) : gov ? t.foreground : t.muted)
            .when(gov, (el) => el.font_medium())
            .child(pctText(w))))
        .child(meter(t, w, "100%", 4))
        .child(div().truncate().text_size(10.5).text_color(w.pct >= 100 ? tone(t, w) : t.dim).child(reset));
    };
    const pairs = [];
    for (let i = 0; i < b.rows.length; i += 2) pairs.push(b.rows.slice(i, i + 2));
    return v_flex().gap(6)
      .when(!lone, (el) => el.child(div().id(id).child(b.group).when(Boolean(b.note), (el) => el.tooltip(b.note))))
      .children(pairs.map((pair) => h_flex().gap(14).items_start()
        .children(pair.map(cell))
        .when(pair.length === 1, (el) => el.child(div().flex_1()))));
  }

  render() {
    if (isPanel()) return this.panel();
    const t = theme();
    // A workspace with no space yet: Herdr's active space is another workspace's, so none (ws-tabs' here()).
    const space = shared("workspaces.covered") ? null : spaces().find(s => s.active);
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const tabs = needs ? new Map(spaces().flatMap(s => s.tabs ?? []).map(tb => [tb.id, tb])) : null;
    const wait = needs ? firstWaiting(list, a => tabs.get(a.tab), shared("workspaces.assigned") ?? {}, shared("workspaces.defs") ?? []) : null;
    const usageNow = followFeature(this.usageOn, this.heard, usageShared());
    const bar = barPlans(usageNow ? this.plans() : [], usagePrefs(this.ownPrefs));
    const pending = usageNow ? this.pending(usagePrefs(this.ownPrefs)) : [];
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      // Every workspace's agents, where the Agents list beside it shows one workspace's: the hover says so.
      // "· 1 needs you" goes to the first one waiting (firstWaiting()), in whichever workspace.
      .child(h_flex().gap(6).items_center()
        .child(h_flex().id("agent-count").gap(6).items_center().tooltip(countTip(list)).child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`))
        .when(needs > 0, el => el.child(div().id("agent-needs").ml(-4).px(4).rounded(4).text_color(t.blocked)
          .when(Boolean(wait), el => el.cursor_pointer().hover(s => s.bg(t.hover)).tooltip(wait.tip)
            .on_click(() => {
              // Its workspace in another window: that window goes to it, and this one stays.
              if (wait.terminal && sendElsewhere(wait.owner, { kind: "agent", terminal: wait.terminal })) return;
              if (shared("workspaces.screen")) setShared("workspaces.screen", null);
              // Its workspace first (firstWaiting()'s owner), so an empty one's block gives way.
              if ((shared("workspaces.active") ?? null) !== wait.owner) setShared("workspaces.active", wait.owner);
              run("pane.focus", { pane: wait.pane });
            }))
          .child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(this.terminalButton(t))
      .child(div().flex_1())
      .when(Boolean(this.listen && this.sound && !this.sound.error), el => el.child(this.listenPart(t, this.sound)))
      .when(bar.shown.length > 0 || bar.hidden || pending.length > 0, el => el.child(this.usage(t, bar.shown, pending)))
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
