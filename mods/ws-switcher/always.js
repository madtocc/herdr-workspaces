// Always-on agents' store (alwaysfacts.js has the rules): the switcher's sidebar copy is the one writer of a window's
// changes to ~/.herdr/always-on. It reads every workspace's agents.json and each agent's state.json and demo.json,
// publishes them in shared "workspaces.always", reads again when anything under the folder changes, and does what the
// screens ask (shared "workspaces.always.ask", a queue as notif.js pushQueue keeps it), answering in
// "workspaces.always.answer" { [ask id]: { ok, error?, agent?, at } }.
//
// Every write is made under the lock and is also a compare-and-swap on the text it read (writeTextFile's expected):
// a file changed by anything that doesn't take the lock fails the write, and nothing is lost. A file that doesn't parse
// is never written over: it's shown as damaged, nothing runs on it, and only the person's Start again keeps it aside
// (renamed beside it, alwaysfacts corruptAside) before a fresh one is made. The folder is the person's alone (700).
//
//   workspaces.always      { at, ws: { [ws id]: { agents: [projection], corrupt? } } }: alwaysfacts projectAgent's bounded
//                          projection only (Herdr keeps shared keys in shared.json): no source text, cursor or seen list
// Writes take the workspace's lock (alwaysfacts LOCK_SH, a folder only one process can make), so the switcher in
// another window and the background runner never interleave a read and a write.
//   workspaces.always.ask  [{ id, at, action, ws, agent?, … }]:
//     create { ws, name, preset, account?, instruction, until?, project? }   a new agent, trial, with the sample watch
//     rename { ws, agent, name }
//     demo   { ws, agent, step: "start" | "next" }    the sample replayed in demo.json; start keeps a damaged one aside
//     sample { ws, agent, path, line? }               open a sample file (written beside the demo) in Files' editor
import {
  ROOT, SAMPLE, newAgent, newWatch, renameAgent, addAgent, updateAgent, takenIds, parseAgentsFile, serializeAgentsFile, agentsPath,
  stateFor, parseState, serializeState, corruptAside, statePath, replayStep, plainId, belongsTo, STORE_KEY, ASK_KEY, ANSWER_KEY, drainAsks,
  projectAgent, LOCK_SH, lockPath,
} from "./alwaysfacts.js";

const ANSWER_KEEP_MS = 60e3;

export class AlwaysStore {
  constructor({ home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile }) {
    Object.assign(this, { home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify, openFile });
    this.seen = drainAsks(shared(ASK_KEY), [], Date.now()).seen; // asks from before a reload aren't done again
    this.busy = false;
    this.dirty = true;
    this.data = { at: 0, ws: {} };
  }
  root() { return `${this.home()}/${ROOT}`; }
  async read(path) { try { return await this.readTextFile(path); } catch { return null; } }

  start(cx) {
    cx.spawn(async (cx) => {
      await this.exec("mkdir", ["-p", "-m", "700", this.root()]).catch(() => {});
      await this.exec("chmod", ["700", this.root()]).catch(() => {});
      await this.load();
      cx.notify();
      for (;;) {
        try { await this.watchFolder(this.root()); }
        catch { cx.timer.every(5000, async (cx) => { await this.load(); cx.notify(); }); return; }
        await this.load();
        cx.notify();
      }
    });
  }

  // Every workspace's agents and their two states, into shared state.
  async load() {
    const defs = (this.shared("workspaces.defs") ?? []).filter((d) => d && !d.error && plainId(d.id));
    const ws = {}, now = Date.now();
    for (const d of defs) {
      const file = parseAgentsFile(await this.read(agentsPath(this.home(), d.id)));
      const agents = [];
      for (const a of file.agents) {
        const live = await this.read(statePath(this.home(), a));
        const demo = await this.read(statePath(this.home(), a, { demo: true }));
        agents.push(projectAgent(a, { live: live == null ? null : parseState(live), demo: demo == null ? null : parseState(demo) }, { now }));
      }
      if (agents.length || file.corrupt) ws[d.id] = { agents, ...(file.corrupt ? { corrupt: file.corrupt } : {}) };
    }
    this.loadedAt = now;
    const sig = JSON.stringify(ws);
    if (sig === this.sig) return;
    this.sig = sig;
    this.data = { at: now, ws };
    this.setShared(STORE_KEY, this.data);
  }

  // fn while holding the workspace's lock (made with its folder, the person's alone).
  async locked(ws, fn) {
    if (!plainId(ws)) throw new Error("No such workspace");
    const dir = `${this.root()}/${ws}`, lock = lockPath(this.home(), ws);
    await this.exec("mkdir", ["-p", "-m", "700", dir]).catch(() => {});
    const r = await this.exec("sh", ["-c", LOCK_SH, "sh", lock, "50"]).catch(() => ({ code: 1 }));
    if (r.code !== 0) throw new Error("Another window or the background runner is saving this workspace's agents: try again");
    try { return await fn(); }
    finally { await this.exec("rm", ["-rf", lock]).catch(() => {}); }
  }

  // The screens' asks, one at a time (the 500 ms tick); the workspaces' list changed: read again.
  tick(cx) {
    if (this.busy) return;
    const sig = (this.shared("workspaces.defs") ?? []).map((d) => d?.id).join(",");
    // Snoozes and deadlines change with time alone: the projection is made again every 30 s.
    if (sig !== this.defSig || Date.now() - (this.loadedAt ?? 0) > 30000) { this.defSig = sig; this.busy = true; cx.spawn(async (cx) => { try { await this.load(); } finally { this.busy = false; } cx.notify(); }); return; }
    const { run, seen } = drainAsks(this.shared(ASK_KEY), this.seen, Date.now());
    this.seen = seen;
    if (!run.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      for (const ask of run) {
        let answer;
        try { answer = { ok: true, ...(await (ask.action === "sample" ? this.act(ask) : this.locked(String(ask.ws ?? ""), () => this.act(ask)))) }; }
        catch (e) { answer = { ok: false, error: String(e?.message ?? e) }; }
        this.answer(ask.id, answer);
      }
      try { await this.load(); } finally { this.busy = false; }
      cx.notify();
    });
  }
  answer(id, a) {
    const now = Date.now();
    const old = Object.fromEntries(Object.entries(this.shared(ANSWER_KEY) ?? {}).filter(([, v]) => now - (v?.at ?? 0) < ANSWER_KEEP_MS));
    this.setShared(ANSWER_KEY, { ...old, [id]: { ...a, at: now } });
  }

  // Commands (herdr-app do ws-switcher.always/…, a script's way in, the same as the screen's asks):
  //   always/create/<ws>/<name>        a new agent (the workspace's first preset, else claude) with the sample watch
  //   always/demo-start/<ws>/<agent>   always/demo-next/<ws>/<agent>   always/rename/<ws>/<agent>/<name>
  //   always/sample/<ws>/<agent>/<line>  the sample thread, open at that line (what a report's link does)
  async command(c, presetOf = () => "claude") {
    const [, action, ws, x, y] = String(c).split("/");
    const dec = (v) => { try { return decodeURIComponent(String(v ?? "")); } catch { return String(v ?? ""); } };
    const ask = action === "create" ? { action, ws, name: dec(x), preset: presetOf(ws) }
      : action === "demo-start" || action === "demo-next" ? { action: "demo", ws, agent: x, step: action === "demo-start" ? "start" : "next" }
      : action === "rename" ? { action, ws, agent: x, name: dec(y) }
      : action === "sample" ? { action, ws, agent: x, path: Object.keys(SAMPLE.files)[0], line: Number(y) || undefined } : null;
    if (!ask) throw new Error(`Unknown always-on command ${action}`);
    try { return await (ask.action === "sample" ? this.act(ask) : this.locked(ws, () => this.act(ask))); }
    finally { await this.load(); }
  }

  // agents.json changed by fn, compare-and-swap, once more if another window wrote it meanwhile.
  async editAgents(ws, fn) {
    if (!(this.shared("workspaces.defs") ?? []).some((d) => d.id === ws)) throw new Error("No such workspace");
    const path = agentsPath(this.home(), ws);
    const text = await this.read(path);
    const file = parseAgentsFile(text);
    if (file.corrupt) throw new Error(`${ws}'s agents file is damaged (${file.corrupt}); it was left as it is`);
    const { next, out } = fn(file);
    await this.writeTextFile(path, serializeAgentsFile(next), text);
    return out;
  }
  async agentOf(ws, id) {
    const file = parseAgentsFile(await this.read(agentsPath(this.home(), ws)));
    if (file.corrupt) throw new Error(`${ws}'s agents file is damaged (${file.corrupt})`);
    const a = file.agents.find((x) => x.id === id);
    if (!a) throw new Error("That agent isn't there any more");
    return a;
  }

  async act(ask) {
    const ws = String(ask.ws ?? "");
    switch (ask.action) {
      case "create":
        return this.editAgents(ws, (file) => {
          const a = newAgent({ ws, name: ask.name, preset: ask.preset, account: ask.account ?? null, project: ask.project ?? null, taken: takenIds(file) });
          a.watches = [newWatch({ instruction: ask.instruction || SAMPLE.instruction, sources: [SAMPLE.id], until: ask.until ?? SAMPLE.until })];
          return { next: addAgent(file, a), out: { agent: a.id } };
        });
      case "rename":
        return this.editAgents(ws, (file) => {
          if (!file.agents.some((a) => a.id === ask.agent)) throw new Error("That agent isn't there any more");
          return { next: updateAgent(file, ask.agent, (a) => renameAgent(a, ask.name)), out: { agent: ask.agent } };
        });
      case "demo": return this.demo(ws, ask);
      case "sample": {
        const a = await this.agentOf(ws, ask.agent);
        const rel = String(ask.path ?? "");
        if (!Object.hasOwn(SAMPLE.files, rel)) throw new Error("Not a sample file");
        const path = `${this.home()}/${ROOT}/${a.ws}/${a.id}/${rel}`;
        await this.ensureSample(a);
        // Through no link out of the agent's folder: its real path must still be inside it.
        const base = `${this.home()}/${ROOT}/${a.ws}/${a.id}`;
        const rp = await this.exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P && realpath "$2"', "sh", base, path]).catch(() => ({ code: 1, stdout: "" }));
        const [realBase, realFile] = String(rp.stdout ?? "").trim().split("\n");
        if (rp.code !== 0 || !realBase || !realFile || !realFile.startsWith(`${realBase}/`)) throw new Error("That sample file leads outside the agent's folder: not opened");
        await this.openFile(realFile, Number.isInteger(ask.line) ? ask.line : undefined);
        return { agent: a.id };
      }
      default: throw new Error(`Unknown ask ${ask.action}`);
    }
  }

  // The sample's files beside the demo, so its links open (written once; a changed one is left alone).
  async ensureSample(a) {
    for (const [rel, text] of Object.entries(SAMPLE.files)) {
      const path = `${this.home()}/${ROOT}/${a.ws}/${a.id}/${rel}`;
      if ((await this.read(path)) == null) await this.writeTextFile(path, text, null).catch(() => {});
    }
  }

  // The demo: start replays the first step into a fresh demo.json (a damaged one is kept aside first: the
  // person pressed Start); next replays the step after the last one. Its own file: live progress is never read.
  async demo(ws, ask) {
    const a = await this.agentOf(ws, ask.agent);
    const path = statePath(this.home(), a, { demo: true });
    const text = await this.read(path);
    let st = text == null ? stateFor(a) : parseState(text);
    let expected = text;
    if (ask.step === "start") {
      if (st.corrupt && text != null) {
        const aside = corruptAside(path);
        const r = await this.exec("mv", ["-n", path, aside]);
        if (r.code !== 0) throw new Error("Couldn't keep the damaged demo aside; nothing was changed");
        expected = null;
      }
      st = stateFor(a);
      await this.ensureSample(a);
      const r = replayStep(st, SAMPLE, 0, { agent: a });
      if (!r.ok) throw new Error(r.error);
      await this.writeTextFile(path, serializeState(r.state), expected);
      return { agent: a.id, step: 0 };
    }
    if (st.corrupt) throw new Error("The demo's saved report is damaged: Start the demo again to keep it aside");
    if (!belongsTo(a, st)) throw new Error("This demo belongs to an earlier agent of that name: Start the demo again");
    const i = (st.replay ?? -1) + 1;
    if (i >= SAMPLE.steps.length) throw new Error("The demo is at its end: Start it again to replay it");
    const r = replayStep(st, SAMPLE, i, { agent: a });
    if (!r.ok) throw new Error(r.error);
    await this.writeTextFile(path, serializeState(r.state), expected);
    return { agent: a.id, step: i, turns: r.turns, raised: r.raised };
  }
}

