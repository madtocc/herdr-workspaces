// Add cookies (Settings > Browser): the dialog's rules and words, with no imports so `node` can
// test them directly. It saves a site's pasted cookies as a Standard secret of a workspace, held to
// the site's host, and links that workspace's profile to it (herdr-ws-browser profile link), so its
// agents' next `open --profile workspace` of the site is signed in.

// A secret's name, as Secrets takes it (vaultfacts.js validName).
const SECRET_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const validSecretName = (name) => typeof name === "string" && SECRET_NAME.test(name);

// A cookie's name: the characters a Cookie header takes in one (RFC 6265's token).
const COOKIE_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// What was pasted: a `Cookie:` header line, `name=value; name2=value2`, or one `name=value` per
// line (from Paste from clipboard; the box itself drops line breaks). The parts shaped
// `name=value` with a cookie name are kept, each once (the last of twins), and stored as the
// spec's shape, `name=value; name2=value2`. { pairs: [{ name, value }], value, names }.
export function readCookiePaste(text) {
  let s = String(text ?? "").replace(/^﻿/, "").trim();
  s = s.replace(/^cookie\s*:\s*/i, "");
  const pairs = [];
  for (const raw of s.split(/;|\r\n|\r|\n/)) {
    const part = raw.trim().replace(/^cookie\s*:\s*/i, "");
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!COOKIE_NAME.test(name)) continue;
    const at = pairs.findIndex((p) => p.name === name);
    if (at >= 0) pairs.splice(at, 1);
    pairs.push({ name, value });
  }
  return { pairs, value: pairs.map((p) => `${p.name}=${p.value}`).join("; "), names: pairs.map((p) => p.name) };
}

// The Cookies label's right side: whether the box is masked and which cookies it holds, by name
// only (never a value). Empty: what happens to it.
export function cookiesSub(text, shown = false) {
  if (!String(text ?? "").trim()) return "Masked · never shown after saving";
  const { names } = readCookiePaste(text);
  const how = shown ? "Shown" : "Masked";
  if (!names.length) return `${how} · no cookies found`;
  const list = names.length > 6 ? `${names.slice(0, 6).join(", ")}…` : names.join(", ");
  return `${how} · ${names.length} cookie${names.length === 1 ? "" : "s"}: ${list}`;
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]", "::1"];

// The Site address box: a bare host gets https://. Only the host is kept (a link is for its exact
// host); a path may be typed, a user:password@ or a query is never shown or stored. { url, host,
// error: null | "empty" | "scheme" | "http" | "host" }. "http": plain http to another computer,
// which a secret never goes over (Secrets' rule; the link would be refused after the save).
export function readAddress(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return { url: null, host: null, error: "empty" };
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw);
  const hostLike = scheme && /^\d+([/?#]|$)/.test(raw.slice(scheme[0].length));
  const withScheme = scheme && !hostLike ? raw : `https://${raw}`;
  const s = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(withScheme)[1].toLowerCase();
  if (s !== "http" && s !== "https") return { url: null, host: null, error: "scheme" };
  let u;
  try { u = new URL(withScheme); } catch { return { url: null, host: null, error: "host" }; }
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || !/^[a-z0-9.-]+$|^\[[0-9a-f:.]+\]$/.test(host) || host.startsWith(".") || host.includes("..")) return { url: null, host: null, error: "host" };
  if (s === "http" && !LOOPBACK.includes(host)) return { url: null, host, error: "http" };
  return { url: `${s}://${u.host.toLowerCase()}/`, host, error: null };
}

// The name proposed from the host: www. and the last label (the TLD) dropped, the labels in
// reverse order, joined with -, and -cookie: admin.acme.test → acme-admin-cookie, www.github.com →
// github-cookie. A host with one label, or an address of numbers, keeps it whole. Lowercase, a-z
// 0-9 . _ - only, at most 64.
export function proposedName(host) {
  const h = String(host ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h) return "";
  let labels = h.split(".").filter(Boolean);
  const numeric = /^[\d.]+$/.test(h) || h.includes(":");
  if (!numeric) {
    if (labels[0] === "www" && labels.length > 2) labels = labels.slice(1);
    if (labels.length > 1) labels = labels.slice(0, -1);
    labels = labels.reverse();
  }
  const base = (numeric ? h.replace(/[.:]+/g, "-") : labels.join("-")).replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "");
  const name = `${base || "site"}-cookie`;
  return name.length > 64 ? `${name.slice(0, 57).replace(/[-._]+$/, "")}-cookie` : name;
}

// What a name already is in the workspace (its own scope only: that's where the dialog saves):
// null (free), { tier: "standard", hosts } or { tier: "protected" }.
export function takenState(entries, ws, name) {
  const e = (entries || []).find((x) => x && x.scope === `ws:${ws}` && x.name === name);
  if (!e) return null;
  return e.tier === "protected" ? { tier: "protected" } : { tier: "standard", hosts: Array.isArray(e.hosts) ? e.hosts : [] };
}

export const EXPIRY_WORDS = { "4h": "for 4 hours", "24h": "for 24 hours", "7d": "for 7 days", "30d": "for 30 days", never: "with no expiry" };
export const TTLS = ["4h", "24h", "7d", "30d", "never"];
export const TTL_LABEL = { "4h": "4h", "24h": "24h", "7d": "7d", "30d": "30d", never: "Never" };

export const BEFORE_WORDS = "Type the site's address and paste its cookies: this says where they go before anything is saved.";
export const HINT = "A Cookie: line, name=value; name2=value2, or one name=value per line.";
export const PASTE_TIP = "Reads the clipboard with its line breaks (a paste into the box drops them)";
export const EXPIRES_HINT = "When it expires, pages open signed out until you add cookies again.";
export const FOOT_HINT = "Enter adds them";
export const FIX_LINE = "Fix what's marked above to add them.";
export const SAVED_NOTE = "Nothing was saved; the cookies are still in the box.";

// The sentence under the boxes, as parts to draw: [{ text, bold?, mono? }]; null before both boxes
// hold something (BEFORE_WORDS shows then). taken: takenState's.
export function sentence({ name, wsName, host, ttl, taken = null }) {
  if (!host || !name) return null;
  const when = EXPIRY_WORDS[ttl] || EXPIRY_WORDS["24h"];
  const tail = { text: " Agents use it without seeing it." };
  if (taken && taken.tier === "protected") {
    return [{ text: name, mono: true }, { text: ` is a Protected secret of ${wsName}, which the browser can't use: pick another name.` }];
  }
  if (taken && taken.tier === "standard") {
    const hostsChange = taken.hosts.length > 0 && !(taken.hosts.length === 1 && taken.hosts[0] === host);
    return [
      { text: "Replaces ", bold: true }, { text: name, mono: true, bold: true },
      { text: `, the secret ${wsName} already has, with these cookies, held to ` }, { text: host, bold: true },
      { text: `, ${when}.` },
      ...(hostsChange ? [{ text: ` Its hosts become ${host}.` }] : []),
      tail,
    ];
  }
  return [
    { text: "Saved in Secrets as " }, { text: name, mono: true }, { text: ", a Standard secret of " }, { text: wsName, bold: true },
    { text: " held to " }, { text: host, bold: true }, { text: `, ${when}.` }, tail,
  ];
}

// What's wrong, field by field, once Add cookies was pressed (shown) and what holds the button:
// { address, cookies, name, footer }. Each goes as soon as its box is fixed. name null: not
// checked (nothing typed and no host to propose one from: the address says what's wrong).
export function refusals({ address, paste, name, taken = null }) {
  const a = readAddress(address);
  const out = { address: null, cookies: null, name: null };
  if (a.error === "scheme" || a.error === "host" || a.error === "empty") out.address = "Not a web address: use one that starts with https:// or http://.";
  else if (a.error === "http") out.address = "Use https:// for this site: a secret goes over plain http only to this computer.";
  if (!readCookiePaste(paste).pairs.length) out.cookies = "No cookies in this paste. Paste name=value pairs, as a browser shows a Cookie header.";
  if (name === null) { /* not checked */ } else if (!validSecretName(name)) out.name = "A name is 1 to 64 of a-z 0-9 . _ - and starts with a letter or digit";
  else if (taken && taken.tier === "protected") out.name = `${name} is Protected: pick another name. The browser only uses Standard secrets.`;
  const bad = Boolean(out.address || out.cookies || out.name);
  return { ...out, footer: bad ? FIX_LINE : null, ok: !bad };
}

// The ingest request that saves it (the handoff file's JSON, with the value added by the dialog):
// Standard, HTTP only, held to the host, the expiry picked. A new secret gets a note saying where it
// came from; Replace keeps the one it has (put keeps a note it isn't given).
export function saveRequest({ name, ws, host, ttl, replacing = false }) {
  return {
    op: "put", name, scope: `ws:${ws}`, tier: "standard", mode: "http", hosts: [host], ttl,
    ...(replacing ? {} : { note: `Cookies for ${host}, added in Settings > Browser` }),
  };
}

// herdr-ws-browser's arguments to link the workspace's profile to it (no value: only the name).
export const LINK_ARGS = ({ ws, name, url, profile = "workspace" }) => ["profile", "link", profile, "--secret", name, "--url", url, "--workspace", ws, "--json"];

// The session holding the workspace's profile, from profile list --all --json's rows, or null.
export function profileHolder(profiles, ws, profile = "workspace") {
  const p = (profiles || []).find((x) => x && x.workspace === ws && x.name === profile);
  return p && p.lockedBy ? p.lockedBy : null;
}

export const inUseLine = (holder) => `Close session ${holder} first: its profile is in use.`;
export const busyLine = (wsName) => `Saving to Secrets and linking ${wsName}'s profile…`;

// The secret saved, the link not: what the person is told (the secret stays; Add cookies again links it).
export const linkFailWords = (name, wsName, reason) => `Saved ${name} in Secrets, but couldn't link ${wsName}'s profile: ${reason}. Link again tries once more; the secret stays in Secrets either way.`;

// The workspace marks (the MARK table every mod that draws one has).
export const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

// The workspaces to pick from, from shared "workspaces.defs": [{ id, name, color }], in its order.
export function workspaceChoices(defs) {
  return (Array.isArray(defs) ? defs : []).filter((d) => d && typeof d.id === "string").map((d, i) => ({
    id: d.id, name: d.name || d.id, color: MARK[d.color] ?? MARK[PALETTE[i % PALETTE.length]],
  }));
}

// Reads the clipboard's text, line breaks kept, to stdout (Paste from clipboard). The text comes
// back into the dialog's memory only, as typing would; it's never written anywhere but the
// handoff file Save makes.
export const PASTE_SH = `
if command -v pbpaste >/dev/null 2>&1; then pbpaste
elif command -v wl-paste >/dev/null 2>&1; then wl-paste --no-newline
elif command -v xclip >/dev/null 2>&1; then xclip -selection clipboard -o
elif command -v powershell >/dev/null 2>&1; then powershell -NoProfile -NonInteractive -Command 'Get-Clipboard -Raw'
else echo "no clipboard command (pbpaste, wl-paste, xclip, PowerShell)" >&2; exit 1; fi`;

// The Esc and × question's words (the package's own).
export const ASK_ESC = "Press Esc again to close and drop what you typed.";
export const ASK_X = "Click × again to close and drop what you typed.";

// What the dialog tells Settings when it's done (shared ADDED_KEY): who asked, what was added.
export const ADDED_KEY = "workspaces.browser.cookies";
