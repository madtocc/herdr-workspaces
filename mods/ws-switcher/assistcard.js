// The assistant's code tasks as cards: a card on the workspace's board, started as the board starts one (startcard.js, the
// board's own file), and the task that follows it. assistwork.js has the agents and asks this for what's about a card.
//
// A start's steps are noted in the task (run.card, run.step, run.beat) before each is done, so a stop of Herdr leaves something
// whoever follows can finish or take back: one card an attempt, found by its `assistant:` line when the note is missing.
//   run.card: { ws, id, file, col, pr, branch, worktree, try: [unchecked, all], mark, kept }. mark: what this wrote last, so a card
//             the person changed is never thrown away. kept: it was there before this attempt.
import { boardOf, split, field, folderPath } from "./boardplan.js";
import { cardStarter } from "./startcard.js";
import { holdBy, engineBy } from "./cardhold.js";
import { withFields, nextId, wsDir, tilde } from "./automations.js";
import { loadScripts, isSetUp } from "./treescripts.js";
import { toTryOf } from "./inboxfacts.js";
import { DRAFT, cardOf, presetMark, line, onlySeen } from "./assistfacts.js";

const BEAT_S = 20;            // a start under way says so this often; one silent for START_WAIT_MS has stopped
const TRY_SHOWN = 20;
const markOf = (text) => presetMark({ name: text });
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// As the board moves a card to the Trash (ws-board's TRASH): $1 the file, $2 where it goes when there's no Trash command.
const TRASH = `
if command -v trash >/dev/null 2>&1; then trash "$1" && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/$(date +%Y%m%d-%H%M%S)-$$-\${1##*/}"`;

// A card's file as the task shows it: its column (the first when its status is none of the board's), and what else it says.
export function readCard(text, board) {
  const { head } = split(text), status = String(field(head, "status") ?? "").toLowerCase(), t = toTryOf(text);
  return { id: field(head, "id"), col: board.columns.includes(status) ? status : board.columns[0], pr: field(head, "pr") || null, branch: field(head, "branch") || null, worktree: field(head, "worktree") || null,
    terminal: field(head, "terminal") || null, tab: field(head, "tab") || null, try: [t.unchecked, t.total], items: t.items.slice(0, TRY_SHOWN).map((x) => ({ text: line(x.text, 300), checked: x.checked })) };
}
// What a card's column means for its task: "review" (it waits for you), "done", or "work" (it's before that).
export function columnSays(col, board) {
  if (col === board.finish) return "review";
  if (col === board.columns.at(-1)) return "done";
  return board.columns.indexOf(col) > board.columns.indexOf(board.finish) ? "review" : "work";
}

export class CardWork {
  // work: the AssistWork. Of its host: appHome, boardOn() (Settings > Features).
  constructor(work) {
    this.w = work;
    const { home, exec, presetsFor } = work;
    this.io = { home, exec, readTextFile: (p) => work.files.readTextFile(p), writeTextFile: (...x) => work.files.writeTextFile(...x) };
    this.starter = cardStarter({ ...this.io, presetsFor, appHome: () => work.appHome?.() ?? "", isThere: (p) => work.has('[ -e "$1" ]', p), platform: () => work.platform(),
      launcher: () => work.launcher(), knownAgents: async () => [], specInfo: async () => null,
      // The card's lock, which the board and phones take too, and whether another agent is on it.
      hold: holdBy({ exec, file: () => `${work.appHome?.() ?? ""}/mods/ws-switcher/bin/herdr-ws-once`, none: () => work.platform() === "windows" }, "assistant"), ...engineBy(exec) });
    this.gone = new Map(); // attempt -> since when its card is missing
  }
  def(ws) { return (this.w.defs() ?? []).find((d) => d?.id === ws && !d.error) ?? null; }
  board(ws) { return boardOf(this.def(ws) ?? { id: ws }); }

  // Everything that can be wrong before the card, in the words the page shows. Answers the card to go on with ("Start again" on a
  // task whose card is still there), or null for a new one.
  async check(a, row, asked, folder) {
    const def = this.def(asked.ws), name = folder.split("/").pop();
    if (this.w.boardOn?.() === false) throw new Error(`There's no board in ${def.name ?? def.id}: start it in the project's folder`);
    const git = (...args) => this.w.exec("git", ["-C", folder, ...args], { timeout: 20000 }).catch(() => ({ code: 1, stdout: "" }));
    const at = await git("rev-parse", "--path-format=absolute", "--git-common-dir");
    if (at.code !== 0) throw new Error(`${name} isn't in git, so it can't have a branch: start it in the project's folder`);
    if ((await git("rev-parse", "--verify", "--quiet", "HEAD^{commit}")).code !== 0) throw new Error(`${name} has no commit yet, so it can't have a branch: start it in the project's folder`);
    const repo = this.starter.repoOf(String(at.stdout)), setup = (await loadScripts(this.io, def.id)).scriptOf(repo.name, "setup");
    const was = row.run?.card, text = was?.ws === def.id ? await this.w.files.read(was.file) : null;
    const card = text == null ? null : { ...readCard(text, this.board(def.id)), folder: field(split(text).head, "folder") || "" };
    const goOn = card && card.col !== this.board(def.id).columns.at(-1) && folderPath(def, card.folder, this.w.home()) === folder;
    // Not when this card's worktree had it already: it runs once in each.
    if (setup.line && !setup.allowed && !(goOn && card.worktree && await isSetUp(this.io, card.worktree.replace(/^~(?=\/)/, this.w.home())))) throw new Error(`The setup script for ${repo.name} was changed outside the Worktrees screen. Allow it there first.`);
    // The agent the task had when Start was pressed: one that's on the card since then is somebody else's.
    asked.had = { terminal: row.run?.terminal ?? null, tab: row.run?.tab ?? null };
    return goOn ? { ...was, kept: true } : null;
  }

  // A note in the task about a start under way: nobody's view of the task changes, so its rev doesn't.
  note(a, row, patch) {
    return this.w.files.editTasks(a, async (file) => {
      const r = file.tasks[row.id];
      return r?.run?.n === row.run.n ? { file: { ...file, tasks: { ...file.tasks, [row.id]: { ...r, run: { ...r.run, ...patch, beat: this.w.clock() } } } } } : null;
    });
  }
  // The card, made or gone on with, with this attempt's line in it. { ws, id, file, mark, … } and the task as the board has it.
  async make(a, row, asked, folder) {
    const def = this.def(asked.ws), b = this.board(def.id), was = row.run.card, body = `${asked.text.trim()}\n\n${DRAFT}`, title = line(onlySeen(row.title), 120);
    const own = { agent: asked.preset, assistant: cardOf(a, row.id, row.run.n) };
    if (was) {
      let task = null;
      const text = await this.write(was.file, (old) => {
        const { head, body: notes } = split(old), get = (k) => field(head, k), same = markOf(old) === was.mark;
        task = { id: get("id") || was.id, title: get("title") || title, folder: get("folder"), worktree: get("worktree"), agent: asked.preset, adrs: [], body };
        return withFields(old, own, same && notes.trim() ? body : undefined);
      });
      return { card: { ...was, mark: markOf(text) }, task: { ...task, file: was.file } };
    }
    const folderOf = folder === def.root ? null : folder.startsWith(`${def.root}/`) ? folder.slice(def.root.length + 1) : tilde(folder);
    await this.w.exec("mkdir", ["-p", `${wsDir()}/${def.id}/tasks`]).catch(() => {});
    let failed = null;
    for (let i = 0; i < 5; i++) {
      const id = await nextId(def.id, b.prefix), file = `${wsDir()}/${def.id}/tasks/${id}.md`;
      const text = withFields("---\n---\n", { id, title, status: b.start, ...own, folder: folderOf, created: today() }, body);
      try { await this.io.writeTextFile(file, text, null); } catch (e) { failed = e; continue; } // that ID was just taken: the next one
      return { card: { ws: def.id, id, file, col: b.start, pr: null, try: [0, 0], mark: markOf(text) }, task: { id, title, folder: folderOf, file, agent: asked.preset, adrs: [], body } };
    }
    throw new Error(`Its card couldn't be added to the board: ${String(failed?.message ?? failed)}`);
  }
  async write(file, fn) {
    for (let i = 0; ; i++) {
      const old = await this.w.files.read(file);
      if (old === null) throw new Error("its card's file is gone");
      const next = fn(old);
      try { await this.io.writeTextFile(file, next, old); return next; } catch (e) { if (i >= 2) throw e; }
    }
  }

  // The start itself, after check(). run(folder, argv): makes the terminal, and answers its address.
  async launch(a, row, asked, folder, run) {
    const def = this.def(asked.ws), live = { on: true };
    let card = null, place = {};
    this.beating(a, row, live);
    try {
      // A new card is this task's alone. One that's there is written only once its lock is this start's (held).
      const make = async () => {
        const made = await this.make(a, row, asked, folder), at = made.task.worktree;
        card = made.card;
        await this.note(a, row, { card, step: "card" });
        return { task: made.task, worktree: !(at && await this.w.has('[ -d "$1" ]', String(at).replace(/^~(?=\/)/, this.w.home()))) };
      };
      const was = row.run.card, first = was ? { task: { id: was.id, file: was.file } } : await make();
      const { terminal } = await this.starter.startCard({ def, ...first, had: asked.had ?? {}, ...(was && { held: make }), label: row.run.tab ? `tab:${row.run.tab}` : null,
        onStep: async (step, what) => { asked.onStep?.(["tree", "setup"].includes(step) ? step : "begins"); if (what?.worktree) place = what; if (step !== "card") { card = { ...card, ...place }; await this.note(a, row, { card, step }); } },
        launch: async ({ folder: at, argv, first }) => ({ terminal: await run(at, [...argv, ...(first?.trim() ? [first.trim()] : [])]), tab: row.run.tab }),
        // The agent runs by now: a card that can't say so is no failed start, and whoever follows sees what became of it.
        // Its lock then stays on that agent (false).
        update: async (t, fields) => { try { card = { ...card, mark: markOf(await this.write(t.file, (old) => withFields(old, fields))) }; } catch (e) { this.w.log(`${row.run.id}'s card: ${String(e?.message ?? e)}`); return false; } } });
      return { terminal, card, step: null };
    } catch (e) {
      const why = String(e?.message ?? e).replace(/\.+$/, "");
      throw Object.assign(new Error([`${why}.`, await this.takeBack(a, row, card)].filter(Boolean).join(" ")), { cause: e });
    } finally { live.on = false; }
  }
  beating(a, row, live) {
    (async () => { while (live.on) { await this.w.exec("sleep", [String(BEAT_S)], { timeout: BEAT_S * 2000 }); if (live.on) await this.note(a, row, {}); } })().catch(() => {});
  }
  // A start that didn't get to its agent: the card this attempt made goes to the Trash, unless somebody changed it since.
  // Answers what stays, in words. The worktree always does: there may be something in it.
  async takeBack(a, row, card) {
    const c = card ?? row.run.card ?? await this.find(a, row), text = c ? await this.w.files.read(c.file) : null, tree = c?.worktree ? `Its worktree stays: ${c.worktree}.` : "";
    if (text === null) return tree;
    if (c.kept || markOf(text) !== c.mark) return [`Its card ${c.id} stays on the board.`, tree].filter(Boolean).join(" ");
    const r = await this.w.exec("sh", ["-c", TRASH, "sh", c.file, `${this.w.home()}/.herdr/trash`], { timeout: 20000 }).catch(() => ({ code: 1 }));
    if (r.code !== 0) return [`Its card ${c.id} couldn't be moved to the Trash.`, tree].filter(Boolean).join(" ");
    await this.note(a, row, { card: null }).catch(() => {});
    return tree;
  }
  // A card by the line that says whose it is: the one a stop left unnoted, or one whose file has another name now. One that
  // reads as this attempt wrote it is marked so; any other isn't thrown away.
  async find(a, row, ws = row.run.card?.ws ?? row.run.ws) {
    const dir = `${wsDir()}/${ws}/tasks`, want = cardOf(a, row.id, row.run.n);
    const r = await this.w.exec("sh", ["-c", 'grep -lF -- "$2" "$1"/*.md 2>/dev/null | head -20', "sh", dir, want], { timeout: 10000 }).catch(() => null);
    for (const file of String(r?.stdout ?? "").split("\n").filter(Boolean)) {
      const text = await this.w.files.read(file), head = split(text ?? "").head;
      if (field(head, "assistant") !== want) continue;
      const c = readCard(text, this.board(ws)), told = row.run.card ? null : (await this.w.files.bodies(a, [row]))[row.id]?.start;
      const own = told && c.col === this.board(ws).start && !c.terminal && field(head, "title") === line(onlySeen(row.title), 120) && split(text).body.trim() === `${told.trim()}\n\n${DRAFT}`;
      return { ws, id: c.id || file.split("/").pop().replace(/\.md$/, ""), file, col: c.col, pr: c.pr, branch: c.branch, worktree: c.worktree, try: c.try, mark: own ? markOf(text) : row.run.card?.mark ?? null };
    }
    return null;
  }
  // Its agent was found again after a stop: the card says where, as the start would have written.
  async finish(a, row, terminal) {
    const c = row.run.card ?? await this.find(a, row);
    if (!c) return null;
    try {
      const text = await this.write(c.file, (old) => (field(split(old).head, "terminal") === terminal ? old : withFields(old, { status: this.board(c.ws).start, terminal, tab: row.run.tab, started: today(), ...(c.worktree ? { worktree: c.worktree, branch: c.branch } : {}) })));
      return { ...c, mark: markOf(text) };
    } catch { return c; }
  }

  // One look at a task's card: { gone } once it has been missing for a while, null while that isn't sure, else what it says
  // ({ card, says, items, agent: where its agent is by the card }).
  async look(a, row, wait) {
    const c = row.run.card, now = this.w.clock();
    let file = c.file, text = await this.w.files.read(file);
    if (text === null) { const at = await this.find(a, row); if (at) { file = at.file; text = await this.w.files.read(file); } }
    if (text === null) { const since = this.gone.get(row.run.id) ?? now; this.gone.set(row.run.id, since); return now - since >= wait ? { gone: true } : null; }
    this.gone.delete(row.run.id);
    const b = this.board(c.ws), r = readCard(text, b);
    return { card: { ...c, file, id: r.id || c.id, col: r.col, pr: r.pr, branch: r.branch, worktree: r.worktree, try: r.try }, says: columnSays(r.col, b), items: r.items, terminal: r.terminal, tab: r.tab };
  }
}
