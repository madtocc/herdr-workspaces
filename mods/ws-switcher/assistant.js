// The assistant's presses, done for the screens' asks by the always-on store (always.js): who the assistant is, and what the
// person does with a task. assistfacts.js has the rules, assistfiles.js the files and their locks (these asks take their
// own, so the store takes none for them). Only the person makes one: no script can (always.js PERSON_ONLY).
//
//   assistant-make { ws, agent, dailyTurns, replies, research, perDay, morning, morningAt, rev }   the one agent that is the assistant, instead of any other
//   assistant-stop { rev }                          none is; its tasks are its report's findings again
//                                                   rev: shared workspaces.always.assistant.set; null when none was shown
//   task-start { ws, agent, task, rev }             an agent on it, as shown: the rest is in a private file named by the
//                                                   ask's id (assistfacts handPath): { workspace, project, branch (a card and a branch of its own), preset,
//                                                   mark, text, uses: { shown, without, picks } }: the connectors as the
//                                                   card showed them (usesfacts.js), and those switched for this task alone
//   task-answer { ws, agent, task, rev }            what you write to the agent that waits on it, in a private file as task-start's:
//                                                   { text }. Not delivered, it stays on the task (its question's draft and why)
//   task-stop, task-done, task-back, task-away, task-undo { ws, agent, task, rev }
//                                                   task-away answers at once, with a line of its own offered for the
//                                                   instructions; a better one is written beside it (assistlearn.js)
//   task-learn { ws, agent, task, rev }             Save the line, after task-away. In a private file: { line }, as it stands
//                                                   in its box
//   assistant-learned { ws, agent }                 a line of What it learned, in a private file: { line: its id, was, text } or
//                                                   { line, was, drop: true }
//   task-place { ws, agent, task, rev, workspace, project }
//   task-seen { ws, agent, task }                   looked at; it changes no task's rev
//   task-again { ws, agent, task }                  Start opened: whether its first message was edited or deleted since. It's
//                                                   answered at once and read beside everything else; what's found goes in the
//                                                   task's texts, and like a look it changes no task's rev
//   task-write { ws, agent, task, rev }             a reply to its message, written now also with Write replies off or the day's
//                                                   limit reached. Answered once it's begun; the reply comes on the task
//   task-reply { ws, agent, task }                  the reply in its box, saved as it's typed, in a private file: { key, text, was };
//                                                   or of two replies the later one, { take: key }, or your own, { keep: key, text }.
//                                                   Like a look it changes no task's rev
//   task-try { ws, agent, task, n, mark, checked }  item n of its card's To try list, ticked in the card's file; mark: the item's
//                                                   text as shown (presetMark). Its card says it back, so no task's rev changes
//   assistant-space { ws, agent, space }            what it's told of a workspace: its line, or its switch. In a private file as
//                                                   task-start's: { line, was } or { off, was }, was being what was shown
//   assistant-connectors { ws, agent, workspace, project, preset, tools }   Setup or a Start card opened: what this preset's agent
//                                                   has in the folder it would start in (none named: the assistant's own account).
//                                                   Answered at once, { claude, account, key }, key being the list's in
//                                                   connectors.json, and read beside everything else when it's old. tools: the
//                                                   tools of those that can only be read with, too
//   assistant-by { ws, agent }                      what it does by itself, in a private file: { replies | research | perDay | morning, was }
//   assistant-how { ws, agent }                     how you write, in a private file: { text, was }, { add: [paths] } or { drop: path }
//   assistant-uses { ws, agent }                    a connector's switch in Setup. In a private file: { use, on, was }
//
// A phone's start, answer and stop come here too, from whoever takes them (always.js fromPhone): phone is { by, last, asked, say, shut },
// asked being what the private file holds for a window's press, last until when it may begin, shut(row)
// whether a workspace of it was switched off for phones since. A start of its own is refused at the
// daily limit, and row.run.by says which press it was. What's refused has why, one word for the phone, beside its sentence.
//
// Each answers { task, rev } (the task's new one), or { ok: false, stale: true, error } when the task, or who the assistant
// is, changed since the screen drew it: of two windows pressing at once, one does it.
import { plainId, DAILY_TURNS, turnsToday, agentsPath, parseAgentsFile, serializeAgentsFile, updateAgent, statePath, stateFor, parseState, serializeState, belongsTo, pendingEvents, markDelivered, summaryFits } from "./alwaysfacts.js";
import { MAKE_TURNS, START_MAX, QUESTION_MAX, REPLY_TEXT_MAX, ANSWER_MS, canAnswer, long, assistantPath, assistantAside, emptyAssistant, tasksPath, emptyTasks, emptyBody, handPath, pressed, TASK_DOES, TASK_BACK, move, change,
  place, putRow, logged, lookLease, lookStopped, fromFindings, toFindings, finishPage, runName, isAssistant, offSpaces, leaveSpaces, LINE_MAX, PER_DAY_MAX, line, presetMark, HOW_MAX, HOW_FILES, seenRow, replyAs, morningAt } from "./assistfacts.js";

import { cleanPicks, isOn, withUse, connectorsOf, listKey } from "./usesfacts.js";
import { ASKS_NEW, WENT_ON } from "./askfacts.js";
import { toTryOf, withToTry } from "./inboxfacts.js";
import { readHowFile } from "./assisthow.js";
import { away, learn, learned } from "./assistlearn.js";
import { runAgain, readFirst } from "./assistagain.js";

export const ASSISTANT_ASKS = ["assistant-make", "assistant-stop", "task-start", "task-answer", "task-stop", "task-place", "task-done", "task-back", "task-away", "task-undo", "task-seen", "task-again", "task-write", "task-reply", "task-try", "assistant-space", "assistant-by", "assistant-how", "assistant-connectors", "assistant-uses", "task-learn", "assistant-learned"];
const STALE = { ok: false, stale: true, error: "Already done in another window" };
const CHANGED = { ...STALE, error: "Changed in another window: here it is as it is now" };
const no = (why, text) => Object.assign(new Error(text), { why });
const GONE = "That task isn't there any more", gone = () => no("gone", GONE);
// What Setup's By itself and the Make dialog can set, one at a time or together, and what each takes.
const onOff = (v) => typeof v === "boolean", BY = { replies: onOff, research: onOff, morning: onOff, perDay: (v) => Number.isInteger(v) && v >= 0 && v <= PER_DAY_MAX };

export { TASK_DOES };

export class Assistant {
  // store: the AlwaysStore (agentOf, handed, shared). files: its AssistFiles.
  // work(): what runs a task's agent (AssistWork), or null while nothing does. Called outside every lock, in this order:
  //   check(a, row, asked)  -> what the run is ({ space, tab, … }, kept in row.run), or throws in the words the page shows:
  //                         the workspace, folder, program or preset (asked.mark) isn't as Start showed it. Nothing has
  //                         changed yet, and nothing changes when it throws.
  //   launch(a, row, asked) -> { terminal, … } once its agent runs, or throws. row is `starting`, with this attempt's run
  //                         { n, id, name, … }; only the press that won gets here.
  //   answer(row, question, text) -> { state: "done" | "failed", why, question? }: typed into its waiting agent, or why not
  //   end(a, row)           ends row.run's own terminal (Stop, or a start that came too late)
  constructor(store, files, work = () => null) { Object.assign(this, { store, files, work }); }

  async act(ask, phone = null) {
    if (ask.action === "assistant-make") return this.make(ask);
    if (ask.action === "assistant-stop") return this.stop(ask);
    const a = await this.store.agentOf(String(ask.ws ?? ""), ask.agent);
    if (ask.action === "task-start") return this.start(a, ask, phone);
    if (ask.action === "task-answer") return this.answer(a, ask, phone);
    if (ask.action === "task-stop") return this.stopWork(a, ask);
    if (ask.action === "task-seen") return this.seen(a, ask);
    if (ask.action === "task-again") { this.again(a, String(ask.task ?? "")).catch((e) => console.log(`assistant: ${String(e?.message ?? e)}`)); return { task: ask.task }; }
    if (ask.action === "task-write") {
      const work = this.work();
      if (!work) throw new Error("No reply can be written from here");
      return work.replies.press(a, ask);
    }
    if (ask.action === "task-reply") return this.reply(a, ask);
    if (ask.action === "assistant-by" || ask.action === "assistant-how") return this.setting(a, ask);
    if (ask.action === "task-try") return this.tryItem(a, ask);
    if (ask.action === "assistant-space") return this.space(a, ask);
    if (ask.action === "assistant-connectors") return this.connectors(a, ask);
    if (ask.action === "assistant-uses") return this.use(a, ask);
    if (ask.action === "task-away") return away(this, a, ask);
    if (ask.action === "task-learn") return learn(this, a, ask);
    if (ask.action === "assistant-learned") return learned(this, a, ask);
    const now = Date.now(), to = ask.action === "task-place" ? await this.placeOf(ask) : null;
    const does = {
      "task-place": (file, row) => putRow(file, place(row, to, now)),
      ...TASK_DOES, ...TASK_BACK,
    }[ask.action];
    if (!does) throw new Error(`Unknown ask ${ask.action}`);
    return this.press(a, ask, (file, row) => ({ file: does(file, row, now) }));
  }

  // A task changed as the person pressed: fn(file, row) on the task they saw, else stale.
  async press(a, ask, fn) {
    const out = await this.files.editTasks(a, async (file) => {
      const { row, stale } = pressed(file, ask.task, ask.rev);
      if (stale) return row ? { stale: true } : { gone: true };
      return fn(file, row);
    });
    if (out.gone) throw gone();
    return out.stale ? { ...STALE } : { task: ask.task, rev: out.file.tasks[ask.task].rev };
  }
  async placeOf({ workspace, project = null }) {
    if (!plainId(workspace) || !(this.store.shared("workspaces.defs") ?? []).some((d) => d?.id === workspace && !d.error)) throw no("folder", "That workspace isn't there any more");
    if (offSpaces((await this.files.assistant()).file).includes(workspace)) throw no("closed", "That workspace is switched off for your assistant: switch it on in Setup, or pick another");
    return { ws: workspace, project: typeof project === "string" && project && project.length <= 600 ? project : null };
  }
  // The first look at a task: the page's own mark, so it doesn't make another window's press stale.
  async seen(a, ask) {
    await this.files.editTasks(a, async (file) => {
      const row = Object.hasOwn(file.tasks, String(ask.task)) ? file.tasks[ask.task] : null;
      const next = seenRow(row);
      return next ? { file: putRow(file, next) } : null;
    });
    return { task: ask.task };
  }

  // Its first message read again (assistagain.js), with no lock held while it's read.
  again(a, id) { return readFirst(this.files, a, id, () => this.readAgain(a, id)); }
  async readAgain(a, id) {
    const got = await runAgain((...x) => this.store.exec(...x), this.store.modsRoot(), a, id);
    this.store.runner()?.costs?.reads(a);
    return got;
  }

  // The person's own words in a reply's box, whatever state the task is in by now.
  async reply(a, ask) {
    const asked = await this.store.handed(handPath(this.store.home(), a, plainId(ask.id) ? ask.id : "none")), id = String(ask.task ?? "");
    if (typeof asked.text === "string" && asked.text.length > REPLY_TEXT_MAX) throw new Error(`A reply is ${REPLY_TEXT_MAX} characters at most: shorten it`);
    const out = await this.files.editTasks(a, async (file) => {
      const r = Object.hasOwn(file.tasks, id) ? file.tasks[id] : null, body = r ? (await this.files.bodies(a, [r]))[id] : null;
      if (!r) return { gone: true };
      if (!body?.reply) throw new Error("Its reply isn't there any more");
      const next = replyAs(body.reply, asked);
      return next ? { file: putRow(file, { ...r, body: r.body + 1 }), bodies: { [id]: { ...body, reply: next } } } : { stale: true };
    });
    if (out.gone) throw new Error(GONE);
    return out.stale ? { ...STALE, error: "It was changed in another window too" } : { task: id };
  }

  async tryItem(a, ask) {
    const { file } = await this.files.tasks(a), card = (Object.hasOwn(file.tasks, String(ask.task)) ? file.tasks[ask.task] : null)?.run?.card;
    if (!card) throw new Error(GONE);
    for (let i = 0; ; i++) {
      const old = await this.files.read(card.file), it = old == null ? null : toTryOf(old).items[ask.n];
      if (old == null) throw new Error("Its card is gone");
      if (!it || presetMark({ name: line(it.text, 300) }) !== ask.mark) throw new Error("The card's list changed: here it is as it is now");
      try { await this.files.writeTextFile(card.file, withToTry(old, ask.n, ask.checked === true), old); return { task: ask.task }; } catch (e) { if (i >= 2) throw e; }
    }
  }

  // What the assistant is told of a workspace. assistant.json counts; the tasks that lose their workspace come after it, and a
  // stop in between leaves them to the next check, while none can start there meanwhile.
  async space(a, ask) {
    const asked = await this.store.handed(handPath(this.store.home(), a, plainId(ask.id) ? ask.id : "none")), id = String(ask.space ?? "");
    if (!plainId(id) || !(this.store.shared("workspaces.defs") ?? []).some((d) => d?.id === id)) throw new Error("That workspace isn't there any more");
    const key = typeof asked.off === "boolean" ? "off" : "line";
    if (key === "line" && (typeof asked.line !== "string" || asked.line.trim().length > LINE_MAX)) throw new Error(`A line is ${LINE_MAX} characters at most`);
    return this.files.lockedAssistant(async () => {
      const { file, text } = await this.files.assistant();
      if (!isAssistant(file, a)) throw new Error("It isn't your assistant any more");
      const old = file.spaces[id] ?? { line: "", off: false };
      if (old[key] !== asked.was) return { ...CHANGED };
      const next = { ...file, rev: file.rev + 1, spaces: { ...file.spaces, [id]: { ...old, [key]: key === "off" ? asked.off : line(asked.line, LINE_MAX) } } };
      await this.files.saveAssistant(next, text);
      if (key === "off" && asked.off) await this.files.editTasks(a, async (f) => { const g = leaveSpaces(f, offSpaces(next)); return g === f ? null : { file: g }; });
      return { set: next.rev };
    });
  }

  // What it does by itself, and how the person writes. A file is looked at before it's added, with no lock held.
  async setting(a, ask) {
    const asked = await this.store.handed(handPath(this.store.home(), a, plainId(ask.id) ? ask.id : "none")), add = Array.isArray(asked.add) ? [...new Set(asked.add)] : null;
    const does = ask.action === "assistant-by" ? Object.keys(BY).find((k) => Object.hasOwn(asked, k)) : null;
    if (ask.action === "assistant-by" && !(does && BY[does](asked[does]))) throw new Error(does === "perDay" ? `Pieces of research a day are 0 to ${PER_DAY_MAX}` : "Nothing to change");
    if (typeof asked.text === "string" && asked.text.length > HOW_MAX) throw new Error(`How you write is ${HOW_MAX} characters at most: shorten it`);
    if (add?.length > HOW_FILES) throw new Error(`${HOW_FILES} files at most`);
    for (const p of add ?? []) {
      if (typeof p !== "string" || !p.startsWith("/") || p.length > 600 || /[\u0000-\u001f]/.test(p)) throw new Error("That file can't be added");
      const f = await readHowFile({ exec: (...x) => this.store.exec(...x), readTextFile: this.files.readTextFile }, p, this.store.home());
      if (f.wrong) throw new Error(`${f.name} ${f.wrong}`);
    }
    return this.files.lockedAssistant(async () => {
      const { file, text } = await this.files.assistant(), { by, how } = file;
      if (!isAssistant(file, a)) throw new Error("It isn't your assistant any more");
      let patch;
      if (ask.action === "assistant-by") { if (by[does] !== asked.was) return { ...CHANGED }; patch = { by: { ...by, [does]: asked[does] } }; }
      else if (typeof asked.text === "string") { const next = long(asked.text, HOW_MAX); if (how.text !== asked.was && how.text !== next) return { ...CHANGED }; patch = { how: { ...how, text: next } }; }
      else {
        const files = add ? [...new Set([...how.files, ...add])] : how.files.filter((p) => p !== asked.drop);
        if (files.length > HOW_FILES) throw new Error(`${HOW_FILES} files at most: take one out first`);
        patch = { how: { ...how, files } };
      }
      const next = { ...file, rev: file.rev + 1, ...patch };
      await this.files.saveAssistant(next, text);
      return { set: next.rev };
    });
  }

  // --- what its agents can use ---

  async connectors(a, ask) {
    const work = this.work();
    if (!work) throw new Error("Nothing can be read from here");
    if (!(await this.files.is(a))) throw new Error("It isn't your assistant any more");
    const preset = ask.preset ? work.presetsFor(String(ask.workspace ?? "")).find((p) => p.name === ask.preset) : null;
    if (ask.preset && !preset) throw new Error("That agent isn't there any more");
    const on = preset ? await work.engineOf(preset) : await work.ownAccount(a), claude = work.isClaude(on.program);
    const to = preset ? await this.placeOf(ask) : null, at = { account: on.account, folder: to ? work.folderOf(to.ws, to.project) : null };
    if (claude && on.account) for (const read of [work.conns.look(a, at), ...(ask.tools ? [work.conns.lookTools(a, at)] : [])]) read.catch((e) => console.log(`assistant: ${String(e?.message ?? e)}`));
    return { claude, account: claude ? on.account : null, key: claude && on.account ? listKey(at.account, at.folder) : null };
  }
  async use(a, ask) {
    const asked = await this.store.handed(handPath(this.store.home(), a, plainId(ask.id) ? ask.id : "none")), id = String(asked.use ?? ""), on = asked.on === true;
    const accounts = Object.values((await this.work()?.conns.file(a))?.accounts ?? {}), rules = accounts.flatMap((x) => connectorsOf(x.servers).filter((c) => c.id === id).flatMap((c) => c.rules));
    if (!rules.length) throw new Error("That connector isn't in its list any more");
    return this.files.lockedAssistant(async () => {
      const { file, text } = await this.files.assistant();
      if (!isAssistant(file, a)) throw new Error("It isn't your assistant any more");
      if (isOn(id, file.uses) !== asked.was) return { ...CHANGED };
      const next = { ...file, rev: file.rev + 1, uses: withUse(file.uses, id, on, [...new Set(rules)]) };
      await this.files.saveAssistant(next, text);
      return { set: next.rev };
    });
  }

  // --- an agent on a task ---

  handed(a, ask, phone) { return phone ? phone.asked : this.store.handed(handPath(this.store.home(), a, plainId(ask.id) ? ask.id : "none")); }
  // Whether the day has no turn left.
  async spent(a) {
    const text = await this.files.read(statePath(this.store.home(), a)), st = text == null ? null : parseState(text);
    return (st && belongsTo(a, st) ? turnsToday(st, Date.now()) : 0) >= turnsOf(a);
  }
  async start(a, ask, phone = null) {
    const asked = await this.handed(a, ask, phone);
    const { file } = await this.files.tasks(a), at = pressed(file, ask.task, ask.rev);
    if (at.stale) { if (!at.row) throw gone(); return { ...STALE }; }
    if (!["suggested", "needs"].includes(at.row.state)) throw no("state", "An agent is on it already");
    if (phone && (await this.spent(a))) throw no("limit", "Today's limit is used up");
    const to = await this.placeOf(asked), text = typeof asked.text === "string" ? asked.text.trim() : "";
    if (!text) throw no("text", "Say what the agent should do");
    if (text.length > START_MAX) throw no("long", `What the agent is told is over ${START_MAX} characters: shorten it`);
    const work = this.work();
    if (!work) throw new Error("No agent can be started from here");
    const plan = { ...asked, ...to, text, ...(phone && { onStep: (step) => phone.say({ step }) }) }, about = await work.check(a, at.row, plan);
    const n = (at.row.run?.n ?? 0) + 1, now = Date.now();
    let row = null;
    const out = await this.press(a, ask, async (f, r) => {
      // Asked too long ago: the phone was told by now that nothing starts.
      if (phone && !(Date.now() <= phone.last)) throw no("silent", "It was asked too long ago");
      if (phone && (await phone.shut(r))) throw no("not_there", "It's switched off for phones");
      row = move(r, "starting", null, { now, ...to, maybe: [], body: r.body + 1, run: { terminal: null, space: null, tab: null, card: null, ...about, n, id: `${r.id}#${n}`, name: runName(r.id, n), started: now, ws: to.ws, branch: asked.branch === true, ...(phone && { by: phone.by }) } });
      const body = (await this.files.bodies(a, [r]))[r.id] ?? emptyBody();
      // The new attempt's: an answer or a question of the one before isn't this one's.
      return { file: putRow(f, row), bodies: { [r.id]: logged({ ...body, start: text, uses: cleanPicks(asked.uses?.picks), result: null, question: null }, n > 1 ? `Started again (${n})` : "Started", now) } };
    });
    if (out.stale) return out;
    phone?.say({ step: "begins" });
    let ran;
    try { ran = await work.launch(a, row, plan); }
    catch (e) { return this.notStarted(a, row, String(e?.message ?? e)); }
    return this.started(a, row, ran, work);
  }
  // What the person wrote to its agent. The press is noted first, so of two windows one sends; then it's typed in, with no lock
  // held (that can wait a minute for a draft in its tab); then the task goes on, or says why it couldn't be delivered.
  async answer(a, ask, phone = null) {
    const asked = await this.handed(a, ask, phone), text = typeof asked.text === "string" ? asked.text.trim() : "";
    if (!text) throw no("text", "Write an answer first");
    if (text.length > REPLY_TEXT_MAX) throw no("long", `An answer is ${REPLY_TEXT_MAX} characters at most: shorten it`);
    const work = this.work();
    if (!work) throw new Error("No agent can be answered from here");
    const bodyOf = async (r) => (await this.files.bodies(a, [r]))[r.id] ?? emptyBody(), now = Date.now();
    let row = null, question = null;
    const out = await this.press(a, ask, async (file, r) => {
      const body = await bodyOf(r);
      if (!canAnswer(r, body)) throw no("state", "It isn't waiting for an answer any more");
      if (now - (r.run.answering ?? 0) < ANSWER_MS) throw no("sending", "An answer is on its way to it");
      question = body.question;
      row = { ...r, rev: r.rev + 1, run: { ...r.run, answering: now } };
      return { file: putRow(file, row) };
    });
    if (out.stale) {
      // Not always another window: its agent may have asked something else, or gone on, just before the press.
      const r = (await this.files.tasks(a)).file?.tasks[ask.task], body = r ? await bodyOf(r) : null, seen = typeof asked.question === "string" ? asked.question : null;
      if (r?.state === "needs" && r.why === "ask" && !r.run?.answering && seen !== null && body.question?.text !== seen) return { ...out, error: ASKS_NEW, why: "asks" };
      if (r?.state === "working" && !/^You answered/.test(body.log.at(-1)?.what ?? "")) return { ...out, error: WENT_ON, why: "on" };
      return out;
    }
    const sent = await work.answer(row, question, text).catch((e) => ({ state: "failed", why: String(e?.message ?? e) })), ok = sent.state === "done";
    const end = await this.files.editTasks(a, async (file) => {
      const r = Object.hasOwn(file.tasks, row.id) ? file.tasks[row.id] : null;
      if (!r?.run || r.run.n !== row.run.n) return null;
      const body = await bodyOf(r), waits = r.state === "needs", run = { ...r.run, answering: null, ...(ok ? { answered: Date.now(), idle: false } : {}) };
      const next = ok && waits && ["ask", "result"].includes(r.why) ? move(r, "working", null, { run }) : { ...r, rev: r.rev + 1, run };
      const told = ok ? logged({ ...body, ...(next.state === "working" ? { question: null, result: null } : {}) }, `You answered: ${text}`, Date.now())
        : waits ? { ...body, question: { text: "", menu: false, ...body.question, ...sent.question, draft: text, why: line(sent.why, 300) } } : body;
      return { file: putRow(file, { ...next, body: r.body + 1 }), bodies: { [r.id]: told } };
    });
    if (!ok) throw no(sent.word ?? "failed", sent.why);
    return { task: row.id, rev: end.file?.tasks[row.id]?.rev ?? row.rev };
  }
  // It runs. When this took so long that the start was called failed meanwhile, the same attempt is working after all; when
  // the task went on without it, that agent is ended.
  async started(a, row, ran, work) {
    let mine = false;
    const out = await this.files.editTasks(a, async (file) => {
      const r = file.tasks[row.id], same = r?.run?.n === row.run.n;
      mine = same && (["starting", "working"].includes(r.state) || (r.state === "needs" && r.why === "failed"));
      if (!mine) return null;
      const run = { ...r.run, ...(ran ?? {}), n: row.run.n };
      return { file: putRow(file, r.state === "working" ? change(r, { run }) : move(r, "working", null, { run })) };
    });
    if (!mine) { await work.end(a, { ...row, run: { ...row.run, ...(ran ?? {}) } }); return { ...STALE }; }
    return { task: row.id, rev: out.file.tasks[row.id].rev };
  }
  async notStarted(a, row, why) {
    await this.files.editTasks(a, async (file) => {
      const r = file.tasks[row.id];
      if (r?.state !== "starting" || r.run?.n !== row.run.n) return null;
      const next = { ...move(r, "needs", "failed"), body: r.body + 1 }, body = (await this.files.bodies(a, [r]))[r.id] ?? emptyBody();
      return { file: putRow(file, next), bodies: { [r.id]: logged({ ...body, question: null, result: { text: long(why, QUESTION_MAX), links: [], outcome: "failed" } }, "It didn't start", Date.now()) } };
    });
    throw new Error(why);
  }
  // Stopped: said first, so whoever follows it doesn't call it closed, then ended. When it can't be ended it's working still.
  async stopWork(a, ask) {
    let was = null, began = null;
    const out = await this.press(a, ask, async (file, row) => {
      if (row.state === "looking") {
        const { [lookLease(row.id)]: lease, ...runs } = file.runs, body = (await this.files.bodies(a, [row]))[row.id] ?? emptyBody();
        was = row; began = lease?.at ?? null;
        return { file: { ...putRow(file, { ...lookStopped(row), body: row.body + 1 }), runs }, bodies: { [row.id]: logged(body, "You stopped looking it up", Date.now()) } };
      }
      if (row.state !== "working") throw no("state", row.state === "starting" ? "It's starting: stop it in a moment" : "Nothing is working on it");
      was = row;
      const next = { ...move(row, "needs", "stopped"), body: row.body + 1 }, body = (await this.files.bodies(a, [row]))[row.id] ?? emptyBody();
      return { file: putRow(file, next), bodies: { [row.id]: logged(body, "You stopped it", Date.now()) } };
    });
    if (out.stale) return out;
    try {
      const work = this.work();
      if (!work) throw new Error("No agent can be stopped from here");
      if (was.state === "looking") { if (began) await work.looks.end(a, was.id, began); } else await work.end(a, was);
    } catch (e) {
      if (was.state === "working") await this.files.editTasks(a, async (file) => {
        const r = file.tasks[was.id];
        return r?.state === "needs" && r.why === "stopped" && r.run?.n === was.run?.n ? { file: putRow(file, move(r, "working")) } : null;
      });
      throw e;
    }
    return out;
  }

  // --- who the assistant is ---

  // An agent as its workspace's file has it now, or null.
  async find(ws, id, gen = null) {
    const f = parseAgentsFile(await this.files.read(agentsPath(this.store.home(), ws)));
    if (f.corrupt) throw new Error(`${ws}'s agents file is damaged (${f.corrupt}); it was left as it is`);
    return f.agents.find((x) => x.id === id && (gen == null || x.gen === gen)) ?? null;
  }
  // Under the assistant's lock and those of both agents' workspaces: fn({ file, text, old }), old being the assistant there
  // is now (null when it was removed). What an earlier stop left to do is done first.
  async changing(ask, ws, fn) {
    return this.files.lockedAssistant(async () => {
      const seen = await this.files.assistant();
      return this.files.locked([ws, seen.file.ws, ...seen.file.todo.map((t) => t.ws)].filter(Boolean), async () => {
        const { file, text } = await this.settle(seen);
        // Kept in a workspace whose folder is gone, nobody sees it, and it holds nobody up.
        const defs = this.store.shared("workspaces.defs") ?? [], gone = defs.length > 0 && !defs.some((d) => d?.id === file.ws);
        const old = file.agent && !gone ? await this.find(file.ws, file.agent, file.gen) : null;
        if (ask.rev == null ? old : ask.rev !== file.rev) return { ...STALE };
        return fn({ file, text, old });
      });
    });
  }
  async make(ask) {
    const ws = String(ask.ws ?? ""), turns = ask.dailyTurns == null ? MAKE_TURNS : Number(ask.dailyTurns);
    if (!plainId(ws)) throw new Error("No such workspace");
    if (!Number.isInteger(turns) || turns < 0 || turns > 500) throw new Error("A daily limit is 0 to 500 turns");
    if (ask.perDay != null && !BY.perDay(ask.perDay)) throw new Error(`Pieces of research a day are 0 to ${PER_DAY_MAX}`);
    return this.changing(ask, ws, async ({ file, text, old }) => {
      const a = await this.find(ws, ask.agent);
      if (!a) throw new Error("That agent isn't there any more");
      // Its morning message's time, when the person set another than it would come at anyway.
      const morning = ask.morningAt && ask.morningAt !== morningAt(a) ? ask.morningAt : null;
      if (morning && !(a.watches ?? []).some((w) => summaryFits(w.hours, morning))) throw new Error("The morning message is a time in its hours, such as 09:00");
      if (old && old.ws === a.ws && old.id === a.id) return { ...STALE };
      // Whatever can refuse comes before the first write.
      const back = old ? await this.asFindings(old) : null;
      await this.takeOver(a);
      if (back) await back();
      let before = text;
      if (file.corrupt && text != null) { await this.aside(assistantPath(this.store.home())); before = null; }
      const next = { ...(file.corrupt ? emptyAssistant() : file), rev: (file.rev || 0) + 1, ws: a.ws, agent: a.id, gen: a.gen, since: Date.now(), was: { dailyTurns: turnsOf(a), ...(morning ? { morning: a.summaries?.morning ?? null } : {}) },
        by: { ...file.by, ...Object.fromEntries(Object.keys(BY).filter((k) => BY[k](ask[k])).map((k) => [k, ask[k]])) },
        todo: [...this.putBack(file, old), { ws: a.ws, agent: a.id, gen: a.gen, dailyTurns: turns, ...(morning ? { morning } : {}) }] };
      await this.files.saveAssistant(next, before);
      await this.settle(await this.files.assistant());
      return { agent: a.id, set: next.rev };
    });
  }
  async stop(ask) {
    return this.changing(ask, null, async ({ file, text, old }) => {
      if (file.corrupt) throw new Error("The assistant's file is damaged: make an agent your assistant to set it aside");
      if (!file.agent) return { ...STALE };
      if (old) await (await this.asFindings(old))();
      const next = this.nobody(file, this.putBack(file, old));
      await this.files.saveAssistant(next, text);
      await this.settle(await this.files.assistant());
      return { agent: old?.id ?? null, set: next.rev };
    });
  }
  nobody(file, todo = file.todo) { return { ...file, rev: file.rev + 1, ws: null, agent: null, gen: null, since: null, was: null, todo }; }
  // Its agent is about to be removed (the store's Remove, which holds both locks): nobody is the assistant from here on, before
  // the agent goes. Another agent, or an earlier one of that name, changes nothing. The person's settings stay for the next one.
  async leaving(a) {
    const { file, text } = await this.files.assistant();
    if (isAssistant(file, a)) await this.files.saveAssistant(this.nobody(file), text);
  }
  // Its workspace was deleted: the same, with its lock. Its files stay, and its daily limit is
  // the one it had before once somebody reads them (settle).
  leave(ws) {
    return this.files.lockedAssistant(async () => {
      const { file, text } = await this.files.assistant();
      if (file.corrupt || !file.agent || file.ws !== ws) return;
      await this.files.saveAssistant(this.nobody(file, [...file.todo, ...this.putBack(file, { ws, id: file.agent, gen: file.gen })].slice(-4)), text);
    });
  }
  putBack(file, old) { return old && Number.isInteger(file.was?.dailyTurns) ? [{ ws: old.ws, agent: old.id, gen: old.gen, dailyTurns: file.was.dailyTurns, ...(file.was.morning !== undefined ? { morning: file.was.morning } : {}) }] : []; }

  // Its open findings as tasks. Nobody sees them before assistant.json names it, and doing it again changes nothing.
  async takeOver(a) {
    const sp = statePath(this.store.home(), a), st = parseState((await this.files.read(sp)) ?? "");
    if (st.corrupt) throw new Error(`${a.name}'s saved report is damaged (${st.corrupt}): nothing was changed`);
    let { file, text } = await this.files.tasks(a);
    if (file.corrupt) { await this.aside(tasksPath(this.store.home(), a)); file = emptyTasks(a.gen); text = null; }
    const own = belongsTo(a, st) ? st : stateFor(a), r = fromFindings({ ...file, batch: {} }, own, { sources: a.sources ?? [], agent: a, have: await this.files.bodies(a, Object.values(file.tasks)) });
    await this.files.saveTasks(a, text, r.file, r.bodies);
  }
  // The assistant's tasks as its report's findings, with the position of a page saved in part: the write, to do later.
  async asFindings(a) {
    const path = statePath(this.store.home(), a), text = await this.files.read(path), st0 = text == null ? stateFor(a) : parseState(text);
    if (st0.corrupt || !belongsTo(a, st0)) throw new Error(`${a.name}'s saved report is damaged: its tasks can't go back to it, so nothing was changed`);
    const { file } = await this.files.tasks(a);
    // Damaged tasks have nothing to give back: the file stays where it is.
    if (file.corrupt) return async () => {};
    const st = (a.sources ?? []).reduce((s, src) => finishPage(s, file, src), st0);
    const next = toFindings(file, st, { bodies: await this.files.bodies(a, Object.values(file.tasks)) });
    // What was only a task is on its page already: no notice tells it again.
    const known = markDelivered(next, pendingEvents(a, next).filter((e) => e.kind === "finding" && !st0.findings?.[e.id]).map((e) => e.key));
    return () => this.files.writeTextFile(path, serializeState(known), text);
  }
  async aside(path) {
    const r = await this.files.exec("mv", ["-n", path, assistantAside(path)]).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw new Error("Couldn't keep the damaged file aside; nothing was changed");
  }
  // The daily limits (and morning messages' times) assistant.json still has to put into agents.json. Under the locks. An agent that's gone is left out; one whose
  // file is damaged keeps its line for later.
  async settle({ file, text }) {
    if (file.corrupt || !file.todo.length) return { file, text };
    const left = [];
    for (const t of file.todo) {
      const path = agentsPath(this.store.home(), t.ws), was = await this.files.read(path), f = parseAgentsFile(was);
      if (f.corrupt) { left.push(t); continue; }
      if (!f.agents.some((x) => x.id === t.agent && x.gen === t.gen && (x.dailyTurns !== t.dailyTurns || (t.morning !== undefined && (x.summaries?.morning ?? null) !== t.morning)))) continue;
      await this.files.writeTextFile(path, serializeAgentsFile(updateAgent(f, t.agent, (x) => ({ ...x, dailyTurns: t.dailyTurns, ...(t.morning !== undefined ? { summaries: { morning: t.morning, evening: x.summaries?.evening ?? null } } : {}) }))), was);
    }
    if (left.length === file.todo.length) return { file, text };
    await this.files.saveAssistant({ ...file, todo: left }, text);
    return this.files.assistant();
  }
  // What a stop of Herdr left undone (the store's load finds it): the same, with its locks.
  finish() {
    return this.files.lockedAssistant(async () => {
      const seen = await this.files.assistant();
      if (seen.file.todo.length) await this.files.locked(seen.file.todo.map((t) => t.ws), () => this.settle(seen));
    });
  }
}
const turnsOf = (a) => (Number.isInteger(a.dailyTurns) ? a.dailyTurns : DAILY_TURNS);
