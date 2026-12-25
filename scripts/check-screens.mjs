#!/usr/bin/env node
// Every mod drawn, and each of its controls pressed: each folder of mods/ with a main.js, in every place the layout has
// for it, once on a computer with nothing on it and once with the demo workspaces (scripts/drive.mjs draws and presses,
// with nothing done for real). Run by scripts/check.sh; offline, reads only this repo.
//
//   node scripts/check-screens.mjs [mod]...     only these mods
//   … --list                                    each control, and what became of it
//   … --mods <dir>                              another folder of mods, called "mods" (its test's)
//
// A press starts from the screen as it opens, so one never hides or causes what another does. A button is clicked, a
// text box is clicked and typed in. What a press opens is drawn, and that fails like any other draw; its own controls
// aren't pressed (they're counted: a test in tests/ presses those that matter), nor is one that's switched off.
//
// One line per failure, `check: <mod>, <with what>, <press>: <error> (<file and line>) — <the command that shows it>`, and
// exit 1 when any failed. The same error from more controls of a mod is one line, with how many.
import { fork } from "node:child_process";
import { availableParallelism, cpus } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { open, modsIn, otherPlaces } from "./drive.mjs";

const PROCESSES = Math.min(4, availableParallelism?.() ?? cpus().length); // at most, whatever the computer has
const PRESSES = 8; // a job's, so the processes end together
const OPENS = 40; // screens a process draws before a new one takes over: each keeps its copy of the mods in memory
const HANG = 20e3; // ms a job may take before it's called stuck

// --- a process: draws, presses, answers -------------------------------------------------------------------------------
const said = (e) => ({ message: String(e?.message ?? e).split("\n")[0], known: e?.constructor?.name === "Failed" });
// { mod, state, props, ids }: ids null draws the screen, tells its controls and presses the first of them.
async function job({ mod, state, props, ids, mods }) {
  const opts = { ...(mods ? { mods } : {}), ...(state === "empty" ? { state } : {}), ...(props === undefined ? {} : { props }) }, out = { results: [], opens: 0 };
  const fresh = () => { out.opens++; return open(mod, opts); };
  const press = async (screen, id) => {
    const r = { id };
    try {
      const was = screen.control(id);
      const there = new Set(screen.controls.map((c) => c.id));
      await screen.press(id);
      if (was.kind === "text box" && screen.controls.some((c) => c.id === id)) await screen.type(id, "a");
      r.shown = screen.controls.filter((c) => !there.has(c.id)).map((c) => `${c.in} ${c.id}`);
    } catch (e) { r.error = said(e); }
    screen.close();
    out.results.push(r);
  };
  let first = null;
  if (!ids) {
    try {
      first = await fresh();
      const all = first.controls;
      out.off = all.filter((c) => c.off).map((c) => c.id);
      out.ids = all.filter((c) => !c.off).map((c) => c.id);
    } catch (e) { return { ...out, ids: [], off: [], drawn: said(e) }; }
    if (!out.ids.length) first.close();
  }
  for (const id of ids ?? out.ids.slice(0, 1)) {
    let screen;
    try { screen = first ?? await fresh(); } catch (e) { out.results.push({ id, error: said(e) }); continue; }
    first = null;
    await press(screen, id);
  }
  return out;
}

// --- the pool ---------------------------------------------------------------------------------------------------------
async function run(jobs, done) {
  let busy = 0, end;
  const over = new Promise((r) => { end = r; });
  const idle = [];
  const next = () => {
    while (jobs.length && busy < PROCESSES) {
      const j = jobs.shift(), w = idle.pop() ?? { child: fork(fileURLToPath(import.meta.url), ["--worker"], { execArgv: ["--no-warnings", "--experimental-vm-modules"], stdio: ["ignore", "ignore", "pipe", "ipc"] }), opens: 0 };
      busy++;
      let err = "";
      const settle = (answer) => {
        clearTimeout(timer);
        w.child.removeAllListeners("message"); w.child.removeAllListeners("exit"); w.child.stderr.removeAllListeners("data");
        busy--;
        w.opens += answer.opens ?? OPENS;
        if (w.opens < OPENS) idle.push(w); else w.child.kill();
        done(j, answer);
        next();
      };
      const lost = (message) => settle({ results: [], lost: { message } });
      const timer = setTimeout(() => lost(`it didn't end in ${HANG / 1000} s`), HANG);
      w.child.stderr.on("data", (d) => { err += d; });
      w.child.once("message", settle);
      w.child.once("exit", (c) => lost(`its process ended (${c}): ${err.split("\n").find((l) => /Error/.test(l)) ?? err.slice(0, 200)}`));
      w.child.send(j);
    }
    if (!busy && !jobs.length) { for (const w of idle) w.child.kill(); end(); }
  };
  next();
  return over;
}

async function main(argv) {
  const list = argv.includes("--list"), at = argv.indexOf("--mods"), mods = at < 0 ? undefined : resolve(argv[at + 1]);
  const only = argv.filter((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1)), all = modsIn(mods), odd = only.find((m) => !all.includes(m));
  if (odd) { console.error(`check-screens: there's no mod named ${odd}`); return 2; }
  const jobs = [], failures = new Map(), n = { screens: 0, pressed: 0, off: 0 }, pressed = new Set(), later = new Set();
  for (const mod of only.length ? only : all) for (const state of ["demo", "empty"]) for (const props of [undefined, ...otherPlaces(mod)]) jobs.push({ mod, state, props, ids: null, mods });
  const quote = (s) => (/^[\w@%+=:,./~-]+$/.test(s) ? s : `'${s}'`);
  const fail = (j, id, e) => {
    const how = `node scripts/drive.mjs ${j.mod}${id ? ` press ${quote(id)}` : ""}${j.state === "empty" ? " --empty" : ""}${j.props === undefined ? "" : ` --props '${JSON.stringify(j.props)}'`}`;
    // The driver's own words start with the mod and the step: said once here.
    const why = e.message.replace(/^[\w-]+(?: › [\w-]+)?: /, "").replace(id ? /^(press|type) .*?: (?=\S+ (?:on|threw|\w+)|\S+,)/ : /^$/, ""), key = `${j.mod}\n${why.replace(/ on "[^"]*"/, "")}`;
    if (!failures.has(key)) failures.set(key, []);
    failures.get(key).push({ mod: j.mod, state: j.state, id, why, how });
  };
  await run(jobs, (j, a) => {
    if (a.lost) { fail(j, j.ids?.length === 1 ? j.ids[0] : null, a.lost); if (j.ids?.length > 1) for (const id of j.ids) jobs.push({ ...j, ids: [id] }); return; }
    if (!j.ids) {
      n.screens++;
      n.off += a.off.length;
      if (a.drawn) fail(j, null, a.drawn);
      const rest = a.ids.slice(1);
      while (rest.length) jobs.push({ ...j, ids: rest.splice(0, PRESSES) });
      if (list) for (const id of a.off) console.log(`${j.mod} (${j.state}) ${id}: switched off, not pressed`);
    }
    for (const r of a.results) {
      n.pressed++;
      pressed.add(`${j.mod} ${r.id}`);
      for (const x of r.shown ?? []) later.add(x);
      if (r.error) fail(j, r.id, r.error);
      if (list) console.log(`${j.mod} (${j.state}) ${r.id}: ${r.error ? r.error.message : `pressed${r.shown?.length ? `, ${r.shown.length} more controls showed` : ""}`}`);
    }
  });
  // The one that's told: with the demo workspaces rather than without, then by name, so it's the same each run.
  const order = (a, b) => (a.state > b.state) - (a.state < b.state) || (String(a.id) > String(b.id) ? 1 : -1);
  for (const all of [...failures.values()].map((l) => l.sort(order)).sort(([a], [b]) => (a.mod > b.mod) - (a.mod < b.mod) || order(a, b))) {
    const f = all[0], more = all.length - 1;
    console.log(`check: ${f.mod}, ${f.state === "empty" ? "with no workspaces" : "with the demo workspaces"}, ${f.id ? `press ${f.id}` : "as it opens"}: ${f.why}${more ? ` (and ${more} more like it)` : ""} — see it: ${f.how}`);
  }
  if (list) console.log(`${n.screens} screens drawn, ${n.pressed} controls pressed, ${n.off} switched off, ${[...later].filter((x) => !pressed.has(x)).length} more that show only after a press, drawn but not pressed`);
  return failures.size ? 1 : 0;
}

if (process.argv[2] === "--worker") process.on("disconnect", () => process.exit()).on("message", async (j) => { process.send(await job(j).catch((e) => ({ results: [], ids: [], off: [], opens: OPENS, drawn: said(e) }))); });
else process.exitCode = await main(process.argv.slice(2));
