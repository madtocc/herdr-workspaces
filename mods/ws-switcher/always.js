// Always-on agents' store (alwaysfacts.js has the rules): the switcher's sidebar copy is the one writer of a window's
// changes to ~/.herdr/always-on. It reads every workspace's agents.json and each agent's state.json,
// publishes them in shared "workspaces.always", reads again when anything under the folder changes, and does what the
// screens ask (shared "workspaces.always.ask", a queue as notif.js pushQueue keeps it), answering in
// "workspaces.always.answer" { [ask id]: { ok, error?, agent?, at } }.
//
// Every write is made under the lock and is also a compare-and-swap on the text it read (writeTextFile's expected):
// a file changed by anything that doesn't take the lock fails the write, and nothing is lost. A file that doesn't parse
// is never written over: it's shown as damaged, and nothing runs on it. The folder is the person's
// alone (700).
//
//   workspaces.always      { at, ws: { [ws id]: { agents: [projection], corrupt? } } }: alwaysfacts projectAgent's bounded
//                          projection only (Herdr keeps shared keys in shared.json): no source text, cursor or seen list
// Writes take the workspace's lock (alwaysfacts LOCK_SH, a folder only one process can make), so the switcher in
// another window and the background runner never interleave a read and a write.
//                          and, while there's an assistant, assistant: assistfacts projection (its tasks by title only).
//                          Each agent's cost: costfacts costView, today's and this month's sums and what each kind of work runs on
//   workspaces.always.ask  [{ id, at, action, ws, agent?, … }]:
//     create { ws, name, preset?, provider?, model?, effort?, account?, instruction, until?, hours?, cadence?, dueWithin?,
//              dailyTurns?, project?, summaries? }   a new agent, in setup
//     rename { ws, agent, name }
//     add-source { ws, agent, source: { id?, title, command, folder, scope, secrets: "VAR=name …", origins, folders } }
//                                                     a source, not approved; its id (else its name's slug) joins the
//                                                     agent's first watch
//               source: { kind: "slack", id?, title?, secret, team, teamName?, origin, channels: { id: label }, people:
//                         { id: name }, me?, lookbackDays? }   the built-in Slack reader on a config written beside the
//                                                     agent's report (src-<id>.json, 0600, no token in it)
//               source: { kind: "github", connection: "c-…", id?, title?, me?, repos: { "<id>": "owner/name" } }   the
//                                                    connectors' GitHub reader (gh, as the login the account was added
//                                                    through) on one of the workspace's GitHub accounts
//               source: { kind: "googlecalendar", connection: "c-…", id?, title?, me?, calendars: { "<id>": name },
//                         range: { days } | { from, to } }   the connectors' calendar reader on one of the workspace's
//                                                    Google Calendar accounts
//               source: { kind: "gmail", connection: "c-…", id?, title?, me?, labels: { "<label id>": name } }   the
//                                                    connectors' Gmail reader on one of the workspace's Gmail accounts
//               source: { kind: "slack", connection: "c-…", id?, title?, team?, channels, people, lookbackDays? }   the
//                                                     connectors' Slack reader on one of the workspace's connected
//                                                     accounts (Workspace settings > Connectors); team, person and
//                                                     address taken from that connection, never from the ask
//               source: { kind: "markdown", id?, title?, file }   the built-in markdown reader in the file's folder
//     edit-source { ws, agent, source: { id, … as add-source } }   changed in place; its approval goes, and its
//                                                     Setup asks for it again
//     create-chat { ws, id }  -> { agent }            a new agent from its first message, which is in .new-in/<id>.json
//                                                     (setupfacts newInPath): never in this queue
//     setup-edit { ws, agent, id }                    its setup changed by hand, or a waiting change discarded: what to do is
//                                                     in .setup-in/<id>.json
//     commit { ws, agent, id }  -> { started } | { saved } | { changed }   Approve and start trial, and a running agent's Save:
//                                                     what was shown is in the same place; anything different now and
//                                                     nothing is saved (alwayssetup.js). The only way a source is approved
//     build-source { ws, agent, idea }  -> { opened | copied }   an agent
//                                                     tab asked to write a read-only source script and stage it here
//     work-model { ws, agent, work: "sorting" | "writing" | "research", provider, model?, effort? }   what a kind of work runs
//                                                     on from its next run (neither: its default); provider: the one shown
//     mode { ws, agent, mode: "trial" | "live" }   pause { ws, agent, paused }
//     watch { ws, agent, watch, state: "active" | "paused" | "stopped" }
//     edit-watch { ws, agent, watch, instruction, until?, hours?, cadence?, dueWithin? }   limit { ws, agent, dailyTurns }
//     check-now { ws, agent }                         its sources checked at once by whoever runs the checks
//     assistant-make, assistant-stop, task-…            the assistant and its tasks (assistant.js), under locks of their own
//     removal { ws, agent }  -> { files }             what Remove would delete, for the confirmation
//     remove { ws, agent, files }                     removed, only when files is still what it would delete
import {
  ROOT, newAgent, newWatch, renameAgent, addAgent, updateAgent, takenIds, configName, freeSourceId, parseAgentsFile, agentsPath,
  refOk, redact, parseState, statePath, plainId, belongsTo, STORE_KEY, ASK_KEY, ANSWER_KEY, drainAsks,
  projectAgent, newSource, resolveUntil, DAILY_TURNS, removeAgent, RESERVED_IDS, runsChecks, startGaps, isApproved, pinSource, chatInDir, summaryFits, DEFAULT_HOURS, 
  strandedSummaries, withPick, retrySorting, slug, slackSource, markdownSource, connectorSlackSource, connectorGithubSource, connectorCalendarSource, connectorGmailSource, INSTRUCTION_MAX, INSTRUCTION_LONG,
} from "./alwaysfacts.js";
import * as acts from "./alwaysacts.js";
import { DIR as CONNECTORS_DIR, STORE_KEY as CONNECTORS_KEY, parseConnections, serviceOf as connService, accessOf } from "./connfacts.js";
import { AlwaysSetup } from "./alwayssetup.js";
import * as SF from "./setupfacts.js";
import { notText } from "./costs.js";
import { isAssistant, projection, taskItems, rowsOf, connsPath } from "./assistfacts.js";
import { parseConns } from "./usesfacts.js";
import { AssistFiles } from "./assistfiles.js";
import { Assistant, ASSISTANT_ASKS } from "./assistant.js";
import { WORKS, costsPath, parseCosts, costView, unsavedOf } from "./costfacts.js";
import { engineOf } from "./alwaysrun.js";
import { Taker, PUT } from "./phoneasks.js";
import { offNow } from "./phone/phoneoff.js";
import { shutNow } from "./alwaysphone.js";
import { KNOBS } from "./knobs.js";

// The effort levels a provider takes (knobs.js), for checking an effort picked with it.
const levelsOf = (provider) => (provider ? KNOBS[provider]?.effort?.levels ?? null : null);
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
// A watch's hours as asked, checked: HH:MM to a later HH:MM, on weekdays or every day.
function hoursOf(h, base = DEFAULT_HOURS) {
  const hours = { ...base, ...(h ?? {}) };
  if (!HM.test(hours.from) || !HM.test(hours.to) || hours.from >= hours.to || !["weekdays", "every"].includes(hours.days)) throw new Error("Hours are HH:MM to a later HH:MM, on weekdays or every day");
  return hours;
}
// A source's fields as the screen sends them (secrets "VAR=name …", origins and folders as words), made a source.
function sourceOf(x, home, id) {
  const secretEnv = String(x.secrets ?? "").split(/[\s,]+/).filter(Boolean).map((p) => { const [env, name] = p.split("="); return { env, name }; });
  return newSource({ id, title: x.title, command: x.command, folder: String(x.folder ?? "").trim().replace(/^~(?=\/|$)/, home), scope: x.scope, secretEnv,
    origins: String(x.origins ?? "").split(/[\s,]+/).filter(Boolean), folders: String(x.folders ?? "").split(/[\s,]+/).filter(Boolean) });
}

const ANSWER_KEEP_MS = 60e3, PHONE_MS = 1000;
const WINDOW_FIRST = 20e3; // how long an open window has a message to itself
// What a phone may ask of whoever runs the checks (fromPhone), and what that is here. task-look is no press: it reads which connectors an agent has.
const PHONE_ASKS = { "task-start": "task-start", "task-answer": "task-answer", "task-stop": "task-stop", "task-look": "assistant-connectors", "agent-check": "check-now" };
// Asks that take no lock here: they write nothing to agents.json (or only open a file or a tab), or take their own.
const NO_LOCK = new Set(["removal", "build-source", "searched", ...ASSISTANT_ASKS]);
// Asks only the person makes on the screen, never a script through always/ask: changing its setup, approving and saving it,
// Go live, pausing, creating or removing, what a kind of work runs on, and everything about the assistant and its tasks.
const PERSON_ONLY = new Set(["mode", "pause", "watch", "create", "remove", "create-chat", "setup-edit", "commit", "work-model", ...ASSISTANT_ASKS]);

// What Build with an agent hands the agent it opens: the source contract, where the script goes and how to stage it
// (never approved by it). Fictional placeholders only; the agent's own folder named with ~.
export function buildSourcePrompt({ ws, agent, idea }) {
  const dir = `~/.herdr/always-on/${ws}/${agent.id}/sources`;
  const stage = JSON.stringify({ action: "add-source", source: { title: "<short name>", command: "node read.mjs", folder: dir, scope: "<what it reads, in a few words>", secrets: "<VAR=secret-name, or empty>", origins: "<https://host its links point to, or empty>", folders: "<relative folders its paths point to, or empty>" } });
  return [
    `Write a read-only source for the always-on agent "${agent.name}" (workspace ${ws}) in Herdr. It should watch: ${idea}`,
    "",
    "The source contract (version 1): Herdr runs one command in the source's folder with one JSON object on stdin:",
    '  {"version":1,"source":"<id>","cursor":"<last next, or null>","now":"<ISO time>","limit":20,"preview":false}',
    "It prints one JSON page on stdout and exits 0:",
    '  {"version":1,"items":[{"id":"<plain id>","thread":"<group>","revision":1,"at":"<ISO time with offset>","author":"<name, or me>","text":"<short text>","url":"https://…"}],"next":"<cursor>","more":false}',
    "- Each item has a url on an approved https origin, or a relative path (and optional line) instead of url. At most `limit` items, 64 KiB.",
    "- next is an opaque string that moves past what was handed over; an unchanged source returns no items and the same next. more: true only when next moved.",
    "- Read-only: it only reads (no posting, editing, deleting or marking read). Errors go to stderr as one short line, never a token or message text, with a nonzero exit.",
    "- A token comes from Herdr's Secrets as an environment variable (herdr-ws-secret run binds it); never write one into a file.",
    "",
    `Put the script at ${dir}/read.mjs (Node, no dependencies). Test it by piping a sample input into it.`,
    "Then stage it as a source (it waits for the person's approval; never approve it yourself):",
    `  herdr-app do "ws-switcher.always/ask/${ws}/${agent.id}/$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' '${stage}')"`,
    "Fill in the <…> fields first. Then tell the person to open the agent's Setup tab and review it: Approve and start trial, or Approve and save when it runs already.",
  ].join("\n");
}

export class AlwaysStore {
  // appHome: Herdr's app folder (the built-in readers are in mods/ws-switcher/always/). openBuildTab({ ws, agent, prompt,
  // name }): an agent tab with that task (Build with an agent) -> { opened } or { copied } (the prompt on the clipboard).
  // work(): what runs the agents of the assistant's tasks (assistant.js says what it's asked), or null.
  // list(folder): its names; by(): who this is, as phoneasks.js has it; featureOn(name): for what a phone asks (phoneLook).
  constructor({ list = null, by = () => ({}), featureOn = () => true, home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile, runner = () => null, appHome = () => null, openBuildTab = null, work = () => null }) {
    Object.assign(this, { home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile, runner, appHome, openBuildTab });
    Object.assign(this, { list, by, featureOn, takers: new Map(), phoneAt: 0, phoning: false, chatIn: new Map(), chatTakes: new Set(), chatAt: 0, chatLooks: false });
    this.setup = new AlwaysSetup(this);
    this.files = new AssistFiles({ home, exec, readTextFile, writeTextFile });
    this.assistant = new Assistant(this, this.files, work);
    this.chatting = new Set(); // agents whose conversation this window is answering now
    this.seen = drainAsks(shared(ASK_KEY), [], Date.now()).seen; // asks from before a reload aren't done again
    this.busy = false;
    this.dirty = true;
    this.data = { at: 0, ws: {} };
    this.costs = new Map(); // costs.json's path -> { text, got }: read again only when it changed
  }
  root() { return `${this.home()}/${ROOT}`; }
  async read(path) { try { return await this.readTextFile(path); } catch { return null; } }

  start(cx) {
    cx.spawn(async (cx) => {
      await this.exec("mkdir", ["-p", "-m", "700", this.root()]).catch(() => {});
      await this.exec("chmod", ["700", this.root()]).catch(() => {});
      await this.load();
      cx.notify();
      for (;;) {
        try { await this.watchFolder(this.root()); }
        catch { cx.timer.every(5000, async (cx) => { await this.load(); cx.notify(); }); return; }
        await this.load();
        cx.notify();
      }
    });
  }

  // Every workspace's agents and their two states, into shared state.
  async load() {
    const defs = (this.shared("workspaces.defs") ?? []).filter((d) => d && !d.error && plainId(d.id));
    const ws = {}, now = Date.now();
    let { file: who } = await this.files.assistant(), assistant = projection(who.corrupt ? who : null, null);
    // A daily limit a stop of Herdr left to put in its place.
    if (who.todo.length) { await this.assistant.finish().catch((e) => console.log(`assistant: ${String(e?.message ?? e)}`)); who = (await this.files.assistant()).file; }
    for (const d of defs) {
      const file = parseAgentsFile(await this.read(agentsPath(this.home(), d.id)));
      const agents = [], conns = file.agents.length ? await this.setup.conns(d.id) : [];
      for (const a of file.agents) {
        const live = await this.read(statePath(this.home(), a));
        const hashes = {};
        for (const s of a.sources ?? []) hashes[s.id] = await this.scriptHash(s);
        const setup = await this.setup.brief(a, conns);
        const mine = isAssistant(who, a) ? (await this.files.tasks(a)).file : null;
        const tasks = mine ? { items: taskItems(a, mine), count: a.mode === "live" && !mine.corrupt ? rowsOf(mine).needs.count : 0 } : null;
        const p = projectAgent(a, { live: live == null ? null : parseState(live) }, { now, hashes, readers: `${this.modsRoot()}/ws-switcher/always/`, setup, tasks });
        p.cost = await this.costOf(a, live, now);
        agents.push(p);
        if (mine) assistant = projection(who, mine, { conns: parseConns(await this.read(connsPath(this.home(), a))).rev, name: p.name, unread: p.sources.filter((s) => s.gap).map((s) => s.id), live: a.mode === "live" });
        this.chatSoon(a);
      }
      if (agents.length || file.corrupt) ws[d.id] = { agents, ...(file.corrupt ? { corrupt: file.corrupt } : {}) };
    }
    this.loadedAt = now;
    const sig = JSON.stringify([ws, assistant]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.data = { at: now, ws, ...(assistant ? { assistant } : {}) };
    this.setShared(STORE_KEY, this.data);
  }

  // What it costs, for its page: made again with every look, so a new day and a new month show without a run.
  async costOf(a, live, now) {
    const path = costsPath(this.home(), a), engine = (w, x = a) => this.engine(x, w), run = this.runner();
    // A read that fails in passing keeps what was read last, and never says damaged.
    let text = null, bad = false, missed = false;
    try { text = await this.readTextFile(path); } catch (e) { if (notText(e)) bad = true; else missed = true; }
    if (!missed && (this.costs.get(path)?.text !== text || bad)) this.costs.set(path, { text, got: bad ? { corrupt: "not text" } : parseCosts(text) });
    // What this window couldn't save is said from here when the state couldn't be written either.
    const st = live == null ? null : parseState(live), told = st && !st.corrupt && belongsTo(a, st) ? unsavedOf(st) : null;
    const on = await this.asRun(a);
    return costView(this.costs.get(path)?.got ?? null, a, { now, unsaved: told ?? run?.costs?.unsaved(a) ?? null, runs: Object.fromEntries(WORKS.filter((w) => w !== "reading").map((w) => [w, { ...engine(w, on), def: engine(w, { ...on, work: null }) }])) });
  }
  engine(a, work) { return this.runner()?.engine?.(a, work) ?? engineOf(a, [], work); }
  // A search in an agent's setup ended (its chat's here, the page's pickers ask): what it cost is read from the log now.
  async searched(ws, id) {
    const a = await this.agentOf(ws, id).catch(() => null);
    if (!a) return;
    // One nothing was saved for yet has no folder, and its costs are kept in it.
    await this.exec("mkdir", ["-p", "-m", "700", this.agentDir(a)]).catch(() => {});
    this.runner()?.costs?.reads(a);
  }
  // The agent as what it runs on is told: one that doesn't run yet has Details' pick in its setup until Start, and its
  // setup's chat runs on that (alwayssetup answer).
  async asRun(a) {
    if (runsChecks(a)) return a;
    const { file, setup } = await this.setup.load(a, []).catch(() => ({ file: null }));
    return SF.setupBelongs(a, file) && setup.draft ? { ...a, ...setup.draft.engine } : a;
  }
  // Messages that waited because the last model wasn't there are read again now, not after the next pause between checks.
  async retryIfSortingChanged(a, was) {
    const is = this.engine(a, "sorting");
    if (["provider", "model", "account"].every((k) => is[k] === was[k])) return;
    await this.editFindings(a, (st) => ({ ok: true, state: retrySorting(st) })).catch((e) => console.log(`always-on: ${String(e?.message ?? e)}`));
  }
  // A source's pin (alwaysfacts pinSource): its program's path and its scripts' contents, or why it can't be pinned.
  scriptHash(src) { return pinSource(this.exec, src); }
  agentDir(a) { return `${this.root()}/${a.ws}/${a.id}`; }
  // What Remove deletes: the agent's folder's files (its setup, conversation, saved report), listed. Herdr's own
  // passing files (.chat-lock, .chat-in/…) go with it and aren't named: they come and go while a reply is being written.
  async removal(a) {
    const r = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && find . -type f ! -path "./.*" | sed "s|^\\./||" | sort', "sh", this.agentDir(a)]).catch(() => ({ code: 1, stdout: "" }));
    return String(r.stdout ?? "").split("\n").filter(Boolean);
  }
  // What the screen handed over in a private file (its path), read once and removed.
  async handed(path) {
    let x = null;
    try { x = JSON.parse((await this.read(path)) ?? "null"); } catch { x = null; }
    await this.exec("rm", ["-f", path]).catch(() => {});
    if (!x || typeof x !== "object") throw new Error("What you changed didn't reach Herdr: try again");
    return x;
  }
  // agents.json's agent changed by fn (one agent).
  editAgent(ws, id, fn) { return this.editAgents(ws, acts.inAgent(id, fn)); }

  // The agent's conversation: when its screen dropped a request (.chat-in) and this window isn't answering it already,
  // it's taken in and answered here (alwaysrun.js chatPump), in this window. With none open the background runner does it (chatLook).
  chatSoon(a) {
    const key = `${a.ws}/${a.id}`, run = this.runner();
    if (!run) return;
    this.setup.attach(run);
    // One is being answered: what's asked meanwhile is taken in beside it (a Cancel can't wait for the answer it cancels).
    if (this.chatting.has(key)) { run.chatTake(a).catch(() => {}); return; }
    this.chatting.add(key);
    Promise.resolve().then(async () => {
      try {
        const ls = await this.exec("sh", ["-c", 'ls -1 "$1" 2>/dev/null | head -1', "sh", chatInDir(this.home(), a)]).catch(() => ({ stdout: "" }));
        const pend = await this.read(`${this.agentDir(a)}/chat.json`);
        if (String(ls.stdout ?? "").trim() || /"pending": \[\s*"/.test(pend ?? "")) await run.chatPump(a);
      } catch (e) { console.log(`always-on chat: ${String(e?.message ?? e)}`); }
      finally { this.chatting.delete(key); }
    });
  }

  // The same for the background runner, each second, also with Automations off: at once while no window is open, else only what lay
  // there for a while, because a window answers first (it may be asleep, or from before). Which message is whose is settled in
  // chat.json (alwaysrun.js chatAnswer), so two that look at once give one answer.
  async chatLook(windowOpen, now = Date.now()) {
    const run = this.runner();
    if (!run || !this.list || this.chatLooks || Math.abs(now - this.chatAt) < PHONE_MS) return;
    this.chatAt = now;
    this.chatLooks = true;
    const names = async (d) => { try { return await this.list(d); } catch { return []; } }, late = (at) => !windowOpen || Math.abs(now - at) >= WINDOW_FIRST, there = new Set();
    try {
      for (const d of this.shared("workspaces.defs") ?? []) if (plainId(d?.id) && !d.error) for (const id of await names(`${this.root()}/${d.id}`)) {
        if (!plainId(id)) continue;
        const key = `${d.id}/${id}`, asks = (await names(`${this.root()}/${key}/.chat-in`)).filter((n) => n.endsWith(".json")).map((n) => `${key}/${n}`);
        for (const x of asks) { there.add(x); if (!this.chatIn.has(x)) this.chatIn.set(x, now); }
        const due = asks.some((x) => late(this.chatIn.get(x))), busy = this.chatting.has(key);
        if (!due && (busy || !/"pending": \[\s*"/.test((await this.read(`${this.root()}/${key}/chat.json`)) ?? ""))) continue;
        const a = (await run.agents(d.id)).find((x) => x.id === id);
        if (!a) continue;
        if (busy) { // one at a time, or they would keep its answer from being saved
          if (!this.chatTakes.has(key)) { this.chatTakes.add(key); run.chatTake(a).catch(() => {}).finally(() => this.chatTakes.delete(key)); }
          continue;
        }
        this.chatting.add(key);
        Promise.resolve(due ? run.chatTake(a) : 0).then(async () => { for (let i = 0; i < 5; i++) if (!(await run.chatAnswer(a, undefined, { skip: (t) => !late(t.at) }))) break; })
          .catch((e) => console.log(`always-on chat: ${String(e?.message ?? e)}`)).finally(() => this.chatting.delete(key));
      }
      for (const x of this.chatIn.keys()) if (!there.has(x)) this.chatIn.delete(x);
    } finally { this.chatLooks = false; }
  }

  // What a phone asks, each second, by the one that runs the checks (main.js mine(), or the background runner): files in each
  // agent's own .phone-in, taken once (phoneasks.js). Also with Automations off: a window starts a task then, too.
  async phoneLook(now = Date.now()) {
    if (!this.list || this.phoning || Math.abs(now - this.phoneAt) < PHONE_MS) return;
    this.phoneAt = now;
    this.phoning = true;
    const names = async (d) => { try { return await this.list(d); } catch { return []; } };
    try {
      for (const d of this.shared("workspaces.defs") ?? []) if (plainId(d?.id) && !d.error) for (const id of await names(`${this.root()}/${d.id}`)) {
        const key = `${d.id}/${id}`;
        if (plainId(id) && !this.takers.has(key) && (await names(`${this.root()}/${key}/.phone-in`)).length) this.takers.set(key, this.taker(d.id, id));
      }
      for (const t of this.takers.values()) t.look();
    } finally { this.phoning = false; }
  }
  taker(ws, id) {
    const ran = async (...x) => (await this.exec(...x).catch(() => ({ code: 1 }))).code === 0, dir = `${this.root()}/${ws}/${id}/.phone-in`;
    const t = new Taker({ dir: () => dir, list: this.list, read: (f) => this.read(f), by: this.by, log: (m) => console.log(m), move: (from, to) => ran("mv", [from, to]),
      put: async (f, text) => { if (!(await ran("sh", ["-c", PUT, "sh", f, text]))) throw new Error("it couldn't be written"); } });
    for (const word of Object.keys(PHONE_ASKS)) t.on(word, (ask, say) => this.fromPhone(ws, id, ask, say));
    return t;
  }
  async fromPhone(ws, id, { do: word, agent, task, rev, phone, act, last, asked }, say) {
    const no = (why, more) => ({ is: "no", why, ...more });
    try {
      const a = agent?.ws === ws && agent.id === id ? await this.agentOf(ws, id).catch(() => null) : null;
      if (!a || a.gen !== agent.gen) return no("gone");
      // It may have waited here, so whether phones may still have all of it is looked at once more: here, and for a start where it begins.
      const defs = () => this.shared("workspaces.defs") ?? [], to = ["task-start", "task-look"].includes(word) ? asked ?? {} : null;
      const shut = async (row) => shutNow({ a: { ...a, ws }, row, to }, await offNow(this.home(), this.exec), defs());
      const { file: tasks } = task ? await this.files.tasks({ ...a, ws }) : { file: null };
      if (await shut(tasks && Object.hasOwn(tasks.tasks ?? {}, task) ? tasks.tasks[task] : null)) return no("not_there");
      if (word === "agent-check") {
        if (!this.featureOn("automations")) return no("off", { off: "automations" });
        await this.run({ action: PHONE_ASKS[word], ws, agent: id }, ws);
        return { is: "in" };
      }
      if (!(await this.files.is(a))) return no("gone");
      const r = await this.assistant.act({ ...(word === "task-look" ? asked : {}), action: PHONE_ASKS[word], ws, agent: id, task, rev }, { by: `${phone}-${act}`, last, asked: asked ?? {}, say, shut });
      if (r?.stale) return no(r.why ?? "changed");
      return word === "task-look" ? { is: "in", claude: r.claude, account: r.account, key: r.key } : { is: "in" };
    } catch (e) { return no(e?.why ?? "failed", { said: redact(String(e?.message ?? e)).slice(0, 300) }); }
  }

  // The state a finding lives in, and the workspace's lock: as the part for phones has them (alwaysacts.js).
  onDisk() { return { home: this.home, exec: (...x) => this.exec(...x), read: (p) => this.read(p), writeTextFile: (...x) => this.writeTextFile(...x) }; }
  editFindings(a, fn) { return acts.editFindings(this.onDisk(), a, fn); }
  locked(ws, fn) { return acts.locked(this.onDisk(), ws, fn); }

  // The screens' asks, one at a time (the 500 ms tick); the workspaces' list changed: read again.
  tick(cx) {
    this.setup.cutOff();
    if (this.busy) return;
    // An account added, removed or connected again lets a setup that waits for it go on.
    const accounts = Object.values(this.shared(CONNECTORS_KEY)?.ws ?? {}).flatMap((w) => (w?.connections ?? []).map((c) => `${c.id}:${c.status}`));
    const sig = [...(this.shared("workspaces.defs") ?? []).map((d) => d?.id), ...accounts].join(",");
    // Snoozes and deadlines change with time alone: the projection is made again every 30 s.
    if (sig !== this.defSig || Date.now() - (this.loadedAt ?? 0) > 30000) { this.defSig = sig; this.busy = true; cx.spawn(async (cx) => { try { await this.load(); } finally { this.busy = false; } cx.notify(); }); return; }
    const { run, seen } = drainAsks(this.shared(ASK_KEY), this.seen, Date.now());
    this.seen = seen;
    if (!run.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      for (const ask of run) {
        let answer;
        try { answer = { ok: true, ...(await this.run(ask, String(ask.ws ?? ""))) }; }
        catch (e) { answer = { ok: false, error: String(e?.message ?? e) }; }
        this.answer(ask.id, answer);
        this.forget(ask.id);
      }
      try { await this.load(); } finally { this.busy = false; }
      cx.notify();
    });
  }
  // An answered ask leaves the shared queue at once (what it carried: a command, a folder, an instruction, a link),
  // taken out of the queue as it is now, so an ask added meanwhile, here or by another window, stays.
  forget(id) {
    const q = this.shared(ASK_KEY);
    if (Array.isArray(q) && q.some((a) => a?.id === id)) this.setShared(ASK_KEY, q.filter((a) => a?.id !== id));
  }
  answer(id, a) {
    const now = Date.now();
    const old = Object.fromEntries(Object.entries(this.shared(ANSWER_KEY) ?? {}).filter(([, v]) => now - (v?.at ?? 0) < ANSWER_KEEP_MS));
    this.setShared(ANSWER_KEY, { ...old, [id]: { ...a, at: now } });
  }

  // Commands (herdr-app do ws-switcher.always/…, a script's way in, the same as the screen's asks):
  //   always/create/<ws>/<name>        a new agent (the workspace's first preset, else claude), not set up
  //   always/rename/<ws>/<agent>/<name>
  //   always/ask/<ws>/<agent>/<JSON>     the screen's asks a script may make: never one only the person makes (PERSON_ONLY)
  async command(c, presetOf = () => "claude") {
    const [, action, ws, x, y] = String(c).split("/");
    const dec = (v) => { try { return decodeURIComponent(String(v ?? "")); } catch { return String(v ?? ""); } };
    const ask = action === "create" ? { action, ws, name: dec(x), preset: presetOf(ws) }
      : action === "rename" ? { action, ws, agent: x, name: dec(y) }
      // always/ask/<ws>/<agent>/<url-encoded JSON of the screen's ask>: what the screen asks, by a script. A script (an
      // agent building a source included) stages and adjusts; approving, saving, starting and removing stay the person's.
      : action === "ask" ? (() => { let j; try { j = JSON.parse(dec(y)); } catch { throw new Error("always/ask takes url-encoded JSON"); } if (!j || typeof j !== "object" || Array.isArray(j) || PERSON_ONLY.has(String(j.action))) throw new Error("Not an ask a script makes: only the person does that, on the Always-on screen"); return { ...j, ws, agent: x }; })()
      : null;
    if (!ask) throw new Error(`Unknown always-on command ${action}`);
    try { return await this.run(ask, ws); }
    finally { await this.load(); }
  }

  // An ask with the locks it needs. Remove may take the assistant away: its lock comes before a workspace's.
  run(ask, ws) {
    if (NO_LOCK.has(ask.action)) return this.act(ask);
    const go = () => this.locked(ws, () => this.act(ask));
    return ask.action === "remove" ? this.files.lockedAssistant(go) : go();
  }

  known(ws) { if (!(this.shared("workspaces.defs") ?? []).some((d) => d.id === ws)) throw new Error("No such workspace"); }
  // agents.json changed by fn, compare-and-swap.
  async editAgents(ws, fn) { this.known(ws); return acts.editAgents(this.onDisk(), ws, fn); }
  agentOf(ws, id) { return acts.agentOf(this.onDisk(), ws, id); }

  async act(ask) {
    if (ASSISTANT_ASKS.includes(ask.action)) return this.assistant.act(ask);
    if (acts.ALWAYS_ACTS.includes(ask.action)) { if (ask.action === "pause") this.known(ask.ws); return acts.act(this.onDisk(), ask); }
    const ws = String(ask.ws ?? "");
    switch (ask.action) {
      case "create":
        return this.editAgents(ws, (file) => {
          const a = newAgent({ ws, name: ask.name, preset: ask.preset ?? null, provider: ask.provider ?? null, model: ask.model ?? null, effort: ask.effort ?? null,
            account: ask.account ?? null, project: ask.project ?? null, taken: takenIds(file), levels: levelsOf(ask.provider) });
          // Its end comes from its own words.
          const instruction = ask.instruction || "";
          if (String(instruction).trim().length > INSTRUCTION_MAX) throw new Error(INSTRUCTION_LONG);
          const until = ask.until ?? resolveUntil(instruction) ?? null;
          if (/\buntil\b/i.test(instruction) && !until) throw new Error("Until when? Say a day and time, such as “until Friday at 17:00”.");
          // Schedule & limits, when set on the way in: the same checks as Edit watch and the daily limit.
          const cadence = ask.cadence != null ? Math.max(5, Math.min(240, Number(ask.cadence) || 10)) : undefined;
          const dueWithin = ask.dueWithin != null ? Math.max(10, Math.min(1440, Number(ask.dueWithin) || 120)) : undefined;
          a.watches = [newWatch({ instruction, until, hours: ask.hours ? hoursOf(ask.hours) : undefined, cadence, dueWithin })];
          a.sources = [];
          const turns = ask.dailyTurns != null ? Math.round(Number(ask.dailyTurns)) : DAILY_TURNS;
          if (!(turns >= 0 && turns <= 500)) throw new Error("A daily limit is 0 to 500 turns");
          a.dailyTurns = turns;
          // Its summaries (within the watch's hours, as Summaries… checks them).
          if (ask.summaries) {
            const sm = {};
            for (const k of ["morning", "evening"]) {
              const v = ask.summaries[k];
              if (v == null || v === "") { sm[k] = null; continue; }
              if (!HM.test(String(v))) throw new Error("A summary time is HH:MM, such as 09:00");
              const h = a.watches[0].hours;
              if (!summaryFits(h, v)) throw new Error(`A summary comes within its watch's hours (${h.from}–${h.to}) or right at their end (${h.to}): ${v} would never come`);
              sm[k] = v;
            }
            if (sm.morning || sm.evening) a.summaries = sm;
          }
          return { next: addAgent(file, a), out: { agent: a.id } };
        });
      case "create-chat": return this.setup.create(ws, ask);
      case "setup-edit": return this.setup.change(ws, ask);
      case "commit": return this.setup.commit(ws, ask);
      case "searched": await this.searched(ws, String(ask.agent ?? "")); return { agent: ask.agent };
      case "build-source": {
        const a = await this.agentOf(ws, ask.agent);
        const idea = String(ask.idea ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500);
        if (!idea) throw new Error("Say what it should watch first, such as Linear issues or GitHub pull requests");
        if (!this.openBuildTab) throw new Error("No agent can be started from here");
        const r = await this.openBuildTab({ ws, agent: a.id, prompt: buildSourcePrompt({ ws, agent: a, idea }), name: `Source for ${a.name}`.slice(0, 60) });
        return { agent: a.id, ...(r ?? {}) };
      }
      case "rename": {
        const out = await this.editAgents(ws, (file) => {
          if (!file.agents.some((a) => a.id === ask.agent)) throw new Error("That agent isn't there any more");
          return { next: updateAgent(file, ask.agent, (a) => renameAgent(a, ask.name)), out: { agent: ask.agent } };
        });
        await this.setup.renamed(ws, ask.agent);
        return out;
      }
      // Notices: desktop alerts on or off (the report stays either way), message text in the preview (off unless asked).
      case "alerts": return this.editAgent(ws, ask.agent, (a) => ({ ...a, alerts: { desktop: ask.desktop !== false, preview: ask.preview === true } }));
      // Morning and evening summaries: "HH:MM" or empty for none.
      case "summaries": {
        const ok = (v) => v == null || v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v));
        if (!ok(ask.morning) || !ok(ask.evening)) throw new Error("A summary time is HH:MM, such as 09:00");
        // A time outside every watch's hours would never come: refused, with the hours (their end is the closing summary).
        const a0 = await this.agentOf(ws, ask.agent), ws0 = (a0.watches ?? []);
        for (const v of [ask.morning, ask.evening]) {
          if (!v || !ws0.length || ws0.some((w) => summaryFits(w.hours, v))) continue;
          const h = { ...DEFAULT_HOURS, ...(ws0[0].hours ?? {}) };
          throw new Error(`A summary comes within its watch's hours (${h.from}–${h.to}) or right at their end (${h.to}): ${v} would never come`);
        }
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, summaries: { morning: ask.morning || null, evening: ask.evening || null } }));
      }
      // A report's link: an https url on one of the agent's approved origins (the browser), or a path inside its source's
      // folder by its real path (Files' editor). Anything else is refused: a review never invents a destination.
      case "open-ref": {
        const a = await this.agentOf(ws, ask.agent);
        if (ask.url != null) {
          if (!(a.sources ?? []).some((s) => refOk({ url: ask.url }, { origins: s.origins }))) throw new Error("That link isn't on an approved site: not opened");
          const r = await this.exec("open", [String(ask.url)]).catch(() => ({ code: 1 }));
          if (r.code !== 0) throw new Error("Couldn't open the link");
          return { agent: a.id };
        }
        const src = (a.sources ?? []).find((s) => s.id === ask.source);
        if (!src || !refOk({ path: ask.path, line: ask.line }, { folders: src.folders })) throw new Error("That reference isn't in an approved folder: not opened");
        const rp = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P && realpath "$2"', "sh", src.folder, `${src.folder}/${ask.path}`]).catch(() => ({ code: 1, stdout: "" }));
        const [base, file] = String(rp.stdout ?? "").trim().split("\n");
        if (rp.code !== 0 || !base || !file || !file.startsWith(`${base}/`)) throw new Error("That reference leads outside its source's folder: not opened");
        await this.openFile(file, Number.isInteger(ask.line) ? ask.line : undefined);
        return { agent: a.id };
      }
      case "add-source": {
        const x = ask.source ?? {};
        if (this.isBuiltIn(x.kind)) return this.builtIn(ws, ask.agent, x);
        let added = null;
        const drafted = await this.setup.drafted(await this.agentOf(ws, ask.agent));
        const out = await this.editAgent(ws, ask.agent, (a) => {
          const taken = new Set([...(a.sources ?? []).map((s) => s.id), ...drafted]);
          // No id given: its name's slug, made free (demo-thread, demo-thread-2, …).
          let id = String(x.id ?? "").trim();
          if (!id) {
            if (!String(x.title ?? "").trim()) throw new Error("Give the source a name");
            const base = slug(x.title).slice(0, 40);
            id = base;
            for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
          }
          const src = sourceOf(x, this.home(), id);
          if (taken.has(src.id)) throw new Error(`It has a source called ${src.id} already`);
          added = src.id;
          const watches = (a.watches ?? []).map((w, i) => (i === 0 ? { ...w, sources: [...(w.sources ?? []), src.id] } : w));
          return { ...a, sources: [...(a.sources ?? []), src], watches };
        });
        return { ...out, source: added };
      }
      // A source changed in place (its id stays, so its watch and its report keep it). Its approval goes: whatever
      // changed, Herdr runs nothing of it until it's approved again as shown.
      case "edit-source": {
        const x = ask.source ?? {};
        if (!String(x.id ?? "").trim()) throw new Error("That source isn't there any more");
        if (this.isBuiltIn(x.kind)) return this.builtIn(ws, ask.agent, x, { edit: String(x.id) });
        const out = await this.editAgent(ws, ask.agent, (a) => {
          const old = (a.sources ?? []).find((s) => s.id === x.id);
          if (!old) throw new Error("That source isn't there any more");
          const src = { ...sourceOf(x, this.home(), old.id), limit: old.limit, approval: null };
          return { ...a, sources: a.sources.map((s) => (s.id === old.id ? src : s)) };
        });
        return { ...out, source: String(x.id) };
      }
      // Start trial (setup -> trial) needs an approved source and a resolvable end; Go live needs a started trial.
      case "mode": {
        if (ask.mode !== "trial" && ask.mode !== "live") throw new Error("Trial or Live");
        const a0 = await this.agentOf(ws, ask.agent);
        const approved = [];
        for (const s of a0.sources ?? []) if (isApproved(s, await this.scriptHash(s))) approved.push(s.id);
        const gaps = startGaps(a0, { approved });
        if (gaps.length) throw new Error(`It needs ${gaps.join(" and ")} first`);
        if (ask.mode === "live" && !runsChecks(a0)) throw new Error("Start its trial first");
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, mode: ask.mode }));
      }
      case "watch":
        if (!["active", "paused", "stopped"].includes(ask.state)) throw new Error("Not a watch state");
        // When it was paused or stopped is kept (stateAt): a snooze ending after it doesn't bring an item back.
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, watches: (a.watches ?? []).map((w) => (w.id === ask.watch ? { ...w, state: ask.state, stateAt: Date.now() } : w)) }));
      case "edit-watch":
        // The watch named, else (a script staging it) the agent's first.
        return this.editAgent(ws, ask.agent, (a) => {
          const watches = (a.watches ?? []).map((w, i) => {
            if (ask.watch ? w.id !== ask.watch : i !== 0) return w;
            const instruction = String(ask.instruction ?? w.instruction).trim();
            if (ask.instruction != null && instruction.length > INSTRUCTION_MAX) throw new Error(INSTRUCTION_LONG);
            const until = ask.until !== undefined ? ask.until : resolveUntil(instruction) ?? w.until;
            if (until != null && Number.isNaN(Date.parse(until))) throw new Error("The end time doesn't read");
            const cadence = ask.cadence != null ? Math.max(5, Math.min(240, Number(ask.cadence) || w.cadence)) : w.cadence;
            const dueWithin = ask.dueWithin != null ? Math.max(10, Math.min(1440, Number(ask.dueWithin) || 120)) : w.alert?.dueWithin;
            const hours = ask.hours ? hoursOf(ask.hours, w.hours) : w.hours;
            return { ...w, instruction, until, cadence, hours, alert: { ...w.alert, dueWithin } };
          });
          // New hours that leave a morning or evening summary outside every watch's hours would silence it: refused,
          // naming it, unless it was already left out before this edit (then the screen's Notices line says so).
          const before = new Set(strandedSummaries(a).map((x) => x.kind));
          const lost = strandedSummaries(a, watches).filter((x) => !before.has(x.kind));
          if (lost.length) {
            const h = watches.find((w) => (ask.watch ? w.id === ask.watch : true))?.hours ?? DEFAULT_HOURS;
            throw new Error(`The ${lost.map((x) => `${x.kind} summary at ${x.time}`).join(" and ")} would never come with hours ${h.from}–${h.to}: change Summaries first, or keep it within the hours or at their end`);
          }
          return { ...a, watches };
        });
      // Its next run of that kind has it. No approval and no waiting change of its setup is touched.
      case "work-model": {
        const a0 = await this.agentOf(ws, ask.agent), was = this.engine(a0, "sorting"), on = this.engine(await this.asRun(a0), ask.work).provider;
        if (on !== ask.provider) throw new Error("What it runs on changed since this was shown: look again");
        const out = await this.editAgent(ws, ask.agent, (a) => withPick(a, ask.work, { provider: on, model: ask.model ?? null, effort: ask.effort ?? null }, { levels: levelsOf(on) }));
        await this.retryIfSortingChanged(await this.agentOf(ws, ask.agent), was);
        return out;
      }
      case "limit": {
        const n = Math.round(Number(ask.dailyTurns));
        if (!(n >= 0 && n <= 500)) throw new Error("A daily limit is 0 to 500 turns");
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, dailyTurns: n }));
      }
      case "removal": { const a = await this.agentOf(ws, ask.agent); return { agent: a.id, files: await this.removal(a) }; }
      case "remove": {
        const a = await this.agentOf(ws, ask.agent);
        const files = await this.removal(a);
        if (JSON.stringify(files) !== JSON.stringify(ask.files ?? null)) throw new Error("What it would delete changed since it was shown: look again");
        await this.assistant.leaving(a);
        await this.editAgents(ws, (file) => ({ next: removeAgent(file, a.id), out: {} }));
        if (!plainId(a.id) || RESERVED_IDS.has(a.id)) throw new Error("Not an agent's folder");
        await this.exec("rm", ["-rf", this.agentDir(a)]);
        return { agent: a.id, removed: files.length };
      }
      default: throw new Error(`Unknown ask ${ask.action}`);
    }
  }

  modsRoot() { return `${this.appHome?.() || `${this.home()}/.config/herdr-app`}/mods`; }
  // A built-in reader's source, made from what its picker chose and checked: { source, config } (config: null for a
  // markdown file). Nothing is written.
  async sourceFrom(ws, a, x, id) {
    const script = (k) => `${this.modsRoot()}/ws-switcher/always/${k}-read.mjs`;
    // The connection a connected-account source names: only one of this workspace's own, of that service, connected.
    const connectionFor = async (service) => {
      // A service that isn't ready (none in this build) has no sources yet.
      if (!connService(service)?.ready) throw new Error(`${connService(service)?.name ?? service} sources can't be added here`);
      const r = parseConnections(await this.read(`${this.home()}/${CONNECTORS_DIR}/${ws}/connections.json`));
      const c = r.file?.connections.find((k) => k.id === x.connection && k.service === service) ?? null;
      if (!c) throw new Error("That account isn't in this workspace: add it in Workspace settings > Connectors");
      if (c.status !== "connected") throw new Error(`${c.name} needs attention in Workspace settings > Connectors`);
      return c;
    };
    if (x.kind === "github") {
      // A connected GitHub account: the user id and login it was verified as, whatever the screen sent; repositories
      // listed for another account are refused.
      const c = await connectionFor("github");
      if (x.me && String(x.me) !== c.identity.user) throw new Error(`The repositories were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the gh login it was added as; the GET paths approved are Herdr's own list (connfacts accessOf).
      return connectorGithubSource({ id, title: x.title, script: script("connector-github"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, meName: c.identity.userName, access: accessOf("github"), repos: x.repos });
    }
    if (x.kind === "googlecalendar") {
      // A connected Google Calendar account: the address it was verified as, whatever the screen sent; calendars listed
      // for another account are refused.
      const c = await connectionFor("googlecalendar");
      if (x.me && String(x.me).toLowerCase() !== c.identity.user) throw new Error(`The calendars were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the Claude account it was added with; the model and read tools approved are Herdr's own list.
      return connectorCalendarSource({ id, title: x.title, script: script("connector-calendar"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, access: accessOf("googlecalendar"), calendars: x.calendars, range: x.range });
    }
    if (x.kind === "gmail") {
      // A connected Gmail account: the address it was verified as, whatever the screen sent; labels listed for another
      // account are refused.
      const c = await connectionFor("gmail");
      if (x.me && String(x.me).toLowerCase() !== c.identity.user) throw new Error(`The labels were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the Claude account it was added with; the model and read tools approved are Herdr's own list.
      return connectorGmailSource({ id, title: x.title, script: script("connector-gmail"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, access: accessOf("gmail"), labels: x.labels });
    }
    if (x.kind === "slack" && x.connection != null) {
      // A connected account: only one of this workspace's own (its connections.json), the Claude account it's reached
      // through and the team and person it was verified as, whatever the screen sent. A selection listed for another
      // account is refused. The model and read tools approved are Herdr's own list (connfacts accessOf).
      const c = await connectionFor("slack");
      if (x.team && x.team !== c.identity.team) throw new Error(`These conversations were picked on another account than ${c.name}: pick them again`);
      const dir = this.agentDir(a);
      return connectorSlackSource({ id, title: x.title, script: script("connector-slack"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name, via: c.via,
        team: c.identity.team, teamName: c.identity.teamName, origin: c.identity.origin, me: c.identity.user, meName: c.identity.userName, access: accessOf("slack"),
        channels: x.channels, kinds: x.kinds ?? null, dms: x.dms ?? null, people: x.people ?? {}, lookbackDays: x.lookbackDays });
    }
    if (x.kind === "slack") {
      const dir = this.agentDir(a);
      return slackSource({ id, title: x.title, script: script("slack"), dir, secret: x.secret, team: x.team, teamName: x.teamName, origin: x.origin,
        channels: x.channels, people: x.people ?? {}, me: x.me ?? null, lookbackDays: x.lookbackDays });
    }
    const file = String(x.file ?? "").trim().replace(/^~(?=\/|$)/, this.home());
    markdownSource({ id, title: x.title, script: script("markdown"), file });
    // The file's real path (a link, common in synced notes and dotfiles, resolved): the reader runs in its folder on
    // its name, so it never reads through a link out of that folder.
    const r = await this.exec("sh", ["-c", 'test -f "$1" && realpath "$1"', "sh", file]).catch(() => ({ code: 1, stdout: "" }));
    const real = String(r.stdout ?? "").trim();
    if (r.code !== 0 || !real.startsWith("/") || real.includes("\n")) throw new Error("That file isn't there: pick it again");
    const title = String(x.title ?? "").trim() || file.split("/").pop().replace(/\.(md|markdown|mdx|txt)$/i, "");
    return { ...markdownSource({ id, title, script: script("markdown"), file: real }), config: null };
  }
  isBuiltIn(kind) { return ["slack", "github", "googlecalendar", "gmail", "markdown"].includes(kind); }
  // A source on a command of the person's own.
  ownSource(x, id) { return sourceOf(x, this.home(), id); }
  // A source's config beside the agent's report (0600, no token in it), by the name its command gives it.
  async writeConfig(a, source, config) {
    const dir = this.agentDir(a), path = `${dir}/${configName(source)}`;
    await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
    await this.writeTextFile(path, `${JSON.stringify(config, null, 1)}\n`, await this.read(path));
    await this.exec("chmod", ["600", path]).catch(() => {});
  }
  // A built-in source added or edited: its config written before agents.json, then saved with no approval. edit: the
  // source's id when editing.
  async builtIn(ws, agentId, x, { edit = null } = {}) {
    const a = await this.agentOf(ws, agentId);
    let id;
    if (edit) {
      const old = (a.sources ?? []).find((s) => s.id === edit);
      if (!old) throw new Error("That source isn't there any more");
      id = old.id;
    } else {
      const taken = new Set([...(a.sources ?? []).map((s) => s.id), ...(await this.setup.drafted(a))]);
      id = String(x.id ?? "").trim() || freeSourceId(x, taken);
      if (taken.has(id)) throw new Error(`It has a source called ${id} already`);
    }
    if (!plainId(id)) throw new Error("a source needs a plain id");
    const { source: src, config } = await this.sourceFrom(ws, a, x, id);
    if (config) await this.writeConfig(a, src, config);
    const out = await this.editAgent(ws, agentId, (b) => {
      if (edit) {
        const old = (b.sources ?? []).find((s) => s.id === edit);
        if (!old) throw new Error("That source isn't there any more");
        return { ...b, sources: b.sources.map((s) => (s.id === edit ? { ...src, limit: old.limit, approval: null } : s)) };
      }
      if ((b.sources ?? []).some((s) => s.id === id)) throw new Error(`It has a source called ${id} already`);
      const watches = (b.watches ?? []).map((w, i) => (i === 0 ? { ...w, sources: [...(w.sources ?? []), src.id] } : w));
      return { ...b, sources: [...(b.sources ?? []), src], watches };
    });
    return { ...out, source: id };
  }
}
