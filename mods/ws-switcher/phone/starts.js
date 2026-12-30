// What a phone may start in a workspace: the agents of the + menu and the presets, on which model and effort, and in which
// folders (`starts`). one() reads the same again for the call that starts, and says how to start it.
//
// Everything is read at each call: nothing is kept but by a file's stamp. No answer holds a full path: a folder goes as
// its key, and a key is only ever compared with the keys of the folders the workspace has. The full path leaves this file
// through one() alone.
//
// The + menu's own rules (which agents are hidden, which models it lists) are the New menu mod's: menu/ in the copy,
// ws-new-menu beside this mod in the package. Without that mod there's no `starts`.

import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { KNOBS, configModels, keptModels, knobsIn, words, joinWords } from "../knobs.js";
import { presetLaunch, parsePreset } from "../presetfacts.js";
import { asksOf, asksRead } from "../asksfacts.js";
import { programAt } from "../skipfacts.js";
import { takes } from "../picfacts.js";
import { MAIN, envFor, normalize, validAgent } from "../accounts/facts.js";
import { accountLabel, accountsOf } from "../pinfacts.js";
import { ShellEnv } from "./shellenv.js";
import { ask, needed, told } from "./disk.js";

const found = (name) => ["../menu/", "../../ws-new-menu/"].map((d) => fileURLToPath(new URL(d + name, import.meta.url))).find((f) => fs.existsSync(f));
const [hides, menus] = [found("hidefacts.js"), found("modelfacts.js")];
const { shownAgents, parseHidden, hiddenFile } = hides ? await import(pathToFileURL(hides).href) : {};
const { modelChoices, startArgv, MODELS } = menus ? await import(pathToFileURL(menus).href) : {};

const SLOW = 2000;          // ms an answer waits for the folders
const AGAIN = 1000;         // when a phone may ask again about what only a file still has to say
const MOST_MODELS = 40;
const MOST_NAME = 296;
const FOUR = ["claude", "codex", "agy", "pi"]; // the agents that take a first message as they begin
const NAMES = { claude: "Claude Code", codex: "Codex", pi: "Pi", agy: "Antigravity", grok: "Grok", opencode: "OpenCode", cursor: "Cursor", gemini: "Gemini" };

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
// A word that can go into the signed text, as a model or an effort.
const isWord = (w) => typeof w === "string" && w.length > 0 && w.length <= 200 && !w.startsWith("-") && !/[\s\p{Cc}]/u.test(w) && !w.startsWith("/") && !w.startsWith("~");
const isName = (n) => typeof n === "string" && n.length > 0 && n.length <= MOST_NAME && !/[\p{Cc}\u2028\u2029]/u.test(n);
const base = (p) => String(p ?? "").split("/").pop();
const programIn = (argv) => base(argv[programAt(argv)]);
// A command with another model or effort: before its --, behind which everything is the first message.
function picked(run, model, effort) {
  const at = run.indexOf("--");
  return at < 0 ? startArgv(run, model, effort) : [...startArgv(run.slice(0, at), model, effort), ...run.slice(at)];
}
const launched = (argv) => argv.slice(0, programAt(argv)).some((w) => base(w) === "herdr-ws-agent");

// The names in a folder, null when it isn't there. Throws when it can't be told.
async function listed(folder) {
  const names = await told(ask("names", folder));
  if (names === undefined) throw new Error("it can't be read");
  return names;
}
// One look at everything: what it reads, and what each file and folder was right before it was read. same(): whether all of
// them are still that, at once.
export class Look {
  constructor() { this.was = new Map(); }
  async mark(path) { if (!this.was.has(path)) this.was.set(path, stampOf(await told(ask("stat", path)))); }
  async text(file) { await this.mark(file); return told(ask("text", file)); }
  async list(folder) { await this.mark(folder); return listed(folder); }
  // As needed() has them: null when it isn't there, undefined when it's there and can't be read.
  async needs(file) { await this.mark(file); return needed(ask("text", file)); }
  async names(folder) { await this.mark(folder); return needed(ask("names", folder)); }
  same() {
    const now = (path) => { try { return fs.statSync(path, { bigint: true }); } catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR" ? null : undefined; } };
    return [...this.was].every(([path, was]) => was === stampOf(now(path)));
  }
}
const stampOf = (s) => (s ? `${s.dev} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.size}` : String(s));
// A file's JSON, kept until the file changes: the window's own is long. null when there's none.
const kept = new Map();
function json(f) {
  let stamp;
  try { const s = fs.statSync(f, { bigint: true }); stamp = `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { kept.delete(f); return null; }
  if (kept.get(f)?.stamp !== stamp) { let value = null; try { value = JSON.parse(fs.readFileSync(f, "utf8")); } catch {} kept.set(f, { stamp, value }); }
  return kept.get(f).value;
}

export class Starts {
  // reads: reads.js. home; appHome: the folder of Herdr's window. last(phone, ws): the `who` of the last start from that
  // phone in that workspace, or null. env: shellenv.js's, for a test.
  constructor({ reads, home, appHome, log = () => {}, last = () => null, env = new ShellEnv({ socket: () => reads.engine.socket() }) }) {
    Object.assign(this, { reads, home, appHome, log, last, env });
    if (hides && menus) reads.gate.add("starts", "one", (phone, args, line, [def]) => this.list(def, args.place, phone, line));
  }

  // --- the folders ---

  // { places: the fence's (none while they're being read), reading }
  async folders(def) {
    try {
      const ground = await this.reads.files.ground(def.id, Date.now() + SLOW);
      if (ground) return { places: ground.places, reading: false };
    } catch (e) { if (e?.word !== "busy") throw e; }
    let places = [];
    try { places = this.reads.files.fence.known(def.id)?.places ?? []; } catch {}
    return { places, reading: true };
  }
  // As `files` names them: { root, projects: [{ …, trees }] }. A root that's also the repo has its worktrees itself.
  shape(places, reading) {
    const all = [...new Map(places.map((p) => [p.key, p])).values()], root = all.find((p) => p.kind === "root");
    const line = (p) => ({
      place: p.key, name: p.name,
      ...(p.gone && p.kind !== "tree" ? {} : p.branch ? { branch: p.branch } : p.commit ? { commit: p.commit } : {}),
      ...(p.gone ? { state: "gone" } : reading ? { state: "reading" } : {}),
    });
    const trees = (p) => all.filter((t) => t.kind === "tree" && t.of === p.key).sort((a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1)).map(line);
    return {
      root: root ? { ...line(root), ...(trees(root).length ? { trees: trees(root) } : {}) } : null,
      projects: all.filter((p) => p.kind === "project" && p.key !== root?.key).map((p) => ({ ...line(p), trees: trees(p) })),
    };
  }

  // --- who ---

  window() { return json(`${this.appHome}/shared.json`) ?? {}; }
  // The + menu's agents: [{ key, name, run }].
  async agents(window, look) {
    let list = window["new-menu.agents"]?.[""];
    if (!Array.isArray(list)) {
      const said = await look.needs(`${this.appHome}/programs.json`);
      let programs = {};
      try { programs = JSON.parse(said ?? "{}").programs ?? {}; } catch {}
      list = [{ key: "codex", run: ["codex", "--no-daemon"] }];
      for (const [key, v] of Object.entries(programs)) {
        if (!Array.isArray(v?.run) || !v.run.length) continue;
        list = list.filter((a) => a.key !== key);
        list.unshift({ key, name: v.name, shell: v.shell, run: v.run.map(String) });
      }
      list = list.map((a) => ({ ...a, installed: true }));
    }
    const fit = list.filter((a) => a && a.shell !== true && isName(a.key) && Array.isArray(a.run) && a.run.length && a.run.every((w) => typeof w === "string"));
    return shownAgents(fit, parseHidden(await look.needs(hiddenFile(this.home))))
      .map((a) => ({ key: a.key, name: isName(a.name) ? a.name : NAMES[a.key] ?? a.key, run: a.run }));
  }
  // The workspace's own presets, then those of all workspaces without the names it has: as defs.js has them.
  async presets(def, look) {
    const dir = async (path, scope) => {
      const names = ((await look.names(path)) ?? []).filter((n) => n.endsWith(".md") && !n.startsWith(".")).sort();
      const out = [];
      for (const n of names) {
        const body = await look.needs(`${path}/${n}`);
        if (typeof body === "string") out.push({ ...parsePreset(n.slice(0, -3), `${path}/${n}`, body, scope), sum: sha(body), text: body });
      }
      return out;
    };
    const own = await dir(`${def.dir}/agents`, "own"), every = await dir(`${this.home}/.config/herdr-core/templates`, "every");
    return [...own, ...every.filter((g) => !own.some((o) => o.name === g.name))].filter((p) => !p.error && isName(p.name));
  }

  // Whom an automation starts, by the name in its file: { app, model, effort, account }, null for each that isn't said. id: the account
  // that the automation names itself. An account is called by its name in Herdr, never by its mail address.
  async named(def, name, id = null) {
    const look = new Look(), p = (await this.presets(def, look)).find((x) => x.name === name), run = p ? words(p.command) : (await this.agents(this.window(), look)).find((a) => a.key === name)?.run ?? [name];
    const program = programIn(run), set = knobsIn(run), app = Object.hasOwn(KNOBS, program) ? program : null, account = id ?? p?.account ?? null;
    let called = null;
    if (account && app && validAgent(app)) {
      try { called = accountsOf(JSON.parse((await look.needs(`${this.home}/.herdr/accounts.json`)) ?? "{}"), app).names[account] ?? null; } catch {}
      called = accountLabel(app, account, { name: called?.includes("@") ? null : called });
    }
    return { app, model: isWord(set.model) ? set.model : null, effort: isWord(set.effort) ? set.effort : null, account: called };
  }

  // --- what each one would start on ---

  // What the Mac kept of each program's models, and what the menu was last started on.
  async lists(window, look) {
    let late = null; // keptModels() takes what throws for a file that isn't there
    const io = { home: () => this.home, readTextFile: (f) => look.needs(f).catch((e) => { late = e; throw e; }) }, listed = {};
    for (const program of Object.keys(KNOBS)) { listed[program] = (await keptModels(io, program)).models; if (late) throw late; }
    return { listed, codexModels: configModels(await look.needs(`${this.home}/.codex/config.toml`)), recent: window[MODELS] ?? {} };
  }
  knobs(run, lists) {
    const set = knobsIn(run), choice = modelChoices(run, lists);
    const all = choice ? [...new Set(choice.long ? [...choice.models, ...choice.all] : choice.all)].filter(isWord) : [];
    // Antigravity starts on its default, without a word, when it doesn't know the model its command names.
    const known = programIn(run) !== "agy" || Boolean(choice?.all.includes(set.model));
    return {
      model: isWord(set.model) && known ? set.model : null, effort: isWord(set.effort) ? set.effort : null,
      models: all.slice(0, MOST_MODELS), efforts: choice?.levels ?? [], ...(all.length > MOST_MODELS ? { more: true } : {}),
    };
  }
  // The folder of the account it starts on, as the launcher picks it: the one its words name, else the preset's, else the
  // agent's default, else what the person's shell says. null: the agent's own in the home folder. undefined: that can't be told.
  async account(argv, preset, read, env) {
    const program = programIn(argv), at = argv.indexOf("--account");
    if (!validAgent(program)) return null;
    const said = await env();
    if (!said || !(await this.isHome(said.HOME))) return undefined; // the launcher finds the accounts by it, and Antigravity its settings
    const own = { claude: said.CLAUDE_CONFIG_DIR, codex: said.CODEX_HOME }[program] ?? null, main = own?.startsWith("/") === false ? undefined : own;
    if (!launched(argv)) return main;
    let id = at >= 0 && at < programAt(argv) ? argv[at + 1] : preset;
    if (!id || id === "default") {
      let store, found = [];
      try {
        const said = await read(`${this.home}/.herdr/accounts.json`);
        if (said === null) return main;
        store = JSON.parse(said);
      } catch { return undefined; }
      found = (await needed(ask("names", `${this.home}/.herdr/accounts/${program}`))) ?? [];
      id = normalize(store, { [program]: found })[program].default;
    }
    if (!id || id === MAIN) return main;
    const { set } = envFor(program, id, { home: this.home });
    return set.CLAUDE_CONFIG_DIR ?? set.CODEX_HOME ?? set.HOME ?? null;
  }
  async isHome(at) {
    const real = (p) => told(ask("real", p));
    return at === this.home || (Boolean(at) && (await real(at)) === await real(this.home));
  }
  // Whether it asks before it acts, in that folder. Without a folder nothing says that it does.
  async asks(argv, folder, preset, read, env, look) {
    const config = folder ? await this.account(argv, preset, read, env) : undefined;
    return config === undefined ? asksOf(argv) : asksRead(argv, { home: this.home, folder, config }, read, (f) => look.list(f));
  }

  // Everything that may be started, each with what starts it: [{ row, command(model, effort) }].
  async all(def, folder, look = new Look()) {
    await look.mark(`${this.appHome}/shared.json`);
    const window = this.window(), lists = await this.lists(window, look), launcher = window["workspaces.launcher"] === true;
    const agents = await this.agents(window, look), presets = await this.presets(def, look);
    const files = new Map(), read = async (f) => { // each file once, whoever asks
      if (!files.has(f)) files.set(f, look.text(f));
      const t = await files.get(f);
      if (t === undefined) throw new Error("it can't be read");
      return t;
    };
    let said; // the person's shell too
    const env = () => (said ??= this.env.said());
    const row = async ({ who, name, kind, app, about, sum, argv, run, account, task }) => {
      const asks = await this.asks(argv, folder, account, read, env, look);
      const { more, ...knobs } = this.knobs(run, lists);
      return { who, name: this.plain(name), kind, app, text: this.plain(about), sum, asks, sign: asks !== "yes", ...knobs, task, pics: task === "first" && takes(programIn(run)), ...(more ? { more } : {}) };
    };
    const out = [];
    for (const a of agents) {
      const program = programIn(a.run);
      out.push({
        row: await row({ who: `agent ${a.key}`, name: a.name, kind: "agent", app: Object.hasOwn(KNOBS, program) ? program : a.key, about: "", sum: sha(JSON.stringify(a.run)), argv: a.run, run: a.run, task: FOUR.includes(program) ? "first" : "after" }),
        command: (model, effort, task) => ({ argv: picked(a.run, model, effort), task }),
      });
    }
    for (const p of presets) {
      const run = words(p.command), program = programIn(run);
      const { argv } = presetLaunch(p, "", { launcher });
      out.push({
        // As the Mac's own page of a task has it, by the window's word for where it's from (defs.js), and the folder of the account it starts on, as account() says it.
        preset: { ...p, scope: p.scope === "own" ? "workspace" : "global" }, config: () => this.account(argv, p.account, read, env),
        row: await row({ who: `${p.scope} ${p.name}`, name: p.name, kind: "preset", app: Object.hasOwn(KNOBS, program) ? program : agents.find((a) => programIn(a.run) === program)?.key ?? null, about: p.description, sum: p.sum, argv, run, account: p.account, task: "first" }),
        // The pick goes into the command before the launcher is put in front of it.
        command: (model, effort, task) => {
          const l = presetLaunch(model || effort ? { ...p, command: joinWords(picked(run, model, effort)) } : p, task, { launcher }), at = l.argv.indexOf("--instructions");
          return at >= 0 && at < programAt(l.argv) && l.argv[at + 1] === p.file ? { ...l, checked: p.text } : l;
        },
      });
    }
    return out;
  }
  // The home folder is written as ~, wherever it stands in a text of the person's.
  plain(s) { return String(s ?? "").split(this.home).join("~"); }

  // --- the two ways in ---

  async list(def, placeKey, phone, line = null) {
    const face = this.reads.settings.face(phone) !== false, none = { root: null, projects: [] };
    const answer = (state, place, who, places, last) => {
      const a = { state, place, who, places, last, face };
      return { state, n: parseInt(sha(JSON.stringify(a)).slice(0, 12), 16), place, who, places, last, face };
    };
    if (def.error) return answer("broken", null, [], none, null);
    const { places, reading } = await this.folders(def), shown = this.shape(places, reading);
    if (line) {
      if (reading) this.reads.files.hears(line, "starts", def.id);
      else this.reads.gate.unfollow(line, "starts");
    }
    const at = reading ? null : places.find((p) => (placeKey === undefined || placeKey === null ? p.kind === "root" : p.key === placeKey) && !p.gone) ?? null;
    if (!reading && !at && placeKey !== undefined && placeKey !== null) return answer("no-folder", null, [], shown, null);
    let who;
    try { who = (await this.all(def, at?.at ?? null)).map((x) => x.row); } catch (e) {
      if (e?.word !== "busy") throw e;
      // Nothing says when that file answers, and the page only asks again at that nudge.
      if (line) { const { files, gate } = this.reads; files.hears(line, "starts", def.id); setTimeout(() => { if (!line.over) gate.nudge("files", def.id, line); }, AGAIN).unref(); }
      return answer("reading", null, [], shown, null);
    }
    const before = this.last(phone, def.id), last = before && who.some((r) => r.who === before) ? { who: before } : null;
    return answer(reading ? "reading" : this.reads.gate.running() ? "ready" : "not-running", at?.key ?? null, who, shown, last);
  }

  // For the start: all of it read again. { row, place: { key, at, name, own? }, still(), launch(task) → { argv, task, checked } } or { why }.
  // own: it's the workspace's own folder. still(): whether every file that was read for it is what it was, told at once.
  // launch() puts the pick into the command when it's one of those that were listed and not what the command starts on by
  // itself: then it stays as it's written. The task is never in argv: what has
  // still to go in comes back beside it (with the launcher as --task-file, else as the last word). checked: the preset's text
  // that `sum` is of, where the launcher would read its file: it gets this one to read (--checked).
  async one(def, who, placeKey, { model, effort } = {}) {
    if (def.error) return { why: "who" };
    const { places, reading } = await this.folders(def);
    const at = places.find((p) => p.key === placeKey && !p.gone) ?? null; // while they're being read: of those known, and the start looks whether it's there
    const look = new Look(), it = (await this.all(def, at?.at ?? null, look)).find((x) => x.row.who === who);
    if (!it) return { why: "who" };
    if (!at) return { why: "place" };
    return { place: { key: at.key, at: at.at, name: at.name, ...(at.kind === "root" && { own: true }) }, ...this.begins(it, { model, effort }, look) };
  }
  // One out of all(), read with that look, on what was picked: { row, still(), launch(task) } of one(). For a start on a card too (cardstarts.js).
  begins({ row, command }, { model, effort } = {}, look) {
    const pick = (list, now, w) => (w !== now && list.includes(w) ? w : "");
    return {
      row,
      still: () => look.same(),
      launch: (task = "") => {
        const l = command(pick(row.models, row.model, model), pick(row.efforts, row.effort, effort), task);
        return { argv: l.argv, task: launched(l.argv) ? l.task : this.lastWord(l), ...(l.checked !== undefined && { checked: l.checked }) };
      },
    };
  }
  // Without the launcher the task is the last word, and two agents need something in front of it: Antigravity takes a
  // first message after -i only, and Pi reads a word with - or @ in front as a flag or a file.
  lastWord({ argv, task }) {
    const program = programIn(argv);
    if (!task) return "";
    if (program === "agy") argv.push("-i");
    if (program !== "pi") return task;
    if (!argv.includes("--")) argv.push("--");
    return task.startsWith("@") ? ` ${task}` : task;
  }
}
