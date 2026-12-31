// pullhand.js: Hand to agent on a Pull git refused (syncfacts.js pullHandMessage), the way Worktrees hands a merge
// over (ws-worktrees/main.js hand(), handfacts.js): the agent running in the checkout gets one message with hc send;
// with none there, the board's agent starts in it, in a tab of the checkout's space, else in a space of its own.
// Whoever is told or started has it (handtake.js), and a second press, or one on a phone, is refused until that's over.
import { spaces, panes, terminals, agents, knownAgents, hc, shared, notify, window } from "herdr";
import { exec } from "./posix.js";
import { workspaceOf } from "./prdialog.js";
import { agentHere, atShell, defaultAgent, handPlan, pendingAgent, presetsOf, startPlan } from "./handfacts.js";
import { pullHandMessage } from "./syncfacts.js";
import { gitKey, prKey } from "./handbook.js";
import { takeHand, noteHand, dropHand, madeOf } from "./handtake.js";

const inside = (p, dir) => Boolean(p && dir) && (p === dir || p.startsWith(dir + "/"));
const slashes = (p) => String(p ?? "").replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
const firstLine = (...texts) => texts.map((t) => String(t ?? "").split("\n").map((l) => l.trim()).find(Boolean)).find(Boolean)?.replace(/^(fatal|error):\s*/i, "") ?? "";

// The agent a press started in each checkout, for every copy of Changes: key -> { terminal, at, seen } (handfacts.js
// handPlan: told once it shows as an agent, never typed into while it starts or once it's a shell again).
const HANDED = new Map();
// Notes each one's terminal the first time it shows among Herdr's agents (Changes' timer).
export function markHanded() {
  const waiting = [...HANDED.values()].filter((h) => !h.seen);
  if (!waiting.length) return;
  const listed = new Set(agents().map((a) => String(a.address)));
  for (const h of waiting) if (listed.has(h.terminal)) h.seen = true;
}

async function herdrDo(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-app do ${command} failed`);
  return out;
}

// The folders as git names them (a link followed), so a terminal's is matched with its checkout: folder -> real folder.
// Windows' own sh would answer in its own spelling: the folders as they are there.
async function realPaths(dirs, on) {
  const list = [...new Set(dirs.filter(Boolean))], same = new Map(list.map((d) => [d, slashes(d)]));
  if (!list.length || (!on && window()?.platform === "windows")) return same;
  const r = await exec("sh", ["-c", 'for d; do (cd "$d" 2>/dev/null && pwd -P) || printf "\\n"; done', "sh", ...list], { on: on ?? undefined, timeout: 15000 }).catch(() => null);
  const real = r?.code === 0 ? r.stdout.split("\n") : [];
  return new Map(list.map((d, i) => [d, real[i] || same.get(d)]));
}

// checkouts: the paths of the checkouts Changes lists, so a terminal in a worktree inside this one isn't taken for one
// of this one's. pr: the address of its branch's open pull request, when it has one: who has that is at work here. Answers the note that takes the refused one's place: the same with `fail`, or who has it now.
export async function handPull({ root, on }, note, key, checkouts, pr = null) {
  const failed = (fail) => ({ ...note, fail });
  const def = (shared("workspaces.defs") ?? []).find((d) => d.id === workspaceOf(root)) ?? null;
  const text = pullHandMessage(note, root);
  let folders = new Map();
  const mine = (cwd) => {
    const p = folders.get(cwd) ?? "";
    return inside(p, root) && !checkouts.some((c) => c !== root && inside(c, root) && inside(p, c));
  };
  // This computer's terminals have a bare address, another machine's "<machine>/<id>".
  const there = (address) => (on ? String(address ?? "").startsWith(`${on}/`) : !String(address ?? "").includes("/"));
  // Another machine's checkouts have no record: no phone and no other screen hands those over.
  let held = null;
  const takes = async (who, terminal = null) => {
    if (on) return null;
    const now = Date.now(), real = folders.get(root) ?? root;
    const rec = { key: gitKey(real), kinds: [note.kind === "push-failed" ? "push" : "pull"], ws: def?.id ?? "", at: now, by: "window", state: terminal ? "sent" : "starting", agent: who, ...(terminal && { terminal, made: madeOf(terminal), since: now }) };
    const no = await takeHand(rec, [prKey(pr)]);
    if (!no) held = rec;
    return no;
  };
  const handedTo = (who) => ({ kind: "handed", text: `Handed to ${who}`, tone: "quiet", head: note.head });
  try {
    const ps = panes(), sp = spaces().filter((s) => (s.machine ?? null) === (on ?? null));
    const placeOf = (s) => ps.find((p) => p.cwd && (s.tabs ?? []).some((c) => c.id === p.tab))?.cwd || s.folder || "";
    folders = await realPaths([root, ...terminals().filter((x) => there(x.address)).map((x) => x.cwd), ...sp.map(placeOf)], on);
    const all = terminals(), ag = agents();
    const here = all.filter((x) => x.cwd && there(x.address) && mine(x.cwd)), a = agentHere(here, ag);
    const ended = new Set(all.filter(atShell).map((x) => String(x.address)));
    const plan = handPlan({ agent: a, handed: HANDED.get(key) ?? null, agents: ag.map((x) => String(x.address)).filter((t) => !ended.has(t)),
      live: all.filter((x) => x.state === "live").map((x) => String(x.address)), now: Date.now() });
    if (plan.wait) return failed("The agent it started isn't ready yet. Go to its tab.");
    // An agent's program that isn't an agent yet, whoever started it: nothing starts beside it.
    const pending = plan.start ? pendingAgent(here, { agents: ag.map((x) => String(x.address)), shells: [...ended], names: [defaultAgent(def)] }) : null;
    if (pending) return failed(`${pending.name} is starting there, or asking something in its tab. Go to its tab.`);
    if (plan.send) {
      const who = a && String(a.address) === plan.send ? a.app || "its agent" : "the agent it started";
      const no = await takes(who, plan.send);
      if (no) return failed(no);
      const r = await hc(["send", "--", plan.send, text]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0 && held) await dropHand(held);
      if (r.code !== 0) return failed(`Couldn't hand it over: ${firstLine(r.stderr, r.stdout) || "hc send failed"}`);
      notify({ title: `Asked ${who} to merge ${note.upstream} into ${note.branch}`, level: "info", action: { name: "agent.focus", args: { terminal: plan.send } } });
      return handedTo(who);
    }
    // The launcher and a preset's own file are this computer's: another machine gets the agent's plain command.
    const launch = startPlan({ def, presets: presetsOf(shared("workspaces.presets"), def?.id) ?? [], known: await knownAgents().catch(() => []),
      text, launcher: !on && shared("workspaces.launcher") === true, platform: on ? null : window()?.platform });
    const no = await takes(launch.name);
    if (no) return failed(no);
    const task = launch.task ? { task: launch.task } : {}, tab = `Merge ${note.upstream}`;
    const homes = sp.filter((s) => mine(placeOf(s)));
    const space = homes.find((s) => s.active) ?? homes[0] ?? null;
    const made = space
      ? await herdrDo("tab.new", { space: space.id, name: tab, folder: root, argv: launch.argv, ...task })
      : await herdrDo("space.new", { folder: root, tab, argv: launch.argv, ...task, ...(on ? { machine: on } : {}) });
    if (held && made?.terminal) await noteHand(held, { terminal: String(made.terminal), since: Date.now(), made: madeOf(made.terminal) });
    else if (held) await dropHand(held);
    if (made?.terminal) HANDED.set(key, { terminal: String(made.terminal), at: Date.now(), seen: false }); else HANDED.delete(key);
    notify({ title: `Started ${launch.name} to merge ${note.upstream} into ${note.branch}`, level: "info",
      ...(made?.terminal ? { action: { name: "agent.focus", args: { terminal: String(made.terminal) } } } : {}) });
    return handedTo(launch.name);
  } catch (e) { if (held) await dropHand(held); return failed(`Couldn't start an agent: ${firstLine(e?.message ?? e)}`); }
}
