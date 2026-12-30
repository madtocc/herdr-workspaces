// Always-on agents' checks (alwaysfacts.js has the rules): one executor, as automations have one (ADR: one window and
// the runner share one owner of runs). The switcher's sidebar copy ticks it while it runs the automations (mine());
// with the background runner on, runner/main.js ticks it instead, so it goes on with Herdr closed.
//
// Each tick, for every workspace's started agents (trial or live, not paused), each active watch in its hours, each of
// its sources that is approved and due: a check, queued per agent (its sources one after another, under its check
// lock; a newer ask leaves one follow-up per source). A check:
//   1. the source's command, sh -c in its folder, its input JSON redirected in from a private file (cursor, now,
//      limit, preview: false), $HERDR_ALWAYS_SCOPE set, its secrets bound by herdr-ws-secret; one minute at most;
//   2. its page checked (version 1, 64 KiB, references approved, a repeated cursor refused); a failure records a
//      warning and leaves the cursor;
//   3. only new observations go to a review: one tool-free claude -p turn (no tools, no MCP, no hooks, no session
//      kept), two minutes at most, counted against the agent's daily turns; at the limit the page isn't saved, so
//      it stays eligible tomorrow;
//   4. the review's findings checked against the observations it was given, then saved with the cursor and the
//      deadlines raised, in one compare-and-swap under the workspace's lock. A source removed or changed while it ran
//      has its result dropped.
// The assistant's checks (assistfacts.js) are the same but for 3 and 4: the turn sorts messages into tasks, which are saved
// in its tasks.json with the page's position noted, then the state. A stop between the two is finished by the next check,
// with no second turn, so a page makes its tasks once.
// Nothing of a page is kept but the bounded evidence alwaysfacts keeps; the input and prompt files are removed.
import {
  ROOT, plainId, parseAgentsFile, agentsPath, parseState, serializeState, stateFor, statePath, belongsTo, LOCK_SH, lockPath,
  validatePage, freshItems, observation, validateReview, applyReview, raiseDue, PAGE_MAX_BYTES, PAGES_MAX, REVIEW_MAX,
  SOURCE_TIMEOUT_MS, REVIEW_TIMEOUT_MS, isApproved, approvalChange, watchState, inHours, isDue,
  turnsLeft, turnsToday, useTurns, recordAttempt, recordFailure, recordWaiting, recordBehind, recordSkipped, recordOk, reviewPrompt, blockerOf, DUE_WITHIN_MIN,
  pinSource, checkLockPath, CHECK_STALE_S, utf8Length, runsChecks,
  chatPath, chatInDir, chatLockPath, emptyChat, parseChat, serializeChat, chatBelongs, chatRequest, takeRequest, nextRequest, startAnswer, giveAnswer, mayAnswer, turnsTold,
  chatPrompt, parseChatOutput, citedRefs, coverageGaps, pendingEvents, markDelivered, markQuiet, liveNow, tasksNow, noticeOf, summaryDue, summaryWhen, daySummary, summaryOf, noteSummary, dayEvidence, dayKey,
  localIso, SUPPORTED_PROVIDERS, ACCOUNT_PROVIDERS, PROVIDER_NAMES, engineArgv, engineSchema, engineNote, strictSchema, parseEngineOutput,
  positionOwner, ownPosition, pickOf,
} from "./alwaysfacts.js";
import { MESSAGE_SEEN, OPEN_MAX, numbered, notGone, whereOf, openForCheck, askedOf, openCount, taskSchema, taskPrompt, validateTasks, applyTasks, noteBatch, finishPage, fromStart,
  toFindings, placesFor, folderOf, offSpaces, leaveSpaces, taskEvents } from "./assistfacts.js";
import { AssistFiles } from "./assistfiles.js";
import { Costs } from "./costs.js";
import { spentOf, readsWithModel, noModelWords } from "./costfacts.js";
import { takes, answerChat, readInbox, withInbox } from "./assistchat.js";
import { aboutOf, ownerIn, litTurns, litWorld } from "./alwaysphone.js";
import { offNow, fold } from "./phone/phoneoff.js";
import { dayDue, withMorning, morningMessage, eveningMessage } from "./assistday.js";
import { DIR as CONNECTORS_DIR, parseConnections, parseHolds, holdFor, holdWords } from "./connfacts.js";
import { preflight } from "./pinfacts.js";
import { envFor, accountDir, planLimit, noModel, resetOf } from "./accounts/facts.js";
import { words, programOf, knobsIn } from "./knobs.js";

// The connector readers' exit codes (connector-slack-read.mjs, connector-github-read.mjs, connector-calendar-read.mjs,
// connector-gmail-read.mjs), as the report says them.
const CONNECTOR_EXIT = {
  4: "This source isn't the one approved: approve it again in Setup. Nothing was read",
  5: "The account isn't the one this source was approved for (removed, or another workspace or person). Nothing was read",
  8: "Rate limited for now",
  9: "The read was refused, or its answer was rejected (something outside the selection)",
  12: "The Claude account reached its plan's usage limit. Nothing was read",
  13: "The account needs attention: its Claude account is signed out, its claude.ai connector isn't authorized, or gh is signed out of its login (Workspace settings > Connectors says which). Nothing was read",
  14: "Herdr's read tools or model changed since this source was approved: approve it again in Setup. Nothing was read",
  15: "Its reads are waiting on a plan or rate limit. Nothing was read",
  16: "The program it's read through isn't installed (Claude Code, or gh for GitHub), so nothing can be read",
  17: "The connector's tools differ from Herdr's read list (a read tool Herdr names isn't offered: renamed or removed), so nothing was read until Herdr's list is updated",
  19: "Its connector took too long to answer, even for a few minutes of messages",
};
// A connector source's read run (a Claude start and one short run) gets this long, not a plain source's minute.
const CONNECTOR_TIMEOUT_MS = 200e3;
// A reader that had more to read than its time holds, and asks for less next time (exit 18): asked again at once ("again" in its
// input), this often in one check.
const CONNECTOR_SHORT = 18, SHORTS_MAX = 2;
const CONNECTION_MOVED = "The connected account was disconnected, reconnected or changed while it was read: that page was dropped and the position kept";
const secretWords = (cli, ws, pairs, timeoutMs) => (pairs?.length
  ? [cli, "run", "--workspace", ws, "--timeout", String(Math.max(1, Math.ceil(timeoutMs / 1000))), ...pairs.flatMap((p) => ["--env", `${p.env}=${p.name}`]), "--"] : []);
// What a preset's command runs: its program (past env, VAR=x and herdr-ws-agent with its options) and the model and
// effort its words set (knobs.js: `--model x`, `--model=x`, `-m x`, `--effort x`, `-c model_reasoning_effort=…`,
// `--thinking x`), and the account it names (its own `account`, else herdr-ws-agent's `--account`).
export function presetEngine(preset) {
  const all = words(String(preset?.command ?? "claude").trim());
  // herdr-ws-agent's own options (they come in pairs before the program): its --account, --model and --effort count.
  const at = all.findIndex((w) => w.split("/").pop() === "herdr-ws-agent");
  const opts = {};
  let argv = all;
  if (at >= 0) {
    let i = at + 1;
    while (/^--(account|instructions|task|remote|model|effort)$/.test(all[i] ?? "")) { opts[all[i].slice(2)] = all[i + 1] ?? null; i += 2; }
    argv = all.slice(i);
  }
  const program = programOf(argv) || "claude";
  const k = knobsIn(argv);
  return { program, model: k.model ?? opts.model ?? preset?.model ?? null, effort: k.effort ?? opts.effort ?? preset?.effort ?? null, account: preset?.account ?? null, launcherAccount: opts.account ?? null };
}
// The program and model a preset's command names (the older shape).
export function presetProgram(preset) {
  const e = presetEngine(preset);
  return { program: e.program, model: e.model, account: e.account };
}
// What an agent's reviews and answers run on: its own provider, model, effort and account over its preset's. A
// provider of its own that isn't the preset's program takes nothing from the preset (its model or effort is
// another program's). { provider, model, effort, account, preset } (preset: the preset found, or null).
// work: the kind of work it's for (costfacts WORKS). What was picked for that kind goes first (pick, else null), then the agent's
// own, then its preset's; with no model named, on Claude: Sonnet sorts and does research, and Claude's own default writes. An
// alias, so it's always the latest one. Research is Claude's whatever the agent runs on.
export function engineOf(a, presets = [], work = null) {
  const own = ownEngine(a, presets), on = work === "research" && own.provider !== "claude" ? { ...own, provider: "claude", model: null, effort: null } : own;
  if (!work) return on;
  const pick = pickOf(a, work, on.provider), usual = on.provider === "claude" ? USUAL_MODEL[work] ?? null : null;
  return { ...on, model: pick?.model ?? on.model ?? usual, effort: pick?.effort ?? on.effort, pick };
}
const USUAL_MODEL = { sorting: "sonnet", research: "sonnet" };
function ownEngine(a, presets) {
  const p = a?.preset ? (presets.find((x) => x?.name === a.preset) ?? { name: a.preset, command: a.preset }) : null;
  const pe = p ? presetEngine(p) : null;
  const provider = a?.provider || pe?.program || "claude";
  const same = Boolean(pe) && pe.program === provider;
  return { provider, model: a?.model || (same ? pe.model : null) || null, effort: a?.effort || (same ? pe.effort : null) || null,
    account: a?.account || (same ? pe.account || pe.launcherAccount : null) || null, preset: p };
}

const SECRET_WORDS = {
  not_found: "A secret it needs isn't in Secrets: add it there by the name it was approved with",
  expired: "A secret it needs has expired: put it again in Secrets",
  refused: "Secrets refused to hand a secret to it", denied: "Secrets refused to hand a secret to it",
  broker_down: "Protected secrets' helper isn't running: start it in Settings > Secrets",
  failed: "Its secrets couldn't be handed over",
};

// The active watches on a source as one (null when none is active).
export function mergedWatch(a, sid, now) {
  const ws = (a.watches ?? []).filter((w) => (w.sources ?? []).includes(sid) && watchState(w, now) === "active");
  if (!ws.length) return null;
  const untils = ws.map((w) => w.until);
  return { ...ws[0], instruction: ws.map((w) => w.instruction).filter(Boolean).join(" / Also: "),
    alert: { ...ws[0].alert, dueWithin: Math.max(...ws.map((w) => w.alert?.dueWithin ?? DUE_WITHIN_MIN)) },
    until: untils.some((u) => !u) ? null : untils.sort().at(-1), hours: ws[0].hours, ids: ws.map((w) => w.id) };
}
// What a failed turn's program said itself: its error result, or what it printed when that isn't JSON. Never the model's
// words or the prompt's, which can say "usage limit" too.
function ownSaid(r) {
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { /* plain text */ }
  const e = Array.isArray(j) ? j[j.length - 1] : j;
  return `${e ? (e.is_error ? e.result ?? "" : "") : r.stdout ?? ""} ${r.stderr ?? ""}`;
}

// A Codex config that keeps the login in the keyring (or may: auto).
const KEYRING = /^\s*cli_auth_credentials_store\s*=\s*"(keyring|auto)"/m;
export const CODEX_KEYRING_NOTE = "This Codex account stores its sign-in in the keyring only (no auth.json): isolated always-on runs need auth.json, or use Claude or Pi";

export class AlwaysRunner {
  constructor({ home, exec, readTextFile, writeTextFile, defs, presetsFor, featureOn, log = () => {}, secretCli, clock = () => Date.now(), post = null }) {
    // post(notice): shows one notice ({ title, body, action }): the window's toast (and through it the desktop), or the
    // background runner's herdr-ws-notify. null: nothing is posted (a test, or no one to show it).
    Object.assign(this, { home, exec, readTextFile, writeTextFile, defs, presetsFor, featureOn, log, secretCli, post });
    this.onSetup = null;  // (agent, request): answers a setup's message (alwayssetup.js); null: they wait
    this.onCancel = null; // (agent, message id): what lets go of a message being answered from the setup, if one is
    this.offs = new Map(); // answer turns under way: how a Cancel lets go of one
    this.files = new AssistFiles({ home, exec, readTextFile, writeTextFile });
    this.costs = new Costs({ home, exec, readTextFile, writeTextFile, clock: () => this.clock(), note: (a, fn) => this.editState(a, fn), log });
    this.queues = {};  // per agent: { running, pending: [{ sid, now }] }
    this.clock = clock;
    this.busy = false;
    this.lastScan = 0;
  }
  root() { return `${this.home()}/${ROOT}`; }
  // The folder of Herdr's own readers, beside the secrets command it was given.
  readers() { return String(this.secretCli?.() ?? "").replace(/\/bin\/[^/]+$/, "/always/"); }
  // Settings > Accounts as preflight reads it, for Claude or Codex (Pi keeps no accounts there: always go). For Codex
  // a cache that says signed out is looked at again in its home (an auth.json, or a login kept in the keyring), as
  // the automations' runner does, since its cache can say so when its app-server only didn't answer. A Codex turn
  // runs in a throwaway home holding only the account's auth.json, so an account without that file (its login kept
  // in the keyring only) can't run one: refused here, with authFile set when it can.
  async accountLook(provider, pinned) {
    if (!ACCOUNT_PROVIDERS.includes(provider)) return { go: true, account: null };
    const h = this.home();
    const read = async (f) => { try { return JSON.parse((await this.readTextFile(f)) ?? "null"); } catch { return null; } };
    const store = await read(`${h}/.herdr/accounts.json`);
    // The account folders found (an empty folder lists none: a second account's folder gone is signed out); null when
    // the folder can't be read at all (no evidence either way).
    const ls = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1', "sh", `${h}/.herdr/accounts/${provider}`]).catch(() => ({ code: 1, stdout: "" }));
    const folders = ls.code === 0 ? String(ls.stdout ?? "").split("\n").filter((n) => n && !n.startsWith(".")) : null;
    const cache = await read(`${h}/.herdr/cache/accounts.json`);
    let v = preflight({ agent: provider, pinned: String(pinned ?? ""), store, folders, cache, launcher: true });
    if (provider === "codex" && !v.go && v.why === "signed_out" && v.confirm) {
      const dir = !v.account || v.account === "main" ? `${h}/.codex` : `${h}/.herdr/accounts/codex/${v.account}`;
      const config = await this.read(`${dir}/config.toml`);
      const auth = await this.exec("test", ["-f", `${dir}/auth.json`]).then((r) => r.code === 0).catch(() => null);
      v = preflight({ agent: provider, pinned: String(pinned ?? ""), store, folders, cache, launcher: true, codex: { authFile: auth, keyring: KEYRING.test(config ?? "") } });
    }
    if (provider === "codex" && v.go) {
      const id = v.id ?? "main", dir = id === "main" ? `${h}/.codex` : accountDir(h, "codex", id);
      const authFile = `${dir}/auth.json`;
      if (await this.exec("test", ["-f", authFile]).then((r) => r.code === 0).catch(() => false)) return { ...v, authFile };
      const keyring = KEYRING.test((await this.read(`${dir}/config.toml`)) ?? "");
      const label = v.label ?? "This Codex account";
      return { go: false, why: keyring ? "keyring_only" : "signed_out", agent: "codex", account: v.account ?? null, label,
        note: keyring ? CODEX_KEYRING_NOTE : `${label} has no auth.json: sign in to it in Settings > Accounts, or use Claude or Pi` };
    }
    return v;
  }
  // The agent's engine as it runs now (engineOf over the workspace's presets).
  engine(a, work = null) { return engineOf(a, this.presetsFor(a.ws) ?? [], work); }
  async read(p) { try { return await this.readTextFile(p); } catch { return null; } }

  async locked(ws, fn) {
    const lock = lockPath(this.home(), ws);
    await this.exec("mkdir", ["-p", "-m", "700", `${this.root()}/${ws}`]).catch(() => {});
    const r = await this.exec("sh", ["-c", LOCK_SH, "sh", lock, "100"], { timeout: 20000 }).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw new Error("the agents' files are busy");
    try { return await fn(); } finally { await this.exec("rm", ["-rf", lock]).catch(() => {}); }
  }
  // The agent's live state changed by fn, under the lock and as a compare-and-swap; a damaged file is left alone.
  async editState(a, fn) {
    return this.locked(a.ws, async () => {
      const path = statePath(this.home(), a);
      const text = await this.read(path);
      const st = text == null ? stateFor(a) : parseState(text);
      if (st.corrupt) throw new Error(`its saved report is damaged (${st.corrupt})`);
      if (!belongsTo(a, st)) throw new Error("its saved report belongs to an earlier agent of that name");
      const next = await fn(st);
      if (next && next !== st) await this.writeTextFile(path, serializeState(next), text);
      return next ?? st;
    });
  }
  // A turn of the day booked (1) or given back (-1), in the agent's state: whether it was, or null when its state is damaged. keep: how many of the day's are left alone.
  // Under the workspace's lock, which the caller has.
  async bookTurn(a, n, at, now, { keep = 0 } = {}) {
    const path = statePath(this.home(), a), text = await this.read(path), st = text == null ? stateFor(a) : parseState(text);
    if (st.corrupt || !belongsTo(a, st)) return null;
    if (n > 0 ? turnsLeft(a, st, now) <= keep : dayKey(at) !== dayKey(now) || turnsToday(st, now) < 1) return false;
    await this.writeTextFile(path, serializeState(useTurns(st, n, now)), text);
    return true;
  }
  async agents(ws) {
    const f = parseAgentsFile(await this.read(agentsPath(this.home(), ws)));
    return f.corrupt ? [] : f.agents;
  }
  scriptHash(src) { return pinSource(this.exec, src); }

  // Every 10 s: what's due starts (Automations off: nothing).
  // nowArg: a fixed time (tests); left out, each check reads the clock at each of its stages.
  tick(cx, nowArg) {
    const now = nowArg ?? this.clock();
    if (this.busy || now - this.lastScan < 10000) return;
    if (!this.featureOn("automations")) return;
    this.lastScan = now;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        for (const d of this.defs()) {
          if (!d || d.error || !plainId(d.id)) continue;
          for (const a of await this.agents(d.id)) {
            const asked = `${this.root()}/${a.ws}/${a.id}/.check-now`;
            if (runsChecks(a)) await this.costs.begin(a);
            if (a.paused || !runsChecks(a)) {
              // setup: nothing is checked before Start trial. Paused: a Check now left from before is dropped, so
              // resuming doesn't start one out of hours.
              if ((await this.read(asked)) != null) await this.exec("rm", ["-f", asked]).catch(() => {});
              continue;
            }
            if (await this.files.is(a)) { await this.files.sweepDone(a, now).catch(() => {}); await this.files.sweepBodies(a, now).catch(() => {}); }
            const st = parseState((await this.read(statePath(this.home(), a))) ?? "");
            const sources = new Set();
            // Check now (the agent's screen): every source of a watch that isn't paused, stopped or expired, out of hours too.
            if ((await this.read(asked)) != null) {
              await this.exec("rm", ["-f", asked]).catch(() => {});
              for (const w of a.watches ?? []) if (watchState(w, now) === "active") for (const sid of w.sources ?? []) if ((a.sources ?? []).some((s) => s.id === sid)) sources.add(sid);
            }
            for (const w of a.watches ?? []) {
              if (watchState(w, now) !== "active" || !inHours(w.hours, now)) continue;
              for (const sid of w.sources ?? []) if ((a.sources ?? []).some((s) => s.id === sid) && isDue(w, st.checks?.[sid], now)) sources.add(sid);
            }
            for (const sid of sources) this.ask(cx, a.ws, a.id, sid, nowArg ?? null);
            // Notices once its checks are done (resolved items reconciled first), with a summary that's due.
            if (!sources.size && !this.queues[`${a.ws}/${a.id}`]) await this.deliver(a, now);
          }
        }
      } catch (e) { this.log(`always-on: scan failed: ${String(e?.message ?? e)}`); }
      finally { this.busy = false; }
    });
  }

  // A check of a source (due, or asked for), queued per agent: its sources are checked one after another, never two
  // at once, and a source asked for again while it waits or runs keeps one follow-up. Returns whether it started a drain.
  ask(cx, ws, agentId, sid, now = null) {
    const key = `${ws}/${agentId}`;
    const q = (this.queues[key] ??= { running: false, pending: [] });
    if (!q.pending.some((x) => x.sid === sid)) q.pending.push({ sid, now });
    if (q.running) return false;
    q.running = true;
    cx.spawn(async () => {
      try {
        while (q.pending.length) {
          const job = q.pending.shift();
          try { await this.check(ws, agentId, job.sid, job.now != null ? { now: job.now } : {}); }
          catch (e) { this.log(`always-on: ${key}/${job.sid}: ${String(e?.message ?? e)}`); }
        }
      } finally { q.running = false; if (!q.pending.length) delete this.queues[key]; }
    });
    return true;
  }

  // One check: pages drained from the saved position, each saved with its result, all under the agent's check lock
  // (one check of an agent at a time, across the window and the background runner and a handoff between them).
  // Before each fetch and inside each save the agent, its watch, the source's approval and its pinned script are
  // looked at again: anything changed, paused, stopped or expired drops the result (F5). Returns a summary.
  // now: a fixed time for every stage (tests); left out, each stage reads the clock as it starts, so a cutoff passed
  // during a review stops the next page.
  async check(ws, agentId, sid, { now = null } = {}) {
    const a0 = (await this.agents(ws)).find((x) => x.id === agentId);
    if (!a0) return { ok: false, error: "gone" };
    // In Setup nothing is checked and nothing is saved: Start trial first.
    if (!runsChecks(a0)) return { ok: false, error: "setup: start its trial first" };
    const clock = checkLockPath(this.home(), a0);
    await this.exec("mkdir", ["-p", "-m", "700", `${this.root()}/${ws}/${agentId}`]).catch(() => {});
    const held = await this.exec("sh", ["-c", LOCK_SH, "sh", clock, "1", String(CHECK_STALE_S)], { timeout: 10000 }).catch(() => ({ code: 1 }));
    if (held.code !== 0) return { ok: false, skipped: true, error: "another check of this agent is running" };
    try { return await this.checkHeld(ws, agentId, sid, now == null ? () => this.clock() : () => now); }
    finally { await this.exec("rm", ["-rf", clock]).catch(() => {}); }
  }

  // The agent, its active watches on this source and the source as they are now, still approved with the same identity
  // and pin; null when not. Several active watches on one source act as one: their instructions together, the widest
  // alert window, the latest end.
  // print: a connected account's source's connection as it was when the check started (connPrint): disconnected,
  // reconnected or changed since, and the result is dropped (F6).
  async current(ws, agentId, gen, sid, identity, now, print = null) {
    const a = (await this.agents(ws)).find((x) => x.id === agentId);
    if (!a || a.gen !== gen || a.paused || !runsChecks(a)) return null;
    const src = (a.sources ?? []).find((s) => s.id === sid);
    const watch = mergedWatch(a, sid, now);
    if (!src || !watch) return null;
    const pin = await pinSource(this.exec, src);
    if (!isApproved(src, pin) || (identity && src.approval.identity !== identity)) return null;
    if (print && (await this.connPrint(ws, src)) !== print) return null;
    return { a, src, watch, pin };
  }
  // A connected account's source's connection now, as one string (its account, identity, access and status), or null
  // when it isn't connected here; "" for a source that isn't on one.
  async connPrint(ws, src) {
    const id = src?.meta?.connection;
    if (!id) return "";
    const f = parseConnections(await this.read(`${this.home()}/${CONNECTORS_DIR}/${ws}/connections.json`)).file;
    const c = f?.connections.find((x) => x.id === id);
    return c && c.status === "connected" ? JSON.stringify([c.id, c.via, c.identity.team, c.identity.user, c.status]) : null;
  }
  // Whether the check simply has no business going on (the agent gone, renewed, paused or back in Setup; the source
  // removed; no active watch on it): then a page read meanwhile is dropped quietly, never a coverage gap.
  async lapsed(ws, agentId, gen, sid, now) {
    const a = (await this.agents(ws)).find((x) => x.id === agentId);
    return !a || a.gen !== gen || a.paused || !runsChecks(a) || !(a.sources ?? []).some((s) => s.id === sid) || !mergedWatch(a, sid, now);
  }

  async checkHeld(ws, agentId, sid, clock) {
    let now = clock();
    const a0 = (await this.agents(ws)).find((x) => x.id === agentId);
    const src0 = a0?.sources?.find((s) => s.id === sid);
    if (!a0 || !src0) return { ok: false, error: "gone" };
    let cur = await this.current(ws, agentId, a0.gen, sid, null, now);
    if (!cur) {
      const pin = await pinSource(this.exec, src0);
      if (!isApproved(src0, pin)) {
        const why = pin.startsWith("unpinnable") ? "Its command can't be pinned: change it to name its script" : pin.startsWith("missing") ? "Its program or script isn't there any more" : approvalChange(src0, pin, this.readers()) === "reader" ? "Herdr's own reader for it has changed since it was approved: approve it again" : "Its command, folder, script or scope changed since it was approved: approve it again";
        await this.editState(a0, (st) => recordFailure(st, sid, { error: why, kind: "approval", now }));
        return { ok: false, error: "not approved" };
      }
      return { ok: false, error: "paused, stopped or expired" };
    }
    const identity = cur.src.approval.identity, gen = a0.gen;
    // A connected account's source waits while its Claude account's plan limit is reached or it's rate limited (holds.json):
    // said with when it tries again, and the reader isn't run, so the limit isn't asked again each check (F5).
    if (cur.src.meta?.connection) {
      const h = holdFor(parseHolds(await this.read(`${this.home()}/${CONNECTORS_DIR}/holds.json`)), ws, cur.src.meta.connection, now, cur.src.meta.via ?? null);
      if (h) {
        await this.editState(cur.a, (st) => recordWaiting(st, sid, { why: holdWords(h, cur.src.meta.connectionName ?? "This account", "Its Claude account"), now }));
        return { ok: true, waiting: true, held: h.scope };
      }
    }
    const print = cur.src.meta?.connection ? await this.connPrint(ws, cur.src) : null;
    // Whose position this is (a connected account's identity): another one's cursor and seen items are never used.
    const owner = positionOwner(cur.src);
    const fresh = (st) => ownPosition(st, sid, owner);
    await this.editState(cur.a, (st) => ({ ...recordAttempt(st, sid, now), checks: { ...st.checks, [sid]: { ...(st.checks?.[sid] ?? {}), lastAttempt: now, checking: now } } }));
    // The assistant's: a page whose tasks were saved before a stop gets its position first.
    if (await this.files.is(cur.a)) await this.editState(cur.a, async (st) => { const { file } = await this.files.tasks(cur.a); return file.corrupt ? st : finishPage(st, file, cur.src, now); });
    let turns = 0, saved = 0, pages = 0, shorts = 0, behind = false, out = { ok: true };
    const gapsNow = [];
    const dropped = { ok: false, error: "the agent, its watch or the source changed while it ran: its result was dropped" };
    try {
      for (; pages < PAGES_MAX; pages++) {
        now = clock();
        if (pages > 0) { cur = await this.current(ws, agentId, gen, sid, identity, now, print); if (!cur) return dropped; }
        const stRead = parseState((await this.read(statePath(this.home(), cur.a))) ?? "");
        if (stRead.corrupt || !belongsTo(cur.a, stRead)) return { ok: false, error: "damaged" };
        const st0 = fresh(stRead);
        const cursor = st0.cursors?.[sid] ?? null;
        const own = (await this.files.is(cur.a)) ? (await this.files.tasks(cur.a)).file : null;
        if (own?.corrupt) { await this.editState(cur.a, (st) => recordFailure(st, sid, { error: `Its tasks file is damaged (${own.corrupt}): nothing was read`, kind: "failed", now })); return { ok: false, error: "damaged" }; }
        const began = this.clock(), got = await this.fetchPage(cur.a, cur.src, cursor, now, shorts > 0);
        if (readsWithModel(cur.src)) this.costs.reads(cur.a, got.stopped ? { source: sid, from: began } : null);
        if (got.short) { behind = true; if (++shorts < SHORTS_MAX) continue; break; }
        if (!got.ok) { await this.editState(cur.a, (st) => recordFailure(st, sid, { error: got.error, kind: got.kind ?? "failed", now })); return { ok: false, error: got.error }; }
        const page = got.page;
        // Looked at again before anything of the page goes further (a review included): the agent, its watch, the
        // source's approval and pin, and the preset, provider, model, effort and account it reviews on. Paused, stopped
        // or expired meanwhile: dropped quietly. Its approval, pin or engine changed: a gap. No cursor moved either way.
        now = clock();
        const after = await this.current(ws, agentId, gen, sid, identity, now, print);
        if (!after && await this.lapsed(ws, agentId, gen, sid, now)) return dropped;
        if (!after && print && (await this.connPrint(ws, cur.src)) !== print) {
          await this.editState(cur.a, (st) => recordFailure(st, sid, { error: CONNECTION_MOVED, kind: "access", now })).catch(() => {});
          return dropped;
        }
        const engineMoved = (x, y) => ["account", "preset", "provider", "model", "effort"].some((k) => (x[k] ?? null) !== (y[k] ?? null));
        if (!after || engineMoved(after.a, cur.a)) {
          await this.editState(cur.a, (st) => recordFailure(st, sid, { error: "The source, its agent or its watch changed while it was read: that page was dropped, nothing from it was reviewed", kind: "approval", now })).catch(() => {});
          return dropped;
        }
        cur = after;
        for (const g of page.gaps ?? []) if (!gapsNow.some((x) => x.ref === g.ref)) gapsNow.push(g);
        const freshNow = freshItems(st0, sid, page);
        // What a turn reads of them: all, but for the assistant's messages of a task that was put away.
        const toRead = own ? notGone(own, sid, freshNow) : freshNow;
        let ops = [], plan = null, keep = freshNow, next = page.next, more = page.more;
        if (toRead.length) {
          if (turnsLeft(cur.a, st0, now) <= 0) {
            await this.editState(cur.a, (st) => recordWaiting(st, sid, { why: "Waiting: the daily limit on automatic turns is reached. New messages wait for tomorrow's turns.", now }));
            return { ok: true, waiting: true, turns, saved };
          }
          if (own && openCount(own) >= OPEN_MAX) {
            await this.editState(cur.a, (st) => recordWaiting(st, sid, { why: `Waiting: ${OPEN_MAX} tasks are open. New messages wait until some are done or put away.`, now }));
            return { ok: true, waiting: true, turns, saved };
          }
          const obs = toRead.slice(0, REVIEW_MAX).map((it) => (own ? { ...observation(sid, it, MESSAGE_SEEN), where: whereOf(cur.src, it.thread) } : observation(sid, it)));
          const r = own ? await this.sort(cur.a, cur.watch, obs, own, now) : await this.review(cur.a, cur.watch, obs, st0.findings, now);
          if (r.used !== false) turns++;
          if (!r.ok) {
            await this.editState(cur.a, (st) => recordFailure(useTurns(st, r.used === false ? 0 : 1, now), sid, { error: r.error, kind: r.kind ?? "review", now, own: true, until: r.until ?? null }));
            return { ok: false, error: r.error, turns };
          }
          const v = own ? validateTasks(r.review, r.given) : validateReview(r.review, obs, st0);
          if (!v.ok) {
            await this.editState(cur.a, (st) => recordFailure(useTurns(st, 1, now), sid, { error: "The review's answer was refused: it cited what it wasn't given or broke the format", kind: "review", now }));
            return { ok: false, error: v.error, turns };
          }
          if (own) plan = v.plan; else ops = v.ops;
          // Only the reviewed part of a long page counts as seen: the position stays, so the rest comes again.
          if (toRead.length > obs.length) { const ids = new Set(obs.map((o) => o.id)); keep = freshNow.filter((it) => ids.has(it.id)); next = cursor; more = true; }
        }
        // Saved only if everything is still as approved, looked at again under the lock.
        let lost = false;
        now = clock();
        await this.editState(cur.a, async (stLocked) => {
          const again = await this.current(ws, agentId, gen, sid, identity, now, print);
          // Made the assistant, or no longer it, meanwhile: this answer is of the other kind.
          if (!again || (await this.files.is(again.a)) !== Boolean(own)) { lost = true; return stLocked; }
          const st = fresh(stLocked);
          const batch = plan ? await this.saveSorted(again.a, sid, plan, { from: cursor, next, more, owner, seen: Object.fromEntries(keep.map((it) => [it.id, it.revision])), skipped: next === page.next ? page.skipped ?? [] : [] }, now) : null;
          const mode = again.a.mode === "live" ? "live" : "trial";
          let s2 = recordSkipped(applyReview(st, { source: sid, page: { ...page, items: keep, next }, ops, now, mode }), sid, next === page.next ? page.skipped : [], now);
          if (toRead.length) s2 = useTurns(s2, 1, now);
          if (batch) s2 = { ...s2, batch: { ...(s2.batch ?? {}), [sid]: batch } };
          // What it couldn't read (coverage gaps): kept with when each began, the selection as it was; cleared once a
          // whole pass reads everything.
          const prev = st.checks?.[sid]?.missing ?? [];
          const missing = gapsNow.map((g) => ({ ref: g.ref, name: g.name, why: g.why, since: prev.find((p) => p.ref === g.ref)?.since ?? now }));
          const c2 = { ...s2.checks[sid] };
          if (missing.length) c2.missing = missing; else if (!more) delete c2.missing;
          s2 = { ...s2, checks: { ...s2.checks, [sid]: c2 } };
          const raised = own ? { state: s2, raised: [] } : raiseDue(s2, now, { dueWithin: again.watch?.alert?.dueWithin ?? DUE_WITHIN_MIN, until: again.watch?.until ?? null, mode });
          s2 = raised.state;
          // A new source's first read is a baseline: what it finds outstanding is in the report, with no burst of
          // retrospective notices (its events are marked passed, quietly). It lasts until its last page is saved, kept in
          // the state (baseline[source]) across pages, daily limits and interrupted checks.
          const inBaseline = Boolean(st.baseline?.[sid]) || (cursor === null && !(st.checks?.[sid]?.lastOk));
          if (inBaseline) {
            const touched = new Set([...ops.map((o) => o.key), ...raised.raised]);
            s2 = markQuiet(s2, pendingEvents(again.a, s2, now).filter((e) => e.kind === "finding" && touched.has(e.id)).map((e) => e.key), now);
            if (batch) s2 = { ...s2, ...fromStart(s2, (await this.files.tasks(again.a)).file, sid, keep.map((it) => it.id), now) };
            const b = { ...(s2.baseline ?? {}) };
            if (more) b[sid] = true; else delete b[sid];
            s2 = { ...s2, baseline: b };
          }
          return s2;
        });
        if (lost) {
          if (print && (await this.connPrint(ws, cur.src)) !== print) await this.editState(cur.a, (st) => recordFailure(st, sid, { error: CONNECTION_MOVED, kind: "access", now })).catch(() => {});
          return dropped;
        }
        saved++;
        behind = more;
        if (!more) break;
      }
      if (behind) await this.editState(cur.a, (st) => recordBehind(st, sid, now));
    } catch (e) {
      // Herdr's own error (not the source's output): the warning says so, and the position is kept.
      out = { ok: false, error: String(e?.message ?? e) };
      await this.editState(a0, (st) => recordFailure(st, sid, { error: `The check stopped on an error in Herdr: ${String(e?.message ?? e).slice(0, 120)}`, kind: "failed", now })).catch(() => {});
    } finally {
      await this.editState(a0, (st) => { const c = { ...(st.checks?.[sid] ?? {}) }; delete c.checking; return { ...st, checks: { ...st.checks, [sid]: c } }; }).catch(() => {});
    }
    return { ...out, turns, saved, pages };
  }

  // The source's command, its input from a private file. { ok, page } or { ok: false, error, kind }.
  async fetchPage(a, src, cursor, now, again = false) {
    const dir = `${this.root()}/${a.ws}/${a.id}`;
    const input = `${dir}/.input-${src.id}.json`;
    const text = JSON.stringify({ version: 1, source: src.id, cursor, now: new Date(now).toISOString(), limit: src.limit, preview: false, ...(again ? { again } : {}) });
    try {
      await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
      const old = await this.read(input);
      await this.writeTextFile(input, text, old);
      const argv = [...secretWords(this.secretCli(), a.ws, src.secretEnv, SOURCE_TIMEOUT_MS),
        "env", `HERDR_ALWAYS_SCOPE=${src.scope}`, `HERDR_ALWAYS_SOURCE=${src.id}`, "sh", "-c", 'exec sh -c "$1" <"$2"', "sh", src.command, input];
      let r;
      const limit = src.meta?.connection ? CONNECTOR_TIMEOUT_MS : SOURCE_TIMEOUT_MS + (src.secretEnv?.length ? 5000 : 0);
      try { r = await this.exec(argv[0], argv.slice(1), { cwd: src.folder, timeout: limit }); }
      catch (e) { const stopped = /took longer|timed? ?out/i.test(String(e?.message ?? e)); return { ok: false, stopped, error: stopped ? `The check took over ${limit > SOURCE_TIMEOUT_MS + 5000 ? `${Math.round(limit / 60e3)} minutes` : "a minute"} and was stopped` : "The check couldn't start", kind: "timeout" }; }
      // Never what it printed on stderr: only its exit, and herdr-ws-secret's refusal by its kind, in fixed words.
      const refusal = r.code === 125 ? /^herdr-ws-secret: (not_found|expired|refused|denied|broker_down|failed): /m.exec(String(r.stderr ?? ""))?.[1] : null;
      if (refusal) return { ok: false, error: SECRET_WORDS[refusal] ?? SECRET_WORDS.failed, kind: "access" };
      if (src.meta?.connection && r.code === CONNECTOR_SHORT) return { ok: false, short: true };
      if (r.code !== 0) {
        // A connected account's reader says why in fixed words (connector-slack-read.mjs's exit codes), never its stderr.
        let said = src.meta?.connection ? CONNECTOR_EXIT[r.code] ?? null : null;
        // Needs attention: what Herdr wrote on the connection (which account, what stopped, where it's fixed), when there is.
        if (said && r.code === 13) {
          const f = parseConnections(await this.read(`${this.home()}/${CONNECTORS_DIR}/${a.ws}/connections.json`)).file;
          const why = f?.connections.find((x) => x.id === src.meta.connection)?.why;
          if (why) said = `${why}. Nothing was read`;
        }
        return { ok: false, error: said ? `${said}: the last position is kept` : `The check ended with exit ${r.code}: the last position is kept`, kind: said && ![6, 8, 19].includes(r.code) ? "access" : "failed" };
      }
      const bytes = utf8Length(r.stdout);
      if (bytes > PAGE_MAX_BYTES) return { ok: false, error: `The check printed ${Math.round(bytes / 1024)} KiB, over 64 KiB: refused`, kind: "invalid" };
      let page;
      try { page = JSON.parse(String(r.stdout ?? "")); } catch { return { ok: false, error: "The check's page isn't complete JSON: refused, the last position kept", kind: "invalid" }; }
      const v = validatePage(page, { limit: src.limit, cursor, bytes, folders: src.folders, origins: src.origins });
      if (!v.ok) return { ok: false, error: `The check's page was refused: ${v.error}`, kind: "invalid" };
      return { ok: true, page };
    } finally {
      await this.exec("rm", ["-f", input]).catch(() => {});
    }
  }

  // One review turn (reviewPrompt, REVIEW_SCHEMA). { ok, review } or { ok: false, error, kind, used? }.
  async review(a, watch, obs, findings, now) {
    const r = await this.model(a, reviewPrompt({ agent: a, watch, observations: obs, findings, now }), { work: "sorting", kind: "review", file: ".review-prompt.txt", what: "review" });
    return this.reviewed(r);
  }
  reviewed(r) {
    if (!r.ok) return r;
    const p = parseEngineOutput(r.provider, r.stdout, r.last);
    if (!p.ok) { const b = blockerOf(`${p.error} ${r.stderr ?? ""}`); return { ok: false, error: b ? `${b}: sign in to its account, then Check now` : "The review gave no usable answer: the page comes again on the next check", kind: b ? "access" : "review" }; }
    return p;
  }

  // The assistant's turn: a page's messages sorted into tasks, beside those open now. As review(), with given: what the
  // answer is checked against.
  async sort(a, watch, obs, file, now) {
    const rows = openForCheck(file), spaces = placesFor(this.defs(), (await this.files.assistant()).file.spaces);
    const given = { observations: numbered(obs), open: askedOf(rows, await this.files.bodies(a, rows)), spaces };
    const schema = taskSchema(given.observations.map((o) => o.n), given.open.map((t) => t.n), spaces.map((x) => x.id), [...new Set(spaces.flatMap((x) => x.projects))]);
    const r = await this.model(a, taskPrompt({ agent: a, watch, ...given, now }), { work: "sorting", kind: "review", schema, file: ".review-prompt.txt", what: "review" });
    const out = this.reviewed(r);
    return out.ok ? { ...out, given } : out;
  }
  // What it sorted, in the tasks as they are now, with the page's position noted. Under the workspace's lock, before the
  // state is written. Returns the note's id, which the state keeps.
  async saveSorted(a, sid, plan, page, now) {
    const { file, text } = await this.files.tasks(a);
    if (file.corrupt) throw new Error("its tasks file is damaged");
    const rows = [...plan.attach, ...plan.settled].map((x) => file.tasks[x.id]).filter(Boolean);
    // A project by its folder from here on. A workspace switched off since the messages were sorted is taken back out.
    const tasks = plan.tasks.map((t) => ({ ...t, project: t.project ? folderOf(this.defs(), t.ws, t.project) : null }));
    const r = applyTasks(file, { ...plan, tasks }, { now, bodies: await this.files.bodies(a, rows) }), id = `${Math.floor(now).toString(36)}-${(file.rev + 1).toString(36)}`;
    const kept = leaveSpaces(r.file, offSpaces((await this.files.assistant()).file), now);
    await this.files.saveTasks(a, text, noteBatch(kept, sid, { ...page, id }), r.bodies);
    return id;
  }
  // The report the chat and the summaries read: the assistant's tasks are its findings there. texts: the messages with them.
  async report(a, st, { texts = false } = {}) {
    if (st.corrupt || !belongsTo(a, st) || !(await this.files.is(a))) return { st, file: null };
    const { file } = await this.files.tasks(a);
    if (file.corrupt) return { st, file: null };
    const rows = texts ? Object.values(file.tasks).sort((x, y) => (y.updated ?? 0) - (x.updated ?? 0)).slice(0, 60) : [];
    const out = toFindings(file, st, { bodies: await this.files.bodies(a, rows) });
    // A finding from its trial is a task like any other since it's the assistant.
    return { st: { ...out, findings: Object.fromEntries(Object.entries(out.findings).map(([k, { trial: _, ...f }]) => [k, f])) }, file };
  }

  // One isolated, tool-free turn for an agent (engineArgv: Claude, Codex or Pi), on its account or not at all, its
  // prompt in a private file in the agent's folder handed on standard input, removed afterwards (with Codex's answer
  // shape, its last message, its empty working folder and its throwaway home). Its output is handed back to be parsed and classified,
  // never kept as it is. { ok, stdout, stderr, last, provider } or { ok: false, error, kind, used: false when nothing
  // was sent }.
  // schema: the answer's shape when it isn't the kind's own. kind of a failure: "access" (sign in), "plan" (with until, when
  // it says), "model" (it isn't there, or the account can't use it: no turn, and no other model instead), "timeout", "review".
  // work: "sorting" | "writing", the kind of work it's counted as (costs.js), also when it failed, was refused or was cancelled.
  async model(a, prompt, opts) {
    const { spent = null, ...r } = await this.turn(a, prompt, opts);
    if (spent) this.costs.add(a, { work: opts.work, ...spent });
    return r;
  }
  // The turn itself, with what it cost beside its answer (spent, costfacts spentOf).
  async turn(a, prompt, { work, kind = "review", schema = engineSchema(kind), file, what = "review", timeout = REVIEW_TIMEOUT_MS }) {
    const eng = this.engine(a, work);
    const provider = eng.provider;
    const runs = eng.preset && !a.provider ? `${a.preset} runs ${provider}` : `${PROVIDER_NAMES[provider] ?? provider} isn't one`;
    if (!SUPPORTED_PROVIDERS.includes(provider)) return { ok: false, used: false, error: `${runs}: the ${what} needs Claude, Codex or Pi, which run isolated and without tools`, kind: "review" };
    const dir = `${this.root()}/${a.ws}/${a.id}`, path = `${dir}/${file}`;
    // Its account as the launcher would pick it (pinfacts preflight on Settings > Accounts): a pinned account that's
    // missing or signed out stops it, never falling back to another. Pi has no accounts there.
    const look = await this.accountLook(provider, eng.account ?? "");
    if (!look.go) return { ok: false, used: false, error: look.note ?? "Its account isn't available: nothing was sent", kind: "access" };
    const env = ACCOUNT_PROVIDERS.includes(provider) ? envFor(provider, look.id ?? "main", { home: this.home(), env: {} }) : { set: {} };
    // Codex: its answer's shape, its last message, an empty folder of its own (0700) it starts in, and a throwaway
    // CODEX_HOME (0700) holding only a link to the account's auth.json, so none of the person's instructions, skills,
    // hooks or config in the account's own home reach the turn.
    const tag = file.replace(/^\.|\.txt$/g, "");
    const schemaFile = `${dir}/.${tag}-schema.json`, outFile = `${dir}/.${tag}-last.txt`, emptyDir = `${dir}/.${tag}-empty`, codexHome = `${dir}/.${tag}-codex-home`;
    if (provider === "codex") env.set = { ...env.set, CODEX_HOME: codexHome };
    const acct = ["env", "-u", "CLAUDECODE", ...Object.entries(env.set).map(([k, v]) => `${k}=${v}`)];
    const argv = engineArgv({ provider, model: eng.model, effort: eng.effort, kind, schema, schemaFile, outFile, emptyDir });
    const text = provider === "pi" ? `${prompt}\n${engineNote(kind, schema)}` : prompt;
    try {
      await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
      await this.writeTextFile(path, text, await this.read(path));
      if (provider === "codex") {
        await this.exec("rm", ["-rf", emptyDir, outFile, codexHome]).catch(() => {});
        await this.exec("mkdir", ["-m", "700", emptyDir, codexHome]);
        await this.exec("ln", ["-s", look.authFile, `${codexHome}/auth.json`]);
        await this.writeTextFile(schemaFile, JSON.stringify(strictSchema(schema)), await this.read(schemaFile));
      }
      try {
        const r = await this.exec("sh", ["-c", 'f=$1; shift; exec "$@" <"$f"', "sh", path, ...acct, ...argv], { cwd: provider === "codex" ? emptyDir : dir, timeout });
        // A nonzero exit is never an answer, whatever it printed: only its sign-in trouble is told apart.
        const said = `${r.stdout ?? ""} ${r.stderr ?? ""}`, own = ownSaid(r), failed = r.code !== 0 || /"is_error":\s*true/.test(r.stdout ?? "");
        const gone = failed && noModel(own), spent = spentOf({ provider, asked: eng.model, r, kind: !failed ? null : gone ? "model" : planLimit(own) ? "plan" : blockerOf(own) ? "access" : null });
        if (gone) return { ok: false, used: false, spent, error: noModelWords(work, eng), kind: "model" };
        if (failed && planLimit(own)) {
          const until = resetOf(own, this.clock());
          return { ok: false, spent, error: `The ${what}'s account reached its plan's usage limit${until ? `, until ${localIso(until).slice(0, 16).replace("T", " ")}` : ""}`, kind: "plan", until };
        }
        if (r.code !== 0) return { ok: false, spent, error: blockerOf(said) ? `The ${what}'s account needs a sign-in: sign in to it, then try again` : `The ${what} ended with exit ${r.code}: nothing was taken from it`, kind: blockerOf(said) ? "access" : "review" };
        const last = provider === "codex" ? await this.read(outFile) : null;
        return { ok: true, spent, stdout: r.stdout, stderr: r.stderr, last, provider };
      } catch (e) {
        return { ok: false, spent: spentOf({ provider, asked: eng.model, error: String(e?.message ?? e) }), error: /took longer/i.test(String(e?.message ?? e)) ? `The ${what} took over ${Math.round(timeout / 60e3)} minutes and was stopped (a sign-in or a permission may be waiting)` : `The ${what} couldn't start`, kind: "timeout" };
      }
    } finally {
      await this.exec("rm", ["-rf", path, schemaFile, outFile, emptyDir, codexHome]).catch(() => {});
    }
  }

  // --- the conversation: asked from the agent's screen, answered here, never waiting for a check nor counted as one ---

  // Held for a moment at a time. One that a stopped program left counts for a minute, and nobody answers until then.
  async chatLocked(a, fn) {
    const lock = chatLockPath(this.home(), a);
    await this.exec("mkdir", ["-p", "-m", "700", `${this.root()}/${a.ws}/${a.id}`]).catch(() => {});
    const r = await this.exec("sh", ["-c", LOCK_SH, "sh", lock, "100", "60"], { timeout: 20000 }).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw new Error("the conversation is busy");
    try { return await fn(); } finally { await this.exec("rm", ["-rf", lock]).catch(() => {}); }
  }
  async editChat(a, fn) {
    return this.chatLocked(a, async () => {
      const path = chatPath(this.home(), a);
      const text = await this.read(path);
      const c = text == null ? emptyChat(a) : parseChat(text);
      if (c.corrupt) throw new Error(`the conversation's file is damaged (${c.corrupt}): it was left as it is`);
      if (!chatBelongs(a, c)) throw new Error("this conversation belongs to an earlier agent of that name");
      const next = await fn(c);
      if (next && next !== c) await this.writeTextFile(path, serializeChat(next), text);
      return next ?? c;
    });
  }
  // The screen's requests (.chat-in/*.json) taken into chat.json, then removed. Returns how many.
  async chatTake(a, now = this.clock()) {
    const dir = chatInDir(this.home(), a);
    const ls = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1 | grep "\\.json$" | sort', "sh", dir]).catch(() => ({ code: 1, stdout: "" }));
    const names = String(ls.stdout ?? "").split("\n").filter((n) => /^[A-Za-z0-9._-]+\.json$/.test(n));
    if (!names.length) return 0;
    const reqs = [];
    for (const n of names) {
      let j = null;
      try { j = JSON.parse((await this.read(`${dir}/${n}`)) ?? "null"); } catch { j = null; }
      const r = chatRequest(j);
      reqs.push({ name: n, req: r.ok ? r.req : null });
    }
    reqs.sort((x, y) => (x.req?.at ?? 0) - (y.req?.at ?? 0)); // a Cancel comes after the message it cancels, whatever they're called
    // A Cancel lets go of the answer under way here, but not when its message is being answered again by now: another take had it already, and
    // it was tried again since. Looked up under the lock, where that's settled, and let go of once it's saved.
    let gos = [];
    await this.editChat(a, (c) => {
      const next = reqs.reduce((acc, x) => (x.req ? takeRequest(acc, x.req, now) : acc), c);
      gos = reqs.filter((x) => x.req?.kind === "cancel" && next.running?.id !== x.req.turn).flatMap((x) => [this.onCancel?.(a, x.req.turn), this.offs.get(`${a.ws}/${a.id}/${x.req.turn}`)]);
      return next;
    });
    for (const x of reqs) await this.exec("rm", ["-f", `${dir}/${x.name}`]).catch(() => {});
    for (const go of gos) go?.();
    return reqs.length;
  }
  // One waiting request answered (the oldest), from the saved report and the conversation so far. Returns its id or null.
  // What the person types is answered from the setup alone first (onSetup: nothing a source returned gets there). Only when
  // that says it's a question about the day does the turn below answer it from the report, and it can change nothing.
  // The assistant's messages are answered with its tasks instead (assistchat.js).
  // skip(turn): one that's left to somebody else for now. A message that only a window can answer (kind "setup") is always left to it.
  async chatAnswer(a, now = this.clock(), { skip = () => false } = {}) {
    let req = null;
    const live = runsChecks(a), mine = live && (await this.files.is(a)), by = Math.random().toString(36).slice(2, 12);
    const left = (t) => skip(t) || (t.kind === "setup" && !this.onSetup && !(mine && takes(t)));
    await this.editChat(a, (c) => { req = nextRequest(c, now, { skip: left }); return req ? startAnswer(c, req.id, now, by) : c; });
    if (!req) return null;
    req = { ...req, by };
    // What a phone may hear of, as it is now: those that were off when it was asked count as off, too.
    const phone = req.from === "phone", isOff = phone ? await offNow(this.home(), this.exec) : null, was = new Set((req.without ?? []).map(fold)), off = (id) => phone && (isOff(id) || was.has(fold(id))), none = !phone || (!isOff.any && !was.size);
    if (off(a.ws)) { await this.giveChat(a, req, { error: "This workspace is switched off for phones: nothing was asked" }); return req.id; }
    let st = parseState((await this.read(statePath(this.home(), a))) ?? "");
    let file = null;
    if (live) ({ st, file } = await this.report(a, st, { texts: true }));
    if (mine && takes(req)) { await answerChat(this, a, req, { st, file, off, none }, now); return req.id; }
    if (req.kind === "setup") {
      if (!(await this.onSetup(a, mine ? { ...req, alone: true } : req, { report: live }))) return req.id;
      req = { ...req, kind: "ask" };
      if (mine) { await answerChat(this, a, req, { st, file, off, none }, now); return req.id; }
    }
    const defs = this.defs() ?? [], seen = phone ? litWorld({ a, st, file, defs }, { off, none }) : { a, st };
    st = seen.st;
    const findings = !st.corrupt && belongsTo(a, st) ? st.findings : {};
    const findingsState = !st.corrupt && belongsTo(a, st) ? st : null;
    const c0 = parseChat((await this.read(chatPath(this.home(), a))) ?? "");
    const turns = phone ? litTurns(c0.turns, { off, none }) : c0.turns, watch = (a.watches ?? [])[0] ?? null;
    const about = aboutOf({ a: seen.a, findings: Object.values(findings), turns: turnsTold(turns, req) }, ownerIn(defs));
    const day = dayEvidence(seen.a, st.corrupt ? null : st, dayKey(now));
    // Cancel frees the conversation at once; what comes later is dropped. Each turn has a file of its own, since a cancelled
    // one still runs and removes its own.
    const key = `${a.ws}/${a.id}/${req.id}`;
    let let_go;
    const gone = new Promise((res) => { let_go = () => res(null); });
    this.offs.set(key, let_go);
    const asked = this.askChat(a, req, chatPrompt({ agent: a, watch, findings, turns, request: req, now, day }), { work: "writing", kind: "chat", file: `.chat-prompt-${Math.random().toString(36).slice(2, 10)}.txt`, what: "answer" });
    const r = await Promise.race([asked, gone]).finally(() => { if (this.offs.get(key) === let_go) this.offs.delete(key); });
    if (!r) return req.id;
    let answer;
    if (!r.ok) answer = { error: r.error, why: r.why };
    else {
      const p = parseChatOutput(r.stdout, r.provider, r.last);
      answer = p.ok ? { reply: p.reply, draft: p.draft, refs: citedRefs(findingsState, p.cites), gaps: coverageGaps(seen.a, findingsState, now), about }
        : { error: blockerOf(`${p.error} ${r.stderr ?? ""}`) ? "Its account needs a sign-in: sign in, then ask again" : "No answer came back: ask again" };
    }
    await this.giveChat(a, req, answer);
    return req.id;
  }
  giveChat(a, req, answer) { return this.editChat(a, (c) => (mayAnswer(c, req) ? giveAnswer(c, req.id, answer, this.clock()) : c)); }
  // The one place where a chat asks a model. A message from a phone counts as one of the day's turns, whoever answers it, and with none
  // left no model is asked; one written on the Mac does neither, also when the background runner answers it. Booked before, and given
  // back when nothing was sent. One that was begun and never ended counted already (booked).
  async askChat(a, req, prompt, opts) {
    if (req.from !== "phone") return this.model(a, prompt, opts);
    const at = this.clock(), day = dayKey(at), mark = (booked) => this.editChat(a, (c) => (mayAnswer(c, req) ? { ...c, turns: c.turns.map((t) => (t.id === req.id ? { ...t, booked } : t)) } : c));
    if (req.booked !== day) {
      const got = await this.locked(a.ws, () => this.bookTurn(a, 1, at, at)).catch(() => null);
      if (!got) return { ok: false, used: false, ...(got === false ? { why: "limit", error: "Today's limit is used up: nothing was asked. Try again tomorrow" } : { error: "Its saved report couldn't be written, so nothing was asked: try again" }) };
      await mark(day);
    }
    const r = await this.model(a, prompt, opts);
    if (r.used === false) { await this.locked(a.ws, () => this.bookTurn(a, -1, at, this.clock())).catch((e) => this.log(`always-on: a turn wasn't given back: ${String(e?.message ?? e)}`)); await mark(null); }
    return r;
  }
  // Take what's asked, then answer it all, one at a time.
  async chatPump(a) {
    await this.chatTake(a);
    for (let i = 0; i < 5; i++) if (!(await this.chatAnswer(a))) break;
  }

  // --- notices: each change once, from whoever runs the checks, under the lock ---

  // The agent's pending events (and a summary due now) as one notice, inside its watch's active hours. Marked first,
  // under the lock, then posted: a crash after marking loses a notice, never doubles one (the report keeps it).
  // The one exception to the hours: a summary set right at their end (the closing summary) comes after they end, alone.
  // The assistant's tasks are told with them, in the hours of any of its watches (its last ones' when none is on). In its trial
  // they're only marked, so going live tells of none of them.
  async deliver(a0, now = this.clock()) {
    const own = await this.files.is(a0), quiet = own && a0.mode === "trial", tells = (a) => own && (quiet || tasksNow(a, now));
    if ((a0.mode !== "live" && !quiet) || a0.paused) return null;
    // Needs you, for a morning message that's due: read before any lock.
    const who = own ? (await this.files.assistant()).file : null, morning = own && !quiet && dayDue(a0, parseState((await this.read(statePath(this.home(), a0))) ?? ""), who, now) === "morning";
    const inbox = morning ? await readInbox(this, now, 200).catch(() => null) : null;
    const closing = (a) => ["morning", "evening"].some((k) => summaryWhen(a, k, now) === "closing");
    if (!(a0.sources ?? []).some((s) => liveNow(a0, s.id, now)) && !closing(a0) && !tells(a0)) return null;
    const held = await this.exec("sh", ["-c", LOCK_SH, "sh", checkLockPath(this.home(), a0), "1", String(CHECK_STALE_S)], { timeout: 10000 }).catch(() => ({ code: 1 }));
    if (held.code !== 0) return null; // a check of it is running: after it
    let notice = null, summaryText = null, summaryInbox = null, about = null, a = a0;
    try {
      await this.editState(a0, async (st) => {
        // Looked at again under the lock: the agent as it is now, live, not paused; only what belongs to a source whose
        // watch is active (not paused, stopped or expired) and in its hours is noticed (F7), summaries included.
        a = (await this.agents(a0.ws)).find((x) => x.id === a0.id && x.gen === a0.gen) ?? null;
        if (!a || a.mode !== a0.mode || a.paused) return st;
        if (quiet) {
          const { file } = await this.files.tasks(a), l = file.corrupt ? [] : taskEvents(file, st.delivered);
          const next = markQuiet(st, l.map((e) => e.key), now);
          // Its first message comes on the first morning after its trial.
          return dayDue(a, st, who, now) === "morning" ? noteSummary(next, "morning", now) : next;
        }
        const ok = new Set((a.sources ?? []).filter((s) => liveNow(a, s.id, now)).map((s) => s.id));
        // The assistant: of its report only a source that can't be read is told here, and the summary reads its tasks.
        const { st: told, file } = await this.report(a, st);
        const events = pendingEvents(a, st, now).filter((e) => !(file && e.kind === "finding")).filter((e) => (e.kind === "gap" ? (e.ids ?? [e.id]).some((id) => ok.has(id)) : ok.has(st.findings[e.id]?.source)));
        if (file && tells(a)) events.push(...taskEvents(file, st.delivered));
        let due = file ? dayDue(a, st, who, now) : summaryDue(a, st, now);
        if (due && !ok.size && summaryWhen(file && due === "morning" ? withMorning(a, now) : a, due, now) !== "closing") due = null;
        if (due === "morning" && file && !morning) due = null; // Needs you wasn't read for it: the next look does both
        const since = Number(st.summaries?.toldAt ?? who?.since ?? 0);
        const sum = !due ? null : !file ? daySummary(a, told, due, now) : due === "evening" ? eveningMessage(a, told, file, now)
          : morningMessage(a, told, { file, who, inbox, now, bodies: await this.files.bodies(a, Object.values(file.tasks).filter((r) => (r.updated ?? 0) > since).slice(0, 200)) });
        if (!events.length && !due) return st;
        let next = markDelivered(st, events.map((e) => e.key), now);
        if (due) next = noteSummary(next, due, now);
        if (sum?.noted) next = { ...next, summaries: { ...next.summaries, ...sum.noted } };
        // No change since the last summary: noted quietly, no interruption.
        const summary = sum?.changed ? sum : null;
        // The assistant says so in one line in its chat.
        if (summary || (file && sum)) { summaryText = sum.text; summaryInbox = sum.inbox ?? null; about = aboutOf({ a, file, findings: summaryOf(told), rows: sum.told ?? [], news: sum.news ?? [], inbox: sum.inboxOf ?? [] }, ownerIn(this.defs() ?? [])); }
        notice = a.alerts?.desktop === false ? null : noticeOf(a, events, { preview: a.alerts?.preview === true, summary });
        return next;
      });
    } finally { await this.exec("rm", ["-rf", checkLockPath(this.home(), a0)]).catch(() => {}); }
    const id = `sum-${now.toString(36)}`, said = { id, role: "agent", kind: "summary", text: summaryText, at: now, about: about ?? ["?"], ...(own ? { own: true } : {}) };
    if (summaryText && a) await this.editChat(a, (c) => ({ ...c, turns: summaryInbox ? withInbox([...c.turns, said], id, summaryInbox) : [...c.turns, said] })).catch(() => {});
    if (notice && this.post) { try { await this.post(notice); } catch (e) { this.log(`always-on: notice failed: ${String(e?.message ?? e)}`); } }
    return notice;
  }
}
