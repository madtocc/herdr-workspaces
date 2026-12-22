// Always-on agents' store (alwaysfacts.js has the rules): the switcher's sidebar copy is the one writer of a window's
// changes to ~/.herdr/always-on. It reads every workspace's agents.json and each agent's state.json and demo.json,
// publishes them in shared "workspaces.always", reads again when anything under the folder changes, and does what the
// screens ask (shared "workspaces.always.ask", a queue as notif.js pushQueue keeps it), answering in
// "workspaces.always.answer" { [ask id]: { ok, error?, agent?, at } }.
//
// Every write is made under the lock and is also a compare-and-swap on the text it read (writeTextFile's expected):
// a file changed by anything that doesn't take the lock fails the write, and nothing is lost. A file that doesn't parse
// is never written over: it's shown as damaged, nothing runs on it, and only the person's Start again keeps it aside
// (renamed beside it, alwaysfacts corruptAside) before a fresh one is made. The folder is the person's alone (700).
//
//   workspaces.always      { at, ws: { [ws id]: { agents: [projection], corrupt? } } }: alwaysfacts projectAgent's bounded
//                          projection only (Herdr keeps shared keys in shared.json): no source text, cursor or seen list
// Writes take the workspace's lock (alwaysfacts LOCK_SH, a folder only one process can make), so the switcher in
// another window and the background runner never interleave a read and a write.
//   workspaces.always.ask  [{ id, at, action, ws, agent?, … }]:
//     create { ws, name, preset?, provider?, model?, effort?, account?, instruction, until?, hours?, cadence?, dueWithin?,
//              dailyTurns?, project?, summaries?, suggestedSources? }   a new agent, in setup, with the sample watch
//     engine { ws, agent, preset, provider, model, effort, account }   what its reviews and answers run on
//     rename { ws, agent, name }
//     demo   { ws, agent, step: "start" | "next" }    the sample replayed in demo.json; start keeps a damaged one aside
//     sample { ws, agent, path, line? }               open a sample file (written beside the demo) in Files' editor
//     add-source { ws, agent, suggestion?, source: { id?, title, command, folder, scope, secrets: "VAR=name …", origins, folders } }
//                                                     a source, not approved; its id (else its name's slug) joins the
//                                                     agent's first watch; the suggestion it answers goes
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
//     edit-source { ws, agent, source: { id, … as add-source } }   changed in place; its approval goes (approve again)
//     demo-agent { ws }  -> { agent }                  Work assistant (2, 3… when that name is taken), its demo at 09:00
//     draft-setup { ws, text, preset?, provider?, model?, effort?, account? }  -> { draft }   the person's words made a
//                                                     setup (alwaysrun draftSetup); answered beside the queue, saves nothing
//     dismiss-suggestion { ws, agent, suggestion }   build-source { ws, agent, idea }  -> { opened | copied }   an agent
//                                                     tab asked to write a read-only source script and stage it here
//     approve { ws, agent, source, identity }         approved as shown: refused when it changed since (identity differs)
//     remove-source { ws, agent, source }   mode { ws, agent, mode: "trial" | "live" }   pause { ws, agent, paused }
//     watch { ws, agent, watch, state: "active" | "paused" | "stopped" }
//     edit-watch { ws, agent, watch, instruction, until?, hours?, cadence?, dueWithin? }   limit { ws, agent, dailyTurns }
//     check-now { ws, agent }                         its sources checked at once by whoever runs the checks
//     removal { ws, agent }  -> { files }             what Remove would delete, for the confirmation
//     remove { ws, agent, files }                     removed, only when files is still what it would delete
import {
  ROOT, SAMPLE, newAgent, newWatch, renameAgent, addAgent, updateAgent, takenIds, parseAgentsFile, serializeAgentsFile, agentsPath,
  refOk, stateFor, parseState, serializeState, corruptAside, statePath, replayStep, plainId, belongsTo, STORE_KEY, ASK_KEY, ANSWER_KEY, drainAsks,
  projectAgent, LOCK_SH, lockPath, newSource, approveSource, sourceIdentity, scriptPath, resolveUntil, DAILY_TURNS, removeAgent, RESERVED_IDS, showsDemo, runsChecks, startGaps, isApproved, pinSource, pinUsable, snoozeFinding, handleFinding, markSeen, chatInDir, markVisit, summaryFits, DEFAULT_HOURS, watchState,
  withEngine, strandedSummaries, slug, slackSource, markdownSource, suggestionsOf, answerSuggestion, connectorSlackSource, connectorGithubSource, connectorCalendarSource, connectorGmailSource, INSTRUCTION_MAX, INSTRUCTION_LONG,
} from "./alwaysfacts.js";
import { DIR as CONNECTORS_DIR, parseConnections, serviceOf as connService, accessOf } from "./connfacts.js";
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

const ANSWER_KEEP_MS = 60e3;
// Asks that take no lock: they write nothing to agents.json (or only open a file, a tab, a model turn).
const NO_LOCK = new Set(["sample", "removal", "build-source", "draft-setup"]);
// Asks only the person makes on the screen, never a script through always/ask: approving a source, Start trial or Go
// live, the engine and account its turns run on, pausing or stopping, and creating or removing.
const PERSON_ONLY = new Set(["approve", "mode", "engine", "account", "pause", "watch", "create", "remove", "remove-source"]);
const DRAFTS_AT_ONCE = 2;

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
    "Fill in the <…> fields first. Then tell the person to open the agent's Setup tab and review and approve it.",
  ].join("\n");
}

// The suggestions an agent keeps once a source of that kind (or the one named) is added: { suggestedSources } or {}.
const suggestionsLeft = (a, which) => (Array.isArray(a.suggestedSources) && a.suggestedSources.length ? { suggestedSources: answerSuggestion(suggestionsOf(a.suggestedSources), which) } : {});

export class AlwaysStore {
  // appHome: Herdr's app folder (the built-in readers are in mods/ws-switcher/always/). openBuildTab({ ws, agent, prompt,
  // name }): an agent tab with that task (Build with an agent) -> { opened } or { copied } (the prompt on the clipboard).
  constructor({ home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile, runner = () => null, appHome = () => null, openBuildTab = null }) {
    Object.assign(this, { home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile, runner, appHome, openBuildTab });
    this.drafting = 0;
    this.chatting = new Set(); // agents whose conversation this window is answering now
    this.seen = drainAsks(shared(ASK_KEY), [], Date.now()).seen; // asks from before a reload aren't done again
    this.busy = false;
    this.dirty = true;
    this.data = { at: 0, ws: {} };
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
    for (const d of defs) {
      const file = parseAgentsFile(await this.read(agentsPath(this.home(), d.id)));
      const agents = [];
      for (const a of file.agents) {
        const live = await this.read(statePath(this.home(), a));
        const demo = await this.read(statePath(this.home(), a, { demo: true }));
        const hashes = {};
        for (const s of a.sources ?? []) hashes[s.id] = await this.scriptHash(s);
        agents.push(projectAgent(a, { live: live == null ? null : parseState(live), demo: demo == null ? null : parseState(demo) }, { now, hashes }));
        this.chatSoon(a);
      }
      if (agents.length || file.corrupt) ws[d.id] = { agents, ...(file.corrupt ? { corrupt: file.corrupt } : {}) };
    }
    this.loadedAt = now;
    const sig = JSON.stringify(ws);
    if (sig === this.sig) return;
    this.sig = sig;
    this.data = { at: now, ws };
    this.setShared(STORE_KEY, this.data);
  }

  // A source's pin (alwaysfacts pinSource): its program's path and its scripts' contents, or why it can't be pinned.
  scriptHash(src) { return pinSource(this.exec, src); }
  agentDir(a) { return `${this.root()}/${a.ws}/${a.id}`; }
  // What Remove deletes: the agent's folder's files (its saved reports, demo, sample), listed.
  async removal(a) {
    const r = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && find . -type f | sed "s|^\\./||" | sort', "sh", this.agentDir(a)]).catch(() => ({ code: 1, stdout: "" }));
    return String(r.stdout ?? "").split("\n").filter(Boolean);
  }
  // agents.json's agent changed by fn (one agent).
  editAgent(ws, id, fn) {
    return this.editAgents(ws, (file) => {
      const a = file.agents.find((x) => x.id === id);
      if (!a) throw new Error("That agent isn't there any more");
      return { next: { ...file, agents: file.agents.map((x) => (x.id === id ? fn(x) : x)) }, out: { agent: id } };
    });
  }

  // The agent's conversation: when its screen dropped a request (.chat-in) and this window isn't answering it already,
  // it's taken in and answered here (alwaysrun.js chatPump), in this window, never by the background runner.
  chatSoon(a) {
    const key = `${a.ws}/${a.id}`, run = this.runner();
    if (!run || this.chatting.has(key)) return;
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

  // The state a finding lives in: the live report once the agent has a source, else its demo.
  async editFindings(a, fn) {
    const demo = showsDemo(a);
    const path = statePath(this.home(), a, { demo });
    const text = await this.read(path);
    // No report yet: nothing to mark (a visit or a look never makes one).
    if (text == null) return { agent: a.id };
    const st = parseState(text);
    if (st.corrupt) throw new Error("Its saved report is damaged: nothing was changed");
    if (!belongsTo(a, st)) throw new Error("Its saved report belongs to an earlier agent of that name");
    const r = fn(st);
    if (!r.ok) throw new Error(r.error);
    if (r.state !== st) await this.writeTextFile(path, serializeState(r.state), text);
    return { agent: a.id };
  }

  // fn while holding the workspace's lock (made with its folder, the person's alone).
  async locked(ws, fn) {
    if (!plainId(ws)) throw new Error("No such workspace");
    const dir = `${this.root()}/${ws}`, lock = lockPath(this.home(), ws);
    await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
    const r = await this.exec("sh", ["-c", LOCK_SH, "sh", lock, "50"]).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw new Error("Another window or the background runner is saving this workspace's agents: try again");
    try { return await fn(); }
    finally { await this.exec("rm", ["-rf", lock]).catch(() => {}); }
  }

  // The screens' asks, one at a time (the 500 ms tick); the workspaces' list changed: read again.
  tick(cx) {
    if (this.busy) return;
    const sig = (this.shared("workspaces.defs") ?? []).map((d) => d?.id).join(",");
    // Snoozes and deadlines change with time alone: the projection is made again every 30 s.
    if (sig !== this.defSig || Date.now() - (this.loadedAt ?? 0) > 30000) { this.defSig = sig; this.busy = true; cx.spawn(async (cx) => { try { await this.load(); } finally { this.busy = false; } cx.notify(); }); return; }
    const { run: all, seen } = drainAsks(this.shared(ASK_KEY), this.seen, Date.now());
    this.seen = seen;
    // A draft takes a model turn (two minutes at most): answered beside the queue, so other asks never wait for it.
    // Its words leave the shared queue at once.
    for (const ask of all.filter((x) => x.action === "draft-setup")) {
      this.forget(ask.id);
      if (this.drafting >= DRAFTS_AT_ONCE) { this.answer(ask.id, { ok: false, error: "A draft is being made already: wait for it" }); continue; }
      this.drafting++;
      cx.spawn(async (cx) => {
        let answer;
        try { answer = { ok: true, ...(await this.act(ask)) }; } catch (e) { answer = { ok: false, error: String(e?.message ?? e) }; }
        finally { this.drafting--; }
        this.answer(ask.id, answer);
        cx.notify();
      });
    }
    const run = all.filter((x) => x.action !== "draft-setup");
    if (!run.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      for (const ask of run) {
        let answer;
        try { answer = { ok: true, ...(await (NO_LOCK.has(ask.action) ? this.act(ask) : this.locked(String(ask.ws ?? ""), () => this.act(ask)))) }; }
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
  //   always/create/<ws>/<name>        a new agent (the workspace's first preset, else claude) with the sample watch
  //   always/demo-start/<ws>/<agent>   always/demo-next/<ws>/<agent>   always/rename/<ws>/<agent>/<name>
  //   always/sample/<ws>/<agent>/<line>  the sample thread, open at that line (what a report's link does)
  //   always/ask/<ws>/<agent>/<JSON>     the screen's asks a script may make: never one only the person makes (PERSON_ONLY)
  async command(c, presetOf = () => "claude") {
    const [, action, ws, x, y] = String(c).split("/");
    const dec = (v) => { try { return decodeURIComponent(String(v ?? "")); } catch { return String(v ?? ""); } };
    const ask = action === "create" ? { action, ws, name: dec(x), preset: presetOf(ws) }
      : action === "demo-start" || action === "demo-next" ? { action: "demo", ws, agent: x, step: action === "demo-start" ? "start" : "next" }
      : action === "rename" ? { action, ws, agent: x, name: dec(y) }
      : action === "sample" ? { action, ws, agent: x, path: Object.keys(SAMPLE.files)[0], line: Number(y) || undefined }
      // always/ask/<ws>/<agent>/<url-encoded JSON of the screen's ask>: what the screen asks, by a script. A script (an
      // agent building a source included) stages and adjusts; approving, starting, the engine and removing stay the person's.
      : action === "ask" ? (() => { let j; try { j = JSON.parse(dec(y)); } catch { throw new Error("always/ask takes url-encoded JSON"); } if (!j || typeof j !== "object" || Array.isArray(j) || PERSON_ONLY.has(String(j.action))) throw new Error("Not an ask a script makes: only the person does that, on the Always-on screen"); return { ...j, ws, agent: x }; })()
      : null;
    if (!ask) throw new Error(`Unknown always-on command ${action}`);
    try { return await (NO_LOCK.has(ask.action) ? this.act(ask) : this.locked(ws, () => this.act(ask))); }
    finally { await this.load(); }
  }

  // agents.json changed by fn, compare-and-swap, once more if another window wrote it meanwhile.
  async editAgents(ws, fn) {
    if (!(this.shared("workspaces.defs") ?? []).some((d) => d.id === ws)) throw new Error("No such workspace");
    const path = agentsPath(this.home(), ws);
    const text = await this.read(path);
    const file = parseAgentsFile(text);
    if (file.corrupt) throw new Error(`${ws}'s agents file is damaged (${file.corrupt}); it was left as it is`);
    const { next, out } = fn(file);
    await this.writeTextFile(path, serializeAgentsFile(next), text);
    return out;
  }
  async agentOf(ws, id) {
    const file = parseAgentsFile(await this.read(agentsPath(this.home(), ws)));
    if (file.corrupt) throw new Error(`${ws}'s agents file is damaged (${file.corrupt})`);
    const a = file.agents.find((x) => x.id === id);
    if (!a) throw new Error("That agent isn't there any more");
    return a;
  }

  async act(ask) {
    const ws = String(ask.ws ?? "");
    switch (ask.action) {
      case "create":
        return this.editAgents(ws, (file) => {
          const a = newAgent({ ws, name: ask.name, preset: ask.preset ?? null, provider: ask.provider ?? null, model: ask.model ?? null, effort: ask.effort ?? null,
            account: ask.account ?? null, project: ask.project ?? null, taken: takenIds(file), levels: levelsOf(ask.provider) });
          // Its end comes from its own words (the sample's clock is the sample's alone).
          const instruction = ask.instruction || SAMPLE.instruction;
          if (String(instruction).trim().length > INSTRUCTION_MAX) throw new Error(INSTRUCTION_LONG);
          const until = ask.until ?? resolveUntil(instruction) ?? null;
          if (/\buntil\b/i.test(instruction) && !until) throw new Error("Until when? Say a day and time, such as “until Friday at 17:00”.");
          // Schedule & limits, when set on the way in: the same checks as Edit watch and the daily limit.
          const cadence = ask.cadence != null ? Math.max(5, Math.min(240, Number(ask.cadence) || 10)) : undefined;
          const dueWithin = ask.dueWithin != null ? Math.max(10, Math.min(1440, Number(ask.dueWithin) || 120)) : undefined;
          a.watches = [newWatch({ instruction, sources: [SAMPLE.id], until, hours: ask.hours ? hoursOf(ask.hours) : undefined, cadence, dueWithin })];
          a.sources = [];
          const turns = ask.dailyTurns != null ? Math.round(Number(ask.dailyTurns)) : DAILY_TURNS;
          if (!(turns >= 0 && turns <= 500)) throw new Error("A daily limit is 0 to 500 turns");
          a.dailyTurns = turns;
          // A drafted setup's summaries (within the watch's hours, as Summaries… checks them) and suggested sources.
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
          const sug = suggestionsOf(ask.suggestedSources);
          if (sug.length) a.suggestedSources = sug;
          return { next: addAgent(file, a), out: { agent: a.id } };
        });
      // Try built-in demo: an agent on Claude with the sample watch, named Work assistant (2, 3… when an agent has that
      // name), its demo started at 09:00. Nothing is checked or read from an account.
      case "demo-agent": {
        const out = await this.editAgents(ws, (file) => {
          const names = new Set(file.agents.map((x) => String(x.name ?? "").toLowerCase()));
          let name = "Work assistant";
          for (let i = 2; names.has(name.toLowerCase()); i++) name = `Work assistant ${i}`;
          const a = newAgent({ ws, name, provider: "claude", taken: takenIds(file), levels: levelsOf("claude") });
          a.watches = [newWatch({ instruction: SAMPLE.instruction, sources: [SAMPLE.id], until: resolveUntil(SAMPLE.instruction) ?? null })];
          a.sources = [];
          a.dailyTurns = DAILY_TURNS;
          return { next: addAgent(file, a), out: { agent: a.id } };
        });
        const d = await this.demo(ws, { agent: out.agent, step: "start" });
        return { agent: out.agent, step: d.step };
      }
      case "draft-setup": {
        const run = this.runner();
        if (!run) throw new Error("Drafts are made by the sidebar: show it, then try again");
        const r = await run.draftSetup(ws, { text: ask.text, preset: ask.preset ?? null, provider: ask.provider ?? null, model: ask.model ?? null, effort: ask.effort ?? null, account: ask.account ?? null });
        if (!r.ok) throw new Error(r.error);
        return { draft: r.draft };
      }
      case "dismiss-suggestion":
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, suggestedSources: suggestionsOf(a.suggestedSources).filter((s) => s.id !== ask.suggestion) }));
      case "build-source": {
        const a = await this.agentOf(ws, ask.agent);
        const idea = String(ask.idea ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500);
        if (!idea) throw new Error("Say what it should watch first, such as Linear issues or GitHub pull requests");
        if (!this.openBuildTab) throw new Error("No agent can be started from here");
        const r = await this.openBuildTab({ ws, agent: a.id, prompt: buildSourcePrompt({ ws, agent: a, idea }), name: `Source for ${a.name}`.slice(0, 60) });
        return { agent: a.id, ...(r ?? {}) };
      }
      case "rename":
        return this.editAgents(ws, (file) => {
          if (!file.agents.some((a) => a.id === ask.agent)) throw new Error("That agent isn't there any more");
          return { next: updateAgent(file, ask.agent, (a) => renameAgent(a, ask.name)), out: { agent: ask.agent } };
        });
      case "demo": return this.demo(ws, ask);
      // Snooze, Handled and Seen: the agent's own record only (nothing is sent, no source or ledger changes).
      case "snooze": {
        const a = await this.agentOf(ws, ask.agent);
        const w = (a.watches ?? [])[0];
        return this.editFindings(a, (st) => snoozeFinding(st, ask.finding, { until: ask.until, now: Date.now(), rev: ask.rev ?? null, hours: w?.hours ?? null }));
      }
      case "handled": { const a = await this.agentOf(ws, ask.agent); return this.editFindings(a, (st) => handleFinding(st, ask.finding, { now: Date.now() })); }
      case "visit": { const a = await this.agentOf(ws, ask.agent); return this.editFindings(a, (st) => ({ ok: true, state: markVisit(st, Date.now()) })); }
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
      case "seen": { const a = await this.agentOf(ws, ask.agent); return this.editFindings(a, (st) => ({ ok: true, state: markSeen(st, ask.findings, Date.now()) })); }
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
        if (x.kind === "slack" || x.kind === "github" || x.kind === "googlecalendar" || x.kind === "gmail" || x.kind === "markdown") return this.builtIn(ws, ask.agent, x, { suggestion: ask.suggestion ?? null });
        let added = null;
        const out = await this.editAgent(ws, ask.agent, (a) => {
          const taken = new Set((a.sources ?? []).map((s) => s.id));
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
          const watches = (a.watches ?? []).map((w, i) => (i === 0 ? { ...w, sources: [...(w.sources ?? []).filter((sid) => sid !== SAMPLE.id), src.id] } : w));
          return { ...a, sources: [...(a.sources ?? []), src], watches, ...suggestionsLeft(a, { kind: "custom", id: ask.suggestion ?? null }) };
        });
        return { ...out, source: added };
      }
      // A source changed in place (its id stays, so its watch and its report keep it). Its approval goes: whatever
      // changed, Herdr runs nothing of it until it's approved again as shown.
      case "edit-source": {
        const x = ask.source ?? {};
        if (!String(x.id ?? "").trim()) throw new Error("That source isn't there any more");
        if (x.kind === "slack" || x.kind === "github" || x.kind === "googlecalendar" || x.kind === "gmail" || x.kind === "markdown") return this.builtIn(ws, ask.agent, x, { edit: String(x.id) });
        const out = await this.editAgent(ws, ask.agent, (a) => {
          const old = (a.sources ?? []).find((s) => s.id === x.id);
          if (!old) throw new Error("That source isn't there any more");
          const src = { ...sourceOf(x, this.home(), old.id), limit: old.limit, approval: null };
          return { ...a, sources: a.sources.map((s) => (s.id === old.id ? src : s)) };
        });
        return { ...out, source: String(x.id) };
      }
      case "approve": {
        const a = await this.agentOf(ws, ask.agent);
        const src = (a.sources ?? []).find((s) => s.id === ask.source);
        if (!src) throw new Error("That source isn't there any more");
        const hash = await this.scriptHash(src);
        if (!pinUsable(hash)) throw new Error(hash.startsWith("missing") ? "Its program or script isn't there: nothing was approved" : "Its command can't be pinned: nothing was approved");
        if (sourceIdentity(src, hash) !== ask.identity) throw new Error("It changed since it was shown: look at it again before approving");
        return this.editAgent(ws, ask.agent, (x) => ({ ...x, sources: x.sources.map((s) => (s.id === src.id ? approveSource(s, hash) : s)) }));
      }
      case "remove-source": {
        const out = await this.editAgent(ws, ask.agent, (a) => ({ ...a, sources: (a.sources ?? []).filter((s) => s.id !== ask.source),
          watches: (a.watches ?? []).map((w) => ({ ...w, sources: (w.sources ?? []).filter((id) => id !== ask.source) })) }));
        // A Slack source's config goes with it.
        if (plainId(String(ask.source ?? "")) && plainId(String(ask.agent ?? ""))) await this.exec("rm", ["-f", `${this.root()}/${ws}/${ask.agent}/src-${ask.source}.json`]).catch(() => {});
        return out;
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
      case "pause": return this.editAgent(ws, ask.agent, (a) => ({ ...a, paused: Boolean(ask.paused) }));
      // The account its reviews and answers run on (Settings > Accounts' id; "" for the preset's, else the default).
      case "account": {
        const id = String(ask.account ?? "").trim();
        if (id && !/^(main|[a-z0-9][a-z0-9_-]{0,31})$/.test(id)) throw new Error("An account is its id from Settings > Accounts (main, 2, …)");
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, account: id || null }));
      }
      // What its reviews and answers run on: a preset, or a provider of its own, with a model, effort and account over
      // the preset's (each empty for the preset's, else the provider's default). A check reading meanwhile drops its page.
      case "engine":
        return this.editAgent(ws, ask.agent, (a) => withEngine(a, { preset: ask.preset ?? null, provider: ask.provider ?? null, model: ask.model ?? null,
          effort: ask.effort ?? null, account: ask.account ?? null }, { levels: levelsOf(ask.provider) }));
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
      case "limit": {
        const n = Math.round(Number(ask.dailyTurns));
        if (!(n >= 0 && n <= 500)) throw new Error("A daily limit is 0 to 500 turns");
        return this.editAgent(ws, ask.agent, (a) => ({ ...a, dailyTurns: n }));
      }
      case "check-now": {
        const a = await this.agentOf(ws, ask.agent);
        if (a.paused) throw new Error("It's paused: resume it, then Check now");
        if (!runsChecks(a)) throw new Error("Start its trial first: nothing is checked in Setup");
        if (!(a.watches ?? []).some((w) => watchState(w, Date.now()) === "active")) throw new Error("Its watch is paused, stopped or expired: resume it or edit its end first");
        await this.writeTextFile(`${this.agentDir(a)}/.check-now`, String(Date.now()), await this.read(`${this.agentDir(a)}/.check-now`));
        return { agent: a.id };
      }
      case "removal": { const a = await this.agentOf(ws, ask.agent); return { agent: a.id, files: await this.removal(a) }; }
      case "remove": {
        const a = await this.agentOf(ws, ask.agent);
        const files = await this.removal(a);
        if (JSON.stringify(files) !== JSON.stringify(ask.files ?? null)) throw new Error("What it would delete changed since it was shown: look again");
        await this.editAgents(ws, (file) => ({ next: removeAgent(file, a.id), out: {} }));
        if (!plainId(a.id) || RESERVED_IDS.has(a.id)) throw new Error("Not an agent's folder");
        await this.exec("rm", ["-rf", this.agentDir(a)]);
        return { agent: a.id, removed: files.length };
      }
      case "sample": {
        const a = await this.agentOf(ws, ask.agent);
        const rel = String(ask.path ?? "");
        if (!Object.hasOwn(SAMPLE.files, rel)) throw new Error("Not a sample file");
        const path = `${this.home()}/${ROOT}/${a.ws}/${a.id}/${rel}`;
        await this.ensureSample(a);
        // Through no link out of the agent's folder: its real path must still be inside it.
        const base = `${this.home()}/${ROOT}/${a.ws}/${a.id}`;
        const rp = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P && realpath "$2"', "sh", base, path]).catch(() => ({ code: 1, stdout: "" }));
        const [realBase, realFile] = String(rp.stdout ?? "").trim().split("\n");
        if (rp.code !== 0 || !realBase || !realFile || !realFile.startsWith(`${realBase}/`)) throw new Error("That sample file leads outside the agent's folder: not opened");
        await this.openFile(realFile, Number.isInteger(ask.line) ? ask.line : undefined);
        return { agent: a.id };
      }
      default: throw new Error(`Unknown ask ${ask.action}`);
    }
  }

  // A built-in source added or edited (Slack or a markdown file): checked, its Slack config written (0600, beside the
  // agent's report, no token in it) before agents.json, then saved with no approval. edit: the source's id when editing.
  async builtIn(ws, agentId, x, { edit = null, suggestion = null } = {}) {
    const a = await this.agentOf(ws, agentId);
    const script = (k) => `${this.appHome?.() || `${this.home()}/.config/herdr-app`}/mods/ws-switcher/always/${k}-read.mjs`;
    let id;
    if (edit) {
      const old = (a.sources ?? []).find((s) => s.id === edit);
      if (!old) throw new Error("That source isn't there any more");
      id = old.id;
    } else {
      const taken = new Set((a.sources ?? []).map((s) => s.id));
      id = String(x.id ?? "").trim();
      if (!id) {
        const name = String(x.title ?? "").trim() || (x.kind === "slack" ? `slack ${x.teamName || x.team || ""}` : x.kind === "github" ? "github reviews" : x.kind === "googlecalendar" ? "calendar changes" : x.kind === "gmail" ? "gmail labels" : String(x.file ?? "").split("/").pop().replace(/\.[a-z]+$/i, ""));
        const base = slug(name).slice(0, 40);
        id = base;
        for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
      }
      if (taken.has(id)) throw new Error(`It has a source called ${id} already`);
    }
    if (!plainId(id)) throw new Error("a source needs a plain id");
    let src;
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
    const writeConfig = async (dir, config) => {
      await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
      const path = `${dir}/src-${id}.json`;
      await this.writeTextFile(path, `${JSON.stringify(config, null, 1)}\n`, await this.read(path));
      await this.exec("chmod", ["600", path]).catch(() => {});
    };
    if (x.kind === "github") {
      // A connected GitHub account: the user id and login it was verified as, whatever the screen sent; repositories
      // listed for another account are refused.
      const c = await connectionFor("github");
      if (x.me && String(x.me) !== c.identity.user) throw new Error(`The repositories were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the gh login it was added as; the GET paths approved are Herdr's own list (connfacts accessOf).
      const { source, config } = connectorGithubSource({ id, title: x.title, script: script("connector-github"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, meName: c.identity.userName, access: accessOf("github"), repos: x.repos });
      await writeConfig(dir, config);
      src = source;
    } else if (x.kind === "googlecalendar") {
      // A connected Google Calendar account: the address it was verified as, whatever the screen sent; calendars listed
      // for another account are refused.
      const c = await connectionFor("googlecalendar");
      if (x.me && String(x.me).toLowerCase() !== c.identity.user) throw new Error(`The calendars were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the Claude account it was added with; the model and read tools approved are Herdr's own list.
      const { source, config } = connectorCalendarSource({ id, title: x.title, script: script("connector-calendar"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, access: accessOf("googlecalendar"), calendars: x.calendars, range: x.range });
      await writeConfig(dir, config);
      src = source;
    } else if (x.kind === "gmail") {
      // A connected Gmail account: the address it was verified as, whatever the screen sent; labels listed for another
      // account are refused.
      const c = await connectionFor("gmail");
      if (x.me && String(x.me).toLowerCase() !== c.identity.user) throw new Error(`The labels were listed for another account than ${c.name}: load them again`);
      const dir = this.agentDir(a);
      // Read through the Claude account it was added with; the model and read tools approved are Herdr's own list.
      const { source, config } = connectorGmailSource({ id, title: x.title, script: script("connector-gmail"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name,
        via: c.via, me: c.identity.user, access: accessOf("gmail"), labels: x.labels });
      await writeConfig(dir, config);
      src = source;
    } else if (x.kind === "slack" && x.connection != null) {
      // A connected account: only one of this workspace's own (its connections.json), the Claude account it's reached
      // through and the team and person it was verified as, whatever the screen sent. A selection listed for another
      // account is refused. The model and read tools approved are Herdr's own list (connfacts accessOf).
      const c = await connectionFor("slack");
      if (x.team && x.team !== c.identity.team) throw new Error(`The channels were listed for another account than ${c.name}: search them again`);
      const dir = this.agentDir(a);
      const { source, config } = connectorSlackSource({ id, title: x.title, script: script("connector-slack"), dir, ws, agent: a.id, connection: c.id, connectionName: c.name, via: c.via,
        team: c.identity.team, teamName: c.identity.teamName, origin: c.identity.origin, me: c.identity.user, meName: c.identity.userName, access: accessOf("slack"),
        channels: x.channels, people: x.people ?? {}, lookbackDays: x.lookbackDays });
      await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
      const path = `${dir}/src-${id}.json`;
      await this.writeTextFile(path, `${JSON.stringify(config, null, 1)}\n`, await this.read(path));
      await this.exec("chmod", ["600", path]).catch(() => {});
      src = source;
    } else if (x.kind === "slack") {
      const dir = this.agentDir(a);
      const { source, config } = slackSource({ id, title: x.title, script: script("slack"), dir, secret: x.secret, team: x.team, teamName: x.teamName, origin: x.origin,
        channels: x.channels, people: x.people ?? {}, me: x.me ?? null, lookbackDays: x.lookbackDays });
      await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
      const path = `${dir}/src-${id}.json`;
      await this.writeTextFile(path, `${JSON.stringify(config, null, 1)}\n`, await this.read(path));
      await this.exec("chmod", ["600", path]).catch(() => {});
      src = source;
    } else {
      const file = String(x.file ?? "").trim().replace(/^~(?=\/|$)/, this.home());
      markdownSource({ id, title: x.title, script: script("markdown"), file });
      // The file's real path (a link, common in synced notes and dotfiles, resolved): the reader runs in its folder on
      // its name, so it never reads through a link out of that folder.
      const r = await this.exec("sh", ["-c", 'test -f "$1" && realpath "$1"', "sh", file]).catch(() => ({ code: 1, stdout: "" }));
      const real = String(r.stdout ?? "").trim();
      if (r.code !== 0 || !real.startsWith("/") || real.includes("\n")) throw new Error("That file isn't there: pick it again");
      const title = String(x.title ?? "").trim() || file.split("/").pop().replace(/\.(md|markdown|mdx|txt)$/i, "");
      ({ source: src } = markdownSource({ id, title, script: script("markdown"), file: real }));
    }
    const out = await this.editAgent(ws, agentId, (b) => {
      if (edit) {
        const old = (b.sources ?? []).find((s) => s.id === edit);
        if (!old) throw new Error("That source isn't there any more");
        return { ...b, sources: b.sources.map((s) => (s.id === edit ? { ...src, limit: old.limit, approval: null } : s)) };
      }
      if ((b.sources ?? []).some((s) => s.id === id)) throw new Error(`It has a source called ${id} already`);
      const watches = (b.watches ?? []).map((w, i) => (i === 0 ? { ...w, sources: [...(w.sources ?? []).filter((sid) => sid !== SAMPLE.id), src.id] } : w));
      return { ...b, sources: [...(b.sources ?? []), src], watches, ...suggestionsLeft(b, { kind: x.kind, id: suggestion }) };
    });
    return { ...out, source: id };
  }

  // The sample's files beside the demo, so its links open (written once; a changed one is left alone).
  async ensureSample(a) {
    for (const [rel, text] of Object.entries(SAMPLE.files)) {
      const path = `${this.home()}/${ROOT}/${a.ws}/${a.id}/${rel}`;
      if ((await this.read(path)) == null) await this.writeTextFile(path, text, null).catch(() => {});
    }
  }

  // The demo: start replays the first step into a fresh demo.json (a damaged one is kept aside first: the
  // person pressed Start); next replays the step after the last one. Its own file: live progress is never read.
  async demo(ws, ask) {
    const a = await this.agentOf(ws, ask.agent);
    const path = statePath(this.home(), a, { demo: true });
    const text = await this.read(path);
    let st = text == null ? stateFor(a) : parseState(text);
    let expected = text;
    if (ask.step === "start") {
      if (st.corrupt && text != null) {
        const aside = corruptAside(path);
        const r = await this.exec("mv", ["-n", path, aside]);
        if (r.code !== 0) throw new Error("Couldn't keep the damaged demo aside; nothing was changed");
        expected = null;
      }
      st = stateFor(a);
      await this.ensureSample(a);
      const r = replayStep(st, SAMPLE, 0, { agent: a });
      if (!r.ok) throw new Error(r.error);
      await this.writeTextFile(path, serializeState(r.state), expected);
      return { agent: a.id, step: 0 };
    }
    if (st.corrupt) throw new Error("The demo's saved report is damaged: Start the demo again to keep it aside");
    if (!belongsTo(a, st)) throw new Error("This demo belongs to an earlier agent of that name: Start the demo again");
    const i = (st.replay ?? -1) + 1;
    if (i >= SAMPLE.steps.length) throw new Error("The demo is at its end: Start it again to replay it");
    const r = replayStep(st, SAMPLE, i, { agent: a });
    if (!r.ok) throw new Error(r.error);
    await this.writeTextFile(path, serializeState(r.state), expected);
    return { agent: a.id, step: i, turns: r.turns, raised: r.raised };
  }
}
