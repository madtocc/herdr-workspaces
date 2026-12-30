// The assistant's files, read and written the same way by whoever has them: the switcher's store (assistant.js, the
// person's presses), the checks (alwaysrun.js) and what follows its agents, in a window or the background runner.
// assistfacts.js has their shape and rules.
//
// Locks: assistant.json's first, then workspaces' own in the order of their ids. A lock goes stale after 30 s, so nothing
// slow (a program, a model, git) runs while one is held.
// The order of a change: a task's long texts under a new number, then tasks.json, whose row names that number. A stop in
// between leaves the old texts in force and a file no row names, which sweepBodies removes an hour later.
import { ROOT, LOCK_SH, lockPath, plainId, dayKey } from "./alwaysfacts.js";
import { assistantPath, assistantLock, parseAssistant, serializeAssistant, isAssistant, tasksPath, parseTasks, serializeTasks, emptyTasks, bodyDir, bodyName, bodyPath,
  parseBody, serializeBody, handPath, sweep } from "./assistfacts.js";

const SWEEP_MS = 3600e3;
// What's refused, in the words the page shows, and why in one word for a phone.
const no = (why, text) => Object.assign(new Error(text), { why });

export class AssistFiles {
  constructor({ home, exec, readTextFile, writeTextFile }) {
    Object.assign(this, { home, exec, readTextFile, writeTextFile });
    this.swept = new Map(); // agent folder -> when its unnamed files were last removed
    this.dayOf = new Map(); // agent -> the day its old tasks were last taken out
  }
  async read(path) { try { return await this.readTextFile(path); } catch { return null; } }

  async holding(lock, dir, fn) {
    await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
    const r = await this.exec("sh", ["-c", LOCK_SH, "sh", lock, "50"], { timeout: 20000 }).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw no("busy", "Another window or the background runner is saving the assistant's tasks: try again");
    try { return await fn(); } finally { await this.exec("rm", ["-rf", lock]).catch(() => {}); }
  }
  // fn while holding a workspace's lock, or several's.
  async locked(ws, fn) {
    const ids = [...new Set([ws].flat())].sort();
    if (!ids.every(plainId)) throw new Error("No such workspace");
    const take = (i) => (i === ids.length ? fn() : this.holding(lockPath(this.home(), ids[i]), `${this.home()}/${ROOT}/${ids[i]}`, () => take(i + 1)));
    return take(0);
  }
  lockedAssistant(fn) { return this.holding(assistantLock(this.home()), `${this.home()}/${ROOT}`, fn); }

  // assistant.json: { file, text }, text being what a write compares with.
  async assistant() { const text = await this.read(assistantPath(this.home())); return { file: parseAssistant(text), text }; }
  async saveAssistant(file, text) {
    const path = assistantPath(this.home());
    await this.writeTextFile(path, serializeAssistant(file), text);
    await this.exec("chmod", ["600", path]).catch(() => {});
  }
  async is(a) { return isAssistant((await this.assistant()).file, a); }

  // An agent's tasks.json: { file, text }. One of an earlier agent of that name is told as damaged, and never written.
  async tasks(a) {
    const text = await this.read(tasksPath(this.home(), a)), file = parseTasks(text);
    if (!file.corrupt && file.gen && file.gen !== a.gen) return { file: { ...emptyTasks(), corrupt: "an earlier agent's" }, text };
    return { file, text };
  }
  // The long texts of these rows: { [task id]: body }. One that can't be read is left out.
  async bodies(a, rows) {
    const got = await Promise.all(rows.map(async (r) => [r.id, parseBody(await this.read(bodyPath(this.home(), a, r)))]));
    return Object.fromEntries(got.filter(([, b]) => b));
  }
  // The tasks saved: bodies ({ [task id]: body }) under the number their row names now, then tasks.json. Under the lock.
  async saveTasks(a, text, file, bodies = {}) {
    const ids = Object.keys(bodies), path = tasksPath(this.home(), a), wrote = [];
    if (ids.length) await this.exec("mkdir", ["-p", "-m", "700", bodyDir(this.home(), a)]);
    for (const id of ids) {
      // A file is there already when an earlier try stopped before its row was saved: no row names it, so it's written over.
      const p = bodyPath(this.home(), a, file.tasks[id]);
      await this.writeTextFile(p, serializeBody(bodies[id]), await this.read(p));
      wrote.push(p);
    }
    const next = { ...file, gen: a.gen, rev: (Number(file.rev) || 0) + 1 };
    if (wrote.length) await this.exec("chmod", ["600", ...wrote]).catch(() => {});
    await this.writeTextFile(path, serializeTasks(next), text);
    await this.exec("chmod", ["600", path]).catch(() => {});
    return next;
  }
  // The assistant's tasks changed by fn(file), which hands back { file, bodies?, … } or nothing to leave them as they are;
  // what it handed back is returned. Refused when the agent isn't the assistant any more: that's looked at under the lock.
  editTasks(a, fn) {
    return this.locked(a.ws, async () => {
      if (!(await this.is(a))) throw no("gone", `${a.name ?? "That agent"} isn't your assistant any more`);
      const { file, text } = await this.tasks(a);
      if (file.corrupt) throw no("damaged", `Its tasks file is damaged (${file.corrupt}): nothing was changed`);
      const out = await fn(file);
      if (!out?.file || out.file === file) return out ?? {};
      return { ...out, file: await this.saveTasks(a, text, out.file, out.bodies) };
    });
  }

  // Once a day: what's past its time leaves (done tasks after 14 days), also when nothing else changes the tasks.
  async sweepDone(a, now = Date.now()) {
    const key = `${a.ws}/${a.id}`, day = dayKey(now);
    if (this.dayOf.get(key) === day) return false;
    this.dayOf.set(key, day);
    const past = (file) => { const s = sweep(file, now); return Object.keys(s.tasks).length < Object.keys(file.tasks).length ? s : null; };
    const { file } = await this.tasks(a);
    if (file.corrupt || !past(file)) return false;
    await this.editTasks(a, async (f) => { const s = past(f); return s ? { file: s } : null; });
    return true;
  }
  // Once an hour: texts no row names, and what a press left behind, when they're older than an hour. A file a change is
  // about to name is newer than that, so this needs no lock; tasks.json is read first for the same reason.
  async sweepBodies(a, now = Date.now()) {
    const dir = bodyDir(this.home(), a), hand = handPath(this.home(), a, "x").replace(/\/[^/]*$/, "");
    if (now - (this.swept.get(dir) ?? 0) < SWEEP_MS) return 0;
    this.swept.set(dir, now);
    const { file } = await this.tasks(a);
    if (file.corrupt) return 0;
    const named = new Set(Object.values(file.tasks).map((r) => bodyName(r.id, r.body)));
    const r = await this.exec("sh", ["-c", 'for d in "$1" "$2"; do [ -d "$d" ] && find "$d" -type f -name "*.json" -mmin +60; done; true', "sh", dir, hand]).catch(() => ({ stdout: "" }));
    const old = String(r.stdout ?? "").split("\n").filter((p) => p.startsWith(`${hand}/`) || (p.startsWith(`${dir}/`) && !named.has(p.slice(dir.length + 1))));
    for (let i = 0; i < old.length; i += 200) await this.exec("rm", ["-f", ...old.slice(i, i + 200)]).catch(() => {});
    return old.length;
  }
}
