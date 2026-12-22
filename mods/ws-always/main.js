// ws-always: one always-on agent, full size (the layout's block `screen-agent`, props { screen: true }), shown by the
// switcher (shared "workspaces.screen" { screen: "agent" }) for the agent in shared "workspaces.always.open"
// { ws, agent | "new" }: its Agents row, a Needs you row and "ws-switcher.show/agent/<ws>/<agent>" open it.
//
// New always-on agent ("new") is one page: Name, Watch instructions, what it runs on (a provider picked directly, or a
// preset, with its model, effort and account), an optional Schedule & limits drawer, and a live summary of all that.
// Create agent is the one solid button; Preview sample beside it shows what the bundled sample would do with this
// watch, in memory (nothing is scheduled, sent or saved). A new agent starts in Setup with no live source.
//
// An agent's own page: its name and where it stands, quick actions (Check now, Pause, its mode), then two tabs.
// Activity: While you were away, its report (or its sample demo's, once started: Advance the demo to …) and its
// conversation. Setup (Settings once it's started): Sources, the sample demo, the Watch, Model & account, Notices,
// its mode and the agent itself. It opens on Setup while it's new, else on Activity (or wherever the ask said:
// shared "workspaces.always.intent", from the Agents row's menu, or "ws-switcher.show/agent/<ws>/<agent>/setup/<kind |
// approve-<source>>": Setup with that kind's source form, or a source's approval, open).
//
// Everything saved goes through the switcher's sidebar copy (always.js): shared "workspaces.always.ask", answered in
// "workspaces.always.answer". What it shows comes from "workspaces.always" (alwaysfacts.js has the rules; this is
// a copy of ws-switcher's, scripts/copies.txt). knobs.js and pinfacts.js are copies too: each provider's models and
// efforts, and Settings > Accounts' Account chips, by the same rules as the Automations screen.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, theme, checking, home, appHome, readTextFile, writeTextFile, exec, run, knownAgents, pickFolder, pickFiles, openOverlay } from "herdr";
import {
  SAMPLE, STORE_KEY, ASK_KEY, ANSWER_KEY, OPEN_KEY, pushAsk, newAgent, newWatch, previewSample, resolveUntil, watchGaps,
  chatPath, chatInDir, parseChat, chatBelongs, localIso, awayRecap, statePath, parseState, gapName,
  SUPPORTED_PROVIDERS, PROVIDER_NAMES, ACCOUNT_PROVIDERS, DEFAULT_HOURS, DEFAULT_CADENCE, DUE_WITHIN_MIN, DAILY_TURNS, summaryFits,
  usageEstimate, estimateLines, othersMonthly, GITHUB_REPOS_MAX, GMAIL_LABELS_MAX, CALENDARS_MAX, RANGE_DAYS, RANGE_DAYS_MAX, calendarRangeOf, calendarWindow, calendarRangeWords, INSTRUCTION_MAX, INSTRUCTION_LONG,
} from "./alwaysfacts.js";
import { KNOBS, words, programOf, knobsIn, configModels, keptModels, listModels, shownModels, SHORT_LIST } from "./knobs.js";
import { accountChoices, showAccounts } from "./pinfacts.js";
import { STORE_KEY as CONNECTORS_KEY, pickable, identityLabel, viaLabel, toolWords, serviceOf as connService, PICKS, accountStep, newAccounts, pickAccount, browseTicket, takeBrowse, pickerView, selectionWhy, unlisted,
  addWay, ASK_KEY as CONNECTORS_ASK_KEY, CLAUDE_CONNECTORS_URL, GH_LOGIN_COMMAND, GH_REFRESH_COMMAND, FURTHER_COST } from "./connfacts.js";

// Puts $1 on the clipboard (ws-agents' COPY, macOS and Linux and Windows).
const COPY = `
if command -v pbcopy >/dev/null 2>&1; then printf %s "$1" | pbcopy
elif command -v wl-copy >/dev/null 2>&1; then printf %s "$1" | wl-copy >/dev/null 2>&1
elif command -v xclip >/dev/null 2>&1; then printf %s "$1" | xclip -selection clipboard >/dev/null 2>&1
elif command -v powershell >/dev/null 2>&1; then HERDR_CLIP=$1 powershell -NoProfile -NonInteractive -Command 'Set-Clipboard -Value $env:HERDR_CLIP'
else exit 1; fi`;

// Asks other screens leave for this one (the Agents row's menu: Remove…): { ws, agent, tab?, remove?, at }.
const INTENT_KEY = "workspaces.always.intent";
const ACCOUNTS = "ws-switcher.settings/accounts";
// Workspace settings on its Connectors tab (a connected account that needs attention, or a hold); with a service,
// straight on adding an account of that service (pick a Claude account, check who it is, name it).
const openConnectors = (ws, service = null) => openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 640, height: 600, props: { settings: { ws, tab: "connectors", ...(service ? { connect: service } : {}) } } });
// A form left for Add comes back on this agent's Setup for this long (an identity check waits 10 minutes to be saved).
const PARK_MS = 30 * 60e3;
// The usage estimate's lines (alwaysfacts estimateLines) under an id: provider calls, model turns, the shared project,
// what isn't known, and a warning for each known allowance below it. Recomputed on every render from what's shown.
// What one check used comes from the connectors projection (`measured`: each service's newest measured read runs).
function estimateView(t, id, e) {
  const est = e && !e.measured ? { ...e, measured: shared(CONNECTORS_KEY)?.measured ?? null } : e;
  return v_flex().id(id).mt(4).gap(2).children(estimateLines(est).map((l) => div().id(`${id}-${l.key}`).text_size(11.8).text_color(l.tone === "blocked" ? t.blocked : t.muted).child(l.text)));
}
const NO_HEADLESS = "Only Claude, Codex and Pi have an isolated headless mode";
const CODEX_NOTE = "Runs read-only in an empty folder with its tools, hooks and web search off, in a throwaway Codex home that holds only the account's sign-in. Needs a sign-in kept in auth.json.";

const defsNow = () => (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
const defOf = (id) => defsNow().find((d) => d.id === id) ?? null;
// The presets a workspace offers: its own, then the global ones it doesn't override (ws-agents' rule).
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => x && !x.error && x.name);
}
// A preset's program, model, effort and account as its command sets them (the runner's presetEngine, for the screen):
// past env, VAR=x and herdr-ws-agent's own options.
function presetKnobs(p) {
  const all = words(String(p?.command ?? p?.name ?? "claude").trim());
  const at = all.findIndex((w) => w.split("/").pop() === "herdr-ws-agent");
  const opts = {};
  let argv = all;
  if (at >= 0) { let i = at + 1; while (/^--(account|instructions|task|remote|model|effort)$/.test(all[i] ?? "")) { opts[all[i].slice(2)] = all[i + 1] ?? null; i += 2; } argv = all.slice(i); }
  const k = knobsIn(argv);
  return { program: programOf(argv) || "claude", model: k.model ?? opts.model ?? p?.model ?? null, effort: k.effort ?? opts.effort ?? p?.effort ?? null, account: p?.account ?? opts.account ?? null };
}
// What an engine choice ({ preset, provider, model, effort, account }) runs on, as the runner resolves it.
function resolved(ws, eng) {
  const p = eng?.preset ? presetsFor(ws).find((x) => x.name === eng.preset) ?? { name: eng.preset, command: eng.preset } : null;
  const pk = p ? presetKnobs(p) : null;
  const provider = eng?.provider || pk?.program || "claude";
  const same = Boolean(pk) && pk.program === provider;
  return { provider, preset: p, own: same ? pk : { model: null, effort: null, account: null },
    model: eng?.model || (same ? pk.model : null) || null, effort: eng?.effort || (same ? pk.effort : null) || null, account: eng?.account || (same ? pk.account : null) || null };
}
// A label at the width of the wider of it and its other text (a busy label never moves what's beside it).
const steady = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { return null; } };
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
const ASK_WAIT_MS = 15000;
// A draft is a model turn (two minutes at most): its answer is waited for longer.
const waitFor = (what) => (what === "draft" ? 125000 : ASK_WAIT_MS);
// What the empty Watch instructions box shows: a real example of what people write.
const WATCH_EXAMPLE = "Watch a teammate's messages in selected channels and my open tasks. Tell me when they ask for something, priorities change, or a promise is due soon. Keep the rest for my daily recap.";
// Lists drawn in one render (channels, people): the first matches, then "N more — type to filter" (the 50 ms budget).
const LIST_CAP = 30;
// How many threads a connected Slack source follows for later replies (connector-slack-read.mjs THREADS_MAX).
const SLACK_THREADS = 20;
const KIND_NAMES = { slack: "Slack", github: "GitHub", googlecalendar: "Google Calendar", gmail: "Gmail", markdown: "Markdown", custom: "Custom" };
// herdr-ws-secret's refusals (exit 125), in the person's words; anything else is the reader's own { ok: false, error }.
const SECRET_WHY = { not_found: "That secret isn't in Secrets any more: pick another, or add it", expired: "That secret has expired: put it again in Secrets",
  refused: "Secrets refused to hand that secret over", denied: "Secrets refused to hand that secret over", broker_down: "Protected secrets' helper isn't running: start it in Settings > Secrets" };
// A time as the person reads it: an ISO time with its own offset shows its own clock (the sample's), a number the Mac's.
const hhmm = (v) => {
  if (typeof v === "string" && /T\d\d:\d\d/.test(v)) return v.slice(11, 16);
  const d = new Date(Number(v));
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
// A time today as 09:10; another day's as "Mon 09:10".
const when = (t) => { const d = new Date(Number(t)), n = new Date(); return d.toDateString() === n.toDateString() ? hhmm(t) : `${DAYS[d.getDay()].slice(0, 3)} ${hhmm(t)}`; };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayAt = (iso) => { const d = new Date(Date.parse(iso)); return Number.isNaN(d.getTime()) ? "" : `${DAYS[new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)} at ${iso.slice(11, 16)}`; };
// A secret's name as the variable a command reads it by: demo-read -> DEMO_READ.
const envName = (name) => { const v = String(name).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, ""); return /^[A-Z_]/.test(v) ? v : `S_${v}`; };
// An account or sign-in trouble, in a turn's or a source's error.
const signInTrouble = (text) => /sign[ -]?in|signed out|account|log ?in/i.test(String(text ?? ""));
// The examples' sources (examples/always-on, fictional data): what Fill example puts in the form.
const EXAMPLES = {
  thread: { stitle: "Demo thread", scmd: "node read-thread.mjs", sscope: "thread demo-7", ssecrets: "", sorigins: "https://example.org", sfolders: "" },
  checklist: { stitle: "Open items", scmd: "node read-checklist.mjs checklist.md", sscope: "open items", ssecrets: "", sorigins: "", sfolders: "." },
};

let asked = 0;
const ask = (fields) => {
  const now = Date.now(), id = `${now}-aw-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ASK_KEY, pushAsk(shared(ASK_KEY), fields, now, id));
  return { id, at: now };
};
// The agents Herdr can start (knownAgents(), else the + menu's last list).
let agentsSeen = null;
const installed = (key) => key === "claude" || (agentsSeen ?? shared("new-menu.agents")?.[""] ?? []).some((a) => a?.key === key && a.installed);

export default class Agent extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.nameIn = null;     // setup's boxes, made when setup shows
    this.instrIn = null;
    this.renameIn = null;   // the header's Rename box, while it's open
    this.eng = null;        // setup's engine: { preset, provider, model, effort, account }
    this.sched = null;      // setup's Schedule & limits drawer: { open, days } (its boxes in this.schedIn)
    this.schedIn = {};
    this.preview = null;    // setup's preview (alwaysfacts previewSample), for what was typed then
    this.previewFor = null;
    this.pending = null;    // { id, at, what }: an ask waiting for its answer
    this.note = null;       // { text, tone }: the last ask's failure, or a word
    this.shownKey = null;
    this.tab = "activity";
    this.listed = {};       // provider -> the models it lists (knobs.js)
    this.codexModels = [];
    this.accounts = null;   // herdr-ws-account list --cached's agents
    this.secrets = [];      // the workspace's and every workspace's secret names (never values)
    // The model box ("another model, then Enter"), made once: Create and Model & account share it.
    this.modelIn = InputState.new({ value: "", placeholder: "another model, then Enter" });
    this.modelIn.on("submit", (_e, cx) => { const m = String(this.modelIn.value() ?? "").trim(); const e = this.engNow(); if (m && e) { e.model = m; this.modelIn.set_value(""); this.preview = null; cx.notify(); } });
    this.modelIn.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    this.lookAround(cx);
    cx.timer.every(250, (cx) => this.tick(cx));
  }

  // What the pickers offer, read outside render: the installed agents, each provider's models, Settings > Accounts.
  lookAround(cx) {
    cx.spawn(async (cx) => { const all = await knownAgents().catch(() => null); if (Array.isArray(all) && all.length) { agentsSeen = all; cx.notify(); } });
    cx.spawn(async (cx) => { this.codexModels = configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null)); cx.notify(); });
    const io = { exec, readTextFile, writeTextFile, home };
    for (const program of ["codex", "pi"]) {
      cx.spawn(async (cx) => {
        this.listed[program] = (await keptModels(io, program).catch(() => null))?.models ?? [];
        cx.notify();
        this.listed[program] = await listModels(io, program).catch(() => this.listed[program]);
        cx.notify();
      });
    }
    this.lookAccounts(cx);
  }
  lookAccounts(cx) {
    this.accountsAt = Date.now();
    cx.spawn(async (cx) => {
      if ((await readTextFile(`${home()}/.herdr/accounts.json`).catch(() => null)) === null) return;
      const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-account`, ["list", "--cached"], { timeout: 15000 }).catch(() => null);
      try { this.accounts = r?.code === 0 ? JSON.parse(r.stdout).agents ?? null : null; } catch { this.accounts = null; }
      cx.notify();
    });
  }
  // Secrets' names and scopes (~/.herdr/vault/meta.json; it holds no values): the shown workspace's and every workspace's,
  // never one kept for Herdr itself (no source can be given it).
  lookSecrets(ws, cx) {
    cx.spawn(async (cx) => {
      let names = [];
      try {
        const m = JSON.parse((await readTextFile(`${home()}/.herdr/vault/meta.json`).catch(() => null)) ?? "null");
        names = (Array.isArray(m?.entries) ? m.entries : []).filter((e) => e && typeof e.name === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(e.name) && !e.purpose && (e.scope === "global" || e.scope === `ws:${ws}`)).map((e) => e.name);
      } catch { names = []; }
      this.secrets = [...new Set(names)].sort().slice(0, 24);
      cx.notify();
    });
  }

  open() { const o = shared(OPEN_KEY); return o && typeof o === "object" ? o : null; }
  showing() { return shared("workspaces.screen")?.screen === "agent"; }
  agentOf(o) { return o && o.agent !== "new" ? shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent) ?? null : null; }
  // The engine the shown picker edits: setup's, or Model & account's form.
  engNow() { return this.open()?.agent === "new" ? this.eng : this.form?.kind === "engine" ? this.form.eng : null; }

  tick(cx) {
    const o = this.open();
    this.readChat(cx, o);
    // A new agent shown: its boxes and recap reset first, so the visit below is asked once per opening.
    const key = o && this.showing() ? `${o.ws}/${o.agent}/${o.at}` : null;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.note = null;
      this.preview = null;
      this.closeForm();
      if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
      if (o?.agent === "new") this.setupBoxes(o.ws, cx);
      this.about = o?.finding ?? null;   // Discuss from a report or Needs you: the conversation is about that finding
      this.chat = null; this.chatText = null;
      if (this.chatIn) { this.chatIn.release(); this.chatIn = null; }
      for (const d of Object.values(this.drafts ?? {})) d.box.release();
      this.drafts = {}; this.snoozing = null;
      const a0 = this.agentOf(o);
      if (o && o.agent !== "new") this.makeChatIn(a0);
      // Which tab: Setup while it's new and nothing was asked of it, else Activity; an intent (Remove…) wins.
      const started = a0 && (a0.mode === "trial" || a0.mode === "live");
      this.tab = o?.finding || started || (a0?.demo?.step != null && a0.demo.step >= 0) ? "activity" : "setup";
      const it = shared(INTENT_KEY);
      if (o && it && it.ws === o.ws && it.agent === o.agent && Date.now() - Number(it.at ?? 0) < 10000) {
        setShared(INTENT_KEY, null);
        if (it.tab === "setup") this.tab = "setup";
        if (it.tab === "activity") this.tab = "activity";
        if (it.remove && a0) { this.tab = "setup"; this.form = { kind: "remove", files: null }; this.send({ action: "removal", ws: a0.ws, agent: a0.id }, "removal", cx); }
        // "show/agent/<ws>/<agent>/setup/<kind | approve-<source>>": Setup with that kind's form, or a source's approval, open.
        if (it.add && a0 && !it.remove) { this.tab = "setup"; this.parked = null; this.openKind(a0, it.add, null, cx); }
        if (it.approve && a0 && !it.remove && (a0.sources ?? []).some((x) => x.id === it.approve)) { this.tab = "setup"; this.form = { kind: "approve", source: it.approve }; }
      }
      // A form left for Connect: back on this agent's Setup as it was (its picks, boxes and what was listed).
      const pk = this.parked;
      if (pk && !this.form && a0 && pk.key === `${a0.ws}/${a0.id}`) {
        if (Date.now() - pk.at < PARK_MS) { this.openForm(pk.form, pk.boxes); this.parked = pk; this.tab = "setup"; } else this.parked = null;
      }
      if (o && Date.now() - (this.accountsAt ?? 0) > 60e3) this.lookAccounts(cx);
      // While you were away: kept as it was when the screen came up, and the visit moves on (nothing is handled).
      this.away = null; this.awayPage = 0; this.awayFor = null;
      if (key) this.handle.focus();
      cx.notify();
    }
    if (o && o.agent !== "new" && this.showing() && this.awayFor !== `${o.ws}/${o.agent}/${o.at}`) {
      const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
      if (a && switcherHere()) {
        this.awayFor = `${o.ws}/${o.agent}/${o.at}`;
        this.away = a.away && (a.away.news || a.away.counts.open) ? a.away : null;
        ask({ action: "visit", ws: o.ws, agent: o.agent });
      }
    }
    // Opening the report marks what it shows seen (once each; seen is neither handled nor resolved).
    if (o && o.agent !== "new" && this.showing() && this.tab === "activity" && !this.pending && switcherHere()) {
      const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
      const unseen = (a?.report?.active ?? []).filter((f) => !f.looked).map((f) => f.id).filter((id) => !(this.seenAsked ??= new Set()).has(`${o.ws}/${o.agent}/${id}`));
      if (unseen.length) { for (const id of unseen) this.seenAsked.add(`${o.ws}/${o.agent}/${id}`); ask({ action: "seen", ws: o.ws, agent: o.agent, findings: unseen }); }
    }
    if (this.pending) {
      const a = (shared(ANSWER_KEY) ?? {})[this.pending.id];
      if (a) {
        const what = this.pending.what, asked = this.pending.for;
        // Read once: taken out of the answers as they are now (others' answers stay).
        const left = { ...(shared(ANSWER_KEY) ?? {}) }; delete left[this.pending.id]; setShared(ANSWER_KEY, left);
        this.pending = null;
        // Its answer belongs to the agent it was asked for: shown elsewhere now, only a create still moves on.
        if (asked !== `${o?.ws}/${o?.agent}` && what !== "create" && what !== "demo-agent") { cx.notify(); return; }
        // A source added: a form kept for Connect is done with.
        if (a.ok && what === "added") this.parked = null;
        if (!a.ok) this.note = { text: a.error || "That didn't work", tone: "blocked" };
        else if (what === "create" && a.agent) setShared(OPEN_KEY, { ws: o?.ws, agent: a.agent, at: Date.now() });
        // Try built-in demo: its agent opens on Activity, at 09:00.
        else if (what === "demo-agent" && a.agent) { setShared(INTENT_KEY, { ws: o?.ws, agent: a.agent, tab: "activity", at: Date.now() }); setShared(OPEN_KEY, { ws: o?.ws, agent: a.agent, at: Date.now() }); }
        else if (what === "draft" && a.draft) this.applyDraft(a.draft);
        // A source added or saved: its approval opens at once (one press to approve).
        else if (what === "added") { this.closeForm(); if (a.source) this.form = { kind: "approve", source: a.source }; }
        else if (what === "build") { this.closeForm(); this.note = { text: a.copied ? "The task is on the clipboard: paste it into an agent. It stages the source here for your approval." : `Opened ${a.preset ?? "an agent"} in a new tab: it writes the source and stages it here for your approval.`, tone: "muted" }; }
        else if (what === "rename" && this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (what === "removal" && this.form?.kind === "remove") this.form = { ...this.form, files: a.files ?? [] };
        else if (what === "remove") { this.closeForm(); setShared(OPEN_KEY, { ws: o?.ws, agent: "new", at: Date.now() }); }
        else if (what === "form" || what === "approve" || what === "source") this.closeForm();
        if (a.ok && this.queued) { const q = this.queued; this.queued = null; this.pending = { ...ask(q), what: "limit", for: asked }; }
        cx.notify();
      } else if (Date.now() - this.pending.at > waitFor(this.pending.what)) {
        this.pending = null;
        this.note = { text: switcherHere() ? "No answer from the sidebar: try again" : "Show the sidebar to do this", tone: "blocked" };
        cx.notify();
      }
    }
  }

  setupBoxes(ws, cx) {
    for (const b of [this.nameIn, this.instrIn, ...Object.values(this.schedIn)]) b?.release();
    this.nameIn = InputState.new({ value: "", placeholder: "Release watch" });
    this.instrIn = TextareaState.new({ value: "", rows: 4, placeholder: WATCH_EXAMPLE });
    this.draft = null;      // Draft setup's answer: { summaries, suggestedSources, note } (its other fields fill the boxes)
    const mk = (value, placeholder) => InputState.new({ value, placeholder });
    this.schedIn = { from: mk(DEFAULT_HOURS.from, "09:00"), to: mk(DEFAULT_HOURS.to, "18:00"), cad: mk(String(DEFAULT_CADENCE), "30"), due: mk(String(DUE_WITHIN_MIN), "120"), turns: mk(String(DAILY_TURNS), "20") };
    this.sched = { open: false, days: DEFAULT_HOURS.days };
    // A change after a preview makes it stale: Preview sample again to see this watch's.
    const stale = (_e, cx) => { if (this.preview) this.preview = null; cx.notify(); };
    for (const b of [this.nameIn, this.instrIn, ...Object.values(this.schedIn)]) b.on("change", stale);
    this.nameIn.on("submit", (_e, cx) => this.create(cx));
    // What it runs on: Claude directly, on its default model. A preset is picked only on purpose ("Or from a preset"):
    // the workspace's first one can be any role at any model and effort.
    this.eng = { preset: null, provider: "claude", model: null, effort: null, account: null };
    this.modelIn.set_value("");
    cx.timer.after(120, () => this.nameIn?.focus());
  }

  send(fields, what, cx) {
    if (this.pending) return;
    if (!switcherHere()) { this.note = { text: "Show the sidebar to do this", tone: "blocked" }; cx.notify(); return; }
    this.note = null;
    this.pending = { ...ask(fields), what, for: `${fields.ws ?? this.open()?.ws}/${fields.agent ?? this.open()?.agent}` };
    cx.notify();
  }

  // Setup's typed values, and why Create can't go yet (null when it can).
  setupNow() {
    const name = String(this.nameIn?.value() ?? "").trim();
    const instruction = String(this.instrIn?.value() ?? "").trim();
    const until = resolveUntil(instruction);
    const why = !name ? "Give it a name first" : instruction.length > INSTRUCTION_MAX ? INSTRUCTION_LONG : /\buntil\b/i.test(instruction) && !until ? "Until when? Say a day and time, such as “until Friday at 17:00”." : null;
    const s = this.sched ?? { open: false, days: DEFAULT_HOURS.days };
    const v = (k) => String(this.schedIn[k]?.value() ?? "").trim();
    const hours = { from: v("from") || DEFAULT_HOURS.from, to: v("to") || DEFAULT_HOURS.to, days: s.days };
    return { name, instruction, until, why, hours, cadence: Number(v("cad")) || DEFAULT_CADENCE, dueWithin: Number(v("due")) || DUE_WITHIN_MIN, dailyTurns: v("turns") === "" ? DAILY_TURNS : Number(v("turns")) };
  }
  // Preview sample: the bundled sample with this watch, in memory only.
  previewNow(cx) {
    const o = this.open();
    if (!o || o.agent !== "new") return;
    const s = this.setupNow();
    try {
      const a = newAgent({ ws: o.ws, name: s.name || "Preview", ...this.eng, id: "preview", now: Date.now() });
      // Its end from its own words, shown with the Mac's time zone; the sample replays on its own clock.
      const w = newWatch({ instruction: s.instruction, sources: [SAMPLE.id], until: s.until, hours: s.hours, cadence: s.cadence, dueWithin: s.dueWithin });
      this.preview = previewSample(a, w, SAMPLE, { tz: tzName() });
      this.note = null;
    } catch (e) { this.note = { text: String(e?.message ?? e), tone: "blocked" }; }
    cx.notify();
  }
  create(cx) {
    const o = this.open();
    if (!o || o.agent !== "new") return;
    const s = this.setupNow();
    if (s.why) { this.note = { text: s.why, tone: "blocked" }; if (!s.name) this.nameIn?.focus(); cx.notify(); return; }
    const sched = this.sched?.open ? { hours: s.hours, cadence: s.cadence, dueWithin: s.dueWithin, dailyTurns: s.dailyTurns } : {};
    // A draft's summaries (those its hours still hold) and suggested sources go with it.
    const sums = this.draftSummaries(s.hours);
    const extra = this.draft ? { ...(sums.morning || sums.evening ? { summaries: sums } : {}), ...(this.draft.suggestedSources?.length ? { suggestedSources: this.draft.suggestedSources } : {}) } : {};
    this.send({ action: "create", ws: o.ws, name: s.name, instruction: s.instruction, ...this.eng, ...sched, ...extra }, "create", cx);
  }
  // A draft's summaries that the hours as set now still hold (a changed hour drops one rather than refusing Create).
  draftSummaries(hours) {
    const sm = this.draft?.summaries ?? {};
    const fit = (v) => (v && summaryFits(hours, v) ? v : null);
    return { morning: fit(sm.morning), evening: fit(sm.evening) };
  }
  // Draft setup: the words typed, on the engine picked, made a setup by one tool-free turn (nothing saved).
  draftNow(cx) {
    const o = this.open();
    if (!o || o.agent !== "new") return;
    const text = String(this.instrIn?.value() ?? "").trim();
    if (!text) { this.note = { text: "Say what it should watch first", tone: "blocked" }; this.instrIn?.focus(); cx.notify(); return; }
    this.send({ action: "draft-setup", ws: o.ws, text, ...this.eng }, "draft", cx);
  }
  // A draft's answer into the boxes: the name (unless one was typed), the refined instructions, Schedule & limits
  // (opened, so Create takes them), and its summaries, suggested sources and note kept for Create.
  applyDraft(d) {
    if (this.open()?.agent !== "new" || !this.nameIn || !this.instrIn) return;
    const typed = String(this.nameIn.value() ?? "").trim();
    if (!typed || typed === this.draft?.name || typed === "Sample watch") this.nameIn.set_value(d.name);
    this.instrIn.set_value(d.instruction);
    const put = (k, v) => this.schedIn[k]?.set_value(String(v));
    put("from", d.hours.from); put("to", d.hours.to); put("cad", d.cadence); put("due", d.dueWithin); put("turns", d.dailyTurns);
    this.sched = { open: true, days: d.hours.days === "every" ? "every" : "weekdays" };
    this.draft = { name: d.name, summaries: d.summaries ?? {}, suggestedSources: d.suggestedSources ?? [], note: d.note || "Drafted from your words: check it, then Create agent." };
    this.preview = null;
  }

  render(cx) {
    const t = theme();
    const o = this.open();
    const shell = v_flex().id("always").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      // Escape closes what's open inline: Rename, then a snooze's choices, then a form (Add or Edit source, Edit watch,
      // Model & account, Summaries, the approval panel, a removal's confirmation).
      .when(Boolean(this.renameIn || this.snoozing || this.form), (el) => el.on_action("overlay.close", (_e, cx) => {
        cx.stop_propagation();
        if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (this.snoozing) this.snoozing = null;
        else this.closeForm();
        cx.notify();
      }));
    const def = o ? defOf(o.ws) : null;
    if (!o || !def) return shell.items_center().justify_center().text_color(t.dim).child("Choose an agent in Agents.");
    const page = (...kids) => shell.child(v_flex().id("always-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
      .child(v_flex().w_full().max_w(720).px(32).pt(28).pb(32).children(kids.filter(Boolean))));
    const rule = (id) => div().id(id).h(1).my(18).flex_none().bg(t.border);
    const stop = (_e, cx) => cx.stop_propagation();
    const btn = (id, label, main, go, { off = false, why = null, tip = null } = {}) => h_flex().id(id).h(30).px(12).flex_none().rounded(6).items_center().justify_center()
      .text_size(12.5).font_medium().border(1).border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
      .when(off, (el) => el.opacity(0.45))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .when(off && Boolean(why), (el) => el.tooltip(why))
      .when(!off && Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); if (!off) go(cx); })
      .child(label);
    const link = (id, label, go) => div().id(id).flex_none().text_size(12.5).text_color(t.accent).underline().cursor_pointer()
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => go(cx)).child(label);
    const noteEl = this.note ? div().id("always-note").mt(10).text_size(12).text_color(this.note.tone === "blocked" ? t.blocked : t.muted).child(this.note.text) : null;
    const busy = Boolean(this.pending);
    const ui = { rule, btn, link, busy, noteEl };

    if (o.agent === "new") return page(...this.setup(t, def, ui));

    const store = shared(STORE_KEY);
    const entry = store?.ws?.[o.ws];
    const a = entry?.agents?.find((x) => x.id === o.agent) ?? null;
    if (!a) {
      return page(div().text_size(18).font_semibold().child("That agent isn't here"),
        div().mt(6).text_size(12.5).text_color(t.muted).child(store ? `No always-on agent ${o.agent} in ${def.name}. It may have been removed.` : "Reading…"),
        entry?.corrupt ? div().mt(10).text_size(12.5).text_color(t.blocked).child(`${def.name}'s agents file is damaged (${entry.corrupt}). It's left as it is: nothing reads or writes it.`) : null);
    }
    // a: the store's projection (alwaysfacts projectAgent): its row, its report, where its demo is.
    const demo = a.demo;
    const row = a.row ?? { count: 0, status: "waiting" };
    const stepAt = demo?.at ?? null;
    const status = row.label ?? (row.status === "paused" ? "Paused" : row.status === "checking" ? "Checking…" : row.count ? `${row.count} needs you` : "Waiting");
    // Started (trial or live): its own report, kept even with no source left; in setup, its sample demo.
    const live = a.mode === "trial" || a.mode === "live";
    const next = Math.min(...(a.sources ?? []).map((s) => s.next ?? Infinity));
    const sub = [def.name,
      live ? (Number.isFinite(next) ? `Next check ${when(next)}` : null) : stepAt ? `Sample demo at ${hhmm(stepAt)}` : "No live source yet",
      live ? `${a.turnsUsed ?? 0} of ${a.dailyTurns} turns today` : null, status].filter(Boolean).join(" · ");

    const header = [
      h_flex().gap(10).items_center()
        .child(this.renameIn
          ? h_flex().id("always-rename").flex_1().h(32).px(8).items_center().rounded(6).border_1().border_color(t.accent).bg(t.background)
            .child(Input.new(this.renameIn).w_full().text_size(16).text_color(t.foreground))
          : div().id("always-name").flex_1().min_w(0).truncate().text_size(20).font_semibold().child(a.name))
        .child(this.renameIn
          ? btn("always-rename-save", "Save", true, (cx) => this.rename(a, cx), { off: busy })
          : link("always-rename-open", "Rename", (cx) => this.openRename(a, cx))),
      div().id("always-sub").mt(4).text_size(12).text_color(t.muted).child(sub),
      this.actionBar(t, a, ui),
      this.tabs(t, a),
    ];
    const body = this.tab === "setup" ? this.controls(t, a, ui) : this.activity(t, a, ui);
    return page(...header, ...body, noteEl);
  }

  // Under the title: the routine presses (Check now, Pause or Resume) and the mode, which opens where it's switched.
  actionBar(t, a, { btn, busy }) {
    const sources = a.sources ?? [];
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, ...fields }, what, cx);
    const activeWatch = (a.watchStates ?? []).some((w) => w.state === "active");
    const mode = a.mode === "live" ? "Live" : a.mode === "trial" ? "Trial" : "Setup";
    return h_flex().id("always-actions").mt(12).gap(8).items_center()
      .when(sources.length > 0, (el) => el.child(btn("always-check-now", "Check now", false, (cx) => send({ action: "check-now" }, "check", cx), { off: busy || a.paused || !activeWatch || !sources.some((s) => s.view.approved) || (a.mode !== "trial" && a.mode !== "live"), why: a.paused ? "It's paused: resume it first" : !activeWatch ? "Its watch is paused, stopped or expired: nothing is checked" : a.mode !== "trial" && a.mode !== "live" ? "Start its trial first: nothing is checked in setup" : "Approve a source first" })))
      .child(btn("always-pause-agent", a.paused ? "Resume" : "Pause", false, (cx) => send({ action: "pause", paused: !a.paused }, "pause", cx), { off: busy }))
      .child(div().flex_1())
      .child(h_flex().id("always-mode-pill").h(24).px(10).flex_none().items_center().rounded(12).border_1()
        .border_color(a.mode === "live" ? t.accent : t.input).text_size(11.5).text_color(a.mode === "live" ? t.foreground : t.muted)
        .cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(`${mode}: switch it in ${a.mode === "live" || a.mode === "trial" ? "Settings" : "Setup"}`)
        .on_click((_e, cx) => { this.tab = "setup"; cx.notify(); }).child(mode));
  }
  // Activity | Setup (Settings once started), with a dot on Setup while a source waits for approval or has a warning.
  tabs(t, a) {
    const warn = (a.sources ?? []).some((s) => !s.view.approved || (s.lastError && s.gap !== false)) || (a.stranded ?? []).length > 0;
    const tab = (id, label, dot = false) => h_flex().id(`always-tab-${id}`).h(32).px(2).mr(18).gap(6).flex_none().items_center().cursor_pointer()
      .border_b(2).border_color(this.tab === id ? t.foreground : withNone(t))
      .text_size(12.8).font_medium().text_color(this.tab === id ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { if (this.tab !== id) { this.tab = id; this.closeForm(); cx.notify(); } })
      .child(label)
      .when(dot, (el) => el.child(div().size(6).flex_none().rounded_full().bg(t.blocked)));
    return h_flex().id("always-tabs").mt(16).mb(18).border_b(1).border_color(t.border)
      .child(tab("activity", "Activity"))
      .child(tab("setup", a.mode === "trial" || a.mode === "live" ? "Settings" : "Setup", warn));
  }

  // Activity: While you were away, the report (or the sample demo's), then the conversation.
  activity(t, a, { rule, btn, link, busy }) {
    const demo = a.demo;
    const live = a.mode === "trial" || a.mode === "live";
    const nextStep = demo && demo.step != null ? SAMPLE.steps[demo.step + 1] : null;
    const body = [];
    if (demo?.damaged) {
      body.push(div().id("always-damaged").text_size(12.5).text_color(t.blocked)
        .child(`The demo's saved report is damaged (${demo.damaged}). Nothing reads it or writes over it.`));
      body.push(h_flex().mt(12).child(btn("always-demo-again", "Keep it aside and start the demo again", true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy })));
    } else if (live) {
      body.push(...this.report(t, a, { link, btn }));
    } else if (!demo || demo.step == null || demo.step < 0) {
      body.push(div().text_size(14).font_semibold().child("Nothing checked yet"));
      body.push(div().mt(6).text_size(12.5).text_color(t.muted).child("Add and approve a source in Setup, then start its trial. Or try the bundled sample first: a fictional thread replayed at 09:00, 09:10, 10:00 and 10:30, one check at a time. Nothing is read from your accounts and nothing is sent."));
      body.push(h_flex().mt(14).gap(8).child(btn("always-demo-start", "Start sample demo", true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy }))
        .child(btn("always-go-setup", "Open Setup", false, (cx) => { this.tab = "setup"; cx.notify(); })));
    } else {
      body.push(...this.report(t, a, { link, btn }));
      body.push(h_flex().mt(18).gap(8).items_center()
        .child(nextStep
          ? btn("always-demo-next", `Advance the demo to ${hhmm(nextStep.at)}`, true, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "next" }, "demo", cx), { off: busy })
          : btn("always-demo-restart", "Replay the demo from 09:00", false, (cx) => this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx), { off: busy }))
        .child(div().text_size(11.5).text_color(t.dim).child(busy ? "Checking…" : `Demo check ${demo.step + 1} of ${demo.steps} · its own saved report`)));
    }
    const talk = live || (demo && demo.step != null) ? [rule("always-rule-chat"), ...this.conversation(t, a, { btn, link })] : [];
    const awayEls = this.awaySection(t, a, { btn, link });
    if (awayEls.length) body.unshift(...awayEls, rule("always-rule-away"));
    return [...body, ...talk];
  }

  // The conversation, read from its private file (never through shared state) every second while it's shown.
  readChat(cx, o) {
    if (!o || o.agent === "new" || !this.showing() || this.chatReading || Date.now() - (this.chatAt ?? 0) < 1000) return;
    const a = shared(STORE_KEY)?.ws?.[o.ws]?.agents?.find((x) => x.id === o.agent);
    if (!a) return;
    this.chatReading = true;
    const want = `${a.ws}/${a.id}/${a.gen}`;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(chatPath(home(), a)).catch(() => null);
        // Another agent shown meanwhile (a fast switch): this read is dropped, never shown there.
        const now = this.open(), b = now && shared(STORE_KEY)?.ws?.[now.ws]?.agents?.find((x) => x.id === now.agent);
        if (!b || `${b.ws}/${b.id}/${b.gen}` !== want) return;
        this.chatAt = Date.now();
        if (text !== this.chatText) { this.chatText = text; const c = text == null ? null : parseChat(text); this.chat = c && (c.corrupt || chatBelongs(a, c)) ? c : null; this.syncDrafts(); cx.notify(); }
      } finally { this.chatReading = false; }
    });
  }
  // Each draft's box, made when the conversation is read (Herdr makes text states outside render only): a new or
  // changed draft gets a fresh box; one the person is editing keeps its text until they keep or copy it.
  syncDrafts() {
    this.drafts ??= {};
    for (const m of this.chat?.turns ?? []) {
      if (!m.draft) continue;
      const key = `${m.id}@${m.draft.at}`;
      if (this.drafts[m.id]?.key === key) continue;
      this.drafts[m.id]?.box.release();
      this.drafts[m.id] = { key, box: TextareaState.new({ value: m.draft.text, rows: 4 }) };
    }
  }
  // The conversation's box, made when an agent's screen comes up.
  makeChatIn(a) {
    if (this.chatIn) this.chatIn.release();
    this.chatIn = InputState.new({ value: "", placeholder: `Ask ${a?.name ?? "it"}…` });
    this.chatIn.on("submit", (_e, cx) => this.sendChat(cx));
    this.chatIn.on("change", (_e, cx) => cx.notify());
  }
  // A form's boxes, made as it opens (a press): { key: [value, placeholder, rows] }.
  openForm(form, boxes = {}) {
    this.closeForm();
    this.boxSpec = boxes;
    for (const [k, [value, placeholder, rows]] of Object.entries(boxes)) {
      this.boxes[k] = rows ? TextareaState.new({ value, rows, placeholder }) : InputState.new({ value, placeholder });
      this.boxes[k].on("change", (_e, cx) => cx.notify());
    }
    this.form = form;
  }

  // A request for the conversation: a small private file the switcher's store takes in (alwaysrun.js chatTake).
  request(a, fields, cx) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const body = JSON.stringify({ id, at: Date.now(), ...fields });
    cx.spawn(async (cx) => {
      let note = null;
      try { await writeTextFile(`${chatInDir(home(), a)}/${id}.json`, body, null); note = switcherHere() ? null : { text: "Kept: it's answered once the sidebar is back", tone: "muted" }; }
      catch (e) { note = { text: `Couldn't keep that: ${String(e?.message ?? e).slice(0, 120)}`, tone: "blocked" }; }
      // Said only where it was asked: another agent shown meanwhile doesn't get this one's word.
      if (this.open()?.ws === a.ws && this.open()?.agent === a.id) { this.chatAt = 0; this.note = note; }
      cx.notify();
    });
  }
  copy(text, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", COPY, "sh", String(text ?? "")]).catch(() => ({ code: 1 }));
      this.note = r.code === 0 ? { text: "Copied. It stays open until you mark it handled.", tone: "muted" } : { text: "Couldn't copy it", tone: "blocked" };
      cx.notify();
    });
  }

  // The conversation: the turns (the last 30), each draft editable beside its source, and the box with Send.
  conversation(t, a, { btn, link }) {
    const out = [div().id("always-chat").text_size(14).font_semibold().child("Conversation"),
      div().mt(4).mb(8).text_size(12).text_color(t.muted).child("Your assistant sees the report. Drafts stay here until you copy them.")];
    const c = this.chat;
    const findings = Object.fromEntries([...(a.report?.active ?? []), ...(a.report?.tracked ?? []), ...(a.report?.resolved ?? [])].map((f) => [f.id, f]));
    if (c?.corrupt) out.push(div().id("always-chat-bad").text_size(12.5).text_color(t.blocked).child(`The conversation's file is damaged (${c.corrupt}). It's left as it is.`));
    const turns = c?.turns ?? [];
    if (turns.length > 30) out.push(div().id("always-chat-earlier").text_size(11.5).text_color(t.dim).child(`${turns.length - 30} earlier messages are kept and used`));
    turns.slice(-30).forEach((m, i) => {
      const id = `always-turn-${i}`;
      const f = m.finding ? findings[m.finding] : null;
      const el = v_flex().id(id).mt(8).pl(10).border_l(2).border_color(m.role === "me" ? t.accent : m.error ? t.blocked : t.border)
        .child(div().text_size(11).text_color(t.dim).child(`${m.role === "me" ? "You" : a.name} · ${hhmm(m.at)}${f ? ` · about ${f.title}` : ""}`))
        .child(div().mt(2).text_size(12.5).text_color(m.error ? t.blocked : t.foreground).child(m.text))
        // A sign-in or account trouble: where it's fixed.
        .when(Boolean(m.error) && signInTrouble(m.text), (x) => x.child(h_flex().mt(4).child(link(`${id}-accounts`, "Open Accounts", () => run(ACCOUNTS, {})))))
        // Its sources: only references checked against the saved evidence, each opening where it came from.
        .when(Boolean(m.refs?.length), (x) => x.child(h_flex().mt(4).gap(10).flex_wrap().children(m.refs.map((r, j) => {
          const label = `${r.author} · ${hhmm(r.at)}`;
          const go = r.ref?.url ? (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, url: r.ref.url }, "ref", cx)
            : r.source === SAMPLE.id ? (cx) => this.send({ action: "sample", ws: a.ws, agent: a.id, path: r.ref?.path, line: r.ref?.line }, "sample", cx)
            : (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, source: r.source, path: r.ref?.path, line: r.ref?.line }, "ref", cx);
          return link(`${id}-ref-${j}`, label, go);
        }))))
        // What it couldn't see, dated, from the checks themselves.
        .when(Boolean(m.gaps?.length), (x) => x.children(m.gaps.map((g, j) => div().id(`${id}-gap-${j}`).mt(2).text_size(11.5).text_color(t.blocked).child(`Not covered: ${g.text}`))));
      if (m.draft) {
        const box = this.drafts?.[m.id]?.box;
        if (!box) { out.push(el); return; }
        const typed = String(box.value() ?? "");
        el.child(v_flex().mt(6).p(8).rounded(6).bg(t.raised)
          .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim).child(`Draft reply${m.draft.edited ? " · edited" : ""}${f ? ` · for ${f.title}` : ""}`))
          .child(div().mt(4).h(96).child(Textarea.new(box).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
          .child(h_flex().mt(6).gap(8)
            .child(btn(`${id}-copy`, "Copy", false, (cx) => this.copy(box.value(), cx)))
            .when(typed !== m.draft.text, (x) => x.child(btn(`${id}-save`, "Keep my edit", false, (cx) => this.request(a, { kind: "edit", draft: m.id, text: typed }, cx))))));
      }
      out.push(el);
    });
    const waiting = (c?.pending ?? []).length;
    if (waiting) out.push(div().id("always-chat-wait").mt(8).text_size(12).text_color(t.dim).child(c.running ? `Answering…${waiting > 1 ? ` ${waiting - 1} more kept for after` : ""}` : `${waiting} waiting for an answer`));
    // (made in tick when the screen came up)
    const about = this.about ? findings[this.about] : null;
    out.push(h_flex().id("always-chat-about").mt(10).gap(8).items_center()
      .when(Boolean(about), (x) => x.child(div().text_size(11.5).text_color(t.muted).child(`About: ${about.title}`)).child(link("always-chat-about-x", "×", (cx) => { this.about = null; cx.notify(); }))));
    if (this.chatIn) {
      const typed = String(this.chatIn.value() ?? "").trim();
      out.push(h_flex().id("always-chat-row").mt(6).gap(8).items_center()
        .child(h_flex().id("always-chat-box").flex_1().min_w(0).h(34).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
          .child(Input.new(this.chatIn).w_full().text_size(13).text_color(t.foreground)))
        .child(btn("always-chat-send", "Send", true, (cx) => this.sendChat(cx), { off: !typed, why: "Type a question first" })));
    }
    return out;
  }
  sendChat(cx) {
    const o = this.open();
    const a = shared(STORE_KEY)?.ws?.[o?.ws]?.agents?.find((x) => x.id === o?.agent);
    const text = String(this.chatIn?.value() ?? "").trim();
    if (!a || !text) return;
    this.request(a, { kind: this.about ? "discuss" : "ask", text, finding: this.about ?? undefined }, cx);
    this.chatIn.set_value("");
    cx.notify();
  }

  // Another page of the recap, read from the agent's own file (not shared state) with the same since.
  awayTurn(a, page, cx) {
    const since = this.away?.since ?? null, key = this.awayFor;
    cx.spawn(async (cx) => {
      const text = await readTextFile(statePath(home(), a, { demo: Boolean(a.demoOn) })).catch(() => null);
      if (this.awayFor !== key) return;
      const r = text == null ? null : awayRecap(a, parseState(text), since, { page });
      if (r) { this.away = { ...r, since }; this.awayPage = r.page; cx.notify(); }
    });
  }
  awaySection(t, a, { btn, link }) {
    const r = this.away;
    if (!r) return [];
    const out = [div().id("always-away").text_size(14).font_semibold().child("While you were away"),
      div().mt(4).mb(6).text_size(12).text_color(t.muted).child(`${r.since ? `Since ${when(r.since)}` : "Since you last looked"} · ${r.counts.open} open · ${r.counts.changed} other ${r.counts.changed === 1 ? "change" : "changes"} · ${r.counts.resolved} resolved${r.counts.gaps ? ` · ${r.counts.gaps} not covered` : ""}`)];
    for (const g of r.gaps ?? []) out.push(div().id(`always-away-gap-${g.id}`).mt(2).text_size(12.2).text_color(t.blocked).child(`Not covered: ${g.title}${g.lastOk ? ` since ${when(g.lastOk)}` : ""}. Nothing is known about it for that time.`));
    const words = { open: "Open", changed: "Changed", resolved: "Resolved" };
    r.rows.forEach((x, i) => out.push(h_flex().id(`always-away-${i}`).mt(3).gap(8).items_center().text_size(12.2)
      .child(div().w(70).flex_none().text_size(11).text_color(x.group === "open" ? t.blocked : t.dim).child(words[x.group]))
      .child(div().flex_1().min_w(0).truncate().tooltip(x.reason ?? "").child(x.title))));
    if (r.pages > 1) out.push(h_flex().id("always-away-pages").mt(8).gap(10).items_center()
      .child(div().text_size(11.5).text_color(t.dim).child(`${r.page * 20 + 1}–${Math.min(r.total, r.page * 20 + 20)} of ${r.total}`))
      .when(r.page > 0, (el) => el.child(link("always-away-prev", "Earlier page", (cx) => this.awayTurn(a, r.page - 1, cx))))
      .when(r.page < r.pages - 1, (el) => el.child(link("always-away-next", "Next 20", (cx) => this.awayTurn(a, r.page + 1, cx)))));
    return out;
  }

  // A text box for a form, kept by key while the form is open.
  box(key) { return this.boxes?.[key] ?? null; }
  // A press that closes the form (Cancel, Close) also forgets one kept for Connect; the screen changing (no cx) doesn't.
  closeForm(cx) { for (const b of Object.values(this.boxes ?? {})) b.release(); this.boxes = {}; this.boxSpec = {}; this.form = null; if (cx) { this.parked = null; cx.notify(); } }
  val(key) { return String(this.boxes?.[key]?.value() ?? "").trim(); }

  // A row of chips (one picked): [{ id, label, on, go, off?, why? }].
  chips(t, items) {
    return h_flex().gap(6).flex_wrap().items_center().children(items.map((x) => h_flex().id(x.id).h(26).px(10).flex_none().items_center().rounded(13).border_1()
      .border_color(x.on ? t.accent : t.input).bg(x.on ? t.selected : t.background)
      .text_size(12).text_color(x.on ? t.foreground : x.off ? t.dim : t.muted)
      .when(Boolean(x.off), (el) => el.opacity(0.55))
      .when(Boolean(x.why), (el) => el.tooltip(x.why))
      .when(!x.off, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { x.go(cx); cx.notify(); }))
      .child(x.label)));
  }

  // What it runs on, picked (Create and Model & account): a provider, or a preset; then its model, effort and account.
  // eng is changed in place ({ preset, provider, model, effort, account }); a different provider starts its knobs over.
  enginePicker(t, ws, eng, idp, { link }) {
    const label = (id, text) => div().id(`${idp}-${id}`).mt(12).mb(6).text_size(11.5).text_color(t.dim).child(text);
    const r = resolved(ws, eng);
    const reset = (cx) => { this.modelIn.set_value(""); this.preview = null; cx?.notify(); };
    const pick = (fields) => (cx) => { Object.assign(eng, { model: null, effort: null, account: null }, fields); reset(cx); };
    const providers = SUPPORTED_PROVIDERS.filter((p) => installed(p) || eng.provider === p);
    // Every preset (wrapped), and the picked one even when the workspace no longer has it, so the choice always shows.
    const all = presetsFor(ws);
    const presets = all.map((p) => ({ p, prog: presetKnobs(p).program }));
    const gone = eng.preset && !all.some((p) => p.name === eng.preset) ? eng.preset : null;
    const out = [label("runs", "Runs on"),
      this.chips(t, providers.map((p) => ({ id: `${idp}-prov-${p}`, label: PROVIDER_NAMES[p], on: !eng.preset && eng.provider === p, go: pick({ preset: null, provider: p }) })))];
    if (presets.length || gone) {
      out.push(div().id(`${idp}-presets-label`).mt(8).mb(6).text_size(11.5).text_color(t.dim).child("Or from a preset"));
      out.push(this.chips(t, presets.map(({ p, prog }) => {
        const ok = SUPPORTED_PROVIDERS.includes(prog);
        return { id: `${idp}-preset-${p.name}`, label: ok ? p.name : `${p.name} · ${prog}`, on: eng.preset === p.name, off: !ok, why: ok ? `${p.name} runs ${PROVIDER_NAMES[prog]}` : `${NO_HEADLESS}: ${p.name} runs ${prog}`, go: pick({ preset: p.name, provider: null }) };
      }).concat(gone ? [{ id: `${idp}-preset-gone`, label: `${gone} · not found`, on: true, off: true, why: `${gone} isn't one of this workspace's presets any more: pick another, or a provider` }] : [])));
      if (presets.some((x) => !SUPPORTED_PROVIDERS.includes(x.prog))) out.push(div().id(`${idp}-presets-why`).mt(4).text_size(11.5).text_color(t.dim).child(`${NO_HEADLESS}; the others are dimmed.`));
    }
    const prov = r.provider, k = KNOBS[prov] ?? null;
    if (prov === "codex") out.push(div().id(`${idp}-codex`).mt(6).text_size(11.5).text_color(t.muted).child(CODEX_NOTE));
    if (k) {
      const models = [...new Set([...k.models, ...(prov === "codex" ? this.codexModels : []), ...(this.listed[prov] ?? []), ...(r.own.model ? [r.own.model] : []), ...(eng.model ? [eng.model] : [])])];
      const { shown, more } = shownModels(models, this.modelIn.value(), eng.model || r.own.model, SHORT_LIST);
      const def = r.own.model ? `Default (${r.own.model})` : prov === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : "Default";
      out.push(label("model", eng.preset && r.own.model ? `Model: Default is what ${eng.preset} sets` : "Model"));
      out.push(h_flex().gap(6).flex_wrap().items_center()
        .child(this.chips(t, [{ id: `${idp}-model-default`, label: def, on: !eng.model, go: () => { eng.model = null; this.preview = null; } },
          ...shown.map((m) => ({ id: `${idp}-model-${m}`, label: m, on: eng.model === m, go: () => { eng.model = m; this.modelIn.set_value(""); this.preview = null; } }))]))
        .child(div().w(200).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1().border_color(t.input).bg(t.background).text_size(11.5).text_color(t.foreground))));
      if (more > 0) out.push(div().id(`${idp}-model-more`).mt(4).text_size(11.5).text_color(t.dim).child(String(this.modelIn.value() ?? "").trim() ? `${more} more like that: type more of the name.` : `${PROVIDER_NAMES[prov]} lists ${models.length} models: type part of a name to find one.`));
      if (prov === "claude") out.push(div().id(`${idp}-model-tip`).mt(4).text_size(11.5).text_color(t.dim).child("haiku or sonnet keeps scheduled checks fast and light on quota."));
      if (k.effort) {
        out.push(label("effort", "Effort"));
        out.push(this.chips(t, [{ id: `${idp}-effort-default`, label: r.own.effort ? `Default (${r.own.effort})` : "Default", on: !eng.effort, go: () => { eng.effort = null; } },
          ...k.effort.levels.map((l) => ({ id: `${idp}-effort-${l}`, label: l, on: eng.effort === l, go: () => { eng.effort = l; } }))]));
      }
    }
    // The account: Settings > Accounts' sign-ins for Claude and Codex (Pi signs in on its own).
    if (ACCOUNT_PROVIDERS.includes(prov)) {
      const listed = this.accounts?.[prov] ?? null;
      const choices = accountChoices(listed, prov, eng.account, { inherited: r.own.account ?? "" });
      const chosen = choices.find((x) => x.on) ?? choices[0];
      const trouble = choices.some((x) => x.on && (x.missing || x.signedOut));
      if (showAccounts(listed, eng.account) || r.own.account) {
        out.push(label("account", eng.preset && r.own.account ? `Account: Default is what ${eng.preset} sets` : "Account"));
        out.push(this.chips(t, choices.map((x) => ({ id: `${idp}-acct-${x.id || "default"}`, label: x.signedOut ? `${x.label} · signed out` : x.missing ? `${x.label} · missing` : x.label, on: x.on, go: () => { eng.account = x.id || null; } }))));
      } else out.push(div().id(`${idp}-acct-one`).mt(10).text_size(11.5).text_color(t.dim).child(`Account: ${chosen?.label ?? "Default"}${listed ? "" : " (the one it's signed in with)"}`));
      if (trouble) out.push(h_flex().id(`${idp}-acct-trouble`).mt(6).gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.blocked).child("That account is signed out or gone: nothing runs on it, and never on another."))
        .child(link(`${idp}-acct-open`, "Open Accounts", () => run(ACCOUNTS, {}))));
    } else if (prov === "pi") out.push(div().id(`${idp}-acct-pi`).mt(10).text_size(11.5).text_color(t.dim).child("Account: Pi's own sign-in (Settings > Accounts doesn't keep Pi's)."));
    return out;
  }
  // One line for what an engine runs on: "Claude · sonnet · high effort · Default account".
  engineLine(ws, eng) {
    const r = resolved(ws, eng);
    const listed = this.accounts?.[r.provider] ?? null;
    const acct = ACCOUNT_PROVIDERS.includes(r.provider) ? (accountChoices(listed, r.provider, eng.account, { inherited: r.own.account ?? "" }).find((x) => x.on)?.label ?? "Default account") : "its own sign-in";
    return [`${PROVIDER_NAMES[r.provider] ?? r.provider}${eng.preset ? ` (${eng.preset})` : ""}`, r.model ?? "its default model", r.effort ? `${r.effort} effort` : null, acct === "Default" ? "Default account" : acct].filter(Boolean).join(" · ");
  }

  // Sources, the watch, what it runs on, notices, the mode and the agent itself. One next step is the solid button: a
  // source to add, then to approve, then Go live.
  controls(t, a, { btn, link, busy }) {
    const out = [];
    const sec = (id, title) => div().id(id).mt(4).mb(6).text_size(14).font_semibold().child(title);
    const line = (id, text, tone = "muted") => div().id(id).mt(3).text_size(12.2).text_color(t[tone] ?? t.muted).child(text);
    const field = (key, label, _value, _placeholder, rows = 0, extra = null) => !this.box(key) ? div() : v_flex().id(`always-f-${key}`).mt(8)
      .child(div().mb(4).text_size(11.5).text_color(t.dim).child(label))
      .child(rows ? div().h(20 * rows + 16).child(Textarea.new(this.box(key)).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        : h_flex().gap(8).items_center().child(h_flex().flex_1().min_w(0).h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground))).when(Boolean(extra), (el) => el.child(extra)));
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, ...fields }, what, cx);
    const sources = a.sources ?? [];
    const unapproved = sources.find((s) => !s.view.approved);
    const watch = (a.watches ?? [])[0] ?? null;
    const ws0 = (a.watchStates ?? [])[0] ?? null;
    const f = this.form;
    const cur = { preset: a.preset ?? null, provider: a.provider ?? null, model: a.model ?? null, effort: a.effort ?? null, account: a.account ?? null };

    const setup = a.mode !== "trial" && a.mode !== "live";
    // Sources (in Setup, step 1 of 2: then Start trial, right below; the rest is optional and comes after)
    out.push(sec("always-sources", setup ? "Step 1 · Add and approve a source" : "Sources"));
    if (!sources.length) out.push(line("always-no-source", "None yet. A source is read-only and runs only after you approve exactly what it runs: pick Slack conversations, GitHub repositories, Google calendars or Gmail labels on an account connected here, a markdown task file, or a command of your own."));
    out.push(...this.suggestionCards(t, a, { btn, link, busy }));
    sources.forEach((s, i) => {
      const id = `always-src-${i}`;
      // A failure while nothing is read (paused, or no active watch on it) isn't a warning: said in muted.
      const idleErr = Boolean(s.lastError) && s.gap === false;
      const state = !s.view.approved ? "Needs your approval" : s.checking ? "Checking…" : s.lastError ? (idleErr ? "Last read failed" : "Warning") : s.waiting ? "Waiting" : s.lastOk ? `Last good check ${when(s.lastOk)}` : "Not checked yet";
      out.push(v_flex().id(id).mt(6).pl(10).border_l(2).border_color(!s.view.approved || (s.lastError && s.gap !== false) ? t.blocked : t.border)
        .child(h_flex().gap(8).items_center().child(div().text_size(12.8).font_medium().child(s.title)).child(div().text_size(11.5).text_color(t.dim).child(state)))
        .when(Boolean(s.lastError), (el) => el.child(line(`${id}-err`, `${s.lastError}${s.lastOk ? ` · Last good check ${when(s.lastOk)}` : ""}`, idleErr ? "muted" : "blocked")))
        .when(Boolean(s.lastError) && !s.meta?.connection && (s.errorKind === "access" || signInTrouble(s.lastError)), (el) => el.child(h_flex().mt(4).child(link(`${id}-accounts`, "Open Accounts", () => run(ACCOUNTS, {})))))
        // A connected account's sign-in, access or hold: Connectors is where it's restored.
        .when(Boolean(s.meta?.connection) && (Boolean(s.lastError) || Boolean(s.waiting)), (el) => el.child(h_flex().mt(4).child(link(`${id}-connectors`, "Open Connectors", () => openConnectors(a.ws)))))
        .when(Boolean(s.waiting), (el) => el.child(line(`${id}-wait`, `${s.waiting}${s.lastOk ? ` · Last good check ${when(s.lastOk)}` : ""}`)))
        // What it couldn't read last time (gone, left, no permission): the selection stays as it is, nothing is assumed.
        // A gap in part of a conversation (a thread's replies, one message) says only that: the rest of it was read.
        .children((s.missing ?? []).map((g, gi) => line(`${id}-gap-${gi}`, `Not covered: ${gapName(s, g)} can't be read (${g.why.replace(/_/g, " ")})${g.since ? ` since ${when(g.since)}` : ""}.${g.part ? "" : " Its selection is kept; nothing from it is known meanwhile."}`, "blocked")))
        .when(Boolean(s.view.approved && s.next), (el) => el.child(line(`${id}-next`, `Next check ${when(s.next)}`)))
        .child(h_flex().mt(6).gap(10)
          .child(s.view.approved
            ? link(`${id}-show`, "What it runs", (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); })
            : btn(`${id}-show`, "Review and approve", true, (cx) => { this.closeForm(); this.form = { kind: "approve", source: s.id }; cx.notify(); }))
          .child(link(`${id}-edit`, "Edit", (cx) => { if (PICKS[s.meta?.kind]) this.openKind(a, s.meta.kind, s, cx); else if (s.meta?.kind === "markdown") this.openMarkdownForm(a, s, null, cx); else this.openSourceForm(a, s, cx); cx.notify(); }))
          .child(link(`${id}-remove`, "Remove", (cx) => { this.closeForm(); this.form = { kind: "remove-source", source: s.id }; cx.notify(); }))));
      if (f?.kind === "remove-source" && f.source === s.id) {
        out.push(v_flex().id(`${id}-remove-ask`).mt(6).p(10).rounded(8).bg(t.raised)
          .child(line(`${id}-remove-what`, `Remove ${s.title}? Its approval goes, and it leaves its watch; what it found stays in the report.`))
          .child(h_flex().mt(8).gap(8)
            .child(btn(`${id}-remove-go`, "Remove source", true, (cx) => send({ action: "remove-source", source: s.id }, "source", cx), { off: busy }))
            .child(btn(`${id}-remove-close`, "Cancel", false, (cx) => this.closeForm(cx)))));
      }
      if (f?.kind === "approve" && f.source === s.id) {
        const v = s.view;
        const row = (k, val) => h_flex().mt(4).gap(10).items_start().child(div().w(96).flex_none().text_size(11.5).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).text_size(12).font_family("JetBrains Mono").child(val));
        out.push(v_flex().id(`${id}-approve`).mt(8).p(12).rounded(8).bg(t.raised)
          .child(div().text_size(12.5).font_medium().child(v.approved ? "Approved exactly as below" : "Herdr will run exactly this, read-only, only after you approve it"))
          // A connected account's source: which account (its name and verified identity) and when it reads, first.
          .when(Boolean(s.meta?.connection), (el) => {
            const w = (a.watches ?? []).find((x) => (x.sources ?? []).includes(s.id)) ?? null;
            return el.child(row("Account", s.meta.kind === "github" ? `GitHub · ${s.meta.connectionName ?? s.meta.connection} — @${s.meta.meName ?? s.meta.me} (id ${s.meta.me})`
              : s.meta.kind === "googlecalendar" ? `Google Calendar · ${s.meta.connectionName ?? s.meta.connection} — ${s.meta.me}`
              : s.meta.kind === "gmail" ? `Gmail · ${s.meta.connectionName ?? s.meta.connection} — ${s.meta.me}`
              : `Slack · ${s.meta.connectionName ?? s.meta.connection} — ${s.meta.teamName ?? s.meta.team} · ${s.meta.meName ?? s.meta.me} (${s.meta.me})`))
              // How it's read (criterion 4): the Claude account, the model and the only tools the read run may call.
              .when(Boolean(s.meta.via), (e2) => e2.child(row("Read by", s.meta.via.kind === "gh"
                ? `${viaLabel(s.meta.via)} · GET calls through gh, no model, gh's active account unchanged · only: ${toolWords(s.meta.kind, "watch")} · nothing that writes`
                : `${viaLabel(s.meta.via, shared(CONNECTORS_KEY)?.accounts)} · 1 read run on Haiku a check, more when there's a lot new${s.meta.kind === "gmail" ? " or mail to open" : s.meta.kind === "googlecalendar" ? " or a followed meeting left the dates" : ""} · allowed only: ${toolWords(s.meta.kind, "watch")} · nothing that writes`)))
              .when(s.meta.kind === "slack", (e2) => e2.child(row("Replies", `Followed in the newest ${SLACK_THREADS} threads across these conversations; a thread dropped from that list shows as not covered`)))
              .child(row("Schedule", w ? `${w.hours?.days === "every" ? "Every day" : "Weekdays"} ${w.hours?.from}–${w.hours?.to}, every ${w.cadence} minutes, while its trial or live run is on` : "Not in a watch yet: nothing is read"))
              .when(Boolean(w), (e2) => e2.child(h_flex().mt(4).gap(10).items_start().child(div().w(96).flex_none().text_size(11.5).text_color(t.dim).child("Estimate"))
                .child(div().flex_1().min_w(0).child(estimateView(t, `${id}-est`, usageEstimate({ hours: w.hours, cadence: w.cadence, sources: [s], dailyTurns: a.dailyTurns, othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) }))))));
          })
          .child(row("Command", v.command)).child(row("Folder", v.folder)).child(row("Scope", v.scope)).child(row("Script", v.script))
          .child(row("Secrets", v.secrets.length ? v.secrets.join(", ") : "None")).child(row("Links to", [...v.origins, ...v.folders.map((x) => `${x}/…`)].join(", ") || "Nothing: its items can't link"))
          .child(row("Page", `${v.limit} items, 64 KiB at most; stopped after ${s.meta?.connection ? "200 seconds" : "one minute"}`))
          .child(div().mt(8).text_size(11.5).text_color(t.dim).child("A change to the command, folder, scope, script or secrets needs a fresh approval. A secret renamed in Secrets is followed."))
          .child(h_flex().mt(10).gap(8)
            .when(!v.approved, (el) => el.child(btn(`${id}-approve-go`, "Approve exactly this", true, (cx) => { send({ action: "approve", source: s.id, identity: this.identityOf(s) }, "approve", cx); }, { off: busy })))
            .child(btn(`${id}-approve-close`, "Close", false, (cx) => this.closeForm(cx)))));
      }
      if (f?.kind === "source" && f.edit === s.id) out.push(this.sourceForm(t, a, { btn, link, busy, field, send }));
      if (f?.kind === "slack" && f.edit === s.id) out.push(this.slackForm(t, a, { btn, link, busy, field, send }));
      if (f?.kind === "github" && f.edit === s.id) out.push(this.githubForm(t, a, { btn, link, busy, field, send }));
      if (f?.kind === "googlecalendar" && f.edit === s.id) out.push(this.calendarForm(t, a, { btn, link, busy, field, send }));
      if (f?.kind === "gmail" && f.edit === s.id) out.push(this.gmailForm(t, a, { btn, link, busy, field, send }));
      if (f?.kind === "markdown" && f.edit === s.id) out.push(this.markdownForm(t, a, { btn, link, busy, field, send }));
    });
    if (f?.kind === "source" && !f.edit) out.push(this.sourceForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "slack" && !f.edit) out.push(this.slackForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "github" && !f.edit) out.push(this.githubForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "googlecalendar" && !f.edit) out.push(this.calendarForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "gmail" && !f.edit) out.push(this.gmailForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "markdown" && !f.edit) out.push(this.markdownForm(t, a, { btn, link, busy, field, send }));
    else if (f?.kind === "build") out.push(this.buildForm(t, a, { btn, link, busy, field, send }));
    else if (!["source", "slack", "github", "googlecalendar", "gmail", "markdown"].includes(f?.kind)) {
      // The kinds of source, one press each: Slack first while there's none and no suggestion card (whose own button
      // is the one filled then).
      const slackFirst = !sources.length && !(a.suggestedSources ?? []).length;
      out.push(h_flex().id("always-add-kinds").mt(10).gap(8).flex_wrap().items_center()
        .child(btn("always-add-slack", "+ Slack", slackFirst, (cx) => { this.openSlackForm(a, null, null, cx); cx.notify(); }, { tip: "Selected channels and DMs, read-only, on a connected account or with a token from Secrets" }))
        // The connected services, each read through gh or a Claude account's connector.
        .when(Boolean(connService("github")?.ready), (el) => el.child(btn("always-add-github", "+ GitHub", false, (cx) => { this.openKind(a, "github", null, cx); cx.notify(); }, { tip: "Pull requests waiting for your review in repositories you pick, read-only, on a connected GitHub account" })))
        .when(Boolean(connService("googlecalendar")?.ready), (el) => el.child(btn("always-add-calendar", "+ Google Calendar", false, (cx) => { this.openKind(a, "googlecalendar", null, cx); cx.notify(); }, { tip: "Meetings added, moved or cancelled on calendars you pick, within a date range, read-only, on a connected Google account" })))
        .when(Boolean(connService("gmail")?.ready), (el) => el.child(btn("always-add-gmail", "+ Gmail", false, (cx) => { this.openKind(a, "gmail", null, cx); cx.notify(); }, { tip: "Messages that arrive under labels you pick, read-only, on a connected Gmail account: never an attachment, nothing marked read" })))
        .child(btn("always-add-markdown", "+ Markdown file", false, (cx) => { this.openMarkdownForm(a, null, null, cx); this.pickMarkdown(cx); cx.notify(); }, { tip: "A markdown task or notes file: its - [ ] and - [x] items" }))
        .child(btn("always-add-open", "+ Custom command", false, (cx) => { this.openSourceForm(a, null, cx); cx.notify(); }, { tip: "A read-only script of your own that prints a version 1 page" }))
        .child(link("always-add-build", "Build with an agent", (cx) => { this.openForm({ kind: "build" }, { bidea: ["", "What do you want to watch? (e.g. Linear issues, GitHub PRs)"] }); cx.notify(); })));
    }

    const modePart = (out) => {
      // Trial and Live
      out.push(div().h(14));
      out.push(sec("always-mode", a.mode === "live" ? "Live" : a.mode === "trial" ? "Trial" : "Step 2 · Start trial"));
      const who = this.engineLine(a.ws, cur);
      const approvedN = sources.filter((s) => s.view.approved).length;
      const needsEnd = (a.watches ?? []).some((w) => !w.until && /\buntil\b/i.test(String(w.instruction ?? "")) && !resolveUntil(w.instruction));
      const startWhy = !approvedN ? "Approve a source first" : needsEnd ? "Say until when first (Edit the watch)" : null;
      out.push(line("always-mode-text", a.mode === "live"
        ? "Alerts go to Needs you and the bell. Back to Trial keeps every report."
        : a.mode === "trial"
          ? "Checks run and the report shows what would alert, go to the recap or stay quiet. Nothing reaches Needs you or a notice. Going live keeps this report and replays none of it."
          : `Nothing is checked yet. Start trial checks ${approvedN ? `${approvedN} approved source${approvedN === 1 ? "" : "s"}` : "its approved sources"} on schedule, reviewed by ${who}; what it finds stays in its report.`));
      // Before it starts (and while it runs): scheduled checks, provider calls, model turns and the shared project.
      if (watch && sources.length) {
        const inWatch = sources.filter((s) => (watch.sources ?? []).includes(s.id));
        out.push(div().id("always-est-head").mt(8).text_size(11.5).text_color(t.dim).child("Estimated usage"));
        out.push(estimateView(t, "always-est", usageEstimate({ hours: watch.hours, cadence: watch.cadence, sources: inWatch.length ? inWatch : sources, dailyTurns: a.dailyTurns, othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) })));
      }
      out.push(h_flex().mt(10).gap(8)
        .child(a.mode === "live"
          ? btn("always-trial", "Back to Trial", false, (cx) => send({ action: "mode", mode: "trial" }, "mode", cx), { off: busy })
          : setup
            ? btn("always-start", "Start trial", !startWhy, (cx) => send({ action: "mode", mode: "trial" }, "mode", cx), { off: busy || Boolean(startWhy), why: startWhy })
            : btn("always-live", "Go live", !unapproved, (cx) => send({ action: "mode", mode: "live" }, "mode", cx), { off: busy || !approvedN, why: "Approve a source first" })));
    };
    const watchPart = (out) => {
      // The watch
      if (watch) {
        out.push(div().h(14));
        out.push(sec("always-watch", "Watch"));
        const stateWords = { active: "Active", paused: "Paused", stopped: "Stopped", expired: "Expired: it starts nothing more" }[ws0?.state] ?? "Active";
        out.push(line("always-watch-text", watch.instruction, "foreground"));
        out.push(line("always-watch-when", `${stateWords} · ${watch.hours?.days === "weekdays" ? "Weekdays" : "Every day"} ${watch.hours?.from}–${watch.hours?.to}, every ${watch.cadence} minutes · Ends ${watch.until ? dayAt(watch.until) : "when you stop it"} · Alerts ${ws0?.dueWithin ?? 120} minutes before a promise is due`));
        if (f?.kind === "watch") {
          const until = this.val("winstr") ? resolveUntil(this.val("winstr")) : null;
          const gaps = watchGaps({ instruction: this.val("winstr"), sources: (watch.sources ?? []).filter((x) => x !== SAMPLE.id).length ? watch.sources : sources.map((s) => s.id), until });
          const rulePreview = this.rulePreview;
          out.push(v_flex().id("always-watch-edit").mt(8).p(12).rounded(8).bg(t.raised)
            .child(field("winstr", "Watch instructions", watch.instruction, "", 3))
            .child(line("always-watch-ends", until ? `Ends ${dayAt(until)} (${until.slice(19)})` : gaps.includes("cutoff") ? "Until when? Say a day and time, such as “until Friday at 17:00”." : `Ends ${watch.until ? dayAt(watch.until) : "when you stop it"}`, gaps.includes("cutoff") ? "blocked" : "muted"))
            .when(gaps.includes("source"), (el) => el.child(line("always-watch-nosource", "Which source? Add one above first.", "blocked")))
            .child(h_flex().gap(12).child(div().w(140).child(field("whfrom", "Active from (HH:MM)", "", ""))).child(div().w(140).child(field("whto", "Active until (HH:MM)", "", ""))))
            .child(div().mt(10).mb(6).text_size(11.5).text_color(t.dim).child("Days"))
            .child(this.chips(t, [{ id: "always-days-weekdays", label: "Weekdays", on: f.days !== "every", go: () => { f.days = "weekdays"; } }, { id: "always-days-every", label: "Every day", on: f.days === "every", go: () => { f.days = "every"; } }]))
            .child(line("always-watch-tz", `Hours and the end are this Mac's local time${tzName() ? ` (${tzName()})` : ""}.`))
            .child(field("wcad", "Every how many minutes", String(watch.cadence), "30"))
            .child(field("wdue", "Alert how many minutes before a promise is due", String(ws0?.dueWithin ?? 120), "120"))
            .child(field("wturns", "Automatic turns a day, at most", String(a.dailyTurns), "20"))
            // The estimate as these boxes say it (hours, days, cadence, turns), before Save.
            .child(div().mt(10).text_size(11.5).text_color(t.dim).child("Estimated usage with these settings"))
            .child(estimateView(t, "always-watch-est", usageEstimate({ hours: { from: /^\d\d:\d\d$/.test(this.val("whfrom")) ? this.val("whfrom") : watch.hours?.from, to: /^\d\d:\d\d$/.test(this.val("whto")) ? this.val("whto") : watch.hours?.to, days: f.days === "every" ? "every" : "weekdays" },
              cadence: Math.max(5, Math.min(240, Number(this.val("wcad")) || watch.cadence)), sources: sources.filter((s) => (watch.sources ?? []).includes(s.id)), dailyTurns: Number(this.val("wturns")) || a.dailyTurns,
              othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) })))
            .when(Boolean(rulePreview), (el) => el.child(line("always-watch-pv", rulePreview.alerts.length ? `On the sample: ${rulePreview.alerts.map((x) => `${hhmm(x.at)} ${x.title}`).join(" · ")}` : "On the sample: no alert")))
            .child(h_flex().mt(10).gap(8)
              .child(btn("always-watch-pvgo", "Preview on the sample", false, (cx) => { this.rulePreview = previewSample(a, { ...watch, alert: { dueWithin: Number(this.val("wdue")) || 120 } }, SAMPLE); cx.notify(); }))
              .child(btn("always-watch-save", "Save", true, (cx) => {
                send({ action: "edit-watch", watch: watch.id, instruction: this.val("winstr"), ...(until ? { until } : {}), cadence: Number(this.val("wcad")), dueWithin: Number(this.val("wdue")),
                  hours: { from: this.val("whfrom"), to: this.val("whto"), days: f.days === "every" ? "every" : "weekdays" } }, "form", cx);
                if (Number(this.val("wturns")) !== a.dailyTurns) this.queued = { action: "limit", ws: a.ws, agent: a.id, dailyTurns: Number(this.val("wturns")) };
              }, { off: busy || gaps.includes("cutoff"), why: "Say until when first" }))
              .child(btn("always-watch-close", "Cancel", false, (cx) => this.closeForm(cx)))));
        } else {
          out.push(h_flex().mt(10).gap(8)
            .child(btn("always-watch-editgo", "Edit", false, (cx) => { this.rulePreview = null; this.openForm({ kind: "watch", days: watch.hours?.days === "every" ? "every" : "weekdays" }, { winstr: [watch.instruction, "", 3], whfrom: [watch.hours?.from ?? "09:00", "09:00"], whto: [watch.hours?.to ?? "18:00", "18:00"], wcad: [String(watch.cadence), "10"], wdue: [String(ws0?.dueWithin ?? 120), "120"], wturns: [String(a.dailyTurns), "20"] }); cx.notify(); }))
            .child(ws0?.state === "paused"
              ? btn("always-watch-resume", "Resume", false, (cx) => send({ action: "watch", watch: watch.id, state: "active" }, "watch", cx), { off: busy })
              : btn("always-watch-pause", "Pause", false, (cx) => send({ action: "watch", watch: watch.id, state: "paused" }, "watch", cx), { off: busy || ws0?.state !== "active" }))
            .child(btn("always-watch-stop", "Stop", false, (cx) => send({ action: "watch", watch: watch.id, state: "stopped" }, "watch", cx), { off: busy || ws0?.state === "stopped", why: "Stopped: its reports stay" })));
        }
      }
    };
    const modelPart = (out) => {
      // Model & account: what the reviews and answers run on (never another account in its place).
      out.push(div().h(14));
      out.push(sec("always-account", "Model & account"));
      const curR = resolved(a.ws, cur);
      out.push(line("always-account-text", `${this.engineLine(a.ws, cur)} reviews the evidence and answers you. If that account is missing or signed out, nothing runs on another.`));
      if (!SUPPORTED_PROVIDERS.includes(curR.provider)) out.push(line("always-account-unsupported", `${a.preset} runs ${curR.provider}. ${NO_HEADLESS}: pick one of them to review and answer.`, "blocked"));
      if (f?.kind === "engine") {
        out.push(v_flex().id("always-account-edit").mt(8).p(12).rounded(8).bg(t.raised)
          .children(this.enginePicker(t, a.ws, f.eng, "always-eng", { link }))
          .child(line("always-account-summary", this.engineLine(a.ws, f.eng), "foreground"))
          .child(h_flex().mt(10).gap(8)
            .child(btn("always-account-save", "Save", true, (cx) => send({ action: "engine", ...f.eng }, "form", cx), { off: busy }))
            .child(btn("always-account-close", "Cancel", false, (cx) => this.closeForm(cx)))));
      } else {
        out.push(h_flex().mt(8).child(link("always-account-change", "Change model or account", (cx) => { this.closeForm(); this.modelIn.set_value(""); this.form = { kind: "engine", eng: { ...cur } }; cx.notify(); })));
      }
    };
    const noticesPart = (out) => {
      // Notices and summaries
      out.push(div().h(14));
      out.push(sec("always-notices", "Notices"));
      const al = a.alerts ?? { desktop: true, preview: false }, sm = a.summaries ?? {};
      out.push(line("always-notices-text", `${al.desktop ? "A desktop notice for each change, during its hours" : "No desktop notices: the report and Needs you still show everything"} · ${al.preview ? "Its preview shows the item's title" : "Its preview hides message text"} · Summaries: ${[sm.morning ? `morning ${sm.morning}` : null, sm.evening ? `evening ${sm.evening}` : null].filter(Boolean).join(", ") || "none"}`));
      // A summary its watch's hours don't hold any more never comes: said, with what to change.
      for (const x of a.stranded ?? []) out.push(line(`always-stranded-${x.kind}`, `The ${x.kind} summary at ${x.time} is outside the watch's hours, so it never comes: change it in Summaries, or the watch's hours.`, "working"));
      if (f?.kind === "summaries") {
        out.push(v_flex().id("always-summaries-edit").mt(8).p(12).rounded(8).bg(t.raised)
          .child(field("smorning", "Morning summary at (HH:MM, empty for none)", "", ""))
          .child(field("sevening", "Evening summary at (HH:MM, empty for none)", "", ""))
          .child(h_flex().mt(10).gap(8)
            .child(btn("always-summaries-save", "Save", true, (cx) => send({ action: "summaries", morning: this.val("smorning"), evening: this.val("sevening") }, "form", cx), { off: busy }))
            .child(btn("always-summaries-close", "Cancel", false, (cx) => this.closeForm(cx)))));
      } else {
        out.push(h_flex().mt(8).gap(14)
          .child(link("always-desktop", al.desktop ? "Turn desktop notices off" : "Turn desktop notices on", (cx) => send({ action: "alerts", desktop: !al.desktop, preview: al.preview }, "alerts", cx)))
          .child(link("always-preview", al.preview ? "Hide titles in previews" : "Show titles in previews", (cx) => send({ action: "alerts", desktop: al.desktop, preview: !al.preview }, "alerts", cx)))
          .child(link("always-summaries", "Summaries…", (cx) => { this.openForm({ kind: "summaries" }, { smorning: [sm.morning ?? "", "09:00"], sevening: [sm.evening ?? "", "17:30"] }); cx.notify(); })));
      }
    };
    const samplePart = (out) => {
      // The bundled sample, while it's in setup: a demo replayed into its own report, never its live progress.
      if (a.mode !== "trial" && a.mode !== "live") {
        const started = a.demo && a.demo.step != null && a.demo.step >= 0;
        out.push(div().h(14));
        out.push(v_flex().id("always-sample").p(12).rounded(8).bg(t.raised)
          .child(div().text_size(12.8).font_medium().child("Try it with the bundled sample"))
          .child(line("always-sample-text", started ? `Its demo is at ${hhmm(a.demo.at)}: its report and Advance are in Activity.` : "Replays a fictional thread at 09:00, 09:10, 10:00 and 10:30, one check at a time, into a report of its own. Nothing is read from your accounts and nothing is sent."))
          .child(h_flex().mt(10).gap(8)
            .child(started
              ? btn("always-sample-open", "Open the demo", false, (cx) => { this.tab = "activity"; cx.notify(); })
              : btn("always-sample-start", "Try sample demo", false, (cx) => { this.tab = "activity"; this.send({ action: "demo", ws: a.ws, agent: a.id, step: "start" }, "demo", cx); }, { off: busy }))));
      }
    };
    const agentPart = (out) => {
      // The agent
      out.push(div().h(14));
      if (f?.kind === "remove") {
        const files = f.files ?? null;
        out.push(v_flex().id("always-remove").p(12).rounded(8).bg(t.raised)
          .child(div().text_size(12.5).font_medium().child(`Remove ${a.name}?`))
          .child(line("always-remove-what", files == null ? "Reading what it would delete…" : files.length ? `It deletes its local history: ${files.length} file${files.length === 1 ? "" : "s"} (${files.slice(0, 6).join(", ")}${files.length > 6 ? ", …" : ""}). Its name can be used again; nothing of this one comes back.` : "It has no local history yet. Its name can be used again."))
          .child(h_flex().mt(10).gap(8)
            .child(btn("always-remove-go", "Remove agent", true, (cx) => send({ action: "remove", files }, "remove", cx), { off: busy || files == null }))
            .child(btn("always-remove-close", "Cancel", false, (cx) => this.closeForm(cx)))));
      } else {
        out.push(h_flex().gap(14)
          .child(link("always-remove-open", "Remove agent…", (cx) => { this.closeForm(); this.form = { kind: "remove", files: null }; send({ action: "removal" }, "removal", cx); cx.notify(); })));
      }
    };
    if (setup) {
      // Setup, top to bottom: 1 a source, approved; 2 Start trial. Then what's optional, then the sample.
      modePart(out);
      out.push(div().id("always-optional").mt(22).mb(2).text_size(11.5).text_color(t.dim).child("Optional: the watch, the model and notices (sensible defaults are set)"));
      watchPart(out); modelPart(out); noticesPart(out); samplePart(out); agentPart(out);
    } else { watchPart(out); modelPart(out); noticesPart(out); modePart(out); agentPart(out); }
    return out;
  }

  // Draft setup's suggested sources: one card each, its setup one press away, or dismissed (×).
  suggestionCards(t, a, { btn, link, busy }) {
    return (a.suggestedSources ?? []).map((x, i) => {
      const id = `always-sug-${i}`;
      const go = PICKS[x.kind] && connService(x.kind)?.ready !== false ? [{ slack: "Set up Slack", github: "Set up GitHub", googlecalendar: "Set up Google Calendar", gmail: "Set up Gmail" }[x.kind], (cx) => { this.openKind(a, x.kind, null, cx, x.id); cx.notify(); }]
        : x.kind === "markdown" ? ["Pick file…", (cx) => { this.openMarkdownForm(a, null, x.id, cx); this.pickMarkdown(cx); cx.notify(); }]
          : ["Build with an agent", (cx) => { this.openForm({ kind: "build", suggestion: x.id }, { bidea: [`${x.title}${x.hint ? `: ${x.hint}` : ""}`.slice(0, 300), "What do you want to watch? (e.g. Linear issues, GitHub PRs)"] }); cx.notify(); }];
      return h_flex().id(id).mt(8).p(10).gap(10).items_center().rounded(8).border_1().border_color(t.border)
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12.5).font_medium().child(`Suggested: ${x.title} (${KIND_NAMES[x.kind] ?? x.kind})`))
          .when(Boolean(x.hint), (el) => el.child(div().mt(2).text_size(11.5).text_color(t.muted).child(x.hint))))
        .child(btn(`${id}-go`, go[0], i === 0, go[1], { off: busy }))
        .child(link(`${id}-x`, "×", (cx) => this.send({ action: "dismiss-suggestion", ws: a.ws, agent: a.id, suggestion: x.id }, "dismiss", cx)));
    });
  }

  // The form of a connected service's source: new (src null, maybe answering a suggestion) or a source's Edit.
  openKind(a, kind, src, cx, suggestion = null) {
    if (kind === "slack") this.openSlackForm(a, src, suggestion, cx);
    else if (kind === "github") this.openGithubForm(a, src, suggestion);
    else if (kind === "googlecalendar") this.openCalendarForm(a, src, suggestion);
    else if (kind === "gmail") this.openGmailForm(a, src, suggestion);
  }
  // A connected-account form's step 1: this workspace's accounts of the service, none picked for the person, and how
  // the pick stands (needs attention, no longer here). Add opens adding that service's account in Connectors; this form
  // stays as it is (and comes back if the screen is left meanwhile), and says which account is new, still unpicked.
  accountPart(t, a, f, idp, { btn, link, note }) {
    const name = KIND_NAMES[f.kind];
    const cs = shared(CONNECTORS_KEY);
    const st = accountStep(cs?.ws?.[a.ws], f.kind, f.connection);
    const fresh = newAccounts(st.conns, f.connectFrom).filter((c) => c.id !== f.connection);
    // No account here: the one step between this workspace and one (criterion 15), each opening its own place. The
    // form is kept for this agent meanwhile and comes back as it is, the new account named, not picked.
    const way = st.state === "none" ? addWay(cs?.accounts ?? null, f.kind) : null;
    const looking = Boolean(cs?.checking);
    const wayBtn = !way ? null
      : way.fix === "add" ? btn(`${idp}-connect`, way.button, true, () => this.connectHere(a, f.kind, st.conns))
        : way.fix === "accounts" ? btn(`${idp}-fix`, way.button, true, () => { this.park(a, st.conns); run(ACCOUNTS, {}); })
          : way.fix === "claude-connectors" ? btn(`${idp}-fix`, way.button, true, (cx) => { this.park(a, st.conns); cx.open_url(CLAUDE_CONNECTORS_URL); })
            : way.fix === "gh-login" ? btn(`${idp}-fix`, this.copied === `${idp}-fix` ? steady("Copied", way.button) : steady(way.button, "Copied"), true, (cx) => this.copy(`${idp}-fix`, GH_LOGIN_COMMAND, cx))
              : way.fix === "check" ? btn(`${idp}-fix`, looking ? steady("Checking…", way.button) : steady(way.button, "Checking…"), true, () => this.lookConnectors(), { off: looking }) : null;
    if (way) {
      return v_flex()
        .child(note(`${idp}-noconn`, way.fix === "add" ? `No ${name} account is added in this workspace yet. ${way.words}` : `No ${name} account can be added yet. ${way.words}${way.fix === "gh-login" ? " This form waits here as it is." : ""}`, way.fix === "add" ? "muted" : "blocked"))
        .child(h_flex().mt(6).gap(10).items_center()
          .when(Boolean(wayBtn), (el) => el.child(wayBtn))
          .when(way.fix !== "add" && way.fix !== "check", (el) => el.child(link(`${idp}-recheck`, looking ? steady("Checking…", "Check again") : steady("Check again", "Checking…"),() => { if (!looking) this.lookConnectors(); })))
          .when(way.fix !== "add", (el) => el.child(link(`${idp}-connectors`, "Open Connectors", () => this.connectHere(a, f.kind, st.conns)))));
    }
    return v_flex()
      .child(v_flex().gap(4).children(st.conns.map((c) => h_flex().id(`${idp}-conn-${c.id}`).h(30).px(8).gap(8).items_center().rounded(6).cursor_pointer().border_1()
        .border_color(f.connection === c.id ? t.accent : t.border).when(f.connection === c.id, (el) => el.bg(t.selected)).hover((st2) => st2.bg(t.selected))
        .on_click((_e, cx) => { pickAccount(f, c.id); cx.notify(); })
        .child(div().w(14).flex_none().text_color(f.connection === c.id ? t.accent : t.dim).child(f.connection === c.id ? "✓" : "○"))
        .child(div().flex_none().text_size(12.5).font_medium().child(`${name} · ${c.name}`))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(identityLabel(c))))))
      .when(fresh.length > 0, (el) => el.child(note(`${idp}-fresh`, `${fresh.map((c) => c.name).join(", ")} ${fresh.length === 1 ? "is" : "are"} added now: pick ${fresh.length === 1 ? "it" : "one"} above to go on.`, "foreground")))
      .when(st.state === "attention", (el) => el.child(note(`${idp}-attention`, `${st.connection?.name} needs attention${st.connection?.why ? `: ${st.connection.why}` : ""}. Check it in Connectors; what you picked here stays.`, "blocked")))
      .when(st.state === "gone", (el) => el.child(note(`${idp}-conn-gone`, "The account this source used isn't in this workspace any more: pick one, or add it again.", "blocked")))
      .child(h_flex().mt(6).gap(10).items_center().child(st.state === "attention"
        ? btn(`${idp}-connect`, `Check ${st.connection?.name ?? "it"} in Connectors`, true, () => this.connectHere(a, null, st.conns))
        : link(`${idp}-connect`, "Add another account", () => this.connectHere(a, f.kind, st.conns))));
  }
  // Leaving a form for a fix elsewhere: the accounts there now are remembered (so the new one can be named) and the
  // form is kept for this agent (its picks, boxes and what was listed) for PARK_MS.
  park(a, conns) {
    const f = this.form;
    if (!f) return;
    f.connectFrom = conns.map((c) => c.id);
    this.parked = { key: `${a.ws}/${a.id}`, at: Date.now(), form: f, boxes: Object.fromEntries(Object.entries(this.boxSpec ?? {}).map(([k, [, ph, rows]]) => [k, [String(this.boxes?.[k]?.value() ?? ""), ph, rows]])) };
  }
  // Add from a form: parked, and Connectors opens on adding that service's account (service null: on the list, to check one).
  connectHere(a, service, conns) {
    this.park(a, conns);
    openConnectors(a.ws, service);
  }
  // Look at this Mac's accounts again (Connectors' Check again: Claude's sign-ins, each connector, gh's logins).
  lookConnectors() {
    const q = shared(CONNECTORS_ASK_KEY);
    setShared(CONNECTORS_ASK_KEY, [...(Array.isArray(q) ? q : []), { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), action: "accounts" }]);
  }
  // A command on the clipboard for the person to run in a terminal; its button says "Copied" for 1.5 s.
  copy(key, text, cx) {
    cx.write_to_clipboard(text);
    this.copied = key;
    cx.notify();
    cx.timer?.after?.(1500, (cx2) => { if (this.copied === key) { this.copied = null; (cx2 ?? cx).notify(); } });
  }

  // Load, or list more of, what the picked account holds: the connectors' browse (names and ids, after checking it's
  // still the verified account), or for a Slack token the built-in reader's --browse (the token bound by
  // herdr-ws-secret, never seen here). An answer for an account no longer picked, or for an older load, is dropped.
  loadBrowse(a, cx, { more = false } = {}) {
    const f = this.form;
    if (!f || !PICKS[f.kind] || (!f.connection && !f.secret) || f.browse?.loading || f.browse?.loadingMore) return;
    if (more && !f.browse?.data?.next) return;
    // A Slack account read through its connector searches (it has no "list everything"): the words in the search box.
    const query = f.kind === "slack" && f.connection && !more ? this.val("slchan") : null;
    if (f.kind === "slack" && f.connection && !more && !String(query ?? "").trim()) return;
    const t = browseTicket(f, { more, query }), secret = t.secret;
    const app = appHome(), name = KIND_NAMES[f.kind];
    cx.notify();
    cx.spawn(async (cx) => {
      const r = t.connection
        ? await exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", `${app}/mods/ws-switcher/connectors/cli.js`, "browse", "--ws", a.ws, "--connection", t.connection, ...(t.query ? ["--query", t.query] : []), ...(t.after ? ["--after", t.after] : [])], { timeout: 240000 }).catch(() => null)
        : await exec(`${app}/mods/ws-switcher/bin/herdr-ws-secret`, ["run", "--workspace", a.ws, "--timeout", "20", "--env", `SLACK_TOKEN=${secret}`, "--",
          "node", `${app}/mods/ws-switcher/always/slack-read.mjs`, "--browse"], { timeout: 30000 }).catch(() => null);
      if (this.form !== f) return;
      let j = null;
      try { j = JSON.parse(String(r?.stdout ?? "").trim() || "null"); } catch { j = null; }
      if (!t.connection && !j?.ok) {
        // A token: herdr-ws-secret's refusal (exit 125), or no Node on Herdr's PATH (it exits 127 without it).
        const refusal = r?.code === 125 ? /herdr-ws-secret: ([a-z_]+):/.exec(String(r?.stderr ?? ""))?.[1] : null;
        const noNode = !j && r && (r.code === 127 || /\bnode\b/i.test(String(r.stderr ?? "")));
        j = { ok: false, outcome: "failed", error: refusal ? SECRET_WHY[refusal] ?? "Secrets couldn't hand the token over" : noNode ? "Node 20 or newer isn't on Herdr's PATH" : j?.error ?? (r ? "Slack couldn't be read with that token" : "Slack took too long to answer: try again") };
      }
      if (!j) j = { ok: false, outcome: r ? "failed" : "unreachable", error: r ? `The account's ${PICKS[f.kind].many} couldn't be listed` : `${name} took too long to answer: try again` };
      if (j && !j.ok && j.outcome === "identity") j = { ...j, outcome: "identity" };
      if (!takeBrowse(f, t, j)) return;
      const d = f.browse?.data;
      if (d && !t.after) {
        if (f.kind === "slack") {
          Object.assign(f, { team: d.team, teamName: d.teamName, origin: d.origin, me: d.me?.id ?? f.me, meName: d.me?.name ?? null });
          if (!this.val("slname")) this.box("slname")?.set_value(`Slack · ${d.teamName}`);
        } else Object.assign(f, { me: d.me?.id ?? null, meName: d.me?.name ?? null });
      }
      cx.notify();
    });
  }
  // A form's step 2: Load, then what the account lists as it stands (pickerView): searched (past the first page: Search
  // further asks the account for the rest), each stop with its own words and way on (no permission, empty, no match).
  // At most LIST_CAP rows a render. on/toggle/label: one row's pick, its press and its words.
  resourcePart(t, a, f, idp, { btn, link, note }, { searchKey, hint, on, toggle, label, side = null, account = "This account" }) {
    const p = PICKS[f.kind];
    const q = searchKey ? this.val(searchKey) : "";
    // A connector's Slack account is searched by name (Slack's connector can't list everything), so its box is there
    // before anything is listed and what's shown is what Slack found for the words searched.
    const searches = f.kind === "slack" && Boolean(f.connection);
    const v = pickerView(f, { query: q, account, searches }), hits = v.hits;
    const b = f.browse ?? {}, d = b.data ?? null, loading = Boolean(b.loading), more = Boolean(b.loadingMore);
    const has = (x) => v.actions.includes(x);
    const gone = unlisted(f);
    const ways = h_flex().mt(6).gap(10).items_center()
      .when(has("connectors"), (el) => el.child(link(`${idp}-connectors`, "Open Connectors", () => openConnectors(a.ws))))
      .when(has("claude-connectors"), (el) => el.child(link(`${idp}-regrant`, "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL))))
      .when(has("gh-refresh"), (el) => el.child(link(`${idp}-regrant`, this.copied === `${idp}-regrant` ? steady("Copied", `Copy ${GH_REFRESH_COMMAND}`) : steady(`Copy ${GH_REFRESH_COMMAND}`, "Copied"),(cx) => this.copy(`${idp}-regrant`, GH_REFRESH_COMMAND, cx))))
      .when(has("clear"), (el) => el.child(link(`${idp}-clear`, "Clear search", (cx) => { this.box(searchKey)?.set_value(""); cx.notify(); })))
      .when(has("further"), (el) => el.child(btn(`${idp}-further`, steady(more ? "Listing more…" : q || searches ? "Search further" : `List more ${p.many}`, `List more ${p.many}`), v.state === "no_match", (cx) => this.loadBrowse(a, cx, { more: true }), { off: more, why: FURTHER_COST[f.kind] })));
    const listedWords = !d ? "" : searches ? `Found for “${d.query}” in ${d.teamName ?? account}: ${v.list.length} ${v.list.length === 1 ? p.one : p.many}${d.next ? " so far (Slack has more: Search further reads the next page, " + FURTHER_COST.slack + ")" : ""}`
      : `Listed for ${d.me?.name ? (f.kind === "github" ? `@${d.me.name}` : d.me.name) : d.teamName ?? account}: ${v.list.length} ${v.list.length === 1 ? p.one : p.many}${d.next ? ` so far (more exist: Search further reads the next page, ${FURTHER_COST[f.kind]})` : d.complete ? " (all of them)" : ""}`;
    const searchBox = searchKey && this.box(searchKey) && (searches || (d && v.list.length > 0)) ? h_flex().id(`${idp}-search`).mt(6).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .child(Input.new(this.box(searchKey)).w_full().text_size(12.5).text_color(t.foreground)) : null;
    return v_flex()
      .when(searches && Boolean(searchBox), (el) => el.child(searchBox))
      .child(h_flex().mt(searches ? 6 : 0).gap(10).items_center()
        .child(btn(`${idp}-load`, searches ? steady(loading ? "Searching…" : "Search", "Search") : steady(loading ? "Loading…" : d || b.error ? "Load again" : p.load, p.load), (!d && !b.error) || Boolean(v.stale), (cx) => this.loadBrowse(a, cx),
          { off: (!f.connection && !f.secret) || loading || more || (searches && !q.trim()), why: searches && f.connection ? "Type part of a channel's or a person's name" : "Pick an account first" }))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(hint)))
      .when(Boolean(v.stale) && !loading, (el) => el.child(note(`${idp}-stale`, `Showing what “${d?.query ?? ""}” found. Press Search to look for “${q.trim()}” (${FURTHER_COST.slack.replace(/^one more/, "one")}).`, "muted")))
      .when(Boolean(v.text) && v.state !== "no_match", (el) => el.child(note(`${idp}-${v.state === "empty" ? "none" : v.state === "error" || v.state === "rate" || v.state === "plan" ? "error" : v.state}`, v.text, v.state === "empty" ? "muted" : "blocked")))
      .when(Boolean(d) && v.list.length > 0, (el) => el.child(note(`${idp}-listed`, `${listedWords}${side ? side(d) : ""}`, "foreground")))
      .when(Boolean(b.moreError), (el) => el.child(note(`${idp}-more-error`, `${b.moreError}: what's listed stays. Try again.`, "blocked")))
      .when(gone.length > 0, (el) => el.child(note(`${idp}-unlisted`, `${account} doesn't list ${gone.join(", ")} now. ${gone.length === 1 ? "It stays" : "They stay"} picked and nothing is read in ${gone.length === 1 ? "its" : "their"} place: the watch shows ${gone.length === 1 ? "it" : "them"} as not covered. Take ${gone.length === 1 ? "it" : "them"} out with × if that's for good.`, "blocked")))
      .when(Boolean(searchBox) && !searches, (el) => el.child(searchBox))
      .when(v.state === "list" || v.state === "no_match", (el) => el.child(v_flex().id(`${idp}-list`).mt(4).flex_none()
        .children(hits.slice(0, LIST_CAP).map((x, i) => h_flex().id(`${idp}-row-${i}`).h(26).px(8).gap(8).items_center().rounded(4).cursor_pointer()
          .when(on(x), (e2) => e2.bg(t.selected)).hover((s2) => s2.bg(t.selected)).text_size(12.2)
          .on_click((_e, cx) => { toggle(x); cx.notify(); })
          .child(div().w(14).flex_none().text_color(on(x) ? t.accent : t.dim).child(on(x) ? "✓" : "○"))
          .child(div().flex_1().min_w(0).truncate().child(label(x)))
          .when(Boolean(x.timeZone) || Boolean(x.system), (e2) => e2.child(div().flex_none().text_size(11).text_color(t.dim).child(x.timeZone ?? (x.system ? "built in" : ""))))))
        .when(hits.length > LIST_CAP, (e2) => e2.child(note(`${idp}-more`, searches ? `${hits.length - LIST_CAP} more — use more words, then Search` : `${hits.length - LIST_CAP} more — type to filter`)))
        .when(v.state === "no_match", (e2) => e2.child(note(`${idp}-nomatch`, v.text, "muted")))))
      .when(v.actions.some((x) => ["connectors", "claude-connectors", "gh-refresh", "clear", "further"].includes(x)), (el) => el.child(ways));
  }
  // The picked resources as chips, each taken out with a press (the first `max`, then how many more).
  pickedChips(t, idp, o, fmt, note, max = 40) {
    const ids = Object.keys(o);
    return h_flex().mt(6).gap(6).flex_wrap().items_center().children(ids.slice(0, max).map((id, i) => h_flex().id(`${idp}-on-${i}`).h(24).px(8).gap(6).flex_none().items_center().rounded(12)
      .border_1().border_color(t.accent).bg(t.selected).text_size(11.8).cursor_pointer().tooltip(`${id}: press to take it out`)
      .on_click((_e, cx) => { delete o[id]; cx.notify(); }).child(fmt(o[id])).child(div().text_color(t.dim).child("×"))))
      .when(ids.length > max, (el) => el.child(note(`${idp}-on-more`, `and ${ids.length - max} more`)));
  }
  // The estimate for what's picked so far, on the agent's first watch (or the defaults).
  pickedEstimate(t, a, idp, meta, title) {
    const w = (a.watches ?? [])[0];
    return estimateView(t, idp, usageEstimate({ hours: w?.hours ?? DEFAULT_HOURS, cadence: w?.cadence ?? DEFAULT_CADENCE, sources: [{ id: "picked", title, meta }], dailyTurns: a.dailyTurns,
      othersMonthly: othersMonthly(shared(STORE_KEY), `${a.ws}/${a.id}`) }));
  }

  // + Slack (src null) or a Slack source's Edit: a connected account or a token from Secrets, then its channels and
  // people picked from what Slack lists (read-only: names and ids, never a message), or typed as ids.
  openSlackForm(a, src, suggestion, cx) {
    const m = src?.meta?.kind === "slack" ? src.meta : null;
    this.openForm({ kind: "slack", edit: src?.id ?? null, suggestion: suggestion ?? null, secret: m?.secret ?? null, connection: m?.connection ?? null, browse: null, gen: 0, team: m?.team ?? null, teamName: m?.teamName ?? null,
      origin: m?.origin ?? null, me: m?.me ?? null, meName: null, chans: { ...(m?.channels ?? {}) }, people: { ...(m?.people ?? {}) },
      everyone: m ? !Object.keys(m.people ?? {}).length : true, lookback: m?.lookbackDays ?? 7, manual: false }, {
      slname: [src?.title ?? "", "Slack · your workspace"], slchan: ["", "Channel or person name, e.g. launch"], slpeople: ["", "Search people"],
      slteam: [m?.team ?? "", "T0123ABCD"], slorigin: [m?.origin ?? "", "https://acme.slack.com"], slchids: ["", "C0123ABCD=general, D0456EFGH=DM: Avery"],
      slpids: ["", "U0123ABCD=Avery, U0456EFGH=Sam"], slme: [m?.me ?? "", "U0789WXYZ"],
    });
    this.lookSecrets(a.ws, cx);
  }
  slackForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const b = f.browse?.data ?? null;
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "slack", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const chanLabel = (c) => (c.kind === "dm" ? c.name : c.kind === "private" ? `🔒 ${c.name}` : `#${c.name}`);
    const fmtCh = (l) => (/^DM\b/.test(l) ? l : `#${String(l).replace(/^#/, "")}`);
    const chans = Object.keys(f.chans).length;
    const v = (k) => this.val(k);
    const pairs = (text, re) => Object.fromEntries(String(text).split(/[,\n]+/).map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf("="); const id = (i < 0 ? x : x.slice(0, i)).trim(); return [id, (i < 0 ? id : x.slice(i + 1)).trim() || id]; }).filter(([id]) => re.test(id)));
    const fields = () => {
      const chs = { ...f.chans, ...(f.manual ? pairs(v("slchids"), /^[CGD][A-Z0-9]{6,}$/) : {}) };
      const ppl = { ...f.people, ...(f.manual ? pairs(v("slpids"), /^[UW][A-Z0-9]{6,}$/) : {}) };
      if (f.connection) return { kind: "slack", id: f.edit ?? undefined, title: v("slname"), connection: f.connection, team: f.team, channels: chs, people: f.everyone ? {} : ppl, lookbackDays: f.lookback };
      return { kind: "slack", id: f.edit ?? undefined, title: v("slname"), secret: f.secret, team: (f.manual && v("slteam")) || f.team, teamName: f.teamName,
        origin: ((f.manual && v("slorigin")) || f.origin || "").replace(/\/+$/, "").toLowerCase(), channels: chs, people: f.everyone ? {} : ppl, me: (f.manual && v("slme")) || f.me || null, lookbackDays: f.lookback };
    };
    // People: listed with the channels (Slack's user list, searched here).
    const pq = v("slpeople").toLowerCase();
    const users = b?.users ?? [];
    const uhits = pq ? users.filter((x) => (x.key ?? `${x.name} ${x.displayName}`.toLowerCase()).includes(pq)) : users;
    const why = !f.secret && !f.connection ? "Pick a connected account or a Slack token first" : f.connection && !f.team ? "Search the account's channels first" : !chans && !(f.manual && v("slchids")) ? "Pick at least one channel: none picked never means all of them"
      : !f.everyone && !Object.keys(fields().people).length ? "Pick at least one person, or choose Everyone" : null;
    return v_flex().id(editing ? "always-slack-edit" : "always-slack").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Slack source (it needs your approval again)" : "Slack source (read-only, approved before it runs)"))
      .child(step("always-sl-account", "1 · Slack account"))
      .child(this.accountPart(t, a, f, "always-sl", { btn, link, note }))
      .child(div().mt(10).mb(4).text_size(11.5).text_color(t.dim).child("Or a Slack token from Secrets"))
      .child(h_flex().gap(6).flex_wrap().items_center()
        .child(this.chips(t, this.secrets.map((n) => ({ id: `always-sl-secret-${n}`, label: n, on: f.secret === n, go: () => { pickAccount(f, null, { secret: n }); } }))))
        .child(link("always-sl-secrets", "Open Secrets", () => openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: a.ws } })))
        .child(link("always-sl-refresh", "Refresh", (cx) => this.lookSecrets(a.ws, cx))))
      .when(!this.secrets.length && !f.connection, (el) => el.child(note("always-sl-nosecret", "No secrets yet: add your Slack token in Secrets (only its name is kept here), then Refresh.", "muted")))
      .child(step("always-sl-load-step", "2 · Channels and people"))
      .when(Boolean(b?.missingScopes?.length) && (b?.channels ?? []).length > 0, (el) => el.child(note("always-sl-scopes", `${f.connection ? "This account" : "This token"} can't list everything (it lacks ${b.missingScopes.join(", ")}): what it can list is below, or type ids below.`)))
      .when(!b && Boolean(f.team), (el) => el.child(note("always-sl-team", `${f.teamName || f.team} (${f.origin ?? "no address yet"})`, "muted")))
      .child(div().mt(10).text_size(11.5).text_color(t.dim).child(`Channels to watch${chans ? ` · ${chans} picked` : ""}`))
      .when(chans > 0, (el) => el.child(this.pickedChips(t, "always-sl-ch", f.chans, fmtCh, note)))
      .child(this.resourcePart(t, a, f, "always-sl-ch", { btn, link, note }, { searchKey: "slchan", hint: f.connection ? "Finds channels and people by name through the account's Slack connector (one short read run) — no message is read" : "Read-only workspace, channel and user list — no messages are read",
        account: st.connection?.name ?? f.secret ?? "This account",
        on: (c) => Object.hasOwn(f.chans, c.id), toggle: (c) => { if (Object.hasOwn(f.chans, c.id)) delete f.chans[c.id]; else f.chans[c.id] = c.name; }, label: chanLabel,
        side: (d) => ` · ${d.teamName} (${d.origin})${d.me ? ` · You: @${d.me.name}` : ""}` }))
      .child(div().mt(12).mb(6).text_size(11.5).text_color(t.dim).child("People to watch"))
      .child(this.chips(t, [{ id: "always-sl-everyone", label: "Everyone in those channels", on: f.everyone, go: () => { f.everyone = true; } }, { id: "always-sl-specific", label: "Specific people", on: !f.everyone, go: () => { f.everyone = false; } }]))
      .when(!f.everyone && Object.keys(f.people).length > 0, (el) => el.child(this.pickedChips(t, "always-sl-pp", f.people, (l) => l, note)))
      .when(!f.everyone && Boolean(b), (el) => el
        .when(Boolean(this.box("slpeople")), (e2) => e2.child(h_flex().mt(6).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box("slpeople")).w_full().text_size(12.5).text_color(t.foreground))))
        .child(v_flex().id("always-sl-pp-list").mt(4).flex_none().children(uhits.slice(0, LIST_CAP).map((u, i) => h_flex().id(`always-sl-pp-${i}`).h(26).px(8).gap(8).items_center().rounded(4).cursor_pointer()
          .when(Object.hasOwn(f.people, u.id), (e2) => e2.bg(t.selected)).hover((s2) => s2.bg(t.selected)).text_size(12.2)
          .on_click((_e, cx) => { if (Object.hasOwn(f.people, u.id)) delete f.people[u.id]; else f.people[u.id] = u.displayName; cx.notify(); })
          .child(div().w(14).flex_none().text_color(Object.hasOwn(f.people, u.id) ? t.accent : t.dim).child(Object.hasOwn(f.people, u.id) ? "✓" : "○"))
          .child(div().flex_1().min_w(0).truncate().child(`${u.displayName}${u.name && u.name !== u.displayName ? ` · @${u.name}` : ""}`))))
          .when(uhits.length > LIST_CAP, (e2) => e2.child(note("always-sl-pp-more", `${uhits.length - LIST_CAP} more — type to filter`)))
          .when(!uhits.length, (e2) => e2.child(note("always-sl-pp-none", pq ? `No one matches “${v("slpeople")}”${b.next ? ": List more to look further" : ""}` : "None listed")))))
      .when(!f.everyone, (el) => el.child(note("always-sl-me", `Your own messages${f.meName ? ` (@${f.meName})` : ""} are always included so promises and replies are tracked.`)))
      .when(f.everyone, (el) => el.child(note("always-sl-all", "Every person's messages in the picked channels (never a bot's), and yours.")))
      .when(Boolean(f.connection) && chans > 0, (el) => el.child(this.pickedEstimate(t, a, "always-sl-est", { kind: "slack", connection: f.connection, channels: f.chans }, "These conversations")))
      .child(div().mt(12).mb(6).text_size(11.5).text_color(t.dim).child("Look back"))
      .child(this.chips(t, [3, 7, 14].map((d) => ({ id: `always-sl-back-${d}`, label: `${d} days`, on: f.lookback === d, go: () => { f.lookback = d; } }))))
      .when(Boolean(f.connection), (el) => el.child(note("always-sl-threads", `Replies are followed in the newest ${SLACK_THREADS} threads across the picked conversations. A thread dropped from that list shows as not covered.`)))
      .when(!f.connection, (el) => el.child(h_flex().mt(12).child(link("always-sl-manual", f.manual ? "Hide the Slack ids" : "Or enter Slack IDs manually", (cx) => { f.manual = !f.manual; cx.notify(); }))))
      .when(f.manual && !f.connection, (el) => el
        .child(field("slteam", "Team id (T…)", "", ""))
        .child(field("slorigin", "Workspace address (https://<name>.slack.com)", "", ""))
        .child(field("slchids", "Channel ids (C…, G… or D…), comma-separated, =label optional", "", ""))
        .child(field("slpids", "People ids (U…=Name), comma-separated (with Specific people)", "", ""))
        .child(field("slme", "Your user id (U…)", "", "")))
      .child(field("slname", "Name", "", ""))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-sl-save" : "always-sl-add", editing ? "Save Slack source" : "Add Slack source", true, (cx) => send({ action: editing ? "edit-source" : "add-source", ...(f.suggestion ? { suggestion: f.suggestion } : {}), source: fields() }, "added", cx), { off: busy || Boolean(why), why }))
        .child(btn(editing ? "always-sl-close-edit" : "always-sl-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // + GitHub (src null) or a GitHub source's Edit: a connected GitHub account (none picked for the person), then its
  // repositories, listed by name (never a pull request) and picked. Another account clears what was picked.
  openGithubForm(a, src, suggestion = null) {
    const m = src?.meta?.kind === "github" ? src.meta : null;
    this.openForm({ kind: "github", edit: src?.id ?? null, suggestion, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, meName: m?.meName ?? null, repos: { ...(m?.repos ?? {}) } },
      { ghname: [src?.title ?? "", "Reviews for me"], ghrepo: ["", "Search repositories"] });
  }
  githubForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "github", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const n = Object.keys(f.repos).length;
    const why = selectionWhy(f) ?? (!f.me ? "Load repositories from the account first" : n > GITHUB_REPOS_MAX ? `${GITHUB_REPOS_MAX} repositories at most: add another source for more` : null);
    const fields = () => ({ kind: "github", id: f.edit ?? undefined, title: this.val("ghname"), connection: f.connection, me: f.me, repos: { ...f.repos } });
    return v_flex().id(editing ? "always-github-edit" : "always-github").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit GitHub source (it needs your approval again)" : "GitHub source (read-only, approved before it runs)"))
      .child(step("always-gh-account", "1 · GitHub account"))
      .child(this.accountPart(t, a, f, "always-gh", { btn, link, note }))
      .child(step("always-gh-load-step", "2 · Repositories"))
      .child(div().mt(2).text_size(11.5).text_color(t.dim).child(`Repositories to watch${n ? ` · ${n} picked` : ""}`))
      .when(n > 0, (el) => el.child(this.pickedChips(t, "always-gh", f.repos, (x) => x, note)))
      .child(this.resourcePart(t, a, f, "always-gh", { btn, link, note }, { searchKey: "ghrepo", hint: "Read-only list of repository names through gh (no model): no pull request is read", account: st.connection?.name ?? "This account",
        on: (x) => Object.hasOwn(f.repos, x.id), toggle: (x) => { if (Object.hasOwn(f.repos, x.id)) delete f.repos[x.id]; else f.repos[x.id] = x.name; },
        label: (x) => `${x.private ? "🔒 " : ""}${x.name}${x.archived ? " (archived)" : ""}` }))
      .child(note("always-gh-what", `Reports pull requests here that wait for ${f.meName ? `@${f.meName}` : "this account"}'s review, and when each request is removed, reviewed, closed or merged. A request to a team isn't counted.`))
      .when(Boolean(f.connection) && n > 0, (el) => el.child(this.pickedEstimate(t, a, "always-gh-est", { kind: "github", connection: f.connection, repos: f.repos }, "These repositories")))
      .child(field("ghname", "Name", "", ""))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-gh-save" : "always-gh-add", editing ? "Save GitHub source" : "Add GitHub source", true, (cx) => send({ action: editing ? "edit-source" : "add-source", ...(f.suggestion ? { suggestion: f.suggestion } : {}), source: fields() }, "added", cx), { off: busy || Boolean(why), why }))
        .child(btn(editing ? "always-gh-close-edit" : "always-gh-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // + Google Calendar (src null) or a calendar source's Edit: a connected Google account (none picked for the person),
  // its calendars listed by name (never an event) and picked, and a date range. Another account clears what was picked.
  openCalendarForm(a, src, suggestion = null) {
    const m = src?.meta?.kind === "googlecalendar" ? src.meta : null;
    const r = m?.range ?? { days: RANGE_DAYS };
    this.openForm({ kind: "googlecalendar", edit: src?.id ?? null, suggestion, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, calendars: { ...(m?.calendars ?? {}) }, rangeKind: r.from ? "dates" : "days" },
      { gcname: [src?.title ?? "", "Meetings"], gcsearch: ["", "Search calendars"], gcdays: [String(r.days ?? RANGE_DAYS), "14"], gcfrom: [r.from ?? "", "2026-12-21"], gcto: [r.to ?? "", "2027-01-03"] });
  }
  calendarForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "googlecalendar", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const n = Object.keys(f.calendars).length;
    const range = f.rangeKind === "dates" ? calendarRangeOf({ from: this.val("gcfrom"), to: this.val("gcto") }) : /^\d{1,2}$/.test(this.val("gcdays")) && Number(this.val("gcdays")) >= 1 && Number(this.val("gcdays")) <= RANGE_DAYS_MAX ? { days: Number(this.val("gcdays")) } : null;
    const rangeWhy = !range ? (f.rangeKind === "dates" ? "The dates are YYYY-MM-DD, the first day then the last, 92 days at most" : `Days are 1 to ${RANGE_DAYS_MAX}`) : !calendarWindow(range) ? "Those dates are over: pick a range that hasn't ended" : null;
    const why = selectionWhy(f) ?? (!f.me ? "Load calendars from the account first" : n > CALENDARS_MAX ? `${CALENDARS_MAX} calendars at most: add another source for more` : rangeWhy);
    const fields = () => ({ kind: "googlecalendar", id: f.edit ?? undefined, title: this.val("gcname"), connection: f.connection, me: f.me, calendars: { ...f.calendars }, range });
    const chip = (id, label, kind) => h_flex().id(id).h(26).px(10).items_center().rounded(13).cursor_pointer().border_1().text_size(12)
      .border_color(f.rangeKind === kind ? t.accent : t.border).when(f.rangeKind === kind, (el) => el.bg(t.selected)).hover((s2) => s2.bg(t.selected))
      .on_click((_e, cx) => { f.rangeKind = kind; cx.notify(); }).child(label);
    const small = (key, w) => h_flex().w(w).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .child(this.box(key) ? Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground) : null);
    return v_flex().id(editing ? "always-calendar-edit" : "always-calendar").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Google Calendar source (it needs your approval again)" : "Google Calendar source (read-only, approved before it runs)"))
      .child(step("always-gc-account", "1 · Google account"))
      .child(this.accountPart(t, a, f, "always-gc", { btn, link, note }))
      .child(step("always-gc-load-step", "2 · Calendars"))
      .when(n > 0, (el) => el.child(this.pickedChips(t, "always-gc", f.calendars, (x) => x, note, 20)))
      .child(this.resourcePart(t, a, f, "always-gc", { btn, link, note }, { searchKey: "gcsearch", hint: "Read-only list of calendar names, one short read run on Haiku: no event is read", account: st.connection?.name ?? "This account",
        on: (x) => Object.hasOwn(f.calendars, x.id), toggle: (x) => { if (Object.hasOwn(f.calendars, x.id)) delete f.calendars[x.id]; else f.calendars[x.id] = x.name; },
        label: (x) => `${x.name}${x.primary ? " (primary)" : ""}`, side: (d) => (d.freeBusy ? ` · ${d.freeBusy} free/busy only, left out: they show no titles` : "") }))
      .child(step("always-gc-range-step", "3 · Dates"))
      .child(h_flex().gap(8).items_center().child(chip("always-gc-days", "The next days", "days")).child(chip("always-gc-dates", "From a date to a date", "dates")))
      .child(f.rangeKind === "dates"
        ? h_flex().id("always-gc-range").mt(6).gap(8).items_center().child(small("gcfrom", 120)).child(div().text_size(12).text_color(t.dim).child("to")).child(small("gcto", 120))
        : h_flex().id("always-gc-range").mt(6).gap(8).items_center().child(small("gcdays", 56)).child(div().text_size(12).text_color(t.dim).child("days, today included")))
      .child(note("always-gc-range-words", range && !rangeWhy ? `Watches ${calendarRangeWords(range)}, by this Mac's days` : rangeWhy ?? "", range && !rangeWhy ? "dim" : "blocked"))
      .child(note("always-gc-what", "Reports meetings added, moved or cancelled in these dates after the source starts (not the ones already there), each with its local time and time zone. Each occurrence of a repeating meeting is its own."))
      .when(Boolean(f.connection) && n > 0, (el) => el.child(this.pickedEstimate(t, a, "always-gc-est", { kind: "googlecalendar", connection: f.connection, calendars: f.calendars }, "These calendars")))
      .child(field("gcname", "Name", "", ""))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-gc-save" : "always-gc-add", editing ? "Save Google Calendar source" : "Add Google Calendar source", true, (cx) => send({ action: editing ? "edit-source" : "add-source", ...(f.suggestion ? { suggestion: f.suggestion } : {}), source: fields() }, "added", cx), { off: busy || Boolean(why), why }))
        .child(btn(editing ? "always-gc-close-edit" : "always-gc-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // + Gmail (src null) or a Gmail source's Edit: a connected Gmail account (none picked for the person), its labels
  // listed by name (never a message) and picked. Gmail lists every label in one answer, so search covers them all.
  openGmailForm(a, src, suggestion = null) {
    const m = src?.meta?.kind === "gmail" ? src.meta : null;
    this.openForm({ kind: "gmail", edit: src?.id ?? null, suggestion, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, labels: { ...(m?.labels ?? {}) } },
      { gmname: [src?.title ?? "", "Launch mail"], gmlabel: ["", "Search labels"] });
  }
  gmailForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "gmail", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const n = Object.keys(f.labels).length;
    const why = selectionWhy(f) ?? (!f.me ? "Load labels from the account first" : n > GMAIL_LABELS_MAX ? `${GMAIL_LABELS_MAX} labels at most: add another source for more` : null);
    const fields = () => ({ kind: "gmail", id: f.edit ?? undefined, title: this.val("gmname"), connection: f.connection, me: f.me, labels: { ...f.labels } });
    return v_flex().id(editing ? "always-gmail-edit" : "always-gmail").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Gmail source (it needs your approval again)" : "Gmail source (read-only, approved before it runs)"))
      .child(step("always-gm-account", "1 · Gmail account"))
      .child(this.accountPart(t, a, f, "always-gm", { btn, link, note }))
      .child(step("always-gm-load-step", "2 · Labels"))
      .when(n > 0, (el) => el.child(this.pickedChips(t, "always-gm", f.labels, (x) => x, note, 20)))
      .child(this.resourcePart(t, a, f, "always-gm", { btn, link, note }, { searchKey: "gmlabel", hint: "Read-only list of label names, one short read run on Haiku: no message is read", account: st.connection?.name ?? "This account",
        on: (x) => Object.hasOwn(f.labels, x.id), toggle: (x) => { if (Object.hasOwn(f.labels, x.id)) delete f.labels[x.id]; else f.labels[x.id] = x.name; }, label: (x) => x.name }))
      .child(note("always-gm-what", "Reports each message that arrives under these labels after the source starts, once, with its sender, subject, time, a short excerpt and a link. A reply counts only when it has one of these labels itself. Attachments and the rest of a conversation stay out; nothing is marked read or relabeled."))
      .when(Boolean(f.connection) && n > 0, (el) => el.child(this.pickedEstimate(t, a, "always-gm-est", { kind: "gmail", connection: f.connection, labels: f.labels }, "These labels")))
      .child(field("gmname", "Name", "", ""))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-gm-save" : "always-gm-add", editing ? "Save Gmail source" : "Add Gmail source", true, (cx) => send({ action: editing ? "edit-source" : "add-source", ...(f.suggestion ? { suggestion: f.suggestion } : {}), source: fields() }, "added", cx), { off: busy || Boolean(why), why }))
        .child(btn(editing ? "always-gm-close-edit" : "always-gm-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // + Markdown file (src null) or a markdown source's Edit: Pick file… (or a typed path) and a name from the file's.
  openMarkdownForm(a, src, suggestion, _cx) {
    const m = src?.meta?.kind === "markdown" ? src.meta : null;
    const home0 = home(), tilde = (p) => (p && p.startsWith(`${home0}/`) ? `~${p.slice(home0.length)}` : p ?? "");
    this.openForm({ kind: "markdown", edit: src?.id ?? null, suggestion: suggestion ?? null, autoName: !src }, { mdfile: [tilde(m?.file ?? ""), "~/notes/open-tasks.md"], mdname: [src?.title ?? "", "Open tasks"] });
  }
  pickMarkdown(cx) {
    const f = this.form;
    cx.spawn(async (cx) => {
      let files = null;
      try { files = await pickFiles({ prompt: "Choose a markdown file to watch", multiple: false }); } catch { files = null; }
      if (this.form !== f || !Array.isArray(files) || !files[0]) return;
      const p = String(files[0]), home0 = home();
      this.box("mdfile")?.set_value(p.startsWith(`${home0}/`) ? `~${p.slice(home0.length)}` : p);
      if (f.autoName || !this.val("mdname")) { this.box("mdname")?.set_value(p.split("/").pop().replace(/\.(md|markdown|mdx|txt)$/i, "")); f.autoName = true; }
      cx.notify();
    });
  }
  markdownForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const file = this.val("mdfile");
    return v_flex().id(editing ? "always-md-edit" : "always-md").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit markdown source (it needs your approval again)" : "Markdown file (read-only, approved before it runs)"))
      .child(field("mdfile", "File", "", "", 0, btn("always-md-pick", "Pick file…", !file, (cx) => this.pickMarkdown(cx))))
      .child(field("mdname", "Name", "", ""))
      .child(div().mt(8).text_size(11.5).text_color(t.dim).child("Reads - [ ] / - [x] items as a snapshot. Unchanged files cost zero turns, and links open at the exact line."))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-md-save" : "always-md-add", editing ? "Save markdown source" : "Add markdown source", true,
          (cx) => send({ action: editing ? "edit-source" : "add-source", ...(f.suggestion ? { suggestion: f.suggestion } : {}), source: { kind: "markdown", id: f.edit ?? undefined, title: this.val("mdname"), file } }, "added", cx),
          { off: busy || !file, why: "Pick the file first" }))
        .child(btn(editing ? "always-md-close-edit" : "always-md-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // Build with an agent: one line of what to watch, then an agent tab that writes a read-only source and stages it here.
  buildForm(t, a, { btn, busy, field, send }) {
    const idea = this.val("bidea");
    return v_flex().id("always-build").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child("Build a source with an agent"))
      .child(field("bidea", "What do you want to watch? (e.g. Linear issues, GitHub PRs)", "", ""))
      .child(div().mt(6).text_size(11.5).text_color(t.dim).child("It opens an agent tab with the source contract. The agent writes a read-only script and stages it here; nothing runs until you approve it."))
      .child(h_flex().mt(10).gap(8)
        .child(btn("always-build-go", "Open agent tab", true, (cx) => send({ action: "build-source", idea }, "build", cx), { off: busy || !idea, why: "Say what it should watch first" }))
        .child(btn("always-build-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // Add source (src null) or Edit source (its fields filled in; saving it asks for a fresh approval).
  openSourceForm(a, src, cx) {
    const home0 = home();
    const tilde = (p) => (p && p.startsWith(`${home0}/`) ? `~${p.slice(home0.length)}` : p ?? "");
    const v = src?.view;
    // The approval view says secrets as "name as $VAR": back to VAR=name for the box.
    const secrets = (v?.secrets ?? []).map((x) => { const m = /^(\S+) as \$(\S+)$/.exec(x); return m ? `${m[2]}=${m[1]}` : x; }).join(" ");
    // Placeholders show an example only for a new source; an edited one's empty fields say "none".
    const ex = (sample) => (src ? "none" : sample);
    this.openForm({ kind: "source", edit: src?.id ?? null }, {
      stitle: [src?.title ?? "", "Demo thread"], sid: ["", "made from the name"], scmd: [v?.command ?? "", "node read-thread.mjs"],
      sfolder: [tilde(v?.folder ?? ""), "~/work/acme/watch"], sscope: [v && v.scope !== "(none given)" ? v.scope : "", ex("thread demo-7")],
      ssecrets: [secrets, ex("DEMO_TOKEN=demo-read")], sorigins: [(v?.origins ?? []).join(" "), ex("https://example.org")], sfolders: [(v?.folders ?? []).join(" "), ex(".")],
    });
    this.lookSecrets(a.ws, cx);
  }
  sourceForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form;
    const editing = Boolean(f.edit);
    const fill = (k) => (cx) => { for (const [key, val] of Object.entries(EXAMPLES[k])) this.box(key)?.set_value(val); cx.notify(); };
    const pick = (cx) => cx.spawn(async (cx) => { const p = await pickFolder({ prompt: "The source's folder" }).catch(() => null); if (p && this.box("sfolder")) { this.box("sfolder").set_value(p); cx.notify(); } });
    const addSecret = (name) => (cx) => {
      const b = this.box("ssecrets"); if (!b) return;
      const cur = String(b.value() ?? "").trim();
      if (cur.split(/\s+/).some((p) => p.split("=")[1] === name)) return;
      b.set_value(`${cur ? `${cur} ` : ""}${envName(name)}=${name}`); cx.notify();
    };
    const fields = () => ({ id: editing ? f.edit : this.val("sid"), title: this.val("stitle"), command: this.val("scmd"), folder: this.val("sfolder"), scope: this.val("sscope"), secrets: this.val("ssecrets"), origins: this.val("sorigins"), folders: this.val("sfolders") });
    return v_flex().id(editing ? "always-edit-src" : "always-add").mt(8).p(12).rounded(8).bg(t.raised)
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(12.5).font_medium().child(editing ? "Edit source (it needs your approval again)" : "New source (read-only, approved before it runs)"))
        .when(!editing, (el) => el.child(link("always-fill-thread", "Fill example: thread", fill("thread"))).child(link("always-fill-checklist", "Fill example: checklist", fill("checklist")))))
      .child(field("stitle", "Name", "", ""))
      .when(!editing, (el) => el.child(field("sid", "Id (optional: made from the name)", "", "")))
      .child(field("scmd", "Command (its JSON page on stdout)", "", ""))
      .child(field("sfolder", "Folder", "", "", 0, btn("always-pick-folder", "Pick folder…", false, pick)))
      .child(field("sscope", "Scope (what it reads, handed to it as $HERDR_ALWAYS_SCOPE)", "", ""))
      .child(field("ssecrets", "Secrets (VAR=secret-name, by name only)", "", ""))
      .when(this.secrets.length > 0, (el) => el.child(h_flex().mt(6).gap(6).flex_wrap().items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("From Secrets:"))
        .child(this.chips(t, this.secrets.map((n) => ({ id: `always-secret-${n}`, label: n, on: false, go: addSecret(n) }))))))
      .child(field("sorigins", "Link origins (https://host)", "", ""))
      .child(field("sfolders", "Link folders (relative to its folder)", "", "notes"))
      .child(h_flex().mt(10).gap(8)
        .child(btn(editing ? "always-edit-src-go" : "always-add-go", editing ? "Save source" : "Add source", true, (cx) => send({ action: editing ? "edit-source" : "add-source", source: fields() }, "added", cx), { off: busy }))
        .child(btn(editing ? "always-edit-src-close" : "always-add-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // The identity Approve is for: what's shown (approvalView's words, the script's hash) as the store will compute it.
  identityOf(s) { return s.view.identity; }

  setup(t, def, { rule, btn, link, busy: anyBusy, noteEl }) {
    // Create's own busy (its label); any other ask in flight (a draft) only keeps it off.
    const busy = anyBusy && this.pending?.what === "create";
    const drafting = this.pending?.what === "draft";
    const label = (id, text) => div().id(id).mt(14).mb(6).text_size(12).text_color(t.muted).child(text);
    const eng = this.eng ?? { preset: null, provider: "claude", model: null, effort: null, account: null };
    const s = this.setupNow();
    const instr = String(this.instrIn?.value() ?? "");
    const p = this.preview;
    const sch = this.sched ?? { open: false, days: DEFAULT_HOURS.days };
    const box = (st, w = null) => h_flex().h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).when(w != null, (el) => el.w(w))
      .child(st ? Input.new(st).w_full().text_size(12.5).text_color(t.foreground) : null);
    const small = (id, text, st, w = 120) => v_flex().id(id).mt(8).child(div().mb(4).text_size(11.5).text_color(t.dim).child(text)).child(box(st, w));
    const h = s.hours;
    const dr = this.draft;
    const out = [
      // The one-press demo: an agent named Work assistant, its sample replay started at 09:00, opened on Activity.
      h_flex().id("always-new-head").gap(10).items_center()
        .child(div().flex_1().text_size(20).font_semibold().child("New always-on agent"))
        .child(btn("always-demo-agent", "Try built-in demo", false, (cx) => this.send({ action: "demo-agent", ws: def.id }, "demo-agent", cx),
          { off: anyBusy, why: "Wait for the last step to finish", tip: "Creates Work assistant and starts the 09:00 interactive demo immediately" })),
      div().mt(4).text_size(12).text_color(t.muted).child(`${def.name} · It starts in Setup: nothing is checked until you add a source and start its trial`),
      rule("always-rule-setup"),
      // What it should watch first: paste a paragraph, Draft setup fills the rest.
      h_flex().id("always-instr-head").mb(6).gap(12).items_center()
        .child(div().flex_1().text_size(12).text_color(t.muted).child("What should it watch?"))
        .child(link("always-instr-sample", "Use sample", (cx) => { this.instrIn?.set_value(SAMPLE.instruction); if (!String(this.nameIn?.value() ?? "").trim()) this.nameIn?.set_value("Sample watch"); this.preview = null; cx.notify(); }))
        .when(Boolean(instr.trim()), (el) => el.child(link("always-instr-clear", "Clear", (cx) => { this.instrIn?.set_value(""); this.draft = null; this.preview = null; this.instrIn?.focus(); cx.notify(); }))),
      div().id("always-instr").h(92).child(this.instrIn ? Textarea.new(this.instrIn).size_full().p(8).rounded(6).border_1().border_color(/\buntil\b/i.test(instr) && !s.until ? t.blocked : t.input).bg(t.background).text_size(12.5).text_color(t.foreground) : null),
      /\buntil\b/i.test(instr) && !s.until ? div().id("always-instr-until").mt(4).text_size(11.5).text_color(t.blocked).child("Until when? Say a day and time, such as “until Friday at 17:00”.") : null,
      h_flex().id("always-draft-row").mt(8).gap(10).items_center()
        .child(btn("always-draft", steady(drafting ? "Drafting…" : "Draft setup", drafting ? "Draft setup" : "Drafting…"), false, (cx) => this.draftNow(cx),
          { off: anyBusy || !instr.trim(), why: instr.trim() ? "Wait for the last step to finish" : "Say what it should watch first" }))
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child(drafting ? `${this.engineLine(def.id, eng).split(" · ")[0]} is reading your words: nothing is saved yet` : "Fills the name, schedule, summaries and sources to set up from your words, on the model below")),
      dr?.note ? div().id("always-draft-note").mt(6).text_size(11.5).text_color(t.muted).child(dr.note) : null,
      label("always-name-label", "Name"),
      h_flex().id("always-name-box").h(32).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
        .child(this.nameIn ? Input.new(this.nameIn).w_full().text_size(13).text_color(t.foreground) : null),
      ...this.enginePicker(t, def.id, eng, "always-new", { link }),
      // Schedule & limits: closed by default (the defaults are what most watches want).
      h_flex().id("always-sched-toggle").mt(16).gap(6).items_center().cursor_pointer().text_size(12).text_color(t.muted).hover((st) => st.text_color(t.foreground))
        .on_click((_e, cx) => { sch.open = !sch.open; this.sched = sch; this.preview = null; cx.notify(); })
        .child(div().child(sch.open ? "▾" : "▸")).child("Schedule & limits"),
    ];
    if (sch.open) {
      out.push(v_flex().id("always-sched").mt(6).p(12).rounded(8).bg(t.raised)
        .child(h_flex().gap(12).child(small("always-sched-from", "Active from", this.schedIn.from)).child(small("always-sched-to", "Active until", this.schedIn.to)))
        .child(div().mt(10).mb(6).text_size(11.5).text_color(t.dim).child("Days"))
        .child(this.chips(t, [{ id: "always-sched-weekdays", label: "Weekdays", on: sch.days !== "every", go: () => { sch.days = "weekdays"; this.preview = null; } }, { id: "always-sched-every", label: "Every day", on: sch.days === "every", go: () => { sch.days = "every"; this.preview = null; } }]))
        .child(h_flex().gap(12)
          .child(small("always-sched-cad", "Every how many minutes", this.schedIn.cad))
          .child(small("always-sched-due", "Alert minutes before due", this.schedIn.due))
          .child(small("always-sched-turns", "Automatic turns a day", this.schedIn.turns)))
        .child(div().mt(8).text_size(11.5).text_color(t.dim).child(`Hours and the end are this Mac's local time${tzName() ? ` (${tzName()})` : ""}.`)));
    }
    // What it would be, as typed: what runs, when, until when.
    const ends = s.until ? `Ends ${dayAt(s.until)}${tzName() ? ` (${tzName()})` : ""}` : /\buntil\b/i.test(instr) ? "Until when?" : "Ends when you stop it";
    const sums = this.draftSummaries(h);
    const sug = dr?.suggestedSources ?? [];
    out.push(v_flex().id("always-summary").mt(16).p(10).rounded(8).border_1().border_color(t.border).text_size(12.5).text_color(t.foreground)
      .child(`${this.engineLine(def.id, eng)} · ${h.days === "every" ? "Every day" : "Weekdays"} ${h.from}–${h.to}, every ${s.cadence}m · ${ends}`)
      .when(Boolean(sums.morning || sums.evening), (el) => el.child(div().mt(4).text_size(12).text_color(t.muted).child(`Summaries: ${[sums.morning ? `morning ${sums.morning}` : null, sums.evening ? `evening ${sums.evening}` : null].filter(Boolean).join(", ")}`)))
      .when(sug.length > 0, (el) => el.child(div().mt(4).text_size(12).text_color(t.muted).child(`Sources to set up next: ${sug.map((x) => `${x.title} (${KIND_NAMES[x.kind] ?? x.kind})`).join(", ")}`))));
    out.push(h_flex().mt(14).gap(8).items_center()
      .child(btn("always-create", steady(busy ? "Creating…" : "Create agent", busy ? "Create agent" : "Creating…"), true, (cx) => this.create(cx), { off: anyBusy || Boolean(s.why), why: s.why ?? "Wait for the last step to finish" }))
      .child(btn("always-preview-sample", "Preview sample", false, (cx) => this.previewNow(cx), { off: anyBusy }))
      .child(div().text_size(11.5).text_color(t.dim).child("Preview uses only the bundled sample: it schedules, saves and sends nothing.")));
    out.push(noteEl);
    if (p) {
      const line = (id, k, v) => h_flex().id(id).mt(6).gap(10).items_start().child(div().w(84).flex_none().text_size(12).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).text_size(12.5).child(v));
      const ph = p.timing.hours;
      out.push(rule("always-rule-preview"),
        div().text_size(14).font_semibold().child("Preview"),
        line("always-pv-scope", "Scope", p.scope),
        line("always-pv-timing", "Timing", `${ph.days === "weekdays" ? "Weekdays" : "Every day"} ${ph.from}–${ph.to}, every ${p.timing.cadence} minutes${p.timing.tz ? ` · ${p.timing.tz}` : ""}`),
        line("always-pv-expiry", "Ends", p.expiry ? `${dayAt(p.expiry)} (${p.timing.tz ?? "this Mac's time"}, ${p.expiry.slice(19)})` : /\buntil\b/i.test(instr) ? "Until when? Its words name no day and time it can resolve" : "When you stop it"),
        line("always-pv-clock", "Sample", "The sample replays its own Monday, 09:00 to 10:30: its times aren't your watch's."),
        line("always-pv-sends", "Sends", "Nothing. The preview schedules no check and saves nothing."),
        div().mt(12).text_size(12).text_color(t.dim).child("Example alerts"),
        ...p.alerts.map((al, i) => v_flex().id(`always-pv-alert-${i}`).mt(6).pl(10).border_l(2).border_color(t.blocked)
          .child(div().text_size(12.5).font_medium().child(`${hhmm(al.at)} · ${al.title}`))
          .child(div().text_size(12).text_color(t.muted).child(`${al.reason} Next: ${al.next}`))),
        div().mt(10).text_size(12).text_color(t.dim).child(`For the recap: ${p.recap.map((r) => r.title).join(", ") || "nothing"} · Quiet: ${p.quiet.length}`));
    }
    return out;
  }

  // The report, one column: what needs you (reason, link, next step), what's tracked, what was resolved.
  report(t, a, { link, btn = null }) {
    const rep = a.report ?? { active: [], tracked: [], resolved: [] };
    const out = [];
    const refLink = (id, ref, at, src = null) => {
      const label = `${SAMPLE.title} · ${hhmm(at)}`;
      if (ref?.url) return link(id, `${ref.url.replace(/^https:\/\//, "").slice(0, 48)} · ${hhmm(at)}`, (cx) => this.send({ action: "open-ref", url: ref.url, ws: a.ws, agent: a.id }, "ref", cx));
      if (!ref?.path) return div().id(id).text_size(12.5).text_color(t.dim).child(label);
      if (src && src !== SAMPLE.id) return link(id, `${ref.path}${ref.line ? `:${ref.line}` : ""} · ${hhmm(at)}`, (cx) => this.send({ action: "open-ref", ws: a.ws, agent: a.id, source: src, path: ref.path, line: ref.line }, "ref", cx));
      return link(id, label, (cx) => this.send({ action: "sample", ws: a.ws, agent: a.id, path: ref.path, line: ref.line }, "sample", cx));
    };
    // Coverage first: a source never checked, or failing, is a gap, and "nothing needs you" is said only when every
    // source has a good check behind it (a missing answer isn't an unavailable source).
    const srcs = a.sources ?? [];
    const unchecked = srcs.filter((s) => !s.lastOk && !s.lastError);
    // A failure while the agent is paused or no watch on the source is active isn't a gap (nothing is being read),
    // but it isn't coverage either: said plainly, in muted.
    const failing = srcs.filter((s) => (s.lastError && s.gap !== false) || !s.view?.approved);
    const idle = srcs.filter((s) => s.lastError && s.gap === false && s.view?.approved);
    failing.forEach((s, i) => out.push(div().id(`always-gap-${i}`).mb(4).text_size(12.5).text_color(t.blocked)
      .child(!s.view?.approved ? `${s.title} isn't approved: nothing from it is known` : `Coverage gap: ${s.title} ${s.lastOk ? `since its last good check, ${when(s.lastOk)}` : "has never been read"}. ${s.lastError}`)));
    // A connected account's source failing or waiting (its sign-in, access, the allowance, a rate limit): what waits,
    // until when, the last good check, and where it's restored. Conversations it couldn't read: each one, kept.
    const waits = srcs.filter((s) => s.view?.approved && s.waiting && !s.lastError && s.meta?.connection);
    waits.forEach((s, i) => out.push(div().id(`always-wait-${i}`).mb(4).text_size(12.5).text_color(t.working).child(`${s.title}: ${s.waiting}${s.lastOk ? ` Last good check ${when(s.lastOk)}.` : ""}`)));
    const partial = srcs.filter((s) => s.view?.approved && (s.missing ?? []).length);
    // Nothing is known of what wasn't read at all; where only a thread's replies or one message are missing, the rest is.
    const unknown = (s) => { const l = s.missing.filter((g) => !g.part); return !l.length ? "" : ` Its selection is kept; nothing from ${l.length < s.missing.length ? l.map((g) => gapName(s, g)).join(", ") : l.length === 1 ? "it" : "them"} is known meanwhile.`; };
    partial.forEach((s, i) => out.push(div().id(`always-part-${i}`).mb(4).text_size(12.5).text_color(t.blocked)
      .child(`Not covered in ${s.title}: ${s.missing.map((g) => `${gapName(s, g)} (${g.why.replace(/_/g, " ")}${g.since ? ` since ${when(g.since)}` : ""})`).join(", ")}.${unknown(s)}`)));
    if ([...failing, ...waits].some((s) => s.view?.approved && s.meta?.connection)) out.push(h_flex().id("always-gap-conn").mb(6).child(link("always-gap-connectors", "Open Connectors", () => openConnectors(a.ws))));
    idle.forEach((s, i) => out.push(div().id(`always-idle-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: its last read failed, and nothing is read ${a.paused ? "while the agent is paused" : "until a watch on it is active"}`)));
    unchecked.filter((s) => s.view?.approved).forEach((s, i) => out.push(div().id(`always-unchecked-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: not checked yet`)));
    const covered = srcs.length === 0 || (!failing.length && !unchecked.length && !idle.length && !partial.length && !waits.length);
    if (!rep.active.length && covered) out.push(div().id("always-none").text_size(12.5).text_color(t.muted).child("Nothing needs you right now."));
    if (!rep.active.length && !covered && srcs.length) out.push(div().id("always-none-partial").mt(4).text_size(12.5).text_color(t.muted).child("Nothing needs you from what could be read."));
    rep.active.forEach((f, i) => {
      out.push(v_flex().id(`always-active-${i}`).mb(16)
        .when(Boolean(f.trial), (el) => el.child(div().mb(2).text_size(11).text_color(t.dim).child("WOULD ALERT · TRIAL")))
        .child(div().text_size(14).font_semibold().child(f.title))
        .child(div().mt(6).text_size(12.5).child(f.reason))
        .child(div().mt(2).text_size(12.5).text_color(t.muted).child(`Next: ${f.next}`))
        .child(h_flex().mt(6).child(refLink(`always-active-${i}-ref`, f.ref, f.refAt, f.source)))
        .when(Boolean(btn), (el) => el.child(this.actions(t, a, f, `always-active-${i}`, { btn }))));
    });
    rep.tracked.forEach((f, i) => out.push(h_flex().id(`always-tracked-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Tracked: ${f.title}${f.due ? ` · due ${hhmm(f.due)}` : ""}${f.handled ? " · handled" : f.snoozed && Date.parse(f.snoozed.until) > Date.now() ? ` · snoozed until ${when(Date.parse(f.snoozed.until))}` : ""} ·`))
      .child(refLink(`always-tracked-${i}-ref`, f.firstRef, f.firstAt, f.source))));
    rep.resolved.forEach((f, i) => out.push(h_flex().id(`always-resolved-${i}`).mt(4).gap(6).items_center().text_size(12)
      .child(div().text_color(t.muted).child(`Resolved at ${hhmm(f.refAt)}: ${f.title} ·`))
      .child(refLink(`always-resolved-${i}-ref`, f.ref, f.refAt, f.source))));
    const more = ["active", "tracked", "resolved"].map((k) => (rep.counts?.[k] ?? 0) - rep[k].length).reduce((x, y) => x + y, 0);
    if (more > 0) out.push(div().id("always-more").mt(6).text_size(11.5).text_color(t.dim).child(`${more} more not shown`));
    return out;
  }

  // Discuss, Draft reply, Snooze, Handled: nothing is sent, no source or ledger changes.
  actions(t, a, f, id, { btn }) {
    const busy = Boolean(this.pending);
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, finding: f.id, ...fields }, what, cx);
    const at = (h) => Date.now() + h * 3600e3; // a full hour or three from now, never rounded down
    const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); };
    const row = h_flex().mt(10).gap(6).items_center()
      .child(btn(`${id}-discuss`, "Discuss", true, (cx) => { this.about = f.id; this.chatIn?.focus(); cx.notify(); }))
      .child(btn(`${id}-draft`, "Draft reply", false, (cx) => this.request(a, { kind: "draft", finding: f.id, text: `Draft a reply for: ${f.title}` }, cx)))
      .child(btn(`${id}-snooze`, this.snoozing === f.id ? "Snooze until…" : "Snooze", false, (cx) => { this.snoozing = this.snoozing === f.id ? null : f.id; cx.notify(); }))
      .child(btn(`${id}-handled`, "Handled", false, (cx) => send({ action: "handled" }, "handled", cx), { off: busy }));
    if (this.snoozing !== f.id) return row;
    const choice = (k, label, t2) => btn(`${id}-snooze-${k}`, label, false, (cx) => { this.snoozing = null; send({ action: "snooze", until: localIso(t2), rev: f.updated }, "snooze", cx); }, { off: busy });
    return v_flex().child(row).child(h_flex().mt(6).gap(6).child(choice("1h", "1 hour", at(1))).child(choice("3h", "3 hours", at(3))).child(choice("tm", "Tomorrow 09:00", tomorrow())));
  }

  openRename(a, cx) {
    if (this.renameIn) this.renameIn.release();
    this.renameIn = InputState.new({ value: a.name, placeholder: "Name" });
    this.renameIn.on("submit", (_e, cx) => this.rename(a, cx));
    this.renameIn.focus();
    cx.notify();
  }
  rename(a, cx) {
    const name = String(this.renameIn?.value() ?? "").trim();
    if (!name) { this.note = { text: "A name can't be empty", tone: "blocked" }; cx.notify(); return; }
    if (name === a.name) { this.renameIn.release(); this.renameIn = null; cx.notify(); return; }
    this.send({ action: "rename", ws: a.ws, agent: a.id, name }, "rename", cx);
  }
}

// A border that isn't there (an unpicked tab keeps its height): the theme's canvas.
function withNone(t) { return t.canvas; }
