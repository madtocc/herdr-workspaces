// Reading what the assistant's Claude accounts have (assistant/conns.mjs), and keeping it beside its tasks (usesfacts.js says how).
// at: whose list, { account, folder }: the account's own without a folder (Setup's), else what an agent started there has.
// The presses that open Setup or a Start card ask for a look (assistant.js); a start asks for what's true now (assistwork.js).
// Nothing is read while a lock is held or a page is drawn.
import { connsPath } from "./assistfacts.js";
import { LIST_RUN_MS, TOOLS_RUN_MS, parseConns, listKey, listStale, toolsStale, reading } from "./usesfacts.js";

const EMPTY = { at: null, servers: null, failed: null, why: null, reading: null, tools: null };

export class Conns {
  // work: the AssistWork, for its host: home, exec, files (AssistFiles), appHome, clock.
  constructor(work) { this.w = work; }
  path(a) { return connsPath(this.w.home(), a); }
  script() { return `${this.w.appHome?.() || `${this.w.home()}/.config/herdr-app`}/mods/ws-switcher/assistant/conns.mjs`; }

  async file(a) { return parseConns(await this.w.files.read(this.path(a))); }
  // One entry changed by fn(entry), which hands back the new one, or null to leave it. Answers what it handed back.
  edit(a, at, fn) {
    const id = listKey(at.account, at.folder);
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
  // What the script says: { servers, names? }, servers being null in a folder that Claude doesn't trust (why); null: nothing.
  async run(what, at) {
    try {
      const r = await this.w.exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", this.script(), what, at.account, ...(at.folder ? [at.folder] : [])], { timeout: what === "tools" ? TOOLS_RUN_MS : LIST_RUN_MS });
      const j = r.code === 0 ? JSON.parse(String(r.stdout ?? "").trim().split("\n").pop()) : null;
      return Array.isArray(j?.servers) || j?.why === "trust" ? j : null;
    } catch { return null; }
  }

  // The list, read again when it's old: not twice at once, whichever window asks. The old one stays until there's a new one.
  async look(a, at) {
    if (!(await this.edit(a, at, (e) => (listStale(e, this.w.clock()) && !reading(e, this.w.clock()) ? { ...e, reading: this.w.clock() } : null)))) return;
    const got = await this.run("list", at);
    await this.edit(a, at, (e) => this.with(e, got));
  }
  with(e, got) {
    const now = this.w.clock();
    if (!got) return { ...e, failed: now, reading: null };
    // A list says no tools: what a start knew one by is kept.
    const kind = (s) => s.kind ?? (e.servers ?? []).find((x) => x.name === s.name && x.project === s.project)?.kind;
    return got.servers ? { ...e, at: now, servers: got.servers.map((s) => (kind(s) ? { ...s, kind: kind(s) } : s)), failed: null, why: null, reading: null } : { ...e, at: now, servers: null, failed: now, why: got.why, reading: null, tools: null };
  }
  // The tools of the three an agent can only read with, the same way.
  async lookTools(a, at) {
    const idle = (e) => toolsStale(e, this.w.clock()) && !reading(e.tools, this.w.clock(), TOOLS_RUN_MS);
    if (await this.edit(a, at, (e) => (idle(e) ? { ...e, tools: { at: null, names: null, failed: null, ...e.tools, reading: this.w.clock() } } : null))) await this.tools(a, at);
  }
  // What there is at this moment, tools and all, for a start too: { servers, names }, or null. The list kept is this one then, so
  // the card that said "Look again" shows it.
  async tools(a, at) {
    const got = await this.run("tools", at), now = this.w.clock(), names = Array.isArray(got?.names) ? got.names : null;
    const kept = await this.edit(a, at, (e) => ({ ...(got ? this.with(e, got) : e), ...(got && !got.servers ? {} : { tools: names ? { at: now, names, failed: null, reading: null } : { at: null, names: null, failed: now, reading: null } }) }));
    // As kept: one that was known by its tools before and doesn't answer now is still that.
    return got?.servers ? { ...got, servers: kept?.servers ?? got.servers } : null;
  }
}
