// What a phone gets only after Show: files whose name says that they hold secrets (isSecretName), and what looks like a
// key in a text (mask). By name and by form alone, nothing is opened or looked up. No imports, so `node` can test it directly.

// --- names ---

// Examples and templates are there to be read, and neither the public half of a key nor source code is a secret.
const EXAMPLE = /(^|[._-])(example|sample|template|tmpl|dist|defaults?|schema|test|tests|mock|fixture|ci)([._-]|$)/i;
const CODE = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|php|cs|dart|ex|exs|md|mdx|markdown|html|css|scss|svg|sql|vue|svelte|sh|ps1|snap|map|test|spec|d)$/i;
const NAMES = [
  // settings of an environment
  /^\.env(\..+)?$/i, /^[^.].*\.env$/i, /^(\.envrc|\.dev\.vars(\..+)?|\.flaskenv|env\.local)$/i,
  // keys
  /\.(pem|key|p8|p12|pfx|jks|keystore|ppk|kdbx|agekey|gpg|ovpn)$/i, /^id_(rsa|dsa|ecdsa|ed25519)([._-].*)?$(?<!\.pub)/i,
  // logins of a tool
  /^(\.npmrc|\.yarnrc\.yml|\.pypirc|\.netrc|_netrc|\.git-credentials|\.htpasswd|\.pgpass|\.my\.cnf|\.dockercfg|\.boto|\.s3cfg|\.terraformrc|kubeconfig|key\.properties|keystore\.properties|secrets\.properties)$/i,
  // credentials
  /^(credentials?|secrets?|tokens?|passwords?|auth|service[-_]?account([-_]?keys?)?|client[-_]?secrets?|firebase[-_]?adminsdk)([._-].*)?\.(json|ya?ml|toml|ini|txt|csv|xml|plist|cfg|conf|enc)$/i,
  /\.(json|ya?ml|toml|ini|txt|csv|xml|plist)$(?<=[-_.](credentials?|secrets?|service[-_]?account([-_]?keys?)?|adminsdk)[-_.].*)/i, /^(credentials|secrets)$/i,
  // cookies, and what Terraform keeps
  /^(cookies?|storage[-_]?state|session[-_]?state)([._-].*)?\.(json|txt|sqlite|db)$/i, /\.(tfstate(\.backup)?|tfvars(\.json)?)$/i,
];
// These whatever their ending is, also one of source code: only a word that says it's an example opens them.
const ALWAYS = [/^\.env\../i, /^\.vault[-_](token|pass(word)?)$/i];
// A key of an API. ApiKeyForm.tsx is code, and a page about them is a page.
const KEYS = /^api[-_ ]?key(?!.*\.(ts|tsx|js|jsx|mjs|kt|swift|py|rs|go|java|rb|php|cs|vue|svelte|css|html|md|sql)$)/i;
const SAMPLE = /[._-](example|sample|template|dist|defaults)([._-]|$)/i;
// Names that say nothing by themselves, with the folder they lie in.
const IN = /^(\.kube\/config|\.docker\/config\.json)$/i;
// A text with each letter and its accents as one sign. A hundred accents and more in a row are no letter, and stay as they are:
// putting them in order takes the square of their number.
const HEAP = /(?<!\p{M})(\p{M}{100,})/u;
const nfc = (text) => text.split(HEAP).map((t, i) => (i % 2 ? t : t.normalize("NFC"))).join("");
// The last two names of a path, as the fence takes them: a "." or a "/" behind one is nothing. A chat may write folders with "\".
const namesOf = (path) => nfc(String(path ?? "")).split(/[/\\]/).filter((n) => n && n !== ".").slice(-2).map((n) => n.replace(/\s+/g, " ").trim());
// What editors, Finder, a browser and people put behind a name for a copy, and what stands before its ending.
const BEHIND = /(?:[~ ._-]|[ ._-](?:bak|backup|old|orig|save|copy)\d*|[ ._~-]\d+|[ ._-]?\(\d+\))$/i;
const BEFORE = /(?: (?:bak|backup|old|orig|save|copy)\d*| \d+| ?\(\d+\))(?=\.[^. ]+$)/i;
const LONGEST = 1000; // no file's name is longer
// The name of what a copy was made from: a copy is whatever that is.
function original(name) {
  for (let was = null; name !== was && name.length <= LONGEST; ) { was = name; name = name.replace(BEHIND, ""); if (name === was) name = name.replace(BEFORE, ""); }
  return name;
}

export function isSecretName(path) {
  const names = namesOf(path), name = original(names.pop() ?? "");
  if (IN.test(`${names[0]}/${name}`)) return true;
  if (KEYS.test(name) || ALWAYS.some((r) => r.test(name))) return !SAMPLE.test(name);
  // Google's own name for a person's credentials has the word of an example in it.
  return name !== "" && !CODE.test(name) && !EXAMPLE.test(name.replace(/application_default_credentials/i, "credentials")) && NAMES.some((r) => r.test(name));
}

// Whether a path says anywhere that it holds secrets: one of these in a file's or a folder's name, also grown together with others (dbPassword.txt). For writing alone: isSecretName takes
// many of them for a page about secrets, to be read. path: from its place on, for a project may well be called so.
const SAYS = /secret(?!ar)|credential|password(?!less)|passwd|(?<!\p{L})(?:passphrases?|creds|token)(?!\p{L})|(?<!\p{L})tokens(?!\p{L})[^/]*\.txt$|(?:private|api|access|ssh)[-_. ]*keys?(?!\p{L})|(?:recovery|backup)[-_. ]*codes?(?!\p{L})|\.env(?:rc)?(?!\p{L})/iu;
export const saysSecret = (path) => nfc(String(path ?? "")).split("/").some((n) => SAYS.test(n));

// --- keys in a text ---
//
// No pattern here may take longer than the text is long, whatever stands in it: no repeat inside a repeat, and after one
// without an end comes nothing that sends it back to the same signs again.

// Keys with a beginning of their own. "sk-" also ends words: task-, disk-, desk-.
const OWN = [
  /(?<![aeiou])sk-(?:(?:ant|proj|svcacct|admin|or-v1)-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{32,})/gi,
  /gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{36,}/g,
  /A[KS]IA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|(?:[sr]k_live|whsec)_[A-Za-z0-9+/=]{16,}|xox[a-z]-[A-Za-z0-9-]{20,}|xapp-\d-[A-Za-z0-9-]{20,}/g,
];
// The value alone is group 1.
const SLACK = /hooks\.slack\.com\/(?:services|workflows|triggers)\/([A-Za-z0-9_/-]{10,})/g;
const LOGIN = /:\/\/[^\s/:@"'`<>]{0,200}:([^\s/?#"'`<>]{1,300})@/g;           // ://user:password@
// 40 signs and no more. A "/" behind them is a folder's end.
const AWS = /secret_?access_?key\\?["']?\s{0,9}[:=]\s{0,9}\\?["']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9+])/gi;
const BEARER = /\bbearer\s{1,9}([A-Za-z0-9._~+/-]{20,}={0,2})/gi;
const QUOTED = /(?:(?:api|access|private)[_-]?key|secret|token|password)\\?["'`]?\s{0,9}[:=]\s{0,9}\\?["'`]([A-Za-z0-9_\-/+.]{20,}={0,2})\\?["'`]/gi;
const NAMED = /(?<![A-Za-z0-9_])([A-Z][A-Z0-9_]*)=\\?["']?((?:[^\s"'`\\]|\\(?![nrt"'])){16,})/g; // NAME=value
const TOKEN = /(?<=(eyJ[A-Za-z0-9_-]{10,}))\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;    // its first part is group 1
const BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/g, END = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/g;
const TIGHT = {
  aws: /secret_?access_?key\\?["']?[:=]\\?["']?([A-Za-z0-9/+]{40,})/gi, // the next word may be glued to it
  bearer: /bearer([A-Za-z0-9._~+/-]{20,}={0,2})/gi,
  named: /(?<![A-Z0-9_])([A-Z][A-Z0-9_]*)=\\?["']?((?:[^\s"'`\\]|\\(?![nrt"'])){16,})/g,
  begin: /-----BEGIN[A-Z0-9]{0,40}PRIVATEKEY(?:BLOCK)?-----/g,
};

// Not a key but where one comes from: a variable, a place to fill in, a call, a checksum, or words (a path, a name in code).
const FROM = /^(?:\$[A-Za-z_({]|[<=>]|\{|%\w+%|sha\d+[-:]|[A-Za-z_][\w.]*\()/;
const WORDS = /^[~.]{0,2}(?:[A-Z]?[a-z]+(?:[A-Z][a-z]+)*\d{0,3}|[A-Z]+\d{0,3}|\d{1,4})?(?:[-_/.:@]+(?:[A-Z]?[a-z]+(?:[A-Z][a-z]+)*\d{0,3}|[A-Z]+\d{0,3}|\d{1,4}))+\/?$/;
export const plain = (value) => FROM.test(value) || WORDS.test(value);

// Where in a text something looks like a key: [[from, length], …] in order, none touching another. Of `name = "value"` the
// value alone. A key that's cut at the text's end isn't found: mask the whole text, then cut it.
// tight: a text whose white space somebody took out, so "Bearer" and a name before "=" stand right behind the word before.
export function mask(text, tight = false) {
  const t = String(text ?? ""), found = [];
  const add = (from, length) => { found.push([from, from + length]); };
  const values = (form, ordinary) => { for (const m of t.matchAll(form)) if (!ordinary(m[1])) add(m.index + m[0].lastIndexOf(m[1]), m[1].length); };
  for (const form of OWN) for (const m of t.matchAll(form)) add(m.index, m[0].length);
  for (const m of t.matchAll(TOKEN)) add(m.index - m[1].length, m[1].length + m[0].length);
  values(SLACK, () => false);
  values(tight ? TIGHT.aws : AWS, () => false);
  values(LOGIN, (v) => FROM.test(v));
  values(tight ? TIGHT.bearer : BEARER, plain);
  values(QUOTED, plain);
  for (const m of t.matchAll(tight ? TIGHT.named : NAMED)) if (/KEY|TOKEN|SECRET|PASSWORD/.test(m[1]) && !/_(?:FILE|PATH|DIR)$/.test(m[1]) && !plain(m[2])) add(m.index + m[0].length - m[2].length, m[2].length);
  // A private key goes to its end, or to the text's when that was cut off.
  for (let at = 0; ;) {
    const begin = tight ? TIGHT.begin : BEGIN;
    begin.lastIndex = at;
    const b = begin.exec(t);
    if (!b) break;
    END.lastIndex = b.index;
    const e = END.exec(t);
    at = e ? e.index + e[0].length : t.length;
    add(b.index, at - b.index);
    if (!e) break;
  }
  found.sort((a, b) => a[0] - b[0]);
  const all = [];
  for (const [from, to] of found) {
    const last = all.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else all.push([from, to]);
  }
  return all.map(([from, to]) => [from, to - from]);
}

// The same for a text that somebody cut short, its end a "…": what may be the beginning of a key there is one, too. It's looked at
// as if it went on as each kind of key would. An ordinary word stays, but for one right behind "token: " or a name like API_KEY=.
const MORE = "A1".repeat(24), ENDS = [`${MORE}@`, `${MORE}"`]; // of a login, and in quotes
const BEGUN = /eyJ[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*){0,2}$|(?<=secret_?access_?key\\?["']?\s{0,9}[:=]\s{0,9}\\?["']?)[A-Za-z0-9/+]{1,40}$/i;
export function maskShort(text) {
  const t = String(text ?? "");
  if (!t.endsWith("…")) return mask(t);
  const s = t.slice(0, -1), all = ENDS.flatMap((e) => mask(s + e)), last = BEGUN.exec(s);
  if (last) all.push([last.index, last[0].length]);
  const out = [];
  for (const [from, length] of all.sort((a, b) => a[0] - b[0])) {
    const to = Math.min(from + length, s.length), had = out.at(-1);
    if (from >= to) continue;
    if (had && from <= had[0] + had[1]) had[1] = Math.max(had[1], to - had[0]); else out.push([from, to - from]);
  }
  return out;
}
