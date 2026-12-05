// Workspaces' own update check, as rules with no imports so node can test them: the installed
// version (mods/ws-switcher/VERSION), the latest release (the redirect of GitHub's
// releases/latest page, the way install.sh and install.ps1 find it: one read-only HEAD request,
// no token), how two versions compare, when the switcher looks, and what Settings > Updates and
// the Settings dots show. The switcher's sidebar copy looks (main.js: updateCheck()) and
// publishes shared "workspaces.updates"; Settings asks it to look now with
// "workspaces.updates.check" { at }. Copied in ws-switcher (the look), ws-settings (Settings >
// Updates' Workspaces section) and ws-chrome (the footer's Settings dot); change them together.

export const REPO = "madtocc/herdr-workspaces"; // HERDR_WS_REPO, when set, names another
export const STATE_KEY = "workspaces.updates";
export const ASK_KEY = "workspaces.updates.check";
export const EVERY = 4 * 3600 * 1000; // ms between automatic looks
export const FIRST = 15000; // ms after the switcher starts before its first look
export const AGAIN = 10 * 60 * 1000; // a start this soon after the last look doesn't look again (a mod reload)
export const SHOWN = 3000; // ms "✓ Up to date" shows after Check now found nothing newer
export const ASK_WAIT = 45000; // ms Settings waits for the switcher's answer to Check now

// A version as VERSION or a tag has it ("0.40.0", "v0.40.0", with spaces or a line end around it):
// "x.y.z", or null when it isn't one.
export function parseVersion(text) {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)\s*$/.exec(String(text ?? ""));
  return m ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}` : null;
}

// a against b by their numbers: -1, 0 or 1 (null when either isn't a version).
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  const p = x.split(".").map(Number), q = y.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  return 0;
}

// The version to offer: latest when it is newer than what's installed, else null (equal, a copy
// ahead of the latest release, or either one unknown: never a downgrade).
export const readyOf = (installed, latest) => (compareVersions(latest, installed) === 1 ? parseVersion(latest) : null);

// The version to keep offering while a look runs, from the state `was` before it (and the installed
// version just read): the one an earlier look found, so the dots and the row stay lit until this look
// ends (it clears them itself when it fails). After a failed look nothing is offered, as at start.
export const readyWhileLooking = (installed, was) => (was?.error ? null : readyOf(installed, was?.latest));

// A repo name as GitHub has it ("owner/name"), or null.
export const okRepo = (repo) => (typeof repo === "string" && /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/.test(repo) && !repo.includes("..") ? repo : null);

// The one request, through sh: the repo (HERDR_WS_REPO or ours) on the first line, then the
// headers of a HEAD of its releases/latest page, not following the redirect. curl's own limits
// end it (a dead network never hangs the look). Exit 3: a repo name that isn't one.
export const LOOKUP_SH = `repo=\${HERDR_WS_REPO:-${REPO}}
printf 'repo %s\\n' "$repo"
case $repo in */*/*|*..*|*[!A-Za-z0-9._/-]*|/*|*/) exit 3 ;; */*) ;; *) exit 3 ;; esac
exec curl -fsSI --connect-timeout 10 --max-time 20 "https://github.com/$repo/releases/latest"`;

// curl's exit codes worth saying in words.
const CURL = {
  6: "couldn't find github.com (no network, or DNS)",
  7: "couldn't connect to github.com",
  28: "GitHub didn't answer in time",
  35: "the secure connection to GitHub failed",
  60: "GitHub's certificate couldn't be checked",
  127: "curl isn't installed",
};

// LOOKUP_SH's answer: { repo, latest } or { repo, error } (error in words, never thrown).
// The latest is the tag in the redirect's Location (…/releases/tag/vX.Y.Z); anything else is an error.
export function parseLookup(r) {
  const out = String(r?.stdout ?? "");
  const repo = okRepo(/^repo (.*)$/m.exec(out)?.[1]?.trim()) ?? REPO;
  const code = Number(r?.code ?? 1);
  if (code === 3) return { repo, error: "HERDR_WS_REPO isn't a GitHub repo (owner/name)" };
  if (code !== 0) {
    const said = String(r?.stderr ?? "").trim().split("\n").pop()?.replace(/^curl: \(\d+\)\s*/, "");
    return { repo, error: CURL[code] ?? (said || `curl failed (exit ${code})`) };
  }
  const loc = /^location:\s*(\S+)\s*$/im.exec(out)?.[1] ?? "";
  const latest = tagOf(loc);
  if (!latest) return { repo, error: loc ? "GitHub's latest release isn't a version (vX.Y.Z)" : "GitHub's answer named no release" };
  return { repo, latest };
}

// The version in a release page's address (…/releases/tag/v0.40.0), or null.
export function tagOf(url) {
  const m = /\/releases\/tag\/(v?\d+\.\d+\.\d+)\/?$/.exec(String(url ?? "").trim());
  return m ? parseVersion(m[1]) : null;
}

// Whether automatic looks are on: "updates": { "check": false } in ~/.herdr/settings.jsonc turns
// them off (settingsfacts.js parseSettings' `updates`). Nothing known yet counts as on.
export const autoOn = (settings) => settings?.updates?.check !== false;

// Whether a Settings dot is Workspaces': a newer release is there and automatic looks are on. (Herdr's
// own ready update lights the same dots by itself.)
export const updateDot = (u, settings) => Boolean(u && parseVersion(u.ready) && parseVersion(u.installed)) && autoOn(settings);

// Whether an automatic look is due now: on, a version installed, and the last look (tried, ms; 0:
// none) EVERY ago or more. The switcher's first look comes FIRST after its start, unless one was
// done in the last AGAIN (a mod reload).
export function lookDue({ now, tried = 0, auto = true, installed = null, startedAt = 0 }) {
  if (!auto || !parseVersion(installed)) return false;
  if (!tried) return now - startedAt >= FIRST;
  return now - tried >= EVERY;
}
export const lookedLately = (tried, now) => Number(tried) > 0 && now - Number(tried) >= 0 && now - Number(tried) < AGAIN;

// Pages on GitHub: a release's notes, or every release (no version known).
export const releaseUrl = (repo, version) => {
  const r = okRepo(repo) ?? REPO, v = parseVersion(version);
  return v ? `https://github.com/${r}/releases/tag/v${v}` : `https://github.com/${r}/releases`;
};

// The one line that updates Workspaces, per platform (the README's Install): the installer from
// the short address, which takes the latest release.
export const UPDATE_SH = "curl -fsSL https://madtocc.github.io/herdr-workspaces/install.sh | sh";
export const UPDATE_PS = "irm https://madtocc.github.io/herdr-workspaces/install.ps1 | iex";
export const updateCommand = (platform) => (platform === "windows" ? UPDATE_PS : UPDATE_SH);

// HH:MM of a time in ms (the computer's clock), as Herdr's own Updates says "Checked at".
export function hhmm(ms) {
  const d = new Date(Number(ms));
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// The Workspaces row of Settings > Updates: { title, line, kind, ready, url } for the shared state u
// (null: the switcher hasn't said anything yet). kind: "ready" | "ok" | "error" | "unknown" |
// "checking" | "new" (not looked yet). line: what's under the title.
export function rowOf(u) {
  const installed = parseVersion(u?.installed);
  const ready = installed ? parseVersion(u?.ready) : null;
  const repo = okRepo(u?.repo) ?? REPO;
  const title = installed ? `Workspaces ${installed}` : "Workspaces";
  if (u && !installed && u.read) return { title, kind: "unknown", ready: null, url: releaseUrl(repo, null),
    line: "The installed version is unknown: there's no VERSION file in mods/ws-switcher." };
  if (ready) return { title, kind: "ready", ready, url: releaseUrl(repo, ready), line: `${ready} is available.` };
  const url = releaseUrl(repo, installed);
  if (u?.checking) return { title, kind: "checking", ready: null, url, line: "Checking…" };
  if (u?.error) return { title, kind: "error", ready: null, url, line: `Couldn't check for updates: ${u.error}. Check your connection and try again.` };
  if (u?.checked) return { title, kind: "ok", ready: null, url, line: `Up to date. Checked at ${hhmm(u.checked)}.` };
  return { title, kind: "new", ready: null, url, line: "Not checked yet." };
}

// Check now's look for the press at `asked` (ms; null: not pressed lately), the state u and the
// time: "checking" (Checking…), "done" (✓ Up to date for SHOWN after an answer that found nothing
// newer; never when the installed version is unknown: that look asked nothing), or "button". An ask
// the switcher never answers stops waiting after ASK_WAIT.
export function checkNow(asked, u, now) {
  if (!asked || !(now - asked >= 0)) return "button";
  const answered = Number(u?.tried) >= asked && !u?.checking;
  if (!answered) return now - asked < ASK_WAIT ? "checking" : "button";
  if (parseVersion(u.installed) && !u.error && !parseVersion(u.ready) && now - Number(u.tried) < SHOWN) return "done";
  return "button";
}
