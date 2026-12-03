// Secrets from Secrets (herdr-ws-secret) in herdr-ws-browser: which ones an -H names, whether
// Secrets' rules let them go to a URL, their values (only the session's daemon asks for those,
// herdr/ADR-0002) and the use noted on each. The same rules as herdr-ws-secret http: a secret
// with hosts set goes only to them, an expired one is refused, https only (or http to this
// computer), and a use shows on the secret in Secrets. Protected secrets are refused here: the
// browser takes Standard ones only.
import { lookup, checkStandardHost, standardValues, noteUse, noteAttempt } from "../vault/use.js";
import { VaultError } from "../vault/base.js";
import { findPlaceholders, schemeAllowed, headerRefused } from "../vaultfacts.js";
import { fail, protectedRefusal, vaultKind } from "./browserfacts.js";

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

