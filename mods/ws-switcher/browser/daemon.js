// One herdr-ws-browser session: a background Node process that holds `lightpanda serve` (its own
// child, on a 0600 Unix socket), one isolated browser context with one page, and answers the CLI
// on <session>.sock. It ends on close, after its idle time, when the process it belongs to is
// gone, on SIGTERM/SIGINT/SIGHUP, or when the browser goes; each way it saves a workspace profile
// first, stops its own Lightpanda by its pid and removes its files.
//
//   node daemon.js --session <id> <base64 JSON: { id, engine, profile: { kind, name }, workspace, owner, idleMs, profileFile, lockFile }>
// (--session <id> in plain words, so ps tells this daemon from any other process.)
// The CLI starts it detached with an IPC channel and waits for { ready } or { error } on it.
import fs from "node:fs";
import net from "node:net";
import { CdpClient } from "./cdp.js";
import { getEngine } from "./engine.js";
import { ensureDir, sessionsDir, sessionFile, socketPath, writeJson, readJson, removeQuiet, ownerAlive } from "./base.js";
import { BrowserError, fail, sanitizeMeta, safeUrl, cookiesToRestore, cookieLine, parseKey, cut, secretRedactions, redactValue, headersGo, requestCookie, profileLinks, linkHost, linkGoes, cookiePairs, domainMatches, cookieSecret, linkProblemLine, linkLine, COOKIE_PART_MIN, cookiesForUrl, applySetCookie, setCookieOf, markedSecret, splitCookieTemplate, forceGone, forceCame, requestCookieParts, setCookieValues, blankBeforeCuts, unescapeOnce, escapedForms, blankCookieValues, namesToDrop } from "./browserfacts.js";
import { checkSecrets, secretValues, headerSecretNames, checkLink, resolveLink, allowedFor } from "./secrets.js";
import { fillPlaceholders, findPlaceholders, redact, secretForms } from "../vaultfacts.js";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { snapshotExpression, actExpression, textExpression, waitExpression, formatSnapshot, actProblem, clipNodes, clipAct } from "./snapshot.js";

const cfg = JSON.parse(Buffer.from(process.argv[process.argv.length - 1] || "", "base64").toString("utf8") || "{}");
if (process.argv[2] !== "--session" || process.argv[3] !== cfg.id) {
  process.stderr.write("daemon.js: started without --session <id> matching its config\n");
  process.exit(2);
}
const ID = cfg.id;
const RING = 200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- secrets: kept in this process's memory only (herdr/ADR-0002) ----------------------------
//
// Each secret this session was given ({{secret:NAME}} in an open's -H, or linked with cookies set
// or from its profile) stays here until the session ends: filled into the requests it may go to,
// and redacted from every answer, the log, the session's file and a profile it saves, also after
// it's no longer sent (the page may still show it). A value it had before it was replaced in
// Secrets stays redacted too, and so does a cookie's value the site set under a name a linked
// secret carries. Never in the cookie store, a file or an argument.
const secrets = new Map();
let redactList = [];

function knowSecret(name, value, { whole = false } = {}) {
  if (!value) return;
  const known = secrets.get(name) || new Map();
  if (known.has(value)) return;
  known.set(value, whole);
  secrets.set(name, known);
  redactList = [...secrets].flatMap(([n, vals]) => [...vals].flatMap(([v, w]) => (w ? [{ name: n, value: v }, ...escapedForms(v).map((f) => ({ name: n, value: f }))] : secretRedactions(n, v))));
  longestForm = Math.max(0, ...redactList.flatMap((x) => secretForms(x.value).map((f) => f.length)));
}
let longestForm = 0;

// Text with every form of every secret this session holds as [secret:NAME].
const redactText = (text) => (redactList.length ? redact(text, redactList).text : String(text ?? ""));
const holdsSecret = (text) => redactList.length > 0 && redact(String(text ?? ""), redactList).count > 0;
// A JSON value (an answer, the session's file) redacted the same way.
const redacted = (value) => (redactList.length ? redactValue(value, redactText) : value);

// The session's log: the daemon's own lines and Lightpanda's (its stdout and stderr come here on
// pipes, never straight to the file), every one redacted before it's written.
let logFd = null;
function writeLog(who, msg) {
  try {
    if (logFd === null) logFd = fs.openSync(sessionFile(ID, "log"), "a", 0o600);
    fs.writeSync(logFd, `${new Date().toISOString()} ${who} ${logText(msg)}\n`);
  } catch { /* nowhere to say it */ }
}

// A log line redacted: Lightpanda's own cut of a long value ("...[truncated]") has the characters
// before it blanked first (a secret across the cut isn't whole), and a line that holds a secret only
// once one level of \" and \\ escaping is taken off (logfmt around what the page said, JSON-escaped)
// is written that way.
function logText(msg) {
  if (!redactList.length) return String(msg ?? "");
  // What follows NAME= for a cookie name of a secret in force is blanked first: a cookie the page's
  // own script just made under that name isn't learnt yet.
  const names = inForce().flatMap((x) => cookiePairs(x.value).map((c) => c.name));
  const r1 = redact(blankCookieValues(blankBeforeCuts(String(msg ?? ""), longestForm), names), redactList).text;
  const r2 = redact(unescapeOnce(r1), redactList);
  return r2.count ? r2.text : r1;
}
const log = (msg) => writeLog("daemon", msg);

// Lightpanda's output, a line at a time. A line over 1 MB is left out whole (cutting it could cut
// a secret in two), with a line saying so.
const ENGINE_LINE_MAX = 1024 * 1024;
const ENGINE_LINE_DELAY = 150;
function engineLines(stream) {
  if (!stream) return;
  let buf = "";
  let skipping = false;
  stream.setEncoding("utf8");
  // Each line written a moment later, so what the browser's connection said meanwhile (a response's
  // Set-Cookie under a secret's name) is learnt before the line the same load made is redacted.
  const later = (line) => setTimeout(() => writeLog("lightpanda", line), ENGINE_LINE_DELAY);
  stream.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      if (skipping) skipping = false;
      else later(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    if (buf.length > ENGINE_LINE_MAX) {
      if (!skipping) writeLog("lightpanda", "[a line over 1 MB, left out]");
      skipping = true;
      buf = "";
    }
  });
  stream.on("end", () => {
    if (buf && !skipping) later(buf);
    buf = "";
  });
  stream.on("error", () => {});
}

const state = {
  createdAt: Date.now(),
  lastActiveAt: Date.now(),
  url: "about:blank",
  // The page's address as the engine says it (Page.frameNavigated), never as the page computes
  // it: the rules for -H and links read this one.
  frameUrl: "about:blank",
  // The daemon's copy of the jar (cookiesForUrl): a request paused while the page's parser waits
  // for it can't ask the engine.
  jar: [],
  title: "",
  status: null,
  headers: {},
  headersOrigin: null,
  values: {},
  // Secrets linked for a host: [{ name, host, ws, entry, value, problem }], in the order linked;
  // value is null while it can't be used (problem says why).
  links: [],
  // The workspace this session's secrets were resolved in (an ephemeral session holding one is
  // guarded to it, as a profile session is to its profile's).
  secretsFrom: null,
  // When each link's use was last noted in Secrets, by "name|host".
  noted: new Map(),
  fetchOn: false,
  mainFrame: null,
  owner: cfg.owner || null,
  events: [],
  dropped: 0,
  snapGen: 0,
  snapUrl: null,
  loading: false,
  navCount: 0,
  docs: new Map(),
  requests: new Map(),
  inflight: new Set(),
  seeds: new Map(),
};

let cdp = null;
let sid = null;
let browser = null;
let server = null;
let browserContextId = null;
let shuttingDown = false;
let idleTimer = null;
let ownerTimer = null;
const loadWaiters = new Set();

// A console event kept whole (up to 256 KB; 200 are kept) and cut to 2,000 when it's answered,
// after redacting with what's known then (a value learnt after the line came is still caught whole).
const EVENT_KEEP = 256 * 1024;
function remember(e) {
  if (typeof e.text === "string") e = { ...e, text: redactText(e.text).slice(0, EVENT_KEEP) };
  state.events.push({ at: Date.now(), ...e });
  if (state.events.length > RING) {
    state.events.shift();
    state.dropped++;
  }
}

function argText(a) {
  if (!a) return "";
  if (a.type === "string") return a.value;
  if (a.value !== undefined) return typeof a.value === "object" ? JSON.stringify(a.value) : String(a.value);
  if (a.unserializableValue) return a.unserializableValue;
  return a.description || a.className || a.type || "";
}

const page = (method, params = {}, timeoutMs = 30000) => cdp.send(method, params, { sessionId: sid, timeoutMs });

async function evaluate(expression, timeoutMs = 30000) {
  const r = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    const text = (d.exception && (d.exception.description || d.exception.value)) || d.text || "the page threw";
    const err = fail("failed", `the page threw: ${String(text).split("\n")[0]}`);
    err.threw = true;
    throw err;
  }
  return r.result || {};
}

async function valueOf(expression, timeoutMs) {
  const r = await evaluate(expression, timeoutMs);
  return r.value;
}

function onLoad() {
  state.loading = false;
  // Not awaited: the page's next requests use the copy, never this answer.
  if (state.fetchOn) readJar();
  for (const w of loadWaiters) w();
  loadWaiters.clear();
}

// Resolves true at the next load (or at once when nothing loads), false after timeoutMs.
function waitLoad(timeoutMs, { always = false } = {}) {
  if (!always && !state.loading) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      resolve(true);
    };
    const t = setTimeout(() => {
      loadWaiters.delete(done);
      resolve(false);
    }, timeoutMs);
    loadWaiters.add(done);
  });
}

// Until no request has been in flight for quietMs (a page's fetches after its load), at most maxMs.
async function quiet(quietMs = 150, maxMs = 1500) {
  const end = Date.now() + maxMs;
  let since = Date.now();
  while (Date.now() < end) {
    if (state.inflight.size) since = Date.now();
    else if (Date.now() - since >= quietMs) return true;
    await sleep(25);
  }
  return false;
}

// The address to show: the page's own (it follows pushState) when it's of the origin the engine
// says the page is on, else the engine's.
function shownUrl(href) {
  try {
    if (new URL(href).origin === new URL(state.frameUrl).origin) return href;
  } catch { /* below */ }
  return state.frameUrl;
}

async function refreshPage() {
  try {
    const r = await valueOf("[String(location.href), String(document.title)]", 5000);
    if (!Array.isArray(r)) return;
    state.url = shownUrl(r[0]);
    state.title = String(r[1] ?? "");
  } catch { /* between pages */ }
}

// A response's Set-Cookie: into the copy of the jar (for the host that set it, until a whole read),
// and a cookie under a name a secret in force carries is learnt for redaction here, where the
// daemon first sees it, before the page can say it into the log or the console.
function takeSetCookie(headers, url) {
  const sc = setCookieOf(headers);
  if (!sc || !url) return;
  state.jar = applySetCookie(state.jar, sc, url);
  const force = inForce();
  if (!force.length) return;
  for (const c of setCookieValues(sc, url)) {
    const name = cookieSecret(c, force);
    if (name && String(c.value || "").length >= COOKIE_PART_MIN) knowSecret(name, c.value, { whole: true });
  }
}

// The jar read whole, when nothing waits on a paused request; a cookie the site set under a linked
// secret's names is learnt for redaction on the way (learnSiteValues).
async function readJar() {
  if (!cdp || cdp.closed) return state.jar;
  try {
    state.jar = (await page("Network.getAllCookies", {}, 5000)).cookies || [];
  } catch { /* the copy stays */ }
  return state.jar;
}

// After an action: give what it started (a click's navigation, a timer) a moment, then wait for
// the page it loads. Says whether a new page came and how far it got.
async function settle(before, timeoutMs) {
  await sleep(150);
  let finished = true;
  if (state.loading) finished = await waitLoad(timeoutMs);
  await quiet();
  await refreshPage();
  const navigated = state.navCount !== before;
  return { navigated, loaded: finished, url: safeUrl(state.url), title: state.title, status: navigated ? state.status : undefined };
}

function wire() {
  cdp.on("Runtime.consoleAPICalled", (p) => {
    const text = (p.args || []).map(argText).join(" ");
    // Whole: remember() redacts, then cuts.
    remember({ type: p.type === "warning" ? "warn" : p.type || "log", text });
  });
  cdp.on("Runtime.exceptionThrown", (p) => {
    const d = p.exceptionDetails || {};
    const text = (d.exception && d.exception.description) || d.text || "exception";
    remember({ type: "exception", text: String(text), url: d.url || undefined });
  });
  cdp.on("Network.requestWillBeSent", (p) => {
    // A redirect's own answer (its Set-Cookie) comes with the request it leads to.
    if (p.redirectResponse) takeSetCookie(p.redirectResponse.headers, p.redirectResponse.url);
    state.requests.set(p.requestId, { method: (p.request && p.request.method) || "GET", url: p.request && p.request.url });
    if (state.requests.size > 500) state.requests.delete(state.requests.keys().next().value);
    state.inflight.add(p.requestId);
    // One whose end never comes (a long poll, an event stream) stops counting after 10s.
    setTimeout(() => state.inflight.delete(p.requestId), 10000).unref();
  });
  cdp.on("Network.loadingFinished", (p) => {
    state.inflight.delete(p.requestId);
  });
  cdp.on("Network.responseReceived", (p) => {
    const r = p.response || {};
    // The copy of the jar follows what the site sets, between whole reads.
    takeSetCookie(r.headers, r.url);
    if (p.type === "Document" && p.loaderId) {
      state.docs.set(p.loaderId, r.status);
      if (state.docs.size > 50) state.docs.delete(state.docs.keys().next().value);
    }
    if (r.status >= 400) {
      const q = state.requests.get(p.requestId);
      remember({ type: "network", status: r.status, method: (q && q.method) || "GET", url: safeUrl(r.url || (q && q.url) || "") });
    }
  });
  cdp.on("Network.loadingFailed", (p) => {
    state.inflight.delete(p.requestId);
    if (p.canceled) return;
    const q = state.requests.get(p.requestId);
    remember({ type: "network", error: p.errorText || "failed", method: (q && q.method) || "GET", url: safeUrl((q && q.url) || "") });
  });
  // Only the page's own frame: an iframe's loads say nothing about the page's.
  const main = (p) => !p.frameId || !state.mainFrame || p.frameId === state.mainFrame;
  cdp.on("Page.frameStartedLoading", (p) => {
    if (main(p)) state.loading = true;
  });
  cdp.on("Page.frameNavigated", (p) => {
    const f = p.frame || {};
    if (f.parentId) return;
    if (f.id) state.mainFrame = f.id;
    state.navCount++;
    state.url = f.url || state.url;
    state.frameUrl = f.url || state.frameUrl;
    state.status = state.docs.get(f.loaderId) ?? state.status;
  });
  cdp.on("Page.loadEventFired", onLoad);
  cdp.on("Page.frameStoppedLoading", (p) => {
    if (main(p)) onLoad();
  });
  cdp.on("Fetch.requestPaused", (p, sessionId) => {
    onPaused(p, sessionId);
  });
  cdp.on("Runtime.executionContextCreated", (p) => {
    const origin = p.context && p.context.origin;
    const seed = origin && state.seeds.get(origin);
    if (seed) {
      // The profile's localStorage went in before this page's scripts: once per origin, so a
      // reload doesn't put back what the page changed since.
      state.seeds.delete(origin);
      page("Page.removeScriptToEvaluateOnNewDocument", { identifier: seed }).catch(() => {});
    }
  });
  cdp.on("Target.detachedFromTarget", (p) => {
    if (p.sessionId === sid) shutdown("the browser closed the page", { crashed: true });
  });
  cdp.on("disconnect", () => shutdown("the browser's connection closed", { crashed: true }));
}

// ---- -H, for one origin only -------------------------------------------------------------
//
// While a session has -H headers, every request pauses (Fetch.enable) and only those to the
// origin of the URL open was given get them: not a third-party script, image or fetch the page
// loads, not where a redirect goes, not a later site, and not a request another site's page
// makes to that origin (headersGo). Lightpanda 1.0.6 hands a paused request's
// Cookie header without its values, and sending headers back makes them the request's, so for
// that origin the Cookie header is built again from the jar; other requests go on untouched.
// A {{secret:NAME}} in an -H value is filled here, from this process's memory, as the request
// goes; an -H Cookie is one header with the jar's other cookies. A linked secret's cookies go the
// same way to the requests linksFor() picks, in the same one Cookie header (requestCookie).
//
// While the page's parser waits for a paused request (a script or stylesheet tag), Lightpanda
// answers nothing else, so nothing here waits on it for those: their cookies come from the
// daemon's copy of the jar. Other requests ask for their cookies with a short wait (200 ms: a
// blocking XHR waits like a tag, and an answer comes at once otherwise) and fall back to the copy. Whatever the jar does, a request the rules give the headers to gets them.
const PARSER_WAITS = /^(Script|Stylesheet)$/;

async function jarFor(url, resourceType, sessionId) {
  if (!PARSER_WAITS.test(String(resourceType || ""))) {
    try {
      return (await cdp.send("Network.getCookies", { urls: [url] }, { sessionId, timeoutMs: 200 })).cookies || [];
    } catch { /* the copy */ }
  }
  return cookiesForUrl(state.jar, url);
}

async function onPaused(p, sessionId) {
  const send = (method, params) => cdp.send(method, params, { sessionId, timeoutMs: 10000 });
  const requestId = p.requestId;
  try {
    const url = p.request.url;
    const where = { url, method: p.request.method, resourceType: p.resourceType, frameId: p.frameId, mainFrame: state.mainFrame, pageUrl: state.frameUrl };
    const go = Object.keys(state.headers).length > 0 && headersGo({ ...where, origin: state.headersOrigin });
    const extra = go ? state.headers : {};
    const linked = linksFor(where);
    if (!go && !linked.length) {
      await send("Fetch.continueRequest", { requestId });
      return;
    }
    const own = new Set(Object.keys(extra).map((k) => k.toLowerCase()));
    const headers = [];
    for (const [name, value] of Object.entries(p.request.headers || {})) {
      const n = name.toLowerCase();
      if (n === "cookie" || own.has(n)) continue;
      headers.push({ name, value: String(value) });
    }
    let cookie = null;
    for (const [name, template] of Object.entries(extra)) {
      // An -H Cookie's secret parts go with the links (headerSecretCookies), its plain parts as given.
      if (name.toLowerCase() === "cookie") {
        cookie = splitCookieTemplate(template).plain || null;
        continue;
      }
      const value = fillPlaceholders(String(template), state.values);
      // A secret that couldn't be filled: the header stays out, never its placeholder.
      if (findPlaceholders(value).length) continue;
      headers.push({ name, value });
    }
    const hParts = go ? headerSecretCookies() : [];
    const jar = await jarFor(url, p.resourceType, sessionId);
    // Who wins a cookie name: -H's plain parts, then the jar (the site's newer one), then -H's
    // secrets, then the link made last.
    const { line, used } = requestCookieParts(jar, [...linked, ...hParts].map((l) => ({ name: l.name, value: l.value })), cookie);
    if (line) headers.push({ name: "Cookie", value: line });
    await send("Fetch.continueRequest", { requestId, headers });
    // Only the links that put a cookie in this header were used.
    noteLinkUses(linked.filter((l) => used.includes(l.name)));
  } catch (err) {
    // Never leave a request hanging; without the headers rather than to the wrong place.
    log(`a paused request: ${err.message}`);
    await send("Fetch.continueRequest", { requestId }).catch(() => {});
  }
}

// Requests pause while there's an -H header or a link that can be filled, and only then.
async function syncFetch() {
  const want = Object.keys(state.headers).length > 0 || state.links.some((l) => l.value);
  if (want && !state.fetchOn) {
    await page("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    state.fetchOn = true;
  } else if (!want && state.fetchOn) {
    await page("Fetch.disable").catch((err) => log(`Fetch.disable: ${err.message}`));
    state.fetchOn = false;
  }
}

// headers: the -H map as given ({{secret:NAME}} left in); values: the secrets' values by name.
async function setHeaders(headers, url, values = {}) {
  if (headers && Object.keys(headers).length) {
    state.headers = headers;
    state.values = values;
    state.headersOrigin = new URL(url).origin;
    try {
      await syncFetch();
    } catch (err) {
      state.headers = {};
      state.values = {};
      state.headersOrigin = null;
      throw fail("refused", `this engine can't keep -H to one site (${err.message}), so nothing was sent: open without -H`);
    }
    return;
  }
  state.headers = {};
  state.values = {};
  state.headersOrigin = null;
  await syncFetch();
}

// ---- links: a secret's cookies for one host (cookies set --secret, a profile's "secrets") -----

// The links whose cookies go with a paused request (linkGoes, and Secrets' hosts and scheme for
// the request's own URL), in the order they were linked.
function linksFor(where) {
  const active = state.links.filter((l) => l.value);
  if (!active.length) return [];
  return active.filter((l) => {
    const hosts = active.filter((x) => x.name === l.name).map((x) => x.host);
    return linkGoes({ ...where, host: l.host, hosts }) && allowedFor(l.entry, where.url);
  });
}

// Each link's value read again from Secrets (a replaced secret is its new value; an expired,
// removed or Protected one can't be used and says why). At the start and at each open.
async function refreshLinks() {
  for (const l of state.links) {
    try {
      const r = resolveLink(l.name, { ws: l.ws });
      l.entry = r.entry;
      l.value = r.value;
      l.problem = null;
      knowSecret(l.name, r.value);
    } catch (err) {
      l.entry = null;
      l.value = null;
      l.problem = err.message;
    }
  }
  try {
    await syncFetch();
  } catch (err) {
    for (const l of state.links) if (l.value) Object.assign(l, { value: null, entry: null, problem: `this engine can't keep cookies to one host (${err.message})` });
  }
}

// The -H Cookie's secrets in force: [{ name, host, value }] for the -H origin's host, each part
// filled from memory.
function headerSecretCookies() {
  if (!state.headersOrigin) return [];
  const entry = Object.entries(state.headers).find(([k]) => k.toLowerCase() === "cookie");
  if (!entry) return [];
  const host = linkHost(new URL(state.headersOrigin).hostname);
  return splitCookieTemplate(entry[1]).secrets
    .map((x) => ({ name: x.secret, host, value: fillPlaceholders(x.part, state.values) }))
    .filter((x) => x.value && !findPlaceholders(x.value).length);
}

// Every secret whose cookies are in force now ([{ name, host, value }]): the links that can be
// filled and the -H Cookie's. A jar cookie of a name one carries, for its host, stands in for it
// (cookieSecret): the site's newer one, used, never saved or shown.
// Copies, so a list taken before a change keeps what each carried.
const inForce = () => [...state.links.filter((l) => l.value).map((l) => ({ name: l.name, host: l.host, value: l.value })), ...headerSecretCookies()];

// After the secrets in force changed (an open, a link, an unlink, a secret that can't be used any
// more): a secret that came in takes its names out of the jar (from then on a cookie of that name
// is one the site set); one that went takes its stand-ins with it, so the session really is signed
// out, unless another secret still in force for that host carries the name.
async function settleForce(before) {
  const after = inForce();
  // What came in (new, or a value replaced: then the old value's names go too).
  for (const x of namesToDrop(before, after)) await dropJarNames(x);
  for (const x of forceGone(before, after)) {
    const kept = new Set(after.filter((a) => a.host === x.host).flatMap((a) => cookiePairs(a.value).map((c) => c.name)));
    await dropJarNames(x, kept);
  }
}

// Links' uses, noted in Secrets from here (a click, a redirect or a page's script uses them as an
// open does), in each link's own workspace, once per secret and host every 5 minutes. One note per
// request (per workspace), by a short-lived child (note.js) run one at a time: the daemon never
// waits on Secrets' lock itself. The 5-minute mark is set once the note was written.
const NOTE_JS = fileURLToPath(new URL("./note.js", import.meta.url));
let noteQueue = Promise.resolve();
const noting = new Set();
function noteLinkUses(links) {
  const now = Date.now();
  const due = links.filter((l) => l.entry && !noting.has(`${l.name}|${l.host}`) && now - (state.noted.get(`${l.name}|${l.host}`) || 0) >= 5 * 60 * 1000);
  if (!due.length) return;
  const byWs = new Map();
  for (const l of due) {
    noting.add(`${l.name}|${l.host}`);
    const k = l.ws || "";
    if (!byWs.has(k)) byWs.set(k, []);
    byWs.get(k).push(l);
  }
  const agent = (state.owner && state.owner.name) || cfg.agent || null;
  for (const [ws, group] of byWs) {
    const job = {
      found: group.map((l) => ({ name: l.name, entry: { name: l.entry.name, scope: l.entry.scope, tier: l.entry.tier } })),
      target: group[0].host, who: { ws: ws || null, agent, terminal: cfg.terminal || null },
    };
    noteQueue = noteQueue.then(() => runNote(job)).then((ok) => {
      for (const l of group) {
        noting.delete(`${l.name}|${l.host}`);
        if (ok) state.noted.set(`${l.name}|${l.host}`, Date.now());
      }
    });
  }
}

function runNote(job) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(process.execPath, [NOTE_JS], { stdio: ["pipe", "ignore", "ignore"], env: process.env });
    } catch (err) {
      log(`a use couldn't be noted: ${err.message}`);
      return resolve(false);
    }
    const t = setTimeout(() => { try { child.kill("SIGTERM"); } catch { /* gone */ } }, 30000);
    child.once("error", () => { clearTimeout(t); resolve(false); });
    child.once("exit", (code) => {
      clearTimeout(t);
      if (code !== 0) log(`a use couldn't be noted (exit ${code}): it's tried again at the next request`);
      resolve(code === 0);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(job));
  });
}

// The cookies a secret carries that the jar holds for its host go (keep: names to leave).
async function dropJarNames(link, keep = new Set()) {
  const names = new Set(cookiePairs(link.value).map((c) => c.name).filter((n) => !keep.has(n)));
  if (!names.size) return;
  let all = [];
  try { all = (await page("Network.getAllCookies", {}, 5000)).cookies || []; } catch { return; }
  for (const c of all) {
    if (!names.has(c.name) || !domainMatches(c.domain, link.host)) continue;
    await page("Network.deleteCookies", { name: c.name, domain: c.domain, path: c.path }, 5000).catch((err) => log(`deleteCookies ${c.name}: ${err.message}`));
  }
  await readJar();
}

// A cookie the site set under a name a linked secret carries: its value is redacted from then on.
// Also keeps the daemon's copy of the jar fresh while requests pause.
async function learnSiteValues() {
  if (!state.fetchOn || !cdp || cdp.closed) return;
  const all = await readJar();
  const force = inForce();
  for (const c of all) {
    const name = cookieSecret(c, force);
    if (name && String(c.value || "").length >= COOKIE_PART_MIN) knowSecret(name, c.value, { whole: true });
  }
}

// ---- profiles ----------------------------------------------------------------------------

function loadProfile() {
  if (!cfg.profileFile) return null;
  return readJson(cfg.profileFile);
}

async function restoreProfile() {
  const p = loadProfile();
  if (!p) return;
  // Its links first: a kept cookie under a name a linked secret carries isn't put back.
  state.links = profileLinks(p).map((l) => ({ ...l, ws: cfg.workspace, entry: null, value: null, problem: null }));
  await refreshLinks();
  // A kept cookie of a name a linked secret carries (usable or not) isn't put back.
  const cookies = cookiesToRestore(p.cookies).filter((c) => !cookieSecret(c, inForce()));
  if (cookies.length) {
    try {
      await page("Network.setCookies", { cookies });
    } catch (err) {
      // One at a time, so one the engine refuses doesn't take the others with it.
      log(`setCookies: ${err.message}; setting one by one`);
      for (const c of cookies) await page("Network.setCookie", c).catch(() => {});
    }
  }
  for (const [origin, o] of Object.entries(p.origins || {})) {
    if (!/^https?:\/\//.test(origin) || !o || !o.localStorage) continue;
    const source = `(function(){if(location.origin!==${JSON.stringify(origin)})return;try{var d=${JSON.stringify(o.localStorage)};for(var k in d)localStorage.setItem(k,d[k]);}catch(e){}})();`;
    try {
      const r = await page("Page.addScriptToEvaluateOnNewDocument", { source });
      state.seeds.set(origin, r.identifier);
    } catch (err) {
      log(`localStorage for ${origin} can't be restored: ${err.message}`);
    }
  }
}

async function saveProfile() {
  if (!cfg.profileFile || !cdp || cdp.closed) return;
  const prev = loadProfile() || {};
  const origins = { ...(prev.origins || {}) };
  let cookies = prev.cookies || [];
  try {
    cookies = (await page("Network.getAllCookies", {}, 5000)).cookies || [];
  } catch (err) {
    log(`cookies not saved: ${err.message}`);
  }
  try {
    const r = await valueOf("(function(){try{if(!/^https?:$/.test(location.protocol))return null;var o={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);o[k]=localStorage.getItem(k);}return JSON.stringify([location.origin,o]);}catch(e){return null}})()", 5000);
    if (r) {
      const [origin, ls] = JSON.parse(r);
      // An origin whose localStorage is still waiting to be put back hasn't been loaded: keep the saved one.
      if (!state.seeds.has(origin)) {
        // Never a secret's value: an entry holding one stays out of the file.
        for (const k of Object.keys(ls)) if (holdsSecret(k) || holdsSecret(ls[k])) delete ls[k];
        if (Object.keys(ls).length) origins[origin] = { localStorage: ls, savedAt: new Date().toISOString() };
        else delete origins[origin];
      }
    }
  } catch { /* between pages */ }
  // A cookie the site set with a secret's value (a session it sends back), or under a name a linked
  // secret carries, stays out of the file.
  if (redactList.length) cookies = cookies.filter((c) => !holdsSecret(c.value));
  const force = inForce();
  if (force.length) cookies = cookies.filter((c) => !cookieSecret(c, force));
  writeJson(cfg.profileFile, {
    version: 1,
    engine: cfg.engine,
    workspace: cfg.workspace,
    profile: cfg.profile.name,
    savedAt: new Date().toISOString(),
    cookies: cookies.map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.expires, httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite, session: !!c.session })),
    origins,
    // Linked secrets by name and host, never a value.
    secrets: state.links.map((l) => ({ name: l.name, host: l.host })),
  });
}

// ---- the session's file --------------------------------------------------------------------

function meta() {
  return redacted(sanitizeMeta({
    id: ID,
    engine: cfg.engine,
    profile: cfg.profile.kind === "ephemeral" ? "ephemeral" : cfg.profile.name,
    workspace: cfg.workspace || null,
    agent: cfg.agent || null,
    terminal: cfg.terminal || null,
    pid: process.pid,
    browserPid: browser ? browser.pid : null,
    url: state.url,
    title: state.title,
    headers: state.headers,
    headersFor: state.headersOrigin,
    owner: state.owner ? { pid: state.owner.pid, name: state.owner.name } : null,
    idleMs: cfg.idleMs,
    createdAt: state.createdAt,
    lastActiveAt: state.lastActiveAt,
    // Their names only: which secrets this session holds (and redacts), and its links.
    secrets: [...secrets.keys()],
    links: state.links.map((l) => ({ name: l.name, host: l.host, ...(l.problem ? { problem: l.problem } : {}) })),
    secretsFrom: state.secretsFrom,
  }));
}

function writeMeta() {
  try {
    writeJson(sessionFile(ID, "json"), meta());
  } catch (err) {
    log(`session file: ${err.message}`);
  }
}

function touch() {
  state.lastActiveAt = Date.now();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => shutdown(`idle for ${Math.round(cfg.idleMs / 60000)} min`), cfg.idleMs);
}

// ---- commands ----------------------------------------------------------------------------

function target(args) {
  if (args.target.ref) {
    if (!state.snapGen) throw fail("not_found", `@e${args.target.ref}: there's no snapshot of this page yet: run herdr-ws-browser snapshot`);
    return { ref: args.target.ref, gen: state.snapGen };
  }
  return { selector: args.target.selector };
}

const label = (args) => (args.target.ref ? `@e${args.target.ref}` : `"${args.target.selector}"`);

async function act(args, action, value) {
  // The page gives the element's name whole: redacted, then cut.
  const r = clipAct(redacted(await valueOf(actExpression(target(args), action, value), 10000)));
  const p = actProblem(r, label(args));
  if (p) throw fail(p.kind, p.message);
  return r;
}

async function navigate(url, timeoutMs) {
  state.loading = true;
  const loaded = waitLoad(timeoutMs, { always: true });
  const r = await page("Page.navigate", { url }, timeoutMs);
  if (r.errorText) {
    await Promise.race([loaded, sleep(1000)]);
    await refreshPage();
    throw fail("failed", `${safeUrl(url)} didn't load: ${r.errorText}`);
  }
  const ok = await loaded;
  if (ok) await quiet();
  await refreshPage();
  state.status = state.docs.get(r.loaderId) ?? state.status;
  state.snapGen = 0;
  if (!ok) throw fail("timeout", `${safeUrl(url)} didn't finish loading in ${Math.round(timeoutMs / 1000)}s; it's open as far as it got (herdr-ws-browser snapshot shows it)`);
  return { url: safeUrl(state.url), title: state.title, status: state.status };
}

function errorsSince(at) {
  return state.events.filter((e) => e.at >= at && (e.type === "error" || e.type === "exception" || e.type === "network")).length;
}

const COMMANDS = {
  async ping() {
    return { id: ID };
  },

  async open(args) {
    // Secrets the -H names: Secrets' rules again (the command checked them too), then their
    // values, read now; a refusal comes before any request.
    const found = checkSecrets(args.headers, args.url, args.who || {});
    const values = secretValues(found);
    for (const [name, value] of Object.entries(values)) knowSecret(name, value);
    if (found.length && !cfg.profileFile && !state.secretsFrom) state.secretsFrom = (args.who && args.who.ws) || null;
    const before = inForce();
    // Each open sets the session's -H afresh: none given, none sent from here on.
    await setHeaders(args.headers, args.url, values);
    // Linked secrets read again; one that can't be used doesn't stop the open, a line says why.
    await refreshLinks();
    await settleForce(before);
    const host = linkHost(new URL(args.url).hostname);
    const forHost = state.links.filter((l) => l.host === host);
    // The copy of the jar as it is now, for the page's script and stylesheet tags.
    if (state.fetchOn) await readJar();
    const at = Date.now();
    const r = await navigate(args.url, args.timeoutMs);
    return {
      ...r,
      errors: errorsSince(at),
      secrets: headerSecretNames(args.headers),
      linked: [...new Set(forHost.filter((l) => l.value).map((l) => l.name))],
      notes: forHost.filter((l) => l.problem).map(linkProblemLine),
    };
  },

  async snapshot(args) {
    // Redacted before it's cut, so no part of a value is left at the cut.
    // The page cuts nothing (whole): redacted first, then cut as the page would (clipNodes).
    const snap = redacted(await valueOf(snapshotExpression({ maxNodes: 4000, whole: true }), 20000));
    snap.nodes = clipNodes(snap.nodes);
    snap.url = shownUrl(snap.url);
    state.snapGen = snap.gen;
    state.snapUrl = snap.url;
    state.url = snap.url;
    state.title = snap.title;
    const f = formatSnapshot({ ...snap, url: safeUrl(snap.url) }, { interactive: args.interactive, maxChars: args.maxChars });
    return { url: safeUrl(snap.url), title: snap.title, refs: f.refs, truncated: f.truncated, text: f.text, ...(args.nodes ? { nodes: snap.nodes } : {}) };
  },

  async text(args) {
    const r = await valueOf(textExpression({ selector: args.selector, format: args.format }), 20000);
    if (r.error === "none") throw fail("not_found", `nothing on the page matches "${args.selector}"`);
    if (r.error === "selector") throw fail("usage", `"${args.selector}" isn't a CSS selector the page takes (${r.message})`);
    const c = cut(redactText(String(r.text || "")), args.maxChars, "--max-chars N shows more, --selector CSS reads one part");
    return { url: safeUrl(state.url), title: state.title, format: args.format, truncated: c.truncated, text: c.text.endsWith("\n") ? c.text : c.text + "\n" };
  },

  async click(args) {
    const before = state.navCount;
    const r = await act(args, "click");
    const s = await settle(before, args.timeoutMs);
    return { target: label(args), tag: r.tag, name: r.name, matches: r.count, checked: r.checked, ...s };
  },

  async fill(args) {
    const r = await act(args, "fill", args.value);
    return { target: label(args), tag: r.tag, name: r.name, matches: r.count, value: r.value };
  },

  async type(args) {
    let r = null;
    if (args.target) r = await act(args, "focus");
    const before = state.navCount;
    const chars = [...args.text];
    let typed = 0;
    for (const ch of chars) {
      const k = ch === "\n" ? parseKey("Enter") : { key: ch, text: ch, code: "", keyCode: ch.toUpperCase().charCodeAt(0), modifiers: 0 };
      try {
        await page("Input.dispatchKeyEvent", { type: "keyDown", key: k.key, code: k.code, text: k.text, unmodifiedText: k.text, windowsVirtualKeyCode: k.keyCode });
        await page("Input.dispatchKeyEvent", { type: "keyUp", key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode });
      } catch (err) {
        if (err.timeout) throw err;
        break;
      }
      typed++;
    }
    if (typed < chars.length) {
      // An engine without Input.dispatchKeyEvent (or one that stopped taking keys): add the rest
      // of the text, only what wasn't typed, to the focused field the way a page sees typing.
      const rest = chars.slice(typed).join("");
      await valueOf(`(function(t){var el=document.activeElement;if(!el||!('value' in el))return false;el.value+=t;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})(${JSON.stringify(rest)})`);
    }
    const s = await settle(before, args.timeoutMs);
    return { target: args.target ? label(args) : "the focused element", name: r ? r.name : undefined, characters: [...args.text].length, ...s };
  },

  async press(args) {
    if (args.target) await act(args, "focus");
    const k = parseKey(args.key);
    const before = state.navCount;
    const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, modifiers: k.modifiers };
    await page("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(k.text ? { text: k.text, unmodifiedText: k.text } : {}) });
    await page("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    const s = await settle(before, args.timeoutMs);
    return { key: args.key, ...s };
  },

  async eval(args) {
    const before = state.navCount;
    const r = await evaluate(args.js, args.timeoutMs);
    let value;
    if (r.type === "undefined") value = undefined;
    else if ("value" in r) value = r.value;
    else value = r.unserializableValue || r.description || `[${r.subtype || r.type}]`;
    const s = await settle(before, args.timeoutMs);
    return { type: r.subtype || r.type, value, ...s };
  },

  async wait(args) {
    const start = Date.now();
    if (args.ms !== undefined) {
      await sleep(args.ms);
      await refreshPage();
      return { waited: Date.now() - start, url: safeUrl(state.url), title: state.title };
    }
    const deadline = start + args.timeoutMs;
    for (;;) {
      let r = null;
      try {
        r = await valueOf(waitExpression({ selector: args.selector, text: args.text }), 5000);
      } catch (err) {
        if (err.threw) throw err;
        // Between pages: look again.
      }
      if (r && r.error === "selector") throw fail("usage", `"${args.selector}" isn't a CSS selector the page takes (${r.message})`);
      if (r && r.done) break;
      if (Date.now() > deadline) {
        const what = args.selector ? `"${args.selector}"${r && r.hidden ? " is on the page but hidden" : " isn't on the page"}` : `the page doesn't say "${args.text}"`;
        throw fail("timeout", `${what} after ${Math.round(args.timeoutMs / 1000)}s`);
      }
      await sleep(100);
    }
    await refreshPage();
    return { waited: Date.now() - start, url: safeUrl(state.url), title: state.title };
  },

  async console(args) {
    const events = state.events.map((e) => (typeof e.text === "string" ? { ...e, text: redactText(e.text).slice(0, 2000) } : e));
    const dropped = state.dropped;
    if (args.clear) {
      state.events = [];
      state.dropped = 0;
    }
    return { events, dropped };
  },

  async cookies(args) {
    const links = state.links.map((l) => ({ secret: l.name, host: l.host, state: l.value ? "linked" : "not used", ...(l.problem ? { problem: l.problem } : {}) }));
    const linkLines = state.links.map((l) => linkLine(l));
    if (args.clear) {
      await page("Network.clearBrowserCookies");
      return { cleared: true, cookies: [], links };
    }
    const force = inForce();
    // A cookie standing in for a secret: one a secret in force (a link, an -H Cookie) carries the
    // name of, or one holding a secret's value (the site sent it back, or one learnt before). Its
    // name shows, never its value or length.
    const all = ((await page("Network.getAllCookies")).cookies || []).map((c) => ({ ...c, secret: cookieSecret(c, force) || (holdsSecret(c.value) ? markedSecret(redactText(c.value)) : null) }));
    return {
      links,
      cookies: all.map((c) => ({ name: c.name, ...(c.secret ? { secret: c.secret } : args.values ? { value: c.value } : { length: String(c.value || "").length }), domain: c.domain, path: c.path, expires: c.expires, httpOnly: !!c.httpOnly, secure: !!c.secure, session: !!c.session })),
      lines: [...linkLines, ...all.map((c) => cookieLine(c, { values: args.values }))],
    };
  },

  // cookies set --secret NAME --url URL: the secret's cookies go with this session's requests to
  // the URL's exact host from now on (and on its profile's later sessions).
  async link(args) {
    const host = linkHost(new URL(args.url).hostname);
    if (!host) throw fail("usage", `${safeUrl(args.url)} has no host a link can name`);
    const who = args.who || {};
    checkLink(args.name, args.url, who);
    const r = resolveLink(args.name, who);
    knowSecret(args.name, r.value);
    const link = { name: args.name, host, ws: cfg.profileFile ? cfg.workspace : who.ws || null, entry: r.entry, value: r.value, problem: null };
    const before = state.links;
    const forceBefore = inForce();
    state.links = [...state.links.filter((l) => !(l.name === link.name && l.host === host)), link];
    try {
      await syncFetch();
    } catch (err) {
      state.links = before;
      throw fail("refused", `this engine can't keep cookies to one host (${err.message}), so nothing was linked`);
    }
    if (!cfg.profileFile && !state.secretsFrom) state.secretsFrom = who.ws || null;
    await settleForce(forceBefore);
    return { secret: args.name, host, profile: cfg.profileFile ? cfg.profile.name : null, workspace: cfg.workspace || null };
  },

  // cookies unset --secret NAME [--url URL]: its cookies no longer go (its value stays redacted).
  async unlink(args) {
    const host = args.url ? linkHost(new URL(args.url).hostname) : null;
    const gone = state.links.filter((l) => l.name === args.name && (!host || l.host === host));
    if (!gone.length) throw fail("not_found", `${args.name} isn't linked in session ${ID}${host ? ` for ${host}` : ""} (herdr-ws-browser cookies lists the links)`);
    const before = inForce();
    state.links = state.links.filter((l) => !gone.includes(l));
    await syncFetch();
    // Its stand-ins in the jar go too: the session is signed out of what it signed in.
    await settleForce(before);
    return { secret: args.name, hosts: gone.map((l) => l.host), profile: cfg.profileFile ? cfg.profile.name : null, workspace: cfg.workspace || null };
  },

  async info() {
    await refreshPage();
    return { ...meta(), url: safeUrl(state.url), status: state.status, events: state.events.length, profileFile: cfg.profileFile || null, logFile: sessionFile(ID, "log") };
  },

  async close() {
    setTimeout(() => shutdown("closed"), 10);
    return { closed: ID };
  },
};

const WRITES = new Set(["open", "click", "fill", "type", "press", "eval", "wait", "cookies", "link", "unlink"]);

let queue = Promise.resolve();

async function handle(req) {
  const fn = COMMANDS[req.cmd];
  if (!fn) throw fail("usage", `the session doesn't know ${req.cmd}`);
  if (req.owner && req.owner.pid) state.owner = req.owner;
  touch();
  // Before and after: a cookie the site set under a linked secret's names is redacted in this answer.
  await learnSiteValues();
  const result = await fn(req.args || {});
  await learnSiteValues();
  if (cfg.profileFile && WRITES.has(req.cmd)) await saveProfile().catch((err) => log(`profile not saved: ${err.message}`));
  state.lastActiveAt = Date.now();
  if (req.cmd !== "close") writeMeta();
  return result;
}

// Every answer (results and errors alike) redacted for the session's secrets.
function answer(sock, obj) {
  try {
    sock.end(JSON.stringify(redacted(obj)) + "\n");
  } catch { /* the CLI went */ }
}

function serve() {
  return new Promise((resolve, reject) => {
    const file = socketPath(ID);
    removeQuiet(file);
    server = net.createServer((sock) => {
      let buf = "";
      sock.setEncoding("utf8");
      sock.on("error", () => {});
      sock.on("data", (d) => {
        buf += d;
        if (buf.length > 8 * 1024 * 1024) return sock.destroy();
        const nl = buf.indexOf("\n");
        if (nl < 0) return;
        let req;
        try {
          req = JSON.parse(buf.slice(0, nl));
        } catch {
          return answer(sock, { ok: false, error: { kind: "usage", message: "the session got a request it couldn't read" } });
        }
        buf = "";
        if (shuttingDown) return answer(sock, { ok: false, error: { kind: "not_found", message: `session ${ID} is closing` } });
        if (req.cmd === "ping") return answer(sock, { ok: true, result: { id: ID, pid: process.pid } });
        const run = () => handle(req).then(
          (result) => answer(sock, { ok: true, result }),
          (err) => {
            const kind = err instanceof BrowserError ? err.kind : err && err.timeout ? "timeout" : "failed";
            if (!(err instanceof BrowserError)) log(`${req.cmd}: ${err && err.stack ? err.stack : err}`);
            answer(sock, { ok: false, error: { kind, message: err instanceof BrowserError ? err.message : `${req.cmd} failed: ${err && err.message ? err.message : err}` } });
          },
        );
        queue = queue.then(run, run);
      });
    });
    server.once("error", reject);
    server.listen(file, () => {
      try { fs.chmodSync(file, 0o600); } catch { /* gone */ }
      resolve();
    });
  });
}

// ---- start and end -----------------------------------------------------------------------

async function stopBrowser() {
  if (!browser || browser.exitCode !== null || browser.signalCode !== null) return;
  const gone = new Promise((r) => browser.once("exit", r));
  try { browser.kill("SIGTERM"); } catch { /* gone */ }
  if (await Promise.race([gone.then(() => true), sleep(2000).then(() => false)])) return;
  try { browser.kill("SIGKILL"); } catch { /* gone */ }
  await Promise.race([gone, sleep(1000)]);
}

// crashed: an ending nobody asked for (the browser stopped, an error): the log stays, so the next
// command can say why (the CLI's sweep removes a log without a session after an hour).
async function shutdown(reason, { crashed = false } = {}) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`ending: ${reason}`);
  clearTimeout(idleTimer);
  clearInterval(ownerTimer);
  try { server && server.close(); } catch { /* not listening */ }
  // Let the command in progress (a close's own answer) finish first.
  await Promise.race([queue, sleep(3000)]);
  if (cfg.profileFile) await Promise.race([saveProfile().catch((err) => log(`profile not saved: ${err.message}`)), sleep(5000)]);
  try { cdp && cdp.close(); } catch { /* closed */ }
  await stopBrowser();
  removeQuiet(sessionFile(ID, "sock"));
  removeQuiet(sessionFile(ID, "lp.sock"));
  removeQuiet(sessionFile(ID, "json"));
  if (cfg.lockFile) {
    const l = readJson(cfg.lockFile);
    if (l && l.session === ID) removeQuiet(cfg.lockFile);
  }
  if (!crashed) removeQuiet(sessionFile(ID, "log"));
  process.exit(0);
}

async function start() {
  ensureDir(sessionsDir());
  const engine = getEngine(cfg.engine);
  const lpSock = socketPath(ID, "lp.sock");
  removeQuiet(lpSock);
  // Its output comes here and is redacted into the log, never written straight to the file.
  browser = engine.spawnServe({ socket: lpSock, pipe: true });
  engineLines(browser.stdout);
  engineLines(browser.stderr);
  let exited = null;
  browser.once("exit", (code, signal) => {
    exited = { code, signal };
    if (!shuttingDown) shutdown(`the browser stopped (${signal || `exit ${code}`})`, { crashed: true });
  });
  browser.once("error", (err) => {
    exited = { error: err.message };
  });
  for (let i = 0; i < 200 && !exited && !fs.existsSync(lpSock); i++) await sleep(50);
  if (exited || !fs.existsSync(lpSock)) throw fail("failed", `Lightpanda didn't start (${exited ? exited.error || exited.signal || `exit ${exited.code}` : "no socket after 10s"}); its log: ${sessionFile(ID, "log")}`);
  cdp = await CdpClient.connect({ path: lpSock });
  const ctx = await cdp.send("Target.createBrowserContext", { disposeOnDetach: true });
  browserContextId = ctx.browserContextId;
  const t = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  // The page's own frame has the target's id (until a navigation says otherwise).
  state.mainFrame = t.targetId;
  wire();
  await page("Page.enable");
  await page("Runtime.enable");
  await page("Network.enable");
  await restoreProfile();
  await serve();
  writeMeta();
  touch();
  // Always: a session started without an owner (a script) gets one when an agent uses it.
  ownerTimer = setInterval(() => {
    if (state.owner && state.owner.pid && !ownerAlive(state.owner)) shutdown(`${state.owner.name || "its owner"} (pid ${state.owner.pid}) is gone`);
  }, 15000);
  ownerTimer.unref();
}

for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => shutdown(sig));
process.on("uncaughtException", (err) => {
  log(`uncaught: ${err && err.stack ? err.stack : err}`);
  shutdown("an error", { crashed: true });
});
process.on("unhandledRejection", (err) => {
  log(`unhandled: ${err && err.stack ? err.stack : err}`);
});
process.on("disconnect", () => {});

start().then(
  () => {
    log(`ready (lightpanda pid ${browser.pid})`);
    if (process.send) process.send({ ready: true, pid: process.pid, browserPid: browser.pid });
  },
  async (err) => {
    const message = err instanceof BrowserError ? err.message : `the session didn't start: ${err && err.message ? err.message : err}`;
    const kind = err instanceof BrowserError ? err.kind : "failed";
    log(`start failed: ${err && err.stack ? err.stack : err}`);
    if (process.send) process.send({ error: { kind, message } });
    shuttingDown = true;
    try { cdp && cdp.close(); } catch { /* closed */ }
    await stopBrowser();
    removeQuiet(sessionFile(ID, "sock"));
    removeQuiet(sessionFile(ID, "lp.sock"));
    removeQuiet(sessionFile(ID, "json"));
    setTimeout(() => process.exit(1), 50);
  },
);
