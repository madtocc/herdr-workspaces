// A workspace's connected accounts as a phone sees them, and Check again of one that needs attention.
//
//   rows(ws)                          the accounts in the Mac's words, or null when it can't read them
//   check(phone, { account, act }, ws)   { is: "running", at }, or "no" with why: fine, gone, mac, number
//   did(act, ws)                      what became of that press, or null: it's none of a check's
//
// What state an account is in is only ever read from the connectors' own files, which connectors/cli.js writes. How a
// check ended is kept beside it (`last`) and never makes an account work, so one without an answer changes nothing.
//
// A check runs in a group of its own, and what it says goes into a file. So it goes on when the phone's line or this
// program ends, and the next one finds it in checks.json. One at a time on this Mac, the others wait; after 4 minutes it's
// ended. None begins that nobody pressed. What a check says may hold an address: it's in no log, and its file goes at its end.
//
//   checks.json   { v: 1, runs: [{ acts: { act: phone id }, ws, account, at, began, pid, end, is, no }] }
//   at: pressed. began: null while it waits. is: works, attention or no_answer. no: why it never began.

import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DIR, plainWs, connId, parseConnections, parseAccounts, parseHolds, serviceOf, viaLabel, connectionTrouble, holdFor, holdWords } from "../connfacts.js";
import { read, write } from "./book.js";
import { no } from "./homes.js";
import { rows as processes } from "./left.js";

const LONGEST = 4 * 60000;      // a check that runs longer is ended
const GRACE = 3000;             // how long it gets to end by itself then
const WAITED = 10 * 60000;      // one that was still waiting when this program ended isn't begun later than this
const KEPT = 30 * 24 * 3600000; // how long a press is known
const MOST = 300;               // and how many of them
const BURNT = 1000;             // numbers that were asked about before they came
const ACT = /^[0-9a-f]{16}$/;
const ENDS = ["works", "attention", "no_answer"], NOS = ["fine", "gone", "mac"];
// The words of cli.js that may go to the log. Its sentences may not.
const SAID = new Set(["missing", "plan", "rate", "timeout", "failed", "refused", "tool", "stray", "output", "no_permission", "not_found", "usage", "gone", "busy"]);

const idOf = (ws) => (typeof ws === "string" ? ws : ws?.id);
const refused = (why) => ({ is: "no", why });
const isRun = (r) => r && typeof r === "object" && plainWs(r.ws) && connId(r.account) && Number.isFinite(r.at) && r.acts && typeof r.acts === "object" && Object.keys(r.acts).length > 0 && Object.keys(r.acts).every((a) => ACT.test(a))
  && [r.began, r.end].every((t) => t === null || Number.isFinite(t)) && (r.pid === null || (Number.isInteger(r.pid) && r.pid > 1))
  && (r.is === null || ENDS.includes(r.is)) && (r.no === null || NOS.includes(r.no));

export class Accounts {
  // home: whose connectors. dir: ~/.herdr/phone. onChange(ws id): what rows() says of it may have changed. may({ ws, phone }):
  // whether that phone may still see that workspace, asked right before a check that waited begins.
  // cli, longest, grace, every (ms between two looks) and gh (where it may be beside the PATH): for a test.
  constructor({ home, dir = `${home}/.herdr/phone`, node = process.execPath, cli = fileURLToPath(new URL("../connectors/cli.js", import.meta.url)), now = Date.now, log = () => {},
    onChange = () => {}, may = () => true, longest = LONGEST, grace = GRACE, every = 1000, gh = ["/opt/homebrew/bin", "/usr/local/bin"] }) {
    Object.assign(this, { home, dir, node, cli, now, log, onChange, may, longest, grace, every, gh, file: `${dir}/checks.json`, runs: null, child: null, burnt: new Set(), ending: null, stopped: false, why: null });
  }

  // --- the list ---

  rows(ws) {
    const id = idOf(ws);
    if (!plainWs(id)) return []; // the Mac keeps no accounts for such a one
    this.start();
    try {
      const { list, accounts, holds } = this.files(id), rows = list.map((c) => this.row(id, c, accounts, holds));
      this.why = null;
      return rows;
    } catch (e) {
      const why = String(e?.code ?? e?.message); // a file system's own message has the path in it
      if (why !== this.why) this.log("a workspace's connected accounts can't be read:", why);
      this.why = why;
      return null;
    }
  }
  // By this home and not through connectors/store.js, which asks for the account's own.
  files(ws) {
    const text = (name) => read(`${this.home}/${DIR}/${name}`)?.toString() ?? null, f = parseConnections(text(`${ws}/connections.json`));
    if (f.error) throw new Error(f.error);
    return { list: f.file.connections, accounts: parseAccounts(text("accounts.json")), holds: parseHolds(text("holds.json")) };
  }
  // In the order Workspace settings has: what needs attention, then what waits, else it works (ws-spaces/connview.js).
  row(ws, c, accounts, holds) {
    const mine = this.runs.filter((r) => r.ws === ws && r.account === c.id), last = mine.findLast((r) => r.is), open = mine.find((r) => !r.end);
    // accounts.json is the Mac's last look at its accounts. A check since then that found this one working knows better.
    const look = last?.is === "works" && last.began > (accounts?.at ?? 0) ? null : accounts;
    const trouble = connectionTrouble(c, look), attention = c.status !== "connected" || Boolean(trouble), via = viaLabel(c.via, accounts);
    const hold = attention ? null : holdFor(holds, ws, c.id, this.now(), c.via), mac = trouble?.fix === "confirm"; // only the person at the Mac can say that it's the same mailbox
    return {
      id: c.id, service: c.service, serviceName: serviceOf(c.service).name, name: c.name, via,
      state: attention ? "attention" : hold ? hold.kind : "works",
      why: attention ? trouble?.words ?? c.why ?? "It stopped answering" : hold ? holdWords(hold, c.name, via) : null,
      until: hold?.until ?? null, fix: attention && mac ? "mac" : null,
      check: attention && !mac ? { takes: c.via.kind === "gh" ? "nothing" : "plan", running: open?.at ?? null } : null,
      last: last ? { at: last.end, is: last.is } : null,
    };
  }

  // --- a press ---

  check(phone, { account, act }, ws) {
    const id = idOf(ws);
    if (typeof act !== "string" || !ACT.test(act)) throw no("failed", "not a number of ours");
    this.start();
    const had = this.pressed(act);
    if (had) return had.ws === id && had.account === account && had.acts[act] === phone.id ? this.said(had) : refused("number");
    if (this.burnt.has(act)) return refused("number"); // its phone was told that it never came
    if (!connId(account)) return refused("gone");
    const list = this.rows(id);
    if (!list) throw no("unreadable");
    let run = this.runs.find((r) => r.ws === id && r.account === account && !r.end);
    if (!run) {
      const why = this.cannot(list.find((a) => a.id === account));
      if (why) return refused(why);
      run = { acts: {}, ws: id, account, at: this.now(), began: null, pid: null, end: null, is: null, no: null };
      this.runs.push(run);
    }
    run.acts[act] = phone.id;
    // On the disk before anything begins. What can't be written down isn't done.
    try { this.save(); } catch (e) {
      delete run.acts[act];
      if (!Object.keys(run.acts).length) this.runs.splice(this.runs.indexOf(run), 1);
      throw no("failed", `checks.json: ${e.code ?? "can't be written"}`);
    }
    this.watch();
    if (Object.keys(run.acts).length === 1) { this.changed(id); setImmediate(() => this.next()); }
    return { is: "running", at: run.at };
  }
  cannot(row) { return !row ? "gone" : row.state !== "attention" ? "fine" : row.fix === "mac" ? "mac" : null; }

  did(act, ws = null) {
    if (typeof act !== "string" || !ACT.test(act)) return null;
    this.start();
    const had = this.pressed(act);
    if (had) return ws !== null && had.ws !== idOf(ws) ? null : had.end ? this.said(had) : { is: "running" };
    this.burnt.add(act); // one that's still on its way begins nothing any more
    if (this.burnt.size > BURNT) this.burnt.delete(this.burnt.values().next().value);
    return null;
  }
  pressed(act) { return this.runs.find((r) => Object.hasOwn(r.acts, act)); }
  said(r) { return !r.end ? { is: "running", at: r.at } : r.no ? refused(r.no) : { is: "in", at: r.end }; }

  // --- one after another ---

  next() {
    if (this.stopped || this.runs.some((r) => r.began && !r.end)) return;
    const r = this.runs.find((x) => !x.end);
    if (!r) return;
    // It may have waited: whoever pressed may be removed, the workspace switched off, the account gone or fine by now.
    const list = this.rows(r.ws), row = list?.find((a) => a.id === r.account);
    const why = !Object.values(r.acts).some((phone) => this.may({ ws: r.ws, phone })) ? "gone" : list ? this.cannot(row) : null;
    if (why) return this.end(r, { no: why });
    this.begin(r, row?.check.takes === "nothing");
  }
  begin(r, gh) {
    const env = this.env(), out = this.out(r);
    r.began = this.now();
    // Without gh, cli.js would write down that it isn't installed, and that's only true of the PATH here.
    if (gh && ![...env.PATH.split(":"), ...this.gh].some((d) => runs(`${d}/gh`))) return this.end(r, { is: "no_answer", why: "gh wasn't found" });
    let fd = null, child;
    try {
      this.save(); // before it begins: if this program ends right here, the next one begins no second one
      fs.rmSync(out, { force: true });
      fd = fs.openSync(out, "wx", 0o600);
      child = spawn(this.node, [this.cli, ...args(r)], { cwd: this.home, env, detached: true, stdio: ["ignore", fd, "ignore"] });
    } catch (e) { return this.end(r, { is: "no_answer", why: `it didn't start (${e.code ?? "?"})` }); }
    finally { if (fd !== null) fs.closeSync(fd); }
    this.child = { r };
    child.on("error", (e) => { this.child = null; if (!this.stopped) this.end(r, { is: "no_answer", why: `it didn't start (${e.code ?? "?"})` }); });
    child.on("exit", (code) => { this.child = null; this.ending = r; if (!this.stopped) this.over(r, code).catch((e) => this.log("a check of an account:", e?.code ?? e?.name)); });
    child.unref();
    r.pid = child.pid ?? null;
    this.keep();
  }
  env() { return programEnv(this.home, this.dir); }

  // Its process ended. code: null when that isn't known, because another program had begun it.
  async over(r, code = null) {
    const o = r.late || code === 5 ? null : this.answer(r);
    await this.kill(r, "SIGKILL"); // what it left running
    if (r.end || this.stopped) return;
    const is = o?.ok === true ? "works" : ["attention", "identity"].includes(o?.outcome) ? "attention" : "no_answer";
    const why = is !== "no_answer" ? null : r.late ? "it took too long" : o?.outcome === "missing" ? "claude wasn't found" : SAID.has(o?.outcome) ? o.outcome : `nothing was said${code === null ? "" : ` (exit ${code})`}`;
    this.end(r, { is, why });
  }
  // The one line cli.js says, or null.
  answer(r) {
    try { const o = JSON.parse(fs.readFileSync(this.out(r), "utf8").trim().split("\n").pop()); return typeof o?.ok === "boolean" ? o : null; } catch { return null; }
  }
  end(r, { is = null, no: not = null, why = null }) {
    if (r.end) return;
    Object.assign(r, { end: this.now(), is, no: not });
    if (why) this.log("a check of an account ended without an answer:", why);
    if (this.keep()) fs.rmSync(this.out(r), { force: true });
    this.changed(r.ws);
    setImmediate(() => this.next());
  }

  // Each second while one is open. One this program began says itself when it's over, one from before is looked for.
  watch() { this.timer ??= setInterval(() => this.look().catch((e) => this.log("a check of an account:", e?.code ?? e?.name)), this.every).unref(); }
  async look() {
    if (this.stopped || !this.runs.some((x) => !x.end)) { clearInterval(this.timer); this.timer = null; return; }
    const r = this.runs.find((x) => x.began && !x.end);
    if (!r || this.looking || this.ending === r) return; // it's over, and its exit code is being looked at
    this.looking = true;
    try {
      if (this.child?.r !== r && await this.isOver(r)) return await this.over(r);
      const age = this.now() - r.began, late = age < -60000 ? Infinity : age - this.longest; // the clock may be set back
      if (late < 0 || r.end) return;
      r.late = true;
      await this.kill(r, late < this.grace ? "SIGTERM" : "SIGKILL");
      if (late >= 2 * this.grace) this.end(r, { is: "no_answer", why: "it took too long, and couldn't be ended" });
    } finally { this.looking = false; }
  }
  async isOver(r) {
    if (r.pid === null) return Boolean(this.answer(r)); // the program before this ended while it began it: its number isn't known
    try { process.kill(r.pid, 0); } catch { return true; }
    const p = (await processes([r.pid])).get(r.pid);
    return Boolean(p) && !this.ours(r, p); // when `ps` says nothing it's asked again
  }
  // macOS gives a number out again, so it's told by what it runs and when it started, too.
  ours(r, p) {
    const after = Date.parse(p.started) - r.began;
    return p.uid === process.getuid() && p.pgid === r.pid && p.command.endsWith(` ${args(r).join(" ")}`) && after > -2000 && after < 30000;
  }
  // Its whole group: claude runs in it. While one of a group is there, nobody else gets its number.
  async kill(r, signal) {
    if (r.pid === null) return;
    if (this.child?.r !== r) {
      const group = [...(await processes([r.pid], "-g")).values()].filter((p) => p.pgid === r.pid), first = group.find((p) => p.pid === r.pid);
      if (!group.length || (first ? !this.ours(r, first) : this.now() - r.began > 2 * this.longest)) return;
    }
    try { process.kill(-r.pid, signal); } catch {}
  }

  // --- what's kept ---

  // Reads what the program before this left, and goes on with it. The first call of any kind does it too.
  start() {
    if (this.runs) return;
    this.runs = [];
    try {
      const text = read(this.file)?.toString(), o = text ? JSON.parse(text) : null;
      if (o?.v === 1 && Array.isArray(o.runs)) this.runs = o.runs.filter(isRun);
    } catch (e) { this.log("checks.json can't be read:", e.code ?? "not JSON"); }
    const now = this.now(), here = new Map();
    for (const r of this.runs) if (!r.end && !r.began && Math.abs(now - r.at) > WAITED) Object.assign(r, { end: now, is: "no_answer" });
    const there = (r) => {
      if (!here.has(r.ws)) { try { here.set(r.ws, this.files(r.ws).list.map((c) => c.id)); } catch { here.set(r.ws, null); } }
      return here.get(r.ws)?.includes(r.account) ?? true;
    };
    this.runs = this.runs.filter((r) => !r.end || Math.abs(now - r.end) < KEPT || there(r));
    const open = this.runs.filter((r) => !r.end), files = new Set(open.map((r) => this.out(r)));
    try { for (const n of fs.readdirSync(this.dir)) if (/^check-[0-9a-f]{16}\.out$/.test(n) && !files.has(`${this.dir}/${n}`)) fs.rmSync(`${this.dir}/${n}`, { force: true }); } catch {}
    if (open.length) { this.watch(); setImmediate(() => this.next()); }
  }
  // What runs goes on without this program.
  stop() { this.stopped = true; clearInterval(this.timer); this.timer = null; }

  out(r) { return `${this.dir}/check-${Object.keys(r.acts)[0]}.out`; }
  // Every open one, the last of each account that ended, and of the others the newest.
  save() {
    const last = new Map(this.runs.filter((r) => r.is).map((r) => [`${r.ws}/${r.account}`, r])), old = this.now() - KEPT;
    this.runs = this.runs.filter((r, i) => !r.end || last.get(`${r.ws}/${r.account}`) === r || (r.end > old && i >= this.runs.length - MOST));
    write(this.file, `${JSON.stringify({ v: 1, runs: this.runs.map(({ late: _late, ...r }) => r) })}\n`);
  }
  // The same where it can't be undone any more: it's written with the next one then.
  keep() { try { this.save(); return true; } catch (e) { this.log("checks.json:", e.code ?? "can't be written"); return false; } }
  changed(ws) { try { this.onChange(ws); } catch (e) { this.log("a check of an account:", e?.code ?? e?.name); } }
}

// What the CLIs need to find claude and gh, and claude its own sign-in. launchd's PATH is bare, so it's the person's.
export function programEnv(home, dir) {
  let own = "";
  try { own = fs.readFileSync(`${dir}/path`, "utf8").trim(); } catch {}
  const env = { HOME: home, PATH: `${own || `/opt/homebrew/bin:/usr/local/bin:${home}/.local/bin`}:/usr/bin:/bin:/usr/sbin:/sbin` };
  for (const k of ["USER", "LOGNAME", "SHELL", "TMPDIR", "LANG"]) if (process.env[k]) env[k] = process.env[k];
  return env;
}
const args = (r) => ["check", "--ws", r.ws, "--connection", r.account];
const runs = (file) => { try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; } };
