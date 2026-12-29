// A card's start holds the card's lock from before it's read until the card names its agent (startcard.js), in the board's window
// and for the assistant's code tasks; whoever comes second starts nothing and says who was first.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "../scripts/drive.mjs";
import "../mods/ws-switcher/runner/register.js"; // "herdr" for assistcard.js, as the runner has it

const MODS = process.env.HOLD_MODS ?? fileURLToPath(new URL("../mods", import.meta.url));
const { cardStarter } = await import(`${MODS}/ws-board/startcard.js`), { Held, holdBy, aliveOn, engineBy } = await import(`${MODS}/ws-board/cardhold.js`);
const { withFields } = await import(`${MODS}/ws-board/cardfields.js`);
const DEF = { id: "acme", name: "Acme", root: "/h/acme", folders: ["/h/acme/api"], children: [], board: {} }, FILE = "/h/.herdr/workspaces/acme/tasks/acm-1.md";
const card = (more = "") => `---\nid: ACM-1\ntitle: Search\nstatus: todo\nfolder: api\n${more}---\n\nFind it.\n`;
const TASK = { file: FILE, id: "ACM-1", title: "Search", folder: "api", body: "Find it.", adrs: [], terminal: null, tab: null };

// A host in memory: what was done, in order. lose: the lock's step that finds it in other hands; held: by whom from the start;
// live: the terminals that run; took(files): what the one before did, while this one waited for the lock.
function host({ text = card(), lose = null, held = null, live = {}, took = null, there = true, locks = true, found, half = null, setup = "npm i", breaks = {}, loses = null } = {}) {
  const did = [], files = new Map([[FILE, text], ["/h/.herdr/workspaces/acme/worktrees.json", JSON.stringify({ api: { setup } })], ["/h/.herdr/workspaces/.worktree-scripts.json", JSON.stringify({ "acme/api/setup": "npm i" })]]);
  const step = (name) => async (...a) => { if (loses && a[0] === loses.at) { loses.then(files); throw new Held(loses.as); } did.push(["lock", name, ...a.filter((x) => typeof x !== "object")].join(" ")); if (lose === name || lose === a[0]) throw new Held({ by: "phone", step: "preparing", since: 1, address: null }); if (breaks[name]) throw new Error("can't write it"); };
  const io = { home: () => "/h", appHome: () => "/h/app", isThere: async (p) => Boolean(half) && p.includes("/worktrees/"), platform: () => "macos", launcher: () => false, knownAgents: async () => [], presetsFor: () => [], specInfo: async () => null,
    readTextFile: async (p) => { if (p === FILE) did.push("card read"); return files.get(p) ?? null; }, writeTextFile: async (p, t) => { files.set(p, t); },
    exec: async (cmd, args) => {
      const a = args.join(" ");
      if (a.includes("git-common-dir")) return { code: 0, stdout: "/h/acme/api/.git\n", stderr: "" };
      if (a.includes("worktree add")) { did.push("git"); return { code: 0, stdout: "", stderr: "" }; }
      if (a.includes("herdr-setup") || a.includes("initializing")) return { code: a.includes("initializing") ? half : 1, stdout: "", stderr: "" };
      if (cmd === "env") { did.push("script"); return { code: breaks.script ? 3 : 0, stdout: "", stderr: "boom" }; }
      return { code: 1, stdout: "", stderr: "" };
    },
    ...(locks ? { hold: async ({ ws, card: name }) => { did.push(`lock ${ws}/${name}`); if (held) throw new Held(held); took?.(files); return { step: step("step"), run: step("run"), agent: step("agent"), free: step("free") }; } } : {}),
    ...(found !== undefined ? { find: async (s) => { did.push(`looked ${s.label}`); if (found === "silent") throw new Error("the engine didn't say"); return found; } } : {}),
    ...(there ? { there: async (t, tab) => { did.push(`asked ${t}`); if (live[t] === "silent") throw new Error("the engine didn't say"); return live[t] && (!tab || !live[t].tab || live[t].tab === tab) ? { shell: false, pid: 77, ...live[t] } : null; } } : {}) };
  const start = (o = {}) => cardStarter(io).startCard({ def: DEF, task: { ...TASK, ...o.task }, worktree: o.worktree ?? false, over: o.over ?? null, had: o.had ?? null, ...(o.held && { held: o.held }),
    launch: async () => { did.push("agent"); if (breaks.launch) throw Object.assign(new Error("no window"), { refused: breaks.launch === "refused" }); live.t9 = { tab: "tb9" }; return { terminal: "t9", tab: "tb9" }; },
    update: async (t, fields) => { did.push("card written"); if (breaks.update === "says") return false; if (breaks.update) throw new Error("read-only"); files.set(t.file, withFields(files.get(t.file), fields)); } });
  return { did, start, text: () => files.get(FILE) };
}
const LOCKED = ["lock acme/acm-1", "card read"], RUN = "lock run name:ACM-1", ENDS = [RUN, "agent", "asked t9", "lock agent 77 t9", "card written", "lock free"];

describe("startCard", () => {
  test("the order, in its folder and in a new worktree", async () => {
    const a = host(); await a.start();
    assert.deepEqual(a.did, [...LOCKED, ...ENDS]);
    assert.match(a.text(), /\nstatus: doing\n[^]*terminal: t9\ntab: tb9\n/);
    const b = host(); await b.start({ worktree: true });
    assert.deepEqual(b.did, [...LOCKED, "lock step tree", "git", "lock step setup", "script", ...ENDS]);
  });

  test("held already: nothing at all is done, not even the card read", async () => {
    const h = host({ held: { by: "phone", step: "setup", since: 5, address: null } });
    await assert.rejects(h.start({ worktree: true }), (e) => e instanceof Held && e.message === "It's being started from a phone.");
    assert.deepEqual([h.did, h.text()], [["lock acme/acm-1"], card()]);
  });

  test("a step that finds the lock in other hands stops it there", async () => {
    const before = { tree: LOCKED, setup: [...LOCKED, "lock step tree", "git"], run: [...LOCKED, "lock step tree", "git", "lock step setup", "script"] };
    for (const [lose, did] of Object.entries(before)) {
      const h = host({ lose });
      await assert.rejects(h.start({ worktree: true }), (e) => e instanceof Held && e.by === "phone", lose);
      assert.deepEqual(h.did, [...did, lose === "run" ? RUN : `lock step ${lose}`, "lock free"], lose);
      assert.equal(h.text(), card(), lose);
    }
    // One that can't be written down stops it too.
    const h = host({ breaks: { run: true } });
    await assert.rejects(h.start(), /can't write it/);
    assert.ok(!h.did.includes("agent"));
  });

  test("once its agent runs the card gets its name, whatever the lock says", async () => {
    for (const o of [{ lose: "agent" }, { breaks: { agent: true } }]) { const h = host(o); await h.start(); assert.match(h.text(), /\nterminal: t9\n/); }
  });

  test("free after a failure before the agent; after one of the agent's own start it runs out by itself; a card that can't be written keeps it", async () => {
    const script = host({ breaks: { script: true } });
    await assert.rejects(script.start({ worktree: true }), /Setup failed in api: boom/);
    assert.deepEqual(script.did.slice(-2), ["script", "lock free"]);
    const launch = host({ breaks: { launch: true } });
    await assert.rejects(launch.start(), /no window/);
    assert.deepEqual(launch.did.slice(-2), [RUN, "agent"]);
    const update = host({ breaks: { update: true } });
    await assert.rejects(update.start(), /read-only/);
    assert.deepEqual(update.did.slice(-2), ["lock agent 77 t9", "card written"]);
    const says = host({ breaks: { update: "says" } });
    await says.start();
    assert.deepEqual(says.did.slice(-2), ["lock agent 77 t9", "card written"]);
  });

  test("another agent on the card since Start was pressed: refused, by the card as it is under the lock", async () => {
    const other = card("terminal: t5\ntab: tb5\n"), live = { t5: { tab: "tb5" } };
    // It got there while this one waited for the lock.
    const h = host({ live, took: (files) => files.set(FILE, other) });
    await assert.rejects(h.start(), (e) => e instanceof Held && e.address === "t5" && e.message === "An agent works on it already: Go to on the card shows it.");
    assert.deepEqual([h.did, h.text()], [[...LOCKED, "asked t5", "lock free"], other]);
    // Ended, another tab's by now, or only the shell it left: no reason.
    for (const l of [{}, { t5: { tab: "tb6" } }, { t5: { tab: "tb5", shell: true } }]) { const x = host({ text: other, live: l }); await x.start(); assert.match(x.text(), /\nterminal: t9\n/); }
    // The engine didn't say: nobody knows, so nothing starts.
    const s = host({ text: other, live: { t5: "silent" } });
    await assert.rejects(s.start(), /didn't say/);
    assert.deepEqual(s.did.slice(-1), ["lock free"]);
    const gone = host({ took: (files) => files.delete(FILE) });
    await assert.rejects(gone.start(), /its file is gone/);
    assert.ok(!gone.did.includes("agent"));
  });

  test("its time ran out and whoever took the card is done: the agent that's there is named", async () => {
    const other = card("terminal: t5\ntab: tb5\n"), live = { t5: { tab: "tb5" } }, lost = { by: null, step: null, since: null, address: null };
    const h = host({ live, loses: { at: "setup", as: lost, then: (files) => files.set(FILE, other) } });
    await assert.rejects(h.start({ worktree: true }), (e) => e instanceof Held && e.address === "t5" && e.message === "An agent works on it already: Go to on the card shows it.");
    assert.ok(!h.did.includes("agent"));
    // Nobody's on it, or the engine doesn't say: as the lock had it.
    for (const l of [{}, { t5: "silent" }]) await assert.rejects(host({ live: l, loses: { at: "setup", as: lost, then: (files) => files.set(FILE, other) } }).start({ worktree: true }), (e) => e instanceof Held && e.message === "It's being started elsewhere.");
  });

  test("the agent that was on it when Start was pressed is no reason, but for a build", async () => {
    const text = card("terminal: t5\ntab: tb5\n"), live = { t5: { tab: "tb5" } }, over = { name: "claude", kind: "agent", folder: "/h/acme", text: "Go" };
    for (const task of [{ terminal: "t5", tab: "tb5" }, { terminal: "t5", tab: null }]) {
      const h = host({ text, live: { ...live } });
      await h.start({ task, over });
      assert.deepEqual(h.did, [...LOCKED, ...ENDS]);
    }
    // The same address in another tab is another agent.
    await assert.rejects(host({ text, live: { ...live } }).start({ task: { terminal: "t5", tab: "tb4" } }), Held);
    const b = host({ text, live: { ...live } });
    await assert.rejects(b.start({ task: { terminal: "t5", tab: "tb5" }, over: { ...over, build: true } }), (e) => e instanceof Held && e.message === "Its builder is running already: Go to on the card shows it.");
    assert.ok(!b.did.includes("agent"));
  });

  test("the card's agent as it was when the dialog opened, not as it is at the press", async () => {
    const text = card("terminal: t5\ntab: tb5\n"), task = { terminal: "t5", tab: "tb5" };
    for (const had of [{ terminal: null, tab: null }, {}, { terminal: "t4", tab: "tb4" }]) {
      const h = host({ text, live: { t5: { tab: "tb5" } } });
      await assert.rejects(h.start({ task, had }), (e) => e instanceof Held && e.address === "t5");
      assert.ok(!h.did.includes("agent"));
    }
    const h = host({ text, live: { t5: { tab: "tb5" } } });
    await h.start({ had: task });
    assert.ok(h.did.includes("agent"), "the one it was opened on is no reason");
  });

  test("a launch that Herdr refused: free once the engine has no terminal of it; one that came all the same is its agent", async () => {
    const LOOK = "looked name:ACM-1", end = async (breaks, found, live = {}) => { const h = host({ breaks: { launch: breaks }, found, live }), r = await h.start().catch((e) => e.message); return [r, h.did.slice(h.did.indexOf("agent") + 1), h.text()]; };
    assert.deepEqual(await end("refused", null), ["no window", [LOOK, "lock free"], card()]);
    // Nobody answered, or the engine doesn't say: one may still come.
    for (const [b, f] of [["silent", null], ["refused", "silent"]]) assert.deepEqual(await end(b, f), ["no window", [LOOK], card()]);
    const [made, did, text] = await end("silent", "t8", { t8: { tab: "tb8", pid: 88 } });
    assert.deepEqual([made.terminal, did], ["t8", [LOOK, "asked t8", "asked t8", "lock agent 88 t8", "card written", "lock free"]]);
    assert.match(text, /\nterminal: t8\ntab: tb8\n/);
  });

  test("a worktree that Git was ended in the middle of: no agent in it, and what to do", async () => {
    for (const [half, says] of [[3, /^Git was stopped while it made this card's worktree, so files may be missing: in a terminal in api, run git worktree remove -f -f task-acm-1-search, then start again\.$/], [4, /^The folder task-acm-1-search is where this card's worktree goes, but it's no worktree of api: move it away, then start again\.$/]]) {
      const h = host({ half });
      await assert.rejects(h.start({ worktree: true }), (e) => says.test(e.message) && !e.message.includes("/"));
      assert.deepEqual(h.did, [...LOCKED, "lock step tree", "lock free"]);
    }
    const whole = host({ half: 1 }); await whole.start({ worktree: true });
    assert.ok(whole.did.includes("agent") && !whole.did.includes("git"));
  });

  test("what's written on the card before its start is written under its lock", async () => {
    const h = host(); await h.start({ held: async () => { h.did.push("held"); return { worktree: true }; } });
    assert.deepEqual(h.did.slice(0, 4), [...LOCKED, "held", "lock step tree"]);
    const no = host({ held: { by: "phone", step: "tree", since: 1 } });
    await assert.rejects(no.start({ held: async () => { no.did.push("held"); } }), Held);
    assert.ok(!no.did.includes("held"));
  });

  test("a host without a lock, or without either: as before", async () => {
    const a = host({ locks: false }); await a.start();
    assert.deepEqual(a.did, ["card read", "agent", "card written"]);
    const b = host({ locks: false, there: false, text: card("terminal: t5\n"), live: { t5: {} } }); await b.start();
    assert.deepEqual(b.did, ["agent", "card written"]);
  });
});

test("what the engine says of a terminal", () => {
  // `hc get --json` of 0.1.23.
  const says = (o) => ({ code: 0, stdout: JSON.stringify({ address: "t1", state: "live", pid: 9, created_ms: 5, labels: { "herdr.tab": "tbx" }, foreground: { argv: ["/bin/sleep", "100"], name: "sleep", pid: 10 }, ...o }) });
  const it = { pid: 9, shell: false, made: 5, tab: "tbx" };
  assert.deepEqual(aliveOn(says({}), "tbx"), it);
  assert.deepEqual(aliveOn(says({}), "mac/tbx"), it);
  assert.deepEqual(aliveOn(says({ labels: {} }), "tbx"), { ...it, tab: null });
  assert.equal(aliveOn(says({}), "tby"), null);
  assert.equal(aliveOn(says({ state: "finished", foreground: undefined }), "tbx"), null);
  assert.equal(aliveOn({ code: 3, stdout: "" }, "tbx"), null);
  const shell = (...argv) => aliveOn(says({ foreground: { argv } })).shell;
  for (const s of [["/bin/zsh", "-li"], ["-zsh"], ["/bin/sh"], ["bash", "--login"], ["fish"]]) assert.equal(shell(...s), true, s.join(" "));
  for (const s of [["/bin/zsh", "-lic", '"$@"', "claude"], ["/bin/sh", "/x/herdr-ws-agent", "claude"], ["claude"], ["node", "x.js"]]) assert.equal(shell(...s), false, s.join(" "));
  for (const r of [null, { code: null }, { code: 1, stdout: "" }, { code: 0, stdout: "{" }, { code: 0, stdout: "{}" }]) assert.throws(() => aliveOn(r), /didn't say/);
});

test("the terminal a start made, asked through hc", async () => {
  const ran = [], T = { t1: { where: "acme / ACM-1", made: 500 }, t2: { where: "acme / ACM-1", made: 1500 }, t3: { where: "acme / shell", made: 1500 }, "vps/t4": { where: "acme / ACM-1", made: 1500 }, t5: { made: 900 } };
  const host = (o = {}) => engineBy(async (cmd, args) => {
    ran.push([cmd, ...args].join(" "));
    if (args[0] === "ls") return o.ls ?? { code: 0, stdout: JSON.stringify({ terminals: Object.entries(T).map(([address, t]) => ({ address, state: "live", ...(t.where && { where: t.where }) })) }) };
    const t = T[args.at(-1)];
    return o.get ?? { code: 0, stdout: JSON.stringify({ address: args.at(-1), state: "live", created_ms: t.made, labels: { "herdr.tab": `tb${args.at(-1)}`, ...t.of, ...(t.where && { where: t.where }) } }) };
  });
  const says = { label: "name:ACM-1", since: 1000 };
  assert.equal(await host().find(says), "t2");
  assert.deepEqual(ran, ["hc ls --json", "hc get --json -- t1", "hc get --json -- t2"]);
  assert.equal(await host().find({ ...says, since: 2000 }), null);
  // One without a place's name that was made since: nobody can tell, unless the right one is there too, or it says whose it is.
  T.t5.made = 1500;
  assert.equal(await host().find(says), "t2");
  T.t2.made = 900;
  await assert.rejects(host().find(says), /can't tell/);
  T.t5.of = { "ws.phone": "acme/p1/a" };
  assert.equal(await host().find(says), null);
  T.t2.made = 1500;
  assert.equal(await host({ get: { code: 3, stdout: "" } }).find(says), null);
  ran.length = 0;
  assert.equal(await host({ ls: { code: 0, stdout: '{"terminals":[{"address":"t2"}]}' } }).find({ label: "tab:tbt2", since: 1 }), "t2");
  assert.equal(ran[0], "hc ls --json --label herdr.tab=tbt2");
  for (const o of [{ ls: { code: 1, stdout: "" } }, { ls: { code: 0, stdout: "{}" } }, { get: { code: 1, stdout: "" } }]) await assert.rejects(host(o).find(says), /didn't say/);
});

test("a command that's there and can't be run: what to do, in words", async () => {
  for (const fails of [async () => { throw Object.assign(new Error("spawn /x/herdr-ws-once EACCES"), { code: "EACCES" }); }, async () => { throw new Error("Permission denied (os error 13)"); }, async () => ({ code: 126, stdout: "", stderr: "" })])
    await assert.rejects(holdBy({ exec: fails, file: () => "/x/herdr-ws-once" }, "window")({ ws: "acme", card: "ACM-1" }), (e) => e.message === "Nothing was started, because herdr-ws-once may not be run. In a terminal: chmod +x '/x/herdr-ws-once', then try again.");
});

// --- with the real command ---
const skip = process.platform === "win32" ? "no phones there, so no lock" : false;
const root = realpathSync(mkdtempSync(join(tmpdir(), "startcard-hold-"))), agents = new Set();
console.log(`HOME: ${root}/h*`);
after(() => { for (const p of agents) p.kill("SIGKILL"); rmSync(root, { recursive: true, force: true }); });
const ran = (home) => (cmd, args) => new Promise((r, no) => execFile(cmd, args, { env: { ...process.env, HOME: home, PATH: `${home}/bin:/usr/bin:/bin` } }, (e, stdout, stderr) => (e?.code === "ENOENT" ? no(e) : r({ code: e ? e.code ?? null : 0, stdout, stderr }))));

test("the window, the assistant and another window at once, on 12 cards: one agent each", { skip }, async () => {
  const home = join(root, "h1"), dir = join(home, ".herdr/workspaces/acme/tasks"), live = new Map(), exec = ran(home), heard = [];
  mkdirSync(dir, { recursive: true });
  const starter = (by) => cardStarter({ home: () => home, appHome: () => "/none", exec, isThere: async () => false, platform: () => "macos", launcher: () => false, knownAgents: async () => [], presetsFor: () => [], specInfo: async () => null,
    readTextFile: async (p) => (existsSync(p) ? readFileSync(p, "utf8") : null), writeTextFile: async () => {}, hold: holdBy({ exec, file: () => `${MODS}/ws-switcher/bin/herdr-ws-once` }, by), there: async (t) => (live.has(t) ? { pid: live.get(t).pid, shell: false } : null) });
  await Promise.all([...Array(12)].map(async (_, i) => {
    const file = join(dir, `ACM-${i}.md`); let n = 0;
    writeFileSync(file, card());
    const one = (by) => starter(by).startCard({ def: { ...DEF, root: home }, task: { ...TASK, file }, update: async (t, fields) => writeFileSync(file, withFields(readFileSync(file, "utf8"), fields)),
      launch: async () => { const p = spawn("/bin/sleep", ["300"], { stdio: "ignore" }), t = `t${i}-${++n}`; agents.add(p); await new Promise((r) => setTimeout(r, 30)); live.set(t, p); return { terminal: t, tab: "x" }; } }).then(() => "started", (e) => (e instanceof Held ? e.message : `failed: ${e.message}`));
    heard.push(...await Promise.all([one("window"), one("assistant"), new Promise((r) => setTimeout(r, i * 25)).then(() => one("window"))]));
    assert.equal(n, 1, `${file}: ${heard.slice(-3)}`);
    assert.match(readFileSync(file, "utf8"), new RegExp(`\\nterminal: t${i}-1\\n`));
    assert.equal((await exec(`${MODS}/ws-switcher/bin/herdr-ws-once`, ["card", "who", "acme", `ACM-${i}`])).code, 1, "given back");
  }));
  assert.equal(heard.filter((x) => x === "started").length, 12);
  assert.deepEqual(heard.filter((x) => !/^(started|It's being started (in Herdr's window|from the assistant)\.|Its agent runs already(?: in t\d+-1)?, started .*\.|An agent works on it already: Go to on the card shows it\.)$/.test(x)), []);
});

// --- the assistant ---
test("a code task's start takes its card's lock too, and its task says why it didn't start", { skip }, async () => {
  const { CardWork } = await import(`${MODS}/ws-switcher/assistcard.js`);
  const home = join(root, "h2"), repo = join(home, "acme"), dir = join(home, ".herdr/workspaces/acme/tasks"), was = process.env.HOME, once = join(home, "app/mods/ws-switcher/bin/herdr-ws-once"), run = ran(home);
  for (const d of [repo, dir, join(home, "bin"), join(home, "app/mods/ws-switcher/bin")]) mkdirSync(d, { recursive: true });
  execFileSync("/bin/cp", [`${MODS}/ws-switcher/bin/herdr-ws-once`, once]);
  writeFileSync(join(home, "bin/trash"), '#!/bin/sh\nmkdir -p "$HOME/trashed" && mv "$1" "$HOME/trashed/"\n', { mode: 0o755 });
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=x", "-c", "user.email=x@x", ...a], { env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null" }, stdio: "ignore" });
  git("init", "-q", "-b", "main"); git("commit", "-q", "--allow-empty", "-m", "a");
  process.env.HOME = home;
  try {
    const def = { id: "acme", name: "Acme", root: repo, folders: [], children: [], board: { prefix: "ACM" } }, agents = [], notes = [], read = async (p) => (existsSync(p) ? readFileSync(p, "utf8") : null), live = new Set();
    const exec = async (cmd, args, o) => (cmd === "sleep" ? new Promise(() => {}) : cmd === "hc" ? (args[0] === "ls" ? { code: 0, stdout: JSON.stringify({ terminals: [...live].slice(-1).map((address) => ({ address })) }) } : live.has(args.at(-1)) ? { code: 0, stdout: JSON.stringify({ state: "live", pid: process.pid, labels: { "herdr.tab": "tb1" }, foreground: { argv: ["claude"] } }) } : { code: 3, stdout: "" }) : run(cmd, args, o));
    const work = { home: () => home, exec, presetsFor: () => [{ name: "implementer", command: "claude", file: "/p.md", body: "" }], platform: () => "macos", launcher: () => false, clock: Date.now, defs: () => [def], appHome: () => join(home, "app"), log: (m) => notes.push(m),
      has: async (test, ...a) => (await run("sh", ["-c", test, "sh", ...a])).code === 0, files: { read, readTextFile: read, writeTextFile: async (p, text, old) => { if (old !== undefined && old !== await read(p)) throw new Error("changed"); if (work.shut && old) throw new Error("read-only"); writeFileSync(p, text); }, editTasks: async () => {}, bodies: async () => ({}) } };
    const cards = new CardWork(work), a = { ws: "acme", name: "diary", id: "diary" }, asked = () => ({ ws: "acme", preset: "implementer", text: "Make it faster" });
    let cut = false;
    const start = async (row, ask = asked()) => { const card = await cards.check(a, row, ask, repo), next = { ...row, run: { n: (row.run?.n ?? 0) + 1, id: "f#1", tab: "tb1", card, ws: "acme" } }; return cards.launch(a, next, ask, repo, async () => { const t = `t${agents.length + 1}`; agents.push(t); live.add(t); if (cut) throw new Error("hc took longer than 60 s"); return t; }); };
    const who = async (c) => (await run(once, ["card", "who", "acme", c])), row = { id: "f", title: "Faster" };
    const first = await start(row);
    assert.deepEqual([first.card.id, first.terminal, (await who("ACM-1")).code], ["ACM-1", "t1", 1]);
    assert.match(await read(first.card.file), /\nterminal: t1\n/);
    // Again, with its own earlier agent still there: that one is no reason.
    const again = { ...row, run: { n: 1, terminal: "t1", tab: "tb1", card: first.card } };
    assert.equal((await start(again)).terminal, "t2");
    // A phone put another one on the card since the task was last looked at.
    const old = { ...row, run: { n: 2, terminal: "t1", tab: "tb1", card: first.card } };
    await assert.rejects(start(old), /^Error: An agent works on it already: Go to on the card shows it\. Its card ACM-1 stays on the board\./);
    // A phone is starting one.
    const now = { ...row, run: { n: 2, terminal: "t2", tab: "tb1", card: first.card } };
    await run(once, ["card", "take", "acme", "ACM-1", "p", String(process.pid), "60", "phone tree 1 -"]);
    const before = await read(first.card.file);
    await assert.rejects(start(now, { ...asked(), text: "Make it slower", preset: "implementer" }), /^Error: It's being started from a phone\. Its card ACM-1 stays on the board\./);
    assert.equal(await read(first.card.file), before, "the card gets this task's lines only under its lock");
    assert.deepEqual(agents, ["t1", "t2"]);
    await run(once, ["card", "free", "acme", "ACM-1", "p"]);
    // Nobody answered, and its terminal is there all the same.
    cut = true;
    const came = await start(now);
    cut = false;
    assert.deepEqual([came.terminal, came.card.id, (await who("ACM-1")).code], ["t3", "ACM-1", 1]);
    assert.match(await read(first.card.file), /\nterminal: t3\ntab: tb1\n/);
    now.run.terminal = "t3";
    // Its card can't be written once the agent runs: the lock stays on that one.
    const made = cards.make.bind(cards); cards.make = async (...x) => { const m = await made(...x); work.shut = true; return m; };
    assert.equal((await start(now)).terminal, "t4");
    assert.match((await who("ACM-1")).stdout, /^assistant agent \d+ t4\n$/);
    assert.match(notes.join(), /read-only/);
  } finally { process.env.HOME = was; }
});

// --- a start that's cut off, with the real command, Git and a script ---
// A host whose calls stop being answered, as the window's do when the board is closed or reloaded: its process lives, and what it ran goes on.
test("cut off while its script runs: held as long as that, then free, and never two scripts at once", { skip }, async () => {
  const home = join(root, "h3"), repo = join(home, "acme"), dir = join(home, ".herdr/workspaces/acme"), file = join(dir, "tasks/ACM-1.md"), exec = ran(home), once = (...a) => exec(`${MODS}/ws-switcher/bin/herdr-ws-once`, ["card", ...a]);
  for (const d of [repo, join(dir, "tasks")]) mkdirSync(d, { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=x", "-c", "user.email=x@x", ...a], { env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null" } }).toString();
  git("init", "-q", "-b", "main"); writeFileSync(join(repo, "a"), "a"); git("add", "."); git("commit", "-q", "-m", "a");
  // It runs until the test has seen it hold the card.
  const line = 'mkdir "$HOME/busy" || echo TWO >> "$HOME/ran"; i=0; while [ ! -e "$HOME/go" ] && [ $i -lt 600 ]; do sleep 0.1; i=$((i + 1)); done; rmdir "$HOME/busy"; echo ran >> "$HOME/ran"';
  writeFileSync(file, card()); writeFileSync(join(dir, "worktrees.json"), JSON.stringify({ acme: { setup: line } })); writeFileSync(join(home, ".herdr/workspaces/.worktree-scripts.json"), JSON.stringify({ "acme/acme/setup": line }));
  let agents = 0;
  const press = (cut = () => false) => { const call = async (cmd, args, o) => { const r = await run(cmd, args, o); return cut() ? new Promise(() => {}) : r; }, run = (cmd, args, o) => new Promise((r, no) => execFile(cmd, args, { cwd: o?.cwd, env: { ...process.env, HOME: home, PATH: "/usr/bin:/bin" } }, (e, stdout, stderr) => (e?.code === "ENOENT" ? no(e) : r({ code: e ? e.code ?? null : 0, stdout, stderr }))));
    return cardStarter({ home: () => home, appHome: () => "/none", exec: call, isThere: async (p) => existsSync(p), platform: () => "macos", launcher: () => false, knownAgents: async () => [], presetsFor: () => [], specInfo: async () => null, readTextFile: async (p) => (existsSync(p) ? readFileSync(p, "utf8") : null), writeTextFile: async () => {},
      hold: holdBy({ exec: call, file: () => `${MODS}/ws-switcher/bin/herdr-ws-once` }, "window"), there: async () => null })
      .startCard({ def: { ...DEF, root: repo, folders: [] }, task: { ...TASK, file, folder: "" }, worktree: true, update: async () => {}, launch: async () => { agents++; return { terminal: "t1", tab: "x" }; } }); };
  let off = false;
  press(() => off);
  for (let i = 0; i < 3000 && !existsSync(join(home, "busy")); i++) await new Promise((r) => setTimeout(r, 20)); // Git makes the worktree first, and only the script says that it began
  off = true;
  await assert.rejects(press(), (e) => e instanceof Held && e.step === "setup");
  writeFileSync(join(home, "go"), "");
  for (let i = 0; i < 100 && existsSync(join(home, "busy")); i++) await new Promise((r) => setTimeout(r, 50));
  // From the script's end it's the window's for a minute, and no longer: nobody goes on with it.
  const at = join(home, ".herdr/starting/acme/ACM-1");
  for (let i = 0; i < 400 && readFileSync(at, "utf8").split("\n")[0].includes(","); i++) await new Promise((r) => setTimeout(r, 50)); // until the script's own number is off it
  const [pids, , until] = readFileSync(at, "utf8").split("\n");
  assert.equal(pids, String(process.pid)); assert.ok(Number(until) - Date.now() / 1000 <= 60);
  writeFileSync(at, readFileSync(at, "utf8").replace(until, "1000"));
  await press();
  assert.equal(readFileSync(join(home, "ran"), "utf8"), "ran\nran\n", "one after the other");
  assert.deepEqual([agents, (await once("who", "acme", "ACM-1")).code], [1, 1]);
  // Git's own marks of a worktree it never got done with.
  const [tree] = git("worktree", "list", "--porcelain").split("\n\n").filter((x) => x.includes("task/")).map((x) => /^worktree (.*)/.exec(x)[1]), mark = join(repo, ".git/worktrees", tree.split("/").pop(), "locked");
  writeFileSync(mark, "initializing\n");
  await assert.rejects(press(), /^Error: Git was stopped while it made this card's worktree/);
  git("worktree", "remove", "-f", "-f", tree.split("/").pop());
  await press();
  assert.equal(agents, 2, "what it says to do is enough");
});

// --- the board ---
const ONCE = "/herdr-ws-once card/", NEW = "/^herdr-app do (tab|space)\\.new/", T = "~/.herdr/workspaces/acme/tasks";
const SPEC = { id: "acme/gift", title: "Gift subscriptions", file: "/x/spec.md", status: "accepted", criteria: [{ n: 1, text: "a" }, { n: 2, text: "b" }], slices: [{ id: "S1", what: "Buy one", criteria: [1], repo: "api", after: [] }, { id: "S2", what: "Send it", criteria: [2], repo: "web", after: [] }] };
const BUILD = "---\nid: ACM-9\ntitle: Gift subscriptions\nstatus: todo\nspec: acme/gift\n---\n\n## Slices\n\n| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n|---|---|---|---|---|---|---|---|\n| S1 | Buy one | api | todo |  |  |  |  |\n| S2 | Send it | web | todo |  |  |  |  |\n";
const WAYS = { Start: ["acm-4", (s) => s.press("start-ACM-4")], Worktree: ["acm-4", (s) => s.press("wt-ACM-4")],
  "Start with…": ["acm-4", async (s) => { await s.right("card-ACM-4"); await s.press("cm-0"); await s.press("sw-go"); }],
  "Build slices…": ["acm-9", async (s) => { await s.press("build-ACM-9"); await s.press("bd-agent:claude"); await s.press("bd-go"); }] };
const toasts = (screen) => screen.asked("toast").filter((a) => a.mod === "ws-board").map(({ title, body, level }) => ({ title, body, level }));
async function board(way, once, more = {}) {
  const screen = await open("ws-board", { mods: process.env.HOLD_MODS, state: { keep: true, files: { [`${T}/acm-9.md`]: BUILD }, terminals: [{ address: "t50", state: "live", pid: 500, labels: { "herdr.tab": "tb50" }, argv: ["claude"] }], ...more,
    programs: { "/herdr-ws-spec spec info/": { stdout: JSON.stringify({ specs: [{ asked: "acme/gift", ...SPEC }] }) }, "/herdr-ws-spec spec show/": { stdout: JSON.stringify(SPEC) }, [NEW]: { stdout: '{"terminal":"t50","tab":"tb50"}' }, ...(once ? { [ONCE]: once } : {}) } } });
  await WAYS[way][1](screen); await screen.wait(3000);
  const calls = screen.asked().filter((a) => a.kind === "exec" || a.kind === "write").map((a) => a.full ?? a.text);
  return { screen, calls, made: calls.filter((c) => /^herdr-app do (tab|space)\.new/.test(c)), locks: screen.asked("exec").filter((a) => /herdr-ws-once$/.test(a.cmd)).map((a) => a.args), toasts: toasts(screen), file: screen.file(`${T}/${WAYS[way][0]}.md`) };
}
for (const way of Object.keys(WAYS)) {
  const [name] = WAYS[way], id = name.toUpperCase();
  test(`the board, ${way}: held by a phone, by nobody, and without the command`, async () => {
    const held = await board(way, { code: 75, stdout: "phone setup 1798372758000 -\n" });
    assert.deepEqual([held.made, held.toasts, held.locks.length], [[], [{ title: `Didn't start ${id}`, body: "It's being started from a phone.", level: "info" }], 1]);
    assert.doesNotMatch(held.file, /terminal:/);
    const mine = await board(way, { code: 0 });
    assert.equal(mine.made.length, 1);
    assert.match(mine.file, /\nstatus: doing\n[^]*terminal: t50\ntab: tb50\n/);
    const steps = mine.locks.filter((l) => l[1] !== "run").map(([, verb, ws, c, , pids, seconds, says]) => [verb, ws, c, pids, seconds, says?.split(" ").filter((_, i) => i !== 2).join(" ")]);
    const at = ["acme", name];
    assert.deepEqual(steps, [["take", ...at, "mine", "60", "window preparing -"], ...(way === "Worktree" ? [["keep", ...at, "mine", "60", "window tree -"], ["keep", ...at, "mine", "60", "window setup -"]] : []),
      ["keep", ...at, "-", "120", `window run name:${id}`], ["keep", ...at, "500", "0", "window agent t50"], ["free", ...at, undefined, undefined, undefined]]);
    // Git runs with its own process in the lock.
    assert.deepEqual(mine.locks.filter((l) => l[1] === "run").map((l) => [...l.slice(0, 4), l[5], ...l.slice(7, 8)]), way === "Worktree" ? [["card", "run", ...at, "620", "git"]] : []);
    assert.equal(new Set(mine.locks.map((l) => l[4])).size, 1, "one token");
    const order = mine.calls.filter((c) => /herdr-ws-once|^herdr-app do (tab|space)\.new/.test(c) || c.includes(`${name}.md`)).map((c) => /once card (\w+)|do (\w+\.new)/.exec(c)?.slice(1).find(Boolean) ?? "write");
    assert.deepEqual(order.slice(-5), ["keep", /\w+\.new/.exec(mine.made[0])[0], "keep", "write", "free"]);
    const none = await board(way, null);
    assert.deepEqual([none.made.length, none.toasts, none.locks.length], [1, [], 1]);
    if (id === "ACM-9") return; // on Windows its spec's command goes through Git's sh, which nothing answers here
    const win = await board(way, null, { platform: "windows" });
    assert.deepEqual([win.made.length, win.locks], [1, []]);
  });
}
for (const [what, seen] of [["the board has read it", 2500], ["right after it's written", 0]]) {
  test(`the board, Start with…: an agent that got onto the card while the dialog was open, ${what}`, async () => {
    const other = '---\nid: ACM-4\ntitle: Dark mode for the dashboard\nstatus: doing\nfolder: web\nterminal: t50\ntab: tb50\n---\n';
    const screen = await open("ws-board", { mods: process.env.HOLD_MODS, state: { keep: true, terminals: [{ address: "t50", state: "live", pid: 500, labels: { "herdr.tab": "tb50" }, argv: ["claude"] }], programs: { [ONCE]: { code: 0 }, "hc get": { stdout: JSON.stringify({ state: "live", pid: 5, labels: { "herdr.tab": "tb50" }, foreground: { argv: ["claude"] } }) }, [NEW]: { stdout: '{"terminal":"t51","tab":"tb51"}' } } } });
    await screen.right("card-ACM-4"); await screen.press("cm-0");
    screen.host.files.write(`${screen.host.home}/.herdr/workspaces/acme/tasks/acm-4.md`, other);
    if (seen) await screen.wait(seen);
    await screen.press("sw-go"); await screen.wait(3000);
    assert.deepEqual(screen.asked("exec").filter((a) => /\.new/.test(a.full)), []);
    assert.deepEqual(toasts(screen), [{ title: "Didn't start ACM-4", body: "An agent works on it already: Go to on the card shows it.", level: "info" }]);
    assert.deepEqual(screen.asked("toast").at(-1).action, { name: "agent.focus", args: { terminal: "t50" } });
    assert.match(screen.file(`${T}/acm-4.md`), /terminal: t50/);
  });
}
test("the board: an agent that's on the card by now, which its list doesn't know yet", async () => {
  // Another start wrote the card while this one waited for the lock; the board's own card is still the old one.
  const other = '---\nid: ACM-4\ntitle: Dark mode for the dashboard\nstatus: doing\nfolder: web\nterminal: t50\ntab: tb50\n---\n';
  const screen = await open("ws-board", { mods: process.env.HOLD_MODS, state: { keep: true, terminals: [], programs: { [ONCE]: { code: 0, after: 200 }, "hc get": { stdout: JSON.stringify({ state: "live", pid: 5, labels: { "herdr.tab": "tb50" }, foreground: { argv: ["claude"] } }) } } } });
  screen.host.files.write?.(screen.host.home + `/.herdr/workspaces/acme/tasks/acm-4.md`, other);
  await screen.press("start-ACM-4"); await screen.wait(2000);
  assert.deepEqual(screen.asked("exec").filter((a) => /\.new/.test(a.full)), []);
  assert.deepEqual(toasts(screen), [{ title: "Didn't start ACM-4", body: "An agent works on it already: Go to on the card shows it.", level: "info" }]);
});
