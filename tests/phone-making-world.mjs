// What the tests of a terminal and a new space from a phone stand on: the Mac's part as worker.js puts it together over a made-up home, the engine
// that only plays one (phone-start-world.mjs), and a phone that sends what the page showed. Run by itself it's a Mac's part that ends in the middle:
//   node phone-making-world.mjs child <home> <kind> <point>: "before" the start is written down, or "begun", right after,
// "made": its steps are done and `run` isn't written down yet, "run": it is, and the engine wasn't asked.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { endOf, ANN, MAC, TIMES, StandIn, home, mac, number, sha, until } from "./phone-start-world.mjs";
import { Making } from "../mods/ws-switcher/phone/making.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";

export function part(h, o = {}) {
  const m = mac(h, o), appHome = `${h}/.config/herdr-app`, l = m.line();
  m.start.verify = (_p, _b, sig) => (sig === "good" ? null : "signature");
  m.making = new Making({ reads: m.reads, starts: m.starts, start: m.start, home: h, appHome });
  const page = (args = {}, line = l) => until(async () => { const r = await m.ask(line, "make_starts", args); return r.state !== "reading" && r; });
  return Object.assign(m, {
    l, page,
    // A start of what the page shows: { n, args }. who: "shell" or a row of it. given: a name.
    async wants(kind, { who = "shell", place, given = null, task = "", sig, n = number(), ...more } = {}) {
      const r = await page({ ws: more.ws ?? "acme", ...(place && { place }) }), row = who === "shell" ? r.shell : r.who.find((w) => w.who === who), terminal = kind === "terminal";
      const text = messageOf({ do: kind, ws: "acme", who, sum: row.sum, place: r.place, asks: row.asks, model: row.model ?? "-", effort: row.effort ?? "-", task: task ? sha(task) : "-", pics: "-", from: "-", seen: terminal ? "-" : r.seen, in: terminal ? r.spaces[0]?.space ?? "none" : "-", name: given ? sha(given) : "-", mac: MAC, phone: ANN.id, at: Date.now(), n, ...more });
      return { n, args: { ws: more.ws ?? "acme", text: text.toString("base64"), ...(task && { task }), ...(given && { name: given }), ...(sig && { sig }) } };
    },
    send: (a, line = l) => m.ask(line, "start", a.args),
    async does(kind, o) { const a = await m.wants(kind, o); return { n: a.n, r: await m.send(a) }; },
    did: (n, ws = "acme") => m.ask(m.line(), "start_did", { ws, act: n }),
    list: async (ws = "acme") => (await m.ask(l, "sessions", { ws })).list,
    over: () => until(() => !m.start.runs.size),
  });
}

if (process.argv[2] === "child" && process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , , h, kind, point] = process.argv, m = part(h), begin = m.presses.begin.bind(m.presses), step = m.presses.step.bind(m.presses), end = () => process.kill(process.pid, "SIGKILL");
  const a = await m.wants(kind, { ws: kind === "scratch" ? kind : "acme" });
  if (point === "before") m.presses.begin = end;
  if (point === "begun") m.presses.begin = (...x) => { begin(...x); end(); };
  if (["made", "run"].includes(point)) m.presses.step = (x, name, ...more) => { if (name === "run" && point === "made") end(); step(x, name, ...more); if (name === "run") end(); };
  process.stdout.write(`${JSON.stringify(a)}\n`, () => { m.send(a); });
}

// before(w): changes the home before anything reads it. spaces: the window's, given to workspaces as `assigned` has it. A window that's closed has none.
export const SPACE = { id: "s-acme", name: "Acme", tabs: [{ id: "tab1", name: "", root: {} }] };
export async function world({ spaces = [SPACE], assigned = { "s-acme": "acme" }, before = () => {}, begins = true, ...o } = {}) {
  const h = home(), shared = `${h}/.config/herdr-app/shared.json`;
  console.log("the HOME of this test:", h);
  const w = {
    h, at: (ws = "acme") => `${h}/work/${ws}`,
    window: (c) => fs.writeFileSync(shared, JSON.stringify({ ...JSON.parse(fs.readFileSync(shared, "utf8")), ...c })),
    spaces(list, map) { w.window({ "workspaces.assigned": map }); w.e.spaces = list.map((s) => ({ folder: w.at(), ...s })); w.e.tell("doc", null, { name: "herdr-app" }); },
    off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    // The next Mac's part, after one that ended. Looks as the worker does.
    begin(more = {}) { const m = (w.m = part(h, { times: { ...TIMES, answer: 10000 }, ...o, ...more })), t = setInterval(() => { m.start.look(); m.reads.look(); }, 100); w.ends.push(() => clearInterval(t), () => m.stop()); return m; },
    // One that's killed at that point, or by the test once the engine was asked: what it wanted to start.
    async killed(kind, point = "", how = null) {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "child", h, kind, point], { stdio: ["ignore", "pipe", "inherit"] }), late = setTimeout(() => p.kill("SIGTERM"), 20000);
      let out = "";
      p.stdout.on("data", (b) => { out += b; });
      if (how) { w.e.answers = how; w.e.once("run", () => p.kill("SIGKILL")); }
      const signal = await new Promise((r) => p.on("close", (c, s) => r(endOf(c, s)))); // "exit" may come before its line is read
      clearTimeout(late);
      w.e.answers = "ok";
      if (signal !== "SIGKILL") throw new Error(`it ended by itself: ${signal}`);
      return JSON.parse(out.split("\n").find((x) => x.startsWith("{")));
    },
    ends: [],
    async stop() { for (const f of w.ends.reverse()) await f(); await w.e.close(); fs.rmSync(h, { recursive: true, force: true }); },
  };
  await before(w);
  w.e = await new StandIn(`${h}/e.sock`).open();
  // As the engine does it: without a command it's the person's shell, and that's what stands in front.
  w.e.plays = (t, params) => { if (!params.argv) { Object.assign(t, { argv: ["/bin/zsh", "-l"], foreground: { pid: t.pid, name: "zsh", cwd: t.cwd } }); w.e.tell("foreground", t.address, t.foreground); } };
  w.spaces(spaces, assigned);
  if (begins) { w.begin(); await until(() => w.m.reads.engine.state === "running"); }
  return w;
}
