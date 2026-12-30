// The agents of the assistant's tasks: started, found again after a stop, followed, and their answers brought back.
// assistant.js has the presses and asks this for check, launch and end; assistfacts.js has the states. Used by the switcher
// (a press starts its agent in the window that won it; the window follows while it owns the checks) and by the background
// runner (runner/main.js), which follows while it's on.
//
// An agent runs in a terminal of its own, named after the attempt ("as-<task>-<n>": herdr-core refuses a second live one of
// a name) and labelled with the task (ws.task) and its tab. The tab is in the task before the terminal is made, so whoever
// follows finds it after a stop. An address can be another terminal's after a restart: nothing is read or ended at one
// whose tab isn't the task's. A task on a branch of its own runs as a card on the workspace's board, and follows it
// (assistcard.js); its agent is the card's, also one the board started on it later.
import { terminalOf } from "./runfacts.js";
import { labelsWith } from "./phonestartfacts.js";
import { outcomeOf } from "./notif.js";
import { presetLaunch, withTask } from "./defs.js";
import { presetEngine, engineOf } from "./alwaysrun.js";
import { agentArgv, exitOf, beforeExit } from "./agentargv.js";
import { lastReply, replyKinds } from "./replyfacts.js";
import { CardWork } from "./assistcard.js";
import { ReplyWork } from "./assistreply.js";
import { LookWork } from "./assistlook.js";
import { StartedWork } from "./assiststarted.js";
import { ASKS_NEW, WENT_ON, questionOf, sendReply } from "./askfacts.js";
import { START_WAIT_MS, RESULT_MAX, QUESTION_MAX, CLOSING, long, move, putRow, logged, emptyBody, linksIn, follow as toState, presetMark, denyArgs, taskLabel, line } from "./assistfacts.js";
import { Conns } from "./assistconns.js";
import { asksOf, asksRead } from "./asksfacts.js";
import { folderMark, grant, cleanShown, connectorsOf, listed, nameOf } from "./usesfacts.js";

export const LOOK_MS = 2000;
const HELD = 1500;           // a state counts once two looks in a row saw it
const GONE = 5000;           // a terminal not listed this long is gone (one just made takes a moment)
const NEVER = 20000;         // an agent that is idle and was never seen working has ended its turn after this
const QUIET = 60000;         // an agent that says nothing this long asks something first, or has left its shell
const ANSWER_WAIT = 8000;    // an agent just answered may look as it did before for this long
const DONE_LOOKED = 20;      // tasks done by their card that are still looked at
const SLOW_LOOK = 10000;     // how often the screen of one that says nothing is read after that

const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const said = (r, what) => String(r?.stderr ?? "").trim() || String(r?.stdout ?? "").trim() || what;
const base = (p) => String(p).split("/").pop();
// What's refused, and why in one word for a phone (assistant.js).
const refuse = (why, text) => Object.assign(new Error(text), { why });
const LESS = { yes: 0, unknown: 1, never: 2 }; // how little an agent asks before it acts

// Where a program's own word is in a command: past env, VAR=x and herdr-ws-agent with its options, which come in pairs.
export function programAt(argv) {
  let i = argv[0] === "env" ? 1 : 0;
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i] ?? "")) i++;
  if (base(argv[i] ?? "") === "herdr-ws-agent") for (i++; /^--(account|instructions|task|remote|model|effort)$/.test(argv[i] ?? "");) i += 2;
  return i;
}

// What a look at a task's agent means: { to } (a why of needs you, or "working"), { up: true } (it's working, noted once), or
// null (nothing new). word: what's seen now; for: how long it has been that; exit: its exit code when it left its shell.
export function stepOf(row, { word, for: held, exit = null, age = Infinity, finished = false }) {
  const ask = row.state === "needs" && row.why === "ask", on = row.state === "working" || ask, up = Boolean(row.run?.up);
  if (word === "working") return row.state !== "working" ? { to: "working" } : up ? null : { up: true };
  if (word === "blocked") return ask || held < HELD ? null : { to: "ask" };
  if (!on) return null;
  if (word === "gone") return held >= GONE ? { to: "closed" } : null;
  if (word === "ended") return held >= (up || finished ? HELD : NEVER) ? { to: "result" } : null;
  if (exit !== null) return exit === 0 ? { to: "result" } : { to: "failed", exit };
  if (up) return held >= QUIET ? { to: "failed", exit: null } : null;
  return !ask && held >= QUIET && age >= QUIET ? { to: "ask" } : null;
}

export class AssistWork {
  // files: AssistFiles. agents, terminals: Herdr's lists. defs, presetsFor: the workspaces and their presets.
  // accountLook: AlwaysRunner's. conversation(terminal,
  // app): Runner's. sending: the agents an answer is on its way to (main.js shares it with the bell's Reply). launcher(): whether herdr-ws-agent is there. boardOn(): Settings > Features (a start's, as appHome). spaceFor(ws, folder): the space a start goes to (windows only). shell(): the person's. platform(): "macos", "linux" or "windows". always(): the AlwaysRunner, for the replies written and the questions looked up by themselves (assistreply.js, assistlook.js), and its costs; null: none are.
  constructor(h) { Object.assign(this, { log() {}, spaceFor: () => null, clock: Date.now, launcher: () => false, sending: new Set(), always: () => null, ...h }); this.cards = new CardWork(this); this.replies = new ReplyWork(this); this.looks = new LookWork(this); this.conns = new Conns(this); this.started = new StartedWork(this); this.seen = new Map(); this.last = 0; this.busy = false; this.parsed = null; }

  // --- a start (assistant.js has the order) ---

  folderOf(ws, project) {
    const d = (this.defs() ?? []).find((x) => x?.id === ws && !x.error);
    if (!d) throw refuse("folder", "That workspace isn't there any more");
    const folder = project ? (String(project).startsWith("/") ? project : (d.folders ?? []).find((f) => base(f) === project)) : d.root || d.folders?.[0];
    if (!folder) throw refuse("folder", project ? `${d.name ?? ws} has no project ${project} any more` : `${d.name ?? ws} has no folder to start in: pick a project`);
    return folder;
  }
  presetOf(asked) {
    const p = this.presetsFor(asked.ws).find((x) => x.name === asked.preset);
    if (!p) throw refuse("changed", `The agent ${asked.preset || "you picked"} isn't there any more: pick another`);
    if (presetMark(p) !== asked.mark) throw refuse("changed", "The agent's setup changed. Look again.");
    return p;
  }
  async has(test, ...args) { return (await this.exec("sh", ["-c", test, "sh", ...args]).catch(() => ({ code: 1 }))).code === 0; }
  async check(a, row, asked) {
    const folder = this.folderOf(asked.ws, asked.project), preset = this.presetOf(asked);
    // Its real path too: a space's folder is what its shell says, with links followed.
    const at = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P', "sh", folder]).catch(() => ({ code: 1 }));
    if (at.code !== 0) throw refuse("folder", `The folder ${folder} isn't there any more`);
    const { argv } = presetLaunch(preset, asked.text), i = argv[0] === "env" ? 1 : 0;
    const words = [...new Set([argv.slice(i).find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)), argv[programAt(argv)]])];
    for (const w of words) if (!w || !(await this.has('command -v -- "$1" >/dev/null 2>&1', w) || (await this.inShell(w)))) throw refuse("missing", `${w || "Its program"} isn't installed on this computer`);
    const before = this.agentAt(row);
    if (before && ["working", "blocked"].includes(before.status) && row.why !== "ask") throw refuse("state", "Its earlier agent is still at work in its tab");
    if (asked.asks !== undefined && !(await this.asksStill(preset, folder, asked))) throw refuse("changed", "Whether it asks before it acts changed. Look again.");
    const card = asked.branch === true ? await this.cards.check(a, row, asked, folder) : null;
    asked.deny = await this.denied(a, asked, preset);
    // A branch has a space of its own, as the board gives one.
    if (asked.branch === true) return { space: `sp${hex(32)}`, tab: `tb${hex(32)}`, up: false, card };
    return { space: (this.spaceFor(asked.ws, folder) ?? this.spaceFor(asked.ws, String(at.stdout).trim()))?.id ?? `sp${hex(32)}`, tab: `tb${hex(32)}`, up: false };
  }
  // Whether it still asks at least as much as the phone's page said (asked.asks), by its settings as they are now. config: the
  // folder of the account it starts on, null for the program's own, false when nobody can tell; accounts: the mark of accounts.json,
  // which says what that account is.
  async asksStill(preset, folder, { asks, config = false, accounts }) {
    const home = this.home(), at = async (what, f) => {
      const r = await this.exec("sh", ["-c", `[ -e "$1" ] || [ -L "$1" ] || exit 3; ${what} "$1"`, "sh", f]);
      if (r.code !== 0 && r.code !== 3) throw new Error("it can't be read");
      return r.code === 3 ? null : r.stdout;
    };
    if (folderMark((await at("cat", `${home}/.herdr/accounts.json`)) ?? "") !== accounts) return false;
    const { argv } = presetLaunch(preset, ""), now = config === false ? asksOf(argv) : await asksRead(argv, { home, folder, config: config ?? undefined }, (f) => at("cat", f), async (d) => (await at("ls -1A", d))?.split("\n").filter(Boolean) ?? null);
    return LESS[now] <= LESS[asks];
  }
  // The person's own shell may know programs that Herdr's environment doesn't, and that's where the agent starts.
  async inShell(w) {
    const sh = this.shell(), fish = base(sh ?? "") === "fish";
    if (!sh) return false;
    return (await this.exec(sh, ["-lic", fish ? "command -v $argv[1] >/dev/null 2>&1" : 'command -v -- "$1" >/dev/null 2>&1', ...(fish ? [] : ["sh"]), w], { timeout: 15000 }).catch(() => ({ code: 1 }))).code === 0;
  }
  // The Claude account a preset's agent runs on; null when it can't be told.
  async engineOf(preset) {
    const e = presetEngine(preset);
    if (e.program !== "claude") return { program: e.program, account: null };
    if (/(^|\s)CLAUDE_CONFIG_DIR=/.test(preset.command ?? "")) return { program: "claude", account: null };
    const look = await this.accountLook("claude", e.account || e.launcherAccount || "").catch(() => null);
    return { program: "claude", account: look?.go ? look.id || look.account || "main" : null };
  }
  // The Claude account the assistant itself is on, for Setup's list. One that runs on another program: Claude's own default.
  async ownAccount(a) {
    const e = engineOf(a, this.presetsFor(a.ws) ?? []), look = await this.accountLook("claude", (e.provider === "claude" && e.account) || "").catch(() => null);
    return { program: "claude", account: look?.go ? look.id || look.account || "main" : null };
  }
  // Whether a program has Claude's connectors. One that isn't known may be Claude by another name.
  isClaude(program) { return !["codex", "pi", "agy", "grok", "opencode"].includes(program); }
  // The connectors and tools its agent mustn't have, by what Start showed (asked.uses: { shown, without, picks }), what Setup says
  // and what there is at this moment in the folder it starts in (a new worktree has its project's). Throws, in the words the page shows, when the agent would get more than was shown,
  // or less without the card saying so.
  async denied(a, asked, preset) {
    const { program, account } = await this.engineOf(preset);
    if (!this.isClaude(program)) return [];
    const { file } = await this.files.assistant(), shown = cleanShown(asked.uses?.shown), without = Array.isArray(asked.uses?.without) ? asked.uses.without : [];
    // The card couldn't name them: it said that the agent starts without any.
    if (!shown) return grant({}).deny;
    const now = account ? await this.conns.tools(a, { account, folder: this.folderOf(asked.ws, asked.project) }) : null, servers = now?.servers;
    if (!servers) throw refuse("changed", "Herdr can't tell any more what its account has. Look again.");
    const g = grant({ shown, uses: file.uses, servers, tools: now.names ?? null, without });
    if (g.turned.length) throw refuse("changed", `${listed(g.turned)} can write in Slack, Gmail or Google Calendar, so ${g.turned.length === 1 ? "it's" : "they're"} off now. Look again.`);
    if (g.more.length) throw refuse("changed", `It would have ${listed(g.more)} now, which wasn't in the list. Look again.`);
    const named = (id) => connectorsOf(servers).find((c) => c.id === id)?.name ?? nameOf(id);
    if (g.blind.length) throw refuse("changed", `${listed(g.blind.map(named))} couldn't be read just now, so its agent would start without ${g.blind.length === 1 ? "it" : "them"}. Press Start again if that's fine.`);
    return g.deny;
  }
  // A command without those, in the person's shell, as every agent of a task starts.
  shellArgv(argv, deny) {
    const at = programAt(argv) + 1;
    return agentArgv([...argv.slice(0, at), ...denyArgs(deny), ...argv.slice(at)], { shell: this.shell(), login: this.platform() === "macos", exit: true });
  }
  // Exactly what runs: the preset's command, told the text Start showed and Herdr's closing line. Nothing of the assistant's
  // own (a source, an account, a setting, another message) is in it. asked.deny: from check(), a moment ago.
  async argvOf(a, asked) {
    const preset = this.presetOf(asked), l = presetLaunch(preset, `${asked.text}\n\n${CLOSING}`), { argv, task } = withTask(l.argv, l.task);
    return this.shellArgv([...argv, ...(task?.trim() ? [task.trim()] : [])], asked.deny ?? await this.denied(a, asked, preset));
  }
  async launch(a, row, asked) {
    const folder = this.folderOf(asked.ws, asked.project);
    if (row.run.n > 1) await this.endOthers(a, row);
    if (asked.branch === true) {
      const deny = asked.deny ?? await this.denied(a, asked, this.presetOf(asked));
      return this.cards.launch(a, row, asked, folder, async (at, argv) => {
        // A new worktree has only the settings that are in git.
        if (asked.asks !== undefined && at !== folder && !(await this.asksStill(this.presetOf(asked), at, asked))) throw refuse("changed", "In its new worktree it would ask less before it acts than the phone showed");
        return (await this.run(a, row, at, this.shellArgv(argv, deny))).terminal;
      });
    }
    return this.run(a, row, folder, await this.argvOf(a, asked));
  }
  async run(a, row, folder, argv) {
    const { space, tab, name } = row.run, [, phone, act] = /^(p[0-9a-f]{10})-([0-9a-f]{16})$/.exec(row.run.by ?? "") ?? [];
    const its = { "herdr.space": space, "herdr.tab": tab, "herdr.seen": "0", "ws.task": taskLabel(a, row.id) };
    // Started from a phone with no window open, only these say whose its new space is.
    const labels = phone ? labelsWith({ ws: row.run.ws, phone, act, name: line(row.title, 120) || name }, its) : its;
    const r = await this.exec("hc", ["run", "--json", "--bg", "--keep", "--no-parent", "--cwd", folder, "--name", name,
      ...Object.entries(labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]), "--", ...argv], { timeout: 60000 });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* said below */ }
    const terminal = out?.address ?? out?.terminal?.address ?? out?.terminal ?? null;
    if (r.code === 0 && typeof terminal === "string") { this.log(`started ${row.run.id} at ${terminal}`); this.started.note(a, row, terminal); return { terminal }; }
    // Its name is taken: this attempt runs already.
    if ((out?.error?.code ?? out?.code) === "name_taken" || /name_taken/.test(`${r.stdout}${r.stderr}`)) { const t = await this.find(a, row); if (t) { this.started.note(a, row, t); return { terminal: t }; } }
    // refused: the engine answered, so nothing is still coming (startcard.js).
    throw Object.assign(new Error(out?.error?.message || said(r, "herdr-core didn't start it")), { refused: Boolean(out?.error) });
  }
  // The terminals of a task: those of its attempt n (its tab's), or of all of them. Labels are asked for, so none is anybody else's.
  async listed(a, id, labels = []) {
    const r = await this.exec("hc", ["ls", "--all", "--json", "--label", `ws.task=${taskLabel(a, id)}`, ...labels.flatMap((l) => ["--label", l])], { timeout: 20000 });
    let j = null;
    try { j = JSON.parse(r.stdout); } catch { /* below */ }
    const l = Array.isArray(j) ? j : j?.terminals;
    if (r.code !== 0 || !Array.isArray(l)) throw new Error(said(r, "herdr-core didn't answer"));
    return l.filter((t) => typeof t?.address === "string");
  }
  async find(a, row) { const l = await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`]); return (l.find((t) => t.state === "live") ?? l[0])?.address ?? null; }
  async kill(list) {
    for (const t of list.filter((x) => x.state === "live")) {
      const r = await this.exec("hc", ["kill", t.address], { timeout: 20000 });
      if (r.code !== 0) throw new Error(`Its agent couldn't be ended: ${said(r, "herdr-core refused")}`);
    }
  }
  async end(a, row) {
    if (row.run?.handed) throw refuse("board", "Its agent was started from the board: stop it in its tab");
    if (row.run?.tab) await this.kill(await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`]));
  }
  // The agents of the attempts before this one: a task has one at a time.
  async endOthers(a, row) {
    const own = new Set((await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`])).map((t) => t.address));
    await this.kill((await this.listed(a, row.id)).filter((t) => !own.has(t.address)));
  }

  // An answer typed into its waiting agent (askfacts.js sendReply): only while it asks what the task shows. { state, why,
  // question? }: question, what it asks now, when that's why it wasn't sent.
  async answer(row, question, text) {
    const no = (why, word) => ({ state: "failed", why, word });
    if (terminalOf({ terminal: row.run.terminal, tab: row.run.tab }, this.terminals() ?? [])?.state !== "live") return no("Its tab was closed, so there's no one to answer", "ended");
    if (this.agentAt(row)?.status === "working") return no(WENT_ON, "on");
    const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim(), at = (screen) => asks(screen.join("\n"));
    const r = await sendReply({ hc: (args) => this.exec("hc", args, { timeout: 90000 }), sending: this.sending, address: row.run.terminal, text,
      menu: (screen) => at(screen).menu, same: (screen) => row.why !== "ask" || flat(at(screen).text) === flat(question?.text) });
    if (!r.screen) return r;
    const now = at(r.screen);
    return { state: "failed", word: now.menu ? "menu" : "asks", why: now.menu ? "It shows choices, and only its terminal can pick one. Your answer wasn't sent." : ASKS_NEW, ...(row.why === "ask" ? { question: now } : {}) };
  }

  // --- following ---

  agentAt(row) { return row.run?.terminal ? (this.agents() ?? []).find((x) => x.address === row.run.terminal && (!x.tab || x.tab === row.run.tab || String(x.tab).endsWith(`/${row.run.tab}`))) ?? null : null; }
  tick(cx) {
    const now = this.clock();
    if (this.busy || now - this.last < LOOK_MS) return;
    this.last = now;
    this.busy = true;
    cx.spawn(async (cx) => { try { const own = await this.look(); if (own) cx.spawn(() => own.next()); } catch (e) { this.log(`the assistant's agents: ${String(e?.message ?? e)}`); } finally { this.busy = false; } });
  }
  // What's due by itself, a question to look up before a reply: it takes minutes, so it's done beside this.
  async look() {
    const { file: who } = await this.files.assistant();
    if (who.corrupt || !who.agent) return;
    const a = { ws: who.ws, id: who.agent, gen: who.gen };
    const { file } = await this.files.tasks(a);
    if (file.corrupt) return;
    const on = (r) => r.run.terminal && (r.state === "working" || (r.state === "needs" && ["ask", "result"].includes(r.why)));
    const all = Object.values(file.tasks).filter((r) => r.run?.tab), carded = (r) => r.run.card && r.state === "needs";
    // A card can come back from Done too: the last ones its card, or a check, took there.
    const done = all.filter((r) => r.run.card && r.state === "done" && ["card", "check"].includes(r.doneBy)).sort((x, y) => y.doneAt - x.doneAt).slice(0, DONE_LOOKED);
    const rows = [...all.filter((r) => r.state === "starting" || on(r) || carded(r)), ...done];
    for (const k of this.seen.keys()) if (!rows.some((r) => r.run.id === k)) this.seen.delete(k);
    for (const row of rows) {
      try { if (row.state === "starting") await this.recover(a, row); else if (row.run.card) await this.followCard(a, row); else await this.follow(a, row); }
      catch (e) { this.log(`${row.run.id}: ${String(e?.message ?? e)}`); }
    }
    await this.started.look(a, file).catch((e) => this.log(`the agents it started: ${String(e?.message ?? e)}`));
    return [this.looks, this.replies].find((w) => w.due(who, file)) ?? null;
  }
  // The task changed by whoever follows it, unless it changed since it was looked at (the next look sees it as it is).
  change(a, row, fn) {
    return this.files.editTasks(a, async (file) => {
      const r = file.tasks[row.id];
      if (!r || r.rev !== row.rev || r.run?.n !== row.run.n) return null;
      const old = (await this.files.bodies(a, [r]))[r.id] ?? emptyBody(), out = fn(r, old), { row: next, body } = out ?? {};
      if (!out) return null;
      return body ? { file: putRow(file, { ...next, body: r.body + 1 }), bodies: { [r.id]: body } } : { file: putRow(file, next) };
    });
  }
  // Started over a minute ago and not said to be running: found by its labels, it goes on; else it didn't start. It is never
  // started here.
  async recover(a, row) {
    const now = this.clock();
    if (now - Math.max(row.run.started ?? 0, row.run.beat ?? 0) < START_WAIT_MS) return;
    const terminal = await this.find(a, row), carded = Boolean(row.run.step || row.run.card || row.run.branch), card = terminal && carded ? await this.cards.finish(a, row, terminal) : null;
    if (terminal) this.started.note(a, row, terminal);
    const stays = !terminal && carded ? await this.cards.takeBack(a, row, null) : "", text = stays ? `It didn't start. ${stays}` : "It didn't start";
    await this.change(a, row, (r, body) => (terminal
      ? { row: move(r, "working", null, { now, run: { ...r.run, terminal, ...(card ? { card } : {}), step: null } }) }
      : { row: move(r, "needs", "failed", { now }), body: logged({ ...body, result: { text, links: [], outcome: "failed" } }, "It didn't start", now) }));
  }
  // A task that runs as a card: first what the card says, then its agent. The column counts when it changed, or when the task
  // waited for it: what the person did to the task itself (Done, Put back) stands until the card moves again.
  async followCard(a, row) {
    const seen = await this.cards.look(a, row, GONE), now = this.clock();
    if (!seen) return;
    const { state, why } = row;
    if (seen.gone) {
      if (state !== "done" && why !== "gone") await this.change(a, row, (r, body) => ({ row: toState(r, "needs", "gone", { now }), body: logged(body, "Its card is gone", now) }));
      return;
    }
    const { card, says, items } = seen, was = row.run.card, moved = card.col !== was.col, back = why === "gone", tried = presetMark({ name: JSON.stringify(items) });
    // What a check took to Done stays there until its card moves.
    const to = state === "done" && row.doneBy === "check" && !moved ? null
      : says === "done" ? (state !== "done" && (moved || state === "working" || back) ? ["done", null] : null)
      : says === "review" ? (state === "working" || back || why === "result" || state === "done" || (moved && !["review", "ask"].includes(why)) ? ["needs", "review"] : null)
        : state === "done" || why === "review" || back ? ["working", null] : null;
    // Another agent on the card (handed over on the board, or started there again): it's that one from now on.
    const other = seen.terminal && seen.terminal !== row.run.terminal ? { terminal: seen.terminal, tab: seen.tab ?? row.run.tab, space: null, handed: true, up: false, app: null, said: false, idle: false } : {};
    const run = { ...row.run, ...other, card: { ...card, tried }, ...(to?.[0] === "working" ? { idle: true } : {}) }, facts = JSON.stringify(run) !== JSON.stringify(row.run);
    if (to || facts) {
      await this.change(a, row, (r, body) => {
        const next = to ? toState(r, to[0], to[1], { now, run, ...(to[0] === "done" ? { doneBy: "card" } : {}) }) : { ...r, run };
        // Put back from there, it waits for the person, whatever it was before: its card is done.
        if (to?.[0] === "done") next.from = "needs/review";
        const words = to && { done: "Its card is done", needs: "Its card is in Review", working: "Its card was moved back" }[to[0]];
        // Only its texts when those changed: a pull request's link doesn't make a press on the task stale.
        return to || tried !== was.tried ? { row: next, body: { ...(words ? logged(body, words, now) : body), card: { items }, ...(to?.[1] === "review" ? { question: null } : {}) } } : { row: next };
      });
      return;
    }
    // Stopped, closed or failed stays so until another agent is on the card.
    if (state === "done" || !row.run.terminal || back || (["stopped", "closed", "failed"].includes(why) && !row.run.handed)) return;
    await this.follow(a, row);
  }
  async follow(a, row) {
    const terms = this.terminals() ?? [], now = this.clock();
    // No list from Herdr: herdr-core says whether that's because the last terminal was closed (it throws when it can't tell).
    if (!terms.length && (await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`])).some((t) => t.state === "live")) return;
    const live = terminalOf({ terminal: row.run.terminal, tab: row.run.tab }, terms)?.state === "live", ag = live ? this.agentAt(row) : null;
    const word = !live ? "gone" : !ag ? "quiet" : ag.status === "working" ? "working" : ag.status === "blocked" ? "blocked" : "ended";
    const was = this.seen.get(row.run.id), s = was?.word === word ? was : { word, since: now, read: 0 };
    this.seen.set(row.run.id, s);
    // Just answered, it may still show what it asked: that counts again only after a while.
    const told = row.run.answered ?? 0, held = now - (s.since < told ? Math.max(s.since, told + ANSWER_WAIT - HELD) : s.since), open = row.state === "working" || row.why === "ask";
    let screen = null, exit = null;
    if (word === "quiet" && open && now - s.read >= (held > QUIET ? SLOW_LOOK : LOOK_MS) - 100) { s.read = now; screen = await this.screen(row); exit = exitOf(screen); }
    if (row.why === "review" && word !== "blocked") {
      // In Review its agent's last message is what there is to read, also one that came after the card moved.
      if (word === "working" && row.run.said) await this.change(a, row, (r) => ({ row: { ...r, run: { ...r.run, said: false } } }));
      if (word === "ended" && held >= HELD && !row.run.said) { const result = await this.answerOf(row, ag); await this.change(a, row, (r, body) => ({ row: { ...r, run: { ...r.run, said: true, app: ag.app ?? null } }, body: { ...body, result } })); }
      return;
    }
    const step = stepOf(row, { word, for: held, exit, age: now - (row.run.started ?? 0), finished: ag?.status === "done" });
    if (!step && row.why === "ask") { await this.askAgain(a, row, s, screen, now); return; }
    if (!step || (step.to === "result" && row.run.idle)) return;
    // Working for the first time: kept, so a restart still knows. Nobody's view of the task changed, so its rev doesn't.
    if (step.up) { await this.change(a, row, (r) => ({ row: { ...r, run: { ...r.run, up: true, idle: false, app: ag.app ?? null } } })); return; }
    if (step.to === "working") {
      await this.change(a, row, (r, body) => ({ row: move(r, "working", null, { now, run: { ...r.run, up: true, idle: false, app: ag.app ?? null } }), body: logged({ ...body, question: null, result: null }, "It went on", now) }));
      return;
    }
    const got = await this.whatItSaid(row, step, ag, screen);
    await this.change(a, row, (r, body) => {
      const from = r.state === "needs" ? { ...move(r, "working", null, { now }), rev: r.rev } : r;
      return { row: move(from, "needs", step.to, { now, run: { ...r.run, ...(ag ? { up: true } : {}), ...(r.run.card && step.to === "result" ? { said: true } : {}) } }), body: logged({ ...body, ...got.body }, got.log, now) };
    });
    this.log(`${row.run.id}: ${step.to}`);
  }
  // What it asks can change while it waits (its tab was used): read again now and then, and the task shows that one.
  async askAgain(a, row, s, screen, now) {
    if (screen == null) { if (s.word !== "blocked" || now - s.read < SLOW_LOOK - 100) return; s.read = now; screen = await this.screen(row); }
    const q = screen == null ? null : asks(screen), key = q && JSON.stringify(q);
    if (!q?.text || s.asks === key) return;
    await this.change(a, row, (r, body) => (body.question?.text === q.text && body.question.menu === q.menu ? null : { row: { ...r, rev: r.rev + 1 }, body: { ...body, question: { ...q, ...(body.question?.draft ? { draft: body.question.draft } : {}) } } }));
    s.asks = key;
  }
  // Older lines only where a shell is in front: a full-screen program scrolls in the person's view to show them.
  async screen(row, lines = 0) {
    const r = await this.exec("hc", ["read", row.run.terminal, "--lines", String(lines)], { timeout: 10000 }).catch(() => null);
    return r?.code === 0 ? String(r.stdout ?? "") : null;
  }
  async whatItSaid(row, step, ag, screen) {
    if (step.to === "closed") return { body: { question: null }, log: "Its tab was closed" };
    if (step.to === "ask") return { body: { question: asks(screen ?? (await this.screen(row)) ?? "") }, log: "It asks something" };
    const answer = await this.answerOf(row, ag);
    if (step.to === "result") return { body: { question: null, result: answer }, log: "It answered" };
    const why = step.exit == null ? "Its agent isn't running any more." : `It ended with exit code ${step.exit}.`;
    return { body: { question: null, result: { ...answer, text: long([why, answer.text].filter(Boolean).join("\n\n"), RESULT_MAX), outcome: "failed" } }, log: why };
  }
  // Its last message, as it wrote it: from its conversation where that can be read, else what its screen shows.
  // outcome null: it didn't say.
  async answerOf(row, ag = null) {
    let text = null;
    const app = ag?.app ?? row.run.app ?? "claude", conv = await this.conversation(row.run.terminal, app).catch(() => null);
    const kind = conv?.provider === "antigravity" ? "agy" : conv?.provider;
    if (conv && replyKinds.has(kind)) {
      const file = await this.transcript(kind, conv.id);
      // Its end only: 1 MB, then 4 when that held no words (a long run of tool calls since).
      for (const n of file ? [1 << 20, 4 << 20] : []) {
        const r = await this.exec("tail", ["-c", String(n), file], { timeout: 15000 }).catch(() => null);
        text = r?.code === 0 ? lastReply(kind, String(r.stdout ?? ""))?.text ?? null : null;
        if (text) break;
      }
    }
    if (!text) text = beforeExit((await this.screen(row, ag ? 0 : 60)) ?? "");
    const { outcome } = outcomeOf(text);
    return { text: long(outcome ? withoutOutcome(text) : text, RESULT_MAX), links: linksIn(text), outcome: outcome ?? null };
  }
  async transcript(kind, id) {
    const h = this.home();
    if (kind === "agy") { const f = `${h}/.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript.jsonl`; return (await this.has('[ -f "$1" ]', f)) ? f : null; }
    const r = await this.exec("sh", ["-c", 'ls -1t "$1"/.claude/projects/*/"$2".jsonl "$1"/.herdr/accounts/claude/*/projects/*/"$2".jsonl 2>/dev/null | head -1', "sh", h, id]).catch(() => null);
    return String(r?.stdout ?? "").trim() || null;
  }
}
// What a screen asks, as a task keeps it: { text, menu }.
const asks = (screen) => { const q = questionOf(screen, QUESTION_MAX); return { text: long(q.text, QUESTION_MAX), menu: q.menu }; };
// A message without the line that said how it went: the task's state says it.
export function withoutOutcome(text) {
  const rows = String(text).split("\n"), at = rows.findLastIndex((l) => outcomeOf(l).outcome);
  return at < 0 ? text : [...rows.slice(0, at), ...rows.slice(at + 1)].join("\n").trim();
}
