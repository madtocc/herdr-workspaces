// What phone-numbers.test.mjs stands on: a made-up home in /tmp, made-up conversations of each agent, and numread.js run by hand.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const READER = fileURLToPath(new URL("../mods/ws-switcher/phone/numread.js", import.meta.url));
export const ID = { claude: "0b6f3c1e-1111-4a11-8a11-000000000001", other: "0b6f3c1e-1111-4a11-8a11-00000000000f", codex: "0b6f3c1e-2222-4a22-8a22-000000000002", pi: "0b6f3c1e-3333-4a33-8a33-000000000003", agy: "0b6f3c1e-4444-4a44-8a44-000000000004" };
export const T0 = 1766900000000, iso = (s) => new Date(T0 + s * 1000).toISOString();
const homes = [];
process.on("exit", () => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
export function home() {
  const h = fs.realpathSync(fs.mkdtempSync("/tmp/pt-num."));
  homes.push(h);
  console.log("the HOME of this test:", h);
  fs.mkdirSync(`${h}/.herdr/phone`, { recursive: true });
  return h;
}
export const text = (...lines) => lines.map((l) => `${JSON.stringify(l)}\n`).join("");
export function put(file, what) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof what === "string" ? what : JSON.stringify(what)); return file; }

// Claude Code's lines, as it writes them: what was asked, a reply, a compaction, what it cost.
export const claude = {
  ask: (s, cwd = "/work/acme", id = ID.claude) => ({ parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content: "go on" }, uuid: `u${s}`, timestamp: iso(s), cwd, sessionId: id }),
  reply: (s, used, { model = "claude-opus-5-6", out = 100, side = false, cwd = "/work/acme", id = ID.claude } = {}) => ({ parentUuid: "x", isSidechain: side, message: { model, id: `msg_${String(s).padStart(16, "0")}`, type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: used - 2, output_tokens: out } }, type: "assistant", uuid: `a${s}`, timestamp: iso(s), cwd, sessionId: id }),
  compacted: (s, post = 12000) => ({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: 90000, ...(post && { postTokens: post }) }, timestamp: iso(s) }),
  cost: (usd) => ({ type: "cost-state", totalCostUSD: usd }),
};
export const codex = {
  turn: (s, model = "gpt-6.2-sol", effort = "medium") => ({ timestamp: iso(s), type: "turn_context", payload: { cwd: "/work/acme", model, effort } }),
  count: (s, used, total, size = 272000) => ({ timestamp: iso(s), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: used - 200, cached_input_tokens: 0, output_tokens: 200, total_tokens: used }, model_context_window: size } } }),
  compacted: (s) => ({ timestamp: iso(s), type: "compacted", payload: { message: "" } }),
};
export const agy = {
  ask: (s) => ({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: iso(s), content: "<USER_REQUEST>words nobody may keep</USER_REQUEST>" }),
  reply: (s, used, model = "gemini-4-neon-high") => ({ type: "PLANNER_RESPONSE", source: "MODEL", created_at: iso(s), model, input_tokens: used, cache_read_tokens: 0, output_tokens: 1000, content: "ok" }),
  checkpoint: (s) => ({ type: "CHECKPOINT", source: "SYSTEM", created_at: iso(s) }),
};
// The status files, as herdr-ws-statusline and Pi's extension write them. s: seconds after T0.
export const status = {
  claude: (s, { id = ID.claude, model = "claude-opus-5-6", used = 92000, size = 200000, cost = 1.27, effort = "high" } = {}) => ({ at: T0 / 1000 + s, status: { session_id: id, model: { id: model, display_name: "Opus 5.6" }, effort: { level: effort }, context_window: { context_window_size: size, current_usage: used ? { input_tokens: 2, cache_read_input_tokens: used - 2 } : null }, cost: { total_cost_usd: cost } } }),
  pi: (s, { id = ID.pi, pid = 7, tokens = 18000, window = 1000000, cost = 0.0412, file = null } = {}) => ({ agent: "pi", pid, at: T0 / 1000 + s, status: { session_id: id, session_file: file, model: { id: "claude-sonnet-5-6", name: "Sonnet 5.6" }, thinking: "low", context: { tokens, window }, cost } }),
};

// One run of the reader: { key: its line }. more: what goes to its stdin as it is.
export function reads(h, list, { reader = READER, cache = `${h}/.herdr/phone/numbers.json` } = {}) {
  const r = spawnSync(process.execPath, [reader, cache], { cwd: h, env: { HOME: h, PATH: "/usr/bin:/bin" }, input: JSON.stringify(list), encoding: "utf8", timeout: 20000 });
  return { code: r.status, err: r.stderr, out: r.stdout, by: Object.fromEntries(r.stdout.split("\n").filter(Boolean).map((l) => { const { key, ...o } = JSON.parse(l); return [key, o]; })) };
}
// The same until its files are through.
export function through(h, list) { for (let i = 0; i < 40; i++) { const r = reads(h, list); if (!Object.values(r.by).some((o) => o.more)) return r.by; } throw new Error("never through"); }
