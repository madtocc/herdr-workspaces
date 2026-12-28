// One start at a time on a card, whoever begins it: the board's window, the assistant, a phone. The lock is
// bin/herdr-ws-once's (`card`, ~/.herdr/starting/<workspace>/<card>); here is how a start goes through it, how long each
// step counts, and what's said to whoever comes second. Pure: the host runs the command, so node can test it.
//
//   hold(io, { ws, card, by, token? }) -> { step(name, pids?), wrap(name, cmd), run(label?), agent(pid, address), free() }, or throws Held
//   io: { once(args) -> { code, stdout, stderr } (herdr-ws-once with these words), own?, clock?, there?, find? }
//     own: the process that holds it: a number, else "mine", the one that ran the command.
//     there(address) -> what aliveOn() answers. With it a lock whose agent has ended is taken: one that couldn't be given back
//       stands on the terminal's process, and that's the shell the agent leaves behind.
//     find(says) -> the address of the terminal that a start made, by the label in its lock (wasMade()), or null. With it a
//       start that ended before it could name its agent is looked up before the card counts as free.
//     Both throw when the engine can't be asked, find also when nobody can tell yet: then the card stays held.
//   by: "window", "phone" or "assistant". token: whose it is; one that's kept elsewhere can go on with it after a stop.
//
// The order: hold() before the card is read. step() before each thing that takes a while. Without pids it stands on the host alone,
// and for a minute: nobody may go on with it (a board that's closed or reloaded in the middle never does, and its process
// lives). What takes longer, Git and a setup script, has its own process in it, so it stays while that runs, whatever
// becomes of the host: the host puts it there (pids: up to two), or runs what wrap() answers, which does. run() right before the
// terminal is made: from there nobody can tell whether an agent runs, so it counts without any process. agent() once it's
// there: it stands on the agent itself. free() once the card names it, or when nothing was started.
// Each of the first four throws Held (wrap: ends with 75) when somebody else has it by then: that start stops there.

// Seconds. A worktree and its setup script have 10 minutes each; OWN: the longest a step counts that only the host stands behind.
export const COUNTS = { preparing: 60, tree: 620, setup: 620, run: 120, agent: 0 }, OWN = 60;

const FROM = { phone: "from a phone", assistant: "from the assistant", window: "in Herdr's window" };
const COMING = 10000; // ms: a terminal that isn't there after that may never come

export class Held extends Error {
  // by, step, since (ms), address (the agent's, or null): what the one who has it said; all null when nobody can say.
  constructor({ by = null, step = null, since = null, address = null } = {}, words = null, now = Date.now()) {
    const from = FROM[by] ?? "elsewhere";
    super(words ?? (step === "agent" ? `Its agent runs already${address ? ` in ${address}` : ""}, started ${from}.`
      : step === "run" && since !== null && now - since >= COMING ? "Its last start may still be coming. Try again in a minute." : `It's being started ${from}.`));
    Object.assign(this, { name: "Held", by, step, since, address });
  }
}

// The line a lock carries, read back: { by, step, since, address, label? }, or null when it's none. label: of `run`, what its
// terminal will be known by: "tab:<its herdr.tab>", or "name:<its tab's name>" where Herdr picks the tab.
export function saysOf(line) {
  const m = /^(\S+) (\S+) (\d+) (\S+)$/.exec(String(line ?? "").trim());
  if (!m) return null;
  const last = m[4] === "-" ? null : m[4], run = m[2] === "run";
  return { by: m[1], step: m[2], since: Number(m[3]), address: run ? null : last, ...(run && last && { label: last }) };
}
export const nameLabel = (name) => `name:${encodeURIComponent(name)}`;

// Whether a terminal, as the engine has it ({ address, state, created_ms, labels }), is the one that a lock's `run` was about.
// A tab's name isn't one start's alone, so by name it's one that was made since, and none that says it's a phone's, a task's or a
// run's. Null: nobody can tell, for it stands in a tab of Herdr's and has no place's name yet (`where`: a moment after it's made).
export function wasMade(t, { label, since }) {
  if (t?.state !== "live" || !label) return false;
  const l = t.labels ?? {}, at = label.indexOf(":"), kind = label.slice(0, at), want = label.slice(at + 1);
  if (kind === "tab") return l["herdr.tab"] === want;
  let name = null;
  try { name = decodeURIComponent(want); } catch { /* none */ }
  if (kind !== "name" || !name || !(t.created_ms >= since) || l["ws.phone"] || l["ws.task"] || l["ws.run"]) return false;
  return l.where ? l.where.endsWith(` / ${name}`) : l["herdr.tab"] ? null : false;
}

// Whether the agent a lock names has ended: its terminal is gone, is another one by now, or has only its shell left. False for any
// other lock, and when the engine can't be asked.
export async function agentGone(says, there) {
  if (says?.step !== "agent" || !says.address || !there) return false;
  try { return over(await there(says.address), says.since); } catch { return false; }
}
const over = (on, since) => !on || on.shell || (on.made ?? 0) > since;

const word = () => Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 10)).join("");
const FOLDER = "Make sure the folder ~/.herdr/starting can be written and the disk has room, then try again.";
function unwritten(r) {
  const why = String(r?.stderr ?? "").trim().replace(/^herdr-ws-once: /, "");
  return new Error(/^can't /.test(why) ? `Nothing was started, because its start couldn't be written down. ${FOLDER}` : `Nothing was started, because its start couldn't be written down: ${why || "herdr-ws-once didn't answer"}`, { cause: why });
}

export async function hold({ once, own = "mine", clock = Date.now, there = null, find = null }, { ws, card, by, token = word() }) {
  const line = (step, last, since = clock(), who = by) => `${who} ${step} ${since} ${last ?? "-"}`;
  const put = async (verb, step, pids, seconds, says = line(step), gone = null) => {
    const r = await once(["card", verb, ws, card, token, [].concat(pids).join(","), String(seconds), says, ...(gone ? [gone] : [])]);
    if (r?.code === 75) throw Object.assign(new Held(saysOf(r.stdout) ?? {}, null, clock()), { line: String(r.stdout ?? "").trim() });
    if (r?.code !== 0) throw unwritten(r);
    return String(r.stdout ?? "").trim();
  };
  const take = (gone = null) => put("take", "preparing", own, COUNTS.preparing, line("preparing"), gone);
  let old;
  try { old = await take(); } catch (e) {
    if (!(e instanceof Held) || !await agentGone(e, there)) throw e;
    old = await take(e.line);
  }
  // Its time ran out before anybody named its agent.
  const was = saysOf(old);
  if (was && ((was.step === "run" && was.label && find) || (was.step === "agent" && was.address && there))) {
    let address = was.address, on = null, unsure = false;
    try {
      if (was.step === "run") address = await find(was);
      on = address && there ? await there(address) : address ? { pid: null } : null;
      if (was.step === "agent" ? over(on, was.since) : on?.shell) on = null;
    } catch { unsure = true; }
    if (unsure) {
      // The next one asks again: as it was, for a moment, without anybody's process.
      await put("keep", was.step, "-", 1, old).catch(() => {});
      throw new Held(was, was.step === "run" ? null : "Nobody can say whether its agent still runs, because Herdr's engine didn't answer. Try again.", clock());
    }
    if (on) {
      const pid = on.pid ?? null, since = clock();
      await put("keep", "agent", pid ?? "-", pid ? 0 : COUNTS.run, line("agent", address, since, was.by)).catch(() => {});
      throw new Held({ by: was.by, step: "agent", since, address });
    }
  }
  return {
    step: (name, pids = null) => put("keep", name, pids ?? own, pids ? COUNTS[name] : Math.min(OWN, COUNTS[name])),
    // The words for herdr-ws-once that run a command with its own process in the lock.
    wrap: (name, cmd) => ["card", "run", ws, card, token, String(COUNTS[name]), line(name), ...cmd],
    run: (label = null) => put("keep", "run", "-", COUNTS.run, line("run", label)),
    // Without a number for its process it counts a while longer, as during run().
    agent: (pid, address) => put("keep", "agent", pid || "-", pid ? 0 : COUNTS.run, line("agent", address)),
    // Never throws: whether it's free. One that stays ends by itself, or once its agent has ended.
    free: async () => { try { return (await once(["card", "free", ws, card, token]))?.code === 0; } catch { return false; } },
  };
}

// io.hold for startcard.js where Herdr's own exec runs the command (the board's window, the assistant's): null where there's no
// lock to take, on Windows (no phones there) or without the command. file(): herdr-ws-once. none(): whether this is Windows.
// Besides hold()'s: runs(name, cmd, args, opts), Git or a script as exec runs it, with its own process in the lock.
export const holdBy = ({ exec, file, none = () => false }, by) => {
  const { there, find } = engineBy(exec);
  return async ({ ws, card }) => {
    if (none()) return null;
    let missing = false;
    const shut = () => new Error(`Nothing was started, because herdr-ws-once may not be run. In a terminal: chmod +x '${file()}', then try again.`);
    const once = async (args) => {
      let r;
      try { r = await exec(file(), args, { timeout: 30000 }); }
      catch (e) { const why = String(e?.message ?? e); missing = /No such file|ENOENT/i.test(why); throw /Permission denied|EACCES/i.test(why) ? shut() : e; }
      missing = r?.code === 127;
      if (r?.code === 126) throw shut();
      return r;
    };
    try {
      const held = await hold({ once, there, find }, { ws, card, by });
      return { ...held, runs: async (name, cmd, args, opts) => {
        // It ends the command itself after ten minutes, with all that it started; exec would end only the first program of it.
        const r = await exec(file(), held.wrap(name, [cmd, ...args]), { ...opts, timeout: 640000 });
        if (r?.code === 75) await held.step(name); // the lock is somebody else's by now, or the command's own 75
        return r;
      } };
    } catch (e) { if (missing) return null; throw e; }
  };
};
// What a start asks the engine, through `hc`: there(terminal, tab?) as aliveOn() has it, and find(says) (hold()'s).
export function engineBy(exec) {
  const get = (t) => exec("hc", ["get", "--json", "--", t], { timeout: 10000 });
  const there = async (terminal, tab = null) => aliveOn(await get(terminal), tab);
  const find = async (says) => {
    const r = await exec("hc", ["ls", "--json", ...(says.label.startsWith("tab:") ? ["--label", `herdr.tab=${says.label.slice(4)}`] : [])], { timeout: 10000 });
    let l = null;
    try { l = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { /* below */ }
    l = Array.isArray(l) ? l : l?.terminals;
    if (!Array.isArray(l)) throw new Error("Herdr's engine didn't say what runs");
    let unsure = false;
    // The list has no labels but `where`, and not when each was made.
    const named = (t) => !t.where || wasMade({ state: "live", created_ms: says.since, labels: { where: t.where } }, says);
    for (const t of l.filter((t) => typeof t?.address === "string" && !t.address.includes("/") && (says.label.startsWith("tab:") || named(t)))) {
      const g = await get(t.address);
      if (g?.code === 3) continue; // it ended meanwhile
      let one = null;
      try { one = g?.code === 0 ? JSON.parse(g.stdout) : null; } catch { /* below */ }
      if (!one) throw new Error("Herdr's engine didn't say what runs there");
      const is = wasMade(one, says);
      if (is) return t.address;
      unsure ||= is === null;
    }
    if (unsure) throw new Error("Herdr can't tell yet which terminal it was");
    return null;
  };
  return { there, find };
}

const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "pwsh"]);
// `hc get <terminal> --json`'s answer ({ code, stdout }) as a start asks it, io.there of startcard.js: null when no program runs
// there, or in another tab than the card says (an address can be another terminal's later), else { pid, shell, made, tab }. shell: nothing
// but a shell at its prompt, which works on no card. made: when the terminal was, in ms; tab: Herdr's, or null. Throws when the engine didn't say.
export function aliveOn(r, tab = null) {
  if (r?.code === 3) return null; // no such terminal
  let t = null;
  try { t = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { /* below */ }
  if (!t || typeof t !== "object" || typeof t.state !== "string") throw new Error("Herdr's engine didn't say whether an agent works on it already. Try again");
  const own = t.labels?.["herdr.tab"];
  if (t.state !== "live" || (tab && own && own !== String(tab).split("/").pop())) return null;
  const [cmd, ...words] = t.foreground?.argv ?? [], name = String(cmd ?? "").split("/").pop().replace(/^-/, "");
  return { pid: Number.isInteger(t.pid) ? t.pid : null, shell: SHELLS.has(name) && words.every((w) => /^-(-|[^c]*$)/.test(w)), made: Number.isFinite(t.created_ms) ? t.created_ms : null, tab: own ?? null };
}
