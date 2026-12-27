// Hands the sealed alerts to Google's push service, which brings them to the phones. Google gets a phone's address, which
// of the two messages it is, and the sealed text: nothing else.
//
// The key is in Herdr's Secrets and never comes here: a program of its own signs with it (alertsign.js, started by
// herdr-ws-secret). What it signed and the access token Google gives for that live in this memory alone, and are dropped
// in the moment the key is gone from Secrets or is another one. Nothing here says a word of theirs in a log or an error.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const KEY = "herdr-alerts-google", APP = "herdr-alerts-app";
const PACKAGE = "io.github.madtocc.herdrphone";
const GOOGLE = { tokens: "https://oauth2.googleapis.com/token", send: "https://fcm.googleapis.com" };
const S = 1000, MIN = 60 * S, LONG = 15 * MIN;
// What each of herdr-ws-secret's own errors means here; anything else is `keychain`.
const SAID = { not_found: "key", expired: "key", refused: "rules", denied: "rules", broker_down: "rules" };
// What the signer says when a file isn't the one it should be.
const WRONG = /^(not-json|not-a-key|cannot-sign|not-the-app)$/m;
// The names Google may give for what was wrong in a message, so that a log never repeats what it said.
const FIELDS = ["message.fid", "message.data", "message.android", "message.android.ttl", "message.android.priority", "message.android.collapse_key", "message.android.restricted_package_name"];

const here = (n) => fileURLToPath(new URL(n, import.meta.url));
// Whether this copy has what it takes to use Secrets. A version from before there were alerts copies this one by its own list
// of files, without them. Then nothing goes yet: the updater in this copy has the whole list, and brings the rest by itself.
const facts = here("../vaultfacts.js"), cliFile = here("../vault/cli.js");
export const whole = fs.existsSync(facts) || fs.existsSync(cliFile);
export const { parseMeta, isExpired } = whole ? await import("../vaultfacts.js") : {};

// What's started to sign (what: [] or ["--hours", "3"]) or to read the app's four values (["--app"]): the arguments for
// Node. `bin/herdr-ws-secret` looks for a node on the PATH, and launchd's PATH has none, so it's never that.
export function command(what, { node = process.execPath, cli = cliFile, sign = here("./alertsign.js") } = {}) {
  const file = what[0] === "--app" ? `ALERT_APP=${APP}` : `ALERT_KEY=${KEY}`;
  return [cli, "run", "--global", "--file", file, "--timeout", "20", "--", node, sign, ...what];
}

// What a signing leaves when this Mac goes down in the middle of it: its folder, with the key in it. One that's younger than a
// minute may still be in use, also by another program of this account; none runs that long.
const FOLDER = "herdr-ws-phone-";
export function sweep() {
  const dir = os.tmpdir();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (!n.startsWith(FOLDER) || !/^[A-Za-z0-9]{6}$/.test(n.slice(FOLDER.length))) continue;
    try {
      const f = path.join(dir, n), s = fs.lstatSync(f);
      if (s.isDirectory() && s.uid === process.getuid() && Date.now() - s.mtimeMs > MIN) fs.rmSync(f, { recursive: true, force: true });
    } catch {}
  }
}

const failed = (why, again) => Object.assign(new Error(`alerts: ${why}`), { why, again });

// The two messages, and not a field more in either.
function message(fid, kind, s) {
  if (kind !== "ring" && kind !== "state") throw new Error("an alert is a ring or a state");
  const android = kind === "ring"
    ? { priority: "HIGH", ttl: "600s", restricted_package_name: PACKAGE }
    : { priority: "NORMAL", ttl: "604800s", collapse_key: "s", restricted_package_name: PACKAGE };
  return JSON.stringify({ message: { fid, android, data: { s } } });
}

export class Sender {
  // With # in front of their names no printed Sender shows them.
  #token = null; // { text, until }
  #jwts = [];    // [{ text, from, until }]
  #four = null;
  #of = null;    // the project the key is of
  #making = null;
  #reading = null;
  #signing = null;
  #age = 0;      // one more each time all of the above is dropped

  // own: this is the account's own home. In any other nothing ever reaches Google: `google` is then a stand-in's address
  // on this Mac, or there's none and send() throws. worked: whether an alert was ever sent from here (it's true from the
  // first one on; whoever keeps that over a restart may set it). hours: for how many hours it signs at once.
  constructor({ home, own, node = process.execPath, cli, sign, google = null, log = () => {}, now = Date.now, worked = false, hours = 1, limit = 25 * S }) {
    if (own === true ? google : google && !/^http:\/\/127\.0\.0\.1:\d+$/.test(google)) throw new Error("only a stand-in on this Mac can stand in for Google");
    Object.assign(this, { home, own: own === true, node, cli, sign, log, now, worked, hours, limit });
    this.to = this.own ? GOOGLE : google ? { tokens: `${google}/token`, send: google } : null;
    this.meta = { stat: null, why: null, words: null };
    this.entries = {}; // app, key: what Secrets' list says of each, null when it isn't there
    this.says = { app: null, key: null }; // what came of opening each as it is now: ok, wrong or rules
    this.scoped = []; // of app and key, those that are only one workspace's: not for here, and whoever sets alerts up is told
    this.held = null; // { why, until }: a trouble no new try would end yet
    this.misses = 0;  // how often Google gave no answer, one after the other
    this.slips = 0;   // the same for the Keychain
    this.told = null;
  }

  // which: the secrets that are other ones now, or gone.
  #drop(which) {
    this.#token = null;
    if (which.includes("app")) this.#four = null;
    if (which.includes("key")) { this.#jwts = []; this.#of = null; }
    for (const n of which) this.says[n] = null;
    this.#age++;
  }

  // What Secrets' list says of the two, without a value. It's read again only when the file is another one: each use
  // writes into it, too, but only a key that was replaced or whose rules were changed has another updatedAt.
  #look() {
    const file = `${this.home}/.herdr/vault/meta.json`, m = this.meta;
    let stat = "none", text = null, bad = false;
    try { const s = fs.statSync(file, { bigint: true }); stat = `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`; } catch (e) { if (e.code !== "ENOENT") stat = "bad"; }
    if (stat === m.stat && stat !== "bad") return;
    if (stat === "bad") bad = true;
    else if (stat !== "none") try { text = fs.readFileSync(file, "utf8"); } catch { bad = true; stat = null; }
    const all = parseMeta(text);
    m.stat = stat;
    if (bad || all.error) { m.why = "keychain"; return; } // it can't be read just now, which says nothing of the key
    const [key, app] = [KEY, APP].map((n) => all.entries.find((e) => e.scope === "global" && e.name === n) ?? null);
    m.why = key && app ? null : "key";
    this.entries = { app, key };
    this.scoped = [["app", app, APP], ["key", key, KEY]].filter(([, e, name]) => !e && all.entries.some((x) => x.name === name)).map(([n]) => n);
    const was = m.words;
    m.words = { app: this.#word("app"), key: this.#word("key") };
    const other = was ? ["app", "key"].filter((n) => was[n] !== m.words[n]) : [];
    if (other.length) { this.held = null; this.misses = this.slips = 0; this.#drop(other); }
  }
  #word(n) { const e = this.entries[n]; return e ? `${e.createdAt} ${e.updatedAt}` : "gone"; }
  // Looks at the list, and answers a word that's another one when one of the two is.
  look() { this.#look(); const w = this.meta.words; return w && `${w.app}, ${w.key}`; }

  // null: a try makes sense. Else why not: "setup" (one of the two isn't in Secrets and nothing ever worked), or the word
  // send() would answer.
  ready() {
    if (!whole) return "setup";
    this.#look();
    const now = this.now(), h = this.held, out = ["app", "key"].filter((n) => !this.entries[n] || isExpired(this.entries[n], now));
    let why = this.meta.why;
    if (!why && out.length) why = "key";
    if (why === "key") this.#drop(out);
    if (why) return why === "key" && this.meta.why && !this.worked ? "setup" : why;
    // A clock that was set back doesn't make a trouble longer.
    if (h && (now >= h.until || h.until - now > LONG)) this.held = null;
    if (this.says.key === "wrong") return "denied";
    if (this.says.app === "wrong" || this.one === false) return "project";
    return this.held?.why ?? null;
  }
  // Whether both files are of one project, or null while one of them hasn't been read.
  get one() { return this.#four && this.#of ? this.#four.project === this.#of : null; }
  // What was wrong may have been mended where nothing here sees it, so the next try isn't put off any longer.
  anew() { this.held = null; }

  #hold(why, ms) { this.held = { why, until: this.now() + ms }; return failed(why, ms); }
  #left() { return this.held ? this.held.until - this.now() : MIN; }

  // The four values the app's Firebase is made with. Throws { why }.
  async project() {
    const why = this.ready();
    if (why) throw failed(why, this.#left());
    if (this.#four) return { ...this.#four };
    const age = this.#age;
    await this.#read();
    this.ready();
    if (age !== this.#age) throw failed("key", S);
    return { ...this.#four };
  }

  // Opens one of the two, for whoever sets alerts up: `says` has what came of it. What it holds is kept, so the first alert
  // needn't open it again. Nothing is said when the Keychain gave no answer.
  async check(n) {
    try { await (n === "app" ? this.#read() : this.#sign()); } catch (e) { if (!e.why) throw e; }
  }
  #read() {
    return this.#reading ??= this.#open("app", ["--app"], (f) => {
      if (["project", "app", "key", "sender"].some((n) => typeof f[n] !== "string")) throw this.#slip();
      this.#four = { project: f.project, app: f.app, key: f.key, sender: f.sender };
    }).finally(() => { this.#reading = null; });
  }
  #sign() {
    return this.#signing ??= this.#open("key", this.hours > 1 ? ["--hours", String(this.hours)] : [], (made) => {
      try {
        this.#jwts = made.jwts.map((text) => { const c = JSON.parse(Buffer.from(text.split(".")[1], "base64url")); return { text, from: c.iat * S, until: c.exp * S }; });
      } catch { throw this.#slip(); }
      this.#of = made.project;
    }).finally(() => { this.#signing = null; });
  }
  // What came of a secret that's another one by now isn't used, and says nothing.
  async #open(n, what, keep) {
    const was = this.#word(n);
    let made = null, bad = null;
    try { made = await this.#run(what); } catch (e) { bad = e; }
    this.#look();
    if (this.#word(n) !== was) { if (bad) this.held = null; throw failed("key", S); }
    if (bad) { this.says[n] = bad.is ?? null; throw bad; }
    keep(made);
    this.says[n] = "ok";
  }

  #slip() { return this.#hold("keychain", Math.min(LONG, MIN * 2 ** this.slips++)); }

  // The clock goes on while the Mac sleeps: one that fell asleep in the middle of this finds the limit over on waking, or
  // reads what was signed hours ago. Neither says anything of the Keychain, so it's done again at once.
  async #run(what) {
    for (let n = 1; ; n++) {
      const from = this.now(), { slips } = this;
      let made = null, bad = null;
      try { made = await this.#once(what); } catch (e) { bad = e; }
      if (n < 3 && this.now() - from > this.limit + 5 * S) { this.held = null; this.slips = slips; continue; }
      if (bad) throw bad;
      return made;
    }
  }

  // Runs one of command()'s and answers what it printed. It and all it starts end within `limit`, also when macOS waits
  // for somebody to press a button: `security` would wait for ever.
  async #once(what) {
    let tmp;
    try { tmp = fs.mkdtempSync(path.join(os.tmpdir(), FOLDER)); } catch { throw this.#slip(); }
    // A made-up home never asks this Mac's Keychain.
    const env = { HOME: this.home, TMPDIR: tmp, PATH: "/usr/bin:/bin", ...(this.own ? {} : { HERDR_VAULT_KEY: "file" }) };
    let child = null;
    // First the friendly one: herdr-ws-secret hands it on to the signer, which is in a group of its own.
    const end = (sig) => { try { process.kill(-child.pid, sig); } catch {} };
    const tidy = () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} };
    const quit = () => { if (child?.pid) end("SIGTERM"); tidy(); };
    process.once("exit", quit);
    try {
      const { code, out, err } = await new Promise((done) => {
        const o = { code: null, out: "", err: "" };
        child = spawn(this.node, command(what, this), { env, cwd: "/", detached: true, stdio: ["ignore", "pipe", "pipe"] });
        let hard = null;
        const soft = setTimeout(() => { end("SIGTERM"); hard = setTimeout(() => { end("SIGKILL"); done({ ...o, code: null }); }, 2 * S); }, this.limit);
        const over = (c) => { clearTimeout(soft); clearTimeout(hard); done({ ...o, code: c }); };
        for (const [from, n] of [[child.stdout, "out"], [child.stderr, "err"]]) from?.setEncoding("utf8").on("data", (d) => { if (o[n].length < 1e6) o[n] += d; });
        child.on("error", () => over(null));
        child.on("close", (c) => { if (child.pid) end("SIGKILL"); over(c); });
      }).catch(() => ({ code: null, out: "", err: "" })); // no process could be started
      if (code !== 0) {
        const why = SAID[/^herdr-ws-secret: ([a-z_]+):/m.exec(err)?.[1]];
        if (!why && WRONG.test(err)) { this.slips = 0; throw Object.assign(failed(what[0] === "--app" ? "project" : "denied", LONG), { is: "wrong" }); }
        if (why === "rules") throw Object.assign(this.#hold(why, LONG), { is: why });
        throw why ? this.#hold(why, LONG) : this.#slip();
      }
      let made = null;
      try { made = JSON.parse(out); } catch {}
      if (!made || typeof made.project !== "string") throw this.#slip();
      this.slips = 0;
      return made;
    } finally { process.off("exit", quit); tidy(); }
  }

  // An access token that's good for five more minutes. Many may ask at once, one is made.
  #access() {
    const now = this.now(), t = this.#token;
    if (t && t.until - now >= 5 * MIN && t.until - now <= 60 * MIN) return t.text;
    this.#making ??= this.#make().finally(() => { this.#making = null; });
    return this.#making;
  }

  async #make() {
    const age = this.#age, { project } = await this.project();
    // Another key while this one was read or signed with: what came of it isn't used.
    const same = () => { this.ready(); if (age !== this.#age) throw failed("key", S); };
    const good = () => { const now = this.now() + 10 * S; return this.#jwts.find((j) => j.from <= now && j.until > now)?.text; };
    let jwt = good();
    if (!jwt) {
      await this.#sign();
      same();
      jwt = good();
    }
    if (this.#of !== project) throw failed("project", LONG);
    if (!jwt) throw this.#slip();
    const misses = this.misses;
    const r = await this.#post(this.to.tokens, { "content-type": "application/x-www-form-urlencoded" }, new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }).toString());
    same();
    if (r.status === 200 && typeof r.json.access_token === "string") {
      const seconds = Number(r.json.expires_in);
      this.#token = { text: r.json.access_token, until: this.now() + Math.min(3600, seconds > 0 ? seconds : 3600) * S };
      return this.#token.text;
    }
    if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408) { this.#jwts = []; throw this.#hold("denied", LONG); }
    throw failed("google", this.#wait(r, misses));
  }

  // { status, json, retry }; status 0: no answer. Never an error's own text.
  async #post(url, headers, body) {
    try {
      const r = await fetch(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(10 * S) });
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: r.status, json: json ?? {}, retry: r.headers.get("retry-after") };
    } catch { return { status: 0, json: {}, retry: null }; }
  }

  // How long Google wants to be left alone: as it says itself, else 1, 2, 4 … 300 s (from 60 s on when it was too much),
  // each a little by chance, so that not all come back in the same moment. misses: how many there were when this began,
  // so three phones that fail together count once.
  #wait({ status, retry }, misses) {
    this.misses = misses + 1;
    const much = status === 429, base = Math.min(300, (much ? 60 : 1) * 2 ** Math.min(misses, 9));
    const said = !retry ? NaN : /^\d+$/.test(retry.trim()) ? Number(retry) * S : Date.parse(retry) - this.now();
    if (Number.isFinite(said)) return Math.min(24 * 60 * MIN, Math.max(said, much ? MIN : S));
    return Math.round(much ? Math.min(300, base * (1 + Math.random() / 4)) * S : base * (1 - Math.random() / 4) * S);
  }

  #say(why, more = "") {
    if (this.told === why) return;
    this.told = why;
    this.log(`alerts: ${why ? `not sent, ${why}` : "sent again"}${more}`);
  }

  // One message with the sealed text s to the phone at this address. { ok: true }: Google has it. Else { ok: false, why,
  // again }: in how many ms a next try makes sense, null for never with this address. It isn't kept and never sent again
  // from here: whoever tries again seals what stands then.
  //
  // send(fid, make): making the token can take seconds, so what's sealed before may be old by then. make() is called (and
  // waited for) once the token is there, again before the second try after a 401, and answers { kind, s }, or null: nothing
  // goes, and this answers { ok: false, why: null, again: null }.
  async send(fid, kind, s) {
    const make = typeof kind === "function" ? kind : null;
    if (!this.to) throw new Error("this isn't your own home, and there's no stand-in for Google");
    if (!make) message(fid, kind, s); // a wrong one is said before anything is signed
    const no = (why, again, more) => { this.#say(why, more); return { ok: false, why, again }; };
    for (let first = true; ; first = false) {
      let token, project;
      try {
        const why = this.ready();
        if (why) return no(why, this.#left());
        token = await this.#access();
        ({ project } = await this.project());
      } catch (e) {
        if (!e.why) throw new Error(`alerts: ${e.name} before sending`); // a mistake of ours, without its text
        return no(e.why, e.again);
      }
      const age = this.#age, it = make ? await make() : { kind, s };
      if (!it) return { ok: false, why: null, again: null };
      const body = message(fid, it.kind, it.s);
      // The key may have gone while it was sealed.
      const why = this.ready();
      if (why) return no(why, this.#left());
      if (age !== this.#age) return no("key", S);
      const misses = this.misses;
      const r = await this.#post(`${this.to.send}/v1/projects/${encodeURIComponent(project)}/messages:send`, { "content-type": "application/json", authorization: `Bearer ${token}` }, body);
      const details = Array.isArray(r.json.error?.details) ? r.json.error.details : [];
      if (r.status === 200) { this.misses = 0; this.worked = true; if (this.told) this.#say(null); return { ok: true }; }
      if (r.status === 401) {
        if (this.#token?.text === token) this.#token = null;
        if (first) continue;
        return no("denied", this.#hold("denied", LONG).again, " (401)");
      }
      if (r.status === 404 || (r.status === 403 && details.some((d) => d?.errorCode === "SENDER_ID_MISMATCH"))) return no("address", null, ` (${r.status})`);
      // The project has Cloud Messaging switched off: the key is right.
      if (r.status === 403 && details.some((d) => d?.reason === "SERVICE_DISABLED")) return no("api", this.#hold("api", LONG).again, " (403)");
      if (r.status === 403) return no("denied", this.#hold("denied", LONG).again, " (403)");
      if (r.status === 400 || r.status === 413) {
        const named = details.flatMap((d) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations : [])).map((v) => FIELDS.find((f) => f === v?.field)).find(Boolean);
        return no("size", null, ` (${r.status}${named ? `, ${named}` : ""})`);
      }
      return no("google", this.#wait(r, misses), r.status ? ` (${r.status})` : " (no answer)");
    }
  }
}
