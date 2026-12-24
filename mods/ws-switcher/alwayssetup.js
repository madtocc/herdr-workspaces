// Setting an always-on agent up by chat: the store's side (setupfacts.js has the rules, always.js the agents). It alone
// writes ~/.herdr/always-on/<ws>/<agent>/setup.json, under the workspace's lock and as a compare-and-swap.
//
//   create   the first message makes the agent, in Setup, and becomes the first of its conversation
//   answer   one message: a press or typed answer to the open question in code, anything else by one isolated, tool-free
//            turn on the agent's engine and account. It gets the person's own messages and the setup, nothing a source
//            returned. The answer and the setup it changes are saved together, or neither (cancelled meanwhile, failed).
//            A question about the day isn't answered here: it goes on to the turn that has the report (alwaysrun.js)
//   work     beside the conversation: names looked up on their row's own account (connectors/cli.js browse, and talks for the
//            DM with a person it found; a Slack token by its reader's --browse; a file by whether it's there), and each
//            finished row built and pinned as it would run, so the screen shows exactly what a press approves
//   change   an edit by hand, and Discard
//   commit   the one press: every read built and pinned again and compared with what was shown; then the watch, the
//            sources, their approvals and trial in one write of agents.json, or nothing and what changed. An agent that
//            runs already goes on with its saved setup until this, and keeps its mode, its pause and every read nobody changed
import { newAgent, newWatch, addAgent, takenIds, parseAgentsFile, agentsPath, DAILY_TURNS, chatInDir, chatPath, parseChat, chatBelongs, giveAnswer, parseEngineOutput, blockerOf, CHAT_TEXT_MAX,
  pinSource, pinUsable, sourceIdentity, approveSource, toApprove, isApproved, runsChecks, plainId, configName, withConfigVersion, freeSourceId, localIso } from "./alwaysfacts.js";
import { DIR as CONNECTORS_DIR, parseConnections, REGRANT } from "./connfacts.js";
import * as SF from "./setupfacts.js";

const RUN_STALE_MS = 270e3; // a lookup left running by a window that closed is asked again (cli.js browse ends in four minutes)
const LOOKUPS_AT_ONCE = 3;
// A service that lists everything a page at a time is read on until the name is settled, this many pages or this long at most.
const PAGES = { github: 50, googlecalendar: 4, gmail: 6 }, LIST_MS = 180e3;
const TOO_LONG = "That's over 4,000 characters: say it shorter";
// The DMs a Slack token lists, by the name and handle of who each is with.
const tokenDms = (j) => (j.channels ?? []).filter((c) => c.kind === "dm").map((c) => { const u = (j.users ?? []).find((x) => x.id === c.user); return { id: c.id, name: u?.name ?? "", displayName: u?.displayName ?? String(c.name).replace(/^DM: /, "") }; });
const clock = (t, now) => { const x = localIso(t), day = localIso(now).slice(0, 10); return x.slice(0, 10) === day ? x.slice(11, 16) : `${x.slice(0, 10)} ${x.slice(11, 16)}`; };

export class AlwaysSetup {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.me = `${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; // this window's mark on a lookup it runs
    this.offs = new Map();    // messages being answered here: how a Cancel lets go of one
    this.working = new Map(); // agents whose rows are being worked on: whether to look once more after
    this.bad = new Map();     // rows that couldn't be built: tried again now and then
    this.sums = new Map();    // replies being worked out: one still here at the next tick was cut off
  }
  attach(run) {
    if (run.onSetup) return;
    run.onSetup = (a, req, opts) => this.answer(a, req, opts);
    run.onCancel = (a, id) => this.offs.get(`${a.ws}/${a.id}/${id}`)?.();
  }
  // The ids its drafted rows hold, and the ones Undo would bring back: taken, wherever a source gets one.
  async drafted(a) { const { file } = await this.load(a, []); return SF.setupBelongs(a, file) ? [...file.reads, ...(file.undo?.reads ?? [])].map((r) => r.sid).filter(Boolean) : []; }
  async conns(ws) { return parseConnections(await this.store.read(`${this.store.home()}/${CONNECTORS_DIR}/${ws}/connections.json`)).file?.connections ?? []; }
  async load(a, conns = null) {
    const path = SF.setupPath(this.store.home(), a), text = await this.store.read(path), file = SF.parseSetup(text);
    return { path, text, file, setup: SF.setupOf(a, file, conns ?? (await this.conns(a.ws))) };
  }
  // How the setup stands, for the agents list; and its rows worked on when they wait for Herdr.
  async brief(a, conns) {
    const { file, setup } = await this.load(a, conns);
    if (!SF.setupBelongs(a, file)) return null;
    if (this.todo(a, setup, conns)) this.work(a).catch((e) => console.log(`always-on setup: ${String(e?.message ?? e)}`));
    return SF.setupBrief(setup, { conns, a });
  }

  // The setup changed by fn(setup, agent), the workspace's lock held already. fn gives the next setup, or the same for no
  // change. person: a change someone made (what the last press found different is no longer news).
  async editHeld(ws, agentId, fn, { person = true } = {}) {
    const a = await this.store.agentOf(ws, agentId);
    const { path, text, file, setup } = await this.load(a);
    if (file?.corrupt) throw new Error(`Its setup file is damaged (${file.corrupt}): it was left as it is`);
    const next = await fn(setup, a);
    if (next === setup || JSON.stringify(next) === JSON.stringify(setup)) return setup;
    const out = { ...next, gen: a.gen, rev: setup.rev + 1, ...(person ? { changed: [] } : {}) };
    // Undo of a Discard goes with the next change.
    if (out.undo && out.undo === setup.undo && ["draft", "reads", "dropped"].some((k) => JSON.stringify(out[k]) !== JSON.stringify(setup[k]))) delete out.undo;
    await this.store.writeTextFile(path, SF.serializeSetup(out), text);
    await this.store.exec("chmod", ["600", path]).catch(() => {});
    return out;
  }
  edit(ws, agentId, fn, opts) { return this.store.locked(ws, () => this.editHeld(ws, agentId, fn, opts)); }

  // --- asked by the screen, the lock held (always.js act) ---

  async create(ws, ask) {
    if (!plainId(String(ask.id ?? ""))) throw new Error("No message");
    const store = this.store, x = await store.handed(SF.newInPath(store.home(), ws, ask.id));
    const text = String(x.text ?? "").trim();
    if (!text) throw new Error("Say what it should watch first");
    if (text.length > CHAT_TEXT_MAX) throw new Error(TOO_LONG);
    const file = parseAgentsFile(await store.read(agentsPath(store.home(), ws))), e = x.engine ?? {};
    const a = newAgent({ ws, name: SF.NEW_NAME, provider: e.provider ?? "claude", model: e.model ?? null, effort: e.effort ?? null, account: e.account ?? null, taken: takenIds(file) });
    Object.assign(a, { watches: [newWatch({ instruction: "" })], sources: [], dailyTurns: DAILY_TURNS });
    // Its message first, then the agent: one that couldn't be saved leaves nothing that runs or shows.
    const inbox = chatInDir(store.home(), a);
    await store.exec("mkdir", ["-p", "-m", "700", inbox]);
    await store.writeTextFile(`${inbox}/${ask.id}.json`, JSON.stringify({ id: ask.id, kind: "setup", text, at: this.now() }), null);
    try { return await store.editAgents(ws, (f) => ({ next: addAgent(f, a), out: { agent: a.id } })); }
    catch (err) { await store.exec("rm", ["-f", `${inbox}/${ask.id}.json`]).catch(() => {}); throw err; }
  }

  // { op: "field", field, value, was } | { op: "pick", read?, pick } | { op: "drop", read } | { op: "keep", source } (taken out,
  // put back) | { op: "again", read, want } | { op: "discard", rev } (a running agent's waiting change, as it was shown)
  async change(ws, ask) {
    if (!plainId(String(ask.id ?? "")) || !plainId(String(ask.agent ?? ""))) throw new Error("No change");
    const x = await this.store.handed(SF.setupInPath(this.store.home(), { ws, id: ask.agent }, ask.id));
    let refused = null;
    const next = await this.editHeld(ws, ask.agent, (s, a) => {
      if (x.op === "field") {
        const r = SF.editField(s, { field: x.field, value: x.value, was: x.was, now: this.now() });
        if (!r.ok) { refused = r; return s; }
        return r.over ? { ...r.setup, over: [...(r.setup.over ?? []), r.over].slice(-20) } : r.setup;
      }
      if (x.op === "pick" && x.pick && typeof x.pick === "object") return SF.settled(SF.pickRead(s, x.read ?? null, x.pick), a);
      if (x.op === "drop") return SF.takeOut(s, x.read);
      if (x.op === "keep") return SF.putBack(s, x.source);
      if (x.op === "again") return SF.lookAgain(s, x.read, x.want);
      if (x.op === "discard") {
        if (!runsChecks(a)) throw new Error("There's nothing saved to go back to");
        const typed = x.typed && typeof x.typed === "object" && Object.keys(x.typed).length ? x.typed : null;
        // Nothing waits (a second press, another window's): what Undo brings back stays what it was.
        if (!typed && !SF.changesOf(s, a).own) return s;
        if (x.rev !== s.rev) throw new Error("It changed since you opened this, so nothing was discarded. Look again.");
        return SF.discarded(s, a, typed);
      }
      if (x.op === "undo") {
        if (!s.undo || x.rev !== s.rev) throw new Error("It changed since, so there's nothing to undo.");
        return SF.restored(s, this.now());
      }
      throw new Error("That can't be changed here");
    });
    if (x.op === "discard") await this.sweep(await this.store.agentOf(ws, ask.agent)).catch(() => {});
    if (refused) return { ok: false, error: refused.error, ...(refused.conflict ? { conflict: refused.conflict } : {}) };
    return { agent: ask.agent, rev: next.rev };
  }

  // Renamed from the Agents list: the drafted name follows, so neither overwrites the other.
  async renamed(ws, agentId) {
    const a = await this.store.agentOf(ws, agentId), { file } = await this.load(a);
    if (!SF.setupBelongs(a, file) || !file.draft) return;
    await this.editHeld(ws, agentId, (s) => ({ ...s, base: { ...s.base, name: a.name }, draft: { ...s.draft, name: a.name, named: true } }));
  }

  // The press. What was shown (setupfacts shownOf, and whether it ran already) comes in the private file; { started }, { saved }
  // (it ran already) or { changed: how many }.
  async commit(ws, ask) {
    if (!plainId(String(ask.id ?? "")) || !plainId(String(ask.agent ?? ""))) throw new Error("Nothing was shown");
    const store = this.store, { shown, running = false } = await store.handed(SF.setupInPath(store.home(), { ws, id: ask.agent }, ask.id));
    const a = await store.agentOf(ws, ask.agent);
    if (runsChecks(a) !== running) throw new Error(running ? "It isn't running any more: nothing was saved" : "Its trial is started already");
    const none = running ? "Nothing was saved." : "Nothing was approved.";
    const conns = await this.conns(ws), { file, setup: s } = await this.load(a, conns);
    if (file?.corrupt) throw new Error(`Its setup file is damaged (${file.corrupt}). ${none}`);
    const chat = parseChat(await store.read(chatPath(store.home(), a)));
    const why = SF.readyWhy(s, { conns, answering: chatBelongs(a, chat) && chat.pending.some((id) => chat.turns.find((t) => t.id === id)?.kind === "setup"), now: this.now(), a });
    if (why) throw new Error(`${none} ${why}`);
    const built = {}, reads = {};
    for (const r of s.reads) {
      const b = await this.build(a, s, r), saved = (a.sources ?? []).find((x) => x.id === r.sid);
      // A running agent's read that can't be pinned now stays as it's saved (it isn't read either): not this change's business.
      if (b.bad && running && !r.pick && saved) { built[r.id] = { source: saved, as: "saved" }; reads[r.id] = { identity: null, title: saved.title }; continue; }
      if (b.bad) { await this.editHeld(ws, a.id, (x) => ({ ...x, reads: x.reads.map((y) => (y.id === r.id && y.pick ? { ...y, ready: null, bad: b.bad } : y)) })); throw new Error(`${none} ${b.bad}`); }
      built[r.id] = b;
      reads[r.id] = { identity: sourceIdentity(b.source, b.pin), title: b.source.title };
    }
    // What was drafted here and saved elsewhere since: said once, then this page's is what's saved.
    const now = SF.savedDraft(a), clash = file?.draft ? SF.clashing(s, a) : [];
    const outside = clash.map((k) => { const w = SF.fieldWords(k, now); return `${SF.fieldName(k)} changed outside this page too${w ? ` (saved there: ${w})` : ""}. ${running ? "Saving" : "Approving"} uses what this page shows.`; });
    const ids = s.reads.map((r) => built[r.id].source.id);
    if (new Set(ids).size < ids.length) throw new Error(`${none} ${SF.TWICE}`);
    const changed = [...outside, ...SF.changedSince(shown, { setup: s, reads })].slice(0, 12);
    if (changed.length) {
      await this.editHeld(ws, a.id, (x) => ({ ...x, base: now, changed, reads: x.reads.map((r) => (r.pick ? { ...r, sid: built[r.id].source.id, ready: this.readyOf(built[r.id]) } : r)) }), { person: false });
      return { agent: a.id, changed: changed.length };
    }
    const next = SF.committed(a, s, built, { approve: approveSource, watch: a.watches?.[0] ?? newWatch({ instruction: "" }), now: this.now() });
    const was = store.engine(a, "sorting");
    await store.editAgent(ws, a.id, () => next);
    if (running) await store.retryIfSortingChanged(next, was);
    // Saved: the rest only tidies up, and nothing waits on it.
    const path = SF.setupPath(store.home(), a);
    await store.writeTextFile(path, SF.serializeSetup(SF.afterCommit(next, s)), await store.read(path)).catch(() => {});
    await this.sweep(next).catch(() => {});
    return { agent: a.id, ...(running ? { saved: true } : { started: true }) };
  }

  // --- the rows ---

  // A row as Herdr would run it: { source, pin }, or { bad: why not }. A picked one's config is written under a name of its
  // own for what it says, so nothing an approved source reads is touched and the same choices always give the same command.
  async build(a, s, r) {
    const store = this.store, old = (a.sources ?? []).find((x) => x.id === r.sid) ?? null;
    try {
      let source = old;
      if (r.pick) {
        const taken = new Set([...(a.sources ?? []).map((x) => x.id), ...s.reads.filter((x) => x.id !== r.id).map((x) => x.sid).filter(Boolean)]);
        const conn = r.pick.connection ? (await this.conns(a.ws)).find((c) => c.id === r.pick.connection) : null;
        const id = r.sid ?? freeSourceId({ ...r.pick, teamName: conn?.name ?? r.pick.teamName }, taken);
        const got = store.isBuiltIn(r.pick.kind) ? await store.sourceFrom(a.ws, a, r.pick, id) : { source: store.ownSource(r.pick, id), config: null };
        source = old ? { ...got.source, limit: old.limit } : got.source;
        if (got.config) { source = withConfigVersion(source, `r${SF.hashOf(got.config)}`); await store.writeConfig(a, source, got.config); }
      }
      if (!source) return { bad: "It isn't there any more. Take it out, or pick it again." };
      const pin = await pinSource(store.exec, source);
      if (!pinUsable(pin)) return { bad: pin.startsWith("missing") ? "The program that reads it isn't on this Mac." : `Its command can't be approved. ${pin.replace(/^unpinnable: /, "")}` };
      return { source: r.pick ? source : toApprove(source, pin), pin };
    } catch (e) { const m = String(e?.message ?? e); return { bad: `${m}${/[.!?]$/.test(m) ? "" : "."}` }; }
  }
  readyOf(b) { return { source: b.source, pin: b.pin, identity: sourceIdentity(b.source, b.pin) }; }
  complete(r, conns) { return Boolean(r.pick) && SF.rowWhy({ ...r, bad: null, ready: {} }, conns) == null; }
  stale(s) { return s.reads.some((r) => (r.wants ?? []).some((w) => w.run && w.run !== this.me && this.now() - (w.at ?? 0) > RUN_STALE_MS)); }
  triedAt(a, r) { return this.bad.get(`${a.ws}/${a.id}/${r.id}`) ?? 0; }
  unbuilt(a, s, conns) { return s.reads.filter((r) => this.complete(r, conns) && !r.ready && (!r.bad || this.now() - this.triedAt(a, r) > 30e3)); }
  todo(a, s, conns) { return this.stale(s) || Boolean(SF.nextLookup(s, conns)) || this.unbuilt(a, s, conns).length > 0; }

  async work(a) {
    const key = `${a.ws}/${a.id}`;
    if (this.working.has(key)) { this.working.set(key, true); return; }
    this.working.set(key, false);
    try {
      for (let i = 0; i < 40; i++) {
        const conns = await this.conns(a.ws), { setup } = await this.load(a, conns);
        if (this.stale(setup)) { await this.edit(a.ws, a.id, (s) => SF.freeLookups(s, this.me), { person: false }); continue; }
        // The names to look up, a few at once, each marked as this window's first.
        const jobs = [];
        if (SF.nextLookup(setup, conns)) await this.edit(a.ws, a.id, (s) => {
          let next = s;
          for (let l; jobs.length < LOOKUPS_AT_ONCE && (l = SF.nextLookup(next, conns)); ) { jobs.push(l); next = SF.markLookup(next, l, this.me, this.now()); }
          return next;
        }, { person: false });
        if (jobs.length) {
          await Promise.all(jobs.map(async (l) => {
            const found = await this.lookup(a.ws, l, a.id);
            await this.edit(a.ws, a.id, (s) => SF.takeLookup(s, l, this.me, found).setup, { person: false });
          }));
          continue;
        }
        if (this.unbuilt(a, setup, conns).length) {
          let moved = false;
          await this.edit(a.ws, a.id, async (s) => {
            let next = s;
            for (const r of this.unbuilt(a, s, conns)) {
              const b = await this.build(a, next, r);
              if (b.bad) this.bad.set(`${a.ws}/${a.id}/${r.id}`, this.now());
              if (b.bad !== r.bad) moved = true;
              next = { ...next, reads: next.reads.map((x) => (x.id !== r.id ? x : b.bad ? { ...x, bad: b.bad } : { ...x, sid: b.source.id, bad: null, ready: this.readyOf(b) })) };
            }
            return next;
          }, { person: false });
          if (moved) continue;
        }
        if (!this.working.get(key)) break;
        this.working.set(key, false);
      }
    } finally { this.working.delete(key); }
  }

  // One name looked up on the row's account, and only there: what matchName makes of the answer, or why there's none.
  async lookup(ws, l, agent = null) {
    if (l.as === "file") return this.fileAt(l.name);
    if (l.who) return this.dmOf(ws, l, agent);
    const a = SF.READS[l.service].as[l.as], until = this.now() + LIST_MS, whole = Boolean(a.whole || l.secret), list = [];
    const listOf = (j, as) => (l.secret && as === "dm" ? tokenDms(j) : j[SF.READS[l.service].as[as].list] ?? []), isDm = (found, as) => (found.state === "done" && as === "dm" && !l.secret ? { ...found, state: "who" } : found);
    for (let after = null, page = 1; ; page++) {
      const j = await (l.secret ? this.tokenNames(ws, l) : this.names(ws, l, after, agent));
      const c = l.secret ? null : (await this.conns(ws)).find((x) => x.id === l.connection), held = Boolean(c) && c.status !== "connected";
      if (!j?.ok) return { state: "failed", why: j?.error ?? "The lookup failed.", held };
      if (!l.secret && !c) return { state: "failed", why: "That account isn't in this workspace any more." };
      const same = l.secret ? !l.team || j.team === l.team : (l.service !== "slack" || j.team === c.identity.team) && j.me?.id === c.identity.user;
      if (!same) return { state: "failed", why: `${c?.name ?? l.secret} answered as another account, so nothing it listed is used.`, held };
      // Slack may search people and not channels, or the other way round: not found then isn't "not there".
      if (j.missed && (a.list === "users") === (j.missed.what === "people")) return { state: "failed", why: `Slack ${j.missed.why === "no_permission" ? "doesn't let this account search" : "couldn't search"} ${j.missed.what}${j.missed.why === "no_permission" ? `. ${REGRANT.slack}.` : " just now."}` };
      list.push(...listOf(j, l.as));
      // Slack answers people and channels at once, and says which of the two has more.
      const more = Boolean(j.moreOf?.[a.list] ?? j.more), found = SF.matchName(l, l.name, list, { more, whole });
      after = j.next ?? null;
      // On a connected account the person comes first, and the DM with them is looked up next.
      if (found.state === "done") return isDm(found, l.as);
      // Nobody said which it is ("launch") and none of the first kind is called that: it's what the other kind has by that name. Somebody
      // called nearly that is asked about first.
      if (l.either && !found.exact && (l.as === "channel" || !found.options.some((o) => SF.plainName(o.name).includes(SF.plainName(l.name))))) {
        const as = l.as === "dm" ? "channel" : "dm", other = SF.matchName({ ...l, as }, l.name, listOf(j, as), { more: Boolean(j.moreOf?.[SF.READS.slack.as[as].list]), whole });
        if (other.state === "done" || other.exact) return { ...isDm(other, as), as };
      }
      if (!more || !after || page >= (PAGES[l.service] ?? 1) || this.now() > until) return found;
    }
  }
  // The DM with a person found on the row's account: its own id, which Slack alone knows (no message is read).
  async dmOf(ws, l, agent = null) {
    const j = await this.connector(ws, l, "talks", ["--ids", l.who], agent), c = (await this.conns(ws)).find((x) => x.id === l.connection), mine = (x) => x?.ask === l.who;
    if (!j?.ok) return { state: "failed", why: j?.error ?? "The lookup failed.", held: Boolean(c) && c.status !== "connected" };
    if (!c) return { state: "failed", why: "That account isn't in this workspace any more." };
    const dm = (j.talks ?? []).find((x) => mine(x) && x.kind === "dm"), why = (j.missing ?? []).find(mine)?.why;
    return dm ? { state: "done", id: dm.id, name: l.label, who: l.who } : why === "not_found" ? { state: "none" }
      : { state: "failed", why: why === "no_permission" ? `Slack doesn't let this account open it. ${REGRANT.slack}.` : "Slack couldn't check it just now." };
  }
  // The names a connected account lists (Slack's: those matching), one page.
  names(ws, l, after, agent = null) { return this.connector(ws, l, "browse", [...(l.service === "slack" ? ["--query", SF.plainName(l.name)] : []), ...(after ? ["--after", after] : [])], agent); }
  // agent: the id of the one whose setup searches, so that what it used counts for it, and at once.
  async connector(ws, l, op, args, agent = null) {
    const store = this.store, cli = `${store.modsRoot()}/ws-switcher/connectors/cli.js`;
    try {
      const r = await store.exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", cli, op, "--ws", ws, "--connection", l.connection, ...args, ...(agent ? ["--agent", agent] : [])], { timeout: 240000 });
      return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop());
    } catch (e) { return { ok: false, error: /took longer/.test(String(e?.message ?? e)) ? "It took over 4 minutes and was stopped." : "The lookup gave no answer." }; }
    finally { if (agent) await store.searched(ws, agent); }
  }
  // The same for a Slack token from Secrets: its reader's own list, the token handed over by herdr-ws-secret and never seen here.
  async tokenNames(ws, l) {
    const mods = this.store.modsRoot();
    const r = await this.store.exec(`${mods}/ws-switcher/bin/herdr-ws-secret`, ["run", "--workspace", ws, "--timeout", "20", "--env", `SLACK_TOKEN=${l.secret}`, "--", "node", `${mods}/ws-switcher/always/slack-read.mjs`, "--browse"], { timeout: 30000 }).catch(() => null);
    if (r?.code === 125) return { ok: false, error: `Secrets couldn't hand over ${l.secret}.` };
    try { return JSON.parse(String(r?.stdout ?? "").trim()); } catch { return { ok: false, error: "Slack couldn't be read with that token." }; }
  }
  // A file by the path the person typed: its real path when it's there, else the row asks.
  async fileAt(name) {
    const path = String(name).replace(/^~(?=\/)/, this.store.home());
    const r = await this.store.exec("sh", ["-c", 'test -f "$1" && realpath "$1"', "sh", path]).catch(() => null), real = String(r?.stdout ?? "").trim();
    return r?.code === 0 && real.startsWith("/") && !real.includes("\n") ? { state: "done", id: real, name } : { state: "ask", options: [] };
  }

  // The configs nothing names any more, once a source is saved or gone.
  async sweep(a) {
    const { file, setup } = await this.load(a), dir = this.store.agentDir(a);
    if (file?.corrupt) return; // what it still names can't be known
    const keep = new Set([...(a.sources ?? []), ...setup.reads.map((r) => r.ready?.source).filter(Boolean)].map(configName).filter(Boolean));
    const ls = await this.store.exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1 | grep "^src-.*\\.json$"', "sh", dir]).catch(() => ({ stdout: "" }));
    const old = String(ls.stdout ?? "").split("\n").filter((n) => /^src-[A-Za-z0-9._-]+\.json$/.test(n) && !keep.has(n));
    if (old.length) await this.store.exec("rm", ["-f", ...old.map((n) => `${dir}/${n}`)]).catch(() => {});
  }

  // --- the conversation ---

  // One message answered (AlwaysRunner chatAnswer marked it as running). true: it asks about the day, and nothing is answered
  // or changed yet: the turn that has the report does that. report: whether there is one.
  // The assistant's (assistchat.js): req.alone, its message goes in by itself, without the ones before it; req.say(conversation,
  // turn) puts the answer in the conversation, with what else the message asked for.
  async answer(a, req, { report = false } = {}) {
    const run = this.store.runner(), key = `${a.ws}/${a.id}/${req.id}`;
    const off = new Promise((res) => this.offs.set(key, () => res(null)));
    try {
      const conns = await this.conns(a.ws), { file, setup } = await this.load(a, conns);
      // Its reply is in the setup already: Herdr closed between the two writes.
      if (setup.applied?.id === req.id) return await this.finish(a, req, null, setup.applied.turn);
      if (file?.corrupt) return await this.finish(a, req, null, { error: "This agent's setup file is damaged, so nothing was changed." });
      const s = SF.opened(setup, a), open = SF.openAsk(setup, conns);
      // A typed answer counts only for the question that was on screen when it was sent.
      const ask = req.pick || (open && req.on === SF.askKey(open)) ? open : null;
      const ids = req.pick ? (ask?.id === req.pick.ask ? req.pick.ids : []) : SF.typedAnswer(ask, req.text);
      if (ids) return await this.finish(a, req, (x, cs) => {
        const r = SF.answerAsk(x, SF.openAsk(x, cs), ids);
        if (!r.ok) return { setup: x, text: "That question changed meanwhile, so nothing was picked. Please answer the one that's open now." };
        return { setup: r.setup, text: ask.kind === "connect" ? `OK, it goes on without ${SF.readName(x.reads.find((y) => y.id === ask.read).service)}. You can add it later with Add something to read, in its setup.` : this.said(r.setup, ask.read, cs) };
      });
      const turns = req.alone ? [{ id: req.id, role: "me", kind: "setup", text: req.text }] : parseChat(await this.store.read(chatPath(this.store.home(), a))).turns;
      const said = SF.personSaid(turns, req.id), base = s.draft.instruction;
      // One that runs answers on what it's saved with, as its checks do; a model picked for later waits with the rest.
      const running = runsChecks(a), pins = new Map();
      for (const x of running ? a.sources ?? [] : []) pins.set(x.id, isApproved(x, await this.store.scriptHash(x)));
      const asked = run.model(running ? a : { ...a, ...s.draft.engine }, SF.setupPrompt({ setup: s, conns, turns, request: req, ask, now: this.now(), running, report, alone: req.alone === true }),
        { work: "writing", kind: "setup", schema: SF.SETUP_SCHEMA, file: `.setup-${SF.hashOf(req.id)}.txt`, what: "reply" }).catch(() => ({ ok: false, error: "", kind: "failed" }));
      const r = await Promise.race([asked, off]);
      if (!r) return; // cancelled: whatever comes later changes nothing
      const got = this.readAnswer(r, running);
      if (got.error) return await this.finish(a, req, null, got);
      const work = (x, cs, agent) => {
        this.sums.set(key, { a, req });
        try { return SF.applyReply(SF.opened(x, agent), got.answer, { conns: cs, base, said, id: req.id, ask, a: agent, approved: (src) => pins.get(src?.id) !== false, alone: req.alone === true }); } finally { this.sums.delete(key); }
      };
      try { work(setup, conns, a); } catch { /* finish meets it too, and says it */ } // once before the locks: cut off here it holds none, and what it found out about the names is kept
      return await this.finish(a, req, (x, cs, agent) => { const next = work(x, cs, agent); return { ...next, day: report && next.day }; });
    } finally { this.offs.delete(key); }
  }
  // Herdr stops a call that takes over half a second (a long chat on a very busy computer), and nothing after it runs, not
  // even a finally: the reply worked out then is still in sums at the next tick. Its message is answered with that, so the
  // conversation doesn't wait on it for good.
  cutOff() {
    for (const [key, { a, req }] of this.sums) {
      this.sums.delete(key); this.offs.delete(key); this.store.chatting?.delete(`${a.ws}/${a.id}`);
      this.finish(a, req, null, { error: "Working the reply out took too long, so nothing was changed. Try again, or say it in fewer words." }).catch((e) => console.log(`always-on setup: ${String(e?.message ?? e)}`));
    }
  }
  // What a press or a typed answer settled, in Herdr's words.
  said(s, readId, conns) {
    const r = s.reads.find((x) => x.id === readId);
    if (SF.openAsk(s, conns) || !this.complete(r, conns)) return "Got it.";
    const w = SF.rowWords(r, { conns });
    return `Done. It reads ${w.say ?? `${w.main}: ${w.rest}.`}`;
  }
  // A turn's result: { answer }, or { error } in words that say what to do; nothing is changed by a failed one.
  readAnswer(r, running = true) {
    const SIGN = "The account this runs on is signed out. Sign in to it in Settings > Accounts, or pick another under Details, then try again.";
    const failed = (x) => (x.kind === "plan" ? `This account reached its plan's usage limit.${x.until ? ` It resets at ${clock(x.until, this.now())}.` : ""} You can fill in the setup by hand meanwhile, or pick another account under Details.`
      // One that isn't set up yet has its model under Details, not in the table.
      : x.kind === "model" ? `${running ? x.error : x.error.replace("change it in Setup", "pick another under Details")}. Nothing was changed.`
      : x.kind === "timeout" ? "No reply came in 2 minutes, so it was stopped. Nothing was changed."
        : x.kind === "access" ? (x.used === false && x.error ? `${x.error.replace(/[.]$/, "")}. Nothing was sent.` : SIGN) : "The reply failed. Nothing was changed.");
    if (!r.ok) return { error: failed(r) };
    const p = parseEngineOutput(r.provider, r.stdout, r.last);
    if (!p.ok) return { error: blockerOf(p.error) ? SIGN : "The reply couldn't be read. Nothing was changed." };
    const v = SF.setupAnswer(p.review);
    return v.ok ? { answer: v.answer } : { error: "The reply couldn't be read. Nothing was changed." };
  }
  // The answer and the setup it changes, saved together under the conversation's lock: a message cancelled meanwhile (it
  // isn't waiting any more) changes neither. fn(setup, conns, agent) gives { setup, text, note?, link? }, or { day: true } (true
  // is returned, the message left waiting as a question about the day); turn: an answer that changes nothing.
  async finish(a, req, fn, turn = null) {
    const conns = await this.conns(a.ws);
    let day = false;
    await this.store.runner().editChat(a, async (c) => {
      if (!c.pending.includes(req.id) || (c.running && c.running.id !== req.id)) return c;
      if (fn) {
        try {
          await this.edit(a.ws, a.id, (s, agent) => {
            const r = fn(s, conns, agent);
            if ((day = r.day === true)) return s;
            turn = { reply: r.text, note: r.note ?? null, link: r.link ?? null, ...(r.again ? { again: true } : {}) };
            return { ...SF.settled(r.setup, agent), applied: { id: req.id, turn } };
          });
        } catch (e) { turn = { error: `${String(e?.message ?? e).replace(/[.]$/, "")}.` }; }
      }
      return day ? { ...c, turns: c.turns.map((t) => (t.id === req.id ? { ...t, kind: "ask" } : t)) } : req.say ? req.say(c, turn) : giveAnswer(c, req.id, turn, this.now());
    });
    if (day) return true;
    this.work(a).catch((e) => console.log(`always-on setup: ${String(e?.message ?? e)}`));
  }
}
