// One agent's request for a one-time read on a phone: what would be read, with which account, and the person's yes or no.
//
//   read_one   { ws, read, follow? }           the page: who asks, what for, the accounts, what was found by that name
//   read_pick  { ws, read, account, found? }   an account picked: it's looked up there by name, and nothing of it is read. found: one of
//                                              several of that name. It's no press: what's picked is asked for again by the signed one
//   read_allow { ws, text, sig }               allowed once. Only ever signed (actsigned.js, "read")
//   read_deny  { ws, read, act }               no
//
// `seen` stands for all that the page shows of what would be read. It's there only while one thing was found on one account, and what's signed has it, so
// it's compared with the request as it is right before. The one claim is connectors/cli.js answer's, under the connectors' own lock: it reads
// only if the request still says what `seen` was made from, and only once, whoever else answers. It takes a press for 15 seconds, so one
// that was stopped can't count later. How far a request is stands in its own file, and nothing is kept of it here but a look that runs.
//
// What stands in a request is text that an agent wrote.

import crypto from "node:crypto";
import fs from "node:fs";
import { DIR, LOOKUPS, askWords, lookupRun, serviceOf, shownOf, requestId } from "../connfacts.js";
import * as A from "../actsigned.js";
import { unbase64, LONGEST } from "../signfacts.js";
import { short } from "./homes.js";

const CLAIM = 15000;           // ms in which a press may still count
const FIND = 4 * 60000;        // of a look by name: a few short runs
const PINS = 5000;             // how long an answer waits for one of several to be taken
const STEP = 100;
const FOUND = 20;
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const no = (why, more) => ({ is: "no", why, ...more }), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const ADDRESS = /[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+/;
const wordOf = (id) => `f${sha(String(id)).slice(0, 10)}`;
const GONE = { state: "gone" };

export class Reads1 {
  // does: does.js. rows(ws id): its connected accounts as Settings says them (accounts.js), or null.
  constructor({ gate, reads, does, rows, now = Date.now, log = () => {} }) {
    Object.assign(this, { gate, reads, shows: reads.shows, does, rows, now, log, finds: new Map(), counts: new Map() });
    does.kind("read-allow", { judge: (x) => this.judge(x), tells: (x) => this.tells(x) }).kind("read-deny", { judge: (x) => this.judge(x), tells: (x) => this.tells(x) });
    gate.add("read_one", "one", async (phone, a, _l, [w]) => { await reads.ready(); return this.page(w.id, a.read, phone); }, null, false, { what: "needs" })
      .add("read_pick", "one", async (phone, a, _l, [w]) => { await reads.ready(); return this.pick(w.id, a, phone); })
      .add("read_allow", "one", async (phone, a, _l, [w]) => { await reads.ready(); return this.allow(w.id, a, phone); }, null, false, null, true)
      .add("read_deny", "one", async (phone, a, _l, [w]) => { await reads.ready(); return this.deny(w.id, a, phone); }, null, false, null, true);
  }

  // --- the page ---

  // The request while a phone may have it, or null. at: readshow.js places().
  its(ws, id, at = this.shows.places()) { const r = requestId(id) ? this.shows.of(ws, id) : null; return r && this.shows.shares(r, at) ? r : null; }
  stateOf(r) { return r.state !== "pending" ? r.state : this.now() >= r.expiresAt ? "expired" : this.shows.isWaiting(r) ? "waits" : "closed"; }
  byOf(r, phone) {
    if (!["reading", "done", "denied", "dismissed", "failed"].includes(r.state)) return null;
    const by = r.answeredBy?.by ?? "mac";
    return by === "mac" ? by : by === phone.id ? "this" : "phone";
  }
  // This workspace's accounts of that service by their name in Herdr. An address is in none: such a name becomes the service's, with a number.
  accounts(ws, service) {
    const rows = (this.rows(ws) ?? []).filter((x) => x.service === service), names = new Map();
    for (const [i, x] of rows.entries()) names.set(x.name, ADDRESS.test(x.name) ? `${x.serviceName} ${i + 1}` : x.name);
    const say = (s) => { if (s == null) return null; let t = String(s); for (const [n, as] of names) t = t.replaceAll(n, as); return short(t.replace(new RegExp(ADDRESS, "g"), "…"), 300); };
    return { say, list: rows.map((x) => ({ account: x.id, name: names.get(x.name), can: x.state === "works", why: x.state === "works" ? null : say(x.why) })), real: (id) => rows.find((x) => x.id === id)?.name ?? null };
  }
  picked(r, say) {
    r = this.shows.told(r);
    const f = this.finds.get(r.id), of = (account, is, more) => ({ account, is, name: null, found: null, said: null, ...more });
    if (f?.going) return of(f.account, "looking");
    if (!r.connection) return r.resolveError && f ? of(f.account, "failed", { said: say(r.resolveError) }) : null;
    const c = r.connection;
    if (r.resource) return of(c, "one", { name: short(r.resource.name, 200) });
    if (r.resolveKind === "ambiguous" && Array.isArray(r.found)) return of(c, "several", { found: r.found.slice(0, FOUND).map((x) => ({ found: wordOf(x.id), name: short(x.name, 200), more: x.main ? "" : `…${String(x.id).split("@")[0].slice(-4)}` })) });
    if (r.resolveError) return of(c, r.resolveKind === "not_found" ? "none" : "failed", { said: say(r.resolveError) });
    return of(c, this.shows.runs(r.finding) ? "looking" : "stopped");
  }
  // What the signature stands for, or null while there's nothing to allow.
  seen(r, accounts, pick) {
    const name = pick?.is === "one" && this.stateOf(r) === "waits" ? accounts.real(r.connection) : null;
    return name === null ? null : sha(JSON.stringify([shownOf(r), r.expiresAt, LOOKUPS[r.service].reaches, name]));
  }
  page(ws, id, phone) {
    const r = this.its(ws, id);
    if (!r) return GONE;
    const L = LOOKUPS[r.service], s = this.shows.session(r), accounts = this.accounts(ws, r.service), pick = this.picked(r, accounts.say), state = this.stateOf(r), told = this.shows.told(r);
    const p = {
      state, at: r.at, until: r.expiresAt, who: { name: this.shows.who(r), session: s?.id ?? null, made: s?.made ?? null }, service: { id: r.service, name: serviceOf(r.service)?.name ?? r.service },
      words: askWords(told), asks: { what: L.what, in: short(told.in, 200), from: r.from ?? null, to: r.to ?? null, page: Boolean(r.page) }, limit: r.limit, reaches: L.reaches,
      accounts: accounts.list, pick, uses: lookupRun(r.service, r.limit).words, seen: this.seen(r, accounts, pick), sign: true,
      by: this.byOf(r, phone), results: Number.isInteger(r.results) ? r.results : null, said: ["failed", "refused"].includes(state) ? accounts.say(r.why) : null,
    };
    // n: another number once anything of it is different, and never one from before a restart.
    const text = JSON.stringify([p, null]), had = this.counts.get(`${phone.id} ${r.id}`), n = had?.text === text ? had.n : Math.max(this.now(), (had?.n ?? 0) + 1);
    if (this.counts.size > 500) this.counts.clear();
    this.counts.set(`${phone.id} ${r.id}`, { text, n });
    return { state, n, ...p };
  }

  // --- an account ---

  async pick(ws, { read, account, found }, phone) {
    const at = this.shows.places(), r = this.its(ws, read, at), pid = r && at(r.terminal)?.pid, had = r && this.finds.get(r.id);
    const can = r && this.stateOf(r) === "waits" && this.accounts(ws, r.service).list.some((x) => x.account === account && x.can);
    if (!can || (had?.going && had.account === account)) return this.page(ws, read, phone);
    const args = ["preview", "--ws", ws, "--request", r.id, "--connection", account, "--root", String(pid)];
    if (found !== undefined) {
      const one = r.connection === account && !had?.going ? (Array.isArray(r.found) ? r.found : []).slice(0, FOUND).find((x) => wordOf(x.id) === found) : null;
      if (one) await Promise.race([this.shows.run([...args, "--resource", String(one.id)], PINS), wait(PINS)]);
    } else if (r.connection !== account || !r.resource) {
      const is = this.picked(r, String)?.is;
      if (r.connection !== account || had?.going || !["one", "several", "none", "looking"].includes(is)) this.find(r, account, args, had);
    }
    return this.page(ws, read, phone);
  }
  // One look at a time for a request: another account takes the place of the one that runs.
  find(r, account, args, had) {
    const f = { account, going: true };
    had?.stop?.();
    this.finds.set(r.id, f);
    this.shows.run(args, FIND, (stop) => { f.stop = stop; }).then((o) => { if (!o) this.log("a look for what an agent asks to read:", "no answer"); })
      .finally(() => {
        f.going = false; f.stop = null;
        if (this.finds.size > 50) for (const [id, x] of this.finds) if (!x.going) this.finds.delete(id);
        this.gate.nudge("needs");
      });
  }

  // --- yes and no ---

  // Why it can't be answered now, or null.
  bars(r, phone) {
    if (!r) return no("gone");
    const state = this.stateOf(r), by = this.byOf(r, phone);
    return state === "waits" ? null : by ? no("answered", { by }) : ["expired", "closed"].includes(state) ? no(state) : no("gone");
  }
  async allow(ws, { text, sig }, phone) {
    if (text === undefined || sig === undefined) return no("signature");
    const bytes = typeof text === "string" && text.length <= Math.ceil(LONGEST / 3) * 4 ? unbase64(text) : null, p = bytes && A.partsOf(bytes);
    if (!p) return no(bytes && A.otherVersion(bytes) ? "version" : "text");
    return this.does.once({ phone, ws, what: "read-allow", act: p.n, asked: [text, sig] }, async (run) => {
      const { why } = this.does.signed(run, { text, sig }, "read");
      if (why) return no(why);
      const at = this.shows.places(), r = this.its(ws, p.item, at), barred = this.bars(r, phone);
      if (barred) return barred;
      if (p.limit > r.limit) return no("limit");
      const accounts = this.accounts(ws, r.service), seen = this.seen(r, accounts, this.picked(r, String));
      if (r.connection !== p.account || seen === null || seen !== p.seen) return no("changed", { now: this.page(ws, r.id, phone) });
      const item = accounts.list.find((x) => x.account === p.account)?.name;
      const told = this.shows.told(r);
      run.begin({ look: { what: "read", on: askWords(told, { limit: p.limit, resource: told.resource.name }), how: "allow", item }, by: { read: r.id } });
      return this.answers(run, r, phone, ["--decision", "allow", "--limit", String(p.limit), "--shown", JSON.stringify(shownOf(r)), "--root", String(at(r.terminal).pid)]);
    });
  }
  deny(ws, { read, act }, phone) {
    return this.does.once({ phone, ws, what: "read-deny", act, asked: read ?? null }, async (run) => {
      const r = this.its(ws, read), barred = this.bars(r, phone);
      if (barred) return barred;
      run.begin({ look: { what: "read", on: askWords(this.shows.told(r)), how: "deny" }, by: { read: r.id } });
      return this.answers(run, r, phone, ["--decision", "deny"]);
    });
  }
  // The command that claims it, until it's known who had it. The read itself goes on without anybody here.
  async answers({ entry: x }, r, phone, how) {
    let said;
    const mine = () => { const y = this.shows.of(r.ws, r.id); return y?.answeredBy?.act === x.act ? y : null; };
    this.shows.run(["answer", "--ws", r.ws, "--request", r.id, ...how, "--by", `${phone.id}-${x.act}`, "--until", String(this.now() + CLAIM)], null).then((o) => { said = o ?? {}; this.gate.nudge("needs"); });
    for (const end = Date.now() + CLAIM + 5000; Date.now() < end && said === undefined && !mine(); ) await wait(STEP);
    const y = mine();
    if (y) return { is: "in", state: y.state };
    const now = this.shows.of(r.ws, r.id);
    if (said?.outcome === "refused" && now?.state === "refused") return no("changed", { now: this.page(r.ws, r.id, phone) });
    if (now && now.state !== "pending") return this.bars(now, phone) ?? null;
    return ["gone", "expired", "closed"].includes(said?.outcome) ? no(said.outcome) : null;
  }
  // By the files alone. One that still waits may be taken by a command that this program's last start began, until its time is up.
  judge(x) {
    const r = this.shows.of(x.ws, x.by?.read);
    if (r?.answeredBy?.act === x.act) return { is: "in" };
    if (r && r.state === "pending") { const from = x.at ?? x.how?.since; return this.now() - from < CLAIM + 1000 && this.now() >= from ? { is: "unsure", later: true } : { is: "never" }; }
    if (r) return this.byOf(r, { id: x.phone }) ? { is: "no", why: "answered" } : { is: "no", why: ["expired", "closed"].includes(r.state) ? r.state : "changed" };
    return this.used(x.ws, x.act) ? { is: "in" } : { is: "unsure" };
  }
  // Whether the connectors' own list of what was read has that press: a request is forgotten 15 minutes after its end.
  used(ws, act) { try { return fs.readFileSync(`${this.shows.home}/${DIR}/${ws}/usage.jsonl`, "utf8").includes(`"act":"${act}"`); } catch { return false; } }
  tells(x) { const r = this.shows.of(x.ws, x.by?.read); return r?.answeredBy?.act === x.act ? { state: r.state } : {}; }
}
