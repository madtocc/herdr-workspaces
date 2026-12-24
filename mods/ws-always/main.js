// ws-always: one always-on agent, full size (the layout's block `screen-agent`, props { screen: true }), shown by the
// switcher (shared "workspaces.screen" { screen: "agent" }) for the agent in shared "workspaces.always.open"
// { ws, agent | "new" }: its Agents row, a Needs you row and "ws-switcher.show/agent/<ws>/<agent>" open it.
//
// The page is setuppage.js: the conversation, and beside it the setup it fills in and changes. This file finds the agent,
// keeps what it's asked for, and lends the page its report (While you were away, what needs the person),
// the engine picker, each kind of source's form (their Save drafts there) and Remove. An agent that runs
// opens on Report; one that isn't started on its setup; or wherever the ask said: shared "workspaces.always.intent",
// from the Agents row's menu, or "ws-switcher.show/agent/<ws>/<agent>/setup/<kind | approve-<source>>": that kind's source
// form open, or exactly what each read runs.
//
// Everything saved goes through the switcher's sidebar copy (always.js): shared "workspaces.always.ask", answered in
// "workspaces.always.answer". What it shows comes from "workspaces.always" (alwaysfacts.js has the rules; this is
// a copy of ws-switcher's, scripts/copies.txt). knobs.js and pinfacts.js are copies too: each provider's models and
// efforts, and Settings > Accounts' Account chips, by the same rules as the Automations screen.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { shared, setShared, theme, props, checking, home, appHome, readTextFile, writeTextFile, exec, run, knownAgents, pickFolder, pickFiles, openOverlay } from "herdr";
import { listDraw } from "./alwayslistfacts.js";
import {
  STORE_KEY, ASK_KEY, ANSWER_KEY, OPEN_KEY, pushAsk,
  chatPath, parseChat, chatBelongs, localIso, awayRecap, statePath, parseState, gapName, talkWords,
  SUPPORTED_PROVIDERS, PROVIDER_NAMES, ACCOUNT_PROVIDERS, DEFAULT_HOURS, DEFAULT_CADENCE,
  usageEstimate, estimateLines, othersMonthly, SLACK_STARTS, daysOf, GITHUB_REPOS_MAX, GMAIL_LABELS_MAX, CALENDARS_MAX, RANGE_DAYS, RANGE_DAYS_MAX, calendarRangeOf, calendarWindow, calendarRangeWords,
} from "./alwaysfacts.js";
import { SetupPage } from "./setuppage.js";
import { TaskPage } from "./taskpage.js";
import { isAssistant, whoName as who, leaveWords } from "./assistfacts.js";
import { AssistantDialog, SpacesPart } from "./assistsetup.js";
import { UsesPart } from "./assistuses.js";
import { WritePart } from "./assistwrite.js";
import { LearnedPart } from "./learncard.js";
import { Typed } from "./typed.js";
import { KNOBS, words, programOf, knobsIn, configModels, keptModels, listModels, shownModels, SHORT_LIST } from "./knobs.js";
import { workForm } from "./costpart.js";
import { accountChoices, showAccounts } from "./pinfacts.js";
import { foundRows, isOn, press, pressWho, takeOut, lookTicket, takeLook, saidNow, pickedRows, asksWho, whyNot, picked, tellApart, linkIn, restOf, linkTyped, linkLook, linkSays, linkAdd, nameWhy } from "./slackpick.js";
import { STORE_KEY as CONNECTORS_KEY, identityLabel, PICKS, pickable, accountStep, newAccounts, pickAccount, browseTicket, takeBrowse, pickerView, selectionWhy, unlisted,
  addWay, ASK_KEY as CONNECTORS_ASK_KEY, CLAUDE_CONNECTORS_URL, GH_LOGIN_COMMAND, GH_REFRESH_COMMAND, FURTHER_COST, REGRANT } from "./connfacts.js";

// Asks other screens leave for this one (the Agents row's menu: Remove…): { ws, agent, tab?: "report" | "setup", remove?, add?, approve?, at }.
const INTENT_KEY = "workspaces.always.intent";
const ACCOUNTS = "ws-switcher.settings/accounts";
// Workspace settings on its Connectors tab (a connected account that needs attention, or a hold); with a service,
// straight on adding an account of that service (pick a Claude account, check who it is, name it).
const openConnectors = (ws, service = null) => openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 640, height: 600, props: { settings: { ws, tab: "connectors", ...(service ? { connect: service } : {}) } } });
// A form left for Add comes back on this agent's Setup for this long (an identity check waits 10 minutes to be saved).
const PARK_MS = 30 * 60e3;
// A link pasted into Slack's box is looked at this long after the last change to it.
const LINK_PAUSE_MS = 350;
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
// A finding's link in words: the pull request, the channel by the name the source has for it, else who wrote it, else
// the source.
function linkWords(url, by, source) {
  const pr = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/.exec(url);
  if (pr) return `${pr[1]} #${pr[2]}`;
  const id = /\/archives\/([A-Z0-9]+)/.exec(url)?.[1], channel = id ? source?.meta?.channels?.[id] : null;
  if (channel && channel !== id) return talkWords(source.meta, id);
  return who(by) ?? who(source?.title) ?? "Source";
}
const steady = (shown, other) => v_flex().items_center().child(div().child(shown)).child(div().h(0).overflow_hidden().invisible().child(other));
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
const ASK_WAIT_MS = 15000;
// Rows of the recap, and of each list of the report, drawn at once (Next has the rest).
const AWAY_ROWS = 10, ACTIVE_ROWS = 5, TRACKED_ROWS = 8, DONE_ROWS = 6;
// How many threads a connected Slack source follows for later replies (connector-slack-read.mjs THREADS_MAX).
const SLACK_THREADS = 20;
// Rows of what a Slack read will read, drawn at once (Next has the rest).
const PICK_ROWS = 12;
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
// fields.id: the name of the private file it goes with, when it has one (setuppage.js).
const ask = (fields) => {
  const now = Date.now(), id = fields.id ?? `${now}-aw-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ASK_KEY, pushAsk(shared(ASK_KEY), fields, now, id));
  return { id, at: now };
};
// The agents Herdr can start (knownAgents(), else the + menu's last list).
let agentsSeen = null;
const installed = (key) => key === "claude" || (agentsSeen ?? shared("new-menu.agents")?.[""] ?? []).some((a) => a?.key === key && a.installed);

export default class Agent extends View {
  init(_props, cx) {
    // Opened as the small dialog that makes an agent the assistant, or stops it (assistsetup.js).
    if (props()?.assistant) { this.dialog = new AssistantDialog(props().assistant, this, cx); return; }
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.renameIn = null;   // the header's Rename box, while it's open
    this.pending = null;    // { id, at, what }: an ask waiting for its answer
    this.note = null;       // { text, tone }: the last ask's failure, or a word
    this.shownKey = null;
    this.tab = "report";    // the page's tab: "report" | "setup" | "chat" (its own only when the page is narrow)
    this.side = "report";   // the last of the first two
    this.parts = {};        // which part of a long list the report shows
    this.listed = {};       // provider -> the models it lists (knobs.js)
    this.codexModels = [];
    this.accounts = null;   // herdr-ws-account list --cached's agents
    this.secrets = [];      // the workspace's and every workspace's secret names (never values)
    // The model box ("another model, then Enter"), made once: every engine picker shares it.
    this.modelIn = InputState.new({ value: "", placeholder: "another model, then Enter" });
    this.modelIn.on("submit", (_e, cx) => { const m = String(this.modelIn.value() ?? "").trim(); const e = this.engNow(); if (m && e) { e.model = m; this.modelIn.set_value(""); cx.notify(); } });
    this.modelIn.on("change", (_e, cx) => cx.notify());
    this.page = new SetupPage(this);
    this.typing = new Typed(this);   // what's typed in a reply and in How you write, until it's saved
    this.tasks = new TaskPage(this); // the assistant's, in the report's place
    this.spaces = new SpacesPart(this); // Setup's Your workspaces, the assistant's too
    this.write = new WritePart(this); // Setup's By itself and How you write
    this.learned = new LearnedPart(this); // Setup's What it learned
    this.uses = new UsesPart(this);  // what its agents can use: Setup's switches, and the Start card's
    this.asst = null;                // who the assistant is (assistfacts projection), read once a tick and once a render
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
  // Another tab of the page: what's open inline closes, what's typed in the conversation stays.
  show(tab) { this.tab = tab; if (tab !== "chat") { this.side = tab; this.closeForm(); } }
  // The engine the shown picker edits: the agent's own, or one kind of work's (costpart.js).
  engNow() { return this.form?.kind === "engine" ? this.form.eng : this.form?.kind === "work" ? this.form : null; }
  // A kind of work's model and effort, opened on its row of the table, and used from its next run.
  changeWork(a, work, cx) { this.closeForm(cx); this.modelIn.set_value(""); this.form = workForm(a, work); cx.notify(); }
  useWork(a, cx) { const { work, provider, model, effort } = this.form; this.send({ action: "work-model", ws: a.ws, agent: a.id, work, provider, model, effort }, "work", cx); }
  // What the page takes from here.
  hhmm(at) { return hhmm(at); }
  who(name) { return who(name); }
  get slackThreads() { return SLACK_THREADS; }
  when(at) { return when(at); }
  signInTrouble(text) { return signInTrouble(text); }
  // Why nothing can review on an engine (null: something can).
  unsupported(ws, eng) { const r = resolved(ws, eng); return SUPPORTED_PROVIDERS.includes(r.provider) ? null : `${eng.preset} runs ${r.provider}. ${NO_HEADLESS}: pick one of them.`; }
  // Where a finding or an answer comes from: a link on an approved site, or a file of its source.
  openRef(a, source, ref, cx) {
    this.send(ref?.url ? { action: "open-ref", ws: a.ws, agent: a.id, url: ref.url }
      : { action: "open-ref", ws: a.ws, agent: a.id, source, path: ref?.path, line: ref?.line }, "ref", cx);
  }
  ask(fields) { return ask(fields); }
  defs() { return defsNow(); }
  presetsFor(ws) { return presetsFor(ws); }
  isAssistant(a) { return isAssistant(this.asst, a); }
  // What it runs on, and the account that is on it, as the runner writes that one down (assistown.js accountOf).
  programOf(a) { return resolved(a.ws, a).provider; }
  accountOf(a) { const r = resolved(a.ws, a); return `${r.provider}/${r.account || ""}`; }
  switcherHere() { return switcherHere(); }
  openConnectors(ws, service = null) { openConnectors(ws, service); }
  openAccounts() { run(ACCOUNTS, {}); }
  estimate(t, id, e) { return estimateView(t, id, e); }

  tick(cx) {
    const o = this.open();
    this.asst = shared(STORE_KEY)?.assistant ?? null;
    this.readChat(cx, o);
    // A new agent shown: its boxes and recap reset first, so the visit below is asked once per opening.
    const key = o && this.showing() ? `${o.ws}/${o.agent}/${o.at}` : null;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.note = null;
      this.closeForm();
      if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
      this.page.open(this.showing() ? o : null, cx);
      this.about = o?.finding ?? null;   // Discuss from a report or Needs you: the conversation is about that finding
      this.chat = null; this.chatText = null;
      for (const d of Object.values(this.drafts ?? {})) d.box.release();
      this.drafts = {}; this.snoozing = null; this.parts = {};
      const a0 = this.agentOf(o);
      // A task opened from elsewhere; the tasks begin with none open. Its page isn't a conversation about a finding.
      this.tasks.leave();
      if (this.isAssistant(a0)) { this.tasks.wanted = this.about; this.about = null; }
      // Which tab: Report when it has one, else the setup (its conversation, on a narrow page); an intent (Remove…) wins.
      this.show("setup");
      this.show(a0 && this.page.reports(a0) ? "report" : "chat");
      const it = shared(INTENT_KEY);
      if (o && it && it.ws === o.ws && it.agent === o.agent && Date.now() - Number(it.at ?? 0) < 10000) {
        setShared(INTENT_KEY, null);
        if (it.tab === "setup" || it.tab === "report") this.show(it.tab);
        if (it.remove && a0) { this.show("setup"); this.askRemove(a0, cx); }
        // "show/agent/<ws>/<agent>/setup/<kind | approve-<source>>": that kind's form, or exactly what each read runs (its
        // one press approves them).
        if (it.add && a0 && !it.remove) { this.show("setup"); this.page.add(a0, it.add, cx); }
        if (it.approve && a0 && !it.remove && (a0.sources ?? []).some((x) => x.id === it.approve)) { this.show("setup"); this.page.details = true; }
      }
      // A form left for Connect: back on this agent's Setup as it was (its picks, boxes and what was listed).
      const pk = this.parked;
      if (pk && !this.form && a0 && pk.key === `${a0.ws}/${a0.id}`) {
        if (Date.now() - pk.at < PARK_MS) { this.show("setup"); this.openForm(pk.form, pk.boxes); this.parked = pk; this.slackBack(a0, cx); } else this.parked = null;
      }
      if (o && Date.now() - (this.accountsAt ?? 0) > 60e3) this.lookAccounts(cx);
      // While you were away: kept as it was when the screen came up, and the visit moves on (nothing is handled).
      this.away = null; this.awayFor = null;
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
    if (o && o.agent !== "new" && this.showing() && !this.pending && switcherHere()) {
      const a = this.agentOf(o), shows = a && this.page.view(a) === "report";
      const unseen = (!shows || this.isAssistant(a) ? [] : a.report?.active ?? []).filter((f) => !f.looked).map((f) => f.id).filter((id) => !(this.seenAsked ??= new Set()).has(`${o.ws}/${o.agent}/${id}`));
      if (unseen.length) { for (const id of unseen) this.seenAsked.add(`${o.ws}/${o.agent}/${id}`); ask({ action: "seen", ws: o.ws, agent: o.agent, findings: unseen }); }
    }
    if (this.form?.kind === "slack" && this.onlySlack(this.agentOf(o))) cx.notify();
    if (this.pending) {
      const a = (shared(ANSWER_KEY) ?? {})[this.pending.id];
      if (a) {
        const what = this.pending.what, asked = this.pending.for;
        // Read once: taken out of the answers as they are now (others' answers stay).
        const left = { ...(shared(ANSWER_KEY) ?? {}) }; delete left[this.pending.id]; setShared(ANSWER_KEY, left);
        this.pending = null;
        // Its answer belongs to the agent it was asked for: another one is shown now, so it's dropped.
        if (asked !== `${o?.ws}/${o?.agent}`) { cx.notify(); return; }
        if (what.startsWith("task-")) { this.tasks.answered(what, a, cx); return; }
        // Refused, or what it would delete couldn't be read: said where the press was. Refused, it's read again.
        if (!a.ok && (what === "remove" || what === "removal") && this.form?.kind === "remove") this.form = { ...this.form, files: null, asked: what === "removal", why: a.error || "That didn't work" };
        else if (!a.ok) this.note = { text: a.error || "That didn't work", tone: "blocked" };
        else if (what === "build") { this.closeForm(); this.note = { text: a.copied ? "The task is on the clipboard: paste it into an agent. What it writes waits here for your approval." : `Opened ${a.preset ?? "an agent"} in a new tab. What it writes waits here for your approval.`, tone: "muted" }; }
        else if (what === "work") { if (this.form?.kind === "work") this.closeForm(cx); }
        else if (what === "rename" && this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (what === "removal" && this.form?.kind === "remove") this.form = { ...this.form, files: a.files ?? [] };
        else if (what === "remove") { this.closeForm(); setShared(OPEN_KEY, { ws: o?.ws, agent: "new", at: Date.now() }); }
        cx.notify();
      } else if (Date.now() - this.pending.at > (this.pending.wait ?? ASK_WAIT_MS)) {
        if (this.pending.what === "removal" && this.form?.kind === "remove") this.form = { ...this.form, asked: false };
        this.pending = null;
        this.note = { text: switcherHere() ? "No answer from the sidebar: try again" : "Show the sidebar to do this", tone: "blocked" };
        cx.notify();
      }
    }
    if (this.form?.kind === "remove" && !this.form.asked) this.readRemoval(cx);
    this.page.tick(cx);
    if (this.showing()) { this.tasks.tick(cx, this.agentOf(o)); this.spaces.tick(cx, this.agentOf(o)); this.write.tick(cx, this.agentOf(o)); this.learned.tick(cx, this.agentOf(o)); this.uses.tick(cx, this.agentOf(o)); }
    else { if (this.spaces.key) this.spaces.tick(cx, null); this.write.tick(cx, null); this.learned.tick(cx, null); } // another screen: what's still in a box is saved
    this.typing.tick(cx);
  }

  // wait: how long its answer may take, when that's longer than most.
  send(fields, what, cx, wait) {
    if (this.pending) return;
    if (!switcherHere()) { this.note = { text: "Show the sidebar to do this", tone: "blocked" }; cx.notify(); return; }
    this.note = null;
    this.pending = { ...ask(fields), what, wait, for: `${fields.ws ?? this.open()?.ws}/${fields.agent ?? this.open()?.agent}` };
    cx.notify();
  }

  render(cx) {
    if (this.dialog) return this.dialog.render();
    const t = theme();
    const o = this.open();
    const shell = v_flex().id("always").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      // Escape closes what's open inline: Rename, then a snooze's choices, then a form (a source's, the model and account, a
      // removal's confirmation).
      .when(Boolean(this.renameIn || this.snoozing || this.form || this.tasks.openId), (el) => el.on_action("overlay.close", (_e, cx) => {
        cx.stop_propagation();
        if (this.renameIn) { this.renameIn.release(); this.renameIn = null; }
        else if (this.snoozing) this.snoozing = null;
        else if (this.form) this.closeForm();
        else this.tasks.escape();
        cx.notify();
      }));
    const def = o ? defOf(o.ws) : null;
    if (!o || !def) return shell.items_center().justify_center().text_color(t.dim).child("Choose an agent in Agents.");
    const page = (...kids) => shell.child(v_flex().id("always-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
      .child(v_flex().w_full().max_w(720).px(32).pt(28).pb(32).children(kids.filter(Boolean))));
    const stop = (_e, cx) => cx.stop_propagation();
    const btn = (id, label, main, go, { off = false, why = null, tip = null } = {}) => h_flex().id(id).h(30).px(12).flex_none().rounded(6).items_center().justify_center()
      .text_size(12.5).font_medium().border(1).border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
      .when(off, (el) => el.opacity(0.45))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .when(off && Boolean(why), (el) => el.tooltip(why))
      .when(!off && Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", stop)
      .on_click((e, cx) => { cx.stop_propagation(); if (!off) go(cx, e); })
      .child(label);
    const link = (id, label, go) => div().id(id).flex_none().text_size(12.5).text_color(t.accent).underline().cursor_pointer()
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => go(cx)).child(label);
    // The file that says who the assistant is doesn't read: there's no row for it anywhere, so an agent's page says so.
    const lost = this.asst?.corrupt && o.agent !== "new" ? { text: `The file that says who your assistant is is damaged (${this.asst.corrupt}). It's left as it is. To go on, make an agent your assistant again: the damaged file is set aside.`, tone: "blocked" } : null;
    const said = this.note ?? lost;
    const noteEl = said ? div().id("always-note").flex_none().px(20).py(8).border_b(1).border_color(t.border).text_size(12).text_color(said.tone === "blocked" ? t.blocked : t.muted).child(said.text) : null;
    const busy = Boolean(this.pending);
    const ui = { btn, link, busy, noteEl };

    if (o.agent === "new") return this.page.render(t, def, null, shell, ui);

    const store = shared(STORE_KEY);
    this.asst = store?.assistant ?? null;
    const entry = store?.ws?.[o.ws];
    const a = entry?.agents?.find((x) => x.id === o.agent) ?? null;
    if (!a) {
      return page(div().text_size(18).font_semibold().child("That agent isn't here"),
        div().mt(6).text_size(12.5).text_color(t.muted).child(store ? `No always-on agent ${o.agent} in ${def.name}. It may have been removed.` : "Reading…"),
        entry?.corrupt ? div().mt(10).text_size(12.5).text_color(t.blocked).child(`${def.name}'s agents file is damaged (${entry.corrupt}). It's left as it is: nothing reads or writes it.`) : null);
    }
    return this.page.render(t, def, a, shell, ui);
  }

  // Report: While you were away, then the report.
  reportSide(t, a, ui) {
    if (this.isAssistant(a)) return this.tasks.draw(t, a, ui);
    const out = [];
    const next = Math.min(...(a.sources ?? []).map((s) => s.next ?? Infinity));
    out.push(div().id("always-sub").mb(14).text_size(12).text_color(t.muted).child([a.row?.status === "checking" ? "Checking…" : Number.isFinite(next) ? `Next check ${when(next)}` : "No check is scheduled", `${a.turnsUsed ?? 0} of ${a.dailyTurns} reviews used today`, a.mode === "trial" ? "in a trial, nothing alerts you" : null].filter(Boolean).join(" · ")));
    out.push(...this.awaySection(t, a, ui), ...this.report(t, a, ui));
    return out;
  }
  // Part of a long list, and the way to the rest: one render draws only so much (it has 50 ms).
  part(t, key, list, size, { link }) {
    const last = Math.max(0, Math.ceil(list.length / size) - 1), at = Math.min(this.parts[key] ?? 0, last), go = (n) => (cx) => { this.parts[key] = n; cx.notify(); };
    return { from: at * size, rows: list.slice(at * size, (at + 1) * size), nav: last ? [h_flex().id(`always-${key}-pages`).mt(8).mb(4).gap(12).items_center().child(div().text_size(11.5).text_color(t.muted).child(`${at * size + 1} to ${Math.min(list.length, (at + 1) * size)} of ${list.length}`))
      .when(at > 0, (el) => el.child(link(`always-${key}-prev`, "Back", go(at - 1)))).when(at < last, (el) => el.child(link(`always-${key}-next`, "Next", go(at + 1))))] : [] };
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
  // A form's boxes, made as it opens (a press): { key: [value, placeholder, rows, enter] } (enter: what Enter does in it).
  openForm(form, boxes = {}) {
    this.closeForm();
    this.boxSpec = boxes;
    for (const [k, [value, placeholder, rows, enter, change]] of Object.entries(boxes)) {
      this.boxes[k] = rows ? TextareaState.new({ value, rows, placeholder }) : InputState.new({ value, placeholder });
      this.boxes[k].on("change", (_e, cx) => { change?.(cx); cx.notify(); });
      if (enter) this.boxes[k].on("submit", (_e, cx) => enter(cx));
      this.boxes[k].on("focus", () => { this.inBox = k; }); this.boxes[k].on("blur", () => { if (this.inBox === k) this.inBox = null; });
    }
    this.inBox = null;
    this.form = form;
  }

  // Another page of the recap, read from the agent's own file (not shared state) with the same since.
  awayTurn(a, page, cx) {
    const since = this.away?.since ?? null, key = this.awayFor;
    cx.spawn(async (cx) => {
      const text = await readTextFile(statePath(home(), a)).catch(() => null);
      if (this.awayFor !== key) return;
      const r = text == null ? null : awayRecap(a, parseState(text), since, { page, size: AWAY_ROWS });
      if (r) { this.away = { ...r, since }; cx.notify(); }
    });
  }
  awaySection(t, a, { link }) {
    const r = this.away;
    if (!r) return [];
    const pages = Math.ceil(r.total / AWAY_ROWS);
    const out = [div().id("always-away").text_size(12).text_color(t.muted).child("While you were away"),
      div().mt(4).mb(6).text_size(12).text_color(t.muted).child(`${r.since ? `Since ${when(r.since)}` : "Since you last looked"} · ${r.counts.open} open · ${r.counts.changed} other ${r.counts.changed === 1 ? "change" : "changes"} · ${r.counts.resolved} resolved${r.counts.gaps ? ` · ${r.counts.gaps} not covered` : ""}`)];
    for (const g of r.gaps ?? []) out.push(div().id(`always-away-gap-${g.id}`).mt(2).text_size(12.2).text_color(t.blocked).child(`Not covered: ${g.title}${g.lastOk ? ` since ${when(g.lastOk)}` : ""}. Nothing is known about it for that time.`));
    const words = { open: "Open", changed: "Changed", resolved: "Resolved" };
    r.rows.slice(0, AWAY_ROWS).forEach((x, i) => out.push(h_flex().id(`always-away-${i}`).mt(3).gap(8).items_center().text_size(12.2)
      .child(div().w(70).flex_none().text_size(11).text_color(x.group === "open" ? t.working : t.muted).child(words[x.group]))
      .child(div().flex_1().min_w(0).truncate().tooltip(x.reason ?? "").child(x.title))));
    if (pages > 1) out.push(h_flex().id("always-away-pages").mt(8).gap(10).items_center()
      .child(div().text_size(11.5).text_color(t.muted).child(`${r.page * AWAY_ROWS + 1} to ${Math.min(r.total, (r.page + 1) * AWAY_ROWS)} of ${r.total}`))
      .when(r.page > 0, (el) => el.child(link("always-away-prev", "Back", (cx) => this.awayTurn(a, r.page - 1, cx))))
      .when(r.page < pages - 1, (el) => el.child(link("always-away-next", "Next", (cx) => this.awayTurn(a, r.page + 1, cx)))));
    out.push(div().h(22).flex_none());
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
    const reset = (cx) => { this.modelIn.set_value(""); cx?.notify(); };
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
      const models = [...new Set([...this.modelsOf(prov), ...(r.own.model ? [r.own.model] : []), ...(eng.model ? [eng.model] : [])])];
      const { shown, more } = shownModels(models, this.modelIn.value(), eng.model || r.own.model, SHORT_LIST);
      const def = r.own.model ? `Default (${r.own.model})` : prov === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : "Default";
      out.push(label("model", eng.preset && r.own.model ? `Model: Default is what ${eng.preset} sets` : "Model"));
      out.push(h_flex().gap(6).flex_wrap().items_center()
        .child(this.chips(t, [{ id: `${idp}-model-default`, label: def, on: !eng.model, go: () => { eng.model = null; } },
          ...shown.map((m) => ({ id: `${idp}-model-${m}`, label: m, on: eng.model === m, go: () => { eng.model = m; this.modelIn.set_value(""); } }))]))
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
  // The models a program offers: Herdr's own list, and what it listed itself.
  modelsOf(prov) { return [...(KNOBS[prov]?.models ?? []), ...(prov === "codex" ? this.codexModels : []), ...(this.listed[prov] ?? [])]; }
  // One line for what an engine runs on: "Claude · sonnet · high effort · Default account".
  engineLine(ws, eng) {
    const r = resolved(ws, eng);
    const listed = this.accounts?.[r.provider] ?? null;
    const acct = ACCOUNT_PROVIDERS.includes(r.provider) ? (accountChoices(listed, r.provider, eng.account, { inherited: r.own.account ?? "" }).find((x) => x.on)?.label ?? "Default account") : "its own sign-in";
    return [`${PROVIDER_NAMES[r.provider] ?? r.provider}${eng.preset ? ` (${eng.preset})` : ""}`, r.model ?? "its default model", r.effort ? `${r.effort} effort` : null, acct === "Default" ? "Default account" : acct].filter(Boolean).join(" · ");
  }

  // A form's labelled box: (key, label, …, rows, extra) => element.
  fieldIn(t) {
    return (key, label, _value, _placeholder, rows = 0, extra = null) => !this.box(key) ? div() : v_flex().id(`always-f-${key}`).mt(8)
      .child(div().mb(4).text_size(11.5).text_color(t.dim).child(label))
      .child(rows ? div().h(20 * rows + 16).child(Textarea.new(this.box(key)).size_full().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        : h_flex().gap(8).items_center().child(h_flex().flex_1().min_w(0).h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground))).when(Boolean(extra), (el) => el.child(extra)));
  }
  // Every source form's last row: its button, Cancel, and while the button is off the reason in words beside it (never only
  // on hover; it keeps its room, so on a narrow page the rest goes under it); side: another way, at the right. busy: another change of this agent is being saved.
  formFoot(t, [id, label], closeId, go, why, { btn, busy, side = null }) {
    const off = busy ? "One moment, saving the last change…" : why;
    return h_flex().id(`${id}-foot`).mt(12).gap(8).flex_wrap().items_center()
      .child(btn(id, label, true, go, { off: Boolean(off) }))
      .child(btn(closeId, "Cancel", false, (cx) => this.closeForm(cx)))
      .child(div().id(`${id}-why`).flex_1().min_w(off ? 180 : 0).text_size(11.5).text_color(t.muted).child(off ?? ""))
      .when(Boolean(side), (el) => el.child(side));
  }
  // The open source form, whichever kind it is (null for none).
  drawForm(t, a, { btn, link, busy }, send) {
    const draw = { source: "sourceForm", slack: this.form?.token ? "slackTokenForm" : "slackForm", github: "githubForm", googlecalendar: "calendarForm", gmail: "gmailForm", markdown: "markdownForm", build: "buildForm" }[this.form?.kind];
    return draw ? this[draw](t, a, { btn, link, busy, field: this.fieldIn(t), send }) : null;
  }

  // Remove agent…: at the end of Details, and under the empty setup's words while nothing is set up.
  removeLink(a, { link }) { return h_flex().child(link("always-remove-open", "Remove agent…", (cx) => this.askRemove(a, cx))); }
  askRemove(a, cx) { this.closeForm(); this.form = { kind: "remove", of: { ws: a.ws, agent: a.id }, files: null, asked: false, why: null }; this.readRemoval(cx); cx.notify(); }
  // What it would delete, asked for once nothing else is on its way.
  readRemoval(cx) {
    if (this.pending) return;
    this.send({ action: "removal", ...this.form.of }, "removal", cx);
    if (this.pending) this.form = { ...this.form, asked: true };
  }
  // The question, with what it would delete, in place of Setup's foot: in sight whatever is set up, and however long that is.
  removeFoot(t, a, { btn, busy }) {
    const { files, why } = this.form;
    const what = files == null ? (why && !busy ? null : "Reading what it would delete…") : files.length ? `It deletes its local history: ${files.length} file${files.length === 1 ? "" : "s"} (${files.slice(0, 6).join(", ")}${files.length > 6 ? ", …" : ""}). Its name can be used again; nothing of this one comes back.` : "It has no local history yet. Its name can be used again.";
    return v_flex().id("always-remove").flex_none().px(24).py(14).gap(4).border_t(1).border_color(t.border)
      .child(div().text_size(12.5).font_medium().child(`Remove ${a.name}?`))
      .when(Boolean(why), (el) => el.child(div().id("always-remove-why").text_size(12.2).text_color(t.blocked).child(why)))
      .when(Boolean(what), (el) => el.child(div().id("always-remove-what").text_size(12.2).text_color(t.muted).child(what)))
      .when(this.isAssistant(a), (el) => el.child(div().id("always-remove-assistant").mt(2).text_size(12.5).text_color(t.foreground).child(leaveWords(this.asst))))
      .child(h_flex().mt(6).gap(8)
        .child(btn("always-remove-go", "Remove agent", true, (cx) => this.send({ action: "remove", ws: a.ws, agent: a.id, files }, "remove", cx), { off: busy || files == null }))
        .child(btn("always-remove-close", "Cancel", false, (cx) => this.closeForm(cx))));
  }

  // The form of a connected service's source: new (src null) or a source's Edit.
  openKind(a, kind, src, cx) {
    if (kind === "slack") (src?.meta?.secret ? this.openSlackTokenForm(a, src, cx) : this.openSlackForm(a, src));
    else if (kind === "github") this.openGithubForm(a, src);
    else if (kind === "googlecalendar") this.openCalendarForm(a, src);
    else if (kind === "gmail") this.openGmailForm(a, src);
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
        .on_click((_e, cx) => { pickAccount(f, c.id); f.choosing = false; if (f.kind === "slack") this.slackBack(a, cx); cx.notify(); })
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
    this.parked = { key: `${a.ws}/${a.id}`, at: Date.now(), form: f, boxes: this.typed() };
  }
  // The open form's boxes as they stand, to open it with again.
  typed() { return Object.fromEntries(Object.entries(this.boxSpec ?? {}).map(([k, [, ...rest]]) => [k, [String(this.boxes?.[k]?.value() ?? ""), ...rest]])); }
  // Add from a form: parked, and Connectors opens on adding that service's account (service null: on the list, to check one).
  connectHere(a, service, conns) {
    this.park(a, conns);
    openConnectors(a.ws, service);
  }
  // Look at this Mac's accounts again (Connectors' Check again: Claude's sign-ins, each connector, gh's logins), and at one
  // of the workspace's connections too when it's named. Returns the asks' ids (answered in CONNECTORS_ANSWER_KEY).
  lookConnectors(ws = null, connection = null) {
    const q = shared(CONNECTORS_ASK_KEY), one = (x) => ({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), ...x });
    const asks = [one({ action: "accounts" }), ...(connection ? [one({ action: "check", ws, connection })] : [])];
    setShared(CONNECTORS_ASK_KEY, [...(Array.isArray(q) ? q : []), ...asks]);
    return asks.map((x) => x.id);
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
  // herdr-ws-secret, never seen here). An answer for an account no longer picked, or for an older load, is dropped; a form
  // left for Connectors gets its answer too, so it isn't still loading when it comes back.
  // box: the search box whose words a Slack account is searched for.
  loadBrowse(a, cx, { more = false, box = "slchan" } = {}) {
    const f = this.form;
    if (!f || !PICKS[f.kind] || (!f.connection && !f.secret) || f.browse?.loading || f.browse?.loadingMore) return;
    if (more && !f.browse?.data?.next) return;
    // A Slack account read through its connector searches (it has no "list everything"): the words in the search box.
    const query = f.kind === "slack" && f.connection && !more ? this.val(box) : null;
    if (f.kind === "slack" && f.connection && !more && !String(query ?? "").trim()) return;
    if (f.kind === "slack" && !more) Object.assign(f, { from: box, said: null });
    const t = browseTicket(f, { more, query }), secret = t.secret;
    const app = appHome(), name = KIND_NAMES[f.kind];
    cx.notify();
    cx.spawn(async (cx) => {
      const r = t.connection
        ? await exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", `${app}/mods/ws-switcher/connectors/cli.js`, "browse", "--ws", a.ws, "--agent", a.id, "--connection", t.connection, ...(t.query ? ["--query", t.query] : []), ...(t.after ? ["--after", t.after] : [])], { timeout: 240000 }).catch(() => null)
        : await exec(`${app}/mods/ws-switcher/bin/herdr-ws-secret`, ["run", "--workspace", a.ws, "--timeout", "20", "--env", `SLACK_TOKEN=${secret}`, "--",
          "node", `${app}/mods/ws-switcher/always/slack-read.mjs`, "--browse"], { timeout: 30000 }).catch(() => null);
      // What a connector's search cost counts for this agent: the switcher reads it from the log now.
      if (t.connection) ask({ action: "searched", ws: a.ws, agent: a.id });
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
          if (this.form === f && this.box("slname") && !this.val("slname")) this.box("slname").set_value(`Slack · ${d.teamName}`);
        } else Object.assign(f, { me: d.me?.id ?? null, meName: d.me?.name ?? null });
      }
      if (f.kind === "slack" && t.connection) { tellApart(f); if (this.form === f) return this.lookTalks(a, cx); }
      cx.notify();
    });
  }
  // The DMs of the people picked in Slack's form, looked up (connectors' talks: which conversation each one is, never a
  // message), with the handles of those who share a name; those picked meanwhile go next. A form left for Connectors gets its
  // answer too.
  lookTalks(a, cx, again = false) {
    const f = this.form, t = lookTicket(f, { again });
    cx.notify();
    if (!t) return;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", `${appHome()}/mods/ws-switcher/connectors/cli.js`, "talks", "--ws", a.ws, "--agent", a.id, "--connection", t.connection, ...(t.asks.length ? ["--ids", t.asks.join(",")] : []), ...(t.handles.length ? ["--handles", t.handles.join(",")] : []), ...(t.own ? ["--own"] : [])], { timeout: 240000 }).catch(() => null);
      ask({ action: "searched", ws: a.ws, agent: a.id });
      let j = null;
      try { j = JSON.parse(String(r?.stdout ?? "").trim() || "null"); } catch { j = null; }
      if (!takeLook(f, t, j ?? { ok: false, error: r ? "Slack couldn't be asked" : "Slack took too long to answer" })) return;
      if (this.form !== f) return cx.notify();
      // Its conversation is in the list, or needs a name first: on to that, from the box the link is in.
      if (t.link && !f.link && linkIn(this.val("slchan"))) this.slackNext(a, cx);
      if (t.link && f.link === t.link && f.link.state === "name") { this.box("sllink").set_value(""); if (this.inBox === "slchan") cx.timer.after(60, () => { if (this.form === f) this.box("sllink")?.focus(); }); }
      this.lookTalks(a, cx);
    });
  }
  // A form's step 2: Load, then what the account lists as it stands (pickerView): searched (past the first page: Search
  // further asks the account for the rest), each stop with its own words and way on (no permission, empty, no match).
  // At most LIST_CEILING rows a render (alwayslistfacts.js listDraw). on/toggle/label: one row's pick, its press and its words.
  resourcePart(t, a, f, idp, { btn, link, note }, { searchKey, hint, on, toggle, label, side = null, account = "This account" }) {
    const p = PICKS[f.kind];
    const q = searchKey ? this.val(searchKey) : "";
    const v = pickerView(f, { query: q, account }), hits = listDraw(v.hits);
    const b = f.browse ?? {}, d = b.data ?? null, loading = Boolean(b.loading), more = Boolean(b.loadingMore);
    const has = (x) => v.actions.includes(x);
    const gone = unlisted(f);
    const ways = h_flex().mt(6).gap(10).items_center()
      .when(has("connectors"), (el) => el.child(link(`${idp}-connectors`, "Open Connectors", () => openConnectors(a.ws))))
      .when(has("claude-connectors"), (el) => el.child(link(`${idp}-regrant`, "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL))))
      .when(has("gh-refresh"), (el) => el.child(link(`${idp}-regrant`, this.copied === `${idp}-regrant` ? steady("Copied", `Copy ${GH_REFRESH_COMMAND}`) : steady(`Copy ${GH_REFRESH_COMMAND}`, "Copied"),(cx) => this.copy(`${idp}-regrant`, GH_REFRESH_COMMAND, cx))))
      .when(has("clear"), (el) => el.child(link(`${idp}-clear`, "Clear search", (cx) => { this.box(searchKey)?.set_value(""); cx.notify(); })))
      .when(has("further"), (el) => el.child(btn(`${idp}-further`, steady(more ? "Listing more…" : q ? "Search further" : `List more ${p.many}`, `List more ${p.many}`), v.state === "no_match", (cx) => this.loadBrowse(a, cx, { more: true }), { off: more, why: FURTHER_COST[f.kind] })));
    const listedWords = !d ? "" : `Listed for ${d.me?.name ? (f.kind === "github" ? `@${d.me.name}` : d.me.name) : d.teamName ?? account}: ${v.list.length} ${v.list.length === 1 ? p.one : p.many}${d.next ? ` so far (more exist: Search further reads the next page, ${FURTHER_COST[f.kind]})` : d.complete ? " (all of them)" : ""}`;
    const searchBox = searchKey && this.box(searchKey) && d && v.list.length > 0 ? h_flex().id(`${idp}-search`).mt(6).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .child(Input.new(this.box(searchKey)).w_full().text_size(12.5).text_color(t.foreground)) : null;
    return v_flex()
      .child(h_flex().gap(10).items_center()
        .child(btn(`${idp}-load`, steady(loading ? "Loading…" : d || b.error ? "Load again" : p.load, p.load), !d && !b.error, (cx) => this.loadBrowse(a, cx),
          { off: (!f.connection && !f.secret) || loading || more, why: "Pick an account first" }))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(hint)))
      .when(Boolean(v.text) && v.state !== "no_match", (el) => el.child(note(`${idp}-${v.state === "empty" ? "none" : v.state === "error" || v.state === "rate" || v.state === "plan" ? "error" : v.state}`, v.text, v.state === "empty" ? "muted" : "blocked")))
      .when(Boolean(d) && v.list.length > 0, (el) => el.child(note(`${idp}-listed`, `${listedWords}${side ? side(d) : ""}`, "foreground")))
      .when(Boolean(b.moreError), (el) => el.child(note(`${idp}-more-error`, `${b.moreError}: what's listed stays. Try again.`, "blocked")))
      .when(gone.length > 0, (el) => el.child(note(`${idp}-unlisted`, `${account} doesn't list ${gone.join(", ")} now. ${gone.length === 1 ? "It stays" : "They stay"} picked and nothing is read in ${gone.length === 1 ? "its" : "their"} place: the watch shows ${gone.length === 1 ? "it" : "them"} as not covered. Take ${gone.length === 1 ? "it" : "them"} out with × if that's for good.`, "blocked")))
      .when(Boolean(searchBox), (el) => el.child(searchBox))
      .when(v.state === "list" || v.state === "no_match", (el) => el.child(v_flex().id(`${idp}-list`).mt(4).flex_none()
        .children(hits.rows.map((x, i) => h_flex().id(`${idp}-row-${i}`).h(26).px(8).gap(8).items_center().rounded(4).cursor_pointer()
          .when(on(x), (e2) => e2.bg(t.selected)).hover((s2) => s2.bg(t.selected)).text_size(12.2)
          .on_click((_e, cx) => { toggle(x); cx.notify(); })
          .child(div().w(14).flex_none().text_color(on(x) ? t.accent : t.dim).child(on(x) ? "✓" : "○"))
          .child(div().flex_1().min_w(0).truncate().child(label(x)))
          .when(Boolean(x.timeZone) || Boolean(x.system), (e2) => e2.child(div().flex_none().text_size(11).text_color(t.dim).child(x.timeZone ?? (x.system ? "built in" : ""))))))
        .when(hits.more > 0, (e2) => e2.child(note(`${idp}-more`, `${hits.more} more — type to filter`)))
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

  // + Slack (src null) or a Slack source's Edit, on a connected account: people and channels found by one search (names
  // only, never a message) and picked in any mix, a person for your DM with them (slackpick.js has the rules).
  openSlackForm(a, src) {
    const m = src?.meta?.kind === "slack" ? src.meta : null, who = (cx) => this.loadBrowse(a, cx, { box: "slwho" });
    const search = (cx) => (!linkIn(this.val("slchan")) ? this.loadBrowse(a, cx) : ["refused", "failed"].includes(this.form.link?.state) ? this.lookTalks(a, cx, true) : this.slackLink(a, cx, true)), name = (cx) => this.nameLink(a, cx);
    // A name Herdr gave it ("Slack · Acme", "Slack · Acme 2") goes with its account; one somebody typed stays.
    const own = Boolean(m?.connectionName) && String(src.title).replace(/ \d+$/, "") === `Slack · ${m.connectionName}`;
    this.openForm({ kind: "slack", edit: src?.id ?? null, title: src?.title ?? null, named: own ? m.connection : null, secret: null, connection: m?.connection ?? null, browse: null, gen: 0, team: m?.team ?? null, teamName: m?.teamName ?? null,
      origin: m?.origin ?? null, me: m?.me ?? null, meName: null, chans: { ...(m?.channels ?? {}) }, kinds: { ...(m?.kinds ?? {}) }, people: { ...(m?.people ?? {}) }, waits: [], looking: null, dms: { ...(m?.dms ?? {}) }, who: {}, handles: {}, link: null, said: null, from: null,
      everyone: !Object.keys(m?.people ?? {}).length, adding: false, lookback: m?.lookbackDays ?? SLACK_STARTS[0], begun: Boolean(src?.lastOk) }, {
      slchan: ["", "A person, a channel, or a pasted Slack link", 0, search, (cx) => this.slackLink(a, cx)], slwho: ["", "A person", 0, who], sllink: ["", "A name for it here", 0, name],
    });
    (this.parts ??= {})["slack-picks"] = 0;
    this.onlySlack(a);
  }
  // The workspace's only connected Slack account is picked as it is; with several the person says which.
  onlySlack(a) {
    const f = this.form, own = a && f?.kind === "slack" && !f.token && !f.connection ? pickable(shared(CONNECTORS_KEY)?.ws?.[a.ws], "slack") : [];
    return own.length === 1 && pickAccount(f, own[0].id);
  }
  slackForm(t, a, { btn, link, busy, send }) {
    const f = this.form, editing = Boolean(f.edit), st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "slack", f.connection), c = st.state === "picked" ? st.connection : null;
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const head = (id, text) => div().id(id).mt(16).mb(6).text_size(11.5).text_color(t.muted).child(text);
    const choosing = !c || Boolean(f.choosing), who = c?.identity, whose = !who ? "" : `${c.name}${who.teamName && who.teamName !== c.name ? ` (${who.teamName})` : ""}, as ${who.userName}`;
    const rows = pickedRows(f), page = this.part(t, "slack-picks", rows, PICK_ROWS, { link }), said = saidNow(f), out = [];
    const title = () => (f.title && (!f.named || f.named === f.connection) ? f.title : this.freeTitle(a, `Slack · ${c?.name ?? ""}`));
    const go = (cx) => send({ source: { kind: "slack", id: f.edit ?? undefined, title: title(), connection: f.connection, team: who?.team ?? f.team, ...picked(f), lookbackDays: f.lookback } }, null, cx);
    if (c && !choosing) out.push(...this.slackSearch(t, a, f, "slchan", c.name, { btn, link, note }));
    if (rows.length) {
      out.push(head("always-sl-picks-head", "It will read"), v_flex().id("always-sl-picks").children(page.rows.map((x, i) => h_flex().id(`always-sl-pick-${i}`).h(30).gap(10).items_center().border_b(1).border_color(t.border).text_size(12.5)
        .child(div().flex_1().min_w(0).truncate().child(x.name)).child(div().flex_none().text_size(11.5).text_color(x.state === "failed" ? t.working : t.muted).child(x.kind))
        .child(h_flex().id(`always-sl-out-${i}`).w(22).h(22).flex_none().items_center().justify_center().rounded(4).cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.selected).text_color(t.foreground)).tooltip("Take it out")
          .on_click((_e, cx) => { takeOut(f, x.key); this.slackLink(a, cx, true); cx.notify(); }).child("×")))), ...page.nav);
    }
    if (said) out.push(h_flex().id("always-sl-said").mt(6).gap(10).items_start().child(div().flex_1().min_w(0).text_size(11.5).text_color(t.working).child(said.text))
      .when(said.again, (el) => el.child(link("always-sl-again", "Try again", (cx) => this.lookTalks(a, cx, true)))));
    if (asksWho(f)) out.push(...this.slackWho(t, a, f, c, { btn, link, note, head }));
    // Where a conversation's first read starts: one read already goes on from where it was.
    if (rows.length) out.push(head("always-sl-back-head", f.begun ? "Start what you add now with the last" : "Start with the last"), this.chips(t, SLACK_STARTS.map((d) => ({ id: `always-sl-back-${d}`, label: daysOf(d), on: f.lookback === d, go: () => { f.lookback = d; } }))));
    return v_flex().id(editing ? "always-slack-edit" : "always-slack").mt(8).p(12).rounded(8).bg(t.raised)
      .child(h_flex().id("always-sl-head").gap(8).items_center().child(div().flex_none().text_size(12.5).font_medium().child("Slack"))
        .child(div().id("always-sl-whose").flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(whose))
        .when(Boolean(c) && st.conns.length > 1 && !f.choosing, (el) => el.child(link("always-sl-other", "Change account", (cx) => { f.choosing = true; cx.notify(); }))))
      .when(choosing, (el) => el.child(div().mt(8).child(this.accountPart(t, a, f, "always-sl", { btn, link, note }))))
      .children(out)
      .child(this.formFoot(t, editing ? ["always-sl-save", "Save Slack"] : ["always-sl-add", "Add Slack"], editing ? "always-sl-close-edit" : "always-sl-close", go, whyNot(f, this.slackOrigin(a, f)), { btn, busy,
        side: editing ? null : link("always-sl-token", "Use a Slack token instead", (cx) => this.otherSlack(a, cx)) }));
  }
  // Between the two ways of reading Slack, a connected account and a token: the form left is there again, as it was, on the
  // way back.
  otherSlack(a, cx) {
    const f = this.form, was = { form: f, boxes: this.typed() }, back = f.other ?? null;
    f.other = null;
    if (back) this.openForm(back.form, back.boxes); else if (f.token) this.openSlackForm(a, null); else this.openSlackTokenForm(a, null, cx);
    this.form.other = was;
    this.slackBack(a, cx);
    cx.notify();
  }
  // Who the form's Slack account is, as Connectors verified it: { userName, origin, … }, or null.
  slackIs(a, f) { return pickable(shared(CONNECTORS_KEY)?.ws?.[a.ws], "slack").find((c) => c.id === f.connection)?.identity ?? null; }
  // Its workspace's address, or null while Slack hasn't shown it.
  slackOrigin(a, f) { return this.slackIs(a, f)?.origin ?? f.origin ?? null; }
  // A link pasted into Slack's box is looked at by itself after a short pause, or on Enter. What it is can be plain at once
  // (one already in the list, or that goes to no conversation); else the next look-up asks Slack what it opens.
  slackLink(a, cx, now = false, next = false) {
    const f = this.form;
    linkTyped(f, this.val("slchan"));
    const l = f.link, go = (cx) => {
      if (this.form !== f || f.link !== l || l.state !== "new" || !f.connection) return;
      linkLook(f, this.slackOrigin(a, f), next);
      if (!f.link) this.slackNext(a, cx);
      this.lookTalks(a, cx);
    };
    if (l?.state === "new") { if (now) go(cx); else cx.timer.after(LINK_PAUSE_MS, go); }
  }
  // The link's conversation is in the list: the box goes on with the next link pasted with it, or is free again.
  slackNext(a, cx) { this.box("slchan").set_value(restOf(this.val("slchan"))); this.slackLink(a, cx, true, true); }
  // Slack's form is back as it was left, or on another account: a link added meanwhile leaves the box, and what still waits is
  // looked up.
  slackBack(a, cx) {
    const f = this.form;
    if (f?.kind !== "slack" || f.token) return;
    if (!f.link && Object.hasOwn(f.chans, linkIn(this.val("slchan"))?.id ?? "")) this.slackNext(a, cx); else this.slackLink(a, cx, true);
    this.lookTalks(a, cx);
  }
  nameLink(a, cx) { if (linkAdd(this.form, this.val("sllink"))) { this.box("sllink").set_value(""); this.slackNext(a, cx); this.box("slchan").focus(); } cx.notify(); }
  // What stands under a link in the box: what Herdr makes of it, and a name's box when it needs one.
  slackLinkPart(t, a, f, account, { btn, link, note }) {
    const w = linkSays(f, account, this.slackIs(a, f)?.userName ?? "this account", this.slackOrigin(a, f)), ask = f.link?.state === "name", why = ask ? nameWhy(f, this.val("sllink")) : null;
    return [note("always-sl-link", w.text, w.tone),
      ask ? h_flex().id("always-sl-link-name").mt(8).gap(8).items_center()
        .child(h_flex().flex_1().min_w(0).h(30).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box("sllink")).w_full().text_size(12.5).text_color(t.foreground)))
        .child(btn("always-sl-link-add", "Add it", false, (cx) => this.nameLink(a, cx), { off: Boolean(why) })) : null,
      why ? note("always-sl-link-why", why, "muted") : null,
      w.again || w.regrant ? h_flex().mt(6).gap(12).items_center().when(Boolean(w.again), (el) => el.child(link("always-sl-link-again", "Try again", (cx) => this.lookTalks(a, cx, true))))
        .when(Boolean(w.regrant), (el) => el.child(link("always-sl-link-regrant", "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL)))) : null].filter(Boolean);
  }
  // The search box and what it found: people first (a person is your DM with them), then channels. only: people alone,
  // for whose messages count. What's found stays under the box it was searched from, and goes when the box is emptied.
  slackSearch(t, a, f, key, account, { btn, link, note }, only = null) {
    const q = this.val(key), idp = only ? "always-sl-who" : "always-sl", go = (cx) => this.loadBrowse(a, cx, { box: key });
    const mine = f.from === key, b = mine ? f.browse ?? {} : {}, d = b.data ?? null, loading = Boolean(f.browse?.loading), more = Boolean(b.loadingMore);
    const v = pickerView(mine ? f : { kind: "slack" }, { query: q, account, searches: true }), all = foundRows(mine ? f : {}).filter((x) => !only || x.person), hits = listDraw(all);
    const pasted = !only && Boolean(linkIn(q)), box = h_flex().mt(only ? 6 : 10).gap(8).items_center()
      .child(h_flex().id(`${idp}-box`).flex_1().min_w(0).h(30).px(10).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground)))
      .when(!pasted, (el) => el.child(btn(`${idp}-search`, steady(loading && mine ? "Searching…" : "Search", "Searching…"), false, go, { off: !q || loading || more })));
    if (pasted) return [box, ...this.slackLinkPart(t, a, f, account, { btn, link, note })];
    if (loading && mine) return [box, note(`${idp}-loading`, "About 10 seconds. It reads names, never messages.", "muted")];
    const has = (x) => v.actions.includes(x), stop = Boolean(v.text) && v.state !== "no_match";
    const missed = d && q && (!only || d.missed?.what === "people") ? d.missed ?? null : null, none = Boolean(d && q && !all.length) && !missed, told = !none ? "" : only ? `No one in ${account} matches “${d.query}”. Try part of their name.` : v.text ?? `Nothing in ${account} matches “${d.query}” so far.`;
    return [box,
      !only && (!q || (!d && !b.error)) ? note(`${idp}-hint`, `${pickedRows(f).length ? "" : "Any mix works: only DMs, only channels, or both. "}For a group DM, paste a link to a message in it.`, "muted") : null,
      stop ? note(`${idp}-${["error", "rate", "plan"].includes(v.state) ? "error" : v.state}`, v.text, "blocked") : null,
      none ? note(`${idp}-nomatch`, told, "working") : null,
      missed ? note(`${idp}-missed`, `Slack ${missed.why === "no_permission" ? "doesn't let this account search" : "couldn't search"} ${missed.what}${missed.why === "no_permission" ? "" : " this time"}${all.length ? `, so only ${missed.what === "people" ? "channels" : "people"} are listed` : ""}. ${missed.why === "no_permission" ? `${REGRANT.slack}, then search again.` : "Press Search to try again."}`, "working") : null,
      all.length > 0 && q ? v_flex().id(`${idp}-found`).mt(8).flex_none().rounded(6).border_1().border_color(t.border).children(hits.rows.map((x, i) => {
        const on = only ? Object.hasOwn(f.people, x.id) : isOn(f, x);
        return h_flex().id(`${idp}-row-${i}`).h(30).px(10).gap(10).items_center().cursor_pointer().when(i > 0, (el) => el.border_t(1).border_color(t.border)).when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.selected)).text_size(12.5)
          .on_click((_e, cx) => { if (only) only(x); else press(f, x); this.lookTalks(a, cx); })
          .child(div().w(14).flex_none().text_color(on ? t.accent : t.dim).child(on ? "✓" : "○"))
          .child(h_flex().flex_1().min_w(0).gap(8).items_center().child(div().min_w(0).truncate().child(x.name)).when(Boolean(x.more), (el) => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(x.more))))
          .child(div().flex_none().text_size(11.5).text_color(t.muted).child(only ? "" : x.kind));
      })) : null,
      hits.more > 0 && q ? note(`${idp}-more`, `${hits.more} more. Use more words, then Search.`, "muted") : null,
      v.stale && d && all.length > 0 ? note(`${idp}-stale`, `This is what “${d.query}” found. Press Search for “${q}”.`, "muted") : null,
      b.moreError ? note(`${idp}-more-error`, `${b.moreError}: what's listed stays. Try again.`, "blocked") : null,
      has("further") || has("connectors") || has("claude-connectors") ? h_flex().mt(6).gap(12).items_center()
        .when(has("further") && Boolean(q), (el) => el.child(link(`${idp}-further`, steady(more ? "Searching…" : "Search further", "Search further"), (cx) => this.loadBrowse(a, cx, { more: true, box: key }))))
        .when(has("connectors"), (el) => el.child(link(`${idp}-connectors`, "Open Connectors", () => openConnectors(a.ws))))
        .when(has("claude-connectors"), (el) => el.child(link(`${idp}-regrant`, "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL)))) : null].filter(Boolean);
  }
  // Whose messages count in the picked channels: everyone's, or only some people's (and yours).
  slackWho(t, a, f, c, { btn, link, note, head }) {
    const names = Object.entries(f.people), adding = !f.everyone && Boolean(c) && (f.adding || !names.length);
    const add = (x) => { pressWho(f, x); if (Object.hasOwn(f.people, x.id)) { f.adding = false; this.box("slwho")?.set_value(""); } };
    return [head("always-sl-who-head", "In channels, count messages from"),
      this.chips(t, [{ id: "always-sl-everyone", label: "Everyone", on: f.everyone, go: () => { f.everyone = true; } }, { id: "always-sl-some", label: "Only some people", on: !f.everyone, go: () => { f.everyone = false; } }]),
      f.everyone || !(names.length || f.adding) ? null : h_flex().id("always-sl-people").mt(6).gap(8).flex_wrap().items_center().children(names.map(([id, n], i) => h_flex().id(`always-sl-person-${i}`).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1().border_color(t.accent).bg(t.selected)
        .text_size(12).cursor_pointer().tooltip("Take them out").on_click((_e, cx) => { delete f.people[id]; cx.notify(); }).child(n).child(div().text_color(t.muted).child("×"))))
        .when(!adding && Boolean(c), (el) => el.child(link("always-sl-add-person", "Add a person", (cx) => { f.adding = true; cx.timer.after(60, () => this.box("slwho")?.focus()); cx.notify(); }))),
      ...(adding ? this.slackSearch(t, a, f, "slwho", c.name, { btn, link, note }, add) : [])].filter(Boolean);
  }
  // A name no other read of this agent has: "Slack · Acme", then "Slack · Acme 2".
  freeTitle(a, title) {
    const had = new Set([...(a.sources ?? []).map((s) => s.title), ...(this.page.setup?.reads ?? []).map((r) => r.pick?.title)]);
    let out = title;
    for (let i = 2; had.has(out); i++) out = `${title} ${i}`;
    return out;
  }

  // The same with a Slack token from Secrets: its channels, DMs and people are listed, or typed as ids.
  openSlackTokenForm(a, src, cx) {
    const m = src?.meta?.kind === "slack" ? src.meta : null;
    this.openForm({ kind: "slack", token: true, edit: src?.id ?? null, secret: m?.secret ?? null, connection: null, browse: null, gen: 0, team: m?.team ?? null, teamName: m?.teamName ?? null,
      origin: m?.origin ?? null, me: m?.me ?? null, meName: null, chans: { ...(m?.channels ?? {}) }, people: { ...(m?.people ?? {}) },
      everyone: m ? !Object.keys(m.people ?? {}).length : true, lookback: m?.lookbackDays ?? 7, manual: false }, {
      slname: [src?.title ?? "", "Slack · your workspace"], slchan: ["", "Search channels, e.g. launch"], slpeople: ["", "Search people"],
      slteam: [m?.team ?? "", "T0123ABCD"], slorigin: [m?.origin ?? "", "https://acme.slack.com"], slchids: ["", "C0123ABCD=general, D0456EFGH=DM: Avery"],
      slpids: ["", "U0123ABCD=Avery, U0456EFGH=Sam"], slme: [m?.me ?? "", "U0789WXYZ"],
    });
    this.lookSecrets(a.ws, cx);
  }
  slackTokenForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const b = f.browse?.data ?? null;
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
      return { kind: "slack", id: f.edit ?? undefined, title: v("slname"), secret: f.secret, team: (f.manual && v("slteam")) || f.team, teamName: f.teamName,
        origin: ((f.manual && v("slorigin")) || f.origin || "").replace(/\/+$/, "").toLowerCase(), channels: chs, people: f.everyone ? {} : ppl, me: (f.manual && v("slme")) || f.me || null, lookbackDays: f.lookback };
    };
    // People: listed with the channels (Slack's user list, searched here).
    const pq = v("slpeople").toLowerCase();
    const users = b?.users ?? [];
    const uhits = pq ? users.filter((x) => (x.key ?? `${x.name} ${x.displayName}`.toLowerCase()).includes(pq)) : users;
    const people = listDraw(uhits);
    const why = !f.secret ? "Pick a Slack token first." : !chans && !(f.manual && v("slchids")) ? "Pick at least one channel or DM first."
      : !f.everyone && !Object.keys(fields().people).length ? "Pick at least one person, or choose Everyone." : null;
    return v_flex().id(editing ? "always-slack-edit" : "always-slack").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Slack source" : "Slack source with a token (read-only, approved before it runs)"))
      .child(step("always-sl-account", "1 · Slack token from Secrets"))
      .child(h_flex().gap(6).flex_wrap().items_center()
        .child(this.chips(t, this.secrets.map((n) => ({ id: `always-sl-secret-${n}`, label: n, on: f.secret === n, go: () => { pickAccount(f, null, { secret: n }); } }))))
        .child(link("always-sl-secrets", "Open Secrets", () => openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: a.ws } })))
        .child(link("always-sl-refresh", "Refresh", (cx) => this.lookSecrets(a.ws, cx))))
      .when(!this.secrets.length, (el) => el.child(note("always-sl-nosecret", "No secrets yet: add your Slack token in Secrets (only its name is kept here), then Refresh.", "muted")))
      .child(step("always-sl-load-step", "2 · Channels and people"))
      .when(Boolean(b?.missingScopes?.length) && (b?.channels ?? []).length > 0, (el) => el.child(note("always-sl-scopes", `This token can't list everything (it lacks ${b.missingScopes.join(", ")}): what it can list is below, or type ids below.`)))
      .when(!b && Boolean(f.team), (el) => el.child(note("always-sl-team", `${f.teamName || f.team} (${f.origin ?? "no address yet"})`, "muted")))
      .child(div().mt(10).text_size(11.5).text_color(t.dim).child(`Channels to watch${chans ? ` · ${chans} picked` : ""}`))
      .when(chans > 0, (el) => el.child(this.pickedChips(t, "always-sl-ch", f.chans, fmtCh, note)))
      .child(this.resourcePart(t, a, f, "always-sl-ch", { btn, link, note }, { searchKey: "slchan", hint: "Read-only workspace, channel and user list — no messages are read", account: f.secret ?? "This token",
        on: (c) => Object.hasOwn(f.chans, c.id), toggle: (c) => { if (Object.hasOwn(f.chans, c.id)) delete f.chans[c.id]; else f.chans[c.id] = c.name; }, label: chanLabel,
        side: (d) => ` · ${d.teamName} (${d.origin})${d.me ? ` · You: @${d.me.name}` : ""}` }))
      .child(div().mt(12).mb(6).text_size(11.5).text_color(t.dim).child("People to watch"))
      .child(this.chips(t, [{ id: "always-sl-everyone", label: "Everyone in those channels", on: f.everyone, go: () => { f.everyone = true; } }, { id: "always-sl-specific", label: "Specific people", on: !f.everyone, go: () => { f.everyone = false; } }]))
      .when(!f.everyone && Object.keys(f.people).length > 0, (el) => el.child(this.pickedChips(t, "always-sl-pp", f.people, (l) => l, note)))
      .when(!f.everyone && Boolean(b), (el) => el
        .when(Boolean(this.box("slpeople")), (e2) => e2.child(h_flex().mt(6).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background).child(Input.new(this.box("slpeople")).w_full().text_size(12.5).text_color(t.foreground))))
        .child(v_flex().id("always-sl-pp-list").mt(4).flex_none().children(people.rows.map((u, i) => h_flex().id(`always-sl-pp-${i}`).h(26).px(8).gap(8).items_center().rounded(4).cursor_pointer()
          .when(Object.hasOwn(f.people, u.id), (e2) => e2.bg(t.selected)).hover((s2) => s2.bg(t.selected)).text_size(12.2)
          .on_click((_e, cx) => { if (Object.hasOwn(f.people, u.id)) delete f.people[u.id]; else f.people[u.id] = u.displayName; cx.notify(); })
          .child(div().w(14).flex_none().text_color(Object.hasOwn(f.people, u.id) ? t.accent : t.dim).child(Object.hasOwn(f.people, u.id) ? "✓" : "○"))
          .child(div().flex_1().min_w(0).truncate().child(`${u.displayName}${u.name && u.name !== u.displayName ? ` · @${u.name}` : ""}`))))
          .when(people.more > 0, (e2) => e2.child(note("always-sl-pp-more", `${people.more} more — type to filter`)))
          .when(!uhits.length, (e2) => e2.child(note("always-sl-pp-none", pq ? `No one matches “${v("slpeople")}”${b.next ? ": List more to look further" : ""}` : "None listed")))))
      .when(!f.everyone, (el) => el.child(note("always-sl-me", `Your own messages${f.meName ? ` (@${f.meName})` : ""} are always included so promises and replies are tracked.`)))
      .when(f.everyone, (el) => el.child(note("always-sl-all", "Every person's messages in the picked channels (never a bot's), and yours.")))
      .child(div().mt(12).mb(6).text_size(11.5).text_color(t.dim).child("Look back"))
      .child(this.chips(t, [3, 7, 14].map((d) => ({ id: `always-sl-back-${d}`, label: `${d} days`, on: f.lookback === d, go: () => { f.lookback = d; } }))))
      .child(h_flex().mt(12).child(link("always-sl-manual", f.manual ? "Hide the Slack ids" : "Or enter Slack IDs manually", (cx) => { f.manual = !f.manual; cx.notify(); })))
      .when(f.manual, (el) => el
        .child(field("slteam", "Team id (T…)", "", ""))
        .child(field("slorigin", "Workspace address (https://<name>.slack.com)", "", ""))
        .child(field("slchids", "Channel ids (C…, G… or D…), comma-separated, =label optional", "", ""))
        .child(field("slpids", "People ids (U…=Name), comma-separated (with Specific people)", "", ""))
        .child(field("slme", "Your user id (U…)", "", "")))
      .child(field("slname", "Name", "", ""))
      .child(this.formFoot(t, editing ? ["always-sl-save", "Save Slack source"] : ["always-sl-add", "Add Slack source"], editing ? "always-sl-close-edit" : "always-sl-close", (cx) => send({ source: fields() }, null, cx), why, { btn, busy,
        side: editing ? null : link("always-sl-connected", "Use a connected account instead", (cx) => this.otherSlack(a, cx)) }));
  }

  // + GitHub (src null) or a GitHub source's Edit: a connected GitHub account (none picked for the person), then its
  // repositories, listed by name (never a pull request) and picked. Another account clears what was picked.
  openGithubForm(a, src) {
    const m = src?.meta?.kind === "github" ? src.meta : null;
    this.openForm({ kind: "github", edit: src?.id ?? null, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, meName: m?.meName ?? null, repos: { ...(m?.repos ?? {}) } },
      { ghname: [src?.title ?? "", "Reviews for me"], ghrepo: ["", "Search repositories"] });
  }
  githubForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "github", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const n = Object.keys(f.repos).length;
    const why = selectionWhy(f) ?? (!f.me ? "Load repositories from the account first." : n > GITHUB_REPOS_MAX ? `${GITHUB_REPOS_MAX} repositories at most: add another source for more.` : null);
    const fields = () => ({ kind: "github", id: f.edit ?? undefined, title: this.val("ghname"), connection: f.connection, me: f.me, repos: { ...f.repos } });
    return v_flex().id(editing ? "always-github-edit" : "always-github").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit GitHub source" : "GitHub source (read-only, approved before it runs)"))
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
      .child(this.formFoot(t, editing ? ["always-gh-save", "Save GitHub source"] : ["always-gh-add", "Add GitHub source"], editing ? "always-gh-close-edit" : "always-gh-close", (cx) => send({ source: fields() }, null, cx), why, { btn, busy }));
  }

  // + Google Calendar (src null) or a calendar source's Edit: a connected Google account (none picked for the person),
  // its calendars listed by name (never an event) and picked, and a date range. Another account clears what was picked.
  openCalendarForm(a, src) {
    const m = src?.meta?.kind === "googlecalendar" ? src.meta : null;
    const r = m?.range ?? { days: RANGE_DAYS };
    this.openForm({ kind: "googlecalendar", edit: src?.id ?? null, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, calendars: { ...(m?.calendars ?? {}) }, rangeKind: r.from ? "dates" : "days" },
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
    const why = selectionWhy(f) ?? (!f.me ? "Load calendars from the account first." : n > CALENDARS_MAX ? `${CALENDARS_MAX} calendars at most: add another source for more.` : rangeWhy && `${rangeWhy}.`);
    const fields = () => ({ kind: "googlecalendar", id: f.edit ?? undefined, title: this.val("gcname"), connection: f.connection, me: f.me, calendars: { ...f.calendars }, range });
    const chip = (id, label, kind) => h_flex().id(id).h(26).px(10).items_center().rounded(13).cursor_pointer().border_1().text_size(12)
      .border_color(f.rangeKind === kind ? t.accent : t.border).when(f.rangeKind === kind, (el) => el.bg(t.selected)).hover((s2) => s2.bg(t.selected))
      .on_click((_e, cx) => { f.rangeKind = kind; cx.notify(); }).child(label);
    const small = (key, w) => h_flex().w(w).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .child(this.box(key) ? Input.new(this.box(key)).w_full().text_size(12.5).text_color(t.foreground) : null);
    return v_flex().id(editing ? "always-calendar-edit" : "always-calendar").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Google Calendar source" : "Google Calendar source (read-only, approved before it runs)"))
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
      .child(this.formFoot(t, editing ? ["always-gc-save", "Save Google Calendar source"] : ["always-gc-add", "Add Google Calendar source"], editing ? "always-gc-close-edit" : "always-gc-close", (cx) => send({ source: fields() }, null, cx), why, { btn, busy }));
  }

  // + Gmail (src null) or a Gmail source's Edit: a connected Gmail account (none picked for the person), its labels
  // listed by name (never a message) and picked. Gmail lists every label in one answer, so search covers them all.
  openGmailForm(a, src) {
    const m = src?.meta?.kind === "gmail" ? src.meta : null;
    this.openForm({ kind: "gmail", edit: src?.id ?? null, connection: m?.connection ?? null, browse: null, gen: 0, me: m?.me ?? null, labels: { ...(m?.labels ?? {}) } },
      { gmname: [src?.title ?? "", "Launch mail"], gmlabel: ["", "Search labels"] });
  }
  gmailForm(t, a, { btn, link, busy, field, send }) {
    const f = this.form, editing = Boolean(f.edit);
    const st = accountStep(shared(CONNECTORS_KEY)?.ws?.[a.ws], "gmail", f.connection);
    const step = (id, text) => div().id(id).mt(14).mb(6).text_size(11.5).font_medium().text_color(t.muted).child(text);
    const note = (id, text, tone = "dim") => div().id(id).mt(4).text_size(11.5).text_color(t[tone] ?? t.dim).child(text);
    const n = Object.keys(f.labels).length;
    const why = selectionWhy(f) ?? (!f.me ? "Load labels from the account first." : n > GMAIL_LABELS_MAX ? `${GMAIL_LABELS_MAX} labels at most: add another source for more.` : null);
    const fields = () => ({ kind: "gmail", id: f.edit ?? undefined, title: this.val("gmname"), connection: f.connection, me: f.me, labels: { ...f.labels } });
    return v_flex().id(editing ? "always-gmail-edit" : "always-gmail").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit Gmail source" : "Gmail source (read-only, approved before it runs)"))
      .child(step("always-gm-account", "1 · Gmail account"))
      .child(this.accountPart(t, a, f, "always-gm", { btn, link, note }))
      .child(step("always-gm-load-step", "2 · Labels"))
      .when(n > 0, (el) => el.child(this.pickedChips(t, "always-gm", f.labels, (x) => x, note, 20)))
      .child(this.resourcePart(t, a, f, "always-gm", { btn, link, note }, { searchKey: "gmlabel", hint: "Read-only list of label names, one short read run on Haiku: no message is read", account: st.connection?.name ?? "This account",
        on: (x) => Object.hasOwn(f.labels, x.id), toggle: (x) => { if (Object.hasOwn(f.labels, x.id)) delete f.labels[x.id]; else f.labels[x.id] = x.name; }, label: (x) => x.name }))
      .child(note("always-gm-what", "Reports each message that arrives under these labels after the source starts, once, with its sender, subject, time, a short excerpt and a link. A reply counts only when it has one of these labels itself. Attachments and the rest of a conversation stay out; nothing is marked read or relabeled."))
      .when(Boolean(f.connection) && n > 0, (el) => el.child(this.pickedEstimate(t, a, "always-gm-est", { kind: "gmail", connection: f.connection, labels: f.labels }, "These labels")))
      .child(field("gmname", "Name", "", ""))
      .child(this.formFoot(t, editing ? ["always-gm-save", "Save Gmail source"] : ["always-gm-add", "Add Gmail source"], editing ? "always-gm-close-edit" : "always-gm-close", (cx) => send({ source: fields() }, null, cx), why, { btn, busy }));
  }

  // + Markdown file (src null) or a markdown source's Edit: Pick file… (or a typed path) and a name from the file's.
  openMarkdownForm(a, src, _cx) {
    const m = src?.meta?.kind === "markdown" ? src.meta : null;
    const home0 = home(), tilde = (p) => (p && p.startsWith(`${home0}/`) ? `~${p.slice(home0.length)}` : p ?? "");
    this.openForm({ kind: "markdown", edit: src?.id ?? null, autoName: !src }, { mdfile: [tilde(m?.file ?? ""), "~/notes/open-tasks.md"], mdname: [src?.title ?? "", "Open tasks"] });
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
      .child(div().text_size(12.5).font_medium().child(editing ? "Edit markdown source" : "Markdown file (read-only, approved before it runs)"))
      .child(field("mdfile", "File", "", "", 0, btn("always-md-pick", "Pick file…", !file, (cx) => this.pickMarkdown(cx))))
      .child(field("mdname", "Name", "", ""))
      .child(div().mt(8).text_size(11.5).text_color(t.dim).child("Reads - [ ] / - [x] items as a snapshot. Unchanged files cost zero turns, and links open at the exact line."))
      .child(this.formFoot(t, editing ? ["always-md-save", "Save markdown source"] : ["always-md-add", "Add markdown source"], editing ? "always-md-close-edit" : "always-md-close",
        (cx) => send({ source: { kind: "markdown", id: f.edit ?? undefined, title: this.val("mdname"), file } }, null, cx), file ? null : "Pick the file first.", { btn, busy }));
  }

  // Build with an agent: one line of what to watch, then an agent tab that writes a read-only source and stages it here.
  buildForm(t, a, { btn, busy, field, send }) {
    const idea = this.val("bidea");
    return v_flex().id("always-build").mt(8).p(12).rounded(8).bg(t.raised)
      .child(div().text_size(12.5).font_medium().child("Build a source with an agent"))
      .child(field("bidea", "What do you want to watch? (e.g. Linear issues, GitHub PRs)", "", ""))
      .child(div().mt(6).text_size(11.5).text_color(t.dim).child("It opens an agent tab with the source contract. The agent writes a read-only script and stages it here; nothing runs until you approve it."))
      .child(this.formFoot(t, ["always-build-go", "Open agent tab"], "always-build-close", (cx) => send({ action: "build-source", idea }, "build", cx), idea ? null : "Say what it should watch first.", { btn, busy }));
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
        .child(div().flex_1().text_size(12.5).font_medium().child(editing ? "Edit source" : "New source (read-only, approved before it runs)"))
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
      .child(this.formFoot(t, editing ? ["always-edit-src-go", "Save source"] : ["always-add-go", "Add source"], editing ? "always-edit-src-close" : "always-add-close", (cx) => send({ source: fields() }, null, cx), null, { btn, busy }));
  }

  // Of a source that was read, what's missing: a conversation it can't read, or what a long break passed over.
  partly(t, a) {
    const out = [], srcs = a.sources ?? [];
    const partial = srcs.filter((s) => s.view?.approved && (s.missing ?? []).length);
    // Nothing is known of what wasn't read at all; where only a thread's replies or one message are missing, the rest is.
    const unknown = (s) => { const l = s.missing.filter((g) => !g.part); return !l.length ? "" : ` Its selection is kept; nothing from ${l.length < s.missing.length ? l.map((g) => gapName(s, g)).join(", ") : l.length === 1 ? "it" : "them"} is known meanwhile.`; };
    partial.forEach((s, i) => out.push(div().id(`always-part-${i}`).mb(4).text_size(12.5).text_color(t.blocked)
      .child(`Not covered in ${s.title}: ${s.missing.map((g) => `${gapName(s, g)} (${g.why.replace(/_/g, " ")}${g.since ? ` since ${when(g.since)}` : ""})`).join(", ")}.${unknown(s)}`)));
    const passed = srcs.filter((s) => s.view?.approved && (s.skipped ?? []).length);
    passed.forEach((s, i) => out.push(div().id(`always-passed-${i}`).mb(4).text_size(12.5).text_color(t.working).child(`Not read in ${s.title}: ${s.skipped.join("; ")}. After a long break it goes back 14 days at most.`)));
    return out;
  }
  // The one press of the assistant's heading (assistlook.js).
  fix(a, { act }, cx) {
    if (act === "model") { this.page.toCost(a, cx, "sorting"); return; }
    if (act === "accounts") this.openAccounts();
    else if (act === "connectors") openConnectors(a.ws);
    else if (act === "setup") { this.show("setup"); if ((a.sources ?? []).some((s) => !s.view?.approved)) this.page.details = true; cx.notify(); }
    else if (act === "check") this.send({ action: "check-now", ws: a.ws, agent: a.id }, "run", cx);
    else if (act === "resume") this.send({ action: "pause", ws: a.ws, agent: a.id, paused: false, watch: (a.watchStates ?? [])[0]?.id }, "run", cx);
  }
  // What the report says first: { out, covered }, a line for each gap in what was read. (The assistant's tasks: assistlook.js.)
  coverage(t, a, { link }) {
    const out = [];
    // Coverage first: a source never checked, or failing, is a gap, and "nothing needs you" is said only when every
    // source has a good check behind it (a missing answer isn't an unavailable source).
    const srcs = a.sources ?? [];
    const unchecked = srcs.filter((s) => !s.lastOk && !s.lastError && !s.behind);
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
    const partly = this.partly(t, a);
    out.push(...partly);
    // Read, and not sorted: its model isn't there. That's changed on this page.
    if (failing.some((s) => s.view?.approved && s.errorKind === "model")) out.push(h_flex().id("always-gap-model").mb(6).child(link("always-gap-model-go", "Change the model", (cx) => this.page.toCost(a, cx, "sorting"))));
    if ([...failing, ...waits].some((s) => s.view?.approved && s.meta?.connection && !s.behind && s.errorKind !== "model")) out.push(h_flex().id("always-gap-conn").mb(6).child(link("always-gap-connectors", "Open Connectors", () => openConnectors(a.ws))));
    idle.forEach((s, i) => out.push(div().id(`always-idle-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(`${s.title}: its last read failed, and nothing is read ${a.paused ? "while the agent is paused" : "until a watch on it is active"}`)));
    unchecked.filter((s) => s.view?.approved).forEach((s, i) => out.push(div().id(`always-unchecked-${i}`).mb(4).text_size(12.5).text_color(t.muted).child(s.checking ? `${s.title}: reading it for the first time, this can take a few minutes` : `${s.title}: not checked yet`)));
    const covered = srcs.length === 0 || (!failing.length && !unchecked.length && !idle.length && !partly.length && !waits.length);
    return { out, covered };
  }
  // "Last looked at 09:02. Next at 09:32." ("" before the first check)
  lookedWords(a) {
    const last = Math.max(0, ...(a.sources ?? []).map((s) => s.lastOk ?? 0)), next = Math.min(...(a.sources ?? []).map((s) => s.next ?? Infinity));
    return [last ? `Last looked ${/^\d/.test(when(last)) ? "at " : ""}${when(last)}.` : "", Number.isFinite(next) && !a.paused ? `Next ${/^\d/.test(when(next)) ? "at " : ""}${when(next)}.` : ""].filter(Boolean).join(" ");
  }

  // The report, one column: what needs you (reason, link, next step), what can wait, what's done.
  report(t, a, { link, btn }) {
    const rep = a.report ?? { active: [], tracked: [], resolved: [] };
    const out = [];
    const refLink = (id, ref, at, src = null, by = null) => {
      const label = ref?.url ? linkWords(ref.url, by, (a.sources ?? []).find((s) => s.id === src)) : ref?.path ? `${ref.path}${ref.line ? `:${ref.line}` : ""}` : "Source";
      return ref?.url || ref?.path ? link(id, `${label} · ${hhmm(at)}`, (cx) => this.openRef(a, src, ref, cx)) : div().id(id).text_size(12.5).text_color(t.muted).child(`${label} · ${hhmm(at)}`);
    };
    const head = (id, text, first) => div().id(id).mt(first ? 0 : 22).mb(2).text_size(12).text_color(t.muted).child(text);
    const srcs = a.sources ?? [], { out: gaps, covered } = this.coverage(t, a, { link });
    out.push(...gaps);
    if (!rep.active.length && covered) out.push(div().id("always-none").text_size(12.5).text_color(t.muted).child("Nothing needs you right now."));
    if (!rep.active.length && !covered && srcs.length) out.push(div().id("always-none-partial").mt(4).text_size(12.5).text_color(t.muted).child("Nothing needs you from what could be read."));
    const lists = [["active", ACTIVE_ROWS, "Needs you"], ["tracked", TRACKED_ROWS, "Can wait"], ["resolved", DONE_ROWS, "Done"]];
    for (const [k, size, title] of lists) {
      if (!rep[k].length) continue;
      const { from, rows, nav } = this.part(t, k, rep[k], size, { link });
      out.push(head(`always-${k}-head`, title, !out.length));
      rows.forEach((f, j) => {
        const id = `always-${k}-${from + j}`, held = f.snoozed && Date.parse(f.snoozed.until) > Date.now(), active = k === "active";
        const about = k === "resolved" ? `Done at ${hhmm(f.refAt)}` : [f.due ? `Due ${hhmm(f.due)}` : null, f.handled ? "handled" : held ? `snoozed until ${when(Date.parse(f.snoozed.until))}` : null].filter(Boolean).join(", ");
        out.push(v_flex().id(id).flex_none().py(12).gap(3).border_b(1).border_color(t.border)
          .child(div().text_size(active ? 13.5 : 13).font_semibold().child(f.title))
          .when(active && Boolean(f.trial), (el) => el.child(div().id(`${id}-trial`).text_size(12).text_color(t.working).child("Would have alerted you")))
          .when(active, (el) => el.child(div().text_size(12.5).text_color(t.muted).child(f.reason)).when(Boolean(f.next), (el2) => el2.child(div().text_size(12.5).text_color(t.muted).child(`Next: ${f.next}`))))
          .child(h_flex().gap(8).items_center().when(!active && Boolean(about), (el) => el.child(div().flex_none().text_size(12.5).text_color(t.muted).child(about))).child(refLink(`${id}-ref`, k === "tracked" ? f.firstRef : f.ref, k === "tracked" ? f.firstAt : f.refAt, f.source, k === "tracked" ? f.firstBy : f.refBy)))
          .when(active, (el) => el.child(this.actions(t, a, f, id, { btn }))));
      });
      out.push(...nav);
    }
    const more = ["active", "tracked", "resolved"].map((k) => (rep.counts?.[k] ?? 0) - rep[k].length).reduce((x, y) => x + y, 0);
    if (more > 0) out.push(div().id("always-more").mt(6).text_size(11.5).text_color(t.muted).child(`${more} more not shown`));
    // A read's standing limit isn't a gap: once, quietly, under everything else.
    srcs.filter((s) => s.view?.approved && s.limit).forEach((s, i) => out.push(div().id(`always-limit-${i}`).mt(i ? 4 : 16).text_size(11.5).text_color(t.muted)
      .child(`In ${s.title}, replies are followed under the ${s.limit} newest messages only. A later reply to an older one won't show here.`)));
    return out;
  }

  // Discuss, Draft reply, Snooze, Handled: nothing is sent, no source or ledger changes.
  actions(t, a, f, id, { btn }) {
    const busy = Boolean(this.pending);
    const send = (fields, what, cx) => this.send({ ws: a.ws, agent: a.id, finding: f.id, ...fields }, what, cx);
    const at = (h) => Date.now() + h * 3600e3; // a full hour or three from now, never rounded down
    const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); };
    const row = h_flex().mt(6).gap(8).items_center().flex_wrap()
      .child(btn(`${id}-draft`, "Draft reply", false, (cx) => this.page.draft(f, cx)))
      .child(btn(`${id}-discuss`, "Discuss", false, (cx) => { this.about = f.id; if (this.page.narrow()) this.show("chat"); this.page.say?.focus(); cx.notify(); }))
      .child(btn(`${id}-snooze`, this.snoozing === f.id ? "Snooze until…" : "Snooze", false, (cx) => { this.snoozing = this.snoozing === f.id ? null : f.id; cx.notify(); }))
      .child(btn(`${id}-handled`, "Handled", false, (cx) => send({ action: "handled" }, "handled", cx), { off: busy }));
    if (this.snoozing !== f.id) return row;
    const choice = (k, label, t2) => btn(`${id}-snooze-${k}`, label, false, (cx) => { this.snoozing = null; send({ action: "snooze", until: localIso(t2), rev: f.updated }, "snooze", cx); }, { off: busy });
    return v_flex().child(row).child(h_flex().mt(6).gap(6).flex_wrap().child(choice("1h", "1 hour", at(1))).child(choice("3h", "3 hours", at(3))).child(choice("tm", "Tomorrow 09:00", tomorrow())));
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
