// Reading what the assistant's Claude accounts have (assistant/conns.mjs), and keeping it beside its tasks (usesfacts.js says how).
// The presses that open Setup or a Start card ask for a look (assistant.js); a start asks for what's true now (assistwork.js).
// Nothing is read while a lock is held or a page is drawn.
import { connsPath } from "./assistfacts.js";
import { LIST_RUN_MS, parseConns, connectorsOf, listStale, toolsStale, reading } from "./usesfacts.js";

const EMPTY = { at: null, servers: null, failed: null, reading: null, tools: null };

export class Conns {
  // work: the AssistWork, for its host: home, exec, files (AssistFiles), appHome, clock.
  constructor(work) { this.w = work; }
  path(a) { return connsPath(this.w.home(), a); }
  script() { return `${this.w.appHome?.() || `${this.w.home()}/.config/herdr-app`}/mods/ws-switcher/assistant/conns.mjs`; }

  async file(a) { return parseConns(await this.w.files.read(this.path(a))); }
  async account(a, id) { const f = await this.file(a); return Object.hasOwn(f.accounts, id) ? f.accounts[id] : null; }
  // One account's entry changed by fn(entry), which hands back the new one, or null to leave it. Answers what it handed back.
  edit(a, id, fn) {
    return this.w.files.locked(a.ws, async () => {
      const path = this.path(a), text = await this.w.files.read(path), f = parseConns(text), next = fn(Object.hasOwn(f.accounts, id) ? f.accounts[id] : EMPTY);
      if (!next) return null;
      // The one just changed goes last: the oldest are left out when there are many.
      const accounts = { ...f.accounts };
      delete accounts[id];
      await this.w.files.writeTextFile(path, `${JSON.stringify({ ...f, rev: f.rev + 1, accounts: { ...accounts, [id]: next } })}\n`, text);
      await this.w.exec("chmod", ["600", path]).catch(() => {});
      return next;
    });
  }
  async run(what, id, ...more) {
    try {
      const r = await this.w.exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", this.script(), what, id, ...more], { timeout: LIST_RUN_MS });
      const j = r.code === 0 ? JSON.parse(String(r.stdout ?? "").trim().split("\n").pop()) : null;
      return Array.isArray(j?.servers) ? j : null;
    } catch { return null; }
  }

  // The list, read again when it's old: not twice at once, whichever window asks. The old one stays until there's a new one.
  async look(a, id) {
    if (!(await this.edit(a, id, (e) => (listStale(e, this.w.clock()) && !reading(e, this.w.clock()) ? { ...e, reading: this.w.clock() } : null)))) return;
    await this.list(a, id);
  }
  async list(a, id) {
    const got = await this.run("list", id), now = this.w.clock();
    return this.edit(a, id, (e) => (got ? { ...e, at: now, servers: got.servers, failed: null, reading: null } : { ...e, failed: now, reading: null }));
  }
  // The tools of the three an agent can only read with, the same way.
  async lookTools(a, id) {
    const idle = (e) => toolsStale(e, this.w.clock()) && !reading(e.tools, this.w.clock());
    if (await this.edit(a, id, (e) => (idle(e) ? { ...e, tools: { at: null, names: null, failed: null, ...e.tools, reading: this.w.clock() } } : null))) await this.tools(a, id);
  }
  async tools(a, id) {
    // A server known by its address alone is named here, since the run that lists the tools is told no address.
    const known = connectorsOf((await this.account(a, id))?.servers).filter((c) => c.read).flatMap((c) => c.rules);
    const got = await this.run("tools", id, known.join(",")), now = this.w.clock(), names = Array.isArray(got?.names) ? got.names : null;
    await this.edit(a, id, (e) => ({ ...e, tools: names ? { at: now, names, failed: null, reading: null } : { at: null, names: null, failed: now, reading: null } }));
    return got;
  }

  // For a start: the servers an account has, read again when the list is old. null: there is no list.
  async servers(a, id) {
    const e = await this.account(a, id);
    return (listStale(e, this.w.clock()) ? await this.list(a, id) : e)?.servers ?? null;
  }
}
