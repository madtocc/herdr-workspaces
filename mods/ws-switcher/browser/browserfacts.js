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
  // A cookie standing in for a linked secret shows the secret's name, never its value or length.
  const v = c.secret ? `=[secret:${c.secret}]` : values ? `=${c.value}` : ` (${String(c.value ?? "").length} chars)`;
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

// ---- secrets from Secrets in -H ------------------------------------------------------------
//
// `{{secret:NAME}}` in an -H value travels to the session's daemon as text; the daemon fills it
// for the URL's origin and redacts every answer for it (herdr/ADR-0002). These are the parts
// with no imports; secrets.js applies Secrets' own rules.

// The line a Protected secret is refused with.
export const protectedRefusal = (name) => `${name} is Protected: only Standard secrets work in the browser`;

// A Secrets error's kind as herdr-ws-browser's (its exit codes differ: Secrets' 4 is "expired",
// the browser's 4 is "Lightpanda isn't installed"), so an expired secret is refused (5).
export function vaultKind(kind) {
  if (kind === "not_found") return "not_found";
  if (kind === "usage" || kind === "bad_request") return "usage";
  if (kind === "expired" || kind === "refused" || kind === "denied") return "refused";
  return "failed";
}

// Whether a paused request gets the session's -H headers: it goes to their origin, and it's
// either the page itself loading there with GET (a Document in the page's own frame) or a request
// made by a page of that origin. So a site the page redirected to, or another site's page (its
// fetches, a form it posts), can't send requests to the origin carrying them, as a browser's
// SameSite=Lax cookie isn't sent. pageUrl must be what the engine says the page is
// (Page.frameNavigated), never a value the page computed.
const pageLoad = ({ resourceType, frameId, mainFrame, method }) =>
  resourceType === "Document" && (!frameId || !mainFrame || frameId === mainFrame) && /^(GET|HEAD)$/i.test(String(method || ""));

export function headersGo({ url, origin, resourceType, frameId, mainFrame, pageUrl, method }) {
  const originOf = (u) => {
    try { return new URL(u).origin; } catch { return null; }
  };
  if (!origin || originOf(url) !== origin) return false;
  if (pageLoad({ resourceType, frameId, mainFrame, method })) return true;
  return originOf(pageUrl) === origin;
}

// The Cookie header a request to the -H origin goes with: the jar's cookies ([{ name, value }])
// whose names the -H value doesn't carry, then the -H value as it was given (so a secret's value
// stays whole and its redaction finds it). null when there's nothing to send.
export function cookieHeader(jar, given) {
  const own = new Set();
  const text = given === undefined || given === null ? "" : String(given).trim();
  for (const part of text.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) own.add(part.slice(0, i).trim());
  }
  const pairs = (Array.isArray(jar) ? jar : []).filter((c) => c && c.name && !own.has(c.name)).map((c) => `${c.name}=${c.value}`);
  if (text) pairs.push(text);
  return pairs.length ? pairs.join("; ") : null;
}

// Shorter than this, a cookie's own value isn't redacted by itself (it would match too much);
// the whole secret still is.
export const COOKIE_PART_MIN = 8;

// What to redact for a secret ([{ name, value }], each under the secret's name): its whole value
// and, for a value shaped like a Cookie header (name=value; name2=value2), each cookie's value of
// COOKIE_PART_MIN characters or more, so a page that prints one cookie shows [secret:NAME] too.
export function secretRedactions(name, value) {
  const v = value === undefined || value === null ? "" : String(value);
  if (!v) return [];
  const out = [{ name, value: v }, ...escapedForms(v).map((f) => ({ name, value: f }))];
  const parts = v.split(";").map((p) => p.trim()).filter(Boolean);
  if (parts.length && parts.every((p) => /^[^=\s;,]+=/.test(p))) {
    for (const p of parts) {
      const part = p.slice(p.indexOf("=") + 1).trim().replace(/^"(.*)"$/, "$1");
      if (part.length >= COOKIE_PART_MIN && part !== v && !out.some((o) => o.value === part)) {
        out.push({ name, value: part });
        for (const f of escapedForms(part)) if (!out.some((o) => o.value === f)) out.push({ name, value: f });
      }
    }
  }
  return out;
}

// A copy of a JSON value with every string (and key) passed through fn: the slow way, for when
// redacting the serialized whole broke its syntax.
export function mapStrings(value, fn) {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[fn(k)] = mapStrings(v, fn);
    return out;
  }
  return value;
}

// A JSON value redacted by redactText (a string's every secret form → [secret:NAME]): the value
// serialized, redacted in one pass (a JSON string's escapes are among a secret's forms), and read
// back; when that broke the syntax, each string by itself. undefined stays undefined.
export function redactValue(value, redactText) {
  if (value === undefined) return undefined;
  // Each string by itself first (a value the page already shows JSON-escaped would be escaped
  // twice in the serialized whole, where no form matches it), then the whole.
  const before = JSON.stringify(value);
  if (before === undefined) return value;
  const mapped = mapStrings(value, redactText);
  const json = JSON.stringify(mapped);
  const red = redactText(json);
  if (red === json) return json === before ? value : mapped;
  value = mapped;
  try {
    const back = JSON.parse(red);
    // A form that matched across the JSON's own quotes can leave it readable but shaped anew.
    if (typeof back === typeof value && Array.isArray(back) === Array.isArray(value)) return back;
  } catch { /* below */ }
  return mapStrings(value, redactText);
}

// ---- secrets linked to a session (cookies set --secret) ---------------------------------------
//
// A link is { name, host }: the secret NAME's cookies go with the requests to that exact host,
// filled by the daemon from its memory as with -H. A workspace profile keeps its links by name
// and host (its file's "secrets"), never a value.

// name=value pairs of a Cookie header's text, as [{ name, value }] (a part with no "=" is left out).
export function cookiePairs(text) {
  const out = [];
  for (const part of String(text ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (name) out.push({ name, value: part.slice(i + 1).trim() });
  }
  return out;
}

const SECRET_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

// A host as a link keeps it: lowercase, no trailing dot; null for one that isn't a host name.
export function linkHost(host) {
  const h = String(host ?? "").trim().toLowerCase().replace(/\.+$/, "");
  return /^[a-z0-9._-]+$|^\[[0-9a-f:.]+\]$/.test(h) && !h.startsWith(".") && !h.includes("..") ? h : null;
}

// A profile file's links, kept only when well formed, each once (the last of twins).
export function profileLinks(p) {
  let links = [];
  for (const l of Array.isArray(p && p.secrets) ? p.secrets : []) {
    const host = linkHost(l && l.host);
    if (l && typeof l.name === "string" && SECRET_NAME.test(l.name) && host) links = withLink(links, { name: l.name, host });
  }
  return links;
}

// The links with this one added last (the one linked last wins a cookie name), any twin dropped.
export function withLink(links, link) {
  return [...(links || []).filter((l) => !(l.name === link.name && l.host === link.host)), { name: link.name, host: link.host }];
}

// The links without NAME (for one host only when host is given), and how many went.
export function withoutLink(links, name, host = null) {
  const keep = (links || []).filter((l) => !(l.name === name && (!host || l.host === host)));
  return { links: keep, removed: (links || []).length - keep.length };
}

// Whether a paused request gets a link's cookies: it goes to the link's host, and it's either the
// page itself loading in its own frame or a request made by a page on one of the hosts this
// secret is linked for (as -H's headersGo, by host: a link is for its exact host).
export function linkGoes({ url, host, hosts = [host], resourceType, frameId, mainFrame, pageUrl, method }) {
  const hostOf = (u) => {
    try { return linkHost(new URL(u).hostname); } catch { return null; }
  };
  if (!host || hostOf(url) !== host) return false;
  if (pageLoad({ resourceType, frameId, mainFrame, method })) return true;
  const from = hostOf(pageUrl);
  return !!from && hosts.includes(from);
}

// The Cookie header for a request: the jar's cookies ([{ name, value }]), the linked secrets'
// ([{ name: secret, value }], in the order they were linked) and an -H Cookie value (given).
// Who wins a cookie name: -H, then the jar (a cookie the site set during the session under a name
// a secret carries is its newer one), then the link made last. A secret whose names all go is
// sent as its value whole (so its redaction finds it); else only its names that won. null when
// there's nothing to send.
export function requestCookie(jar, links, given) {
  return requestCookieParts(jar, links, given).line;
}

// The same, and which of the links really put a cookie in the header (their names): only those
// are a use of their secret. { line, used }.
export function requestCookieParts(jar, links, given) {
  const used = [];
  const text = given === undefined || given === null ? "" : String(given).trim();
  const givenNames = new Set(cookiePairs(text).map((p) => p.name));
  const jarList = (Array.isArray(jar) ? jar : []).filter((c) => c && c.name && !givenNames.has(c.name));
  const jarNames = new Set(jarList.map((c) => c.name));
  const out = jarList.map((c) => `${c.name}=${c.value}`);
  const list = Array.isArray(links) ? links : [];
  list.forEach((l, i) => {
    const later = new Set(list.slice(i + 1).flatMap((x) => cookiePairs(x.value).map((p) => p.name)));
    const pairs = cookiePairs(l.value);
    const keep = pairs.filter((p) => !givenNames.has(p.name) && !jarNames.has(p.name) && !later.has(p.name));
    if (!keep.length) return;
    if (!used.includes(l.name)) used.push(l.name);
    if (keep.length === pairs.length) out.push(String(l.value).trim().replace(/;\s*$/, ""));
    else for (const p of keep) out.push(`${p.name}=${p.value}`);
  });
  if (text) out.push(text);
  return { line: out.length ? out.join("; ") : null, used };
}

// Whether a cookie's domain (".acme.test", "admin.acme.test") is sent to host.
export function domainMatches(domain, host) {
  const d = String(domain ?? "").toLowerCase().replace(/^\./, "");
  const h = String(host ?? "").toLowerCase();
  return !!d && (h === d || h.endsWith("." + d));
}

// The secret a jar cookie stands in for, or null: one linked for a host the cookie goes to whose
// value carries a cookie of that name (the site set it during the session: used, never saved or
// shown). links: [{ name, host, value }].
export function cookieSecret(cookie, links) {
  if (!cookie || !cookie.name) return null;
  for (const l of [...(links || [])].reverse()) {
    if (!l.value || !domainMatches(cookie.domain, l.host)) continue;
    if (cookiePairs(l.value).some((p) => p.name === cookie.name)) return l.name;
  }
  return null;
}

// A link's state for Settings and the open's line, from its secret's entry in Secrets (or null):
// "ok", "removed", "protected", "expired" or "refused" (its hosts don't take this host).
export function linkState(entry, { expired = false, hostAllowed = true } = {}) {
  if (!entry) return "removed";
  if (entry.tier === "protected") return "protected";
  if (expired) return "expired";
  if (!hostAllowed) return "refused";
  return "ok";
}

// A link as `cookies` lists it.
export function linkLine(l) {
  return `[secret:${l.name}]  ${l.host}  linked${l.problem ? ` · not used: ${l.problem}` : ""}`;
}

// The line an open says for a linked secret it couldn't fill: the page opened without it.
export function linkProblemLine(l) {
  return `${l.problem} (linked for ${l.host}: the page opened without it)`;
}

// A link's state in words, for profile list ("" when it's used).
export function linkStateWords(l, now = Date.now()) {
  switch (l && l.state) {
    case "ok": return "";
    case "expired": return typeof l.expiresAt === "number" ? `expired ${ago(l.expiresAt, now)} ago: not used` : "expired: not used";
    case "removed": return "not in Secrets: not used";
    case "protected": return "Protected: only Standard secrets work in the browser";
    case "refused": return "its hosts in Secrets don't include this one: not used";
    default: return "Secrets can't be read";
  }
}

// ---- the daemon's copy of the jar ------------------------------------------------------------
//
// While a request the page's parser waits for (a script or stylesheet tag) is paused, Lightpanda
// answers nothing, Network.getCookies included. So the daemon keeps a copy of the jar: read whole
// (Network.getAllCookies) when nothing is paused, and kept up between those reads from each
// response's Set-Cookie. A paused request's cookies come from it.

// The jar's cookies ([{ name, value, domain, path, expires, secure }], as CDP gives them) that go
// to url: the domain (".acme.test" for a domain cookie, the host itself for a host-only one), the
// path, Secure only over https, none expired; longer paths first.
export function cookiesForUrl(jar, url, nowSec = Date.now() / 1000) {
  let u;
  try { u = new URL(url); } catch { return []; }
  const host = u.hostname.toLowerCase();
  const path = u.pathname || "/";
  const pathOk = (p) => {
    const cp = p || "/";
    if (path === cp) return true;
    if (!path.startsWith(cp)) return false;
    return cp.endsWith("/") || path[cp.length] === "/";
  };
  return (Array.isArray(jar) ? jar : [])
    .filter((c) => {
      if (!c || !c.name) return false;
      // Learnt from a Set-Cookie and not yet in a whole read: only to the host that set it.
      if (c.pending && c.pending !== host) return false;
      const d = String(c.domain || "").toLowerCase();
      const domainOk = d.startsWith(".") ? host === d.slice(1) || host.endsWith(d) : host === d;
      if (!domainOk || !pathOk(c.path)) return false;
      if (c.secure && u.protocol !== "https:") return false;
      return !(typeof c.expires === "number" && c.expires > 0 && c.expires < nowSec);
    })
    .sort((a, b) => String(b.path || "/").length - String(a.path || "/").length);
}

// The jar with a response's Set-Cookie applied (header: a string, lines joined by "\n", or an
// array). A cookie for another domain than the response's host is ignored; one that expired
// (Max-Age 0, an Expires in the past) is removed.
export function applySetCookie(jar, header, url, nowSec = Date.now() / 1000) {
  let u;
  try { u = new URL(url); } catch { return jar; }
  const host = u.hostname.toLowerCase();
  let out = Array.isArray(jar) ? jar.slice() : [];
  const lines = (Array.isArray(header) ? header : [header]).flatMap((h) => String(h ?? "").split("\n")).filter((l) => l.trim());
  for (const line of lines) {
    const [first, ...attrs] = line.split(";");
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    // pending: the host that set it; it goes only there until a whole read of the jar confirms it.
    const c = { name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim(), domain: host, path: null, expires: -1, secure: false, httpOnly: false, session: true, pending: host };
    if (!c.name) continue;
    let gone = false;
    for (const a of attrs) {
      const i = a.indexOf("=");
      const k = (i < 0 ? a : a.slice(0, i)).trim().toLowerCase();
      const v = i < 0 ? "" : a.slice(i + 1).trim();
      if (k === "domain" && v) {
        const d = v.toLowerCase().replace(/^\./, "");
        // Another domain, a bare name (no dot: a top-level domain), or any Domain from an address of numbers: not taken.
        if ((host !== d && !host.endsWith("." + d)) || !d.includes(".") || (/^[\d.]+$|:/.test(host) && d !== host)) { gone = null; break; }
        c.domain = "." + d;
      } else if (k === "path" && v.startsWith("/")) c.path = v;
      else if (k === "secure") c.secure = true;
      else if (k === "httponly") c.httpOnly = true;
      else if (k === "max-age" && /^-?\d+$/.test(v)) {
        const n = Number(v);
        if (n <= 0) gone = true;
        else { c.expires = nowSec + n; c.session = false; }
      } else if (k === "expires" && c.session) {
        const t = Date.parse(v);
        if (Number.isFinite(t)) {
          if (t / 1000 <= nowSec) gone = true;
          else { c.expires = t / 1000; c.session = false; }
        }
      }
    }
    if (gone === null) continue;
    // The prefixes' rules: __Host- has no Domain, a / path and Secure; __Secure- has Secure.
    if (c.name.startsWith("__Host-") && (c.domain !== host || !c.secure)) continue;
    if (c.name.startsWith("__Secure-") && !c.secure) continue;
    if (!c.path) {
      const p = u.pathname || "/";
      c.path = p.lastIndexOf("/") > 0 ? p.slice(0, p.lastIndexOf("/")) : "/";
    }
    out = out.filter((x) => !(x.name === c.name && String(x.domain).toLowerCase() === c.domain && (x.path || "/") === c.path));
    if (!gone) out.push(c);
  }
  return out;
}

// What a Set-Cookie sets ([{ name, value, domain }]): the cookies applySetCookie would add.
export function setCookieValues(header, url, nowSec = Date.now() / 1000) {
  return applySetCookie([], header, url, nowSec);
}

// A response's Set-Cookie from CDP's headers object (any case), or null.
export function setCookieOf(headers) {
  for (const [k, v] of Object.entries(headers || {})) if (k.toLowerCase() === "set-cookie") return v;
  return null;
}

// The secret a redacted text names first ("[secret:NAME]"), or null.
export function markedSecret(text) {
  const m = /\[secret:([a-z0-9][a-z0-9._-]{0,63})\]/.exec(String(text ?? ""));
  return m ? m[1] : null;
}

// An -H Cookie value as given ("theme=dark; {{secret:acme}}"): its parts with no secret (sent as
// given) and each part naming a secret, [{ secret, part }] (filled by the daemon; the secret's
// cookies then follow the rule a link's do: the site's newer one wins its name, never saved or
// shown).
export function splitCookieTemplate(template) {
  const plain = [];
  const secrets = [];
  for (const raw of String(template ?? "").split(";")) {
    const part = raw.trim();
    if (!part) continue;
    const m = /\{\{secret:([a-z0-9][a-z0-9._-]{0,63})\}\}/.exec(part);
    if (m) secrets.push({ secret: m[1], part });
    else plain.push(part);
  }
  return { plain: plain.join("; "), secrets };
}

// The secrets in force that one list of them has and another hasn't (by secret and host).
export function forceGone(before, after) {
  const keys = new Set((after || []).map((x) => `${x.name}|${x.host}`));
  return (before || []).filter((x) => !keys.has(`${x.name}|${x.host}`));
}

// ---- fix round 2 ----

// The secrets in force that came in between two lists: new by secret and host, or with another
// value (a secret replaced in Secrets counts as one that came in, so its names leave the jar).
export function forceCame(before, after) {
  const was = new Map((before || []).map((x) => [`${x.name}|${x.host}`, x.value]));
  return (after || []).filter((x) => !was.has(`${x.name}|${x.host}`) || was.get(`${x.name}|${x.host}`) !== x.value);
}

// Lightpanda cuts a long logged value itself and adds this mark: a secret lying across the cut
// is no longer whole, so the n characters before each mark are blanked ("…") before redacting.
export const ENGINE_CUT = "...[truncated]";
export function blankBeforeCuts(line, n) {
  const s = String(line ?? "");
  if (!(n > 0) || !s.includes(ENGINE_CUT)) return s;
  let out = "";
  let from = 0;
  for (let i = s.indexOf(ENGINE_CUT); i >= 0; i = s.indexOf(ENGINE_CUT, i + ENGINE_CUT.length)) {
    const start = Math.max(from, i - n);
    out += s.slice(from, start) + "…" + ENGINE_CUT;
    from = i + ENGINE_CUT.length;
  }
  return out + s.slice(from);
}

// A log line with one level of \" and \\ escaping taken off (Lightpanda's logfmt escapes what the
// page said, which may itself be JSON-escaped).
export const unescapeOnce = (line) => String(line ?? "").replace(/\\(["\\])/g, "$1");

// ---- fix round 3: a value as a page may write it, escaped ----
//
// Besides the forms every secret is redacted in (vaultfacts.js secretForms: plain, URL-encoded,
// base64, hex, JSON-escaped once), a value holding a character JSON or HTML escapes is also
// redacted as a page writes it: JSON-escaped two and three times (JSON text inside a JS string,
// a page's state inlined in a script), with <, > and & as \u003c \u003e \u0026 (as frameworks
// write JSON into a script), HTML-escaped as the browser serializes a text node (& < >) and an
// attribute (& "), and as servers escape (" as &quot; &#34; &#x22;, ' as &#39; &#x27; &apos;),
// and HTML-escaped JSON (JSON in an attribute). A value with none of those characters gets nothing
// more. Any other encoding a page chooses isn't caught.
const jsonInner = (s) => JSON.stringify(s).slice(1, -1);
const jsonSafe = (s) => jsonInner(s).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
const htmlText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const htmlAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const QUOTES = [["&quot;", "&#39;"], ["&#34;", "&#39;"], ["&quot;", "&#x27;"], ["&#x22;", "&#x27;"], ["&quot;", "&apos;"]];
const htmlFull = (s) => QUOTES.map(([q, a]) => htmlText(s).replace(/"/g, q).replace(/'/g, a));

export function escapedForms(value) {
  const v = String(value ?? "");
  const jsonish = /["\\\u0000-\u001f\u2028\u2029]/.test(v);
  const htmlish = /[&<>"']/.test(v);
  if (!jsonish && !htmlish) return [];
  const out = new Set();
  const j1 = jsonInner(v);
  const j2 = jsonInner(j1);
  if (jsonish) {
    out.add(j1);
    out.add(j2);
    out.add(jsonInner(j2));
  }
  if (htmlish) {
    if (/[<>&]/.test(v)) {
      out.add(jsonSafe(v));
      out.add(jsonInner(jsonSafe(v)));
    }
    out.add(htmlText(v));
    out.add(htmlAttr(v));
    for (const f of htmlFull(v)) out.add(f);
  }
  // JSON in HTML: an attribute holding JSON text, a text node holding it.
  for (const j of jsonish ? [j1, j2] : []) {
    if (!/[&<>"']/.test(j)) continue;
    out.add(htmlAttr(j));
    out.add(htmlText(j));
    for (const f of htmlFull(j)) out.add(f);
  }
  out.delete(v);
  return [...out].filter(Boolean);
}

// ---- fix round 4 ----

// A log line with what follows NAME= blanked for each cookie name of a secret in force: a cookie
// the page's own script makes under a secret's name and says at once (document.cookie) isn't known
// to the daemon yet, whatever its value. names: cookie names; a name only counts as a whole word.
export function blankCookieValues(line, names) {
  let s = String(line ?? "");
  for (const n of new Set(names || [])) {
    if (!n || !s.includes(n + "=")) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`(^|[^A-Za-z0-9_.!#$%&'*+^\`|~-])(${esc})=([^;,\\s"'&<>]*)`, "g"), (all, pre, name, value) => (value ? `${pre}${name}=…` : all));
  }
  return s;
}

// The jar names to drop when the secrets in force change: each secret that came in (new, or with
// another value) takes its names out, and, when its value changed, the old value's names too, as
// for a secret that went. [{ name, host, value }] to give dropJarNames.
export function namesToDrop(before, after) {
  const was = new Map((before || []).map((x) => [`${x.name}|${x.host}`, x]));
  const out = [];
  for (const x of forceCame(before, after)) {
    out.push(x);
    const old = was.get(`${x.name}|${x.host}`);
    if (old && old.value !== x.value) out.push(old);
  }
  return out;
}
