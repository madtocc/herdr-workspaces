// Workspace connectors' store in the switcher (connfacts.js has the rules, connectors/cli.js does the work): reads
// ~/.herdr/connectors and Secrets' meta.json (names and rules only), publishes what the screens show in shared
// "workspaces.connectors", and does what Workspace settings > Connectors asks (shared "workspaces.connectors.ask",
// answered in "workspaces.connectors.answer" { [ask id]: { ok, error?, at } }):
//   connect { ws, service, attempt }   a sign-in for ws: cli.js connect opens the link in the browser itself (the
//                                      link never reaches shared state), then finish waits for it in the background
//   cancel  { ws, attempt }            that sign-in taken back; nothing else in ws changes
//   reconnect { ws, connection, attempt }  a sign-in that can only restore that account (the same verified identity):
//                                      its sources keep their approval and position
//   rename  { ws, connection, name }
//   disconnect { ws, connection }      off here at once, then Composio asked to revoke the sign-in
//   revoke  { ws, connection }         a revocation that failed, tried again (access here stays off)
//   verify  {}                         the key in Secrets checked with Composio (also done once by itself when it changed;
//                                      a pass also lifts a hold on the project's allowance)
//   lookup-preview { ws, request, connection, who }   one-time lookups (connectors/lookup.js): the account the person picked
//                                      in the request's prompt, checked, and the asked resource found by name
//   lookup-answer  { ws, request, decision: allow | deny | dismiss | narrow, limit?, who }   the person's answer from that
//                                      prompt (the only way a request is answered); allow reads once and hands it back
// Requests (<ws>/requests.json) are published per workspace (no result, no account content). A new one is stamped with
// this window (its Herdr process, `boot`) and shown with a toast whose click opens its prompt; one whose window is gone
// (Herdr restarted), whose requester went away or whose 10 minutes passed is ended by a sweep, reading nothing.
// A sign-in still open after a reload or a restart is waited for again (finish), in the workspace that started it.
// Every operation is idempotent by its attempt id, so two windows doing one ask is harmless.
import { STORE_KEY, ASK_KEY, ANSWER_KEY, DIR, parseConnections, parseProject, projectState, projectView, wsView, plainWs, attemptId, connId, parseHolds,
  parseRequests, requestId, askWords, serviceOf, label, shownOf } from "./connfacts.js";
import { parseMeta } from "./vaultfacts.js";
import { drainAsks } from "./alwaysfacts.js";

const ANSWER_KEEP_MS = 60e3;
const FINISH_WAIT_S = 600;

export class ConnectorStore {
  constructor({ home, exec, readTextFile, watchFolder, shared, setShared, appHome, notify = () => {}, who = () => null, where = () => undefined }) {
    Object.assign(this, { home, exec, readTextFile, watchFolder, shared, setShared, appHome, notify, who, where });
    this.boot = null; // this window's Herdr process, "<pid>@<start>": the requests it shows
    this.swept = new Map(); // ws -> when its requests were last swept
    this.sweeping = new Set();
    this.seen = drainAsks(shared(ASK_KEY), [], Date.now()).seen;
    this.finishing = new Set(); // "<ws>/<attempt>" this window is waiting for
    this.said = new Map(); // "<ws>/<attempt>" -> the outcome of its sign-in, for the screen
    this.verifiedFor = null; // the key change verify last ran for
    this.busy = false;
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

  // Every workspace's connections, the project's state and any sign-in to wait for again.
  async load(cx) {
    const defs = (this.shared("workspaces.defs") ?? []).filter((d) => d && !d.error && plainWs(d.id));
    const meta = parseMeta(await this.read(`${this.home()}/.herdr/vault/meta.json`));
    const project = parseProject(await this.read(`${this.root()}/project.json`)).project;
    const st = projectState(meta.entries, project);
    // Reads waiting (holds.json): the project's allowance, and each connection's rate limit, with when they end.
    const holds = parseHolds(await this.read(`${this.root()}/holds.json`));
    const ws = {};
    for (const d of defs) {
      const r = parseConnections(await this.read(`${this.root()}/${d.id}/connections.json`));
      const v = wsView(r.file, r.error);
      const q = parseRequests(await this.read(`${this.root()}/${d.id}/requests.json`));
      v.requests = (q.file?.requests ?? []).map((x) => this.requestView(x));
      this.sweepSoon(d.id, q.file?.requests ?? [], cx);
      v.said = Object.fromEntries([...this.said].filter(([k]) => k.startsWith(`${d.id}/`)).map(([k, x]) => [k.slice(d.id.length + 1), x]));
      ws[d.id] = v;
      // Open sign-ins with a link made: waited for here (once per window).
      if (st.state === "ready") for (const a of r.file?.attempts ?? []) if (a.account) this.wait(d.id, a.id, cx);
    }
    this.setShared(STORE_KEY, { at: Date.now(), project: projectView(st), holds, ws });
    this.loadedAt = Date.now();
    // A changed key is checked once by itself: reads stay stopped until it passes.
    const sig = st.key ? `${st.key.name}/${st.key.createdAt}/${st.key.updatedAt}` : null;
    if (st.state === "unverified" && sig && this.verifiedFor !== sig && cx) {
      this.verifiedFor = sig;
      cx.spawn(async (cx) => { await this.cli(["verify"]); await this.load(cx); cx.notify(); });
    }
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
      nameCalls: x.nameCalls ?? 0, approvedLimit: x.approvedLimit ?? null, results: x.results ?? null, more: x.more ?? null, why: x.why ? label(x.why, 240) : null, endedAt: x.endedAt ?? null,
      elsewhere: x.state === "pending" ? this.away(x) : null,
      // What this view draws, kept for Allow once: the prompt sends it back and the answer reads only if the file still says it.
      shown: JSON.stringify(shownOf(x)) };
  }

  // A workspace's waiting requests looked at again (cli.js sweep): new ones shown here (a toast), the others ended
  // when their time, their requester or the window that showed them is gone. Every 10 s while any waits; at once for
  // a new one or one past its time.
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

  wait(ws, attempt, cx) {
    const key = `${ws}/${attempt}`;
    if (this.finishing.has(key) || !cx) return;
    this.finishing.add(key);
    cx.spawn(async (cx) => {
      const r = await this.cli(["finish", "--ws", ws, "--attempt", attempt, "--wait", String(FINISH_WAIT_S)], (FINISH_WAIT_S + 60) * 1000);
      this.finishing.delete(key);
      if (r.outcome !== "waiting") {
        this.said.set(key, r.ok ? { ok: true, name: r.connection?.name ?? null, reused: Boolean(r.reused), accessChanged: Boolean(r.accessChanged), at: Date.now() } : { ok: false, outcome: r.outcome ?? null, error: String(r.error ?? "The sign-in didn't finish").slice(0, 240), at: Date.now() });
      }
      await this.load(cx);
      cx.notify();
    });
  }

  tick(cx) {
    if (this.busy) return;
    if (Date.now() - this.loadedAt > 5000) { this.busy = true; cx.spawn(async (cx) => { try { await this.load(cx); } finally { this.busy = false; } cx.notify(); }); return; }
    const { run, seen } = drainAsks(this.shared(ASK_KEY), this.seen, Date.now());
    this.seen = seen;
    if (!run.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      for (const ask of run) {
        this.forget(ask.id);
        let answer;
        try { answer = await this.act(ask, cx); } catch (e) { answer = { ok: false, error: String(e?.message ?? e) }; }
        this.answer(ask.id, answer);
        await this.load(cx);
        cx.notify();
      }
      this.busy = false;
    });
  }

  async act(ask, cx) {
    const ws = String(ask.ws ?? "");
    switch (ask.action) {
      case "connect": {
        if (!plainWs(ws) || !attemptId(ask.attempt)) return { ok: false, error: "Not a sign-in" };
        this.said.delete(`${ws}/${ask.attempt}`);
        const r = await this.cli(["connect", "--ws", ws, "--service", String(ask.service ?? ""), "--attempt", ask.attempt]);
        if (r.ok) { await this.load(cx); this.wait(ws, ask.attempt, cx); }
        else this.said.set(`${ws}/${ask.attempt}`, { ok: false, outcome: r.outcome ?? null, error: String(r.error ?? "The sign-in couldn't start").slice(0, 240), at: Date.now() });
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "cancel": {
        if (!plainWs(ws) || !attemptId(ask.attempt)) return { ok: false, error: "Not a sign-in" };
        const r = await this.cli(["cancel", "--ws", ws, "--attempt", ask.attempt]);
        this.said.set(`${ws}/${ask.attempt}`, { ok: false, outcome: "cancelled", error: "Sign-in cancelled. Nothing changed.", at: Date.now() });
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "reconnect": {
        if (!plainWs(ws) || !connId(ask.connection) || !attemptId(ask.attempt)) return { ok: false, error: "Not an account" };
        this.said.delete(`${ws}/${ask.attempt}`);
        const r = await this.cli(["connect", "--ws", ws, "--attempt", ask.attempt, "--for", ask.connection]);
        if (r.ok) { await this.load(cx); this.wait(ws, ask.attempt, cx); }
        else this.said.set(`${ws}/${ask.attempt}`, { ok: false, outcome: r.outcome ?? null, error: String(r.error ?? "The sign-in couldn't start").slice(0, 240), at: Date.now() });
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "disconnect":
      case "revoke": {
        if (!plainWs(ws) || !connId(ask.connection)) return { ok: false, error: "Not an account" };
        const r = await this.cli([ask.action, "--ws", ws, "--connection", ask.connection]);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "rename": {
        if (!plainWs(ws) || !connId(ask.connection)) return { ok: false, error: "Not an account" };
        const r = await this.cli(["rename", "--ws", ws, "--connection", ask.connection, "--name", String(ask.name ?? "")]);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      case "verify": {
        const r = await this.cli(["verify"]);
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }
      // A request's prompt (ws-spaces connrequest.js): the person's account pick, then their answer. Nothing else answers.
      case "lookup-preview": {
        if (!plainWs(ws) || !requestId(ask.request) || !connId(ask.connection)) return { ok: false, error: "Not a request" };
        const away = this.awayWords(ws, ask.request);
        if (away) return { ok: false, outcome: "refused", error: away };
        const r = await this.cli(["preview", "--ws", ws, "--request", ask.request, "--connection", ask.connection, ...this.whoArgs(ask)]);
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
