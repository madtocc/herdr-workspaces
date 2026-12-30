// Workspace connectors' store in the switcher (connfacts.js has the rules, connectors/cli.js does the work): reads
// ~/.herdr/connectors, publishes what the screens show in shared "workspaces.connectors", and does what Workspace
// settings > Connectors asks (shared "workspaces.connectors.ask", answered in "workspaces.connectors.answer"
// { [ask id]: { ok, error?, at, … } }):
//   accounts {}                        look at this Mac's Claude accounts again (each connector's state, no model turn)
//                                      and gh's logins (also done once by itself when nothing was ever looked at)
//   identify { ws, service, account | login, pending }   an identity read on that Claude account (GitHub: that gh login):
//                                      kept as pending in ws (never a connection) for the person to name and save, or cancel
//   add     { ws, pending, name, address? }   that identity saved as ws's connection (address: a Gmail account's own, picked
//                                      by the person when its sent mail comes from several)
//   cancel  { ws, pending }            dropped; nothing else in ws changes
//   check   { ws, connection, confirm? }   its identity read again: connected again, or what needs attention (confirm: the
//                                      Gmail senders shown, which the person says are still the same mailbox's)
//   rename  { ws, connection, name }
//   disconnect { ws, connection }      removed from ws at once (its connector stays authorized in claude.ai)
//   lookup-preview { ws, request, connection, who }   one-time lookups (connectors/lookup.js): the account the person picked
//                                      in the request's prompt, checked, and the asked resource found by name
//   lookup-answer  { ws, request, decision: allow | deny | dismiss | narrow, limit?, who }   the person's answer from that
//                                      prompt (the only way a request is answered); allow reads once and hands it back
// Requests (<ws>/requests.json) are published per workspace (no result, no account content). A new one is stamped with
// this window (its Herdr process, `boot`) and shown with a toast whose click opens its prompt; one whose requester
// went away or whose 10 minutes passed is ended by a sweep, reading nothing; one whose window is gone is shown by the next.
// Every operation is idempotent by its ids (pending, connection), so two windows doing one ask is harmless.
import { STORE_KEY, ASK_KEY, ANSWER_KEY, DIR, parseConnections, parseAccounts, wsView, plainWs, pendingId, connId, claudeAccountId, ghLogin, parseHolds,
  parseRequests, requestId, askWords, serviceOf, label, shownOf, parseMeasured } from "./connfacts.js";
import { drainAsks } from "./alwaysfacts.js";

const ANSWER_KEEP_MS = 60e3;
const RUN_WAIT_MS = 4 * 60e3; // an identity read, an account check or a request's name search: a few Claude starts

export class ConnectorStore {
  constructor({ home, exec, readTextFile, watchFolder, shared, setShared, appHome, notify = () => {}, who = () => null, where = () => undefined }) {
    Object.assign(this, { home, exec, readTextFile, watchFolder, shared, setShared, appHome, notify, who, where });
    this.boot = null; // this window's Herdr process, "<pid>@<start>": the requests it shows
    this.swept = new Map(); // ws -> when its requests were last swept
    this.sweeping = new Set();
    this.seen = drainAsks(shared(ASK_KEY), [], Date.now()).seen;
    this.checking = false; // looking at this Mac's accounts now
    this.lookedOnce = false;
    this.busy = false;
    this.due = []; // asks taken, waiting their turn
    this.loadedAt = 0;
  }
  root() { return `${this.home()}/${DIR}`; }
  async read(path) { try { return await this.readTextFile(path); } catch { return null; } }
  cli(args, timeout = 60e3) {
    return this.exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", `${this.appHome()}/mods/ws-switcher/connectors/cli.js`, ...args], { timeout })
      .then((r) => { try { return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop() || "null") ?? { ok: false, error: "No answer" }; } catch { return { ok: false, error: r.code === 127 ? "Node 20 or newer isn't on Herdr's PATH" : "The connector gave no answer" }; } })
      .catch((e) => ({ ok: false, error: /took longer/i.test(String(e?.message ?? e)) ? "The connector took too long" : "The connector couldn't start" }));
  }

  start(cx) {
    cx.spawn(async (cx) => {
      await this.exec("mkdir", ["-p", "-m", "700", this.root()]).catch(() => {});
      // This window's Herdr process (the parent of what exec starts) and its start time: a prompt it showed ends with it.
      const b = await this.exec("sh", ["-c", 'p=$PPID; printf "%s@%s" "$p" "$(/bin/ps -o lstart= -p "$p")"']).catch(() => null);
      const m = /^(\d+)@(.+)$/.exec(String(b?.stdout ?? "").trim());
      if (m) this.boot = `${m[1]}@${m[2].trim()}`;
      await this.load(cx);
      cx.notify();
      for (;;) {
        try { await this.watchFolder(this.root()); } catch { return; } // the 5 s tick reads it anyway
        await this.load(cx);
        cx.notify();
      }
    });
  }

  // Every workspace's connections and requests, and what the last look at this Mac's accounts found.
  async load(cx) {
    const defs = (this.shared("workspaces.defs") ?? []).filter((d) => d && !d.error && plainWs(d.id));
    const accounts = parseAccounts(await this.read(`${this.root()}/accounts.json`));
    // Reads waiting (holds.json): a Claude account's plan limit, and each connection's rate limit, with when they end.
    const holds = parseHolds(await this.read(`${this.root()}/holds.json`));
    const ws = {};
    for (const d of defs) {
      const r = parseConnections(await this.read(`${this.root()}/${d.id}/connections.json`));
      const v = wsView(r.file, r.error);
      const q = parseRequests(await this.read(`${this.root()}/${d.id}/requests.json`));
      v.requests = (q.file?.requests ?? []).map((x) => this.requestView(x));
      this.sweepSoon(d.id, q.file?.requests ?? [], cx);
      ws[d.id] = v;
    }
    // What the newest read runs used, per service (measured.json): Setup's estimate shows it.
    const measured = parseMeasured(await this.read(`${this.root()}/measured.json`)).services;
    this.setShared(STORE_KEY, { at: Date.now(), accounts, checking: this.checking, holds, measured, ws });
    this.loadedAt = Date.now();
    // Never looked at this Mac's accounts: once by itself (Claude started on each and stopped before any model turn).
    if (!accounts && !this.lookedOnce && cx) { this.lookedOnce = true; this.lookAccounts(cx); }
  }

  lookAccounts(cx) {
    if (this.checking) return Promise.resolve({ ok: true, already: true });
    this.checking = true;
    return new Promise((resolve) => cx.spawn(async (cx) => {
      const r = await this.cli(["status", "--refresh"], RUN_WAIT_MS);
      this.checking = false;
      await this.load(cx);
      cx.notify();
      resolve(r);
    }));
  }

  // Where a request's terminal really is, when that isn't the workspace its folder named: { id, name } for another workspace,
  // { id: null } for a terminal no space holds (its folder says nothing about its workspace, so it isn't asked), else null
  // (it is in this workspace, or the switcher can't tell yet: `where` answers undefined while it has no panes).
  away(x) {
    if (!x?.ws) return null;
    const at = this.where(x.terminal);
    if (at === undefined || at === x.ws) return null;
    if (at === null) return { id: null, name: null };
    return { id: at, name: label((this.shared("workspaces.defs") ?? []).find((d) => d?.id === at)?.name ?? at, 60) };
  }

  // What the prompt and Connectors show of a request: never a result, an account id or a payload.
  requestView(x) {
    return { id: x.id, agent: label(x.agent, 40), who: label(this.who(x.terminal) ?? x.who ?? "", 60) || null, terminal: x.terminal, service: x.service, op: x.op, in: label(x.in, 200),
      from: x.from ?? null, to: x.to ?? null, limit: x.limit, page: Boolean(x.page), at: x.at, expiresAt: x.expiresAt, state: x.state, mine: Boolean(this.boot && x.shownBy === this.boot),
      connection: x.connection ?? null, account: x.account ?? null, resource: x.resource ? { name: label(x.resource.name, 120) } : null, resolveError: x.resolveError ?? null,
      nameUse: { runs: Number(x.nameUse?.runs) || 0, calls: Number(x.nameUse?.calls) || 0 }, approvedLimit: x.approvedLimit ?? null, results: x.results ?? null, more: x.more ?? null, why: x.why ? label(x.why, 240) : null, endedAt: x.endedAt ?? null, byPhone: Boolean(x.answeredBy?.act),
      elsewhere: x.state === "pending" ? this.away(x) : null,
      // What this view draws, kept for Allow once: the prompt sends it back and the answer reads only if the file still says it.
      shown: JSON.stringify(shownOf(x)) };
  }

  // A workspace's waiting requests looked at again (cli.js sweep): new ones shown here (a toast), the others ended
  // when their time, their requester or the window that showed them is gone. Every 10 s while any waits; at once for
  // a new one or one past its time. With no window open the part for phones does the same (phone/readshow.js), and what it showed
  // is this window's once that one is gone.
  sweepSoon(ws, requests, cx) {
    if (!cx || !this.boot || this.sweeping.has(ws)) return;
    const now = Date.now();
    const waiting = requests.filter((x) => x.state === "pending");
    // A read in flight, or one that finished a moment ago, may have left a result its requester can't collect.
    const results = requests.filter((x) => x.state === "reading" || (x.state === "done" && now - (x.endedAt ?? 0) < 90e3));
    if (!waiting.length && !results.length) return;
    const urgent = waiting.some((x) => !x.shownBy || now >= x.expiresAt);
    if (!urgent && now - (this.swept.get(ws) ?? 0) < 10e3) return;
    this.sweeping.add(ws);
    this.swept.set(ws, now);
    // Requests whose terminal is in another workspace than their folder says are ended refused, never shown.
    const away = waiting.map((x) => [x.id, this.away(x)]).filter(([, a]) => a).map(([id, a]) => `${id}=${a.id ?? "?"}`).join(",");
    cx.spawn(async (cx) => {
      const r = await this.cli(["sweep", "--ws", ws, "--boot", this.boot, ...(away ? ["--elsewhere", away] : [])]);
      this.sweeping.delete(ws);
      for (const id of r.ok ? r.fresh ?? [] : []) {
        const x = requests.find((y) => y.id === id);
        if (!x) continue;
        const svc = serviceOf(x.service)?.name ?? x.service, who = this.who(x.terminal) ?? x.agent;
        this.notify({ title: `${who} asks to read ${svc} once`, body: `${askWords(x).replace(/^./, (c) => c.toUpperCase())}. Nothing is read until you allow it.`, level: "warning",
          action: { name: `ws-switcher.show/connector/${ws}/${id}`, args: {} } });
      }
      if (r.ok && ((r.fresh ?? []).length || (r.ended ?? []).length)) { await this.load(cx); cx.notify(); }
    });
  }

  // Asks are taken as they come, also while one runs (a name search can take minutes, and an ask is dropped after 15 s),
  // and done in turn. A request's Deny or dismissal and an account's removal don't wait: they read nothing, and a
  // removal must stop the account's reads now, not after a search.
  tick(cx) {
    const { run, seen } = drainAsks(this.shared(ASK_KEY), this.seen, Date.now());
    this.seen = seen;
    const no = (a) => (a.action === "lookup-answer" && a.decision !== "allow") || a.action === "disconnect";
    this.due.push(...run.filter((a) => !(this.busy && no(a))));
    if (this.busy) { const now = run.filter(no); if (now.length) cx.spawn((cx) => this.doAll(now, cx)); return; }
    if (Date.now() - this.loadedAt > 5000) { this.busy = true; cx.spawn(async (cx) => { try { await this.load(cx); } finally { this.busy = false; } cx.notify(); }); return; }
    if (!this.due.length) return;
    this.busy = true;
    cx.spawn(async (cx) => { await this.doAll(this.due.splice(0), cx); this.busy = false; });
  }
  async doAll(asks, cx) {
    for (const ask of asks) {
      this.forget(ask.id);
      let answer;
      try { answer = await this.act(ask, cx); } catch (e) { answer = { ok: false, error: String(e?.message ?? e) }; }
      this.answer(ask.id, answer);
      await this.load(cx);
      cx.notify();
    }
  }

  async act(ask, cx) {
    const ws = String(ask.ws ?? "");
    switch (ask.action) {
      case "accounts": {
        const r = await this.lookAccounts(cx);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "identify": {
        // A Claude account (its claude.ai connector), or for GitHub a login gh is signed in to.
        const gh = serviceOf(ask.service)?.via === "gh";
        if (!plainWs(ws) || !pendingId(ask.pending) || !serviceOf(ask.service) || !(gh ? ghLogin(ask.login) : claudeAccountId(ask.account))) return { ok: false, error: "Not an account to add" };
        const r = await this.cli(["identify", "--ws", ws, "--service", ask.service, ...(gh ? ["--login", ask.login] : ["--account", ask.account]), "--pending", ask.pending], RUN_WAIT_MS);
        return r.ok ? { ok: true, pending: r.pending } : { ok: false, outcome: r.outcome ?? null, error: r.error };
      }
      case "add": {
        if (!plainWs(ws) || !pendingId(ask.pending)) return { ok: false, error: "Not an account to add" };
        const r = await this.cli(["add", "--ws", ws, "--pending", ask.pending, "--name", String(ask.name ?? ""), ...(typeof ask.address === "string" ? ["--address", ask.address] : [])]);
        return r.ok ? { ok: true, connection: r.connection } : { ok: false, outcome: r.outcome ?? null, error: r.error };
      }
      case "cancel": {
        if (!plainWs(ws) || !pendingId(ask.pending)) return { ok: false, error: "Not an account to add" };
        const r = await this.cli(["cancel", "--ws", ws, "--pending", ask.pending]);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "check":
      case "disconnect": {
        if (!plainWs(ws) || !connId(ask.connection)) return { ok: false, error: "Not an account" };
        const r = await this.cli([ask.action, "--ws", ws, "--connection", ask.connection, ...(ask.action === "check" && typeof ask.confirm === "string" ? ["--confirm", ask.confirm] : [])], RUN_WAIT_MS);
        return r.ok ? { ok: true } : { ok: false, outcome: r.outcome ?? null, error: r.error };
      }
      case "rename": {
        if (!plainWs(ws) || !connId(ask.connection)) return { ok: false, error: "Not an account" };
        const r = await this.cli(["rename", "--ws", ws, "--connection", ask.connection, "--name", String(ask.name ?? "")]);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      // A request's prompt (ws-spaces connrequest.js): the person's account pick, then their answer. Nothing else answers.
      case "lookup-preview": {
        if (!plainWs(ws) || !requestId(ask.request) || !connId(ask.connection)) return { ok: false, error: "Not a request" };
        const away = this.awayWords(ws, ask.request);
        if (away) return { ok: false, outcome: "refused", error: away };
        const r = await this.cli(["preview", "--ws", ws, "--request", ask.request, "--connection", ask.connection, ...this.whoArgs(ask)], RUN_WAIT_MS);
        return r.ok ? { ok: true } : { ok: false, outcome: r.outcome ?? null, error: r.error };
      }
      case "lookup-answer": {
        if (!plainWs(ws) || !requestId(ask.request) || !["allow", "deny", "dismiss", "narrow"].includes(ask.decision)) return { ok: false, error: "Not a request" };
        const away = ask.decision === "allow" ? this.awayWords(ws, ask.request) : null;
        if (away) return { ok: false, outcome: "refused", error: away };
        const lim = Number.isInteger(ask.limit) ? ["--limit", String(ask.limit)] : [];
        const shown = typeof ask.shown === "string" && ask.shown.length <= 4000 ? ["--shown", ask.shown] : [];
        const r = await this.cli(["answer", "--ws", ws, "--request", ask.request, "--decision", ask.decision, ...lim, ...shown, ...this.whoArgs(ask)], 6 * 60e3);
        return r.ok ? { ok: true, state: r.state ?? null } : { ok: false, outcome: r.outcome ?? null, error: r.error };
      }
      default: return { ok: false, error: `Unknown ask ${ask.action}` };
    }
  }

  // Why a request can't be answered with an account: its terminal is in another workspace (the request came from that
  // workspace's folder, or its space was moved since) or in no space. Null when it can.
  awayWords(ws, id) {
    const x = (this.shared(STORE_KEY)?.ws?.[ws]?.requests ?? []).find((y) => y.id === id);
    const a = x ? this.away({ ws, terminal: x.terminal }) : null;
    if (!a) return null;
    const here = label((this.shared("workspaces.defs") ?? []).find((d) => d?.id === ws)?.name ?? ws, 60);
    return a.id === null ? `Terminal ${label(x.terminal, 40)} isn't in any workspace's space, so Herdr can't tell which workspace it belongs to: Herdr reads none of ${here}'s accounts for it. Deny it.`
      : `Terminal ${label(x.terminal, 40)} is in the ${a.name} workspace, not ${here}: Herdr reads none of ${here}'s accounts for it. Deny it.`;
  }

  whoArgs(ask) { const w = label(ask.who ?? "", 60); return w ? ["--who", w] : []; }

  forget(id) {
    const q = this.shared(ASK_KEY);
    if (Array.isArray(q) && q.some((a) => a?.id === id)) this.setShared(ASK_KEY, q.filter((a) => a?.id !== id));
  }
  answer(id, a) {
    const now = Date.now();
    const old = Object.fromEntries(Object.entries(this.shared(ANSWER_KEY) ?? {}).filter(([, v]) => now - (v?.at ?? 0) < ANSWER_KEEP_MS));
    this.setShared(ANSWER_KEY, { ...old, [id]: { ...a, at: now } });
  }
}
