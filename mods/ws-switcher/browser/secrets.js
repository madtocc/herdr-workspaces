// Secrets from Secrets (herdr-ws-secret) in herdr-ws-browser: which ones an -H names, whether
// Secrets' rules let them go to a URL, their values (only the session's daemon asks for those,
// herdr/ADR-0002) and the use noted on each. The same rules as herdr-ws-secret http: a secret
// with hosts set goes only to them, an expired one is refused, https only (or http to this
// computer), and a use shows on the secret in Secrets. Protected secrets are refused here: the
// browser takes Standard ones only.
import { lookup, checkStandardHost, standardValues, noteUse, noteAttempt } from "../vault/use.js";
import { VaultError } from "../vault/base.js";
import { readMetaSoft } from "../vault/store.js";
import { findPlaceholders, schemeAllowed, headerRefused, resolveEntry, isExpired, hostMatches, validName } from "../vaultfacts.js";
import { fail, protectedRefusal, vaultKind, linkState } from "./browserfacts.js";

const asBrowserError = (err) => (err instanceof VaultError ? fail(vaultKind(err.kind), err.message) : err);

// The secrets a header map ({ name: value }) names, each once, in order.
export function headerSecretNames(headers) {
  return findPlaceholders(Object.values(headers || {}).join("\n"));
}

const hostOf = (url) => {
  try { return new URL(url).hostname; } catch { return null; }
};

// The secrets -H names, each checked for url: [{ name, entry }] (no value is read). Throws a
// BrowserError naming the secret and why. note: write a refused try to Secrets' usage log (the
// command does; the daemon's second look doesn't, so a try is noted once).
export function checkSecrets(headers, url, who, { note = false } = {}) {
  const names = headerSecretNames(headers);
  if (!names.length) return [];
  const use = note ? { via: "browser", target: hostOf(url), who } : undefined;
  let found;
  try {
    found = lookup(names, who, use);
  } catch (err) {
    throw asBrowserError(err);
  }
  const refuse = (err) => {
    if (note) noteAttempt(found, { ...use, why: "refused" });
    return asBrowserError(err);
  };
  const bad = Object.keys(headers).find((k) => headerRefused(k));
  if (bad) throw refuse(fail("usage", `an open with a secret can't set its own ${bad} header`));
  for (const f of found) if (f.entry.tier !== "standard") throw refuse(fail("refused", protectedRefusal(f.name)));
  if (!schemeAllowed(url)) throw refuse(fail("refused", `${found[0].name} goes only over https (or http to this computer), not to ${url.split("?")[0]}`));
  for (const f of found) {
    try {
      checkStandardHost(f.entry, url);
    } catch (err) {
      throw refuse(err);
    }
  }
  return found;
}

// Their values by name ({ name: value }): read from Secrets now, so a secret replaced while a
// session is open is the new value at the next open.
export function secretValues(found) {
  try {
    return standardValues(found);
  } catch (err) {
    throw asBrowserError(err);
  }
}

// After an open that sent them: each secret shows as used by this agent for the URL's host.
export async function noteSent(found, url, who) {
  if (found.length) await noteUse(found, { via: "browser", target: hostOf(url), who });
}

// An open that named them and failed on the way (not a refusal): an ok: false usage line each.
export function noteFailed(found, url, who) {
  if (found.length) noteAttempt(found, { via: "browser", target: hostOf(url), who, why: "failed" });
}


// ---- links (cookies set --secret, profile link) ----

// A secret's name as --secret takes it.
export function checkSecretName(name) {
  if (!validName(name)) throw fail("usage", `--secret takes a secret's name (a-z 0-9 . _ -, at most 64), not "${String(name ?? "").slice(0, 40)}"`);
  return name;
}

// Linking NAME for url's host: Secrets' rules as for -H (Standard, not expired, its hosts, https
// or http to this computer). [{ name, entry }]; throws a line naming the secret.
export function checkLink(name, url, who, opts) {
  return checkSecrets({ Cookie: `{{secret:${checkSecretName(name)}}}` }, url, who, opts);
}

// A linked secret's value now, for the daemon: { entry, value }, or throws a BrowserError naming
// the secret and why it can't be used (removed, expired, Protected). Its hosts are checked against
// each request's URL as it goes (allowedFor).
export function resolveLink(name, who) {
  let found;
  try {
    found = lookup([name], who);
  } catch (err) {
    throw asBrowserError(err);
  }
  if (found[0].entry.tier !== "standard") throw fail("refused", protectedRefusal(name));
  const values = secretValues(found);
  return { entry: found[0].entry, value: values[name] };
}

// Whether a Standard secret's entry may go to url: https or http to this computer, and its hosts.
export function allowedFor(entry, url) {
  if (!schemeAllowed(url)) return false;
  try {
    checkStandardHost(entry, url);
    return true;
  } catch {
    return false;
  }
}

// Whether an entry's hosts take a host whatever its port (a link names a host only).
function hostAllowed(entry, host) {
  const hosts = (entry && entry.hosts) || [];
  if (!hosts.length) return true;
  const bare = hosts.map((h) => (/\]$/.test(h) ? h : h.replace(/:\d+$/, "")));
  return hostMatches(bare, host, null);
}

// Each link with its secret's state in Secrets ([{ secret, host, state, expiresAt }]), read from
// meta.json only: "ok", "expired" (expiresAt says when), "removed", "protected" or "refused".
export function linkStates(links, ws, now = Date.now()) {
  const meta = readMetaSoft();
  const entries = meta.entries || [];
  return (links || []).map((l) => {
    const entry = resolveEntry(entries, ws, l.name);
    const state = meta.error ? "unknown" : linkState(entry, { expired: isExpired(entry, now), hostAllowed: hostAllowed(entry, l.host) });
    return { secret: l.name, host: l.host, state, ...(entry && typeof entry.expiresAt === "number" ? { expiresAt: entry.expiresAt } : {}) };
  });
}

// After an open whose links went with it: each shows as used for url's host.
export async function noteLinked(names, url, who) {
  if (!names || !names.length) return;
  try {
    await noteSent(lookup(names, who), url, who);
  } catch { /* the open worked either way */ }
}
