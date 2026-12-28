// What the tests of a spec's slices from a phone stand on (phone-card-build, phone-slice-back): the world of a card's start, with a spec of
// its own, two repos, the real herdr-ws-spec, and what the board's dialog makes of the same files, by the board's own copies of its rules.
import fs from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { world, put, partsFor, textOf } from "./phone-card-start-world.mjs";
import { until } from "./phone-start-world.mjs";
import { cardFromText, planOf, boardOf, markGoneBranches, agentOf } from "../mods/ws-board/boardplan.js";
import { buildMessage, checksStart, checkedPlan, colLabel, styleOf } from "../mods/ws-board/buildfacts.js";
import { readSpecShow } from "../mods/ws-board/shapefacts.js";

export const REAL = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
export const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "maintenance.auto=false", "-c", "gc.auto=0", "-c", "commit.gpgsign=false", ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const table = (rows) => rows.map((r) => `| ${r.join(" | ")} |`).join("\n");

// slices: [[id, repo, after]]; rows: { S1: { status, repo, branch, terminal, started, pr } } or a list of them with `slice`.
export async function built({ slices, rows, style = null, failures = 0, ...o } = {}) {
  const w = await world(o), dir = `${w.h}/.herdr/workspaces/acme`, web = `${w.root}/web`;
  put(`${web}/a.txt`, "a\n"); git(web, "init", "-q", "-b", "main"); git(web, "add", "a.txt"); git(web, "commit", "-q", "-m", "a");
  Object.assign(w, {
    web, card9: `${dir}/tasks/ACM-9.md`, specFile: `${dir}/specs/gifts/spec.md`,
    settings: (x = {}) => put(`${w.h}/.herdr/settings.jsonc`, { experimental: { specs: true }, build: { preset: "reviewer" }, ...x }),
    def: (x = {}) => put(`${dir}/workspace.jsonc`, { name: "Acme", root: w.root, folders: ["app", "web"], board: { agent: "reviewer" }, decisions: { in: "acme", ...(w.style && { buildStyle: w.style }) }, ...x }),
    spec: (list, { status = "accepted", more = "" } = {}) => put(w.specFile, `---\ntitle: "Gifts"\nstatus: ${status}\nproposed_by: agent\naccepted_by: ann\naccepted_at: 2026-12-01\n${more}decisions: []\ndocuments: []\n---\n\n# Gifts\n\n## Acceptance criteria\n\n${list.map((_, i) => `${i + 1}. Works ${i + 1} (P0)`).join("\n")}\n\n## Failure cases to check\n\n${failures ? Array.from({ length: failures }, (_, i) => `${i + 1}. Fails ${i + 1}`).join("\n") : "None."}\n\n## Slices\n\n| Slice | What it delivers | Repo | Depends on | Criteria |\n|---|---|---|---|---|\n${table(list.map(([id, repo = "app", after = ""], i) => [id, `Part ${id}`, repo, after, i + 1]))}\n`),
    rows: (its, extra = "") => {
      const all = Array.isArray(its) ? its : slices.map(([slice, repo = "app"]) => ({ slice, repo, ...its?.[slice] }));
      put(w.card9, `---\nid: ACM-9\ntitle: Gifts\nstatus: todo\nspec: acme/gifts\n${extra}---\nGifts for others.\n\n## Slices\n\n| Slice | Title | Status | Repo | Branch | PR | Terminal | Started |\n|---|---|---|---|---|---|---|---|\n${table(all.map((r) => [r.slice, r.title ?? `Part ${r.slice}`, r.status ?? "backlog", r.repo ?? "", r.branch ?? "", r.pr ?? "", r.terminal ?? "", r.started ?? (r.terminal ? today() : "")]))}\n`);
    },
    text9: () => fs.readFileSync(w.card9, "utf8"),
    row: (s) => cardFromText(w.text9(), "ACM-9.md", w.card9).rows.find((r) => r.slice === s),
    field9: (k) => cardFromText(w.text9(), "ACM-9.md", w.card9)[k],
    who9: () => { try { return execFileSync("/bin/sh", [w.m.goesOn.once, "card", "who", "acme", "ACM-9"], { env: { HOME: w.h, PATH: "/usr/bin:/bin" } }).toString().trim(); } catch { return null; } },
    // An agent, or a shell, in a tab of the workspace. Its number is the engine's.
    agent: (argv = ["claude"], more = {}) => { const t = w.e.add({ cwd: w.root, argv, labels: { "herdr.space": "s-acme", "herdr.tab": "tab1" }, ...more }); w.e.says(t, "working"); return t; },
    build: (args = {}) => w.page({ card: "ACM-9", ...args }),
    asks9: (r, more = {}) => { const p = { ...partsFor(r), do: "build", way: "folder -", script: "-", slices: r.build.join(), ...more }; p.way = `folder ${r.ways[0].branch ?? "-"}`; return { n: p.n, text: textOf({ ...p, ...more }) }; },
    herdrSpec: (...args) => { try { return JSON.parse(execFileSync(process.execPath, [REAL, "--workspace", "acme", ...args, "--json"], { cwd: w.h, env: { HOME: w.h, PATH: "/usr/bin:/bin" }, stdio: ["ignore", "pipe", "pipe"] })); } catch (e) { return JSON.parse(String(e.stdout) || "null"); } },
  });
  put(`${dir}/decisions/.specs.json`, { "acme/gifts": { status: "accepted", accepted_ts: "2026-12-01T10:00:00.000Z", origin: "herdr" } }); // the person's Accept
  w.style = style; w.settings(); w.def(); w.spec(slices); w.rows(rows);
  const { begin } = w;
  w.begin = async (more) => { await begin(more); w.m.reads.papers.bin = REAL; return w; };
  return w;
}

// The plan and the message of the window's dialog (ws-board main.js bdRead, bdWrite) for the same files and terminals. on: the ticked slices, null for all.
export async function dialog(w, state = null) {
  const def = { id: "acme", name: "Acme", dir: `${w.h}/.herdr/workspaces/acme`, root: w.root, folders: [w.app, w.web], children: ["app", "web"], real: {}, board: { agent: "reviewer" } }, dir = `${def.dir}/tasks`;
  const tasks = fs.readdirSync(dir).filter((n) => n.endsWith(".md")).map((n) => cardFromText(fs.readFileSync(`${dir}/${n}`, "utf8"), n, `${dir}/${n}`)), parent = tasks.find((t) => t.id === "ACM-9");
  const names = { claude: "Claude Code", codex: "Codex" }, prog = (t) => String(t.foreground?.name ?? t.argv?.[0] ?? "").split("/").pop();
  const tm = [...w.e.terminals.values()].map((t) => ({ address: t.address, state: t.state, created_ms: t.created_ms, program: { name: names[prog(t)] ?? prog(t), shell: ["zsh", "bash", "sh"].includes(prog(t)) } }));
  const ag = tm.filter((t) => t.state === "live" && !t.program.shell).map((t) => ({ ...t, tab: "tab1", tab_name: "", status: "working" }));
  const st = w.herdrSpec("status"), said = w.herdrSpec("spec", "show", "acme/gifts"), info = readSpecShow({ code: 0, stdout: JSON.stringify(said) }), b = boardOf(def);
  const exec = (cmd, args) => new Promise((r) => execFile(cmd, args, (e) => r({ code: e ? e.code : 0 })));
  const plan = await markGoneBranches(def, planOf(def, parent, tasks, info, ag, tm, {}, w.h), exec), checks = state ? state(plan) : checksStart(plan), shown = checkedPlan(plan, checks);
  return { plan, shown, checks, agent: agentOf(parent, ag, tm), text: buildMessage(shown, { finish: colLabel(b.finish), workspace: def.name, home: w.h, specsOn: info.state === "found", worktrees: `${w.h}/.herdr/worktrees`, style: styleOf(st.buildStyle) }) };
}
export { until, put };
