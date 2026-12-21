// The Composio REST client Herdr's connectors use (Node 20+, fetch). Every call carries the project key in its
// x-api-key header to backend.composio.dev and nowhere else: no redirect is followed, and no answer, error or log
// line carries the key (errors are fixed words, the status and Composio's short error text with the key cut out).
//
// The calls (Composio API v3.1, docs.composio.dev/reference/api-reference, read 2026-12-21):
//   POST   /api/v3.1/auth_configs                      a Composio-managed auth config for a toolkit, its scopes (Slack's as
//                                                      credentials.user_scopes, GitHub's as credentials.scopes)
//   GET    /api/v3.1/auth_configs/{id}                 the project still has it (a different project's key gets 404)
//   POST   /api/v3.1/connected_accounts/link           a sign-in link (10 minutes) and the account it will become
//   GET    /api/v3.1/connected_accounts/{id}           its status, user_id and auth config
//   DELETE /api/v3.1/connected_accounts/{id}           an unfinished sign-in taken back
//   POST   /api/v3.1/tools/execute/{slug}              one named tool on one connected account (never by user id alone)
//
// The base is https://backend.composio.dev. Tests point it at a loopback stand-in with HERDR_CONNECTOR_TEST=1 and
// HERDR_COMPOSIO_BASE=http://127.0.0.1:<port>, honoured only while HERDR_VAULT_DIR names a vault other than the
// person's own (~/.herdr/vault), so the real key never goes to a stand-in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const BASE = "https://backend.composio.dev";
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;

export function baseUrl(env = process.env) {
  if (env.HERDR_CONNECTOR_TEST !== "1" || !LOOPBACK.test(String(env.HERDR_COMPOSIO_BASE ?? ""))) return BASE;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const own = real(path.join(os.homedir(), ".herdr", "vault"));
  if (!env.HERDR_VAULT_DIR || real(env.HERDR_VAULT_DIR) === own) return BASE;
  return env.HERDR_COMPOSIO_BASE;
}

// kind: unauthorized (401: the key), payment (402), forbidden (403), not_found (404), rate (429), unreachable,
// redirect, bad (anything else). The message is safe to show.
export class ComposioError extends Error {
  constructor(kind, message, status = null, retryAfter = null) { super(message); this.kind = kind; this.status = status; this.retryAfter = retryAfter; }
}

const KIND = { 401: "unauthorized", 402: "payment", 403: "forbidden", 404: "not_found", 429: "rate" };
const WORDS = {
  unauthorized: "Composio refused the project key",
  payment: "Composio's allowance for this project is used up",
  forbidden: "Composio says this account may not do that",
  not_found: "Composio doesn't know it in this project",
  rate: "Composio is limiting requests for now",
};

// Composio's own short error text, one line, without the key and without anything that looks like a token.
function safeText(v, key) {
  let s = typeof v === "string" ? v : v && typeof v === "object" ? String(v.message ?? v.error?.message ?? v.error ?? "") : "";
  if (key) s = s.split(key).join("…");
  return s.replace(/\b(xox[abprs]-|ghp_|gho_|ya29\.|sk-)[A-Za-z0-9._-]+/g, "…").replace(/https?:\/\/\S+/g, "(link)")
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
}

// A list in a tool's data: the data itself when it's a list, else the first of these keys that holds one (Composio's
// GitHub reads answer with GitHub's list, sometimes wrapped). null when there's none.
export function listIn(d, keys = []) {
  if (Array.isArray(d)) return d;
  for (const k of [...keys, "details", "items", "data"]) if (Array.isArray(d?.[k])) return d[k];
  return null;
}

export function client({ key, base = baseUrl(), fetchFn = globalThis.fetch, onCall = () => {} } = {}) {
  if (!key) throw new ComposioError("unauthorized", "No Composio project key");
  async function call(method, route, body, what) {
    onCall(what);
    let res;
    try {
      res = await fetchFn(`${base}${route}`, {
        method, redirect: "error",
        headers: { "x-api-key": key, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30e3),
      });
    } catch (e) {
      const why = `${e?.cause?.message ?? ""} ${e?.message ?? ""}`;
      if (/redirect/i.test(why)) throw new ComposioError("redirect", "Composio answered with a redirect: refused");
      throw new ComposioError("unreachable", /timeout|abort/i.test(why) ? "Composio didn't answer in 30 seconds" : "Composio couldn't be reached");
    }
    if (res.status >= 300 && res.status < 400) throw new ComposioError("redirect", "Composio answered with a redirect: refused", res.status);
    let j = null;
    const text = await res.text().catch(() => "");
    try { j = text ? JSON.parse(text) : null; } catch { j = null; }
    if (!res.ok) {
      const kind = KIND[res.status] ?? "bad";
      const extra = safeText(j, key);
      const ra = Number(res.headers.get("retry-after"));
      throw new ComposioError(kind, `${WORDS[kind] ?? `Composio answered HTTP ${res.status}`}${extra ? ` (${extra})` : ""}`, res.status, Number.isFinite(ra) ? ra : null);
    }
    if (j == null) throw new ComposioError("bad", "Composio's answer isn't JSON", res.status);
    return j;
  }
  return {
    async createAuthConfig(toolkit, scopes, name, field = "user_scopes") {
      const j = await call("POST", "/api/v3.1/auth_configs", {
        toolkit: { slug: toolkit },
        auth_config: { type: "use_composio_managed_auth", name, credentials: { [field]: scopes.join(",") } },
      }, "auth-config");
      const id = j?.auth_config?.id ?? j?.id;
      if (typeof id !== "string" || !id) throw new ComposioError("bad", "Composio didn't name the new auth config");
      return id;
    },
    // The key works in some project: the project's first auth config, if any (401 when Composio refuses the key).
    async listAuthConfigs() {
      return call("GET", "/api/v3.1/auth_configs?limit=1", null, "auth-config");
    },
    async getAuthConfig(id) {
      return call("GET", `/api/v3.1/auth_configs/${encodeURIComponent(id)}`, null, "auth-config");
    },
    async link({ authConfig, user }) {
      const j = await call("POST", "/api/v3.1/connected_accounts/link", { auth_config_id: authConfig, user_id: user }, "link");
      if (typeof j?.redirect_url !== "string" || !/^https:\/\//.test(j.redirect_url) || typeof j?.connected_account_id !== "string") throw new ComposioError("bad", "Composio's sign-in link is missing");
      const exp = Date.parse(j.expires_at ?? "");
      return { url: j.redirect_url, account: j.connected_account_id, expiresAt: Number.isNaN(exp) ? null : exp };
    },
    // { id, status, user, authConfig, toolkit } (status in capitals: ACTIVE, INITIATED, INITIALIZING, FAILED, EXPIRED, …)
    async account(id) {
      const j = await call("GET", `/api/v3.1/connected_accounts/${encodeURIComponent(id)}`, null, "account");
      return { id: String(j?.id ?? id), status: String(j?.status ?? "").toUpperCase(), user: String(j?.user_id ?? ""),
        authConfig: String(j?.auth_config?.id ?? j?.auth_config_id ?? ""), toolkit: String(j?.toolkit?.slug ?? j?.toolkit_slug ?? j?.appName ?? "").toLowerCase() };
    },
    async deleteAccount(id) {
      await call("DELETE", `/api/v3.1/connected_accounts/${encodeURIComponent(id)}`, null, "account");
    },
    // One named tool on one account: its data (unwrapped once when Composio nests it), or ComposioError.
    async tool(slug, account, args = {}) {
      const j = await call("POST", `/api/v3.1/tools/execute/${encodeURIComponent(slug)}`, { connected_account_id: account, arguments: args }, "tool");
      if (j?.successful !== true) throw new ComposioError("tool", `${slug} didn't run${safeText(j?.error, key) ? ` (${safeText(j?.error, key)})` : ""}`);
      let d = j.data;
      if (d && typeof d === "object" && d.ok === undefined && d.data && typeof d.data === "object") d = d.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { /* left as it is */ } }
      return d;
    },
  };
}
