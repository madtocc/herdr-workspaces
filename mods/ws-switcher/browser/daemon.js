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
import { BrowserError, fail, sanitizeMeta, safeUrl, cookiesToRestore, cookieLine, parseKey, cut, secretRedactions, redactValue, headersGo, requestCookie, profileLinks, linkHost, linkGoes, cookiePairs, domainMatches, cookieSecret, linkProblemLine, linkLine, COOKIE_PART_MIN } from "./browserfacts.js";
import { checkSecrets, secretValues, headerSecretNames, checkLink, resolveLink, allowedFor } from "./secrets.js";
import { fillPlaceholders, findPlaceholders, redact } from "../vaultfacts.js";
import { snapshotExpression, actExpression, textExpression, waitExpression, formatSnapshot, actProblem } from "./snapshot.js";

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
  redactList = [...secrets].flatMap(([n, vals]) => [...vals].flatMap(([v, w]) => (w ? [{ name: n, value: v }] : secretRedactions(n, v))));
}

// Text with every form of every secret this session holds as [secret:NAME].
const redactText = (text) => (redactList.length ? redact(text, redactList).text : String(text ?? ""));
const holdsSecret = (text) => redactList.length > 0 && redact(String(text ?? ""), redactList).count > 0;
// A JSON value (an answer, the session's file) redacted the same way.
const redacted = (value) => (redactList.length ? redactValue(value, redactText) : value);

let logFd = null;
function log(msg) {
  try {
    if (logFd === null) logFd = fs.openSync(sessionFile(ID, "log"), "a", 0o600);
    fs.writeSync(logFd, `${new Date().toISOString()} daemon ${redactText(msg)}\n`);
  } catch { /* nowhere to say it */ }
}

const state = {
  createdAt: Date.now(),
  lastActiveAt: Date.now(),
  url: "about:blank",
  title: "",
  status: null,
  headers: {},
  headersOrigin: null,
  values: {},
  // Secrets linked for a host: [{ name, host, ws, entry, value, problem }], in the order linked;
  // value is null while it can't be used (problem says why).
  links: [],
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

function remember(e) {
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

async function refreshPage() {
  try {
    const r = await valueOf("JSON.stringify([location.href, document.title])", 5000);
    const [url, title] = JSON.parse(r);
    state.url = url;
    state.title = title;
  } catch { /* between pages */ }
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
    remember({ type: p.type === "warning" ? "warn" : p.type || "log", text: text.slice(0, 2000) });
  });
  cdp.on("Runtime.exceptionThrown", (p) => {
    const d = p.exceptionDetails || {};
    const text = (d.exception && d.exception.description) || d.text || "exception";
    remember({ type: "exception", text: String(text).slice(0, 2000), url: d.url || undefined });
  });
  cdp.on("Network.requestWillBeSent", (p) => {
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
async function onPaused(p, sessionId) {
  const send = (method, params) => cdp.send(method, params, { sessionId, timeoutMs: 10000 });
  const requestId = p.requestId;
  log(`PAUSED ${JSON.stringify({ url: p.request.url, resourceType: p.resourceType, frameId: p.frameId, keys: Object.keys(p), pageUrl: state.url, main: state.mainFrame })}`);
  try {
    const url = p.request.url;
    const where = { url, resourceType: p.resourceType, frameId: p.frameId, mainFrame: state.mainFrame, pageUrl: state.url };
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
      const value = fillPlaceholders(String(template), state.values);
      // A secret that couldn't be filled: the header stays out, never its placeholder.
      if (findPlaceholders(value).length) continue;
      if (name.toLowerCase() === "cookie") cookie = value;
      else headers.push({ name, value });
    }
    const jar = (await send("Network.getCookies", { urls: [url] })).cookies || [];
    const line = requestCookie(jar, linked.map((l) => ({ name: l.name, value: l.value })), cookie);
    if (line) headers.push({ name: "Cookie", value: line });
    await send("Fetch.continueRequest", { requestId, headers });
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

// The cookies a linked secret carries that the jar holds for its host go: from then on a cookie of
// that name in the jar is one the site set (its newer one, used and never saved or shown).
async function dropJarNames(link) {
  const names = new Set(cookiePairs(link.value).map((c) => c.name));
  let all = [];
  try { all = (await page("Network.getAllCookies", {}, 5000)).cookies || []; } catch { return; }
  for (const c of all) {
    if (!names.has(c.name) || !domainMatches(c.domain, link.host)) continue;
    await page("Network.deleteCookies", { name: c.name, domain: c.domain, path: c.path }, 5000).catch((err) => log(`deleteCookies ${c.name}: ${err.message}`));
  }
}

// A cookie the site set under a name a linked secret carries: its value is redacted from then on.
async function learnSiteValues() {
  const active = state.links.filter((l) => l.value);
  if (!active.length || !cdp || cdp.closed) return;
  let all = [];
  try { all = (await page("Network.getAllCookies", {}, 5000)).cookies || []; } catch { return; }
  for (const c of all) {
    const name = cookieSecret(c, active);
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
  const active = state.links.filter((l) => l.value);
  const cookies = cookiesToRestore(p.cookies).filter((c) => !cookieSecret(c, active));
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
  const active = state.links.filter((l) => l.value);
  if (active.length) cookies = cookies.filter((c) => !cookieSecret(c, active));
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
  const r = await valueOf(actExpression(target(args), action, value), 10000);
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
    // Each open sets the session's -H afresh: none given, none sent from here on.
    await setHeaders(args.headers, args.url, values);
    // Linked secrets read again; one that can't be used doesn't stop the open, a line says why.
    await refreshLinks();
    const host = linkHost(new URL(args.url).hostname);
    const forHost = state.links.filter((l) => l.host === host);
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
    const snap = redacted(await valueOf(snapshotExpression({ maxNodes: 4000 }), 20000));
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
    const events = state.events.slice();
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
    const active = state.links.filter((l) => l.value);
    const all = ((await page("Network.getAllCookies")).cookies || []).map((c) => ({ ...c, secret: cookieSecret(c, active) }));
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
    state.links = [...state.links.filter((l) => !(l.name === link.name && l.host === host)), link];
    try {
      await syncFetch();
    } catch (err) {
      state.links = before;
      throw fail("refused", `this engine can't keep cookies to one host (${err.message}), so nothing was linked`);
    }
    await dropJarNames(link);
    return { secret: args.name, host, profile: cfg.profileFile ? cfg.profile.name : null, workspace: cfg.workspace || null };
  },

  // cookies unset --secret NAME [--url URL]: its cookies no longer go (its value stays redacted).
  async unlink(args) {
    const host = args.url ? linkHost(new URL(args.url).hostname) : null;
    const gone = state.links.filter((l) => l.name === args.name && (!host || l.host === host));
    if (!gone.length) throw fail("not_found", `${args.name} isn't linked in session ${ID}${host ? ` for ${host}` : ""} (herdr-ws-browser cookies lists the links)`);
    state.links = state.links.filter((l) => !gone.includes(l));
    await syncFetch();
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
  browser = engine.spawnServe({ socket: lpSock, logFile: sessionFile(ID, "log") });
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
