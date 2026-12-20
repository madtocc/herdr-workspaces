// An account pinned to an automation or a preset, and the look before a run starts on it. No
// imports, so `node --test` can test it. Copied, the same, in ws-switcher (the runner),
// ws-automations and ws-presets (their Account chips); scripts/sync-from-home.sh checks they match.
//
// Accounts are Settings > Accounts' (~/.herdr/accounts.json, kept by herdr-ws-account; its rules are
// ws-switcher/accounts/facts.js). An automation's `account: 2` or a preset's `account: 2` starts
// its Claude, Codex or Antigravity on that account (the launcher's --account); without it, on the
// agent's default. An automation's own wins over its preset's.
//
// Before a run starts an agent, the runner looks at what's already known about that account
// (preflight()): it holds the start only on evidence that the account is signed out (the accounts
// cache's signedIn: false, which Settings > Accounts and the status bar's usage write, or an account's
// folder that isn't there), or when the pinned account isn't one any more. Nothing known yet means it
// starts. It never starts on another account instead.

export const ACCOUNT_AGENTS = ["claude", "codex", "agy"];
export const MAIN = "main";
const TITLES = { claude: "Claude", codex: "Codex", agy: "Antigravity" };

// An id an account can have (accounts/facts.js validId): main, or 1-32 of a-z, 0-9, - and _.
export const validAccountId = (id) => id === MAIN || /^[a-z0-9][a-z0-9_-]{0,31}$/.test(String(id ?? ""));

const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
// The agent of these that a program is ("claude", "/x/codex"), or null.
export function accountAgent(program) {
  const b = base(program);
  return ACCOUNT_AGENTS.includes(b) ? b : null;
}

// What `account:` says: the id, or "" when it's unset or "default".
export function accountValue(v) {
  const s = String(v ?? "").trim();
  return !s || s === "default" ? "" : s;
}

// What a bad `account:` value says, or null when it's fine (unset is fine).
export function accountError(v) {
  const s = accountValue(v);
  return !s || validAccountId(s) ? null : `account: is an account's id from Settings > Accounts (main, 2, …), not "${v}".`;
}

// --- the launcher's --account ---

// Where the launcher is in argv (after `env` and VAR=x), or -1.
function launcherAt(argv) {
  let i = argv[0] === "env" ? 1 : 0;
  while (argv[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
  return base(argv[i]) === "herdr-ws-agent" ? i : -1;
}
export const throughLauncher = (argv) => launcherAt(argv ?? []) >= 0;

// argv with `--account <id>` right after the launcher (as withRemote puts --remote), any other
// --account it had before the program taken out. Not through the launcher, or no id: as it was.
// Put in last: knobs.js finds the program past --instructions only.
export function withAccount(argv, id) {
  const at = launcherAt(argv ?? []);
  const v = accountValue(id);
  if (at < 0 || !v || !validAccountId(v)) return argv;
  const rest = [];
  const tail = argv.slice(at + 1);
  let i = 0;
  // The launcher's own options come in pairs before the program.
  while (i < tail.length && /^--(account|instructions|task|remote|model|effort)$/.test(tail[i])) {
    if (tail[i] !== "--account") rest.push(tail[i], tail[i + 1]);
    i += 2;
  }
  return [...argv.slice(0, at + 1), "--account", v, ...rest, ...tail.slice(i)];
}

// --- what Settings > Accounts has ---

// The accounts an agent has, from the store as read (~/.herdr/accounts.json, any shape or null) and
// the account folders found on disk (["2"], or null when they couldn't be read): { ids, default, names }.
// The store's rule (accounts/facts.js normalize): main first, then the stored ones, then folders.
export function accountsOf(store, agent, folders = null) {
  const s = store && typeof store === "object" ? store[agent] : null;
  const ids = [MAIN], names = {};
  for (const a of Array.isArray(s?.accounts) ? s.accounts : []) {
    const id = String(a?.id ?? "");
    if (!validAccountId(id)) continue;
    if (!ids.includes(id)) ids.push(id);
    if (typeof a?.name === "string" && a.name.trim()) names[id] = a.name.trim().slice(0, 60);
  }
  for (const id of folders ?? []) if (validAccountId(id) && !ids.includes(id)) ids.push(id);
  const def = String(s?.default ?? MAIN);
  return { ids, default: ids.includes(def) ? def : MAIN, names };
}

// What an account is called (accounts/facts.js label): its name, else its email, else
// "Claude account 2" (main: "Claude").
export function accountLabel(agent, id, { name = null, email = null } = {}) {
  if (name) return name;
  if (email) return email;
  const title = TITLES[agent] ?? agent;
  return id === MAIN ? title : `${title} account ${id}`;
}

// The Account chips for an agent: "Default" first (with what it is, when known), then each account.
// listed: herdr-ws-account list --cached's entry for the agent ({ default, accounts: [{ id, label,
// isDefault, signedIn }] }), or null. current: the id chosen ("" for Default). A chosen id the list
// doesn't have is kept, marked missing, so a deleted account shows as such and isn't dropped silently;
// while the list isn't known (null: not read yet, or unreadable) it's only kept, never called missing.
// [{ id, label, on, missing, signedOut }]
export function accountChoices(listed, agent, current, { inherited = "" } = {}) {
  const rows = Array.isArray(listed?.accounts) ? listed.accounts : [];
  const cur = accountValue(current);
  const def = rows.find((r) => r.isDefault) ?? rows.find((r) => r.id === listed?.default) ?? null;
  const inh = accountValue(inherited);
  const inhRow = inh ? rows.find((r) => r.id === inh) : null;
  // Default is the preset's account when the automation's runs a preset that names one, else the agent's default.
  const defWord = inh ? (inhRow?.label ?? accountLabel(agent, inh)) : def?.label ?? null;
  const out = [{ id: "", label: defWord ? `Default (${defWord})` : "Default", on: !cur, missing: Boolean(inh && rows.length && !inhRow), signedOut: false }];
  for (const r of rows) {
    if (!validAccountId(r?.id)) continue;
    out.push({ id: r.id, label: r.label || accountLabel(agent, r.id, r), on: cur === r.id, missing: false, signedOut: r.signedIn === false });
  }
  if (cur && !rows.some((r) => r.id === cur)) {
    const known = Array.isArray(listed?.accounts);
    out.push({ id: cur, label: known ? `${accountLabel(agent, cur)} (not in Settings > Accounts)` : accountLabel(agent, cur), on: true, missing: known, signedOut: false });
  }
  return out;
}

// Whether the Account row is worth showing: the agent has more than one account, or one is chosen.
export function showAccounts(listed, current) {
  return (Array.isArray(listed?.accounts) ? listed.accounts.length : 0) > 1 || Boolean(accountValue(current));
}

// --- the look before a run ---

// { go: true, account } or { go: false, why, account, label, note, confirm }.
//   agent: "claude" | "codex" | "agy" (anything else: go, nothing to look at).
//   pinned: the automation's account, else its preset's ("" or null: the agent's default).
//   store: ~/.herdr/accounts.json as read (null: none). folders: the ids found in
//   ~/.herdr/accounts/<agent>/ (null: not read). cache: ~/.herdr/cache/accounts.json as read (null: none).
//   launcher: whether the run goes through herdr-ws-agent (only it can start on an account; without it, nothing
//   pinned, the agent runs on its own sign-in, which isn't looked at here).
//   codex: { authFile, keyring } for Codex's account home (null: not looked yet). Codex's cache says signed out
//   also when its app-server only didn't answer, so it's held on it only when the home has no auth.json and its
//   config doesn't keep the login in the keyring; before that look, confirm asks for it.
// why: "missing" (the pinned account isn't one any more, or isn't an id), "signed_out" (the cache or the
// folder says so), "no_launcher" (an account is pinned but the run can't start on it). confirm: the
// verdict rests on the cache alone, so it's worth one fresh look (herdr-ws-account list <agent>) first.
export function preflight({ agent, pinned = "", store = null, folders = null, cache = null, launcher = true, codex = null } = {}) {
  const ag = accountAgent(agent);
  if (!ag) return { go: true, account: null };
  const want = accountValue(pinned);
  if (!launcher && !want) return { go: true, account: null };
  const title = TITLES[ag];
  const stop = (why, account, label, note, confirm = false) => ({ go: false, why, agent: ag, account, label, note, confirm });
  if (want && !validAccountId(want)) return stop("missing", want, `${title} account ${want}`, `"${want}" isn't an account's id. Pick one in its Account row.`);
  // No accounts file and nothing pinned: the agent's own sign-in, as the launcher does (nothing to tell).
  if (!store && !want) return { go: true, account: null };
  const acc = accountsOf(store, ag, folders);
  const id = want || acc.default;
  const c = cache && typeof cache === "object" && cache[`${ag}:${id}`] && typeof cache[`${ag}:${id}`] === "object" ? cache[`${ag}:${id}`] : {};
  const label = accountLabel(ag, id, { name: acc.names[id] ?? null, email: typeof c.email === "string" ? c.email : null });
  if (want && !acc.ids.includes(want)) return stop("missing", want, label, `${label} isn't in Settings > Accounts any more. Add it again, or pick another account for it.`);
  if (want && !launcher) return stop("no_launcher", want, label, `It names ${label}, which only herdr-ws-agent can start on: its agent doesn't start through it here.`);
  // A second account's folder that isn't there: signed out (herdr-ws-account's own rule).
  if (id !== MAIN && Array.isArray(folders) && !folders.includes(id)) return stop("signed_out", id, label, `${label} is signed out. Sign in again in Settings > Accounts.`);
  if (c.signedIn === false) {
    const out = stop("signed_out", id, label, `${label} is signed out. Sign in again in Settings > Accounts.`, true);
    if (ag !== "codex" || !codex) return out;
    // Codex, its home looked at: held only with no login kept there at all.
    return codex.authFile === false && !codex.keyring ? { ...out, confirm: false } : { go: true, account: want || null, id, label };
  }
  return { go: true, account: want || null, id, label };
}

// Whether a hold that rests on the cache alone is worth the fresh look (herdr-ws-account list <agent>, every
// account's CLI status): always by hand (Run now), else not when the automation's newest run is that same hold
// and its last fresh look is under `within` old, so a schedule held every few minutes doesn't sweep the CLIs each
// time. Timed from that look (lookedAt, carried over each repeat), not the newest repeat: held more often than
// `within`, it still looks again once that long has passed.
export function confirmDue(prev, verdict, manual = false, now = Date.now(), within = 30 * 60e3) {
  if (manual) return true;
  if (!holdAgain(prev, verdict).again) return true;
  const d = now - Number(prev.lookedAt ?? prev.at ?? 0);
  return !(d >= 0 && d < within);
}

// A run held by preflight() as the runs list keeps it: one entry, counted up while the same
// account stays signed out (the newest run of that automation is the same hold), so a schedule
// doesn't fill the list or say it again each time. prev: that automation's newest run, or null.
// { again, times }: again when it's the same hold as prev.
export function holdAgain(prev, verdict) {
  const again = Boolean(prev && prev.status === "needs_auth" && prev.agent === verdict?.agent && prev.account === verdict?.account && prev.authWhy === verdict?.why);
  return { again, times: again ? (Number(prev.times) || 1) + 1 : 1 };
}
