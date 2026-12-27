// Setting alerts up, for the page Alerts in Settings, and all it can ask of them. What it reads is `alerts` in state.json:
//
//   { on, state, why, step1, done, again?, setup: { app: V, key: V, one: bool|null, keyEnds: ms|null, appEnds?, scoped? },
//     test: { phone, at, ok, why }|null, phones: { <id>: { on, may, held, last, refused } }, broken? }
//
//   state: off setup on trouble. why, only with trouble: key denied api rules google keychain project
//   V: none (not in Secrets for every workspace), looking, ok, wrong (not that file), rules (Secrets refuses it), gone (it
//      was there once, or it has expired). one: whether both files are of one project; null: not known yet
//   keyEnds, appEnds: when the key or the app's file expires. scoped: those of "app" and "key" that are in Secrets only for
//      a workspace. again: the steps were begun again and haven't ended
//   test: the newest one, null after a start. why: a word as above, address, size, or off (that phone shows no alerts, or
//      they're off), setup, changed (the phone said another address meanwhile), removed, emptied, phones-off
//   phones: only those that have given an address, or whose settings forbid alerts. refused: address size
//
// No value, no project's name and no address of a phone stands in it. What it's asked: ask() below, by `herdr-ws-phone alerts`.
import { isExpired, whole } from "./alertsend.js";

const OFTEN = 2000;       // between two looks at Secrets' list while somebody sets alerts up, or something is wrong
const SELDOM = 10000;
const TESTS = 3000;       // between two tests to one phone
const LONGEST = 36000;    // until a test counts as not answered: the command that asked waits a little longer
const NOT_THE_FILES = ["google", "api"]; // troubles that say nothing about what's in Secrets
const NAMES = ["app", "key"];
const within = (promise, ms, late) => { let t; return Promise.race([promise, new Promise((done) => { t = setTimeout(done, ms, late); })]).finally(() => clearTimeout(t)); };

export class Setup {
  constructor(alerts) { Object.assign(this, { alerts, test: null, tests: new Map(), seen: null, word: null, asking: null }); }
  get sender() { return this.alerts.sender; }
  get done() { return this.alerts.s?.done === true; }

  // --- what's in Secrets ---

  // Each second. The list says by itself that a secret came, went or is another one; what's in it only the signer can tell,
  // and it's asked once for each: every time it opens the secret, which stands in the secret's list of uses.
  look() {
    const { alerts, sender } = this, now = alerts.now();
    if (!whole || !sender.look || !alerts.on) return;
    const busy = !this.done || this.troubled();
    if (this.seen !== null && now >= this.seen && now - this.seen < (busy ? OFTEN : SELDOM)) return;
    this.seen = now;
    const word = sender.look();
    if (this.word !== null && word !== this.word) alerts.see(); // tried at once, and what waited rings
    this.word = word;
    if (busy) this.asking ??= this.check().catch((e) => alerts.log("the secrets for alerts:", e?.code ?? e?.name)).finally(() => { this.asking = null; });
  }
  troubled() { const { state, why } = this.alerts.is(); return state === "trouble" && !NOT_THE_FILES.includes(why); }
  async check() {
    for (const n of NAMES) if (this.of(n) === "looking" && this.sender.ready() !== "keychain") await this.sender.check(n);
    this.alerts.see();
  }

  // How one of the two stands, by the list and by what the signer said.
  of(n) {
    const { sender } = this, e = sender.entries?.[n], says = sender.says?.[n];
    if (e === undefined) return this.done ? "ok" : "looking"; // the list wasn't read yet
    if (!e) return sender.worked ? "gone" : "none";
    if (isExpired(e, this.alerts.now())) return "gone";
    return says ?? "looking";
  }
  setup() {
    const { sender } = this, calm = this.done && !this.troubled(); // it has rung: nobody asks, and nothing speaks against it
    const [app, key] = NAMES.map((n) => { const v = this.of(n); return v === "looking" && calm ? "ok" : v; });
    const one = app === "ok" && key === "ok" ? sender.one ?? (calm ? true : null) : null, appEnds = sender.entries?.app?.expiresAt, scoped = sender.scoped;
    return { app, key, one, keyEnds: sender.entries?.key?.expiresAt ?? null, ...(appEnds && { appEnds }), ...(scoped?.length && { scoped }) };
  }

  // is: what alerts.js says itself.
  state(is) {
    const { s } = this.alerts, of = s?.phones ?? {};
    const phones = Object.fromEntries(Object.entries(is.phones).filter(([id]) => of[id].fid || of[id].may === false));
    return { ...is, step1: s?.step1 === true, done: this.done, ...(s?.again && !this.done && { again: true }), setup: this.setup(), test: this.test, phones };
  }

  // --- what the page asks ---

  async ask(to, phone) {
    if (to === "test") return this.ring(phone);
    const { alerts } = this, all = { ok: true };
    if (to === "on" || to === "off") { all.ok = alerts.set(to === "on") && !alerts.unsaved; this.seen = null; this.look(); }
    else if (to === "step1") all.ok = this.keep({ step1: true });
    else if (to === "done") all.ok = this.keep({ done: true, again: false });
    else if (to === "again") { all.ok = this.keep({ step1: false, done: false, again: true }); this.test = null; this.seen = null; this.look(); }
    else return { ok: false, why: "unknown" };
    return all.ok ? { ...all, alerts: alerts.state() } : { ok: false, why: "file" };
  }
  keep(what) {
    if (!this.alerts.load()) return false;
    this.alerts.save(what);
    return !this.alerts.unsaved; // it counts until the program ends, and is forgotten then
  }
  // Google took a real alert: it's set up, whether or not somebody said so. Not after "Set up again": somebody wants to see
  // it ring from the new files, so only their word after a test of their own ends the steps then.
  rang() { if (!this.done && !this.alerts.s?.again) this.keep({ done: true }); }

  // A test alert to one phone. Who asks again while one is on its way, or right after it, gets that one's answer.
  ring(id) {
    const { alerts } = this, was = this.tests.get(id);
    if (was && !alerts.over(was.next)) return was.answer;
    const mine = { next: { at: Infinity, set: -Infinity }, answer: null };
    mine.answer = this.send(id).catch((e) => { this.tests.delete(id); throw e; }).then((r) => {
      const at = alerts.now();
      mine.next = { at: at + TESTS, set: at };
      this.test = { phone: id, at, ok: r.ok, why: r.ok ? null : r.why };
      return { ok: r.ok, why: this.test.why, at };
    });
    this.tests.set(id, mine);
    return mine.answer;
  }
  async send(id) {
    const { alerts, sender } = this, p = alerts.on ? alerts.s.phones[id] : null, wrong = alerts.is().state === "trouble";
    if (!p?.fid || !p.key || p.may === false) return { ok: false, why: "off" };
    if (p.refused === "address") return { ok: false, why: "address" }; // Google doesn't know it any more
    sender.anew?.(); // the person may just have mended it where nothing here can see it: in Google's console, or by unlocking this Mac
    const mine = alerts.test(id), r = await within(mine, LONGEST, null);
    if (!r) { // it's still on its way: what comes of it is told once it's known
      const late = this.test;
      mine.then((x) => { if (this.test !== late && this.test?.phone === id && !this.test.ok && x.ok) this.test = { ...this.test, at: alerts.now(), ok: true, why: null }; }, () => {});
      return { ok: false, why: "google" };
    }
    if (["phone", "not-on"].includes(r.why)) return { ok: false, why: "off" };
    if (r.ok && wrong) { alerts.waits.clear(); for (const x of Object.keys(alerts.s.phones)) alerts.push(x); } // what waited rings now
    return r;
  }
}
