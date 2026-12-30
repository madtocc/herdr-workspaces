// A yes from a phone for an automation's check and script: for exactly the texts that the page showed, once, and always signed.
//
//   auto_allow { ws, text, sig }    text: the message of ../actsigned.js (do allow), base64. Its n is the press's number.
//     { is: "in", auto }            allowed. The row as it is by now
//     { is: "no", why, … }          changed (now: the page with what's there), answered (by), gone, broken, nobody, silent, signature, …
//
// Three look at the text, each at the file itself: this one, whoever runs automations (automations.js allowFromPhone()), which alone writes
// what's allowed, and the runner again at each start. So a text that changes at any moment waits to be allowed anew.

import { otherVersion, partsOf } from "../actsigned.js";
import { unbase64 } from "../signfacts.js";
import { sumOfText } from "./keptexts.js";
import { OFF, no, seenSum } from "./autoruns.js";

const PARTS = [["check", "allowed"], ["script", "allowedScripts"]];

export class AutoAllow {
  // pages: autopage.js. texts: keptexts.js.
  constructor(autos, { pages, texts }) {
    Object.assign(this, { autos, pages, texts, does: autos.does, runs: autos.runs, asker: autos.asker });
    this.does.kind("auto-allow", { off: "automations", judge: (x) => this.judged(x), tells: async (x) => ({ auto: await autos.rowOn(x.ws, this.of(x).name) }), over: (x) => this.asker.clear(x) });
    autos.gate.add("auto_allow", "one", async (phone, a, _l, [d]) => { await autos.reads.ready(); return this.allow(phone, a, d); }, null, false, null, true);
  }
  // What a press was for, by its own message: { name, every, check, script }, the sums or "-".
  of({ by }) { const p = partsOf(unbase64(by.text)), [, scope, name] = /^(own|every) (.+)$/u.exec(p.item); return { name, every: scope === "every", check: p.check, script: p.script }; }

  allow(phone, { text, sig }, d) {
    // Without a message of ours there's no number to count it by: nothing was done, and nothing will be.
    const bytes = typeof text === "string" && text.length < 30000 ? unbase64(text) : null, said = bytes && partsOf(bytes);
    if (!said) return no(text === undefined ? "signature" : bytes && otherVersion(bytes) ? "version" : "text");
    return this.does.once({ phone, ws: d.id, what: "auto-allow", act: said.n, asked: [text] }, async (run) => {
      if (this.runs.off()) return no("off", OFF);
      const { p, why } = this.does.signed(run, { text, sig }, "allow");
      if (why) return no(why);
      const it = this.of({ by: { text } }), now = async () => ({ now: await this.pages.page(d, it.name) });
      const page = await this.pages.whole(d, it.name);
      if (page.state !== "here") return no(page.state);
      // --- from here to the ask nothing is waited for ---
      const a = this.runs.fromFile(d, it.name), raw = a && { check: a.check || null, script: a.run === "shell" ? a.body : null };
      const same = raw && page.raw.sum === seenSum(a) && a.scope === (it.every ? "global" : "workspace");
      const waits = { check: a?.check && !a.checkAllowed, script: a?.run === "shell" && !a.scriptAllowed };
      const signed = PARTS.map(([k]) => k).filter((k) => it[k] !== "-");
      if (same && !waits.check && !waits.script && signed.every((k) => raw[k] !== null && sumOfText(raw[k]) === it[k])) return no("answered", { by: this.who(run.entry, it) });
      if (!same || page.seen === null || p.seen !== page.seen || PARTS.some(([k]) => it[k] !== (waits[k] ? sumOfText(raw[k]) : "-"))) return no("changed", await now());
      if (this.runs.runner().by === "nobody") return no("nobody");
      run.begin({
        look: { what: "auto", on: it.name, how: signed.length > 1 ? "allow-both" : `allow-${signed[0]}`, kept: signed.map((k) => it[k]), ...(it.every && { for: "all" }) },
        by: { text, sig },
      });
      for (const k of signed) this.texts.put(raw[k]);
      this.asker.send(run.entry, { do: "allow", workspace: it.every ? "*" : d.id, from: d.id, name: it.name, ...Object.fromEntries(signed.map((k) => [k, raw[k]])) }, this.autos.wait);
      const end = await this.asker.end(run.entry, run.step);
      if (end.is === "back") return no("silent");
      if (end.is === "no") return no(end.why, end.why === "off" ? OFF : end.why === "changed" ? await now() : end.why === "answered" ? { by: this.who(run.entry, it) } : {});
      // It counts by what the runner wrote down, not by its word alone.
      if (end.is !== "in" || !this.has(d.id, it)) return null;
      await this.autos.shows(d.id, ({ automations }) => { const s = (automations?.[d.id] ?? []).find((x) => x.name === it.name); return s && (it.check === "-" || s.checkAllowed) && (it.script === "-" || s.scriptAllowed); });
      return { is: "in" };
    });
  }
  // Whether exactly these texts are allowed, as the runner's memory has them on the disk.
  has(ws, it) {
    const m = this.runs.memory(), k = `${it.every ? "*" : ws}/${it.name}`;
    return PARTS.every(([part, map]) => it[part] === "-" || (typeof m[map]?.[k] === "string" && sumOfText(m[map][k]) === it[part]));
  }
  // Who said yes to these texts first: this phone, another one, or somebody on the Mac.
  who({ ws, phone, act }, it) {
    const same = [...this.does.presses.known()?.values() ?? []].filter((x) => x.what === "auto-allow" && x.state === "in" && x.act !== act && x.by?.text && (x.ws === ws || it.every)).filter((x) => { const o = this.of(x); return ["name", "every", "check", "script"].every((k) => o[k] === it[k]); });
    return same.length ? (same.some((x) => x.phone === phone) ? "this" : "phone") : "mac";
  }
  judged(x) {
    if (this.has(x.ws, this.of(x))) return { is: "in" };
    const s = this.autos.stood(x);
    return s.is === "in" ? { is: "unsure" } : s; // it said so, and it isn't there: taken back since, or never written
  }
}
