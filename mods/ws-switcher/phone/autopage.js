// One automation whole, for whoever is to allow its check or script on a phone.
//
//   auto_page { ws, name, show?, follow? }    { state: "here", … }, "gone", or "broken" with what's wrong in its file
//
// Always from its file as it is now, with what the runner remembers as allowed, and never from the list the runner publishes. A text is
// what would run, whole. What looks like a key has dots until `show`, and `seen` is there only when nothing has any: nobody allows what
// they can't read. `seen` stands for all that the page shows, but not for what moves by itself (the next start, the last run).

import crypto from "node:crypto";
import { unseenIn } from "../assistfacts.js";
import { scriptStops } from "../autofacts.js";
import { folderIn } from "../autoread.js";
import { base, dotted } from "./chatwords.js";
import { mask } from "./secret.js";
import { short } from "./homes.js";
import { sumOfText } from "./keptexts.js";
import { OFF, seenSum, told } from "./autoruns.js";

const LONG = 200 * 1024;  // bytes of a check or a script; a longer one is allowed on the Mac
const TOLD = 8 * 1024;    // of what an agent is told

export class AutoPage {
  constructor(autos, { starts = null } = {}) {
    Object.assign(this, { autos, runs: autos.runs, reads: autos.reads, starts, shown: new Set() });
    autos.gate.add("auto_page", "one", async (phone, a, _l, [d]) => {
      await this.reads.ready();
      if (a.follow === true) await this.runs.follows();
      if (this.runs.off()) return OFF;
      return this.page(d, a.name, { show: a.show === true, phone });
    }, null, false, { what: "autos" });
  }
  // As a phone gets it. phone: whose Show is written down, once for as long as its page is open: it's asked for again with each change, and a
  // page that's opened anew is asked for without show first.
  async page(d, name, { show = false, phone = null } = {}) {
    const { raw, ...p } = await this.whole(d, name, show);
    if (p.state !== "here") return p;
    const its = phone && JSON.stringify([phone.id, d.id, name]);
    if (its && !show) this.shown.delete(its);
    if (its && show && raw.keys && !this.shown.has(its)) { this.shown.add(its); this.autos.gate.looked?.note({ phone, what: "show", ws: d.id, on: name, of: "text" }); }
    return { state: "here", n: this.autos.numbered(["auto", d.id, name, show], p), ...p };
  }
  // raw: { check, script } as the runner compares them, sum: of all that would run, keys: how many places look like one. show: without dots.
  async whole(d, name, show = true) {
    const a = await this.autos.its(d, name);
    if (!a) return { state: "gone" };
    if (a.error) return { state: "broken", said: told(a.error, 300) };
    const script = a.run === "shell", at = folderIn(this.reads.home, d, a.folder), { homes, gate } = this.reads;
    let hidden = 0;
    const words = (text) => { const marks = mask(text); hidden += marks.length; return show ? text : dotted(text, marks); };
    const part = (text, waits) => { if (!text) return null; const long = Buffer.byteLength(text) > LONG, t = long ? null : words(text); return { text: t, sum: long ? null : sumOfText(t), waits, long }; };
    const check = part(a.check, !a.checkAllowed), run = script ? { ...part(a.body, !a.scriptAllowed), shell: a.shell } : null;
    const who = script ? null : await this.who(d, a), auto = await this.autos.rowNow(d, name), inside = homes.shown(at, d, gate.look().all);
    if (!auto) return { state: "gone" };
    const is = {
      check, script: run, who, told: script ? null : cut(words(a.body)),
      folder: !a.folder && a.trigger.kind === "github" ? null : { name: inside ?? (short(base(at), 80) || "/"), inside: inside !== null },
      secrets: (a.secretEnv ?? []).map((p) => ({ name: told(p.name, 100), as: told(p.env, 100) })),
      tab: a.terminal === true, limit: script && !a.terminal ? scriptStops(a.timeoutMs) : a.timeoutMs || null, for: a.scope === "global" ? "all" : "ws",
    };
    const dots = show ? 0 : hidden, strange = unseenIn(a.check) + unseenIn(a.body), { last: _l, next: _n, trouble: _t, ...what } = auto;
    const seen = !(check?.waits || run?.waits) || check?.long || run?.long || dots ? null : crypto.createHash("sha256").update(JSON.stringify([d.id, what, is, strange])).digest("hex");
    return { state: "here", auto, runner: this.runs.runner(), ...is, added: this.added(a), hidden: dots, odd: strange, seen, sign: true, raw: { check: a.check || null, script: script ? a.body : null, sum: seenSum(a), keys: hidden } };
  }
  // The agent it starts, by the preset or program it names, with what the automation says itself first.
  async who(d, a) {
    const { name } = this.runs.whoOf(d, a), s = await this.starts?.named(d, name, a.account).catch((e) => { this.autos.log("whom an automation starts:", e?.word ?? e?.name); return null; });
    return { name: told(name, 100), app: s?.app ?? null, model: told(a.model, 100) ?? s?.model ?? null, effort: told(a.effort, 40) ?? s?.effort ?? null, account: s?.account ?? null };
  }
  // Who added it, by the name of its session while that's there and this phone may have it.
  added(a) {
    if (!a.addedBy) return null;
    const { engine, gate, sessions } = this.reads, t = engine.terminals.get(a.addedBy.terminal), here = t && t.made <= a.addedBy.at + 1000 ? gate.sessionAt(t.id, t.made) : null;
    return { by: here ? sessions.by.get(here.ws)?.find((r) => r.id === t.id && r.made === t.made)?.name ?? null : null, at: a.addedBy.at };
  }
}
function cut(text) {
  const b = Buffer.from(text);
  if (b.length <= TOLD) return { text, cut: false };
  let n = TOLD;
  while (n && (b[n] & 0xc0) === 0x80) n--; // never half a sign
  return { text: b.subarray(0, n).toString("utf8"), cut: true };
}
