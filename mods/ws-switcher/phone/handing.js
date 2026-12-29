// Another agent goes on with the work of one that's there (`hand_starts`): a hand-off, a second opinion and a fork, which start.js
// starts (`do hand`, `do second`, `do fork`).
//
// What the new agent gets and which one is picked first are the window's own (menufacts.js, of the History mod: history/ in the copy). Without
// that file there's no `hand_starts`.
//
// first() alone says who the first agent is, for the page and for the start. It has to stand in this workspace now, else it counts as not
// there, and then only its conversation is left to go by. A conversation that a phone may not see is named nowhere, also not to the new agent,
// which would tell of it in its chat. "gone" is one word for all of it, so nothing tells of a workspace that's off.
//
// A second opinion is the first one's helper and can't edit: words don't hold an agent, so it runs in a box (boxed.js), or not at all.

import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fromOf } from "../startsigned.js";
import { programAt } from "../skipfacts.js";
import { typedLine } from "../startwords.js";
import { no as stop } from "./homes.js";
import { parsePreset } from "../presetfacts.js";
import { cleaned } from "./namefacts.js";
import { PROFILE, boxFor, boxesItself, inBox, shutsFor, works } from "./boxed.js";
import { atShell, kindOf, programName } from "./goeson.js";
import { Look } from "./starts.js";
import { ask, needed, told } from "./disk.js";

const facts = ["../history/", "../../ws-history/"].map((d) => fileURLToPath(new URL(`${d}menufacts.js`, import.meta.url))).find((f) => fs.existsSync(f));
const { forkArgv, handoffPrompt, modePick, secondOpinionPrompt } = facts ? await import(pathToFileURL(facts).href) : {};

const LAUNCHED = ["claude", "codex", "agy", "pi"]; // whose presets go through the launcher, or their text would stand in front of the message
const NAME = 120;  // signs of the first agent's name
const STEPS = 20;  // up from a helper to those that started it
const OWN = [".herdr", ".claude", ".codex", ".pi"]; // what agents write to in the home folder, whatever they work on
const SECOND = "ws.phone.do"; // the label of a second opinion, by which it's known while it lives
const TRIES = 20;  // how often it's asked again where a session is, while that can't be told
// Who stands in the message that `seen` is of: always the same, or it would change with each turn of the real one.
const ANYONE = { name: "Agent", program: "Agent", address: "t1", file: "/file", cwd: "/folder" };

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const busy = () => stop("busy", "it isn't read yet");
const isThere = (f) => told(ask("stat", f));
const lineOf = (name) => [...cleaned(name)].slice(0, NAME).join("");
const named = (p) => (p && !/\p{Cc}/u.test(p) ? p : null); // a path as it can stand in a line of the message: the chat finds what was typed by those
const launched = (argv) => argv.slice(0, programAt(argv)).some((w) => w.split("/").at(-1) === "herdr-ws-agent");

export class Handing {
  constructor({ reads, starts, start, home, appHome, log = () => {} }) {
    Object.assign(this, { reads, starts, start, home, appHome, log, goesOn: start.more.get("continue")?.goesOn });
    if (!facts || !this.goesOn) return;
    reads.gate.add("hand_starts", "one", (phone, a, line, [ws]) => this.answer(phone, ws, a, line));
    start.more.set("hand", { find: (def, p) => this.hand(def, p), goes: (f, run) => this.goes(f, run) });
    start.more.set("second", { find: (def, p) => this.second(def, p), goes: (f) => this.under(f), look: (_o, p) => this.alone(p) });
    start.more.set("fork", { find: (def, p) => this.fork(def, p), goes: (f, run) => this.goes(f, run) });
  }

  // --- the page ---

  async answer(phone, def, { session = null, made = 0, conv = null }, line) {
    const face = this.reads.settings.face(phone) !== false, from = `${session ?? "-"} ${made ?? 0} ${conv ?? "-"}`, { gate, files } = this.reads;
    const say = (state, a) => ({ state, n: parseInt(sha(JSON.stringify([state, a])).slice(0, 12), 16), ...a });
    const asked = fromOf(from);
    if (!asked) return say("gone", {});
    if (def.error) return say("broken", { place: null, from, face });
    let r;
    try { r = await this.page(def, asked, line); } catch (e) {
      if (e?.word !== "busy") throw e;
      files.hears(line, "hand_starts", def.id);
      this.goesOn.later(line);
      return { state: "reading", n: 0, place: null, from, face };
    }
    gate.unfollow(line, "hand_starts");
    // Without the engine nobody can say what a session holds, or that it ended.
    if (!r) return gate.running() || !session || conv ? say("gone", {}) : say("not-running", { place: null, from, face });
    const { state, ...a } = r;
    return say(gate.running() || state !== "ready" ? state : "not-running", { ...a, face });
  }
  // null: it's gone.
  async page(def, asked, line) {
    const one = await this.first(def, asked);
    if (!one) return null;
    // Without the engine nobody can say that it ended. From History only its conversation was asked for: nobody said that a session ended, and there's none to hand on (startsigned.js).
    const ended = one.ended && this.reads.gate.running(), { session } = asked, more = { from: one.from, ...(ended && session && { ended }) }, place = await this.place(def, one.at);
    if (!place) return { state: "no-folder", place: null, ...more };
    if (one.c && !one.c.row) this.goesOn.later(line); // what the history says of it comes any moment, and the fork with it
    const list = session && await this.rows(def, place.at), second = list && (ended ? { why: "from" } : await this.seconds(def, place, one, list)), fork = await this.beside(def, one, new Look());
    return {
      state: "ready", place: { place: place.key, name: place.name }, ...more,
      ...(list && { hand: { seen: this.seen("hand", place), who: list.map((x) => x.row), pick: this.pick(list, one.agent) }, second }),
      ...(fork.row && { fork: this.shown(fork, place) }),
    };
  }
  // place: only where its conversation runs in another folder than the agent stands in now.
  shown({ row, place, seen }, here) {
    const { name, kind, app, sum, asks, sign, model, effort } = row;
    return { seen, who: row.who, name, kind, app, sum, asks, sign, model, effort, ...(place.key !== here?.key && { place: { place: place.key, name: place.name } }) };
  }
  pick(list, agent, mode = "tab") { return modePick(mode, list.map(({ row }) => ({ id: row.who, kind: row.kind, key: row.who.slice(row.who.indexOf(" ") + 1), name: row.name })), agent); }
  async seconds(def, place, one, all) {
    const list = await this.boxed(all, place.at);
    if (!list.length) return { why: "who" };
    return (await this.box(def, place.at)) ? { seen: this.seen("second", place), who: list.map((x) => x.row), pick: this.pick(list, one.agent, "second-opinion") } : { why: "box" };
  }
  // Stands for what the page says besides the row: what's done, where, and the Mac's own words around what's typed.
  seen(what, { key, name }) { return sha(JSON.stringify([what, key, name, what === "hand" ? handoffPrompt(ANYONE, "") : what === "second" ? [secondOpinionPrompt(ANYONE, ""), PROFILE] : ""])); }

  // --- the three starts, all of it read anew ---

  async hand(def, p) {
    const look = new Look(), { one, place, why } = await this.again(def, p);
    if (why) return { why };
    if (p.seen !== this.seen("hand", place)) return { why: "changed" };
    const it = (await this.rows(def, place.at, look)).find((x) => x.row.who === p.who);
    if (!it) return { why: "who" };
    const begins = this.begins(it, p, look);
    return { ...begins, place, def, one, still: () => begins.still() && this.same(def, one), text: (typed) => handoffPrompt(one.source, typed) };
  }
  begins(it, p, look) { const word = (v) => (v === "-" ? null : v); return this.starts.begins(it, { model: word(p.model), effort: word(p.effort) }, look); }
  async second(def, p) {
    const look = new Look(), { one, place, why } = await this.again(def, p, { lives: true });
    if (why) return { why };
    if (p.seen !== this.seen("second", place)) return { why: "changed" };
    const it = (await this.boxed(await this.rows(def, place.at, look), place.at, look)).find((x) => x.row.who === p.who);
    if (!it) return { why: "who" };
    const box = await this.box(def, place.at, true);
    if (!box) return { why: "changed" };
    const begins = this.begins(it, p, look);
    return { ...begins, place, def, one, box, still: () => begins.still() && this.same(def, one), text: (typed) => secondOpinionPrompt(one.source, typed) };
  }
  async fork(def, p) {
    const look = new Look(), { one, why } = await this.again(def, p, { here: false });
    if (why) return { why };
    const f = await this.beside(def, one, look);
    if (f.why) return f;
    if (p.place !== f.place.key || p.seen !== f.seen) return { why: "changed" };
    return { ...f, def, one, still: () => f.still() && this.same(def, one) };
  }
  // The first agent of a signed text as it is now. here: also the folder it stands in. lives: only one that didn't end.
  async again(def, p, { here = true, lives = false } = {}) {
    if (def.error) return { why: "changed" };
    const one = await this.first(def, fromOf(p.from));
    if (!one || (lives && one.ended)) return { why: "from" };
    if (one.from !== p.from) return { why: "changed" }; // it holds another conversation by now, or one that a phone may not see any more
    if (!here) return { one };
    const place = await this.place(def, one.at);
    return !place ? { why: "place" } : place.key !== p.place ? { why: "changed" } : { one, place };
  }
  // Whether that's still so, told at once.
  same(def, { t, c, ended }) {
    if (c && !this.reads.ties.may(c.conv)) return false;
    if (!t) return true;
    const now = this.reads.engine.terminals.get(t.id);
    return Boolean(now?.live && now.made === t.made && now.folder === t.folder && this.gone(now) === ended) && this.reads.sessions.at(t.id, t.made)?.ws === def.id;
  }
  // A tab of its own in the first one's space, or in that of the one that it's a helper of; else where any other start in that folder goes.
  goes({ def, one, place }, run) {
    const { engine, sessions, gate } = this.reads, now = gate.look();
    let space = null;
    for (let t = one.t && engine.terminals.get(one.t.id), i = 0; t && !space && i < STEPS; t = engine.terminals.get(t.parent), i++) space = t.labels["herdr.space"] || null;
    if (!engine.spaces?.some((s) => s.id === space) || sessions.stand(now).space(space) !== def.id) space = null;
    return { labels: { "herdr.space": space ?? sessions.spaceFor(def, place.at) ?? `sp${crypto.randomBytes(16).toString("hex")}`, "herdr.tab": run.tab, "herdr.seen": "0" } };
  }

  // --- a second opinion's box, and its place under the first one ---

  // Those of rows() that run in the box, as they run there: Codex's own box is off in it, so nothing is left that would ask.
  async boxed(all, at, look = new Look()) {
    const read = async (f) => { const t = await look.text(f); if (t === undefined) throw new Error("it can't be read"); return t; };
    return (await Promise.all(all.map(async ({ row, command }) => {
      const its = (...a) => { const l = command(...a); return { ...l, argv: inBox(l.argv) }; }, { argv, checked } = its("", "", "");
      if (!argv) return [];
      if (row.app === "claude") {
        const config = await this.starts.account(argv, checked === undefined ? undefined : parsePreset("", "", checked, "own").account, read, () => this.starts.env.said());
        if (await boxesItself(argv, { home: this.home, folder: at, config }, read)) return [];
      }
      return [{ row: row.app === "codex" ? { ...row, asks: "never", sign: true } : row, command: its }];
    }))).flat();
  }
  // The words of the box for the work of an agent in that folder, or null: it can't be made certain here that nothing is written there.
  async box(def, at, anew = false) {
    const known = this.reads.files.fence.known(def.id), said = await this.starts.env.said();
    if (!known) throw busy();
    if (said && !(await this.starts.isHome(said.HOME))) return null;
    const accounts = `${this.home}/.herdr/accounts`, ls = async (d) => ((await needed(ask("names", d))) ?? []).map((n) => `${d}/${n}`);
    const own = [...OWN.map((d) => `${this.home}/${d}`), ...(await Promise.all((await ls(accounts)).map(ls))).flat(), ...[said?.CLAUDE_CONFIG_DIR, said?.CODEX_HOME].filter((d) => d?.startsWith("/"))];
    const shuts = await told(ask("shuts", at, { home: this.home, places: known.places.map((p) => p.at), own })), box = shuts && boxFor(shuts);
    return box && (await works(box, anew)) ? box : null;
  }
  // Not a tab of its own, as on the Mac: it stands under the first one, and ends when that one's terminal does, or its own agent. Nor is it kept:
  // the engine would start it again without its box.
  under({ one, box }) {
    if (!box?.length) throw new Error("a second opinion without its box");
    return { labels: { [SECOND]: "second" }, parent: one.t.id, box, keep: false };
  }
  // The first one ended in the very moment: the engine takes it as a parent while it's listed, and would never end this one.
  alone(p) {
    const { engine } = this.reads, { session, made } = fromOf(p.from), t = engine.terminals.get(session);
    return engine.state !== "running" || (t?.live && t.made === made) ? null : { why: "from", open: null };
  }

  // --- who the first one is ---

  // { t: its terminal while that's there, c: its conversation as ties.may() has it or null, ended, agent: which of the four or null, at: its folder,
  // from: as it stands in the signed text, source: what the new agent is told of it }, or null: it's gone.
  async first(def, { session, made, conv }) {
    const { engine, sessions, holds, history } = this.reads;
    await this.reads.ready();
    if (session && engine.state === "running") await engine.list(); // the engine doesn't tell of each program that ends in front
    const here = session && (await this.where(session, made)) === def.id, has = session ? engine.terminals.get(session) : null;
    if (!here && has?.made === made && engine.state === "running" && !this.gone(has)) return null; // it lives in another workspace by now
    const t = here ? has : null, ended = !t || this.gone(t);
    const held = ended ? conv : (await holds.now(t.id, t.made)).conv, c = held ? await this.goesOn.may(held) : null;
    if (ended && !c?.ws.includes(def.id)) return null;
    if (c && !c.row) { await history.one({ conv: c.conv }); if (ended) throw busy(); }
    const path = c?.row?.file ?? c?.file ?? null, there = path ? await isThere(path) : null;
    if (there === undefined) throw busy();
    const file = there ? path : null, at = ended ? c.row.folder : t.folder;
    if (ended && !named(file)) return null; // what was said can't be read any more
    const agent = c?.agent ?? kindOf(t), rec = ended ? null : sessions.by.get(def.id)?.find((r) => r.id === t.id && r.made === t.made);
    const titled = c?.row?.title || c?.row?.first || "";
    return {
      t, c, file, ended, agent, at, from: `${session ?? "-"} ${made} ${(ended ? conv : c?.conv) ?? "-"}`,
      source: { name: lineOf(rec?.name || (typedLine(titled) ?? titled)), program: programName(agent) ?? lineOf(rec?.app ?? ""), ...(!ended && { address: t.id }), ...(named(file) && { file }), cwd: named(at && ((await told(ask("real", at))) || at)) },
    };
  }
  // No agent works in it: it ended, its shell is in front again, or it's a plain terminal.
  gone(t) { return !t.live || atShell(t) || !(t.coder || t.status?.state); }
  // The workspace a session is in now, or null.
  async where(session, made) {
    for (let i = 0; i < TRIES; i++) {
      const s = this.reads.sessions.at(session, made);
      if (s !== undefined) return s?.ws ?? null;
      await this.reads.ready();
    }
    throw busy();
  }
  // Its folder as goeson.js place() has it, or null: it isn't there, or isn't one of this workspace's.
  async place(def, folder) {
    const at = folder ? await told(ask("real", folder)) : null, there = at && await isThere(at);
    if (at === undefined || there === undefined) throw busy();
    if (!there?.isDirectory()) return null;
    const place = await this.goesOn.place([def.id], at);
    if (place.why === "reading") throw busy();
    return place.key ? place : null;
  }

  // --- what can be started ---

  // Of all that `starts` has those that take a first message as it's written: [{ row, command }].
  async rows(def, at, look = new Look()) {
    const all = await this.starts.all(def, at, look);
    return all.filter(({ row, command }) => row.task === "first" && !(row.kind === "preset" && LAUNCHED.includes(row.app) && !launched(command("", "", "").argv))).map((x) => ({ ...x, row: { ...x.row, pics: false } }));
  }
  // One beside its conversation, as start.js wants it, or { why }. A helper's isn't gone on with from History, as in `goes_on`.
  async beside(def, { t, c, file }, look) {
    const { row } = c ?? {};
    if (t?.live && t.labels[SECOND] === "second") return { why: "from" }; // a fork of it would have no box
    if (!row || !file || c.conv.includes("/") || !forkArgv({ kind: c.agent, session: c.id, file })) return { why: "from" };
    if (!t && (row.helper || row.sub || row.parent || c.by?.who === "agent")) return { why: "from" };
    await look.mark(`${this.appHome}/shared.json`);
    const entry = await this.goesOn.entry(c.agent, look);
    if (!entry) return { why: "who" };
    const place = await this.place(def, row.folder);
    if (!place) return { why: "place" };
    const f = await this.goesOn.what(c, entry, place.at, look, ({ id, words }) => forkArgv({ kind: c.agent, session: id, file, cmd: words }));
    return { ...f, row: { who: c.conv, ...f.row }, place, seen: this.seen("fork", place) };
  }
}
