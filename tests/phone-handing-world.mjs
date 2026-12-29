// What the tests of handing on from a phone stand on (phone/handing.js): the home, the engine and the phones of phone-start-world.mjs, and in
// it agents that say which conversation they hold, each in its own way (phone/holds.js), and conversations as History has them.
import fs from "node:fs";
import path from "node:path";
import { ANN, MAC, TIMES, StandIn, home, mac, number, sha, until } from "./phone-start-world.mjs";
import { GoesOn } from "../mods/ws-switcher/phone/goeson.js";
import { Handing } from "../mods/ws-switcher/phone/handing.js";
import { messageOf } from "../mods/ws-switcher/startsigned.js";

export const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text)); };
export const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const idOf = (conv) => conv.split(":")[1];

export async function world(o = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), shared = `${h}/.config/herdr-app/shared.json`, args = new Map(), open = new Map();
  console.log("HOME of this test:", h);
  const run = (key, name, program = key) => ({ key, name, installed: true, run: ["herdr-ws-agent", program] });
  const said = JSON.parse(fs.readFileSync(shared, "utf8"));
  said["new-menu.agents"][""] = [run("claude", "Claude Code"), run("codex", "Codex"), run("antigravity", "Antigravity", "agy"), run("pi", "Pi"), { key: "grok", name: "Grok", installed: true, run: ["grok"] }];
  put(shared, said);
  const m = mac(h, { ...o, times: { ...TIMES, answer: 30000, ...o.times } }), l = m.line(), log = (...a) => m.logs.push(a.join(" "));
  m.start.verify = (_p, _b, sig) => (sig === "good" ? null : "signature");
  const ps = (words) => words.at(-1).split(",").map((p) => `${p} ${args.get(Number(p)) ?? "agent"}`).join("\n");
  // No program of this Mac is asked for: the numbers of the stand-in's are made up.
  m.reads.holds.ask = async (file, words) => {
    if (file.endsWith("lsof")) return words.at(-1).split(",").filter((p) => open.has(Number(p))).map((p) => `p${p}\nf9\naw\nn${open.get(Number(p))}\n`).join("");
    return words.includes("lstart=,args=") ? `Thu Jan  1 00:00:00 2026 ${args.get(Number(words.at(-1))) ?? "agy"}` : "1 0\n";
  };
  const goes = new GoesOn({ reads: m.reads, starts: m.starts, start: m.start, home: h, log, ask: async (file, words) => (file === "/bin/ps" ? { code: 0, out: ps(words) } : { code: 1, out: "" }) });
  const handing = new Handing({ reads: m.reads, starts: m.starts, start: m.start, home: h, appHome: `${h}/.config/herdr-app`, log });
  await m.ask(l, "sessions");
  await until(() => m.reads.histread.whole && !m.reads.histread.child, 20000);
  const fileOf = (conv, n = idOf(conv)) => ({ claude: `${h}/.claude/projects/x/${n}.jsonl`, codex: `${h}/.codex/sessions/2026/01/01/rollout-2026-01-01T00-00-00-${n}.jsonl`, agy: `${h}/.gemini/antigravity-cli/brain/${n}/.system_generated/logs/transcript.jsonl`, pi: `${h}/.pi/agent/sessions/x/1_${n}.jsonl` })[conv.split(":")[0]];
  const w = {
    h, e, m, l, goes, handing, args, fileOf, acme: `${h}/work/acme`, preset: `${h}/.herdr/workspaces/acme/agents/reviewer.md`,
    share(more) { put(shared, { ...JSON.parse(fs.readFileSync(shared, "utf8")), ...more }); },
    // Spaces of the window: { id: [workspace, folder] }.
    async spaces(all) {
      e.spaces = Object.entries(all).map(([id, [, folder]]) => ({ id, name: id, folder, tabs: [] }));
      w.share({ "workspaces.assigned": Object.fromEntries(Object.entries(all).map(([id, [ws]]) => [id, ws])) });
      e.tell("doc", null, { name: "herdr-app" });
      await until(() => m.reads.engine.spaces?.length === e.spaces.length);
    },
    off(...ids) { put(`${h}/off.json`, ids); },
    // A conversation as History has it.
    conv(conv, more = {}) {
      const agent = conv.split(":")[0], folder = more.folder ?? w.acme, file = more.file ?? fileOf(conv);
      if (!fs.existsSync(file)) put(file, "{}\n");
      m.reads.ties.rows([{ conv, agent, id: idOf(conv), seen: [], folders: [folder], folder, folderGone: false, title: "Kitchen", first: "Do the kitchen", last: "", said: null, model: "", branch: "", began: 1000, at: 2000, parent: null, helper: null, sub: null, totals: null, why: null, family: null, turns: [], ...more, file }], [], true);
      return conv;
    },
    wipe(conv) { fs.rmSync(fileOf(conv), { force: true }); m.reads.ties.rows([], [conv], true); },
    // An agent's session that holds a conversation, or none. Answers its terminal once a phone's list has it.
    async session(conv, { cwd = w.acme, labels = {}, parent = null, agent = conv?.split(":")[0] ?? "claude", title = "", drawer = path.relative(`${h}/work`, cwd).split("/")[0], ...more } = {}) {
      const t = e.add({ cwd, argv: [agent], labels: { ...(parent ? {} : { "ws.drawer": drawer }), ...labels }, parent, ...more });
      t.title = title;
      t.foreground = { ...t.foreground, name: agent };
      if (conv) w.holds(t, conv);
      e.tell("foreground", t.address, t.foreground);
      e.says(t, "idle");
      t.status.app = { agy: "antigravity", claude: "claude-code" }[agent] ?? agent;
      e.tell("status", t.address, { status: t.status, status_ms: t.status_ms });
      await w.listed(t);
      return t;
    },
    listed: (t) => until(async () => { const r = await m.ask(l, "sessions"); return r.list?.some((x) => x.id === t.address) || [...m.reads.sessions.by.values()].flat().some((x) => x.id === t.address && x.kind === "agent"); }),
    holds(t, conv) {
      const agent = conv.split(":")[0], n = idOf(conv), front = t.foreground.pid;
      if (agent === "claude") put(`${h}/.claude/sessions/${front}.json`, { pid: front, sessionId: n, startedAt: t.created_ms + 10, cwd: t.cwd });
      if (agent === "codex") open.set(front, fileOf(conv));
      if (agent === "agy") put(`${h}/.herdr/resume/e/${t.address}.session`, `${n}\n${fileOf(conv)}\n`);
      if (agent === "pi") put(`${h}/.herdr/agents/e/${t.address}.json`, { agent: "pi", pid: front, status: { session_id: n, session_file: fileOf(conv) } });
    },
    // Its agent ends: the shell is in front again. gone: its terminal goes too.
    async ends(t, { gone = false } = {}) {
      if (gone) { e.kills(t); e.terminals.delete(t.address); e.tell("removed", t.address); return until(() => !m.reads.engine.terminals.get(t.address)?.live); }
      e.ends(t, 0);
      return until(() => !m.reads.engine.terminals.get(t.address)?.coder);
    },
    asks: (a, line = l) => m.ask(line, "hand_starts", a),
    // As the page asks: until it isn't `reading` any more.
    page: (a, line = l) => until(async () => { const r = await w.asks(a, line); return r.state !== "reading" && r; }, 20000),
    of: (t, conv = null) => ({ session: t.address, made: t.created_ms, ...(conv && { conv }) }),
    // The signed text of a start from what the page says: what is "hand" or "fork".
    text(what, page, { who = page.hand?.pick, task = "", phone = ANN, n = number(), ...more } = {}) {
      const row = what === "fork" ? page.fork : page.hand.who.find((r) => r.who === who);
      const parts = { do: what, ws: "acme", who: row.who, sum: row.sum, place: (row.place ?? page.place).place, asks: row.asks, model: row.model ?? "-", effort: row.effort ?? "-", task: task.trim() ? sha(task) : "-", pics: "-", from: page.from, seen: page[what].seen, in: "-", name: "-", mac: MAC, phone: phone.id, at: Date.now(), n, ...more };
      return { n, args: { text: messageOf(parts).toString("base64"), ...(parts.task !== "-" && { task }), ...(row.sign && { sig: "good" }) } };
    },
    async send(t, more = {}) { return { n: t.n, ...await m.ask(l, "start", { ...t.args, ...more }) }; },
    hand: async (a, more) => w.send(w.text("hand", a.state ? a : await w.page(a), more)),
    fork: async (a, more) => w.send(w.text("fork", a.state ? a : await w.page(a), more)),
    // The first message of a start, as the launcher reads it.
    message: (n) => fs.readFileSync(`${m.dir}/tasks/${ANN.id}-${n}`, "utf8"),
    over: () => until(() => !m.start.runs.size),
    async stop() { await m.stop(); await e.close(); fs.rmSync(h, { recursive: true, force: true }); },
  };
  return w;
}
