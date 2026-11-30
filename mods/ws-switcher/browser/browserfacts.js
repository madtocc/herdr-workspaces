// herdr-ws-browser's rules, with no imports so `node` can test them directly: exit codes, the
// names a session and a profile may have, which URLs open, which Lightpanda build a machine
// takes, the session a terminal uses when none is named, and what never goes into a file.

// Exit codes: 0 done, 1 failed, 2 usage, 3 no such session, ref or element, 4 the engine isn't
// installed, 5 refused (a URL scheme, a platform, a name, another workspace's session),
// 6 timed out.
export const EXIT = { ok: 0, failed: 1, usage: 2, not_found: 3, engine_missing: 4, refused: 5, timeout: 6 };

export class BrowserError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
  get code() {
    return EXIT[this.kind] ?? 1;
  }
}

export const fail = (kind, message) => new BrowserError(kind, message);

export const ENGINE_MISSING = "Lightpanda isn't installed yet: run herdr-ws-browser engine install";

// A session's or a profile's name: lowercase letters, digits, _ and -, starting with a letter or
// digit, at most 48 long. No dots or slashes, so a name can never leave its folder.
const NAME = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export function nameProblem(name, what = "session") {
  if (typeof name !== "string" || name === "") return `a ${what} needs a name`;
  if (NAME.test(name)) return null;
  return `"${String(name).slice(0, 60)}" can't be a ${what} name: use lowercase letters, digits, _ and - (at most 48, starting with a letter or digit)`;
}

export function checkName(name, what = "session") {
  const p = nameProblem(name, what);
  if (p) throw fail(what === "session" || what === "profile" ? "refused" : "usage", p);
  return name;
}

// A workspace id as a folder name in ~/.herdr/workspaces: no slashes, no leading dot.
export function workspaceProblem(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id) || id.includes("..")) return `"${String(id).slice(0, 60)}" isn't a workspace id`;
  return null;
}

// The profile a session keeps: "ephemeral" (nothing loaded, nothing kept), else a name kept under
// the workspace. "workspace" is the workspace's own profile.
export function parseProfile(value) {
  if (value === undefined || value === null || value === "" || value === "ephemeral") return { kind: "ephemeral", name: null };
  checkName(value, "profile");
  return { kind: "workspace", name: value };
}

// A URL `open` takes: http and https only. A bare host gets a hint instead of a guess.
export function checkUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) throw fail("usage", "open needs a URL (herdr-ws-browser open https://example.com)");
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(text);
  // "localhost:3000" and "example.com:8080/x" look like a scheme to URL; a port after the colon
  // says they're a host.
  if (!scheme || /^\d+([/?#]|$)/.test(text.slice(scheme[0].length))) {
    const guess = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(text) ? `http://${text}` : `https://${text}`;
    throw fail("usage", `"${text.slice(0, 80)}" has no scheme: say which, e.g. herdr-ws-browser open ${guess}`);
  }
  const s = scheme[1].toLowerCase();
  if (s !== "http" && s !== "https") throw fail("refused", `${s}: URLs don't open here: only http:// and https://`);
  let u;
  try {
    u = new URL(text);
  } catch {
    throw fail("usage", `"${text.slice(0, 80)}" isn't a URL`);
  }
  if (!u.hostname) throw fail("usage", `"${text.slice(0, 80)}" has no host`);
  return u.href;
}

// A URL as it may be written to a file or shown: no user:password@.
export function safeUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.username || u.password) {
      u.username = "";
      u.password = "";
    }
    return u.href;
  } catch {
    return String(raw || "");
  }
}

// -H 'Name: Value' into [name, value].
export function parseHeader(text) {
  const i = String(text).indexOf(":");
  if (i <= 0) throw fail("usage", `-H takes 'Name: Value', not "${String(text).slice(0, 40)}"`);
  const name = text.slice(0, i).trim();
  if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) throw fail("usage", `"${name.slice(0, 40)}" isn't a header name`);
  return [name, text.slice(i + 1).trim()];
}

// What a session's file says about the headers it was given: their names only, never a value
// (an Authorization or Cookie header is a credential).
export function headerNames(headers) {
  return Object.keys(headers || {}).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

const SECRET_KEYS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token)$/i;

// A copy of an object safe to write to a session's file: header maps lose their values, keys that
// carry credentials go, URLs lose user:password@.
export function sanitizeMeta(meta) {
  const out = {};
  for (const [k, v] of Object.entries(meta || {})) {
    if (SECRET_KEYS.test(k)) continue;
    if (k === "headers") out.headers = Array.isArray(v) ? v.map(String) : headerNames(v);
    else if (k === "url" && typeof v === "string") out.url = safeUrl(v);
    else out[k] = v;
  }
  return out;
}

// The Lightpanda build for a platform and arch (Node's names), or why there's none.
export function lightpandaAsset(platform, arch) {
  if (platform === "win32") return { asset: null, why: "Lightpanda has no Windows build: run herdr-ws-browser inside WSL2 (a Linux shell on Windows), where engine install works" };
  const os = platform === "darwin" ? "macos" : platform === "linux" ? "linux" : null;
  const cpu = arch === "arm64" ? "aarch64" : arch === "x64" ? "x86_64" : null;
  if (!os || !cpu) return { asset: null, why: `Lightpanda has no build for ${platform}/${arch} (there are macOS and Linux builds for arm64 and x64)` };
  return { asset: `lightpanda-${cpu}-${os}`, why: null };
}

// The session a command uses when none is named: the Herdr terminal's own (its id, made a name),
// else "default". So an agent can run open, snapshot, click and close without -s.
export function defaultSession(env = {}) {
  const t = String(env.HC_TERMINAL_ID || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+/, "").slice(0, 48);
  return t && NAME.test(t) ? t : "default";
}

// How long a session lives without a command (HERDR_BROWSER_IDLE_MS, default 15 minutes; at
// least 5 seconds, so a typo can't make one die before its first command).
export function idleMs(env = {}) {
  const n = Number(env.HERDR_BROWSER_IDLE_MS);
  return Number.isFinite(n) && n > 0 ? Math.max(5000, Math.floor(n)) : 15 * 60 * 1000;
}

// --timeout SEC into ms, within 1 s and 10 minutes.
export function timeoutMs(value, fallbackSec) {
  if (value === undefined || value === null) return fallbackSec * 1000;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw fail("usage", `--timeout takes seconds, not "${value}"`);
  return Math.min(600, Math.max(1, n)) * 1000;
}

// A key name for `press`: Enter, Tab, Escape, Backspace, Delete, Space, the arrows, Home, End,
// PageUp, PageDown, F1–F12 or one character, with Shift+, Control+, Alt+, Meta+ before it.
const KEYS = {
  enter: ["Enter", "Enter", 13, "\r"],
  tab: ["Tab", "Tab", 9, ""],
  escape: ["Escape", "Escape", 27, ""],
  esc: ["Escape", "Escape", 27, ""],
  backspace: ["Backspace", "Backspace", 8, ""],
  delete: ["Delete", "Delete", 46, ""],
  space: [" ", "Space", 32, " "],
  arrowup: ["ArrowUp", "ArrowUp", 38, ""],
  arrowdown: ["ArrowDown", "ArrowDown", 40, ""],
  arrowleft: ["ArrowLeft", "ArrowLeft", 37, ""],
  arrowright: ["ArrowRight", "ArrowRight", 39, ""],
  up: ["ArrowUp", "ArrowUp", 38, ""],
  down: ["ArrowDown", "ArrowDown", 40, ""],
  left: ["ArrowLeft", "ArrowLeft", 37, ""],
  right: ["ArrowRight", "ArrowRight", 39, ""],
  home: ["Home", "Home", 36, ""],
  end: ["End", "End", 35, ""],
  pageup: ["PageUp", "PageUp", 33, ""],
  pagedown: ["PageDown", "PageDown", 34, ""],
};
const MODS = { alt: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };

export function parseKey(text) {
  const parts = String(text || "").split("+");
  // "+" itself, or "Control++".
  if (parts.length > 1 && parts[parts.length - 1] === "") {
    parts.pop();
    parts[parts.length - 1] = "+";
  }
  const last = parts.pop();
  let modifiers = 0;
  for (const m of parts) {
    const bit = MODS[m.toLowerCase()];
    if (!bit) throw fail("usage", `"${m}" isn't a modifier (Shift, Control, Alt, Meta)`);
    modifiers |= bit;
  }
  if (!last) throw fail("usage", "press needs a key (Enter, Tab, Escape, a letter…)");
  const named = KEYS[last.toLowerCase()];
  if (named) {
    const [key, code, keyCode, txt] = named;
    return { key, code, keyCode, text: modifiers & 7 ? "" : txt, modifiers };
  }
  const fn = /^f([1-9]|1[0-2])$/i.exec(last);
  if (fn) return { key: `F${fn[1]}`, code: `F${fn[1]}`, keyCode: 111 + Number(fn[1]), text: "", modifiers };
  if ([...last].length === 1) {
    const upper = last.toUpperCase();
    const code = /[a-z]/i.test(last) ? `Key${upper}` : /[0-9]/.test(last) ? `Digit${last}` : "";
    const key = modifiers & 8 && /[a-z]/.test(last) ? upper : last;
    return { key, code, keyCode: upper.charCodeAt(0), text: modifiers & 7 ? "" : key, modifiers };
  }
  throw fail("usage", `"${last}" isn't a key herdr-ws-browser knows (Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp…, Home, End, PageUp, PageDown, F1–F12 or one character)`);
}

// A target for click, fill and type: "@e3" (a ref from the last snapshot) or a CSS selector.
export function parseTarget(text) {
  const t = String(text || "").trim();
  if (!t) throw fail("usage", "say what to act on: a ref from snapshot (@e3) or a CSS selector");
  const ref = /^@?e(\d{1,6})$/.exec(t);
  if (ref && (t.startsWith("@") || /^e\d+$/.test(t))) return { ref: Number(ref[1]) };
  if (t.startsWith("@")) throw fail("usage", `"${t.slice(0, 40)}" isn't a ref: refs look like @e3 (from herdr-ws-browser snapshot)`);
  return { selector: t };
}

export const AGENTS = ["claude", "codex", "agy", "antigravity", "pi", "gemini", "grok", "opencode", "cursor-agent", "aider", "goose", "amp"];
const INTERPRETERS = ["node", "bun", "deno", "python", "python3", "ruby"];

// The agent a process's command line (ps -o args=) is, or null: its program's name ("claude",
// "/opt/homebrew/bin/codex", "-pi"), or, when an interpreter runs it, its script's
// ("node /usr/local/bin/pi", "node --no-warnings …/codex/bin/codex.js").
export function agentFromArgs(args) {
  const words = String(args || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const base = (w) => w.replace(/\/+$/, "").split("/").pop().replace(/^-/, "").replace(/\.(c|m)?js$/, "");
  const agent = (n) => (AGENTS.includes(n) ? (n === "antigravity" ? "agy" : n) : null);
  const first = base(words[0]);
  if (agent(first)) return agent(first);
  if (!INTERPRETERS.includes(first.replace(/[\d.]+$/, "") || first)) return null;
  const script = words.slice(1).find((w) => !w.startsWith("-"));
  return script ? agent(base(script)) : null;
}

// Whether a session's file is left over: its daemon is gone (runs(pid) says false: dead, or a
// live pid running something else), or it never got past starting within a minute. runs() null
// (ps couldn't say) keeps the file: never delete a live session's files on a guess.
export function isStale(meta, { runs, now = Date.now() } = {}) {
  if (!meta || typeof meta !== "object") return true;
  if (!(meta.pid > 0)) return now - (meta.createdAt || 0) > 60000;
  return runs(meta.pid) === false;
}

// The needle that tells a session's daemon in ps: its plain --session argument.
export const daemonNeedle = (id) => `daemon.js --session ${id} `;

// "3m", "2h": how long ago, rounded down (the package's one rule).
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// A profile file's cookies made ready for Network.setCookies: the fields CDP takes, an expired one
// dropped, a session cookie kept (it lived in the profile, so it's the person's to keep).
export function cookiesToRestore(cookies, nowSec = Date.now() / 1000) {
  const out = [];
  for (const c of Array.isArray(cookies) ? cookies : []) {
    if (!c || typeof c.name !== "string" || typeof c.domain !== "string") continue;
    if (typeof c.expires === "number" && c.expires > 0 && c.expires < nowSec) continue;
    const o = { name: c.name, value: String(c.value ?? ""), domain: c.domain, path: c.path || "/" };
    if (typeof c.expires === "number" && c.expires > 0) o.expires = c.expires;
    if (c.httpOnly) o.httpOnly = true;
    if (c.secure) o.secure = true;
    if (c.sameSite) o.sameSite = c.sameSite;
    out.push(o);
  }
  return out;
}

// A cookie as `cookies` shows it: its value only with --values.
export function cookieLine(c, { values = false } = {}) {
  const flags = [c.httpOnly ? "httpOnly" : "", c.secure ? "secure" : "", c.session || !(c.expires > 0) ? "session" : `expires ${new Date(c.expires * 1000).toISOString().slice(0, 10)}`].filter(Boolean).join(", ");
  const v = values ? `=${c.value}` : ` (${String(c.value ?? "").length} chars)`;
  return `${c.name}${v}  ${c.domain}${c.path || "/"}  ${flags}`;
}

// Cuts text to max characters at a line end when one is near, with a note saying what's left.
export function cut(text, max, hint = "") {
  if (!(max > 0) || text.length <= max) return { text, truncated: false };
  let end = text.lastIndexOf("\n", max);
  if (end < max * 0.6) end = max;
  const left = text.length - end;
  return { text: text.slice(0, end).replace(/\s+$/, "") + `\n[truncated: ${left} more characters${hint ? `; ${hint}` : ""}]\n`, truncated: true };
}
