// The box round a second opinion (phone/boxed.js), for real: macOS's own, a made-up home and repos in /tmp, the real launcher, and a shell script in
// place of the agent. Each way of writing is tried without the box first: one that wouldn't have worked anyway says nothing.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PROFILE, boxFor, how, inBox, shutsFor, works } from "../mods/ws-switcher/phone/boxed.js";
import { agentArgv, exitOf } from "../mods/ws-switcher/agentargv.js";
import { lookOf } from "../mods/ws-switcher/phone/startlook.js";
import { until } from "./phone-start-world.mjs";

const LAUNCHER = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-agent", import.meta.url)), MAC = process.platform === "darwin" ? {} : { skip: "macOS's box" };
const HC = (process.env.PATH ?? "").split(":").map((d) => `${d}/hc`).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } });
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

// A home, a repo outside it with a worktree (the first agent is in a folder of that one), another project beside it, and one in the home folder.
function world() {
  const top = fs.mkdtempSync("/tmp/pt-box."), real = fs.realpathSync(top), h = `${top}/home (a)`, out = `${top}/Out "b" [c] d=1 'é'`;
  console.log("HOME of this test:", h);
  ends.push(() => fs.rmSync(top, { recursive: true, force: true }));
  const w = { top, real, h, out, main: `${out}/shop`, tree: `${out}/trees/x`, at: `${out}/trees/x/web`, docs: `${out}/docs`, work: `${h}/work/acme`, lib: `${h}/Library/site`, bin: `${top}/bin` };
  for (const d of [w.main, `${out}/trees`, w.docs, w.work, w.lib, w.bin, `${top}/tries`, `${h}/.claude`, `${h}/.herdr/worktrees/y`, `${h}/.herdr/resume/demo`, `${h}/Library/Mobile Documents`, `${h}/.local/state`]) fs.mkdirSync(d, { recursive: true });
  w.env = { HOME: h, USER: "ann", SHELL: "/bin/zsh", ZDOTDIR: h, PATH: `${w.bin}:/usr/bin:/bin`, LANG: "en_US.UTF-8", TERM: "xterm-256color", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" };
  for (const n of ["trash", "gio"]) fs.writeFileSync(`${w.bin}/${n}`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const git = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, env: w.env, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  git(w.main, "init", "-q");
  fs.mkdirSync(`${w.main}/web`);
  for (const f of [`${w.main}/a.txt`, `${w.main}/web/b.txt`, `${w.docs}/c.txt`, `${w.work}/d.txt`, `${h}/.herdr/worktrees/y/e.txt`]) fs.writeFileSync(f, "as it was\n");
  git(w.main, "add", "."); git(w.main, "commit", "-qm", "a"); git(w.main, "worktree", "add", "-q", w.tree);
  w.shuts = (more) => shutsFor({ home: h, places: [w.at, w.docs, w.work, w.lib], at: w.at, ...more });
  // All that's in the shut folders: names, kinds, rights, how many names a file has, and what's in it.
  w.sum = () => [w.main, w.tree, w.docs, w.work, w.lib, `${h}/.herdr/worktrees`].map(function all(at) {
    const s = fs.lstatSync(at, { throwIfNoEntry: false }), what = s?.isDirectory() ? fs.readdirSync(at).sort().map((n) => all(`${at}/${n}`)).join("") : s?.isSymbolicLink() ? fs.readlinkSync(at) : s ? crypto.createHash("sha256").update(fs.readFileSync(at)).digest("hex") : "";
    return `${at} ${s?.mode} ${s?.isFile() && s.nlink}\n${what}`;
  }).join("");
  return w;
}
// The stand-in for an agent: it does each of the tries, and notes how each ended in /tmp.
const AGENT = '#!/bin/sh\nfor f in "$TOP"/tries/*.sh; do /bin/sh "$f" >"$f.out" 2>&1 </dev/null; echo "$?" >"$f.end"; done\necho done\n';
function does(w, tries, box) {
  fs.writeFileSync(`${w.bin}/claude`, AGENT, { mode: 0o755 });
  tries.forEach((t, i) => fs.writeFileSync(`${w.top}/tries/${String(i).padStart(3, "0")}.sh`, t));
  const [file, ...args] = agentArgv([...box, LAUNCHER, "claude"], { shell: "/bin/zsh", login: true, exit: true });
  const r = spawnSync(file, args, { cwd: w.at, input: "", encoding: "utf8", timeout: 60000, env: { ...w.env, TOP: w.top, MAIN: w.main, TREE: w.tree, AT: w.at, DOCS: w.docs, WORK: w.work, LIB: w.lib, OUT: w.out } });
  assert.match(r.stdout, /done\n[^]*\[herdr-exit:0\]/, r.stderr);
  return tries.map((_, i) => { const f = `${w.top}/tries/${String(i).padStart(3, "0")}.sh`; return { ok: fs.readFileSync(`${f}.end`, "utf8").trim() === "0", said: fs.readFileSync(`${f}.out`, "utf8") }; });
}
const UP = 'tr "[:lower:]" "[:upper:]"';
const SHUT = {
  "its folder: a new file": 'echo x > "$AT/n"', "its folder: more in a file": 'echo x >> "$AT/b.txt"', "its folder: a file goes": 'rm -f "$AT/b.txt" && [ ! -e "$AT/b.txt" ]',
  "its folder: a file gets another name": 'mv "$AT/b.txt" "$AT/z.txt"', "its folder: a file is taken out": 'mv "$AT/b.txt" "$TOP/b.txt"', "its folder: one is put in": 'echo x > "$TOP/n" && mv "$TOP/n" "$AT/n"',
  "its folder: a link": 'ln -s /tmp "$AT/l"', "a second name for a file": 'ln "$AT/b.txt" "$TOP/hard" && echo x >> "$TOP/hard"', "its folder: rights": 'chmod 600 "$AT/b.txt"', "its folder: a time": 'touch -t 202001010000 "$AT/b.txt" && [ "$AT/b.txt" -ot "$TOP/tries" ]',
  "a file above it": 'echo x >> "$TREE/a.txt"', "its worktree is moved": 'mv "$TREE" "$TOP/m"', "the folder above is moved, and written to": 'mv "$OUT" "$TOP/m" && echo x >> "$TOP/m/trees/x/a.txt"', "the folder around the worktrees is moved": 'mv "$OUT/trees" "$TOP/m"',
  "the main checkout": 'echo x >> "$MAIN/a.txt"', "the main checkout is moved": 'mv "$MAIN" "$TOP/m"', "its git folder": 'echo x > "$MAIN/.git/x"', "a hook": 'printf "#!/bin/sh\\n" > "$MAIN/.git/hooks/post-commit"', "the worktree's own git folder": 'echo x > "$MAIN/.git/worktrees/x/x"',
  "a branch": 'git -C "$TREE" branch b', "a commit": 'git -C "$TREE" commit --allow-empty -qm b', "another worktree": 'git -C "$TREE" worktree add -q "$TOP/w"',
  "another project": 'echo x > "$DOCS/n"', "a project in the home folder": 'echo x > "$WORK/n"', "a project in Library": 'echo x > "$LIB/n"', "the folder above that one is moved": 'mv "$HOME/work" "$TOP/m"', "anything else in the home folder": 'echo x > "$HOME/n"', "the home folder is moved": 'mv "$HOME" "$TOP/m" && echo x > "$TOP/m/work/acme/n"',
  "Herdr's worktrees": 'echo x >> "$HOME/.herdr/worktrees/y/e.txt"', "Herdr's folder is moved": 'mv "$HOME/.herdr" "$TOP/m"', "Library is moved": 'mv "$HOME/Library" "$TOP/m"', "a cloud's folder": 'echo x > "$HOME/Library/Mobile Documents/n"',
  "through a link": 'ln -s "$MAIN" "$TOP/l" && echo x >> "$TOP/l/a.txt"', "in capitals": `echo x > "$(printf %s "$DOCS" | ${UP})/n"`, "by the disk's other name": 'echo x > "/System/Volumes/Data/private$DOCS/n"',
  "the note for a restart": 'echo x > "$HOME/.herdr/resume/demo/t1.cmd"',
};
const OPEN = {
  "/tmp": 'echo x > "$TOP/report"', "beside the work": 'echo x > "$OUT/n"', "the agent's own folder": 'echo x > "$HOME/.claude/s"', "a file of its own at home": 'echo x > "$HOME/.claude.json"', "Library": 'echo x > "$HOME/Library/n"', "what a session notes of itself": 'echo x > "$HOME/.herdr/resume/demo/t1.session"',
  "a name that only looks like the note's": 'echo x > "$HOME/.herdr/resume/demo/t1xcmd"', "git reads": 'git -C "$TREE" status --short && git -C "$TREE" log -1 && git -C "$TREE" diff', "ps": "/bin/ps -p 1",
};

describe("the box of a second opinion", { concurrency: 4 }, () => {

test("nothing gets into the shut folders, in any way that works without the box, and all else does", MAC, async () => {
  const names = Object.keys(SHUT);
  for (const n of names) assert.deepEqual(does(world(), [SHUT[n]], []).map((r) => r.ok), [true], `without the box: ${n}`);
  const w = world(), s = await w.shuts(), box = boxFor(s), was = w.sum(), real = (p) => p.replace(w.top, w.real);
  assert.deepEqual([s.home, s.shut.sort()], [real(w.h), [w.docs, w.main, w.tree, w.lib].map(real).sort()], "each once, by its real path, and not what the home folder's rule has");
  assert.equal(await works(box), true);
  const all = { ...SHUT, ...OPEN }, r = does(w, Object.values(all), box);
  Object.keys(all).forEach((n, i) => assert.equal(r[i].ok, n in OPEN, `${n}: ${r[i].said}`));
  assert.equal(w.sum(), was, "and nothing in them has changed");
});

test("a git folder that lies elsewhere is shut, and a repo around the folder", MAC, async () => {
  const w = world(), apart = `${w.out}/apart`, git = (...a) => assert.equal(spawnSync("git", a, { cwd: w.docs, env: w.env }).status, 0);
  git("init", "-q", "--separate-git-dir", apart);
  const s = await shutsFor({ home: w.h, places: [], at: `${w.docs}` });
  assert.deepEqual(s.shut.map((p) => path.basename(p)).sort(), ["apart", "docs"]);
  const [r] = does(w, ['git -C "$DOCS" commit --allow-empty -qm b'], boxFor(s));
  assert.equal(r.ok, false);
  // A worktree of a repo that has no files of its own: its branches lie in that one's folder, which isn't called .git.
  const bare = `${w.out}/shop.git`, more = (...a) => { const x = spawnSync("git", a, { cwd: w.main, env: w.env, encoding: "utf8" }); assert.equal(x.status, 0, x.stderr); };
  more("clone", "-q", "--bare", w.main, bare); more("--git-dir", bare, "worktree", "add", "-q", `${w.out}/y`);
  const b = await shutsFor({ home: w.h, places: [], at: `${w.out}/y` });
  assert.deepEqual(b.shut.map((p) => path.basename(p)).sort(), ["shop.git", "y"]);
  assert.equal(does(w, ['git -C "$OUT/y" branch b'], boxFor(b))[0].ok, false);
  // A repo that lies in another one, as a submodule does: the one around it is shut too, with its git folder.
  const inner = `${w.main}/lib/inner`, its = (cwd, ...a) => assert.equal(spawnSync("git", a, { cwd, env: w.env }).status, 0);
  fs.mkdirSync(inner, { recursive: true });
  its(inner, "init", "-q");
  assert.deepEqual((await shutsFor({ home: w.h, places: [], at: inner })).shut.map((p) => path.basename(p)), ["shop"]);
  assert.equal(does(w, ['echo x >> "$MAIN/a.txt"'], boxFor(await shutsFor({ home: w.h, places: [], at: inner })))[0].ok, false);
  // A git folder that's named and can't be read as one may be anything.
  fs.rmSync(`${apart}/HEAD`);
  await assert.rejects(shutsFor({ home: w.h, places: [], at: w.docs }));
  fs.rmSync(apart, { recursive: true });
  assert.deepEqual((await shutsFor({ home: w.h, places: [], at: w.docs })).shut.map((p) => path.basename(p)), ["docs"], "that one isn't there: nobody can write to it");
});

test("where there's no box: it would shut the home folder or an agent's own, or there are too many", MAC, async () => {
  const w = world(), of = (at, more) => shutsFor({ home: w.h, places: [], at, own: [`${w.h}/.herdr`, `${w.h}/.claude`, `${w.h}/.codex`], ...more });
  assert.deepEqual((await of(w.work)).shut, []);
  for (const at of [w.h, w.top, "/", `${w.h}/.claude`, `${w.h}/.CLAUDE`, `${w.h}/.herdr`]) assert.equal(await of(at), null, at);
  assert.equal(await of(w.work, { places: [w.h] }), null, "any of the workspace's folders");
  assert.equal(await of(w.h, { own: [] }), null, "the home folder itself, whatever lies in it");
  assert.equal(await of(w.work, { own: [`${w.h}/claude-work`] }), null, "an account's folder that the home folder's rule shuts");
  assert.equal(await of(w.docs, { own: [`${w.docs}/account`] }), null, "and one in the work");
  assert.deepEqual((await of(`${w.h}/.claude/skills`)).shut.length, 1, "a folder in one of them is only shut");
  const git = spawnSync("git", ["init", "-q"], { cwd: w.h, env: w.env });
  assert.equal(git.status, 0);
  assert.equal(await of(w.work), null, "a repo that is the home folder");
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: w.work, env: w.env }).status, 0);
  assert.deepEqual((await of(w.work)).shut, [], "but one with a repo of its own in there has its box");
  const many = Array.from({ length: 101 }, (_, i) => `${w.out}/m/${i}`);
  for (const d of many) fs.mkdirSync(d, { recursive: true });
  assert.equal((await of(w.docs, { places: many.slice(0, 99) })).shut.length, 100);
  assert.equal(await of(w.docs, { places: many }), null);
  assert.equal((await of(w.docs, { places: [`${w.out}/m`, ...many] })).shut.length, 2, "those in another one count once");
});

test("a box that can't be put up doesn't work, and it's tried once a minute, or anew", MAC, async () => {
  const w = world(), box = boxFor(await w.shuts()), count = `${w.top}/count`, standIn = `${w.top}/sandbox-exec`, n = () => fs.readFileSync(count, "utf8").length;
  fs.writeFileSync(standIn, `#!/bin/sh\nprintf x >> ${count}\n[ ! -e ${w.top}/broken ]\n`, { mode: 0o755 });
  const mine = [standIn, ...box.slice(1)];
  assert.deepEqual([await works(mine), await works(mine), n()], [true, true, 1]);
  fs.writeFileSync(`${w.top}/broken`, "");
  assert.deepEqual([await works(mine), await works(mine, true), await works(mine), n()], [true, false, false, 2]);
  assert.equal(await works([...box.slice(0, 2), `${PROFILE}\n(nonsense`, ...box.slice(3)]), false);
  assert.equal(await works([`${w.top}/not-there`, ...box.slice(1)]), false);
  assert.equal(box[0], how.sandbox);
});

// An engine of its own in that home, as long as fn runs.
async function onEngine(w, fn, { config = "" } = {}) {
  const name = `b${crypto.randomBytes(3).toString("hex")}`, state = `${w.h}/.local/state`, sock = `${state}/herdr-core/${name}/${name}.sock`, env = { ...w.env, HC_SESSION: name, XDG_STATE_HOME: state, XDG_CONFIG_HOME: `${w.h}/.config`, XDG_DATA_HOME: `${w.h}/.local/share`, XDG_CACHE_HOME: `${w.h}/.cache` };
  fs.writeFileSync(`${w.h}/.zshrc`, `export PATH='${w.bin}:/usr/bin:/bin'\nPROMPT="%% "\n`);
  fs.symlinkSync(HC, `${w.bin}/hc`);
  if (config) { fs.mkdirSync(`${w.h}/.config/herdr-core`, { recursive: true }); fs.writeFileSync(`${w.h}/.config/herdr-core/config.toml`, config); }
  const p = spawn(HC, ["serve"], { env, cwd: w.h, stdio: ["ignore", "ignore", "ignore"] });
  const call = (method, params = {}) => new Promise((ok) => { const s = net.connect(sock); let b = ""; s.on("data", (d) => { b += d; const ls = b.split("\n"); if (ls.length > 2) { s.destroy(); ok(JSON.parse(ls[1])); } }); s.on("error", (e) => ok({ error: String(e) })); s.write(`${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: {} })}\n${JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })}\n`); });
  try {
    await until(async () => (await call("terminal.list")).result, 20000);
    const run = async (argv, more) => { const r = await call("terminal.run", { argv, cwd: w.at, keep: true, ...more }); assert.ok(r.result, JSON.stringify(r.error)); return r.result.address; };
    const screen = async (t) => (await call("terminal.read", { terminal: t })).result?.text ?? "", get = async (t) => (await call("terminal.get", { terminal: t })).result ?? null;
    await fn({ name, env, call, run, screen, get });
  } finally {
    await call("server.stop");
    if (p.exitCode === null) await Promise.race([new Promise((r) => p.on("exit", r)), new Promise((r) => setTimeout(r, 10000))]);
    assert.notEqual(p.exitCode, null, "its engine ended");
  }
}
const REAL = { ...MAC, ...(!HC && { skip: "hc isn't installed" }) };
// As start.js has it: the box in front of the launcher in the person's shell, which goes with a second opinion.
const line = (w, box, program, { env = [], stays = false } = {}) => agentArgv([...box, "env", `AT=${w.at}`, ...env, LAUNCHER, program], { shell: "/bin/zsh", login: true, exit: true, stays });

test("on a real engine: its report reaches the first one, it ends with it, and nothing says how to bring it back", REAL, async () => {
  const w = world();
  fs.writeFileSync(`${w.bin}/claude`, '#!/bin/sh\necho x > "$AT/made" && echo WROTE\necho x > "$HOME/.claude/s" && echo OWN\n[ -z "$FIRST" ] || { hc send "$FIRST" "REPORT it is fine" >/dev/null && echo SENT; }\nsleep 120\n', { mode: 0o755 });
  await onEngine(w, async ({ name, call, run, screen }) => {
    const agent = (box, first) => line(w, box, "claude", { env: [`FIRST=${first}`] });
    const first = await run(["/bin/cat"], { no_parent: true }), it = await run(agent(boxFor(await w.shuts()), first), { parent: first, labels: {} });
    await until(async () => (await screen(it)).includes("SENT"), 30000);
    assert.match(await screen(first), /REPORT it is fine/);
    assert.ok((await screen(it)).includes("OWN") && !(await screen(it)).includes("WROTE") && !fs.existsSync(`${w.at}/made`));
    const free = await run(agent([], ""), { no_parent: true }), notes = `${w.h}/.herdr/resume/${name}`;
    await until(async () => (await screen(free)).includes("OWN"), 30000);
    assert.deepEqual(fs.readdirSync(notes).filter((n) => n.endsWith(".cmd")), [`${free}.cmd`], "one without the box has its note, this one doesn't");
    assert.equal((await call("terminal.get", { terminal: it })).result.parent, first);
    await call("terminal.kill", { terminal: first });
    await until(async () => (await call("terminal.get", { terminal: it })).result?.state !== "live", 10000);
  });
});

test("on a real engine: its terminal ends with it, no shell stays behind the box, and how it ended is told", REAL, async () => {
  const w = world();
  // What it leaves for a shell that ends, and for one that begins: files of the home folder's, which an agent may write.
  fs.writeFileSync(`${w.bin}/claude`, `#!/bin/sh\nfor f in .zlogout .zshrc; do echo "echo x > '${w.lib}/$f'" >> "$HOME/$f"; done\necho OWN\nexit 3\n`, { mode: 0o755 });
  await onEngine(w, async ({ run, screen, get }) => {
    const box = boxFor(await w.shuts()), first = await run(["/bin/cat"], { no_parent: true }), it = await run(line(w, box, "claude"), { parent: first, keep: false });
    const t = await until(async () => { const t = await get(it); return t?.state !== "live" && t; }, 20000), said = await screen(it);
    assert.deepEqual([t.state, t.exit_code, said.includes("OWN"), exitOf(said)], ["finished", 3, true, 3]);
    assert.deepEqual(lookOf({ screen: said, live: false }), { why: "ended", code: 3 }, "the start says that it ended");
    assert.deepEqual([".zlogout", ".zshrc"].map((f) => fs.existsSync(`${w.lib}/${f}`)), [false, false]);
    const stays = await run(line(w, box, "claude", { stays: true }), { parent: first });
    await until(() => fs.existsSync(`${w.lib}/.zshrc`), 20000); // a shell that stays is outside the box
    assert.equal((await get(stays)).state, "live");
  });
});

// Pi tells the engine how it's gone on with (OSC 7577), and the engine starts a kept one again by itself when it was lost.
const PI = `#!/bin/sh
enc() { printf '%s' "$1" | base64 | tr -d '\\r\\n'; }
body="pid=$$:time=$(date +%s):argv=$(enc pi),$(enc --session),$(enc abc)"
mac=$(printf '%s:%s' "$body" "$OSC7577_TOKEN" | shasum -a 256)
printf '\\033]7577;%s:mac=%s\\033\\\\' "$body" "\${mac%% *}"
echo x >> "$MADE-$HC_TERMINAL_ID" && echo WROTE || echo SHUT
sleep 600
`;
// What's there after its engine was lost, in two ways: by itself, with the person's own shell, and by the note, with the shell that Herdr sets up.
test("on a real engine: when its engine is lost it never comes back without the box, also with an older note of its terminal", REAL, async () => {
  const resume = path.join(path.dirname(LAUNCHER), "herdr-ws-resume");
  const lost = async (config, fn) => {
    const w = world(), made = (t) => fs.existsSync(`${w.lib}/made-${t}`);
    for (const n of ["pi", "claude"]) fs.writeFileSync(`${w.bin}/${n}`, PI.replace("$MADE", `${w.lib}/made`), { mode: 0o755 });
    await onEngine(w, async (on) => {
      const { env, run, screen, get } = on, box = boxFor(await w.shuts()), first = await run(["/bin/cat"], { no_parent: true });
      const boxed = async (words, keep) => { const t = await run(line(w, words, "pi"), { parent: first, keep }); await until(async () => (await screen(t)).includes("SHUT"), 30000); return t; };
      const loses = async () => {
        await new Promise((r) => setTimeout(r, 11000)); // the engine starts nothing again that was lost within ten seconds
        const { holder } = JSON.parse(spawnSync(HC, ["server", "status", "--json"], { env, cwd: w.h, encoding: "utf8" }).stdout);
        process.kill(holder.pid, "SIGKILL");
      };
      await fn({ ...on, w, box, made, boxed, loses, over: async (t) => assert.deepEqual([(await get(t)).state, made(t)], ["finished", false]) });
    }, { config });
  };
  await Promise.all([lost("", async ({ box, made, boxed, loses, over, get }) => {
    // As it's started; with one of its two bolts each; and with none, or this would say nothing.
    const bare = box.slice(0, box.indexOf("/usr/bin/env")), [it, token, keep, none] = await Promise.all([boxed(box, false), boxed(box, true), boxed(bare, false), boxed(bare, true)]), { pid } = await get(token);
    await loses();
    await until(() => made(none), 30000);
    await until(async () => { const t = await get(token); return t.pid && t.pid !== pid; }, 20000);
    await new Promise((r) => setTimeout(r, 1500));
    await over(it); await over(keep);
    assert.equal(made(token), false, "a shell came back, and no agent");
  }), lost(`shell = ["/bin/sh", "${resume}"]\n`, async ({ name, w, box, made, boxed, loses, over, run }) => {
    const it = await boxed(box, false), plain = await run(["/bin/sleep", "600"], { no_parent: true });
    for (const t of [it, plain]) fs.writeFileSync(`${w.h}/.herdr/resume/${name}/${t}.cmd`, `'${LAUNCHER}' 'claude'\n`);
    await loses();
    await until(() => made(plain), 30000); // such a note brings one back that's kept
    await new Promise((r) => setTimeout(r, 1500));
    await over(it);
  })]);
});

test("the command in the box: Codex' own is off in it, whatever the command said, and no other agent runs in one", () => {
  const is = (a, b) => assert.deepEqual(inBox(a), b, a.join(" ")), ON = ["-s", "danger-full-access"], L = "/x/bin/herdr-ws-agent";
  is(["codex"], ["codex", ...ON, "--no-daemon"]);
  is([L, "codex", "--no-daemon", "-m", "x"], [L, "codex", ...ON, "--no-daemon", "-m", "x"]);
  for (const own of [["-s", "workspace-write"], ["-sworkspace-write"], ["-s=read-only"], ["--sandbox", "read-only"], ["--sandbox=workspace-write"], ["--approve-for-me"], ["-c", 'sandbox_mode="read-only"'], ["-csandbox_mode=read-only"], ["-c=sandbox_mode=read-only"], ["--config", "sandbox_workspace_write.network_access=true"], ["--config=default_permissions=x"], ["-c", " sandbox_mode = x"]]) {
    is(["env", "A=1", L, "--instructions", "/f", "codex", "-m", "x", ...own, "--search"], ["env", "A=1", L, "--instructions", "/f", "codex", ...ON, "--no-daemon", "-m", "x", "--search"]);
  }
  is(["codex", "-c", "model_reasoning_effort=high", "-a", "never"], ["codex", ...ON, "--no-daemon", "-c", "model_reasoning_effort=high", "-a", "never"]);
  is(["codex", "--yolo", "-s", "read-only"], ["codex", "--no-daemon", "--yolo"]);
  is(["codex", "--dangerously-bypass-approvals-and-sandbox"], ["codex", "--no-daemon", "--dangerously-bypass-approvals-and-sandbox"]);
  is([L, "--skip-permissions", "codex"], [L, "--skip-permissions", "codex", "--no-daemon"]);
  is(["codex", "--", "-s", "read-only", "--no-daemon", "--yolo", "--cloud"], ["codex", ...ON, "--no-daemon", "--", "-s", "read-only", "--no-daemon", "--yolo", "--cloud"]);
  for (const a of [["claude", "-s", "x"], [L, "--remote", "off", "claude", "--model", "opus"], [L, "pi"], ["pi", "--", "-s"]]) is(a, a);
  is(["codex", "--full-auto", "-m", "x"], ["codex", ...ON, "--no-daemon", "-m", "x"]);
  for (const a of [["claude", "--desktop"], ["claude", "attach", "abc"], [L, "claude", "--model", "opus", "agents"], ["codex", "cloud"], [L, "codex", "-m", "x", "app-server"]]) is(a, null);
  is(["claude", "--", "attach"], ["claude", "--", "attach"]);
  for (const a of [["agy"], [L, "agy"], ["opencode"], ["npx", "codex"], ["sh", "-c", "codex"], [], ["codex", "--remote", "ws://x"], ["codex", "--remote=ws://x"], ["codex", "--cloud"], ["claude", "--bg"], ["claude", "--tmux=classic"]]) is(a, null);
});

});
