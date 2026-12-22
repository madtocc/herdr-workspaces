// Setting an always-on agent up by chat: the store's side (setupfacts.js has the rules, always.js the agents). It alone
// writes ~/.herdr/always-on/<ws>/<agent>/setup.json, under the workspace's lock and as a compare-and-swap.
//
//   create   the first message makes the agent, in Setup, and becomes the first of its conversation
//   answer   one message: a press or typed answer to the open question in code, anything else by one isolated, tool-free
//            turn on the agent's engine and account. It gets the person's own messages and the setup, nothing a source
//            returned. The answer and the setup it changes are saved together, or neither (cancelled meanwhile, failed)
//   work     beside the conversation: names looked up on their row's own account (connectors/cli.js browse; a Slack token by
//            its reader's --browse; a file by whether it's there), and each
//            finished row built and pinned as it would run, so the screen shows exactly what a press approves
//   change   an edit by hand
//   commit   the one press: every read built and pinned again and compared with what was shown; then the watch, the
//            sources, their approvals and trial in one write of agents.json, or nothing and what changed
import { newAgent, newWatch, addAgent, takenIds, parseAgentsFile, agentsPath, DAILY_TURNS, chatInDir, chatPath, parseChat, chatBelongs, giveAnswer, parseEngineOutput, blockerOf, CHAT_TEXT_MAX,
  pinSource, pinUsable, sourceIdentity, approveSource, runsChecks, plainId, configName, withConfigVersion, freeSourceId, localIso } from "./alwaysfacts.js";
import { DIR as CONNECTORS_DIR, parseConnections, PICKS } from "./connfacts.js";
import * as SF from "./setupfacts.js";

const RUN_STALE_MS = 270e3; // a lookup left running by a window that closed is asked again (cli.js browse ends in four minutes)
const LOOKUPS_AT_ONCE = 3;
// A service that lists everything a page at a time is read on until the name is settled, this many pages or this long at most.
const PAGES = { github: 50, googlecalendar: 4, gmail: 6 }, LIST_MS = 180e3;
const TOO_LONG = "That's over 4,000 characters: say it shorter";
const clock = (t, now) => { const x = localIso(t), day = localIso(now).slice(0, 10); return x.slice(0, 10) === day ? x.slice(11, 16) : `${x.slice(0, 10)} ${x.slice(11, 16)}`; };

export class AlwaysSetup {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.me = `${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; // this window's mark on a lookup it runs
    this.offs = new Map();    // messages being answered here: how a Cancel lets go of one
    this.working = new Map(); // agents whose rows are being worked on: whether to look once more after
    this.bad = new Map();     // rows that couldn't be built: tried again now and then
  }
  attach(run) {
    if (run.onSetup) return;
    run.onSetup = (a, req) => this.answer(a, req);
    run.onCancel = (a, id) => this.offs.get(`${a.ws}/${a.id}/${id}`)?.();
  }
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
    return SF.setupBrief(setup, { conns });
  }

  // The setup changed by fn(setup, agent), the workspace's lock held already. fn gives the next setup, or the same for no
  // change. person: a change someone made (what the last press found different is no longer news).
  async editHeld(ws, agentId, fn, { person = true } = {}) {
    const a = await this.store.agentOf(ws, agentId);
    if (runsChecks(a)) throw new Error("It's started already: nothing was changed");
    const { path, text, file, setup } = await this.load(a);
    if (file?.corrupt) throw new Error(`Its setup file is damaged (${file.corrupt}): it was left as it is`);
    const next = await fn(setup, a);
    if (next === setup || JSON.stringify(next) === JSON.stringify(setup)) return setup;
    const out = { ...next, gen: a.gen, rev: setup.rev + 1, ...(person ? { changed: [] } : {}) };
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

  // { op: "field", field, value, was } | { op: "pick", read?, pick } | { op: "drop", read } | { op: "again", read, want }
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
      if (x.op === "again") return SF.lookAgain(s, x.read, x.want);
      throw new Error("That can't be changed here");
    });
    if (refused) return { ok: false, error: refused.error, ...(refused.conflict ? { conflict: refused.conflict } : {}) };
    return { agent: ask.agent, rev: next.rev };
  }

  // Renamed from the Agents list: the drafted name follows, so neither overwrites the other.
  async renamed(ws, agentId) {
    const a = await this.store.agentOf(ws, agentId);
    if (runsChecks(a) || !SF.setupBelongs(a, (await this.load(a)).file)) return;
    await this.editHeld(ws, agentId, (s) => ({ ...s, base: SF.baseOf(a), draft: { ...s.draft, name: a.name, named: true } }));
  }

  // The press. What was shown (setupfacts shownOf) comes in the private file; { started } or { changed: how many }.
  async commit(ws, ask) {
    if (!plainId(String(ask.id ?? "")) || !plainId(String(ask.agent ?? ""))) throw new Error("Nothing was shown");
    const store = this.store, { shown } = await store.handed(SF.setupInPath(store.home(), { ws, id: ask.agent }, ask.id));
    const a = await store.agentOf(ws, ask.agent);
    if (runsChecks(a)) throw new Error("Its trial is started already");
    const conns = await this.conns(ws), { file, setup: s } = await this.load(a, conns);
    if (file?.corrupt) throw new Error(`Its setup file is damaged (${file.corrupt}): nothing was approved`);
    const chat = parseChat(await store.read(chatPath(store.home(), a)));
    const why = SF.readyWhy(s, { conns, answering: chatBelongs(a, chat) && chat.pending.some((id) => chat.turns.find((t) => t.id === id)?.kind === "setup"), now: this.now() });
    if (why) throw new Error(`Nothing was approved. ${why}`);
    const built = {}, reads = {};
    for (const r of s.reads) {
      const b = await this.build(a, s, r);
      if (b.bad) { await this.editHeld(ws, a.id, (x) => ({ ...x, reads: x.reads.map((y) => (y.id === r.id && y.pick ? { ...y, ready: null, bad: b.bad } : y)) })); throw new Error(`Nothing was approved. ${b.bad}`); }
      built[r.id] = b;
      reads[r.id] = { identity: sourceIdentity(b.source, b.pin), title: b.source.title };
    }
    const outside = file && s.base && s.base !== SF.baseOf(a);
    const changed = [...(outside ? ["Its saved setup was changed outside this page. Approving uses what this page shows."] : []), ...SF.changedSince(shown, { setup: s, reads })].slice(0, 12);
    if (changed.length) {
      await this.editHeld(ws, a.id, (x) => ({ ...x, base: SF.baseOf(a), changed, reads: x.reads.map((r) => (r.pick ? { ...r, sid: built[r.id].source.id, ready: this.readyOf(built[r.id]) } : r)) }), { person: false });
      return { agent: a.id, changed: changed.length };
    }
    const next = SF.committed(a, s, built, { approve: approveSource, watch: a.watches?.[0] ?? newWatch({ instruction: "" }), now: this.now() });
    await store.editAgent(ws, a.id, () => next);
    // Saved: the rest only tidies up, and nothing waits on it.
    const path = SF.setupPath(store.home(), a);
    await store.writeTextFile(path, SF.serializeSetup(SF.afterCommit(next, s)), await store.read(path)).catch(() => {});
    await this.sweep(next).catch(() => {});
    return { agent: a.id, started: true };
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
      return { source, pin };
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
            const found = await this.lookup(a.ws, l);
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
  async lookup(ws, l) {
    if (l.as === "file") return this.fileAt(l.name);
    const until = this.now() + LIST_MS, whole = Boolean(SF.READS[l.service].as[l.as].whole || l.secret), list = [];
    for (let after = null, page = 1; ; page++) {
      const j = await (l.secret ? this.tokenNames(ws, l) : this.names(ws, l, after));
      const c = l.secret ? null : (await this.conns(ws)).find((x) => x.id === l.connection), held = Boolean(c) && c.status !== "connected";
      if (!j?.ok) return { state: "failed", why: j?.error ?? "The lookup failed.", held };
      if (!l.secret && !c) return { state: "failed", why: "That account isn't in this workspace any more." };
      const same = l.secret ? !l.team || j.team === l.team : (l.service !== "slack" || j.team === c.identity.team) && j.me?.id === c.identity.user;
      if (!same) return { state: "failed", why: `${c?.name ?? l.secret} answered as another account, so nothing it listed is used.`, held };
      list.push(...(j[l.as === "person" ? "users" : PICKS[l.service].list] ?? []));
      const more = Boolean(j.more), found = SF.matchName(l, l.name, list, { more, whole });
      after = j.next ?? null;
      if (found.state === "done" || !more || !after || page >= (PAGES[l.service] ?? 1) || this.now() > until) return found;
    }
  }
  // The names a connected account lists (Slack's: those matching), one page: connectors/cli.js browse.
  async names(ws, l, after) {
    const store = this.store, cli = `${store.modsRoot()}/ws-switcher/connectors/cli.js`;
    try {
      const r = await store.exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", cli, "browse", "--ws", ws, "--connection", l.connection, ...(l.service === "slack" ? ["--query", SF.plainName(l.name)] : []), ...(after ? ["--after", after] : [])], { timeout: 240000 });
      return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop());
    } catch (e) { return { ok: false, error: /took longer/.test(String(e?.message ?? e)) ? "It took over 4 minutes and was stopped." : "The lookup gave no answer." }; }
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
    const s = runsChecks(a) ? null : (await this.load(a)).setup, dir = this.store.agentDir(a);
    const keep = new Set([...(a.sources ?? []), ...(s?.reads ?? []).map((r) => r.ready?.source).filter(Boolean)].map(configName).filter(Boolean));
    const ls = await this.store.exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1 | grep "^src-.*\\.json$"', "sh", dir]).catch(() => ({ stdout: "" }));
    const old = String(ls.stdout ?? "").split("\n").filter((n) => /^src-[A-Za-z0-9._-]+\.json$/.test(n) && !keep.has(n));
    if (old.length) await this.store.exec("rm", ["-f", ...old.map((n) => `${dir}/${n}`)]).catch(() => {});
  }

  // --- the conversation ---

  // One message answered (AlwaysRunner chatAnswer marked it as running).
  async answer(a, req) {
    const run = this.store.runner(), key = `${a.ws}/${a.id}/${req.id}`;
    const off = new Promise((res) => this.offs.set(key, () => res(null)));
    try {
      const conns = await this.conns(a.ws), { file, setup } = await this.load(a, conns);
      // Its reply is in the setup already: Herdr closed between the two writes.
      if (setup.applied?.id === req.id) return await this.finish(a, req, null, setup.applied.turn);
      if (file?.corrupt) return await this.finish(a, req, null, { error: "This agent's setup file is damaged, so nothing was changed." });
      const s = SF.opened(setup, a), ask = SF.openAsk(setup, conns);
      const ids = req.pick ? (ask?.id === req.pick.ask ? req.pick.ids : []) : SF.typedAnswer(ask, req.text);
      if (ids) return await this.finish(a, req, (x, cs) => {
        const r = SF.answerAsk(x, SF.openAsk(x, cs), ids);
        if (!r.ok) return { setup: x, text: "That question changed meanwhile, so nothing was picked. Please answer the one that's open now." };
        return { setup: r.setup, text: ask.kind === "connect" ? `OK, it goes on without ${SF.readName(x.reads.find((y) => y.id === ask.read).service)}. You can add it later with Add something to read, on the right.` : this.said(r.setup, ask.read, cs) };
      });
      const chat = parseChat(await this.store.read(chatPath(this.store.home(), a)));
      const said = SF.personSaid(chat.turns, req.id), base = s.draft.instruction;
      const asked = run.model({ ...a, ...s.draft.engine }, SF.setupPrompt({ setup: s, conns, turns: chat.turns, request: req, ask, now: this.now() }),
        { kind: "setup", schema: SF.SETUP_SCHEMA, file: `.setup-${SF.hashOf(req.id)}.txt`, what: "reply" }).catch(() => ({ ok: false, error: "", kind: "failed" }));
      const r = await Promise.race([asked, off]);
      if (!r) return; // cancelled: whatever comes later changes nothing
      const got = this.readAnswer(r);
      if (got.error) return await this.finish(a, req, null, got);
      await this.finish(a, req, (x, cs, agent) => SF.applyReply(SF.opened(x, agent), got.answer, { conns: cs, base, said, id: req.id, ask }));
    } finally { this.offs.delete(key); }
  }
  // What a press or a typed answer settled, in Herdr's words.
  said(s, readId, conns) {
    const r = s.reads.find((x) => x.id === readId);
    if (SF.openAsk(s, conns) || !this.complete(r, conns)) return "Got it.";
    const w = SF.rowWords(r, { conns });
    return `Done. It reads ${w.main}: ${w.rest}.`;
  }
  // A turn's result: { answer }, or { error } in words that say what to do; nothing is changed by a failed one.
  readAnswer(r) {
    const SIGN = "The account this runs on is signed out. Sign in to it in Settings > Accounts, or pick another under Details, then try again.";
    const failed = (x) => (x.kind === "plan" ? `This account reached its plan's usage limit.${x.until ? ` It resets at ${clock(x.until, this.now())}.` : ""} You can fill in the setup by hand meanwhile, or pick another account under Details.`
      : x.kind === "timeout" ? "No reply came in 2 minutes, so it was stopped. Nothing was changed."
        : x.kind === "access" ? (x.used === false && x.error ? `${x.error.replace(/[.]$/, "")}. Nothing was sent.` : SIGN) : "The reply failed. Nothing was changed.");
    if (!r.ok) return { error: failed(r) };
    const p = parseEngineOutput(r.provider, r.stdout, r.last);
    if (!p.ok) return { error: blockerOf(p.error) ? SIGN : "The reply couldn't be read. Nothing was changed." };
    const v = SF.setupAnswer(p.review);
    return v.ok ? { answer: v.answer } : { error: "The reply couldn't be read. Nothing was changed." };
  }
  // The answer and the setup it changes, saved together under the conversation's lock: a message cancelled meanwhile (it
  // isn't waiting any more) changes neither. fn(setup, conns, agent) gives { setup, text, note?, link? }; turn: an answer that
  // changes nothing.
  async finish(a, req, fn, turn = null) {
    const conns = await this.conns(a.ws);
    await this.store.runner().editChat(a, async (c) => {
      if (!c.pending.includes(req.id) || (c.running && c.running.id !== req.id)) return c;
      if (fn) {
        try {
          await this.edit(a.ws, a.id, (s, agent) => {
            const r = fn(s, conns, agent);
            turn = { reply: r.text, note: r.note ?? null, link: r.link ?? null };
            return { ...SF.settled(r.setup, agent), applied: { id: req.id, turn } };
          });
        } catch (e) { turn = { error: `${String(e?.message ?? e).replace(/[.]$/, "")}.` }; }
      }
      return giveAnswer(c, req.id, turn, this.now());
    });
    this.work(a).catch((e) => console.log(`always-on setup: ${String(e?.message ?? e)}`));
  }
}
