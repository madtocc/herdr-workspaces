// What the assistant looks up before the person looks, for whoever runs its checks, as the replies are (assistown.js: booked, one
// at a time, after the checks). The steps and the words are in assistfacts.js ("what it looks up by itself").
//
// 1. The question: AlwaysRunner.model(), a turn with no tools that sees one task. It counts as one of the day's checks.
//    lookGate then says in code whether it may be asked; if not, the task waits for the person's Start with why.
// 2. The run: assistant/look.mjs, a program of its own that holds Claude to the web, or to a copy of one project's files. It's
//    told the question and nothing else (webAsk), and the project's folder, from the workspace's own list. It counts as one of
//    the day's research, given back only when nothing was sent. One the person asked for in the chat (askedLook) counts in its cost alone. The task is `looking` meanwhile, and Stop ends it (end).
// What it answers is other people's text too: checkClaims keeps what has a page or a file that was really read.
import { statePath, turnsLeft, dayKey, parseEngineOutput, blockerOf } from "./alwaysfacts.js";
import { noModelWords } from "./costfacts.js";
import { KNOBS } from "./knobs.js";
import { LEASE_MS, REPLY_KEEP, MESSAGE_MAX, QUESTION_LEN, refKey, putRow, change, move, logged, emptyBody, line, long, isCut, liveRun, replyTo, talkOf, lookKey, lookLease, lookReady, lookTries, wantsLook, looksDue, looksLost,
  looksLeft, askedLook, lookWaits, lookBack, lookReturns, lookEnds, lookProjects, lookFolder, lookSchema, lookPrompt, readQuestion, lookGate, peopleIn, webAsk, checkClaims, offSpaces } from "./assistfacts.js";
import { OwnWork, PAUSE, TRIES, without, liveRuns, count } from "./assistown.js";

const RUN_MS = LEASE_MS - 20e3; // look.mjs ends by itself at 4 minutes
// look.mjs's reasons: those from before anything was sent, and those after which a second try would only do the same.
const UNSENT = ["request", "missing", "old", "norepo", "nocommit", "empty", "big", "partial", "git"], ONCE = [...UNSENT, "given", "stray"];

// Why a question may not be asked, by the names, links and workspaces there are at this moment (lookGate); null: it may.
export function gateFor(a, defs, q, row, body) {
  const texts = [...Object.values(body.texts), body.again?.text ?? "", ...row.refs.map((r) => r.url ?? "")];
  return lookGate(q, { people: [...peopleIn(row, texts), ...(a.sources ?? []).map((s) => s.meta?.meName).filter(Boolean)], spaces: (defs ?? []).flatMap((d) => [d?.name, d?.id].filter(Boolean)), texts });
}

export class LookWork extends OwnWork {
  waiting(file, now, by) {
    const lost = looksLost(file, now);
    if (lost.length || (by.research && looksLeft(file, by, now) > 0) || looksDue(file, now).some(askedLook)) return [...lost, ...looksDue(file, now)];
    return lookWaits(file, by, Infinity, now) === file ? [] : looksDue(file, now);
  }
  async one({ a, who, file, st, now }) {
    const left = turnsLeft(a, st, now), changed = lookWaits(file, who.by, left, now);
    if (changed !== file) { await this.files.editTasks(a, async (f) => ({ file: lookWaits(f, who.by, left, now) })); return true; }
    const mayBy = who.by.research && looksLeft(file, who.by, now) > 0;
    if (this.held(a, file, now)) return false;
    // The gate knows the workspaces' names from here: before they're read, nothing goes out.
    if (!(this.work.defs() ?? []).some((d) => d?.id === a.ws)) return false;
    const row = looksDue(file, now).find((r) => (askedLook(r) || mayBy) && (left > REPLY_KEEP || lookReady(r)) && !this.stuck(a, file, now, lookReady(r) ? "research" : "sorting"));
    if (!row) return false;
    let done;
    if (lookReady(row)) {
      const b = await this.bookRun(a, row.id);
      if (!b.lease) return Boolean(b.file);
      const got = await this.run(a, b).catch((e) => ({ ok: false, why: "failed", error: String(e?.message ?? e) }));
      this.spent(a, got);
      done = await this.finish(a, b, got);
    } else {
      if (!(await this.whole(a, row))) return true;
      const b = await this.bookQuestion(a, row.id);
      if (!b.lease) return Boolean(b.file);
      done = await this.settle(a, b, await this.question(a, b.row).catch((e) => ({ ok: false, error: String(e?.message ?? e) })));
    }
    if (!done) this.rest = this.work.clock() + PAUSE;
    return done;
  }
  // Tasks that a stop of Herdr or the Mac's sleep left `looking`: that run is ended if it's still there, and they're back where
  // they were. Also while the assistant is paused.
  async mend(a, file, now) {
    const lost = looksLost(file, now);
    for (const r of lost) {
      const l = file.runs[lookLease(r.id)];
      if (l) await this.end(a, r.id, l.at).catch((e) => this.work.log(`${r.id}: ${String(e?.message ?? e)}`));
      await this.files.editTasks(a, async (f) => {
        const x = f.tasks[r.id], k = lookLease(r.id);
        if (x?.state !== "looking" || f.runs[k]?.at !== l?.at) return null;
        return { file: { ...putRow(f, lookReturns(x, l?.back, x.look, now)), runs: without(f.runs, k) } };
      });
    }
    return lost.length > 0;
  }
  async may(file, now, r) { const { by } = (await this.files.assistant()).file; return (askedLook(r) || (by.research && looksLeft(file, by, now) > 0)) && !liveRun(file, now); }
  async bodyOf(a, r) { return (await this.files.bodies(a, [r]))[r.id] ?? emptyBody(); }

  // --- the question ---

  bookQuestion(a, id) {
    const now = this.work.clock();
    return this.files.editTasks(a, async (file) => {
      const r0 = Object.hasOwn(file.tasks, id) ? file.tasks[id] : null;
      if (!r0 || !wantsLook(r0) || lookReady(r0) || !(await this.may(file, now, r0))) return {};
      const n = lookTries(r0, "ask") + 1, key = lookKey(r0);
      if (n > TRIES) return { file: putRow(file, lookEnds(r0, { to: "over", why: "unasked" }, null, now)) };
      if (!(await this.turn(a, 1, now, now))) return {};
      // Off or over the limit until now: it says so no more. Else nobody's view of the task changes.
      const why = lookBack(r0).split("/")[1] || null, r = why === r0.why ? r0 : change(r0, { why }, now);
      const lease = { task: id, kind: "question", for: key, rev: r.rev, at: now, until: now + LEASE_MS, n }, row = { ...r, look: { key, to: "ask", why: null, n } };
      return { lease, row, file: { ...putRow(file, row), runs: { ...liveRuns(file, now), [lookLease(id)]: lease } } };
    });
  }
  // The texts of the messages it's about: a reply's conversation, or all of a question's own.
  talk(row, body) {
    const to = replyTo(row), refs = row.kind === "reply" && to ? talkOf(row, to) : [...row.refs].sort((x, y) => (Date.parse(x.at) || 0) - (Date.parse(y.at) || 0));
    return refs.map((r) => {
      const key = refKey(r), was = body.texts[key] ?? "", g = body.again;
      return { by: r.by || "somebody", at: r.at, text: long(isCut(was) && g?.key === key && ["same", "edited"].includes(g.state) ? g.text : was, MESSAGE_MAX) };
    }).filter((m) => m.text);
  }
  // { ok, q: { needs, question, project } }, or as AlwaysRunner.model says that it didn't.
  async question(a, booked) {
    const row = (await this.files.tasks(a)).file.tasks[booked.id] ?? booked, body = await this.bodyOf(a, row), messages = this.talk(row, body);
    if (!messages.length) return { ok: false, error: "Herdr doesn't have the message any more" };
    const projects = await this.projects(row), names = Object.keys(projects).slice(0, 40);
    const r = await this.work.always().model(a, lookPrompt({ title: row.title, ask: body.ask, messages, projects: names, now: this.work.clock() }), { work: "sorting", kind: "review", schema: lookSchema(names), file: `.look-${row.id}.txt`, what: "question" });
    if (!r.ok) return r;
    const p = parseEngineOutput(r.provider, r.stdout, r.last), q = p.ok ? readQuestion(p.review, names) : null;
    if (!p.ok && blockerOf(`${p.error} ${r.stderr ?? ""}`)) return { ok: false, kind: "access", error: "Its account needs a sign-in: sign in to it, then try again" };
    return q ? { ok: true, q } : { ok: false, error: "The answer held no question" };
  }
  // The projects of its workspace; none of one that's switched off.
  async projects(row) { return row.ws && !offSpaces((await this.files.assistant()).file).includes(row.ws) ? lookProjects(this.work.defs(), row.ws) : {}; }
  gate(a, q, row, body) { return gateFor(a, this.work.defs(), q, row, body); }
  // What came of the question's turn, on the task: whether it was one.
  async settle(a, { lease, row }, got) {
    const k = lookLease(row.id), log = [];
    let kept = false;
    await this.files.editTasks(a, async (file) => {
      const l = file.runs[k], now = this.work.clock();
      if (!l || l.at !== lease.at) return null; // given up on since
      const r = Object.hasOwn(file.tasks, row.id) ? file.tasks[row.id] : null, over = { ...file, runs: without(file.runs, k) }, unsent = got.used === false;
      if (unsent) await this.turn(a, -1, l.at, now);
      const later = !got.ok && (unsent || ["plan", "access", "model"].includes(got.kind));
      if (later) Object.assign(over, this.holding(a, file, got, now, "sorting"));
      if (!r) return { file: over };
      const untried = (x) => ({ file: putRow(over, x.look?.to === "ask" ? { ...x, look: { ...x.look, n: Math.max(0, l.n - 1) } } : x) });
      if (r.rev !== l.rev || !wantsLook(r) || lookKey(r) !== l.for) { log.push("its question was dropped"); return untried(r); }
      if (!got.ok) { log.push(got.error); return later ? untried(r) : { file: l.n < TRIES ? over : putRow(over, lookEnds(r, { to: "over", why: "unasked" }, null, now)) }; }
      kept = true;
      const body = await this.bodyOf(a, r), was = body.look?.claims?.length ? body.look : null, { needs, question, project } = got.q;
      // Nothing more to find out: what was found for an earlier message is still the answer.
      if (needs === "none") return { file: putRow(over, { ...r, look: { key: l.for, to: was ? "over" : "none", why: null } }) };
      const folder = needs === "files" ? lookFolder(this.work.defs(), r.ws, project ?? r.project) : null, named = project ?? (folder ? r.project : null);
      const waits = this.gate(a, got.q, r, body) ?? (needs === "files" && !folder ? { why: "project" } : null), { earlier: _, ...before } = was ?? {};
      const look = { key: l.for, needs, question: long(question, QUESTION_LEN * 2), project: named, at: now, waits, ...(was ? { earlier: before } : {}) };
      log.push(waits ? `research waits: ${waits.why}` : `to look up: ${needs}`);
      const next = waits ? lookEnds(r, { to: "wait", why: waits.why }, null, now) : { ...r, look: { key: l.for, to: needs, why: null, n: 0 } };
      return { file: putRow(over, { ...next, body: r.body + 1 }), bodies: { [r.id]: waits ? logged({ ...body, look }, "Looking it up waits for your Start", now) : { ...body, look } } };
    });
    this.work.log(`${row.id}: ${log[0] ?? "nothing to look up"}`);
    return kept;
  }

  // --- the run ---

  bookRun(a, id) {
    const now = this.work.clock();
    return this.files.editTasks(a, async (file) => {
      const r = Object.hasOwn(file.tasks, id) ? file.tasks[id] : null;
      if (!r || !wantsLook(r) || !lookReady(r) || !(await this.may(file, now, r))) return {};
      const body = await this.bodyOf(a, r), q = body.look, n = lookTries(r) + 1, k = lookLease(id), to = r.look.to;
      if (q?.key !== r.look.key || q.needs !== to || !q.question) return { file: putRow(file, { ...r, look: null }) };
      // Looked at again: a workspace, a name or a project may be another one since the question was written.
      const folder = to === "files" && Object.keys(await this.projects(r)).length ? lookFolder(this.work.defs(), r.ws, q.project) : null;
      const waits = n > TRIES ? { why: "failed" } : this.gate(a, q, r, body) ?? (to === "files" && !folder ? { why: "project" } : null);
      if (waits) return { file: putRow(file, { ...lookEnds(r, { to: "wait", why: waits.why }, null, now), body: r.body + 1 }), bodies: { [id]: logged({ ...body, look: { ...q, waits } }, "Looking it up waits for your Start", now) } };
      const row = move(r, "looking", null, { now, look: { ...r.look, n } }), lease = { task: id, kind: "look", for: r.look.key, rev: row.rev, at: now, until: now + LEASE_MS, n, back: lookBack(r), ...(askedLook(r) ? { asked: true } : {}) };
      return { lease, row, q, folder, file: { ...putRow(file, row), days: lease.asked ? file.days : count(file.days, dayKey(now), "research", 1), runs: { ...liveRuns(file, now), [k]: lease } } };
    });
  }
  // The private file a run is asked in, which also names it for Stop.
  askPath(a, id, at) { return statePath(this.files.home(), a).replace(/\/state\.json$/, `/.look-${id}-${Number(at).toString(36)}.json`); }
  async node(args, timeout) {
    const r = await this.work.exec("sh", ["-c", 'unset NODE_DEBUG NODE_OPTIONS; exec node "$@"', "sh", `${this.mods()}/ws-switcher/assistant/look.mjs`, ...args], { timeout });
    try { return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop()); } catch { return null; }
  }
  async run(a, { lease, q, folder }) {
    const { account } = await this.work.ownAccount(a), e = this.work.always().engine(a, "research"), path = this.askPath(a, lease.task, lease.at);
    if (!account) return { ok: false, why: "signed-out", unsent: true };
    const ask = { ...(q.needs === "web" ? webAsk(q.question) : { kind: "files", question: q.question, project: folder }), model: e.model, ...(KNOBS.claude.effort.levels.includes(e.effort) ? { effort: e.effort } : {}), account };
    try {
      await this.files.writeTextFile(path, JSON.stringify(ask), null);
      await this.work.exec("chmod", ["600", path]).catch(() => {});
      return (await this.node([path], RUN_MS)) ?? { ok: false, why: "failed" };
    } catch (e2) {
      await this.end(a, lease.task, lease.at).catch(() => {});
      throw e2;
    } finally { await this.work.exec("rm", ["-f", path]).catch(() => {}); }
  }
  // What it cost, whatever becomes of its answer (costs.js). A run that nothing was sent for is none, and neither is one that its
  // account refused before it cost anything.
  spent(a, got) {
    const why = got.ok ? null : got.why, usd = got.usage?.costUSD ?? null;
    if (!got.unsent && !UNSENT.includes(why) && (usd > 0 || !["signed-out", "plan", "model"].includes(why))) this.work.always().costs?.add(a, { work: "research", model: got.usage?.model ?? this.work.always().engine(a, "research").model, usd });
  }
  // A run ended, wherever it was started: its Claude too, also when look.mjs itself is gone. One that has just begun may not have
  // its folder yet: without its file it doesn't go on, and it's looked for again.
  async end(a, id, at) {
    const path = this.askPath(a, id, at);
    await this.work.exec("rm", ["-f", path]).catch(() => {});
    for (let i = 0; i < 4; i++) {
      if ((await this.node(["stop", path], 20000))?.stopped || this.work.clock() - at > 15e3) return;
      await this.work.exec("sleep", ["0.4"]).catch(() => {});
    }
  }
  // What came of a run, on its task: whether it's settled, whatever the answer.
  async finish(a, { lease, row }, got) {
    const k = lookLease(row.id), why = got.ok ? null : got.why;
    let done = false, said = "";
    await this.files.editTasks(a, async (file) => {
      const l = file.runs[k], now = this.work.clock();
      if (!l || l.at !== lease.at) { said = "its look was stopped"; return null; }
      const r = Object.hasOwn(file.tasks, row.id) ? file.tasks[row.id] : null, over = { ...file, runs: without(file.runs, k) }, cost = Number(got.usage?.costUSD) || 0;
      if (!l.asked && (got.unsent || why === "model" || UNSENT.includes(why))) over.days = count(over.days, dayKey(l.at), "research", -1);
      if (cost) over.days = count(over.days, dayKey(l.at), "researchUSD", cost);
      const back = (n) => putRow(over, r.state === "looking" ? lookReturns(r, l.back, r.look && { ...r.look, n }, now) : r);
      if (r?.state !== "looking" || r.rev !== l.rev) { said = "its look was dropped: the task changed"; return { file: r ? back(l.n - 1) : over }; }
      const body = await this.bodyOf(a, r), found = got.ok ? checkClaims(got) : { claims: [], read: got.kind === "files" ? [] : checkClaims({ kind: "web", read: got.read }).read };
      const end = (to, w, words) => ({ file: putRow(over, { ...lookEnds(r, { to, why: w }, l.back, now), body: r.body + 1 }),
        bodies: { [r.id]: logged({ ...body, look: { ...body.look, ...found, waits: w ? { why: w } : null, local: Number(got.local) > 0, left: got.left ?? null, usage: got.usage ?? null, doneAt: now } }, words, now) } });
      done = true;
      if (got.ok) { said = found.claims.length ? "looked it up" : "looked it up and found nothing"; return end("over", found.claims.length ? null : "nothing", found.claims.length ? "Looked it up" : "Looked it up and found nothing"); }
      said = `its look ended: ${why}`;
      if (["signed-out", "plan"].includes(why)) {
        // The same account as its checks: everything by itself waits for it, and this was no try. Another one: only this task does.
        if (this.work.always().engine(a).provider !== "claude") return end("wait", "account", "It couldn't be looked up");
        done = false;
        over.hold = this.holdFor(a, { until: got.until, error: why === "plan" ? "Its account reached its plan's usage limit" : "Its account is signed out" }, now);
        return { file: back(l.n - 1) };
      }
      // Its model isn't there: it waits for another one, and this was no try.
      if (why === "model") {
        done = false;
        Object.assign(over, this.holding(a, file, { kind: "model", error: noModelWords("research", this.work.always().engine(a, "research")) }, now, "research"));
        return { file: back(l.n - 1) };
      }
      if (ONCE.includes(why)) return end("wait", why === "request" ? "failed" : why, "It couldn't be looked up");
      if (l.n >= TRIES) return end("wait", "failed", "It couldn't be looked up");
      done = false;
      return { file: back(l.n) };
    });
    this.work.log(`${row.id}: ${line(said, 200)}`);
    return done;
  }
}
