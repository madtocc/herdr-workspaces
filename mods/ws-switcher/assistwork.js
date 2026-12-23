// The agents of the assistant's tasks: started, found again after a stop, followed, and their answers brought back.
// assistant.js has the presses and asks this for check, launch and end; assistfacts.js has the states. Used by the switcher
// (a press starts its agent in the window that won it; the window follows while it owns the checks) and by the background
// runner (runner/main.js), which follows while it's on.
//
// An agent runs in a terminal of its own, named after the attempt ("as-<task>-<n>": herdr-core refuses a second live one of
// a name) and labelled with the task (ws.task) and its tab. The tab is in the task before the terminal is made, so whoever
// follows finds it after a stop. An address can be another terminal's after a restart: nothing is read or ended at one
// whose tab isn't the task's.
import { terminalOf } from "./runfacts.js";
import { outcomeOf } from "./notif.js";
import { presetLaunch, withTask } from "./defs.js";
import { presetEngine } from "./alwaysrun.js";
import { agentArgv, exitOf, beforeExit } from "./agentargv.js";
import { lastReply, replyKinds } from "./replyfacts.js";
import { START_WAIT_MS, RESULT_MAX, QUESTION_MAX, CLOSING, long, move, putRow, logged, emptyBody, linksIn, presetMark, deniedConnectors, denyArgs, taskLabel } from "./assistfacts.js";

export const LOOK_MS = 2000;
const HELD = 1500;           // a state counts once two looks in a row saw it
const GONE = 5000;           // a terminal not listed this long is gone (one just made takes a moment)
const NEVER = 20000;         // an agent that is idle and was never seen working has ended its turn after this
const QUIET = 60000;         // an agent that says nothing this long asks something first, or has left its shell
const SLOW_LOOK = 10000;     // how often the screen of one that says nothing is read after that

const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const said = (r, what) => String(r?.stderr ?? "").trim() || String(r?.stdout ?? "").trim() || what;
const base = (p) => String(p).split("/").pop();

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
  // app): Runner's. spaceFor(ws, folder): the space a start goes to (windows only). shell(): the person's. platform(): "macos", "linux" or "windows".
  constructor(h) { Object.assign(this, { log() {}, spaceFor: () => null, clock: Date.now, ...h }); this.seen = new Map(); this.last = 0; this.busy = false; this.parsed = null; }

  // --- a start (assistant.js has the order) ---

  folderOf(ws, project) {
    const d = (this.defs() ?? []).find((x) => x?.id === ws && !x.error);
    if (!d) throw new Error("That workspace isn't there any more");
    const folder = project ? (String(project).startsWith("/") ? project : (d.folders ?? []).find((f) => base(f) === project)) : d.root || d.folders?.[0];
    if (!folder) throw new Error(project ? `${d.name ?? ws} has no project ${project} any more` : `${d.name ?? ws} has no folder to start in: pick a project`);
    return folder;
  }
  presetOf(asked) {
    const p = this.presetsFor(asked.ws).find((x) => x.name === asked.preset);
    if (!p) throw new Error(`The agent ${asked.preset || "you picked"} isn't there any more: pick another`);
    if (presetMark(p) !== asked.mark) throw new Error("The agent's setup changed. Look again.");
    return p;
  }
  async has(test, ...args) { return (await this.exec("sh", ["-c", test, "sh", ...args]).catch(() => ({ code: 1 }))).code === 0; }
  async check(a, row, asked) {
    if (asked.branch) throw new Error("A branch of its own isn't there yet: start it in the project's folder");
    const folder = this.folderOf(asked.ws, asked.project), preset = this.presetOf(asked);
    // Its real path too: a space's folder is what its shell says, with links followed.
    const at = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P', "sh", folder]).catch(() => ({ code: 1 }));
    if (at.code !== 0) throw new Error(`The folder ${folder} isn't there any more`);
    const { argv } = presetLaunch(preset, asked.text), i = argv[0] === "env" ? 1 : 0;
    const words = [...new Set([argv.slice(i).find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)), argv[programAt(argv)]])];
    for (const w of words) if (!w || !(await this.has('command -v -- "$1" >/dev/null 2>&1', w) || (await this.inShell(w)))) throw new Error(`${w || "Its program"} isn't installed on this computer`);
    const before = this.agentAt(row);
    if (before && ["working", "blocked"].includes(before.status) && row.why !== "ask") throw new Error("Its earlier agent is still at work in its tab");
    return { space: (this.spaceFor(asked.ws, folder) ?? this.spaceFor(asked.ws, String(at.stdout).trim()))?.id ?? `sp${hex(32)}`, tab: `tb${hex(32)}`, up: false };
  }
  // The person's own shell may know programs that Herdr's environment doesn't, and that's where the agent starts.
  async inShell(w) {
    const sh = this.shell(), fish = base(sh ?? "") === "fish";
    if (!sh) return false;
    return (await this.exec(sh, ["-lic", fish ? "command -v $argv[1] >/dev/null 2>&1" : 'command -v -- "$1" >/dev/null 2>&1', ...(fish ? [] : ["sh"]), w], { timeout: 15000 }).catch(() => ({ code: 1 }))).code === 0;
  }
  // The Claude account a preset's agent runs on; null when it can't be told (then every source's connector is denied).
  async engineOf(preset) {
    const e = presetEngine(preset);
    if (e.program !== "claude") return { program: e.program, account: null };
    if (/(^|\s)CLAUDE_CONFIG_DIR=/.test(preset.command ?? "")) return { program: "claude", account: null };
    const look = await this.accountLook("claude", e.account || e.launcherAccount || "").catch(() => null);
    return { program: "claude", account: look?.go ? look.id || look.account || "main" : null };
  }
  // Exactly what runs: the preset's command, without the connectors its sources read through, told the text Start showed
  // and Herdr's closing line. Nothing of the assistant's own (a source, an account, a setting, another message) is in it.
  async argvOf(a, asked) {
    const preset = this.presetOf(asked), { file } = await this.files.assistant();
    const deny = denyArgs(deniedConnectors(await this.engineOf(preset), a.sources ?? [], {}, file.uses));
    const l = presetLaunch(preset, `${asked.text}\n\n${CLOSING}`), at = programAt(l.argv) + 1;
    const { argv, task } = withTask([...l.argv.slice(0, at), ...deny, ...l.argv.slice(at)], l.task);
    return agentArgv([...argv, ...(task?.trim() ? [task.trim()] : [])], { shell: this.shell(), login: this.platform() === "macos", exit: true });
  }
  async launch(a, row, asked) {
    const folder = this.folderOf(asked.ws, asked.project), argv = await this.argvOf(a, asked), { space, tab, name, n } = row.run;
    if (n > 1) await this.endOthers(a, row);
    const r = await this.exec("hc", ["run", "--json", "--bg", "--keep", "--no-parent", "--cwd", folder, "--name", name,
      "--label", `herdr.space=${space}`, "--label", `herdr.tab=${tab}`, "--label", "herdr.seen=0", "--label", `ws.task=${taskLabel(a, row.id)}`, "--", ...argv], { timeout: 60000 });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* said below */ }
    const terminal = out?.address ?? out?.terminal?.address ?? out?.terminal ?? null;
    if (r.code === 0 && typeof terminal === "string") { this.log(`started ${row.run.id} at ${terminal}`); return { terminal }; }
    // Its name is taken: this attempt runs already.
    if ((out?.error?.code ?? out?.code) === "name_taken" || /name_taken/.test(`${r.stdout}${r.stderr}`)) { const t = await this.find(a, row); if (t) return { terminal: t }; }
    throw new Error(out?.error?.message || said(r, "herdr-core didn't start it"));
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
  async end(a, row) { if (row.run?.tab) await this.kill(await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`])); }
  // The agents of the attempts before this one: a task has one at a time.
  async endOthers(a, row) {
    const own = new Set((await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`])).map((t) => t.address));
    await this.kill((await this.listed(a, row.id)).filter((t) => !own.has(t.address)));
  }

  // --- following ---

  agentAt(row) { return row.run?.terminal ? (this.agents() ?? []).find((x) => x.address === row.run.terminal && (!x.tab || x.tab === row.run.tab || String(x.tab).endsWith(`/${row.run.tab}`))) ?? null : null; }
  tick(cx) {
    const now = this.clock();
    if (this.busy || now - this.last < LOOK_MS) return;
    this.last = now;
    this.busy = true;
    cx.spawn(async () => { try { await this.look(); } catch (e) { this.log(`the assistant's agents: ${String(e?.message ?? e)}`); } finally { this.busy = false; } });
  }
  async look() {
    const { file: who } = await this.files.assistant();
    if (who.corrupt || !who.agent) return;
    const a = { ws: who.ws, id: who.agent, gen: who.gen };
    const { file } = await this.files.tasks(a);
    if (file.corrupt) return;
    const rows = Object.values(file.tasks).filter((r) => r.run?.tab && (r.state === "starting" || (r.run.terminal && (r.state === "working" || (r.state === "needs" && ["ask", "result"].includes(r.why))))));
    for (const k of this.seen.keys()) if (!rows.some((r) => r.run.id === k)) this.seen.delete(k);
    for (const row of rows) {
      try { if (row.state === "starting") await this.recover(a, row); else await this.follow(a, row); }
      catch (e) { this.log(`${row.run.id}: ${String(e?.message ?? e)}`); }
    }
  }
  // The task changed by whoever follows it, unless it changed since it was looked at (the next look sees it as it is).
  change(a, row, fn) {
    return this.files.editTasks(a, async (file) => {
      const r = file.tasks[row.id];
      if (!r || r.rev !== row.rev || r.run?.n !== row.run.n) return null;
      const old = (await this.files.bodies(a, [r]))[r.id] ?? emptyBody(), { row: next, body } = fn(r, old);
      return body ? { file: putRow(file, { ...next, body: r.body + 1 }), bodies: { [r.id]: body } } : { file: putRow(file, next) };
    });
  }
  // Started over a minute ago and not said to be running: found by its labels, it goes on; else it didn't start. It is never
  // started here.
  async recover(a, row) {
    const now = this.clock();
    if (now - (row.run.started ?? 0) < START_WAIT_MS) return;
    const terminal = await this.find(a, row);
    await this.change(a, row, (r, body) => (terminal
      ? { row: move(r, "working", null, { now, run: { ...r.run, terminal } }) }
      : { row: move(r, "needs", "failed", { now }), body: logged({ ...body, result: { text: "It didn't start", links: [], outcome: "failed" } }, "It didn't start", now) }));
  }
  async follow(a, row) {
    const terms = this.terminals() ?? [], now = this.clock();
    // No list from Herdr: herdr-core says whether that's because the last terminal was closed (it throws when it can't tell).
    if (!terms.length && (await this.listed(a, row.id, [`herdr.tab=${row.run.tab}`])).some((t) => t.state === "live")) return;
    const live = terminalOf({ terminal: row.run.terminal, tab: row.run.tab }, terms)?.state === "live", ag = live ? this.agentAt(row) : null;
    const word = !live ? "gone" : !ag ? "quiet" : ag.status === "working" ? "working" : ag.status === "blocked" ? "blocked" : "ended";
    const was = this.seen.get(row.run.id), s = was?.word === word ? was : { word, since: now, read: 0 };
    this.seen.set(row.run.id, s);
    const held = now - s.since, open = row.state === "working" || row.why === "ask";
    let screen = null, exit = null;
    if (word === "quiet" && open && now - s.read >= (held > QUIET ? SLOW_LOOK : LOOK_MS) - 100) { s.read = now; screen = await this.screen(row); exit = exitOf(screen); }
    const step = stepOf(row, { word, for: held, exit, age: now - (row.run.started ?? 0), finished: ag?.status === "done" });
    if (!step) return;
    // Working for the first time: kept, so a restart still knows. Nobody's view of the task changed, so its rev doesn't.
    if (step.up) { await this.change(a, row, (r) => ({ row: { ...r, run: { ...r.run, up: true, app: ag.app ?? null } } })); return; }
    if (step.to === "working") {
      await this.change(a, row, (r, body) => ({ row: move(r, "working", null, { now, run: { ...r.run, up: true, app: ag.app ?? null } }), body: logged({ ...body, question: null, result: null }, "It went on", now) }));
      return;
    }
    const got = await this.whatItSaid(row, step, ag, screen);
    await this.change(a, row, (r, body) => {
      const from = r.state === "needs" ? { ...move(r, "working", null, { now }), rev: r.rev } : r;
      return { row: move(from, "needs", step.to, { now, run: { ...r.run, ...(ag ? { up: true } : {}) } }), body: logged({ ...body, ...got.body }, got.log, now) };
    });
    this.log(`${row.run.id}: ${step.to}`);
  }
  // Older lines only where a shell is in front: a full-screen program scrolls in the person's view to show them.
  async screen(row, lines = 0) {
    const r = await this.exec("hc", ["read", row.run.terminal, "--lines", String(lines)], { timeout: 10000 }).catch(() => null);
    return r?.code === 0 ? String(r.stdout ?? "") : null;
  }
  async whatItSaid(row, step, ag, screen) {
    if (step.to === "closed") return { body: { question: null }, log: "Its tab was closed" };
    if (step.to === "ask") return { body: { question: questionOf(screen ?? (await this.screen(row)) ?? "") }, log: "It asks something" };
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
// The end of a waiting agent's screen, without frames and empty rows.
export function questionOf(screen) {
  const rows = String(screen).replace(/\r/g, "").split("\n").map((l) => l.replace(/[\u2500-\u257f\u2580-\u259f]+/g, " ").trimEnd()).filter((l) => l.trim());
  let out = "";
  for (const l of rows.reverse()) { if (out.length + l.length >= QUESTION_MAX - 1) break; out = out ? `${l}\n${out}` : l; }
  return long(out, QUESTION_MAX);
}
// A message without the line that said how it went: the task's state says it.
export function withoutOutcome(text) {
  const rows = String(text).split("\n"), at = rows.findLastIndex((l) => outcomeOf(l).outcome);
  return at < 0 ? text : [...rows.slice(0, at), ...rows.slice(at + 1)].join("\n").trim();
}
